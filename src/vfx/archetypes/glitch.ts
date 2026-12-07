import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { color, float, floor, fract, hash, max, mix, step, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import type { EntranceContext, EntranceFn } from '../types';
import { reveal, settle, mixHex } from '../choreo';
import { SLAB } from '../../engine/layout';

/**
 * GLITCH — "Segnale Corrotto": the slab is a corrupted file being decoded in real time.
 * Everything runs on one quantised clock (Q ≈ 2 frames @60 Hz): no smooth motion until the lock.
 *
 *  0.00  FIRST CORRUPTION — character SFX. The signal arrives before the image: only the two
 *        colour-channel ghosts of the slab hang off-register, two scanline tears cut the air,
 *        chroma spikes and pixel lineages appear on a grid around the pedestal.
 *  0.03  STUTTER — the slab pops in/out at snapped offsets that alternate side and shrink
 *        (+.34 → −.24 → +.15 → −.09 → +.045 → −.02). Every pop re-registers the two RGB
 *        ghosts (primary / secondary channels) around it by an error proportional to the
 *        offset, re-seeds a datamosh layer on the portrait (torn rows shifted with a
 *        per-channel split, posterised macroblocks, colour-key bars), notches the slab edges
 *        with dead / hot pixels, and steps chroma, saturation (one 2-quantum monochrome
 *        dropout), grain, key lamp and pedestal ring. Pixel lineages jump inward in blocks.
 *        PHOTOSAFE: the stutter is carried by visibility, hue, saturation and chroma — overall
 *        frame brightness stays put (exposure ≥ 0.92, key ≥ 0.8 except the single dropout).
 *  0.37  BUFFERING — a held frame (hit-stop, a frozen tear, a stuck tick) while a framed 8-cell
 *        pixel loading bar over the slab fills in three clicks (3/8 → 6/8 → 8/8)… then it locks.
 *  0.65  LOCK — the channels register: slab dead-still at rest, ghosts collapse onto it and
 *        blink out, crisp 0.07 s flash, a mechanical click, registration brackets snap in
 *        (1.24 → 1.12 → 1.05) and the slab sheds its error as pixels jumping outward from
 *        its edges. Post back to clean.
 *  0.68  DECODE PASS — one thin scan line steps down the face ("verified").
 *  0.86  Timing joke — one last 2-quantum hiccup on two rows of the portrait, then silence.
 *  ~0.95 s (+ ~0.12 s of real-time hit-stop while buffering).
 */

const Q = 0.034; // one "frame" of the corrupted signal
const G = 0.07; // pixel grid (slab-local units)
const FACE = SLAB.D / 2;
const HW = SLAB.W / 2;
const HH = SLAB.H / 2;
/** Portrait window on the slab face (mirrors SlabFactory WINDOW). */
const WIN = { w: 0.88, h: 1.03, y: -0.085 } as const;
const ROWS = 26;
const BLOCKS_X = 9;
const BLOCKS_Y = 12;

const T_LOCK = 19 * Q;
const T_SCAN = T_LOCK + Q;
const SCAN_N = 7;
const SCAN_DT = 0.026;
const T_HICCUP = T_SCAN + SCAN_N * SCAN_DT;
const T_CLEAN = T_HICCUP + 2 * Q;
const T_SETTLE = T_HICCUP - 0.01;

/** Off-step levels: brightness must not flicker (photosensitivity), so these stay near 1. */
const EXPO_ON = 1;
const EXPO_OFF = 0.95;
const EXPO_DROP = 0.92;

type FU = THREE.UniformNode<'float', number>;
/** [y, x, width, height, alpha] in slab-local units. */
type Tear = readonly [number, number, number, number, number] | null;

interface Step {
  /** Time in quanta. */
  q: number;
  on: boolean;
  dx: number;
  dy: number;
  sx: number;
  sy: number;
  /** RGB-channel misregistration of the ghosts (local x). */
  split: number;
  ga: number;
  gb: number;
  /** Datamosh layer: fraction of torn rows / macroblocks, max row shift (uv). */
  rows: number;
  blocks: number;
  shift: number;
  chroma: number;
  sat: number;
  key: number;
  /** Tear lines for mesh 0 (primary), 1 (secondary), 2 (white core). */
  tears: readonly [Tear, Tear, Tear];
}

const N = null;
/** Index of the BUFFERING (held) step. */
const BUF = 8;
// prettier-ignore
const STEPS: readonly Step[] = [
  // 0.000 first corruption: ghosts only
  { q: 0,    on: false, dx: 0.10,  dy: 0,     sx: 1,    sy: 1,    split: 0.32, ga: 0.28, gb: 0.70, rows: 0,    blocks: 0,    shift: 0,     chroma: 0.016, sat: 1.04, key: 0.85,
    tears: [[0.36, 0.3, 2.2, 0.022, 0.9], [-0.18, -0.25, 1.6, 0.014, 0.8], N] },
  { q: 1,    on: true,  dx: 0.34,  dy: 0.06,  sx: 1,    sy: 0.92, split: 0.18, ga: 0.95, gb: 0.95, rows: 0.35, blocks: 0.08, shift: 0.18,  chroma: 0.010, sat: 1.45, key: 1.0,
    tears: [[0.12, 0.34, 1.7, 0.016, 0.7], N, [-0.5, 0.2, 1.2, 0.012, 0.9]] },
  // the one monochrome dropout (2 quanta so slow frames cannot drop it)
  { q: 3,    on: false, dx: 0.34,  dy: 0.06,  sx: 1,    sy: 0.92, split: 0.30, ga: 0.70,  gb: 0.30,  rows: 0,    blocks: 0,    shift: 0,     chroma: 0.022, sat: 0.0,  key: 0.62,
    tears: [[0.6, -0.1, 2.6, 0.03, 1.0], [0.02, 0.2, 2.0, 0.05, 0.45], [-0.42, 0.0, 1.8, 0.012, 1.0]] },
  { q: 5,    on: true,  dx: -0.24, dy: -0.03, sx: 1.07, sy: 1,    split: 0.14, ga: 0.90,  gb: 0.95,  rows: 0.25, blocks: 0.14, shift: -0.12, chroma: 0.008, sat: 1.04, key: 1.0,
    tears: [N, [0.28, -0.24, 1.5, 0.014, 0.8], N] },
  { q: 6,    on: true,  dx: -0.24, dy: -0.03, sx: 1.07, sy: 1,    split: 0.20, ga: 0.85, gb: 0.90,  rows: 0.45, blocks: 0.05, shift: 0.25,  chroma: 0.013, sat: 1.3,  key: 1.0,
    tears: [[-0.3, -0.2, 1.3, 0.014, 0.7], N, [0.5, -0.3, 1.1, 0.012, 0.8]] },
  { q: 7,    on: false, dx: -0.24, dy: -0.03, sx: 1,    sy: 1,    split: 0.26, ga: 0.70,  gb: 0.70,  rows: 0,    blocks: 0,    shift: 0,     chroma: 0.018, sat: 0.35, key: 0.85,
    tears: [[0.1, 0.1, 2.4, 0.04, 0.5], [-0.55, -0.1, 2.0, 0.016, 0.9], N] },
  { q: 8,    on: true,  dx: 0.15,  dy: 0,     sx: 1,    sy: 1.04, split: 0.10, ga: 0.80,  gb: 0.85, rows: 0.2,  blocks: 0.22, shift: 0.08,  chroma: 0.007, sat: 1.6,  key: 1.0,
    tears: [N, [0.42, 0.15, 1.3, 0.012, 0.7], N] },
  { q: 10,   on: true,  dx: -0.09, dy: 0.025, sx: 1,    sy: 1,    split: 0.07, ga: 0.75, gb: 0.80,  rows: 0.15, blocks: 0.06, shift: -0.06, chroma: 0.005, sat: 1.04, key: 1.0,
    tears: [[-0.1, -0.09, 1.25, 0.012, 0.6], N, N] },
  // BUFFERING — held frame (bar 3/8)
  { q: 11,   on: true,  dx: 0.045, dy: 0,     sx: 1,    sy: 1,    split: 0.05, ga: 0.70,  gb: 0.75, rows: 0.12, blocks: 0.03, shift: 0.05,  chroma: 0.006, sat: 0.85, key: 0.92,
    tears: [N, [-0.12, 0.05, 1.2, 0.012, 0.8], N] },
  // bar 6/8 → 8/8, the image nearly registered
  { q: 14,   on: true,  dx: -0.02, dy: 0,     sx: 1,    sy: 1,    split: 0.02, ga: 0.6,  gb: 0.6,  rows: 0.04, blocks: 0,    shift: 0.03,  chroma: 0.003, sat: 1.04, key: 1.0,
    tears: [N, N, N] },
];

/* ── colour ─────────────────────────────────────────────────────────────── */

const _hsl = { h: 0, s: 0, l: 0 };
const PAPER = new THREE.Color('#FFF4E0');

/**
 * Two "channels" from the character palette: A = primary (lifted so it glows), B = secondary
 * (lifted). A neutral / near-black secondary is pulled towards a muted complement of the
 * primary; a secondary too close in hue keeps its hue and is separated by lightness (mixed
 * towards archive paper), so the split always reads as two channels without going off-palette.
 */
function channels(ctx: EntranceContext): { a: string; b: string } {
  ctx.colors.primary.getHSL(_hsl, THREE.SRGBColorSpace);
  const ha = _hsl.h;
  const a = new THREE.Color().setHSL(ha, _hsl.s > 0.12 ? Math.max(_hsl.s, 0.6) : _hsl.s, THREE.MathUtils.clamp(_hsl.l, 0.52, 0.64), THREE.SRGBColorSpace);
  ctx.colors.secondary.getHSL(_hsl, THREE.SRGBColorSpace);
  let hb = _hsl.h;
  let sb = _hsl.s;
  let near = false;
  const dh = Math.min(Math.abs(hb - ha), 1 - Math.abs(hb - ha));
  if (sb < 0.18 || _hsl.l < 0.1) {
    hb = (ha + 0.5) % 1;
    sb = 0.32 + sb * 0.5;
  } else if (dh < 0.07) {
    near = true;
  }
  const b = new THREE.Color().setHSL(hb, Math.max(sb, 0.3), THREE.MathUtils.clamp(Math.max(_hsl.l, 0.62), 0.62, 0.74), THREE.SRGBColorSpace);
  if (near) b.lerp(PAPER, 0.48);
  return { a: `#${a.getHexString()}`, b: `#${b.getHexString()}` };
}

/* ── datamosh layer over the portrait window ────────────────────────────── */

interface Mosh {
  mesh: THREE.Mesh;
  /** Master gate (0 = fully transparent). The mesh renders from build time so its unique
   *  pipeline compiles during the director's prelude, not on the first pop. */
  gate: FU;
  seed: FU;
  rows: FU;
  blocks: FU;
  shift: FU;
  split: FU;
  /** Texture nodes reading the portrait; re-synced if the portrait is swapped mid-entrance. */
  taps: THREE.TextureNode[];
}

function moshLayer(ctx: EntranceContext, parent: THREE.Object3D, a: string, b: string, dark: string): Mosh {
  const { fx, slab } = ctx;
  const gate = uniform(0);
  const seed = uniform(1);
  const rows = uniform(0);
  const blocks = uniform(0);
  const shift = uniform(0);
  const split = uniform(0.02);
  const tex = slab.portraitNode.value as THREE.Texture;
  const rep = slab.portraitRepeat;
  const off = slab.portraitOffset;
  const taps: THREE.TextureNode[] = [];

  const u = uv();
  // torn rows: a hashed subset of rows is shifted sideways (wrapping)
  const rowId = floor(u.y.mul(ROWS));
  const rowOn = step(float(1).sub(rows), hash(rowId.add(seed.mul(37.0)).add(11.0)));
  const rowShift = hash(rowId.mul(3.0).add(seed.mul(53.0)).add(101.0)).sub(0.5).mul(2.0).mul(shift).mul(rowOn);
  // macroblocks: hashed cells are pixelated + posterised (some go dead-dark)
  const cell = floor(u.mul(vec2(BLOCKS_X, BLOCKS_Y)));
  const cellH = hash(cell.x.add(cell.y.mul(17.0)).add(seed.mul(71.0)).add(307.0));
  const blockOn = step(float(1).sub(blocks), cellH);
  const cellUv = cell.add(0.5).div(vec2(BLOCKS_X, BLOCKS_Y));
  const su = mix(u, cellUv, blockOn);
  const x = su.x.add(rowShift);
  const sample = (dxs: number | FU | ReturnType<FU['negate']>): THREE.TextureNode => {
    const t = texture(tex, vec2(fract(x.add(dxs)), su.y).mul(rep).add(off));
    taps.push(t);
    return t;
  };
  const sR = sample(split);
  const sG = sample(0);
  const sB = sample(split.negate());
  // approximate the slab's own backdrop behind transparent cut-outs
  const back = mix(color(dark).mul(0.6), color(a).mul(0.35), su.y);
  const cR = mix(back, sR.rgb, sR.a).x;
  const cG = mix(back, sG.rgb, sG.a).y;
  const cB = mix(back, sB.rgb, sB.a).z;
  let col: THREE.Node<'vec3'> = vec3(cR, cG, cB);
  col = mix(col, floor(col.mul(4.0)).div(4.0), blockOn);
  const deadOn = step(0.62, hash(cell.x.mul(5.0).add(cell.y.mul(29.0)).add(seed.mul(13.0)).add(503.0))).mul(blockOn);
  col = mix(col, color(dark).mul(0.25), deadOn);
  // colour-key bars: a few torn rows flood with one channel
  const barH = hash(rowId.mul(7.0).add(seed.mul(19.0)).add(709.0));
  const barA = step(0.86, barH).mul(rowOn);
  const barB = step(barH, 0.1).mul(rowOn);
  col = mix(col, color(a).mul(1.6), barA.mul(0.8));
  col = mix(col, color(b).mul(1.4), barB.mul(0.75));

  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  mat.colorNode = col.mul(1.15);
  mat.opacityNode = max(rowOn, blockOn).mul(gate);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WIN.w, WIN.h), mat);
  mesh.position.set(0, WIN.y, FACE + 0.02);
  mesh.renderOrder = 7;
  mesh.frustumCulled = false;
  parent.add(mesh);
  return { mesh, gate, seed, rows, blocks, shift, split, taps };
}

/* ── choreography ───────────────────────────────────────────────────────── */

const glitch: EntranceFn = (ctx, tl) => {
  const { fx, rest, slab, character } = ctx;
  const { a: chA, b: chB } = channels(ctx);
  const core = mixHex(chA, '#FFFFFF', 0.6);
  const dark = mixHex(ctx.colors.secondary, '#000000', 0.55);
  const warm = mixHex('#FFE9CF', chA, 0.35);
  const base = ctx.vfx.baseline.post;

  // rest frame (local axes of the resting slab)
  const qRest = new THREE.Quaternion().setFromEuler(rest.rotation);
  const ax = new THREE.Vector3(1, 0, 0).applyQuaternion(qRest);
  const ay = new THREE.Vector3(0, 1, 0).applyQuaternion(qRest);
  const az = new THREE.Vector3(0, 0, 1).applyQuaternion(qRest);
  const _p = new THREE.Vector3();
  const local = (x: number, y: number, z: number, out = _p): THREE.Vector3 =>
    out.copy(rest.position).addScaledVector(ax, x).addScaledVector(ay, y).addScaledVector(az, z);
  const snap = (v: number): number => Math.round(v / G) * G;
  const glowAt = local(0, 0.25, -0.75, new THREE.Vector3());

  /* pedestal ring: the director's prelude ramp would overwrite our zero-duration steps
     (SceneManager.Pedestal.setGlow never kills earlier tweens), so kill it locally first. */
  const channel = ctx.sm.pedestal.channel;
  const ring = (c: string, intensity: number): void => {
    gsap.killTweensOf(channel.intensity);
    gsap.killTweensOf(channel.color.value);
    fx.pedestalGlow(c, intensity, 0);
  };

  /* pixels: axis-aligned squares (tiny velocity along the slab x axis keeps the sprite unrotated) */
  const px = (x: number, y: number, size: number, color: string, life: number, intensity = 2.8, blend: 'add' | 'alpha' = 'add'): void =>
    fx.burst({
      count: 1,
      at: local(x, y, FACE + 0.06),
      life,
      size,
      endScale: 1,
      color,
      shape: 'square',
      stretch: 0.001,
      velocity: { dir: ax, cone: 0, speed: 0.01 },
      drag: 0,
      gravity: 0,
      intensity,
      blend,
    });
  const pixel = (x: number, y: number, size: number, color: string, life: number, intensity = 2.8, blend: 'add' | 'alpha' = 'add'): void =>
    px(snap(x), snap(y), size, color, life, intensity, blend);

  /* pixel lineages: start on a grid around the slab, jump inward step by step */
  type Lineage = { ex: number; ey: number; ox: number; oy: number; d0: number; size: number; color: string; skip: number };
  const sides: readonly (readonly [number, number])[] = [
    [-1, 0],
    [1, 0],
    [0, 1],
    [0, -1],
  ];
  const lineage = (i: number, d: [number, number]): Lineage => {
    const [ox, oy] = d;
    const ex = ox !== 0 ? ox * (HW + G) : (Math.random() * 2 - 1) * (HW - G);
    const ey = oy !== 0 ? oy * (HH + G) : (Math.random() * 2 - 1) * (HH - G);
    return {
      ex,
      ey,
      ox,
      oy,
      d0: 0.35 + Math.random() * 0.75,
      size: i % 3 === 0 ? 0.1 : 0.07,
      color: i % 3 === 0 ? core : i % 2 === 0 ? chA : chB,
      skip: (Math.random() * 4) | 0,
    };
  };
  const gather: Lineage[] = [];
  for (let i = 0; i < 24; i++) gather.push(lineage(i, [...sides[i % 4]!] as [number, number]));
  const release: Lineage[] = [];
  for (let i = 0; i < 24; i++) release.push(lineage(i + 1, [...sides[i % 4]!] as [number, number]));

  /* ghosts: the two colour channels of the slab. Built now at opacity 0 (slab is at rest) so
     they render — and compile — during the prelude, not on the first corruption frame. */
  const ghostA = fx.ghost(slab, { color: chA, opacity: 0, intensity: 1.8, portrait: 0.75 });
  const ghostB = fx.ghost(slab, { color: chB, opacity: 0, intensity: 1.8, portrait: 0.75 });
  let ghostsLive = true;
  const gBase = local(0, 0, -(SLAB.D / 2 + 0.02), new THREE.Vector3());
  const placeGhost = (g: typeof ghostA, x: number, y: number, opacity: number, sx = 1, sy = 1): void => {
    if (!ghostsLive) return;
    g.object.position.copy(gBase).addScaledVector(ax, x).addScaledVector(ay, y);
    g.object.scale.set(sx, sy, 1);
    g.opacity.value = opacity;
  };

  /* tear lines, datamosh, loading bar + registration brackets live in the rest frame */
  const holder = fx.add(new THREE.Group());
  holder.position.copy(rest.position);
  holder.quaternion.copy(qRest);

  /* datamosh layer: follows the slab's snapped offset (it is not a child of the hidden slab,
     so it renders with gate 0 from build time and its pipeline compiles in the prelude) */
  const mosh = moshLayer(ctx, holder, chA, chB, dark);
  const placeMosh = (dx: number, dy: number, sx: number, sy: number): void => {
    mosh.mesh.position.set(dx, dy + WIN.y * sy, FACE + 0.02);
    mosh.mesh.scale.set(sx, sy, 1);
  };
  const syncPortrait = (): void => {
    const t = slab.portraitNode.value;
    for (const tap of mosh.taps) if (tap.value !== t) tap.value = t;
  };

  const tearMats = [chA, chB, core].map((c) => fx.glowMaterial({ color: c, intensity: 2.6, opacity: 0 }));
  const tears = tearMats.map((m) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m.material);
    mesh.visible = false;
    mesh.renderOrder = 23;
    holder.add(mesh);
    return mesh;
  });
  const setTear = (i: number, t: Tear): void => {
    const mesh = tears[i]!;
    if (!t) {
      mesh.visible = false;
      return;
    }
    mesh.visible = true;
    mesh.position.set(t[1], t[0], FACE + 0.05);
    mesh.scale.set(t[2], t[3], 1);
    tearMats[i]!.opacity.value = t[4];
  };

  const bracketMat = fx.glowMaterial({ color: core, intensity: 3, opacity: 0 });
  const brackets: THREE.Mesh[] = [];
  const ARM = 0.17;
  const TH = 0.018;
  for (let c = 0; c < 4; c++) {
    for (let k = 0; k < 2; k++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), bracketMat.material);
      m.visible = false;
      m.renderOrder = 23;
      holder.add(m);
      brackets.push(m);
    }
  }
  const setBrackets = (s: number): void => {
    for (let c = 0; c < 4; c++) {
      const sxn = c % 2 === 0 ? -1 : 1;
      const syn = c < 2 ? 1 : -1;
      const cx = sxn * (HW * s + 0.03);
      const cy = syn * (HH * s + 0.03);
      const h = brackets[c * 2]!;
      const v = brackets[c * 2 + 1]!;
      h.visible = v.visible = true;
      h.position.set(cx - (sxn * (ARM - TH)) / 2, cy, FACE + 0.03);
      h.scale.set(ARM, TH, 1);
      v.position.set(cx, cy - (syn * (ARM - TH)) / 2, FACE + 0.03);
      v.scale.set(TH, ARM, 1);
    }
  };

  /* BUFFERING bar: 8 chunky cells in a thin glowing frame, just above the slab */
  const BAR_N = 8;
  const CELL_W = 0.13;
  const CELL_H = 0.1;
  const PITCH = 0.155;
  const BAR_Y = HH + 0.16;
  const PAD = 0.032;
  const FR = 0.016;
  const bar = new THREE.Group();
  bar.visible = false;
  holder.add(bar);
  const cellOn = fx.glowMaterial({ color: chA, intensity: 2.5, opacity: 0.95 });
  const cellHead = fx.glowMaterial({ color: core, intensity: 3.2, opacity: 1 });
  const cellOff = fx.glowMaterial({ color: chB, intensity: 1.1, opacity: 0.3 });
  const frameMat = fx.glowMaterial({ color: mixHex(chB, '#FFFFFF', 0.35), intensity: 2, opacity: 0.85 });
  const cells: THREE.Mesh[] = [];
  for (let k = 0; k < BAR_N; k++) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(CELL_W, CELL_H), cellOff.material);
    m.position.set((k - (BAR_N - 1) / 2) * PITCH, BAR_Y, FACE + 0.05);
    m.renderOrder = 23;
    bar.add(m);
    cells.push(m);
  }
  const fw = (BAR_N - 1) * PITCH + CELL_W + 2 * PAD;
  const fh = CELL_H + 2 * PAD;
  for (const [x, y, w, h] of [
    [0, BAR_Y + fh / 2, fw + FR, FR],
    [0, BAR_Y - fh / 2, fw + FR, FR],
    [-fw / 2, BAR_Y, FR, fh + FR],
    [fw / 2, BAR_Y, FR, fh + FR],
  ] as const) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), frameMat.material);
    m.position.set(x, y, FACE + 0.05);
    m.renderOrder = 23;
    bar.add(m);
  }
  const setBar = (filled: number): void => {
    bar.visible = true;
    for (let k = 0; k < BAR_N; k++) cells[k]!.material = k < filled ? (k === filled - 1 ? cellHead.material : cellOn.material) : cellOff.material;
  };

  /* one step of the corrupted signal */
  const applyStep = (i: number): void => {
    const s = STEPS[i]!;
    const nextQ = STEPS[i + 1]?.q ?? T_LOCK / Q;
    const dt = (nextQ - s.q) * Q;
    const life = Math.min(dt * 2.2, 0.12);
    placeGhost(ghostA, s.dx - s.split, s.dy, s.ga, s.sx, s.sy);
    placeGhost(ghostB, s.dx + s.split, s.dy, s.gb, s.sx, s.sy);
    syncPortrait();
    placeMosh(s.dx, s.dy, s.sx, s.sy);
    mosh.gate.value = s.on && s.rows + s.blocks > 0 ? 1 : 0;
    mosh.seed.value = i * 7 + 3;
    mosh.rows.value = s.rows;
    mosh.blocks.value = s.blocks;
    mosh.shift.value = s.shift;
    mosh.split.value = 0.012 + s.split * 0.08;
    for (let k = 0; k < 3; k++) setTear(k, s.tears[k]!);
    // post steps in quanta; brightness stays (nearly) constant: hue / saturation / chroma carry it
    fx.post('chroma', s.chroma, 0, 'none');
    fx.post('saturation', s.sat, 0, 'none');
    fx.post('exposure', s.on ? EXPO_ON : s.sat === 0 ? EXPO_DROP : EXPO_OFF, 0, 'none');
    fx.post('grain', s.on ? 0.08 : 0.14, 0, 'none');
    fx.key({ intensity: s.key, duration: 0 });
    ring(s.on ? chA : chB, s.on ? 2.0 : 1.35);
    // pixel lineages jump inward (progress quantised on the step index)
    const prog = i / (STEPS.length - 1);
    for (let j = 0; j < gather.length; j++) {
      const L = gather[j]!;
      if ((i + L.skip) % 4 === 0 || (i >= BUF - 1 && L.oy > 0)) continue; // keep the loading bar's air clean
      const d = L.d0 * (1 - prog);
      pixel(L.ex + L.ox * d, L.ey + L.oy * d, L.size, L.color, life, 3.4);
    }
    // notched edges: dead / hot pixels straddling the slab border at its current offset
    if (s.on) {
      const edgeLife = Math.min(dt * 1.6, 0.1);
      for (let k = 0; k < 8; k++) {
        const [ox, oy] = sides[(k + i) % 4]!;
        if (i >= BUF && oy > 0) continue;
        const ex = ox !== 0 ? ox * HW : (Math.random() * 2 - 1) * HW;
        const ey = oy !== 0 ? oy * HH : (Math.random() * 2 - 1) * HH;
        const deadPx = k % 3 === 2;
        pixel(ex + s.dx, ey + s.dy, deadPx ? 0.12 : 0.07, deadPx ? dark : k % 2 ? chA : chB, deadPx ? Math.min(dt * 1.05, 0.07) : edgeLife, deadPx ? 0.95 : 3.6, deadPx ? 'alpha' : 'add');
      }
    }
  };

  /* ── 0.00 first corruption ── */
  tl.call(
    () => {
      fx.sfx(character.vfx.sfxKey || 'vfx_glitch', { volume: 0.95 });
      fx.key({ color: warm, duration: 0 });
      fx.light(local(0.5, 0.2, -0.7), { color: chB, intensity: 5, duration: 0.16 });
    },
    [],
    0,
  );

  /* ── stutter: steps ── */
  for (let i = 0; i < STEPS.length; i++) {
    const s = STEPS[i]!;
    const t = s.q * Q;
    if (i === 1) reveal(ctx, tl, t);
    else tl.set(slab.group, { visible: s.on }, t);
    tl.set(slab.group.position, { x: rest.position.x + ax.x * s.dx + ay.x * s.dy, y: rest.position.y + ax.y * s.dx + ay.y * s.dy, z: rest.position.z + ax.z * s.dx + ay.z * s.dy }, t);
    tl.set(slab.body.scale, { x: s.sx, y: s.sy, z: 1 }, t);
    tl.call(applyStep, [i], t);
  }
  tl.call(() => fx.shake(0.12), [], Q);
  tl.call(() => fx.light(glowAt, { color: chA, intensity: 6, duration: 0.14 }), [], STEPS[3]!.q * Q);

  /* ── BUFFERING: held frame while the bar fills in three clicks ── */
  const BAR_FILL = [
    [STEPS[BUF]!.q, 3],
    [STEPS[BUF]!.q + 3, 6],
    [STEPS[BUF]!.q + 6, 8],
  ] as const;
  for (let f = 0; f < BAR_FILL.length; f++) {
    const [q, filled] = BAR_FILL[f]!;
    tl.call(
      () => {
        setBar(filled);
        if (f === 0) {
          fx.hitStop(0.12, 0.03);
          fx.sfx('stat_tick', { volume: 0.5, rate: 0.55 });
        } else fx.sfx('stat_tick', { volume: 0.4, rate: 0.9 + f * 0.25 });
      },
      [],
      q * Q,
    );
  }

  /* ── LOCK ── */
  tl.set(slab.group, { visible: true }, T_LOCK);
  tl.set(slab.group.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z }, T_LOCK);
  tl.set(slab.body.scale, { x: 1, y: 1, z: 1 }, T_LOCK);
  tl.call(
    () => {
      fx.sfx('ui_click', { volume: 0.85 });
      fx.flash(core, 0.09, 0.07);
      fx.light(glowAt, { color: core, intensity: 7, duration: 0.18 });
      fx.post('chroma', 0, 0, 'none');
      fx.post('saturation', base['saturation'] ?? 1.04, 0, 'none');
      fx.post('exposure', base['exposure'] ?? 1, 0, 'none');
      fx.post('grain', base['grain'] ?? 0.035, 0, 'none');
      fx.key({ color: warm, intensity: 1.05, duration: 0 });
      ring(chA, 1.8);
      mosh.gate.value = 0;
      bar.visible = false;
      for (let k = 0; k < 3; k++) setTear(k, null);
      // channels register: both ghosts collapse onto the slab and blink out
      for (const g of [ghostA, ghostB]) {
        placeGhost(g, g === ghostA ? -0.014 : 0.014, 0, 1);
        fx.tween(g.opacity, { value: 0, duration: 0.16, ease: 'power2.out' });
      }
      setBrackets(1.24);
      bracketMat.opacity.value = 1;
    },
    [],
    T_LOCK,
  );
  tl.call(() => setBrackets(1.12), [], T_LOCK + Q);
  tl.call(() => setBrackets(1.05), [], T_LOCK + 2 * Q);
  tl.call(() => fx.tween(bracketMat.opacity, { value: 0, duration: 0.17, ease: 'power2.in' }), [], T_LOCK + 3 * Q);
  // the slab sheds its error: pixels jump outward from its edges
  const REL_D = [G, 3 * G, 6 * G, 10 * G] as const;
  const REL_S = [0.1, 0.085, 0.07, 0.05] as const;
  for (let k = 0; k < REL_D.length; k++) {
    tl.call(
      () => {
        for (let j = 0; j < release.length; j++) {
          const L = release[j]!;
          if (k > 0 && (j + k) % 5 === 0) continue;
          const d = REL_D[k]! + (L.skip % 2) * G;
          pixel(L.ex + L.ox * d, L.ey + L.oy * d, REL_S[k]!, L.color, k === REL_D.length - 1 ? 0.16 : Q * 2.2, 4 - k * 0.5);
        }
      },
      [],
      T_LOCK + k * Q,
    );
  }

  /* ── decode pass: one scan line steps down the face ── */
  for (let k = 0; k <= SCAN_N; k++) {
    tl.call(
      () => {
        if (k === SCAN_N) setTear(2, null);
        else setTear(2, [HH - 0.08 - (k * (SLAB.H - 0.16)) / (SCAN_N - 1), 0, SLAB.W + 0.08, 0.012, 0.55]);
      },
      [],
      T_SCAN + k * SCAN_DT,
    );
  }

  /* ── timing joke: one last 2-quantum hiccup ── */
  tl.call(
    () => {
      syncPortrait();
      placeMosh(0, 0, 1, 1);
      mosh.gate.value = 1;
      mosh.seed.value = 97;
      mosh.rows.value = 0.08;
      mosh.blocks.value = 0;
      mosh.shift.value = 0.05;
      mosh.split.value = 0.012;
      placeGhost(ghostB, 0.04, 0, 0.3);
      fx.post('chroma', 0.004, 0, 'none');
      fx.sfx('stat_tick', { volume: 0.35, rate: 1.4 });
    },
    [],
    T_HICCUP,
  );
  // clean table for the last frames: mosh, ghosts, tear / bar / bracket rig go away
  tl.call(
    () => {
      ghostsLive = false;
      ghostA.dispose();
      ghostB.dispose();
      fx.remove(holder);
      fx.post('chroma', 0, 0, 'none');
    },
    [],
    T_CLEAN,
  );

  // signature moment: the character's own flourish (src/vfx/signatures) fires here
  tl.addLabel('sig', 0.66);
  settle(ctx, tl, T_SETTLE, 0.08);
  tl.to({}, { duration: 0.02 }, '>');
};

export default glitch;
