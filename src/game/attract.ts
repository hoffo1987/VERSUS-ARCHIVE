import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { AttractShot } from '../engine/CameraRig';
import { formFactor, type FormFactor } from '../engine/formFactor';
import type { SceneManager } from '../engine/SceneManager';
import type { SlabFactory, Slab } from '../engine/SlabFactory';
import { PEDESTAL, pedestalAnchor } from '../engine/layout';
import { RARITY } from '../config/rarity';
import { ROSTER, type CharacterEntry } from '../data/roster';
import type { VFXManager, FxScope } from '../vfx/VFXManager';
import { FLAP_SECONDS, turnOver } from '../vfx/cards/flap';
import type { Flock } from '../vfx/cards/Flock';
import type { Sky } from '../vfx/cards/formations';
import { windOut, type Winding } from '../vfx/cards/tuck';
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

const programme = (form: FormFactor): readonly AttractShot[] => {
  if (form === 'phone-portrait') return TITLE_SHOTS_PORTRAIT;
  return form === 'phone-landscape' ? TITLE_SHOTS_LANDSCAPE : TITLE_SHOTS;
};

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

/**
 * Where the flock flies in each shot: behind and above the slab, in the half of the picture the menu leaves free. Its
 * far end goes behind the slab, its near end past the right edge, and never closer to the lens than the slab is.
 */
export const TITLE_SKIES = new Map<AttractShot, Sky>([
  [TITLE_SHOTS[0]!, { at: [1.5, 2.3, -3.7], yaw: -0.46, along: 3.5, deep: 1.9, high: 0.45, slant: 0.85, near: 0.7, wide: 0.66, card: 1 }],
  // the whole table in the picture: a slow wheel round the beam of the lamp
  [VAULT_REVEAL, { at: [0.9, 5.3, -1.6], yaw: -0.38, along: 6, deep: 4, high: 0.7, slant: 1.15, near: 0, wide: 0.9, card: 1.4 }],
  [VAULT_LANDSCAPE, { at: [0.9, 5.3, -1.6], yaw: -0.38, along: 6, deep: 4, high: 0.7, slant: 1.15, near: 0, wide: 0.9, card: 1.4 }],
  [TITLE_SHOTS[2]!, { at: [-2.4, 2.7, -6.6], yaw: 0.41, along: 3.9, deep: 2.1, high: 0.5, slant: 0.95, near: 0.6, wide: 0.74, card: 1.05 }],
  [TITLE_SHOTS[3]!, { at: [-2.7, 2.2, -3.9], yaw: 0.72, along: 3.9, deep: 1.8, high: 0.45, slant: 0.7, near: 0.6, wide: 0.66, card: 1 }],
  [TITLE_SHOTS[4]!, { at: [2.8, 2.7, -3.1], yaw: -0.84, along: 3.7, deep: 2.1, high: 0.5, slant: 0.9, near: 0.66, wide: 0.72, card: 1.05 }],
  [TITLE_SHOTS_PORTRAIT[0]!, { at: [1.5, 2.25, -3.9], yaw: -0.38, along: 2.3, deep: 1.9, high: 0.35, slant: 0.8, near: 0.2, wide: 0.5, card: 0.9 }],
  [TITLE_SHOTS_PORTRAIT[1]!, { at: [0.2, 2.35, -4.6], yaw: 0.04, along: 2.3, deep: 1.9, high: 0.35, slant: 0.8, near: 0.2, wide: 0.5, card: 0.9 }],
  [TITLE_SHOTS_PORTRAIT[2]!, { at: [3.1, 1.75, -2.2], yaw: -1.1, along: 2.3, deep: 1.9, high: 0.35, slant: 0.8, near: 0.2, wide: 0.5, card: 0.9 }],
  [TITLE_SHOTS_PORTRAIT[3]!, { at: [-2.6, 1.85, -3.7], yaw: 0.73, along: 2.3, deep: 1.9, high: 0.35, slant: 0.8, near: 0.2, wide: 0.5, card: 0.9 }],
]);

/** The sky of the shot whose dolly passes nearest to the lens. */
function skyAt(eye: THREE.Vector3): Sky {
  let best = Infinity;
  let sky!: Sky;
  for (const [shot, its] of TITLE_SKIES) {
    track.start.set(...shot.from.position);
    track.end.set(...shot.to.position);
    const d = track.closestPointToPoint(eye, true, spot).distanceTo(eye);
    if (d < best) [best, sky] = [d, its];
  }
  return sky;
}

const track = new THREE.Line3();
const spot = new THREE.Vector3();

/**
 * When the card changes (s). It is worth seeing from beginning to end, so never across a cut: so long into each shot,
 * and in the first one well before it ends. Where nothing is cut (reduced motion), every so often.
 */
const INTO_SHOT = 3.2;
const FIRST_SHOW = 8;
const SHOWCASE_EVERY = 11;
/** The first card comes up out of the pedestal, in ribbons (s). */
const WINDING = 0.95;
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
  /** How far the slab on show is turned away from the viewer, and the one that is leaving. */
  private readonly turn = { on: 0, off: 0 };
  private leaving: Slab | null = null;
  /** The first of all, on its way out of the pedestal; whoever is about to lean out of the one on show. */
  private winding: Winding | null = null;
  private guest: gsap.core.Tween | null = null;
  /** The board turning over, and how many times the card has changed. */
  private flap: FxScope | null = null;
  private changes = 0;
  /** The archive in the air behind the table, if this computer flies it. */
  flock: Flock | null = null;
  private sky: Sky | null = null;
  private form: FormFactor | null = null;
  private readonly eye = new THREE.Vector3();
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

  /** The slab on show. */
  get shown(): Slab | null {
    return this.slab;
  }

  start(): void {
    this.stop();
    this.running = true;
    this.token++;
    this.sm.rig.sway = 0;
    this.sm.rig.startAttract(programme);
    this.sm.ledIdle(true);
    void this.next(true);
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
    this.stay();
    void this.next(false, c ?? this.draw());
  }

  restoreProgramme(): void {
    if (!this.running || !this.previewing) return;
    this.previewing = false;
    this.selected = null;
    this.sm.rig.startAttract(programme);
    // (the first shot again, and its sky)
    this.form = null;
    this.later(SHOWCASE_EVERY);
  }

  /** The change of card under way ends now: the one coming is on the pedestal, the one leaving is gone. */
  private stay(): void {
    this.settle();
    gsap.killTweensOf(this.turn);
    this.turn.on = this.turn.off = 0;
    this.leaving?.dispose();
    this.leaving = null;
    if (this.slab) this.slab.group.visible = true;
  }

  /** Hand the displayed slab to the archive without another print, upload or entrance. */
  takeSlab(): Slab | null {
    this.settle();
    const slab = this.slab;
    this.slab = null;
    if (slab) {
      gsap.killTweensOf(slab.group.scale);
      slab.group.visible = true;
    }
    return slab;
  }

  /** The title is over. The flock goes home, unless whoever comes next has another use for it. */
  stop(): void {
    this.token++;
    if (this.running) void this.flock?.rest(2.4);
    this.running = false;
    this.form = null;
    this.previewing = false;
    this.selected = null;
    this.timer?.kill();
    this.timer = null;
    this.settle();
    this.fx?.dispose();
    this.fx = null;
    this.sm.rig.stopAttract();
    this.sm.ledIdle(false);
    if (this.slab) {
      gsap.killTweensOf(this.slab.group.scale);
      this.slab.dispose();
      this.slab = null;
    }
    gsap.killTweensOf(this.turn);
    this.turn.on = this.turn.off = 0;
    this.leaving?.dispose();
    this.leaving = null;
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

  /** The next change of card. */
  private later(after: number): void {
    this.timer?.kill();
    this.timer = gsap.delayedCall(after, () => void this.next(false));
  }

  private async next(first: boolean, c = this.draw()): Promise<void> {
    const token = this.token;
    this.timer = null;
    const slab = await this.factory.createReady(c);
    // whoever leans out of the one on show goes back in before it leaves
    if (token === this.token) this.guest?.kill();
    if (token === this.token && this.slab) await this.vfx.figures?.of(this.slab)?.back(0.3);
    if (token !== this.token) {
      slab.dispose();
      return;
    }
    const prev = this.slab;
    this.slab = slab;
    if (!this.selected) this.later(prev ? SHOWCASE_EVERY : FIRST_SHOW);
    if (prev && !this.sm.rig.calm) {
      // one time a card of the flock comes down in its place, the next the card itself turns into another
      const flock = this.flock?.active && !this.previewing ? this.flock : null;
      if (flock && this.changes++ % 2 === 0) {
        this.trade(prev, slab, c, flock);
        return;
      }
      if (this.flip(prev, slab, c)) return;
    }
    if (prev) {
      // the outgoing slab folds away into the pedestal light
      gsap.killTweensOf(prev.group.scale);
      if (this.sm.rig.calm) prev.dispose();
      else gsap.to(prev.group.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.32, ease: 'power3.in', onComplete: () => prev.dispose() });
      this.factory.trim([c.imagePath]);
    }
    this.stand(slab, c);
    if (this.sm.rig.calm) {
      this.welcome(slab, 0.6);
      return;
    }
    if (!prev) this.winding = windOut(this.vfx, slab, WINDING, 1, () => {
      this.winding = null;
    });
    if (this.winding) {
      this.present(slab, c, true, WINDING);
      return;
    }
    const delay = first ? 0 : 0.26;
    slab.group.scale.setScalar(0.001);
    gsap.to(slab.group.scale, { x: 1, y: 1, z: 1, duration: 0.7, delay, ease: 'back.out(1.5)' });
    this.present(slab, c, first, delay);
  }

  /**
   * The slab on show turns away and is a card again, on its way back to the others; one of them comes down in its
   * place, and turns round as a slab.
   */
  private trade(prev: Slab, slab: Slab, c: CharacterEntry, flock: Flock): void {
    const token = this.token;
    this.leaving = prev;
    this.turn.off = this.turn.on;
    gsap.killTweensOf(this.turn);
    gsap.to(this.turn, {
      off: Math.PI / 2,
      duration: 0.3,
      delay: 0.3,
      ease: 'power2.in',
      onComplete: () => {
        void flock.collect(prev);
        this.leaving = null;
        prev.dispose();
        this.factory.trim([c.imagePath]);
      },
    });
    this.stand(slab, c);
    slab.group.visible = false;
    this.turn.on = -Math.PI / 2;
    void flock.deliver(slab, 1.6).then(() => {
      if (token !== this.token) return;
      slab.group.visible = true;
      gsap.to(this.turn, { on: 0, duration: 0.8, ease: 'back.out(2)' });
      this.present(slab, c, false, 0);
    });
  }

  /** The board turns over: cell by cell the card on show becomes the next one. */
  private flip(prev: Slab, slab: Slab, c: CharacterEntry): boolean {
    const flap = this.vfx.scope();
    const turned = turnOver(this.vfx, flap, prev, slab);
    if (!turned) {
      flap.dispose();
      return false;
    }
    this.flap = flap;
    this.leaving = prev;
    gsap.killTweensOf(this.turn);
    this.turn.on = this.turn.off = 0;
    this.stand(slab, c);
    void turned.then(() => {
      if (this.leaving !== prev) return;
      this.leaving = null;
      prev.dispose();
      this.factory.trim([c.imagePath]);
    });
    this.present(slab, c, false, FLAP_SECONDS);
    return true;
  }

  /** Whatever is on its way ends here: the slab on show is whole, nobody is about to lean out of it. */
  private settle(): void {
    this.winding?.stop();
    this.flap?.dispose();
    this.flap = null;
    this.guest?.kill();
  }

  /** Whoever is printed in it leans out, `after` so many seconds. */
  private welcome(slab: Slab, after: number): void {
    const { figures } = this.vfx;
    if (!figures) return;
    figures.prepare(slab);
    this.guest?.kill();
    this.guest = gsap.delayedCall(after, () => figures.out(slab, { calm: this.sm.rig.calm }));
  }

  /** On the pedestal, in its light. */
  private stand(slab: Slab, c: CharacterEntry): void {
    const meta = RARITY[c.rarity];
    slab.group.position.copy(pedestalAnchor());
    slab.group.rotation.set(REST_TILT, 0, 0);
    this.sm.slabRoot.add(slab.group);
    this.sm.pedestal.setGlow(meta.accent, 1.6 + meta.lightBoost * 0.4, 0.8);
    this.sm.key.setColor(`#${WARM.clone().lerp(new THREE.Color(c.vfx.primaryColor), 0.16).getHexString()}`, 1);
    this.fx?.dispose();
    this.fx = null;
  }

  private present(slab: Slab, c: CharacterEntry, first: boolean, delay: number): void {
    const meta = RARITY[c.rarity];
    const at = pedestalAnchor();
    const fx = (this.fx = this.vfx.scope());
    this.welcome(slab, delay + 0.7);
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

  /** The flock follows the programme: another shot is another sky, and it changes in the dark of the cut. */
  private lead(): void {
    const { rig } = this.sm;
    const eye = rig.camera.position;
    const form = formFactor();
    if (form !== this.form) {
      this.form = form;
      this.sky = TITLE_SKIES.get(programme(form)[0]!)!;
    } else if (rig.fade > 0.5 && eye.distanceTo(this.eye) > 1) {
      this.sky = skyAt(eye);
      if (this.timer) this.later(INTO_SHOT);
    }
    this.eye.copy(eye);
    this.flock?.roam(this.sky!);
  }

  update(t: number): void {
    if (this.running) this.lead();
    if (this.slab) this.face(this.slab, t, this.turn.on);
    if (this.leaving) this.face(this.leaving, t, this.turn.off);
  }

  /** Slow turn + hover of the showcased slab. */
  private face(s: Slab, t: number, turn: number): void {
    // Keep the illustration facing the viewer even from the far ends of the table.
    const eye = this.sm.rig.camera.position;
    const bearing = Math.atan2(eye.x - PEDESTAL.x, eye.z - PEDESTAL.z);
    const tilt = Math.atan2(eye.y - PEDESTAL.slabY, Math.hypot(eye.x - PEDESTAL.x, eye.z - PEDESTAL.z));
    const phase = this.sm.rig.calm ? 0 : t;
    s.group.rotation.set(-tilt, bearing + Math.sin(phase * 0.35) * 0.14 + turn, 0, 'YXZ');
    s.group.position.y = PEDESTAL.slabY + 0.08 + Math.sin(phase * 1.1) * 0.04;
  }
}
