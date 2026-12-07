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
  length,
  atan,
  floor,
  fract,
  mod,
  hash,
  smoothstep,
  mix,
  texture,
  positionLocal,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { Voice } from '../../engine/AudioManager';
import type { FxScope } from '../VFXManager';
import { reveal, settle, mixHex } from '../choreo';
import { SLAB, PEDESTAL } from '../../engine/layout';

/**
 * INFERNO IN UN ISTANTE — Akuma (Street Fighter), Shun Goku Satsu. ~2.56 s (+0.45 s director prelude).
 *
 * 0.00  Satsui no Hado: the vault sinks into a violet dusk, a low rumble rolls under the table.
 * 0.10  ASHURA SENKU. The slab shimmers in at the far left and glides to the pedestal like a ghost:
 *       rigid, leaning into the motion, never touching the ground. Violet mist boils off the basalt
 *       under it, embers peel away behind it and dark-purple afterimages are left hanging in the air
 *       every few frames. Halfway it blinks out and reappears further on (the teleport), leaving a
 *       bright echo behind. A violet carry light travels with it; the camera tracks it low.
 * 0.72  THE GRAB. Hard cut to a close-up, the slab lunges at the lens (the viewer is the opponent),
 *       the room's edges flush blood red, the darkness inhales.
 * 0.80  CUT TO BLACK. Room, key lamp and pedestal to zero, exposure crushed, every sound cut.
 * 0.90  The beating: 13 hits in an accelerating machine-gun rhythm, each one a jagged white or red
 *       hit-spark at a random spot around the slab, a strobe of light that catches the slab in a
 *       different pose every time, a spray of sparks, a crack of sound (punches, impacts, glass), a
 *       one-frame hit-stop, a screen strobe and a punch of the camera itself.
 * 1.62  The 14th, the KO (Akuma's own SFX): a huge white-to-blood star, a 0.1 s freeze, a white then
 *       red flash, a refraction ring, the camera knocked back. Then black and silence.
 * 1.78  HEAVEN. In the dark the kanji 天 is written stroke by stroke in molten red-white brush ink,
 *       huge behind the slab, sparks spraying from the brush tip; the same kanji burns on the back of
 *       the slab, which now stands with its back to us (Akuma's pose). A blood-red rim light rises
 *       behind it, the dust of the beating hangs in the air and settles, the two nearest slabs on
 *       the table collapse with a puff of dust (the victims).
 * 1.86  The Satsui no Hado aura ignites: dark violet-red flames lick up around the slab's outline.
 * 1.98  The slab turns to face us while the camera cranes up; the room's light returns in deep red,
 *       the portrait reads under a warm key with 天 still glowing behind it. Settle by 2.48.
 * (Real time runs ~0.27 s longer than the timeline because of the hit-stops.)
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

const BLOOD = '#B3121C';
const VIOLET = '#7A2BB0';
const VIOLET_HOT = '#C27BFF';
const VIOLET_DEEP = '#2E0A45';
const PLUM = '#4A0F2E';
const HOT = '#FFF1E6';
const EMBER = '#FF4A2E';
const DUST = '#8A7D72';
const DUST_DARK = '#4E4540';
const WARM_KEY = '#FFE9CF';

/* ── timeline anchors (seconds, from the end of the director prelude) ── */
const T_GLIDE = 0.1;
const GLIDE_DUR = 0.6;
const T_BLINK = 0.4;
const T_GRAB = 0.72;
const T_BLACK = 0.8;
const HIT0 = 0.9;
const HIT_END = 1.52;
const N_HITS = 13;
const T_KO = 1.62;
const T_SWAP = 1.7;
const T_HEAVEN = 1.78;
const WRITE_DUR = 0.3;
const T_AURA = 1.86;
const T_TURN = 1.98;
const TURN_DUR = 0.32;
const T_SETTLE = 2.32;

/** Exposure of the blackout: the hit-sparks are HDR enough to read through it, the room is not. */
const DARK = 0.1;

/* ── camera ── */
/** Low tracking shot from the front-left, picking the slab up as it glides in. */
const GLIDE: CameraPose = { position: [-2.5, 1.34, 3.95], target: [-1.35, 1.22, -0.5], fov: 40 };
/** …panning with it to the pedestal. */
const TRACK: CameraPose = { position: [-0.55, 1.5, 3.85], target: [0, 1.36, -0.55], fov: 38 };
/** Hard cut: the grab. */
const GRAB: CameraPose = { position: [0, 1.56, 3.05], target: [0, 1.44, -0.55], fov: 40 };
/** Low and wide: the back-turned slab against Heaven. */
const HEAVEN: CameraPose = { position: [0, 1.32, 5.0], target: [0, 1.75, -0.55], fov: 44 };
const HEAVEN_PUSH: CameraPose = { position: [0, 1.38, 4.62], target: [0, 1.74, -0.55], fov: 43 };
/** The turn ends here: looking down ~11° on the slab so the glass mirrors the dark table. */
const FINAL: CameraPose = { position: [0, 2.42, 4.5], target: [0, 1.48, -0.55], fov: 41 };

/* ── the sky kanji (world units) ── */
const KS = 4.6;
const KY = PEDESTAL.slabY + 0.63;
const KZ = PEDESTAL.z - 2.45;
/** In the high FINAL shot Heaven sinks and shrinks with the camera rise, so its top stroke stays
 *  just above the slab, under the HUD title band, instead of climbing behind the title. */
const KS_FINAL = 3.6;
const KY_FINAL = PEDESTAL.slabY - 0.22;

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

const sstep = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide, depthTest = true): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest,
      fog: false,
      side,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   天 — brush-written kanji
   Four strokes (plus the flick of the last one) laid down as overlapping elliptical brush stamps on a
   1024² canvas. R = ink, G = 1 − writing progress (stroke order, weighted by length, with a pause for
   each brush lift). Stamps are composited with 'lighten', so where strokes cross the EARLIEST progress
   wins and a later stroke never punches a hole in an earlier one. Progress = 1 − G / R stays exact at
   anti-aliased edges and in the blurred mip levels, which the shader uses for the white-hot core and
   the halo. No font involved: it reads the same on every system.
   ══════════════════════════════════════════════════════════════════════════ */

interface Brush {
  /** Cubic Bézier control points, design units (0..1, y down). */
  pts: readonly (readonly [number, number])[];
  /** Brush radius along the stroke (design units). */
  r: (t: number) => number;
  /** Progress pause before the stroke (brush lift). */
  gap: number;
  /** Dry-brush streaks (kasure) on the tail. */
  dry?: boolean;
}

const TEN: readonly Brush[] = [
  // 一 top horizontal: press, thin body, a knob at the end (tome)
  {
    pts: [
      [0.25, 0.238],
      [0.4, 0.216],
      [0.6, 0.204],
      [0.752, 0.222],
    ],
    r: (t) => 0.023 + 0.015 * Math.exp(-t * 12) + 0.013 * sstep(0.8, 1, t),
    gap: 0,
  },
  // 一 long horizontal
  {
    pts: [
      [0.11, 0.478],
      [0.34, 0.456],
      [0.66, 0.442],
      [0.892, 0.458],
    ],
    r: (t) => 0.026 + 0.017 * Math.exp(-t * 12) + 0.015 * sstep(0.82, 1, t),
    gap: 0.05,
  },
  // 丿 left-falling sweep: heavy start, tapering to a hair
  {
    pts: [
      [0.502, 0.205],
      [0.512, 0.47],
      [0.43, 0.72],
      [0.118, 0.892],
    ],
    r: (t) => 0.004 + 0.03 * Math.pow(1 - t, 0.85) + 0.01 * Math.exp(-t * 14),
    gap: 0.05,
    dry: true,
  },
  // ㇏ right-falling: swelling…
  {
    pts: [
      [0.515, 0.5],
      [0.6, 0.625],
      [0.72, 0.785],
      [0.884, 0.862],
    ],
    r: (t) => 0.012 + 0.031 * sstep(0, 0.9, t),
    gap: 0.05,
  },
  // …and the flick (harai)
  {
    pts: [
      [0.884, 0.862],
      [0.91, 0.866],
      [0.94, 0.87],
      [0.968, 0.874],
    ],
    r: (t) => 0.002 + 0.041 * Math.pow(1 - t, 1.4),
    gap: 0,
    dry: true,
  },
];

/** Ink droplets flicked off the brush: [x, y, radius, stroke, t]. */
const SPLATS: readonly (readonly [number, number, number, number, number])[] = [
  [0.088, 0.502, 0.007, 1, 0],
  [0.232, 0.262, 0.005, 0, 0],
  [0.985, 0.858, 0.004, 4, 1],
  [0.1, 0.91, 0.005, 2, 1],
];

function bez(p: Brush['pts'], t: number, out: [number, number]): [number, number] {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  out[0] = a * p[0]![0] + b * p[1]![0] + c * p[2]![0] + d * p[3]![0];
  out[1] = a * p[0]![1] + b * p[1]![1] + c * p[2]![1] + d * p[3]![1];
  return out;
}

interface KanjiTex {
  tex: THREE.CanvasTexture;
  /** Brush-tip path (design units) and its writing progress, for the sparks that follow the brush. */
  xs: Float32Array;
  ys: Float32Array;
  gs: Float32Array;
}

function kanjiTexture(fx: FxScope): KanjiTex {
  const px = 1024;
  const cv = document.createElement('canvas');
  cv.width = px;
  cv.height = px;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#000000';
  g.fillRect(0, 0, px, px);

  const pt: [number, number] = [0, 0];
  const pv: [number, number] = [0, 0];
  const pn: [number, number] = [0, 0];
  const lens = TEN.map((s) => {
    let len = 0;
    bez(s.pts, 0, pv);
    for (let i = 1; i <= 64; i++) {
      bez(s.pts, i / 64, pt);
      len += Math.hypot(pt[0] - pv[0], pt[1] - pv[1]);
      pv[0] = pt[0];
      pv[1] = pt[1];
    }
    return len;
  });
  const total = lens.reduce((a, b) => a + b, 0) + TEN.reduce((a, s) => a + s.gap, 0);
  const g0s: number[] = [];
  const g1s: number[] = [];
  const xs: number[] = [];
  const ys: number[] = [];
  const gs: number[] = [];
  const ink = (gp: number): string => `rgb(255,${Math.round((1 - gp) * 255)},0)`;

  let cum = 0;
  TEN.forEach((s, i) => {
    cum += s.gap;
    const len = lens[i]!;
    const g0 = cum / total;
    const g1 = (cum + len) / total;
    g0s.push(g0);
    g1s.push(g1);
    cum += len;
    const n = Math.max(8, Math.ceil((len * px) / 1.5));
    g.globalCompositeOperation = 'lighten';
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      bez(s.pts, t, pt);
      const r = s.r(t) * px;
      const gp = g0 + (g1 - g0) * t;
      g.fillStyle = ink(gp);
      g.beginPath();
      g.ellipse(pt[0] * px, pt[1] * px, r, r * 0.84, -0.6, 0, Math.PI * 2);
      g.fill();
      if (k % 5 === 0 || k === n) {
        xs.push(pt[0]);
        ys.push(pt[1]);
        gs.push(gp);
      }
    }
    if (s.dry) {
      // kasure: the brush runs dry on the tail, splitting into streaks (scales R and G alike: progress kept)
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      g.lineWidth = 2.2;
      for (const off of [-0.62, -0.22, 0.3, 0.68]) {
        g.beginPath();
        for (let k = 0; k <= 40; k++) {
          const t = 0.45 + (0.55 * k) / 40;
          bez(s.pts, t, pt);
          bez(s.pts, Math.max(0, t - 0.01), pv);
          bez(s.pts, Math.min(1, t + 0.01), pn);
          const dx = pn[0] - pv[0];
          const dy = pn[1] - pv[1];
          const dl = Math.hypot(dx, dy) || 1;
          const o = off * s.r(t);
          const x = (pt[0] - (dy / dl) * o) * px;
          const y = (pt[1] + (dx / dl) * o) * px;
          if (k === 0) g.moveTo(x, y);
          else g.lineTo(x, y);
        }
        g.stroke();
      }
    }
  });
  g.globalCompositeOperation = 'lighten';
  for (const [x, y, r, si, t] of SPLATS) {
    g.fillStyle = ink(g0s[si]! + (g1s[si]! - g0s[si]!) * t);
    g.beginPath();
    g.arc(x * px, y * px, r * px, 0, Math.PI * 2);
    g.fill();
  }
  g.globalCompositeOperation = 'source-over';

  const tex = fx.track(new THREE.CanvasTexture(cv));
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return { tex, xs: Float32Array.from(xs), ys: Float32Array.from(ys), gs: Float32Array.from(gs) };
}

/** Index of the last brush-tip sample written at progress `v`. */
function tipIndex(gs: Float32Array, v: number): number {
  let lo = 0;
  let hi = gs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (gs[mid]! <= v) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

interface KanjiShared {
  tex: THREE.CanvasTexture;
  /** Writing progress 0..1 (the brush front). */
  write: FU;
  /** 1 = freshly written (white-hot), cools towards red. */
  heat: FU;
  clock: FU;
  red: CU;
  deep: CU;
}

interface KanjiMat {
  mat: THREE.MeshBasicNodeMaterial;
  op: FU;
  inten: FU;
}

/** Molten-ink material: one graph, built for the sky kanji and the one on the slab's back. */
function kanjiMat(fx: FxScope, k: KanjiShared): KanjiMat {
  const op = uniform(0);
  const inten = uniform(0);
  const mat = additiveMat(fx, THREE.FrontSide);
  const t0 = texture(k.tex, uv());
  const t3 = texture(k.tex, uv()).level(float(3));
  const t5 = texture(k.tex, uv()).level(float(5));
  const ink = t0.r;
  const prog = float(1).sub(t0.g.div(max(t0.r, 0.004)));
  const shown = ink.mul(smoothstep(k.write, k.write.sub(0.012), prog));
  // the brush front burns white
  const front = smoothstep(k.write.sub(0.06), k.write.sub(0.008), prog).mul(shown);
  // thick parts of the strokes keep a white core, thin parts and edges stay blood red
  const core = smoothstep(0.5, 0.9, t3.r).mul(shown);
  const haloProg = float(1).sub(t5.g.div(max(t5.r, 0.004)));
  const halo = t5.r.mul(float(1).sub(ink)).mul(smoothstep(k.write, k.write.sub(0.05), haloProg));
  const n = mx_noise_float(vec3(uv().mul(8.0), k.clock.mul(1.4))).mul(0.5).add(0.5);
  const molten = n.mul(0.5).add(0.75);
  const white = vec3(1.0, 0.95, 0.9);
  const body = mix(k.red, white, core.mul(k.heat.mul(0.6).add(0.25)).min(1.0));
  mat.colorNode = body
    .mul(molten)
    .add(white.mul(front.mul(2.5)))
    .mul(inten)
    .add(k.deep.mul(halo.mul(inten).mul(0.9)));
  mat.opacityNode = shown.add(halo.mul(0.55)).min(1.0).mul(op);
  return { mat, op, inten };
}

/* ══════════════════════════════════════════════════════════════════════════
   Hit-spark: a jagged fighting-game impact star (12 rays of hashed length, white-hot core,
   a shock ring). Drawn on top of everything so it reads in the blackout.
   ══════════════════════════════════════════════════════════════════════════ */

const RAYS = 12;

interface Star {
  mesh: THREE.Mesh;
  inten: FU;
  rot: FU;
  seed: FU;
  ring: FU;
  tint: CU;
}

function makeStar(fx: FxScope): Star {
  const inten = uniform(0);
  const rot = uniform(0);
  const seed = uniform(0);
  const ring = uniform(0.2);
  const tint = uniform(new THREE.Color(HOT));
  const mat = additiveMat(fx, THREE.DoubleSide, false);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  // + 4 turns keeps the angle positive, so the ray index wraps cleanly across the atan seam
  const kk = atan(q.y, q.x).add(rot).mul(RAYS / (Math.PI * 2)).add(RAYS * 4);
  const len = hash(mod(floor(kk), RAYS).add(seed)).mul(0.62).add(0.38);
  const rf = float(1).sub(abs(fract(kk).sub(0.5)).mul(2.0));
  const ray = rf.pow(r.mul(28.0).add(4.0)).mul(smoothstep(len, len.mul(0.1), r));
  const core = smoothstep(0.3, 0.0, r).pow(1.5);
  const shock = smoothstep(0.045, 0.0, abs(r.sub(ring))).mul(float(1).sub(ring).max(0.0)).mul(0.7);
  const white = vec3(1.0, 0.97, 0.94);
  mat.colorNode = mix(tint, white, core.add(ray.mul(0.3)).min(1.0)).mul(inten);
  mat.opacityNode = core.add(ray).add(shock).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  mesh.scale.setScalar(0.001);
  fx.add(mesh);
  return { mesh, inten, rot, seed, ring, tint };
}

/* ══════════════════════════════════════════════════════════════════════════
   Satsui no Hado: flames licking up from the slab's outline (slab-local, parented to the body).
   The interior is masked, so the aura reads whichever side of the slab faces the camera.
   ══════════════════════════════════════════════════════════════════════════ */

const AURA_W = 2.9;
const AURA_H = 3.9;
const AURA_CY = 0.55;

interface Aura {
  mesh: THREE.Mesh;
  reach: FU;
  op: FU;
}

function makeAura(fx: FxScope, parent: THREE.Object3D, clock: FU, pal: { hot: string; red: string; violet: string }): Aura {
  const reach = uniform(0);
  const op = uniform(0);
  const inten = uniform(2.3);
  const cHot = uniform(new THREE.Color(pal.hot));
  const cRed = uniform(new THREE.Color(pal.red));
  const cViolet = uniform(new THREE.Color(pal.violet));
  const mat = additiveMat(fx, THREE.DoubleSide);
  const p = positionLocal.xy;
  const cr = 0.07;
  const q = abs(p).sub(vec2(SLAB.W / 2 - cr, SLAB.H / 2 - cr));
  const d = length(max(q, vec2(0.0, 0.0))).add(min(max(q.x, q.y), 0.0)).sub(cr);
  // tongues reach much farther up than sideways or down
  const hf = smoothstep(-0.9, 1.3, p.y);
  const nA = mx_noise_float(vec3(p.x.mul(3.1), p.y.mul(1.05).sub(clock.mul(2.7)), 1.7)).mul(0.5).add(0.5);
  const nB = mx_noise_float(vec3(p.x.mul(6.8), p.y.mul(2.2).sub(clock.mul(4.4)), 5.3)).mul(0.5).add(0.5);
  const tongue = nA.mul(0.62).add(nB.mul(0.38)).pow(1.6);
  const R = reach.mul(tongue.mul(2.4).add(0.14)).mul(hf.mul(2.2).add(0.8)).max(0.002);
  const outside = smoothstep(-0.005, 0.03, d);
  const flame = smoothstep(R, R.mul(0.3), d).mul(outside);
  const hot = smoothstep(R.mul(0.3).add(0.02), 0.0, d).mul(outside);
  const wisp = smoothstep(0.25, 0.75, mx_noise_float(vec3(p.x.mul(9.5), p.y.mul(0.75).sub(clock.mul(3.8)), 9.1)).mul(0.5).add(0.5))
    .mul(0.7)
    .add(0.3);
  // red-hot at the outline, blood red through the body, dark violet at the tips
  const depth = smoothstep(0.0, R, d);
  const col = mix(mix(cHot, cRed, smoothstep(0.0, 0.3, depth)), cViolet, smoothstep(0.3, 0.95, depth));
  const border = smoothstep(AURA_W / 2, AURA_W / 2 - 0.35, abs(p.x))
    .mul(smoothstep(AURA_CY + AURA_H / 2, AURA_CY + AURA_H / 2 - 0.9, p.y))
    .mul(smoothstep(AURA_CY - AURA_H / 2, AURA_CY - AURA_H / 2 + 0.3, p.y));
  mat.colorNode = col.mul(inten);
  mat.opacityNode = flame.mul(wisp).mul(0.7).add(hot.mul(0.45)).min(1.0).mul(border).mul(op);
  const geo = new THREE.PlaneGeometry(AURA_W, AURA_H);
  geo.translate(0, AURA_CY, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = -(SLAB.D / 2 + 0.03);
  mesh.renderOrder = 19;
  mesh.frustumCulled = false;
  fx.add(mesh, parent);
  return { mesh, reach, op };
}

/* ══════════════════════════════════════════════════════════════════════════
   The beating in the dark
   ══════════════════════════════════════════════════════════════════════════ */

const HIT_KEYS = ['clash_hit', 'vfx_impact', 'clash_hit', 'mythic_punch', 'clash_crack'] as const;

interface Hit {
  t: number;
  /** 0..1 through the barrage. */
  p: number;
  at: THREE.Vector3;
  /** Spark direction (away from the slab, towards the lens). */
  dir: THREE.Vector3;
  size: number;
  white: boolean;
  seed: number;
  spin: number;
  key: string;
  rate: number;
  vol: number;
  flash: number;
  kick: readonly [number, number, number];
  /** Strobe glimpse of the slab: body position xyz + rotation xyz. */
  pose: readonly [number, number, number, number, number, number];
}

function buildHits(c: THREE.Vector3): Hit[] {
  const rng = mulberry32(0x7e5a75);
  const R = (a: number, b: number): number => a + (b - a) * rng();
  const out: Hit[] = [];
  const toLens = new THREE.Vector3(0, 0.1, 0.7);
  for (let k = 0; k < N_HITS; k++) {
    const p = k / (N_HITS - 1);
    // concave time map → the intervals shrink: the rhythm accelerates
    const t = HIT0 + (HIT_END - HIT0) * Math.pow(p, 0.8);
    const side = k % 2 ? 1 : -1;
    const onGlass = k % 4 === 2;
    const at = new THREE.Vector3(
      c.x + (onGlass ? R(-0.25, 0.25) : side * R(0.4, 1.2)),
      c.y + R(-0.7, 0.85),
      c.z + (onGlass ? 0.42 : R(0.05, 0.75)),
    );
    const dir = at.clone().sub(c).setZ(0).normalize().add(toLens).normalize();
    const heavy = k % 5 === 3;
    out.push({
      t,
      p,
      at,
      dir,
      size: R(0.55, 1.0) * (onGlass ? 1.2 : 1),
      white: k % 3 !== 1,
      seed: R(0, 100),
      spin: R(0, Math.PI * 2),
      key: HIT_KEYS[k % HIT_KEYS.length]!,
      rate: (heavy ? 1.35 : 1.0) + 0.3 * p + R(-0.04, 0.04),
      vol: heavy ? 0.42 : R(0.5, 0.65),
      flash: R(0.06, 0.1) + 0.04 * p,
      kick: [R(-0.03, 0.03), R(-0.025, 0.025), R(-0.01, 0.03)],
      pose: [R(-0.08, 0.08), R(-0.06, 0.06), R(0.05, 0.3), R(-0.1, 0.1), R(-0.18, 0.18), R(-0.16, 0.16)],
    });
  }
  return out;
}

const ragingDemon: CinematicDef = {
  id: 'raging-demon',
  title: 'INFERNO IN UN ISTANTE',
  subtitle: 'Akuma — Quattordici colpi al buio. Il Cielo firma.',
  owner: 'akuma',
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const signatureKey = character.vfx.sfxKey || 'mythic_punch';
    const blood = mixHex(BLOOD, colors.primary, 0.25);
    const crimson = mixHex(colors.secondary, BLOOD, 0.3);
    const center = rest.position.clone();
    const voices: (Voice | null)[] = [];
    const say = (v: Voice | null): void => {
      voices.push(v);
    };
    const hush = (fade: number): void => {
      for (const v of voices) v?.stop(fade);
      voices.length = 0;
    };

    // shared shader clock on the scaled dt: flames and molten ink freeze with the hit-stops
    const clock = uniform(0);
    fx.onUpdate((dt) => {
      clock.value += dt;
    });

    // built now (invisible) so their programs compile during the prelude, not in the blackout
    const stars = Array.from({ length: 6 }, () => makeStar(fx));
    const koStar = makeStar(fx);
    const kt = kanjiTexture(fx);
    const ink: KanjiShared = {
      tex: kt.tex,
      write: uniform(0),
      heat: uniform(1),
      clock,
      red: uniform(new THREE.Color(crimson)),
      deep: uniform(new THREE.Color(PLUM)),
    };
    const sky = kanjiMat(fx, ink);
    const skyMesh = new THREE.Mesh(new THREE.PlaneGeometry(KS, KS), sky.mat);
    skyMesh.position.set(center.x, KY, KZ);
    skyMesh.renderOrder = -1;
    skyMesh.frustumCulled = false;
    fx.add(skyMesh);
    // the same kanji on the slab's back, like the one on Akuma's gi
    const back = kanjiMat(fx, ink);
    const backGeo = new THREE.PlaneGeometry(0.74, 0.74);
    backGeo.rotateY(Math.PI);
    const backMesh = new THREE.Mesh(backGeo, back.mat);
    backMesh.position.set(0, 0.14, -(SLAB.D / 2 + 0.016));
    backMesh.renderOrder = 21;
    backMesh.frustumCulled = false;
    fx.add(backMesh, slab.body);
    const aura = makeAura(fx, slab.body, clock, { hot: '#FF7A5A', red: mixHex(blood, crimson, 0.4), violet: '#6A1FA8' });
    const hits = buildHits(center);

    const sx = center.x - 3.8;
    const sy = center.y - 0.3;
    const sz = center.z + 0.35;
    const mistAt = new THREE.Vector3();
    const tipAt = new THREE.Vector3();
    let stopMist: (() => void) | null = null;
    let stopTrail: (() => void) | null = null;
    let stopEmbers: (() => void) | null = null;
    let unTrack: (() => void) | null = null;
    let unTip: (() => void) | null = null;

    /* ── 0.00 — Satsui no Hado: the vault sinks into a violet dusk ── */
    tl.call(() => {
      fx.ambience(0.05, 0.3);
      fx.post('exposure', 0.8, 0.3);
      fx.post('saturation', 0.92, 0.3);
      fx.post('vignette', 1.15, 0.3);
      fx.key({ color: mixHex(VIOLET, blood, 0.45), intensity: 0.4, angle: 0.24, duration: 0.3 });
      fx.pedestalGlow(VIOLET, 1.4, 0.3);
      fx.edgeGlow(VIOLET_DEEP, 0.3, 0.4);
      fx.haze(VIOLET, 0.5, 1.4);
      say(fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.78 }));
      void fx.cameraTo(GLIDE, { duration: 0.22, ease: 'power2.out' });
    }, [], 0);

    /* ── 0.10 — ASHURA SENKU ── */
    reveal(ctx, tl, T_GLIDE);
    // it shimmers in rather than appearing
    tl.set(slab.group, { visible: false }, T_GLIDE + 0.025);
    tl.set(slab.group, { visible: true }, T_GLIDE + 0.05);
    tl.fromTo(
      slab.group.position,
      { x: sx, y: sy, z: sz },
      { x: center.x, y: center.y, z: center.z, duration: GLIDE_DUR, ease: 'power1.inOut', immediateRender: false },
      T_GLIDE,
    );
    // rigid, leaning into the glide, turned a little towards where it is going
    tl.fromTo(
      slab.group.rotation,
      { x: rest.rotation.x + 0.05, y: rest.rotation.y + 0.38, z: rest.rotation.z - 0.13 },
      { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration: GLIDE_DUR, ease: 'power2.inOut', immediateRender: false },
      T_GLIDE,
    );
    tl.to(slab.body.position, { y: 0.035, duration: GLIDE_DUR / 2, ease: 'sine.inOut', yoyo: true, repeat: 1 }, T_GLIDE);
    // the teleport blink
    tl.set(slab.group, { visible: false }, T_BLINK);
    tl.set(slab.group, { visible: true }, T_BLINK + 0.045);

    tl.call(() => {
      say(fx.sfx('vfx_stealth', { volume: 0.7, rate: 0.85 }));
      say(fx.sfx('card_whoosh', { volume: 0.4, rate: 0.6, delay: 0.04 }));
      const carry = fx.light([sx, sy + 0.35, sz + 0.9], { color: VIOLET, intensity: 16, distance: 5, attack: 0.12, duration: 0.62 });
      unTrack = fx.onUpdate(() => {
        const p = slab.group.position;
        const onDisc = Math.hypot(p.x - pedestalTop.x, p.z - pedestalTop.z) < PEDESTAL.baseR;
        mistAt.set(p.x, onDisc ? pedestalTop.y + 0.03 : 0.07, p.z + 0.1);
        carry.position.set(p.x, p.y + 0.35, p.z + 0.9);
      });
      stopMist = fx.stream({
        rate: 60,
        count: 0,
        at: mistAt,
        spread: [0.35, 0.04, 0.3],
        velocity: { dir: [-1, 0.25, 0], cone: 0.8, speed: [0.2, 0.7] },
        life: [0.5, 0.9],
        size: [0.22, 0.45],
        endScale: 2.3,
        color: [VIOLET_DEEP, VIOLET, PLUM],
        drag: 2,
        gravity: -0.15,
        shape: 'smoke',
        spin: [-0.6, 0.6],
        intensity: [0.3, 0.55],
      });
      stopTrail = fx.stream({
        rate: 45,
        count: 0,
        at: slab.group.position,
        spread: [0.45, 0.7, 0.05],
        velocity: { dir: [-1, 0.2, 0], cone: 0.5, speed: [0.3, 1.0] },
        life: [0.35, 0.65],
        size: [0.015, 0.035],
        color: [VIOLET, VIOLET_HOT, blood],
        drag: 1.5,
        gravity: -0.4,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
    }, [], T_GLIDE);
    tl.call(() => void fx.cameraTo(TRACK, { duration: GLIDE_DUR - 0.05, ease: 'power1.inOut' }), [], T_GLIDE + 0.05);

    // afterimages left hanging every few frames (the one at the blink burns brighter)
    const echoes = [0.15, 0.21, 0.27, 0.33, T_BLINK - 0.005, 0.47, 0.53, 0.59, 0.65];
    echoes.forEach((t, i) => {
      tl.call(() => {
        const strong = Math.abs(t - T_BLINK) < 0.01;
        const g = fx.ghost(slab, {
          color: i > 5 ? mixHex(VIOLET, blood, 0.5) : VIOLET,
          opacity: strong ? 0.75 : 0.45,
          intensity: strong ? 2.2 : 1.3,
          portrait: 0.3,
          duration: 0.42,
        });
        fx.tween(g.opacity, { value: 0, duration: 0.4, ease: 'power2.in' });
        fx.tween(g.object.position, { x: g.object.position.x - 0.12, duration: 0.4, ease: 'power1.out' });
      }, [], t);
    });

    tl.call(() => {
      say(fx.sfx('vfx_stealth', { volume: 0.4, rate: 1.45 }));
      fx.burst({ count: 1, at: slab.group.position, life: 0.25, size: 0.9, endScale: 2.2, color: VIOLET, shape: 'ring', intensity: 2.4 });
      fx.burst({
        count: 16,
        at: slab.group.position,
        spread: [0.4, 0.7, 0.05],
        velocity: { dir: [-1, 0, 0], cone: 0.6, speed: [1.5, 3.5] },
        life: [0.15, 0.3],
        size: [0.012, 0.025],
        color: [VIOLET_HOT, VIOLET],
        drag: 3,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_BLINK);

    /* ── 0.72 — THE GRAB: it lunges at the lens ── */
    tl.call(() => {
      unTrack?.();
      stopMist?.();
      stopTrail?.();
      void fx.cameraTo(GRAB, { duration: 0.01, ease: 'none' });
      fx.key({ color: blood, intensity: 0.9, angle: 0.2, duration: 0.05 });
      fx.edgeGlow(blood, 0.45, 0.06);
      say(fx.sfx('vfx_shadow', { volume: 0.8, rate: 1.1 }));
    }, [], T_GRAB);
    tl.to(slab.body.position, { z: 0.55, duration: 0.07, ease: 'expo.out' }, T_GRAB + 0.01);
    tl.to(slab.body.rotation, { x: 0.12, z: -0.04, duration: 0.07, ease: 'expo.out' }, T_GRAB + 0.01);
    tl.call(() => {
      rig.kick(0, 0, 0.08);
      fx.fov(-3);
      fx.shake(0.2);
    }, [], T_GRAB + 0.05);

    /* ── 0.80 — CUT TO BLACK ── */
    tl.call(() => {
      hush(0.04);
      rig.breathing = 0;
      fx.ambience(0, 0.02);
      fx.key({ intensity: 0, duration: 0.02 });
      fx.pedestalGlow('#000000', 0, 0.02);
      fx.post('exposure', DARK, 0.02, 'none');
      fx.post('vignette', 1.5, 0.02);
      fx.post('saturation', 1.15, 0.02);
      fx.edgeGlow(blood, 0, 0.02);
    }, [], T_BLACK);
    tl.set(slab.body.position, { z: 0.2 }, T_BLACK);
    tl.set(slab.body.rotation, { x: 0, z: 0 }, T_BLACK);

    /* ── 0.90–1.52 — the beating: 13 hits, faster and faster ── */
    const fireHit = (h: Hit, star: Star): void => {
      star.mesh.position.copy(h.at);
      star.mesh.quaternion.copy(fx.camera.quaternion);
      star.rot.value = h.spin;
      star.seed.value = h.seed;
      star.tint.value.set(h.white ? HOT : crimson);
      fx.sfx(h.key, { volume: h.vol, rate: h.rate, pan: THREE.MathUtils.clamp((h.at.x - center.x) / 1.5, -0.8, 0.8) });
      fx.flash(h.white ? '#FFFFFF' : crimson, h.flash, 0.07);
      fx.light(h.at, { color: h.white ? HOT : crimson, intensity: 50, distance: 4.5, duration: 0.09 });
      fx.burst({
        count: 12,
        at: h.at,
        spread: 0.04,
        velocity: { dir: h.dir, cone: 1.1, speed: [3, 8] },
        life: [0.08, 0.2],
        size: [0.018, 0.035],
        color: [HOT, crimson],
        drag: 4,
        gravity: 3,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 16,
      });
      fx.shake(0.1 + 0.1 * h.p);
      rig.kick(h.kick[0], h.kick[1], h.kick[2]);
      fx.post('chroma', 0.006 + 0.008 * h.p, 0.01);
      fx.hitStop(0.014, 0.1);
    };
    hits.forEach((h, i) => {
      const star = stars[i % stars.length]!;
      tl.call(() => fireHit(h, star), [], h.t);
      tl.fromTo(star.mesh.scale, { x: h.size * 0.6, y: h.size * 0.6 }, { x: h.size, y: h.size, duration: 0.05, ease: 'expo.out', immediateRender: false }, h.t);
      tl.fromTo(star.inten, { value: h.white ? 16 : 20 }, { value: 0, duration: 0.12, ease: 'power2.in', immediateRender: false }, h.t);
      tl.fromTo(star.ring, { value: 0.12 }, { value: 0.95, duration: 0.12, ease: 'power2.out', immediateRender: false }, h.t);
      // strobe glimpse: every time the light comes, the slab is caught somewhere else
      tl.set(slab.body.position, { x: h.pose[0], y: h.pose[1], z: h.pose[2] }, h.t);
      tl.set(slab.body.rotation, { x: h.pose[3], y: h.pose[4], z: h.pose[5] }, h.t);
    });

    /* ── 1.62 — the 14th: KO (signature) ── */
    const koAt = center.clone().add(new THREE.Vector3(0.05, 0.1, 0.55));
    const toLens = new THREE.Vector3();
    tl.call(() => {
      koStar.mesh.position.copy(koAt);
      koStar.mesh.quaternion.copy(fx.camera.quaternion);
      koStar.rot.value = 0.3;
      koStar.seed.value = 7;
      koStar.tint.value.set(crimson);
      fx.sfx(signatureKey, { volume: 1, rate: 0.9 });
      fx.sfx('clash_crack', { volume: 0.75, rate: 0.82 });
      fx.sfx('vfx_impact', { volume: 0.6, rate: 0.7 });
      fx.flash('#FFFFFF', 0.6, 0.12);
      // white, then blood (real time, not slowed by the freeze)
      fx.timeline().call(() => fx.flash(crimson, 0.32, 0.35), [], 0.07);
      fx.hitStop(0.1, 0.03);
      fx.shake(0.75);
      fx.fov(-5);
      rig.kick(0, 0.02, 0.22);
      fx.post('chroma', 0.022, 0.01);
      fx.shock(koAt, { strength: 0.035, radius: 1.1, duration: 0.5 });
      fx.light(koAt, { color: HOT, intensity: 120, distance: 7, duration: 0.25 });
      toLens.copy(fx.camera.position).sub(koAt).normalize();
      fx.burst({
        count: 70,
        at: koAt,
        spread: 0.05,
        velocity: { dir: toLens, cone: 0.9, speed: [5, 13] },
        life: [0.12, 0.32],
        size: [0.02, 0.045],
        color: [HOT, crimson, EMBER],
        drag: 1.6,
        gravity: 2,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 16,
      });
      fx.burst({
        count: 22,
        at: koAt,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 4] },
        life: [0.3, 0.6],
        size: [0.03, 0.06],
        color: [HOT, crimson],
        drag: 1.5,
        gravity: 6,
        shape: 'shard',
        spin: [-14, 14],
        intensity: 9,
      });
    }, [], T_KO);
    tl.set(slab.body.position, { x: 0.04, y: -0.03, z: 0.35 }, T_KO);
    tl.set(slab.body.rotation, { x: 0.1, y: -0.22, z: 0.2 }, T_KO);
    // starts big: the hit-stop freezes it at full size
    tl.fromTo(koStar.mesh.scale, { x: 2.6, y: 2.6 }, { x: 3.4, y: 3.4, duration: 0.08, ease: 'expo.out', immediateRender: false }, T_KO);
    tl.fromTo(koStar.inten, { value: 22 }, { value: 0, duration: 0.22, ease: 'power2.in', immediateRender: false }, T_KO);
    tl.fromTo(koStar.ring, { value: 0.1 }, { value: 1.0, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_KO);

    /* ── 1.70 — still black: the slab is already standing with its back to us ── */
    tl.set(slab.body.position, { x: 0, y: 0, z: 0 }, T_SWAP);
    tl.set(slab.body.rotation, { x: 0, y: 0, z: 0 }, T_SWAP);
    tl.set(slab.group.position, { x: center.x, y: center.y, z: center.z }, T_SWAP);
    tl.set(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y + Math.PI, z: rest.rotation.z }, T_SWAP);
    tl.call(() => {
      void fx.cameraTo(HEAVEN, { duration: 0.01, ease: 'none' });
      fx.post('chroma', 0, 0.05);
    }, [], T_SWAP);

    /* ── 1.78 — HEAVEN: 天 is written in molten ink ── */
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.85, rate: 0.72 });
      fx.sfx('mythic_explosion', { volume: 0.4, rate: 0.6 });
      say(fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.72 }));
      fx.post('exposure', 0.78, 0.22);
      fx.post('vignette', 1.2, 0.3);
      fx.post('saturation', 1.12, 0.3);
      fx.ambience(0.04, 0.3);
      fx.key({ color: blood, intensity: 0.35, angle: 0.2, duration: 0.25 });
      fx.pedestalGlow(blood, 2.4, 0.25);
      fx.edgeGlow(blood, 0.32, 0.35);
      fx.haze(blood, 0.9, 1.6);
      // Heaven backlights the slab
      fx.light([center.x, KY - 0.1, KZ + 0.7], { color: crimson, intensity: 38, distance: 8, attack: 0.2, duration: 1.4 });
      void fx.cameraTo(HEAVEN_PUSH, { duration: 0.6, ease: 'sine.out' });
      // sparks spray from the brush tip as it writes
      unTip = fx.onUpdate(() => {
        const i = tipIndex(kt.gs, ink.write.value);
        const ks = KS * skyMesh.scale.x;
        tipAt.set(center.x + (kt.xs[i]! - 0.5) * ks, skyMesh.position.y + (0.5 - kt.ys[i]!) * ks, KZ + 0.06);
      });
      fx.stream({
        rate: 140,
        count: 0,
        duration: WRITE_DUR,
        at: tipAt,
        spread: 0.05,
        velocity: { dir: [0, 1, 0.4], cone: 1.0, speed: [0.6, 2.2] },
        life: [0.35, 0.7],
        size: [0.02, 0.045],
        color: [HOT, EMBER, crimson],
        drag: 1.6,
        gravity: -0.6,
        shape: 'ember',
        intensity: [2.5, 4],
      });
      // the dust of the beating hangs in the air and settles, catching the red light
      fx.burst({
        count: 70,
        at: [center.x, center.y + 0.2, center.z + 0.3],
        spread: [2.0, 1.1, 1.0],
        velocity: { dir: [0, -1, 0], cone: Math.PI, speed: [0.02, 0.12] },
        life: [1.6, 2.4],
        size: [0.01, 0.022],
        color: [DUST, '#C0483A', '#7A5A50'],
        gravity: 0.12,
        drag: 1.4,
        shape: 'dot',
        intensity: [0.6, 1.1],
      });
      fx.burst({
        count: 18,
        at: [pedestalTop.x, pedestalTop.y + 0.05, pedestalTop.z],
        ring: { radius: [0.9, 1.3] },
        velocity: { radial: [0.2, 0.6], dir: [0, 1, 0], cone: 0.5, speed: [0.05, 0.2] },
        life: [1.2, 1.8],
        size: [0.3, 0.55],
        endScale: 1.8,
        color: [DUST, DUST_DARK],
        drag: 1.6,
        gravity: 0.05,
        shape: 'smoke',
        spin: [-0.3, 0.3],
        blend: 'alpha',
        intensity: [0.28, 0.4],
      });
      fx.burst({
        count: 24,
        at: [center.x, center.y + 1.0, center.z + 0.2],
        spread: [1.1, 0.3, 0.6],
        velocity: { dir: [0, -1, 0], cone: 0.3, speed: [0.1, 0.4] },
        life: [0.9, 1.4],
        size: [0.02, 0.04],
        color: [DUST, DUST_DARK],
        gravity: 1.6,
        drag: 0.6,
        shape: 'shard',
        spin: [-6, 6],
        blend: 'alpha',
        intensity: 0.85,
      });
    }, [], T_HEAVEN);
    tl.set(sky.op, { value: 1 }, T_HEAVEN);
    tl.set(back.op, { value: 1 }, T_HEAVEN);
    tl.fromTo(sky.inten, { value: 0 }, { value: 3.6, duration: 0.06, ease: 'none', immediateRender: false }, T_HEAVEN);
    tl.fromTo(back.inten, { value: 0 }, { value: 2.6, duration: 0.06, ease: 'none', immediateRender: false }, T_HEAVEN);
    tl.fromTo(ink.write, { value: 0 }, { value: 1.04, duration: WRITE_DUR, ease: 'none', immediateRender: false }, T_HEAVEN);
    tl.to(ink.heat, { value: 0.35, duration: 0.4, ease: 'power1.out' }, T_HEAVEN + WRITE_DUR);
    tl.call(() => unTip?.(), [], T_HEAVEN + WRITE_DUR + 0.02);

    // the victims: the two nearest slabs on the table collapse
    const victims = [...tableSlabs]
      .sort(
        (a, b) =>
          Math.hypot(a.group.position.x - pedestalTop.x, a.group.position.z - pedestalTop.z) -
          Math.hypot(b.group.position.x - pedestalTop.x, b.group.position.z - pedestalTop.z),
      )
      .slice(0, 2);
    victims.forEach((v, i) => {
      tl.call(() => {
        const p = v.group.position;
        fx.jolt(v.group, { height: 0.1, tilt: 0.3, duration: 0.55 });
        fx.burst({
          count: 10,
          at: [p.x, p.y + 0.04, p.z],
          ring: { radius: [0.45, 0.75] },
          velocity: { radial: [0.5, 1.4], dir: [0, 1, 0], cone: 0.6, speed: [0.1, 0.4] },
          life: [0.6, 1.0],
          size: [0.14, 0.28],
          endScale: 2.2,
          color: [DUST, DUST_DARK],
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.4,
          delay: 0.1,
        });
        fx.burst({
          count: 8,
          at: [p.x, p.y + 0.08, p.z],
          spread: 0.3,
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
          life: [0.5, 0.9],
          size: [0.015, 0.03],
          color: [blood, EMBER, VIOLET],
          gravity: -0.4,
          drag: 1.2,
          shape: 'ember',
          intensity: [1.6, 2.4],
        });
        fx.sfx('card_place', { volume: 0.35, rate: 0.85 + 0.1 * i, pan: THREE.MathUtils.clamp(p.x / 6, -0.8, 0.8), delay: 0.1 });
      }, [], T_HEAVEN + 0.08 + i * 0.11);
    });

    /* ── 1.86 — the Satsui no Hado ignites ── */
    tl.call(() => {
      say(fx.sfx('vfx_aura', { volume: 0.6, rate: 0.8 }));
      stopEmbers = fx.stream({
        rate: 34,
        count: 0,
        at: center,
        ring: { radius: [0.62, 0.9], axis: 'z' },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.4, 1.2] },
        life: [0.5, 0.9],
        size: [0.015, 0.032],
        color: [blood, VIOLET, EMBER],
        drag: 1,
        gravity: -0.6,
        shape: 'ember',
        intensity: [1.5, 2.6],
      });
    }, [], T_AURA);
    tl.fromTo(aura.op, { value: 0 }, { value: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_AURA);
    tl.fromTo(aura.reach, { value: 0 }, { value: 0.3, duration: 0.45, ease: 'power2.out', immediateRender: false }, T_AURA);

    /* ── 1.98 — it turns to face us ── */
    tl.fromTo(
      slab.group.rotation,
      { y: rest.rotation.y + Math.PI },
      { y: rest.rotation.y, duration: TURN_DUR, ease: 'power3.inOut', immediateRender: false },
      T_TURN,
    );
    tl.to(slab.group.position, { y: center.y + 0.06, duration: TURN_DUR * 0.5, ease: 'power2.out' }, T_TURN);
    tl.to(slab.group.position, { y: center.y, duration: TURN_DUR * 0.5, ease: 'power2.in' }, T_TURN + TURN_DUR * 0.5);
    tl.call(() => {
      say(fx.sfx('card_whoosh', { volume: 0.35, rate: 0.72 }));
      void fx.cameraTo(FINAL, { duration: 0.5, ease: 'power2.inOut' });
      fx.burst({
        count: 26,
        at: [center.x, center.y - 0.5, center.z],
        ring: { radius: [0.7, 1.0] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.5, 1.4], swirl: [1.5, 3] },
        life: [0.4, 0.8],
        size: [0.015, 0.03],
        color: [VIOLET, VIOLET_HOT, blood],
        drag: 1.4,
        gravity: -0.5,
        shape: 'ember',
        intensity: [1.8, 2.8],
      });
    }, [], T_TURN);
    tl.to(back.op, { value: 0, duration: 0.2, ease: 'power1.in' }, T_TURN + 0.1);
    // Heaven steps back so the portrait reads
    tl.to(sky.inten, { value: 2.2, duration: 0.4, ease: 'power1.inOut' }, T_TURN);
    // …and sinks with the camera rise (same 0.5 s move), so 天 stays whole below the HUD title
    tl.to(skyMesh.position, { y: KY_FINAL, duration: 0.5, ease: 'power2.inOut' }, T_TURN);
    tl.to(skyMesh.scale, { x: KS_FINAL / KS, y: KS_FINAL / KS, duration: 0.5, ease: 'power2.inOut' }, T_TURN);
    tl.call(() => {
      fx.post('exposure', 1.0, 0.3);
      fx.post('vignette', 1.05, 0.4);
      fx.post('saturation', 1.05, 0.4);
      fx.ambience(0.14, 0.35);
      fx.key({ color: mixHex(WARM_KEY, blood, 0.3), intensity: 0.95, angle: 0.27, duration: 0.3 });
      fx.edgeGlow(blood, 0.18, 0.4);
    }, [], T_TURN + 0.14);

    /* ── settle; the kanji and the aura burn out after the cut ── */
    tl.call(() => {
      fx.tween(sky.op, { value: 0, duration: 1.2, delay: 0.25, ease: 'power1.in' });
      fx.tween(aura.op, { value: 0, duration: 1.1, delay: 0.35, ease: 'power1.in' });
    }, [], T_SETTLE);
    tl.call(() => stopEmbers?.(), [], T_SETTLE + 0.12);
    settle(ctx, tl, T_SETTLE, 0.16);
    tl.to({}, { duration: 0.08 }, '>');
  },
};

export default ragingDemon;
