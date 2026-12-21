import * as THREE from 'three/webgpu';
import { exp2, mix, texture3D, uniform } from 'three/tsl';
import gsap from 'gsap';
import type { BakeReply, BakeRequest } from './bake.worker';
import { toHalf } from './color';
import { INVERSE_SIZE, LOOKS, LUT_SIZE, bake, bakeInverse, identity, type Moment } from './looks';

export type { Moment } from './looks';

/** A colour (sRGB-encoded, 0..1) to the coordinates of its lattice cell centre in an n³ LUT. */
const cell = (c: THREE.Node<'vec3'>, n: number): THREE.Node<'vec3'> => c.clamp(0, 1).mul((n - 1) / n).add(0.5 / n) as THREE.Node<'vec3'>;

function lut3(data: Uint8Array | Uint16Array, n: number, type: THREE.TextureDataType): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(data, n, n, n);
  t.format = THREE.RGBAFormat;
  t.type = type;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.generateMipmaps = false;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/**
 * The displays' inverse (see `bakeInverse`): until its bake is in, a crude stand-in (the colour itself).
 * One for the page: every display samples it.
 */
const DISPLAY_INVERSE = (() => {
  const f = bakeInverse(INVERSE_SIZE, true);
  const h = new Uint16Array(f.length);
  for (let i = 0; i < f.length; i++) h[i] = toHalf(f[i]!);
  return lut3(h, INVERSE_SIZE, THREE.HalfFloatType);
})();

/**
 * The scene-referred colour (before the post chain's contrast and vignette) that AgX and the base look show as
 * `enc` (sRGB-encoded): what a display in the scene emits so that its colours come out as drawn.
 */
export function displayScene(enc: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  return exp2(texture3D(DISPLAY_INVERSE, cell(enc, INVERSE_SIZE)).rgb) as THREE.Node<'vec3'>;
}

/** The order of the bakes: what the boot shows first, the displays, then the match in its order. */
const JOBS: (Moment | 'inverse')[] = ['title', 'inverse', 'draft', 'showdown', 'mythic', 'sudden', 'victory0', 'victory1'];

/**
 * The colour grade of the frame after AgX: a 3D LUT per moment of the match (`LOOKS`), baked in-engine, and a
 * crossfade between two of them on the GPU. A moment changed mid-fade fades on from what is on screen.
 *
 * `set` is the moment the match is in; `hold` lays one over it for a while (a mythic cinematic), `release`
 * lifts it.
 */
export class Grade {
  private readonly fromData = identity();
  private readonly toData = identity();
  private readonly from = lut3(this.fromData, LUT_SIZE, THREE.UnsignedByteType);
  private readonly to = lut3(this.toData, LUT_SIZE, THREE.UnsignedByteType);
  private readonly t = uniform(1);
  private readonly baked = new Map<Moment, Uint8Array>();
  private base: Moment = 'title';
  private held: Moment | null = null;
  /** the moment in `to` (null: none yet, the frame is AgX alone) */
  private shown: Moment | null = null;
  private fade: gsap.core.Tween | null = null;
  /** a moment asked for before its bake was in, and the fade it asked for */
  private waiting: { moment: Moment; duration: number } | null = null;

  constructor() {
    let worker: Worker | null = null;
    try {
      worker = new Worker(new URL('./bake.worker.ts', import.meta.url), { type: 'module' });
    } catch {
      worker = null;
    }
    if (!worker) {
      this.bakeHere();
      return;
    }
    // This batch is the worker's entire lifetime. Release its heap after
    // transferring the last LUT instead of keeping a second JS context idle.
    let remaining = JOBS.length;
    worker.onmessage = (e: MessageEvent<BakeReply>) => {
      this.take(e.data);
      if (--remaining === 0) worker.terminate();
    };
    worker.onerror = () => {
      worker?.terminate();
      this.bakeHere();
    };
    worker.postMessage({ jobs: JOBS } satisfies BakeRequest);
  }

  /** The look on the frame: `enc` is AgX's output, sRGB-encoded; so is what comes back. */
  apply(enc: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
    const uvw = cell(enc, LUT_SIZE);
    return mix(texture3D(this.from, uvw).rgb, texture3D(this.to, uvw).rgb, this.t) as THREE.Node<'vec3'>;
  }

  /** The moment the match is in (under a held one, it waits for the release). */
  set(moment: Moment, duration = 1): void {
    this.base = moment;
    if (!this.held) this.go(moment, duration);
  }

  /** A moment over the match's own, until `release`. */
  hold(moment: Moment, duration = 0.6): void {
    this.held = moment;
    this.go(moment, duration);
  }

  release(duration = 0.9): void {
    if (!this.held) return;
    this.held = null;
    this.go(this.base, duration);
  }

  /** Where the grade is (diagnostics). */
  get state(): { moment: Moment | null; base: Moment; held: Moment | null; t: number; baked: Moment[] } {
    return { moment: this.shown, base: this.base, held: this.held, t: this.t.value, baked: [...this.baked.keys()] };
  }

  private go(moment: Moment, duration: number): void {
    const data = this.baked.get(moment);
    if (!data) {
      this.waiting = { moment, duration };
      return;
    }
    this.waiting = null;
    if (moment === this.shown) return;
    // what is on screen becomes the start of the fade
    const t = this.t.value;
    if (t >= 1) this.fromData.set(this.toData);
    else if (t > 0) for (let i = 0; i < this.fromData.length; i++) this.fromData[i] = Math.round(this.fromData[i]! + (this.toData[i]! - this.fromData[i]!) * t);
    this.toData.set(data);
    this.from.needsUpdate = true;
    this.to.needsUpdate = true;
    // the first look snaps in: the frame had none
    const first = this.shown === null;
    this.shown = moment;
    this.fade?.kill();
    if (first || duration <= 0) this.t.value = 1;
    else {
      this.t.value = 0;
      this.fade = gsap.to(this.t, { value: 1, duration, ease: 'sine.inOut', onComplete: () => (this.fade = null) });
    }
  }

  private take(reply: BakeReply): void {
    if (reply.job === 'inverse') {
      (DISPLAY_INVERSE.image.data as Uint16Array).set(reply.data);
      DISPLAY_INVERSE.needsUpdate = true;
      return;
    }
    this.baked.set(reply.job, reply.data);
    if (this.shown === null) this.go(this.held ?? this.base, 0);
    else if (this.waiting?.moment === reply.job) this.go(reply.job, this.waiting.duration);
  }

  /** No worker: the same bakes here, one per idle moment. */
  private bakeHere(): void {
    const next = (i: number): void => {
      const job = JOBS[i];
      if (!job) return;
      if (job === 'inverse') {
        const f = bakeInverse();
        const data = new Uint16Array(f.length);
        for (let k = 0; k < f.length; k++) data[k] = toHalf(f[k]!);
        this.take({ job, data });
      } else this.take({ job, data: bake(LOOKS[job]) });
      setTimeout(() => next(i + 1), 0);
    };
    setTimeout(() => next(0), 0);
  }
}
