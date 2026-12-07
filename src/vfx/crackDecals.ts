import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  Fn,
  If,
  abs,
  atan,
  float,
  fract,
  fwidth,
  length,
  max,
  min,
  mx_noise_float,
  mx_worley_noise_vec2,
  smoothstep,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { Slab } from '../engine/SlabFactory';
import { SLAB } from '../engine/layout';

/**
 * Crystalline glass fractures on the face of a slab that lost a clash: an emissive Hertzian cone &
 * spiderweb fissure network bursts out of the impact point, cools down, and stays on the crystal
 * as a faint frosted, ice-tinted chipped-glass scar until the table is cleared.
 * Pooled (fixed set of meshes sharing one geometry and one compiled program, built at boot).
 * The plane matches SlabFactory's crystal pane (W−0.1 × H−0.1, corner radius 0.02) and sits ~1 mm in front of it.
 */

/** Decal plane = the crystal pane. */
const PANE_W = SLAB.W * 0.9;
const PANE_H = SLAB.H * 0.93;
/** Micro-splinters only exist within this distance of the impact (skipped by a branch elsewhere). */
const MICRO_R = 0.42;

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
  private readonly geometry = new THREE.PlaneGeometry(PANE_W, PANE_H);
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
    const p = uv().sub(0.5).mul(vec2(PANE_W, PANE_H));
    const q = p.sub(center);
    const d = length(q);

    // Primary shard plates
    const cells = mx_worley_noise_vec2(p.mul(6.2).add(center.mul(3.0)));
    const walls = smoothstep(0.068, 0.0, cells.y.sub(cells.x));
    // Fine micro-splintering near the point of impact. The scars stay on up to 8 slabs for the whole
    // showdown, so this second Worley field is only evaluated inside its radius (dynamic branch).
    const microWalls = Fn(() => {
      const m = float(0).toVar();
      If(d.lessThan(MICRO_R), () => {
        const micro = mx_worley_noise_vec2(p.mul(15.5).sub(center.mul(5.0)));
        m.assign(smoothstep(0.055, 0.0, micro.y.sub(micro.x)).mul(smoothstep(MICRO_R, 0.04, d)).mul(0.7));
      });
      return m;
    })();

    // Concentric Hertzian impact stress rings around the point of contact
    const ang = atan(q.y, q.x);
    const wobble = mx_noise_float(vec3(q.mul(5.5), 1.7)).mul(0.16);
    const rings = smoothstep(0.055, 0.0, abs(fract(d.mul(9.0).add(wobble)).sub(0.5))).mul(smoothstep(0.32, 0.03, d)).mul(0.75);

    // Jagged radial spiderweb spokes: exactly 13 per turn (θ·13/2π) so the pattern closes at θ = ±π
    const spokes = smoothstep(0.02, 0.0, abs(fract(ang.mul(13 / (Math.PI * 2)).add(wobble)).sub(0.5)).mul(d)).mul(smoothstep(0.82, 0.03, d));

    // Faint frosted facet sheen inside chipped shards near the impact crater
    const facetFrost = smoothstep(0.24, 0.02, d).mul(cells.x.mul(0.35)).mul(0.28);

    const lines = max(max(walls.mul(smoothstep(1.05, 0.1, d).mul(0.78).add(0.22)), microWalls), max(spokes, rings));
    const reach = grow.mul(1.15);
    const front = smoothstep(reach, reach.sub(0.22), d);
    const star = smoothstep(0.06, 0.0, d).mul(1.8);
    // Clip inside the crystal pane's rounded outline (inset 1 cm), antialiased over one pixel
    const CR = 0.012;
    const bq = abs(p).sub(vec2(PANE_W * 0.5 - 0.01 - CR, PANE_H * 0.5 - 0.01 - CR));
    const sdPane = length(max(bq, 0.0)).add(min(max(bq.x, bq.y), 0.0)).sub(CR);
    const aa = fwidth(sdPane).max(1e-5);
    const borderClip = smoothstep(aa, aa.negate(), sdPane);

    const level = heat.add(scar);
    const scarIce = vec3(0.86, 0.92, 1.0).mul(scar.mul(1.35));
    const hotCol = color.mul(heat.mul(3.4).add(0.35)).add(vec3(1.0, 0.94, 0.84).mul(heat.pow(2.0)).mul(1.6));
    mat.colorNode = hotCol.add(scarIce);
    mat.opacityNode = lines.add(facetFrost).add(star.mul(heat)).mul(front).mul(level).mul(borderClip).clamp(0, 1);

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
    d.mesh.position.set(0, 0, SLAB.D / 2 + 0.017);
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
      .to(d.scar, { value: o.scar ?? 0.24, duration: 0.5, ease: 'power1.out' }, 0.2)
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
