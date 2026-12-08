import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  color,
  uniform,
  attribute,
  texture,
  step,
  smoothstep,
  length,
  abs,
  max,
  mix,
  mul,
  dot,
  fract,
  hash,
  instanceIndex,
  select,
  frontFacing,
  normalView,
  positionViewDirection,
  normalize,
  mx_noise_float,
  mx_worley_noise_vec2,
  uv,
  sin,
  atan,
  clamp,
  time,
  positionLocal,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { CameraPose } from '../../engine/CameraRig';
import { SLAB } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import { reveal, settle, slabPoint } from '../choreo';
import { cutscene, SHOT, orbit, dollyIn, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  KYŌKA SUIGETSU — Sōsuke Aizen (Bleach)                          ~6.1 s (+0.45 s prelude, ≈ +0.6 s of ramp/hit-stop)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Aizen never "arrives": by the time you see him, you have already been deceived. The whole cutscene is a
 *  magic trick played on the players — and on the camera, and on the vault's own spotlight.
 *  No focus lines, no shouted kanji: quiet, surgical, condescending. The one loud moment is the glass.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.02  «KUDAKERO»  EXTREME CLOSE-UP, low, 3/4 from P1's side, tilting down a zanpakutō that hangs
 *                point-down in the dark above the pedestal: green-corded tsuka, square gold tsuba (the sword of
 *                the portrait). A cold glint runs down the blade and dies on the edge (*tick*).
 *                Top caption: «Infrangiti, Kyōka Suigetsu.» (砕けろ「鏡花水月」). Hairline fractures race
 *                down the steel… and the blade SHATTERS into a swarm of mirror petals that billow at the lens —
 *                the shikai release: whoever sees it is under the complete hypnosis from now on (= the players).
 *                SFX: mythic_sword_draw (low) · stat_tick · clash_crack (short) · vfx_stealth + card_whoosh.
 *  S2 1.02–2.42  «LA MENZOGNA»  Hard cut to a calm MEDIUM SHOT that drifts LEFT: the petals pour into a slab
 *                shape off-centre, left of the pedestal — a perfect replica of the real slab (only a faint
 *                lavender sheen gives it away). The motorised key light swings over to it; the camera, hypnotised
 *                too, frames it. Ordinary «thunk»; a slow ripple spreads beneath it (the moon in the water).
 *                Rewatch detail at 1.80: an ivory outline glints in the EMPTY centre, and the Hōgyoku throbs
 *                once where a chest would be. 2.04 «tink»: a star crack on the decoy's glass. 2.16 the SCENE
 *                cracks like a pane of glass between us and the vault; colour drains, an invert blink, hit-stop.
 *
 *  II · MANIFESTAZIONE
 *  2.28 SHATTER (sfxKey mythic_glass) — the decoy bursts into mirror shards (portrait fragments in front,
 *                silvered backs), the pane drops away in glittering pieces; SPEED RAMP 0.3×.
 *  S3 2.42–3.52  «LA VERITÀ»  Hard cut, LOW 3/4 from P1's side, looking past the decoy's shards tumbling in slow
 *                motion: the REAL slab has been hovering on the pedestal all along, perfectly still. The light
 *                follows the truth. Aizen himself rises, enormous, in the haze behind it — a spectral projection
 *                rippling like the moon on water. Bottom caption, the line every fan knows:
 *                «Da quando ti sei illuso che non usassi Kyōka Suigetsu?» (いつから鏡花水月を遣っていないと錯覚していた?)
 *                Fighting-game CUT-IN low across the frame (his giant spectre stays visible above it), slanted the
 *                "wrong" way, from the left: the famous opaque GLARE sweeps across his glasses and hides his eyes,
 *                the smirk stays. 「鏡花水月」.
 *  S4 3.52–4.46  «HŌGYOKU»  Wide, over P2's row: behind the slab the butterfly wings of his final evolution unfurl;
 *                the Hōgyoku materialises at chest height and beats twice — each beat is a wave of crushing
 *                reiatsu that sweeps the table and makes every slab on it shudder.
 *
 *  III · HERO FRAME
 *  S5 4.46–6.14  «STARE NEI CIELI»  Hard cut, low hero angle rising to the mythic pose: a pale-gold Negación shaft
 *                falls on the slab from above (the ascent of «From now on, I will stand in the heavens» —
 *                caption «D'ora in poi, sarò io a stare nei cieli.» これからは 私が天に立つ), the Hōgyoku sinks
 *                into the glass (kintsugi pulse), the wings beat once and crumble into lavender dust. HERO FRAME +
 *                title at 4.70. Last touch at 5.16: *ting* — the glint on his glasses. Settle 5.92 → 6.14.
 *
 *  Source nods: the release command «Kudakero» and the shattering shikai of Kyōka Suigetsu · complete hypnosis
 *  (the decoy everyone believes in; the fake Aizen everybody mourned) · «Since when were you under the
 *  impression…» · the glasses glare of Captain Aizen · the Hōgyoku in his chest and his butterfly evolution ·
 *  overwhelming reiatsu · Negación and «私が天に立つ».
 */

type FU = THREE.UniformNode<'float', number>;
type P2 = [number, number];
type R2 = readonly [number, number];

const VIOLET = '#5E2B97';
const VIOLET_HOT = '#8C57DA';
const LAVENDER = '#B9A8E6';
const IVORY = '#F4F1EA';
const SILVER = '#D8D5E2';
/** Calm white with a breath of violet for the truth. */
const TRUTH_WHITE = '#ECE6F4';
/** Negación: pale gold light from the heavens. */
const NEGACION = '#FFE3A6';
const KINTSUGI = '#E6B84C';

/* ── timeline beats (s) ─────────────────────────────────────────────────── */
const T_GLINT = 0.05;
const T_TING = 0.4;
const T_SPLIT = 0.56;
const T_RELEASE = 0.7;
const T_S2 = 1.02;
const T_GATHER0 = 1.04;
const T_GATHER1 = 1.5;
const T_DECOY = 1.36;
const T_LAND = 1.5;
const T_HINT = 1.8;
const T_HAIRLINE = 2.04;
const T_CRACK = 2.16;
const T_SHATTER = 2.28;
const T_S3 = 2.42;
const T_CUT = 2.84;
const T_S4 = 3.52;
const T_WINGS = 3.54;
const T_HOG = 3.6;
const T_LUB = 3.82;
const T_DUB = 4.01;
const T_S5 = 4.46;
const T_ABSORB = 4.5;
const T_CRUMBLE = 4.56;
const T_HERO = 4.7;
const T_GLASSES = 5.16;
const T_SETTLE = 5.92;

/** Hōgyoku: slab-local chest point in front of the glass, and its radius. */
const HOG_Y = -0.2;
const HOG_Z = SLAB.D / 2 + 0.07;
const HOG_R = 0.058;

/** Butterfly wings (slab-local, behind the slab): tip direction in the unit quadrant, fold/open angles. */
const WING_A = 0.7;
const WING_FOLD = 1.5;
const WING_OPEN = 0.32;

/** Decoy pose relative to the rest pose (left of the pedestal, turned slightly to the camera). */
const DECOY_DX = -1.36;
const DECOY_RY = 0.13;
/** Crack origin on the decoy face (slab-local units). */
const CRACK_O: P2 = [0.07, 0.17];
/** Distance of the illusion pane in front of the camera. */
const PANE_D = 1.6;

/** The zanpakutō: tsuba centre (world), blade length, half width. */
const SWORD_AT: readonly [number, number, number] = [0, 2.06, -0.55];
const BLADE_L = 1.32;
const BLADE_HW = 0.027;
const PETALS = 300;

/**
 * Portrait calibration (public/assets/portraits/sosuke-aizen.webp, 640 × 768): the glasses' lenses, the face
 * (between the eyes / the smirk), and the glasses on the slab face (slab-local units, cover-fit window).
 */
const LENS_L: readonly [number, number, number, number] = [341 / 640, 61 / 768, 366 / 640, 75 / 768];
const LENS_R: readonly [number, number, number, number] = [375 / 640, 61 / 768, 401 / 640, 75 / 768];
const FACE_FOCUS: readonly [number, number] = [0.574, 0.1];
const SLAB_GLASSES: readonly [number, number] = [0.074, 0.36];

/* ── camera ──────────────────────────────────────────────────────────── */
/** S1: on the tsuba, then down the blade to the tip. */
const SWORD_A = orbit({ target: [0, 1.98, -0.55], yaw: -30, pitch: -12, dist: 0.95, fov: 32 });
const SWORD_B = orbit({ target: [0, 1.5, -0.55], yaw: -19, pitch: -2, dist: 1.2, fov: 34 });
/** S2: starts on the centre, drifts (hypnotised) to frame the decoy. */
const LIE_A: CameraPose = { position: [0.25, 2.3, 4.35], target: [-0.45, 1.5, -0.55], fov: 41 };
const FOOLED: CameraPose = { position: [-0.74, 2.15, 3.95], target: [-0.98, 1.45, -0.55], fov: 39 };
/** S3: low from P1's side, through the falling shards. */
const TRUTH_A = orbit({ target: [0, 1.5, -0.55], yaw: -36, pitch: -5, dist: 5.0, fov: 40 });
const TRUTH_B = orbit({ target: [0, 1.5, -0.55], yaw: -26, pitch: -3, dist: 4.25, fov: 40 });
/** S4: wide over P2's row. */
const ROW_A = SHOT.overTable(1, { yaw: 50, pitch: 9, dist: 6.2, fov: 34, target: [0, 1.42, -0.6] });
/** S5: low hero, then the mythic pose. */
const HERO_A = SHOT.hero({ yaw: -8, pitch: -9, dist: 3.7, fov: 46 });
const HERO_B = SHOT.hero({ yaw: -3, pitch: -6, dist: 3.4, fov: 45 });

const rr = (r: R2): number => r[0] + Math.random() * (r[1] - r[0]);

/* ── glass fracture layout: radial cracks + jittered concentric rings, clipped to a rect ── */

function clipRect(poly: P2[], hw: number, hh: number): P2[] {
  let out = poly;
  const planes: readonly (readonly [number, number, number])[] = [
    [1, 0, hw],
    [-1, 0, hw],
    [0, 1, hh],
    [0, -1, hh],
  ];
  for (const [nx, ny, c] of planes) {
    const inp = out;
    out = [];
    for (let i = 0; i < inp.length; i++) {
      const a = inp[i]!;
      const b = inp[(i + 1) % inp.length]!;
      const da = nx * a[0] + ny * a[1] - c;
      const db = nx * b[0] + ny * b[1] - c;
      if (da <= 0) out.push(a);
      if (da <= 0 !== db <= 0) {
        const t = da / (da - db);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    if (out.length < 3) return [];
  }
  return out;
}

function polyArea(p: P2[]): number {
  let s = 0;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

interface Layout {
  polys: { pts: P2[]; seed: number }[];
  ox: number;
  oy: number;
  /** Farthest rect corner from the origin. */
  maxR: number;
}

function crackLayout(w: number, h: number, ox: number, oy: number, rays: number, rings: readonly number[]): Layout {
  const hw = w / 2;
  const hh = h / 2;
  const base = Math.random() * Math.PI * 2;
  const angles: number[] = [];
  for (let i = 0; i < rays; i++) angles.push(base + ((i + (Math.random() - 0.5) * 0.55) * Math.PI * 2) / rays);
  const far = Math.hypot(w, h) * 2;
  const ringPts: P2[][] = rings.map((r) =>
    angles.map((a): P2 => {
      const rad = r * (0.8 + Math.random() * 0.4);
      return [ox + Math.cos(a) * rad, oy + Math.sin(a) * rad];
    }),
  );
  const farPts = angles.map((a): P2 => [ox + Math.cos(a) * far, oy + Math.sin(a) * far]);
  const last = rings.length - 1;
  const polys: Layout['polys'] = [];
  const minArea = w * h * 0.00015;
  for (let i = 0; i < rays; i++) {
    const j = (i + 1) % rays;
    const cells: P2[][] = [[[ox, oy], ringPts[0]![i]!, ringPts[0]![j]!]];
    for (let k = 0; k < last; k++) cells.push([ringPts[k]![i]!, ringPts[k + 1]![i]!, ringPts[k + 1]![j]!, ringPts[k]![j]!]);
    cells.push([ringPts[last]![i]!, farPts[i]!, farPts[j]!, ringPts[last]![j]!]);
    for (const c of cells) {
      const pts = clipRect(c, hw, hh);
      if (pts.length >= 3 && polyArea(pts) > minArea) polys.push({ pts, seed: Math.random() });
    }
  }
  const maxR = Math.max(Math.hypot(hw - ox, hh - oy), Math.hypot(hw + ox, hh - oy), Math.hypot(hw - ox, hh + oy), Math.hypot(hw + ox, hh + oy));
  return { polys, ox, oy, maxR };
}

/**
 * One shard = a fan of triangles around its centroid. Attributes:
 *  lp   rect-space position (constant under motion: drives texture lookup + crack front)
 *  edge 0 at the centroid, 1 on the outline;  eh  centroid→edge height of that triangle,
 *  so (1 - edge) * eh is the world distance to the shard outline (uniform-width crack lines).
 */
function shardGeometry(pts: P2[], seed: number): { geo: THREE.BufferGeometry; cx: number; cy: number } {
  let cx = 0;
  let cy = 0;
  for (const p of pts) {
    cx += p[0];
    cy += p[1];
  }
  cx /= pts.length;
  cy /= pts.length;
  const n = pts.length;
  const pos = new Float32Array(n * 9);
  const nrm = new Float32Array(n * 9);
  const lp = new Float32Array(n * 6);
  const edge = new Float32Array(n * 3);
  const eh = new Float32Array(n * 3);
  const sd = new Float32Array(n * 3).fill(seed);
  for (let k = 0; k < n; k++) {
    const a = pts[k]!;
    const b = pts[(k + 1) % n]!;
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const elen = Math.hypot(ex, ey) || 1e-6;
    const hgt = Math.max(1e-4, Math.abs(ex * (cy - a[1]) - ey * (cx - a[0])) / elen);
    const verts: readonly (readonly [number, number, number])[] = [
      [cx, cy, 0],
      [a[0], a[1], 1],
      [b[0], b[1], 1],
    ];
    for (let m = 0; m < 3; m++) {
      const v = k * 3 + m;
      const [x, y, e] = verts[m]!;
      pos[v * 3] = x - cx;
      pos[v * 3 + 1] = y - cy;
      nrm[v * 3 + 2] = 1;
      lp[v * 2] = x;
      lp[v * 2 + 1] = y;
      edge[v] = e;
      eh[v] = hgt;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute('lp', new THREE.BufferAttribute(lp, 2));
  geo.setAttribute('edge', new THREE.BufferAttribute(edge, 1));
  geo.setAttribute('eh', new THREE.BufferAttribute(eh, 1));
  geo.setAttribute('seed', new THREE.BufferAttribute(sd, 1));
  return { geo, cx, cy };
}

interface LaunchOptions {
  /** In-plane speed away from the crack origin. */
  out: R2;
  /** Speed along the local +Z (towards the viewer). */
  toward: R2;
  /** Extra local +Y speed. */
  lift: R2;
  /** Radians per second. */
  spin: R2;
  /** World-down acceleration. */
  gravity: number;
  drag: number;
  /** Seconds of delay at the far edge (shards near the impact leave first). */
  stagger: number;
}

/** A set of glass shards that sit assembled until launched, then fall and tumble (allocation-free update). */
class ShardSet {
  readonly group = new THREE.Group();
  readonly meshes: THREE.Mesh[] = [];
  private readonly cx: number[] = [];
  private readonly cy: number[] = [];
  private readonly layout: Layout;
  private vel = new Float32Array(0);
  private spin = new Float32Array(0);
  private delay = new Float32Array(0);
  private axes: THREE.Vector3[] = [];
  private readonly g = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private drag = 0;
  private clock = 0;
  private active = false;

  constructor(layout: Layout, material: THREE.Material, renderOrder: number) {
    this.layout = layout;
    for (const p of layout.polys) {
      const { geo, cx, cy } = shardGeometry(p.pts, p.seed);
      const m = new THREE.Mesh(geo, material);
      m.position.set(cx, cy, 0);
      m.frustumCulled = false;
      m.renderOrder = renderOrder;
      this.group.add(m);
      this.meshes.push(m);
      this.cx.push(cx);
      this.cy.push(cy);
    }
  }

  launch(o: LaunchOptions): void {
    const n = this.meshes.length;
    this.vel = new Float32Array(n * 3);
    this.spin = new Float32Array(n);
    this.delay = new Float32Array(n);
    this.axes = [];
    const qi = new THREE.Quaternion();
    this.group.updateWorldMatrix(true, false);
    this.group.getWorldQuaternion(qi).invert();
    this.g.set(0, -o.gravity, 0).applyQuaternion(qi);
    this.drag = o.drag;
    const { ox, oy, maxR } = this.layout;
    for (let i = 0; i < n; i++) {
      const dx = this.cx[i]! - ox;
      const dy = this.cy[i]! - oy;
      const d = Math.hypot(dx, dy) || 1e-4;
      const s = rr(o.out);
      this.vel[i * 3] = (dx / d) * s;
      this.vel[i * 3 + 1] = (dy / d) * s + rr(o.lift);
      this.vel[i * 3 + 2] = rr(o.toward);
      this.spin[i] = rr(o.spin) * (Math.random() < 0.5 ? -1 : 1);
      this.delay[i] = (d / maxR) * o.stagger;
      this.axes.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.6).normalize());
    }
    this.clock = 0;
    this.active = true;
  }

  update(dt: number): void {
    if (!this.active || dt <= 0) return;
    this.clock += dt;
    const k = Math.max(0, 1 - this.drag * dt);
    const v = this.vel;
    for (let i = 0; i < this.meshes.length; i++) {
      if (this.clock < this.delay[i]!) continue;
      const m = this.meshes[i]!;
      const j = i * 3;
      v[j] = (v[j]! + this.g.x * dt) * k;
      v[j + 1] = (v[j + 1]! + this.g.y * dt) * k;
      v[j + 2] = (v[j + 2]! + this.g.z * dt) * k;
      m.position.x += v[j]! * dt;
      m.position.y += v[j + 1]! * dt;
      m.position.z += v[j + 2]! * dt;
      this.q.setFromAxisAngle(this.axes[i]!, this.spin[i]! * dt);
      m.quaternion.multiply(this.q);
    }
  }
}

/* ── materials ──────────────────────────────────────────────────────────── */

interface ShardUniforms {
  /** Crack front (fraction of maxR). */
  grow: FU;
  fade: FU;
}

function shardAttrs() {
  const lp = attribute<'vec2'>('lp', 'vec2');
  const e = attribute<'float'>('edge', 'float');
  const eh = attribute<'float'>('eh', 'float');
  const seed = attribute<'float'>('seed', 'float');
  return { lp, dEdge: float(1).sub(e).mul(eh), seed };
}

/**
 * Mirror shards of the decoy: portrait fragment + obsidian/kintsugi frame on the front, silvered
 * back, ivory fracture lines. With face = 0 only the cracks draw (overlay on the intact decoy).
 */
function decoyMaterial(fx: FxScope, slab: Slab, L: Layout, u: ShardUniforms & { face: FU; glint: FU }): THREE.MeshBasicNodeMaterial {
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const { lp, dEdge, seed } = shardAttrs();
  const line = smoothstep(0.01, 0.0, dEdge);
  const halo = smoothstep(0.035, 0.0, dEdge).mul(0.2);
  const front = smoothstep(u.grow, u.grow.sub(0.05), length(lp.sub(vec2(L.ox, L.oy))).div(L.maxR));
  const suv = lp.add(vec2(SLAB.W / 2, SLAB.H / 2)).div(vec2(SLAB.W, SLAB.H));
  const win = suv.sub(vec2(0.06, 0.12)).div(vec2(0.88, 0.64));
  const inWin = step(0.0, win.x).mul(step(win.x, 1.0)).mul(step(0.0, win.y)).mul(step(win.y, 1.0));
  const pTex = slab.portraitNode.value as THREE.Texture;
  const pix = texture(pTex, win.mul(slab.portraitRepeat).add(slab.portraitOffset));
  const vein = smoothstep(0.035, 0.0, abs(mx_noise_float(vec3(suv.x.mul(4.0), suv.y.mul(6.5), 1.7)))).mul(float(1).sub(inWin));
  const frameCol = mix(color('#0F0D14'), color('#2B2538'), suv.y).add(color(KINTSUGI).mul(vein).mul(1.3));
  const faceCol = mix(frameCol, pix.rgb.mul(0.72), inWin.mul(pix.a)).mul(color('#D9D2EA'));
  const facing = abs(dot(normalView, positionViewDirection));
  const backCol = mix(color('#6A6680'), color(SILVER), facing.pow(2.0)).mul(seed.mul(0.35).add(0.75));
  const base = select(frontFacing, faceCol, backCol);
  // mirror glint: Blinn half-vector towards a virtual light above-right of the camera
  const half = normalize(vec3(0.35, 0.8, 0.45).add(positionViewDirection));
  const glint = abs(dot(normalView, half)).pow(60.0).mul(u.glint).mul(seed.mul(0.8).add(0.5));
  const cracks = line.mul(1.5).add(halo.mul(0.6)).mul(front);
  mat.colorNode = base.mul(u.face).add(color(IVORY).mul(cracks)).add(color(IVORY).mul(glint.mul(1.8)));
  mat.opacityNode = max(u.face, line.add(halo).mul(front)).mul(u.fade).min(1.0);
  return mat;
}

/** The illusion pane in front of the camera: additive ivory fractures + faint faceted glass. */
function paneMaterial(fx: FxScope, L: Layout, u: ShardUniforms & { fill: FU; sheen: FU }): THREE.MeshBasicNodeMaterial {
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const { lp, dEdge, seed } = shardAttrs();
  const line = smoothstep(0.0027, 0.0, dEdge);
  const halo = smoothstep(0.015, 0.0, dEdge).mul(0.18);
  const dist = length(lp.sub(vec2(L.ox, L.oy))).div(L.maxR);
  const front = smoothstep(u.grow, u.grow.sub(0.04), dist);
  // bright near the impact, delicate towards the frame edges; each shard edge catches light differently
  const falloff = float(1).sub(dist.mul(0.6)).mul(seed.mul(0.5).add(0.6));
  const facet = u.fill.mul(seed.mul(0.75).add(0.25)).mul(0.036);
  const band = smoothstep(0.1, 0.0, abs(lp.x.mul(0.55).add(lp.y).sub(u.sheen))).mul(u.fill).mul(0.16);
  mat.colorNode = color(IVORY)
    .mul(line.mul(2.4).add(halo).mul(front).mul(falloff))
    .add(color(LAVENDER).mul(facet))
    .add(color(IVORY).mul(band));
  mat.opacityNode = u.fade;
  return mat;
}

/** The Hōgyoku: a near-black violet orb with a slow swirl inside, a hot violet rim and a lavender heart. */
function hogyokuMaterial(fx: FxScope) {
  const u = {
    op: uniform(0) as FU,
    heart: uniform(0.4) as FU,
    deep: uniform(new THREE.Color('#12081F')),
    rim: uniform(new THREE.Color(VIOLET_HOT)),
    core: uniform(new THREE.Color(LAVENDER)),
  };
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const face = abs(dot(normalView, positionViewDirection));
  const swirl = mx_noise_float(positionLocal.mul(30.0).add(vec3(0.0, time.mul(1.4), time.mul(0.6)))).mul(0.5).add(0.5);
  const glow = u.rim.mul(swirl.mul(0.35).add(float(1).sub(face).pow(2.0).mul(1.8)));
  mat.colorNode = glow.add(u.core.mul(face.pow(8.0).mul(u.heart).mul(2.6))).add(u.deep.mul(1.0));
  mat.opacityNode = u.op;
  return { mat, u };
}

/**
 * One butterfly wing, drawn in the unit quadrant with the hinge at the origin (uv == local xy): an egg-shaped
 * lobe pointing up-out, ivory veins radiating from the hinge, a glowing margin with eye spots between the
 * veins. `grow` unfurls it from the hinge, `dis` crumbles it into noise. One graph shared by all four wings.
 */
function wingMaterial(fx: FxScope) {
  const u = {
    op: uniform(0) as FU,
    grow: uniform(0) as FU,
    dis: uniform(0) as FU,
    fill: uniform(new THREE.Color(VIOLET)),
    edge: uniform(new THREE.Color(LAVENDER)),
    vein: uniform(new THREE.Color(IVORY)),
  };
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const p = uv();
  const ca = Math.cos(WING_A);
  const sa = Math.sin(WING_A);
  const qx = p.x.mul(ca).add(p.y.mul(sa));
  const qy = p.y.mul(ca).sub(p.x.mul(sa));
  const ry = clamp(qx, 0.0, 1.0).mul(0.17).add(0.13);
  const d = length(vec2(qx.sub(0.5).div(0.5), qy.div(ry)));
  const r = length(p);
  const ang = atan(p.y, p.x);
  const sv = abs(sin(ang.mul(13.0)));
  const inside = smoothstep(1.0, 0.96, d);
  const margin = smoothstep(0.8, 0.97, d);
  const veins = smoothstep(0.2, 0.0, sv).mul(smoothstep(0.08, 0.3, r)).mul(float(1).sub(margin));
  const band = smoothstep(0.035, 0.0, abs(d.sub(0.64)));
  const eyes = smoothstep(0.6, 1.0, sv).mul(smoothstep(0.06, 0.0, abs(d.sub(0.86))));
  const front = smoothstep(u.grow, u.grow.sub(0.18), r);
  const crumble = smoothstep(u.dis.sub(0.12), u.dis, mx_noise_float(vec3(p.x.mul(7.0), p.y.mul(7.0), 3.1)).mul(0.5).add(0.5));
  const lines = veins.mul(0.55).add(margin.mul(0.9)).add(band.mul(0.4)).add(eyes.mul(0.9));
  mat.colorNode = mix(u.fill, u.edge, clamp(d, 0.0, 1.0)).mul(0.9).add(u.vein.mul(lines));
  mat.opacityNode = inside.mul(front).mul(crumble).mul(lines.add(0.15)).mul(u.op).min(1.0);
  return { mat, u };
}

/* ── Kyōka Suigetsu, the zanpakutō ──────────────────────────────────────── */

interface Sword {
  group: THREE.Group;
  blade: THREE.Mesh;
  /** Glint position along the blade (0 = tsuba, 1 = tip). */
  glint: FU;
  /** Fracture front along the blade (0 → 1.1). */
  crack: FU;
  /** Lavender over-glow of the steel just before it shatters. */
  heat: FU;
}

/**
 * The sword of the portrait, modelled in-engine: a straight, slightly tapered blade with a wavy hamon, a gold
 * habaki, a square gold tsuba, a tsuka wrapped in dark-green cord over pale same-gawa diamonds, a gold kashira.
 * Local frame: origin at the tsuba, blade towards −Y, flat of the blade facing +Z.
 */
function makeSword(fx: FxScope): Sword {
  const group = new THREE.Group();
  group.name = 'kyoka-suigetsu-sword';
  const glint = uniform(-0.2) as FU;
  const crack = uniform(0) as FU;
  const heat = uniform(0) as FU;

  // blade profile (spine at −x, cutting edge at +x), extruded thin with a bevel that sharpens the edges
  const s = new THREE.Shape();
  const top = -0.035;
  s.moveTo(-BLADE_HW, top);
  s.lineTo(BLADE_HW, top);
  s.lineTo(BLADE_HW * 0.86, -BLADE_L + 0.12);
  s.quadraticCurveTo(BLADE_HW * 0.7, -BLADE_L + 0.03, -BLADE_HW * 0.7, -BLADE_L);
  s.lineTo(-BLADE_HW * 0.9, -BLADE_L + 0.07);
  s.lineTo(-BLADE_HW, top);
  const bladeGeo = new THREE.ExtrudeGeometry(s, { depth: 0.006, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.0045, bevelSegments: 1, curveSegments: 6 });
  bladeGeo.translate(0, 0, -0.003);
  bladeGeo.computeVertexNormals();
  const bladeMat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 0.9, roughness: 0.26 }));
  const pl = positionLocal;
  const along = pl.y.negate().div(BLADE_L).clamp(0, 1);
  const hamonX = float(BLADE_HW * 0.38).add(sin(pl.y.mul(61.0)).mul(0.0018)).add(sin(pl.y.mul(23.0)).mul(0.0012));
  const hamon = smoothstep(0.0018, 0.0, abs(pl.x.sub(hamonX)));
  const edgeSide = smoothstep(hamonX, float(BLADE_HW), pl.x);
  const glintBand = smoothstep(0.022, 0.0, abs(along.sub(glint))).mul(smoothstep(-0.1, 0.0, glint)).mul(smoothstep(1.1, 1.0, glint));
  const fresnel = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const w = mx_worley_noise_vec2(vec2(pl.x.mul(70.0), pl.y.mul(13.0)));
  const fissure = smoothstep(0.09, 0.0, w.y.sub(w.x));
  const crackFront = smoothstep(crack, crack.sub(0.12), along);
  bladeMat.colorNode = mix(color('#9CA1B2'), color('#EEF0F6'), edgeSide);
  bladeMat.emissiveNode = mix(color('#4A4860'), color('#B4B2CA'), edgeSide)
    .mul(0.42)
    .add(color(LAVENDER).mul(hamon.mul(0.35).add(fresnel.mul(0.45))))
    .add(color(IVORY).mul(glintBand.mul(edgeSide.mul(0.6).add(0.4)).mul(1.5)))
    .add(color(LAVENDER).mul(heat.mul(1.4)))
    .add(color(IVORY).mul(fissure.mul(crackFront).mul(4.0)));
  const blade = new THREE.Mesh(bladeGeo, bladeMat);
  blade.renderOrder = 4;
  group.add(blade);

  const gold = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.32 }));
  gold.colorNode = color('#C9A04E');
  gold.emissiveNode = color('#4A3410').mul(0.6).add(color(KINTSUGI).mul(fresnel.mul(0.6)));
  const habaki = new THREE.Mesh(new THREE.BoxGeometry(BLADE_HW * 2.3, 0.036, 0.02), gold);
  habaki.position.y = -0.02;
  const ts = new THREE.Shape();
  const tw = 0.056;
  const th = 0.064;
  const tr = 0.018;
  ts.moveTo(-tw + tr, -th);
  ts.lineTo(tw - tr, -th);
  ts.quadraticCurveTo(tw, -th, tw, -th + tr);
  ts.lineTo(tw, th - tr);
  ts.quadraticCurveTo(tw, th, tw - tr, th);
  ts.lineTo(-tw + tr, th);
  ts.quadraticCurveTo(-tw, th, -tw, th - tr);
  ts.lineTo(-tw, -th + tr);
  ts.quadraticCurveTo(-tw, -th, -tw + tr, -th);
  const slot = new THREE.Path();
  slot.moveTo(-0.034, -0.012);
  slot.lineTo(-0.034, 0.012);
  slot.lineTo(-0.024, 0.012);
  slot.lineTo(-0.024, -0.012);
  slot.lineTo(-0.034, -0.012);
  ts.holes.push(slot);
  const tsubaGeo = new THREE.ExtrudeGeometry(ts, { depth: 0.01, bevelEnabled: true, bevelThickness: 0.003, bevelSize: 0.003, bevelSegments: 1, curveSegments: 4 });
  tsubaGeo.rotateX(Math.PI / 2);
  tsubaGeo.translate(0, 0.012, 0);
  const tsuba = new THREE.Mesh(tsubaGeo, gold);
  const kashira = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.026, 0.03, 16), gold);
  kashira.position.y = 0.44;
  group.add(habaki, tsuba, kashira);

  // tsuka: cord (dark green) crossing in diamonds over pale ray skin
  const hiltMat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 0.05, roughness: 0.75 }));
  const hu = uv();
  const a = fract(hu.x.mul(6.0).add(hu.y.mul(9.0)));
  const b = fract(hu.x.mul(6.0).sub(hu.y.mul(9.0)));
  const cordA = smoothstep(0.24, 0.34, abs(a.sub(0.5)));
  const cordB = smoothstep(0.24, 0.34, abs(b.sub(0.5)));
  const diamond = float(1).sub(max(cordA, cordB));
  hiltMat.colorNode = mix(color('#17462A'), color('#D6D0B8'), diamond.mul(0.85));
  hiltMat.emissiveNode = mix(color('#123A20'), color('#8E8870'), diamond).mul(0.6).add(color(LAVENDER).mul(fresnel.mul(0.35)));
  const tsuka = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, 0.4, 20), hiltMat);
  tsuka.position.y = 0.022 + 0.2;
  group.add(tsuka);

  for (const m of [blade, habaki, tsuba, kashira, tsuka]) m.frustumCulled = false;
  group.position.set(...SWORD_AT);
  group.rotation.set(0, -0.35, 0.025);
  group.visible = false;
  fx.add(group);
  return { group, blade, glint, crack, heat };
}

/* ── the shikai: a swarm of mirror petals (instanced) ───────────────────── */

/**
 * The shattered blade as ~300 mirror petals. Analytic motion (deterministic, follows ramps and hit-stop via the
 * timeline): `burst` billows them out of the blade and swirls them around the pedestal axis, `gather` flies each
 * one onto a point of the decoy's face (in the decoy's live frame) where it shrinks into the replica.
 * Allocation-free per-frame update of the instance matrices; one instanced draw.
 */
class PetalSwarm {
  readonly mesh: THREE.InstancedMesh;
  readonly st = { burst: 0, gather: 0 };
  readonly glow: FU = uniform(1) as FU;
  private readonly n: number;
  private readonly start: Float32Array;
  private readonly dir: Float32Array;
  private readonly end: Float32Array;
  private readonly prm: Float32Array; // reach, swirl, delay, tumble, scale
  private readonly axes: THREE.Vector3[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly p = new THREE.Vector3();
  private readonly e = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();

  constructor(fx: FxScope, n: number) {
    this.n = n;
    const geo = new THREE.PlaneGeometry(0.075, 0.105);
    const mat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    );
    const id = float(instanceIndex);
    const h1 = hash(id.mul(3.17).add(0.71));
    const h2 = hash(id.mul(7.73).add(1.39));
    const q = uv().sub(0.5);
    // irregular glass petal: a skewed super-ellipse, pointed at the ends
    const qx = q.x.add(q.y.mul(h1.sub(0.5).mul(0.9)));
    const shape = abs(qx).mul(2.0).pow(1.25).add(abs(q.y).mul(2.0).pow(1.6));
    const inside = smoothstep(1.0, 0.9, shape);
    const rim = smoothstep(0.7, 0.95, shape).mul(inside);
    const facing = abs(dot(normalView, positionViewDirection));
    const mirror = facing.pow(7.0);
    const body = mix(color('#1A1426'), mix(color('#8C78C4'), color('#C9BFE6'), h1), facing.pow(1.6));
    mat.colorNode = body
      .add(color(IVORY).mul(mirror.mul(1.0).add(rim.mul(0.75))).mul(h2.mul(0.6).add(0.55)))
      .mul(this.glow);
    mat.opacityNode = inside.mul(mirror.mul(0.45).add(0.5).add(rim.mul(0.3))).min(1.0);
    this.mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, n)));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 27;
    this.mesh.visible = false;

    this.start = new Float32Array(n * 3);
    this.dir = new Float32Array(n * 3);
    this.end = new Float32Array(n * 3);
    this.prm = new Float32Array(n * 5);
    for (let i = 0; i < n; i++) {
      const y = rr([SWORD_AT[1] - BLADE_L + 0.05, SWORD_AT[1] - 0.04]);
      this.start.set([SWORD_AT[0] + rr([-0.03, 0.03]), y, SWORD_AT[2] + rr([-0.015, 0.015])], i * 3);
      // billow out, biased towards the lens (front-left of the sword) and slightly up
      const d = new THREE.Vector3(rr([-1, 1]) - 0.35, rr([-0.55, 0.85]), rr([-1, 1]) + 0.85).normalize();
      this.dir.set([d.x, d.y, d.z], i * 3);
      this.end.set([rr([-0.47, 0.47]), rr([-0.77, 0.77]), SLAB.D / 2 + 0.012], i * 3);
      this.prm.set([rr([0.3, 1.55]), rr([0.5, 1.6]) * (Math.random() < 0.5 ? -1 : 1), Math.random(), rr([4, 10]), rr([0.55, 1.3])], i * 5);
      this.axes.push(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize());
    }
    this.m.makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, this.m);
  }

  update(decoy: THREE.Object3D): void {
    if (!this.mesh.visible) return;
    const { burst: b, gather: g } = this.st;
    decoy.updateMatrixWorld(true);
    const cx = SWORD_AT[0];
    const cz = SWORD_AT[2];
    for (let i = 0; i < this.n; i++) {
      const j = i * 3;
      const k = i * 5;
      const reach = this.prm[k]!;
      const swirl = this.prm[k + 1]!;
      const delay = this.prm[k + 2]!;
      const tumble = this.prm[k + 3]!;
      const sc = this.prm[k + 4]!;
      // burst + slight fall, then swirl around the pedestal's vertical axis
      let x = this.start[j]! + this.dir[j]! * reach * b - cx;
      const y = this.start[j + 1]! + this.dir[j + 1]! * reach * b - 0.22 * b * b;
      let z = this.start[j + 2]! + this.dir[j + 2]! * reach * b - cz;
      const a = swirl * b;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rx = x * ca - z * sa;
      z = x * sa + z * ca;
      x = rx;
      this.p.set(x + cx, y, z + cz);
      // gather onto the decoy face
      const gi = Math.min(1, Math.max(0, (g - delay * 0.45) / 0.55));
      const ge = gi * gi * (3 - 2 * gi);
      if (gi > 0) {
        this.e.set(this.end[j]!, this.end[j + 1]!, this.end[j + 2]!).applyMatrix4(decoy.matrixWorld);
        this.p.lerp(this.e, ge);
        this.p.y += Math.sin(Math.PI * gi) * 0.28;
      }
      this.q.setFromAxisAngle(this.axes[i]!, tumble * (b + g * 0.8) + delay * 6.28);
      if (gi > 0) this.q.slerp(decoy.quaternion, ge * ge);
      const grow = Math.min(1, b * 9);
      const shrink = gi < 0.82 ? 1 : Math.max(0, 1 - (gi - 0.82) / 0.18);
      const s = sc * grow * shrink;
      this.s.set(s, s, s);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* ── Negación: the shaft of light from the heavens ──────────────────────── */

/**
 * An open cylinder of pale-gold light: edge-lit (the centre stays clear, so the slab inside reads), with streaks
 * that climb upward (the ascent) and a soft top. `amp` drives it.
 */
function makeNegacion(fx: FxScope, at: THREE.Vector3): { mesh: THREE.Mesh; amp: FU } {
  const amp = uniform(0) as FU;
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const v = uv().y;
  const t = fx.vfx.simTime;
  const ang = uv().x.mul(Math.PI * 2);
  const climb = mx_noise_float(vec3(sin(ang).mul(2.2), ang.cos().mul(2.2), v.mul(6.0).sub(t.mul(1.6)))).mul(0.5).add(0.5);
  const streaks = smoothstep(0.35, 0.85, climb);
  const facing = abs(dot(normalView, positionViewDirection));
  const edge = float(1).sub(facing).pow(1.6).mul(smoothstep(0.0, 0.3, facing));
  const vFade = smoothstep(0.0, 0.05, v).mul(smoothstep(1.0, 0.45, v));
  const alpha = edge.mul(0.75).add(0.05).mul(streaks.mul(0.65).add(0.35)).mul(vFade).mul(amp);
  mat.colorNode = color(NEGACION).mul(1.6).add(vec3(1, 1, 1).mul(streaks.mul(edge).mul(0.6)));
  mat.opacityNode = alpha.min(1.0);
  const geo = new THREE.CylinderGeometry(0.92, 1.05, 9, 48, 1, true);
  geo.translate(0, 4.5, 0);
  const mesh = fx.add(new THREE.Mesh(geo, mat));
  mesh.position.copy(at);
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp };
}

/* ── tiny helpers ───────────────────────────────────────────────────────── */

/** Instant post-uniform pop that releases on the global clock (unaffected by hit-stop). */
function postPop(fx: FxScope, key: 'invert' | 'chroma', peak: number, hold: number, release: number, rest = 0): void {
  const u = fx.vfx.rm.post[key] as THREE.UniformNode<'float', number>;
  gsap.killTweensOf(u);
  u.value = peak;
  fx.tween(u, { value: rest, duration: release, delay: hold, ease: 'power2.out' });
}

const kyokaSuigetsu: CinematicDef = {
  id: 'kyoka-suigetsu',
  title: "SPECCHIO E LUNA NELL'ACQUA",
  subtitle: 'Aizen — da quando ti sei illuso che fosse lì?',
  owner: 'sosuke-aizen',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character } = ctx;
    const camera = fx.camera;
    const c = cutscene(ctx, tl);

    /* ═════════ build everything up-front (materials compile during the prelude) ═════════ */

    const sword = makeSword(fx);
    const swordMid = new THREE.Vector3(0, -BLADE_L * 0.45, 0).applyEuler(sword.group.rotation).add(sword.group.position);
    const petals = new PetalSwarm(fx, PETALS);

    /* the decoy: a perfect replica of the slab (shares geometry/materials, never disposed) */
    const decoy = new THREE.Group();
    decoy.name = 'kyoka-decoy';
    const replica = slab.body.clone(true);
    replica.position.set(0, 0, 0);
    replica.rotation.set(0, 0, 0);
    replica.scale.set(1, 1, 1);
    decoy.add(replica);
    const dPos = rest.position.clone().add(new THREE.Vector3(DECOY_DX, 0, 0));
    const dRot = new THREE.Euler(rest.rotation.x, rest.rotation.y + DECOY_RY, rest.rotation.z);
    const DROP = 0.24;
    decoy.position.set(dPos.x, dPos.y + DROP, dPos.z);
    decoy.rotation.copy(dRot);
    decoy.visible = false;
    fx.root.add(decoy);
    fx.onDispose(() => decoy.removeFromParent());

    // crack origin on the decoy face, in world space (decoy final pose)
    const dQuat = new THREE.Quaternion().setFromEuler(dRot);
    const crackWorld = new THREE.Vector3(CRACK_O[0], CRACK_O[1], SLAB.D / 2 + 0.02).applyQuaternion(dQuat).add(dPos);
    const crackLamp = new THREE.Vector3(0, 0, 0.7).applyQuaternion(dQuat).add(crackWorld);

    /* decoy shards (assembled on the decoy face, invisible until the cracks run) */
    const dU = { grow: uniform(0) as FU, fade: uniform(1) as FU, face: uniform(0) as FU, glint: uniform(0) as FU };
    const dLayout = crackLayout(SLAB.W, SLAB.H, CRACK_O[0], CRACK_O[1], 9, [0.09, 0.24, 0.52]);
    const dShards = new ShardSet(dLayout, decoyMaterial(fx, slab, dLayout, dU), 22);
    dShards.group.position.set(0, 0, SLAB.D / 2 + 0.024);
    fx.add(dShards.group, decoy);

    /* the illusion pane, placed for the FOOLED camera (re-aligned to the live camera at the crack) */
    const camPos = new THREE.Vector3(...FOOLED.position);
    const camTgt = new THREE.Vector3(...FOOLED.target);
    const camQ = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(camPos, camTgt, new THREE.Vector3(0, 1, 0)));
    const fwd = new THREE.Vector3().subVectors(camTgt, camPos).normalize();
    const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
    const paneC = camPos.clone().addScaledVector(fwd, PANE_D);
    const halfH = PANE_D * Math.tan(THREE.MathUtils.degToRad(FOOLED.fov / 2)) * 1.3;
    const halfW = halfH * Math.max(1.4, camera.aspect);
    const toCrack = new THREE.Vector3().subVectors(crackWorld, camPos);
    const hit = camPos.clone().addScaledVector(toCrack, PANE_D / toCrack.dot(fwd)).sub(paneC);
    const pU = { grow: uniform(0) as FU, fade: uniform(1) as FU, fill: uniform(0) as FU, sheen: uniform(-2) as FU };
    const pLayout = crackLayout(halfW * 2, halfH * 2, hit.dot(right), hit.dot(up), 11, [0.085, 0.2, 0.42, 0.8, 1.5]);
    const pShards = new ShardSet(pLayout, paneMaterial(fx, pLayout, pU), 30);
    pShards.group.position.copy(paneC);
    pShards.group.quaternion.copy(camQ);
    pShards.group.visible = false;
    fx.add(pShards.group);

    const restAim = ctx.pedestalTop.clone();
    fx.onDispose(() => ctx.sm.key.aimAt(restAim));

    /** Slab-local point (rest pose) → world. */
    const local = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z).applyEuler(rest.rotation).add(rest.position);

    /* the Hōgyoku: core orb + fresnel halo, parked at the (still empty) chest point */
    const hog = hogyokuMaterial(fx);
    const hogHalo = fx.glowMaterial({ color: VIOLET_HOT, intensity: 2.2, opacity: 0, fresnelPower: 2.2 });
    const slabFrame = new THREE.Group();
    slabFrame.position.copy(rest.position);
    slabFrame.rotation.copy(rest.rotation);
    const orb = new THREE.Group();
    orb.position.set(0, HOG_Y, HOG_Z);
    const orbCore = new THREE.Mesh(new THREE.SphereGeometry(HOG_R, 28, 20), hog.mat);
    const orbHalo = new THREE.Mesh(new THREE.SphereGeometry(HOG_R * 1.8, 24, 16), hogHalo.material);
    orbCore.renderOrder = 25;
    orbHalo.renderOrder = 26;
    orb.add(orbCore, orbHalo);
    orb.visible = false;
    slabFrame.add(orb);
    const orbWorld = local(0, HOG_Y, HOG_Z);
    const glassWorld = local(0, HOG_Y, SLAB.D / 2 + 0.01);

    /* butterfly wings behind the slab (4 meshes, one material), folded edge-on at first */
    const wing = wingMaterial(fx);
    const wingGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0.5, 0);
    const wings: { m: THREE.Mesh; side: number }[] = [];
    for (const side of [1, -1]) {
      for (const lower of [false, true]) {
        const m = new THREE.Mesh(wingGeo, wing.mat);
        const s = lower ? 1.12 : 1.36;
        m.position.set(0, lower ? 0.04 : 0.12, -(SLAB.D / 2 + 0.05));
        m.scale.set(side * s, lower ? -s * 0.9 : s, 1);
        m.rotation.y = side * WING_FOLD;
        m.renderOrder = 18;
        m.frustumCulled = false;
        slabFrame.add(m);
        wings.push({ m, side });
      }
    }
    fx.add(slabFrame);
    /** Tween all four wings to `angle` (mirrored per side; lower wings trail by `lag`). */
    const wingsTo = (angle: number, t: number, duration: number, ease: string, lag = 0.04): void => {
      wings.forEach(({ m, side }, i) => tl.to(m.rotation, { y: side * angle, duration, ease }, t + (i % 2) * lag));
    };

    const shaft = makeNegacion(fx, ctx.pedestalTop);

    // one per-frame hook for the custom pieces (allocation-free)
    fx.onUpdate((dt) => {
      dShards.update(dt);
      pShards.update(dt);
      petals.update(decoy);
    });

    // the slabs already on the table, with the exact pose they must return to
    const table = ctx.tableSlabs.map((sl) => ({
      g: sl.group,
      p0: sl.group.position.clone(),
      r0: sl.group.rotation.clone(),
      dist: sl.group.position.distanceTo(ctx.pedestalTop),
    }));
    fx.onDispose(() => {
      for (const b of table) {
        b.g.position.copy(b.p0);
        b.g.rotation.copy(b.r0);
      }
    });

    /** One heartbeat of the Hōgyoku: scale throb, halo spike, ring, gem glint, deep thump — and a wave of reiatsu. */
    const beat = (t: number, k: number): void => {
      tl.to(orb.scale, { x: 1 + 0.32 * k, y: 1 + 0.32 * k, z: 1 + 0.32 * k, duration: 0.05, ease: 'power2.out' }, t);
      tl.to(orb.scale, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'sine.out' }, t + 0.05);
      tl.call(() => {
        fx.sfx('card_place', { volume: 0.4 * k, rate: 0.5 + (1 - k) * 0.12 });
        fx.sfx('clash_standoff', { volume: 0.16 * k, rate: 0.62 });
        fx.fromTo(hogHalo.intensity, { value: 2.2 + 3.4 * k }, { value: 2.2, duration: 0.24, ease: 'power2.out' });
        fx.fromTo(hog.u.heart, { value: 0.4 + 0.9 * k }, { value: 0.55, duration: 0.24, ease: 'power2.out' });
        fx.shockwave(orbWorld, { color: VIOLET_HOT, radius: 0.5 * k + 0.16, duration: 0.32, thickness: 0.06, intensity: 1.8 * k, facing: 'camera' });
        fx.light(orbWorld, { color: VIOLET_HOT, intensity: 7 * k, duration: 0.3 });
        fx.burst({ count: 1, at: orbWorld, life: 0.22, size: 0.2 * k + 0.08, endScale: 0.2, color: LAVENDER, shape: 'star', spin: 1.5, intensity: 2.8 });
        // reiatsu: a crushing violet wave sweeps the table, every slab on it shudders under the pressure
        const p = ctx.pedestalTop;
        fx.shockwave([p.x, 0.06, p.z], { color: VIOLET, radius: 8.5 * k, duration: 0.55, thickness: 0.03, intensity: 1.5 * k, facing: 'y', ease: 'power2.out' });
        fx.shock(orbWorld, { strength: 0.02 * k, duration: 0.45, radius: 0.9 });
        fx.shake(0.12 * k);
      }, [], t);
      // the slabs shudder under the pressure (absolute targets: back-to-back beats never drift)
      for (const b of table) {
        const d = t + b.dist * 0.03;
        tl.to(b.g.position, { y: b.p0.y + 0.05 * k, duration: 0.06, ease: 'power2.out' }, d);
        tl.to(b.g.rotation, { x: b.r0.x + (Math.random() - 0.5) * 0.12 * k, z: b.r0.z + (Math.random() - 0.5) * 0.12 * k, duration: 0.06, ease: 'power2.out' }, d);
        tl.to(b.g.position, { y: b.p0.y, duration: 0.16, ease: 'power3.in' }, d + 0.06);
        tl.to(b.g.rotation, { x: b.r0.x, z: b.r0.z, duration: 0.2, ease: 'power2.inOut' }, d + 0.06);
      }
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.72, key: 0.5, duration: 0.3 });
    tl.call(() => {
      fx.key({ color: '#DCD2F2', angle: 0.13, duration: 0.3 });
      fx.pedestalGlow(VIOLET, 0.6, 0.3);
      fx.edgeGlow(VIOLET, 0.1, 0.3);
      fx.post('saturation', 0.85, 0.4);
      fx.haze(VIOLET, 0.35, 1.2);
      fx.sfx('mythic_sword_draw', { volume: 0.42, rate: 0.82 });
      // a faint lavender dust hanging in the key cone
      fx.stream({
        rate: 30,
        duration: 0.95,
        count: 0,
        at: [0, 1.5, -0.4],
        spread: [0.9, 1.1, 0.6],
        velocity: { dir: [0.2, 1, 0], cone: 0.8, speed: [0.02, 0.08] },
        life: [0.8, 1.2],
        size: [0.006, 0.014],
        color: [LAVENDER, IVORY],
        shape: 'dot',
        intensity: 1.4,
      });
    }, [], 0);

    // S1 — KUDAKERO: down the blade of Kyōka Suigetsu
    c.shot(0, SWORD_A, { to: SWORD_B, hold: T_S2, ease: 'power1.inOut', roll: -0.04, rollTo: 0.02 });
    tl.set(sword.group, { visible: true }, 0);
    c.caption(0.1, { speaker: 'Sōsuke Aizen', line: 'Infrangiti, Kyōka Suigetsu.', original: '砕けろ「鏡花水月」', bar: 'top', cps: 36, hold: 0.3 });
    tl.fromTo(sword.glint, { value: -0.1 }, { value: 1.08, duration: 0.5, ease: 'power1.in', immediateRender: false }, T_GLINT);
    tl.call(() => fx.sfx('stat_tick', { volume: 0.18, rate: 1.6 }), [], T_GLINT + 0.04);
    // a cold light slides along the steel and the glint dies on the edge
    tl.call(() => {
      fx.light([swordMid.x - 0.45, swordMid.y + 0.5, swordMid.z + 0.55], { color: '#E4DCFF', intensity: 3.2, distance: 3, duration: 0.75, attack: 0.2 });
      fx.burst({ count: 1, at: [swordMid.x + 0.02, swordMid.y + 0.25, swordMid.z + 0.02], life: 0.22, size: 0.07, endScale: 0.3, color: IVORY, shape: 'star', intensity: 2.4, spin: 1 });
    }, [], T_TING);
    tl.call(() => fx.sfx('stat_tick', { volume: 0.26, rate: 0.52 }), [], T_TING + 0.02);
    // hairline fractures race down the steel, the blade heats lavender
    tl.fromTo(sword.crack, { value: 0 }, { value: 1.15, duration: 0.12, ease: 'power2.in', immediateRender: false }, T_SPLIT);
    tl.fromTo(sword.heat, { value: 0 }, { value: 0.9, duration: 0.14, ease: 'power2.in', immediateRender: false }, T_SPLIT);
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.5, rate: 1.4, duration: 0.2 });
      fx.light(swordMid, { color: LAVENDER, intensity: 3, duration: 0.25, attack: 0.1 });
    }, [], T_SPLIT);
    tl.to(sword.group.position, { x: SWORD_AT[0] + 0.006, duration: 0.025, ease: 'none', yoyo: true, repeat: 3 }, T_SPLIT + 0.04);
    // …the blade shatters into mirror petals
    tl.set(sword.blade, { visible: false }, T_RELEASE);
    tl.set(petals.mesh, { visible: true }, T_RELEASE);
    tl.fromTo(petals.st, { burst: 0 }, { burst: 1, duration: 0.95, ease: 'power2.out', immediateRender: false }, T_RELEASE);
    tl.fromTo(petals.glow, { value: 1.35 }, { value: 1, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_RELEASE);
    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.55, rate: 0.9 });
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.62 });
      fx.sfx('clash_crack', { volume: 0.35, rate: 1.7, duration: 0.14 });
      fx.light(swordMid, { color: IVORY, intensity: 6, duration: 0.4 });
      fx.shock(swordMid, { strength: 0.02, duration: 0.4, radius: 0.5 });
      fx.burst({
        count: 40,
        at: swordMid,
        spread: [0.03, 0.6, 0.03],
        velocity: { dir: [-0.3, 0.2, 1], cone: 1.4, speed: [0.6, 2.2] },
        life: [0.25, 0.5],
        size: [0.01, 0.022],
        color: [IVORY, LAVENDER, '#FFFFFF'],
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        intensity: 3,
      });
    }, [], T_RELEASE);

    /* S2 — LA MENZOGNA: the petals build the lie, off-centre */
    c.shot(T_S2, LIE_A, { to: FOOLED, hold: 0.95, ease: 'power2.inOut' });
    c.lightsUp(T_S2, { ambience: 0.16, exposure: 0.88, key: 0.45, duration: 0.25 });
    tl.call(() => {
      fx.remove(sword.group);
      fx.key({ color: LAVENDER, intensity: 0.45, angle: 0.17, duration: 0.5, aim: [dPos.x, ctx.pedestalTop.y, dPos.z] });
      fx.pedestalGlow(LAVENDER, 1.0, 0.5);
      fx.post('saturation', 0.78, 0.5);
      fx.sfx('card_whoosh', { volume: 0.3, rate: 0.8 });
    }, [], T_S2);
    tl.fromTo(petals.st, { gather: 0 }, { gather: 1, duration: T_GATHER1 - T_GATHER0, ease: 'none', immediateRender: false }, T_GATHER0);
    tl.set(petals.mesh, { visible: false }, T_GATHER1 + 0.02);

    // the replica condenses out of the petals (a lavender sheen is its only tell), then settles
    tl.set(decoy, { visible: true }, T_DECOY);
    tl.fromTo(decoy.position, { y: dPos.y + DROP }, { y: dPos.y, duration: T_LAND - T_DECOY, ease: 'power2.in', immediateRender: false }, T_DECOY);
    tl.fromTo(decoy.scale, { x: 0.94, y: 0.94, z: 0.94 }, { x: 1, y: 1, z: 1, duration: T_LAND - T_DECOY, ease: 'power2.out', immediateRender: false }, T_DECOY);
    tl.call(() => {
      const sheen = fx.ghost(slab, { color: LAVENDER, opacity: 0.95, intensity: 1.8, portrait: 0.55 });
      decoy.add(sheen.object);
      sheen.object.position.set(0, 0, SLAB.D / 2 + 0.012);
      sheen.object.quaternion.identity();
      sheen.object.scale.setScalar(1);
      fx.tween(sheen.opacity, { value: 0.14, duration: 0.5, ease: 'power2.out' });
    }, [], T_DECOY);
    // ordinary landing (fooling the ear too)
    tl.to(replica.scale, { x: 1.04, y: 0.95, duration: 0.06, ease: 'power2.out' }, T_LAND);
    tl.to(replica.scale, { x: 1, y: 1, duration: 0.3, ease: 'elastic.out(1.1, 0.45)' }, '>');
    tl.to(decoy.position, { y: dPos.y + 0.028, duration: 0.24, ease: 'sine.inOut', yoyo: true, repeat: 1 }, T_LAND + 0.1);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.42 });
      fx.light([dPos.x + 0.3, dPos.y + 0.3, dPos.z + 1.7], { color: LAVENDER, intensity: 3.2, duration: 0.6, attack: 0.22 });
      // the moon in the water
      fx.shockwave([dPos.x, ctx.pedestalTop.y + 0.012, dPos.z], { color: LAVENDER, radius: 1.5, duration: 1.1, thickness: 0.05, intensity: 1.6, facing: 'y', ease: 'sine.out' });
      fx.shockwave([dPos.x, ctx.pedestalTop.y + 0.012, dPos.z], { color: IVORY, radius: 0.9, duration: 0.9, thickness: 0.04, intensity: 1.0, facing: 'y', ease: 'sine.out', delay: 0.16 });
      fx.stream({
        rate: 26,
        duration: 0.45,
        count: 0,
        at: dPos,
        spread: [0.75, 1.0, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.05, 0.2] },
        life: [0.7, 1.1],
        size: [0.012, 0.026],
        color: [LAVENDER, IVORY],
        shape: 'dot',
        intensity: 2,
      });
    }, [], T_LAND);

    // rewatch detail: the empty centre glints, the Hōgyoku throbs once in a chest that is not there
    tl.call(() => {
      const hint = fx.ghost(slab, { color: IVORY, opacity: 0, intensity: 1.1, portrait: 0, duration: 0.42 });
      fx.tween(hint.opacity, { value: 0.09, duration: 0.09, ease: 'power2.out', yoyo: true, repeat: 1, repeatDelay: 0.05 });
      orb.visible = true;
      orb.scale.setScalar(0.8);
      fx.tween(hog.u.op, { value: 0.32, duration: 0.09, ease: 'power2.out', yoyo: true, repeat: 1, repeatDelay: 0.05 });
      fx.tween(hogHalo.opacity, { value: 0.3, duration: 0.09, ease: 'power2.out', yoyo: true, repeat: 1, repeatDelay: 0.05 });
    }, [], T_HINT);

    // «tink»
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.45, rate: 1.35, duration: 0.16 });
      fx.tween(dU.grow, { value: 0.3, duration: 0.07, ease: 'power3.out' });
      fx.burst({ count: 1, at: crackWorld, life: 0.32, size: 0.3, endScale: 0.15, color: IVORY, shape: 'star', spin: 2, intensity: 3.5 });
      fx.burst({
        count: 10,
        at: crackWorld,
        spread: 0.02,
        velocity: { dir: [0.2, 0.3, 1], cone: 1.1, speed: [0.6, 1.8] },
        life: [0.15, 0.3],
        size: [0.012, 0.025],
        color: [IVORY, '#FFFFFF'],
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_HAIRLINE);
    tl.to(replica.position, { x: 0.012, duration: 0.03, ease: 'none', yoyo: true, repeat: 3 }, T_HAIRLINE);

    // the scene itself cracks like glass
    tl.call(() => {
      camera.getWorldPosition(pShards.group.position);
      camera.getWorldQuaternion(pShards.group.quaternion);
      camera.getWorldDirection(fwd);
      pShards.group.position.addScaledVector(fwd, PANE_D);
      pShards.group.visible = true;
      fx.sfx('clash_crack', { volume: 0.95, offset: 0.38 });
      fx.tween(dU.grow, { value: 1.06, duration: 0.1, ease: 'power2.out' });
      fx.tween(pU.grow, { value: 1.04, duration: 0.17, ease: 'power2.out' });
      fx.tween(pU.fill, { value: 1, duration: 0.05 });
      fx.fromTo(pU.sheen, { value: -1.6 }, { value: 1.8, duration: 0.42, ease: 'sine.inOut', delay: 0.04 });
      postPop(fx, 'invert', 1, 0.035, 0.05);
      fx.post('chroma', 0.011, 0.05);
      fx.post('saturation', 0.4, 0.08);
      fx.light(crackLamp, { color: IVORY, intensity: 3, duration: 0.14 });
      fx.shake(0.22);
      fx.fov(-2.5);
      fx.hitStop(0.1, 0.05);
      fx.burst({
        count: 14,
        at: crackWorld,
        spread: 0.03,
        velocity: { dir: [0, 0, 1], cone: 1.3, speed: [1, 3] },
        life: [0.2, 0.4],
        size: [0.012, 0.026],
        color: [IVORY, SILVER],
        drag: 2,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.6,
        intensity: 2.4,
      });
    }, [], T_CRACK);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // SHATTER — the truth was in the centre all along
    reveal(ctx, tl, T_SHATTER);
    c.ramp(T_SHATTER, 0.3, { in: 0.04, hold: 0.5, out: 0.35 });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_glass', { volume: 1 });
      fx.root.attach(dShards.group);
      decoy.visible = false;
      dU.face.value = 1;
      fx.tween(dU.glint, { value: 1, duration: 0.12 });
      dShards.launch({ out: [0.35, 1.25], toward: [0.25, 1.1], lift: [0.1, 0.7], spin: [2, 7], gravity: 3.2, drag: 0.5, stagger: 0.06 });
      pShards.launch({ out: [0.9, 2.4], toward: [0.05, 0.5], lift: [-0.2, 0.3], spin: [0.8, 3], gravity: 8, drag: 0.2, stagger: 0.07 });
      fx.flash(IVORY, 0.12, 0.12);
      fx.post('saturation', 1.02, 0.25);
      fx.post('exposure', 0.93, 0.3);
      fx.post('chroma', 0, 0.45);
      fx.shake(0.3);
      fx.fov(4);
      // the light follows the truth
      fx.key({ color: TRUTH_WHITE, intensity: 0.5, angle: 0.24, duration: 0.45, aim: restAim });
      fx.ambience(0.24, 0.6);
      fx.pedestalGlow(VIOLET_HOT, 2.2, 0.5);
      fx.light(crackLamp, { color: '#FFFFFF', intensity: 5, duration: 0.35 });
      fx.shockwave(crackWorld, { color: LAVENDER, radius: 1.9, duration: 0.55, thickness: 0.035, intensity: 1.8, facing: 'camera' });
      fx.burst({
        count: 70,
        at: dPos,
        spread: [0.45, 0.72, 0.05],
        velocity: { dir: [0, 0.6, 1], cone: 1.4, speed: [0.4, 2.2] },
        life: [0.8, 1.4],
        size: [0.018, 0.045],
        color: ['#ECEAF2', '#BDB8CC', '#8E89A2'],
        gravity: 3.5,
        drag: 0.8,
        shape: 'shard',
        spin: [-9, 9],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 36,
        at: crackWorld,
        spread: 0.06,
        velocity: { dir: [0, 0.3, 1], cone: Math.PI * 0.6, speed: [1.5, 4.5] },
        life: [0.25, 0.55],
        size: [0.018, 0.04],
        color: [IVORY, LAVENDER, '#FFFFFF'],
        drag: 2.2,
        gravity: 2,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.2,
      });
      fx.burst({
        count: 16,
        at: dPos,
        spread: [0.6, 0.8, 0.2],
        life: [0.4, 0.8],
        size: [0.05, 0.11],
        endScale: 0.2,
        color: [IVORY, '#FFFFFF'],
        shape: 'star',
        spin: [-2, 2],
        intensity: 3.5,
        delay: [0, 0.25],
      });
      // the real slab comes into focus under the swinging light
      fx.fromTo(slab.dim, { value: 0.4 }, { value: 0, duration: 0.55, ease: 'power2.out' });
    }, [], T_SHATTER);
    fx.onDispose(() => {
      slab.dim.value = 0;
    });
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.42, rate: 0.92 }), [], T_SHATTER + 0.07);

    // S3 — LA VERITÀ: low from P1's side, through the slow-motion shards
    c.shot(T_S3, TRUTH_A, { to: TRUTH_B, hold: T_S4 - T_S3, ease: 'sine.inOut', roll: -0.05, rollTo: -0.01 });
    tl.call(() => {
      pShards.group.visible = false;
      pU.fade.value = 0;
    }, [], T_S3);

    // Aizen himself, a spectral projection rippling like the moon on water
    const app = c.apparition(T_S3 + 0.04, {
      look: 'spectral',
      colorA: VIOLET_HOT,
      colorB: IVORY,
      at: [2.3, 2.0, -3.4],
      height: 3.9,
      from: 'center',
      feather: 0.5,
      in: 0.4,
      hold: 0.52,
      out: 0.14,
      rise: 0.2,
      scaleFrom: 0.94,
      intensity: 1.15,
    });
    {
      // kit gap: the apparition shades the image by luminance only, so a cut-out portrait would show its
      // transparent background; mask it with the portrait's own alpha (built now, compiled with the cutscene)
      const am = app.mesh.material as THREE.MeshBasicNodeMaterial;
      if (am.opacityNode) {
        am.opacityNode = mul(am.opacityNode as unknown as ReturnType<typeof float>, texture(c.portrait.texture, uv()).a);
        am.needsUpdate = true;
      }
    }
    tl.fromTo(app.warp, { value: 0.7 }, { value: 0.12, duration: 0.9, ease: 'power2.out', immediateRender: false }, T_S3 + 0.04);

    c.caption(T_S3 + 0.08, {
      speaker: 'Sōsuke Aizen',
      line: 'Da quando ti sei illuso che non usassi Kyōka Suigetsu?',
      original: 'いつから鏡花水月を遣っていないと錯覚していた？',
      cps: 48,
      hold: 0.72,
    });

    // violet rim halo behind the real slab
    tl.call(() => {
      const rim = fx.ghost(slab, { color: VIOLET_HOT, opacity: 0, intensity: 2.6, portrait: 0 });
      const n = new THREE.Vector3(0, 0, 1).applyQuaternion(rim.object.quaternion);
      rim.object.position.addScaledVector(n, -(SLAB.D + 0.1));
      rim.object.scale.set(1.13, 1.085, 1);
      const r = fx.timeline();
      r.to(rim.opacity, { value: 0.9, duration: 0.4, ease: 'power2.out' });
      r.to(rim.opacity, { value: 0.55, duration: 0.5, ease: 'sine.inOut' });
      r.to(rim.opacity, { value: 0, duration: 0.3, ease: 'power2.in' });
      fx.light([rest.position.x - 0.5, rest.position.y + 0.55, rest.position.z - 1.3], { color: VIOLET, intensity: 16, duration: 1.2, attack: 0.3 });
      fx.shockwave([rest.position.x, ctx.pedestalTop.y + 0.012, rest.position.z], { color: IVORY, radius: 1.5, duration: 0.95, thickness: 0.045, intensity: 1.8, facing: 'y', ease: 'sine.out' });
      fx.shockwave([rest.position.x, ctx.pedestalTop.y + 0.012, rest.position.z], { color: VIOLET_HOT, radius: 1.15, duration: 0.85, thickness: 0.05, intensity: 1.6, facing: 'y', delay: 0.18, ease: 'sine.out' });
      // glass motes drifting through the light, above the portrait window
      fx.stream({
        rate: 34,
        duration: 0.7,
        count: 0,
        at: [rest.position.x - 0.3, rest.position.y + 1.0, rest.position.z + 0.2],
        spread: [1.6, 0.25, 0.7],
        velocity: { dir: [0.15, -1, 0], cone: 0.4, speed: [0.2, 0.45] },
        life: [0.55, 0.8],
        size: [0.012, 0.03],
        endScale: 0.6,
        color: ['#F2F0F6', '#CFCADB', '#A8A2BA'],
        drag: 0.3,
        shape: 'shard',
        spin: [-5, 5],
        blend: 'alpha',
        intensity: 0.9,
      });
      fx.sfx('vfx_glitch', { volume: 0.18, rate: 0.6 });
    }, [], T_S3 + 0.02);
    tl.call(() => slab.sweep(0.75, 1.3), [], T_S3 + 0.3);
    tl.to(dU.fade, { value: 0, duration: 0.4, ease: 'power2.in' }, T_S4 - 0.42);
    tl.call(() => {
      fx.remove(pShards.group);
      fx.remove(dShards.group);
    }, [], T_S4);

    // the cut-in: the glare sweeps across his glasses and hides his eyes; the smirk stays
    const band = c.cutIn(T_CUT, {
      focus: FACE_FOCUS,
      zoom: 0.15,
      from: 'left',
      y: 0.665,
      height: 0.22,
      slant: 5,
      window: 0.3,
      windowX: 0.33,
      label: '鏡花水月',
      labelFont: 'cjk',
      sublabel: 'kyōka suigetsu · ipnosi completa',
      colorA: '#24103E',
      colorB: '#CDBAF2',
      in: 0.12,
      hold: 0.44,
      out: 0.12,
      seed: 13,
    });
    {
      const panes: HTMLDivElement[] = [];
      const bars: HTMLDivElement[] = [];
      for (const [x0, y0, x1, y1] of [LENS_L, LENS_R]) {
        const a = band.toWindow(x0, y0);
        const b = band.toWindow(x1, y1);
        const lens = el(
          'div',
          {
            position: 'absolute',
            left: `${a.x}px`,
            top: `${a.y}px`,
            width: `${b.x - a.x}px`,
            height: `${b.y - a.y}px`,
            overflow: 'hidden',
            borderRadius: '18%',
          },
          band.art,
        );
        panes.push(el('div', { position: 'absolute', inset: '0', background: 'linear-gradient(160deg, #FFFFFF 0%, #EDE6FF 55%, #C9BCF0 100%)', opacity: '0' }, lens));
        bars.push(
          el(
            'div',
            {
              position: 'absolute',
              top: '-20%',
              bottom: '-20%',
              left: '-60%',
              width: '45%',
              background: 'linear-gradient(90deg, rgba(255,255,255,0), #FFFFFF 50%, rgba(255,255,255,0))',
              transform: 'skewX(-24deg)',
              opacity: '0.95',
            },
            lens,
          ),
        );
      }
      const tOn = T_CUT + 0.2;
      tl.fromTo(bars, { left: '-60%' }, { left: '130%', duration: 0.16, ease: 'power2.inOut', stagger: 0.03, immediateRender: false }, tOn);
      tl.fromTo(panes, { opacity: 0 }, { opacity: 0.92, duration: 0.07, ease: 'power2.out', immediateRender: false }, tOn + 0.05);
    }
    tl.call(() => {
      fx.sfx('rarity_rare', { volume: 0.32, rate: 1.45 });
      fx.sfx('card_whoosh', { volume: 0.3, rate: 1.25 });
    }, [], T_CUT);

    // S4 — HŌGYOKU: wide over P2's row; the wings of his final evolution, two heartbeats of reiatsu
    c.shot(T_S4, ROW_A, { to: dollyIn(ROW_A, 0.1), hold: T_S5 - T_S4, ease: 'sine.inOut', roll: 0.04, rollTo: 0 });
    c.blackout(T_S4, { ambience: 0.1, exposure: 0.82, key: 0.55, duration: 0.2 });
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.45, rate: 1.04 });
      fx.tween(wing.u.op, { value: 0.95, duration: 0.25, ease: 'power2.out' });
      fx.tween(wing.u.grow, { value: 1.25, duration: 0.55, ease: 'power2.out' });
      fx.edgeGlow(VIOLET, 0.28, 0.3);
      fx.haze(VIOLET_HOT, 0.6, 0.9);
    }, [], T_WINGS);
    wingsTo(WING_OPEN, T_WINGS, 0.5, 'power3.out', 0.06);
    tl.call(() => {
      orb.visible = true;
      fx.tween(hog.u.op, { value: 1, duration: 0.12, ease: 'power2.out' });
      fx.tween(hogHalo.opacity, { value: 0.85, duration: 0.14, ease: 'power2.out' });
      fx.light(orbWorld, { color: VIOLET, intensity: 4, duration: 0.6, attack: 0.1 });
    }, [], T_HOG);
    tl.fromTo(orb.scale, { x: 0.55, y: 0.55, z: 0.55 }, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(2)', immediateRender: false }, T_HOG);
    beat(T_LUB, 1);
    beat(T_DUB, 0.7);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S5 — low hero angle; the light of the heavens (Negación) falls on him
    c.shot(T_S5, HERO_A, { to: HERO_B, hold: T_HERO - T_S5 + 0.14, ease: 'power2.out', roll: -0.05, rollTo: 0 });
    c.move(T_HERO + 0.16, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.lightsUp(T_S5, { ambience: 0.3, exposure: 0.96, key: 1.0, duration: 0.25 });
    tl.set(shaft.mesh, { visible: true }, T_S5);
    tl.fromTo(shaft.amp, { value: 0 }, { value: 0.68, duration: 0.18, ease: 'power2.out', immediateRender: false }, T_S5);
    tl.to(shaft.amp, { value: 0.35, duration: 0.6, ease: 'sine.inOut' }, T_HERO);
    tl.to(shaft.amp, { value: 0, duration: 0.45, ease: 'power2.in' }, T_SETTLE - 0.55);
    tl.fromTo(shaft.mesh.scale, { x: 0.7, z: 0.7 }, { x: 1, z: 1, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_S5);
    tl.set(shaft.mesh, { visible: false }, T_SETTLE);
    tl.call(() => {
      fx.key({ color: '#FFE6BE', angle: 0.22, duration: 0.2, aim: restAim });
      fx.sfx('vfx_aura', { volume: 0.32, rate: 0.78 });
      fx.edgeGlow(NEGACION, 0.22, 0.3);
      fx.light([rest.position.x, rest.position.y + 3.4, rest.position.z + 0.15], { color: NEGACION, intensity: 9, distance: 8, duration: 1.2, attack: 0.15 });
      // the ascent: gold motes climbing the shaft
      fx.stream({
        rate: 70,
        duration: 1.1,
        count: 0,
        at: [rest.position.x, 0.6, rest.position.z],
        spread: [1.6, 0.2, 1.6],
        velocity: { dir: [0, 1, 0], cone: 0.12, speed: [0.9, 1.8] },
        life: [0.7, 1.0],
        size: [0.01, 0.024],
        endScale: 0.4,
        color: [NEGACION, '#FFFFFF', KINTSUGI],
        shape: 'dot',
        intensity: 2.4,
      });
    }, [], T_S5);
    c.caption(T_S5 + 0.18, {
      speaker: 'Sōsuke Aizen',
      line: "D'ora in poi, sarò io a stare nei cieli.",
      original: 'これからは 私が天に立つ',
      cps: 50,
      hold: 0.55,
    });
    // the slab is lifted a breath by the light, then held
    tl.to(slab.body.position, { y: 0.07, duration: 0.3, ease: 'power2.out' }, T_S5);
    tl.to(slab.body.position, { y: 0, duration: 0.3, ease: 'power2.inOut' }, T_HERO - 0.08);

    // the Hōgyoku sinks into the glass
    tl.to(orb.position, { z: SLAB.D / 2 - 0.02, duration: 0.16, ease: 'power3.in' }, T_ABSORB);
    tl.to(orb.scale, { x: 0.08, y: 0.08, z: 0.08, duration: 0.16, ease: 'power3.in' }, T_ABSORB);
    tl.call(() => {
      orb.visible = false;
      hog.u.op.value = 0;
      hogHalo.opacity.value = 0;
      slab.pulse(2.6, 0.6);
      fx.sfx('synergy_link', { volume: 0.4, rate: 0.78 });
      fx.light(glassWorld, { color: VIOLET_HOT, intensity: 6, duration: 0.4 });
      fx.shockwave(glassWorld, { color: LAVENDER, radius: 0.55, duration: 0.3, thickness: 0.04, intensity: 1.4, facing: 'camera' });
    }, [], T_ABSORB + 0.16);

    // one slow beat of the wings that sheds them: they crumble into lavender dust mid-stroke
    wingsTo(0.95, T_CRUMBLE - 0.08, 0.16, 'sine.in');
    wingsTo(WING_OPEN + 0.08, T_CRUMBLE + 0.08, 0.22, 'sine.out');
    tl.call(() => {
      fx.tween(wing.u.dis, { value: 1.15, duration: 0.3, ease: 'power1.in' });
      fx.tween(wing.u.op, { value: 0, duration: 0.26, delay: 0.06, ease: 'power2.in' });
      for (const side of [1, -1]) {
        fx.burst({
          count: 22,
          at: local(side * 0.82, 0.62, -0.25),
          spread: [0.32, 0.36, 0.12],
          velocity: { dir: [side * 0.4, 1, -0.3], cone: 0.7, speed: [0.15, 0.5] },
          life: [0.35, 0.6],
          size: [0.012, 0.028],
          endScale: 0.3,
          color: [LAVENDER, IVORY, VIOLET_HOT],
          drag: 1.2,
          shape: 'dot',
          intensity: 1.8,
        });
      }
    }, [], T_CRUMBLE);
    tl.call(() => fx.remove(slabFrame), [], T_CRUMBLE + 0.45);

    c.heroFrame(T_HERO, { flare: false });
    c.flare(T_HERO, [rest.position.x, ctx.pedestalTop.y + 0.3, rest.position.z + 0.35], { color: '#FFE2B0', width: 7.5, height: 0.5, in: 0.05, out: 0.9, peak: 0.9 });

    // *ting* — the glint on his glasses
    const gp = new THREE.Vector3();
    tl.call(() => {
      slabPoint(ctx, SLAB_GLASSES[0], SLAB_GLASSES[1], 0.1, gp);
      fx.burst({ count: 1, at: gp, life: 0.34, size: 0.16, endScale: 0.15, color: '#FFFFFF', shape: 'star', intensity: 4.5, spin: 1.6 });
      fx.burst({ count: 1, at: gp, life: 0.24, size: 0.05, endScale: 2.2, color: LAVENDER, shape: 'ring', intensity: 1.6 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 1.6 });
    }, [], T_GLASSES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default kyokaSuigetsu;
