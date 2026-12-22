import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { CAPTAIN_SLOT, CATEGORIES } from '../config/categories';
import {
  BOARD,
  FACE_YAW,
  LOSER_KNOCK,
  LOSER_REST,
  PEDESTAL,
  PLAYER_COLORS,
  SLAB,
  WINNER_REST,
  duelAnchor,
  panelBounds,
  slotCenter,
  tablePan,
  type PlayerId,
} from '../engine/layout';
import { physics } from '../engine/Physics';
import type { Slab } from '../engine/SlabFactory';
import { brassOf } from '../vfx/cards/brass';
import { victoryEasel } from '../vfx/cards/formations';
import { newFrame, type Frame } from '../vfx/cards/Double';
import { IN_LINE, breakable, type Shattered } from '../vfx/cards/shatter';
import type { FxScope, VFXManager } from '../vfx/VFXManager';
import type { HUDController } from '../ui/HUDController';
import { markUnsealed } from './archiveRecord';
import type { SynergyEngine } from './SynergyEngine';
import type { MatchSummary, RoundCaption, RoundResult, SuddenDeathResult } from './types';
import { FLAT, flyToSlot, hopSlab, killSlabTweens, landingFx, liftOffFx, wait } from './tableFx';
import { archetypeOf, strikeAccent } from './strikeStyles';
import {
  BREATH, CHAMPION_Y, HALL, HANDS, approach, around, breaking, championShot, charge, closeUp, counting, faceOff, facing, homing, lensAt,
  looming, raining, standing, struck, thrown, wonSway, wonTable,
} from './duelShots';

const WARM = '#FFE9CF';
const GOLD = '#E6B84C';
/** Radius of the duel floor ring under each contender (clear of the VERSUS plaque in front of the pedestal). */
const DUEL_RING_R = 0.7;
/** Clear of the pedestal foundation (its basalt step reaches baseR + 0.16) with a little margin. */
const PEDESTAL_FOOT = PEDESTAL.baseR + 0.2;

/** How hard a clash lands: an ordinary category, the one that decides the match, the sudden death. */
type ClashLevel = 0 | 1 | 2;

/** The blow (see `blow`), by clash level: the speed the loser leaves with, and how much of it goes up. */
const BLOW = { push: [15, 17, 19], lift: [1.2, 1.6, 2] } as const;
/** A knock-out: the loser's way to the backboard, and how fast it wheels on it (either way). */
const KNOCKOUT = {
  1: { velocity: [10, 4.4, -24], wheel: 2.5 },
  2: { velocity: [12, 4.2, -30], wheel: 4.5 },
} as const;
/**
 * The loser hangs in pieces, by clash level (s): from the break to the outcome, told as the picture falls into line,
 * from there to the moment time runs backwards, and how long the lens then stays on it, until it has closed in its
 * seat. A round that ends like this is a third of a second longer than one that does not.
 */
export const HANG = { told: [0.42, 0.5, 0.55], after: [0.5, 1.35, 1.5], home: [0.66, 0.9] } as const;
/** The archive writes VS over the table (`Flock.versus`): how long it can be read, and from when to when besides. */
const VERSUS_HOLD = 0.75;
const VERSUS_BURST = 1.3;
/** How long somebody takes to go back into the print. */
const INSIDE = 0.26;
/** Seconds after the blow when what is left of the winner's own effects on it is put away: the frozen room is the loser's. */
const ACCENT_ENDS = 0.42;
/** How far from the middle of the loser's face the blow is felt, on the side it comes from. */
const WOUND = 0.27;
/** A slab of unit mass turning around its own width, height and thickness: how much push it takes. */
const INERTIA = {
  x: (SLAB.H ** 2 + SLAB.D ** 2) / 12,
  y: (SLAB.W ** 2 + SLAB.D ** 2) / 12,
  z: (SLAB.W ** 2 + SLAB.H ** 2) / 12,
} as const;
const rnd = (a: number, b: number): number => a + Math.random() * (b - a);

/** Where a beaten slab comes to rest on the stage (offsets shared with the HUD zone solver: layout.ts). */
function restOf(loser: PlayerId): Frame {
  const sign = loser === 1 ? 1 : -1;
  const { x, y, z, pitch, yaw, roll } = LOSER_REST;
  const out = newFrame();
  duelAnchor(loser, out.p);
  out.p.set(out.p.x + sign * x, out.p.y + y, out.p.z + z);
  out.q.setFromEuler(new THREE.Euler(pitch, -sign * FACE_YAW + sign * yaw, -sign * roll));
  return out;
}

/**
 * The 3D showdown: per category the two rival slabs rise from their slots, face off under
 * the key light, the numbers tick up, the winner charges and strikes, the loser goes to pieces and mends on its way
 * back to the table (`shatter`), its scar filled with brass, while the next two rise. Sudden death between captains
 * and the victory wave.
 * Where the camera stands at each beat is in `duelShots`.
 * Everything here is staging: results come from the GameState, nothing is decided in this file.
 */
export class Showdown {
  private readonly vfx: VFXManager;
  private readonly hud: HUDController;
  private readonly synergy: SynergyEngine;
  private readonly slabs: [(Slab | null)[], (Slab | null)[]];
  private victoryFx: FxScope | null = null;
  /** Round effects still in flight (rise, clash, standoff, sudden death): a quit mid-showdown drops them (`reset`). */
  private readonly scopes = new Set<FxScope>();
  private readonly aim = new THREE.Vector3();
  /** The loser of the round, from the blow until it leaves for its seat; null when it could not be broken. */
  private broken: Shattered | null = null;
  private readonly brass: ReturnType<typeof brassOf>;
  /** The rivals moving in on each other, before the blow. */
  private stare: FxScope | null = null;
  /** The last pair on its way back to its seats: the next round does not wait for it. */
  private homecoming: Promise<void> = Promise.resolve();
  /** One-off table duels can release their slabs as soon as the return flight lands. */
  settled(): Promise<void> {
    return this.homecoming;
  }
  /** Cuts the champion's close-up short, while it lasts (`skip`). */
  private hurry: (() => void) | null = null;
  /**
   * Session guard set by the director for the running match: throws `Cancelled`
   * once the match was quit, so a running round stops before touching HUD or table.
   */
  live: () => void = () => {};

  constructor(vfx: VFXManager, hud: HUDController, synergy: SynergyEngine, slabs: [(Slab | null)[], (Slab | null)[]]) {
    this.vfx = vfx;
    this.hud = hud;
    this.synergy = synergy;
    this.slabs = slabs;
    this.brass = brassOf(vfx);
  }

  private get sm() {
    return this.vfx.sm;
  }

  /** True while the match this showdown belongs to is still running. */
  private alive(): boolean {
    try {
      this.live();
      return true;
    } catch {
      return false;
    }
  }

  /** Drop whatever the showdown left running (table cleared, new match, back to the title). */
  reset(): void {
    for (const fx of [...this.scopes]) fx.dispose();
    this.broken = null;
    this.stare = null;
    this.brass.clear();
    this.hurry?.();
    this.homecoming = Promise.resolve();
    this.sm.impact?.out();
    this.sm.rig.handheld = 0;
    this.dropVictory();
  }

  /** The champion has the frame: the slabs are not to be picked up yet. */
  get busy(): boolean {
    return this.hurry !== null;
  }

  /** A click during the champion's close-up: on to the result. False when there is nothing to skip. */
  skip(): boolean {
    const hurry = this.hurry;
    hurry?.();
    return hurry !== null;
  }

  /** Drop whatever the victory scene left running. */
  private dropVictory(): void {
    this.victoryFx?.dispose();
    this.victoryFx = null;
    this.sm.panelSweep.park();
  }

  /** A round effect scope, tracked until it is disposed (on its own timer, or by `reset`). */
  private scope(): FxScope {
    const fx = this.vfx.scope();
    this.scopes.add(fx);
    fx.onDispose(() => this.scopes.delete(fx));
    return fx;
  }

  async intro(): Promise<void> {
    const fx = this.scope();
    this.vfx.music?.stopCharacter(0.4);
    this.vfx.music?.playPhase('showdown', { delay: 0.95, fadeIn: 1.4 });
    fx.sfx('match_showdown_intro', { volume: 0.9 });
    this.synergy.setLevel(0.3, 0.8);
    this.sm.setTurn(null);
    this.sm.setAmbience(0.72, 0.8);
    this.sm.key.setColor(WARM, 0.6);
    this.sm.key.setIntensity(1.15, 0.6);
    this.sm.key.aimAt(new THREE.Vector3(0, 1.2, 0.45));
    this.sm.pedestal.setGlow('#3A2E22', 0.4, 0.6);
    for (const p of [0, 1] as PlayerId[]) for (const s of this.sm.slots[p]) s.setState('idle');
    // the table arms itself: both score rails run a brass chase, the vault exhales
    this.sm.scoreWave(0, GOLD);
    this.sm.scoreWave(1, GOLD);
    this.sm.hazePulse(WARM, 0.7, 1.6);
    fx.shock([0, 0.4, 0.2], { strength: 0.022, duration: 0.9, radius: 1.1 });
    const rig = this.sm.rig;
    const { flock } = this.vfx;
    if (flock?.ready && !rig.calm) {
      // up from the table to the wall behind it: the whole archive takes sides, meets, and writes what is about to
      // happen. It goes off in the audience's face, and the first two rise through it
      void rig.goTo('showdown', { duration: 0.85, ease: 'power3.inOut' });
      rig.frame(HALL, { duration: 0.85, ease: 'power3.inOut' });
      void flock.versus({ hold: VERSUS_HOLD, colors: [PLAYER_COLORS[0], PLAYER_COLORS[1]] });
      void this.hud.showdownIntro(true);
      const over = await Promise.race([wait(VERSUS_BURST + VERSUS_HOLD).then(() => true), new Promise<boolean>((r) => (this.hurry = () => r(false)))]);
      this.hurry = null;
      this.live();
      if (!over) {
        // told to get on with it: they go back to their drawers from where they are
        void flock.rest(0.7);
        // (the lamp had gone down for them, and the cue that gives it back went with the act)
        this.sm.key.setIntensity(1.15, 0.5);
      }
      rig.frame(approach(0), { duration: 0.8, ease: 'power2.inOut' });
      gsap.delayedCall(1, () => fx.dispose());
      return;
    }
    // down from the table in an arc, to where the first round is seen from
    void rig.goTo('showdown', { duration: 1.5, ease: 'power3.inOut' });
    rig.frame({ yaw: 0.3, pitch: -0.1 }, { duration: 0.75, ease: 'sine.in' });
    fx.timeline().call(() => void rig.frame(approach(0), { duration: 1.1, ease: 'sine.out' }), [], 0.75);
    gsap.delayedCall(2, () => fx.dispose());
    await this.hud.showdownIntro();
    this.live();
  }

  /** Lift both slabs of a category to the duel stage. */
  private async rise(index: number): Promise<[Slab, Slab]> {
    this.live();
    const a = this.slabs[0][index];
    const b = this.slabs[1][index];
    if (!a || !b) throw new Error(`showdown: empty slot ${index}`);
    const pair: [Slab, Slab] = [a, b];
    const fx = this.scope();
    await Promise.all(
      pair.map((slab, i) => {
        const p = i as PlayerId;
        killSlabTweens(slab);
        const to = duelAnchor(p);
        const g = slab.group;
        const from = g.position.clone();
        fx.sfx('card_whoosh', {
          volume: 0.38, delay: p * 0.07, pan: tablePan(from.x), panEnd: tablePan(to.x),
          rate: p === 0 ? 1.02 : 1.09,
        });
        const ctrl = from.clone().lerp(to, 0.5).setY(2.4);
        const st = { t: 0 };
        const yaw = p === 0 ? FACE_YAW : -FACE_YAW;
        const col = PLAYER_COLORS[p];
        liftOffFx(fx, p, index, col);
        const stopTrail = fx.trail(slab.body, { color: col, width: 0.07, length: 20, intensity: 2.6 });
        return new Promise<void>((resolve) => {
          gsap.to(st, {
            t: 1,
            duration: 0.62,
            delay: p * 0.07,
            ease: 'power3.inOut',
            onUpdate: () => {
              const t = st.t;
              const u = 1 - t;
              g.position.set(
                u * u * from.x + 2 * u * t * ctrl.x + t * t * to.x,
                u * u * from.y + 2 * u * t * ctrl.y + t * t * to.y,
                u * u * from.z + 2 * u * t * ctrl.z + t * t * to.z,
              );
              g.rotation.set(FLAT * (1 - t), yaw * t, 0);
            },
            onComplete: () => {
              // quit mid-rise: the scope (trail, rings) is gone with the table, only release the round
              if (fx.isDisposed) return resolve();
              stopTrail(0.3);
              slab.sweep(0.7, 1.35);
              slab.pulse(2.0, 0.6);
              // each contender arrives in its own colour: a rim flash from its side + a duel ring on the basalt
              fx.light([to.x * 2.1, to.y + 0.3, to.z + 0.9], { color: col, intensity: 16, duration: 0.8, attack: 0.08, distance: 7 });
              // the duel mark sits right at the pedestal's foot: the ring is pushed out along the pedestal radius
              // so it lies whole on the basalt, in front of and outside its contender (P1 and P2 never overlap)
              const rx = to.x - PEDESTAL.x;
              const rz = to.z - PEDESTAL.z;
              const k = (PEDESTAL_FOOT + DUEL_RING_R) / Math.hypot(rx, rz);
              fx.shockwave([PEDESTAL.x + rx * k, 0.08, PEDESTAL.z + rz * k], {
                color: col,
                radius: DUEL_RING_R,
                duration: 0.65,
                facing: 'y',
                intensity: 1.5,
                thickness: 0.08,
              });
              resolve();
            },
          });
        });
      }),
    );
    gsap.delayedCall(1.5, () => fx.dispose());
    this.live();
    return pair;
  }

  /**
   * The two printed in the slabs come out of the glass and lean over the gap until their noses nearly touch, for as
   * long as the numbers climb.
   */
  private stareDown(pair: [Slab, Slab]): void {
    const { figures } = this.vfx;
    if (!figures) return;
    const { calm } = this.sm.rig;
    for (const slab of pair) figures.out(slab, { calm });
    if (calm) return;
    const fx = (this.stare = this.scope());
    fx.timeline().call(() => {
      const by = figures.face(pair[0], pair[1], 0.5);
      pair.forEach((slab, p) => void fx.tween(slab.group.position, { x: `+=${by[p]}`, duration: 0.5, ease: 'power2.inOut' }));
    }, [], 0.3);
  }

  /** The blow is on its way: it is no longer a matter of looks. Whoever it is for ducks back into the print. */
  private flinch(...slabs: Slab[]): void {
    this.stare?.dispose();
    this.stare = null;
    for (const slab of slabs) void this.vfx.figures?.of(slab)?.back(0.26);
  }

  /** Both slabs fly back to their own slots; one that was broken mends on the way. */
  private async settle(index: number, winner: PlayerId | null): Promise<void> {
    const { broken } = this;
    this.broken = null;
    await Promise.all(
      ([0, 1] as PlayerId[]).map((p) => {
        const slab = this.slabs[p][index];
        if (!slab) return Promise.resolve();
        if (broken?.slab === slab) {
          this.sm.rig.frame(homing(p === 1 ? 1 : -1, slotCenter(p, index), this.sm.rig.camera.aspect), { duration: 0.55, ease: 'power2.inOut' });
          return broken.mend(p, index, () => {
            if (!this.alive()) return;
            landingFx(this.vfx, p, index, PLAYER_COLORS[p], 0.55, p * 0.042);
            this.brass.mend(slab, broken.seams, broken.wound.x, broken.wound.y);
            this.sm.slots[p][index]!.setState('lose');
            slab.setDim(0.5, 1.1);
          });
        }
        return flyToSlot(slab, p, index, {
          duration: 0.55,
          apex: 2.0,
          // the beaten slab goes home without the celebratory glint (it is dimmed on arrival)
          glint: winner === null || winner === p,
          onLand: () => {
            if (this.alive()) landingFx(this.vfx, p, index, PLAYER_COLORS[p], 0.55, p * 0.042);
          },
        }).then(() => {
          if (!this.alive()) return;
          const slot = this.sm.slots[p][index]!;
          slot.setState(winner === null ? 'filled' : winner === p ? 'win' : 'lose');
          if (winner !== null && winner !== p) slab.setDim(0.5, 0.6);
        });
      }),
    );
  }

  /** Winner winds up, charges, strikes. */
  private async clash(pair: [Slab, Slab], winner: PlayerId, level: ClashLevel = 0): Promise<void> {
    const big = level === 2;
    const heavy = level >= 1;
    const loser = (winner === 0 ? 1 : 0) as PlayerId;
    const w = pair[winner];
    const l = pair[loser];
    const sign = winner === 0 ? 1 : -1; // direction of the charge along x
    const wFrom = duelAnchor(winner);
    const lAt = duelAnchor(loser);
    // with the physics no two blows are alike: how high it lands decides which way the loser reels
    const heavyBodies = physics.ready;
    const high = heavyBodies ? rnd(-0.34, 0.34) : 0.05;
    const contact = new THREE.Vector3(lAt.x - sign * 0.52, lAt.y + high, lAt.z + 0.06);
    const flareAt = new THREE.Vector3();
    const wCol = w.spec.vfx.primaryColor;
    const rig = this.sm.rig;
    const key = this.sm.key;
    const fx = this.scope();
    const tl = fx.timeline();
    const unSlow = this.vfx.registerSlowable(tl);
    fx.onDispose(unSlow);
    let stopTrail: ((fade?: number) => void) | null = null;
    this.flinch(l);
    // a knock-out ends on the backboard: the eye is on the loser until it has slid down, then on who is left
    const knockout = heavy && heavyBodies && this.hud.boardStands;
    const after = knockout ? 1.02 : 0.55;
    // the loser breaks the way the winner's nature breaks things; its pieces are cut now, not under the blow
    const pieces = this.scope();
    const broken = (this.broken = breakable(this.vfx, pieces, l, {
      by: archetypeOf(w), x: -sign * WOUND, y: high, sign, level, color: wCol,
      spot: lensAt(knockout ? raining(sign) : facing(sign)), giant: knockout ? looming(sign) : undefined,
    }));
    if (!broken) pieces.dispose();

    // anticipation: the camera slips behind the one that strikes, the key light tightens on the stage
    tl.call(() => {
      rig.dutch(-sign * (heavy ? 0.055 : 0.03), 0.3, 'power2.out');
      rig.frame(charge(sign, level), { duration: 0.34, ease: 'power2.inOut' });
      key.setAngle(0.25, 0.25);
    }, [], 0);
    // wind-up
    tl.to(w.group.position, { x: wFrom.x - sign * 0.34, z: wFrom.z + 0.12, duration: 0.2, ease: 'power2.out' }, 0);
    tl.to(w.group.rotation, { z: sign * 0.16, y: (winner === 0 ? FACE_YAW : -FACE_YAW) + sign * 0.18, duration: 0.2, ease: 'power2.out' }, 0);
    tl.to(l.group.position, { x: lAt.x + sign * 0.06, duration: 0.2, ease: 'power1.out' }, 0);
    tl.call(() => {
      // The charge covers the whole stage in 210 ms. The crest of the
      // recording is near 460 ms, so enter late and cross the centreline.
      fx.sfx('card_whoosh', {
        volume: heavy ? 0.72 : 0.6, rate: 1.15, offset: 0.27, duration: 0.25,
        pan: -sign * 0.36, panEnd: sign * 0.4,
      });
      w.pulse(heavy ? 3.2 : 2.4, 0.5);
      stopTrail = fx.trail(w.body, { color: wCol, width: 0.3, length: 14, intensity: 1.7 });
      // charge-up: the air is pulled into the winner
      fx.burst({
        count: heavy ? 34 : 20,
        at: [wFrom.x - sign * 0.34, wFrom.y, wFrom.z + 0.2],
        ring: { radius: [0.9, 1.5], axis: 'x' },
        velocity: { radial: [-5.5, -3.5] },
        life: [0.14, 0.24],
        size: [0.018, 0.04],
        color: [wCol, '#FFF2DC'],
        shape: 'spark',
        stretch: 0.06,
        intensity: [2, 3],
      });
    }, [], 0.16);
    // dash
    tl.to(w.group.position, { x: lAt.x - sign * 1.0, y: wFrom.y + high * 0.4, z: lAt.z + 0.05, duration: 0.15, ease: 'power3.in' }, 0.22);
    tl.to(w.group.rotation, { z: -sign * 0.08, y: 0, duration: 0.15, ease: 'power3.in' }, 0.22);
    for (const t of [0.27, 0.32]) {
      tl.call(() => {
        // (whoever leans out of it has left the print: its echo has nobody to show)
        const portrait = this.vfx.figures?.of(w) ? 0 : 0.6;
        const g = fx.ghost(w, { color: wCol, opacity: 0.5, intensity: 1.3, portrait, duration: 0.26 });
        fx.tween(g.opacity, { value: 0, duration: 0.24, ease: 'power1.in' });
      }, [], t);
    }
    // impact
    tl.call(() => {
      stopTrail?.(0.22);
      fx.sfx('clash_hit', { volume: big ? 1 : heavy ? 0.94 : 0.84, rate: big ? 0.8 : heavy ? 0.91 : 1, pan: sign * 0.26 });
      if (!broken) fx.sfx('clash_crack', { volume: heavy ? 0.78 : 0.66, delay: 0.045, pan: sign * 0.34, panEnd: sign * 0.57 });
      fx.burst({
        count: big ? 76 : heavy ? 56 : 40,
        at: contact,
        velocity: { dir: [sign, 0.35, 0.4], cone: 1.1, speed: [3, 8.5] },
        life: [0.25, 0.65],
        size: [0.014, 0.032],
        color: [wCol, '#FFF2DC', '#FFC46B'],
        gravity: 7,
        shape: 'spark',
        stretch: 3.4,
        intensity: [1.35, 2.2],
      });
      // glass shards thrown clear of the loser, tumbling down to the table
      // (when it goes to pieces itself, a few, up and behind it: they hang there with it, clear of the counters)
      const own = broken && !knockout;
      fx.burst({
        count: own ? 9 : big ? 44 : heavy ? 32 : 22,
        at: contact,
        spread: 0.18,
        velocity: { dir: own ? [sign * 0.6, 1, -0.5] : [sign, 0.45, 0.3], cone: 1.0, speed: own ? [2.4, 5.4] : [1.5, 4.6] },
        life: [0.6, 1.15],
        size: [0.05, 0.15],
        endScale: 0.7,
        color: ['#DDE6EE', '#FFFFFF', '#AEBBC8'],
        gravity: 9.5,
        drag: 0.6,
        shape: 'shard',
        solid: 'glass',
        crowd: 7,
        // they stay for a few rounds: the table shows the fight it has been through
        linger: 16,
        spin: [-14, 14],
        intensity: [1.2, 1.9],
      });
      // the blow travels through the air: dust rolls away, the splinters of the rounds before hop on the table
      fx.gust(contact, big ? 5 : heavy ? 4 : 3, big ? 4.2 : 3.2);
      // back-spray on the winner's side and a breath of dust rolling over the basalt under the hit
      fx.burst({
        count: 14,
        at: contact,
        velocity: { dir: [-sign, 0.5, 0.2], cone: 0.7, speed: [1.2, 3.2] },
        life: [0.2, 0.45],
        size: [0.018, 0.035],
        color: ['#FFF2DC', wCol],
        gravity: 6,
        shape: 'spark',
        stretch: 4,
        intensity: [1.6, 2.4],
      });
      fx.burst({
        count: heavy ? 18 : 10,
        at: [contact.x, 0.12, contact.z],
        ring: { radius: [0.3, 0.9] },
        velocity: { radial: [1.2, 2.8] },
        life: [0.6, 1.1],
        size: [0.3, 0.5],
        endScale: 2.2,
        color: ['#8E877B', '#6E675D'],
        drag: 3,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.14, 0.24],
      });
      fx.shockwave(contact, { color: wCol, radius: big ? 2.6 : heavy ? 2.1 : 1.7, duration: 0.42, facing: 'camera', intensity: 1.3 });
      fx.shockwave(contact, { color: '#FFF4E4', radius: big ? 1.3 : 0.9, duration: 0.22, facing: 'camera', intensity: 1.25, thickness: 0.065 });
      fx.shockwave([contact.x, 0.06, contact.z], { color: wCol, radius: big ? 4.6 : heavy ? 3.8 : 2.9, duration: 0.65, facing: 'y', intensity: 1.3, thickness: 0.05 });
      // razor X-flare & star on the contact point, drawn just in front of the two slabs: at `contact` itself the
      // flare would sit behind both slabs' faces and the depth test would cut away all but the gap between them
      fx.camera.getWorldPosition(flareAt).sub(contact).normalize().multiplyScalar(0.45).add(contact);
      // Keep the bright core on the point of contact. The two lights and the screen flash add to the sparks.
      fx.slash(flareAt, { angle: 0.52 * sign, length: big ? 3.0 : 2.15, width: 0.032, color: '#FFF4E4', duration: 0.22, intensity: 2.2 });
      fx.slash(flareAt, { angle: -0.68 * sign, length: big ? 2.4 : 1.7, width: 0.026, color: wCol, duration: 0.26, intensity: 1.85 });
      fx.burst({ count: 1, at: flareAt, life: 0.18, size: big ? 0.38 : 0.26, endScale: 0.15, color: '#FFF4E4', shape: 'star', intensity: 2.6, spin: 3 });
      fx.light(contact, { color: wCol, intensity: big ? 24 : heavy ? 17 : 12, duration: 0.4, distance: 7 });
      this.sm.impact?.fire(contact, { color: wCol, intensity: big ? 54 : heavy ? 40 : 30, duration: big ? 0.68 : 0.5 });
      fx.flash(wCol, big ? 0.13 : heavy ? 0.1 : 0.075, 0.16);
      fx.shake(big ? 0.62 : heavy ? 0.52 : 0.42);
      fx.fov(big ? -3 : heavy ? -2.3 : -1.6);
      fx.hitStop(big ? 0.13 : heavy ? 0.1 : 0.075, 0.04);
      fx.haze(wCol, big ? 1.2 : heavy ? 0.9 : 0.6, 1);
      // the hit bends the air: refraction ring + a blink of chromatic split, camera thrown off level
      fx.shock(contact, { strength: big ? 0.055 : heavy ? 0.042 : 0.03, duration: 0.55, radius: 0.85 });
      fx.post('chroma', big ? 0.006 : heavy ? 0.0045 : 0.003, 0.03, 'none');
      rig.dutch(sign * (big ? 0.11 : heavy ? 0.085 : 0.055), 0.05, 'power2.out');
      rig.kick(sign * (heavy ? 0.16 : 0.1), 0.03, 0);
      rig.frame(broken && !knockout ? breaking(sign) : struck(sign), { duration: 0.07, ease: 'power2.out' });
      if (knockout) {
        // time stretches while it crosses the hall, and the lens goes with it
        if (broken) pieces.ramp(0.34, { in: 0.05 });
        else fx.ramp(0.34, { in: 0.05, hold: 0.24, out: 0.3 });
        fx.timeline().call(() => void rig.frame(thrown(sign), { duration: 0.5, ease: 'power2.out' }), [], 0.12);
      }
      key.setIntensity(heavy ? 1.5 : 1.3, 0.04);
      if (!broken) this.vfx.cracks.strike(l, { color: '#FFF4E4', at: [0.18 * -sign, 0.07 + high], duration: big ? 2.2 : 1.6, scar: big ? 0.32 : 0.22 });
      // the whole table feels it
      for (const p of [0, 1] as PlayerId[]) {
        this.slabs[p].forEach((s, i) => {
          if (!s || s === w || s === l) return;
          const d = Math.abs(slotCenter(p, i).x - contact.x);
          if (heavyBodies && heavy) physics.brace(s.group, 1.6);
          hopSlab(s, (heavy ? 0.05 : 0.028) * Math.max(0.35, 1 - d / 9), 0.02 + d * 0.022, contact);
        });
      }
      // the winner's own signature on the blow (archetype accent, kintsugi layer for a mythic): effects only
      const accent = broken ? this.scope() : fx;
      strikeAccent(accent, w, l, contact, sign, level);
      if (accent !== fx) gsap.delayedCall(ACCENT_ENDS, () => accent.dispose({ stopSounds: false }));
      if (heavyBodies) this.blow(fx, pair, winner, contact, level);
      if (!broken) return;
      // from here on the pieces keep the time: the timeline of the blow no longer slows down with the room
      unSlow();
      if (!knockout) broken.strike(restOf(loser));
      // it never reached the board: it goes to pieces where it is
      else fx.timeline().call(() => broken.strike(), [], 0.8);
    }, [], 0.37);
    tl.call(() => {
      fx.post('chroma', 0, 0.45);
      rig.dutch(0, 1.0, 'elastic.out(1, 0.55)');
      key.setIntensity(1.15, 0.5);
    }, [], 0.46);
    if (!broken) tl.call(() => l.setDim(0.35, 0.4), [], 0.5);
    if (heavyBodies) {
      // the two bodies are on their own from the impact on: the timeline only waits for them
      if (!broken) tl.set({}, {}, knockout ? 1.75 : heavy ? 1.4 : 1.04);
    } else {
      // knockback (offsets shared with the HUD zone solver: layout.ts)
      const knock = LOSER_KNOCK;
      const lRest = LOSER_REST;
      const lYaw = loser === 0 ? FACE_YAW : -FACE_YAW;
      if (!broken) {
        tl.to(l.group.position, { x: lAt.x + sign * knock.x[level], y: lAt.y + knock.y, z: lAt.z + knock.z, duration: 0.24, ease: 'power3.out' }, 0.38);
        tl.to(l.group.rotation, { z: -sign * knock.roll[level], y: lYaw + sign * knock.yaw, x: knock.pitch, duration: 0.24, ease: 'power3.out' }, 0.38);
        tl.to(l.group.position, { x: lAt.x + sign * lRest.x, y: lAt.y + lRest.y, z: lAt.z + lRest.z, duration: 0.42, ease: 'power2.inOut' }, 0.62);
        tl.to(l.group.rotation, { z: -sign * lRest.roll, y: lYaw + sign * lRest.yaw, x: lRest.pitch, duration: 0.42, ease: 'power2.inOut' }, 0.62);
      }
      // winner recoils to its mark
      tl.to(w.group.position, { x: wFrom.x + sign * WINNER_REST.x, z: wFrom.z + WINNER_REST.z, duration: 0.4, ease: 'power2.out' }, 0.42);
      tl.to(w.group.rotation, { z: 0, y: winner === 0 ? FACE_YAW : -FACE_YAW, duration: 0.4, ease: 'power2.out' }, 0.42);
    }
    if (broken) await this.hang(fx, broken, w, winner, level, knockout);
    else {
      tl.call(() => {
        rig.frame(standing(sign, level), { duration: heavy ? 0.8 : 0.6, ease: 'power2.inOut' });
        this.hud.hushWord();
      }, [], after - 0.07);
      tl.call(() => this.cheer(fx, w, winner, heavy), [], after);
      await new Promise<void>((r) => {
        tl.eventCallback('onComplete', () => r());
        fx.onDispose(r); // dropped by reset(): the killed timeline never completes
      });
    }
    unSlow();
    gsap.delayedCall(1.6, () => fx.dispose());
  }

  /**
   * The loser hangs in the air in pieces, and time with it: the lens goes round them, and the outcome is told among
   * them. Resolves when it may be.
   */
  private async hang(fx: FxScope, broken: Shattered, w: Slab, winner: PlayerId, level: ClashLevel, onBoard: boolean): Promise<void> {
    await broken.broke;
    if (fx.isDisposed) return;
    const { rig } = this.sm;
    const sign = winner === 0 ? 1 : -1;
    const told = HANG.told[level];
    const whole = told + HANG.after[level];
    const tl = fx.timeline();
    if (onBoard) {
      tl.call(() => void rig.frame(raining(sign), { duration: IN_LINE - 0.02, ease: 'power2.inOut' }), [], 0.02);
      tl.call(() => void rig.frame(standing(sign, level), { duration: 1.25, ease: 'sine.inOut' }), [], IN_LINE + 0.12);
    } else {
      tl.call(() => void rig.frame(facing(sign), { duration: IN_LINE - 0.08, ease: 'power2.inOut' }), [], 0.08);
      tl.call(() => void rig.frame(around(sign), { duration: whole - IN_LINE + 0.06, ease: 'sine.in' }), [], IN_LINE + 0.03);
    }
    tl.call(() => this.hud.hushWord(), [], 0.1);
    tl.call(() => this.cheer(fx, w, winner, level > 0), [], told);
    await new Promise<void>((r) => {
      tl.call(() => r(), [], told);
      fx.onDispose(r);
    });
  }

  /** The one left standing takes the light. */
  private cheer(fx: FxScope, w: Slab, winner: PlayerId, heavy: boolean): void {
    const sign = winner === 0 ? 1 : -1;
    const from = duelAnchor(winner);
    fx.sfx('round_win', { volume: heavy ? 0.78 : 0.64, rate: heavy ? 0.95 : 1.05, pan: -sign * 0.38 });
    w.sweep(0.7, 1.8);
    w.pulse(heavy ? 3.4 : 2.6, 0.9);
    this.vfx.figures?.of(w)?.lean(0, 0.5).look(sign * 0.3, 0.1);
    // embers lift off the winner
    fx.burst({
      count: heavy ? 30 : 18,
      at: [from.x + sign * 0.2, from.y - 0.3, from.z + 0.15],
      spread: [0.45, 0.6, 0.1],
      velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.6, 1.8] },
      life: [0.6, 1.1],
      size: [0.018, 0.04],
      color: [w.spec.vfx.primaryColor, PLAYER_COLORS[winner], '#FFE7A8'],
      gravity: -0.8,
      drag: 0.8,
      shape: 'ember',
      intensity: [1.6, 2.6],
    });
    if (heavy) this.sm.hazePulse(PLAYER_COLORS[winner], 1, 1.4);
    this.sm.key.setAngle(0.3, 0.5);
  }

  /**
   * Two weights meet. The loser takes the push at the point where it was hit, so it reels one way or the other; the
   * winner takes the same push back. The magnets of the stage catch both, at the poses the HUD keeps clear
   * (layout.ts). The blow that decides the match is too much for them: the loser is thrown against the backboard and
   * goes to pieces there (a phone has no board: there the magnets hold, and it only reels further). A loser that breaks
   * at the blow is no body any more: its pieces have their own way (`shatter`).
   */
  private blow(fx: FxScope, pair: [Slab, Slab], winner: PlayerId, contact: THREE.Vector3, level: ClashLevel): void {
    const loser = (winner === 0 ? 1 : 0) as PlayerId;
    const sign = winner === 0 ? 1 : -1;
    const lAt = duelAnchor(loser);
    const wAt = duelAnchor(winner);
    const push = BLOW.push[level];
    const lift = BLOW.lift[level];
    const back = -0.17 * push;
    // the arms of the lever are shorter than the real ones: at full length a slab this thin would spin like a coin
    const up = (contact.y - lAt.y) * 0.42;
    const out = rnd(0.11, 0.17);
    const velocity = new THREE.Vector3(sign * push, lift, back);
    const spin = new THREE.Vector3(
      (up * back - out * lift) / INERTIA.x,
      (sign * (out * push + 0.5 * back)) / INERTIA.y,
      (-sign * (0.5 * lift + up * push)) / INERTIA.z,
    );
    const yaw = loser === 0 ? FACE_YAW : -FACE_YAW;
    const rest = LOSER_REST;
    const flung = level > 0 && this.hud.boardStands ? KNOCKOUT[level as 1 | 2] : null;
    if (flung) {
      velocity.set(sign * flung.velocity[0], flung.velocity[1], flung.velocity[2]);
      // it leans back on the way, as the board does
      spin.set(-2.2, sign * rnd(0.7, 3.2), rnd(-flung.wheel, flung.wheel));
    }
    const color = pair[loser].spec.vfx.primaryColor;
    const { broken } = this;
    let onWay = flung !== null;
    if (flung || !broken) physics.toss(pair[loser].group, {
      velocity,
      spin,
      home: flung ? undefined : {
        position: new THREE.Vector3(lAt.x + sign * rest.x, lAt.y + rest.y, lAt.z + rest.z),
        rotation: new THREE.Euler(rest.pitch, yaw + sign * rest.yaw, -sign * rest.roll),
        pull: { rate: 9, damping: 0.55 },
        turn: { rate: 11, damping: 0.3 },
      },
      onHit: (at, speed) => {
        if (onWay && at.z < BOARD.z + 0.6) {
          onWay = false;
          if (broken) broken.strike();
          else physics.cling(pair[loser].group, level === 2 ? 0.3 : 0.16);
          this.hud.strikeBoard(at, color);
          this.thud(fx, at, 14, color, true);
        } else this.thud(fx, at, speed, color);
      },
    });
    physics.toss(pair[winner].group, {
      velocity: new THREE.Vector3(sign * 3, 0, -0.5),
      spin: new THREE.Vector3(0, -sign * 4, (sign * up * push * 0.5) / INERTIA.z),
      home: {
        position: new THREE.Vector3(wAt.x + sign * WINNER_REST.x, wAt.y, wAt.z + WINNER_REST.z),
        rotation: new THREE.Euler(0, -yaw, 0),
        pull: { rate: 11, damping: 0.85 },
        turn: { rate: 12, damping: 0.45 },
      },
    });
  }

  /** A slab thrown in a duel runs into the table, into another slab, or (the first time) into the backboard. */
  private thud(fx: FxScope, at: THREE.Vector3, speed: number, color: string, board = false): void {
    const k = Math.min(1, speed / 14);
    fx.sfx('card_place', { volume: 0.2 + 0.7 * k, rate: 1 - 0.2 * k, pan: tablePan(at.x) });
    fx.burst({
      count: Math.round(5 + 26 * k),
      at,
      velocity: { dir: board ? [0, 0.6, 1] : [0, 1, 0.3], cone: 1.1, speed: [1.2, 2 + 4 * k] },
      life: [0.2, 0.5],
      size: [0.016, 0.036],
      color: ['#FFD9A0', '#FFF2DC', color],
      gravity: 8,
      shape: 'spark',
      stretch: 4,
      intensity: [1.6, 2.6],
    });
    if (k < 0.35) return;
    fx.shake(0.3 * k);
    if (board) {
      if (!this.broken) fx.sfx('clash_crack', { volume: 0.5, rate: 0.85, pan: at.x > 0 ? 0.4 : -0.4 });
      fx.shockwave([at.x, at.y, at.z + 0.2], { color, radius: 1.5, duration: 0.4, facing: 'camera', intensity: 1.8 });
      fx.light([at.x, at.y, at.z + 0.9], { color, intensity: this.broken ? 9 : 26, duration: 0.5, distance: 7 });
      fx.gust(at, 3, 2.6);
      fx.burst({
        count: 10,
        at: [at.x, at.y, at.z + 0.15],
        spread: 0.25,
        velocity: { dir: [0, 0.5, 1], cone: 1, speed: [1, 3.4] },
        life: [0.6, 1.1],
        size: [0.05, 0.12],
        endScale: 0.7,
        color: ['#DDE6EE', '#FFFFFF', '#AEBBC8'],
        gravity: 9.5,
        drag: 0.6,
        shape: 'shard',
        solid: 'glass',
        crowd: 7,
        linger: 16,
        spin: [-14, 14],
        intensity: [1.2, 1.9],
      });
      return;
    }
    fx.burst({
      count: Math.round(12 * k),
      at: [at.x, at.y + 0.03, at.z],
      ring: { radius: [0.1, 0.4] },
      velocity: { radial: [0.8, 2.2] },
      life: [0.5, 0.9],
      size: [0.16, 0.3],
      endScale: 2,
      color: ['#B8AE9E', '#8E877B'],
      drag: 3,
      shape: 'smoke',
      blend: 'alpha',
      intensity: [0.16, 0.3],
    });
    fx.shockwave([at.x, 0.06, at.z], { color, radius: 0.6 + 0.7 * k, duration: 0.4, facing: 'y', intensity: 1.2 * k, thickness: 0.06 });
  }

  /** Equal totals: both charge, meet in the middle, recoil. */
  private async standoff(pair: [Slab, Slab]): Promise<void> {
    const fx = this.scope();
    const tl = fx.timeline();
    const unSlow = this.vfx.registerSlowable(tl);
    fx.onDispose(unSlow);
    const mid = new THREE.Vector3(0, 1.38, 0.5);
    const rig = this.sm.rig;
    this.flinch(...pair);
    // nobody has the upper hand: the lens goes straight in, and is thrown straight back
    rig.frame({ dolly: 0.1, pitch: -0.04 }, { duration: 0.32, ease: 'power2.in' });
    tl.call(() => void rig.frame({ dolly: -0.05 }, { duration: 0.12, ease: 'power3.out' }), [], 0.35);
    tl.call(() => void rig.frame({}, { duration: 0.7, ease: 'power2.inOut' }), [], 0.5);
    pair.forEach((s, p) => {
      const a = duelAnchor(p as PlayerId);
      const sign = p === 0 ? 1 : -1;
      tl.to(s.group.position, { x: a.x - sign * 0.25, duration: 0.18, ease: 'power2.out' }, 0);
      tl.to(s.group.position, { x: -sign * 0.52, duration: 0.14, ease: 'power3.in' }, 0.2);
      if (physics.ready) {
        // equal weights: each is thrown back as hard as the other, and caught
        tl.call(() => {
          const twist = rnd(-1, 1);
          physics.toss(s.group, {
            velocity: new THREE.Vector3(-sign * 11, 1, -0.6),
            spin: new THREE.Vector3(-2, sign * rnd(-6, 3), sign * (4 + 4 * twist)),
            home: {
              position: new THREE.Vector3(a.x + sign * 0.05, a.y, a.z),
              rotation: new THREE.Euler(0, sign * FACE_YAW, 0),
              pull: { rate: 10, damping: 0.6 },
              turn: { rate: 11, damping: 0.32 },
            },
          });
        }, [], 0.35);
        tl.set({}, {}, 0.95);
        return;
      }
      tl.to(s.group.position, { x: a.x + sign * 0.05, duration: 0.45, ease: 'power2.out' }, 0.36);
      tl.to(s.group.rotation, { z: sign * 0.22, duration: 0.14, ease: 'power2.out' }, 0.34);
      tl.to(s.group.rotation, { z: 0, duration: 0.45, ease: 'elastic.out(1, 0.5)' }, 0.48);
    });
    tl.call(() => {
      fx.sfx('clash_standoff', { volume: 0.8 });
      fx.sfx('clash_hit', { volume: 0.7, rate: 0.92 });
      this.hud.hushWord();
      fx.burst({
        count: 70,
        at: mid,
        velocity: { dir: [0, 1, 0.3], cone: Math.PI * 0.55, speed: [2.5, 6] },
        life: [0.25, 0.55],
        size: [0.02, 0.045],
        color: [PLAYER_COLORS[0], PLAYER_COLORS[1], '#FFF2DC'],
        gravity: 6,
        shape: 'spark',
        stretch: 4,
        intensity: [2, 3],
      });
      fx.shockwave(mid, { color: '#FFF2DC', radius: 1.5, duration: 0.4, facing: 'camera', intensity: 2 });
      fx.shockwave([mid.x, 0.06, mid.z], { color: '#FFF2DC', radius: 2.8, duration: 0.6, facing: 'y', intensity: 1.1, thickness: 0.05 });
      fx.light(mid, { color: '#FFE9CF', intensity: 12, duration: 0.4, distance: 7 });
      this.sm.impact?.fire(mid, { color: '#FFE9CF', intensity: 28, duration: 0.5 });
      fx.shake(0.35);
      fx.hitStop(0.06, 0.05);
      fx.shock(mid, { strength: 0.024, duration: 0.5, radius: 0.7 });
      rig.kick(0, -0.05, 0);
    }, [], 0.34);
    await new Promise<void>((r) => {
      tl.eventCallback('onComplete', () => r());
      fx.onDispose(r); // dropped by reset(): the killed timeline never completes
    });
    unSlow();
    gsap.delayedCall(1.5, () => fx.dispose());
  }

  async round(r: RoundResult, scores: [number, number], plate?: RoundCaption): Promise<void> {
    const cat = CATEGORIES[r.index]!;
    const rig = this.sm.rig;
    this.sm.key.setColor(WARM, 0.4);
    // out to the side of this round while its slabs leave their seats, then round to face them
    const fx = this.scope();
    rig.handheld = HANDS.rise;
    rig.frame(approach(r.index), { duration: 0.5, ease: 'sine.inOut' });
    fx.timeline()
      .call(() => void rig.frame(faceOff(r.index), { duration: 0.75, ease: 'power2.inOut' }), [], 0.42)
      .call(() => fx.dispose(), [], 1.2);
    const platePromise = this.hud.roundPlate(r.index, cat.code, cat.label, plate);
    for (const side of this.slabs) if (side[r.index]) this.vfx.figures?.prepare(side[r.index]!);
    const pair = await this.rise(r.index);
    // the seal breaks under the spotlight: the stat strips print their real values only now
    pair.forEach((slab) => {
      slab.setSealed(false);
      slab.pulse(1.6, 0.35);
    });
    markUnsealed(pair.map((slab) => slab.spec.id));
    this.stareDown(pair);
    await platePromise;
    this.live();
    this.hud.setDuelAnchors(duelAnchor(0), duelAnchor(1));
    rig.frame(counting(r.index), { duration: 2.2, ease: 'sine.inOut' });
    rig.handheld = HANDS.count;
    // synergy filaments of each slab flare as their bonus is counted
    await this.hud.duelCount(r, (side, part) => {
      if (!this.alive()) return;
      if (part === 'synergy') this.synergy.flare(side, r.index);
      if (part === 'captain') this.slabs[side][CAPTAIN_SLOT]?.pulse(2.2, 0.6);
    });
    this.live();
    // staging only: the blow that takes the majority of the seven categories (or the captains' duel) lands harder
    const decisive = r.winner !== null && (r.index === CAPTAIN_SLOT || (scores[r.winner] >= 4 && scores[r.winner] - r.points < 4));
    // the closer it is, the longer the vault holds its breath
    const tense = decisive || (r.winner !== null && r.margin <= 3);
    if (tense) {
      rig.frame(BREATH, { duration: 0.6, ease: 'power2.inOut' });
      // Pull the room back for the short intake of breath before the decisive hit.
      this.vfx.audio.duckMusic(0.52, 0.78, 0.22, 0.35);
    }
    // the operator's hands go with the stakes
    if (tense) rig.handheld = decisive ? HANDS.decisive : HANDS.tense;
    await wait(tense ? 0.5 : 0.18);
    this.live();
    if (r.winner === null) await this.standoff(pair);
    else await this.clash(pair, r.winner, decisive ? 1 : 0);
    this.live();
    rig.handheld = HANDS.after;
    this.hud.duelOutcome(r);
    if (r.winner !== null) {
      const lit = Math.min(7, scores[r.winner]);
      this.sm.setScore(r.winner, lit);
      this.sm.scoreCascade(r.winner, lit - 1, r.points);
      this.sm.hazePulse(PLAYER_COLORS[r.winner], decisive ? 0.8 : 0.5, 0.9);
    }
    const inPieces = this.broken !== null;
    const after = inPieces ? HANG.after[decisive ? 1 : 0] : decisive ? 0.75 : 0.4;
    await wait(after - INSIDE);
    this.live();
    for (const slab of pair) void this.vfx.figures?.of(slab)?.back(INSIDE);
    await wait(INSIDE);
    this.live();
    this.hud.clearDuel();
    this.homecoming = this.settle(r.index, r.winner).then(() => {
      if (this.alive()) pair.forEach((s) => s.setDim(r.winner === null ? 0 : s === pair[r.winner] ? 0 : 0.5, 0.4));
    });
    // the pieces are seen home before the next two rise
    await wait(inPieces ? HANG.home[decisive ? 1 : 0] : 0.2);
    this.live();
  }

  async suddenDeath(r: SuddenDeathResult): Promise<void> {
    const fx = this.scope();
    const post = this.vfx.rm.post;
    const rig = this.sm.rig;
    this.vfx.music?.playPhase('sudden_death', { delay: 0.8, fadeIn: 1.2 });
    // the dedicated heartbeat stinger (sudden_death.mp3)
    fx.sfx('sudden_death', { volume: 1 });
    this.sm.setAmbience(0.35, 0.6);
    this.sm.key.setColor('#FFD9A0', 0.5);
    // the vault closes in: colour drains from all but the two seats and the brass (the grade's sudden-death look),
    // the frame tilts and creeps forward, the edges beat in brass
    this.vfx.rm.grading.set('sudden', 0.9);
    fx.post('vignette', 1, 0.8);
    post.edgeColor.value.set(GOLD);
    fx.timeline({ repeat: 6, repeatDelay: 0.42 }).fromTo(post.edgeGlow, { value: 0.8 }, { value: 0, duration: 0.5, ease: 'power2.out' });
    rig.frame({ lens: 0.16, pitch: -0.04, roll: 0.045 }, { duration: 2.4, ease: 'sine.inOut' });
    rig.handheld = HANDS.sudden;
    gsap.delayedCall(9, () => fx.dispose());
    await this.hud.suddenDeathIntro();
    await this.homecoming;
    const pair = await this.rise(CAPTAIN_SLOT);
    pair.forEach((s) => s.setDim(0, 0.3));
    // brass auras
    pair.forEach((_, p) => {
      const a = duelAnchor(p as PlayerId);
      fx.shockwave([a.x, 0.08, a.z], { color: GOLD, radius: 1.6, duration: 0.8, facing: 'y', intensity: 2 });
      fx.burst({
        count: 40,
        at: [a.x, 0.4, a.z],
        ring: { radius: [0.5, 0.8] },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [1.2, 2.6] },
        life: [0.6, 1.1],
        size: [0.02, 0.05],
        color: [GOLD, PLAYER_COLORS[p as PlayerId]],
        gravity: -1,
        shape: 'ember',
        intensity: [1.6, 2.4],
      });
      // each captain keeps a slow crown of embers in its own colour while the totals are read
      fx.stream({
        rate: 22,
        duration: 3.2,
        count: 0,
        at: [a.x, a.y - 0.75, a.z],
        ring: { radius: [0.6, 0.78] },
        velocity: { dir: [0, 1, 0], cone: 0.12, speed: [0.5, 1.1], swirl: [0.9, 1.5] },
        life: [0.7, 1.2],
        size: [0.016, 0.034],
        color: [GOLD, PLAYER_COLORS[p as PlayerId]],
        gravity: -0.4,
        shape: 'ember',
        intensity: [1.6, 2.4],
      });
    });
    // one captain, then the other: a look each, cut on the light that runs over the glass
    fx.letterbox(0.8, 0.22);
    for (const p of [0, 1] as PlayerId[]) {
      const s = pair[p];
      rig.cut(closeUp(s.group, rig.camera.aspect, p === 0 ? 1 : -1), { roll: p === 0 ? 0.03 : -0.03 });
      rig.frame({ dolly: 0.08, yaw: p === 0 ? 0.05 : -0.05 }, { duration: 1.1, ease: 'sine.out' });
      s.pulse(3, 1);
      s.sweep(0.75, 1.6);
      this.vfx.figures?.out(s, { calm: rig.calm });
      fx.sfx('vfx_aura', { volume: 0.7, rate: p === 0 ? 1 : 1.12, pan: p === 0 ? -0.4 : 0.4 });
      await wait(0.82);
      this.live();
    }
    fx.letterbox(0, 0.3);
    rig.cut('showdown', { dolly: -0.05 });
    rig.frame({ lens: 0.14 }, { duration: 2.6, ease: 'sine.inOut' });
    this.stareDown(pair);
    this.hud.setDuelAnchors(duelAnchor(0), duelAnchor(1));
    await this.hud.suddenDeathCount(r);
    this.live();
    if (r.coin) fx.sfx('mythic_coin', { volume: 0.5, pitchJitter: 0 });
    rig.frame(BREATH, { duration: 0.6, ease: 'power2.inOut' });
    rig.handheld = HANDS.decisive;
    await wait(0.55);
    this.live();
    await this.clash(pair, r.winner, 2);
    this.live();
    this.hud.suddenDeathOutcome(r);
    this.sm.scoreWave(r.winner, GOLD);
    await wait((this.broken ? HANG.after[2] : 0.8) - INSIDE);
    this.live();
    for (const slab of pair) void this.vfx.figures?.of(slab)?.back(INSIDE);
    await wait(INSIDE);
    this.live();
    this.hud.clearDuel();
    this.homecoming = this.settle(CAPTAIN_SLOT, r.winner);
    this.sm.setAmbience(0.72, 0.6);
  }

  /**
   * The match is decided: cut to the champion (the MVP, or the captain if the best of the match lost it) rising from
   * its seat, then up and away until the whole winning side is in frame, its slabs lifting in a wave. `onVerdict`:
   * the moment the result may be told.
   */
  async victory(s: MatchSummary, onVerdict: () => void): Promise<void> {
    this.dropVictory();
    await this.homecoming;
    this.live();
    onVerdict();
    const fx = (this.victoryFx = this.vfx.scope());
    const w = s.winner;
    const col = PLAYER_COLORS[w];
    for (const side of this.slabs) for (const slab of side) slab?.setSealed(false);
    const rig = this.sm.rig;
    rig.handheld = 0;
    this.vfx.restoreEnv(0.6);
    this.synergy.setLevel(1, 0.8);
    this.sm.setTurn(w);
    this.sm.setScore(w, Math.min(7, s.scores[w]));
    this.vfx.music?.playPhase('victory', { loop: false, delay: 2.0, fadeIn: 1.4 });
    fx.sfx('match_victory', { volume: 1 });
    // the winner's colour tints the room's warm light, it never floods it: the key stays a warm white leaning to the
    // side's colour, the haze and the flash only breathe it (in the side's pure colour, the key and a haze at full
    // strength washed the whole frame red or blue, slabs, portraits and the vault behind them)
    const tint = (k: number): string => `#${new THREE.Color('#FFE9CF').lerp(new THREE.Color(col), k).getHexString()}`;
    fx.haze(col, 0.55, 2.2);
    fx.flash(tint(0.4), 0.16, 0.6);
    fx.shock(slotCenter(w, 5), { strength: 0.03, duration: 1.0, radius: 1.2 });
    this.sm.key.setColor(tint(0.3), 0.8);
    this.sm.key.setIntensity(1.3, 0.8);

    // the winner's score rail runs a victory chase, the loser's goes dark
    this.sm.scoreWave(w, '#FFE7A8', 3);

    const row = this.slabs[w];
    const mvpSlot = s.mvp && s.mvp.player === w ? s.mvp.slot : -1;
    const lose = (w === 0 ? 1 : 0) as PlayerId;
    this.slabs[lose].forEach((slab) => slab?.setDim(0.55, 1.2));
    const starSlot = mvpSlot >= 0 ? mvpSlot : CAPTAIN_SLOT;
    const star = row[starSlot];
    const raised = star && !rig.calm ? star : null;
    if (star && raised) {
      this.sm.slots[w][starSlot]!.release();
      await this.champion(fx, star, slotCenter(w, starSlot), col);
      this.live();
    }
    void rig.goTo('victory', { duration: 1.8, ease: 'power2.inOut' });
    rig.frame({ ...wonTable(w === 0 ? -1 : 1, rig.camera.aspect), roll: 0 }, { duration: 1.8, ease: 'power2.inOut' });
    // over the side that lost, everybody else in the archive makes the champion's portrait
    const easel = victoryEasel(w === 0 ? -1 : 1, rig.camera.aspect);
    if (star && easel) void this.vfx.flock?.portrait(star, easel);

    // a bar of light sweeps the winner's panel, outer edge → centre, twice; the key spot follows it
    const b = panelBounds(w);
    const sweep = this.sm.panelSweep;
    sweep.color.value.set(col).lerp(new THREE.Color('#FFE7A8'), 0.55);
    sweep.place(b.x0, b.x1, b.z0, b.z1, SLAB.D + 0.03, w === 1);
    fx.onDispose(() => sweep.park());
    fx.timeline({ delay: 0.3 })
      .set(sweep.opacity, { value: 0.85 })
      .fromTo(sweep.pos, { value: -0.3 }, { value: 1.3, duration: 1.1, ease: 'power2.inOut' })
      .fromTo(sweep.pos, { value: -0.3 }, { value: 1.3, duration: 1.6, ease: 'power1.inOut' }, '+=0.45')
      .to(sweep.opacity, { value: 0, duration: 0.5 }, '-=0.5')
      .call(() => sweep.park());
    const outer = w === 0 ? b.x0 + 0.6 : b.x1 - 0.6;
    const inner = w === 0 ? b.x1 - 0.6 : b.x0 + 0.6;
    const mid = (b.x0 + b.x1) / 2;
    const beam = { x: outer };
    const aim = this.aim;
    const track = (): void => this.sm.key.aimAt(aim.set(beam.x, 0.1, -0.05));
    track();
    fx.timeline({ delay: 0.3 })
      .to(beam, { x: inner, duration: 1.4, ease: 'power2.inOut', onUpdate: track })
      .to(beam, { x: mid, duration: 1.6, ease: 'sine.inOut', onUpdate: track });

    // winner's slabs rise in a wave and stay levitating over their slots, losers sink a little in the dark
    row.forEach((slab, i) => {
      if (!slab) return;
      slab.setDim(0, 0.4);
      const base = slotCenter(w, i);
      const hover = i === mvpSlot ? 0.9 : 0.34 + (i % 2) * 0.05;
      const tilt = i === mvpSlot ? -0.5 : FLAT + 0.42;
      const breathe = { z: 0.05, duration: 1.5 + (i % 3) * 0.17, ease: 'sine.inOut', yoyo: true, repeat: -1 };
      if (slab === raised) {
        // already up, from its close-up: it leans back to the camera that climbs
        const tl = fx.timeline({ delay: 0.15 });
        tl.to(slab.group.position, { y: base.y + hover, duration: 1.4, ease: 'sine.inOut' }, 0);
        tl.to(slab.group.rotation, { x: tilt, y: 0, z: 0, duration: 1.4, ease: 'sine.inOut' }, 0);
        tl.to(slab.body.position, breathe);
        return;
      }
      const tl = fx.timeline({ delay: 0.25 + i * 0.09 });
      // the jaws of its dock let go of it
      tl.call(() => this.sm.slots[w][i]!.release());
      tl.to(slab.group.position, { y: base.y + 0.58, duration: 0.32, ease: 'power2.out' });
      tl.to(slab.group.rotation, { x: FLAT + 0.55, duration: 0.32, ease: 'power2.out' }, '<');
      tl.call(() => {
        if (!this.alive()) return;
        slab.sweep(0.8, 2);
        slab.pulse(2.6, 0.8);
        this.sm.slots[w][i]!.flare(2, 0.9);
        fx.burst({
          count: 18,
          at: [base.x, 0.3, base.z],
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [2, 4] },
          life: [0.5, 0.9],
          size: [0.02, 0.05],
          color: [col, '#FFE7A8'],
          gravity: 4,
          shape: 'spark',
          stretch: 3,
          intensity: [1.8, 2.6],
        });
        fx.shockwave([base.x, 0.07, base.z], { color: col, radius: 1.1, duration: 0.5, facing: 'y', intensity: 1.4, thickness: 0.06 });
      });
      // magnetic levitation: the slab settles on a cushion above its slot, tilted to the camera, and breathes
      tl.to(slab.group.position, { y: base.y + hover, duration: 0.7, ease: 'sine.inOut' }, '+=0.12');
      tl.to(slab.group.rotation, { x: tilt, duration: 0.7, ease: 'sine.inOut' }, '<');
      tl.to(slab.body.position, breathe);
    });
    // the MVP hovers highest, under its own brass light
    if (mvpSlot >= 0 && row[mvpSlot]) {
      const slab = row[mvpSlot]!;
      const c = slotCenter(w, mvpSlot);
      fx.timeline({ delay: 1.6 }).call(() => {
        if (!this.alive()) return;
        slab.pulse(3, 1.2);
        slab.sweep(1, 2);
        fx.light([c.x, 1.6, c.z], { color: GOLD, intensity: 18, duration: 1.4, distance: 6 });
        fx.shockwave([c.x, 0.07, c.z], { color: GOLD, radius: 1.7, duration: 0.8, facing: 'y', intensity: 1.8, thickness: 0.05 });
      });
    }
    // embers keep lifting off the winning panel while the result is read
    fx.stream({
      rate: 24,
      duration: 8,
      count: 0,
      at: [mid, 0.2, (b.z0 + b.z1) / 2],
      spread: [(b.x1 - b.x0) / 2, 0.05, (b.z1 - b.z0) / 2],
      velocity: { dir: [0, 1, 0], cone: 0.22, speed: [0.4, 1.3] },
      life: [1.6, 2.8],
      size: [0.016, 0.038],
      color: [col, '#FFE7A8', GOLD],
      gravity: -0.25,
      drag: 0.4,
      shape: 'ember',
      intensity: [1.3, 2.3],
    });
    // and the camera never quite stops: a slow swing around the table
    rig.sway = wonSway(rig.camera.aspect);
    await wait(1.2);
    this.live();
  }

  /** The champion's own shot: it rises from its seat turning once, and stands in the light until the camera leaves. */
  private async champion(fx: FxScope, slab: Slab, seat: THREE.Vector3, color: string): Promise<void> {
    const rig = this.sm.rig;
    const inwards = -Math.sign(seat.x);
    const look = new THREE.Vector3(seat.x, CHAMPION_Y, seat.z);
    killSlabTweens(slab);
    slab.setDim(0, 0.2);
    this.sm.key.aimAt(this.aim.copy(look));
    this.sm.key.setAngle(0.2, 0.3);
    fx.letterbox(0.8, 0.25);
    rig.cut(championShot(seat, rig.camera.aspect), { pitch: -0.05, roll: inwards * 0.035 });
    rig.frame({ dolly: 0.1, yaw: -inwards * 0.12, roll: 0 }, { duration: 2, ease: 'sine.out' });
    const rise = fx.timeline();
    rise.to(slab.group.position, { y: CHAMPION_Y, duration: 0.95, ease: 'power3.out' }, 0);
    rise.to(slab.group.rotation, { x: -0.05, z: 0, duration: 0.8, ease: 'power2.out' }, 0);
    rise.fromTo(slab.group.rotation, { y: slab.group.rotation.y - inwards * Math.PI * 2 }, { y: inwards * 0.3, duration: 1.15, ease: 'power3.out' }, 0);
    fx.sfx('card_whoosh', { volume: 0.62, rate: 0.9, pan: -inwards * 0.42, panEnd: 0 });
    fx.shockwave([seat.x, 0.07, seat.z], { color: GOLD, radius: 1.8, duration: 0.8, facing: 'y', intensity: 2, thickness: 0.05 });
    fx.light([seat.x + inwards * 0.9, 1.5, seat.z + 1.3], { color: '#FFE7A8', intensity: 20, duration: 1.8, attack: 0.3, distance: 6 });
    fx.burst({
      count: 46,
      at: [seat.x, 0.25, seat.z],
      ring: { radius: [0.35, 0.7] },
      velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1.6, 4.4], swirl: [0.6, 1.6] },
      life: [0.7, 1.5],
      size: [0.016, 0.042],
      color: [color, '#FFE7A8', GOLD],
      gravity: 1.6,
      drag: 0.8,
      shape: 'ember',
      intensity: [1.8, 2.8],
    });
    this.vfx.figures?.prepare(slab);
    rise.call(() => {
      slab.sweep(0.8, 2.2);
      slab.pulse(3.2, 1.1);
      // and out of the glass, to take the applause
      this.vfx.figures?.out(slab);
    }, [], 0.62);
    await Promise.race([wait(1.75), new Promise<void>((r) => (this.hurry = r))]);
    this.hurry = null;
    rise.kill();
    fx.letterbox(0, 0.6);
    this.sm.key.setAngle(0.3, 0.8);
  }
}
