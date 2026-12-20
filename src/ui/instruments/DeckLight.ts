import * as THREE from 'three/webgpu';

/** The deck keeps still for a player who asked the system for less motion. */
export const calmMotion = (): boolean => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const HOT_WHITE = new THREE.Color('#FFEBD0');
const tmp = new THREE.Color();

/** One front of light along the deck. */
interface Front {
  x0: number;
  /** +1 / −1: it travels that way from `x0`; 0: it opens both ways */
  dir: 1 | -1 | 0;
  speed: number;
  /** only the parts this close to `x0` take it (a key's own flash) */
  reach: number;
  from: THREE.Color;
  to: THREE.Color;
  ramp: boolean;
  /** run of the colour ramp (deck units) */
  span: number;
  strength: number;
  t: number;
  end: number;
}

export interface FrontSpec {
  x0: number;
  dir: 1 | -1 | 0;
  speed: number;
  /** the colour it carries; with `to`, the colour it leaves in (white-hot across the middle, `to` at the far end) */
  from: string;
  to?: string;
  span?: number;
  reach?: number;
  strength?: number;
}

/**
 * The light of the deck: fronts that run along it, so that each part (the dossier, a key cap, the action key)
 * flares as a front reaches it, in the front's colour. A part asks `at(x)` once a frame; `arrival(x)` tells when a
 * front started now gets there, so the print on that part can change at that moment.
 */
export class DeckLight {
  private readonly fronts: Front[] = [];

  static arrival(spec: Pick<FrontSpec, 'x0' | 'dir' | 'speed' | 'reach'>, x: number): number | null {
    const d = spec.dir === 0 ? Math.abs(x - spec.x0) : (x - spec.x0) * spec.dir;
    if (d < -0.05 || Math.abs(x - spec.x0) > (spec.reach ?? Infinity)) return null;
    return Math.max(0, d) / spec.speed;
  }

  launch(spec: FrontSpec): void {
    if (calmMotion()) return;
    const from = new THREE.Color(spec.from);
    this.fronts.push({
      x0: spec.x0,
      dir: spec.dir,
      speed: spec.speed,
      reach: spec.reach ?? Infinity,
      from,
      to: spec.to ? new THREE.Color(spec.to) : from,
      ramp: !!spec.to && spec.to !== spec.from,
      span: spec.span ?? 15,
      strength: spec.strength ?? 1,
      t: 0,
      end: (spec.reach !== undefined ? spec.reach : 16) / spec.speed + 1.2,
    });
  }

  step(dt: number): void {
    for (let i = this.fronts.length - 1; i >= 0; i--) {
      const f = this.fronts[i]!;
      f.t += dt;
      if (f.t > f.end) this.fronts.splice(i, 1);
    }
  }

  /** How much light is on the part at `x` now; its colour is written to `out`. */
  at(x: number, out: THREE.Color): number {
    let sum = 0;
    out.setRGB(0, 0, 0);
    for (const f of this.fronts) {
      const ta = DeckLight.arrival(f, x);
      if (ta === null) continue;
      // a sharp edge as the front arrives (the same length on the deck whatever its speed), a slower glow after
      const d = f.t - ta;
      const e = (d < 0 ? Math.exp(-(((d * f.speed) / 1.3) ** 2)) : Math.exp(-d / 0.2)) * f.strength;
      if (e < 0.003) continue;
      if (f.ramp) {
        const k = Math.min(1, Math.max(0, (f.dir === 0 ? Math.abs(x - f.x0) : (x - f.x0) * f.dir) / f.span));
        if (k < 0.5) tmp.copy(f.from).lerp(HOT_WHITE, k * 2);
        else tmp.copy(HOT_WHITE).lerp(f.to, k * 2 - 1);
      } else tmp.copy(f.from);
      out.r += tmp.r * e;
      out.g += tmp.g * e;
      out.b += tmp.b * e;
      sum += e;
    }
    if (sum > 0) out.multiplyScalar(1 / sum);
    return sum;
  }

  /** The colour a front gives the part at `x` (the glint on its print). */
  static tint(spec: FrontSpec, x: number): string {
    if (!spec.to || spec.to === spec.from) return spec.from;
    const k = Math.min(1, Math.max(0, (spec.dir === 0 ? Math.abs(x - spec.x0) : (x - spec.x0) * spec.dir) / (spec.span ?? 15)));
    const a = new THREE.Color(spec.from);
    const b = new THREE.Color(spec.to);
    const c = k < 0.5 ? a.lerp(HOT_WHITE, k * 2) : HOT_WHITE.clone().lerp(b, k * 2 - 1);
    return `#${c.getHexString()}`;
  }
}

const BLUR = (px: number, bright: number): string => `blur(${px}px) brightness(${bright})`;

/** Width of the lit middle third of the gradient, in artboard px. */
const BAND = 230;

/** How long a print takes to go back into light (`PrintFlux.leave`), in ms. */
export const LEAVE_MS = 190;
export const ARRIVE_MS = 480;

/**
 * How light crosses a print: the way it goes, its colour, and the speed of the front that carries it (deck units
 * a second). Without a speed it is the part's own flash, a slower sweep.
 */
export interface Pass {
  dir: number;
  tint: string;
  speed?: number;
}

/**
 * The print on one part of the deck, changing with the light: it condenses out of a glare when the drawer comes
 * home (`arrive`), goes back into light when it leaves (`leave`), and when what it says changes (`change`) it
 * flares, streaks a little the way the light travels, takes its new content at the height of the glare and
 * settles. A band of light (`glint`) crosses it meanwhile: carried by a front, at the front's own speed, so that
 * from part to part it reads as one band running along the deck.
 *
 * Only the print's look moves: the controls under it (focus, clicks, disabled states) never wait for the light.
 */
export class PrintFlux {
  private anims: Animation[] = [];
  private readonly band: HTMLElement;
  private glintAnim: Animation | null = null;
  private phase: 'idle' | 'out' | 'in' = 'idle';
  private pending: (() => void) | null = null;
  private last: Pass = { dir: 1, tint: '#FFE3B8' };

  /**
   * @param width the part's artboard width (px)
   * @param scale artboard px to a deck unit
   */
  constructor(
    private readonly parts: HTMLElement[],
    glint: HTMLElement,
    private readonly width: number,
    private readonly scale: number,
  ) {
    // Keep the rounded clip fixed. Translating its child lets the compositor reuse the painted gradient.
    this.band = document.createElement('span');
    this.band.className = 'vk-glint__band';
    // At 100° with transparent stops at 33/67%, even the tallest print (262px)
    // only lights x=196..494. Keep the original gradient coordinates and travel,
    // but exclude the empty margins from the moving layer.
    const full = 3 * BAND;
    const trim = Math.floor(full / 4);
    this.band.style.left = `${trim}px`;
    this.band.style.width = `${full - 2 * trim}px`;
    this.band.style.backgroundSize = `${full}px 100%`;
    this.band.style.backgroundPosition = `-${trim}px 0`;
    this.band.style.backgroundRepeat = 'no-repeat';
    glint.append(this.band);
  }

  /** Stop everything; what was waiting for the light is applied at once. */
  settle(): void {
    for (const a of this.anims) a.cancel();
    this.anims = [];
    this.glintAnim?.cancel();
    this.glintAnim = null;
    this.phase = 'idle';
    const f = this.pending;
    this.pending = null;
    f?.();
  }

  /** The print condenses out of the light as it reaches the part, `at` s from now (invisible until then). */
  arrive(at: number, pass: Pass): void {
    this.settle();
    if (calmMotion()) return;
    const d = pass.dir;
    this.anims = this.parts.map((p) =>
      p.animate(
        [
          { opacity: 0, filter: BLUR(10, 2.4), transform: `translateX(${-d * 18}px)` },
          { opacity: 1, filter: BLUR(2.5, 1.45), transform: `translateX(${d * 2}px)`, offset: 0.48 },
          { opacity: 1, filter: BLUR(0, 1), transform: 'translateX(0px)' },
        ],
        { duration: ARRIVE_MS, delay: at * 1000, easing: 'cubic-bezier(0.25, 0.7, 0.25, 1)', fill: 'backwards' },
      ),
    );
    this.sweep(at, pass, 520);
  }

  /** The print goes into light as it reaches the part, and stays gone (until `arrive` or `settle`). */
  leave(at: number, pass: Pass): void {
    this.settle();
    if (calmMotion()) return;
    this.anims = this.parts.map((p) =>
      p.animate(
        [
          { opacity: 1, filter: BLUR(0, 1), transform: 'translateX(0px)' },
          { opacity: 0, filter: BLUR(9, 2.3), transform: `translateX(${pass.dir * 16}px)` },
        ],
        { duration: LEAVE_MS, delay: at * 1000, easing: 'cubic-bezier(0.5, 0, 0.8, 0.45)', fill: 'forwards' },
      ),
    );
    this.sweep(at, pass, 260);
  }

  /**
   * What the print says changes when the light gets to it, `at` s from now: `apply` runs at the height of the
   * glare. Changes that come while one is under way wait for it, the latest one wins.
   */
  change(apply: () => void, at: number, pass: Pass): void {
    this.pending = apply;
    // one that has to wait follows on its own, not with the front that brought it
    this.last = { dir: pass.dir, tint: pass.tint };
    if (calmMotion()) {
      this.settle();
      return;
    }
    if (this.phase !== 'idle') return;
    this.phase = 'out';
    const d = pass.dir;
    for (const a of this.anims) a.cancel();
    this.anims = this.parts.map((p) =>
      p.animate(
        [
          { opacity: 1, filter: BLUR(0, 1), transform: 'translateX(0px)' },
          { opacity: 0.32, filter: BLUR(6, 1.9), transform: `translateX(${d * 11}px)` },
        ],
        { duration: 170, delay: at * 1000, easing: 'cubic-bezier(0.5, 0, 0.75, 0.5)', fill: 'forwards' },
      ),
    );
    this.sweep(at, pass, 470);
    const first = this.anims[0];
    if (!first) {
      this.settle();
      return;
    }
    first.onfinish = () => {
      if (this.phase !== 'out') return;
      const f = this.pending;
      this.pending = null;
      f?.();
      this.phase = 'in';
      for (const a of this.anims) a.cancel();
      this.anims = this.parts.map((p) =>
        p.animate(
          [
            { opacity: 0.32, filter: BLUR(6, 1.9), transform: `translateX(${-d * 11}px)` },
            { opacity: 1, filter: BLUR(0, 1), transform: 'translateX(0px)' },
          ],
          { duration: 300, easing: 'cubic-bezier(0.2, 0.7, 0.25, 1)' },
        ),
      );
      const settled = this.anims[0];
      if (!settled) return;
      settled.onfinish = () => {
        if (this.phase !== 'in') return;
        this.phase = 'idle';
        this.anims = [];
        // a change that came meanwhile follows at once
        if (this.pending) this.change(this.pending, 0, this.last);
      };
    };
  }

  /** Only the light passes (nothing on the print waits for it). */
  flash(at: number, pass: Pass): void {
    if (calmMotion() || this.phase !== 'idle') return;
    this.sweep(at, pass, 440);
  }

  /**
   * The band of light across the print, the way the light travels. With a front, at its speed and in step with
   * it (the band's middle crosses the print's middle at `at`); else an eased sweep of `ms`, from `at`.
   */
  private sweep(at: number, pass: Pass, ms: number): void {
    this.glintAnim?.cancel();
    this.band.style.setProperty('--wave', pass.tint);
    // the band's middle runs from half a band before the print to half a band past it
    const w = this.width;
    const [a, b] = pass.dir >= 0 ? [-2 * BAND, w - BAND] : [w - BAND, -2 * BAND];
    const from = `translateX(${a}px)`;
    const to = `translateX(${b}px)`;
    if (pass.speed) {
      const pxs = pass.speed * this.scale;
      const start = Math.max(0, at - (w + BAND) / 2 / pxs);
      this.glintAnim = this.band.animate(
        [
          { opacity: 1, transform: from },
          { opacity: 1, transform: to },
        ],
        { duration: ((w + BAND) / pxs) * 1000, delay: start * 1000, easing: 'linear', fill: 'backwards' },
      );
      return;
    }
    this.glintAnim = this.band.animate(
      [
        { opacity: 0, transform: from },
        { opacity: 1, offset: 0.22 },
        { opacity: 1, offset: 0.7 },
        { opacity: 0, transform: to },
      ],
      { duration: ms, delay: at * 1000, easing: 'cubic-bezier(0.35, 0, 0.25, 1)', fill: 'backwards' },
    );
  }
}
