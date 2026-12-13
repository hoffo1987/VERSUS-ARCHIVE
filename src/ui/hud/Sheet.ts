import type { AudioManager } from '../../engine/AudioManager';
import type { ModifierDef } from '../../game/types';
import type { AudioControl, FullscreenControl, GraphicsControl } from './Chrome';
import { bindMusicRange, bindRange } from './Chrome';
import { flag, h, setText, setVar } from './dom';
import { icon, modIcon } from './glyphs';
import { buildHowTo } from './HowTo';
import { MotionScope, dismiss, flipTo, isCalm, present } from './motion';
import { MOD_WORDS, sentence } from './vocab';

type SheetKind = 'none' | 'modifier' | 'pause' | 'notice';

const RISE: Keyframe[] = [
  { opacity: 0, transform: 'translateY(22px) scale(0.96)' },
  { opacity: 1, transform: 'translateY(0) scale(1)' },
];
const SPRING = 'cubic-bezier(0.2, 0.9, 0.25, 1.06)';

/**
 * One centred ivory card (`.va-modal > .va-card[data-kind]`) for three mutually exclusive moments:
 * - `modifier`: the match rule, announced once, then it flies into the masthead chip;
 * - `pause`: «Partita in pausa» with big keys Riprendi / Come si gioca / Audio / Musica / Abbandona. The card *is*
 *   the confirmation: «Abbandona» (`[data-yes]`) quits, «Riprendi» (`[data-no]`) or Esc resumes;
 * - `notice`: online disconnects and closed rooms (`[data-ok]`).
 */
export class Sheet {
  readonly el: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private readonly seal: HTMLSpanElement;
  private readonly titleEl: HTMLHeadingElement;
  private readonly bodyEl: HTMLParagraphElement;
  private readonly noteEl: HTMLParagraphElement;
  private readonly bar: HTMLDivElement;
  private readonly mainView: HTMLDivElement;
  private readonly howView: HTMLDivElement;
  private readonly keys: HTMLDivElement;
  private readonly yesBtn: HTMLButtonElement;
  private readonly noBtn: HTMLButtonElement;
  private readonly helpBtn: HTMLButtonElement;
  private readonly audioBtn: HTMLButtonElement;
  private readonly audioWord: HTMLSpanElement;
  private readonly volRow: HTMLDivElement;
  private readonly volSlider: HTMLInputElement;
  private readonly musicBtn: HTMLButtonElement;
  private readonly musicWord: HTMLSpanElement;
  private readonly musicVolRow: HTMLDivElement;
  private readonly musicVolSlider: HTMLInputElement;
  private readonly okBtn: HTMLButtonElement;

  private kind: SheetKind = 'none';
  private scope = new MotionScope();
  private quitDone: ((yes: boolean) => void) | null = null;
  private noticeDone: (() => void) | null = null;
  private modFinish: (() => void) | null = null;
  private keyGuard: ((e: KeyboardEvent) => void) | null = null;
  private modClick: (() => void) | null = null;
  private modKey: ((e: KeyboardEvent) => void) | null = null;

  constructor(
    private readonly hudRoot: HTMLElement,
    private readonly onClickSfx: () => void,
    audioControl: AudioControl,
    audio: AudioManager,
    graphics: GraphicsControl,
    fullscreen?: FullscreenControl,
  ) {
    this.seal = h('span', 'va-card__seal');
    this.titleEl = h('h2', 'va-card__title');
    this.bodyEl = h('p', 'va-card__body');
    this.noteEl = h(
      'p',
      'va-card__note va-hidden',
      null,
      h('span', '', { 'data-only': 'pointer', text: 'Clic per continuare' }),
      h('span', '', { 'data-only': 'touch', text: 'Tocca per continuare' }),
      h('span', '', { 'data-only': 'kbd' }, h('kbd', '', { text: 'Invio' }), ' per continuare'),
    );
    this.bar = h('div', 'va-card__bar va-hidden', null, h('i', ''));

    this.noBtn = h(
      'button',
      'va-key va-key--brass va-key--tall',
      { type: 'button', 'data-no': '' },
      icon('play'),
      h('span', '', { text: 'Riprendi' }),
      h('kbd', '', { text: 'Esc' }),
    );
    this.helpBtn = h('button', 'va-key va-key--tall', { type: 'button', 'data-help': '' }, icon('help'), h('span', '', { text: 'Come si gioca' }));
    this.audioWord = h('span', '', { text: 'Audio attivo' });
    this.audioBtn = h(
      'button',
      'va-key va-key--tall va-card__audio',
      { type: 'button', 'data-audio': '', role: 'switch', 'aria-checked': 'true' },
      icon('soundOn', 'va-ico va-card__on'),
      icon('soundOff', 'va-ico va-card__off'),
      this.audioWord,
    );
    this.volSlider = h('input', 'va-range', { type: 'range', min: 0, max: 100, 'aria-label': 'Volume effetti sonori' });
    this.volRow = h('div', 'va-card__vol', null, icon('soundOff', 'va-ico'), this.volSlider, icon('soundOn', 'va-ico'));

    this.musicWord = h('span', '', { text: 'Musica attiva' });
    this.musicBtn = h(
      'button',
      'va-key va-key--tall va-card__music',
      { type: 'button', 'data-music': '', role: 'switch', 'aria-checked': 'true' },
      icon('musicOn', 'va-ico va-card__mon'),
      icon('musicOff', 'va-ico va-card__moff'),
      this.musicWord,
    );
    this.musicVolSlider = h('input', 'va-range', { type: 'range', min: 0, max: 100, 'data-music-vol': '', 'aria-label': 'Volume musica' });
    this.musicVolRow = h('div', 'va-card__vol va-card__mvol', null, icon('musicOff', 'va-ico'), this.musicVolSlider, icon('musicOn', 'va-ico'));

    const gfxWord = h('span', '', { text: 'Grafica ULTRA spenta' });
    const gfxBtn = h(
      'button',
      'va-key va-key--tall va-card__gfx',
      { type: 'button', 'data-gfx': '', role: 'switch', 'aria-checked': 'false' },
      icon('ultra'),
      gfxWord,
    );
    graphics.bind(gfxBtn, gfxWord);

    const fsWord = h('span', '', { text: 'Schermo intero' });
    const fsBtn = h(
      'button',
      'va-key va-key--tall va-card__fs',
      { type: 'button', 'aria-checked': 'false' },
      icon('expand', 'va-ico va-fs__on'),
      icon('collapse', 'va-ico va-fs__off'),
      fsWord,
    );
    if (fullscreen) fullscreen.bind(fsBtn, fsWord);
    else fsBtn.classList.add('va-hidden');

    this.yesBtn = h(
      'button',
      'va-key va-key--danger va-key--tall',
      { type: 'button', 'data-yes': '' },
      icon('close'),
      h('span', '', { text: 'Abbandona' }),
    );
    this.okBtn = h('button', 'va-key va-key--brass va-key--wide va-hidden', { type: 'button', 'data-ok': '', text: 'Ok' });

    this.keys = h('div', 'va-card__keys va-hidden', null, this.noBtn, this.audioBtn, this.musicBtn, this.volRow, this.musicVolRow, gfxBtn, fsBtn, this.helpBtn, this.yesBtn);

    this.noBtn.addEventListener('click', () => {
      this.onClickSfx();
      this.resolveQuit(false);
    });
    this.yesBtn.addEventListener('click', () => {
      this.onClickSfx();
      this.resolveQuit(true);
    });
    this.helpBtn.addEventListener('click', () => {
      this.onClickSfx();
      this.setView('howto');
    });
    this.audioBtn.addEventListener('click', () => {
      audioControl.toggleMute();
    });
    this.musicBtn.addEventListener('click', () => {
      audioControl.toggleMusicMute();
    });
    this.okBtn.addEventListener('click', () => {
      this.onClickSfx();
      const fn = this.noticeDone;
      this.closeAll(false);
      fn?.();
    });

    audioControl.onState((muted, volume, musicMuted, musicVolume) => {
      this.audioBtn.setAttribute('aria-checked', String(!muted));
      flag(this.audioBtn, 'is-muted', muted);
      setText(this.audioWord, muted ? 'Audio spento' : 'Audio attivo');
      this.volSlider.value = String(Math.round(volume * 100));
      setVar(this.volSlider, '--pct', `${Math.round(volume * 100)}%`);

      this.musicBtn.setAttribute('aria-checked', String(!musicMuted));
      flag(this.musicBtn, 'is-muted', musicMuted);
      setText(this.musicWord, musicMuted ? 'Musica spenta' : 'Musica attiva');
      this.musicVolSlider.value = String(Math.round(musicVolume * 100));
      setVar(this.musicVolSlider, '--pct', `${Math.round(musicVolume * 100)}%`);
    });
    bindRange(this.volSlider, audio);
    bindMusicRange(this.musicVolSlider, audio);

    this.mainView = h(
      'div',
      'va-card__view',
      null,
      h('div', 'va-card__head', null, this.seal, h('div', 'va-card__text', null, this.titleEl, this.bodyEl)),
      this.bar,
      this.noteEl,
      this.keys,
      h('div', 'va-card__actions', null, this.okBtn),
    );
    this.howView = h('div', 'va-card__view va-card__view--howto va-hidden');
    this.howView.appendChild(
      buildHowTo(() => {
        this.onClickSfx();
        this.setView('main');
      }, 'Indietro'),
    );

    this.card = h(
      'div',
      'va-card va-plaque va-plaque--rule',
      { role: 'dialog', 'aria-modal': 'false', 'data-kind': 'none' },
      this.mainView,
      this.howView,
    );
    this.el = h('div', 'va-modal va-hidden', { 'aria-hidden': 'true', 'data-interactive': '' }, this.card);
    this.el.inert = true;

    this.el.addEventListener('click', (e) => {
      if (e.target === this.el && this.kind === 'pause') {
        this.onClickSfx();
        this.resolveQuit(false);
      }
    });
  }

  get isOpen(): boolean {
    return this.kind !== 'none';
  }

  get isBlocking(): boolean {
    return this.kind === 'pause' || this.kind === 'notice';
  }

  private setKind(kind: SheetKind): void {
    this.kind = kind;
    this.card.dataset.kind = kind;
    if (kind === 'none') delete this.el.dataset.sheet;
    else this.el.dataset.sheet = kind;
  }

  private setView(view: 'main' | 'howto'): void {
    const how = view === 'howto';
    flag(this.mainView, 'va-hidden', how);
    flag(this.howView, 'va-hidden', !how);
    this.card.dataset.view = view;
    if (!isCalm()) {
      (how ? this.howView : this.mainView).animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], {
        duration: 220,
        easing: SPRING,
      });
    }
    requestAnimationFrame(() => {
      const target = how ? this.howView.querySelector<HTMLButtonElement>('[data-howto-close]') : this.helpBtn;
      if (this.kind === 'pause') target?.focus({ preventScroll: true });
    });
  }

  private focusables(): HTMLElement[] {
    return [...this.card.querySelectorAll<HTMLElement>('button, input')].filter(
      (n) => !(n as HTMLButtonElement).disabled && n.offsetParent !== null,
    );
  }

  private installGuard(onEsc?: () => void): void {
    this.removeGuard();
    this.keyGuard = (e: KeyboardEvent) => {
      if (this.kind !== 'pause' && this.kind !== 'notice') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (this.card.dataset.view === 'howto') this.setView('main');
        else onEsc?.();
        return;
      }
      if (e.key === 'Tab') {
        const list = this.focusables();
        if (list.length > 1) {
          const idx = list.indexOf(document.activeElement as HTMLElement);
          e.preventDefault();
          list[(idx + (e.shiftKey ? -1 : 1) + list.length) % list.length]!.focus({ preventScroll: true });
        }
        e.stopImmediatePropagation();
        return;
      }
      const inCard = this.card.contains(e.target as Node);
      if (inCard && (e.key === 'Enter' || e.key === ' ')) return;
      if (inCard && (e.target as HTMLElement).tagName === 'INPUT' && /^(Arrow|Home|End|Page)/.test(e.key)) {
        e.stopImmediatePropagation();
        return;
      }
      if (this.kind === 'pause' && (e.key === 'm' || e.key === 'M') && !e.repeat) {
        e.preventDefault();
        e.stopImmediatePropagation();
        this.audioBtn.click();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', this.keyGuard, true);
  }

  private removeGuard(): void {
    if (this.keyGuard) {
      window.removeEventListener('keydown', this.keyGuard, true);
      this.keyGuard = null;
    }
    if (this.modClick) {
      this.el.removeEventListener('click', this.modClick);
      this.modClick = null;
    }
    if (this.modKey) {
      window.removeEventListener('keydown', this.modKey, true);
      this.modKey = null;
    }
  }

  private resolveQuit(yes: boolean): void {
    const done = this.quitDone;
    if (!done) return;
    this.quitDone = null;
    this.closeAll(!yes);
    done(yes);
  }

  settleQuit(): void {
    this.resolveQuit(false);
  }

  closeAll(animated = false): void {
    this.scope.clear();
    this.removeGuard();
    this.modFinish = null;
    this.noticeDone = null;
    const wasOpen = !this.el.classList.contains('va-hidden');
    this.setKind('none');
    delete this.hudRoot.dataset.modal;
    if (animated && !isCalm() && wasOpen) {
      this.card.animate(
        [
          { opacity: 1, transform: 'translateY(0) scale(1)' },
          { opacity: 0, transform: 'translateY(14px) scale(0.97)' },
        ],
        { duration: 160, easing: 'cubic-bezier(0.5, 0, 0.75, 0.2)' },
      );
      void dismiss(this.el, 'fade', { duration: 170 });
    } else {
      void dismiss(this.el, 'fade', { immediate: true });
    }
  }

  private layout(opts: { seal: SVGSVGElement; title: string; body: string; note: boolean; bar: boolean; keys: boolean; ok: string | null }): void {
    this.seal.replaceChildren(opts.seal);
    setText(this.titleEl, opts.title);
    setText(this.bodyEl, opts.body);
    flag(this.bodyEl, 'va-hidden', !opts.body);
    flag(this.noteEl, 'va-hidden', !opts.note);
    flag(this.bar, 'va-hidden', !opts.bar);
    flag(this.keys, 'va-hidden', !opts.keys);
    flag(this.okBtn, 'va-hidden', opts.ok === null);
    if (opts.ok !== null) setText(this.okBtn, opts.ok);
    flag(this.mainView, 'va-hidden', false);
    flag(this.howView, 'va-hidden', true);
    this.card.dataset.view = 'main';
  }

  private rise(): void {
    present(this.el, 'fade', { duration: 200, force: true, scope: this.scope });
    if (!isCalm()) this.scope.trackAnim(this.card.animate(RISE, { duration: 380, easing: SPRING }));
  }

  /** The match rule: announced in the middle, then it flies into the masthead chip. */
  showModifier(def: ModifierDef, _seed: number, targetChip: HTMLElement): Promise<void> {
    this.settleQuit();
    this.scope.clear();
    this.removeGuard();
    this.setKind('modifier');
    delete this.hudRoot.dataset.modal;
    this.card.setAttribute('aria-modal', 'false');
    setVar(this.card, '--cc', def.color);
    this.layout({
      seal: modIcon(def.id),
      title: MOD_WORDS[def.id] ?? sentence(def.label),
      body: def.blurb,
      note: true,
      bar: true,
      keys: false,
      ok: null,
    });

    this.rise();
    const fill = this.bar.firstElementChild as HTMLElement;
    if (!isCalm()) {
      this.scope.trackAnim(fill.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], { duration: 2800, easing: 'linear' }));
    }

    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.removeGuard();
        this.modFinish = null;
        if (this.kind !== 'modifier') {
          resolve();
          return;
        }
        void flipTo(this.card, targetChip, { duration: 260, scope: this.scope }).then(() => {
          if (this.kind === 'modifier') this.closeAll(false);
          resolve();
        });
      };
      this.modFinish = finish;
      this.modClick = () => finish();
      this.modKey = (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopImmediatePropagation();
          finish();
        }
      };
      this.el.addEventListener('click', this.modClick);
      window.addEventListener('keydown', this.modKey, true);
      void this.scope.wait(2800).then(() => finish());
    });
  }

  /** Pause card. Resolves true when the player leaves («Abbandona»), false when they resume. */
  confirmQuit(isOnline: boolean): Promise<boolean> {
    this.settleQuit();
    if (this.kind === 'modifier') this.modFinish?.();
    this.scope.clear();
    this.setKind('pause');
    this.hudRoot.dataset.modal = '1';
    this.card.setAttribute('aria-modal', 'true');
    setVar(this.card, '--cc', '#A68B5B');
    this.layout({
      seal: icon('pause'),
      title: 'Partita in pausa',
      body: isOnline ? 'L’avversario ti aspetta nella stanza.' : 'Riprendi quando vuoi.',
      note: false,
      bar: false,
      keys: true,
      ok: null,
    });
    this.rise();
    requestAnimationFrame(() => {
      if (this.kind === 'pause') this.noBtn.focus({ preventScroll: true });
    });
    return new Promise((resolve) => {
      this.quitDone = resolve;
      this.installGuard(() => this.resolveQuit(false));
    });
  }

  notice(title: string, body: string, action: string, onAction: () => void): void {
    this.settleQuit();
    if (this.kind === 'modifier') this.modFinish?.();
    this.scope.clear();
    this.setKind('notice');
    this.hudRoot.dataset.modal = '1';
    this.card.setAttribute('aria-modal', 'true');
    setVar(this.card, '--cc', '#E83828');
    this.layout({ seal: icon('globe'), title: sentence(title), body, note: false, bar: false, keys: false, ok: action });
    this.noticeDone = onAction;
    this.rise();
    this.installGuard();
    requestAnimationFrame(() => {
      if (this.kind === 'notice') this.okBtn.focus({ preventScroll: true });
    });
  }
}
