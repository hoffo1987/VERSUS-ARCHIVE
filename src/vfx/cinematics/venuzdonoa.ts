import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  dot,
  float,
  floor,
  fract,
  hash,
  length,
  max,
  mix,
  mx_noise_float,
  normalView,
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
  cos,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { PEDESTAL } from '../../engine/layout';
import { reveal, enterFrom, settle, mixHex } from '../choreo';

/**
 * SOLE NERO, SPADA NERA — Anos Voldigoad (The Misfit of Demon King Academy). ~2.70 s (+0.45 s director prelude).
 * Black, crimson, a breath of violet. The Demon King summons an apocalypse… and then deletes it with one stroke,
 * because he can.
 *
 * 0.00  The vault goes black. A sub rumble; the camera sinks to a low, upward-looking angle.
 * 0.04  THE MAGIC EYES OF DESTRUCTION open in the dark, high behind the pedestal: two colossal almond lids part
 *       from a glowing slit, and inside each iris a magic circle (rune band, tick ring, six spokes) clacks into
 *       place twice. The gaze alone fissures the pedestal with crimson cracks.
 * 0.34  The eyes project four stacked magic circles above the pedestal, largest on top, a funnel aimed down at
 *       the disc: each traces itself round (hot pen tip), rune band, ticks and a hexagram filling in, every
 *       layer counter-rotating the one above. One chime per layer, a step lower each time.
 * 0.84  JIO GRAZE. Embers spiral into a point above the funnel and a BLACK SUN pops out of it — an ink disc with
 *       a crimson limb inside a flickering crimson→violet corona, shedding black flame.
 * 1.06  It descends through the funnel (every circle flares as the sun passes through it) to hover over the
 *       pedestal; the circles spin up, the table slabs tremble in the heat, the camera tilts down after it.
 * 1.24  A pool of shadow opens on the pedestal disc under the sun.
 * 1.40  VENUZDONOA (character SFX): a jet-black sword is drawn out of the shadow, hilt first, black wisps and
 *       a white-hot seam where the blade leaves the pool; runes light up its fuller from guard to tip, a glint
 *       runs up the edge. It twirls up into a guard over the shoulder.
 * 1.80  ONE SLASH, downward-diagonal: a crimson ribbon, then — hit-stop — a black rift with burning crimson
 *       edges splits the frame from top to bottom, right through the four circles and the black sun.
 * 1.875 Everything the cut crossed comes apart along it: each circle and the sun split into two halves that
 *       part, the upper half slipping down the cut, the cut edges white-hot; table slabs jump.
 * 1.93  A casual flick of the blade sheds crimson drops (chiburi). Meanwhile the halves crumble into red-black
 *       ash and embers (1.97 → 2.45) while the giant eyes narrow — smug — and look straight at you.
 * 1.99  The sword flips point-down over the pool and plunges back into the shadow.
 * 2.12  The slab rises out of the same shadow, slow and level, unbothered, as the camera cranes up to a calm
 *       hero frame and warm-crimson light finds the portrait; the eyes close, the pool shuts.
 * 2.38  A tiny tilt of the head. Settle 2.52 → 2.67; portrait clean from ~2.33.
 */

type NF = THREE.Node<'float'>;
type N2 = THREE.Node<'vec2'>;
type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V2U = THREE.UniformNode<'vec2', THREE.Vector2>;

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

/* ── beats (timeline seconds; the director adds its 0.45 s prelude before 0) ── */
const T_EYES = 0.04;
const T_LOCK = [0.22, 0.3] as const;
const T_CIRC = [0.34, 0.44, 0.54, 0.64] as const;
const TRACE_DUR = 0.26;
const T_GATHER = 0.84;
const T_POP = 0.98;
const T_DESC = 1.06;
const T_HOVER = 1.5;
const T_POOL = 1.24;
const T_DRAW = 1.4;
const T_DRAWN = 1.62;
const T_GUARD = 1.76;
const T_SWING = 1.8;
const T_CUT = 1.87;
/** First instant after the hit-stop (the master timeline crawls at 4 % during the freeze). */
const T_PART = 1.875;
const T_FLICK = 1.93;
const T_CRUMBLE = 1.97;
const T_NARROW = 1.98;
const T_FLIP = 1.99;
const T_PLUNGE = 2.05;
const T_RISE = 2.12;
const RISE_DUR = 0.38;
const T_CLOSE = 2.28;
const T_POOL_SHUT = 2.32;
const T_TILT = 2.38;
const T_SETTLE = 2.52;

/* ── layout ──────────────────────────────────────────────────────────────── */
const TAU = Math.PI * 2;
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
const EYE_W = 4.2;
const EYE_H = 2.0;
const IRIS_R = 0.34;
const EYE_POS = [
  [-2.35, 4.25, -6.6],
  [2.35, 4.25, -6.6],
] as const;
const POOL_R = 0.78;
const RIFT_L = 11;
/** Screen angle of the cut (radians from the camera's right axis): steep, top-left → bottom-right. */
const CUT_ANGLE = -1.2;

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
const LOW: CameraPose = { position: [0, 0.9, 5.2], target: [0, 2.9, -2.0], fov: 52 };
const DRAW: CameraPose = { position: [0.45, 1.45, 4.6], target: [0, 2.05, -0.6], fov: 48 };
/* looks down on the slab by > 15°: the tilted-back glass mirrors the dark table, the portrait stays clean */
const REVEAL: CameraPose = { position: [0, 2.6, 4.05], target: [0, 1.4, PEDESTAL.z], fov: 37 };
const LOW_EYE = new THREE.Vector3(...LOW.position);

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

/* ── the Magic Eyes of Destruction: one material, two meshes (the right one mirrored) ───── */
interface Eyes {
  meshes: THREE.Mesh[];
  open: FU;
  inten: FU;
  spin: FU;
  look: V2U;
}

function makeEyes(fx: FxScope, pal: Palette): Eyes {
  const open = uniform(0);
  const inten = uniform(0);
  const spin = uniform(0);
  const look = uniform(new THREE.Vector2(0, 0));
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(vec2(2.0, (2.0 * EYE_H) / EYE_W));
  const x = p.x;
  const y = p.y;
  // almond lids, the upper one sloping down towards the inner corner (+x): a glare, not a stare
  const bulge = float(1).sub(x.mul(x)).max(0.0);
  const top = open.mul(bulge.pow(0.75).mul(0.42).sub(x.mul(0.08)));
  const bot = open.mul(bulge.pow(1.25).mul(-0.26).sub(x.mul(0.03)));
  const inside = smoothstep(0.0, 0.014, top.sub(y)).mul(smoothstep(0.0, 0.014, y.sub(bot)));
  const corner = smoothstep(1.0, 0.8, abs(x));
  const opened = smoothstep(0.0, 0.04, open);
  const lidTop = smoothstep(0.024, 0.0, abs(y.sub(top))).mul(corner);
  const lidBot = smoothstep(0.016, 0.0, abs(y.sub(bot))).mul(corner).mul(0.55);
  const aura = smoothstep(0.18, 0.0, y.sub(top)).mul(step(top, y)).mul(corner).mul(0.2);
  // the iris is a magic circle: outer rings, rune band, tick ring, six spokes, black pupil
  const ip = p.sub(look).div(IRIS_R);
  const r = length(ip);
  const dirv = ip.div(r.max(1e-4));
  const aT = atan(ip.y, ip.x).div(TAU);
  const disk = smoothstep(1.03, 0.98, r);
  const ringO = smoothstep(0.05, 0.0, abs(r.sub(1.0)));
  const ring2 = smoothstep(0.024, 0.0, abs(r.sub(0.9)));
  const xr = aT.add(spin).mul(20.0);
  const runes = rune(floor(xr), fract(xr), r.sub(0.62).div(0.25), float(7.0));
  const ring3 = smoothstep(0.022, 0.0, abs(r.sub(0.585)));
  const xt = aT.sub(spin.mul(2.0)).mul(48.0);
  const ticks = smoothstep(0.15, 0.05, abs(fract(xt).sub(0.5))).mul(step(0.455, r)).mul(step(r, 0.55));
  const xs = aT.add(spin.mul(0.6)).mul(6.0);
  const spokes = smoothstep(0.09, 0.02, abs(fract(xs).sub(0.5))).mul(step(0.27, r)).mul(step(r, 0.43));
  const pupil = smoothstep(0.21, 0.24, r);
  const pupilRim = smoothstep(0.03, 0.0, abs(r.sub(0.25)));
  const fibres = mx_noise_float(vec3(dirv.mul(5.0), r.mul(4.0))).mul(0.35).add(0.65);
  const fill = smoothstep(0.26, 0.4, r).mul(disk).mul(fibres);
  const irisLines = ringO
    .mul(1.3)
    .add(ring2.mul(0.8))
    .add(runes)
    .add(ring3.mul(0.7))
    .add(ticks.mul(0.8))
    .add(spokes.mul(0.6))
    .mul(disk)
    .mul(pupil)
    .add(pupilRim.mul(1.2));
  const crimM = inside.mul(irisLines.add(0.04)).add(lidTop.mul(1.5)).add(lidBot).add(aura);
  const violM = inside.mul(fill.mul(0.3));
  const hotM = inside.mul(ringO.add(pupilRim).mul(disk).mul(0.5)).add(lidTop.mul(0.35));
  mat.colorNode = pal.crim.mul(crimM).add(pal.viol.mul(violM)).add(pal.hot.mul(hotM)).mul(inten).mul(opened);
  const meshes: THREE.Mesh[] = [];
  for (let i = 0; i < EYE_POS.length; i++) {
    const e = EYE_POS[i]!;
    const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(EYE_W, EYE_H), mat));
    mesh.position.set(e[0], e[1], e[2]);
    mesh.lookAt(LOW_EYE);
    if (i === 1) mesh.scale.x = -1; // mirrored: both inner corners face the centre
    mesh.renderOrder = 19;
    mesh.frustumCulled = false;
    meshes.push(mesh);
  }
  return { meshes, open, inten, spin, look };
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
  // fresh nodes per material (fresnel rim, the shadow clip, the white-hot seam where metal leaves the pool)
  const fres = (): NF => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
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

const venuzdonoa: CinematicDef = {
  id: 'venuzdonoa',
  title: 'SOLE NERO, SPADA NERA',
  subtitle: 'Anos Voldigoad — Persino la ragione si inchina al Re Demone.',
  owner: 'anos-voldigoad',
  fn: (ctx, tl) => {
    const { fx, slab, character, colors, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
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
    const eyes = makeEyes(fx, pal);
    const circles = CIRCLES.map((o) => makeCircle(fx, pal, o, new THREE.Vector3(PEDESTAL.x, o.y, PEDESTAL.z)));
    circles.forEach((c, i) => (c.mesh.renderOrder = 22 + i));
    const sun = makeSun(fx, pal, clock);
    const pool = makePool(fx, pal, clock);
    pool.mesh.position.set(pedestalTop.x, poolY, pedestalTop.z);
    const rift = makeRift(fx, pal);
    const sword = makeSword(fx, pal, poolY + 0.002);
    // the sword waits point-down inside the shadow, entirely below the pool (clipped)
    sword.group.position.set(pedestalTop.x, -0.2, pedestalTop.z + 0.1);
    sword.group.rotation.z = Math.PI;

    const st = { spin: 1, eyeSpin: 0, sunOn: 0 };
    fx.onUpdate((dt) => {
      clock.value += dt;
      sun.group.quaternion.copy(cam.quaternion);
      const sy = sun.group.position.y;
      for (const c of circles) {
        c.spin.value += dt * c.speed * st.spin;
        const k = 1 - Math.abs(sy - c.y) / 0.45;
        c.flare.value = st.sunOn * (k > 0 ? k : 0);
      }
      eyes.spin.value += dt * st.eyeSpin;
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
    const sunTop = new THREE.Vector3(PEDESTAL.x, SUN_TOP, SUN_Z);
    const poolC = new THREE.Vector3(pedestalTop.x, poolY + 0.02, pedestalTop.z);
    let stopBlack: (() => void) | null = null;
    let stopEmbers: (() => void) | null = null;
    let stopTrail: ((fade?: number) => void) | null = null;

    /** The cut halves of a circle crumble into red-black ash (spawned along its rings, staggered over the burn). */
    const crumbleCircle = (c: Circle): void => {
      const n = c.cutN.value;
      const tx = -n.y;
      const ty = n.x;
      const sep = c.R * SEP_K;
      const sl = c.R * SLIDE_K;
      for (let k = 0; k < 26; k++) {
        const phi = Math.random() * TAU;
        const rr = c.R * (k % 3 === 0 ? 0.62 : k % 3 === 1 ? 0.84 : 1.0);
        let qx = Math.cos(phi) * rr;
        let qy = Math.sin(phi) * rr;
        const s = qx * n.x + qy * n.y + c.cutD.value >= 0 ? 1 : -1;
        qx += s * (n.x * sep + tx * sl);
        qy += s * (n.y * sep + ty * sl);
        pt.set(c.center.x + qx, c.y, c.center.z - qy);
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
      for (let k = 0; k < 36; k++) {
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

    /* ── BEAT 0 · the vault goes black ───────────────────────────────────── */
    tl.call(() => {
      fx.ambience(0.03, 0.3);
      fx.key({ color: BLOOD, intensity: 0.06, angle: 0.18, duration: 0.3 });
      fx.post('vignette', 1.2, 0.4);
      fx.post('saturation', 0.92, 0.4);
      fx.edgeGlow(BLOOD, 0.1, 0.4);
      fx.pedestalGlow(BLOOD, 0.4, 0.3);
      fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.6 });
      void fx.cameraTo(LOW, { duration: 1.0, ease: 'power2.inOut' });
    }, [], 0);

    /* ── BEAT 1 · the Magic Eyes of Destruction open ─────────────────────── */
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.8, rate: 0.72 });
      fx.light([0, 4.0, -5.4], { color: CRIM, intensity: 9, distance: 13, attack: 0.12, duration: 1.0 });
      fx.haze(CRIM, 0.6, 1.0);
    }, [], T_EYES);
    tl.fromTo(eyes.open, { value: 0 }, { value: 1.08, duration: 0.14, ease: 'power3.out', immediateRender: false }, T_EYES);
    tl.to(eyes.open, { value: 1, duration: 0.12, ease: 'power2.inOut' }, T_EYES + 0.14);
    tl.fromTo(eyes.inten, { value: 0 }, { value: 2.6, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_EYES);
    tl.to(eyes.inten, { value: 1.7, duration: 0.3, ease: 'power1.out' }, T_EYES + 0.12);
    // the iris circles lock into place: two mechanical clacks
    for (let i = 0; i < T_LOCK.length; i++) {
      const t = T_LOCK[i]!;
      tl.to(eyes.spin, { value: (i + 1) * 0.125, duration: 0.05, ease: 'back.out(3)' }, t);
      tl.call(() => fx.sfx('ui_click', { volume: 0.75, rate: 0.55 + i * 0.12 }), [], t);
    }
    tl.call(() => {
      st.eyeSpin = 0.09;
      // the gaze alone fissures the stone
      fx.crack([pedestalTop.x, pedestalTop.y + 0.012, pedestalTop.z], { color: CRIM, radius: 0.85, duration: 1.0, intensity: 3, scale: 4 });
      fx.pedestalGlow(CRIM, 1.2, 0.2);
    }, [], T_LOCK[1] + 0.05);
    tl.to(eyes.look.value, { x: 0.1, y: -0.1, duration: 0.3, ease: 'power2.inOut' }, T_CIRC[0] - 0.06);

    /* ── BEAT 2 · four magic circles, projected by the gaze ──────────────── */
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.35, rate: 0.6 });
      fx.key({ color: mixHex(CRIM, VIOLET, 0.35), intensity: 0.32, angle: 0.34, duration: 0.4 });
      fx.light([PEDESTAL.x, 3.2, PEDESTAL.z + 0.6], { color: CRIM, intensity: 8, distance: 9, attack: 0.25, duration: 0.9 });
      const c0 = circles[0]!.center;
      for (const m of eyes.meshes) fx.beam(m.position, c0, { color: CRIM, width: 0.022, duration: 0.5, intensity: 3, attack: 0.05 });
      rig.push(0.05, 0.8);
    }, [], T_CIRC[0]);
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i]!;
      const t = T_CIRC[i]!;
      tl.fromTo(c.trace, { value: 0 }, { value: 1, duration: TRACE_DUR, ease: 'power2.out', immediateRender: false }, t);
      tl.fromTo(c.inten, { value: 0 }, { value: 2.2, duration: 0.08, ease: 'none', immediateRender: false }, t);
      tl.call(() => {
        fx.sfx('synergy_link', { volume: 0.5, rate: 0.56 + i * 0.08 });
        fx.burst({
          count: 14,
          at: c.center,
          ring: { radius: [c.R * 0.95, c.R * 1.02] },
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

    /* ── BEAT 3 · Jio Graze: the black sun ───────────────────────────────── */
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.7, rate: 0.6 });
      fx.sfx('mythic_charge', { volume: 0.5, rate: 0.75, delay: 0.1 });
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
    tl.call(() => {
      st.sunOn = 1;
      fx.light(sunTop, { color: CRIM, intensity: 16, distance: 10, attack: 0.08, duration: 0.9 });
      fx.haze(CRIM, 1.0, 1.2);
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

    // the descent through the funnel
    tl.to(sun.group.position, { y: SUN_HOVER, duration: T_HOVER - T_DESC, ease: 'power2.inOut' }, T_DESC);
    tl.to(sun.radius, { value: SUN_R1, duration: T_HOVER - T_DESC, ease: 'power1.inOut' }, T_DESC);
    tl.to(st, { spin: 2.6, duration: 0.4, ease: 'power2.in' }, T_DESC);
    tl.to(st, { eyeSpin: 0.3, duration: 0.4, ease: 'power2.in' }, T_DESC);
    tl.call(() => {
      void fx.cameraTo(DRAW, { duration: 0.62, ease: 'power2.inOut' });
      rig.push(0, 0.6);
      rig.dutch(-0.04, 0.6);
      fx.key({ color: CRIM, intensity: 0.26, angle: 0.3, duration: 0.5 });
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.8 });
      // the table trembles in the heat (done well before the cut's jolt)
      for (const s of tableSlabs) fx.jolt(s.group, { height: 0.04 + Math.random() * 0.04, tilt: 0.05, duration: 0.3, delay: Math.random() * 0.2 });
    }, [], T_DESC + 0.08);
    tl.call(() => {
      fx.light([PEDESTAL.x, SUN_HOVER, SUN_Z + 0.5], { color: CRIM, intensity: 12, distance: 8, attack: 0.2, duration: 0.8 });
      fx.edgeGlow(CRIM, 0.3, 0.3);
    }, [], T_HOVER - 0.08);

    /* ── BEAT 4 · Venuzdonoa is drawn out of the shadow ──────────────────── */
    tl.fromTo(pool.open, { value: 0 }, { value: 1, duration: 0.24, ease: 'power3.out', immediateRender: false }, T_POOL);
    tl.fromTo(pool.rim, { value: 0 }, { value: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_POOL);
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
    tl.to(eyes.inten, { value: 2.3, duration: 0.08, ease: 'power2.out' }, T_DRAW);
    tl.to(eyes.inten, { value: 1.7, duration: 0.3, ease: 'power1.out' }, T_DRAW + 0.08);
    tl.fromTo(sword.charge, { value: 0 }, { value: 1.05, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_DRAW + 0.1);
    tl.fromTo(sword.glint, { value: -0.1 }, { value: 1.15, duration: 0.24, ease: 'power2.inOut', immediateRender: false }, T_DRAWN - 0.04);
    tl.to(sword.edgeI, { value: 1.1, duration: 0.2 }, T_DRAWN - 0.04);
    // a twirl up into a guard over the shoulder, and a hair of wind-up
    tl.to(sword.group.position, { x: H_GUARD.x, y: H_GUARD.y, z: H_GUARD.z, duration: T_GUARD - T_DRAWN, ease: 'power2.inOut' }, T_DRAWN);
    tl.to(sword.group.rotation, { z: THETA_GUARD, duration: T_GUARD - T_DRAWN, ease: 'power2.inOut' }, T_DRAWN);
    tl.to(sword.group.rotation, { z: THETA_GUARD + 0.16, duration: 0.04, ease: 'power1.out' }, T_GUARD);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 0.7 }), [], T_DRAWN);

    /* ── BEAT 5 · one slash ──────────────────────────────────────────────── */
    tl.call(() => {
      stopTrail = fx.trail(sword.tip, { color: CRIM, width: 0.34, length: 16, intensity: 3.2 });
      fx.sfx('vfx_slash', { volume: 1, rate: 0.82 });
    }, [], T_SWING - 0.005);
    tl.to(sword.group.rotation, { z: THETA_END, duration: T_CUT - T_SWING, ease: 'power3.in' }, T_SWING);
    tl.to(sword.group.position, { x: H_END.x, y: H_END.y, z: H_END.z, duration: T_CUT - T_SWING, ease: 'power2.in' }, T_SWING);

    tl.call(() => {
      st.spin = 0;
      st.eyeSpin = 0;
      st.sunOn = 0;
      stopBlack?.();
      stopEmbers?.();
      fx.hitStop(0.1, 0.04);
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
      for (const c of circles) {
        // circle-local frame: x = world x, y = −world z
        c.cutN.value.set(N.x / len, -N.z / len);
        V.subVectors(c.center, cam.position);
        c.cutD.value = N.dot(V) / len;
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

      fx.flash(CRIM, 0.38, 0.3);
      fx.shake(0.85);
      fx.fov(-5);
      rig.dutch(0.07, 0.06);
      fx.post('chroma', 0.014, 0.03);
      fx.shock(S0, { strength: 0.035, duration: 0.55, radius: 0.9 });
      fx.light(S0, { color: HOT, intensity: 42, distance: 12, duration: 0.6 });
      fx.haze(CRIM, 1.4, 1.0);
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
    tl.to(eyes.inten, { value: 3.0, duration: 0.03, ease: 'none' }, T_CUT);
    tl.to(eyes.inten, { value: 1.6, duration: 0.2, ease: 'power2.out' }, T_PART);

    // everything the cut crossed comes apart along it
    tl.call(() => {
      rig.dutch(0, 0.5);
      fx.post('chroma', 0, 0.4);
      for (const s of tableSlabs) {
        const p = s.group.position;
        fx.jolt(s.group, { height: 0.12 + Math.random() * 0.06, tilt: 0.1, duration: 0.45, delay: Math.hypot(p.x - pedestalTop.x, p.z - pedestalTop.z) * 0.02 });
      }
    }, [], T_PART);
    for (let i = 0; i < circles.length; i++) {
      const c = circles[i]!;
      tl.set(c.edge, { value: 1 }, T_PART);
      tl.to(c.inten, { value: 3.0, duration: 0.05, ease: 'none' }, T_PART);
      tl.to(c.split, { value: c.R * SEP_K, duration: 0.2, ease: 'power3.out' }, T_PART);
      tl.to(c.slide, { value: c.R * SLIDE_K, duration: 0.5, ease: 'power2.in' }, T_PART + 0.02);
      tl.to(c.edge, { value: 0, duration: 0.3, ease: 'power1.in' }, T_PART + 0.06);
      tl.fromTo(c.burn, { value: -0.1 }, { value: 1.08, duration: 0.46, ease: 'power1.in', immediateRender: false }, T_CRUMBLE + i * 0.03);
      tl.to(c.inten, { value: 0, duration: 0.1 }, T_SETTLE - 0.04);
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
      for (const c of circles) crumbleCircle(c);
      crumbleSun();
      fx.sfx('mythic_explosion', { volume: 0.45, rate: 0.55 });
      fx.haze(BLOOD, 0.8, 1.0);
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

    /* ── BEAT 6 · chiburi, then back into the shadow ─────────────────────── */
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
        fx.burst({
          count: 1,
          at: pt,
          velocity: { dir, cone: 0.3, speed: [1.5, 3] },
          life: [0.25, 0.45],
          size: [0.014, 0.024],
          color: CRIM,
          gravity: 5,
          drag: 1,
          shape: 'ember',
          intensity: 2.4,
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

    /* ── BEAT 7 · the slab rises out of the same shadow, unbothered ──────── */
    tl.call(() => void fx.cameraTo(REVEAL, { duration: 0.6, ease: 'power2.inOut' }), [], T_RISE - 0.14);
    tl.to(eyes.open, { value: 0.42, duration: 0.18, ease: 'power2.inOut' }, T_NARROW);
    tl.to(eyes.look.value, { x: 0, y: 0, duration: 0.2, ease: 'power2.inOut' }, T_NARROW);
    tl.to(eyes.open, { value: 0, duration: 0.12, ease: 'power2.in' }, T_CLOSE);
    tl.to(eyes.inten, { value: 0, duration: 0.15, ease: 'power1.in' }, T_CLOSE + 0.08);

    reveal(ctx, tl, T_RISE);
    enterFrom(ctx, tl, T_RISE, { offset: [0, -2.05, 0], duration: RISE_DUR, ease: 'power3.out' });
    tl.call(() => {
      fx.key({ color: mixHex(WARM, CRIM, 0.2), intensity: 1.0, angle: 0.27, duration: 0.35 });
      fx.ambience(0.4, 0.45);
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

    // a tiny tilt of the head — smug — then rest
    tl.to(slab.body.rotation, { z: 0.035, duration: 0.14, ease: 'sine.out' }, T_TILT);
    settle(ctx, tl, T_SETTLE, 0.15);
    tl.to({}, { duration: 0.03 }, '>');
  },
};

export default venuzdonoa;
