import * as THREE from 'three/webgpu';
import type { EntranceArchetype } from '../../data/roster';
import { physics } from '../../engine/Physics';
import type { Slab } from '../../engine/SlabFactory';
import { TABLE, slotCenter, tablePan, type PlayerId } from '../../engine/layout';
import { killSlabTweens } from '../../game/tableFx';
import type { FxScope, VFXManager } from '../VFXManager';
import { cutOf, type CutSpec, type Line } from './cuts';
import { copyFrame, frameOf, mixFrames, newFrame, type Double, type Frame } from './Double';
import { canFly, lampsOn } from './fly';
import { arcFrame, backIn, clamp01, decay, easeIn, easeInOut, easeOut, hash, mix, ramp } from './motion';

/**
 * How a beaten slab breaks, and how it mends. The one that strikes decides the way: a swordsman leaves clean slices, a
 * hacker knocks blocks out of register, a flame eats a hole. Each way is a function of one number, the age of the
 * break: 0 the slab is whole, 1 its pieces hang in the air and time has all but stopped, a little more while they creep
 * on. Coming home is the same function run back to 0, while the swarm is carried over an arc to its seat: every piece
 * is exactly in its place when the last one arrives.
 */

const BRASS_HOT = new THREE.Color('#FFB23E');
const FLAT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));

/** What the break has done when time stops; the rest of the age is the slow drift after it. */
const BURST = 0.9;
/** Seconds from the blow until the lens stands on the spot from where the pieces are in line (`duelShots.facing`). */
export const IN_LINE = 0.47;
/** Coming home, the pieces that left last arrive first and the wound closes last: how far apart (share of the flight). */
const STAGGER = 0.2;
/** They are nearly together again after this share of the way, still before the lens; the last gaps (`AJAR`) shut in the seat. */
const GATHERED = 0.5;
const AJAR = 0.13;
/** How hot the seams are as they close; a fine web has so many of them that it would be all light. */
const SEAM_HEAT = 0.48;
const FINE_WEB = 24;
/**
 * Seconds from the blow until the room stands still too, and how fast it runs until then: what the blow threw off
 * spreads, and the winner's own light on it burns out, before everything hangs.
 */
const WORLD_STOPS = 0.4;
const WORLD_RUNS = 1.8;
/** The print gives a little more of its own light while it hangs, away from the lamp of the stage. */
const GLOW = 0.4;
/** Off the backboard: seconds until the pieces make up the giant, until the first of them falls, and how fast they fall. */
const LOOMS = 0.42;
const FALLS = 0.74;
const RAIN = 5.2;

/** The blow that breaks it. */
export interface Blow {
  /** The nature of the one that strikes. */
  readonly by: EntranceArchetype;
  /** Where it lands on the loser's face (slab units), and which way it goes along the slab's own x. */
  readonly x: number;
  readonly y: number;
  readonly sign: 1 | -1;
  /** An ordinary round, the blow that decides the match, the captains' duel. */
  readonly level: 0 | 1 | 2;
  readonly color: string;
  /** Where the lens stands when the pieces fall into line (`duelShots.facing`, `raining`). */
  readonly spot: THREE.Vector3;
  /** Broken on the backboard: the middle of the picture its pieces make right before the lens (`duelShots.looming`). */
  readonly giant?: THREE.Vector3;
}

/** A slab in pieces, as the ways see it while they place one of them. */
interface Ruin extends Blow {
  readonly d: Double;
  /** Where the slab this piece belongs to would stand, whole. */
  readonly at: Frame;
  /** How far every piece was from the wound, and in which direction. */
  readonly r: Float32Array;
  readonly ux: Float32Array;
  readonly uy: Float32Array;
  /** Where the lens stood when it broke. */
  readonly eye: THREE.Vector3;
  /** How far they are turned out of line: 1 as they burst, 0 when the lens is on the spot, below 0 past it. */
  askew: number;
  /** 1 while it is out there, 0 once this piece is home: what must not come home with it (rime, ink) fades by it. */
  left: number;
  /** What the way asks for on top of the common light: hot edges, all light, burnt away. Set to 0 before every piece. */
  heat: number;
  flash: number;
  gone: number;
}

interface Way {
  cut(x: number, y: number, sign: 1 | -1): CutSpec;
  /** Seconds it still holds together after the blow, light running through its cracks. */
  readonly tell: number;
  /** Seconds of the burst, until time stops. */
  readonly burst: number;
  /** How much later the pieces leave, by their distance from the wound (s per unit). */
  readonly front: number;
  /** How bright the cracks are before it bursts, and their colour when it is not the striker's. */
  readonly light: number;
  readonly edge?: string;
  /** What happens to all of them at once. */
  whole?(b: Ruin, a: number): void;
  /** Piece `i`, already sitting in its place in `b.at`, at age `a`; `now` (s) is for what goes on living while time stands still. */
  piece(b: Ruin, i: number, a: number, now: number): void;
  /** What flies with the pieces and is not one of them. */
  along?(b: Ruin, fx: FxScope): void;
}

const axis = new THREE.Vector3();
const point = new THREE.Vector3();

/** −1..1, a number of its own for every piece and use. */
const any = (i: number, n: number): number => hash(i, n) * 2 - 1;

/* ── the motions the ways are made of ─────────────────────────────── */

/**
 * Nearer to the lens (below 1) or further (above), along the line of sight from `eye`, and as much smaller or larger:
 * from there nothing has moved. From anywhere else the pieces are scattered in depth, so when the lens walks past the
 * spot they fall into line and the picture is there again for an instant, whole, hanging in the air.
 */
function inLine(b: Ruin, i: number, depth: number, eye: THREE.Vector3 = b.spot): void {
  point.fromArray(b.d.at, i * 3).sub(eye).multiplyScalar(depth).add(eye);
  b.d.put(i, point.x, point.y, point.z);
  b.d.grow(i, depth);
}

/** Turn a piece round an axis of the slab it comes from. */
function swing(b: Ruin, i: number, x: number, y: number, z: number, angle: number): void {
  b.d.spin(i, axis.set(x, y, z).applyQuaternion(b.at.q), angle);
}

/** Lift the side of a piece that was nearer to the wound towards the lens: a plate struck from behind opens like this. */
const petal = (b: Ruin, i: number, angle: number): void => swing(b, i, -b.uy[i]!, b.ux[i]!, 0, angle);

/** A loose piece turns at random. */
function tumble(b: Ruin, i: number, by: number): void {
  b.d.tumble(i, any(i, 11) * by, any(i, 12) * by, any(i, 13) * by * 0.6);
}

/** 1 in the crater, half as much `width` away from the wound, little further out. */
const near = (b: Ruin, i: number, width: number): number => 1 / (1 + (b.r[i]! / width) ** 2);

/** 1 a splinter, 0 a plate one can read the print on. */
const splinter = (b: Ruin, i: number): number => 1 - ramp(b.d.pieces[i]!.r, 0.035, 0.1);

/** Thrown at the lens, past the slab's own border: it is large there, and out of focus. `k` 1 is half way to the lens. */
function fling(b: Ruin, i: number, k: number): void {
  const { d, sign } = b;
  axis.set(sign * (0.5 + 0.5 * hash(i, 41)), any(i, 42) * 0.8, 0);
  point.fromArray(d.at, i * 3).lerp(b.spot, 0.55 * k).addScaledVector(axis, k);
  d.put(i, point.x, point.y, point.z);
}

/* ── the twelve ways ──────────────────────────────────────────────── */

/** The slant of the light that cuts (`strikeAccent`): the slices run along it. */
const SLANT = 1.12;
const SLICE = 0.235;

const WAYS: Record<EntranceArchetype, Way> = {
  /** Two frames in which nothing has happened but a few lines of light; then the slices slide apart along the cuts. */
  slash: {
    tell: 0.07, burst: 0.17, front: 0, light: 0.6,
    cut(x, y, sign) {
      const lines: Line[] = [];
      for (let k = -5; k <= 5; k++) {
        const angle = sign * SLANT + any(k, 1) * 0.05;
        const nx = Math.sin(angle) * sign;
        const ny = -Math.cos(angle) * sign;
        const c = nx * x + ny * y + k * SLICE + any(k, 2) * 0.03;
        if (Math.abs(c) < 0.7) lines.push([nx, ny, c]);
      }
      return { kind: 'chop', lines };
    },
    piece(b, i, a) {
      const { d, sign } = b;
      const p = d.pieces[i]!;
      const tx = Math.cos(SLANT);
      const ty = Math.sin(SLANT) * sign;
      const nx = Math.sin(SLANT) * sign;
      const ny = -Math.cos(SLANT);
      // which slice it is, counted from the wound, along the way of the blow
      const k = ((p.x - b.x) * nx + (p.y - b.y) * ny) / SLICE;
      const other = Math.floor(k) & 1 ? 1 : -1;
      const slip = other * (0.1 + 0.1 * hash(i, 3)) * a;
      const apart = k * 0.06 * a;
      d.slide(i, b.at, tx * slip + nx * apart, ty * slip + ny * apart, 0);
      inLine(b, i, 1 - (k * 0.05 + other * 0.02) * a);
      swing(b, i, tx, ty, 0, (0.09 * k + other * 0.1) * a * sign * (0.5 + 0.5 * b.askew));
    },
  },

  /** Blown out of a crater: splinters first and furthest, a few right at the lens; the plates hang at every depth round the hole. */
  impact: {
    tell: 0.05, burst: 0.15, front: 0.04, light: 0.5,
    cut: (x, y) => ({ kind: 'shards', at: [x, y], spokes: 7, seed: 5 }),
    piece(b, i, a) {
      const { d, sign } = b;
      const core = near(b, i, 0.2);
      const loose = splinter(b, i);
      const out = a * (0.03 + 0.17 * b.r[i]! + loose * (0.12 + 0.6 * hash(i, 1)));
      d.slide(i, b.at, b.ux[i]! * out + sign * a * loose * 0.4 * hash(i, 4), b.uy[i]! * out, 0);
      if (loose > 0.4 && hash(i, 7) < 0.3) fling(b, i, a * (0.4 + 0.6 * hash(i, 8)));
      else inLine(b, i, 1 + a * (0.34 * (hash(i, 2) - 0.5) - 0.2 * core * hash(i, 3) - loose * 0.3 * any(i, 6)));
      petal(b, i, a * b.askew * (0.2 + 0.3 * hash(i, 5)));
      tumble(b, i, a * (0.3 * b.askew + loose * 2.6));
    },
  },

  /** Out of register: bands of rows jump sideways, then bands of columns up and down, and blocks stand out towards the lens. */
  glitch: {
    tell: 0.035, burst: 0.12, front: 0, light: 0.25,
    cut: () => ({ kind: 'tiles', cols: 6, rows: 10 }),
    piece(b, i, a, now) {
      const { d, sign } = b;
      const p = d.pieces[i]!;
      // it goes by jumps, home too
      const k = Math.ceil(Math.min(1, a) * 4 - 1e-4) / 4;
      if (k <= 0) return;
      const beat = Math.floor(now * 7.5);
      const upright = beat % 3 === 2;
      const band = upright ? Math.floor((p.i + (beat % 2)) / 2) : Math.floor((p.j + (beat % 3)) / (2 + (beat % 2)));
      const slip = hash(band + 5, beat) < 0.72 ? any(band + 20, beat) : 0;
      if (upright) d.slide(i, b.at, 0, slip * 0.2 * k, 0);
      else d.slide(i, b.at, (slip * 0.36 + (slip && sign * 0.05)) * k, 0, 0);
      const own = Math.floor(now * 5 + 7 * p.seed);
      const pops = hash(i, own) < 0.1 + 0.34 * near(b, i, 0.22);
      inLine(b, i, 1 - k * (pops ? 0.08 + 0.24 * hash(i, own + 9) : 0.05 * slip));
      b.heat = pops ? 0.2 : slip ? 0.08 : 0;
      b.flash = pops && hash(i, own + 3) < 0.3 ? 0.4 * k * decay((now * 5 + 7 * p.seed) - own, 7) : 0;
    },
  },

  /** A hole burns outwards from the wound: a black rim with embers in it, and flakes that go up with the flames. */
  flame: {
    tell: 0.06, burst: 0.24, front: 0, light: 0.12, edge: '#FF7F2E',
    cut: () => ({ kind: 'hex', size: 0.052 }),
    piece(b, i, a) {
      const { d } = b;
      const r = b.r[i]! * (1 - 0.2 * b.uy[i]!) + 0.045 * any(i, 1);
      const hole = 0.37 * easeOut(a * 0.8, 1.6);
      const rim = decay(Math.abs(r - hole), 17) * ramp(a, 0, 0.2);
      const char = ramp(hole + 0.13 - r, 0, 0.13) * ramp(a, 0, 0.2);
      b.gone = ramp(hole - r, -0.05, 0.08) * ramp(a, 0, 0.12);
      b.heat = 0.36 * rim;
      d.wear(i, 0, 0.92 * char * b.left);
      // flakes let go of the rim and rise, still burning
      const flake = hash(i, 2) < 0.16 ? ramp(hole + 0.05 - r, 0, 0.26) * ramp(a, 0, 0.15) : 0;
      if (flake > 0) b.gone = mix(b.gone, 0.42 * ramp(a, 0, 0.2), ramp(flake, 0, 0.2));
      d.slide(i, b.at,
        b.ux[i]! * 0.04 * a + flake * (any(i, 4) * 0.4 + b.sign * 0.25),
        b.uy[i]! * 0.04 * a + flake * (0.3 + 0.8 * hash(i, 5)), 0);
      inLine(b, i, 1 - a * (0.02 * rim + flake * 0.3 * hash(i, 3) + 0.045 * (hash(i, 6) - 0.5)));
      petal(b, i, a * 0.7 * rim);
      tumble(b, i, flake * 2.4 * a);
    },
    along(b, fx) {
      const at = point.set(b.x, b.y, 0.12).applyQuaternion(b.at.q).add(b.at.p);
      // tongues of flame round the hole, that hang with it
      fx.burst({
        count: 46, at, ring: { radius: [0.18, 0.4], axis: 'z' }, velocity: { dir: [0.25 * b.sign, 1, 0.2], cone: 0.4, speed: [0.3, 1.1] },
        life: [0.55, 0.95], size: [0.09, 0.2], endScale: 0.5, color: ['#FF8A2A', '#FFB65C', '#E8501A'], gravity: -1.6, drag: 1.6, shape: 'smoke',
        stretch: 1.6, intensity: [0.7, 1.3], delay: [0, 0.3],
      });
      fx.burst({
        count: 36, at, spread: [0.3, 0.36, 0.05], velocity: { dir: [0.3 * b.sign, 1, 0.45], cone: 0.7, speed: [0.8, 3.4] }, life: [0.7, 1.5],
        size: [0.014, 0.034], color: ['#FFB347', '#FF7A2A', b.color], gravity: -1.2, drag: 1.4, shape: 'ember', intensity: [1.8, 3], delay: [0, 0.2],
      });
    },
  },

  /** It freezes white; then the honeycomb lets go round the wound and pours towards the lens. The rest stays, in a film of rime. */
  frost: {
    tell: 0.13, burst: 0.2, front: 0.04, light: 0.2, edge: '#D4EDFF',
    cut: () => ({ kind: 'hex', size: 0.1 }),
    piece(b, i, a, now) {
      const { d, sign } = b;
      const r = b.r[i]!;
      // the rime runs ahead of the break, and thins once the cells are loose
      const rime = ramp(now, r * 0.09, r * 0.09 + 0.04);
      d.wear(i, rime * mix(0.95, 0.3 + 0.24 * hash(i, 7), ramp(a, 0.2, 0.9)) * b.left, 0);
      const loose = ramp(a * 0.5 - r - 0.09 * any(i, 1), 0, 0.34) * ramp(a, 0, 0.15);
      const pour = loose * (0.55 + 0.6 * hash(i, 2));
      d.slide(i, b.at,
        b.ux[i]! * (0.1 * a * r + 0.26 * pour) + sign * 0.18 * pour + any(i, 3) * 0.14 * loose,
        b.uy[i]! * (0.1 * a * r + 0.24 * pour) - 0.3 * pour * pour, 0);
      inLine(b, i, 1 + a * 0.16 * (hash(i, 6) - 0.5) - (hash(i, 4) - 0.18) * 0.4 * pour);
      tumble(b, i, loose * (0.3 + 0.8 * hash(i, 5)) + 0.16 * a * b.askew);
    },
  },

  /** Ink spreads from the wound, and the plate goes down it like water down a drain. */
  shadow: {
    tell: 0.09, burst: 0.26, front: 0.03, light: 0.22,
    cut: (x, y) => ({ kind: 'shards', at: [x, y], spokes: 12, seed: 23 }),
    piece(b, i, a, now) {
      const { d, sign } = b;
      const p = d.pieces[i]!;
      const r = b.r[i]!;
      const pull = near(b, i, 0.34);
      const black = ramp(0.52 * easeOut(a, 2) - r, 0, 0.2);
      d.wear(i, 0, black * b.left);
      // the funnel: round, in and down
      const turn = -sign * a * (2.2 * pull + 0.1) - sign * now * 0.35 * pull * ramp(a, 0, 0.6);
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const reach = r * (1 + 0.16 * a * (1 - pull) - 0.12 * a * pull);
      const x = (b.ux[i]! * c - b.uy[i]! * s) * reach;
      const y = (b.ux[i]! * s + b.uy[i]! * c) * reach;
      // what hangs low runs down in drops
      const drip = ramp(-b.uy[i]!, 0.2, 0.9) * black * a * hash(i, 1);
      d.slide(i, b.at, x + b.x - p.x, y + b.y - p.y - 0.4 * drip, a * (0.34 * (1 - pull) * hash(i, 2) - 1.15 * pull));
      swing(b, i, 0, 0, 1, turn);
      petal(b, i, -1.0 * a * pull * (1 - 0.4 * pull));
      if (drip > 0.02) d.draw(i, 0, -1, 1.6 * drip);
      else d.draw(i, b.uy[i]!, -b.ux[i]!, 0.35 * a * pull);
      d.grow(i, 1 - 0.3 * a * pull);
    },
  },

  /** The pieces fall into orbit round the point of impact: the picture turns into a small galaxy that keeps turning. */
  cosmic: {
    tell: 0.06, burst: 0.26, front: 0.02, light: 0.4,
    cut: (x, y) => ({ kind: 'shards', at: [x, y], spokes: 11, seed: 31 }),
    piece(b, i, a, now) {
      const { d, sign } = b;
      const p = d.pieces[i]!;
      const r = b.r[i]!;
      const grown = Math.min(1, a);
      const turn = -sign * (a * 0.62 + now * 0.22 * ramp(a, 0, 0.7)) / (r + 0.36);
      const reach = r * (1 + 0.14 * a) + 0.1 * a;
      const angle = Math.atan2(b.uy[i]!, b.ux[i]!) + turn;
      const x = Math.cos(angle) * reach;
      const up = Math.sin(angle) * reach;
      // the plane of the orbits leans back, and to one side; its middle comes to the middle of the slab
      const tilt = 0.62 * easeInOut(grown, 2) + any(i, 1) * 0.06 * a;
      const lean = -sign * 0.3 * grown;
      const y = up * Math.cos(tilt);
      d.slide(i, b.at,
        x * Math.cos(lean) - y * Math.sin(lean) + b.x * (1 - 0.75 * grown) - p.x,
        x * Math.sin(lean) + y * Math.cos(lean) + b.y * (1 - 0.75 * grown) - p.y,
        -up * Math.sin(tilt) + 0.16 * any(i, 2) * a);
      swing(b, i, 0, 0, 1, turn);
      swing(b, i, 1, 0, 0, -0.45 * tilt);
      tumble(b, i, (0.3 + 0.9 * splinter(b, i)) * a);
      b.heat = 0.5 * grown * near(b, i, 0.12);
    },
  },

  /** Every shard has two places to be, and jumps between them; bolts run from one to the other. */
  lightning: {
    tell: 0.03, burst: 0.1, front: 0.02, light: 0.5,
    cut: (x, y) => ({ kind: 'shards', at: [x, y], spokes: 6, seed: 43 }),
    piece(b, i, a, now) {
      const { d, sign } = b;
      const loose = splinter(b, i);
      const beat = now * 6.5 + 5 * hash(i, 1);
      const n = Math.floor(beat);
      const far = hash(i, n) < 0.24;
      const jumped = far !== (hash(i, n - 1) < 0.24);
      const out = a * (0.03 + 0.16 * b.r[i]! + loose * 0.4 * hash(i, 2));
      const k = far ? a : 0;
      d.slide(i, b.at,
        b.ux[i]! * out + k * (any(i, 3) * 0.3 + sign * 0.2),
        b.uy[i]! * out + k * any(i, 4) * 0.3, 0);
      inLine(b, i, 1 + a * (0.26 * (hash(i, 5) - 0.5) - loose * 0.25 * hash(i, 8)) - k * (0.05 + 0.2 * hash(i, 6)));
      petal(b, i, 0.28 * a * b.askew);
      tumble(b, i, a * (0.2 * b.askew + loose * 1.6 + (far ? 0.3 : 0)));
      const fresh = jumped ? decay(beat - n, 6) : 0;
      b.heat = (0.5 * fresh + 0.14) * ramp(a, 0, 0.2);
      b.flash = 0.45 * fresh * fresh * ramp(a, 0, 0.2);
    },
    along(b, fx) {
      const { d } = b;
      const tl = fx.timeline();
      const end = (k: number, out: THREE.Vector3): THREE.Vector3 => out.fromArray(d.at, Math.floor(hash(k, 61) * d.count) * 3);
      for (let k = 0, t = 0.04; t < 0.95; k++, t += 0.05 + 0.07 * hash(k, 63)) {
        tl.call(() => {
          const from = end(k, new THREE.Vector3());
          const to = end(k + 40, new THREE.Vector3());
          if (from.distanceTo(to) > 0.25) fx.bolt(from, to, { color: b.color, segments: 9, jitter: 0.1, branches: 1, duration: 0.16, width: 0.014, intensity: 3 });
        }, [], t);
      }
    },
  },

  /** The page of a comic with a fist through it: paper panels, thrown open at the lens. */
  halftone: {
    tell: 0.05, burst: 0.16, front: 0, light: 0.4,
    cut(x, y, sign) {
      const lines: Line[] = [];
      for (let k = 0; k < 6; k++) {
        const angle = ((k + 0.35 + any(k, 5) * 0.16) / 6) * Math.PI;
        const nx = Math.sin(angle) * sign;
        const ny = -Math.cos(angle);
        lines.push([nx, ny, nx * x + ny * y]);
      }
      return { kind: 'chop', lines };
    },
    whole(b, a) {
      b.d.thick.value = 1 - 0.88 * ramp(a, 0, 0.35);
    },
    piece(b, i, a, now) {
      const { d } = b;
      const flutter = Math.sin(now * 5 + i * 1.7) * 0.05 * ramp(a, 0.4, 0.9);
      const out = a * (0.09 + 0.08 * hash(i, 1));
      d.slide(i, b.at, b.ux[i]! * out, b.uy[i]! * out, 0);
      inLine(b, i, 1 - a * (0.02 + 0.28 * hash(i, 2)));
      petal(b, i, a * (0.34 + 0.5 * b.askew * b.askew) * (0.7 + 0.6 * hash(i, 3)) + flutter);
      swing(b, i, 0, 0, 1, any(i, 4) * 0.16 * a * b.askew);
    },
  },

  /** A wall of wind: strip after strip lifts off on the side that was hit and curls towards the lens. */
  aura: {
    tell: 0.05, burst: 0.24, front: 0, light: 0.3,
    cut: () => ({ kind: 'tiles', cols: 11, rows: 12 }),
    whole(b, a) {
      b.d.thick.value = 1 - 0.68 * ramp(a, 0, 0.3);
    },
    piece(b, i, a, now) {
      const { d, sign } = b;
      const p = d.pieces[i]!;
      // 0 on the far side, where the strip still holds; 1 at its loose end
      const s = 0.5 - sign * p.x;
      const late = 0.35 * hash(p.j, 1);
      const blown = ramp(a, late, late + 0.65) + Math.max(0, a - 1);
      const bend = blown * (0.35 + 1.75 * hash(p.j, 2) ** 2) + 0.12 * blown * Math.sin(now * 2.4 + p.j * 1.9);
      if (bend < 1e-3) return;
      const turn = bend * s;
      d.slide(i, b.at,
        sign * (0.5 - Math.sin(turn) / bend) - p.x,
        p.y * 0.14 * blown + blown * s * s * (0.16 * any(p.j, 3) + 0.1),
        (1 - Math.cos(turn)) / bend + 0.1 * blown * any(p.j, 4));
      swing(b, i, 0, 1, 0, sign * turn);
      swing(b, i, 1, 0, 0, any(p.j, 5) * 0.4 * blown * s);
      b.heat = 0.35 * s * (1 - ramp(blown, 0.1, 0.8));
    },
  },

  /** A breath in which one sees nothing; then the lens moves, and the slab was cut in depth all along. */
  stealth: {
    tell: 0.1, burst: 0.2, front: 0, light: 0,
    cut(x) {
      const lines: Line[] = [];
      for (let k = 0; k < 6; k++) lines.push([1, 0.035 * any(k, 1), -0.42 + k * 0.168 + 0.02 * any(k, 2) + 0.02 * x]);
      return { kind: 'chop', lines };
    },
    piece(b, i, a) {
      const { d } = b;
      const k = Math.round((d.pieces[i]!.x + 0.5) / 0.166);
      const other = k & 1 ? 1 : -1;
      inLine(b, i, 1 + a * other * (0.1 + 0.12 * hash(k, 3)), b.eye);
      d.slide(i, b.at, 0, other * (0.04 + 0.1 * hash(k, 4)) * ramp(a, 0.35, 1.1), 0);
      swing(b, i, 0, 1, 0, a * (0.2 * other + 0.1 * any(k, 5)));
    },
  },

  /** It comes apart by assembly: the exploded view of a drawing board, layer behind layer. */
  mech: {
    tell: 0.06, burst: 0.3, front: 0, light: 0.35,
    cut: () => ({ kind: 'tiles', cols: 4, rows: 6 }),
    piece(b, i, a) {
      const p = b.d.pieces[i]!;
      // the layers, from the frame to the heart: each unlocks, then slides out on its rail
      const ring = Math.min(p.i, 3 - p.i) + Math.min(1, Math.min(p.j, 5 - p.j));
      const open = easeOut(ramp(a, 0, 0.25), 3);
      const slide = easeOut(ramp(a, 0.18 + 0.12 * ring, 0.64 + 0.12 * ring), 3);
      const apart = 0.07 * open + 0.09 * easeOut(ramp(a, 0.6, 1), 2) + 0.04 * Math.max(0, a - 1);
      b.d.slide(i, b.at, p.x * apart * 1.3, p.y * apart, 0);
      inLine(b, i, 1 + slide * (0.13 - 0.15 * ring) - 0.02 * any(i, 1) * slide);
      b.heat = 0.3 * open * (1 - slide);
    },
    along(b, fx) {
      fx.burst({
        count: 12, at: point.copy(b.at.p), spread: [0.4, 0.6, 0.06], velocity: { dir: [0, 0.2, 1], cone: 1, speed: [0.6, 3.2] },
        life: [1.4, 2.2], size: [0.03, 0.05], endScale: 1, color: ['#B89A62', '#8F969E', '#C9CFD6'], gravity: 6, drag: 0.6,
        shape: 'shard', solid: 'metal', crowd: 2, spin: [-9, 9], intensity: [0.9, 1.1],
      });
    },
  },
};

/**
 * Off the backboard. The slab comes at the lens as it bursts and hangs right before it, a giant; every piece at a depth
 * of its own over the whole table, and as large as it takes to look in its place from the spot. Then the lens moves on,
 * and they come down like rain. `s` seconds after the burst; `back` 0..1 as time runs backwards.
 */
function shower(b: Ruin, i: number, s: number, back: number): void {
  const { d } = b;
  const deep = 0.82 + 1.3 * hash(i, 21) ** 1.2;
  inLine(b, i, mix(1, deep, easeOut(ramp(s, 0.05, LOOMS), 2) * (1 - easeInOut(back, 2))));
  const t = Math.max(0, s - FALLS - 0.34 * hash(i, 23)) * (1 - ramp(back, 0, 0.7));
  if (t <= 0) return;
  d.move(i, any(i, 24) * 0.5 * t, -0.5 * RAIN * t * t, any(i, 25) * 0.4 * t);
  tumble(b, i, 2.2 * t);
}

/* ── the sound of it ──────────────────────────────────────────────── */

/** The first `attack` seconds of a recording from the end to the beginning, so that its crest falls `seconds` from now. */
function backwards(fx: FxScope, key: string, attack: number, seconds: number, volume: number, pan: number, panEnd: number): void {
  const length = fx.vfx.audio.duration(key);
  if (length > 0) fx.sfx(key, { reverse: true, offset: Math.max(0, length - attack), rate: attack / seconds, pitchJitter: 0, volume, pan, panEnd });
}

/* ── the slab in pieces ───────────────────────────────────────────── */

/** Lowest line of sight that passes over the counters, for a lens in the pose of the duel. */
const overCounters = (z: number): number => 2.05 - (6.1 - z) * 0.28;
/** The table's top, for what comes down on it; past its edge there is nothing. */
const onTable = (z: number): number => (z < TABLE.maxZ ? 0.03 : -3);

/** Not under `floor`, without a kink: from `soft` above it on, what falls slows down. */
function above(y: number, floor: number, soft: number): number {
  const d = y - floor;
  return d >= soft ? y : floor + (d <= -soft ? 0 : (d + soft) ** 2 / (4 * soft));
}

const centre = new THREE.Vector3();
const hot = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const flat = new THREE.Quaternion();
const held = new THREE.Quaternion();
const matrix = new THREE.Matrix4();

/**
 * A slab that is going to be broken. It takes a double (its pieces are carved at once, not under the blow); `strike`
 * breaks it, `mend` runs time backwards and carries it to its seat. It lives in `fx`: disposed of half way, the real
 * slab is there again, whole.
 */
export class Shattered {
  readonly slab: Slab;
  /** The fracture lines (slab units). */
  readonly seams: Float32Array;
  /** Resolves when it breaks (or when it never will). */
  readonly broke: Promise<void>;
  private readonly vfx: VFXManager;
  private readonly fx: FxScope;
  private readonly d: Double;
  private readonly way: Way;
  private readonly spec: CutSpec;
  private readonly b: Ruin;
  /** How far under its own centre every piece reaches. */
  private readonly foot: Float32Array;
  private readonly hotEdge = new THREE.Color();
  private readonly from = newFrame();
  private readonly rest = newFrame();
  private readonly hang = newFrame();
  private readonly clock = { t: 0 };
  private readonly seamHeat: number;
  private own = 1;
  /** Off the backboard, over the table. */
  private rains = false;
  private broken = false;
  private closed = false;
  private home: { since: number; seconds: number; apex: number; from: Frame; to: Frame } | null = null;
  private tellBroke: () => void = () => {};

  constructor(vfx: VFXManager, fx: FxScope, d: Double, slab: Slab, blow: Blow) {
    this.vfx = vfx;
    this.fx = fx;
    this.d = d;
    this.slab = slab;
    this.way = WAYS[blow.by];
    this.spec = this.way.cut(blow.x, blow.y, blow.sign);
    const { pieces, seams, geometry } = cutOf(slab.spec.rarity, this.spec);
    this.seams = seams;
    this.seamHeat = SEAM_HEAT * Math.min(1, Math.sqrt(FINE_WEB / pieces.length));
    this.foot = new Float32Array(pieces.length);
    const corner = geometry.getAttribute('position');
    const owner = geometry.getAttribute('piece');
    for (let v = 0; v < corner.count; v++) {
      const i = owner.getX(v);
      this.foot[i] = Math.max(this.foot[i]!, pieces[i]!.y - corner.getY(v));
    }
    const r = new Float32Array(pieces.length);
    const ux = new Float32Array(pieces.length);
    const uy = new Float32Array(pieces.length);
    pieces.forEach((p, i) => {
      r[i] = Math.hypot(p.x - blow.x, p.y - blow.y);
      ux[i] = (p.x - blow.x) / Math.max(r[i]!, 1e-4);
      uy[i] = (p.y - blow.y) / Math.max(r[i]!, 1e-4);
    });
    this.b = { ...blow, d, at: newFrame(), r, ux, uy, eye: new THREE.Vector3(), askew: 1, left: 1, heat: 0, flash: 0, gone: 0 };
    this.broke = new Promise((resolve) => {
      this.tellBroke = resolve;
    });
    fx.onDispose(() => {
      this.release();
      this.tellBroke();
    });
  }

  /** Where it was struck (slab units). */
  get wound(): { readonly x: number; readonly y: number } {
    return this.b;
  }

  /** Seconds from the blow until its pieces hang. */
  get settles(): number {
    return this.way.tell + (this.rains ? LOOMS : this.way.burst);
  }

  /**
   * It breaks, where it is. In a round the blow throws it to `rest` while it bursts; off the backboard (no `rest`) its
   * pieces come at the lens, and rain over the table.
   */
  strike(rest?: Frame): void {
    if (this.broken || this.fx.isDisposed) return;
    this.broken = true;
    const { slab, d, b, fx, vfx } = this;
    killSlabTweens(slab);
    const { group: g, body } = slab;
    frameOf(body, this.from);
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    body.scale.setScalar(1);
    this.rains = !rest;
    if (rest) copyFrame(rest, this.rest);
    else {
      this.rest.p.copy(b.giant ?? this.from.p);
      this.rest.q.setFromRotationMatrix(matrix.lookAt(b.spot, this.rest.p, UP));
    }
    vfx.camera.getWorldPosition(b.eye);
    d.dress(slab, this.spec, this.from);
    this.own = d.glowing.value;
    this.hotEdge.set(this.way.edge ?? b.color).lerp(hot.set('#FFE2B8'), this.way.edge ? 0 : 0.45);
    d.hot.value.copy(this.hotEdge);
    d.glow.value.set(b.color).lerp(hot.set('#FFFFFF'), 0.72);
    g.position.copy(this.from.p);
    g.quaternion.copy(this.from.q);
    this.place();
    fx.timeline().to(this.clock, { t: 60, duration: 60, ease: 'none', onUpdate: () => this.place() });

    const pan = tablePan(this.rest.p.x);
    const glass = [
      fx.sfx('mythic_glass', { volume: b.level ? 0.8 : 0.62, rate: b.level ? 0.88 : 0.97, pan: pan * 0.7, panEnd: pan }),
      fx.sfx('foley/glass-3', { volume: 0.35, rate: 0.9, delay: 0.02, pan }),
    ];
    const { settles } = this;
    const tl = fx.timeline();
    tl.call(() => {
      if (!fx.isDisposed) this.way.along?.(b, fx);
    }, [], this.way.tell);
    // time stops for the pieces, and the ring of the glass is cut short with them
    tl.call(() => {
      if (!b.level) for (const v of glass) v?.stop(0.09);
      fx.sfx('mythic_timestop', { volume: 0.5, pan: pan * 0.5 });
      vfx.audio.duckMusic(0.14, b.level ? 1.3 : 0.7, 0.05, 0.45);
    }, [], settles);
    if (rest) fx.ramp(WORLD_RUNS, { in: 0.02 });
    tl.call(() => void fx.ramp(b.level ? 0.16 : 0.05, { in: 0.07 }), [], rest ? WORLD_STOPS : settles);
    this.tellBroke();
  }

  /**
   * Time runs backwards: the pieces close up again while they are carried to their seat. `closed` is called on the
   * contact, with the slab whole; the promise resolves once it lies still.
   */
  mend(player: PlayerId, slot: number, closed: () => void): Promise<void> {
    const { fx, slab, b, clock } = this;
    const seconds = b.level ? 0.82 : 0.6;
    const to = newFrame();
    slotCenter(player, slot, to.p);
    to.q.copy(FLAT_Q);
    this.carrier(clock.t, this.hang);
    this.home = { since: clock.t, seconds, apex: Math.max(this.hang.p.y, 1.1) + 0.35, from: copyFrame(this.hang), to };
    fx.ramp(1, { in: 0.2, ease: 'power2.in' });
    const pan = tablePan(this.hang.p.x);
    const panEnd = tablePan(to.p.x);
    backwards(fx, 'mythic_glass', 0.57, seconds, 0.6, pan, panEnd);
    backwards(fx, 'foley/glass-3', 0.55, seconds, 0.3, pan, panEnd);
    fx.sfx('vfx_shadow', { volume: 0.36, offset: Math.max(0, 0.94 - seconds), pan, panEnd });
    // what the blow threw off is called back too
    const well = fx.well([to.p.x, 0.4, to.p.z], { radius: 5, pull: 46, swirl: 0.15 });
    return new Promise((resolve) => {
      fx.onDispose(resolve);
      const { group: g, body } = slab;
      const tl = fx.timeline({ delay: seconds });
      tl.call(() => {
        well.release();
        this.release();
        if (!g.parent) return;
        closed();
        fx.sfx('ui_select_pick', { volume: 0.5, rate: 0.9, duration: 0.14, pan: panEnd });
        fx.sfx('foley/latch-3', { volume: 0.35, pan: panEnd });
        fx.sfx('foley/glass', { volume: 0.28, pan: panEnd });
        // the metal runs through the seams
        [1, 1.122, 1.335].forEach((rate, k) => fx.sfx('foley/ping', { volume: 0.3 - k * 0.04, rate, delay: 0.06 + k * 0.1, pan: panEnd }));
      }, [], 0);
      // the weight it came down with
      tl.to(body.scale, { x: 1.04, y: 1.03, z: 0.7, duration: 0.05, ease: 'power2.out' }, 0);
      tl.call(() => void physics.hop(g, { height: 0.035, tilt: 0.1, duration: 0.4, from: this.hang.p }), [], 0.05);
      tl.to(body.scale, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'elastic.out(1, 0.45)' }, 0.05);
      tl.call(() => resolve());
      tl.call(() => fx.dispose(), [], '+=0.9');
    });
  }

  /** The place goes back to the real slab, wherever this one had got to. */
  private release(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.broken) {
      lampsOn(this.vfx, centre, 0);
      const { group: g, body } = this.slab;
      body.position.z = 0;
      if (this.home) {
        g.position.copy(this.home.to.p);
        g.rotation.set(-Math.PI / 2, 0, 0);
      }
    }
    this.vfx.doubles?.give(this.d);
  }

  /** Where the whole slab would be, `t` seconds after the blow; off the backboard every piece has its own pace (`slow`). */
  private carrier(t: number, out: Frame, slow = 1): Frame {
    const { tell } = this.way;
    if (this.rains) return mixFrames(this.from, this.rest, easeOut(ramp(t, tell, tell + LOOMS * slow), 2.2), out);
    return mixFrames(this.from, this.rest, easeOut(ramp(t, tell * 0.5, this.settles + 0.12), 2.4), out);
  }

  /** How old the break is for a piece, `t` seconds after the blow: it bursts, then all but stops. */
  private age(t: number): number {
    const x = t - this.way.tell;
    if (x <= 0) return 0;
    return BURST * easeOut(x / (this.rains ? LOOMS : this.way.burst), 2.6) + 0.12 * x;
  }

  private place(): void {
    if (this.closed) return;
    const { d, b, way, home, foot } = this;
    const now = this.clock.t;
    const lived = home ? home.since : now;
    const u = home ? clamp01((now - home.since) / home.seconds) : 0;
    const hanging = home ? home.from : this.carrier(lived, this.hang);
    // the pieces turn with the lens: square to it when it is on the spot
    b.askew = lived < IN_LINE ? 1 - easeOut(ramp(lived, way.tell, IN_LINE), 1.6) : -0.7 * easeInOut(ramp(lived, IN_LINE + 0.05, IN_LINE + 0.6));
    // the last gaps shut in the seat
    const shut = 1 - easeIn(ramp(u, 0.8, 1), 2);
    way.whole?.(b, Math.min(1.2, this.age(lived)) * (1 - easeIn(ramp(u, 0, GATHERED + STAGGER), 1.5)));
    for (let i = 0; i < d.count; i++) {
      const r = b.r[i]!;
      let film = this.age(lived - way.front * r);
      let back = 0;
      if (home) {
        const late = STAGGER * (1 - ramp(r, 0, 1)) * (0.7 + 0.6 * hash(i, 31));
        back = ramp(u, late * 0.5, GATHERED + late);
        // it draws a breath, and is gone but for a gap
        film *= u >= 1 ? 0 : mix(1, AJAR * shut, backIn(back, 0.9));
        // they do not leave all at once, but they travel together
        const on = clamp01(u - 0.1 * hash(i, 32) * (1 - back));
        arcFrame(hanging, home.to, home.apex, easeIn(on, 2), b.at, easeInOut(on, 1.8));
      } else if (this.rains) this.carrier(lived, b.at, 0.75 + 0.35 * hash(i, 26));
      else copyFrame(hanging, b.at);
      b.left = 1 - easeIn(back, 2);
      b.heat = b.flash = b.gone = 0;
      d.sit(i, b.at);
      if (film > 0) {
        way.piece(b, i, film, now);
        if (this.rains) {
          shower(b, i, lived - way.tell, back);
          // (its seat is as low as the table: once it is on its way there, nothing lies about any more)
          this.lands(i, 1 - ramp(u, 0.25, 0.5));
        } else {
          const y = d.at[i * 3 + 1]! - foot[i]! * d.size[i]!;
          const clear = above(y, overCounters(d.at[i * 3 + 2]!), 0.14);
          d.at[i * 3 + 1] += (clear - y) * ramp(film, 0, 0.4) * (1 - ramp(u, 0, 0.3));
        }
      }
      // light runs through the cracks from the wound on, and goes out as they open; it is back when they close
      const lit = way.light * ramp(now, r * way.tell * 0.6, r * way.tell * 0.6 + 0.02) * decay(Math.max(0, now - way.tell), 10);
      const heat = mix(Math.max(lit, b.heat), this.seamHeat, easeIn(back, 1.6));
      d.show(i, Math.min(1, Math.max(0, film) * 14), heat, b.flash, b.gone);
    }
    if (home) d.hot.value.copy(this.hotEdge).lerp(BRASS_HOT, easeInOut(ramp(u, 0.05, 0.5)));
    const on = easeInOut(ramp(now, way.tell, way.tell + 0.16)) * (1 - easeIn(ramp(u, 0.35, 1), 1.5));
    // (the giant hangs right under the lamps of the lens)
    d.glowing.value = this.own + GLOW * on * (this.rains ? 0.5 : 1);
    d.commit();
    lampsOn(this.vfx, d.centre(centre), on * (this.rains ? 0.45 : 0.85));
    const { group: g, body } = this.slab;
    // a slab in the air lights what is near it (`Bounce`): this one would light its own pieces, so its light goes behind them
    body.position.z = (this.rains ? -7 : -1.6) * easeInOut(ramp(now, way.tell, way.tell + 0.16)) * (1 - ramp(u, 0.05, 0.35));
    if (home) arcFrame(hanging, home.to, home.apex, easeIn(u, 2), b.at, easeInOut(u, 1.8));
    else copyFrame(hanging, b.at);
    g.position.copy(b.at.p);
    g.quaternion.copy(b.at.q);
  }

  /** What has come down lies flat on the table, one side or the other up; `down` 1..0, as time calls it back. */
  private lands(i: number, down: number): void {
    const { d } = this;
    const floor = onTable(d.at[i * 3 + 2]!) + 0.06 * d.size[i]!;
    const y = d.at[i * 3 + 1]!;
    const lies = down * (1 - ramp(y, floor, floor + 0.34));
    if (lies <= 0) return;
    d.at[i * 3 + 1] = mix(y, above(y, floor, 0.05), down);
    flat.setFromAxisAngle(axis.set(1, 0, 0), hash(i, 27) < 0.3 ? Math.PI / 2 : -Math.PI / 2).premultiply(held.setFromAxisAngle(UP, any(i, 28) * 3));
    d.aim(i, held.fromArray(d.rot, i * 4).slerp(flat, easeInOut(lies)));
  }
}

/** Make a slab ready to be broken by `blow`. Null where slabs cannot come apart, or when there is no double to spare. */
export function breakable(vfx: VFXManager, fx: FxScope, slab: Slab, blow: Blow): Shattered | null {
  if (!canFly(vfx)) return null;
  const d = vfx.doubles!.take(fx);
  return d && new Shattered(vfx, fx, d, slab, blow);
}
