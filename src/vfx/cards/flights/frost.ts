import * as THREE from 'three/webgpu';
import { mixHex } from '../../choreo';
import type { Piece } from '../cuts';
import { newFrame } from '../Double';
import { backOut, bump, clamp01, curve, decay, easeIn, easeInOut, easeOut, hash, mix, ramp } from '../motion';
import { dusk, leap, type Flight, type FlightCtx } from './kit';

/**
 * SNOWFLAKE — the card freezes, and what falls on the table is a snow crystal. Before the lens rime climbs over it
 * from the corners until the picture is gone; a beat of silence; a crack, and it opens along a honeycomb into a star
 * with six arms, every cell carrying its bit of the picture. The star turns once as it comes down, its arms winding
 * after it like snow in a glass ball, and freezes back into the seat cell by cell, from the rim inwards. The rime
 * melts from the middle and leaves the print wet and bright.
 */

/** It is before the lens. */
const UP = 0.14;
/** Rime: from the first corner, to the middle of the card. */
const RIME = 0.03;
const CLIMB = 0.13;
/** After the silence, the crack; the arms shoot out, the twigs after them; light runs to the tips, and again at rest. */
const CRACK = 0.3;
const OPEN = 0.15;
const GLEAM = 0.45;
const REST = 0.86;
/** It leaves the lens; it hangs over the seat, and has almost turned once. */
const GLIDE = 0.58;
const OVER = 0.88;
/** How long a cell takes to come down from the star; the first one is home, and the last one so much later. */
const FALL = 0.12;
const HOME = 1;
const SPREAD = 0.16;
/** With the last one, in the middle, the rime begins to melt from there; the magnets take the card in. */
const MELT = 1.17;
const DROP = 1.23;
const SECONDS = 1.35;

/** Size of a cell, in slab units, and the air between two of them in the star. */
const CELL = 0.062;
const GAP = 1.08;
/** The star, in cells: how long an arm is; from which cell twigs leave it on both sides, and how long they are. */
const ARM = 9;
const TWIGS = [[4, 2], [6, 3], [8, 2]] as const;
/** The star is this big, against the card it was: it must stay in the picture. Then over the seat, how high, how tilted. */
const STAR = 0.87;
const LOW = 0.68;
const HANG = 1.4;
const TILT = 0.32;
/** The light of the room while it is before the lens. */
const HUSH = 0.35;

const TAU = Math.PI * 2;
const hold = newFrame();
const seat = newFrame();
const spot = new THREE.Vector3();
const middle = new THREE.Vector3();
const over = new THREE.Vector3();
const above = new THREE.Vector3();
const whole = new THREE.Quaternion();
const lie = new THREE.Quaternion();
const q = new THREE.Quaternion();
const spin = new THREE.Quaternion();
const axis = new THREE.Vector3();
const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);

interface Star {
  /** Where each piece stands in the star (slab units), and when it gets there, 0..1 from the middle to the last twig. */
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  late: Float32Array;
  /** 0 in the middle of the card, 1 at its corners. */
  rim: Float32Array;
  /** Too small to be a cell: it is loose snow round the star. */
  loose: Uint8Array;
}

/** The places of the star, middle first: x, y, and how late the crystal grows there. */
function places(): [number, number, number][] {
  const step = Math.sqrt(3) * CELL * GAP;
  const out: [number, number, number][] = [[0, 0, 0]];
  const dir = (a: number): [number, number] => [Math.cos((a * Math.PI) / 3) * step, Math.sin((a * Math.PI) / 3) * step];
  for (let a = 0; a < 6; a++) {
    const [ex, ey] = dir(a);
    for (let k = 1; k <= ARM; k++) out.push([k * ex, k * ey, k / (ARM + 4)]);
    for (const [k, n] of TWIGS) {
      for (const side of [-1, 1]) {
        const [tx, ty] = dir(a + side);
        for (let m = 1; m <= n; m++) out.push([k * ex + m * tx, k * ey + m * ty, (k + m * 1.8) / (ARM + 4)]);
      }
    }
  }
  return out;
}

const stars = new WeakMap<readonly Piece[], Star>();

/** Who goes where in the star: the whole cells take its places, each the one that crosses the fewest others' ways. */
function starOf(pieces: readonly Piece[]): Star {
  const known = stars.get(pieces);
  if (known) return known;
  const n = pieces.length;
  const s: Star = {
    x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), late: new Float32Array(n), rim: new Float32Array(n), loose: new Uint8Array(n),
  };
  const sites = places();
  const bySize = pieces.map((_, i) => i).sort((a, b) => pieces[b]!.area - pieces[a]!.area);
  const cells = bySize.slice(0, sites.length);
  // untangled: two that would cross swap places
  for (let pass = 0, tangled = true; tangled && pass < 24; pass++) {
    tangled = false;
    for (let i = 0; i < cells.length; i++) {
      const a = pieces[cells[i]!]!;
      for (let j = i + 1; j < cells.length; j++) {
        const b = pieces[cells[j]!]!;
        const u = sites[i]!;
        const v = sites[j]!;
        if ((a.x - b.x) * 1.6 * (u[0] - v[0]) + (a.y - b.y) * (u[1] - v[1]) >= 0) continue;
        sites[i] = v;
        sites[j] = u;
        tangled = true;
      }
    }
  }
  const reach = ARM * Math.sqrt(3) * CELL * GAP;
  for (let i = 0; i < n; i++) {
    const p = pieces[i]!;
    s.rim[i] = clamp01(Math.max(Math.abs(p.x) / 0.5, Math.abs(p.y) / 0.8));
    const a = hash(i, 1) * Math.PI * 2;
    const r = reach * (0.5 + 0.75 * Math.sqrt(hash(i, 2)));
    s.x[i] = Math.cos(a) * r;
    s.y[i] = Math.sin(a) * r;
    s.z[i] = (hash(i, 3) - 0.5) * 0.9;
    s.late[i] = 0.4;
    s.loose[i] = 1;
  }
  cells.forEach((i, k) => {
    const [x, y, late] = sites[k]!;
    s.x[i] = x;
    s.y[i] = y;
    s.z[i] = 0;
    s.late[i] = late;
    s.loose[i] = 0;
  });
  stars.set(pieces, s);
  return s;
}

/** How far a point of the card is from the nearest corner, 0..1. */
const inland = (p: Piece): number => clamp01(Math.hypot(0.5 - Math.abs(p.x), 0.8 - Math.abs(p.y)) / 0.94);

/** When a piece is home: from the rim inwards. */
const home = (s: Star, p: Piece, i: number): number => HOME + SPREAD * (1 - s.rim[i]!) + (p.seed - 0.5) * 0.03;

/** Light that passes over a cell: it is there at once, and gone in a few frames. */
const glint = (since: number): number => ramp(since, -0.02, 0) * decay(Math.max(0, since), 20);

const hsl = { h: 0, s: 0, l: 0 };

/** Ice takes a breath of the character's colour when that is a cold one; it never turns warm. */
function iceOf(c: FlightCtx): { ice: string; pale: string } {
  const tint = new THREE.Color();
  for (const hex of [c.primary, c.secondary]) {
    tint.set(hex).getHSL(hsl, THREE.SRGBColorSpace);
    if (hsl.s < 0.12 || hsl.h < 0.4 || hsl.h > 0.68) continue;
    tint.setHSL(hsl.h, Math.min(0.75, Math.max(0.5, hsl.s)), Math.min(0.72, Math.max(0.6, hsl.l)), THREE.SRGBColorSpace);
    const ice = `#${tint.getHexString()}`;
    return { ice, pale: mixHex(ice, '#FFFFFF', 0.62) };
  }
  return { ice: '#93C6E4', pale: '#DDEFFA' };
}

export const frost: Flight = {
  seconds: SECONDS,
  launch: 0.02,
  across: 2.6,

  cut: () => ({ kind: 'hex', size: CELL }),

  // less of the lamps on it once it is white; none on the table it comes down on
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.18)) * mix(1, 0.44, ramp(t, 0.16, 0.3)) * (1 - easeInOut(ramp(t, GLIDE, GLIDE + 0.24))),

  stage(c, tl) {
    const { d, fx, lens } = c;
    const { ice, pale } = iceOf(c);
    const star = starOf(d.pieces);
    const wide = lens.s / 2;
    d.glow.value.set(pale);
    d.hot.value.set(ice);
    dusk(c, tl, HUSH, RIME, GLIDE + 0.12);

    // the cold comes off it and sinks; its crackle is over before the silence
    tl.call(() => {
      fx.sfx('foley/ice', { volume: 0.4, rate: 0.96, duration: 0.17 });
      fx.burst({
        count: 14, at: lens.p, spread: [1.1 * wide, 0.9 * wide, wide],
        velocity: { dir: [0, -1, 0], cone: 0.9, speed: [0.3, 1] },
        life: [0.7, 1.3], size: [0.8 * wide, 1.5 * wide], endScale: 1.6, color: [pale, ice], gravity: 0.5, drag: 1, shape: 'smoke', blend: 'alpha', spin: 0.5, intensity: 0.2,
      });
    }, [], RIME + 0.05);

    // the crack: the powder jumps off, the picture is there again
    tl.call(() => {
      fx.sfx('foley/ice-2', { volume: 0.6, rate: 1.12 });
      fx.burst({
        count: 90, at: lens.p, spread: [wide, 0.85 * wide, 0.95 * wide],
        velocity: { dir: [0, 0.74, 0.67], cone: 1.5, speed: [0.3, 1.7], radial: 0.7 },
        life: [0.6, 1.4], size: [0.012, 0.04], color: ['#FFFFFF', pale], gravity: 1.1, drag: 2.2, shape: 'dot', blend: 'alpha', intensity: 1,
      });
    }, [], CRACK);

    // it snows where the star comes down
    for (const k of [0.15, 0.5, 0.85]) {
      const i = Math.floor(k * d.count);
      tl.call(() => {
        fx.stream({
          rate: 60, duration: HOME - GLIDE, count: 1, at: c.follow(i).position, spread: 0.25,
          velocity: { dir: [0, -1, 0], cone: 1.6, speed: [0.1, 0.6] },
          life: [0.5, 1.1], size: [0.014, 0.038], color: ['#FFFFFF', pale], gravity: 0.7, drag: 1.6, shape: 'dot', blend: 'alpha', intensity: 1,
        });
      }, [], GLIDE + 0.06);
    }

    // one tiny click each, as far as the ear can tell them apart
    const clicks = d.pieces.map((p, i) => home(star, p, i)).sort((a, b) => a - b);
    for (let k = 0; k < 10; k++) {
      const at = clicks[Math.floor(((k + 0.5) / 10) * clicks.length)]!;
      tl.call(() => fx.sfx('stat_tick', { volume: 0.1 + 0.012 * k, rate: 1.9 + 0.11 * k, pan: c.pan, pitchJitter: 0.05 }), [], at);
    }
  },

  pose(c, t) {
    const { d, to, lens, side } = c;
    const star = starOf(d.pieces);
    leap(c, t, UP, hold);
    seat.p.copy(to.p);
    seat.p.y += 0.3 * (1 - easeIn(ramp(t, DROP, SECONDS), 2.4));
    seat.q.copy(to.q);
    seat.s = to.s;

    const cracked = t - CRACK;
    // plates of ice while they fly; the card gets its body back under the rime
    d.thick.value = mix(1, 0.42, easeInOut(ramp(cracked, 0, OPEN)) * (1 - easeInOut(ramp(t, MELT - 0.06, DROP))));

    // the star, one body: it leaves the lens, lies down as a flake does, hangs over the seat and sinks on it
    const glide = easeInOut(ramp(t, GLIDE, OVER), 1.8);
    const sinks = easeInOut(ramp(t, OVER, HOME + SPREAD), 1.5);
    above.copy(seat.p);
    above.y += mix(HANG, 0.45, sinks);
    over.copy(to.p).lerp(lens.p, 0.3).setY(mix(to.p.y, lens.p.y, 0.8));
    curve(hold.p, over, above, glide, middle);
    const sweep = side * (0.6 + cracked * 8);
    const lean = 0.07 * easeOut(ramp(cracked, 0, 0.2)) + 0.24 * bump(glide);
    lie.copy(seat.q).multiply(spin.setFromAxisAngle(X, TILT * (1 - sinks)));
    whole.copy(hold.q).slerp(lie, glide).multiply(spin.setFromAxisAngle(axis.set(Math.cos(sweep), Math.sin(sweep), 0), lean));
    const big = lens.s * mix(STAR, LOW, glide);
    // once round: slowly before the lens, fast on the way, and it settles; what is far from the middle is late, the arms bend
    const turned = (0.06 * easeIn(ramp(t, CRACK + 0.1, GLIDE), 1.4) + 0.84 * easeInOut(ramp(t, GLIDE - 0.05, OVER + 0.01), 1.6) + 0.1 * ramp(t, OVER - 0.05, HOME + SPREAD)) * TAU;
    const late = 0.8 * bump(ramp(t, GLIDE, OVER));

    for (let i = 0; i < d.count; i++) {
      const p = d.pieces[i]!;
      const at = home(star, p, i);
      if (t >= at) {
        // frozen in: a glint, then the rime runs off it, from the middle outwards
        const wet = MELT + 0.08 * star.rim[i]!;
        d.sit(i, seat);
        d.wear(i, 0.92 * (1 - easeInOut(ramp(t, wet, wet + 0.08))), 0);
        d.show(i, 1 - ramp(t, SECONDS - 0.12, SECONDS - 0.01), 0, 0.4 * decay(t - at, 34) * (1 - ramp(t, 1.2, 1.3)));
        continue;
      }
      if (t < CRACK) {
        // white all over, and for a moment no picture at all
        const near = RIME + CLIMB * inland(p) + 0.014 * p.seed;
        d.sit(i, hold);
        d.wear(i, easeOut(ramp(t, near, near + 0.13), 1.5), 0);
        d.show(i, 0, 0, 0.3 * easeInOut(ramp(t, CRACK - 0.14, CRACK - 0.04)));
        continue;
      }
      const grown = CRACK + 0.035 + 0.07 * star.late[i]!;
      const w = backOut(ramp(t, grown, grown + OPEN), 0.8);
      const fall = ramp(t, at - FALL, at);
      // in the plane of the star first, over its place in the card; only then down into it
      const e = easeInOut(fall, 1.6);
      const x = mix(mix(p.x * hold.s, star.x[i]! * big, w), p.x * seat.s, e);
      const y = mix(mix(p.y * hold.s, star.y[i]! * big, w), p.y * seat.s, e);
      const a = side * mix(turned - late * star.late[i]!, TAU, e);
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      q.slerpQuaternions(whole, seat.q, e);
      spot.set(x * ca - y * sa, x * sa + y * ca, star.z[i]! * big * w * (1 - e)).applyQuaternion(q);
      spot.add(over.lerpVectors(middle, seat.p, easeIn(fall, 2.2)));
      d.put(i, spot.x, spot.y, spot.z);
      // each one rocks on itself and catches the light
      const b = hash(i, 7) * TAU;
      const rock = star.loose[i] ? 2 * w + cracked * 6 : (0.06 + 0.42 * bump(glide)) * w * Math.sin(cracked * 19 + p.seed * 9);
      q.multiply(spin.setFromAxisAngle(Z, a)).multiply(spin.setFromAxisAngle(axis.set(Math.cos(b), Math.sin(b), 0), rock * (1 - e)));
      d.aim(i, q);
      d.size[i] = mix(mix(hold.s, big * (star.loose[i] ? 0.45 : 1), w), seat.s, e);
      d.wear(i, star.loose[i] ? 1 : mix(mix(1, 0.52, easeOut(ramp(cracked, 0, 0.07))), 0.92, easeIn(fall, 2)), 0);
      const pulse = glint(t - GLEAM - 0.13 * star.late[i]!) + glint(t - REST - 0.08 * star.late[i]!);
      d.show(i, ramp(cracked, 0, 0.02), (0.42 * decay(cracked, 14) + 0.15 * w + 0.2 * pulse) * (1 - e), 0.12 * decay(cracked, 34) + (0.18 + 0.16 * star.late[i]!) * pulse);
    }
  },
};
