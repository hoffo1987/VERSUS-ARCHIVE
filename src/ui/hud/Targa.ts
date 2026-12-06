import type { PlayerId } from '../../engine/layout';
import { attr, cancelFlips, flag, flipTo, h, show, text, type HAttrs, type HChild } from './dom';
import { CALM, DUR, DUR_MS, EASE, delayed } from './motion';
import { PRIORITY, type TargaApi, type TargaClaimOptions, type TargaKind, type TargaLevel } from './types';
import { gridMetrics, measureTargaLevels, targaLevel, type GridMetrics, type TargaHeights, type Zones } from './zones';

/**
 * Targa (docs/UI-DESIGN.md §0.3, §3.6.2, §7.2, §8.1–§8.2): the exclusive occupancy manager of zone G, the
 * high band between the Masthead and the protected targets. It is NOT a container: every occupant
 * (`.va-banner`, `.va-plate`, `.va-mythic`, the modifier card, the victory head) is its own measured panel,
 * a sibling under #hud, positioned in the band by its own CSS (targa.css `.va-targa`). The Targa guarantees
 * that at most one of them is visible, picks its level (L1 / L2 / L3) from `--targa-h` of the ZoneSolver and
 * the natural heights of hidden variants, holds it, and makes it leave with a visual FLIP towards the place in
 * the Masthead where the datum stays (or a fade).
 *
 * - `claim()` finishes the current occupant when its priority is ≤ the new one (an occupant already leaving is
 *   always finished); a lower-priority claim while a higher one is showing is dropped (never queued: one thing
 *   at a time, and the director's timings do not wait for the Targa, §7.1).
 * - `finish()` jumps the occupant to its final, collapsed state without animation: the Scheda calls it on every
 *   mode change, so «mai due primari insieme» holds with the real director timings.
 * - Every wait runs on the GSAP clock (`delayed`): it freezes with the director's pause.
 * - CALM (reduced motion): entries and exits are opacity fades only, the FLIP becomes a fade.
 */

type Tween = ReturnType<typeof delayed>;

/** Claim options: the shared `TargaClaimOptions` plus the hooks of this implementation. */
export interface TargaClaimOpts extends TargaClaimOptions {
  /** one-line text for the Masthead rail label when the Targa cannot show at all (L3, §3.6.2) */
  rail?: string;
  /** seat the rail text is about (its glyph) */
  side?: PlayerId;
  /** called once when the occupant has left the screen: FLIP / fade over, finished, preempted or dropped */
  onLeft?: () => void;
}

/**
 * The handle of a claim. Calling it releases the claim (animated exit, FLIP or fade; idempotent) and resolves when
 * the occupant has left. Assignable to the shared `Release`.
 */
export interface Claim {
  (): Promise<void>;
  /** the hold is over: timer, release, finish, preemption or drop (at once when dropped) */
  readonly held: Promise<void>;
  /** the occupant has left the screen (FLIP / fade included; at once on finish, preemption or drop) */
  readonly left: Promise<void>;
  /** ended early by `finish()`, by a higher / equal claim or by a re-claim of the same node; never on a normal exit or a drop */
  readonly forced: Promise<void>;
  /** the occupant is on screen now (false when dropped, at L3, or once it has left) */
  readonly shown: boolean;
}

/** Callback that moves an occupant's text to the Masthead rail label (L3), `null` to give the label back. */
export type RailFallback = (text: string | null, side?: PlayerId) => void;

/** What the Targa needs from the ZoneSolver (a `ZoneSolver` satisfies it). */
export interface TargaZones {
  debug(): Zones;
  onChange(cb: (z: Zones) => void): () => void;
}

interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

interface Rec {
  kind: TargaKind;
  el: HTMLElement;
  opts: TargaClaimOpts;
  level: TargaLevel;
  visible: boolean;
  leaving: boolean;
  done: boolean;
  railOn: boolean;
  timer: Tween | null;
  fade: Tween | null;
  held: Deferred;
  left: Deferred;
  forced: Deferred;
  claim: Claim;
}

const clamp = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Level heights from the type tokens, used until the hidden variants are measured (and where nothing lays out). */
function estimateHeights(m: GridMetrics): { l: TargaHeights; m: TargaHeights } {
  const u = m.u;
  const lhLabel = clamp(16, 12 + 0.5556 * u, 20);
  const titleL = clamp(40, 4 + 5 * u, 76);
  const lhTitleM = clamp(30, 4 + 3.6111 * u, 56);
  // padding-block 2·bl on both sides + 1 px rules
  const frame = 4 * m.bl + 2;
  return {
    l: { l1: frame + lhLabel + titleL, l2: frame + lhTitleM },
    m: { l1: frame + lhLabel + lhTitleM, l2: frame + lhTitleM },
  };
}

/** Write `data-<key>` only when it changes (`null` removes it). */
function setData(el: HTMLElement, key: string, value: string | null): void {
  const cur = el.dataset[key];
  if (value === null) {
    if (cur !== undefined) delete el.dataset[key];
  } else if (cur !== value) el.dataset[key] = value;
}

export class Targa implements TargaApi {
  private cur: Rec | null = null;
  private rail: RailFallback | null = null;
  private readonly zones: TargaZones | null;
  private readonly probes: { l1: HTMLElement; m1: HTMLElement; l2: HTMLElement };
  private hl: TargaHeights;
  private hm: TargaHeights;
  private measuredAt = '';
  private unsubZones: (() => void) | null = null;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly onResize = (): void => {
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      void this.measure().then(() => this.relevel());
    }, 150);
  };

  /**
   * @param host the #hud root: the hidden level variants (not measured panels) are appended to it
   * @param zones the ZoneSolver (`--targa-h` of the current pose and phase); without it the idle fallback of
   *   tokens.css is used
   */
  constructor(host: HTMLElement, zones: TargaZones | null = null) {
    this.zones = zones;
    const est = estimateHeights(gridMetrics());
    this.hl = est.l;
    this.hm = est.m;

    // hidden level variants (§3.6.2), measured once after fonts.ready and again when the viewport changes;
    // generic classes only: they must never match the audited selectors (.va-banner, .va-plate, .va-mythic)
    const probe = (level: 1 | 2, size: 'l' | 'm'): HTMLElement =>
      new TargaView(['va-targa--probe', 'va-plate-bg'], {
        dataset: { level: String(level), targaSize: size },
      }).probe();
    this.probes = { l1: probe(1, 'l'), m1: probe(1, 'm'), l2: probe(2, 'l') };
    host.append(this.probes.l1, this.probes.m1, this.probes.l2);

    if (zones) {
      this.unsubZones = zones.onChange((z) => this.onZones(z));
    } else if (typeof window !== 'undefined') window.addEventListener('resize', this.onResize);
    void this.measure().then(() => this.relevel());
  }

  /** Current occupant kind, `null` when the band is empty. */
  get occupant(): TargaKind | null {
    return this.cur && !this.cur.done ? this.cur.kind : null;
  }

  /** Level of the current occupant, `null` when empty. */
  get level(): TargaLevel | null {
    return this.cur && !this.cur.done ? this.cur.level : null;
  }

  /** `el` is the current occupant (shown, holding or leaving). */
  holds(el: HTMLElement): boolean {
    return !!this.cur && !this.cur.done && this.cur.el === el;
  }

  /** Where an occupant's text goes when the Targa cannot show it (L3): the Masthead rail label. */
  setRailFallback(cb: RailFallback | null): void {
    this.rail = cb;
  }

  /**
   * Put `el` in the band. Finishes an occupant of priority ≤ (or one already leaving); dropped when a higher
   * occupant is showing. `opts.hold` (s) starts the exit by itself; without it the occupant stays until released.
   * Re-claiming the node that is already the occupant swaps its content in place (no re-entry).
   */
  claim(kind: TargaKind, el: HTMLElement, opts: TargaClaimOpts = {}): Claim {
    const cur = this.cur;
    if (cur && !cur.done && cur.el !== el && !cur.leaving && PRIORITY[cur.kind] > PRIORITY[kind]) return this.drop(kind, el, opts);

    let inPlace = false;
    if (cur && !cur.done) {
      if (cur.el === el) {
        // same node: its content was already swapped by the owner; keep it on screen
        inPlace = !el.classList.contains('va-hidden');
        cancelFlips(el);
        this.end(cur, true);
      } else {
        this.hideNow(cur.el);
        this.end(cur, true);
      }
    }

    const rec = this.record(kind, el, opts);
    this.cur = rec;
    this.applyLevel(rec);
    if (rec.visible) {
      show(el, true);
      if (inPlace) this.contentIn(el);
    } else {
      this.hideNow(el);
      this.railOn(rec);
    }
    if (opts.hold !== undefined) rec.timer = delayed(opts.hold, () => void this.collapse(rec));
    return rec.claim;
  }

  /** Bring the occupant to its final (collapsed) state now, without animation. Idempotent. */
  finish(): void {
    const rec = this.cur;
    if (!rec || rec.done) return;
    this.hideNow(rec.el);
    this.end(rec, true);
  }

  dispose(): void {
    this.finish();
    this.unsubZones?.();
    this.unsubZones = null;
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.onResize);
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
    this.resizeTimer = null;
    for (const p of Object.values(this.probes)) p.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Claim lifecycle
     ────────────────────────────────────────────────────────────── */
  private record(kind: TargaKind, el: HTMLElement, opts: TargaClaimOpts): Rec {
    const held = deferred();
    const left = deferred();
    const forced = deferred();
    const claim = (() => this.collapse(rec)) as Claim;
    const rec: Rec = {
      kind,
      el,
      opts,
      level: 1,
      visible: false,
      leaving: false,
      done: false,
      railOn: false,
      timer: null,
      fade: null,
      held,
      left,
      forced,
      claim,
    };
    Object.defineProperties(claim, {
      held: { value: held.promise },
      left: { value: left.promise },
      forced: { value: forced.promise },
      shown: { get: () => rec.visible && !rec.done && !rec.leaving },
    });
    return rec;
  }

  /** A claim that lost to a higher occupant: nothing shows, every promise resolves at once. */
  private drop(kind: TargaKind, el: HTMLElement, opts: TargaClaimOpts): Claim {
    const rec = this.record(kind, el, opts);
    rec.done = rec.leaving = true;
    rec.held.resolve();
    rec.left.resolve();
    this.callLeft(rec);
    return rec.claim;
  }

  /** The animated exit (hold over or release): FLIP towards `collapseTo`, else a fade. */
  private collapse(rec: Rec): Promise<void> {
    if (rec.done || rec.leaving) return rec.left.promise;
    rec.leaving = true;
    rec.timer?.kill();
    rec.timer = null;
    rec.held.resolve();
    if (!rec.visible) {
      this.end(rec, false);
      return rec.left.promise;
    }
    const el = rec.el;
    const to = !CALM && rec.opts.collapseTo ? safeRect(rec.opts.collapseTo) : null;
    if (to && to.width > 0 && to.height > 0 && onScreen(to)) {
      void flipTo(el, to, { duration: DUR_MS.panel, easing: EASE.move, hide: false, uniform: true }).then(() => {
        if (rec.done) return;
        this.hideNow(el);
        this.end(rec, false);
      });
    } else {
      // fade: CSS transition of .va-targa.va-hidden (opacity, and a --move-s lift unless CALM)
      show(el, false);
      rec.fade = delayed(DUR.state, () => this.end(rec, false));
    }
    return rec.left.promise;
  }

  private end(rec: Rec, forced: boolean): void {
    if (rec.done) return;
    rec.done = true;
    rec.leaving = true;
    rec.timer?.kill();
    rec.fade?.kill();
    rec.timer = rec.fade = null;
    this.railOff(rec);
    if (this.cur === rec) this.cur = null;
    rec.held.resolve();
    if (forced) rec.forced.resolve();
    rec.left.resolve();
    this.callLeft(rec);
  }

  private callLeft(rec: Rec): void {
    try {
      rec.opts.onLeft?.();
    } catch (err) {
      console.error('[hud] Targa onLeft failed', err);
    }
  }

  /** Hide at once (no fade) and drop any FLIP still holding its last frame. */
  private hideNow(el: HTMLElement): void {
    show(el, false, true);
    cancelFlips(el);
  }

  /** Content swapped on a node that stays on screen: a short opacity fade of its body (none under CALM). */
  private contentIn(el: HTMLElement): void {
    const d = DUR_MS.swap;
    if (!d) return;
    const body = el.querySelector<HTMLElement>(':scope > .va-targa__body') ?? el;
    body.animate([{ opacity: 0 }, { opacity: 1 }], { duration: d, easing: EASE.enter });
  }

  private railOn(rec: Rec): void {
    if (rec.railOn || !this.rail || rec.opts.rail === undefined) return;
    rec.railOn = true;
    this.rail(rec.opts.rail, rec.opts.side);
  }

  private railOff(rec: Rec): void {
    if (!rec.railOn) return;
    rec.railOn = false;
    this.rail?.(null);
  }

  /* ──────────────────────────────────────────────────────────────
     Levels (§3.6.2)
     ────────────────────────────────────────────────────────────── */
  /** Height available to the Targa now (`--targa-h` of the ZoneSolver, or the idle fallback of tokens.css). */
  private avail(): number {
    const z = this.zones?.debug();
    if (z) return z.targaH;
    const m = gridMetrics();
    const top = innerHeight / 2 - 27.2 * m.u - m.guard;
    return Math.max(0, top - (m.mastBot + m.gut));
  }

  /**
   * `data-level` from the available height and the measured variants (`data-targa-size`: l = title-l at L1,
   * m = title-m at L1, fixed = always L1); a description (`data-desc`) is added at L1 only if the real node still
   * fits with it (`data-desc-fit`), which costs one layout read per claim of a node that has one.
   */
  private applyLevel(rec: Rec): void {
    const el = rec.el;
    const size = el.dataset.targaSize;
    const avail = this.avail();
    const lvl: TargaLevel = size === 'fixed' ? 1 : targaLevel(avail, size === 'm' ? this.hm : this.hl);
    setData(el, 'level', String(lvl));
    if (el.hasAttribute('data-desc')) {
      let fit = false;
      if (lvl === 1) {
        setData(el, 'descFit', '');
        fit = el.offsetHeight > 0 ? el.offsetHeight <= avail : true;
      }
      if (!fit) setData(el, 'descFit', null);
    } else setData(el, 'descFit', null);
    rec.level = lvl;
    rec.visible = lvl !== 3;
  }

  /** Re-level the occupant after a zone change (resize, phase, pose). */
  private relevel(): void {
    const rec = this.cur;
    if (!rec || rec.leaving || rec.done) return;
    const was = rec.visible;
    this.applyLevel(rec);
    if (was && !rec.visible) {
      this.hideNow(rec.el);
      this.railOn(rec);
    } else if (!was && rec.visible) {
      this.railOff(rec);
      show(rec.el, true);
    }
  }

  private onZones(z: Zones): void {
    const key = `${z.w}x${z.h}`;
    if (key !== this.measuredAt) void this.measure().then(() => this.relevel());
    else this.relevel();
  }

  /** Natural heights of the hidden variants (after fonts.ready); zero heights (nothing laid out) keep the estimate. */
  private async measure(): Promise<void> {
    if (typeof innerWidth === 'undefined') return;
    const key = `${innerWidth}x${innerHeight}`;
    const est = estimateHeights(gridMetrics());
    try {
      const [l, m] = await Promise.all([
        measureTargaLevels(this.probes.l1, this.probes.l2),
        measureTargaLevels(this.probes.m1, this.probes.l2),
      ]);
      this.hl = l.l1 > 0 && l.l2 > 0 ? l : est.l;
      this.hm = m.l1 > 0 && m.l2 > 0 ? m : est.m;
      this.measuredAt = key;
    } catch {
      this.hl = est.l;
      this.hm = est.m;
    }
  }
}

function safeRect(fn: () => DOMRect): DOMRect | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

const onScreen = (r: DOMRect): boolean => r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;

/* ──────────────────────────────────────────────────────────────
   The common occupant view: kicker + title (+ ×2) + description
   ────────────────────────────────────────────────────────────── */
/** Kicker text up to this many characters is set as a spaced uppercase label (§5: 11 px only for labels ≤ 24). */
export const LABEL_MAX = 24;

/** Content of a standard Targa occupant. */
export interface TargaText {
  /** small line above the title (L1) or before it on one line (L2) */
  kicker: string;
  /** kicker as a spaced uppercase label; default: when it is ≤ 24 characters */
  label?: boolean;
  /** the title (Syne 800, uppercase) */
  title?: string;
  /** description, shown at L1 only when it fits; always in the accessible text */
  desc?: string | null;
  /** the description is a formula (Mono), not a sentence (Oswald) */
  formula?: boolean;
  /** «· ×2» after the title (CAPITANO under OVERDRIVE) */
  x2?: boolean;
  /** at L2 the kicker follows the title («SUDDEN DEATH · decidono i Capitani») */
  tail?: boolean;
  /** accessible-only text (screen readers), e.g. the description and «vale 2 punti» */
  sr?: string;
}

/**
 * DOM of a standard occupant, built once: `.va-targa` root (hidden, inert) > `.va-targa__body` (kicker, L2
 * separator, line = title + ×2, description) + `.va-sr`. Updates only through setters that write on change.
 * The description is `aria-hidden` (it comes and goes with the level); its words live in the `.va-sr`.
 */
export class TargaView {
  readonly el: HTMLDivElement;
  readonly body: HTMLDivElement;
  readonly kickerEl: HTMLSpanElement;
  readonly titleEl: HTMLSpanElement;
  readonly descEl: HTMLSpanElement;
  private readonly setKicker: (v: string) => void;
  private readonly setTitle: (v: string) => void;
  private readonly setDesc: (v: string) => void;
  private readonly setSr: (v: string) => void;
  private readonly labelFlag: (on: boolean) => void;
  private readonly formulaFlag: (on: boolean) => void;
  private readonly x2Gone: (on: boolean) => void;
  private readonly descAttr: (v: string | boolean | null) => void;
  private readonly tailAttr: (v: string | boolean | null) => void;

  /**
   * @param cls classes of the root after `va-targa va-panel` (e.g. `va-plate`, `va-plate-bg`)
   * @param attrs extra root attributes (dataset, …)
   * @param title custom title children (the turn banner's lead / glyph / name); default: one text node
   */
  constructor(cls: readonly string[], attrs: HAttrs = {}, title?: HChild[]) {
    this.kickerEl = h('span', { class: 'va-targa__kicker' });
    const sep = h('span', { class: 'va-targa__sep', 'aria-hidden': 'true' }, '·');
    this.titleEl = h('span', { class: 'va-targa__title' }, ...(title ?? ['']));
    const x2 = h('span', { class: 'va-targa__x2 va-gone', 'aria-hidden': 'true' }, '· ×2');
    const line = h('span', { class: 'va-targa__line' }, this.titleEl, x2);
    this.descEl = h('span', { class: 'va-targa__desc', 'aria-hidden': 'true' });
    this.body = h('div', { class: 'va-targa__body' }, this.kickerEl, sep, line, this.descEl);
    const sr = h('span', { class: 'va-sr' });
    const { class: extra, dataset, ...rest } = attrs;
    const extraCls = typeof extra === 'string' ? [extra] : (extra ?? []);
    this.el = h(
      'div',
      {
        ...rest,
        class: ['va-targa', 'va-panel', ...cls, ...extraCls, 'va-hidden'],
        dataset: { level: '1', ...(dataset ?? {}) },
        inert: true,
        'aria-hidden': 'true',
      },
      this.body,
      sr,
    );
    this.setKicker = text(this.kickerEl);
    this.setTitle = title ? () => undefined : text(this.titleEl);
    this.setDesc = text(this.descEl);
    this.setSr = text(sr);
    this.labelFlag = flag(this.kickerEl, 'is-label');
    this.formulaFlag = flag(this.descEl, 'is-formula');
    this.x2Gone = flag(x2, 'va-gone');
    this.descAttr = attr(this.el, 'data-desc');
    this.tailAttr = attr(this.el, 'data-tail');
  }

  /** Write the content (only what changed). */
  set(t: TargaText): void {
    this.kicker(t.kicker, t.label);
    if (t.title !== undefined) this.setTitle(t.title);
    const desc = t.desc ?? '';
    this.setDesc(desc);
    this.descAttr(desc ? true : null);
    this.formulaFlag(!!t.formula);
    this.x2Gone(!t.x2);
    this.tailAttr(t.tail ? true : null);
    this.setSr(t.sr ?? '');
  }

  /** The kicker alone (label style when ≤ 24 characters unless told otherwise). */
  kicker(s: string, label?: boolean): void {
    this.setKicker(s);
    this.labelFlag(label ?? s.length <= LABEL_MAX);
  }

  /** A measurement variant: a non-breaking space in every line (line boxes without visible text). */
  probe(): HTMLDivElement {
    this.kicker(' ', true);
    this.setTitle(' ');
    return this.el;
  }
}
