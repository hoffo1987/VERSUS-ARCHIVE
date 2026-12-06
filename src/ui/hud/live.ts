/**
 * Screen-reader announcements (docs/UI-DESIGN.md zone V, §8.1): one polite and one assertive `aria-live`
 * region, created once and reused (a second `Live` on the same host shares them).
 * - polite: identical messages within 1 s are dropped; messages arriving within 50 ms are joined into one;
 * - assertive: at most one every 3 s; a message arriving sooner waits (only the latest waiting one survives).
 * The regions live in `host` (default `document.body`), outside `#hud`, so announcements never count as HUD
 * mutations in the audit. Timers are plain `setTimeout`: announcements must not follow the GSAP timeline
 * (a paused match still announces).
 */

const DEDUPE_MS = 1000;
const BATCH_MS = 50;
const ASSERTIVE_GAP_MS = 3000;

type Kind = 'polite' | 'assertive';

function region(host: HTMLElement, kind: Kind): HTMLElement {
  const found = host.querySelector<HTMLElement>(`:scope > [data-va-live="${kind}"]`);
  if (found) return found;
  const el = document.createElement('div');
  el.className = 'va-sr';
  el.dataset.vaLive = kind;
  el.setAttribute('role', kind === 'polite' ? 'status' : 'alert');
  el.setAttribute('aria-live', kind);
  el.setAttribute('aria-atomic', 'true');
  host.appendChild(el);
  return el;
}

export class Live {
  private readonly politeEl: HTMLElement;
  private readonly assertiveEl: HTMLElement;
  private batch: string[] = [];
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private lastPolite = '';
  private lastPoliteAt = Number.NEGATIVE_INFINITY;
  private lastAssertive = '';
  private lastAssertiveAt = Number.NEGATIVE_INFINITY;
  private pending: string | null = null;
  private assertiveTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: HTMLElement = document.body) {
    this.politeEl = region(host, 'polite');
    this.assertiveEl = region(host, 'assertive');
  }

  /** Announce politely (after the current speech). Empty strings are ignored. */
  polite(msg: string): void {
    const s = msg.trim();
    if (!s) return;
    const now = performance.now();
    if (s === this.lastPolite && now - this.lastPoliteAt < DEDUPE_MS) return;
    if (this.batch.includes(s)) return;
    this.lastPolite = s;
    this.lastPoliteAt = now;
    this.batch.push(s);
    this.batchTimer ??= setTimeout(() => this.flushPolite(), BATCH_MS);
  }

  /** Announce at once, interrupting (at most one every 3 s; a sooner one waits, the latest wins). */
  assertive(msg: string): void {
    const s = msg.trim();
    if (!s) return;
    const now = performance.now();
    const wait = this.lastAssertiveAt + ASSERTIVE_GAP_MS - now;
    if (wait <= 0 && this.assertiveTimer === null) {
      this.speakAssertive(s);
      return;
    }
    this.pending = s;
    this.assertiveTimer ??= setTimeout(() => {
      this.assertiveTimer = null;
      const next = this.pending;
      this.pending = null;
      if (next !== null && next !== this.lastAssertive) this.speakAssertive(next);
    }, Math.max(0, wait));
  }

  /** Drop everything pending and empty both regions. */
  clear(): void {
    if (this.batchTimer !== null) clearTimeout(this.batchTimer);
    if (this.assertiveTimer !== null) clearTimeout(this.assertiveTimer);
    this.batchTimer = this.assertiveTimer = null;
    this.batch = [];
    this.pending = null;
    this.lastPolite = this.lastAssertive = '';
    this.lastPoliteAt = Number.NEGATIVE_INFINITY;
    this.politeEl.textContent = '';
    this.assertiveEl.textContent = '';
  }

  /** Stop the timers (the shared regions stay in the DOM for other instances). */
  dispose(): void {
    if (this.batchTimer !== null) clearTimeout(this.batchTimer);
    if (this.assertiveTimer !== null) clearTimeout(this.assertiveTimer);
    this.batchTimer = this.assertiveTimer = null;
    this.batch = [];
    this.pending = null;
  }

  private flushPolite(): void {
    this.batchTimer = null;
    const text = this.batch.join(' ');
    this.batch = [];
    if (text) this.write(this.politeEl, text);
  }

  private speakAssertive(s: string): void {
    this.lastAssertive = s;
    this.lastAssertiveAt = performance.now();
    this.write(this.assertiveEl, s);
  }

  /** Replace the region's text; an identical text is cleared first so it is announced again. */
  private write(el: HTMLElement, text: string): void {
    if (el.textContent === text) {
      el.textContent = '';
      requestAnimationFrame(() => {
        el.textContent = text;
      });
    } else el.textContent = text;
  }
}
