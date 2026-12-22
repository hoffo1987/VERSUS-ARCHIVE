import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { formFactor, onFormFactor } from '../engine/formFactor';
import type { RendererManager } from '../engine/RendererManager';
import type { SceneManager, SlotAnchor } from '../engine/SceneManager';
import type { SlabFactory, Slab } from '../engine/SlabFactory';
import type { AudioManager } from '../engine/AudioManager';
import type { MusicManager } from '../engine/MusicManager';
import {
  PEDESTAL,
  PLAYER_COLORS,
  PRESENT_BOB,
  PRESENT_LEAN,
  PRESENT_SCALE,
  presentationPose,
  pedestalAnchor,
  slotCenter,
  tablePan,
  type PlayerId,
} from '../engine/layout';
import { ROSTER, getCharacter, type CharacterEntry } from '../data/roster';
import type { VFXManager } from '../vfx/VFXManager';
import { EntranceDirector } from '../vfx/EntranceDirector';
import type { HUDController } from '../ui/HUDController';
import { isCalm } from '../ui/hud/motion';
import { isUnsealed } from './archiveRecord';
import { GalleryMotion } from './GalleryMotion';
import { GameState } from './GameState';
import { CpuOpponent, previewLine } from './CpuOpponent';
import { SynergyEngine } from './SynergyEngine';
import { Showdown } from './Showdown';
import { InspectController } from './InspectController';
import { MODIFIERS } from './rules';
import { RARITY } from '../config/rarity';
import { mulberry32, randomSeed } from './pool';
import type { Figure } from '../vfx/cards/Breakout';
import { flyCard } from '../vfx/cards/fly';
import { swallowCard } from '../vfx/cards/reroll';
import { swapCards } from '../vfx/cards/swap';
import { ejectSlab, flyToSlot, hopSlab, killSlabTweens, landingFx, snapToSlot, wait } from './tableFx';
import { landingAccent } from './strikeStyles';
import { TitleAttract } from './attract';
import { VaultTour } from './VaultTour';
import { Lockstep, contentHash, stateHash } from './lockstep';
import { onlineError, OnlineSession, type ActEntry } from '../net/OnlineSession';
import type { SeatTicket } from '../net/RelayClient';
import type { GameAction } from '../net/protocol';
import type { LocalMatch } from '../ui/hud/MatchSetup';
import { roomLink } from '../ui/OnlineLobby';
import type { ModeApp } from '../ui/modes/ModeApp';
import type { MatchMode, PlacementDecision, StatLine, SwapDecision } from './types';

export interface DirectorDeps {
  rm: RendererManager;
  sm: SceneManager;
  vfx: VFXManager;
  audio: AudioManager;
  music?: MusicManager;
  factory: SlabFactory;
  entrance: EntranceDirector;
  hud: HUDController;
}

export interface SlotPreview {
  slot: number;
  line: StatLine;
  synergyDelta: number;
}

type InputMode =
  | { kind: 'none' }
  | { kind: 'place'; player: PlayerId; resolve: (d: PlacementDecision) => void; reject: (e: unknown) => void }
  | { kind: 'swap'; player: PlayerId; picks: number[]; resolve: (d: SwapDecision) => void; reject: (e: unknown) => void };

class Cancelled extends Error {
  constructor() {
    super('cancelled');
  }
}

/** Seconds until most of the archive has gone down the pedestal at the start of a match. */
const POURED = 1.25;
/** How far somebody in a slab turns their head to keep looking at who is holding it, when it is seen edge-on. */
const KEEP_EYES = 1.4;

const emptyRow = (): (Slab | null)[] => [null, null, null, null, null, null, null];
/** The six specimens that table-wide effects can shake in the archive. */
export const GALLERY_PROPS = ROSTER.filter((_, i) => i % 23 === 5).slice(0, 6);

/** An online room being played on this screen. */
interface OnlineRun {
  net: OnlineSession;
  lock: Lockstep;
  seat: PlayerId;
  /** this screen's action on its way to the log (it applies only when it comes back) */
  pending: { cid: string; a: GameAction } | null;
  /** the relay refused `pending` (another action landed first): send it again */
  nacked: boolean;
  oppOnline: boolean;
  /** the two screens reported different states: the match is no longer trustworthy */
  desync: boolean;
  offs: (() => void)[];
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/**
 * Orchestrates a whole match on the Monolith Table: drives the GameState from player
 * input / CPU decisions and stages every step (reveals, flights, rerolls, swaps,
 * synergy filaments, showdown, victory) with camera, light, SFX and HUD.
 */
export class MatchDirector {
  readonly gs = new GameState();
  readonly synergy: SynergyEngine;
  /** a slab held up to the camera: free look / rotate (right-click or I on a slab, the gallery's Ispeziona) */
  readonly inspect: InspectController;
  readonly slabs: [(Slab | null)[], (Slab | null)[]] = [emptyRow(), emptyRow()];
  private showdown: Showdown;
  private readonly d: DirectorDeps;
  private cpu: [CpuOpponent, CpuOpponent];
  private pedestalSlab: Slab | null = null;
  /** The archive shuffles between two draws: the next card waits for the end of it. */
  private riffle: Promise<void> | null = null;
  private readonly attract: TitleAttract;
  private tour: VaultTour | null = null;
  private readonly galleryMotion: GalleryMotion;
  private galleryProps: Slab[] = [];
  private session = 0;
  formats: ModeApp | null = null;
  private input: InputMode = { kind: 'none' };
  private hovered: SlotAnchor | null = null;
  /** The hover comes from a dossier column (pointer over the HUD, not over the canvas). */
  private hudHover = false;
  private canvas: HTMLCanvasElement | null = null;
  private readonly pickRay = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2(-10, -10);
  /** The same over the whole page, prints and keys included: what those who lean out of a slab look at. */
  private readonly gaze = new THREE.Vector2();
  private readonly face = new THREE.Vector3();
  private pointerActive = false;
  /** The last aim came from a touch tap: it picks on click but never drives the per-frame hover. */
  private touchAim = false;
  private idleTween: gsap.core.Animation | null = null;
  /** Where the pointer is on the table's top this frame (null: off it), and when the table was last rapped. */
  private readonly tablePoint = new THREE.Vector3();
  private lastKnock = 0;
  private clock = 0;
  private lastMode: MatchMode = 'cpu';
  private inGallery = false;
  private galleryBusy = false;
  /** The pause / quit dialog is open (Esc or the HUD's menu button): a second request is ignored. */
  private pauseOpen = false;
  /** Seconds the CPU "thinks" are multiplied by this (autoplay runs faster). */
  cpuPace = 1;
  /** Autoplay: skip each entrance shortly after it starts. */
  autoSkipEntrances = false;
  /** Autoplay settings (?autoplay&speed=N&skip): applied to CPU-vs-CPU demo matches only. */
  demo = { speed: 1, skip: false };
  /** Phase log (tests / debugging). */
  readonly phaseLog: string[] = [];
  /** ?netbot: online, the CPU plays this screen's seat (two-browser tests) */
  netBot = false;
  private online: OnlineRun | null = null;
  /** online room being opened / joined / resumed from the lobby (not playing yet) */
  private lobbyNet: OnlineSession | null = null;
  private stopVote?: () => void;
  private preInspectCharId: string | null = null;
  /** The slab held up to the lens whose character came out only for that. */
  private visitor: Slab | null = null;

  constructor(d: DirectorDeps) {
    this.d = d;
    this.inspect = new InspectController(d.sm, d.rm.canvas, d.audio, (on) => d.rm.setFocus(on));
    this.inspect.onChange = (slab) => {
      if (slab) {
        this.greet(slab);
        this.preInspectCharId = d.music?.currentCharacterId ?? null;
        d.music?.playCharacter(slab.spec.id);
        d.hud.inspectOpen({ name: slab.spec.name, short: slab.spec.short, series: slab.spec.series, rarity: slab.spec.rarity, serial: slab.spec.serial });
      } else {
        if (this.visitor) void d.vfx.figures?.of(this.visitor)?.back(0.3);
        this.visitor = null;
        d.hud.inspectClose();
        if (this.inGallery) this.sm.rig.lensShift = d.hud.galleryShift();
        if (this.gs.phase === 'DRAFT_PLACE' && this.pedestalSlab) {
          if (d.music?.currentCharacterId !== this.pedestalSlab.spec.id) {
            d.music?.playCharacter(this.pedestalSlab.spec.id);
          }
        } else if (this.inGallery && this.preInspectCharId && d.music?.currentCharacterId !== this.preInspectCharId) {
          d.music?.playCharacter(this.preInspectCharId);
        } else if (!this.inGallery && this.preInspectCharId === null) {
          d.music?.stopCharacter(0.55);
        }
        this.preInspectCharId = null;
      }
    };
    this.inspect.onReturn = (slab) => {
      // The device may have rotated while inspecting either a slot or the pedestal.
      if (this.inGallery) this.sm.rig.lensShift = d.hud.galleryShift();
      if (!this.pedestalSlab || this.input.kind !== 'place') return;
      this.poseDraftSlab(this.pedestalSlab, null, 0.3);
      if (slab === this.pedestalSlab) this.bobPedestal(slab, 0);
    };
    d.hud.inspectUi.onAction = (a) => {
      if (a === 'close') void this.inspect.close();
      else if (a === 'flip') this.inspect.flip();
      else this.inspect.reset();
    };
    // the gallery panel is sized from the UI scale: re-centre the pedestal beside it on resize
    d.rm.onResize(() => {
      // Entering inspection also resizes the render target. Keep the held slab centred.
      if (this.inGallery && !this.inspect.active) this.sm.rig.lensShift = d.hud.galleryShift();
    });
    onFormFactor(() => {
      if (this.gs.phase === 'DRAFT_PLACE' && this.pedestalSlab && !this.inspect.active && !d.entrance.active) {
        this.poseDraftSlab(this.pedestalSlab, this.hovered, 0.35);
      }
    });
    this.synergy = new SynergyEngine(d.sm.fxRoot, d.audio);
    this.showdown = new Showdown(d.vfx, d.hud, this.synergy, this.slabs);
    this.attract = new TitleAttract(d.sm, d.vfx, d.factory);
    this.attract.flock = d.vfx.flock;
    this.galleryMotion = new GalleryMotion(d.vfx);
    this.synergy.onLinkUp = (player, a, b, color) => this.linkUpFx(player, a, b, color);
    const rng = mulberry32(randomSeed());
    this.cpu = [new CpuOpponent(rng, 0.8), new CpuOpponent(rng, 0.84)];
    this.gs.on((e) => {
      if (e.type === 'phase') this.phaseLog.push(e.phase);
    });
    d.hud.lobby.handlers = {
      preview: hero => this.attract.spotlight(hero),
      restore: () => this.attract.restoreProgramme(),
      local: game => {
        if (game.options) void this.openFormats(game);
        else void this.startMatch(game.bots.includes(1) ? 'cpu' : 'pvp', { names: [game.names[0]!, game.names[1]!] });
      },
      propose: config => this.lobbyNet?.previewRules(config),
      restart: config => this.lobbyNet?.selectRules(config),
      create: (name, config) => this.connectLobby(OnlineSession.create(name, contentHash(), {}, config), 'apertura della stanza…'),
      join: (code, name) => this.connectLobby(OnlineSession.join(code, name, contentHash()), `ingresso nella stanza ${code}…`),
      cancel: () => {
        this.dropLobby();
        d.hud.lobby.open();
      },
      back: () => {
        this.dropLobby();
        d.hud.lobby.close();
      },
    };
    d.hud.handlers = {
      start: (mode) => void this.startMatch(mode),
      formats: () => d.hud.lobby.open({ local: true }),
      register: () => this.formats?.book(),
      online: () => this.openOnline(),
      vault: () => this.openVault(),
      gallery: () => this.openGallery(),
      galleryClose: () => this.toTitle(),
      galleryPlay: (id, dir) => void this.playGallery(id, dir),
      galleryInspect: () => this.tryInspect(false),
      reroll: () => this.requestReroll(),
      swapConfirm: () => this.confirmSwap(),
      swapPass: () => this.passSwap(),
      // rematch: the winner draws first, so the loser gets the last word in the final swap
      rematch: () => {
        if (this.formats) return this.formats.rematch();
        if (this.online) {
          this.voteRematch();
          return;
        }
        // ignore a double click: the first one already left VICTORY synchronously
        if (this.gs.phase !== 'VICTORY' || !this.gs.summary) return;
        void this.startMatch(this.lastMode, { first: this.gs.summary.winner, names: [this.gs.player(0).name, this.gs.player(1).name] });
      },
      title: () => this.toTitle(),
      quit: () => this.toTitle(),
      slotKey: (i) => this.slotKey(i),
      slotHover: (i) => this.hoverFromHud(i),
      // the HUD's menu button opens the same dialog as Esc (touch screens have no Esc)
      pause: (settings) => this.openPause(settings),
    };
  }

  private get sm(): SceneManager {
    return this.d.sm;
  }

  /** Whoever leans out of the slab on the pedestal. */
  private get figure(): Figure | null {
    return (this.pedestalSlab && this.d.vfx.figures?.of(this.pedestalSlab)) ?? null;
  }

  /* ──────────────────────────────────────────────────────────────
     Input
     ────────────────────────────────────────────────────────────── */
  bindInput(canvas: HTMLCanvasElement): void {
    this.canvas = canvas;
    const aim = (e: PointerEvent): void => {
      const r = canvas.getBoundingClientRect();
      this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      this.pointerActive = true;
      this.touchAim = e.pointerType === 'touch';
      this.hudHover = false;
    };
    canvas.addEventListener('pointermove', aim);
    window.addEventListener('pointermove', (e) => {
      if (e.pointerType !== 'touch') this.gaze.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2);
    }, { passive: true });
    // touch has no hover: aim on press, and keep the aim through the lift (pointerleave fires before click)
    canvas.addEventListener('pointerdown', aim);
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      this.ndc.set(-10, -10);
      this.pointerActive = false;
    });
    // touch: a long press holds the slab under the finger up to the camera (iOS Safari has no long-press
    // contextmenu; on Android this lands first and the contextmenu below finds the slab already held)
    let press: { id: number; x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null;
    let swallowClick = false;
    const cancelPress = (): void => {
      if (press) clearTimeout(press.timer);
      press = null;
    };
    canvas.addEventListener('pointerdown', (e) => {
      cancelPress();
      swallowClick = false;
      if (e.pointerType !== 'touch' || !e.isPrimary || this.inspect.active) return;
      const start = e;
      press = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        timer: setTimeout(() => {
          press = null;
          if (this.inspect.active || !this.canInspect()) return;
          aim(start);
          this.tryInspect(true);
          if (this.inspect.active) {
            swallowClick = true;
            navigator.vibrate?.(12);
          }
        }, 430),
      };
    });
    canvas.addEventListener('pointermove', (e) => {
      if (press && e.pointerId === press.id && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 12) cancelPress();
    });
    canvas.addEventListener('pointerup', cancelPress);
    canvas.addEventListener('pointercancel', cancelPress);
    canvas.addEventListener('click', () => {
      if (swallowClick) {
        swallowClick = false;
        return;
      }
      this.onCanvasClick();
    });
    // right-click on a slab: hold it up to the camera (while held, the controller owns the right button: pan)
    canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (this.inspect.active) return;
      aim(e as PointerEvent);
      this.tryInspect(true);
    });
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  private onCanvasClick(): void {
    if (this.inspect.active) return;
    const active = this.d.entrance.active;
    if (active) {
      active.skip();
      return;
    }
    if (this.showdown.skip() || this.formats?.skipOne()) return;
    // act on what is under the cursor now, not on last frame's hover (fast flick + click)
    if (this.pointerActive) this.syncHover();
    if (this.input.kind === 'place' && this.hovered) {
      const slot = this.hovered.index;
      this.d.audio.play('ui_click', { volume: 0.8 });
      this.resolvePlacement({ kind: 'place', slot });
    } else if (this.input.kind === 'swap' && this.hovered) {
      this.toggleSwapPick(this.hovered.index);
    } else if (this.input.kind === 'place') {
      const p = this.input.player;
      const h = this.sm.pickSlot(this.ndc);
      if (h && h.player === p && this.gs.player(p).team[h.index]) this.nudgeTaken(p, h.index);
      else this.touchTable();
    } else this.touchTable();
  }

  /**
   * A click on the table that asks for nothing: on the pedestal it spins the rings; anywhere else on the top it
   * is a knock, a ring of light runs out from it and the slabs near it jump.
   */
  private touchTable(): void {
    if (this.pauseOpen || this.inGallery || !this.pointerActive) return;
    // only while nothing is being staged: on the title, or while a player is choosing
    if (this.input.kind === 'none' && this.gs.phase !== 'TITLE') return;
    if (!this.sm.pointAt(this.ndc, 0, this.tablePoint)) return;
    if (this.clock - this.lastKnock < 0.16) return;
    this.lastKnock = this.clock;
    const at = this.tablePoint;
    const pan = tablePan(at.x);
    if (Math.hypot(at.x - PEDESTAL.x, at.z - PEDESTAL.z) < PEDESTAL.baseR) {
      this.sm.pedestal.kick(7, 1.6);
      this.d.audio.play('stat_tick', { volume: 0.4, rate: 0.62, pan });
      this.d.audio.play('stat_tick', { volume: 0.26, rate: 0.84, pan, delay: 0.07 });
      return;
    }
    this.d.audio.play('ui_click', { volume: 0.32, rate: 0.55, pan });
    this.sm.wave(at.x, at.z, '#FFE9CF', 0.5, 3.4);
    for (const row of this.slabs) {
      for (const s of row) {
        // (only those lying in their docks)
        if (!s || s.group.position.y > 0.09) continue;
        const d = Math.hypot(s.group.position.x - at.x, s.group.position.z - at.z);
        if (d < 2.4) hopSlab(s, 0.016 * (1 - d / 2.6), d * 0.035, at);
      }
    }
  }

  private onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || this.pauseOpen) return;
    // text fields own their keys; the volume slider must not swallow the hotkeys
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'm') {
      if (!e.repeat) this.d.audio.toggleMute();
      return;
    }
    if (this.d.hud.lobby.isOpen) {
      this.d.hud.lobby.handleKey(e);
      return;
    }
    if (this.formats || this.tour) return;
    // a slab is held up to the camera: it owns the keys (Esc / I put it back); only the mute stays reachable
    if (this.inspect.active) {
      if (!e.repeat || k.startsWith('arrow') || k === '+' || k === '-' || k === '=') this.inspect.handleKey(e);
      return;
    }
    // a key held down acts once: its auto-repeat never reaches the next decision, the next entrance or the other
    // seat's turn (§8.3 «armatura», §11.12); Esc is safe (the pause opens once and ignores repeats itself)
    if (e.repeat && k !== 'escape') return;
    if (k === ' ' || k === 'enter') {
      const active = this.d.entrance.active;
      if (active) {
        e.preventDefault();
        active.skip();
        return;
      }
      if (this.showdown.skip()) {
        e.preventDefault();
        return;
      }
      if (k === 'enter' && this.input.kind === 'swap') {
        e.preventDefault();
        this.confirmSwap();
      }
      return;
    }
    if (k === 'escape') {
      if (this.inGallery) this.toTitle();
      else this.openPause();
      return;
    }
    if (k === 'i') {
      this.tryInspect(true);
      return;
    }
    if (k === 'r') {
      this.requestReroll();
      return;
    }
    if (k === 'p' && this.input.kind === 'swap') {
      this.passSwap();
      return;
    }
    const n = Number(k);
    if (n >= 1 && n <= 7) this.slotKey(n - 1);
  }

  /**
   * Esc in a match (or the HUD's menu button): the quit dialog doubles as a pause, so choreography, CPU and
   * showdown freeze until it closes. Ignored on the title and while the dialog is already open.
   */
  private openPause(settings = false): void {
    if (this.inGallery || this.gs.phase === 'TITLE' || this.pauseOpen) return;
    this.pauseOpen = true;
    this.d.audio.setPaused(true);
    if (!settings) this.d.audio.play('ui_panel_open', { volume: 0.75 });
    const scale = gsap.globalTimeline.timeScale();
    gsap.globalTimeline.timeScale(0);
    const format = this.formats;
    void this.d.hud.confirmQuit(settings, format?.pause()).then((yes) => {
      this.pauseOpen = false;
      this.d.audio.setPaused(false);
      if (!yes && !settings) this.d.audio.play('ui_panel_close', { volume: 0.75 });
      if (gsap.globalTimeline.timeScale() === 0) gsap.globalTimeline.timeScale(scale);
      if (yes) this.toTitle();
      else if (format && format === this.formats) format.resume();
    });
  }

  private slotKey(i: number): void {
    if (this.d.entrance.active) return;
    if (this.input.kind === 'place') {
      const p = this.input.player;
      if (this.gs.player(p).team[i]) {
        this.nudgeTaken(p, i);
        return;
      }
      this.d.audio.play('ui_click', { volume: 0.8 });
      this.resolvePlacement({ kind: 'place', slot: i });
    } else if (this.input.kind === 'swap') {
      this.toggleSwapPick(i);
    }
  }

  /** Occupied slot picked (key or click): its slab shakes its head, the LED blinks, nothing is placed. */
  private nudgeTaken(p: PlayerId, i: number): void {
    const s = this.slabs[p][i];
    if (!s) return;
    this.d.audio.play('ui_denied', { volume: 0.85 });
    gsap.fromTo(s.body.rotation, { z: 0.08 }, { z: 0, duration: 0.5, ease: 'elastic.out(1.1, 0.25)', overwrite: 'auto' });
    this.sm.slots[p][i]!.flashLed(5, 0.4);
  }

  /** A dossier column is hovered: light the matching 3D slot too (same feedback as pointing at the table). */
  private hoverFromHud(i: number | null): void {
    if ((this.input.kind !== 'place' && this.input.kind !== 'swap') || this.d.entrance.active) return;
    const p = this.input.player;
    const filled = i !== null && !!this.gs.player(p).team[i];
    const slot = i === null || (this.input.kind === 'place' ? filled : !filled) ? null : this.sm.slots[p][i]!;
    if (slot !== this.hovered) this.setHover(slot);
    this.hudHover = !!slot;
  }

  private requestReroll(): void {
    if (this.input.kind !== 'place' || this.d.entrance.active) return;
    if (!this.gs.canReroll(this.input.player)) return;
    this.resolvePlacement({ kind: 'reroll' });
  }

  private resolvePlacement(d: PlacementDecision): void {
    if (this.input.kind !== 'place') return;
    const { resolve } = this.input;
    this.input = { kind: 'none' };
    resolve(d);
  }

  private toggleSwapPick(i: number): void {
    if (this.input.kind !== 'swap') return;
    const picks = this.input.picks;
    const at = picks.indexOf(i);
    if (at >= 0) picks.splice(at, 1);
    else {
      if (picks.length >= 2) picks.shift();
      picks.push(i);
    }
    this.d.audio.play('ui_select_pick', {
      volume: at >= 0 ? 0.6 : 0.8, rate: at >= 0 ? 0.83 : picks.length === 2 ? 1.12 : 1,
      pan: tablePan(slotCenter(this.input.player, i).x),
    });
    this.refreshSwapSlots();
    this.d.hud.swapPicks(this.input.player, picks.slice(), this.gs);
  }

  private confirmSwap(): void {
    if (this.input.kind !== 'swap' || this.input.picks.length !== 2) return;
    const [a, b] = this.input.picks as [number, number];
    const { resolve } = this.input;
    this.input = { kind: 'none' };
    resolve({ kind: 'swap', a, b });
  }

  private passSwap(): void {
    if (this.input.kind !== 'swap') return;
    const { resolve } = this.input;
    this.input = { kind: 'none' };
    this.d.audio.play('ui_click', { volume: 0.7 });
    resolve({ kind: 'pass' });
  }

  private cancelInput(): void {
    if (this.input.kind !== 'none') {
      const { reject } = this.input;
      this.input = { kind: 'none' };
      reject(new Cancelled());
    }
  }

  /* ──────────────────────────────────────────────────────────────
     Per-frame
     ────────────────────────────────────────────────────────────── */
  /** Lens-relative props and their projected controls use exactly the same camera as the HUD. */
  afterCamera(dt: number, now: number): void {
    this.inspect.update(dt);
    this.formats?.frame(now);
  }

  update(dt: number, t: number): void {
    if (this.tour) {
      this.tour.update(dt);
      this.sm.pointAt(null, dt);
      return;
    }
    this.synergy.update(dt, t);
    if (!this.inspect.active && (this.input.kind === 'place' || this.input.kind === 'swap')) {
      // only a hovering pointer (mouse/pen) tracks the table every frame; a touch tap aims once, on click
      const tracking = this.pointerActive && !this.touchAim;
      if (!tracking || this.d.entrance.active) {
        if (this.hovered && !tracking && !this.hudHover) this.setHover(null);
      } else if (!this.hudHover) this.syncHover();
      // a hover from the HUD (keyboard focus on a column) holds until the pointer moves over the table again
    }
    this.attract.update(t);
    this.clock = t;
    this.followPointer(dt);
    this.d.hud.frame(this.sm.rig.camera);
  }

  /**
   * The table feels the pointer: the circuit glass wakes under it, and the slab offered on the pedestal turns a
   * little after it (on its body: the group keeps leaning towards the hovered slot).
   */
  private followPointer(dt: number): void {
    const hovering = this.pointerActive && !this.touchAim && !this.inspect.active && !this.pauseOpen && !this.d.entrance.active;
    this.sm.pointAt(hovering ? this.ndc : null, dt, this.tablePoint);
    const ps = this.pedestalSlab;
    if (this.inspect.active) this.keepEyes(this.inspect.slab);
    else if (this.inGallery) this.meetEyes(ps);
    else if (this.attract.active) this.meetEyes(this.attract.shown);
    if (!ps || this.inspect.active || this.gs.phase !== 'DRAFT_PLACE' || this.input.kind !== 'place') return;
    const k = 1 - Math.exp(-6 * dt);
    const yaw = hovering ? THREE.MathUtils.clamp(this.ndc.x, -1, 1) * 0.13 : 0;
    const pitch = hovering ? THREE.MathUtils.clamp(this.ndc.y, -1, 1) * -0.055 : 0;
    const r = ps.body.rotation;
    r.y += (yaw - r.y) * k;
    r.x += (pitch - r.x) * k;
    // whoever leans out of it follows the hand that is about to send them somewhere
    this.meetEyes(ps);
  }

  /** Whoever is printed in a slab held up to the lens comes out of it and looks at who is holding it. */
  private greet(slab: Slab): void {
    const { figures } = this.d.vfx;
    if (!figures) return;
    if (figures.of(slab)) return;
    this.visitor = slab;
    figures.prepare(slab);
    gsap.delayedCall(0.42, () => {
      if (this.visitor === slab) figures.out(slab, { calm: this.sm.rig.calm });
    });
  }

  /** However the slab in the player's hand is turned, whoever leans out of it keeps their eyes on the player. */
  private keepEyes(slab: Slab | null): void {
    const figure = slab && this.d.vfx.figures?.of(slab);
    if (!figure) return;
    const { x, y, z } = slab.group.worldToLocal(this.face.copy(this.sm.rig.camera.position));
    figure.look((x / Math.hypot(x, z)) * KEEP_EYES, (y / Math.hypot(y, z)) * KEEP_EYES);
  }

  /** Whoever leans out of `slab` looks at the pointer, wherever on the page it is. */
  private meetEyes(slab: Slab | null): void {
    const figure = slab && this.d.vfx.figures?.of(slab);
    if (!figure) return;
    slab.group.getWorldPosition(this.face).project(this.sm.rig.camera);
    figure.look(this.gaze.x - this.face.x, this.gaze.y - this.face.y);
  }

  /** Raycast the pointer and hover the pickable slot under it (free in placement, filled in swap). */
  private syncHover(): void {
    if (this.input.kind !== 'place' && this.input.kind !== 'swap') return;
    const h = this.sm.pickSlot(this.ndc);
    let target: SlotAnchor | null = null;
    if (h && h.player === this.input.player) {
      const filled = !!this.gs.player(h.player).team[h.index];
      if (this.input.kind === 'place' ? !filled : filled) target = h;
    }
    if (target !== this.hovered) this.setHover(target);
  }

  /** Hover a slot (human pointer or CPU "thinking"). */
  private setHover(slot: SlotAnchor | null, silent = false): void {
    const prev = this.hovered;
    // assign first: refreshSwapSlots() reads `hovered`, else the slot just left stays lit
    this.hovered = slot;
    if (!slot) this.hudHover = false;
    if (this.canvas) this.canvas.style.cursor = slot && !silent ? 'pointer' : '';
    const swapping = this.input.kind === 'swap' || this.gs.phase === 'FINAL_SWAP';
    if (prev && prev !== slot) {
      if (swapping) this.refreshSwapSlots();
      else {
        prev.setState(this.gs.player(prev.player).team[prev.index] ? 'filled' : 'available');
        this.slabs[prev.player][prev.index]?.setHover(false);
      }
    }
    if (slot) {
      const picked = this.input.kind === 'swap' && this.input.picks.includes(slot.index);
      if (!picked) slot.setState('hover');
      this.slabs[slot.player][slot.index]?.setHover(true);
      if (!silent) this.d.audio.play('ui_hover', { volume: 0.45, pan: tablePan(slot.center.x), rate: 0.88 + 0.04 * slot.index });
      this.synergy.highlight(slot.player, slot.index);
      this.d.hud.previewSlot(slot.index);
    } else {
      this.synergy.highlight(null, null);
      this.d.hud.previewSlot(null);
    }
    if (this.pedestalSlab && this.gs.phase === 'DRAFT_PLACE' && !this.inspect.active) {
      this.poseDraftSlab(this.pedestalSlab, slot, slot ? 0.35 : 0.4);
      const dx = slot ? slot.center.x - PEDESTAL.x : 0;
      this.figure?.lean(THREE.MathUtils.clamp(dx / 9, -0.6, 0.6), 0.35);
      if (silent) this.figure?.look(Math.sign(dx) * 0.7, slot ? -0.25 : 0);
    }
  }

  private refreshSwapSlots(): void {
    const p = this.gs.swapTurn;
    const picks = this.input.kind === 'swap' ? this.input.picks : [];
    for (const pl of [0, 1] as PlayerId[]) {
      this.sm.slots[pl].forEach((s, i) => {
        if (pl !== p) s.setState('locked');
        else if (picks.includes(i)) s.setState('swapPick');
        else if (this.hovered === s) s.setState('hover');
        else s.setState('available');
        // picked slabs levitate (magnetic lift) until the swap resolves; the hovered one rises too
        this.slabs[pl][i]?.setHover(pl === p && (picks.includes(i) || this.hovered === s));
      });
    }
  }

  /* ──────────────────────────────────────────────────────────────
     Inspect: a slab held up to the camera
     ────────────────────────────────────────────────────────────── */
  /** Every slab that can be picked up: the teams on the table, the card on the pedestal, the gallery's props. */
  private inspectables(): Slab[] {
    const out: Slab[] = [];
    for (const row of this.slabs) for (const s of row) if (s) out.push(s);
    if (this.pedestalSlab) out.push(this.pedestalSlab);
    out.push(...this.galleryProps);
    return out;
  }

  /** The nearest slab under the pointer. */
  private pickSlab(): Slab | null {
    this.pickRay.setFromCamera(this.ndc, this.sm.rig.camera);
    let best: Slab | null = null;
    let bestD = Infinity;
    for (const s of this.inspectables()) {
      if (!s.group.visible) continue;
      const hit = this.pickRay.intersectObject(s.group, true)[0];
      if (hit && hit.distance < bestD) {
        best = s;
        bestD = hit.distance;
      }
    }
    return best;
  }

  /** Slabs sit still only while a human decides (placing, swapping), after the match, or in the gallery. */
  private canInspect(): boolean {
    if (this.pauseOpen || this.d.entrance.active || this.showdown.busy) return false;
    if (this.inGallery) return !this.galleryBusy;
    return this.input.kind === 'place' || this.input.kind === 'swap' || (this.gs.phase === 'VICTORY' && !this.d.hud.staging);
  }

  /** `atPointer`: the slab under the cursor first (right-click, I); the card on the pedestal otherwise. */
  private tryInspect(atPointer: boolean): void {
    if (this.inspect.active || !this.canInspect()) return;
    let slab = atPointer && this.pointerActive ? this.pickSlab() : null;
    slab ??= this.pedestalSlab;
    if (!slab) return;
    if (this.hovered) this.setHover(null, true);
    this.inspect.open(slab);
  }

  /* ──────────────────────────────────────────────────────────────
     Table housekeeping
     ────────────────────────────────────────────────────────────── */
  private clearTable(): void {
    this.d.audio.stopEffects(0.08, true);
    this.galleryMotion.clear();
    if (this.galleryBusy) this.setGalleryBusy(false);
    this.inspect.abort();
    this.d.factory.discardPrepared();
    this.d.entrance.discardPrepared();
    // a card in pieces is whole again before its slab goes
    this.d.vfx.doubles?.clear();
    for (const row of this.slabs) {
      row.forEach((s, i) => {
        if (s) {
          killSlabTweens(s);
          s.dispose();
        }
        row[i] = null;
      });
    }
    if (this.pedestalSlab) {
      killSlabTweens(this.pedestalSlab);
      this.pedestalSlab.dispose();
      this.pedestalSlab = null;
    }
    for (const s of this.galleryProps) s.dispose();
    this.galleryProps = [];
    for (const p of [0, 1] as PlayerId[])
      this.sm.slots[p].forEach((s) => {
        s.occupied = false;
        s.setState('idle');
      });
    this.synergy.clear();
    this.showdown.reset();
    this.d.vfx.cracks.clear();
    this.sm.resetScore();
    this.sm.pedestal.present(false);
    this.idleTween?.kill();
    this.idleTween = null;
    this.hovered = null;
    this.hudHover = false;
    if (this.canvas) this.canvas.style.cursor = '';
  }

  /** A synergy filament has just connected two slabs: both ends spark and the linked slabs answer. */
  private linkUpFx(player: PlayerId, a: number, b: number, color: string): void {
    const vfx = this.d.vfx;
    const fx = vfx.scope();
    for (const slot of [a, b]) {
      const c = slotCenter(player, slot);
      fx.shockwave([c.x, 0.2, c.z], { color, radius: 1.05, duration: 0.5, facing: 'y', intensity: 1.5, thickness: 0.07 });
      fx.burst({
        count: 9,
        at: [c.x, 0.26, c.z],
        ring: { radius: [0.3, 0.55] },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.8, 2.2], swirl: [0.4, 1.2] },
        life: [0.4, 0.8],
        size: [0.016, 0.034],
        color: [color, '#FFF2DC'],
        gravity: -0.4,
        drag: 1.4,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
      const slab = this.slabs[player][slot] ?? this.formats?.slabAt(player, slot);
      if (slab) {
        slab.pulse(2.4, 0.8);
        hopSlab(slab, 0.022);
      }
      this.sm.slots[player][slot]!.flare(1.5, 0.6);
    }
    const ca = slotCenter(player, a);
    const cb = slotCenter(player, b);
    fx.light([(ca.x + cb.x) / 2, 0.8, (ca.z + cb.z) / 2], { color, intensity: 7, distance: 6, duration: 0.6 });
    gsap.delayedCall(1.6, () => fx.dispose());
  }

  /** A cancelled asynchronous round keeps its original lifetime check. It
   * can never resume into the next duel or a rematch on the same board. */
  beginDuels(live: () => void): Showdown {
    this.showdown.reset();
    this.showdown = new Showdown(this.d.vfx, this.d.hud, this.synergy, this.slabs);
    this.showdown.live = live;
    return this.showdown;
  }

  /** The lobby has already allocated the seat. A rules change never opens another connection or scene. */
  async openFormats(local?: LocalMatch, net?: OnlineSession): Promise<void> {
    const { token } = this.beginSession(net ? 'online' : 'pvp');
    try {
      const { ModeApp } = await import('../ui/modes/ModeApp');
      if (token !== this.session) { net?.leave(); return; }
      if (net?.closed) throw new Error('Stanza chiusa durante il caricamento.');
      const match = this.formats = new ModeApp(this.d, this, () => this.toTitle(), (settings) => {
        this.toTitle();
        this.d.hud.lobby.open({ local: !net, settings });
      });
      if (net) match.attach(net);
      else if (local?.options) match.local(local.options, local.names, local.bots, local.resume);
    } catch (e) {
      net?.leave();
      this.matchFailed(e, token);
    }
  }

  private closeFormats(): void {
    this.formats?.destroy();
    this.formats = null;
  }

  /** A look around the empty room never creates a match or takes an online seat. */
  private openVault(): void {
    if (this.tour || !this.attract.active || this.online || this.inGallery || this.formats || this.gs.phase !== 'TITLE') return;
    this.attract.stop();
    this.clearTable();
    this.d.vfx.clearAll();
    this.d.vfx.rm.grading.set('draft', 0.32);
    this.tour = new VaultTour(this.d, () => this.toTitle());
  }

  private closeVault(): void {
    this.tour?.destroy();
    this.tour = null;
  }

  /** Include the real pedestal slab in the boot pass along with the archive props. */
  titleSpecimen(): CharacterEntry {
    return this.attract.peek();
  }

  /** Back to the title screen (cancels any match in progress). */
  toTitle(): void {
    const fromVault = !!this.tour;
    this.closeVault();
    this.closeFormats();
    this.session++;
    if (this.inGallery) this.d.audio.play('ui_panel_close', { volume: 0.72 });
    this.leaveOnline();
    gsap.globalTimeline.timeScale(1);
    this.d.audio.setPaused(false);
    this.cancelInput();
    this.d.entrance.skipActive();
    this.inGallery = false;
    this.sm.rig.lensShift = 0;
    this.d.hud.closeGallery();
    if (this.gs.phase !== 'TITLE') this.gs.quit();
    this.clearTable();
    this.d.vfx.restoreEnv(0.5);
    this.d.vfx.clearAll();
    this.sm.setTurn(null);
    this.sm.setAmbience(1, 0.8);
    this.d.vfx.rm.grading.set('title', 1.2);
    this.sm.pedestal.setGlow('#3A2E22', 0.6, 0.6);
    this.d.hud.showTitle(this.lastMode);
    if (fromVault) {
      this.d.hud.focusVaultKey();
      this.d.audio.play('ui_panel_close', { volume: 0.48 });
    }
    this.d.music?.stopCharacter(0.45);
    this.d.music?.playPhase('title');
    // attract mode: slow cinematic shots around the vault, the pedestal cycling through the archive's finest
    this.attract.start();
  }

  /* ──────────────────────────────────────────────────────────────
     Archive Gallery: browse the roster and play any entrance on the table
     ────────────────────────────────────────────────────────────── */
  openGallery(): void {
    this.closeVault();
    this.closeFormats();
    this.session++;
    this.leaveOnline();
    this.cancelInput();
    this.inGallery = true;
    gsap.globalTimeline.timeScale(1);
    const display = this.attract.takeSlab();
    const desktop = formFactor() === 'desktop';
    this.attract.stop();
    this.clearTable();
    // the archive shows every entrance in the vault's own light (the draft's look)
    this.d.vfx.rm.grading.set('draft', 1);
    this.d.audio.play('ui_panel_open', { volume: 0.8 });
    // Keep the archive's music running while browsing, until a theme takes over.
    this.d.music?.stopCharacter(0.35);
    this.sm.rig.sway = 0;
    void this.sm.rig.goTo('gallery', {
      duration: isCalm() ? 0.16 : desktop ? GalleryMotion.arrivalDuration : 0.52,
      ease: 'sine.inOut', glideToShift: this.d.hud.galleryShift(),
    });
    this.d.hud.hideTitle();
    this.d.hud.openGallery();
    this.setGalleryBusy(!!display && desktop);
    if (display && desktop) {
      const character = getCharacter(display.spec.id)!;
      this.pedestalSlab = display;
      display.setSealed(!isUnsealed(character.id));
      this.d.hud.galleryPlaying(character);
      this.d.vfx.figures?.prepare(display);
      this.galleryMotion.arrive(display, () => {
        this.setGalleryBusy(false);
        this.leanOut(display);
      });
    } else if (display) {
      this.galleryMotion.leave(display, 1, 0.42);
    }
    void this.dressGallery(this.galleryProps);
  }

  private setGalleryBusy(busy: boolean): void {
    this.galleryBusy = busy;
    this.d.hud.galleryBusy(busy);
  }

  /** Spread the six specimens and their texture uploads across the camera move. A reopened gallery owns a new list. */
  private async dressGallery(props: Slab[]): Promise<void> {
    for (const [i, c] of GALLERY_PROPS.entries()) {
      await this.d.rm.afterFrame();
      if (props !== this.galleryProps) return;
      const s = await this.d.factory.createPrinted(c);
      if (props !== this.galleryProps) {
        s.dispose();
        return;
      }
      const p = (i % 2) as PlayerId;
      const slot = [1, 4, 2][Math.floor(i / 2)]!;
      snapToSlot(s, p, slot);
      this.sm.slabRoot.add(s.group);
      const anchor = this.sm.slots[p][slot]!;
      anchor.occupied = true;
      anchor.setState('filled');
      anchor.dock(0);
      s.setDim(0.25, 0.01);
      props.push(s);
    }
  }

  async playGallery(id: string, dir?: -1 | 1): Promise<void> {
    const c = getCharacter(id);
    if (!c || !this.inGallery) return;
    const token = ++this.session;
    this.d.music?.prefetchCharacter(id);
    // The grid becomes clickable while the previous slab is still travelling back.
    this.inspect.abort();
    const previous = this.pedestalSlab;
    const direction = dir ?? (c.serial < (previous?.spec.serial ?? 0) ? -1 : 1);
    if (previous) void this.d.vfx.figures?.of(previous)?.back(0.16);
    this.galleryMotion.lift(previous, this.d.entrance.active, direction);
    // the dossier answers the click at once; the slab follows as soon as its portrait + shaders are ready
    this.setGalleryBusy(true);
    try {
      this.d.hud.galleryPlaying(c, direction);
      const [slab] = await Promise.all([this.d.factory.createReady(c), this.d.entrance.load(c)]);
      if (token !== this.session || !this.inGallery) {
        slab.dispose();
        return;
      }
      slab.setSealed(!isUnsealed(c.id));
      const cinematic = EntranceDirector.resolve(c).cinematic;
      if (previous) {
        this.galleryMotion.leave(previous, direction, cinematic ? 0.42 : 0.24);
        this.d.audio.play('card_inspect_flip', { volume: 0.33, rate: 1.1, pan: 0, panEnd: -direction * 0.45 });
      }
      this.pedestalSlab = slab;
      const keep = this.galleryProps.map((s) => s.spec.imagePath);
      keep.push(c.imagePath);
      const departing = this.galleryMotion.outgoingPortrait;
      if (departing) keep.push(departing);
      this.d.factory.trim(keep);
      // Some shots use the lens shift to size their sets during construction.
      if (cinematic) this.sm.rig.lensShift = 0;
      const h = this.d.entrance.play({
        character: c,
        slab,
        tableSlabs: this.galleryProps,
        cameraAfter: 'gallery',
        onTitle: (card) => {
          this.d.hud.mythicTitle(card);
          if (!card && this.inGallery) this.sm.rig.lensShift = this.d.hud.galleryShift();
        },
      });
      this.d.vfx.figures?.prepare(slab);
      await h.done;
      if (token === this.session && this.inGallery) this.leanOut(slab);
    } finally {
      if (token === this.session && this.inGallery) {
        this.galleryMotion.clear();
        this.setGalleryBusy(false);
      }
    }
  }

  /* ──────────────────────────────────────────────────────────────
     Match flow
     ────────────────────────────────────────────────────────────── */
  async startMatch(mode: MatchMode, opts: { seed?: number; first?: PlayerId; names?: [string, string] } = {}): Promise<void> {
    const { live, token } = this.beginSession(mode);
    try {
      this.gs.newMatch({ mode, ...opts });
      await this.playMatch(live);
    } catch (err) {
      this.matchFailed(err, token);
    }
  }

  /** A new match session: everything else (title, gallery, a running match, an online room) is dropped. */
  private beginSession(mode: MatchMode): { live: () => void; token: number } {
    this.closeVault();
    this.closeFormats();
    this.session++;
    const token = this.session;
    const live = () => {
      if (token !== this.session) throw new Cancelled();
    };
    this.leaveOnline();
    this.cancelInput();
    this.d.entrance.skipActive();
    this.inGallery = false;
    this.sm.rig.lensShift = 0;
    this.d.hud.closeGallery();
    this.lastMode = mode;
    // autoplay speed / auto-skip belong to the demo (and the online test bot), never to a human match
    const auto = mode === 'demo' || (mode === 'online' && this.netBot);
    gsap.globalTimeline.timeScale(auto ? this.demo.speed : 1);
    this.autoSkipEntrances = auto && this.demo.skip;
    this.attract.stop();
    this.clearTable();
    this.d.vfx.restoreEnv(0.4);
    this.d.vfx.rm.grading.set('draft', 1);
    this.sm.rig.sway = 0;
    this.sm.rig.handheld = 0;
    this.d.hud.lobby.close();
    this.d.hud.hideTitle();
    return { live, token };
  }

  private matchFailed(err: unknown, token: number): void {
    if (err instanceof Cancelled) return;
    // never leave the players on a frozen table: log (tests still catch it), fall back to the title
    console.error('[MatchDirector] match aborted:', err);
    if (token === this.session) {
      this.toTitle();
      this.d.hud.toast('ERRORE · partita interrotta, ritorno al titolo', '#E83828');
    }
  }

  /**
   * Stage the match in `gs` from wherever it stands to VICTORY. A fresh match starts at MODIFIER; an
   * online match restored after a reload can stand anywhere: the table is rebuilt and play goes on.
   */
  private async playMatch(live: () => void): Promise<void> {
    const gs = this.gs;
    const deck = gs.deck!;
    this.clearTable();
    const onTable = gs.players.flatMap((p) => p.team.filter((c): c is CharacterEntry => !!c));
    const next = gs.current ?? deck.main[gs.drawIndex] ?? null;
    // Reserve room for the remaining match, including a possible reroll, before
    // loading anything. On resume the previous draws can include discarded cards.
    const opening = [...onTable, ...(next ? [next] : [])];
    // Only the spares reachable with the remaining rerolls can be drawn.
    // Keep previously uploaded portraits for those cards, without reserving
    // unused space for the other spares or for older gallery visits.
    const cast = new Set([...opening, ...gs.upcoming(deck.main.length, true)].map(c => c.imagePath));
    this.d.factory.trim(cast, cast.size);
    // The following draws use a rolling three-card window. Uploading the entire
    // deck and all six spares during the first camera move starves that transition.
    await this.d.factory.preload([...opening, ...deck.main.slice(gs.drawIndex + 1, gs.drawIndex + 2)]);
    live();
    if (onTable.length) await this.restoreTable(live);
    if (next && !gs.draftDone) {
      this.d.factory.prepare(next);
      this.d.entrance.prepare(next);
      this.d.music?.prefetchCharacter(next.id);
    }
    if (!gs.draftDone) void this.d.factory.stream(gs.upcoming());
    // The shared signatures are one import. Cinematic chunks and portrait crops
    // follow the upcoming draws instead of competing with the opening camera move.
    if (!gs.draftDone) void this.d.entrance.loadSignatures();

    this.d.music?.stopCharacter(0.3);
    this.d.music?.playPhase('draft');
    this.d.hud.matchStart(gs);
    void this.sm.rig.goTo('idle', { duration: 1.6, ease: 'power3.inOut' });
    // the archive goes down the pedestal: from here on it is the deck
    this.riffle = this.d.vfx.flock?.pour() ?? null;
    if (gs.phase === 'MODIFIER') {
      // (its panel stands where they go down: it waits until most of them are through)
      if (this.d.vfx.flock?.active && !this.sm.rig.calm) await wait(POURED);
      live();
      await this.announceModifier();
      live();
      gs.beginDraft();
    } else this.d.hud.toast('RIPRESA · la partita continua da dove era', '#E6B84C');
    while (!gs.draftDone) {
      await this.draftTurn(live);
      live();
    }
    if (gs.phase === 'FINAL_SWAP') {
      await this.finalSwap(live);
      live();
    }
    await this.runShowdown(live);
  }

  /** Stage a reconnect off-scene. Publish both teams in one frame, after their shaders are ready. */
  private async restoreTable(live: () => void): Promise<void> {
    const staged: { slab: Slab; p: PlayerId; i: number }[] = [];
    try {
      for (const p of [0, 1] as PlayerId[]) {
        for (const [i, c] of this.gs.player(p).team.entries()) {
          if (!c) continue;
          const slab = await this.d.factory.createReady(c);
          staged.push({ slab, p, i });
          live();
          // Categories already fought before the reload keep their seal broken.
          if (this.gs.phase === 'VICTORY' || this.gs.phase === 'SUDDEN_DEATH' || i < this.gs.rounds.length) slab.setSealed(false);
          else this.d.factory.primeFooter(slab);
          snapToSlot(slab, p, i);
        }
      }
    } catch (err) {
      for (const { slab } of staged) slab.dispose();
      throw err;
    }
    for (const { slab, p, i } of staged) {
      this.sm.slabRoot.add(slab.group);
      this.slabs[p][i] = slab;
      const anchor = this.sm.slots[p][i]!;
      anchor.occupied = true;
      anchor.setState('filled');
      anchor.dock(0);
    }
    for (const p of [0, 1] as PlayerId[]) this.synergy.sync(p, this.gs.synergy(p), false);
  }

  private async announceModifier(): Promise<void> {
    const def = MODIFIERS[this.gs.modifier];
    const fx = this.d.vfx.scope();
    fx.sfx('match_modifier', { volume: 0.85 });
    fx.pedestalGlow(def.color, 2.4, 0.4);
    fx.pedestalKick(8, 1.2);
    this.sm.hazePulse(def.color, 0.5, 1.4);
    // the rule of the match is struck into the table: a ring off the pedestal, both score rails answer
    fx.shockwave([PEDESTAL.x, PEDESTAL.discTopY + 0.03, PEDESTAL.z], { color: def.color, radius: 5.5, duration: 1.1, facing: 'y', intensity: 1.2, thickness: 0.035 });
    fx.light([PEDESTAL.x, 1.6, PEDESTAL.z], { color: def.color, intensity: 10, distance: 9, duration: 0.8 });
    this.sm.scoreWave(0, def.color);
    this.sm.scoreWave(1, def.color);
    if (def.id !== 'standard') fx.shock([PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z], { strength: 0.014, duration: 0.7, radius: 0.7 });
    await this.d.hud.showModifier(def, this.gs.seed);
    gsap.delayedCall(1.5, () => fx.dispose());
  }

  /** Slot previews for the active player and the character on the pedestal. */
  private previews(player: PlayerId, c: CharacterEntry): (SlotPreview | null)[] {
    return [0, 1, 2, 3, 4, 5, 6].map((slot) => {
      if (this.gs.player(player).team[slot]) return null;
      const p = previewLine(this.gs, player, slot, c);
      return { slot, line: p.line, synergyDelta: p.synergyDelta };
    });
  }

  private async reveal(c: CharacterEntry, live: () => void): Promise<Slab> {
    const [slab] = await Promise.all([this.d.factory.createReady(c), this.d.entrance.load(c), this.riffle]);
    // A cancelled session no longer has a table to own a slab that finished loading late.
    try {
      live();
    } catch (err) {
      slab.dispose();
      throw err;
    }
    if (this.pedestalSlab) this.pedestalSlab.dispose();
    this.pedestalSlab = slab;
    const tableSlabs = this.slabs.flat().filter((s): s is Slab => !!s);
    const player = this.gs.turn;
    this.d.hud.revealStart(c, player, this.gs);
    const h = this.d.entrance.play({
      character: c,
      slab,
      tableSlabs,
      cameraAfter: 'idle',
      onTitle: (card) => this.d.hud.mythicTitle(card),
    });
    this.d.vfx.figures?.prepare(slab);
    if (this.autoSkipEntrances) gsap.delayedCall(0.4, () => h.skip());
    await h.done;
    live();
    return slab;
  }

  /** One rest pose for the entrance, hover, rotation of the device and return from inspection. */
  private poseDraftSlab(slab: Slab, slot: SlotAnchor | null, duration: number): void {
    const portrait = formFactor() === 'phone-portrait';
    const base = presentationPose(portrait);
    const dx = slot ? slot.center.x - PEDESTAL.x : 0;
    const dz = slot ? slot.center.z - PEDESTAL.z : 0;
    const L = PRESENT_LEAN;
    const yaw = THREE.MathUtils.clamp(Math.atan2(dx, L.reach) * L.yawGain, -L.yawMax, L.yawMax);
    const move = { duration, ease: 'power2.out', overwrite: 'auto' as const };
    const g = slab.group;
    gsap.to(g.position, { x: base.x + dx * L.driftX, y: base.y, z: base.z + dz * L.driftZ, ...move });
    gsap.to(g.rotation, { x: base.rx - dz * L.pitch, y: base.ry + yaw, z: base.rz - Math.sign(dx) * L.roll, ...move });
    if (g.scale.x !== PRESENT_SCALE) gsap.to(g.scale, { x: PRESENT_SCALE, y: PRESENT_SCALE, z: PRESENT_SCALE, ...move });
  }

  /** Whoever is printed on it leans out of the glass. */
  private leanOut(slab: Slab): void {
    this.d.vfx.figures?.out(slab, { calm: this.sm.rig.calm });
  }

  /** After the entrance: tilt the slab towards the overhead camera and let it float. */
  private presentOnPedestal(slab: Slab): void {
    killSlabTweens(slab);
    this.poseDraftSlab(slab, null, 0.6);
    this.bobPedestal(slab, 0.6);
    // the stage comes up under it, and they look out to see where they will be sent
    this.sm.pedestal.present(true);
    this.leanOut(slab);
  }

  private bobPedestal(slab: Slab, delay: number): void {
    this.idleTween?.kill();
    this.idleTween = gsap.to(slab.body.position, { y: PRESENT_BOB, duration: 1.3, ease: 'sine.inOut', yoyo: true, repeat: -1, delay });
  }

  /** The deck riffles itself round the pedestal before it gives `next`; the last card has the light of its rarity. */
  private shuffle(next: CharacterEntry): void {
    const { flock } = this.d.vfx;
    if (!flock) return;
    this.riffle = flock.shuffle({
      flash: next.rarity === 'common' ? undefined : RARITY[next.rarity].accent,
      sense: this.gs.turn === 0 ? -1 : 1,
    });
  }

  private async draftTurn(live: () => void): Promise<void> {
    const gs = this.gs;
    const player = gs.turn;
    this.sm.setTurn(player);
    this.d.hud.turn(player, gs);
    // a restored online match can stand mid-turn: the draw (or the reroll spare) is already on the pedestal
    let c = gs.phase === 'DRAFT_DRAW' ? gs.draw() : gs.current!;
    let slab = await this.reveal(c, live);
    if (gs.phase === 'DRAFT_REVEAL') gs.revealDone();
    void this.prepareUpcoming();

    for (;;) {
      this.presentOnPedestal(slab);
      this.d.hud.dossier(c, player, this.previews(player, c), gs);
      const decision = await this.decidePlacement(player, live);
      live();
      if (decision.kind === 'place') {
        await this.placeCurrent(player, decision.slot, live);
        return;
      }
      // reroll
      this.idleTween?.kill();
      this.d.music?.stopCharacter(0.35);
      this.d.hud.rerolled(player, c);
      await this.d.vfx.figures?.of(slab)?.back(0.14);
      // (still the pedestal's until here: a match left in the meantime clears it away with the table)
      live();
      this.pedestalSlab = null;
      // the pedestal takes it back; where slabs cannot come apart it throws it off
      const swallowed = swallowCard(this.d.vfx, slab);
      if (!swallowed) this.sm.pedestal.present(false);
      await (swallowed ?? ejectSlab(this.d.vfx, slab));
      live();
      c = gs.reroll();
      this.shuffle(c);
      this.d.hud.update(gs);
      slab = await this.reveal(c, live);
      gs.revealDone();
      void this.prepareUpcoming();
    }
  }

  /** Build + precompile the next pedestal slabs (next draw, next reroll spare) while the player decides. */
  private prepareUpcoming(): Promise<void> {
    const current = this.pedestalSlab;
    return this.primeDraws(this.gs.upcoming(1), this.gs.upcoming(), this.gs.upcoming(2),
      () => current === this.pedestalSlab);
  }

  /** Share the classic frame budget between all drafts. Only the imminent
   * draw is built. The rest of the window streams as idle portrait work. */
  async primeDraws(next: CharacterEntry[], portraits: CharacterEntry[], entrances: CharacterEntry[], valid: () => boolean): Promise<void> {
    const session = this.session;
    for (const card of next) if (entrances.includes(card)) this.d.music?.prefetchCharacter(card.id);
    // Let the decision render before spending a frame on speculative work.
    await this.d.rm.afterFrame();
    if (session !== this.session || !valid()) return;
    void this.d.factory.stream(portraits);
    for (const card of entrances) void this.d.entrance.prepare(card);
    for (const [index, card] of next.entries()) {
      if (index > 0) {
        await this.d.rm.afterFrame();
        if (session !== this.session || !valid()) return;
      }
      this.d.factory.prepare(card);
    }
  }

  private decidePlacement(player: PlayerId, live: () => void): Promise<PlacementDecision> {
    // a stale hover (R pressed with the pointer on a slot) is re-acquired next frame, on the new slab
    if (this.hovered) this.setHover(null, true);
    const p = this.gs.player(player);
    for (const pl of [0, 1] as PlayerId[]) {
      this.sm.slots[pl].forEach((s, i) => {
        const filled = !!this.gs.player(pl).team[i];
        s.setState(filled ? 'filled' : pl === player ? 'available' : 'idle');
      });
    }
    if (this.online) return this.onlinePlacement(player, live);
    if (p.isCpu) return this.cpuPlacement(player, live);
    return this.humanPlacement(player);
  }

  private humanPlacement(player: PlayerId): Promise<PlacementDecision> {
    this.d.hud.placePrompt(player, this.gs);
    return new Promise((resolve, reject) => {
      this.input = { kind: 'place', player, resolve, reject };
      this.d.hud.inspectTip();
    });
  }

  private async cpuPlacement(player: PlayerId, live: () => void): Promise<PlacementDecision> {
    const cpu = this.cpu[player];
    this.d.hud.cpuThinking(player, this.gs);
    const plan = cpu.planPlacement(this.gs);
    const think = cpu.thinkTime() * this.cpuPace;
    // theatre: sweep over the top candidates
    const candidates = plan.ranking.slice(0, Math.min(3, plan.ranking.length)).reverse();
    if (plan.decision.kind === 'place') {
      const final = plan.decision.slot;
      const order = candidates.filter((s) => s !== final).concat(final);
      for (const s of order) {
        await wait((think / order.length) * 0.9);
        live();
        this.setHover(this.sm.slots[player][s]!, true);
      }
      await wait(0.22 * this.cpuPace);
      live();
    } else {
      await wait(think);
      live();
    }
    this.setHover(null, true);
    return plan.decision;
  }

  /** One path for keyboard, pointer, CPU and remote throws. The mount also
   * carries the physical reverse of a sealed card until it has opened. */
  async placeSlab(slab: Slab, c: CharacterEntry, player: PlayerId, slot: number,
    mount?: THREE.Group, signal?: AbortSignal, swapFrom?: number): Promise<void> {
    const anchor = this.sm.slots[player][slot]!;
    if (swapFrom !== undefined) {
      const high = swapFrom < slot;
      await flyToSlot(slab, player, slot, {
        mount, signal, duration: .75, apex: high ? 2.5 : 1.7, spin: high ? -.5 : .5,
        onLand: () => landingFx(this.d.vfx, player, slot, '#E6B84C', .8, high ? .048 : 0),
      });
      return;
    }
    const heavy = c.rarity === 'mythic' ? 1.35 : c.rarity === 'epic' ? 1.12 : 1;
    const flight = this.d.vfx.scope();
    const side = player === 0 ? -1 : 1;
    const mark = c.rarity === 'mythic' ? '#E6B84C' : PLAYER_COLORS[player];
    const cues = {
      onLaunch: () => {
        flight.sfx('card_whoosh', { volume: 0.54, rate: 1.05 / Math.sqrt(heavy), pan: 0, panEnd: tablePan(anchor.center.x) });
        // the stage kicks it off, and the lamp glances after it
        this.sm.pedestal.launch(heavy);
        this.sm.key.aimAt(pedestalAnchor().lerp(anchor.center, 0.3).setY(PEDESTAL.discTopY));
        this.sm.rig.kick(side * 0.035, 0.02, 0);
        flight.burst({
          count: 10,
          at: [PEDESTAL.x, PEDESTAL.discTopY + 0.12, PEDESTAL.z],
          ring: { radius: [0.5, 0.86] },
          velocity: { dir: [side * 0.5, 1, 0], cone: 0.7, speed: [0.9, 2.4] },
          life: [0.25, 0.5],
          size: [0.014, 0.03],
          color: ['#FFD9A0', mark],
          gravity: 5,
          shape: 'spark',
          stretch: 4,
          intensity: [1.4, 2.2],
        });
      },
      onLand: () => {
        this.landed(slab, c, player, slot);
        if (!mount && this.gs.phase === 'DRAFT_DRAW') this.shuffle(this.gs.deck!.main[this.gs.drawIndex]!);
      },
    };
    // it leaves the way its character would: cut, burnt, frozen, sent in packets. Where slabs cannot come apart
    // (WebGL2, a calm table) or it travels in a mount, it is thrown whole: it gathers itself, tumbles once, the
    // dock's magnets pull it in
    await ((mount ? null : flyCard(this.d.vfx, slab, player, slot, { mark, heavy, ...cues }))
      ?? flyToSlot(slab, player, slot, {
        ...cues,
        mount, signal,
        trail: { fx: flight, color: mark },
        windup: 0.15,
        flip: 1,
        catch: true,
        duration: 0.66,
        onCatch: () => {
          // the magnets take hold: the well's light gathers under it, the lamp goes home
          anchor.flare(1.1, 0.3);
          this.sm.key.resetAim();
          flight.sfx('ui_select_pick', { volume: 0.36, rate: 1.36, pan: tablePan(anchor.center.x), duration: 0.14 });
        },
      }));
    if (signal?.aborted) flight.dispose();
    else gsap.delayedCall(0.6, () => flight.dispose());
    // (a quit in mid-flight never reaches the catch: the lamp goes home all the same)
    this.sm.key.resetAim();
  }

  /** Contact, however it got there: the well, the character's own flourish, the neighbours. */
  landed(slab: Slab, c: CharacterEntry, player: PlayerId, slot: number): void {
    const heavy = c.rarity === 'mythic' ? 1.35 : c.rarity === 'epic' ? 1.12 : 1;
    // state first: landingFx's LED flash then decays to the 'filled' level instead of being overwritten
    this.sm.slots[player][slot]!.setState('filled');
    landingFx(this.d.vfx, player, slot, c.rarity === 'mythic' ? '#E6B84C' : PLAYER_COLORS[player], heavy);
    // the character's own flourish on the landing (archetype accent): visual only, own scope
    landingAccent(this.d.vfx, slab, player, slot);
    // the neighbours feel the weight
    this.slabs[player].forEach((current, i) => {
      const s = current ?? this.formats?.slabAt(player, i);
      if (!s || i === slot) return;
      const d = slotCenter(player, i).distanceTo(slotCenter(player, slot));
      if (d < 4.2) hopSlab(s, 0.03 * heavy * (1 - d / 5), 0.015 + d * 0.02);
    });
  }

  private async placeCurrent(player: PlayerId, slot: number, live: () => void): Promise<void> {
    const slab = this.pedestalSlab!;
    this.pedestalSlab = null;
    this.idleTween?.kill();
    this.idleTween = null;
    this.setHover(null, true);
    const c = this.gs.current!;
    for (const pl of [0, 1] as PlayerId[])
      this.sm.slots[pl].forEach((s, i) => s.setState(this.gs.player(pl).team[i] ? 'filled' : 'idle'));
    this.gs.place(slot);
    // online: the draft is complete, both screens report the same state (desync check)
    if (this.online && this.gs.phase === 'FINAL_SWAP') this.online.lock.syncPoint('draft');
    this.slabs[player][slot] = slab;
    this.d.factory.primeFooter(slab);
    const anchor = this.sm.slots[player][slot]!;
    anchor.occupied = true;
    // the landing target stays lit (and flares) while the slab flies in: click, key or CPU alike
    anchor.setState('hover');
    this.d.music?.stopCharacter(0.7);
    this.d.hud.placed(player, slot, c, this.gs);
    this.sm.pedestal.setGlow('#3A2E22', 0.6, 0.5);
    // whoever leaned out goes back in: it leaves whole
    await this.d.vfx.figures?.of(slab)?.back(0.13);
    live();
    await this.placeSlab(slab, c, player, slot);
    live();
    const fresh = this.synergy.sync(player, this.gs.synergy(player));
    if (fresh.length) this.d.hud.synergyFormed(player, fresh);
    this.d.hud.update(this.gs);
    await wait(fresh.length ? 0.45 : 0.18);
  }

  /* ── final swap ─────────────────────────────────────────────── */
  private async finalSwap(live: () => void): Promise<void> {
    const gs = this.gs;
    this.sm.setTurn(null);
    void this.sm.rig.goTo('swap', { duration: 1.3, ease: 'power3.inOut' });
    this.sm.pedestal.setGlow('#E6B84C', 1.2, 0.6);
    this.d.audio.play('match_swap_intro', { volume: 0.85 });
    await this.d.hud.swapIntro();
    live();
    while (gs.phase === 'FINAL_SWAP') {
      const p = gs.swapTurn;
      this.sm.setTurn(p);
      let decision: SwapDecision;
      if (this.online) {
        decision = await this.onlineSwap(p, live);
        live();
      } else if (gs.player(p).isCpu) {
        decision = await this.cpuSwap(p, live);
      } else {
        decision = await this.humanSwap(p);
        live();
      }
      this.setHover(null, true);
      // a pass (or a choice made with nothing hovered) skips refreshSwapSlots(): drop every pick's magnetic lift
      for (const s of this.slabs[p]) s?.setHover(false);
      if (decision.kind === 'swap') {
        await this.animateSwap(p, decision.a, decision.b, live);
        live();
        gs.swap(p, decision.a, decision.b);
        this.synergy.sync(p, gs.synergy(p), true);
        this.d.hud.swapped(p, decision.a, decision.b, gs);
      } else {
        gs.passSwap(p);
        this.d.hud.swapPassed(p, gs);
      }
      this.d.hud.update(gs);
      await wait(0.5);
      live();
    }
    for (const pl of [0, 1] as PlayerId[]) this.sm.slots[pl].forEach((s) => s.setState('filled'));
  }

  private async cpuSwap(p: PlayerId, live: () => void): Promise<SwapDecision> {
    const gs = this.gs;
    this.d.hud.swapPrompt(p, gs, 'cpu');
    this.refreshSwapSlotsFor(p);
    await wait((0.7 + Math.random() * 0.5) * this.cpuPace);
    live();
    const decision = this.cpu[p].planSwap(gs, p);
    if (decision.kind === 'swap') {
      this.sm.slots[p][decision.a]!.setState('swapPick');
      this.sm.slots[p][decision.b]!.setState('swapPick');
      await wait(0.45 * this.cpuPace);
      live();
    }
    return decision;
  }

  private humanSwap(p: PlayerId): Promise<SwapDecision> {
    this.d.hud.swapPrompt(p, this.gs, 'human');
    return new Promise<SwapDecision>((resolve, reject) => {
      this.input = { kind: 'swap', player: p, picks: [], resolve, reject };
      this.refreshSwapSlots();
    });
  }

  private refreshSwapSlotsFor(p: PlayerId): void {
    for (const pl of [0, 1] as PlayerId[]) this.sm.slots[pl].forEach((s) => s.setState(pl === p ? 'available' : 'locked'));
  }

  private async animateSwap(p: PlayerId, a: number, b: number, live: () => void): Promise<void> {
    const sa = this.slabs[p][a]!;
    const sb = this.slabs[p][b]!;
    const mark = '#E6B84C';
    let swapped = swapCards(this.d.vfx, { slab: sa, slot: a }, { slab: sb, slot: b }, p, {
      mark, onLand: (slot) => landingFx(this.d.vfx, p, slot, mark, 0.8),
    }) as Promise<unknown> | null;
    if (!swapped) {
      this.d.audio.play('ui_swap', { volume: 0.9, pan: tablePan(sa.group.position.x), panEnd: tablePan(sb.group.position.x) });
      for (const s of [sa, sb]) s.setHover(false);
      for (const slot of [a, b]) this.sm.slots[p][slot]!.release();
      swapped = Promise.all([
        flyToSlot(sa, p, b, { duration: 0.75, apex: 1.7, spin: 0.5, onLand: () => landingFx(this.d.vfx, p, b, mark, 0.8) }),
        flyToSlot(sb, p, a, { duration: 0.75, apex: 2.5, spin: -0.5, onLand: () => landingFx(this.d.vfx, p, a, mark, 0.8, 0.048) }),
      ]);
    }
    await swapped;
    live();
    this.slabs[p][a] = sb;
    this.slabs[p][b] = sa;
    this.refreshSwapSlotsFor(p);
  }

  /* ── showdown ───────────────────────────────────────────────── */
  private async runShowdown(live: () => void): Promise<void> {
    const gs = this.gs;
    if (gs.phase === 'VICTORY') {
      // online match restored after it ended: the board as it was left, the vote for the rematch open
      for (const p of [0, 1] as PlayerId[]) this.sm.setScore(p, Math.min(7, gs.player(p).score));
      this.sm.setTurn(null);
      this.d.hud.update(gs);
      this.d.vfx.rm.grading.set(gs.summary!.winner === 1 ? 'victory1' : 'victory0', 0.6);
      this.d.hud.victory(gs.summary!, gs);
      return;
    }
    this.beginDuels(live);
    // the light hardens as the camera goes down to the duel
    this.d.vfx.rm.grading.set('showdown', 1.6);
    this.d.hud.showdownStart(gs);
    await this.showdown.intro();
    live();
    while (!gs.showdownDone) {
      const r = gs.nextRound();
      await this.showdown.round(r, [gs.players[0].score, gs.players[1].score]);
      live();
      this.d.hud.update(gs);
    }
    if (gs.finishShowdown() === 'SUDDEN_DEATH') {
      const sd = gs.resolveSuddenDeath();
      await this.showdown.suddenDeath(sd);
      live();
    }
    const summary = gs.summary!;
    this.d.vfx.rm.grading.set(summary.winner === 1 ? 'victory1' : 'victory0', 1.8);
    await this.showdown.victory(summary, () => this.d.hud.verdict(summary, gs));
    live();
    this.d.hud.victory(summary, gs);
  }

  /* ──────────────────────────────────────────────────────────────
     Online: lobby, lockstep play, rematch, disconnections
     ────────────────────────────────────────────────────────────── */
  /** Title → online lobby (`code` prefills the join field, e.g. from an invite link). */
  openOnline(code?: string): void {
    if (this.gs.phase !== 'TITLE' || this.inGallery || this.online || this.formats) this.toTitle();
    this.dropLobby();
    this.d.hud.lobby.open(code !== undefined ? { code } : {});
  }

  /** Back into the room this tab was playing in before a reload. */
  resumeOnline(ticket: SeatTicket): void {
    this.connectLobby(OnlineSession.resume(ticket, contentHash()), `rientro nella stanza ${ticket.room}…`);
  }

  /** Each admitted seat sees the same open places, regardless of the host's rules. */
  private connectLobby(net: OnlineSession, text: string): void {
    this.dropLobby();
    this.lobbyNet = net;
    const lobby = this.d.hud.lobby;
    lobby.busy(text);
    const offs: (() => void)[] = [];
    const done = (): void => {
      for (const off of offs) off();
      if (this.lobbyNet === net) this.lobbyNet = null;
    };
    let waitPinged = false;
    offs.push(
      net.on('change', () => {
        if (this.lobbyNet !== net) return;
        if (net.status === 'reconnecting') lobby.busy('linea persa · riconnessione…');
        else if (net.status === 'online' && net.room && net.meta && net.seat !== null) {
          if (!waitPinged) {
            waitPinged = true;
            this.d.audio.play('ui_net_event', { volume: 0.65 });
          }
          if (!net.caughtUp) return;
          lobby.waiting(net.room, roomLink(net.room), net.waitingMeta!, net.peers, net.seat, net.inLobby, net.choosing);
        }
      }),
      net.on('ready', () => {
        if (this.lobbyNet !== net) return;
        done();
        this.d.audio.play('ui_net_event', { volume: 0.8, rate: 1.1 });
        void this.startOnline(net);
      }),
      net.on('bye', () => {
        if (this.lobbyNet !== net) return;
        done();
        net.leave();
        lobby.error('Un giocatore ha lasciato la stanza.');
      }),
      net.on('fatal', (f) => {
        if (this.lobbyNet !== net) return;
        done();
        lobby.error(onlineError(f.code));
      }),
    );
  }

  private dropLobby(): void {
    const net = this.lobbyNet;
    this.lobbyNet = null;
    net?.leave();
  }

  /** Leave the online room (on purpose: the opponent is told). */
  private leaveOnline(): void {
    this.stopVote?.();
    this.stopVote = undefined;
    this.dropLobby();
    const run = this.online;
    if (!run) return;
    this.online = null;
    for (const off of run.offs) off();
    run.net.leave();
    this.d.hud.setOnline(null);
  }

  /** A change of rules is unanimous. Release the old rule controller but
   * keep this connection, its ticket and all seat assignments. */
  private watchRoom(net: OnlineSession): void {
    this.stopVote = net.on('lobby', () => {
      if (this.online?.net === net) {
        for (const off of this.online.offs) off();
        this.online = null;
      } else if (this.formats?.room?.net === net) this.formats.room.detach();
      else return;
      this.d.hud.setOnline(null);
      this.toTitle();
      this.connectLobby(net, 'Ritorno in stanza…');
    });
  }

  roomVote(net: OnlineSession, rematching: boolean): void {
    const vote = () => {
      if (this.gs.phase === 'VICTORY' && net.voteLobby()) this.d.audio.play('ui_click',{volume:.72});
    };
    this.d.hud.roomVote(net.canReselect ? vote : undefined, net.lobbyVotes,
      net.meta?.names.length, net.votedLobby, rematching || net.choosing || net.status !== 'online');
  }

  /** Every seat enters through this session and resumes from the room log. */
  private async startOnline(net: OnlineSession): Promise<void> {
    if (net.meta?.table) {
      await this.openFormats(undefined,net);
      if (this.formats?.room?.net === net) this.watchRoom(net);
      return;
    }
    const { live, token } = this.beginSession('online');
    this.watchRoom(net);
    const seat = net.seat as PlayerId;
    const opp = (seat === 0 ? 1 : 0) as PlayerId;
    const meta = net.meta!;
    const lock = new Lockstep(this.gs, { seed: meta.seed, names: [meta.names[0], meta.names[1]] });
    const run: OnlineRun = { net, lock, seat, pending: null, nacked: false, oppOnline: net.opponentOnline, desync: false, offs: [] };
    this.online = run;
    lock.onSync = (n, h) => net.report(n, h);
    this.d.hud.setOnline(net);
    this.d.hud.localSeat = seat;
    run.offs.push(
      net.on('change', () => this.netChip(run)),
      net.on('nack', (n) => {
        if (run.pending?.cid !== n.cid) return;
        if (n.reason === 'full') return this.onlineFatal(run, 'log_full');
        run.nacked = true;
        net.interrupt();
      }),
      net.on('bye', (s) => {
        if (s === opp) this.opponentLeft(run);
      }),
      net.on('fatal', (f) => this.onlineFatal(run, f.code)),
      net.on('desync', (d) => this.onlineDesync(run, d.n)),
    );
    this.netChip(run);
    try {
      lock.begin();
      // a reload (or a late reconnect) lands mid-match: the logged actions rebuild the state silently
      for (const e of net.drain()) lock.replay(e.seat, e.a);
      if (net.desyncs.length) this.onlineDesync(run, net.desyncs[0]!);
      if (net.left[opp]) this.opponentLeft(run);
      for (;;) {
        await this.playMatch(live);
        live();
        await this.onlineVictory(run, live);
        live();
      }
    } catch (err) {
      this.matchFailed(err, token);
    }
  }

  /**
   * One online decision point. The seat playing on this screen decides (pointer, keys or the test bot)
   * and sends; nothing applies locally. Both screens then take the next *legal* action from the log —
   * the same one on both — so they never disagree, whatever arrives and in whatever order.
   */
  private async onlineDecision(seat: PlayerId, ask: () => Promise<GameAction>, onRemote: () => void, live: () => void): Promise<ActEntry> {
    const run = this.online!;
    const local = seat === run.seat;
    this.clearPending(run);
    if (!local) onRemote();
    for (;;) {
      if (local && !run.pending) {
        const a = await ask();
        live();
        run.pending = { cid: run.net.act(a), a };
        run.nacked = false;
        this.d.hud.sending(seat, a);
      } else if (run.nacked) await this.resend(run, live);
      const e = await run.net.takeAct();
      live();
      if (!e) {
        if (run.net.closed) throw new Cancelled();
        continue;
      }
      if (run.pending?.cid === e.cid) run.pending = null;
      if (run.lock.check(e.seat, e.a)) return e;
      // not legal here (stale, duplicate or forged): skipped by both screens alike; if it was ours, ask again
    }
  }

  private clearPending(run: OnlineRun): void {
    run.pending = null;
    run.nacked = false;
  }

  /** The relay refused our action because another one landed first (consumed as illegal here): send it again. */
  private async resend(run: OnlineRun, live: () => void): Promise<void> {
    run.nacked = false;
    await wait(0.25);
    live();
    if (run.pending) run.pending.cid = run.net.act(run.pending.a);
  }

  private async onlinePlacement(player: PlayerId, live: () => void): Promise<PlacementDecision> {
    const e = await this.onlineDecision(
      player,
      async (): Promise<GameAction> => {
        const d = this.netBot ? await this.cpuPlacement(player, live) : await this.humanPlacement(player);
        return d.kind === 'place' ? { t: 'place', slot: d.slot } : { t: 'reroll' };
      },
      () => this.d.hud.remoteThinking(player, this.gs),
      live,
    );
    return e.a.t === 'place' ? { kind: 'place', slot: e.a.slot } : { kind: 'reroll' };
  }

  private async onlineSwap(p: PlayerId, live: () => void): Promise<SwapDecision> {
    const e = await this.onlineDecision(
      p,
      async (): Promise<GameAction> => {
        const d = this.netBot ? await this.cpuSwap(p, live) : await this.humanSwap(p);
        return d.kind === 'swap' ? { t: 'swap', a: d.a, b: d.b } : { t: 'pass' };
      },
      () => {
        this.d.hud.swapPrompt(p, this.gs, 'remote');
        this.refreshSwapSlotsFor(p);
      },
      live,
    );
    return e.a.t === 'swap' ? { kind: 'swap', a: e.a.a, b: e.a.b } : { kind: 'pass' };
  }

  /** Match over: wait for both rematch votes (each screen votes from its victory board). */
  private async onlineVictory(run: OnlineRun, live: () => void): Promise<void> {
    run.lock.syncPoint('victory');
    this.clearPending(run);
    this.rematchHud(run);
    for (;;) {
      if (run.nacked) await this.resend(run, live);
      const e = await run.net.takeAct();
      live();
      if (!e) {
        if (run.net.closed) throw new Cancelled();
        continue;
      }
      if (run.pending?.cid === e.cid) run.pending = null;
      if (!run.lock.check(e.seat, e.a)) continue;
      if (run.lock.vote(e.seat, e.a.t === 'rematch')) return;
      if (e.seat !== run.seat) this.d.audio.play('ui_net_event', { volume: 0.75 });
      this.rematchHud(run);
    }
  }

  private voteRematch(): void {
    const run = this.online;
    if (!run || this.gs.phase !== 'VICTORY' || run.pending || run.net.status !== 'online') return;
    if (run.net.left[run.seat === 0 ? 1 : 0] || run.net.choosing || run.net.votedLobby) return;
    const withdraw = run.lock.votes[run.seat];
    if (withdraw && !run.net.client.reselect) return;
    const a: GameAction = { t: withdraw ? 'withdraw' : 'rematch' };
    run.pending = { cid: run.net.act(a), a };
    run.nacked = false;
    this.rematchHud(run);
  }

  private rematchHud(run: OnlineRun): void {
    if (this.online !== run || this.gs.phase !== 'VICTORY') return;
    const opp = (run.seat === 0 ? 1 : 0) as PlayerId;
    const mine = run.lock.votes[run.seat];
    this.roomVote(run.net, mine || !!run.pending);
    this.d.hud.rematchState({
      mine,
      blocked: !!run.pending || run.net.choosing || run.net.votedLobby || run.net.status !== 'online',
      cancel: run.net.client.reselect,
      theirs: run.lock.votes[opp],
      left: run.net.left[opp],
      name: this.gs.player(opp).name,
    });
  }

  /** Connection chip + a toast when the opponent drops or comes back. */
  private netChip(run: OnlineRun): void {
    if (this.online !== run) return;
    const net = run.net;
    if (this.gs.phase === 'VICTORY') this.rematchHud(run);
    const hud = this.d.hud;
    const opp = (run.seat === 0 ? 1 : 0) as PlayerId;
    const name = this.gs.player(opp).name;
    const oppOnline = net.opponentOnline;
    // side: whose line the message is about ('me' = this screen's connection, 'opp' = the other player's)
    if (run.desync) hud.netStatus('tavoli non allineati · ricaricate la pagina', 'bad', 'me');
    else if (net.status === 'connecting' || net.status === 'reconnecting') hud.netStatus('linea persa · riconnessione…', 'warn', 'me');
    else if (net.status === 'closed') hud.netStatus('disconnesso', 'bad', 'me');
    else if (net.left[opp]) hud.netStatus(`${name} ha lasciato la stanza`, 'bad', 'opp');
    else if (!oppOnline) hud.netStatus(`${name} offline · la partita aspetta`, 'warn', 'opp');
    else hud.roomConnected(net.room ?? '', 2);
    if (net.status === 'online' && oppOnline !== run.oppOnline && !net.left[opp]) {
      run.oppOnline = oppOnline;
      this.d.audio.play('ui_net_event', { volume: 0.7, rate: oppOnline ? 1.08 : 0.85 });
      hud.toast(
        oppOnline ? `<b>${esc(name)}</b> è rientrato` : `<b>${esc(name)}</b> si è disconnesso · la partita lo aspetta`,
        oppOnline ? '#6FBF73' : '#E6B84C',
      );
    }
  }

  private opponentLeft(run: OnlineRun): void {
    if (this.online !== run) return;
    this.netChip(run);
    if (this.gs.phase === 'VICTORY') {
      this.rematchHud(run);
      return;
    }
    const name = this.gs.player(run.seat === 0 ? 1 : 0).name;
    this.d.hud.notice('PARTITA INTERROTTA', `${name} ha lasciato la stanza: la partita online finisce qui.`, 'Torna al titolo', () => this.toTitle());
  }

  private onlineFatal(run: OnlineRun, code: string): void {
    if (this.online !== run) return;
    this.toTitle();
    this.d.hud.lobby.open({ error: code === 'log_full' ? 'Stanza esaurita: createne una nuova.' : onlineError(code) });
  }

  private onlineDesync(run: OnlineRun, n: number): void {
    if (this.online !== run) return;
    if (n === 0) {
      // different builds of the game: nothing can be played together
      this.toTitle();
      this.d.hud.lobby.open({ error: 'Il tuo archivio e quello dell’avversario sono versioni diverse: ricaricate entrambi la pagina.' });
      return;
    }
    run.desync = true;
    console.error(`[online] desync: the two screens disagree after ${n} actions`);
    this.netChip(run);
  }

  /** Test probe: the online lockstep as this screen sees it. */
  onlineProbe(): { seat: number; room: string | null; status: string; matchIndex: number; consumed: number; hash: string; phase: string; desync: boolean } | null {
    const run = this.online;
    if (!run) return this.formats?.onlineProbe() ?? null;
    return {
      seat: run.seat,
      room: run.net.room,
      status: run.net.status,
      matchIndex: run.lock.matchIndex,
      consumed: run.lock.consumed,
      hash: stateHash(this.gs, run.lock.matchIndex),
      phase: this.gs.phase,
      desync: run.desync,
    };
  }
}
