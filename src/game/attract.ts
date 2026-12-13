import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { AttractShot } from '../engine/CameraRig';
import type { SceneManager } from '../engine/SceneManager';
import type { SlabFactory, Slab } from '../engine/SlabFactory';
import { PEDESTAL, pedestalAnchor } from '../engine/layout';
import { RARITY } from '../config/rarity';
import { ROSTER, type CharacterEntry } from '../data/roster';
import type { VFXManager, FxScope } from '../vfx/VFXManager';
import { REST_TILT } from './tableFx';

/**
 * Title-screen attract mode: a programme of slow cinematic shots around the Monolith Table (each one a
 * gentle dolly, cut together with a dip to black) while the pedestal cycles through the archive's finest
 * slabs, every swap a small in-engine flourish. Purely cosmetic and silent; stops the moment a match,
 * the gallery or anything else takes the camera.
 */

/** The table is framed right of centre: the title typography owns the left half of the screen. */
export const TITLE_SHOTS: AttractShot[] = [
  // three-quarter establishing shot, drifting along the front edge
  { from: { position: [-8.5, 3.6, 10.5], target: [0, 0.6, -0.4], fov: 30 }, to: { position: [-6.4, 3.25, 11.5], target: [0.2, 0.6, -0.4], fov: 30 }, hold: 13 },
  // low hero push on the pedestal slab
  { from: { position: [3.4, 1.35, 5.2], target: [-1.5, 1.3, -0.55], fov: 33 }, to: { position: [2.2, 1.6, 4.3], target: [-1.25, 1.38, -0.55], fov: 33 }, hold: 10 },
  // high slow pass over the cobalt panel, light raking across the travertine
  { from: { position: [9.2, 6.4, 7.4], target: [1.6, 0, -0.5], fov: 34 }, to: { position: [7.4, 5.6, 8.2], target: [1.2, 0, -0.4], fov: 34 }, hold: 11 },
  // skimming the basalt from the vermilion corner towards the fissures of the back wall
  { from: { position: [-10.4, 1.15, 5.6], target: [1.8, 0.9, -2.6], fov: 29 }, to: { position: [-8.6, 1.35, 6.4], target: [1.4, 0.95, -2.2], fov: 29 }, hold: 11 },
];

/**
 * Phone portrait (docs/UI-DESIGN.md «Telefono»): the title column takes the full width (brand on top, menu at the
 * bottom), so every shot keeps the pedestal slab in the free band between them (≈ 20–55 % of the height), framed
 * for the 390 × 844 portrait frame: the targets sit a little below the slab, which lifts it above the menu.
 */
export const TITLE_SHOTS_PORTRAIT: AttractShot[] = [
  // three-quarter view from the vermilion end, the same light as the desktop establishing shot
  { from: { position: [-6.5, 4.0, 6.5], target: [0, 0.85, -0.55], fov: 36 }, to: { position: [-5.4, 3.6, 7.4], target: [0, 0.85, -0.55], fov: 36 }, hold: 13 },
  // low hero push on the pedestal slab
  { from: { position: [0.6, 1.5, 6.4], target: [0, 1.05, -0.55], fov: 40 }, to: { position: [0.2, 1.65, 5.4], target: [0, 1.12, -0.55], fov: 40 }, hold: 10 },
  // high slow pass down the long axis, from the vermilion end towards the cobalt one
  { from: { position: [-11, 8.5, 2.5], target: [0, 0.25, -0.4], fov: 38 }, to: { position: [-9.5, 7.5, 3.5], target: [0.4, 0.25, -0.4], fov: 38 }, hold: 11 },
  // from the cobalt end, light raking across the travertine
  { from: { position: [9.5, 5.0, 6.0], target: [0, 0.55, -0.5], fov: 36 }, to: { position: [8.0, 4.4, 7.0], target: [0, 0.55, -0.5], fov: 36 }, hold: 11 },
];

const SHOWCASE_EVERY = 11;
const WARM = new THREE.Color('#FFE9CF');

export class TitleAttract {
  private readonly sm: SceneManager;
  private readonly vfx: VFXManager;
  private readonly factory: SlabFactory;
  private readonly pool: CharacterEntry[];
  private bag: CharacterEntry[] = [];
  private slab: Slab | null = null;
  private timer: gsap.core.Tween | null = null;
  private fx: FxScope | null = null;
  private token = 0;
  private running = false;

  constructor(sm: SceneManager, vfx: VFXManager, factory: SlabFactory) {
    this.sm = sm;
    this.vfx = vfx;
    this.factory = factory;
    this.pool = ROSTER.filter((c) => c.rarity === 'mythic' || c.rarity === 'epic');
  }

  get active(): boolean {
    return this.running;
  }

  start(): void {
    this.stop();
    this.running = true;
    this.token++;
    this.sm.rig.orbitSpeed = 0;
    this.sm.rig.startAttract((form) => (form === 'phone-portrait' ? TITLE_SHOTS_PORTRAIT : TITLE_SHOTS));
    this.sm.ledIdle(true);
    void this.next(true);
  }

  stop(): void {
    this.token++;
    this.running = false;
    this.timer?.kill();
    this.timer = null;
    this.fx?.dispose();
    this.fx = null;
    this.sm.rig.stopAttract();
    this.sm.ledIdle(false);
    if (this.slab) {
      gsap.killTweensOf(this.slab.group.scale);
      this.slab.dispose();
      this.slab = null;
    }
  }

  private draw(): CharacterEntry {
    if (!this.bag.length) {
      this.bag = this.pool.slice();
      // Fisher–Yates (cosmetic shuffle, never touches the match rng)
      for (let i = this.bag.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [this.bag[i], this.bag[j]] = [this.bag[j]!, this.bag[i]!];
      }
      // a mythic always opens the programme
      const m = this.bag.findIndex((c) => c.rarity === 'mythic');
      if (m > 0) this.bag.push(...this.bag.splice(m, 1));
    }
    return this.bag.pop()!;
  }

  private async next(first: boolean): Promise<void> {
    const token = this.token;
    const c = this.draw();
    const slab = await this.factory.createReady(c);
    if (token !== this.token) {
      slab.dispose();
      return;
    }
    const prev = this.slab;
    this.slab = slab;
    if (prev) {
      // the outgoing slab folds away into the pedestal light
      gsap.killTweensOf(prev.group.scale);
      gsap.to(prev.group.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.32, ease: 'power3.in', onComplete: () => prev.dispose() });
      this.factory.trim([c.imagePath]);
    }
    this.present(slab, c, first);
    this.timer = gsap.delayedCall(SHOWCASE_EVERY, () => void this.next(false));
  }

  private present(slab: Slab, c: CharacterEntry, first: boolean): void {
    const meta = RARITY[c.rarity];
    const at = pedestalAnchor();
    slab.group.position.copy(at);
    slab.group.rotation.set(REST_TILT, 0, 0);
    this.sm.slabRoot.add(slab.group);
    const delay = first ? 0 : 0.26;
    slab.group.scale.setScalar(0.001);
    gsap.to(slab.group.scale, { x: 1, y: 1, z: 1, duration: 0.7, delay, ease: 'back.out(1.5)' });
    this.sm.pedestal.setGlow(meta.accent, 1.6 + meta.lightBoost * 0.4, 0.8);
    this.sm.key.setColor(`#${WARM.clone().lerp(new THREE.Color(c.vfx.primaryColor), 0.16).getHexString()}`, 1);
    this.fx?.dispose();
    const fx = (this.fx = this.vfx.scope());
    fx.timeline({ delay }).call(() => {
      slab.sweep(1.2, 1.3);
      slab.pulse(c.rarity === 'mythic' ? 3 : 2.2, 1.1);
      if (first) return;
      const top: [number, number, number] = [PEDESTAL.x, PEDESTAL.discTopY + 0.02, PEDESTAL.z];
      fx.pedestalKick(9, 1.6);
      fx.shockwave(top, { color: meta.accent, radius: 2.2, duration: 0.8, facing: 'y', intensity: 1.8, thickness: 0.05 });
      fx.light([at.x, at.y, at.z + 0.6], { color: meta.accent2, intensity: 12, duration: 0.9, distance: 7 });
      fx.burst({
        count: 34,
        at: [PEDESTAL.x, PEDESTAL.discTopY + 0.1, PEDESTAL.z],
        ring: { radius: [0.55, 0.9] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.5, 1.6], swirl: [0.3, 0.9] },
        life: [1.0, 1.9],
        size: [0.018, 0.04],
        color: [meta.accent, meta.accent2],
        gravity: -0.35,
        drag: 0.6,
        shape: 'ember',
        intensity: [1.5, 2.4],
      });
    });
  }

  /** Slow turn + hover of the showcased slab. */
  update(t: number): void {
    const s = this.slab;
    if (!s) return;
    s.group.rotation.y = Math.sin(t * 0.35) * 0.45;
    s.group.position.y = PEDESTAL.slabY + 0.08 + Math.sin(t * 1.1) * 0.04;
  }
}
