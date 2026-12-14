import type { AudioManager } from '../../engine/AudioManager';
import type { MusicManager, NowPlaying } from '../../engine/MusicManager';
import { flag, h, renderRichText, setText, setVar } from './dom';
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
 * «Schermo intero»: one state, any number of switches (the corner key on the title of a handheld, the pause sheet).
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
      btn.blur();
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
      // the pause sheet only offers the real switch (the iPhone explanation is a sheet of its own)
      if (btn.closest('.va-card')) flag(btn, 'va-hidden', fullscreenMode() !== 'api');
      if (word) setText(word, on ? 'Schermo intero attivo' : 'Schermo intero');
    }
    flag(this.corner, 'is-on', on);
  }
}

export interface AudioControlSnapshot {
  muted: boolean;
  volume: number;
  musicMuted: boolean;
  musicVolume: number;
}

type AudioStateListener = (muted: boolean, volume: number, musicMuted: boolean, musicVolume: number) => void;

/** What the «Grafica ULTRA» switch drives (the renderer, behind the boot's wiring). */
export interface GraphicsHost {
  readonly ultra: boolean;
  setUltra(on: boolean): Promise<void>;
}

/**
 * «Grafica ULTRA», on or off at the player's discretion: one state, any number of switches (the sound popover,
 * the pause sheet). Turning it on compiles the scene for the richer render graph first, so a switch reads
 * "preparo…" for the moment that takes; the renderer remembers the choice across sessions.
 */
export class GraphicsControl {
  private host: GraphicsHost | null = null;
  private readonly switches: { btn: HTMLButtonElement; word: HTMLElement | null }[] = [];
  private busy = false;

  constructor(private readonly onClickSfx: () => void) {}

  attach(host: GraphicsHost): void {
    this.host = host;
    this.sync();
  }

  /** Wires a switch (`role="switch"`) to the mode; `word`, if given, spells the state out. */
  bind(btn: HTMLButtonElement, word: HTMLElement | null = null): void {
    this.switches.push({ btn, word });
    btn.addEventListener('click', () => void this.toggle());
    this.sync();
  }

  private async toggle(): Promise<void> {
    const host = this.host;
    if (!host || this.busy) return;
    this.onClickSfx();
    this.busy = true;
    this.sync();
    try {
      await host.setUltra(!host.ultra);
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  private sync(): void {
    const on = this.host?.ultra ?? false;
    for (const { btn, word } of this.switches) {
      btn.setAttribute('aria-checked', String(on));
      btn.setAttribute('aria-busy', String(this.busy));
      flag(btn, 'is-on', on);
      flag(btn, 'is-busy', this.busy);
      if (word) setText(word, this.busy ? 'Grafica: preparo…' : on ? 'Grafica ULTRA attiva' : 'Grafica ULTRA spenta');
    }
  }
}

/**
 * Sound key (`.va-audio`), top right, always there: the icon key mutes (`[data-mute]`, a switch);
 * the dual SFX & Musica controls (`[data-vol]`, `[data-music-mute]`, `[data-music-vol]`) live
 * inside a stacked enamel popover that opens on hover / focus; its last row is the «Grafica ULTRA» switch
 * (`[data-gfx]`).
 */
export class AudioControl {
  readonly el: HTMLDivElement;
  private readonly btn: HTMLButtonElement;
  private readonly slider: HTMLInputElement;
  private readonly musicBtn: HTMLButtonElement;
  private readonly musicSlider: HTMLInputElement;
  private readonly listeners = new Set<AudioStateListener>();
  private muted = false;
  private volume = 1;
  private musicMuted = false;
  private musicVolume = 0.72;

  constructor(
    private readonly audio: AudioManager,
    graphics?: GraphicsControl,
  ) {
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

    this.musicBtn = h(
      'button',
      'va-audio__mbtn',
      {
        type: 'button',
        'data-music-mute': '',
        role: 'switch',
        'aria-checked': 'true',
        'aria-label': 'Musica',
        title: 'Musica on/off',
      },
      icon('musicOn', 'va-ico va-audio__mon'),
      icon('musicOff', 'va-ico va-audio__moff'),
    );
    this.musicSlider = h('input', 'va-range', {
      type: 'range',
      min: 0,
      max: 100,
      'data-music-vol': '',
      'aria-label': 'Volume musica',
    });

    const rowSfx = h(
      'div',
      'va-audio__row',
      null,
      icon('soundOff', 'va-ico va-audio__min'),
      this.slider,
      icon('soundOn', 'va-ico va-audio__max'),
    );
    const rowMusic = h(
      'div',
      'va-audio__row va-audio__row--music',
      null,
      this.musicBtn,
      this.musicSlider,
      icon('musicOn', 'va-ico va-audio__max'),
    );
    const pop = h('div', 'va-audio__pop', null, rowSfx, rowMusic);
    if (graphics) {
      const gfx = h(
        'button',
        'va-gfx',
        {
          type: 'button',
          'data-gfx': '',
          role: 'switch',
          'aria-checked': 'false',
          'aria-label': 'Grafica ULTRA',
          title: 'Occlusione ambientale, riflessi, profondità di campo, ombre e lastre più definite. Chiede una scheda video capace.',
        },
        icon('ultra'),
        h('span', 'va-gfx__label', { text: 'Grafica ULTRA' }),
        h('span', 'va-gfx__track', null, h('i', '')),
      );
      graphics.bind(gfx);
      pop.appendChild(h('div', 'va-audio__row va-audio__row--gfx', null, gfx));
    }
    this.el = h('div', 'va-audio', { 'data-interactive': '' }, this.btn, pop);

    audio.onChange(({ muted, volume, musicMuted, musicVolume }) => {
      this.muted = muted;
      this.volume = volume;
      this.musicMuted = musicMuted;
      this.musicVolume = musicVolume;

      this.btn.setAttribute('aria-checked', String(!muted));
      flag(this.el, 'is-muted', muted);
      this.slider.value = String(Math.round(volume * 100));
      setVar(this.slider, '--pct', `${Math.round(volume * 100)}%`);

      this.musicBtn.setAttribute('aria-checked', String(!musicMuted));
      flag(this.el, 'is-music-muted', musicMuted);
      this.musicSlider.value = String(Math.round(musicVolume * 100));
      setVar(this.musicSlider, '--pct', `${Math.round(musicVolume * 100)}%`);

      for (const cb of this.listeners) cb(muted, volume, musicMuted, musicVolume);
    });

    this.btn.addEventListener('click', () => {
      this.btn.blur();
      audio.toggleMute();
    });
    this.musicBtn.addEventListener('click', () => {
      this.musicBtn.blur();
      audio.toggleMusicMute();
    });
    bindRange(this.slider, audio);
    bindMusicRange(this.musicSlider, audio);
  }

  /** Other audio controls (the pause sheet) mirror the state. */
  onState(cb: AudioStateListener): void {
    this.listeners.add(cb);
    cb(this.muted, this.volume, this.musicMuted, this.musicVolume);
  }

  get state(): AudioControlSnapshot {
    return {
      muted: this.muted,
      volume: this.volume,
      musicMuted: this.musicMuted,
      musicVolume: this.musicVolume,
    };
  }

  toggleMute(): void {
    this.audio.toggleMute();
  }

  toggleMusicMute(): void {
    this.audio.toggleMusicMute();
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

/** Music bus volume range wired to the audio manager (shared by the sound popover and the pause sheet). */
export function bindMusicRange(slider: HTMLInputElement, audio: AudioManager): void {
  slider.addEventListener('input', () => {
    const val = Number(slider.value);
    setVar(slider, '--pct', `${val}%`);
    audio.setMusicVolume(val / 100);
  });
}

/**
 * Editorial Now-Playing micro-pill (`.va-nowplaying`) displayed beneath `.va-audio`
 * whenever a character theme is active. Non-interactive, zero innerHTML, transform-only equalizer.
 */
export class NowPlayingBadge {
  readonly el: HTMLDivElement;
  private readonly titleEl: HTMLSpanElement;
  private readonly artistEl: HTMLSpanElement;
  private track: NowPlaying | null = null;
  private muted = false;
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
      this.muted = muted || musicMuted;
      this.sync();
    });

    music?.onTrackChange((t) => {
      this.track = t;
      this.sync();
    });
  }

  private sync(): void {
    const t = this.track;
    if (!t) {
      void dismiss(this.el, 'fade', { duration: 180 });
      return;
    }
    if (this.titleEl.textContent !== t.title) {
      // a new track: spelled out for a moment, then (phones, through CSS) folded down to the bars
      flag(this.el, 'is-compact', false);
      if (this.compactTimer) clearTimeout(this.compactTimer);
      this.compactTimer = setTimeout(() => flag(this.el, 'is-compact', true), 4000);
    }
    setText(this.titleEl, t.title);
    setText(this.artistEl, t.artist);
    flag(this.el, 'is-muted', this.muted);
    present(this.el, 'fade-lift', { duration: 220 });
  }
}
