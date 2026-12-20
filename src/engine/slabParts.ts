import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Rarity } from '../config/rarity';
import { SLAB } from './layout';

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
export const FIELD_DEPTH = 0.014;
export const Z_F = FACE_Z - FIELD_DEPTH;
export const LAYER_Z = Z_F + 0.0018;
export const PLATE_TOP = FACE_Z - 0.0015;
export const RIM_TOP = FACE_Z + 0.0155;
export const GLASS_Z = FACE_Z + 0.0095;
// ExtrudeGeometry adds the bevel on both ends. The rear plane is at -GLASS_BEVEL in pane space.
export const GLASS_THICKNESS = 0.01;
export const GLASS_BEVEL = 0.0036;

export const WINDOW = { w: 0.88, h: 1.03, y: -0.085 };
export const PLAQUE = { w: 0.88, h: 0.258, y: 0.592 };
export const FOOTER = { w: 0.88, h: 0.104, y: -0.672 };

/* ── corner styles ──────────────────────────────────────────────────────── */
type Corner = { kind: 'round'; r: number } | { kind: 'cut'; c: number } | { kind: 'step'; c: number };

const CORNER: Record<Rarity, Corner> = {
  common: { kind: 'round', r: 0.052 },
  rare: { kind: 'round', r: 0.03 },
  epic: { kind: 'cut', c: 0.09 },
  mythic: { kind: 'step', c: 0.075 },
};

/**
 * Crown of the silhouette: the top edge of the frame (and of the rim, the rim line and the rear rim that follow it)
 * rises in an ogee to a low dome. It is the frame itself, same material and same bevel, so nothing is set on it.
 */
type Crest = { half: number; flat: number; rise: number; dome: number };

type CutCrest = Crest & { segments: number };

const CREST: Record<Rarity, Crest | null> = {
  common: null,
  rare: { half: 0.15, flat: 0.055, rise: 0.012, dome: 0.003 },
  epic: { half: 0.17, flat: 0.07, rise: 0.016, dome: 0.004 },
  mythic: { half: 0.2, flat: 0.08, rise: 0.021, dome: 0.004 },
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

/** Height of the crest above the straight top edge at `x` (0 outside it; tangent to the edge where it starts). */
function crestRise(c: Crest | null, x: number): number {
  if (!c) return 0;
  const ax = Math.abs(x);
  if (ax >= c.half) return 0;
  if (ax <= c.flat) {
    const q = 1 - (ax / c.flat) ** 2;
    return c.rise + c.dome * q * q;
  }
  const t = (c.half - ax) / (c.half - c.flat);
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
      return { kind: 'step', c: Math.max(0.02, k.c - d) };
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
    curveSegments: cut.seg(16, 36),
  });
  g.translate(0, 0, base);
  const creased = toCreasedNormals(g, crease);
  g.dispose();
  const out = clean(creased);
  creased.dispose();
  return out;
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
  const prof = [new THREE.Vector2(r, -0.004), ...(cut.fine ? new THREE.SplineCurve(dome).getPoints(12) : dome)];
  const g = new THREE.LatheGeometry(prof, cut.seg(20, 48));
  g.rotateX((face * Math.PI) / 2);
  g.translate(x, y, z);
  return clean(g);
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
  /** contrasting ornaments (bronze brackets, steel blades, gilt crown), or null */
  trim: G | null;
  /** emissive stones (prism crest, gold bosses), or null */
  gems: G | null;
  /** brass pin heads (4 front, 4 back) */
  fasteners: G;
  rimLine: G;
  /** light pipe: a hairline ring on the gasket's inner edge, under the crystal (the case's own light) */
  pipe: G;
  glass: G;
  /** y of the top of the highest ornament (bounding helpers) */
  crestTop: number;
}

/** The worker and the renderer must agree on every part, including optional ornaments. */
export function mapSlabGeometry<A, B>(set: SlabGeometry<A>, convert: (part: A) => B): SlabGeometry<B> {
  return {
    frame: convert(set.frame),
    gasket: convert(set.gasket),
    trim: set.trim === null ? null : convert(set.trim),
    gems: set.gems === null ? null : convert(set.gems),
    fasteners: convert(set.fasteners),
    rimLine: convert(set.rimLine),
    pipe: convert(set.pipe),
    glass: convert(set.glass),
    crestTop: set.crestTop,
  };
}

export interface SharedGeometry {
  backing: THREE.BufferGeometry;
  backplate: THREE.BufferGeometry;
  window: THREE.BufferGeometry;
  plaque: THREE.BufferGeometry;
  footer: THREE.BufferGeometry;
}

let SHARED: SharedGeometry | null = null;
const SETS: Record<SlabDetail, Map<Rarity, SlabGeometry>> = { standard: new Map(), fine: new Map() };

export function sharedGeometry(): SharedGeometry {
  if (SHARED) return SHARED;
  const backplate = new THREE.PlaneGeometry(W - 0.11, H - 0.11);
  backplate.rotateY(Math.PI);
  SHARED = {
    backing: new THREE.PlaneGeometry(W - 0.1, H - 0.1),
    backplate,
    window: new THREE.PlaneGeometry(WINDOW.w, WINDOW.h),
    plaque: new THREE.PlaneGeometry(PLAQUE.w, PLAQUE.h),
    footer: new THREE.PlaneGeometry(FOOTER.w, FOOTER.h),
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

function build(rarity: Rarity, cut: Profile): SlabGeometry {
  const { seg, bevelSegs } = cut;
  const k = CORNER[rarity];
  const crown = CREST[rarity];
  const crest = crown && { ...crown, segments: seg(48, 112) };
  const casing: THREE.BufferGeometry[] = [];
  const trim: THREE.BufferGeometry[] = [];
  const gems: THREE.BufferGeometry[] = [];

  /* 1 · monolith block ------------------------------------------------- */
  const prof = {
    common: { b: 0.04, segs: 5, crease: 0.9 },
    rare: { b: 0.032, segs: 2, crease: 0.7 },
    epic: { b: 0.036, segs: 1, crease: 0.35 },
    mythic: { b: 0.03, segs: 3, crease: 0.7 },
  }[rarity];
  const frame = layer(
    cut,
    shapeOf(W - 2 * prof.b, H - 2 * prof.b, inset(k, prof.b), crest),
    -FACE_Z + prof.b,
    Z_F,
    prof.b,
    prof.b,
    prof.segs,
    prof.crease,
  );

  /* 2 · outer vault rim: tall chamfered ring, stepped inside ---------------- */
  {
    const outer = W - 0.012;
    const ringTop = rarityRimTop(rarity);
    const rimShape = shapeOf(outer, H - 0.012, inset(k, 0.006), crest);
    rimShape.holes.push(holeOfStyle(W - 0.098, H - 0.098, inset(k, 0.049)));
    casing.push(layer(cut, rimShape, Z_F - prof.b, ringTop, 0.004, 0.004, 2, 0.6));
  }

  /* 2b · bezel lip: a raised bead round the crystal's opening, the last step down to the glass ---- */
  {
    const ringTop = rarityRimTop(rarity);
    const lip = shapeOf(W - 0.086, H - 0.086, inset(k, 0.043));
    lip.holes.push(holeOfStyle(W - 0.098, H - 0.098, inset(k, 0.049)));
    casing.push(layer(cut, lip, ringTop - 0.0012, ringTop + 0.0026, 0.0012, 0.0011, 2, 0.6));
  }

  /* 3 · web plate: chamfered bars between plaque, portrait and stats strip ---- */
  {
    // The Epic rim hides this plate's corners. Following the rim's full diagonal here
    // would cut across the footer hole and make the triangulator cap it with steel.
    const corner: Corner = k.kind === 'cut' ? { kind: 'cut', c: 0.014 } : inset(k, 0.056);
    const plate = shapeOf(W - 0.112, H - 0.112, corner);
    // holes are the cap outline; the straight section is 0.006 narrower, so it lands on the printed plane
    plate.holes.push(holeOf(PLAQUE.w + 0.006, PLAQUE.h + 0.006, PLAQUE.y), holeOf(WINDOW.w + 0.006, WINDOW.h + 0.006, WINDOW.y), holeOf(FOOTER.w + 0.006, FOOTER.h + 0.006, FOOTER.y));
    casing.push(layer(cut, plate, Z_F - 0.002, PLATE_TOP, 0.003, 0.003, 1, 0.6));
  }

  /* 4 · flank rails + grip flutes + crown bar (machined side details) --------- */
  const seat = (outer: number): [number, number] => [outer - (W / 2 - 0.006), (outer + (W / 2 - 0.006)) / 2];
  const [railW, railX] = seat(W / 2 + 0.0042);
  const [notchW, notchX] = seat(W / 2 + 0.0049);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const rail = new THREE.BoxGeometry(railW, H * 0.72, 0.012);
      rail.translate(sx * railX, 0, sz * 0.024);
      casing.push(clean(rail));
      rail.dispose();
    }
    const flutes = { common: 5, rare: 7, epic: 3, mythic: 9 }[rarity];
    const pitch = { common: 0.045, rare: 0.04, epic: 0.14, mythic: 0.034 }[rarity];
    for (let i = 0; i < flutes; i++) {
      const notch = new THREE.BoxGeometry(notchW, rarity === 'epic' ? 0.05 : 0.014, D * (rarity === 'epic' ? 0.3 : 0.56));
      notch.translate(sx * notchX, (i - (flutes - 1) / 2) * pitch - 0.08, 0);
      casing.push(clean(notch));
      notch.dispose();
    }
  }
  if (rarity === 'common') {
    const crown = new THREE.BoxGeometry(0.36, 0.0105, D * 0.54);
    crown.translate(0, H / 2 - 0.0007, 0);
    casing.push(clean(crown));
    crown.dispose();
  }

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

  if (rarity === 'rare') {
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
        const pin = new THREE.LatheGeometry(pinProfile, seg(16, 40));
        const pos = pin.getAttribute('position');
        const uvs = pin.getAttribute('uv');
        for (let i = 0; i < pos.count; i++) uvs.setXY(i, pos.getX(i) / pinR, pos.getZ(i) / pinR);
        pin.rotateX((face * Math.PI) / 2);
        pin.translate(sx * (W / 2 - pinInset), sy * (H / 2 - pinInset), capZ);
        pins.push(pin);
      }
    }
  }

  const lineShape = shapeOf(W - 0.034, H - 0.034, inset(k, 0.017), crest);
  lineShape.holes.push(holeOfStyle(W - 0.05, H - 0.05, inset(k, 0.025), crest));

  const pipeShape = shapeOf(W - 0.127, H - 0.127, inset(k, 0.0635));
  pipeShape.holes.push(holeOfStyle(W - 0.137, H - 0.137, inset(k, 0.0685)));

  // crystal: a wide, shallow polished edge (a third of its thickness deep, 0.85 mm in from the outline: the band where
  // the case's thickness shows, bent and green). Same footprint and same top height as ever: the outline is pulled in
  // by what the bevel adds, and the flat face still ends before the window
  const GLASS_EDGE = 0.0085;
  const glassShape = shapeOf(W - 0.0952 - 2 * GLASS_EDGE, H - 0.0952 - 2 * GLASS_EDGE, inset(k, 0.0476 + GLASS_EDGE));
  const glass = new THREE.ExtrudeGeometry(glassShape, {
    depth: GLASS_THICKNESS - 2 * GLASS_BEVEL,
    bevelEnabled: true,
    bevelThickness: GLASS_BEVEL,
    bevelSize: GLASS_EDGE,
    bevelSegments: bevelSegs(3),
    curveSegments: seg(16, 36),
  });

  // rear vault rim, framing the engraved backplate (same silhouette as the front)
  const backRim = shapeOf(W - 0.016, H - 0.016, inset(k, 0.008), crest);
  backRim.holes.push(holeOfStyle(W - 0.11, H - 0.11, inset(k, 0.055)));
  const back = new THREE.ExtrudeGeometry(backRim, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: bevelSegs(3), curveSegments: seg(16, 36) });
  back.translate(0, 0, -FACE_Z - 0.007);
  casing.push(clean(back));
  back.dispose();

  const fasteners = merged(pins) ?? new THREE.BufferGeometry();
  return {
    // Same local coordinates, shader and shadow flags. One submission per slab in every pass.
    frame: merged([frame, ...casing])!,
    gasket,
    trim: merged(trim),
    gems: merged(gems),
    fasteners,
    rimLine: new THREE.ShapeGeometry(lineShape, seg(8, 24)),
    pipe: new THREE.ShapeGeometry(pipeShape, seg(8, 24)),
    glass,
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
      const b = new THREE.IcosahedronGeometry(br, cut.seg(1, 2));
      b.translate(x + Math.cos(a) * 1.52 * r, y + Math.sin(a) * 1.52 * r, z + 0.0002);
      parts.push(clean(b));
      b.dispose();
    }
  }
  const m = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  return m!;
}
