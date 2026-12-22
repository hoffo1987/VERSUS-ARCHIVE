import * as THREE from 'three/webgpu';
import {
  Discard,
  Fn,
  If,
  Loop,
  abs,
  cameraPosition,
  dot,
  exp,
  float,
  fract,
  frontFacing,
  max,
  min,
  modelWorldMatrix,
  modelWorldMatrixInverse,
  positionLocal,
  screenCoordinate,
  select,
  smoothstep,
  step,
  texture3D,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { DuelFlow } from '../sim/flow';
import type { Knob } from '../shared';
import { VOLUME_NOISE_SIZE, bakeVolumeNoise } from './noise';

/**
 * Raymarched volumes: a unit box (`BoxGeometry(1, 1, 1)`, scaled by its mesh) whose inside is a density field.
 * Each pixel walks the ray across the box in a fixed number of steps, starting a different fraction of a step in
 * (a per-pixel dither that TRAA turns into smooth gradients; without TRAA it stands still, so it never crawls),
 * and integrates light with Beer–Lambert: every step lets through `exp(−σ·ρ·ds)` of what is behind it and adds
 * what it emits or scatters. The result is premultiplied (colour already weighted, alpha = 1 − transmittance), so
 * a volume can both glow and darken what is behind it: fire with sooty tips, smoke that hides the slab.
 *
 * Drawn as a blended draw: no depth written, no motion (TemporalAA keeps the motion of what is behind). The box
 * is drawn on both sides: from outside only its front faces march (so it is hidden behind whatever is in front of
 * it), from inside the back ones. What stands inside the box is a card (`VolumeHandle.card`): the slab. The ray
 * stops on it, so the volume in front of the slab veils it and the volume behind it is hidden by it.
 */

export type Float = THREE.Node<'float'>;
export type V3 = THREE.Node<'vec3'>;
export type V4 = THREE.Node<'vec4'>;
export type FU = THREE.UniformNode<'float', number>;

/* ── the shared noise ───────────────────────────────────────────────────── */

let noiseTex: THREE.Data3DTexture | null = null;
let noiseFilled: () => void = () => {};
const noiseReady = new Promise<void>((r) => (noiseFilled = r));

/** Resolves once the noise has been baked (and starts the bake if nobody asked yet). The FX LAB's step mode waits on it. */
export function volumeNoiseReady(): Promise<void> {
  volumeNoise();
  return noiseReady;
}

/** The tileable noise volume every volume reads (repeat-wrapped; see noise.ts for the channels). */
export function volumeNoise(): THREE.Data3DTexture {
  if (noiseTex) return noiseTex;
  const n = VOLUME_NOISE_SIZE;
  const tex = new THREE.Data3DTexture(new Uint8Array(n * n * n * 4), n, n, n);
  tex.format = THREE.RGBAFormat;
  tex.type = THREE.UnsignedByteType;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = tex.wrapT = tex.wrapR = THREE.RepeatWrapping;
  tex.unpackAlignment = 1;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  noiseTex = tex;
  const fill = (data: Uint8Array): void => {
    (tex.image.data as Uint8Array).set(data);
    tex.needsUpdate = true;
    noiseFilled();
  };
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./noise.worker.ts', import.meta.url), { type: 'module' });
  } catch {
    worker = null;
  }
  const here = (): void => fill(bakeVolumeNoise());
  if (!worker) {
    here();
  } else {
    worker.onmessage = (e: MessageEvent<Uint8Array>) => {
      fill(e.data);
      worker?.terminate();
    };
    worker.onerror = () => {
      worker?.terminate();
      here();
    };
    worker.postMessage(null);
  }
  return tex;
}

/* ── the dither that turns with TRAA ────────────────────────────────────── */

const turn = uniform(0);
let turning = false;
turn.onFrameUpdate(() => (turning ? (turn.value + 0.618034) % 1 : 0));

/** With TRAA the start of every ray changes each frame (TRAA averages it); without it, it stands still. */
export function turnVolumeDither(on: boolean): void {
  turning = on;
}

/* ── the occluding card (the slab inside the volume) ────────────────────── */

export interface Card {
  /** origin, half axes and normal, in the volume's local space (written every frame by `VolumeHandle.update`) */
  o: Knob<THREE.Vector3>;
  u: Knob<THREE.Vector3>;
  v: Knob<THREE.Vector3>;
  n: Knob<THREE.Vector3>;
  on: Knob;
}

/** The card as the shader reads it. */
interface CardNodes {
  o: V3;
  u: V3;
  v: V3;
  n: V3;
  on: Float;
}

/** No card yet. */
export const noCard = () => ({ o: new THREE.Vector3(), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 1, 0), n: new THREE.Vector3(0, 0, 1), on: 0 });

/* ── the march ──────────────────────────────────────────────────────────── */

export interface Sample {
  /** extinction this step: density × σ, per world unit */
  sigma: Float;
  /** light scattered toward the eye, per unit of extinction (what lights smoke; linear HDR) */
  light: V3;
  /**
   * light the gas gives off by itself, per world unit (burning gas: it glows without blocking what is behind it,
   * so a flame stays see-through where it is hottest and only its soot darkens the room)
   */
  emit?: V3;
}

export interface MarchSpec {
  /** steps across the box (the loop is unrolled by the compiler: keep it modest) */
  steps: number;
  air?: DuelFlow | null;
  /** Local point in the box, with the air's local displacement and heat when simulated. */
  sample: (p: V3, drift?: V4) => Sample;
  /** optional: a far limit for the ray in local units (e.g. an opaque sphere inside), given eye and direction */
  stop?: (eye: V3, dir: V3) => Float;
}

/** Backtrace a short distance in the air. Three reads per clipped ray, independent of the march count. */
function rayFlow(air: DuelFlow, eye: V3, dir: V3, start: Float, span: Float): (k: Float) => V4 {
  const at = (t: Float): V4 => {
    const world = modelWorldMatrix.mul(vec4(eye.add(dir.mul(t)), 1)).xyz;
    const wind = air.sample(world).toVar();
    // Keep velocity magnitude through non-uniform scale. Limit travel while the box is growing from zero.
    const local = modelWorldMatrixInverse.mul(vec4(wind.xyz, 0)).xyz;
    return vec4(local.mul(0.065).clamp(-0.09, 0.09), wind.w).toVar();
  };
  const a = at(start);
  const m = at(start.add(span.mul(0.5)));
  const b = at(start.add(span));
  // Two linear segments, k = -1 at entry, 0 in the middle and 1 at the far end.
  const slope = b.sub(a).mul(0.5).toVar();
  const bend = a.add(b).mul(0.5).sub(m).toVar();
  return (k) => m.add(slope.mul(k)).add(bend.mul(abs(k)));
}

const _m = new THREE.Matrix4();
const _o = new THREE.Vector3();
const _a = new THREE.Vector3();

/** One volume in the scene: its mesh, its material and the card it stops at. */
export class VolumeHandle {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly card: Card;
  /** the card's source (usually `slab.body`) and its half size, or null */
  private cardSource: { obj: THREE.Object3D; hw: number; hh: number; show?: THREE.Object3D } | null = null;

  constructor(mesh: THREE.Mesh, material: THREE.MeshBasicNodeMaterial, card: Card) {
    this.mesh = mesh;
    this.material = material;
    this.card = card;
  }

  /** The ray stops on this rectangle (`hw` × `hh` half size, in `obj`'s xy plane) while `show` (or obj) is visible. */
  occludeWith(obj: THREE.Object3D, hw: number, hh: number, show?: THREE.Object3D): this {
    this.cardSource = { obj, hw, hh, show };
    return this;
  }

  /** Call every frame (before the render): moves the card into the volume's space. */
  update(): void {
    const c = this.cardSource;
    if (!c) {
      this.card.on.value = 0;
      return;
    }
    const shown = (c.show ?? c.obj).visible && c.obj.parent !== null;
    this.card.on.value = shown ? 1 : 0;
    if (!shown) return;
    this.mesh.updateWorldMatrix(true, false);
    c.obj.updateWorldMatrix(true, false);
    _m.copy(this.mesh.matrixWorld).invert().multiply(c.obj.matrixWorld);
    this.card.o.value.setFromMatrixPosition(_m);
    _o.copy(this.card.o.value);
    this.card.u.value.set(c.hw, 0, 0).applyMatrix4(_m).sub(_o);
    this.card.v.value.set(0, c.hh, 0).applyMatrix4(_m).sub(_o);
    _a.crossVectors(this.card.u.value, this.card.v.value).normalize();
    this.card.n.value.copy(_a);
  }
}

/** Light already weighted: what is drawn with it can glow and darken at once. */
export const premultiplied = (): THREE.MeshBasicNodeMaterial =>
  new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    premultipliedAlpha: true,
    blending: THREE.NormalBlending,
  });

/** The material of a volume that is there for good, with a program of its own. */
export function marchMaterial(spec: MarchSpec, amp: Float): { material: THREE.MeshBasicNodeMaterial; card: Card } {
  const none = noCard();
  const card = { o: uniform(none.o), u: uniform(none.u), v: uniform(none.v), n: uniform(none.n), on: uniform(none.on) };
  const material = premultiplied();
  material.outputNode = march(spec, amp, card);
  return { material, card };
}

/**
 * What a volume shows: the ray across the unit box, clipped by the card, sampled `spec.steps` times.
 * `amp` scales the whole thing (0 = nothing drawn but the program stays bound).
 */
export function march(spec: MarchSpec, amp: Float, card: CardNodes): V4 {
  const N = spec.steps;

  return Fn(() => {
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.toVar();
    const dir = positionLocal.sub(eye).normalize().toVar();

    // outside the box only the front faces march, inside only the back ones
    const inside = step(max(max(abs(eye.x), abs(eye.y)), abs(eye.z)), float(0.5));
    const front = select(frontFacing, float(1), float(0));
    If(abs(front.sub(float(1).sub(inside))).greaterThan(0.5), () => {
      Discard();
    });

    // entry and exit of the unit box
    const inv = vec3(1.0).div(dir);
    const ta = vec3(-0.5).sub(eye).mul(inv);
    const tb = vec3(0.5).sub(eye).mul(inv);
    const tmin = min(ta, tb);
    const tmax = max(ta, tb);
    const t0 = max(max(max(tmin.x, tmin.y), tmin.z), float(0)).toVar();
    const t1 = min(min(tmax.x, tmax.y), tmax.z).toVar();

    // the card: the ray stops where it meets it
    const denom = dot(dir, card.n);
    const tc = dot(card.o.sub(eye), card.n).div(denom.add(select(denom.greaterThanEqual(0), float(1e-6), float(-1e-6))));
    const hit = eye.add(dir.mul(tc)).sub(card.o);
    const su = dot(hit, card.u).div(max(dot(card.u, card.u), 1e-8));
    const sv = dot(hit, card.v).div(max(dot(card.v, card.v), 1e-8));
    const onCard = step(abs(su), float(1)).mul(step(abs(sv), float(1))).mul(step(t0, tc)).mul(card.on);
    t1.assign(mix1(t1, min(t1, tc), onCard));
    if (spec.stop) t1.assign(min(t1, spec.stop(eye, dir)));

    const span = max(t1.sub(t0), float(0));
    const ds = span.div(N);
    // world length of one local unit along this ray (the box is scaled, maybe unevenly)
    const unit = modelWorldMatrix.mul(vec4(dir, 0.0)).xyz.length();
    const dsW = ds.mul(unit);
    // interleaved gradient noise, turned every frame under TRAA
    const ign = fract(float(52.9829189).mul(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715)))));
    const j = fract(ign.add(turn));
    const drift = spec.air ? rayFlow(spec.air, eye, dir, t0, span) : undefined;

    const T = float(1).toVar();
    const C = vec3(0).toVar();
    Loop({ start: 0, end: N, type: 'int', condition: '<' }, ({ i }) => {
      const stepIndex = float(i).add(j);
      const t = t0.add(ds.mul(stepIndex));
      const p = eye.add(dir.mul(t)).toVar();
      // the field fades out before the box's faces: no volume ever shows the box it is drawn in
      const fade = smoothstep(0.5, 0.43, max(max(abs(p.x), abs(p.y)), abs(p.z)));
      const s = spec.sample(p, drift?.(stepIndex.mul(2 / N).sub(1)));
      const a = float(1).sub(exp(s.sigma.mul(fade).mul(dsW).negate()));
      C.addAssign(s.light.mul(a).mul(T));
      if (s.emit) C.addAssign(s.emit.mul(fade).mul(dsW).mul(T));
      T.mulAssign(float(1).sub(a));
    });
    const alpha = float(1).sub(T).mul(amp);
    return vec4(C.mul(amp), alpha);
  })() as V4;
}

/** mix for floats without importing the overloads twice */
function mix1(a: Float, b: Float, t: Float): Float {
  return a.add(b.sub(a).mul(t)) as Float;
}

/** Reads the noise volume at a local point (scaled into texture space by the caller); level 0, no mipmaps. */
export function noiseAt(uvw: V3): V4 {
  return texture3D(volumeNoise(), uvw, float(0)) as unknown as V4;
}

/** A unit box mesh for a volume (one geometry for all). */
let unitBox: THREE.BoxGeometry | null = null;
export function volumeBox(): THREE.BoxGeometry {
  if (!unitBox) unitBox = new THREE.BoxGeometry(1, 1, 1);
  return unitBox;
}
