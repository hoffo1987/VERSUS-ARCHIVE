import * as THREE from 'three/webgpu';
import { RARITY, type Rarity } from '../config/rarity';

/**
 * Canvas-driven textures: slab plaques, stat footers, slot engravings,
 * pedestal emblem and the emergency monogram portrait.
 */

export const FONT_DISPLAY = "'Syne', 'Oswald', sans-serif";
export const FONT_COND = "'Oswald', 'Syne', sans-serif";
export const FONT_MONO = "'JetBrains Mono', ui-monospace, monospace";

let fontsReady: Promise<void> | null = null;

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

export interface PlaqueSpec {
  id: string;
  name: string;
  series: string;
  rarity: Rarity;
  serial: number;
  medium?: string;
}

/** PSA-style top plaque printed on archive paper. 1024×300 (≈ 0.88 × 0.26 world units). */
export function plaqueTexture(spec: PlaqueSpec): THREE.CanvasTexture {
  const W = 1024;
  const H = 300;
  const [c, ctx] = makeCanvas(W, H, true);
  const meta = RARITY[spec.rarity];
  const mythic = spec.rarity === 'mythic';

  // paper
  ctx.fillStyle = mythic ? '#15130F' : '#F2EDE4';
  ctx.fillRect(0, 0, W, H);
  paperNoise(ctx, W, H, mythic ? 6 : 12);
  const ink = mythic ? '#E6B84C' : '#121214';
  const inkDim = mythic ? 'rgba(230,184,76,0.62)' : 'rgba(18,18,20,0.58)';

  // frame hairlines
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 14, W - 28, H - 28);
  ctx.lineWidth = 1.5;
  ctx.strokeRect(24, 24, W - 48, H - 48);

  const rightColX = W - 300;
  ctx.beginPath();
  ctx.moveTo(rightColX, 24);
  ctx.lineTo(rightColX, H - 24);
  ctx.stroke();

  // header
  ctx.fillStyle = inkDim;
  ctx.font = `700 22px ${FONT_MONO}`;
  ctx.textBaseline = 'top';
  const serial = String(spec.serial).padStart(4, '0');
  ctx.fillText(`VERSUS // ARCHIVE   №${serial}   ${(spec.medium ?? '').toUpperCase()}`, 46, 42);

  // name
  ctx.fillStyle = ink;
  const name = spec.name.toUpperCase();
  const size = fitFont(ctx, name, '800', FONT_DISPLAY, 92, 40, rightColX - 80);
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(name, 44, 92 + size * 0.86);

  // series
  ctx.fillStyle = inkDim;
  fitFont(ctx, spec.series.toUpperCase(), '400', FONT_MONO, 26, 16, rightColX - 80);
  ctx.fillText(spec.series.toUpperCase(), 46, H - 50);

  // rarity badge
  ctx.fillStyle = meta.accent;
  ctx.fillRect(rightColX + 24, 40, 252, 58);
  if (spec.rarity === 'epic') {
    const g = ctx.createLinearGradient(rightColX + 24, 0, rightColX + 276, 0);
    g.addColorStop(0, '#4FA89A');
    g.addColorStop(0.5, '#C7A6E8');
    g.addColorStop(1, '#E8C87A');
    ctx.fillStyle = g;
    ctx.fillRect(rightColX + 24, 40, 252, 58);
  }
  ctx.fillStyle = mythic ? '#0A0907' : '#F7F3EC';
  ctx.font = `700 30px ${FONT_MONO}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(meta.label, rightColX + 150, 70);

  // grade
  ctx.fillStyle = ink;
  ctx.font = `600 64px ${FONT_COND}`;
  ctx.fillText(meta.grade, rightColX + 150, 150);
  ctx.textAlign = 'left';

  // barcode
  ctx.fillStyle = ink;
  barcode(ctx, spec.id, rightColX + 34, 200, 232, 46);
  ctx.textBaseline = 'alphabetic';

  return toTexture(c);
}

export interface FooterSpec {
  stats: Record<string, number>;
  keys: readonly string[];
  accent: string;
}

/** Dark stat strip printed under the portrait: 7 micro-bars. 1024×120. */
export function footerTexture(spec: FooterSpec): THREE.CanvasTexture {
  const W = 1024;
  const H = 120;
  const [c, ctx] = makeCanvas(W, H);
  ctx.fillStyle = '#0E0F12';
  ctx.fillRect(0, 0, W, H);
  const n = spec.keys.length;
  const cellW = W / n;
  for (let i = 0; i < n; i++) {
    const key = spec.keys[i]!;
    const v = Math.max(0, Math.min(100, spec.stats[key] ?? 0));
    const x = i * cellW;
    if (i > 0) {
      ctx.fillStyle = 'rgba(242,237,228,0.18)';
      ctx.fillRect(x, 16, 2, H - 32);
    }
    ctx.fillStyle = 'rgba(242,237,228,0.6)';
    ctx.font = `700 22px ${FONT_MONO}`;
    ctx.textBaseline = 'top';
    ctx.fillText(key.toUpperCase(), x + 14, 14);
    ctx.fillStyle = '#F2EDE4';
    ctx.font = `600 44px ${FONT_COND}`;
    ctx.fillText(String(v), x + 14, 40);
    // bar
    const bx = x + 14;
    const bw = cellW - 28;
    ctx.fillStyle = 'rgba(242,237,228,0.14)';
    ctx.fillRect(bx, H - 18, bw, 6);
    ctx.fillStyle = v >= 90 ? '#E6B84C' : spec.accent;
    ctx.fillRect(bx, H - 18, (bw * v) / 100, 6);
  }
  return toTexture(c);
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
  draw(0, 2, 'rgba(255,250,240,0.55)');
  draw(0, 0, 'rgba(48,40,30,0.92)');
  return toTexture(c);
}

/** Pedestal engraving: circular legend, ticks and crosshair. 1024² transparent. */
export function pedestalEmblemTexture(): THREE.CanvasTexture {
  const S = 1024;
  const [c, ctx] = makeCanvas(S, S);
  const cx = S / 2;
  const cy = S / 2;
  ctx.clearRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(40,34,26,0.9)';
  ctx.fillStyle = 'rgba(40,34,26,0.9)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 480, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 372, 0, Math.PI * 2);
  ctx.stroke();
  // ticks
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const long = i % 10 === 0;
    const r0 = long ? 440 : 458;
    ctx.lineWidth = long ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * 476, cy + Math.sin(a) * 476);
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
    ctx.translate(cx + Math.cos(a) * 408, cy + Math.sin(a) * 408);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(chars[i]!, 0, 0);
    ctx.restore();
  }
  // crosshair
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(cx - 300, cy);
  ctx.lineTo(cx - 60, cy);
  ctx.moveTo(cx + 60, cy);
  ctx.lineTo(cx + 300, cy);
  ctx.moveTo(cx, cy - 300);
  ctx.lineTo(cx, cy - 60);
  ctx.moveTo(cx, cy + 60);
  ctx.lineTo(cx, cy + 300);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 36, 0, Math.PI * 2);
  ctx.stroke();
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

/** Rail lettering canvas (512×128 ≈ the 2.6 × 0.65 decal plane) and its type range. */
const RAIL_W = 512;
const RAIL_H = 128;
const RAIL_PAD = 12;
const RAIL_MAX_SIZE = 96;
/**
 * Below this the decal stops shrinking and the name is ellipsized instead. Syne 800 is wide: the default
 * "P1 · VERMIGLIO" needs ≈ 39.9 px to fit the 488 px line, so the floor must sit under that or it gets cut.
 */
const RAIL_MIN_SIZE = 36;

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

/** Bold numeral / lettering used on the table rail (e.g. "P1", "P2"). Shrinks to fit the canvas. Transparent bg. */
export function railNumeralTexture(text: string, colorHex: string): THREE.CanvasTexture {
  return railTexture([text], 0, colorHex);
}

/**
 * Side decal in front of a player's panel: "P1 · VERMIGLIO", "P2 · BETA · TU". Shrinks to fit the 512×128 canvas;
 * past the minimum size only `name` is ellipsized, so the seat and the "TU" tag always survive. Transparent bg.
 */
export function sideDecalTexture(seat: string, name: string, tail: string, colorHex: string): THREE.CanvasTexture {
  return railTexture([seat, name, tail], 1, colorHex);
}
