import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  atan,
  clamp,
  dot,
  floor,
  fract,
  hash,
  length,
  max,
  min,
  mix,
  sin,
  smoothstep,
  step,
  instanceIndex,
  instancedBufferAttribute,
  vertexStage,
  normalView,
  positionViewDirection,
  positionGeometry,
  mx_noise_float,
  mx_worley_noise_vec2,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, slabPoint, mixHex } from '../choreo';

/**
 * DISTRUZIONE, POI PISOLINO — Beerus (Dragon Ball Super), God of Destruction. 2.62 s timeline
 * (+0.45 s director prelude, +~0.17 s of hit-stops). Calm, almost bored: the god barely lifts a finger.
 *
 * 0.00  The vault sinks into a deep-purple hush; a low, lazy camera drift. Sixteen chunks of basalt are pulled out of
 *       the table itself (dust puffs, a low rumble) and spiral up into a slow orbit around the pedestal, tumbling,
 *       their faceted rims touched with violet; gold ore flecks glint in them.
 * 0.12  A gold hieroglyph band engraves itself around the pedestal (two rings, travertine drum + milled steel ring:
 *       ankh, wedjat eye, water, reeds, sun disc… and Bastet cat heads), turning like a dial in opposite directions.
 * 0.50  IL DITO. Above the pedestal, at fingertip height, violet motes spiral into one point: a small dense
 *       violet-gold orb (white-hot core, gold fresnel rim) wearing a gold halo with a four-point twinkle.
 *       The key lamp swings onto it; the camera sidles up to look at it. It compresses, denser…
 * 1.00  HAKAI. Signature SFX, hit-stop, violet flash, the orb's halo flares, screen-space shock. Every chunk
 *       disintegrates FROM ITS EDGES (dissolve shader: a white-gold → gold → violet burning front eats each rock from
 *       its spikes inwards) into rising violet motes, dark ash flakes and a few gold sparks: a ripple that starts with
 *       the chunks nearest the camera and runs round to the back. The slabs on the table shiver. Camera pulls wide.
 * 1.14  The orb drops (violet ribbon) into the slab's place and swells into the Hakai sphere — churning violet,
 *       crackling gold veins, white rim — and the last violet dust of the destroyed stones streams into it.
 * 1.54  It breathes in… and implodes (inward streaks, the room goes black, crash-in camera).
 * 1.68  The slab materialises from the singularity with a lazy half turn: gold flash, ground ring, gold slab echo,
 *       and two gold bands (Beerus' arm rings) slide down / up around it, clasp, and vanish. The hieroglyphs blaze gold.
 * 1.98  The gag: the god of destruction YAWNS — a slow cat stretch of the slab, a soft exhale, a little droop —
 *       and three sleepy 'Z's float off its top-right corner, growing, wobbling. Settle by 2.58.
 */

type FU = THREE.UniformNode<'float', number>;
type NF = THREE.Node<'float'>;
type N2 = THREE.Node<'vec2'>;

const TAU = Math.PI * 2;

/* palette (violet / gold come from the character record) */
const DEEP = '#1C0930';
const LILAC = '#CDB4FF';
const HOT = '#FFF3DA';
const STONE = '#2E2934';
const DUST = '#5E5466';
const ASH = '#16091F';
const WARM_KEY = '#FFE9CF';
const Z_FILL = '#F2EDE4';

/* camera — the final pose looks down on the slab by > 15° so the tilted glass mirrors the dark table */
const LOW: CameraPose = { position: [-2.3, 0.95, 3.75], target: [0, 1.3, -0.55], fov: 44 };
const FINGER: CameraPose = { position: [0.95, 2.1, 2.9], target: [0.22, 2.32, -0.35], fov: 38 };
const WIDE: CameraPose = { position: [0, 2.55, 6.4], target: [0, 1.4, -0.55], fov: 48 };
const CLOSE: CameraPose = { position: [0, 2.05, 3.75], target: [0, 1.45, -0.55], fov: 40 };
const FINAL: CameraPose = { position: [0.3, 2.95, 4.7], target: [0.04, 1.38, -0.55], fov: 37 };

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_GLYPH = 0.12;
const GLYPH_DUR = 0.7;
const T_ORB = 0.5;
const T_HAKAI = 1.0;
const T_DESCEND = 1.14;
const T_SPHERE = 1.26;
const T_IMPLODE = 1.54;
const T_POP = 1.68;
const T_FINAL_CAM = 1.76;
const T_CALM = 1.95;
const T_YAWN = 1.98;
const T_Z = [2.08, 2.22, 2.36] as const;
const T_SETTLE = 2.42;
const T_END = 2.62;

/* the chunk ring */
const N_CHUNKS = 16;
const RISE_DUR = 0.62;
/** Lazy orbit speed (rad/s). */
const ORBIT_W = 0.2;
/** The disintegration ripple: front chunks first, the back ones BURN_SPREAD s later. */
const BURN_SPREAD = 0.2;
const BURN_DUR = 0.32;

/* the hieroglyph band (pedestal drum top: travertine r 0.92, brass inlay at r 0.647) */
const GLYPH_R0 = 0.665;
const GLYPH_R1 = 0.9;
const GLYPH_CELLS = 22;
/** The second band rides just above the milled steel ring (top y ≈ 0.236, r 1.0 → 1.17); the drum hides r < 0.92. */
const OUTER_SCALE = 1.3;
const RING_TOP_Y = 0.242;

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

function additiveMat(fx: FxScope, side: THREE.Side): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

/* ── 2D stroke helpers (glyphs and the sleepy Z) ─────────────────────────── */

/** Distance from p to the segment a→b (constant endpoints). */
function seg(p: N2, ax: number, ay: number, bx: number, by: number): NF {
  const bax = bx - ax;
  const bay = by - ay;
  const inv = 1 / (bax * bax + bay * bay);
  const pa = p.sub(vec2(ax, ay));
  const h = clamp(dot(pa, vec2(bax, bay)).mul(inv), 0.0, 1.0);
  return length(pa.sub(vec2(bax, bay).mul(h)));
}

const STROKE = 0.13;
const ink = (d: NF): NF => smoothstep(STROKE, STROKE * 0.4, d);

function glyphAnkh(g: N2): NF {
  const loop = ink(abs(length(g.sub(vec2(0, 0.5)).mul(vec2(1.0, 1.3))).sub(0.27)));
  const stem = ink(seg(g, 0, 0.22, 0, -0.85));
  const bar = ink(seg(g, -0.5, 0.12, 0.5, 0.12));
  return max(loop, max(stem, bar));
}

function glyphEye(g: N2): NF {
  const almond = ink(abs(length(g.mul(vec2(0.72, 1.8))).sub(0.55)));
  const pupil = smoothstep(0.24, 0.16, length(g));
  const brow = ink(seg(g, -0.75, 0.62, 0.75, 0.62));
  const tear = ink(seg(g, 0.0, -0.32, -0.22, -0.85));
  return max(max(almond, pupil), max(brow, tear));
}

function glyphWater(g: N2): NF {
  const s = sin(g.x.mul(11.0)).mul(0.1);
  const rows = min(min(abs(g.y.sub(0.42).sub(s)), abs(g.y.sub(s))), abs(g.y.add(0.42).sub(s)));
  return ink(rows).mul(step(abs(g.x), 0.9));
}

function glyphReeds(g: N2): NF {
  const bars = min(min(abs(g.x.add(0.55)), abs(g.x)), abs(g.x.sub(0.55)));
  const stems = ink(bars).mul(step(abs(g.y.add(0.12)), 0.7));
  const leaves = max(max(ink(seg(g, -0.55, 0.55, -0.32, 0.85)), ink(seg(g, 0, 0.55, 0.23, 0.85))), ink(seg(g, 0.55, 0.55, 0.78, 0.85)));
  return max(stems, leaves);
}

function glyphSun(g: N2): NF {
  const r = length(g);
  return max(ink(abs(r.sub(0.52))), smoothstep(0.24, 0.16, r));
}

/** Bastet — a cat head (the god of destruction is a cat). */
function glyphCat(g: N2): NF {
  const m = vec2(abs(g.x), g.y);
  const head = ink(abs(length(g.sub(vec2(0, -0.2)).mul(vec2(1.0, 1.1))).sub(0.42)));
  const ear = max(ink(seg(m, 0.4, 0.0, 0.36, 0.8)), ink(seg(m, 0.36, 0.8, 0.08, 0.22)));
  const eye = smoothstep(0.1, 0.05, length(m.sub(vec2(0.16, -0.15))));
  return max(max(head, ear), eye);
}

/* ── the stone chunks: one instanced rock, dissolved from its edges by a burning front ── */

/** Faceted rock: an icosphere with deterministic per-vertex displacement (shared corners move together). */
function rockGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const h = Math.sin(Math.round(v.x * 100) * 12.9898 + Math.round(v.y * 100) * 78.233 + Math.round(v.z * 100) * 37.719) * 43758.5453;
    v.multiplyScalar(0.8 + 0.38 * (h - Math.floor(h)));
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

class ChunkRing {
  readonly mesh: THREE.InstancedMesh;
  readonly n = N_CHUNKS;
  /** Violet rim / gold ore glow (the god's aura touching the stones). */
  readonly rim = uniform(0);
  private readonly cx: number;
  private readonly cz: number;
  private readonly ang = new Float32Array(N_CHUNKS);
  private readonly rad = new Float32Array(N_CHUNKS);
  private readonly h = new Float32Array(N_CHUNKS);
  private readonly rise0 = new Float32Array(N_CHUNKS);
  private readonly scl = new Float32Array(N_CHUNKS * 3);
  private readonly axis = new Float32Array(N_CHUNKS * 3);
  private readonly spin = new Float32Array(N_CHUNKS);
  private readonly tumble0 = new Float32Array(N_CHUNKS);
  private readonly bob = new Float32Array(N_CHUNKS);
  private readonly burn0 = new Float32Array(N_CHUNKS);
  private readonly burn = new Float32Array(N_CHUNKS);
  private readonly burnAttr: THREE.InstancedBufferAttribute;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly ax = new THREE.Vector3();

  constructor(fx: FxScope, center: THREE.Vector3, violet: string, gold: string) {
    this.cx = center.x;
    this.cz = center.z;
    for (let i = 0; i < N_CHUNKS; i++) {
      const a = (i / N_CHUNKS) * TAU + (Math.random() - 0.5) * 0.24;
      this.ang[i] = a;
      this.rad[i] = 1.75 + Math.random() * 0.6;
      // the front sector (between the pedestal and the lens) stays low: it frames, it never hides
      this.h[i] = Math.sin(a) > 0.7 ? 0.35 + Math.random() * 0.25 : 0.7 + Math.random() * 1.6;
      this.rise0[i] = 0.02 + Math.random() * 0.3;
      const base = 0.11 + Math.random() * 0.13;
      this.scl[i * 3] = base * (0.8 + Math.random() * 0.5);
      this.scl[i * 3 + 1] = base * (0.55 + Math.random() * 0.4);
      this.scl[i * 3 + 2] = base * (0.8 + Math.random() * 0.5);
      this.ax.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.axis[i * 3] = this.ax.x;
      this.axis[i * 3 + 1] = this.ax.y;
      this.axis[i * 3 + 2] = this.ax.z;
      this.spin[i] = (Math.random() < 0.5 ? -1 : 1) * (0.35 + Math.random() * 0.8);
      this.tumble0[i] = Math.random() * TAU;
      this.bob[i] = Math.random() * TAU;
      // angular distance from the front (+z, towards the camera) at the instant of the Hakai
      let d = (a + ORBIT_W * T_HAKAI - Math.PI / 2) % TAU;
      if (d < 0) d += TAU;
      if (d > Math.PI) d = TAU - d;
      this.burn0[i] = (d / Math.PI) * BURN_SPREAD + Math.random() * 0.03;
    }
    this.burnAttr = new THREE.InstancedBufferAttribute(this.burn, 1);
    this.burnAttr.setUsage(THREE.DynamicDrawUsage);

    const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.86, metalness: 0.1, side: THREE.DoubleSide }));
    const uStone = uniform(new THREE.Color(STONE));
    const uViolet = uniform(new THREE.Color(violet));
    const uGold = uniform(new THREE.Color(gold));
    const uHot = uniform(new THREE.Color(HOT));
    const burn = vertexStage(instancedBufferAttribute<'float'>(this.burnAttr, 'float'));
    const seed = vertexStage(hash(float(instanceIndex).mul(3.7).add(1.3)));
    const pg = positionGeometry;
    const n1 = mx_noise_float(pg.mul(2.6).add(seed.mul(19.0)));
    const n2 = mx_noise_float(pg.mul(8.5).add(seed.mul(7.0)));
    // spikes (far from the centre) go first, then a noisy front eats its way in
    const inner = smoothstep(1.18, 0.8, length(pg));
    const field = inner.mul(0.42).add(n1.mul(0.36).add(0.5).mul(0.48)).add(n2.mul(0.08));
    const front = field.sub(burn.mul(1.12).sub(0.06));
    const burning = step(0.001, burn);
    const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
    const fleck = smoothstep(0.78, 0.92, n2.mul(0.5).add(0.5));
    mat.colorNode = uStone.mul(n2.mul(0.22).add(0.95)).add(uGold.mul(fleck.mul(0.35)));
    mat.metalnessNode = fleck.mul(0.85).add(0.08);
    mat.roughnessNode = float(0.88).sub(fleck.mul(0.5));
    mat.emissiveNode = uViolet
      .mul(fres.mul(this.rim))
      .add(uGold.mul(fleck.mul(this.rim).mul(0.25)))
      .add(
        uHot
          .mul(smoothstep(0.022, 0.0, front).mul(3.2))
          .add(uGold.mul(smoothstep(0.055, 0.0, front).mul(2.4)))
          .add(uViolet.mul(smoothstep(0.12, 0.0, front).mul(2.2)))
          .mul(burning),
      );
    mat.maskNode = front.greaterThan(0.0);

    this.mesh = new THREE.InstancedMesh(rockGeometry(), mat, N_CHUNKS);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < N_CHUNKS; i++) this.mesh.setMatrixAt(i, this.m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 15;
    // InstancedMesh.dispose() releases the instance buffer: tracked so a skipped cinematic frees it too
    fx.track(fx.add(this.mesh));
  }

  riseStart(i: number): number {
    return this.rise0[i]!;
  }

  burnStart(i: number): number {
    return T_HAKAI + this.burn0[i]!;
  }

  /** World position of chunk i at timeline time t (they spiral up out of the table, then orbit lazily). */
  pos(i: number, t: number, out: THREE.Vector3): THREE.Vector3 {
    const k = clamp01((t - this.rise0[i]!) / RISE_DUR);
    const e = 1 - (1 - k) * (1 - k) * (1 - k);
    const a = this.ang[i]! + ORBIT_W * t - (1 - e) * 0.7;
    const r = this.rad[i]! * (0.82 + 0.18 * e);
    const y = 0.05 + (this.h[i]! - 0.05) * e + Math.sin(t * 1.7 + this.bob[i]!) * 0.045 * e;
    return out.set(this.cx + Math.cos(a) * r, y, this.cz + Math.sin(a) * r);
  }

  /** Allocation-free per-frame pose + dissolve progress. */
  update(t: number): void {
    for (let i = 0; i < N_CHUNKS; i++) {
      const k = (t - this.rise0[i]!) / RISE_DUR;
      const b = clamp01((t - T_HAKAI - this.burn0[i]!) / BURN_DUR);
      this.burn[i] = b;
      if (k <= 0 || b >= 1) {
        this.m.makeScale(0, 0, 0);
        this.mesh.setMatrixAt(i, this.m);
        continue;
      }
      const kc = clamp01(k);
      const e = 1 - (1 - kc) * (1 - kc) * (1 - kc);
      this.pos(i, t, this.p);
      const sc = (0.25 + 0.75 * e) * (1 - 0.45 * b * b);
      const o = i * 3;
      this.s.set(this.scl[o]! * sc, this.scl[o + 1]! * sc, this.scl[o + 2]! * sc);
      this.ax.set(this.axis[o]!, this.axis[o + 1]!, this.axis[o + 2]!);
      this.q.setFromAxisAngle(this.ax, this.tumble0[i]! + this.spin[i]! * t);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.burnAttr.needsUpdate = true;
  }
}

/* ── the hieroglyph band: one additive material, laid twice (drum top + basalt step) ── */
interface GlyphRing {
  inner: THREE.Mesh;
  outer: THREE.Mesh;
  /** 0 → 1: the band engraves itself around the circle. */
  draw: FU;
  inten: FU;
  /** 0 = gold, 1 = violet. */
  tint: FU;
}

function makeGlyphRing(fx: FxScope, center: THREE.Vector3, violet: string, gold: string): GlyphRing {
  const draw = uniform(0);
  const inten = uniform(0);
  const tint = uniform(0);
  const uGold = uniform(new THREE.Color(gold));
  const uViolet = uniform(new THREE.Color(violet));
  const uHot = uniform(new THREE.Color(HOT));
  const mat = additiveMat(fx, THREE.DoubleSide);
  const p = positionGeometry.xy;
  const r = length(p);
  const a01 = atan(p.y, p.x).div(TAU).add(0.5);
  const bandW = GLYPH_R1 - GLYPH_R0;
  const v = r.sub(GLYPH_R0).div(bandW);
  const cu = a01.mul(GLYPH_CELLS);
  const cell = floor(cu);
  const fu = fract(cu);
  const midArc = (TAU * (GLYPH_R0 + GLYPH_R1) * 0.5) / GLYPH_CELLS;
  const inside = step(0.15, v).mul(step(v, 0.85));
  // glyph space: y spans ±1 over the inner band, x keeps the cell's true aspect
  const g = vec2(fu.sub(0.5).mul((2 * midArc) / (bandW * 0.7)), v.sub(0.5).div(0.35));
  const id = floor(hash(cell.add(11.0)).mul(6.0));
  const pick = (k: number): NF => step(abs(id.sub(k)), 0.5);
  const glyph = glyphAnkh(g)
    .mul(pick(0))
    .add(glyphEye(g).mul(pick(1)))
    .add(glyphWater(g).mul(pick(2)))
    .add(glyphReeds(g).mul(pick(3)))
    .add(glyphSun(g).mul(pick(4)))
    .add(glyphCat(g).mul(pick(5)))
    .mul(inside)
    .min(1.0);
  const sep = smoothstep(0.006, 0.0015, min(fu, float(1).sub(fu)).mul(midArc)).mul(inside).mul(0.7);
  const lines = smoothstep(0.007, 0.0025, min(abs(v.sub(0.07)), abs(v.sub(0.93))).mul(bandW));
  const strokes = max(glyph, max(sep, lines));
  const shown = step(a01, draw);
  const lead = smoothstep(0.05, 0.0, draw.sub(a01)).mul(shown).mul(step(draw, 0.999)).mul(step(0.0, v)).mul(step(v, 1.0));
  const tone = mix(uGold, uViolet.mul(1.4), tint);
  mat.colorNode = tone.mul(strokes.mul(shown)).add(uHot.mul(lead.mul(1.4))).mul(inten);
  mat.opacityNode = strokes.mul(shown).add(lead.mul(0.6)).min(1.0);

  const geo = new THREE.RingGeometry(GLYPH_R0, GLYPH_R1, 176, 1);
  const inner = new THREE.Mesh(geo, mat);
  inner.position.set(center.x, center.y + 0.004, center.z);
  const outer = new THREE.Mesh(geo, mat);
  outer.userData.sharedGeometry = true;
  outer.position.set(center.x, RING_TOP_Y, center.z);
  outer.scale.setScalar(OUTER_SCALE);
  for (const m of [inner, outer]) {
    m.rotation.set(-Math.PI / 2, 0, 0);
    m.renderOrder = 17;
    m.frustumCulled = false;
    fx.add(m);
  }
  return { inner, outer, draw, inten, tint };
}

/* ── the fingertip orb: dense violet-gold ball + camera-facing gold halo ─── */
interface Orb {
  group: THREE.Group;
  core: THREE.Mesh;
  halo: THREE.Mesh;
  inten: FU;
  haloInten: FU;
}

function makeOrb(fx: FxScope, clock: FU, violet: string, gold: string): Orb {
  const inten = uniform(0);
  const haloInten = uniform(0);
  const uViolet = uniform(new THREE.Color(violet));
  const uGold = uniform(new THREE.Color(gold));
  const uHot = uniform(new THREE.Color(HOT));

  const coreMat = additiveMat(fx, THREE.FrontSide);
  const face = abs(dot(normalView, positionViewDirection));
  const fres = float(1).sub(face);
  const swirl = mx_noise_float(positionGeometry.mul(3.4).add(vec3(clock.mul(2.4), clock.mul(-1.7), clock.mul(0.6))))
    .mul(0.35)
    .add(0.9);
  coreMat.colorNode = mix(uViolet.mul(1.6), uGold.mul(2.4), fres.pow(1.4))
    .mul(swirl)
    .add(uHot.mul(face.pow(6.0).mul(2.2)))
    .mul(inten);
  coreMat.opacityNode = fres.mul(0.7).add(face.pow(2.0).mul(0.95)).min(1.0);
  const core = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), coreMat);
  core.renderOrder = 26;
  core.frustumCulled = false;
  core.scale.setScalar(0.0001);

  const haloMat = additiveMat(fx, THREE.DoubleSide);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const glow = float(1).sub(r).max(0.0).pow(3.0);
  const ring = smoothstep(0.03, 0.0, abs(r.sub(0.46)));
  const rays = smoothstep(0.028, 0.0, abs(q.y))
    .mul(float(1).sub(abs(q.x)).max(0.0).pow(3.0))
    .max(smoothstep(0.028, 0.0, abs(q.x)).mul(float(1).sub(abs(q.y)).max(0.0).pow(3.0)));
  haloMat.colorNode = uViolet
    .mul(glow.mul(1.3))
    .add(uGold.mul(ring.mul(2.2)))
    .add(uHot.mul(rays.mul(1.8)))
    .mul(haloInten);
  haloMat.opacityNode = glow.mul(0.85).add(ring).add(rays).min(1.0);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
  halo.renderOrder = 25;
  halo.frustumCulled = false;
  halo.scale.set(0.0001, 0.0001, 1);

  const group = new THREE.Group();
  group.add(core, halo);
  fx.add(group);
  return { group, core, halo, inten, haloInten };
}

/* ── the Hakai sphere: churning violet, crackling gold veins, white rim ─── */
interface HakaiSphere {
  mesh: THREE.Mesh;
  inten: FU;
  fade: FU;
}

function makeHakaiSphere(fx: FxScope, clock: FU, violet: string, gold: string): HakaiSphere {
  const inten = uniform(0);
  const fade = uniform(0);
  const uViolet = uniform(new THREE.Color(violet));
  const uGold = uniform(new THREE.Color(gold));
  const uHot = uniform(new THREE.Color(HOT));
  const mat = additiveMat(fx, THREE.FrontSide);
  const p = positionGeometry;
  const face = abs(dot(normalView, positionViewDirection));
  const fres = float(1).sub(face);
  const flow = vec3(clock.mul(0.4), clock.mul(-1.1), clock.mul(0.3));
  const w = mx_worley_noise_vec2(p.mul(3.0).add(flow));
  const veins = smoothstep(0.07, 0.0, w.y.sub(w.x));
  const churn = mx_noise_float(p.mul(2.2).sub(flow.mul(1.6))).mul(0.5).add(0.5);
  mat.colorNode = uViolet
    .mul(churn.mul(0.9).add(0.35))
    .add(uGold.mul(veins.mul(1.9)))
    .add(uHot.mul(fres.pow(4.0).mul(1.2)))
    .mul(inten);
  mat.opacityNode = fres.pow(1.6).mul(0.9).add(veins.mul(face).mul(0.55)).add(churn.mul(0.12)).mul(fade).min(1.0);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), mat);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  mesh.scale.setScalar(0.0001);
  fx.add(mesh);
  return { mesh, inten, fade };
}

/* ── the sleepy Z: one material, per-object opacity ──────────────────────── */
type ZData = {
  op: number;
  w: number;
};

function makeZMaterial(fx: FxScope, violet: string): THREE.MeshBasicNodeMaterial {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const uFill = uniform(new THREE.Color(Z_FILL));
  const uEdge = uniform(new THREE.Color(violet));
  const op = uniform(0).onObjectUpdate((frame) => (frame.object?.userData as Partial<ZData> | undefined)?.op);
  const q = uv().sub(0.5).mul(2.0);
  const d = min(min(seg(q, -0.55, 0.62, 0.55, 0.62), seg(q, 0.55, 0.62, -0.55, -0.62)), seg(q, -0.55, -0.62, 0.55, -0.62));
  const fill = smoothstep(0.15, 0.1, d);
  const edge = smoothstep(0.3, 0.24, d);
  mat.colorNode = mix(uEdge, uFill, fill);
  mat.opacityNode = max(fill, edge.mul(0.85)).mul(op);
  return mat;
}

const hakai: CinematicDef = {
  id: 'hakai',
  title: 'DISTRUZIONE, POI PISOLINO',
  subtitle: 'Beerus — Hakai. Svegliatemi solo per il budino.',
  owner: 'beerus',
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop: pt, tableSlabs, rest } = ctx;
    const violet = ctx.colors.primaryHex;
    const gold = ctx.colors.secondaryHex;
    const sigKey = character.vfx.sfxKey || 'mythic_void';
    const camQ = fx.camera.quaternion;
    const clock = uniform(0);
    const tmp = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const C = rest.position.clone();
    const F = new THREE.Vector3(pt.x + 0.25, 2.5, pt.z + 0.25);
    const ground: [number, number, number] = [pt.x, pt.y + 0.03, pt.z];
    const drive = { t: 0 };

    const chunks = new ChunkRing(fx, pt, violet, gold);
    const glyphs = makeGlyphRing(fx, pt, violet, gold);
    const orb = makeOrb(fx, clock, violet, gold);
    orb.group.position.copy(F);
    const sphere = makeHakaiSphere(fx, clock, violet, gold);
    sphere.mesh.position.copy(C);
    // the gold echo of the slab (built now, at the rest pose, invisible until the pop)
    const echo = fx.ghost(slab, { color: gold, opacity: 0, intensity: 2.2, portrait: 0.15 });

    // Beerus' gold arm rings: two bands that clasp the slab as it appears
    const band = fx.glowMaterial({ color: gold, intensity: 2.6, opacity: 0 });
    const bandGeo = new THREE.TorusGeometry(0.78, 0.014, 8, 96);
    const bandTop = fx.add(new THREE.Mesh(bandGeo, band.material));
    const bandBot = fx.add(new THREE.Mesh(bandGeo, band.material));
    bandBot.userData.sharedGeometry = true;
    for (const b of [bandTop, bandBot]) {
      b.rotation.x = Math.PI / 2;
      b.position.copy(C);
      b.renderOrder = 25;
      b.frustumCulled = false;
    }

    const zMat = makeZMaterial(fx, violet);
    const zs: THREE.Mesh[] = [];
    for (let k = 0; k < T_Z.length; k++) {
      const z = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), zMat));
      const zd: ZData = { op: 0, w: 0 };
      z.userData = zd;
      z.scale.set(0.0001, 0.0001, 1);
      z.renderOrder = 28;
      z.frustumCulled = false;
      zs.push(z);
    }

    fx.onUpdate((dt) => {
      clock.value += dt;
      chunks.update(drive.t);
      orb.halo.quaternion.copy(camQ);
      orb.halo.rotateZ(clock.value * 0.8);
      for (let k = 0; k < zs.length; k++) {
        const z = zs[k]!;
        z.quaternion.copy(camQ);
        z.rotateZ((z.userData as ZData).w);
      }
    });

    // the timeline drives the analytic chunk ring (hit-stops included)
    tl.fromTo(drive, { t: 0 }, { t: T_END, duration: T_END, ease: 'none', immediateRender: false }, 0);

    /* ── BEAT 1 · the stones rise, the band engraves itself ──────────────── */

    tl.call(() => {
      fx.ambience(0.07, 0.6);
      fx.key({ color: mixHex(violet, DEEP, 0.25), intensity: 0.42, angle: 0.24, duration: 0.6 });
      fx.post('saturation', 0.8, 0.6);
      fx.edgeGlow(violet, 0.3, 0.6);
      fx.pedestalGlow(violet, 2.4, 0.5);
      fx.haze(violet, 0.7, 1.6);
      fx.light([pt.x, 0.7, pt.z + 0.5], { color: violet, intensity: 9, distance: 7, attack: 0.5, duration: 1.1 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.78 });
      void fx.cameraTo(LOW, { duration: 1.0, ease: 'sine.inOut' });
      // violet dust lazily lifting off the table
      fx.stream({
        rate: 36,
        duration: 1.0,
        count: 0,
        at: [pt.x, 0.08, pt.z],
        ring: { radius: [1.4, 2.5] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.15, 0.45], swirl: [0.1, 0.3] },
        life: [1.0, 1.6],
        size: [0.012, 0.028],
        color: [violet, LILAC, gold],
        gravity: -0.15,
        drag: 0.6,
        shape: 'dot',
        intensity: [0.8, 1.6],
      });
      // each chunk tears out of the basalt
      for (let i = 0; i < chunks.n; i++) {
        const t0 = chunks.riseStart(i);
        chunks.pos(i, t0, tmp);
        fx.burst({
          count: 4,
          at: [tmp.x, 0.06, tmp.z],
          spread: [0.15, 0.02, 0.15],
          velocity: { radial: [0.3, 0.8], dir: [0, 1, 0], cone: 0.5, speed: [0.1, 0.3] },
          life: [0.5, 0.9],
          size: [0.12, 0.22],
          endScale: 2,
          color: [DUST, ASH],
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.45,
          delay: t0,
        });
        fx.burst({
          count: 3,
          at: [tmp.x, 0.08, tmp.z],
          spread: 0.08,
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.8, 1.6] },
          life: [0.4, 0.6],
          size: [0.025, 0.04],
          color: STONE,
          gravity: 4,
          drag: 0.5,
          shape: 'shard',
          spin: [-8, 8],
          blend: 'alpha',
          intensity: 0.9,
          delay: t0,
        });
      }
    }, [], 0);
    tl.fromTo(chunks.rim, { value: 0 }, { value: 0.9, duration: 0.6, ease: 'power1.out', immediateRender: false }, 0.1);

    tl.call(() => fx.sfx('vfx_mech', { volume: 0.25, rate: 0.8 }), [], T_GLYPH);
    tl.fromTo(glyphs.inten, { value: 0 }, { value: 1.5, duration: 0.25, ease: 'power1.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyphs.draw, { value: 0 }, { value: 1, duration: GLYPH_DUR, ease: 'sine.inOut', immediateRender: false }, T_GLYPH);
    // the two bands turn like a dial, in opposite directions
    tl.fromTo(glyphs.inner.rotation, { z: 0 }, { z: 0.35, duration: T_END, ease: 'none', immediateRender: false }, 0);
    tl.fromTo(glyphs.outer.rotation, { z: 0.4 }, { z: -0.25, duration: T_END, ease: 'none', immediateRender: false }, 0);

    /* ── BEAT 2 · a fingertip: the orb ───────────────────────────────────── */

    tl.call(() => {
      void fx.cameraTo(FINGER, { duration: 0.5, ease: 'power2.inOut' });
      fx.key({ aim: F, color: mixHex(violet, gold, 0.3), intensity: 0.75, angle: 0.13, duration: 0.4 });
      fx.ambience(0.04, 0.4);
      fx.sfx('mythic_charge', { volume: 0.42, rate: 0.82 });
      fx.light(F, { color: mixHex(violet, gold, 0.4), intensity: 10, distance: 5, attack: 0.4, duration: 0.6 });
      for (let k = 0; k < 2; k++) {
        fx.burst({
          count: 24,
          at: F,
          ring: { radius: [0.35, 0.75], axis: 'z' },
          velocity: { radial: [-2.6, -1.6], swirl: [0.6, 1.2] },
          life: [0.32, 0.45],
          size: [0.014, 0.03],
          color: [violet, LILAC, gold],
          drag: 3.2,
          shape: 'dot',
          intensity: [2, 3.2],
          delay: [k * 0.2, k * 0.2 + 0.18],
        });
      }
    }, [], T_ORB);
    tl.fromTo(orb.inten, { value: 0 }, { value: 2.2, duration: 0.3, ease: 'power1.out', immediateRender: false }, T_ORB);
    tl.fromTo(orb.haloInten, { value: 0 }, { value: 1.1, duration: 0.3, ease: 'power1.out', immediateRender: false }, T_ORB);
    tl.fromTo(
      orb.core.scale,
      { x: 0.0001, y: 0.0001, z: 0.0001 },
      { x: 0.078, y: 0.078, z: 0.078, duration: 0.36, ease: 'back.out(1.6)', immediateRender: false },
      T_ORB + 0.04,
    );
    tl.fromTo(orb.halo.scale, { x: 0.0001, y: 0.0001 }, { x: 0.62, y: 0.62, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_ORB + 0.04);
    // …denser, denser
    tl.to(orb.core.scale, { x: 0.058, y: 0.058, z: 0.058, duration: 0.12, ease: 'power2.in' }, T_HAKAI - 0.12);
    tl.to(orb.inten, { value: 3.2, duration: 0.12, ease: 'power2.in' }, T_HAKAI - 0.12);
    tl.to(orb.halo.scale, { x: 0.4, y: 0.4, duration: 0.12, ease: 'power2.in' }, T_HAKAI - 0.12);

    /* ── BEAT 3 · HAKAI ──────────────────────────────────────────────────── */

    tl.call(() => {
      fx.sfx(sigKey, { volume: 1 });
      fx.sfx('vfx_shadow', { volume: 0.45, rate: 0.85, delay: 0.08 });
      fx.hitStop(0.1, 0.05);
      fx.flash(violet, 0.3, 0.32);
      fx.post('chroma', 0.012, 0.03);
      fx.edgeGlow(violet, 0.62, 0.05);
      fx.shockwave(F, { color: violet, radius: 1.5, duration: 0.5, facing: 'camera', intensity: 3, thickness: 0.06 });
      fx.shockwave(F, { color: gold, radius: 0.8, duration: 0.35, facing: 'camera', intensity: 3.5, thickness: 0.04 });
      fx.shock(F, { strength: 0.028, radius: 0.9, duration: 0.6 });
      fx.light(F, { color: gold, intensity: 24, distance: 7, duration: 0.6 });
      fx.burst({
        count: 30,
        at: F,
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 3.5] },
        life: [0.25, 0.5],
        size: [0.015, 0.03],
        color: [gold, HOT, violet],
        drag: 3,
        shape: 'spark',
        stretch: 0.04,
        hot: 0.7,
        intensity: 3,
      });
      fx.ambience(0.015, 0.04);
      fx.pedestalGlow(violet, 4.5, 0.06);
      fx.pedestalKick(16, 1.2);
      fx.haze(violet, 1.2, 1.2);
      fx.fov(-3);
      fx.shake(0.18);
      void fx.cameraTo(WIDE, { duration: 0.42, ease: 'expo.out' });
      // everything already on the table shivers
      for (const s of tableSlabs) fx.jolt(s.group, { height: 0.05, tilt: 0.05, duration: 0.32, delay: 0.04 + Math.random() * 0.12 });
    }, [], T_HAKAI);
    tl.call(() => {
      fx.post('chroma', 0, 0.4);
      fx.edgeGlow(violet, 0.3, 0.5);
      fx.ambience(0.08, 0.4);
    }, [], T_HAKAI + 0.06);
    tl.to(orb.core.scale, { x: 0.07, y: 0.07, z: 0.07, duration: 0.1, ease: 'power2.out' }, T_HAKAI);
    tl.to(orb.inten, { value: 2.4, duration: 0.2, ease: 'power1.out' }, T_HAKAI + 0.02);
    tl.to(orb.halo.scale, { x: 1.5, y: 1.5, duration: 0.08, ease: 'power3.out' }, T_HAKAI);
    tl.to(orb.halo.scale, { x: 0.55, y: 0.55, duration: 0.28, ease: 'power2.inOut' }, T_HAKAI + 0.08);
    tl.to(orb.haloInten, { value: 3, duration: 0.04, ease: 'none' }, T_HAKAI);
    tl.to(orb.haloInten, { value: 1.2, duration: 0.3, ease: 'power1.out' }, T_HAKAI + 0.05);
    tl.to(glyphs.tint, { value: 1, duration: 0.12, ease: 'power1.out' }, T_HAKAI);
    tl.to(glyphs.inten, { value: 2.4, duration: 0.08, ease: 'power2.out' }, T_HAKAI);
    tl.to(glyphs.inten, { value: 1.3, duration: 0.4, ease: 'power1.out' }, T_HAKAI + 0.1);
    tl.to(chunks.rim, { value: 2.0, duration: 0.05, ease: 'none' }, T_HAKAI);
    tl.to(chunks.rim, { value: 1.0, duration: 0.3, ease: 'power1.out' }, T_HAKAI + 0.06);

    // the disintegration, chunk by chunk: rising violet motes, dark ash, a few gold sparks
    for (let i = 0; i < chunks.n; i++) {
      const bt = chunks.burnStart(i);
      tl.call(() => {
        chunks.pos(i, bt, tmp);
        fx.burst({
          count: 14,
          at: tmp,
          spread: 0.16,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.3, 1.1], swirl: [0.2, 0.6] },
          life: [0.6, 1.1],
          size: [0.018, 0.045],
          color: [violet, LILAC, violet, gold],
          gravity: -0.9,
          drag: 1.4,
          shape: 'ember',
          hot: 0.3,
          intensity: [1.6, 2.8],
          delay: [0, 0.25],
        });
        fx.burst({
          count: 6,
          at: tmp,
          spread: 0.14,
          velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.2, 0.7] },
          life: [0.5, 0.9],
          size: [0.03, 0.06],
          color: [ASH, DEEP],
          gravity: -0.5,
          drag: 1.5,
          shape: 'shard',
          spin: [-6, 6],
          blend: 'alpha',
          intensity: 0.85,
          delay: [0, 0.22],
        });
        fx.burst({
          count: 4,
          at: tmp,
          spread: 0.08,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1, 2.2] },
          life: [0.2, 0.45],
          size: [0.014, 0.026],
          color: [gold, HOT],
          gravity: 0.5,
          drag: 2,
          shape: 'spark',
          stretch: 0.03,
          hot: 0.8,
          intensity: 2.6,
        });
      }, [], bt);
    }

    /* ── BEAT 4 · the orb drops and swells into the Hakai sphere ─────────── */

    let stopTrail: ((fade?: number) => void) | null = null;
    tl.call(() => {
      fx.key({ aim: pt, color: violet, intensity: 0.9, angle: 0.22, duration: 0.3 });
      fx.sfx('card_whoosh', { volume: 0.3, rate: 0.7 });
      stopTrail = fx.trail(orb.group, { color: violet, width: 0.06, length: 18, intensity: 3 });
    }, [], T_DESCEND);
    tl.to(orb.group.position, { x: C.x, y: C.y, z: C.z, duration: T_SPHERE - T_DESCEND, ease: 'power2.in' }, T_DESCEND);
    tl.to(orb.core.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.08, ease: 'power2.in' }, T_SPHERE);
    tl.to(orb.halo.scale, { x: 0.0001, y: 0.0001, duration: 0.08, ease: 'power2.in' }, T_SPHERE);
    tl.set(orb.inten, { value: 0 }, T_SPHERE + 0.08);
    tl.set(orb.haloInten, { value: 0 }, T_SPHERE + 0.08);

    tl.call(() => {
      stopTrail?.(0.15);
      fx.sfx('mythic_portal', { volume: 0.4, rate: 0.85 });
      fx.light(C, { color: violet, intensity: 16, distance: 7, attack: 0.1, duration: 0.45 });
      fx.flash(violet, 0.15, 0.25);
      fx.shockwave(ground, { color: violet, radius: 1.8, duration: 0.45, facing: 'y', intensity: 2.2, thickness: 0.05 });
      // the last violet dust of the stones is drawn into the sphere
      const drag = 4;
      const travel = 0.26;
      const reach = 1 - Math.exp(-drag * travel);
      for (let i = 0; i < chunks.n; i++) {
        chunks.pos(i, T_SPHERE, tmp);
        tmp.y += 0.3;
        dir.subVectors(C, tmp);
        const dist = dir.length();
        dir.normalize();
        fx.burst({
          count: 10,
          at: tmp,
          spread: 0.12,
          velocity: { dir, cone: 0.06, speed: (dist * drag) / reach },
          life: travel,
          size: [0.016, 0.03],
          color: [violet, LILAC, gold],
          drag,
          shape: 'spark',
          stretch: 0.035,
          intensity: [2, 3],
          delay: [0, 0.1],
        });
      }
    }, [], T_SPHERE);
    tl.set(sphere.fade, { value: 1 }, T_SPHERE);
    tl.fromTo(sphere.inten, { value: 0.5 }, { value: 2.0, duration: 0.16, ease: 'power2.out', immediateRender: false }, T_SPHERE);
    tl.fromTo(
      sphere.mesh.scale,
      { x: 0.06, y: 0.06, z: 0.06 },
      { x: 0.95, y: 0.95, z: 0.95, duration: 0.16, ease: 'expo.out', immediateRender: false },
      T_SPHERE,
    );
    // it breathes in…
    tl.to(sphere.mesh.scale, { x: 0.86, y: 0.86, z: 0.86, duration: T_IMPLODE - T_SPHERE - 0.16, ease: 'sine.inOut' }, T_SPHERE + 0.16);

    // …and implodes
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.6 });
      fx.ambience(0, 0.14);
      fx.key({ intensity: 0.3, duration: 0.14 });
      void fx.cameraTo(CLOSE, { duration: T_POP - T_IMPLODE, ease: 'power2.in' });
      fx.burst({
        count: 50,
        at: C,
        ring: { radius: [1.0, 1.4], axis: 'z' },
        velocity: { radial: [-12, -8] },
        life: [0.13, 0.15],
        size: [0.016, 0.03],
        color: [violet, gold, LILAC],
        drag: 5,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.4,
        intensity: 3,
      });
    }, [], T_IMPLODE);
    tl.to(sphere.mesh.scale, { x: 0.01, y: 0.01, z: 0.01, duration: T_POP - T_IMPLODE, ease: 'power3.in' }, T_IMPLODE);
    tl.to(sphere.inten, { value: 4.5, duration: T_POP - T_IMPLODE, ease: 'power2.in' }, T_IMPLODE);
    tl.set(sphere.fade, { value: 0 }, T_POP);

    /* ── BEAT 5 · the slab materialises ──────────────────────────────────── */

    reveal(ctx, tl, T_POP);
    enterFrom(ctx, tl, T_POP, { scale: 0.06, rot: [0, 0.9, 0], duration: 0.44, ease: 'expo.out' });
    tl.call(() => {
      fx.hitStop(0.07, 0.05);
      fx.sfx('vfx_impact', { volume: 0.55, rate: 0.82 });
      fx.sfx('rarity_rare', { volume: 0.35, rate: 0.78, delay: 0.06 });
      fx.flash(gold, 0.42, 0.3);
      fx.light(C, { color: gold, intensity: 40, distance: 10, duration: 0.8 });
      fx.shockwave(ground, { color: gold, radius: 3.4, duration: 0.7, facing: 'y', intensity: 3, thickness: 0.04 });
      fx.shockwave(C, { color: violet, radius: 1.7, duration: 0.42, facing: 'camera', intensity: 2.4, thickness: 0.05 });
      fx.shock(C, { strength: 0.024, radius: 0.75, duration: 0.5 });
      fx.shake(0.32);
      fx.fov(5);
      fx.pedestalKick(28, 1.6);
      fx.pedestalGlow(gold, 5, 0.05);
      fx.ambience(0.36, 0.6);
      fx.key({ color: mixHex(gold, WARM_KEY, 0.45), intensity: 1.15, angle: 0.3, duration: 0.25 });
      fx.post('saturation', 0.95, 0.4);
      fx.edgeGlow(gold, 0.35, 0.1);
      fx.haze(gold, 1.0, 1.0);
      slab.sweep(0.5, 1.8);
      slab.pulse(4, 0.8);
      fx.burst({
        count: 60,
        at: C,
        spread: 0.2,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.2, 3.2] },
        life: [0.5, 1.0],
        size: [0.018, 0.04],
        color: [gold, HOT, violet],
        drag: 2.2,
        gravity: 0.6,
        shape: 'ember',
        hot: 0.6,
        intensity: [2, 3.4],
      });
      fx.burst({
        count: 36,
        at: [pt.x, pt.y + 0.04, pt.z],
        ring: { radius: [0.7, 0.95] },
        velocity: { radial: [1.2, 2.4], dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.9] },
        life: [0.5, 0.9],
        size: [0.02, 0.04],
        color: [violet, LILAC],
        drag: 2,
        gravity: -0.4,
        shape: 'dot',
        intensity: [1.6, 2.6],
      });
    }, [], T_POP);

    // the gold echo blooms off the slab
    tl.set(echo.opacity, { value: 0.9 }, T_POP);
    tl.fromTo(echo.object.scale, { x: 0.4, y: 0.4 }, { x: 1.45, y: 1.45, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_POP);
    tl.to(echo.opacity, { value: 0, duration: 0.42, ease: 'power2.in' }, T_POP + 0.06);

    // the arm rings slide in, clasp, vanish
    tl.set(band.opacity, { value: 1 }, T_POP);
    tl.fromTo(bandTop.position, { y: C.y + 1.3 }, { y: C.y + 0.5, duration: 0.34, ease: 'expo.out', immediateRender: false }, T_POP);
    tl.fromTo(bandBot.position, { y: C.y - 1.1 }, { y: C.y - 0.5, duration: 0.34, ease: 'expo.out', immediateRender: false }, T_POP);
    tl.fromTo(
      [bandTop.scale, bandBot.scale],
      { x: 1.7, y: 1.7, z: 1.7 },
      { x: 1, y: 1, z: 1, duration: 0.34, ease: 'expo.out', immediateRender: false },
      T_POP,
    );
    tl.to([bandTop.scale, bandBot.scale], { x: 0.71, y: 0.71, z: 0.71, duration: 0.22, ease: 'back.in(2)' }, T_POP + 0.4);
    tl.to(band.intensity, { value: 5, duration: 0.2, ease: 'power2.in' }, T_POP + 0.4);
    tl.to(band.opacity, { value: 0, duration: 0.18, ease: 'power1.in' }, T_POP + 0.5);
    tl.call(() => fx.sfx('ui_click', { volume: 0.4, rate: 0.7 }), [], T_POP + 0.6);

    // the hieroglyphs blaze gold, then calm down
    tl.to(glyphs.tint, { value: 0, duration: 0.25, ease: 'power1.out' }, T_POP);
    tl.to(glyphs.inten, { value: 3.6, duration: 0.05, ease: 'none' }, T_POP);
    tl.to(glyphs.inten, { value: 1.2, duration: 0.7, ease: 'power1.out' }, T_POP + 0.06);

    tl.call(() => void fx.cameraTo(FINAL, { duration: 0.72, ease: 'power2.inOut' }), [], T_FINAL_CAM);
    tl.call(() => {
      fx.edgeGlow(gold, 0, 0.6);
      fx.post('vignette', 0.85, 0.6);
      fx.post('saturation', 1, 0.6);
      fx.key({ color: mixHex(WARM_KEY, gold, 0.2), intensity: 0.95, angle: 0.3, duration: 0.6 });
      fx.pedestalGlow(gold, 2.2, 0.6);
    }, [], T_CALM);

    /* ── BEAT 6 · the god yawns, and dozes off ───────────────────────────── */

    tl.call(() => fx.sfx('vfx_stealth', { volume: 0.26, rate: 0.6 }), [], T_YAWN);
    tl.to(slab.body.scale, { x: 0.975, y: 1.045, z: 1, duration: 0.2, ease: 'sine.out' }, T_YAWN);
    tl.to(slab.body.rotation, { x: -0.035, z: 0.04, duration: 0.2, ease: 'sine.out' }, T_YAWN);
    tl.to(slab.body.position, { y: 0.03, duration: 0.2, ease: 'sine.out' }, T_YAWN);
    tl.to(slab.body.scale, { x: 1, y: 1, z: 1, duration: 0.24, ease: 'sine.inOut' }, T_YAWN + 0.2);
    tl.to(slab.body.rotation, { x: 0.025, z: 0, duration: 0.24, ease: 'sine.inOut' }, T_YAWN + 0.2);
    tl.to(slab.body.position, { y: -0.01, duration: 0.24, ease: 'sine.inOut' }, T_YAWN + 0.2);

    // z… Z… Z — off the top-right corner, out of the portrait; they outlive the timeline (scope-owned tweens)
    const zSize = [0.1, 0.13, 0.16] as const;
    const zDrift = [0.3, 0.38, 0.46] as const;
    for (let k = 0; k < T_Z.length; k++) {
      tl.call(() => {
        const z = zs[k]!;
        const zd = z.userData as ZData;
        const size = zSize[k]!;
        slabPoint(ctx, 0.56, 0.7, 0.14, tmp);
        z.position.copy(tmp);
        zd.op = 0;
        const zt = fx.timeline();
        zt.to(zd, { op: 1, duration: 0.1, ease: 'power1.out' }, 0);
        zt.fromTo(z.scale, { x: size * 0.2, y: size * 0.2 }, { x: size, y: size, duration: 0.35, ease: 'back.out(2.2)' }, 0);
        zt.to(z.position, { x: tmp.x + zDrift[k]!, y: tmp.y + 0.5, z: tmp.z + 0.1, duration: 1.0, ease: 'sine.out' }, 0);
        zt.fromTo(zd, { w: -0.3 }, { w: 0.3, duration: 0.33, ease: 'sine.inOut', yoyo: true, repeat: 2 }, 0);
        zt.to(zd, { op: 0, duration: 0.4, ease: 'power1.in' }, 0.6);
        fx.sfx('ui_hover', { volume: 0.2, rate: 0.62 + k * 0.08 });
      }, [], T_Z[k]!);
    }

    settle(ctx, tl, T_SETTLE, 0.16);
    tl.to({}, { duration: T_END - T_SETTLE - 0.16 }, T_SETTLE + 0.16);
  },
};

export default hakai;
