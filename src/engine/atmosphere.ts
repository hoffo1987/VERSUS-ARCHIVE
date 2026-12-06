import * as THREE from 'three/webgpu';
import {
  abs,
  dot,
  float,
  length,
  mx_noise_float,
  normalView,
  positionViewDirection,
  positionWorld,
  smoothstep,
  time,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';

/**
 * Vault atmosphere, all in-engine and all cheap (a handful of additive quads, one noise tap each):
 *  - raking light shafts falling through the fissures of the back wall, with the pools they leave on the floor;
 *  - a slow floor mist around the plinth;
 *  - a travelling light bar that sweeps a player's inlay panel (victory).
 * Every layer follows the room ambience (`level`) and flares with the haze pulses of the OP flashes (`pulse`).
 */

export interface AtmosphereOptions {
  slitX: readonly number[];
  wallZ: number;
  floorY: number;
}

/** Direction the light rakes into the room (xz, unit): slightly across the table, towards the camera. */
const RAKE = new THREE.Vector2(-0.34, 0.94).normalize();
const SHAFT_LEN = 21;
const SHAFT_H = 23;

function additive(): THREE.MeshBasicNodeMaterial {
  return new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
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
  /** Second sheet of every shaft + the mist: dropped on the low quality tier. */
  private readonly extras: THREE.Object3D[] = [];

  constructor(o: AtmosphereOptions) {
    this.group.name = 'atmosphere';
    const lit = this.tint.mul(this.level).add(this.pulseColor.mul(this.pulse).mul(0.7));

    // ── light shafts: vertical sheets leaving each fissure, sinking as they cross the room
    const shaftMat = (gain: number, phase: number): THREE.MeshBasicNodeMaterial => {
      const m = additive();
      const along = uv().x; // 0 at the fissure, 1 at the far end
      const v = uv().y;
      const facing = abs(dot(normalView, positionViewDirection));
      const top = float(1).sub(along.mul(0.5));
      const body = smoothstep(top, top.sub(0.22), v).mul(smoothstep(0.0, 0.2, v));
      const reach = float(1).sub(along).pow(1.6).mul(smoothstep(0.0, 0.03, along));
      const n = mx_noise_float(
        vec3(positionWorld.x.mul(0.22).add(phase), positionWorld.y.mul(0.09).sub(time.mul(0.018)), positionWorld.z.mul(0.22).add(time.mul(0.03))),
      );
      const drift = n.mul(0.4).add(0.6);
      m.colorNode = lit;
      // sheets seen edge-on fade out instead of drawing a hard line
      m.opacityNode = body.mul(reach).mul(drift).mul(smoothstep(0.04, 0.5, facing)).mul(gain);
      return m;
    };
    const shaftGeo = new THREE.PlaneGeometry(SHAFT_LEN, SHAFT_H);
    shaftGeo.translate(SHAFT_LEN / 2, 0, 0);
    const matA = shaftMat(0.085, 0);
    const matB = shaftMat(0.055, 7.3);

    // ── light pools on the floor, one per fissure
    const poolMat = additive();
    {
      const along = uv().x;
      const across = abs(uv().y.sub(0.5)).mul(2.0);
      const widen = along.mul(0.75).add(0.25);
      const band = smoothstep(widen, widen.mul(0.25), across);
      poolMat.colorNode = lit;
      poolMat.opacityNode = band.mul(float(1).sub(along).pow(1.3)).mul(smoothstep(0.0, 0.02, along)).mul(0.16);
    }
    const poolGeo = new THREE.PlaneGeometry(SHAFT_LEN * 0.9, 2.6);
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
      const a = mx_noise_float(vec3(p.x.mul(0.16).add(time.mul(0.022)), p.z.mul(0.16), time.mul(0.03)));
      const b = mx_noise_float(vec3(p.x.mul(0.47).sub(time.mul(0.03)), p.z.mul(0.47).add(time.mul(0.012)), 3.7));
      const cloud = smoothstep(-0.25, 0.85, a.add(b.mul(0.45)));
      const rim = smoothstep(1.0, 0.35, length(uv().sub(0.5).mul(2.0)));
      const facing = abs(dot(normalView, positionViewDirection));
      mistMat.colorNode = this.tint.mul(this.level.mul(0.55).add(0.1)).add(this.pulseColor.mul(this.pulse));
      mistMat.opacityNode = cloud.mul(rim).mul(smoothstep(0.02, 0.35, facing)).mul(0.07);
    }
    for (const [i, h] of [0.45, 1.05].entries()) {
      const mist = new THREE.Mesh(new THREE.PlaneGeometry(64, 46), mistMat);
      mist.rotation.x = -Math.PI / 2;
      mist.position.set(0, o.floorY + h, 0);
      mist.renderOrder = 2;
      this.group.add(mist);
      if (i === 1) this.extras.push(mist);
    }
  }

  setQuality(low: boolean): void {
    for (const e of this.extras) e.visible = !low;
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
    m.colorNode = this.color.mul(1.5);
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
    this.mesh.scale.set((x1 - x0) * (mirror ? -1 : 1), z1 - z0, 1);
  }

  park(): void {
    this.opacity.value = 0;
    this.mesh.position.set(0, -60, 0);
    this.mesh.scale.set(1, 1, 1);
  }
}

/** Soft spill of the pedestal channel light on the basalt around the base. */
export function pedestalSpillMaterial(
  color: THREE.UniformNode<'color', THREE.Color>,
  intensity: THREE.UniformNode<'float', number>,
): THREE.MeshBasicNodeMaterial {
  const m = additive();
  const r = length(uv().sub(0.5)).mul(2.0);
  const halo = smoothstep(1.0, 0.42, r).mul(smoothstep(0.36, 0.5, r));
  const breathe = mx_noise_float(vec3(uv().mul(vec2(5.0, 5.0)), time.mul(0.25))).mul(0.2).add(0.8);
  m.colorNode = color;
  m.opacityNode = halo.pow(1.6).mul(breathe).mul(intensity.mul(0.085).min(0.6));
  return m;
}
