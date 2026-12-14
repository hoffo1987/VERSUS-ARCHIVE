import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  sin,
  exp,
  clamp,
  floor,
  hash,
  luminance,
  mx_noise_float,
  smoothstep,
  step,
  fract,
  mix,
  max,
  sqrt,
  texture,
  instancedBufferAttribute,
} from 'three/tsl';
import type { CameraPose } from '../../engine/CameraRig';
import type { CinematicDef, EntranceContext } from '../types';
import { reveal, enterFrom, settle, slabPoint } from '../choreo';
import { cutscene, SHOT, orbit, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  L'ANGELO DA UN'ALA — Sephiroth (Final Fantasy VII)                 ~6.05 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.5 s for the two speed ramps and the hit-stops)
 *
 *  The grammar: a MEMORY that refuses to stay one. It opens on the most famous image of the game — Sephiroth in
 *  the flames of Nibelheim — and every shot after it is colder, closer and quieter, until a single cut of the
 *  Masamune splits the frame. No focus lines, no shouting: he never raises his voice.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.25  «NIBELHEIM»  Low and wide from the players' side, over the empty pedestal: the back of the vault
 *                is ON FIRE — a curtain of TSL flames (domain-warped fbm, ember-orange to white-gold) with the
 *                black rooftops of Nibelheim, lit windows and the town's water tower cut out against it, embers
 *                drifting at the lens. In the flames stands a towering black SILHOUETTE (the portrait's own alpha
 *                matte: long coat, pauldrons, the hair streaming sideways in the heat), rim-lit by the fire and
 *                walking slowly towards us through heat shimmer — the Nibelheim incident, shot for shot.
 *                At 0.78 two MAKO EYES ignite in the dark face: cat-slit, poison green. A first black feather
 *                drifts across the fire. Caption (Advent Children): «Io non sarò mai un ricordo.»
 *                («I will never be a memory.») — typed while the memory burns.
 *                SFX: vfx_flame (roar, slowed) + mythic_rumble under; rarity_rare pitched up on the eyes.
 *  S2 1.25–1.98  «IL CIELO SI APRE»  Hard cut: the fire is gone. High crane looking down the key light, which
 *                floods the vault pale green-silver from the ceiling (Lifestream light, dust motes, desaturated
 *                room). Black feathers rain (bespoke instanced quills that sway, roll, twist). He is simply THERE:
 *                a shell of feathers bursts open high in the light and the slab — still a dark silhouette —
 *                descends, calm, with a quarter turn; the crane comes down with him.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.98–2.86  «KATAYOKU NO TENSHI»  Low from his right side (viewer's left), looking up: ONE black wing —
 *                70 feathers in three layers — unfurls bone by bone from his shoulder and sheds a fan of loose
 *                feathers on that side only. Fighting-game CUT-IN on the eyes (calibrated on the portrait), mako
 *                slits blazing: «片翼の天使». The first words of the One-Winged Angel chant engrave themselves
 *                above (ESTUANS INTERIUS IRA VEHEMENTI). The wing beats ONCE — a heavy downstroke, the air
 *                shoving every loose feather away — then rises and holds. SFX: mythic_wings (the signature).
 *  S4 2.86–3.50  «MASAMUNE»  The lights sink. Extreme close-up, dutch-rolled so the blade lies level, TRACKING
 *                along the Masamune as it is drawn from his side: the camera chases the unsheathing edge and it
 *                just… keeps… going (the famous impossible length). A specular glint races hilt → point and the
 *                tip twinkles — *shing* — in a SPEED RAMP (0.3×). SFX: mythic_sword_draw, the glint pitched up.
 *  S5 3.50–4.30  «IL TAGLIO»  Hard cut to the wide frontal: the blade flares and becomes ONE immense diagonal
 *                slash across the whole frame. Flash, hit-stop, the world drains to monochrome, the silhouette is
 *                finally lit. A beat of dead silence… then the cut LANDS — SPEED RAMP (0.3×): the wing, sliced
 *                along the line, bursts into feathers that hang in the air on either side of it (the ones caught
 *                on the line are cut in two), lens-shaped shockwaves run along the wound, sparks, every slab on the
 *                board jolts in sequence along the cut. SFX: vfx_slash → mythic_glass + low clash.
 *
 *  III · HERO FRAME
 *  S6 4.30–6.05  Low hero angle rising to the mythic pose. Eerie green-silver calm: feathers drift down (any that
 *                would veil the portrait dissolve aside), Lifestream motes rise from the pedestal, HERO FRAME +
 *                title at 4.42 (pale mako flare along the plaque). One cold mako glint in his eye. settle 5.85.
 *
 *  Source nods: the Nibelheim fire (silhouette in the flames, the water tower, the burning roofs) · the mako
 *  eyes with slit pupils · the single black wing of the One-Winged Angel (片翼の天使) and its chant · the black
 *  feathers of Advent Children and «I will never be a memory» · the absurdly long Masamune and its iaidō draw ·
 *  one clean diagonal cut that slices the whole board.
 */

type FU = THREE.UniformNode<'float', number>;

/* ── palette (bespoke, from the roster's silver / mako) ──────────────────── */
const SILVER = '#C0CCE0';
const MAKO = '#39E07A';
const KEY = '#CFE9D9'; // pale green-silver key light
const HOT = '#F2FFF6';
const MIST = '#9FE6BC';
const EMBER = '#FF8A2A';
const FIRE_KEY = '#FF9A4A';
const INK = ['#060709', '#0B0D11', '#12151A'] as const;

/* ── the Masamune (laid along the cut, cut-centre-relative units) ───────── */
const BLADE_FROM = 0.58; // the hilt: just off the slab's right edge
const BLADE_LEN = 2.3; // ~1.45× the slab's height
const CUT_ANGLE = -0.32; // upper-left → lower-right, about the cut camera's view axis

/* ── camera ──────────────────────────────────────────────────────────────── */
// S1: low from the players' side, over the empty pedestal, at the burning back of the vault
const FIRE_A: CameraPose = { position: [0.95, 1.2, 6.6], target: [0.05, 2.35, -5], fov: 40 };
const FIRE_B: CameraPose = { position: [0.5, 1.3, 5.3], target: [0.0, 2.55, -5], fov: 37 };
// S2: high in the light, coming down with him (the lens stays above the slab: glass reads clean)
const HIGH: CameraPose = { position: [-0.35, 3.95, 5.6], target: [-0.35, 2.6, -0.55], fov: 42 };
const DESCENT: CameraPose = { position: [-0.5, 2.6, 5.2], target: [-0.42, 1.75, -0.55], fov: 41 };
// S5: the cut (everything about the cut is oriented for this lens)
const CUT_CAM: CameraPose = { position: [-0.3, 2.4, 5.35], target: [-0.28, 1.62, -0.55], fov: 44 };
const RECOIL: CameraPose = { position: [-0.15, 2.55, 5.8], target: [-0.15, 1.55, -0.55], fov: 46 };
/** Distance of the tracking lens from the blade (S4). */
const TRACK_D = 1.0;

/* ── portrait calibration (public/assets/portraits/sephiroth.webp, 640 × 768, fractions from top-left) ── */
const IMG_EYE_L: readonly [number, number] = [0.39, 0.145];
const IMG_EYE_R: readonly [number, number] = [0.464, 0.15];
const IMG_EYES: readonly [number, number] = [0.427, 0.148];
/** Mako eye on the slab face (slab-local units). */
const SLAB_EYE: readonly [number, number] = [-0.02, 0.225];

/* ── timing (timeline seconds, prelude excluded) ─────────────────────────── */
const T_EYES_IGNITE = 0.78;
const T_S2 = 1.25;
const T_APPEAR = 1.34;
const T_S3 = 1.98;
const T_WING = 2.04;
const T_CUTIN = 2.12;
const T_BEAT = 2.48; // the downstroke; it bottoms out on T_BREATH
const T_BREATH = 2.59;
const T_S4 = 2.86;
const T_GLINT = 3.27;
const T_SHING = 3.37;
const T_S5 = 3.5;
const T_CUT = 3.55;
const T_LAND = 3.78;
const T_S6 = 4.3;
const T_HERO = 4.42;
const T_EYE = 4.98;
const T_SETTLE = 5.85;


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
  // flight feathers fan out from hanging (secondaries, by the shoulder) to up-and-out (primaries, at the tip)
  const phiAt = (s: number): number => lerp(4.5, 2.8, Math.pow(s, 1.15));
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
    addWing(s, 0, 0.95 + 0.6 * Math.pow(s, 1.2), 0.44, -0.2 - k * 0.002, s * 0.16, 0.55);
  }
  for (let k = 0; k < 22; k++) {
    const s = 0.88 * (k / 21);
    addWing(s, 0.17, 0.42 + 0.4 * s, 0.5, -0.16, 0.04 + s * 0.16, 0.38);
  }
  for (let k = 0; k < 14; k++) {
    const s = 0.72 * (k / 13);
    addWing(s, 0.45, 0.2, 0.55, -0.13, 0.08 + s * 0.14, 0.26);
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
  const stripes = sin(y.mul(38.0).add(ax.mul(14.0)).add(D.z.mul(31.0))).mul(0.5).add(0.5);
  const ink = vec3(0.011, 0.013, 0.016).mul(stripes.mul(0.45).add(0.75));
  // light catches the broad trailing edge; the leading edge only glints (no venetian-blind stripes on the wing)
  const edge = smoothstep(0.72, 0.98, rel).mul(vane).mul(mix(float(0.3), float(1.0), step(0.0, x)));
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
  const time = ctx.fx.vfx.simTime;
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
  // the unsheathing front burns a little hotter (steel catching the light as it leaves the scabbard)
  const front = smoothstep(0.06, 0.0, abs(q.x.sub(draw))).mul(step(draw, 0.995));
  const sheen = sin(q.x.mul(40.0).sub(time.mul(6.0))).mul(0.12).add(0.88); // reflected room crawling on the steel
  const steel = edge.mul(0.7).add(halo.mul(0.18)).mul(sheen);
  mat.colorNode = steelC
    .mul(steel)
    .add(makoC.mul(halo).mul(0.25))
    .add(hotC.mul(shine.add(front.mul(0.6))).mul(edge.mul(4.0).add(halo.mul(1.6))))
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
  const time = ctx.fx.vfx.simTime;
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

/* ──────────────────────────────────────────────────────────────────────────
   NIBELHEIM BURNS — a curtain of fire across the back of the vault: rising
   domain-warped fbm flames (soot → blood red → orange → white-gold), the night
   sky glowing over the town, and the town itself cut out against it — gabled
   roofs with lit windows, the water tower of the square, the Shinra mansion
   and its turret on the hill. One opaque-blended quad, all procedural.
   ────────────────────────────────────────────────────────────────────────── */
const FIRE_W = 26;
const FIRE_H = 11;
const FIRE_BOTTOM = -1.0;
const FIRE_Z = -8;

function createNibelheim(ctx: EntranceContext): { mesh: THREE.Mesh; amp: FU; heat: FU; fade: FU } {
  const { fx } = ctx;
  const amp = uniform(0);
  const heat = uniform(1);
  const fade = uniform(1);
  const t = fx.vfx.simTime;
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
  const px = q.x.sub(0.5).mul(FIRE_W);
  const py = q.y.mul(FIRE_H); // 0 at the bottom edge (world y = FIRE_BOTTOM)

  /* flames */
  const w1 = mx_noise_float(vec3(px.mul(0.35), py.mul(0.3).sub(t.mul(1.2)), t.mul(0.25)));
  const n1 = mx_noise_float(vec3(px.mul(0.62).add(w1.mul(0.9)), py.mul(0.5).sub(t.mul(2.1)), 1.7));
  const n2 = mx_noise_float(vec3(px.mul(1.5).add(n1.mul(0.6)), py.mul(1.15).sub(t.mul(3.4)), 4.3));
  const n3 = mx_noise_float(vec3(px.mul(3.4), py.mul(2.8).sub(t.mul(5.6)), 8.9));
  const turb = n1.mul(0.55).add(n2.mul(0.3)).add(n3.mul(0.15));
  const tongue = mx_noise_float(vec3(px.mul(0.28), t.mul(0.5), 2.9)).mul(0.5).add(0.5);
  const centre = exp(px.mul(px).mul(-0.03)); // tallest behind the figure
  const height = amp.mul(float(2.8).add(tongue.mul(2.6)).add(centre.mul(2.8))).max(0.001);
  const f = clamp(float(1).sub(py.div(height)).add(turb.mul(0.62)), 0, 1);
  const c1 = vec3(0.09, 0.012, 0.004);
  const c2 = vec3(0.62, 0.07, 0.012);
  const c3 = vec3(1.25, 0.36, 0.05);
  const c4 = vec3(1.9, 1.25, 0.55);
  const col = mix(mix(mix(c1, c2, smoothstep(0.04, 0.3, f)), c3, smoothstep(0.3, 0.62, f)), c4, smoothstep(0.68, 0.96, f));
  const fire = col.mul(f.mul(1.3).add(0.22)).mul(heat);
  // the night sky glowing red over a burning town
  const skyK = exp(py.mul(-0.2));
  const sky = vec3(0.3, 0.05, 0.018).mul(skyK).mul(amp).mul(heat);

  /* the town: two rows of gabled houses (the far one hazed red by the fire), chimneys, lit windows */
  const row = (cw: number, off: number, baseH: number, varH: number, seed: number) => {
    const cx = px.div(cw).add(off);
    const cell = floor(cx);
    const fr = fract(cx);
    const h1 = hash(cell.add(seed));
    const h2 = hash(cell.add(seed + 41.0));
    const h3 = hash(cell.add(seed + 83.0));
    const wallH = float(baseH).add(h1.mul(varH));
    const l = h3.mul(0.16).add(0.04);
    const r = float(0.96).sub(h2.mul(0.14));
    const inHouse = step(l, fr).mul(step(fr, r)).mul(step(0.12, h2));
    const mid = l.add(r).mul(0.5);
    const half = r.sub(l).mul(0.5);
    // pitched roof (steep or shallow), a few flat-topped barns
    const pitch = mix(float(0.55).add(h2.mul(1.1)), float(0.06), step(0.86, h1));
    const roofTop = wallH.add(half.sub(abs(fr.sub(mid))).mul(pitch).mul(cw));
    const chimney = step(abs(fr.sub(mid.add(half.mul(0.55)))), 0.035).mul(step(py, wallH.add(half.mul(pitch).mul(cw).mul(0.9)))).mul(step(0.5, h3));
    const house = clamp(step(py, roofTop).mul(inHouse).add(chimney.mul(inHouse)), 0, 1);
    const wy = py.mul(2.1);
    const win = step(abs(fract(fr.mul(3.0)).sub(0.5)), 0.16)
      .mul(step(abs(fract(wy).sub(0.5)), 0.22))
      .mul(step(py, wallH.sub(0.25)))
      .mul(step(0.5, py))
      .mul(step(0.58, hash(cell.mul(7.0).add(floor(wy)).add(floor(fr.mul(3.0)).mul(3.1)))))
      .mul(step(py, roofTop))
      .mul(inHouse);
    const ridge = smoothstep(0.09, 0.0, abs(py.sub(roofTop))).mul(inHouse);
    return { house, win, ridge, cell };
  };
  const far = row(1.3, 0.61, 2.15, 0.85, 23.0);
  const near = row(1.95, 0.37, 1.35, 0.85, 11.0);
  const tx = abs(px.sub(3.3)); // the water tower of the town square
  const square = step(0.95, tx); // no house in front of it
  const tank = step(tx, 0.62).mul(step(3.5, py)).mul(step(py, 4.4));
  const cap = step(py, float(4.4).add(float(0.7).sub(tx).mul(0.8))).mul(step(4.4, py)).mul(step(tx, 0.7));
  const legs = step(abs(tx.sub(0.5)), 0.055).mul(step(py, 3.55));
  const brace = step(abs(py.sub(float(1.2).add(tx.mul(2.6)))), 0.05).mul(step(tx, 0.5)).mul(step(py, 3.5));
  const mxp = px.add(6.6); // the Shinra mansion on the hill, and its turret
  const mansion = step(abs(mxp), 2.1).mul(step(py, float(3.0).add(float(2.1).sub(abs(mxp)).mul(0.52))));
  const tur = abs(mxp.sub(1.25));
  const turret = step(tur, 0.34).mul(step(py, float(4.6).add(float(0.34).sub(tur).mul(3.4))));
  const nearM = clamp(near.house.mul(square).add(tank).add(cap).add(legs).add(brace), 0, 1);
  const farM = clamp(far.house.add(mansion).add(turret), 0, 1).mul(float(1).sub(nearM));
  const town = clamp(nearM.add(farM), 0, 1);
  const mansionWin = step(abs(fract(mxp.mul(1.6)).sub(0.5)), 0.16)
    .mul(step(abs(fract(py.mul(1.7)).sub(0.5)), 0.2))
    .mul(step(0.7, py))
    .mul(step(py, 2.6))
    .mul(step(abs(mxp), 1.8));
  const flick = sin(t.mul(23.0).add(near.cell.mul(3.7))).mul(0.25).add(0.75);
  const flick2 = sin(t.mul(19.0).add(far.cell.mul(5.1))).mul(0.3).add(0.7);
  const winGlow = near.win.mul(square).mul(flick).add(far.win.add(mansionWin).mul(farM).mul(flick2).mul(0.7));
  // fire light catching the ridges from behind
  const ridge = near.ridge.mul(square).add(far.ridge.mul(0.6)).mul(float(1).sub(town)).min(1.0);
  const lick = smoothstep(0.6, 0.92, f).mul(0.7); // the hottest flames lick over the roofs
  const shade = mix(vec3(0.075, 0.016, 0.008), vec3(0.01, 0.005, 0.004), nearM); // the far row hazed red
  const roofCol = shade.add(vec3(1.3, 0.55, 0.14).mul(winGlow).mul(heat));
  const base = fire.add(sky);
  const outCol = mix(base, roofCol, town.mul(float(1).sub(lick))).add(vec3(1.2, 0.45, 0.1).mul(ridge).mul(heat).mul(0.9));
  const ex = smoothstep(0.0, 0.16, q.x).mul(smoothstep(1.0, 0.84, q.x));
  const top = smoothstep(1.0, 0.6, q.y);
  mat.colorNode = outCol;
  mat.opacityNode = clamp(f.mul(2.4).add(town).add(skyK.mul(0.9)), 0, 1).mul(ex).mul(top).mul(amp.mul(3.0).min(1.0)).mul(fade);

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(FIRE_W, FIRE_H), mat);
  mesh.position.set(0, FIRE_BOTTOM + FIRE_H / 2, FIRE_Z);
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp, heat, fade };
}

/* ──────────────────────────────────────────────────────────────────────────
   THE MAN IN THE FLAMES — the portrait's own alpha matte as a black, rim-lit
   silhouette (coat, pauldrons, the hair streaming sideways in the heat: semi-
   transparent strands glow like threads of fire), heat shimmer, a dissolve
   that burns in from the flames, and two cat-slit MAKO EYES that ignite.
   ────────────────────────────────────────────────────────────────────────── */
const SIL_H = 5.7;

function createSilhouette(
  ctx: EntranceContext,
  tex: THREE.Texture,
): { mesh: THREE.Mesh; reveal: FU; eyes: FU; rim: FU; warp: FU; fade: FU; width: number; height: number } {
  const { fx } = ctx;
  const img = tex.image as { width?: number; height?: number } | undefined;
  const aspect = img?.width && img?.height ? img.width / img.height : 640 / 768;
  const height = SIL_H;
  const width = height * aspect;
  const revealU = uniform(0);
  const eyes = uniform(0);
  const rim = uniform(1);
  const warp = uniform(1);
  const fade = uniform(1);
  const fireC = uniform(new THREE.Color(EMBER));
  const makoC = uniform(new THREE.Color(MAKO));
  const t = fx.vfx.simTime;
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
  // heat shimmer: two travelling sines, stronger towards the bottom (closer to the fire)
  const shimmer = vec2(
    sin(q.y.mul(46.0).add(t.mul(8.0))).mul(0.0032).add(sin(q.y.mul(13.0).sub(t.mul(5.0))).mul(0.0028)),
    sin(q.x.mul(31.0).sub(t.mul(6.0))).mul(0.0015),
  ).mul(warp.mul(float(1.4).sub(q.y)));
  const s = q.add(shimmer);
  const px = texture(tex, s);
  const a = px.a;
  const d = 0.011;
  const ab = texture(tex, s.add(vec2(d, 0)))
    .a.add(texture(tex, s.sub(vec2(d, 0))).a)
    .add(texture(tex, s.add(vec2(0, d * 0.85))).a)
    .add(texture(tex, s.sub(vec2(0, d * 0.85))).a)
    .mul(0.25);
  const rimM = clamp(a.sub(ab).mul(2.8), 0, 1);
  const strand = a.mul(float(1).sub(a)).mul(4.0); // semi-transparent hair: threads of fire
  const lum = luminance(px.rgb);
  // materialise out of the heat: a noisy dissolve with a burning edge
  const n = mx_noise_float(vec3(s.x.mul(9.0), s.y.mul(11.0), 1.3)).mul(0.5).add(0.5);
  const thr = n.mul(0.6);
  const vis = smoothstep(thr, thr.add(0.22), revealU);
  const burn = smoothstep(0.09, 0.0, abs(revealU.sub(thr).sub(0.1))).mul(step(revealU, 0.995));
  // mako eyes: narrow glowing ellipses with a hot core
  const eye = (cx: number, cy: number) => {
    const dx = s.x.sub(cx);
    const dy = s.y.sub(1 - cy);
    const glow = exp(dx.mul(dx).mul(-1 / (2 * 0.013 * 0.013)).add(dy.mul(dy).mul(-1 / (2 * 0.0052 * 0.0052))));
    const core = exp(dx.mul(dx).mul(-1 / (2 * 0.0045 * 0.0045)).add(dy.mul(dy).mul(-1 / (2 * 0.0026 * 0.0026))));
    return glow.mul(0.9).add(core.mul(2.4));
  };
  const eyeGlow = eye(IMG_EYE_L[0], IMG_EYE_L[1]).add(eye(IMG_EYE_R[0], IMG_EYE_R[1])).mul(eyes);
  const bottom = smoothstep(0.0, 0.12, s.y);
  const body = vec3(0.01, 0.007, 0.007).add(fireC.mul(lum.mul(lum)).mul(0.16));
  mat.colorNode = body
    .add(fireC.mul(rimM.add(strand.mul(0.55))).mul(rim).mul(2.3))
    .add(fireC.mul(burn).mul(3.0))
    .add(makoC.mul(eyeGlow).mul(3.2));
  mat.opacityNode = clamp(a.mul(vis).mul(bottom).add(eyeGlow.mul(0.4)).add(burn.mul(a)), 0, 1).mul(fade);

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, reveal: revealU, eyes, rim, warp, fade, width, height };
}

const supernovaWing: CinematicDef = {
  id: 'supernova-wing',
  title: "L'ANGELO DA UN'ALA",
  subtitle: 'Sephiroth — non sarò mai un ricordo',
  owner: 'sephiroth',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const flock = createFlock(ctx);
    const cut = createCutLine(ctx);
    const blade = createMasamune(ctx);
    const town = createNibelheim(ctx);
    const man = createSilhouette(ctx, c.portrait.texture);
    fx.add(cut.mesh);
    fx.add(blade.mesh);
    fx.add(town.mesh);
    fx.add(man.mesh);

    const top = rest.position.clone().add(new THREE.Vector3(0, 1.55, 0.1));
    const center = rest.position.clone().add(new THREE.Vector3(0, 0.05, 0.34));
    const shoulder = rest.position.clone().add(new THREE.Vector3(-0.55, 0.45, -0.2));
    const wingMid = rest.position.clone().add(new THREE.Vector3(-1.2, 0.65, -0.2));
    const gustDir = new THREE.Vector3(-0.55, -0.75, 0.35).normalize(); // the downstroke pushes down, out, at us

    /* ── the geometry of the cut, fixed for the S5 lens (shared by blade, hairline, slash, track) ── */
    const cutEye = new THREE.Vector3(...CUT_CAM.position);
    const camDir = cutEye.clone().sub(center).normalize();
    cut.mesh.position.copy(center);
    cut.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), camDir);
    cut.mesh.rotateZ(CUT_ANGLE);
    const cutD = new THREE.Vector3(1, 0, 0).applyQuaternion(cut.mesh.quaternion);
    const cutN = new THREE.Vector3(0, 1, 0).applyQuaternion(cut.mesh.quaternion);
    blade.mesh.quaternion.copy(cut.mesh.quaternion);
    blade.mesh.position.copy(center).addScaledVector(cutD, BLADE_FROM);
    const bladeTip = center.clone().addScaledVector(cutD, BLADE_FROM + BLADE_LEN);
    // S4 tracks along the blade from the S5 viewing direction, rolled so the blade lies level in frame
    // (seen from a hair below the blade's line, so the background is the dark vault, never the table top)
    const trackDir = new THREE.Vector3(camDir.x, -0.15, camDir.z).normalize();
    const fwd = trackDir.clone().negate();
    const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();
    const upv = new THREE.Vector3().crossVectors(right, fwd);
    const levelRoll = Math.atan2(cutD.dot(upv), cutD.dot(right));
    const trackPose = (s: number, dist = TRACK_D, fov = 30): CameraPose => {
      const p = center.clone().addScaledVector(cutD, s);
      const e = p.clone().addScaledVector(trackDir, dist);
      return { position: [e.x, e.y, e.z], target: [p.x, p.y, p.z], fov };
    };

    // the silhouette: dim the portrait until the blade lights it (restored on skip too)
    fx.onDispose(() => {
      gsap.killTweensOf(slab.dim);
      slab.dim.value = 0;
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.86, key: 0.25, duration: 0.3 });

    // S1 — NIBELHEIM: the back of the vault burns, a man walks out of the flames
    c.shot(0, FIRE_A, { to: FIRE_B, hold: T_S2, ease: 'sine.inOut', roll: -0.03, rollTo: 0.01 });
    c.caption(0.3, { speaker: 'Sephiroth', line: 'Io non sarò mai un ricordo.', original: 'I will never be a memory.', cps: 30, hold: 0.62 });
    // he faces the S1 lens (yaw only: he stands upright in the fire)
    man.mesh.position.set(0.15, -0.65 + SIL_H / 2, -6.9);
    man.mesh.lookAt(FIRE_B.position[0], man.mesh.position.y, FIRE_B.position[2]);
    tl.set([town.mesh, man.mesh], { visible: true }, 0);
    tl.fromTo(town.amp, { value: 0.25 }, { value: 1, duration: 0.55, ease: 'power2.out', immediateRender: false }, 0);
    tl.fromTo(man.reveal, { value: 0 }, { value: 1, duration: 0.7, ease: 'sine.inOut', immediateRender: false }, 0.12);
    // the walk: slow, inevitable, a faint stride bob
    tl.fromTo(man.mesh.position, { z: -6.9 }, { z: -5.5, duration: T_S2, ease: 'none', immediateRender: false }, 0);
    tl.to(man.mesh.position, { y: `+=${0.05}`, duration: 0.31, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0);
    tl.fromTo(man.warp, { value: 1.6 }, { value: 0.7, duration: T_S2, ease: 'power1.out', immediateRender: false }, 0);
    let embers: (() => void) | null = null;
    let embersNear: (() => void) | null = null;
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.5, rate: 0.62 });
      fx.sfx('mythic_rumble', { volume: 0.32, rate: 0.72 });
      fx.key({ color: FIRE_KEY, intensity: 0.4, angle: 0.3, duration: 0.3 });
      fx.post('saturation', 1.08, 0.4);
      fx.post('bloomStrength', 0.85, 0.4);
      fx.haze(EMBER, 0.85, 1.4);
      fx.edgeGlow('#5A1404', 0.3, 0.5);
      // the glow of the fire on the room: backs of the slabs, the pedestal, the table edge
      fx.light([0, 2.2, -3.4], { color: EMBER, intensity: 11, distance: 12, attack: 0.35, duration: 0.95, ease: 'power1.in' });
      embers = fx.stream({
        rate: 90,
        duration: T_S2 - 0.15,
        count: 0,
        at: [0, 0.4, -6.2],
        spread: [7.5, 0.7, 1.4],
        velocity: { dir: [0, 1, 0], cone: 0.55, speed: [0.9, 2.2], swirl: [0.2, 0.8] },
        life: [0.7, 1.1],
        size: [0.02, 0.05],
        endScale: 0.4,
        color: [EMBER, '#FFC56A', '#FF5A1A'],
        gravity: -0.4,
        drag: 0.5,
        shape: 'ember',
        intensity: 2.6,
      });
      embersNear = fx.stream({
        rate: 16,
        duration: T_S2 - 0.2,
        count: 0,
        at: [0.6, 0.8, 1.6],
        spread: [2.8, 0.6, 1.4],
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.3, 0.9], swirl: [0.3, 1.0] },
        life: [0.6, 0.95],
        size: [0.012, 0.028],
        endScale: 0.3,
        color: [EMBER, '#FFD08A'],
        gravity: -0.3,
        drag: 0.6,
        shape: 'ember',
        intensity: 2.4,
      });
    }, [], 0);
    // the first black feather drifts across the fire
    tl.call(() => flock.setStream(4), [], 0.55);

    // the mako eyes ignite in the dark face
    tl.fromTo(man.eyes, { value: 0 }, { value: 1, duration: 0.07, ease: 'power2.out', immediateRender: false }, T_EYES_IGNITE);
    tl.to(man.eyes, { value: 0.75, duration: 0.25, ease: 'sine.inOut' }, T_EYES_IGNITE + 0.07);
    const eyeW = new THREE.Vector3();
    tl.call(() => {
      man.mesh.updateMatrixWorld();
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        eyeW.set((ex - 0.5) * man.width, (0.5 - ey) * man.height, 0.05);
        man.mesh.localToWorld(eyeW);
        fx.burst({ count: 1, at: eyeW, life: 0.32, size: 0.42, endScale: 0.25, color: MAKO, shape: 'star', intensity: 4, spin: 0.8 });
      }
      fx.sfx('rarity_rare', { volume: 0.32, rate: 1.45 });
    }, [], T_EYES_IGNITE);

    /* S2 — the sky opens: the memory is gone, cold green-silver light floods from the ceiling */
    c.shot(T_S2, HIGH, { to: DESCENT, hold: T_S3 - T_S2 + 0.05, ease: 'sine.inOut' });
    tl.call(() => {
      embers?.();
      embersNear?.();
      town.mesh.visible = false;
      man.mesh.visible = false;
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.5 });
      fx.key({ color: KEY, intensity: 2.5, angle: 0.38, duration: 0.4 });
      fx.ambience(0.11, 0.5);
      fx.post('exposure', 0.95, 0.3);
      fx.post('saturation', 0.7, 0.3);
      fx.post('bloomStrength', 0.78, 0.4);
      fx.edgeGlow(KEY, 0.12, 0.4);
      fx.haze(KEY, 0.9, 2.0);
      fx.pedestalGlow(MAKO, 1.8, 0.5);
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
    }, [], T_S2);

    /* he is simply there */
    tl.set(slab.dim, { value: 0.9 }, T_APPEAR - 0.01);
    reveal(ctx, tl, T_APPEAR);
    enterFrom(ctx, tl, T_APPEAR, { offset: [0, 1.55, 0.1], rot: [0.06, -0.55, 0.05], duration: 0.74, ease: 'sine.inOut', rotEase: 'power2.out' });
    tl.call(() => {
      fx.key({ intensity: 1.35, duration: 0.45 });
      fx.sfx('vfx_stealth', { volume: 0.45, rate: 0.8 });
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

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — KATAYOKU NO TENSHI: low from his right side (viewer's left), looking up as the wing unfurls
    c.shot(T_S3, orbit({ target: [-1.25, 2.5, -0.55], yaw: -13, pitch: 3, dist: 5.6, fov: 44 }), {
      to: orbit({ target: [-1.2, 2.55, -0.55], yaw: -7, pitch: 4, dist: 5.0, fov: 44 }),
      hold: T_S4 - T_S3,
      roll: 0.05,
      rollTo: 0.02,
    });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_wings', { volume: 1 });
      flock.openWing();
      fx.tween(flock.rim, { value: 1.35, duration: 0.3, ease: 'power2.out' });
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
    // the chant of the One-Winged Angel engraves itself above
    c.stamp(T_WING + 0.08, {
      text: 'ESTUANS INTERIUS · IRA VEHEMENTI',
      font: 'serif',
      x: 0.5,
      y: 0.205,
      size: 0.03,
      color: '#CFE9D9',
      enter: 'wipe',
      hold: 0.5,
      out: 0.22,
      letterSpacing: '0.38em',
    });

    // the fighting-game cut-in: the mako eyes
    const eyesBand = c.cutIn(T_CUTIN, {
      focus: IMG_EYES,
      zoom: 0.118,
      from: 'left',
      y: 0.71,
      height: 0.21,
      slant: 5,
      window: 0.44,
      windowX: 0.37,
      labelSide: 'right',
      label: '片翼の天使',
      labelFont: 'cjk',
      sublabel: "katayoku no tenshi · l'angelo da un'ala",
      colorA: '#0A110D',
      colorB: MAKO,
      in: 0.1,
      hold: 0.36,
      out: 0.1,
      seed: 7,
    });
    {
      // cat-slit mako eyes composited on the exact eyes of the art (inside the art layer: they follow its zoom)
      const g = eyesBand.geom;
      const parts: HTMLDivElement[] = [];
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = eyesBand.toWindow(ex, ey);
        const w = g.imgW * 0.034;
        const h = g.imgH * 0.012;
        const glow = document.createElement('div');
        Object.assign(glow.style, {
          position: 'absolute',
          left: `${p.x - w / 2}px`,
          top: `${p.y - h / 2}px`,
          width: `${w}px`,
          height: `${h}px`,
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, #EFFFF4 0%, #8DFFBD 18%, rgba(57,224,122,0.75) 42%, rgba(57,224,122,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        });
        const slit = document.createElement('div');
        Object.assign(slit.style, {
          position: 'absolute',
          left: `${p.x - Math.max(1, w * 0.035)}px`,
          top: `${p.y - h * 0.4}px`,
          width: `${Math.max(2, w * 0.07)}px`,
          height: `${h * 0.8}px`,
          borderRadius: '50%',
          background: 'rgba(2,18,8,0.92)',
          opacity: '0',
        });
        eyesBand.art.appendChild(glow);
        eyesBand.art.appendChild(slit);
        parts.push(glow, slit);
      }
      const tOn = T_CUTIN + 0.14;
      tl.fromTo(parts, { opacity: 0 }, { opacity: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(parts, { opacity: 0.7, duration: 0.2, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.08);
    }
    tl.call(() => fx.sfx('vfx_shadow', { volume: 0.4, rate: 0.72 }), [], T_CUTIN + 0.02);
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.26, rate: 1.55 }), [], T_CUTIN + 0.15);

    /* the One-Winged Angel beats once */
    tl.to(flock.wingCtl, { raise: -0.32, duration: 0.11, ease: 'power2.in' }, T_BEAT);
    tl.call(() => void fx.sfx('card_whoosh', { volume: 0.6, rate: 0.55 }), [], T_BEAT + 0.02);
    tl.to(flock.wingCtl, { raise: 0.16, duration: 0.26, ease: 'power2.out' }, T_BREATH);
    tl.call(() => {
      // bottom of the downstroke: the air it moves shoves every loose feather down and away
      flock.gust(wingMid, gustDir, 2.6);
      fx.shock(wingMid, { strength: 0.012, duration: 0.45, radius: 0.55 });
      fx.shake(0.08);
      fx.haze(SILVER, 0.45, 0.6);
      flock.rim.value = 2.1;
      fx.tween(flock.rim, { value: 0.9, duration: 0.3, ease: 'power2.out' });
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
    }, [], T_BREATH);

    // S4 — MASAMUNE: the lights sink; tracking along the blade as it leaves the scabbard… and keeps going
    const TRACK_DUR = 0.46;
    c.shot(T_S4, trackPose(BLADE_FROM - 0.32), {
      to: trackPose(BLADE_FROM + BLADE_LEN - 0.32),
      hold: TRACK_DUR,
      ease: 'power1.inOut',
      roll: levelRoll,
    });
    tl.call(() => {
      fx.key({ intensity: 0.42, angle: 0.24, duration: 0.25 });
      fx.ambience(0.05, 0.3);
      fx.post('saturation', 0.62, 0.3);
      fx.sfx('mythic_sword_draw', { volume: 0.9 });
      flock.setStream(0);
      flock.rim.value = 0.55;
      blade.mesh.visible = true;
      blade.k.value = 1;
      blade.draw.value = 0;
      cut.mesh.visible = true;
      cut.w.value = 0.3;
    }, [], T_S4);
    // camera and unsheathing edge share the same ease: the front stays a third of a frame ahead of the lens
    tl.fromTo(blade.draw, { value: 0 }, { value: 1, duration: TRACK_DUR, ease: 'power1.inOut', immediateRender: false }, T_S4);
    // the glint runs down the blade and off its point — *shing* — in slow motion
    tl.fromTo(blade.glint, { value: -0.1 }, { value: 1.06, duration: T_SHING - T_GLINT, ease: 'power1.in', immediateRender: false }, T_GLINT);
    c.ramp(T_SHING - 0.03, 0.3, { in: 0.04, hold: 0.12, out: 0.08 });
    tl.call(() => {
      // a twinkle, not a sunburst: the lens is ~1 unit from the point (0.14 ≈ a quarter of the frame height)
      fx.burst({ count: 1, at: bladeTip, life: 0.26, size: 0.14, endScale: 0.15, color: HOT, shape: 'star', intensity: 4, spin: 1.4 });
      fx.burst({ count: 1, at: bladeTip, life: 0.2, size: 0.05, endScale: 0.4, color: MAKO, shape: 'dot', intensity: 2.5 });
      fx.sfx('rarity_rare', { volume: 0.34, rate: 1.6 });
    }, [], T_SHING);
    // ...and keeps going: a hairline pre-traces the cut across the whole frame
    tl.fromTo(cut.k, { value: 0 }, { value: 0.16, duration: 0.08, ease: 'power1.in', immediateRender: false }, T_SHING - 0.02);

    // S5 — THE CUT: wide and frontal; the blade flares and becomes one immense diagonal
    c.shot(T_S5, CUT_CAM, { roll: 0, rollTo: 0, hold: 0.1 });
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 1 });
      fx.slash(center, { angle: CUT_ANGLE, facing: camDir, length: 14, width: 0.055, color: MAKO, duration: 0.34, intensity: 4.2 });
      fx.slash(center, { angle: CUT_ANGLE, facing: camDir, length: 12, width: 0.03, color: SILVER, duration: 0.3, intensity: 3.5, delay: 0.02 });
      cut.k.value = 1;
      cut.w.value = 0.55;
      // the blade flares and is gone: it has become the cut
      blade.k.value = 2.2;
      fx.tween(blade.k, { value: 0, duration: 0.14, ease: 'power2.out' });
      fx.flash('#EFFFF4', 0.36, 0.09);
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

    /* ...the cut lands: slow motion as the wing bursts into feathers */
    c.move(T_LAND + 0.02, RECOIL, 0.5, 'expo.out');
    c.ramp(T_LAND + 0.01, 0.3, { in: 0.05, hold: 0.32, out: 0.3 });
    tl.call(() => {
      flock.blast(center, cutN, cutD);
      fx.sfx('mythic_glass', { volume: 0.45, rate: 0.82 });
      fx.sfx('clash_hit', { volume: 0.4, rate: 0.62 });
      fx.sfx('card_whoosh', { volume: 0.6, rate: 0.62 });
      fx.flash(MAKO, 0.07, 0.25);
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
      tear.object.rotateZ(CUT_ANGLE);
      tear.object.scale.set(1, 0.3, 1);
      const tear2 = fx.shockwave(center, { color: MAKO, radius: 3.4, duration: 0.5, facing: camDir, intensity: 2.2, thickness: 0.05 });
      tear2.object.rotateZ(CUT_ANGLE);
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
      ctx.tableSlabs.forEach((s) => {
        const k = (s.group.position.x + 8.6) / 17.2;
        fx.jolt(s.group, { height: 0.14, tilt: 0.07, duration: 0.55, delay: k * 0.16 });
      });
    }, [], T_LAND);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — low hero angle, rising to the mythic pose through the falling feathers
    c.shot(T_S6, SHOT.hero({ yaw: 13, pitch: -8, dist: 4.0, fov: 46 }), {
      to: SHOT.hero({ yaw: 6, pitch: -5, dist: 3.55, fov: 44 }),
      hold: 0.42,
      ease: 'power2.out',
      roll: 0.05,
      rollTo: 0,
    });
    c.move(T_S6 + 0.42, SHOT.mythic(), T_SETTLE - T_S6 - 0.36, 'power2.inOut');
    tl.call(() => {
      // from here the portrait must read: feathers drifting in front of it dissolve and slide aside
      flock.clearSlab();
      flock.setStream(7); // the last black feathers keep falling through the hero frame
      flock.populate(12);
      fx.key({ color: KEY, intensity: 0.9, angle: 0.28, duration: 0.3 });
      fx.ambience(0.14, 0.5);
      fx.pedestalGlow(MAKO, 1.6, 0.5);
      // lifestream motes rising from the pedestal
      fx.stream({
        rate: 26,
        duration: 0.7,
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
    }, [], T_S6);
    // saturated mako for the edge glow: a pale tint here washed the whole hero frame out to beige
    c.heroFrame(T_HERO, { color: MAKO, flare: false });
    c.flare(T_HERO, slabPoint(ctx, 0, 0.84, 0.12, new THREE.Vector3()), { color: '#DFFFF0', width: 7, height: 0.45, in: 0.05, out: 0.9, peak: 0.85 });
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.3, rate: 0.85 }), [], T_HERO);
    tl.call(() => {
      // the mako eye: one cold green glint, gone before the last frames so the face reads clean
      const eye = portraitPoint(ctx, SLAB_EYE[0], SLAB_EYE[1], 0.1, new THREE.Vector3());
      fx.burst({ count: 1, at: eye, life: 0.34, size: 0.25, endScale: 0.2, color: MAKO, shape: 'star', intensity: 5, spin: 0.7 });
      fx.burst({ count: 1, at: eye, life: 0.26, size: 0.06, endScale: 0.3, color: HOT, shape: 'dot', intensity: 4 });
      fx.sfx('rarity_rare', { volume: 0.22, rate: 1.4 });
    }, [], T_EYE);
    tl.call(() => {
      // the last feathers linger after the cinematic, then dissolve
      flock.setStream(0);
      fx.tween(flock.fade, { value: 0, duration: 1.3, ease: 'power1.in' });
    }, [], T_SETTLE);
    tl.set(slab.dim, { value: 0 }, T_SETTLE);
    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default supernovaWing;
