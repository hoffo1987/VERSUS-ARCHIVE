import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  sin,
  dot,
  exp,
  max,
  sqrt,
  length,
  smoothstep,
  step,
  fract,
  mix,
  atan,
  normalView,
  normalLocal,
  positionLocal,
  positionViewDirection,
  mx_noise_float,
} from 'three/tsl';
import type { CameraPose } from '../../engine/CameraRig';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, mixHex } from '../choreo';
import { cutscene, orbit, SHOT, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  LA FORZA FENICE — Jean Grey (X-Men)                                  ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  The arc of the character in six shots: MARVEL GIRL (telepath, telekinetic) → the fire takes her → PHOENIX →
 *  a flicker of DARK PHOENIX → Jean reins it in → rebirth from the ashes (she dies and comes back: it is her thing).
 *
 *  I · PRESAGIO — la mente
 *  S1 0.00–1.00  OVER P1's ROW, low, drifting in · TELEKINESIS. The vault sinks into a cold magenta dark. A
 *                telepathic wave rings out from the pedestal across the stone (concentric psionic ripples, TSL),
 *                and one by one the slabs already on the table LIFT off their wells, held in the air by a pink
 *                telekinetic aura, turning slowly — Marvel Girl at work, without a sound but a psychic hum.
 *                Caption (X-Men #101, 1976): «Ascoltatemi, X-Men! Non sono più la donna che conoscevate!»
 *                SFX: vfx_aura (low), vfx_cosmic shimmer.
 *  S2 1.00–1.72  CLOSE, LOW on the pedestal disc · THE PYRE. The psionic ripples reverse and collapse into the
 *                disc; the pink motes spiral down into it and CATCH FIRE: a flame the size of a hand, wings folded,
 *                flickers on the disc while the outer ring of the Phoenix sigil kindles. SFX: whoosh in, vfx_flame.
 *
 *  II · MANIFESTAZIONE — il fuoco
 *  S3 1.72–2.92  WIDE, LOW, frontal · «I AM FIRE». The pyre erupts and the firebird climbs out of it; its wings
 *                unfurl across the ENTIRE table (≈12 u of span, feathered trailing edge, white-hot bone) — the
 *                signature wingbeat (mythic_wings) — and JEAN HERSELF appears, enormous, in the haze inside the
 *                span (duotone apparition, ember shadows / gold light, her white Phoenix eyes blazing). One
 *                DOWNSTROKE: the gust slams the levitating slabs back into their wells, ember sheets and burning
 *                feathers shed off the trailing edges.
 *  S4 2.92–3.72  LOW 3/4 under the raptor head, pushing in · THE CRY. The head rears, beak open; fighting-game
 *                CUT-IN on the portrait's face — white eyes, the scream — «FENICE» with fire glinting in the eyes.
 *                Caption: «Sono fuoco e vita incarnati! Io sono FENICE!». SPEED RAMP as the head lunges at the
 *                lens on a neck of fire, then hit-stop: for one heartbeat the fire turns blood-red and black —
 *                DARK PHOENIX (the giant Jean goes crimson, the table quakes).
 *  S5 3.72–4.02  MEDIUM, frontal · THE FOLD. Jean takes the fire back: the crimson cools to gold and white, the
 *                phoenix wraps its wings around itself and dives into the slab's place, shrinking to a white heart.
 *
 *  III · HERO FRAME — la rinascita
 *  S6 4.02–6.00  Hard cut on the rebirth flash to the low hero angle: the slab bursts out of the heart, feathers
 *                of fire fly off it and the Phoenix raptor sigil (her emblem) brands itself into the pedestal disc
 *                from the centre out. HERO FRAME + title at 4.28; the camera rises to the mythic pose through a
 *                slow rain of embers and burning feathers; the brand cools from white to gold-crimson.
 *                settle 5.80 → 6.00.
 *
 *  Source nods: «I am fire and life incarnate! Now and forever — I am PHOENIX!» (X-Men #101) · Marvel Girl's
 *  telekinesis and telepathy · the Phoenix raptor emblem of her costume · the Phoenix Force firebird avatar and
 *  its cry · the Dark Phoenix Saga (crimson fire) · death and rebirth from the ashes.
 *
 *  Sound (sparse; the character theme plays underneath): vfx_aura hum · vfx_cosmic · whoosh · vfx_flame ignition ·
 *  mythic_charge rise · mythic_wings (the signature) · gust + slabs slammed home · inhale · the cry (mythic_wings
 *  pitched up + sword-draw shriek) · mythic_rumble (Dark Phoenix) · fold whoosh · mythic_explosion rebirth ·
 *  rarity_epic chime.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type FN = THREE.Node<'float'>;
type V3N = THREE.Node<'vec3'>;

/* ── palette (orange / gold come from the roster: #FF6F00 / #FFD54F) ─────── */
/** Crimson for additive fire: a touch of green so overlaps burn orange, never pink. */
const CRIMSON = '#B5200E';
const EMBER_RED = '#E0361A';
const WHITE_HOT = '#FFF3D8';
const SMOKE = ['#2A1C15', '#3A2A22'] as const;
const KEY_CRIMSON = '#C42A18';
const KEY_WARM = '#FFE1BA';
/** Psionic pink / magenta (her telepathy — the colour of the portrait's psychic storm). */
const PSI = '#FF4FB0';
const PSI_HOT = '#FFD0EC';
const PSI_DEEP = '#5A1048';
/** Dark Phoenix: the fire gone blood-red over black. */
const DARK_CRIMSON = '#3A0404';
const DARK_ORANGE = '#D2140C';
const DARK_GOLD = '#E8200E';
const DARK_WHITE = '#FF6A48';

/* ── portrait calibration (public/assets/portraits/jean-grey.webp, 640 × 768) ── */
/** Between the eyes / the open mouth: the cut-in frames forehead → chin. */
const FACE_FOCUS: readonly [number, number] = [0.465, 0.318];
/** The two white Phoenix eyes. */
const IMG_EYE_L: readonly [number, number] = [262 / 640, 230 / 768];
const IMG_EYE_R: readonly [number, number] = [330 / 640, 228 / 768];

/* ── beats (timeline seconds; the director adds its prelude before 0) ───── */
const T_TK = 0.12;
const T_PYRE = 1.0;
const T_IGNITE = 1.16;
const T_RISE = 1.72;
const T_UNFURL = 2.02;
const T_BEAT = 2.36;
const T_GUST = 2.48;
const T_CRY_SHOT = 2.92;
const T_REAR = 2.94;
const T_CUTIN = 2.96;
const T_CRY = 3.36;
const T_PEAK = 3.52;
const T_FOLD = 3.72;
const T_INTO = 4.02;
const T_HERO = 4.28;
const T_COOL = 4.44;
const T_SETTLE = 5.8;

/* ── camera ──────────────────────────────────────────────────────────────── */
/** S2 — close and low on the pyre. */
const PYRE_A = orbit({ target: [0, 0.78, -0.55], yaw: 26, pitch: 13, dist: 3.6, fov: 36 });
const PYRE_B = orbit({ target: [0, 0.82, -0.55], yaw: 17, pitch: 10, dist: 3.0, fov: 35 });
/** S3 — wide and low: the wingspan over the whole table, Jean towering behind. */
const WIDE_A: CameraPose = { position: [1.1, 1.3, 10.7], target: [0, 2.75, -1.0], fov: 50 };
const WIDE_B: CameraPose = { position: [0.2, 1.55, 9.5], target: [0, 2.85, -1.0], fov: 49 };
/** S4 — low 3/4 under the raptor head. */
const CRY_A = orbit({ target: [0, 3.65, -0.9], yaw: 19, pitch: -8, dist: 6.6, fov: 44 });
const CRY_B = orbit({ target: [0, 3.7, -0.9], yaw: 12, pitch: -6, dist: 5.6, fov: 43 });
/** S5 — medium frontal, the fold. */
const FOLD_A = orbit({ target: [0, 1.95, -0.6], yaw: -13, pitch: 7, dist: 6.3, fov: 42 });
const FOLD_B = orbit({ target: [0, 1.7, -0.6], yaw: -7, pitch: 6, dist: 5.3, fov: 41 });

/* ── firebird anatomy (bird-local: faces +z, towards the camera) ─────────── */
const BIRD_Y = 2.35;
const BIRD_Z = -0.8;
/** Wing roots (the wing meshes live in this frame). */
const SHOULDER: readonly [number, number, number] = [0, 0.34, -0.04];
const SH_X = 0.26;
const SPAN = 5.85;
const HEAD_REST: readonly [number, number, number] = [0, 1.2, 0.18];
const HEAD_REAR: readonly [number, number, number] = [0, 1.42, -0.2];
/** The lunge aims ~60 % of the way from the bird to the S4 lens (bird-local; the bird has scale 1 there). */
const HEAD_LUNGE: readonly [number, number, number] = [
  (CRY_B.position[0] - 0) * 0.66,
  (CRY_B.position[1] - BIRD_Y) * 0.66 + 0.1,
  (CRY_B.position[2] - BIRD_Z) * 0.66,
];
const HEAD_TUCK: readonly [number, number, number] = [0, 0.85, 0.45];
const NECK_BASE = new THREE.Vector3(0, 0.6, 0.05);
const BEAK_UP_SHUT = Math.PI / 2 + 0.18;
const BEAK_LO_SHUT = Math.PI / 2 + 0.32;
const BEAK_UP_OPEN = Math.PI / 2 - 0.32;
const BEAK_LO_OPEN = Math.PI / 2 + 0.82;

/* wing / plume tessellation */
const NU = 40;
const NV = 12;
const NA = 26;
const WING_FEATHERS = 13;

const UP = new THREE.Vector3(0, 1, 0);
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

interface FirePalette {
  crimson: V3N;
  orange: V3N;
  gold: V3N;
  white: V3N;
}

/** Heat (0..1+) → crimson → orange → gold → white-hot. */
function ramp(h: FN, p: FirePalette): V3N {
  const a = mix(p.crimson, p.orange, smoothstep(0.1, 0.42, h));
  const b = mix(a, p.gold, smoothstep(0.42, 0.74, h));
  return mix(b, p.white, smoothstep(0.8, 1.02, h));
}

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

/* ── dynamic grid (CPU-deformed every frame, no allocation) ──────────────── */
interface Grid {
  mesh: THREE.Mesh;
  pos: Float32Array;
  attr: THREE.BufferAttribute;
}

/** (nu+1)×(nv+1) vertices, uv.x = i/nu, uv.y = j/nv; vertex k = j·(nu+1) + i. */
function makeGrid(fx: FxScope, parent: THREE.Object3D, nu: number, nv: number, mat: THREE.Material, order: number): Grid {
  const count = (nu + 1) * (nv + 1);
  const pos = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);
  const idx: number[] = [];
  for (let j = 0; j <= nv; j++)
    for (let i = 0; i <= nu; i++) {
      const k = j * (nu + 1) + i;
      uvs[k * 2] = i / nu;
      uvs[k * 2 + 1] = j / nv;
      if (i < nu && j < nv) {
        const c = k + nu + 1;
        idx.push(k, c, k + 1, k + 1, c, c + 1);
      }
    }
  const geo = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(pos, 3);
  attr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', attr);
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  const mesh = fx.add(new THREE.Mesh(geo, mat), parent);
  mesh.frustumCulled = false;
  mesh.renderOrder = order;
  return { mesh, pos, attr };
}

/* ── the wings ───────────────────────────────────────────────────────────── */
interface WingCtl {
  /** 0 folded upright beside the body (a flame tongue) · 1 fully spread across the table. */
  open: number;
  /** Wingbeat about the shoulder: +1 raised high, −1 deep downstroke. */
  flap: number;
  /** 0 spread · 1 wrapped forward around the body (the fold into the slab). */
  wrap: number;
}

/**
 * One point of a wing in the shoulder frame (u = span 0 root → 1 tip, v = chord 0 leading edge → 1 trailing
 * edge), for the wing on side `s` (+1 = camera right). Root opens first, the tip last.
 */
function wingLocal(w: WingCtl, s: number, u: number, v: number, t: number, out: THREE.Vector3): THREE.Vector3 {
  const kr = clamp01(w.open * 1.6 - u * 0.6);
  const k = kr * kr * (3 - 2 * kr);
  // leading edge: folded (upright flame bundle) → open (arched elbow, tips raised, swept slightly back)
  const lx = lerp(SH_X + 0.2 * u, SH_X + SPAN * u, k);
  const ly =
    lerp(0.1 + 1.5 * u, 0.55 * Math.sin(Math.PI * u) * (1 - 0.35 * u) + 0.9 * u * u, k) +
    0.09 * Math.sin(t * 8.5 - u * 6 + s) * u * k;
  const lz = lerp(-0.12 - 0.2 * u, -0.28 * u - 0.32 * u * u, k);
  // chord: broad at the root, long primaries fanning outwards at the tip
  const chord = lerp(0.6, 2.05 - 0.6 * u, k);
  let x = lx + lerp(0.08, 0.42 * u, k) * chord * v - SH_X;
  const y = ly - chord * v;
  const z =
    lz +
    lerp(-0.12, -0.26, k) * chord * v +
    0.22 * k * (1 - 0.5 * u) * Math.sin(Math.PI * v) +
    0.06 * Math.sin(t * 7 - v * 5 - u * 4) * v * k;
  // wingbeat: rotate about the forward axis through the shoulder, more at the tip (the wing bends)
  const a = w.flap * 0.62 * (0.3 + 0.7 * u);
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const x1 = x * ca - y * sa;
  const y1 = x * sa + y * ca;
  // wrap: swing forward about the vertical axis, around the body
  const b = w.wrap * 1.45 * (0.35 + 0.65 * u);
  const cb = Math.cos(b);
  const sb = Math.sin(b);
  x = x1 * cb - z * sb;
  return out.set(s * (x + SH_X), y1, x1 * sb + z * cb);
}

/* ── plumes (tail streamers rooted in the pyre, crest flames on the head) ─ */
interface Plume extends Grid {
  /** 0 tail · 1 crest */
  kind: 0 | 1;
  spread: number;
  phase: number;
  width: number;
}

const _spine = new Float32Array((NA + 1) * 3);

function updatePlume(p: Plume, t: number, tailLen: number): void {
  const sp = _spine;
  for (let i = 0; i <= NA; i++) {
    const a = i / NA;
    let x: number;
    let y: number;
    let z: number;
    if (p.kind === 0) {
      // from under the body down to the fire on the disc, swaying, curling outwards at the end
      x = p.spread * 0.12 + p.spread * 0.85 * a * a + Math.sin(t * 3.3 + p.phase - a * 5.5) * 0.2 * a;
      y = -0.62 - (tailLen - 0.62) * a;
      z = -0.06 - 0.3 * a + Math.cos(t * 2.5 + p.phase - a * 4.2) * 0.14 * a;
    } else {
      // swept back over the skull
      x = p.spread * (0.05 + 0.3 * a) + Math.sin(t * 5.2 + p.phase - a * 5) * 0.07 * a;
      y = 0.16 + 0.52 * a - 0.12 * a * a + Math.sin(t * 4.1 + p.phase - a * 4) * 0.05 * a;
      z = -0.08 - 1.0 * a;
    }
    sp[i * 3] = x;
    sp[i * 3 + 1] = y;
    sp[i * 3 + 2] = z;
  }
  const pos = p.pos;
  for (let i = 0; i <= NA; i++) {
    const a = i / NA;
    const i0 = Math.max(0, i - 1) * 3;
    const i1 = Math.min(NA, i + 1) * 3;
    const tx = sp[i1]! - sp[i0]!;
    const ty = sp[i1 + 1]! - sp[i0 + 1]!;
    // across = tangent × view axis (z): the ribbon keeps facing the camera
    let ax = ty;
    let ay = -tx;
    const l = Math.hypot(ax, ay);
    if (l < 1e-5) {
      ax = 1;
      ay = 0;
    } else {
      ax /= l;
      ay /= l;
    }
    const w =
      p.kind === 0
        ? p.width * (0.25 + 0.75 * Math.sin(Math.PI * Math.min(1, a * 1.15)))
        : p.width * (0.2 + 0.8 * Math.sin(Math.PI * a));
    const sx = sp[i * 3]!;
    const sy = sp[i * 3 + 1]!;
    const sz = sp[i * 3 + 2]!;
    const o0 = i * 3;
    const o1 = (NA + 1 + i) * 3;
    pos[o0] = sx - ax * w;
    pos[o0 + 1] = sy - ay * w;
    pos[o0 + 2] = sz;
    pos[o1] = sx + ax * w;
    pos[o1 + 1] = sy + ay * w;
    pos[o1 + 2] = sz;
  }
  p.attr.needsUpdate = true;
}

/* ── materials ───────────────────────────────────────────────────────────── */
interface BurnU {
  clock: FU;
  inten: FU;
  opacity: FU;
  burn: FU;
}

/**
 * Living flame for the closed shapes (body, neck, skull, beak): silhouette licked outwards by rising noise,
 * white-gold where the surface faces the eye, crimson at the rim; `burn` eats it from the inside (glowing edge).
 */
function flameVolumeMaterial(fx: FxScope, pal: FirePalette, u: BurnU & { lick: FU }): THREE.MeshBasicNodeMaterial {
  const m = additiveMat(fx, THREE.FrontSide);
  const p = positionLocal;
  const t = u.clock;
  const lick = mx_noise_float(p.mul(2.4).add(vec3(0, t.mul(-3.4), t.mul(0.7))));
  m.positionNode = p.add(normalLocal.mul(lick.mul(u.lick)));
  const face = abs(dot(normalView, positionViewDirection));
  const rim = float(1).sub(face).pow(2.2);
  const n2 = mx_noise_float(p.mul(5.2).add(vec3(1.3, t.mul(-5.5), 0)));
  const heat = face.pow(1.6).mul(0.78).add(n2.mul(0.18)).add(0.12);
  const dn = mx_noise_float(p.mul(4.5).add(7.7)).mul(0.5).add(0.5);
  const keep = smoothstep(u.burn, u.burn.add(0.12), dn);
  const edge = smoothstep(0.1, 0.0, abs(dn.sub(u.burn))).mul(step(0.002, u.burn));
  m.colorNode = ramp(heat, pal).mul(u.inten).add(pal.white.mul(edge.mul(u.inten).mul(1.4)));
  m.opacityNode = face.mul(0.5).add(rim.mul(0.4)).mul(n2.mul(0.25).add(0.85)).mul(keep).add(edge.mul(0.8)).mul(u.opacity).min(1.0);
  return m;
}

/**
 * Wing of fire: solid coverts near the leading edge, separated flight feathers (rounded fingers, longer
 * towards the tip, each with a bright rachis) at the trailing edge, flame noise flowing out and back,
 * white-hot bone along the leading edge.
 */
function wingMaterial(fx: FxScope, pal: FirePalette, u: BurnU): THREE.MeshBasicNodeMaterial {
  const m = additiveMat(fx);
  const U = uv().x;
  const V = uv().y;
  const t = u.clock;
  const f = fract(U.mul(WING_FEATHERS).add(V.mul(1.4)));
  const c = f.mul(2.0).sub(1.0);
  const roundTip = sqrt(float(1).sub(c.mul(c)).max(0.0));
  const reach = mix(0.66, 1.0, U);
  const fringe = mx_noise_float(vec3(U.mul(9.0), V.mul(4.0).sub(t.mul(2.6)), 1.7)).mul(0.07);
  const lim = float(0.44).add(reach.sub(0.44).mul(roundTip)).add(fringe);
  const bodyMask = smoothstep(lim, lim.sub(0.12), V);
  const gap = smoothstep(0.0, 0.12, f).mul(smoothstep(1.0, 0.88, f));
  const split = mix(float(1), gap, smoothstep(0.4, 0.58, V));
  const rachis = smoothstep(0.07, 0.0, abs(f.sub(0.5)))
    .mul(smoothstep(0.42, 0.6, V))
    .mul(smoothstep(lim, lim.sub(0.2), V));
  const n1 = mx_noise_float(vec3(U.mul(5.0).sub(t.mul(1.5)), V.mul(3.0).add(t.mul(2.4)), 0.3));
  const n2 = mx_noise_float(vec3(U.mul(13.0).sub(t.mul(3.1)), V.mul(7.5).add(t.mul(4.3)), 5.1));
  const flame = n1.mul(0.62).add(n2.mul(0.38));
  const lead = smoothstep(0.2, 0.0, V);
  const heat = float(1).sub(V).mul(0.5).add(flame.mul(0.3)).add(lead.mul(0.55)).add(rachis.mul(0.35)).add(0.08);
  const licks = smoothstep(-0.6, 0.2, flame.add(float(1).sub(V).mul(0.75)));
  const root = smoothstep(0.0, 0.06, U);
  const dn = mx_noise_float(vec3(U.mul(8.0), V.mul(6.0), 9.3)).mul(0.5).add(0.5);
  const keep = smoothstep(u.burn, u.burn.add(0.1), dn);
  const edge = smoothstep(0.08, 0.0, abs(dn.sub(u.burn))).mul(step(0.002, u.burn)).mul(bodyMask);
  const body = bodyMask.mul(split).mul(licks).mul(root);
  m.colorNode = ramp(heat, pal).mul(u.inten).add(pal.white.mul(edge.mul(u.inten).mul(1.5)));
  m.opacityNode = body.mul(0.86).add(rachis.mul(0.25)).mul(keep).add(edge).mul(u.opacity).min(1.0);
  return m;
}

/** Streamer of flame (tail and crest): frayed edges, hot spine, fire running down its length. */
function plumeMaterial(fx: FxScope, pal: FirePalette, u: { clock: FU; inten: FU; opacity: FU }): THREE.MeshBasicNodeMaterial {
  const m = additiveMat(fx);
  const a = uv().x;
  const across = abs(uv().y.sub(0.5)).mul(2.0);
  const t = u.clock;
  const n = mx_noise_float(vec3(a.mul(7.0).sub(t.mul(3.4)), across.mul(2.2), 2.9));
  const fray = smoothstep(1.0, float(0.5).add(n.mul(0.3)), across);
  const spine = smoothstep(0.32, 0.0, across);
  const tip = smoothstep(1.0, 0.68, a);
  const rootF = smoothstep(0.0, 0.04, a);
  const heat = spine.mul(0.55).add(float(1).sub(a).mul(0.3)).add(n.mul(0.2)).add(0.12);
  m.colorNode = ramp(heat, pal).mul(u.inten);
  m.opacityNode = fray.mul(n.mul(0.3).add(0.8)).mul(tip).mul(rootF).mul(u.opacity).min(1.0);
  return m;
}

/**
 * The Phoenix raptor sigil branded on the pedestal disc (head up = away from the camera): a teardrop body,
 * a crest flame, three swept feather strokes per wing curling up at the tips, three tail tongues, a double
 * ring. `ring` lights the rings alone (the pyre), `burn` brands the glyph from the centre outwards with a
 * white-hot front, `heat` cools it from white to gold-crimson.
 */
function emblemMaterial(fx: FxScope, pal: FirePalette, u: { clock: FU; burn: FU; heat: FU; amp: FU; ring: FU }): THREE.MeshBasicNodeMaterial {
  const m = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const x = abs(q.x);
  const y = q.y;
  const r = length(q);
  const t = u.clock;
  const wob = mx_noise_float(vec3(q.mul(7.0), t.mul(1.8))).mul(0.018);

  // wings: three strokes per side, curving up towards their tips
  let glyph: FN = float(0);
  const WINGS = [
    [0.1, 0.86, 0.14, 0.64, 0.075],
    [0.1, 0.72, 0.02, 0.38, 0.065],
    [0.1, 0.57, -0.1, 0.14, 0.055],
  ] as const;
  for (const [x0, x1, y0, y1, w0] of WINGS) {
    const tt = x.sub(x0).div(x1 - x0).max(0.0).min(1.0);
    const yc = tt.pow(1.8).mul(y1 - y0).add(y0);
    const w = float(1).sub(tt).pow(0.7).mul(w0).add(0.006);
    const inR = step(x0, x).mul(step(x, x1));
    glyph = glyph.max(smoothstep(w, w.mul(0.45), abs(y.sub(yc).add(wob))).mul(inR));
  }
  // body: a teardrop from the tail root up to the head
  const bs = y.add(0.36).div(0.8).max(0.0).min(1.0);
  const bw = sin(bs.mul(Math.PI)).max(0.0).pow(0.75).mul(0.115);
  const bodyM = smoothstep(bw.add(0.004), bw.mul(0.6), x.add(wob)).mul(step(-0.36, y)).mul(step(y, 0.44));
  // head and its crest flame
  const head = smoothstep(0.085, 0.062, length(vec2(q.x, y.sub(0.53))));
  const ct = y.sub(0.58).div(0.2).max(0.0).min(1.0);
  const crest = smoothstep(float(1).sub(ct).mul(0.04).add(0.003), 0.0, x).mul(step(0.58, y)).mul(step(y, 0.78));
  // tail: a long central tongue and two curling outwards
  const tc = y.add(0.2).div(-0.66).max(0.0).min(1.0);
  const tw = float(1).sub(tc).pow(1.2).mul(0.06).add(0.003);
  const tailC = smoothstep(tw, tw.mul(0.4), x.add(wob)).mul(step(y, -0.2)).mul(step(-0.86, y));
  const ts = y.add(0.26).div(-0.5).max(0.0).min(1.0);
  const xc = ts.pow(1.5).mul(0.24).add(0.07);
  const sw = float(1).sub(ts).mul(0.045).add(0.003);
  const tailS = smoothstep(sw, sw.mul(0.4), abs(x.sub(xc)).add(wob)).mul(step(y, -0.26)).mul(step(-0.76, y));
  glyph = glyph.max(bodyM).max(head).max(crest).max(tailC).max(tailS);

  const rings = smoothstep(0.022, 0.0, abs(r.sub(0.93).add(wob.mul(0.5)))).add(smoothstep(0.008, 0.0, abs(r.sub(0.86))).mul(0.55));
  const shown = smoothstep(u.burn, u.burn.sub(0.14), r);
  const front = smoothstep(0.07, 0.0, abs(r.sub(u.burn))).mul(step(0.002, u.burn)).mul(glyph);
  const flick = mx_noise_float(vec3(q.mul(5.0), t.mul(3.2))).mul(0.18).add(0.92);
  const pool = smoothstep(1.0, 0.0, r).mul(0.1);
  const heat = u.heat.mul(0.62).add(0.3).add(glyph.mul(0.08));
  m.colorNode = ramp(heat, pal).mul(flick.mul(2.4)).add(pal.white.mul(front.mul(3.0)));
  m.opacityNode = glyph
    .mul(shown)
    .add(front)
    .mul(u.amp)
    .add(rings.mul(u.ring))
    .add(pool.mul(u.ring))
    .mul(step(r, 1.0))
    .min(1.0);
  return m;
}

/* ── the mind: telepathic ripples and the telekinetic aura ───────────────── */
const PSI_R = 9;

/**
 * Telepathic wave on the table top (a disc of radius PSI_R around the pedestal): sharp concentric ripples
 * travelling with `phase` (positive = outwards, the integral of a speed so it can reverse smoothly), wobbled by
 * noise, faint angular "thought" filaments between them, a clear well around the pedestal.
 */
function psiWaveMaterial(fx: FxScope, u: { clock: FU; phase: FU; amp: FU; color: CU }): THREE.MeshBasicNodeMaterial {
  const m = additiveMat(fx);
  const q = uv().sub(0.5).mul(PSI_R * 2);
  const r = length(q);
  const t = u.clock;
  const wob = mx_noise_float(vec3(q.mul(0.55), t.mul(0.6))).mul(0.22);
  const ph = r.add(wob).mul(3.9).sub(u.phase);
  const ring = sin(ph).mul(0.5).add(0.5).pow(48.0);
  const fine = sin(ph.mul(3.0)).mul(0.5).add(0.5).pow(70.0).mul(0.16);
  const ang = atan(q.y, q.x);
  const fil = smoothstep(0.55, 1.0, mx_noise_float(vec3(ang.mul(5.0), r.mul(0.35).sub(u.phase.mul(0.2)), 3.1))).mul(0.25);
  const fall = smoothstep(PSI_R, PSI_R * 0.15, r).mul(smoothstep(0.95, 1.7, r));
  const lum = ring.add(fine).add(fil.mul(ring.add(0.12)));
  m.colorNode = mix(u.color, vec3(1, 0.93, 0.97), ring.mul(ring).mul(0.5)).mul(u.amp).mul(1.4);
  m.opacityNode = lum.mul(fall).mul(u.amp).min(1.0);
  return m;
}

/** Halo of a slab held by telekinesis (plane behind the slab, slab-local): a crackling rounded-rect rim. */
function tkAuraMaterial(fx: FxScope, u: { clock: FU; amp: FU; color: CU }): THREE.MeshBasicNodeMaterial {
  const m = additiveMat(fx);
  const p = uv().sub(0.5).mul(vec2(1.5, 2.1));
  const d = length(max(abs(p).sub(vec2(0.44, 0.74)), 0.0)).sub(0.06);
  const t = u.clock;
  const n = mx_noise_float(vec3(p.mul(5.0), t.mul(2.2))).mul(0.5).add(0.5);
  const rim = exp(abs(d).mul(-20.0)).mul(n.mul(0.6).add(0.55));
  const halo = exp(max(d, 0.0).mul(-6.5)).mul(0.28);
  const lick = smoothstep(0.62, 0.95, n).mul(exp(max(d, 0.0).mul(-3.0))).mul(0.35);
  m.colorNode = mix(u.color, vec3(1, 0.92, 0.97), rim.mul(0.45)).mul(u.amp).mul(1.8);
  m.opacityNode = rim.add(halo).add(lick).mul(step(-0.02, d).mul(0.85).add(0.15)).mul(u.amp).min(1.0);
  return m;
}

/** A small anamorphic glint (the white Phoenix eyes of the giant Jean). */
function eyeGlowMaterial(fx: FxScope, u: { amp: FU; color: CU }): THREE.MeshBasicNodeMaterial {
  const m = additiveMat(fx);
  m.depthTest = false;
  const q = uv().sub(0.5).mul(vec2(2, 2));
  const core = exp(length(q.mul(vec2(1.6, 3.2))).mul(-6.0));
  const streak = exp(abs(q.y).mul(-30.0)).mul(float(1).sub(abs(q.x)).max(0.0).pow(2.0)).mul(0.6);
  m.colorNode = mix(u.color, vec3(1, 1, 1), core).mul(u.amp).mul(2.6);
  m.opacityNode = core.add(streak).mul(u.amp).min(1.0);
  return m;
}

/* ──────────────────────────────────────────────────────────────────────────── */

const phoenixForce: CinematicDef = {
  id: 'phoenix-force',
  title: 'LA FORZA FENICE',
  subtitle: 'Jean Grey (Fenice) — Fuoco e vita incarnati: io sono Fenice!',
  owner: 'jean-grey',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, colors, pedestalTop, tableSlabs, rest } = ctx;
    const c = cutscene(ctx, tl);
    const sig = character.vfx.sfxKey || 'mythic_wings';
    const ORANGE = colors.primaryHex;
    const GOLD = colors.secondaryHex;
    const FLASH = mixHex(GOLD, WHITE_HOT, 0.6);
    const cam = fx.camera;

    const pyre = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.03, pedestalTop.z);
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();

    /* ── shared uniforms ────────────────────────────────────────────────── */
    const uCrimson = uniform(new THREE.Color(CRIMSON));
    const uOrange = uniform(new THREE.Color(ORANGE));
    const uGold = uniform(new THREE.Color(GOLD));
    const uWhite = uniform(new THREE.Color(WHITE_HOT));
    const pal: FirePalette = {
      crimson: uCrimson as unknown as V3N,
      orange: uOrange as unknown as V3N,
      gold: uGold as unknown as V3N,
      white: uWhite as unknown as V3N,
    };
    const clock = uniform(0);
    const vol = { clock, inten: uniform(1.6), opacity: uniform(0), burn: uniform(0), lick: uniform(0.1) };
    const wingU = { clock, inten: uniform(1.35), opacity: uniform(0), burn: uniform(0) };
    const plumeU = { clock, inten: uniform(1.7), opacity: uniform(0) };
    const em = { clock, burn: uniform(0), heat: uniform(1), amp: uniform(0), ring: uniform(0) };
    const W: WingCtl = { open: 0, flap: 0.25, wrap: 0 };

    /* Dark Phoenix: 0 = the Phoenix's gold fire, 1 = blood-red over black (the palette is re-tinted live). */
    const light = [new THREE.Color(CRIMSON), new THREE.Color(ORANGE), new THREE.Color(GOLD), new THREE.Color(WHITE_HOT)];
    const dark = [new THREE.Color(DARK_CRIMSON), new THREE.Color(DARK_ORANGE), new THREE.Color(DARK_GOLD), new THREE.Color(DARK_WHITE)];
    const palU = [uCrimson, uOrange, uGold, uWhite];
    const darkness = { k: 0 };
    const tintPalette = (): void => {
      for (let i = 0; i < 4; i++) palU[i]!.value.lerpColors(light[i]!, dark[i]!, darkness.k);
    };

    /* ── the mind ───────────────────────────────────────────────────────── */
    const psi = { clock, phase: uniform(0), amp: uniform(0), color: uniform(new THREE.Color(PSI)) };
    const psiSpeed = { v: 1.7 };
    const psiDisc = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(PSI_R * 2, PSI_R * 2), psiWaveMaterial(fx, psi)));
    psiDisc.rotation.x = -Math.PI / 2;
    psiDisc.position.set(pedestalTop.x, 0.062, pedestalTop.z);
    psiDisc.renderOrder = 16;
    psiDisc.frustumCulled = false;

    const tkU = { clock, amp: uniform(0), color: uniform(new THREE.Color(PSI)) };
    const tkMat = tkAuraMaterial(fx, tkU);
    const tkGeo = new THREE.PlaneGeometry(1.5, 2.1);
    // the slabs already on the table, with the exact pose they must return to
    const held = tableSlabs.map((s, i) => {
      const aura = fx.add(new THREE.Mesh(tkGeo, tkMat), s.group);
      aura.position.set(0, 0, -0.075);
      aura.renderOrder = 17;
      aura.frustumCulled = false;
      // a deterministic "random" per slab
      const h = Math.abs(Math.sin(i * 12.9898 + 4.1) * 43758.5453) % 1;
      return { g: s.group, p0: s.group.position.clone(), r0: s.group.rotation.clone(), h, d: s.group.position.distanceTo(pedestalTop) };
    });
    fx.onDispose(() => {
      for (const s of held) {
        s.g.position.copy(s.p0);
        s.g.rotation.copy(s.r0);
      }
    });

    /* ── the firebird ───────────────────────────────────────────────────── */
    const volMat = flameVolumeMaterial(fx, pal, vol);
    const bird = fx.add(new THREE.Group());
    bird.position.set(pyre.x, pyre.y + 0.2, pyre.z);
    bird.scale.setScalar(0.26);

    const body = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), volMat);
    body.scale.set(0.4, 0.8, 0.36);
    body.renderOrder = 23;
    body.frustumCulled = false;
    bird.add(body);

    const heartGlow = fx.glowMaterial({ color: WHITE_HOT, intensity: 2.6, opacity: 0 });
    const heart = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), heartGlow.material);
    heart.position.set(0, 0.2, 0.08);
    heart.scale.setScalar(0.2);
    heart.renderOrder = 24;
    heart.frustumCulled = false;
    bird.add(heart);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.26, 1, 24, 1, true), volMat);
    neck.renderOrder = 23;
    neck.frustumCulled = false;
    bird.add(neck);

    const headPivot = new THREE.Group();
    headPivot.position.set(...HEAD_REST);
    bird.add(headPivot);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 24), volMat);
    skull.scale.set(0.22, 0.24, 0.3);
    skull.position.set(0, 0, 0.02);
    const upperGeo = new THREE.ConeGeometry(0.1, 0.46, 18);
    upperGeo.translate(0, 0.23, 0);
    const beakUp = new THREE.Mesh(upperGeo, volMat);
    beakUp.position.set(0, 0, 0.22);
    beakUp.rotation.x = BEAK_UP_SHUT;
    const lowerGeo = new THREE.ConeGeometry(0.07, 0.3, 14);
    lowerGeo.translate(0, 0.15, 0);
    const beakLo = new THREE.Mesh(lowerGeo, volMat);
    beakLo.position.set(0, -0.07, 0.2);
    beakLo.rotation.x = BEAK_LO_SHUT;
    const eyeGlow = fx.glowMaterial({ color: WHITE_HOT, intensity: 2, opacity: 0 });
    const eyeGeo = new THREE.SphereGeometry(1, 12, 8);
    const eyes = [-1, 1].map((s) => {
      const e = new THREE.Mesh(s < 0 ? eyeGeo : eyeGeo.clone(), eyeGlow.material);
      e.position.set(s * 0.12, 0.06, 0.17);
      e.scale.set(0.055, 0.022, 0.03);
      e.rotation.z = -s * 0.35;
      return e;
    });
    for (const m of [skull, beakUp, beakLo, ...eyes]) {
      m.renderOrder = 24;
      m.frustumCulled = false;
      headPivot.add(m);
    }

    const wingRoot = new THREE.Group();
    wingRoot.position.set(...SHOULDER);
    bird.add(wingRoot);
    const wingMat = wingMaterial(fx, pal, wingU);
    const wingR = makeGrid(fx, wingRoot, NU, NV, wingMat, 22);
    const wingL = makeGrid(fx, wingRoot, NU, NV, wingMat, 22);

    const plumeMat = plumeMaterial(fx, pal, plumeU);
    const plumes: Plume[] = [];
    const TAILS = [
      [-1.0, 0.3, 0.17],
      [-0.45, 1.9, 0.22],
      [0, 3.7, 0.26],
      [0.45, 5.1, 0.22],
      [1.0, 0.9, 0.17],
    ] as const;
    for (const [spread, phase, width] of TAILS)
      plumes.push({ ...makeGrid(fx, bird, NA, 1, plumeMat, 22), kind: 0, spread, phase, width });
    const CRESTS = [
      [-0.8, 0.4, 0.07],
      [0, 2.2, 0.1],
      [0.8, 4.1, 0.07],
    ] as const;
    for (const [spread, phase, width] of CRESTS)
      plumes.push({ ...makeGrid(fx, headPivot, NA, 1, plumeMat, 23), kind: 1, spread, phase, width });

    /* ── the sigil on the pedestal disc ─────────────────────────────────── */
    const emblem = fx.add(new THREE.Mesh(new THREE.CircleGeometry(0.88, 72), emblemMaterial(fx, pal, em)));
    emblem.rotation.x = -Math.PI / 2;
    emblem.position.set(pedestalTop.x, pedestalTop.y + 0.007, pedestalTop.z);
    emblem.renderOrder = 18;

    /* ── JEAN, enormous, inside the span of the wings ───────────────────── */
    const APP_H = 7.2;
    const app = c.apparition(T_UNFURL - 0.1, {
      look: 'duotone',
      colorA: '#1C0302',
      colorB: '#FFD7A0',
      at: [0, 4.5, -3.8],
      height: APP_H,
      from: 'up',
      feather: 1,
      intensity: 1.15,
      in: 0.5,
      hold: 1.3,
      out: 0.3,
      rise: 0.3,
      scaleFrom: 0.94,
    });
    // her white Phoenix eyes, glinting on the giant (they follow the billboard every frame)
    const eyeU = { amp: uniform(0), color: uniform(new THREE.Color(WHITE_HOT)) };
    const eyeMat = eyeGlowMaterial(fx, eyeU);
    const eyeGlowGeo = new THREE.PlaneGeometry(0.95, 0.42);
    const appEyes = [IMG_EYE_L, IMG_EYE_R].map(([ex, ey]) => {
      const m = fx.add(new THREE.Mesh(eyeGlowGeo, eyeMat));
      m.renderOrder = -1;
      m.frustumCulled = false;
      return { m, dx: (ex - 0.5) * app.width, dy: (0.5 - ey) * app.height };
    });
    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const camFwd = new THREE.Vector3();

    /* ── per frame: flame clock, wing / plume / neck deformation (allocation-free) ── */
    const wp = new THREE.Vector3();
    const neckDir = new THREE.Vector3();
    const headAt = new THREE.Vector3();
    const deformWing = (g: Grid, s: number, t: number): void => {
      const pos = g.pos;
      for (let j = 0; j <= NV; j++) {
        const v = j / NV;
        for (let i = 0; i <= NU; i++) {
          wingLocal(W, s, i / NU, v, t, wp);
          const o = (j * (NU + 1) + i) * 3;
          pos[o] = wp.x;
          pos[o + 1] = wp.y;
          pos[o + 2] = wp.z;
        }
      }
      g.attr.needsUpdate = true;
    };
    const deform = (): void => {
      const t = clock.value;
      deformWing(wingR, 1, t);
      deformWing(wingL, -1, t);
      const tailLen = Math.min(2.3, Math.max(0.9, (bird.position.y - (pedestalTop.y + 0.08)) / Math.max(0.05, bird.scale.y)));
      for (const p of plumes) updatePlume(p, t, tailLen);
      // the neck stretches from the chest to wherever the head is (it becomes a column of fire on the lunge)
      headAt.copy(headPivot.position);
      neckDir.subVectors(headAt, NECK_BASE);
      const len = Math.max(0.05, neckDir.length());
      neck.position.addVectors(NECK_BASE, headAt).multiplyScalar(0.5);
      neck.quaternion.setFromUnitVectors(UP, neckDir.multiplyScalar(1 / len));
      const thin = Math.min(1, Math.max(0.55, 1.1 / len));
      neck.scale.set(thin, len, thin);
      // the chest breathes like a furnace
      body.scale.set(0.4 * (1 + 0.04 * Math.sin(t * 9.1)), 0.8 * (1 + 0.03 * Math.sin(t * 7.3)), 0.36 * (1 + 0.04 * Math.sin(t * 8.2)));
    };
    deform();
    fx.onUpdate((dt) => {
      clock.value += dt;
      psi.phase.value += dt * psiSpeed.v;
      if (bird.visible) deform();
      const showEyes = app.mesh.visible && eyeU.amp.value > 0.001;
      for (const e of appEyes) e.m.visible = showEyes;
      if (showEyes) {
        camRight.set(1, 0, 0).applyQuaternion(cam.quaternion);
        camUp.set(0, 1, 0).applyQuaternion(cam.quaternion);
        camFwd.set(0, 0, 1).applyQuaternion(cam.quaternion);
        const sx = app.mesh.scale.x;
        const sy = app.mesh.scale.y;
        for (const e of appEyes) {
          e.m.position
            .copy(app.mesh.position)
            .addScaledVector(camRight, e.dx * sx)
            .addScaledVector(camUp, e.dy * sy)
            .addScaledVector(camFwd, 0.05);
          e.m.quaternion.copy(cam.quaternion);
          e.m.scale.setScalar(sx);
        }
      }
    });

    /** World position of a wing point (u span, v chord) on side s, with the wing as it is now. */
    const wingWorld = (s: number, u: number, v: number, out: THREE.Vector3): THREE.Vector3 => {
      wingRoot.updateWorldMatrix(true, false);
      return wingLocal(W, s, u, v, clock.value, out).applyMatrix4(wingRoot.matrixWorld);
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.7, key: 0.16, duration: 0.4 });
    c.caption(0.16, {
      speaker: 'Jean Grey',
      line: 'Ascoltatemi, X-Men! Non sono più la donna che conoscevate!',
      original: 'Hear me, X-Men! No longer am I the woman you knew!',
      cps: 44,
      hold: 0.55,
    });

    // S1 — TELEKINESIS: over P1's row, the slabs lift off the table
    c.shot(0, SHOT.overTable(-1, { yaw: -56, pitch: 14, dist: 6.7, fov: 38 }), {
      to: SHOT.overTable(-1, { yaw: -49, pitch: 11, dist: 5.8, fov: 37 }),
      hold: T_PYRE,
      roll: 0.05,
      rollTo: 0.01,
    });
    tl.fromTo(psi.amp, { value: 0 }, { value: 0.6, duration: 0.35, ease: 'power2.out', immediateRender: false }, 0.04);
    tl.call(() => {
      fx.key({ color: PSI, intensity: 0.5, angle: 0.26, duration: 0.4, aim: pyre });
      fx.haze(PSI_DEEP, 0.7, 1.0);
      fx.pedestalGlow(PSI, 2.2, 0.4);
      fx.post('saturation', 1.06, 0.4);
      fx.sfx('vfx_aura', { volume: 0.42, rate: 0.7 });
      fx.light([pyre.x, 1.2, pyre.z + 0.4], { color: PSI, intensity: 9, attack: 0.3, duration: 1.0, distance: 9 });
      // a telepathic pulse: thin pink ring off the pedestal
      fx.shockwave([pyre.x, 0.08, pyre.z], { color: PSI, radius: 8.5, duration: 1.0, facing: 'y', intensity: 1.2, thickness: 0.012 });
    }, [], 0.04);
    tl.fromTo(tkU.amp, { value: 0 }, { value: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_TK);
    held.forEach((s, i) => {
      const t0 = T_TK + s.d * 0.035;
      const lift = 0.55 + s.h * 0.45;
      const tilt = 0.32 + s.h * 0.3;
      const spin = (s.h - 0.5) * 0.7;
      tl.to(s.g.position, { y: s.p0.y + lift, duration: 0.75, ease: 'power3.out' }, t0);
      tl.to(s.g.rotation, { x: s.r0.x + tilt, z: s.r0.z + spin, duration: 0.85, ease: 'power2.out' }, t0);
      // still rising, slowly turning, while the mind holds them
      tl.to(s.g.position, { y: s.p0.y + lift + 0.14, duration: T_GUST - (t0 + 0.75), ease: 'sine.inOut' }, t0 + 0.75);
      tl.to(s.g.rotation, { z: s.r0.z + spin * 1.5, duration: T_GUST - (t0 + 0.85), ease: 'sine.inOut' }, t0 + 0.85);
      tl.call(() => {
        fx.burst({
          count: 10,
          at: [s.p0.x, s.p0.y + 0.1, s.p0.z],
          spread: [0.5, 0.05, 0.8],
          velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.9] },
          life: [0.6, 1.0],
          size: [0.015, 0.03],
          color: [PSI, PSI_HOT],
          drag: 0.8,
          gravity: -0.2,
          shape: 'dot',
          intensity: [1.6, 2.4],
        });
        if (i % 2 === 0) fx.sfx('vfx_cosmic', { volume: 0.16, rate: 0.9 + s.h * 0.3 });
      }, [], t0);
    });

    // S2 — THE PYRE: the mind collapses into the disc and catches fire
    c.shot(T_PYRE, PYRE_A, { to: PYRE_B, hold: T_RISE - T_PYRE, roll: -0.03, rollTo: 0 });
    tl.to(psiSpeed, { v: -6.5, duration: 0.2, ease: 'power2.in' }, T_PYRE - 0.08);
    tl.to(psi.amp, { value: 0, duration: 0.32, ease: 'power1.in' }, T_PYRE + 0.08);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.3, rate: 0.62 });
      // the pink motes spiral down into the disc
      fx.burst({
        count: 70,
        at: pyre,
        ring: { radius: [1.1, 2.0] },
        velocity: { radial: [-2.6, -1.6], swirl: [1.8, 3.2], dir: [0, 1, 0], cone: 0.2, speed: [0.1, 0.4] },
        life: [0.32, 0.5],
        size: [0.016, 0.032],
        color: [PSI, PSI_HOT, '#FFFFFF'],
        drag: 0.3,
        shape: 'spark',
        stretch: 0.03,
        intensity: [2, 3],
      });
    }, [], T_PYRE);
    tl.call(() => {
      fx.key({ color: KEY_CRIMSON, intensity: 0.7, angle: 0.15, duration: 0.25, aim: pyre });
      fx.pedestalGlow(EMBER_RED, 2.0, 0.2);
      fx.haze(EMBER_RED, 0.6, 0.6);
      fx.sfx('vfx_flame', { volume: 0.55, rate: 0.78 });
      fx.light([pyre.x, pyre.y + 0.6, pyre.z + 0.4], { color: ORANGE, intensity: 9, attack: 0.12, duration: 0.8, distance: 6 });
      fx.burst({
        count: 18,
        at: pyre,
        ring: { radius: [0.05, 0.3] },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.8, 2] },
        life: [0.3, 0.5],
        size: [0.02, 0.035],
        color: [PSI_HOT, GOLD, WHITE_HOT],
        drag: 1.2,
        shape: 'spark',
        stretch: 0.03,
        hot: 1,
        intensity: 3,
      });
      // embers keep spiralling into the pyre
      fx.burst({
        count: 40,
        at: pyre,
        ring: { radius: [1.0, 1.9] },
        velocity: { radial: [-1.6, -0.8], swirl: [1.2, 2.4], dir: [0, 1, 0], cone: 0.3, speed: [0.2, 0.8] },
        life: [0.45, 0.7],
        size: [0.02, 0.04],
        color: [GOLD, ORANGE, EMBER_RED],
        drag: 0.4,
        shape: 'ember',
        intensity: [1.8, 3],
        delay: [0, 0.2],
      });
      fx.burst({
        count: 8,
        at: pyre,
        spread: [0.4, 0.05, 0.4],
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.7] },
        life: [0.8, 1.2],
        size: [0.25, 0.42],
        endScale: 2.2,
        color: [...SMOKE],
        gravity: -0.3,
        drag: 0.8,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.45,
      });
    }, [], T_IGNITE);
    tl.to(em.ring, { value: 0.55, duration: 0.3, ease: 'power2.out' }, T_IGNITE + 0.04);
    tl.to([vol.opacity, wingU.opacity, plumeU.opacity], { value: 0.8, duration: 0.22, ease: 'power1.out' }, T_IGNITE);
    tl.fromTo(bird.scale, { x: 0.1, y: 0.1, z: 0.1 }, { x: 0.3, y: 0.3, z: 0.3, duration: 0.4, ease: 'back.out(2)', immediateRender: false }, T_IGNITE);
    tl.to(bird.position, { y: pyre.y + 0.28, duration: 0.4, ease: 'power2.out' }, T_IGNITE);
    tl.to(heartGlow.opacity, { value: 0.4, duration: 0.22 }, T_IGNITE);
    tl.to(eyeGlow.opacity, { value: 0.9, duration: 0.22 }, T_IGNITE);
    tl.to(tkU.color.value, { r: 1, g: 0.42, b: 0.1, duration: 0.5 }, T_IGNITE);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — «I AM FIRE»: wide and low, the firebird climbs out of the pyre and spreads over the table
    c.shot(T_RISE, WIDE_A, { to: WIDE_B, hold: T_CRY_SHOT - T_RISE, roll: -0.025, rollTo: 0.01 });
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.85 });
      fx.sfx('mythic_charge', { volume: 0.45, rate: 1.12 });
      fx.key({ color: ORANGE, intensity: 1.4, angle: 0.32, duration: 0.35, aim: [0, BIRD_Y, BIRD_Z] });
      fx.pedestalGlow(ORANGE, 5, 0.1);
      fx.pedestalKick(18, 1.6);
      fx.haze(ORANGE, 0.8, 1.0);
      fx.shockwave([pyre.x, pyre.y + 0.01, pyre.z], { color: ORANGE, radius: 2.4, duration: 0.5, facing: 'y', intensity: 2.2, thickness: 0.06 });
      fx.light([pyre.x, 1.6, pyre.z + 0.3], { color: GOLD, intensity: 22, duration: 0.7, distance: 9 });
      fx.burst({
        count: 70,
        at: pyre,
        ring: { radius: [0.1, 0.5] },
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [3, 7] },
        life: [0.4, 0.9],
        size: [0.02, 0.04],
        color: [GOLD, ORANGE, WHITE_HOT],
        gravity: 5,
        drag: 1.2,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
      fx.burst({
        count: 14,
        at: pyre,
        spread: [0.5, 0.05, 0.5],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.8, 1.6] },
        life: [0.8, 1.3],
        size: [0.35, 0.6],
        endScale: 2.4,
        color: [...SMOKE],
        gravity: -0.5,
        drag: 1.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.5,
      });
      // the pyre keeps breathing embers up into the bird
      fx.stream({
        rate: 40,
        duration: 1.2,
        count: 0,
        at: pyre,
        ring: { radius: [0, 0.55] },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.9, 2.2] },
        life: [0.5, 0.9],
        size: [0.015, 0.032],
        color: [GOLD, ORANGE, EMBER_RED],
        gravity: -0.6,
        drag: 0.6,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
    }, [], T_RISE);
    tl.to(bird.position, { y: BIRD_Y, z: BIRD_Z, duration: 0.46, ease: 'expo.out' }, T_RISE);
    tl.to(bird.scale, { x: 1, y: 1, z: 1, duration: 0.46, ease: 'expo.out' }, T_RISE);
    tl.to(vol.opacity, { value: 0.92, duration: 0.22 }, T_RISE);
    tl.to(vol.inten, { value: 2.1, duration: 0.3 }, T_RISE);
    tl.to(plumeU.opacity, { value: 0.85, duration: 0.3 }, T_RISE);
    tl.to(wingU.opacity, { value: 0.85, duration: 0.3 }, T_RISE);
    tl.to(heartGlow.opacity, { value: 0.55, duration: 0.3 }, T_RISE);

    // UNFURL — the signature wingbeat; Jean towers inside the span
    tl.to(W, { open: 1, duration: 0.44, ease: 'power2.out' }, T_UNFURL);
    tl.to(W, { flap: 0.42, duration: 0.34, ease: 'sine.out' }, T_UNFURL);
    tl.to(vol.lick, { value: 0.14, duration: 0.4 }, T_UNFURL);
    tl.fromTo(eyeU.amp, { value: 0 }, { value: 1.4, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_UNFURL + 0.25);
    tl.call(() => {
      fx.sfx(sig, { volume: 1 });
      fx.sfx('vfx_aura', { volume: 0.35, rate: 0.85 });
      fx.ambience(0.3, 0.4);
      fx.key({ color: GOLD, intensity: 1.75, angle: 0.55, duration: 0.4 });
      fx.post('saturation', 1.18, 0.4);
      fx.edgeGlow(ORANGE, 0.3, 0.4);
      fx.haze(ORANGE, 0.85, 1.5);
      fx.light([-2.9, 1.9, -0.6], { color: ORANGE, intensity: 16, attack: 0.3, duration: 1.1, distance: 10 });
      fx.light([2.9, 1.9, -0.6], { color: ORANGE, intensity: 16, attack: 0.3, duration: 1.1, distance: 10 });
    }, [], T_UNFURL);
    // fire runs out along both leading edges as they open
    tl.call(() => {
      for (const s of [-1, 1])
        for (let i = 0; i < 8; i++) {
          const u = 0.2 + i * 0.114;
          wingWorld(s, u, 0.02, tmp);
          fx.burst({
            count: 6,
            at: tmp,
            spread: 0.12,
            velocity: { dir: [s * 0.25, 1, 0.2], cone: 0.6, speed: [1.2, 3.2] },
            life: [0.3, 0.6],
            size: [0.02, 0.04],
            color: [GOLD, WHITE_HOT, ORANGE],
            gravity: 1.5,
            drag: 1.4,
            shape: 'spark',
            stretch: 0.04,
            hot: 0.8,
            intensity: 2.6,
            delay: i * 0.02,
          });
        }
    }, [], T_UNFURL + 0.26);

    // DOWNSTROKE — the gust slams the levitating slabs back into their wells
    tl.to(W, { flap: -0.62, duration: 0.14, ease: 'power3.in' }, T_BEAT);
    tl.to(bird.position, { y: BIRD_Y + 0.22, duration: 0.18, ease: 'power2.out' }, T_BEAT + 0.08);
    tl.to(tkU.amp, { value: 0, duration: 0.18, ease: 'power1.in' }, T_GUST);
    held.forEach((s) => {
      const t0 = T_GUST + Math.abs(s.p0.x) * 0.012;
      tl.to(s.g.position, { x: s.p0.x, y: s.p0.y, z: s.p0.z, duration: 0.24, ease: 'power3.in' }, t0);
      tl.to(s.g.rotation, { x: s.r0.x, y: s.r0.y, z: s.r0.z, duration: 0.24, ease: 'power2.in' }, t0);
      tl.call(() => {
        fx.burst({
          count: 12,
          at: [s.p0.x, s.p0.y + 0.02, s.p0.z],
          ring: { radius: [0.5, 0.9] },
          velocity: { radial: [0.6, 1.6], dir: [0, 1, 0], cone: 0.4, speed: [0.2, 0.6] },
          life: [0.4, 0.7],
          size: [0.06, 0.12],
          endScale: 2,
          color: [...SMOKE],
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.4,
        });
      }, [], t0 + 0.24);
    });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.45, rate: 0.85 });
      fx.sfx('card_place', { volume: 0.35, rate: 0.95, delay: 0.05 });
    }, [], T_GUST + 0.26);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.65, rate: 0.58 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 1.2 });
      fx.shake(0.32);
      fx.fov(2.5);
      fx.shockwave([0, 0.08, -0.4], { color: ORANGE, radius: 7.5, duration: 0.7, facing: 'y', intensity: 1.3, thickness: 0.035 });
      // ember sheets and burning feathers shed off the trailing edges
      for (const s of [-1, 1])
        for (const u of [0.25, 0.45, 0.65, 0.85, 1]) {
          wingWorld(s, u, 0.9, tmp);
          fx.burst({
            count: 10,
            at: tmp,
            spread: 0.25,
            velocity: { dir: [s * 0.3, -1, 0.35], cone: 0.5, speed: [1.5, 4] },
            life: [0.5, 1.0],
            size: [0.02, 0.045],
            color: [GOLD, ORANGE, EMBER_RED],
            gravity: 2.5,
            drag: 1.2,
            shape: 'ember',
            intensity: [1.8, 3],
          });
          fx.burst({
            count: 2,
            at: tmp,
            spread: 0.2,
            velocity: { dir: [s * 0.4, -0.6, 0.3], cone: 0.6, speed: [0.6, 1.6] },
            life: [0.8, 1.3],
            size: [0.1, 0.18],
            color: [GOLD, ORANGE],
            gravity: 0.8,
            drag: 2,
            spin: [-4, 4],
            shape: 'feather',
            intensity: [1.3, 2],
          });
        }
    }, [], T_GUST);
    tl.to(W, { flap: 0.82, duration: 0.26, ease: 'power2.out' }, T_GUST + 0.04);

    // S4 — THE CRY: low under the raptor head
    c.shot(T_CRY_SHOT, CRY_A, { to: CRY_B, hold: T_FOLD - T_CRY_SHOT, roll: 0.07, rollTo: -0.02, ease: 'power1.in' });
    c.caption(T_CRY_SHOT - 0.28, {
      speaker: 'Fenice',
      line: 'Sono fuoco e vita incarnati! Io sono FENICE!',
      original: 'I am fire! And life incarnate! Now and forever — I am PHOENIX!',
      cps: 46,
      hold: 0.75,
    });
    tl.to(headPivot.position, { x: HEAD_REAR[0], y: HEAD_REAR[1], z: HEAD_REAR[2], duration: 0.16, ease: 'power2.out' }, T_REAR);
    tl.to(headPivot.rotation, { x: -0.55, duration: 0.16, ease: 'power2.out' }, T_REAR);
    tl.to(bird.rotation, { x: -0.12, duration: 0.18, ease: 'power2.out' }, T_REAR);
    tl.to(beakUp.rotation, { x: BEAK_UP_OPEN, duration: 0.1, ease: 'power2.out' }, T_REAR + 0.05);
    tl.to(beakLo.rotation, { x: BEAK_LO_OPEN, duration: 0.1, ease: 'power2.out' }, T_REAR + 0.05);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.3, rate: 1.55 });
      headPivot.getWorldPosition(tmp);
      // the inhale: sparks drawn into the open beak
      fx.burst({
        count: 30,
        at: tmp,
        ring: { radius: [0.9, 1.6], axis: 'z' },
        velocity: { radial: [-4, -2.5] },
        life: [0.2, 0.32],
        size: [0.015, 0.03],
        color: [GOLD, WHITE_HOT],
        drag: 0.5,
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.4,
      });
    }, [], T_REAR);

    // the fighting-game cut-in: her face, the white eyes, the scream
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.23,
      from: 'left',
      y: 0.735,
      height: 0.22,
      slant: 5,
      window: 0.34,
      windowX: 0.33,
      label: 'FENICE',
      labelFont: 'display',
      sublabel: 'forza fenice · fuoco e vita',
      colorA: '#5C0E05',
      colorB: '#FFC34D',
      in: 0.1,
      hold: 0.26,
      out: 0.1,
      seed: 7,
    });
    {
      // fire glinting in the white eyes of the art (inside the portrait layer, so it follows the zoom)
      const glints: HTMLDivElement[] = [];
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(ex, ey);
        const w = band.geom.imgW * 0.085;
        const h = band.geom.imgH * 0.034;
        glints.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${p.x - w / 2}px`,
              top: `${p.y - h / 2}px`,
              width: `${w}px`,
              height: `${h}px`,
              borderRadius: '50%',
              background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #FFF1C8 25%, rgba(255,170,40,0.85) 50%, rgba(255,90,0,0) 74%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            band.art,
          ),
        );
      }
      const pm = band.toWindow((IMG_EYE_L[0] + IMG_EYE_R[0]) / 2, (IMG_EYE_L[1] + IMG_EYE_R[1]) / 2);
      const streak = el(
        'div',
        {
          position: 'absolute',
          left: '-10%',
          width: '120%',
          top: `${pm.y - 1.5}px`,
          height: '3px',
          background: 'linear-gradient(90deg, rgba(255,140,0,0) 0%, #FFD27A 35%, #FFFFFF 50%, #FFD27A 65%, rgba(255,140,0,0) 100%)',
          mixBlendMode: 'screen',
          boxShadow: '0 0 12px #FF8A1E',
          opacity: '0',
        },
        band.art,
      );
      const tOn = T_CUTIN + 0.12;
      tl.fromTo(glints, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glints, { scale: 1.3, duration: 0.16, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.07);
      tl.fromTo(streak, { opacity: 0, scaleX: 0.1 }, { opacity: 1, scaleX: 1, duration: 0.09, ease: 'power3.out', immediateRender: false }, tOn + 0.02);
      tl.to(streak, { opacity: 0, duration: 0.18, ease: 'power1.in' }, tOn + 0.18);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.35, rate: 1.25 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.8, delay: 0.1 });
    }, [], T_CUTIN);

    // the lunge at the lens, in slow motion, then the hit
    const LUNGE = T_PEAK - T_CRY;
    c.ramp(T_CRY + 0.03, 0.3, { in: 0.04, hold: 0.09, out: 0.05 });
    tl.to(headPivot.position, { x: HEAD_LUNGE[0], y: HEAD_LUNGE[1], z: HEAD_LUNGE[2], duration: LUNGE, ease: 'power3.in' }, T_CRY);
    tl.to(headPivot.scale, { x: 1.8, y: 1.8, z: 1.8, duration: LUNGE, ease: 'power3.in' }, T_CRY);
    tl.to(headPivot.rotation, { x: -0.25, duration: LUNGE, ease: 'power2.in' }, T_CRY);
    tl.to(bird.rotation, { x: 0.2, duration: LUNGE, ease: 'power2.in' }, T_CRY);
    tl.to(eyeGlow.intensity, { value: 7, duration: LUNGE, ease: 'power2.in' }, T_CRY);
    tl.call(() => {
      fx.sfx(sig, { volume: 0.85, rate: 1.22 });
      fx.sfx('mythic_sword_draw', { volume: 0.45, rate: 1.55 });
      fx.sfx('vfx_flame', { volume: 0.6, rate: 1.3 });
    }, [], T_CRY);

    // PEAK — the hit, and for one heartbeat the fire goes DARK PHOENIX
    tl.call(() => {
      fx.hitStop(0.09, 0.05);
      fx.flash(DARK_ORANGE, 0.1, 0.12);
      fx.shake(0.55);
      fx.fov(-4);
      fx.post('chroma', 0.012, 0.03);
      fx.post('saturation', 1.35, 0.06);
      fx.edgeGlow(DARK_ORANGE, 0.3, 0.06);
      fx.haze(DARK_CRIMSON, 0.5, 0.12);
      fx.post('exposure', 0.6, 0.06);
      fx.ambience(0.08, 0.06);
      fx.key({ color: DARK_ORANGE, intensity: 1.6, angle: 0.5, duration: 0.05 });
      fx.sfx('mythic_rumble', { volume: 0.42, rate: 0.78 });
      fx.sfx('clash_hit', { volume: 0.35, rate: 0.7 });
      headPivot.getWorldPosition(tmp);
      fx.shock(tmp, { strength: 0.04, radius: 1.0, duration: 0.55 });
      fx.light(tmp, { color: DARK_GOLD, intensity: 16, duration: 0.5, distance: 9 });
      tmp2.copy(cam.position).sub(tmp).normalize();
      fx.burst({
        count: 70,
        at: tmp,
        spread: 0.15,
        velocity: { dir: tmp2, cone: 0.7, speed: [6, 14] },
        life: [0.15, 0.35],
        size: [0.02, 0.045],
        color: [DARK_GOLD, '#FFFFFF', DARK_ORANGE],
        drag: 1.4,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.4,
      });
      fx.burst({
        count: 30,
        at: tmp,
        spread: 0.2,
        velocity: { dir: tmp2, cone: Math.PI * 0.5, speed: [2, 6] },
        life: [0.3, 0.6],
        size: [0.025, 0.05],
        color: [DARK_ORANGE, EMBER_RED, DARK_GOLD],
        drag: 2,
        gravity: 2.5,
        shape: 'ember',
        intensity: 2.8,
      });
    }, [], T_PEAK);
    tl.to(darkness, { k: 1, duration: 0.05, ease: 'power2.out', onUpdate: tintPalette }, T_PEAK);
    tl.to(app.colorA.value, { r: 0.04, g: 0.0, b: 0.0, duration: 0.05 }, T_PEAK);
    tl.to(app.colorB.value, { r: 1, g: 0.2, b: 0.12, duration: 0.05 }, T_PEAK);
    tl.fromTo(app.negative, { value: 0 }, { value: 0.6, duration: 0.03, immediateRender: false }, T_PEAK);
    tl.to(app.negative, { value: 0, duration: 0.08 }, T_PEAK + 0.05);
    tl.to(app.glitch, { value: 0.45, duration: 0.04 }, T_PEAK);
    tl.to(app.glitch, { value: 0, duration: 0.2 }, T_PEAK + 0.06);
    tl.to(eyeU.amp, { value: 2.2, duration: 0.05 }, T_PEAK);
    tl.to(eyeU.color.value, { r: 1, g: 0.35, b: 0.25, duration: 0.05 }, T_PEAK);
    c.tableQuake(T_PEAK + 0.02, { height: 0.14, tilt: 0.12, duration: 0.5, stagger: 0.02 });
    // recoil (ends exactly when the fold takes the head over)
    const RECOIL = T_FOLD - (T_PEAK + 0.02);
    tl.to(headPivot.position, { x: HEAD_REST[0], y: HEAD_REST[1], z: HEAD_REST[2], duration: RECOIL, ease: 'power2.inOut' }, T_PEAK + 0.02);
    tl.to(headPivot.scale, { x: 1, y: 1, z: 1, duration: RECOIL, ease: 'power2.inOut' }, T_PEAK + 0.02);
    tl.to(headPivot.rotation, { x: 0, duration: RECOIL, ease: 'power2.inOut' }, T_PEAK + 0.02);
    tl.to(bird.rotation, { x: 0.05, duration: RECOIL, ease: 'power2.inOut' }, T_PEAK + 0.02);
    tl.to(eyeGlow.intensity, { value: 2, duration: RECOIL }, T_PEAK + 0.02);
    tl.to(beakUp.rotation, { x: BEAK_UP_SHUT, duration: 0.1, ease: 'power2.in' }, T_PEAK + 0.06);
    tl.to(beakLo.rotation, { x: BEAK_LO_SHUT, duration: 0.1, ease: 'power2.in' }, T_PEAK + 0.06);
    tl.call(() => fx.post('chroma', 0, 0.3), [], T_PEAK + 0.02);

    // S5 — THE FOLD: Jean takes the fire back (crimson → gold → white) and the phoenix wraps itself up
    c.shot(T_FOLD, FOLD_A, { to: FOLD_B, hold: T_INTO - T_FOLD + 0.05, ease: 'power2.in' });
    tl.to(darkness, { k: 0, duration: 0.16, ease: 'power2.out', onUpdate: tintPalette }, T_FOLD);
    tl.to(eyeU.amp, { value: 0, duration: 0.2 }, T_FOLD);
    const FOLD = T_INTO - T_FOLD;
    tl.to(W, { wrap: 1, flap: 0.15, duration: FOLD, ease: 'power2.in' }, T_FOLD);
    tl.to(bird.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z - 0.05, duration: FOLD, ease: 'power3.in' }, T_FOLD);
    tl.to(bird.scale, { x: 0.22, y: 0.22, z: 0.22, duration: FOLD, ease: 'power3.in' }, T_FOLD);
    tl.to(bird.rotation, { x: 0, duration: 0.2, ease: 'power2.out' }, T_FOLD);
    tl.to(headPivot.position, { x: HEAD_TUCK[0], y: HEAD_TUCK[1], z: HEAD_TUCK[2], duration: 0.24, ease: 'power2.in' }, T_FOLD);
    tl.to(vol.inten, { value: 3.4, duration: FOLD, ease: 'power1.in' }, T_FOLD);
    tl.to(wingU.inten, { value: 2.6, duration: FOLD, ease: 'power1.in' }, T_FOLD);
    tl.to(plumeU.opacity, { value: 0, duration: 0.22, ease: 'power1.in' }, T_FOLD);
    tl.to(heartGlow.opacity, { value: 1, duration: FOLD, ease: 'power1.in' }, T_FOLD);
    tl.to(heartGlow.intensity, { value: 5.5, duration: FOLD, ease: 'power2.in' }, T_FOLD);
    tl.to([vol.burn, wingU.burn], { value: 1, duration: 0.15, ease: 'power1.in' }, T_INTO - 0.14);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.5, rate: 1.35 });
      fx.sfx('vfx_flame', { volume: 0.5, rate: 1.5 });
      fx.ambience(0.12, 0.25);
      fx.key({ color: FLASH, intensity: 1.3, angle: 0.22, duration: 0.3, aim: rest.position });
      fx.edgeGlow(GOLD, 0.2, 0.3);
      fx.post('saturation', 1.12, 0.25);
      fx.post('exposure', 0.9, 0.25);
      fx.haze(GOLD, 0.45, 0.5);
      // the fire is drawn in towards the heart
      fx.burst({
        count: 60,
        at: rest.position,
        ring: { radius: [2.5, 4.5], axis: 'z' },
        velocity: { radial: [-7, -5], swirl: [1, 3] },
        life: [0.25, 0.4],
        size: [0.02, 0.04],
        color: [GOLD, ORANGE],
        drag: 0.3,
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.6,
      });
    }, [], T_FOLD);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — cut on the rebirth flash to the low hero angle, then up to the mythic pose
    c.shot(T_INTO, SHOT.hero({ dist: 3.9, pitch: -10, yaw: 11, fov: 46 }), {
      to: SHOT.hero({ dist: 3.45, pitch: -6, yaw: 4, fov: 44 }),
      hold: T_HERO - T_INTO + 0.12,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.12, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    tl.set([vol.opacity, wingU.opacity, plumeU.opacity], { value: 0 }, T_INTO + 0.02);
    tl.to(heartGlow.opacity, { value: 0, duration: 0.1, ease: 'power1.out' }, T_INTO);
    tl.set(bird, { visible: false }, T_INTO + 0.1);
    reveal(ctx, tl, T_INTO);
    enterFrom(ctx, tl, T_INTO, { scale: 0.55, rot: [0.15, 0.9, 0], offset: [0, 0.1, -0.05], duration: 0.42, ease: 'expo.out' });
    rattle(ctx, tl, T_INTO + 0.06, 0.018, 0.26, 7);
    c.lightsUp(T_INTO, { ambience: 0.36, exposure: 0.9, key: 1.1, duration: 0.15 });
    tl.call(() => {
      fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.92 });
      fx.sfx('card_place', { volume: 0.5, rate: 0.9 });
      fx.sfx('rarity_epic', { volume: 0.35, rate: 1.3, delay: 0.06 });
      fx.flash(FLASH, 0.2, 0.25);
      fx.shake(0.4);
      fx.fov(3);
      fx.hitStop(0.05, 0.08);
      slab.pulse(4.4, 1.1);
      slab.sweep(0.75, 2.0);
      fx.pedestalGlow(GOLD, 4.5, 0.05);
      fx.pedestalKick(30, 1.8);
      fx.key({ color: GOLD, intensity: 1.5, angle: 0.26, duration: 0.05 });
      fx.haze(GOLD, 0.25, 0.8);
      fx.light([rest.position.x, rest.position.y, rest.position.z + 0.45], { color: GOLD, intensity: 18, duration: 0.9, distance: 10 });
      fx.shockwave(rest.position, { color: GOLD, radius: 2.4, duration: 0.45, facing: 'camera', intensity: 1.6, thickness: 0.03 });
      fx.shockwave([pyre.x, pyre.y, pyre.z], { color: GOLD, radius: 3.6, duration: 0.6, facing: 'y', intensity: 2.4, thickness: 0.05 });
      fx.shock(rest.position, { strength: 0.022, radius: 0.7, duration: 0.5 });
      // the phoenix comes apart in feathers of fire flying off the slab
      fx.burst({
        count: 36,
        at: rest.position,
        spread: [0.5, 0.75, 0.04],
        velocity: { radial: [2.2, 4.5], dir: [0, 1, 0], cone: 0.8, speed: [0.3, 1.2] },
        life: [0.7, 1.2],
        size: [0.1, 0.2],
        color: [GOLD, ORANGE, WHITE_HOT],
        drag: 2.2,
        gravity: 0.6,
        spin: [-4, 4],
        shape: 'feather',
        intensity: [1.4, 2.2],
      });
      fx.burst({
        count: 90,
        at: rest.position,
        spread: 0.3,
        velocity: { radial: [3, 8] },
        life: [0.35, 0.8],
        size: [0.02, 0.045],
        color: [GOLD, ORANGE, WHITE_HOT],
        drag: 2.4,
        gravity: 2.5,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3,
      });
    }, [], T_INTO);
    // the sigil brands itself into the disc, centre outwards, then cools
    tl.set(em.amp, { value: 1 }, T_INTO);
    tl.fromTo(em.burn, { value: 0 }, { value: 1.25, duration: 0.36, ease: 'power2.out', immediateRender: false }, T_INTO + 0.02);
    tl.to(em.heat, { value: 0.42, duration: 0.6, ease: 'power1.out' }, T_INTO + 0.24);
    tl.to(em.ring, { value: 0.6, duration: 0.45, ease: 'power1.out' }, T_INTO + 0.2);

    c.heroFrame(T_HERO, { color: GOLD, flareColor: '#FFD9A0' });

    // ember rain, the room cools
    tl.call(() => {
      for (const s of [-1, 1]) {
        fx.burst({
          count: 55,
          at: [s * 3.4, 3.4, -0.7],
          spread: [2.7, 0.5, 1.3],
          velocity: { dir: [s * 0.1, -1, 0.15], cone: 0.35, speed: [0.2, 0.7] },
          life: [1.1, 1.8],
          size: [0.02, 0.045],
          color: [GOLD, ORANGE, EMBER_RED],
          gravity: 1.6,
          drag: 0.5,
          shape: 'ember',
          intensity: [1.6, 2.8],
          delay: [0, 0.45],
        });
        fx.burst({
          count: 9,
          at: [s * 2.6, 3.2, -0.6],
          spread: [1.7, 0.5, 0.8],
          velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.1, 0.4] },
          life: [1.3, 1.9],
          size: [0.1, 0.18],
          color: [GOLD, ORANGE],
          gravity: 0.45,
          drag: 1.4,
          spin: [-2.5, 2.5],
          shape: 'feather',
          intensity: [1.0, 1.6],
          delay: [0, 0.35],
        });
      }
      fx.ambience(0.46, 0.6);
      fx.key({ color: KEY_WARM, intensity: 1.15, angle: 0.3, duration: 0.6 });
      fx.pedestalGlow(mixHex(GOLD, CRIMSON, 0.35), 2.6, 0.7);
      fx.post('saturation', 1.02, 0.6);
      fx.edgeGlow(ORANGE, 0.1, 0.6);
    }, [], T_COOL);
    // the brand dies down before the end of the timeline (nothing left over)
    tl.to([em.amp, em.ring], { value: 0, duration: 0.6, ease: 'power1.in' }, T_SETTLE - 0.5);

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default phoenixForce;
