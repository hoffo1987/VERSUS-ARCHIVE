import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, portraitPoint } from '../cutscene';
import { canvasTex, spriteMat, radial, glow } from '../signatures/kit';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  KAMUSARI // HAKI DEL RE — Gol D. Roger (One Piece)                                       ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–1.08  «IL PATIBOLO»  From below, against a blinding white sky: the scaffold of Loguetown, the King of
 *                the Pirates kneeling in chains, two executioners' spears crossed over his head. He grins. «Il mio
 *                tesoro? Se lo volete, è vostro… cercatelo!»
 *  S2 1.08–1.86  «LA GRANDE ERA DEI PIRATI»  Crane over the whole vault: from both sides of the table the crowd
 *                throws its HATS into the air — straw hats, tricorns with skulls — and the era begins. 大海賊時代.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.86–2.62  «ORO JACKSON»  Low in the red-gold haze behind the pedestal: the Oro Jackson sails through the
 *                mist, the Roger Pirates' jolly roger (the moustached skull) full on her mainsail.
 *  S4 2.62–3.44  «HAKI DEL RE»  Roger towers in the haze; CONQUEROR'S HAKI: black lightning rimmed in red bursts
 *                from the pedestal across the whole frame, every slab on the table jumps. CUT-IN on his eyes and
 *                grin: 覇王色. Ralenti.
 *  S5 3.44–4.12  «KAMUSARI»  Side angle on the pedestal: Ace, the cutlass with the golden guard, coated black,
 *                lightning crawling on it — 神避 — one diagonal cut that splits the vault in two.
 *
 *  III · HERO FRAME
 *  S6 4.12–5.90  The slab stands where the cut fell; «WAHAHAHA!»; low hero angle rising to the mythic pose; HERO FRAME
 *                + title at 4.42; gold coins — the treasure — rain through the key light. settle 5.66 → 5.88.
 *
 *  Source nods: the execution at Loguetown and the spears crossed over him · «My treasure? If you want it, it's
 *  yours… search for it!» · the dawn of the Great Pirate Era (大海賊時代) and the crowd's hats · the Oro Jackson and the
 *  moustached jolly roger · Conqueror's Haki (black lightning, red rim) · Kamusari (神避) with the sword Ace ·
 *  his laugh · One Piece, the treasure.
 */

const RED = '#B3202A';
const RED_HOT = '#FF3A3A';
const GOLD = '#D9A441';
const GOLD_HOT = '#FFE2A0';
const SKY = '#FFF6E6';
const HAKI_RED = '#FF1E2E';

/** Timeline beats (s). */
const T_SCAFFOLD = 0.0;
const T_GRIN = 0.7;
const T_ERA = 1.08;
const T_HATS = 1.12;
const T_SHIP = 1.86;
const T_HAKI = 2.62;
const T_HAKI_BURST = 2.84;
const T_CUTIN = 2.9;
const T_KAMUSARI = 3.44;
const T_SWING = 3.7;
const T_FORM = 4.0;
const T_HERO_CUT = 4.12;
const T_HERO = 4.42;
const T_EYES = 5.0;
const T_SETTLE = 5.66;

/** Portrait calibration (public/assets/portraits/gol-d-roger.webp, 640 × 768): eyes ≈ (296,254) and (374,254). */
const FACE_FOCUS: readonly [number, number] = [0.52, 0.37];
/** The same on the slab face (slab-local: x = (fx − 0.5)·0.908, y = 0.462 − fy·1.09). */
const EYE_L: readonly [number, number] = [-0.034, 0.101];
const EYE_R: readonly [number, number] = [0.077, 0.101];

const SCAFFOLD_AT = new THREE.Vector3(0, 2.7, -3.66);
const SHIP_Y = 2.3;

function plate(fx: FxScope, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void, w: number, aspect: number, blend: 'add' | 'alpha', px = 256): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const tex = canvasTex({ fx }, draw, px, aspect);
  const mat = spriteMat({ fx }, tex, { blend, opacity: 1 });
  const mesh = new THREE.Mesh(fx.track(new THREE.PlaneGeometry(w, w * aspect)), mat);
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/** Small seeded RNG so the drawings are the same every time. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* ── drawings ─────────────────────────────────────────────────────────────────────────── */

/**
 * The scaffold at Loguetown against a white sky: platform and stairs, the gallows posts, the King kneeling in
 * chains (long hair, the moustache, a grin), two executioners crossing their spears over his head.
 */
function drawScaffold(c: CanvasRenderingContext2D, w: number, h: number): void {
  // the sky: a blinding white disc of sun behind him, fading to warm grey at the edges
  radial(c, w * 0.5, h * 0.36, w * 0.55, [
    [0, 'rgba(255,252,244,1)'],
    [0.25, 'rgba(255,240,215,0.95)'],
    [0.6, 'rgba(200,170,140,0.5)'],
    [1, 'rgba(120,90,70,0)'],
  ]);
  const ink = '#0C0806';
  c.fillStyle = ink;
  c.strokeStyle = ink;
  const base = h * 0.72;
  // platform, legs, stairs
  c.fillRect(w * 0.22, base, w * 0.56, h * 0.04);
  for (const x of [0.24, 0.36, 0.5, 0.64, 0.76]) c.fillRect(w * x - w * 0.006, base, w * 0.012, h * 0.28);
  c.lineWidth = w * 0.006;
  c.beginPath();
  c.moveTo(w * 0.26, base + h * 0.04);
  c.lineTo(w * 0.74, h);
  c.moveTo(w * 0.74, base + h * 0.04);
  c.lineTo(w * 0.26, h);
  c.stroke();
  // the gallows posts and beam
  c.fillRect(w * 0.3, h * 0.2, w * 0.014, base - h * 0.2);
  c.fillRect(w * 0.686, h * 0.2, w * 0.014, base - h * 0.2);
  c.fillRect(w * 0.29, h * 0.19, w * 0.42, h * 0.025);
  // the executioners: two hooded figures, spears crossed over him
  for (const s of [-1, 1]) {
    const x = w * (0.5 + s * 0.11);
    c.beginPath();
    c.moveTo(x - w * 0.03, base);
    c.lineTo(x - w * 0.022, base - h * 0.2);
    c.quadraticCurveTo(x, base - h * 0.26, x + w * 0.022, base - h * 0.2);
    c.lineTo(x + w * 0.03, base);
    c.fill();
    c.beginPath();
    c.arc(x, base - h * 0.28, w * 0.016, 0, Math.PI * 2);
    c.fill();
    // the spear: from his hands up across the middle
    c.lineWidth = w * 0.006;
    c.beginPath();
    c.moveTo(x + s * w * 0.01, base - h * 0.12);
    c.lineTo(w * 0.5 - s * w * 0.09, h * 0.24);
    c.stroke();
    // blade
    const tx = w * 0.5 - s * w * 0.09;
    const ty = h * 0.24;
    c.beginPath();
    c.moveTo(tx, ty - h * 0.05);
    c.lineTo(tx - w * 0.008, ty + h * 0.01);
    c.lineTo(tx + w * 0.008, ty + h * 0.01);
    c.closePath();
    c.fill();
  }
  // the King, kneeling: wide shoulders, long hair, his head up
  const kx = w * 0.5;
  const ky = base;
  c.beginPath();
  c.moveTo(kx - w * 0.06, ky);
  c.quadraticCurveTo(kx - w * 0.065, ky - h * 0.1, kx - w * 0.045, ky - h * 0.16);
  c.lineTo(kx + w * 0.045, ky - h * 0.16);
  c.quadraticCurveTo(kx + w * 0.065, ky - h * 0.1, kx + w * 0.06, ky);
  c.fill();
  // head and hair
  c.fillRect(kx - w * 0.008, ky - h * 0.19, w * 0.016, h * 0.04);
  c.beginPath();
  c.ellipse(kx, ky - h * 0.215, w * 0.018, h * 0.042, 0, 0, Math.PI * 2);
  c.fill();
  // long hair falling behind the shoulders
  c.beginPath();
  c.moveTo(kx - w * 0.017, ky - h * 0.24);
  c.quadraticCurveTo(kx - w * 0.034, ky - h * 0.19, kx - w * 0.03, ky - h * 0.15);
  c.lineTo(kx - w * 0.018, ky - h * 0.16);
  c.closePath();
  c.moveTo(kx + w * 0.017, ky - h * 0.24);
  c.quadraticCurveTo(kx + w * 0.034, ky - h * 0.19, kx + w * 0.03, ky - h * 0.15);
  c.lineTo(kx + w * 0.018, ky - h * 0.16);
  c.closePath();
  c.fill();
  // the moustache, sweeping up
  c.lineWidth = w * 0.007;
  c.beginPath();
  c.moveTo(kx, ky - h * 0.205);
  c.quadraticCurveTo(kx - w * 0.03, ky - h * 0.2, kx - w * 0.042, ky - h * 0.232);
  c.moveTo(kx, ky - h * 0.205);
  c.quadraticCurveTo(kx + w * 0.03, ky - h * 0.2, kx + w * 0.042, ky - h * 0.232);
  c.stroke();
  // the chains
  c.strokeStyle = '#2A2420';
  c.lineWidth = w * 0.003;
  c.beginPath();
  c.moveTo(kx - w * 0.06, ky - h * 0.06);
  c.lineTo(kx - w * 0.15, ky - h * 0.02);
  c.moveTo(kx + w * 0.06, ky - h * 0.06);
  c.lineTo(kx + w * 0.15, ky - h * 0.02);
  c.stroke();
}

/** His grin, alone (white teeth under the moustache), drawn on its own plate so it can flash in. */
function drawGrin(c: CanvasRenderingContext2D, w: number, h: number): void {
  glow(c, 'rgba(255,240,200,0.9)', w * 0.1, () => {
    c.fillStyle = '#FFFFFF';
    c.beginPath();
    c.moveTo(w * 0.08, h * 0.3);
    c.quadraticCurveTo(w * 0.5, h * 0.55, w * 0.92, h * 0.3);
    c.quadraticCurveTo(w * 0.5, h * 1.0, w * 0.08, h * 0.3);
    c.fill();
  });
  c.strokeStyle = '#8A7A6A';
  c.lineWidth = w * 0.02;
  for (let i = 1; i < 6; i++) {
    const x = w * (0.08 + (i / 6) * 0.84);
    c.beginPath();
    c.moveTo(x, h * 0.4);
    c.lineTo(x, h * 0.75);
    c.stroke();
  }
}

/** A straw hat: a wide yellow brim and crown, the red band. */
function drawStrawHat(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#E8C060';
  c.beginPath();
  c.ellipse(w / 2, h * 0.62, w * 0.47, h * 0.22, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#F2D27A';
  c.beginPath();
  c.ellipse(w / 2, h * 0.48, w * 0.24, h * 0.3, 0, Math.PI, 0);
  c.lineTo(w * 0.74, h * 0.58);
  c.lineTo(w * 0.26, h * 0.58);
  c.fill();
  c.fillStyle = '#C8202A';
  c.fillRect(w * 0.26, h * 0.46, w * 0.48, h * 0.1);
  c.strokeStyle = 'rgba(120,80,20,0.5)';
  c.lineWidth = w * 0.01;
  c.beginPath();
  c.ellipse(w / 2, h * 0.62, w * 0.4, h * 0.17, 0, 0, Math.PI * 2);
  c.stroke();
}

/** A pirate's tricorn: black, gold-trimmed, a small white skull. */
function drawTricorn(c: CanvasRenderingContext2D, w: number, h: number): void {
  c.fillStyle = '#16100E';
  c.beginPath();
  c.moveTo(w * 0.04, h * 0.5);
  c.quadraticCurveTo(w * 0.2, h * 0.08, w * 0.5, h * 0.14);
  c.quadraticCurveTo(w * 0.8, h * 0.08, w * 0.96, h * 0.5);
  c.quadraticCurveTo(w * 0.5, h * 0.92, w * 0.04, h * 0.5);
  c.fill();
  c.strokeStyle = GOLD;
  c.lineWidth = w * 0.03;
  c.beginPath();
  c.moveTo(w * 0.04, h * 0.5);
  c.quadraticCurveTo(w * 0.5, h * 0.92, w * 0.96, h * 0.5);
  c.stroke();
  c.fillStyle = '#F4EEE4';
  c.beginPath();
  c.arc(w / 2, h * 0.42, w * 0.08, 0, Math.PI * 2);
  c.fill();
  c.fillRect(w * 0.46, h * 0.46, w * 0.08, h * 0.07);
  c.fillStyle = '#16100E';
  c.beginPath();
  c.arc(w * 0.47, h * 0.42, w * 0.022, 0, Math.PI * 2);
  c.arc(w * 0.53, h * 0.42, w * 0.022, 0, Math.PI * 2);
  c.fill();
}

/** The Roger Pirates' jolly roger: a skull with the great upswept moustache, crossed bones behind. */
function drawJolly(c: CanvasRenderingContext2D, cx: number, cy: number, s: number, fg: string, bg: string): void {
  c.strokeStyle = fg;
  c.lineCap = 'round';
  c.lineWidth = s * 0.16;
  c.beginPath();
  c.moveTo(cx - s * 0.9, cy - s * 0.6);
  c.lineTo(cx + s * 0.9, cy + s * 0.9);
  c.moveTo(cx + s * 0.9, cy - s * 0.6);
  c.lineTo(cx - s * 0.9, cy + s * 0.9);
  c.stroke();
  c.fillStyle = fg;
  for (const [x, y] of [[-0.9, -0.6], [0.9, -0.6], [-0.9, 0.9], [0.9, 0.9]] as const) {
    c.beginPath();
    c.arc(cx + x * s, cy + y * s, s * 0.13, 0, Math.PI * 2);
    c.fill();
  }
  c.beginPath();
  c.ellipse(cx, cy - s * 0.05, s * 0.55, s * 0.5, 0, 0, Math.PI * 2);
  c.fill();
  c.fillRect(cx - s * 0.3, cy + s * 0.3, s * 0.6, s * 0.3);
  c.fillStyle = bg;
  c.beginPath();
  c.ellipse(cx - s * 0.22, cy - s * 0.08, s * 0.14, s * 0.16, 0, 0, Math.PI * 2);
  c.ellipse(cx + s * 0.22, cy - s * 0.08, s * 0.14, s * 0.16, 0, 0, Math.PI * 2);
  c.fill();
  // the moustache, in the background colour over the skull's mouth, tips curling up past the cheeks
  c.strokeStyle = bg;
  c.lineWidth = s * 0.1;
  c.beginPath();
  c.moveTo(cx, cy + s * 0.2);
  c.quadraticCurveTo(cx - s * 0.4, cy + s * 0.15, cx - s * 0.7, cy - s * 0.15);
  c.moveTo(cx, cy + s * 0.2);
  c.quadraticCurveTo(cx + s * 0.4, cy + s * 0.15, cx + s * 0.7, cy - s * 0.15);
  c.stroke();
}

/** The Oro Jackson in silhouette: hull, three masts, square sails; the jolly roger white on the mainsail. */
function drawShip(c: CanvasRenderingContext2D, w: number, h: number): void {
  const ink = '#0E0806';
  c.fillStyle = ink;
  // hull with a high stern on the left and a long bowsprit to the right
  c.beginPath();
  c.moveTo(w * 0.08, h * 0.62);
  c.lineTo(w * 0.14, h * 0.86);
  c.quadraticCurveTo(w * 0.5, h * 0.96, w * 0.84, h * 0.8);
  c.lineTo(w * 0.92, h * 0.66);
  c.lineTo(w * 0.24, h * 0.7);
  c.lineTo(w * 0.22, h * 0.56);
  c.closePath();
  c.fill();
  c.lineWidth = w * 0.006;
  c.strokeStyle = ink;
  c.beginPath();
  c.moveTo(w * 0.9, h * 0.68);
  c.lineTo(w * 0.99, h * 0.55);
  c.stroke();
  // stern lanterns
  c.fillStyle = GOLD_HOT;
  c.fillRect(w * 0.15, h * 0.62, w * 0.012, h * 0.03);
  c.fillRect(w * 0.19, h * 0.62, w * 0.012, h * 0.03);
  // masts and sails (pale canvas, lit from behind)
  const masts = [
    { x: 0.36, top: 0.1, sails: 3, wid: 0.14 },
    { x: 0.56, top: 0.0, sails: 3, wid: 0.18 },
    { x: 0.74, top: 0.12, sails: 2, wid: 0.13 },
  ];
  for (const m of masts) {
    c.fillStyle = ink;
    c.fillRect(w * m.x - w * 0.004, h * m.top, w * 0.008, h * (0.72 - m.top));
    for (let i = 0; i < m.sails; i++) {
      const y0 = h * (m.top + 0.04 + i * 0.17);
      const sw = w * m.wid * (1 - i * 0.12 + (i === m.sails - 1 ? 0.1 : 0));
      c.fillStyle = '#2A1C14';
      c.beginPath();
      c.moveTo(w * m.x - sw / 2, y0);
      c.lineTo(w * m.x + sw / 2, y0);
      c.quadraticCurveTo(w * m.x + sw / 2 + w * 0.012, y0 + h * 0.08, w * m.x + sw / 2, y0 + h * 0.15);
      c.lineTo(w * m.x - sw / 2, y0 + h * 0.15);
      c.quadraticCurveTo(w * m.x - sw / 2 + w * 0.012, y0 + h * 0.08, w * m.x - sw / 2, y0);
      c.fill();
    }
  }
  // the flag at the main top
  c.fillStyle = ink;
  c.beginPath();
  c.moveTo(w * 0.56, h * 0.0);
  c.lineTo(w * 0.64, h * 0.03);
  c.lineTo(w * 0.56, h * 0.07);
  c.fill();
  // the jolly roger on the mainsail
  drawJolly(c, w * 0.56, h * 0.3, w * 0.05, '#F4EEE4', '#2A1C14');
}

/** Conqueror's Haki: black lightning bursting from the centre, each bolt rimmed in red. */
function drawHaki(c: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  const r = rng(seed);
  const cx = w / 2;
  const cy = h / 2;
  const bolts: [number, number][][] = [];
  const n = 9;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + (r() - 0.5) * 0.5;
    const pts: [number, number][] = [[cx + Math.cos(a) * w * 0.04, cy + Math.sin(a) * w * 0.04]];
    const len = w * (0.32 + r() * 0.16);
    const steps = 9;
    for (let k = 1; k <= steps; k++) {
      const d = (k / steps) * len;
      const j = (r() - 0.5) * w * 0.06;
      pts.push([cx + Math.cos(a) * d - Math.sin(a) * j, cy + Math.sin(a) * d + Math.cos(a) * j]);
    }
    bolts.push(pts);
    // a branch
    const from = pts[3 + Math.floor(r() * 4)]!;
    const b = a + (r() > 0.5 ? 0.6 : -0.6);
    const br: [number, number][] = [from];
    for (let k = 1; k <= 4; k++) br.push([from[0] + Math.cos(b) * w * 0.03 * k + (r() - 0.5) * w * 0.02, from[1] + Math.sin(b) * w * 0.03 * k + (r() - 0.5) * w * 0.02]);
    bolts.push(br);
  }
  const stroke = (lw: number, col: string): void => {
    c.strokeStyle = col;
    c.lineWidth = lw;
    for (const pts of bolts) {
      c.beginPath();
      pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      c.stroke();
    }
  };
  glow(c, HAKI_RED, w * 0.02, () => stroke(w * 0.016, '#FF2A30'));
  stroke(w * 0.01, '#050203');
}

/** Ace: a cutlass with a curved blade and a golden knuckle-bow guard (hilt at the left, x = 0). */
function drawSword(c: CanvasRenderingContext2D, w: number, h: number): void {
  const cy = h / 2;
  // grip
  c.fillStyle = '#3A1C10';
  c.fillRect(w * 0.0, cy - h * 0.08, w * 0.13, h * 0.16);
  // the knuckle bow and guard
  c.strokeStyle = GOLD;
  c.lineWidth = h * 0.08;
  c.beginPath();
  c.moveTo(w * 0.02, cy + h * 0.06);
  c.quadraticCurveTo(w * 0.08, cy + h * 0.42, w * 0.15, cy + h * 0.06);
  c.stroke();
  c.fillStyle = GOLD;
  c.beginPath();
  c.ellipse(w * 0.15, cy, w * 0.02, h * 0.3, 0, 0, Math.PI * 2);
  c.fill();
  // the blade: curved, black with haki, a red edge
  glow(c, HAKI_RED, h * 0.25, () => {
    c.fillStyle = '#0A0606';
    c.beginPath();
    c.moveTo(w * 0.16, cy - h * 0.12);
    c.quadraticCurveTo(w * 0.6, cy - h * 0.2, w * 0.99, cy - h * 0.4);
    c.quadraticCurveTo(w * 0.62, cy + h * 0.06, w * 0.16, cy + h * 0.14);
    c.closePath();
    c.fill();
  });
  c.strokeStyle = '#FF5A50';
  c.lineWidth = h * 0.035;
  c.beginPath();
  c.moveTo(w * 0.17, cy + h * 0.13);
  c.quadraticCurveTo(w * 0.62, cy + h * 0.05, w * 0.98, cy - h * 0.38);
  c.stroke();
}

/** A gold coin, face-on: a disc with a rim and a stamped star. */
function drawCoin(c: CanvasRenderingContext2D, w: number, h: number): void {
  radial(c, w * 0.42, h * 0.4, w * 0.6, [
    [0, '#FFF0B0'],
    [0.5, '#E8B84A'],
    [1, '#9A6A18'],
  ]);
  c.globalCompositeOperation = 'destination-in';
  c.beginPath();
  c.arc(w / 2, h / 2, w * 0.48, 0, Math.PI * 2);
  c.fill();
  c.globalCompositeOperation = 'source-over';
  c.strokeStyle = '#8A5A10';
  c.lineWidth = w * 0.05;
  c.beginPath();
  c.arc(w / 2, h / 2, w * 0.38, 0, Math.PI * 2);
  c.stroke();
}

const kamusari: CinematicDef = {
  id: 'kamusari',
  title: 'KAMUSARI // HAKI DEL RE',
  subtitle: 'Gol D. Roger — il mio tesoro? Se lo volete… cercatelo!',
  owner: 'gol-d-roger',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const core = rest.position.clone();
    const disc = ctx.pedestalTop.clone();
    const camPos = new THREE.Vector3();

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    // S1: the scaffold against the white sky, and his grin
    const scaffold = plate(fx, (cc, w, h) => drawScaffold(cc, w, h), 6.4, 0.5, 'alpha', 1024);
    fx.add(scaffold.mesh);
    scaffold.mesh.position.copy(SCAFFOLD_AT);
    scaffold.mesh.renderOrder = -3;
    scaffold.mesh.visible = false;
    const grin = plate(fx, (cc, w, h) => drawGrin(cc, w, h), 0.14, 0.5, 'add', 128);
    fx.add(grin.mesh);
    // the King's mouth on the plate: (0.5, 0.72 − 0.19) of the canvas → world
    grin.mesh.position.set(SCAFFOLD_AT.x, SCAFFOLD_AT.y + (0.5 - (0.72 - 0.195)) * 3.2, SCAFFOLD_AT.z + 0.02);
    grin.mesh.renderOrder = -2;
    grin.mat.opacity = 0;
    grin.mesh.visible = false;

    // S2: the hats of the crowd
    const strawTex = canvasTex({ fx }, (cc, w, h) => drawStrawHat(cc, w, h), 128, 0.7);
    const triTex = canvasTex({ fx }, (cc, w, h) => drawTricorn(cc, w, h), 128, 0.7);
    const strawMat = spriteMat({ fx }, strawTex, { blend: 'alpha', opacity: 1 });
    const triMat = spriteMat({ fx }, triTex, { blend: 'alpha', opacity: 1 });
    const hatGeo = fx.track(new THREE.PlaneGeometry(0.8, 0.56));
    const hr = rng(1522);
    const hats = Array.from({ length: 22 }, (_, i) => {
      const m = fx.add(new THREE.Mesh(hatGeo, i % 3 === 0 ? triMat : strawMat));
      const side = i % 2 === 0 ? -1 : 1;
      const x0 = side * (2.2 + hr() * 5.2);
      const z0 = 1.4 + hr() * 1.6;
      m.userData.from = [x0, 0.4, z0];
      m.userData.to = [x0 * (0.6 + hr() * 0.3), 2.2 + hr() * 2.4, z0 - 0.6 - hr() * 1.6];
      m.userData.spin = [(hr() - 0.5) * 9, (hr() - 0.5) * 9, (hr() - 0.5) * 6];
      m.userData.delay = hr() * 0.22;
      m.scale.setScalar(0.9 + hr() * 0.5);
      m.renderOrder = 28;
      m.frustumCulled = false;
      m.visible = false;
      return m;
    });

    // S3: the Oro Jackson
    const ship = plate(fx, (cc, w, h) => drawShip(cc, w, h), 5.6, 0.5, 'alpha', 1024);
    fx.add(ship.mesh);
    ship.mesh.position.set(-4.6, SHIP_Y, -3.55);
    ship.mesh.renderOrder = -2;
    ship.mesh.visible = false;
    const sunset = plate(
      fx,
      (cc, w, h) =>
        radial(cc, w / 2, h * 0.55, w * 0.5, [
          [0, 'rgba(255,200,120,0.9)'],
          [0.3, 'rgba(230,90,50,0.55)'],
          [0.7, 'rgba(120,20,20,0.2)'],
          [1, 'rgba(60,0,0,0)'],
        ]),
      11,
      0.5,
      'add',
      256,
    );
    fx.add(sunset.mesh);
    sunset.mesh.position.set(0.6, 2.4, -3.8);
    sunset.mesh.renderOrder = -4;
    sunset.mesh.visible = false;

    // S4: Conqueror's Haki (three flicker frames of black lightning, facing the camera)
    const hakiGroup = fx.add(new THREE.Group());
    hakiGroup.position.set(0, 2.2, -2.2);
    hakiGroup.visible = false;
    const hakis = [11, 47, 93].map((seed) => {
      const p = plate(fx, (cc, w, h) => drawHaki(cc, w, h, seed), 9, 1, 'alpha', 1024);
      p.mesh.visible = false;
      p.mesh.renderOrder = 20;
      hakiGroup.add(p.mesh);
      return p;
    });

    // S5: Ace (hinged at the hilt, in a group that faces the camera)
    const swordRig = fx.add(new THREE.Group());
    swordRig.position.set(core.x + 0.1, core.y + 0.35, core.z + 0.75);
    swordRig.visible = false;
    const swordGeo = fx.track(new THREE.PlaneGeometry(2.0, 0.36));
    swordGeo.translate(1.0, 0, 0);
    const swordTex = canvasTex({ fx }, (cc, w, h) => drawSword(cc, w, h), 512, 0.18);
    const swordMat = spriteMat({ fx }, swordTex, { blend: 'alpha', opacity: 1 });
    const sword = new THREE.Mesh(swordGeo, swordMat);
    sword.renderOrder = 34;
    sword.frustumCulled = false;
    sword.rotation.z = 2.0;
    const swordPivot = new THREE.Group();
    swordPivot.position.set(-0.7, -0.5, 0);
    swordPivot.add(sword);
    swordRig.add(swordPivot);
    const slashHaki = plate(fx, (cc, w, h) => drawHaki(cc, w, h, 7), 4.2, 1, 'alpha', 1024);
    slashHaki.mesh.visible = false;
    slashHaki.mesh.renderOrder = 33;
    swordRig.add(slashHaki.mesh);

    // S6: the treasure — gold coins
    const coinTex = canvasTex({ fx }, (cc, w, h) => drawCoin(cc, w, h), 64, 1);
    const coinMat = spriteMat({ fx }, coinTex, { blend: 'alpha', opacity: 1 });
    const coinGeo = fx.track(new THREE.PlaneGeometry(0.16, 0.16));
    const cr = rng(4040);
    const coins = Array.from({ length: 34 }, () => {
      const m = fx.add(new THREE.Mesh(coinGeo, coinMat));
      m.userData.x = (cr() - 0.5) * 3.2;
      m.userData.z = core.z + 0.55 + (cr() - 0.5) * 1.0;
      m.userData.y0 = 2.0 + cr() * 1.0;
      m.userData.delay = cr() * 0.5;
      m.userData.spin = 4 + cr() * 8;
      m.renderOrder = 29;
      m.frustumCulled = false;
      m.visible = false;
      return m;
    });

    fx.onUpdate((dt) => {
      fx.camera.getWorldPosition(camPos);
      hakiGroup.lookAt(camPos);
      swordRig.lookAt(camPos);
      for (const m of coins) {
        if (m.visible) m.rotation.y += dt * (m.userData.spin as number);
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.66, key: 0.1, duration: 0.3 });
    c.caption(0.14, { speaker: 'Gol D. Roger', line: 'Il mio tesoro? Se lo volete, è vostro… cercatelo!', cps: 40, hold: 0.32 });

    // S1 — the scaffold, from below, against the white sky
    const sT: [number, number, number] = [SCAFFOLD_AT.x, SCAFFOLD_AT.y + 0.1, SCAFFOLD_AT.z];
    c.shot(T_SCAFFOLD, orbit({ target: sT, yaw: -6, pitch: -14, dist: 6.4, fov: 46 }), {
      to: orbit({ target: [sT[0], sT[1] + 0.15, sT[2]], yaw: -2, pitch: -10, dist: 5.2, fov: 44 }),
      hold: T_ERA,
      roll: -0.03,
      rollTo: 0,
    });
    tl.set([scaffold.mesh, grin.mesh], { visible: true }, T_SCAFFOLD);
    tl.fromTo(scaffold.mat, { opacity: 0 }, { opacity: 1, duration: 0.3, immediateRender: false }, T_SCAFFOLD + 0.02);
    tl.call(() => {
      fx.light([SCAFFOLD_AT.x, SCAFFOLD_AT.y + 0.6, SCAFFOLD_AT.z + 1.4], { color: SKY, intensity: 6, distance: 6, duration: 1.0, attack: 0.25 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 0.7 });
      fx.sfx('match_showdown_intro', { volume: 0.25, rate: 0.9 });
      // dust in the sunlight
      fx.burst({ count: 40, at: [SCAFFOLD_AT.x, SCAFFOLD_AT.y, SCAFFOLD_AT.z + 1.0], spread: [3, 1.4, 0.6], velocity: { dir: [1, 0.2, 0], cone: 1, speed: [0.05, 0.15] }, life: [1.0, 1.2], size: [0.01, 0.02], color: [GOLD_HOT, SKY], shape: 'dot', intensity: 1.4 });
    }, [], T_SCAFFOLD);
    // the spears flash; he grins
    tl.fromTo(grin.mat, { opacity: 0 }, { opacity: 1, duration: 0.08, immediateRender: false }, T_GRIN);
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 0.3, rate: 1.4 });
      fx.sfx('ui_click', { volume: 0.4, rate: 0.7, delay: 0.05 });
      const tip = new THREE.Vector3(SCAFFOLD_AT.x, SCAFFOLD_AT.y + (0.5 - 0.24) * 3.2, SCAFFOLD_AT.z + 0.05);
      fx.burst({ count: 1, at: tip, life: 0.28, size: 0.3, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 4, spin: 2 });
    }, [], T_GRIN);

    // S2 — THE GREAT PIRATE ERA: the crowd throws its hats in the air
    c.shot(T_ERA, orbit({ target: [0, 1.6, 0.4], yaw: 8, pitch: 30, dist: 11, fov: 50 }), {
      to: orbit({ target: [0, 2.0, 0.2], yaw: -2, pitch: 24, dist: 10.2, fov: 50 }),
      hold: T_SHIP - T_ERA,
      roll: 0.04,
      rollTo: 0,
    });
    tl.set([scaffold.mesh, grin.mesh], { visible: false }, T_ERA);
    c.lightsUp(T_ERA, { ambience: 0.3, exposure: 0.95, key: 0.6, duration: 0.1 });
    tl.set(hats, { visible: true }, T_HATS);
    for (const m of hats) {
      const [fx0, fy0, fz0] = m.userData.from as number[];
      const [tx, ty, tz] = m.userData.to as number[];
      const [sx, sy, sz] = m.userData.spin as number[];
      const d = T_HATS + (m.userData.delay as number);
      tl.fromTo(m.position, { x: fx0, y: fy0, z: fz0 }, { x: tx, z: tz, duration: 0.9, ease: 'none', immediateRender: true }, d);
      tl.fromTo(m.position, { y: fy0 }, { y: ty, duration: 0.5, ease: 'power2.out', immediateRender: false }, d);
      tl.to(m.position, { y: ty - 1.2, duration: 0.4, ease: 'power1.in' }, d + 0.5);
      tl.fromTo(m.rotation, { x: 0, y: 0, z: 0 }, { x: sx, y: sy, z: sz, duration: 0.9, ease: 'none', immediateRender: false }, d);
    }
    tl.set(hats, { visible: false }, T_SHIP);
    c.stamp(T_HATS + 0.1, { text: '大海賊時代', font: 'cjk', x: 0.5, y: 0.42, size: 0.13, color: GOLD_HOT, enter: 'slam', hold: 0.42, out: 0.12 });
    c.stamp(T_HATS + 0.2, { text: 'LA GRANDE ERA DEI PIRATI', font: 'mono', x: 0.5, y: 0.83, size: 0.032, color: '#F4EEE4', enter: 'wipe', hold: 0.4, out: 0.1, letterSpacing: '0.5em' });
    tl.call(() => {
      fx.sfx('match_victory', { volume: 0.3, rate: 0.9 });
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.8 });
      fx.sfx('round_win', { volume: 0.25, rate: 0.7, delay: 0.12 });
      fx.flash(GOLD_HOT, 0.12, 0.2);
      fx.light([0, 2.4, 1.2], { color: GOLD, intensity: 10, distance: 12, duration: 0.8 });
      // confetti of the crowd's roar
      for (const s of [-1, 1]) fx.burst({ count: 60, at: [s * 4.6, 0.6, 2.0], spread: [2.4, 0.2, 0.6], velocity: { dir: [-s * 0.3, 1, -0.3], cone: 0.5, speed: [2, 4] }, life: [0.8, 1.1], size: [0.02, 0.04], color: [GOLD_HOT, RED, '#F4EEE4'], shape: 'square', spin: [-6, 6], gravity: 2.4, drag: 0.6, intensity: 1.8 });
      for (const s of ctx.tableSlabs) fx.jolt(s.group, { height: 0.05, tilt: 0.05, duration: 0.4, delay: Math.random() * 0.2 });
    }, [], T_HATS);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — THE ORO JACKSON sails through the red-gold haze
    c.shot(T_SHIP, orbit({ target: [0, 2.3, -3.0], yaw: 12, pitch: -6, dist: 6.6, fov: 46 }), {
      to: orbit({ target: [0.4, 2.35, -3.0], yaw: 6, pitch: -4, dist: 6.0, fov: 44 }),
      hold: T_HAKI - T_SHIP,
      roll: 0.02,
      rollTo: 0,
    });
    c.blackout(T_SHIP, { ambience: 0.05, exposure: 0.7, key: 0.1, duration: 0.2 });
    tl.set([ship.mesh, sunset.mesh], { visible: true }, T_SHIP);
    tl.fromTo(sunset.mat, { opacity: 0 }, { opacity: 0.9, duration: 0.3, immediateRender: false }, T_SHIP);
    tl.fromTo(ship.mat, { opacity: 0 }, { opacity: 1, duration: 0.2, immediateRender: false }, T_SHIP);
    tl.fromTo(ship.mesh.position, { x: -4.4 }, { x: 0.8, duration: T_HAKI - T_SHIP + 0.1, ease: 'power1.out', immediateRender: false }, T_SHIP);
    tl.fromTo(ship.mesh.rotation, { z: -0.03 }, { z: 0.03, duration: 0.38, yoyo: true, repeat: 1, ease: 'sine.inOut', immediateRender: false }, T_SHIP);
    c.stamp(T_SHIP + 0.14, { text: 'ORO JACKSON', font: 'mono', x: 0.5, y: 0.83, size: 0.034, color: GOLD_HOT, enter: 'wipe', hold: 0.42, out: 0.1, letterSpacing: '0.8em' });
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.3, rate: 0.6 });
      fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.5 });
      fx.haze('#5A1410', 1.2, 0.5);
      fx.light([1.0, 2.6, -3.0], { color: '#FF9A50', intensity: 8, distance: 8, duration: 0.9, attack: 0.2 });
      // the sea mist under her keel
      fx.stream({ rate: 50, duration: 0.7, count: 0, at: [-0.5, SHIP_Y - 1.4, -3.3], spread: [5, 0.2, 0.3], velocity: { dir: [1, 0.2, 0], cone: 0.3, speed: [0.3, 0.8] }, life: [0.7, 1.0], size: [0.5, 0.9], endScale: 1.6, color: ['#3A1A14', '#5A2A20'], shape: 'smoke', blend: 'alpha', intensity: 1 });
    }, [], T_SHIP);

    // S4 — CONQUEROR'S HAKI: Roger in the haze; black lightning bursts across the frame
    c.shot(T_HAKI, orbit({ target: [0, 2.9, -2.6], yaw: -6, pitch: -6, dist: 7.6, fov: 48 }), {
      to: orbit({ target: [0, 3.0, -2.6], yaw: -1, pitch: -4, dist: 6.4, fov: 46 }),
      hold: T_KAMUSARI - T_HAKI,
      roll: -0.04,
      rollTo: 0,
      ease: 'power1.inOut',
    });
    tl.to(ship.mat, { opacity: 0, duration: 0.14 }, T_HAKI);
    tl.set(ship.mesh, { visible: false }, T_HAKI + 0.16);
    tl.to(sunset.mat, { opacity: 0.45, duration: 0.2 }, T_HAKI);
    const app = c.apparition(T_HAKI, {
      look: 'duotone',
      colorA: '#1C0608',
      colorB: '#F6E0B0',
      at: [0, 3.0, -3.62],
      height: 5.0,
      from: 'up',
      in: 0.36,
      hold: 0.5,
      out: 0.14,
      intensity: 1.1,
    });
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.6 });
      fx.light([0, 3.2, -2.8], { color: RED, intensity: 8, distance: 9, duration: 1.0, attack: 0.25 });
    }, [], T_HAKI);
    // the burst: three flicker frames of black lightning, the room thrown by the will of the King
    tl.set(hakiGroup, { visible: true }, T_HAKI_BURST);
    const flick = [0, 1, 2, 0, 1, 2, 1];
    flick.forEach((k, i) => {
      const t = T_HAKI_BURST + i * 0.05;
      hakis.forEach((h, j) => tl.set(h.mesh, { visible: j === k }, t));
    });
    tl.fromTo(hakiGroup.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1.1, y: 1.1, z: 1.1, duration: 0.18, ease: 'expo.out', immediateRender: false }, T_HAKI_BURST);
    tl.to(hakis.map((h) => h.mat), { opacity: 0, duration: 0.14 }, T_HAKI_BURST + 0.3);
    tl.set(hakiGroup, { visible: false }, T_HAKI_BURST + 0.46);
    c.tableQuake(T_HAKI_BURST, { height: 0.2, tilt: 0.16, duration: 0.55, stagger: 0.015 });
    tl.call(() => {
      fx.sfx('mythic_thunder', { volume: 0.6, rate: 0.85 });
      fx.sfx('clash_hit', { volume: 0.4, rate: 0.6 });
      fx.flash('#FFD0C0', 0.07, 0.1);
      fx.edgeGlow(HAKI_RED, 0.5, 0.05);
      fx.shock([0, 2.2, -2.2], { strength: 0.06, duration: 0.5, radius: 1.4 });
      fx.shockwave([0, 2.2, -2.2], { color: HAKI_RED, radius: 6, duration: 0.5, facing: 'camera', intensity: 2.2, thickness: 0.04 });
      fx.light([0, 2.4, -2.0], { color: HAKI_RED, intensity: 12, distance: 12, duration: 0.5 });
      fx.shake(0.45);
      fx.hitStop(0.05, 0.06);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + 0.4;
        fx.bolt([0, 2.2, -2.2], [Math.cos(a) * 3.4, 2.2 + Math.sin(a) * 2.2, -2.0], { color: HAKI_RED, segments: 8, jitter: 0.3, branches: 2, duration: 0.24, width: 0.04, intensity: 3, delay: i * 0.03 });
      }
    }, [], T_HAKI_BURST);
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.22,
      from: 'right',
      y: 0.66,
      height: 0.22,
      window: 0.42,
      windowX: 0.58,
      label: '覇王色',
      labelFont: 'cjk',
      sublabel: 'haoshoku · haki del re conquistatore',
      colorA: '#1C0608',
      colorB: GOLD,
      in: 0.1,
      hold: 0.34,
      out: 0.1,
      seed: 5,
    });
    void band;
    c.ramp(T_CUTIN + 0.16, 0.35, { in: 0.05, hold: 0.2, out: 0.12 });

    // S5 — KAMUSARI: Ace coated in black, one diagonal cut that splits the vault
    c.shot(T_KAMUSARI, orbit({ target: [core.x, core.y + 0.2, core.z + 0.3], yaw: 34, pitch: 2, dist: 4.4, fov: 46 }), {
      to: orbit({ target: [core.x, core.y + 0.2, core.z + 0.3], yaw: 26, pitch: 0, dist: 3.8, fov: 46 }),
      hold: T_HERO_CUT - T_KAMUSARI,
      roll: 0.06,
      rollTo: -0.02,
    });
    tl.to(app.reveal, { value: 0, duration: 0.12, ease: 'power2.in' }, T_KAMUSARI);
    tl.to(sunset.mat, { opacity: 0, duration: 0.2 }, T_KAMUSARI);
    tl.set(sunset.mesh, { visible: false }, T_KAMUSARI + 0.22);
    tl.set(swordRig, { visible: true }, T_KAMUSARI);
    tl.fromTo(swordMat, { opacity: 0 }, { opacity: 1, duration: 0.12, immediateRender: false }, T_KAMUSARI);
    // the wind-up: the blade raised high, trembling with haki
    tl.fromTo(sword.rotation, { z: 2.0 }, { z: 2.25, duration: T_SWING - T_KAMUSARI, ease: 'power2.out', immediateRender: false }, T_KAMUSARI);
    c.stamp(T_KAMUSARI + 0.06, { text: '神避', font: 'cjk', x: 0.76, y: 0.62, size: 0.2, color: '#F4EEE4', enter: 'slam', hold: 0.32, out: 0.1 });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_sword_draw', { volume: 0.7, rate: 0.9 });
      fx.sfx('vfx_lightning', { volume: 0.3, rate: 0.8 });
      fx.light([core.x, core.y + 1.2, core.z + 0.8], { color: HAKI_RED, intensity: 6, distance: 4, duration: 0.4, attack: 0.1 });
    }, [], T_KAMUSARI);
    c.focusLines(T_KAMUSARI + 0.08, { color: '#0A0606', density: 1.2, opacity: 0.6, in: 0.08, hold: 0.2, out: 0.1, blend: 'normal' });
    // the cut
    tl.to(sword.rotation, { z: -1.1, duration: 0.09, ease: 'power4.in' }, T_SWING);
    tl.set(slashHaki.mesh, { visible: true }, T_SWING + 0.08);
    tl.fromTo(slashHaki.mesh.scale, { x: 0.3, y: 0.3 }, { x: 1.1, y: 1.1, duration: 0.14, ease: 'expo.out', immediateRender: false }, T_SWING + 0.08);
    tl.to(slashHaki.mat, { opacity: 0, duration: 0.16 }, T_SWING + 0.22);
    tl.set(slashHaki.mesh, { visible: false }, T_SWING + 0.4);
    tl.to(swordMat, { opacity: 0, duration: 0.12 }, T_SWING + 0.18);
    tl.set(swordRig, { visible: false }, T_SWING + 0.32);
    c.ramp(T_SWING + 0.08, 0.3, { in: 0.03, hold: 0.1, out: 0.1 });
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 0.75, rate: 0.7 });
      fx.sfx('mythic_explosion', { volume: 0.45, rate: 0.8, delay: 0.03 });
      fx.slash([core.x, core.y + 0.15, core.z + 0.5], { color: RED_HOT, angle: -0.85, length: 7.5, width: 0.16, duration: 0.42, intensity: 5, facing: 'camera' });
      fx.slash([core.x, core.y + 0.15, core.z + 0.5], { color: GOLD_HOT, angle: -0.85, length: 6.5, width: 0.05, duration: 0.3, intensity: 6, facing: 'camera' });
      fx.flash('#FFE0D0', 0.08, 0.12);
      fx.edgeGlow(HAKI_RED, 0.5, 0.06);
      fx.shake(0.55);
      fx.hitStop(0.06, 0.05);
      fx.light([core.x, core.y, core.z + 0.6], { color: RED_HOT, intensity: 24, distance: 10, duration: 0.5 });
      fx.bolt([core.x - 1.6, core.y + 1.6, core.z + 0.5], [core.x + 1.6, core.y - 1.1, core.z + 0.5], { color: HAKI_RED, segments: 10, jitter: 0.2, branches: 3, duration: 0.26, width: 0.035, intensity: 3 });
      fx.crack([disc.x, disc.y + 0.01, disc.z], { color: RED_HOT, radius: 1.2, duration: 1.2, intensity: 4 });
      fx.burst({ count: 120, at: [core.x, core.y, core.z + 0.5], spread: 0.3, velocity: { dir: [1, -0.7, 0], cone: 0.8, speed: [2, 5] }, life: [0.3, 0.6], size: [0.015, 0.035], color: [RED_HOT, GOLD_HOT], shape: 'spark', stretch: 3, intensity: 3, drag: 1 });
    }, [], T_SWING + 0.08);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // the slab stands where the cut fell
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { offset: [0.5, 0.6, 0.2], scale: 0.4, rot: [0, -0.4, -0.5], duration: 0.4, ease: 'power3.out' });
    c.lightsUp(T_FORM, { ambience: 0.24, exposure: 0.92, key: 1.05, duration: 0.4 });
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.55, rate: 0.8 });
      fx.shockwave([disc.x, disc.y + 0.02, disc.z], { color: GOLD, radius: 3.4, duration: 0.6, facing: 'y', intensity: 2.2 });
      fx.light(core, { color: GOLD_HOT, intensity: 12, duration: 0.5 });
      fx.key({ color: '#FFE8C8', angle: 0.24, duration: 0.4 });
      fx.haze('#140806', 1.0, 0.5);
    }, [], T_FORM);
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.2, pitch: -12, yaw: -10, fov: 48 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -7, yaw: -3, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.14,
      roll: -0.04,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.stamp(T_FORM - 0.02, { text: 'WAHAHAHA!', font: 'display', x: 0.3, y: 0.74, size: 0.09, rotate: -6, color: GOLD_HOT, enter: 'pop', hold: 0.16, out: 0.06 });
    c.move(T_HERO + 0.18, SHOT.mythic(), T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    c.heroFrame(T_HERO, { color: '#F0B860', flareColor: '#FFEBC0', flash: 0.06 });
    // the treasure: gold coins rain through the key light
    tl.set(coins, { visible: true }, T_HERO);
    for (const m of coins) {
      const d = T_HERO + (m.userData.delay as number);
      tl.fromTo(m.position, { x: m.userData.x as number, y: m.userData.y0 as number, z: m.userData.z as number }, { y: 0.32, duration: 0.95, ease: 'power1.in', immediateRender: true }, d);
    }
    tl.set(coins, { visible: false }, T_SETTLE);
    tl.call(() => {
      fx.sfx('mythic_coin', { volume: 0.4, rate: 1.0 });
      fx.sfx('mythic_coin', { volume: 0.3, rate: 1.25, delay: 0.25 });
      fx.sfx('mythic_coin', { volume: 0.25, rate: 0.9, delay: 0.5 });
    }, [], T_HERO + 0.2);

    // his eyes glint gold on the slab
    const ep = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, ep);
        fx.burst({ count: 1, at: ep, life: 0.28, size: 0.08, endScale: 0.2, color: '#FFFFFF', shape: 'star', intensity: 4.5, spin: 2 });
        fx.burst({ count: 1, at: ep, life: 0.22, size: 0.05, endScale: 2.2, color: GOLD, shape: 'ring', intensity: 2 });
      }
      fx.light(ep, { color: GOLD, intensity: 4, distance: 2.5, duration: 0.3 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 1.0 });
      ctx.slab.pulse(3, 0.6);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default kamusari;
