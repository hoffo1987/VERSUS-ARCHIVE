import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  max,
  min,
  clamp,
  dot,
  fract,
  hash,
  instanceIndex,
  length,
  smoothstep,
  step,
  sin,
  atan,
  select,
  mix,
  mx_noise_float,
  attribute,
  luminance,
  texture,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { PEDESTAL } from '../../engine/layout';
import { reveal, enterFrom, settle, rattle, squash, mixHex } from '../choreo';
import { cutscene, SHOT, el, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  SANZIONE OMEGA — Darkseid (Justice League / Fourth World)           ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Grammar: slow, heavy, inevitable. No manga focus lines, no speed — a tyrant does not hurry. Few cuts, long
 *  low lenses, everything lit by fire from below; the only fast thing in the film is the Omega Beam.
 *
 *  I · PRESAGIO — APOKOLIPS
 *  S1 0.00–0.60  ECU on the back edge of the table, lens on the stone: a FIRE PIT OF APOKOLIPS gutters alight
 *                — coal glow, a ragged flame, embers spat at the lens. The vault is black. The caption types
 *                the ANTI-LIFE EQUATION (Final Crisis): «Amore = menzogna. Vita = morte. Sé = lato oscuro.»
 *                SFX: low mythic_rumble, vfx_flame.
 *  S2 0.60–1.24  Wide and low from the players' side: the other pits catch one by one, outward along the back
 *                edge and round the front corners. Up in the dark, dozens of pairs of RED EYES blink open —
 *                PARADEMONS (an instanced swarm of bat-winged silhouettes, the same ones crawling over the
 *                portrait) wheeling over the vault, unseen but for their eyes. SFX: vfx_shadow, mythic_wings.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.24–2.08  Worm's-eye, dutch: «BOOM» — a BOOM TUBE rips open behind the pedestal: a spiralling tunnel of
 *                white-gold light ringed with KIRBY KRACKLE (the black dot-clusters Jack Kirby drew around every
 *                cosmic energy of the Fourth World). The swarm, back-lit for the first time, scatters; the table
 *                jumps; out of the tunnel DARKSEID HIMSELF steps through, colossal: the COLOSSUS, a bust cut out of
 *                the portrait (head, hands raised over the vault, the Anti-Life glyphs on his chest), its sky
 *                keyed away in-shader so the tunnel light rims him, graded to slate stone lit from below by the
 *                pits, the red of his eyes pulled out as emission; it burns in out of its own face and grows
 *                towards us. (The kit's apparition masks an oval round the image centre: on this art the sky and
 *                the body share one luminance, so the bust is keyed by hue instead.) SFX: mythic_portal + boom.
 *  S4 2.08–2.74  Slow push-in on the giant's face as the tube seals behind him. THE EYES charge: red light
 *                spills from the slots, motes are sucked into them. Fighting-game CUT-IN on the portrait's own
 *                face, red glows composited on the exact eyes of the art — «RAGGI OMEGA». SFX: mythic_charge.
 *  S5 2.74–3.30  OMEGA BEAMS (character SFX mythic_laser): two red beams leave the eyes and — as in the comics —
 *                NEVER go straight: hard cut to the table-wide high shot as they arc over the back edge, wrap the
 *                outer slots and slalom between the placed slabs (each slab jumps and sheds sparks as a beam skims
 *                it), hook round the pedestal and climb it in a mirrored twist like the two arms of an Ω;
 *                SPEED RAMP (0.3) on the climb…
 *  S6 3.30–4.12  …STRIKE: hit-stop, «Ω» slammed on screen, crash down onto the disc while the OMEGA brands
 *                itself into it white-hot from the top of its arc to its feet. The slab rises OUT OF THE CINDERS,
 *                trembling; every slab on the table is lifted off its well and turns its face to the new god.
 *
 *  III · HERO FRAME
 *  S7 4.12–6.02  Low frontal, the rows of floating slabs either side, the giant's eyes burning above the slab.
 *                Caption: «Darkseid È.» (DARKSEID IS.) — and on the «È.» EVERYTHING KNEELS: all the table
 *                slabs are slammed flat into their wells in one heavy thud. HERO FRAME + title at 4.44. The
 *                camera rises to the mythic pose; a last red glint in the slab's own eyes; the giant's eyes
 *                close and he sinks back into the dark; the pits die; the brand keeps cooling. settle 5.82.
 *
 *  Source nods: the Omega Beams that bend around obstacles to find their target · the Ω of Darkseid · the fire
 *  pits of Apokolips · Parademons · the Boom Tube (and its «BOOM») · Kirby Krackle · the Anti-Life Equation
 *  (love = lies, life = death, self = dark side) · «Darkseid is.» · the rest kneels.
 */

type FU = THREE.UniformNode<'float', number>;
type F = THREE.Node<'float'>;
type V2N = THREE.Node<'vec2'>;
type V3N = THREE.Node<'vec3'>;

/* ── palette — Darkseid's roster pair (#37474F slate, #D32F2F red) pushed to Apokolips extremes.
   Bright reds keep their blue channel near zero, so they never bloom into pink. ───────────────── */
const OMEGA = '#FF1505';
const OMEGA_DEEP = '#A50D04';
const FIRE = '#FF6A12';
const FIRE_GOLD = '#FFA63C';
const WHITE_HOT = '#FFE4C8';
const KEY_DARK = '#5A0A05';
const WARM = '#FFE9CF';
const BOOM_WHITE = '#FFF4DE';
const BOOM_GOLD = '#FFC45A';
const ASH = ['#6E6660', '#867B71', '#55504A'] as const;
const CINDER = ['#6E5D50', '#544941'] as const;

/* ── the portrait (public/assets/portraits/darkseid.webp, 640 × 768, fractions from top-left) ──────── */
/** The two red eyes under the brow. */
const IMG_EYE_L: readonly [number, number] = [0.358, 0.381];
const IMG_EYE_R: readonly [number, number] = [0.4125, 0.381];
/** Cut-in focus: between the eyes, a hair low so the whole stone face and the hood read. */
const FACE_FOCUS: readonly [number, number] = [0.386, 0.392];
/** The same eyes on the slab face (slab-local units: the window shows the art at ≈0.905 slab units per width). */
const SLAB_EYE_L: readonly [number, number] = [-0.128, 0.045];
const SLAB_EYE_R: readonly [number, number] = [-0.079, 0.045];

/* ── the colossus: a bust cropped out of the portrait (head, raised hands, chest), keyed off its sky ───── */
/** Crop of the image shown on the colossus quad (fractions; centre x between the eyes, height of the crop). */
const CROP_CX = (IMG_EYE_L[0] + IMG_EYE_R[0]) / 2;
const CROP_CY = 0.445;
const CROP_H = 0.43;
/** World size of the (square) colossus quad and where its centre stands. */
const COL_S = 7.6;
const COL_Y = 3.15;
const COL_Z = -4.15;

/* ── the boom tube ──────────────────────────────────────────────────────────────────────── */
const BT_POS = new THREE.Vector3(0, 3.95, -4.75);
const BT_SIZE = 8.6;
/** Mouth radius when fully open (uv units of the [-1, 1] quad). */
const BT_MOUTH = 0.66;

/* ── parademons ─────────────────────────────────────────────────────────────────────────── */
const N_PD = 38;
const SW_CZ = -3.7;

/* ── camera ─────────────────────────────────────────────────────────────────────────────── */
/** S1 · ECU on the back-right fire pit, from the gap between two of P2's slots. */
const PIT_A: CameraPose = { position: [3.5, 0.6, -0.2], target: [2.0, 0.82, -3.4], fov: 48 };
const PIT_B: CameraPose = { position: [3.3, 0.58, -0.6], target: [2.0, 0.92, -3.4], fov: 46 };
/** S2 · wide and low from the players' side: the back edge, the pits, the dark above. */
const OMEN_A: CameraPose = { position: [0, 1.05, 6.5], target: [0, 2.7, -3.5], fov: 50 };
const OMEN_B: CameraPose = { position: [0, 1.0, 5.7], target: [0, 2.85, -3.5], fov: 50 };
/** S3 · worm's eye at the table edge, up at the space behind the pedestal. */
const BOOM_A: CameraPose = { position: [0.9, 0.72, 4.3], target: [0, 3.55, -4.4], fov: 58 };
const BOOM_B: CameraPose = { position: [0.45, 0.78, 3.7], target: [0, 3.7, -4.4], fov: 56 };
/** S4 · slow push-in on the giant's face. */
const FACE_A: CameraPose = { position: [0.25, 2.35, 1.9], target: [0, 4.05, -4.0], fov: 44 };
const FACE_B: CameraPose = { position: [0.1, 2.55, 0.9], target: [0, 4.15, -4.0], fov: 40 };
/** S5 · high and wide: the giant's eyes at the top of frame, the whole slalom below. */
const WIDE_A: CameraPose = { position: [0, 6.6, 8.0], target: [0, 0.8, -1.4], fov: 54 };
const WIDE_B: CameraPose = { position: [0, 7.2, 8.7], target: [0, 0.5, -1.2], fov: 54 };
/** S6 · down onto the disc for the brand, then craning back as the slab rises. */
const BRAND_A: CameraPose = { position: [0, 3.4, 2.9], target: [0, 0.35, -0.55], fov: 46 };
const BRAND_B: CameraPose = { position: [0, 2.5, 2.9], target: [0, 0.45, -0.55], fov: 46 };
const RISE_POSE: CameraPose = { position: [0, 2.15, 3.9], target: [0, 1.1, -0.55], fov: 46 };
/** S7 · low frontal, both rows of floating slabs in frame, the eyes above the slab. */
const KNEEL_A: CameraPose = { position: [0, 0.92, 5.6], target: [0, 1.75, -0.9], fov: 52 };
const KNEEL_B: CameraPose = { position: [0, 1.0, 5.05], target: [0, 1.72, -0.85], fov: 50 };

/* ── beats (timeline seconds; the director's prelude runs before 0) ────────────────────────── */
const T_PIT0 = 0.08;
const T_S2 = 0.6;
const T_EYES_DARK = 0.4;
const T_S3 = 1.24;
const T_BOOM = 1.3;
const T_APP = 1.38;
const T_S4 = 2.08;
const T_CUTIN = 2.16;
const T_SEAL = 2.46;
const T_FIRE = 2.74;
const T_S5 = 2.8;
const DRAW = 0.56;
const T_CONV = T_FIRE + DRAW;
const BRAND_DRAW = 0.24;
const T_RISE = 3.62;
const RISE_DUR = 0.64;
const T_S7 = 4.12;
const T_KNEEL = 4.42;
const T_HERO = 4.44;
const T_GLINT = 4.98;
const T_CLOSE = 5.0;
const T_SETTLE = 5.82;
const SETTLE_DUR = 0.2;
const T_END = 6.04;

/** Fire pits at the table edges (x, z), and when each catches (the first is the S1 close-up). */
const PITS: readonly (readonly [number, number, number])[] = [
  [2.3, -3.12, T_PIT0],
  [-2.3, -3.12, 0.64],
  [5.7, -3.12, 0.72],
  [-5.7, -3.12, 0.78],
  [8.0, 2.5, 0.88],
  [-8.0, 2.5, 0.94],
];

/* ── Ω glyph (glyph units: the disc brand maps [-1, 1] to ±GLYPH_HALF world) ───────────────── */
const OM_CY = 0.12;
const OM_R = 0.5;
const OM_PHI = 2.45;
const OM_EX = OM_R * Math.sin(OM_PHI);
const OM_EY = OM_CY + OM_R * Math.cos(OM_PHI);
const OM_FX = 0.25;
const OM_FY = -0.43;
const OM_GX = 0.62;
const OM_GY = OM_FY;
const OM_ARC = OM_R * OM_PHI;
const OM_LEG = Math.hypot(OM_FX - OM_EX, OM_FY - OM_EY);
const OM_FOOT = OM_GX - OM_FX;
const OM_LEN = OM_ARC + OM_LEG + OM_FOOT;
const OM_W = 0.062;
const GLYPH_HALF = 0.9;

/* ── the left beam's path after the eye (the right one is its mirror) ───────────────────── */
const DISC_Y = PEDESTAL.discTopY + 0.01;
const PATH_TAIL: readonly (readonly [number, number, number])[] = [
  [-0.95, 4.1, -3.55],
  [-2.7, 3.25, -3.45],
  [-4.4, 2.0, -3.3],
  [-5.9, 1.0, -3.0],
  // behind the outermost back slot, round the end of the panel…
  [-7.55, 0.45, -2.1],
  [-8.05, 0.34, -0.65],
  // …into the lane between the rows, slaloming through the gaps between slots
  [-7.1, 0.3, 0.02],
  [-6.02, 0.32, -0.62],
  [-5.31, 0.3, 0.5],
  [-4.6, 0.32, -0.62],
  [-3.89, 0.3, 0.5],
  [-3.18, 0.32, -0.62],
  [-2.45, 0.4, 0.45],
  // hook round the front of the pedestal, climb its side, meet the twin above it, dive
  [-1.85, 0.6, 1.35],
  [-1.5, 0.95, -0.4],
  [-0.85, 1.55, -1.7],
  [-0.25, 2.45, -1.15],
  [PEDESTAL.x, 2.75, PEDESTAL.z],
  [PEDESTAL.x, 1.5, PEDESTAL.z],
  [PEDESTAL.x, DISC_Y, PEDESTAL.z],
];
const JOLT_SAMPLES = 240;

/* ════════════════════════════════════════════════════════════════════════════════════════
   CPU helpers
   ════════════════════════════════════════════════════════════════════════════════════════ */

/** Point of the right half of the Ω stroke at stroke parameter s (0 = top of the arc, 1 = tip of the foot). */
function omegaPoint(s: number, out: THREE.Vector2): THREE.Vector2 {
  const d = Math.min(1, Math.max(0, s)) * OM_LEN;
  if (d <= OM_ARC) {
    const phi = d / OM_R;
    return out.set(Math.sin(phi) * OM_R, OM_CY + Math.cos(phi) * OM_R);
  }
  if (d <= OM_ARC + OM_LEG) {
    const h = (d - OM_ARC) / OM_LEG;
    return out.set(OM_EX + (OM_FX - OM_EX) * h, OM_EY + (OM_FY - OM_EY) * h);
  }
  const h = (d - OM_ARC - OM_LEG) / OM_FOOT;
  return out.set(OM_FX + (OM_GX - OM_FX) * h, OM_FY);
}

/** Deterministic 0..1 sequence (layout of the swarm). */
const rand = (i: number, k: number): number => {
  const s = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/* ════════════════════════════════════════════════════════════════════════════════════════
   TSL helpers
   ════════════════════════════════════════════════════════════════════════════════════════ */

const cu = (hex: string): V3N => uniform(new THREE.Color(hex)) as unknown as V3N;

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/** Black-body-ish fire ramp (deep red → orange → gold → white-hot), blue kept near zero. */
function fireRamp(T: F): V3N {
  const a = mix(vec3(0.42, 0.03, 0.004), vec3(1.0, 0.22, 0.012), smoothstep(0.0, 0.38, T));
  const b = mix(a, vec3(1.0, 0.48, 0.05), smoothstep(0.38, 0.72, T));
  return mix(b, vec3(1.0, 0.8, 0.45), smoothstep(0.72, 1.0, T));
}

function segment(p: V2N, ax: number, ay: number, bx: number, by: number) {
  const ex = bx - ax;
  const ey = by - ay;
  const pa = p.sub(vec2(ax, ay));
  const h = clamp(dot(pa, vec2(ex, ey)).mul(1 / (ex * ex + ey * ey)), 0.0, 1.0);
  return { d: length(pa.sub(vec2(ex, ey).mul(h))), h };
}

/** Ω field in glyph units: distance to the stroke and stroke parameter (0 top of arc → 1 foot tip). */
function omegaField(p: V2N) {
  const q = vec2(abs(p.x), p.y);
  const dy = q.y.sub(OM_CY);
  const rr = length(vec2(q.x, dy));
  const phi = atan(q.x, dy);
  const inArc = phi.lessThan(OM_PHI);
  const dArc = select(inArc, abs(rr.sub(OM_R)), length(q.sub(vec2(OM_EX, OM_EY))));
  const sArc = select(inArc, phi.mul(OM_R / OM_LEN), float(OM_ARC / OM_LEN));
  const leg = segment(q, OM_EX, OM_EY, OM_FX, OM_FY);
  const foot = segment(q, OM_FX, OM_FY, OM_GX, OM_GY);
  const sLeg = leg.h.mul(OM_LEG / OM_LEN).add(OM_ARC / OM_LEN);
  const sFoot = foot.h.mul(OM_FOOT / OM_LEN).add((OM_ARC + OM_LEG) / OM_LEN);
  const dLF = min(leg.d, foot.d);
  const sLF = select(leg.d.lessThan(foot.d), sLeg, sFoot);
  return { d: min(dArc, dLF), s: select(dArc.lessThan(dLF), sArc, sLF) };
}

/* ════════════════════════════════════════════════════════════════════════════════════════
   Effect builders
   ════════════════════════════════════════════════════════════════════════════════════════ */

/* ── the BOOM TUBE: a perspective tunnel of white-gold light spiralling away behind the mouth, its rim a
   band of energy riddled with Kirby Krackle (black dot clusters, two scales). Additive: the dots are holes. ─ */
interface BoomTube {
  mesh: THREE.Mesh;
  open: FU;
  inten: FU;
}

function makeBoomTube(fx: FxScope, T: F): BoomTube {
  const open = uniform(0);
  const inten = uniform(0);
  const white = cu(BOOM_WHITE);
  const gold = cu(BOOM_GOLD);
  const cold = vec3(0.42, 0.56, 1.0);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x).div(Math.PI * 2).add(0.5);
  const R = open.mul(BT_MOUTH).add(0.0001);
  // ── the tunnel (inside the mouth): 1/r depth, rings racing towards the vanishing point, a slow spiral
  const rn = r.div(R);
  const inside = smoothstep(1.0, 0.94, rn);
  const depth = float(0.22).div(max(rn, 0.03));
  const spiral = ang.add(depth.mul(0.11)).add(T.mul(0.12));
  const rings = sin(depth.mul(28.0).sub(T.mul(30.0))).mul(0.5).add(0.5).pow(4.0);
  const streak = mx_noise_float(vec3(spiral.mul(28.0), depth.mul(0.6).sub(T.mul(1.4)), 3.1)).mul(0.5).add(0.5);
  const fog = smoothstep(0.0, 0.85, rn);
  const tunnelCol = mix(cold, gold, streak)
    .mul(rings.mul(1.3).add(streak.pow(3.0).mul(1.1)).add(0.12))
    .mul(fog.mul(0.85).add(0.15))
    .add(white.mul(smoothstep(0.22, 0.0, rn).mul(1.1)));
  // ── rim band of energy with Kirby Krackle
  const bandW = open.mul(0.34).add(0.0001);
  const rd = r.sub(R).div(bandW);
  const band = smoothstep(-0.45, 0.0, rd).mul(smoothstep(1.0, 0.15, rd));
  const boil = mx_noise_float(vec3(ang.mul(14.0), r.mul(7.0), T.mul(1.7))).mul(0.5).add(0.5);
  const energy = band.mul(boil.mul(0.8).add(0.6));
  const kc = (scale: number, rows: number, off: number) => {
    const c = vec2(ang.mul(scale), r.sub(R).mul(rows).add(T.mul(0.6)).add(off));
    const id = c.floor();
    const h = hash(id.x.mul(17.3).add(id.y.mul(131.7)).add(off * 9.1));
    const j = vec2(hash(h.mul(7.1)), hash(h.mul(3.3).add(1.7))).sub(0.5).mul(0.5);
    const d = length(fract(c).sub(0.5).sub(j));
    const rad = h.mul(h).mul(0.34).add(0.08).mul(step(0.32, h));
    return smoothstep(rad, rad.sub(0.05), d);
  };
  const krackle = max(kc(46.0, 26.0, 0.0), kc(92.0, 52.0, 0.37).mul(0.9)).mul(smoothstep(-0.1, 0.25, rd));
  const lip = smoothstep(0.035, 0.0, abs(r.sub(R))).mul(step(0.002, open));
  const rimCol = mix(gold, white, boil.mul(boil).mul(0.6)).mul(energy.mul(1.5)).mul(float(1).sub(krackle));
  mat.colorNode = tunnelCol
    .mul(inside)
    .add(rimCol)
    .add(white.mul(lip.mul(2.0)))
    .mul(inten);
  mat.opacityNode = clamp(inside.add(energy).add(lip), 0.0, 1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BT_SIZE, BT_SIZE), mat);
  mesh.position.copy(BT_POS);
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, open, inten };
}

/* ── PARADEMONS: an instanced swarm of camera-facing bat-winged silhouettes (spiky crest, clawed arms,
   scalloped wings flapping out of phase), red eyes that blink open one by one. ─────────────────────── */
interface Swarm {
  mesh: THREE.InstancedMesh;
  eyes: FU;
  sil: FU;
  vis: FU;
}

function makeSwarm(fx: FxScope, T: F, red: V3N, fireCol: V3N): Swarm {
  const eyes = uniform(0);
  const sil = uniform(0);
  const vis = uniform(1);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const id = float(instanceIndex);
  const seed = hash(id.mul(3.7).add(0.9));
  const p = uv().sub(0.5).mul(2.0);
  const ax = abs(p.x);
  const flap = sin(T.mul(seed.mul(7.0).add(15.0)).add(seed.mul(40.0)));
  const body = smoothstep(1.0, 0.82, length(vec2(p.x.div(0.15), p.y.add(0.05).div(0.33))));
  const head = smoothstep(0.135, 0.11, length(vec2(p.x, p.y.sub(0.33))));
  const saw = abs(fract(p.x.mul(10.0).add(0.5)).sub(0.5)).mul(2.0);
  const crest = step(ax, 0.17).mul(step(0.34, p.y)).mul(step(p.y, float(0.41).add(float(1).sub(saw).mul(0.17))));
  const wx = clamp(ax.sub(0.1).div(0.88), 0.0, 1.0);
  const yTop = float(0.16).add(wx.mul(flap.mul(0.5).add(0.16))).add(wx.mul(wx).mul(0.12));
  const thick = float(0.44).mul(float(1).sub(wx.mul(0.86)));
  const scallop = abs(sin(wx.mul(Math.PI * 3.0))).mul(0.1).mul(wx);
  const yBot = yTop.sub(thick).add(scallop);
  const wing = step(0.09, ax)
    .mul(step(ax, 0.98))
    .mul(smoothstep(yBot, yBot.add(0.035), p.y))
    .mul(smoothstep(yTop, yTop.sub(0.035), p.y));
  const q = vec2(ax, p.y);
  const leg = smoothstep(0.05, 0.028, segment(q, 0.06, -0.28, 0.14, -0.86).d);
  const arm = smoothstep(0.045, 0.025, segment(q, 0.1, 0.14, 0.32, -0.3).d);
  const silh = clamp(body.add(head).add(crest).add(wing).add(leg).add(arm), 0.0, 1.0);
  const eyeOn = step(seed.mul(0.85).add(0.06), eyes);
  const ex = ax.sub(0.055);
  const eyeD = length(vec2(ex.mul(0.8), p.y.sub(0.345).add(ex.mul(0.55))));
  const eyeCore = smoothstep(0.065, 0.025, eyeD).mul(eyeOn);
  const eyeHalo = smoothstep(0.15, 0.0, eyeD).mul(eyeOn);
  const glow = clamp(eyeCore.add(eyeHalo.mul(0.45)), 0.0, 1.0);
  const skin = vec3(0.018, 0.012, 0.01).add(fireCol.mul(0.035).mul(sil));
  mat.colorNode = mix(skin, red.mul(7.5), glow);
  mat.opacityNode = clamp(silh.mul(sil).mul(0.97).add(glow), 0.0, 1.0).mul(vis);
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, N_PD);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, eyes, sil, vis };
}

/* ── THE COLOSSUS: Darkseid himself, a bust cut out of the portrait (head, the hands raised over the vault,
   the chest burning with the Anti-Life glyphs), its cyan sky keyed away so whatever is behind him shows
   through: the boom tube's light, then the dark. Graded to slate stone lit by the fire pits from below;
   the red of the art (his eyes, the Parademons' eyes) is pulled out as emission. Materialises out of
   its own face with a burning edge, warps when it comes through the tube. ─────────────────────────────── */
interface Colossus {
  mesh: THREE.Mesh;
  reveal: FU;
  op: FU;
  eyes: FU;
  fire: FU;
  warp: FU;
}

function makeColossus(fx: FxScope, T: F, tex: THREE.Texture, aspect: number, red: V3N, fireCol: V3N): Colossus {
  const reveal = uniform(0);
  const op = uniform(1);
  const eyes = uniform(0);
  const fire = uniform(0.6);
  const warp = uniform(0);
  const cropW = CROP_H / aspect;
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const q = uv();
  const ripple = vec2(sin(q.y.mul(27.0).add(T.mul(9.0))).mul(0.012), sin(q.x.mul(21.0).sub(T.mul(7.0))).mul(0.009)).mul(warp);
  const qq = q.add(ripple);
  // quad uv → image uv (GL: v up)
  const iu = qq.x.sub(0.5).mul(cropW).add(CROP_CX);
  const iv = qq.y.sub(0.5).mul(CROP_H).add(1 - CROP_CY);
  const px = texture(tex, vec2(iu, iv));
  const rgb = px.rgb;
  const lum = luminance(rgb);
  // key: the cyan / ice-blue sky goes, the grey stone face, the navy hood and the warm skin stay
  const cool = rgb.z.sub(rgb.x);
  const sky = max(
    max(smoothstep(0.05, 0.2, cool).mul(smoothstep(0.3, 0.55, lum)), smoothstep(0.12, 0.3, rgb.y.sub(rgb.x)).mul(smoothstep(0.3, 0.5, lum))),
    smoothstep(0.0, 0.08, cool).mul(smoothstep(0.72, 0.86, lum)),
  );
  // frame: an oval around the head and hands, fading into the floor haze
  const fc = vec2(0.5, 0.6);
  const e = length(q.sub(fc).mul(vec2(1.0, 1.08)));
  const frame = smoothstep(0.62, 0.34, e).mul(smoothstep(0.0, 0.3, q.y));
  // dissolve out of the face, roughened by noise, with a burning edge
  const n = mx_noise_float(vec3(q.x.mul(6.0), q.y.mul(7.0), 2.3)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(q.x.mul(19.0), q.y.mul(23.0), 7.1)).mul(0.5).add(0.5);
  const field = length(q.sub(vec2(0.5, 0.64))).mul(1.25).mul(0.7).add(n.mul(0.22)).add(n2.mul(0.08));
  const dv = reveal.mul(1.2).sub(0.1).sub(field);
  const vis = smoothstep(0.0, 0.04, dv);
  const edge = smoothstep(0.07, 0.0, abs(dv.sub(0.025))).mul(step(reveal, 0.999)).mul(step(0.001, reveal));
  // grade: slate stone, lit by the fire from below and the eyes' own red
  const stone = mix(vec3(0.03, 0.035, 0.045), vec3(0.74, 0.76, 0.8), lum);
  const base = mix(stone, rgb, 0.46);
  const under = float(1).sub(q.y).mul(fire).mul(1.3);
  const lit = base.mul(float(0.42).add(under.mul(0.22))).add(fireCol.mul(base.mul(under).mul(0.55)));
  const redness = smoothstep(0.16, 0.38, rgb.x.sub(max(rgb.y, rgb.z)));
  const eyeUv = vec2(0.5, float(0.5).add((CROP_CY - IMG_EYE_L[1]) / CROP_H));
  const nearEyes = smoothstep(0.1, 0.02, length(q.sub(eyeUv).mul(vec2(1.0, 2.2))));
  const glowK = redness.mul(nearEyes.mul(6.5).add(0.32)).mul(eyes);
  mat.colorNode = lit.add(red.mul(glowK)).add(vec3(1.0, 0.36, 0.08).mul(edge.mul(3.0)));
  mat.opacityNode = clamp(vis.mul(frame).mul(float(1).sub(sky.mul(0.97))).add(edge.mul(frame)), 0.0, 1.0).mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(COL_S, COL_S), mat);
  mesh.position.set(0, COL_Y, COL_Z);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, reveal, op, eyes, fire, warp };
}

/* ── red anamorphic halos on the giant's eyes (bloom + haze), with a hot core ─────────────────── */
interface EyeHalos {
  left: THREE.Mesh;
  right: THREE.Mesh;
  inten: FU;
}

function makeEyeHalos(fx: FxScope, red: V3N): EyeHalos {
  const inten = uniform(0);
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const d = length(q.mul(vec2(1.0, 2.6)));
  const glow = float(1).sub(d).max(0.0).pow(2.4);
  const hot = smoothstep(0.16, 0.0, length(q.mul(vec2(1.6, 3.2))));
  const streak = smoothstep(0.07, 0.0, abs(q.y)).mul(float(1).sub(abs(q.x)).max(0.0).pow(1.3)).mul(0.65);
  mat.colorNode = red.mul(glow.add(streak)).add(vec3(1.0, 0.86, 0.78).mul(hot.mul(0.55))).mul(inten);
  mat.opacityNode = glow.add(streak).add(hot).min(1.0);
  const mk = (): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 0.62), mat);
    m.renderOrder = 26;
    m.frustumCulled = false;
    fx.add(m);
    return m;
  };
  return { left: mk(), right: mk(), inten };
}

/* ── the Omega beams: one tube per curve, drawn on between `tail` and `head` (shared material,
   both curves are mirrors so the heads always sit at the same stroke parameter) ─────────────── */
interface Beams {
  curveL: THREE.CatmullRomCurve3;
  curveR: THREE.CatmullRomCurve3;
  samples: THREE.Vector3[];
  head: FU;
  tail: FU;
  inten: FU;
  headInten: FU;
  headL: THREE.Mesh;
  headR: THREE.Mesh;
}

function makeBeams(fx: FxScope, T: F, red: V3N, eyeL: THREE.Vector3, eyeR: THREE.Vector3): Beams {
  const curveL = new THREE.CatmullRomCurve3(
    [eyeL.clone(), ...PATH_TAIL.map(([x, y, z]) => new THREE.Vector3(x, y, z))],
    false,
    'centripetal',
  );
  const curveR = new THREE.CatmullRomCurve3(
    [eyeR.clone(), ...PATH_TAIL.map(([x, y, z]) => new THREE.Vector3(-x, y, z))],
    false,
    'centripetal',
  );
  const len = curveL.getLength();
  curveR.getLength();
  const head = uniform(0);
  const tail = uniform(0);
  const inten = uniform(0);
  const headInten = uniform(0);

  const mat = additiveMat(fx, THREE.FrontSide);
  const a = uv().x;
  const vis = smoothstep(tail, tail.add(0.01), a).mul(smoothstep(head.add(0.002), head.sub(0.002), a));
  const f = abs(dot(normalView, positionViewDirection));
  const core = f.pow(3.0);
  const halo = f.pow(0.75).mul(0.5);
  const pulse = sin(a.mul(len * 6.0).sub(T.mul(64.0))).mul(0.2).add(0.86);
  const tip = smoothstep(0.05, 0.0, head.sub(a));
  mat.colorNode = red
    .mul(halo.add(core).mul(pulse).add(tip.mul(0.6)))
    .add(vec3(1.0, 0.88, 0.8).mul(core.mul(0.5).add(tip.mul(0.55))))
    .mul(inten);
  mat.opacityNode = halo.add(core).add(tip.mul(0.5)).mul(vis).min(1.0);
  for (const curve of [curveL, curveR]) {
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 640, 0.07, 8, false), mat);
    tube.renderOrder = 25;
    tube.frustumCulled = false;
    fx.add(tube);
  }

  const hMat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const glow = float(1).sub(r).max(0.0).pow(2.2);
  const hot = smoothstep(0.25, 0.0, r);
  const streak = smoothstep(0.06, 0.0, abs(q.y)).mul(float(1).sub(abs(q.x)).max(0.0).pow(1.5)).mul(0.6);
  hMat.colorNode = red.mul(glow.add(streak)).add(vec3(1.0, 0.92, 0.88).mul(hot.mul(0.7))).mul(headInten);
  hMat.opacityNode = glow.add(hot).add(streak).min(1.0);
  const mkHead = (): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.0, 1.0), hMat);
    m.renderOrder = 27;
    m.frustumCulled = false;
    fx.add(m);
    return m;
  };
  return { curveL, curveR, samples: curveL.getSpacedPoints(JOLT_SAMPLES), head, tail, inten, headInten, headL: mkHead(), headR: mkHead() };
}

/* ── the Ω brand on the pedestal disc: burns in from the top of the arc down to the feet ───── */
interface Glyph {
  draw: FU;
  inten: FU;
  heat: FU;
  ring: FU;
}

function makeGlyph(fx: FxScope, T: F, at: THREE.Vector3, red: V3N, fireCol: V3N): Glyph {
  const draw = uniform(0);
  const inten = uniform(0);
  const heat = uniform(0);
  const ring = uniform(0);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const om = omegaField(p);
  const stroke = smoothstep(OM_W, OM_W * 0.45, om.d);
  const drawn = smoothstep(draw.add(0.006), draw.sub(0.006), om.s);
  const front = smoothstep(0.1, 0.0, draw.sub(om.s)).mul(drawn);
  const bleed = smoothstep(OM_W * 4.0, OM_W, om.d).mul(0.3).mul(drawn);
  const rim = smoothstep(0.02, 0.0, abs(length(p).sub(0.93))).mul(ring);
  const flick = mx_noise_float(vec3(p.mul(4.0), T.mul(6.0))).mul(0.2).add(0.9);
  const ramp = mix(red, fireCol, clamp(heat, 0.0, 1.0)).add(vec3(1.0, 0.86, 0.7).mul(clamp(heat.sub(1.0), 0.0, 1.5)));
  mat.colorNode = ramp
    .mul(stroke.mul(drawn).add(bleed))
    .mul(flick)
    .add(vec3(1.0, 0.9, 0.8).mul(front.mul(stroke).mul(1.4)))
    .mul(inten)
    .add(red.mul(rim.mul(2.0)));
  mat.opacityNode = stroke.mul(drawn).add(bleed).add(rim).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(GLYPH_HALF * 2, GLYPH_HALF * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(at);
  mesh.renderOrder = 18;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { draw, inten, heat, ring };
}

/* ── Apokolips fire pits: a coal glow on the stone + a ragged cylindrical-billboard flame ───── */
interface Pit {
  group: THREE.Group;
  flame: THREE.Mesh;
  x: number;
  z: number;
  t: number;
}

function seeded(geo: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
  geo.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(geo.attributes.position!.count).fill(seed), 1));
  return geo;
}

function makePits(fx: FxScope, T: F, level: FU): Pit[] {
  const seed = attribute<'float'>('seed', 'float');

  const glowMat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const coal = mx_noise_float(vec3(q.mul(2.4), T.mul(1.4).add(seed))).mul(0.5).add(0.5);
  const gFlick = mx_noise_float(vec3(seed, T.mul(7.0), 0.3)).mul(0.3).add(0.85);
  const gHeat = float(1).sub(r).max(0.0).pow(1.5).mul(coal.mul(0.6).add(0.5)).mul(gFlick).mul(level);
  glowMat.colorNode = fireRamp(gHeat.min(1.0)).mul(level).mul(2.2);
  glowMat.opacityNode = gHeat.min(1.0);

  const flameMat = additiveMat(fx);
  const x = uv().x.sub(0.5);
  const y = uv().y;
  const n1 = mx_noise_float(vec3(x.mul(3.0), y.mul(2.2).sub(T.mul(3.3)), seed));
  const n2 = mx_noise_float(vec3(x.mul(7.0), y.mul(4.6).sub(T.mul(5.6)), seed.add(3.1)));
  const sway = x.add(n1.mul(0.17).mul(y));
  const w = float(1).sub(y).pow(0.75).mul(0.34).mul(n2.mul(0.3).add(0.85)).add(0.004);
  const body = smoothstep(w, w.mul(0.2), abs(sway)).mul(smoothstep(0.0, 0.08, y));
  const fHeat = body.mul(float(1).sub(y).pow(0.85)).mul(1.3);
  flameMat.colorNode = fireRamp(fHeat.min(1.0)).mul(level).mul(2.6);
  flameMat.opacityNode = body.mul(float(1).sub(y.mul(0.8))).mul(level).min(1.0);

  return PITS.map(([px, pz, t], i) => {
    const group = new THREE.Group();
    group.position.set(px, 0, pz);
    group.scale.setScalar(0.001);
    const glow = new THREE.Mesh(seeded(new THREE.PlaneGeometry(1.5, 1.5), i * 1.7 + 0.3), glowMat);
    glow.rotation.x = -Math.PI / 2;
    glow.position.y = 0.014;
    glow.renderOrder = 17;
    glow.frustumCulled = false;
    const fGeo = new THREE.PlaneGeometry(0.8, 1.15);
    fGeo.translate(0, 0.575, 0);
    const flame = new THREE.Mesh(seeded(fGeo, i * 2.3 + 1.1), flameMat);
    flame.renderOrder = 22;
    flame.frustumCulled = false;
    group.add(glow, flame);
    fx.add(group);
    return { group, flame, x: px, z: pz, t };
  });
}

/* ════════════════════════════════════════════════════════════════════════════════════════ */

const omegaSanction: CinematicDef = {
  id: 'omega-sanction',
  title: 'SANZIONE OMEGA',
  subtitle: 'Darkseid — Darkseid È. Il resto si inginocchia.',
  owner: 'darkseid',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const T = fx.vfx.simTime as unknown as F;
    const laserKey = character.vfx.sfxKey || 'mythic_laser';
    const red = cu(OMEGA);
    const fireCol = cu(FIRE);
    const disc = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z);
    const tmp = new THREE.Vector3();
    const v2 = new THREE.Vector2();
    const glyphWorld = (gx: number, gy: number, out: THREE.Vector3): THREE.Vector3 =>
      out.set(pedestalTop.x + gx * GLYPH_HALF, pedestalTop.y + 0.03, pedestalTop.z - gy * GLYPH_HALF);

    // the colossus: the portrait's face centred over the pedestal, the eyes in world space
    const aspect = c.portrait.w / Math.max(1, c.portrait.h);
    const cropW = CROP_H / aspect;
    const eyeLocal = (img: readonly [number, number]) =>
      new THREE.Vector2(((img[0] - CROP_CX) / cropW) * COL_S, ((CROP_CY - img[1]) / CROP_H) * COL_S);
    const eyeLoc = [eyeLocal(IMG_EYE_L), eyeLocal(IMG_EYE_R)] as const;
    const eyeWorld = (i: 0 | 1, scale: number, out: THREE.Vector3, dz = 0.12): THREE.Vector3 =>
      out.set(eyeLoc[i].x * scale, COL_Y + eyeLoc[i].y * scale, COL_Z + dz);
    const eyeL0 = eyeWorld(0, 1, new THREE.Vector3());
    const eyeR0 = eyeWorld(1, 1, new THREE.Vector3());

    const pitLevel = uniform(0.5);
    const pits = makePits(fx, T, pitLevel);
    const tube = makeBoomTube(fx, T);
    const swarm = makeSwarm(fx, T, red, fireCol);
    const giant = makeColossus(fx, T, c.portrait.texture, aspect, red, fireCol);
    const halos = makeEyeHalos(fx, red);
    const beam = makeBeams(fx, T, red, eyeL0, eyeR0);
    const glyph = makeGlyph(fx, T, new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.006, pedestalTop.z), red, fireCol);

    /* ── the swarm's flight plan (deterministic): wide ellipses wheeling over the back of the vault ── */
    const pd = Array.from({ length: N_PD }, (_, i) => ({
      th: rand(i, 1) * Math.PI * 2,
      rx: 2.6 + rand(i, 2) * 5.2,
      rz: 0.9 + rand(i, 3) * 1.5,
      y: 2.5 + rand(i, 4) * 3.0,
      w: (0.28 + rand(i, 5) * 0.35) * (rand(i, 6) > 0.5 ? 1 : -1),
      s: 1.0 + rand(i, 7) * 0.75,
      ph: rand(i, 8) * 6.28,
    }));
    const scatter = { v: 0 };
    let swarmClock = 0;
    const m4 = new THREE.Matrix4();
    const q4 = new THREE.Quaternion();
    const qBank = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    const pos = new THREE.Vector3();
    const Z_AXIS = new THREE.Vector3(0, 0, 1);

    // one hook: billboards, beam heads on their curves, the eye halos on the giant's face, the swarm
    let follow = false;
    let lightL: THREE.PointLight | null = null;
    let lightR: THREE.PointLight | null = null;
    fx.onUpdate((dt) => {
      const cam = fx.camera;
      for (const pit of pits) pit.flame.rotation.y = Math.atan2(cam.position.x - pit.x, cam.position.z - pit.z);
      const u = Math.min(1, Math.max(0, beam.head.value));
      beam.curveL.getPointAt(u, beam.headL.position);
      beam.curveR.getPointAt(u, beam.headR.position);
      beam.headL.quaternion.copy(cam.quaternion);
      beam.headR.quaternion.copy(cam.quaternion);
      const s = giant.mesh.scale.x;
      eyeWorld(0, s, halos.left.position).setZ(giant.mesh.position.z + 0.16);
      eyeWorld(1, s, halos.right.position).setZ(giant.mesh.position.z + 0.16);
      halos.left.quaternion.copy(cam.quaternion);
      halos.right.quaternion.copy(cam.quaternion);
      if (follow) {
        if (lightL) lightL.position.copy(beam.headL.position);
        if (lightR) lightR.position.copy(beam.headR.position);
      }
      if (swarm.mesh.visible) {
        swarmClock += dt;
        const k = scatter.v;
        for (let i = 0; i < N_PD; i++) {
          const d = pd[i]!;
          const th = d.th + d.w * swarmClock * (1 + k * 2.2);
          const rr = 1 + k * 1.6;
          pos.set(
            d.rx * Math.cos(th) * rr,
            d.y + 0.16 * Math.sin(swarmClock * 2.4 + d.ph) + k * (d.y - 2.0) * 0.7,
            SW_CZ + d.rz * Math.sin(th) * rr - k * 0.8,
          );
          qBank.setFromAxisAngle(Z_AXIS, -Math.sign(d.w) * Math.cos(th) * 0.35);
          q4.copy(cam.quaternion).multiply(qBank);
          m4.compose(pos, q4, sc.setScalar(d.s));
          swarm.mesh.setMatrixAt(i, m4);
        }
        swarm.mesh.instanceMatrix.needsUpdate = true;
      }
    });

    /* ═════════ I · PRESAGIO — APOKOLIPS ═════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.7, key: 0.08, duration: 0.3 });
    tl.call(() => {
      fx.key({ color: KEY_DARK, intensity: 0.08, angle: 0.14, duration: 0.3 });
      fx.post('saturation', 0.8, 0.4);
      fx.pedestalGlow(OMEGA_DEEP, 0.3, 0.4);
      fx.sfx('mythic_rumble', { volume: 0.6, rate: 0.7 });
      // ash sifting through the dark, all along the back of the vault
      fx.burst({
        count: 70,
        at: [0, 3.6, -2.2],
        spread: [8.5, 2.4, 2.8],
        velocity: { dir: [0.12, -1, 0.05], cone: 0.5, speed: [0.12, 0.4] },
        life: [2.4, 3.0],
        size: [0.02, 0.045],
        color: ASH,
        gravity: 0.1,
        drag: 0.4,
        shape: 'square',
        spin: [-3, 3],
        blend: 'alpha',
        intensity: [0.45, 0.8],
      });
    }, [], 0);
    c.caption(0.22, {
      speaker: 'Equazione Anti-Vita',
      line: 'Amore = menzogna. Vita = morte. Sé = lato oscuro.',
      original: 'love = lies · life = death · self = dark side',
      cps: 42,
      hold: 0.55,
    });

    // S1 — ECU: the first fire pit of Apokolips gutters alight at the lens
    c.shot(0, PIT_A, { to: PIT_B, hold: T_S2, ease: 'sine.inOut', roll: 0.04, rollTo: 0.015 });

    // fire pits catch, one by one
    pits.forEach((pit, i) => {
      tl.to(pit.group.scale, { x: 1, y: 1, z: 1, duration: i === 0 ? 0.42 : 0.3, ease: i === 0 ? 'back.out(1.6)' : 'back.out(2.2)' }, pit.t);
      tl.call(() => {
        fx.burst({
          count: i === 0 ? 34 : 16,
          at: [pit.x, 0.12, pit.z],
          spread: [0.25, 0.05, 0.25],
          velocity: { dir: [0, 1, 0], cone: 0.55, speed: i === 0 ? [1.2, 3.4] : [1.2, 3] },
          life: [0.4, 0.95],
          size: [0.02, 0.04],
          color: [FIRE, FIRE_GOLD, OMEGA],
          gravity: -0.4,
          drag: 1.4,
          shape: 'ember',
          intensity: [1.8, 2.8],
        });
        fx.stream({
          count: 1,
          rate: 9,
          duration: T_CLOSE + 0.3 - pit.t,
          at: [pit.x, 0.15, pit.z],
          spread: [0.28, 0.05, 0.28],
          velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.6, 1.5] },
          life: [0.8, 1.4],
          size: [0.016, 0.032],
          color: [FIRE, FIRE_GOLD, OMEGA],
          gravity: -0.45,
          drag: 0.8,
          shape: 'ember',
          intensity: [1.5, 2.4],
        });
      }, [], pit.t);
    });
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.55, rate: 0.76 });
      fx.light([PITS[0]![0], 0.7, PITS[0]![1] + 0.3], { color: FIRE, intensity: 9, distance: 4.5, attack: 0.15, duration: 0.55, ease: 'power1.in' });
      // the first coals spit at the lens
      fx.burst({
        count: 14,
        at: [PITS[0]![0], 0.3, PITS[0]![1]],
        spread: 0.1,
        velocity: { dir: [0.45, 0.35, 1], cone: 0.35, speed: [1.6, 3.2] },
        life: [0.35, 0.6],
        size: [0.02, 0.035],
        color: [FIRE_GOLD, WHITE_HOT],
        gravity: 2.5,
        drag: 0.8,
        shape: 'ember',
        intensity: 2.6,
        delay: [0.05, 0.25],
      });
    }, [], T_PIT0);

    // S2 — wide and low: the back edge catches fire, red eyes open in the dark above
    c.shot(T_S2, OMEN_A, { to: OMEN_B, hold: T_S3 - T_S2 + 0.04, ease: 'sine.inOut' });
    tl.set(swarm.mesh, { visible: true }, T_EYES_DARK);
    tl.to(pitLevel, { value: 1, duration: 0.3, ease: 'power1.out' }, T_S2);
    tl.fromTo(swarm.eyes, { value: 0 }, { value: 1, duration: 0.85, ease: 'power2.in', immediateRender: false }, T_EYES_DARK);
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.34, rate: 0.9 });
      // the pits behind the pedestal back-light it
      fx.light([0, 0.9, -3.3], { color: FIRE, intensity: 7, distance: 9, attack: 0.35, duration: 1.4, ease: 'power1.in' });
      fx.haze(FIRE, 0.35, 1.0);
    }, [], T_S2 + 0.04);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 0.62 });
      fx.sfx('mythic_wings', { volume: 0.22, rate: 0.72, delay: 0.12 });
    }, [], T_S2 + 0.12);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — BOOM: the tube rips open behind the pedestal, Darkseid steps through
    c.shot(T_S3, BOOM_A, { to: BOOM_B, hold: T_S4 - T_S3, ease: 'sine.out', roll: 0.07, rollTo: 0.02 });
    tl.set(tube.mesh, { visible: true }, T_BOOM);
    tl.fromTo(tube.open, { value: 0 }, { value: 1, duration: 0.3, ease: 'back.out(1.5)', immediateRender: false }, T_BOOM);
    tl.fromTo(tube.inten, { value: 0 }, { value: 1.15, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_BOOM);
    tl.to(tube.inten, { value: 0.5, duration: 0.6, ease: 'power2.out' }, T_BOOM + 0.08);
    tl.to(swarm.sil, { value: 1, duration: 0.12, ease: 'power2.out' }, T_BOOM);
    tl.to(scatter, { v: 1, duration: 1.1, ease: 'power2.in' }, T_BOOM);
    // gone by the cut to the face: scattered close to the lens they would hide it (and the eye charge)
    tl.to(swarm.vis, { value: 0, duration: 0.16, ease: 'power1.out' }, T_S4 - 0.12);
    tl.set(swarm.mesh, { visible: false }, T_S4 + 0.06);
    c.stamp(T_BOOM + 0.02, { text: 'BOOM', font: 'display', x: 0.26, y: 0.6, size: 0.24, rotate: -8, color: '#FFF1CC', enter: 'slam', hold: 0.3, out: 0.14, letterSpacing: '0.04em' });
    c.tableQuake(T_BOOM + 0.03, { height: 0.12, tilt: 0.12, duration: 0.5, stagger: 0.012 });
    tl.call(() => {
      fx.sfx('mythic_portal', { volume: 0.85, rate: 0.82 });
      fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.68 });
      fx.sfx('vfx_impact', { volume: 0.55, rate: 0.6, delay: 0.02 });
      fx.flash(BOOM_WHITE, 0.2, 0.2);
      fx.shake(0.45);
      fx.fov(5);
      fx.haze(BOOM_GOLD, 0.8, 0.9);
      fx.edgeGlow(BOOM_GOLD, 0.34, 0.1);
      fx.post('chroma', 0.008, 0.06);
      fx.light([BT_POS.x, BT_POS.y, BT_POS.z + 1.4], { color: BOOM_WHITE, intensity: 18, distance: 12, duration: 0.85 });
      fx.shockwave([BT_POS.x, BT_POS.y, BT_POS.z + 0.2], { color: BOOM_WHITE, radius: 5.2, duration: 0.5, facing: 'z', intensity: 2.6, thickness: 0.04 });
      fx.shock([BT_POS.x, BT_POS.y, BT_POS.z], { strength: 0.035, duration: 0.55, radius: 1.0 });
      // crackle sparks flung off the rim
      fx.burst({
        count: 90,
        at: [BT_POS.x, BT_POS.y, BT_POS.z + 0.2],
        ring: { radius: [2.4, 2.9], axis: 'z' },
        velocity: { radial: [1.8, 5.5] },
        life: [0.3, 0.7],
        size: [0.025, 0.055],
        color: [BOOM_WHITE, BOOM_GOLD, '#9FB8FF'],
        drag: 1.6,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_BOOM);
    tl.set(giant.mesh, { visible: true }, T_APP);
    tl.fromTo(giant.reveal, { value: 0 }, { value: 1, duration: 0.6, ease: 'power2.out', immediateRender: false }, T_APP);
    // he steps through the tube towards us
    tl.fromTo(giant.mesh.scale, { x: 0.5, y: 0.5 }, { x: 1, y: 1, duration: 0.75, ease: 'power3.out', immediateRender: false }, T_APP);
    tl.fromTo(giant.mesh.position, { z: COL_Z - 0.6 }, { z: COL_Z, duration: 0.75, ease: 'power3.out', immediateRender: false }, T_APP);
    tl.fromTo(giant.warp, { value: 1 }, { value: 0, duration: 0.7, ease: 'power2.out', immediateRender: false }, T_APP);
    tl.to(giant.eyes, { value: 0.6, duration: 0.4 }, T_APP + 0.2);
    tl.call(() => fx.sfx('vfx_cosmic', { volume: 0.4, rate: 0.62 }), [], T_APP + 0.05);
    // the tube seals behind him
    tl.to(tube.open, { value: 0, duration: 0.26, ease: 'power3.in' }, T_SEAL);
    tl.to(tube.inten, { value: 1.0, duration: 0.2, ease: 'power2.in' }, T_SEAL);
    tl.set(tube.mesh, { visible: false }, T_SEAL + 0.28);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 0.5 });
      fx.flash(BOOM_GOLD, 0.12, 0.2);
      fx.burst({
        count: 30,
        at: [BT_POS.x, BT_POS.y, BT_POS.z + 0.2],
        ring: { radius: [0.05, 0.4], axis: 'z' },
        velocity: { radial: [2, 4.5] },
        life: [0.2, 0.4],
        size: [0.02, 0.04],
        color: [BOOM_WHITE, BOOM_GOLD],
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.6,
      });
    }, [], T_SEAL + 0.26);

    // S4 — the eyes: slow push-in on the face, the slots fill with red
    c.shot(T_S4, FACE_A, { to: FACE_B, hold: T_FIRE - T_S4 + 0.06, ease: 'power1.in', roll: -0.03, rollTo: 0 });
    tl.fromTo(halos.inten, { value: 0 }, { value: 1.6, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_S4 + 0.04);
    tl.to(halos.inten, { value: 4.2, duration: T_FIRE - T_S4 - 0.2, ease: 'power2.in' }, T_S4 + 0.18);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.72, rate: 0.8 });
      fx.edgeGlow(OMEGA, 0.3, 0.3);
      fx.haze(OMEGA, 0.7, 1.2);
      fx.key({ color: OMEGA_DEEP, intensity: 0.22, duration: 0.25 });
      fx.pedestalGlow(OMEGA, 1.2, 0.3);
      fx.light([0, eyeL0.y, COL_Z + 1.0], { color: OMEGA, intensity: 10, distance: 5, attack: 0.5, duration: 0.75 });
      // red motes sucked into the slots
      for (const e of [eyeL0, eyeR0]) {
        fx.stream({
          count: 0,
          rate: 70,
          duration: T_FIRE - T_S4 - 0.08,
          at: e,
          ring: { radius: [0.7, 1.5], axis: 'z' },
          velocity: { radial: [-3.4, -2.2] },
          life: [0.28, 0.36],
          size: [0.025, 0.05],
          color: [OMEGA, WHITE_HOT],
          drag: 0.2,
          shape: 'spark',
          stretch: 0.05,
          intensity: 2.6,
        });
      }
    }, [], T_S4);
    tl.to(giant.eyes, { value: 2.2, duration: T_FIRE - T_S4, ease: 'power2.in' }, T_S4);

    // the fighting-game cut-in on the portrait's own face, red glows on the exact eyes of the art
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.15,
      from: 'left',
      y: 0.685,
      height: 0.26,
      slant: 5,
      window: 0.34,
      windowX: 0.36,
      look: 'color',
      label: 'RAGGI\nOMEGA',
      sublabel: 'omega beams · apokolips',
      labelFont: 'display',
      colorA: '#1C0604',
      colorB: OMEGA,
      in: 0.12,
      hold: 0.42,
      out: 0.12,
      seed: 7,
    });
    {
      const g = band.geom;
      const glows: HTMLDivElement[] = [];
      for (const e of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(e[0], e[1]);
        const w = g.imgW * 0.07;
        const h = g.imgH * 0.034;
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
              background: 'radial-gradient(ellipse at center, #FFF2E6 0%, #FF5A3A 24%, rgba(255,30,8,0.9) 46%, rgba(255,20,5,0) 72%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            band.art,
          ),
        );
      }
      const tOn = T_CUTIN + 0.14;
      tl.fromTo(glows, { opacity: 0, scale: 0.5 }, { opacity: 0.85, scale: 1, duration: 0.1, ease: 'power2.out', immediateRender: false }, tOn);
      tl.to(glows, { opacity: 1, scale: 1.7, duration: 0.12, ease: 'power3.in' }, T_FIRE - 0.12);
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.32, rate: 0.85 }), [], T_CUTIN);

    // S5 — OMEGA SANCTION: the beams leave the eyes and never go straight
    tl.call(() => {
      fx.sfx(laserKey, { volume: 1 });
      fx.sfx(laserKey, { volume: 0.42, rate: 0.8, delay: 0.05 });
      fx.flash(OMEGA, 0.26, 0.22);
      fx.shake(0.4);
      fx.edgeGlow(OMEGA, 0.55, 0.12);
      fx.post('chroma', 0.01, 0.05);
      follow = true;
      lightL = fx.light(beam.headL.position, { color: OMEGA, intensity: 16, distance: 5, attack: 0.05, duration: DRAW + 0.12, ease: 'power1.in' });
      lightR = fx.light(beam.headR.position, { color: OMEGA, intensity: 16, distance: 5, attack: 0.05, duration: DRAW + 0.12, ease: 'power1.in' });
      for (const h of [beam.headL, beam.headR]) {
        fx.stream({
          count: 1,
          rate: 120,
          duration: DRAW,
          at: h.position,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 2.2] },
          life: [0.18, 0.4],
          size: [0.02, 0.04],
          color: [OMEGA, WHITE_HOT, FIRE],
          gravity: 5,
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          hot: 0.9,
          intensity: 2.6,
        });
      }
      // every placed slab a beam skims jumps as the head goes by
      let clacks = 0;
      const last = beam.samples.length - 1;
      for (const s of tableSlabs) {
        const p = s.group.position;
        let best = Infinity;
        let bestI = 0;
        beam.samples.forEach((q, i) => {
          if (q.y > 0.9) return;
          const d = Math.min(Math.hypot(p.x - q.x, p.z - q.z), Math.hypot(p.x + q.x, p.z - q.z));
          if (d < best) {
            best = d;
            bestI = i;
          }
        });
        if (best > 1.05) continue;
        const delay = (bestI / last) * DRAW;
        fx.jolt(s.group, { height: 0.12 + 0.14 * (1 - best), tilt: 0.32, duration: 0.45, delay });
        fx.burst({
          count: 14,
          at: [p.x, 0.16, p.z],
          spread: [0.4, 0.02, 0.6],
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1, 3] },
          life: [0.2, 0.45],
          size: [0.02, 0.04],
          color: [OMEGA, FIRE_GOLD],
          gravity: 6,
          drag: 2,
          shape: 'spark',
          stretch: 0.04,
          hot: 0.7,
          intensity: 2.4,
          delay,
        });
        if (clacks < 3) {
          fx.sfx('card_place', { volume: 0.26, rate: 0.85 + Math.random() * 0.3, delay: delay + 0.03 });
          clacks++;
        }
      }
    }, [], T_FIRE);
    tl.fromTo(beam.head, { value: 0 }, { value: 1, duration: DRAW, ease: 'none', immediateRender: false }, T_FIRE);
    tl.fromTo(beam.inten, { value: 0 }, { value: 5.5, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_FIRE);
    tl.fromTo(beam.headInten, { value: 0 }, { value: 4.5, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_FIRE);
    tl.to(halos.inten, { value: 7, duration: 0.04 }, T_FIRE);
    tl.to(halos.inten, { value: 3.2, duration: 0.4, ease: 'power1.out' }, T_FIRE + 0.06);
    c.shot(T_S5, WIDE_A, { to: WIDE_B, hold: T_CONV - T_S5, ease: 'power2.out', roll: -0.05, rollTo: 0 });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.45, rate: 0.7 }), [], T_S5);
    // the climb round the pedestal, in slow motion
    c.ramp(T_FIRE + 0.36, 0.3, { in: 0.05, hold: 0.15, out: 0.08 });

    // S6 — STRIKE: the Ω brand, then the slab rises out of the cinders
    c.shot(T_CONV, BRAND_A, { to: BRAND_B, hold: T_RISE - T_CONV, ease: 'expo.out' });
    c.move(T_RISE, RISE_POSE, T_S7 - T_RISE + 0.05, 'power2.inOut');
    c.stamp(T_CONV, { text: 'Ω', font: 'serif', x: 0.5, y: 0.46, size: 0.62, color: '#FF2A12', enter: 'slam', hold: 0.07, out: 0.1, blend: 'screen' });
    tl.call(() => {
      follow = false;
      fx.hitStop(0.09, 0.05);
      fx.sfx('mythic_explosion', { volume: 0.6, rate: 0.82 });
      fx.sfx('vfx_impact', { volume: 0.7, rate: 0.72 });
      fx.flash('#FF6A3C', 0.1, 0.14);
      fx.shake(0.75);
      fx.fov(-4);
      fx.post('chroma', 0.014, 0.03);
      fx.edgeGlow(OMEGA, 0.32, 0.05);
      fx.haze(OMEGA, 0.6, 1.0);
      fx.pedestalGlow(OMEGA, 4.5, 0.03);
      fx.pedestalKick(34, 1.8);
      fx.key({ color: OMEGA, intensity: 1.4, angle: 0.3, duration: 0.04 });
      fx.light([disc.x, disc.y + 0.6, disc.z + 0.3], { color: OMEGA, intensity: 22, distance: 10, duration: 0.6 });
      fx.shockwave(disc, { color: OMEGA, radius: 2.6, duration: 0.5, facing: 'y', intensity: 3.4, thickness: 0.07 });
      fx.shockwave([disc.x, 0.06, disc.z], { color: FIRE, radius: 7.5, duration: 0.85, facing: 'y', intensity: 1.5, thickness: 0.03, delay: 0.03 });
      fx.shock(disc, { strength: 0.03, duration: 0.5, radius: 0.75 });
      fx.burst({
        count: 70,
        at: disc,
        spread: 0.08,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [3, 8] },
        life: [0.25, 0.6],
        size: [0.025, 0.05],
        color: [OMEGA, WHITE_HOT, FIRE_GOLD],
        gravity: 7,
        drag: 2,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.9,
        intensity: 3.2,
      });
    }, [], T_CONV);
    // the beams spend themselves into the brand at once: lingering at full power this close to the lens they
    // bloomed the whole strike frame into a pink wash and hid the Ω being drawn
    tl.to(beam.inten, { value: 2.6, duration: 0.02 }, T_CONV);
    tl.to(beam.tail, { value: 1.02, duration: 0.16, ease: 'power2.in' }, T_CONV + 0.02);
    tl.to(beam.headInten, { value: 0, duration: 0.07, ease: 'power1.out' }, T_CONV + 0.01);
    tl.to(beam.inten, { value: 0, duration: 0.09, ease: 'power1.out' }, T_CONV + 0.03);
    tl.set(glyph.inten, { value: 4.5 }, T_CONV);
    tl.set(glyph.heat, { value: 2.3 }, T_CONV);
    tl.fromTo(glyph.draw, { value: 0 }, { value: 1.12, duration: BRAND_DRAW, ease: 'power2.out', immediateRender: false }, T_CONV);
    tl.to(glyph.heat, { value: 1.0, duration: 0.55, ease: 'power2.out' }, T_CONV + 0.12);
    tl.fromTo(glyph.ring, { value: 0 }, { value: 3, duration: 0.03, immediateRender: false }, T_CONV);
    tl.to(glyph.ring, { value: 0, duration: 0.45, ease: 'power2.in' }, T_CONV + 0.05);
    tl.to(halos.inten, { value: 2.2, duration: 0.3, ease: 'power1.out' }, T_CONV);
    // sparks ride the burning front down both halves of the Ω
    for (const t of [0.03, 0.07, 0.11, 0.15, 0.2]) {
      tl.call(() => {
        const k = 1 - t / BRAND_DRAW;
        omegaPoint(1.12 * (1 - k * k), v2);
        for (const sx of [-1, 1]) {
          fx.burst({
            count: 10,
            at: glyphWorld(sx * v2.x, v2.y, tmp),
            spread: 0.02,
            velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.8, 2.6] },
            life: [0.15, 0.35],
            size: [0.018, 0.034],
            color: [WHITE_HOT, FIRE_GOLD, OMEGA],
            gravity: 5,
            drag: 2,
            shape: 'spark',
            stretch: 0.04,
            hot: 1,
            intensity: 3,
          });
        }
        if (t === 0.07) fx.sfx('vfx_flame', { volume: 0.4, rate: 1.1 });
      }, [], T_CONV + t);
    }

    // the slab rises out of the cinders
    reveal(ctx, tl, T_RISE);
    enterFrom(ctx, tl, T_RISE, { offset: [0, -1.95, 0], rot: [-0.35, 0, 0], duration: RISE_DUR, ease: 'power3.out' });
    rattle(ctx, tl, T_RISE + 0.04, 0.018, 0.42, 9);
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.6, rate: 0.7 });
      fx.sfx('card_whoosh', { volume: 0.35, rate: 0.55 });
      fx.haze(FIRE, 0.8, 1.2);
      fx.pedestalGlow(FIRE, 3, 0.35);
      fx.key({ color: mixHex(WARM, OMEGA, 0.42), intensity: 0.9, angle: 0.24, duration: 0.45 });
      fx.post('saturation', 0.95, 0.5);
      fx.post('chroma', 0, 0.3);
      fx.edgeGlow(FIRE, 0.22, 0.4);
      fx.light([disc.x, disc.y + 0.4, disc.z + 0.5], { color: FIRE, intensity: 14, distance: 7, attack: 0.08, duration: 0.8 });
      slab.pulse(3.2, 0.7);
      fx.burst({
        count: 24,
        at: disc,
        ring: { radius: [0.1, 0.7] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.5, 1.4], radial: [0.2, 0.6] },
        life: [0.8, 1.4],
        size: [0.3, 0.6],
        endScale: 2.4,
        color: CINDER,
        gravity: -0.2,
        drag: 1.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.45, 0.65],
      });
      fx.burst({
        count: 60,
        at: disc,
        ring: { radius: [0.05, 0.6] },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.2, 3.4] },
        life: [0.6, 1.2],
        size: [0.018, 0.04],
        color: [FIRE, FIRE_GOLD, OMEGA, WHITE_HOT],
        gravity: -0.3,
        drag: 1.1,
        shape: 'ember',
        intensity: [2, 3.2],
      });
      fx.stream({
        count: 1,
        rate: 80,
        duration: 0.5,
        at: disc,
        ring: { radius: [0.1, 0.55] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.8, 2.2] },
        life: [0.5, 1.0],
        size: [0.015, 0.032],
        color: [FIRE, FIRE_GOLD, OMEGA],
        gravity: -0.5,
        drag: 1,
        shape: 'ember',
        intensity: [1.8, 2.8],
      });
    }, [], T_RISE);

    // the table is lifted off its wells: every slab turns its face to the new god…
    const SLAB_LIFT = 0.5;
    const SLAB_TILT = 0.4;
    const up = new THREE.Vector3(0, 1, 0);
    const bowers = tableSlabs.map((s, i) => {
      const g = s.group;
      const p0 = g.position.clone();
      const q0 = g.quaternion.clone();
      const toPed = new THREE.Vector3(pedestalTop.x - p0.x, 0, pedestalTop.z - p0.z).normalize();
      const axis = new THREE.Vector3().crossVectors(up, toPed).normalize();
      const q1 = new THREE.Quaternion().setFromAxisAngle(axis, SLAB_TILT).multiply(q0);
      return { g, p0, q0, q1, lift: SLAB_LIFT * (0.85 + 0.3 * rand(i, 9)), ph: rand(i, 10) * 6.28 };
    });
    const bow = { k: 0, wob: 0 };
    const applyBow = () => {
      for (const b of bowers) {
        b.g.position.copy(b.p0);
        b.g.position.y += b.lift * bow.k + 0.03 * bow.k * Math.sin(bow.wob * 7 + b.ph);
        b.g.quaternion.slerpQuaternions(b.q0, b.q1, bow.k);
      }
    };
    fx.onDispose(() => {
      for (const b of bowers) {
        b.g.position.copy(b.p0);
        b.g.quaternion.copy(b.q0);
      }
    });
    if (bowers.length) {
      tl.to(bow, { k: 1, wob: 1, duration: 0.6, ease: 'power2.out', onUpdate: applyBow }, T_RISE + 0.1);
      tl.to(bow, { wob: 2.4, duration: T_KNEEL - 0.07 - (T_RISE + 0.7), ease: 'none', onUpdate: applyBow }, T_RISE + 0.7);
      // …and on «È.» everything kneels
      tl.to(bow, { k: 0, duration: 0.07, ease: 'power3.in', onUpdate: applyBow }, T_KNEEL - 0.07);
      tl.call(() => {
        fx.sfx('card_whoosh', { volume: 0.3, rate: 0.6 });
        fx.sfx('mythic_rumble', { volume: 0.3, rate: 1.1 });
      }, [], T_RISE + 0.1);
    }

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S7 — low frontal, the rows floating either side, the eyes above the slab
    c.shot(T_S7, KNEEL_A, { to: KNEEL_B, hold: T_HERO - T_S7 + 0.1, ease: 'sine.inOut' });
    c.move(T_HERO + 0.12, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.caption(T_KNEEL - 0.5, { speaker: 'Darkseid', line: 'Darkseid È.', original: 'DARKSEID IS.', cps: 20, hold: 1.1 });
    tl.to(halos.inten, { value: 3.4, duration: 0.25, ease: 'power2.in' }, T_S7 + 0.05);

    // the slam
    tl.call(() => {
      fx.sfx('vfx_impact', { volume: 0.62, rate: 0.5 });
      fx.sfx('clash_hit', { volume: 0.34, rate: 0.6 });
      fx.sfx('card_place', { volume: 0.4, rate: 0.7 });
      fx.shake(0.4);
      fx.shockwave([disc.x, 0.05, disc.z], { color: OMEGA, radius: 8.5, duration: 0.7, facing: 'y', intensity: 1.4, thickness: 0.025 });
      for (const b of bowers) {
        fx.burst({
          count: 7,
          at: [b.p0.x, 0.08, b.p0.z],
          spread: [0.55, 0.02, 0.85],
          velocity: { dir: [0, 1, 0], cone: 1.3, speed: [0.3, 0.9] },
          life: [0.5, 0.9],
          size: [0.14, 0.28],
          endScale: 2.2,
          color: CINDER,
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.35, 0.55],
        });
      }
    }, [], T_KNEEL);
    squash(ctx, tl, T_KNEEL, 0.04, 0.3);
    tl.to(glyph.heat, { value: 1.8, duration: 0.05 }, T_KNEEL);
    tl.to(halos.inten, { value: 6, duration: 0.05, ease: 'power2.out' }, T_KNEEL);
    tl.to(halos.inten, { value: 2.6, duration: 0.4, ease: 'power1.out' }, T_KNEEL + 0.06);
    c.heroFrame(T_HERO, { color: OMEGA, flare: false });
    c.flare(T_HERO, [ctx.rest.position.x, pedestalTop.y + 0.34, ctx.rest.position.z + 0.35], { color: '#FFB08A', width: 8, in: 0.05, out: 0.9, peak: 0.95 });
    tl.call(() => {
      fx.ambience(0.16, 0.4);
      fx.edgeGlow(OMEGA, 0.14, 0.4);
      // the brand keeps cooling after the cut (scope tweens live until the director disposes the scope)
      fx.tween(glyph.heat, { value: 0.25, duration: 1.5, ease: 'power1.out', delay: 0.12 });
      fx.tween(glyph.inten, { value: 0, duration: 1.55, ease: 'power2.in', delay: 0.1 });
    }, [], T_HERO + 0.02);

    // a last red glint in the slab's own eyes
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [SLAB_EYE_L, SLAB_EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, eyeP);
        fx.burst({ count: 1, at: eyeP, life: 0.3, size: 0.14, endScale: 0.2, color: '#FF6A4A', shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: eyeP, life: 0.24, size: 0.05, endScale: 2.4, color: OMEGA, shape: 'ring', intensity: 2 });
      }
      portraitPoint(ctx, (SLAB_EYE_L[0] + SLAB_EYE_R[0]) / 2, SLAB_EYE_L[1], 0.11, eyeP);
      fx.slash(eyeP, { color: OMEGA, angle: 0, length: 0.5, width: 0.01, duration: 0.22, intensity: 3, facing: 'camera' });
      fx.sfx('vfx_shadow', { volume: 0.3, rate: 0.55 });
    }, [], T_GLINT);

    // the giant's eyes close, he sinks back into the dark; the pits die
    tl.to(halos.inten, { value: 0, duration: 0.28, ease: 'power1.in' }, T_CLOSE);
    tl.to(giant.eyes, { value: 0, duration: 0.3, ease: 'power1.in' }, T_CLOSE);
    tl.to(giant.fire, { value: 0, duration: 0.4 }, T_CLOSE);
    tl.to(giant.reveal, { value: 0, duration: 0.5, ease: 'power2.in' }, T_CLOSE + 0.05);
    tl.set(giant.mesh, { visible: false }, T_CLOSE + 0.56);
    tl.to(pitLevel, { value: 0, duration: 0.5, ease: 'power1.in' }, T_CLOSE + 0.1);

    settle(ctx, tl, T_SETTLE, SETTLE_DUR);
    tl.to({}, { duration: T_END - (T_SETTLE + SETTLE_DUR) }, '>');
  },
};

export default omegaSanction;
