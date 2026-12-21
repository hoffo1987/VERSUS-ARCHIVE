import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { batchSolids } from '../../engine/SceneDrawingPipeline';

/**
 * The workshop: how the instruments' solids are cut.
 *
 * Everything is an outline (a convex plan with a fillet at each corner) swept through a profile: the section a
 * cutter would leave, as offsets from that outline and heights. One operation gives a chamfered plate, a pocket
 * with its walls, a half-round moulding, a key cap with a tapered skirt and a dished top; corners stay concentric
 * because the fillets grow and shrink with the offset, as they do under a real tool.
 *
 * Each vertex also carries what the finishes need and a generic primitive does not have:
 *   `ao`       how open it is to the light (written in the profile: low at the foot of a wall, 1 on an edge);
 *   `tangent`  the way the metal was brushed, for anisotropic highlights.
 *
 * Solids stand in the XY plane, facing +z. `lieDown` lays them flat (face up, their top edge towards −z).
 */

/** A corner of a convex plan, counter-clockwise, with its fillet. */
interface Corner {
  x: number;
  y: number;
  r: number;
}
export type Outline = Corner[];

/** A w × h plan with rounded corners. */
export function rounded(w: number, h: number, r: number): Outline {
  const x = w / 2;
  const y = h / 2;
  return [
    { x: -x, y: -y, r },
    { x, y: -y, r },
    { x, y, r },
    { x: -x, y, r },
  ];
}

/** A w × h plan with its corners cut at 45° (tl, tr, br, bl), each edge of the cut eased by `r`. */
export function clipped(w: number, h: number, cut: number | [number, number, number, number], r = 0.02): Outline {
  const [tl, tr, br, bl] = typeof cut === 'number' ? [cut, cut, cut, cut] : cut;
  const x = w / 2;
  const y = h / 2;
  const out: Outline = [];
  const corner = (px: number, py: number, c: number, sx: number, sy: number, first: 'x' | 'y'): void => {
    if (c < 1e-4) {
      out.push({ x: px, y: py, r });
      return;
    }
    const a = { x: px - sx * c, y: py, r };
    const b = { x: px, y: py - sy * c, r };
    if (first === 'x') out.push(a, b);
    else out.push(b, a);
  };
  corner(-x, -y, bl, -1, -1, 'y');
  corner(x, -y, br, 1, -1, 'x');
  corner(x, y, tr, 1, 1, 'y');
  corner(-x, y, tl, -1, 1, 'x');
  return out;
}

/** The same plan moved outwards by `d` (negative: inwards), its corners concentric. */
export function grow(o: Outline, d: number): Outline {
  const n = o.length;
  return o.map((c, i) => {
    const p = o[(i + n - 1) % n]!;
    const q = o[(i + 1) % n]!;
    const a = Math.hypot(c.x - p.x, c.y - p.y) || 1;
    const b = Math.hypot(q.x - c.x, q.y - c.y) || 1;
    const [ax, ay] = [(c.y - p.y) / a, -(c.x - p.x) / a];
    const [bx, by] = [(q.y - c.y) / b, -(q.x - c.x) / b];
    const k = d / (1 + ax * bx + ay * by);
    return { x: c.x + (ax + bx) * k, y: c.y + (ay + by) * k, r: Math.max(0.0004, c.r + d) };
  });
}

/** A disc. */
export function disc(r: number): Outline {
  return rounded(2 * r, 2 * r, r);
}

interface RingPoint {
  x: number;
  y: number;
  nx: number;
  ny: number;
}

/** The outline moved outwards by `d`, sampled: always the same number of points, so rings can be joined. */
function ring(o: Outline, d: number, segs: number): RingPoint[] {
  const n = o.length;
  const pts: RingPoint[] = [];
  // On a disc the four straight portions have zero length. Keep the vertex budget of
  // the rounded square but spend it evenly on the circumference. Repeating the end
  // of each quadrant here would give eight collapsed triangles per band of every stud.
  if (n === 4 && o.every(p => p.r === Math.abs(p.x) && p.r === Math.abs(p.y))) {
    const r = Math.max(0.0004, o[0]!.r + d);
    const count = 4 * (segs + 1);
    for (let j = 0; j < count; j++) {
      const a = Math.PI + 2 * Math.PI * j / count;
      const nx = Math.cos(a), ny = Math.sin(a);
      pts.push({ x: r * nx, y: r * ny, nx, ny });
    }
    return pts;
  }
  for (let i = 0; i < n; i++) {
    const p = o[(i + n - 1) % n]!;
    const c = o[i]!;
    const q = o[(i + 1) % n]!;
    const nrm = (a: Corner, b: Corner): [number, number] => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const l = Math.hypot(dx, dy) || 1;
      return [dy / l, -dx / l];
    };
    const [ax, ay] = nrm(p, c);
    const [bx, by] = nrm(c, q);
    const r = Math.max(0.0004, c.r + d);
    const k = (d - r) / (1 + ax * bx + ay * by);
    const cx = c.x + (ax + bx) * k;
    const cy = c.y + (ay + by) * k;
    const a0 = Math.atan2(ay, ax);
    let da = Math.atan2(by, bx) - a0;
    while (da < 0) da += Math.PI * 2;
    if (da > Math.PI) da -= Math.PI * 2;
    for (let s = 0; s <= segs; s++) {
      const a = a0 + (da * s) / segs;
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      pts.push({ x: cx + nx * r, y: cy + ny * r, nx, ny });
    }
  }
  return pts;
}

/** A point of a section: offset from the outline (+ out), height, openness to the light. */
export type Section = [d: number, z: number, ao?: number][];

/** A quarter round of radius `r` from angle `a0` to `a1` (0 = outwards, 90 = up), centred on (cd, cz). */
export function arc(cd: number, cz: number, r: number, a0: number, a1: number, n = 5, ao = 1, squash = 1): Section {
  const out: Section = [];
  for (let i = 0; i <= n; i++) {
    const a = THREE.MathUtils.degToRad(a0 + ((a1 - a0) * i) / n);
    out.push([cd + Math.cos(a) * r, cz + Math.sin(a) * r * squash, ao]);
  }
  return out;
}

export interface LoftOptions {
  /** close the last ring with a face (it looks up) */
  cap?: boolean;
  /** points along each corner */
  segs?: number;
  /** turns sharper than this stay sharp, in degrees */
  crease?: number;
  /** the brushing: along x over the whole part, or following the outline (a moulding) */
  brush?: 'x' | 'along';
  /** openness of the middle of the cap (its rim has the last section point's) */
  capAo?: number;
}

/**
 * Sweeps a section around an outline. The section runs from the back of the part up its outer side and inwards
 * over the face (then down into a pocket, if any): the surface is always on its left.
 */
export function loft(o: Outline, section: Section, opts: LoftOptions = {}): THREE.BufferGeometry {
  const { cap = false, segs = 5, crease = 32, brush = 'x', capAo } = opts;
  // the section's rows: a point with two normals (a sharp turn) gives two rows
  const pts = section.filter((p, i) => i === 0 || Math.hypot(p[0] - section[i - 1]![0], p[1] - section[i - 1]![1]) > 1e-6);
  const seg = pts.slice(1).map((p, i) => {
    const q = pts[i]!;
    const dd = p[0] - q[0];
    const dz = p[1] - q[1];
    const l = Math.hypot(dd, dz) || 1;
    return [dz / l, -dd / l] as [number, number];
  });
  const cosCrease = Math.cos(THREE.MathUtils.degToRad(crease));
  interface Row {
    d: number;
    z: number;
    ao: number;
    n: [number, number];
    v: number;
    /** not joined to the row before it */
    split: boolean;
  }
  const rows: Row[] = [];
  let run = 0;
  pts.forEach((p, i) => {
    const before = seg[i - 1];
    const after = seg[i];
    if (i) run += Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]);
    const base = { d: p[0], z: p[1], ao: p[2] ?? 1, v: run };
    if (before && after && before[0] * after[0] + before[1] * after[1] < cosCrease) {
      rows.push({ ...base, n: before, split: false }, { ...base, n: after, split: true });
      return;
    }
    const a = before ?? after!;
    const b = after ?? before!;
    const nx = a[0] + b[0];
    const nz = a[1] + b[1];
    const l = Math.hypot(nx, nz) || 1;
    rows.push({ ...base, n: [nx / l, nz / l], split: false });
  });

  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const tangent: number[] = [];
  const ao: number[] = [];
  const index: number[] = [];
  const t = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const push = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number, a: number, tx: number, ty: number): void => {
    position.push(x, y, z);
    normal.push(nx, ny, nz);
    uv.push(u, v);
    ao.push(a);
    nrm.set(nx, ny, nz);
    if (brush === 'along') t.set(tx, ty, 0);
    else if (Math.abs(nx) > 0.92) t.set(0, 1, 0);
    else t.set(1, 0, 0);
    t.addScaledVector(nrm, -t.dot(nrm)).normalize();
    tangent.push(t.x, t.y, t.z, 1);
  };
  let count = 0;
  let last: RingPoint[] = [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i]!;
    const R = ring(o, row.d, segs);
    last = R;
    count = R.length;
    let u = 0;
    for (let j = 0; j <= count; j++) {
      const p = R[j % count]!;
      if (j) {
        const q = R[j - 1]!;
        u += Math.hypot(p.x - q.x, p.y - q.y);
      }
      push(p.x, p.y, row.z, p.nx * row.n[0], p.ny * row.n[0], row.n[1], u, row.v, row.ao, -p.ny, p.nx);
    }
    if (i && !row.split) {
      const a = (i - 1) * (count + 1);
      const b = i * (count + 1);
      for (let j = 0; j < count; j++) index.push(a + j, a + j + 1, b + j + 1, a + j, b + j + 1, b + j);
    }
  }
  if (cap) {
    const end = rows[rows.length - 1]!;
    const base = position.length / 3;
    // Outlines are convex, but can be offset (e.g. the table's two end covers). The
    // origin may lie far outside them. A mean of points on the final contour is inside.
    let cx = 0, cy = 0;
    for (const p of last) { cx += p.x; cy += p.y; }
    cx /= count;
    cy /= count;
    push(cx, cy, end.z, 0, 0, 1, cx, cy, capAo ?? end.ao, 1, 0);
    for (const p of last) push(p.x, p.y, end.z, 0, 0, 1, p.x, p.y, end.ao, 1, 0);
    for (let j = 0; j < count; j++) index.push(base, base + 1 + j, base + 1 + ((j + 1) % count));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('tangent', new THREE.Float32BufferAttribute(tangent, 4));
  g.setAttribute('ao', new THREE.Float32BufferAttribute(ao, 1));
  g.setIndex(index);
  return g;
}

/** A plate `depth` thick, its face at z = 0, its edge eased by a quarter round `b`. */
export function slab(o: Outline, depth: number, b = 0.014, opts: LoftOptions = {}): THREE.BufferGeometry {
  return loft(o, [[0, -depth, 0.6], ...arc(-b, -b, b, 0, 90, 4)], { cap: true, ...opts });
}

/** A half-round moulding lying on z = 0, `width` wide, its outer edge on the outline. */
export function moulding(o: Outline, width: number, height = width / 2, n = 10): THREE.BufferGeometry {
  const r = width / 2;
  const s = arc(-r, 0, r, 0, 180, n, 1, height / r);
  s[0]![2] = 0.45;
  s[n]![2] = 0.45;
  return loft(o, s, { brush: 'along', segs: 6 });
}

/** A flat sheet with openings (rounded rectangles), face at z = 0. */
export function pierced(o: Outline, holes: { x: number; y: number; w: number; h: number; r: number }[]): THREE.BufferGeometry {
  const s = new THREE.Shape(ring(o, 0, 5).map((p) => new THREE.Vector2(p.x, p.y)));
  for (const k of holes) s.holes.push(new THREE.Path(ring(rounded(k.w, k.h, k.r), 0, 5).map((p) => new THREE.Vector2(p.x + k.x, p.y + k.y)).reverse()));
  return finish(new THREE.ShapeGeometry(s));
}

/**
 * A socket screw in its cup washer, standing on z = 0: the washer's turned lip, the bevelled head sunk in it, the
 * hexagon cut into the head. `turn` sets the hexagon (no two screws are driven to the same angle).
 * The four pins on a well use two samples per flat, the deck four and instrument close-ups eight.
 */
export function screw(r: number, turn = 0, segments: 12 | 24 | 48 = 48): { seat: THREE.BufferGeometry; head: THREE.BufferGeometry } {
  const seat = loft(
    disc(r),
    segments === 12
      ? [[r * 0.56, 0, 0.45], [r * 0.34, r * 0.37, 1], [r * 0.19, r * 0.37, 1], [-r * 0.04, r * 0.06, 0.1]]
      : [[r * 0.56, 0, 0.45], [r * 0.5, r * 0.2, 0.9], [r * 0.4, r * 0.34, 1], [r * 0.26, r * 0.38, 1], [r * 0.05, r * 0.14, 0.3], [-r * 0.04, r * 0.06, 0.1]],
    { segs: segments === 12 ? 2 : segments === 24 ? 4 : 7, brush: 'along', crease: 50 },
  );
  const n = segments;
  const hex = r * 0.46;
  const inner = (a: number): number => {
    const s = Math.PI / 3;
    const k = (((a - turn) % s) + s) % s;
    return (hex * Math.cos(s / 2)) / Math.cos(k - s / 2);
  };
  const position: number[] = [];
  const normal: number[] = [];
  const ao: number[] = [];
  const index: number[] = [];
  const top = r * 0.3;
  const deep = r * 0.03;
  const b = r * 0.14;
  const strip = (f: (a: number) => [number, number, number, number, number, number, number], g: (a: number) => [number, number, number, number, number, number, number]): void => {
    const at = position.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = turn + (i / n) * Math.PI * 2;
      for (const [x, y, z, nx, ny, nz, o] of [f(a), g(a)]) {
        position.push(x, y, z);
        normal.push(nx, ny, nz);
        ao.push(o);
      }
    }
    for (let i = 0; i < n; i++) index.push(at + 2 * i, at + 2 * i + 2, at + 2 * i + 3, at + 2 * i, at + 2 * i + 3, at + 2 * i + 1);
  };
  const c = Math.cos;
  const s = Math.sin;
  const k = Math.SQRT1_2;
  // the head's bevel, its turned face, the socket's walls and floor
  strip((a) => [c(a) * r, s(a) * r, top - b, c(a) * k, s(a) * k, k, 0.7], (a) => [c(a) * (r - b), s(a) * (r - b), top, c(a) * k, s(a) * k, k, 1]);
  strip((a) => [c(a) * (r - b), s(a) * (r - b), top, 0, 0, 1, 1], (a) => [c(a) * inner(a), s(a) * inner(a), top, 0, 0, 1, 0.9]);
  // The socket has six flat walls, independent of the outside turning. A fan closes
  // the bottom without the collapsed triangles of a strip converging on the axis.
  const centre = position.length / 3;
  position.push(0, 0, deep);
  normal.push(0, 0, 1);
  ao.push(0.16);
  for (let i = 0; i < 6; i++) {
    const a = turn + i * Math.PI / 3;
    const b = a + Math.PI / 3;
    const x0 = c(a) * hex, y0 = s(a) * hex, x1 = c(b) * hex, y1 = s(b) * hex;
    const at = position.length / 3;
    position.push(x0, y0, top, x1, y1, top, x1, y1, deep, x0, y0, deep, x0, y0, deep, x1, y1, deep);
    for (let j = 0; j < 4; j++) normal.push(-c((a + b) / 2), -s((a + b) / 2), 0);
    normal.push(0, 0, 1, 0, 0, 1);
    ao.push(0.5, 0.5, 0.08, 0.08, 0.1, 0.1);
    index.push(at, at + 1, at + 2, at, at + 2, at + 3, at + 4, at + 5, centre);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setAttribute('ao', new THREE.Float32BufferAttribute(ao, 1));
  g.setIndex(index);
  return { seat, head: finish(g) };
}

/** Gives a generic geometry what the finishes read (openness 1, brushing along x) where it lacks it. */
export function finish(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  if (!g.index) g.setIndex([...Array(n).keys()]);
  if (!g.getAttribute('uv')) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  if (!g.getAttribute('ao')) g.setAttribute('ao', new THREE.Float32BufferAttribute(new Float32Array(n).fill(1), 1));
  if (!g.getAttribute('tangent')) {
    const nor = g.getAttribute('normal');
    const t = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      // turned parts (a screw's head) have no better direction than this one
      if (Math.abs(nor.getX(i)) > 0.92) t[i * 4 + 1] = 1;
      else t[i * 4] = 1;
      t[i * 4 + 3] = 1;
    }
    g.setAttribute('tangent', new THREE.Float32BufferAttribute(t, 4));
  }
  return g;
}

/** Lay a standing part flat: its face looks up (+y), its top edge points to −z. */
export function lieDown(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.rotateX(-Math.PI / 2);
  return g;
}

const CASTER = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
CASTER.name = 'caster';

/** One mesh of all the given parts that does nothing but throw their shadow, for lamps that look at `layer`. */
function silhouette(parts: readonly THREE.BufferGeometry[], layer: number, flat: boolean): THREE.Mesh {
  const g = mergeGeometries(
    parts.map((p) => new THREE.BufferGeometry().setAttribute('position', p.getAttribute('position')).setIndex(p.index)),
    false,
  );
  if (!g) throw new Error('instruments: nothing to throw a shadow');
  if (flat) lieDown(g);
  const m = new THREE.Mesh(g, CASTER);
  m.castShadow = true;
  m.layers.set(layer);
  return m;
}

/**
 * A set of parts bolted together: they share the group they are built into, and everything in one finish is one
 * mesh (one draw, one shadow draw), however many screws it has.
 */
export class Assembly {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  constructor(private readonly flat = false) {}

  /**
   * Adds a part at (x, y, z) of the standing plan, optionally turned by `roll` in it. A flat assembly is laid down
   * as a whole by `into`.
   */
  add(g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, roll = 0): this {
    if (roll) g.rotateZ(roll);
    g.translate(x, y, z);
    const list = this.parts.get(m);
    if (list) list.push(finish(g));
    else this.parts.set(m, [finish(g)]);
    return this;
  }

  /** Screws at the given points of the plan. */
  screws(at: [number, number][], r: number, seat: THREE.Material, head: THREE.Material, z = 0, segments: 24 | 48 = 48): this {
    at.forEach(([x, y], i) => {
      const s = screw(r, 0.35 + i * 1.7, segments);
      this.add(s.seat, seat, x, y, z);
      this.add(s.head, head, x, y, z);
    });
    return this;
  }

  /**
   * Build the parts into `parent`, a mesh per finish. The grain of the finishes is cut for parts the camera sees from
   * the table's distance: one it comes closer to (or one measured in another unit) is machined `fine` times bigger
   * and shown smaller, so its grain is that much finer.
   *
   * `shadow` may be a layer instead: the whole assembly then throws its shadow as one more mesh (one shadow draw,
   * however many finishes), which only a lamp whose shadow camera looks at that layer ever sees.
   */
  into(parent: THREE.Object3D, shadow: boolean | number = true, fine = 1): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    if (typeof shadow === 'number') parent.add(silhouette([...this.parts.values()].flat(), shadow, this.flat));
    for (const [mat, list] of this.parts) {
      const g = list.length === 1 ? list[0]! : mergeGeometries(list, false);
      if (!g) throw new Error('instruments: parts of one finish must share their attributes');
      if (this.flat) lieDown(g);
      const m = new THREE.Mesh(g, mat);
      if (fine !== 1) {
        g.scale(fine, fine, fine);
        m.scale.setScalar(1 / fine);
      }
      m.castShadow = shadow === true;
      m.receiveShadow = true;
      parent.add(m);
      out.push(m);
    }
    // At seams the front faces can share a depth. Keep the original depth sort for
    // their normals, but all finishes cast the same solid silhouette.
    if (shadow === true) batchSolids(out, 'shadows');
    return out;
  }
}
