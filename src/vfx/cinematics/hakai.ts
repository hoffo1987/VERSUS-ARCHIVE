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
  cos,
  dot,
  exp,
  floor,
  fract,
  hash,
  length,
  luminance,
  max,
  min,
  mix,
  sin,
  smoothstep,
  step,
  texture,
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
import { cutscene, SHOT, orbit, portraitTexture, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  HAKAI // DISTRUZIONE, POI PISOLINO — Beerus (Dragon Ball Super)        ~5.8 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  Beerus is a bored, finicky, sleepy cat-god who erases planets over a missing pudding. The cutscene is built
 *  on that comedy of scale: a dessert → a god's eyes opening in the dark → a sun on a fingertip → «Hakai.» →
 *  a yawn. He never hurries, he never shouts: the destruction is effortless.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.58  CRANE, top-down, slowly turning · THE OFFERING. The vault is a dark temple. A gold hieroglyph band
 *                (ankh, wedjat eye, water, reeds, sun disc and Bastet cat heads — his Egyptian design) engraves itself
 *                around the pedestal, two rings turning like a dial; on the pedestal, under a narrow warm spot, a
 *                single caramel PUDDING on a saucer. Caption (Whis): «Sommo Beerus… il budino è servito.»
 *                SFX: low rumble, the dial's servo.
 *  S2 0.58–1.16  LOW CLOSE on the pudding · THE THEFT. Glossy caramel, custard jiggling to the rumble… a PINK BLUR
 *                (Majin Buu, Battle of Gods) zips through frame: the pudding is gone, a pink puff, the empty saucer
 *                spins and clinks. Hold on the empty saucer. SFX: whoosh + reroll snatch, spoon clink.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.16–2.06  ECU on the dark → PULL BACK to a wide low frontal · THE AWAKENING. Total darkness; two gold slit
 *                eyes open in the haze (the god woken from his decades-long nap). As the camera pulls back, BEERUS
 *                materialises around them, enormous, behind the pedestal: a violet ink silhouette keyed out of his
 *                portrait (the sky is cut away), gold eyes / armlets / collar glowing, a slow violet aura licking
 *                off his outline. Sixteen chunks of basalt tear out of the table and rise into a lazy orbit.
 *                Caption (Beerus): «…Chi ha mangiato il mio budino?» SFX: standoff sting, shadow inhale, rumble.
 *  S4 2.06–2.90  LOW 3/4, looking up past the fingertip at the god · THE SPHERE OF DESTRUCTION. Violet motes spiral
 *                into one point at fingertip height, a dense violet orb… that ignites into a small SUN (the 破壊の玉
 *                he held over Earth): churning orange-gold granulation, violet ki rim, a ragged corona. Fighting-
 *                game CUT-IN from the left on his gold eyes (glints composited on the exact eyes of the art):
 *                «HAKAI — 破壊». The stones flash a violet outline: marked.
 *  S5 2.90–3.62  WIDE, dutch · HAKAI. «Hakai.» Signature SFX, hit-stop, violet flash, 破壊 in gold outline kanji;
 *                SPEED RAMP 0.3×: every chunk crumbles FROM ITS EDGES (burning front white-gold → gold → violet) into
 *                rising violet motes and ash, a ripple running from the front of the ring to the back — the empty
 *                saucer too. The giant figure flares gold and dissolves upward into violet motes; his eyes close
 *                last.
 *
 *  III · HERO FRAME
 *  S6 3.62–4.28  HIGH 3/4 · THE SPHERE FALLS. The sun drops onto the pedestal, swells into the Hakai sphere (violet
 *                churn, crackling gold veins), the last violet dust streams in, the glyph band blazes; it breathes
 *                in… implodes (crash-in camera, the room goes black).
 *  S7 4.28–5.80  LOW HERO → mythic pose. The slab materialises from the singularity with a lazy half-turn: gold
 *                flash, ground ring, gold echo, his two gold arm rings slide down / up around it and clasp; HERO
 *                FRAME + title at 4.40. The gag: the god of destruction YAWNS (a slow cat stretch of the slab) and
 *                three sleepy Z's float off its corner. Settle 5.50 → 5.80.
 *
 *  Source nods: the pudding Buu would not share (Battle of Gods) · Whis serving his lord · the god waking from a
 *  decades-long sleep, gold eyes in the dark · the Sphere of Destruction on a fingertip · Hakai (破壊): marked in
 *  violet, crumbled into motes · Egyptian/Bastet design and gold arm rings · the endless nap.
 */

type FU = THREE.UniformNode<'float', number>;
type NF = THREE.Node<'float'>;
type N2 = THREE.Node<'vec2'>;
type N4 = THREE.Node<'vec4'>;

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
const BUU = '#FF8CC6';
const BUU_SOFT = '#FFC2DE';
const SUN_DEEP = '#B83A0A';
const SUN_MID = '#FF8A1F';
const SUN_HI = '#FFE27A';
const CUSTARD = '#F1C35E';
const CARAMEL = '#5E2206';
const CHINA = '#DCD5E4';

/* ── beats (timeline seconds; the director adds its 0.45 s prelude before 0) ── */
const T_S2 = 0.58;
const T_JIGGLE = 0.64;
const T_STEAL = 0.9;
const T_S3 = 1.16;
const T_EYES = 1.22;
const T_PULL = 1.42;
const T_BODY = 1.36;
const T_RISE = 1.3;
const T_S4 = 2.06;
const T_ORB = 2.08;
const T_CUTIN = 2.18;
const T_IGNITE = 2.3;
const T_MARK = 2.74;
const T_HAKAI = 2.9;
const T_APP_OUT = 3.16;
const T_EYES_SHUT = 3.5;
const T_S6 = 3.62;
const T_DESCEND = 3.66;
const T_SPHERE = 3.84;
const T_IMPLODE = 4.12;
const T_POP = 4.28;
const T_HERO = 4.4;
const T_CALM = 4.62;
const T_YAWN = 4.98;
const T_Z = [5.06, 5.2, 5.34] as const;
const T_SETTLE = 5.5;
const T_END = 5.8;

/* ── camera ── */
const CRANE_A = orbit({ target: [0, 0.3, -0.55], yaw: 34, pitch: 72, dist: 4.4, fov: 40 });
const CRANE_B = orbit({ target: [0, 0.3, -0.55], yaw: 8, pitch: 77, dist: 3.5, fov: 40 });
const PUD_A = orbit({ target: [0, 0.4, -0.55], yaw: 28, pitch: 12, dist: 1.38, fov: 34 });
const PUD_B = orbit({ target: [0, 0.39, -0.55], yaw: 20, pitch: 10, dist: 1.16, fov: 32 });
const EYES_A: CameraPose = { position: [1.15, 3.74, 0.3], target: [0.07, 3.72, -3.85], fov: 21 };
const EYES_B: CameraPose = { position: [1.05, 3.72, 0.6], target: [0.07, 3.7, -3.85], fov: 22.5 };
const WAKE: CameraPose = { position: [0, 1.55, 6.3], target: [0, 2.15, -1.4], fov: 46 };
const FINGER_A: CameraPose = { position: [3.1, 1.7, 2.6], target: [0.3, 2.8, -1.0], fov: 44 };
const FINGER_B: CameraPose = { position: [2.7, 1.8, 2.1], target: [0.3, 2.85, -1.0], fov: 42 };
const HAKAI_A: CameraPose = { position: [-0.95, 1.85, 6.7], target: [0, 2.05, -1.2], fov: 50 };
const HAKAI_B: CameraPose = { position: [-0.45, 1.95, 5.95], target: [0, 2.0, -1.0], fov: 48 };
const DROP_A = orbit({ target: [0, 1.05, -0.55], yaw: 36, pitch: 36, dist: 5.0, fov: 44 });
const DROP_B = orbit({ target: [0, 1.2, -0.55], yaw: 28, pitch: 30, dist: 4.0, fov: 44 });
const CRASH: CameraPose = { position: [0, 1.95, 3.1], target: [0, 1.45, -0.55], fov: 40 };

/* ── the chunk ring ── */
const N_CHUNKS = 16;
const RISE_DUR = 0.62;
/** Lazy orbit speed (rad/s). */
const ORBIT_W = 0.2;
/** The disintegration ripple: front chunks first, the back ones BURN_SPREAD s later. */
const BURN_SPREAD = 0.22;
const BURN_DUR = 0.34;

/* ── the hieroglyph band (pedestal drum top: travertine r 0.92, brass inlay at r 0.647) ── */
const GLYPH_R0 = 0.665;
const GLYPH_R1 = 0.9;
const GLYPH_CELLS = 22;
/** The second band rides just above the milled steel ring (top y ≈ 0.236, r 1.0 → 1.17); the drum hides r < 0.92. */
const OUTER_SCALE = 1.3;
const RING_TOP_Y = 0.242;

/* ── the god in the haze: a window of the portrait (fractions of the image from top-left) ── */
const IMG_X0 = 0.12;
const IMG_X1 = 0.98;
const IMG_Y1 = 0.64;
/** Calibrated on public/assets/portraits/beerus.webp (640 × 768): the gold eyes and the point between them. */
const IMG_EYE_L: readonly [number, number] = [320 / 640, 166 / 768];
const IMG_EYE_R: readonly [number, number] = [380 / 640, 176 / 768];
const IMG_EYES: readonly [number, number] = [0.547, 0.222];
const GOD_H = 5.4;
const GOD_AT: readonly [number, number, number] = [0, 3.02, -3.85];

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
  /** Violet rim / gold ore glow (the god's aura touching the stones; > 1.5 = the Hakai mark). */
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
      this.h[i] = Math.sin(a + ORBIT_W * T_HAKAI) > 0.7 ? 0.35 + Math.random() * 0.25 : 0.7 + Math.random() * 1.6;
      this.rise0[i] = T_RISE + Math.random() * 0.34;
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

/* ── THE GOD IN THE HAZE ─────────────────────────────────────────────────────
 * A custom apparition (the kit's looks can't cut Beerus out of his bright sky-blue background): the portrait window
 * head → waist, the sky and clouds chroma-keyed away, the figure re-inked as a violet silhouette (shadows deep violet,
 * light lilac) with everything GOLD in the art — eyes, armlets, collar, earrings — glowing. A slow violet aura licks
 * off the top of his outline (the keyed alpha sampled below the pixel, noise-displaced, so flames rise). The eyes
 * have their own lids (`open`): they can open in total darkness before the rest of him exists. `reveal` grows the
 * figure out of the eyes with a burning gold edge; reversed, he burns away the same way.
 */
interface GodGaze {
  mesh: THREE.Mesh;
  reveal: FU;
  open: FU;
  eyeGlow: FU;
  aura: FU;
  flare: FU;
  warp: FU;
  opacity: FU;
  width: number;
  height: number;
}

function makeGodGaze(fx: FxScope, tex: THREE.Texture, violet: string, gold: string): GodGaze {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const iw = img?.width ?? 640;
  const ih = img?.height ?? 768;
  const regionAspect = ((IMG_X1 - IMG_X0) * iw) / (IMG_Y1 * ih);
  const height = GOD_H;
  const width = height * regionAspect;
  const px2 = vec2(iw / ih, 1); // fraction-of-image deltas → units of the image height

  const reveal = uniform(0);
  const open = uniform(0);
  const eyeGlow = uniform(0);
  const aura = uniform(0);
  const flare = uniform(0);
  const warp = uniform(0);
  const opacity = uniform(1);
  const uShadow = uniform(new THREE.Color('#12061F'));
  const uMid = uniform(new THREE.Color(violet).multiplyScalar(0.85));
  const uHigh = uniform(new THREE.Color('#D9C6FF'));
  const uGold = uniform(new THREE.Color(gold));
  const uHot = uniform(new THREE.Color(HOT));
  const uViolet = uniform(new THREE.Color(violet));
  const uLilac = uniform(new THREE.Color(LILAC));
  const time = fx.vfx.simTime;

  // image coordinates (x from the left, y from the top) of this fragment, plus a heat shimmer under `warp`
  const u0 = uv();
  const I0 = vec2(float(IMG_X0).add(u0.x.mul(IMG_X1 - IMG_X0)), float(1).sub(u0.y).mul(IMG_Y1));
  const shimmer = vec2(sin(I0.y.mul(60.0).add(time.mul(11.0))).mul(0.004), sin(I0.x.mul(44.0).sub(time.mul(8.0))).mul(0.003)).mul(warp);
  const I = I0.add(shimmer);
  const sampleAt = (q: N2): N4 => texture(tex, vec2(q.x, float(1).sub(q.y)));

  /** Opacity of the figure at image point q, from its colour there: sky and clouds keyed out, torso protected. */
  const figure = (s: N4, q: N2): NF => {
    const sky = smoothstep(0.08, 0.24, s.b.sub(max(s.r, s.g)));
    const cloud = smoothstep(0.5, 0.78, min(min(s.r, s.g), s.b));
    const torso = smoothstep(1.0, 0.86, length(q.sub(vec2(0.53, 0.38)).div(vec2(0.18, 0.12))));
    const keyed = max(sky, cloud).mul(float(1).sub(torso));
    const oval = smoothstep(1.0, 0.8, length(q.sub(vec2(0.545, 0.33)).div(vec2(0.36, 0.44))));
    const waist = smoothstep(IMG_Y1, IMG_Y1 - 0.14, q.y);
    const crown = smoothstep(0.0, 0.025, q.y);
    return float(1).sub(keyed).mul(oval).mul(waist).mul(crown);
  };

  const px = sampleAt(I);
  const aFig = figure(px, I);
  const lum = luminance(px.rgb);
  const yel = smoothstep(0.05, 0.24, min(px.r, px.g).sub(px.b));
  const tone = mix(mix(uShadow, uMid, smoothstep(0.012, 0.15, lum)), uHigh, smoothstep(0.3, 0.75, lum));

  // aura: the silhouette sampled below this pixel (flames rise above the outline), flickering upward
  const n1 = mx_noise_float(vec3(I.x.mul(16.0), I.y.mul(9.0).add(time.mul(2.4)), 1.3));
  const n2 = mx_noise_float(vec3(I.x.mul(9.0), I.y.mul(6.0).add(time.mul(1.7)), 4.1));
  const qa = I.add(vec2(n1.mul(0.01), float(0.016).add(n2.mul(0.006))));
  const qb = I.add(vec2(n2.mul(0.016), float(0.038).add(n1.mul(0.012))));
  const aA = figure(sampleAt(qa), qa);
  const aB = figure(sampleAt(qb), qb);
  const lick = smoothstep(0.25, 0.85, mx_noise_float(vec3(I.x.mul(26.0), I.y.mul(14.0).add(time.mul(3.6)), 7.7)).mul(0.5).add(0.5));
  const auraA = max(aA.mul(0.85), aB.mul(lick).mul(0.6)).mul(float(1).sub(aFig)).mul(aura);

  // dissolve: out of the eyes, a noisy front with a burning gold edge
  const rad = length(I.sub(vec2(IMG_EYES[0], IMG_EYES[1])).mul(px2)).div(0.56);
  const nRev = mx_noise_float(vec3(I.x.mul(7.0), I.y.mul(7.0), 2.7)).mul(0.5).add(0.5);
  const field = rad.mul(0.78).add(nRev.mul(0.22));
  const dv = reveal.mul(1.16).sub(0.06).sub(field);
  const vis = smoothstep(0.0, 0.03, dv);
  const burn = smoothstep(0.022, 0.0, abs(dv.sub(0.01))).mul(step(0.001, reveal)).mul(step(reveal, 0.999)).mul(aFig).mul(0.85);

  // the eyes: almond lids opening vertically, gold irises, a soft halo
  // (only the gold irises of the art light up: the slanted cat eyes and their slit pupils stay the drawing's own)
  const iris = smoothstep(0.03, 0.16, min(px.r, px.g).sub(px.b));
  const eye = (E: readonly [number, number]): NF => {
    const d = I.sub(vec2(E[0], E[1])).mul(px2).div(vec2(0.03, 0.019));
    const almond = smoothstep(1.0, 0.75, length(d));
    const lid = smoothstep(open.mul(1.05), open.mul(0.75).sub(0.03), abs(d.y));
    return almond.mul(lid).mul(iris);
  };
  const halo = (E: readonly [number, number]): NF => {
    const d = I.sub(vec2(E[0], E[1])).mul(px2).div(vec2(0.045, 0.02));
    return exp(dot(d, d).mul(-1.6));
  };
  const eyesA = eye(IMG_EYE_L).add(eye(IMG_EYE_R)).mul(eyeGlow).min(1.0);
  const eyeHalo = halo(IMG_EYE_L).add(halo(IMG_EYE_R)).mul(open).mul(eyeGlow).mul(0.22).min(1.0);

  const body = tone.add(uGold.mul(yel.mul(2.2))).add(mix(uLilac, uGold, lum).mul(flare.mul(lum.mul(1.2).add(0.35))));
  const bodyA = aFig.mul(vis);
  const auraV = auraA.mul(vis);
  const total = bodyA.add(burn).add(auraV).add(eyesA).add(eyeHalo);
  const col = body
    .mul(bodyA)
    .add(uGold.mul(1.7).add(uHot.mul(0.3)).mul(burn))
    .add(mix(uViolet.mul(2.2), uLilac.mul(1.6), lick).mul(auraV))
    .add(mix(uGold.mul(2.8), uHot.mul(2.4), iris.mul(iris)).mul(eyesA))
    .add(uGold.mul(1.6).mul(eyeHalo));

  const m = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.NormalBlending }),
  );
  m.colorNode = col.div(max(total, 0.001));
  m.opacityNode = clamp(total, 0, 1).mul(opacity);

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), m);
  mesh.name = 'hakai-god';
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.position.set(GOD_AT[0], GOD_AT[1], GOD_AT[2]);
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, reveal, open, eyeGlow, aura, flare, warp, opacity, width, height };
}

/** World point of an image point (fractions from top-left) on the god's plane, for a camera-facing plane. */
function godPoint(g: GodGaze, cam: THREE.Camera, ix: number, iy: number, out: THREE.Vector3): THREE.Vector3 {
  const u = (ix - IMG_X0) / (IMG_X1 - IMG_X0) - 0.5;
  const v = 0.5 - iy / IMG_Y1;
  out.set(u * g.width, v * g.height, 0).applyQuaternion(cam.quaternion);
  return out.add(g.mesh.position);
}

/* ── the fingertip orb → the Sphere of Destruction (a small sun) ─────────── */
interface Orb {
  group: THREE.Group;
  core: THREE.Mesh;
  halo: THREE.Mesh;
  inten: FU;
  haloInten: FU;
  /** 0 = dense violet-gold ki orb, 1 = the Sphere of Destruction (orange-gold sun). */
  sun: FU;
}

function makeOrb(fx: FxScope, clock: FU, violet: string, gold: string): Orb {
  const inten = uniform(0);
  const haloInten = uniform(0);
  const sun = uniform(0);
  const uViolet = uniform(new THREE.Color(violet));
  const uGold = uniform(new THREE.Color(gold));
  const uHot = uniform(new THREE.Color(HOT));
  const uDeep = uniform(new THREE.Color(SUN_DEEP));
  const uMid = uniform(new THREE.Color(SUN_MID));
  const uHi = uniform(new THREE.Color(SUN_HI));

  // alpha-blended (not additive) so the sun stays a saturated solid in front of the glowing god
  const coreMat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide, blending: THREE.NormalBlending }),
  );
  const face = abs(dot(normalView, positionViewDirection));
  const fres = float(1).sub(face);
  const p = positionGeometry;
  const swirl = mx_noise_float(p.mul(3.4).add(vec3(clock.mul(2.4), clock.mul(-1.7), clock.mul(0.6))))
    .mul(0.35)
    .add(0.9);
  const kiCol = mix(uViolet.mul(1.6), uGold.mul(2.4), fres.pow(1.4)).mul(swirl).add(uHot.mul(face.pow(6.0).mul(2.2)));
  const kiA = fres.mul(0.7).add(face.pow(2.0).mul(0.95)).min(1.0);
  // the sun: granulation cells + churning plasma + hot centre + violet ki rim
  const flow = vec3(clock.mul(0.5), clock.mul(-0.8), clock.mul(0.3));
  const w = mx_worley_noise_vec2(p.mul(7.5).add(flow.mul(0.6)));
  const cells = smoothstep(0.0, 0.1, w.y.sub(w.x));
  const g1 = mx_noise_float(p.mul(3.2).add(flow)).mul(0.5).add(0.5);
  const g2 = mx_noise_float(p.mul(10.0).sub(flow.mul(2.0))).mul(0.5).add(0.5);
  const heat = g1.mul(0.6).add(g2.mul(0.25)).add(cells.mul(0.12)).add(face.pow(2.0).mul(0.25));
  const sunCol = mix(mix(uDeep, uMid, smoothstep(0.22, 0.6, heat)), uHi, smoothstep(0.66, 0.98, heat))
    .mul(1.35)
    .add(uHot.mul(face.pow(8.0).mul(0.45)))
    .add(uViolet.mul(fres.pow(2.2).mul(1.8)));
  coreMat.colorNode = mix(kiCol, sunCol, sun).mul(inten);
  coreMat.opacityNode = mix(kiA, float(1), sun);
  const core = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), coreMat);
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
  const kiHalo = uViolet.mul(glow.mul(1.3)).add(uGold.mul(ring.mul(2.2))).add(uHot.mul(rays.mul(1.8)));
  const kiHaloA = glow.mul(0.85).add(ring).add(rays).min(1.0);
  // corona: ragged tongues around the limb (the sun fills r < 0.42 of this plane), orange → violet outward
  const ang = atan(q.y, q.x);
  const tongues = mx_noise_float(vec3(cos(ang).mul(2.6), sin(ang).mul(2.6), r.mul(3.0).sub(clock.mul(1.6)))).mul(0.5).add(0.5);
  const corona = smoothstep(0.98, 0.42, r.sub(tongues.mul(0.16))).mul(smoothstep(0.3, 0.44, r));
  const sunHalo = mix(uMid.mul(1.4), uViolet.mul(1.6), smoothstep(0.45, 0.85, r)).mul(corona).add(uMid.mul(glow.mul(0.3)));
  const sunHaloA = corona.mul(0.9).add(glow.mul(0.3)).min(1.0);
  haloMat.colorNode = mix(kiHalo, sunHalo, sun).mul(haloInten);
  haloMat.opacityNode = mix(kiHaloA, sunHaloA, sun);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
  halo.renderOrder = 25;
  halo.frustumCulled = false;
  halo.scale.set(0.0001, 0.0001, 1);

  const group = new THREE.Group();
  group.add(core, halo);
  fx.add(group);
  return { group, core, halo, inten, haloInten, sun };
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

/* ── the pudding (purin): custard body, caramel cap with drips, on a china saucer ─── */
interface Pudding {
  group: THREE.Group;
  body: THREE.Mesh;
  saucer: THREE.Mesh;
}

function makePudding(fx: FxScope, at: THREE.Vector3): Pudding {
  const prof = [
    [0.0, 0.0],
    [0.15, 0.0],
    [0.153, 0.008],
    [0.141, 0.06],
    [0.126, 0.128],
    [0.12, 0.142],
    [0.105, 0.151],
    [0.06, 0.155],
    [0.0, 0.156],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const bodyGeo = new THREE.LatheGeometry(prof, 48);
  const bm = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0.0 }));
  const pg = positionGeometry;
  const a = atan(pg.z, pg.x);
  const drip = smoothstep(0.35, 0.95, sin(a.mul(7.0).add(mx_noise_float(vec3(cos(a).mul(2.0), sin(a).mul(2.0), 0.7)).mul(2.5))).mul(0.5).add(0.5));
  const capLine = float(0.122).sub(drip.mul(0.05));
  const caramel = smoothstep(capLine.sub(0.004), capLine.add(0.004), pg.y);
  const uCust = uniform(new THREE.Color(CUSTARD));
  const uCar = uniform(new THREE.Color(CARAMEL));
  const grain = mx_noise_float(pg.mul(60.0)).mul(0.06).add(1.0);
  bm.colorNode = mix(uCust.mul(grain), uCar, caramel);
  bm.roughnessNode = mix(float(0.42), float(0.12), caramel);
  bm.emissiveNode = mix(uCust.mul(0.05), uCar.mul(0.04), caramel);
  const body = new THREE.Mesh(bodyGeo, bm);
  body.position.y = 0.014;

  const sm = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0.0 }));
  const rimK = smoothstep(0.214, 0.222, length(positionGeometry.xz));
  sm.colorNode = mix(uniform(new THREE.Color(CHINA)), uniform(new THREE.Color('#C9A24A')), rimK);
  sm.metalnessNode = rimK.mul(0.9);
  const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.19, 0.016, 48), sm);
  saucer.position.y = 0.008;

  const group = new THREE.Group();
  group.add(saucer, body);
  group.position.copy(at);
  group.visible = false;
  for (const o of [saucer, body]) o.castShadow = true;
  fx.add(group);
  return { group, body, saucer };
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
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop: pt, tableSlabs, rest } = ctx;
    const c = cutscene(ctx, tl);
    const violet = ctx.colors.primaryHex;
    const gold = ctx.colors.secondaryHex;
    const sigKey = character.vfx.sfxKey || 'mythic_void';
    const cam = fx.camera;
    const camQ = cam.quaternion;
    const clock = uniform(0);
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const C = rest.position.clone();
    const F = new THREE.Vector3(pt.x + 0.5, 2.45, pt.z + 0.15);
    const ground: [number, number, number] = [pt.x, pt.y + 0.03, pt.z];
    const drive = { t: 0 };
    const SUN_R = 0.4;

    /* ── build everything now (the ShaderGate compiles new materials asynchronously) ── */
    const chunks = new ChunkRing(fx, pt, violet, gold);
    const glyphs = makeGlyphRing(fx, pt, violet, gold);
    const god = makeGodGaze(fx, portraitTexture(slab), violet, gold);
    const orb = makeOrb(fx, clock, violet, gold);
    orb.group.position.copy(F);
    const sphere = makeHakaiSphere(fx, clock, violet, gold);
    sphere.mesh.position.copy(C);
    const pud = makePudding(fx, pt);
    // the gold echo of the slab (built now, at the rest pose, invisible until the pop)
    const echo = fx.ghost(slab, { color: gold, opacity: 0, intensity: 1.4, portrait: 0.15 });

    // Beerus' gold arm rings: two bands that clasp the slab as it appears
    const band = fx.glowMaterial({ color: gold, intensity: 1.8, opacity: 0 });
    const bandGeo = new THREE.TorusGeometry(0.78, 0.014, 8, 96);
    const bandTop = fx.add(new THREE.Mesh(bandGeo, band.material));
    const bandBot = fx.add(new THREE.Mesh(bandGeo, band.material));
    bandBot.userData.sharedGeometry = true;
    for (const b of [bandTop, bandBot]) {
      b.rotation.x = Math.PI / 2;
      b.position.copy(C);
      b.renderOrder = 25;
      b.frustumCulled = false;
      b.visible = false;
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

    // Majin Buu: an invisible runner the pink streak follows
    const buu = fx.add(new THREE.Object3D());
    const P = new THREE.Vector3(pt.x, pt.y + 0.1, pt.z);
    const sideAxis = new THREE.Vector3(Math.cos((20 * Math.PI) / 180), 0, -Math.sin((20 * Math.PI) / 180));
    const BUU_FROM = P.clone().addScaledVector(sideAxis, -2.2).add(new THREE.Vector3(0, 0.05, 0));
    const BUU_TO = P.clone().addScaledVector(sideAxis, 2.6).add(new THREE.Vector3(0, 0.12, 0));
    buu.position.copy(BUU_FROM);

    fx.onUpdate((dt) => {
      clock.value += dt;
      chunks.update(drive.t);
      orb.halo.quaternion.copy(camQ);
      orb.halo.rotateZ(clock.value * 0.8);
      god.mesh.quaternion.copy(camQ);
      for (let k = 0; k < zs.length; k++) {
        const z = zs[k]!;
        z.quaternion.copy(camQ);
        z.rotateZ((z.userData as ZData).w);
      }
    });

    // the timeline drives the analytic chunk ring (hit-stops and ramps included)
    tl.fromTo(drive, { t: 0 }, { t: T_END, duration: T_END, ease: 'none', immediateRender: false }, 0);
    // the two glyph bands turn like a dial, in opposite directions, the whole way through
    tl.fromTo(glyphs.inner.rotation, { z: 0 }, { z: 0.5, duration: T_END, ease: 'none', immediateRender: false }, 0);
    tl.fromTo(glyphs.outer.rotation, { z: 0.4 }, { z: -0.35, duration: T_END, ease: 'none', immediateRender: false }, 0);

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.74, key: 0.9, duration: 0.4 });

    /* S1 · the offering, from above: the band engraves itself around a pudding */
    c.shot(0, CRANE_A, { to: CRANE_B, hold: T_S2, ease: 'sine.inOut' });
    tl.set(pud.group, { visible: true }, 0);
    tl.call(() => {
      fx.key({ aim: pt, color: '#FFF0DA', intensity: 0.85, angle: 0.12, duration: 0.35 });
      fx.post('saturation', 0.85, 0.5);
      fx.edgeGlow(violet, 0.22, 0.6);
      fx.pedestalGlow(gold, 1.6, 0.4);
      fx.haze(violet, 0.5, 1.6);
      fx.sfx('mythic_rumble', { volume: 0.26, rate: 0.72 });
      fx.sfx('vfx_mech', { volume: 0.22, rate: 0.78, delay: 0.06 });
    }, [], 0);
    tl.fromTo(glyphs.inten, { value: 0 }, { value: 1.5, duration: 0.25, ease: 'power1.out', immediateRender: false }, 0.04);
    tl.fromTo(glyphs.draw, { value: 0 }, { value: 1, duration: 0.54, ease: 'sine.inOut', immediateRender: false }, 0.04);
    // typed as the cinemascope bars close (not before: the speaker line would sit over the picture), and gone
    // (fade included, ≈1.21) before Beerus' line at 1.30
    c.caption(0.24, { speaker: 'Whis', line: 'Sommo Beerus… il budino è servito.', original: 'ビルス様、プリンですよ', cps: 58, hold: 0.18 });

    /* S2 · the theft: low and close on the pudding; a pink blur, and it's gone */
    c.shot(T_S2, PUD_A, { to: PUD_B, hold: T_S3 - T_S2, ease: 'sine.out' });
    tl.call(() => {
      fx.light([pt.x + 0.45, pt.y + 0.6, pt.z + 0.55], { color: WARM_KEY, intensity: 2.4, distance: 2.4, attack: 0.08, duration: 0.62 });
      fx.key({ intensity: 0.6, angle: 0.1, duration: 0.1 });
    }, [], T_S2);
    // the custard jiggles to the rumble of something very large waking up
    tl.to(pud.body.scale, { x: 1.04, y: 0.93, z: 1.04, duration: 0.07, ease: 'sine.inOut', yoyo: true, repeat: 3 }, T_JIGGLE);
    tl.to(pud.body.scale, { x: 1, y: 1, z: 1, duration: 0.06, ease: 'sine.out' }, T_JIGGLE + 0.28);
    let stopBuu: ((fade?: number) => void) | null = null;
    tl.call(() => {
      buu.position.copy(BUU_FROM);
      stopBuu = fx.trail(buu, { color: BUU, width: 0.11, length: 12, intensity: 2.2 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 1.45 });
    }, [], T_STEAL - 0.05);
    tl.fromTo(buu.position, { x: BUU_FROM.x, y: BUU_FROM.y, z: BUU_FROM.z }, { x: BUU_TO.x, y: BUU_TO.y, z: BUU_TO.z, duration: 0.11, ease: 'none', immediateRender: false }, T_STEAL - 0.05);
    tl.set(pud.body, { visible: false }, T_STEAL);
    tl.call(() => {
      fx.sfx('ui_reroll', { volume: 0.4, rate: 1.25 });
      fx.sfx('stat_tick', { volume: 0.3, rate: 1.7, delay: 0.12 });
      tmp.set(pt.x, pt.y + 0.1, pt.z);
      fx.burst({
        count: 10,
        at: tmp,
        spread: 0.08,
        velocity: { dir: sideAxis, cone: 0.7, speed: [0.4, 1.2] },
        life: [0.5, 0.8],
        size: [0.08, 0.16],
        endScale: 2.2,
        color: [BUU, BUU_SOFT],
        drag: 2.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.7,
      });
      fx.burst({
        count: 14,
        at: tmp,
        spread: 0.06,
        velocity: { dir: sideAxis, cone: 0.9, speed: [1, 2.6] },
        life: [0.3, 0.55],
        size: [0.012, 0.026],
        color: [BUU, '#FFFFFF', BUU_SOFT],
        drag: 2.5,
        shape: 'star',
        intensity: 2,
      });
    }, [], T_STEAL);
    tl.call(() => stopBuu?.(0.12), [], T_STEAL + 0.08);
    // the empty saucer spins and rattles
    tl.fromTo(pud.saucer.rotation, { y: 0 }, { y: 1.6, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_STEAL);
    tl.to(pud.saucer.rotation, { x: 0.06, duration: 0.05, ease: 'sine.inOut', yoyo: true, repeat: 3 }, T_STEAL + 0.02);
    tl.to(pud.saucer.rotation, { x: 0, duration: 0.05 }, T_STEAL + 0.24);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */

    /* S3 · the awakening: gold eyes open in the dark… pull back, the god is there */
    c.shot(T_S3, EYES_A, { to: EYES_B, hold: T_PULL - T_S3, ease: 'sine.out' });
    c.move(T_PULL, WAKE, T_S4 - T_PULL + 0.02, 'power2.inOut');
    c.blackout(T_S3, { ambience: 0.02, exposure: 0.74, key: 0.04, duration: 0.05 });
    tl.set(god.mesh, { visible: true }, T_S3);
    tl.call(() => {
      fx.key({ intensity: 0, duration: 0.05 });
      fx.pedestalGlow(violet, 0.6, 0.1);
      fx.edgeGlow(DEEP, 0.2, 0.1);
      fx.post('saturation', 0.95, 0.1);
    }, [], T_S3);
    tl.fromTo(god.open, { value: 0 }, { value: 1, duration: 0.13, ease: 'power2.out', immediateRender: false }, T_EYES);
    tl.fromTo(god.eyeGlow, { value: 0 }, { value: 1.4, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_EYES);
    tl.to(god.eyeGlow, { value: 1, duration: 0.4, ease: 'power1.out' }, T_EYES + 0.12);
    tl.call(() => {
      fx.sfx('clash_standoff', { volume: 0.5, rate: 0.9 });
      fx.sfx('vfx_shadow', { volume: 0.45, rate: 0.7, delay: 0.04 });
      godPoint(god, cam, IMG_EYES[0], IMG_EYES[1], tmp);
      tmp.z += 0.4;
      fx.light(tmp, { color: gold, intensity: 6, distance: 5, duration: 0.5 });
      // the whole vault feels him wake: every slab on the table shivers
      for (const s of tableSlabs) fx.jolt(s.group, { height: 0.04, tilt: 0.04, duration: 0.3, delay: Math.random() * 0.1 });
    }, [], T_EYES);
    c.caption(T_EYES + 0.08, { speaker: 'Beerus', line: '…Chi ha mangiato il mio budino?', original: '僕のプリン…誰が食べた？', cps: 40, hold: 0.62 });

    // he materialises around his eyes, the aura licking off his outline
    tl.fromTo(god.reveal, { value: 0 }, { value: 1, duration: 0.64, ease: 'power1.inOut', immediateRender: false }, T_BODY);
    tl.fromTo(god.aura, { value: 0 }, { value: 1, duration: 0.5, ease: 'power1.out', immediateRender: false }, T_BODY + 0.2);
    tl.call(() => {
      fx.haze(violet, 0.9, 1.4);
      fx.ambience(0.06, 0.5);
      fx.edgeGlow(violet, 0.3, 0.5);
      fx.pedestalGlow(violet, 2.2, 0.5);
      fx.key({ aim: pt, color: mixHex(violet, DEEP, 0.2), intensity: 0.32, angle: 0.24, duration: 0.5 });
      fx.light([0, 3.2, -3.0], { color: violet, intensity: 9, distance: 8, attack: 0.4, duration: 1.4 });
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.82 });
      fx.sfx('vfx_aura', { volume: 0.22, rate: 0.7, delay: 0.15 });
    }, [], T_BODY);

    // sixteen chunks of basalt tear out of the table and rise into a lazy orbit
    tl.fromTo(chunks.rim, { value: 0 }, { value: 0.9, duration: 0.6, ease: 'power1.out', immediateRender: false }, T_RISE);
    tl.call(() => {
      fx.stream({
        rate: 34,
        duration: 0.9,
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
          delay: t0 - T_RISE,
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
          delay: t0 - T_RISE,
        });
      }
    }, [], T_RISE);

    /* S4 · the Sphere of Destruction: looking up past the fingertip at the god */
    c.shot(T_S4, FINGER_A, { to: FINGER_B, hold: T_HAKAI - T_S4, roll: 0.06, rollTo: 0.02 });
    tl.call(() => {
      fx.key({ aim: F, color: mixHex(violet, gold, 0.3), intensity: 0.7, angle: 0.14, duration: 0.3 });
      fx.sfx('mythic_charge', { volume: 0.42, rate: 0.8 });
      fx.light(F, { color: mixHex(violet, gold, 0.4), intensity: 9, distance: 5, attack: 0.2, duration: 0.4 });
      for (let k = 0; k < 2; k++) {
        fx.burst({
          count: 26,
          at: F,
          ring: { radius: [0.35, 0.8], axis: 'z' },
          velocity: { radial: [-2.6, -1.6], swirl: [0.6, 1.2] },
          life: [0.3, 0.42],
          size: [0.014, 0.03],
          color: [violet, LILAC, gold],
          drag: 3.2,
          shape: 'dot',
          intensity: [2, 3.2],
          delay: [k * 0.1, k * 0.1 + 0.1],
        });
      }
    }, [], T_ORB);
    tl.fromTo(orb.inten, { value: 0 }, { value: 2.2, duration: 0.2, ease: 'power1.out', immediateRender: false }, T_ORB);
    tl.fromTo(orb.haloInten, { value: 0 }, { value: 1.1, duration: 0.2, ease: 'power1.out', immediateRender: false }, T_ORB);
    tl.fromTo(orb.core.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 0.07, y: 0.07, z: 0.07, duration: 0.2, ease: 'back.out(1.6)', immediateRender: false }, T_ORB + 0.02);
    tl.fromTo(orb.halo.scale, { x: 0.0001, y: 0.0001 }, { x: 0.55, y: 0.55, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_ORB + 0.02);
    // …it ignites: a small sun on a fingertip
    tl.to(orb.sun, { value: 1, duration: 0.22, ease: 'power2.inOut' }, T_IGNITE);
    tl.to(orb.core.scale, { x: SUN_R, y: SUN_R, z: SUN_R, duration: 0.42, ease: 'expo.out' }, T_IGNITE);
    tl.to(orb.halo.scale, { x: SUN_R * 4.8, y: SUN_R * 4.8, duration: 0.42, ease: 'expo.out' }, T_IGNITE);
    tl.to(orb.inten, { value: 1.15, duration: 0.3, ease: 'power1.out' }, T_IGNITE);
    tl.to(orb.haloInten, { value: 1.0, duration: 0.3, ease: 'power1.out' }, T_IGNITE);
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.4, rate: 0.62 });
      fx.sfx('vfx_cosmic', { volume: 0.3, rate: 0.8, delay: 0.05 });
      fx.light(F, { color: SUN_MID, intensity: 22, distance: 7, attack: 0.15, duration: 0.75 });
      fx.flash(SUN_MID, 0.12, 0.25);
      fx.haze(SUN_MID, 0.7, 0.9);
      fx.shockwave(F, { color: SUN_HI, radius: 1.6, duration: 0.45, facing: 'camera', intensity: 2.4, thickness: 0.04 });
      fx.burst({
        count: 40,
        at: F,
        spread: 0.2,
        velocity: { radial: [1.2, 2.6], swirl: [0.5, 1.2] },
        life: [0.35, 0.6],
        size: [0.016, 0.034],
        color: [SUN_HI, SUN_MID, HOT],
        drag: 2.6,
        shape: 'ember',
        hot: 0.6,
        intensity: [2, 3],
      });
    }, [], T_IGNITE);

    // the fighting-game cut-in on his gold eyes
    const CUT_FOCUS: readonly [number, number] = [IMG_EYES[0], IMG_EYES[1] + 0.006];
    const CUT_ZOOM = 0.125;
    const eyesBand = c.cutIn(T_CUTIN, {
      focus: CUT_FOCUS,
      zoom: CUT_ZOOM,
      from: 'left',
      y: 0.265,
      height: 0.22,
      slant: 5,
      window: 0.4,
      windowX: 0.38,
      label: 'HAKAI',
      labelFont: 'display',
      sublabel: '破壊 · distruzione',
      colorA: '#24093F',
      colorB: gold,
      in: 0.12,
      hold: 0.42,
      out: 0.12,
      seed: 7,
    });
    {
      // the sky of the art pulled towards the god's violet (his skin is violet already), then gold glints composited
      // on the exact eyes of the art (inside the art layer, so they follow its zoom)
      el('div', { position: 'absolute', inset: '0', background: '#4B1F86', mixBlendMode: 'hue', opacity: '0.62' }, eyesBand.art);
      const glows: HTMLDivElement[] = [];
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = eyesBand.toWindow(ex, ey);
        const w = eyesBand.geom.imgW * 0.085;
        const h = eyesBand.geom.imgH * 0.036;
        glows.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${p.x - w / 2}px`,
              top: `${p.y - h / 2}px`,
              width: `${w}px`,
              height: `${h}px`,
              borderRadius: '50%',
              background: 'radial-gradient(ellipse at center, #FFFDF0 0%, #FFE58A 26%, rgba(232,200,96,0.75) 48%, rgba(232,200,96,0) 72%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            eyesBand.art,
          ),
        );
      }
      const tOn = T_CUTIN + 0.2;
      tl.fromTo(glows, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glows, { opacity: 0.35, scale: 0.8, duration: 0.26, ease: 'power1.in' }, tOn + 0.1);
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.35, rate: 1.2 }), [], T_CUTIN);
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.32, rate: 0.75 }), [], T_CUTIN + 0.2);

    // the mark: every stone flashes a violet outline (the instant before a Hakai)
    tl.to(chunks.rim, { value: 2.8, duration: 0.08, ease: 'power2.out' }, T_MARK);
    tl.to(god.eyeGlow, { value: 2.2, duration: 0.08, ease: 'power2.out' }, T_MARK);
    tl.to(orb.core.scale, { x: SUN_R * 0.9, y: SUN_R * 0.9, z: SUN_R * 0.9, duration: 0.14, ease: 'power2.in' }, T_HAKAI - 0.14);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.3, rate: 1.1 });
      fx.edgeGlow(violet, 0.4, 0.1);
    }, [], T_MARK);

    /* S5 · HAKAI — wide, dutch: everything crumbles into motes, in slow motion */
    c.shot(T_HAKAI, HAKAI_A, { to: HAKAI_B, hold: T_S6 - T_HAKAI, roll: -0.07, rollTo: -0.02, ease: 'power2.out' });
    c.ramp(T_HAKAI + 0.05, 0.3, { in: 0.05, hold: 0.34, out: 0.26 });
    c.caption(T_HAKAI, { speaker: 'Beerus', line: 'Hakai.', original: '破壊', cps: 0, hold: 0.8 });
    c.stamp(T_HAKAI + 0.03, { text: '破壊', font: 'cjk', x: 0.2, y: 0.44, size: 0.26, rotate: -4, color: gold, hollow: true, enter: 'slam', hold: 0.3, out: 0.2 });
    tl.call(() => {
      fx.sfx(sigKey, { volume: 1 });
      fx.sfx('vfx_shadow', { volume: 0.4, rate: 0.85, delay: 0.08 });
      fx.hitStop(0.1, 0.05);
      fx.flash(violet, 0.3, 0.32);
      fx.post('chroma', 0.012, 0.03);
      fx.edgeGlow(violet, 0.6, 0.05);
      fx.shockwave(F, { color: violet, radius: 2.4, duration: 0.55, facing: 'camera', intensity: 3, thickness: 0.05 });
      fx.shock(F, { strength: 0.03, radius: 1.0, duration: 0.6 });
      fx.light(F, { color: violet, intensity: 26, distance: 9, duration: 0.6 });
      fx.ambience(0.02, 0.04);
      fx.pedestalGlow(violet, 4.5, 0.06);
      fx.pedestalKick(16, 1.2);
      fx.haze(violet, 1.3, 1.2);
      fx.fov(-3);
      fx.shake(0.2);
      for (const s of tableSlabs) fx.jolt(s.group, { height: 0.06, tilt: 0.06, duration: 0.36, delay: 0.04 + Math.random() * 0.12 });
      // the empty saucer is not spared either
      pud.group.visible = false;
      tmp.set(pt.x, pt.y + 0.03, pt.z);
      fx.burst({
        count: 22,
        at: tmp,
        ring: { radius: [0.05, 0.24] },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9], swirl: [0.2, 0.6] },
        life: [0.6, 1.0],
        size: [0.016, 0.034],
        color: [violet, LILAC, CHINA],
        gravity: -0.8,
        drag: 1.4,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
    }, [], T_HAKAI);
    tl.call(() => {
      fx.post('chroma', 0, 0.4);
      fx.edgeGlow(violet, 0.3, 0.5);
      fx.ambience(0.07, 0.4);
    }, [], T_HAKAI + 0.06);
    tl.to(orb.core.scale, { x: SUN_R, y: SUN_R, z: SUN_R, duration: 0.12, ease: 'power2.out' }, T_HAKAI);
    tl.to(orb.haloInten, { value: 2.6, duration: 0.04, ease: 'none' }, T_HAKAI);
    tl.to(orb.haloInten, { value: 1.2, duration: 0.3, ease: 'power1.out' }, T_HAKAI + 0.05);
    tl.to(glyphs.tint, { value: 1, duration: 0.12, ease: 'power1.out' }, T_HAKAI);
    tl.to(glyphs.inten, { value: 2.4, duration: 0.08, ease: 'power2.out' }, T_HAKAI);
    tl.to(glyphs.inten, { value: 1.3, duration: 0.4, ease: 'power1.out' }, T_HAKAI + 0.1);
    tl.to(chunks.rim, { value: 1.2, duration: 0.3, ease: 'power1.out' }, T_HAKAI + 0.04);

    // the disintegration, chunk by chunk: rising violet motes, dark ash, a few gold sparks
    for (let i = 0; i < chunks.n; i++) {
      const bt = chunks.burnStart(i);
      tl.call(() => {
        chunks.pos(i, bt, tmp);
        fx.burst({
          count: 16,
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
          solid: false,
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

    // the god flares gold… and burns away upward into violet motes; his eyes close last
    tl.to(god.flare, { value: 1.2, duration: 0.05, ease: 'power2.out' }, T_HAKAI);
    tl.to(god.flare, { value: 0, duration: 0.3, ease: 'power1.out' }, T_HAKAI + 0.08);
    tl.to(god.warp, { value: 1, duration: 0.1, ease: 'power2.out' }, T_HAKAI);
    tl.to(god.reveal, { value: 0, duration: 0.42, ease: 'power1.in' }, T_APP_OUT);
    tl.to(god.aura, { value: 0, duration: 0.3, ease: 'power1.in' }, T_APP_OUT);
    tl.call(() => {
      godPoint(god, cam, 0.54, 0.3, tmp);
      fx.burst({
        count: 140,
        at: tmp,
        spread: [god.width * 0.28, god.height * 0.3, 0.2],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.4, 1.4], swirl: [0.2, 0.5] },
        life: [0.7, 1.2],
        size: [0.03, 0.07],
        color: [violet, LILAC, violet, gold],
        gravity: -0.6,
        drag: 0.9,
        shape: 'ember',
        intensity: [1.2, 2.2],
        delay: [0, 0.35],
      });
    }, [], T_APP_OUT);
    tl.to(god.open, { value: 0, duration: 0.1, ease: 'power2.in' }, T_EYES_SHUT);
    tl.set(god.mesh, { visible: false }, T_EYES_SHUT + 0.12);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */

    /* S6 · the sun falls on the pedestal, becomes the Hakai sphere, breathes in… implodes */
    c.shot(T_S6, DROP_A, { to: DROP_B, hold: T_IMPLODE - T_S6, ease: 'sine.inOut' });
    let stopTrail: ((fade?: number) => void) | null = null;
    tl.call(() => {
      fx.key({ aim: pt, color: violet, intensity: 0.9, angle: 0.22, duration: 0.3 });
      fx.sfx('card_whoosh', { volume: 0.32, rate: 0.7 });
      fx.edgeGlow(violet, 0.28, 0.3);
      stopTrail = fx.trail(orb.group, { color: SUN_MID, width: 0.18, length: 16, intensity: 2.6 });
    }, [], T_DESCEND);
    tl.to(orb.group.position, { x: C.x, y: C.y, z: C.z, duration: T_SPHERE - T_DESCEND, ease: 'power2.in' }, T_DESCEND);
    tl.to(orb.core.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.1, ease: 'power2.in' }, T_SPHERE);
    tl.to(orb.halo.scale, { x: 0.0001, y: 0.0001, duration: 0.1, ease: 'power2.in' }, T_SPHERE);
    tl.set(orb.inten, { value: 0 }, T_SPHERE + 0.1);
    tl.set(orb.haloInten, { value: 0 }, T_SPHERE + 0.1);
    tl.to(glyphs.inten, { value: 3.2, duration: 0.08, ease: 'power2.out' }, T_SPHERE);
    tl.to(glyphs.inten, { value: 1.6, duration: 0.3, ease: 'power1.out' }, T_SPHERE + 0.1);

    tl.call(() => {
      stopTrail?.(0.15);
      fx.sfx('mythic_portal', { volume: 0.4, rate: 0.85 });
      fx.sfx('clash_hit', { volume: 0.3, rate: 0.6 });
      fx.light(C, { color: violet, intensity: 18, distance: 7, attack: 0.08, duration: 0.45 });
      fx.flash(violet, 0.16, 0.25);
      fx.shake(0.16);
      fx.shockwave(ground, { color: violet, radius: 2.0, duration: 0.45, facing: 'y', intensity: 2.4, thickness: 0.05 });
      // the last violet dust of the destroyed stones is drawn into the sphere
      const drag = 4;
      const travel = 0.24;
      const reach = 1 - Math.exp(-drag * travel);
      for (let i = 0; i < chunks.n; i++) {
        chunks.pos(i, T_SPHERE, tmp);
        tmp.y += 0.45;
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
    tl.fromTo(sphere.mesh.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 0.95, y: 0.95, z: 0.95, duration: 0.16, ease: 'expo.out', immediateRender: false }, T_SPHERE);
    // it breathes in…
    tl.to(sphere.mesh.scale, { x: 0.84, y: 0.84, z: 0.84, duration: T_IMPLODE - T_SPHERE - 0.16, ease: 'sine.inOut' }, T_SPHERE + 0.16);

    // …and implodes: crash-in, the room goes black
    c.move(T_IMPLODE, CRASH, T_POP - T_IMPLODE, 'power2.in');
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.6 });
      fx.ambience(0, 0.14);
      fx.key({ intensity: 0.3, duration: 0.14 });
      fx.burst({
        count: 56,
        at: C,
        ring: { radius: [1.0, 1.45], axis: 'z' },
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

    /* S7 · the slab materialises from the singularity — hero frame — and the god yawns */
    c.shot(T_POP, SHOT.hero({ yaw: -10, pitch: -9, dist: 3.8 }), {
      to: SHOT.hero({ yaw: -4, pitch: -6, dist: 3.45 }),
      hold: T_HERO - T_POP + 0.16,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.16, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.lightsUp(T_POP, { ambience: 0.34, exposure: 0.95, key: 1.15, duration: 0.5 });

    reveal(ctx, tl, T_POP);
    enterFrom(ctx, tl, T_POP, { scale: 0.06, rot: [0, 0.9, 0], duration: 0.44, ease: 'expo.out' });
    c.tableQuake(T_POP + 0.02, { height: 0.1, tilt: 0.08, duration: 0.45, stagger: 0.02 });
    tl.call(() => {
      fx.hitStop(0.07, 0.05);
      fx.sfx('vfx_impact', { volume: 0.55, rate: 0.82 });
      // kept light: the hero frame's own cream flash lands 0.12 s later and the two would stack into a wash
      fx.flash(violet, 0.1, 0.18);
      fx.light(C, { color: gold, intensity: 11, distance: 8, duration: 0.6 });
      fx.shockwave(ground, { color: gold, radius: 3.4, duration: 0.7, facing: 'y', intensity: 3, thickness: 0.04 });
      fx.shockwave(C, { color: violet, radius: 1.7, duration: 0.42, facing: 'camera', intensity: 2.4, thickness: 0.05 });
      fx.shock(C, { strength: 0.024, radius: 0.75, duration: 0.5 });
      fx.shake(0.3);
      fx.fov(5);
      fx.pedestalKick(28, 1.6);
      fx.pedestalGlow(gold, 5, 0.05);
      fx.key({ aim: C, color: mixHex(gold, WARM_KEY, 0.45), duration: 0.25 });
      fx.post('saturation', 0.95, 0.4);
      fx.edgeGlow(violet, 0.3, 0.1);
      fx.haze(violet, 0.6, 0.9);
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
    tl.set(echo.opacity, { value: 0.7 }, T_POP);
    tl.fromTo(echo.object.scale, { x: 0.4, y: 0.4 }, { x: 1.45, y: 1.45, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_POP);
    tl.to(echo.opacity, { value: 0, duration: 0.42, ease: 'power2.in' }, T_POP + 0.06);

    // the arm rings slide in and clasp ON the hero frame, then vanish: the title card gets a clean slab
    const RING_IN = T_HERO - T_POP;
    tl.set([bandTop, bandBot], { visible: true }, T_POP);
    tl.set(band.opacity, { value: 1 }, T_POP);
    tl.fromTo(bandTop.position, { y: C.y + 1.3 }, { y: C.y + 0.5, duration: RING_IN, ease: 'expo.out', immediateRender: false }, T_POP);
    tl.fromTo(bandBot.position, { y: C.y - 1.1 }, { y: C.y - 0.5, duration: RING_IN, ease: 'expo.out', immediateRender: false }, T_POP);
    tl.fromTo([bandTop.scale, bandBot.scale], { x: 1.7, y: 1.7, z: 1.7 }, { x: 1, y: 1, z: 1, duration: RING_IN, ease: 'expo.out', immediateRender: false }, T_POP);
    tl.to([bandTop.scale, bandBot.scale], { x: 0.71, y: 0.71, z: 0.71, duration: 0.14, ease: 'back.in(2)' }, T_HERO);
    tl.to(band.intensity, { value: 3.6, duration: 0.12, ease: 'power2.in' }, T_HERO);
    tl.to(band.opacity, { value: 0, duration: 0.14, ease: 'power1.in' }, T_HERO + 0.1);
    tl.set([bandTop, bandBot], { visible: false }, T_HERO + 0.26);
    tl.call(() => fx.sfx('ui_click', { volume: 0.4, rate: 0.7 }), [], T_HERO + 0.12);

    // the hieroglyphs blaze gold, then calm down
    tl.to(glyphs.tint, { value: 0, duration: 0.25, ease: 'power1.out' }, T_POP);
    tl.to(glyphs.inten, { value: 3.6, duration: 0.05, ease: 'none' }, T_POP);
    tl.to(glyphs.inten, { value: 1.2, duration: 0.7, ease: 'power1.out' }, T_POP + 0.06);
    tl.to(glyphs.inten, { value: 0, duration: 0.3, ease: 'power1.in' }, T_SETTLE - 0.1);

    // HERO FRAME (title card here)
    // no flare: on the plaque's top edge it would run right behind the subtitle of the title card
    c.heroFrame(T_HERO, { color: gold, flare: false, freeze: 0.07 });
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.3, rate: 0.78 }), [], T_HERO);

    tl.call(() => {
      fx.edgeGlow(gold, 0, 0.6);
      fx.post('vignette', 0.85, 0.6);
      fx.post('saturation', 1, 0.6);
      fx.key({ color: mixHex(WARM_KEY, gold, 0.2), intensity: 0.95, angle: 0.3, duration: 0.6 });
      fx.pedestalGlow(gold, 2.2, 0.6);
    }, [], T_CALM);

    /* the god yawns, and dozes off */
    tl.call(() => fx.sfx('vfx_stealth', { volume: 0.26, rate: 0.6 }), [], T_YAWN);
    tl.to(slab.body.scale, { x: 0.975, y: 1.045, z: 1, duration: 0.2, ease: 'sine.out' }, T_YAWN);
    tl.to(slab.body.rotation, { x: -0.035, z: 0.04, duration: 0.2, ease: 'sine.out' }, T_YAWN);
    tl.to(slab.body.position, { y: 0.03, duration: 0.2, ease: 'sine.out' }, T_YAWN);
    tl.to(slab.body.scale, { x: 1, y: 1, z: 1, duration: 0.24, ease: 'sine.inOut' }, T_YAWN + 0.2);
    tl.to(slab.body.rotation, { x: 0.025, z: 0, duration: 0.24, ease: 'sine.inOut' }, T_YAWN + 0.2);
    tl.to(slab.body.position, { y: -0.01, duration: 0.24, ease: 'sine.inOut' }, T_YAWN + 0.2);

    // z… Z… Z — off the top-right corner, out of the portrait, drifting sideways (never up into the title card);
    // they outlive the timeline (scope-owned tweens)
    const zSize = [0.13, 0.17, 0.21] as const;
    const zDrift = [0.42, 0.55, 0.68] as const;
    const zRise = [0.2, 0.26, 0.32] as const;
    for (let k = 0; k < T_Z.length; k++) {
      tl.call(() => {
        const z = zs[k]!;
        const zd = z.userData as ZData;
        const size = zSize[k]!;
        slabPoint(ctx, 0.62, 0.5, 0.14, tmp2);
        z.position.copy(tmp2);
        zd.op = 0;
        const zt = fx.timeline();
        zt.to(zd, { op: 1, duration: 0.1, ease: 'power1.out' }, 0);
        zt.fromTo(z.scale, { x: size * 0.2, y: size * 0.2 }, { x: size, y: size, duration: 0.35, ease: 'back.out(2.2)' }, 0);
        zt.to(z.position, { x: tmp2.x + zDrift[k]!, y: tmp2.y + zRise[k]!, z: tmp2.z + 0.1, duration: 1.0, ease: 'sine.out' }, 0);
        zt.fromTo(zd, { w: -0.3 }, { w: 0.3, duration: 0.33, ease: 'sine.inOut', yoyo: true, repeat: 2 }, 0);
        zt.to(zd, { op: 0, duration: 0.4, ease: 'power1.in' }, 0.6);
        fx.sfx('ui_hover', { volume: 0.2, rate: 0.62 + k * 0.08 });
      }, [], T_Z[k]!);
    }

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: T_END - T_SETTLE - 0.2 }, T_SETTLE + 0.2);
  },
};

export default hakai;
