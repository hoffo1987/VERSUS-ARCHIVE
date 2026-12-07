import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  uv,
  uniform,
  abs,
  dot,
  max,
  length,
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
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { Slab } from '../../engine/SlabFactory';
import { SLAB, slotCenter, type PlayerId } from '../../engine/layout';
import { reveal, settle, mixHex } from '../choreo';

/**
 * L'ONNIPOTENTE — Yhwach (Bleach), The Almighty. ~2.64 s (+0.45 s director prelude).
 *
 * 0.00  The vault goes blue-black. Eyes open EVERYWHERE in the dark: on the far wall, on the flanks,
 *       on the table among the slabs, high above — each one first a glowing reishi slit, then a pale
 *       sclera with a gold iris holding three to five black pupils, darting in saccades. Blue-white
 *       reishi motes and black reishi soot are drawn in towards the pedestal. The giant eye above
 *       everything opens last.
 * 0.34  He sees the future: seven translucent ghost-slabs branch out of the pedestal into seven
 *       possible positions, each tied back to it by a thin fate thread.
 * 0.60  Every eye in the room snaps onto the pedestal at once.
 * 0.72  The futures are weighed: a gold focus ring hops across the arc, one future at a time,
 *       ending on the one in the centre.
 * 1.04  ERASED. (signature: mythic_glass) Hit-stop; the six other futures collapse into a line and
 *       shatter into black glass and reishi sparks, outside-in, their threads snapping; the pupils
 *       contract. One future is left.
 * 1.24  AUSWÄHLEN. The camera rises over the table: thin pillars of pale light rain down on every slab
 *       already placed (wave outwards from the pedestal), the slabs jolt, and streams of light are
 *       ripped out of them and arc back into the last future, which grows brighter.
 * 1.84  A broad pale-gold pillar falls on the pedestal itself; the Quincy cross (five thin rays,
 *       pentagram, drawn ring) inks itself behind the slab and on the pedestal disc.
 * 1.96  The slab materialises where the chosen future was — expanding out of a line (the erasure in
 *       reverse) inside the column of light; flash, gold ring, crystalline chime.
 * 2.08  Every eye turns to stare straight into the lens… 2.20 …and they all close.
 * 2.44  Settle; the portrait reads clean under a warm key from ~2.28.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type Ghost = ReturnType<FxScope['ghost']>;

const TAU = Math.PI * 2;

/* palette: black, reishi blue-white, pale gold */
const INK = '#04060B';
const SHADOW_BLUE = '#0B1430';
const SOOT = '#101A38';
const REISHI = '#9FC4FF';
const REISHI_WHITE = '#E6F0FF';
const PALE_GOLD = '#E9D49A';
const GOLD_HOT = '#FFF1CC';
const EDGE_BLUE = '#22407F';
const KEY_WARM = mixHex(PALE_GOLD, '#FFF4E6', 0.55);

/* beats (timeline seconds; the director's prelude comes before 0) */
const T_FUT = 0.34;
const T_THREAD = 0.6;
const T_LOCK = 0.6;
const T_SCAN = 0.72;
const SCAN_HOP = 0.042;
const T_ERASE = 1.04;
const ERASE_STEP = 0.045;
const T_RISE = 1.18;
const T_AUS = 1.24;
/** Seconds an Auswählen pillar takes to fall from the dark to its target. */
const FALL = 0.1;
const T_PUSH = 1.66;
const T_COLUMN = 1.84;
const T_GLYPH = 1.86;
const T_MAT = 1.96;
const T_STARE = 2.08;
const T_CLOSE = 2.2;
const T_SETTLE = 2.44;

/* camera — the closing pose looks down on the slab by ~16°, so the tilted-back glass mirrors the dark table */
const WIDE: CameraPose = { position: [0, 2.9, 7.6], target: [0, 1.35, -0.9], fov: 50 };
const HIGH: CameraPose = { position: [0, 5.8, 7.6], target: [0, 0.4, -0.45], fov: 50 };
const FINAL: CameraPose = { position: [0, 2.75, 4.1], target: [0, 1.38, -0.55], fov: 36 };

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
/** Futures branch out of the pedestal in this order (the chosen one first, dim, in the centre). */
const BRANCH_ORDER = [3, 2, 4, 0, 6, 1, 5] as const;
/** The focus ring weighs them left to right along the arc, ending on the chosen one. */
const SCAN_ORDER = [0, 1, 2, 6, 5, 4, 3] as const;
/** Erased outside-in, in mirrored pairs. */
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
   opens, its gaze on the pedestal (in its own plane, as seen from the wide shot) and a seed for its
   pupils (3-5, orbiting slowly), saccades and blinks. `open` sweeps 0 → 1.12 to open them in turn
   and back to 0 to close them (latest first).                                                     */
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
  const push = (x: number, y: number, z: number, s: number, delay: number): void => {
    const rollAngle = r(-0.28, 0.28);
    out.push({ p: new THREE.Vector3(x, y, z), s, delay, rollAngle, roll: new THREE.Quaternion().setFromAxisAngle(Z, rollAngle), phase: r(0, TAU) });
  };
  // the far wall of the vault
  for (let i = 0; i < 14; i++) {
    let x = center.x - 5.8 + (11.6 * i) / 13 + r(-0.35, 0.35);
    if (Math.abs(x - center.x) < 1.1) x = center.x + (x < center.x ? -1 : 1) * r(1.1, 1.6);
    push(x, r(0.9, 4.1), r(-3.7, -2.5), r(0.12, 0.24), r(0.02, 0.62));
  }
  // the flanks
  for (let i = 0; i < 10; i++) push((i % 2 ? 1 : -1) * r(3.1, 6.2), r(0.6, 3.1), r(-1.8, 1.3), r(0.1, 0.19), r(0.05, 0.68));
  // the table itself, among the slabs
  for (let i = 0; i < 6; i++) push((i % 2 ? 1 : -1) * r(1.9, 6.6), r(0.24, 0.42), r(-2.6, 1.9), r(0.055, 0.09), r(0.1, 0.7));
  // high in the dark — and the one above them all, which opens last
  push(-3.3, 4.6, -3.5, 0.3, 0.72);
  push(3.4, 4.45, -3.4, 0.28, 0.76);
  push(center.x, 4.75, -3.75, 0.52, 0.84);
  return out;
}

function makeEyes(fx: FxScope, specs: readonly EyeSpec[], focus: THREE.Vector3, view: CameraPose): EyeField {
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

  // per eye: opening moment, gaze on the focus (rotated into the eye's rolled plane), seed
  const arr = new Float32Array(n * 4);
  const camPos = new THREE.Vector3(...view.position);
  const fwd = new THREE.Vector3(...view.target).sub(camPos).normalize();
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, fwd);
  const dir = new THREE.Vector3();
  specs.forEach((e, i) => {
    dir.subVectors(focus, e.p).normalize();
    const gx = THREE.MathUtils.clamp(dir.dot(right) * 0.95, -0.8, 0.8);
    const gy = THREE.MathUtils.clamp(dir.dot(up) * 0.4, -0.3, 0.3);
    const c = Math.cos(e.rollAngle);
    const s = Math.sin(e.rollAngle);
    arr[i * 4] = e.delay;
    arr[i * 4 + 1] = gx * c + gy * s;
    arr[i * 4 + 2] = -gx * s + gy * c;
    arr[i * 4 + 3] = Math.random();
  });
  const attr = new THREE.InstancedBufferAttribute(arr, 4);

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

  // billboard every eye towards the lens each frame (no allocations)
  const m = new THREE.Matrix4();
  const qq = new THREE.Quaternion();
  const pp = new THREE.Vector3();
  const ss = new THREE.Vector3();
  let clock = 0;
  const place = (dt: number): void => {
    clock += dt;
    const cq = fx.camera.quaternion;
    let i = 0;
    for (const e of specs) {
      qq.multiplyQuaternions(cq, e.roll);
      pp.set(e.p.x, e.p.y + Math.sin(clock * 0.9 + e.phase) * 0.025, e.p.z);
      ss.set(e.s, e.s, 1);
      m.compose(pp, qq, ss);
      mesh.setMatrixAt(i++, m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  place(0);
  fx.onUpdate((dt) => place(dt));
  return { mesh, open, lock, stare, pupil, inten, op };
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
    pMat.colorNode = mix(cReishi, cGold, a.z).mul(inten).add(cWhite.mul(head.add(root.mul(0.5))).mul(inten.mul(0.7)));
    pMat.opacityNode = body.mul(shown).mul(0.8).add(head.mul(face)).add(root).mul(started).mul(out).min(1.0);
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

const theAlmighty: CinematicDef = {
  id: 'the-almighty',
  title: "L'ONNIPOTENTE",
  subtitle: 'Yhwach — Ho visto ogni futuro. Ne lascio esistere uno.',
  owner: 'yhwach',
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, tableSlabs, rest } = ctx;
    const rig = ctx.sm.rig;
    const sigKey = character.vfx.sfxKey || 'mythic_glass';
    const R = rest.position.clone();
    const pt = pedestalTop.clone();
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();

    /* ── build ──────────────────────────────────────────────────────────────────────── */
    const eyes = makeEyes(fx, placeEyes(R), R, WIDE);

    // the futures: ghost slabs created at the rest pose, flown out to their positions
    const centers = FUTURES.map((f) => new THREE.Vector3(R.x + f.off[0], R.y + f.off[1], R.z + f.off[2]));
    const ghosts: Ghost[] = FUTURES.map((_, i) =>
      fx.ghost(slab, { color: i === CHOSEN ? mixHex(REISHI, PALE_GOLD, 0.35) : REISHI, opacity: 0, intensity: 1.5, portrait: 0.6 }),
    );
    const ghostAt = (i: number): Ghost => ghosts[i]!;
    const centerAt = (i: number): THREE.Vector3 => centers[i]!;

    const threadKit = makeThreadMaterial(fx);
    const threadFrom = new THREE.Vector3(pt.x, pt.y + 0.02, pt.z);
    const threads = centers.map((c) => makeThread(fx, threadKit.material, threadFrom, tmp.set(c.x, c.y - 0.78, c.z)));

    // Auswählen targets: every slab on the table (or a handful of empty slots on a bare table)
    const targets: { base: THREE.Vector3; slab: Slab | null; delay: number }[] = [];
    for (const s of tableSlabs.slice(0, 14)) targets.push({ base: s.group.getWorldPosition(new THREE.Vector3()), slab: s, delay: 0 });
    if (!targets.length) for (const [pl, idx] of EMPTY_SLOTS) targets.push({ base: slotCenter(pl, idx), slab: null, delay: 0 });
    for (const t of targets) {
      t.base.y += SLAB.D / 2 + 0.006;
      const dist = Math.hypot(t.base.x - pt.x, t.base.z - pt.z);
      t.delay = 0.02 + (dist / 8) * 0.1 + Math.random() * 0.02;
    }
    const shaftSpecs: ShaftSpec[] = targets.map((t) => ({
      base: t.base,
      delay: t.delay,
      end: T_MAT - T_AUS - 0.16 + t.delay * 0.5,
      radius: 0.085,
      ring: 2.0,
      tint: 0,
    }));
    // the last one: a broad pale-gold column on the pedestal itself
    shaftSpecs.push({ base: new THREE.Vector3(pt.x, pt.y + 0.01, pt.z), delay: T_COLUMN - T_AUS, end: T_MAT + 0.04 - T_AUS, radius: 0.62, ring: 3.0, tint: 1 });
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
        const T = 0.28 + Math.random() * 0.08;
        const g = 5 + Math.random() * 4;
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
          size: [0.028, 0.05],
          endScale: 0.6,
          color: k % 3 === 0 ? PALE_GOLD : [REISHI, REISHI_WHITE],
          shape: 'spark',
          stretch: 0.035,
          hot: 0.5,
          intensity: [2.4, 3.6],
          delay: (k / n) * window,
        });
      }
    };

    /* ── 0.00 · the dark opens its eyes ─────────────────────────────────────────────── */
    tl.call(() => {
      rig.dutch(-0.05, 1.0, 'sine.inOut');
      void fx.cameraTo(WIDE, { duration: 1.0, ease: 'power2.inOut' });
      fx.ambience(0.05, 0.5);
      fx.key({ color: REISHI, intensity: 0.32, angle: 0.14, duration: 0.5 });
      fx.pedestalGlow(SHADOW_BLUE, 1.2, 0.5);
      fx.post('saturation', 0.55, 0.5);
      fx.post('vignette', 1.3, 0.5);
      fx.edgeGlow(EDGE_BLUE, 0.32, 0.6);
      fx.haze(mixHex(SHADOW_BLUE, REISHI, 0.35), 0.8, 1.6);
      fx.sfx('vfx_shadow', { volume: 0.75, rate: 0.8 });
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.7 });
      // wet little clicks of lids coming apart in the dark
      for (let i = 0; i < 5; i++) fx.sfx('ui_hover', { volume: 0.2, rate: 0.4 + Math.random() * 0.2, delay: 0.08 + i * 0.09 + Math.random() * 0.04 });
      // blue-black reishi pooling around the pedestal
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
      // reishi being drawn in: blue-white motes and black soot spiralling towards the pedestal
      fx.stream({
        count: 0,
        rate: 60,
        duration: 1.8,
        at: [pt.x, 0.15, pt.z],
        ring: { radius: [1.8, 6.5] },
        velocity: { radial: [-1.4, -0.6], dir: [0, 1, 0], cone: 0.3, speed: [0.25, 0.7], swirl: [0.5, 1.2] },
        life: [1.0, 1.7],
        size: [0.014, 0.032],
        color: [REISHI, REISHI_WHITE, REISHI],
        shape: 'dot',
        intensity: [1.6, 2.8],
        drag: 0.4,
      });
      fx.stream({
        count: 0,
        rate: 22,
        duration: 1.8,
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
    }, [], 0);
    tl.fromTo(eyes.open, { value: -0.1 }, { value: 1.12, duration: 0.62, ease: 'none', immediateRender: false }, 0);

    /* ── 0.34 · he sees the future ──────────────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx('vfx_cosmic', { volume: 0.55, rate: 1.1 });
      fx.sfx('card_whoosh', { volume: 0.3, rate: 1.3 });
      fx.key({ color: mixHex(REISHI, REISHI_WHITE, 0.5), intensity: 0.5, angle: 0.3, duration: 0.3 });
    }, [], T_FUT);
    BRANCH_ORDER.forEach((idx, j) => {
      const g = ghostAt(idx);
      const c = centerAt(idx);
      const f = FUTURES[idx]!;
      const t = T_FUT + j * 0.03;
      const base = idx === CHOSEN ? 0.4 : 0.55;
      if (idx !== CHOSEN) {
        tl.fromTo(g.object.position, { x: R.x, y: R.y, z: R.z + 0.07 }, { x: c.x, y: c.y, z: c.z, duration: 0.26, ease: 'expo.out', immediateRender: false }, t);
        tl.fromTo(
          g.object.rotation,
          { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z },
          { x: rest.rotation.x, y: rest.rotation.y + f.yaw, z: rest.rotation.z + f.roll, duration: 0.26, ease: 'power3.out', immediateRender: false },
          t,
        );
      }
      tl.fromTo(g.object.scale, { x: 0.35, y: 0.35, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.26, ease: 'expo.out', immediateRender: false }, t);
      // a projection flickering into being
      tl.set(g.opacity, { value: 0.75 }, t);
      tl.set(g.opacity, { value: 0.15 }, t + 0.03);
      tl.set(g.opacity, { value: 0.6 }, t + 0.06);
      tl.to(g.opacity, { value: base, duration: 0.12, ease: 'power1.out' }, t + 0.08);
      tl.call(() => fx.burst({ count: 6, at: c, spread: [0.4, 0.7, 0.04], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.7] }, life: [0.3, 0.6], size: [0.02, 0.04], color: [REISHI, REISHI_WHITE], shape: 'dot', intensity: 2.2 }), [], t + 0.06);
    });
    tl.fromTo(threadKit.draw, { value: 0 }, { value: 1.08, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_THREAD);

    /* ── 0.60 · every eye on the pedestal ───────────────────────────────────────────── */
    tl.to(eyes.lock, { value: 1, duration: 0.1, ease: 'power3.out' }, T_LOCK);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.5, rate: 0.6 });
      rig.push(0.1, 0.5, 'power2.inOut');
    }, [], T_LOCK);

    /* ── 0.72 · the futures are weighed ─────────────────────────────────────────────── */
    SCAN_ORDER.forEach((idx, j) => {
      const g = ghostAt(idx);
      const t = T_SCAN + j * SCAN_HOP;
      tl.to(g.opacity, { value: 1, duration: 0.02, ease: 'none' }, t);
      tl.to(g.opacity, { value: idx === CHOSEN ? 0.7 : 0.5, duration: 0.08, ease: 'power1.out' }, t + 0.025);
      tl.call(() => {
        fx.burst({ count: 1, at: centerAt(idx), life: 0.18, size: 1.5, endScale: 0.55, color: PALE_GOLD, shape: 'ring', intensity: 2.4 });
        fx.sfx('ui_hover', { volume: 0.32, rate: 0.7 + j * 0.05 });
      }, [], t);
    });

    /* ── 1.04 · erased (signature) ──────────────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx(sigKey, { volume: 1 });
      fx.hitStop(0.06, 0.05);
      fx.flash(REISHI_WHITE, 0.2, 0.25);
      fx.shake(0.35);
      fx.fov(-2.5);
      fx.shock(R, { strength: 0.022, radius: 0.9, duration: 0.5 });
      fx.post('chroma', 0.01, 0.03);
      fx.haze(REISHI_WHITE, 0.9, 0.8);
      fx.sfx('clash_crack', { volume: 0.45, rate: 0.85, delay: 0.05 });
      fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.8, delay: 0.09 });
    }, [], T_ERASE);
    tl.call(() => fx.post('chroma', 0, 0.3), [], T_ERASE + 0.1);
    tl.to(eyes.pupil, { value: 0.085, duration: 0.06, ease: 'power3.out' }, T_ERASE);
    tl.fromTo(eyes.inten, { value: 1.7 }, { value: 1, duration: 0.35, ease: 'power2.out', immediateRender: false }, T_ERASE);
    ERASE_ORDER.forEach((pair, k) => {
      const t = T_ERASE + k * ERASE_STEP;
      for (const idx of pair) {
        const g = ghostAt(idx);
        const c = centerAt(idx);
        // the future collapses into a line… and is gone
        tl.to(g.opacity, { value: 1, duration: 0.02, ease: 'none' }, t);
        tl.to(g.object.scale, { x: 1.35, y: 0.02, duration: 0.07, ease: 'power3.in' }, t);
        tl.to(g.opacity, { value: 0, duration: 0.05, ease: 'power1.in' }, t + 0.06);
        tl.set(threads[idx]!, { visible: false }, t + 0.02);
        tl.call(() => {
          const out = tmp.subVectors(c, R).normalize();
          fx.burst({
            count: 16,
            at: c,
            spread: [0.45, 0.1, 0.05],
            velocity: { dir: out, cone: 0.9, speed: [1.5, 4] },
            life: [0.35, 0.7],
            size: [0.06, 0.13],
            color: [INK, SHADOW_BLUE],
            shape: 'shard',
            blend: 'alpha',
            intensity: 0.95,
            spin: [-8, 8],
            gravity: 3,
            drag: 1.5,
          });
          fx.burst({
            count: 14,
            at: c,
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
            at: c,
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

    /* ── 1.24 · Auswählen ───────────────────────────────────────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(HIGH, { duration: 0.45, ease: 'power3.inOut' });
      rig.push(0, 0.4);
      rig.dutch(0.04, 0.45, 'sine.inOut');
    }, [], T_RISE);
    tl.fromTo(shafts.clock, { value: 0 }, { value: 1.6, duration: 1.6, ease: 'none', immediateRender: false }, T_AUS);
    tl.to(threadKit.op, { value: 0, duration: 0.25, ease: 'power1.in' }, T_AUS + 0.1);
    tl.to(eyes.inten, { value: 0.7, duration: 0.3, ease: 'power1.out' }, T_AUS);
    tl.call(() => {
      fx.sfx('vfx_lightning', { volume: 0.45, rate: 1.25 });
      fx.sfx('vfx_aura', { volume: 0.6, rate: 0.75 });
      fx.sfx('mythic_charge', { volume: 0.55, rate: 0.95, delay: 0.16 });
      fx.key({ color: mixHex(REISHI_WHITE, PALE_GOLD, 0.4), intensity: 0.55, angle: 0.22, duration: 0.3 });
      fx.haze(REISHI_WHITE, 0.7, 1.0);
      fx.light(R, { color: REISHI, intensity: 16, attack: 0.5, duration: 0.25, distance: 6, delay: 0.25 });
      for (const t of targets) if (t.slab) fx.jolt(t.slab.group, { height: 0.16, tilt: 0.12, duration: 0.5, delay: t.delay + FALL });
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
        emitStream(t.base, R, 12, 0.2);
      }, [], T_AUS + t.delay + FALL);
    }
    tl.to(chosen.opacity, { value: 1, duration: 0.5, ease: 'power1.in' }, T_AUS + 0.3);
    tl.to(chosen.object.scale, { x: 1.05, y: 1.05, duration: 0.5, ease: 'power1.in' }, T_AUS + 0.3);

    /* ── 1.84 · the column, the cross ───────────────────────────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(FINAL, { duration: 0.42, ease: 'power3.inOut' });
      rig.dutch(0, 0.4);
    }, [], T_PUSH);
    tl.call(() => {
      fx.sfx('vfx_lightning', { volume: 0.35, rate: 0.8 });
      fx.pedestalGlow(PALE_GOLD, 2.6, 0.12);
    }, [], T_COLUMN);
    tl.fromTo(glyph.draw, { value: 0 }, { value: 1, duration: 0.24, ease: 'power2.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.inten, { value: 0 }, { value: 2.2, duration: 0.1, ease: 'power1.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.back.scale, { x: 2.6, y: 2.6, z: 1 }, { x: 3.4, y: 3.4, z: 1, duration: 0.4, ease: 'expo.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.back.rotation, { z: rest.rotation.z - 0.35 }, { z: rest.rotation.z, duration: 0.32, ease: 'back.out(1.6)', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.floor.scale, { x: 2.2, y: 2.2, z: 1 }, { x: 2.8, y: 2.8, z: 1, duration: 0.4, ease: 'expo.out', immediateRender: false }, T_GLYPH);
    tl.fromTo(glyph.floor.rotation, { z: 0 }, { z: 0.6, duration: 0.6, ease: 'power2.out', immediateRender: false }, T_GLYPH);

    /* ── 1.96 · the chosen future becomes real ──────────────────────────────────────── */
    reveal(ctx, tl, T_MAT);
    tl.fromTo(slab.body.scale, { x: 1.2, y: 0.025, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'expo.out', immediateRender: false }, T_MAT);
    tl.fromTo(slab.body.rotation, { y: 0.3 }, { y: 0, duration: 0.4, ease: 'power3.out', immediateRender: false }, T_MAT);
    tl.to(chosen.opacity, { value: 0, duration: 0.12, ease: 'power1.out' }, T_MAT);
    tl.to(chosen.object.scale, { x: 1.14, y: 1.14, duration: 0.14, ease: 'power2.out' }, T_MAT);
    tl.call(() => chosen.dispose(), [], T_MAT + 0.16);
    tl.fromTo(glyph.inten, { value: 4.5 }, { value: 2.0, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_MAT);
    tl.call(() => {
      fx.sfx(sigKey, { volume: 0.42, rate: 0.72 });
      fx.sfx('card_place', { volume: 0.55 });
      fx.sfx('rarity_epic', { volume: 0.45, rate: 0.85 });
      fx.flash(mixHex(PALE_GOLD, REISHI_WHITE, 0.5), 0.28, 0.35);
      fx.light(R, { color: PALE_GOLD, intensity: 34, duration: 0.5, distance: 8 });
      fx.shockwave(tmp.set(pt.x, pt.y + 0.02, pt.z), { color: PALE_GOLD, radius: 3.4, duration: 0.6, facing: 'y', intensity: 2.2, thickness: 0.04 });
      fx.shock(R, { strength: 0.018, radius: 0.7, duration: 0.45 });
      fx.shake(0.18);
      fx.fov(2);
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
      slab.pulse(4.2, 0.7);
      slab.sweep(0.55, 2.4);
      fx.ambience(0.3, 0.4);
      fx.key({ color: KEY_WARM, intensity: 1.05, angle: 0.24, duration: 0.3 });
      fx.post('saturation', 0.92, 0.4);
      fx.post('vignette', 1.0, 0.4);
      fx.edgeGlow(PALE_GOLD, 0.24, 0.1);
    }, [], T_MAT);
    tl.call(() => fx.post('edgeGlow', 0, 0.45, 'power1.out'), [], T_MAT + 0.12);

    /* ── 2.08 · every eye on you… 2.20 · and they close ─────────────────────────────── */
    tl.to(eyes.stare, { value: 1, duration: 0.07, ease: 'power3.out' }, T_STARE);
    tl.to(eyes.pupil, { value: 0.16, duration: 0.1, ease: 'power2.out' }, T_STARE);
    tl.to(eyes.inten, { value: 1.25, duration: 0.08, ease: 'power2.out' }, T_STARE);
    tl.call(() => fx.sfx('ui_click', { volume: 0.4, rate: 0.5 }), [], T_STARE);
    tl.to(eyes.open, { value: 0, duration: 0.2, ease: 'power2.in' }, T_CLOSE);
    tl.call(() => fx.sfx('vfx_shadow', { volume: 0.3, rate: 1.35 }), [], T_CLOSE);
    tl.to(eyes.op, { value: 0, duration: 0.08, ease: 'power1.in' }, T_CLOSE + 0.18);
    tl.set(eyes.mesh, { visible: false }, T_CLOSE + 0.27);
    tl.to(glyph.op, { value: 0, duration: 0.24, ease: 'power1.in' }, T_CLOSE - 0.02);

    settle(ctx, tl, T_SETTLE, 0.16);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default theAlmighty;
