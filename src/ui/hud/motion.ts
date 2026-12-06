import gsap from 'gsap';

/**
 * HUD motion (docs/UI-DESIGN.md §7): the motion tokens of tokens.css for GSAP (seconds, ease functions) and
 * WAAPI (milliseconds, CSS easing strings), the live prefers-reduced-motion flag, interruptible scopes and the
 * `?audit` GSAP probe. This module is the single source of truth for durations in script; tokens.css holds the
 * same values for CSS transitions.
 */

/** `?audit` in the URL: audit probes (GSAP tween log, mutation counter, zones) are installed. */
export const AUDIT: boolean = typeof location !== 'undefined' && new URLSearchParams(location.search).has('audit');

/** Audit registry on `window.__VA_HUD_AUDIT` (created on demand); `null` without `?audit`. */
export function auditRegistry(): Record<string, unknown> | null {
  if (!AUDIT || typeof window === 'undefined') return null;
  const w = window as unknown as { __VA_HUD_AUDIT?: Record<string, unknown> };
  return (w.__VA_HUD_AUDIT ??= {});
}

/* ──────────────────────────────────────────────────────────────
   prefers-reduced-motion
   ────────────────────────────────────────────────────────────── */
const reduceQuery: MediaQueryList | null =
  typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

/**
 * prefers-reduced-motion is on (live binding, follows the OS setting). Under CALM: translations 0, scales 1,
 * FLIPs instant; fades stay (160 ms); counters jump to their final value in the same time window (§7.4).
 */
export let CALM: boolean = reduceQuery?.matches ?? false;

const calmListeners = new Set<(calm: boolean) => void>();
reduceQuery?.addEventListener('change', (e) => {
  CALM = e.matches;
  for (const cb of [...calmListeners]) cb(CALM);
});

/** Call `cb` whenever prefers-reduced-motion flips. Returns the unsubscribe function. */
export function onCalmChange(cb: (calm: boolean) => void): () => void {
  calmListeners.add(cb);
  return () => {
    calmListeners.delete(cb);
  };
}

/* ──────────────────────────────────────────────────────────────
   Durations and easings (tokens.css §7.1)
   ────────────────────────────────────────────────────────────── */
/** Duration tokens in milliseconds (WAAPI), as tokens.css resolves them right now (CALM-aware). */
export const DUR_MS = {
  /** hover, press, a value flash */
  get tap(): number {
    return 90;
  },
  /** state change, focus, minimum fade, exits */
  get state(): number {
    return 160;
  },
  /** content changing inside a panel, short FLIPs */
  get swap(): number {
    return CALM ? 0 : 240;
  },
  /** panel in/out, Targa → Testata FLIP */
  get panel(): number {
    return CALM ? 160 : 360;
  },
  /** masthead mode change, victory head */
  get stage(): number {
    return CALM ? 160 : 560;
  },
  /** step between the 7 columns / cells */
  get stagger(): number {
    return CALM ? 0 : 30;
  },
};

/** Duration tokens in seconds (GSAP), CALM-aware. */
export const DUR = {
  get tap(): number {
    return DUR_MS.tap / 1000;
  },
  get state(): number {
    return DUR_MS.state / 1000;
  },
  get swap(): number {
    return DUR_MS.swap / 1000;
  },
  get panel(): number {
    return DUR_MS.panel / 1000;
  },
  get stage(): number {
    return DUR_MS.stage / 1000;
  },
  get stagger(): number {
    return DUR_MS.stagger / 1000;
  },
};

/**
 * Contract and choreography holds in seconds (§7.1, §7.2). These are the durations MatchDirector and Showdown
 * await (or that pace the HUD around them): never CALM-adjusted, never changed.
 */
export const HOLD = {
  /** turn Targa on screen before its FLIP into the seat (`turn()` is not awaited) */
  turn: 0.6,
  /** modifier sheet (or earlier on click / Enter / Space) */
  modifier: 2.8,
  /** `swapIntro` promise (FINAL SWAP Targa) */
  swapIntro: 1.2,
  /** `showdownIntro` promise (SHOWDOWN Targa) */
  showdownIntro: 1.3,
  /** `roundPlate` promise */
  roundPlate: 0.45,
  /** base count of a duel number */
  countBase: 0.62,
  /** a bonus chip pops in … */
  chip: 0.22,
  /** … one every */
  chipStep: 0.32,
  /** sudden-death count */
  suddenDeath: 1.1,
  /** archive coin */
  coin: 1.1,
  /** `suddenDeathIntro` promise */
  suddenDeathIntro: 1.2,
  /** victory foot without `attach()`: the LED wave's end ≈ 1.3 s after `victory()` */
  victoryFoot: 1.3,
  /** ticker message on screen (synergy) */
  ticker: 1.6,
  /** the decision Scheda enters when the camera's tween to idle has run this fraction */
  arrival: 0.6,
} as const;

/** CSS easing strings (WAAPI), CALM-aware for `snap`. */
export const EASE = {
  /** decelerates and settles (entries) */
  enter: 'cubic-bezier(.2, .7, .1, 1)',
  /** exits */
  exit: 'cubic-bezier(.4, 0, 1, 1)',
  /** FLIP */
  move: 'cubic-bezier(.65, 0, .35, 1)',
  /** stamp and duel chips only */
  get snap(): string {
    return CALM ? 'linear' : 'cubic-bezier(.2, 1.4, .4, 1)';
  },
};

/**
 * The CSS cubic-bezier(x1, y1, x2, y2) timing function as a plain function of progress, so GSAP eases exactly
 * like the CSS tokens (GSAP core has no cubic-bezier parser).
 */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (p: number) => number {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number): number => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number): number => ((ay * t + by) * t + cy) * t;
  const slopeX = (t: number): number => (3 * ax * t + 2 * bx) * t + cx;
  const solveT = (x: number): number => {
    // Newton–Raphson first, bisection as the fallback (x(t) is monotonic for x1, x2 in [0, 1])
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sampleX(t) - x;
      if (Math.abs(err) < 1e-6) return t;
      const d = slopeX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    let lo = 0;
    let hi = 1;
    t = x;
    for (let i = 0; i < 40 && hi - lo > 1e-7; i++) {
      const v = sampleX(t);
      if (Math.abs(v - x) < 1e-6) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return t;
  };
  return (p: number): number => {
    if (p <= 0) return 0;
    if (p >= 1) return 1;
    return sampleY(solveT(p));
  };
}

const easeEnter = cubicBezier(0.2, 0.7, 0.1, 1);
const easeExit = cubicBezier(0.4, 0, 1, 1);
const easeMove = cubicBezier(0.65, 0, 0.35, 1);
const easeSnap = cubicBezier(0.2, 1.4, 0.4, 1);

/** GSAP eases mirroring the CSS easing tokens, CALM-aware for `snap`. */
export const GSAP_EASE = {
  enter: easeEnter as gsap.EaseFunction,
  exit: easeExit as gsap.EaseFunction,
  move: easeMove as gsap.EaseFunction,
  get snap(): gsap.EaseFunction | 'none' {
    return CALM ? 'none' : easeSnap;
  },
};

/** --u of tokens.css in px for a viewport (1% of the inscribed 16:9 frame's height). */
function unitPx(w: number, h: number): number {
  return Math.min(h / 100, (0.5625 * w) / 100);
}

/** --move-s in px (an entry translation of one baseline): 0 under CALM. */
export function moveS(w = innerWidth, h = innerHeight): number {
  return CALM ? 0 : Math.max(4, 0.5556 * unitPx(w, h));
}

/** --move-m in px (two baselines): 0 under CALM. */
export function moveM(w = innerWidth, h = innerHeight): number {
  return CALM ? 0 : 2 * Math.max(4, 0.5556 * unitPx(w, h));
}

/* ──────────────────────────────────────────────────────────────
   Interruptible motion
   ────────────────────────────────────────────────────────────── */
/** Anything a scope can settle: GSAP tweens / timelines / delayed calls and WAAPI animations. */
export type Motion = gsap.core.Animation | Animation;

const isWaapi = (m: Motion): m is Animation => typeof Animation !== 'undefined' && m instanceof Animation;

/** Bring a motion to its end state now (GSAP progress(1), WAAPI finish()); endless ones are stopped instead. */
function settle(m: Motion): void {
  if (isWaapi(m)) {
    try {
      m.finish();
    } catch {
      // infinite iterations or a zero playback rate cannot finish
      m.cancel();
    }
    return;
  }
  if (m.repeat() === -1) m.kill();
  else if (m.progress() < 1) m.progress(1);
}

function stop(m: Motion): void {
  if (isWaapi(m)) m.cancel();
  else m.kill();
}

function done(m: Motion): boolean {
  if (isWaapi(m)) return m.playState === 'finished' || m.playState === 'idle';
  return m.progress() >= 1 && !m.isActive();
}

/**
 * The motions one component started, so a new state can settle them in one call (§7.3): `skip()` jumps every
 * live motion to its end (completion callbacks run, as GSAP and WAAPI do), `kill()` drops them where they are.
 */
export class MotionScope {
  private items: Motion[] = [];

  /** Track `m` (returned unchanged, so `scope.add(gsap.to(…))` reads naturally). */
  add<T extends Motion>(m: T): T {
    if (this.items.length > 16) this.items = this.items.filter((x) => !done(x));
    this.items.push(m);
    return m;
  }

  /** Jump every tracked motion to its final state: GSAP `progress(1)`, WAAPI `finish()`. */
  skip(): void {
    const list = this.items;
    this.items = [];
    for (const m of list) settle(m);
  }

  /** Stop every tracked motion where it is: GSAP `kill()`, WAAPI `cancel()`. */
  kill(): void {
    const list = this.items;
    this.items = [];
    for (const m of list) stop(m);
  }

  /** Some tracked motion is still running or waiting to start. */
  get busy(): boolean {
    return this.items.some((m) => !done(m));
  }
}

/**
 * WAAPI: finish every animation on `el` (CSS transitions included) before a new state (§7.3), so the next
 * measurement and the next animation start from the settled value. Endless animations are cancelled.
 */
export function finishAll(el: Element, subtree = false): void {
  for (const a of el.getAnimations({ subtree })) {
    try {
      a.finish();
    } catch {
      a.cancel();
    }
  }
}

/**
 * A wait on the GSAP clock (`gsap.delayedCall`): it freezes with the global timeline (the director pauses with
 * `globalTimeline.timeScale(0)`) and follows `?speed`. Kill it (or add it to a MotionScope) on a phase change.
 */
export function delayed(seconds: number, fn: () => void): gsap.core.Tween {
  return gsap.delayedCall(Math.max(0, seconds), fn);
}

/* ──────────────────────────────────────────────────────────────
   ?audit: GSAP tween probe (§8.4 point 5, G12)
   ────────────────────────────────────────────────────────────── */
/** One GSAP tween that moves an element of #hud (translation, scale or rotation, duration > 0). */
export interface GsapTweenRecord {
  /** 'gsap.to' | 'gsap.from' | 'gsap.fromTo' | 'gsap.set' | 'timeline.to' | … */
  method: string;
  /** `tag.class1.class2` of the first matching target */
  target: string;
  /** the transform properties it animates */
  props: string[];
  /** seconds */
  duration: number;
  /** performance.now() when it was created */
  at: number;
  /** prefers-reduced-motion was on */
  calm: boolean;
}

const TRANSFORM_PROPS = new Set([
  'x',
  'y',
  'z',
  'xPercent',
  'yPercent',
  'scale',
  'scaleX',
  'scaleY',
  'rotation',
  'rotate',
  'rotationX',
  'rotationY',
  'rotationZ',
  'skewX',
  'skewY',
  'transform',
]);

let gsapLog: GsapTweenRecord[] | null = null;

const describe = (el: Element): string =>
  [el.localName, ...Array.from(el.classList).slice(0, 3)].join('.');

/**
 * `?audit` only: wrap gsap.to / from / fromTo / set (and the same Timeline methods, which the director's
 * timelines use) and log every tween on a node inside #hud that animates a transform with a duration > 0.
 * `getAnimations()` only sees WAAPI and CSS, so the reduced-motion gate reads this log too.
 * Returns the log getter (also published as `window.__VA_HUD_AUDIT.gsapTweens()`), or `null` without `?audit`.
 */
export function installGsapProbe(): (() => readonly GsapTweenRecord[]) | null {
  if (!AUDIT) return null;
  const read = (): readonly GsapTweenRecord[] => gsapLog ?? [];
  if (gsapLog) return read;
  gsapLog = [];
  const log = gsapLog;

  const inspect = (method: string, args: unknown[], defaults: gsap.TweenVars | undefined): void => {
    const hud = document.getElementById('hud');
    if (!hud) return;
    const [targets, a, b] = args;
    // (targets, vars) · legacy (targets, duration, vars) · fromTo (targets, fromVars, toVars)
    let vars: Record<string, unknown> | undefined;
    let from: Record<string, unknown> | undefined;
    let duration: number | undefined;
    if (method.endsWith('fromTo')) {
      from = a as Record<string, unknown> | undefined;
      vars = b as Record<string, unknown> | undefined;
    } else if (typeof a === 'number') {
      duration = a;
      vars = b as Record<string, unknown> | undefined;
    } else vars = a as Record<string, unknown> | undefined;
    if (!vars) return;
    if (method.endsWith('.set')) duration = 0;
    duration ??=
      typeof vars.duration === 'number'
        ? vars.duration
        : typeof defaults?.duration === 'number'
          ? defaults.duration
          : 0.5;
    if (!(duration > 0)) return;
    const props = [...new Set([...Object.keys(vars), ...Object.keys(from ?? {})])].filter((k) => TRANSFORM_PROPS.has(k));
    if (!props.length) return;
    let list: unknown[];
    try {
      list = gsap.utils.toArray(targets as gsap.TweenTarget);
    } catch {
      return;
    }
    const el = list.find((t): t is Element => t instanceof Element && hud.contains(t));
    if (!el) return;
    log.push({ method, target: describe(el), props, duration, at: performance.now(), calm: CALM });
    if (log.length > 2000) log.splice(0, log.length - 2000);
  };

  type Fn = (...args: unknown[]) => unknown;
  const wrap = (host: object, name: string, label: string, defaults: (self: unknown) => gsap.TweenVars | undefined): void => {
    const h = host as Record<string, Fn>;
    const orig = h[name];
    if (typeof orig !== 'function') return;
    h[name] = function (this: unknown, ...args: unknown[]): unknown {
      try {
        inspect(label, args, defaults(this));
      } catch {
        // the probe must never break an animation
      }
      return orig.apply(this, args);
    };
  };

  const globalDefaults = (): gsap.TweenVars | undefined => gsap.defaults() as gsap.TweenVars;
  for (const m of ['to', 'from', 'fromTo', 'set']) wrap(gsap, m, `gsap.${m}`, globalDefaults);
  const tlProto = gsap.core.Timeline.prototype as unknown as object;
  const tlDefaults = (self: unknown): gsap.TweenVars | undefined =>
    (self as { vars?: { defaults?: gsap.TweenVars } } | undefined)?.vars?.defaults ?? globalDefaults();
  for (const m of ['to', 'from', 'fromTo', 'set']) wrap(tlProto, m, `timeline.${m}`, tlDefaults);

  const reg = auditRegistry();
  if (reg) {
    reg.gsapTweens = read;
    reg.gsapReset = (): void => {
      log.length = 0;
    };
  }
  return read;
}
