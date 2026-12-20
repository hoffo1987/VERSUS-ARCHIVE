import type { AudioManager } from '../../engine/AudioManager';
import { fullscreenMode } from '../../engine/fullscreen';
import {
  contrastQuery, defaults, FRAME_LIMITS, motionQuery, preferences, PROFILES, savePreferences, SHADOW_LEVELS,
  type GraphicsSettings, type PreferenceChange,
} from '../../engine/preferences';
import type { FullscreenControl } from './Chrome';
import { flag, h, setText } from './dom';
import { icon } from './glyphs';
import { choices, level, mixerRow, switchButton } from './SettingsControls';

export interface GraphicsHost {
  readonly backend: string;
  readonly supportsBlur: boolean;
  readonly frames: number;
  readonly resolution: string;
  apply(next: GraphicsSettings): Promise<void>;
}

const TABS = [
  ['graphics', 'Grafica', 'display'],
  ['audio', 'Audio', 'soundOn'],
  ['access', 'Accessibilità', 'eye'],
] as const;
type Tab = typeof TABS[number][0];
const PROFILE_NAMES = { auto: 'Auto', low: 'Bassa', medium: 'Media', high: 'Alta', ultra: 'Ultra' };
const DETAILS = {
  auto: 'Adatta la risoluzione e gli effetti alla fluidità del gioco.',
  low: 'Riduce risoluzione, nebbia e particelle per alleggerire la scena.',
  medium: 'Mantiene l’atmosfera del tavolo con meno pixel e particelle.',
  high: 'Privilegia la nitidezza del tavolo e il dettaglio degli effetti.',
  ultra: 'Ombre più definite, riflessi e occlusione ambientale. Richiede una GPU potente.',
};

/** One modal shared by the title, archive and pause menu. The native dialog makes the table inert. */
export class Settings {
  readonly corner: HTMLDivElement;
  readonly dialog: HTMLDialogElement;
  private readonly tabs = new Map<Tab, HTMLButtonElement>();
  private readonly pages = new Map<Tab, HTMLElement>();
  private readonly sync: (() => void)[] = [];
  private readonly body = h('div', 'va-settings__body');
  private readonly stats = h('span', 'va-settings__stats va-num');
  private readonly status = h('span', 'va-settings__status', { role: 'status' });
  private readonly reset = h('button', 'va-settings__reset', { type: 'button', 'data-reset': '' }, icon('reroll'), 'Ripristina');
  private readonly blur = switchButton('Sfocatura di movimento');
  private host?: GraphicsHost;
  private active: Tab = 'graphics';
  private timer?: number;
  private afterClose?: () => void;
  private busy = false;
  private armed = false;
  private saved = true;

  constructor(private readonly audio: AudioManager, fullscreen?: FullscreenControl, requestOpen?: () => void) {
    const trigger = h('button', 'va-key va-key--enamel va-key--icon va-settings-key', {
      type: 'button', title: 'Impostazioni', 'aria-label': 'Impostazioni', 'aria-haspopup': 'dialog',
      'aria-controls': 'va-settings', 'data-settings': '',
    }, icon('settings'), h('span', '', { text: 'Impostazioni' }), icon('soundOff', 'va-ico va-settings-key__muted'));
    this.corner = h('div', 'va-audio', { 'data-interactive': '' }, trigger);
    audio.onChange((s) => {
      const silent = s.muted || (s.sfxMuted && s.musicMuted);
      flag(this.corner, 'is-muted', silent);
      trigger.title = silent ? 'Impostazioni · Audio disattivato' : 'Impostazioni';
      if (this.armed) this.armReset(false);
    });
    trigger.addEventListener('click', requestOpen ?? (() => this.open()));
    trigger.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') event.stopPropagation();
    });

    const close = h('button', 'va-settings__close', { type: 'button', 'aria-label': 'Chiudi impostazioni' }, icon('close'));
    const done = h('button', 'va-key va-key--brass', { type: 'button', 'data-done': '' }, 'Fatto', h('kbd', '', { text: 'Esc' }));
    close.addEventListener('click', () => this.close());
    done.addEventListener('click', () => this.close());
    this.reset.addEventListener('click', () => this.restore());
    const nav = h('div', 'va-settings__tabs', { role: 'tablist', 'aria-label': 'Impostazioni' });
    for (const [id, label, glyph] of TABS) {
      const tab = h('button', '', { type: 'button', id: 'tab-' + id, role: 'tab', 'data-tab': id, 'aria-controls': 'settings-' + id },
        icon(glyph), label);
      const page = h('section', 'va-settings__page', { id: 'settings-' + id, role: 'tabpanel', 'aria-labelledby': tab.id });
      tab.addEventListener('click', () => this.select(id));
      this.tabs.set(id, tab);
      this.pages.set(id, page);
      nav.append(tab);
      this.body.append(page);
    }
    this.graphicsPage(this.pages.get('graphics')!, fullscreen);
    this.audioPage(this.pages.get('audio')!);
    this.accessPage(this.pages.get('access')!);
    this.dialog = h('dialog', 'va-settings', { id: 'va-settings', 'data-interactive': '', 'aria-labelledby': 'va-settings-title' },
      h('div', 'va-settings__card',
        null,
        h('header', 'va-settings__head', null,
          h('h2', '', { id: 'va-settings-title', text: 'Impostazioni' }), close),
        nav, this.body,
        h('footer', 'va-settings__foot', null, this.reset, this.status, done)));
    this.dialog.addEventListener('click', (e) => { if (e.target === this.dialog) this.close(); });
    this.dialog.addEventListener('cancel', (e) => { e.preventDefault(); this.close(); });
    // Before the pause guard and all game shortcuts, including skip, reroll and number keys.
    window.addEventListener('keydown', (e) => {
      if (!this.dialog.open) return;
      e.stopImmediatePropagation();
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // Some browsers would focus the address bar at either end of the dialog.
      if (e.key === 'Tab' && (e.shiftKey ? e.target === close : e.target === done)) {
        e.preventDefault();
        (e.shiftKey ? done : close).focus();
      } else this.onKey(e);
    }, true);
    for (const query of [motionQuery, contrastQuery]) query?.addEventListener('change', () => this.refresh());
    this.select('graphics');
  }

  attach(host: GraphicsHost): void {
    this.host = host;
    this.refresh();
  }

  private graphicsPage(page: HTMLElement, fullscreen?: FullscreenControl): void {
    const profile = choices('quality', 'Qualità grafica', PROFILES, (key) => PROFILE_NAMES[key],
      (value) => void this.change({ graphics: { profile: value } }));
    const note = h('p', 'va-settings__note', { 'aria-live': 'polite' });
    const limit = choices('fps', 'Limite FPS', FRAME_LIMITS, (fps) => fps ? String(fps) : 'Max',
      (fps) => void this.change({ graphics: { fps } }));
    const shadows = choices('shadows', 'Qualità ombre', SHADOW_LEVELS, (key) => PROFILE_NAMES[key],
      (value) => void this.change({ graphics: { shadows: value } }));
    this.sync.push(() => {
      profile.set(preferences.graphics.profile);
      setText(note, DETAILS[preferences.graphics.profile]);
      limit.set(preferences.graphics.fps);
      shadows.set(preferences.graphics.shadows);
      this.blur.hidden = !this.host?.supportsBlur;
      this.blur.setAttribute('aria-checked', String(preferences.graphics.motionBlur));
    });
    this.blur.addEventListener('click', () => void this.change({ graphics: { motionBlur: !preferences.graphics.motionBlur } }));
    const switches = h('div', 'va-settings__display', null, this.blur);
    page.append(
      h('div', 'va-settings__title', null, h('h3', '', { text: 'Qualità grafica' }), this.stats),
      profile.el, note,
      this.range('Scala di rendering', 'scale', 60),
      this.range('Densità particelle', 'particles', 25),
      h('div', 'va-option va-option--limit', null, 'Qualità ombre', shadows.el),
      h('div', 'va-option va-option--limit', null, 'Limite FPS', limit.el),
      switches,
    );
    if (fullscreen && fullscreenMode() === 'api') {
      const screen = switchButton('Schermo intero');
      fullscreen.bind(screen);
      switches.append(screen);
    } else if (fullscreenMode() === 'homescreen') {
      page.append(h('p', 'va-settings__note', { text: 'Per giocare a schermo intero, usa «Condividi» e poi «Aggiungi alla schermata Home» in Safari.' }));
    }
  }

  private audioPage(page: HTMLElement): void {
    const test = h('button', 'va-key va-key--enamel', { type: 'button' }, icon('play'), 'Prova audio');
    test.addEventListener('click', () => this.audio.play('ui_select_pick', { pitchJitter: 0 }));
    this.audio.onChange((s) => { test.disabled = s.muted || s.sfxMuted; });
    page.append(
      h('div', 'va-settings__title', null, h('h3', '', { text: 'Volume' }), test),
      mixerRow(this.audio, 'master'), mixerRow(this.audio, 'effects'), mixerRow(this.audio, 'music'),
      h('p', 'va-settings__note', { text: 'Premi l’icona di un canale per silenziarlo senza perdere il livello scelto.' }),
      this.toggle('Titolo del brano', 'nowPlaying', 'Mostra titolo e artista quando parte un tema.'),
    );
  }

  private accessPage(page: HTMLElement): void {
    page.append(
      h('div', 'va-settings__title', null, h('h3', '', { text: 'Movimento e leggibilità' })),
      this.toggle('Riduci movimento', 'reducedMotion', 'Limita le animazioni dei menu e i movimenti della camera.'),
      this.range('Scosse della camera', 'shake', 0),
      this.range('Lampi a schermo intero', 'flashes', 0),
      this.toggle('Contrasto elevato', 'contrast', 'Rende più visibili testi secondari e bordi dell’interfaccia.'),
    );
  }

  private range(label: string, key: 'scale' | 'particles' | 'shake' | 'flashes', min: number): HTMLElement {
    const slider = level(label, min, 5, (n) => {
      void this.change(key === 'shake' ? { shake: n } : { graphics: { [key]: n } });
    }, key === 'scale');
    slider.input.name = key;
    this.sync.push(() => slider.set(key === 'shake' ? preferences.shake : preferences.graphics[key]));
    return h('label', 'va-option', null, label, slider.el);
  }

  private toggle(label: string, key: 'reducedMotion' | 'contrast' | 'nowPlaying', note: string): HTMLElement {
    const button = switchButton(label, note);
    const query = key === 'reducedMotion' ? motionQuery : key === 'contrast' ? contrastQuery : null;
    this.sync.push(() => {
      button.disabled = !!query?.matches;
      button.setAttribute('aria-checked', String(button.disabled || preferences[key]));
      setText(button.querySelector('small')!, button.disabled ? 'Attivo nelle preferenze del dispositivo.' : note);
    });
    button.addEventListener('click', () => void this.change({ [key]: !preferences[key] }));
    return button;
  }

  private refresh(): void {
    for (const sync of this.sync) sync();
  }

  private async change(change: PreferenceChange): Promise<void> {
    if (this.busy) return;
    this.armReset(false);
    const profile = change.graphics?.profile;
    const switching = profile && profile !== preferences.graphics.profile && (profile === 'ultra' || preferences.graphics.profile === 'ultra');
    if (switching) {
      this.busy = this.body.inert = this.reset.disabled = true;
      this.body.setAttribute('aria-busy', 'true');
      setText(this.status, 'Preparazione grafica…');
    }
    try {
      if (this.host && change.graphics) await this.host.apply({ ...preferences.graphics, ...change.graphics });
      this.saved = savePreferences(change);
      setText(this.status, this.saved ? 'Modifiche salvate' : 'Solo per questa sessione');
    } catch (error) {
      console.warn('Impostazioni grafiche', error);
      setText(this.status, 'Grafica non applicata');
    } finally {
      this.busy = this.body.inert = this.reset.disabled = false;
      this.body.removeAttribute('aria-busy');
      this.refresh();
      if (switching && this.dialog.open && !this.dialog.contains(document.activeElement)) this.tabs.get(this.active)?.focus();
    }
  }

  private armReset(armed: boolean): void {
    this.armed = armed;
    this.reset.lastChild!.textContent = armed ? 'Conferma' : 'Ripristina';
    if (!this.busy) setText(this.status, armed ? 'Ripristinare la sezione?' : this.saved ? 'Salvataggio automatico' : 'Solo per questa sessione');
  }

  private restore(): void {
    if (!this.armed) return this.armReset(true);
    const g = defaults.graphics;
    if (this.active === 'audio') {
      this.audio.resetSettings();
      void this.change({ nowPlaying: defaults.nowPlaying });
    } else if (this.active === 'access') {
      void this.change({ shake: defaults.shake, contrast: defaults.contrast, reducedMotion: defaults.reducedMotion, graphics: { flashes: g.flashes } });
    } else {
      void this.change({ graphics: { ...g, flashes: preferences.graphics.flashes } });
    }
  }

  private select(id: Tab): void {
    this.active = id;
    for (const [key, tab] of this.tabs) {
      tab.setAttribute('aria-selected', String(key === id));
      tab.tabIndex = key === id ? 0 : -1;
      const page = this.pages.get(key)!;
      page.inert = key !== id;
      if (key === id) page.scrollTop = 0;
    }
    this.armReset(false);
  }

  open(afterClose?: () => void): void {
    if (this.dialog.open) return;
    this.afterClose = afterClose;
    this.audio.play('ui_panel_open', { volume: 0.7 });
    this.refresh();
    this.select(this.active);
    this.dialog.showModal();
    this.tabs.get(this.active)?.focus({ preventScroll: true });
    const host = this.host;
    if (!host) return;
    let frames = host.frames;
    let start = performance.now();
    const update = (fps?: number) => setText(this.stats,
      [host.backend, host.resolution, fps === undefined ? '' : fps + ' FPS'].filter(Boolean).join(' · '));
    update();
    this.timer = window.setInterval(() => {
      const now = performance.now();
      update(Math.round((host.frames - frames) * 1000 / (now - start)));
      frames = host.frames;
      start = now;
    }, 750);
  }

  close(): void {
    if (!this.dialog.open) return;
    window.clearInterval(this.timer);
    this.dialog.close();
    this.audio.play('ui_panel_close', { volume: 0.65 });
    this.afterClose?.();
    this.afterClose = undefined;
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat && (e.key === 'Enter' || e.key === 'Escape')) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      if (this.armed) this.armReset(false);
      else this.close();
    } else if (e.key.toLowerCase() === 'm') {
      if (!e.repeat) this.audio.toggleMute();
    } else if (e.target === this.tabs.get(this.active) && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      const index = TABS.findIndex(([id]) => id === this.active);
      const i = e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : (index + (e.key === 'ArrowLeft' ? -1 : 1) + TABS.length) % TABS.length;
      this.select(TABS[i][0]);
      this.tabs.get(this.active)?.focus();
    }
  }
}
