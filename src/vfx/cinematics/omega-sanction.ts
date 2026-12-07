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
  length,
  normalize,
  smoothstep,
  sin,
  atan,
  sign,
  select,
  mix,
  time,
  mx_noise_float,
  attribute,
  normalLocal,
  positionLocal,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { PEDESTAL } from '../../engine/layout';
import { reveal, enterFrom, settle, rattle, squash, mixHex } from '../choreo';

/**
 * SANZIONE OMEGA — Darkseid (Justice League). ~2.62 s (+0.45 s director prelude).
 *
 * 0.00  THE ROOM GOES OUT. Near-black, a deep sub rumble, ash sifting down through the dark.
 *       Behind the table, a colossal idol of carved stone (an original archaic monolith-mask:
 *       stepped crown, lintel brow, slot eyes, an Ω cut into its forehead) is only a darker
 *       shape against the dark.
 * 0.08  Apokolips fire pits gutter alight at the table edges, one by one (back edge inside-out,
 *       then the front corners): coal glows, ragged flames, embers. Their orange light crawls
 *       up the idol from below; fire seeps through the cracks in its stone.
 * 0.52  THE EYES OPEN. Two red slots split open across the face, red motes are sucked into
 *       them, their light spills on the lintel and the cheek planes; the forehead Ω smoulders.
 *       Snap push-in on the gaze while the eyes charge.
 * 0.86  OMEGA SANCTION (character SFX). Two red beams leave the eyes and NEVER go straight:
 *       the camera whips up and back to a table-wide shot as they arc over the back edge, dive
 *       to the panels, wrap round the outer slots and slalom between the placed slabs (each
 *       slab jumps and sheds sparks as a beam skims it, a red light racing with each head),
 *       hook round the front of the pedestal, climb it in a mirrored twist like the two arms of
 *       an Ω and meet above it…
 * 1.42  …STRIKE. Both beams dive into the disc as one: hit-stop, white-red flash, shock rings
 *       across the table, the camera whips down onto the pedestal while an Ω brands itself into
 *       the disc from the top of its arc down to its feet, white-hot, sparks at the burning
 *       front; the beams drain into the brand.
 * 1.66  The slab rises OUT OF THE CINDERS: up through the disc, from lying back to upright,
 *       trembling with power, in a billow of ash and torn embers, while the camera cranes back
 *       to the hero framing, the idol's eyes burning above it.
 * 2.20  "Darkseid È." A last flare of the eyes, then they close; the fire pits die, the idol
 *       sinks back into the dark, a red ring on the disc, the slab locks.
 * 2.36  Settle (2.52), hold to 2.62. The Ω brand keeps cooling after the cut.
 */

type FU = THREE.UniformNode<'float', number>;
type V2N = THREE.Node<'vec2'>;
type V3N = THREE.Node<'vec3'>;

/* ── palette — Darkseid's roster pair (#37474F slate, #D32F2F red) pushed to Apokolips extremes.
   Bright reds keep their blue channel near zero, so they never bloom into pink. ───────────────── */
const STONE = mixHex('#37474F', '#6A6560', 0.55);
const RAKE = '#8C96A3';
const OMEGA = '#FF1505';
const OMEGA_DEEP = '#A50D04';
const FIRE = '#FF6A12';
const FIRE_GOLD = '#FFA63C';
const WHITE_HOT = '#FFE4C8';
const KEY_DARK = '#5A0A05';
const WARM = '#FFE9CF';
const ASH = ['#6E6660', '#867B71', '#55504A'] as const;
const CINDER = ['#6E5D50', '#544941'] as const;

/* ── camera ─────────────────────────────────────────────────────────────────────────────── */
/** Low, looking up past the pedestal at the idol. */
const OMEN: CameraPose = { position: [0, 1.1, 6.2], target: [0, 2.7, -3.5], fov: 48 };
/** Snap push-in on the opening eyes. */
const GAZE: CameraPose = { position: [0, 1.35, 5.3], target: [0, 3.0, -3.5], fov: 44 };
/** High and wide: the idol's eyes at the top of frame, the whole slalom below. */
const WIDE: CameraPose = { position: [0, 7.2, 8.6], target: [0, 0.5, -1.2], fov: 54 };
/** Down onto the disc for the brand. */
const BRAND: CameraPose = { position: [0, 2.5, 2.9], target: [0, 0.45, -0.55], fov: 46 };
/** Hero framing: the slab centred, the idol's eyes above it. */
const HERO: CameraPose = { position: [0, 2.3, 4.75], target: [0, 1.45, -0.55], fov: 42 };

/* ── beats (timeline seconds; the director's prelude runs before 0) ────────────────────────── */
const T_VIS = 0.04;
const PIT_T = [0.08, 0.12, 0.19, 0.24, 0.3, 0.34] as const;
const T_EYES = 0.52;
const T_FIRE = 0.86;
const T_WHIP = 0.92;
const DRAW = 0.56;
const T_CONV = T_FIRE + DRAW;
const BRAND_DRAW = 0.24;
const T_RISE = 1.66;
const RISE_DUR = 0.64;
const T_LOCK = 2.2;
const T_SETTLE = 2.36;
const SETTLE_DUR = 0.16;
const T_END = 2.62;

/* ── the idol (idol-local world units: x right, y up, z towards the table) ─────────────────── */
const IDOL_POS = new THREE.Vector3(0, 3.0, -6.0);
/** Design units → world. */
const IDOL_S = 1.25;
const IDOL_DEPTH = 1.1;
const IDOL_W = 11;
const IDOL_H = 12;
const IDOL_SEG_X = 180;
const IDOL_SEG_Y = 196;
const EYE_X = 1.05 * IDOL_S;
const EYE_Y = 0.86 * IDOL_S;
/** Angry slant: the inner end of each slot sits lower. */
const EYE_SLANT = 0.15;
/** Where the eye light spills from (in front of the slot floor). */
const EYE_Z = 0.75;
const SIGIL_Y = 2.42 * IDOL_S;
const SIGIL_SCALE = 0.6 * IDOL_S;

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

/* ── fire pits at the table edges (x, z), lit in this order ─────────────────────────────── */
const PITS: readonly (readonly [number, number])[] = [
  [-2.3, -3.12],
  [2.3, -3.12],
  [-5.7, -3.12],
  [5.7, -3.12],
  [-8.0, 2.5],
  [8.0, 2.5],
];

/* ── the left beam's path (the right one is its mirror) ─────────────────────────────────── */
const DISC_Y = PEDESTAL.discTopY + 0.01;
const PATH_L: readonly (readonly [number, number, number])[] = [
  [-EYE_X, IDOL_POS.y + EYE_Y, IDOL_POS.z + EYE_Z + 0.05],
  [-1.95, 3.7, -4.45],
  [-3.6, 2.45, -3.85],
  [-5.6, 1.05, -3.1],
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
   CPU helpers (idol relief, Ω geometry)
   ════════════════════════════════════════════════════════════════════════════════════════ */

const ss = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function sdBox(x: number, y: number, hx: number, hy: number, r: number): number {
  const qx = Math.abs(x) - hx + r;
  const qy = Math.abs(y) - hy + r;
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) - r;
}

function segDist(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const ex = bx - ax;
  const ey = by - ay;
  const h = Math.min(1, Math.max(0, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey)));
  return Math.hypot(px - ax - ex * h, py - ay - ey * h);
}

const hash2 = (x: number, y: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
};

/** Smooth value noise, 0..1. */
function vnoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const tx = x - ix;
  const ty = y - iy;
  const ux = tx * tx * (3 - 2 * tx);
  const uy = ty * ty * (3 - 2 * ty);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/** Distance to the Ω stroke centreline (glyph units). */
function omegaDist(px: number, py: number): number {
  const qx = Math.abs(px);
  const dy = py - OM_CY;
  const phi = Math.atan2(qx, dy);
  const dArc = phi < OM_PHI ? Math.abs(Math.hypot(qx, dy) - OM_R) : Math.hypot(qx - OM_EX, py - OM_EY);
  return Math.min(dArc, segDist(qx, py, OM_EX, OM_EY, OM_FX, OM_FY), segDist(qx, py, OM_FX, OM_FY, OM_GX, OM_GY));
}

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

/** Fissures in the idol's stone (design units, polylines as flat x, y lists). */
const CRACKS: readonly (readonly number[])[] = [
  [-2.85, 2.95, -2.55, 2.4, -2.7, 1.9, -2.3, 1.25],
  [2.25, -2.1, 2.75, -1.45, 2.55, -0.7, 2.9, 0.1],
  [0.95, 3.3, 1.2, 3.75, 1.05, 4.3],
  [-1.7, -2.05, -2.05, -2.55, -1.8, -3.2],
  [-0.65, -3.4, -0.4, -2.95],
];

function crackDist(x: number, y: number): number {
  let d = Infinity;
  for (const c of CRACKS) {
    for (let i = 0; i + 3 < c.length; i += 2) d = Math.min(d, segDist(x, y, c[i]!, c[i + 1]!, c[i + 2]!, c[i + 3]!));
  }
  return d;
}

const RELIEF = { h: 0, mask: 0, crack: 0 };

/**
 * Height field of the idol (design units in, height out): a monolith mask with a two-step
 * ziggurat crown, a gabled face between two receding side plates, a lintel brow dipping to a
 * frown, slanted eye slots, a tapering nose pier, cheek facets, a level mouth cut, a jaw block,
 * stone courses, fissures and grain. Broad shoulders sink below the table line.
 */
function relief(X: number, Y: number): void {
  const ax = Math.abs(X);
  const dBody = sdBox(X, Y + 0.1, 3.05, 3.5, 0.5);
  const dStep1 = sdBox(X, Y - 3.62, 2.25, 0.34, 0.12);
  const dStep2 = sdBox(X, Y - 4.22, 1.35, 0.3, 0.1);
  const dSh = sdBox(X, Y + 4.55, 4.3, 1.25, 0.6);
  const dOut = Math.min(dBody, dStep1, dStep2, dSh);
  RELIEF.mask = ss(0.05, -0.05, dOut);
  const inBody = ss(0.02, -0.35, dBody);
  let h = Math.max(inBody * (0.86 - 0.1 * ax), ss(0.02, -0.12, dStep1) * 0.6, ss(0.02, -0.1, dStep2) * 0.42, ss(0.02, -0.4, dSh) * 0.34);
  // side plates recede behind a deep vertical cut
  h -= inBody * (0.07 * ss(2.38, 2.58, ax) + 0.12 * ss(0.06, 0.0, Math.abs(ax - 2.45)));
  const face = inBody * ss(0.05, -0.05, sdBox(X, Y + 0.45, 2.4, 2.9, 0.6));
  // stone courses outside the face (the idol is stacked from blocks)
  const cy = (Y - 0.3) / 0.92;
  const course = cy - Math.floor(cy);
  h -= 0.05 * inBody * (1 - face) * ss(0.04, 0.0, Math.min(course, 1 - course) * 0.92);
  // lintel brow, dipping towards the centre
  const yb = 1.5 + 0.14 * Math.min(ax, 1.9);
  const brow = 0.44 * ss(0.33, 0.25, Math.abs(Y - yb)) * ss(2.3, 2.15, ax);
  // slanted eye slots with a bevelled lip
  const slot = sdBox(ax - 1.05, Y - 0.86 - EYE_SLANT * (ax - 1.05), 0.62, 0.21, 0.1);
  const eyes = -0.52 * ss(0.03, -0.06, slot) - 0.07 * ss(0.16, 0.0, slot) * ss(-0.01, 0.01, slot);
  // tapering nose pier
  const nw = 0.25 + 0.13 * ss(1.1, -0.6, Y);
  const nose = (0.3 + 0.1 * ss(1.2, -0.7, Y)) * ss(0.03, -0.03, ax - nw) * ss(1.32, 1.2, Y) * ss(-0.78, -0.66, Y);
  // cheek facets tilted up towards the eyes
  const cheek = ss(0.05, -0.05, sdBox(ax - 1.4, Y + 0.32, 0.88, 0.66, 0.28)) * (0.06 + 0.1 * ss(-1.0, 0.35, Y));
  // a long level mouth cut under a ledge
  const mouth = -0.32 * ss(0.02, -0.03, sdBox(X, Y + 1.5, 1.1, 0.075, 0.05)) + 0.09 * ss(0.05, -0.05, sdBox(X, Y + 1.3, 1.22, 0.11, 0.08));
  const chin = 0.18 * ss(0.06, -0.08, sdBox(X, Y + 2.65, 1.35, 0.7, 0.3));
  h += face * (brow + eyes + nose + cheek + mouth + chin);
  // the forehead Ω, cut into the stone (its glow is drawn by the shader)
  const sigil = ss(0.06, 0.025, omegaDist(X / 0.6, (Y - 2.42) / 0.6) * 0.6);
  h -= 0.12 * inBody * sigil;
  RELIEF.crack = ss(0.055, 0.008, crackDist(X, Y)) * RELIEF.mask;
  h -= 0.13 * RELIEF.crack;
  h += RELIEF.mask * (0.06 * vnoise(X * 2.2, Y * 2.2) + 0.03 * vnoise(X * 5.7 + 11, Y * 5.7 + 5) - 0.045);
  RELIEF.h = h;
}

let idolTemplate: THREE.BufferGeometry | null = null;

/** The relief is costly to carve: built once per session, cloned per play. */
function idolGeometry(): THREE.BufferGeometry {
  if (!idolTemplate) {
    const geo = new THREE.PlaneGeometry(IDOL_W, IDOL_H, IDOL_SEG_X, IDOL_SEG_Y);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const n = pos.count;
    const ao = new Float32Array(n);
    const crack = new Float32Array(n);
    const mask = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      relief(pos.getX(i) / IDOL_S, pos.getY(i) / IDOL_S);
      pos.setZ(i, RELIEF.mask > 0.02 ? RELIEF.h * IDOL_DEPTH : 0);
      ao[i] = Math.min(1, Math.max(0.2, 0.28 + 0.8 * RELIEF.h));
      crack[i] = RELIEF.crack;
      mask[i] = RELIEF.mask;
    }
    geo.setAttribute('ao', new THREE.BufferAttribute(ao, 1));
    geo.setAttribute('crack', new THREE.BufferAttribute(crack, 1));
    geo.setAttribute('mask', new THREE.BufferAttribute(mask, 1));
    geo.computeVertexNormals();
    idolTemplate = geo;
  }
  return idolTemplate.clone();
}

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
function fireRamp(T: THREE.Node<'float'>): V3N {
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

/* ── the idol: opaque relief, alpha-tested silhouette (fully discarded until `vis`), lit in the
   shader by a cold rake from above, the fire pits from below and its own eyes ──────────────── */
interface Idol {
  mesh: THREE.Mesh;
  vis: FU;
  fire: FU;
  rake: FU;
  eyes: FU;
  eyeLight: FU;
  open: FU;
  sigil: FU;
}

function makeIdol(fx: FxScope, red: V3N, fireCol: V3N): Idol {
  const vis = uniform(0);
  const fire = uniform(0);
  const rake = uniform(0);
  const eyes = uniform(0);
  const eyeLight = uniform(0);
  const open = uniform(0);
  const sigil = uniform(0);
  const stone = cu(STONE);
  const rakeCol = cu(RAKE);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.FrontSide }));
  mat.alphaTest = 0.5;
  const ao = attribute<'float'>('ao', 'float');
  const crack = attribute<'float'>('crack', 'float');
  const silhouette = attribute<'float'>('mask', 'float');
  const n = normalize(normalLocal);
  const P = positionLocal;
  const ax = abs(P.x);
  const rakeL = max(dot(n, vec3(0.293, 0.838, 0.461)), 0.0).mul(rake);
  const flick = mx_noise_float(vec3(P.x.mul(0.35), time.mul(5.5), 1.7)).mul(0.28).add(0.86);
  const under = smoothstep(6.5, -4.5, P.y);
  const fireL = max(dot(n, vec3(0.0, -0.45, 0.89)), 0.0).mul(under).mul(flick).mul(fire);
  // each eye lights its own half of the face
  const nm = vec3(n.x.mul(sign(P.x)), n.y, n.z);
  const toEye = vec3(EYE_X, EYE_Y, EYE_Z).sub(vec3(ax, P.y, P.z));
  const eyeL = max(dot(nm, normalize(toEye)), 0.0).div(dot(toEye, toEye).mul(0.8).add(1.0)).mul(eyeLight);
  // the slots themselves: a squarish lens whose height is `open`
  const dx = ax.sub(EYE_X);
  const ex = dx.div(0.72);
  const ey = P.y.sub(EYE_Y).sub(dx.mul(EYE_SLANT)).div(open.mul(0.2).add(0.002));
  const ex2 = ex.mul(ex);
  const e = ex2.mul(ex2).add(ey.mul(ey));
  const eyeMask = smoothstep(1.0, 0.3, e);
  const eyeCore = smoothstep(0.3, 0.0, e);
  // forehead Ω (crisp, from the same field as the disc brand)
  const om = omegaField(vec2(P.x, P.y.sub(SIGIL_Y)).div(SIGIL_SCALE));
  const glyph = smoothstep(OM_W, OM_W * 0.4, om.d).add(smoothstep(OM_W * 3.5, OM_W, om.d).mul(0.3));
  const albedo = stone.mul(ao);
  const light = rakeCol
    .mul(rakeL.mul(1.3))
    .add(fireCol.mul(fireL.mul(4.0)))
    .add(red.mul(eyeL.mul(5.0)))
    .add(vec3(0.01, 0.01, 0.012));
  mat.colorNode = albedo
    .mul(light)
    .add(red.mul(eyeMask.mul(eyes)))
    .add(vec3(1.0, 0.82, 0.74).mul(eyeCore.mul(eyes).mul(0.32)))
    .add(fireCol.mul(crack.mul(fire).mul(flick).mul(2.4)))
    .add(red.mul(glyph.mul(sigil)));
  mat.opacityNode = silhouette.mul(vis);
  const mesh = new THREE.Mesh(idolGeometry(), mat);
  mesh.position.copy(IDOL_POS);
  fx.add(mesh);
  return { mesh, vis, fire, rake, eyes, eyeLight, open, sigil };
}

/* ── red anamorphic halos in front of the eyes (bloom + haze) ─────────────────────────────── */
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
  const glow = float(1).sub(d).max(0.0).pow(2.0);
  const streak = smoothstep(0.08, 0.0, abs(q.y)).mul(float(1).sub(abs(q.x)).max(0.0).pow(1.2)).mul(0.7);
  mat.colorNode = red.mul(glow.add(streak)).mul(inten);
  mat.opacityNode = glow.add(streak).min(1.0);
  const mk = (sx: number): THREE.Mesh => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 1.3), mat);
    m.position.set(IDOL_POS.x + sx * EYE_X, IDOL_POS.y + EYE_Y, IDOL_POS.z + EYE_Z + 0.65);
    m.renderOrder = 26;
    m.frustumCulled = false;
    fx.add(m);
    return m;
  };
  return { left: mk(-1), right: mk(1), inten };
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

function makeBeams(fx: FxScope, red: V3N): Beams {
  const curveL = new THREE.CatmullRomCurve3(
    PATH_L.map(([x, y, z]) => new THREE.Vector3(x, y, z)),
    false,
    'centripetal',
  );
  const curveR = new THREE.CatmullRomCurve3(
    PATH_L.map(([x, y, z]) => new THREE.Vector3(-x, y, z)),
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
  const pulse = sin(a.mul(len * 6.0).sub(time.mul(64.0))).mul(0.2).add(0.86);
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

function makeGlyph(fx: FxScope, at: THREE.Vector3, red: V3N, fireCol: V3N): Glyph {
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
  const flick = mx_noise_float(vec3(p.mul(4.0), time.mul(6.0))).mul(0.2).add(0.9);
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
}

function seeded(geo: THREE.BufferGeometry, seed: number): THREE.BufferGeometry {
  geo.setAttribute('seed', new THREE.BufferAttribute(new Float32Array(geo.attributes.position!.count).fill(seed), 1));
  return geo;
}

function makePits(fx: FxScope, level: FU): Pit[] {
  const seed = attribute<'float'>('seed', 'float');

  const glowMat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const coal = mx_noise_float(vec3(q.mul(2.4), time.mul(1.4).add(seed))).mul(0.5).add(0.5);
  const gFlick = mx_noise_float(vec3(seed, time.mul(7.0), 0.3)).mul(0.3).add(0.85);
  const gHeat = float(1).sub(r).max(0.0).pow(1.5).mul(coal.mul(0.6).add(0.5)).mul(gFlick).mul(level);
  glowMat.colorNode = fireRamp(gHeat.min(1.0)).mul(level).mul(2.2);
  glowMat.opacityNode = gHeat.min(1.0);

  const flameMat = additiveMat(fx);
  const x = uv().x.sub(0.5);
  const y = uv().y;
  const n1 = mx_noise_float(vec3(x.mul(3.0), y.mul(2.2).sub(time.mul(3.3)), seed));
  const n2 = mx_noise_float(vec3(x.mul(7.0), y.mul(4.6).sub(time.mul(5.6)), seed.add(3.1)));
  const sway = x.add(n1.mul(0.17).mul(y));
  const w = float(1).sub(y).pow(0.75).mul(0.34).mul(n2.mul(0.3).add(0.85)).add(0.004);
  const body = smoothstep(w, w.mul(0.2), abs(sway)).mul(smoothstep(0.0, 0.08, y));
  const fHeat = body.mul(float(1).sub(y).pow(0.85)).mul(1.3);
  flameMat.colorNode = fireRamp(fHeat.min(1.0)).mul(level).mul(2.6);
  flameMat.opacityNode = body.mul(float(1).sub(y.mul(0.8))).mul(level).min(1.0);

  return PITS.map(([px, pz], i) => {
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
    return { group, flame, x: px, z: pz };
  });
}

/* ════════════════════════════════════════════════════════════════════════════════════════ */

const omegaSanction: CinematicDef = {
  id: 'omega-sanction',
  title: 'SANZIONE OMEGA',
  subtitle: 'Darkseid — Darkseid È. Il resto si inginocchia.',
  owner: 'darkseid',
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, tableSlabs } = ctx;
    const laserKey = character.vfx.sfxKey || 'mythic_laser';
    const red = cu(OMEGA);
    const fireCol = cu(FIRE);
    const disc = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z);
    const tmp = new THREE.Vector3();
    const v2 = new THREE.Vector2();
    const glyphWorld = (gx: number, gy: number, out: THREE.Vector3): THREE.Vector3 =>
      out.set(pedestalTop.x + gx * GLYPH_HALF, pedestalTop.y + 0.03, pedestalTop.z - gy * GLYPH_HALF);

    const idol = makeIdol(fx, red, fireCol);
    const halos = makeEyeHalos(fx, red);
    const pitLevel = uniform(1);
    const pits = makePits(fx, pitLevel);
    const beam = makeBeams(fx, red);
    const glyph = makeGlyph(fx, new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.006, pedestalTop.z), red, fireCol);

    // one hook: billboards, beam heads on their curves, the heads' lights riding along
    let follow = false;
    let lightL: THREE.PointLight | null = null;
    let lightR: THREE.PointLight | null = null;
    fx.onUpdate(() => {
      const cam = fx.camera;
      for (const pit of pits) pit.flame.rotation.y = Math.atan2(cam.position.x - pit.x, cam.position.z - pit.z);
      const u = Math.min(1, Math.max(0, beam.head.value));
      beam.curveL.getPointAt(u, beam.headL.position);
      beam.curveR.getPointAt(u, beam.headR.position);
      beam.headL.quaternion.copy(cam.quaternion);
      beam.headR.quaternion.copy(cam.quaternion);
      halos.left.quaternion.copy(cam.quaternion);
      halos.right.quaternion.copy(cam.quaternion);
      if (follow) {
        if (lightL) lightL.position.copy(beam.headL.position);
        if (lightR) lightR.position.copy(beam.headR.position);
      }
    });

    /* ── BEAT 1 · the room goes out, the idol is a shape in the dark ───────────────────── */
    tl.call(() => {
      fx.ambience(0.04, 0.3);
      fx.key({ color: KEY_DARK, intensity: 0.12, angle: 0.14, duration: 0.3 });
      fx.post('saturation', 0.78, 0.4);
      fx.pedestalGlow(OMEGA_DEEP, 0.5, 0.4);
      fx.sfx('mythic_rumble', { volume: 0.6, rate: 0.72 });
      void fx.cameraTo(OMEN, { duration: 0.6, ease: 'power2.inOut' });
      // the pits behind the pedestal back-light it (and the idol's foot)
      fx.light([0, 0.9, -3.3], { color: FIRE, intensity: 7, distance: 9, attack: 0.4, duration: 2.0, ease: 'power1.in' });
      fx.burst({
        count: 80,
        at: [0, 4.2, -1.6],
        spread: [7.5, 2.2, 3.2],
        velocity: { dir: [0.12, -1, 0.05], cone: 0.5, speed: [0.12, 0.4] },
        life: [2.2, 2.9],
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
    tl.set(idol.vis, { value: 1 }, T_VIS);
    tl.to(idol.fire, { value: 1, duration: 0.5, ease: 'power2.in' }, 0.06);
    tl.to(idol.rake, { value: 0.35, duration: 0.6, ease: 'power1.inOut' }, 0.1);

    /* ── BEAT 2 · Apokolips fire pits gutter alight ────────────────────────────────────── */
    pits.forEach((pit, i) => {
      const t = PIT_T[i] ?? 0.3;
      tl.to(pit.group.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'back.out(2.2)' }, t);
      tl.call(() => {
        fx.burst({
          count: 16,
          at: [pit.x, 0.12, pit.z],
          spread: [0.25, 0.05, 0.25],
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.2, 3] },
          life: [0.4, 0.9],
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
          duration: T_LOCK + 0.2 - t,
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
      }, [], t);
    });
    tl.call(() => fx.sfx('vfx_flame', { volume: 0.5, rate: 0.78 }), [], PIT_T[0]);
    tl.call(() => fx.sfx('vfx_flame', { volume: 0.32, rate: 0.92 }), [], PIT_T[3]);

    /* ── BEAT 3 · the eyes open ────────────────────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.75, rate: 0.82 });
      fx.sfx('vfx_shadow', { volume: 0.45, rate: 0.7 });
      fx.edgeGlow(OMEGA, 0.36, 0.25);
      fx.haze(OMEGA, 0.7, 1.3);
      fx.flash(OMEGA, 0.1, 0.3);
      fx.shake(0.16);
      fx.pedestalGlow(OMEGA, 1.4, 0.25);
      fx.key({ color: OMEGA_DEEP, intensity: 0.22, duration: 0.25 });
      void fx.cameraTo(GAZE, { duration: 0.36, ease: 'power3.out' });
      // red motes sucked into the slots
      for (const sx of [-1, 1]) {
        tmp.set(IDOL_POS.x + sx * EYE_X, IDOL_POS.y + EYE_Y, IDOL_POS.z + EYE_Z + 0.25);
        fx.burst({
          count: 26,
          at: tmp,
          ring: { radius: [0.9, 1.8], axis: 'z' },
          velocity: { radial: [-3.2, -2.0] },
          life: [0.28, 0.36],
          size: [0.03, 0.06],
          color: [OMEGA, WHITE_HOT],
          drag: 0.2,
          shape: 'spark',
          stretch: 0.05,
          intensity: 2.6,
        });
      }
    }, [], T_EYES);
    tl.to(idol.open, { value: 1, duration: 0.18, ease: 'power3.out' }, T_EYES);
    tl.fromTo(idol.eyes, { value: 0 }, { value: 9, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_EYES);
    tl.to(idol.eyes, { value: 5, duration: 0.14, ease: 'power1.out' }, T_EYES + 0.08);
    tl.to(idol.eyes, { value: 11, duration: T_FIRE - T_EYES - 0.22, ease: 'power2.in' }, T_EYES + 0.22);
    tl.to(idol.eyeLight, { value: 1.3, duration: 0.2, ease: 'power2.out' }, T_EYES);
    tl.to(halos.inten, { value: 2.2, duration: 0.18, ease: 'power2.out' }, T_EYES);
    tl.to(halos.inten, { value: 4, duration: T_FIRE - T_EYES - 0.2, ease: 'power2.in' }, T_EYES + 0.2);
    tl.to(idol.sigil, { value: 1.5, duration: 0.24, ease: 'power1.out' }, T_EYES);

    /* ── BEAT 4 · OMEGA SANCTION: two beams that never go straight ─────────────────────── */
    tl.call(() => {
      fx.sfx(laserKey, { volume: 1 });
      fx.sfx(laserKey, { volume: 0.42, rate: 0.8, delay: 0.05 });
      fx.flash(OMEGA, 0.28, 0.22);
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
        fx.jolt(s.group, { height: 0.12 + 0.14 * (1 - best), tilt: 0.32, duration: 0.5, delay });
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
          fx.sfx('card_place', { volume: 0.28, rate: 0.85 + Math.random() * 0.3, delay: delay + 0.03 });
          clacks++;
        }
      }
    }, [], T_FIRE);
    tl.fromTo(beam.head, { value: 0 }, { value: 1, duration: DRAW, ease: 'none', immediateRender: false }, T_FIRE);
    tl.fromTo(beam.inten, { value: 0 }, { value: 5.5, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_FIRE);
    tl.fromTo(beam.headInten, { value: 0 }, { value: 4.5, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_FIRE);
    tl.to(idol.eyes, { value: 13, duration: 0.04 }, T_FIRE);
    tl.to(idol.eyes, { value: 8, duration: 0.4, ease: 'power1.out' }, T_FIRE + 0.06);
    tl.to(idol.sigil, { value: 5, duration: 0.04 }, T_FIRE);
    tl.to(idol.sigil, { value: 2, duration: 0.4, ease: 'power1.out' }, T_FIRE + 0.08);
    tl.call(() => {
      void fx.cameraTo(WIDE, { duration: 0.28, ease: 'expo.out' });
      fx.fov(5);
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.7 });
    }, [], T_WHIP);

    /* ── BEAT 5 · convergence: the Ω brand ─────────────────────────────────────────────── */
    tl.call(() => {
      follow = false;
      fx.hitStop(0.09, 0.05);
      fx.sfx('mythic_explosion', { volume: 0.6, rate: 0.82 });
      fx.sfx('vfx_impact', { volume: 0.7, rate: 0.72 });
      fx.flash('#FFD2C0', 0.4, 0.22);
      fx.shake(0.75);
      fx.fov(-4);
      fx.post('chroma', 0.014, 0.03);
      fx.edgeGlow(OMEGA, 0.6, 0.05);
      fx.haze(OMEGA, 1.4, 1.1);
      fx.pedestalGlow(OMEGA, 7, 0.03);
      fx.pedestalKick(34, 1.8);
      fx.key({ color: OMEGA, intensity: 1.9, angle: 0.32, duration: 0.04 });
      fx.light([disc.x, disc.y + 0.6, disc.z + 0.3], { color: OMEGA, intensity: 46, distance: 10, duration: 0.65 });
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
      void fx.cameraTo(BRAND, { duration: 0.22, ease: 'expo.out' });
    }, [], T_CONV);
    tl.to(beam.inten, { value: 9, duration: 0.02 }, T_CONV);
    tl.to(beam.tail, { value: 1.02, duration: 0.3, ease: 'power2.in' }, T_CONV + 0.02);
    tl.to(beam.headInten, { value: 0, duration: 0.14, ease: 'power1.in' }, T_CONV + 0.01);
    tl.to(beam.inten, { value: 0, duration: 0.12, ease: 'power1.in' }, T_CONV + 0.26);
    tl.set(glyph.inten, { value: 4.5 }, T_CONV);
    tl.set(glyph.heat, { value: 2.3 }, T_CONV);
    tl.fromTo(glyph.draw, { value: 0 }, { value: 1.12, duration: BRAND_DRAW, ease: 'power2.out', immediateRender: false }, T_CONV);
    tl.to(glyph.heat, { value: 1.0, duration: 0.55, ease: 'power2.out' }, T_CONV + 0.12);
    tl.fromTo(glyph.ring, { value: 0 }, { value: 3, duration: 0.03, immediateRender: false }, T_CONV);
    tl.to(glyph.ring, { value: 0, duration: 0.45, ease: 'power2.in' }, T_CONV + 0.05);
    tl.to(idol.eyes, { value: 4, duration: 0.3, ease: 'power1.out' }, T_CONV);
    tl.to(idol.sigil, { value: 1.2, duration: 0.3 }, T_CONV);
    tl.to(halos.inten, { value: 1.4, duration: 0.3 }, T_CONV);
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

    /* ── BEAT 6 · the slab rises out of the cinders ────────────────────────────────────── */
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
      void fx.cameraTo(HERO, { duration: 0.85, ease: 'power2.inOut' });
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
    tl.to(idol.eyes, { value: 3.2, duration: 0.4 }, T_RISE);
    tl.to(halos.inten, { value: 1.0, duration: 0.4 }, T_RISE);

    /* ── BEAT 7 · "Darkseid È." — the eyes close, the dark takes the idol back ─────────── */
    tl.call(() => {
      fx.sfx('vfx_impact', { volume: 0.38, rate: 0.6 });
      fx.shake(0.14);
      fx.shockwave(disc, { color: OMEGA, radius: 2.0, duration: 0.55, facing: 'y', intensity: 2.2, thickness: 0.04 });
      fx.key({ color: mixHex(WARM, OMEGA, 0.26), intensity: 1.15, angle: 0.26, duration: 0.3 });
      fx.ambience(0.16, 0.4);
      fx.edgeGlow(OMEGA, 0.14, 0.4);
      slab.sweep(0.5, 1.8);
      // the brand keeps cooling after the cut (scope tweens live until the director disposes the scope)
      fx.tween(glyph.heat, { value: 0.25, duration: 1.5, ease: 'power1.out', delay: 0.12 });
      fx.tween(glyph.inten, { value: 0, duration: 1.55, ease: 'power2.in', delay: 0.1 });
    }, [], T_LOCK);
    squash(ctx, tl, T_LOCK, 0.04, 0.3);
    tl.to(glyph.heat, { value: 1.8, duration: 0.05 }, T_LOCK);
    tl.to(idol.eyes, { value: 10, duration: 0.05, ease: 'power2.out' }, T_LOCK);
    tl.to(idol.open, { value: 0, duration: 0.24, ease: 'power2.in' }, T_LOCK + 0.06);
    tl.to(idol.eyes, { value: 0, duration: 0.26, ease: 'power1.in' }, T_LOCK + 0.06);
    tl.to(idol.eyeLight, { value: 0, duration: 0.3 }, T_LOCK + 0.05);
    tl.to(halos.inten, { value: 0, duration: 0.24 }, T_LOCK + 0.06);
    tl.to(idol.fire, { value: 0, duration: 0.38, ease: 'power1.in' }, T_LOCK);
    tl.to(idol.rake, { value: 0, duration: 0.38 }, T_LOCK);
    tl.to(idol.sigil, { value: 0, duration: 0.3 }, T_LOCK);
    tl.to(pitLevel, { value: 0, duration: 0.36, ease: 'power1.in' }, T_LOCK + 0.04);
    // a black silhouette would show once the director lights the room again: drop it while still dark
    tl.set(idol.vis, { value: 0 }, T_END - 0.02);

    settle(ctx, tl, T_SETTLE, SETTLE_DUR);
    tl.to({}, { duration: T_END - (T_SETTLE + SETTLE_DUR) }, '>');
  },
};

export default omegaSanction;
