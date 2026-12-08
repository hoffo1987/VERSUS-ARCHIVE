import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  cross,
  dot,
  max,
  length,
  normalize,
  smoothstep,
  step,
  mix,
  sin,
  cos,
  atan,
  fract,
  floor,
  hash,
  time,
  instancedBufferAttribute,
  normalView,
  positionLocal,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { Slab } from '../../engine/SlabFactory';
import { SLAB, slotCenter, type PlayerId } from '../../engine/layout';
import { reveal, settle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  全知全能 // L'ONNIPOTENTE — Yhwach (Bleach: Thousand-Year Blood War)      ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  The grammar is the Almighty itself: first HE SEES (eyes, nothing but eyes), then he WEIGHS every future
 *  (a cloud of sand, each grain a possible future), then he CHANGES the future (erasure, Auswählen) and
 *  only one future is left standing: the slab. The camera never shows him "arriving": he was always there.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.62  ECU, frontal, high in the dark · THE EYE. Blackout. One huge almond eye opens slowly in the
 *                void above the vault — sclera of reishi light, a gold iris with several black pupils darting
 *                in saccades (the Almighty's eye). A few slits of light twitch around it. Wet lid clicks.
 *                Caption (Yhwach): «L'Onnipotente non è il potere di vedere il futuro.»
 *  S2 0.62–1.30  Over P1's row, low, dutch · THE ROOM SEES. Hard cut: eyes open EVERYWHERE — the far wall,
 *                the flanks, on the table among the slabs — blue-black reishi soot spirals in. 1.16: with one
 *                click, every pupil in the room snaps onto the pedestal.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.30–2.06  Frontal medium, slow push · THE SAND OF FUTURES. Yhwach likens his power to a cloud of sand,
 *                every grain a possible future: an instanced vortex of 1400 grains whirls around the pedestal
 *                and seven translucent ghost-slabs (seven futures) branch out of it, each on a fate thread.
 *                A gold focus ring weighs them one by one, left to right.
 *  S4 2.06–2.78  Wide, low · 全知全能. Yhwach towers in the haze behind the pedestal (ink stencil apparition,
 *                bone on black, risen out of the dark), the room's eyes crawling over his silhouette like his
 *                final form. Fighting-game CUT-IN on his own eyes (calibrated on the portrait): the irises and
 *                pupils SPLIT IN TWO — the canonical activation of The Almighty — and the giant's eyes ignite.
 *  S5 2.78–3.42  Frontal, low, dutch, SPEED RAMP 0.25 · ERASED (sfxKey mythic_glass). Hit-stop; six futures
 *                collapse into lines and shatter into black glass outside-in, threads snapping, the sand blown
 *                away; the few grains of the chosen future drift into the last one. Caption: «È il potere di
 *                cambiarlo.» (未来を改変する力).
 *  S6 3.42–4.06  High crane over the whole table · AUSWÄHLEN (聖別). Thin pillars of light rain on every slab
 *                already placed, the slabs jolt and their light is ripped out in arcs into the last future.
 *
 *  III · HERO FRAME
 *  S7 4.06–6.00  Low hero angle → mythic pose · THE ONLY FUTURE. A broad pale-gold column falls on the
 *                pedestal, the Quincy star cross inks itself behind the slab and on the disc, the slab expands
 *                out of a line (the erasure in reverse); HERO FRAME + title at 4.24. 4.62: every eye in the room
 *                turns to stare straight into the lens… 4.78: and they all close. Settle 5.78 → 5.96.
 *
 *  Source nods: The Almighty's multi-pupil "all-seeing eyes" (全てを見通す眼) and the split irises on activation ·
 *  «The Almighty is not the power to "see the future". It is the power to change the future.» (ch. 678) · the
 *  futures as grains in a cloud of sand · Auswählen, the holy selection that strips every Quincy of his power
 *  in pillars of light · the Wandenreich / Quincy star cross · his eye-covered shadow form.
 *
 *  Sound (sparse; his theme plays underneath): vfx_shadow + mythic_rumble (the dark) · ui_hover lid clicks ·
 *  ui_click (the lock) · vfx_cosmic + card_whoosh (futures) · ui_hover ticks (weighing) · mythic_charge (giant) ·
 *  stat_tick + rarity_rare (the split) · mythic_glass + clash_crack (the erasure) · vfx_lightning + vfx_aura +
 *  mythic_charge (Auswählen) · vfx_lightning + card_place + rarity_epic (the slab) · ui_click / vfx_shadow (eyes).
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V3U = THREE.UniformNode<'vec3', THREE.Vector3>;
type Ghost = ReturnType<FxScope['ghost']>;

const TAU = Math.PI * 2;

/* palette: black, reishi blue-white, bone, pale gold */
const INK = '#04060B';
const SHADOW_BLUE = '#0B1430';
const SOOT = '#101A38';
const REISHI = '#9FC4FF';
const REISHI_WHITE = '#E6F0FF';
const BONE = '#E8E4D8';
const PALE_GOLD = '#E9D49A';
const GOLD_HOT = '#FFF1CC';
const EDGE_BLUE = '#22407F';
const KEY_WARM = mixHex(PALE_GOLD, '#FFF4E6', 0.55);

/* ── beats (timeline seconds; the director's 0.45 s prelude comes before 0) ── */
const T_S2 = 0.62;
const T_LOCK = 1.16;
const T_S3 = 1.3;
const T_FUT = 1.38;
const T_THREAD = 1.62;
const T_SCAN = 1.68;
const SCAN_HOP = 0.045;
const T_S4 = 2.06;
const T_CUTIN = 2.16;
const T_SPLIT = 2.5;
const T_S5 = 2.78;
const T_ERASE = 2.86;
const ERASE_STEP = 0.045;
const T_S6 = 3.42;
const T_AUS = 3.46;
/** Seconds an Auswählen pillar takes to fall from the dark to its target. */
const FALL = 0.1;
const T_S7 = 4.06;
const T_COLUMN = 4.08;
const T_GLYPH = 4.1;
const T_MAT = 4.2;
const T_HERO = 4.24;
const T_STARE = 4.62;
const T_CLOSE = 4.78;
const T_SETTLE = 5.78;

/* ── camera ── */
const GREAT_EYE = new THREE.Vector3(0, 4.75, -3.75);
const S1_A: CameraPose = { position: [0.6, 4.42, -0.55], target: [0, 4.72, -3.75], fov: 34 };
const S1_B: CameraPose = { position: [0.32, 4.6, -1.25], target: [0, 4.74, -3.75], fov: 31 };
const S2_A = orbit({ target: [0, 1.25, -0.8], yaw: -56, pitch: 10, dist: 7.0, fov: 42 });
const S2_B = orbit({ target: [0, 1.3, -0.8], yaw: -47, pitch: 8, dist: 6.2, fov: 42 });
const S3_A = orbit({ target: [0, 1.4, -0.85], yaw: 0, pitch: 7, dist: 6.6, fov: 44 });
const S3_B = orbit({ target: [0, 1.45, -0.85], yaw: 3, pitch: 5, dist: 5.5, fov: 44 });
const S4_A = orbit({ target: [0, 2.9, -1.7], yaw: 9, pitch: -5, dist: 9.8, fov: 46 });
const S4_B = orbit({ target: [0, 2.95, -1.7], yaw: 4, pitch: -4, dist: 8.6, fov: 46 });
const S5_A = orbit({ target: [0, 1.55, -0.9], yaw: -5, pitch: -3, dist: 5.2, fov: 48 });
const S5_B = orbit({ target: [0, 1.55, -0.9], yaw: -2, pitch: -2, dist: 4.5, fov: 48 });
const S6_A = orbit({ target: [0, 0.35, -0.5], yaw: -12, pitch: 44, dist: 10.6, fov: 48 });
const S6_B = orbit({ target: [0, 0.45, -0.5], yaw: 5, pitch: 48, dist: 9.4, fov: 48 });
const S7_A = SHOT.hero({ dist: 4.3, pitch: -13, yaw: 9, fov: 46 });
const S7_B = SHOT.hero({ dist: 3.9, pitch: -9, yaw: 4, fov: 45 });

/* ── the portrait (public/assets/portraits/yhwach.webp, 640 × 768): squinting eyes, irises fractions ── */
const IMG_EYE_L: readonly [number, number] = [238 / 640, 430 / 768];
const IMG_EYE_R: readonly [number, number] = [395 / 640, 431 / 768];
const EYES_FOCUS: readonly [number, number] = [0.495, 0.556];
/** almond size in the image (fractions of width / height) */
const IMG_EYE_W = 82 / 640;
const IMG_EYE_H = 22 / 768;

/* the seven possible futures (offsets from the rest pose); index 3 is the one that comes true */
interface FutureSpec {
  off: readonly [number, number, number];
  yaw: number;
  roll: number;
}
const FUTURES: readonly FutureSpec[] = [
  { off: [-2.35, 0.12, -0.5], yaw: 0.42, roll: 0.07 },
  { off: [-1.5, 1.08, -1.05], yaw: 0.26, roll: -0.1 },
  { off: [-1.28, -0.4, 0.6], yaw: 0.3, roll: 0.13 },
  { off: [0, 0, 0], yaw: 0, roll: 0 },
  { off: [2.35, 0.1, -0.5], yaw: -0.42, roll: -0.07 },
  { off: [1.52, 1.1, -1.05], yaw: -0.26, roll: 0.1 },
  { off: [1.3, -0.42, 0.6], yaw: -0.3, roll: -0.13 },
];
const CHOSEN = 3;
const BRANCH_ORDER = [3, 2, 4, 0, 6, 1, 5] as const;
const SCAN_ORDER = [0, 1, 2, 6, 5, 4, 3] as const;
const ERASE_ORDER = [
  [0, 4],
  [1, 5],
  [2, 6],
] as const;

/* fallback Auswählen targets when the table is still empty (slot indices per side) */
const EMPTY_SLOTS: readonly (readonly [PlayerId, number])[] = [
  [0, 0],
  [0, 2],
  [0, 5],
  [1, 0],
  [1, 2],
  [1, 5],
];

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

const col = (hex: string): CU => uniform(new THREE.Color(hex));

/* ══ the eyes ═══════════════════════════════════════════════════════════════════════════════
   One instanced billboard for every eye in the vault. Per eye (instanced attribute): the moment it
   opens, its gaze on the pedestal in its own rolled plane — recomputed every frame for the current
   camera, so the lock reads from any angle of every shot — and a seed for its pupils (3-5, orbiting
   slowly), saccades and blinks. `open` sweeps up to open them in turn and back to 0 to close them.  */
const EYE_A = 2.3; // almond half-width in units of its half-height
const EYE_M = 1.3; // quad margin around the almond (room for the halo)
const IRIS_R = 0.74;

interface EyeSpec {
  p: THREE.Vector3;
  s: number;
  delay: number;
  rollAngle: number;
  roll: THREE.Quaternion;
  phase: number;
}

interface EyeField {
  mesh: THREE.InstancedMesh;
  open: FU;
  lock: FU;
  stare: FU;
  pupil: FU;
  inten: FU;
  op: FU;
}

function placeEyes(center: THREE.Vector3): EyeSpec[] {
  const out: EyeSpec[] = [];
  const Z = new THREE.Vector3(0, 0, 1);
  const r = (a: number, b: number): number => a + Math.random() * (b - a);
  const push = (x: number, y: number, z: number, s: number, delay: number, roll = r(-0.28, 0.28)): void => {
    out.push({ p: new THREE.Vector3(x, y, z), s, delay, rollAngle: roll, roll: new THREE.Quaternion().setFromAxisAngle(Z, roll), phase: r(0, TAU) });
  };
  // the one above them all opens first, alone, in the dark (S1)
  push(GREAT_EYE.x, GREAT_EYE.y, GREAT_EYE.z, 0.52, 0.0, 0);
  // two high sentinels flanking it
  push(-3.3, 4.6, -3.5, 0.3, 0.36);
  push(3.4, 4.45, -3.4, 0.28, 0.4);
  // the far wall of the vault
  for (let i = 0; i < 20; i++) {
    let x = center.x - 6.2 + (12.4 * i) / 19 + r(-0.35, 0.35);
    if (Math.abs(x - center.x) < 1.1) x = center.x + (x < center.x ? -1 : 1) * r(1.1, 1.6);
    push(x, r(0.9, 4.1), r(-3.7, -2.5), r(0.12, 0.24), r(0.34, 0.95));
  }
  // the flanks (kept clear of the S2 camera on P1's side)
  for (let i = 0; i < 12; i++) push((i % 2 ? 1 : -1) * r(3.1, 5.4), r(0.9, 3.1), r(-1.8, 0.4), r(0.1, 0.19), r(0.38, 1.0));
  // the table itself, among the slabs
  for (let i = 0; i < 9; i++) push((i % 2 ? 1 : -1) * r(1.9, 6.4), r(0.24, 0.42), r(-2.6, 1.6), r(0.055, 0.09), r(0.4, 1.02));
  return out;
}

function makeEyes(fx: FxScope, specs: readonly EyeSpec[], focus: THREE.Vector3): EyeField {
  const n = specs.length;
  const open = uniform(-0.2);
  const lock = uniform(0);
  const stare = uniform(0);
  const pupil = uniform(0.13);
  const inten = uniform(1);
  const op = uniform(1);
  const cSclera = col(REISHI_WHITE);
  const cIris = col(PALE_GOLD);
  const cRim = col(REISHI);
  const cInk = col(INK);

  // per eye: opening moment, gaze on the focus (updated per frame), seed
  const arr = new Float32Array(n * 4);
  specs.forEach((e, i) => {
    arr[i * 4] = e.delay;
    arr[i * 4 + 3] = Math.random();
  });
  const attr = new THREE.InstancedBufferAttribute(arr, 4);
  attr.setUsage(THREE.DynamicDrawUsage);

  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.NormalBlending }),
  );
  const aE = instancedBufferAttribute<'vec4'>(attr, 'vec4');
  const h1 = hash(aE.w.mul(91.7).add(1.3));
  const h2 = hash(aE.w.mul(53.1).add(7.9));
  const h3 = hash(aE.w.mul(17.3).add(4.2));

  // the almond: lids y = ±open·(1 − x²), pointed corners at x = ±1
  const p = uv().sub(0.5).mul(vec2(2 * EYE_M * EYE_A, 2 * EYE_M));
  const xn = p.x.div(EYE_A);
  const present = open.sub(aE.x).add(0.1).mul(9.0).clamp(0, 1);
  const blink = float(1).sub(smoothstep(0.975, 1.0, sin(time.mul(h1.mul(1.3).add(0.9)).add(h2.mul(37.0)))).mul(0.92));
  const lidOpen = open.sub(aE.x).mul(4.5).clamp(0, 1).pow(0.6).mul(blink);
  const lid = lidOpen.mul(float(1).sub(xn.mul(xn)).max(0.0));
  const dL = lid.sub(abs(p.y));
  const inside = smoothstep(0.0, 0.05, dL).mul(smoothstep(1.0, 0.96, abs(xn)));
  const rim = smoothstep(0.075, 0.0, abs(dL)).mul(smoothstep(1.04, 0.82, abs(xn)));
  const halo = smoothstep(0.5, 0.0, dL.negate()).mul(step(dL, 0.0)).mul(float(1).sub(abs(xn)).max(0.0)).mul(0.4);

  // gaze: saccades → locked on the pedestal → straight into the lens
  const sacc = floor(time.mul(h3.mul(1.4).add(2.0)).add(h1.mul(11.0)));
  const wander = vec2(hash(sacc.add(h2.mul(31.0))).sub(0.5).mul(1.4), hash(sacc.mul(1.7).add(h3.mul(17.0))).sub(0.5).mul(0.45));
  const gaze = mix(wander, aE.yz, lock).mul(float(1).sub(stare));
  const q = p.sub(gaze);
  const d = length(q);
  const iris = smoothstep(IRIS_R, IRIS_R - 0.05, d);
  const limbal = smoothstep(0.09, 0.0, abs(d.sub(IRIS_R - 0.04)));
  const stria = sin(atan(q.y, q.x).mul(19.0).add(h1.mul(23.0))).mul(0.16).add(0.84);

  // the Almighty's eye: several pupils orbiting inside one iris
  const nP = floor(h2.mul(3.0)).add(3.0);
  const a0 = h3.mul(TAU).add(time.mul(h1.sub(0.5).mul(1.8)));
  const pr = pupil.mul(h1.mul(0.3).add(0.85));
  let pupils: THREE.Node<'float'> = float(0);
  let pRing: THREE.Node<'float'> = float(0);
  for (let k = 0; k < 5; k++) {
    const ak = a0.add(float(k * TAU).div(nP));
    const ck = vec2(cos(ak), sin(ak)).mul(IRIS_R * 0.43);
    const dk = length(q.sub(ck));
    const on = step(k + 0.5, nP);
    pupils = max(pupils, smoothstep(pr, pr.mul(0.7), dk).mul(on));
    pRing = max(pRing, smoothstep(0.04, 0.0, abs(dk.sub(pr.mul(1.15)))).mul(on));
  }

  const shade = smoothstep(0.0, 0.42, dL).mul(0.65).add(0.35); // the lids shade the sclera
  const sclera = cSclera.mul(shade.mul(0.55));
  const irisCol = cIris.mul(stria.mul(1.5)).add(cRim.mul(pRing.mul(1.6)));
  const c1 = mix(sclera, irisCol, iris);
  const c2 = mix(c1, cInk, limbal.mul(0.8));
  const c3 = mix(c2, cInk, pupils);
  mat.colorNode = c3.mul(inside).add(cRim.mul(rim.mul(3.2).add(halo.mul(1.6)))).mul(inten);
  mat.opacityNode = inside.mul(0.97).add(rim).add(halo).min(1.0).mul(present).mul(op);

  const mesh = fx.track(fx.add(new THREE.InstancedMesh(new THREE.PlaneGeometry(2 * EYE_M * EYE_A, 2 * EYE_M), mat, n)));
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 19;

  // billboard every eye towards the lens and aim its gaze at the focus, each frame (no allocations)
  const m = new THREE.Matrix4();
  const qq = new THREE.Quaternion();
  const pp = new THREE.Vector3();
  const ss = new THREE.Vector3();
  const right = new THREE.Vector3();
  const up = new THREE.Vector3();
  const dir = new THREE.Vector3();
  let clock = 0;
  const place = (dt: number): void => {
    clock += dt;
    const cq = fx.camera.quaternion;
    right.set(1, 0, 0).applyQuaternion(cq);
    up.set(0, 1, 0).applyQuaternion(cq);
    let i = 0;
    for (const e of specs) {
      qq.multiplyQuaternions(cq, e.roll);
      pp.set(e.p.x, e.p.y + Math.sin(clock * 0.9 + e.phase) * 0.025, e.p.z);
      ss.set(e.s, e.s, 1);
      m.compose(pp, qq, ss);
      mesh.setMatrixAt(i, m);
      dir.subVectors(focus, e.p).normalize();
      const gx = THREE.MathUtils.clamp(dir.dot(right) * 0.95, -0.8, 0.8);
      const gy = THREE.MathUtils.clamp(dir.dot(up) * 0.5, -0.3, 0.3);
      const c = Math.cos(e.rollAngle);
      const s = Math.sin(e.rollAngle);
      arr[i * 4 + 1] = gx * c + gy * s;
      arr[i * 4 + 2] = -gx * s + gy * c;
      i++;
    }
    mesh.instanceMatrix.needsUpdate = true;
    attr.needsUpdate = true;
  };
  place(0);
  fx.onUpdate((dt) => place(dt));
  return { mesh, open, lock, stare, pupil, inten, op };
}

/* ══ the sand of futures ════════════════════════════════════════════════════════════════════
   «Every possible future is a grain in a cloud of sand.» An instanced vortex of grains orbiting the
   pedestal (Keplerian: the inner grains race), each one a streak oriented along its own orbit and
   turned to the lens. `intro` gathers the cloud in from far out, `blow` is the erasure: the grains are
   flung out, flare and die — all but the chosen future's few, which drift into the last future.     */
const SAND_N = 1400;

interface Sand {
  mesh: THREE.InstancedMesh;
  intro: FU;
  blow: FU;
  op: FU;
}

function makeSand(fx: FxScope, center: THREE.Vector3, chosenAt: THREE.Vector3): Sand {
  const intro = uniform(0);
  const blow = uniform(0);
  const op = uniform(1);
  const camPos: V3U = uniform(new THREE.Vector3());
  const C = uniform(center.clone());
  const target = uniform(chosenAt.clone());
  const cReishi = col(REISHI);
  const cWhite = col(REISHI_WHITE);
  const cGold = col(PALE_GOLD);
  const clock = fx.vfx.simTime; // follows hit-stop and speed ramps

  const arr = new Float32Array(SAND_N * 4);
  for (let i = 0; i < SAND_N; i++) {
    const u = Math.random();
    arr[i * 4] = 0.55 + Math.pow(u, 0.7) * 2.7; // orbit radius
    arr[i * 4 + 1] = Math.random() * TAU; // phase
    arr[i * 4 + 2] = 0.3 + Math.random() * 2.6 * (1 - u * 0.35); // height
    arr[i * 4 + 3] = Math.random(); // seed
  }
  const attr = new THREE.InstancedBufferAttribute(arr, 4);
  const a = instancedBufferAttribute<'vec4'>(attr, 'vec4');
  const r0 = a.x;
  const h1 = hash(a.w.mul(37.1).add(0.7));
  const h2 = hash(a.w.mul(71.3).add(2.9));
  const h3 = hash(a.w.mul(13.7).add(5.3));
  const chosen = step(0.9, h3);

  const w = float(1.7).div(r0.add(0.35)).mul(h1.mul(0.5).add(0.75));
  const ang = a.y.add(clock.mul(w));
  const blowK = blow.pow(0.7);
  const rr = r0
    .mul(float(1).add(float(1).sub(intro).mul(2.2)))
    .add(blowK.mul(h2.mul(3.2).add(1.4)).mul(float(1).sub(chosen)));
  const y = a.z
    .add(sin(clock.mul(1.3).add(a.w.mul(30.0))).mul(0.08))
    .add(float(1).sub(intro).mul(h1.sub(0.5)).mul(1.4))
    .add(blowK.mul(h1.sub(0.35)).mul(1.3).mul(float(1).sub(chosen)));
  const orbitP = vec3(C.x.add(cos(ang).mul(rr)), y, C.z.add(sin(ang).mul(rr).mul(0.85)));
  const gatherK = smoothstep(0.05, 0.75, blow).mul(chosen);
  const jitter = vec3(h1.sub(0.5), h2.sub(0.5), h3.sub(0.5)).mul(0.4);
  const P = mix(orbitP, target.add(jitter), gatherK);

  // streak along the orbit tangent, the other axis turned towards the lens
  const tangent = normalize(vec3(sin(ang).negate(), 0.0, cos(ang).mul(0.85)));
  const view = normalize(camPos.sub(P));
  const side = normalize(cross(tangent, view));
  const size = h2.mul(0.011).add(0.005);
  const len = size.mul(w.mul(rr).mul(3.0).add(1.0)).mul(float(1).sub(gatherK.mul(0.6)));
  const pl = positionLocal;
  const mat = additiveMat(fx);
  mat.positionNode = P.add(tangent.mul(pl.x.mul(len))).add(side.mul(pl.y.mul(size)));

  const dd = length(uv().sub(0.5).mul(vec2(2.0, 2.0)));
  const dot0 = smoothstep(1.0, 0.0, dd).pow(1.6);
  const twinkle = sin(clock.mul(h1.mul(9.0).add(4.0)).add(a.w.mul(60.0))).mul(0.35).add(0.65);
  const tint = mix(mix(cReishi, cWhite, h2), cGold, step(0.78, h1).max(chosen));
  const flare = smoothstep(0.0, 0.06, blow).mul(float(1).sub(smoothstep(0.06, 0.4, blow))).mul(1.2);
  const die = float(1).sub(smoothstep(0.25, 0.95, blow)).mul(float(1).sub(chosen)).add(chosen.mul(float(1).sub(smoothstep(0.7, 1.0, blow))));
  const fadeIn = smoothstep(0.0, 0.6, intro).mul(h3.mul(0.4).add(0.6));
  mat.colorNode = tint.mul(twinkle.mul(1.5).add(0.7).add(flare));
  mat.opacityNode = dot0.mul(fadeIn).mul(0.85).mul(die).mul(op).min(1.0);

  const geo = new THREE.PlaneGeometry(2, 2);
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, SAND_N)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 20;
  mesh.visible = false;
  const cam = fx.camera;
  fx.onUpdate(() => {
    cam.updateMatrixWorld();
    camPos.value.setFromMatrixPosition(cam.matrixWorld);
  });
  return { mesh, intro, blow, op };
}

/* ══ the giant's eyes ═════════════════════════════════════════════════════════════════════════
   Two irises of reishi light composited on the eyes of the apparition (children of its mesh, so they
   follow its billboard, rise and scale). `split` 0 → 1 splits each iris into two, side by side: the
   activation of The Almighty.                                                                       */
interface GiantEyes {
  meshes: THREE.Mesh[];
  inten: FU;
  split: FU;
}

function makeGiantEyes(fx: FxScope, parent: THREE.Mesh, w: number, h: number): GiantEyes {
  const inten = uniform(0);
  const split = uniform(0);
  const cR = col(REISHI_WHITE);
  const cB = col(REISHI);
  const cG = col(PALE_GOLD);
  const mat = additiveMat(fx);
  const ew = IMG_EYE_W * w * 1.25;
  const eh = IMG_EYE_H * h * 2.2;
  const p = uv().sub(0.5).mul(vec2(2.0, 2.0 * (eh / ew)));
  const xn = p.x;
  // almond (a little taller than the drawn squint so the glow breathes over the lids)
  const lid = float(1).sub(xn.mul(xn)).max(0.0).mul(0.3);
  const inside = smoothstep(0.0, 0.03, lid.sub(abs(p.y)));
  const off = split.mul(0.21);
  const rI = float(0.17);
  let ring: THREE.Node<'float'> = float(0);
  let core: THREE.Node<'float'> = float(0);
  for (const sgn of [-1, 1]) {
    const dk = length(p.sub(vec2(off.mul(sgn), 0.0)));
    ring = max(ring, smoothstep(0.035, 0.0, abs(dk.sub(rI))));
    core = max(core, smoothstep(rI, rI.mul(0.45), dk).mul(smoothstep(rI.mul(0.28), rI.mul(0.5), dk)));
  }
  const glow = smoothstep(0.9, 0.0, length(p.mul(vec2(0.8, 2.2)))).mul(0.35);
  mat.colorNode = cR.mul(ring.mul(2.6)).add(cG.mul(core.mul(1.6))).add(cB.mul(glow)).mul(inten);
  mat.opacityNode = ring.add(core.mul(0.8)).mul(inside).add(glow).mul(inten.min(1.0)).min(1.0);
  const geo = new THREE.PlaneGeometry(ew, eh);
  const meshes: THREE.Mesh[] = [];
  for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set((ix - 0.5) * w, (0.5 - iy) * h, 0.02);
    m.renderOrder = -1;
    m.frustumCulled = false;
    fx.add(m, parent);
    meshes.push(m);
  }
  return { meshes, inten, split };
}

/* ══ Auswählen ═══════════════════════════════════════════════════════════════════════════════
   Thin pillars of pale light fall from the dark onto targets (one instanced open cylinder each) and
   a landing ring opens at their feet (instanced flat quads). Per shaft: fall start, fade start,
   tint (0 reishi → 1 pale gold), seed — all on one `clock` (seconds since T_AUS).                */
const PILLAR_H = 9;

interface ShaftSpec {
  base: THREE.Vector3;
  delay: number;
  end: number;
  radius: number;
  ring: number;
  tint: number;
}

interface Shafts {
  pillars: THREE.InstancedMesh;
  rings: THREE.InstancedMesh;
  clock: FU;
}

function makeShafts(fx: FxScope, specs: readonly ShaftSpec[]): Shafts {
  const n = specs.length;
  const clock = uniform(-1);
  const inten = uniform(2.4);
  const cReishi = col(REISHI_WHITE);
  const cGold = col(PALE_GOLD);
  const cWhite = col(GOLD_HOT);
  const arr = new Float32Array(n * 4);
  specs.forEach((s, i) => {
    arr[i * 4] = s.delay;
    arr[i * 4 + 1] = s.end;
    arr[i * 4 + 2] = s.tint;
    arr[i * 4 + 3] = Math.random();
  });
  const attr = new THREE.InstancedBufferAttribute(arr, 4);

  // pillars
  const pMat = additiveMat(fx);
  {
    const a = instancedBufferAttribute<'vec4'>(attr, 'vec4');
    const v = uv().y;
    const age = clock.sub(a.x);
    const fallen = age.div(FALL).clamp(0, 1);
    const front = float(1).sub(fallen);
    const started = step(0.0, age);
    const shown = smoothstep(front.sub(0.01), front.add(0.05), v);
    const head = smoothstep(0.06, 0.0, abs(v.sub(front))).mul(float(1).sub(fallen.mul(0.75)));
    const out = float(1).sub(clock.sub(a.y).div(0.22).clamp(0, 1));
    const face = abs(dot(normalView, positionViewDirection));
    const rain = sin(v.mul(52.0).add(time.mul(34.0)).add(a.w.mul(13.0))).mul(0.2).add(0.8);
    const body = face.pow(1.5).mul(float(1).sub(v).pow(0.5)).mul(rain);
    const root = smoothstep(0.05, 0.0, v).mul(fallen.pow(4.0)).mul(face);
    const tk = float(1).sub(a.z.mul(0.5));
    pMat.colorNode = mix(cReishi, cGold, a.z).mul(inten).mul(tk).add(cWhite.mul(head.add(root.mul(0.5))).mul(inten.mul(0.7)));
    pMat.opacityNode = body.mul(shown).mul(0.8).add(head.mul(face)).add(root).mul(started).mul(out).mul(tk).min(1.0);
  }
  const pGeo = new THREE.CylinderGeometry(1, 1, PILLAR_H, 18, 1, true);
  pGeo.translate(0, PILLAR_H / 2, 0);
  const pillars = fx.track(fx.add(new THREE.InstancedMesh(pGeo, pMat, n)));
  pillars.frustumCulled = false;
  pillars.renderOrder = 23;

  // landing rings
  const rMat = additiveMat(fx);
  {
    const a = instancedBufferAttribute<'vec4'>(attr, 'vec4');
    const r = length(uv().sub(0.5).mul(2.0));
    const landAge = clock.sub(a.x).sub(FALL);
    const landed = step(0.0, landAge);
    const pr = landAge.div(0.4).clamp(0, 1);
    const ringR = pr.pow(0.45).mul(0.78).add(0.16);
    const band = smoothstep(0.06, 0.0, abs(r.sub(ringR))).mul(float(1).sub(pr));
    const disc = smoothstep(0.55, 0.0, r).mul(0.45);
    const inner = smoothstep(0.022, 0.0, abs(r.sub(0.42))).mul(0.7);
    const out = float(1).sub(clock.sub(a.y).div(0.22).clamp(0, 1));
    rMat.colorNode = mix(cReishi, cGold, a.z).mul(inten).add(cWhite.mul(band).mul(inten.mul(0.5)));
    rMat.opacityNode = band.add(disc).add(inner).mul(landed).mul(out).mul(step(r, 1.0)).min(1.0);
  }
  const rGeo = new THREE.PlaneGeometry(1, 1);
  rGeo.rotateX(-Math.PI / 2);
  const rings = fx.track(fx.add(new THREE.InstancedMesh(rGeo, rMat, n)));
  rings.frustumCulled = false;
  rings.renderOrder = 22;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  specs.forEach((sp, i) => {
    pillars.setMatrixAt(i, m.compose(sp.base, q, s.set(sp.radius, 1, sp.radius)));
    rings.setMatrixAt(i, m.compose(sp.base, q, s.set(sp.ring, 1, sp.ring)));
  });
  pillars.instanceMatrix.needsUpdate = true;
  rings.instanceMatrix.needsUpdate = true;
  return { pillars, rings, clock };
}

/* ══ the Quincy cross ═════════════════════════════════════════════════════════════════════════
   Five thin tapered rays (the star cross), the pentagram joining their tips and a double ring, inked
   in order by `draw` 0 → 1. One material, two meshes: a halo behind the slab and a brand on the disc. */
interface QuincyCross {
  back: THREE.Mesh;
  floor: THREE.Mesh;
  draw: FU;
  inten: FU;
  op: FU;
}

function makeQuincyCross(fx: FxScope): QuincyCross {
  const draw = uniform(0);
  const inten = uniform(0);
  const op = uniform(1);
  const cGold = col(PALE_GOLD);
  const cWhite = col(GOLD_HOT);
  const cReishi = col(REISHI);
  const mat = additiveMat(fx);
  const RS = 0.8;
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x);
  // rays: fold the angle onto the nearest of the five arms (periodic: no seam at ±π)
  const sector = TAU / 5;
  const af = fract(ang.sub(Math.PI / 2).div(sector).add(0.5)).sub(0.5).mul(sector);
  const along = r.mul(cos(af));
  const perp = r.mul(abs(sin(af)));
  const reach = draw.mul(1.8).clamp(0, 1).mul(RS);
  const w = float(1).sub(along.div(RS)).max(0.0).mul(0.085).add(0.003);
  const inReach = smoothstep(reach, reach.sub(0.04), along);
  const ray = smoothstep(w, w.mul(0.3), perp).mul(inReach);
  const rayCore = smoothstep(w.mul(0.3), 0.0, perp).mul(inReach);
  // pentagram: the line through tips k−1 and k+1 sits 0.309·R out along arm k
  const lineReach = draw.mul(2.0).sub(0.55).clamp(0, 1).mul(0.951 * RS);
  let lines: THREE.Node<'float'> = float(0);
  for (let k = 0; k < 5; k++) {
    const th = Math.PI / 2 + (k * TAU) / 5;
    const nx = Math.cos(th);
    const ny = Math.sin(th);
    const dn = p.x.mul(nx).add(p.y.mul(ny)).sub(0.309 * RS);
    const al = p.x.mul(-ny).add(p.y.mul(nx));
    lines = max(lines, smoothstep(0.016, 0.0, abs(dn)).mul(step(abs(al), lineReach)));
  }
  // the ring is drawn round from the top arm
  const ringReach = draw.mul(1.6).sub(0.6).clamp(0, 1);
  const around = fract(ang.sub(Math.PI / 2).div(TAU).add(1.0));
  const circle = smoothstep(0.012, 0.0, abs(r.sub(RS * 1.1))).mul(step(around, ringReach)).mul(0.85);
  const circle2 = smoothstep(0.008, 0.0, abs(r.sub(RS * 1.17))).mul(ringReach).mul(0.45);
  const core = smoothstep(0.08, 0.0, r);
  mat.colorNode = cGold
    .mul(ray)
    .add(cWhite.mul(rayCore.add(core)))
    .add(cReishi.mul(lines.add(circle).add(circle2)))
    .mul(inten);
  mat.opacityNode = op.mul(step(r, 1.0));

  const geo = new THREE.PlaneGeometry(1, 1);
  const back = fx.add(new THREE.Mesh(geo, mat));
  back.renderOrder = 18;
  back.frustumCulled = false;
  const floorMesh = fx.add(new THREE.Mesh(geo.clone(), mat));
  floorMesh.renderOrder = 18;
  floorMesh.frustumCulled = false;
  return { back, floor: floorMesh, draw, inten, op };
}

/* ══ fate threads (thin glowing tubes from the pedestal to each future) ═════════════════════ */
function makeThreadMaterial(fx: FxScope): { material: THREE.MeshBasicNodeMaterial; draw: FU; op: FU } {
  const draw = uniform(0);
  const op = uniform(1);
  const cR = col(REISHI);
  const material = additiveMat(fx);
  const u = uv().x;
  const pulse = sin(u.mul(28.0).sub(time.mul(10.0))).mul(0.5).add(0.5);
  material.colorNode = cR.mul(pulse.mul(1.6).add(1.4));
  material.opacityNode = smoothstep(draw, draw.sub(0.06), u).mul(pulse.mul(0.45).add(0.55)).mul(op);
  return { material, draw, op };
}

function makeThread(fx: FxScope, material: THREE.Material, from: THREE.Vector3, to: THREE.Vector3): THREE.Mesh {
  const mid = from.clone().lerp(to, 0.5);
  mid.y += 0.4;
  const curve = new THREE.QuadraticBezierCurve3(from.clone(), mid, to.clone());
  const mesh = fx.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.007, 5, false), material));
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  return mesh;
}

/* ══ the cut-in's split irises (DOM, composited on the exact eyes of the art) ══════════════════ */
function splitIrises(art: HTMLDivElement, toWindow: (x: number, y: number) => { x: number; y: number }, imgW: number, imgH: number): {
  irises: HTMLDivElement[];
  left: HTMLDivElement[];
  right: HTMLDivElement[];
  glints: HTMLDivElement[];
} {
  const irises: HTMLDivElement[] = [];
  const left: HTMLDivElement[] = [];
  const right: HTMLDivElement[] = [];
  const glints: HTMLDivElement[] = [];
  const ew = IMG_EYE_W * imgW;
  const eh = IMG_EYE_H * imgH;
  const d = eh * 1.1;
  const irisBg =
    'radial-gradient(circle at 50% 50%, #000 0%, #000 22%, #141C33 30%, #34497A 48%, #6A86BE 57%, rgba(20,30,60,0) 64%)';
  for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
    const c = toWindow(ix, iy);
    const box = el(
      'div',
      {
        position: 'absolute',
        left: `${c.x - ew / 2}px`,
        top: `${c.y - eh / 2}px`,
        width: `${ew}px`,
        height: `${eh}px`,
        clipPath: 'ellipse(50% 50% at 50% 50%)',
        opacity: '0',
      },
      art,
    );
    irises.push(box);
    for (const side of [-1, 1]) {
      const iris = el(
        'div',
        {
          position: 'absolute',
          left: `${ew / 2 - d / 2}px`,
          top: `${eh / 2 - d / 2}px`,
          width: `${d}px`,
          height: `${d}px`,
          borderRadius: '50%',
          background: irisBg,
        },
        box,
      );
      (side < 0 ? left : right).push(iris);
    }
    glints.push(
      el(
        'div',
        {
          position: 'absolute',
          left: `${c.x - ew * 0.9}px`,
          top: `${c.y - eh * 0.9}px`,
          width: `${ew * 1.8}px`,
          height: `${eh * 1.8}px`,
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.95) 0%, rgba(191,214,255,0.7) 25%, rgba(80,130,255,0) 70%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        art,
      ),
    );
  }
  return { irises, left, right, glints };
}

const theAlmighty: CinematicDef = {
  id: 'the-almighty',
  title: "L'ONNIPOTENTE",
  subtitle: 'Yhwach — Ho visto ogni futuro. Ne lascio esistere uno.',
  owner: 'yhwach',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, tableSlabs, rest } = ctx;
    const c = cutscene(ctx, tl);
    const sigKey = character.vfx.sfxKey || 'mythic_glass';
    const R = rest.position.clone();
    const pt = pedestalTop.clone();
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();

    /* ── build ──────────────────────────────────────────────────────────────────────── */
    const eyes = makeEyes(fx, placeEyes(R), R);
    const sand = makeSand(fx, new THREE.Vector3(pt.x, 0, pt.z), R);

    // the futures: ghost slabs created at the rest pose, flown out to their positions
    const centers = FUTURES.map((f) => new THREE.Vector3(R.x + f.off[0], R.y + f.off[1], R.z + f.off[2]));
    const ghosts: Ghost[] = FUTURES.map((_, i) =>
      fx.ghost(slab, { color: i === CHOSEN ? mixHex(REISHI, PALE_GOLD, 0.35) : REISHI, opacity: 0, intensity: 1.5, portrait: 0.6 }),
    );
    const ghostAt = (i: number): Ghost => ghosts[i]!;
    const centerAt = (i: number): THREE.Vector3 => centers[i]!;

    const threadKit = makeThreadMaterial(fx);
    const threadFrom = new THREE.Vector3(pt.x, pt.y + 0.02, pt.z);
    const threads = centers.map((cc) => makeThread(fx, threadKit.material, threadFrom, tmp.set(cc.x, cc.y - 0.78, cc.z)));

    // Auswählen targets: every slab on the table (or a handful of empty slots on a bare table)
    const targets: { base: THREE.Vector3; slab: Slab | null; delay: number }[] = [];
    for (const s of tableSlabs.slice(0, 14)) targets.push({ base: s.group.getWorldPosition(new THREE.Vector3()), slab: s, delay: 0 });
    if (!targets.length) for (const [pl, idx] of EMPTY_SLOTS) targets.push({ base: slotCenter(pl, idx), slab: null, delay: 0 });
    for (const t of targets) {
      t.base.y += SLAB.D / 2 + 0.006;
      const dist = Math.hypot(t.base.x - pt.x, t.base.z - pt.z);
      t.delay = 0.04 + (dist / 8) * 0.16 + Math.random() * 0.03;
    }
    const shaftSpecs: ShaftSpec[] = targets.map((t) => ({
      base: t.base,
      delay: t.delay,
      end: T_S7 - T_AUS - 0.08 + t.delay * 0.3,
      radius: 0.085,
      ring: 2.0,
      tint: 0,
    }));
    // the last one: a broad pale-gold column on the pedestal itself
    shaftSpecs.push({ base: new THREE.Vector3(pt.x, pt.y + 0.01, pt.z), delay: T_COLUMN - T_AUS, end: T_MAT + 0.02 - T_AUS, radius: 0.46, ring: 3.0, tint: 1 });
    const shafts = makeShafts(fx, shaftSpecs);

    const glyph = makeQuincyCross(fx);
    const normal = new THREE.Vector3(0, 0, 1).applyEuler(rest.rotation);
    glyph.back.position.copy(R).addScaledVector(normal, -0.5);
    glyph.back.position.y += 0.05;
    glyph.back.rotation.copy(rest.rotation);
    glyph.back.scale.setScalar(0.001);
    glyph.floor.position.set(pt.x, pt.y + 0.012, pt.z);
    glyph.floor.rotation.set(-Math.PI / 2, 0, 0);
    glyph.floor.scale.setScalar(0.001);

    /** A stream of stolen light: ballistic sparks that arrive exactly on `to` at the end of their life. */
    const emitStream = (from: THREE.Vector3, to: THREE.Vector3, n: number, window: number): void => {
      for (let k = 0; k < n; k++) {
        const T = 0.32 + Math.random() * 0.1;
        const g = 4 + Math.random() * 3;
        tmp.set(from.x + (Math.random() - 0.5) * 0.5, from.y + Math.random() * 0.12, from.z + (Math.random() - 0.5) * 0.7);
        tmp2.set(to.x + (Math.random() - 0.5) * 0.25, to.y + (Math.random() - 0.5) * 0.5, to.z).sub(tmp).divideScalar(T);
        tmp2.y += 0.5 * g * T;
        fx.burst({
          count: 1,
          at: tmp,
          velocity: { dir: tmp2, speed: tmp2.length(), cone: 0 },
          life: T,
          gravity: g,
          drag: 0,
          size: [0.03, 0.055],
          endScale: 0.6,
          color: k % 3 === 0 ? PALE_GOLD : [REISHI, REISHI_WHITE],
          shape: 'spark',
          stretch: 0.04,
          hot: 0.5,
          intensity: [2.4, 3.6],
          delay: (k / n) * window,
        });
      }
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.62, key: 0.12, duration: 0.35 });
    c.lightsUp(T_S2, { ambience: 0.1, exposure: 0.72, key: 0.3, duration: 0.05 });
    tl.call(() => {
      fx.pedestalGlow(SHADOW_BLUE, 1.0, 0.4);
      fx.post('saturation', 0.55, 0.5);
      fx.edgeGlow(EDGE_BLUE, 0.3, 0.6);
      fx.haze(mixHex(SHADOW_BLUE, REISHI, 0.3), 0.7, 1.6);
      fx.sfx('vfx_shadow', { volume: 0.7, rate: 0.72 });
      fx.sfx('mythic_rumble', { volume: 0.32, rate: 0.66 });
      // the great lid parting: two slow wet clicks
      fx.sfx('ui_hover', { volume: 0.32, rate: 0.36, delay: 0.1 });
      fx.sfx('ui_hover', { volume: 0.22, rate: 0.42, delay: 0.3 });
    }, [], 0);
    c.caption(0.14, {
      speaker: 'Yhwach',
      line: "L'Onnipotente non è il potere di vedere il futuro.",
      original: 'The Almighty is not the power to "see the future".',
      cps: 38,
      hold: 0.55,
    });

    // S1 — the eye: extreme close-up on the one above them all, opening alone in the dark
    c.shot(0, S1_A, { to: S1_B, hold: T_S2, ease: 'sine.out', roll: 0.04, rollTo: 0 });
    tl.fromTo(eyes.open, { value: -0.06 }, { value: 0.3, duration: 0.56, ease: 'sine.out', immediateRender: false }, 0);
    tl.fromTo(eyes.inten, { value: 1.1 }, { value: 0.8, duration: 0.5, ease: 'power1.out', immediateRender: false }, 0);
    tl.to(eyes.inten, { value: 1, duration: 0.2, ease: 'power1.out' }, T_S2);
    tl.call(() => {
      fx.light(GREAT_EYE.clone().setZ(GREAT_EYE.z + 0.8), { color: REISHI, intensity: 7, distance: 4, duration: 0.6, attack: 0.3 });
      // reishi dust drifting across the lens in the dark
      fx.burst({
        count: 30,
        at: [GREAT_EYE.x, GREAT_EYE.y, GREAT_EYE.z + 1.2],
        spread: [2.2, 1.0, 0.8],
        velocity: { dir: [1, 0.2, 0], cone: 0.6, speed: [0.05, 0.2] },
        life: [0.8, 1.2],
        size: [0.008, 0.018],
        color: [REISHI, REISHI_WHITE],
        shape: 'dot',
        intensity: [1.4, 2.4],
        drag: 0.3,
      });
    }, [], 0.05);

    // S2 — the room sees: over P1's row, eyes open everywhere, soot drawn in
    c.shot(T_S2, S2_A, { to: S2_B, hold: T_S3 - T_S2, ease: 'sine.inOut', roll: -0.06, rollTo: -0.025 });
    tl.to(eyes.open, { value: 1.25, duration: T_LOCK - T_S2 - 0.04, ease: 'power1.in' }, T_S2);
    tl.call(() => {
      fx.key({ color: REISHI, intensity: 0.3, angle: 0.14, duration: 0.3 });
      // wet little clicks of lids coming apart all over the vault
      for (let i = 0; i < 6; i++) fx.sfx('ui_hover', { volume: 0.18, rate: 0.4 + Math.random() * 0.25, delay: 0.04 + i * 0.075 + Math.random() * 0.03 });
      fx.burst({
        count: 26,
        at: [pt.x, 0.35, pt.z],
        ring: { radius: [0.4, 2.6] },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.1, 0.35], swirl: [0.2, 0.6] },
        life: [1.2, 1.9],
        size: [0.6, 1.2],
        endScale: 1.9,
        color: [INK, SHADOW_BLUE, SOOT],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.6,
        drag: 0.6,
      });
      fx.stream({
        count: 0,
        rate: 60,
        duration: 1.5,
        at: [pt.x, 0.15, pt.z],
        ring: { radius: [1.8, 6.5] },
        velocity: { radial: [-1.4, -0.6], dir: [0, 1, 0], cone: 0.3, speed: [0.25, 0.7], swirl: [0.5, 1.2] },
        life: [1.0, 1.6],
        size: [0.014, 0.032],
        color: [REISHI, REISHI_WHITE, REISHI],
        shape: 'dot',
        intensity: [1.6, 2.8],
        drag: 0.4,
      });
      fx.stream({
        count: 0,
        rate: 22,
        duration: 1.4,
        at: [pt.x, 0.2, pt.z],
        ring: { radius: [1.2, 4.5] },
        velocity: { radial: [-0.8, -0.3], dir: [0, 1, 0], cone: 0.4, speed: [0.2, 0.5], swirl: [0.4, 0.9] },
        life: [1.2, 2.0],
        size: [0.05, 0.11],
        endScale: 1.8,
        color: [INK, SHADOW_BLUE],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.55,
        drag: 0.5,
      });
    }, [], T_S2);
    // every eye in the room snaps onto the pedestal
    tl.to(eyes.lock, { value: 1, duration: 0.08, ease: 'power3.out' }, T_LOCK);
    tl.to(eyes.pupil, { value: 0.11, duration: 0.08, ease: 'power3.out' }, T_LOCK);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.55, rate: 0.6 });
      fx.sfx('stat_tick', { volume: 0.25, rate: 0.5, delay: 0.02 });
      fx.shake(0.08);
    }, [], T_LOCK);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — the sand of futures: a vortex of grains, seven futures branch out of it
    c.shot(T_S3, S3_A, { to: S3_B, hold: T_S4 - T_S3, ease: 'sine.inOut', roll: 0.03, rollTo: 0.01 });
    tl.set(sand.mesh, { visible: true }, T_S3 - 0.12);
    tl.fromTo(sand.intro, { value: 0 }, { value: 1, duration: 0.55, ease: 'power2.out', immediateRender: false }, T_S3 - 0.12);
    tl.call(() => {
      fx.sfx('vfx_cosmic', { volume: 0.5, rate: 1.05 });
      fx.sfx('card_whoosh', { volume: 0.3, rate: 0.8 });
      fx.key({ color: mixHex(REISHI, REISHI_WHITE, 0.5), intensity: 0.5, angle: 0.3, duration: 0.3 });
      fx.pedestalGlow(REISHI, 1.6, 0.3);
      fx.light([pt.x, 1.2, pt.z + 0.6], { color: REISHI, intensity: 9, distance: 7, duration: 0.8, attack: 0.3 });
    }, [], T_S3);
    BRANCH_ORDER.forEach((idx, j) => {
      const g = ghostAt(idx);
      const cc = centerAt(idx);
      const f = FUTURES[idx]!;
      const t = T_FUT + j * 0.035;
      const base = idx === CHOSEN ? 0.4 : 0.55;
      if (idx !== CHOSEN) {
        tl.fromTo(g.object.position, { x: R.x, y: R.y, z: R.z + 0.07 }, { x: cc.x, y: cc.y, z: cc.z, duration: 0.3, ease: 'expo.out', immediateRender: false }, t);
        tl.fromTo(
          g.object.rotation,
          { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z },
          { x: rest.rotation.x, y: rest.rotation.y + f.yaw, z: rest.rotation.z + f.roll, duration: 0.3, ease: 'power3.out', immediateRender: false },
          t,
        );
      }
      tl.fromTo(g.object.scale, { x: 0.35, y: 0.35, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'expo.out', immediateRender: false }, t);
      // a projection flickering into being
      tl.set(g.opacity, { value: 0.75 }, t);
      tl.set(g.opacity, { value: 0.15 }, t + 0.03);
      tl.set(g.opacity, { value: 0.6 }, t + 0.06);
      tl.to(g.opacity, { value: base, duration: 0.12, ease: 'power1.out' }, t + 0.08);
      tl.call(() => fx.burst({ count: 8, at: cc, spread: [0.4, 0.7, 0.04], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.7] }, life: [0.3, 0.6], size: [0.02, 0.04], color: [REISHI, REISHI_WHITE], shape: 'dot', intensity: 2.2 }), [], t + 0.06);
    });
    tl.fromTo(threadKit.draw, { value: 0 }, { value: 1.08, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_THREAD);
    // the futures are weighed, one at a time
    SCAN_ORDER.forEach((idx, j) => {
      const g = ghostAt(idx);
      const t = T_SCAN + j * SCAN_HOP;
      tl.to(g.opacity, { value: 1, duration: 0.02, ease: 'none' }, t);
      tl.to(g.opacity, { value: idx === CHOSEN ? 0.7 : 0.5, duration: 0.08, ease: 'power1.out' }, t + 0.025);
      tl.call(() => {
        fx.burst({ count: 1, at: centerAt(idx), life: 0.2, size: 1.5, endScale: 0.55, color: PALE_GOLD, shape: 'ring', intensity: 2.4 });
        fx.sfx('ui_hover', { volume: 0.3, rate: 0.7 + j * 0.05 });
      }, [], t);
    });

    // S4 — 全知全能: wide and low, Yhwach towers in the haze, covered in the room's eyes
    c.shot(T_S4, S4_A, { to: S4_B, hold: T_S5 - T_S4, ease: 'sine.inOut', roll: -0.035, rollTo: 0 });
    const giant = c.apparition(T_S4, {
      look: 'duotone',
      colorA: SHADOW_BLUE,
      colorB: BONE,
      at: [0, 4.5, -3.85],
      height: 6.4,
      from: 'down',
      in: 0.5,
      hold: 1.05,
      out: 0.45,
      rise: 0.3,
      scaleFrom: 0.94,
      intensity: 1.2,
      feather: 0.9,
    });
    const gEyes = makeGiantEyes(fx, giant.mesh, giant.width, giant.height);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.4, rate: 0.7 });
      fx.sfx('vfx_shadow', { volume: 0.45, rate: 0.6 });
      fx.haze(mixHex(SHADOW_BLUE, BONE, 0.2), 1.0, 0.9);
      fx.edgeGlow(BONE, 0.22, 0.3);
      fx.light([0, 3.4, -3.2], { color: BONE, intensity: 8, distance: 9, duration: 0.9, attack: 0.35 });
      fx.burst({
        count: 40,
        at: [0, 0.6, -3.6],
        spread: [3.2, 0.3, 0.6],
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.4, 1.2] },
        life: [0.8, 1.3],
        size: [0.5, 1.0],
        endScale: 2,
        color: [INK, SHADOW_BLUE],
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.6,
        drag: 0.8,
      });
    }, [], T_S4);
    // the fighting-game cut-in on his own eyes: the irises split in two
    const band = c.cutIn(T_CUTIN, {
      focus: EYES_FOCUS,
      zoom: 0.13,
      from: 'left',
      y: 0.71,
      height: 0.24,
      slant: 4,
      window: 0.5,
      windowX: 0.37,
      look: 'mono',
      label: '全知全能',
      labelFont: 'cjk',
      sublabel: "ji ōrumaiti · l'onnipotente",
      colorA: '#070B18',
      colorB: REISHI,
      // out of frame exactly on the S5 cut: the band must not slide across the erasure in slow motion
      in: 0.1,
      hold: 0.42,
      out: 0.1,
      seed: 7,
    });
    {
      const iris = splitIrises(band.art, band.toWindow, band.geom.imgW, band.geom.imgH);
      const ew = IMG_EYE_W * band.geom.imgW;
      tl.fromTo(iris.irises, { opacity: 0 }, { opacity: 0.85, duration: 0.08, ease: 'power1.out', immediateRender: false }, T_CUTIN + 0.14);
      tl.fromTo(iris.left, { x: 0 }, { x: -ew * 0.11, duration: 0.07, ease: 'expo.out', immediateRender: false }, T_SPLIT);
      tl.fromTo(iris.right, { x: 0 }, { x: ew * 0.11, duration: 0.07, ease: 'expo.out', immediateRender: false }, T_SPLIT);
      tl.fromTo(iris.glints, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1.1, duration: 0.05, ease: 'power3.out', immediateRender: false }, T_SPLIT);
      tl.to(iris.glints, { opacity: 0, duration: 0.22, ease: 'power1.in' }, T_SPLIT + 0.06);
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 1.2 }), [], T_CUTIN);
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 0.55, rate: 0.7 });
      fx.sfx('rarity_rare', { volume: 0.4, rate: 0.8 });
      fx.shock([0, 3.2, -4.2], { strength: 0.018, radius: 0.6, duration: 0.4 });
    }, [], T_SPLIT);
    // the giant's own eyes ignite with the split
    tl.fromTo(gEyes.inten, { value: 0 }, { value: 2.4, duration: 0.06, ease: 'power2.out', immediateRender: false }, T_SPLIT);
    tl.fromTo(gEyes.split, { value: 0 }, { value: 1, duration: 0.08, ease: 'expo.out', immediateRender: false }, T_SPLIT);
    tl.to(gEyes.inten, { value: 1.4, duration: 0.3, ease: 'power1.out' }, T_SPLIT + 0.08);
    tl.to(gEyes.inten, { value: 0, duration: 0.3, ease: 'power1.in' }, T_S4 + 0.5 + 1.05);

    // S5 — ERASED: frontal, low, dutch; the future is changed (signature)
    c.shot(T_S5, S5_A, { to: S5_B, hold: T_S6 - T_S5, ease: 'power1.out', roll: 0.08, rollTo: 0.02 });
    c.ramp(T_ERASE + 0.02, 0.25, { in: 0.04, hold: 0.24, out: 0.2 });
    // typed across the cut so that «…di cambiarlo.» lands on the erasure (the ramp slows the typing too)
    c.caption(T_S5 - 0.08, { speaker: 'Yhwach', line: 'È il potere di cambiarlo.', original: '未来を改変する力', cps: 70, hold: 0.75 });
    tl.call(() => {
      fx.sfx(sigKey, { volume: 1 });
      fx.hitStop(0.06, 0.05);
      fx.flash(REISHI_WHITE, 0.12, 0.2);
      fx.shake(0.35);
      fx.fov(-2.5);
      fx.shock(R, { strength: 0.024, radius: 0.9, duration: 0.5 });
      fx.post('chroma', 0.01, 0.03);
      fx.haze(REISHI, 0.6, 0.8);
      fx.sfx('clash_crack', { volume: 0.45, rate: 0.85, delay: 0.05 });
      fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.8, delay: 0.09 });
    }, [], T_ERASE);
    tl.call(() => fx.post('chroma', 0, 0.3), [], T_ERASE + 0.1);
    tl.to(eyes.pupil, { value: 0.085, duration: 0.06, ease: 'power3.out' }, T_ERASE);
    tl.fromTo(eyes.inten, { value: 1.7 }, { value: 1, duration: 0.35, ease: 'power2.out', immediateRender: false }, T_ERASE);
    tl.to(giant.glitch, { value: 0.55, duration: 0.04 }, T_ERASE);
    tl.to(giant.glitch, { value: 0, duration: 0.3 }, T_ERASE + 0.1);
    tl.fromTo(sand.blow, { value: 0 }, { value: 1, duration: 0.55, ease: 'power2.out', immediateRender: false }, T_ERASE + 0.02);
    tl.set(sand.mesh, { visible: false }, T_ERASE + 0.62);
    ERASE_ORDER.forEach((pair, k) => {
      const t = T_ERASE + k * ERASE_STEP;
      for (const idx of pair) {
        const g = ghostAt(idx);
        const cc = centerAt(idx);
        // the future collapses into a line… and is gone
        tl.to(g.opacity, { value: 1, duration: 0.02, ease: 'none' }, t);
        tl.to(g.object.scale, { x: 1.35, y: 0.02, duration: 0.07, ease: 'power3.in' }, t);
        tl.to(g.opacity, { value: 0, duration: 0.05, ease: 'power1.in' }, t + 0.06);
        tl.set(threads[idx]!, { visible: false }, t + 0.02);
        tl.call(() => {
          const out = tmp.subVectors(cc, R).normalize();
          fx.burst({
            count: 18,
            at: cc,
            spread: [0.45, 0.1, 0.05],
            velocity: { dir: out, cone: 0.9, speed: [1.5, 4] },
            life: [0.35, 0.7],
            size: [0.06, 0.14],
            color: [INK, SHADOW_BLUE],
            shape: 'shard',
            blend: 'alpha',
            intensity: 0.95,
            spin: [-8, 8],
            gravity: 3,
            drag: 1.5,
          });
          fx.burst({
            count: 16,
            at: cc,
            spread: [0.5, 0.06, 0.05],
            velocity: { dir: out, cone: 1.2, speed: [2, 6] },
            life: [0.2, 0.45],
            size: [0.02, 0.045],
            color: [REISHI, REISHI_WHITE],
            shape: 'spark',
            stretch: 0.05,
            hot: 0.7,
            intensity: 3,
            drag: 2,
          });
          fx.burst({
            count: 5,
            at: cc,
            spread: 0.3,
            velocity: { dir: out, cone: 1, speed: [0.2, 0.6] },
            life: [0.5, 0.8],
            size: [0.3, 0.6],
            endScale: 1.6,
            color: [INK, SHADOW_BLUE],
            shape: 'smoke',
            blend: 'alpha',
            intensity: 0.7,
            drag: 1,
          });
        }, [], t + 0.07);
        tl.call(() => g.dispose(), [], t + 0.14);
      }
      tl.call(() => fx.light(centerAt(pair[0]).clone().lerp(centerAt(pair[1]), 0.5), { color: REISHI, intensity: 14, duration: 0.3, distance: 7 }), [], t + 0.07);
    });
    // one future is left
    const chosen = ghostAt(CHOSEN);
    tl.to(chosen.opacity, { value: 0.85, duration: 0.15, ease: 'power2.out' }, T_ERASE + 0.14);

    // S6 — AUSWÄHLEN: high over the whole table, pillars of light strip every slab of its light
    c.shot(T_S6, S6_A, { to: S6_B, hold: T_S7 - T_S6, ease: 'sine.inOut', roll: 0.03, rollTo: -0.01 });
    c.stamp(T_AUS + 0.06, { text: 'AUSWÄHLEN', font: 'serif', x: 0.5, y: 0.24, size: 0.1, color: BONE, enter: 'wipe', hold: 0.22, out: 0.1 });
    c.stamp(T_AUS + 0.12, { text: '聖別', font: 'cjk', x: 0.5, y: 0.36, size: 0.065, color: REISHI, enter: 'fade', hold: 0.18, out: 0.1 });
    tl.fromTo(shafts.clock, { value: 0 }, { value: 2.6, duration: 2.6, ease: 'none', immediateRender: false }, T_AUS);
    tl.to(threadKit.op, { value: 0, duration: 0.25, ease: 'power1.in' }, T_AUS);
    tl.to(eyes.inten, { value: 0.7, duration: 0.3, ease: 'power1.out' }, T_AUS);
    tl.call(() => {
      fx.sfx('vfx_lightning', { volume: 0.45, rate: 1.25 });
      fx.sfx('vfx_aura', { volume: 0.55, rate: 0.75 });
      fx.sfx('mythic_charge', { volume: 0.5, rate: 0.95, delay: 0.16 });
      fx.key({ color: mixHex(REISHI_WHITE, PALE_GOLD, 0.4), intensity: 0.55, angle: 0.22, duration: 0.3 });
      fx.haze(REISHI_WHITE, 0.7, 1.0);
      fx.ambience(0.1, 0.3);
      fx.light(R, { color: REISHI, intensity: 16, attack: 0.4, duration: 0.25, distance: 6, delay: 0.2 });
      for (const t of targets) if (t.slab) fx.jolt(t.slab.group, { height: 0.18, tilt: 0.12, duration: 0.5, delay: t.delay + FALL });
    }, [], T_AUS);
    for (const t of targets) {
      tl.call(() => {
        // the pillar lands: a spit of light off the slab, then its power is ripped out towards the last future
        fx.burst({
          count: 8,
          at: t.base,
          spread: [0.3, 0.02, 0.5],
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.5, 3.5] },
          life: [0.2, 0.4],
          size: [0.02, 0.04],
          color: [REISHI_WHITE, PALE_GOLD],
          shape: 'spark',
          stretch: 0.04,
          hot: 0.8,
          intensity: 3,
          drag: 2,
        });
        emitStream(t.base, R, 12, 0.18);
      }, [], T_AUS + t.delay + FALL);
    }
    tl.to(chosen.opacity, { value: 1, duration: 0.5, ease: 'power1.in' }, T_AUS + 0.2);
    tl.to(chosen.object.scale, { x: 1.06, y: 1.06, duration: 0.5, ease: 'power1.in' }, T_AUS + 0.2);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S7 — the only future: low hero angle, the column, the cross, the slab out of a line
    c.shot(T_S7, S7_A, { to: S7_B, hold: T_HERO + 0.18 - T_S7, ease: 'power2.out', roll: -0.05, rollTo: 0 });
    c.move(T_HERO + 0.2, SHOT.mythic(), T_SETTLE - T_HERO - 0.18, 'power2.inOut');
    tl.call(() => {
      fx.sfx('vfx_lightning', { volume: 0.4, rate: 0.8 });
      fx.pedestalGlow(PALE_GOLD, 2.6, 0.12);
    }, [], T_COLUMN);
    tl.fromTo(glyph.draw, { value: 0 }, { value: 1, duration: 0.26, ease: 'power2.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.inten, { value: 0 }, { value: 2.2, duration: 0.1, ease: 'power1.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.back.scale, { x: 2.6, y: 2.6, z: 1 }, { x: 3.4, y: 3.4, z: 1, duration: 0.4, ease: 'expo.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.back.rotation, { z: rest.rotation.z - 0.35 }, { z: rest.rotation.z, duration: 0.32, ease: 'back.out(1.6)', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.floor.scale, { x: 2.2, y: 2.2, z: 1 }, { x: 2.8, y: 2.8, z: 1, duration: 0.4, ease: 'expo.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.floor.rotation, { z: 0 }, { z: 0.6, duration: 0.6, ease: 'power2.out', immediateRender: false }, T_GLYPH);

    // the chosen future becomes real
    reveal(ctx, tl, T_MAT);
    tl.fromTo(slab.body.scale, { x: 1.2, y: 0.025, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'expo.out', immediateRender: false }, T_MAT);
    tl.fromTo(slab.body.rotation, { y: 0.3 }, { y: 0, duration: 0.4, ease: 'power3.out', immediateRender: false }, T_MAT);
    tl.to(chosen.opacity, { value: 0, duration: 0.12, ease: 'power1.out' }, T_MAT);
    tl.to(chosen.object.scale, { x: 1.14, y: 1.14, duration: 0.14, ease: 'power2.out' }, T_MAT);
    tl.call(() => chosen.dispose(), [], T_MAT + 0.16);
    tl.fromTo(glyph.inten, { value: 3.2 }, { value: 1.8, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_MAT);
    tl.call(() => {
      fx.sfx(sigKey, { volume: 0.42, rate: 0.72 });
      fx.sfx('card_place', { volume: 0.55 });
      fx.sfx('rarity_epic', { volume: 0.45, rate: 0.85 });
      fx.light(R, { color: PALE_GOLD, intensity: 10, duration: 0.5, distance: 8 }); // heroFrame's flash lands 0.04 s later: keep the slab readable
      fx.shock(R, { strength: 0.018, radius: 0.7, duration: 0.45 });
      fx.shake(0.18);
      fx.pedestalGlow(PALE_GOLD, 3.5, 0.1);
      fx.pedestalKick(18, 1.4);
      fx.burst({
        count: 34,
        at: R,
        spread: [0.55, 0.85, 0.06],
        velocity: { dir: [0, 1, 0.3], cone: 1.1, speed: [0.8, 2.6] },
        life: [0.35, 0.8],
        size: [0.02, 0.045],
        color: [PALE_GOLD, REISHI_WHITE, GOLD_HOT],
        shape: 'spark',
        stretch: 0.03,
        hot: 0.6,
        intensity: [2.4, 3.4],
        gravity: -0.5,
        drag: 1.6,
      });
      slab.pulse(3.2, 0.7);
      fx.ambience(0.3, 0.4);
      fx.key({ color: KEY_WARM, intensity: 1.05, angle: 0.24, duration: 0.3 });
      fx.post('saturation', 0.92, 0.4);
      fx.post('vignette', 1.0, 0.4);
      fx.post('exposure', 0.95, 0.4);
    }, [], T_MAT);
    c.heroFrame(T_HERO, { color: PALE_GOLD });
    tl.call(() => fx.post('edgeGlow', 0, 0.6, 'power1.out'), [], T_HERO + 0.3);

    // every eye in the room turns to stare into the lens… and they close
    tl.to(eyes.stare, { value: 1, duration: 0.07, ease: 'power3.out' }, T_STARE);
    tl.to(eyes.pupil, { value: 0.16, duration: 0.1, ease: 'power2.out' }, T_STARE);
    tl.to(eyes.inten, { value: 1.25, duration: 0.08, ease: 'power2.out' }, T_STARE);
    tl.call(() => fx.sfx('ui_click', { volume: 0.4, rate: 0.5 }), [], T_STARE);
    tl.to(eyes.open, { value: 0, duration: 0.22, ease: 'power2.in' }, T_CLOSE);
    tl.call(() => fx.sfx('vfx_shadow', { volume: 0.3, rate: 1.35 }), [], T_CLOSE);
    tl.to(eyes.op, { value: 0, duration: 0.08, ease: 'power1.in' }, T_CLOSE + 0.2);
    tl.set(eyes.mesh, { visible: false }, T_CLOSE + 0.3);
    tl.to(glyph.op, { value: 0, duration: 0.3, ease: 'power1.in' }, T_CLOSE);
    tl.call(() => {
      fx.edgeGlow(EDGE_BLUE, 0, 0.4);
      fx.post('saturation', 1.0, 0.5);
    }, [], T_CLOSE + 0.2);

    settle(ctx, tl, T_SETTLE, 0.18);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default theAlmighty;
