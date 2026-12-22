import * as THREE from 'three/webgpu';
import { newFrame } from '../Double';
import { backIn, backOut, bump, decay, easeIn, easeInOut, easeOut, hash, mix, ramp } from '../motion';
import { type Flight, type FlightCtx } from './kit';

/**
 * METEOR — a fist that stops a hand from your face, and then is not for you. The card rushes at the lens until it
 * fills the picture, stops dead, trembles while light comes through its cracks; then it is hurled at the slot and
 * bursts there. The shards go up as the crown of a splash does, and hang: the picture in pieces, turning in the
 * air. The magnets of the seat call them; all at once they face the same way, fall, and the slab slams shut.
 */

/** As near to the lens as it comes. */
const STOP = 0.15;
const HURL = 0.28;
const LAND = 0.42;
/** The magnets take the shards, and the slab is whole again. */
const CALL = 0.86;
const SLAM = 1.1;

/** Where the fist lands, in the slab: on the chest, so the face breaks into pieces one can still tell. */
const STRIKE = [0.05, -0.33] as const;
/** How much nearer than the lens' own stage it comes, how much higher (clear of the keys), how much bigger. */
const NEARER = 1.0;
const ABOVE = 0.17;
const FULL = 1.22;
/** Gravity of the throw, in a film so fast that the crown seems to hang. */
const G = 5.4;
/** The crown: how far its rim opens (across, and in depth: from the lens it is a circle), how high it stands. */
const WIDE = [1.95, 2.45] as const;
const RIM = 2.1;
/** How far the middle comes out of it at the lens, and how big the shards are up there. */
const JET = 1.5;
const GROWN = 2.4;
/** How far it leans from over the slot towards the lens: across, and out of the picture. */
const LEAN = [0.3, 0.34] as const;

const near = newFrame();
const now = newFrame();
const back = new THREE.Vector3();
const up = new THREE.Vector3();
const axis = new THREE.Vector3();
const q = new THREE.Quaternion();
const facing = new THREE.Quaternion();
const RIGHT = new THREE.Vector3(1, 0, 0);
const BACK = new THREE.Vector3(0, 0, 1);

/** The film of the throw, 1 at the top: it runs through the burst, then crawls. */
const film = (t: number): number => 0.78 * easeOut(ramp(t, LAND, LAND + 0.18), 2.2) + 0.46 * ramp(t, LAND, CALL);

/** Shard `i` in the crown at second `s` of the film; `calm` 1 = it faces the lens like all the others. */
function crown(c: FlightCtx, i: number, s: number, calm: number): void {
  const { d, to, lens } = c;
  const p = d.pieces[i]!;
  const u = p.x / 0.5;
  const v = p.y / 0.8;
  // the slab's rectangle opens into a ring: its frame is the rim, the picture stays in order inside
  const far = Math.min(1, Math.max(Math.abs(u), Math.abs(v)));
  const way = (far / (Math.hypot(u, v) || 1)) * (0.95 + 0.1 * hash(i, 5));
  const x = u * way;
  const y = v * way;
  const high = RIM + 0.55 * hash(i, 3) * far;
  const jet = JET * (1 - far) ** 1.5 * (0.4 + 0.6 * hash(i, 4)) * (2 * s - s * s);
  d.sit(i, to);
  d.move(
    i,
    (x * WIDE[0] - p.x + (lens.p.x - to.p.x) * LEAN[0]) * s,
    Math.max(0, Math.sqrt(2 * G * high) * s - 0.5 * G * s * s) + back.y * jet,
    (p.y - y * WIDE[1] + (lens.p.z - to.p.z) * LEAN[1]) * s + back.z * jet,
  );
  const rise = easeOut(s, 2);
  d.grow(i, mix(1, GROWN, rise));
  // the print looks at the lens, the ring curls in like the wall of a splash
  d.aim(i, q.slerpQuaternions(to.q, facing, rise));
  axis.set(y, 0, x).normalize();
  d.spin(i, axis, 0.5 * far * rise * (1 - calm));
  // the smaller, the more they tumble on the way up; at the top every one has come round to its face, and swings
  const turns = p.r > 0.16 ? 0 : p.r > 0.07 ? 1 : 2;
  const swing = (0.03 + 0.05 * hash(i, 8)) * Math.sin((s - 0.75 - 0.3 * hash(i, 11)) * 6);
  const w = turns * easeOut(ramp(s, 0, 0.9), 1.5) + swing * rise;
  axis.x += (hash(i, 9) - 0.5) * 1.2;
  axis.z += (hash(i, 10) - 0.5) * 1.2;
  d.spin(i, axis.normalize(), mix(w, Math.round(w), calm) * Math.PI * 2);
}

export const impact: Flight = {
  seconds: 1.3,
  launch: 0.02,
  land: LAND,

  cut: () => ({ kind: 'shards', at: STRIKE, spokes: 11, seed: 11 }),

  stage(c, tl) {
    const { fx, d, sm, to, lens, heavy } = c;
    d.hot.value.set('#FF8A34').lerp(new THREE.Color(c.primary), 0.35);
    const hot = d.hot.value;
    // it stops short of the glass
    tl.call(() => {
      fx.shake(0.16);
      fx.shock(lens.p, { strength: 0.012, duration: 0.3, radius: 0.9 });
      fx.sfx('foley/vault', { volume: 0.32, rate: 0.72, pitchJitter: 0 });
    }, [], STOP);
    tl.call(() => {
      fx.stream({
        count: 1, rate: 1100, duration: LAND - HURL - 0.04, at: c.follow(0).position, spread: 0.7,
        velocity: { dir: [-c.side * 0.4, 1, 1], cone: 0.5, speed: [1, 5] },
        life: [0.12, 0.4], size: [0.016, 0.04], color: ['#FFE2B8', '#FF9A48', c.primary], drag: 2, shape: 'spark', stretch: 4, intensity: 2.2,
      });
    }, [], HURL + 0.04);
    // contact: the blow, and what it throws up besides the card
    tl.call(() => {
      const at: [number, number, number] = [to.p.x, 0.12, to.p.z];
      fx.sfx('clash_hit', { volume: 0.72 * heavy, rate: 0.86, pan: c.pan });
      fx.hitStop(0.055, 0.05);
      fx.shake(0.34 * heavy);
      fx.shock([to.p.x, 0.3, to.p.z], { strength: 0.03 * heavy, duration: 0.5, radius: 0.8 });
      fx.light([to.p.x, 0.6, to.p.z], { color: '#FFB46A', intensity: 7 * heavy, distance: 6, duration: 0.32 });
      sm.impact?.fire(new THREE.Vector3(to.p.x, 0.6, to.p.z), { color: '#FFC48A', intensity: 24 * heavy, duration: 0.4 });
      fx.crack([to.p.x, 0.062, to.p.z], { color: '#FF5A1C', radius: 1.7, duration: 0.42, intensity: 1.2, scale: 3 });
      fx.shockwave([to.p.x, 0.07, to.p.z], { color: hot, radius: 3.2, duration: 0.6, facing: 'y', intensity: 1.1, thickness: 0.05 });
      fx.burst({
        count: 64, at, spread: [0.45, 0.02, 0.7],
        velocity: { dir: [0, 1, 0], cone: 0.75, speed: [3, 11], radial: [1, 4] },
        life: [0.25, 0.8], size: [0.014, 0.034], color: ['#FFE2B8', '#FF9A48', c.primary], gravity: 9, shape: 'spark', stretch: 4, intensity: 2.2,
      });
      fx.burst({
        count: 12, at, ring: { radius: [0.6, 0.95] },
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [2, 5.5], radial: [0.8, 2.4] },
        life: [0.7, 1.2], size: [0.03, 0.08], color: ['#2B3036', '#3A3F46', '#8E877B'], gravity: 11, solid: 'metal', shape: 'shard', linger: 4,
      });
    }, [], LAND);
    // the seat calls its slab back, and everything loose with it
    tl.call(() => {
      const well = fx.well([to.p.x, 0.1, to.p.z], { radius: 4.5, pull: 60, swirl: 0.1 });
      fx.tween({ k: 0 }, { k: 1, duration: SLAM - CALL, onComplete: () => well.release() });
    }, [], CALL);
    tl.call(() => {
      fx.sfx('foley/hammer', { volume: 0.5, rate: 0.85, pan: c.pan });
      fx.shake(0.24 * heavy);
      sm.wave(to.p.x, to.p.z, c.mark, 0.8, 6);
      fx.light([to.p.x, 0.9, to.p.z], { color: hot, intensity: 3, distance: 3.5, duration: 0.3 });
      fx.shockwave([to.p.x, 0.12, to.p.z], { color: hot, radius: 1.6, duration: 0.32, facing: 'y', intensity: 1.1, thickness: 0.04 });
      fx.burst({
        count: 46, at: [to.p.x, 0.16, to.p.z], spread: [0.45, 0.01, 0.72],
        velocity: { dir: [0, 1, 0], cone: 1.35, speed: [1.5, 6] },
        life: [0.15, 0.45], size: [0.014, 0.032], color: ['#FFE2B8', '#FF9A48', c.primary], gravity: 8, shape: 'spark', stretch: 4, intensity: 2.4,
      });
    }, [], SLAM);
  },

  // off while the pieces are down on the table: so near, the lamps would only burn it
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.18)) * (1 - ramp(t, HURL + 0.04, LAND))
    + 0.45 * ramp(t, LAND + 0.03, LAND + 0.16) * (1 - ramp(t, CALL + 0.06, SLAM - 0.03)),

  pose(c, t) {
    const { d, from, lens, to } = c;
    back.set(0, 0, 1).applyQuaternion(lens.q);
    up.set(0, 1, 0).applyQuaternion(lens.q);
    if (t < LAND) {
      d.thick.value = 1;
      near.p.copy(lens.p).addScaledVector(back, NEARER).addScaledVector(up, ABOVE);
      near.q.copy(lens.q);
      near.s = lens.s * FULL;
      // it comes on without slowing down, and stops as if it had met glass
      const e = easeInOut(ramp(t, 0, STOP), 1.25);
      now.p.lerpVectors(from.p, near.p, e);
      now.q.slerpQuaternions(from.q, near.q, easeOut(e, 1.5));
      now.s = mix(from.s, near.s, e);
      now.p.addScaledVector(back, -0.3 * Math.sin((t - STOP) * 60) * decay(t - STOP, 26));
      // clenched
      const grip = ramp(t, STOP + 0.02, HURL) ** 1.5;
      const shiver = 0.045 * grip * (1 - ramp(t, HURL, HURL + 0.03));
      now.p.x += Math.sin(t * 211) * shiver;
      now.p.y += Math.sin(t * 173 + 1) * shiver;
      now.q.multiply(q.setFromAxisAngle(BACK, Math.sin(t * 190 + 2) * shiver * 0.35));
      now.s *= 1 - 0.035 * grip;
      // hurled
      const u = ramp(t, HURL, LAND);
      const f = backIn(u, 0.9);
      if (u > 0) {
        now.p.lerp(to.p, f);
        now.q.slerp(to.q, Math.max(0, f));
        now.q.premultiply(q.setFromAxisAngle(RIGHT, -0.45 * bump(easeIn(u, 1.6))));
        now.s = mix(now.s, to.s, f);
      }
      for (let i = 0; i < d.count; i++) {
        const p = d.pieces[i]!;
        d.sit(i, now);
        // light finds its way out from where the fist closes
        const reach = Math.hypot(p.x - STRIKE[0], (p.y - STRIKE[1]) * 0.8);
        const lit = ramp(grip * 1.25 - reach, 0, 0.3);
        d.show(i, 0, lit * (0.34 + 0.12 * Math.sin(t * 130 + i)) + easeIn(u, 2) * 0.4);
      }
      return;
    }
    const s = film(t);
    const hit = t - LAND;
    const calm = backOut(ramp(t, CALL - 0.03, CALL + 0.05), 1.6);
    const shut = t - SLAM;
    const quiet = 1 - ramp(t, SLAM, c.seconds);
    facing.slerpQuaternions(to.q, lens.q, 0.9);
    // in the air they are splinters of a plate, not blocks
    d.thick.value = 1 - 0.68 * easeOut(ramp(hit, 0, 0.15)) * (1 - easeIn(ramp(t, CALL, SLAM), 2));
    for (let i = 0; i < d.count; i++) {
      const p = d.pieces[i]!;
      const reach = Math.hypot(p.x - STRIKE[0], (p.y - STRIKE[1]) * 0.8);
      // the smallest are all edge: as hot as the others, they would be one white stain on the picture
      const edge = 0.3 + 0.7 * ramp(p.r, 0.04, 0.15);
      if (shut >= 0) {
        d.sit(i, to);
        // the blow runs out through the shards, and the seams cool behind it
        d.move(i, 0, 0.05 * bump(ramp(shut - reach * 0.05, 0, 0.07)), 0);
        d.show(i, quiet * quiet, quiet * decay(shut - reach * 0.05, 7) * 0.55 * edge);
        continue;
      }
      if (hit < 0.004) {
        d.sit(i, to);
        d.show(i, 0, 1, 0.4 * (1 - ramp(reach, 0, 0.5)));
        continue;
      }
      crown(c, i, s, calm);
      const u = ramp(t, CALL + 0.05 + 0.02 * p.seed, SLAM);
      d.home(i, to, easeIn(u, 2.6));
      d.show(i, 1, 0.12 + (0.6 * decay(hit, 18) + 0.2 * calm + 0.25 * easeIn(u, 3)) * edge);
    }
  },
};
