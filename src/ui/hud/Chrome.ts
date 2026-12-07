import type { AudioManager } from '../../engine/AudioManager';
import { flag, h, renderRichText, setText, setVar } from './dom';
import { icon } from './glyphs';
import { dismiss, isCalm, present } from './motion';

/**
 * Online link status (`.va-net`): one small enamel pill under the sound key, a coloured dot and a short line.
 */
export class NetLine {
  readonly el: HTMLDivElement;
  private readonly label: HTMLSpanElement;

  constructor() {
    this.label = h('span', 'va-net__text');
    this.el = h('div', 'va-net va-hidden', { 'aria-hidden': 'true' }, h('i', 'va-net__dot'), this.label);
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
    present(this.el, 'fade-lift', { duration: 220 });
  }
}

/**
 * Toasts (`.va-toasts`): small enamel pills at top centre under the masthead, a colour dot each,
 * at most three, gone after 2.6 s.
 */
export class Ticker {
  readonly el: HTMLDivElement;

  constructor() {
    this.el = h('div', 'va-toasts', { 'aria-hidden': 'true' });
  }

  clear(): void {
    this.el.replaceChildren();
  }

  push(html: string, accent: string): void {
    const body = h('span', 'va-toast__text');
    renderRichText(body, html);
    const item = h('div', 'va-toast', { style: `--tc:${accent}` }, h('i', 'va-toast__dot'), body);
    this.el.appendChild(item);
    while (this.el.children.length > 3) this.el.firstElementChild?.remove();

    if (!isCalm() && item.animate) {
      item.animate(
        [
          { opacity: 0, transform: 'translateY(-10px) scale(0.92)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 300, easing: 'cubic-bezier(0.34, 1.42, 0.64, 1)' },
      );
    }

    window.setTimeout(() => {
      if (!item.isConnected) return;
      if (!isCalm() && item.animate) {
        const out = item.animate(
          [
            { opacity: 1, transform: 'translateY(0)' },
            { opacity: 0, transform: 'translateY(-8px)' },
          ],
          { duration: 180, easing: 'cubic-bezier(0.5, 0, 0.75, 0.2)' },
        );
        out.finished.then(() => item.remove(), () => item.remove());
      } else {
        item.remove();
      }
    }, 2600);
  }
}

/**
 * Menu key (`.va-help`), top left in a match: one enamel icon key that opens the pause sheet.
 * During an entrance it stays a menu key (the reveal card says how to skip).
 */
export class SystemCorner {
  readonly el: HTMLDivElement;
  private readonly btn: HTMLButtonElement;

  constructor(private readonly onMenu: () => void) {
    this.btn = h(
      'button',
      'va-key va-key--enamel va-key--icon',
      { type: 'button', 'data-menu': '', 'aria-label': 'Menu', title: 'Menu' },
      icon('menu'),
      h('kbd', '', { text: 'Esc' }),
    );
    this.btn.addEventListener('click', () => {
      this.btn.blur();
      this.onMenu();
    });
    this.el = h('div', 'va-help va-hidden', { 'aria-hidden': 'true', 'data-interactive': '' }, this.btn);
    this.el.inert = true;
  }

  setMode(mode: 'menu' | 'skip'): void {
    this.el.dataset.kind = mode;
  }

  showVisible(on: boolean, immediate = false): void {
    if (on) present(this.el, 'fade-lift', { duration: 240 });
    else void dismiss(this.el, 'fade', { immediate, duration: 150 });
  }
}

/**
 * Sound key (`.va-audio`), top right, always there: the icon key mutes (`[data-mute]`, a switch);
 * the volume slider (`[data-vol]`) lives in a small popover that opens on hover / focus.
 */
export class AudioControl {
  readonly el: HTMLDivElement;
  private readonly btn: HTMLButtonElement;
  private readonly slider: HTMLInputElement;
  private readonly listeners = new Set<(muted: boolean, volume: number) => void>();
  private muted = false;
  private volume = 1;

  constructor(private readonly audio: AudioManager) {
    this.btn = h(
      'button',
      'va-key va-key--enamel va-key--icon va-audio__mute',
      {
        type: 'button',
        'data-mute': '',
        role: 'switch',
        'aria-checked': 'true',
        'aria-label': 'Audio',
        title: 'Audio',
      },
      icon('soundOn', 'va-ico va-audio__on'),
      icon('soundOff', 'va-ico va-audio__off'),
      h('kbd', '', { text: 'M' }),
    );
    this.slider = h('input', 'va-range', {
      type: 'range',
      min: 0,
      max: 100,
      'data-vol': '',
      'aria-label': 'Volume effetti sonori',
    });
    const pop = h('div', 'va-audio__pop', null, icon('soundOff', 'va-ico va-audio__min'), this.slider, icon('soundOn', 'va-ico va-audio__max'));
    this.el = h('div', 'va-audio', { 'data-interactive': '' }, this.btn, pop);

    audio.onChange(({ muted, volume }) => {
      this.muted = muted;
      this.volume = volume;
      this.btn.setAttribute('aria-checked', String(!muted));
      flag(this.el, 'is-muted', muted);
      this.slider.value = String(Math.round(volume * 100));
      setVar(this.slider, '--pct', `${Math.round(volume * 100)}%`);
      for (const cb of this.listeners) cb(muted, volume);
    });

    this.btn.addEventListener('click', () => {
      this.btn.blur();
      audio.toggleMute();
    });
    bindRange(this.slider, audio);
  }

  /** Other audio controls (the pause sheet) mirror the state. */
  onState(cb: (muted: boolean, volume: number) => void): void {
    this.listeners.add(cb);
    cb(this.muted, this.volume);
  }

  get state(): { muted: boolean; volume: number } {
    return { muted: this.muted, volume: this.volume };
  }

  toggleMute(): void {
    this.audio.toggleMute();
  }
}

/** A volume range wired to the audio manager (shared by the sound popover and the pause sheet). */
export function bindRange(slider: HTMLInputElement, audio: AudioManager): void {
  slider.addEventListener('input', () => {
    const val = Number(slider.value);
    setVar(slider, '--pct', `${val}%`);
    audio.setVolume(val / 100);
  });
  slider.addEventListener('change', () => audio.play('card_place', { volume: 0.85 }));
}
