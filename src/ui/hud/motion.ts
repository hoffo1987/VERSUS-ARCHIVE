import { flag, show } from './dom';

const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export function isCalm(): boolean {
  return mq?.matches ?? false;
}

export type PresencePreset =
  | 'curtain-x'
  | 'curtain-center'
  | 'dock-up'
  | 'dock-down'
  | 'slide-left'
  | 'fade-lift'
  | 'fade';

interface KeyframeSpec {
  enter: Keyframe[];
  exit: Keyframe[];
  enterMs: number;
  exitMs: number;
  enterEase: string;
  exitEase: string;
}

const EASE_ENTER = 'cubic-bezier(0.16, 1, 0.3, 1)';
const EASE_EXIT = 'cubic-bezier(0.5, 0, 0.75, 0.2)';
const EASE_MOVE = 'cubic-bezier(0.22, 1, 0.36, 1)';

const PRESETS: Record<PresencePreset, KeyframeSpec> = {
  'curtain-x': {
    enter: [
      { opacity: 0, transform: 'translateX(-18px)', clipPath: 'inset(0 18% 0 0)' },
      { opacity: 1, transform: 'translateX(0)', clipPath: 'inset(0 0% 0 0)' },
    ],
    exit: [
      { opacity: 1, transform: 'translateX(0)', clipPath: 'inset(0 0% 0 0)' },
      { opacity: 0, transform: 'translateX(-14px)', clipPath: 'inset(0 16% 0 0)' },
    ],
    enterMs: 320,
    exitMs: 190,
    enterEase: EASE_ENTER,
    exitEase: EASE_EXIT,
  },
  'curtain-center': {
    enter: [
      { opacity: 0, transform: 'translate(-50%, -6px) scaleX(0.94)', clipPath: 'inset(0 38% 0 38%)' },
      { opacity: 1, transform: 'translate(-50%, 0) scaleX(1)', clipPath: 'inset(0 0% 0 0)' },
    ],
    exit: [
      { opacity: 1, transform: 'translate(-50%, 0) scaleX(1)', clipPath: 'inset(0 0% 0 0)' },
      { opacity: 0, transform: 'translate(-50%, -4px) scaleX(0.96)', clipPath: 'inset(0 36% 0 36%)' },
    ],
    enterMs: 300,
    exitMs: 180,
    enterEase: EASE_ENTER,
    exitEase: EASE_EXIT,
  },
  'dock-up': {
    enter: [
      { opacity: 0, transform: 'translate(-50%, 22px) scale(0.985)' },
      { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
    ],
    exit: [
      { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
      { opacity: 0, transform: 'translate(-50%, 16px) scale(0.988)' },
    ],
    enterMs: 300,
    exitMs: 180,
    enterEase: EASE_ENTER,
    exitEase: EASE_EXIT,
  },
  'dock-down': {
    enter: [
      { opacity: 0, transform: 'translate(-50%, -18px) scale(0.985)' },
      { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
    ],
    exit: [
      { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
      { opacity: 0, transform: 'translate(-50%, -14px) scale(0.988)' },
    ],
    enterMs: 260,
    exitMs: 170,
    enterEase: EASE_ENTER,
    exitEase: EASE_EXIT,
  },
  'slide-left': {
    enter: [
      { opacity: 0, transform: 'translateX(-28px)' },
      { opacity: 1, transform: 'translateX(0)' },
    ],
    exit: [
      { opacity: 1, transform: 'translateX(0)' },
      { opacity: 0, transform: 'translateX(-22px)' },
    ],
    enterMs: 320,
    exitMs: 200,
    enterEase: EASE_ENTER,
    exitEase: EASE_EXIT,
  },
  'fade-lift': {
    enter: [
      { opacity: 0, transform: 'translateY(14px) scale(0.985)' },
      { opacity: 1, transform: 'translateY(0) scale(1)' },
    ],
    exit: [
      { opacity: 1, transform: 'translateY(0) scale(1)' },
      { opacity: 0, transform: 'translateY(10px) scale(0.988)' },
    ],
    enterMs: 240,
    exitMs: 160,
    enterEase: EASE_ENTER,
    exitEase: EASE_EXIT,
  },
  fade: {
    enter: [{ opacity: 0 }, { opacity: 1 }],
    exit: [{ opacity: 1 }, { opacity: 0 }],
    enterMs: 220,
    exitMs: 160,
    enterEase: EASE_ENTER,
    exitEase: EASE_EXIT,
  },
};

const presenceToken = new WeakMap<HTMLElement, number>();
const presenceAnim = new WeakMap<HTMLElement, Animation>();

function bumpPresence(el: HTMLElement): number {
  const prev = presenceAnim.get(el);
  if (prev) {
    try {
      prev.cancel();
    } catch {
      /* ignore */
    }
    presenceAnim.delete(el);
  }
  const next = (presenceToken.get(el) ?? 0) + 1;
  presenceToken.set(el, next);
  return next;
}

/**
 * Smoothly reveal a panel using a race-safe WAAPI presence preset.
 * Cancels any in-flight dismiss animation cleanly so rapid toggles never flicker or stick hidden.
 */
export function present(
  el: HTMLElement,
  preset: PresencePreset,
  opts: { duration?: number; delay?: number; force?: boolean; scope?: MotionScope } = {},
): Animation | null {
  const wasHidden = el.classList.contains('va-hidden') || el.classList.contains('is-exiting');
  bumpPresence(el);
  flag(el, 'is-exiting', false);
  show(el, true);
  if ((!wasHidden && !opts.force) || isCalm() || !el.animate) return null;
  const spec = PRESETS[preset];
  const anim = el.animate(spec.enter, {
    duration: opts.duration ?? spec.enterMs,
    delay: opts.delay ?? 0,
    easing: spec.enterEase,
    fill: opts.delay ? 'backwards' : 'none',
  });
  presenceAnim.set(el, anim);
  opts.scope?.trackAnim(anim);
  anim.finished.then(
    () => {
      if (presenceAnim.get(el) === anim) presenceAnim.delete(el);
    },
    () => {
      if (presenceAnim.get(el) === anim) presenceAnim.delete(el);
    },
  );
  return anim;
}

/**
 * Smoothly dismiss a panel before applying `.va-hidden` (`display: none`).
 * Marks `inert` immediately so stray clicks/keys never fire during exit; supports `immediate: true`
 * for synchronous resets (quit/hideMatch/reduced motion).
 */
export function dismiss(
  el: HTMLElement,
  preset: PresencePreset,
  opts: { duration?: number; immediate?: boolean; onDone?: () => void } = {},
): Promise<void> {
  if (el.classList.contains('va-hidden')) {
    bumpPresence(el);
    flag(el, 'is-exiting', false);
    opts.onDone?.();
    return Promise.resolve();
  }
  const token = bumpPresence(el);
  if (opts.immediate || isCalm() || !el.animate) {
    flag(el, 'is-exiting', false);
    show(el, false);
    opts.onDone?.();
    return Promise.resolve();
  }
  el.inert = true;
  el.setAttribute('aria-hidden', 'true');
  flag(el, 'is-exiting', true);
  const spec = PRESETS[preset];
  const anim = el.animate(spec.exit, {
    duration: opts.duration ?? spec.exitMs,
    easing: spec.exitEase,
    fill: 'forwards',
  });
  presenceAnim.set(el, anim);
  return anim.finished.then(
    () => {
      if (presenceToken.get(el) !== token) return;
      presenceAnim.delete(el);
      flag(el, 'is-exiting', false);
      show(el, false);
      try {
        anim.cancel();
      } catch {
        /* ignore */
      }
      opts.onDone?.();
    },
    () => {
      if (presenceAnim.get(el) === anim) presenceAnim.delete(el);
      flag(el, 'is-exiting', false);
    },
  );
}

/** Staggered entrance cascade for lists, stat columns, or recap cells. */
export function staggerIn(
  elements: Iterable<HTMLElement>,
  opts: {
    y?: number;
    x?: number;
    duration?: number;
    step?: number;
    delay?: number;
    scale?: number;
    scope?: MotionScope;
  } = {},
): void {
  if (isCalm()) return;
  const x = opts.x ?? 0;
  const y = opts.y ?? 10;
  const scale = opts.scale ?? 0.98;
  const duration = opts.duration ?? 240;
  const step = opts.step ?? 26;
  const baseDelay = opts.delay ?? 0;
  let i = 0;
  for (const el of elements) {
    if (!el.animate) continue;
    const anim = el.animate(
      [
        { opacity: 0, transform: `translate(${x}px, ${y}px) scale(${scale})` },
        { opacity: 1, transform: 'translate(0, 0) scale(1)' },
      ],
      {
        duration,
        delay: baseDelay + i * step,
        easing: EASE_ENTER,
        fill: 'backwards',
      },
    );
    opts.scope?.trackAnim(anim);
    i++;
  }
}

/** Mechanical odometer-style pop whenever a score or tabular counter changes. */
export function pulseNum(el: HTMLElement, opts: { scale?: number; y?: number; duration?: number; scope?: MotionScope } = {}): void {
  if (isCalm() || !el.animate) return;
  const s = opts.scale ?? 1.15;
  const y = opts.y ?? -4;
  const anim = el.animate(
    [
      { transform: `translateY(${y}px) scale(${s})`, opacity: 0.72 },
      { transform: 'translateY(1px) scale(0.98)', opacity: 1, offset: 0.65 },
      { transform: 'translateY(0) scale(1)', opacity: 1 },
    ],
    {
      duration: opts.duration ?? 240,
      easing: EASE_MOVE,
    },
  );
  opts.scope?.trackAnim(anim);
}

export interface FlipOptions {
  duration?: number;
  easing?: string;
  scale?: boolean;
  onFinish?: () => void;
}

/**
 * WAAPI FLIP between `el` before and after `mutate()`.
 * Never throws in headless/reduced-motion environments; resolves smoothly once settled.
 */
export function flip(el: HTMLElement, mutate: () => void, opts: FlipOptions = {}): Animation | null {
  const first = el.getBoundingClientRect();
  mutate();
  const last = el.getBoundingClientRect();
  if (isCalm() || !el.animate || first.width === 0 || last.width === 0) {
    opts.onFinish?.();
    return null;
  }
  const dx = first.left - last.left;
  const dy = first.top - last.top;
  const sx = opts.scale ? first.width / Math.max(1, last.width) : 1;
  const sy = opts.scale ? first.height / Math.max(1, last.height) : 1;
  if (Math.abs(dx) < 0.8 && Math.abs(dy) < 0.8 && Math.abs(sx - 1) < 0.02 && Math.abs(sy - 1) < 0.02) {
    opts.onFinish?.();
    return null;
  }
  const fromTransform = opts.scale
    ? `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`
    : `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
  const anim = el.animate(
    [{ transform: fromTransform }, { transform: 'translate(0, 0) scale(1, 1)' }],
    {
      duration: opts.duration ?? 260,
      easing: opts.easing ?? EASE_MOVE,
      fill: 'none',
    },
  );
  if (opts.onFinish) anim.finished.then(opts.onFinish, opts.onFinish);
  return anim;
}

/**
 * FLIP-morph a source panel into a target badge anchor before hiding the source.
 */
export function flipTo(
  fromEl: HTMLElement,
  toEl: HTMLElement,
  opts: { duration?: number; easing?: string; scope?: MotionScope } = {},
): Promise<void> {
  if (isCalm() || !fromEl.animate) return Promise.resolve();
  const a = fromEl.getBoundingClientRect();
  const b = toEl.getBoundingClientRect();
  if (a.width < 4 || a.height < 4 || b.width < 4 || b.height < 4) return Promise.resolve();
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const sx = Math.max(0.18, b.width / a.width);
  const sy = Math.max(0.18, b.height / a.height);
  const anim = fromEl.animate(
    [
      { transform: 'translate(-50%, 0) scale(1, 1)', opacity: 1 },
      { transform: `translate(calc(-50% + ${dx.toFixed(1)}px), ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`, opacity: 0.12 },
    ],
    {
      duration: opts.duration ?? 250,
      easing: opts.easing ?? EASE_MOVE,
      fill: 'forwards',
    },
  );
  opts.scope?.trackAnim(anim);
  return anim.finished.then(
    () => {
      anim.cancel();
    },
    () => {
      anim.cancel();
    },
  );
}

interface Killable {
  kill(): unknown;
}

/**
 * Interruptible motion & timer scope for a phase or panel:
 * cancelling or resetting mid-animation cleans up every timer, WAAPI animation, and GSAP timeline.
 */
export class MotionScope {
  private readonly anims = new Set<Animation>();
  private readonly tweens = new Set<Killable>();
  private readonly timers = new Set<{ id: number; resolve: () => void }>();

  trackAnim(a: Animation | null | undefined): void {
    if (!a) return;
    this.anims.add(a);
    const drop = () => this.anims.delete(a);
    a.finished.then(drop, drop);
  }

  trackTween(t: Killable): void {
    this.tweens.add(t);
  }

  wait(ms: number): Promise<void> {
    const dur = isCalm() ? Math.min(ms, 80) : ms;
    return new Promise((resolve) => {
      const entry = {
        id: 0,
        resolve: () => {
          this.timers.delete(entry);
          resolve();
        },
      };
      entry.id = window.setTimeout(entry.resolve, dur);
      this.timers.add(entry);
    });
  }

  clear(): void {
    for (const a of this.anims) {
      try {
        a.cancel();
      } catch {
        /* ignore */
      }
    }
    this.anims.clear();
    for (const t of this.tweens) {
      try {
        t.kill();
      } catch {
        /* ignore */
      }
    }
    this.tweens.clear();
    for (const entry of this.timers) {
      window.clearTimeout(entry.id);
      entry.resolve();
    }
    this.timers.clear();
  }
}
