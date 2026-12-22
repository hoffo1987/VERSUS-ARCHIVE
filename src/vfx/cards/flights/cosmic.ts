import * as THREE from 'three/webgpu';
import { float } from 'three/tsl';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { newFrame, type Double } from '../Double';
import { backOut, easeIn, easeInOut, easeOut, mix, ramp } from '../motion';
import { leap, type Flight, type FlightCtx } from './kit';

/**
 * SLINGSHOT — the card falls into a black hole and comes out of another one. Before the lens a point of nothing opens
 * in the heart of the picture, which sinks round it like a stretched sheet; its tiles leave from the borders and lie
 * down in a disc that orbits it, and the ones that pass behind are seen bent over the top of it, as light is. Faster
 * and faster they go down; it shuts on the last one, opens again above the slot, and the picture unwinds out of it and
 * settles from the centre outwards.
 */

const COLS = 12;
const ROWS = 19;
/** Centre to corner of the slab. */
const FAR = 0.92;
/** Radius of the hole, for a slab of size 1; inner and outer edge of the disc round it. */
const HOLE = 0.25;
const INNER = 0.38;
const OUTER = 0.88;

const UP = 0.15;
const OPEN = 0.12;
/** The borders leave first; each tile takes so long to go down. */
const PULL = 0.18;
const SPREAD = 0.12;
const FALL = 0.38;
const SHUT = 0.67;
/** The other mouth opens, above the slot. */
const AGAIN = 0.65;
/** The borders do what the heart does, so much later: that is what makes a whirlpool of it. */
const LAG = 0.15;
const TWIST = 5.4;
const SECONDS = 1.32;

/** How high the other mouth is, how big what comes out of it, how much of the bending the air of the room takes. */
interface Room {
  high: number;
  big: number;
  air: number;
}
const WIDE: Room = { high: 1.7, big: 1.75, air: 1 };
/** Where the card keeps low the next hand already stands next to the slot, and all this is small in the picture. */
const LOW: Room = { high: 2.5, big: 1.2, air: 0.35 };
const roomOf = (c: FlightCtx): Room => (c.near ? LOW : WIDE);

/** The disc leans back from the lens this much, about an axis a little off the level. */
const LEAN = 1.24;
const lean = new THREE.Vector3(-Math.cos(0.26), -Math.sin(0.26), 0);
const Z = new THREE.Vector3(0, 0, 1);

const hold = newFrame();
const other = new THREE.Vector3();
const heart = new THREE.Vector3();
const v = new THREE.Vector3();
const tilt = new THREE.Quaternion();
const roll = new THREE.Quaternion();
const q = new THREE.Quaternion();
const eye = new THREE.Quaternion();
const uneye = new THREE.Quaternion();

/** How far each mouth is open. */
const first = (t: number): number => backOut(ramp(t, OPEN, OPEN + 0.24), 1.2) * (1 - easeIn(ramp(t, SHUT - 0.07, SHUT), 3));
const second = (t: number): number => backOut(ramp(t, AGAIN - 0.05, AGAIN + 0.08), 1.6) * (1 - easeInOut(ramp(t, AGAIN + 0.1, AGAIN + 0.27)));

/**
 * Tile `i` on a disc round `at`: at `r` from the centre, after `turns` radians, on a plane that leans by `angle` from
 * the slab's own; its face leans less, so that the eye still reads it.
 */
function orbit(d: Double, i: number, at: THREE.Vector3, base: THREE.Quaternion, s: number, r: number, turns: number, angle: number): void {
  const p = d.pieces[i]!;
  roll.setFromAxisAngle(Z, turns);
  tilt.setFromAxisAngle(lean, angle);
  const k = (r * s) / Math.max(1e-3, Math.hypot(p.x, p.y));
  v.set(p.x * k, p.y * k, 0).applyQuaternion(roll).applyQuaternion(tilt).applyQuaternion(base).add(at);
  d.put(i, v.x, v.y, v.z);
  tilt.setFromAxisAngle(lean, angle * 0.45);
  d.aim(i, q.copy(base).multiply(tilt).multiply(roll));
  d.size[i] = s;
}

/** Light passing behind a hole is bent round it: what is behind shows above, below and beside it, never through it. */
function bend(d: Double, i: number, at: THREE.Vector3, power: number): void {
  v.fromArray(d.at, i * 3).sub(at).applyQuaternion(uneye);
  if (v.z >= 0 || power <= 0) return;
  const b = Math.max(1e-3, Math.hypot(v.x, v.y));
  const k = (1 + Math.sqrt(1 + (4 * power * -v.z) / (b * b))) / 2;
  v.x *= k;
  v.y *= k;
  v.applyQuaternion(eye).add(at);
  d.put(i, v.x, v.y, v.z);
}

/** The light of the character: the livelier of its two colours, never a dark one. */
function rays(primary: string, secondary: string): THREE.Color {
  const a = new THREE.Color(primary);
  const b = new THREE.Color(secondary);
  const life = (c: THREE.Color): number => {
    const o = { h: 0, s: 0, l: 0 };
    c.getHSL(o, THREE.SRGBColorSpace);
    return o.l < 0.2 ? o.l : o.s * (1 - Math.abs(o.l - 0.55)) + 0.35;
  };
  const c = life(a) >= life(b) ? a : b;
  const o = { h: 0, s: 0, l: 0 };
  c.getHSL(o, THREE.SRGBColorSpace);
  return c.setHSL(o.h, o.s, Math.max(o.l, 0.5), THREE.SRGBColorSpace);
}

/** A mouth of the hole, of radius 1: a ball that gives nothing back, and the light that goes round it to the eye. */
function mouth(fx: FxScope, color: THREE.Color): THREE.Group {
  const g = fx.add(new THREE.Group());
  const ball = fx.sphere([0, 0, 0], { mode: 'void', color, intensity: 0.7, hold: true, delay: 3600 }).object;
  ball.scale.setScalar(1);
  // solid, or it would be blurred by the motion of the tiles behind it; and new where it opens over what stood still
  const black = ball.material as THREE.Material;
  black.transparent = false;
  renews(black, float(0.7));
  const line = fx.glowMaterial({ color: color.clone().lerp(new THREE.Color('#FFFFFF'), 0.55), intensity: 2.6 }).material;
  g.add(ball, new THREE.Mesh(new THREE.TorusGeometry(1.05, 0.014, 6, 90), line));
  return g;
}

/** Its programs, drawn once at boot: `VFXManager.stageKit`. */
export const warmHole = (fx: FxScope, park: THREE.Object3D): void => void park.add(mouth(fx, new THREE.Color()));

export const cosmic: Flight = {
  seconds: SECONDS,
  launch: 0.02,
  across: 1.8,

  cut: () => ({ kind: 'tiles', cols: COLS, rows: ROWS }),

  // full before the lens, low above the table: so near to it they would burn a spot in the deck
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.18)) * mix(1, 0.3, ramp(t, SHUT - 0.08, SHUT)) * (1 - ramp(t, 0.92, 1.1)),

  stage(c, tl) {
    const { fx, vfx, d, lens, to } = c;
    const { high, big, air } = roomOf(c);
    const ray = rays(c.primary, c.secondary);
    d.hot.value.copy(ray).lerp(new THREE.Color('#FFF1DC'), 0.45);
    other.set(to.p.x, high, to.p.z);
    // both mouths exist from the start, shut; how wide they are is a function of time like all the rest
    const here = mouth(fx, ray);
    const there = fx.add(here.clone());
    here.position.copy(lens.p);
    there.position.copy(other);
    here.quaternion.copy(lens.q);
    there.quaternion.copy(lens.q);
    const open = (): void => {
      here.scale.setScalar(Math.max(1e-4, HOLE * lens.s * first(tl.time())));
      there.scale.setScalar(Math.max(1e-4, HOLE * big * second(tl.time())));
    };
    open();
    tl.to({}, { duration: SECONDS, ease: 'none', onUpdate: open }, 0);
    // the room behind is bent round it for as long as it is there
    const { shock, shockRadius } = vfx.rm.post;
    let bent = false;
    fx.onDispose(() => {
      if (bent) shock.value = 0;
    });
    let well: { release(): void } | undefined;
    tl.call(() => {
      fx.shock(lens.p, { strength: 0 });
      bent = true;
      // (here and not on the timeline: `shock` takes every tween off the two values, those still to come as well)
      fx.fromTo(shockRadius, { value: 0.02 }, { value: 0.1 * air, duration: 0.22, ease: 'power2.out', overwrite: true });
      fx.fromTo(shock, { value: 0 }, { value: 0.034 * air, duration: 0.3, ease: 'power2.out', overwrite: true });
      fx.sfx('vfx_shadow', { volume: 0.62, offset: 0.4 });
      // the dust of the vault goes in with it
      well = fx.well(lens.p, { radius: 5, pull: 60, swirl: 0.6 });
      fx.burst({
        count: 130, at: lens.p, spread: [0.2, 0.25, 0.2], ring: { radius: [1.5, 3.2], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 1.5, speed: [0, 0.4], swirl: [3, 6] },
        life: [0.3, 0.55], delay: [0, 0.12], size: [0.012, 0.03], color: ['#FFF4E0', ray, ray],
        shape: 'spark', stretch: 7, intensity: 2,
      });
    }, [], OPEN - 0.01);
    // what went in there comes out here: a thread of light for the eye to follow
    const thread = fx.add(new THREE.Object3D());
    thread.position.copy(lens.p);
    const cool = fx.trail(thread, { color: ray, width: 0.07, length: 16, intensity: 2 });
    tl.to(thread.position, { x: other.x, z: other.z, duration: 0.11, ease: 'power1.in' }, SHUT - 0.03);
    tl.to(thread.position, { y: other.y, duration: 0.11, ease: 'power2.in' }, SHUT - 0.03);
    tl.call(() => {
      bent = false;
      well?.release();
      fx.shock(lens.p, { strength: 0.05 * air, duration: 0.34, radius: 0.7 * air });
      fx.shockwave(lens.p, { color: ray, radius: 1.05 * lens.s, duration: 0.3, thickness: 0.035, intensity: 1.2, facing: 'camera' });
      fx.sfx('mythic_snap', { volume: 0.42, rate: 1.15 });
    }, [], SHUT - 0.02);
    tl.call(() => fx.sfx('foley/chime', { volume: 0.4, pan: c.pan, rate: 1.05 }), [], AGAIN);
    tl.call(() => cool(0.12), [], AGAIN + 0.1);
  },

  pose(c, t) {
    const { d, lens, to } = c;
    const { high, big } = roomOf(c);
    leap(c, t, UP, hold);
    eye.copy(lens.q);
    uneye.copy(eye).invert();
    other.set(to.p.x, high, to.p.z);
    const sunk = easeOut(ramp(t, OPEN, OPEN + 0.2));
    const near = first(t);
    const far = second(t);
    const shut = 1 - ramp(t, SECONDS - 0.08, SECONDS);
    for (let i = 0; i < d.count; i++) {
      const p = d.pieces[i]!;
      const r = Math.hypot(p.x, p.y);
      const out = Math.min(1, r / FAR);
      const tx = -p.y / Math.max(r, 1e-3);
      const ty = p.x / Math.max(r, 1e-3);
      // the ring of the disc it belongs to, and how fast that ring goes round
      const ring = mix(INNER, OUTER, ramp(r, HOLE, FAR)) + (p.seed - 0.5) * 0.05;
      const pace = (0.62 / ring) ** 1.5;

      const goes = PULL + (1 - out) * SPREAD + p.seed * 0.03;
      const x = r < HOLE ? ramp(t, OPEN, OPEN + 0.06 + r * 0.5) : ramp(t, goes, goes + FALL);
      if (x < 1) {
        // still in the sheet: the closer to the hole, the deeper it hangs; then down in the disc, round, and in
        const lay = r < HOLE ? 0 : easeInOut(ramp(x, 0, 0.34));
        const drop = r < HOLE ? 0 : easeIn(ramp(x, 0.56, 1), 2.2);
        const at = mix(r, ring, lay) * (1 - drop);
        orbit(d, i, hold.p, hold.q, hold.s, at, r < HOLE ? 0 : pace * (2.6 * x + 3.4 * easeIn(ramp(x, 0.5, 1), 2)), lay * (LEAN + (p.seed - 0.5) * 0.16));
        d.slide(i, hold, 0, 0, (-0.055 * sunk * (1 - lay)) / (r + 0.12));
        bend(d, i, hold.p, 0.2 * hold.s * near * lay);
        d.grow(i, 1 + 0.06 * lay - 0.7 * drop);
        d.draw(i, tx - p.x * drop, ty - p.y * drop, 0.2 * lay + 1.7 * drop);
        d.show(i, Math.max(0.35 * sunk, 0.75 * lay), 0.04 * lay + 0.7 * drop);
        continue;
      }
      if (t < AGAIN) {
        d.sit(i, to);
        d.show(i, 0, 0, 0, 1);
        continue;
      }
      // out of the other one, big, the same turns backwards; the whirlpool comes down, its heart is home first
      const late = t - out * LAG;
      const u = ramp(late, AGAIN, SECONDS - LAG);
      if (u >= 1) {
        const home = t - (SECONDS - LAG + out * LAG);
        d.sit(i, to);
        d.show(i, shut, 0.35 * shut * (1 - ramp(home, 0, 0.08)));
        continue;
      }
      const w = ramp(late, AGAIN, AGAIN + 0.2);
      const born = easeIn(1 - w, 2.4);
      const down = easeIn(ramp(u, 0.42, 1), 2.2);
      heart.set(to.p.x, mix(high, to.p.y, down), to.p.z);
      orbit(d, i, heart, to.q, mix(big, to.s, down), r * easeOut(w, 2.2), -TWIST * (1 - u) ** 1.8, 0);
      bend(d, i, other, 0.16 * far);
      d.grow(i, w <= 0 ? 0 : 1 - 0.7 * born);
      d.draw(i, tx, ty, 1.6 * born);
      d.show(i, 0.8, 0.5 * born);
    }
  },
};
