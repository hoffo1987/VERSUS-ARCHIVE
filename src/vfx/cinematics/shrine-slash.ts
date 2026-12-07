import * as THREE from 'three/webgpu';
import { float, vec2, vec3, uv, uniform, abs, min, max, dot, sin, length, smoothstep, step, mix, texture, time, hash, screenCoordinate, mx_noise_float } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { Voice } from '../../engine/AudioManager';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, slabPoint, mixHex } from '../choreo';
import { SLAB, PEDESTAL } from '../../engine/layout';

/**
 * TEMPIO DEI TAGLI — Ryomen Sukuna (Jujutsu Kaisen). ~2.55 s (+0.45 s director prelude).
 *
 * 0.00  Domain expansion. The vault drops to black in 0.16 s; a deep blood haze rolls over the
 *       table, ash rises, and the Malevolent Shrine surfaces behind the pedestal: a black
 *       temple silhouette (upturned roofs, horns, a fanged maw that frames the slab) against a
 *       blood-red glow. Two pairs of red eyes open in the dark where the slab will be.
 * 0.24  A single red glint runs across the dark — the blade you never see.
 * 0.40  The flurry: ~36 near-invisible cuts (camera-facing in the air, flat on the basalt and
 *       on the pedestal disc), each 80–120 ms with a tiny spark spray, in an accelerating
 *       rhythm that closes in on the centre while the camera is drawn in. Table cuts leave
 *       fading scars and chip the stone; four slabs on the table jump as they get cut; chroma
 *       pulses and micro-shake build into a rumble. Only a handful of SFX voices.
 * 1.62  STOP. Every sound is cut, shake killed, time freezes (sparks hang mid-air), the image
 *       drains to near black. In the silence a faint hairline X is already there — the cut
 *       has happened, the world just hasn't noticed yet.
 * 1.78  DISMANTLE. The X flares: two huge crossing strokes (bone, then blood) 50 ms apart,
 *       a short white-out, hit-stop, the shrine is sliced into four wedges that slide apart
 *       with red-hot edges, and the slab is revealed in the crossing in a burst of
 *       bone-white dust and bone chips.
 * 2.05  Aftermath: glint over the glass, Sukuna's eyes flash red once (callback to the dark),
 *       the vault's light returns and the slab settles at rest.
 */

type FU = THREE.UniformNode<'float', number>;

const BLOOD_REF = '#C1121F';
const BONE = '#F2E8DC';
const ASH = '#BDB2A2';
const DEEP = '#2A0206';
const HAZE = '#4A0710';
const HOT = '#FF6A52';

/* ── timeline anchors (seconds, from the end of the director prelude) ── */
const EYES = 0.07;
const GLINT = 0.24;
const FLURRY_START = 0.4;
const FLURRY_END = 1.58;
const STOP = 1.62;
const CUT1 = 1.78;
const CUT2 = 1.83;
const SETTLE = 2.3;

/* ── camera ── */
/** Drawn back and up so the table is in frame for the flurry. */
const WIDE: CameraPose = { position: [0, 2.12, 5.65], target: [0, 1.3, -0.8], fov: 46 };
/** Where the accelerating push-in arrives at the stop. */
const CLOSE: CameraPose = { position: [0, 1.62, 3.6], target: [0, 1.45, -0.55], fov: 40 };
/** Held breath during the silence. */
const CREEP: CameraPose = { position: [0, 1.6, 3.42], target: [0, 1.45, -0.55], fov: 39 };
/** Blown back by the dismantle. */
const BLOWN: CameraPose = { position: [0, 1.9, 5.0], target: [0, 1.5, -0.55], fov: 45 };

/* ── the dismantle X (screen-plane angles, crossing at the slab centre) ── */
const XA = 0.6;
const XB = -0.6;

/* ── Malevolent Shrine backdrop ──
   Designed in "slab-plane units": world units at the slab's depth, relative to the slab centre
   (the slab spans x ±0.5, y ±0.8). The plane sits far behind the table and is scaled so that,
   seen from the mythic camera, the design lines up with the slab (the maw frames it). */
const SH_Z = -7;
const MYTHIC_CAM = { y: 1.75, z: 4.4 };
const SLAB_C = { y: PEDESTAL.slabY, z: PEDESTAL.z };
const SH_S = (MYTHIC_CAM.z - SH_Z) / (MYTHIC_CAM.z - SLAB_C.z);
const SH_YC = MYTHIC_CAM.y + (SLAB_C.y - MYTHIC_CAM.y) * SH_S;
const DX0 = -3.7;
const DX1 = 3.7;
const DY0 = -2.0;
const DY1 = 2.35;

/* ── deterministic choreography RNG (curated layout; particles stay random) ── */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

/* ── a tapered glowing hairline (table scars, the telegraphed X) ── */
interface Line {
  mesh: THREE.Mesh;
  op: FU;
  inten: FU;
}
function makeLine(fx: FxScope, len: number, width: number, tint: string, intensity: number): Line {
  const op = uniform(0);
  const inten = uniform(intensity);
  const col = uniform(new THREE.Color(tint));
  const mat = additiveMat(fx);
  const u = uv().x;
  const across = abs(uv().y.sub(0.5)).mul(2.0);
  const taper = sin(u.mul(Math.PI)).max(0.0).pow(0.6);
  const core = smoothstep(taper.mul(0.42), 0.0, across);
  const halo = smoothstep(taper, 0.0, across).mul(0.35);
  mat.colorNode = col.mul(inten).add(vec3(1.0, 0.93, 0.88).mul(core).mul(inten.mul(0.3)));
  mat.opacityNode = core.add(halo).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, width * 3), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 22;
  fx.add(mesh);
  return { mesh, op, inten };
}

/* ── shrine silhouette (white on transparent, design units → canvas) ── */
function shrineTexture(fx: FxScope): THREE.CanvasTexture {
  const cw = 1024;
  const ch = Math.round((cw * (DY1 - DY0)) / (DX1 - DX0));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d')!;
  const X = (x: number): number => ((x - DX0) / (DX1 - DX0)) * cw;
  const Y = (y: number): number => ((DY1 - y) / (DY1 - DY0)) * ch;
  const rect = (x0: number, y0: number, x1: number, y1: number): void => {
    g.fillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1));
  };
  /** Path from [x, y] points; a 4-tuple [cx, cy, x, y] is a quadratic curve. */
  const shape = (pts: readonly (readonly number[])[]): void => {
    g.beginPath();
    pts.forEach((p, i) => {
      if (p.length === 4) g.quadraticCurveTo(X(p[0]!), Y(p[1]!), X(p[2]!), Y(p[3]!));
      else if (i === 0) g.moveTo(X(p[0]!), Y(p[1]!));
      else g.lineTo(X(p[0]!), Y(p[1]!));
    });
    g.closePath();
    g.fill();
  };
  const mirror = (pts: readonly (readonly number[])[]): (readonly number[])[] =>
    pts.map((p) => (p.length === 4 ? [-p[0]!, p[1]!, -p[2]!, p[3]!] : [-p[0]!, p[1]!]));

  g.fillStyle = '#FFFFFF';
  // stone base + plinth (mostly hidden behind the table)
  rect(-2.4, DY0, 2.4, -1.15);
  rect(-2.0, -1.16, 2.0, -0.98);
  // lower jaw + upward teeth
  rect(-0.92, -1.0, 0.92, -0.9);
  for (let i = 0; i < 7; i++) {
    const x0 = -0.72 + i * (1.44 / 7);
    const w = 1.44 / 7;
    const len = i === 1 || i === 5 ? 0.24 : i % 2 ? 0.13 : 0.17;
    shape([
      [x0 + 0.01, -0.91],
      [x0 + w - 0.01, -0.91],
      [x0 + w / 2, -0.91 + len],
    ]);
  }
  // pillars
  for (const cx of [-1.45, -0.8, 0.8, 1.45]) rect(cx - 0.075, -1.0, cx + 0.075, 0.9);
  // head beam + fangs hanging into the maw
  rect(-1.78, 0.84, 1.78, 0.96);
  for (let i = 0; i < 7; i++) {
    const x0 = -0.72 + i * (1.44 / 7);
    const w = 1.44 / 7;
    const len = i === 1 || i === 5 ? 0.32 : i % 2 ? 0.17 : 0.22;
    shape([
      [x0 + 0.008, 0.86],
      [x0 + w - 0.008, 0.86],
      [x0 + w / 2, 0.86 - len],
    ]);
  }
  // lower roof with upturned eaves
  shape([
    [-2.4, 1.2],
    [-2.1, 0.92, -1.8, 0.95],
    [1.8, 0.95],
    [2.1, 0.92, 2.4, 1.2],
    [1.7, 1.12, 1.2, 1.34],
    [-1.2, 1.34],
    [-1.7, 1.12, -2.4, 1.2],
  ]);
  // middle wall
  rect(-1.0, 1.3, 1.0, 1.48);
  // upper roof
  shape([
    [-1.7, 1.68],
    [-1.45, 1.45, -1.2, 1.46],
    [1.2, 1.46],
    [1.45, 1.45, 1.7, 1.68],
    [1.15, 1.66, 0.8, 1.8],
    [-0.8, 1.8],
    [-1.15, 1.66, -1.7, 1.68],
  ]);
  // ridge, horns, finial
  rect(-0.88, 1.78, 0.88, 1.85);
  const horn = [
    [0.76, 1.8],
    [1.12, 1.82, 1.2, 2.06],
    [1.02, 1.9, 0.8, 1.87],
  ] as const;
  shape(horn);
  shape(mirror(horn));
  rect(-0.022, 1.84, 0.022, 1.98);
  shape([
    [0, 2.04],
    [0.05, 1.98],
    [0, 1.92],
    [-0.05, 1.98],
  ]);
  // lattice windows: holes the red glow shines through
  g.globalCompositeOperation = 'destination-out';
  for (const cx of [-0.55, 0, 0.55]) rect(cx - 0.13, 1.355, cx + 0.13, 1.425);
  g.globalCompositeOperation = 'source-over';

  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

interface ShrinePiece {
  mesh: THREE.Mesh;
  /** Direction (plane units) this wedge flies when the X lands. */
  dir: THREE.Vector2;
  spin: number;
}
interface Shrine {
  op: FU;
  glow: FU;
  edge: FU;
  pieces: ShrinePiece[];
  base: THREE.Vector3;
}

/** Four complementary wedges (split by the dismantle X) that together show the whole shrine. */
function makeShrine(fx: FxScope, blood: string): Shrine {
  const tex = shrineTexture(fx);
  const op = uniform(0);
  const glow = uniform(0);
  const edge = uniform(0);
  const deep = uniform(new THREE.Color(DEEP));
  const red = uniform(new THREE.Color(blood));
  const hot = uniform(new THREE.Color(HOT));
  const nA = new THREE.Vector2(-Math.sin(XA), Math.cos(XA));
  const nB = new THREE.Vector2(-Math.sin(XB), Math.cos(XB));
  const w = (DX1 - DX0) * SH_S;
  const h = (DY1 - DY0) * SH_S;
  const base = new THREE.Vector3(0, SH_YC + SH_S * ((DY0 + DY1) / 2), SH_Z);
  const pieces: ShrinePiece[] = [];
  for (const [a, b] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const sA = uniform(a);
    const sB = uniform(b);
    const mat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    );
    // design-space coordinates of this fragment
    const p = uv().sub(0.5).mul(vec2(DX1 - DX0, DY1 - DY0)).add(vec2(0, (DY0 + DY1) / 2));
    const dA = dot(p, vec2(nA.x, nA.y));
    const dB = dot(p, vec2(nB.x, nB.y));
    const mask = step(0.0, dA.mul(sA)).mul(step(0.0, dB.mul(sB)));
    const sil = texture(tex, uv()).a;
    // burning backlight: radial falloff, slow churning noise, rising vertical streaks
    const q = p.sub(vec2(0, 0.3)).mul(vec2(0.74, 1.0));
    const g = float(1).sub(smoothstep(0.0, 2.9, length(q))).pow(2.0);
    const churn = mx_noise_float(vec3(p.x.mul(1.5), p.y.mul(0.9).sub(time.mul(0.7)), time.mul(0.35))).mul(0.5).add(0.5);
    const streak = mx_noise_float(vec3(p.x.mul(6.5), p.y.mul(0.35).sub(time.mul(0.9)), 1.7)).mul(0.5).add(0.5);
    const field = g.mul(churn.mul(0.75).add(0.45)).mul(streak.mul(0.5).add(0.75));
    const line = smoothstep(0.022, 0.0, min(abs(dA), abs(dB))).mul(edge);
    // per-pixel dither so the deep-red gradient never bands in low-precision targets
    const dither = hash(screenCoordinate.x.add(screenCoordinate.y.mul(1973.0))).sub(0.5).mul(0.24).add(1.0);
    const glowCol = mix(deep, red, g.pow(0.6)).mul(field).mul(glow).add(hot.mul(g.pow(5.0)).mul(glow).mul(0.35)).mul(dither);
    mat.colorNode = mix(glowCol.add(red.mul(line).mul(1.5)), hot.mul(line).mul(4.0), sil);
    mat.opacityNode = max(field.mul(0.95).min(1.0), sil).add(line.mul(0.4)).min(1.0).mul(op).mul(mask);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.copy(base);
    mesh.frustumCulled = false;
    mesh.renderOrder = -2;
    fx.add(mesh);
    const dir = new THREE.Vector2(nA.x * a + nB.x * b, nA.y * a + nB.y * b).normalize();
    pieces.push({ mesh, dir, spin: (a * b > 0 ? 1 : -1) * 0.06 * (dir.y > 0 ? 1 : -1) });
  }
  return { op, glow, edge, pieces, base };
}

/* ── the flurry ── */
interface Cut {
  t: number;
  /** 0..1 progress through the flurry. */
  p: number;
  at: THREE.Vector3;
  angle: number;
  len: number;
  width: number;
  dur: number;
  flat: boolean;
  bone: boolean;
}

function buildCuts(): Cut[] {
  const rng = mulberry32(0x5c0a7a);
  const R = (a: number, b: number): number => a + (b - a) * rng();
  const cuts: Cut[] = [];
  const push = (t: number, p: number, idx: number): void => {
    const flat = idx % 3 === 1;
    const bone = rng() < 0.2;
    const rf = 1 - 0.45 * p;
    const at = new THREE.Vector3();
    let len: number;
    if (flat) {
      const x = R(-2.7, 2.7) * (1 - 0.3 * p);
      const z = R(-2.4, 0.45 - 1.05 * p);
      if (Math.hypot(x - PEDESTAL.x, z - PEDESTAL.z) < PEDESTAL.baseR + 0.15) {
        at.set(PEDESTAL.x + R(-0.55, 0.55), PEDESTAL.discTopY + 0.015, PEDESTAL.z + R(-0.45, 0.45));
        len = R(1.0, 1.5);
      } else {
        at.set(x, 0.06, z);
        len = R(1.6, 3.0);
      }
    } else {
      at.set(R(-2.3, 2.3) * rf, SLAB_C.y + R(-0.85, 1.1) * rf, SLAB_C.z + R(-1.0, 0.85) * rf);
      len = R(1.4, 3.2);
    }
    cuts.push({
      t,
      p,
      at,
      angle: R(0, Math.PI),
      len,
      width: flat ? R(0.02, 0.032) : R(0.014, 0.03),
      dur: R(0.09, 0.125),
      flat,
      bone,
    });
  };
  const N = 30;
  for (let k = 0; k < N; k++) {
    const p = k / (N - 1);
    // concave time map → intervals shrink: the rhythm accelerates
    const t = FLURRY_START + (FLURRY_END - FLURRY_START) * Math.pow(p, 0.62) + R(-0.005, 0.005);
    push(t, p, k);
    if (p > 0.6 && k % 2 === 0) push(t + R(0.008, 0.02), p, k + 1);
  }
  cuts.sort((a, b) => a.t - b.t);
  return cuts;
}

/** Cut indices that get a sound (a handful of voices, not one per cut). */
const VOICED: Record<number, { key: string; volume: number; rate: number }> = {
  0: { key: 'vfx_slash', volume: 0.55, rate: 1.12 },
  8: { key: 'card_whoosh', volume: 0.5, rate: 1.35 },
  16: { key: 'vfx_slash', volume: 0.55, rate: 1.26 },
  24: { key: 'vfx_slash', volume: 0.62, rate: 1.42 },
  31: { key: 'vfx_slash', volume: 0.66, rate: 1.6 },
};

const shrineSlash: CinematicDef = {
  id: 'shrine-slash',
  title: 'TEMPIO DEI TAGLI',
  subtitle: 'Sukuna — tagli che non vedi arrivare',
  owner: 'sukuna',
  fn: (ctx, tl) => {
    const { fx, vfx, slab, rest, colors, character } = ctx;
    const blood = mixHex(BLOOD_REF, colors.primary, 0.3);
    const bloodDark = mixHex(blood, '#000000', 0.45);
    const center = rest.position.clone();
    const front = center.clone().setZ(center.z + 0.35);
    const voices: (Voice | null)[] = [];
    let stopHaze: (() => void) | null = null;
    let stopAsh: (() => void) | null = null;
    let frozen = false;
    fx.onDispose(() => {
      if (frozen) vfx.timeScale = 1;
    });

    // built now (invisible) so their shaders compile during the prelude, not mid-flurry
    const shrine = makeShrine(fx, blood);
    const hairA = makeLine(fx, 6.6, 0.006, BONE, 1.4);
    const hairB = makeLine(fx, 6.6, 0.006, blood, 2.0);
    const cuts = buildCuts();

    /* ── 0.00 — the domain closes: darkness, blood haze, the shrine surfaces ── */
    tl.call(() => {
      fx.ambience(0.02, 0.16);
      fx.post('exposure', 0.62, 0.18);
      fx.post('vignette', 1.25, 0.25);
      fx.post('saturation', 0.95, 0.2);
      fx.key({ color: blood, intensity: 0.2, angle: 0.17, duration: 0.2 });
      fx.pedestalGlow(blood, 2.2, 0.25);
      fx.haze(blood, 0.4, 2.6);
      voices.push(fx.sfx('mythic_rumble', { volume: 0.55 }));
      void fx.cameraTo(WIDE, { duration: 0.6, ease: 'power2.inOut' });
      fx.tween(shrine.op, { value: 1, duration: 0.5, ease: 'power2.out' });
      fx.tween(shrine.glow, { value: 1.8, duration: 0.55, ease: 'power2.in' });
      stopHaze = fx.stream({
        rate: 16,
        count: 0,
        at: [0, 0.5, -0.9],
        spread: [3.4, 0.5, 1.8],
        velocity: { dir: [1, 0, 0], cone: Math.PI, speed: [0.05, 0.2] },
        life: [1.2, 1.8],
        size: [1.0, 2.0],
        endScale: 1.5,
        color: [HAZE, DEEP, bloodDark],
        gravity: -0.05,
        shape: 'smoke',
        spin: [-0.4, 0.4],
        intensity: [0.25, 0.45],
      });
      stopAsh = fx.stream({
        rate: 24,
        count: 0,
        at: [0, 0.6, -0.7],
        spread: [3.0, 0.8, 1.6],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.1, 0.35] },
        life: [1.0, 1.6],
        size: [0.025, 0.05],
        color: [blood, bloodDark, '#FF4A3A'],
        gravity: -0.35,
        drag: 0.6,
        shape: 'ember',
        intensity: [1.2, 2.2],
      });
    }, [], 0);

    /* ── 0.07 — four eyes open in the dark ── */
    tl.call(() => {
      const eyes: readonly (readonly [number, number, number, number])[] = [
        [-0.097, 0.061, 0.2, 0],
        [0.044, 0.04, 0.2, 0],
        [-0.088, -0.035, 0.13, 0.06],
        [0.04, -0.05, 0.13, 0.06],
      ];
      const p = new THREE.Vector3();
      for (const [x, y, s, d] of eyes) {
        slabPoint(ctx, x, y, 0.1, p);
        fx.burst({ count: 1, at: p, life: 0.5, size: s, endScale: 0.5, color: blood, shape: 'star', intensity: 4.5, spin: 0.6, delay: d });
        fx.burst({ count: 1, at: p, life: 0.55, size: s * 1.8, endScale: 0.6, color: blood, shape: 'dot', intensity: 1.2, delay: d });
      }
    }, [], EYES);

    /* ── 0.24 — a single red glint ── */
    tl.call(() => {
      voices.push(fx.sfx('mythic_sword_draw', { volume: 0.7, rate: 1.05 }));
      fx.slash(front, { angle: 0.05, length: 5.8, width: 0.016, duration: 0.4, intensity: 3.6, color: blood });
      fx.burst({ count: 1, at: front, life: 0.32, size: 0.55, endScale: 0.2, color: [BONE], shape: 'star', intensity: 4, spin: 2 });
      fx.light(front, { color: blood, intensity: 9, duration: 0.3, distance: 6 });
    }, [], GLINT);

    /* ── 0.40–1.58 — the flurry ── */
    tl.call(() => void fx.cameraTo(CLOSE, { duration: FLURRY_END - 0.62 + 0.04, ease: 'power2.in' }), [], 0.62);
    tl.call(() => fx.haze(blood, 0.45, 1.6), [], 0.95);
    const fire = (c: Cut, i: number): void => {
      const col = c.bone ? BONE : blood;
      fx.slash(c.at, {
        angle: c.angle,
        length: c.len,
        width: c.width,
        duration: c.dur,
        intensity: c.bone ? 2.6 : 3.4,
        color: col,
        facing: c.flat ? 'y' : 'camera',
        curve: c.flat ? 0 : i % 2 ? 0.03 : -0.03,
      });
      fx.burst({
        count: 7,
        at: c.at,
        spread: 0.22,
        velocity: { dir: [0, 1, 0], cone: c.flat ? 0.9 : Math.PI, speed: [1.5, 4.2] },
        life: [0.1, 0.24],
        size: [0.015, 0.03],
        color: [blood, '#FF8A78', BONE],
        drag: 4,
        gravity: 4,
        shape: 'spark',
        stretch: 0.045,
        hot: 1,
        intensity: 3,
        delay: [c.dur * 0.2, c.dur * 0.45],
      });
      if (!c.flat) {
        // space remembers the cut for a moment: a fading hairline (the lattice builds up)
        const ghostCut = makeLine(fx, c.len * 0.82, 0.007, col, 1.5);
        ghostCut.mesh.position.copy(c.at);
        ghostCut.mesh.quaternion.copy(fx.camera.quaternion);
        ghostCut.mesh.rotateZ(c.angle);
        const gt = fx.timeline({ delay: c.dur * 0.3, onComplete: () => fx.remove(ghostCut.mesh) });
        gt.to(ghostCut.op, { value: 0.55, duration: 0.02 });
        gt.to(ghostCut.op, { value: 0, duration: 0.36, ease: 'power2.in' });
      } else {
        // the stone remembers: a fading scar and a few chips
        const scar = makeLine(fx, c.len * 0.78, 0.01, blood, 2.6);
        scar.mesh.position.copy(c.at).setY(c.at.y + 0.003);
        scar.mesh.rotation.set(-Math.PI / 2, 0, c.angle);
        const st = fx.timeline({ delay: c.dur * 0.35, onComplete: () => fx.remove(scar.mesh) });
        st.to(scar.op, { value: 1, duration: 0.03 });
        st.to(scar.op, { value: 0, duration: 0.55, ease: 'power2.in' });
        fx.burst({
          count: 4,
          at: c.at,
          spread: 0.2,
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1.2, 2.6] },
          life: [0.4, 0.7],
          size: [0.03, 0.06],
          color: [ASH, '#5B5650', BONE],
          gravity: 9,
          shape: 'shard',
          spin: [-12, 12],
          blend: 'alpha',
          intensity: 0.9,
        });
      }
      if (i % 3 === 0) fx.light(c.at, { color: col, intensity: 5 + 7 * c.p, duration: 0.1, distance: 4 });
      if (i % 4 === 0) fx.post('chroma', 0.008 + 0.01 * c.p, 0.02);
      fx.shake(0.035 + 0.05 * c.p);
      const base = 1.8 + 0.9 * c.p;
      shrine.glow.value = base + 0.7;
      fx.tween(shrine.glow, { value: base, duration: 0.14, ease: 'power2.out', overwrite: true });
      const v = VOICED[i];
      if (v) voices.push(fx.sfx(v.key, { volume: v.volume, rate: v.rate, pan: THREE.MathUtils.clamp(c.at.x / 3, -0.8, 0.8) }));
    };
    cuts.forEach((c, i) => {
      tl.call(() => fire(c, i), [], c.t);
      if (i % 4 === 0) tl.call(() => fx.post('chroma', 0.002, 0.1), [], c.t + 0.04);
    });

    // four slabs on the table get cut and jump
    const near = [...ctx.tableSlabs]
      .sort(
        (a, b) =>
          Math.hypot(a.group.position.x, a.group.position.z - PEDESTAL.z) -
          Math.hypot(b.group.position.x, b.group.position.z - PEDESTAL.z),
      )
      .slice(0, 4);
    const slabTimes = [0.56, 0.8, 1.02, 1.22];
    near.forEach((ts, i) => {
      tl.call(() => {
        const p = ts.group.position;
        const at = new THREE.Vector3(p.x, p.y + SLAB.D / 2 + 0.015, p.z);
        const angle = (i % 2 ? 1 : -1) * (0.45 + 0.5 * Math.random());
        fx.slash(at, { angle, length: 2.0, width: 0.034, duration: 0.11, intensity: 3.8, color: i === 2 ? BONE : blood, facing: 'y' });
        fx.jolt(ts.group, { height: 0.15, tilt: 0.16, duration: 0.5, delay: 0.03 });
        fx.burst({
          count: 14,
          at,
          spread: 0.3,
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1.8, 4.5] },
          life: [0.15, 0.3],
          size: [0.018, 0.034],
          color: [blood, '#FF8A78', BONE],
          drag: 3.5,
          gravity: 5,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
          delay: 0.03,
        });
        fx.burst({
          count: 6,
          at,
          spread: 0.3,
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1.4, 2.8] },
          life: [0.45, 0.7],
          size: [0.03, 0.055],
          color: [BONE, ASH],
          gravity: 9,
          shape: 'shard',
          spin: [-12, 12],
          blend: 'alpha',
          intensity: 0.9,
        });
      }, [], slabTimes[i]!);
    });

    /* ── 1.62 — STOP. Silence. The cut has already happened. ── */
    tl.call(() => {
      for (const v of voices) v?.stop(0.03);
      stopHaze?.();
      stopAsh?.();
      fx.shake(-1); // kill the accumulated rumble: dead still
      frozen = true;
      vfx.timeScale = 0.03;
      fx.post('exposure', 0.34, 0.05);
      fx.post('chroma', 0, 0.05);
      fx.post('saturation', 0.3, 0.06);
      fx.key({ intensity: 0.04, duration: 0.05 });
      fx.tween(shrine.glow, { value: 0.6, duration: 0.06, overwrite: true });
      fx.tween(shrine.edge, { value: 0.45, duration: 0.15, ease: 'power1.in' });
      void fx.cameraTo(CREEP, { duration: 0.2, ease: 'sine.out' });
      const q = fx.camera.quaternion;
      for (const [hl, a] of [
        [hairA, XA],
        [hairB, XB],
      ] as const) {
        hl.mesh.position.copy(front);
        hl.mesh.quaternion.copy(q);
        hl.mesh.rotateZ(a);
        fx.tween(hl.op, { value: 0.6, duration: 0.14, ease: 'power1.in' });
      }
    }, [], STOP);

    /* ── 1.78 — DISMANTLE (first stroke) ── */
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const sparksAlong = (angle: number, tint: string): void => {
      right.set(1, 0, 0).applyQuaternion(fx.camera.quaternion);
      up.set(0, 1, 0).applyQuaternion(fx.camera.quaternion);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      for (let s = -2.4; s <= 2.41; s += 0.6) {
        const at = front.clone().addScaledVector(right, ca * s).addScaledVector(up, sa * s);
        fx.burst({
          count: 6,
          at,
          spread: 0.08,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 5] },
          life: [0.15, 0.35],
          size: [0.02, 0.04],
          color: [tint, BONE, '#FFF4E0'],
          drag: 3,
          gravity: 4,
          shape: 'spark',
          stretch: 0.06,
          hot: 1,
          intensity: 3.2,
        });
        fx.burst({
          count: 2,
          at,
          spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.6] },
          life: [0.6, 0.95],
          size: [0.1, 0.2],
          endScale: 2,
          color: [BONE, '#E4D8C6'],
          drag: 2,
          gravity: -0.1,
          shape: 'smoke',
          spin: [-0.8, 0.8],
          blend: 'alpha',
          intensity: [0.3, 0.45],
        });
      }
    };
    tl.call(() => {
      frozen = false;
      vfx.timeScale = 1;
      fx.sfx(character.vfx.sfxKey || 'vfx_slash', { volume: 1, rate: 0.84 });
      fx.sfx('clash_hit', { volume: 0.8 });
      fx.slash(front, { angle: XA, length: 7.6, width: 0.085, duration: 0.3, intensity: 3.6, color: BONE, curve: 0.04 });
      hairA.inten.value = 5;
      hairA.op.value = 1;
      fx.tween(hairA.op, { value: 0, duration: 0.3, ease: 'power2.in' });
      fx.post('exposure', 0.5, 0.04);
      fx.post('chroma', 0.022, 0.02);
      fx.hitStop(0.08, 0.05);
      fx.shake(0.5);
      fx.fov(6);
      fx.light(front.clone().add(new THREE.Vector3(0, 0.55, 0.45)), { color: BONE, intensity: 9, duration: 0.3 });
      sparksAlong(XA, BONE);
      void fx.cameraTo(BLOWN, { duration: 0.16, ease: 'power3.out' });
    }, [], CUT1);

    reveal(ctx, tl, CUT1 + 0.01);
    enterFrom(ctx, tl, CUT1 + 0.01, { offset: [0, 0, 0.3], rot: [0, 0, 0.12], scale: 1.12, duration: 0.42, ease: 'expo.out' });

    /* ── 1.83 — the crossing stroke: the domain is dismantled ── */
    tl.call(() => {
      fx.slash(front, { angle: XB, length: 7.6, width: 0.08, duration: 0.3, intensity: 3.8, color: blood, curve: -0.04 });
      hairB.inten.value = 5;
      hairB.op.value = 1;
      fx.tween(hairB.op, { value: 0, duration: 0.3, ease: 'power2.in' });
      fx.sfx('vfx_slash', { volume: 0.85, rate: 0.95 });
      fx.flash(blood, 0.14, 0.12);
      fx.post('exposure', 0.95, 0.08);
      fx.post('saturation', 1.12, 0.16);
      fx.hitStop(0.05, 0.08);
      fx.shake(0.35);
      fx.light(center.clone().setZ(center.z - 0.7), { color: blood, intensity: 26, duration: 0.55 });
      fx.shockwave(front, { color: blood, radius: 2.3, duration: 0.38, facing: 'camera', intensity: 1.6, thickness: 0.03 });
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: BONE, radius: 3.0, duration: 0.55, facing: 'y', intensity: 1.6 });
      fx.pedestalKick(10, 1.0);
      fx.pedestalGlow(blood, 3.5, 0.1);
      fx.sfx('mythic_glass', { volume: 0.45, rate: 0.92 });
      sparksAlong(XB, blood);

      // the shrine falls apart along the X
      shrine.edge.value = 3.2;
      fx.tween(shrine.edge, { value: 0, duration: 0.45, ease: 'power2.in' });
      shrine.glow.value = 2.2;
      fx.tween(shrine.glow, { value: 0, duration: 0.55, ease: 'power2.in', overwrite: true });
      fx.tween(shrine.op, { value: 0, duration: 0.45, delay: 0.1, ease: 'power2.in' });
      for (const pc of shrine.pieces) {
        const d = 0.5 * SH_S;
        fx.tween(pc.mesh.position, {
          x: shrine.base.x + pc.dir.x * d,
          y: shrine.base.y + pc.dir.y * d - 0.12 * SH_S,
          duration: 0.85,
          ease: 'power3.out',
        });
        fx.tween(pc.mesh.rotation, { z: pc.spin, duration: 0.85, ease: 'power2.out' });
      }

      // bone-white dust: the slab is carved out of the domain, its edges smoke
      const edgeAt = new THREE.Vector3();
      for (const [ex, ey, sx, sy, dx, dy] of [
        [-0.5, 0, 0.04, 0.78, -1, 0],
        [0.5, 0, 0.04, 0.78, 1, 0],
        [0, 0.8, 0.48, 0.04, 0, 1],
        [0, -0.8, 0.48, 0.04, 0, -1],
      ] as const) {
        slabPoint(ctx, ex, ey, 0.04, edgeAt);
        fx.burst({
          count: ey === 0 ? 14 : 9,
          at: edgeAt,
          spread: [sx, sy, 0.05],
          velocity: { dir: [dx, dy * 0.8 + 0.2, 0.15], cone: 0.55, speed: [0.5, 1.5] },
          life: [0.8, 1.25],
          size: [0.14, 0.3],
          endScale: 2.4,
          color: [BONE, '#E4D8C6', ASH],
          drag: 2.2,
          gravity: -0.12,
          shape: 'smoke',
          spin: [-0.6, 0.6],
          blend: 'alpha',
          intensity: [0.42, 0.62],
        });
      }
      fx.burst({
        count: 24,
        at: center,
        spread: [0.5, 0.8, 0.08],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 3.5] },
        life: [0.6, 1.1],
        size: [0.025, 0.06],
        color: [BONE, ASH, '#D9CDBB'],
        drag: 1,
        gravity: 8,
        shape: 'shard',
        spin: [-14, 14],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 70,
        at: center,
        spread: 1.0,
        velocity: { radial: [0.3, 1.4] },
        life: [0.9, 1.6],
        size: [0.01, 0.022],
        color: [BONE, '#FFF4E0'],
        drag: 1.4,
        gravity: 0.3,
        shape: 'dot',
        intensity: 2.2,
      });
      fx.haze(BONE, 0.8, 1.2);
      fx.ambience(0.1, 0.2);
      fx.key({ color: BONE, intensity: 0.8, angle: 0.26, duration: 0.25 });
    }, [], CUT2);

    tl.call(() => fx.post('chroma', 0, 0.35), [], CUT2 + 0.06);

    /* ── aftermath ── */
    tl.call(() => {
      void fx.cameraTo('mythic', { duration: 0.62, ease: 'power2.inOut' });
      fx.post('exposure', 1, 0.4);
      fx.ambience(0.45, 0.5);
    }, [], 1.98);
    rattle(ctx, tl, 2.0, 0.018, 0.2, 6);
    tl.call(() => slab.sweep(0.5, 2.0), [], 2.04);
    tl.call(() => {
      const p = new THREE.Vector3();
      for (const [x, y] of [
        [-0.097, 0.061],
        [0.044, 0.04],
      ] as const) {
        slabPoint(ctx, x, y, 0.1, p);
        fx.burst({ count: 1, at: p, life: 0.42, size: 0.26, endScale: 0.2, color: blood, shape: 'star', intensity: 5, spin: 1.2 });
      }
      slab.pulse(2.4, 0.6);
    }, [], 2.12);

    settle(ctx, tl, SETTLE, 0.2);
    tl.to({}, { duration: 0.05 }, '>');
  },
};

export default shrineSlash;
