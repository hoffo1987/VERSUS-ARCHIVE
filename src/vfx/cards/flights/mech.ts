import * as THREE from 'three/webgpu';
import { mixHex } from '../../choreo';
import type { Line, Piece } from '../cuts';
import { newFrame, type Frame } from '../Double';
import { bump, clamp01, decay, easeIn, easeInOut, easeOut, mix, ramp } from '../motion';
import { dusk, leap, type Flight, type FlightCtx } from './kit';

/**
 * ASSEMBLY LINE — before the lens the card turns to three quarters and opens like an engineer's exploded view: the
 * rods of the case behind, the plates of the print before them, the face in front of them all, each stopped dead on
 * its own plane, on the lines of light it slides along. So it travels, open, one axis at a time, layer behind layer:
 * down over the table, along the row, dead still over its seat, a tower of parts threaded on the same four lines. Then
 * the press comes down at an even speed, and every layer that meets the seat goes home with a click; the face comes
 * last, stops a hair over its hole, and is pressed flush.
 */

/** Where the saw goes: the sides of the case, the bars beside the face; the foot, the strip, the plates, the name, the head. */
const SIDE = 0.41;
const BAR = 0.27;
const LEVELS = [-0.735, -0.61, -0.23, 0.31, 0.446, 0.72] as const;
const [FOOT, STRIP, BELLY, BROW, NAME, HEAD] = LEVELS;

/** A part: the pieces between these bounds, that move as one, and its plane (0 the face, then further back). */
type Part = readonly [x0: number, x1: number, y0: number, y1: number, plane: number];
const FAR = 5;
const CASE = 4.8;
const CORNER = 5.2;
const PARTS: readonly Part[] = [
  [-FAR, -SIDE, HEAD, FAR, CORNER], [SIDE, FAR, HEAD, FAR, CORNER], [SIDE, FAR, -FAR, FOOT, CORNER], [-FAR, -SIDE, -FAR, FOOT, CORNER],
  [-SIDE, SIDE, HEAD, FAR, CASE], [SIDE, FAR, BROW, HEAD, CASE], [SIDE, FAR, BELLY, BROW, CASE], [SIDE, FAR, FOOT, BELLY, CASE],
  [-SIDE, SIDE, -FAR, FOOT, CASE], [-FAR, -SIDE, FOOT, BELLY, CASE], [-FAR, -SIDE, BELLY, BROW, CASE], [-FAR, -SIDE, BROW, HEAD, CASE],
  [-SIDE, SIDE, NAME, HEAD, 3.6], [-SIDE, SIDE, FOOT, STRIP, 3.6],
  [BAR, SIDE, BELLY, BROW, 2.4], [BAR, SIDE, STRIP, BELLY, 2.4], [-SIDE, -BAR, STRIP, BELLY, 2.4], [-SIDE, -BAR, BELLY, BROW, 2.4],
  [-SIDE, SIDE, BROW, NAME, 2.4],
  [-BAR, BAR, STRIP, BELLY, 1.2],
  [-BAR, BAR, BELLY, BROW, 0],
];
const PLATE = PARTS.length - 1;
/** The corners of the face: the lines of light run through them, and through the same point of every plane behind. */
const RODS = [[-BAR, BELLY], [BAR, BELLY], [BAR, BROW], [-BAR, BROW]] as const;

const UP = 0.13;
/** It turns; it opens, the front first; it stands there to be read, still coming round a little. */
const TURN = [0.12, 0.25] as const;
const OPEN = 0.165;
const APART = 0.13;
/** It goes down over the table, stands at the corner, runs along the row; every plane a little after the one behind it. */
const LEAVE = 0.435;
const DIVE = 0.14;
const PAUSE = 0.012;
const RUN = 0.14;
const TRAIN = 0.012;
/** The face, the last of the train, stops over the seat: the tower stands. */
const STANDS = LEAVE + TRAIN * CORNER + DIVE + PAUSE + RUN;
/** The press: the case is home, a beat to each layer after it, the face; the seams cool. */
const FIRST = 0.95;
const BEAT = 0.065;
const LAND = 1.21;
const END = 1.34;

/** Three quarters: how far it is turned (at first, at last), how far one looks down on it, its size (of what stands at the lens). */
const YAW = [0.9, 0.66] as const;
const PITCH = 0.2;
const SIZE = 0.82;
/** Between one plane and the next, and how much the parts of a plane draw apart (slab units). */
const STEP = 0.4;
const SPREAD = 0.12;
const MIDDLE = 2.6;
/** The tower: how high the case waits, how far apart the layers are, how much larger they are for every unit they are up. */
const LOW = 0.3;
const GAP = 0.52;
const CONE = 0.34;

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion();
const v = new THREE.Vector3();
const w = new THREE.Vector3();
const jig = newFrame();
const rig = newFrame();

const plans = new WeakMap<readonly Piece[], Uint8Array>();
/** Which part each piece belongs to, worked out once a cut. */
function partsOf(pieces: readonly Piece[]): Uint8Array {
  let plan = plans.get(pieces);
  if (!plan) {
    plan = Uint8Array.from(pieces, (p) => PARTS.findIndex(([x0, x1, y0, y1]) => p.x > x0 && p.x < x1 && p.y > y0 && p.y < y1));
    plans.set(pieces, plan);
  }
  return plan;
}

/** A motor: as long to gather speed as to lose it, an even run between, then dead still. */
function motor(x: number, a = 0.3): number {
  const t = clamp01(x);
  const top = 1 / (1 - a);
  if (t < a) return (top * t * t) / (2 * a);
  return t > 1 - a ? 1 - (top * (1 - t) ** 2) / (2 * a) : top * (t - a / 2);
}

/** A servo: it runs, passes its mark by a hair, and is on it. */
const servo = (x: number, over = 0.05): number => motor(x / 0.78) + over * bump(ramp(x, 0.74, 1));

/** The card as it stands before the lens at `t`: up, then turned to three quarters. */
function stand(c: FlightCtx, t: number, out: Frame): Frame {
  leap(c, t, UP, out);
  const e = servo(ramp(t, TURN[0], TURN[1]));
  if (e <= 0) return out;
  const yaw = mix(YAW[0], YAW[1], ramp(t, TURN[1], LEAVE + DIVE)) * c.side;
  out.q.multiply(q.setFromAxisAngle(X, PITCH * e)).multiply(q.setFromAxisAngle(Y, yaw * e));
  out.s *= mix(1, SIZE, e);
  return out;
}

/** How far out of the card a plane stands when it is open, in slab units; how high over the seat it waits. */
const reach = (plane: number): number => (MIDDLE - plane) * STEP;
const wait = (plane: number): number => LOW + ((CASE - plane) * GAP) / 1.2;

/** The press gathers speed until the case is home, then keeps it. */
const SOFT = (2 * LOW * BEAT) / GAP;
const pressed = (t: number): number => (t < FIRST ? LOW * easeIn(ramp(t, FIRST - SOFT, FIRST)) : LOW + ((t - FIRST) / BEAT) * GAP);
/** How high the face is: it goes with the press, stops a hair over its hole, is pushed in. */
const face = (t: number): number =>
  wait(0) * (1 - 0.965 * motor(ramp(t, FIRST - SOFT + 0.02, LAND - 0.045), 0.25) - 0.035 * easeIn(ramp(t, LAND - 0.035, LAND)));
/** When a plane is home. */
const homeAt = (plane: number): number => {
  const h = wait(plane);
  return h < LOW ? FIRST - SOFT * (1 - Math.sqrt(h / LOW)) : FIRST + ((h - LOW) / GAP) * BEAT;
};

export const mech: Flight = {
  seconds: END,
  launch: 0.02,
  across: 1.8,
  land: LAND,

  cut: () => ({
    kind: 'chop',
    lines: [
      ...[-SIDE, -BAR, BAR, SIDE].map((x): Line => [1, 0, x]),
      ...LEVELS.map((y): Line => [0, 1, y]),
    ],
  }),

  stage(c, tl) {
    const { fx, to } = c;
    const line = mixHex(c.primary, '#FFE9C8', 0.6);
    const say = (time: number, key: string, volume: number, rate = 1, pan = 0): void => {
      tl.call(() => fx.sfx(key, { volume, rate, pan, pitchJitter: 0.02 }), [], time);
    };
    // the room steps back while the drawing is read
    dusk(c, tl, 0.45, TURN[0], LEAVE + 0.04, 0.16);
    say(TURN[0], 'foley/servo', 0.5, 1.15);
    // the machine under it all: its bolt goes home with the face
    say(LAND - 0.49, 'vfx_mech', 0.5, 1, c.pan * 0.5);

    // the lines the planes slide on: they turn with the card
    tl.call(() => {
      const rack = fx.add(new THREE.Object3D());
      const clock = { t: tl.time() };
      const follow = (): void => {
        stand(c, clock.t, jig);
        rack.position.copy(jig.p);
        rack.quaternion.copy(jig.q);
        rack.scale.setScalar(jig.s);
      };
      follow();
      const last = LEAVE + 0.09 - OPEN;
      tl.to(clock, { t: clock.t + last, duration: last, ease: 'none', onUpdate: follow }, clock.t);
      const k = 1 + SPREAD;
      for (const [x, y] of RODS) {
        const rod = fx.beam([x * k, y * k, reach(CORNER) - 0.1], [x * k, y * k, reach(0) + 0.05], {
          color: line, width: 0.008, duration: last, intensity: 2.2, attack: 0.12,
        });
        rack.add(rod.object);
      }
    }, [], OPEN);

    // and in the tower, lit as it stands: from the seat to the corners of the face, shorter as it comes down
    tl.call(() => {
      const clock = { t: tl.time() };
      const last = LAND - clock.t;
      const rods = RODS.map(([x, y]) => fx.beam([to.p.x + x, to.p.y, to.p.z - y], [to.p.x + x, to.p.y + 1, to.p.z - y], {
        color: line, width: 0.017, duration: last + 0.1, intensity: 1.8, attack: 0.05,
      }).object);
      const follow = (): void => {
        const high = Math.max(0.001, face(clock.t));
        rods.forEach((rod, k) => {
          const [x, y] = RODS[k]!;
          v.set(x * CONE * high, high, -y * CONE * high);
          rod.scale.y = v.length();
          rod.quaternion.setFromUnitVectors(Y, v.normalize());
        });
      };
      follow();
      tl.to(clock, { t: LAND, duration: last, ease: 'none', onUpdate: follow }, clock.t);
    }, [], STANDS - 0.03);

    // each layer as it goes home: a click, and sparks round its seam
    const clicks = [...new Set(PARTS.map((p) => p[4]))].filter((plane) => plane !== CORNER);
    clicks.forEach((plane, k) => {
      const last = plane === 0;
      say(homeAt(plane) - 0.01, last ? 'foley/latch-3' : k % 2 ? 'foley/latch-2' : 'foley/latch', last ? 0.55 : 0.3, last ? 0.8 : 1.05 + k * 0.05, c.pan);
    });
    PARTS.forEach(([x0, x1, y0, y1, plane], n) => {
      const last = n === PLATE;
      const x = (Math.max(x0, -0.47) + Math.min(x1, 0.47)) / 2;
      const y = (Math.max(y0, -0.77) + Math.min(y1, 0.77)) / 2;
      tl.call(() => fx.burst({
        count: last ? 28 : 9, at: [to.p.x + x, 0.16, to.p.z - y], spread: [last ? 0.27 : 0.08, 0.02, last ? 0.27 : 0.08],
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: last ? [2, 5.5] : [1.4, 3.6] },
        life: [0.14, 0.36], size: [0.013, 0.028], color: ['#FFF1D6', '#FFB066'], gravity: 8, shape: 'spark', stretch: 4, intensity: 2.4,
      }), [], homeAt(plane) + (plane === CASE ? (n - 4) * 0.007 : 0));
    });
  },

  // (low over the table they would burn its paint)
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.14)) * (1 - easeInOut(ramp(t, LEAVE, LEAVE + DIVE))),

  pose(c, t) {
    const { d, to, lens } = c;
    const plan = partsOf(d.pieces);
    stand(c, t, jig);
    const cool = 1 - easeInOut(ramp(t, LAND + 0.02, END));
    const sawn = ramp(t, OPEN - 0.02, OPEN + 0.03) * (1 - easeOut(ramp(t, OPEN + 0.03, OPEN + 0.12)));
    const down = pressed(t);
    for (let i = 0; i < d.count; i++) {
      const o = d.pieces[i]!;
      const [x0, x1, y0, y1, plane] = PARTS[plan[i]!]!;
      const home = homeAt(plane);
      if (t >= home) {
        // in its place; when the last one locks, the heat runs out along the seams
        d.sit(i, to);
        const far = LAND + Math.hypot(o.x, o.y) * 0.045;
        d.show(i, 0.25 * cool, Math.max(0.6 * decay(t - home, 20) * cool, t < END ? 0.3 * bump(ramp(t, far, far + 0.08)) : 0));
        continue;
      }
      // on its plane, a little away from its neighbours
      const apart = servo(ramp(t, OPEN + 0.012 * plane, OPEN + 0.012 * plane + APART));
      const cx = (Math.max(x0, -0.5) + Math.min(x1, 0.5)) / 2;
      const cy = (Math.max(y0, -0.8) + Math.min(y1, 0.8)) / 2;
      const leave = LEAVE + TRAIN * (CORNER - plane);
      if (t < leave + DIVE) {
        d.sit(i, jig);
        d.slide(i, jig, cx * SPREAD * apart, cy * SPREAD * apart, reach(plane) * apart);
      }
      if (t <= leave) {
        d.show(i, 0.8 * ramp(t, OPEN - 0.02, OPEN + 0.04), 0.5 * sawn);
        continue;
      }
      // down over the table, along the row, into the seat
      const high = plane === 0 ? face(t) : wait(plane) - down;
      const run = leave + DIVE + PAUSE;
      rig.p.set(mix(lens.p.x, to.p.x, servo(ramp(t, run, run + RUN), 0.012)), to.p.y + high, to.p.z);
      rig.q.copy(to.q);
      rig.s = to.s + CONE * high;
      const dive = motor(ramp(t, leave, leave + DIVE));
      if (dive < 1) {
        v.fromArray(d.at, i * 3);
        d.sit(i, rig);
        v.lerp(w.fromArray(d.at, i * 3), dive);
        d.put(i, v.x, v.y, v.z);
        d.aim(i, q.slerpQuaternions(jig.q, to.q, dive));
        d.size[i] = mix(jig.s, rig.s, dive);
      } else d.sit(i, rig);
      // (its glass goes quiet as it lies down: under the lamp it would veil the print)
      d.show(i, mix(0.8, 0.12, dive), 0);
    }
  },
};
