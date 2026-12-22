import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import '@fontsource-variable/archivo/wdth.css';
import './hud/tokens.css';
import './hud/hud.css';
import './hud/css/spatial.css';
import './hud/css/instruments.css';
import './hud/css/phone.css';
import './hud/css/rotate.css';
import './hud/css/archivio.css';
import './hud/css/gallery.css';
import './hud/css/settings.css';
import type { AudioManager, Voice } from '../engine/AudioManager';
import type { OnlineSession } from '../net/OnlineSession';
import type { SfxKey } from '../config/sfxManifest';
import type { MusicManager } from '../engine/MusicManager';
import type { CameraRig } from '../engine/CameraRig';
import type { SceneManager } from '../engine/SceneManager';
import { PLAYER_COLORS, slotCenter, type PlayerId } from '../engine/layout';
import { LightType } from '../engine/LightType';
import { formFactor } from '../engine/formFactor';
import { Instruments, type Exhibit } from './instruments/Instruments';
import type { BoardCell, BoardSeat, BoardTitle, BoardState } from './instruments/Backboard';
import { GOLD, SEAT_LIGHT } from './instruments/kit';
import type { CharacterEntry } from '../data/roster';
import { cinematicOf } from '../vfx/mythicCinematics';
import type { MythicCard } from '../vfx/EntranceDirector';
import type { GameState } from '../game/GameState';
import type { SlotPreview } from '../game/MatchDirector';
import type { SynergyLink } from '../game/synergy';
import type { MatchMode, MatchSummary, ModifierDef, RoundCaption, RoundResult, SuddenDeathResult } from '../game/types';
import { OnlineLobby } from './OnlineLobby';
import { h } from './hud/dom';
import { ZoneSolver, type ZoneSnapshot } from './hud/zones';
import { LiveAnnouncer } from './hud/live';
import { HintStore } from './hud/hints';
import { Masthead, type Standing } from './hud/Masthead';
import { Targa } from './hud/Targa';
import { Scheda } from './hud/Scheda';
import { TeamSheet } from './hud/TeamSheet';
import { Duel } from './hud/Duel';
import { VictoryBoard, type TableRecord } from './hud/VictoryBoard';
import { Sheet } from './hud/Sheet';
import { FullscreenControl, NetLine, NowPlayingBadge, SystemCorner, Ticker } from './hud/Chrome';
import { Settings, type GraphicsHost } from './hud/Settings';
import type { Desk } from './hud/Desk';
import { previewLine } from '../game/CpuOpponent';
import { TitleMenu, type TitleCue } from './hud/TitleMenu';
import { Tether } from './spatial/Tether';
import { isCalm } from './hud/motion';
import { Gallery } from './hud/Gallery';
import { RotateHint } from './hud/RotateHint';
import { installInputModality } from './hud/input';
import { CAT_ICONS, icon } from './hud/glyphs';
import { CAT_WORDS, MOD_WORDS, catalogNo, sentence } from './hud/vocab';
import { clearStamps, stampOver } from './hud/stamps';
import { InspectOverlay } from './hud/Inspect';
import { autoFullscreen } from '../engine/fullscreen';
import { inputModality } from './hud/input';

const TITLE_SOUNDS = {
  duel: 'ui_title_duel',
  cpu: 'ui_title_cpu',
  online: 'ui_title_online',
  archive: 'ui_title_archive',
  manual: 'ui_title_manual',
} as const satisfies Record<string, SfxKey>;

export interface HudHandlers {
  start(mode: MatchMode): void;
  formats?(): void;
  vault?(): void;
  online(): void;
  gallery(): void;
  galleryClose(): void;
  galleryPlay(id: string, dir?: -1 | 1): void;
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
  pause?(settings?: boolean): void;
  register?(): void;
}

const noop = () => {};

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * HUD coordinator, «Placche d'Archivio»: physical ivory plaques for what matters, enamelled graphite keys for the
 * chrome, one type family (Archivo). Owns the persistent components under `.va-hud`, follows the 3D zones and keeps
 * the public contract used by `MatchDirector` and `Showdown`.
 *
 * On a computer screen the HUD is hardware of the vault (`instruments/`): a backboard behind the table, a caption
 * before the pedestal, a key deck out of the fascia, two counters for the duel, plaques for the title's menu. Their
 * surfaces are 3D; what is printed on them is this page's DOM, pinned to them by projection. On a phone the flat
 * HUD is what shows.
 *
 * Besides: tethers (a leader line from a key to its slot on the table, `spatial/Tether`), light type (the round's
 * word written in light above the duel, `engine/LightType`) and cues (the table answers the title's index).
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
  private readonly settings: Settings;
  private readonly vaultKey = h('button', 'va-key va-key--enamel va-vault-key', {
    type: 'button', 'aria-label': 'Esplora il caveau', 'aria-haspopup': 'dialog',
    title: 'Esplora il caveau', 'data-vault': '',
  }, icon('vault'), h('span', '', { text: 'Esplora il caveau' }));
  private readonly fullscreen: FullscreenControl;
  private readonly nowPlayingBadge: NowPlayingBadge;
  private readonly titleMenu: TitleMenu;
  private readonly gallery: Gallery;
  private readonly rotateHint: RotateHint;
  /** frame shown while a slab is held up to the camera (see `MatchDirector.inspect`) */
  readonly inspectUi: InspectOverlay;
  private readonly tether: Tether;
  private lightType: LightType | null = null;
  private instruments: Instruments | null = null;
  /** the one big word on the backboard (a turn call, who is on the pedestal, a phase) */
  private boardTitle: BoardTitle | null = null;
  private boardTimer: gsap.core.Tween | null = null;
  private boardEvent: { text: string; color: string } | null = null;
  private tickerTimer: gsap.core.Tween | null = null;
  private readonly tmpV = new THREE.Vector3();

  private table: SceneManager | null = null;
  private gs: GameState | null = null;
  private lastChar: CharacterEntry | null = null;
  private lastPreviews: (SlotPreview | null)[] = [];
  private roundResults: (RoundResult | null)[] = [];
  private activeRound: number | null = null;
  /**
   * The match as far as the showdown has shown it. The GameState runs ahead (a round is resolved, and the match
   * decided, before it is staged): the plates and the backboard must not give away what is about to happen.
   */
  private staged: Standing | null = null;

  /** The match is decided, its result still on stage: the slabs are not the players' until the board is up. */
  get staging(): boolean {
    return this.victoryBoard.el.inert;
  }

  private deskBoard?: BoardState;
  private duelRule?: { text: string; color:string };
  private duelNote?: string;
  private onlineRoom: OnlineSession | null = null;
  private soundingIcon: keyof typeof TITLE_SOUNDS | null = null;
  private iconDue: number | null = null;
  private iconVoice: Voice | null = null;
  private inspectTipShown = false;

  constructor(host: HTMLElement, audio: AudioManager, music?: MusicManager) {
    this.audio = audio;
    installInputModality();
    this.root = h('div', 'va-hud');
    host.appendChild(this.root);
    this.tether = new Tether(this.root);
    this.root.appendChild(this.tether.el);

    this.zonesSolver = new ZoneSolver(this.root);
    this.live = new LiveAnnouncer();
    this.hints = new HintStore();

    this.masthead = new Masthead(this.root, (p) => this.toggleTeamSheet(p));

    this.targa = new Targa(this.root);

    this.scheda = new Scheda({
      onSlotClick: (slot) => this.handlers.slotKey(slot),
      onSlotHover: (slot) => {
        this.table?.highlightCategory(slot);
        this.tetherSlot(slot);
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
    // the backboard prints the ticker's latest line under its counter
    this.ticker.onPush = (text, color) => {
      // (the long ones, the tips, stay toasts)
      if (text.length > 42) return false;
      this.tickerTimer?.kill();
      this.boardEvent = { text, color };
      this.syncBoard();
      this.tickerTimer = gsap.delayedCall(3.2, () => {
        this.boardEvent = null;
        this.syncBoard();
      });
      return true;
    };
    this.sysCorner = new SystemCorner(() => this.handlers.pause?.());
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
    this.settings = new Settings(audio, this.fullscreen, () => {
      if (this.gs && this.gs.phase !== 'TITLE' && this.handlers.pause) this.handlers.pause(true);
      else this.settings.open();
    });
    this.vaultKey.addEventListener('click', () => this.handlers.vault?.());
    this.settings.corner.appendChild(this.vaultKey);
    this.sheet = new Sheet(this.root, () => this.click(), this.settings, () => this.audio.toggleMute());
    this.nowPlayingBadge = new NowPlayingBadge(this.audio, music);

    this.titleMenu = new TitleMenu(
      {
        onStart: (m) => this.handlers.start(m),
        onLocal: () => this.handlers.formats?.(),
        onOnline: () => this.handlers.online(),
        onGallery: () => this.handlers.gallery(),
        onManual: (open) => this.audio.play(open ? 'ui_panel_open' : 'ui_panel_close', { volume: 0.72, rate: 1.1 }),
        onCue: (cue, button) => {
          if (this.instruments) this.instruments.plaques.selected = button;
          this.titleCue(cue);
        },
      },
      () => this.click(),
    );

    this.lobby = new OnlineLobby(this.titleMenu, () => this.click());

    this.gallery = new Gallery(
      () => this.handlers.galleryClose(),
      (id, dir) => this.handlers.galleryPlay(id, dir),
      () => this.click(),
      () => this.handlers.galleryInspect?.(),
      (id) => {
        // The grid already debounces a focused thumbnail. Stay quiet while scrolling past.
        this.audio.play('ui_hover', { volume: 0.32, rate: 0.85, pan: 0.22 });
        music?.prefetchCharacter(id);
      },
    );

    this.rotateHint = new RotateHint(this.root, { click: () => this.click() });

    // the deck's caps travel with the press of the controls laid over them
    const ctl = this.scheda.controls;
    const pressOf = (el: HTMLElement, which: number | 'act' | 'a' | 'b'): void => {
      el.addEventListener('pointerdown', () => this.instruments?.deck.press(which, true));
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur'] as const) el.addEventListener(ev, () => this.instruments?.deck.press(which, false));
    };
    ctl.keys.forEach((el, i) => pressOf(el, i));
    pressOf(ctl.reroll, 'act');
    pressOf(ctl.confirm, 'a');
    pressOf(ctl.pass, 'b');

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
      this.settings.corner,
      this.settings.dialog,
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

    const hover = (target: EventTarget | null) => {
      if (!(target instanceof HTMLButtonElement) || target.disabled || this.titleMenu.items.includes(target)) return;
      // The grid, title plaques and table slots have their own cues. Keep the mixer quiet.
      if (target.closest('.va-audio, .va-settings, .va-thumb, [data-col]')) return;
      this.audio.play('ui_hover', { volume: 0.35 });
    };
    this.root.addEventListener('pointerenter', (e) => {
      if (e.pointerType !== 'touch') hover(e.target);
    }, true);
    this.root.addEventListener('focusin', (e) => {
      if (inputModality() === 'keyboard') hover(e.target);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.iconVoice?.stop(0.025);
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
          if (!e.repeat) this.toggleTeamSheet();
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
    this.audio.play('card_place', { volume: 0.32, rate: 1.55, pan: p === 0 ? -0.36 : 0.36 });
    void stampOver(this.root, { text: word.toUpperCase(), sub, color: PLAYER_COLORS[p], at: p === 0 ? 'left' : 'right', tilt: p === 0 ? -7 : 6 });
  }

  private click(): void {
    this.audio.play('ui_click', { volume: 0.75 });
  }

  /**
   * A tether from the key of category `i` to its slot on the table, for the seat that is choosing (pointer and
   * keyboard only: a finger covers what it points at).
   */
  private tetherSlot(i: number | null): void {
    const gs = this.gs;
    const mode = this.scheda.currentMode;
    const key = i === null ? null : this.scheda.tileEl(i);
    // (with the deck in use, the line waits for the drawer to be home)
    const unlaid = this.root.dataset.instruments === '1' && this.root.dataset.deck !== '1';
    if (i === null || !key || !gs || unlaid || mode === 'hidden' || mode === 'reveal' || inputModality() === 'touch') {
      this.tether.clear();
      return;
    }
    const p = (gs.phase === 'FINAL_SWAP' ? gs.swapTurn : gs.turn) as PlayerId;
    slotCenter(p, i, this.tmpV);
    this.tmpV.y += 0.06;
    this.tether.link(key, this.tmpV, PLAYER_COLORS[p]);
  }

  /* ──────────────────────────────────────────────────────────────
     The backboard
     ────────────────────────────────────────────────────────────── */
  /** The big word on the backboard; `holdMs`: it goes back to the counter after that long. */
  private setBoardTitle(title: BoardTitle | null, holdMs = 0): void {
    this.boardTimer?.kill();
    this.boardTimer = null;
    this.boardTitle = title;
    this.syncBoard();
    if (title && holdMs > 0) {
      this.boardTimer = gsap.delayedCall(holdMs / 1000, () => {
        this.boardTimer = null;
        if (this.boardTitle === title) {
          this.boardTitle = null;
          this.syncBoard();
        }
      });
    }
  }

  private syncBoard(animate = true): void {
    const inst = this.instruments;
    if (!inst) return;
    const gs = this.gs;
    if (!gs || gs.phase === 'TITLE') {
      const idle: BoardSeat = { name: '', active: false, winner: false, slots: [], rerolls: 0, swaps: 0, score: 0 };
      inst.setBoard({ mode: 'attract', seats: [idle, idle], counter: '', cells: [], rule: null, title: this.boardTitle, event: null }, animate);
      return;
    }
    if (this.deskBoard) {
      inst.setBoard({ ...this.deskBoard, event:this.boardEvent ?? this.deskBoard.event },animate);
      return;
    }
    const now = this.standing(gs);
    const duel = now.phase === 'SHOWDOWN' || now.phase === 'SUDDEN_DEATH';
    const final = now.phase === 'VICTORY';
    const active: PlayerId | null = gs.phase.startsWith('DRAFT') ? gs.turn : gs.phase === 'FINAL_SWAP' ? (gs.swapTurn as PlayerId) : null;
    const seat = (p: PlayerId): BoardSeat => {
      const pl = gs.player(p);
      return {
        name: pl.name,
        active: active === p,
        winner: now.winner === p,
        slots: pl.team.map((c) => !!c),
        rerolls: pl.rerolls,
        swaps: pl.swapDone ? 0 : 1,
        score: now.score[p],
      };
    };
    let counter: string;
    let cells: BoardCell[];
    if (duel || final) {
      // an ordinary round is named once, by the type in light above the duel: the board only counts the seven
      counter = final ? 'Fine partita' : now.phase === 'SUDDEN_DEATH' ? 'Spareggio' : '';
      cells = [0, 1, 2, 3, 4, 5, 6].map((i): BoardCell => {
        const r = this.roundResults[i] ?? null;
        return r ? (r.winner === 0 ? 'p1' : r.winner === 1 ? 'p2' : 'tie') : this.activeRound === i ? 'now' : '';
      });
    } else {
      const done = gs.phase === 'FINAL_SWAP' ? 14 : Math.min(14, gs.drawIndex);
      counter = gs.phase === 'FINAL_SWAP' ? 'Scambio finale' : `Pesca ${Math.min(14, done + 1)} di 14`;
      cells = Array.from({ length: 14 }, (_, i): BoardCell => (i < done ? ((gs.first + i) % 2 === 0 ? 'p1' : 'p2') : i === done ? 'now' : ''));
    }
    const def = gs.modifierDef;
    inst.setBoard(
      {
        mode: duel ? 'duel' : final ? 'final' : 'draft',
        seats: [seat(0), seat(1)],
        counter,
        cells,
        rule: this.duelRule ?? (def.id === 'standard' ? null : { text: MOD_WORDS[def.id], color: def.color }),
        title: this.boardTitle,
        event: this.boardEvent ?? (this.duelNote ? {text:this.duelNote, color:GOLD} : null),
      },
      animate,
    );
  }

  /** The table answers the title's index: the seats a mode would fill surge, the pedestal turns for the archive. */
  private titleCue(cue: TitleCue | null): void {
    const t = this.table;
    if (!t || !cue || isCalm()) return;
    if (cue === 'gallery') {
      t.pedestal.kick(3.2, 1);
      return;
    }
    const sides: PlayerId[] = cue === 'cpu' ? [1] : [0, 1];
    for (const p of sides) {
      t.slots[p].forEach((slot, i) => gsap.delayedCall(0.04 * i, () => slot.flare(cue === 'online' ? 1 : 1.5, 0.6)));
    }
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
    if (this.deskBoard && !this.gs.players.some(p => p.team.some(Boolean))) {
      this.handlers.register?.();
      return;
    }
    const opened = this.teamSheet.toggle(this.gs, this.roundResults.length, focus);
    this.masthead.setTeamOpen(opened);
    this.scheda.setSuppressed(opened);
    this.audio.play(opened ? 'ui_panel_open' : 'ui_panel_close', { volume: 0.75 });
  }

  /** Attach engine rig & table hooks so ZoneSolver and diegetic table lights follow HUD state. */
  attach(deps: { rig: CameraRig; table: SceneManager; graphics?: GraphicsHost }): void {
    this.table = deps.table;
    this.lightType ??= new LightType(deps.table.scene);
    this.instruments ??= new Instruments({
      scene: deps.table.scene,
      nameDrum: deps.table.nameDrum,
      camera: deps.rig.camera,
      soft: deps.table.impact !== null,
      bounce: deps.table.bounce,
      root: this.root,
      scheda: this.scheda,
      duel: this.duel,
      gallery: this.gallery,
      seats: [this.masthead.seatEl(0), this.masthead.seatEl(1)],
    });
    this.syncBoard(false);
    this.zonesSolver.attach(deps.rig);
    if (deps.graphics) this.settings.attach(deps.graphics);
  }

  warmPrints(curtain: HTMLElement, portrait: string): (() => void) | undefined {
    if (formFactor() !== 'desktop') return;
    const clear = this.instruments?.deck.warmPrints(curtain, portrait);
    if (!clear || !curtain.classList.contains('is-layered')) return clear;

    // Let the browser paint the sign and pack once under the curtain. Keep
    // the title logically hidden, with no tab stops or competing animations.
    const title = this.titleMenu.el;
    const inert = title.inert;
    title.inert = true;
    title.classList.add('is-priming');
    this.root.dataset.instruments = '1';
    this.instruments?.plaques.prime(this.titleMenu.items);
    return () => {
      title.classList.remove('is-priming');
      title.inert = inert;
      clear();
    };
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
    this.setBoardTitle(null);
    this.fullscreen.showCorner(true);
    this.rotateHint.onTitle(this.titleMenu.el, this.titleMenu.menuEl);
  }

  hideTitle(): void {
    this.soundIcon(null);
    this.fullscreen.showCorner(false);
    this.rotateHint.off();
    this.titleMenu.hide();
  }

  /** Keep the live game canvas under a native modal. While viewing the bare table the
   * title's plaques and the match backboard must both stay out of the picture. */
  showVault(viewer: HTMLDialogElement): void {
    this.hideMatch();
    this.hideTitle();
    this.root.dataset.vault = '1';
    this.root.appendChild(viewer);
    viewer.showModal();
  }

  exhibitControls(model: Exhibit | null, seconds = -1): void {
    if (this.root.dataset.vault) this.instruments?.exhibit(model, seconds);
  }

  closeVault(viewer: HTMLDialogElement): void {
    this.instruments?.exhibit(null);
    viewer.close();
    viewer.remove();
    delete this.root.dataset.vault;
  }

  focusVaultKey(): void {
    this.vaultKey.focus({ preventScroll: true });
  }

  /** The other tables share the safe area, instrument backboard, settings and live announcer. */
  mountFormats(el: HTMLElement): void {
    this.hideMatch();
    this.root.appendChild(el);
  }

  /** The same two instruments serve the classic game and the alternative table rules. */
  get roomRail() { return this.hasDeck ? this.instruments?.board.rail : undefined; }
  get hasDeck(): boolean { return this.root.dataset.instruments === '1'; }
  get consoleEl(): HTMLElement { return this.scheda.el; }

  tableDecision(gs: GameState, desk: Desk): void {
    this.gs = gs;
    if (this.teamSheet.isOpen) this.closeTeamSheet();
    this.staged = null;
    this.syncMasthead();
    this.sysCorner.setMode('menu');
    this.tether.clear();
    this.table?.highlightCategory(null);
    const c = desk.focus;
    const previews = gs.player(desk.seat).team.map((item, slot) => {
      if (!c || item || !desk.categories || !desk.keys[slot]) return null;
      const { line, synergyDelta } = previewLine(gs, desk.seat, slot, c);
      return { line, slot, synergyDelta };
    });
    this.scheda.showDesk(desk, gs, previews);
  }

  tableKey(key: string): boolean { return this.scheda.deskKey(key); }

  tableCinema(): void {
    this.victoryBoard.hide(true);
    this.deskBoard = this.duelRule = this.duelNote = undefined;
    this.tether.clear();
    this.table?.highlightCategory(null);
    this.scheda.hide(true);
  }

  /** Use the public score *before* a blow. The shared duel adds its points
   * only on impact, including doubled wagers and a replay half-way through. */
  tableRounds(gs: GameState, names: [string, string], scores: [number, number], r: RoundResult, text: string, color: string): void {
    this.duelRule = { text, color };
    this.boardTimer?.kill();
    this.boardTitle = null;
    this.showdownStart(gs);
    this.tableRound(names,scores,r);
  }

  tableRound(names: [string, string], scores: [number, number], r: RoundResult, note?: string): void {
    if (!this.gs) return;
    this.duelNote = note;
    const score: [number, number] = [...scores];
    if (r.winner !== null) score[r.winner] = Math.max(0, score[r.winner] - r.points);
    this.staged = {phase:'SHOWDOWN', score, winner:null};
    this.gs.player(0).name = names[0];
    this.gs.player(1).name = names[1];
    this.syncMasthead();
    this.syncBoard();
  }

  formatBoard(state: BoardState, announcement?: string): void {
    this.deskBoard = state;
    this.syncBoard();
    if (announcement) this.live.polite(announcement);
  }

  formatTitle(text: string, kicker: string, color: string, projected = false): void {
    // A staged duel already projects its category above the cards. Still announce it to screen readers.
    this.setBoardTitle(projected ? null : { text, kicker, color });
    this.live.polite(kicker + ' · ' + text);
  }

  openGallery(): void {
    this.hideMatch();
    this.root.dataset.gallery = '1';
    this.gallery.open();
  }

  closeGallery(): void {
    delete this.root.dataset.gallery;
    this.gallery.close();
    this.setBoardTitle(null);
    this.targa.showMythic(null);
  }

  galleryPlaying(c: CharacterEntry, dir?: -1 | 1): void {
    this.gallery.showPlaying(c, dir);
  }

  /** A slab is held up to the camera: every other panel steps aside. */
  inspectOpen(c: Pick<CharacterEntry, 'name' | 'series' | 'rarity' | 'short'> & { serial?: number }): void {
    this.settings.close();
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
    return this.root.dataset.cinema === '1' ? 0 : this.gallery.shift();
  }

  galleryBusy(busy: boolean): void {
    this.gallery.setBusy(busy);
  }

  /* ──────────────────────────────────────────────────────────────
     Match lifecycle
     ────────────────────────────────────────────────────────────── */
  hideMatch(): void {
    this.settings.close();
    this.gs = null;
    this.deskBoard = this.duelRule = this.duelNote = undefined;
    this.staged = null;
    this.lastChar = null;
    this.lastPreviews = [];
    this.roundResults = [];
    this.activeRound = null;
    delete this.root.dataset.gallery;
    delete this.root.dataset.modal;
    delete this.root.dataset.lighttype;
    this.lightType?.hide(0);
    this.tether.clear();
    this.boardTimer?.kill();
    this.boardTimer = null;
    this.boardTitle = null;
    this.tickerTimer?.kill();
    this.boardEvent = null;
    this.syncBoard(false);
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

  /** Phase, score and winner to show now. */
  private standing(gs: GameState): Standing {
    return this.staged ?? { phase: gs.phase, score: [gs.player(0).score, gs.player(1).score], winner: gs.phase === 'VICTORY' ? (gs.summary?.winner ?? null) : null };
  }

  private syncMasthead(activeRound = this.activeRound): void {
    if (this.gs) this.masthead.update(this.gs, this.standing(this.gs), this.localSeat, this.roundResults, activeRound);
  }

  update(gs: GameState): void {
    this.gs = gs;
    this.syncMasthead();
    this.table?.setSideLabels([gs.player(0).name, gs.player(1).name], this.localSeat);
    this.syncBoard();
    if (this.teamSheet.isOpen) this.teamSheet.render(gs, this.roundResults.length);
  }

  /* ──────────────────────────────────────────────────────────────
     Modifier & Draft
     ────────────────────────────────────────────────────────────── */
  showModifier(def: ModifierDef, seed: number): Promise<void> {
    return this.sheet.showModifier(def, seed, this.masthead.modEl());
  }

  get isBlocking(): boolean { return this.sheet.isBlocking; }

  showRecord(page: HTMLElement, close: () => void): void {
    this.closeTeamSheet();
    this.sheet.showRecord(page,close);
  }
  closeRecord(): void { this.sheet.closeRecord(); }

  confirmQuit(settings = false, options?: import('./hud/Sheet').PauseOptions): Promise<boolean> {
    if (settings) return new Promise((resolve) => this.settings.open(() => resolve(false)));
    return this.sheet.confirmQuit(this.onlineRoom, options);
  }

  revealStart(c: CharacterEntry, p: PlayerId, gs: GameState): void {
    this.gs = gs;
    this.lastChar = c;
    this.lastPreviews = [];
    this.closeTeamSheet();
    this.rotateHint.off();
    this.sysCorner.setMode('skip');
    const cine = c.rarity === 'mythic' ? cinematicOf(c.vfx.mythicCinematicId) : undefined;
    this.scheda.showReveal(c, p, cine?.title ?? null);
    this.tether.clear();
    // who it is, is on the caption before the pedestal (instruments/Caption)
    this.lightType?.hide(0);
    this.live.polite(`Estrazione ${gs.drawIndex + 1} di 14: ${c.name}, ${c.series}`);
  }

  mythicTitle(card: MythicCard | null): void {
    if (card) this.lightType?.hide(0);
    if (card && !card.pending) this.setBoardTitle({ text: card.title, kicker: card.subtitle.split(' — ')[0], color: GOLD });
    this.targa.showMythic(card);
  }

  turn(p: PlayerId, gs: GameState): void {
    this.update(gs);
    const isMe = this.localSeat === p;
    this.setBoardTitle({ text: isMe ? 'Tocca a te' : `Tocca a ${gs.player(p).name}`, kicker: `Pesca ${gs.drawIndex + 1} di 14`, color: SEAT_LIGHT[p] }, 2200);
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
    this.lightType?.hide(0.45);
    const mode = this.isLocal(p, gs) ? 'place' : 'watch';
    this.scheda.showDraft(c, p, this.lastPreviews, gs, mode, this.hints.showTips);
  }

  placePrompt(p: PlayerId, gs: GameState): void {
    this.draftPrompt(p, gs, 'place');
  }

  cpuThinking(p: PlayerId, gs: GameState): void {
    this.draftPrompt(p, gs, 'watch');
  }

  remoteThinking(p: PlayerId, gs: GameState): void {
    this.draftPrompt(p, gs, 'watch');
  }

  private draftPrompt(p: PlayerId, gs: GameState, mode: 'place' | 'watch'): void {
    // dossier() already drew the decision panel this turn. A retry after 'sending' still needs its controls back.
    const c = this.lastChar;
    if (c && this.gs === gs && this.scheda.showingDraft(c, p, mode)) return;
    this.gs = gs;
    this.sysCorner.setMode('menu');
    if (c) this.scheda.showDraft(c, p, this.lastPreviews, gs, mode, mode === 'place' && this.hints.showTips);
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
    this.tetherSlot(i);
  }

  rerolled(p: PlayerId, c: CharacterEntry): void {
    this.scheda.hide(true);
    this.tether.clear();
    this.lightType?.hide(0.2);
    this.setBoardTitle(null);
    this.table?.highlightCategory(null);
    this.ticker.push(`Cambio · <b>${esc(c.name)}</b> scartato`, PLAYER_COLORS[p]);
    this.stamp('Scartato', `Nº ${catalogNo(c.id)} · ${c.short ?? c.name}`, p);
  }

  placed(_p: PlayerId, _slot: number, _c: CharacterEntry, gs: GameState): void {
    this.scheda.hide(true);
    this.tether.clear();
    this.lightType?.hide(0.3);
    this.setBoardTitle(null);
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
    this.setBoardTitle({ text: 'Scambio finale', kicker: 'Scambia due lastre della tua squadra, oppure salta', color: GOLD }, 2600);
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
    // The next prompt or showdownStart owns the dock. A delayed animation
    // from this turn must never dismiss the next player's controls.
    this.scheda.commitSwap(p, a, b, gs);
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
    clearStamps(this.root);
    this.roundResults = [];
    this.activeRound = null;
    this.staged = { phase: 'SHOWDOWN', score: [gs.player(0).score, gs.player(1).score], winner: null };
    this.update(gs);
  }

  /** `written`: the archive itself writes over the table what is about to happen, the word in light is not needed. */
  async showdownIntro(written = false): Promise<void> {
    if (!written) this.lightType?.show('showdown', { text: 'Resa dei conti', kicker: 'Sette round, una categoria alla volta', color: GOLD });
    await this.targa.showSlate({
      title: 'Resa dei conti',
      body: 'Sette round, una categoria alla volta',
      icon: 'trophy',
      accent: '#C9A86A',
      level: 'l1',
      holdMs: 1450,
    });
    // (who was in a hurry is already in the first round, and the slate says its name)
    if (this.activeRound === null) this.targa.hideSlate();
  }

  async roundPlate(index: number, _code: string, label: string, plate?: RoundCaption): Promise<void> {
    const numeral = String(plate?.step ?? index + 1).padStart(2, '0');
    this.activeRound = index;
    this.syncMasthead();
    this.syncBoard();
    this.table?.highlightCategory(index);
    this.audio.play('round_plate', { volume: 0.85 });
    // the round's word is written in light above the duel, and nothing else names the round: the numeral says which
    // one it is, the board's seven cells how far the match has come (the slate is the phone's caption)
    this.root.dataset.lighttype = '1';
    this.lightType?.show('showdown', {
      text: CAT_WORDS[index] ?? label,
      numeral,
    });
    await this.targa.showSlate({
      title: CAT_WORDS[index] ?? sentence(label),
      body: plate?.caption ?? `Round ${index + 1} di 7`,
      icon: CAT_ICONS[index],
      accent: '#C9A86A',
      level: 'l2',
      holdMs: 450,
      num: numeral,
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
    if (this.staged && r.winner !== null) this.staged.score[r.winner] += r.points;
    this.syncMasthead();
    this.syncBoard();
    this.duel.duelOutcome(r);
    const word = CAT_WORDS[r.index] ?? `Round ${r.index + 1}`;
    if (r.winner === null) this.live.assertive(`${word}: pari`);
    else this.live.assertive(`${word}: vince ${r.characters[r.winner].name}`);
  }

  /** Clear the space above the two slabs once the count is read. */
  hushWord(): void {
    this.lightType?.hide(0.35);
  }

  clearDuel(): void {
    this.duel.clear(true);
    this.targa.hideSlate();
    this.lightType?.hide(0.25);
    delete this.root.dataset.lighttype;
    this.table?.highlightCategory(null);
    this.activeRound = null;
    this.syncMasthead();
    this.syncBoard();
  }

  async suddenDeathIntro(): Promise<void> {
    if (this.staged) this.staged.phase = 'SUDDEN_DEATH';
    this.syncMasthead();
    this.syncBoard();
    this.lightType?.show('showdown', { text: 'Spareggio', kicker: 'Decidono i capitani', color: '#E6B84C' });
    await this.targa.showSlate({
      title: 'Spareggio',
      body: 'Decidono i capitani',
      icon: 'crown',
      accent: '#E6B84C',
      level: 'l1',
      holdMs: 1180,
    });
    this.targa.hideSlate();
  }

  suddenDeathCount(r: SuddenDeathResult): Promise<void> {
    return this.duel.suddenDeathCount(r);
  }

  suddenDeathOutcome(r: SuddenDeathResult): void {
    this.duel.suddenDeathOutcome(r);
    this.live.assertive(`Spareggio: decide ${r.characters[r.winner].name}`);
  }

  /** The match may be told: plates and backboard turn to the one who won it. */
  verdict(s: MatchSummary, gs: GameState): void {
    this.staged = null;
    this.update(gs);
    const kicker = s.suddenDeath?.coin ? 'Decisa dalla moneta' : s.suddenDeath ? 'Decisa allo spareggio' : 'Fine partita';
    this.setBoardTitle({ text: `Vince ${gs.player(s.winner).name}`, kicker, color: SEAT_LIGHT[s.winner] });
  }

  victory(s: MatchSummary, gs: GameState): void {
    this.duel.clear();
    this.targa.clear();
    this.scheda.hide();
    this.tether.clear();
    this.lightType?.hide(0.3);
    delete this.root.dataset.lighttype;
    this.closeTeamSheet();
    this.table?.highlightCategory(null);
    this.verdict(s, gs);
    this.victoryBoard.present(s, gs);
    this.live.assertive(`Vince ${gs.player(s.winner).name}, ${s.scores[0]} a ${s.scores[1]}`);
  }

  tableVictory(summary: MatchSummary | null, gs: GameState, record: TableRecord): void {
    this.tableCinema();
    this.sysCorner.setMode('menu');
    this.staged = null;
    this.gs = gs;
    this.targa.clear();
    this.duel.clear();
    this.lightType?.hide(.3);
    this.victoryBoard.present(summary, gs, record);
    this.live.assertive(record.title + ' · ' + record.detail);
  }

  roomVote(action?: () => void, count = 0, seats = 0, mine = false, busy = false): void {
    this.victoryBoard.roomVote(action, count, seats, mine, busy);
  }

  tableVote(label:string, message:string, voted:boolean, closed:boolean): void {
    this.victoryBoard.tableVote(label,message,voted,closed);
  }

  rematchState(st: { mine: boolean; theirs: boolean; left: boolean; name: string; blocked: boolean; cancel: boolean }): void {
    this.victoryBoard.rematchState(st);
  }

  /* ──────────────────────────────────────────────────────────────
     Online status & system alerts
     ────────────────────────────────────────────────────────────── */
  setOnline(room: OnlineSession | null): void {
    this.onlineRoom = room;
    if (!room) {
      this.localSeat = null;
      this.netLine.hide();
    }
  }

  roomConnected(code: string, seats: number): void {
    this.netStatus(`Stanza ${code} · ${seats}/${seats}`, 'ok');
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

  /** The backboard stands behind the table (on a computer screen: a phone has no room for it). */
  get boardStands(): boolean {
    return this.instruments !== null && formFactor() === 'desktop';
  }

  /** A slab was thrown against the backboard. */
  strikeBoard(at: THREE.Vector3, color: string): void {
    this.instruments?.board.hit(at, color);
  }

  /** One short phrase per entry. A change of row also cancels the later accents
   * embedded in the previous phrase, even if the pointer leaves during lift-off. */
  private soundIcon(icon: keyof typeof TITLE_SOUNDS | null): void {
    if (icon !== this.soundingIcon) {
      this.iconVoice?.stop(0.035);
      this.iconVoice = null;
      this.soundingIcon = icon;
      // Ignore rows crossed in passing, even when reduced motion freezes the model clock.
      this.iconDue = icon ? performance.now() + 36 : null;
    }
    if (!icon || this.iconDue === null || performance.now() < this.iconDue) return;
    this.iconDue = null;
    this.iconVoice = this.audio.play(TITLE_SOUNDS[icon]);
  }

  /**
   * Once a frame, after the rig has moved the camera and before the render: everything pinned to the scene (the
   * instruments' prints, the tether) is placed for the very frame it is drawn with.
   */
  pin(camera: THREE.PerspectiveCamera): void {
    const inst = this.instruments;
    if (inst) {
      // Phones keep the archive drawers and the title miniatures, with a flat match HUD.
      const active = formFactor() === 'desktop';
      if (active && !this.root.dataset.instruments) {
        this.root.dataset.instruments = '1';
        delete this.root.dataset.miniatures;
      } else if (!active && !this.root.dataset.miniatures) {
        this.root.dataset.miniatures = '1';
        delete this.root.dataset.instruments;
      }
      const t = this.titleMenu.el.classList;
      inst.frame({
        menu: this.titleMenu.items,
        titleOn: !t.contains('va-hidden') && !t.contains('is-exiting'),
        boardOn: t.contains('va-hidden') && this.root.dataset.gallery !== '1' && !this.root.dataset.vault,
        active,
        aside: this.root.dataset.inspect === '1' || this.root.dataset.cinema === '1' || this.root.dataset.gallery === '1' || !!this.root.dataset.vault,
      });
      this.soundIcon(inst.plaques.hoveredIcon);
    }
    if (this.tether.active) {
      const mode = this.scheda.currentMode;
      if (mode === 'hidden' || mode === 'reveal') this.tether.clear();
      else this.tether.frame(camera);
    }
  }
}
