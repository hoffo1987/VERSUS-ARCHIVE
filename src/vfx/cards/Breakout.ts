import * as THREE from 'three/webgpu';
import {
  Fn, attribute, cameraPosition, cameraProjectionMatrix, cos, cross, diffuseColor, dot, exp, float, frontFacing, length, max,
  min, mix, modelViewMatrix, modelWorldMatrixInverse, normalLocal, normalView, normalize, output, positionGeometry,
  positionLocal, positionPrevious, positionView, select, sin, smoothstep, step, texture, transformNormalToView, uniform, uv,
  varying, varyingProperty, vec2, vec3, vec4, viewportSharedTexture,
} from 'three/tsl';
import type { Rarity } from '../../config/rarity';
import { portraitFrame } from '../../data/portraitFrames';
import { crisp, pixelScale } from '../../engine/detail';
import { pixelFootprint } from '../../engine/materials';
import { flatDepthTexture, liveSlabs, portraitPixels, type Slab } from '../../engine/SlabFactory';
import { foilSpectrum, printFinish, printLight } from '../../engine/slabFinish';
import { FACE_Z, GLASS_THICKNESS, GLASS_Z, LAYER_Z, RESIN_RISE, RIM_TOP, WINDOW } from '../../engine/slabParts';
import { resinReturn, scatter } from '../../engine/slabScattering';
import { renews } from '../../engine/Temporal';
import { heatHazeEnabled } from '../volume';
import { backOut, clamp01, decay, easeIn, easeInOut, easeOut, mix as lerp, ramp } from './motion';

/**
 * Out of the glass: the person printed in a slab pushes the pane and leans out of it, held at the sill of the window
 * where the picture cuts them. What comes out is the print itself, a sheet over the picture that the portrait's own
 * relief and outline raise into a low relief (`carve`), in the same ink and under the same lamps; the window under it
 * shows what was behind them (`slab.figure`).
 *
 * How far somebody can come out is not a setting: the sheet is held wherever the picture cuts the figure (the sill,
 * a shoulder cropped by the border, a head cropped by the top) and pushed from behind. A bust with free shoulders
 * bends out of the window, a close-up cropped all round only swells against it.
 */

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;
type Built = { needsPreviousData(): boolean };
const withBuilder = Fn as unknown as (build: (b: Built) => THREE.Node) => () => THREE.Node;

/* ── the relief, carved once per portrait ───────────────────────────────── */

/** Vertices of the sheet: one every hundredth of a card's width. */
const NX = 97;
const NY = 111;
const COUNT = NX * NY;
/** What it covers, in the window's own coordinates: the whole width of the picture, from the sill to its top. */
const U0 = -0.04;
const U1 = 1.04;
const V1 = 1.0433;
const SILL = WINDOW.y - WINDOW.h / 2;
const xOf = (u: number): number => (u - 0.5) * WINDOW.w;
const yOf = (v: number): number => (v - 0.5) * WINDOW.h + WINDOW.y;
const DX = ((U1 - U0) * WINDOW.w) / (NX - 1);
const DY = (V1 * WINDOW.h) / (NY - 1);
const LEFT = xOf(U0);

/** The two triangles over a vertex and to its right, parted from it (`up`) or from its neighbour. */
const cell = (c: number, up = true): readonly number[] =>
  up ? [c, c + 1, c + NX + 1, c, c + NX + 1, c + NX] : [c, c + 1, c + NX, c + 1, c + NX + 1, c + NX];

/** Everything the sheet of one portrait needs. */
interface Carving {
  /** per vertex: relief 0..1, how far it follows the lean 0..1, roundness 0..1, the outline out of focus 0..1 */
  form: Float32Array;
  /** per vertex: how the lean and the roundness change to the right and upwards */
  slope: Float32Array;
  /** the triangles that touch the figure */
  index: Uint16Array;
  /** 0..1: how free it is to come out */
  reach: number;
  /** x its body turns about, height of the neck, of the face, half the height of the head */
  axis: number;
  neck: number;
  face: number;
  head: number;
  /** how much larger the freest part is once it is out */
  growth: number;
  /** how far it can bend to a side before the picture shears, radians */
  bend: number;
  /** bent to its left and to its right: how far past its nose the rest comes at the height of the face (hair, an arm) */
  front: readonly [number, number];
  /** height of the relief on the print: its lowest point and its range */
  low: number;
  span: number;
}

/** A box `r` cells wide on each side: three passes are nearly a gaussian. The border repeats itself. */
function blur(src: Float32Array, r: number, passes = 3): Float32Array {
  const a = Float32Array.from(src);
  const b = new Float32Array(COUNT);
  const k = 1 / (2 * r + 1);
  for (let pass = 0; pass < passes; pass++) {
    for (let j = 0; j < NY; j++) {
      const o = j * NX;
      let s = a[o]! * r;
      for (let i = 0; i <= r; i++) s += a[o + i]!;
      for (let i = 0; i < NX; i++) {
        b[o + i] = s * k;
        s += a[o + (i + r + 1 < NX ? i + r + 1 : NX - 1)]! - a[o + (i > r ? i - r : 0)]!;
      }
    }
    for (let i = 0; i < NX; i++) {
      let s = b[i]! * r;
      for (let j = 0; j <= r; j++) s += b[j * NX + i]!;
      for (let j = 0; j < NY; j++) {
        a[j * NX + i] = s * k;
        s += b[(j + r + 1 < NY ? j + r + 1 : NY - 1) * NX + i]! - b[(j > r ? j - r : 0) * NX + i]!;
      }
    }
  }
  return a;
}

/** The value under which a share `q` of the counted values lies (values 0..`most`). */
function quantile(values: Float32Array, counts: (i: number) => boolean, q: number, most: number): number {
  const bins = new Uint32Array(512);
  let n = 0;
  for (let i = 0; i < values.length; i++) {
    if (!counts(i)) continue;
    bins[Math.min(511, Math.max(0, Math.floor((values[i]! / most) * 512)))]!++;
    n++;
  }
  let left = n * q;
  for (let b = 0; b < 512; b++) {
    left -= bins[b]!;
    if (left <= 0) return ((b + 0.5) / 512) * most;
  }
  return most;
}

/** The membrane is solved on every other vertex, with a frame of idle cells round it. */
const CX = (NX + 1) / 2;
const CY = (NY + 1) / 2;
const ROW = CX + 2;
const CELLS = ROW * (CY + 2);
/** A cut shorter than this many cells is a finger or a lock of hair: it goes with the rest. */
const SHORT = 3;
/** Cells from the border of the picture to just inside the opening of the window, at the sides and at the top. */
const JAMB = 3;
const LINTEL = 4;
/** How little the air between two parts of the figure drags them along. */
const AIR = 0.03;

/**
 * How far each point follows the lean: a sheet of rubber cut along the figure's outline, held where the picture cuts
 * it, pushed from behind. Its height over a point (up to a factor) is the answer, and how high it gets, how free the
 * figure is.
 */
function* stretch(matte: Float32Array): Generator<void, { rise: Float32Array; free: number }> {
  const inside = new Uint8Array(CELLS);
  const held = new Uint8Array(CELLS);
  let area = 0;
  for (let j = 0; j < CY; j++) {
    for (let i = 0; i < CX; i++) {
      const v = 2 * j * NX + 2 * i;
      const l = i ? 1 : 0;
      const r = i < CX - 1 ? 1 : 0;
      const d = j ? NX : 0;
      const u = j < CY - 1 ? NX : 0;
      const a = matte[v]! * 0.5 + (matte[v - l]! + matte[v + r]! + matte[v - d]! + matte[v + u]!) * 0.125;
      if (a > 0.4) {
        inside[(j + 1) * ROW + i + 1] = 1;
        area++;
      }
    }
  }
  // (what the border cuts is held up to the edge of the opening, as wide as it is there: it must be the frame that
  // cuts it, not the paper)
  const hold = (from: number, step: number, n: number, short: number, inward: number, deep: number): void => {
    let start = -1;
    for (let k = 0; k <= n; k++) {
      if (k < n && inside[from + k * step]) {
        if (start < 0) start = k;
      } else if (start >= 0) {
        if (k - start > short) {
          let a = start;
          let b = k - 1;
          for (let row = from, d = 0; d < deep; d++, row += inward) {
            while (a > 0 && inside[row + (a - 1) * step]) a--;
            while (b < n - 1 && inside[row + (b + 1) * step]) b++;
            for (let q = a; q <= b; q++) held[row + q * step] = 1;
          }
        }
        start = -1;
      }
    }
  };
  const first = ROW + 1;
  hold(first, 1, CX, 0, ROW, 1);
  hold(first, ROW, CY, SHORT, 1, JAMB);
  hold(first + CX - 1, ROW, CY, SHORT, -1, JAMB);
  hold(first + (CY - 1) * ROW, 1, CX, SHORT, -ROW, LINTEL);

  // The parts that do not touch each other. A splash of ink or a loose lock goes where what is round it goes; a body
  // that stands clear of the sill is held by its feet.
  const part = new Int16Array(CELLS);
  const push = new Uint8Array(CELLS);
  const stack: number[] = [];
  for (let c = 0; c < CELLS; c++) {
    if (!inside[c] || part[c]) continue;
    const members: number[] = [c];
    let fixed = false;
    let low = CELLS;
    part[c] = 1;
    stack.push(c);
    while (stack.length) {
      const q = stack.pop()!;
      fixed ||= held[q] === 1;
      low = Math.min(low, Math.floor(q / ROW));
      for (const n of [q - 1, q + 1, q - ROW, q + ROW]) {
        if (!inside[n] || part[n]) continue;
        part[n] = 1;
        members.push(n);
        stack.push(n);
      }
    }
    if (members.length < area * 0.08) continue;
    for (const q of members) {
      push[q] = 1;
      if (!fixed && Math.floor(q / ROW) <= low + 1) held[q] = 1;
    }
  }

  const kx = 1 / (4 * DX * DX);
  const ky = 1 / (4 * DY * DY);
  const east = new Float32Array(CELLS);
  const north = new Float32Array(CELLS);
  const give = new Float32Array(CELLS);
  const u = new Float32Array(CELLS);
  const tall = (CY - 1) * 2 * DY;
  for (let j = 1; j <= CY; j++) {
    for (let i = 1; i <= CX; i++) {
      const c = j * ROW + i;
      if (i < CX) east[c] = kx * (inside[c] && inside[c + 1] ? 1 : AIR);
      if (j < CY) north[c] = ky * (inside[c] && inside[c + ROW] ? 1 : AIR);
      if (held[c]) continue;
      give[c] = 1 / (east[c]! + east[c - 1]! + north[c]! + north[c - ROW]!);
      const y = (j - 1) * 2 * DY;
      u[c] = y * (tall - y / 2);
    }
  }
  for (let round = 0; round < 160; round++) {
    let moved = 0;
    for (let j = 1; j <= CY; j++) {
      for (let c = j * ROW + 1, end = c + CX; c < end; c++) {
        const g = give[c]!;
        if (!g) continue;
        const beside = east[c]! * u[c + 1]! + east[c - 1]! * u[c - 1]!;
        const over = north[c]! * u[c + ROW]! + north[c - ROW]! * u[c - ROW]!;
        const d = (push[c]! + beside + over) * g - u[c]!;
        u[c] = u[c]! + 1.88 * d;
        if (d > moved) moved = d;
        else if (-d > moved) moved = -d;
      }
    }
    if (moved < 4e-4) break;
    if (round % 30 === 29) yield;
  }
  const top = Math.max(1e-3, quantile(u, (c) => push[c] === 1, 0.97, 1));
  const coarse = new Float32Array(COUNT);
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const c = ((j >> 1) + 1) * ROW + (i >> 1) + 1;
      const e = i & 1;
      const n = j & 1 ? ROW : 0;
      coarse[j * NX + i] = Math.min(1.04, (u[c]! + u[c + e]! + u[c + n]! + u[c + n + e]!) / (4 * top));
    }
  }
  const rise = blur(coarse, 1);
  for (let i = 0; i < NX; i++) rise[i] = 0;
  return { rise, free: Math.sqrt(2 * top) };
}

/**
 * A head goes where its middle goes, whole, and leaves the give to the neck: following the lean more at the crown than
 * at the chin, a face would bend into an egg. Not one that the picture holds somewhere.
 */
function stiffen(rise: Float32Array, matte: Float32Array, x: number, y: number, head: number): void {
  const far = (c: number): number =>
    Math.hypot((LEFT + (c % NX) * DX - x) / (0.8 * head), (SILL + Math.floor(c / NX) * DY - y - 0.25 * head) / (0.9 * head));
  let n = 0;
  let level = 0;
  let least = 1;
  for (let c = 0; c < COUNT; c++) {
    if (matte[c]! < 0.5 || far(c) > 1) continue;
    n++;
    level += rise[c]!;
    least = Math.min(least, rise[c]!);
  }
  if (!n) return;
  level /= n;
  const whole = ramp(least / level, 0.2, 0.5);
  if (!whole) return;
  for (let c = 0; c < COUNT; c++) {
    const free = Math.min(1, rise[c]! / level);
    rise[c] = lerp(rise[c]!, level, whole * free * easeInOut(1 - ramp(far(c), 0.7, 2.5)));
  }
}

/** Steepest side the relief may have, per unit of its height: a bevel, never a wall with the picture smeared on it. */
const STEEP = 11;

/** The height map on the grid: spread out under the outline, between its own lowest and highest, its steps bevelled. */
function* emboss(matte: Float32Array, heavy: Float32Array): Generator<void, { relief: Float32Array; low: number; span: number }> {
  const relief = new Float32Array(COUNT);
  const n1 = blur(heavy, 1);
  const d1 = blur(matte, 1);
  yield;
  const n4 = blur(heavy, 4);
  const d4 = blur(matte, 4);
  yield;
  for (let c = 0; c < COUNT; c++) {
    const a = matte[c]!;
    const near = d1[c]! > 0.25 ? n1[c]! / d1[c]! : d4[c]! > 0.02 ? n4[c]! / d4[c]! : 0.4;
    relief[c] = a > 0.85 ? 0.55 * (heavy[c]! / a) + 0.45 * near : near;
  }
  const solid = (c: number): boolean => matte[c]! > 0.6;
  const low = quantile(relief, solid, 0.04, 1);
  const span = Math.max(0.22, quantile(relief, solid, 0.985, 1) - low);
  for (let c = 0; c < COUNT; c++) relief[c] = clamp01((relief[c]! - low) / span);
  yield;
  const sx = STEEP * DX;
  const sy = STEEP * DY;
  const sd = STEEP * Math.hypot(DX, DY);
  for (const way of [1, -1]) {
    for (let k = 0; k < COUNT; k++) {
      const c = way > 0 ? k : COUNT - 1 - k;
      const i = c % NX;
      const behind = way > 0 ? i > 0 : i < NX - 1;
      const ahead = way > 0 ? i < NX - 1 : i > 0;
      let z = relief[c]!;
      if (behind) z = Math.min(z, relief[c - way]! + sx);
      if (k >= NX) {
        z = Math.min(z, relief[c - way * NX]! + sy);
        if (behind) z = Math.min(z, relief[c - way * (NX + 1)]! + sd);
        if (ahead) z = Math.min(z, relief[c - way * (NX - 1)]! + sd);
      }
      relief[c] = z;
    }
  }
  // (a crease between two vertices is a saw when it is seen from the side)
  return { relief: blur(relief, 1, 1), low, span };
}

/** Samples of the picture read on the CPU, two a cell each way. */
const PW = (NX - 1) * 2;
const PH = (NY - 1) * 2;

/** Where the name stands on its plate, the top of the card, and the eye of who sits at the table (card on the pedestal). */
const NAME = { left: -0.41, foot: 0.557, head: 0.66 } as const;
const CARD_TOP = 0.76;
const SEAT = { y: -0.8, z: 9.4 } as const;

/** The lean, the relief and the roundness of somebody free to come all the way out (slab units). */
const LEAN = 0.24;
const RELIEF = 0.125;
const ROUND = 0.085;
/** Who cannot come out swells: what of the relief is left to them. */
const softened = (reach: number): number => 0.35 + 0.65 * reach;

/** The work of a few frames: it pauses where it is good to. `title`: how wide the name is. */
function* carve(px: Uint8Array, face: readonly [number, number, number] | null, title: number): Generator<void, Carving> {
  const matte = new Float32Array(COUNT);
  const heavy = new Float32Array(COUNT);
  const peak = new Uint8Array(COUNT);
  let mass = 0;
  let middle = 0;
  let high = 0;
  let feet = NY;
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      let a = 0;
      let b = 0;
      let n = 0;
      let m = 0;
      for (let y = Math.max(0, 2 * j - 1); y <= Math.min(PH - 1, 2 * j); y++) {
        for (let x = Math.max(0, 2 * i - 1); x <= Math.min(PW - 1, 2 * i); x++) {
          const q = (y * PW + x) * 2;
          a += px[q]!;
          b += px[q]! * px[q + 1]!;
          if (px[q]! > m) m = px[q]!;
          n++;
        }
      }
      const c = j * NX + i;
      matte[c] = a / (n * 255);
      heavy[c] = b / (n * 255 * 255);
      peak[c] = m;
      if (matte[c]! < 0.5) continue;
      mass++;
      middle += LEFT + i * DX;
      high = Math.max(high, j);
      feet = Math.min(feet, j);
    }
  }
  const axis = face ? face[0] : mass ? middle / mass : 0;
  const at = face ? face[1] : SILL + lerp(feet, high, 0.68) * DY;
  const head = face ? face[2] : 0.24;
  yield;
  const { rise, free } = yield* stretch(matte);
  yield;
  stiffen(rise, matte, axis, at, head);
  const { relief, low, span } = yield* emboss(matte, heavy);
  yield;

  const fine = blur(matte, 2);
  const broad = blur(matte, 4);
  const round = fine;
  for (let c = 0; c < COUNT; c++) round[c] = 0.3 * clamp01(fine[c]! * 2 - 1) + 0.7 * clamp01(broad[c]! * 2 - 1);
  yield;

  const form = new Float32Array(COUNT * 4);
  const slope = new Float32Array(COUNT * 4);
  const index = new Uint16Array((NX - 1) * (NY - 1) * 6);
  const tall = (c: number): number => LEAN * rise[c]! + RELIEF * relief[c]! + ROUND * round[c]!;
  let count = 0;
  for (let j = 0; j < NY; j++) {
    const d = j ? -NX : 0;
    const u = j < NY - 1 ? NX : 0;
    for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      const o = c * 4;
      const l = i ? -1 : 0;
      const r = i < NX - 1 ? 1 : 0;
      form[o] = relief[c]!;
      form[o + 1] = rise[c]!;
      form[o + 2] = round[c]!;
      form[o + 3] = broad[c]!;
      slope[o] = (rise[c + r]! - rise[c + l]!) / ((r - l) * DX);
      slope[o + 1] = (rise[c + u]! - rise[c + d]!) / (((u - d) / NX) * DY);
      slope[o + 2] = (round[c + r]! - round[c + l]!) / ((r - l) * DX);
      slope[o + 3] = (round[c + u]! - round[c + d]!) / (((u - d) / NX) * DY);
      if (r && u && Math.max(peak[c]!, peak[c + 1]!, peak[c + NX]!, peak[c + NX + 1]!) > 30) {
        // parted along a step, never across it: the step would come out as a saw
        index.set(cell(c, Math.abs(tall(c) - tall(c + NX + 1)) <= Math.abs(tall(c + 1) - tall(c + NX))), count);
        count += 6;
      }
    }
  }
  const reach = clamp01(free / 0.88);
  yield;
  // A bend moves a point by its distance from the sill times how far it follows. Where that changes fast the picture
  // shears: little of it is allowed on the body, less on the face, none on a head whose top is held.
  const shear = new Float32Array(COUNT);
  const squeeze = new Float32Array(COUNT);
  const near = head * 0.65;
  const ours = (c: number): boolean => matte[c]! > 0.5;
  const facial = (c: number): boolean =>
    ours(c) && Math.hypot(LEFT + (c % NX) * DX - axis, SILL + Math.floor(c / NX) * DY - at) < near;
  for (let c = 0; c < COUNT; c++) {
    const x = LEFT + (c % NX) * DX - axis;
    const y = Math.floor(c / NX) * DY;
    const sx = slope[c * 4]!;
    const sy = slope[c * 4 + 1]!;
    shear[c] = Math.hypot(sx, sy) * Math.hypot(x, y);
    squeeze[c] = -rise[c]! - Math.min(x * sx, y * sy);
  }
  const body = quantile(shear, ours, 0.95, 6);
  const brow = quantile(shear, facial, 0.9, 6);
  yield;
  // Grown as long as what is held is not crushed by what grows against it and, seen from the players' seats, the name on
  // the plate can be read (an ear or a lock of hair may cross it, a head may not) and nothing passes the top of the card.
  let growth = Math.min(0.3 * reach, 0.25 / quantile(squeeze, ours, 0.96, 6));
  const soft = softened(reach);
  let above = Array.from({ length: COUNT }, (_, c) => c).filter(ours);
  for (; growth > 0.03; growth -= 0.02) {
    let hidden = 0;
    let highest = 0;
    // (who does not reach the plate will not with less)
    above = above.filter((c) => {
      const k = 1 + rise[c]! * growth;
      const closer = SEAT.z / (SEAT.z - LEAN * reach * rise[c]! - (RELIEF * relief[c]! + ROUND * round[c]!) * soft);
      const y = SEAT.y + (Math.floor(c / NX) * DY * k + SILL - SEAT.y) * closer;
      if (y < NAME.foot) return false;
      highest = Math.max(highest, y);
      const x = (axis + (LEFT + (c % NX) * DX - axis) * k) * closer;
      if (y < NAME.head && x > NAME.left && x < NAME.left + title) hidden += DX * DY * k * k;
      return true;
    });
    if (highest < CARD_TOP && hidden < 0.12 * title * (NAME.head - NAME.foot)) break;
  }
  const bend = Math.min(0.42, 0.75 / body, 0.42 / brow) * (1 - ramp(brow, 1.5, 2.2));
  const nose = (at - SILL) * (1 + growth) * Math.sin(bend);
  const front: [number, number] = [0, 0];
  for (let c = 0; c < COUNT; c++) {
    const y = Math.floor(c / NX) * DY;
    if (!ours(c) || Math.abs(y + SILL - at) > near) continue;
    const k = 1 + rise[c]! * growth;
    const x = (LEFT + (c % NX) * DX - axis) * Math.cos(bend * rise[c]!);
    const past = y * Math.sin(bend * rise[c]!);
    front[0] = Math.max(front[0], k * (past - x) - nose);
    front[1] = Math.max(front[1], k * (past + x) - nose);
  }
  return {
    form, slope, index: index.slice(0, count), reach, axis, neck: at - head * 0.62, face: at, head: head / 2,
    growth, bend, front, low, span,
  };
}

let board: CanvasRenderingContext2D | null = null;

/** Matte and height of the picture over the sheet, `PW` × `PH`, bottom row first. One picture a step. */
function* sample(slab: Slab): Generator<void, Uint8Array | null> {
  const portrait = slab.portraitNode.value;
  const depth = slab.depthNode.value;
  if (!board) {
    const c = document.createElement('canvas');
    c.width = PW;
    c.height = PH;
    board = c.getContext('2d', { willReadFrequently: true })!;
    board.imageSmoothingQuality = 'high';
  }
  const g = board;
  const size = slab.portraitRepeat.value;
  const at = slab.portraitOffset.value;
  const u = (w: number): number => ((w - 0.5) / 1.08 + 0.5) * size.x + at.x;
  const v = (w: number): number => ((w - 0.5) / 1.08 + 0.5) * size.y + at.y;
  const out = new Uint8Array(PW * PH * 2);
  const read = (tex: THREE.Texture, channel: number, to: number): boolean => {
    const img = tex.image as (CanvasImageSource & { width: number; height: number }) | undefined;
    if (!img?.width) return false;
    g.clearRect(0, 0, PW, PH);
    // (an `ImageBitmap` has its bottom row first, a plain image is flipped on its way to the GPU)
    const from = tex.flipY ? 1 - v(V1) : v(0);
    g.drawImage(img, u(U0) * img.width, from * img.height, (u(U1) - u(U0)) * img.width, (v(V1) - v(0)) * img.height, 0, 0, PW, PH);
    const px = g.getImageData(0, 0, PW, PH).data;
    for (let y = 0; y < PH; y++) {
      const row = (tex.flipY ? PH - 1 - y : y) * PW;
      for (let x = 0; x < PW; x++) out[(y * PW + x) * 2 + to] = px[(row + x) * 4 + channel]!;
    }
    return true;
  };
  if (!read(portrait, 3, 0)) return null;
  yield;
  if (depth === flatDepthTexture() || !read(depth, 2, 1)) for (let i = 1; i < out.length; i += 2) out[i] = 110;
  return out;
}

function* shape(slab: Slab): Generator<void, Carving | null> {
  const size = slab.portraitRepeat.value;
  const at = slab.portraitOffset.value;
  const found = portraitFrame(slab.spec.id)?.face;
  const face = found && ([
    xOf(((found[0] - at.x) / size.x - 0.5) * 1.08 + 0.5),
    yOf(((1 - found[1] - at.y) / size.y - 0.5) * 1.08 + 0.5),
    (found[2] / size.y) * 1.08 * WINDOW.h,
  ] as const);
  const px = yield* sample(slab);
  yield;
  return px && (yield* carve(px, face ?? null, Math.min(0.6, slab.spec.name.length * 0.063)));
}

interface Work {
  relief: THREE.Texture;
  job: Generator<void, Carving | null>;
  done?: Carving;
}
const works = new WeakMap<THREE.Texture, Work>();

/**
 * One more step of the carving of what a slab shows now (`whole`: all that is left of it). Null until it is finished,
 * and while there is nobody to carve: a slab whose picture has not come yet shows a monogram.
 */
function chisel(slab: Slab, whole = false): Carving | null {
  const portrait = slab.portraitNode.value;
  const relief = slab.depthNode.value;
  if ((portrait as THREE.CanvasTexture).isCanvasTexture) return null;
  let work = works.get(portrait);
  if (!work || work.relief !== relief) works.set(portrait, (work = { relief, job: shape(slab) }));
  while (!work.done) {
    const step = work.job.next();
    if (!step.done) {
      if (!whole) return null;
    } else if (step.value) work.done = step.value;
    else {
      // (a picture that cannot be read yet)
      works.delete(portrait);
      return null;
    }
  }
  return work.done;
}

/* ── how it stands ──────────────────────────────────────────────────────── */

type U4 = THREE.UniformNode<'vec4', THREE.Vector4>;
/** (a `Vector4` made without values ends with a 1) */
const four = (): U4 => uniform(new THREE.Vector4(0, 0, 0, 0));

/** What moves, as the shader reads it: this frame's and, for the motion of every pixel, the last one's. */
class Pose {
  /** how far out it is, how much it has grown, how deep the pane lets it come, its breath */
  readonly out = four();
  /** yaw and pitch of the head, yaw and pitch of the shoulders */
  readonly turn = four();
  /** how far it bends to its right, how much further out the lean brings it */
  readonly lean = four();

  copy(p: Pose): void {
    this.out.value.copy(p.out.value);
    this.turn.value.copy(p.turn.value);
    this.lean.value.copy(p.lean.value);
  }
}

/** The sheet lies this much over the print it replaces. */
const LIFT = LAYER_Z + 0.0018;
/** Inner face of the crystal, over the sheet. */
const PANE = GLASS_Z - GLASS_THICKNESS / 2 - 0.0006 - LIFT;
/** Seconds: pressed against the pane, then out of it. */
const PRESS = 0.17;
const OPEN = 0.5;

const blank = (srgb: boolean): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint8Array([40, 40, 44, 255]), 1, 1, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  // a filtering sampler, as the prints that take its place have: the layout of the bindings must not change
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
};

let sheet: { attributes: Record<'position' | 'normal' | 'uv', THREE.BufferAttribute>; index: THREE.BufferAttribute } | null = null;

/** The grid, flat on the print: the same for everybody. */
function flatSheet(): NonNullable<typeof sheet> {
  if (sheet) return sheet;
  const position = new Float32Array(COUNT * 3);
  const normal = new Float32Array(COUNT * 3);
  const at = new Float32Array(COUNT * 2);
  for (let j = 0; j < NY; j++) {
    for (let i = 0; i < NX; i++) {
      const c = j * NX + i;
      const u = U0 + ((U1 - U0) * i) / (NX - 1);
      const v = (V1 * j) / (NY - 1);
      position[c * 3] = xOf(u);
      position[c * 3 + 1] = yOf(v);
      normal[c * 3 + 2] = 1;
      at[c * 2] = u;
      at[c * 2 + 1] = v;
    }
  }
  const index = new Uint16Array((NX - 1) * (NY - 1) * 6);
  for (let j = 0, o = 0; j < NY - 1; j++) for (let i = 0; i < NX - 1; i++, o += 6) index.set(cell(j * NX + i), o);
  sheet = {
    attributes: {
      position: new THREE.BufferAttribute(position, 3),
      normal: new THREE.BufferAttribute(normal, 3),
      uv: new THREE.BufferAttribute(at, 2),
    },
    index: new THREE.BufferAttribute(index, 1),
  };
  return sheet;
}

const SOOT = vec3(0.012, 0.01, 0.009);
/** The veil keeps this much light in the deepest shadow, so that a lamp can be told from its shadow. */
const DARK = 0.03;
type Sum = F & { addAssign(x: THREE.Node): void };
const sum = (name: string): Sum => (float(0) as unknown as { toVar(name: string): Sum }).toVar(name);
const luma = (c: V3): F => dot(c, vec3(0.2126, 0.7152, 0.0722)) as unknown as F;

/** The lamps, for a veil over the print: the share of its light that whoever stands before it takes away. */
class Shade extends THREE.LightingModel {
  private readonly all = sum('veilLight');
  private readonly lost = sum('veilLost');

  override direct(input: Parameters<THREE.LightingModel['direct']>[0]): void {
    const { lightDirection, lightColor, lightNode } = input as unknown as {
      lightDirection: V3;
      lightColor: V3;
      lightNode: { shadowNode: F | null };
    };
    const lit = luma(lightColor).mul(dot(normalView, lightDirection).clamp(0, 1));
    if (!lightNode.shadowNode) {
      this.all.addAssign(lit);
      return;
    }
    const seen = lightNode.shadowNode;
    const open = lit.div(seen);
    this.all.addAssign(open);
    this.lost.addAssign(open.mul(float(1).sub(seen).div(1 - DARK)));
  }

  override finish(builder: THREE.NodeBuilder): void {
    const { outgoingLight } = builder.context as unknown as { outgoingLight: { rgb: { assign(x: THREE.Node): void } } };
    (diffuseColor.a as unknown as { mulAssign(x: THREE.Node): void }).mulAssign(this.lost.div(this.all.add(0.35)));
    outgoingLight.rgb.assign(diffuseColor.rgb);
  }
}

class VeilMaterial extends THREE.NodeMaterial {
  static override get type(): string {
    return 'FigureVeil';
  }

  constructor() {
    super();
    this.name = 'figure-veil';
    this.lights = true;
    this.transparent = true;
    this.depthWrite = false;
  }

  override setupLightingModel(): THREE.LightingModel {
    return new Shade();
  }
}

/** A value that runs after another without passing it, the same whatever the length of the frame. */
class Follow {
  at = 0;
  private speed = 0;

  constructor(private readonly pace: number) {}

  to(target: number, dt: number): number {
    const off = this.at - target;
    const j = this.speed + off * this.pace;
    const e = Math.exp(-this.pace * dt);
    this.at = target + (off + j * dt) * e;
    this.speed = (this.speed - j * this.pace * dt) * e;
    return this.at;
  }

  rest(): void {
    this.at = this.speed = 0;
  }
}

export interface BreakoutOptions {
  /** Reduced motion: it comes out slowly and stands still, looking ahead. */
  calm?: boolean;
}

/** Somebody who can lean out of a slab. Made at boot, put away until a slab needs it (`Figures`). */
export class Figure {
  readonly mesh: THREE.Mesh;
  /** The shadow it casts on the print behind it, which takes none of its own. */
  readonly veil: THREE.Mesh;
  /** The light of the room it keeps from what is close behind it. */
  readonly gloom: THREE.Mesh;
  /** The ring that runs through the pane when it gives, and again when it closes. */
  readonly wave: THREE.Mesh;
  /** Whose slab it leans out of, null when it is put away. */
  slab: Slab | null = null;
  /** Where its meshes hang: its slab, for a moment longer than it is out of it (the pane still rings). */
  private host: Slab | null = null;

  private readonly now = new Pose();
  private readonly was = new Pose();
  /** lean, relief, roundness, growth of who is in it */
  private readonly shape = four();
  /** axis of the body, neck, half a head, folded up (0) or shown (1) */
  private readonly body = four();
  /** height of the resin of the print, at its lowest and over that */
  private readonly resin = uniform(new THREE.Vector2());
  private readonly portrait = crisp(texture(blank(true)));
  private readonly relief = crisp(texture(blank(false)));
  private readonly rests = [this.portrait.value, this.relief.value] as const;
  private readonly repeat = uniform(new THREE.Vector2(1, 1));
  private readonly offset = uniform(new THREE.Vector2(0, 0));
  private readonly size = uniform(new THREE.Vector2(1040, 1248));
  private readonly faceUv = uniform(new THREE.Vector2(-9, -9));
  private readonly mapped = uniform(0);
  private readonly tint = uniform(new THREE.Color());
  private readonly film = uniform(0.8);
  private readonly inspection = four();
  /** light of the case, dim, the print's own glow, the line of light where it crosses the pane */
  private readonly mood = four();
  /** where the pane gave way, seconds since, how high the ring stands */
  private readonly swell = four();
  private ringing = 0;
  /** share of the face, and of what its outline uncovers, that is new to the history of its pixels while it turns */
  private readonly fresh = uniform(0);
  /** the same of the outline it has left in the print, while it crouches in front of it */
  private readonly vacated = uniform(0);

  private carving: Carving | null = null;
  private readonly look2 = new THREE.Vector2();
  private readonly headX = new Follow(10);
  private readonly headY = new Follow(10);
  private readonly bodyX = new Follow(4.6);
  private readonly bodyY = new Follow(4.6);
  private readonly bend = { from: 0, to: 0, t: 1, s: 1 };
  private readonly leave = { from: 1, t: 0, s: 0 };
  /** Reduced motion. */
  calm = false;
  private age = 0;
  /** 1 out, 0 in: what `back` closes. */
  private gate = 1;
  /** Drawn since the last update: how it stood then is where the motion of this frame starts from. */
  private drawn = false;
  /** Called when it starts to push the pane. */
  heard: ((slab: Slab) => void) | null = null;
  private waited = 0;
  private settled: (() => void)[] = [];

  /** `bends`: the ring bends what is behind the pane (where a copy of the frame can be had). */
  constructor(private readonly home: THREE.Object3D, bends: boolean) {
    const flat = flatSheet();
    const g = new THREE.BufferGeometry();
    const around = new THREE.BufferGeometry();
    for (const [name, data] of Object.entries(flat.attributes)) for (const o of [g, around]) o.setAttribute(name, data);
    for (const name of ['form', 'slope']) {
      const a = new THREE.BufferAttribute(new Float32Array(COUNT * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      around.setAttribute(name, a);
    }
    const index = new THREE.BufferAttribute(flat.index.array.slice(), 1);
    index.setUsage(THREE.DynamicDrawUsage);
    g.setIndex(index);
    around.setIndex(flat.index);
    const part = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material, z: number, order: number): THREE.Mesh => {
      const o = new THREE.Mesh(geometry, material);
      o.name = name;
      o.position.z = z;
      o.renderOrder = order;
      o.frustumCulled = false;
      o.raycast = () => {};
      o.visible = false;
      home.add(o);
      return o;
    };
    this.mesh = part('figure', g, this.print(), 0, 0);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.mesh.onAfterRender = () => {
      this.drawn = true;
    };
    // over the prints, under the web plate between them (which takes its shadows itself)
    this.veil = part('figure-veil', new THREE.PlaneGeometry(WINDOW.w, 1.45), this.cloth(), FACE_Z - 0.0022, 3);
    this.veil.receiveShadow = true;
    // over everything the case has, under nobody
    this.gloom = part('figure-gloom', around, this.dusk(), 0, 3);
    this.wave = part('figure-wave', new THREE.PlaneGeometry(PANE_W, PANE_H), this.ring(bends), GLASS_Z + GLASS_THICKNESS / 2 + 0.0006, 5.5);
  }

  private get parts(): THREE.Mesh[] {
    return [this.mesh, this.veil, this.gloom, this.wave];
  }

  /** Where it should look: x and y of the pointer, -1..1 across the screen. */
  look(x: number, y: number): this {
    this.look2.set(Math.min(1, Math.max(-1, x)), Math.min(1, Math.max(-1, y)));
    return this;
  }

  /**
   * Lean over the side of the frame, `toward` -1 (the slab's left) to 1 (its right), in `seconds`. 0 stands up again.
   * Nobody leans in calm motion.
   */
  lean(toward: number, seconds = 0.6): this {
    if (this.calm) return this;
    this.bend.from = this.leaning;
    this.bend.to = toward;
    this.bend.t = 0;
    this.bend.s = Math.max(0.001, seconds);
    return this;
  }

  /** Back into the print in `seconds`; the pane closes behind it. Resolves once the slab is whole (or it was called out again). */
  back(seconds = 0.24): Promise<void> {
    if (this.body.value.w === 0) this.drop(); // (nobody has moved yet: the picture may not even be here)
    if (!this.slab) return Promise.resolve();
    if (!this.leave.s) {
      this.leave.from = this.gate;
      this.leave.t = 0;
      this.leave.s = Math.max(0.001, seconds);
    }
    return new Promise((resolve) => this.settled.push(resolve));
  }

  /**
   * The point of the room between its eyes: where it is or, given how far it leans (`lean`), where it will be once it is
   * out. Two rivals stand nose to nose when their slabs have moved until these two points nearly touch.
   */
  nose(out: THREE.Vector3, toward?: number): THREE.Vector3 {
    const { slab, now, carved: c } = this;
    if (!c || !slab) return slab ? slab.group.getWorldPosition(out) : out.set(0, 0, 0);
    const will = toward !== undefined;
    const roll = will ? this.bent(toward, c) : now.lean.value.x;
    const y = (c.face - SILL) * (1 + (will ? 1 : now.out.value.y) * c.growth);
    const z = LEAN * c.reach + (will ? this.further(toward, c) : now.lean.value.y) + 0.8 * RELIEF * softened(c.reach);
    out.set(c.axis + y * Math.sin(roll), SILL + y * Math.cos(roll), LIFT + (will ? 1 : now.out.value.x) * z);
    slab.body.updateWorldMatrix(true, false);
    return out.applyMatrix4(slab.body.matrixWorld);
  }

  /** How far past its nose the rest of it comes once it leans to `side`. */
  front(side: 1 | -1): number {
    return this.carved?.front[side > 0 ? 1 : 0] ?? 0;
  }

  /** (asked for before its first frame, it is finished at once) */
  private get carved(): Carving | null {
    return this.carving ?? (this.slab && chisel(this.slab, true));
  }

  /** How far a lean bends it, radians to its right, and how much further out it brings it. */
  private bent(toward: number, c: Carving): number {
    return toward * c.bend;
  }

  private further(toward: number, c: Carving): number {
    return Math.abs(toward) * 0.1 * c.reach;
  }

  /* ── for the pool ───────────────────────────────────────────── */

  get idle(): boolean {
    return !this.host;
  }

  /** Take the place of who is printed in `slab`. */
  enter(slab: Slab, { calm = false }: BreakoutOptions): this {
    this.drop();
    this.slab = this.host = slab;
    this.calm = calm;
    this.age = 0;
    this.gate = 1;
    this.leave.s = 0;
    this.drawn = false;
    this.waited = 0;
    this.body.value.w = 0;
    this.bend.from = this.bend.to = 0;
    this.bend.t = 1;
    this.look2.set(0, 0);
    for (const f of [this.headX, this.headY, this.bodyX, this.bodyY]) f.rest();
    slab.body.add(...this.parts);
    return this;
  }

  /** It was on its way in: out again. */
  stay(): void {
    if (!this.leave.s) return;
    this.leave.s = 0;
    this.age = Math.max(this.age, PRESS + OPEN);
    this.release();
  }

  update(dt: number): void {
    const { host, slab } = this;
    if (!host) return;
    if (!liveSlabs().has(host) || host.standIn) {
      this.drop();
      return;
    }
    const { swell } = this;
    if (this.ringing) {
      swell.value.z += dt;
      swell.value.w = this.ringing * decay(swell.value.z, 3.4);
      if (swell.value.w < 0.02) this.ringing = 0;
    }
    this.wave.visible = this.ringing > 0;
    if (!slab) {
      if (!this.ringing) this.drop();
      return;
    }
    if (!this.dress(slab)) return;
    const { drawn } = this;
    this.drawn = false;
    if (drawn) this.was.copy(this.now);
    if (this.body.value.w === 0) {
      // Folded up, it waits to be drawn once in its new place: only then the renderer knows where it comes from. (When
      // nobody is drawing there is no motion to get wrong.)
      if (!drawn && ++this.waited < 4) return;
      this.pose(0);
      this.was.copy(this.now);
      this.body.value.w = 1;
      this.heard?.(slab);
    } else {
      const before = this.age;
      this.age += dt;
      if (!this.calm && before < PRESS && this.age >= PRESS) this.strike(0.95);
      if (this.leave.s) {
        this.leave.t += dt;
        if (this.leave.t >= this.leave.s) {
          this.close();
          if (!this.calm) this.strike(0.5);
          slab.sweep(0.55, 1.25);
          return;
        }
      }
      this.pose(dt);
    }
    const { x: out } = this.now.out.value;
    slab.figure.value = 1 - ramp(out, 0, 0.05);
    this.veil.visible = this.gloom.visible = out > 0.002;
  }

  /** The pane rings, from the middle of the chest. */
  private strike(how: number): void {
    const { x, y, z } = this.body.value;
    this.swell.value.set(x, y - z, 0, how);
    this.ringing = how;
  }

  /** It is in: the slab is whole again. */
  private close(): void {
    if (!this.slab) return;
    this.slab.figure.value = 1;
    this.slab = null;
    this.carving = null;
    this.mesh.visible = this.veil.visible = this.gloom.visible = false;
    this.body.value.w = 0;
    // the prints die with their slab: nothing here may still point at them
    this.portrait.value = this.rests[0];
    this.relief.value = this.rests[1];
    this.release();
  }

  /** At once: the slab is whole, everything is put away. */
  drop(): void {
    if (!this.host) return;
    this.close();
    this.host = null;
    this.ringing = 0;
    this.wave.visible = false;
    this.home.add(...this.parts);
  }

  private release(): void {
    const waiting = this.settled;
    this.settled = [];
    for (const go of waiting) go();
  }

  private get leaning(): number {
    const { from, to, t, s } = this.bend;
    return lerp(from, to, backOut(t / s, 0.9));
  }

  /** What the slab shows now: its picture (it may have just arrived), its light. False while there is nobody in it. */
  private dress(slab: Slab): boolean {
    const portrait = slab.portraitNode.value;
    // (the texel of a slab without a relief is not filtered: this program has no binding for it)
    const flat = slab.depthNode.value === flatDepthTexture();
    const relief = flat ? this.rests[1] : slab.depthNode.value;
    if (portrait !== this.portrait.value || relief !== this.relief.value) {
      // (nobody said it was coming: two steps at a time)
      const c = chisel(slab) ?? chisel(slab);
      // (a picture that comes later is carved while the one before it still stands)
      if (!c) return this.carving !== null;
      this.mesh.visible = true;
      this.carving = c;
      const g = this.mesh.geometry;
      for (const [name, data] of [['form', c.form], ['slope', c.slope]] as const) {
        const a = g.getAttribute(name) as THREE.BufferAttribute;
        (a.array as Float32Array).set(data);
        a.needsUpdate = true;
      }
      (g.index!.array as Uint16Array).set(c.index);
      g.index!.needsUpdate = true;
      g.setDrawRange(0, c.index.length);
      const ease = softened(c.reach);
      this.shape.value.set(LEAN * c.reach, RELIEF * ease, ROUND * ease, c.growth);
      this.body.value.set(c.axis, c.neck, c.head, this.body.value.w);
      this.resin.value.set(c.low, c.span).multiplyScalar(RESIN_RISE);
      this.portrait.value = portrait;
      this.relief.value = relief;
      this.mapped.value = flat ? 0 : 1;
      const face = portraitFrame(slab.spec.id)?.face;
      if (face) this.faceUv.value.set(face[0], 1 - face[1]);
      else this.faceUv.value.set(-9, -9);
      this.size.value.fromArray(portraitPixels(portrait));
      this.tint.value.set(slab.spec.vfx.primaryColor);
      this.film.value = FILM[slab.spec.rarity];
    }
    this.repeat.value.copy(slab.portraitRepeat.value);
    this.offset.value.copy(slab.portraitOffset.value);
    this.inspection.value.copy(slab.inspectionKey.value);
    const { mood } = this;
    mood.value.x = slab.caseLight.value * Math.min(slab.boost.value, 2) * (1 - slab.dim.value * 0.75);
    mood.value.y = slab.dim.value;
    mood.value.z = slab.portraitGlow.value;
    return true;
  }

  /** Where it stands at its age. */
  private pose(dt: number): void {
    const { age, calm, now, leave } = this;
    const closing = leave.s ? clamp01(leave.t / leave.s) : 0;
    this.gate = leave.s ? leave.from * (1 - easeIn(closing, 1.7)) : Math.min(1, this.gate + dt / 0.3);
    const free = age - PRESS;
    // down to spring, pressed on the pane, then through it and past where it will stay
    const out = calm
      ? easeInOut(ramp(age, 0, 0.7)) * 0.86
      : free < 0
        ? 0.17 * easeOut(age / PRESS)
        : lerp(0.17, 1, backOut(free / OPEN, 1.25));
    const grown = calm ? out : free < 0 ? -0.2 * Math.sin(Math.PI * easeInOut(age / PRESS)) : backOut(ramp(free, 0, OPEN + 0.14), 1.1);
    const breath = calm ? 0 : Math.sin(age * 1.75) * 0.008 * ramp(free, OPEN, OPEN + 1);
    now.out.value.set(
      out * this.gate,
      grown * this.gate ** 1.4,
      calm || free > 0 ? PANE + easeIn(calm ? 1 : free / 0.13) * 1.4 : PANE,
      breath,
    );
    this.mood.value.w = calm || free < 0 ? 0 : closing ? Math.sin(closing * Math.PI) * 0.35 : 0.6 * decay(free, 14);

    this.bend.t = Math.min(this.bend.s, this.bend.t + dt);
    const side = this.leaning * this.gate;

    // the head goes first, the shoulders come after and carry it a little that way
    const hold = this.gate * ramp(free, 0.1, 0.5);
    const { x, y } = this.look2;
    const hx = this.headX.to(calm ? 0 : x, dt);
    const hy = this.headY.to(calm ? 0 : y, dt);
    const bx = this.bodyX.to(calm ? 0 : x, dt);
    const by = this.bodyY.to(calm ? 0 : y, dt);
    const c = this.carving!;
    now.lean.value.set(this.bent(side + bx * 0.2 * hold, c), this.further(side, c), 0, 0);
    const idle = calm ? 0 : hold;
    const bow = calm ? 0 : (1 - easeOut(ramp(free, 0.02, 0.62), 3)) * this.gate;
    const { x: yaw, y: pitch } = now.turn.value;
    now.turn.value.set(
      hx * 0.17 * hold + side * 0.13 + Math.sin(age * 0.83) * 0.014 * idle,
      hy * 0.11 * hold - bow * 0.24 + Math.sin(age * 0.61 + 1) * 0.01 * idle,
      bx * 0.09 * hold + side * 0.06,
      by * 0.05 * hold - bow * 0.06,
    );
    // On the pedestal a face is twenty pixels wide: gathered from many frames while it slowly turns, it would lose its eyes.
    const turning = dt ? Math.hypot(now.turn.value.x - yaw, now.turn.value.y - pitch) / dt : 0;
    this.fresh.value = 0.22 * ramp(turning, 0.02, 0.25);
    this.vacated.value = 0.7 * (1 - ramp(age, 0.25, 0.4));
  }

  /* ── the material ───────────────────────────────────────────── */

  /** A point `p` of the print once the figure stands as `k` says; in w, how hard it presses on the pane. */
  private stand(k: Pose, p: V2, relief: F, rise: F, round: F): V4 {
    const { shape, body } = this;
    const { out, turn, lean } = k;
    const grown = rise.mul(out.y).mul(shape.w).add(1);
    const x = p.x.sub(body.x).mul(grown);
    const y = p.y.sub(SILL).mul(grown).mul(rise.mul(out.w).add(1));
    const base = rise.mul(shape.x.add(lean.y)).mul(out.x);
    const raised = relief.mul(shape.y).add(round.mul(shape.z)).mul(smoothstep(0, 0.32, rise)).mul(out.x).mul(out.w.mul(3).add(1));
    // a turn is made about the plane the outline stands on: the outline stays, the face goes round
    const head = smoothstep(body.y.sub(body.z.mul(0.7)), body.y.add(body.z.mul(0.7)), p.y).mul(rise);
    const yaw = turn.z.mul(rise).add(turn.x.mul(head));
    const pitch = turn.w.mul(rise).add(turn.y.mul(head));
    const x1 = x.mul(cos(yaw)).add(raised.mul(sin(yaw)));
    const z1 = raised.mul(cos(yaw)).sub(x.mul(sin(yaw)));
    const neck = body.y.sub(SILL).mul(out.y.mul(shape.w).add(1));
    const y1 = neck.add(y.sub(neck).mul(cos(pitch))).add(z1.mul(sin(pitch)));
    const z2 = relief.mul(this.resin.y).add(this.resin.x).add(max(base.add(z1.mul(cos(pitch))).sub(y.sub(neck).mul(sin(pitch))), 0));
    const roll = lean.x.mul(rise);
    return vec4(
      body.x.add(x1.mul(cos(roll))).add(y1.mul(sin(roll))),
      y1.mul(cos(roll)).sub(x1.mul(sin(roll))).add(SILL),
      min(z2, out.z).add(LIFT),
      max(z2.sub(out.z), 0),
    ) as unknown as V4;
  }

  private print(): THREE.MeshSSSNodeMaterial {
    const form = attribute('form', 'vec4') as unknown as V4;
    const slope = attribute('slope', 'vec4') as unknown as V4;
    const at = positionGeometry.xy as unknown as V2;
    const facing = varyingProperty('vec3', 'figureFacing') as unknown as V3 & { assign(x: THREE.Node): void };
    const pressed = varyingProperty('float', 'figurePressed') as unknown as F & { assign(x: THREE.Node): void };
    const m = new THREE.MeshSSSNodeMaterial({ roughness: 0.6, metalness: 0 });
    m.name = 'figure';
    m.side = m.shadowSide = THREE.DoubleSide;
    m.positionNode = withBuilder((b) => {
      const shown = this.body.w;
      if (b.needsPreviousData()) positionPrevious.assign(this.stand(this.was, at, form.x, form.y, form.z).xyz.mul(shown));
      const here = this.stand(this.now, at, form.x, form.y, form.z).toVar();
      // The lean and the roundness turn the surface; the relief is left to the map's own normals, which know it better.
      const e = 0.006;
      const right = this.stand(this.now, at.add(vec2(e, 0)), form.x, form.y.add(slope.x.mul(e)), form.z.add(slope.z.mul(e)));
      const up = this.stand(this.now, at.add(vec2(0, e)), form.x, form.y.add(slope.y.mul(e)), form.z.add(slope.w.mul(e)));
      const n = normalize(cross(right.xyz.sub(here.xyz), up.xyz.sub(here.xyz))).toVar();
      facing.assign(n);
      pressed.assign(here.w);
      normalLocal.assign(n);
      return here.xyz.mul(shown);
    })() as V3;

    /* the print's own recipe (`SlabFactory`), on a surface that has left it */
    const w = uv();
    const on = w.sub(0.5).div(1.08).add(0.5).mul(this.repeat).add(this.offset).toVar() as unknown as V2;
    const ink = this.portrait.sample(on).toVar();
    const map = this.relief.sample(on).toVar();
    const inside = step(0, on.x).mul(step(on.x, 1)).mul(step(on.y, 1));
    m.maskNode = ink.a.mul(inside).greaterThan(0.5);

    const rise = varying(form.y) as unknown as F;
    const z = positionLocal.z;
    const away = smoothstep(LAYER_Z + 0.004, GLASS_Z + 0.004, z).toVar();
    const dimmed = float(1).sub(this.mood.y.mul(0.75));
    const pipe = mix(this.tint, vec3(1.0, 0.96, 0.9), 0.3);
    const fp = pixelFootprint(positionLocal);
    const light = printLight(this.inspection);
    const finish = printFinish(ink.rgb, map.rgb, float(1), on.sub(this.faceUv) as unknown as V2, 0.19, fp, this.mapped);
    const ground = normalize(facing).add(vec3(0, 0, 1)).toVar();
    const fine = finish.normal.mul(vec3(-1, -1, 1));
    const shaded = normalize(ground.mul(dot(ground, fine)).div(max(ground.z, 0.05)).sub(fine)).toVar() as unknown as V3;
    const eye = normalize(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.sub(positionLocal)) as unknown as V3;
    const { film, highlight } = foilSpectrum(eye, light, shaded, w.x.mul(185).add(w.y.mul(110)).add(map.b.mul(86)).add(245));
    const lacquer = mix(vec3(1), mix(vec3(1), film, this.film), 0.58).mul(highlight).mul(finish.polish).mul(0.17);

    // sunk under the web plate on the print, in the open out of it; dark where the body goes back into the case
    const side = max(min(w.x, float(1).sub(w.x)), 0).mul(WINDOW.w);
    const top = max(float(1).sub(w.y), 0).mul(WINDOW.h);
    const foot = w.y.mul(WINDOW.h);
    const lip = exp(top.div(-0.034)).mul(0.5).add(exp(side.div(-0.015)).mul(0.34)).add(exp(foot.div(-0.011)).mul(0.24));
    const waist = mix(float(1), smoothstep(0, 0.3, rise).mul(0.2).add(0.8), this.now.out.x.clamp(0, 1));
    const inset = mix(float(1).sub(min(lip, 0.74)), float(1), away).mul(waist).toVar();
    const wash = exp(min(min(side, top), foot).div(-0.05)).mul(float(1).sub(away));
    // skin against a pane
    const flattened = smoothstep(0.012, 0.05, pressed).mul(0.22);
    // the body turns away at its outline: what light the picture has there (a halo left by the cut) goes with it
    const brink = mix(float(1), smoothstep(0.5, 0.96, this.portrait.sample(on).level(float(3)).a).mul(0.6).add(0.4), away);
    const pic = mix(ink.rgb, ink.rgb.mul(0.8).add(vec3(0.2, 0.19, 0.18)), flattened).mul(brink).toVar();
    const glow = this.mood.z;
    const shell = select(frontFacing, float(1), float(0.16));

    const resin = map.b.mul(this.mapped).mul(RESIN_RISE * 100).add(0.105);
    const perMm = this.repeat.div(vec2(WINDOW.w, WINDOW.h).mul(108)) as unknown as V2;
    const pigment = resinReturn(this.portrait, on, this.size.x.mul(perMm.x), perMm, resin, light, finish.macro.mul(this.mapped), pic);
    scatter(m, 'resin', pigment, resin, dimmed.mul(inset));
    m.colorNode = pic.add(lacquer).mul(inset).mul(mix(float(0.3), float(1), min(glow, 1))).mul(dimmed).mul(shell);
    m.normalNode = transformNormalToView(shaded);
    m.roughnessNode = finish.roughness;
    const rim = smoothstep(0.45, 0.9, float(1).sub(shaded.z));
    // the pane, where it is broken through: a hairline round whoever crosses it, bright where it turns to the lamp
    const gap = z.sub(GLASS_Z).abs();
    const turned = dot(normalize(facing.xy.add(1e-4)), normalize(light.xy.add(1e-4))).mul(0.5).add(0.5);
    const crossing = smoothstep(1.7, 0.2, gap.div(max(length(vec2(z.dFdx(), z.dFdy())), 1e-5)).div(pixelScale))
      .mul(turned.mul(turned).mul(0.85).add(0.15))
      .mul(this.mood.w);
    m.emissiveNode = pic
      .mul(inset)
      .mul(glow.mul(away.mul(0.07).add(0.12)).add(max(glow.sub(1), 0).mul(0.45)))
      .mul(dimmed)
      .add(pipe.mul(this.mood.x).mul(rim.mul(0.12).add(wash.mul(0.3))))
      .mul(shell)
      .add(mix(pipe, vec3(1, 0.97, 0.92), 0.55).mul(crossing).mul(1.5));
    // the print takes no shadow from the room: it begins to as it leaves it
    const lit = smoothstep(0.02, 0.3, rise).mul(this.now.out.x.clamp(0, 1));
    m.receivedShadowNode = Fn(([shadow]: [F]) => mix(float(1), shadow, lit.mul(0.8))) as unknown as () => THREE.Node;
    const over = max(output.rgb.sub(0.6), 0).div(0.22);
    m.outputNode = vec4(min(output.rgb, 0.6).add(float(1).sub(exp(over.negate())).mul(0.22)), output.a);
    renews(m, this.fresh.mul(rise.clamp(0, 1)));
    return m;
  }

  private cloth(): THREE.NodeMaterial {
    const m = new VeilMaterial();
    m.colorNode = SOOT;
    m.opacityNode = this.now.out.x.clamp(0, 1).mul(0.92);
    m.receivedShadowNode = Fn(([shadow]: [F]) => max(shadow, DARK)) as unknown as () => THREE.Node;
    // the print under it changed without moving: its old outline would stay a while as a pale line round the empty place
    const at = vec2(positionGeometry.x.div(WINDOW.w), positionGeometry.y.sub(WINDOW.y).div(WINDOW.h)).div(1.08).add(0.5);
    const matte = this.portrait.sample(at.mul(this.repeat).add(this.offset)).bias(float(2.5)).a;
    renews(m, this.vacated.mul(matte.mul(float(1).sub(matte)).mul(4)));
    return m;
  }

  /** The outline, out of focus, laid flat on the case under whoever stands over it. */
  private dusk(): THREE.NodeMaterial {
    const form = attribute('form', 'vec4') as unknown as V4;
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    m.name = 'figure-gloom';
    m.positionNode = Fn(() => {
      const p = this.stand(this.now, positionGeometry.xy as unknown as V2, float(0), form.y, float(0)).toVar();
      return vec3(p.x, p.y.sub(p.z.mul(0.12)), RIM_TOP + 0.001).mul(this.body.w);
    })() as V3;
    const edge = min(min(uv().x.sub(U0), float(U1).sub(uv().x)), float(V1).sub(uv().y));
    m.colorNode = SOOT;
    m.opacityNode = varying(
      smoothstep(0.06, 1, form.w).mul(smoothstep(0, 0.35, form.y)).mul(smoothstep(0, 0.04, edge)).mul(this.now.out.x.clamp(0, 1)).mul(0.62),
    );
    // an outline that stood there for a while, breathing, would leave a hairline of itself in the history of the case
    renews(m, this.fresh.mul(varying(smoothstep(0, 0.2, form.w))));
    return m;
  }

  /** What a stone does to a pond, done to a pane of glass. */
  private ring(bends: boolean): THREE.NodeMaterial {
    const { swell } = this;
    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      premultipliedAlpha: true,
      blending: THREE.NormalBlending,
    });
    m.name = 'figure-wave';
    const p = positionLocal.xy;
    const from = p.sub(swell.xy);
    const far = max(length(from), 1e-4);
    const lag = far.sub(swell.z.mul(RING.pace));
    const train = lag.add(RING.train * 1.3).div(RING.train);
    const rail = min(float(PANE_W / 2).sub(p.x.abs()), float(PANE_H / 2).sub(p.y.abs()));
    const crests = cos(lag.mul((Math.PI * 2) / RING.length)).mul(exp(train.mul(train).negate()));
    const slope = crests.mul(swell.w).mul(smoothstep(0, 0.02, rail));
    const n = normalize(vec3(from.div(far).mul(slope.negate()), 1)).toVar() as unknown as V3;
    const light = printLight(this.inspection);
    const eye = normalize(modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz.sub(positionLocal));
    const half = normalize(light.add(eye));
    const glint = max(dot(n, half), 0).pow(70).sub(max(half.z, 0).pow(70)).max(0);
    const glare = mix(this.tint, vec3(1, 0.96, 0.9), 0.62)
      .mul(slope.abs().mul(0.1).add(glint.mul(0.9)))
      .mul(float(1).sub(this.mood.y.mul(0.75)));
    if (bends) {
      const mask = smoothstep(0.015, 0.09, slope.abs());
      const aside = modelViewMatrix.mul(vec4(n.xy, 0, 0)).xyz.mul(-0.05);
      const clip = cameraProjectionMatrix.mul(vec4(positionView.add(aside), 1));
      const behind = viewportSharedTexture(clip.xy.div(max(clip.w, 1e-6)).mul(vec2(0.5, -0.5)).add(0.5).clamp(0.0005, 0.9995));
      m.outputNode = vec4(behind.rgb.mul(mask).add(glare), mask);
    } else m.outputNode = vec4(glare, 0);
    renews(m, float(0.4));
    return m;
  }
}

/** The pane, as large as the crystal's own faces. */
const PANE_W = 0.92;
const PANE_H = 1.52;
/** Of the ring in it: how fast it runs (units a second), from crest to crest, how many crests go together. */
const RING = { pace: 1.9, length: 0.115, train: 0.085 } as const;

/** How much the film on the lacquer colours a highlight. */
const FILM: Record<Rarity, number> = { common: 0.8, rare: 0.8, epic: 0.8, mythic: 0.24 };

const NOSE = new THREE.Vector3();

/**
 * The people who can be out of their slabs at the same time: the one on the pedestal, the two of a duel. Built at boot
 * with their programs, so that nothing is compiled when the first of them pushes the glass.
 */
export class Figures {
  private readonly all: Figure[];
  /** Who will come out soon, in the order they were announced. */
  private readonly ahead = new Set<Slab>();

  /** `heard` is called the moment somebody starts to push the pane of a slab. */
  constructor(root: THREE.Object3D, count = 3, heard: (slab: Slab) => void = () => {}) {
    const bends = heatHazeEnabled();
    this.all = Array.from({ length: count }, () => {
      const f = new Figure(root, bends);
      f.heard = heard;
      return f;
    });
  }

  /** For the shaders to be built at boot. */
  get meshes(): THREE.Mesh[] {
    return this.all.flatMap((f) => [f.mesh, f.veil, f.gloom, f.wave]);
  }

  /** Somebody will come out of `slab` soon: carve them now, a little every frame, one person at a time. */
  prepare(slab: Slab): void {
    this.ahead.add(slab);
  }

  /** Whoever is printed in `slab` comes out of it. null when all of them are out already. */
  out(slab: Slab, options: BreakoutOptions = {}): Figure | null {
    const here = this.of(slab);
    if (here) {
      here.stay();
      return here;
    }
    return (this.all.find((f) => f.idle) ?? this.all.find((f) => !f.slab))?.enter(slab, options) ?? null;
  }

  /**
   * Two rivals, out already, lean towards each other in `seconds`. Returns how far each slab has to slide meanwhile along
   * the x of the room so that their noses nearly touch over its middle, or their frames, when somebody cannot reach
   * that far. Nobody moves in calm motion.
   */
  face(left: Slab, right: Slab, seconds = 0.6): [number, number] {
    // (hair may cross the rival's, a raised arm has to leave the face in sight)
    const past = Math.max(this.of(left)?.front(1) ?? 0, this.of(right)?.front(-1) ?? 0);
    const apart = Math.min(0.28, Math.max(0.17, (past + 0.1) / 2));
    const slide = (slab: Slab, side: 1 | -1): number => {
      const f = this.of(slab);
      if (!f || f.calm) return 0;
      const { x } = slab.group.position;
      const tip = f.lean(side, seconds).nose(NOSE, side).x - x;
      return Math.max(side * tip + apart, 0.55 * slab.group.scale.x) * -side - x;
    };
    return [slide(left, 1), slide(right, -1)];
  }

  /** Who is out of `slab`, if anybody is. */
  of(slab: Slab): Figure | null {
    return this.all.find((f) => f.slab === slab) ?? null;
  }

  /** Once a frame, before it is drawn. */
  update(dt: number): void {
    if (this.ahead.size) {
      const next = this.ahead.values().next().value!;
      const waits = liveSlabs().has(next) && !chisel(next);
      // (whose picture has not come yet goes to the end of the line)
      if (!waits || !works.has(next.portraitNode.value)) this.ahead.delete(next);
      if (waits) this.ahead.add(next);
    }
    for (const f of this.all) f.update(Math.min(dt, 0.1));
  }

  /** Everybody in, at once. */
  clear(): void {
    this.ahead.clear();
    for (const f of this.all) f.drop();
  }
}
