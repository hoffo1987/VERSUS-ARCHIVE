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

/** The entire base clears the title column. In landscape on a phone the menu can occupy 41vw plus its inset. */
const VAULT_REVEAL: AttractShot = {
  from: { position: [-12, 7.5, 22], target: [-5.25, -0.4, -2.5], fov: 40.4, fit: 1 },
  to: { position: [-6.3, 9.2, 23.5], target: [-5.45, -0.32, -1.47], fov: 41.15, fit: 1 },
  hold: 8.5,
};
const VAULT_LANDSCAPE: AttractShot = {
  from: { ...VAULT_REVEAL.from, target: [-7, -0.4, -3.15], fov: 46.5 },
  to: { ...VAULT_REVEAL.to, target: [-7.3, -0.32, -1.72], fov: 47.2 },
  hold: VAULT_REVEAL.hold,
};

/** The table is framed right of centre: the title typography owns the left half of the screen. */
export const TITLE_SHOTS: AttractShot[] = [
  // three-quarter establishing shot, drifting along the front edge
  { from: { position: [-4.8, 3.35, 7.8], target: [-1.38, 1.08, -1.15], fov: 29 }, to: { position: [-3.4, 3.1, 7.65], target: [-1.36, 1.05, -1], fov: 29 }, hold: 13 },
  VAULT_REVEAL,
  // low hero push on the pedestal slab
  { from: { position: [3.4, 1.75, 5.8], target: [-0.91, 1.39, -0.06], fov: 34 }, to: { position: [2.2, 1.9, 5], target: [-0.85, 1.4, -0.23], fov: 34 }, hold: 10 },
  // high slow pass over the cobalt panel, light raking across the travertine
  { from: { position: [7.5, 5, 6.6], target: [-1.14, 0.86, 0.54], fov: 30 }, to: { position: [6, 4.6, 6.9], target: [-1.1, 0.9, 0.36], fov: 30 }, hold: 11 },
  // skimming the basalt from the vermilion corner towards the fissures of the back wall
  { from: { position: [-7.6, 1.8, 5.3], target: [-0.91, 1.24, -1.72], fov: 30 }, to: { position: [-6.3, 1.9, 6.2], target: [-1, 1.25, -1.52], fov: 30 }, hold: 11 },
];

const TITLE_SHOTS_LANDSCAPE = TITLE_SHOTS.map(shot => shot === VAULT_REVEAL ? VAULT_LANDSCAPE : shot);

/**
 * Phone portrait (docs/UI-DESIGN.md «Telefono»): the title column takes the full width (brand on top, menu at the
 * bottom), so every shot keeps the pedestal slab in the free band between them (≈ 20–55 % of the height), framed
 * for the 390 × 844 portrait frame: the targets sit a little below the slab, which lifts it above the menu.
 */
export const TITLE_SHOTS_PORTRAIT: AttractShot[] = [
  // three-quarter view from the vermilion end, the same light as the desktop establishing shot
  { from: { position: [-4, 3.6, 8.6], target: [0, 0.55, -0.55], fov: 38 }, to: { position: [-3, 3.4, 8.8], target: [0, 0.57, -0.55], fov: 38 }, hold: 13 },
  // low hero push on the pedestal slab
  { from: { position: [1.5, 2, 8.3], target: [0, 0.60, -0.55], fov: 40 }, to: { position: [0.3, 2.1, 8.2], target: [0, 0.64, -0.55], fov: 40 }, hold: 10 },
  // high slow pass down the long axis, from the vermilion end towards the cobalt one
  { from: { position: [-8, 5.5, 3], target: [0, 0.42, -0.55], fov: 39 }, to: { position: [-7.4, 5.4, 4], target: [0, 0.45, -0.55], fov: 39 }, hold: 11 },
  // from the cobalt end, light raking across the travertine
  { from: { position: [7, 4.7, 5.5], target: [0, 0.50, -0.55], fov: 38 }, to: { position: [6.2, 4.1, 6.2], target: [0, 0.54, -0.55], fov: 38 }, hold: 11 },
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
  private previewing = false;
  private selected: string | null = null;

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
    this.sm.rig.sway = 0;
    this.programme();
    this.sm.ledIdle(true);
    void this.next(true);
  }

  private programme(): void {
    this.sm.rig.startAttract((form) => {
      if (form === 'phone-portrait') return TITLE_SHOTS_PORTRAIT;
      return form === 'phone-landscape' ? TITLE_SHOTS_LANDSCAPE : TITLE_SHOTS;
    });
  }

  /** Use the pedestal, key light, entrance and SlabFactory of the title for the chosen game. */
  spotlight(c: CharacterEntry | null): void {
    if (!this.running) return;
    if (!this.previewing) {
      this.previewing = true;
      void this.sm.rig.goTo({ position: [-1.4, 2.45, 6.35], target: [-0.12, 1.17, 0], fov: 34 }, { duration: .85 });
    }
    if (c?.id === this.selected) return;
    if (!c && !this.selected) return;
    this.selected = c?.id ?? null;
    this.timer?.kill();
    ++this.token;
    void this.next(false, c ?? this.draw());
  }

  restoreProgramme(): void {
    if (!this.running || !this.previewing) return;
    this.previewing = false;
    this.selected = null;
    this.programme();
    this.timer?.kill();
    this.timer = gsap.delayedCall(SHOWCASE_EVERY, () => void this.next(false));
  }

  /** Hand the displayed slab to the archive without another print, upload or entrance. */
  takeSlab(): Slab | null {
    const slab = this.slab;
    this.slab = null;
    if (slab) gsap.killTweensOf(slab.group.scale);
    return slab;
  }

  stop(): void {
    this.token++;
    this.running = false;
    this.previewing = false;
    this.selected = null;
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

  /** Reserve the first title print without consuming it or touching the match RNG. */
  peek(): CharacterEntry {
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
    return this.bag[this.bag.length - 1]!;
  }

  private draw(): CharacterEntry {
    const card = this.peek();
    this.bag.pop();
    return card;
  }

  private async next(first: boolean, c = this.draw()): Promise<void> {
    const token = this.token;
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
      if (this.sm.rig.calm) prev.dispose();
      else gsap.to(prev.group.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.32, ease: 'power3.in', onComplete: () => prev.dispose() });
      this.factory.trim([c.imagePath]);
    }
    this.present(slab, c, first);
    if (this.selected) return;
    this.timer = gsap.delayedCall(SHOWCASE_EVERY, () => void this.next(false));
  }

  private present(slab: Slab, c: CharacterEntry, first: boolean): void {
    const meta = RARITY[c.rarity];
    const at = pedestalAnchor();
    slab.group.position.copy(at);
    slab.group.rotation.set(REST_TILT, 0, 0);
    this.sm.slabRoot.add(slab.group);
    this.sm.pedestal.setGlow(meta.accent, 1.6 + meta.lightBoost * 0.4, 0.8);
    this.sm.key.setColor(`#${WARM.clone().lerp(new THREE.Color(c.vfx.primaryColor), 0.16).getHexString()}`, 1);
    this.fx?.dispose();
    if (this.sm.rig.calm) {
      this.fx = null;
      slab.group.scale.setScalar(1);
      return;
    }
    const delay = first ? 0 : 0.26;
    slab.group.scale.setScalar(0.001);
    gsap.to(slab.group.scale, { x: 1, y: 1, z: 1, duration: 0.7, delay, ease: 'back.out(1.5)' });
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
    // Keep the illustration facing the viewer even from the far ends of the table.
    const eye = this.sm.rig.camera.position;
    const bearing = Math.atan2(eye.x - PEDESTAL.x, eye.z - PEDESTAL.z);
    const tilt = Math.atan2(eye.y - PEDESTAL.slabY, Math.hypot(eye.x - PEDESTAL.x, eye.z - PEDESTAL.z));
    const phase = this.sm.rig.calm ? 0 : t;
    s.group.rotation.set(-tilt, bearing + Math.sin(phase * 0.35) * 0.14, 0, 'YXZ');
    s.group.position.y = PEDESTAL.slabY + 0.08 + Math.sin(phase * 1.1) * 0.04;
  }
}
