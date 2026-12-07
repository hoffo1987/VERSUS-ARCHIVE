import type { AudioManager } from '../../engine/AudioManager';
import { flag, h, renderRichText, setText, setVar } from './dom';
import { menuIcon, soundIcon } from './glyphs';
import { dismiss, isCalm, present } from './motion';

/**
 * Compact Net Status indicator (`.va-net`) for online matches.
 * Direct child of `.va-hud`, anchored under the matching top corner.
 */
export class NetLine {
  readonly el: HTMLDivElement;
  private readonly dot: HTMLSpanElement;
  private readonly label: HTMLSpanElement;

  constructor() {
    this.dot = h('span', 'va-net__dot');
    this.label = h('span', 'va-net__text');
    this.el = h('div', 'va-net va-hidden', { 'aria-hidden': 'true' }, this.dot, this.label);
    this.el.inert = true;
  }

  hide(immediate = false): void {
    delete this.el.dataset.tone;
    delete this.el.dataset.side;
    void dismiss(this.el, 'fade', { immediate, duration: 150 });
  }

  setStatus(text: string, tone: 'ok' | 'warn' | 'bad', side: 'me' | 'opp' = 'me'): void {
    this.el.dataset.tone = tone;
    this.el.dataset.side = side;
    setText(this.label, text);
    present(this.el, 'fade-lift', { duration: 200 });
  }
}

/**
 * Quiet editorial Ticker (`.va-toasts`) for synergy formations and system events.
 * Uses safe DOM parsing (`renderRichText`), never echoes routine placements.
 */
export class Ticker {
  readonly el: HTMLDivElement;

  constructor() {
    this.el = h('div', 'va-toasts');
  }

  clear(): void {
    this.el.replaceChildren();
  }

  push(html: string, accent: string): void {
    const bar = h('span', 'va-toast__bar');
    const body = h('span', 'va-toast__text');
    renderRichText(body, html);
    const item = h('div', 'va-toast', { style: `--tc:${accent}` }, bar, body);
    this.el.appendChild(item);
    while (this.el.children.length > 3) this.el.firstElementChild?.remove();

    if (!isCalm() && item.animate) {
      item.animate(
        [
          { opacity: 0, transform: 'translateX(12px)' },
          { opacity: 1, transform: 'translateX(0)' },
        ],
        { duration: 200, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    }

    window.setTimeout(() => {
      if (!item.isConnected) return;
      if (!isCalm() && item.animate) {
        const out = item.animate(
          [
            { opacity: 1, transform: 'translateX(0)' },
            { opacity: 0, transform: 'translateX(8px)' },
          ],
          { duration: 180, easing: 'cubic-bezier(0.55, 0, 0.85, 0.35)' },
        );
        out.finished.then(() => item.remove(), () => item.remove());
      } else {
        item.remove();
      }
    }, 2600);
  }
}

/**
 * Top-left Corner System Action (`.va-help`):
 * Displays `Spazio · Salta` during slab entrances and `Menu` (Esc) during normal play.
 */
export class SystemCorner {
  readonly el: HTMLDivElement;
  private readonly btn: HTMLButtonElement;
  private readonly iconSlot: HTMLSpanElement;
  private readonly labelEl: HTMLSpanElement;
  private readonly keyEl: HTMLElement;
  private mode: 'menu' | 'skip' = 'menu';

  constructor(private readonly onMenu: () => void) {
    this.iconSlot = h('span', 'va-help__icon', null, menuIcon());
    this.labelEl = h('span', 'va-help__label', { text: 'Menu' });
    this.keyEl = h('kbd', 'va-help__kbd', { text: 'ESC' });
    this.btn = h(
      'button',
      'va-help__btn',
      { type: 'button', title: 'Menu di pausa (Esc)' },
      this.iconSlot,
      this.labelEl,
      this.keyEl,
    );
    this.btn.addEventListener('click', () => {
      this.btn.blur();
      if (this.mode === 'menu') this.onMenu();
    });

    this.el = h('div', 'va-help va-hidden', { 'aria-hidden': 'true', 'data-interactive': '' }, this.btn);
    this.el.inert = true;
  }

  setMode(mode: 'menu' | 'skip'): void {
    this.mode = mode;
    flag(this.el, 'is-skip', mode === 'skip');
    setText(this.labelEl, mode === 'skip' ? 'Salta entrata' : 'Menu');
    setText(this.keyEl, mode === 'skip' ? 'SPAZIO' : 'ESC');
    this.btn.disabled = mode === 'skip';
  }

  showVisible(on: boolean, immediate = false): void {
    if (on) present(this.el, 'fade-lift', { duration: 220 });
    else void dismiss(this.el, 'fade', { immediate, duration: 150 });
  }
}

/**
 * Top-right Audio Control (`.va-audio`):
 * Uses `role="switch"` with visible text strictly matching `aria-label` prefix ("Audio"),
 * eliminating axe `label-content-name-mismatch`.
 */
export class AudioControl {
  readonly el: HTMLDivElement;
  private readonly btn: HTMLButtonElement;
  private readonly iconSlot: HTMLSpanElement;
  private readonly textEl: HTMLSpanElement;
  private readonly slider: HTMLInputElement;

  constructor(audio: AudioManager) {
    this.iconSlot = h('span', 'va-audio__icon', null, soundIcon(false));
    this.textEl = h('span', 'va-audio__label', { text: 'Audio' });
    this.btn = h(
      'button',
      'va-audio__mute',
      {
        type: 'button',
        'data-mute': '',
        role: 'switch',
        'aria-checked': 'true',
        'aria-label': 'Audio',
        title: 'Audio (M)',
      },
      this.iconSlot,
      this.textEl,
    );
    this.slider = h('input', 'va-audio__vol', {
      type: 'range',
      min: 0,
      max: 100,
      'data-vol': '',
      'aria-label': 'Volume effetti sonori',
    });

    this.el = h('div', 'va-audio', { 'data-interactive': '' }, this.btn, this.slider);

    audio.onChange(({ muted, volume }) => {
      this.btn.setAttribute('aria-checked', String(!muted));
      this.iconSlot.replaceChildren(soundIcon(muted));
      setText(this.textEl, muted ? 'Audio off' : 'Audio');
      flag(this.el, 'is-muted', muted);
      this.slider.value = String(Math.round(volume * 100));
      setVar(this.slider, '--pct', `${Math.round(volume * 100)}%`);
    });

    this.btn.addEventListener('click', () => {
      this.btn.blur();
      audio.toggleMute();
    });
    this.slider.addEventListener('input', () => {
      const val = Number(this.slider.value);
      setVar(this.slider, '--pct', `${val}%`);
      audio.setVolume(val / 100);
    });
    this.slider.addEventListener('change', () => audio.play('card_place', { volume: 0.85 }));
  }
}
