import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  abs,
  attribute,
  cameraPosition,
  clamp,
  cos,
  cross,
  float,
  fwidth,
  length,
  max,
  min,
  mix,
  modelWorldMatrixInverse,
  mx_noise_float,
  mx_worley_noise_vec2,
  normalLocal,
  positionGeometry,
  positionLocal,
  sin,
  smoothstep,
  step,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import type { Slab } from '../engine/SlabFactory';
import { aaLine } from '../engine/materials';
import { SLAB } from '../engine/layout';

/**
 * Shattered crystal. When a slab loses a clash its glass really breaks:
 *
 *  - the pane is cut into ~70 polygonal shards by a radial Voronoi web centred on the impact (small crushed
 *    shards at the crater, long radial splinters further out, like tempered glass hit by a point load);
 *  - the shards in the crater let go: they pop towards the viewer, tumble and fall through the slab's own
 *    gravity, fading away, and leave a ragged hole over the portrait;
 *  - the rest stay in the pane, each tilted a few milliradians, so every facet catches the light on its own
 *    (the glints sweep across the shards as the card or the camera moves, which matters most in the
 *    close-up inspection);
 *  - cracks are drawn as a dark core with a bright chamfer on both sides: they read on a white portrait as well
 *    as on a black one, which additive-only fissures never did. A hot glow in the winner's colour runs
 *    along them for a second and cools to the frosty scar that stays until the table is cleared.
 *
 * Pooled: a fixed set of meshes, one compiled program, built at boot; a strike only swaps the geometry.
 * The plane sits ~1 mm in front of the crystal pane.
 */

/** Glass pane the shards are cut from (matches SlabFactory's crystal: W−0.1 × H−0.1, inset 12 mm). */
const HX = (SLAB.W - 0.1) / 2 - 0.012;
const HY = (SLAB.H - 0.1) / 2 - 0.012;
const CORNER_CUT: Record<string, number> = { common: 0.03, rare: 0.026, epic: 0.062, mythic: 0.05 };
/** Gravity in slab-local units/s² (−y). */
const GRAVITY = 6.2;
/** How long a fallen shard lives, seconds after it lets go. */
const FALL_LIFE = 1.05;

const floatU = (v: number) => uniform(v);
const colorU = (hex: string) => uniform(new THREE.Color(hex));
const vec2U = () => uniform(new THREE.Vector2(0, 0));

type Pt = [number, number];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Keeps the part of a convex polygon with nx·x + ny·y ≤ c. */
function clip(poly: Pt[], nx: number, ny: number, c: number): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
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

export interface ShardField {
  geometry: THREE.BufferGeometry;
  /** radius around the impact within which every shard fell */
  holeR: number;
  shards: number;
  fallen: number;
}

/**
 * Cuts the pane into shards around `at` (slab-local x, y) and bakes everything the shader needs per vertex.
 * `power` 0..1 widens the crater. Deterministic for a given seed.
 */
export function buildShards(seed: number, at: readonly [number, number], cut: number, power: number): ShardField {
  const rng = mulberry32(seed);
  const [ax, ay] = at;

  const pane: Pt[] = [
    [-HX + cut, -HY],
    [HX - cut, -HY],
    [HX, -HY + cut],
    [HX, HY - cut],
    [HX - cut, HY],
    [-HX + cut, HY],
    [-HX, HY - cut],
    [-HX, -HY + cut],
  ];
  // half-planes of the (convex, counter-clockwise) pane: keep n·p ≤ c
  const planes = pane.map((v, j) => {
    const w = pane[(j + 1) % pane.length]!;
    const nx = w[1] - v[1];
    const ny = -(w[0] - v[0]);
    const l = Math.hypot(nx, ny);
    return { nx: nx / l, ny: ny / l, c: (nx * v[0] + ny * v[1]) / l };
  });
  const onBorder = (a: Pt, b: Pt): boolean =>
    planes.some((h) => Math.abs(h.nx * a[0] + h.ny * a[1] - h.c) < 1e-6 && Math.abs(h.nx * b[0] + h.ny * b[1] - h.c) < 1e-6);
  let reachR = 0;
  for (const v of pane) reachR = Math.max(reachR, Math.hypot(v[0] - ax, v[1] - ay));

  /*
   * Spider-web fracture of a point load: continuous radial cracks running out to the frame, bridged by
   * concentric arcs that get sparser outwards (so the outer shards are long splinters). Every crack is
   * generated once and shared by the two shards on either side, so neighbouring edges match exactly,
   * wiggles included.
   */
  const nRad = 13 + Math.floor(rng() * 5);
  const a0 = rng() * Math.PI * 2;
  const theta: number[] = [];
  for (let i = 0; i < nRad; i++) theta.push(a0 + ((i + (rng() - 0.5) * 0.62) / nRad) * Math.PI * 2);
  theta.sort((x, y) => x - y);
  const radii: number[] = [0];
  let r = 0.026 + rng() * 0.012;
  while (radii[radii.length - 1]! < reachR) {
    radii.push(r);
    r *= 1.4 + rng() * 0.24;
  }
  // the last ring is closed by straight chords: push it far enough out that they never cut into the pane
  radii[radii.length - 1] = Math.max(radii[radii.length - 1]!, reachR) * 1.15;
  const nRing = radii.length;
  const polar = (ang: number, rad: number): Pt => [ax + Math.cos(ang) * rad, ay + Math.sin(ang) * rad];

  // radial crack i: a node on every ring (angular wobble) and a kinked midpoint between rings
  const node: Pt[][] = [];
  const mid: Pt[][] = [];
  for (let i = 0; i < nRad; i++) {
    const row: Pt[] = [];
    const mrow: Pt[] = [];
    for (let k = 0; k < nRing; k++) {
      const wob = k === 0 ? 0 : (rng() - 0.5) * 0.11;
      row.push(k === 0 ? [ax, ay] : polar(theta[i]! + wob, radii[k]!));
    }
    for (let k = 0; k < nRing - 1; k++) {
      const p0 = row[k]!;
      const p1 = row[k + 1]!;
      const dx = p1[0] - p0[0];
      const dy = p1[1] - p0[1];
      const kink = (rng() - 0.5) * 0.16;
      const t = 0.35 + rng() * 0.3;
      mrow.push([p0[0] + dx * t - dy * kink, p0[1] + dy * t + dx * kink]);
    }
    node.push(row);
    mid.push(mrow);
  }
  // concentric crack (i, k) between radials i and i+1 on ring k: sampled arc with radial jitter, or absent
  const ring: (Pt[] | null)[][] = [];
  for (let i = 0; i < nRad; i++) {
    const col: (Pt[] | null)[] = [];
    const t0 = theta[i]!;
    const t1 = i + 1 < nRad ? theta[i + 1]! : theta[0]! + Math.PI * 2;
    for (let k = 0; k < nRing; k++) {
      const keep = k === 0 || k <= 2 || rng() < Math.max(0.28, 0.82 - k * 0.07);
      if (!keep || k === nRing - 1) {
        col.push(k === nRing - 1 ? [] : null);
        continue;
      }
      if (k === 0) {
        col.push([]);
        continue;
      }
      const arc = radii[k]! * (t1 - t0);
      const m = Math.max(1, Math.ceil(arc / 0.045));
      const pts: Pt[] = [];
      for (let s = 1; s < m; s++) {
        const u = s / m;
        const ang = t0 + (t1 - t0) * u;
        pts.push(polar(ang, radii[k]! * (1 + (rng() - 0.5) * 0.09)));
      }
      col.push(pts);
    }
    ring.push(col);
  }

  const holeR = 0.09 + power * 0.07;
  const pos: number[] = [];
  const nor: number[] = [];
  const shard: number[] = [];
  const mot: number[] = [];
  const axis: number[] = [];
  const dist: number[] = [];
  const seedA: number[] = [];
  let shards = 0;
  let fallenCount = 0;

  const emit = (raw: Pt[]): void => {
    let poly = raw;
    for (const h of planes) {
      poly = clip(poly, h.nx, h.ny, h.c);
      if (poly.length < 3) return;
    }
    // area centroid (the arcs are densely sampled: a vertex average would lean towards them)
    let A = 0;
    let cx = 0;
    let cy = 0;
    for (let j = 0; j < poly.length; j++) {
      const p = poly[j]!;
      const q = poly[(j + 1) % poly.length]!;
      const cr = p[0] * q[1] - q[0] * p[1];
      A += cr;
      cx += (p[0] + q[0]) * cr;
      cy += (p[1] + q[1]) * cr;
    }
    if (Math.abs(A) < 1e-7) return;
    cx /= 3 * A;
    cy /= 3 * A;
    const dI = Math.hypot(cx - ax, cy - ay);
    shards++;

    // static pose: a few milliradians of tilt (more at the crater), a hair of lift
    const sig = 0.01 + 0.06 * (1 - smooth(0, 0.95, dI));
    const tx = (rng() + rng() - 1) * sig * 1.5;
    const ty = (rng() + rng() - 1) * sig * 1.5;
    const zOff = rng() * 0.0012 * (1 - smooth(0, 0.8, dI));
    const nl = Math.hypot(tx, ty, 1);
    const fallen = dI < holeR || (dI < holeR * 1.6 && rng() < 0.3);
    if (fallen) fallenCount++;

    // per-shard motion: outwards from the impact, towards the viewer, tumbling
    const dirx = dI > 1e-4 ? (cx - ax) / dI : rng() - 0.5;
    const diry = dI > 1e-4 ? (cy - ay) / dI : rng() - 0.5;
    const speed = 0.12 + rng() * 0.42;
    const vx = dirx * speed;
    const vy = diry * speed + rng() * 0.25;
    const vz = 0.45 + rng() * 0.75;
    const spin = (rng() - 0.5) * 15;
    let kx = rng() - 0.5;
    let ky = rng() - 0.5;
    let kz = (rng() - 0.5) * 0.4;
    const kl = Math.hypot(kx, ky, kz) || 1;
    kx /= kl;
    ky /= kl;
    kz /= kl;
    const delay = 0.04 + (dI / holeR) * 0.11 + rng() * 0.07;
    const seedV = rng();

    const push = (x: number, y: number, d: number): void => {
      pos.push(x, y, zOff - (tx * (x - cx) + ty * (y - cy)));
      nor.push(-tx / nl, -ty / nl, 1 / nl);
      shard.push(cx, cy, fallen ? 1 : 0, delay);
      mot.push(vx, vy, vz, spin);
      axis.push(kx, ky, kz);
      dist.push(d);
      seedA.push(seedV);
    };
    for (let j = 0; j < poly.length; j++) {
      const a = poly[j]!;
      const b = poly[(j + 1) % poly.length]!;
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const el = Math.hypot(ex, ey);
      if (el < 1e-6) continue;
      const h = Math.abs(ex * (cy - a[1]) - ey * (cx - a[0])) / el;
      // the pane's own edge against the frame is not a crack: keep the distance flat there (no line)
      const e = onBorder(a, b) ? h : 0;
      push(cx, cy, h);
      push(a[0], a[1], e);
      push(b[0], b[1], e);
    }
  };

  for (let i = 0; i < nRad; i++) {
    const i1 = (i + 1) % nRad;
    let kS = 0;
    for (let k = 1; k < nRing; k++) {
      if (ring[i]![k] === null) continue;
      const poly: Pt[] = [];
      // inner boundary: ring kS from radial i to radial i+1 (just the impact point for the first cell)
      if (kS === 0) poly.push([ax, ay]);
      else {
        poly.push(node[i]![kS]!);
        poly.push(...ring[i]![kS]!);
      }
      // out along radial i+1
      for (let q = kS; q < k; q++) {
        if (q > kS || kS > 0) poly.push(node[i1]![q]!);
        poly.push(mid[i1]![q]!);
      }
      poly.push(node[i1]![k]!);
      // back along ring k
      poly.push(...[...ring[i]![k]!].reverse());
      // in along radial i
      for (let q = k; q > kS; q--) {
        poly.push(node[i]![q]!);
        poly.push(mid[i]![q - 1]!);
      }
      emit(poly);
      kS = k;
    }
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('aShard', new THREE.Float32BufferAttribute(shard, 4));
  g.setAttribute('aMot', new THREE.Float32BufferAttribute(mot, 4));
  g.setAttribute('aAxis', new THREE.Float32BufferAttribute(axis, 3));
  g.setAttribute('aDist', new THREE.Float32BufferAttribute(dist, 1));
  g.setAttribute('aSeed', new THREE.Float32BufferAttribute(seedA, 1));
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0.3), 3.2);
  return { geometry: g, holeR, shards, fallen: fallenCount };
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

interface Decal {
  mesh: THREE.Mesh;
  grow: ReturnType<typeof floatU>;
  heat: ReturnType<typeof floatU>;
  scar: ReturnType<typeof floatU>;
  fall: ReturnType<typeof floatU>;
  color: ReturnType<typeof colorU>;
  center: ReturnType<typeof vec2U>;
  slab: Slab | null;
  tl: gsap.core.Timeline | null;
  stamp: number;
}

export interface CrackStrike {
  color?: THREE.ColorRepresentation;
  /** Impact point on the face, slab units from the centre. */
  at?: readonly [number, number];
  /** Seconds the fissures stay hot. */
  duration?: number;
  /** Legacy brightness of the scar; > 0.27 counts as a heavy blow. */
  scar?: number;
  /** 0..1: how violent the blow is (crater size). Defaults from `scar`. */
  power?: number;
}

/** Rodrigues rotation of v about unit axis k by angle a. */
function rotate(v: THREE.Node<'vec3'>, k: THREE.Node<'vec3'>, a: THREE.Node<'float'>) {
  const c = cos(a);
  return v.mul(c).add(cross(k, v).mul(sin(a))).add(k.mul(k.dot(v)).mul(float(1).sub(c)));
}

export class CrackDecals {
  /** Idle decals keep the real attribute layout for shader warmup but draw no triangles. */
  readonly holder = new THREE.Group();
  private readonly parked = buildShards(1000, [0, 0.12], 0.03, 0.5).geometry;
  private readonly decals: Decal[] = [];
  private clock = 0;

  constructor(parent: THREE.Object3D, count = 8) {
    this.holder.name = 'crack-decals';
    this.holder.position.set(0, -60, 0);
    this.parked.setDrawRange(0, 0);
    parent.add(this.holder);
    for (let i = 0; i < count; i++) this.decals.push(this.build());
  }

  private build(): Decal {
    const grow = floatU(0);
    const heat = floatU(0);
    const scar = floatU(0);
    const fall = floatU(0);
    const color = colorU('#FFF2DC');
    const center = vec2U();

    const aShard = attribute('aShard', 'vec4');
    const aMot = attribute('aMot', 'vec4');
    const aAxis = attribute('aAxis', 'vec3');
    const aDist = attribute('aDist', 'float');
    const aSeed = attribute('aSeed', 'float');

    const mat = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });

    /* vertex: shards that let go rotate about their centroid and fall; the rest keep their baked tilt */
    const t = max(fall.sub(aShard.w), 0.0);
    const go = step(0.5, aShard.z).mul(step(0.00001, t));
    const c3 = vec3(aShard.x, aShard.y, 0.0);
    const rel = positionGeometry.sub(c3);
    const moved = c3
      .add(rotate(rel, aAxis, aMot.w.mul(t)))
      .add(vec3(aMot.x.mul(t), aMot.y.mul(t).sub(t.mul(t).mul(0.5 * GRAVITY)), aMot.z.mul(t)));
    mat.positionNode = mix(positionGeometry, moved, go);

    /* fragment */
    const p2 = positionGeometry.xy;
    const q = p2.sub(center);
    const dC = length(q);
    const d = aDist;
    const aa = fwidth(d).max(1e-6);

    // crack half-width in slab units: ~3 mm at the crater, a hairline at the frame, never under ~0.6 px
    const w = max(mix(float(0.0026), float(0.0008), smoothstep(0.0, 0.9, dC)), aa.mul(0.6));
    // sub-pixel cracks fade instead of breaking into dots
    const thin = clamp(w.div(aa.mul(0.6)), 0.0, 1.0);
    const gap = smoothstep(w.add(aa.mul(0.75)), w.sub(aa.mul(0.25)).max(0.0), d);
    // the fracture faces catch the light on both sides of the core; a little dispersion splits the fringe
    const rimW = w.mul(2.4).add(aa);
    const rimR = smoothstep(rimW, w, d.sub(w.mul(0.35))).mul(float(1).sub(gap));
    const rimG = smoothstep(rimW, w, d).mul(float(1).sub(gap));
    const rimB = smoothstep(rimW, w, d.add(w.mul(0.35))).mul(float(1).sub(gap));
    // brightness wanders along every crack (the fracture face twists): some runs flash, some stay dark
    const along = mx_noise_float(vec3(p2.mul(34.0), aSeed.mul(9.0))).mul(0.5).add(0.5);
    const rimGain = along.mul(along).mul(1.25).add(0.18).mul(thin);

    // crushed zone round the crater: a fine web of micro-fractures (frosted), crisp up close, a haze from afar
    const crushMask = smoothstep(0.2, 0.06, dC);
    const wor = mx_worley_noise_vec2(p2.mul(85.0));
    const crush = aaLine(wor.y.sub(wor.x), 0.05).mul(crushMask);

    // facets: each shard's own mirror normal catches two fixed lights; moves with the view
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const v = eye.normalize();
    const n = normalLocal.normalize();
    const h1 = v.add(vec3(0.06, 0.11, 1.0).normalize()).normalize();
    const h2 = v.add(vec3(-0.09, -0.04, 1.0).normalize()).normalize();
    // a broad sheen (neighbouring shards differ in tone) plus a razor flash (one shard at a time)
    const sheen = max(n.dot(h1), 0.0).pow(520.0).mul(0.5);
    const flash = max(n.dot(h1), 0.0)
      .pow(2600.0)
      .add(max(n.dot(h2), 0.0).pow(2100.0).mul(0.6));
    const facet = sheen.add(flash.mul(0.8)).mul(aSeed.mul(0.8).add(0.4));

    const life = t;
    const fade = float(1).sub(smoothstep(FALL_LIFE * 0.5, FALL_LIFE, life));
    const vis = mix(float(1), fade, go);

    const reach = grow.mul(1.3);
    const front = smoothstep(reach, reach.sub(0.2), dC);
    const CR = 0.012;
    const bq = abs(p2).sub(vec2(HX - CR + 0.002, HY - CR + 0.002));
    const sdPane = length(max(bq, 0.0)).add(min(max(bq.x, bq.y), 0.0)).sub(CR);
    const pa = fwidth(sdPane).max(1e-5);
    const borderClip = smoothstep(pa, pa.negate(), sdPane);

    const fillCol = vec3(0.86, 0.9, 0.96).mul(facet.mul(2.2).add(0.7));
    const fillA = float(0.012).add(aSeed.mul(0.018)).add(facet.mul(0.42)).clamp(0, 0.6);
    const rimCol = vec3(rimR, rimG, rimB).mul(rimGain).mul(facet.mul(1.5).add(1.0));
    const rim = rimG.mul(rimGain);
    const dark = vec3(0.012, 0.014, 0.02);

    // heat: the cracks run hot in the winner's colour, strongest near the crater
    const lineMask = max(gap.mul(thin), rimG);
    const near = smoothstep(1.1, 0.0, dC).mul(0.75).add(0.25);
    const hotAmt = lineMask.mul(heat).mul(near);
    const hot = color.mul(hotAmt.mul(3.4)).add(vec3(1.0, 0.94, 0.84).mul(hotAmt.mul(hotAmt)).mul(1.8));
    const star = smoothstep(0.07, 0.0, dC).mul(heat);

    let col = fillCol.add(rimCol.mul(0.95));
    col = mix(col, dark, gap.mul(thin).mul(0.85));
    col = col.add(vec3(0.92, 0.95, 1.0).mul(crush.mul(0.55)));
    col = col.add(hot).add(vec3(1.0, 0.94, 0.84).mul(star.mul(4.0)));
    const alpha = max(
      max(fillA.add(crushMask.mul(0.05)), rim.mul(0.62)),
      max(gap.mul(thin).mul(0.7), max(crush.mul(0.5), max(hotAmt.mul(0.9), star))),
    );

    const level = max(scar, heat);
    mat.colorNode = col;
    mat.opacityNode = clamp(alpha.mul(front).mul(level).mul(vis).mul(borderClip), 0, 1);

    const mesh = new THREE.Mesh(this.parked, mat);
    mesh.renderOrder = 6;
    mesh.name = 'glass-shatter';
    this.holder.add(mesh);
    return { mesh, grow, heat, scar, fall, color, center, slab: null, tl: null, stamp: 0 };
  }

  /** Break the glass of `slab`. A slab that is already scarred gets a fresh break on the same decal. */
  strike(slab: Slab, o: CrackStrike = {}): ShardField {
    const d =
      this.decals.find((x) => x.slab === slab) ??
      this.decals.find((x) => x.slab === null) ??
      this.decals.reduce((a, b) => (b.stamp < a.stamp ? b : a));
    d.tl?.kill();
    if (d.slab && d.slab !== slab) d.slab.crackHole.value.set(0, 0, 0);
    d.slab = slab;
    d.stamp = ++this.clock;
    d.color.value.set(o.color ?? '#FFF2DC');
    const at: [number, number] = [o.at?.[0] ?? 0, o.at?.[1] ?? 0.12];
    d.center.value.set(at[0], at[1]);
    d.mesh.position.set(0, 0, SLAB.D / 2 + 0.017);
    d.mesh.rotation.set(0, 0, 0);
    slab.body.add(d.mesh);

    const power = o.power ?? ((o.scar ?? 0.22) > 0.27 ? 1 : 0.5);
    const field = buildShards(hashSeed(slab.spec.id, this.clock), at, CORNER_CUT[slab.spec.rarity] ?? 0.03, power);
    if (d.mesh.geometry !== this.parked) d.mesh.geometry.dispose();
    d.mesh.geometry = field.geometry;
    d.mesh.frustumCulled = false;
    // the crystal's own sheen is cut away over the crater, where the shards have gone
    slab.crackHole.value.set(at[0], at[1], field.holeR * 0.92);

    const dur = o.duration ?? 1.6;
    d.grow.value = 0;
    d.heat.value = 1;
    d.scar.value = 0;
    d.fall.value = 0;
    d.tl = gsap
      .timeline()
      .to(d.grow, { value: 1, duration: 0.2, ease: 'power3.out' }, 0)
      .to(d.fall, { value: FALL_LIFE + 0.4, duration: FALL_LIFE + 0.4, ease: 'none' }, 0)
      .to(d.heat, { value: 0.3, duration: 0.4, ease: 'power2.out' }, 0.05)
      .to(d.scar, { value: 1, duration: 0.2, ease: 'power1.out' }, 0)
      .to(d.heat, { value: 0, duration: Math.max(0.2, dur - 0.45), ease: 'power1.in' }, 0.45);
    return field;
  }

  /** Take every decal off its slab (table cleared, match over). */
  clear(): void {
    for (const d of this.decals) {
      d.tl?.kill();
      d.tl = null;
      d.slab?.crackHole.value.set(0, 0, 0);
      d.slab = null;
      d.grow.value = 0;
      d.heat.value = 0;
      d.scar.value = 0;
      d.fall.value = 0;
      if (d.mesh.geometry !== this.parked) {
        d.mesh.geometry.dispose();
        d.mesh.geometry = this.parked;
      }
      d.mesh.frustumCulled = true;
      d.mesh.position.set(0, 0, 0);
      this.holder.add(d.mesh);
    }
  }
}

function hashSeed(id: string, n: number): number {
  let h = 2166136261 ^ n;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return h >>> 0;
}
