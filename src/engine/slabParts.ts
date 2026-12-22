import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { RARITY, type Rarity } from '../config/rarity';
import { SLAB } from './layout';
import { STAT_KEYS } from '../config/categories';
import { BRUSH_SHEAR, NAMEPLATE, REVERSE, STAT_STRIP, statCell, traceInsert } from './slabDesign';

/**
 * Geometry of the collector slab, one build per rarity.
 *
 * Front stack, as heights above the slab centre (z, 1 unit ≈ 10 cm). The glass and the rim keep the heights the
 * entrance VFX were authored against (they lay overlays 14–30 mm in front of the face); the depth comes from
 * sinking the printed field (portrait / plaque / stats) `FIELD_DEPTH` below the face, behind a chamfered web plate:
 *
 *   bezel lip ...... FACE_Z + 0.0181   raised bead round the crystal's opening
 *   rim cap ........ FACE_Z + 0.0155   outer vault rim (stepped, chamfered, graduated)
 *   glass .......... FACE_Z + 0.0159   polished front of the crystal
 *   light pipe ..... FACE_Z + 0.0048   hairline of case light on the gasket's inner edge
 *   gasket ......... FACE_Z + 0.0045   dark rubber ledge the crystal rests on
 *   web plate ...... FACE_Z − 0.0015   chamfered bars between the three printed zones
 *   printed field .. Z_F + 0.0018      portrait, plaque, stats strip
 *   block face ..... Z_F               = FACE_Z − FIELD_DEPTH
 *
 * Rarity changes the silhouette (rounded / bladed / art-deco stepped corners, and a crown rising out of the top
 * edge), the frame section and the corner ornaments, which grow out of the frame with a metal inlay on top: bronze
 * brackets, steel blades with set stones, gilt art-deco corners; brilliant-cut stones in (milgrain) bezels.
 */

export const W = SLAB.W;
export const H = SLAB.H;
export const D = SLAB.D;
export const FACE_Z = D / 2;
export const BACK_Z = -FACE_Z - 0.0012;
export const BACK_W = W - 0.11;
export const BACK_H = H - 0.11;
/** Mill the reverse into the core to accommodate a deep relief without
 * raising its nose or wing tips above the case's rear bearing surfaces. */
export const DIE_RECESS = 0.021;
export const FIELD_DEPTH = 0.014;
export const Z_F = FACE_Z - FIELD_DEPTH;
export const LAYER_Z = Z_F + 0.0018;
export const PLATE_TOP = FACE_Z - 0.0015;
export const RIM_TOP = FACE_Z + 0.0155;
export const GLASS_Z = FACE_Z + 0.0095;
// The rear plane is at -GLASS_BEVEL in pane space.
export const GLASS_THICKNESS = 0.01;
export const GLASS_BEVEL = 0.0036;

export const WINDOW = { w: 0.88, h: 1.03, y: -0.085 };
/** Maximum cast resin height. The carrier keeps a flat margin under the clips. */
export const RESIN_RISE = 0.0092;
export const PLAQUE = { w: 0.88, h: 0.258, y: 0.592 };
export const FOOTER = { w: 0.88, h: 0.104, y: -0.672 };

/* ── corner styles ──────────────────────────────────────────────────────── */
type Corner = { kind: 'round'; r: number } | { kind: 'cut'; c: number } | { kind: 'step'; c: number };

const CORNER: Record<Rarity, Corner> = {
  common: { kind: 'round', r: 0.064 },
  rare: { kind: 'round', r: 0.04 },
  epic: { kind: 'cut', c: 0.09 },
  mythic: { kind: 'step', c: 0.075 },
};

/** How far the corners of a rarity step in (0: they do not). */
export const cornerStep = (rarity: Rarity): number => (CORNER[rarity].kind === 'step' ? CORNER[rarity].c : 0);

/**
 * Crown of the silhouette: the top edge of the frame (and of the rim, the rim line and the rear rim that follow it)
 * rises in an ogee to a low dome. It is the frame itself, same material and same bevel, so nothing is set on it.
 */
type Crest = { half: number; flat: number; rise: number; dome: number; cut: 'ogee' | 'blade' | 'pediment' };

type CutCrest = Crest & { segments: number };

const CREST: Record<Rarity, Crest | null> = {
  common: null,
  rare: { half: 0.15, flat: 0.055, rise: 0.012, dome: 0.003, cut: 'ogee' },
  epic: { half: 0.18, flat: 0.06, rise: 0.016, dome: 0.004, cut: 'blade' },
  mythic: { half: 0.2, flat: 0.08, rise: 0.021, dome: 0.004, cut: 'pediment' },
};

/**
 * Tessellation of the slab set. 'fine' (the ULTRA graphics mode) rounds every bevel, arc, crest and turned part
 * with two to three times the segments, so silhouettes and highlights stay smooth with a slab held up to the lens;
 * edges that are facets by design (the steel slab's single chamfer, the brilliant-cut stones) keep their cut.
 * Both sets are cached: switching back and forth only swaps buffers.
 */
export type SlabDetail = 'standard' | 'fine';
let DETAIL: SlabDetail = 'standard';

export function setSlabDetail(detail: SlabDetail): void {
  DETAIL = detail;
}

export function getSlabDetail(): SlabDetail {
  return DETAIL;
}

/** An explicit profile also lets a background build prepare a different level from the one on screen. */
function profile(fine: boolean) {
  return {
    fine,
    seg: (standard: number, extra: number) => fine ? extra : standard,
    // Preserve single-chamfer edges even on the fine set.
    bevelSegs: (n: number) => fine && n >= 2 ? n * 2 + 1 : n,
  };
}
type Profile = ReturnType<typeof profile>;
const PROFILES = { standard: profile(false), fine: profile(true) };

/** Height of the crest above the straight top edge at `x`, also used for the VFX track. */
function crestRise(c: Crest | null, x: number): number {
  if (!c) return 0;
  const ax = Math.abs(x);
  if (ax >= c.half) return 0;
  if (c.cut === 'blade') return ax < c.flat
    ? c.rise + c.dome * (1 - ax / c.flat)
    : c.rise * (c.half - ax) / (c.half - c.flat);
  if (ax <= c.flat) {
    const q = 1 - (ax / c.flat) ** 2;
    return c.rise + c.dome * q * q;
  }
  const t = (c.half - ax) / (c.half - c.flat);
  if (c.cut === 'pediment') return c.rise * (Math.min(1, t * 3) + Math.max(0, t * 3 - 2)) / 2;
  return c.rise * t * t * (3 - 2 * t);
}

/** The same corner for an outline pulled inward by `d` on every side (keeps concentric outlines concentric). */
function inset(k: Corner, d: number): Corner {
  switch (k.kind) {
    case 'round':
      return { kind: 'round', r: Math.max(0.008, k.r - d) };
    case 'cut':
      return { kind: 'cut', c: Math.max(0.012, k.c - d * 0.586) };
    default:
      // Move the returns of the stair as well. Subtracting the full inset
      // leaves them at a constant x or y and collapses the flat bands.
      return { kind: 'step', c: Math.max(0.02, k.c - d * 0.62) };
  }
}

/** Traces a w × h outline (counter-clockwise) with the given corner style into `p`. */
function trace(p: THREE.Path, w: number, h: number, k: Corner, cx = 0, cy = 0, crest: CutCrest | null = null): void {
  const x0 = cx - w / 2;
  const x1 = cx + w / 2;
  const y0 = cy - h / 2;
  const y1 = cy + h / 2;
  const L = k.kind === 'round' ? k.r : k.c;
  const s = k.kind === 'step' ? k.c / 2 : 0;
  // corner at O, arriving along e1 (towards O), leaving along e2 (away from O)
  const corner = (ox: number, oy: number, e1x: number, e1y: number, e2x: number, e2y: number): void => {
    if (k.kind === 'round') {
      p.quadraticCurveTo(ox, oy, ox + e2x * L, oy + e2y * L);
    } else if (k.kind === 'cut') {
      p.lineTo(ox + e2x * L, oy + e2y * L);
    } else {
      p.lineTo(ox - e1x * L + e2x * s, oy - e1y * L + e2y * s);
      p.lineTo(ox - e1x * s + e2x * s, oy - e1y * s + e2y * s);
      p.lineTo(ox - e1x * s + e2x * L, oy - e1y * s + e2y * L);
      p.lineTo(ox + e2x * L, oy + e2y * L);
    }
  };
  p.moveTo(x0 + L, y0);
  p.lineTo(x1 - L, y0);
  corner(x1, y0, 1, 0, 0, 1);
  p.lineTo(x1, y1 - L);
  corner(x1, y1, 0, 1, -1, 0);
  if (crest) {
    const n = crest.segments;
    for (let i = 0; i <= n; i++) {
      const x = crest.half - (2 * crest.half * i) / n;
      p.lineTo(cx + x, y1 + crestRise(crest, x));
    }
  }
  p.lineTo(x0 + L, y1);
  corner(x0, y1, -1, 0, 0, -1);
  p.lineTo(x0, y0 + L);
  corner(x0, y0, 0, -1, 1, 0);
}

function shapeOf(w: number, h: number, k: Corner, crest: CutCrest | null = null): THREE.Shape {
  const s = new THREE.Shape();
  trace(s, w, h, k, 0, 0, crest);
  return s;
}

/** Path down the middle of the metal rim, including the actual corner cuts and crest. */
export function slabRimPath(rarity: Rarity, border = 0.021): THREE.Path {
  const c = CREST[rarity];
  return shapeOf(W - border * 2, H - border * 2, inset(CORNER[rarity], border), c && { ...c, segments: 24 });
}

function holeOf(w: number, h: number, cy: number, r = 0.012): THREE.Path {
  const p = new THREE.Path();
  trace(p, w, h, { kind: 'round', r }, 0, cy);
  return p;
}

/* ── extrusion helpers ──────────────────────────────────────────────────── */
/** Strips a geometry down to { position, normal, uv } so everything merges. */
function clean(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(out.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') out.deleteAttribute(name);
  }
  out.clearGroups();
  return out;
}

/**
 * Extrudes `shape` so its straight section runs from `base` to `top − bt` and its cap ends at `top`.
 * The back bevel (z < base) is meant to sink into whatever the layer stands on. `bs` is how far the bevel
 * grows the outline at the straight section: outer edges chamfer inwards going up, holes widen going up.
 */
function layer(cut: Profile, shape: THREE.Shape, base: number, top: number, bt: number, bs: number, segs: number, crease: number): THREE.BufferGeometry {
  const depth = Math.max(0.0004, top - base - bt);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bt,
    bevelSize: bs,
    bevelSegments: cut.bevelSegs(segs),
    curveSegments: cut.seg(6, 14),
  });
  g.translate(0, 0, base);
  const creased = toCreasedNormals(g, crease);
  g.dispose();
  const out = clean(creased);
  creased.dispose();
  return out;
}

/** A solid button ending at radius zero. Keep a single fan at the pole:
 * the other triangle of each final quad would have two identical vertices. */
function solidButton(profile: THREE.Vector2[], segments: number): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile, segments);
  const indices: number[] = [];
  const n = profile.length;
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < n - 1; j++) {
      const a = i * n + j;
      indices.push(a, a + n, a + 1);
      if (j < n - 2) indices.push(a + n + 1, a + 1, a + n);
    }
  }
  return g.setIndex(indices);
}

/** Domed rivet / boss, facing +z (front) or −z. */
function rivet(cut: Profile, x: number, y: number, z: number, r: number, face: 1 | -1 = 1, hMul = 0.55): THREE.BufferGeometry {
  const dome = [
    new THREE.Vector2(r, 0),
    new THREE.Vector2(r * 0.92, r * hMul * 0.55),
    new THREE.Vector2(r * 0.6, r * hMul * 0.93),
    new THREE.Vector2(0, r * hMul),
  ];
  // fine: the dome is a spline through the same four points instead of three flat bands
  const small = r < 0.006;
  const prof = [new THREE.Vector2(r, -0.004), ...(cut.fine ? new THREE.SplineCurve(dome).getPoints(small ? 6 : 9) : dome)];
  const g = solidButton(prof, small ? cut.seg(10, 20) : cut.seg(16, 32));
  g.rotateX((face * Math.PI) / 2);
  g.translate(x, y, z);
  const out = clean(g);
  g.dispose();
  return out;
}

function merged(parts: THREE.BufferGeometry[]): THREE.BufferGeometry | null {
  if (!parts.length) return null;
  const m = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!m) return null;
  const out = mergeVertices(m, 1e-5);
  m.dispose();
  return out;
}

/* ── geometry sets ──────────────────────────────────────────────────────── */
export interface SlabGeometry<G = THREE.BufferGeometry> {
  /** Monolith, rims, web plate, flank rails and all ornaments in the same frame metal. */
  frame: G;
  /** dark rubber ledge between the web plate and the crystal */
  gasket: G;
  /** Contrasting metal on the front, the grip and the medallion. */
  trim: G;
  /** emissive stones (prism crest, gold bosses), or null */
  gems: G | null;
  /** brass pin heads (4 front, 4 back) */
  fasteners: G;
  rimLine: G;
  /** light pipe: a hairline ring on the gasket's inner edge, under the crystal (the case's own light) */
  pipe: G;
  glass: G;
  /** Raised name, grade and stat inserts. Positions are local to each opening. */
  plaque: G;
  footer: G;
  /** y of the top of the highest ornament (bounding helpers) */
  crestTop: number;
}

/** The worker and the renderer must agree on every part, including optional ornaments. */
export function mapSlabGeometry<A, B>(set: SlabGeometry<A>, convert: (part: A) => B): SlabGeometry<B> {
  return {
    frame: convert(set.frame),
    gasket: convert(set.gasket),
    trim: convert(set.trim),
    gems: set.gems === null ? null : convert(set.gems),
    fasteners: convert(set.fasteners),
    rimLine: convert(set.rimLine),
    pipe: convert(set.pipe),
    glass: convert(set.glass),
    plaque: convert(set.plaque),
    footer: convert(set.footer),
    crestTop: set.crestTop,
  };
}

export interface SharedGeometry {
  backing: THREE.BufferGeometry;
  window: THREE.BufferGeometry;
  heldWindow: THREE.BufferGeometry;
}

let SHARED: SharedGeometry | null = null;
const SETS: Record<SlabDetail, Map<Rarity, SlabGeometry>> = { standard: new Map(), fine: new Map() };

export function sharedGeometry(): SharedGeometry {
  if (SHARED) return SHARED;
  SHARED = {
    backing: new THREE.PlaneGeometry(W - 0.1, H - 0.1),
    window: new THREE.PlaneGeometry(WINDOW.w, WINDOW.h, 16, 20),
    heldWindow: new THREE.PlaneGeometry(WINDOW.w, WINDOW.h, 80, 96),
  };
  return SHARED;
}

export function hasSlabGeometry(detail: SlabDetail, rarity: Rarity): boolean {
  return SETS[detail].has(rarity);
}

/** A slab created while the worker was running may already own this set. Keep its references stable. */
export function storeSlabGeometry(detail: SlabDetail, rarity: Rarity, set: SlabGeometry): void {
  if (!SETS[detail].has(rarity)) SETS[detail].set(rarity, set);
}

export function slabGeometry(rarity: Rarity, detail: SlabDetail = DETAIL): SlabGeometry {
  const hit = SETS[detail].get(rarity);
  if (hit) return hit;
  const set = build(rarity, PROFILES[detail]);
  SETS[detail].set(rarity, set);
  return set;
}

type Section = readonly [inset: number, height: number][];

/**
 * Cut a narrow V groove into the upper face of the crystal, returning to a
 * flat optical window. The crystal stays one continuous manifold. A pair of
 * opposed facets reflect opposite sides of the room and have different paths
 * through the glass. The label and the strip remain under the uncut face.
 */
function lensCut(
  cut: Profile, corner: Corner, outer: THREE.Vector2[], start: number, z: number, pos: number[], idx: number[],
): void {
  const k: Corner = corner.kind === 'round'
    ? { kind: 'round', r: corner.r > 0.05 ? 0.029 : 0.054 }
    : { kind: corner.kind, c: corner.kind === 'step' ? 0.041 : 0.053 };
  const stations: Section = [[0.0058, 0], [0.0092, 0.0032], [0.01, 0.0032], [0.0165, 0]];
  let prev = start;
  for (const [j, [d, depth]] of stations.entries()) {
    const path = new THREE.Path();
    trace(path, WINDOW.w - 2 * d, WINDOW.h - 2 * d, inset(k, d), 0, WINDOW.y);
    const plan = path.getPoints(cut.seg(7, 16));
    if (plan[0]!.distanceToSquared(plan[plan.length - 1]!) < 1e-14) plan.pop();
    const at = pos.length / 3;
    for (const v of plan) pos.push(v.x, v.y, z - depth);
    if (j === 0) {
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(outer, [plan])) idx.push(start + a!, start + b!, start + c!);
    } else {
      for (let i = 0; i < plan.length; i++) {
        const next = (i + 1) % plan.length;
        idx.push(prev + i, prev + next, at + next, prev + i, at + next, at + i);
      }
    }
    if (j === stations.length - 1) {
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(plan, [])) idx.push(at + a!, at + b!, at + c!);
    }
    prev = at;
  }
}

/**
 * Sweep a cutter around the case. Each station is a complete outline at a
 * different depth. Sharing the same stations at every corner keeps the grazing
 * highlights continuous, including where a ridge runs up the crown. Unlike a
 * stack of extrusions, this has no overlapping faces or concealed end caps.
 */
function turnedShell(
  cut: Profile, k: Corner, crest: CutCrest | null, section: Section, crease: number, crystal = false,
): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  let count = 0;
  for (const [j, [d, z]] of section.entries()) {
    // Drop the crown at the level of the glass seat, on both sides.
    const gain = Math.max(0, Math.min(1, (0.05 - d) / 0.023));
    const rise = crest && { ...crest, rise: crest.rise * gain, dome: crest.dome * gain };
    const plan = shapeOf(W - 2 * d, H - 2 * d, inset(k, d), rise).getPoints(cut.seg(7, 16));
    // trace() can end on the starting point at a rounded corner.
    if (plan.length > 1 && plan[0]!.distanceToSquared(plan[plan.length - 1]!) < 1e-14) plan.pop();
    if (j === 0) count = plan.length;
    else if (count !== plan.length) throw new Error('Unmatched case contours');
    for (const p of plan) pos.push(p.x, p.y, z);
    const start = j * count;
    if (j) {
      for (let i = 0; i < count; i++) {
        const a = start + i;
        const b = start + (i + 1) % count;
        idx.push(a - count, b - count, b, a - count, b, a);
      }
    }
    if (crystal && !j) {
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(plan, [])) idx.push(start + a!, start + c!, start + b!);
    }
    if (crystal && j === section.length - 1) lensCut(cut, k, plan, start, z, pos, idx);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2));
  geo.setIndex(idx);
  const shaded = toCreasedNormals(geo, crease);
  geo.dispose();
  return shaded;
}

/** Outside section, beginning inside the rear recess and finishing under the crystal.
 * Three different cuts meet on the flank – the back, a recessed grip and the front
 * retaining ring. The middle of the back rail is sunk to take the enamel band. */
function caseSection(rarity: Rarity): Section {
  const top = rarityRimTop(rarity);
  const shoulders: Record<Rarity, Section> = {
    common: [[0.008, -0.07], [0.004, -0.069], [0.001, -0.066], [0, -0.062]],
    rare: [[0.01, -0.07], [0.006, -0.069], [0.001, -0.064], [0, -0.061]],
    epic: [[0.012, -0.07], [0, -0.058]],
    mythic: [[0.01, -0.07], [0.006, -0.067], [0.006, -0.063], [0.002, -0.063], [0, -0.061]],
  };
  return [
    [0.057, -0.044], [0.057, -0.0625], [0.054, -0.0665], [0.049, -0.0665],
    [0.045, -0.07], [0.038, -0.07], [0.034, -0.067], [0.017, -0.067], [0.014, -0.07],
    ...shoulders[rarity],
    [0, -0.043], [0.003, -0.04], [0.003, -0.034], [0.008, -0.029],
    [0.008, 0.029], [0.003, 0.034], [0.003, 0.04], [0, 0.043],
    [0, top - 0.009], [0.002, top - 0.004], [0.006, top], [0.012, top],
    [0.016, top - 0.003], [0.026, top - 0.003], [0.03, top],
    [0.039, top], [0.043, top + 0.0026], [0.047, top + 0.0026],
    [0.05, top - 0.0007], [0.05, Z_F - 0.004], [0.056, Z_F - 0.009],
  ];
}

/** The grade and the two rings of the rear seal are turned from the same
 * alloy. Match their pitch to the print on the plane immediately below. */
function dialRing(cut: Profile, ring: 'grade' | 'inner' | 'outer'): THREE.BufferGeometry {
  const front = ring === 'grade';
  const sx = front ? PLAQUE.w / NAMEPLATE.w : BACK_W / REVERSE.w;
  const sy = front ? PLAQUE.h / NAMEPLATE.h : BACK_H / REVERSE.h;
  const r = front ? NAMEPLATE.dialRadius : REVERSE[ring];
  const points: Section = front
    ? [[-5, -1], [-5, 4], [-3, 7], [0, 7], [3, 5], [6, 1], [6, -1]]
    : ring === 'outer'
      ? [[-6, -1], [-6, 2], [-3, 5], [0, 5], [3, 3], [3, -1]]
      : [[-5, -1], [-5, 2], [-2, 4], [1, 4], [3, 2], [3, -1]];
  const profile = points.map(([d, z]) => new THREE.Vector2((r + d) * sx, z * sx));
  const metal = new THREE.LatheGeometry(profile.reverse(), front ? cut.seg(72, 144) : cut.seg(112, 224));
  metal.rotateX(front ? Math.PI / 2 : -Math.PI / 2);
  metal.scale(1, sy / sx, 1);
  if (front) metal.translate((NAMEPLATE.dialX - NAMEPLATE.w / 2) * sx,
    PLAQUE.y + (NAMEPLATE.h / 2 - NAMEPLATE.dialY) * sy, LAYER_Z);
  else metal.translate(0, (REVERSE.h / 2 - REVERSE.cy) * sy, BACK_Z);
  const out = clean(metal);
  metal.dispose();
  return out;
}

/** Flank engraving: tapered end guards and a centre grip, down in the case
 * waist. Everything is under the lip, even on the Epic's single-plane bevel. */
function grips(cut: Profile, rarity: Rarity, trim: THREE.BufferGeometry[], dark: THREE.BufferGeometry[]): void {
  for (const sx of [-1, 1]) {
    const mount = (g: THREE.BufferGeometry) => g.rotateY(sx * Math.PI / 2).translate(sx * W * 0.5, 0, 0);
    const seat = shapeOf(0.048, 1.306, { kind: 'cut', c: 0.014 });
    dark.push(mount(layer(cut, seat, -0.009, -0.0058, 0.001, 0.001, 1, 0.4)));
    const ridges = { common: 5, rare: 7, epic: 3, mythic: 6 }[rarity];
    const raised = (pts: [number, number][]) => {
      trim.push(mount(layer(cut, shapeFrom(pts), -0.0061, 0.0018, 0.0016, 0.0012, 1, 0.4)));
    };
    for (const sy of [-1, 1]) {
      const point = (x: number, y: number): [number, number] => [x, sy * y];
      for (const s of [-1, 1]) {
        raised([point(s * 0.007, 0.269), point(s * 0.019, 0.247), point(s * 0.019, 0.61), point(s * 0.007, 0.628)]);
      }
      for (let i = 0; i < ridges; i++) {
        const y = 0.05 + 0.176 * i / ridges;
        const h = 0.083 / ridges;
        const corner = rarity === 'epic' ? 0.026 : rarity === 'rare' ? 0.011 : rarity === 'mythic' ? 0.017 : 0;
        const w = rarity === 'mythic' ? 0.019 - (i % 3) * 0.003 : 0.018;
        const lower = corner ? [point(0, y + corner)] : [];
        const upper = corner ? [point(0, y + h + corner)] : [];
        raised([point(-w, y), ...lower, point(w, y), point(w, y + h), ...upper, point(-w, y + h)]);
      }
    }
    raised([[-0.017, 0], [0, -0.032], [0.017, 0], [0, 0.032]]);
  }
}

/** The shallow rear hardware is flush with the pins: the case still rests flat on the docks. */
function rearHardware(cut: Profile, rarity: Rarity, crest: CutCrest | null, trim: THREE.BufferGeometry[], dark: THREE.BufferGeometry[]): void {
  const corner = CORNER[rarity];
  dark.push(turnedShell(cut, corner, crest, [[0.0338, -0.0676], [0.0172, -0.0676]], 0.52));
  trim.push(turnedShell(cut, corner, crest, [
    [0.047, -0.067], [0.044, -0.0708], [0.041, -0.0708], [0.039, -0.069],
  ], 0.32));
  trim.push(dialRing(cut, 'outer'), dialRing(cut, 'inner'));

  // Return the corners down the back, inside the outline of each casting. The
  // facets get wider on the diagonal corners where the screw has moved inward.
  const rivetPlate: Record<Rarity, [number, number][]> = {
    common: [[0.016, 0.052], [0.052, 0.016], [0.123, 0.016], [0.102, 0.033], [0.055, 0.033],
      [0.033, 0.055], [0.033, 0.102], [0.016, 0.123]],
    rare: [[0.013, 0.036], [0.036, 0.013], [0.194, 0.013], [0.17, 0.036], [0.083, 0.036],
      [0.036, 0.083], [0.036, 0.17], [0.013, 0.194]],
    epic: [[0.014, 0.165], [0.014, 0.106], [0.106, 0.014], [0.165, 0.014],
      [0.11, 0.038], [0.038, 0.11]],
    mythic: [[0.013, 0.081], [0.046, 0.081], [0.046, 0.046], [0.081, 0.046], [0.081, 0.013],
      [0.218, 0.013], [0.197, 0.034], [0.12, 0.034], [0.12, 0.058], [0.058, 0.058],
      [0.058, 0.12], [0.034, 0.12], [0.034, 0.197], [0.013, 0.218]],
  };
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const points = rivetPlate[rarity].map(([x, y]): [number, number] => [sx * (W / 2 - x), sy * (H / 2 - y)]);
      const clip = layer(cut, shapeFrom(points), FACE_Z + 0.006, FACE_Z + 0.0106, 0.0016, 0.0013, 1, 0.5);
      trim.push(clip.rotateY(Math.PI));
    }
  }
}

/** Four retainers grip the tips of the print. Their seating
 * plates tuck under the web; even the highest polished facet clears the glass. */
function windowClips(cut: Profile, rarity: Rarity, trim: THREE.BufferGeometry[], dark: THREE.BufferGeometry[]): void {
  // One quadrant in mm from the window corner. Use the same cutting angles as
  // the grade inserts: registration mark, ticket, split blade or stepped fan.
  type Points = [number, number][];
  const profiles: Record<Rarity, Points> = {
    common: [[0, 0], [9, 0], [7, 1.1], [3.2, 1.1], [1.1, 3.2], [1.1, 7], [0, 9]],
    rare: [[0, 0], [13, 0], [11, 1.2], [7.6, 1.2], [5.8, 1.7], [4, 2.6], [2.6, 4],
      [1.7, 5.8], [1.2, 7.6], [1.2, 11], [0, 13]],
    epic: [[0, 0], [15, 0], [11, 1.3], [6.9, 1.3], [1.3, 6.9], [1.3, 11], [0, 15]],
    mythic: [[0, 0], [15, 0], [12, 1.3], [8, 1.3], [8, 2.4], [5.7, 2.4],
      [4.1, 4.1], [2.4, 5.7], [2.4, 8], [1.3, 8], [1.3, 12], [0, 15]],
  };
  const accent: Record<Rarity, Points> = {
    common: [[0.35, 0.35], [5.3, 0.35], [2.85, 0.94], [0.94, 2.85], [0.35, 5.3]],
    rare: [[0.32, 0.32], [10.4, 0.32], [6.3, 0.92], [4.1, 1.66], [2.55, 2.55], [1.66, 4.1], [0.92, 6.3], [0.32, 10.4]],
    epic: [[0.35, 0.35], [9.6, 0.35], [6.1, 1.02], [1.02, 6.1], [0.35, 9.6]],
    mythic: [[0.35, 0.35], [11.4, 0.35], [7.15, 0.98], [7.15, 1.73],
      [5.2, 1.73], [1.73, 5.2], [1.73, 7.15], [0.98, 7.15], [0.35, 11.4]],
  };
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const x = (mm: number) => sx * (WINDOW.w / 2 - mm * 0.01);
    const y = (mm: number) => WINDOW.y + sy * (WINDOW.h / 2 - mm * 0.01);
    const plan = (pts: Points) => shapeFrom(pts.map(([u, v]) => [x(u), y(v)]));
    dark.push(layer(cut, plan(profiles[rarity]), LAYER_Z + 0.001, PLATE_TOP + 0.0007, 0.0017, 0.0014, 1, 0.45));
    trim.push(layer(cut, plan(accent[rarity]), PLATE_TOP + 0.0002, PLATE_TOP + 0.0032, 0.0016, 0.0011, 1, 0.42));
    if (rarity === 'rare') {
      trim.push(rivet(cut, x(1.33), y(1.33), PLATE_TOP + 0.003, 0.0061, 1, 0.39));
    } else if (rarity === 'epic' || rarity === 'mythic') {
      const spear: Points = rarity === 'epic' ? [[1.5, 1.5], [4.8, 1.5], [1.5, 4.8]]
        : [[1, 1.92], [1.92, 1], [4.43, 4.43]];
      trim.push(layer(cut, plan(spear), PLATE_TOP + 0.002, PLATE_TOP + 0.0054, 0.0014, 0.0006, 1, 0.45));
    }
  }
}

/** Index bridge between print and portrait, protected by the same pane. */
function indexBridge(cut: Profile, rarity: Rarity, trim: THREE.BufferGeometry[], dark: THREE.BufferGeometry[]): void {
  const y = (PLAQUE.y - PLAQUE.h / 2 + WINDOW.y + WINDOW.h / 2) / 2;
  const count = RARITY[rarity].tier + 1;
  const base = PLATE_TOP + 0.0007;
  const key = shapeOf(0.846, 0.012, { kind: 'cut', c: 0.004 });
  dark.push(layer(cut, key, PLATE_TOP - 0.0004, base, 0.0004, 0.0005, 1, 0.6).translate(0, y, 0));
  for (let i = 0; i < count; i++) {
    const x = (i - (count - 1) / 2) * 0.029;
    const diamond = shapeFrom([[x, y - 0.007], [x + 0.011, y], [x, y + 0.007], [x - 0.011, y]]);
    trim.push(layer(cut, diamond, base - 0.0006, base + 0.003, 0.0018, 0.001, 1, 0.4));
  }
  for (const s of [-1, 1]) {
    const end = s * (0.0145 * count + 0.006);
    const wing = shapeFrom([[end, y], [end + s * 0.031, y + 0.0038], [0.395 * s, y + 0.001],
      [0.407 * s, y], [0.395 * s, y - 0.001], [end + s * 0.031, y - 0.0038]]);
    trim.push(layer(cut, wing, base - 0.0004, base + 0.0016, 0.0007, 0.0004, 1, 0.4));
  }
}

/** A pressed carrier and its raised inserts share one print and one draw.
 * Project the UVs after beveling so a tilted card never slips out of register
 * with the engraved rules, the grade bezel or the seven enamel keys. */
function pressInserts(cut: Profile, rarity: Rarity, strip: boolean): THREE.BufferGeometry {
  const size = strip ? FOOTER : PLAQUE;
  const print = strip ? STAT_STRIP : NAMEPLATE;
  const carrier = new THREE.PlaneGeometry(size.w, size.h);
  const parts = [clean(carrier)];
  carrier.dispose();
  const press = (outline: readonly [number, number, number, number, number], bottom: number, top: number, bevel: number) => {
    const path = new THREE.Path();
    traceInsert(path, rarity, ...outline);
    const contour = path.getPoints(strip ? cut.seg(2, 4) : cut.seg(5, 10));
    const shape = shapeFrom(contour.map(({ x, y }) => [(x / print.w - 0.5) * size.w, (0.5 - y / print.h) * size.h]));
    parts.push(layer(cut, shape, bottom, top, bevel, bevel * 0.78, 1, 0.5));
  };
  if (strip) {
    const cell = statCell(STAT_KEYS.length);
    for (let i = 0; i < STAT_KEYS.length; i++) {
      press([STAT_STRIP.pad + i * cell + 3, 5, cell - 6, STAT_STRIP.h - 10, 7], -0.00015, 0.0032, 0.0011);
    }
  } else {
    press(NAMEPLATE.paper, -0.00015, 0.0034, 0.0016);
    press(NAMEPLATE.grade, -0.00015, 0.0026, 0.0012);
    press(NAMEPLATE.tab, 0.0024, 0.0045, 0.0011);
  }
  const geo = merged(parts)!;
  const position = geo.getAttribute('position'), uv = geo.getAttribute('uv');
  for (let i = 0; i < position.count; i++) {
    uv.setXY(i, position.getX(i) / size.w + 0.5, position.getY(i) / size.h + 0.5);
  }
  return geo;
}

/** Follow the same brush stroke over the faces, shoulders and flanks.
 * The individual extrusions have unrelated UV islands, so the atlas's
 * constant-v tangent is more reliable than an automatic UV tangent. */
function brushedCase(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const normal = geometry.getAttribute('normal');
  const tangent = new THREE.Float32BufferAttribute(new Float32Array(normal.count * 4), 4);
  const brush = new THREE.Vector3(0, 1, BRUSH_SHEAR);
  const n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < normal.count; i++) {
    n.fromBufferAttribute(normal, i);
    t.crossVectors(brush, n);
    if (t.lengthSq() < 1e-8) t.set(1, 0, 0).addScaledVector(n, -n.x);
    t.normalize();
    tangent.setXYZW(i, t.x, t.y, t.z, 1);
  }
  geometry.setAttribute('tangent', tangent);
  return geometry;
}

function build(rarity: Rarity, cut: Profile): SlabGeometry {
  const { seg } = cut;
  const k = CORNER[rarity];
  const crown = CREST[rarity];
  const crest = crown && { ...crown, segments: seg(30, 72) };
  const casing: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const dark: THREE.BufferGeometry[] = [];
  const gems: THREE.BufferGeometry[] = [];

  // A single machined section from back to front. The core closes the faces
  // under the printed insert and casts the slab's solid shadow.
  const frame = turnedShell(cut, k, crest, caseSection(rarity), rarity === 'common' ? 0.72 : 0.38);
  const coreBack = BACK_Z + DIE_RECESS + 0.001;
  const core = new THREE.ExtrudeGeometry(shapeOf(W - 0.108, H - 0.108, inset(k, 0.054)), {
    depth: Z_F - coreBack, bevelEnabled: false, curveSegments: seg(5, 12),
  });
  core.translate(0, 0, coreBack);
  casing.push(clean(core));
  core.dispose();

  /* 3 · web plate: chamfered bars between plaque, portrait and stats strip ---- */
  {
    // The rim hides this plate's corners. Following the full diagonal or step
    // here would cross the footer hole and cap the opening with steel.
    const corner: Corner = k.kind === 'round' ? inset(k, 0.056) : { kind: 'cut', c: 0.014 };
    const plate = shapeOf(W - 0.112, H - 0.112, corner);
    // holes are the cap outline; the straight section is 0.006 narrower, so it lands on the printed plane
    plate.holes.push(holeOf(PLAQUE.w + 0.006, PLAQUE.h + 0.006, PLAQUE.y), holeOf(WINDOW.w + 0.006, WINDOW.h + 0.006, WINDOW.y), holeOf(FOOTER.w + 0.006, FOOTER.h + 0.006, FOOTER.y));
    casing.push(layer(cut, plate, Z_F - 0.002, PLATE_TOP, 0.003, 0.003, 1, 0.6));
  }

  grips(cut, rarity, trim, dark);
  rearHardware(cut, rarity, crest, trim, dark);
  trim.push(dialRing(cut, 'grade'));
  windowClips(cut, rarity, trim, dark);
  indexBridge(cut, rarity, trim, dark);

  /* 5 · rarity ornaments ---------------------------------------------------
   * Corner ornaments are two-tier reliefs: the base tier is cast in the frame's own material, so the ornament grows
   * out of the slab, and only the inset top tier is metal, an inlay with a chamfered border for the highlight to roll
   * over. The crown is the silhouette itself (see CREST): its stones sit on the rim where the crest widens it.
   * Stones are brilliant-cut (flat facets) in lathe-turned bezels.
   */
  const crestTop = H / 2 + (crest ? crest.rise + crest.dome : 0);
  const base = RIM_TOP - 0.002;
  const T1 = 0.0055;
  const T2 = 0.0024;
  const top = base + T1 + T2;
  const ox = W / 2 - 0.007;
  const oy = H / 2 - 0.007;
  /** corner-anchored outline → world points for the corner (sx, sy) */
  const at = (pts: [number, number][], sx: number, sy: number): [number, number][] => pts.map(([px, py]) => [sx * (ox - px), sy * (oy - py)]);
  /** a corner ornament: base tier in the frame material, metal inlay on top */
  const cast = (pts: [number, number][], insetBy: number): void => {
    const [lower, upper] = relief(cut, pts, base, T1, T2, insetBy);
    casing.push(lower);
    trim.push(upper);
  };
  const RT = rarityRimTop(rarity);
  /** y midway between the rim's opening and the rim line at x (the crest widens that band upwards) */
  const rimMid = (x: number): number => H / 2 - 0.037 + crestRise(crest, x) / 2;
  /** a stone set on the rim, in a bezel sunk into it */
  const setStone = (r: number, x: number, milgrain = false): void => {
    const y = rimMid(x);
    trim.push(bezel(cut, r, x, y, RT - 0.0002, milgrain));
    gems.push(brilliant(r, x, y, RT + 0.0014 + 0.1 * r));
  };

  if (rarity === 'common') {
    trim.push(...inlayLines(cut, 0.0028, PLATE_TOP + 0.0006));
  } else if (rarity === 'rare') {
    // cast bronze brackets with domed rivets, a domed boss on the crown, copper fillets on the field
    const L: [number, number][] = [
      [0, 0.03], [0.03, 0], [0.22, 0], [0.22, 0.034], [0.062, 0.034], [0.034, 0.062], [0.034, 0.22], [0, 0.22],
    ];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        cast(at(L, sx, sy), 0.0075);
        trim.push(rivet(cut, sx * (W / 2 - 0.038), sy * (H / 2 - 0.038), top - 0.0004, 0.0088, 1, 0.62));
        for (const t of [0.12, 0.18]) {
          trim.push(rivet(cut, sx * (W / 2 - t), sy * (H / 2 - 0.024), top - 0.0003, 0.0042, 1, 0.7));
          trim.push(rivet(cut, sx * (W / 2 - 0.024), sy * (H / 2 - t), top - 0.0003, 0.0042, 1, 0.7));
        }
      }
    }
    trim.push(rivet(cut, 0, rimMid(0), RT - 0.0004, 0.0095, 1, 0.55));
    for (const sx of [-1, 1]) trim.push(rivet(cut, sx * 0.085, rimMid(sx * 0.085), RT - 0.0003, 0.0042, 1, 0.7));
    trim.push(...inlayLines(cut, 0.0032, PLATE_TOP + 0.0006));
  } else if (rarity === 'epic') {
    // prismatic steel blades on the cut corners, each with a set stone; three stones on the crown
    const B: [number, number][] = [
      [0, 0.2], [0, 0.088], [0.088, 0], [0.2, 0], [0.2, 0.028], [0.1, 0.028], [0.028, 0.1], [0.028, 0.2],
    ];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        cast(at(B, sx, sy), 0.0085);
        const gx = sx * (W / 2 - 0.061);
        const gy = sy * (H / 2 - 0.061);
        trim.push(bezel(cut, 0.0085, gx, gy, top - 0.0006));
        gems.push(brilliant(0.0085, gx, gy, top + 0.0012));
      }
    }
    setStone(0.0135, 0);
    for (const sx of [-1, 1]) setStone(0.006, sx * 0.1);
    trim.push(...inlayLines(cut, 0.0036, PLATE_TOP + 0.0006));
  } else if (rarity === 'mythic') {
    // gilt art-deco stepped corners with a set stone and milgrain, three stones on the crown, gold fillets
    const Z: [number, number][] = [
      [0, 0.064], [0.032, 0.064], [0.032, 0.032], [0.064, 0.032], [0.064, 0], [0.22, 0], [0.22, 0.03],
      [0.1, 0.03], [0.1, 0.1], [0.03, 0.1], [0.03, 0.22], [0, 0.22],
    ];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        cast(at(Z, sx, sy), 0.0072);
        const gx = sx * (W / 2 - 0.074);
        const gy = sy * (H / 2 - 0.074);
        trim.push(bezel(cut, 0.0115, gx, gy, top - 0.0006, true));
        gems.push(brilliant(0.0115, gx, gy, top + 0.0016));
        for (const t of [0.15, 0.195]) {
          trim.push(rivet(cut, sx * (W / 2 - 0.022), sy * (H / 2 - t), top - 0.0003, 0.0038, 1, 0.75));
          trim.push(rivet(cut, sx * (W / 2 - t), sy * (H / 2 - 0.022), top - 0.0003, 0.0038, 1, 0.75));
        }
      }
    }
    setStone(0.013, 0, true);
    for (const sx of [-1, 1]) setStone(0.0068, sx * 0.115, true);
    trim.push(...inlayLines(cut, 0.0042, PLATE_TOP + 0.0006));
  }

  /* 6 · gasket + pins + glass ------------------------------------------------- */
  const gasketShape = shapeOf(W - 0.096, H - 0.096, inset(k, 0.048));
  gasketShape.holes.push(holeOfStyle(W - 0.126, H - 0.126, inset(k, 0.063)));
  const gasket = layer(cut, gasketShape, PLATE_TOP - 0.002, FACE_Z + 0.0044, 0.0012, 0.0012, 1, 0.6);

  const pins: THREE.BufferGeometry[] = [];
  const pinR = 0.009;
  // distance of the pin from both edges of its corner: on the middle of the rim band, which a cut corner (epic) and a
  // stepped one (mythic) carry further in than a rounded one, or the pin would hang half off the silhouette
  const pinInset = k.kind === 'cut' ? 0.067 : k.kind === 'step' ? 0.053 : 0.042;
  const pinProfile = [
    new THREE.Vector2(pinR, -0.003),
    new THREE.Vector2(pinR, 0.0004),
    new THREE.Vector2(pinR - 0.0016, 0.0015),
    new THREE.Vector2(0, 0.0015),
  ];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const [face, capZ] of [
        [1, RIM_TOP - 0.0004],
        [-1, -FACE_Z - 0.01],
      ] as const) {
        if (face === 1 && rarity !== 'common') continue;
        const pin = solidButton(pinProfile, seg(16, 36));
        const pos = pin.getAttribute('position');
        const uvs = pin.getAttribute('uv');
        for (let i = 0; i < pos.count; i++) uvs.setXY(i, pos.getX(i) / pinR, pos.getZ(i) / pinR);
        pin.rotateX((face * Math.PI) / 2);
        pin.translate(sx * (W / 2 - pinInset), sy * (H / 2 - pinInset), capZ);
        pins.push(pin);
      }
    }
  }

  // Join corresponding stations, including on the long straight crown facets.
  // Triangulating a polygon with a hole here can generate sliver triangles.
  const rimLine = turnedShell(cut, k, crest, [[0.017, 0], [0.025, 0]], 0.6);
  const pipe = turnedShell(cut, k, null, [[0.0635, 0], [0.0685, 0]], 0.6);

  // A double-cut crystal: the steep outer girdle catches the box lights, the
  // shallower second facet refracts the gasket and the edge of the printed field.
  const face = GLASS_THICKNESS - GLASS_BEVEL;
  const glass = turnedShell(cut, k, null, [
    [0.055, -GLASS_BEVEL], [0.051, -0.0025], [0.05, 0.0002],
    [0.05, 0.0019], [0.0525, 0.0043], [0.0598, face - 0.0009], [0.0614, face],
  ], 0.12, true);

  const fasteners = merged(pins) ?? new THREE.BufferGeometry();
  return {
    // Same local coordinates, shader and shadow flags. One submission per slab in every pass.
    frame: brushedCase(merged([frame, ...casing])!),
    gasket: merged([gasket, ...dark])!,
    trim: merged(trim)!,
    gems: merged(gems),
    fasteners,
    rimLine,
    pipe,
    glass,
    plaque: pressInserts(cut, rarity, false),
    footer: pressInserts(cut, rarity, true),
    crestTop,
  };
}

/** Hole outline with an explicit corner style (the rim / gasket / glass openings follow the silhouette). */
function holeOfStyle(w: number, h: number, k: Corner, crest: CutCrest | null = null): THREE.Path {
  const p = new THREE.Path();
  trace(p, w, h, k, 0, 0, crest);
  return p;
}

/** Top of the front rim: slightly taller on the ornate slabs. */
function rarityRimTop(rarity: Rarity): number {
  return rarity === 'common' ? RIM_TOP : RIM_TOP + 0.0005;
}

/** Thin fillet lines hugging the three printed zones, laid on the web plate. */
function inlayLines(cut: Profile, width: number, z: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const zn of [PLAQUE, WINDOW, FOOTER]) {
    const w = zn.w + 0.006 + 2 * width * 0.55;
    const h = zn.h + 0.006 + 2 * width * 0.55;
    const s = new THREE.Shape();
    trace(s, w + width, h + width, { kind: 'round', r: 0.014 }, 0, zn.y);
    s.holes.push(holeOf(w - width, h - width, zn.y, 0.01));
    out.push(layer(cut, s, z - 0.0008, z + 0.0012, 0.0006, 0.0004, 1, 0.6));
  }
  return out;
}

/* ── ornament helpers ───────────────────────────────────────────────────── */
function shapeFrom(pts: [number, number][]): THREE.Shape {
  const sh = new THREE.Shape();
  pts.forEach(([x, y], i) => (i === 0 ? sh.moveTo(x, y) : sh.lineTo(x, y)));
  sh.closePath();
  return sh;
}

/** Miter offset of a simple polygon (either winding): `d` > 0 grows it, `d` < 0 shrinks it. */
function offsetPoly(pts: [number, number][], d: number): [number, number][] {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const [x0, y0] = pts[i]!;
    const [x1, y1] = pts[(i + 1) % n]!;
    area += x0 * y1 - x1 * y0;
  }
  const sgn = area > 0 ? 1 : -1; // outward normal of edge (dx, dy) is sgn·(dy, −dx)
  return pts.map((p, i) => {
    const a = pts[(i - 1 + n) % n]!;
    const b = pts[(i + 1) % n]!;
    const e0 = [p[0] - a[0], p[1] - a[1]];
    const e1 = [b[0] - p[0], b[1] - p[1]];
    const l0 = Math.hypot(e0[0]!, e0[1]!) || 1;
    const l1 = Math.hypot(e1[0]!, e1[1]!) || 1;
    const n0 = [(sgn * e0[1]!) / l0, (-sgn * e0[0]!) / l0];
    const n1 = [(sgn * e1[1]!) / l1, (-sgn * e1[0]!) / l1];
    let mx = n0[0]! + n1[0]!;
    let my = n0[1]! + n1[1]!;
    const ml = Math.hypot(mx, my) || 1;
    mx /= ml;
    my /= ml;
    const k = Math.min(2.6, 1 / Math.max(0.2, mx * n0[0]! + my * n0[1]!));
    return [p[0] + mx * d * k, p[1] + my * d * k] as [number, number];
  });
}

/** Two-tier ornament on the face: a rounded base plate, then an inset chamfered top plate (an engraved border). */
function relief(cut: Profile, pts: [number, number][], base: number, t1: number, t2: number, insetBy: number): THREE.BufferGeometry[] {
  const lower = layer(cut, shapeFrom(pts), base, base + t1, 0.0019, 0.0011, 3, 0.75);
  const upper = layer(cut, shapeFrom(offsetPoly(pts, -insetBy)), base + t1 - 0.0008, base + t1 + t2, 0.0011, 0.0006, 2, 0.75);
  return [lower, upper];
}

/** Brilliant-cut stone facing +z: octagonal table, crown and pavilion as flat facets. */
function brilliant(r: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const prof = [
    new THREE.Vector2(0.0001, -0.62 * r),
    new THREE.Vector2(r, 0),
    new THREE.Vector2(r, 0.06 * r),
    new THREE.Vector2(0.78 * r, 0.24 * r),
    new THREE.Vector2(0.54 * r, 0.34 * r),
    new THREE.Vector2(0.0001, 0.34 * r),
  ];
  const lathe = new THREE.LatheGeometry(prof, 8, Math.PI / 8);
  const flat = lathe.toNonIndexed();
  lathe.dispose();
  flat.computeVertexNormals();
  flat.rotateX(Math.PI / 2);
  flat.translate(x, y, z);
  return clean(flat);
}

/** Lathe-turned bezel cup holding a stone of radius `r` (milgrain beads round its lip on the gilt slab). */
function bezel(cut: Profile, r: number, x: number, y: number, z: number, milgrain = false): THREE.BufferGeometry {
  const prof = [
    new THREE.Vector2(0.9 * r, -0.0022),
    new THREE.Vector2(1.34 * r, -0.0022),
    new THREE.Vector2(1.38 * r, 0.0004),
    new THREE.Vector2(1.3 * r, 0.16 * r + 0.0012),
    new THREE.Vector2(1.06 * r, 0.2 * r + 0.0014),
    new THREE.Vector2(0.96 * r, 0.12 * r + 0.0008),
  ];
  const ring = new THREE.LatheGeometry(prof, cut.seg(28, 64));
  ring.rotateX(Math.PI / 2);
  ring.translate(x, y, z);
  const parts = [clean(ring)];
  ring.dispose();
  if (milgrain) {
    const beads = 18;
    const br = Math.max(0.0011, r * 0.11);
    for (let i = 0; i < beads; i++) {
      const a = (i / beads) * Math.PI * 2;
      const b = new THREE.IcosahedronGeometry(br, cut.seg(0, 1));
      b.translate(x + Math.cos(a) * 1.52 * r, y + Math.sin(a) * 1.52 * r, z + 0.0002);
      parts.push(clean(b));
      b.dispose();
    }
  }
  const m = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return m!;
}
