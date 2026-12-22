import * as THREE from 'three/webgpu';
import { DEVICE } from '../../../engine/device';
import { mixHex } from '../../choreo';
import { fireVolume, type FireRamp, type FireVolume } from '../../volume';
import type { Line, Piece } from '../cuts';
import { mixFrames, newFrame, type Frame } from '../Double';
import { bump, clamp01, decay, easeIn, easeInOut, easeOut, hash, mix, ramp } from '../motion';
import { dusk, leap, type Flight, type FlightCtx } from './kit';

/**
 * ASHES — the card burns, and is forged again. Before the lens it catches at one lower corner; a crooked line of
 * embers eats the picture on its way up, under real flames. What has burnt does not fall: it flows, a river of coals
 * that bends over the table with the fire at its head and gathers above the slot; there it is hammered back into a
 * card, white-hot from the middle outwards, block after block, and the picture comes out of the heat as the metal
 * cools and drops into its seat.
 */

/** It is before the lens. */
const UP = 0.16;
/** The corner catches; the line of embers has crossed the card this much later; each piece takes so long to char. */
const LIGHT = 0.1;
const BURN = 0.47;
const EAT = 0.12;
/** A coal's way down the river. */
const FLOW = 0.32;
/** The first block of the new card is struck; the last one so much later; how long a block dives for. */
const FORGE = 0.84;
const SPREAD = 0.22;
const DIVE = 0.1;
/** The new card is whole and falls into its seat. */
const DROP = 1.2;
const SECONDS = 1.34;
/** From corner to corner, in slab units; the fire is slow at first, then it runs. */
const SPAN = 1.84;
const RUN = 0.75;
/** One piece in so many comes off before the fire reaches it and sails up in the draught; it is ash after so long. */
const FLAKES = 0.055;
const ASH = 0.42;
/** The light of the room while it burns. */
const HUSH = 0.5;

const hold = newFrame();
const anvil = newFrame();
const seat = newFrame();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const out = new THREE.Vector3();
const c1 = new THREE.Vector3();
const c2 = new THREE.Vector3();
const start = new THREE.Vector3();
const pool = new THREE.Vector3();
const lean = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** How far a piece is from the corner that catches fire, 0..1, along a line as crooked as burning paper's. */
const reach = (p: Piece, side: number): number => {
  const x = 0.5 - p.x * side;
  const y = p.y + 0.8;
  return clamp01(Math.hypot(x * 0.9, y) / SPAN + 0.045 * Math.sin(x * 9 + y * 3.4) + 0.035 * Math.sin(y * 12 - x * 5) + (p.seed - 0.5) * 0.03);
};
const catches = (p: Piece, side: number): number => LIGHT + BURN * reach(p, side) ** RUN;
const eaten = (p: Piece, side: number, t: number): number => {
  const lit = catches(p, side);
  return 0.66 * easeIn(ramp(t, lit, lit + EAT), 1.2);
};
const isFlake = (p: Piece, i: number): boolean => p.area > 0.002 && p.y < 0.45 && hash(i, 17) < FLAKES;
const leaves = (p: Piece, side: number, flake: boolean): number => catches(p, side) + EAT * (flake ? 0.35 : 0.5 + 0.36 * p.seed);
/** When it is struck home: from the middle outwards, never before it is there. */
const struck = (p: Piece, off: number, flake: boolean): number =>
  Math.max(FORGE + SPREAD * clamp01(Math.hypot(p.x * 1.25, p.y) / 1.02 + (p.seed - 0.5) * 0.2), off + (flake ? ASH + DIVE : FLOW + DIVE * 0.4));

/** Where the card is forged: over its seat, larger, its face turned to whoever watches. */
function anvilOf(c: FlightCtx, f: Frame): Frame {
  f.p.copy(c.to.p);
  f.p.y += 0.8;
  f.p.z += 0.14;
  f.q.copy(c.to.q).multiply(lean.setFromAxisAngle(X, 0.3));
  f.s = 1.5;
  return f;
}

/** The axes of the picture: right, up, towards the eye. */
function axes(c: FlightCtx): void {
  right.set(1, 0, 0).applyQuaternion(c.lens.q);
  up.set(0, 1, 0).applyQuaternion(c.lens.q);
  out.set(0, 0, 1).applyQuaternion(c.lens.q);
}

/** How large all of it is: 1 before the lens, less when the card is asked to keep low over the table. */
const scaleOf = (c: FlightCtx): number => c.lens.s / 2;

/** The bends of the river between the card and the slot: out to the side and up, then down on the seat. */
function river(c: FlightCtx, r1: number, r2: number): void {
  const k = scaleOf(c);
  c1.copy(c.lens.p).addScaledVector(right, c.side * (1.7 + r1 * 0.7) * k).addScaledVector(up, (1 + r2 * 0.8) * k).addScaledVector(out, r1 * 0.6 * k);
  c2.copy(anvil.p).addScaledVector(right, c.side * (0.5 + r2 * 0.4) * k);
  c2.y += (2.6 + r1 * 0.7) * k;
  c2.z += 0.8 + r2 * 0.5;
}

/** Down the river from `a` to `b`, by `e`. */
function flow(a: THREE.Vector3, b: THREE.Vector3, e: number, to: THREE.Vector3): THREE.Vector3 {
  const v = 1 - e;
  const k0 = v * v * v;
  const k1 = 3 * v * v * e;
  const k2 = 3 * v * e * e;
  const k3 = e * e * e;
  return to.set(
    k0 * a.x + k1 * c1.x + k2 * c2.x + k3 * b.x,
    k0 * a.y + k1 * c1.y + k2 * c2.y + k3 * b.y,
    k0 * a.z + k1 * c1.z + k2 * c2.z + k3 * b.z,
  );
}

const hsl = { h: 0, s: 0, l: 0 };

/** The colours of its fire: an ordinary one, unless nothing about the character is warm (Azula's burns blue). */
function fireOf(c: FlightCtx): FireRamp {
  const tint = new THREE.Color(c.primary);
  const warm = (minL: number): boolean => {
    tint.getHSL(hsl, THREE.SRGBColorSpace);
    return hsl.s > 0.3 && hsl.l > minL && (hsl.h < 0.17 || hsl.h > 0.9);
  };
  let natural = warm(0);
  if (!natural) {
    tint.set(c.secondary);
    natural = warm(0.4);
    if (!natural) tint.set(c.primary).getHSL(hsl, THREE.SRGBColorSpace);
    // gunpowder and lead: no colour of its own
    if (hsl.s < 0.12) {
      natural = true;
      hsl.h = 0.06;
      hsl.s = 0.9;
    }
  }
  tint.setHSL(hsl.h, Math.max(hsl.s, 0.8), Math.min(0.56, Math.max(hsl.l, 0.46)), THREE.SRGBColorSpace);
  const own = `#${tint.getHexString()}`;
  const ember = natural ? mixHex(own, '#DC4A08', 0.6) : own;
  const hot = natural ? mixHex(own, '#FF8A1C', 0.72) : mixHex(own, '#FFFFFF', 0.22);
  return { deep: mixHex(ember, '#000000', 0.55), ember, hot, core: natural ? mixHex(hot, '#FFDC98', 0.55) : mixHex(hot, '#FFFFFF', 0.4) };
}

/** The body of the fire: on the line of embers while the picture burns, at the head of the river, round the anvil. */
function blaze(c: FlightCtx, fire: FireVolume, card: THREE.Object3D, t: number): void {
  const { lens, side } = c;
  axes(c);
  anvilOf(c, anvil);
  // the line one sees is where the pieces are half eaten: a little behind where they catch
  const r = Math.min(1.12, Math.max(0, (t - LIGHT - EAT * 0.7) / BURN) ** (1 / RUN)) * SPAN;
  const across = Math.min(1, r);
  start.copy(lens.p)
    .addScaledVector(right, side * (0.45 - across * 0.45) * lens.s)
    .addScaledVector(up, (-0.88 + r * 0.78) * lens.s)
    .addScaledVector(out, 0.16);
  const e = easeInOut(ramp(t, LIGHT + BURN * 1.02, FORGE + 0.04), 1.6);
  river(c, 0, 0);
  pool.copy(anvil.p);
  pool.y -= 0.6;
  flow(start, pool, e, fire.obj.position);
  fire.obj.quaternion.copy(lens.q).slerp(lean.identity(), easeIn(e, 2));
  fire.obj.quaternion.multiply(lean.setFromAxisAngle(Z, side * (0.2 * (1 - e) + 1.25 * bump(e))));
  const born = easeOut(ramp(t, LIGHT, LIGHT + 0.22));
  const k = scaleOf(c);
  // on its way it is a comet: a small head, a long tail
  const wide = mix((0.4 + across * 0.75) * k, 1.5, e) * (1 - 0.52 * bump(e));
  const tall = mix((0.9 + across * 1.5) * k, 2.1, e) * (1 + 0.25 * bump(e));
  fire.obj.scale.set(wide * (0.4 + 0.6 * born), tall * (0.3 + 0.7 * born), mix(0.42 * k, 1.3, e) * (1 - 0.3 * bump(e)));
  fire.amp.value = ramp(t, LIGHT, LIGHT + 0.05) * (1 - ramp(t, 1.06, 1.18));
  fire.fuel.value = 1 - 0.8 * easeIn(ramp(t, FORGE + 0.1, 1.16), 1.5);
  fire.hollow.value = easeIn(e, 3);
  // the bigger it is, the further one sees into it: what counts is that the picture is seen burning behind it
  fire.glow.value = mix(mix(0.7, 0.34, easeInOut(ramp(t, LIGHT + 0.2, LIGHT + BURN * 0.9))), 0.5, e);
  // once there is a card on the anvil again, the fire goes round it
  card.visible = t > FORGE + 0.06;
  card.position.copy(anvil.p);
  card.quaternion.copy(anvil.q);
}

export const flame: Flight = {
  seconds: SECONDS,
  launch: 0.02,

  // the crazing of charred wood: two families of cracks, never quite parallel
  cut() {
    const lines: Line[] = [];
    const family = (angle: number, n: number, half: number, key: number): void => {
      for (let k = 0; k < n; k++) {
        const a = angle + (hash(k, key) - 0.5) * 0.16;
        lines.push([Math.cos(a), Math.sin(a), ((k + 0.5 + (hash(k, key + 1) - 0.5) * 0.5) / n - 0.5) * 2 * half]);
      }
    };
    family(0.3, 12, 0.62, 3);
    family(0.3 + Math.PI / 2, 17, 0.9, 5);
    return { kind: 'chop', lines };
  },

  // the lamps leave it to its own light
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.18)) * (1 - easeInOut(ramp(t, LIGHT + 0.1, LIGHT + BURN + 0.1))),

  stage(c, tl) {
    const { d, fx, lens } = c;
    const k = scaleOf(c);
    const f = fireOf(c);
    axes(c);
    anvilOf(c, anvil);
    const rise = up.clone();
    const toEye = out.clone();
    const forge = anvil.p.clone();
    dusk(c, tl, HUSH, LIGHT, FORGE + 0.14);

    // coals are red; under the hammer the metal goes white, then back through the reds
    d.hot.value.set(f.hot).multiplyScalar(0.42);
    const light = d.glow.value.set(f.ember);
    const turns = (hex: THREE.ColorRepresentation, power: number, at: number, duration: number): void => {
      const { r, g, b } = new THREE.Color(hex).multiplyScalar(power);
      tl.to(light, { r, g, b, duration, ease: 'none' }, at);
    };
    turns(f.core, 1.15, FORGE - 0.02, 0.05);
    turns(f.hot, 0.9, FORGE + 0.1, 0.1);
    turns(f.ember, 0.7, FORGE + 0.2, 0.1);
    turns(f.deep, 0.6, FORGE + 0.3, 0.12);

    if (!DEVICE.handheld) {
      const fire = fireVolume(fx, { ramp: f, radius: 1, top: 0.6, height: 1 });
      fire.soot.value = 0.7;
      const card = fx.add(new THREE.Object3D());
      card.scale.setScalar(anvil.s);
      fire.volume.occludeWith(card, 0.5, 0.8);
      tl.to({ k: 0 }, { k: 1, duration: SECONDS, ease: 'none', onUpdate: () => blaze(c, fire, card, tl.time()) }, 0);
    }

    // sparks along the line of embers: the burner hops from one piece that burns to another
    const burner = new THREE.Vector3(0, -50, 0);
    const still = fx.onUpdate(() => {
      const t = tl.time();
      for (let n = 0; n < 24; n++) {
        const i = Math.floor(Math.random() * d.count);
        const g = eaten(d.pieces[i]!, c.side, t);
        if (g < 0.12 || g > 0.6) continue;
        burner.fromArray(d.at, i * 3).addScaledVector(toEye, 0.16);
        return;
      }
    });
    tl.call(still, [], LIGHT + BURN + EAT);
    tl.call(() => {
      fx.sfx('foley/fire', { volume: 0.55, rate: 0.94, panEnd: c.pan });
      // the higher it hangs the stronger: the pool it leaves on the table is always the same
      start.copy(lens.p).addScaledVector(rise, -1.4 * k).addScaledVector(toEye, -1.2 * k);
      fx.light(start, { color: f.hot, intensity: 3.9 * start.y ** 2, distance: 14, attack: 0.3, duration: 0.42 });
      fx.stream({
        rate: 190, duration: BURN + 0.1, count: 1, at: burner, spread: 0.12,
        velocity: { dir: rise, cone: 0.5, speed: [1.6, 5] },
        life: [0.3, 0.8], size: [0.014, 0.034], color: [f.hot, f.core, f.ember], gravity: -1.2, drag: 1.4, shape: 'spark', stretch: 2.4, intensity: 2.4,
      });
      if (!DEVICE.handheld) return;
      // no body of gas on a phone: licks of it
      fx.stream({
        rate: 90, duration: BURN + 0.1, count: 1, at: burner, spread: 0.1,
        velocity: { dir: rise, cone: 0.3, speed: [1.6, 3.4] },
        life: [0.22, 0.42], size: [0.3, 0.6], endScale: 0.3, color: [f.ember, f.hot], drag: 0.8, shape: 'smoke', stretch: 0.5, intensity: 1.2,
      });
    }, [], LIGHT + 0.02);

    // the river: it lights the table it passes over, and sheds
    tl.call(() => {
      river(c, 0, 0);
      flow(lens.p, forge, 0.62, start);
      fx.light(start, { color: f.hot, intensity: 2.2 * start.y ** 2, distance: 11, attack: 0.16, duration: 0.3 });
    }, [], LIGHT + BURN * 0.8);
    for (const share of [0.06, 0.2, 0.36, 0.5, 0.66, 0.82]) {
      const i = Math.floor(share * d.count);
      tl.call(() => {
        fx.stream({
          rate: 60, duration: FLOW + 0.1, count: 1, at: c.follow(i).position, spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: 1.6, speed: [0.2, 1.1] },
          life: [0.25, 0.7], size: [0.014, 0.036], color: [f.hot, f.core, f.ember], gravity: -0.5, drag: 1.5, shape: 'ember', intensity: 2.2,
        });
      }, [], leaves(d.pieces[i]!, c.side, false));
    }

    // three strokes of the hammer, each one further out
    for (let n = 0; n < 3; n++) {
      tl.call(() => {
        fx.sfx(n ? 'foley/hammer-2' : 'foley/hammer', { volume: 0.5 - n * 0.1, rate: 1 + n * 0.09, pan: c.pan, pitchJitter: 0.02 });
        if (!n) fx.light([forge.x, forge.y + 1, forge.z + 0.4], { color: f.hot, intensity: 10, distance: 7, duration: 0.55 });
        fx.burst({
          count: 26, at: forge, spread: [0.2 + n * 0.16, 0.04, 0.3 + n * 0.24],
          velocity: { dir: [0, 1, 0], cone: 1.25, speed: [2, 6.5] },
          life: [0.25, 0.7], size: [0.014, 0.034], color: [f.core, f.hot], gravity: 9, drag: 0.6, shape: 'spark', stretch: 3.4, intensity: 2.6,
        });
      }, [], FORGE + 0.02 + n * 0.1);
    }
    // the metal ticks as it shrinks
    for (const [n, at] of [1.13, 1.17, 1.25].entries()) {
      tl.call(() => fx.sfx('stat_tick', { volume: 0.2 - n * 0.04, rate: 1.5 + n * 0.22, pan: c.pan, pitchJitter: 0.04 }), [], at);
    }
  },

  pose(c, t) {
    const { d, to, side } = c;
    leap(c, t, UP, hold);
    // it turns a little as it burns: one sees into the picture
    hold.q.multiply(lean.setFromAxisAngle(Y, side * 0.16 * easeInOut(ramp(t, UP * 0.6, LIGHT + BURN))));
    axes(c);
    anvilOf(c, anvil);
    mixFrames(anvil, to, easeIn(ramp(t, DROP, SECONDS), 2.6), seat);
    for (let i = 0; i < d.count; i++) {
      const p = d.pieces[i]!;
      const flake = isFlake(p, i);
      const off = leaves(p, side, flake);
      const hit = struck(p, off, flake);
      d.wear(i, 0, 0);
      if (t >= hit) {
        // struck: all light, then the heat goes out of it, sooner here, later there, and the joint shuts
        const k = t - hit;
        const cool = 1 - ramp(t, SECONDS - 0.12, SECONDS - 0.01);
        d.sit(i, seat);
        d.grow(i, 1 + 0.14 * decay(k, 30) * cool);
        d.slide(i, seat, 0, 0, -0.06 * decay(k, 26) * cool);
        d.show(i, 0, 0.45 * decay(k, 24) * cool, 0.95 * decay(k, 7 + 13 * hash(i, 19)) * cool, 0);
        continue;
      }
      d.sit(i, hold);
      if (t < off) {
        const g = eaten(p, side, t);
        d.slide(i, hold, 0, 0, 0.12 * g * g);
        d.tumble(i, -0.7 * g * g, side * 0.7 * g * g, 0);
        d.show(i, 0, 0, 0, g);
        continue;
      }
      const dive = ramp(t, hit - DIVE, hit);
      if (flake && dive <= 0) {
        // paper in a chimney: it curls away upwards and is gone before it is out of the picture
        const v = ramp(t, off, off + ASH);
        const sway = Math.sin(v * 5 + hash(i, 3) * 6);
        const o = i * 3;
        const climb = (0.6 + hash(i, 5) * 0.6) * hold.s * easeOut(v, 1.5);
        const drift = side * 0.5 * v + sway * 0.24 * v;
        const near = 0.4 * hold.s * v;
        d.at[o] = d.at[o]! + up.x * climb + right.x * drift + out.x * near;
        d.at[o + 1] = d.at[o + 1]! + up.y * climb + right.y * drift + out.y * near;
        d.at[o + 2] = d.at[o + 2]! + up.z * climb + right.z * drift + out.z * near;
        d.tumble(i, -v * (3 + hash(i, 7) * 4), sway * 0.9 * v, v * 2);
        d.show(i, 0.7, 0.12, 0, mix(0.24, 1.1, easeIn(v, 1.8)));
        continue;
      }
      // a coal: up in the draught, into the river, round above the seat until its turn
      const u = ramp(t, off, off + FLOW);
      const turn = side * 9 * t + hash(i, 3) * Math.PI * 2;
      const wide = 0.55 + hash(i, 5) * 0.65;
      pool.copy(anvil.p);
      pool.x += Math.cos(turn) * wide;
      pool.y += 0.3 + (hash(i, 7) - 0.5) * 0.5;
      pool.z += Math.sin(turn) * wide * 0.8;
      const r1 = hash(i, 9) - 0.5;
      river(c, r1, hash(i, 11) - 0.5);
      flow(start.fromArray(d.at, i * 3), pool, easeInOut(u, 1.5), start).toArray(d.at, i * 3);
      const spin = (t - off) * (5 + hash(i, 13) * 7);
      d.tumble(i, spin, spin * 0.6 * (r1 > 0 ? 1 : -1), 0);
      d.size[i] = mix(hold.s, 0.9, easeOut(u, 1.6));
      d.home(i, seat, easeIn(dive, 2));
      const breath = 0.5 + 0.5 * Math.sin(t * 21 + p.seed * 40);
      const ash = flake ? 1.1 : mix(eaten(p, side, off), 0.24 + 0.1 * p.seed, ramp(u, 0, 0.25));
      d.show(i, 1, 0.2 + 0.3 * dive, mix((0.12 + 0.28 * breath) * ramp(u, 0, 0.3), 0.95, dive), mix(ash, 0, dive));
    }
  },
};
