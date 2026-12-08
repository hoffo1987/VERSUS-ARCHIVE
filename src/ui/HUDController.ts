import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import '@fontsource-variable/archivo/wdth.css';
import './hud/tokens.css';
import './hud/hud.css';
import './hud/css/phone.css';
import './hud/css/rotate.css';
import './hud/css/archivio.css';
import type { AudioManager } from '../engine/AudioManager';
import type { MusicManager } from '../engine/MusicManager';
import type { CameraRig } from '../engine/CameraRig';
import type { SceneManager } from '../engine/SceneManager';
import { PLAYER_COLORS, type PlayerId } from '../engine/layout';
import type { CharacterEntry } from '../data/roster';
import { MYTHIC_CINEMATICS } from '../vfx/mythicCinematics';
import type { GameState } from '../game/GameState';
import type { SlotPreview } from '../game/MatchDirector';
import type { SynergyLink } from '../game/synergy';
import type { MatchMode, MatchSummary, ModifierDef, RoundResult, SuddenDeathResult } from '../game/types';
import { OnlineLobby } from './OnlineLobby';
import { h } from './hud/dom';
import { ZoneSolver, type ZoneSnapshot } from './hud/zones';
import { LiveAnnouncer } from './hud/live';
import { HintStore } from './hud/hints';
import { Masthead } from './hud/Masthead';
import { Targa } from './hud/Targa';
import { Scheda } from './hud/Scheda';
import { TeamSheet } from './hud/TeamSheet';
import { Duel } from './hud/Duel';
import { VictoryBoard } from './hud/VictoryBoard';
import { Sheet } from './hud/Sheet';
import { AudioControl, FullscreenControl, GraphicsControl, NetLine, NowPlayingBadge, SystemCorner, Ticker, type GraphicsHost } from './hud/Chrome';
import { TitleMenu } from './hud/TitleMenu';
import { Gallery } from './hud/Gallery';
import { RotateHint } from './hud/RotateHint';
import { installInputModality } from './hud/input';
import { CAT_ICONS } from './hud/glyphs';
import { CAT_WORDS, catalogNo, sentence } from './hud/vocab';
import { stampOver } from './hud/stamps';
import { InspectOverlay } from './hud/Inspect';
import { autoFullscreen } from '../engine/fullscreen';
import { inputModality } from './hud/input';

export interface HudHandlers {
  start(mode: MatchMode): void;
  online(): void;
  gallery(): void;
  galleryClose(): void;
  galleryPlay(id: string): void;
  galleryInspect?(): void;
  reroll(): void;
  swapConfirm(): void;
  swapPass(): void;
  rematch(): void;
  title(): void;
  quit(): void;
  slotKey(i: number): void;
  /** Pointer entered (index) / left (null) a dossier column. */
  slotHover(i: number | null): void;
  pause?(): void;
}

const noop = () => {};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * HUD coordinator, «Placche d'Archivio»: physical ivory plaques for what matters, enamelled graphite keys for the
 * chrome, one type family (Archivo). Owns the persistent components under `.va-hud`, follows the 3D zones and keeps
 * the public contract used by `MatchDirector` and `Showdown`.
 */
export class HUDController {
  handlers: HudHandlers = {
    start: noop,
    online: noop,
    gallery: noop,
    galleryClose: noop,
    galleryPlay: noop,
    reroll: noop,
    swapConfirm: noop,
    swapPass: noop,
    rematch: noop,
    title: noop,
    quit: noop,
    slotKey: noop,
    slotHover: noop,
  };

  /** online lobby (inside `.va-title`, replacing `.va-title__menu`) */
  readonly lobby: OnlineLobby;
  /** online: the seat played on this screen (null offline: every human seat is local) */
  localSeat: PlayerId | null = null;

  private readonly audio: AudioManager;
  private readonly root: HTMLDivElement;
  private readonly zonesSolver: ZoneSolver;
  private readonly live: LiveAnnouncer;
  private readonly hints: HintStore;
  private readonly masthead: Masthead;
  private readonly targa: Targa;
  private readonly scheda: Scheda;
  private readonly teamSheet: TeamSheet;
  private readonly duel: Duel;
  private readonly victoryBoard: VictoryBoard;
  private readonly sheet: Sheet;
  private readonly netLine: NetLine;
  private readonly ticker: Ticker;
  private readonly sysCorner: SystemCorner;
  private readonly audioControl: AudioControl;
  private readonly graphics: GraphicsControl;
  private readonly fullscreen: FullscreenControl;
  private readonly nowPlayingBadge: NowPlayingBadge;
  private readonly titleMenu: TitleMenu;
  private readonly gallery: Gallery;
  private readonly rotateHint: RotateHint;
  /** frame shown while a slab is held up to the camera (see `MatchDirector.inspect`) */
  readonly inspectUi: InspectOverlay;

  private table: SceneManager | null = null;
  private gs: GameState | null = null;
  private lastChar: CharacterEntry | null = null;
  private lastPreviews: (SlotPreview | null)[] = [];
  private roundResults: (RoundResult | null)[] = [];
  private activeRound: number | null = null;
  private onlineRoom: string | null = null;
  private lastHoverBtn: HTMLButtonElement | null = null;
  private inspectTipShown = false;

  constructor(host: HTMLElement, audio: AudioManager, music?: MusicManager) {
    this.audio = audio;
    installInputModality();
    this.root = h('div', 'va-hud');
    host.appendChild(this.root);

    this.zonesSolver = new ZoneSolver(this.root);
    this.live = new LiveAnnouncer();
    this.hints = new HintStore();

    this.masthead = new Masthead(this.root, (p) => {
      this.click();
      this.toggleTeamSheet(p);
    });

    this.targa = new Targa(this.root);

    this.scheda = new Scheda({
      onSlotClick: (slot) => this.handlers.slotKey(slot),
      onSlotHover: (slot) => {
        this.table?.highlightCategory(slot);
        this.handlers.slotHover(slot);
      },
      onReroll: () => {
        this.click();
        this.handlers.reroll();
      },
      onSwapConfirm: () => {
        this.click();
        this.handlers.swapConfirm();
      },
      onSwapPass: () => this.handlers.swapPass(),
    });

    this.teamSheet = new TeamSheet(() => this.closeTeamSheet());

    this.duel = new Duel(this.root, this.audio, this.zonesSolver);

    this.victoryBoard = new VictoryBoard(
      () => {
        this.click();
        this.handlers.rematch();
      },
      () => {
        this.click();
        this.handlers.title();
      },
    );

    this.netLine = new NetLine();
    this.ticker = new Ticker();
    this.sysCorner = new SystemCorner(() => {
      this.click();
      this.handlers.pause?.();
    });
    this.graphics = new GraphicsControl(() => this.click());
    this.audioControl = new AudioControl(this.audio, this.graphics);
    this.fullscreen = new FullscreenControl(
      () => this.click(),
      () =>
        this.notice(
          'SCHERMO INTERO',
          'Su iPhone Safari tiene sempre le sue barre. Tocca Condividi, poi «Aggiungi alla schermata Home», e apri VERSUS dall\'icona: si gioca a tutto schermo, senza barre.',
          'Ho capito',
          noop,
        ),
    );
    this.sheet = new Sheet(this.root, () => this.click(), this.audioControl, this.audio, this.graphics, this.fullscreen);
    this.nowPlayingBadge = new NowPlayingBadge(this.audio, music);

    this.titleMenu = new TitleMenu(
      {
        onStart: (m) => this.handlers.start(m),
        onOnline: () => this.handlers.online(),
        onGallery: () => this.handlers.gallery(),
      },
      () => this.click(),
    );

    this.lobby = new OnlineLobby(this.titleMenu.el, () => this.click());

    this.gallery = new Gallery(
      () => this.handlers.galleryClose(),
      (id) => this.handlers.galleryPlay(id),
      () => this.click(),
      () => this.handlers.galleryInspect?.(),
      music ? (id) => music.prefetchCharacter(id) : undefined,
    );

    this.rotateHint = new RotateHint(this.root, { click: () => this.click() });

    // Append all top-level panels as flat siblings directly under `.va-hud`
    this.root.append(
      this.masthead.el,
      this.netLine.el,
      this.targa.bannerEl,
      this.targa.plateEl,
      this.targa.mythicEl,
      this.scheda.el,
      this.teamSheet.el,
      this.duel.elements[0],
      this.duel.elements[1],
      this.ticker.el,
      this.victoryBoard.el,
      this.titleMenu.el,
      this.titleMenu.howtoEl,
      this.gallery.el,
      this.sysCorner.el,
      this.fullscreen.corner,
      this.audioControl.el,
      this.nowPlayingBadge.el,
      this.sheet.el,
      this.live.el,
    );
    this.inspectUi = new InspectOverlay(this.root);

    // handhelds: every key pressed (start, rematch, resume…) is a gesture the browser accepts for full screen, so a
    // player who left it by a system gesture gets it back on the next key, unless they switched it off themselves
    this.root.addEventListener(
      'click',
      (e) => {
        const b = (e.target as HTMLElement | null)?.closest('button');
        if (b && !b.hasAttribute('data-fs')) autoFullscreen();
      },
      true,
    );

    this.root.addEventListener('mouseover', (e) => {
      const b = (e.target as HTMLElement | null)?.closest('button') as HTMLButtonElement | null;
      if (b && !b.disabled && b !== this.lastHoverBtn) this.audio.play('ui_hover', { volume: 0.35 });
      this.lastHoverBtn = b;
    });

    // Squadra S hotkey & Esc/outside-click close in capture phase so Escape closes TeamSheet before opening Pause
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.gs || this.gs.phase === 'TITLE') return;
        if (this.sheet.isBlocking || this.root.dataset.cinema === '1' || this.root.dataset.inspect === '1') return;
        if (e.target instanceof HTMLInputElement && e.target.type !== 'range') return;

        if (e.key === 'Escape' && this.teamSheet.isOpen) {
          e.preventDefault();
          e.stopPropagation();
          this.closeTeamSheet();
          return;
        }
        if ((e.key === 's' || e.key === 'S') && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault();
          e.stopPropagation();
          this.click();
          this.toggleTeamSheet();
        }
      },
      true,
    );

    window.addEventListener('pointerdown', (e) => {
      if (!this.teamSheet.isOpen) return;
      const t = e.target as HTMLElement | null;
      if (!t) return;
      if (this.teamSheet.el.contains(t) || t.closest('[data-team-toggle]')) return;
      this.closeTeamSheet();
    });
  }

  /** A rubber stamp on the acting player's half of the table (rare events only: a discard, a swap). */
  private stamp(word: string, sub: string, p: PlayerId): void {
    this.audio.play('card_place', { volume: 0.32, rate: 1.55 });
    void stampOver(this.root, { text: word.toUpperCase(), sub, color: PLAYER_COLORS[p], at: p === 0 ? 'left' : 'right', tilt: p === 0 ? -7 : 6 });
  }

  private click(): void {
    this.audio.play('ui_click', { volume: 0.75 });
  }

  private isLocal(p: PlayerId, gs: GameState): boolean {
    return !gs.player(p).isCpu && (this.localSeat === null || this.localSeat === p);
  }

  private closeTeamSheet(): void {
    const wasOpen = this.teamSheet.isOpen;
    this.teamSheet.hide();
    this.masthead.setTeamOpen(false);
    this.scheda.setSuppressed(false);
    if (wasOpen) this.audio.play('ui_panel_close', { volume: 0.7 });
  }

  private toggleTeamSheet(focus?: PlayerId): void {
    if (!this.gs || this.gs.phase === 'VICTORY') return;
    const opened = this.teamSheet.toggle(this.gs, focus);
    this.masthead.setTeamOpen(opened);
    this.scheda.setSuppressed(opened);
    this.audio.play(opened ? 'ui_panel_open' : 'ui_panel_close', { volume: 0.75 });
  }

  /** Attach engine rig & table hooks so ZoneSolver and diegetic table lights follow HUD state. */
  attach(deps: { rig: CameraRig; table: SceneManager; graphics?: GraphicsHost }): void {
    this.table = deps.table;
    this.zonesSolver.attach(deps.rig);
    if (deps.graphics) this.graphics.attach(deps.graphics);
  }

  zones(): ZoneSnapshot {
    return this.zonesSolver.inspect();
  }

  /* ──────────────────────────────────────────────────────────────
     Title & Gallery
     ────────────────────────────────────────────────────────────── */
  showTitle(_lastMode: MatchMode): void {
    this.hideMatch();
    this.lobby.close();
    this.titleMenu.show();
    this.fullscreen.showCorner(true);
    this.rotateHint.onTitle(this.titleMenu.el, this.titleMenu.menuEl);
  }

  hideTitle(): void {
    this.fullscreen.showCorner(false);
    this.rotateHint.off();
    this.titleMenu.hide();
  }

  openGallery(): void {
    this.hideMatch();
    this.root.dataset.gallery = '1';
    this.gallery.open();
  }

  closeGallery(): void {
    delete this.root.dataset.gallery;
    this.gallery.close();
    this.targa.showMythic(null);
  }

  galleryPlaying(c: CharacterEntry): void {
    this.gallery.showPlaying(c);
  }

  /** A slab is held up to the camera: every other panel steps aside. */
  inspectOpen(c: Pick<CharacterEntry, 'name' | 'series' | 'rarity' | 'short'> & { serial?: number }): void {
    this.inspectUi.open(c);
  }

  /** One-off tip while the HUD still coaches (first two matches): how to pick a slab up to look at it. */
  inspectTip(): void {
    if (this.inspectTipShown || !this.hints.showTips) return;
    this.inspectTipShown = true;
    this.ticker.push(
      inputModality() === 'touch'
        ? 'ISPEZIONE · <b>tieni premuto</b> su una lastra per guardarla da vicino'
        : 'ISPEZIONE · tasto destro o <b>I</b> su una lastra per guardarla da vicino',
      '#D4B77C',
    );
  }

  inspectClose(): void {
    this.inspectUi.close();
  }

  galleryShift(): number {
    return this.gallery.shift();
  }

  /* ──────────────────────────────────────────────────────────────
     Match lifecycle
     ────────────────────────────────────────────────────────────── */
  hideMatch(): void {
    this.gs = null;
    this.lastChar = null;
    this.lastPreviews = [];
    this.roundResults = [];
    this.activeRound = null;
    delete this.root.dataset.gallery;
    delete this.root.dataset.modal;
    this.table?.highlightCategory(null);
    this.sheet.closeAll(false);
    this.targa.clear();
    this.scheda.hide(false);
    this.closeTeamSheet();
    this.masthead.showVisible(false, true);
    this.duel.clear(false);
    this.victoryBoard.hide(true);
    this.ticker.clear();
    this.sysCorner.showVisible(false, true);
    this.fullscreen.showCorner(false);
    for (const st of this.root.querySelectorAll('.va-stamp')) st.remove();
  }

  matchStart(gs: GameState): void {
    this.hideMatch();
    this.gs = gs;
    this.hints.markMatchStarted();
    this.masthead.showVisible(true);
    this.sysCorner.setMode('menu');
    this.sysCorner.showVisible(true);
    this.rotateHint.onMatchStart();
    this.update(gs);
  }

  update(gs: GameState): void {
    this.gs = gs;
    this.masthead.update(gs, this.localSeat, this.roundResults, this.activeRound);
    this.table?.setSideLabels([gs.player(0).name, gs.player(1).name], this.localSeat);
    if (this.teamSheet.isOpen) this.teamSheet.render(gs);
  }

  /* ──────────────────────────────────────────────────────────────
     Modifier & Draft
     ────────────────────────────────────────────────────────────── */
  showModifier(def: ModifierDef, seed: number): Promise<void> {
    return this.sheet.showModifier(def, seed, this.masthead.modEl());
  }

  confirmQuit(): Promise<boolean> {
    return this.sheet.confirmQuit(this.onlineRoom !== null);
  }

  revealStart(c: CharacterEntry, p: PlayerId, gs: GameState): void {
    this.gs = gs;
    this.lastChar = c;
    this.lastPreviews = [];
    this.closeTeamSheet();
    this.rotateHint.off();
    this.sysCorner.setMode('skip');
    const cine = c.rarity === 'mythic' && c.vfx.mythicCinematicId ? MYTHIC_CINEMATICS[c.vfx.mythicCinematicId] : null;
    this.scheda.showReveal(c, p, cine?.title ?? null);
    this.live.polite(`Estrazione ${gs.drawIndex + 1} di 14: ${c.name}, ${c.series}`);
  }

  mythicTitle(card: { title: string; subtitle: string; pending?: boolean } | null): void {
    this.targa.showMythic(card);
  }

  turn(p: PlayerId, gs: GameState): void {
    this.update(gs);
    const isMe = this.localSeat === p;
    void this.targa.showTurnBanner(p, gs.drawIndex, gs.player(p).name, isMe, this.masthead.seatEl(p));
    this.live.polite(isMe ? 'Tocca a te' : `Turno di ${gs.player(p).name}`);
  }

  dossier(
    c: CharacterEntry,
    p: PlayerId,
    previews: (SlotPreview | null)[] | null,
    gs: GameState,
    revealing = false,
  ): void {
    this.gs = gs;
    this.lastChar = c;
    this.lastPreviews = previews ?? [];
    if (revealing) {
      this.revealStart(c, p, gs);
      return;
    }
    this.sysCorner.setMode('menu');
    const mode = this.isLocal(p, gs) ? 'place' : 'watch';
    this.scheda.showDraft(c, p, this.lastPreviews, gs, mode, this.hints.showTips);
  }

  placePrompt(p: PlayerId, gs: GameState): void {
    this.gs = gs;
    this.sysCorner.setMode('menu');
    if (this.lastChar) {
      this.scheda.showDraft(this.lastChar, p, this.lastPreviews, gs, 'place', this.hints.showTips);
    }
  }

  cpuThinking(p: PlayerId, gs: GameState): void {
    this.gs = gs;
    this.sysCorner.setMode('menu');
    if (this.lastChar) {
      this.scheda.showDraft(this.lastChar, p, this.lastPreviews, gs, 'watch', false);
    }
  }

  remoteThinking(p: PlayerId, gs: GameState): void {
    this.gs = gs;
    this.sysCorner.setMode('menu');
    if (this.lastChar) {
      this.scheda.showDraft(this.lastChar, p, this.lastPreviews, gs, 'watch', false);
    }
  }

  sending(p: PlayerId, _action?: unknown): void {
    this.sysCorner.setMode('menu');
    if (this.lastChar && this.gs && this.gs.phase !== 'FINAL_SWAP') {
      this.scheda.showDraft(this.lastChar, p, this.lastPreviews, this.gs, 'sending', false);
    }
  }

  previewSlot(i: number | null): void {
    this.scheda.setHoverCol(i);
    this.table?.highlightCategory(i);
  }

  rerolled(p: PlayerId, c: CharacterEntry): void {
    this.scheda.hide(true);
    this.table?.highlightCategory(null);
    this.ticker.push(`Cambio · <b>${esc(c.name)}</b> scartato`, PLAYER_COLORS[p]);
    this.stamp('Scartato', `Nº ${catalogNo(c.id)} · ${c.short ?? c.name}`, p);
  }

  placed(_p: PlayerId, _slot: number, _c: CharacterEntry, gs: GameState): void {
    this.scheda.hide(true);
    this.table?.highlightCategory(null);
    this.update(gs);
  }

  synergyFormed(_p: PlayerId, links: SynergyLink[]): void {
    links.slice(0, 3).forEach((l, i) =>
      gsap.delayedCall(0.14 * i, () => {
        this.ticker.push(`Sinergia <b>${esc(sentence(l.label))}</b> +${l.bonus}`, l.color);
        this.live.polite(`Sinergia ${l.label} più ${l.bonus}`);
      }),
    );
  }

  /* ──────────────────────────────────────────────────────────────
     Final Swap
     ────────────────────────────────────────────────────────────── */
  async swapIntro(): Promise<void> {
    this.scheda.hide(true);
    this.closeTeamSheet();
    await this.targa.showSlate({
      title: 'Scambio finale',
      body: 'Scambia due personaggi della tua squadra, oppure salta',
      icon: 'swap',
      accent: '#C9A86A',
      level: 'l1',
      holdMs: 1200,
    });
    this.targa.hideSlate();
  }

  swapPrompt(p: PlayerId, gs: GameState, who: 'human' | 'cpu' | 'remote'): void {
    this.update(gs);
    this.sysCorner.setMode('menu');
    this.scheda.showSwap(p, [], gs, who);
  }

  swapPicks(p: PlayerId, picks: number[], gs: GameState): void {
    this.gs = gs;
    this.scheda.updateSwapPicks(p, picks, gs);
  }

  swapped(p: PlayerId, a: number, b: number, gs: GameState): void {
    this.gs = gs;
    this.ticker.push(`Scambio · <b>${CAT_WORDS[a]} ⇄ ${CAT_WORDS[b]}</b>`, PLAYER_COLORS[p]);
    this.stamp('Scambiato', `${CAT_WORDS[a]} ⇄ ${CAT_WORDS[b]}`, p);
    void this.scheda.animateSwapCols(p, a, b, gs).then(() => {
      this.scheda.hide(true);
    });
  }

  swapPassed(_p: PlayerId, gs: GameState): void {
    this.scheda.hide(true);
    this.update(gs);
  }

  /* ──────────────────────────────────────────────────────────────
     Showdown & Victory
     ────────────────────────────────────────────────────────────── */
  showdownStart(gs: GameState): void {
    this.scheda.hide(true);
    this.closeTeamSheet();
    this.roundResults = [];
    this.activeRound = null;
    this.update(gs);
  }

  async showdownIntro(): Promise<void> {
    await this.targa.showSlate({
      title: 'Resa dei conti',
      body: 'Sette round, una categoria alla volta',
      icon: 'trophy',
      accent: '#C9A86A',
      level: 'l1',
      holdMs: 1250,
    });
    this.targa.hideSlate();
  }

  async roundPlate(index: number, _code: string, label: string): Promise<void> {
    this.activeRound = index;
    if (this.gs) this.masthead.update(this.gs, this.localSeat, this.roundResults, this.activeRound);
    this.table?.highlightCategory(index);
    this.audio.play('round_plate', { volume: 0.85 });
    await this.targa.showSlate({
      title: CAT_WORDS[index] ?? sentence(label),
      body: `Round ${index + 1} di 7`,
      icon: CAT_ICONS[index],
      accent: '#C9A86A',
      level: 'l2',
      holdMs: 450,
      num: String(index + 1).padStart(2, '0'),
    });
  }

  setDuelAnchors(a: THREE.Vector3, b: THREE.Vector3): void {
    this.duel.setAnchors(a, b);
  }

  duelCount(r: RoundResult, onPart: (side: PlayerId, part: 'synergy' | 'captain' | 'modifier') => void): Promise<void> {
    return this.duel.duelCount(r, onPart);
  }

  duelOutcome(r: RoundResult): void {
    this.roundResults[r.index] = r;
    if (this.gs) this.masthead.update(this.gs, this.localSeat, this.roundResults, this.activeRound);
    this.duel.duelOutcome(r);
    const word = CAT_WORDS[r.index] ?? `Round ${r.index + 1}`;
    if (r.winner === null) this.live.assertive(`${word}: pari`);
    else this.live.assertive(`${word}: vince ${r.characters[r.winner].name}`);
  }

  clearDuel(): void {
    this.duel.clear(true);
    this.targa.hideSlate();
    this.table?.highlightCategory(null);
    this.activeRound = null;
    if (this.gs) this.masthead.update(this.gs, this.localSeat, this.roundResults, null);
  }

  async suddenDeathIntro(): Promise<void> {
    await this.targa.showSlate({
      title: 'Spareggio',
      body: 'Decidono i capitani',
      icon: 'crown',
      accent: '#E6B84C',
      level: 'l1',
      holdMs: 1180,
    });
  }

  suddenDeathCount(r: SuddenDeathResult): Promise<void> {
    return this.duel.suddenDeathCount(r);
  }

  suddenDeathOutcome(r: SuddenDeathResult): void {
    this.duel.suddenDeathOutcome(r);
    this.live.assertive(`Spareggio: decide ${r.characters[r.winner].name}`);
  }

  victory(s: MatchSummary, gs: GameState): void {
    this.gs = gs;
    this.duel.clear();
    this.targa.clear();
    this.scheda.hide();
    this.closeTeamSheet();
    this.table?.highlightCategory(null);
    this.update(gs);
    this.victoryBoard.present(s, gs);
    this.live.assertive(`Vince ${gs.player(s.winner).name}, ${s.scores[0]} a ${s.scores[1]}`);
  }

  rematchState(st: { mine: boolean; theirs: boolean; left: boolean; name: string }): void {
    this.victoryBoard.rematchState(st);
  }

  /* ──────────────────────────────────────────────────────────────
     Online status & system alerts
     ────────────────────────────────────────────────────────────── */
  setOnline(room: string | null): void {
    this.onlineRoom = room;
    if (!room) {
      this.localSeat = null;
      this.netLine.hide();
    }
  }

  netStatus(text: string, tone: 'ok' | 'warn' | 'bad', side?: 'me' | 'opp'): void {
    this.netLine.setStatus(text, tone, side ?? 'me');
  }

  notice(title: string, body: string, action: string, onAction: () => void): void {
    this.sheet.notice(title, body, action, onAction);
  }

  toast(html: string, color: string): void {
    this.ticker.push(html, color);
  }

  frame(camera: THREE.PerspectiveCamera): void {
    this.duel.frame(camera);
  }
}
