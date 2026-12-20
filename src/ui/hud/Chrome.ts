import type { AudioManager } from '../../engine/AudioManager';
import type { MusicManager, NowPlaying } from '../../engine/MusicManager';
import { flag, h, renderRichText, setText } from './dom';
import { icon } from './glyphs';
import { dismiss, isCalm, present } from './motion';
import { DEVICE } from '../../engine/device';
import { fullscreenMode, isFullscreen, onFullscreenChange, toggleFullscreen } from '../../engine/fullscreen';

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

  /** every line pushed is offered here first: true if the backboard prints it (the toast is then for phones only) */
  onPush: ((text: string, accent: string) => boolean) | null = null;

  push(html: string, accent: string): void {
    // the board prints plain text: tags out and entities decoded (an escaped apostrophe printed as &#39;)
    const plain = new DOMParser().parseFromString(html, 'text/html').body.textContent ?? '';
    const onBoard = this.onPush?.(plain, accent) ?? false;
    const body = h('span', 'va-toast__text');
    renderRichText(body, html);
    const item = h('div', onBoard ? 'va-toast is-onboard' : 'va-toast', { style: `--tc:${accent}` }, h('i', 'va-toast__dot'), body);
    this.el.appendChild(item);
    while (this.el.children.length > 3) this.el.firstElementChild?.remove();

    if (!isCalm() && item.animate) {
      item.animate(
        [
          { opacity: 0, transform: 'translateY(-10px) scale(0.92)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)' },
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
 * «Schermo intero»: one state for the corner key on a handheld and the settings switch.
 * With the Fullscreen API the switch toggles it (and remembers the choice); on the iPhone, where Safari keeps its
 * bars for pages, it explains the home-screen route instead (`onHomescreen`). Installed, it is never shown.
 */
export class FullscreenControl {
  private readonly switches: { btn: HTMLButtonElement; word: HTMLElement | null }[] = [];
  /** The corner key (`.va-fs`), top left on the title of a handheld. */
  readonly corner: HTMLDivElement;

  constructor(
    private readonly onClickSfx: () => void,
    private readonly onHomescreen: () => void,
  ) {
    const key = h(
      'button',
      'va-key va-key--enamel va-key--icon',
      { type: 'button', 'aria-label': 'Schermo intero', title: 'Schermo intero' },
      icon('expand', 'va-ico va-fs__on'),
      icon('collapse', 'va-ico va-fs__off'),
    );
    this.corner = h('div', 'va-fs va-hidden', { 'data-interactive': '' }, key);
    this.bind(key);
    onFullscreenChange(() => this.sync());
  }

  /** There is something to switch here (not installed, and either the API or the iPhone route). */
  get available(): boolean {
    return fullscreenMode() !== 'none';
  }

  /** Wires a switch (`role="switch"`); `word`, if given, spells the state out. */
  bind(btn: HTMLButtonElement, word: HTMLElement | null = null): void {
    btn.dataset.fs = '';
    btn.setAttribute('role', 'switch');
    this.switches.push({ btn, word });
    btn.addEventListener('click', () => {
      this.onClickSfx();
      if (fullscreenMode() === 'homescreen') this.onHomescreen();
      else void toggleFullscreen().then(() => this.sync());
    });
    this.sync();
  }

  /** The corner key: on the title only, on handhelds only. */
  showCorner(on: boolean): void {
    if (on && DEVICE.handheld && this.available) present(this.corner, 'fade-lift', { duration: 220 });
    else void dismiss(this.corner, 'fade', { immediate: !on, duration: 150 });
  }

  private sync(): void {
    const on = isFullscreen();
    for (const { btn, word } of this.switches) {
      btn.setAttribute('aria-checked', String(on));
      flag(btn, 'is-on', on);
      if (word) setText(word, on ? 'Schermo intero attivo' : 'Schermo intero');
    }
    flag(this.corner, 'is-on', on);
  }
}

/**
 * Editorial Now-Playing micro-pill (`.va-nowplaying`) displayed beneath `.va-audio`
 * whenever a character theme is active. Non-interactive, zero innerHTML, transform-only equalizer.
 */
export class NowPlayingBadge {
  readonly el: HTMLDivElement;
  private readonly titleEl: HTMLSpanElement;
  private readonly artistEl: HTMLSpanElement;
  private compactTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(audio: AudioManager, music?: MusicManager) {
    const bars = h(
      'span',
      'va-np__bars',
      { 'aria-hidden': 'true' },
      h('i', 'va-np__bar'),
      h('i', 'va-np__bar'),
      h('i', 'va-np__bar'),
    );
    this.titleEl = h('span', 'va-np__title');
    this.artistEl = h('span', 'va-np__artist');
    const textCol = h('div', 'va-np__text', null, this.titleEl, this.artistEl);
    this.el = h('div', 'va-nowplaying va-hidden', { 'aria-hidden': 'true' }, bars, textCol);
    this.el.inert = true;

    audio.onChange(({ muted, musicMuted }) => {
      flag(this.el, 'is-muted', muted || musicMuted);
    });
    music?.onTrackChange((t) => this.sync(t));
  }

  private sync(t: NowPlaying | null): void {
    if (this.compactTimer) clearTimeout(this.compactTimer);
    if (!t) {
      void dismiss(this.el, 'fade', { duration: 180 });
      return;
    }
    flag(this.el, 'is-compact', false);
    this.compactTimer = setTimeout(() => flag(this.el, 'is-compact', true), 4000);
    setText(this.titleEl, t.title);
    setText(this.artistEl, t.artist);
    present(this.el, 'fade-lift', { duration: 220 });
  }
}
