import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { Fn, If, clamp, exp, float, length, luminance, max, mix, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { crisp } from '../../engine/detail';
import { n1 } from '../../engine/noise';
import type { Screen } from './kit';

type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;

/**
 * How one change of the backboard travels across it.
 *  - `radial`: a ring of light opening from `origin` (a change of mode, a word in the middle);
 *  - `sweep`:  a slanted front crossing the whole board in `dir` (the turn passing from one seat to the other);
 *  - `local`:  each changed patch ripples from its own centre (a mark lighting up, a counter ticking).
 */
export interface WaveSpec {
  kind: 'radial' | 'sweep' | 'local';
  /** `radial`: where the ring opens, in uv of the display */
  origin?: readonly [number, number];
  /** `sweep`: +1 left to right, −1 right to left */
  dir?: 1 | -1;
  /** the colour of the light the front carries */
  tint: string;
  /** `sweep`: the colour it arrives with at the far end (it leaves in `tint`, white-hot in between) */
  tintTo?: string;
  /** how far the front drags the content, in board heights (default: by kind) */
  smear?: number;
  /** 0..1: how much of the unchanged display the front lights as it passes (a change of mode lights all of it) */
  fill: number;
  /** strength of the front's light */
  glow: number;
  /** seconds, settle included */
  duration: number;
  /** The display was struck. Run the front over the current frame, with no change of print. */
  struck?: boolean;
}

/** resolution of the change mask (the display is 4096 wide: one cell is 8 × 8 of its pixels) */
const MW = 512;
const NEIGHBOURS = [-1, 1, -MW, MW] as const;
/** a pixel of the low-resolution frames counts as changed past this difference (0..255, any channel) */
const THRESHOLD = 6;
/** the changed pixels grow by this much (mask cells) into patches, then soften by about as much */
const GROW = 4;
const HALO = 6;
/** taps of the streak the front drags the content into */
const TAPS = 7;
/** slant of the sweep's front, in board heights across its height */
const TILT = 0.6;

/**
 * The backboard's transitions: two frames (what is shown, what comes next) and a wave of light that turns one into
 * the other where, and only where, they differ.
 *
 * Before each wave the two frames are compared at low resolution: the changed pixels grow into soft patches (the
 * mask), and each patch gets its centre and the distance of every cell from it. Outside the mask the display does
 * not move at all, so a counter that ticks ripples alone while the rest of the board stays still and sharp. Inside
 * it the front passes: ahead of it the old content brightens and streaks in the direction of travel, at its edge a
 * thin line of light (with real bloom: it is added after the display's colour correction), behind it the new
 * content condenses out of the streak, over-bright and tinted, and settles to its true colours.
 *
 * The frames ping-pong: when a wave lands the two textures swap roles, nothing is copied or uploaded again.
 */
export class BoardWave {
  /** the display's colour, before its grade (see `displayMaterial`) */
  readonly content: V3;
  /** the front's light, scene-referred (it blooms) */
  readonly light: V3;
  /** 0..1: how much of what is shown here the front is turning over now (for the temporal antialiasing) */
  readonly renewed: THREE.Node<'float'>;

  private a: Screen;
  private b: Screen;
  private readonly curT: THREE.TextureNode;
  private readonly nextT: THREE.TextureNode;
  private readonly aspect: number;
  private readonly mh: number;

  /** each frame is also sketched at the mask's resolution, on the CPU: comparing those reads nothing back from the GPU */
  private sa: CanvasRenderingContext2D;
  private sb: CanvasRenderingContext2D;
  private readonly samples = new WeakMap<CanvasRenderingContext2D, Uint8ClampedArray>();
  private cachedMask: { radius: number } | null = null;
  private readonly diff: Uint8Array;
  private readonly region: Uint8Array;
  private readonly tmp8: Uint8Array;
  private readonly labels: Int32Array;
  private readonly queue: Int32Array;
  private readonly soft: Float32Array;
  private readonly tmpF: Float32Array;
  private readonly maskData: Uint8Array;
  private readonly mask: THREE.DataTexture;

  private readonly U = {
    front: uniform(-1),
    w: uniform(0.3),
    origin: uniform(new THREE.Vector2()),
    sweep: uniform(0),
    local: uniform(0),
    dir: uniform(1),
    invD: uniform(1),
    na: uniform(0.05),
    fill: uniform(0),
    glow: uniform(1),
    smear: uniform(0.3),
    coreK: uniform(0.08),
    live: uniform(0),
    seed: uniform(new THREE.Vector2()),
    tint: uniform(new THREE.Color('#FFE6BE')),
    tintTo: uniform(new THREE.Color('#FFE6BE')),
    blur: uniform(3.2),
  };
  private readonly prog = { p: 0 };
  private span: [number, number] = [0, 1];
  private tween: gsap.core.Tween | null = null;
  private done: (() => void) | null = null;
  private struck = false;

  constructor(a: Screen, b: Screen, aspect: number) {
    this.a = a;
    this.b = b;
    this.aspect = aspect;
    const mh = Math.max(8, Math.round((MW * a.h) / a.w));
    this.mh = mh;
    const n = MW * mh;
    const sketch = (): CanvasRenderingContext2D => {
      const c = document.createElement('canvas');
      c.width = MW;
      c.height = mh;
      const g = c.getContext('2d', { willReadFrequently: true })!;
      g.setTransform(MW / a.w, 0, 0, mh / a.h, 0, 0);
      return g;
    };
    this.sa = sketch();
    this.sb = sketch();
    this.diff = new Uint8Array(n);
    this.region = new Uint8Array(n);
    this.tmp8 = new Uint8Array(n);
    this.labels = new Int32Array(n);
    this.queue = new Int32Array(n);
    this.soft = new Float32Array(n);
    this.tmpF = new Float32Array(n);
    // Only the coverage and distance channels are sampled. Both stay at eight bits.
    this.maskData = new Uint8Array(n * 2);
    this.mask = new THREE.DataTexture(this.maskData, MW, mh, THREE.RGFormat, THREE.UnsignedByteType);
    this.mask.magFilter = THREE.LinearFilter;
    this.mask.minFilter = THREE.LinearFilter;
    this.mask.generateMipmaps = false;
    this.mask.colorSpace = THREE.NoColorSpace;
    this.mask.name = 'backboard-wave-mask';
    this.mask.needsUpdate = true;

    this.curT = crisp(texture(a.map));
    this.nextT = crisp(texture(b.map));
    // A strike temporarily binds the same screen twice, including during shader warm-up.
    this.nextT.mergeable = false;
    const U = this.U;
    const A = aspect;
    const u = uv();
    const board = u.mul(vec2(A, 1));
    const rel = board.sub(U.origin);
    const dRad = length(rel);
    const dSweep = rel.x.mul(U.dir).add(u.y.sub(0.5).mul(TILT));
    const maskT = texture(this.mask, u);
    const m = maskT.sample(u);
    // the distance the front has to travel to reach this pixel (0..1 of its whole run), roughened by noise
    const dist = mix(mix(dRad, dSweep, U.sweep).mul(U.invD), m.g, U.local).add(n1(board.mul(0.9).add(U.seed)).mul(U.na));
    // 0: not reached yet, 1: settled
    const k = clamp(U.front.sub(dist).div(U.w), 0, 1);
    const fx = max(m.r, U.fill.mul(0.3)).mul(U.live);
    const gm = max(m.r, U.fill).mul(U.live);
    const swap = smoothstep(0.3, 0.62, k);
    const excite = smoothstep(0, 0.42, k).mul(smoothstep(1, 0.5, k));
    const cz = k.sub(0.5).div(U.coreK);
    const core = exp(cz.mul(cz).negate());

    // which way the front travels here, on the board: out of the origin, across, or out of the patch's centre
    const radDir = rel.div(max(dRad, 1e-3));
    const ex = 2 / MW;
    const ey = 2 / mh;
    const gx = maskT.sample(u.add(vec2(ex, 0))).g.sub(maskT.sample(u.sub(vec2(ex, 0))).g).div(2 * ex * A);
    const gy = maskT.sample(u.add(vec2(0, ey))).g.sub(maskT.sample(u.sub(vec2(0, ey))).g).div(2 * ey);
    const grad = vec2(gx, gy);
    const locDir = grad.div(max(length(grad), 1e-4));
    const dir = mix(mix(radDir, vec2(U.dir, 0), U.sweep), locDir, U.local) as V2;

    // the light's colour: the wave's own, or (a sweep) the seat it leaves, white-hot across the middle, the seat it
    // reaches (straight from one seat's colour to the other's it would cross a third colour)
    const hotWhite = vec3(1, 0.93, 0.82);
    const along = clamp(dSweep.mul(U.invD), 0, 1);
    const color = mix(mix(U.tint, hotWhite, smoothstep(0.05, 0.5, along)), U.tintTo, smoothstep(0.5, 0.95, along));
    const tint = mix(U.tint, color, U.sweep);

    const lit = excite.mul(fx);
    const step = dir.div(vec2(A, 1)).mul(lit.mul(U.smear).div(TAPS - 1));
    const bias = lit.mul(U.blur);
    const streak = (t: THREE.TextureNode): V3 => {
      let acc = t.sample(u).bias(bias).rgb as V3;
      for (let i = 1; i < TAPS; i++) acc = acc.add(t.sample(u.sub(step.mul(i))).bias(bias).rgb);
      return acc.div(TAPS);
    };
    // At rest every tap is at the same UV with zero bias and the displayed frame is always curT.
    const shown = Fn(() => {
      const rgb = vec3(0).toVar();
      If(U.live.greaterThan(0), () => {
        rgb.assign(mix(streak(this.curT), streak(this.nextT), swap));
      }).Else(() => {
        rgb.assign(this.curT.sample(u).bias(float(0)).rgb);
      });
      return rgb;
    })();
    const lifted = shown.mul(lit.mul(0.55).add(1));
    this.content = mix(lifted, tint.mul(luminance(lifted).mul(1.5).add(0.05)), lit.mul(0.3)) as V3;
    this.renewed = clamp(lit.mul(3), 0, 1);
    // a white-hot line at the front inside a halo of the wave's colour
    const hot = mix(tint, hotWhite, 0.6);
    this.light = tint
      .mul(excite.mul(0.4))
      .add(hot.mul(core))
      .mul(gm.mul(U.glow))
      .mul(luminance(shown).mul(0.95).add(0.26)) as V3;
  }

  /** what is on the display (draw nothing on it) */
  get cur(): Screen {
    return this.a;
  }

  /** the frame the next wave turns the display into: draw it, `commit()`, then `play()` */
  get next(): Screen {
    return this.b;
  }

  /** draw the next frame here too, in the display's own coordinates (it is scaled down to the mask) */
  get nextSketch(): CanvasRenderingContext2D {
    this.samples.delete(this.sb);
    this.cachedMask = null;
    return this.sb;
  }

  get running(): boolean {
    return this.tween !== null;
  }

  /**
   * Turn the display into `next` (only when no wave is `running`: its `next` is the frame it is turning into).
   * Calls `onDone` once it has landed (at once, without any wave, when nothing visible changed).
   */
  play(spec: WaveSpec, onDone: () => void): void {
    this.struck = !!spec.struck;
    // The absolute difference is symmetric: a return to the preceding frame reuses the same mask.
    // A non-local mask (radius 0) lacks the distance field needed by a local wave.
    const local = spec.kind === 'local';
    if (this.struck) this.cachedMask = null;
    else if (!this.cachedMask || (local && !this.cachedMask.radius)) this.cachedMask = this.analyse(local);
    const patch = this.cachedMask;
    if (!patch) {
      if (!this.struck) {
        this.land();
        onDone();
        return;
      }
      this.nextT.value = this.a.map;
      this.maskData.fill(0);
      this.mask.needsUpdate = true;
    }
    const U = this.U;
    const A = this.aspect;
    let dmax: number;
    let w: number;
    let na: number;
    let reach: number;
    let ease = 'sine.out';
    U.sweep.value = 0;
    U.local.value = 0;
    if (spec.kind === 'sweep') {
      const dir = spec.dir ?? 1;
      U.sweep.value = 1;
      U.dir.value = dir;
      U.origin.value.set(dir > 0 ? -TILT / 2 : A + TILT / 2, 0.5);
      dmax = A + TILT;
      w = 2.6 / dmax;
      na = 0.3 / dmax;
      reach = dmax;
      ease = 'sine.inOut';
    } else if (spec.kind === 'radial') {
      const ox = (spec.origin?.[0] ?? 0.5) * A;
      const oy = spec.origin?.[1] ?? 0.5;
      U.origin.value.set(ox, oy);
      dmax = spec.fill > 0 ? Math.max(Math.hypot(ox, Math.max(oy, 1 - oy)), Math.hypot(A - ox, Math.max(oy, 1 - oy))) : this.reachFrom(ox, oy);
      dmax = Math.max(dmax, 0.6);
      w = clamp01(1.8 / dmax, 0.22, 0.6);
      na = 0.32 / dmax;
      reach = dmax;
    } else {
      U.local.value = 1;
      U.origin.value.set(A / 2, 0.5);
      dmax = 1;
      w = 0.55;
      na = 0.1;
      reach = patch?.radius ?? 1;
    }
    U.invD.value = 1 / dmax;
    U.w.value = w;
    U.na.value = na;
    U.coreK.value = clamp01(0.075 / (w * reach), 0.035, 0.2);
    // words in the middle streak less than a whole board turning over
    const text = spec.kind === 'radial' && spec.fill === 0;
    U.smear.value = spec.smear ?? (spec.kind === 'local' ? Math.min(0.2, reach * 0.6) : text ? 0.2 : 0.34);
    U.blur.value = text ? 2.3 : 3.2;
    U.fill.value = spec.fill;
    U.glow.value = spec.glow;
    U.tint.value.set(spec.tint);
    U.tintTo.value.set(spec.tintTo ?? spec.tint);
    U.seed.value.set(Math.random() * 8, Math.random() * 8);
    U.live.value = 1;
    this.span = [-na - 0.02, 1 + na + w + 0.01];
    // a ring that only crosses a few patches runs shorter than one that opens the whole board
    const duration = spec.kind === 'radial' && spec.fill === 0 ? Math.min(spec.duration, 0.5 + dmax * 0.07) : spec.duration;
    this.prog.p = 0;
    this.setFront(0);
    this.done = onDone;
    this.tween = gsap.to(this.prog, {
      p: 1,
      duration,
      ease,
      onUpdate: () => this.setFront(this.prog.p),
      onComplete: () => {
        this.tween = null;
        this.land();
        const cb = this.done;
        this.done = null;
        cb?.();
      },
    });
  }

  /** Bring the running wave to its end quickly (a new frame is waiting). */
  rush(maxLeft = 0.16): void {
    const t = this.tween;
    if (!t) return;
    const left = (1 - t.progress()) * t.duration();
    if (left > maxLeft) t.timeScale(Math.max(t.timeScale(), left / maxLeft));
  }

  /** Stop the running wave and show its frame at once (`onDone` is not called). */
  cut(): void {
    if (!this.tween) return;
    this.tween.kill();
    this.tween = null;
    this.done = null;
    this.land();
  }

  /** The frame `next` becomes the one shown: the textures swap roles. */
  land(): void {
    if (!this.struck) {
      [this.a, this.b] = [this.b, this.a];
      [this.sa, this.sb] = [this.sb, this.sa];
    }
    this.struck = false;
    this.curT.value = this.a.map;
    this.nextT.value = this.b.map;
    this.U.live.value = 0;
    this.setFront(0);
  }

  private setFront(p: number): void {
    this.U.front.value = this.span[0] + (this.span[1] - this.span[0]) * p;
  }

  /** The farthest point of the mask from (ox, oy), in board units. */
  private reachFrom(ox: number, oy: number): number {
    const { soft, mh } = this;
    const A = this.aspect;
    let d2 = 0;
    for (let y = 0; y < mh; y++) {
      const by = 1 - (y + 0.5) / mh;
      for (let x = 0; x < MW; x++) {
        if (soft[y * MW + x]! < 0.02) continue;
        const dx = ((x + 0.5) / MW) * A - ox;
        const dy = by - oy;
        d2 = Math.max(d2, dx * dx + dy * dy);
      }
    }
    return Math.sqrt(d2) + A / MW;
  }

  /** Each painted sketch is read once, even though it participates in two consecutive transitions. */
  private pixels(ctx: CanvasRenderingContext2D): Uint8ClampedArray {
    let data = this.samples.get(ctx);
    if (!data) {
      data = ctx.getImageData(0, 0, MW, this.mh).data;
      this.samples.set(ctx, data);
    }
    return data;
  }

  /**
   * Compare the two frames: writes the mask (R: soft patches of change, G: each cell's distance from the centre of
   * its patch, 0..1) and returns the largest patch's radius, or null when nothing visible changed.
   */
  private analyse(local: boolean): { radius: number } | null {
    const { mh, diff, region, tmp8, labels, queue, soft, tmpF, maskData } = this;
    const n = MW * mh;
    const A = this.aspect;
    const pa = this.pixels(this.sa);
    const pb = this.pixels(this.sb);
    let any = false;
    for (let i = 0; i < n; i++) {
      const j = i * 4;
      const d = Math.max(Math.abs(pa[j]! - pb[j]!), Math.abs(pa[j + 1]! - pb[j + 1]!), Math.abs(pa[j + 2]! - pb[j + 2]!));
      const c = d > THRESHOLD ? 1 : 0;
      diff[i] = c;
      if (c) any = true;
    }
    if (!any) return null;

    // the changed pixels grow into patches (separable square dilation)
    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < MW; x++) {
        let v = 0;
        for (let k = Math.max(0, x - GROW); k <= Math.min(MW - 1, x + GROW) && !v; k++) v = diff[y * MW + k]!;
        tmp8[y * MW + x] = v;
      }
    }
    for (let y = 0; y < mh; y++) {
      for (let x = 0; x < MW; x++) {
        let v = 0;
        for (let k = Math.max(0, y - GROW); k <= Math.min(mh - 1, y + GROW) && !v; k++) v = tmp8[k * MW + x]!;
        region[y * MW + x] = v;
      }
    }

    // All waves use the red coverage channel. Only a local ripple reads the green distance field.
    soft.set(region);
    for (let pass = 0; pass < 2; pass++) {
      blur(soft, tmpF, MW, mh, 2, true);
      blur(tmpF, soft, MW, mh, 2, false);
    }
    this.mask.needsUpdate = true;
    for (let y = 0; y < mh; y++) {
      let out = (mh - 1 - y) * MW * 2;
      for (let i = y * MW; i < (y + 1) * MW; i++, out += 2) {
        maskData[out] = Math.round(Math.min(1, soft[i]!) * 255);
      }
    }
    if (!local) return { radius: 0 };

    // patches: connected regions, each with its centre and radius (board units)
    labels.fill(-1);
    const cx: number[] = [];
    const cy: number[] = [];
    const rad: number[] = [];
    const bx = (i: number): number => (((i % MW) + 0.5) / MW) * A;
    const by = (i: number): number => 1 - (Math.floor(i / MW) + 0.5) / mh;
    for (let s = 0; s < n; s++) {
      if (!region[s] || labels[s]! >= 0) continue;
      const id = cx.length;
      let head = 0;
      let tail = 0;
      queue[tail++] = s;
      labels[s] = id;
      let sx = 0;
      let sy = 0;
      while (head < tail) {
        const i = queue[head++]!;
        sx += bx(i);
        sy += by(i);
        const x = i % MW;
        for (let k = 0; k < 4; k++) {
          if ((k === 0 && x === 0) || (k === 1 && x === MW - 1)) continue;
          const j = i + NEIGHBOURS[k]!;
          if (j < 0 || j >= n || !region[j] || labels[j]! >= 0) continue;
          labels[j] = id;
          queue[tail++] = j;
        }
      }
      const mx = sx / tail;
      const my = sy / tail;
      let r = 0;
      for (let q = 0; q < tail; q++) {
        const i = queue[q]!;
        r = Math.max(r, Math.hypot(bx(i) - mx, by(i) - my));
      }
      cx.push(mx);
      cy.push(my);
      rad.push(Math.max(0.12, r + A / MW));
    }

    // the patches' halo (where the soft mask fades out) belongs to the nearest patch
    let head = 0;
    let tail = 0;
    for (let i = 0; i < n; i++) if (labels[i]! >= 0) queue[tail++] = i;
    tmp8.fill(0);
    while (head < tail) {
      const i = queue[head++]!;
      const step = tmp8[i]!;
      if (step >= HALO) continue;
      const x = i % MW;
      for (let k = 0; k < 4; k++) {
        if ((k === 0 && x === 0) || (k === 1 && x === MW - 1)) continue;
        const j = i + NEIGHBOURS[k]!;
        if (j < 0 || j >= n || labels[j]! >= 0) continue;
        labels[j] = labels[i]!;
        tmp8[j] = step + 1;
        queue[tail++] = j;
      }
    }

    let radius = 0;
    for (const r of rad) radius = Math.max(radius, r);
    for (let y = 0; y < mh; y++) {
      const row = (mh - 1 - y) * MW; // the texture's first row is the display's bottom
      for (let x = 0; x < MW; x++) {
        const i = y * MW + x;
        const id = labels[i]!;
        const dn = id >= 0 ? Math.min(1, Math.hypot(bx(i) - cx[id]!, by(i) - cy[id]!) / rad[id]!) : 1;
        maskData[(row + x) * 2 + 1] = Math.round(dn * 255);
      }
    }
    return { radius };
  }
}

function clamp01(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/** One box-blur pass of radius `r`, along x or y, from `src` into `dst`. */
function blur(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, alongX: boolean): void {
  const len = alongX ? w : h;
  const lines = alongX ? h : w;
  const at = (line: number, k: number): number => (alongX ? line * w + k : k * w + line);
  const inv = 1 / (2 * r + 1);
  for (let line = 0; line < lines; line++) {
    let acc = 0;
    for (let k = -r; k <= r; k++) acc += src[at(line, Math.min(len - 1, Math.max(0, k)))]!;
    for (let k = 0; k < len; k++) {
      dst[at(line, k)] = acc * inv;
      acc += src[at(line, Math.min(len - 1, k + r + 1))]! - src[at(line, Math.max(0, k - r))]!;
    }
  }
}
