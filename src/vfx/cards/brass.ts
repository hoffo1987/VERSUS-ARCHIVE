import * as THREE from 'three/webgpu';
import {
  attribute, exp, float, max, min, mix, mx_noise_float, normalGeometry, normalize, output, pmremTexture, positionGeometry, smoothstep, step,
  transformNormalToView, uniform, varying, vec3, vec4,
} from 'three/tsl';
import gsap from 'gsap';
import type { Slab } from '../../engine/SlabFactory';
import { ENV_INTENSITY, studioMap } from '../../engine/studio';
import { renews } from '../../engine/Temporal';
import type { VFXManager } from '../VFXManager';
import { hash } from './motion';

/**
 * The seams that stay. A slab that was beaten closes again, and molten brass runs through its fractures from the point
 * where it was hit: white, then orange, then metal, a raised thread one can see from across the table. It carries it
 * for the rest of the match; beaten twice, it takes the new scar for the old one. (Gold is the mythics' own.)
 */

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** The thread sits on the crystal: where it starts, how high it stands, half its width. */
const BASE = 0.0745;
const HIGH = 0.013;
const HALF = 0.0122;
/** How fast the metal runs (units a second), and when it is cold for good (s). */
const RUN = 7;
const COLD = 5;
/** How many cracks of a fine web take the metal, from the wound to the border. */
const VEINS = 9;

interface Pour {
  /** Seconds since the metal started to run. */
  clock: number;
  dim: { value: number };
}

/* ── the scar: which cracks take the metal ────────────────────────── */

interface Knot {
  x: number;
  y: number;
  /** cracks that meet here: the other end, and which crack */
  ways: { to: number; crack: number }[];
  /** Length of the shortest way to the wound along the cracks. */
  far: number;
  by: number;
  /** How wide the thread is here. */
  half: number;
}

/** The web of fractures as a graph: ends that touch are one knot. A long crack is one more where it passes the wound. */
function webOf(seams: Float32Array, wx: number, wy: number): Knot[] {
  const knots: Knot[] = [];
  const at = (x: number, y: number): number => {
    const k = knots.findIndex((o) => Math.abs(o.x - x) < 2e-3 && Math.abs(o.y - y) < 2e-3);
    return k >= 0 ? k : knots.push({ x, y, ways: [], far: Infinity, by: -1, half: 0 }) - 1;
  };
  const join = (a: number, b: number, crack: number): void => {
    if (a === b) return;
    knots[a]!.ways.push({ to: b, crack });
    knots[b]!.ways.push({ to: a, crack });
  };
  for (let s = 0; s < seams.length; s += 4) {
    const [ax, ay, bx, by] = [seams[s]!, seams[s + 1]!, seams[s + 2]!, seams[s + 3]!];
    const a = at(ax, ay);
    const b = at(bx, by);
    const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = l2 > 0.1 ? ((wx - ax) * (bx - ax) + (wy - ay) * (by - ay)) / l2 : 0;
    if (t > 0.1 && t < 0.9) {
      const mid = at(ax + (bx - ax) * t, ay + (by - ay) * t);
      join(a, mid, s / 4);
      join(mid, b, s / 4);
    } else join(a, b, s / 4);
  }
  return knots;
}

/**
 * How far every knot is from the wound along the cracks (they are few: no heap). Clean cuts never meet: the metal
 * enters each of them where it is nearest to the wound.
 */
function measure(knots: Knot[], x: number, y: number): void {
  const away = knots.map((k) => Math.hypot(k.x - x, k.y - y));
  for (;;) {
    let root = -1;
    knots.forEach((k, i) => {
      if (k.far === Infinity && (root < 0 || away[i]! < away[root]!)) root = i;
    });
    if (root < 0) return;
    knots[root]!.far = away[root]!;
    const open = new Set([root]);
    while (open.size) {
      let next = -1;
      for (const i of open) if (next < 0 || knots[i]!.far < knots[next]!.far) next = i;
      open.delete(next);
      const from = knots[next]!;
      for (const { to, crack } of from.ways) {
        const o = knots[to]!;
        const d = from.far + Math.hypot(o.x - from.x, o.y - from.y) * (0.8 + 0.4 * hash(crack, 3));
        if (d < o.far) {
          o.far = d;
          o.by = next;
          open.add(to);
        }
      }
    }
  }
}

/**
 * The cracks the metal fills, each from the end nearer to the wound: all of them when they are few (clean cuts), else
 * the shortest ways to a handful of points round the border, and a twig here and there. Every one is a fracture the
 * slab really had, so the scar still tells how it was broken.
 */
function veins(knots: Knot[], x: number, y: number, cracks: number): [number, number][] {
  const out = new Map<string, [number, number]>();
  const take = (a: number, b: number): void => {
    const [from, to] = knots[a]!.far <= knots[b]!.far ? [a, b] : [b, a];
    out.set(`${from}>${to}`, [from, to]);
  };
  if (cracks <= 16) {
    knots.forEach((k, i) => k.ways.forEach(({ to }) => take(i, to)));
    return [...out.values()];
  }
  const border = knots.map((_, i) => i).filter((i) => knots[i]!.ways.length === 1);
  const used = new Set<number>();
  for (let v = 0; v < VEINS; v++) {
    const angle = ((v + 0.5 * hash(v, 7)) / VEINS) * Math.PI * 2;
    let end = -1;
    let most = -Infinity;
    for (const i of border) {
      const k = knots[i]!;
      const facing = Math.cos(Math.atan2(k.y - y, k.x - x) - angle);
      if (facing > most) [end, most] = [i, facing];
    }
    for (let i = end; i >= 0 && knots[i]!.by >= 0; i = knots[i]!.by) {
      take(knots[i]!.by, i);
      used.add(i);
    }
  }
  for (const i of [...used])
    for (const { to, crack } of knots[i]!.ways) if (!used.has(to) && hash(crack, 9) < 0.16) take(i, to);
  return [...out.values()];
}

/* ── the thread: a half-round bead of metal along every vein ──────── */

/** Across the thread: how far out (−1..1), how high (0..1), and the way it faces. */
const PROFILE = [-1.4, -0.75, 0, 0.75, 1.4].map((a) => ({ out: Math.sin(a) / Math.sin(1.4), up: (Math.cos(a) - Math.cos(1.4)) / (1 - Math.cos(1.4)), nx: Math.sin(a), nz: Math.cos(a) }));

function threadOf(seams: Float32Array, x: number, y: number): THREE.BufferGeometry | null {
  const knots = webOf(seams, x, y);
  if (knots.length < 2) return null;
  measure(knots, x, y);
  const pos: number[] = [];
  const nor: number[] = [];
  /** the middle of the thread (x, y), and how far the metal has to run to get there */
  const seat: number[] = [];
  const index: number[] = [];
  const put = (px: number, py: number, pz: number, nx: number, ny: number, nz: number, cx: number, cy: number, far: number): number => {
    pos.push(px, py, pz);
    nor.push(nx, ny, nz);
    seat.push(cx, cy, far);
    return pos.length / 3 - 1;
  };
  /** It is laid by hand: thick where it pooled, thin where it ran. */
  const half = (far: number, s: number): number => HALF * (1.28 - 0.42 * Math.min(1, far / 0.9)) * (0.8 + 0.45 * hash(Math.round(s * 1e3), 5));

  veins(knots, x, y, seams.length / 4).forEach(([a, b], v) => {
    const p = knots[a]!;
    const q = knots[b]!;
    const l = Math.hypot(q.x - p.x, q.y - p.y);
    if (l < 1e-3) return;
    const tx = (q.x - p.x) / l;
    const ty = (q.y - p.y) / l;
    const n = Math.max(1, Math.round(l / 0.042));
    const twig = q.by !== a;
    let row = -1;
    for (let k = 0; k <= n; k++) {
      const u = k / n;
      const far = p.far + l * u;
      // both ends keep the width of the knot they run into
      let w = half(far, v + u);
      if (k === 0) w = p.half ||= w;
      else if (k === n) w = twig ? w * 0.45 : (q.half ||= w);
      const h = HIGH * (0.75 + 0.25 * (w / HALF));
      const cx = p.x + tx * l * u;
      const cy = p.y + ty * l * u;
      const first = pos.length / 3;
      for (const s of PROFILE) put(cx - ty * s.out * w, cy + tx * s.out * w, BASE + s.up * h, -ty * s.nx, tx * s.nx, s.nz, cx, cy, far);
      if (row >= 0) for (let j = 0; j + 1 < PROFILE.length; j++) index.push(row + j, first + j, first + j + 1, row + j, first + j + 1, row + j + 1);
      row = first;
    }
  });
  // where threads meet the metal pooled: a bead covers the joint
  const SIDES = 9;
  for (const k of knots) {
    if (!k.half) continue;
    const met = k.ways.length > 2 ? 1.12 + 0.55 * hash(Math.round(k.x * 900), Math.round(k.y * 900)) : 1.02;
    const r = k.half * met;
    const h = HIGH * (0.8 + 0.3 * met);
    const top = put(k.x, k.y, BASE + h, 0, 0, 1, k.x, k.y, k.far);
    for (const [out, up, tilt] of [[0.62, 0.8, 0.6], [1, 0, 1.35]] as const)
      for (let s = 0; s < SIDES; s++) {
        const c = Math.cos((s / SIDES) * Math.PI * 2);
        const d = Math.sin((s / SIDES) * Math.PI * 2);
        put(k.x + c * r * out, k.y + d * r * out, BASE + h * up, c * Math.sin(tilt), d * Math.sin(tilt), Math.cos(tilt), k.x, k.y, k.far);
      }
    for (let s = 0; s < SIDES; s++) {
      const t = (s + 1) % SIDES;
      index.push(top, top + 1 + s, top + 1 + t);
      index.push(top + 1 + s, top + 1 + SIDES + s, top + 1 + SIDES + t, top + 1 + s, top + 1 + SIDES + t, top + 1 + t);
    }
  }
  if (!index.length) return null;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('seat', new THREE.Float32BufferAttribute(seat, 3));
  geometry.setIndex(index);
  geometry.name = 'scar';
  return geometry;
}

/* ── the metal ────────────────────────────────────────────────────── */

const pourOf = (o: THREE.Object3D | null | undefined): Pour | undefined => o?.userData.pour as Pour | undefined;

function brassMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = 'scar-brass';
  const clock = uniform(COLD).onObjectUpdate((frame) => pourOf(frame.object)?.clock);
  const dim = uniform(0).onObjectUpdate((frame) => pourOf(frame.object)?.dim.value);
  const seat = attribute('seat', 'vec3') as unknown as V3;
  const since = clock.sub(seat.z.div(RUN));
  const there = smoothstep(0, 0.07, since);
  // it runs along the crack as a drop, swells, and sinks to its width as it sets
  const full = there.mul(float(1).add(exp(since.max(0).mul(-5)).mul(0.5)));
  m.positionNode = mix(vec3(seat.xy, BASE - 0.006), positionGeometry, full) as unknown as V3;

  const age = varying(since) as unknown as F;
  const heat = exp(age.max(0).mul(-1.9)).mul(step(0, age)).mul(step(clock, COLD - 0.01)).toVar();
  // hammered by the pour: never a ruled reflection
  const p = positionGeometry;
  const rough = mx_noise_float(p.mul(vec3(38, 38, 38))).toVar();
  const dents = vec3(rough, mx_noise_float(p.mul(31).add(7)), 0).mul(0.22);
  m.normalNode = transformNormalToView(normalize(normalGeometry.add(dents)) as unknown as V3);
  // it goes dark with its slab, but not as much: from across the table the scar is what one still sees of the fight
  const lamp = float(1).sub(dim.mul(0.4));
  m.colorNode = uniform(new THREE.Color('#CDA04E')).mul(rough.mul(0.12).add(1)).mul(lamp).mul(float(1).sub(heat.mul(0.8)));
  m.metalnessNode = float(0.8);
  m.roughnessNode = rough.mul(0.1).add(0.26);
  const map = studioMap();
  if (map) m.envNode = (pmremTexture(map) as unknown as V3).mul(2.3 / ENV_INTENSITY);

  // the colours of cooling metal: white, straw, orange, a red that goes out last
  const red = vec3(0.75, 0.085, 0.01).mul(smoothstep(0.02, 0.3, heat));
  const orange = vec3(1, 0.43, 0.06).mul(1.8);
  const straw = vec3(1, 0.76, 0.34).mul(5);
  const glow = mix(mix(red, orange, smoothstep(0.22, 0.5, heat)), straw, smoothstep(0.5, 0.9, heat)).toVar();
  m.emissiveNode = glow;
  // what it mirrors rolls off like the slab's own metal; only what it gives off may pass white
  const seen = max(output.rgb.sub(glow), 0).toVar();
  const lightest = max(max(seen.r, seen.g), seen.b);
  const over = max(lightest.sub(0.82), 0);
  const mapped = min(lightest, 0.82).add(over.mul(0.5).div(over.add(0.5)));
  m.outputNode = vec4(seen.mul(mapped.div(lightest.max(1e-5))).add(glow), output.a);
  renews(m, heat.mul(2).min(1) as unknown as F);
  return m;
}

export class Brass {
  private readonly material = brassMaterial();
  private readonly scars = new Map<Slab, { mesh: THREE.Mesh; cooling: gsap.core.Tween; gone: () => void }>();

  /** `parent` is in the scene before the boot compiles: a hidden scrap of the metal brings its program along. */
  constructor(parent: THREE.Object3D) {
    const scrap = this.thread(threadOf(new Float32Array([0, 0, 0.1, 0, 0.1, 0, 0.1, 0.1]), 0, 0)!);
    scrap.userData.pour = { clock: COLD, dim: { value: 0 } } satisfies Pour;
    scrap.userData.sharedGeometry = true;
    scrap.visible = false;
    parent.add(scrap);
  }

  private thread(geometry: THREE.BufferGeometry): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.name = 'scar';
    mesh.receiveShadow = true;
    mesh.raycast = () => {};
    return mesh;
  }

  /** Let the metal run through the fractures of a slab that has just closed, from where it was hit (slab units). */
  mend(slab: Slab, seams: Float32Array, x: number, y: number): void {
    this.drop(slab);
    const geometry = threadOf(seams, x, y);
    if (!geometry) return;
    const mesh = this.thread(geometry);
    const pour: Pour = { clock: 0, dim: slab.dim };
    mesh.userData.pour = pour;
    slab.body.add(mesh);
    const cooling = gsap.to(pour, { clock: COLD, duration: COLD, ease: 'none' });
    // it goes with its slab: off the table (not from one parent to another), the scar is freed
    const gone = (): void => queueMicrotask(() => {
      if (!slab.group.parent) this.drop(slab);
    });
    slab.group.addEventListener('removed', gone);
    this.scars.set(slab, { mesh, cooling, gone });
  }

  drop(slab: Slab): void {
    const scar = this.scars.get(slab);
    if (!scar) return;
    this.scars.delete(slab);
    scar.cooling.kill();
    slab.group.removeEventListener('removed', scar.gone);
    scar.mesh.removeFromParent();
    scar.mesh.geometry.dispose();
  }

  clear(): void {
    for (const slab of [...this.scars.keys()]) this.drop(slab);
  }
}

const made = new WeakMap<VFXManager, Brass>();

/** The brass of the table: made by the first showdown (at boot), shared by all of them. */
export function brassOf(vfx: VFXManager): Brass {
  let brass = made.get(vfx);
  if (!brass) made.set(vfx, (brass = new Brass(vfx.root)));
  return brass;
}
