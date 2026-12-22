import * as THREE from 'three/webgpu';
import { exp, float, length, max, mix as blend, modelScale, modelWorldMatrixInverse, smoothstep, uniform, vec3, vec4 } from 'three/tsl';
import { DEVICE } from '../../../engine/device';
import { slotCenter, type PlayerId } from '../../../engine/layout';
import { renews } from '../../../engine/Temporal';
import { mixHex } from '../../choreo';
import { marchMaterial, noiseAt, volumeBox, type Float, type V3 } from '../../volume/march';
import { mixFrames, newFrame, type Frame } from '../Double';
import { backOut, bump, easeIn, easeInOut, easeOut, hash, mix, ramp } from '../motion';
import { dusk, leap, type Flight, type FlightCtx } from './kit';

/**
 * KAWARIMI — a pop of smoke before the lens, and out of it comes a hand of five: the same card. They are dealt over
 * the table, change places twice, faster than one can follow, and stop, each over a seat. A breath. One after the
 * other they turn, and were never there: smoke, embers, a blank black plate, smoke, and the last one, a moment later,
 * smoke. The real one lies in its slot. It has been there a while.
 */

/** The fakes; the piece after them is the card. */
const FAKES = 5;
/** Who goes to whose place: neighbours first, then half the row across. */
const FIRST = [1, 0, 2, 4, 3] as const;
const THEN = [3, 4, 2, 0, 1] as const;

const UP = 0.1;
/** The hand opens in the smoke, and is held up; each card is dealt; they change places; they stop. */
const FAN = [0.105, 0.21] as const;
const DEAL = 0.27;
const SWAP = [0.39, 0.49, 0.595] as const;
const SEATS = 0.69;
/** They stand there, dead still; then they go, the furthest from the slot first; the last lets one hope. */
const TELL = 0.79;
const BEAT = 0.062;
const LAST = 1.06;
/** The card, under the smoke that hid it. */
const SHOWN = 1.12;
const END = 1.22;

/** The hand: how big its cards are (of what stands at the lens), the angle between two, how far below they are held. */
const HAND = { size: 0.78, step: 0.27, hold: 1.2 };
/** The two seats of its own side where a fake stops, by slot: never where its smoke would hide the slot. The first goes last. */
const NEAR = [[2, 6], [3, 6], [0, 4], [1, 5], [6, 1], [3, 0], [4, 2]] as const;
/** The row over the table, and over the seats: how big, how far apart, how high. */
const ROW = { size: 1.3, step: 2.05 };
const SEAT = { size: 1.12, back: 1.36, front: 1.02 };

const Z = new THREE.Vector3(0, 0, 1);
const f = newFrame();
const g = newFrame();
const q = new THREE.Quaternion();
/** The picture's own axes, and the middle of the row. */
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const out = new THREE.Vector3();
const row = new THREE.Vector3();
const ROW_AT = new THREE.Vector3(0, 3, 2.3);
/** How much of its size the row has: it closes up where the picture is narrow. */
let fit = 1;

/* ── the smoke ───────────────────────────────────────────────────────── */

/** Where a bomb goes off, how big its smoke gets, when, for how long; `parts`: so long after, it opens in the middle, along its z. */
interface Bomb {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  size: THREE.Vector3;
  at: number;
  life: number;
  parts?: number;
}

/** As many as can go off in a flight: the hand, the fakes that end so, the seat. */
const BOMBS = 5;

/**
 * Balls of smoke with an inside: billows lit by the lamp over the table, dark underneath, that swell in a few frames
 * and come apart in wisps. One material for all; each ball carries its own numbers.
 */
class Smoke {
  readonly group = new THREE.Group();
  readonly lit = uniform(new THREE.Color('#B9B3A9'));
  readonly shade = uniform(new THREE.Color('#2B2927'));

  constructor() {
    const material = this.build();
    for (let i = 0; i < BOMBS; i++) {
      const ball = new THREE.Mesh(volumeBox(), material);
      ball.name = 'smoke-bomb';
      ball.userData = { sharedGeometry: true, puff: new THREE.Vector4(1, 0, -0.2, i) };
      ball.renderOrder = 21;
      ball.raycast = () => {};
      ball.visible = false;
      this.group.add(ball);
    }
  }

  /** Every ball as it is at second `t` of the flight. */
  blow(bombs: readonly Bomb[], t: number): void {
    this.group.children.forEach((ball, i) => {
      const b = bombs[i];
      const age = b ? t - b.at : -1;
      ball.visible = !!b && age > 0 && age < b.life;
      if (!b || !ball.visible) return;
      const u = age / b.life;
      ball.position.copy(b.p).addScaledVector(up, 0.12 * b.size.y * u);
      ball.quaternion.copy(b.q);
      ball.scale.copy(b.size).multiplyScalar(1 + (b.parts ? 0.4 : 0.18) * u);
      (ball.userData.puff as THREE.Vector4).set(
        mix(0.35, 1, easeOut(ramp(age, 0, 0.08), 3)),
        1.3 * easeIn(ramp(u, b.parts ? 0.3 : 0.2, 1), 1.25),
        b.parts ? mix(-0.2, 0.46, easeOut(ramp(age, b.parts, b.parts + 0.2), 1.7)) : -0.2,
        i * 3.7 + age * 1.6,
      );
    });
  }

  hide(): void {
    for (const ball of this.group.children) ball.visible = false;
  }

  private build(): THREE.MeshBasicNodeMaterial {
    // how much of its box it fills, how thin it is, the hole in its middle, its clock
    const puff = uniform(new THREE.Vector4()).onObjectUpdate((frame) => frame.object?.userData.puff as THREE.Vector4 | undefined);
    // across the picture, from above and the left: every billow has its shade (the box is flat: only its turn counts)
    const lamp = modelWorldMatrixInverse.mul(vec4(-0.62, 0.5, -0.6, 0)).xyz.mul(modelScale).normalize();
    const body = (p: V3): Float => {
      const n = noiseAt(p.mul(1.3).div(puff.x.mul(0.5).add(0.5)).add(vec3(0.13, -0.31, 0.21).mul(puff.w)) as V3).r;
      const lump = n.sub(0.3);
      const shape = float(1).sub(smoothstep(0.55, 1, length(p).div(puff.x.mul(0.33)).sub(lump.mul(0.8))));
      const hole = smoothstep(puff.z.sub(0.09), puff.z.add(0.05), length(p.xy).add(lump.mul(0.16)));
      // toward the edge only the crowns of the billows are left
      return shape.sub(float(1).sub(n).mul(0.55)).mul(2.2).clamp(0, 1).mul(hole) as Float;
    };
    const { material } = marchMaterial({
      steps: 22,
      sample: (p) => {
        const fine = noiseAt(p.mul(3.1).add(vec3(0.31, -0.2, 0.77).mul(puff.w)) as V3).g;
        const dens = max(body(p).sub(puff.y.mul(fine.mul(0.8).add(0.6))), 0);
        const above = body(p.add(lamp.mul(0.07)) as V3).add(body(p.add(lamp.mul(0.18)) as V3));
        const reach = exp(above.mul(-1.15).mul(float(1).sub(puff.y.mul(0.5))));
        return { sigma: dens.mul(8) as Float, light: blend(this.shade, this.lit, reach.mul(0.85).add(fine.mul(0.1)).add(0.08)) as V3 };
      },
    }, float(1) as Float);
    material.name = 'smoke-bomb';
    renews(material, float(0.35));
    return material;
  }
}

let smoke: Smoke | null = null;
/** The one set of smoke balls there is, hidden. Ask for it at boot, so that its program is built with the others. */
export const smokeBombs = (): THREE.Group => (smoke ??= new Smoke()).group;
/** Two cards may be in the air at once, and there is smoke for one: the last to leave has it. */
let holder: FlightCtx | null = null;

/* ── the cast ────────────────────────────────────────────────────────── */

interface Fake {
  /** Where it stops: over a seat (higher in the back row, or the front one would hide it). */
  seat: THREE.Vector3;
  /** When it goes, and how. */
  at: number;
  end: 'smoke' | 'embers' | 'plate';
}

const over = (player: PlayerId, slot: number): THREE.Vector3 => slotCenter(player, slot, new THREE.Vector3()).setY(slot > 3 ? SEAT.front : SEAT.back);

/** Five seats, never the right one: two on its side, three on the other; from left to right. */
function seats(c: FlightCtx): THREE.Vector3[] {
  const other = (1 - c.player) as PlayerId;
  const at = (player: PlayerId) => (slot: number): THREE.Vector3 => over(player, slot);
  return [...NEAR[c.slot]!.map(at(c.player)), ...[0, 5, 3].map(at(other))].sort((a, b) => a.x - b.x);
}

const casts = new WeakMap<FlightCtx, Fake[]>();

/** What each fake does, worked out once a flight. */
function castOf(c: FlightCtx): Fake[] {
  let cast = casts.get(c);
  if (!cast) {
    const places = seats(c);
    cast = Array.from({ length: FAKES }, (_, k) => ({ seat: places[THEN[FIRST[k]!]!]!, at: 0, end: 'smoke' as const }));
    const last = over(c.player, NEAR[c.slot]![0]);
    const wait = (fake: Fake): number => (fake.seat.equals(last) ? -1 : fake.seat.distanceTo(c.to.p));
    const order = [...cast].sort((a, b) => wait(b) - wait(a));
    order.forEach((fake, n) => {
      fake.at = n === FAKES - 1 ? LAST : TELL + n * BEAT;
      fake.end = n === 1 ? 'embers' : n === 2 ? 'plate' : 'smoke';
    });
    casts.set(c, cast);
  }
  return cast;
}

/* ── where they are ──────────────────────────────────────────────────── */

function axes(c: FlightCtx): void {
  right.set(1, 0, 0).applyQuaternion(c.lens.q);
  up.set(0, 1, 0).applyQuaternion(c.lens.q);
  out.set(0, 0, 1).applyQuaternion(c.lens.q);
  // the middle of the row is the middle of the picture
  row.copy(ROW_AT).addScaledVector(right, right.dot(c.lens.p) - right.dot(ROW_AT));
  fit = Math.min(1, c.room(row) / (2 * ROW.step + 0.55 * ROW.size));
}

/** Card `k` in a hand held up to the lens, open by `e`. */
function hand(c: FlightCtx, k: number, e: number, to: Frame): Frame {
  const { lens } = c;
  const a = (k - 2) * HAND.step * e;
  const hold = HAND.hold * lens.s;
  to.p.copy(lens.p).addScaledVector(right, hold * Math.sin(a)).addScaledVector(up, hold * (Math.cos(a) - 1) + 0.17 * lens.s * e)
    .addScaledVector(out, (0.56 + 0.09 * (k - 2)) * lens.s * Math.min(1, e * 1.6));
  to.q.copy(lens.q).multiply(q.setFromAxisAngle(Z, -a));
  to.s = lens.s * mix(1, HAND.size, e);
  return to;
}

/** Place `j` in the row over the table: a shallow arch, square to the eye. */
function place(c: FlightCtx, j: number, to: Frame): Frame {
  const k = j - 2;
  to.p.copy(row).addScaledVector(right, k * ROW.step * fit).addScaledVector(up, -0.05 * k * k);
  to.q.copy(c.lens.q);
  to.s = ROW.size * fit;
  return to;
}

/** From one place to another: those going right pass before those going left, leaning into it. */
function swap(c: FlightCtx, i: number, a: number, b: number, t: number): void {
  const e = easeInOut(t, 2.2);
  const way = Math.sign(b - a);
  const by = bump(t) * Math.min(1, Math.abs(b - a) / 2 + 0.25);
  mixFrames(place(c, a, f), place(c, b, g), e, f);
  f.p.addScaledVector(out, 0.95 * way * by).addScaledVector(up, -0.3 * way * by);
  c.d.sit(i, f);
  c.d.tumble(i, 0, way ? way * 0.7 * bump(t) : 2 * Math.PI * e, -way * 0.16 * bump(t));
}

export const stealth: Flight = {
  seconds: END,
  launch: 0.02,
  across: 2.6,

  cut: () => ({ kind: 'whole', count: FAKES + 1 }),

  stage(c, tl) {
    const { fx, vfx, lens, to } = c;
    axes(c);
    const cast = castOf(c);
    const say = (at: number, key: string, volume: number, rate = 1, pan = 0, duration?: number): void => {
      tl.call(() => fx.sfx(key, { volume, rate, pan, pitchJitter: 0.04, duration }), [], at);
    };
    // the room steps back for the trick
    dusk(c, tl, 0.6, UP, SWAP[2], 0.16);
    say(UP - 0.03, 'vfx_stealth', 0.6, 1.05);
    say(DEAL, 'foley/deal', 0.5, 1.1);
    say(SWAP[1] - 0.05, 'foley/deal', 0.5, 1.35);

    const grey = (hex: string): string => mixHex(hex, c.primary, 0.1);
    const [hi, mid] = [grey('#B9B3A9'), grey('#837E77')];
    const bombs: Bomb[] = [
      { p: lens.p.clone().addScaledVector(out, -0.15 * lens.s), q: lens.q, size: new THREE.Vector3(3.3, 3.5, 0.95).multiplyScalar(lens.s), at: UP - 0.055, life: 0.36, parts: 0.1 },
      ...cast.filter((fake) => fake.end === 'smoke').map((fake) => ({
        p: fake.seat, q: lens.q, size: new THREE.Vector3(2.7, 3, 2.2), at: fake.at + 0.02, life: 0.34,
      })),
      // the smoke over the slot was hiding it
      { p: to.p.clone().addScaledVector(out, 0.6), q: lens.q, size: new THREE.Vector3(3.2, 2.9, 1.5), at: SHOWN - 0.09, life: 0.64, parts: 0.15 },
    ];

    // what the wind of it throws out: lobes that break its outline, thin jets, all there is of it on a phone
    const burst = (b: Bomb, k: number): void => {
      for (let n = 0; n < (DEVICE.handheld ? 18 : 9); n++) {
        const a = ((n + 0.7 * hash(n, 5)) / 9) * Math.PI * 2;
        const dir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0).applyQuaternion(b.q);
        const at = b.p.clone().addScaledVector(dir, 0.42 * k).setY(Math.max(0.12, b.p.y + dir.y * 0.42 * k));
        fx.burst({
          count: 1, at, velocity: { dir, cone: 0.3, speed: [1.5 * k, 2.8 * k] }, life: [0.26, 0.42], size: [0.4 * k, 0.6 * k], endScale: 1.6,
          color: dir.y > -0.2 ? hi : mid, drag: 5, gravity: -0.12, shape: 'smoke', spin: [-2, 2], blend: 'alpha', intensity: [0.6, 0.85],
        });
      }
      fx.burst({
        count: 7, at: b.p, velocity: { cone: Math.PI, speed: [4 * k, 7 * k] }, life: [0.2, 0.34], size: [0.1 * k, 0.17 * k], endScale: 2.6,
        color: [hi, mid], drag: 7, shape: 'smoke', stretch: 0.07, blend: 'alpha', intensity: [0.5, 0.7],
      });
    };
    bombs.forEach((b, i) => {
      tl.call(() => burst(b, i === 0 ? lens.s : 1), [], b.at + 0.02);
      if (i) say(b.at + 0.01, 'vfx_stealth', i === bombs.length - 1 ? 0.4 : 0.2, 1.3 + 0.07 * i, b.p.x / 9, i === bombs.length - 1 ? undefined : 0.2);
    });
    for (const fake of cast) {
      if (fake.end !== 'embers') continue;
      tl.call(() => fx.burst({
        count: 30, at: fake.seat, spread: [0.4, 0.6, 0.05], velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.5, 1.9] },
        life: [0.35, 0.7], size: [0.018, 0.04], color: ['#FFB066', '#FF7A2E'], gravity: -0.6, drag: 1.5, shape: 'ember', intensity: 1.4,
      }), [], fake.at + 0.06);
    }

    if (DEVICE.handheld) return;
    if (!smokeBombs().parent) vfx.root.add(smokeBombs());
    smoke!.lit.value.set(hi);
    smoke!.shade.value.set(grey('#2B2927'));
    holder = c;
    const clock = { t: 0 };
    const roll = (): void => {
      if (holder === c) smoke!.blow(bombs, clock.t);
    };
    tl.to(clock, { t: END, duration: END, ease: 'none', onUpdate: roll }, 0);
    // it parts while the card is already being looked at
    tl.call(() => fx.tween(clock, { t: END + 0.5, duration: 0.5, ease: 'none', onUpdate: roll }), [], END);
    fx.onDispose(() => {
      if (holder !== c) return;
      holder = null;
      smoke!.hide();
    });
  },

  // (low over the table they would burn its paint)
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.1)) * mix(1, 0.3, easeInOut(ramp(t, DEAL, SWAP[0]))) * (1 - easeInOut(ramp(t, SWAP[2], SEATS))),

  pose(c, t) {
    const { d, lens, to } = c;
    axes(c);
    const cast = castOf(c);

    for (let k = 0; k < FAKES; k++) {
      const fake = cast[k]!;
      d.show(k, 0);
      d.wear(k, 0, 0);
      if (t >= END) {
        d.sit(k, to);
        continue;
      }
      if (t < FAN[0]) {
        // one card, all of them
        d.sit(k, leap(c, t, UP, f));
        if (k) d.size[k] = 0;
        continue;
      }
      const from = FIRST[k]!;
      const then = THEN[from]!;
      const dealt = DEAL + 0.009 * (FAKES - 1 - k);
      if (t < dealt) d.sit(k, hand(c, k, backOut(ramp(t, FAN[0], FAN[1]), 1.1) * (0.97 + 0.06 * ramp(t, FAN[1], DEAL)), f));
      else if (t < SWAP[0]) {
        const e = easeInOut(ramp(t, dealt, dealt + 0.084), 1.8);
        mixFrames(hand(c, k, 1.03, f), place(c, k, g), e, f);
        f.p.addScaledVector(out, -0.5 * bump(e));
        d.sit(k, f);
        d.tumble(k, -0.5 * bump(e), 0, 0);
      } else if (t < SWAP[1]) swap(c, k, k, from, ramp(t, SWAP[0], SWAP[1]));
      else if (t < SWAP[2]) swap(c, k, from, then, ramp(t, SWAP[1], SWAP[2]));
      else {
        // each over a seat, leaning back to be looked at
        g.p.copy(fake.seat);
        g.q.slerpQuaternions(lens.q, to.q, 0.12);
        g.s = SEAT.size;
        d.sit(k, mixFrames(place(c, then, f), g, backOut(ramp(t, SWAP[2], SEATS), 0.9), f));
      }

      // …and gone
      const w = t - fake.at;
      if (w <= 0) continue;
      if (fake.end === 'smoke') {
        d.tumble(k, 0, (Math.PI / 2) * easeIn(ramp(w, 0, 0.055), 1.6), 0);
        if (w > 0.055) d.size[k] = 0;
      } else if (fake.end === 'embers') {
        d.tumble(k, 0, Math.PI * easeInOut(ramp(w, 0, 0.12)), 0);
        d.show(k, 0, 0, 0, ramp(w, 0.03, 0.2));
      } else {
        // nothing on it, nobody holds it: it drops, and there is less of it (not flat, or it would mirror a lamp whole)
        d.wear(k, 0, ramp(w, 0.01, 0.05));
        const fall = ramp(w, 0.05, 0.2);
        d.tumble(k, -Math.PI * easeInOut(ramp(w, 0, 0.09)) - 0.42 * easeInOut(fall), 0, 0);
        d.move(k, 0, -(fake.seat.y - 0.16) * easeIn(fall), 0);
        d.grow(k, 1 - easeIn(ramp(w, 0.16, 0.25), 1.6));
      }
    }

    // the card, where it has been all the time
    d.sit(FAKES, to);
    if (t < SHOWN) d.size[FAKES] = 0;
    d.show(FAKES, 0);
  },
};
