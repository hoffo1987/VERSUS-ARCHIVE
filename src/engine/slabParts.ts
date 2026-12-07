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
 *   rim cap ........ FACE_Z + 0.0155   outer vault rim (stepped, chamfered)
 *   glass .......... FACE_Z + 0.0095   beveled crystal pane (additive, see SlabFactory)
 *   gasket ......... FACE_Z + 0.0045   dark rubber ledge the crystal rests on
 *   web plate ...... FACE_Z − 0.0015   chamfered bars between the three printed zones
 *   printed field .. Z_F + 0.0018      portrait, plaque, stats strip
 *   block face ..... Z_F               = FACE_Z − FIELD_DEPTH
 *
 * Rarity changes the silhouette (rounded / bladed / art-deco stepped corners), the frame section and the
 * ornaments cast on top of it: bracketed bronze, prismatic blades with a gem crest, a gilded crown with gems.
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
function trace(p: THREE.Path, w: number, h: number, k: Corner, cx = 0, cy = 0): void {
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
  p.lineTo(x0 + L, y1);
  corner(x0, y1, -1, 0, 0, -1);
  p.lineTo(x0, y0 + L);
  corner(x0, y0, 0, -1, 1, 0);
}

function shapeOf(w: number, h: number, k: Corner): THREE.Shape {
  const s = new THREE.Shape();
  trace(s, w, h, k);
  return s;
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
function layer(shape: THREE.Shape, base: number, top: number, bt: number, bs: number, segs: number, crease: number): THREE.BufferGeometry {
  const depth = Math.max(0.0004, top - base - bt);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bt,
    bevelSize: bs,
    bevelSegments: segs,
    curveSegments: 16,
  });
  g.translate(0, 0, base);
  const creased = toCreasedNormals(g, crease);
  g.dispose();
  const out = clean(creased);
  creased.dispose();
  return out;
}

/** Closed polygon → extruded plate, corner-anchored: points are measured inwards from the corner at (sx·ox, sy·oy). */
function cornerPlate(
  pts: [number, number][],
  sx: number,
  sy: number,
  ox: number,
  oy: number,
  base: number,
  height: number,
  bev = 0.0025,
): THREE.BufferGeometry {
  const s = new THREE.Shape();
  pts.forEach(([px, py], i) => {
    const x = sx * (ox - px);
    const y = sy * (oy - py);
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  });
  s.closePath();
  return layer(s, base, base + height, bev, bev * 0.6, 1, 0.5);
}

function polyPlate(pts: [number, number][], base: number, height: number, bev = 0.003): THREE.BufferGeometry {
  const s = new THREE.Shape();
  pts.forEach(([x, y], i) => (i === 0 ? s.moveTo(x, y) : s.lineTo(x, y)));
  s.closePath();
  return layer(s, base, base + height, bev, bev * 0.7, 1, 0.5);
}

function octa(r: number, x: number, y: number, z: number, stretch = 1.5): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(r, 0);
  g.scale(1, stretch, 0.8);
  g.translate(x, y, z);
  return clean(g);
}

/** Domed rivet / boss, facing +z (front) or −z. */
function rivet(x: number, y: number, z: number, r: number, face: 1 | -1 = 1, hMul = 0.55): THREE.BufferGeometry {
  const prof = [
    new THREE.Vector2(r, -0.004),
    new THREE.Vector2(r, 0),
    new THREE.Vector2(r * 0.92, r * hMul * 0.55),
    new THREE.Vector2(r * 0.6, r * hMul * 0.93),
    new THREE.Vector2(0, r * hMul),
  ];
  const g = new THREE.LatheGeometry(prof, 14);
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
export interface SlabGeometry {
  /** monolith block: front face at Z_F, back at −FACE_Z */
  frame: THREE.BufferGeometry;
  /** rims, web plate, flank rails, crown, rarity ornaments that share the frame's metal */
  casing: THREE.BufferGeometry;
  /** dark rubber ledge between the web plate and the crystal */
  gasket: THREE.BufferGeometry;
  /** contrasting ornaments (bronze brackets, steel blades, gilt crown), or null */
  trim: THREE.BufferGeometry | null;
  /** emissive stones (prism crest, gold bosses), or null */
  gems: THREE.BufferGeometry | null;
  /** brass pin heads (4 front, 4 back) */
  fasteners: THREE.BufferGeometry;
  rimLine: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  /** y of the top of the highest ornament (bounding helpers) */
  crestTop: number;
}

export interface SharedGeometry {
  backing: THREE.BufferGeometry;
  backplate: THREE.BufferGeometry;
  window: THREE.BufferGeometry;
  plaque: THREE.BufferGeometry;
  footer: THREE.BufferGeometry;
}

let SHARED: SharedGeometry | null = null;
const SETS = new Map<Rarity, SlabGeometry>();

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

export function slabGeometry(rarity: Rarity): SlabGeometry {
  const hit = SETS.get(rarity);
  if (hit) return hit;
  const set = build(rarity);
  SETS.set(rarity, set);
  return set;
}

function build(rarity: Rarity): SlabGeometry {
  const k = CORNER[rarity];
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
    shapeOf(W - 2 * prof.b, H - 2 * prof.b, inset(k, prof.b)),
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
    const rimShape = shapeOf(outer, H - 0.012, inset(k, 0.006));
    rimShape.holes.push(holeOfStyle(W - 0.098, H - 0.098, inset(k, 0.049)));
    casing.push(layer(rimShape, Z_F - prof.b, ringTop, 0.004, 0.004, 2, 0.6));
  }

  /* 3 · web plate: chamfered bars between plaque, portrait and stats strip ---- */
  {
    const plate = shapeOf(W - 0.112, H - 0.112, inset(k, 0.056));
    // holes are the cap outline; the straight section is 0.006 narrower, so it lands on the printed plane
    plate.holes.push(holeOf(PLAQUE.w + 0.006, PLAQUE.h + 0.006, PLAQUE.y), holeOf(WINDOW.w + 0.006, WINDOW.h + 0.006, WINDOW.y), holeOf(FOOTER.w + 0.006, FOOTER.h + 0.006, FOOTER.y));
    casing.push(layer(plate, Z_F - 0.002, PLATE_TOP, 0.003, 0.003, 1, 0.6));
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

  /* 5 · rarity ornaments --------------------------------------------------- */
  let crestTop = H / 2;
  const cornerO: [number, number] = [W / 2 - 0.007, H / 2 - 0.007];
  const base = RIM_TOP - 0.002;

  if (rarity === 'rare') {
    // cast bronze corner brackets, a riveted lintel on the crown and a copper inlay line round the field
    const L: [number, number][] = [
      [0, 0.032], [0.032, 0], [0.25, 0], [0.25, 0.038], [0.066, 0.038], [0.038, 0.066], [0.038, 0.25], [0, 0.25],
    ];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        trim.push(cornerPlate(L, sx, sy, cornerO[0], cornerO[1], base, 0.0105, 0.003));
        trim.push(rivet(sx * (W / 2 - 0.041), sy * (H / 2 - 0.041), base + 0.0105 + 0.0012, 0.0105));
        trim.push(rivet(sx * (W / 2 - 0.19), sy * (H / 2 - 0.0225), base + 0.0105 + 0.0012, 0.0062));
        trim.push(rivet(sx * (W / 2 - 0.0225), sy * (H / 2 - 0.19), base + 0.0105 + 0.0012, 0.0062));
      }
    }
    // lintel: a stepped bronze cap seated on the top flank
    trim.push(polyPlate([[-0.2, H / 2 - 0.004], [-0.2, H / 2 + 0.02], [-0.15, H / 2 + 0.034], [0.15, H / 2 + 0.034], [0.2, H / 2 + 0.02], [0.2, H / 2 - 0.004]], -0.026, 0.052, 0.004));
    trim.push(rivet(-0.12, H / 2 + 0.014, 0.026, 0.0075, 1, 0.5), rivet(0.12, H / 2 + 0.014, 0.026, 0.0075, 1, 0.5));
    trim.push(...inlayLines(0.0035, PLATE_TOP + 0.0006));
    crestTop = H / 2 + 0.034;
  } else if (rarity === 'epic') {
    // prismatic steel blades on the cut corners + a crest holding a faceted stone
    const B: [number, number][] = [
      [0, 0.23], [0, 0.09], [0.09, 0], [0.23, 0], [0.23, 0.03], [0.1, 0.03], [0.03, 0.1], [0.03, 0.23],
    ];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        trim.push(cornerPlate(B, sx, sy, cornerO[0], cornerO[1], base, 0.0115, 0.0028));
        gems.push(octa(0.0095, sx * (W / 2 - 0.0445), sy * (H / 2 - 0.0445), base + 0.0115 + 0.006, 1.2));
      }
    }
    trim.push(polyPlate([[-0.17, H / 2 - 0.006], [-0.075, H / 2 + 0.058], [0.075, H / 2 + 0.058], [0.17, H / 2 - 0.006]], -0.02, 0.046, 0.004));
    gems.push(octa(0.04, 0, H / 2 + 0.074, 0.003, 1.45));
    gems.push(octa(0.019, -0.13, H / 2 + 0.01, 0.026, 1.4), octa(0.019, 0.13, H / 2 + 0.01, 0.026, 1.4));
    trim.push(...inlayLines(0.0038, PLATE_TOP + 0.0006));
    crestTop = H / 2 + 0.114;
  } else if (rarity === 'mythic') {
    // gilt stepped corner pieces with stone bosses, a three-peaked crown, a gold fillet round every printed zone
    const Z: [number, number][] = [
      [0, 0.07], [0.035, 0.07], [0.035, 0.035], [0.07, 0.035], [0.07, 0], [0.26, 0], [0.26, 0.032],
      [0.108, 0.032], [0.108, 0.108], [0.032, 0.108], [0.032, 0.26], [0, 0.26],
    ];
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        trim.push(cornerPlate(Z, sx, sy, cornerO[0], cornerO[1], base, 0.011, 0.003));
        trim.push(rivet(sx * (W / 2 - 0.077), sy * (H / 2 - 0.077), base + 0.011 + 0.001, 0.0235, 1, 0.5));
        gems.push(octa(0.0125, sx * (W / 2 - 0.077), sy * (H / 2 - 0.077), base + 0.011 + 0.0105, 1.25));
        for (const t of [0.15, 0.21]) {
          trim.push(rivet(sx * (W / 2 - 0.0175), sy * (H / 2 - t), base + 0.011 + 0.0008, 0.0052, 1, 0.6));
          trim.push(rivet(sx * (W / 2 - t), sy * (H / 2 - 0.0175), base + 0.011 + 0.0008, 0.0052, 1, 0.6));
        }
      }
    }
    trim.push(polyPlate([
      [-0.23, H / 2 - 0.006], [-0.23, H / 2 + 0.046], [-0.15, H / 2 + 0.076], [-0.095, H / 2 + 0.036],
      [0, H / 2 + 0.128], [0.095, H / 2 + 0.036], [0.15, H / 2 + 0.076], [0.23, H / 2 + 0.046], [0.23, H / 2 - 0.006],
    ], -0.022, 0.048, 0.004));
    gems.push(octa(0.026, 0, H / 2 + 0.05, 0.014, 1.35));
    gems.push(octa(0.013, -0.15, H / 2 + 0.042, 0.022, 1.3), octa(0.013, 0.15, H / 2 + 0.042, 0.022, 1.3));
    trim.push(...inlayLines(0.0045, PLATE_TOP + 0.0006));
    // gilt strip along the foot
    trim.push(polyPlate([[-0.22, -H / 2 + 0.006], [-0.22, -H / 2 - 0.012], [-0.17, -H / 2 - 0.02], [0.17, -H / 2 - 0.02], [0.22, -H / 2 - 0.012], [0.22, -H / 2 + 0.006]], -0.026, 0.052, 0.003));
    crestTop = H / 2 + 0.128;
  }

  /* 6 · gasket + pins + glass ------------------------------------------------- */
  const gasketShape = shapeOf(W - 0.096, H - 0.096, inset(k, 0.048));
  gasketShape.holes.push(holeOfStyle(W - 0.126, H - 0.126, inset(k, 0.063)));
  const gasket = layer(gasketShape, PLATE_TOP - 0.002, FACE_Z + 0.0044, 0.0012, 0.0012, 1, 0.6);

  const pins: THREE.BufferGeometry[] = [];
  const pinR = 0.009;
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
        const pin = new THREE.LatheGeometry(pinProfile, 16);
        const pos = pin.getAttribute('position');
        const uvs = pin.getAttribute('uv');
        for (let i = 0; i < pos.count; i++) uvs.setXY(i, pos.getX(i) / pinR, pos.getZ(i) / pinR);
        pin.rotateX((face * Math.PI) / 2);
        pin.translate(sx * (W / 2 - 0.042), sy * (H / 2 - 0.042), capZ);
        pins.push(pin);
      }
    }
  }

  const lineShape = shapeOf(W - 0.034, H - 0.034, inset(k, 0.017));
  lineShape.holes.push(holeOfStyle(W - 0.05, H - 0.05, inset(k, 0.025)));

  const glassShape = shapeOf(W - 0.1, H - 0.1, inset(k, 0.05));
  const glass = new THREE.ExtrudeGeometry(glassShape, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.0024,
    bevelSize: 0.0024,
    bevelSegments: 2,
    curveSegments: 16,
  });

  // rear vault rim, framing the engraved backplate (same silhouette as the front)
  const backRim = shapeOf(W - 0.016, H - 0.016, inset(k, 0.008));
  backRim.holes.push(holeOfStyle(W - 0.11, H - 0.11, inset(k, 0.055)));
  const back = new THREE.ExtrudeGeometry(backRim, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 3, curveSegments: 16 });
  back.translate(0, 0, -FACE_Z - 0.007);
  casing.push(clean(back));
  back.dispose();

  const fasteners = merged(pins) ?? new THREE.BufferGeometry();
  return {
    frame,
    casing: merged(casing)!,
    gasket,
    trim: merged(trim),
    gems: merged(gems),
    fasteners,
    rimLine: new THREE.ShapeGeometry(lineShape, 8),
    glass,
    crestTop,
  };
}

/** Hole outline with an explicit corner style (the rim / gasket / glass openings follow the silhouette). */
function holeOfStyle(w: number, h: number, k: Corner): THREE.Path {
  const p = new THREE.Path();
  trace(p, w, h, k);
  return p;
}

/** Top of the front rim: slightly taller on the ornate slabs. */
function rarityRimTop(rarity: Rarity): number {
  return rarity === 'common' ? RIM_TOP : RIM_TOP + 0.0005;
}

/** Thin fillet lines hugging the three printed zones, laid on the web plate. */
function inlayLines(width: number, z: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const zn of [PLAQUE, WINDOW, FOOTER]) {
    const w = zn.w + 0.006 + 2 * width * 0.55;
    const h = zn.h + 0.006 + 2 * width * 0.55;
    const s = new THREE.Shape();
    trace(s, w + width, h + width, { kind: 'round', r: 0.014 }, 0, zn.y);
    s.holes.push(holeOf(w - width, h - width, zn.y, 0.01));
    out.push(layer(s, z - 0.0008, z + 0.0012, 0.0006, 0.0004, 1, 0.6));
  }
  return out;
}
