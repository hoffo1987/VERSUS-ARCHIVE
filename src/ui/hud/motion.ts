const mq = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

export function isCalm(): boolean {
  return mq?.matches ?? false;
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
      duration: opts.duration ?? 240,
      easing: opts.easing ?? 'cubic-bezier(0.25, 0.9, 0.3, 1)',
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
      { transform: 'translate(0, 0) scale(1, 1)', opacity: 1 },
      { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`, opacity: 0.15 },
    ],
    {
      duration: opts.duration ?? 240,
      easing: opts.easing ?? 'cubic-bezier(0.25, 0.9, 0.3, 1)',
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

  /** Fast-forward pending timers & animations immediately. */
  skip(): void {
    for (const e of [...this.timers]) {
      window.clearTimeout(e.id);
      e.resolve();
    }
    for (const a of [...this.anims]) {
      a.finish();
    }
    this.anims.clear();
  }

  clear(): void {
    for (const e of [...this.timers]) window.clearTimeout(e.id);
    this.timers.clear();
    for (const a of [...this.anims]) a.cancel();
    this.anims.clear();
    for (const t of [...this.tweens]) t.kill();
    this.tweens.clear();
  }
}
