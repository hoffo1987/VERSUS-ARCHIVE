import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec3,
  uv,
  uniform,
  abs,
  sin,
  smoothstep,
  step,
  fract,
  mix,
  max,
  sqrt,
  time,
  instancedBufferAttribute,
} from 'three/tsl';
import type { CameraPose } from '../../engine/CameraRig';
import type { CinematicDef, EntranceContext } from '../types';
import { reveal, enterFrom, settle, slabPoint } from '../choreo';

/**
 * L'ANGELO DA UN'ALA — Sephiroth (Final Fantasy VII).
 * ~2.5 s timeline (+0.45 s director prelude, + ~0.12 s of hit-stop).
 *
 *  0.00  BEAT 1 · "the sky opens". The camera rises into a high crane shot looking down the key light, which
 *        floods the vault pale green-silver from the ceiling (haze, dust motes in the cone, desaturated
 *        room). Black feathers are already falling: bespoke instanced quills (ink-black vane, silver barb
 *        edge, shaft) that sway, roll and twist like real feathers.
 *  0.45  He is simply *there*: a shell of hero feathers bursts open high in the light, and the slab, still
 *        a dark silhouette, begins a slow, calm descent with a quarter turn. The crane comes down with
 *        him and frames him right of centre, leaving an ominous empty void on the left...
 *  0.95  BEAT 2 · ...which ONE black wing fills: 70 feathers in three layers (flight feathers, coverts,
 *        marginals) unfurl bone by bone from his right shoulder (viewer's left) and shed a fan of loose
 *        feathers on that side only. Nothing on the other side. Asymmetric, wrong, beautiful.
 *  1.17  The One-Winged Angel beats it ONCE: a heavy downstroke whose air shoves every loose feather down and
 *        away (a ripple in the air, a low whoosh), then the wing rises high and holds, poised.
 *  1.28  The room holds its breath: the lights sink and, in the same motion, the Masamune is drawn: in the
 *        silhouette only its edge exists, a razor gleam sliding out of his side, impossibly long, laid along
 *        the line the cut will take (wing up-left, blade down-right: the whole pose is one diagonal).
 *  1.40  A specular glint races hilt → point, twinkles off the tip (*shing*) and keeps going as a hairline
 *        across the whole frame.
 *  1.55  BEAT 3 · THE CUT. The blade flares and vanishes into one immensely long diagonal slash (silver-white
 *        core, mako edge) through the whole frame. Flash, hit-stop, the world drains to monochrome and the
 *        silhouette is finally lit. Then a beat of dead silence...
 *  1.78  ...then the cut *lands*. The wing, sliced along the diagonal, bursts into feathers that fly apart
 *        on either side of the line (feathers caught on the line are split in two). Lens-shaped
 *        shockwaves run along the cut, sparks flare along the wound, and every slab on the board jolts in
 *        sequence along it.
 *  2.00  Eerie green-silver silence: feathers drift down (any that would veil the portrait dissolve and drift
 *        aside), lifestream motes rise, one cold mako glint in his eye.
 *  2.28  Settle to rest (timeline ends at 2.48 s): the last ~0.35 s are a clean, lit, readable slab.
 */

type FU = THREE.UniformNode<'float', number>;

/* ── palette (bespoke, from the roster's silver / mako) ──────────────────── */
const SILVER = '#C0CCE0';
const MAKO = '#39E07A';
const KEY = '#CFE9D9'; // pale green-silver key light
const HOT = '#F2FFF6';
const MIST = '#9FE6BC';
const INK = ['#060709', '#0B0D11', '#12151A'] as const;

/* ── camera (mythic close-up family) ─────────────────────────────────────── */
// The lens always stays a little above the slab: from eye level or slightly below, the slab's glass
// mirrors the bright room environment and the portrait reads as a white card (true of the stock
// 'mythic' pose as well), so the descent is followed by a crane that comes down *with* him.
const HIGH: CameraPose = { position: [-0.35, 3.95, 5.6], target: [-0.35, 2.55, -0.55], fov: 42 };
const DESCENT: CameraPose = { position: [-0.55, 2.45, 5.0], target: [-0.45, 1.6, -0.55], fov: 40 };
const RECOIL: CameraPose = { position: [-0.12, 2.6, 5.45], target: [-0.12, 1.5, -0.55], fov: 43 };
const FINAL: CameraPose = { position: [0, 2.75, 5.0], target: [0, 1.42, -0.55], fov: 38 };

/* ── the Masamune (laid along the cut, cut-centre-relative units) ───────── */
const BLADE_FROM = 0.58; // the hilt: just off the slab's right edge
const BLADE_LEN = 2.22; // 1.4× the slab's height; the point stays inside a 16:10 frame

/* ── timing (timeline seconds, prelude excluded) ─────────────────────────── */
const T_APPEAR = 0.45;
const T_WING = 0.95;
const T_BEAT = 1.17; // the downstroke; it bottoms out on T_BREATH
const T_BREATH = 1.28;
const T_GLINT = 1.4;
const T_CUT = 1.55;
const T_LAND = 1.78;
const T_SILENCE = 2.0;
const T_SETTLE = 2.28;

const TAU = Math.PI * 2;
const rand = Math.random;
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const easeOut3 = (v: number): number => 1 - (1 - v) * (1 - v) * (1 - v);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/* ──────────────────────────────────────────────────────────────────────────
   Feather flock — one InstancedMesh, CPU-simulated (so the shockwave can push
   feathers that are already in the air, which GPU pool particles cannot do).
   Instances [0, WING_N) are the wing (slab-local skeleton), the rest are free.
   ────────────────────────────────────────────────────────────────────────── */
const MAX = 260;

/* wing anatomy, slab-local units (slab = 1.0 × 1.6) */
const SHOULDER_X = -0.3;
const SHOULDER_Y = 0.36;
const BONE_LEN = [0.7, 0.9, 0.7];
const BONE_CUM = [0, 0.7, 1.6];
const BONE_TOTAL = 2.3;
const BONE_SPREAD = [2.08, 2.7, 3.3]; // 119°, 155°, 189°: raised, arched
const BONE_FOLD = [3.92, 4.15, 4.36]; // hanging down-left behind the slab
const RAISE_K = [1, 0.75, 0.55];

interface Flock {
  /** Feather rim (barb edge) light multiplier. */
  rim: FU;
  /** Global opacity. */
  fade: FU;
  /** Tweenable wing controls. */
  wingCtl: { raise: number };
  populate(n: number): void;
  /** A shell of feathers bursting open around `at` (his arrival). */
  cocoon(at: THREE.Vector3, n: number): void;
  setStream(rate: number): void;
  openWing(): void;
  /** Schedule the cut shockwave (applied on the next simulation step). */
  blast(center: THREE.Vector3, normal: THREE.Vector3, along: THREE.Vector3): void;
  /** The wing's downstroke: a gust shoving the loose feathers away from `at` along `dir` (next step). */
  gust(at: THREE.Vector3, dir: THREE.Vector3, strength: number): void;
  /** From now on, feathers between the lens and the slab dissolve and drift aside (portrait stays clear). */
  clearSlab(): void;
}

function createFlock(ctx: EntranceContext): Flock {
  const { fx, slab } = ctx;
  const restP = ctx.rest.position;

  /* ── state ─────────────────────────────────────────────── */
  const mode = new Uint8Array(MAX); // 0 dead · 1 wing · 2 free
  const px = new Float32Array(MAX);
  const py = new Float32Array(MAX);
  const pz = new Float32Array(MAX);
  const vx = new Float32Array(MAX);
  const vy = new Float32Array(MAX);
  const vz = new Float32Array(MAX);
  const rx = new Float32Array(MAX);
  const ry = new Float32Array(MAX);
  const rz = new Float32Array(MAX);
  const wx = new Float32Array(MAX);
  const wy = new Float32Array(MAX);
  const wz = new Float32Array(MAX);
  const spinDecay = new Float32Array(MAX);
  const age = new Float32Array(MAX);
  const life = new Float32Array(MAX);
  const fadeIn = new Float32Array(MAX);
  const grav = new Float32Array(MAX);
  const drag = new Float32Array(MAX);
  const vterm = new Float32Array(MAX);
  const termGain = new Float32Array(MAX);
  const swA = new Float32Array(MAX);
  const swW = new Float32Array(MAX);
  const swP = new Float32Array(MAX);
  const swDx = new Float32Array(MAX);
  const swDz = new Float32Array(MAX);
  const len = new Float32Array(MAX);
  const wr = new Float32Array(MAX);
  const split = new Uint8Array(MAX);
  /** 1 = visible; sinks to 0 while the feather veils the portrait (clear phase). */
  const veil = new Float32Array(MAX);
  /** per instance: x rim gain · y alpha · z seed · w mako tint of the rim */
  const data = new Float32Array(MAX * 4);

  /* ── wing layout (randomised per play) ─────────────────── */
  const wS: number[] = [];
  const wPhi: number[] = [];
  const wLen: number[] = [];
  const wWr: number[] = [];
  const wZ: number[] = [];
  const wDelay: number[] = [];
  const wYaw: number[] = [];
  const wRim: number[] = [];
  const phiAt = (s: number): number => lerp(4.72, 3.62, Math.pow(s, 1.25));
  const addWing = (s: number, dPhi: number, l: number, w: number, z: number, delay: number, rim: number): void => {
    wS.push(s);
    wPhi.push(phiAt(s) + dPhi + (rand() - 0.5) * 0.06);
    wLen.push(l * (0.94 + rand() * 0.12));
    wWr.push(w);
    wZ.push(z);
    wDelay.push(delay);
    wYaw.push((rand() - 0.5) * 0.22);
    wRim.push(rim);
  };
  for (let k = 0; k < 34; k++) {
    const s = 0.04 + 0.96 * (k / 33);
    addWing(s, 0, 0.95 + 0.6 * Math.pow(s, 1.2), 0.32, -0.2 - k * 0.002, s * 0.16, 1);
  }
  for (let k = 0; k < 22; k++) {
    const s = 0.88 * (k / 21);
    addWing(s, 0.17, 0.42 + 0.4 * s, 0.38, -0.16, 0.04 + s * 0.16, 0.72);
  }
  for (let k = 0; k < 14; k++) {
    const s = 0.72 * (k / 13);
    addWing(s, 0.45, 0.2, 0.42, -0.13, 0.08 + s * 0.14, 0.5);
  }
  const WING_N = wS.length;

  /* ── mesh + material ───────────────────────────────────── */
  const rim = uniform(1);
  const fade = uniform(1);
  const silverC = uniform(new THREE.Color(SILVER));
  const makoC = uniform(new THREE.Color(MAKO));
  const fAttr = new THREE.InstancedBufferAttribute(data, 4);
  fAttr.setUsage(THREE.DynamicDrawUsage);
  const D = instancedBufferAttribute<'vec4'>(fAttr, 'vec4');
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );
  const q = uv();
  const x = q.x.sub(0.5).mul(2.0); // across the vane, -1..1
  const y = q.y; // quill (0) → tip (1)
  const ax = abs(x);
  const tipT = max(y.sub(0.66), 0.0).div(0.34);
  const tipW = sqrt(max(float(1.0).sub(tipT.mul(tipT)), 0.0));
  // asymmetric vane: narrow leading edge, broad trailing edge
  const w = smoothstep(0.05, 0.34, y).mul(tipW).mul(mix(float(0.56), float(1.0), step(0.0, x))).max(0.001);
  const rel = ax.div(w);
  // ragged barbs: little notches along the edge
  const notch = step(0.64, fract(y.mul(13.0).add(ax.mul(2.6)).add(D.z.mul(7.0)))).mul(smoothstep(0.6, 0.92, rel));
  const vane = smoothstep(1.0, 0.84, rel).mul(float(1.0).sub(notch.mul(0.9)));
  const shaft = smoothstep(0.07, 0.018, ax).mul(step(0.01, y)).mul(step(y, 0.95));
  const stripes = sin(y.mul(72.0).add(ax.mul(24.0)).add(D.z.mul(31.0))).mul(0.5).add(0.5);
  const ink = vec3(0.011, 0.013, 0.016).mul(stripes.mul(0.9).add(0.55));
  const edge = smoothstep(0.72, 0.98, rel).mul(vane);
  const rimCol = mix(silverC, makoC, D.w).mul(rim).mul(D.x).mul(1.25);
  mat.colorNode = ink.add(rimCol.mul(edge)).add(silverC.mul(shaft).mul(rim).mul(0.3));
  mat.opacityNode = max(vane, shaft.mul(0.85)).mul(D.y).mul(fade).min(1.0);

  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, MAX);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = 21;
  const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
  const mArr = mesh.instanceMatrix.array as Float32Array;
  for (let i = 0; i < MAX; i++) ZERO.toArray(mArr, i * 16);
  fx.add(mesh);
  fx.track(mesh);

  /* ── scratch (no allocation in the frame loop) ─────────── */
  const _m = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _e = new THREE.Euler();
  const _p = new THREE.Vector3();
  const _s = new THREE.Vector3();
  const jx = new Float32Array(3);
  const jy = new Float32Array(3);
  const ang = new Float32Array(3);
  const cutC = new THREE.Vector3();
  const cutN = new THREE.Vector3();
  const cutD = new THREE.Vector3();
  const splitList = new Int16Array(32);
  const gustC = new THREE.Vector3();
  const gustD = new THREE.Vector3();
  const wingCtl = { raise: 0 };
  let wingOn = false;
  let wingClock = 0;
  let clock = 0;
  let streamRate = 0;
  let streamAcc = 0;
  let blastPending = false;
  let gustPending = false;
  let gustK = 0;
  let clearOn = false;
  let cursor = WING_N;

  const alloc = (): number => {
    const span = MAX - WING_N;
    for (let k = 0; k < span; k++) {
      const i = WING_N + ((cursor - WING_N + k) % span);
      if (mode[i] === 0) {
        cursor = i + 1 >= MAX ? WING_N : i + 1;
        return i;
      }
    }
    return -1;
  };

  /** Initialise a free-falling feather (all numeric args: safe in the frame loop). */
  const initFree = (i: number, x0: number, y0: number, z0: number, vx0: number, vy0: number, vz0: number, l: number, lifeS: number, fin: number): void => {
    mode[i] = 2;
    px[i] = x0;
    py[i] = y0;
    pz[i] = z0;
    vx[i] = vx0;
    vy[i] = vy0;
    vz[i] = vz0;
    age[i] = 0;
    life[i] = lifeS;
    fadeIn[i] = Math.max(0.001, fin);
    grav[i] = 0.5 + rand() * 0.35;
    drag[i] = 0.7;
    vterm[i] = 0.6 + rand() * 0.55;
    termGain[i] = 3.5;
    swA[i] = 0.22 + rand() * 0.32;
    swW[i] = 2.4 + rand() * 2.4;
    swP[i] = rand() * TAU;
    const th = rand() * TAU;
    swDx[i] = Math.cos(th);
    swDz[i] = Math.sin(th) * 0.5;
    rx[i] = (rand() - 0.5) * 1.5;
    ry[i] = (rand() - 0.5) * 1.2;
    rz[i] = rand() * TAU;
    wx[i] = (rand() - 0.5) * 2.2;
    wy[i] = (rand() - 0.5) * 3.2;
    wz[i] = (rand() - 0.5) * 1.4;
    spinDecay[i] = 0;
    len[i] = l;
    wr[i] = 0.25 + rand() * 0.07;
    split[i] = 0;
    veil[i] = 1;
    data[i * 4] = 0.55 + rand() * 0.75;
    data[i * 4 + 1] = 0;
    data[i * 4 + 2] = rand();
    data[i * 4 + 3] = rand() < 0.22 ? 0.6 : 0.06;
  };

  /** A feather falling through the light; `top` = enters from above the frame. */
  const spawnFall = (top: boolean): void => {
    const i = alloc();
    if (i < 0) return;
    let fxp = -3.6 + rand() * 6.8;
    const fzp = -2.3 + rand() * 4.6;
    // foreground feathers (big, close to the lens) stay off the slab
    if (fzp > 1.1) fxp = (rand() < 0.5 ? -1 : 1) * (1.05 + rand() * 1.4);
    const fyp = top ? 4.9 + rand() * 0.9 : 0.7 + rand() * 4.6;
    initFree(i, fxp, fyp, fzp, (rand() - 0.5) * 0.2, -(0.25 + rand() * 0.45), (rand() - 0.5) * 0.1, 0.17 + rand() * 0.25, 2.8 + rand() * 1.6, top ? 0.25 : 0.3 + rand() * 0.35);
  };

  const writeZero = (i: number): void => {
    ZERO.toArray(mArr, i * 16);
    data[i * 4 + 1] = 0;
  };

  /* ── the cut lands: wing → free, impulses, splits ──────── */
  const applyBlast = (): void => {
    let nSplit = 0;
    for (let i = 0; i < MAX; i++) {
      if (mode[i] !== 2) continue;
      const dx = px[i] - cutC.x;
      const dy = py[i] - cutC.y;
      const dz = pz[i] - cutC.z;
      const side = dx * cutN.x + dy * cutN.y + dz * cutN.z;
      const sgn = side >= 0 ? 1 : -1;
      const dLine = Math.abs(side);
      const dist = Math.hypot(dx, dy, dz) || 1;
      const kLine = (i < WING_N ? 6.0 : 3.6) * Math.exp(-dLine * 0.45) * (0.7 + rand() * 0.6);
      const kRad = (i < WING_N ? 3.4 : 1.6) * Math.exp(-dist * 0.25);
      const kAlong = (rand() - 0.5) * 1.6;
      vx[i] += cutN.x * sgn * kLine + (dx / dist) * kRad + cutD.x * kAlong + (rand() - 0.5) * 0.6;
      vy[i] += cutN.y * sgn * kLine + (dy / dist) * kRad + cutD.y * kAlong + (rand() - 0.5) * 0.6;
      vz[i] += cutN.z * sgn * kLine + (dz / dist) * kRad + cutD.z * kAlong + (rand() - 0.35) * 0.8;
      if (i < WING_N) {
        // the torn wing puffs up into a broad cloud (some towards the lens), then rains down
        vx[i] += (rand() - 0.5) * 3.0;
        vy[i] += 1.2 + rand() * 2.2;
        vz[i] += rand() * 1.8;
        drag[i] = 0.9 + rand() * 0.5;
        grav[i] = 0.9 + rand() * 0.6;
        vterm[i] = 0.8 + rand() * 0.5;
      }
      drag[i] = 1.6 + rand() * 0.5;
      termGain[i] = 1.1;
      wx[i] += (rand() - 0.5) * 16;
      wy[i] += (rand() - 0.5) * 16;
      wz[i] += (rand() - 0.5) * 12;
      spinDecay[i] = 1.3;
      life[i] = Math.max(life[i], age[i] + 1.3 + rand() * 1.1);
      if (dLine < 0.2 && len[i] > 0.15 && split[i] === 0 && nSplit < splitList.length) splitList[nSplit++] = i;
    }
    // feathers caught on the line are cut in two: halves fly to opposite sides
    for (let k = 0; k < nSplit; k++) {
      const i = splitList[k]!;
      const j = alloc();
      len[i] *= 0.58;
      split[i] = 1;
      if (j < 0) continue;
      const vn = vx[i] * cutN.x + vy[i] * cutN.y + vz[i] * cutN.z;
      initFree(j, px[i], py[i], pz[i], vx[i] - 2 * vn * cutN.x, vy[i] - 2 * vn * cutN.y, vz[i] - 2 * vn * cutN.z, len[i], life[i] - age[i], 0.001);
      rx[j] = rx[i];
      ry[j] = ry[i];
      rz[j] = rz[i] + Math.PI;
      drag[j] = drag[i];
      termGain[j] = 1.1;
      spinDecay[j] = 1.3;
      wx[j] = -wx[i];
      wy[j] = (rand() - 0.5) * 14;
      split[j] = 1;
      data[j * 4] = data[i * 4]!;
      data[j * 4 + 3] = data[i * 4 + 3]!;
    }
  };

  /* ── the downstroke: the air the wing moves (loose feathers only) ───── */
  const applyGust = (): void => {
    for (let i = WING_N; i < MAX; i++) {
      if (mode[i] !== 2) continue;
      const dx = px[i] - gustC.x;
      const dy = py[i] - gustC.y;
      const dz = pz[i] - gustC.z;
      const dist = Math.hypot(dx, dy, dz) || 1;
      const kn = Math.exp(-dist * 0.55) * (0.7 + rand() * 0.6);
      const k = gustK * kn;
      vx[i] += (gustD.x + (dx / dist) * 0.6) * k;
      vy[i] += (gustD.y + (dy / dist) * 0.6) * k;
      vz[i] += (gustD.z + (dz / dist) * 0.6) * k;
      wx[i] += (rand() - 0.5) * 4 * kn;
      wy[i] += (rand() - 0.5) * 4 * kn;
      wz[i] += (rand() - 0.5) * 3 * kn;
    }
  };

  /* ── frame loop ────────────────────────────────────────── */
  fx.onUpdate((dt) => {
    if (dt <= 0) return;
    clock += dt;
    if (streamRate > 0) {
      streamAcc += dt * streamRate;
      while (streamAcc >= 1) {
        streamAcc -= 1;
        spawnFall(true);
      }
    }
    const blastNow = blastPending;
    blastPending = false;

    /* wing (slab-local skeleton → world) */
    if (wingOn) {
      wingClock += dt;
      const u = easeOut3(clamp01(wingClock / 0.36));
      let cx = SHOULDER_X;
      let cy = SHOULDER_Y;
      for (let b = 0; b < 3; b++) {
        const a = lerp(BONE_FOLD[b]!, BONE_SPREAD[b]!, u) - wingCtl.raise * RAISE_K[b]!;
        ang[b] = a;
        jx[b] = cx;
        jy[b] = cy;
        cx += Math.cos(a) * BONE_LEN[b]!;
        cy += Math.sin(a) * BONE_LEN[b]!;
      }
      slab.group.updateWorldMatrix(true, false);
      for (let k = 0; k < WING_N; k++) {
        if (mode[k] !== 1) continue;
        const uk = clamp01((wingClock - wDelay[k]!) / 0.3);
        if (uk <= 0) {
          writeZero(k);
          continue;
        }
        const e = easeOut3(uk);
        const dist = wS[k]! * BONE_TOTAL;
        const b = dist >= BONE_CUM[2]! ? 2 : dist >= BONE_CUM[1]! ? 1 : 0;
        const bx = jx[b]! + Math.cos(ang[b]!) * (dist - BONE_CUM[b]!);
        const by = jy[b]! + Math.sin(ang[b]!) * (dist - BONE_CUM[b]!);
        const phi = lerp(ang[b]!, wPhi[k]! - wingCtl.raise * 0.85, e) + 0.035 * Math.sin(clock * 5.2 + k * 0.7) * u;
        const L = wLen[k]! * (0.35 + 0.65 * e);
        _p.set(bx + Math.cos(phi) * L * 0.5, by + Math.sin(phi) * L * 0.5, wZ[k]! - 0.24 * wS[k]! * u);
        _e.set(0, wYaw[k]! * u, phi - Math.PI / 2);
        _q.setFromEuler(_e);
        _s.set(L * wWr[k]!, L, 1);
        _m.compose(_p, _q, _s).premultiply(slab.group.matrixWorld);
        const alpha = Math.min(1, uk * 4);
        if (blastNow) {
          // torn off: hand the feather over to the free simulation in world space
          _m.decompose(_p, _q, _s);
          _e.setFromQuaternion(_q);
          initFree(k, _p.x, _p.y, _p.z, 0, 0, 0, _s.y, 1.6 + rand() * 1.0, 0.001);
          rx[k] = _e.x;
          ry[k] = _e.y;
          rz[k] = _e.z;
          wr[k] = _s.x / Math.max(1e-4, _s.y);
          data[k * 4] = wRim[k]!;
          data[k * 4 + 3] = 0.08;
          swA[k] = 0.15;
        } else {
          _m.toArray(mArr, k * 16);
          data[k * 4] = wRim[k]!;
          data[k * 4 + 1] = alpha;
          data[k * 4 + 2] = (k * 0.137) % 1;
          data[k * 4 + 3] = 0.05;
        }
      }
    }
    if (blastNow) applyBlast();
    if (gustPending) {
      gustPending = false;
      applyGust();
    }

    /* clear phase: the lens (live) and the slab plane at rest, read once per frame */
    const cam = fx.camera.position;
    const cX = cam.x;
    const cY = cam.y;
    const cZ = cam.z;
    const sZ = restP.z - cZ;
    const kVeil = Math.exp(-16 * dt);

    /* free feathers */
    for (let i = 0; i < MAX; i++) {
      if (mode[i] !== 2) {
        if (mode[i] === 0 && data[i * 4 + 1] !== 0) writeZero(i);
        continue;
      }
      const a = age[i]! + dt;
      age[i] = a;
      if (a >= life[i]!) {
        mode[i] = 0;
        writeZero(i);
        continue;
      }
      const damp = Math.exp(-drag[i]! * dt);
      vx[i] *= damp;
      vz[i] *= damp;
      let v = vy[i]! * damp - grav[i]! * dt;
      if (v < -vterm[i]!) v += (-vterm[i]! - v) * Math.min(1, dt * termGain[i]!);
      vy[i] = v;
      const ph = swP[i]! + a * swW[i]!;
      const sv = swA[i]! * Math.sin(ph);
      px[i] += (vx[i]! + sv * swDx[i]!) * dt;
      py[i] += vy[i]! * dt;
      pz[i] += (vz[i]! + sv * swDz[i]!) * dt;
      if (spinDecay[i]! > 0) {
        const kd = Math.exp(-spinDecay[i]! * dt);
        wx[i] *= kd;
        wy[i] *= kd;
        wz[i] *= kd;
      }
      rx[i] += wx[i]! * dt;
      ry[i] += wy[i]! * dt;
      rz[i] += wz[i]! * dt;
      _e.set(rx[i]! + 0.3 * Math.cos(ph), ry[i]!, rz[i]! + 0.6 * Math.sin(ph));
      _q.setFromEuler(_e);
      const fi = Math.min(1, a / fadeIn[i]!);
      const fo = Math.min(1, (life[i]! - a) / 0.45);
      const L = len[i]!;
      _s.set(L * wr[i]!, L * (0.75 + 0.25 * fi), 1);
      _p.set(px[i]!, py[i]!, pz[i]!);
      _m.compose(_p, _q, _s);
      _m.toArray(mArr, i * 16);
      let alpha = fi * fo;
      if (clearOn) {
        // project the feather onto the slab plane along the line of sight: in front of the slab and over
        // the portrait → it dissolves and is nudged sideways out of the way
        let occ = false;
        const dzr = pz[i]! - cZ;
        if (dzr < -0.05) {
          const t = sZ / dzr;
          if (t > 1) {
            const hx = cX + (px[i]! - cX) * t - restP.x;
            const hy = cY + (py[i]! - cY) * t - restP.y;
            if (hx < 0.8 && hx > -0.8 && hy < 1.1 && hy > -1.1) {
              occ = true;
              vx[i] += (hx >= 0 ? 2.4 : -2.4) * dt;
            }
          }
        }
        veil[i] = occ ? veil[i]! * kVeil : Math.min(1, veil[i]! + dt * 2.5);
        alpha *= veil[i]!;
      }
      data[i * 4 + 1] = alpha;
    }
    mesh.instanceMatrix.needsUpdate = true;
    fAttr.needsUpdate = true;
  });

  return {
    rim,
    fade,
    wingCtl,
    populate(n: number): void {
      for (let k = 0; k < n; k++) spawnFall(false);
    },
    cocoon(at: THREE.Vector3, n: number): void {
      for (let k = 0; k < n; k++) {
        const i = alloc();
        if (i < 0) return;
        // fibonacci-ish shell, flattened towards the lens so it veils the slab's first frame
        const yy = 1 - (2 * (k + 0.5)) / n;
        const rr = Math.sqrt(1 - yy * yy);
        const th = k * 2.39996 + rand() * 0.3;
        const dx = Math.cos(th) * rr;
        const dz = Math.sin(th) * rr;
        const r0 = 0.35 + rand() * 0.35;
        const sp = 1.3 + rand() * 1.6;
        initFree(i, at.x + dx * r0 * 1.2, at.y + yy * r0 * 1.4, at.z + dz * r0 * 0.6 + 0.25, dx * sp, yy * sp * 0.8 + 0.4, dz * sp * 0.5, 0.22 + rand() * 0.2, 1.8 + rand() * 1.2, 0.02);
        drag[i] = 2.3 + rand() * 0.6;
        termGain[i] = 2;
        wx[i] = (rand() - 0.5) * 9;
        wy[i] = (rand() - 0.5) * 9;
        spinDecay[i] = 1.2;
      }
    },
    setStream(rate: number): void {
      streamRate = rate;
    },
    openWing(): void {
      wingOn = true;
      wingClock = 0;
      for (let k = 0; k < WING_N; k++) mode[k] = 1;
    },
    blast(center: THREE.Vector3, normal: THREE.Vector3, along: THREE.Vector3): void {
      cutC.copy(center);
      cutN.copy(normal);
      cutD.copy(along);
      blastPending = true;
    },
    gust(at: THREE.Vector3, dir: THREE.Vector3, strength: number): void {
      gustC.copy(at);
      gustD.copy(dir).normalize();
      gustK = strength;
      gustPending = true;
    },
    clearSlab(): void {
      clearOn = true;
    },
  };
}

/* ──────────────────────────────────────────────────────────────────────────
   The Masamune. In the silhouette only its edge exists: a razor gleam, thin
   and impossibly long, drawn out of his side along the line of the cut. A
   specular glint then races from the hilt to the point.
   Local +x runs hilt (u = 0) → point (u = 1).
   ────────────────────────────────────────────────────────────────────────── */
function createMasamune(ctx: EntranceContext): { mesh: THREE.Mesh; k: FU; draw: FU; glint: FU } {
  const k = uniform(0);
  const draw = uniform(0);
  const glint = uniform(-1);
  const steelC = uniform(new THREE.Color(SILVER));
  const hotC = uniform(new THREE.Color(HOT));
  const makoC = uniform(new THREE.Color(MAKO));
  const mat = ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const q = uv();
  const across = abs(q.y.sub(0.5)).mul(2.0);
  const taper = mix(float(1.0), float(0.4), q.x); // a hair broader at the hilt, a needle at the point
  const edge = smoothstep(taper.mul(0.2), 0.0, across);
  const halo = smoothstep(taper, 0.0, across).pow(3.0);
  const drawn = smoothstep(draw.add(0.001), draw.sub(0.04), q.x); // unsheathed up to `draw`
  const point = smoothstep(1.0, 0.9, q.x);
  const hilt = smoothstep(0.0, 0.025, q.x);
  const shine = smoothstep(0.08, 0.0, abs(q.x.sub(glint)));
  const sheen = sin(q.x.mul(40.0).sub(time.mul(6.0))).mul(0.12).add(0.88); // reflected room crawling on the steel
  const steel = edge.mul(0.7).add(halo.mul(0.18)).mul(sheen);
  mat.colorNode = steelC
    .mul(steel)
    .add(makoC.mul(halo).mul(0.25))
    .add(hotC.mul(shine).mul(edge.mul(4.0).add(halo.mul(1.6))))
    .mul(k);
  mat.opacityNode = edge.add(halo.mul(0.5)).add(shine.mul(halo)).mul(drawn).mul(point).mul(hilt).mul(k).min(1.0);
  const geo = new THREE.PlaneGeometry(BLADE_LEN, 0.09);
  geo.translate(BLADE_LEN / 2, 0, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, k, draw, glint };
}

/* ──────────────────────────────────────────────────────────────────────────
   The wound: a persistent hairline along the cut (the fx.slash sweeps past,
   this stays, holds through the silence and tears open when the cut lands).
   ────────────────────────────────────────────────────────────────────────── */
function createCutLine(ctx: EntranceContext): { mesh: THREE.Mesh; k: FU; w: FU } {
  const k = uniform(0);
  const w = uniform(1);
  const makoC = uniform(new THREE.Color(MAKO));
  const silverC = uniform(new THREE.Color(SILVER));
  const mat = ctx.fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const q = uv();
  const across = abs(q.y.sub(0.5)).mul(2.0);
  const ends = smoothstep(0.0, 0.12, q.x).mul(smoothstep(1.0, 0.88, q.x));
  const core = smoothstep(w.mul(0.07), 0.0, across);
  const glow = smoothstep(w.mul(0.5), 0.0, across).pow(2.0);
  const shimmer = sin(q.x.mul(150.0).sub(time.mul(11.0))).mul(0.14).add(0.86);
  mat.colorNode = vec3(1.0, 1.0, 1.0)
    .mul(core)
    .mul(4.2)
    .add(makoC.mul(glow).mul(2.6))
    .add(silverC.mul(core).mul(1.2));
  mat.opacityNode = core.add(glow.mul(0.85)).mul(ends).mul(k).mul(shimmer).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(15, 0.5), mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, k, w };
}

const supernovaWing: CinematicDef = {
  id: 'supernova-wing',
  title: "L'ANGELO DA UN'ALA",
  subtitle: 'Sephiroth — non sarò mai un ricordo',
  owner: 'sephiroth',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character } = ctx;
    const flock = createFlock(ctx);
    const cut = createCutLine(ctx);
    const blade = createMasamune(ctx);
    fx.add(cut.mesh);
    fx.add(blade.mesh);

    const top = rest.position.clone().add(new THREE.Vector3(0, 1.55, 0.1));
    const center = rest.position.clone().add(new THREE.Vector3(0, 0.05, 0.34));
    const shoulder = rest.position.clone().add(new THREE.Vector3(-0.55, 0.45, -0.2));
    const wingMid = rest.position.clone().add(new THREE.Vector3(-1.2, 0.65, -0.2));
    const gustDir = new THREE.Vector3(-0.55, -0.75, 0.35).normalize(); // the downstroke pushes down, out, at us
    const cutAngle = -0.56; // upper-left → lower-right
    const cutN = new THREE.Vector3();
    const cutD = new THREE.Vector3();
    const camDir = new THREE.Vector3();
    const bladeTip = new THREE.Vector3();
    // the cut is seen from the DESCENT pose (reached at 1.45 s): orient everything for that lens
    const cutEye = new THREE.Vector3(...DESCENT.position);

    // the silhouette: dim the portrait until the blade lights it (restored on skip too)
    fx.onDispose(() => {
      gsap.killTweensOf(slab.dim);
      slab.dim.value = 0;
    });

    /* ── BEAT 1 · the sky opens ─────────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(HIGH, { duration: 0.55, ease: 'power2.out' });
      // the light floods: the key opens wide and bright while the stage is still empty
      fx.key({ color: KEY, intensity: 2.5, angle: 0.38, duration: 0.5 });
      fx.ambience(0.11, 0.6);
      fx.haze(KEY, 0.9, 2.0);
      fx.post('saturation', 0.7, 0.6);
      fx.post('bloomStrength', 0.78, 0.6);
      fx.pedestalGlow(MAKO, 1.8, 0.6);
      flock.rim.value = 1.25;
      flock.populate(44);
      flock.setStream(20);
      // dust motes hanging in the cone of light
      fx.stream({
        rate: 46,
        duration: 2.3,
        count: 0,
        at: [0, 2.6, -0.45],
        spread: [1.5, 2.1, 1.0],
        velocity: { dir: [0, -1, 0], cone: 0.9, speed: [0.05, 0.25] },
        life: [1.1, 1.9],
        size: [0.01, 0.022],
        endScale: 0.8,
        color: [KEY, SILVER, '#FFFFFF'],
        shape: 'dot',
        intensity: 1.4,
      });
      // far, tiny feathers deep in the vault for density
      fx.stream({
        rate: 16,
        duration: 1.6,
        count: 0,
        at: [0, 4.4, -2.6],
        spread: [4.2, 0.6, 0.8],
        velocity: { dir: [0, -1, 0], cone: 0.5, speed: [0.5, 0.9] },
        life: [2.2, 3.0],
        size: [0.07, 0.12],
        endScale: 1,
        color: [...INK],
        gravity: 0.25,
        drag: 0.8,
        shape: 'feather',
        spin: [-2.5, 2.5],
        blend: 'alpha',
        intensity: 0.85,
      });
    }, [], 0);

    /* ── he is there ─────────────────────────────────────────── */
    tl.set(slab.dim, { value: 0.72 }, T_APPEAR - 0.01);
    reveal(ctx, tl, T_APPEAR);
    enterFrom(ctx, tl, T_APPEAR, { offset: [0, 1.55, 0.1], rot: [0.06, -0.55, 0.05], duration: 0.92, ease: 'sine.inOut', rotEase: 'power2.out' });
    tl.call(() => void fx.cameraTo(DESCENT, { duration: 0.95, ease: 'sine.inOut' }), [], T_APPEAR + 0.05);
    tl.call(() => {
      fx.key({ intensity: 1.35, duration: 0.45 });
      fx.light(top.clone().add(new THREE.Vector3(0, 0.9, -0.6)), { color: KEY, intensity: 6, duration: 0.7, attack: 0.04 });
      flock.cocoon(top, 30);
      fx.flash(KEY, 0.1, 0.2);
      fx.burst({
        count: 34,
        at: top,
        spread: 0.3,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.8, 2.4] },
        life: [1.2, 1.9],
        size: [0.07, 0.13],
        endScale: 1,
        color: [...INK],
        gravity: 0.35,
        drag: 2.2,
        shape: 'feather',
        spin: [-5, 5],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 10,
        at: top,
        spread: 0.3,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.8, 2.0] },
        life: [0.8, 1.3],
        size: [0.06, 0.1],
        endScale: 1,
        color: [SILVER, KEY],
        gravity: 0.35,
        drag: 2.2,
        shape: 'feather',
        spin: [-5, 5],
        intensity: 1.6,
      });
    }, [], T_APPEAR);

    /* ── BEAT 2 · one black wing ─────────────────────────────── */
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_wings', { volume: 1 });
      flock.openWing();
      fx.tween(flock.rim, { value: 1.7, duration: 0.3, ease: 'power2.out' });
      // back-light behind the wing: a pale halo on the wall, nothing on the slab's glass
      fx.light(shoulder.clone().add(new THREE.Vector3(-1.3, 0.3, -1.7)), { color: SILVER, intensity: 7, duration: 0.9, attack: 0.12, distance: 6 });
      fx.haze(SILVER, 0.7, 1.0);
      // the fan of shed feathers: one side only
      fx.burst({
        count: 80,
        at: shoulder,
        spread: 0.2,
        velocity: { dir: [-0.93, 0.36, -0.05], cone: 0.62, speed: [1.8, 5.2] },
        life: [1.0, 1.7],
        size: [0.07, 0.15],
        endScale: 1,
        color: [...INK],
        gravity: 0.4,
        drag: 3.0,
        shape: 'feather',
        spin: [-6, 6],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 18,
        at: shoulder,
        spread: 0.2,
        velocity: { dir: [-0.93, 0.36, -0.05], cone: 0.6, speed: [1.8, 4.6] },
        life: [0.6, 1.1],
        size: [0.05, 0.1],
        endScale: 1,
        color: [SILVER, KEY],
        gravity: 0.4,
        drag: 3.0,
        shape: 'feather',
        spin: [-6, 6],
        intensity: 1.5,
      });
    }, [], T_WING);

    /* ── the One-Winged Angel beats once ─────────────────────── */
    tl.to(flock.wingCtl, { raise: -0.32, duration: 0.11, ease: 'power2.in' }, T_BEAT);
    tl.call(() => void fx.sfx('card_whoosh', { volume: 0.6, rate: 0.55 }), [], T_BEAT + 0.02);

    /* ── the room holds its breath; the Masamune is drawn ────── */
    tl.to(flock.wingCtl, { raise: 0.16, duration: 0.26, ease: 'power2.out' }, T_BREATH);
    tl.call(() => {
      // bottom of the downstroke: the air it moves shoves every loose feather down and away
      flock.gust(wingMid, gustDir, 2.6);
      fx.shock(wingMid, { strength: 0.01, duration: 0.45, radius: 0.55 });
      fx.shake(0.07);
      fx.haze(SILVER, 0.45, 0.6);
      flock.rim.value = 2.1;
      fx.tween(flock.rim, { value: 0.55, duration: 0.24, ease: 'power2.out' }); // done before the cut's rim flare
      fx.burst({
        count: 26,
        at: wingMid,
        spread: [0.7, 0.45, 0.2],
        velocity: { dir: [gustDir.x, gustDir.y, gustDir.z], cone: 0.45, speed: [1.0, 2.8] },
        life: [0.9, 1.4],
        size: [0.06, 0.12],
        endScale: 1,
        color: [...INK],
        gravity: 0.4,
        drag: 2.6,
        shape: 'feather',
        spin: [-6, 6],
        blend: 'alpha',
        intensity: 0.95,
      });
      // ...and in the same motion the lights sink and the blade leaves its sheath
      fx.key({ intensity: 0.42, angle: 0.24, duration: 0.25 });
      fx.ambience(0.05, 0.3);
      fx.sfx('mythic_sword_draw', { volume: 0.85 });
      flock.setStream(0);
      // orientation of the cut, shared by the blade, the hairline, the slash and the shockwave
      camDir.copy(cutEye).sub(center).normalize();
      cut.mesh.position.copy(center);
      cut.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), camDir);
      cut.mesh.rotateZ(cutAngle);
      cutD.set(1, 0, 0).applyQuaternion(cut.mesh.quaternion);
      cutN.set(0, 1, 0).applyQuaternion(cut.mesh.quaternion);
      cut.mesh.visible = true;
      cut.w.value = 0.3;
      // the Masamune lies along the very line it is about to cut, hilt at his side
      blade.mesh.quaternion.copy(cut.mesh.quaternion);
      blade.mesh.position.copy(center).addScaledVector(cutD, BLADE_FROM);
      bladeTip.copy(center).addScaledVector(cutD, BLADE_FROM + BLADE_LEN);
      blade.mesh.visible = true;
      blade.k.value = 1;
    }, [], T_BREATH);
    tl.fromTo(blade.draw, { value: 0 }, { value: 1, duration: 0.2, ease: 'power3.out', immediateRender: false }, T_BREATH + 0.02);

    /* ── the glint runs down the blade and off its point ─────── */
    tl.fromTo(blade.glint, { value: -0.1 }, { value: 1.06, duration: 0.11, ease: 'power1.in', immediateRender: false }, T_GLINT);
    tl.call(() => {
      fx.burst({ count: 1, at: bladeTip, life: 0.26, size: 0.34, endScale: 0.2, color: HOT, shape: 'star', intensity: 6, spin: 1.4 });
      fx.burst({ count: 1, at: bladeTip, life: 0.2, size: 0.1, endScale: 0.4, color: MAKO, shape: 'dot', intensity: 3 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 1.6 });
    }, [], T_GLINT + 0.1);
    // ...and keeps going: a hairline pre-traces the cut across the whole frame
    tl.fromTo(cut.k, { value: 0 }, { value: 0.16, duration: 0.08, ease: 'power1.in', immediateRender: false }, T_GLINT + 0.06);

    /* ── BEAT 3 · THE CUT ────────────────────────────────────── */
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 1 });
      fx.slash(center, { angle: cutAngle, facing: camDir, length: 14, width: 0.055, color: MAKO, duration: 0.34, intensity: 4.2 });
      fx.slash(center, { angle: cutAngle, facing: camDir, length: 12, width: 0.03, color: SILVER, duration: 0.3, intensity: 3.5, delay: 0.02 });
      cut.k.value = 1;
      cut.w.value = 0.55;
      // the blade flares and is gone: it has become the cut
      blade.k.value = 2.2;
      fx.tween(blade.k, { value: 0, duration: 0.14, ease: 'power2.out' });
      fx.flash('#EFFFF4', 0.5, 0.09);
      fx.light(center.clone().add(new THREE.Vector3(0, 0.9, 0.7)), { color: HOT, intensity: 14, duration: 0.3 });
      fx.hitStop(0.12, 0.03);
      fx.post('saturation', 0.12, 0.05);
      fx.post('chroma', 0.007, 0.05);
      fx.key({ color: '#E6F5EC', intensity: 1.1, angle: 0.3, duration: 0.06 });
      fx.tween(flock.rim, { value: 2.6, duration: 0.05 });
      fx.fov(5);
      fx.shake(0.22);
      ctx.slab.sweep(0.3, 2.4);
    }, [], T_CUT);
    tl.to(slab.dim, { value: 0, duration: 0.08, ease: 'none' }, T_CUT);
    tl.to(cut.k, { value: 0.78, duration: 0.2, ease: 'power1.out' }, T_CUT + 0.02);
    tl.call(() => void fx.cameraTo(RECOIL, { duration: 0.24, ease: 'expo.out' }), [], T_CUT + 0.02);

    /* ── ...the cut lands ────────────────────────────────────── */
    tl.call(() => {
      flock.blast(center, cutN, cutD);
      fx.sfx('mythic_glass', { volume: 0.45, rate: 0.82 });
      fx.sfx('card_whoosh', { volume: 0.7, rate: 0.72 });
      fx.flash(MAKO, 0.12, 0.3);
      fx.light(center.clone().add(new THREE.Vector3(0, 1.0, 0.8)), { color: MAKO, intensity: 11, duration: 0.8 });
      fx.shake(0.48);
      fx.fov(6);
      fx.hitStop(0.05, 0.08);
      fx.post('saturation', 0.95, 0.35);
      fx.post('chroma', 0, 0.45);
      fx.key({ color: KEY, intensity: 1.25, angle: 0.3, duration: 0.25 });
      fx.haze(MAKO, 0.4, 1.1);
      fx.pedestalKick(10, 1.2);
      fx.pedestalGlow(MAKO, 2.2, 0.1);
      fx.tween(flock.rim, { value: 1.3, duration: 0.6, ease: 'power2.out' });
      fx.tween(cut.w, { value: 2.6, duration: 0.35, ease: 'power2.out' });
      fx.tween(cut.k, { value: 0, duration: 0.32, ease: 'power2.out' });
      // the wound tears open: lens-shaped shockwaves stretched along the cut, not a generic ring
      const tear = fx.shockwave(center, { color: SILVER, radius: 4.6, duration: 0.6, facing: camDir, intensity: 2.6, thickness: 0.035 });
      tear.object.rotateZ(cutAngle);
      tear.object.scale.set(1, 0.3, 1);
      const tear2 = fx.shockwave(center, { color: MAKO, radius: 3.4, duration: 0.5, facing: camDir, intensity: 2.2, thickness: 0.05 });
      tear2.object.rotateZ(cutAngle);
      tear2.object.scale.set(1, 0.16, 1);
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: MAKO, radius: 3.8, duration: 0.65, facing: 'y', intensity: 2.2 });
      // sparks and vapour torn out of the wound, both sides of the line (over the slab itself: sparks only, so
      // no long-lived dark feather or vapour hangs in front of the portrait; the CPU flock covers that zone)
      const p = new THREE.Vector3();
      for (let s = -4.8; s <= 4.81; s += 0.8) {
        p.copy(center).addScaledVector(cutD, s);
        const near = Math.exp(-Math.abs(s) * 0.25);
        const overSlab = Math.abs(s) < 1.0;
        for (const sg of [1, -1] as const) {
          const dir: [number, number, number] = [cutN.x * sg, cutN.y * sg, cutN.z * sg];
          fx.burst({
            count: Math.round(2 + 5 * near),
            at: p,
            spread: 0.05,
            velocity: { dir, cone: 0.4, speed: [2, 5.5] },
            life: [0.2, 0.45],
            size: [0.02, 0.04],
            color: [HOT, SILVER, MAKO],
            drag: 3,
            gravity: 2,
            shape: 'spark',
            stretch: 0.05,
            hot: 0.8,
            intensity: 3,
          });
          if (overSlab) continue;
          fx.burst({
            count: Math.round(2 + 5 * near),
            at: p,
            spread: 0.1,
            velocity: { dir, cone: 0.6, speed: [1.2, 3.6] },
            life: [1.0, 1.7],
            size: [0.05, 0.11],
            endScale: 1,
            color: [...INK],
            gravity: 0.45,
            drag: 2.3,
            shape: 'feather',
            spin: [-9, 9],
            blend: 'alpha',
            intensity: 0.95,
          });
        }
        if (overSlab) continue;
        fx.burst({
          count: 1,
          at: p,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.3] },
          life: [0.6, 0.9],
          size: [0.3, 0.5],
          endScale: 1.7,
          color: MIST,
          shape: 'smoke',
          intensity: 0.35,
        });
      }
      // the cut runs across the whole board: every placed slab jolts in sequence along it
      ctx.tableSlabs.forEach((t) => {
        const k = (t.group.position.x + 8.6) / 17.2;
        fx.jolt(t.group, { height: 0.14, tilt: 0.07, duration: 0.55, delay: k * 0.16 });
      });
    }, [], T_LAND);
    tl.call(() => void fx.cameraTo(FINAL, { duration: 0.6, ease: 'power2.out' }), [], T_LAND + 0.08);

    /* ── eerie green-silver silence ──────────────────────────── */
    tl.call(() => {
      // from here the portrait must read: feathers drifting in front of it dissolve and slide aside
      flock.clearSlab();
      fx.key({ color: KEY, intensity: 0.68, angle: 0.28, duration: 0.4 });
      fx.ambience(0.1, 0.5);
      fx.pedestalGlow(MAKO, 1.6, 0.5);
      ctx.slab.sweep(0.75, 1.5);
      // lifestream motes rising from the pedestal
      fx.stream({
        rate: 26,
        duration: 0.5,
        count: 0,
        at: ctx.pedestalTop,
        ring: { radius: [0.6, 1.4], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.35, 0.8] },
        life: [0.9, 1.4],
        size: [0.012, 0.026],
        color: [MAKO, MIST],
        gravity: -0.2,
        shape: 'ember',
        intensity: 2.2,
      });
    }, [], T_SILENCE);
    tl.call(() => {
      // the mako eye: one cold green glint, gone before the last frames so the face reads clean
      const eye = slabPoint(ctx, -0.02, 0.225, 0.1, new THREE.Vector3());
      fx.burst({ count: 1, at: eye, life: 0.34, size: 0.25, endScale: 0.2, color: MAKO, shape: 'star', intensity: 5, spin: 0.7 });
      fx.burst({ count: 1, at: eye, life: 0.26, size: 0.06, endScale: 0.3, color: HOT, shape: 'dot', intensity: 4 });
    }, [], T_SILENCE + 0.02);
    tl.call(() => {
      // the last feathers linger after the cinematic, then dissolve
      fx.tween(flock.fade, { value: 0, duration: 1.3, ease: 'power1.in' });
    }, [], T_SETTLE);
    tl.set(slab.dim, { value: 0 }, T_SETTLE);
    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default supernovaWing;
