import { armedPress, attr, flag, h, show, text, type ArmedPress } from './dom';
import type { SystemCornerApi } from './types';

/**
 * System corner K-L (docs/UI-DESIGN.md §1, §3.5, §8.3 extension 1, §10): `.va-help`, bottom-left of the 16:9 frame.
 * - 'menu': «Esc · menu». A real button (same branch as the Esc key, `handlers.pause`) when the director exposes
 *   a pause handler — needed on touch screens, which have no Esc; otherwise a plain label out of the Tab order.
 * - 'skip': «Spazio · salta» during an entrance (a label: Space or a click on the table skip it).
 * - `null`: hidden (title, gallery, victory, mythic cinema).
 * The room, the mode and the archive seed moved to the pause sheet; the key list to the title foot.
 */

type Setter = (v: string | number | null | undefined) => void;
type Toggle = (on: boolean) => void;

export type CornerKind = 'menu' | 'skip';

export interface SystemCornerOptions {
  /** The director's pause handler right now (`handlers.pause`), read at every `set()` and on click. */
  pause: () => (() => void) | undefined;
  /** UI click sound (optional). */
  click?: () => void;
}

export class SystemCorner implements SystemCornerApi {
  /** `.va-help` (measured panel). */
  readonly root: HTMLElement;
  private readonly opts: SystemCornerOptions;
  private readonly btn: HTMLButtonElement;
  private readonly btnGone: Toggle;
  private readonly labelGone: Toggle;
  private readonly setKey: Setter;
  private readonly setWord: Setter;
  private readonly setKind: (v: string | null) => void;
  private readonly press: ArmedPress;
  private kind: CornerKind | null = null;
  private asButton = false;

  constructor(host: HTMLElement, opts: SystemCornerOptions) {
    this.opts = opts;
    this.btn = h(
      'button',
      { class: 'va-help__btn va-t-label va-gone', type: 'button', 'aria-keyshortcuts': 'Escape' },
      h('kbd', null, 'Esc'),
      ' ',
      h('span', { class: 'va-help__word' }, '· menu'),
    );
    const key = h('kbd', null, 'Esc');
    const word = h('span', { class: 'va-help__word' }, '· menu');
    const label = h('span', { class: 'va-help__label va-t-label' }, key, ' ', word);
    this.btnGone = flag(this.btn, 'va-gone');
    this.labelGone = flag(label, 'va-gone');
    this.setKey = text(key);
    this.setWord = text(word);
    this.press = armedPress(this.btn, () => {
      const pause = this.opts.pause();
      if (!pause) return;
      this.opts.click?.();
      pause();
    });
    this.root = h(
      'div',
      {
        class: 'va-help va-panel va-plate-bg va-fade va-hidden',
        dataset: { kind: 'menu' },
        inert: true,
        'aria-hidden': 'true',
      },
      this.btn,
      label,
    );
    this.setKind = attr(this.root, 'data-kind');
    host.appendChild(this.root);
  }

  /** What the corner says: «Esc · menu», «Spazio · salta», or nothing. */
  set(kind: CornerKind | null): void {
    const asButton = kind === 'menu' && typeof this.opts.pause() === 'function';
    if (kind === this.kind && asButton === this.asButton) return;
    const wasButton = this.kind !== null && this.asButton;
    this.kind = kind;
    this.asButton = asButton;
    if (kind === null) {
      this.press.disarm();
      show(this.root, false);
      return;
    }
    this.setKind(kind);
    this.btnGone(!asButton);
    this.labelGone(asButton);
    if (!asButton) {
      this.setKey(kind === 'menu' ? 'Esc' : 'Spazio');
      this.setWord(kind === 'menu' ? '· menu' : '· salta');
    }
    show(this.root, true);
    // Enter / Space only from a key press that starts after the button appeared (§8.3)
    if (asButton && !wasButton) this.press.arm();
    else if (!asButton) this.press.disarm();
  }

  /** Re-read the pause handler (the director assigns `handlers` after the HUD is built). */
  refresh(): void {
    const k = this.kind;
    if (k === null) return;
    this.kind = null;
    this.set(k);
  }

  get current(): CornerKind | null {
    return this.kind;
  }

  dispose(): void {
    this.press.dispose();
  }
}
