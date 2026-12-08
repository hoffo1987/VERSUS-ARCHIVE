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
  log,
  step,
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
import { cutscene, orbit, el, overlayRoot, OVERLAY_FONTS } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  INFERNO IN UN ISTANTE // SHUN GOKU SATSU — Akuma (Street Fighter)      ~5.8 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time runs ~0.5 s longer: hit-stops + the slow-motion grab)
 *
 *  Akuma's grammar is the Raging Demon itself: an unhurried, menacing build-up, the super-art flash with its
 *  input, a gliding dash nobody can block, the grab… and then the screen goes BLACK and you only hear and
 *  glimpse the beating. When the light comes back there is a single kanji: 天 — Heaven — and his back.
 *  No focus lines, no bombast in the build-up: silence, ink and red.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.20  WIDE, low, frontal, slow push · THE INK. The vault sinks into a violet-black dusk, a rumble
 *                rolls under the table. Behind the pedestal a huge sumi-e ink vortex is brushed open in one
 *                circular stroke (the ink whirl of his SF6 key art, red droplets flicked off the brush), and in
 *                it AKUMA rises out of the floor haze, a giant blood-red spectre (spectral apparition: the white
 *                mane and the prayer beads burn, the rest is red smoke). Red embers drift up off the basalt.
 *                Caption: «Io sono colui che ha portato il pugno al suo apice.» (我こそ拳を極めし者).
 *                SFX: mythic_rumble, vfx_shadow (the darkness inhales).
 *  S2 1.20–1.95  WORM'S EYE, dutch, under the giant · SUPER FREEZE. The Satsui no Hado flares: the key cone snaps
 *                blood red, the giant flips to its negative for two frames (the fighting-game super flash), a ring
 *                of red light runs across the pedestal. CUT-IN from the left on the face, his EYES glowing red
 *                (glows composited on the exact eyes of the art), «瞬獄殺» and the command input on the sublabel
 *                (LP LP → LK HP). SFX: mythic_charge, clash_standoff, whoosh.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.95–2.55  LOW TRACKING SHOT from the front-left · ASHURA SENKU. The slab shimmers in at the far left and
 *                glides to the pedestal like a ghost — rigid, leaning in, never touching the ground — violet mist
 *                boiling off the basalt under it, embers peeling away, dark afterimages left hanging; halfway it
 *                blinks out and reappears further on (the teleport). The giant dissolves, tearing, into it.
 *  S4 2.55–2.72  CLOSE-UP · THE GRAB, in slow motion (SPEED RAMP 0.28×): the slab lunges at the lens (the
 *                viewer is the opponent), the frame's edges flush blood red, «滅殺» (MESSATSU) slams on screen.
 *  S5 2.72–3.66  BLACK · THE BEATING. Room, key, pedestal to zero, silence. 13 hits in an accelerating machine-gun
 *                rhythm — jagged hit-sparks, strobes that catch the slab in a different pose every time, cracks of
 *                sound, one-frame hit-stops — and a fighting-game combo counter ticking up in the corner
 *                (1 HIT … 13 HITS). The 14th is the KO (Akuma's own SFX): a huge white-to-blood star, a freeze,
 *                «14 HITS» slammed in red. Then black and silence. «滅殺» still smouldering into the dark.
 *
 *  III · HERO FRAME
 *  S6 3.66–4.30  WIDE, LOW, frontal push · 天. In the dark the kanji of Heaven is written stroke by stroke in
 *                molten red-white brush ink, huge behind the slab, sparks spraying from the brush tip; the same
 *                kanji burns on the back of the slab, which stands with its BACK TO US (the iconic KO pose).
 *                The dust of the beating hangs and settles, the two nearest slabs on the table collapse (the
 *                victims), the Satsui no Hado aura ignites around the slab's outline.
 *  S7 4.30–5.80  LOW 3/4 from P2's side → mythic pose · THE TURN. Hard cut closer: the back-turned slab, 天 on its
 *                back, slowly turns to face us; the camera rises frontal while Heaven sinks behind it. HERO FRAME
 *                + title at 4.70, the room's light back in deep red and warm key. The kanji and the aura burn out
 *                after the settle (5.50 → 5.70).
 *
 *  Source nods: the whole Shun Goku Satsu (super flash + input LP LP → LK HP, Ashura Senku dash with
 *  afterimages and teleport, the grab, the black screen of hits, 天 on his back) · 我こそ拳を極めし者 (his SF2
 *  win quote) · 滅殺 «Messatsu» · the Satsui no Hado (dark violet-red aura) · his glowing red eyes · the sumi-e
 *  ink whirl of his Street Fighter 6 art · the prayer-bead necklace glowing in the spectre.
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
const COMBO = '#FFCF3A';

/* ── timeline anchors (seconds, from the end of the director prelude) ── */
const T_APP = 0.12;
const T_DRAW = 0.18;
const T_S2 = 1.2;
const T_CUTIN = 1.3;
const T_S3 = 1.95;
const T_GLIDE = T_S3;
const GLIDE_DUR = 0.6;
const T_BLINK = T_S3 + 0.3;
const T_GRAB = 2.55;
const T_BLACK = 2.72;
const HIT0 = 2.84;
const HIT_END = 3.46;
const N_HITS = 13;
const T_KO = 3.58;
const T_SWAP = 3.66;
const T_HEAVEN = 3.74;
const WRITE_DUR = 0.3;
const T_AURA = 3.82;
const T_S7 = 4.3;
const T_TURN = 4.38;
const TURN_DUR = 0.32;
const T_HERO = T_TURN + TURN_DUR;
const T_SETTLE = 5.5;

/** Exposure of the blackout: the hit-sparks are HDR enough to read through it, the room is not. */
const DARK = 0.1;

/* ── camera ── */
/** S1: wide and low from the players' side, the giant and the ink whirl over the table. */
const WIDE_A = orbit({ target: [0, 3.05, -2.1], yaw: -4, pitch: 3, dist: 8.6, fov: 44 });
const WIDE_B = orbit({ target: [0, 3.1, -2.1], yaw: 1, pitch: 2, dist: 7.3, fov: 44 });
/** S2: worm's eye under the giant (its face high in frame, the empty pedestal at the bottom). */
const LOOM_A: CameraPose = { position: [0.62, 0.92, 2.35], target: [-0.08, 4.35, -4.1], fov: 48 };
const LOOM_B: CameraPose = { position: [0.4, 1.0, 1.95], target: [-0.1, 4.55, -4.1], fov: 46 };
/** S3: low tracking shot from the front-left, picking the slab up as it glides in… */
const GLIDE: CameraPose = { position: [-2.5, 1.34, 3.95], target: [-1.35, 1.22, -0.5], fov: 40 };
/** …panning with it to the pedestal. */
const TRACK: CameraPose = { position: [-0.55, 1.5, 3.85], target: [0, 1.36, -0.55], fov: 38 };
/** S4: hard cut, the grab. */
const GRAB: CameraPose = { position: [0, 1.56, 3.05], target: [0, 1.44, -0.55], fov: 40 };
/** S6: low and wide, the back-turned slab against Heaven. */
const HEAVEN: CameraPose = { position: [0, 1.32, 5.0], target: [0, 1.75, -0.55], fov: 44 };
const HEAVEN_PUSH: CameraPose = { position: [0, 1.38, 4.55], target: [0, 1.74, -0.55], fov: 43 };
/** S7: closer, low, three-quarters from P2's side — the back, the kanji on it, Heaven beyond. */
const TURN_A = orbit({ target: [0, 1.55, -0.55], yaw: 30, pitch: -3, dist: 4.1, fov: 42 });
const TURN_B = orbit({ target: [0, 1.55, -0.55], yaw: 22, pitch: -2, dist: 3.8, fov: 42 });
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

/* ── the giant and its ink whirl ── */
const APP_AT: [number, number, number] = [0, 3.45, -4.2];
const APP_H = 5.6;
const VORTEX_AT: [number, number, number] = [0, 3.75, -4.6];
const VORTEX_SIZE = 7.6;
/** Akuma's eyes on the portrait (fractions from the top-left): calibrated on akuma.webp (640×768). */
const EYES: readonly (readonly [number, number])[] = [
  [0.461, 0.265],
  [0.494, 0.266],
];
const FACE_FOCUS = [0.478, 0.268] as const;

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

/* ══════════════════════════════════════════════════════════════════════════
   墨 — the ink whirl (Street Fighter 6 key art): a sumi-e vortex brushed open in one circular stroke behind
   the giant. Polar field: a log spiral carries bristle streaks (noise stretched along the spiral), three
   ragged arms, a rough annulus, a few red droplets flicked off the brush. `draw` runs the brush around the
   circle (0 → 1), the whole whirl turns slowly on the shared clock. Alpha blended: the black ink darkens the
   haze behind it, only the wet sheen of the strokes catches the light.
   ══════════════════════════════════════════════════════════════════════════ */

interface Vortex {
  mesh: THREE.Mesh;
  draw: FU;
  op: FU;
  /** Brightness of the sheen and the droplets. */
  inten: FU;
}

function makeVortex(fx: FxScope, clock: FU, blood: string): Vortex {
  const draw = uniform(0);
  const op = uniform(0);
  const inten = uniform(1);
  const cBlood = uniform(new THREE.Color(blood));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    }),
  );
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  // 0..1 around the circle, turning slowly
  const turn = fract(atan(q.y, q.x).div(Math.PI * 2).add(0.5).add(clock.mul(0.07)));
  // log-spiral coordinate: constant along a spiral arm
  const sp = turn.add(log(max(r, 0.03)).mul(0.46));
  const blot = mx_noise_float(vec3(q.mul(2.6), 7.7)).mul(0.5).add(0.5);
  // bristles: high frequency across the arms, low along them
  const bristle = mx_noise_float(vec3(sp.mul(21.0), r.mul(2.4), 3.1)).mul(0.5).add(0.5);
  const fine = mx_noise_float(vec3(sp.mul(63.0), r.mul(6.0), 9.4)).mul(0.5).add(0.5);
  const arms = fract(sp.mul(3.0).add(blot.mul(0.25)));
  const arm = smoothstep(0.0, 0.14, arms).mul(smoothstep(1.0, 0.3, arms));
  const ring = smoothstep(0.2, 0.46, r.add(blot.mul(0.12))).mul(smoothstep(1.0, 0.66, r.add(blot.mul(0.26))));
  // the brush travels counter-clockwise from the bottom; the front is ragged
  const rel = fract(turn.sub(0.75).add(1.0));
  const drawn = smoothstep(draw.mul(1.08), draw.mul(1.08).sub(0.07), rel.add(blot.mul(0.05)));
  const body = arm.mul(0.62).add(bristle.mul(0.7)).add(fine.mul(0.18)).sub(0.42);
  const inkA = smoothstep(0.08, 0.46, body.mul(ring)).mul(drawn);
  // the wet sheen: bright streaks along the arms
  const sheen = smoothstep(0.5, 0.9, bristle.mul(0.75).add(fine.mul(0.3))).mul(ring).mul(drawn);
  // a blood-red rim where the ink thins out (the red light of the room catching the wet edge)
  const rim = inkA.mul(float(1).sub(inkA)).mul(4.0).pow(4.0);
  // droplets flicked off the brush (polar-free grid of cells, sparse, out on the rim)
  const g = uv().mul(30.0);
  const cell = floor(g);
  const h = hash(cell.x.add(cell.y.mul(61.0)));
  const h2 = hash(cell.x.mul(13.0).add(cell.y.mul(7.0)).add(5.0));
  const off = vec2(h2.sub(0.5).mul(0.36), fract(h.mul(7.0)).sub(0.5).mul(0.36));
  const dr = h2.mul(0.1).add(0.06);
  const drop = smoothstep(dr, dr.mul(0.45), length(fract(g).sub(0.5).sub(off)))
    .mul(step(0.9, h))
    .mul(smoothstep(0.55, 0.75, r))
    .mul(smoothstep(1.12, 0.98, r))
    .mul(drawn);
  const inkCol = vec3(0.035, 0.022, 0.028);
  const sheenCol = vec3(0.86, 0.8, 0.78);
  mat.colorNode = mix(inkCol, sheenCol.mul(inten), sheen.mul(0.8))
    .add(cBlood.mul(rim.mul(inten).mul(0.8)))
    .add(cBlood.mul(drop.mul(inten).mul(2.6)));
  mat.opacityNode = max(inkA.mul(0.9), max(sheen.mul(0.75), max(drop, rim.mul(0.6)))).min(1.0).mul(op);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(VORTEX_SIZE, VORTEX_SIZE), mat);
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, draw, op, inten };
}

/* ══════════════════════════════════════════════════════════════════════════
   Combo counter: the fighting-game HUD in the corner of the black screen, 1 HIT … 14 HITS.
   ══════════════════════════════════════════════════════════════════════════ */

interface Combo {
  box: HTMLDivElement;
  num: HTMLDivElement;
  word: HTMLDivElement;
}

function makeCombo(fx: FxScope): Combo {
  const box = el(
    'div',
    {
      position: 'absolute',
      left: '6.5vw',
      top: '18vh',
      display: 'flex',
      alignItems: 'baseline',
      gap: '0.5vw',
      opacity: '0',
      fontFamily: OVERLAY_FONTS.display,
      fontStyle: 'italic',
      fontWeight: '700',
      color: COMBO,
      textShadow: `0.35vh 0.35vh 0 #6A0A10, 0 0 2.2vh rgba(255, 70, 30, 0.55)`,
      transformOrigin: '0% 100%',
    },
    overlayRoot(fx),
  );
  const num = el('div', { fontSize: '11vh', lineHeight: '1', letterSpacing: '-0.02em', transformOrigin: '100% 85%' }, box);
  const word = el('div', { fontSize: '4.4vh', lineHeight: '1', letterSpacing: '0.06em' }, box);
  num.textContent = '1';
  word.textContent = 'HIT';
  return { box, num, word };
}

/* ══════════════════════════════════════════════════════════════════════════
   THE CUTSCENE
   ══════════════════════════════════════════════════════════════════════════ */

const ragingDemon: CinematicDef = {
  id: 'raging-demon',
  title: 'INFERNO IN UN ISTANTE',
  subtitle: 'Akuma — Quattordici colpi al buio. Il Cielo firma.',
  owner: 'akuma',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);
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

    // shared shader clock on the scaled dt: flames, ink and molten kanji freeze with the hit-stops
    const clock = uniform(0);
    fx.onUpdate((dt) => {
      clock.value += dt;
    });

    /* ── built now (invisible) so every program compiles during the prelude, not in the blackout ── */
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
    const vortex = makeVortex(fx, clock, mixHex(BLOOD, EMBER, 0.25));
    vortex.mesh.position.set(VORTEX_AT[0], VORTEX_AT[1], VORTEX_AT[2]);
    const combo = makeCombo(fx);
    const hits = buildHits(center);

    const sx = center.x - 3.8;
    const sy = center.y - 0.3;
    const sz = center.z + 0.35;
    const mistAt = new THREE.Vector3();
    const tipAt = new THREE.Vector3();
    let stopMist: (() => void) | null = null;
    let stopTrail: (() => void) | null = null;
    let stopEmbers: (() => void) | null = null;
    let stopDusk: (() => void) | null = null;
    let unTrack: (() => void) | null = null;
    let unTip: (() => void) | null = null;

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.78, key: 0.25, duration: 0.35 });

    /* S1 — THE INK: the whirl is brushed open, the giant rises in it */
    c.shot(0, WIDE_A, { to: WIDE_B, hold: T_S2 + 0.05, ease: 'sine.inOut' });
    tl.call(() => {
      rig.breathing = 0.2;
      fx.post('saturation', 0.9, 0.35);
      fx.post('vignette', 1.2, 0.35);
      fx.key({ color: mixHex(VIOLET, blood, 0.5), angle: 0.2, duration: 0.35 });
      fx.pedestalGlow(VIOLET, 1.2, 0.35);
      fx.edgeGlow(VIOLET_DEEP, 0.28, 0.5);
      fx.haze(blood, 0.6, 1.6);
      say(fx.sfx('mythic_rumble', { volume: 0.42, rate: 0.74 }));
      // a red backlight behind the giant: the pillars bleed out of the dark
      fx.light([0, 3.2, -3.4], { color: blood, intensity: 12, distance: 9, attack: 0.5, duration: 2.1 });
      // Satsui no Hado: embers drift up off the basalt, violet mist creeps round the pedestal
      stopDusk = fx.stream({
        rate: 34,
        count: 0,
        at: [pedestalTop.x, 0.12, pedestalTop.z + 0.4],
        spread: [3.6, 0.05, 1.6],
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.25, 0.8] },
        life: [1.0, 1.6],
        size: [0.012, 0.028],
        color: [blood, EMBER, VIOLET],
        drag: 0.6,
        gravity: -0.25,
        shape: 'ember',
        intensity: [1.4, 2.4],
      });
      fx.burst({
        count: 16,
        at: [pedestalTop.x, pedestalTop.y + 0.04, pedestalTop.z],
        ring: { radius: [0.9, 1.5] },
        velocity: { radial: [0.1, 0.35], dir: [0, 1, 0], cone: 0.3, speed: [0.02, 0.1] },
        life: [1.4, 2.0],
        size: [0.4, 0.7],
        endScale: 1.8,
        color: [VIOLET_DEEP, PLUM],
        drag: 1.2,
        shape: 'smoke',
        spin: [-0.3, 0.3],
        intensity: [0.3, 0.45],
      });
    }, [], 0);
    c.caption(0.25, {
      speaker: 'Akuma',
      line: 'Io sono colui che ha portato il pugno al suo apice.',
      original: '我こそ拳を極めし者',
      cps: 40,
      hold: 0.7,
    });

    // the whirl: one circular stroke, then it keeps turning
    tl.set(vortex.op, { value: 1 }, T_DRAW);
    tl.fromTo(vortex.draw, { value: 0 }, { value: 1, duration: 0.75, ease: 'power2.inOut', immediateRender: false }, T_DRAW);
    tl.fromTo(vortex.mesh.scale, { x: 0.86, y: 0.86 }, { x: 1.04, y: 1.04, duration: 2.2, ease: 'sine.out', immediateRender: false }, T_DRAW);
    tl.call(() => fx.sfx('vfx_stealth', { volume: 0.38, rate: 0.55 }), [], T_DRAW);
    tl.to(vortex.op, { value: 0, duration: 0.35, ease: 'power1.in' }, T_S3);

    // the giant
    const giant = c.apparition(T_APP, {
      look: 'spectral',
      at: APP_AT,
      height: APP_H,
      colorA: mixHex(BLOOD, EMBER, 0.2),
      colorB: '#FF6A3D',
      from: 'up',
      in: 0.6,
      hold: 1.28,
      out: 0.4,
      rise: 0.3,
      scaleFrom: 0.94,
      intensity: 1.55,
      feather: 1,
    });
    tl.call(() => say(fx.sfx('vfx_shadow', { volume: 0.6, rate: 0.62 })), [], T_APP + 0.05);

    /* S2 — SUPER FREEZE: worm's eye under the giant, the super flash and the cut-in */
    c.shot(T_S2, LOOM_A, { to: LOOM_B, hold: T_S3 - T_S2, roll: 0.09, rollTo: 0.04, ease: 'sine.out' });
    tl.call(() => {
      fx.key({ color: blood, intensity: 1.15, angle: 0.15, duration: 0.05 });
      fx.pedestalGlow(blood, 4, 0.06);
      fx.pedestalKick(24, 1.2);
      fx.edgeGlow(blood, 0.32, 0.06);
      fx.flash(crimson, 0.28, 0.2);
      fx.shake(0.22);
      fx.shockwave([pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z], { color: blood, radius: 3.2, duration: 0.55, facing: 'y', intensity: 2.4, thickness: 0.05 });
      say(fx.sfx('mythic_charge', { volume: 0.42, rate: 0.82 }));
      fx.sfx('clash_standoff', { volume: 0.5, rate: 0.9 });
    }, [], T_S2);
    // the super flash: the giant flips to its negative for two frames
    tl.set(giant.negative, { value: 1 }, T_S2);
    tl.set(giant.negative, { value: 0 }, T_S2 + 0.07);
    tl.fromTo(giant.intensity, { value: 2.6 }, { value: 1.55, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_S2);

    const ci = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.17,
      from: 'left',
      y: 0.62,
      height: 0.27,
      slant: 5,
      window: 0.4,
      label: '瞬獄殺',
      labelFont: 'cjk',
      sublabel: 'shun goku satsu · LP LP → LK HP',
      colorA: '#170407',
      colorB: '#E2262E',
      in: 0.12,
      hold: 0.44,
      out: 0.12,
      seed: 11,
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 0.8 }), [], T_CUTIN);
    // his eyes ignite on the art: two red glows and a thin glint across them
    {
      // the face is in shadow on the art: lift it a touch so the glowing eyes sit in a readable face
      ci.art.style.filter = 'contrast(1.2) saturate(1.1) brightness(1.22)';
      const s = ci.geom.imgH * 0.013;
      const glows = EYES.map(([ex, ey]) => {
        const p = ci.toWindow(ex, ey);
        return el(
          'div',
          {
            position: 'absolute',
            left: `${p.x - s}px`,
            top: `${p.y - s * 0.62}px`,
            width: `${s * 2}px`,
            height: `${s * 1.24}px`,
            borderRadius: '50%',
            background: 'radial-gradient(closest-side, #FFF6EE 0%, #FF5A3A 34%, rgba(226, 20, 30, 0.6) 62%, rgba(140, 0, 10, 0) 100%)',
            mixBlendMode: 'screen',
            opacity: '0',
          },
          ci.art,
        );
      });
      const mid = ci.toWindow((EYES[0]![0] + EYES[1]![0]) / 2, (EYES[0]![1] + EYES[1]![1]) / 2);
      const gw = ci.geom.imgH * 0.2;
      const glint = el(
        'div',
        {
          position: 'absolute',
          left: `${mid.x - gw / 2}px`,
          top: `${mid.y - 1}px`,
          width: `${gw}px`,
          height: '2px',
          background: 'linear-gradient(90deg, rgba(255,60,40,0), #FFD9CC 50%, rgba(255,60,40,0))',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        ci.art,
      );
      tl.fromTo(glows, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power2.out', immediateRender: false }, T_CUTIN + 0.12);
      tl.to(glows, { opacity: 0.85, duration: 0.035, yoyo: true, repeat: 5, ease: 'none' }, T_CUTIN + 0.22);
      tl.fromTo(glint, { opacity: 0, scaleX: 0.2 }, { opacity: 1, scaleX: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_CUTIN + 0.14);
      tl.to(glint, { opacity: 0, duration: 0.12, ease: 'power1.in' }, T_CUTIN + 0.3);
      tl.call(() => fx.sfx('stat_tick', { volume: 0.4, rate: 0.55 }), [], T_CUTIN + 0.13);
    }

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */

    /* S3 — ASHURA SENKU */
    c.shot(T_S3, GLIDE, { to: TRACK, hold: GLIDE_DUR, ease: 'power1.inOut' });
    tl.call(() => {
      stopDusk?.();
      fx.key({ color: mixHex(VIOLET, blood, 0.45), intensity: 0.4, angle: 0.24, duration: 0.15 });
      fx.pedestalGlow(VIOLET, 1.4, 0.2);
      fx.edgeGlow(VIOLET_DEEP, 0.3, 0.2);
      fx.haze(VIOLET, 0.5, 1.2);
    }, [], T_S3);
    // the giant tears apart and pours into the slab
    tl.to(giant.glitch, { value: 0.7, duration: 0.2, ease: 'power2.out' }, T_S3 + 0.1);
    tl.to(giant.warp, { value: 0.8, duration: 0.3, ease: 'power2.out' }, T_S3 + 0.1);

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

    // afterimages left hanging every few frames (the one at the blink burns brighter)
    const echoes = [0.05, 0.11, 0.17, 0.23, T_BLINK - T_GLIDE - 0.005, 0.36, 0.42];
    echoes.forEach((dt, i) => {
      tl.call(() => {
        const strong = Math.abs(T_GLIDE + dt - T_BLINK) < 0.01;
        const g = fx.ghost(slab, {
          color: i > 5 ? mixHex(VIOLET, blood, 0.5) : VIOLET,
          opacity: strong ? 0.75 : 0.45,
          intensity: strong ? 2.2 : 1.3,
          portrait: 0.3,
          duration: 0.42,
        });
        fx.tween(g.opacity, { value: 0, duration: 0.4, ease: 'power2.in' });
        fx.tween(g.object.position, { x: g.object.position.x - 0.12, duration: 0.4, ease: 'power1.out' });
      }, [], T_GLIDE + dt);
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

    /* S4 — THE GRAB: it lunges at the lens, in slow motion */
    c.shot(T_GRAB, GRAB);
    tl.call(() => {
      unTrack?.();
      stopMist?.();
      stopTrail?.();
      rig.breathing = 0;
      fx.key({ color: blood, intensity: 0.9, angle: 0.2, duration: 0.05 });
      fx.edgeGlow(blood, 0.55, 0.08);
      fx.post('saturation', 1.12, 0.08);
      say(fx.sfx('vfx_shadow', { volume: 0.8, rate: 1.1 }));
    }, [], T_GRAB);
    c.ramp(T_GRAB + 0.005, 0.28, { in: 0.03, hold: 0.24, out: 0.06 });
    tl.to(slab.body.position, { z: 0.62, duration: 0.13, ease: 'power3.out' }, T_GRAB + 0.01);
    tl.to(slab.body.rotation, { x: 0.12, z: -0.04, duration: 0.13, ease: 'power3.out' }, T_GRAB + 0.01);
    tl.call(() => {
      rig.kick(0, 0, 0.08);
      fx.fov(-3);
      fx.shake(0.2);
    }, [], T_GRAB + 0.06);
    // the slam (power4.in, invisible until it lands) starts on the last frames of the glide so it LANDS on the
    // slowed grab, then smoulders into the black over the first hit
    c.stamp(T_GRAB - 0.05, {
      text: '滅殺',
      font: 'cjk',
      x: 0.73,
      y: 0.45,
      size: 0.3,
      rotate: -5,
      color: '#E8202A',
      enter: 'slam',
      hold: 0.22,
      out: 0.08,
    });

    /* S5 — CUT TO BLACK: the beating */
    tl.call(() => {
      hush(0.04);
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
    tl.set(combo.box, { opacity: 1 }, HIT0);
    hits.forEach((h, i) => {
      const star = stars[i % stars.length]!;
      tl.call(() => fireHit(h, star), [], h.t);
      tl.fromTo(star.mesh.scale, { x: h.size * 0.6, y: h.size * 0.6 }, { x: h.size, y: h.size, duration: 0.05, ease: 'expo.out', immediateRender: false }, h.t);
      tl.fromTo(star.inten, { value: h.white ? 16 : 20 }, { value: 0, duration: 0.12, ease: 'power2.in', immediateRender: false }, h.t);
      tl.fromTo(star.ring, { value: 0.12 }, { value: 0.95, duration: 0.12, ease: 'power2.out', immediateRender: false }, h.t);
      // strobe glimpse: every time the light comes, the slab is caught somewhere else
      tl.set(slab.body.position, { x: h.pose[0], y: h.pose[1], z: h.pose[2] }, h.t);
      tl.set(slab.body.rotation, { x: h.pose[3], y: h.pose[4], z: h.pose[5] }, h.t);
      // the combo counter ticks
      tl.call(
        () => {
          combo.num.textContent = String(i + 1);
          combo.word.textContent = i === 0 ? 'HIT' : 'HITS';
        },
        [],
        h.t,
      );
      tl.fromTo(combo.num, { scale: 1.45 }, { scale: 1, duration: 0.05, ease: 'power2.out', immediateRender: false }, h.t);
    });

    /* the 14th: KO (signature) */
    const koAt = center.clone().add(new THREE.Vector3(0.05, 0.1, 0.55));
    const toLens = new THREE.Vector3();
    tl.call(() => {
      koStar.mesh.position.copy(koAt);
      koStar.mesh.quaternion.copy(fx.camera.quaternion);
      koStar.rot.value = 0.3;
      koStar.seed.value = 7;
      koStar.tint.value.set(crimson);
      combo.num.textContent = '14';
      combo.word.textContent = 'HITS';
      combo.box.style.color = '#FF3B2F';
      fx.sfx(signatureKey, { volume: 1, rate: 0.9 });
      fx.sfx('clash_crack', { volume: 0.75, rate: 0.82 });
      fx.sfx('vfx_impact', { volume: 0.6, rate: 0.7 });
      // white enough to hit, not a white-out (the post flash has a ×3 gain): the KO star must read through it
      // during the freeze
      fx.flash('#FFFFFF', 0.2, 0.12);
      // white, then blood (real time, not slowed by the freeze)
      fx.timeline().call(() => fx.flash(crimson, 0.24, 0.35), [], 0.07);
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
    tl.fromTo(combo.box, { scale: 1.7 }, { scale: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, T_KO);
    tl.to(combo.box, { opacity: 0, duration: 0.25, ease: 'power1.in' }, T_HEAVEN + 0.2);
    tl.set(slab.body.position, { x: 0.04, y: -0.03, z: 0.35 }, T_KO);
    tl.set(slab.body.rotation, { x: 0.1, y: -0.22, z: 0.2 }, T_KO);
    // starts big: the hit-stop freezes it at full size
    tl.fromTo(koStar.mesh.scale, { x: 2.6, y: 2.6 }, { x: 3.4, y: 3.4, duration: 0.08, ease: 'expo.out', immediateRender: false }, T_KO);
    tl.fromTo(koStar.inten, { value: 14 }, { value: 0, duration: 0.22, ease: 'power2.in', immediateRender: false }, T_KO);
    tl.fromTo(koStar.ring, { value: 0.1 }, { value: 1.0, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_KO);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */

    /* still black: the slab is already standing with its back to us */
    tl.set(slab.body.position, { x: 0, y: 0, z: 0 }, T_SWAP);
    tl.set(slab.body.rotation, { x: 0, y: 0, z: 0 }, T_SWAP);
    tl.set(slab.group.position, { x: center.x, y: center.y, z: center.z }, T_SWAP);
    tl.set(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y + Math.PI, z: rest.rotation.z }, T_SWAP);
    c.shot(T_SWAP, HEAVEN, { to: HEAVEN_PUSH, hold: T_S7 - T_SWAP + 0.1, ease: 'sine.out' });
    tl.call(() => fx.post('chroma', 0, 0.05), [], T_SWAP);

    /* S6 — HEAVEN: 天 is written in molten ink */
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
      fx.light([center.x, KY - 0.1, KZ + 0.7], { color: crimson, intensity: 38, distance: 8, attack: 0.2, duration: 1.7 });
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
    tl.to(ink.heat, { value: 0.35, duration: 0.5, ease: 'power1.out' }, T_HEAVEN + WRITE_DUR);
    tl.call(() => unTip?.(), [], T_HEAVEN + WRITE_DUR + 0.02);
    // the last stroke lands: a flare along the long horizontal of 天
    c.flare(T_HEAVEN + WRITE_DUR * 0.55, [center.x, KY + (0.5 - 0.455) * KS, KZ + 0.1], { color: '#FF6A4A', width: 7.5, height: 0.5, in: 0.05, out: 0.55, peak: 0.7 });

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
      }, [], T_HEAVEN + 0.12 + i * 0.13);
    });

    /* the Satsui no Hado ignites */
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

    /* S7 — THE TURN: closer, low, from P2's side; it turns to face us and the camera rises */
    // Heaven cools down before the cut, so the back of the slab and its burning 天 carry the shot
    tl.to(sky.inten, { value: 1.9, duration: 0.3, ease: 'power1.inOut' }, T_S7 - 0.2);
    c.shot(T_S7, TURN_A, { to: TURN_B, hold: T_TURN - T_S7 + 0.2, roll: -0.05, rollTo: -0.02, ease: 'sine.out' });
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
    c.move(T_TURN + 0.2, FINAL, 0.62, 'power2.inOut');
    c.roll(T_TURN + 0.2, 0, 0.5, 'sine.inOut');
    // Heaven steps back so the portrait reads (and ducks under the hero frame's flash, see below)…
    tl.to(sky.inten, { value: 0.55, duration: T_HERO - (T_TURN + 0.2), ease: 'power1.in' }, T_TURN + 0.2);
    // …and sinks with the camera rise (same move), so 天 stays whole below the HUD title
    tl.to(skyMesh.position, { y: KY_FINAL, duration: 0.62, ease: 'power2.inOut' }, T_TURN + 0.2);
    tl.to(skyMesh.scale, { x: KS_FINAL / KS, y: KS_FINAL / KS, duration: 0.62, ease: 'power2.inOut' }, T_TURN + 0.2);
    tl.call(() => {
      fx.post('exposure', 1.0, 0.3);
      fx.post('vignette', 1.05, 0.4);
      fx.post('saturation', 1.05, 0.4);
      fx.ambience(0.14, 0.35);
      fx.edgeGlow(blood, 0.18, 0.4);
    }, [], T_HERO - 0.04);
    // the hero frame's flash + bloom kick would add to the bloom of the huge additive 天 and the aura and veil
    // the whole frame: both duck for the flash, then come back up as it decays
    tl.to(sky.inten, { value: 1.2, duration: 0.6, ease: 'power1.inOut' }, T_HERO + 0.12);
    tl.to(aura.op, { value: 0.45, duration: 0.05, ease: 'power2.out' }, T_HERO - 0.05);
    tl.to(aura.op, { value: 0.85, duration: 0.6, ease: 'power1.inOut' }, T_HERO + 0.12);
    c.heroFrame(T_HERO, { color: '#FF6A3D', flareColor: '#FFD2B8', freeze: 0.08 });
    // …and the kit's full-screen flash (0.22 × the post's ×3 gain, held by the freeze) would still bury the slab
    // under a cream veil right as the title lands: same instant, called after it, so this softer one replaces it
    tl.call(() => fx.flash('#FFE2C8', 0.08, 0.3), [], T_HERO);
    tl.call(() => fx.key({ color: mixHex(WARM_KEY, blood, 0.3), intensity: 1.0, angle: 0.25, duration: 0.6 }), [], T_HERO + 0.3);

    /* settle; the kanji and the aura burn out after the cut */
    tl.call(() => {
      fx.tween(sky.op, { value: 0, duration: 1.2, delay: 0.25, ease: 'power1.in' });
      fx.tween(aura.op, { value: 0, duration: 1.1, delay: 0.35, ease: 'power1.in' });
    }, [], T_SETTLE);
    tl.call(() => stopEmbers?.(), [], T_SETTLE + 0.12);
    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.08 }, '>');
  },
};

export default ragingDemon;
