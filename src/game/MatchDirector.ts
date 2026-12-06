import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { RendererManager } from '../engine/RendererManager';
import type { SceneManager, SlotAnchor } from '../engine/SceneManager';
import type { SlabFactory, Slab } from '../engine/SlabFactory';
import type { AudioManager } from '../engine/AudioManager';
import { PEDESTAL, PLAYER_COLORS, pedestalAnchor, slotCenter, type PlayerId } from '../engine/layout';
import { ROSTER, getCharacter, type CharacterEntry } from '../data/roster';
import type { VFXManager } from '../vfx/VFXManager';
import type { EntranceDirector } from '../vfx/EntranceDirector';
import type { HUDController } from '../ui/HUDController';
import { GameState } from './GameState';
import { CpuOpponent, previewLine } from './CpuOpponent';
import { SynergyEngine } from './SynergyEngine';
import { Showdown } from './Showdown';
import { MODIFIERS } from './rules';
import { mulberry32, randomSeed } from './pool';
import { ejectSlab, flyToSlot, hopSlab, killSlabTweens, landingFx, snapToSlot, wait } from './tableFx';
import { TitleAttract } from './attract';
import type { MatchMode, PlacementDecision, StatLine, SwapDecision } from './types';

export interface DirectorDeps {
  rm: RendererManager;
  sm: SceneManager;
  vfx: VFXManager;
  audio: AudioManager;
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

const emptyRow = (): (Slab | null)[] => [null, null, null, null, null, null, null];

/** Pitch of the slab presented on the pedestal (tilted towards the overhead camera). */
// -0.8 ≈ square to the idle camera. Keep clear of ~-0.55…-0.72: there the glass mirrors the room's
// front softbox (env) and the front fill light straight into the lens (white veil + glare spot).
const PRESENT_TILT = -0.8;

/**
 * Orchestrates a whole match on the Monolith Table: drives the GameState from player
 * input / CPU decisions and stages every step (reveals, flights, rerolls, swaps,
 * synergy filaments, showdown, victory) with camera, light, SFX and HUD.
 */
export class MatchDirector {
  readonly gs = new GameState();
  readonly synergy: SynergyEngine;
  readonly slabs: [(Slab | null)[], (Slab | null)[]] = [emptyRow(), emptyRow()];
  private readonly showdown: Showdown;
  private readonly d: DirectorDeps;
  private cpu: [CpuOpponent, CpuOpponent];
  private pedestalSlab: Slab | null = null;
  private readonly attract: TitleAttract;
  private galleryProps: Slab[] = [];
  private session = 0;
  private input: InputMode = { kind: 'none' };
  private hovered: SlotAnchor | null = null;
  /** The hover comes from a dossier column (pointer over the HUD, not over the canvas). */
  private hudHover = false;
  private canvas: HTMLCanvasElement | null = null;
  private readonly ndc = new THREE.Vector2(-10, -10);
  private pointerActive = false;
  /** The last aim came from a touch tap: it picks on click but never drives the per-frame hover. */
  private touchAim = false;
  private idleTween: gsap.core.Animation | null = null;
  private lastMode: MatchMode = 'cpu';
  private inGallery = false;
  /** Seconds the CPU "thinks" are multiplied by this (autoplay runs faster). */
  cpuPace = 1;
  /** Autoplay: skip each entrance shortly after it starts. */
  autoSkipEntrances = false;
  /** Autoplay settings (?autoplay&speed=N&skip): applied to CPU-vs-CPU demo matches only. */
  demo = { speed: 1, skip: false };
  /** Phase log (tests / debugging). */
  readonly phaseLog: string[] = [];

  constructor(d: DirectorDeps) {
    this.d = d;
    // the gallery panel is sized from the UI scale: re-centre the pedestal beside it on resize
    d.rm.onResize(() => {
      if (this.inGallery) this.sm.rig.lensShift = d.hud.galleryShift();
    });
    this.synergy = new SynergyEngine(d.sm.fxRoot, d.audio);
    this.showdown = new Showdown(d.vfx, d.hud, this.synergy, this.slabs);
    this.attract = new TitleAttract(d.sm, d.vfx, d.factory);
    this.synergy.onLinkUp = (player, a, b, color) => this.linkUpFx(player, a, b, color);
    const rng = mulberry32(randomSeed());
    this.cpu = [new CpuOpponent(rng, 0.8), new CpuOpponent(rng, 0.84)];
    this.gs.on((e) => {
      if (e.type === 'phase') this.phaseLog.push(e.phase);
    });
    d.hud.handlers = {
      start: (mode) => void this.startMatch(mode),
      gallery: () => this.openGallery(),
      galleryClose: () => this.toTitle(),
      galleryPlay: (id) => void this.playGallery(id),
      reroll: () => this.requestReroll(),
      swapConfirm: () => this.confirmSwap(),
      swapPass: () => this.passSwap(),
      // rematch: the winner draws first, so the loser gets the last word in the final swap
      rematch: () => {
        // ignore a double click: the first one already left VICTORY synchronously
        if (this.gs.phase !== 'VICTORY' || !this.gs.summary) return;
        void this.startMatch(this.lastMode, { first: this.gs.summary.winner });
      },
      title: () => this.toTitle(),
      quit: () => this.toTitle(),
      slotKey: (i) => this.slotKey(i),
      slotHover: (i) => this.hoverFromHud(i),
    };
  }

  private get sm(): SceneManager {
    return this.d.sm;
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
    // touch has no hover: aim on press, and keep the aim through the lift (pointerleave fires before click)
    canvas.addEventListener('pointerdown', aim);
    canvas.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      this.ndc.set(-10, -10);
      this.pointerActive = false;
    });
    canvas.addEventListener('click', () => this.onCanvasClick());
    window.addEventListener('keydown', (e) => this.onKey(e));
  }

  private onCanvasClick(): void {
    const active = this.d.entrance.active;
    if (active) {
      active.skip();
      return;
    }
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
    }
  }

  private onKey(e: KeyboardEvent): void {
    // text fields own their keys; the volume slider must not swallow the hotkeys
    if (e.target instanceof HTMLInputElement && e.target.type !== 'range') {
      if (e.key === 'Escape') e.target.blur();
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'm') {
      this.d.audio.toggleMute();
      return;
    }
    if (k === ' ' || k === 'enter') {
      const active = this.d.entrance.active;
      if (active) {
        e.preventDefault();
        active.skip();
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
      else if (this.gs.phase !== 'TITLE') {
        // the quit dialog doubles as a pause: choreography, CPU and showdown freeze until it closes
        const scale = gsap.globalTimeline.timeScale();
        gsap.globalTimeline.timeScale(0);
        void this.d.hud.confirmQuit().then((yes) => {
          if (gsap.globalTimeline.timeScale() === 0) gsap.globalTimeline.timeScale(scale);
          if (yes) this.toTitle();
        });
      }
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
    this.d.audio.play('ui_hover', { volume: 1.6, rate: 0.62 });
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
    this.d.audio.play('ui_click', { volume: 0.7, rate: picks.length === 2 ? 1.12 : 1 });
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
  update(dt: number, t: number): void {
    this.synergy.update(dt, t);
    if (this.input.kind === 'place' || this.input.kind === 'swap') {
      // only a hovering pointer (mouse/pen) tracks the table every frame; a touch tap aims once, on click
      const tracking = this.pointerActive && !this.touchAim;
      if (!tracking || this.d.entrance.active) {
        if (this.hovered && !tracking && !this.hudHover) this.setHover(null);
      } else this.syncHover();
    }
    this.attract.update(t);
    this.d.hud.frame(this.sm.rig.camera);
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
      if (!silent) this.d.audio.play('ui_hover', { volume: 0.45 });
      this.synergy.highlight(slot.player, slot.index);
      this.d.hud.previewSlot(slot.index);
      // the pedestal slab leans towards the hovered slot: faces it, rolls into it, drifts a hair its way
      const ps = this.pedestalSlab;
      if (ps && this.gs.phase === 'DRAFT_PLACE') {
        const base = pedestalAnchor();
        const dx = slot.center.x - base.x;
        const dz = slot.center.z - base.z;
        const yaw = THREE.MathUtils.clamp(Math.atan2(dx, 9) * 0.85, -0.55, 0.55);
        const lean = { duration: 0.35, ease: 'power2.out', overwrite: 'auto' as const };
        gsap.to(ps.group.rotation, { x: PRESENT_TILT - dz * 0.05, y: yaw, z: -Math.sign(dx) * 0.05, ...lean });
        gsap.to(ps.group.position, { x: base.x + dx * 0.025, z: base.z + dz * 0.04, ...lean });
      }
    } else {
      this.synergy.highlight(null, null);
      this.d.hud.previewSlot(null);
      const ps = this.pedestalSlab;
      if (ps && this.gs.phase === 'DRAFT_PLACE') {
        const base = pedestalAnchor();
        const back = { duration: 0.4, ease: 'power2.out', overwrite: 'auto' as const };
        gsap.to(ps.group.rotation, { x: PRESENT_TILT, y: 0, z: 0, ...back });
        gsap.to(ps.group.position, { x: base.x, z: base.z, ...back });
      }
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
     Table housekeeping
     ────────────────────────────────────────────────────────────── */
  private clearTable(): void {
    this.d.factory.discardPrepared();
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
      const slab = this.slabs[player][slot];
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

  /** Back to the title screen (cancels any match in progress). */
  toTitle(): void {
    this.session++;
    gsap.globalTimeline.timeScale(1);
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
    this.sm.pedestal.setGlow('#3A2E22', 0.6, 0.6);
    this.d.hud.showTitle(this.lastMode);
    // attract mode: slow cinematic shots around the vault, the pedestal cycling through the archive's finest
    this.attract.start();
  }

  /* ──────────────────────────────────────────────────────────────
     Archive Gallery: browse the roster and play any entrance on the table
     ────────────────────────────────────────────────────────────── */
  openGallery(): void {
    this.session++;
    this.cancelInput();
    this.inGallery = true;
    gsap.globalTimeline.timeScale(1);
    this.attract.stop();
    this.clearTable();
    this.sm.rig.orbitSpeed = 0;
    // keep the pedestal centred in the space right of the gallery panel (its width follows the UI scale)
    this.sm.rig.lensShift = this.d.hud.galleryShift();
    void this.sm.rig.goTo('gallery', { duration: 1.4, ease: 'power3.inOut' });
    this.d.hud.hideTitle();
    this.d.hud.openGallery();
    // a few specimens on the table so table-wide effects have something to shake
    const pick = ROSTER.filter((_, i) => i % 23 === 5).slice(0, 6);
    void this.d.factory.preload(pick).then(() => {
      if (!this.inGallery) return;
      pick.forEach((c, i) => {
        const s = this.d.factory.create(c);
        const p = (i % 2) as PlayerId;
        const slot = [1, 4, 2][Math.floor(i / 2)]!;
        snapToSlot(s, p, slot);
        this.sm.slabRoot.add(s.group);
        this.sm.slots[p][slot]!.occupied = true;
        this.sm.slots[p][slot]!.setState('filled');
        s.setDim(0.25, 0.01);
        this.galleryProps.push(s);
      });
    });
  }

  async playGallery(id: string): Promise<void> {
    const c = getCharacter(id);
    if (!c || !this.inGallery) return;
    const token = ++this.session;
    this.d.entrance.skipActive();
    // the dossier answers the click at once; the slab follows as soon as its portrait + shaders are ready
    this.d.hud.galleryPlaying(c);
    const slab = await this.d.factory.createReady(c);
    if (token !== this.session || !this.inGallery) {
      slab.dispose();
      return;
    }
    if (this.pedestalSlab) this.pedestalSlab.dispose();
    this.pedestalSlab = slab;
    this.d.factory.trim([c.imagePath, ...this.galleryProps.map((s) => s.spec.imagePath)]);
    const h = this.d.entrance.play({
      character: c,
      slab,
      tableSlabs: this.galleryProps,
      cameraAfter: 'gallery',
      onTitle: (card) => this.d.hud.mythicTitle(card),
    });
    await h.done;
  }

  /* ──────────────────────────────────────────────────────────────
     Match flow
     ────────────────────────────────────────────────────────────── */
  async startMatch(mode: MatchMode, opts: { seed?: number; first?: PlayerId } = {}): Promise<void> {
    this.session++;
    const token = this.session;
    const live = () => {
      if (token !== this.session) throw new Cancelled();
    };
    this.cancelInput();
    this.d.entrance.skipActive();
    this.inGallery = false;
    this.sm.rig.lensShift = 0;
    this.d.hud.closeGallery();
    this.lastMode = mode;
    // autoplay speed / auto-skip belong to the demo only, never to a human match
    const isDemo = mode === 'demo';
    gsap.globalTimeline.timeScale(isDemo ? this.demo.speed : 1);
    this.autoSkipEntrances = isDemo && this.demo.skip;
    this.attract.stop();
    this.clearTable();
    this.d.vfx.restoreEnv(0.4);
    this.sm.rig.orbitSpeed = 0;
    this.d.hud.hideTitle();
    try {
      this.gs.newMatch({ mode, seed: opts.seed, first: opts.first });
      const deck = this.gs.deck!;
      // previous match slabs are gone (clearTable): keep this deck's portraits, drop the oldest leftovers
      this.d.factory.trim([...deck.main, ...deck.spares].map((c) => c.imagePath));
      // portraits: the opening draws now, the rest streamed one at a time (idle-paced) so loading never
      // competes with a reveal; the first pedestal slab compiles while the modifier is announced
      await this.d.factory.preload(deck.main.slice(0, 2));
      live();
      this.d.factory.prepare(deck.main[0]!);
      void this.d.factory.stream([...deck.main.slice(2), ...deck.spares]);

      this.d.hud.matchStart(this.gs);
      void this.sm.rig.goTo('idle', { duration: 1.6, ease: 'power3.inOut' });
      await this.announceModifier();
      live();
      this.gs.beginDraft();
      while (!this.gs.draftDone) {
        await this.draftTurn(live);
        live();
      }
      await this.finalSwap(live);
      live();
      await this.runShowdown(live);
    } catch (err) {
      if (err instanceof Cancelled) return;
      // never leave the players on a frozen table: log (tests still catch it), fall back to the title
      console.error('[MatchDirector] match aborted:', err);
      if (token === this.session) {
        this.toTitle();
        this.d.hud.toast('ERRORE · partita interrotta, ritorno al titolo', '#E83828');
      }
    }
  }

  private async announceModifier(): Promise<void> {
    const def = MODIFIERS[this.gs.modifier];
    const fx = this.d.vfx.scope();
    fx.sfx(def.id === 'standard' ? 'rarity_rare' : 'rarity_epic', { volume: 0.7 });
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
    const slab = await this.d.factory.createReady(c);
    live();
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
    if (this.autoSkipEntrances) gsap.delayedCall(0.4, () => h.skip());
    await h.done;
    live();
    return slab;
  }

  /** After the entrance: tilt the slab towards the overhead camera and let it float. */
  private presentOnPedestal(slab: Slab): void {
    killSlabTweens(slab);
    const base = pedestalAnchor();
    gsap.to(slab.group.position, { x: base.x, y: base.y + 0.18, z: base.z, duration: 0.6, ease: 'power2.out' });
    gsap.to(slab.group.rotation, { x: PRESENT_TILT, y: 0, z: 0, duration: 0.6, ease: 'power2.out' });
    this.idleTween?.kill();
    this.idleTween = gsap.to(slab.body.position, { y: 0.045, duration: 1.3, ease: 'sine.inOut', yoyo: true, repeat: -1, delay: 0.6 });
  }

  private async draftTurn(live: () => void): Promise<void> {
    const gs = this.gs;
    const player = gs.turn;
    this.sm.setTurn(player);
    this.d.hud.turn(player, gs);
    let c = gs.draw();
    let slab = await this.reveal(c, live);
    gs.revealDone();
    this.prepareUpcoming();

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
      this.d.hud.rerolled(player, c);
      this.pedestalSlab = null;
      await ejectSlab(this.d.vfx, slab);
      live();
      c = gs.reroll();
      this.d.hud.update(gs);
      slab = await this.reveal(c, live);
      gs.revealDone();
      this.prepareUpcoming();
    }
  }

  /** Build + precompile the next pedestal slabs (next draw, next reroll spare) while the player decides. */
  private prepareUpcoming(): void {
    for (const next of this.gs.upcoming(1)) this.d.factory.prepare(next);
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
    if (p.isCpu) return this.cpuPlacement(player, live);
    this.d.hud.placePrompt(player, this.gs);
    return new Promise((resolve, reject) => {
      this.input = { kind: 'place', player, resolve, reject };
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
    this.slabs[player][slot] = slab;
    const anchor = this.sm.slots[player][slot]!;
    anchor.occupied = true;
    // the landing target stays lit (and flares) while the slab flies in: click, key or CPU alike
    anchor.setState('hover');
    this.d.hud.placed(player, slot, c, this.gs);
    this.d.audio.play('card_whoosh', { volume: 0.5, pan: player === 0 ? -0.3 : 0.3 });
    this.sm.pedestal.setGlow('#3A2E22', 0.6, 0.5);
    const heavy = c.rarity === 'mythic' ? 1.35 : c.rarity === 'epic' ? 1.12 : 1;
    const flight = this.d.vfx.scope();
    await flyToSlot(slab, player, slot, {
      trail: { fx: flight, color: c.rarity === 'mythic' ? '#E6B84C' : PLAYER_COLORS[player] },
      onLand: () => {
        // state first: landingFx's LED flash then decays to the 'filled' level instead of being overwritten
        anchor.setState('filled');
        landingFx(this.d.vfx, player, slot, PLAYER_COLORS[player], heavy);
        // the neighbours feel the weight
        this.slabs[player].forEach((s, i) => {
          if (!s || i === slot) return;
          const d = slotCenter(player, i).distanceTo(slotCenter(player, slot));
          if (d < 4.2) hopSlab(s, 0.03 * heavy * (1 - d / 5), 0.015 + d * 0.02);
        });
      },
    });
    gsap.delayedCall(0.6, () => flight.dispose());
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
    await this.d.hud.swapIntro();
    live();
    while (gs.phase === 'FINAL_SWAP') {
      const p = gs.swapTurn;
      this.sm.setTurn(p);
      let decision: SwapDecision;
      if (gs.player(p).isCpu) {
        this.d.hud.swapPrompt(p, gs, true);
        this.refreshSwapSlotsFor(p);
        await wait((0.7 + Math.random() * 0.5) * this.cpuPace);
        live();
        decision = this.cpu[p].planSwap(gs, p);
        if (decision.kind === 'swap') {
          this.sm.slots[p][decision.a]!.setState('swapPick');
          this.sm.slots[p][decision.b]!.setState('swapPick');
          await wait(0.45 * this.cpuPace);
          live();
        }
      } else {
        this.d.hud.swapPrompt(p, gs, false);
        decision = await new Promise<SwapDecision>((resolve, reject) => {
          this.input = { kind: 'swap', player: p, picks: [], resolve, reject };
          this.refreshSwapSlots();
        });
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

  private refreshSwapSlotsFor(p: PlayerId): void {
    for (const pl of [0, 1] as PlayerId[]) this.sm.slots[pl].forEach((s) => s.setState(pl === p ? 'available' : 'locked'));
  }

  private async animateSwap(p: PlayerId, a: number, b: number, live: () => void): Promise<void> {
    const sa = this.slabs[p][a]!;
    const sb = this.slabs[p][b]!;
    this.d.audio.play('ui_swap', { volume: 0.9, pan: p === 0 ? -0.4 : 0.4 });
    for (const s of [sa, sb]) s.setHover(false);
    await Promise.all([
      flyToSlot(sa, p, b, { duration: 0.75, apex: 1.7, spin: 0.5, onLand: () => landingFx(this.d.vfx, p, b, '#E6B84C', 0.8) }),
      flyToSlot(sb, p, a, { duration: 0.75, apex: 2.5, spin: -0.5, onLand: () => landingFx(this.d.vfx, p, a, '#E6B84C', 0.8) }),
    ]);
    live();
    this.slabs[p][a] = sb;
    this.slabs[p][b] = sa;
    this.refreshSwapSlotsFor(p);
  }

  /* ── showdown ───────────────────────────────────────────────── */
  private async runShowdown(live: () => void): Promise<void> {
    const gs = this.gs;
    this.showdown.live = live;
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
    this.d.hud.update(gs);
    await this.showdown.victory(summary);
    live();
    this.d.hud.victory(summary, gs);
  }
}
