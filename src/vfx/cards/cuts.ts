import * as THREE from 'three/webgpu';
import type { Rarity } from '../../config/rarity';
import { mulberry32 } from '../../game/pool';
import { FACE_Z, GLASS_Z, slabRimPath } from '../../engine/slabParts';

/**
 * The ways a slab comes apart. A cut takes the outline of the case and divides it into solid pieces, front to back:
 * together they are the slab again, with no gap and no overlap, so a piece that goes back where it was closes the
 * picture exactly. The pieces of one cut are a single mesh (`Double` moves them); each vertex knows its piece.
 *
 * Attributes: `position` the vertex in slab space (what the print is read with), `normal`,
 * `rim` (x, y the outward direction of the edge this triangle leans on, z the distance from it, w 1 where that edge
 * was made by the cut, 0 on the slab's own outline), `shore` (the same of the nearest edge of the outline, whatever
 * the triangle leans on: the frame's border runs on across the joints), `piece` (x the piece, y the side: `Side`).
 */

export type Pt = readonly [number, number];

/** Which side of a piece a face is. */
export const Side = { front: 0, back: 1, outline: 2, cut: 3 } as const;

export interface Piece {
  /** Where its centre rests in slab space (the middle of the thickness). */
  readonly x: number;
  readonly y: number;
  /** Radius of the circle round the centre that holds it. */
  readonly r: number;
  readonly area: number;
  /** 0..1, its own number: the same slab always breaks the same way. */
  readonly seed: number;
  /** Column and row of a tile; ring and spoke of a shard; the number of the chop. */
  readonly i: number;
  readonly j: number;
}

export interface Cut {
  readonly key: string;
  readonly geometry: THREE.BufferGeometry;
  readonly pieces: readonly Piece[];
  /** The fracture lines, each once: x, y of both ends. */
  readonly seams: Float32Array;
}

/** A straight cut across the slab: the points where n·p = c. */
export type Line = readonly [nx: number, ny: number, c: number];

export type CutSpec =
  /** a grid of blocks */
  | { kind: 'tiles'; cols: number; rows: number }
  /** a honeycomb, `size` the radius of a cell */
  | { kind: 'hex'; size: number }
  /** straight chops right across, in any direction; they may cross */
  | { kind: 'chop'; lines: readonly Line[] }
  /** the web of a blow at `at` (slab space): small splinters round it, long ones out to the frame */
  | { kind: 'shards'; at: Pt; spokes: number; seed: number }
  /** the slab whole, `count` times over: decoys and after-images */
  | { kind: 'whole'; count: number };

/** The pieces' front stands where the crystal's face is, their back where the case ends. */
export const FRONT = GLASS_Z;
export const BACK = -FACE_Z;

/** The most pieces a cut may have: what the block of uniforms of a double holds. */
export const MAX_PIECES = 640;

/** The straight line through two points of the slab (its normal to the right of a → b). */
export function lineThrough(a: Pt, b: Pt): Line {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  const nx = dy / l;
  const ny = -dx / l;
  return [nx, ny, nx * a[0] + ny * a[1]];
}

interface Cell {
  /** convex, counter-clockwise */
  poly: Pt[];
  i: number;
  j: number;
}

/** What is left of `poly` on the side n·p ≤ c. */
function clip(poly: readonly Pt[], nx: number, ny: number, c: number): Pt[] {
  const out: Pt[] = [];
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k]!;
    const b = poly[(k + 1) % poly.length]!;
    const da = nx * a[0] + ny * a[1] - c;
    const db = nx * b[0] + ny * b[1] - c;
    if (da <= 0) out.push(a);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

const BIG = 3;
const everything = (): Pt[] => [[-BIG, -BIG], [BIG, -BIG], [BIG, BIG], [-BIG, BIG]];
/** A plate just larger than any slab: a shard at the border need not look for neighbours further out. */
const around = (): Pt[] => [[-0.7, -1], [0.7, -1], [0.7, 1], [-0.7, 1]];

function tiles(cols: number, rows: number): Cell[] {
  const cells: Cell[] = [];
  // the first and the last of each run take whatever stands proud of the plain rectangle (the crown)
  const at = (k: number, n: number, size: number) => (k === 0 ? -BIG : k === n ? BIG : (k / n - 0.5) * size);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const x0 = at(i, cols, 1), x1 = at(i + 1, cols, 1);
    const y0 = at(j, rows, 1.6), y1 = at(j + 1, rows, 1.6);
    cells.push({ poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], i, j });
  }
  return cells;
}

function hexes(size: number): Cell[] {
  const cells: Cell[] = [];
  const w = Math.sqrt(3) * size;
  const h = 1.5 * size;
  const nj = Math.ceil(0.9 / h) + 1;
  const ni = Math.ceil(0.6 / w) + 1;
  for (let j = -nj; j <= nj; j++) for (let i = -ni; i <= ni; i++) {
    const cx = (i + (j & 1 ? 0.5 : 0)) * w;
    const cy = j * h;
    const poly: Pt[] = [];
    for (let k = 0; k < 6; k++) {
      const a = Math.PI / 6 + (k * Math.PI) / 3;
      poly.push([cx + Math.cos(a) * size, cy + Math.sin(a) * size]);
    }
    cells.push({ poly, i: i + ni, j: j + nj });
  }
  return cells;
}

function chops(lines: readonly Line[]): Cell[] {
  let polys: Pt[][] = [everything()];
  for (const [nx, ny, c] of lines) {
    const next: Pt[][] = [];
    for (const p of polys) {
      const a = clip(p, nx, ny, c);
      const b = clip(p, -nx, -ny, -c);
      if (a.length > 2) next.push(a);
      if (b.length > 2) next.push(b);
    }
    polys = next;
  }
  return polys.map((poly, i) => ({ poly, i, j: 0 }));
}

/**
 * Cells nearest to points thrown on widening rings round the blow: the pattern of a point load on a plate, with
 * every shard convex. The rings that fall outside the slab still shape the ones at its border.
 */
function shards(at: Pt, spokes: number, seed: number): Cell[] {
  const rng = mulberry32(seed ^ 0x51ab);
  const sites: { x: number; y: number; i: number; j: number }[] = [{ x: at[0], y: at[1], i: 0, j: 0 }];
  const phase = rng() * Math.PI * 2;
  let r = 0.05;
  for (let ring = 1; r < 2.1; ring++) {
    // each ring straddles the gaps of the one inside, then wanders: spokes that run on but never look ruled
    const n = ring === 1 ? Math.max(5, Math.round(spokes * 0.6)) : spokes;
    for (let k = 0; k < n; k++) {
      const a = phase + ((k + (ring & 1) * 0.5 + (rng() - 0.5) * 0.62) / n) * Math.PI * 2;
      const d = r * (1 + (rng() - 0.5) * 0.34);
      const x = at[0] + Math.cos(a) * d;
      const y = at[1] + Math.sin(a) * d;
      if (Math.abs(x) < 0.72 && Math.abs(y) < 1.05) sites.push({ x, y, i: ring, j: k });
    }
    r *= 1.42 + rng() * 0.12;
  }
  const cells: Cell[] = [];
  const away = new Float64Array(sites.length);
  for (const s of sites) {
    let poly = around();
    sites.forEach((o, k) => {
      away[k] = o === s ? Infinity : Math.hypot(o.x - s.x, o.y - s.y);
    });
    let reach = Infinity;
    // the nearest first: a dozen of them close the cell
    for (;;) {
      let k = 0;
      for (let n = 1; n < away.length; n++) if (away[n]! < away[k]!) k = n;
      const d = away[k]!;
      // a site further than twice the cell's reach cannot touch it
      if (d === Infinity || d > reach * 2) break;
      const o = sites[k]!;
      away[k] = Infinity;
      const nx = (o.x - s.x) / d;
      const ny = (o.y - s.y) / d;
      poly = clip(poly, nx, ny, nx * (o.x + s.x) * 0.5 + ny * (o.y + s.y) * 0.5);
      if (poly.length < 3) break;
      reach = 0;
      for (const p of poly) reach = Math.max(reach, Math.hypot(p[0] - s.x, p[1] - s.y));
    }
    if (poly.length > 2) cells.push({ poly, i: s.i, j: s.j });
  }
  return cells;
}

const outlines = new Map<Rarity, Pt[]>();

function outline(rarity: Rarity): Pt[] {
  let pts = outlines.get(rarity);
  if (pts) return pts;
  const raw = slabRimPath(rarity, 0).getPoints(4);
  if (raw.length > 1 && raw[0]!.distanceToSquared(raw[raw.length - 1]!) < 1e-12) raw.pop();
  pts = raw.map((p): Pt => [p.x, p.y]);
  outlines.set(rarity, pts);
  return pts;
}

/** The nearest edge of the slab's own outline: its outward direction, and how far it is. */
function shoreOf(frame: readonly Pt[], x: number, y: number): [number, number, number] {
  let best = Infinity;
  let nx = 0;
  let ny = 0;
  for (let k = 0; k < frame.length; k++) {
    const a = frame[k]!;
    const b = frame[(k + 1) % frame.length]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const l2 = ex * ex + ey * ey;
    if (l2 < 1e-12) continue;
    const t = Math.min(1, Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey) / l2));
    const dx = x - a[0] - ex * t;
    const dy = y - a[1] - ey * t;
    const d2 = dx * dx + dy * dy;
    if (d2 < best) {
      best = d2;
      const l = Math.sqrt(l2);
      nx = ey / l;
      ny = -ex / l;
    }
  }
  return [nx, ny, Math.sqrt(best)];
}

/** The border of a piece, one entry per edge. */
interface Edge {
  a: Pt;
  b: Pt;
  nx: number;
  ny: number;
  /** made by the cut (false: the slab's own outline) */
  cut: boolean;
}

function edgesOf(poly: readonly Pt[], cell: Cell): Edge[] {
  const planes = poly === cell.poly ? null : cell.poly.map((v, k) => {
    const w = cell.poly[(k + 1) % cell.poly.length]!;
    const l = Math.hypot(w[0] - v[0], w[1] - v[1]) || 1;
    const nx = (w[1] - v[1]) / l;
    const ny = -(w[0] - v[0]) / l;
    return { nx, ny, c: nx * v[0] + ny * v[1] };
  });
  const out: Edge[] = [];
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k]!;
    const b = poly[(k + 1) % poly.length]!;
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (l < 1e-6) continue;
    const cut = !planes || planes.some((h) => Math.abs(h.nx * a[0] + h.ny * a[1] - h.c) < 1e-6 && Math.abs(h.nx * b[0] + h.ny * b[1] - h.c) < 1e-6);
    out.push({ a, b, nx: (b[1] - a[1]) / l, ny: -(b[0] - a[0]) / l, cut });
  }
  return out;
}

/**
 * A chop that runs right across the slab begins and ends on its outline: told only of its two ends, the frame's border
 * would be drawn all along it. In a few steps the distance from the outline rises and falls as it should.
 */
function steps(e: Edge, shore: (p: Pt) => readonly [number, number, number]): Edge[] {
  if (!e.cut || shore(e.a)[2] > 1e-3 || shore(e.b)[2] > 1e-3 || Math.hypot(e.b[0] - e.a[0], e.b[1] - e.a[1]) < 0.06) return [e];
  const at = (t: number): Pt => [e.a[0] + (e.b[0] - e.a[0]) * t, e.a[1] + (e.b[1] - e.a[1]) * t];
  const pts = [e.a, at(0.25), at(0.5), at(0.75), e.b];
  return pts.slice(1).map((b, k) => ({ ...e, a: pts[k]!, b }));
}

function carve(rarity: Rarity, spec: CutSpec, key: string): Cut {
  const frame = outline(rarity);
  const cells: Cell[] = spec.kind === 'tiles' ? tiles(spec.cols, spec.rows)
    : spec.kind === 'hex' ? hexes(spec.size)
      : spec.kind === 'chop' ? chops(spec.lines)
        : spec.kind === 'shards' ? shards(spec.at, spec.spokes, spec.seed)
          : Array.from({ length: spec.count }, (_, i) => ({ poly: everything(), i, j: 0 }));
  const rng = mulberry32(0x9e37 ^ cells.length);
  const pos: number[] = [];
  const nor: number[] = [];
  const rim: number[] = [];
  const shore: number[] = [];
  const own: number[] = [];
  const index: number[] = [];
  const pieces: Piece[] = [];
  const seams: number[] = [];
  const seen = new Set<number>();

  for (const cell of cells) {
    // a cell well inside the frame is a piece as it is, and never sees the slab's own border
    const inner = cell.poly.every((p) => Math.abs(p[0]) < 0.41 && Math.abs(p[1]) < 0.69);
    let poly: Pt[] = inner ? cell.poly : frame;
    for (let k = 0; !inner && k < cell.poly.length && poly.length > 2; k++) {
      const v = cell.poly[k]!;
      const w = cell.poly[(k + 1) % cell.poly.length]!;
      const l = Math.hypot(w[0] - v[0], w[1] - v[1]) || 1;
      const nx = (w[1] - v[1]) / l;
      const ny = -(w[0] - v[0]) / l;
      poly = clip(poly, nx, ny, nx * v[0] + ny * v[1]);
    }
    if (poly.length < 3) continue;
    let area = 0;
    let cx = 0;
    let cy = 0;
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k]!;
      const q = poly[(k + 1) % poly.length]!;
      const cr = p[0] * q[1] - q[0] * p[1];
      area += cr;
      cx += (p[0] + q[0]) * cr;
      cy += (p[1] + q[1]) * cr;
    }
    if (area < 2e-5) continue;
    if (pieces.length === MAX_PIECES) {
      console.warn('[cuts] too many pieces', key);
      break;
    }
    cx /= 3 * area;
    cy /= 3 * area;
    let r = 0;
    for (const p of poly) r = Math.max(r, Math.hypot(p[0] - cx, p[1] - cy));
    const id = pieces.length;
    pieces.push({ x: cx, y: cy, r, area: area / 2, seed: rng(), i: cell.i, j: cell.j });

    const middle: Pt = [cx, cy];
    const known = new Map<Pt, [number, number, number]>();
    const far = (at: Pt): [number, number, number] => {
      let s = known.get(at);
      if (!s) known.set(at, (s = shoreOf(frame, at[0], at[1])));
      return s;
    };
    const put = ([x, y]: Pt, z: number, n: Pt | null, nz: number, e: Edge, d: number, side: number, from: Pt | null = null): number => {
      pos.push(x, y, z);
      nor.push(n ? n[0] : 0, n ? n[1] : 0, nz);
      rim.push(e.nx, e.ny, d, e.cut ? 1 : 0);
      const s = e.cut && from && !inner ? far(from) : null;
      if (s) shore.push(s[0], s[1], s[2]);
      else if (e.cut) shore.push(0, 0, 1);
      else shore.push(e.nx, e.ny, d);
      own.push(id, side);
      return pos.length / 3 - 1;
    };
    const edges = edgesOf(poly, cell);
    for (const e of inner ? edges : edges.flatMap((whole) => steps(whole, far))) {
      const { a, b } = e;
      // each face is a fan round the centre: every triangle leans on one edge and knows how far it is
      const height = Math.max(0, e.nx * (a[0] - cx) + e.ny * (a[1] - cy));
      const f0 = put(middle, FRONT, null, 1, e, height, Side.front, middle);
      const f1 = put(a, FRONT, null, 1, e, 0, Side.front, a);
      const f2 = put(b, FRONT, null, 1, e, 0, Side.front, b);
      const b0 = put(middle, BACK, null, -1, e, height, Side.back, middle);
      const b1 = put(a, BACK, null, -1, e, 0, Side.back, a);
      const b2 = put(b, BACK, null, -1, e, 0, Side.back, b);
      index.push(f0, f1, f2, b0, b2, b1);
      const n: Pt = [e.nx, e.ny];
      const side = e.cut ? Side.cut : Side.outline;
      const w0 = put(a, BACK, n, 0, e, FRONT - BACK, side);
      const w1 = put(b, BACK, n, 0, e, FRONT - BACK, side);
      const w2 = put(b, FRONT, n, 0, e, 0, side);
      const w3 = put(a, FRONT, n, 0, e, 0, side);
      index.push(w0, w1, w2, w0, w2, w3);
    }
    for (const { a, b, cut } of edges) {
      if (!cut) continue;
      const where = Math.round((a[0] + b[0]) * 4096) * 65536 + Math.round((a[1] + b[1]) * 4096);
      if (seen.has(where)) continue;
      seen.add(where);
      seams.push(a[0], a[1], b[0], b[1]);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('rim', new THREE.Float32BufferAttribute(rim, 4));
  geometry.setAttribute('shore', new THREE.Float32BufferAttribute(shore, 3));
  geometry.setAttribute('piece', new THREE.Float32BufferAttribute(own, 2));
  geometry.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(index, 1) : new THREE.Uint16BufferAttribute(index, 1));
  // the pieces fly all over the room: the mesh is never culled, the sphere only keeps three from measuring it
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);
  geometry.name = 'cut:' + key;
  return { key, geometry, pieces, seams: Float32Array.from(seams) };
}

const KEEP = 14;
const cache = new Map<string, Cut>();
const held = new Map<string, number>();

export function cutKey(rarity: Rarity, spec: CutSpec): string {
  return rarity + JSON.stringify(spec);
}

/** The pieces of a slab of this rarity under this cut (carved once, the last few kept). */
export function cutOf(rarity: Rarity, spec: CutSpec): Cut {
  const key = cutKey(rarity, spec);
  let cut = cache.get(key);
  if (cut) cache.delete(key);
  else cut = carve(rarity, spec, key);
  cache.set(key, cut);
  if (cache.size > KEEP) {
    for (const [k, old] of cache) {
      if (cache.size <= KEEP) break;
      if (held.get(k)) continue;
      cache.delete(k);
      old.geometry.dispose();
    }
  }
  return cut;
}

/** A cut in use is never thrown away: `hold` when a double wears it, `letGo` when it takes it off. */
export function hold(cut: Cut): void {
  held.set(cut.key, (held.get(cut.key) ?? 0) + 1);
}

export function letGo(cut: Cut): void {
  const n = (held.get(cut.key) ?? 1) - 1;
  if (n > 0) held.set(cut.key, n);
  else held.delete(cut.key);
}
