import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  clamp,
  cos,
  dot,
  exp,
  float,
  floor,
  fract,
  hash,
  instanceIndex,
  length,
  max,
  mix,
  mx_noise_float,
  normalView,
  positionLocal,
  positionViewDirection,
  positionWorld,
  sign,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { PEDESTAL } from '../../engine/layout';
import { reveal, enterFrom, settle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot, createFlare, OVERLAY_FONTS, type Flare, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
 *  SOLE NERO, SPADA NERA — Anos Voldigoad (The Misfit of Demon King Academy)          ~5.7 s (+0.45 s prelude)
 * ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
 *  Black, crimson, a breath of violet. The grammar is ARROGANCE: the world tries to measure him and breaks;
 *  he summons an apocalypse… and deletes it with one stroke, because he can. Then he rises, unbothered.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.92  «FUTEKIGŌSHA»  Close, three-quarter, slow push. The vault is black; a cold key finds the
 *                ACADEMY'S MEASURING CRYSTAL (episode 1: the aptitude test) as it floats up above the pedestal.
 *                An archive read-out counts the magic power of what is coming — the digits race, the bar fills,
 *                the crystal's liquid light climbs from ice-blue to crimson… the counter overflows («#########»,
 *                «∞», «ERR»), cracks race through the facets, the crystal shivers — and SHATTERS.
 *                SFX: low mythic_rumble · stat_tick accelerating · vfx_glitch · clash_crack · mythic_glass.
 *  S2 0.92–1.52  «IL RE DEMONE»  Hard cut on the shatter flash to a wide, low angle: SPEED RAMP 0.3 — the shards
 *                hang in the air in front of the pedestal while the misfit's label slams on screen: 不適合者.
 *                Behind, in the haze, ANOS HIMSELF materialises head-first, enormous (duotone apparition, violet
 *                black on blood mist). His eyes ignite — the MAGIC EYES OF DESTRUCTION, each iris a magic circle —
 *                and whatever they look at ceases to exist: every hanging shard burns to crimson ash, the gaze
 *                alone fissures the pedestal. Caption: «Sono Anos Voldigoad, il Re Demone della Tirannia.»
 *                (暴虐の魔王 — his epithet).
 *  S3 1.52–2.10  «MAGAN»  Cut to the giant face, frontal, eyes on the upper third: the iris circles clack into
 *                place twice (rune band, tick ring, six spokes), anamorphic crimson streaks on both eyes.
 *                Fighting-game CUT-IN on the portrait's own red eyes, magic circles composited on them:
 *                破滅の魔眼 «hametsu no magan · occhi della distruzione».
 *
 *  II · MANIFESTAZIONE
 *  S4 2.10–3.00  «JIO GRAZE»  Worm's eye from the pedestal, straight up: the gaze beams four magic circles into
 *                a funnel above the table (each traces itself round, one chime a step lower), embers spiral to a
 *                point and a BLACK SUN pops out of it — 獄炎殲滅砲 — then falls through the funnel at the lens,
 *                every circle flaring as it passes. The table slabs tremble in the heat.
 *  S5 3.00–3.52  «VENUZDONOA»  Low three-quarter close on the pedestal: a pool of shadow opens under the sun and
 *                the reason-destroying sword is drawn out of it hilt first (sfxKey) — SPEED RAMP 0.28 as the black
 *                blade clears the pool, white-hot seam, runes lighting the fuller, a glint racing up the edge.
 *                理滅剣 in hollow brush type; caption «Venuzdonoa. La spada che distrugge la ragione.»
 *                It twirls up into a guard over the shoulder.
 *  S6 3.50–4.16  «IL TAGLIO»  Hard cut to a wide frontal: circles, sun, and the giant Anos glaring over them.
 *                ONE SLASH — hit-stop, the giant shudders — a black rift with burning crimson lips splits
 *                the frame through the four circles and the sun; everything the cut crossed comes apart along
 *                it, the halves slip and crumble to red-black ash; the table jumps. Chiburi (blood flicked off),
 *                the sword flips point-down and plunges back into the shadow; the giant's eyes narrow — smug —
 *                and the figure dissolves.
 *
 *  III · HERO FRAME
 *  S7 4.16–5.72  Low hero angle rising to the mythic pose: the slab rises out of the same shadow, slow and level,
 *                unbothered; warm-crimson key, HERO FRAME + title at 4.60; the Magic Eyes glint once on the
 *                portrait; a tiny tilt of the head. settle 5.50 → 5.72.
 *
 *  Source nods: the aptitude-test crystal that cannot measure him and the «misfit» label (不適合者, the title of the
 *  show) · the Magic Eyes of Destruction (破滅の魔眼) with magic-circle irises, destroying what they see · Jio Graze,
 *  the black sun of hellfire (獄炎殲滅砲) · Venuzdonoa, 理滅剣, drawn from shadow, cutting "reason" itself (his own
 *  magic, the circles, the sun) · «暴虐の魔王» · chiburi and the smug, unbothered calm.
 *
 *  Sound (sparse: the character's theme plays underneath): rumble · ticks · glass · shadow · two clacks · chimes ·
 *  flame + charge · mythic_portal (signature) + sword draw · slash + hit + glass · explosion (ash) · shadow · epic chime.
 */

type NF = THREE.Node<'float'>;
type N2 = THREE.Node<'vec2'>;
type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V2U = THREE.UniformNode<'vec2', THREE.Vector2>;
type V3 = [number, number, number];

/* ── palette (crimson comes from the roster record: Anos #D62C3A) ───────── */
const CRIMSON_FALLBACK = '#D62C3A';
const INK = '#08070C';
const BLOOD = '#6E0B16';
const HOT = '#FF7460';
const WHITE_HOT = '#FFE3DA';
const VIOLET = '#5B2A86';
const VIOLET_HI = '#8A52C8';
const ASH = '#141017';
const ASH_RED = '#3A0F17';
const WARM = '#FFE9CF';
const ICE = '#9CC4EA';
const ICE_HI = '#EAF4FF';
const PAPER = '#F2EDE4';

/* ── beats (timeline seconds; the director adds its 0.45 s prelude before 0) ── */
// S1 · the measuring crystal
const T_CRYSTAL = 0.04;
const T_READ = 0.14;
const T_FILL = 0.2;
const FILL_DUR = 0.46;
const T_CRACK = 0.5;
const T_OVER = 0.68;
const T_RATTLE = 0.7;
const T_SHATTER = 0.92;
// S2 · the giant
const T_S2 = T_SHATTER;
const T_APP = 0.95;
const APP_IN = 0.48;
const T_IGNITE = 1.28;
const T_BURN = 1.33;
// S3 · the eyes
const T_S3 = 1.52;
const T_LOCK = [1.6, 1.7] as const;
/** In on the first clack, out before the cut to S4 (2.10): the band never slides over the circle funnel. */
const T_CUTIN = 1.64;
// S4 · Jio Graze
const T_S4 = 2.1;
const T_CIRC = [2.12, 2.2, 2.28, 2.36] as const;
const TRACE_DUR = 0.24;
const T_GATHER = 2.44;
const T_POP = 2.54;
const T_DESC = 2.6;
const T_HOVER = 3.02;
// S5 · the draw
const T_S5 = 3.0;
const T_POOL = 3.02;
const T_DRAW = 3.12;
const T_DRAWN = 3.36;
const T_GUARD = 3.5;
// S6 · one slash
const T_S6 = 3.5;
const T_SWING = 3.56;
const T_CUT = 3.63;
/** First instant after the hit-stop (the master timeline crawls at 4 % during the freeze). */
const T_PART = T_CUT + 0.005;
const T_FLICK = 3.69;
const T_NARROW = 3.72;
const T_CRUMBLE = 3.73;
const T_FLIP = 3.75;
const T_PLUNGE = 3.81;
const T_APP_OUT = 3.84;
const APP_OUT = 0.36;
// S7 · hero
const T_S7 = 4.16;
const T_RISE = 4.18;
const RISE_DUR = 0.4;
const T_POOL_SHUT = 4.4;
const T_HERO = 4.6;
const T_GLINT = 4.92;
const T_TILT = 5.04;
const T_SETTLE = 5.5;

/* ── layout ──────────────────────────────────────────────────────────────── */
const TAU = Math.PI * 2;
const CRYS_Y = PEDESTAL.slabY;
/** Stacked magic circles, top → bottom: a funnel aimed down at the pedestal. `speed` in turns / s. */
const CIRCLES = [
  { R: 1.5, y: 3.75, cells: 36, seed: 3, speed: 0.05 },
  { R: 1.16, y: 3.24, cells: 28, seed: 11, speed: -0.08 },
  { R: 0.88, y: 2.82, cells: 22, seed: 23, speed: 0.12 },
  { R: 0.64, y: 2.48, cells: 16, seed: 37, speed: -0.17 },
] as const;
/** Half separation and slip of the cut halves, as fractions of a circle's radius. */
const SEP_K = 0.06;
const SLIDE_K = 0.12;
const SUN_Z = PEDESTAL.z - 0.23;
const SUN_TOP = 4.4;
const SUN_HOVER = 1.95;
const SUN_R0 = 0.46;
const SUN_R1 = 0.6;
const SUN_SIZE = 4.6;
const SUN_SEP = 0.07;
const SUN_SLIDE = 0.13;
const POOL_R = 0.78;
const RIFT_L = 11;
/** Screen angle of the cut (radians from the camera's right axis): steep, top-left → bottom-right. */
const CUT_ANGLE = -1.2;

/* the giant (apparition) and his eyes, in portrait fractions (x from the left, y from the top) */
const APP_AT: V3 = [0, 3.05, -3.9];
const APP_H = 6.4;
const IMG_EYE_L = [0.492, 0.221] as const;
const IMG_EYE_R = [0.583, 0.224] as const;
const IMG_EYES = [0.538, 0.222] as const;
/** Iris radius on the giant (world): bigger than the painted iris, so the magic circle reads. */
const IRIS_R = 0.15;
/** The giant re-staged for the cut (S6): eyes high over the circle funnel. */
const APP_S6_K = 1.45;
const APP_S6_Y = 5.3 - (0.5 - 0.222) * APP_H * APP_S6_K;
/** The same eyes on the slab face (slab units), for the closing glint. */
const SLAB_EYE_L = [-0.007, 0.216] as const;
const SLAB_EYE_R = [0.075, 0.213] as const;

/* measuring crystal */
const CRYS_BOT = -0.62;
const CRYS_TOP = 0.7;
const SHARDS = 44;

/* sword (local: hold point at the origin, blade along +y) */
const BLADE_BASE = 0.24;
const BLADE_L = 1.9;
const BLADE_W = 0.075;
const BLADE_T = 0.022;
const TIP_L = 0.34;
const TIP_Y = BLADE_BASE + BLADE_L;
const DRAWN_Y = 2.6;
const H_GUARD = new THREE.Vector3(-0.25, 2.4, PEDESTAL.z + 0.3);
const H_END = new THREE.Vector3(0.3, 1.6, PEDESTAL.z + 0.3);
const THETA_GUARD = 0.45;
const THETA_END = -2.2;

/* camera */
const EYE_Y = APP_AT[1] + (0.5 - IMG_EYES[1]) * APP_H;
const S1_A = orbit({ target: [0, 1.4, PEDESTAL.z], yaw: -27, pitch: 5, dist: 3.25, fov: 34 });
const S1_B = orbit({ target: [0, 1.42, PEDESTAL.z], yaw: -15, pitch: 2, dist: 2.55, fov: 34 });
const S2_A: CameraPose = { position: [0, 1.0, 5.3], target: [0.05, 3.0, -2.8], fov: 50 };
const S2_B: CameraPose = { position: [0.05, 1.12, 4.7], target: [0.08, 3.12, -2.8], fov: 49 };
const S3_A: CameraPose = { position: [0.32, EYE_Y - 0.3, 0.5], target: [0.2, EYE_Y - 0.36, APP_AT[2]], fov: 30 };
const S3_B: CameraPose = { position: [0.24, EYE_Y - 0.34, 0.05], target: [0.2, EYE_Y - 0.36, APP_AT[2]], fov: 29 };
const S4_A: CameraPose = { position: [0.38, 0.74, 0.66], target: [0, 3.5, -0.62], fov: 64 };
const S4_B: CameraPose = { position: [0.3, 0.76, 0.56], target: [-0.06, 3.25, -0.6], fov: 62 };
/* the draw: on the pool, then a tilt up with the rising hilt */
const S5_A: CameraPose = { position: [0.82, 1.02, 1.42], target: [0, 0.66, -0.45], fov: 40 };
const S5_A2: CameraPose = { position: [0.78, 1.0, 1.3], target: [0, 0.7, -0.45], fov: 40 };
const S5_B: CameraPose = { position: [0.98, 1.2, 1.78], target: [-0.06, 2.15, -0.5], fov: 46 };
const S6_A: CameraPose = { position: [0.4, 2.0, 5.9], target: [0, 2.75, -1.2], fov: 50 };
const S6_B: CameraPose = { position: [0.22, 2.06, 5.3], target: [0, 2.72, -1.2], fov: 50 };

interface Palette {
  crim: CU;
  viol: CU;
  hot: CU;
  ink: CU;
}

function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
}

function blendMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );
}

/* ── shared shader pieces ────────────────────────────────────────────────── */

/** Fresnel rim (fresh nodes per material). */
const fres = (k = 2.2): NF => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(k);

/**
 * One runic glyph per cell, strokes picked by hashes. `cu` runs across the cell, `cv` along it (both 0..1).
 * Shared by the iris rune bands and the magic-circle rune bands.
 */
function rune(cell: NF, cu: NF, cv: NF, seed: NF): NF {
  const k = cell.add(seed);
  const h1 = hash(k);
  const h2 = hash(k.add(17.31));
  const h3 = hash(k.add(41.77));
  const W = 0.1;
  const stroke = (d: NF): NF => smoothstep(W, W * 0.35, d);
  const stem = stroke(abs(cu.sub(h1.mul(0.44).add(0.28)))).mul(step(0.2, h2));
  const bar = stroke(abs(cv.sub(h3.mul(0.5).add(0.25)))).mul(step(0.42, h3));
  const diag = stroke(abs(cu.sub(mix(cv, float(1).sub(cv), step(0.5, h2)))).mul(0.8)).mul(step(0.64, h1));
  const cap = stroke(abs(cv.sub(0.84))).mul(step(cu, 0.55)).mul(step(0.72, h2));
  const ring = stroke(abs(length(vec2(cu.sub(0.5), cv.sub(0.5))).sub(0.2))).mul(step(h1, 0.16));
  const inCell = step(0.16, cu).mul(step(cu, 0.84)).mul(step(0.1, cv)).mul(step(cv, 0.9));
  return max(max(max(stem, bar), max(diag, cap)), ring).mul(inCell);
}

/**
 * Cut space: a plane cut by the line dot(q, n) + D = 0. Each side shows its own half shifted apart by `split`
 * (perpendicular) and `slide` (along the cut); `valid` is 0 in the gap. `d` is the signed distance before shifting.
 */
function cutSpace(q0: N2, cutN: V2U, cutD: FU, split: FU, slide: FU): { q: N2; d: NF; valid: NF } {
  const d = dot(q0, cutN).add(cutD);
  const s = sign(d);
  const tan = vec2(cutN.y.negate(), cutN.x);
  const q = q0.sub(cutN.mul(split).add(tan.mul(slide)).mul(s));
  const valid = step(split, abs(d));
  return { q, d, valid };
}

/* ── S1 · the academy's measuring crystal ────────────────────────────────── */
interface Crystal {
  mesh: THREE.Mesh;
  fill: FU;
  heat: FU;
  crack: FU;
  inten: FU;
}

/** Hexagonal bipyramid prism with flat facets. */
function crystalGeometry(): THREE.BufferGeometry {
  const pts = [
    new THREE.Vector2(0.0001, CRYS_BOT),
    new THREE.Vector2(0.2, -0.38),
    new THREE.Vector2(0.25, 0.3),
    new THREE.Vector2(0.0001, CRYS_TOP),
  ];
  const g = new THREE.LatheGeometry(pts, 6).toNonIndexed();
  g.computeVertexNormals();
  return g;
}

function makeCrystal(fx: FxScope, pal: Palette, clock: FU): Crystal {
  const fill = uniform(0);
  const heat = uniform(0);
  const crack = uniform(0);
  const inten = uniform(0);
  const ice = uniform(new THREE.Color(ICE));
  const iceHi = uniform(new THREE.Color(ICE_HI));
  const mat = blendMat(fx);
  const pl = positionLocal;
  const yN = pl.y.sub(CRYS_BOT).div(CRYS_TOP - CRYS_BOT);
  const f = fres(2.0);
  // the measured power rises inside like liquid light, turning from ice to crimson as it climbs
  const below = smoothstep(fill.add(0.02), fill.sub(0.02), yN);
  const meniscus = smoothstep(0.035, 0.0, abs(yN.sub(fill))).mul(step(0.005, fill)).mul(step(fill, 0.995));
  const swirl = mx_noise_float(vec3(pl.x.mul(7.0), pl.y.mul(5.0).sub(clock.mul(2.4)), pl.z.mul(7.0))).mul(0.5).add(0.5);
  const liquid = mix(ice, pal.crim, heat).mul(swirl.mul(1.2).add(0.45));
  // fissures: a noise-line network, opened region by region as `crack` grows
  const net = smoothstep(0.075, 0.0, abs(mx_noise_float(pl.mul(8.5).add(vec3(1.3, 7.1, 3.3)))));
  const front = mx_noise_float(pl.mul(2.4).add(vec3(4.1, 0.7, 2.2))).mul(0.5).add(0.5);
  const cracked = smoothstep(front, front.add(0.05), crack);
  const fissure = net.mul(cracked);
  const crackCol = mix(iceHi, pal.hot, heat);
  // cut-gem edges: the six facet seams and the two girdle rings (lathe uv: u around, v along the profile)
  const seamU = smoothstep(0.014, 0.0, abs(fract(uv().x.mul(6.0).add(0.5)).sub(0.5)));
  const seamV = smoothstep(0.02, 0.0, abs(fract(uv().y.mul(3.0).add(0.5)).sub(0.5))).mul(step(0.1, uv().y)).mul(step(uv().y, 0.9));
  const edges = max(seamU, seamV);
  mat.colorNode = ice
    .mul(0.1)
    .add(iceHi.mul(f.mul(0.8)))
    .add(mix(iceHi, pal.hot, heat.mul(0.7)).mul(edges.mul(1.3)))
    .add(liquid.mul(below).mul(0.95))
    .add(pal.hot.mul(meniscus.mul(2.6)))
    .add(crackCol.mul(fissure.mul(3.4)))
    .mul(inten);
  mat.opacityNode = clamp(f.mul(0.6).add(0.2).add(below.mul(0.45)).add(fissure).add(edges.mul(0.6)), 0, 1).mul(inten);
  const mesh = fx.add(new THREE.Mesh(crystalGeometry(), mat));
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  mesh.position.set(PEDESTAL.x, CRYS_Y, PEDESTAL.z);
  mesh.visible = false;
  return { mesh, fill, heat, crack, inten };
}

/* ── S1→S2 · its shards: an instanced swarm that the Magic Eyes burn to ash ── */
interface Shards {
  mesh: THREE.InstancedMesh;
  burn: FU;
  inten: FU;
  /** Live positions (x, y, z per shard). */
  pos: Float32Array;
  launch(center: THREE.Vector3): void;
  stop(): void;
}

function makeShards(fx: FxScope, pal: Palette): Shards {
  const burn = uniform(0);
  const inten = uniform(1);
  const geo = new THREE.OctahedronGeometry(1, 0).toNonIndexed();
  geo.computeVertexNormals();
  const mat = blendMat(fx);
  const id = float(instanceIndex);
  const h = hash(id.mul(3.7).add(0.3));
  const f = fres(1.6);
  // each shard burns from its own noise, staggered per instance: an ember front eats it
  const n = mx_noise_float(positionLocal.mul(2.6).add(vec3(h.mul(17.0), h.mul(5.0), 0.0))).mul(0.5).add(0.5);
  const th = burn.mul(1.6).sub(h.mul(0.6));
  const alive = smoothstep(th, th.add(0.08), n);
  const ember = smoothstep(0.1, 0.0, abs(n.sub(th))).mul(step(0.001, burn));
  const glint = smoothstep(0.82, 1.0, f).mul(1.4);
  const ice = uniform(new THREE.Color(ICE));
  const iceHi = uniform(new THREE.Color(ICE_HI));
  mat.colorNode = ice
    .mul(0.35)
    .add(iceHi.mul(f.mul(1.1).add(glint)))
    .mul(alive)
    .add(pal.crim.mul(ember.mul(3.5)))
    .add(pal.hot.mul(ember.mul(1.6)))
    .mul(inten);
  mat.opacityNode = clamp(f.mul(0.55).add(0.4).mul(alive).add(ember), 0, 1).mul(inten);
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, SHARDS)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 21;
  mesh.visible = false;

  const pos = new Float32Array(SHARDS * 3);
  const vel = new Float32Array(SHARDS * 3);
  const axis = new Float32Array(SHARDS * 3);
  const scl = new Float32Array(SHARDS * 3);
  const ang = new Float32Array(SHARDS);
  const spin = new Float32Array(SHARDS);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const ax = new THREE.Vector3();
  let active = false;
  const DRAG = 2.4;
  const G = 0.9;

  const write = (): void => {
    for (let i = 0; i < SHARDS; i++) {
      const j = i * 3;
      p.set(pos[j]!, pos[j + 1]!, pos[j + 2]!);
      ax.set(axis[j]!, axis[j + 1]!, axis[j + 2]!);
      q.setFromAxisAngle(ax, ang[i]!);
      s.set(scl[j]!, scl[j + 1]!, scl[j + 2]!);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  fx.onUpdate((dt) => {
    if (!active) return;
    const k = Math.exp(-DRAG * dt);
    for (let i = 0; i < SHARDS; i++) {
      const j = i * 3;
      vel[j] = vel[j]! * k;
      vel[j + 1] = vel[j + 1]! * k - G * dt;
      vel[j + 2] = vel[j + 2]! * k;
      pos[j] = pos[j]! + vel[j]! * dt;
      pos[j + 1] = pos[j + 1]! + vel[j + 1]! * dt;
      pos[j + 2] = pos[j + 2]! + vel[j + 2]! * dt;
      ang[i] = ang[i]! + spin[i]! * dt;
    }
    write();
  });

  return {
    mesh,
    burn,
    inten,
    pos,
    launch(c: THREE.Vector3) {
      for (let i = 0; i < SHARDS; i++) {
        const j = i * 3;
        const a = Math.random() * TAU;
        const yy = CRYS_BOT * 0.8 + Math.random() * (CRYS_TOP - CRYS_BOT) * 0.8;
        const rr = 0.05 + Math.random() * 0.18;
        pos[j] = c.x + Math.cos(a) * rr;
        pos[j + 1] = c.y + yy;
        pos[j + 2] = c.z + Math.sin(a) * rr;
        const sp = 1.6 + Math.random() * 3.2;
        vel[j] = Math.cos(a) * sp;
        vel[j + 1] = yy * 2.2 + (Math.random() - 0.3) * 1.6;
        // a bias towards the players: the glass comes at the lens
        vel[j + 2] = Math.sin(a) * sp * 0.7 + 0.8 + Math.random() * 1.2;
        ax.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
        axis[j] = ax.x;
        axis[j + 1] = ax.y;
        axis[j + 2] = ax.z;
        const big = Math.random() < 0.25 ? 1.8 : 1;
        scl[j] = (0.025 + Math.random() * 0.035) * big;
        scl[j + 1] = (0.06 + Math.random() * 0.09) * big;
        scl[j + 2] = (0.012 + Math.random() * 0.02) * big;
        ang[i] = Math.random() * TAU;
        spin[i] = (Math.random() - 0.5) * 16;
      }
      active = true;
      mesh.visible = true;
      write();
    },
    stop() {
      active = false;
      mesh.visible = false;
    },
  };
}

/* ── the Magic Eyes of Destruction: magic-circle irises on the giant's own eyes ───── */
interface Irises {
  meshes: THREE.Mesh[];
  open: FU;
  inten: FU;
  spin: FU;
}

function makeIrises(fx: FxScope, pal: Palette, parent: THREE.Object3D, spots: readonly (readonly [number, number])[]): Irises {
  const open = uniform(0);
  const inten = uniform(0);
  const spin = uniform(0);
  const mat = additiveMat(fx);
  const K = 2.8;
  const ip = uv().sub(0.5).mul(K);
  const r = length(ip);
  // almond lids around the circle: `open` 1 = wide (the whole circle), ~0.35 = a narrowed, smug glare
  const xx = ip.x.div(1.34);
  const lid = open.mul(1.2).mul(float(1).sub(xx.mul(xx)).max(0.0).pow(0.6));
  const inEye = smoothstep(0.0, 0.06, lid.sub(abs(ip.y)));
  const opened = smoothstep(0.0, 0.05, open);
  const dirv = ip.div(r.max(1e-4));
  const aT = atan(ip.y, ip.x).div(TAU);
  const disk = smoothstep(1.03, 0.98, r);
  const ringO = smoothstep(0.06, 0.0, abs(r.sub(1.0)));
  const ring2 = smoothstep(0.028, 0.0, abs(r.sub(0.9)));
  const xr = aT.add(spin).mul(18.0);
  const runes = rune(floor(xr), fract(xr), r.sub(0.62).div(0.25), float(7.0));
  const ring3 = smoothstep(0.026, 0.0, abs(r.sub(0.585)));
  const xt = aT.sub(spin.mul(2.0)).mul(40.0);
  const ticks = smoothstep(0.16, 0.05, abs(fract(xt).sub(0.5))).mul(step(0.455, r)).mul(step(r, 0.55));
  const xs = aT.add(spin.mul(0.6)).mul(6.0);
  const spokes = smoothstep(0.1, 0.02, abs(fract(xs).sub(0.5))).mul(step(0.27, r)).mul(step(r, 0.43));
  const pupil = smoothstep(0.21, 0.24, r);
  const pupilRim = smoothstep(0.035, 0.0, abs(r.sub(0.25)));
  const fibres = mx_noise_float(vec3(dirv.mul(5.0), r.mul(4.0))).mul(0.35).add(0.65);
  const fill = smoothstep(0.26, 0.4, r).mul(disk).mul(fibres);
  const lines = ringO
    .mul(1.4)
    .add(ring2.mul(0.8))
    .add(runes)
    .add(ring3.mul(0.7))
    .add(ticks.mul(0.8))
    .add(spokes.mul(0.7))
    .mul(disk)
    .mul(pupil)
    .add(pupilRim.mul(1.3));
  const halo = exp(r.mul(-2.4)).mul(smoothstep(0.9, 1.25, r)).mul(0.45);
  mat.colorNode = pal.crim
    .mul(lines.add(0.06).mul(inEye))
    .add(pal.viol.mul(fill.mul(0.4).mul(inEye)))
    .add(pal.hot.mul(ringO.add(pupilRim).mul(disk).mul(0.6).mul(inEye)))
    .add(pal.crim.mul(halo.mul(opened)))
    .mul(inten);
  const meshes: THREE.Mesh[] = [];
  for (const [x, y] of spots) {
    const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(IRIS_R * K, IRIS_R * K), mat), parent);
    mesh.position.set(x, y, 0.02);
    mesh.renderOrder = -1;
    mesh.frustumCulled = false;
    meshes.push(mesh);
  }
  return { meshes, open, inten, spin };
}

/* ── a stacked magic circle (one graph for all four: everything per-layer is a uniform) ── */
interface Circle {
  mesh: THREE.Mesh;
  center: THREE.Vector3;
  R: number;
  y: number;
  speed: number;
  trace: FU;
  inten: FU;
  flare: FU;
  spin: FU;
  split: FU;
  slide: FU;
  burn: FU;
  edge: FU;
  cutD: FU;
  cutN: V2U;
}

function makeCircle(fx: FxScope, pal: Palette, o: (typeof CIRCLES)[number], center: THREE.Vector3): Circle {
  const size = o.R * 2.5;
  const trace = uniform(0);
  const inten = uniform(0);
  const flare = uniform(0);
  const spin = uniform(0);
  const split = uniform(0);
  const slide = uniform(0);
  const burn = uniform(-0.1);
  const edge = uniform(0);
  const cutD = uniform(0);
  const cutN = uniform(new THREE.Vector2(0, 1));
  const Ru = uniform(o.R);
  const sizeU = uniform(size);
  const cellsU = uniform(o.cells);
  const seedU = uniform(o.seed);
  const mat = additiveMat(fx);
  const { q, d, valid } = cutSpace(uv().sub(0.5).mul(sizeU), cutN, cutD, split, slide);
  const qn = q.div(Ru);
  const r = length(qn);
  const aT = atan(qn.y, qn.x).div(TAU);
  const ringAt = (r0: number, w: number): NF => smoothstep(w, 0.0, abs(r.sub(r0)));
  const rings = ringAt(1.0, 0.014)
    .add(ringAt(0.955, 0.007).mul(0.7))
    .add(ringAt(0.78, 0.008))
    .add(ringAt(0.64, 0.006))
    .add(ringAt(0.3, 0.008))
    .add(ringAt(0.12, 0.01).mul(0.8));
  // rune band (turns with the layer), tick ring (turns faster, the other way)
  const xr = aT.add(spin).mul(cellsU);
  const runes = rune(floor(xr), fract(xr), r.sub(0.8).div(0.13), seedU);
  const xt = aT.sub(spin.mul(1.6)).mul(cellsU.mul(2.0));
  const ticks = smoothstep(0.14, 0.05, abs(fract(xt).sub(0.5))).mul(step(0.665, r)).mul(step(r, 0.765));
  // hexagram inscribed in r = 0.6, counter-rotating
  const ph = spin.mul(-0.7 * TAU);
  const cs = cos(ph);
  const sn = sin(ph);
  const qr = vec2(qn.x.mul(cs).sub(qn.y.mul(sn)), qn.x.mul(sn).add(qn.y.mul(cs)));
  let hex: NF = float(0);
  for (let k = 0; k < 6; k++) {
    const a = Math.PI / 6 + (k * Math.PI) / 3;
    const nx = Math.cos(a);
    const ny = Math.sin(a);
    const dk = abs(dot(qr, vec2(nx, ny)).sub(0.3));
    const tk = abs(dot(qr, vec2(-ny, nx)));
    hex = max(hex, smoothstep(0.009, 0.0, dk).mul(step(tk, 0.52)));
  }
  // trace-in: rings follow the pen, runes lag behind it, the hexagram fills in last
  const aN = fract(aT.add(0.25));
  const drawn = step(aN, trace);
  const runeDrawn = step(aN, trace.mul(1.3).sub(0.3));
  const hexDrawn = smoothstep(0.5, 0.95, trace);
  const lead = smoothstep(0.04, 0.0, abs(aN.sub(trace))).mul(step(0.001, trace)).mul(step(trace, 0.995)).mul(step(0.6, r)).mul(step(r, 1.03));
  // crumble: a noise front eats the layer, its edge burning crimson-white
  const n = mx_noise_float(vec3(qn.mul(2.8), seedU)).mul(0.5).add(0.5);
  const alive = smoothstep(burn.sub(0.07), burn, n);
  const ember = smoothstep(0.07, 0.0, abs(n.sub(burn))).mul(step(-0.02, burn));
  const disk = step(r, 1.03);
  const fill = smoothstep(1.0, 0.1, r).mul(0.05).mul(disk);
  const crimM = rings.mul(drawn).add(hex.mul(hexDrawn).mul(0.85));
  const violM = runes.mul(runeDrawn).add(ticks.mul(drawn).mul(0.7)).add(fill);
  const boost = inten.mul(flare.mul(1.6).add(1.0));
  const cutGlow = smoothstep(0.04, 0.0, abs(d).sub(split)).mul(edge).mul(disk);
  mat.colorNode = pal.crim
    .mul(crimM)
    .add(pal.viol.mul(violM))
    .mul(boost)
    .mul(alive)
    .add(pal.hot.mul(lead.mul(2.5).mul(inten)))
    .add(pal.hot.mul(ember.mul(crimM.add(violM).add(fill.mul(3.0))).mul(4.0).mul(inten)))
    .add(pal.hot.mul(cutGlow.mul(5.0)));
  mat.opacityNode = valid.mul(step(r, 1.06));
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat));
  mesh.position.copy(center);
  mesh.rotation.x = -Math.PI / 2;
  mesh.frustumCulled = false;
  return { mesh, center, R: o.R, y: center.y, speed: o.speed, trace, inten, flare, spin, split, slide, burn, edge, cutD, cutN };
}

/* ── JIO GRAZE: the black sun (ink disc + additive corona, billboarded, cut like the circles) ── */
interface Sun {
  group: THREE.Group;
  radius: FU;
  fade: FU;
  corona: FU;
  cutN: V2U;
  split: FU;
  slide: FU;
  burn: FU;
  edge: FU;
}

function makeSun(fx: FxScope, pal: Palette, clock: FU): Sun {
  const radius = uniform(0.0001);
  const fade = uniform(0);
  const corona = uniform(0);
  const cutN = uniform(new THREE.Vector2(0, 1));
  const cutD = uniform(0);
  const split = uniform(0);
  const slide = uniform(0);
  const burn = uniform(-0.1);
  const edge = uniform(0);
  const group = new THREE.Group();

  // the disc: ink, a thin crimson limb, a slow violet churn inside; normal-blended so it eats the light behind it
  const discMat = blendMat(fx);
  {
    const { q, d, valid } = cutSpace(uv().sub(0.5).mul(SUN_SIZE), cutN, cutD, split, slide);
    const qs = q.div(radius);
    const rn = length(qs);
    const disc = smoothstep(1.0, 0.975, rn);
    const limb = smoothstep(0.07, 0.0, abs(rn.sub(0.975))).add(smoothstep(0.55, 1.0, rn).mul(0.18));
    const churn = mx_noise_float(vec3(qs.mul(2.2), clock.mul(0.7))).mul(0.5).add(0.5);
    const n = mx_noise_float(vec3(qs.mul(2.6), 3.3)).mul(0.5).add(0.5);
    const alive = smoothstep(burn.sub(0.07), burn, n);
    const ember = smoothstep(0.08, 0.0, abs(n.sub(burn))).mul(step(-0.02, burn));
    const cutGlow = smoothstep(0.035, 0.0, abs(d).sub(split)).mul(edge);
    discMat.colorNode = pal.ink
      .mul(0.55)
      .add(pal.viol.mul(churn.pow(3.0).mul(0.22)))
      .add(pal.crim.mul(limb.mul(2.6)))
      .add(pal.hot.mul(ember.mul(4.0).add(cutGlow.mul(4.0))));
    discMat.opacityNode = disc.mul(alive.add(ember).min(1.0)).add(cutGlow.mul(disc)).min(1.0).mul(valid).mul(fade);
  }
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(SUN_SIZE, SUN_SIZE), discMat);
  disc.renderOrder = 21;
  disc.frustumCulled = false;
  group.add(disc);

  // the corona: flame tongues licking out of the limb, hot at the edge, crimson, then violet
  const coronaMat = additiveMat(fx);
  {
    const { q, valid } = cutSpace(uv().sub(0.5).mul(SUN_SIZE), cutN, cutD, split, slide);
    const r = length(q);
    const rn = r.div(radius);
    const dirv = q.div(r.max(1e-4));
    const f1 = mx_noise_float(vec3(dirv.mul(3.2), rn.mul(1.8).sub(clock.mul(1.7)))).mul(0.5).add(0.5);
    const f2 = mx_noise_float(vec3(dirv.mul(8.5).add(5.1), rn.mul(3.6).sub(clock.mul(2.6)))).mul(0.5).add(0.5);
    const tongues = smoothstep(0.32, 0.92, f1.mul(0.7).add(f2.mul(0.45)));
    const outside = smoothstep(0.96, 1.02, rn);
    const reach = float(1).div(rn.max(1.0)).pow(2.2);
    const extent = smoothstep(tongues.mul(1.3).add(1.9), 1.0, rn);
    const glow = reach.mul(tongues.mul(1.1).add(0.3)).mul(extent).mul(outside);
    const tint = mix(mix(pal.hot, pal.crim, smoothstep(1.0, 1.3, rn)), pal.viol, smoothstep(1.45, 2.4, rn));
    const dying = float(1).sub(burn.max(0.0).mul(1.4)).max(0.0);
    coronaMat.colorNode = tint.mul(glow).mul(corona).mul(dying).mul(valid);
  }
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(SUN_SIZE, SUN_SIZE), coronaMat);
  halo.renderOrder = 22;
  halo.frustumCulled = false;
  group.add(halo);

  fx.add(group);
  group.position.set(PEDESTAL.x, SUN_TOP, SUN_Z);
  return { group, radius, fade, corona, cutN, split, slide, burn, edge };
}

/* ── the shadow pool on the pedestal disc ────────────────────────────────── */
interface Pool {
  mesh: THREE.Mesh;
  open: FU;
  rim: FU;
}

function makePool(fx: FxScope, pal: Palette, clock: FU): Pool {
  const open = uniform(0);
  const rim = uniform(0);
  const mat = blendMat(fx);
  const q = uv().sub(0.5).mul(POOL_R * 2.6);
  const r = length(q);
  const dirv = q.div(r.max(1e-4));
  const wob = mx_noise_float(vec3(dirv.mul(2.4), clock.mul(0.9))).mul(0.5).add(0.5);
  const R = open.mul(POOL_R).mul(wob.mul(0.3).add(0.82)).max(0.001);
  const on = step(0.001, open);
  const body = smoothstep(R, R.mul(0.55), r).mul(on);
  const rimLine = smoothstep(0.035, 0.0, abs(r.sub(R.mul(0.9)))).mul(rim).mul(on);
  const churn = mx_noise_float(vec3(q.mul(3.0), clock.mul(0.6))).mul(0.5).add(0.5);
  mat.colorNode = pal.ink
    .mul(0.25)
    .add(pal.viol.mul(churn.pow(3.0).mul(0.3).mul(body)))
    .add(pal.crim.mul(rimLine.mul(3.0)));
  mat.opacityNode = max(body.mul(0.97), rimLine).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(POOL_R * 2.6, POOL_R * 2.6), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 18;
  mesh.frustumCulled = false;
  return { mesh, open, rim };
}

/* ── the rift: a black cut with burning crimson lips (normal-blended, over the crimson slash) ── */
interface Rift {
  mesh: THREE.Mesh;
  head: FU;
  width: FU;
  fade: FU;
}

function makeRift(fx: FxScope, pal: Palette): Rift {
  const head = uniform(0);
  const width = uniform(1);
  const fade = uniform(0);
  const mat = blendMat(fx);
  const u = uv().x;
  const across = abs(uv().y.sub(0.5)).mul(2.0);
  const prof = sin(u.mul(Math.PI)).max(0.0).pow(0.6).mul(width);
  const core = smoothstep(prof.mul(0.42).add(0.001), prof.mul(0.18), across);
  const lips = smoothstep(0.12, 0.0, abs(across.sub(prof.mul(0.42)))).mul(step(0.01, prof));
  const reach = smoothstep(head, head.sub(0.03), u);
  mat.colorNode = mix(pal.ink.mul(0.3), pal.crim.mul(3.2), lips);
  mat.opacityNode = max(core, lips.mul(0.85)).mul(reach).mul(fade).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(RIFT_L, 0.34, 64, 1), mat));
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  return { mesh, head, width, fade };
}

/* ── Venuzdonoa ──────────────────────────────────────────────────────────── */

/** Diamond-section blade along +y (uv.x: 0 left edge · 0.5 ridge · 1 right edge; uv.y: base → tip). */
function bladeGeometry(): THREE.BufferGeometry {
  const N = 16;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const yt = BLADE_L - TIP_L;
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    const y = s * BLADE_L;
    const hw = y <= yt ? BLADE_W * (1 - 0.16 * (y / yt)) : BLADE_W * 0.84 * Math.max(0, (BLADE_L - y) / TIP_L);
    const t = BLADE_T * (hw / BLADE_W) * (1 - 0.3 * s);
    pos.push(-hw, y, 0, 0, y, t, hw, y, 0, 0, y, -t);
    uvs.push(0, s, 0.5, s, 1, s, 0.5, s);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 4;
    const b = a + 4;
    for (let k = 0; k < 4; k++) {
      const k2 = (k + 1) % 4;
      idx.push(a + k, b + k, a + k2, a + k2, b + k, b + k2);
    }
  }
  idx.push(0, 1, 2, 0, 2, 3);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  g.translate(0, BLADE_BASE, 0);
  return g;
}

/** A down-swept, demonic crossguard. */
function guardGeometry(): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(-0.3, -0.045);
  sh.lineTo(-0.2, 0.0);
  sh.lineTo(-0.07, 0.025);
  sh.lineTo(0, 0.065);
  sh.lineTo(0.07, 0.025);
  sh.lineTo(0.2, 0.0);
  sh.lineTo(0.3, -0.045);
  sh.lineTo(0.17, -0.025);
  sh.lineTo(0.05, -0.04);
  sh.lineTo(0, -0.06);
  sh.lineTo(-0.05, -0.04);
  sh.lineTo(-0.17, -0.025);
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.05, bevelEnabled: false });
  g.translate(0, 0.2, -0.025);
  return g;
}

interface Sword {
  group: THREE.Group;
  tip: THREE.Object3D;
  clipY: FU;
  edgeI: FU;
  charge: FU;
  glint: FU;
  rimI: FU;
  gemI: FU;
}

function makeSword(fx: FxScope, pal: Palette, clipAt: number): Sword {
  const clipY = uniform(clipAt);
  const edgeI = uniform(0.5);
  const charge = uniform(0);
  const glint = uniform(-1);
  const rimI = uniform(0.6);
  const gemI = uniform(1.5);
  // the white-hot seam where metal leaves the pool (fresh nodes per material)
  const seam = (): NF => smoothstep(0.07, 0.0, positionWorld.y.sub(clipY));

  const bladeMat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
  {
    const by = uv().y;
    const across = abs(uv().x.sub(0.5)).mul(2.0);
    const edge = smoothstep(0.7, 1.0, across);
    const xr = by.mul(24.0);
    const runeOn = step(0.32, hash(floor(xr).add(3.0)))
      .mul(smoothstep(0.36, 0.22, abs(fract(xr).sub(0.5))))
      .mul(smoothstep(0.3, 0.12, across))
      .mul(step(by, 0.86))
      .mul(step(0.04, by));
    const lit = smoothstep(charge, charge.sub(0.05), by);
    const band = smoothstep(0.07, 0.0, abs(by.sub(glint)));
    const f = fres();
    bladeMat.colorNode = pal.ink
      .mul(0.4)
      .add(pal.viol.mul(f.mul(0.55)))
      .add(pal.crim.mul(edge.mul(edgeI).add(runeOn.mul(lit).mul(1.8)).add(f.mul(rimI).mul(0.5))))
      .add(pal.hot.mul(band.mul(3.0).add(seam().mul(3.5))));
    bladeMat.maskNode = positionWorld.y.greaterThan(clipY);
  }
  const hiltMat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
  {
    const f = fres();
    hiltMat.colorNode = pal.ink
      .mul(0.5)
      .add(pal.viol.mul(f.mul(rimI).mul(0.9)))
      .add(pal.crim.mul(f.mul(0.25)))
      .add(pal.hot.mul(seam().mul(3.0)));
    hiltMat.maskNode = positionWorld.y.greaterThan(clipY);
  }
  const gemMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  gemMat.colorNode = pal.crim.mul(gemI).add(pal.hot.mul(fres().mul(gemI)));
  gemMat.maskNode = positionWorld.y.greaterThan(clipY);

  const group = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y = 0, z = 0): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(0, y, z);
    m.frustumCulled = false;
    group.add(m);
    return m;
  };
  add(bladeGeometry(), bladeMat);
  add(guardGeometry(), hiltMat);
  add(new THREE.CylinderGeometry(0.026, 0.03, 0.36, 10), hiltMat);
  add(new THREE.OctahedronGeometry(0.055), hiltMat, -0.23).scale.y = 1.3;
  add(new THREE.OctahedronGeometry(0.032), gemMat, 0.205, 0.03).scale.z = 0.5;
  const tip = new THREE.Object3D();
  tip.position.set(0, TIP_Y - 0.12, 0);
  group.add(tip);
  fx.add(group);
  return { group, tip, clipY, edgeI, charge, glint, rimI, gemI };
}

/* ── the archive's read-out (S1): a mono counter that cannot count him ───── */
interface Readout {
  panel: HTMLDivElement;
  num: HTMLDivElement;
  bar: HTMLDivElement;
  foot: HTMLDivElement;
}

function makeReadout(fx: FxScope): Readout {
  const root = overlayRoot(fx);
  const mono = OVERLAY_FONTS.mono;
  const panel = el(
    'div',
    {
      position: 'absolute',
      left: '6.5vw',
      top: '31vh',
      width: '30vw',
      opacity: '0',
      fontFamily: mono,
      color: PAPER,
      borderTop: `1px solid rgba(242,237,228,0.75)`,
      borderBottom: `1px solid rgba(242,237,228,0.3)`,
      padding: '1.2vh 0 1.3vh',
      textShadow: '0 0 14px rgba(0,0,0,0.8)',
    },
    root,
  );
  const head = el('div', { fontSize: '1.45vh', letterSpacing: '0.24em', textTransform: 'uppercase', opacity: '0.72' }, panel);
  head.textContent = 'Archivio · potere magico';
  const num = el(
    'div',
    { fontSize: '6vh', fontWeight: '700', letterSpacing: '0.02em', lineHeight: '1.12', margin: '0.5vh 0 0.9vh', whiteSpace: 'nowrap' },
    panel,
  );
  num.textContent = '0 000 000';
  const track = el('div', { position: 'relative', height: '0.6vh', background: 'rgba(242,237,228,0.14)' }, panel);
  const bar = el('div', { position: 'absolute', left: '0', top: '0', bottom: '0', width: '0%', background: PAPER }, track);
  const foot = el('div', { fontSize: '1.3vh', letterSpacing: '0.2em', marginTop: '0.9vh', opacity: '0.62', textTransform: 'uppercase', color: PAPER }, panel);
  foot.textContent = 'soggetto 01 · classe: ?';
  return { panel, num, bar, foot };
}

const venuzdonoa: CinematicDef = {
  id: 'venuzdonoa',
  title: 'SOLE NERO, SPADA NERA',
  subtitle: 'Anos Voldigoad — Persino la ragione si inchina al Re Demone.',
  owner: 'anos-voldigoad',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, colors, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const cam = fx.camera;
    const CRIM = colors.secondaryHex || CRIMSON_FALLBACK;
    const sigKey = character.vfx.sfxKey || 'mythic_portal';
    const pal: Palette = {
      crim: uniform(new THREE.Color(CRIM)),
      viol: uniform(new THREE.Color(VIOLET)),
      hot: uniform(new THREE.Color(HOT)),
      ink: uniform(new THREE.Color(INK)),
    };
    const clock = uniform(0);
    const poolY = pedestalTop.y + 0.014;

    /* ── build everything up-front (every program compiles during the prelude) ── */
    const crystal = makeCrystal(fx, pal, clock);
    const shards = makeShards(fx, pal);
    const readout = makeReadout(fx);
    const circles = CIRCLES.map((o) => makeCircle(fx, pal, o, new THREE.Vector3(PEDESTAL.x, o.y, PEDESTAL.z)));
    circles.forEach((ci, i) => (ci.mesh.renderOrder = 22 + i));
    const sun = makeSun(fx, pal, clock);
    const pool = makePool(fx, pal, clock);
    pool.mesh.position.set(pedestalTop.x, poolY, pedestalTop.z);
    const rift = makeRift(fx, pal);
    const sword = makeSword(fx, pal, poolY + 0.002);
    // the sword waits point-down inside the shadow, entirely below the pool (clipped)
    sword.group.position.set(pedestalTop.x, -0.2, pedestalTop.z + 0.1);
    sword.group.rotation.z = Math.PI;

    /* the giant: Anos in the haze, violet-black on blood mist, head first; out right after the cut */
    const giant = c.apparition(T_APP, {
      look: 'duotone',
      colorA: '#140A1C',
      colorB: '#A3202E',
      at: APP_AT,
      height: APP_H,
      from: 'down',
      in: APP_IN,
      hold: T_APP_OUT - T_APP - APP_IN,
      out: APP_OUT,
      intensity: 0.92,
    });
    // a slow rise while he looms (S2–S5); for the cut (S6) he is staged higher and larger, glaring over the circles
    tl.fromTo(giant.mesh.position, { y: APP_AT[1] - 0.1 }, { y: APP_AT[1] + 0.12, duration: T_S6 - T_APP, ease: 'sine.inOut', immediateRender: false }, T_APP);
    tl.fromTo(giant.mesh.scale, { x: 0.95, y: 0.95 }, { x: 1, y: 1, duration: APP_IN + 0.3, ease: 'power2.out', immediateRender: false }, T_APP);
    tl.set(giant.mesh.position, { y: APP_S6_Y }, T_S6);
    tl.set(giant.mesh.scale, { x: APP_S6_K, y: APP_S6_K }, T_S6);
    tl.to(giant.mesh.position, { y: APP_S6_Y + 0.15, duration: T_APP_OUT + APP_OUT - T_S6, ease: 'sine.out' }, T_S6 + 0.001);
    tl.set(giant.intensity, { value: 1.25 }, T_S6);
    const W = giant.width;
    const eyeLocal = (p: readonly [number, number]): readonly [number, number] => [(p[0] - 0.5) * W, (0.5 - p[1]) * APP_H];
    const irises = makeIrises(fx, pal, giant.mesh, [eyeLocal(IMG_EYE_L), eyeLocal(IMG_EYE_R)]);
    // anamorphic streaks riding the two eyes (positioned every frame from the irises)
    const eyeFlares: Flare[] = irises.meshes.map(() => createFlare(fx, [0, 0, 0], { color: '#FF5A4E', width: 3.4, height: 0.32, intensity: 2.2 }));

    const st = { spin: 1, eyeSpin: 0, sunOn: 0 };
    const eyeW = new THREE.Vector3();
    fx.onUpdate((dt) => {
      clock.value += dt;
      crystal.mesh.rotation.y += dt * 0.7;
      sun.group.quaternion.copy(cam.quaternion);
      const sy = sun.group.position.y;
      for (const ci of circles) {
        ci.spin.value += dt * ci.speed * st.spin;
        const k = 1 - Math.abs(sy - ci.y) / 0.45;
        ci.flare.value = st.sunOn * (k > 0 ? k : 0);
      }
      irises.spin.value += dt * st.eyeSpin;
      for (let i = 0; i < eyeFlares.length; i++) {
        irises.meshes[i]!.getWorldPosition(eyeW);
        eyeFlares[i]!.mesh.position.copy(eyeW);
      }
    });

    // scratch (only touched inside tl.call spawns)
    const S0 = new THREE.Vector3();
    const camR = new THREE.Vector3();
    const camU = new THREE.Vector3();
    const D = new THREE.Vector3();
    const P = new THREE.Vector3();
    const N = new THREE.Vector3();
    const V = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    const pt = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const eyeA = new THREE.Vector3();
    const eyeB = new THREE.Vector3();
    const crysC = new THREE.Vector3(PEDESTAL.x, CRYS_Y, PEDESTAL.z);
    const sunTop = new THREE.Vector3(PEDESTAL.x, SUN_TOP, SUN_Z);
    const poolC = new THREE.Vector3(pedestalTop.x, poolY + 0.02, pedestalTop.z);
    let stopBlack: (() => void) | null = null;
    let stopEmbers: (() => void) | null = null;
    let stopTrail: ((fade?: number) => void) | null = null;

    /** The cut halves of a circle crumble into red-black ash (spawned along its rings, staggered over the burn). */
    const crumbleCircle = (ci: Circle): void => {
      const n = ci.cutN.value;
      const tx = -n.y;
      const ty = n.x;
      const sep = ci.R * SEP_K;
      const sl = ci.R * SLIDE_K;
      for (let k = 0; k < 22; k++) {
        const phi = Math.random() * TAU;
        const rr = ci.R * (k % 3 === 0 ? 0.62 : k % 3 === 1 ? 0.84 : 1.0);
        let qx = Math.cos(phi) * rr;
        let qy = Math.sin(phi) * rr;
        const s = qx * n.x + qy * n.y + ci.cutD.value >= 0 ? 1 : -1;
        qx += s * (n.x * sep + tx * sl);
        qy += s * (n.y * sep + ty * sl);
        pt.set(ci.center.x + qx, ci.y, ci.center.z - qy);
        dir.set(s * n.x, -0.4, -s * n.y);
        const delay: [number, number] = [k * 0.012, k * 0.012 + 0.08];
        fx.burst({
          count: 2,
          at: pt,
          spread: 0.05,
          velocity: { dir, cone: 0.7, speed: [0.15, 0.5] },
          life: [0.7, 1.0],
          size: [0.12, 0.24],
          endScale: 2.2,
          color: [ASH, ASH_RED, ASH],
          gravity: 0.5,
          drag: 1.6,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.55, 0.8],
          delay,
        });
        fx.burst({
          count: 2,
          at: pt,
          spread: 0.04,
          velocity: { dir, cone: 0.9, speed: [0.3, 1.1] },
          life: [0.45, 0.85],
          size: [0.016, 0.034],
          color: [CRIM, HOT, BLOOD],
          gravity: 0.9,
          drag: 1.2,
          shape: 'ember',
          intensity: [2, 3.2],
          delay,
        });
        if (k % 2 === 0)
          fx.burst({
            count: 1,
            at: pt,
            spread: 0.03,
            velocity: { dir, cone: 0.6, speed: [0.3, 0.9] },
            life: [0.6, 0.9],
            size: [0.04, 0.07],
            color: [ASH, ASH_RED],
            gravity: 2.4,
            drag: 0.8,
            shape: 'shard',
            spin: [-9, 9],
            blend: 'alpha',
            intensity: 0.9,
            delay,
          });
      }
    };

    /** The two halves of the black sun crumble (camera-plane frame saved at the cut). */
    const crumbleSun = (): void => {
      const R = sun.radius.value;
      const nx = sun.cutN.value.x;
      const ny = sun.cutN.value.y;
      for (let k = 0; k < 32; k++) {
        const a = Math.random() * TAU;
        const rr = R * Math.sqrt(Math.random());
        let lx = Math.cos(a) * rr;
        let ly = Math.sin(a) * rr;
        const s = lx * nx + ly * ny >= 0 ? 1 : -1;
        lx += s * (nx * SUN_SEP - ny * SUN_SLIDE);
        ly += s * (ny * SUN_SEP + nx * SUN_SLIDE);
        pt.copy(S0).addScaledVector(camR, lx).addScaledVector(camU, ly);
        dir.copy(camR).multiplyScalar(s * nx).addScaledVector(camU, s * ny);
        const delay: [number, number] = [k * 0.008, k * 0.008 + 0.06];
        fx.burst({
          count: 2,
          at: pt,
          spread: 0.06,
          velocity: { dir, cone: 0.9, speed: [0.2, 0.7] },
          life: [0.6, 0.95],
          size: [0.18, 0.34],
          endScale: 2.0,
          color: [ASH, ASH_RED, INK],
          gravity: 0.35,
          drag: 1.4,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.6, 0.85],
          delay,
        });
        fx.burst({
          count: 3,
          at: pt,
          spread: 0.05,
          velocity: { dir, cone: 1.2, speed: [0.5, 1.6] },
          life: [0.35, 0.75],
          size: [0.016, 0.036],
          color: [CRIM, HOT, VIOLET_HI],
          gravity: 0.6,
          drag: 1.1,
          shape: 'ember',
          intensity: [2.2, 3.4],
          delay,
        });
        if (k % 3 === 0)
          fx.burst({
            count: 1,
            at: pt,
            velocity: { dir, cone: 0.8, speed: [0.6, 1.4] },
            life: [0.5, 0.8],
            size: [0.05, 0.09],
            color: INK,
            gravity: 3,
            drag: 0.6,
            shape: 'shard',
            spin: [-8, 8],
            blend: 'alpha',
            intensity: 0.95,
            delay,
          });
      }
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.7, key: 0.4, duration: 0.3 });

    // S1 — the measuring crystal: the archive tries to measure what is coming
    c.shot(0, S1_A, { to: S1_B, hold: T_SHATTER + 0.02, ease: 'sine.inOut', roll: -0.04, rollTo: 0.0 });
    tl.call(() => {
      fx.key({ color: '#BFD8FF', intensity: 0.55, angle: 0.17, duration: 0.3 });
      fx.post('vignette', 1.15, 0.4);
      fx.post('saturation', 0.9, 0.4);
      fx.pedestalGlow(ICE, 0.8, 0.3);
      fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.6 });
      fx.sfx('card_whoosh', { volume: 0.22, rate: 0.6 });
    }, [], 0);
    tl.set(crystal.mesh, { visible: true }, T_CRYSTAL);
    tl.fromTo(crystal.inten, { value: 0 }, { value: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_CRYSTAL);
    tl.fromTo(crystal.mesh.position, { y: CRYS_Y - 0.32 }, { y: CRYS_Y, duration: 0.34, ease: 'power3.out', immediateRender: false }, T_CRYSTAL);
    tl.fromTo(crystal.mesh.scale, { x: 0.6, y: 0.6, z: 0.6 }, { x: 1, y: 1, z: 1, duration: 0.34, ease: 'back.out(1.6)', immediateRender: false }, T_CRYSTAL);
    // the power climbs, ice → crimson
    tl.fromTo(crystal.fill, { value: 0 }, { value: 1, duration: FILL_DUR, ease: 'power2.in', immediateRender: false }, T_FILL);
    tl.fromTo(crystal.heat, { value: 0 }, { value: 1, duration: FILL_DUR + 0.1, ease: 'power2.in', immediateRender: false }, T_FILL);
    tl.fromTo(crystal.crack, { value: 0 }, { value: 1.1, duration: T_SHATTER - T_CRACK, ease: 'power2.in', immediateRender: false }, T_CRACK);
    tl.call(() => {
      fx.key({ color: mixHex('#BFD8FF', CRIM, 0.6), intensity: 0.75, duration: 0.3 });
      fx.pedestalGlow(CRIM, 1.4, 0.3);
      fx.light([crysC.x, crysC.y, crysC.z + 0.6], { color: CRIM, intensity: 6, distance: 4, attack: 0.25, duration: 0.5 });
    }, [], T_CRACK);

    // the read-out: digits race, the bar fills… and overflows its frame
    tl.fromTo(readout.panel, { opacity: 0, x: -24 }, { opacity: 1, x: 0, duration: 0.16, ease: 'power3.out', immediateRender: false }, T_READ);
    tl.fromTo(readout.bar, { width: '0%' }, { width: '100%', duration: T_OVER - T_FILL, ease: 'power2.in', immediateRender: false }, T_FILL);
    const steps: readonly [number, string][] = [
      [0.2, '0 000 120'],
      [0.28, '0 004 780'],
      [0.35, '0 061 300'],
      [0.42, '0 520 000'],
      [0.48, '3 900 000'],
      [0.53, '27 000 000'],
      [0.58, '190 000 000'],
      [0.63, '999 999 999'],
      [T_OVER, '#########'],
      [0.74, '∞'],
      [0.79, 'ERR'],
      [0.83, '∞ ERR'],
      [0.87, 'ERR ERR'],
    ];
    steps.forEach(([t, s], i) => {
      tl.call(() => {
        readout.num.textContent = s;
        if (t < T_OVER) fx.sfx('stat_tick', { volume: 0.4, rate: 0.95 + i * 0.07 });
      }, [], t);
    });
    tl.call(() => {
      readout.num.style.color = CRIM;
      readout.bar.style.background = CRIM;
      readout.foot.textContent = 'fuori scala · non misurabile';
      readout.foot.style.color = CRIM;
      fx.sfx('vfx_glitch', { volume: 0.4, rate: 0.7 });
      fx.sfx('clash_crack', { volume: 0.5, rate: 0.9 });
    }, [], T_OVER);
    tl.to(readout.bar, { width: '138%', duration: 0.12, ease: 'power4.out' }, T_OVER);
    tl.to(readout.panel, { x: 5, duration: 0.025, repeat: 7, yoyo: true, ease: 'none' }, T_OVER + 0.02);
    tl.to(readout.panel, { opacity: 0, duration: 0.05, ease: 'none' }, T_SHATTER - 0.02);

    // the crystal shivers, glows crimson-white… and gives up
    for (let i = 0; i < 8; i++) {
      const k = 1 + i * 0.25;
      tl.to(
        crystal.mesh.position,
        { x: PEDESTAL.x + (i % 2 ? 1 : -1) * 0.012 * k, z: PEDESTAL.z + (i % 3 === 0 ? 0.01 : -0.008) * k, duration: 0.025, ease: 'none' },
        T_RATTLE + i * 0.026,
      );
    }
    tl.call(() => fx.sfx('clash_crack', { volume: 0.6, rate: 1.15 }), [], T_RATTLE + 0.08);
    tl.to(crystal.inten, { value: 1.7, duration: 0.18, ease: 'power2.in' }, T_RATTLE);

    /* ── the SHATTER — hard cut on the flash ── */
    tl.set(crystal.mesh, { visible: false }, T_SHATTER);
    tl.call(() => {
      shards.launch(crysC);
      fx.shake(0.35);
      fx.sfx('mythic_glass', { volume: 0.85, rate: 0.9 });
      fx.sfx('clash_hit', { volume: 0.45, rate: 0.6 });
      fx.light(crysC, { color: mixHex(ICE_HI, CRIM, 0.4), intensity: 9, distance: 5, duration: 0.4 });
      fx.burst({
        count: 90,
        at: crysC,
        spread: [0.18, 0.5, 0.18],
        velocity: { radial: [2.5, 6.5] },
        life: [0.35, 0.8],
        size: [0.01, 0.024],
        color: [ICE_HI, ICE, CRIM],
        drag: 2.6,
        shape: 'spark',
        stretch: 0.04,
        intensity: 3,
      });
      fx.burst({ count: 1, at: crysC, life: 0.16, size: 0.5, endScale: 1.4, color: ICE_HI, shape: 'star', intensity: 2.4 });
      fx.shockwave(crysC, { color: ICE, radius: 2.2, duration: 0.45, facing: 'camera', intensity: 2.2, thickness: 0.04 });
    }, [], T_SHATTER);

    // S2 — the giant: wide and low; SPEED RAMP, the shards hang in front of the pedestal
    c.shot(T_S2, S2_A, { to: S2_B, hold: T_S3 - T_S2 + 0.05, ease: 'sine.out', roll: 0.05, rollTo: 0.015 });
    c.ramp(T_S2 + 0.01, 0.3, { in: 0.03, hold: 0.3, out: 0.22 });
    c.stamp(T_S2 + 0.02, { text: '不適合者', font: 'cjk', x: 0.2, y: 0.58, size: 0.11, color: '#FF5A4E', enter: 'slam', hold: 0.24, out: 0.1 });
    c.stamp(T_S2 + 0.06, {
      text: 'MISFIT · NON MISURABILE',
      font: 'mono',
      x: 0.2,
      y: 0.67,
      size: 0.022,
      color: PAPER,
      enter: 'wipe',
      hold: 0.16,
      out: 0.1,
      letterSpacing: '0.34em',
    });
    tl.call(() => {
      fx.key({ color: BLOOD, intensity: 0.2, angle: 0.3, duration: 0.3 });
      fx.edgeGlow(BLOOD, 0.16, 0.4);
      fx.haze(CRIM, 0.35, 1.0);
      fx.sfx('vfx_shadow', { volume: 0.75, rate: 0.66 });
      fx.light([0, 3.6, APP_AT[2] + 1.2], { color: CRIM, intensity: 9, distance: 12, attack: 0.3, duration: 1.2 });
    }, [], T_APP);
    c.caption(T_APP + 0.05, {
      speaker: 'Anos Voldigoad',
      line: 'Sono Anos Voldigoad, il Re Demone della Tirannia.',
      original: '暴虐の魔王、アノス・ヴォルディゴード',
      cps: 46,
      // out by ~2.84 s: never under the Venuzdonoa caption (2.94 s)
      hold: 0.55,
    });

    // the Magic Eyes ignite… and the glass they look at ceases to exist
    tl.fromTo(irises.open, { value: 0 }, { value: 1.12, duration: 0.12, ease: 'power3.out', immediateRender: false }, T_IGNITE);
    tl.to(irises.open, { value: 1, duration: 0.12, ease: 'power2.inOut' }, T_IGNITE + 0.12);
    tl.fromTo(irises.inten, { value: 0 }, { value: 3.0, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_IGNITE);
    tl.to(irises.inten, { value: 1.9, duration: 0.3, ease: 'power1.out' }, T_IGNITE + 0.1);
    for (const f of eyeFlares) {
      tl.fromTo(f.amount, { value: 0 }, { value: 1, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_IGNITE);
      tl.to(f.amount, { value: 0.35, duration: 0.4, ease: 'power2.out' }, T_IGNITE + 0.06);
    }
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.35, rate: 0.62 });
      fx.edgeGlow(CRIM, 0.3, 0.12);
      fx.flash(CRIM, 0.12, 0.25);
      fx.crack([pedestalTop.x, pedestalTop.y + 0.012, pedestalTop.z], { color: CRIM, radius: 0.95, duration: 1.1, intensity: 3, scale: 4 });
      fx.pedestalGlow(CRIM, 1.8, 0.2);
    }, [], T_IGNITE);
    tl.fromTo(shards.burn, { value: 0 }, { value: 1, duration: 0.34, ease: 'power1.in', immediateRender: false }, T_BURN);
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.45, rate: 1.25 });
      for (let i = 0; i < SHARDS; i += 2) {
        const j = i * 3;
        pt.set(shards.pos[j]!, shards.pos[j + 1]!, shards.pos[j + 2]!);
        fx.burst({
          count: 3,
          at: pt,
          spread: 0.04,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.2, 0.7] },
          life: [0.35, 0.7],
          size: [0.012, 0.026],
          color: [CRIM, HOT, BLOOD],
          gravity: -0.5,
          drag: 1.4,
          shape: 'ember',
          intensity: [2.2, 3.2],
          delay: [0.04 + (i / SHARDS) * 0.16, 0.12 + (i / SHARDS) * 0.18],
        });
        if (i % 4 === 0)
          fx.burst({
            count: 1,
            at: pt,
            velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.1, 0.3] },
            life: [0.6, 0.9],
            size: [0.1, 0.18],
            endScale: 2,
            color: [ASH, ASH_RED],
            gravity: -0.3,
            drag: 1.5,
            shape: 'smoke',
            blend: 'alpha',
            intensity: [0.5, 0.7],
            delay: [0.08 + (i / SHARDS) * 0.16, 0.16 + (i / SHARDS) * 0.18],
          });
      }
    }, [], T_BURN);
    tl.call(() => shards.stop(), [], T_BURN + 0.4);

    // S3 — the eyes: the giant face, frontal; the iris circles clack into place
    c.shot(T_S3, S3_A, { to: S3_B, hold: T_S4 - T_S3 + 0.05, ease: 'sine.inOut', roll: -0.025, rollTo: 0.01 });
    tl.call(() => {
      st.eyeSpin = 0.08;
    }, [], T_S3);
    for (let i = 0; i < T_LOCK.length; i++) {
      const t = T_LOCK[i]!;
      tl.to(irises.spin, { value: (i + 1) * 0.125, duration: 0.05, ease: 'back.out(3)' }, t);
      tl.to(irises.inten, { value: 2.7, duration: 0.03, ease: 'none' }, t);
      tl.to(irises.inten, { value: 1.9, duration: 0.12, ease: 'power2.out' }, t + 0.03);
      tl.call(() => fx.sfx('ui_click', { volume: 0.8, rate: 0.55 + i * 0.12 }), [], t);
      for (const f of eyeFlares) {
        tl.to(f.amount, { value: 0.9, duration: 0.03, ease: 'none' }, t);
        tl.to(f.amount, { value: 0.3, duration: 0.16, ease: 'power2.out' }, t + 0.03);
      }
    }
    // the fighting-game cut-in on the portrait's own red eyes, magic circles composited on them
    const band = c.cutIn(T_CUTIN, {
      focus: IMG_EYES,
      zoom: 0.125,
      from: 'left',
      y: 0.72,
      height: 0.22,
      slant: 4,
      window: 0.42,
      windowX: 0.33,
      look: 'color',
      label: '破滅の魔眼',
      labelFont: 'cjk',
      sublabel: 'hametsu no magan · occhi della distruzione',
      colorA: '#120A14',
      colorB: CRIM,
      in: 0.12,
      hold: 0.3,
      out: 0.1,
      seed: 7,
    });
    {
      const rings: HTMLDivElement[] = [];
      const sz = band.geom.imgH * 0.05;
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(ex, ey);
        const wrap = el(
          'div',
          {
            position: 'absolute',
            left: `${p.x - sz / 2}px`,
            top: `${p.y - sz / 2}px`,
            width: `${sz}px`,
            height: `${sz}px`,
            mixBlendMode: 'screen',
            opacity: '0',
          },
          band.art,
        );
        el(
          'div',
          {
            position: 'absolute',
            inset: '-35%',
            borderRadius: '50%',
            background: `radial-gradient(circle, rgba(255,226,214,0.95) 0%, rgba(255,90,78,0.8) 16%, rgba(214,44,58,0.45) 34%, rgba(214,44,58,0) 62%)`,
          },
          wrap,
        );
        const outer = el('div', { position: 'absolute', inset: '0', borderRadius: '50%', border: `2px solid #FF7460`, boxShadow: `0 0 10px ${CRIM}` }, wrap);
        const inner = el('div', { position: 'absolute', inset: '18%', borderRadius: '50%', border: `2px dashed #FFB4A6` }, wrap);
        el('div', { position: 'absolute', inset: '38%', borderRadius: '50%', border: `1.5px solid #FFE3DA` }, wrap);
        rings.push(wrap, outer, inner);
        tl.fromTo(wrap, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.1, ease: 'back.out(2.4)', immediateRender: false }, T_CUTIN + 0.14);
        tl.fromTo(outer, { rotation: 0 }, { rotation: 90, duration: 0.6, ease: 'none', immediateRender: false }, T_CUTIN);
        tl.fromTo(inner, { rotation: 0 }, { rotation: -160, duration: 0.6, ease: 'none', immediateRender: false }, T_CUTIN);
      }
      void rings;
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.2 });
      fx.sfx('mythic_charge', { volume: 0.3, rate: 1.05 });
    }, [], T_CUTIN);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S4 — Jio Graze: worm's eye up the funnel of magic circles
    c.shot(T_S4, S4_A, { to: S4_B, hold: T_S5 - T_S4 + 0.05, ease: 'sine.inOut', roll: 0.1, rollTo: -0.04 });
    for (const f of eyeFlares) tl.to(f.amount, { value: 0, duration: 0.08 }, T_S4);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.3, rate: 0.6 });
      fx.key({ color: mixHex(CRIM, VIOLET, 0.35), intensity: 0.32, angle: 0.34, duration: 0.4 });
      fx.light([PEDESTAL.x, 3.2, PEDESTAL.z + 0.6], { color: CRIM, intensity: 8, distance: 9, attack: 0.25, duration: 0.9 });
      // the gaze projects the circles
      irises.meshes[0]!.getWorldPosition(eyeA);
      irises.meshes[1]!.getWorldPosition(eyeB);
      const c0 = circles[0]!.center;
      fx.beam(eyeA, c0, { color: CRIM, width: 0.03, duration: 0.5, intensity: 3, attack: 0.05 });
      fx.beam(eyeB, c0, { color: CRIM, width: 0.03, duration: 0.5, intensity: 3, attack: 0.05 });
    }, [], T_CIRC[0]);
    for (let i = 0; i < circles.length; i++) {
      const ci = circles[i]!;
      const t = T_CIRC[i]!;
      tl.fromTo(ci.trace, { value: 0 }, { value: 1, duration: TRACE_DUR, ease: 'power2.out', immediateRender: false }, t);
      tl.fromTo(ci.inten, { value: 0 }, { value: 2.2, duration: 0.08, ease: 'none', immediateRender: false }, t);
      tl.call(() => {
        fx.sfx('synergy_link', { volume: 0.45, rate: 0.56 + i * 0.08 });
        fx.burst({
          count: 14,
          at: ci.center,
          ring: { radius: [ci.R * 0.95, ci.R * 1.02] },
          velocity: { dir: [0, -1, 0], cone: 0.5, speed: [0.2, 0.6] },
          life: [0.4, 0.8],
          size: [0.014, 0.028],
          color: [CRIM, VIOLET_HI],
          gravity: 0.6,
          drag: 1.4,
          shape: 'ember',
          intensity: [1.8, 2.6],
        });
      }, [], t);
    }
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.7, rate: 0.6 });
      fx.sfx('mythic_charge', { volume: 0.45, rate: 0.75, delay: 0.1 });
      fx.burst({
        count: 70,
        at: sunTop,
        ring: { radius: [1.3, 2.0], axis: 'z' },
        velocity: { radial: [-3.4, -2.4], swirl: [1.2, 2.2] },
        life: [0.42, 0.55],
        size: [0.018, 0.04],
        color: [CRIM, HOT, VIOLET_HI],
        drag: 0.3,
        shape: 'ember',
        intensity: [2, 3],
      });
    }, [], T_GATHER);
    // both gone by the cut to S5 (3.00 s): the 理滅剣 stamp owns the next shot
    c.stamp(T_POP, { text: '獄炎殲滅砲', font: 'cjk', x: 0.2, y: 0.22, size: 0.075, color: '#FF8C7E', enter: 'wipe', hold: 0.2, out: 0.1 });
    c.stamp(T_POP + 0.04, {
      text: 'JIO GRAZE · SOLE NERO',
      font: 'mono',
      x: 0.2,
      y: 0.29,
      size: 0.024,
      color: PAPER,
      enter: 'wipe',
      hold: 0.14,
      out: 0.1,
      letterSpacing: '0.3em',
    });
    tl.call(() => {
      st.sunOn = 1;
      fx.light(sunTop, { color: CRIM, intensity: 16, distance: 10, attack: 0.08, duration: 0.9 });
      fx.haze(CRIM, 0.6, 1.0);
      fx.edgeGlow(CRIM, 0.22, 0.3);
      fx.shake(0.15);
      fx.shockwave(sunTop, { color: CRIM, radius: 2.2, duration: 0.5, facing: 'camera', intensity: 2, thickness: 0.05 });
      // black flame shed by the sun (and its embers), following it down
      stopBlack = fx.stream({
        count: 0,
        rate: 34,
        at: sun.group.position,
        ring: { radius: [0.42, 0.58], axis: 'z' },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.5, 1.1], radial: [0.2, 0.5] },
        life: [0.4, 0.7],
        size: [0.18, 0.36],
        endScale: 1.8,
        color: [ASH, ASH_RED],
        gravity: -0.6,
        drag: 1.5,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.5, 0.75],
      });
      stopEmbers = fx.stream({
        count: 0,
        rate: 26,
        at: sun.group.position,
        ring: { radius: [0.5, 0.66], axis: 'z' },
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.3, 0.9], radial: [0.5, 1.2] },
        life: [0.3, 0.6],
        size: [0.016, 0.034],
        color: [CRIM, HOT],
        gravity: -0.8,
        drag: 1.2,
        shape: 'ember',
        intensity: [2, 2.8],
      });
    }, [], T_POP);
    tl.set(sun.fade, { value: 1 }, T_POP);
    tl.fromTo(sun.radius, { value: 0.0001 }, { value: SUN_R0, duration: 0.18, ease: 'back.out(2.2)', immediateRender: false }, T_POP);
    tl.fromTo(sun.corona, { value: 0 }, { value: 1.6, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_POP);
    tl.to(sun.corona, { value: 1.1, duration: 0.3, ease: 'power1.inOut' }, T_POP + 0.2);

    // the descent through the funnel, at the lens
    tl.to(sun.group.position, { y: SUN_HOVER, duration: T_HOVER - T_DESC, ease: 'power2.inOut' }, T_DESC);
    tl.to(sun.radius, { value: SUN_R1, duration: T_HOVER - T_DESC, ease: 'power1.inOut' }, T_DESC);
    tl.to(st, { spin: 2.6, duration: 0.4, ease: 'power2.in' }, T_DESC);
    tl.to(st, { eyeSpin: 0.3, duration: 0.4, ease: 'power2.in' }, T_DESC);
    tl.call(() => {
      fx.key({ color: CRIM, intensity: 0.26, angle: 0.3, duration: 0.5 });
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.8 });
      // the table trembles in the heat (done well before the cut's jolt)
      for (const s of tableSlabs) fx.jolt(s.group, { height: 0.04 + Math.random() * 0.04, tilt: 0.05, duration: 0.3, delay: Math.random() * 0.2 });
    }, [], T_DESC + 0.08);
    tl.call(() => {
      fx.light([PEDESTAL.x, SUN_HOVER, SUN_Z + 0.5], { color: CRIM, intensity: 12, distance: 8, attack: 0.2, duration: 0.8 });
      fx.edgeGlow(CRIM, 0.3, 0.3);
    }, [], T_HOVER - 0.08);

    // S5 — Venuzdonoa is drawn out of the shadow
    c.shot(T_S5, S5_A, { to: S5_A2, hold: T_DRAW - T_S5 + 0.02, ease: 'sine.out', roll: -0.05, rollTo: -0.03 });
    c.move(T_DRAW + 0.02, S5_B, T_GUARD - T_DRAW, 'power2.inOut');
    tl.fromTo(pool.open, { value: 0 }, { value: 1, duration: 0.2, ease: 'power3.out', immediateRender: false }, T_POOL);
    tl.fromTo(pool.rim, { value: 0 }, { value: 1, duration: 0.18, ease: 'power2.out', immediateRender: false }, T_POOL);
    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.5, rate: 0.6 });
      fx.pedestalGlow(BLOOD, 0.8, 0.2);
      fx.burst({
        count: 16,
        at: poolC,
        ring: { radius: [0.3, 0.7] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.8], radial: [0.1, 0.3] },
        life: [0.5, 0.8],
        size: [0.14, 0.26],
        endScale: 2,
        color: [ASH, INK],
        gravity: -0.3,
        drag: 1.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.5, 0.7],
      });
    }, [], T_POOL);
    c.caption(T_POOL - 0.04, {
      speaker: 'Anos Voldigoad',
      line: 'Venuzdonoa. La spada che distrugge la ragione.',
      original: '理滅剣ヴェヌズドノア',
      cps: 62,
      hold: 0.42,
    });
    c.stamp(T_POOL + 0.02, { text: '理滅剣', font: 'cjk', x: 0.8, y: 0.4, size: 0.2, color: CRIM, hollow: true, enter: 'slam', hold: 0.14, out: 0.1 });
    // SPEED RAMP: the blade clears the pool in slow motion
    c.ramp(T_DRAW + 0.05, 0.28, { in: 0.04, hold: 0.26, out: 0.14 });

    tl.to(sword.group.position, { y: DRAWN_Y, duration: T_DRAWN - T_DRAW, ease: 'power2.out' }, T_DRAW);
    tl.call(() => {
      fx.sfx(sigKey, { volume: 0.9, rate: 0.85 });
      fx.sfx('mythic_sword_draw', { volume: 0.85, rate: 0.82, delay: 0.1 });
      fx.pedestalKick(18, 1.2);
      fx.light(poolC, { color: CRIM, intensity: 14, distance: 7, attack: 0.05, duration: 0.6 });
      fx.stream({
        count: 0,
        rate: 70,
        duration: 0.3,
        at: poolC,
        ring: { radius: [0.08, 0.34] },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.8, 1.8] },
        life: [0.35, 0.6],
        size: [0.1, 0.2],
        endScale: 1.8,
        color: [ASH, INK, ASH_RED],
        gravity: -0.4,
        drag: 1.8,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.55, 0.8],
      });
      fx.burst({
        count: 30,
        at: poolC,
        spread: [0.12, 0.02, 0.12],
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.5, 3.5] },
        life: [0.25, 0.5],
        size: [0.016, 0.03],
        color: [CRIM, HOT, WHITE_HOT],
        gravity: 3,
        drag: 1.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
      });
    }, [], T_DRAW);
    tl.fromTo(sword.charge, { value: 0 }, { value: 1.05, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_DRAW + 0.08);
    tl.fromTo(sword.glint, { value: -0.1 }, { value: 1.15, duration: 0.24, ease: 'power2.inOut', immediateRender: false }, T_DRAWN - 0.04);
    tl.to(sword.edgeI, { value: 1.1, duration: 0.2 }, T_DRAWN - 0.04);
    // a twirl up into a guard over the shoulder, and a hair of wind-up
    tl.to(sword.group.position, { x: H_GUARD.x, y: H_GUARD.y, z: H_GUARD.z, duration: T_GUARD - T_DRAWN, ease: 'power2.inOut' }, T_DRAWN);
    tl.to(sword.group.rotation, { z: THETA_GUARD, duration: T_GUARD - T_DRAWN, ease: 'power2.inOut' }, T_DRAWN);
    tl.to(sword.group.rotation, { z: THETA_GUARD + 0.16, duration: 0.05, ease: 'power1.out' }, T_GUARD);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 0.7 }), [], T_DRAWN);

    // S6 — one slash: wide frontal, the whole apocalypse and the giant in frame
    c.shot(T_S6, S6_A, { to: S6_B, hold: T_S7 - T_S6, ease: 'power2.out', roll: 0.03, rollTo: 0 });
    tl.call(() => {
      stopTrail = fx.trail(sword.tip, { color: CRIM, width: 0.34, length: 16, intensity: 3.2 });
      fx.sfx('vfx_slash', { volume: 1, rate: 0.82 });
    }, [], T_SWING - 0.005);
    tl.to(sword.group.rotation, { z: THETA_END, duration: T_CUT - T_SWING, ease: 'power3.in' }, T_SWING);
    tl.to(sword.group.position, { x: H_END.x, y: H_END.y, z: H_END.z, duration: T_CUT - T_SWING, ease: 'power2.in' }, T_SWING);

    tl.to(irises.inten, { value: 2.4, duration: 0.1 }, T_S6);
    for (const f of eyeFlares) {
      tl.to(f.amount, { value: 0.45, duration: 0.1 }, T_S6);
      tl.to(f.amount, { value: 1, duration: 0.03, ease: 'none' }, T_CUT);
      tl.to(f.amount, { value: 0.3, duration: 0.2, ease: 'power2.out' }, T_PART);
      tl.to(f.amount, { value: 0, duration: 0.14, ease: 'power2.in' }, T_APP_OUT);
    }
    tl.call(() => {
      st.spin = 0;
      st.eyeSpin = 0;
      st.sunOn = 0;
      stopBlack?.();
      stopEmbers?.();
      fx.hitStop(0.11, 0.04);
      // the cut: a plane through the lens and a steep screen line through the sun's heart
      S0.copy(sun.group.position);
      camR.set(1, 0, 0).applyQuaternion(cam.quaternion);
      camU.set(0, 1, 0).applyQuaternion(cam.quaternion);
      const ca = Math.cos(CUT_ANGLE);
      const sa = Math.sin(CUT_ANGLE);
      D.copy(camR).multiplyScalar(ca).addScaledVector(camU, sa);
      P.copy(camR).multiplyScalar(-sa).addScaledVector(camU, ca);
      V.subVectors(S0, cam.position);
      N.crossVectors(D, V).normalize();
      const len = Math.hypot(N.x, N.z) || 1;
      for (const ci of circles) {
        // circle-local frame: x = world x, y = −world z
        ci.cutN.value.set(N.x / len, -N.z / len);
        V.subVectors(ci.center, cam.position);
        ci.cutD.value = N.dot(V) / len;
      }
      // the sun is billboarded: its local frame is the camera's
      sun.cutN.value.set(-sa, ca);

      // the rift itself: black, drawn across the frozen frame in real time, crimson lips
      toCam.subVectors(cam.position, S0).normalize();
      rift.mesh.position.copy(S0).addScaledVector(toCam, 0.35);
      rift.mesh.quaternion.copy(cam.quaternion);
      rift.mesh.rotateZ(CUT_ANGLE);
      rift.fade.value = 1;
      rift.width.value = 1;
      fx.fromTo(rift.head, { value: 0 }, { value: 1.05, duration: 0.08, ease: 'power3.out' });
      fx.slash(rift.mesh.position, { color: CRIM, angle: CUT_ANGLE, length: RIFT_L * 0.95, width: 0.17, duration: 0.5, intensity: 5, facing: 'camera' });
      fx.slash(rift.mesh.position, { color: HOT, angle: CUT_ANGLE, length: RIFT_L * 0.8, width: 0.08, duration: 0.32, intensity: 5.5, facing: 'camera' });

      fx.flash(CRIM, 0.26, 0.22);
      fx.shake(0.85);
      fx.fov(-5);
      fx.post('chroma', 0.014, 0.03);
      fx.shock(S0, { strength: 0.035, duration: 0.55, radius: 0.9 });
      fx.light(S0, { color: HOT, intensity: 42, distance: 12, duration: 0.6 });
      fx.haze(CRIM, 0.8, 0.8);
      fx.pedestalKick(30, 1.6);
      fx.sfx('clash_hit', { volume: 0.6, rate: 0.62 });
      fx.sfx('mythic_glass', { volume: 0.7, rate: 0.78, delay: 0.06 });
      // sparks thrown off both lips of the cut, and black splinters
      for (let k = -3; k <= 3; k++) {
        pt.copy(S0).addScaledVector(D, k * 0.55);
        for (const side of [1, -1]) {
          dir.copy(P).multiplyScalar(side);
          fx.burst({
            count: 6,
            at: pt,
            spread: 0.05,
            velocity: { dir, cone: 0.55, speed: [2, 5.5] },
            life: [0.18, 0.4],
            size: [0.016, 0.034],
            color: [CRIM, HOT, WHITE_HOT],
            gravity: 3,
            drag: 2,
            shape: 'spark',
            stretch: 0.06,
            hot: 0.9,
            intensity: 3.2,
          });
        }
        fx.burst({
          count: 2,
          at: pt,
          velocity: { dir: P, cone: Math.PI, speed: [0.6, 1.6] },
          life: [0.4, 0.7],
          size: [0.04, 0.08],
          color: INK,
          gravity: 2.5,
          drag: 1,
          shape: 'shard',
          spin: [-10, 10],
          blend: 'alpha',
          intensity: 0.95,
        });
      }
    }, [], T_CUT);
    // the giant shudders with the cut, the irises blaze
    tl.set(giant.glitch, { value: 0.5 }, T_CUT);
    tl.to(giant.glitch, { value: 0, duration: 0.3, ease: 'power2.out' }, T_PART + 0.03);
    tl.to(irises.inten, { value: 3.2, duration: 0.03, ease: 'none' }, T_CUT);
    tl.to(irises.inten, { value: 1.8, duration: 0.2, ease: 'power2.out' }, T_PART);

    // everything the cut crossed comes apart along it
    tl.call(() => {
      fx.post('chroma', 0, 0.4);
      for (const s of tableSlabs) {
        const p = s.group.position;
        fx.jolt(s.group, { height: 0.12 + Math.random() * 0.06, tilt: 0.1, duration: 0.45, delay: Math.hypot(p.x - pedestalTop.x, p.z - pedestalTop.z) * 0.02 });
      }
    }, [], T_PART);
    for (let i = 0; i < circles.length; i++) {
      const ci = circles[i]!;
      tl.set(ci.edge, { value: 1 }, T_PART);
      tl.to(ci.inten, { value: 3.0, duration: 0.05, ease: 'none' }, T_PART);
      tl.to(ci.split, { value: ci.R * SEP_K, duration: 0.2, ease: 'power3.out' }, T_PART);
      tl.to(ci.slide, { value: ci.R * SLIDE_K, duration: 0.5, ease: 'power2.in' }, T_PART + 0.02);
      tl.to(ci.edge, { value: 0, duration: 0.3, ease: 'power1.in' }, T_PART + 0.06);
      tl.fromTo(ci.burn, { value: -0.1 }, { value: 1.08, duration: 0.46, ease: 'power1.in', immediateRender: false }, T_CRUMBLE + i * 0.03);
      tl.to(ci.inten, { value: 0, duration: 0.1 }, T_S7 - 0.04);
    }
    tl.set(sun.edge, { value: 1 }, T_PART);
    tl.to(sun.split, { value: SUN_SEP, duration: 0.2, ease: 'power3.out' }, T_PART);
    tl.to(sun.slide, { value: SUN_SLIDE, duration: 0.45, ease: 'power2.in' }, T_PART + 0.02);
    tl.to(sun.edge, { value: 0, duration: 0.25, ease: 'power1.in' }, T_PART + 0.05);
    tl.to(sun.corona, { value: 0, duration: 0.25, ease: 'power2.in' }, T_PART);
    tl.fromTo(sun.burn, { value: -0.1 }, { value: 1.08, duration: 0.34, ease: 'power1.in', immediateRender: false }, T_CRUMBLE - 0.02);
    tl.to(sun.fade, { value: 0, duration: 0.06 }, T_CRUMBLE + 0.34);
    // the rift heals shut
    tl.to(rift.width, { value: 0, duration: 0.28, ease: 'power2.in' }, T_CUT + 0.12);
    tl.to(rift.fade, { value: 0, duration: 0.2, ease: 'power1.in' }, T_CUT + 0.2);

    tl.call(() => {
      for (const ci of circles) crumbleCircle(ci);
      crumbleSun();
      fx.sfx('mythic_explosion', { volume: 0.45, rate: 0.55 });
      fx.haze(BLOOD, 0.45, 0.8);
      fx.burst({
        count: 14,
        at: S0,
        spread: 0.3,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 0.9] },
        life: [0.7, 1.0],
        size: [0.3, 0.55],
        endScale: 2.2,
        color: [ASH, INK, ASH_RED],
        gravity: 0.2,
        drag: 1.6,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.6, 0.85],
      });
    }, [], T_CRUMBLE);

    // chiburi, then back into the shadow
    tl.call(() => stopTrail?.(0.2), [], T_CUT + 0.03);
    tl.to(sword.group.rotation, { z: THETA_END - 0.3, duration: 0.04, ease: 'power2.out' }, T_FLICK);
    tl.to(sword.group.rotation, { z: THETA_END - 0.1, duration: 0.06, ease: 'power2.inOut' }, T_FLICK + 0.04);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.3, rate: 1.35 });
      // drops fly off along the flick (clockwise spin: tangent = (cos θ, sin θ))
      const th = sword.group.rotation.z;
      dir.set(Math.cos(th), Math.sin(th), 0.15);
      for (let k = 0; k < 5; k++) {
        const s = 0.7 + k * 0.32;
        pt.set(-Math.sin(th) * s, Math.cos(th) * s, 0).add(sword.group.position);
        fx.burst({
          count: 3,
          at: pt,
          spread: 0.03,
          velocity: { dir, cone: 0.35, speed: [1.2 + k * 0.5, 2.2 + k * 0.7] },
          life: [0.35, 0.6],
          size: [0.02, 0.04],
          color: [BLOOD, CRIM],
          gravity: 6,
          drag: 0.8,
          shape: 'dot',
          stretch: 0.03,
          blend: 'alpha',
          intensity: 0.95,
        });
      }
    }, [], T_FLICK + 0.02);
    tl.to(sword.group.position, { x: pedestalTop.x, y: 2.45, z: pedestalTop.z, duration: 0.07, ease: 'power2.out' }, T_FLIP);
    tl.to(sword.group.rotation, { z: -Math.PI, duration: 0.07, ease: 'power2.out' }, T_FLIP);
    tl.to(sword.group.position, { y: -0.05, duration: 0.08, ease: 'power2.in' }, T_PLUNGE);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.45, rate: 1.15 });
      fx.shockwave(poolC, { color: CRIM, radius: 0.95, duration: 0.4, facing: 'y', intensity: 2.2, thickness: 0.06 });
    }, [], T_PLUNGE + 0.07);
    tl.set(sword.group, { visible: false }, T_PLUNGE + 0.1);

    // the giant's eyes narrow — smug — and the figure dissolves
    tl.to(irises.open, { value: 0.36, duration: 0.16, ease: 'power2.inOut' }, T_NARROW);
    tl.to(irises.open, { value: 0, duration: 0.14, ease: 'power2.in' }, T_APP_OUT + 0.1);
    tl.to(irises.inten, { value: 0, duration: 0.16, ease: 'power1.in' }, T_APP_OUT + 0.12);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S7 — the slab rises out of the same shadow, unbothered; low hero angle → mythic pose
    c.shot(T_S7, SHOT.hero({ yaw: 9, pitch: -7, dist: 3.9, fov: 44 }), {
      to: SHOT.hero({ yaw: 4, pitch: -4, dist: 3.55, fov: 43 }),
      hold: T_HERO - T_S7 + 0.06,
      ease: 'power2.out',
      roll: 0.035,
      rollTo: 0,
    });
    c.move(T_HERO + 0.08, SHOT.mythic(), T_SETTLE - T_HERO, 'power2.inOut');
    c.lightsUp(T_RISE, { ambience: 0.36, exposure: 0.95, key: 1.0, duration: 0.4 });
    reveal(ctx, tl, T_RISE);
    enterFrom(ctx, tl, T_RISE, { offset: [0, -2.05, 0], duration: RISE_DUR, ease: 'power3.out' });
    tl.call(() => {
      fx.key({ color: mixHex(WARM, CRIM, 0.2), intensity: 1.0, angle: 0.27, duration: 0.35 });
      fx.post('vignette', 0.95, 0.5);
      fx.post('saturation', 1.0, 0.5);
      fx.edgeGlow(CRIM, 0.1, 0.5);
      fx.pedestalGlow(CRIM, 2.2, 0.4);
      fx.light([pedestalTop.x, 1.6, pedestalTop.z + 1.05], { color: mixHex(WARM, CRIM, 0.35), intensity: 10, distance: 7, attack: 0.12, duration: 0.9 });
      fx.sfx('rarity_epic', { volume: 0.35, rate: 0.7 });
      slab.sweep(0.8, 1.4);
      // shadow sloughing off the slab as it rises
      fx.burst({
        count: 18,
        at: poolC,
        ring: { radius: [0.35, 0.65] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.6, 1.4], radial: [0.1, 0.3] },
        life: [0.45, 0.75],
        size: [0.12, 0.24],
        endScale: 1.8,
        color: [ASH, INK],
        gravity: -0.2,
        drag: 1.8,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.45, 0.65],
      });
    }, [], T_RISE);
    tl.to(pool.open, { value: 0, duration: 0.2, ease: 'power2.in' }, T_POOL_SHUT);
    tl.to(pool.rim, { value: 0, duration: 0.15, ease: 'power1.in' }, T_POOL_SHUT);

    c.heroFrame(T_HERO, { color: CRIM, flareColor: '#FFD9CC' });
    // a softer, warmer pop than the kit's default flash: the portrait must stay readable through the freeze
    tl.call(() => fx.flash('#FFD9CC', 0.07, 0.24), [], T_HERO);

    // the Magic Eyes glint once on the portrait
    tl.call(() => {
      for (const [x, y] of [SLAB_EYE_L, SLAB_EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, pt);
        fx.burst({ count: 1, at: pt, life: 0.26, size: 0.13, endScale: 0.2, color: '#FF8A7A', shape: 'star', intensity: 4, spin: 2.2 });
        fx.burst({ count: 1, at: pt, life: 0.24, size: 0.05, endScale: 2.6, color: CRIM, shape: 'ring', intensity: 2.2 });
      }
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.72 });
    }, [], T_GLINT);

    // a tiny tilt of the head — smug — then rest
    tl.to(slab.body.rotation, { z: 0.035, duration: 0.16, ease: 'sine.out' }, T_TILT);
    settle(ctx, tl, T_SETTLE, 0.22);
    tl.to({}, { duration: 0.03 }, '>');
  },
};

export default venuzdonoa;
