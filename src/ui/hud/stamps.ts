import { h } from './dom';
import { isCalm } from './motion';

/**
 * Rubber stamps — the archive's ink. A stamp is a double-ruled frame + one word, inked in a player's colour,
 * slammed down with a short overshoot. The ink layer is worn (a noise mask: a few dry speckles) and its edges
 * wobble slightly (an SVG displacement filter), so it reads as ink on paper, not as a label.
 *
 * Used sparingly, only where the archive "registers" something: a round result (Duel), a discarded draw,
 * a swap, the champion on the victory card.
 */

let defsReady = false;

/** Injects the shared SVG filter once (referenced from CSS as `url(#va-ink-edge)`). */
export function ensureInkDefs(): void {
  if (defsReady || typeof document === 'undefined') return;
  defsReady = true;
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('width', '0');
  svg.setAttribute('height', '0');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.position = 'absolute';
  svg.innerHTML =
    '<filter id="va-ink-edge" x="-5%" y="-10%" width="110%" height="120%">' +
    '<feTurbulence type="fractalNoise" baseFrequency="0.045" numOctaves="2" seed="7" result="t"/>' +
    '<feDisplacementMap in="SourceGraphic" in2="t" scale="2.6" xChannelSelector="R" yChannelSelector="G"/>' +
    '</filter>';
  document.body.appendChild(svg);
}

export interface InkStampOptions {
  /** the stamped word (kept short: one word reads best) */
  text: string;
  /** a small line under the word, set in mono */
  sub?: string;
  /** ink colour */
  color: string;
  /** final tilt in degrees */
  tilt?: number;
  /** where: a class that positions it (`is-center`, `is-left`, `is-right`) */
  at?: 'center' | 'left' | 'right';
  /** how long it stays before lifting off, ms */
  holdMs?: number;
}

/** The ink itself (frame + word + optional mono sub-line); also used inside the victory card. */
export function inkBody(text: string, sub?: string): HTMLDivElement {
  return h(
    'div',
    'va-ink',
    null,
    h('span', 'va-ink__word', { text }),
    sub ? h('span', 'va-ink__sub', { text: sub }) : null,
  );
}

/** Slam animation shared by every stamp. */
export function slam(el: HTMLElement, tilt: number, delay = 0): Animation | null {
  if (isCalm() || !el.animate) return null;
  return el.animate(
    [
      { opacity: 0, transform: `rotate(${tilt - 9}deg) scale(1.75)` },
      { opacity: 1, transform: `rotate(${tilt + 1}deg) scale(0.95)`, offset: 0.62 },
      { opacity: 1, transform: `rotate(${tilt}deg) scale(1)` },
    ],
    { duration: 300, delay, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)', fill: 'backwards' },
  );
}

/** Lift off every stamp still over the table (the scene it belonged to is over). */
export function clearStamps(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.va-slip').forEach((el) => {
    if (isCalm() || !el.animate) el.remove();
    else el.animate([{ opacity: 0 }], { duration: 160, easing: 'ease-in', fill: 'forwards' }).finished.then(() => el.remove(), () => el.remove());
  });
}

/**
 * A free-standing stamp over the table: the ink on a small paper slip (so it reads over the dark basalt),
 * slammed down, held, then lifted off. Returns when it is gone.
 */
export function stampOver(root: HTMLElement, o: InkStampOptions): Promise<void> {
  ensureInkDefs();
  const tilt = o.tilt ?? -6;
  const el = h('div', `va-slip is-${o.at ?? 'center'}`, { 'aria-hidden': 'true', style: `--ink:${o.color};--tilt:${tilt}deg` }, inkBody(o.text, o.sub));
  root.appendChild(el);
  slam(el, tilt);
  const hold = o.holdMs ?? 1100;
  return new Promise((resolve) => {
    window.setTimeout(() => {
      if (isCalm() || !el.animate) {
        el.remove();
        resolve();
        return;
      }
      const a = el.animate(
        [
          { opacity: 1, transform: `rotate(${tilt}deg) translateY(0)` },
          { opacity: 0, transform: `rotate(${tilt}deg) translateY(-10px)` },
        ],
        { duration: 220, easing: 'ease-in', fill: 'forwards' },
      );
      a.finished.then(
        () => {
          el.remove();
          resolve();
        },
        () => {
          el.remove();
          resolve();
        },
      );
    }, 300 + hold);
  });
}
