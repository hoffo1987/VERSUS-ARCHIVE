import * as THREE from 'three/webgpu';
import { abs, exp, float, max, pow, smoothstep, uniform, uv, vec2 } from 'three/tsl';
import type { FxScope } from '../VFXManager';
import { toVec3, type Vec3In } from '../particles';

type FU = THREE.UniformNode<'float', number>;

export interface FlareOptions {
  color?: THREE.ColorRepresentation;
  /** World width of the streak (default 7: an anamorphic line across the frame). */
  width?: number;
  /** World height of the quad (the core's glow; default 0.9). */
  height?: number;
  /** Peak brightness (default 2.4; > 1 blooms). */
  intensity?: number;
}

export interface Flare {
  readonly mesh: THREE.Mesh;
  /** 0..1 — animate it (the flare is created at 0). */
  readonly amount: FU;
}

/**
 * Anamorphic lens flare: a thin horizontal streak with a hot core, always facing the camera (and level with the
 * frame, whatever the dutch angle). Additive; created invisible, animate `amount` on the timeline.
 */
export function createFlare(fx: FxScope, at: Vec3In, o: FlareOptions = {}): Flare {
  const amount = uniform(0);
  const inten = uniform(o.intensity ?? 2.4);
  const col = uniform(new THREE.Color(o.color ?? '#FFE2B0'));
  const m = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fog: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: THREE.AdditiveBlending,
    }),
  );
  const q = uv().sub(0.5).mul(vec2(2, 2));
  const ax = abs(q.x);
  const ay = abs(q.y);
  const streak = exp(ay.mul(-26.0)).mul(pow(max(float(1).sub(ax), 0.0), 2.2));
  const core = exp(q.length().mul(-9.0)).mul(1.4);
  const halo = smoothstep(0.42, 0.0, q.mul(vec2(0.35, 1)).length()).mul(0.25);
  m.colorNode = col.mul(inten).mul(amount);
  m.opacityNode = streak.add(core).add(halo).mul(amount).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.width ?? 7, o.height ?? 0.9), m);
  mesh.name = 'cutscene-flare';
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  toVec3(at, mesh.position);
  fx.add(mesh);
  const cam = fx.camera;
  const face = () => mesh.quaternion.copy(cam.quaternion);
  face();
  fx.onUpdate(face);
  return { mesh, amount };
}
