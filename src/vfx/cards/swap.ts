import * as THREE from 'three/webgpu';
import { CANONICAL_FACE, portraitFrame } from '../../data/portraitFrames';
import { formFactor, type FormFactor } from '../../engine/formFactor';
import { physics } from '../../engine/Physics';
import type { Slab } from '../../engine/SlabFactory';
import { SLAB, slotCenter, tablePan, type PlayerId } from '../../engine/layout';
import { WINDOW } from '../../engine/slabParts';
import { killSlabTweens, liftOffFx } from '../../game/tableFx';
import type { VFXManager } from '../VFXManager';
import { copyFrame, frameOf, newFrame, type Double, type Frame } from './Double';
import { canFly, lampsOn, landCard } from './fly';
import { hush } from './hush';
import { backOut, clamp01, decay, easeIn, easeInOut, easeOut, hash, mix, ramp } from './motion';

/**
 * The final swap: two cards of a player change places. They hop out of their seats and come apart, row after row, in
 * two streams of blocks; close to the lens the streams weave themselves into ribbons wound round each other, each with
 * its own picture all along it. Both faces stand upright, each where its ribbon passes in front of the other. Then
 * every ribbon pours into the other card's seat and closes block by block, the last ones with a click.
 */

/** How a card is cut: the ribbon bends at every row. */
const COLS = 6;
const ROWS = 22;

/* ── beats, s ───────────────────────────────────────────────────────────── */
/** The first row leaves, the last one follows; each climbs, stays, pours. */
const LEAVE = 0.06;
const STAGGER = 0.17;
const CLIMB = 0.32;
const HOLD = 0.34;
const POUR = 0.3;
/** The columns of a row are not quite together: laid like bricks while they run. */
const RAGGED = 0.012;
/** The second card is a breath behind: one hears two clicks. */
const BREATH = 0.06;
/** The seams close, then the real slab is back. */
const FUSE = 0.05;
const HOME = LEAVE + STAGGER + CLIMB + HOLD + POUR;
const SECONDS = HOME + BREATH + FUSE;
/** The helix is all there. */
const MIDDLE = LEAVE + STAGGER / 2 + CLIMB + HOLD / 2;

/* ── the helix ──────────────────────────────────────────────────────────── */
interface Shape {
  /** From the axis to the ribbons. */
  radius: number;
  /** A quarter of a turn along the axis: the unit of the lengths below. The ribbons cross one of them either side of the middle. */
  quarter: number;
  /** How wide a ribbon is (a card is 1). */
  width: number;
  /** How far up from the table to the lens. */
  near: number;
  /** Where the middle is in the picture, in halves of it: towards the player's side, and up. */
  side: number;
  up: number;
}
const WIDE: Shape = { radius: 1.15, quarter: 1.32, width: 1.6, near: 0.48, side: 0.12, up: 0.08 };
/** A phone held upright: the axis climbs the screen over the drawer, and a longer turn keeps the faces upright. */
const TALL: Shape = { radius: 1, quarter: 2.1, width: 1.9, near: 0.5, side: 0, up: 0.2 };
/** One held sideways: smaller, between the header and the drawer. */
const LOW: Shape = { ...WIDE, near: 0.38, up: 0.2 };
const SHAPES: Record<FormFactor, Shape> = { desktop: WIDE, 'phone-portrait': TALL, 'phone-landscape': LOW };
/** Quarters from the middle: the axis is straight this far; a ribbon reaches this far, and further past its own face. */
const STRAIGHT = 2.27;
const REACH = 1.82;
const PAST_FACE = 0.38;
/** It is woven this far; from there on it frays into loose blocks. */
const WOVEN = 1.9;
const FRAYED = 2.95;
/** How the axis leans in the picture (rad) and bows to the lens; how fast it all turns (rad/s) and moves on. */
const LEAN = 0.21;
const BOW = 0.35;
const SPIN = 2.8;
const DRIFT = 0.8;
/** The ribbons face the lens, and this much away from their axis. */
const ROLL = 0.45;
/** Loose blocks: how far they stray, how much they turn over (rad). */
const STRAY = 0.34;
const TUMBLE = 2.4;

/* ── light ──────────────────────────────────────────────────────────────── */
/** The table behind goes dark and soft: this much of the room's light, this much more open a lens. */
const DUSK = 0.5;
const APERTURE = 2.2;
const LAMPS = 0.8;
/** A gleam runs through the joints of both ribbons, from this many quarters before the middle to as many after. */
const GLEAM = { from: 0.46, to: 0.76, reach: 2.4, width: 0.3 };
/** It glints where they cross. */
const crossing = (k: -1 | 1): number => mix(GLEAM.from, GLEAM.to, 0.5 + k / (2 * GLEAM.reach));

const FLAT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const WARM = new THREE.Color('#FFE6C4');

interface End {
  slab: Slab;
  slot: number;
}

export interface SwapOptions {
  /** The light they land with. */
  mark: string;
  /** Contact: the last block is home in `slot`. */
  onLand?: (slot: number) => void;
}

/** The arch from the first seat to the second: up, straight on before the lens, down. Laid in the picture the camera has. */
interface Road {
  shape: Shape;
  /** Three cubics end to end, and how far along them equal lengths are. */
  p: readonly THREE.Vector3[];
  lut: Float32Array;
  length: number;
  /** The middle of the straight part, and how far along the road it is. */
  top: THREE.Vector3;
  middle: number;
  /** The axis, then what the ribbons turn through: across it in the picture, and to the lens. */
  along: THREE.Vector3;
  across: THREE.Vector3;
  deep: THREE.Vector3;
  /** The camera. */
  eye: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  out: THREE.Vector3;
  facing: THREE.Quaternion;
}

/** One of the two on its way. */
interface Card {
  d: Double;
  slab: Slab;
  slot: number;
  from: Frame;
  to: Frame;
  /** Which ribbon it is: 1 goes from the first seat to the second head first, −1 the other way foot first. */
  side: 1 | -1;
  late: number;
  /** Where the edges between its rows stand along the axis, from the middle. */
  stations: Float32Array;
  /** The print's own light, at rest. */
  glowing: number;
  landed: boolean;
}

const SAMPLES = 96;
const held = newFrame();
const v0 = new THREE.Vector3();
const v1 = new THREE.Vector3();
const ahead = new THREE.Vector3();
const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const heldX = new THREE.Vector3();
const heldY = new THREE.Vector3();
const toX = new THREE.Vector3();
const toY = new THREE.Vector3();
const centre = new THREE.Vector3();
const M = new THREE.Matrix4();
const face = new THREE.Quaternion();
const woven = new THREE.Quaternion();

function cubic(p0: THREE.Vector3, p1: THREE.Vector3, p2: THREE.Vector3, p3: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  return out.set(0, 0, 0)
    .addScaledVector(p0, u * u * u)
    .addScaledVector(p1, 3 * u * u * t)
    .addScaledVector(p2, 3 * u * t * t)
    .addScaledVector(p3, t * t * t);
}

function onRoad(p: Road['p'], t: number, out: THREE.Vector3): THREE.Vector3 {
  const k = Math.min(2, Math.floor(t * 3));
  return cubic(p[k * 3]!, p[k * 3 + 1]!, p[k * 3 + 2]!, p[k * 3 + 3]!, t * 3 - k, out);
}

function pave(cam: THREE.PerspectiveCamera, a: THREE.Vector3, b: THREE.Vector3): Road {
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const out = new THREE.Vector3();
  cam.matrixWorld.extractBasis(right, up, out);
  const eye = new THREE.Vector3().setFromMatrixPosition(cam.matrixWorld);
  const facing = new THREE.Quaternion().setFromRotationMatrix(M.makeBasis(right, up, out));
  const shape = SHAPES[formFactor()];
  const tall = shape === TALL;

  const along = (tall ? up : right).clone();
  if (v0.subVectors(b, a).dot(along) < 0) along.negate();
  const lean = LEAN * (along.dot(right) < 0 ? -1 : 1);
  along.applyAxisAngle(out, lean);
  const across = (tall ? right : up).clone().applyAxisAngle(out, lean);

  const seat = v0.addVectors(a, b).multiplyScalar(0.5).sub(eye);
  const depth = -seat.dot(out) * (1 - shape.near);
  const half = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2) * depth;
  const top = eye.clone().addScaledVector(out, -depth)
    .addScaledVector(right, Math.sign(seat.dot(right)) * shape.side * half * cam.aspect)
    .addScaledVector(up, shape.up * half);

  // the straight part, bowed; the two legs leave it along its own tangents and stand up from the seats
  const l = STRAIGHT * shape.quarter;
  const h0 = top.clone().addScaledVector(along, -l).addScaledVector(out, -BOW);
  const h1 = top.clone().addScaledVector(along, l).addScaledVector(out, -BOW);
  const rise = along.clone().multiplyScalar(l).addScaledVector(out, BOW * 2).normalize();
  const fall = along.clone().multiplyScalar(l).addScaledVector(out, -BOW * 2).normalize();
  const from = a.clone().addScaledVector(out, 0.5);
  const to = b.clone().addScaledVector(out, 0.5);
  const in0 = h0.clone().addScaledVector(rise, -2);
  const in1 = h1.clone().addScaledVector(fall, 2);
  const p = [
    from, from.clone().lerp(in0, 0.3).add(out), in0,
    h0, h0.clone().addScaledVector(rise, l * 0.667), h1.clone().addScaledVector(fall, -l * 0.667),
    h1, in1, to.clone().lerp(in1, 0.3).add(out), to,
  ];

  const fine = SAMPLES * 4;
  const run = new Float32Array(fine + 1);
  onRoad(p, 0, v0);
  for (let i = 1; i <= fine; i++) {
    onRoad(p, i / fine, v1);
    run[i] = run[i - 1]! + v1.distanceTo(v0);
    v0.copy(v1);
  }
  const length = run[fine]!;
  const lut = new Float32Array(SAMPLES + 1);
  let k = 0;
  for (let i = 1; i < SAMPLES; i++) {
    const want = (i / SAMPLES) * length;
    while (run[k + 1]! < want) k++;
    lut[i] = (k + (want - run[k]!) / (run[k + 1]! - run[k]!)) / fine;
  }
  lut[SAMPLES] = 1;
  return { shape, p, lut, length, top, middle: run[fine / 2]!, along, across, deep: out.clone(), eye, right, up, out, facing };
}

/** The angle of the helix at `D` from the middle; the legs go on with the one they start from. */
const turnAt = (s: Shape, D: number, phase: number): number =>
  Math.max(-STRAIGHT, Math.min(STRAIGHT, D / s.quarter)) * (Math.PI / 2) + phase;

/** 1 on the straight part, 0 at the seats: the ribbons draw together on the way down. */
const openAt = (r: Road, D: number): number =>
  1 - easeInOut(ramp(Math.abs(D), STRAIGHT * r.shape.quarter, D < 0 ? r.middle : r.length - r.middle));

/**
 * A point of a ribbon, `D` from the middle along the axis. Whichever is in front climbs across the picture: turning the
 * other way the faces would hang upside down.
 */
function onRibbon(r: Road, D: number, side: number, phase: number, out: THREE.Vector3): THREE.Vector3 {
  const f = clamp01((D + r.middle) / r.length) * SAMPLES;
  const i = Math.min(SAMPLES - 1, Math.floor(f));
  onRoad(r.p, mix(r.lut[i]!, r.lut[i + 1]!, f - i), out);
  const turn = turnAt(r.shape, D, phase);
  const wide = side * r.shape.radius * openAt(r, D);
  return out.addScaledVector(r.across, Math.cos(turn) * wide).addScaledVector(r.deep, -Math.sin(turn) * wide);
}

/**
 * Where each edge between two rows stands along the axis. The face is where its ribbon passes in front, in its own
 * proportions; what is above and below is drawn out to the two ends.
 */
function layRows(slab: Slab, side: 1 | -1, shape: Shape): Float32Array {
  const [, fy] = portraitFrame(slab.spec.id)?.face ?? CANONICAL_FACE;
  const inWindow = ((1 - fy - slab.portraitOffset.value.y) / slab.portraitRepeat.value.y - 0.5) * 1.08;
  const eyes = (inWindow * WINDOW.h + WINDOW.y) / SLAB.H + 0.5;
  const at = -side * shape.quarter;
  /** Length of the ribbon for a whole card, where it keeps the card's proportions. */
  const near = SLAB.H * shape.width * 1.1;
  const kept = (row: number): number => {
    const way = Math.abs(row - eyes);
    let sum = 0;
    for (let k = 0; k < 24; k++) sum += 1 - easeInOut(ramp((way * (k + 0.5)) / 24, 0.1, 0.3));
    return (way * sum) / 24;
  };
  const drawn = (end: number, length: number): number =>
    Math.max(near * 0.8, (length - near * kept(end)) / Math.max(0.03, Math.abs(end - eyes) - kept(end)));
  const head = drawn(1, (REACH + (side > 0 ? 0 : PAST_FACE)) * shape.quarter - at);
  const foot = drawn(0, (REACH + (side > 0 ? PAST_FACE : 0)) * shape.quarter + at);
  const out = new Float32Array(ROWS + 1);
  for (let j = 0; j <= ROWS; j++) {
    const row = j / ROWS;
    const k = kept(row);
    const far = Math.abs(row - eyes) - k;
    out[j] = row > eyes ? at + far * head + k * near : at - far * foot - k * near;
  }
  return out;
}

/** When what is at `row` of the height of a card (0 its foot) leaves it, in column `i`: the end that goes first first. */
const leaves = (side: number, row: number, i: number): number =>
  LEAVE + (side > 0 ? 1 - row : row) * STAGGER + hash(i, side) * RAGGED;

/**
 * A card on its way is a net of cords, one a column, knotted at the edges of the rows; a block goes from one knot to
 * the next, so a ribbon never opens however it is drawn out. Of every knot: its place, the way across the ribbon, the
 * size of the blocks there, whether it is still on the card (0), under way (1) or home (2), how far along the axis.
 */
const KNOT = 9;
const net = new Float32Array(COLS * (ROWS + 1) * KNOT);
const tie = (n: number, at: THREE.Vector3, across: THREE.Vector3, size: number): void => {
  at.toArray(net, n);
  across.toArray(net, n + 3);
  net[n + 6] = size;
};

function knots(road: Road, c: Card, t: number): void {
  const { shape } = road;
  const { side, from, to } = c;
  // out of the seat, and up to the lens
  const up = backOut(ramp(t, 0, 0.17), 1.4);
  copyFrame(from, held);
  held.p.addScaledVector(road.out, 0.75 * up);
  held.q.slerp(road.facing, 0.75 * up);
  held.s = mix(from.s, 1.12, up);
  heldX.set(1, 0, 0).applyQuaternion(held.q);
  heldY.set(0, 1, 0).applyQuaternion(held.q);
  toX.set(1, 0, 0).applyQuaternion(to.q);
  toY.set(0, 1, 0).applyQuaternion(to.q);

  const phase = SPIN * (t - MIDDLE);
  const start = side > 0 ? -road.middle : road.length - road.middle;
  const end = side > 0 ? road.length - road.middle : -road.middle;
  for (let j = 0; j <= ROWS; j++) {
    const row = j / ROWS;
    const y = (row - 0.5) * SLAB.H;
    for (let i = 0; i < COLS; i++) {
      const x = (i + 0.5) / COLS - 0.5;
      const n = (j * COLS + i) * KNOT;
      const go = leaves(side, row, i);
      const u = ramp(t, go, go + CLIMB);
      const w = ramp(t, go + CLIMB + HOLD, go + CLIMB + HOLD + POUR);
      net[n + 7] = u <= 0 ? 0 : w >= 1 ? 2 : 1;
      if (w >= 1) {
        tie(n, v0.copy(to.p).addScaledVector(toX, x).addScaledVector(toY, y), toX, 1);
        continue;
      }
      v1.copy(held.p).addScaledVector(heldX, x * held.s).addScaledVector(heldY, y * held.s);
      if (u <= 0) {
        tie(n, v1, heldX, held.s);
        continue;
      }
      const station = c.stations[j]! + side * DRIFT * (t - MIDDLE);
      const D = mix(mix(start, station, easeOut(u)), end, easeIn(w, 1.7));
      net[n + 8] = D;
      // the way it goes, and across it, square to who looks
      onRibbon(road, D + 0.1, side, phase, ahead).sub(onRibbon(road, D - 0.1, side, phase, v0)).normalize();
      onRibbon(road, D, side, phase, v0);
      const open = openAt(road, D);
      const turn = turnAt(shape, D, phase);
      Y.copy(road.along).lerp(ahead, 0.9).normalize();
      Z.subVectors(road.eye, v0).normalize()
        .addScaledVector(road.across, side * Math.cos(turn) * ROLL * open)
        .addScaledVector(road.deep, -side * Math.sin(turn) * ROLL * open);
      X.crossVectors(Y, Z).normalize()
        .lerp(road.right, easeInOut(ramp(Math.abs(D) - STRAIGHT * shape.quarter, 0, 1.5))).normalize();
      const wide = mix(1, shape.width, open);
      v0.addScaledVector(X, x * wide);
      // out of the card it was, into the seat it goes to
      const off = easeInOut(ramp(u, 0, 0.45));
      v0.lerpVectors(v1, v0, off);
      X.lerpVectors(heldX, X, off).normalize();
      const into = easeIn(ramp(w, 0.55, 1), 1.6);
      if (into > 0) {
        v0.lerp(v1.copy(to.p).addScaledVector(toX, x).addScaledVector(toY, y), into);
        X.lerp(toX, into).normalize();
      }
      tie(n, v0, X, mix(mix(held.s, wide, off), 1, into));
    }
  }
}

function weave(road: Road, c: Card, t: number): void {
  const { d, side, to } = c;
  const { quarter } = road.shape;
  const gleam = mix(-GLEAM.reach, GLEAM.reach, ramp(t + c.late, GLEAM.from, GLEAM.to)) * quarter;
  for (let i = 0; i < d.count; i++) {
    const p = d.pieces[i]!;
    const go = leaves(side, (p.j + 0.5) / ROWS, p.i);
    const home = t - go - CLIMB - HOLD - POUR;
    if (home >= 0) {
      d.sit(i, to);
      d.show(i, 1 - ramp(t, HOME, HOME + FUSE), 0.7 * decay(home, 12));
      continue;
    }
    if (t <= go) {
      d.sit(i, held);
      d.show(i, ramp(t, go - 0.1, go), 0.5 * ramp(t, go - 0.05, go));
      continue;
    }
    const a = (p.j * COLS + p.i) * KNOT;
    const b = a + COLS * KNOT;
    // a knot that has not left yet, or is home, is nowhere along the axis: the other one says
    const D = (net[(net[a + 7] === 1 ? a : b) + 8]! + net[(net[b + 7] === 1 ? b : a) + 8]!) / 2;
    const off = easeInOut(ramp(t, go, go + CLIMB * 0.3));
    const into = easeIn(1 + home / (POUR * 0.3), 1.5);
    const tight = 1 - easeInOut(ramp(Math.abs(D) / quarter, WOVEN, FRAYED));
    const loose = (1 - tight) * off * (1 - into);

    v0.fromArray(net, a);
    v1.fromArray(net, b);
    Y.subVectors(v1, v0);
    const long = Y.length();
    const size = (net[a + 6]! + net[b + 6]!) / 2;
    v0.add(v1).multiplyScalar(0.5);
    // loose, it goes its own way, turning over
    const round = p.seed * Math.PI * 2 + t * (p.seed > 0.5 ? 5 : -5);
    const stray = STRAY * (0.35 + hash(i, 5)) * loose;
    v0.addScaledVector(road.right, Math.cos(round) * stray)
      .addScaledVector(road.up, Math.sin(round) * stray)
      .addScaledVector(road.out, Math.sin(round * 0.7 + i) * stray);
    d.put(i, v0.x, v0.y, v0.z);
    d.aim(i, face.copy(held.q).slerp(road.facing, off).slerp(to.q, into));
    const turn = TUMBLE * loose;
    d.tumble(i, (hash(i, 1) - 0.5) * 2 * turn, (hash(i, 2) - 0.5) * 2 * turn, (hash(i, 3) - 0.5) * turn);
    d.size[i] = size * mix(1, 0.95, off * (1 - into));
    // woven, it goes from one knot to the next
    let longer = 0;
    X.fromArray(net, a + 3).add(ahead.fromArray(net, b + 3));
    if (tight > 0 && long > 1e-3) {
      Y.divideScalar(long);
      X.addScaledVector(Y, -X.dot(Y)).normalize();
      woven.setFromRotationMatrix(M.makeBasis(X, Y, Z.crossVectors(X, Y)));
      d.aim(i, face.fromArray(d.rot, i * 4).slerp(woven, tight));
      longer = (long / ((SLAB.H / ROWS) * size) - 1) * tight;
    }
    d.draw(i, 0, 1, Math.max(-0.5, longer));
    const shine = tight * Math.exp(-(((D - gleam) / GLEAM.width) ** 2)) * ramp(t, GLEAM.from, GLEAM.from + 0.04);
    d.show(i, 1, 0.1 + 0.5 * decay(t - go, 14) + 0.45 * shine, 0.03 * shine);
  }
  d.commit();
}

/**
 * Swap two cards of a player, over the table. `a.slab` ends at rest in `b.slot` and the other way round, also when it
 * is cut short. Resolves when both are home; null when it cannot be done here (the caller flies them whole).
 */
export function swapCards(vfx: VFXManager, a: End, b: End, player: PlayerId, o: SwapOptions): Promise<void> | null {
  if (!canFly(vfx)) return null;
  landCard(a.slab);
  landCard(b.slab);
  const fx = vfx.scope();
  const doubles = vfx.doubles!;
  const da = doubles.take(fx);
  const db = da && doubles.take(fx);
  if (!da || !db) {
    if (da) doubles.give(da);
    fx.dispose();
    return null;
  }

  // the road starts at the outer seat, or at the lower one where the axis climbs the screen: heads up
  const cam = vfx.sm.rig.ahead(LEAVE + CLIMB);
  const seatA = slotCenter(player, a.slot);
  const seatB = slotCenter(player, b.slot);
  v0.setFromMatrixColumn(cam.matrixWorld, 1);
  const turned = formFactor() === 'phone-portrait' ? seatA.dot(v0) > seatB.dot(v0) : Math.abs(seatA.x) < Math.abs(seatB.x);
  const [first, second, p0, p1] = turned ? [b, a, seatB, seatA] : [a, b, seatA, seatB];
  const road = pave(cam, p0, p1);

  const card = (d: Double, e: End, slot: number, seat: THREE.Vector3, side: 1 | -1, late: number): Card => {
    const { slab } = e;
    killSlabTweens(slab);
    slab.setHover(false);
    const { group: g, body } = slab;
    const from = frameOf(body);
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    body.scale.setScalar(1);
    d.dress(slab, { kind: 'tiles', cols: COLS, rows: ROWS }, from);
    d.hot.value.set(slab.spec.vfx.primaryColor).lerp(WARM, 0.5);
    d.glow.value.copy(WARM);
    g.position.copy(from.p);
    g.quaternion.copy(from.q);
    // what a card in flight gives the table is as wide as it: less than the whole of it, spread as it is
    g.scale.setScalar(0.6);
    const to = newFrame();
    to.p.copy(seat);
    to.q.copy(FLAT_Q);
    return { d, slab, slot, from, to, side, late, stations: layRows(slab, side, road.shape), glowing: d.glowing.value, landed: false };
  };
  const cards = [card(da, first, second.slot, p1, 1, 0), card(db, second, first.slot, p0, -1, BREATH)] as const;

  const place = (time: number): void => {
    const on = LAMPS * easeInOut(ramp(time, LEAVE + 0.12, LEAVE + 0.36)) * (1 - easeInOut(ramp(time, SECONDS - POUR - 0.06, SECONDS - 0.12)));
    lampsOn(vfx, road.top, on);
    for (const c of cards) {
      if (c.landed) continue;
      c.d.glowing.value = c.glowing + 0.5 * on;
      knots(road, c, time - c.late);
      weave(road, c, time - c.late);
      const g = c.slab.group;
      g.position.copy(c.d.centre(centre));
      g.quaternion.slerpQuaternions(c.from.q, c.to.q, clamp01(time / HOME));
    }
  };

  const { sm } = vfx;
  /** The lens and the light go back to the table. Once: from then on they are somebody else's. */
  let recover = (): void => {};
  const land = (c: Card): void => {
    if (c.landed) return;
    c.landed = true;
    const g = c.slab.group;
    g.position.copy(c.to.p);
    g.rotation.set(-Math.PI / 2, 0, 0);
    g.scale.setScalar(1);
    doubles.give(c.d);
  };

  return new Promise((resolve) => {
    const clock = { t: 0 };
    const tl = fx.timeline();
    const free = vfx.registerSlowable(tl, { preserveCues: true });
    // torn down half way (the players left): both are where they were going, nobody waits for them
    fx.onDispose(() => {
      free();
      lampsOn(vfx, road.top, 0);
      recover();
      if (clock.t < SECONDS) for (const c of cards) {
        land(c);
        c.slab.body.scale.setScalar(1);
      }
      resolve();
    });

    const near = tablePan(p0.x);
    const far = tablePan(p1.x);
    tl.call(() => {
      fx.sfx('ui_swap', { volume: 0.9, pan: near, panEnd: far });
      for (const e of [a, b]) liftOffFx(fx, player, e.slot, o.mark);
    }, [], 0);
    tl.call(() => void fx.sfx('foley/deal', { volume: 0.34, rate: 1.15, pan: far, panEnd: near }), [], LEAVE + 0.03);

    // the table goes soft and dark behind what is close to the lens
    tl.call(() => {
      const lit = hush(fx, sm, DUSK, 0.22, 0.35);
      void sm.rig.frame({ focus: road.top.toArray(), aperture: APERTURE, dolly: 0.03 }, { duration: 0.3, ease: 'power2.out' });
      recover = () => {
        recover = () => {};
        lit();
        sm.rig.level(0.4, 'power2.out');
      };
    }, [], 0.08);
    tl.call(() => recover(), [], SECONDS - POUR - 0.08);

    for (const k of [-1, 1] as const) {
      // on the edge of the ribbon in front, where the other comes out from behind it
      const at = onRibbon(road, k * road.shape.quarter, -k, 0, new THREE.Vector3());
      ahead.copy(onRibbon(road, k * road.shape.quarter + 0.1, -k, 0, v0)).sub(at).cross(road.out).normalize();
      at.addScaledVector(ahead, -k * road.shape.width * 0.5);
      const between = at.clone().addScaledVector(road.out, -0.5);
      at.addScaledVector(road.out, 0.35);
      tl.call(() => {
        fx.sfx('foley/ping', { volume: 0.2, rate: k < 0 ? 1.26 : 1.5, pitchJitter: 0, pan: tablePan(at.x) });
        fx.light(between, { color: '#FFE2B4', intensity: 5, distance: 4, attack: 0.03, duration: 0.3 });
        fx.burst({
          count: 1, at, shape: 'star', color: '#FFF3DC', size: [0.9, 1.05], life: [0.15, 0.18], endScale: 0.15, intensity: 1.5,
        });
        fx.burst({
          count: 12, at, velocity: { dir: [road.along.x * k, road.along.y * k, road.along.z * k], cone: 0.9, speed: [1.6, 4.4] },
          life: [0.14, 0.34], size: [0.014, 0.032], color: [o.mark, '#FFF1D8'], shape: 'spark', stretch: 5, drag: 2.4, intensity: [1.4, 2.4],
        });
      }, [], crossing(k));
    }

    tl.call(() => void fx.sfx('card_whoosh', { volume: 0.55, rate: 1.1, pan: near, panEnd: far }), [], HOME - 0.52);
    tl.call(() => void fx.sfx('foley/deal', { volume: 0.4, rate: 1.35, pan: near, panEnd: far }), [], HOME - 0.16);

    tl.to(clock, { t: SECONDS, duration: SECONDS, ease: 'none', onUpdate: () => place(clock.t) }, 0);
    for (const c of cards) {
      const { slab, slot, late } = c;
      const { group: g, body } = slab;
      tl.call(() => {
        if (!g.parent) return;
        fx.sfx('foley/latch-3', { volume: 0.5, rate: late ? 1.32 : 1.18, pan: tablePan(c.to.p.x) });
        o.onLand?.(slot);
      }, [], HOME + late);
      const still = HOME + late + FUSE;
      tl.call(() => {
        land(c);
        if (!g.parent) return;
        slab.sweep(0.55, 1.35);
        slab.pulse(1.9, 0.45);
        physics.hop(g, { height: 0.035, tilt: 0.1, duration: 0.4, from: road.top });
      }, [], still);
      // the weight it came down with
      tl.fromTo(body.scale, { x: 1.04, y: 1.03, z: 0.7 }, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'elastic.out(1, 0.45)', immediateRender: false }, still);
    }
    tl.call(resolve, [], SECONDS + 0.03);
    // the last sparks burn out on their own
    tl.call(() => fx.dispose(), [], SECONDS + 1.6);
    place(0);
  });
}
