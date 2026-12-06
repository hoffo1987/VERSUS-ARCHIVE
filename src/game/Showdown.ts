import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { CAPTAIN_SLOT, CATEGORIES } from '../config/categories';
import { PLAYER_COLORS, duelAnchor, slotCenter, type PlayerId } from '../engine/layout';
import type { Slab } from '../engine/SlabFactory';
import type { VFXManager } from '../vfx/VFXManager';
import type { HUDController } from '../ui/HUDController';
import type { SynergyEngine } from './SynergyEngine';
import type { MatchSummary, RoundResult, SuddenDeathResult } from './types';
import { FLAT, flyToSlot, glassCrack, killSlabTweens, landingFx, wait } from './tableFx';

const FACE_YAW = 0.36;
const WARM = '#FFE9CF';

/**
 * The 3D showdown: per category the two rival slabs rise from their slots, face off under
 * the key light, the numbers tick up, the winner charges and strikes, the loser's glass cracks,
 * then both return to the table. Sudden death between captains and the victory wave.
 */
export class Showdown {
  private readonly vfx: VFXManager;
  private readonly hud: HUDController;
  private readonly synergy: SynergyEngine;
  private readonly slabs: [(Slab | null)[], (Slab | null)[]];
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

  async intro(): Promise<void> {
    const fx = this.vfx.scope();
    fx.sfx('rarity_epic', { volume: 0.6 });
    this.synergy.setLevel(0.3, 0.8);
    this.sm.setTurn(null);
    this.sm.setAmbience(0.72, 0.8);
    this.sm.key.setColor(WARM, 0.6);
    this.sm.key.setIntensity(1.15, 0.6);
    this.sm.key.aimAt(new THREE.Vector3(0, 1.2, 0.45));
    this.sm.pedestal.setGlow('#3A2E22', 0.4, 0.6);
    for (const p of [0, 1] as PlayerId[]) for (const s of this.sm.slots[p]) s.setState('idle');
    void this.sm.rig.goTo('showdown', { duration: 1.4, ease: 'power3.inOut' });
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
    const fx = this.vfx.scope();
    fx.sfx('card_whoosh', { volume: 0.55 });
    await Promise.all(
      pair.map((slab, p) => {
        killSlabTweens(slab);
        const to = duelAnchor(p as PlayerId);
        const g = slab.group;
        const from = g.position.clone();
        const ctrl = from.clone().lerp(to, 0.5).setY(2.4);
        const st = { t: 0 };
        const yaw = p === 0 ? FACE_YAW : -FACE_YAW;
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
              slab.sweep(0.7, 1.2);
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

  /** Both slabs fly back to their own slots. */
  private async settle(index: number, winner: PlayerId | null): Promise<void> {
    await Promise.all(
      ([0, 1] as PlayerId[]).map((p) => {
        const slab = this.slabs[p][index];
        if (!slab) return Promise.resolve();
        return flyToSlot(slab, p, index, {
          duration: 0.55,
          apex: 2.0,
          onLand: () => {
            if (this.alive()) landingFx(this.vfx, p, index, PLAYER_COLORS[p], 0.55);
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
  private async clash(pair: [Slab, Slab], winner: PlayerId, big = false): Promise<void> {
    const loser = (winner === 0 ? 1 : 0) as PlayerId;
    const w = pair[winner];
    const l = pair[loser];
    const sign = winner === 0 ? 1 : -1; // direction of the charge along x
    const wFrom = duelAnchor(winner);
    const lAt = duelAnchor(loser);
    const contact = new THREE.Vector3(lAt.x - sign * 0.52, lAt.y + 0.05, lAt.z + 0.06);
    const wCol = w.spec.vfx.primaryColor;
    const fx = this.vfx.scope();
    const tl = fx.timeline();
    const unSlow = this.vfx.registerSlowable(tl);
    fx.onDispose(unSlow);
    // wind-up
    tl.to(w.group.position, { x: wFrom.x - sign * 0.34, z: wFrom.z + 0.12, duration: 0.2, ease: 'power2.out' }, 0);
    tl.to(w.group.rotation, { z: sign * 0.16, y: (winner === 0 ? FACE_YAW : -FACE_YAW) + sign * 0.18, duration: 0.2, ease: 'power2.out' }, 0);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.7, rate: 1.15, pan: sign * 0.3 });
      w.pulse(2.4, 0.5);
    }, [], 0.16);
    // dash
    tl.to(w.group.position, { x: lAt.x - sign * 1.0, z: lAt.z + 0.05, duration: 0.15, ease: 'power3.in' }, 0.22);
    tl.to(w.group.rotation, { z: -sign * 0.08, y: 0, duration: 0.15, ease: 'power3.in' }, 0.22);
    // impact
    tl.call(() => {
      fx.sfx('clash_hit', { volume: big ? 1 : 0.9, pan: lAt.x > 0 ? 0.4 : -0.4 });
      fx.sfx('clash_crack', { volume: 0.75, delay: 0.05 });
      fx.burst({
        count: big ? 90 : 55,
        at: contact,
        velocity: { dir: [sign, 0.35, 0.4], cone: 1.1, speed: [3, 8] },
        life: [0.25, 0.6],
        size: [0.02, 0.05],
        color: [wCol, '#FFF2DC', '#FFC46B'],
        gravity: 7,
        shape: 'spark',
        stretch: 5,
        intensity: [2, 3.2],
      });
      fx.burst({
        count: 18,
        at: contact,
        spread: 0.15,
        velocity: { dir: [sign, 0.2, 0.3], cone: 0.9, speed: [1.5, 3.5] },
        life: [0.4, 0.8],
        size: [0.03, 0.08],
        color: ['#DDE6EE', '#FFFFFF'],
        gravity: 9,
        shape: 'shard',
        spin: [-12, 12],
        intensity: [1.2, 1.8],
      });
      fx.shockwave(contact, { color: wCol, radius: big ? 2.4 : 1.6, duration: 0.42, facing: 'camera', intensity: 2.4 });
      fx.light(contact, { color: wCol, intensity: big ? 60 : 34, duration: 0.55, distance: 9 });
      fx.flash(wCol, big ? 0.55 : 0.32, 0.3);
      fx.shake(big ? 0.62 : 0.42);
      fx.fov(big ? -3 : -1.6);
      fx.hitStop(big ? 0.12 : 0.075, 0.04);
      fx.haze(wCol, big ? 1.2 : 0.6, 1);
      glassCrack(l, { color: '#FFF4E4', at: [0.18 * -sign, 0.12], duration: big ? 2.2 : 1.6 });
    }, [], 0.37);
    // knockback
    tl.to(l.group.position, { x: lAt.x + sign * (big ? 1.6 : 0.9), y: lAt.y + 0.18, z: lAt.z - 0.25, duration: 0.24, ease: 'power3.out' }, 0.38);
    tl.to(l.group.rotation, { z: -sign * (big ? 0.7 : 0.38), y: (loser === 0 ? FACE_YAW : -FACE_YAW) + sign * 0.75, x: -0.18, duration: 0.24, ease: 'power3.out' }, 0.38);
    tl.to(l.group.position, { x: lAt.x + sign * 0.42, y: lAt.y - 0.05, z: lAt.z - 0.1, duration: 0.42, ease: 'power2.inOut' }, 0.62);
    tl.to(l.group.rotation, { z: -sign * 0.12, y: (loser === 0 ? FACE_YAW : -FACE_YAW) + sign * 0.25, x: -0.08, duration: 0.42, ease: 'power2.inOut' }, 0.62);
    tl.call(() => l.setDim(0.35, 0.4), [], 0.5);
    // winner recoils to its mark
    tl.to(w.group.position, { x: wFrom.x + sign * 0.2, z: wFrom.z + 0.08, duration: 0.4, ease: 'power2.out' }, 0.42);
    tl.to(w.group.rotation, { z: 0, y: winner === 0 ? FACE_YAW : -FACE_YAW, duration: 0.4, ease: 'power2.out' }, 0.42);
    tl.call(() => {
      fx.sfx('round_win', { volume: 0.8, pan: winner === 0 ? -0.5 : 0.5 });
      w.sweep(0.7, 1.8);
    }, [], 0.55);
    await new Promise<void>((r) => tl.eventCallback('onComplete', () => r()));
    unSlow();
    gsap.delayedCall(1.6, () => fx.dispose());
  }

  /** Equal totals: both charge, meet in the middle, recoil. */
  private async standoff(pair: [Slab, Slab]): Promise<void> {
    const fx = this.vfx.scope();
    const tl = fx.timeline();
    const unSlow = this.vfx.registerSlowable(tl);
    fx.onDispose(unSlow);
    const mid = new THREE.Vector3(0, 1.38, 0.5);
    pair.forEach((s, p) => {
      const a = duelAnchor(p as PlayerId);
      const sign = p === 0 ? 1 : -1;
      tl.to(s.group.position, { x: a.x - sign * 0.25, duration: 0.18, ease: 'power2.out' }, 0);
      tl.to(s.group.position, { x: -sign * 0.52, duration: 0.14, ease: 'power3.in' }, 0.2);
      tl.to(s.group.position, { x: a.x + sign * 0.05, duration: 0.45, ease: 'power2.out' }, 0.36);
      tl.to(s.group.rotation, { z: sign * 0.22, duration: 0.14, ease: 'power2.out' }, 0.34);
      tl.to(s.group.rotation, { z: 0, duration: 0.45, ease: 'elastic.out(1, 0.5)' }, 0.48);
    });
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.75, rate: 0.92 });
      fx.burst({
        count: 60,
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
      fx.shockwave(mid, { color: '#FFF2DC', radius: 1.4, duration: 0.4, facing: 'camera', intensity: 2 });
      fx.light(mid, { color: '#FFE9CF', intensity: 26, duration: 0.45, distance: 8 });
      fx.shake(0.35);
      fx.hitStop(0.06, 0.05);
    }, [], 0.34);
    await new Promise<void>((r) => tl.eventCallback('onComplete', () => r()));
    unSlow();
    gsap.delayedCall(1.5, () => fx.dispose());
  }

  async round(r: RoundResult, scores: [number, number]): Promise<void> {
    const cat = CATEGORIES[r.index]!;
    this.sm.key.setColor(WARM, 0.4);
    const platePromise = this.hud.roundPlate(r.index, cat.code, cat.label);
    const pair = await this.rise(r.index);
    await platePromise;
    this.live();
    this.hud.setDuelAnchors(duelAnchor(0), duelAnchor(1));
    // synergy filaments of each slab flare as their bonus is counted
    await this.hud.duelCount(r, (side, part) => {
      if (!this.alive()) return;
      if (part === 'synergy') this.synergy.flare(side, r.index);
      if (part === 'captain') this.slabs[side][CAPTAIN_SLOT]?.pulse(2.2, 0.6);
    });
    this.live();
    await wait(0.22);
    this.live();
    if (r.winner === null) await this.standoff(pair);
    else await this.clash(pair, r.winner);
    this.live();
    this.hud.duelOutcome(r);
    if (r.winner !== null) {
      this.sm.setScore(r.winner, Math.min(7, scores[r.winner]));
      for (let i = 0; i < r.points; i++) this.sm.flashScoreLed(r.winner, Math.min(6, scores[r.winner] - 1 - i));
      this.sm.hazePulse(PLAYER_COLORS[r.winner], 0.5, 0.9);
    }
    await wait(0.35);
    this.live();
    this.hud.clearDuel();
    await this.settle(r.index, r.winner);
    this.live();
    pair.forEach((s) => s.setDim(r.winner === null ? 0 : s === pair[r.winner] ? 0 : 0.5, 0.4));
  }

  async suddenDeath(r: SuddenDeathResult): Promise<void> {
    const fx = this.vfx.scope();
    fx.sfx('rarity_mythic_alert', { volume: 0.85 });
    // the dedicated heartbeat stinger (sudden_death.mp3) was loaded but never played
    fx.sfx('sudden_death', { volume: 1, delay: 0.3 });
    this.sm.setAmbience(0.35, 0.6);
    this.sm.key.setColor('#FFD9A0', 0.5);
    gsap.delayedCall(6, () => fx.dispose());
    await this.hud.suddenDeathIntro();
    const pair = await this.rise(CAPTAIN_SLOT);
    pair.forEach((s) => s.setDim(0, 0.3));
    // brass auras
    pair.forEach((s, p) => {
      const a = duelAnchor(p as PlayerId);
      fx.shockwave([a.x, 0.08, a.z], { color: '#E6B84C', radius: 1.6, duration: 0.8, facing: 'y', intensity: 2 });
      fx.burst({
        count: 40,
        at: [a.x, 0.4, a.z],
        ring: { radius: [0.5, 0.8] },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [1.2, 2.6] },
        life: [0.6, 1.1],
        size: [0.02, 0.05],
        color: ['#E6B84C', PLAYER_COLORS[p as PlayerId]],
        gravity: -1,
        shape: 'ember',
        intensity: [1.6, 2.4],
      });
      s.pulse(3, 1);
    });
    fx.sfx('vfx_aura', { volume: 0.7 });
    this.hud.setDuelAnchors(duelAnchor(0), duelAnchor(1));
    await this.hud.suddenDeathCount(r);
    this.live();
    await wait(0.25);
    this.live();
    await this.clash(pair, r.winner, true);
    this.live();
    this.hud.suddenDeathOutcome(r);
    await wait(0.6);
    this.live();
    this.hud.clearDuel();
    await this.settle(CAPTAIN_SLOT, r.winner);
    this.live();
    this.sm.setAmbience(0.72, 0.6);
  }

  async victory(s: MatchSummary): Promise<void> {
    const fx = this.vfx.scope();
    const w = s.winner;
    const col = PLAYER_COLORS[w];
    this.vfx.restoreEnv(0.6);
    this.synergy.setLevel(1, 0.8);
    this.sm.setTurn(w);
    this.sm.setScore(w, Math.min(7, s.scores[w]));
    void this.sm.rig.goTo('victory', { duration: 1.6, ease: 'power3.inOut' });
    fx.sfx('match_victory', { volume: 1 });
    fx.haze(col, 1.4, 2.2);
    fx.flash(col, 0.35, 0.6);
    this.sm.key.setColor(col, 0.8);
    this.sm.key.aimAt(slotCenter(w, 3));
    // winner's slabs rise in a wave, losers sink a little in the dark
    const row = this.slabs[w];
    row.forEach((slab, i) => {
      if (!slab) return;
      slab.setDim(0, 0.4);
      const base = slab.group.position.clone();
      const tl = gsap.timeline({ delay: 0.25 + i * 0.09 });
      tl.to(slab.group.position, { y: base.y + 0.55, duration: 0.32, ease: 'power2.out' });
      tl.to(slab.group.rotation, { x: FLAT + 0.55, duration: 0.32, ease: 'power2.out' }, '<');
      tl.call(() => {
        if (!this.alive()) return;
        slab.sweep(0.8, 2);
        slab.pulse(2.6, 0.8);
        const c = slotCenter(w, i);
        fx.burst({
          count: 16,
          at: [c.x, 0.3, c.z],
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [2, 4] },
          life: [0.5, 0.9],
          size: [0.02, 0.05],
          color: [col, '#FFE7A8'],
          gravity: 4,
          shape: 'spark',
          stretch: 3,
          intensity: [1.8, 2.6],
        });
      });
      tl.to(slab.group.position, { y: base.y, duration: 0.5, ease: 'bounce.out' }, '+=0.25');
      tl.to(slab.group.rotation, { x: FLAT, duration: 0.5, ease: 'power2.inOut' }, '<');
    });
    const lose = (w === 0 ? 1 : 0) as PlayerId;
    this.slabs[lose].forEach((slab) => slab?.setDim(0.55, 1.2));
    // the MVP hovers above its slot
    if (s.mvp && s.mvp.player === w) {
      const slab = row[s.mvp.slot];
      if (slab) {
        gsap.delayedCall(1.6, () => {
          if (!this.alive()) return;
          const c = slotCenter(w, s.mvp!.slot);
          gsap.to(slab.group.position, { y: c.y + 0.9, duration: 0.8, ease: 'power3.out' });
          gsap.to(slab.group.rotation, { x: -0.5, duration: 0.8, ease: 'power3.out' });
          slab.pulse(3, 1.2);
          fx.light([c.x, 1.6, c.z], { color: '#E6B84C', intensity: 18, duration: 1.4, distance: 6 });
        });
      }
    }
    gsap.delayedCall(3, () => fx.dispose());
    await wait(1.1);
    this.live();
  }
}
