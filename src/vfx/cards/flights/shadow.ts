import * as THREE from 'three/webgpu';
import {
  Fn, Loop, abs, cameraWorldMatrix, clamp, cos, dot, exp, float, fwidth, length, log, max, min, mix as blend, mx_noise_float, normalize, output,
  pmremTexture, positionGeometry, positionViewDirection, reflect, renderGroup, sign, sin, smoothstep, step, transformNormalToView, uniform,
  uniformArray, vec2, vec3, vec4,
} from 'three/tsl';
import { CANONICAL_FACE, portraitFrame } from '../../../data/portraitFrames';
import { SLOT_WELL } from '../../../engine/layout';
import { ENV_INTENSITY, studioMap } from '../../../engine/studio';
import { renews } from '../../../engine/Temporal';
import { copyFrame, newFrame } from '../Double';
import { bump, curve, easeIn, easeInOut, easeOut, hash, mix, ramp } from '../motion';
import { leap, type Flight, type FlightCtx } from './kit';

/**
 * INK — the picture drowns, and only the eyes are left looking at you. Black closes over the card from its borders
 * and runs down it; the eyes shut, and there is no card any more: it falls on the table and splashes. The pool
 * gathers itself, crawls between the cards like something alive, slips over the rim of the seat and fills it to the
 * brim. Out of that black hole the card is drawn like a blade, threads of ink stretching from its foot until they
 * snap, and the picture comes back from the top as the black runs off.
 */

/** Only the eyes are left; they shut; it hits the deck. */
const EYES = 0.24;
const SHUT = 0.42;
const SPILL = 0.6;
/** The seat is full; the card is drawn out of it, up to the top of the stroke; it is slammed home. */
const FULL = 0.9;
const DRAW = 0.87;
const TOP = 1.13;
const SLAM = 1.2;

/** Its surface: over the collars and the raised jaws of the seats, a hair under the cards that lie in them. */
const LEVEL = 0.108;
/** How long what the slam throws out is on the table. */
const SPATTER = 0.3;
/** It falls in the aisle between the rows, this far from its seat, on the side of the middle of the deck. */
const AISLE = -0.05;
const MIDDLE = 4.6;
const RUN = 1.9;
/** The blade: how far from the middle of the seat it comes out, its angle on the table, how deep it was, how far out it goes. */
const MOUTH = 0.6;
const ANGLE = 1.24;
const DEEP = 1.75;
const OUT = 1.45;

type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

/* ── the ink ─────────────────────────────────────────────────────────── */

/** What it is made of: threads, and what hangs from them; broad runs; drops on their own. All flow into each other. */
const THREADS = 9;
const RUNS = 8;
const DROPS = 10;
const HANG = THREADS;
const BROAD = THREADS * 2;
const LOOSE = BROAD + RUNS;
const STROKES = LOOSE + DROPS;
/** How readily two strokes run into one another (per unit: the larger, the closer they must be): a pool, threads. */
const FLOW = 16;
const STRINGY = 30;
/** How steep the surface is at its edge. */
const LIP = 1.5;
/** The girth of a stroke that is not there. */
const NONE = -9;

const rows = (n: number): THREE.Vector4[] => Array.from({ length: n }, () => new THREE.Vector4());
// a sheet may stand still while what is on it moves: one copy of the numbers for the whole frame, sent every time
const live = <T extends { setGroup(g: unknown): unknown }>(u: T): T => u.setGroup(renderGroup) as T;
const numbers = (a: THREE.Vector4[]): { element(i: THREE.Node): V4 } =>
  live(uniformArray(a, 'vec4') as unknown as { setGroup(g: unknown): unknown }) as unknown as { element(i: THREE.Node): V4 };

/**
 * A sheet of wet ink: a plane that shows only where there is some. Strokes (from one point to another, each end with
 * its girth) and a rounded plate of it melt into one shape with a swollen, shining lip; inside `gap`, an opening the
 * shape of an eye, there is none yet. In the units of the slab it covers, or of the room when it lies on the table.
 */
class Ink {
  readonly mesh: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshPhysicalNodeMaterial>;
  private readonly ends = rows(STROKES);
  private readonly girth = rows(STROKES);
  /** centre, half sizes */
  readonly plate = live(uniform(new THREE.Vector4()));
  readonly corner = live(uniform(0.05));
  readonly gap = live(uniform(new THREE.Vector4()));
  readonly flow = live(uniform(FLOW));
  /** How ragged its edge is. */
  readonly rag = live(uniform(0));
  /** How much runs in it, and how soon the runs turn (drawn out, they are long and straight). */
  readonly swell = live(uniform(0));
  readonly bends = live(uniform(1));
  readonly clock = live(uniform(0));
  /** Rings that spread from what stands in it: centre, half width, strength. */
  readonly stir = live(uniform(new THREE.Vector4()));
  /** 1 lying on the table, where it is thicker. */
  readonly flat = live(uniform(0));
  /** Which part of the room it mirrors: how much further up than it faces (see `build`). */
  readonly lean = live(uniform(0));
  /** 1 standing in more of it: the foot of the sheet bends into what lies there. */
  readonly rooted = live(uniform(0));
  /** What shows where it is thinnest. */
  readonly stain = live(uniform(new THREE.Color()));
  /** How much of what it shows is new: all of it while it closes over a picture, or the picture lingers in the black. */
  readonly fresh = live(uniform(0.6));

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.build());
    this.mesh.name = 'ink';
    this.mesh.frustumCulled = false;
    this.mesh.raycast = () => {};
    this.mesh.visible = false;
  }

  clear(t: number): void {
    for (const g of this.girth) g.set(NONE, NONE, 0, 0);
    this.plate.value.set(0, 0, 0, 0);
    this.gap.value.set(0, 0, 0, 0);
    this.stir.value.set(0, 0, 0, 0);
    this.lean.value = this.rooted.value = 0;
    this.flow.value = FLOW;
    this.bends.value = 1;
    this.fresh.value = 0.6;
    this.clock.value = t;
  }

  /** Stroke `i` goes `u` of the way (all of it when left out) to: from (ax, ay) to (bx, by), `ra` and `rb` wide. */
  stroke(i: number, ax: number, ay: number, bx: number, by: number, ra: number, rb: number, u = 1): void {
    if (u <= 0) return;
    const e = this.ends[i]!;
    const g = this.girth[i]!;
    const k = g.x <= NONE ? 1 : u;
    e.set(mix(e.x, ax, k), mix(e.y, ay, k), mix(e.z, bx, k), mix(e.w, by, k));
    g.set(mix(g.x, ra, k), mix(g.y, rb, k), 0, 0);
  }

  drop(i: number, x: number, y: number, r: number, u = 1): void {
    this.stroke(i, x, y, x, y, r, r, u);
  }

  /** Lay it at a pose; the sheet is cut round what is on it. */
  lay(p: THREE.Vector3, q: THREE.Quaternion, s: number): void {
    const { mesh } = this;
    mesh.visible = true;
    mesh.position.copy(p);
    mesh.quaternion.copy(q);
    mesh.scale.setScalar(s);
    const { x, y, z, w } = this.plate.value;
    const plated = z > 0;
    let x0 = plated ? x - z : 1e3;
    let y0 = plated ? y - w : 1e3;
    let x1 = plated ? x + z : -1e3;
    let y1 = plated ? y + w : -1e3;
    for (let i = 0; i < STROKES; i++) {
      const g = this.girth[i]!;
      const r = Math.max(g.x, g.y);
      if (r <= 0) continue;
      const e = this.ends[i]!;
      x0 = Math.min(x0, e.x - r, e.z - r);
      x1 = Math.max(x1, e.x + r, e.z + r);
      y0 = Math.min(y0, e.y - r, e.w - r);
      y1 = Math.max(y1, e.y + r, e.w + r);
    }
    // nothing yet: it is already in its place, so that it does not seem to come from where it was last
    if (x0 > x1) x0 = x1 = y0 = y1 = -this.rag.value - 0.16;
    const pad = 0.16 + this.rag.value;
    const v = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    v.setXY(0, x0 - pad, y1 + pad);
    v.setXY(1, x1 + pad, y1 + pad);
    v.setXY(2, x0 - pad, y0 - pad);
    v.setXY(3, x1 + pad, y0 - pad);
    v.needsUpdate = true;
  }

  private build(): THREE.MeshPhysicalNodeMaterial {
    const ends = numbers(this.ends);
    const girth = numbers(this.girth);
    const at = positionGeometry.xy as unknown as V2;
    const now = this.clock;

    /** The slope of the surface (x, y), how far its edge is (z, negative inside), how much it is one with what lies there (w). */
    const surface = Fn(() => {
      const wander = vec2(mx_noise_float(vec3(at.mul(3.2), now.mul(2.4))), mx_noise_float(vec3(at.yx.mul(3.2).add(9), now.mul(2.4))));
      const p = at.add(wander.mul(this.rag)).toVar();
      const sum = float(1e-20).toVar();
      const out = vec2(0).toVar();
      Loop(STROKES, ({ i }: { readonly i: THREE.Node<'int'> }) => {
        const e = ends.element(i).toVar();
        const g = girth.element(i);
        const ab = e.zw.sub(e.xy).toVar();
        const h = clamp(dot(p.sub(e.xy), ab).div(max(dot(ab, ab), 1e-6)), 0, 1).toVar();
        const to = p.sub(e.xy).sub(ab.mul(h)).toVar();
        const l = length(to).toVar();
        const r = blend(g.x, g.y, h).toVar();
        const w = exp(l.sub(r).mul(this.flow).negate()).toVar();
        sum.addAssign(w);
        // round: level along its middle, steep at its sides
        out.addAssign(to.div(max(l, max(r, 1e-3))).mul(w));
      });
      const q = p.sub(this.plate.xy).toVar();
      const a = abs(q).sub(this.plate.zw).add(this.corner).toVar();
      const o = max(a, vec2(0)).toVar();
      const ol = length(o).toVar();
      // inside, it leans to the nearer side, without a crease where the two meet
      const sideways = float(1).div(exp(a.y.sub(a.x).mul(28)).add(1));
      const nearest = vec2(sideways, float(1).sub(sideways));
      const n = blend(nearest, o.div(max(ol, 1e-4)), step(1e-4, ol)).mul(sign(q));
      const w = exp(ol.add(min(max(a.x, a.y), 0)).sub(this.corner).mul(this.flow).negate()).mul(step(1e-3, this.plate.z)).toVar();
      sum.addAssign(w);
      out.addAssign(n.mul(w));
      const d = log(sum).div(this.flow).negate().toVar();
      out.divAssign(sum);

      // the opening: there is ink outside of it, and its lip turns the other way
      const half = max(this.gap.zw, vec2(1e-3)).toVar();
      const g = p.sub(this.gap.xy).toVar();
      const k0 = length(g.div(half)).toVar();
      const turned = g.div(half.mul(half)).toVar();
      const inner = k0.mul(k0.sub(1)).div(max(length(turned), 1e-3)).negate().toVar();
      const h = clamp(d.sub(inner).div(0.05).mul(0.5).add(0.5), 0, 1).toVar();
      const open = step(2e-3, this.gap.w);
      out.assign(blend(out, blend(turned.div(max(length(turned), 1e-3)).negate(), out, h), open));
      d.assign(blend(d, blend(inner, d, h).add(h.mul(float(1).sub(h)).mul(0.05)), open));

      // what runs in it: long uneven ridges
      const b1 = p.y.mul(this.bends).mul(2.1).add(now.mul(9)).toVar();
      const b2 = p.y.mul(this.bends).mul(3.7).add(now.mul(6)).add(2).toVar();
      const c1 = cos(p.x.mul(21).add(sin(b1).mul(1.7))).toVar();
      const c2 = cos(p.x.mul(8.3).sub(sin(b2).mul(1.3))).toVar();
      const runs = vec2(c1.mul(0.6).add(c2), c1.mul(cos(b1)).mul(0.1).sub(c2.mul(cos(b2)).mul(0.5)).mul(this.bends)).mul(this.swell);
      // rings round what stands in it
      const r = at.sub(this.stir.xy).toVar();
      const from = vec2(r.x.sub(clamp(r.x, this.stir.z.negate(), this.stir.z)), r.y).toVar();
      const far = max(length(from), 1e-3).toVar();
      const rings = from.div(far).mul(sin(far.mul(19).sub(now.mul(44))).mul(exp(far.mul(-2.4)))).mul(this.stir.w);
      const edge = exp(min(d, 0).div(blend(0.05, 0.1, this.flat))).mul(LIP);
      const slope = out.mul(edge).add(runs).add(rings);
      const bend = float(1).sub(smoothstep(0, 0.26, at.y)).mul(this.rooted);
      return vec4(blend(slope, vec2(slope.x.mul(0.25), 0.5), bend), d, bend);
    })().toVar() as unknown as V4;

    const m = new THREE.MeshPhysicalNodeMaterial();
    m.name = 'ink';
    m.maskNode = surface.z.lessThan(0) as unknown as THREE.Node<'bool'>;
    const normal = transformNormalToView(normalize(vec3(surface.xy, 1)) as unknown as V3);
    m.normalNode = normal;
    // left out, the varnish would be the flat sheet itself: a lamp mirrored whole on every drop that passes by
    m.clearcoatNormalNode = normal;
    const thin = smoothstep(blend(-0.022, -0.012, this.flat), 0, surface.z).mul(surface.w.oneMinus());
    m.colorNode = blend(vec3(0.004, 0.004, 0.006), this.stain, thin);
    // a thread a few pixels wide turns through the whole room from side to side: blurred, or it glitters
    const fine = clamp(length(fwidth(surface.xy)).mul(0.3), 0, 0.45).toVar();
    m.metalnessNode = float(0);
    m.roughnessNode = fine.add(0.2);
    m.clearcoatNode = float(1);
    m.clearcoatRoughnessNode = fine.add(0.05);
    const map = studioMap();
    if (map) {
      // Ink is black when what it mirrors is dark. Lying down it would face the bright strip at the back of the
      // studio, standing in the seat the one in front: it looks past them, and they run along whatever swells
      const seen = transformNormalToView(normalize(vec3(surface.x, surface.y.add(this.lean), 1)) as unknown as V3);
      const towards = ((reflect(positionViewDirection.negate(), seen) as unknown as V3).transformDirection(cameraWorldMatrix) as unknown as V3).toVar();
      const above = smoothstep(-0.35, 0.02, towards.y).mul(0.85).add(0.15);
      m.envNode = (pmremTexture(map, towards, fine.add(0.06)) as unknown as V3).mul(above).mul(0.85 / ENV_INTENSITY);
    }
    // a lamp seen in it is a glint, not a flare
    m.outputNode = vec4(min(output.rgb, vec3(1.15)), output.a);
    renews(m, this.fresh);
    return m;
  }
}

/** What falls and crawls, and what clings to the card. */
let pool: Ink | null = null;
let film: Ink | null = null;
/** The ink there is, hidden. Ask for it at boot, so that its programs are built with the others. */
export const inkSheets = (): THREE.Object3D[] => [(pool ??= new Ink()).mesh, (film ??= new Ink()).mesh];
/** Two cards may be in the air at once, and there is ink for one: the last to leave has it. */
let holder: FlightCtx | null = null;

/* ── the flight ──────────────────────────────────────────────────────── */

const X = new THREE.Vector3(1, 0, 0);
const FLAT = new THREE.Quaternion().setFromAxisAngle(X, -Math.PI / 2);
const card = newFrame();
const sheet = newFrame();
const landing = new THREE.Vector3();
const back = new THREE.Vector3();
const down = new THREE.Vector3();
const ctrl = new THREE.Vector3();
const along = new THREE.Vector2();
const across = new THREE.Vector2();
const eyes = new THREE.Vector4();

/** Where the eyes are in the slab, and half the size of the opening that shows only them. */
function gaze(c: FlightCtx, out: THREE.Vector4): void {
  const face = portraitFrame(c.slab.spec.id)?.face ?? CANONICAL_FACE;
  const size = face[2] ?? 0.24;
  out.set((face[0] - 0.5) * 0.95, (1 - face[1]) * 1.14 - 0.666 + size * 0.17, THREE.MathUtils.clamp(size * 0.66, 0.17, 0.42), Math.max(0.055, size * 0.17));
}

/** Before the lens: it closes from the borders on the eyes, stays, and shuts; then the card is let go. */
function drown(c: FlightCtx, t: number): void {
  const i = pool!;
  gaze(c, eyes);
  const close = easeInOut(ramp(t, 0.04, EYES), 1.5);
  const lid = 1 - easeIn(ramp(t, SHUT - 0.06, SHUT), 1.4);
  i.gap.value.set(mix(0, eyes.x, close), mix(0, eyes.y, close), mix(0.8, eyes.z, close), mix(1.25, eyes.w, close) * lid);
  i.rag.value = 0.012 + 0.13 * bump(ramp(t, 0.05, EYES + 0.03)) + 0.03 * ramp(t, SHUT, SPILL);
  i.swell.value = 0.26;
  i.fresh.value = mix(1, 0.6, ramp(t, EYES, EYES + 0.05));
  i.flat.value = easeIn(ramp(t, SHUT + 0.01, SPILL), 1.7);
  i.lean.value = -0.4 * i.flat.value;
  const sink = easeIn(ramp(t, SHUT, SPILL - 0.03), 1.3);
  const top = mix(0.81, -0.35, sink);
  const foot = mix(-0.81, -0.62, sink);
  const wide = mix(0.51, 0.2, sink);
  i.plate.value.set(0, (top + foot) / 2, wide, Math.max(0.02, (top - foot) / 2));
  i.corner.value = Math.min(mix(0.06, 0.24, easeOut(sink, 2)), wide, (top - foot) / 2);
  // what drips from it, each when it is heavy enough; falling, it draws together and they trail
  const ball = easeInOut(ramp(t, SHUT + 0.03, SPILL - 0.01), 1.5);
  for (let k = 0; k < THREADS; k++) {
    const x = -0.42 + 0.105 * k + 0.04 * (hash(k, 1) - 0.5);
    const starts = 0.22 + 0.13 * hash(k, 3);
    const there = ramp(t, starts - 0.05, starts + 0.05);
    const y = -0.76 - (0.4 + 0.75 * hash(k, 2)) * easeIn(ramp(t, starts, starts + 0.27), 1.7);
    const bulb = 0.045 + 0.025 * hash(k, 4);
    i.stroke(k, x, -0.7, x, y, mix(-0.2, 0.05, there), mix(-0.2, 0.024, there));
    i.drop(HANG + k, x, y - 0.015, mix(-0.2, bulb, there));
    const lag = 1 - 0.35 * hash(k, 5);
    const end = -0.35 - 0.7 * hash(k, 2);
    i.stroke(k, x * 0.6, 0, x * 0.9, end, 0.17, 0.035, ball * lag);
    i.drop(HANG + k, x * 0.9, end - 0.04, bulb, ball * lag);
  }
  for (let k = 0; k < RUNS; k++) {
    // the top of the card goes down in runs, each at its own pace
    const x = -0.42 + 0.12 * k;
    const falls = easeIn(ramp(t, SHUT + 0.03 * hash(k, 11), SPILL - 0.02), 1.3 + hash(k, 12));
    const there = ramp(t, SHUT - 0.05, SHUT);
    i.stroke(BROAD + k, x, mix(0.7, -0.2, falls), x, -0.5, mix(-0.2, 0.08, there), mix(-0.2, 0.1, there));
    i.drop(BROAD + k, x * 0.7, 0.16 * (hash(k, 13) - 0.5), 0.26, ball);
  }
}

/** The way it crawls, in the pool's own axes: along the aisle, then over the rim into the middle of the seat. */
function way(x: number, y: number, u: number): void {
  const v = 1 - u;
  along.set(x * (1 - v * v), y * u * u);
  across.set(-2 * y * u, 2 * x * v).normalize();
}

/** On the table, with the seat at (x, y): it bursts, gathers, crawls and fills the seat. */
function crawl(t: number, x: number, y: number): void {
  const i = pool!;
  i.flat.value = 1;
  // a black mirror; when the card stirs it, it lets the rings be seen
  i.lean.value = mix(-0.4, -0.2, ramp(t, DRAW, DRAW + 0.08));
  i.rag.value = mix(0.06, 0.004, ramp(t, SPILL + 0.05, FULL));
  i.swell.value = mix(0.15, 0.03, ramp(t, FULL - 0.05, FULL + 0.05));
  const burst = easeOut(ramp(t, SPILL, SPILL + 0.08), 2.4);
  const gathers = ramp(t, SPILL + 0.07, SPILL + 0.18);
  const head = easeInOut(ramp(t, SPILL + 0.07, 0.86), 1.7);
  const tail = easeIn(ramp(t, SPILL + 0.1, FULL + 0.02), 1.7);
  const poured = ramp(t, FULL, FULL + 0.03);
  for (let k = 0; k < THREADS; k++) {
    // the arms of the splash
    const angle = ((k + 0.7 * (hash(k, 6) - 0.5)) / THREADS) * Math.PI * 2 + 0.4;
    const reach = burst * (0.9 + 0.65 * hash(k, 7));
    const ax = Math.cos(angle) * reach * 1.35;
    const ay = Math.sin(angle) * reach * 0.8;
    const bulb = 0.065 + 0.035 * hash(k, 4);
    i.stroke(k, ax * 0.25, ay * 0.2, ax, ay, 0.22, 0.035);
    i.drop(HANG + k, ax * 1.05, ay * 1.05, bulb);
    // the creature: a chain along its way, thinner and thinner
    const g = easeInOut(ramp(gathers, 0.35 * hash(k, 8), 1), 2);
    const thick = 0.27 * (1 - 0.82 * (k / THREADS) ** 1.3);
    const s0 = mix(head, tail, k / THREADS);
    const s1 = mix(head, tail, (k + 1) / THREADS);
    way(x, y, s0);
    const w0 = 0.13 * Math.sin(k * 1.15 - t * 28) * bump(s0);
    const px = along.x + across.x * w0;
    const py = along.y + across.y * w0;
    way(x, y, s1);
    const w1 = 0.13 * Math.sin((k + 1) * 1.15 - t * 28) * bump(s1);
    i.stroke(k, px, py, along.x + across.x * w1, along.y + across.y * w1, thick, thick * 0.86, g);
    i.drop(HANG + k, px, py, thick * (0.9 + 0.4 * hash(k, 9)), g);
  }
  for (let k = 0; k < RUNS; k++) {
    const at = (k - 3.5) / 3.5;
    i.drop(BROAD + k, at * mix(0.2, 0.62, burst), 0.22 * (hash(k, 13) - 0.5), mix(0.26, 0.3 - 0.08 * Math.abs(at), burst));
    // the head, broad and never still
    way(x, y, Math.max(0, head - 0.035 * k));
    const o = (hash(k, 14) - 0.5) * 0.26;
    i.drop(BROAD + k, along.x + across.x * o, along.y + across.y * o, 0.23, easeInOut(gathers, 2));
  }
  for (let k = 0; k < DROPS; k++) {
    // thrown furthest, and the last to come: they hurry after the rest
    const angle = ((k + hash(k, 21)) / DROPS) * Math.PI * 2;
    const far = easeOut(ramp(t, SPILL, SPILL + 0.11), 2.2) * (1.1 + 0.6 * hash(k, 22));
    const r = 0.035 + 0.045 * hash(k, 23);
    const dx = Math.cos(angle) * far * 1.4;
    const dy = Math.sin(angle) * far * 0.8;
    i.stroke(LOOSE + k, dx, dy, dx * 1.05, dy * 1.05, r, r * 0.8);
    const late = 0.03 * hash(k, 24);
    const s = easeInOut(ramp(t, SPILL + 0.1 + late, FULL + 0.01 + late), 2);
    way(x, y, s);
    const o = (hash(k, 25) - 0.5) * 0.6 * (1 - s);
    i.drop(LOOSE + k, along.x + across.x * o, along.y + across.y * o, r, easeInOut(ramp(t, SPILL + 0.08 + late, 0.8 + late), 2));
  }
  // once in, they are one with it
  if (poured > 0) for (let k = 0; k < STROKES; k++) i.drop(k, x, y, 0.3, poured);
  // the seat fills from the side it comes in
  const level = easeInOut(ramp(t, 0.78, FULL), 1.3);
  if (level > 0) {
    const hy = SLOT_WELL.H / 2;
    i.plate.value.set(x, y - Math.sign(y) * hy * (1 - level), SLOT_WELL.W / 2, Math.max(0.01, hy * level));
    i.corner.value = Math.min(mix(0.5, SLOT_WELL.R, level ** 2), hy * level);
  }
  i.stir.value.set(x, y - MOUTH, 0.5, 0.6 * ramp(t, DRAW, DRAW + 0.03) * (1 - ramp(t, TOP - 0.04, SLAM + 0.04)));
}

/** Up and down again: 1 at the top (`q` = 1), on the ground at 2. */
const leaps = (q: number): number => q * (2 - q);

/**
 * What it throws up where it falls, `s` seconds ago, on a sheet that stands in the pool before the eye: a wall that
 * swells, spikes with a drop at their end, and drops that break loose and outlive them.
 */
function crown(s: number): void {
  const i = film!;
  i.rooted.value = 1;
  i.rag.value = 0.012;
  i.swell.value = 0.12;
  // it sinks back before the pool goes away from under it
  const sunk = easeIn(ramp(s, 0.075, 0.15), 1.6);
  for (let k = 0; k < RUNS && sunk < 1; k++) {
    const x = ((k - 3.5) / 3.5) * 0.76;
    const y = 0.16 * leaps(Math.min(1, s / 0.11)) - 0.4 * sunk;
    const r = 0.17 - 0.05 * ramp(s, 0, 0.11);
    // at its ends it runs out along the pool
    const end = k % (RUNS - 1) ? 0 : Math.sign(x) * 0.5 * ramp(s, 0, 0.05);
    i.stroke(BROAD + k, x, y, x + end, end ? y - 0.2 : y, r, end ? 0.02 : r);
  }
  for (let k = 0; k < THREADS; k++) {
    const x = ((k - 4) / 4) * 0.81 + 0.1 * (hash(k, 41) - 0.5);
    const q = s / (0.085 + 0.055 * hash(k, 42));
    if (q >= 2) continue;
    const tx = x * (1 + 0.34 * q) + 0.12 * q * (hash(k, 44) - 0.5);
    const ty = (0.45 + 0.75 * hash(k, 43)) * (1 - 0.35 * (x / 0.95) ** 2) * leaps(q);
    // past its top the spike lets go of its drop and sinks
    const hold = 1 - ramp(q, 0.95, 1.5);
    if (sunk < 1) i.stroke(k, x, -0.12 - 0.4 * sunk, mix(x, tx, hold), ty * hold - 0.4 * sunk, 0.1 - 0.02 * q, 0.03 * hold);
    i.drop(HANG + k, tx, ty, (0.05 + 0.04 * hash(k, 45)) * (1 - 0.4 * ramp(q, 1, 2)));
  }
  for (let k = 0; k < DROPS; k++) {
    const q = s / (0.075 + 0.05 * hash(k, 47));
    const x = (hash(k, 46) - 0.5) * 1.42;
    if (q < 2) i.drop(LOOSE + k, x * (1 + 0.7 * q), (0.6 + 0.8 * hash(k, 48)) * leaps(q), 0.025 + 0.035 * hash(k, 49));
  }
}

/** The card comes down on a full seat, `s` seconds ago: the ink squirts out from all round it, and is drawn back under. */
function splat(s: number, x: number, y: number): void {
  const i = pool!;
  i.flat.value = 1;
  i.lean.value = -0.4;
  i.rag.value = 0.02;
  const all = THREADS + RUNS + DROPS;
  for (let n = 0; n < all; n++) {
    // every third a jet with a drop at its end, the others the swollen edge it comes from
    const jet = n % 3 === 0;
    const angle = ((n + 0.9 * (hash(n, 51) - 0.5)) / all) * Math.PI * 2 + 0.1;
    const ax = Math.cos(angle);
    const ay = Math.sin(angle);
    const rim = Math.min((SLOT_WELL.W / 2 - 0.05) / Math.abs(ax), (SLOT_WELL.H / 2 - 0.05) / Math.abs(ay));
    const back = 0.1 + 0.05 * hash(n, 52);
    const out = easeOut(ramp(s, 0, 0.055), 2.2) * (1 - easeInOut(ramp(s, back, back + 0.13), 1.6));
    const far = rim + (jet ? 0.12 + 0.42 * hash(n, 53) ** 1.5 : 0.02 + 0.09 * hash(n, 53)) * out;
    const root = mix(0.08, -0.04, ramp(s, 0.14, SPATTER - 0.01));
    const tip = mix(-0.04, jet ? 0.016 : 0.05 + 0.05 * hash(n, 54), out);
    const k = jet ? n / 3 : BROAD + n - 1 - Math.floor(n / 3);
    i.stroke(k, x + ax * rim, y + ay * rim, x + ax * far, y + ay * far, root, tip);
    if (jet) i.drop(HANG + k, x + ax * (far + 0.03), y + ay * (far + 0.03), mix(-0.04, 0.03 + 0.03 * hash(n, 55), out));
  }
}

/** What clings to the card, drawn `out` of its own units clear of the ink: runs down its face, threads to the seat. */
function cling(t: number, out: number): void {
  const i = film!;
  const dry = 1 - ramp(t, SLAM, SLAM + 0.08);
  i.flow.value = STRINGY;
  i.lean.value = 0.55 * dry;
  i.rag.value = 0.02;
  i.swell.value = 0.6;
  i.bends.value = 0.3;
  for (let k = 0; k < RUNS; k++) {
    const starts = DRAW + 0.05 + 0.05 * hash(k, 31);
    const falls = easeIn(ramp(t, starts, starts + 0.17 + 0.05 * hash(k, 32)), 1.5);
    if (falls >= 1) continue;
    const girth = mix(0.09, -0.08, ramp(falls, 0.7, 1));
    i.stroke(BROAD + k, -0.42 + 0.12 * k, mix(0.74, -0.84, falls), -0.42 + 0.12 * k, -0.84, girth, girth);
  }
  if (out <= 0) return;
  const water = -0.8 - out;
  // the threads thin out as they are drawn, and go on thinning while the card hangs there
  const pull = out + 0.7 * ramp(t, TOP - 0.1, SLAM + 0.02);
  for (let k = 0; k < THREADS; k++) {
    const x = -0.43 + 0.1075 * k;
    const foot = x * 0.92;
    const half = (x + foot) / 2;
    const loose = 0.2 + 0.3 * hash(k, 35);
    const thin = mix(0.065, 0.014, ramp(pull, loose, loose + 0.6));
    const top = -0.8 - (0.18 + 0.24 * hash(k, 36)) * Math.min(1, out);
    const low = water + (0.12 + 0.26 * hash(k, 37)) * Math.min(1, out);
    // they snap one by one, here and there
    const longest = 1.08 + 0.055 * ((k * 4) % THREADS);
    const snap = easeOut(ramp(pull, longest, longest + 0.22), 1.5);
    if (snap <= 0) {
      i.stroke(k, x, -0.77, half, top, 0.055, thin);
      i.stroke(HANG + k, half, top, half, low, thin, thin);
      i.stroke(LOOSE + k, half, low, foot, water - 0.06, thin, 0.07);
      continue;
    }
    // a few leave a drop that hangs from the edge; the others are drunk by it
    const heavy = k % 4 === 3 || k === 1;
    const mid = mix(top, low, 0.3 + 0.4 * hash(k, 34));
    const end = heavy ? -0.92 - 0.16 * hash(k, 39) : -0.82;
    i.stroke(k, x, -0.77, half, mix(mid, end, snap), mix(0.055, heavy ? 0.022 : -0.05, snap) * dry, mix(thin, heavy ? 0.045 : -0.05, snap) * dry);
    if (t < SLAM) i.stroke(LOOSE + k, half, mix(mid, water, snap), foot, water - 0.06, mix(thin, 0.03, snap), 0.07);
  }
}

/** The pool at second `t`, on the table. */
function spread(c: FlightCtx, t: number): void {
  const p = pool!;
  const x = Math.abs(c.to.p.x);
  landing.set(Math.sign(c.to.p.x) * (x + (x < MIDDLE ? RUN : -RUN)), LEVEL, AISLE);
  if (t < SPILL) return;
  p.clear(t);
  const sx = c.to.p.x - landing.x;
  const sy = AISLE - c.to.p.z;
  if (t < c.seconds) crawl(t, sx, sy);
  else splat(t - c.seconds, sx, sy);
  p.lay(landing, FLAT, 1);
}

/** How far out of the ink the foot of the card is at second `t`, along the blade. */
const drawn = (t: number): number => mix(-DEEP, OUT, easeOut(ramp(t, DRAW, TOP), 1.7));

export const shadow: Flight = {
  seconds: 1.35,
  launch: 0.02,

  // the ink takes it apart: the card itself is never cut
  cut: () => ({ kind: 'whole', count: 1 }),

  // off while it lies on the table, where they would only burn the deck; a little for the card that comes out
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.16)) * (1 - ramp(t, SHUT + 0.05, SPILL - 0.02))
    + 0.12 * ramp(t, DRAW + 0.08, TOP) * (1 - ramp(t, SLAM, SLAM + 0.08)),

  stage(c, tl) {
    const { fx, vfx } = c;
    for (const mesh of inkSheets()) if (!mesh.parent) vfx.root.add(mesh);
    holder = c;
    let away = true;
    fx.onDispose(() => {
      if (away) c.slab.body.scale.setScalar(1);
      if (holder !== c) return;
      holder = null;
      pool!.mesh.visible = film!.mesh.visible = false;
    });
    // the deeper of the two colours, as dark as dried blood (a yellow would be mud)
    const o = { r: 0, g: 0, b: 0 };
    const depth = (hex: string): number => {
      const { r, g, b } = new THREE.Color(hex).getRGB(o, THREE.SRGBColorSpace);
      return (Math.max(r, g, b) - Math.min(r, g, b)) / (0.2 + 0.2 * r + 0.7 * g + 0.1 * b);
    };
    pool!.stain.value.set(depth(c.primary) > depth(c.secondary) ? c.primary : c.secondary).multiplyScalar(0.3);
    film!.stain.value.copy(pool!.stain.value);
    fx.sfx('vfx_shadow', { volume: 0.5, offset: 0.94 - (SHUT - 0.03), pitchJitter: 0 });
    tl.call(() => {
      fx.sfx('foley/splash', { volume: 0.4, rate: 0.8, pan: c.pan });
      fx.shake(0.1);
    }, [], SPILL);
    tl.call(() => {
      fx.sfx('foley/spray', { volume: 0.3, rate: 0.8, pan: c.pan });
    }, [], DRAW + 0.03);
    // the card is home: what was left in the seat is thrown out by the blow
    tl.call(() => {
      away = false;
      const after = { t: c.seconds };
      fx.tween(after, {
        t: c.seconds + SPATTER, duration: SPATTER, ease: 'none',
        onUpdate: () => {
          if (holder === c) spread(c, after.t);
        },
        onComplete: () => {
          if (holder === c) pool!.mesh.visible = false;
        },
      });
    }, [], c.seconds);
  },

  pose(c, t) {
    const { d, lens, to } = c;
    back.set(0, 0, 1).applyQuaternion(lens.q);
    down.set(0, -1, 0).applyQuaternion(lens.q);
    const wet = holder === c;
    if (wet) pool!.mesh.visible = film!.mesh.visible = false;
    d.thick.value = 1;
    d.show(0, 0);
    // without ink of its own it only turns black, and is gone
    d.wear(0, 0, wet ? 0 : ramp(t, 0.05, EYES));
    // the light it gives the table is what the ink leaves open; none while it stands in the seat, where the real slab,
    // lying across it out of sight, would light the picture from inside, up to a line through its middle
    const open = t < DRAW ? mix(1, 0.3, ramp(t, 0.05, EYES)) * (1 - ramp(t, SHUT - 0.06, SHUT)) : ramp(t, c.seconds - 0.02, c.seconds);
    c.slab.body.scale.setScalar(Math.max(1e-3, open));

    if (t < DRAW) {
      leap(c, t, 0.13, card, 0.6);
      // it comes on, slowly, while the black closes
      card.p.addScaledVector(back, 0.75 * easeInOut(ramp(t, 0.1, SHUT), 1.4));
      d.sit(0, card);
      d.glowing.value += 0.7 * ramp(t, EYES - 0.08, EYES + 0.06);
      if (t > SHUT) d.size[0] = wet ? 0 : 1 - ramp(t, SHUT, SHUT + 0.1);
    }
    if (wet && t > 0.04) spread(c, t);
    if (wet && t > 0.04 && t < SPILL) {
      const p = pool!;
      p.clear(t);
      copyFrame(card, sheet);
      sheet.p.addScaledVector(back, 0.1 * card.s);
      const fall = easeIn(ramp(t, SHUT + 0.01, SPILL), 1.7);
      ctrl.copy(sheet.p).addScaledVector(down, 1.5);
      curve(sheet.p, ctrl, landing, fall, sheet.p);
      sheet.q.slerp(FLAT, fall);
      drown(c, t);
      p.lay(sheet.p, sheet.q, mix(sheet.s, 1, easeOut(fall, 1.4)));
    }
    if (t > SHUT && wet) d.put(0, pool!.mesh.position.x, pool!.mesh.position.y, pool!.mesh.position.z);
    const f = film!;
    if (wet && t > SHUT && t < DRAW) {
      f.clear(t);
      if (t > SPILL) crown(t - SPILL);
      f.lay(landing, lens.q, 1);
    }
    if (t < DRAW) return;

    // out of the seat along its own plane; slammed home on its back
    const out = drawn(t);
    const home = easeIn(ramp(t, SLAM, c.seconds), 2.2);
    card.s = 1 + 0.4 * easeInOut(ramp(out, 0, OUT), 1.5);
    card.q.setFromAxisAngle(X, ANGLE - Math.PI / 2);
    card.p.set(0, out + 0.8 * card.s, 0).applyQuaternion(card.q);
    card.p.x += to.p.x;
    card.p.y += LEVEL;
    card.p.z += to.p.z + MOUTH;
    if (home > 0) {
      card.p.lerp(to.p, home);
      card.q.slerp(to.q, home);
      card.s = mix(card.s, 1, home);
    }
    if (home >= 1) copyFrame(to, card);
    d.sit(0, card);
    d.wear(0, 0, 1 - ramp(t, DRAW + 0.06, TOP - 0.03));
    d.glowing.value += 0.12 * bump(ramp(t, DRAW + 0.06, c.seconds - 0.02));
    if (!wet || t > SLAM + 0.1) return;
    f.clear(t);
    cling(t, out / card.s);
    sheet.p.set(0, 0, 0.08 * card.s).applyQuaternion(card.q).add(card.p);
    f.lay(sheet.p, card.q, card.s);
  },
};
