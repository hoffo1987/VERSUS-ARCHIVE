import * as THREE from 'three/webgpu';
import { float, vec3, uv, uniform, color, abs, exp, fract, smoothstep, step, attribute, mx_noise_float } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';

/**
 * ESAGONO DEL CAOS — Scarlet Witch (Marvel). ~2.5 s (+0.45 s director prelude).
 *
 * 0.00  Chaos stirs. Seven crimson wisps (soft glowing filaments with ember heads) coil up
 *       around the pedestal in rising helices while crimson motes swirl at its foot.
 *       The vault's lights stutter like a failing bulb and tint crimson, the image wobbles
 *       (live chromatic aberration), and a double hex sigil traces itself on the pedestal disc.
 *       The camera starts a slow lateral arc so the coming lattice reads in depth.
 * 0.40  The weave (signature SFX). Each wisp whips outwards and BECOMES a hexagon: it strikes
 *       the hexagon's first vertex and rides its pen tip round the perimeter while the trail
 *       drains into the line. Twenty hexagon outlines ignite around the pedestal, each
 *       tracing its own perimeter with a white-hot pen tip, tumbling at different sizes, then
 *       spiralling inwards and snapping edge-to-edge into a hex-lattice shell (the hexagonal
 *       faces of a truncated icosahedron) that knits itself bottom-up around a still-dark slab.
 *       Every lock clicks with sparks running along that hexagon's edges. Three huge hex
 *       sigils rotate behind it all; the other cards on the table twitch in their slots.
 * 1.34  Sealed: a harmonic latch, a ripple of heat climbs the shell, sparks race the edges.
 * 1.42  The shell inhales (anticipation) while the camera slams in…
 * 1.52  …and the lattice CLAMPS onto the slab: every hexagon flattens into a 4×5 honeycomb
 *       seal pressed over the card's glass, the giant sigils shrink into a spinning frame.
 * 1.64  "No more." The room goes black for a breath: only the glowing honeycomb seal and
 *       its leaking sparks remain.
 * 1.74  Reality snaps back: the seal bursts into hexagon shrapnel, hex-shaped shockwaves
 *       and a cloud of red motes; chroma spike then clean, lights back, the slab pops into
 *       full colour and the table cards jump.
 * 1.96  One hexagon changes its mind: parked beside the card it blinks, creeps back towards
 *       the glass, hesitates, blinks again… recoils and pops.
 * 2.30  Settle at rest.
 */

type FU = THREE.UniformNode<'float', number>;

/* ── palette (crimson / pink only) ───────────────────────────────────────── */
const CRIMSON = '#C8102E';
const ROSE = '#FF2E5C';
const PINK = '#FF6FA3';
const HOT = '#FFD2DF';
const KEY_RED = '#E8264A';
const WISP_COLS = [CRIMSON, ROSE, CRIMSON, PINK, CRIMSON, ROSE, CRIMSON] as const;
const N_WISP = WISP_COLS.length;
/** Samples per wisp filament; its history is a pure function of time (frame-rate independent). */
const WISP_PTS = 40;
/** Seconds of history drawn behind each wisp head. */
const WISP_SEC = 0.3;
/** Filament quad half-width (the glowing core is ~1/3 of it, the rest is a soft halo). */
const WISP_HW = 0.1;
/** Seconds a wisp spends whipping from its helix into its hexagon's first vertex. */
const STEER = 0.3;
/** Seconds the filament takes to drain into the hexagon once it has struck it. */
const ABSORB = 0.24;

/* ── beats (timeline seconds) ────────────────────────────────────────────── */
const T_SIGIL = 0.06;
const T_WEAVE = 0.4;
const STAGGER = 0.34;
const TRACE = 0.2;
const HOVER = 0.22;
const FLY = 0.32;
const T_SEALED = 1.34;
const T_BREATH = 1.42;
const T_IMPLODE = 1.52;
const T_CLAMP = 1.64;
const T_BURST = 1.74;
const BURST_LIFE = 0.5;
/** Stray hexagon: blinks, creeps back, hesitates, recoils, pops. */
const T_BLINK1 = 1.98;
const T_CREEP = 2.02;
const T_HESIT = 2.1;
const T_BLINK2 = 2.16;
const T_RECOIL = 2.18;
const T_POP = 2.24;
const POP_DUR = 0.1;
const END = 2.5;

/* ── lattice layout ──────────────────────────────────────────────────────── */
const N_SHELL = 20;
const I_FLOOR = 20;
const I_BIG = 22;
const N_HEX = 25;
/** Distance of the lattice faces from the slab centre. */
const SHELL_D = 1.12;
/** Visual shrink of each lattice hexagon (leaves a hairline gap between neighbours). */
const GAP = 0.9;
/** Honeycomb seal: circumradius of a cell on the card face. */
const SEAL_R = 0.175;
const SEAL_SIZE = SEAL_R * 0.92;
/** Ring quad half-width as a fraction of the circumradius (core + halo live inside it). */
const HALO = 0.2;

const BIG_SIZE = [1.6, 2.05, 2.5] as const;
const BIG_CLAMP = [0.66, 0.78, 0.9] as const;
const BIG_TX = [0.2, -0.24, 0.32] as const;
const BIG_TY = [0.45, -0.38, 0.12] as const;
const BIG_TH0 = [0.2, 0.9, 0.5] as const;
const BIG_W = [0.55, -0.8, 0.35] as const;
/** Post-burst hex shockwaves: final circumradius and life. */
const BIG_OUT = [1.35, 1.55, 1.75] as const;
const BIG_LIFE = 0.38;

/** Stuttering vault lights: [time, ambience, key intensity]. */
const FLICKER: readonly (readonly [number, number, number])[] = [
  [0.0, 0.3, 0.95],
  [0.06, 0.05, 0.2],
  [0.11, 0.26, 1.0],
  [0.19, 0.03, 0.15],
  [0.25, 0.2, 0.85],
  [0.38, 0.1, 0.7],
  [0.8, 0.02, 0.15],
  [0.85, 0.12, 0.75],
  [1.1, 0.03, 0.2],
  [1.14, 0.1, 0.7],
];

const DRIFT: CameraPose = { position: [0.95, 2.05, 4.35], target: [0, 1.4, -0.55], fov: 44 };
/** Low enough that the honeycomb seal sits below the HUD title card. */
const PUSH: CameraPose = { position: [0.22, 2.02, 3.4], target: [0, 1.57, -0.55], fov: 40 };
const BLOWN: CameraPose = { position: [0, 1.8, 4.85], target: [0, 1.46, -0.55], fov: 43 };

const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);
const FLOOR_Q = new THREE.Quaternion().setFromAxisAngle(AX_X, -Math.PI / 2);

/* ── tiny maths (allocation-free) ────────────────────────────────────────── */
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2;
const easeOutBack = (t: number, s: number): number => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const easeOutExpo = (t: number): number => (t >= 1 ? 1 : 1 - 2 ** (-10 * t));
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Shell "inhale" before the clamp. */
const breath = (T: number): number => (T <= T_BREATH ? 1 : 1 + 0.07 * easeOutCubic(clamp01((T - T_BREATH) / (T_IMPLODE - T_BREATH))));

const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
/** Orientation of the lattice frame: a tilted, spinning globe that whips round before the clamp. */
function shellQuat(T: number, out: THREE.Quaternion): THREE.Quaternion {
  const spin = 0.85 * T + (T > T_BREATH ? 5 * (T - T_BREATH) ** 2 : 0);
  _qa.setFromAxisAngle(AX_X, 0.3 + 0.07 * Math.sin(1.9 * T));
  _qb.setFromAxisAngle(AX_Y, spin);
  return out.multiplyQuaternions(_qa, _qb);
}

/**
 * Hexagon outline as a flat ring of 6 mitred quads (circumradius 1 at the line centre).
 * uv.x = position along the perimeter (0..1), uv.y = across the line (0 inner, 1 outer).
 */
function hexRingGeometry(halfWidth: number): THREE.BufferGeometry {
  const k = halfWidth / Math.cos(Math.PI / 6);
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let s = 0; s < 6; s++) {
    const a0 = (s / 6) * Math.PI * 2;
    const a1 = ((s + 1) / 6) * Math.PI * 2;
    const c0x = Math.cos(a0);
    const c0y = Math.sin(a0);
    const c1x = Math.cos(a1);
    const c1y = Math.sin(a1);
    const b = s * 4;
    pos.push(c0x * (1 - k), c0y * (1 - k), 0, c0x * (1 + k), c0y * (1 + k), 0, c1x * (1 - k), c1y * (1 - k), 0, c1x * (1 + k), c1y * (1 + k), 0);
    uvs.push(s / 6, 0, s / 6, 1, (s + 1) / 6, 0, (s + 1) / 6, 1);
    idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

/** Additive, unlit, double-sided, tracked. */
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

/**
 * Instanced chaos-hex material. Per-instance data lives in two InstancedBufferAttributes
 * attached to the geometry (so geometry.dispose() frees them):
 * hexA = (draw 0..1, intensity, seed, heat) · hexB = (core half-width in across-units, spark density, flicker, —)
 * Draw-on with a white-hot pen tip, crimson core + halo, pink-white comets racing the edges.
 */
function hexMaterial(fx: FxScope, clock: FU, runAmt: FU): THREE.MeshBasicNodeMaterial {
  const mat = additiveMat(fx);
  const A = attribute<'vec4'>('hexA', 'vec4');
  const B = attribute<'vec4'>('hexB', 'vec4');
  const along = uv().x;
  const d = abs(uv().y.sub(0.5)).mul(2.0);
  const cw = B.x;
  const core = smoothstep(cw, cw.mul(0.3), d);
  const halo = exp(d.div(cw.mul(2.6)).negate()).mul(float(1).sub(d)).mul(0.6);
  const a = fract(along.sub(A.z));
  const behind = A.x.sub(a);
  const drawn = smoothstep(-0.002, 0.006, behind);
  const tip = smoothstep(0.08, 0.0, behind).mul(drawn).mul(step(A.x, 0.995));
  const p1 = fract(along.mul(B.y).sub(clock.mul(1.8)).add(A.z.mul(7.0))).pow(14.0);
  const p2 = fract(along.mul(B.y.mul(0.5)).negate().sub(clock.mul(1.2)).add(A.z.mul(3.0))).pow(16.0);
  const sparks = p1.add(p2).mul(runAmt);
  const flick = mx_noise_float(vec3(along.mul(22.0), clock.mul(9.0), A.z.mul(17.0))).mul(B.z).add(1.0);
  const glow = color(ROSE).mul(core.mul(1.25)).add(color(CRIMSON).mul(halo));
  const hot = color(HOT)
    .mul(core.mul(0.9).add(halo.mul(0.35)))
    .mul(sparks.mul(1.8).add(tip.mul(2.2)).add(A.w));
  mat.colorNode = glow.mul(flick).add(hot).mul(A.y);
  mat.opacityNode = core.add(halo).min(1.0).mul(drawn);
  return mat;
}

/**
 * Wisp filament material: thin glowing core with a soft exponential halo across the width
 * (uv.y), a white-hot head (uv.x = 0) and a per-vertex colour / alpha.
 */
function wispMaterial(fx: FxScope): THREE.MeshBasicNodeMaterial {
  const mat = additiveMat(fx);
  const wc = attribute<'vec3'>('wcol', 'vec3');
  const wa = attribute<'float'>('walpha', 'float');
  const d = abs(uv().y.sub(0.5)).mul(2.0);
  const core = smoothstep(0.36, 0.06, d);
  const halo = exp(d.mul(-2.6)).mul(float(1).sub(d)).mul(0.55);
  const head = float(1).sub(uv().x).pow(7.0);
  mat.colorNode = wc.mul(2.5).add(color(HOT).mul(core.mul(float(0.25).add(head.mul(1.8)))));
  mat.opacityNode = core.add(halo).min(1.0).mul(wa);
  return mat;
}

/** Ribbon geometry for `n` filaments of `pts` samples: 2 vertices per sample, uv = (along, across). */
function wispGeometry(n: number, pts: number, cols: readonly string[]): THREE.BufferGeometry {
  const nv = n * pts * 2;
  const pos = new Float32Array(nv * 3);
  const uvs = new Float32Array(nv * 2);
  const col = new Float32Array(nv * 3);
  const alpha = new Float32Array(nv);
  const idx: number[] = [];
  const c = new THREE.Color();
  for (let k = 0; k < n; k++) {
    c.set(cols[k % cols.length]!);
    for (let i = 0; i < pts; i++) {
      const v = (k * pts + i) * 2;
      for (let s = 0; s < 2; s++) {
        uvs[(v + s) * 2] = i / (pts - 1);
        uvs[(v + s) * 2 + 1] = s;
        col[(v + s) * 3] = c.r;
        col[(v + s) * 3 + 1] = c.g;
        col[(v + s) * 3 + 2] = c.b;
      }
      if (i < pts - 1) idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  const pa = new THREE.BufferAttribute(pos, 3);
  pa.setUsage(THREE.DynamicDrawUsage);
  const aa = new THREE.BufferAttribute(alpha, 1);
  aa.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pa);
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('wcol', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('walpha', aa);
  geo.setIndex(idx);
  return geo;
}

const chaosHex: CinematicDef = {
  id: 'chaos-hex',
  title: 'ESAGONO DEL CAOS',
  subtitle: 'Scarlet Witch — la realtà cambia idea',
  owner: 'scarlet-witch',
  lineFits: ['kefka-palazzo', 'bill-cipher'],
  fn: (ctx, tl) => {
    const { fx, rest, slab, character } = ctx;
    const C = rest.position.clone();
    const restQ = new THREE.Quaternion().setFromEuler(rest.rotation);
    const restQInv = restQ.clone().invert();
    const post = ctx.vfx.rm.post;

    /* ── lattice slots: hexagonal faces of a truncated icosahedron ─────────── */
    const slotDir: THREE.Vector3[] = [];
    const slotQ: THREE.Quaternion[] = [];
    const slotAz: number[] = [];
    const slotEl: number[] = [];
    let slotSize = 0.44;
    {
      const ico = new THREE.IcosahedronGeometry(1, 0);
      const ip = ico.getAttribute('position');
      const va = new THREE.Vector3();
      const vb = new THREE.Vector3();
      const vc = new THREE.Vector3();
      const m = new THREE.Matrix4();
      for (let f = 0; f < N_SHELL; f++) {
        va.fromBufferAttribute(ip, f * 3);
        vb.fromBufferAttribute(ip, f * 3 + 1);
        vc.fromBufferAttribute(ip, f * 3 + 2);
        const c = va.clone().add(vb).add(vc).divideScalar(3);
        const v0 = va.clone().lerp(vb, 1 / 3);
        const x = v0.clone().sub(c).normalize();
        const z = c.clone().normalize();
        const y = new THREE.Vector3().crossVectors(z, x);
        slotQ.push(new THREE.Quaternion().setFromRotationMatrix(m.makeBasis(x, y, z)));
        slotDir.push(z);
        slotAz.push(Math.atan2(z.x, z.z));
        slotEl.push(Math.asin(THREE.MathUtils.clamp(z.y, -1, 1)));
        if (f === 0) slotSize = (v0.distanceTo(c) / c.length()) * SHELL_D * GAP;
      }
      ico.dispose();
    }

    /* ── per-hexagon choreography data ───────────────────────────────────── */
    const qMid = shellQuat(1.0, new THREE.Quaternion());
    const worldY = slotDir.map((d) => d.clone().applyQuaternion(qMid).y);
    const order = worldY.map((y, i) => ({ y, i })).sort((p, q) => p.y - q.y);
    const tA = new Array<number>(N_SHELL).fill(0);
    order.forEach((o, rank) => (tA[o.i] = T_WEAVE + (STAGGER * rank) / (N_SHELL - 1) + rand(0, 0.025)));
    const r0 = slotDir.map(() => rand(2.0, 2.55));
    const dAz = slotDir.map(() => rand(0.9, 1.5));
    const el0 = slotEl.map((e) => e * 0.55 + rand(-0.22, 0.22));
    const s0 = slotDir.map(() => rand(0.55, 1.6));
    const tumbleAxis = slotDir.map(() => new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize());
    const tumbleA = slotDir.map(() => rand(2.4, 4.6) * (Math.random() < 0.5 ? -1 : 1));
    const seed = Array.from({ length: N_HEX }, () => Math.random());

    // honeycomb seal: project the clamp-time lattice onto the card and deal rows of 4, bottom-up
    const qClamp = shellQuat(T_IMPLODE, new THREE.Quaternion());
    const proj = slotDir.map((d, i) => {
      const l = d.clone().applyQuaternion(qClamp).applyQuaternion(restQInv);
      return { i, x: l.x, y: l.y };
    });
    proj.sort((p, q) => p.y - q.y);
    const sealLocal: THREE.Vector3[] = new Array<THREE.Vector3>(N_SHELL);
    const sq3 = Math.sqrt(3) * SEAL_R;
    let stray = 0;
    for (let row = 0; row < 5; row++) {
      const group = proj.slice(row * 4, row * 4 + 4).sort((p, q) => p.x - q.x);
      group.forEach((g, col) => {
        const x = (col - 1.5) * 1.5 * SEAL_R;
        const y = (row - 2) * sq3 + (col % 2 === 1 ? sq3 / 2 : 0) - sq3 / 4;
        sealLocal[g.i] = new THREE.Vector3(x, y, 0.085);
        if (row === 4 && col === 3) stray = g.i;
      });
    }
    const sealPos = sealLocal.map((l) => l.clone().applyQuaternion(restQ).add(C));
    const burstDir = sealLocal.map((l) =>
      new THREE.Vector3(l.x * 1.6 + rand(-0.25, 0.25), l.y * 1.2 + rand(-0.25, 0.25), rand(0.15, 1.0)).normalize().applyQuaternion(restQ),
    );
    const burstDist = slotDir.map(() => rand(2.6, 4.0));
    const burstAxis = slotDir.map(() => new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize());
    const burstSpin = slotDir.map(() => rand(5, 10) * (Math.random() < 0.5 ? -1 : 1));
    // the stray: parks beside the card's top-right corner, creeps back to the glass, recoils
    const strayHome = new THREE.Vector3(0.9, 0.5, 0.3).applyQuaternion(restQ).add(C);
    const strayNear = new THREE.Vector3(0.6, 0.4, 0.17).applyQuaternion(restQ).add(C);
    const strayFar = new THREE.Vector3(1.05, 0.6, 0.36).applyQuaternion(restQ).add(C);

    /* ── the instanced hexagons ──────────────────────────────────────────── */
    const aArr = new Float32Array(N_HEX * 4);
    const bArr = new Float32Array(N_HEX * 4);
    for (let i = 0; i < N_HEX; i++) {
      aArr[i * 4 + 2] = seed[i]!;
      bArr[i * 4] = 0.1;
      bArr[i * 4 + 1] = i < N_SHELL ? 3 : i < I_BIG ? 5 : 6;
      bArr[i * 4 + 2] = i < N_SHELL ? 0.3 : 0.4;
    }
    const aAttr = new THREE.InstancedBufferAttribute(aArr, 4);
    const bAttr = new THREE.InstancedBufferAttribute(bArr, 4);
    aAttr.setUsage(THREE.DynamicDrawUsage);
    bAttr.setUsage(THREE.DynamicDrawUsage);
    const hexGeo = hexRingGeometry(HALO);
    // per-instance data on the geometry itself: freed by geometry.dispose() on fx.remove / scope dispose
    hexGeo.setAttribute('hexA', aAttr);
    hexGeo.setAttribute('hexB', bAttr);
    const clock = uniform(0);
    const runAmt = uniform(0.3);
    const mesh = new THREE.InstancedMesh(hexGeo, hexMaterial(fx, clock, runAmt), N_HEX);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < N_HEX; i++) mesh.setMatrixAt(i, ZERO_M);
    mesh.frustumCulled = false;
    mesh.renderOrder = 24;
    fx.add(mesh);
    fx.track(mesh);

    /* ── evaluation (pure function of timeline time, allocation-free) ────── */
    const out = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), size: 0, draw: 0, inten: 0, heat: 0, width: 0.016 };
    const _v = new THREE.Vector3();
    const _qs = new THREE.Quaternion();
    const _q2 = new THREE.Quaternion();
    const _qt = new THREE.Quaternion();
    const _e = new THREE.Euler();

    /** Hexagons fed by a wisp flare white-hot when it strikes them. */
    const fed = new Array<boolean>(N_SHELL).fill(false);

    const evalStray = (i: number, T: number): void => {
      if (T >= T_POP + POP_DUR) {
        out.size = 0;
        return;
      }
      // fly out and park → creep back towards the glass → hesitate → recoil
      const creep = easeInOutSine(clamp01((T - T_CREEP) / (T_HESIT - T_CREEP)));
      const recoil = easeOutCubic(clamp01((T - T_RECOIL) / (T_POP - T_RECOIL)));
      _v.copy(strayHome).lerp(strayNear, creep).lerp(strayFar, recoil);
      const q = clamp01((T - T_BURST) / 0.3);
      out.pos.copy(sealPos[i]!).lerp(_v, easeOutBack(q, 1.6));
      const hes = T > T_HESIT && T < T_RECOIL ? 1 : 0;
      out.pos.x += 0.012 * Math.sin(T * 75) * hes;
      // it "looks" at the card while creeping, then spins away in a huff
      _e.set(0.3 * Math.sin(T * 2.3), 0.45 * Math.sin(T * 1.7 + 1) + 0.55 * creep * (1 - recoil), 0.8 * T + 2.4 * recoil);
      out.quat.copy(restQ).multiply(_qt.setFromEuler(_e));
      const pop = clamp01((T - T_POP) / POP_DUR);
      out.size = SEAL_SIZE * 1.15 * (1 + 0.06 * Math.sin(T * 9)) * (1 - 0.1 * hes) * (1 + 1.1 * easeOutCubic(pop));
      out.draw = 1 - pop;
      const blink = Math.max(0, 1 - Math.abs(T - T_BLINK1) / 0.05) + Math.max(0, 1 - Math.abs(T - T_BLINK2) / 0.05);
      out.inten = 2.1 + 1.9 * blink + 2 * pop;
      out.heat = Math.max(blink, pop, 0.25);
      out.width = 0.016;
    };

    const evalShell = (i: number, T: number): void => {
      const ta = tA[i]!;
      const tf = ta + HOVER;
      const tLock = tf + FLY;
      out.width = 0.016;
      if (T < ta) {
        out.size = 0;
        return;
      }
      if (T < T_IMPLODE) {
        // tracing → tumbling → spiralling into its lattice slot
        const q = clamp01((T - tf) / FLY);
        const eA = easeOutCubic(q);
        const b = breath(T);
        const rad = lerp(r0[i]!, SHELL_D, easeOutBack(q, 1.25)) * b;
        const az = slotAz[i]! + (dAz[i]! + 0.7 * (T - ta)) * (1 - eA);
        const el = lerp(el0[i]!, slotEl[i]!, eA);
        const ce = Math.cos(el);
        _v.set(ce * Math.sin(az) * rad, Math.sin(el) * rad, ce * Math.cos(az) * rad * lerp(0.72, 1, eA));
        shellQuat(T, _qs);
        out.pos.copy(_v).applyQuaternion(_qs).add(C);
        const life = clamp01((T - ta) / (tLock - ta));
        _qt.setFromAxisAngle(tumbleAxis[i]!, tumbleA[i]! * (1 - easeInOutSine(life)));
        out.quat.copy(_qs).multiply(slotQ[i]!).multiply(_qt);
        const lockAge = T - tLock;
        const bump = lockAge >= 0 ? Math.max(0, 1 - lockAge / 0.14) : 0;
        out.size = lerp(s0[i]! * slotSize, slotSize, eA) * b * (1 + 0.2 * bump);
        out.draw = clamp01((T - ta) / TRACE);
        const wave = Math.max(0, 1 - Math.abs(T - (T_SEALED + 0.05 * (worldY[i]! + 1))) / 0.07);
        const ign = fed[i] ? Math.max(0, 1 - (T - ta) / 0.16) : 0;
        out.heat = Math.max(bump, wave * 0.9, ign * 0.9);
        out.inten = 1.6 + 0.5 * clamp01((T - T_BREATH) / (T_IMPLODE - T_BREATH)) + 0.9 * ign;
        return;
      }
      if (T < T_BURST) {
        // clamp: the lattice flattens into a honeycomb seal over the card
        const p = clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        const e = p * p * p;
        const b = breath(T);
        shellQuat(T, _qs);
        _v.copy(slotDir[i]!).multiplyScalar(SHELL_D * b).applyQuaternion(_qs).add(C);
        out.pos.copy(_v).lerp(sealPos[i]!, e);
        _q2.copy(_qs).multiply(slotQ[i]!);
        out.quat.copy(_q2).slerp(restQ, e);
        const hit = T >= T_CLAMP ? Math.max(0, 1 - (T - T_CLAMP) / 0.07) : 0;
        out.size = lerp(slotSize * b, SEAL_SIZE, e) * (1 + 0.16 * hit);
        out.draw = 1;
        const shimmer = 0.5 + 0.5 * Math.sin(T * 97 + seed[i]! * 40);
        out.inten = T < T_CLAMP ? lerp(2.1, 2.8, p) : 1.25 + 0.45 * shimmer;
        out.heat = T < T_CLAMP ? 0.6 * p : 0.12 + 0.5 * hit + 0.12 * shimmer;
        out.width = lerp(0.016, 0.012, e);
        return;
      }
      if (i === stray) {
        evalStray(i, T);
        return;
      }
      // burst: hexagon shrapnel
      const q = (T - T_BURST) / BURST_LIFE;
      if (q >= 1) {
        out.size = 0;
        return;
      }
      out.pos.copy(sealPos[i]!).addScaledVector(burstDir[i]!, burstDist[i]! * easeOutExpo(q));
      _qt.setFromAxisAngle(burstAxis[i]!, burstSpin[i]! * easeOutCubic(q));
      out.quat.copy(restQ).multiply(_qt);
      out.size = SEAL_SIZE * (1 + 1.3 * easeOutCubic(q));
      out.draw = 1;
      out.inten = 2.0 * (1 - q) ** 2;
      out.heat = 0.5 * (1 - q) ** 5;
    };

    const evalFloor = (k: number, T: number): void => {
      const ta = T_SIGIL + 0.1 * k;
      out.width = 0.016;
      if (T < ta) {
        out.size = 0;
        return;
      }
      const base = k === 0 ? 1.5 : 1.2;
      const dir = k === 0 ? 1 : -1;
      const ang = (k === 0 ? 0 : Math.PI / 6) + dir * (0.45 * T + (T > T_BREATH ? 3 * (T - T_BREATH) ** 2 : 0));
      out.quat.copy(FLOOR_Q).multiply(_qt.setFromAxisAngle(AX_Z, ang));
      out.pos.set(C.x, ctx.pedestalTop.y + 0.035 + 0.012 * k, C.z);
      if (T < T_BURST) {
        const p = clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        out.size = base * breath(T) * lerp(1, 0.72, p * p * p);
        out.draw = clamp01((T - ta) / 0.42);
        out.inten = (k === 0 ? 1.1 : 0.8) * (1 + 0.8 * p) * (T >= T_CLAMP ? 0.35 : 1);
        out.heat = 0.15 * p;
        return;
      }
      const q = (T - T_BURST) / 0.45;
      if (q >= 1) {
        out.size = 0;
        return;
      }
      out.size = base * 0.72 * (1 + 1.15 * easeOutExpo(q));
      out.draw = 1;
      out.inten = 2.6 * (1 - q) ** 2;
      out.heat = (1 - q) ** 2.5;
      out.width = 0.022;
    };

    const evalBig = (k: number, T: number): void => {
      const ta = 0.55 + 0.13 * k;
      out.width = 0.018;
      if (T < ta) {
        out.size = 0;
        return;
      }
      const w = BIG_W[k]!;
      const ang = BIG_TH0[k]! + w * T + (T > T_BREATH ? w * 6 * (T - T_BREATH) ** 2 : 0);
      _e.set(BIG_TX[k]!, BIG_TY[k]!, 0);
      _q2.setFromEuler(_e);
      const zBack = C.z - 0.4 - 0.15 * k;
      if (T < T_BURST) {
        const p = clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        const e = p * p * p;
        _q2.slerp(restQ, e);
        out.quat.copy(_q2).multiply(_qt.setFromAxisAngle(AX_Z, ang));
        out.pos.set(C.x, C.y + 0.02, lerp(zBack, C.z - 0.03, e));
        out.size = lerp(BIG_SIZE[k]! * breath(T), BIG_CLAMP[k]!, e);
        out.draw = clamp01((T - ta) / 0.38);
        out.inten = T < T_CLAMP ? lerp(0.6, 2.0, e) : 0.9 + 0.35 * Math.sin(T * 83 + k);
        out.heat = 0.5 * e;
        return;
      }
      // hex-shaped shockwave: stays small enough to read whole in the BLOWN frame, gone by ~2.24
      const q = (T - T_BURST - 0.05 * k) / BIG_LIFE;
      if (q >= 1) {
        out.size = 0;
        return;
      }
      const qq = Math.max(0, q);
      const e = easeOutExpo(qq);
      out.quat.copy(restQ).multiply(_qt.setFromAxisAngle(AX_Z, ang));
      out.pos.set(C.x, C.y + 0.02, C.z - 0.03);
      out.size = lerp(BIG_CLAMP[k]!, BIG_OUT[k]!, e);
      out.draw = 1;
      out.inten = 2.8 * (1 - qq) ** 3;
      out.heat = (1 - qq) ** 4;
      out.width = 0.026;
    };

    const evalHex = (i: number, T: number): void => {
      if (i < N_SHELL) evalShell(i, T);
      else if (i < I_BIG) evalFloor(i - I_FLOOR, T);
      else evalBig(i - I_BIG, T);
    };

    /* ── wisps: each one coils up the pedestal, then whips out and becomes a hexagon ── */
    /** Point on hexagon i's perimeter under its pen tip at time s (the first vertex at s = tA). */
    const penPoint = (i: number, s: number, o: THREE.Vector3): THREE.Vector3 => {
      evalShell(i, s);
      const e6 = ((seed[i]! + out.draw) % 1) * 6;
      const side = Math.floor(e6);
      const f = e6 - side;
      const a0 = (side * Math.PI) / 3;
      const a1 = ((side + 1) * Math.PI) / 3;
      return o
        .set(Math.cos(a0) + (Math.cos(a1) - Math.cos(a0)) * f, Math.sin(a0) + (Math.sin(a1) - Math.sin(a0)) * f, 0)
        .multiplyScalar(out.size)
        .applyQuaternion(out.quat)
        .add(out.pos);
    };

    // pick seven well-framed hexagons (above the table, inside the frame) to be fed by the wisps
    const ignAt = Array.from({ length: N_SHELL }, (_, i) => penPoint(i, tA[i]!, new THREE.Vector3()));
    const penalty = (p: THREE.Vector3): number => Math.max(0, 0.55 - p.y) + Math.max(0, p.y - 2.4) + Math.max(0, Math.abs(p.x - C.x) - 2.3) + Math.max(0, p.z - 1.3);
    const picks = ignAt
      .map((p, i) => ({ i, pen: penalty(p) + Math.random() * 0.05 }))
      .sort((a, b) => a.pen - b.pen)
      .slice(0, N_WISP)
      .sort((a, b) => tA[a.i]! - tA[b.i]!);
    const wHex = picks.map((p) => p.i);
    for (const i of wHex) fed[i] = true;
    const wTe = wHex.map((i) => tA[i]!);
    const wTarget = wHex.map((i) => ignAt[i]!);
    const wTb = wHex.map((_, k) => 0.015 * k);
    const wDir = wHex.map((_, k) => (k % 3 === 1 ? -1 : 1));
    const wOm = wHex.map(() => rand(3.0, 4.2));
    const wR = wHex.map(() => rand(1.05, 1.3));
    const wRise = wHex.map((_, k) => rand(0.55, 0.85) + (4.2 - wOm[k]!) * 0.6);
    const wFy = wHex.map(() => rand(5.2, 7.6));
    const wPhy = wHex.map(() => rand(0, Math.PI * 2));
    // start angle solved so the helix comes round to its hexagon's side right as it whips out
    const wTh0 = wHex.map((_, k) => {
      const tgt = wTarget[k]!;
      const az = Math.atan2(tgt.x - C.x, tgt.z - C.z);
      const uE = Math.max(0, wTe[k]! - wTb[k]! - STEER * 0.6);
      return az - wDir[k]! * 0.7 - wDir[k]! * (wOm[k]! * uE + 0.35 * Math.sin(3.1 * uE + k));
    });

    /** Wisp k's head at time s: a rising helix round the pedestal, steered into its hexagon, then riding the pen tip. */
    const wispPath = (k: number, s: number, o: THREE.Vector3): THREE.Vector3 => {
      const te = wTe[k]!;
      if (s >= te) return penPoint(wHex[k]!, s, o);
      const u = Math.max(0, s - wTb[k]!);
      const th = wTh0[k]! + wDir[k]! * (wOm[k]! * u + 0.35 * Math.sin(3.1 * u + k));
      const r = wR[k]! + 0.2 * Math.sin(5.3 * u + 1.7 * k) - 0.2 * u;
      const y = Math.max(0.36, 0.4 + wRise[k]! * u + 0.34 * Math.sin(wFy[k]! * u + wPhy[k]!) * Math.min(1, u * 3.5));
      o.set(C.x + r * Math.sin(th), y, C.z + r * Math.cos(th));
      const b = clamp01((s - (te - STEER)) / STEER);
      if (b > 0) o.lerp(wTarget[k]!, b * b);
      return o;
    };

    const wGeo = wispGeometry(N_WISP, WISP_PTS, WISP_COLS);
    const wPos = (wGeo.getAttribute('position') as THREE.BufferAttribute).array as Float32Array;
    const wAlpha = (wGeo.getAttribute('walpha') as THREE.BufferAttribute).array as Float32Array;
    const wispMesh = new THREE.Mesh(wGeo, wispMaterial(fx));
    wispMesh.frustumCulled = false;
    wispMesh.renderOrder = 23;
    fx.add(wispMesh);
    const wHead = wHex.map(() => new THREE.Vector3());
    const WISP_END = Math.max(...wTe) + ABSORB + 0.02;
    let wispsLive = true;
    const wPts = Array.from({ length: WISP_PTS }, () => new THREE.Vector3());
    const wAge = new Float32Array(WISP_PTS);
    const _tan = new THREE.Vector3();
    const _toCam = new THREE.Vector3();
    const _side = new THREE.Vector3();
    const _lastSide = new THREE.Vector3();
    const updateWisps = (T: number): void => {
      const cam = fx.camera.position;
      const dt = WISP_SEC / (WISP_PTS - 1);
      for (let k = 0; k < N_WISP; k++) {
        const tb = wTb[k]!;
        const te = wTe[k]!;
        const fadeIn = clamp01((T - tb) / 0.1);
        const absorb = T > te ? (1 - clamp01((T - te) / ABSORB)) ** 1.5 : 1;
        const g = fadeIn * absorb;
        // once it rides the pen tip it thins down to the hexagon's own line weight
        const wMul = T > te ? lerp(1, 0.3, clamp01((T - te) / 0.1)) : 1;
        const base = k * WISP_PTS * 2;
        if (g <= 1e-3) {
          for (let v = 0; v < WISP_PTS * 2; v++) wAlpha[base + v] = 0;
          continue;
        }
        for (let i = 0; i < WISP_PTS; i++) {
          const s = Math.max(tb, T - i * dt);
          wAge[i] = (T - s) / WISP_SEC;
          wispPath(k, s, wPts[i]!);
        }
        wHead[k]!.copy(wPts[0]!);
        _lastSide.set(0, 1, 0);
        for (let i = 0; i < WISP_PTS; i++) {
          const p = wPts[i]!;
          _tan.subVectors(wPts[Math.max(0, i - 1)]!, wPts[Math.min(WISP_PTS - 1, i + 1)]!);
          _toCam.subVectors(cam, p);
          _side.crossVectors(_tan, _toCam);
          const len = _side.length();
          if (len > 1e-6) _lastSide.copy(_side.divideScalar(len));
          const a = 1 - wAge[i]!;
          const hw = WISP_HW * wMul * (0.35 + 0.65 * a);
          const v = base + i * 2;
          wPos[v * 3] = p.x + _lastSide.x * hw;
          wPos[v * 3 + 1] = p.y + _lastSide.y * hw;
          wPos[v * 3 + 2] = p.z + _lastSide.z * hw;
          wPos[v * 3 + 3] = p.x - _lastSide.x * hw;
          wPos[v * 3 + 4] = p.y - _lastSide.y * hw;
          wPos[v * 3 + 5] = p.z - _lastSide.z * hw;
          const al = g * a ** 1.3;
          wAlpha[v] = al;
          wAlpha[v + 1] = al;
        }
      }
      wGeo.getAttribute('position').needsUpdate = true;
      wGeo.getAttribute('walpha').needsUpdate = true;
    };
    updateWisps(0);

    /* ── per-frame driver ────────────────────────────────────────────────── */
    const _m = new THREE.Matrix4();
    const _s = new THREE.Vector3();
    const unHook = fx.onUpdate(() => {
      const T = tl.time();
      clock.value = T;
      if (wispsLive) {
        if (T < WISP_END) updateWisps(T);
        else {
          wispsLive = false;
          fx.remove(wispMesh);
        }
      }
      for (let i = 0; i < N_HEX; i++) {
        evalHex(i, T);
        if (out.size <= 1e-4 || out.inten <= 1e-3) {
          mesh.setMatrixAt(i, ZERO_M);
          continue;
        }
        _s.setScalar(out.size);
        _m.compose(out.pos, out.quat, _s);
        mesh.setMatrixAt(i, _m);
        aArr[i * 4] = out.draw;
        aArr[i * 4 + 1] = out.inten;
        aArr[i * 4 + 3] = out.heat;
        bArr[i * 4] = Math.min(0.7, Math.max(0.02, out.width / (HALO * out.size)));
      }
      mesh.instanceMatrix.needsUpdate = true;
      aAttr.needsUpdate = true;
      bAttr.needsUpdate = true;
      // reality wobbles (live, subtle chromatic aberration) until the burst snaps it straight;
      // nothing is written during the director's prelude (T = 0)
      if (T > 0 && T < T_BURST) {
        let ch = 0.001 + 0.0015 * (0.5 + 0.5 * Math.sin(T * 17.3)) * (0.6 + 0.4 * Math.sin(T * 5.1));
        if (T > T_IMPLODE) ch += 0.003 * clamp01((T - T_IMPLODE) / (T_CLAMP - T_IMPLODE));
        if (T > T_CLAMP) ch = 0.0015 + 0.001 * Math.sin(T * 60);
        post.chroma.value = ch;
      }
    });

    /** Sparks shed along the six edges of a lattice hexagon (event-time only). */
    const edgeSparks = (i: number, T: number, perVertex: number, speed: readonly [number, number]): void => {
      evalShell(i, T);
      if (out.size <= 1e-4) return;
      const p0 = new THREE.Vector3();
      const p1 = new THREE.Vector3();
      for (let k = 0; k < 6; k++) {
        const a0 = (k / 6) * Math.PI * 2;
        const a1 = ((k + 1) / 6) * Math.PI * 2;
        p0.set(Math.cos(a0), Math.sin(a0), 0).multiplyScalar(out.size).applyQuaternion(out.quat).add(out.pos);
        p1.set(Math.cos(a1), Math.sin(a1), 0).multiplyScalar(out.size).applyQuaternion(out.quat).add(out.pos);
        fx.burst({
          count: perVertex,
          at: p0.clone(),
          velocity: { dir: p1.clone().sub(p0).normalize(), cone: 0.18, speed },
          life: [0.12, 0.28],
          size: [0.016, 0.03],
          color: [HOT, PINK, ROSE],
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          drag: 2.5,
          intensity: 3,
        });
      }
    };

    /* ═════════ BEAT 1 — chaos stirs (0.00 – 0.40) ═════════ */
    tl.call(() => {
      void fx.cameraTo(DRIFT, { duration: 1.05, ease: 'power2.inOut' });
      fx.key({ color: KEY_RED, angle: 0.24, duration: 0.05 });
      fx.post('saturation', 1.05, 0.4);
      fx.haze(CRIMSON, 0.85, 1.6);
      fx.light([C.x, 1.25, C.z + 0.3], { color: CRIMSON, intensity: 6, attack: 0.3, duration: 1.25 });
      // swirling crimson motes at the pedestal's foot (a dark smoke layer never read against the lit disc: dropped)
      fx.stream({
        rate: 60,
        duration: 1.2,
        count: 0,
        at: [C.x, 0.36, C.z],
        ring: { radius: [0.8, 1.4], axis: 'y' },
        velocity: { swirl: [1.4, 2.4], dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.9] },
        life: [0.5, 0.9],
        size: [0.03, 0.055],
        endScale: 0.3,
        color: [CRIMSON, ROSE, PINK],
        shape: 'dot',
        intensity: [2.2, 3.2],
        drag: 0.6,
        gravity: -0.4,
      });
    }, [], 0);
    // each wisp sheds embers from its head until it strikes its hexagon, which sparks as it ignites
    for (let k = 0; k < N_WISP; k++) {
      let stopEmbers: (() => void) | null = null;
      tl.call(() => {
        stopEmbers = fx.stream({
          rate: 40,
          count: 0,
          at: wHead[k]!,
          spread: 0.03,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.45] },
          life: [0.25, 0.5],
          size: [0.05, 0.08],
          endScale: 0.2,
          color: [PINK, CRIMSON, HOT],
          gravity: -0.6,
          drag: 1.2,
          shape: 'ember',
          intensity: [2.6, 3.6],
        });
      }, [], wTb[k]!);
      tl.call(() => {
        stopEmbers?.();
        fx.burst({
          count: 12,
          at: wTarget[k]!,
          spread: 0.02,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.8, 2.4] },
          life: [0.12, 0.3],
          size: [0.02, 0.04],
          color: [HOT, PINK, ROSE],
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          drag: 2.5,
          intensity: 3.2,
        });
      }, [], wTe[k]!);
    }
    for (const [t, amb, key] of FLICKER) {
      tl.call(() => {
        fx.ambience(amb, 0.03);
        fx.key({ intensity: key, duration: 0.03 });
        fx.pedestalGlow(CRIMSON, 0.3 + key * 1.1, 0.03);
      }, [], t);
    }

    /* ═════════ BEAT 2 — the weave (0.40 – 1.52) ═════════ */
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_portal', { volume: 1 });
      fx.light(C, { color: ROSE, intensity: 9, attack: 0.3, duration: 0.7 });
    }, [], T_WEAVE);
    for (let i = 0; i < N_SHELL; i++) {
      const tLock = tA[i]! + HOVER + FLY;
      tl.call(() => edgeSparks(i, tLock, 1, [1.2, 2.6]), [], tLock);
    }
    // chaos tugs at the cards already on the table
    tl.call(() => {
      for (const s of ctx.tableSlabs) fx.jolt(s.group, { height: 0.06 + Math.random() * 0.05, tilt: 0.1, duration: 0.48, delay: Math.random() * 0.12 });
    }, [], 0.9);
    // the slab condenses, still unlit, inside the forming lattice
    tl.call(() => {
      slab.dim.value = 1;
      slab.portraitGlow.value = 0.1;
    }, [], 0.94);
    fx.onDispose(() => {
      slab.dim.value = 0;
      slab.portraitGlow.value = 1;
    });
    reveal(ctx, tl, 0.95);
    enterFrom(ctx, tl, 0.95, { scale: 0.4, rot: [0, 1.5, 0], offset: [0, 0.15, 0], duration: 0.55, ease: 'power2.out' });

    // sealed: harmonic latch, heat ripple, sparks race the edges
    tl.call(() => {
      fx.sfx('synergy_link', { volume: 0.55, rate: 0.9 });
      fx.light(C, { color: PINK, intensity: 16, duration: 0.28 });
      fx.shockwave(C, { color: ROSE, radius: 2.1, duration: 0.4, facing: 'camera', thickness: 0.04, intensity: 2.2 });
      fx.pedestalGlow(CRIMSON, 4.5, 0.08);
      fx.tween(runAmt, { value: 1.3, duration: 0.1 });
    }, [], T_SEALED);
    for (const t of [1.36, 1.41, 1.46]) {
      tl.call(() => {
        for (let n = 0; n < 4; n++) edgeSparks(Math.floor(Math.random() * N_SHELL), t, 1, [1.8, 3.4]);
      }, [], t);
    }

    // inhale + camera slam
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.8, rate: 1.1 });
    }, [], 1.38);
    tl.call(() => {
      void fx.cameraTo(PUSH, { duration: 0.22, ease: 'power2.in' });
      fx.ambience(0.05, 0.2);
      fx.key({ intensity: 0.3, duration: 0.2 });
      fx.burst({
        count: 70,
        at: C,
        ring: { radius: [2.2, 2.8], axis: 'z' },
        velocity: { radial: [-6.5, -4.5] },
        life: [0.28, 0.36],
        size: [0.02, 0.045],
        color: [CRIMSON, ROSE, PINK],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_BREATH);

    /* ═════════ BEAT 3 — clamp, hush, burst (1.52 – 2.50) ═════════ */
    tl.call(() => {
      fx.shake(0.22);
      fx.ambience(0, 0.06);
      fx.key({ intensity: 0.05, duration: 0.06 });
      fx.pedestalGlow(CRIMSON, 0.3, 0.06);
      fx.post('exposure', 0.55, 0.06);
      fx.tween(runAmt, { value: 0.7, duration: 0.05 });
      fx.light(C, { color: CRIMSON, intensity: 6, duration: 0.08 });
      fx.burst({
        count: 30,
        at: C,
        spread: [0.55, 0.85, 0.05],
        velocity: { radial: [1.5, 3.5] },
        life: [0.12, 0.25],
        size: [0.016, 0.03],
        color: [HOT, PINK],
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        drag: 3,
        intensity: 3,
      });
    }, [], T_CLAMP);
    // the seal leaks
    for (const t of [1.67, 1.705]) {
      tl.call(() => {
        for (let n = 0; n < 3; n++) {
          const i = Math.floor(Math.random() * N_SHELL);
          fx.burst({
            count: 5,
            at: sealPos[i]!,
            velocity: { dir: burstDir[i]!, cone: 0.4, speed: [2, 4] },
            life: [0.1, 0.22],
            size: [0.014, 0.026],
            color: [HOT, PINK],
            shape: 'spark',
            stretch: 0.05,
            hot: 1,
            drag: 2,
            intensity: 3,
          });
        }
      }, [], t);
    }

    // BURST — reality snaps back
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.85 });
      fx.sfx('vfx_impact', { volume: 0.6, rate: 0.92 });
      void fx.cameraTo(BLOWN, { duration: 0.5, ease: 'expo.out' });
      fx.tween(slab.dim, { value: 0, duration: 0.06 });
      fx.tween(slab.portraitGlow, { value: 1, duration: 0.06 });
      slab.pulse(4.5, 1.0);
      fx.flash(PINK, 0.3, 0.09);
      // chroma spike then clean (real-time tweens, so the hit-stop freeze does not hold it)
      fx.post('chroma', 0.009, 0.015);
      fx.tween(post.chroma, { value: 0, duration: 0.1, delay: 0.02, ease: 'power2.out' });
      fx.post('exposure', 1.04, 0.06);
      fx.post('saturation', 1.2, 0.1);
      fx.ambience(0.55, 0.12);
      fx.key({ color: '#FFD5DE', intensity: 0.85, angle: 0.3, duration: 0.15 });
      fx.pedestalGlow(CRIMSON, 3.5, 0.06);
      fx.pedestalKick(12, 1.1);
      fx.haze(ROSE, 0.35, 0.8);
      fx.shockwave(C, { color: ROSE, radius: 3.6, duration: 0.55, facing: 'camera', thickness: 0.06, intensity: 2.5 });
      fx.shockwave([C.x, ctx.pedestalTop.y + 0.02, C.z], { color: CRIMSON, radius: 3.4, duration: 0.6, facing: 'y', intensity: 3 });
      fx.light(C, { color: CRIMSON, intensity: 20, duration: 0.5 });
      fx.shake(0.5);
      fx.fov(7);
      fx.hitStop(0.08, 0.05);
      for (const s of ctx.tableSlabs) {
        const dist = Math.hypot(s.group.position.x - C.x, s.group.position.z - C.z);
        fx.jolt(s.group, { height: 0.16 + Math.random() * 0.06, tilt: 0.12, duration: 0.55, delay: dist * 0.02 });
      }
    }, [], T_BURST);
    // red motes: a card-shaped cloud that blows out and hangs in the air (spawned as the freeze-frame releases)
    tl.call(() => {
      fx.burst({
        count: 190,
        at: C,
        spread: [0.5, 0.8, 0.08],
        velocity: { radial: [1.5, 6], dir: [0, 0, 1], cone: Math.PI, speed: [0.2, 1.2] },
        life: [0.6, 1.2],
        size: [0.025, 0.06],
        endScale: 0.3,
        color: [CRIMSON, ROSE, PINK],
        intensity: [1.3, 2.3],
        drag: 2.8,
        gravity: -0.25,
        shape: 'dot',
      });
      fx.burst({
        count: 70,
        at: C,
        spread: 0.3,
        velocity: { dir: [0, 0, 1], cone: Math.PI, speed: [4, 10] },
        life: [0.2, 0.45],
        size: [0.025, 0.05],
        color: [HOT, PINK, ROSE],
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        drag: 3,
        gravity: 4,
        intensity: 3.2,
      });
    }, [], T_BURST + 0.006);
    tl.fromTo(slab.body.scale, { x: 1.14, y: 1.14, z: 1.14 }, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'elastic.out(1.1, 0.4)', immediateRender: false }, T_BURST);
    tl.fromTo(slab.body.rotation, { z: 0.06 }, { z: 0, duration: 0.5, ease: 'elastic.out(1, 0.35)', immediateRender: false }, T_BURST);
    tl.call(() => {
      fx.post('saturation', 1.02, 0.4);
      fx.post('exposure', 1, 0.35);
    }, [], 1.82);
    tl.call(() => slab.sweep(0.5, 1.8), [], 1.86);
    tl.call(() => {
      void fx.cameraTo('mythic', { duration: 0.5, ease: 'power2.inOut' });
    }, [], 2.02);

    // the hexagon that changed its mind: a nervous tick as it hesitates at the glass, then it pops
    tl.call(() => {
      fx.sfx('ui_hover', { volume: 0.55, rate: 1.25 });
    }, [], T_BLINK2 - 0.01);
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 0.7, rate: 1.35 });
      fx.burst({
        count: 18,
        at: strayFar,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.8] },
        life: [0.25, 0.45],
        size: [0.02, 0.04],
        color: [PINK, HOT, CRIMSON],
        drag: 2.5,
        gravity: -0.4,
        shape: 'star',
        intensity: 3,
      });
    }, [], T_POP + 0.02);

    settle(ctx, tl, 2.3, 0.2);
    tl.call(() => {
      unHook();
      fx.remove(mesh);
      slab.dim.value = 0;
      slab.portraitGlow.value = 1;
    }, [], END - 0.01);
  },
};

export default chaosHex;
