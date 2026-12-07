import * as THREE from 'three/webgpu';
import { RARITY, type Rarity } from '../config/rarity';

/**
 * Canvas-driven editorial textures: slab plaques with guilloché security patterns,
 * precision stat footers, archive backplate seals, slot engravings, pedestal astrolabe
 * emblem and the emergency monogram portrait.
 */

export const FONT_DISPLAY = "'Syne', 'Oswald', sans-serif";
export const FONT_COND = "'Oswald', 'Syne', sans-serif";
export const FONT_MONO = "'JetBrains Mono', ui-monospace, monospace";

let fontsReady: Promise<void> | null = null;
let cachedBackplate: THREE.CanvasTexture | null = null;

/** Wait for the bundled webfonts so canvas text never falls back to system fonts. */
export function ensureFonts(): Promise<void> {
  if (fontsReady) return fontsReady;
  const specs = [
    "800 64px 'Syne'",
    "700 64px 'Syne'",
    "600 64px 'Oswald'",
    "500 64px 'Oswald'",
    "400 32px 'JetBrains Mono'",
    "700 32px 'JetBrains Mono'",
  ];
  fontsReady = Promise.all(specs.map((s) => document.fonts.load(s).catch(() => [])))
    .then(() => document.fonts.ready)
    .then(() => undefined);
  return fontsReady;
}

function makeCanvas(w: number, h: number, readback = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  // canvases we getImageData() from stay CPU-side: no GPU flush + readback stall in the middle of a reveal
  const ctx = c.getContext('2d', readback ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

export function toTexture(canvas: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Fit a single line of text into maxWidth by shrinking the font size (sets `ctx.font`, returns the size). */
export function fitFont(
  ctx: CanvasRenderingContext2D,
  text: string,
  weight: string,
  family: string,
  maxSize: number,
  minSize: number,
  maxWidth: number,
): number {
  let size = maxSize;
  while (size > minSize) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  ctx.font = `${weight} ${size}px ${family}`;
  return size;
}

function paperNoise(ctx: CanvasRenderingContext2D, w: number, h: number, amount = 10): void {
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] = Math.max(0, Math.min(255, d[i]! + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1]! + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2]! + n));
  }
  ctx.putImageData(img, 0, 0);
}

function barcode(ctx: CanvasRenderingContext2D, seed: string, x: number, y: number, w: number, h: number): void {
  let s = 0;
  for (let i = 0; i < seed.length; i++) s = (s * 31 + seed.charCodeAt(i)) >>> 0;
  let cx = x;
  while (cx < x + w) {
    s = (s * 1664525 + 1013904223) >>> 0;
    const bw = 1 + (s % 4);
    s = (s * 1664525 + 1013904223) >>> 0;
    if (s % 3 !== 0) ctx.fillRect(cx, y, Math.min(bw, x + w - cx), h);
    cx += bw + 1 + (s % 2);
  }
}

/** Faint Swiss certificate guilloché waves behind the plaque typography. */
function drawGuilloche(ctx: CanvasRenderingContext2D, x0: number, y0: number, w: number, h: number, stroke: string): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 1;
  for (let k = -4; k <= 8; k++) {
    ctx.beginPath();
    const baseY = y0 + (k / 5) * h;
    for (let x = x0; x <= x0 + w; x += 8) {
      const u = (x - x0) / w;
      const y = baseY + Math.sin(u * Math.PI * 3.5 + k * 0.65) * 22;
      if (x === x0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export interface PlaqueSpec {
  id: string;
  name: string;
  series: string;
  rarity: Rarity;
  serial: number;
  medium?: string;
}

/** PSA-style top plaque printed on archive paper with guilloché security waves. 1024×300 (≈ 0.88 × 0.26 world units). */
export function plaqueTexture(spec: PlaqueSpec): THREE.CanvasTexture {
  const W = 1024;
  const H = 300;
  const [c, ctx] = makeCanvas(W, H, true);
  const meta = RARITY[spec.rarity];
  const mythic = spec.rarity === 'mythic';

  // paper base + subtle warm tonal gradient
  const bg = ctx.createLinearGradient(0, 0, W, H);
  if (mythic) {
    bg.addColorStop(0, '#191611');
    bg.addColorStop(0.55, '#13110D');
    bg.addColorStop(1, '#1B1710');
  } else {
    bg.addColorStop(0, '#F5F0E7');
    bg.addColorStop(0.6, '#F1ECE2');
    bg.addColorStop(1, '#E8E1D4');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  paperNoise(ctx, W, H, mythic ? 6 : 10);

  const ink = mythic ? '#E6B84C' : '#121214';
  const inkDim = mythic ? 'rgba(230,184,76,0.64)' : 'rgba(18,18,20,0.58)';
  const inkFaint = mythic ? 'rgba(230,184,76,0.08)' : 'rgba(18,18,20,0.055)';

  const rightColX = W - 300;
  drawGuilloche(ctx, 26, 26, rightColX - 28, H - 52, inkFaint);

  // frame hairlines + corner crop ticks
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  // Grade column subtle tint + divider
  ctx.fillStyle = mythic ? 'rgba(230,184,76,0.05)' : 'rgba(18,18,20,0.03)';
  ctx.fillRect(rightColX, 25, W - 25 - rightColX, H - 50);
  ctx.beginPath();
  ctx.moveTo(rightColX, 24);
  ctx.lineTo(rightColX, H - 24);
  ctx.stroke();

  // header
  ctx.fillStyle = inkDim;
  ctx.font = `700 21px ${FONT_MONO}`;
  ctx.textBaseline = 'top';
  const serial = String(spec.serial).padStart(4, '0');
  ctx.fillText(`VERSUS // ARCHIVE   №${serial}   ${(spec.medium ?? '').toUpperCase()}`, 46, 40);

  // subtle horizontal rule below header
  ctx.strokeStyle = mythic ? 'rgba(230,184,76,0.22)' : 'rgba(18,18,20,0.14)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(46, 72);
  ctx.lineTo(rightColX - 26, 72);
  ctx.stroke();

  // name
  ctx.fillStyle = ink;
  const name = spec.name.toUpperCase();
  const size = fitFont(ctx, name, '800', FONT_DISPLAY, 90, 40, rightColX - 80);
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(name, 44, 96 + size * 0.85);

  // series
  ctx.fillStyle = inkDim;
  fitFont(ctx, spec.series.toUpperCase(), '400', FONT_MONO, 25, 16, rightColX - 80);
  ctx.fillText(spec.series.toUpperCase(), 46, H - 46);

  // rarity badge
  ctx.fillStyle = meta.accent;
  if (spec.rarity === 'epic') {
    const g = ctx.createLinearGradient(rightColX + 24, 0, rightColX + 276, 0);
    g.addColorStop(0, '#4FA89A');
    g.addColorStop(0.5, '#C7A6E8');
    g.addColorStop(1, '#E8C87A');
    ctx.fillStyle = g;
  } else if (spec.rarity === 'mythic') {
    const g = ctx.createLinearGradient(rightColX + 24, 40, rightColX + 276, 98);
    g.addColorStop(0, '#D4A138');
    g.addColorStop(0.5, '#F5CF70');
    g.addColorStop(1, '#C9952C');
    ctx.fillStyle = g;
  }
  ctx.fillRect(rightColX + 24, 38, 252, 56);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(rightColX + 24, 38, 252, 56);

  ctx.fillStyle = mythic ? '#0A0907' : '#F7F3EC';
  ctx.font = `700 29px ${FONT_MONO}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(meta.label, rightColX + 150, 67);

  // grade + flanking rules
  ctx.fillStyle = ink;
  ctx.font = `600 62px ${FONT_COND}`;
  ctx.fillText(meta.grade, rightColX + 150, 148);
  ctx.strokeStyle = mythic ? 'rgba(230,184,76,0.28)' : 'rgba(18,18,20,0.2)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(rightColX + 24, 188);
  ctx.lineTo(rightColX + 276, 188);
  ctx.stroke();
  ctx.textAlign = 'left';

  // barcode
  ctx.fillStyle = ink;
  barcode(ctx, spec.id, rightColX + 34, 200, 232, 44);
  ctx.textBaseline = 'alphabetic';

  return toTexture(c);
}

export interface FooterSpec {
  stats: Record<string, number>;
  keys: readonly string[];
  accent: string;
}

/** Dark precision stat strip printed under the portrait: 7 calibrated cells & micro-bars. 1024×120. */
export function footerTexture(spec: FooterSpec): THREE.CanvasTexture {
  const W = 1024;
  const H = 120;
  const [c, ctx] = makeCanvas(W, H);
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#14161B');
  bg.addColorStop(0.5, '#0D0E12');
  bg.addColorStop(1, '#121318');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  // Top & bottom metallic hairline borders
  ctx.fillStyle = 'rgba(242,237,228,0.22)';
  ctx.fillRect(0, 0, W, 2);
  ctx.fillStyle = 'rgba(242,237,228,0.12)';
  ctx.fillRect(0, H - 2, W, 2);

  const n = spec.keys.length;
  const cellW = W / n;
  for (let i = 0; i < n; i++) {
    const key = spec.keys[i]!;
    const v = Math.max(0, Math.min(100, spec.stats[key] ?? 0));
    const x = i * cellW;
    if (i > 0) {
      ctx.fillStyle = 'rgba(242,237,228,0.18)';
      ctx.fillRect(x, 12, 2, H - 24);
    }
    const peak = v >= 90;
    ctx.fillStyle = peak ? 'rgba(230,184,76,0.9)' : 'rgba(242,237,228,0.62)';
    ctx.font = `700 21px ${FONT_MONO}`;
    ctx.textBaseline = 'top';
    ctx.fillText(key.toUpperCase(), x + 14, 12);

    ctx.fillStyle = peak ? '#FFEAB3' : '#F2EDE4';
    ctx.font = `600 44px ${FONT_COND}`;
    ctx.fillText(String(v), x + 14, 37);

    // Calibrated gauge bar + quarter ticks
    const bx = x + 14;
    const bw = cellW - 28;
    const by = H - 20;
    ctx.fillStyle = 'rgba(242,237,228,0.13)';
    ctx.fillRect(bx, by, bw, 7);
    for (const q of [0.25, 0.5, 0.75]) {
      ctx.fillStyle = 'rgba(242,237,228,0.22)';
      ctx.fillRect(bx + bw * q, by - 3, 1.5, 3);
    }
    const fillW = (bw * v) / 100;
    ctx.fillStyle = peak ? '#E6B84C' : spec.accent;
    ctx.fillRect(bx, by, fillW, 7);
    if (fillW > 3) {
      ctx.fillStyle = peak ? '#FFF6D6' : 'rgba(255,255,255,0.65)';
      ctx.fillRect(bx + fillW - 2.5, by, 2.5, 7);
    }
  }
  return toTexture(c);
}

/**
 * Shared engraved backplate texture for the reverse side of every 3D Monolith Slab (built once, cached).
 * Gives flips, reroll ejections, spins and low-angle shots an authentic museum-vault industrial back!
 */
export function backplateTexture(): THREE.CanvasTexture {
  if (cachedBackplate) return cachedBackplate;
  const W = 768;
  const H = 1280;
  const [c, ctx] = makeCanvas(W, H);

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#16171C');
  bg.addColorStop(0.5, '#101115');
  bg.addColorStop(1, '#15161B');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const gold = 'rgba(202,171,116,0.72)';
  const goldDim = 'rgba(202,171,116,0.28)';
  const goldFaint = 'rgba(202,171,116,0.11)';

  // Outer stepped architectural border
  ctx.strokeStyle = gold;
  ctx.lineWidth = 4;
  ctx.strokeRect(28, 28, W - 56, H - 56);
  ctx.strokeStyle = goldDim;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(42, 42, W - 84, H - 84);

  // Diagonal micro-grid lines in recessed field
  ctx.save();
  ctx.beginPath();
  ctx.rect(48, 48, W - 96, H - 96);
  ctx.clip();
  ctx.strokeStyle = goldFaint;
  ctx.lineWidth = 1;
  for (let d = -H; d < W + H; d += 44) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d - H * 0.5, H);
    ctx.stroke();
  }
  ctx.restore();

  // 4 corner magnetic docking contact pads
  for (const [cx, cy] of [
    [92, 92],
    [W - 92, 92],
    [92, H - 92],
    [W - 92, H - 92],
  ] as const) {
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = goldDim;
    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.fill();
  }

  // Central astrolabe seal
  const cx = W / 2;
  const cy = H / 2 - 20;
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 236, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = goldDim;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 196, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 134, 0, Math.PI * 2);
  ctx.stroke();

  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 6 === 0;
    const r0 = major ? 208 : 220;
    ctx.strokeStyle = major ? gold : goldDim;
    ctx.lineWidth = major ? 2.5 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * 232, cy + Math.sin(a) * 232);
    ctx.stroke();
  }

  // Crosshair axes
  ctx.strokeStyle = goldDim;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(cx - 280, cy);
  ctx.lineTo(cx - 144, cy);
  ctx.moveTo(cx + 144, cy);
  ctx.lineTo(cx + 280, cy);
  ctx.moveTo(cx, cy - 340);
  ctx.lineTo(cx, cy - 246);
  ctx.moveTo(cx, cy + 246);
  ctx.lineTo(cx, cy + 340);
  ctx.stroke();

  // Central typography
  ctx.fillStyle = 'rgba(242,237,228,0.88)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 72px ${FONT_DISPLAY}`;
  ctx.fillText('VERSUS', cx, cy - 24);
  ctx.fillStyle = gold;
  ctx.font = `700 26px ${FONT_MONO}`;
  ctx.fillText('// A R C H I V E', cx, cy + 34);

  // Header & Footer inscriptions
  ctx.fillStyle = goldDim;
  ctx.font = `700 20px ${FONT_MONO}`;
  ctx.fillText('CAVEAU 07 · TECA MONOLITICA SIGILLATA', cx, 190);
  ctx.fillText('ARCHIVIO COMPARATIVO MULTIVERSALE · STD-PSA/VA', cx, H - 180);

  cachedBackplate = toTexture(c);
  return cachedBackplate;
}

/** Engraved travertine caption for a slot (dark incision + light lip). Transparent bg. */
export function engravingTexture(index: string, code: string, label: string): THREE.CanvasTexture {
  const W = 512;
  const H = 96;
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  const draw = (dx: number, dy: number, col: string) => {
    ctx.fillStyle = col;
    ctx.textBaseline = 'middle';
    ctx.font = `600 58px ${FONT_COND}`;
    ctx.fillText(index, 14 + dx, 50 + dy);
    ctx.font = `700 30px ${FONT_MONO}`;
    ctx.fillText(code, 112 + dx, 36 + dy);
    ctx.font = `400 20px ${FONT_MONO}`;
    ctx.fillText(label, 112 + dx, 70 + dy);
  };
  draw(0, 2, 'rgba(255,250,240,0.58)');
  draw(0, 0, 'rgba(44,36,26,0.94)');
  return toTexture(c);
}

/** Pedestal engraving: circular legend, vernier ticks, compass rose and crosshair. 1024² transparent. */
export function pedestalEmblemTexture(): THREE.CanvasTexture {
  const S = 1024;
  const [c, ctx] = makeCanvas(S, S);
  const cx = S / 2;
  const cy = S / 2;
  ctx.clearRect(0, 0, S, S);

  const drawPass = (dy: number, col: string, faintCol: string) => {
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy + dy, 480, 0, Math.PI * 2);
    ctx.stroke();
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(cx, cy + dy, 372, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = faintCol;
    ctx.beginPath();
    ctx.arc(cx, cy + dy, 250, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + dy, 136, 0, Math.PI * 2);
    ctx.stroke();

    // outer vernier ticks
    ctx.strokeStyle = col;
    for (let i = 0; i < 120; i++) {
      const a = (i / 120) * Math.PI * 2;
      const long = i % 10 === 0;
      const mid = i % 5 === 0;
      const r0 = long ? 438 : mid ? 450 : 460;
      ctx.lineWidth = long ? 3 : mid ? 2 : 1.4;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + dy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * 476, cy + dy + Math.sin(a) * 476);
      ctx.stroke();
    }

    // inner degree ticks
    ctx.strokeStyle = faintCol;
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const major = i % 6 === 0;
      ctx.lineWidth = major ? 2 : 1;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (major ? 232 : 240), cy + dy + Math.sin(a) * (major ? 232 : 240));
      ctx.lineTo(cx + Math.cos(a) * 250, cy + dy + Math.sin(a) * 250);
      ctx.stroke();
    }

    // circular legend
    const legend = 'VERSUS // ARCHIVE — DRAFT COMPARATIVO MULTIVERSALE — CAVEAU 07 — ';
    ctx.font = `700 34px ${FONT_MONO}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const chars = legend.split('');
    for (let i = 0; i < chars.length; i++) {
      const a = (i / chars.length) * Math.PI * 2 - Math.PI / 2;
      ctx.save();
      ctx.translate(cx + Math.cos(a) * 408, cy + dy + Math.sin(a) * 408);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillText(chars[i]!, 0, 0);
      ctx.restore();
    }

    // crosshair + diagonal ticks
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 340, cy + dy);
    ctx.lineTo(cx - 56, cy + dy);
    ctx.moveTo(cx + 56, cy + dy);
    ctx.lineTo(cx + 340, cy + dy);
    ctx.moveTo(cx, cy + dy - 340);
    ctx.lineTo(cx, cy + dy - 56);
    ctx.moveTo(cx, cy + dy + 56);
    ctx.lineTo(cx, cy + dy + 340);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy + dy, 38, 0, Math.PI * 2);
    ctx.stroke();
  };

  drawPass(2, 'rgba(255,250,240,0.48)', 'rgba(255,250,240,0.28)');
  drawPass(0, 'rgba(38,32,24,0.92)', 'rgba(38,32,24,0.45)');
  return toTexture(c);
}

export interface MonogramSpec {
  name: string;
  primary: string;
  secondary: string;
}

/** Emergency portrait (only if a local portrait file fails to decode at runtime). */
export function monogramPortrait(spec: MonogramSpec): THREE.CanvasTexture {
  const W = 512;
  const H = 640;
  const [c, ctx] = makeCanvas(W, H);
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, spec.primary);
  g.addColorStop(1, spec.secondary);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  for (let y = 0; y < H; y += 14) {
    for (let x = (y / 14) % 2 ? 7 : 0; x < W; x += 14) {
      const r = 1 + 4 * (y / H);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const initials = spec.name
    .split(/\s+/)
    .map((w) => w[0] ?? '')
    .join('')
    .slice(0, 2)
    .toUpperCase();
  ctx.fillStyle = '#F2EDE4';
  ctx.font = `800 240px ${FONT_DISPLAY}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(initials, W / 2, H / 2);
  return toTexture(c);
}

/**
 * Rail lettering canvas and its type range. 768×128 matches the side decal plane (2.6 wide, `RAIL_ASPECT` ≈ 0.43 deep),
 * which sits in the ≈ 0.40-deep band between the panel's brass border and the front rail (only its transparent margins
 * run under the two).
 */
const RAIL_W = 768;
const RAIL_H = 128;
/** Width / height of the rail canvas: the decal plane that shows it keeps this aspect (no stretched lettering). */
export const RAIL_ASPECT = RAIL_W / RAIL_H;
const RAIL_PAD = 12;
const RAIL_MAX_SIZE = 96;
/**
 * Below this the decal stops shrinking and the name is ellipsized instead. 54 px on the 768 px canvas keeps the
 * smallest lettering at ≈ 0.18 world units (the 36 px of the former 512 px canvas). Syne 800 is wide: the default
 * "P1 · VERMIGLIO" needs ≈ 60.8 px to fit the 744 px line, so the floor sits under that and the defaults are never cut.
 */
const RAIL_MIN_SIZE = 54;

/** Join rail label parts with the archive middot, skipping empty ones: ("P1", "ALFA", "TU") → "P1 · ALFA · TU". */
export function railLabel(...parts: string[]): string {
  return parts.filter((p) => p.length > 0).join(' · ');
}

/**
 * Rail lettering in Syne 800, `parts` joined with middots, shrunk to fit the canvas. When even the minimum size
 * overflows, only part `shrink` is ellipsized. Transparent bg.
 */
function railTexture(parts: readonly string[], shrink: number, colorHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(RAIL_W, RAIL_H);
  const maxW = RAIL_W - 2 * RAIL_PAD;
  let text = railLabel(...parts);
  fitFont(ctx, text, '800', FONT_DISPLAY, RAIL_MAX_SIZE, RAIL_MIN_SIZE, maxW);
  const chars = Array.from(parts[shrink] ?? '');
  while (chars.length > 1 && ctx.measureText(text).width > maxW) {
    chars.pop();
    const cut = `${chars.join('').trimEnd()}…`;
    text = railLabel(...parts.map((p, i) => (i === shrink ? cut : p)));
  }
  ctx.clearRect(0, 0, RAIL_W, RAIL_H);
  ctx.fillStyle = colorHex;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, RAIL_W / 2, RAIL_H / 2 + 4);
  return toTexture(c);
}

/**
 * Side decal in front of a player's panel: "P1 · VERMIGLIO", "P2 · BETA · TU". Shrinks to fit the 768×128 canvas;
 * past the minimum size only `name` is ellipsized, so the seat and the "TU" tag always survive. Transparent bg.
 */
export function sideDecalTexture(seat: string, name: string, tail: string, colorHex: string): THREE.CanvasTexture {
  return railTexture([seat, name, tail], 1, colorHex);
}
