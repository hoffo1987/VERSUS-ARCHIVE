import * as THREE from 'three/webgpu';
import {
  uniform,
  float,
  vec2,
  vec3,
  uv,
  abs,
  dot,
  length,
  smoothstep,
  step,
  atan,
  fract,
  floor,
  sin,
  mix,
  hash,
  texture,
  select,
  positionLocal,
  normalView,
  positionViewDirection,
  mx_noise_float,
  mx_worley_noise_vec2,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { Voice } from '../../engine/AudioManager';
import type { CameraPose } from '../../engine/CameraRig';
import { reveal, enterFrom, settle, mixHex } from '../choreo';

/**
 * DODICI RINTOCCHI — Ainz Ooal Gown (Overlord). Super-tier: «The Goal of All Life Is Death».
 * ~2.62 s (+0.45 s director prelude, +~0.05 s of hit-stop).
 *
 * 0.00  The gag. After the prelude's apocalyptic alarm… *ka-ching*: a tiny cash-shop hourglass pops
 *       over the pedestal on a pastel gacha shine, with a paper price tag ("CASH SHOP ×1"). Close-up.
 * 0.24  An invisible bony grip: the glass squeezes and cracks.
 * 0.34  CRUNCH — crushed. Glass shards, gold sand sparkles, the tag flips away.
 * 0.41  Instant cast: a whole super-tier magic circle (gold runes, violet hexagram) snaps onto the
 *       table in a single frame — the casting time the hourglass just paid to skip.
 * 0.55  TIME STOP (the character SFX: click … click at +1.0 s). Colour drains, the room goes dark,
 *       the sand, the shards and the tag hang in mid-air, the magic circle stops turning, the
 *       camera's breath dies. Only Ainz's magic moves: the lens pulls back and down…
 * 0.60  …revealing a giant ornate clock (black face, gold arcade, Roman numerals) irising open behind
 *       the pedestal, and above it a huge hooded reaper rising from behind the table, skeletal hand
 *       on the clock's rim, scythe raised over its hood. 0.90: two crimson eyes ignite.
 * 0.84  Twelve ticks, accelerating. Each one snaps the hand, sends a dark ring through the room and
 *       turns the struck numeral crimson while a crimson wedge eats the dial. The reaper looms.
 * 1.40  Wind-up: the scythe draws back, the eyes flare.
 * 1.55  XII — on the time-stop's own second click. A death knell. Time resumes, colour floods back
 *       and the scythe sweeps: a giant dark-violet crescent reaps across the whole table, every
 *       slab on it flinching as the blade passes, purple-black miasma in its wake (the price tag
 *       gets reaped too). 1.63: the cut — hit-stop and one hairline slit across the frame.
 * 1.60  Clock, reaper and scythe burn away into violet embers and miasma; the miasma pours into
 *       the pedestal while the camera returns to the reveal.
 * 1.86  The slab rises out of the miasma. 2.06: two crimson glints in Ainz's eye sockets.
 * 2.40  Settle (portrait clean from ~2.25).
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

const TAU = Math.PI * 2;

const GOLD_REF = '#E6B84C';
const VIOLET_REF = '#7B4FD8';
const CRIMSON = '#E0182C';
const INK = '#06040A';
const GLASS = '#DCE8F4';
const SAND = '#D9B25A';
const PINK = '#FF9EC8';
const PAPER_BITS = ['#F2EDE4', '#E4DCCB', '#CFC7B8'] as const;
const MIASMA = ['#150C1F', '#24163A', '#0D0814'] as const;

/* beats (timeline seconds; the director's 0.45 s prelude comes before 0) */
const T_USE = 0.24;
const T_CRUSH = 0.34;
const T_CAST = 0.41;
const T_STOP = 0.55;
const T_CLOCK = 0.6;
const T_EYES = 0.9;
const T_WIND = 1.4;
/** XII: the time-stop SFX's built-in second click lands exactly 1.0 s after the first. */
const T_XII = T_STOP + 1.0;
const T_CUT = 1.63;
const T_FADE = 1.6;
const T_GATHER = 1.68;
const T_CAM = 1.72;
const T_REVEAL = 1.86;
const T_GLINT = 2.06;
const T_LOCK = 2.34;
const T_SETTLE = 2.4;

/** Twelve ticks, accelerating (intervals 85 → 45 ms), the last one on XII. */
const TICKS: readonly number[] = (() => {
  const out: number[] = [];
  let t = 0.835;
  for (let k = 0; k < 12; k++) {
    out.push(k === 11 ? T_XII : t);
    t += 0.085 - 0.004 * k;
  }
  return out;
})();

/* staging (world units; x/z relative to the pedestal) */
const CLOCK_Y = 1.95;
const CLOCK_R = 1.75;
const RING_R = 3.3;
/** Reaper plane: x ∈ [−3.6, 3.6], y ∈ [−1.6, 6.4] (y measured from the table top). */
const REAPER_W = 7.2;
const REAPER_H = 8.0;
const REAPER_TOP = 6.4;
const REAPER_EYES: readonly (readonly [number, number])[] = [
  [-0.165, 4.63],
  [0.165, 4.63],
];
/**
 * Where reaperRoot settles (table-top units). Lowered so that, from the LOOM pose, the hood and the
 * crimson eyes read below the HUD title band (eyes ~⅓ from the top, peering over the clock's rim).
 */
const REAPER_ROOT_Y = -0.75;
/** The reaper's right hand (screen left): the scythe pivots on it. */
const GRIP = [-2.75, 2.75] as const;
const SCY_REST = 0.3;
const SCY_WIND = 0.62;
const SCY_END = -2.2;
/** Ainz's eye sockets on the slab face (slab-local units, measured on his portrait). */
const SLAB_EYES: readonly (readonly [number, number])[] = [
  [-0.018, 0.258],
  [0.018, 0.258],
];

/* the reaping crescent (in its own tilted plane) */
const CR_OUT = 6.0;
const CR_WID = 1.5;
const CR_Y = 2.6;
const CR_TILT = -1.15;
const HEAD_END = Math.PI + 0.05;
const HEAD_DUR = 0.24;
/** Seconds after XII for the (power3.out) crescent head to reach arc parameter s. */
const headAt = (s: number): number => HEAD_DUR * (1 - Math.cbrt(1 - Math.min(1, Math.max(0, s / HEAD_END))));

const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'] as const;

const cu = (hex: string): CU => uniform(new THREE.Color(hex));
const fresnel = (p: number) => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(p);

function basic(fx: FxScope, o: { add?: boolean; depthTest?: boolean } = {}): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: o.depthTest ?? true,
      fog: false,
      side: THREE.DoubleSide,
      blending: o.add === false ? THREE.NormalBlending : THREE.AdditiveBlending,
    }),
  );
}

function prep<T extends THREE.Object3D>(o: T, order: number): T {
  o.renderOrder = order;
  o.frustumCulled = false;
  return o;
}

/* ── canvases (rastered once per session; every play wraps them in tracked textures) ─────── */

let clockCanvas: HTMLCanvasElement | null = null;
let reaperCanvas: HTMLCanvasElement | null = null;
let scytheCanvas: HTMLCanvasElement | null = null;
let tagCanvas: HTMLCanvasElement | null = null;

function wrap(fx: FxScope, c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = fx.track(new THREE.CanvasTexture(c));
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Clock face, channel-packed: R gold ornament, G numerals, B minute track (radial, tops outward). */
function drawClock(): HTMLCanvasElement {
  const S = 1024;
  const R = S / 2;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.translate(R, R);
  g.globalCompositeOperation = 'lighter';
  const ORN = '#FF0000';
  const NUM = '#00FF00';
  const TCK = '#0000FF';
  const ring = (r: number, w: number, col: string, dash: number[] = []): void => {
    g.beginPath();
    g.setLineDash(dash);
    g.lineWidth = w;
    g.strokeStyle = col;
    g.arc(0, 0, r, 0, TAU);
    g.stroke();
    g.setLineDash([]);
  };
  const radial = (a: number, r0: number, r1: number, w: number, col: string): void => {
    const s = Math.sin(a);
    const k = -Math.cos(a);
    g.beginPath();
    g.lineWidth = w;
    g.strokeStyle = col;
    g.lineCap = 'butt';
    g.moveTo(s * r0, k * r0);
    g.lineTo(s * r1, k * r1);
    g.stroke();
  };
  // bezel: heavy outer ring, hairline, hour diamonds set between them
  ring(R * 0.972, 15, ORN);
  ring(R * 0.944, 3, ORN);
  for (let i = 0; i < 12; i++) {
    g.save();
    g.rotate((i / 12) * TAU);
    g.translate(0, -R * 0.958);
    g.beginPath();
    g.fillStyle = ORN;
    g.moveTo(0, -9);
    g.lineTo(6, 0);
    g.lineTo(0, 9);
    g.lineTo(-6, 0);
    g.closePath();
    g.fill();
    g.restore();
  }
  // minute track
  for (let i = 0; i < 60; i++) {
    const major = i % 5 === 0;
    radial((i / 60) * TAU, R * (major ? 0.862 : 0.884), R * 0.932, major ? 6 : 2.4, TCK);
  }
  ring(R * 0.858, 2, ORN);
  // numerals
  g.fillStyle = NUM;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 ${Math.round(R * 0.112)}px "Cinzel", "Trajan Pro", Georgia, "Times New Roman", serif`;
  for (let k = 1; k <= 12; k++) {
    g.save();
    g.rotate((k / 12) * TAU);
    g.translate(0, -R * 0.783);
    g.fillText(ROMAN[k - 1]!, 0, 0);
    g.restore();
  }
  ring(R * 0.705, 3, ORN);
  // gothic arcade: one pointed arch (with a pierced trefoil) under every numeral, spokes between
  const w = R * 0.118;
  for (let i = 0; i < 12; i++) {
    g.save();
    g.rotate((i / 12) * TAU);
    g.beginPath();
    g.lineWidth = 3;
    g.strokeStyle = ORN;
    g.moveTo(-w, -R * 0.522);
    g.quadraticCurveTo(-w, -R * 0.635, 0, -R * 0.69);
    g.quadraticCurveTo(w, -R * 0.635, w, -R * 0.522);
    g.stroke();
    for (const [dx, dy] of [
      [0, -0.612],
      [-0.024, -0.578],
      [0.024, -0.578],
    ] as const) {
      g.beginPath();
      g.lineWidth = 2;
      g.arc(dx * R, dy * R, R * 0.017, 0, TAU);
      g.stroke();
    }
    g.restore();
    radial((i / 12) * TAU + TAU / 24, R * 0.516, R * 0.705, 2.5, ORN);
  }
  ring(R * 0.516, 2.5, ORN);
  ring(R * 0.4, 4, ORN, [12, 9]);
  // rosette: 12-point star
  g.beginPath();
  g.lineWidth = 2.5;
  g.strokeStyle = ORN;
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * TAU;
    const r = i % 2 === 0 ? R * 0.31 : R * 0.13;
    const x = Math.sin(a) * r;
    const y = -Math.cos(a) * r;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.stroke();
  ring(R * 0.075, 5, ORN);
  return c;
}

/** The reaper: black hooded silhouette with a violet halo, a dim skull in the hood, gold trim, a crimson clasp. */
function drawReaper(): HTMLCanvasElement {
  const K = 125;
  const c = document.createElement('canvas');
  c.width = Math.round(REAPER_W * K);
  c.height = Math.round(REAPER_H * K);
  const g = c.getContext('2d')!;
  const X = (x: number): number => (x + REAPER_W / 2) * K;
  const Y = (y: number): number => (REAPER_TOP - y) * K;
  const m = (x: number, y: number): void => g.moveTo(X(x), Y(y));
  const l = (x: number, y: number): void => g.lineTo(X(x), Y(y));
  const b = (x1: number, y1: number, x2: number, y2: number, x: number, y: number): void =>
    g.bezierCurveTo(X(x1), Y(y1), X(x2), Y(y2), X(x), Y(y));
  const robe = (): void => {
    g.beginPath();
    m(0.1, 6.0);
    b(0.55, 5.95, 0.95, 5.6, 1.05, 5.05);
    b(1.12, 4.7, 1.2, 4.45, 1.5, 4.25);
    b(1.9, 4.15, 2.35, 4.1, 2.6, 3.85);
    b(2.85, 3.6, 2.95, 3.2, 2.9, 2.85);
    l(3.12, 2.35);
    l(2.78, 2.44);
    l(2.62, 2.26);
    l(2.36, 2.46);
    b(2.4, 2.0, 2.5, 1.3, 2.8, 0.6);
    b(2.95, 0.1, 3.0, -0.8, 3.1, -1.6);
    l(-3.1, -1.6);
    b(-3.0, -0.8, -2.95, 0.1, -2.8, 0.6);
    b(-2.5, 1.3, -2.45, 2.0, -2.5, 2.6);
    l(-2.46, 2.86);
    l(-2.7, 3.02);
    l(-2.95, 2.9);
    l(-3.22, 3.06);
    b(-3.05, 3.45, -2.95, 3.75, -2.6, 3.9);
    b(-2.3, 4.1, -1.9, 4.15, -1.5, 4.25);
    b(-1.2, 4.45, -1.12, 4.7, -1.05, 5.05);
    b(-0.95, 5.6, -0.4, 5.95, 0.1, 6.0);
    g.closePath();
  };
  const hood = (): void => {
    g.beginPath();
    m(0, 5.55);
    b(0.45, 5.5, 0.7, 5.1, 0.68, 4.6);
    b(0.66, 4.1, 0.35, 3.85, 0, 3.8);
    b(-0.35, 3.85, -0.66, 4.1, -0.68, 4.6);
    b(-0.7, 5.1, -0.45, 5.5, 0, 5.55);
    g.closePath();
  };
  // halo (the backlight catching the edges of the robe)
  g.save();
  g.shadowColor = '#8B5CF0';
  g.shadowBlur = 52;
  g.fillStyle = '#3A2470';
  robe();
  g.fill();
  g.fill();
  g.restore();
  // body
  g.fillStyle = '#050308';
  robe();
  g.fill();
  // inner rim light + robe folds, clipped to the silhouette
  g.save();
  robe();
  g.clip();
  g.strokeStyle = 'rgba(132, 92, 220, 0.55)';
  g.lineWidth = 16;
  robe();
  g.stroke();
  g.strokeStyle = 'rgba(176, 140, 255, 0.55)';
  g.lineWidth = 4;
  robe();
  g.stroke();
  g.strokeStyle = 'rgba(64, 42, 108, 0.75)';
  g.lineWidth = 5;
  g.lineCap = 'round';
  const folds: readonly (readonly [number, number, number, number, number, number])[] = [
    [0.8, 5.05, 1.05, 4.7, 1.25, 4.3],
    [-0.8, 5.05, -1.05, 4.7, -1.25, 4.3],
    [1.9, 4.1, 2.3, 3.7, 2.55, 3.2],
    [-1.9, 4.1, -2.3, 3.7, -2.55, 3.2],
    [2.6, 2.0, 2.75, 1.2, 2.95, 0.3],
    [-2.6, 2.0, -2.75, 1.2, -2.95, 0.3],
    [2.45, 1.6, 2.55, 0.8, 2.6, 0.1],
    [-2.45, 1.6, -2.55, 0.8, -2.6, 0.1],
  ];
  for (const [x0, y0, qx, qy, x1, y1] of folds) {
    g.beginPath();
    m(x0, y0);
    g.quadraticCurveTo(X(qx), Y(qy), X(x1), Y(y1));
    g.stroke();
  }
  g.restore();
  // hood cavity + gold trim
  g.fillStyle = '#010002';
  hood();
  g.fill();
  g.strokeStyle = '#9C7628';
  g.lineWidth = 7;
  hood();
  g.stroke();
  // skull, dim in the hood's shadow
  const bone = g.createLinearGradient(0, Y(5.15), 0, Y(4.05));
  bone.addColorStop(0, '#7E7489');
  bone.addColorStop(1, '#2E2836');
  g.fillStyle = bone;
  g.beginPath();
  g.ellipse(X(0), Y(4.78), 0.37 * K, 0.36 * K, 0, 0, TAU);
  g.fill();
  g.beginPath();
  m(-0.33, 4.66);
  b(-0.3, 4.35, -0.2, 4.12, 0, 4.08);
  b(0.2, 4.12, 0.3, 4.35, 0.33, 4.66);
  g.closePath();
  g.fill();
  g.fillStyle = '#000';
  for (const s of [-1, 1]) {
    g.beginPath();
    m(s * 0.27, 4.74);
    l(s * 0.06, 4.66);
    l(s * 0.08, 4.55);
    l(s * 0.25, 4.57);
    g.closePath();
    g.fill();
  }
  g.beginPath();
  m(0, 4.5);
  l(-0.05, 4.4);
  l(0, 4.37);
  l(0.05, 4.4);
  g.closePath();
  g.fill();
  g.strokeStyle = '#0C0A10';
  g.lineWidth = 3;
  g.beginPath();
  m(-0.17, 4.25);
  l(0.17, 4.25);
  for (let i = -3; i <= 3; i++) {
    m(i * 0.05, 4.19);
    l(i * 0.05, 4.31);
  }
  g.stroke();
  // crimson clasp at the throat
  const gem = g.createRadialGradient(X(-0.02), Y(4.02), 1, X(0), Y(3.98), 0.1 * K);
  gem.addColorStop(0, '#FF6A74');
  gem.addColorStop(0.45, '#D8182A');
  gem.addColorStop(1, '#4A040C');
  g.fillStyle = gem;
  g.beginPath();
  g.arc(X(0), Y(3.98), 0.1 * K, 0, TAU);
  g.fill();
  // left hand (screen right): bony fingers curling over the clock's rim
  const bones = (pts: readonly (readonly [number, number])[], w: number): void => {
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const [col, lw] of [
      ['#050308', w + 4],
      ['#8D8498', w],
    ] as const) {
      g.strokeStyle = col;
      g.lineWidth = lw;
      g.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? m(x, y) : l(x, y)));
      g.stroke();
    }
  };
  bones(
    [
      [2.5, 2.42],
      [2.3, 2.36],
    ],
    12,
  );
  for (let i = 0; i < 4; i++) {
    const dy = i * 0.075;
    bones(
      [
        [2.3, 2.45 - dy],
        [2.04, 2.52 - dy],
        [1.86, 2.46 - dy],
        [1.74, 2.36 - dy],
      ],
      6,
    );
  }
  bones(
    [
      [2.28, 2.22],
      [2.08, 2.08],
      [1.9, 2.12],
    ],
    6,
  );
  return c;
}

/** The scythe, in pivot-local units (the grip at the origin, shaft along +y, blade curling right). */
function drawScythe(): HTMLCanvasElement {
  const K = 160;
  const c = document.createElement('canvas');
  c.width = 640;
  c.height = 960;
  const g = c.getContext('2d')!;
  const X = (x: number): number => 120 + x * K;
  const Y = (y: number): number => 560 - y * K;
  const shaft = (): void => {
    g.beginPath();
    g.moveTo(X(-0.22), Y(-2.3));
    g.quadraticCurveTo(X(0.12), Y(0.3), X(0.3), Y(2.85));
  };
  const blade = (): void => {
    g.beginPath();
    g.moveTo(X(0.2), Y(2.98));
    g.quadraticCurveTo(X(1.6), Y(3.6), X(3.0), Y(1.95));
    g.quadraticCurveTo(X(1.7), Y(2.95), X(0.38), Y(2.68));
    g.closePath();
  };
  g.lineCap = 'round';
  // halos
  g.save();
  g.shadowColor = '#8B5CF0';
  g.shadowBlur = 26;
  g.strokeStyle = '#3B2766';
  g.lineWidth = 16;
  shaft();
  g.stroke();
  g.fillStyle = '#3B2766';
  blade();
  g.fill();
  g.restore();
  // shaft
  g.strokeStyle = '#0E0912';
  g.lineWidth = 13;
  shaft();
  g.stroke();
  g.strokeStyle = 'rgba(150, 110, 230, 0.5)';
  g.lineWidth = 2;
  shaft();
  g.stroke();
  // blade: dark steel at the spine, pale violet at the edge
  const steel = g.createLinearGradient(X(1.5), Y(3.35), X(1.6), Y(2.6));
  steel.addColorStop(0, '#120E18');
  steel.addColorStop(0.7, '#3A2D52');
  steel.addColorStop(1, '#8C78B8');
  g.fillStyle = steel;
  blade();
  g.fill();
  g.save();
  g.shadowColor = '#B48CFF';
  g.shadowBlur = 14;
  g.strokeStyle = '#EADFFF';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(X(3.0), Y(1.95));
  g.quadraticCurveTo(X(1.7), Y(2.95), X(0.38), Y(2.68));
  g.stroke();
  g.restore();
  // gold fittings
  g.fillStyle = '#9C7628';
  g.fillRect(X(0.18), Y(2.98), 0.2 * K, 0.12 * K);
  g.beginPath();
  g.arc(X(-0.22), Y(-2.3), 0.065 * K, 0, TAU);
  g.fill();
  // the bony grip (rotates with the scythe)
  const bones = (pts: readonly (readonly [number, number])[], w: number): void => {
    for (const [col, lw] of [
      ['#050308', w + 4],
      ['#8D8498', w],
    ] as const) {
      g.strokeStyle = col;
      g.lineWidth = lw;
      g.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(X(x), Y(y)) : g.lineTo(X(x), Y(y))));
      g.stroke();
    }
  };
  bones(
    [
      [-0.1, 0.05],
      [-0.3, 0.28],
    ],
    9,
  );
  for (let i = 0; i < 4; i++) {
    const y = -0.15 + i * 0.085;
    bones(
      [
        [-0.17, y],
        [0.17, y + 0.012],
      ],
      9,
    );
  }
  bones(
    [
      [-0.14, 0.2],
      [0.08, 0.27],
    ],
    7,
  );
  return c;
}

/** The cash-shop price tag. */
function drawTag(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 176;
  const g = c.getContext('2d')!;
  const rr = (x: number, y: number, w: number, h: number, r: number): void => {
    g.beginPath();
    g.moveTo(x + r, y);
    g.lineTo(x + w - r, y);
    g.quadraticCurveTo(x + w, y, x + w, y + r);
    g.lineTo(x + w, y + h - r);
    g.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    g.lineTo(x + r, y + h);
    g.quadraticCurveTo(x, y + h, x, y + h - r);
    g.lineTo(x, y + r);
    g.quadraticCurveTo(x, y, x + r, y);
    g.closePath();
  };
  g.fillStyle = '#F2EDE4';
  rr(6, 6, 500, 164, 16);
  g.fill();
  g.strokeStyle = '#16171A';
  g.lineWidth = 3;
  rr(14, 14, 484, 148, 11);
  g.stroke();
  // punched hole with a brass eyelet
  g.globalCompositeOperation = 'destination-out';
  g.beginPath();
  g.arc(46, 88, 13, 0, TAU);
  g.fill();
  g.globalCompositeOperation = 'source-over';
  g.strokeStyle = '#A68B5B';
  g.lineWidth = 5;
  g.beginPath();
  g.arc(46, 88, 15, 0, TAU);
  g.stroke();
  g.fillStyle = '#16171A';
  g.textBaseline = 'middle';
  g.font = '800 54px "JetBrains Mono", ui-monospace, Menlo, monospace';
  g.fillText('CASH SHOP', 82, 66);
  g.fillStyle = '#B58A2E';
  g.fillRect(84, 100, 396, 4);
  g.fillStyle = '#16171A';
  g.font = '700 27px "JetBrains Mono", ui-monospace, Menlo, monospace';
  g.fillText('×1 · LANCIO ISTANTANEO', 84, 132);
  return c;
}

/* ── materials & kits ───────────────────────────────────────────────────────────────────── */

interface Hourglass {
  root: THREE.Group;
  body: THREE.Group;
  sandTop: THREE.Mesh;
  sandBot: THREE.Mesh;
  stream: THREE.Mesh;
  crack: FU;
  raysOp: FU;
  raysSpin: FU;
}

function makeHourglass(fx: FxScope, c: { gold: CU; goldHot: CU; pink: CU; glass: CU; sand: CU }): Hourglass {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  // glass bulbs, with a worley crack network that a uniform switches on
  const prof: readonly (readonly [number, number])[] = [
    [0.004, -0.245],
    [0.1, -0.235],
    [0.122, -0.19],
    [0.118, -0.11],
    [0.075, -0.045],
    [0.016, 0],
    [0.075, 0.045],
    [0.118, 0.11],
    [0.122, 0.19],
    [0.1, 0.235],
    [0.004, 0.245],
  ];
  const crack = uniform(0);
  const glassMat = basic(fx);
  const fr = fresnel(2.2);
  const w = mx_worley_noise_vec2(positionLocal.mul(34.0));
  const lines = smoothstep(0.05, 0.0, w.y.sub(w.x)).mul(crack);
  glassMat.colorNode = c.glass.mul(fr.mul(1.4).add(0.1)).add(vec3(1, 1, 1).mul(lines.mul(2.4)));
  glassMat.opacityNode = fr.mul(0.75).add(0.06).add(lines).min(1.0);
  body.add(prep(new THREE.Mesh(new THREE.LatheGeometry(prof.map(([x, y]) => new THREE.Vector2(x, y)), 28), glassMat), 27));
  // brass frame
  const metal = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#B58A2E', metalness: 1, roughness: 0.3 }));
  metal.emissiveNode = c.gold.mul(fresnel(1.6).mul(0.9).add(0.18));
  const capGeo = new THREE.CylinderGeometry(0.152, 0.152, 0.028, 28);
  const knobGeo = new THREE.SphereGeometry(0.03, 12, 8);
  for (const s of [-1, 1]) {
    const cap = new THREE.Mesh(capGeo, metal);
    cap.position.y = s * 0.259;
    const knob = new THREE.Mesh(knobGeo, metal);
    knob.position.y = s * 0.29;
    body.add(cap, knob);
  }
  const postGeo = new THREE.CylinderGeometry(0.0075, 0.0075, 0.52, 6);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * TAU + 0.5;
    const post = new THREE.Mesh(postGeo, metal);
    post.position.set(Math.cos(a) * 0.138, 0, Math.sin(a) * 0.138);
    body.add(post);
  }
  // sand: draining cone (pivot at its apex), growing pile (pivot at its base), thin stream
  const sandMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: SAND, roughness: 0.85, metalness: 0 }));
  sandMat.emissiveNode = c.sand.mul(0.45);
  const topGeo = new THREE.ConeGeometry(0.098, 0.13, 22);
  topGeo.rotateX(Math.PI);
  topGeo.translate(0, 0.065, 0);
  const sandTop = new THREE.Mesh(topGeo, sandMat);
  sandTop.position.y = 0.05;
  const botGeo = new THREE.ConeGeometry(0.105, 0.085, 22);
  botGeo.translate(0, 0.0425, 0);
  const sandBot = new THREE.Mesh(botGeo, sandMat);
  sandBot.position.y = -0.243;
  sandBot.scale.set(0.6, 0.3, 0.6);
  const stream = new THREE.Mesh(new THREE.CylinderGeometry(0.0035, 0.0035, 0.27, 6), sandMat);
  stream.position.y = -0.085;
  body.add(sandTop, sandBot, stream);
  // gacha shine behind it
  const raysOp = uniform(0);
  const raysSpin = uniform(0);
  const raysMat = basic(fx);
  {
    const q = uv().sub(0.5).mul(2.0);
    const r = length(q);
    const rays = sin(atan(q.y, q.x).mul(12.0).add(raysSpin)).mul(0.5).add(0.5).pow(4.0);
    raysMat.colorNode = mix(c.goldHot, c.pink, r.min(1.0)).mul(1.6);
    raysMat.opacityNode = rays.mul(smoothstep(1.0, 0.15, r)).mul(0.8).add(smoothstep(0.4, 0.0, r).mul(0.5)).mul(raysOp);
  }
  const rays = prep(new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), raysMat), 25);
  rays.position.z = -0.12;
  root.add(rays);
  return { root, body, sandTop, sandBot, stream, crack, raysOp, raysSpin };
}

interface TableCircle {
  group: THREE.Group;
  draw: FU;
  inten: FU;
}

/** Super-tier magic circle: gold rings and procedural runes, a violet hexagram inside. */
function makeTableCircle(fx: FxScope, radius: number, gold: CU, violet: CU): TableCircle {
  const draw = uniform(0);
  const inten = uniform(0);
  const mat = basic(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const f = fract(atan(q.x, q.y).div(TAU).add(1.0));
  const ring = (rr: number, w: number) => smoothstep(w, 0.0, abs(r.sub(rr)));
  const rings = ring(0.975, 0.008).add(ring(0.935, 0.004)).add(ring(0.655, 0.005)).add(ring(0.61, 0.003));
  // rune band (0.68 → 0.91): one glyph per angular cell, built from hashed strokes
  const N = 40;
  const cell = floor(f.mul(N));
  const cu0 = fract(f.mul(N));
  const h1 = hash(cell.add(3.0));
  const h2 = hash(cell.add(17.0));
  const h3 = hash(cell.add(41.0));
  const v = r.sub(0.68).div(0.23);
  const box = step(0.15, v).mul(step(v, 0.85)).mul(step(0.2, cu0)).mul(step(cu0, 0.8));
  const stem = smoothstep(0.1, 0.05, abs(cu0.sub(0.5))).mul(step(0.25, h1));
  const bar = smoothstep(0.07, 0.035, abs(v.sub(h2.mul(0.5).add(0.25))));
  const diag = smoothstep(0.08, 0.04, abs(cu0.sub(0.5).sub(v.sub(0.5).mul(h3.mul(2.0).sub(1.0).mul(0.8))))).mul(step(0.55, h3));
  const glyph = stem.max(bar).max(diag).mul(box);
  // hexagram: six chords at half the radius of the 0.61 ring (its vertices sit on the ring)
  let hex: THREE.Node<'float'> = float(0);
  for (let j = 0; j < 6; j++) {
    const a = Math.PI / 6 + (j * Math.PI) / 3;
    const d = abs(dot(q, vec2(Math.cos(a), Math.sin(a))).sub(0.305));
    hex = hex.max(smoothstep(0.006, 0.0, d));
  }
  hex = hex.mul(step(r, 0.61));
  const drawn = step(f, draw).mul(step(r, 1.0));
  mat.colorNode = gold.mul(rings.add(glyph)).mul(inten).add(violet.mul(hex.mul(inten).mul(1.3)));
  mat.opacityNode = rings.add(glyph).add(hex).min(1.0).mul(drawn);
  const mesh = prep(new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat), 16);
  mesh.rotation.x = -Math.PI / 2;
  const group = new THREE.Group();
  group.add(mesh);
  return { group, draw, inten };
}

interface Clock {
  mesh: THREE.Mesh;
  form: FU;
  draw: FU;
  hand: FU;
  cur: FU;
  flash: FU;
  doom: FU;
  dissolve: FU;
}

function makeClock(
  fx: FxScope,
  tex: THREE.Texture,
  c: { gold: CU; goldHot: CU; crimson: CU; violet: CU; face: CU; faceHi: CU },
): Clock {
  const form = uniform(0);
  const draw = uniform(0);
  const hand = uniform(0);
  const cur = uniform(-1);
  const flash = uniform(0);
  const doom = uniform(0);
  const dissolve = uniform(-0.1);
  const mat = basic(fx, { add: false });
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const f = fract(atan(q.x, q.y).div(TAU).add(1.0));
  const px = texture(tex);
  // iris open + angular draw-in
  const edge = form.mul(1.04);
  const iris = smoothstep(edge, edge.sub(0.06), r);
  const front = smoothstep(0.04, 0.0, abs(r.sub(edge.sub(0.03)))).mul(float(1).sub(form).mul(2.0).min(1.0));
  const disc = smoothstep(1.0, 0.985, r);
  const drawn = step(f, draw);
  // countdown: numeral slot (XII = 0) and the hand progress at which it is struck
  const slot = floor(fract(f.add(1 / 24)).mul(12.0));
  const thr = select(slot.lessThan(0.5), float(1.0), slot.div(12.0));
  const passed = step(thr, hand.add(0.001));
  const struck = step(abs(slot.sub(cur)), 0.5).mul(flash);
  const wedge = step(f, hand).mul(step(0.001, hand));
  // face
  const face = mix(c.face, c.faceHi, smoothstep(0.95, 0.0, r).mul(0.6))
    .add(c.crimson.mul(wedge.mul(smoothstep(0.69, 0.08, r)).mul(0.22)))
    .add(c.crimson.mul(doom.mul(0.35).mul(smoothstep(1.0, 0.2, r))));
  const ornCol = c.gold.mul(doom.mul(0.8).add(1.25));
  const numCol = mix(c.gold.mul(1.5), c.crimson.mul(2.4), passed).mul(struck.mul(2.0).add(1.0)).add(vec3(1, 1, 1).mul(struck.mul(1.2)));
  const tickCol = mix(c.gold.mul(0.8), c.crimson.mul(1.8), wedge);
  let col = mix(face, ornCol, px.r.mul(drawn));
  col = mix(col, numCol, px.g.mul(drawn));
  col = mix(col, tickCol, px.b.mul(drawn));
  // burn-away
  const n = mx_noise_float(vec3(q.mul(4.5), 2.7)).mul(0.5).add(0.5);
  const keep = smoothstep(dissolve, dissolve.add(0.03), n);
  const burn = smoothstep(dissolve.add(0.09), dissolve, n).mul(keep).mul(step(0.0, dissolve));
  mat.colorNode = col.add(c.goldHot.mul(front.mul(3.0))).add(c.violet.mul(burn.mul(4.0)));
  mat.opacityNode = disc.mul(iris).mul(keep);
  const mesh = prep(new THREE.Mesh(new THREE.PlaneGeometry(CLOCK_R * 2, CLOCK_R * 2), mat), 20);
  return { mesh, form, draw, hand, cur, flash, doom, dissolve };
}

interface PulseRing {
  mesh: THREE.Mesh;
  prog: FU;
  inten: FU;
}

/** A dark ring with a violet leading edge (normal blending: it darkens what it crosses). */
function makePulseRing(fx: FxScope, geo: THREE.BufferGeometry, ink: CU, violet: CU): PulseRing {
  const prog = uniform(0);
  const inten = uniform(0);
  const mat = basic(fx, { add: false });
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const d = r.sub(prog);
  const band = smoothstep(0.07, 0.0, abs(d));
  const lead = smoothstep(0.012, 0.0, abs(d.sub(0.028)));
  const life = float(1).sub(prog).max(0.0).pow(1.2);
  mat.colorNode = mix(ink, violet.mul(2.6), lead);
  mat.opacityNode = band.mul(0.72).max(lead).mul(life).mul(inten).mul(step(r, 1.0));
  return { mesh: prep(new THREE.Mesh(geo, mat), 21), prog, inten };
}

interface Silhouette {
  material: THREE.MeshBasicNodeMaterial;
  op: FU;
  bright: FU;
  dissolve: FU;
}

function makeSilhouette(fx: FxScope, tex: THREE.Texture, violet: CU): Silhouette {
  const op = uniform(0);
  const bright = uniform(1);
  const dissolve = uniform(-0.1);
  const material = basic(fx, { add: false });
  const px = texture(tex);
  const n = mx_noise_float(vec3(uv().mul(vec2(5.0, 6.0)), 4.1)).mul(0.5).add(0.5);
  const keep = smoothstep(dissolve, dissolve.add(0.035), n);
  const burn = smoothstep(dissolve.add(0.1), dissolve, n).mul(keep).mul(step(0.0, dissolve));
  material.colorNode = px.rgb.mul(bright).add(violet.mul(burn.mul(5.0)));
  material.opacityNode = px.a.mul(keep).mul(op);
  return { material, op, bright, dissolve };
}

function makeEye(fx: FxScope, col: CU, hot: CU, depthTest: boolean): { material: THREE.MeshBasicNodeMaterial; inten: FU } {
  const inten = uniform(0);
  const material = basic(fx, { depthTest });
  const q = uv().sub(0.5).mul(2.0);
  const d = length(q);
  const core = smoothstep(0.2, 0.0, d);
  const pin = smoothstep(0.07, 0.0, d);
  const streak = smoothstep(0.05, 0.0, abs(q.y)).mul(float(1).sub(abs(q.x)).max(0.0).pow(2.4));
  material.colorNode = col.mul(inten).add(hot.mul(pin.mul(inten).mul(0.6)));
  material.opacityNode = core.add(streak.mul(0.75)).add(pin).min(1.0);
  return { material, inten };
}

function makeBackdrop(fx: FxScope, violet: CU, crimson: CU, rt: FU): { mesh: THREE.Mesh; glow: FU } {
  const glow = uniform(0);
  const mat = basic(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q.mul(vec2(1.0, 1.25)));
  const core = smoothstep(1.0, 0.0, r).pow(1.5);
  const fog = mx_noise_float(vec3(uv().mul(vec2(3.2, 2.4)).add(vec2(0.0, rt.mul(-0.16))), rt.mul(0.3)))
    .mul(0.5)
    .add(0.5);
  mat.colorNode = mix(crimson.mul(0.6), violet, smoothstep(0.95, 0.25, r)).mul(glow);
  mat.opacityNode = core.mul(fog.mul(0.85).add(0.3)).min(1.0);
  return { mesh: prep(new THREE.Mesh(new THREE.PlaneGeometry(15, 10), mat), 18), glow };
}

interface Crescent {
  group: THREE.Group;
  head: FU;
  tail: FU;
  inten: FU;
}

/**
 * The reaping crescent: the lower half of a huge ring. Arc parameter s = 0 at the left end, π/2 at the
 * bottom, π at the right end; it is drawn between `tail` and `head`, thickest midway, cutting edge outside.
 */
function makeCrescent(fx: FxScope, c: { ink: CU; violet: CU; violetHot: CU }): Crescent {
  const head = uniform(0);
  const tail = uniform(0);
  const inten = uniform(0);
  const geo = new THREE.RingGeometry(CR_OUT - CR_WID - 0.15, CR_OUT + 0.1, 160, 4, Math.PI - 0.02, Math.PI + 0.1);
  const p = positionLocal.xy;
  const r = length(p);
  const s = atan(p.y, p.x).add(Math.PI);
  const tt = s.sub(tail).div(head.sub(tail).max(0.001)).clamp(0.0, 1.0);
  const seg = step(tail, s).mul(step(s, head));
  const w = sin(tt.mul(Math.PI)).max(0.0).pow(0.6);
  const rIn = float(CR_OUT).sub(w.mul(CR_WID));
  const body = smoothstep(rIn.sub(0.05), rIn.add(0.05), r)
    .mul(smoothstep(CR_OUT + 0.04, CR_OUT - 0.04, r))
    .mul(seg);
  const edgeF = smoothstep(rIn, float(CR_OUT), r);
  const edgeLine = smoothstep(0.09, 0.0, abs(r.sub(CR_OUT - 0.06))).mul(seg).mul(w.mul(1.6).min(1.0));
  const headFlare = smoothstep(0.3, 0.0, head.sub(s)).mul(body);
  const dark = basic(fx, { add: false, depthTest: false });
  dark.colorNode = mix(c.ink, c.violet.mul(0.6), edgeF.pow(2.0));
  dark.opacityNode = body.mul(0.9).mul(inten);
  const glow = basic(fx, { depthTest: false });
  glow.colorNode = c.violet
    .mul(edgeF.pow(4.0).mul(body).mul(1.2).add(headFlare.mul(2.0)))
    .add(c.violetHot.mul(edgeLine.mul(2.6)))
    .mul(inten);
  glow.opacityNode = float(1);
  const group = new THREE.Group();
  group.add(prep(new THREE.Mesh(geo, dark), 28), prep(new THREE.Mesh(geo, glow), 29));
  return { group, head, tail, inten };
}

/* ── the cinematic ──────────────────────────────────────────────────────────────────────── */

const goalOfAllLife: CinematicDef = {
  id: 'goal-of-all-life',
  title: 'DODICI RINTOCCHI',
  subtitle: 'Ainz Ooal Gown — Il fine di ogni vita è la morte',
  owner: 'ainz-ooal-gown',
  fn: (ctx, tl) => {
    const { fx, vfx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
    const rig = vfx.sm.rig;
    const gold = mixHex(GOLD_REF, colors.secondary, 0.4);
    const goldHot = mixHex(gold, '#FFFFFF', 0.45);
    const violet = mixHex(VIOLET_REF, colors.primary, 0.2);
    const violetHot = mixHex(violet, '#FFFFFF', 0.4);
    const ink = mixHex(INK, colors.primary, 0.25);
    const crimsonHot = mixHex(CRIMSON, '#FFFFFF', 0.35);
    const greyStop = mixHex('#8E86A0', violet, 0.2);
    const U = {
      gold: cu(gold),
      goldHot: cu(goldHot),
      violet: cu(violet),
      violetHot: cu(violetHot),
      ink: cu(ink),
      crimson: cu(CRIMSON),
      crimsonHot: cu(crimsonHot),
      face: cu(mixHex('#0A0610', colors.primary, 0.15)),
      faceHi: cu(mixHex('#1A1026', colors.primary, 0.35)),
      pink: cu(PINK),
      glass: cu(GLASS),
      sand: cu(SAND),
    };

    const cx = pedestalTop.x;
    const clockZ = pedestalTop.z - 2.0;
    const reaperZ = pedestalTop.z - 2.45;
    const hgPos = new THREE.Vector3(rest.position.x, rest.position.y - 0.04, rest.position.z + 0.25);
    const tableC = new THREE.Vector3(pedestalTop.x, 0.07, pedestalTop.z);
    const discTop = pedestalTop.clone().setY(pedestalTop.y + 0.02);
    const clockC = new THREE.Vector3(cx, CLOCK_Y, clockZ);
    const behindSlab = rest.position.clone().setZ(rest.position.z - 0.2);
    const stopKey = character.vfx.sfxKey || 'mythic_timestop';

    const CLOSE: CameraPose = {
      position: [hgPos.x + 0.55, hgPos.y + 0.24, hgPos.z + 2.65],
      target: [hgPos.x, hgPos.y, hgPos.z],
      fov: 30,
    };
    const LOOM: CameraPose = {
      position: [cx, 1.1, pedestalTop.z + 6.45],
      target: [cx, 2.3, pedestalTop.z - 0.45],
      fov: 46,
    };

    const preStop: (Voice | null)[] = [];
    let frozen = false;
    fx.onDispose(() => {
      if (!frozen) return;
      frozen = false;
      vfx.timeScale = 1;
      rig.breathing = 1;
      rig.parallax = 1;
    });

    /* ── build everything up front (programs compile during the prelude) ── */

    // the cash-shop hourglass + its price tag
    const hg = makeHourglass(fx, U);
    fx.add(hg.root);
    hg.root.position.copy(hgPos);
    hg.root.scale.setScalar(0.001);
    const tagOp = uniform(1);
    const tagMat = basic(fx, { add: false });
    {
      const tp = texture(wrap(fx, (tagCanvas ??= drawTag()), true));
      tagMat.colorNode = tp.rgb.mul(0.85);
      tagMat.opacityNode = tp.a.mul(tagOp);
    }
    const tag = prep(fx.add(new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.1375), tagMat)), 26);
    tag.position.set(hgPos.x + 0.29, hgPos.y + 0.15, hgPos.z + 0.05);
    tag.rotation.set(0, -0.18, -0.22);
    tag.scale.setScalar(0.001);
    const tagSt = { live: false, vx: 0, vy: 0, vz: 0, wz: 0, wx: 0 };

    // super-tier magic circle on the table
    const circle = makeTableCircle(fx, 3.4, U.gold, U.violet);
    fx.add(circle.group);
    circle.group.position.set(tableC.x, 0.06, tableC.z);

    // backdrop haze, reaper (+ scythe, eyes), clock (+ hand, rings)
    const rt = uniform(0);
    const backdrop = makeBackdrop(fx, U.violet, U.crimson, rt);
    fx.add(backdrop.mesh);
    backdrop.mesh.position.set(cx, 2.9, reaperZ - 0.7);

    const reaperRoot = fx.add(new THREE.Group());
    reaperRoot.position.set(cx, REAPER_ROOT_Y - 3.4, reaperZ);
    const reaperSil = makeSilhouette(fx, wrap(fx, (reaperCanvas ??= drawReaper()), true), U.violet);
    const reaperY = REAPER_TOP - REAPER_H / 2;
    const reaperMesh = prep(new THREE.Mesh(new THREE.PlaneGeometry(REAPER_W, REAPER_H), reaperSil.material), 19);
    reaperMesh.position.y = reaperY;
    reaperRoot.add(reaperMesh);
    const scySil = makeSilhouette(fx, wrap(fx, (scytheCanvas ??= drawScythe()), true), U.violet);
    const scyGeo = new THREE.PlaneGeometry(4.0, 6.0);
    scyGeo.translate(1.25, 0.5, 0);
    const scythe = new THREE.Group();
    scythe.position.set(GRIP[0], GRIP[1], 0.02);
    scythe.rotation.z = SCY_REST;
    scythe.add(prep(new THREE.Mesh(scyGeo, scySil.material), 23));
    reaperRoot.add(scythe);
    const reaperEye = makeEye(fx, U.crimson, U.crimsonHot, true);
    const eyeGeo = new THREE.PlaneGeometry(0.85, 0.85);
    for (const [ex, ey] of REAPER_EYES) {
      const e = prep(new THREE.Mesh(eyeGeo, reaperEye.material), 24);
      e.position.set(ex, ey, 0.05);
      reaperRoot.add(e);
    }

    const clockGroup = fx.add(new THREE.Group());
    clockGroup.position.copy(clockC);
    const clock = makeClock(fx, wrap(fx, (clockCanvas ??= drawClock()), false), U);
    clockGroup.add(clock.mesh);
    const ringGeo = new THREE.PlaneGeometry(RING_R * 2, RING_R * 2);
    const rings: PulseRing[] = [];
    for (let i = 0; i < 6; i++) {
      const pr = makePulseRing(fx, ringGeo, U.ink, U.violet);
      pr.mesh.position.z = 0.01;
      clockGroup.add(pr.mesh);
      rings.push(pr);
    }
    const handMat = fx.glowMaterial({ color: goldHot, intensity: 1.5, blending: 'alpha' });
    const hubMat = fx.glowMaterial({ color: CRIMSON, intensity: 1.7, blending: 'alpha' });
    const handShape = new THREE.Shape();
    handShape.moveTo(0, 1.22);
    for (const [x, y] of [
      [0.075, 1.04],
      [0.03, 0.97],
      [0.02, 0.2],
      [0.06, 0.1],
      [0.05, -0.12],
      [0.09, -0.26],
      [0, -0.36],
      [-0.09, -0.26],
      [-0.05, -0.12],
      [-0.06, 0.1],
      [-0.02, 0.2],
      [-0.03, 0.97],
      [-0.075, 1.04],
    ] as const)
      handShape.lineTo(x, y);
    handShape.closePath();
    const pierce = new THREE.Path();
    pierce.moveTo(0, 1.1);
    pierce.lineTo(-0.022, 1.05);
    pierce.lineTo(0, 1.0);
    pierce.lineTo(0.022, 1.05);
    pierce.closePath();
    handShape.holes.push(pierce);
    const handPivot = new THREE.Group();
    handPivot.position.z = 0.03;
    handPivot.add(prep(new THREE.Mesh(new THREE.ShapeGeometry(handShape), handMat.material), 22));
    const hub = prep(new THREE.Mesh(new THREE.CircleGeometry(0.1, 28), handMat.material), 22);
    hub.position.z = 0.035;
    const gem = prep(new THREE.Mesh(new THREE.CircleGeometry(0.052, 20), hubMat.material), 22);
    gem.position.z = 0.04;
    clockGroup.add(handPivot, hub, gem);
    clockGroup.scale.setScalar(0.86);
    clockGroup.rotation.z = 0.3;
    handMat.opacity.value = 0;
    hubMat.opacity.value = 0;

    // the reaping crescent, tilted towards the lens so its bottom skims the front of the table
    const cres = makeCrescent(fx, U);
    fx.add(cres.group);
    cres.group.position.set(cx, CR_Y, clockZ + 0.15);
    cres.group.rotation.x = CR_TILT;
    cres.group.updateMatrixWorld(true);
    const arcPoint = (s: number, rr: number, out = new THREE.Vector3()): THREE.Vector3 =>
      cres.group.localToWorld(out.set(-rr * Math.cos(s), -rr * Math.sin(s), 0));

    // Ainz's own eye-glints, riding on the slab
    const slabEye = makeEye(fx, U.crimson, U.crimsonHot, false);
    const glintGeo = new THREE.PlaneGeometry(0.17, 0.17);
    for (const [ex, ey] of SLAB_EYES) {
      const e = prep(fx.add(new THREE.Mesh(glintGeo, slabEye.material), slab.body), 40);
      e.position.set(ex, ey, 0.1);
    }

    // per-frame: scaled clock (freezes with time) for the tag, the rays and the circle; real clock for the magic
    let realPrev = -1;
    fx.onUpdate((dt, t) => {
      const rdt = realPrev < 0 ? 0 : Math.min(0.05, Math.max(0, t - realPrev));
      realPrev = t;
      rt.value += rdt;
      hg.raysSpin.value += dt * 1.3;
      circle.group.rotation.y += dt * 0.9;
      reaperMesh.position.y = reaperY + Math.sin(rt.value * 1.7) * 0.03;
      if (tagSt.live) {
        tagSt.vy -= 5.2 * dt;
        tag.position.x += tagSt.vx * dt;
        tag.position.y += tagSt.vy * dt;
        tag.position.z += tagSt.vz * dt;
        tag.rotation.z += tagSt.wz * dt;
        tag.rotation.x += tagSt.wx * dt;
      }
    });

    /* ── 0.00 — *ka-ching*: the cash-shop item ── */
    tl.call(() => {
      preStop.push(fx.sfx('mythic_coin', { volume: 0.62, rate: 1.05 }));
      void fx.cameraTo(CLOSE, { duration: 0.34, ease: 'power3.out' });
      fx.key({ color: '#FFE6BE', intensity: 1.25, angle: 0.12, duration: 0.18, aim: hgPos });
      fx.pedestalGlow(gold, 1.2, 0.2);
      fx.light([hgPos.x + 0.3, hgPos.y + 0.3, hgPos.z + 0.6], { color: goldHot, intensity: 6, attack: 0.08, duration: 0.4, distance: 3 });
      fx.burst({
        count: 7,
        at: hgPos,
        spread: [0.42, 0.34, 0.1],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.2] },
        life: [0.28, 0.4],
        size: [0.05, 0.11],
        endScale: 0.2,
        color: [goldHot, '#FFFFFF', PINK],
        shape: 'star',
        spin: [-3, 3],
        intensity: 2.4,
      });
      fx.burst({ count: 1, at: hgPos, life: 0.32, size: 0.22, endScale: 2.6, color: goldHot, shape: 'ring', intensity: 1.8 });
    }, [], 0);
    tl.to(hg.root.scale, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(2.4)' }, 0);
    tl.fromTo(hg.body.rotation, { y: -0.7 }, { y: 0.45, duration: T_CRUSH, ease: 'power1.out', immediateRender: false }, 0);
    tl.to(hg.raysOp, { value: 1, duration: 0.12, ease: 'power2.out' }, 0);
    tl.to(tag.scale, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'back.out(2.2)' }, 0.05);
    tl.to(hg.sandTop.scale, { x: 0.82, y: 0.82, z: 0.82, duration: T_CRUSH, ease: 'none' }, 0);
    tl.to(hg.sandBot.scale, { x: 0.8, y: 0.62, z: 0.8, duration: T_CRUSH, ease: 'none' }, 0);

    /* ── 0.24 — the grip: squeeze + cracks ── */
    tl.call(() => {
      preStop.push(fx.sfx('clash_crack', { volume: 0.55, rate: 1.35 }));
      fx.light(hgPos, { color: violet, intensity: 5, duration: 0.2, distance: 2.5 });
      fx.shake(0.05);
    }, [], T_USE);
    tl.to(hg.body.scale, { x: 1.07, y: 0.9, z: 1.07, duration: 0.08, ease: 'power2.out' }, T_USE);
    tl.to(hg.crack, { value: 1, duration: 0.06, ease: 'power2.out' }, T_USE);
    tl.to(hg.raysOp, { value: 0.45, duration: 0.08 }, T_USE);

    /* ── 0.34 — CRUNCH ── */
    tl.to(hg.body.scale, { x: 1.35, y: 0.08, z: 1.35, duration: 0.035, ease: 'power4.in' }, T_CRUSH);
    tl.to(hg.raysOp, { value: 0, duration: 0.05 }, T_CRUSH);
    tl.set(hg.root, { visible: false }, T_CRUSH + 0.04);
    tl.call(() => {
      preStop.push(fx.sfx('mythic_glass', { volume: 0.72, rate: 1.3 }));
      fx.flash(goldHot, 0.08, 0.15);
      fx.light(hgPos, { color: gold, intensity: 10, duration: 0.3, distance: 3.5 });
      // glass shards
      fx.burst({
        count: 26,
        at: hgPos,
        spread: 0.08,
        velocity: { dir: [0, 1, 0.2], cone: Math.PI, speed: [1.5, 3.8] },
        life: [0.6, 0.85],
        size: [0.025, 0.05],
        color: [GLASS, '#9FB2C8', '#FFFFFF'],
        gravity: 5,
        drag: 1.2,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 0.9,
      });
      // gold sand sparkles: these are what hangs in the air once time stops
      fx.burst({
        count: 80,
        at: hgPos,
        spread: 0.06,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.2, 3.2] },
        life: [0.55, 0.85],
        size: [0.012, 0.028],
        color: [gold, goldHot, '#FFF4E0'],
        gravity: 1.2,
        drag: 2.4,
        shape: 'dot',
        hot: 0.6,
        intensity: 3,
      });
      fx.burst({
        count: 9,
        at: hgPos,
        spread: 0.06,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.9, 2.2] },
        life: [0.55, 0.8],
        size: [0.05, 0.09],
        endScale: 0.3,
        color: [goldHot, PINK],
        drag: 2.4,
        shape: 'star',
        spin: [-4, 4],
        intensity: 2.6,
      });
      fx.burst({
        count: 6,
        at: hgPos,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.6] },
        life: [0.6, 0.8],
        size: [0.12, 0.22],
        endScale: 2.2,
        color: [SAND, '#A8873F'],
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.5,
      });
      // fine dust all around: depth for the frozen frame
      fx.burst({
        count: 40,
        at: hgPos,
        spread: 1.2,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.25] },
        life: [0.6, 0.85],
        size: [0.008, 0.02],
        color: [gold, violetHot, '#FFF4E0'],
        shape: 'dot',
        intensity: 1.6,
      });
      tagSt.live = true;
      tagSt.vx = 1.1;
      tagSt.vy = 1.9;
      tagSt.vz = 0.5;
      tagSt.wz = -8;
      tagSt.wx = 3;
    }, [], T_CRUSH);

    /* ── 0.41 — instant cast: the whole super-tier circle in one frame ── */
    tl.call(() => {
      preStop.push(fx.sfx('rarity_epic', { volume: 0.5, rate: 0.9 }));
      fx.shockwave(tableC, { color: gold, radius: 3.8, duration: 0.45, facing: 'y', intensity: 2.6, thickness: 0.04 });
      fx.pedestalGlow(violet, 2.6, 0.08);
      fx.pedestalKick(6, 0.8);
      fx.key({ color: mixHex(violet, '#FFE6BE', 0.4), intensity: 0.9, angle: 0.2, duration: 0.1 });
      fx.haze(gold, 0.6, 0.8);
      fx.light(tableC, { color: gold, intensity: 9, duration: 0.4, distance: 6 });
    }, [], T_CAST);
    tl.to(circle.draw, { value: 1, duration: 0.07, ease: 'none' }, T_CAST);
    tl.fromTo(circle.inten, { value: 2.4 }, { value: 1.15, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_CAST);

    /* ── 0.55 — TIME STOP ── */
    tl.call(() => {
      for (const v of preStop) v?.stop(0.03);
      preStop.length = 0;
      fx.sfx(stopKey, { volume: 1, pitchJitter: 0 }); // click … (second click at +1.0 s = XII)
      frozen = true;
      vfx.timeScale = 0;
      rig.breathing = 0;
      rig.parallax = 0;
      fx.post('saturation', 0.05, 0.06);
      fx.post('exposure', 0.86, 0.1);
      fx.post('chroma', 0.004, 0.08);
      fx.ambience(0.05, 0.12);
      fx.key({ color: greyStop, intensity: 0.4, angle: 0.2, duration: 0.15 });
      fx.pedestalGlow(greyStop, 0.8, 0.15);
      fx.flash('#BFB8C8', 0.12, 0.25);
      fx.fov(-4);
      fx.shock(hgPos, { strength: 0.026, duration: 0.55, radius: 1.1 });
      fx.shockwave(hgPos, { color: '#CFC6DE', radius: 4.2, duration: 0.55, facing: 'camera', intensity: 1.4, thickness: 0.04 });
      fx.edgeGlow(violet, 0.22, 0.2);
      // only Ainz's magic moves: the lens pulls back and down to the looming shot (fast-out, so the
      // reaper's hood is framed below the title by the time its eyes ignite at T_EYES)
      void fx.cameraTo(LOOM, { duration: 1.0, ease: 'power4.out' });
    }, [], T_STOP);

    /* ── 0.60 — the clock irises open, the reaper rises ── */
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.85, rate: 0.72 });
      fx.sfx('mythic_rumble', { volume: 0.35, rate: 0.85, duration: 1.0 });
      fx.post('chroma', 0.0015, 0.3);
      rig.dutch(0.05, 0.9, 'sine.inOut');
    }, [], T_CLOCK);
    tl.to(clock.form, { value: 1, duration: 0.3, ease: 'power3.out' }, T_CLOCK);
    tl.to(clock.draw, { value: 1, duration: 0.28, ease: 'power2.inOut' }, T_CLOCK + 0.02);
    tl.to(clockGroup.scale, { x: 1, y: 1, z: 1, duration: 0.4, ease: 'power3.out' }, T_CLOCK);
    tl.to(clockGroup.rotation, { z: 0, duration: 0.4, ease: 'power3.out' }, T_CLOCK);
    tl.to([handMat.opacity, hubMat.opacity], { value: 1, duration: 0.12 }, T_CLOCK + 0.16);
    tl.to(backdrop.glow, { value: 1, duration: 0.35, ease: 'power2.out' }, T_CLOCK);
    tl.to(reaperRoot.position, { y: REAPER_ROOT_Y, duration: 0.42, ease: 'power3.out' }, T_CLOCK);
    tl.to([reaperSil.op, scySil.op], { value: 1, duration: 0.2, ease: 'power1.out' }, T_CLOCK);
    // only the magic regains colour (the room stays drained and dark)
    tl.call(() => fx.post('saturation', 0.6, 0.3, 'power1.inOut'), [], T_CLOCK + 0.06);
    tl.call(() => fx.post('exposure', 0.92, 0.3), [], T_CLOCK + 0.06);

    /* ── 0.90 — the eyes ignite ── */
    tl.call(() => fx.sfx('ui_hover', { volume: 0.9, rate: 0.45, pitchJitter: 0 }), [], T_EYES);
    tl.to(reaperEye.inten, { value: 4.2, duration: 0.05, ease: 'power2.out' }, T_EYES);
    tl.to(reaperEye.inten, { value: 2.3, duration: 0.22, ease: 'power2.out' }, T_EYES + 0.06);
    // the reaper looms closer as the count runs out
    tl.to(reaperRoot.scale, { x: 1.06, y: 1.06, z: 1.06, duration: T_XII - TICKS[0]!, ease: 'power1.in' }, TICKS[0]!);

    /* ── twelve ticks ── */
    TICKS.forEach((t, i) => {
      const k = i + 1;
      const next = TICKS[i + 1];
      const gap = next !== undefined ? next - t : 0.08;
      tl.to(handPivot.rotation, { z: -k * (TAU / 12), duration: Math.min(0.07, gap * 0.8), ease: 'back.out(3)' }, t);
      tl.set(clock.hand, { value: k / 12 }, t);
      tl.set(clock.cur, { value: k % 12 }, t);
      tl.fromTo(clock.flash, { value: 1 }, { value: 0, duration: 0.16, ease: 'power2.out', immediateRender: false }, t);
      const ring = rings[i % rings.length]!;
      const later = TICKS[i + rings.length];
      const rdur = later !== undefined ? Math.min(0.4, (later - t) * 0.96) : 0.4;
      tl.fromTo(ring.prog, { value: 0.1 }, { value: 1, duration: rdur, ease: 'power2.out', immediateRender: false }, t);
      tl.fromTo(ring.inten, { value: 1 }, { value: 0, duration: rdur, ease: 'power1.in', immediateRender: false }, t);
      tl.fromTo(backdrop.glow, { value: 1.3 }, { value: 1, duration: Math.max(0.04, gap * 0.9), ease: 'power2.out', immediateRender: false }, t);
      if (k === 12) return;
      tl.call(() => {
        if (k % 2 === 1) fx.sfx('stat_tick', { volume: 1.5, rate: 0.58 + k * 0.012, pitchJitter: 0 });
        else fx.sfx('ui_click', { volume: 1.05, rate: 0.7 + k * 0.012, pitchJitter: 0 });
        fx.edgeGlow(violet, 0.3 + k * 0.018, 0.02);
        if (k % 3 === 0) {
          fx.shake(0.06);
          fx.pedestalKick(4, 0.5);
        }
      }, [], t);
      tl.call(() => fx.post('edgeGlow', 0.12, Math.max(0.04, gap * 0.9)), [], t + 0.025);
      if (k >= 2 && t < T_WIND) {
        tl.fromTo(reaperEye.inten, { value: 3.4 }, { value: 2.3, duration: 0.1, ease: 'power2.out', immediateRender: false }, t);
      }
    });

    /* ── 1.40 — wind-up ── */
    tl.call(() => fx.sfx('mythic_sword_draw', { volume: 0.5, rate: 0.72 }), [], T_WIND - 0.04);
    tl.to(scythe.rotation, { z: SCY_WIND, duration: 0.14, ease: 'power2.out' }, T_WIND);
    tl.to(reaperEye.inten, { value: 4.8, duration: 0.1, ease: 'power2.in' }, T_WIND);
    tl.to(reaperSil.bright, { value: 1.25, duration: 0.14 }, T_WIND);

    /* ── 1.55 — XII: time resumes, the scythe reaps ── */
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 1.8, rate: 0.5, pitchJitter: 0 });
      fx.sfx('rarity_rare', { volume: 0.75, rate: 0.5, pitchJitter: 0 }); // the knell
      fx.sfx('vfx_slash', { volume: 1, rate: 0.62 });
      fx.sfx('card_whoosh', { volume: 0.7, rate: 0.55, pan: -0.6 });
      fx.sfx('card_whoosh', { volume: 0.6, rate: 0.6, pan: 0.6, delay: 0.12 });
      fx.tween(vfx, {
        timeScale: 1,
        duration: 0.05,
        ease: 'power2.in',
        onComplete: () => {
          frozen = false;
        },
      });
      rig.breathing = 1;
      rig.parallax = 1;
      rig.dutch(-0.03, 0.2, 'power3.out');
      fx.post('saturation', 1.2, 0.06);
      fx.post('exposure', 1.06, 0.08);
      fx.post('chroma', 0.006, 0.05);
      fx.edgeGlow(CRIMSON, 0.55, 0.04);
      fx.flash(CRIMSON, 0.12, 0.22);
      fx.shake(0.42);
      fx.fov(6);
      fx.ambience(0.1, 0.2);
      fx.key({ color: CRIMSON, intensity: 1.3, angle: 0.4, duration: 0.05 });
      fx.pedestalGlow(CRIMSON, 3, 0.05);
      fx.haze(violet, 1.2, 1.4);
      fx.shockwave(tableC, { color: violet, radius: 9.5, duration: 0.7, facing: 'y', intensity: 2.4, thickness: 0.04 });
      fx.shockwave(clockC, { color: crimsonHot, radius: 3.4, duration: 0.4, facing: 'camera', intensity: 2.2, thickness: 0.05 });
      // light, miasma and flinching slabs follow the blade along the arc
      const tmp = new THREE.Vector3();
      for (const s of [0.45, Math.PI / 2, Math.PI - 0.45]) {
        fx.light(arcPoint(s, CR_OUT - 0.4, tmp), { color: violet, intensity: 18, duration: 0.45, distance: 7, delay: headAt(s) });
      }
      for (let i = 0; i < 9; i++) {
        const s = ((i + 0.5) / 9) * Math.PI;
        const d = headAt(s);
        arcPoint(s, CR_OUT - CR_WID * 0.45, tmp);
        fx.burst({
          count: 4,
          at: tmp,
          spread: 0.35,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.7] },
          life: [0.55, 0.85],
          size: [0.45, 0.85],
          endScale: 2,
          color: MIASMA,
          drag: 2,
          gravity: -0.3,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.8,
          delay: d,
        });
        fx.burst({
          count: 8,
          at: tmp,
          spread: 0.3,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 2.2] },
          life: [0.4, 0.7],
          size: [0.02, 0.045],
          color: [violet, violetHot, CRIMSON],
          drag: 1.5,
          gravity: -0.8,
          shape: 'ember',
          intensity: 2.8,
          delay: d,
        });
      }
      for (const s of tableSlabs) {
        const sa = Math.acos(Math.min(1, Math.max(-1, -(s.group.position.x - cx) / (CR_OUT - CR_WID * 0.5))));
        fx.jolt(s.group, { height: 0.16 + Math.random() * 0.06, tilt: 0.14, duration: 0.5, delay: headAt(sa) + 0.02 });
      }
      // the price tag gets reaped too
      tagSt.live = false;
      tag.visible = false;
      fx.burst({
        count: 14,
        at: tag.position,
        spread: 0.1,
        velocity: { dir: [1, 0.4, 0.3], cone: 0.9, speed: [0.8, 2.2] },
        life: [0.35, 0.6],
        size: [0.02, 0.04],
        color: PAPER_BITS,
        gravity: 3,
        drag: 1.2,
        shape: 'square',
        spin: [-10, 10],
        blend: 'alpha',
        intensity: 0.9,
        delay: 0.06,
      });
    }, [], T_XII);
    tl.set(clock.hand, { value: 1 }, T_XII);
    tl.fromTo(clock.doom, { value: 1 }, { value: 0.4, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_XII);
    tl.to(circle.inten, { value: 0, duration: 0.18, ease: 'power2.in' }, T_XII);
    tl.to(circle.group.scale, { x: 1.25, y: 1, z: 1.25, duration: 0.18, ease: 'power2.out' }, T_XII);
    tl.to(scythe.rotation, { z: SCY_END, duration: 0.2, ease: 'power3.out' }, T_XII);
    tl.set(cres.inten, { value: 1 }, T_XII);
    tl.fromTo(cres.head, { value: 0 }, { value: HEAD_END, duration: HEAD_DUR, ease: 'power3.out', immediateRender: false }, T_XII);
    tl.fromTo(cres.tail, { value: 0 }, { value: HEAD_END, duration: 0.4, ease: 'power2.in', immediateRender: false }, T_XII + 0.05);
    tl.to(cres.inten, { value: 0, duration: 0.16, ease: 'power1.in' }, 1.8);
    tl.call(() => fx.post('saturation', 1.0, 0.3), [], T_XII + 0.08);

    /* ── 1.63 — the cut ── */
    tl.call(() => {
      fx.hitStop(0.06, 0.1);
      fx.sfx('mythic_void', { volume: 0.5, rate: 1.1, duration: 1.0 });
      fx.slash([cx, 1.0, pedestalTop.z + 1.75], { color: violetHot, angle: 0.04, length: 12, width: 0.05, duration: 0.3, intensity: 5 });
      fx.post('chroma', 0, 0.3);
    }, [], T_CUT);

    /* ── 1.60 — clock, reaper and scythe burn away into miasma ── */
    tl.to(clock.dissolve, { value: 1.05, duration: 0.35, ease: 'power1.in' }, T_FADE);
    tl.to([handMat.opacity, hubMat.opacity], { value: 0, duration: 0.2 }, T_FADE + 0.08);
    tl.to(reaperSil.dissolve, { value: 1.05, duration: 0.4, ease: 'power1.in' }, T_FADE + 0.06);
    tl.to(scySil.dissolve, { value: 1.05, duration: 0.32, ease: 'power1.in' }, T_FADE + 0.1);
    tl.to(backdrop.glow, { value: 0, duration: 0.4, ease: 'power2.in' }, T_FADE + 0.1);
    tl.to(reaperEye.inten, { value: 0, duration: 0.12, ease: 'power2.in' }, 1.8);
    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.6, rate: 0.8 });
      fx.burst({
        count: 34,
        at: [cx, 3.6 + REAPER_ROOT_Y, reaperZ],
        spread: [2.6, 1.8, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.3, 0.9] },
        life: [0.5, 0.8],
        size: [0.6, 1.2],
        endScale: 1.8,
        color: MIASMA,
        drag: 1.5,
        gravity: -0.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.55,
      });
      fx.burst({
        count: 50,
        at: [cx, 3.0 + REAPER_ROOT_Y, reaperZ + 0.05],
        spread: [2.4, 2.2, 0.2],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.5, 1.6] },
        life: [0.4, 0.75],
        size: [0.02, 0.05],
        color: [violet, violetHot, CRIMSON],
        drag: 1,
        gravity: -1,
        shape: 'ember',
        intensity: 2.6,
      });
    }, [], T_FADE + 0.06);

    /* ── 1.68 — the miasma pours into the pedestal ── */
    tl.call(() => {
      fx.stream({
        rate: 150,
        duration: 0.16,
        count: 0,
        at: behindSlab,
        ring: { radius: [1.0, 1.7], axis: 'z' },
        velocity: { radial: [-4, -2.8] },
        life: [0.28, 0.38],
        size: [0.25, 0.5],
        endScale: 0.4,
        color: MIASMA,
        drag: 0.5,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.75,
      });
      fx.stream({
        rate: 120,
        duration: 0.16,
        count: 0,
        at: behindSlab,
        ring: { radius: [0.8, 1.4], axis: 'z' },
        velocity: { radial: [-3.5, -2.5], swirl: [1, 2] },
        life: [0.25, 0.35],
        size: [0.02, 0.045],
        color: [violet, violetHot, CRIMSON],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      fx.pedestalGlow(violet, 2.2, 0.2);
      fx.key({ color: mixHex('#FFE9CF', violet, 0.35), intensity: 0.8, angle: 0.24, duration: 0.3, aim: rest.position });
    }, [], T_GATHER);
    tl.call(() => {
      void fx.cameraTo('mythic', { duration: 0.5, ease: 'power3.inOut' });
      rig.dutch(0, 0.45, 'power2.inOut');
    }, [], T_CAM);

    /* ── 1.86 — the slab rises out of the miasma ── */
    reveal(ctx, tl, T_REVEAL);
    enterFrom(ctx, tl, T_REVEAL, { offset: [0, -0.32, -0.3], rot: [0.32, 0, 0], scale: 0.84, duration: 0.5, ease: 'power3.out' });
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.55, rate: 1.15 });
      fx.sfx('card_whoosh', { volume: 0.4, rate: 0.7 });
      fx.post('saturation', 1.04, 0.3);
      fx.post('exposure', 1, 0.3);
      fx.post('edgeGlow', 0.12, 0.3);
      fx.ambience(0.3, 0.4);
      fx.shockwave(discTop, { color: violet, radius: 3, duration: 0.6, facing: 'y', intensity: 2.4, thickness: 0.05 });
      fx.light([rest.position.x, rest.position.y, rest.position.z + 0.6], { color: CRIMSON, intensity: 14, duration: 0.6, distance: 5 });
      fx.burst({
        count: 22,
        at: behindSlab,
        ring: { radius: [0.6, 0.85], axis: 'z' },
        velocity: { radial: [1.5, 3] },
        life: [0.35, 0.5],
        size: [0.3, 0.55],
        endScale: 1.8,
        color: MIASMA,
        drag: 3.5,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.7,
      });
      fx.burst({
        count: 30,
        at: behindSlab,
        ring: { radius: [0.6, 0.8], axis: 'z' },
        velocity: { radial: [2, 4.5], dir: [0, 1, 0], cone: 0.6, speed: [0.2, 0.6] },
        life: [0.25, 0.45],
        size: [0.018, 0.04],
        color: [violet, violetHot, CRIMSON],
        drag: 2.5,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_REVEAL);
    tl.call(() => {
      slab.sweep(0.55, 2);
      slab.pulse(3, 0.6);
    }, [], 2.0);

    /* ── 2.06 — two crimson glints in the sockets ── */
    tl.call(() => fx.sfx('ui_hover', { volume: 1, rate: 0.5, pitchJitter: 0 }), [], T_GLINT);
    tl.to(slabEye.inten, { value: 6, duration: 0.04, ease: 'power2.out' }, T_GLINT);
    tl.to(slabEye.inten, { value: 0, duration: 0.16, ease: 'power2.in' }, T_GLINT + 0.12);

    tl.call(() => fx.sfx('card_place', { volume: 0.42, rate: 0.85 }), [], T_LOCK);
    settle(ctx, tl, T_SETTLE, 0.18);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default goalOfAllLife;
