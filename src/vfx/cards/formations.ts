import * as THREE from 'three/webgpu';
import { fittedFov } from '../../engine/CameraRig';
import { PEDESTAL } from '../../engine/layout';
import { clamp01, decay, easeIn, easeOut, hash, mix, ramp } from './motion';

/**
 * The figures the flock can fly. Each says where any of its cards is at any moment, as a function of time alone;
 * how a card gets there from whatever it was doing is `Flock`'s business.
 */

/** One card at one moment: where it is, how it is turned, what covers its print. */
export class Pose {
  x = 0;
  y = 0;
  z = 0;
  readonly q = new THREE.Quaternion();
  /** 1 = its natural size, 0 = not there */
  s = 1;
  /** colour laid over the print, and how much of it (0..1) */
  r = 1;
  g = 1;
  b = 1;
  tint = 0;
  /** its edges are lit, in that colour */
  glow = 0;
  /** 0..1: it shows its piece of the big picture */
  tile = 0;

  plain(): void {
    this.tint = this.glow = this.tile = 0;
  }
}

export interface Figure {
  /** Where the wave that carries the cards off starts (their own middle if it does not say). */
  readonly wake?: readonly [number, number, number];
  /** Seconds into the figure at which card `i` leaves what it was doing (`wave` 0..1: when it is reached)… */
  leave(i: number, wave: number): number;
  /** …and how long it takes to join. 0: it was already here. */
  flight(i: number): number;
  /** Once a frame, before any card is asked for. */
  frame?(t: number): void;
  /** Card `i`, `t` seconds in. */
  pose(i: number, t: number, o: Pose): void;
  /** The cards come in round a vertical axis at (x, z), `turns` whole turns more than they need. */
  readonly swirl?: { x: number; z: number; turns: number };
  /** Whole turns each card makes on itself on its way in. */
  readonly spins?: number;
  /** How far a card leans into its flight, radians at full speed. */
  readonly lean?: number;
  /** Their shadows are worth drawing. */
  readonly shadows?: boolean;
}

/** A card, world units: 5 × 7, a deck's proportions. */
export const CARD = { W: 0.34, H: 0.476, T: 0.013 } as const;

const TAU = Math.PI * 2;
const E = new THREE.Euler(0, 0, 0, 'YXZ');
const V = new THREE.Vector3();
const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();

export const smoother = (x: number): number => x * x * x * (x * (x * 6 - 15) + 10);
const hump = (x: number): number => 4 * x * (1 - x);
/** An angle, brought to −π..π. */
const wrap = (a: number): number => a - TAU * Math.floor(a / TAU + 0.5);

/** Numbers of its own for every card. `u` and `a` fill a square evenly, in no order one can see. */
export class Cast {
  readonly u: Float32Array;
  readonly a: Float32Array;
  readonly b: Float32Array;
  readonly seed: Float32Array;

  constructor(readonly n: number) {
    this.u = Float32Array.from({ length: n }, (_, i) => ((i + 0.5) * 0.7548776662) % 1);
    this.a = Float32Array.from({ length: n }, (_, i) => (((i + 0.5) * 0.569840291) % 1) * 2 - 1);
    this.b = Float32Array.from({ length: n }, (_, i) => hash(i, 3) * 2 - 1);
    this.seed = Float32Array.from({ length: n }, (_, i) => hash(i, 7));
  }
}

/* ── the archive ───────────────────────────────────────────────── */

/** The banks of drawers in the back wall (`ArchiveWall`): the first column beside the lock, their pitch. */
const BANK = { x: 5.6, y: -2.15, col: 0.92, row: 0.5, rows: 16, behind: -17.1 } as const;

/** The drawer of card `i`: half of the archive on either side of the lock. */
export function drawerOf(i: number, o: Pose): void {
  const k = i >> 1;
  o.x = (i % 2 ? -1 : 1) * (BANK.x + (Math.floor(k / BANK.rows) + 0.5) * BANK.col);
  o.y = BANK.y + ((k % BANK.rows) + 0.5) * BANK.row;
  o.z = BANK.behind;
  o.q.identity();
}

/** Every card back in its drawer: it lines up in front of it, and goes in. */
export class Home implements Figure {
  readonly spins = 1;
  readonly lean = 0.9;

  constructor(private readonly seconds: number) {}

  leave(_i: number, wave: number): number {
    return this.seconds * 0.4 * wave;
  }

  flight(): number {
    return this.seconds * 0.6;
  }

  pose(i: number, t: number, o: Pose): void {
    drawerOf(i, o);
    o.z += 5 * (1 - ramp(t, this.seconds * 0.4, this.seconds)) ** 2;
    o.s = 1;
    o.plain();
  }
}

/** For those who want nothing to move: every card dwindles to nothing where it is. */
export class Dwindle implements Figure {
  readonly seconds = 0.6;

  constructor(private readonly from: Start) {}

  leave(_i: number, wave: number): number {
    return 0.25 * wave;
  }

  flight(): number {
    return 0.35;
  }

  pose(i: number, _t: number, o: Pose): void {
    o.x = this.from.x[i]!;
    o.y = this.from.y[i]!;
    o.z = this.from.z[i]!;
    o.q.fromArray(this.from.q, i * 4);
    o.s = 0;
    o.plain();
  }
}

/* ── the murmuration ───────────────────────────────────────────── */

/** Where the flock lives in a shot: its middle, the way its cards look, how far it reaches (world units). */
export interface Sky {
  at: readonly [number, number, number];
  /** Heading of the lens as seen from there, radians from +z towards +x. */
  yaw: number;
  /** Half its length across the picture, half its depth, how high its waves are. */
  along: number;
  deep: number;
  high: number;
  /** How much higher the far strand flies than the near one (half of it). */
  slant: number;
  /** How much nearer the lens the right end is than the middle, per unit of length: it comes past us and goes away. */
  near: number;
  /** Half the width of the ribbon where it is widest. */
  wide: number;
  /** Size of the cards, 1 = natural. */
  card: number;
}

/**
 * A ribbon of cards on a closed course that never repeats: near the lens it runs one way, far from it the other, and
 * folds over at both ends. Two twists travel along it, one with the cards and one against them: there the whole band
 * narrows to a line, shows its dark side and opens again.
 */
export class Murmuration implements Figure {
  /** Seconds for the cards to come: long the first time, when they leave the wall. */
  gather = 1.8;
  spins = 1;
  readonly lean = 0.8;
  private t = 0;
  private readonly w = new Float32Array(10);
  /** Where each card keeps across the ribbon: close together in the middle, few at the fringes. */
  private readonly lane: Float32Array;

  constructor(private readonly cast: Cast, public sky: Sky) {
    this.lane = cast.a.map((a) => a * (0.5 + 0.62 * Math.abs(a)));
  }

  leave(_i: number, wave: number): number {
    return this.gather * 0.42 * wave;
  }

  flight(i: number): number {
    return this.gather * (0.5 + 0.08 * this.cast.seed[i]!);
  }

  frame(t: number): void {
    this.t = t;
    const { w } = this;
    for (let k = 0; k < 5; k++) {
      const p = PHASE[k]! + DRIFT[k]! * t;
      w[k * 2] = Math.cos(p);
      w[k * 2 + 1] = Math.sin(p);
    }
  }

  pose(i: number, _t: number, o: Pose): void {
    const { sky, cast, w, t } = this;
    const seed = cast.seed[i]!;
    // a few never keep to the ribbon: they stray from it, and find their way back
    const stray = seed > 0.86 ? 1 + 0.9 * (0.5 + 0.5 * Math.sin(t * 0.31 + seed * 90)) : 1;
    let th = TAU * cast.u[i]! + t * 0.2;
    th += 0.2 * Math.sin(2 * th - t * 0.33) + 0.1 * Math.sin(3 * th + t * 0.23);
    const c = Math.cos(th);
    const s = Math.sin(th);
    const c2 = c * c - s * s;
    const s2 = 2 * s * c;
    const c3 = c2 * c - s2 * s;
    const s3 = s2 * c + c2 * s;
    // the course, and how steeply it climbs across the picture
    const across = sky.along * (c + 0.2 * (c2 * w[0]! - s2 * w[1]!));
    const near = sky.near * across - sky.deep * (s + 0.28 * (s2 * w[2]! + c2 * w[3]!));
    const rise = sky.slant * s + sky.high * (0.55 * (s2 * w[4]! + c2 * w[5]!) + 0.45 * (s * w[6]! + c * w[7]!) + 0.16 * (s3 * w[8]! + c3 * w[9]!));
    const da = sky.along * (-s - 0.4 * (s2 * w[0]! + c2 * w[1]!));
    const dr = sky.slant * c + sky.high * (1.1 * (c2 * w[4]! - s2 * w[5]!) + 0.45 * (c * w[6]! - s * w[7]!) + 0.48 * (c3 * w[8]! - s3 * w[9]!));
    const level = Math.abs(da) + 0.5 * sky.along;
    const slope = Math.atan2(da < 0 ? -dr : dr, level);
    // its body: wide and thin, or narrow and deep
    const open = 0.5 + 0.5 * Math.sin(th + t * 0.21 + 1);
    const lane = this.lane[i]! * stray;
    const wide = sky.wide * (0.35 + 0.75 * open) * (lane + 0.1 * Math.sin(t * 0.5 + seed * 40));
    const thick = sky.wide * (0.4 - 0.2 * open) * cast.b[i]! * stray;
    // how it lies: a little back, a little forward, and once over where a twist goes by
    const lay = 0.5 * Math.sin(2 * th + t * 0.15) + TAU * (over(th - t * 0.6) - over(th + t * 0.16 + 2.6));
    const cl = Math.cos(lay);
    const sl = Math.sin(lay);
    const up = wide * cl - thick * sl;
    const tilt = slope * 0.7 + 0.25 * Math.sin(th - t * 0.16);
    const x = across - up * Math.sin(tilt);
    const y = rise + up * Math.cos(tilt);
    const z = near + wide * sl + thick * cl;
    const cy = Math.cos(sky.yaw);
    const sy = Math.sin(sky.yaw);
    o.x = sky.at[0] + x * cy + z * sy;
    o.y = sky.at[1] + y;
    o.z = sky.at[2] - x * sy + z * cy;
    // both ends of the course are folds: a whole turn, through the back
    const fold = smoother(clamp01(wrap(2 * th) / 2 + 0.5));
    // the band is round across: its upper lanes look at the lamp, its lower ones at the table
    const pitch = lay - 0.1 - 0.42 * lane * open + 0.08 * Math.sin(t * 1.7 + seed * 31);
    const yaw = 0.45 * Math.sin(th + t * 0.19 + 2) + 0.13 * Math.sin(t * 1.3 + seed * TAU);
    // heads first: a card leans the way it is going
    const roll = tilt - (0.35 * da) / level + 0.12 * Math.sin(t * 1.1 + seed * 17);
    E.set(pitch, sky.yaw + yaw + TAU * fold, roll);
    o.q.setFromEuler(E);
    o.s = sky.card;
    o.plain();
  }
}

/** A twist at angle 0 of the course: none before it, one whole turn after. */
const over = (a: number): number => smoother(clamp01(wrap(a) / 0.95 + 0.5));

/** How the five waves the course is made of start, and how slowly they shift against each other. */
const PHASE = [0, 1, 0.6, 0.4, 0] as const;
const DRIFT = [0.11, -0.07, 0.13, -0.09, 0.17] as const;

/* ── into the pedestal ─────────────────────────────────────────── */

/** How far above the bore of the iris a card is gone. */
const MOUTH = -0.16;

/**
 * The funnel: the flock winds itself round the pedestal, climbs with the lens and goes down the open iris, faster the
 * closer it gets. Three cards stay behind, circle over the mouth as if they had thought better of it, and are taken.
 */
export class Funnel implements Figure {
  readonly swirl = { x: PEDESTAL.x, z: PEDESTAL.z, turns: 0 };
  readonly wake = [PEDESTAL.x, 2, PEDESTAL.z] as const;
  readonly spins = 1;
  readonly lean = 0.7;
  readonly shadows = true;
  private top = 0;

  constructor(private readonly cast: Cast, readonly seconds: number, private readonly wave: Float32Array) {}

  private isLast(i: number): boolean {
    return this.wave[i]! > 1 - 2.5 / this.cast.n;
  }

  /** When card `i` goes through the mouth. */
  private due(i: number): number {
    return this.seconds * (this.isLast(i) ? 1 : 0.59 + 0.34 * this.wave[i]! ** 0.75);
  }

  leave(): number {
    return 0;
  }

  flight(i: number): number {
    return this.due(i) * 0.5;
  }

  frame(t: number): void {
    // low round the pedestal for the lens of the title, high over it for the one above the table
    this.top = mix(2.5, 4.3, smoother(ramp(t, this.seconds * 0.2, this.seconds * 0.66)));
  }

  pose(i: number, t: number, o: Pose): void {
    const { cast, seconds } = this;
    const due = this.due(i);
    const k = this.isLast(i)
      ? 0.66 * easeOut(ramp(t, seconds * 0.4, seconds * 0.86), 2) + 0.34 * easeIn(ramp(t, seconds - 0.12, seconds), 2)
      : easeIn(ramp(t, due - seconds * 0.43, due), 2.6);
    const up = 1 - k;
    const r = 0.05 + (0.3 + 2.4 * up ** 2) * up * (1 + 0.24 * cast.b[i]!);
    const a = TAU * cast.u[i]! + t * 3 + TAU * 1.7 * k ** 2;
    o.x = PEDESTAL.x + Math.cos(a) * r;
    o.z = PEDESTAL.z - Math.sin(a) * r;
    o.y = mix(MOUTH, this.top + 0.75 * cast.a[i]! * up, up ** 0.85);
    // petals of the whirl: faces out and up to the lens, leaning into the turn, on end at the mouth
    E.set(-0.6 * up, Math.atan2(Math.cos(a), -Math.sin(a)), -0.55 * hump(k) - 0.4 * up + 0.3 * (cast.seed[i]! - 0.5) * up);
    o.q.setFromEuler(E);
    o.s = t >= due ? 0 : mix(0.66, 1.35, clamp01(up * 2.2));
    o.plain();
  }
}

/* ── a flourish between two draws ──────────────────────────────── */

/**
 * A crown of cards: they come out of the iris like the petals of a flower, a wave turns them over one after the other
 * while the crown goes round, and it closes. The last one to go down is lit in the colour of what is coming.
 */
export class Riffle implements Figure {
  readonly shadows = true;

  constructor(readonly count: number, readonly seconds: number, private readonly sense: 1 | -1, private readonly start: number, private readonly flash: THREE.Color | null) {}

  leave(): number {
    return 0;
  }

  flight(): number {
    return 0;
  }

  pose(i: number, t: number, o: Pose): void {
    const { count, sense } = this;
    o.plain();
    o.s = 0;
    if (i >= count) return;
    const x = t / this.seconds;
    const f = i / count;
    const back = ramp(x, 0.58 + 0.17 * f, 0.84 + 0.17 * f);
    const open = easeOut(ramp(x, 0.18 * f, 0.18 * f + 0.3), 2.6) * (1 - easeIn(back, 2.2));
    if (open <= 0) return;
    // quick, almost still while it is whole, quick again
    const a = this.start + sense * (TAU * f + 2.1 * (x + 0.12 * Math.sin(TAU * x)));
    const r = 1.52 * open;
    o.x = PEDESTAL.x + Math.cos(a) * r;
    o.z = PEDESTAL.z - Math.sin(a) * r;
    o.y = 0.1 + 1.25 * open ** 0.65;
    const lay = 1.12 * open;
    X.set(Math.sin(a), 0, Math.cos(a));
    Y.set(Math.cos(a) * Math.sin(lay), Math.cos(lay), -Math.sin(a) * Math.sin(lay));
    M.makeBasis(X, Y, Z.crossVectors(X, Y));
    o.q.setFromRotationMatrix(M);
    // each lies on the next like shingles, but for the moment the wave turns it over
    const over = smoother(ramp(x, 0.26 + 0.26 * f, 0.5 + 0.26 * f));
    o.q.multiply(Q.setFromAxisAngle(V.set(0, 1, 0), sense * (0.24 + TAU * over)));
    o.s = mix(0.7, 1.75, open);
    if (this.flash && i === count - 1) {
      colour(o, this.flash, 0.5 * ramp(x, 0.4, 0.7));
      o.glow = 1.8 * ramp(x, 0.45, 0.8);
    }
  }
}

function colour(o: Pose, c: THREE.Color, amount: number): void {
  o.r = c.r;
  o.g = c.g;
  o.b = c.b;
  o.tint = amount;
  o.glow = o.tile = 0;
}

/* ── the two sides ─────────────────────────────────────────────── */

/** Where the two sides meet in the opening of the showdown: over the backboard and behind it, square to the lens. */
export const ARENA = { x: 0, y: 4.2, z: -9.5 } as const;

export type Sides = readonly [THREE.Color, THREE.Color];

/** How much of a print a side's colour covers. */
const INK = 0.9;
const sideOf = (i: number): -1 | 1 => (i % 2 ? -1 : 1);

/** Two spearheads out of the dark at the two ends of the hall, on their way to the same point. */
export class Charge implements Figure {
  constructor(private readonly cast: Cast, readonly seconds: number, private readonly colors: Sides) {}

  leave(): number {
    return 0;
  }

  flight(): number {
    return 0;
  }

  pose(i: number, t: number, o: Pose): void {
    const { cast } = this;
    const side = sideOf(i);
    const back = 7.6 * Math.sqrt(cast.u[i]!);
    const k = t / this.seconds;
    const tip = 8 * (1 - easeIn(Math.min(k, 1), 1.4));
    // everything behind the tip piles into it when it stops
    const crush = easeOut(ramp(k, 0.96, 1.16), 2);
    const l = back * (1 - 0.9 * crush);
    const wing = 0.42 * back * cast.a[i]! * (1 - 0.4 * crush);
    // one side dives, the other climbs, and both swing round towards the lens on the way
    const far = Math.min(1, (tip + l) / 16);
    o.x = ARENA.x + side * (0.1 + tip + l);
    o.y = ARENA.y + wing + 2.4 * far * far * (side < 0 ? 1 : -0.6);
    o.z = ARENA.z + 0.5 * cast.b[i]! + 2.6 * Math.sin(far * Math.PI);
    // heads first, faces to the lens
    E.set(0.1 * cast.b[i]!, -side * 0.45 * (1 - crush) + 0.3 * (cast.seed[i]! - 0.5), side * (1.05 + 0.25 * cast.a[i]!) * (1 - 0.7 * crush));
    o.q.setFromEuler(E);
    o.s = 1.1;
    colour(o, this.colors[side < 0 ? 0 : 1], INK);
    // the line where they touch lights up
    o.glow = 1.6 * crush * decay(l, 1.6);
  }
}

/** The middle line of a letter: points, and how long it is up to each. */
interface Stroke {
  pts: readonly (readonly [number, number])[];
  len: Float32Array;
}

function stroke(pts: readonly (readonly [number, number])[]): Stroke {
  const len = new Float32Array(pts.length);
  for (let i = 1; i < pts.length; i++) len[i] = len[i - 1]! + Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  return { pts, len };
}

/** Half the height of a letter's middle line, the width of its strokes, how far its middle is from the lens's axis. */
const LETTER = { half: 1.9, stroke: 1.2, gap: 2.65 } as const;

const V_STROKE = stroke([[-1.72, LETTER.half], [0, -LETTER.half], [1.72, LETTER.half]]);
const S_STROKE = stroke(
  // two bowls, one the other's reflection through the middle
  Array.from({ length: 41 }, (_, i) => {
    const k = i / 40;
    const top = k < 0.5;
    const a = top ? mix(0.12, 1.5, k * 2) * Math.PI : mix(0.5, -0.88, k * 2 - 1) * Math.PI;
    return [1.32 * Math.cos(a), (LETTER.half / 2) * (top ? 1 : -1) + (LETTER.half / 2) * Math.sin(a)] as const;
  }),
);

/** The point at `d` along a stroke, and the way it goes there. */
function along(s: Stroke, d: number, out: { x: number; y: number; a: number }): void {
  const { pts, len } = s;
  let i = 1;
  while (i < pts.length - 1 && len[i]! < d) i++;
  const p = pts[i - 1]!;
  const q = pts[i]!;
  const k = (d - len[i - 1]!) / Math.max(1e-5, len[i]! - len[i - 1]!);
  out.x = mix(p[0], q[0], k);
  out.y = mix(p[1], q[1], k);
  out.a = Math.atan2(q[1] - p[1], q[0] - p[0]);
}

const at = { x: 0, y: 0, a: 0 };

/**
 * V S. Each letter is a belt that runs: the cards go along the stroke in front, turn over its end and come back
 * behind, so the letter stands still and nothing in it does. Meanwhile it leans towards the lens.
 */
export class Letters implements Figure {
  readonly wake = [ARENA.x, ARENA.y, ARENA.z] as const;
  readonly lean = 0.5;

  constructor(private readonly cast: Cast, private readonly colors: Sides) {}

  leave(_i: number, wave: number): number {
    return 0.06 + 0.1 * wave;
  }

  flight(i: number): number {
    return 0.36 + 0.1 * this.cast.u[i]!;
  }

  pose(i: number, t: number, o: Pose): void {
    const { cast } = this;
    const side = sideOf(i);
    const s = side < 0 ? V_STROKE : S_STROKE;
    const long = s.len[s.len.length - 1]!;
    const d = (cast.u[i]! * 2 * long + t * 0.9) % (2 * long);
    const front = d < long;
    along(s, front ? d : 2 * long - d, at);
    const lane = (LETTER.stroke / 2) * cast.a[i]! * 0.84;
    // over the ends of the belt a card turns its back
    const end = 0.5 * (1 - ramp(Math.min(Math.abs(d - long), d, 2 * long - d), 0, 0.35));
    const over = front ? end : 1 - end;
    o.x = ARENA.x + side * LETTER.gap + at.x - Math.sin(at.a) * lane;
    o.y = ARENA.y + at.y + Math.cos(at.a) * lane;
    o.z = ARENA.z + 0.24 * Math.cos(Math.PI * over) + 0.2 * cast.b[i]! + 0.7 * t;
    E.set(0.16 * cast.b[i]!, Math.PI * over + 0.34 * (cast.seed[i]! - 0.5), 0.1 * Math.sin(cast.seed[i]! * 50));
    o.q.setFromEuler(E);
    o.s = 1.1;
    colour(o, this.colors[side < 0 ? 0 : 1], INK);
    // the light of the blow runs out through both letters as they close
    o.glow = 1.5 * decay(Math.abs(t - 0.34 - 0.075 * Math.abs(o.x)), 12);
  }
}

/** Where every card was when something began. */
export interface Start {
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  q: Float32Array;
  s: Float32Array;
}

/**
 * The letters go off. Two cards in five come at the audience, and for a couple of frames there is nothing else to see.
 * `eye`: the lens, followed if it moves.
 */
export class Burst implements Figure {
  constructor(private readonly cast: Cast, private readonly from: Start, private readonly colors: Sides, private readonly eye: THREE.Vector3, readonly seconds: number) {}

  leave(): number {
    return 0;
  }

  flight(): number {
    return 0;
  }

  pose(i: number, t: number, o: Pose): void {
    const { cast, from, eye } = this;
    const seed = cast.seed[i]!;
    const x0 = from.x[i]!;
    const y0 = from.y[i]!;
    const z0 = from.z[i]!;
    const dx = x0 - ARENA.x;
    const dy = y0 - ARENA.y + 0.3;
    const r = Math.max(0.4, Math.hypot(dx, dy));
    const blow = (1 - Math.exp(-2.6 * t)) / 2.6;
    const fly = (9 + 9 * seed) * blow;
    if (i % 5 < 2) {
      // past the lens on every side of it, none of them in its middle, looking at whoever is there
      const k = t / (0.3 + 0.34 * cast.u[i]!);
      const e = k ** 1.5;
      const way = TAU * seed;
      const by = 0.42 + 0.4 * Math.abs(cast.a[i]!);
      o.x = mix(x0 + (dx / r) * fly * 0.5, eye.x + 1.3 * by * Math.cos(way), e);
      o.y = mix(y0 + (dy / r) * fly * 0.5, eye.y + 0.85 * by * Math.sin(way), e);
      o.z = mix(z0, eye.z - 0.5, e);
      o.s = k > 1.12 ? 0 : from.s[i]!;
      E.set(0.5 * cast.b[i]! * k, 0.6 * cast.a[i]! * k, (seed - 0.5) * 5 * t);
      o.q.fromArray(from.q, i * 4).slerp(Q.setFromEuler(E), Math.min(1, k * 1.6));
    } else {
      o.x = x0 + (dx / r) * fly * 1.9 + cast.a[i]! * t;
      o.y = y0 + (dy / r) * fly * 1.35 - 5 * t * t;
      o.z = z0 + 6 * cast.b[i]! * t;
      o.s = from.s[i]! * (1 - ramp(t, this.seconds * 0.75, this.seconds));
      V.set(cast.a[i]!, 0.6 + seed, cast.b[i]!).normalize();
      o.q.fromArray(from.q, i * 4).premultiply(Q.setFromAxisAngle(V, t * (4 + 8 * seed)));
    }
    colour(o, this.colors[sideOf(i) < 0 ? 0 : 1], INK * (1 - ramp(t, 0.05, 0.45)));
    o.glow = 1.5 * decay(t, 10);
  }
}

/* ── the champion ──────────────────────────────────────────────── */

/** Cards across and up the big portrait, and the room each takes on it. */
export const MOSAIC = { cols: 24, rows: 25, dx: CARD.W * 1.05, dy: CARD.H * 1.03 } as const;

/** The sheet the big portrait hangs on: its middle, the way it faces, the size of a card on it. */
export interface Easel {
  at: THREE.Vector3;
  q: THREE.Quaternion;
  card: number;
}

/**
 * One card, one spot of the champion's portrait. They land row by row from the foot of it, each with its own face, and
 * only there take on the colours of the spot they are. Once it is whole, and every few seconds after, a wave turns
 * them all over, one after the other, with a line of light on its crest.
 */
export class Mosaic implements Figure {
  readonly swirl: { x: number; z: number; turns: number };
  readonly spins = 2;
  readonly lean = 0.6;
  readonly shadows = true;
  /** When the picture came, in seconds of the figure: until then the cards keep their own faces. */
  painted: number | null = null;
  private shown = 0;

  /**
   * `seat[i]`: the cell of card `i`, or −1 for the few that are not needed. `spring`: they were nowhere, and come up
   * out of the pedestal.
   */
  constructor(private readonly cast: Cast, private readonly easel: Easel, private readonly seat: Int16Array, readonly gather: number, private readonly spring: boolean) {
    this.swirl = { x: easel.at.x, z: easel.at.z, turns: 1 };
  }

  frame(t: number): void {
    this.shown = this.painted === null ? 0 : ramp(t, this.painted, this.painted + 0.3);
  }

  /** From the first row to the last, 0..1. */
  private turn(i: number): number {
    return 0.88 * (Math.max(0, this.seat[i]!) / (MOSAIC.cols * MOSAIC.rows)) ** 0.9 + 0.12 * this.cast.seed[i]!;
  }

  leave(i: number): number {
    return this.gather * 0.44 * this.turn(i);
  }

  flight(i: number): number {
    return this.spring ? 0 : this.gather * (0.46 + 0.1 * this.cast.u[i]!);
  }

  pose(i: number, t: number, o: Pose): void {
    const { easel, cast, gather } = this;
    const cell = this.seat[i]!;
    o.plain();
    o.s = 0;
    if (cell < 0) return;
    const x = ((cell % MOSAIC.cols) + 0.5) / MOSAIC.cols - 0.5;
    const y = (Math.floor(cell / MOSAIC.cols) + 0.5) / MOSAIC.rows - 0.5;
    const seed = cast.seed[i]!;
    // it hangs in the air like a flag in a room with no wind
    const swell = t * 0.9 + x * 4.2 + y * 2.1;
    const lift = 0.05 * Math.sin(swell) + 0.03 * Math.sin(t * 1.7 + seed * TAU) + 0.03 * cast.b[i]!;
    V.set(x * MOSAIC.cols * MOSAIC.dx, y * MOSAIC.rows * MOSAIC.dy, lift).multiplyScalar(easel.card).applyQuaternion(easel.q);
    o.x = easel.at.x + V.x;
    o.y = easel.at.y + V.y;
    o.z = easel.at.z + V.z;
    // the wave: from a lower corner to the opposite one, again and again
    const since = t - gather * 1.04;
    const crest = since < 0 ? -1 : (since % WAVE.every) / WAVE.long - (0.5 + 0.62 * y + 0.38 * x) * 0.8;
    const over = smoother(clamp01(crest / 0.2));
    E.set(0.05 * Math.cos(swell) + 0.03 * (seed - 0.5), 0.07 * Math.cos(t * 0.9 + x * 4.2) + 0.04 * cast.b[i]! + TAU * over, 0);
    o.q.setFromEuler(E).premultiply(easel.q);
    o.s = easel.card;
    o.tile = this.shown;
    o.r = 1;
    o.g = 0.86;
    o.b = 0.6;
    o.glow = since < 0 ? 0 : 1.1 * decay(Math.abs(crest - 0.1), 26);
    if (this.spring) this.rise(i, (t - this.leave(i)) / (gather * 0.52), o);
  }

  /** `u` 0..1: up out of the iris in a widening whirl, then over to the place `o` already names. */
  private rise(i: number, u: number, o: Pose): void {
    if (u >= 1) return;
    if (u <= 0) {
      o.s = 0;
      return;
    }
    const { cast } = this;
    const up = easeOut(ramp(u, 0, 0.6), 2.2);
    const r = 0.05 + 2.3 * up ** 2.2 * (1 + 0.25 * cast.b[i]!);
    const a = TAU * cast.u[i]! + TAU * 1.2 * u;
    const w = smoother(ramp(u, 0.36, 1));
    o.x = mix(PEDESTAL.x + Math.cos(a) * r, o.x, w);
    o.z = mix(PEDESTAL.z - Math.sin(a) * r, o.z, w);
    o.y = mix(mix(MOUTH, 4.6 + 0.7 * cast.a[i]!, up), o.y, w);
    // faces up to whoever looks down at the table
    E.set(-1.05 * up, Math.atan2(Math.cos(a), -Math.sin(a)), 0.5 * (cast.seed[i]! - 0.5) * up);
    Q.setFromEuler(E).slerp(o.q, ramp(w, 0.05, 0.95));
    o.q.copy(Q).multiply(Q.setFromAxisAngle(V.set(0, 1, 0), TAU * smoother(ramp(u, 0.45, 0.85))));
    o.s = mix(mix(0.6, 1, up), o.s, w);
    o.tile *= ramp(w, 0.55, 0.98);
  }
}

/** The wave over the big portrait: how often, and how long it takes to cross. */
const WAVE = { every: 7, long: 1.15 } as const;

/**
 * Where the big portrait stands at the end of a match: in the air over the half of the table that lost, upright in the
 * lens of the final shot (`victory` as `wonTable` frames it), a little turned towards the winners. It fills what is left
 * between the edge of the picture and the winner's name on the backboard, however long the name is and wherever the
 * lens is in its slow swing (`wonSway`); a narrower window shows less of the hall, and it gets smaller. `side`: who won,
 * +1 the right. In a window taller than wide the table stands on end over the result, and there is no room for it.
 */
export function victoryEasel(side: number, aspect: number): Easel | null {
  if (aspect < 1) return null;
  const eye = new THREE.Quaternion(-0.34955, 0.02337 * side, 0.00872 * side, 0.93659);
  const far = 9;
  const half = Math.tan(THREE.MathUtils.degToRad(20)) * far;
  // (40 and .4: the lens of `victory`, and how much of it the rig gives a narrow window)
  const wide = Math.min(half * (16 / 9), Math.tan(THREE.MathUtils.degToRad(fittedFov(40, 0.4, aspect) / 2)) * far * aspect);
  const edge = 0.958 * wide;
  const card = Math.min((1.16 * half) / (MOSAIC.rows * MOSAIC.dy), (edge - 0.892 * half) / (MOSAIC.cols * MOSAIC.dx));
  return {
    at: new THREE.Vector3(-side * (edge - (card * MOSAIC.cols * MOSAIC.dx) / 2), 0.14 * half, -far).applyQuaternion(eye).add(V.set(1.56 * side, 8.227, 9.108)),
    q: eye.multiply(Q.setFromEuler(E.set(-0.04, side * 0.08, 0))),
    card,
  };
}
