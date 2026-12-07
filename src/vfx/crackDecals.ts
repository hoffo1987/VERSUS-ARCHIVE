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

  /* seeds: a radial web — rings growing geometrically, jittered in angle and radius, plus scatter */
  const seeds: Pt[] = [[ax, ay]];
  const rings = 9;
  for (let k = 0; k < rings; k++) {
    const r0 = 0.046 * Math.pow(1.56, k);
    const n = k < 2 ? 6 : k < 4 ? 8 : 10 + (k > 6 ? 1 : 0);
    const a0 = rng() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = a0 + ((i + (rng() - 0.5) * 0.7) / n) * Math.PI * 2;
      const r = r0 * (1 + (rng() - 0.5) * 0.34);
      seeds.push([ax + Math.cos(a) * r, ay + Math.sin(a) * r * 1.02]);
    }
  }
  for (let i = 0; i < 12; i++) {
    const p: Pt = [(rng() * 2 - 1) * HX, (rng() * 2 - 1) * HY];
    if (Math.hypot(p[0] - ax, p[1] - ay) > 0.45) seeds.push(p);
  }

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

  const holeR = 0.15 + power * 0.1;
  const pos: number[] = [];
  const nor: number[] = [];
  const shard: number[] = [];
  const mot: number[] = [];
  const axis: number[] = [];
  const dist: number[] = [];
  const seedA: number[] = [];
  let shards = 0;
  let fallenCount = 0;

  const order = seeds.map((_, i) => i);
  seeds.forEach((s, i) => {
    let poly = pane;
    order.sort((a, b) => Math.hypot(seeds[a]![0] - s[0], seeds[a]![1] - s[1]) - Math.hypot(seeds[b]![0] - s[0], seeds[b]![1] - s[1]));
    const s2 = s[0] * s[0] + s[1] * s[1];
    for (const j of order) {
      if (j === i) continue;
      const o = seeds[j]!;
      const dij = Math.hypot(o[0] - s[0], o[1] - s[1]);
      let rmax = 0;
      for (const v of poly) rmax = Math.max(rmax, Math.hypot(v[0] - s[0], v[1] - s[1]));
      if (dij / 2 > rmax) break;
      poly = clip(poly, o[0] - s[0], o[1] - s[1], (o[0] * o[0] + o[1] * o[1] - s2) / 2);
      if (poly.length < 3) break;
    }
    if (poly.length < 3) return;

    let cx = 0;
    let cy = 0;
    for (const v of poly) {
      cx += v[0];
      cy += v[1];
    }
    cx /= poly.length;
    cy /= poly.length;
    const dI = Math.hypot(cx - ax, cy - ay);
    shards++;

    // static pose: a few milliradians of tilt (more at the crater), a hair of lift
    const sig = 0.012 + 0.07 * (1 - smooth(0, 0.95, dI));
    const tx = (rng() + rng() - 1) * sig * 1.5;
    const ty = (rng() + rng() - 1) * sig * 1.5;
    const zOff = rng() * 0.0014 * (1 - smooth(0, 0.8, dI));
    const nl = Math.hypot(tx, ty, 1);
    const fallen = dI < holeR || (dI < holeR * 1.9 && rng() < 0.2);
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
    const delay = 0.04 + (dI / holeR) * 0.13 + rng() * 0.07;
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
    for (let i2 = 0; i2 < poly.length; i2++) {
      const a = poly[i2]!;
      const b = poly[(i2 + 1) % poly.length]!;
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const el = Math.hypot(ex, ey);
      if (el < 1e-5) continue;
      const h = Math.abs(ex * (cy - a[1]) - ey * (cx - a[0])) / el;
      push(cx, cy, h);
      push(a[0], a[1], 0);
      push(b[0], b[1], 0);
    }
  });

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
  /** Parking spot for idle decals (far below the floor: frustum-culled, never drawn). */
  readonly holder = new THREE.Group();
  private readonly decals: Decal[] = [];
  private clock = 0;

  constructor(parent: THREE.Object3D, count = 8) {
    this.holder.name = 'crack-decals';
    this.holder.position.set(0, -60, 0);
    parent.add(this.holder);
    for (let i = 0; i < count; i++) this.decals.push(this.build(i));
  }

  private build(index: number): Decal {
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
    const aa = fwidth(d);

    // crack half-width in slab units: wide at the crater, hairline at the rim, never thinner than ~0.7 px
    const w = max(mix(float(0.0046), float(0.0016), smoothstep(0.0, 0.95, dC)), aa.mul(0.7));
    const gap = smoothstep(w.add(aa.mul(0.75)), w.sub(aa.mul(0.25)).max(0.0), d);
    const rim = smoothstep(w.mul(3.6).add(aa), w, d).mul(float(1).sub(gap));

    // facets: each shard's own mirror normal catches two fixed lights; moves with the view
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const v = eye.normalize();
    const n = normalLocal.normalize();
    const h1 = v.add(vec3(0.06, 0.11, 1.0).normalize()).normalize();
    const h2 = v.add(vec3(-0.09, -0.04, 1.0).normalize()).normalize();
    // shards are only a few milliradians off the face, so the lobes must be razor thin to flash one at a time
    const facet = max(n.dot(h1), 0.0)
      .pow(2600.0)
      .add(max(n.dot(h2), 0.0).pow(2100.0).mul(0.7))
      .mul(aSeed.mul(0.8).add(0.45));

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

    const fillCol = vec3(0.82, 0.9, 1.0).mul(facet.mul(3.0).add(1.0));
    const fillA = float(0.025).add(facet.mul(0.7)).clamp(0, 0.85);
    const litCol = vec3(0.9, 0.95, 1.0).mul(facet.mul(2.2).add(0.95));
    const dark = vec3(0.012, 0.014, 0.02);

    // heat: the cracks run hot in the winner's colour, strongest near the crater
    const lineMask = max(gap, rim);
    const near = smoothstep(1.1, 0.0, dC).mul(0.75).add(0.25);
    const hotAmt = lineMask.mul(heat).mul(near);
    const hot = color.mul(hotAmt.mul(3.4)).add(vec3(1.0, 0.94, 0.84).mul(hotAmt.mul(hotAmt)).mul(1.8));
    const star = smoothstep(0.08, 0.0, dC).mul(heat);

    let col = mix(fillCol, litCol, rim);
    col = mix(col, dark, gap);
    col = col.add(hot).add(vec3(1.0, 0.94, 0.84).mul(star.mul(4.0)));
    const alpha = max(max(fillA, rim.mul(0.72)), max(gap.mul(0.82), max(hotAmt.mul(0.9), star)));

    const level = max(scar, heat);
    mat.colorNode = col;
    mat.opacityNode = clamp(alpha.mul(front).mul(level).mul(vis).mul(borderClip), 0, 1);

    // a dummy field keeps the attribute layout (and so the compiled program) fixed from boot
    const mesh = new THREE.Mesh(buildShards(1000 + index, [0, 0.12], 0.03, 0.5).geometry, mat);
    mesh.renderOrder = 6;
    mesh.name = 'glass-shatter';
    mesh.frustumCulled = false;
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
    d.mesh.geometry.dispose();
    d.mesh.geometry = field.geometry;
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
