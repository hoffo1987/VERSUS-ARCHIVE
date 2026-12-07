import { h } from './dom';

/**
 * Accessible live region announcer: polite announcements queue cleanly;
 * assertive announcements are rate-limited to avoid interrupting players mid-action.
 */
export class LiveAnnouncer {
  readonly el: HTMLDivElement;
  private readonly politeEl: HTMLSpanElement;
  private readonly assertiveEl: HTMLSpanElement;
  private lastAssert = 0;

  constructor() {
    this.politeEl = h('span', 'va-sr', { 'aria-live': 'polite', 'aria-atomic': 'true' });
    this.assertiveEl = h('span', 'va-sr', { 'aria-live': 'assertive', 'aria-atomic': 'true' });
    this.el = h('div', 'va-sr', { 'aria-hidden': 'false' }, this.politeEl, this.assertiveEl);
  }

  polite(text: string): void {
    this.politeEl.textContent = '';
    requestAnimationFrame(() => {
      this.politeEl.textContent = text;
    });
  }

  assertive(text: string): void {
    const now = performance.now();
    if (now - this.lastAssert < 900) {
      this.polite(text);
      return;
    }
    this.lastAssert = now;
    this.assertiveEl.textContent = '';
    requestAnimationFrame(() => {
      this.assertiveEl.textContent = text;
    });
  }
}
