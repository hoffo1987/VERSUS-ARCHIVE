import type * as THREE from 'three/webgpu';
import './hud/hud.css';
import type { AudioManager } from '../engine/AudioManager';
import type { CameraRig } from '../engine/CameraRig';
import type { PlayerId } from '../engine/layout';
import { CAPTAIN_SLOT, CATEGORIES } from '../config/categories';
import { RARITY } from '../config/rarity';
import { ROSTER, type CharacterEntry } from '../data/roster';
import { MYTHIC_CINEMATICS } from '../vfx/mythicCinematics';
import type { GameState } from '../game/GameState';
import type { SlotPreview } from '../game/MatchDirector';
import { DRAFT_PICKS } from '../game/pool';
import type { SynergyLink } from '../game/synergy';
import { MODIFIERS, roundPoints, statLine } from '../game/rules';
import type { MatchMode, MatchSummary, ModifierDef, Phase, RoundResult, SuddenDeathResult } from '../game/types';
import type { GameAction } from '../net/protocol';
import type { OnlineLobby } from './OnlineLobby';
import { AudioControl } from './hud/AudioControl';
import { Duel } from './hud/Duel';
import { Gallery, galleryCards } from './hud/Gallery';
import { Masthead } from './hud/Masthead';
import { RotateHint } from './hud/RotateHint';
import { MythicTitle } from './hud/MythicTitle';
import { NetLine } from './hud/NetLine';
import { Scheda } from './hud/Scheda';
import { Sheet, type SheetKind } from './hud/Sheet';
import { Slate } from './hud/Slate';
import { SystemCorner } from './hud/SystemCorner';
import { Targa } from './hud/Targa';
import { TeamSheet } from './hud/TeamSheet';
import { Ticker } from './hud/Ticker';
import { TitleMenu } from './hud/TitleMenu';
import { TurnBanner, type TurnActor } from './hud/TurnBanner';
import { VictoryBoard } from './hud/VictoryBoard';
import { append, h, installMutationAudit, parseToast, type HChild } from './hud/dom';
import { consume, hint, type HintKind } from './hud/hints';
import { Live } from './hud/live';
import { g } from './hud/glyphs';
import { AUDIT, HOLD, installGsapProbe } from './hud/motion';
import {
  NO_ACTIONS,
  captainNote,
  cpuThinkingPrompt,
  identityOf,
  passedPrompt,
  placeActions,
  placeCols,
  placePrompt as placePromptPick,
  remoteThinkingPrompt,
  rerolledPrompt,
  sendingPrompt,
  sentSlots,
  swapActions,
  swapCols,
  swapHead,
  swapPrompt as swapPromptPick,
  swappedPrompt,
  type SchedaWho,
} from './hud/scheda-data';
import { teamView } from './hud/team-data';
import { CATEGORY_WORDS, type HudPhase, type PlaceCol, type RoundCell, type SeatInfo, type TablePort } from './hud/types';
import {
  categorySentence,
  playerNames,
  rematchInfo,
  roundAnnouncement,
  victoryAnnouncement,
  victoryInfo,
} from './hud/victory-data';
import { ZoneSolver, installZonesDebug, type ZoneContext, type ZonesSnapshot } from './hud/zones';

export type { TablePort } from './hud/types';

export interface HudHandlers {
  start(mode: MatchMode): void;
  online(): void;
  gallery(): void;
  galleryClose(): void;
  galleryPlay(id: string): void;
  reroll(): void;
  swapConfirm(): void;
  swapPass(): void;
  rematch(): void;
  title(): void;
  quit(): void;
  slotKey(i: number): void;
  /** Pointer entered (index) / left (null) a dossier column. */
  slotHover(i: number | null): void;
  /** Open the pause / quit dialog, exactly as Esc does (the menu button: touch screens have no Esc). */
  pause?(): void;
}

const noop = (): void => {};

/** Human label of the match mode (pause sheet). */
const MODE_LABEL: Readonly<Record<MatchMode, string>> = {
  pvp: 'Due giocatori',
  cpu: 'Contro la CPU',
  demo: 'CPU contro CPU',
  online: 'Online',
};

/** Phases where the seats carry a score and the Masthead shows the 7-round strip. */
const SCORING: ReadonlySet<Phase> = new Set<Phase>(['SHOWDOWN', 'SUDDEN_DEATH', 'VICTORY']);
/** Phases where the Squadra · S is available (§8.3). */
const SQUADRA: ReadonlySet<Phase> = new Set<Phase>(['DRAFT_DRAW', 'DRAFT_REVEAL', 'DRAFT_PLACE', 'FINAL_SWAP', 'SHOWDOWN', 'SUDDEN_DEATH']);

/** Measured panels of the coverage assertion (the victory board adds its own). */
const PANELS =
  '.va-top, .va-dossier, .va-banner, .va-plate, .va-duel, .va-stamp, .va-toasts, .va-mythic, .va-title__brand, ' +
  '.va-title__menu, .va-lobby, .va-title__foot, .va-gallery, .va-modal .va-card, .va-help, .va-net, .va-audio, .va-team';

const isActivationKey = (k: string): boolean => k === 'Enter' || k === ' ' || k === 'Spacebar';

/** Text fields own their keys (the volume slider does not). */
function isTextField(t: EventTarget | null): boolean {
  if (t instanceof HTMLInputElement) return t.type !== 'range' && t.type !== 'checkbox' && t.type !== 'button';
  return t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || (t instanceof HTMLElement && t.isContentEditable);
}

/** «ABILITÀ» → «Abilità» (screen-reader sentences). */
const sentence = (s: string): string => (s ? s.charAt(0) + s.slice(1).toLowerCase() : s);

/** A ticker message built from parts (no markup is ever parsed here). */
function fragment(...parts: HChild[]): DocumentFragment {
  const f = document.createDocumentFragment();
  append(f, ...parts);
  return f;
}

const strong = (s: string): HTMLElement => h('strong', null, s);

/** The seat tag («TU» / «CPU»), dropped when the name already says it (the CPU's default name is «CPU», G9). */
const seatTag = (tag: 'TU' | 'CPU' | null, name: string): 'TU' | 'CPU' | null =>
  tag && tag.toLocaleUpperCase('it-IT') === name.trim().toLocaleUpperCase('it-IT') ? null : tag;

/** HUD phase of a match restored (or started) in `phase`. */
function hudPhaseOf(phase: Phase): HudPhase {
  switch (phase) {
    case 'MODIFIER':
      return 'modifier';
    case 'FINAL_SWAP':
      return 'swap';
    case 'SHOWDOWN':
    case 'SUDDEN_DEATH':
      return 'showdown';
    case 'VICTORY':
      return 'victory';
    case 'TITLE':
      return 'title';
    default:
      return 'turn';
  }
}

interface DraftView {
  c: CharacterEntry;
  p: PlayerId;
  previews: readonly (SlotPreview | null)[] | null;
  /** the hint the local decision shows (consumed once the decision is made) */
  hint: HintKind | null;
}

interface SwapView {
  p: PlayerId;
  who: SchedaWho;
  picks: number[];
  /** `hint('swap')` read when the window opened */
  level: 0 | 1 | 2;
}

type SuspendReason = 'team' | 'sheet';

/**
 * Facade over the HUD components (docs/UI-DESIGN.md §8): it keeps every public member MatchDirector, Showdown and
 * main.ts use, translates GameState into the plain data of `hud/types.ts` (scheda-data, team-data, victory-data)
 * and delegates to the components. Owns the input routing of §8.3 and the announcements of §10.
 */
export class HUDController {
  private hs: HudHandlers = {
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
  /** online lobby (inside the title) */
  readonly lobby: OnlineLobby;
  /** Engine ports from `attach()` (null in tests or with an older main): camera poses and the table. */
  attached: { rig: CameraRig; table: TablePort } | null = null;

  private readonly host: HTMLElement;
  private readonly audio: AudioManager;
  private readonly solver: ZoneSolver;
  private readonly live: Live;
  private readonly scheda: Scheda;
  private readonly masthead: Masthead;
  private readonly netLine: NetLine;
  private readonly teamSheet: TeamSheet;
  private readonly targa: Targa;
  private readonly banner: TurnBanner;
  private readonly slate: Slate;
  private readonly mythic: MythicTitle;
  private readonly duel: Duel;
  private readonly ticker: Ticker;
  private readonly corner: SystemCorner;
  private readonly audioCtl: AudioControl;
  private readonly victoryBoard: VictoryBoard;
  private readonly titleMenu: TitleMenu;
  private readonly gallery: Gallery;
  private readonly sheet: Sheet;
  /** phone portrait: «Ruota il telefono» (title, and once at match start) */
  private readonly rotateHint: RotateHint;
  private readonly zonesDebug: (opts?: { samples?: boolean; live?: boolean }) => ZonesSnapshot | null;
  private detachRig: (() => void) | null = null;

  private gs: GameState | null = null;
  private seat: PlayerId | null = null;
  private onlineRoom: string | null = null;
  private inMatch = false;
  private inGallery = false;
  /** mythic cinematic on screen: Masthead, Scheda, ticker and net line step aside */
  private cinema = false;
  private showdownRan = false;
  /** round being played (showdown strip, Squadra header), `null` between rounds */
  private curRound: number | null = null;
  /** rounds of `gs.rounds` already shown (the director appends a round before its duel is staged) */
  private shownRounds = 0;
  private draft: DraftView | null = null;
  private swapState: SwapView | null = null;
  private lastPlaceCols: readonly PlaceCol[] | null = null;
  /** the character on the pedestal (mythic title name and OVR) */
  private revealed: CharacterEntry | null = null;
  /** the turn Targa's hold: the reveal line enters once it settles (§7.2) */
  private turnHeld: Promise<void> = Promise.resolve();
  /** cancel of the corner's «Esc · menu» waiting for the camera to arrive (`dossier`) */
  private cornerWait: (() => void) | null = null;
  private phase: HudPhase = 'title';
  private phaseCtx: ZoneContext | undefined = undefined;
  /** a pause / notice sheet blocks the match (zones phase `pause`) */
  private paused = false;
  /** the soft targets were released in this phase (victory foot) */
  private softReleased = false;
  private readonly suspendReasons = new Set<SuspendReason>();
  private readonly echoOn: boolean =
    typeof location !== 'undefined' && new URLSearchParams(location.search).get('diegetic') === 'wells';
  private echo: { p: PlayerId; slot: number } | null = null;
  private lastHoverBtn: HTMLButtonElement | null = null;

  constructor(host: HTMLElement, audio: AudioManager) {
    this.host = host;
    this.audio = audio;
    const click = (): void => this.click();

    this.solver = new ZoneSolver(host);
    this.live = new Live();

    // DOM order = Tab order (§10): Scheda → Masthead (Squadra, MOD) → corner → SFX / Volume
    this.scheda = new Scheda(host, {
      zones: this.solver,
      finishTarga: () => this.targa.finish(),
      used: () => this.usedAreas(),
      onOccupant: (height) => this.solver.setOccupant(height),
      onPick: (i) => this.hs.slotKey(i),
      onHover: (i) => this.hs.slotHover(i),
      onReroll: () => {
        this.click();
        this.hs.reroll();
      },
      onSwapToggle: (i) => this.hs.slotKey(i),
      onSwapConfirm: () => {
        this.click();
        this.hs.swapConfirm();
      },
      onSwapPass: () => {
        this.click();
        this.hs.swapPass();
      },
    });
    this.masthead = new Masthead(host, {
      onTeam: () => {
        this.click();
        this.teamSheet.toggle();
      },
    });
    this.netLine = new NetLine(host, { live: this.live });
    this.netLine.onChange(() => this.scheda.remeasure());
    this.teamSheet = new TeamSheet(host, {
      zones: this.solver,
      onToggle: (open) => {
        this.masthead.setTeamOpen(open);
        // (the panel may report its first state while it is still being built)
        this.setSuspend('team', open && this.teamSheet?.variant === 'band');
      },
      click,
    });
    this.targa = new Targa(host, this.solver);
    this.targa.setRailFallback((t, side) => this.masthead.setFallback(t, side));
    this.banner = new TurnBanner(host, this.targa);
    this.slate = new Slate(host, this.targa);
    this.mythic = new MythicTitle(host, this.targa);
    this.duel = new Duel(host, { audio });
    this.ticker = new Ticker(host);
    this.corner = new SystemCorner(host, {
      pause: () => {
        const hs = this.hs;
        return hs.pause ? () => hs.pause?.() : undefined;
      },
      click,
    });
    this.audioCtl = new AudioControl(host, audio);
    const before = this.audioCtl.root;
    this.victoryBoard = new VictoryBoard(host, {
      targa: this.targa,
      onRematch: () => this.hs.rematch(),
      onTitle: () => this.hs.title(),
      click,
      waveDuration: () => (this.attached ? this.attached.table.scoreWaveDuration(3) : null),
      onFootIn: () => {
        this.softReleased = true;
        this.solver.releaseSoft(true);
      },
      before,
    });
    this.titleMenu = new TitleMenu(host, {
      onStart: (mode) => this.hs.start(mode),
      onOnline: () => this.hs.online(),
      onGallery: () => this.hs.gallery(),
      click,
      before,
    });
    // hidden at once: the title appears with the director's first `showTitle`, after the boot curtain
    this.titleMenu.hide(true);
    this.lobby = this.titleMenu.lobby;
    this.gallery = new Gallery(host, galleryCards(ROSTER, (id) => MYTHIC_CINEMATICS[id]?.title), {
      onClose: () => this.hs.galleryClose(),
      onPlay: (id) => this.hs.galleryPlay(id),
      click,
      before,
    });
    this.sheet = new Sheet(host, {
      targa: this.targa,
      live: this.live,
      click,
      onOpenChange: (kind) => this.onSheet(kind),
    });

    this.rotateHint = new RotateHint(host, { click });

    this.solver.setPanels(() => [...host.querySelectorAll(PANELS), ...this.victoryBoard.panels()]);
    this.zonesDebug = installZonesDebug(() => this.solver);
    installGsapProbe();
    installMutationAudit(host);

    // §8.3: Enter / Space on an HUD button act only through its own (armed) activation
    host.addEventListener('keydown', this.onKey);
    host.addEventListener('keyup', this.onKey);
    host.addEventListener('mouseover', this.onHover);
  }

  /* ──────────────────────────────────────────────────────────────
     Wiring
     ────────────────────────────────────────────────────────────── */
  get handlers(): HudHandlers {
    return this.hs;
  }

  set handlers(next: HudHandlers) {
    this.hs = next;
    // the menu corner is a button only while `handlers.pause` exists
    this.corner.refresh();
  }

  /** online: the seat played on this screen (null offline: every human seat is local) */
  get localSeat(): PlayerId | null {
    return this.seat;
  }

  set localSeat(seat: PlayerId | null) {
    if (seat === this.seat) return;
    this.seat = seat;
    this.netLine.setSeat(seat);
    if (this.inMatch && this.gs) {
      this.update(this.gs);
      this.attached?.table.setSideLabels(playerNames(this.gs), seat);
    }
  }

  /** Engine ports: camera poses drive the zone solver, the table shows the diegetic labels / highlights. */
  attach(deps: { rig: CameraRig; table: TablePort }): void {
    this.detachRig?.();
    this.attached = deps;
    this.detachRig = this.solver.attach(deps.rig);
    if (this.inMatch && this.gs) deps.table.setSideLabels(playerNames(this.gs), this.seat);
  }

  /** Audit: a JSON-safe snapshot of the zone solver (`__VA.hud.zones({ samples: true })`). */
  zones(opts?: { samples?: boolean; live?: boolean }): ZonesSnapshot | null {
    return this.zonesDebug(opts);
  }

  /** Audit (`?audit` only): clone the gallery thumbnails `n` times in the cache (G15). Returns the node count. */
  galleryProbe(n: number): number {
    return AUDIT ? this.gallery.probe(n) : 0;
  }

  /* ──────────────────────────────────────────────────────────────
     Title
     ────────────────────────────────────────────────────────────── */
  showTitle(_lastMode: MatchMode): void {
    this.hideMatch();
    this.inGallery = false;
    this.titleMenu.show();
    this.rotateHint.onTitle(this.titleMenu.root, this.titleMenu.root.querySelector('.va-title__menu'));
    this.ticker.setPlace('title');
    this.setPhase('title');
    this.solver.notePose('showTitle');
    this.setCorner(null);
  }

  hideTitle(): void {
    this.titleMenu.hide();
    this.rotateHint.off();
    this.ticker.setPlace('band');
  }

  /* ──────────────────────────────────────────────────────────────
     Match frame
     ────────────────────────────────────────────────────────────── */
  matchStart(gs: GameState): void {
    this.hideMatch();
    this.titleMenu.hide();
    this.rotateHint.onMatchStart();
    this.inMatch = true;
    this.gs = gs;
    this.shownRounds = gs.rounds.length;
    this.duel.setPlayers(playerNames(gs));
    const def = MODIFIERS[gs.modifier];
    const std = gs.modifier === 'standard';
    this.masthead.setModifier(std ? null : def.label, def.blurb, def.color);
    // the MOD chip appears when the modifier sheet has collapsed into it
    this.masthead.hold('mod', !std && gs.phase === 'MODIFIER');
    this.masthead.mode(SCORING.has(gs.phase) ? 'showdown' : 'draft', true);
    this.update(gs);
    this.masthead.show(true);
    this.ticker.setPlace('band');
    this.attached?.table.setSideLabels(playerNames(gs), this.seat);
    this.setPhase(hudPhaseOf(gs.phase));
    this.solver.notePose('matchStart');
    this.setCorner('menu');
    this.syncTeam();
  }

  update(gs: GameState): void {
    this.gs = gs;
    const scoring = SCORING.has(gs.phase);
    const score = this.shownScore(gs);
    const seatOf = (p: PlayerId): SeatInfo => {
      const pl = gs.players[p];
      return {
        side: p,
        name: pl.name,
        tag: seatTag(this.seat === p ? 'TU' : pl.isCpu ? 'CPU' : null, pl.name),
        reroll: pl.rerolls > 0,
        swap: !pl.swapDone,
        score: scoring ? score[p] : null,
      };
    };
    this.masthead.setPlayers([seatOf(0), seatOf(1)]);
    this.masthead.setProgress(gs.drawIndex, DRAFT_PICKS, gs.first, gs.phase.startsWith('DRAFT'));
    if (gs.phase === 'FINAL_SWAP') {
      const s = this.swapState;
      if (s) this.masthead.setLabel('SCAMBIO FINALE', s.p, gs.player(s.p).name);
    } else this.masthead.setLabel(null);
    if (scoring) {
      if (this.masthead.currentMode !== 'showdown') this.masthead.mode('showdown', !this.masthead.visible);
      this.masthead.setRounds(this.roundCells(gs), this.curRound, roundPoints(CAPTAIN_SLOT, gs.modifier) === 2);
      this.masthead.setActive(null);
    }
    const tv = teamView(gs, { current: this.curRound });
    this.teamSheet.set(tv.cols, tv.counts);
    this.syncTeam();
  }

  /** Online presence toasts go to the net line; everything else to the ticker (filtered by origin, §8.3). */
  toast(html: string, _color: string): void {
    if (this.netLine.absorb(html)) return;
    this.ticker.push({ content: parseToast(html) });
  }

  showModifier(def: ModifierDef, seed: number): Promise<void> {
    const std = def.id === 'standard';
    this.setPhase('modifier');
    this.solver.notePose('showModifier');
    this.masthead.setModifier(std ? null : def.label, def.blurb, def.color);
    this.masthead.hold('mod', !std);
    const info = { id: def.id, label: def.label, blurb: def.blurb, color: def.color, seed };
    const onLeft = (): void => this.masthead.hold('mod', false);
    return this.sheet.modifier(info, std ? { onLeft } : { collapseTo: () => this.masthead.rectOf('mod'), onLeft });
  }

  confirmQuit(): Promise<boolean> {
    const gs = this.gs;
    const mode: MatchMode = gs?.mode ?? 'pvp';
    const opponent = gs ? gs.opponent(this.seat ?? 0).name : '';
    return this.sheet.pause({
      online: mode === 'online',
      opponent,
      mode,
      modeLabel: MODE_LABEL[mode],
      seed: gs?.seed ?? 0,
      room: this.onlineRoom,
    });
  }

  /* ──────────────────────────────────────────────────────────────
     Draft
     ────────────────────────────────────────────────────────────── */
  turn(p: PlayerId, gs: GameState): void {
    this.update(gs);
    this.masthead.setActive(p);
    this.masthead.hold('label', true);
    this.setPhase('turn', { player: p, free: gs.freeSlots(p) });
    const name = gs.player(p).name;
    const actor: TurnActor = this.seat === p ? 'you' : this.whoOf(p, gs) === 'human' ? 'local' : 'other';
    const draw = gs.drawIndex + 1;
    this.turnHeld = this.banner.show(
      { side: p, name, actor, draw, total: DRAFT_PICKS },
      { collapseTo: () => this.masthead.rectOfSeat(p), onLeft: () => this.masthead.hold('label', false) },
    );
    this.live.polite(`Estrazione ${draw} di ${DRAFT_PICKS}. ${actor === 'you' ? 'Tocca a te.' : `Tocca a ${name}.`}`);
  }

  revealStart(c: CharacterEntry, p: PlayerId, gs: GameState): void {
    this.gs = gs;
    this.revealed = c;
    this.clearEcho();
    this.rotateHint.off();
    this.ticker.setBusy(true);
    this.live.polite(`Estratto ${c.name}, ${c.series}, ${RARITY[c.rarity].label.toLowerCase()}, overall ${c.overall}.`);
    const cid = c.rarity === 'mythic' ? c.vfx.mythicCinematicId : undefined;
    const cinematic = cid ? MYTHIC_CINEMATICS[cid] : undefined;
    if (cinematic) {
      this.banner.finish();
      this.enterCinema();
      this.setPhase('mythic', { player: p });
      this.solver.notePose('revealStart', true);
    } else {
      this.setPhase('reveal', { player: p });
      this.solver.notePose('revealStart');
      this.scheda.reveal(identityOf(c, p, gs), { after: this.turnHeld });
      this.reSuspend();
    }
    this.setCorner('skip');
  }

  mythicTitle(card: { title: string; subtitle: string } | null): void {
    if (!card) {
      void this.mythic.hide();
      if (!this.inGallery) this.exitCinema();
      return;
    }
    const c = this.revealed;
    this.mythic.setOffsetLeft(this.inGallery ? this.gallery.panelRight() : null);
    this.mythic.show({ name: c?.name ?? '', overall: c?.overall ?? 0, title: card.title, subtitle: card.subtitle });
  }

  dossier(c: CharacterEntry, p: PlayerId, previews: (SlotPreview | null)[] | null, gs: GameState, revealing = false): void {
    this.gs = gs;
    if (revealing) {
      this.scheda.reveal(identityOf(c, p, gs), { after: this.turnHeld });
      this.reSuspend();
      return;
    }
    this.exitCinema();
    void this.mythic.hide();
    this.revealed = c;
    this.draft = { c, p, previews, hint: null };
    this.setPhase('place', { player: p, free: gs.freeSlots(p) });
    this.solver.notePose('dossier');
    this.renderDraft(this.whoOf(p, gs));
    // «Esc · menu» joins with the Scheda, at 60% of the camera's return to idle: earlier the corner would stand on
    // the slots the camera is still bringing into frame (G2: ≤ 2% in transitions). Until then the corner is empty.
    this.setCorner(null);
    this.cornerWait = this.solver.afterArrival(HOLD.arrival, () => {
      this.cornerWait = null;
      this.corner.set('menu');
    });
    this.ticker.setBusy(false);
  }

  placePrompt(p: PlayerId, gs: GameState): void {
    this.gs = gs;
    if (this.draft?.p === p) this.renderDraft('human');
  }

  cpuThinking(p: PlayerId, gs: GameState): void {
    this.gs = gs;
    if (this.draft?.p === p) this.renderDraft('cpu');
  }

  remoteThinking(p: PlayerId, gs: GameState): void {
    this.gs = gs;
    if (this.draft?.p === p) this.renderDraft('remote');
  }

  /** Online: the local choice went out; the Scheda waits for the table («Inviato · aspetto il tavolo…»). */
  sending(p: PlayerId, action?: GameAction): void {
    const slots = sentSlots(action);
    if (this.scheda.mode === 'swap') {
      this.scheda.setPrompt(sendingPrompt());
      this.scheda.setActions(NO_ACTIONS);
      return;
    }
    const d = this.draft;
    const gs = this.gs;
    if (!d || !gs || d.p !== p) return;
    this.clearEcho();
    const cols = placeCols(d.c, d.p, d.previews, gs, 'sending', action?.t === 'place' ? (slots[0] ?? null) : null);
    this.lastPlaceCols = cols;
    this.scheda.place(identityOf(d.c, d.p, gs), cols, sendingPrompt(), NO_ACTIONS);
    this.reSuspend();
  }

  previewSlot(i: number | null): void {
    this.scheda.hover(i);
    this.setEchoAt(i);
  }

  rerolled(p: PlayerId, c: CharacterEntry): void {
    const gs = this.gs;
    const d = this.draft;
    if (d && d.p === p) {
      if (d.hint && gs && this.whoOf(p, gs) === 'human') consume(d.hint);
      d.hint = null;
    }
    this.clearEcho();
    this.scheda.setPrompt(rerolledPrompt(c));
    this.scheda.setActions(NO_ACTIONS);
    if (gs) this.live.polite(`${gs.player(p).name} scarta ${c.name}.`);
  }

  placed(p: PlayerId, slot: number, c: CharacterEntry, gs: GameState): void {
    this.gs = gs;
    const d = this.draft;
    if (d && d.p === p && d.hint && this.whoOf(p, gs) === 'human') consume(d.hint);
    const total = d?.previews?.[slot]?.line.total ?? statLine(c, slot, gs.synergy(p), gs.modifier).total;
    this.live.polite(`${gs.player(p).name} mette ${c.name} in ${categorySentence(slot)}: ${total}.`);
    this.clearEcho();
    this.scheda.hide();
    this.draft = null;
    this.lastPlaceCols = null;
    this.ticker.setBusy(false);
    this.update(gs);
  }

  synergyFormed(p: PlayerId, links: SynergyLink[]): void {
    const name = this.gs?.player(p).name ?? (p === 0 ? 'P1' : 'P2');
    for (const l of links.slice(0, 3)) {
      this.ticker.push({ content: fragment('SINERGIA · ', strong(l.label), ` ×${l.slots.length} · +${l.bonus}`), side: p });
      this.live.polite(`Sinergia ${sentence(l.label)} per ${name}, più ${l.bonus}.`);
    }
  }

  /* ──────────────────────────────────────────────────────────────
     Final swap
     ────────────────────────────────────────────────────────────── */
  swapIntro(): Promise<void> {
    this.scheda.hide();
    this.draft = null;
    this.lastPlaceCols = null;
    this.clearEcho();
    this.masthead.setActive(null);
    this.setPhase('swap');
    this.solver.notePose('swapIntro');
    this.masthead.hold('label', true);
    this.setCorner('menu');
    return this.slate.finalSwap({
      collapseTo: () => this.masthead.rectOf('label'),
      onLeft: () => {
        // §2: the rail label is written only once the plate has left
        const gs = this.gs;
        if (this.inMatch && gs?.phase === 'FINAL_SWAP') {
          const p = this.swapState?.p ?? gs.swapTurn;
          this.masthead.setLabel('SCAMBIO FINALE', p, gs.player(p).name);
        }
        this.masthead.hold('label', false);
      },
    });
  }

  swapPrompt(p: PlayerId, gs: GameState, who: 'human' | 'cpu' | 'remote'): void {
    this.gs = gs;
    this.swapState = { p, who, picks: [], level: who === 'human' ? hint('swap') : 0 };
    this.update(gs);
    this.masthead.setActive(p);
    this.masthead.setLabel('SCAMBIO FINALE', p, gs.player(p).name);
    this.setPhase('swap', { player: p });
    this.renderSwap();
    this.setCorner('menu');
  }

  swapPicks(p: PlayerId, picks: number[], gs: GameState): void {
    this.gs = gs;
    const s = this.swapState;
    if (!s || s.p !== p) return;
    s.picks = [...picks];
    this.renderSwap();
  }

  swapped(p: PlayerId, a: number, b: number, gs: GameState): void {
    this.gs = gs;
    const s = this.swapState;
    if (s && s.p === p) {
      if (s.who === 'human') consume('swap');
      s.picks = [];
    }
    void this.scheda.swapped(a, b, swapCols(p, [], gs));
    this.scheda.setPrompt(swappedPrompt(a, b));
    this.scheda.setActions(NO_ACTIONS);
    const name = gs.player(p).name;
    const word = (i: number): string => CATEGORY_WORDS[i] ?? '';
    // ⇄ is a glyph component, never a character (§5: the font subsets lack it)
    this.ticker.push({ content: fragment(`${name} · `, strong('SCAMBIO'), ` ${word(a)} `, g('swap', 'e'), ` ${word(b)}`), side: p });
    this.live.polite(`${name} scambia ${categorySentence(a)} e ${categorySentence(b)}.`);
    this.update(gs);
  }

  swapPassed(p: PlayerId, gs: GameState): void {
    this.gs = gs;
    const s = this.swapState;
    if (s && s.p === p && s.who === 'human') consume('swap');
    this.scheda.setPrompt(passedPrompt());
    this.scheda.setActions(NO_ACTIONS);
    const name = gs.player(p).name;
    this.ticker.push({ content: fragment(`${name} · `, strong('PASSA')), side: p });
    this.live.polite(`${name} passa.`);
    this.update(gs);
  }

  /* ──────────────────────────────────────────────────────────────
     Showdown
     ────────────────────────────────────────────────────────────── */
  showdownStart(gs: GameState): void {
    this.gs = gs;
    this.showdownRan = true;
    this.curRound = null;
    this.shownRounds = gs.rounds.length;
    this.scheda.hide();
    this.draft = null;
    this.swapState = null;
    this.lastPlaceCols = null;
    this.masthead.setLabel(null);
    this.masthead.setActive(null);
    this.masthead.mode('showdown');
    this.setPhase('showdown');
    this.solver.notePose('showdownStart');
    this.update(gs);
    this.setCorner('menu');
  }

  showdownIntro(): Promise<void> {
    return this.slate.showdown(this.gs?.maxPoints ?? CATEGORIES.length);
  }

  roundPlate(index: number, _code: string, _label: string): Promise<void> {
    this.curRound = index;
    const gs = this.gs;
    if (gs) this.update(gs);
    this.attached?.table.highlightCategory(index);
    this.audio.play('ui_click', { volume: 0.6, rate: 0.9 });
    return this.slate.round({
      index,
      word: CATEGORY_WORDS[index] ?? '',
      desc: CATEGORIES[index]?.blurb ?? '',
      x2: gs ? roundPoints(index, gs.modifier) === 2 : false,
      of: CATEGORIES.length,
    });
  }

  setDuelAnchors(a: THREE.Vector3, b: THREE.Vector3): void {
    this.duel.setDuelAnchors(a, b);
  }

  duelCount(r: RoundResult, onPart: (side: PlayerId, part: 'synergy' | 'captain' | 'modifier') => void): Promise<void> {
    return this.duel.duelCount(r, onPart);
  }

  duelOutcome(r: RoundResult): void {
    this.duel.duelOutcome(r);
    const gs = this.gs;
    if (!gs) return;
    const k = gs.rounds.indexOf(r);
    this.shownRounds = Math.max(this.shownRounds, k >= 0 ? k + 1 : r.index + 1);
    this.update(gs);
    this.live.polite(roundAnnouncement(r, playerNames(gs), this.shownScore(gs)));
  }

  clearDuel(): void {
    this.duel.clearDuel();
    void this.slate.clear();
    if (this.curRound !== null && this.curRound >= CATEGORIES.length - 1) this.attached?.table.highlightCategory(null);
    this.curRound = null;
  }

  suddenDeathIntro(): Promise<void> {
    this.curRound = null;
    this.attached?.table.highlightCategory(null);
    return this.slate.suddenDeath();
  }

  suddenDeathCount(r: SuddenDeathResult): Promise<void> {
    return this.duel.suddenDeathCount(r);
  }

  suddenDeathOutcome(r: SuddenDeathResult): void {
    this.duel.suddenDeathOutcome(r);
    const gs = this.gs;
    if (gs) this.live.polite(`Sudden death: vince ${gs.player(r.winner).name}.`);
  }

  /* ──────────────────────────────────────────────────────────────
     Victory
     ────────────────────────────────────────────────────────────── */
  victory(s: MatchSummary, gs: GameState): void {
    this.gs = gs;
    this.shownRounds = gs.rounds.length;
    this.curRound = null;
    this.attached?.table.highlightCategory(null);
    this.update(gs);
    this.scheda.hide();
    this.draft = null;
    this.swapState = null;
    this.lastPlaceCols = null;
    this.clearEcho();
    this.cinema = false;
    this.teamSheet.toggle(false);
    this.masthead.show(false);
    this.netLine.suppressLeft = true;
    this.setPhase('victory');
    this.solver.notePose('victory');
    const v = victoryInfo(s, gs);
    // a restored VICTORY has no LED wave to wait for
    this.victoryBoard.show(v, this.showdownRan ? {} : { footDelay: 0 });
    this.live.polite(victoryAnnouncement(v));
    this.setCorner(null);
    this.syncTeam();
  }

  rematchState(st: { mine: boolean; theirs: boolean; left: boolean; name: string }): void {
    this.victoryBoard.rematch(rematchInfo(st));
  }

  /* ──────────────────────────────────────────────────────────────
     Online
     ────────────────────────────────────────────────────────────── */
  setOnline(room: string | null): void {
    this.onlineRoom = room;
    if (room === null) {
      this.localSeat = null;
      this.netLine.clear();
    }
  }

  netStatus(text: string, tone: 'ok' | 'warn' | 'bad', side?: 'me' | 'opp'): void {
    this.netLine.set(text, tone, side);
  }

  notice(title: string, body: string, action: string, onAction: () => void): void {
    void this.sheet.notice({ title, body, action }, onAction);
  }

  /* ──────────────────────────────────────────────────────────────
     Archive gallery
     ────────────────────────────────────────────────────────────── */
  galleryShift(): number {
    return this.gallery.shift();
  }

  openGallery(): void {
    this.hideMatch();
    this.titleMenu.hide();
    this.rotateHint.off();
    this.inGallery = true;
    this.ticker.setPlace('band');
    this.setPhase('gallery');
    this.solver.notePose('openGallery');
    // with a rig the solver follows `rig.lensShift` (the director sets it from `galleryShift()`)
    this.solver.setLensShift(this.attached ? null : this.gallery.shift());
    this.gallery.open({ focus: this.titleMenu.lastVia === 'key' });
    this.setCorner(null);
  }

  closeGallery(): void {
    this.inGallery = false;
    this.gallery.close();
    void this.mythic.hide();
    this.mythic.setOffsetLeft(null);
    this.solver.setLensShift(null);
  }

  galleryPlaying(c: CharacterEntry): void {
    this.revealed = c;
    this.gallery.playing(c.id);
    this.mythic.setOffsetLeft(this.gallery.panelRight());
  }

  /** Per frame: the duel plates follow their 3D anchors (transform writes only). */
  frame(camera: THREE.PerspectiveCamera): void {
    this.duel.frame(camera);
  }

  /* ──────────────────────────────────────────────────────────────
     Internals
     ────────────────────────────────────────────────────────────── */
  /** Leave the match screen: nothing of it survives (duels hidden, stamps removed, sheets and Squadra closed). */
  private hideMatch(): void {
    this.inMatch = false;
    this.cinema = false;
    this.paused = false;
    this.sheet.close();
    this.banner.finish();
    this.slate.skip();
    void this.slate.clear();
    void this.mythic.hide();
    this.mythic.setOffsetLeft(null);
    this.targa.finish();
    this.duel.clear();
    this.scheda.hide();
    this.draft = null;
    this.swapState = null;
    this.lastPlaceCols = null;
    this.revealed = null;
    this.turnHeld = Promise.resolve();
    this.teamSheet.toggle(false);
    this.teamSheet.setAvailable(false);
    this.suspendReasons.clear();
    this.victoryBoard.hide(true);
    this.masthead.show(false, true);
    this.masthead.setLabel(null);
    this.masthead.setFallback(null);
    this.masthead.hold('label', false);
    this.masthead.hold('mod', false);
    this.masthead.setActive(null);
    // no tick stays «now» (its pulse would run on behind the title, §7.4)
    this.masthead.setProgress(0, DRAFT_PICKS, 0, false);
    this.ticker.clear();
    this.ticker.setBusy(false);
    this.netLine.suppressLeft = false;
    this.netLine.quiet = false;
    // online the net line belongs to the session (the director writes it before matchStart)
    if (this.onlineRoom === null) this.netLine.clear();
    this.clearEcho();
    const table = this.attached?.table;
    table?.highlightCategory(null);
    table?.setSideLabels(null);
    this.setCorner(null);
    this.softReleased = false;
    this.solver.releaseSoft(false);
    this.curRound = null;
    this.shownRounds = 0;
    this.showdownRan = false;
  }

  private click(): void {
    this.audio.play('ui_click', { volume: 0.75 });
  }

  /** Who decides for `p`, as this screen sees it. */
  private whoOf(p: PlayerId, gs: GameState): SchedaWho {
    if (gs.mode === 'online' && this.seat !== null && p !== this.seat) return 'remote';
    return gs.player(p).isCpu ? 'cpu' : 'human';
  }

  private renderDraft(who: SchedaWho): void {
    const d = this.draft;
    const gs = this.gs;
    if (!d || !gs) return;
    const id = identityOf(d.c, d.p, gs);
    if (who === 'human') {
      const canReroll = gs.canReroll(d.p);
      const pick = placePromptPick(d.c, { place: hint('place'), reroll: hint('reroll') }, canReroll);
      d.hint = pick.hint;
      const cols = placeCols(d.c, d.p, d.previews, gs, 'decide');
      this.lastPlaceCols = cols;
      this.scheda.place(id, cols, pick.prompt, placeActions(canReroll));
    } else {
      d.hint = null;
      this.clearEcho();
      const cols = placeCols(d.c, d.p, d.previews, gs, 'watch');
      this.lastPlaceCols = cols;
      const prompt = who === 'cpu' ? cpuThinkingPrompt(d.p) : remoteThinkingPrompt(d.p, gs.player(d.p).name);
      this.scheda.place(id, cols, prompt, NO_ACTIONS);
    }
    this.reSuspend();
  }

  private renderSwap(): void {
    const s = this.swapState;
    const gs = this.gs;
    if (!s || !gs) return;
    const human = s.who === 'human';
    const pick = swapPromptPick(s.who, s.p, gs.player(s.p).name, s.picks.length, { swap: s.level });
    this.scheda.swap(swapCols(s.p, s.picks, gs), swapHead(s.picks), pick.prompt, human ? swapActions(s.picks.length) : NO_ACTIONS, {
      side: s.p,
      note: human ? captainNote(s.level) : null,
    });
    this.reSuspend();
  }

  /** Score as shown: the rounds already staged (the director scores a round before its duel), final in VICTORY. */
  private shownScore(gs: GameState): [number, number] {
    if (gs.phase === 'VICTORY') return [gs.players[0].score, gs.players[1].score];
    const out: [number, number] = [0, 0];
    for (const r of gs.rounds.slice(0, this.shownRounds)) if (r.winner !== null) out[r.winner] += r.points;
    return out;
  }

  private roundCells(gs: GameState): RoundCell[] {
    const cells: RoundCell[] = CATEGORIES.map((_, i) => ({ word: CATEGORY_WORDS[i] ?? '' }));
    const rounds = gs.phase === 'VICTORY' ? gs.rounds : gs.rounds.slice(0, this.shownRounds);
    for (const r of rounds) {
      const cell = cells[r.index];
      if (!cell) continue;
      cell.winner = r.winner;
      cell.totals = [r.lines[0].total, r.lines[1].total];
    }
    return cells;
  }

  /** Mythic cinema (§1): the Masthead, the Scheda, the ticker and the net line step aside. */
  private enterCinema(): void {
    if (this.cinema) return;
    this.cinema = true;
    this.masthead.show(false);
    this.scheda.hide();
    this.ticker.setBusy(true);
    this.netLine.quiet = true;
    this.teamSheet.toggle(false);
    this.syncTeam();
  }

  /** K-L corner: what it says now (a switch still waiting for the camera is dropped). */
  private setCorner(kind: 'menu' | 'skip' | null): void {
    this.cornerWait?.();
    this.cornerWait = null;
    this.corner.set(kind);
  }

  private exitCinema(): void {
    if (!this.cinema) return;
    this.cinema = false;
    if (this.inMatch && this.phase !== 'victory') this.masthead.show(true);
    this.netLine.quiet = false;
    this.syncTeam();
  }

  /** Squadra · S only in DRAFT_*, FINAL_SWAP, SHOWDOWN, SUDDEN_DEATH; never in the cinema or the victory. */
  private syncTeam(): void {
    const gs = this.gs;
    const on = this.inMatch && !this.cinema && !!gs && SQUADRA.has(gs.phase) && this.phase !== 'victory';
    this.teamSheet.setAvailable(on);
  }

  private setPhase(phase: HudPhase, ctx?: ZoneContext): void {
    if (phase !== this.phase) this.softReleased = false;
    this.phase = phase;
    this.phaseCtx = ctx;
    if (!this.paused) this.solver.setPhase(phase, ctx);
  }

  private onSheet(kind: SheetKind | null): void {
    const blocking = kind === 'pause' || kind === 'notice';
    this.setSuspend('sheet', blocking);
    if (blocking && !this.paused) {
      this.paused = true;
      this.solver.setPhase('pause');
    } else if (!blocking && this.paused) {
      this.paused = false;
      this.solver.setPhase(this.phase, this.phaseCtx);
      if (this.softReleased) this.solver.releaseSoft(true);
    }
  }

  private setSuspend(reason: SuspendReason, on: boolean): void {
    if (on) this.suspendReasons.add(reason);
    else this.suspendReasons.delete(reason);
    this.scheda.suspend(this.suspendReasons.size > 0);
  }

  /** A new Scheda card enters even while suspended: keep it off screen until the band / sheet closes. */
  private reSuspend(): void {
    if (this.suspendReasons.size > 0) this.scheda.suspend(true);
  }

  /** Real areas (px²) of the Masthead (seats + rail), the low corners and the net line, for the Scheda's density budget. */
  private usedAreas(): { mast: number; corners: number; net: number } {
    const area = (el: Element | null | undefined, on: boolean): number => {
      if (!el || !on) return 0;
      const r = el.getBoundingClientRect();
      return r.width * r.height;
    };
    return {
      mast: this.masthead?.occupiedArea() ?? 0,
      corners: area(this.audioCtl?.root, true) + area(this.corner?.root, this.corner?.current != null),
      net: area(this.netLine?.root, !!this.netLine?.visible),
    };
  }

  /** ?diegetic=wells: the projected total of the hovered free slot, echoed in its well on the table. */
  private setEchoAt(i: number | null): void {
    const table = this.attached?.table;
    if (!this.echoOn || !table?.setEcho) return;
    if (this.echo) {
      table.setEcho(this.echo.p, this.echo.slot, null);
      this.echo = null;
    }
    const d = this.draft;
    const col = i === null ? null : this.lastPlaceCols?.[i];
    if (!d || i === null || !col || col.state !== 'free') return;
    table.setEcho(d.p, i, String(col.total));
    this.echo = { p: d.p, slot: i };
  }

  private clearEcho(): void {
    this.setEchoAt(null);
  }

  /** An entrance runs (Scheda reveal line, mythic cinema, gallery playback): Enter / Space go to the director's skip. */
  private entranceOn(): boolean {
    return (this.inMatch && (this.cinema || this.scheda.mode === 'reveal')) || this.gallery.entrancePlaying;
  }

  /**
   * §8.3 keyboard routing (bubble, on #hud). During an entrance Enter / Space only lose their native activation and
   * propagate (the director skips). Otherwise they stop at an HUD button (its own armed activation acts alone),
   * except on the Scheda columns, which route themselves (swap: Enter propagates to confirm the swap once).
   */
  private readonly onKey = (e: KeyboardEvent): void => {
    if (!isActivationKey(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (isTextField(e.target)) return;
    if (this.entranceOn()) {
      e.preventDefault();
      return;
    }
    if (e.type !== 'keydown') return;
    const btn = e.target instanceof Element ? e.target.closest('button') : null;
    if (!btn || !this.host.contains(btn)) return;
    if (btn.classList.contains('va-stat') && this.scheda.el.contains(btn)) return;
    e.stopPropagation();
  };

  /** Hover tick on HUD buttons (the Scheda columns sound through the director's 3D hover). */
  private readonly onHover = (e: MouseEvent): void => {
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    if (b && b !== this.lastHoverBtn && !b.disabled && b.getAttribute('aria-disabled') !== 'true' && !b.classList.contains('va-stat'))
      this.audio.play('ui_hover', { volume: 0.35 });
    this.lastHoverBtn = b;
  };
}
