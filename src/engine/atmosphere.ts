import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  dot,
  float,
  length,
  normalView,
  positionViewDirection,
  positionWorld,
  sin,
  smoothstep,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { n1 } from './noise';

/**
 * Vault atmosphere, all in-engine and cheap (a handful of additive quads, one or two noise taps each):
 *  - raking light shafts falling through the fissures of the back wall, streaked with crepuscular rays (analytic
 *    sines bent by the shaft's own noise, no extra noise tap), and the luminous pools they leave on the floor;
 *  - a two-layer floor mist rolling around the plinth;
 *  - a travelling light bar that sweeps a player's inlay panel (victory);
 *  - the pedestal channel's spill on the basalt, leaking through the vernier ring's teeth.
 * Every layer follows the room ambience (`level`) and flares with the haze pulses of the OP flashes (`pulse`).
 */

export interface AtmosphereOptions {
  slitX: readonly number[];
  wallZ: number;
  floorY: number;
}

/** Direction the light rakes into the room (xz, unit): slightly across the table, towards the camera. */
export const RAKE = new THREE.Vector2(-0.34, 0.94).normalize();
const SHAFT_LEN = 21;
const SHAFT_H = 23;

function additive(): THREE.MeshBasicNodeMaterial {
  return new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    // Each sheet is a single plane. There is no back layer to sort separately.
    forceSinglePass: true,
    blending: THREE.AdditiveBlending,
  });
}

export class Atmosphere {
  readonly group = new THREE.Group();
  /** Room ambience 0..1 (dims with the vault lights). */
  readonly level = uniform(1);
  readonly tint = uniform(new THREE.Color('#FFE2B8'));
  /** Haze flash 0..1.5, decays on its own tween. */
  readonly pulse = uniform(0);
  readonly pulseColor = uniform(new THREE.Color('#FFFFFF'));
  /** Second sheet of every shaft + upper mist: dropped on the low quality tier. */
  private readonly extras: THREE.Object3D[] = [];
  /** The light shafts as sheets: what stands in for `Shafts` where the frame has no TRAA. */
  private readonly sheets: THREE.Object3D[] = [];
  /** The light that comes in through the fissures: room ambience and haze flashes. */
  readonly light: THREE.Node<'vec3'>;
  private low = false;
  private volumetric = false;

  constructor(o: AtmosphereOptions) {
    this.group.name = 'atmosphere';
    const lit = this.tint.mul(this.level).add(this.pulseColor.mul(this.pulse).mul(0.75)) as THREE.Node<'vec3'>;
    this.light = lit;

    // ── light shafts: vertical sheets leaving each fissure, with fine internal crepuscular ray striations
    const shaftMat = (gain: number, phase: number): THREE.MeshBasicNodeMaterial => {
      const m = additive();
      const along = uv().x; // 0 at the fissure, 1 at the far end
      const v = uv().y;
      const facing = abs(dot(normalView, positionViewDirection));
      const top = float(1).sub(along.mul(0.5));
      const body = smoothstep(top, top.sub(0.22), v).mul(smoothstep(0.0, 0.2, v));
      const coreBeam = smoothstep(top.sub(0.05), top.sub(0.18), v).mul(smoothstep(0.04, 0.26, v));
      const reach = float(1).sub(along).pow(1.55).mul(smoothstep(0.0, 0.025, along));
      const n = n1(
        vec2(positionWorld.x.add(positionWorld.z.mul(0.7)).mul(0.22).add(phase).add(time.mul(0.03)), positionWorld.y.mul(0.09).sub(time.mul(0.018))),
      );
      // Fine crepuscular ray streaks along the raking slope (0.48, the beam's top edge falls by 0.5): two sines at an
      // irrational ratio whose phase is bent by the shaft noise `n`, so they waver and drift without a second noise tap
      const rayCoord = v.add(along.mul(0.48)).mul(16.0).add(phase);
      const streakA = sin(rayCoord.add(n.mul(2.6)));
      const streakB = sin(rayCoord.mul(2.31).sub(n.mul(3.4)).add(time.mul(0.05)));
      const striations = streakA.mul(0.6).add(streakB.mul(0.4)).mul(0.2).add(0.72);
      const drift = n.mul(0.38).add(0.65).mul(striations);
      m.colorNode = lit.mul(float(1.0).add(coreBeam.mul(0.28)));
      // sheets seen edge-on fade out instead of drawing a hard line
      m.opacityNode = body.mul(reach).mul(drift).mul(smoothstep(0.04, 0.5, facing)).mul(gain);
      return m;
    };
    const shaftGeo = new THREE.PlaneGeometry(SHAFT_LEN, SHAFT_H);
    shaftGeo.translate(SHAFT_LEN / 2, 0, 0);
    const matA = shaftMat(0.092, 0);
    const matB = shaftMat(0.058, 7.3);

    // ── light pools on the floor, one per fissure
    const poolMat = additive();
    {
      const along = uv().x;
      const across = abs(uv().y.sub(0.5)).mul(2.0);
      const widen = along.mul(0.75).add(0.24);
      const band = smoothstep(widen, widen.mul(0.22), across);
      const hotSlit = smoothstep(0.22, 0.0, along).mul(smoothstep(0.35, 0.0, across)).mul(0.65);
      poolMat.colorNode = lit.mul(float(1.0).add(hotSlit));
      poolMat.opacityNode = band.mul(float(1).sub(along).pow(1.3)).mul(smoothstep(0.0, 0.02, along)).mul(0.175);
    }
    const poolGeo = new THREE.PlaneGeometry(SHAFT_LEN * 0.9, 2.8);
    poolGeo.translate(SHAFT_LEN * 0.45, 0, 0);
    poolGeo.rotateX(-Math.PI / 2);

    const yaw = Math.atan2(-RAKE.y, RAKE.x); // rotate +x onto the rake direction
    for (const x of o.slitX) {
      const centre = x === 0;
      for (const [i, mat] of [matA, matB].entries()) {
        const sheet = new THREE.Mesh(shaftGeo, mat);
        sheet.position.set(x, o.floorY + SHAFT_H / 2 + 1.6, o.wallZ + 0.3);
        sheet.rotation.y = yaw + (i === 0 ? -0.045 : 0.07);
        sheet.scale.set(centre ? 1 : 0.86, 1, 1);
        sheet.renderOrder = 9;
        this.group.add(sheet);
        this.sheets.push(sheet);
        if (i === 1) this.extras.push(sheet);
      }
      const pool = new THREE.Mesh(poolGeo, poolMat);
      pool.position.set(x, o.floorY + 0.012, o.wallZ + 0.4);
      pool.rotation.y = yaw;
      pool.renderOrder = 1;
      this.group.add(pool);
    }

    // ── floor mist rolling around the plinth
    const mistMat = additive();
    {
      const p = positionWorld;
      const a = n1(vec2(p.x.mul(0.16).add(time.mul(0.022)), p.z.mul(0.16).add(time.mul(0.011))));
      const b = n1(vec2(p.x.mul(0.47).sub(time.mul(0.03)).add(3.7), p.z.mul(0.47).add(time.mul(0.012)).add(1.3)));
      const cloud = smoothstep(-0.25, 0.85, a.add(b.mul(0.45)));
      const rim = smoothstep(1.0, 0.32, length(uv().sub(0.5).mul(2.0)));
      const facing = abs(dot(normalView, positionViewDirection));
      mistMat.colorNode = this.tint.mul(this.level.mul(0.5).add(0.08)).mul(vec3(0.92, 0.95, 1.0)).add(this.pulseColor.mul(this.pulse));
      mistMat.opacityNode = cloud.mul(rim).mul(smoothstep(0.02, 0.35, facing)).mul(0.045);
    }
    for (const [i, h] of [0.45, 1.05].entries()) {
      const mist = new THREE.Mesh(new THREE.PlaneGeometry(64, 46), mistMat);
      mist.rotation.x = -Math.PI / 2;
      mist.position.set(0, o.floorY + h, 0);
      mist.renderOrder = 2;
      this.group.add(mist);
      if (i === 1) this.extras.push(mist);
    }
    // Noise, tint and visibility animate, the sheets stay put.
    this.group.matrixAutoUpdate = false;
    for (const sheet of this.group.children) {
      sheet.updateMatrix();
      sheet.matrixAutoUpdate = false;
    }
  }

  setQuality(low: boolean): void {
    this.low = low;
    this.show();
  }

  /** The post chain draws the shafts (`Shafts`): the sheets leave. */
  setVolumetric(on: boolean): void {
    this.volumetric = on;
    this.show();
  }

  private show(): void {
    for (const o of this.sheets) o.visible = !this.volumetric;
    for (const o of this.extras) o.visible = !this.low && !(this.volumetric && this.sheets.includes(o));
  }
}

/* ──────────────────────────────────────────────────────────────────────────
   Panel light sweep: an additive bar of light that runs across a player's
   inlay panel. One pooled quad, parked under the floor when idle.
   ────────────────────────────────────────────────────────────────────────── */
export class PanelSweep {
  readonly mesh: THREE.Mesh;
  readonly pos = uniform(-0.4);
  readonly opacity = uniform(0);
  readonly color = uniform(new THREE.Color('#FFE7A8'));

  constructor() {
    const m = additive();
    const u = uv();
    // slanted band + a hairline core, softened towards the panel edges
    const d = u.x.add(u.y.sub(0.5).mul(0.22)).sub(this.pos);
    const band = smoothstep(0.2, 0.0, abs(d)).mul(0.5).add(smoothstep(0.018, 0.0, abs(d)));
    const wake = smoothstep(-0.55, 0.0, d).mul(smoothstep(0.02, 0.0, d)).mul(0.16);
    const edge = smoothstep(0.0, 0.08, u.y).mul(smoothstep(1.0, 0.92, u.y)).mul(smoothstep(0.0, 0.04, u.x)).mul(smoothstep(1.0, 0.96, u.x));
    m.colorNode = this.color.mul(1.5).add(vec3(1.0, 0.97, 0.9).mul(smoothstep(0.01, 0.0, abs(d)).mul(0.7)));
    m.opacityNode = band.add(wake).mul(edge).mul(this.opacity).min(1.0);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    this.mesh.rotation.x = -Math.PI / 2;
    this.mesh.renderOrder = 7;
    this.mesh.name = 'panel-sweep';
    this.park();
  }

  /** Lay the bar over a rectangle of the table top (x0 < x1, z0 < z1). */
  place(x0: number, x1: number, z0: number, z1: number, y: number, mirror: boolean): void {
    this.mesh.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
    // The quad is flat at z = 0. Mirror both x and its unused depth axis
    // so either winner can use the same WebGPU front-face pipeline.
    const sign = mirror ? -1 : 1;
    this.mesh.scale.set((x1 - x0) * sign, z1 - z0, sign);
  }

  park(): void {
    this.opacity.value = 0;
    this.mesh.position.set(0, -60, 0);
    this.mesh.scale.set(1, 1, 1);
  }
}

/**
 * Soft caustic spill of the pedestal channel light on the basalt around the base (6.6 × 6.6 plane: uv radius 1 =
 * 3.3 units). `vernierPhase` is the inner vernier ring's angle (rotation.y, any multiple of a tooth pitch away) and
 * `teeth` its tooth count: the light leaking between the teeth turns with the ring, kicks included.
 */
export function pedestalSpillMaterial(
  color: THREE.UniformNode<'color', THREE.Color>,
  intensity: THREE.UniformNode<'float', number>,
  vernierPhase: THREE.UniformNode<'float', number>,
  teeth: number,
): THREE.MeshBasicNodeMaterial {
  const m = additive();
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  // the plane lies with its +v axis on world −z, so atan(v, u) grows with the ring's rotation.y
  const ang = atan(q.y, q.x);
  const halo = smoothstep(0.89, 0.4, r).mul(smoothstep(0.41, 0.485, r));
  // bright contact line just outside the foot of the stepped foundation (r 1.45 units ≈ 0.44 uv)
  const rimRing = smoothstep(0.028, 0.0, abs(r.sub(0.462))).mul(0.55);
  const spokes = sin(ang.sub(vernierPhase).mul(teeth)).mul(0.08).add(0.92);
  const breathe = n1(uv().mul(5.0).add(vec2(time.mul(0.075), time.mul(0.031)))).mul(0.18).add(0.84);
  m.colorNode = color.mul(float(1.0).add(rimRing));
  m.opacityNode = halo.pow(1.55).mul(spokes).add(rimRing.mul(0.35)).mul(breathe).mul(intensity.mul(0.052).min(0.55));
  return m;
}
