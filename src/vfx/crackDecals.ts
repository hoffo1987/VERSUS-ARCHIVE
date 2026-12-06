import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { abs, atan, fract, length, max, mx_noise_float, mx_worley_noise_vec2, smoothstep, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { Slab } from '../engine/SlabFactory';
import { SLAB } from '../engine/layout';

/**
 * Glass fractures on the face of a slab that lost a clash: an emissive fissure network bursts out of the
 * impact point, cools down, and stays on the glass as a faint scar until the table is cleared.
 * The decals are pooled (fixed set of meshes sharing one geometry and one compiled program, built at boot),
 * so a clash never builds a material or compiles a shader.
 */

const floatU = (v: number) => uniform(v);
const colorU = (hex: string) => uniform(new THREE.Color(hex));
const vec2U = () => uniform(new THREE.Vector2(0, 0));

interface Decal {
  mesh: THREE.Mesh;
  grow: ReturnType<typeof floatU>;
  heat: ReturnType<typeof floatU>;
  scar: ReturnType<typeof floatU>;
  color: ReturnType<typeof colorU>;
  center: ReturnType<typeof vec2U>;
  slab: Slab | null;
  tl: gsap.core.Timeline | null;
  stamp: number;
}

export interface CrackStrike {
  color?: THREE.ColorRepresentation;
  /** Impact point on the face, slab units from the centre. */
  at?: readonly [number, number];
  /** Seconds the fissures stay hot. */
  duration?: number;
  /** Brightness of the scar left behind (0 = none). */
  scar?: number;
}

export class CrackDecals {
  /** Parking spot for idle decals (far below the floor: frustum-culled, never drawn). */
  readonly holder = new THREE.Group();
  private readonly decals: Decal[] = [];
  private readonly geometry = new THREE.PlaneGeometry(SLAB.W * 0.92, SLAB.H * 0.94);
  private clock = 0;

  constructor(parent: THREE.Object3D, count = 8) {
    this.holder.name = 'crack-decals';
    this.holder.position.set(0, -60, 0);
    parent.add(this.holder);
    for (let i = 0; i < count; i++) this.decals.push(this.build());
  }

  private build(): Decal {
    const grow = floatU(0);
    const heat = floatU(0);
    const scar = floatU(0);
    const color = colorU('#FFF2DC');
    const center = vec2U();
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const p = uv().sub(0.5).mul(vec2(SLAB.W, SLAB.H));
    const q = p.sub(center);
    const d = length(q);
    // cell walls of a worley field = the shard outlines; radial spokes from the impact point tie them together
    const cells = mx_worley_noise_vec2(p.mul(6.5).add(center.mul(3.0)));
    const walls = smoothstep(0.07, 0.0, cells.y.sub(cells.x));
    const ang = atan(q.y, q.x);
    const wobble = mx_noise_float(vec3(q.mul(5.0), 1.7)).mul(0.16);
    const spokes = smoothstep(0.022, 0.0, abs(fract(ang.mul(1.75).add(wobble)).sub(0.5)).mul(d)).mul(smoothstep(0.75, 0.05, d));
    const lines = max(walls.mul(smoothstep(1.05, 0.1, d).mul(0.75).add(0.25)), spokes);
    const reach = grow.mul(1.15);
    const front = smoothstep(reach, reach.sub(0.22), d);
    const star = smoothstep(0.05, 0.0, d).mul(1.6);
    const level = heat.add(scar);
    mat.colorNode = color.mul(heat.mul(3.2).add(0.55)).add(vec3(1.0, 0.92, 0.8).mul(heat.pow(2.0)).mul(1.4));
    mat.opacityNode = lines.add(star.mul(heat)).mul(front).mul(level).clamp(0, 1);
    const mesh = new THREE.Mesh(this.geometry, mat);
    mesh.renderOrder = 6;
    mesh.name = 'glass-crack';
    this.holder.add(mesh);
    return { mesh, grow, heat, scar, color, center, slab: null, tl: null, stamp: 0 };
  }

  /** Crack the glass of `slab`. A slab that is already scarred gets a fresh break on the same decal. */
  strike(slab: Slab, o: CrackStrike = {}): void {
    const d =
      this.decals.find((x) => x.slab === slab) ??
      this.decals.find((x) => x.slab === null) ??
      this.decals.reduce((a, b) => (b.stamp < a.stamp ? b : a));
    d.tl?.kill();
    d.slab = slab;
    d.stamp = ++this.clock;
    d.color.value.set(o.color ?? '#FFF2DC');
    d.center.value.set(o.at?.[0] ?? 0, o.at?.[1] ?? 0.12);
    d.mesh.position.set(0, 0, SLAB.D / 2 + 0.014);
    d.mesh.rotation.set(0, 0, 0);
    slab.body.add(d.mesh);
    const dur = o.duration ?? 1.6;
    d.grow.value = 0;
    d.heat.value = 1;
    d.scar.value = 0;
    d.tl = gsap
      .timeline()
      .to(d.grow, { value: 1, duration: 0.18, ease: 'power3.out' }, 0)
      .to(d.heat, { value: 0.3, duration: 0.4, ease: 'power2.out' }, 0.05)
      .to(d.scar, { value: o.scar ?? 0.2, duration: 0.5, ease: 'power1.out' }, 0.2)
      .to(d.heat, { value: 0, duration: Math.max(0.2, dur - 0.45), ease: 'power1.in' }, 0.45);
  }

  /** Take every decal off its slab (table cleared, match over). */
  clear(): void {
    for (const d of this.decals) {
      d.tl?.kill();
      d.tl = null;
      d.slab = null;
      d.grow.value = 0;
      d.heat.value = 0;
      d.scar.value = 0;
      d.mesh.position.set(0, 0, 0);
      this.holder.add(d.mesh);
    }
  }
}
