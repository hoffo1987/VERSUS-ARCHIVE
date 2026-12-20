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

type PrintContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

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
    "850 expanded 64px 'Archivo Variable'",
  ];
  // the sample text pulls in the Latin-extended subsets too (Ō, Ł, Ş…): `load(spec)` alone fetches only the basic
  // Latin one, and a canvas never waits for a subset, it draws the missing glyph in a fallback face
  const sample = 'AÉŌĀŁŞŽ';
  fontsReady = Promise.all(specs.map((s) => document.fonts.load(s, sample).catch(() => [])))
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
  ctx: PrintContext,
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

export interface FitLinesOpts {
  weight: string;
  family: string;
  /** largest size, one line */
  max: number;
  /** smallest size kept on one line before trying two */
  min1: number;
  /** largest size for two lines (vertical room) */
  max2: number;
  /** smallest size for any layout */
  min: number;
  maxWidth: number;
  /** strongest horizontal compression before falling back to `short` (default 0.88) */
  squeeze?: number;
  /** a shorter form of the text: last resort */
  short?: string | null;
}

export interface FittedLines {
  lines: string[];
  size: number;
  /** horizontal compression, 1 = none: draw each line with `maxWidth = natural width × sx` */
  sx: number;
}

/** the ways a name may go to two lines: between words, or right after a hyphen */
function lineBreaks(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (let i = 1; i < text.length - 1; i++) {
    const ch = text[i]!;
    if (ch === ' ') {
      const a = text.slice(0, i).trimEnd();
      const b = text.slice(i + 1).trimStart();
      if (a && b) out.push([a, b]);
    } else if (ch === '-' && text[i - 1] !== ' ' && text[i + 1] !== ' ') {
      out.push([text.slice(0, i + 1), text.slice(i + 1)]);
    }
  }
  return out;
}

/**
 * Fit a name into `maxWidth`, keeping it whole and legible. In order: one line shrunk down to `min1`; two balanced
 * lines (word breaks only) at the largest size up to `max2`, down to `min`; a light horizontal compression of the
 * smallest layout (≥ `squeeze`); the short form through the same steps; and only for strings beyond the roster
 * limits, the tightest layout compressed as needed. Leaves `ctx.font` set to the chosen size.
 */
export function fitLines(ctx: PrintContext, text: string, o: FitLinesOpts): FittedLines {
  const squeeze = o.squeeze ?? 0.88;
  const w = (t: string, size: number): number => {
    ctx.font = `${o.weight} ${size}px ${o.family}`;
    return ctx.measureText(t).width;
  };
  let loose: FittedLines | null = null;
  const attempt = (t: string): FittedLines | null => {
    // 1. one line
    for (let size = o.max; size >= o.min1; size -= 2) if (w(t, size) <= o.maxWidth) return { lines: [t], size, sx: 1 };
    // 2. two balanced lines (the break that minimises the longer line)
    let pair: string[] | null = null;
    let longest = Infinity;
    for (const [a, b] of lineBreaks(t)) {
      const m = Math.max(w(a, 100), w(b, 100));
      if (m < longest) {
        longest = m;
        pair = [a, b];
      }
    }
    if (pair) {
      for (let size = o.max2; size >= o.min; size -= 2) {
        if (Math.max(w(pair[0]!, size), w(pair[1]!, size)) <= o.maxWidth) return { lines: pair, size, sx: 1 };
      }
    }
    // 3. compression of the smallest layout (the one that needs the least)
    const one: FittedLines = { lines: [t], size: o.min, sx: o.maxWidth / w(t, o.min) };
    const two: FittedLines | null = pair
      ? { lines: pair, size: o.min, sx: o.maxWidth / Math.max(w(pair[0]!, o.min), w(pair[1]!, o.min)) }
      : null;
    const best = two && two.sx > one.sx ? two : one;
    if (!loose || best.sx > loose.sx) loose = best;
    return best.sx >= squeeze ? best : null;
  };
  const fit = attempt(text) ?? (o.short && o.short !== text ? attempt(o.short) : null) ?? loose!;
  ctx.font = `${o.weight} ${fit.size}px ${o.family}`;
  return fit;
}

/** Draw one fitted line at (x, y): compressed to `sx` of its natural width when the fit asked for it. */
export function drawFitted(ctx: PrintContext, line: string, x: number, y: number, sx: number): void {
  if (sx >= 1) ctx.fillText(line, x, y);
  else ctx.fillText(line, x, y, ctx.measureText(line).width * sx);
}

/** Canvas drawn in a fixed design space (`w`×`h` units) at `s` device pixels per unit. */
function makeScaled(w: number, h: number, s: number, readback = false): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const [c, ctx] = makeCanvas(Math.round(w * s), Math.round(h * s), readback);
  ctx.scale(s, s);
  return [c, ctx];
}

/** Seeded LCG in [0, 1): the same card always prints the same fibres, barcode and data matrix. */
function rng(seed: string | number): () => number {
  let s = 2166136261;
  const str = String(seed);
  for (let i = 0; i < str.length; i++) s = Math.imul(s ^ str.charCodeAt(i), 16777619) >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Per-pixel grain over the whole canvas (device pixels, whatever the design scale). */
function paperNoise(ctx: PrintContext, amount = 10): void {
  const { width: w, height: h } = ctx.canvas;
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * amount;
    d[i] = d[i]! + n;
    d[i + 1] = d[i + 1]! + n;
    d[i + 2] = d[i + 2]! + n;
  }
  ctx.putImageData(img, 0, 0);
}

/** Cotton-rag fibres: short curled strokes at low contrast (they read as paper, not as noise, when zoomed in). */
function paperFibres(ctx: PrintContext, w: number, h: number, seed: string, tone: string, count: number): void {
  const r = rng(`${seed}:fibre`);
  ctx.save();
  ctx.strokeStyle = tone;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const x = r() * w;
    const y = r() * h;
    const len = 4 + r() * 14;
    const a = r() * Math.PI * 2;
    const bend = (r() - 0.5) * 6;
    ctx.lineWidth = 0.35 + r() * 0.5;
    ctx.globalAlpha = 0.25 + r() * 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(
      x + Math.cos(a) * len * 0.5 - Math.sin(a) * bend,
      y + Math.sin(a) * len * 0.5 + Math.cos(a) * bend,
      x + Math.cos(a) * len,
      y + Math.sin(a) * len,
    );
    ctx.stroke();
  }
  ctx.restore();
}

/** Code-128-looking bars seeded by the id; bar widths in design units. */
function barcode(ctx: PrintContext, seed: string, x: number, y: number, w: number, h: number): void {
  const r = rng(`${seed}:bars`);
  let cx = x;
  // quiet-zone guard bars
  ctx.fillRect(cx, y, 1.6, h + 6);
  ctx.fillRect(cx + 3.2, y, 1.6, h + 6);
  cx += 7;
  while (cx < x + w - 8) {
    const bw = 0.9 + Math.floor(r() * 4) * 0.9;
    if (r() > 0.36) ctx.fillRect(cx, y, Math.min(bw, x + w - 8 - cx), h);
    cx += bw + 0.9 + Math.floor(r() * 2) * 0.9;
  }
  ctx.fillRect(x + w - 4.8, y, 1.6, h + 6);
  ctx.fillRect(x + w - 1.6, y, 1.6, h + 6);
}

/** ECC-200 style data matrix (solid L finder, dashed clock edges, seeded payload). */
function dataMatrix(ctx: PrintContext, seed: string, x: number, y: number, size: number, n = 14): void {
  const r = rng(`${seed}:dm`);
  const c = size / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const finder = i === 0 || j === n - 1;
      const clock = (j === 0 && i % 2 === 0) || (i === n - 1 && j % 2 === 1);
      if (finder || clock || (i > 0 && j < n - 1 && i < n - 1 && j > 0 && r() > 0.52)) ctx.fillRect(x + i * c, y + j * c, c + 0.05, c + 0.05);
    }
  }
}

/** Microprint run along a straight edge: a hairline from afar, legible text under the loupe. */
function microLine(ctx: PrintContext, text: string, x: number, y: number, len: number, angle: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.rect(0, -size, len, size * 2);
  ctx.clip();
  ctx.font = `700 ${size}px ${FONT_MONO}`;
  ctx.textBaseline = 'middle';
  const unit = ctx.measureText(text).width;
  for (let t = 0; t < len; t += unit) ctx.fillText(text, t, 0);
  ctx.restore();
}

/** Microprint around a circle. */
function microRing(ctx: PrintContext, text: string, cx: number, cy: number, radius: number, size: number): void {
  ctx.save();
  ctx.font = `700 ${size}px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const unit = ctx.measureText(text).width;
  const reps = Math.max(1, Math.round((Math.PI * 2 * radius) / unit));
  const full = text.repeat(reps);
  const step = (Math.PI * 2) / full.length;
  for (let i = 0; i < full.length; i++) {
    const a = i * step - Math.PI / 2;
    ctx.save();
    ctx.translate(cx + Math.cos(a) * radius, cy + Math.sin(a) * radius);
    ctx.rotate(a + Math.PI / 2);
    ctx.fillText(full[i]!, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/** Swiss certificate guilloché: a hypotrochoid rosette plus phase-shifted wave bands. */
function drawGuilloche(ctx: PrintContext, x0: number, y0: number, w: number, h: number, stroke: string, seed: string): void {
  const r = rng(`${seed}:guil`);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, w, h);
  ctx.clip();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 0.7;
  // wave bands
  for (let k = -6; k <= 12; k++) {
    ctx.beginPath();
    const baseY = y0 + (k / 7) * h;
    for (let x = x0; x <= x0 + w; x += 3) {
      const u = (x - x0) / w;
      const y = baseY + Math.sin(u * Math.PI * 4.5 + k * 0.55) * 16 + Math.sin(u * Math.PI * 11 + k) * 3;
      if (x === x0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // rosette (centre and petal count seeded per card)
  const cx = x0 + w * (0.62 + r() * 0.2);
  const cy = y0 + h * 0.52;
  const R = h * 0.62;
  const rr = R * (0.2 + r() * 0.12);
  const d = R * 0.42;
  ctx.beginPath();
  for (let t = 0; t <= Math.PI * 2 * 7; t += 0.012) {
    const x = cx + (R - rr) * Math.cos(t) + d * Math.cos(((R - rr) / rr) * t);
    const y = cy + (R - rr) * Math.sin(t) - d * Math.sin(((R - rr) / rr) * t);
    if (t === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();
}

export interface PlaqueSpec {
  id: string;
  name: string;
  series: string;
  rarity: Rarity;
  serial: number;
  medium?: string;
  /** the short form of the name (roster `short`): printed only if the full name cannot fit legibly */
  short?: string;
}

const PLAQUE_W = 1024;
const PLAQUE_H = 300;

/**
 * PSA-style certificate label printed on cotton archive paper (≈ 0.88 × 0.26 world units). Designed on a 1024×300
 * grid and drawn at `scale` device pixels per unit: 1 on the table, 3 while the slab is held up to the camera, where
 * the microprint border, the rosette, the fibres and the data matrix resolve.
 */
export function plaqueTexture(spec: PlaqueSpec, scale = 1): THREE.CanvasTexture {
  const [c, ctx] = makeScaled(PLAQUE_W, PLAQUE_H, scale, true);
  paintPlaque(ctx, spec);
  return toTexture(c);
}

function paintPlaque(ctx: PrintContext, spec: PlaqueSpec): void {
  const W = PLAQUE_W;
  const H = PLAQUE_H;
  const meta = RARITY[spec.rarity];
  const mythic = spec.rarity === 'mythic';
  const serial = String(spec.serial).padStart(4, '0');

  // paper base + warm tonal falloff toward the edges (the sheet is lit through the crystal)
  const bg = ctx.createLinearGradient(0, 0, W, H);
  if (mythic) {
    bg.addColorStop(0, '#1C1812');
    bg.addColorStop(0.55, '#14110C');
    bg.addColorStop(1, '#1D1811');
  } else {
    bg.addColorStop(0, '#F6F1E8');
    bg.addColorStop(0.6, '#F2EDE3');
    bg.addColorStop(1, '#E9E2D5');
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const vig = ctx.createRadialGradient(W * 0.42, H * 0.5, H * 0.3, W * 0.5, H * 0.5, W * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, mythic ? 'rgba(0,0,0,0.28)' : 'rgba(90,70,40,0.07)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, W, H);
  paperFibres(ctx, W, H, spec.id, mythic ? 'rgba(230,184,76,0.10)' : 'rgba(120,100,70,0.16)', 420);

  const ink = mythic ? '#E6B84C' : '#121214';
  const inkDim = mythic ? 'rgba(230,184,76,0.68)' : 'rgba(18,18,20,0.6)';
  const inkSoft = mythic ? 'rgba(230,184,76,0.34)' : 'rgba(18,18,20,0.3)';
  const inkFaint = mythic ? 'rgba(230,184,76,0.09)' : 'rgba(18,18,20,0.06)';

  const rightColX = W - 296;
  drawGuilloche(ctx, 32, 32, rightColX - 34, H - 64, inkFaint, spec.id);

  // border: heavy outer rule, microprint band, fine inner rule
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3;
  ctx.strokeRect(12, 12, W - 24, H - 24);
  ctx.lineWidth = 0.9;
  ctx.strokeRect(27, 27, W - 54, H - 54);
  ctx.fillStyle = inkDim;
  const micro = `VERSUS ARCHIVE · CAVEAU 07 · CERT ${serial} · ${spec.id.toUpperCase()} · `;
  microLine(ctx, micro, 20, 19.5, W - 40, 0, 6);
  microLine(ctx, micro, 20, H - 19.5, W - 40, 0, 6);
  microLine(ctx, micro, 19.5, 22, H - 44, Math.PI / 2, 6);
  microLine(ctx, micro, W - 19.5, 22, H - 44, Math.PI / 2, 6);
  // corner registration marks
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.2;
  for (const [x, y, sx, sy] of [
    [27, 27, 1, 1],
    [W - 27, 27, -1, 1],
    [27, H - 27, 1, -1],
    [W - 27, H - 27, -1, -1],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(x + sx * 16, y);
    ctx.lineTo(x, y);
    ctx.lineTo(x, y + sy * 16);
    ctx.stroke();
  }

  // grade column: tinted field + double divider
  ctx.fillStyle = mythic ? 'rgba(230,184,76,0.06)' : 'rgba(18,18,20,0.035)';
  ctx.fillRect(rightColX, 28, W - 28 - rightColX, H - 56);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(rightColX, 27);
  ctx.lineTo(rightColX, H - 27);
  ctx.stroke();
  ctx.strokeStyle = inkSoft;
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.moveTo(rightColX + 4, 27);
  ctx.lineTo(rightColX + 4, H - 27);
  ctx.stroke();

  // header: wordmark left, certificate number right (in the left field)
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = meta.accent;
  ctx.fillRect(46, 46, 9, 9);
  ctx.fillStyle = inkDim;
  ctx.font = `700 19px ${FONT_MONO}`;
  ctx.fillText('VERSUS // ARCHIVE', 64, 56);
  ctx.textAlign = 'right';
  const med = (spec.medium ?? '').toUpperCase();
  ctx.fillText(`CERT № ${serial}${med ? `  ·  ${med}` : ''}`, rightColX - 26, 56);
  ctx.textAlign = 'left';
  ctx.strokeStyle = inkSoft;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(46, 70);
  ctx.lineTo(rightColX - 26, 70);
  ctx.stroke();

  // name: one line as large as it fits (88 → 44), else two balanced lines (64 → 32) centred in the band between
  // the header rule (y 70) and the «SERIE / ORIGINE» caption (y ≈ 207), else a light compression, else the short
  ctx.fillStyle = ink;
  const name = spec.name.toUpperCase();
  const fit = fitLines(ctx, name, {
    weight: '800',
    family: FONT_DISPLAY,
    max: 88,
    min1: 44,
    max2: 64,
    min: 32,
    maxWidth: rightColX - 84,
    short: spec.short?.toUpperCase(),
  });
  if (fit.lines.length === 1) {
    drawFitted(ctx, fit.lines[0]!, 44, Math.min(178, 92 + fit.size * 0.86), fit.sx);
  } else {
    const cap = fit.size * 0.7;
    const pitch = fit.size * 0.98;
    const b1 = 141 - (cap + pitch) / 2 + cap;
    drawFitted(ctx, fit.lines[0]!, 44, b1, fit.sx);
    drawFitted(ctx, fit.lines[1]!, 44, b1 + pitch, fit.sx);
  }

  // series + data matrix on the bottom line
  const dm = 50;
  const dmX = rightColX - 26 - dm;
  const dmY = H - 46 - dm + 6;
  ctx.fillStyle = inkDim;
  fitFont(ctx, spec.series.toUpperCase(), '400', FONT_MONO, 24, 14, dmX - 70);
  ctx.fillText(spec.series.toUpperCase(), 46, H - 50, dmX - 70);
  ctx.fillStyle = inkSoft;
  ctx.font = `700 11px ${FONT_MONO}`;
  ctx.fillText('SERIE / ORIGINE', 46, H - 82);
  ctx.fillStyle = ink;
  dataMatrix(ctx, spec.id, dmX, dmY, dm);

  // rarity badge
  const bx = rightColX + 24;
  const bw = W - 52 - bx;
  ctx.fillStyle = meta.accent;
  if (spec.rarity === 'epic') {
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0, '#4FA89A');
    g.addColorStop(0.5, '#C7A6E8');
    g.addColorStop(1, '#E8C87A');
    ctx.fillStyle = g;
  } else if (mythic) {
    const g = ctx.createLinearGradient(bx, 40, bx + bw, 96);
    g.addColorStop(0, '#D4A138');
    g.addColorStop(0.5, '#F5CF70');
    g.addColorStop(1, '#C9952C');
    ctx.fillStyle = g;
  }
  ctx.fillRect(bx, 40, bw, 52);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(bx, 40, bw, 52);
  ctx.strokeStyle = mythic ? 'rgba(10,9,7,0.35)' : 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 0.8;
  ctx.strokeRect(bx + 4, 44, bw - 8, 44);
  ctx.fillStyle = mythic ? '#0A0907' : '#F7F3EC';
  ctx.font = `700 27px ${FONT_MONO}`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(meta.label, bx + bw / 2, 67);

  // grade numeral, with a small caption above
  ctx.fillStyle = inkSoft;
  ctx.font = `700 11px ${FONT_MONO}`;
  ctx.fillText('GRADO ARCHIVIO', bx + bw / 2, 108);
  ctx.fillStyle = ink;
  fitFont(ctx, meta.grade, '600', FONT_COND, 60, 30, bw - 10);
  ctx.fillText(meta.grade, bx + bw / 2, 147, bw - 10);
  ctx.strokeStyle = inkSoft;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(bx, 182);
  ctx.lineTo(bx + bw, 182);
  ctx.stroke();

  // barcode + human-readable line
  ctx.fillStyle = ink;
  barcode(ctx, spec.id, bx + 6, 192, bw - 12, 40);
  ctx.fillStyle = inkDim;
  ctx.font = `400 12px ${FONT_MONO}`;
  ctx.textBaseline = 'alphabetic';
  ctx.fillText(`VA-${serial}-${spec.id.slice(0, 8).toUpperCase()}`, bx + bw / 2, H - 38);
  ctx.textAlign = 'left';

  paperNoise(ctx, mythic ? 5 : 8);
}

export interface FooterSpec {
  /** `null`: the values are sealed (draft): redacted cells, a «?» in every rank box, dark gauges. */
  stats: Record<string, number> | null;
  keys: readonly string[];
  accent: string;
}

/** Archive rank letter of a stat. */
function rankOf(v: number): string {
  return v >= 90 ? 'S' : v >= 75 ? 'A' : v >= 60 ? 'B' : v >= 40 ? 'C' : 'D';
}

/**
 * Dark precision stat strip printed under the portrait: 7 calibrated cells with a rank letter and a 20-segment
 * gauge. Designed on 1024×120, drawn at `scale` device pixels per unit.
 */
/** One sealed stat cell: the key, a «?» rank box, a redaction band with a brass «?», unlit gauge. */
function drawSealedCell(
  ctx: PrintContext,
  spec: FooterSpec,
  i: number,
  x: number,
  cellW: number,
  H: number,
  segs: number,
): void {
  const key = spec.keys[i]!;
  const pad = 13;
  if (i > 0) {
    ctx.fillStyle = 'rgba(242,237,228,0.16)';
    ctx.fillRect(x - 0.5, 12, 1.2, H - 24);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(242,237,228,0.64)';
  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillText(key.toUpperCase(), x + pad, 28);
  const bw = 17;
  const rx = x + cellW - pad - bw;
  ctx.strokeStyle = 'rgba(242,237,228,0.3)';
  ctx.lineWidth = 0.9;
  ctx.strokeRect(rx, 13, bw, 18);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(242,237,228,0.55)';
  ctx.font = `700 14px ${FONT_MONO}`;
  ctx.fillText('?', rx + bw / 2, 27);
  // redaction band: archival black tape with a fine hatch in the rarity accent
  const bx = x + pad;
  const bwid = cellW - pad * 2;
  const by = 41;
  const bh = 44;
  ctx.fillStyle = '#060709';
  ctx.fillRect(bx, by, bwid, bh);
  ctx.save();
  ctx.beginPath();
  ctx.rect(bx, by, bwid, bh);
  ctx.clip();
  ctx.strokeStyle = spec.accent;
  ctx.globalAlpha = 0.16;
  ctx.lineWidth = 1.1;
  for (let d = -bh; d < bwid + bh; d += 7) {
    ctx.beginPath();
    ctx.moveTo(bx + d, by + bh);
    ctx.lineTo(bx + d + bh, by);
    ctx.stroke();
  }
  ctx.restore();
  ctx.strokeStyle = 'rgba(166,139,91,0.55)';
  ctx.lineWidth = 1;
  ctx.strokeRect(bx + 0.5, by + 0.5, bwid - 1, bh - 1);
  ctx.fillStyle = '#C9A869';
  ctx.font = `600 38px ${FONT_COND}`;
  ctx.fillText('?', bx + bwid / 2, by + bh - 9);
  ctx.textAlign = 'left';
  // gauge, all segments dark
  const gy = H - 24;
  const sw = bwid / segs;
  ctx.fillStyle = 'rgba(242,237,228,0.08)';
  for (let k = 0; k < segs; k++) ctx.fillRect(bx + k * sw, gy, sw - 1.3, 7);
  ctx.fillStyle = 'rgba(242,237,228,0.2)';
  for (const q of [0, 0.25, 0.5, 0.75, 1]) ctx.fillRect(bx + bwid * q - 0.6, gy + 9, 1.2, q === 0.5 ? 4 : 2.5);
}

const sealedFooters = new Map<string, THREE.CanvasTexture>();

export function footerTexture(spec: FooterSpec, scale = 1): THREE.CanvasTexture {
  const sealed = spec.stats === null;
  const cacheKey = `${spec.accent}|${spec.keys.join(',')}`;
  if (sealed && scale === 1) {
    const hit = sealedFooters.get(cacheKey);
    if (hit) return hit;
  }
  const [c, ctx] = makeScaled(FOOTER_W, FOOTER_H, scale, true);
  paintFooter(ctx, spec);
  const tex = toTexture(c);
  if (sealed && scale === 1) sealedFooters.set(cacheKey, tex);
  return tex;
}

const FOOTER_W = 1024;
const FOOTER_H = 120;
function paintFooter(ctx: PrintContext, spec: FooterSpec): void {
  const W = FOOTER_W;
  const H = FOOTER_H;
  const bg = ctx.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, '#16181D');
  bg.addColorStop(0.5, '#0D0E12');
  bg.addColorStop(1, '#131419');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // satin print lines
  ctx.fillStyle = 'rgba(242,237,228,0.018)';
  for (let y = 3; y < H; y += 2.2) ctx.fillRect(0, y, W, 0.6);

  ctx.fillStyle = 'rgba(242,237,228,0.26)';
  ctx.fillRect(0, 0, W, 1.6);
  ctx.fillStyle = 'rgba(242,237,228,0.12)';
  ctx.fillRect(0, H - 1.6, W, 1.6);

  const n = spec.keys.length;
  const cellW = W / n;
  const segs = 20;
  if (!spec.stats) {
    for (let i = 0; i < n; i++) drawSealedCell(ctx, spec, i, i * cellW, cellW, H, segs);
    paperNoise(ctx, 5);
    return;
  }
  const stats = spec.stats!;
  for (let i = 0; i < n; i++) {
    const key = spec.keys[i]!;
    const v = Math.max(0, Math.min(100, Math.round(stats[key] ?? 0)));
    const x = i * cellW;
    const peak = v >= 90;
    if (peak) {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, 'rgba(230,184,76,0.16)');
      g.addColorStop(1, 'rgba(230,184,76,0.02)');
      ctx.fillStyle = g;
      ctx.fillRect(x + 1, 1.6, cellW - 2, H - 3.2);
      ctx.fillStyle = '#E6B84C';
      ctx.fillRect(x + 1, 0, cellW - 2, 2.4);
    }
    if (i > 0) {
      ctx.fillStyle = 'rgba(242,237,228,0.16)';
      ctx.fillRect(x - 0.5, 12, 1.2, H - 24);
    }
    const pad = 13;
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = peak ? 'rgba(230,184,76,0.95)' : 'rgba(242,237,228,0.64)';
    ctx.font = `700 18px ${FONT_MONO}`;
    ctx.fillText(key.toUpperCase(), x + pad, 28);
    // rank letter in a hairline box
    const rk = rankOf(v);
    ctx.font = `700 14px ${FONT_MONO}`;
    const bw = 17;
    const rx = x + cellW - pad - bw;
    ctx.strokeStyle = peak ? 'rgba(230,184,76,0.8)' : 'rgba(242,237,228,0.3)';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(rx, 13, bw, 18);
    ctx.textAlign = 'center';
    ctx.fillStyle = peak ? '#F5CF70' : 'rgba(242,237,228,0.72)';
    ctx.fillText(rk, rx + bw / 2, 27);
    ctx.textAlign = 'left';

    ctx.fillStyle = peak ? '#FFEAB3' : '#F2EDE4';
    ctx.font = `600 46px ${FONT_COND}`;
    ctx.fillText(String(v), x + pad - 1, 80);

    // 20-segment gauge + quarter ticks
    const gx = x + pad;
    const gw = cellW - pad * 2;
    const gy = H - 24;
    const sw = gw / segs;
    const lit = Math.round((v / 100) * segs);
    for (let k = 0; k < segs; k++) {
      ctx.fillStyle = k < lit ? (peak ? '#E6B84C' : spec.accent) : 'rgba(242,237,228,0.1)';
      ctx.fillRect(gx + k * sw, gy, sw - 1.3, 7);
    }
    if (lit > 0) {
      ctx.fillStyle = peak ? '#FFF6D6' : 'rgba(255,255,255,0.7)';
      ctx.fillRect(gx + lit * sw - sw, gy, sw - 1.3, 1.6);
    }
    ctx.fillStyle = 'rgba(242,237,228,0.24)';
    for (const q of [0, 0.25, 0.5, 0.75, 1]) ctx.fillRect(gx + gw * q - 0.6, gy + 9, 1.2, q === 0.5 ? 4 : 2.5);
  }
  paperNoise(ctx, 5);
}

/** Optional per-card certificate printed on the back (inspect close-ups only). */
export interface BackplateCert {
  id: string;
  name: string;
  series: string;
  rarity: Rarity;
  serial: number;
  medium?: string;
  /** the short form of the name, as on the plaque */
  short?: string;
  /** `null` while the stats are still sealed. */
  overall: number | null;
}

/** Corner docking pads of the backplate: inside the chamfered corners of the card back's foil frame. */
const PAD = 134;

/**
 * Stamped backplate of every slab (1 shared texture, cached): a gilt astrolabe seal with microprint rings, docking
 * pads and inscriptions, on a dark ground. The slab's back material (SlabFactory) keeps only the ink: the ground is
 * replaced by the pack's charcoal cardstock and its gold-foil frame (MAT_08), so nothing is drawn where that frame
 * runs (the outer 84 px). With `cert` (inspect only) the lower field also carries the card's own certificate of
 * authenticity. Designed on 768×1280, drawn at `scale` device pixels per unit.
 */
export function backplateTexture(scale = 1, cert?: BackplateCert): THREE.CanvasTexture {
  if (!cert && scale === 1 && cachedBackplate) return cachedBackplate;
  const [c, ctx] = makeScaled(BACK_W, BACK_H, scale);
  paintBack(ctx, cert);
  const tex = toTexture(c);
  if (!cert && scale === 1) cachedBackplate = tex;
  return tex;
}

const BACK_W = 768;
const BACK_H = 1280;
function paintBack(ctx: PrintContext, cert?: BackplateCert): void {
  const W = BACK_W;
  const H = BACK_H;

  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#17181D');
  bg.addColorStop(0.5, '#101115');
  bg.addColorStop(1, '#16171C');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  // brushed plate
  const br = rng('backplate:brush');
  for (let y = 0; y < H; y += 1.6) {
    ctx.fillStyle = `rgba(242,237,228,${(0.006 + br() * 0.016).toFixed(3)})`;
    ctx.fillRect(0, y, W, 0.8);
  }

  const gold = 'rgba(202,171,116,0.74)';
  const goldDim = 'rgba(202,171,116,0.3)';
  const goldFaint = 'rgba(202,171,116,0.1)';

  // diagonal knurl in the recessed field
  ctx.save();
  ctx.beginPath();
  ctx.rect(84, 84, W - 168, H - 168);
  ctx.clip();
  ctx.strokeStyle = goldFaint;
  ctx.lineWidth = 0.8;
  for (let d = -H; d < W + H; d += 22) {
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d - H * 0.5, H);
    ctx.stroke();
  }
  ctx.restore();

  // corner docking pads (concentric, with a slotted screw)
  for (const [px, py] of [
    [PAD, PAD],
    [W - PAD, PAD],
    [PAD, H - PAD],
    [W - PAD, H - PAD],
  ] as const) {
    ctx.fillStyle = '#121317';
    ctx.beginPath();
    ctx.arc(px, py, 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = gold;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(px, py, 26, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = goldDim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(px, py, 19, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = goldDim;
    ctx.beginPath();
    ctx.arc(px, py, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#0B0C0F';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(px - 8, py - 3);
    ctx.lineTo(px + 8, py + 3);
    ctx.stroke();
  }

  // central astrolabe seal (raised a little when a certificate shares the plate)
  const cx = W / 2;
  const cy = cert ? 430 : H / 2 - 20;
  ctx.fillStyle = 'rgba(12,13,16,0.85)';
  ctx.beginPath();
  ctx.arc(cx, cy, 240, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 236, 0, Math.PI * 2);
  ctx.stroke();
  ctx.strokeStyle = goldDim;
  ctx.lineWidth = 1.2;
  for (const rad of [196, 168, 134]) {
    ctx.beginPath();
    ctx.arc(cx, cy, rad, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = goldDim;
  microRing(ctx, 'ARCHIVIO COMPARATIVO MULTIVERSALE · STD-PSA/VA · ', cx, cy, 182, 10);
  for (let i = 0; i < 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const major = i % 10 === 0;
    const mid = i % 5 === 0;
    const r0 = major ? 204 : mid ? 214 : 222;
    ctx.strokeStyle = major ? gold : goldDim;
    ctx.lineWidth = major ? 2.4 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * 232, cy + Math.sin(a) * 232);
    ctx.stroke();
  }
  // inner rosette
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, 132, 0, Math.PI * 2);
  ctx.clip();
  ctx.strokeStyle = goldFaint;
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  const R = 128;
  const rr = 34;
  const d = 58;
  for (let t = 0; t <= Math.PI * 2 * 17; t += 0.01) {
    const x = cx + (R - rr) * Math.cos(t) + d * Math.cos(((R - rr) / rr) * t);
    const y = cy + (R - rr) * Math.sin(t) - d * Math.sin(((R - rr) / rr) * t);
    if (t === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.restore();

  // crosshair axes
  ctx.strokeStyle = goldDim;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(cx - 292, cy);
  ctx.lineTo(cx - 244, cy);
  ctx.moveTo(cx + 244, cy);
  ctx.lineTo(cx + 292, cy);
  ctx.moveTo(cx, cy - 300);
  ctx.lineTo(cx, cy - 244);
  ctx.moveTo(cx, cy + 244);
  ctx.lineTo(cx, cy + 300);
  ctx.stroke();

  // central typography
  ctx.fillStyle = 'rgba(242,237,228,0.9)';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `800 70px ${FONT_DISPLAY}`;
  ctx.fillText('VERSUS', cx, cy - 22);
  ctx.fillStyle = gold;
  ctx.font = `700 24px ${FONT_MONO}`;
  ctx.fillText('// A R C H I V E', cx, cy + 34);

  ctx.fillStyle = goldDim;
  ctx.font = `700 18px ${FONT_MONO}`;
  ctx.fillText('CAVEAU 07 · TECA MONOLITICA SIGILLATA', cx, cert ? 150 : 190);

  if (cert) {
    const meta = RARITY[cert.rarity];
    const serial = String(cert.serial).padStart(4, '0');
    const top = 772;
    const x0 = 104;
    const x1 = W - 104;
    // certificate card
    ctx.fillStyle = 'rgba(242,237,228,0.035)';
    ctx.fillRect(x0, top, x1 - x0, 376);
    ctx.strokeStyle = gold;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(x0, top, x1 - x0, 376);
    ctx.strokeStyle = goldFaint;
    ctx.lineWidth = 0.8;
    ctx.strokeRect(x0 + 6, top + 6, x1 - x0 - 12, 364);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = gold;
    ctx.font = `700 15px ${FONT_MONO}`;
    ctx.fillText('CERTIFICATO DI AUTENTICITÀ', x0 + 26, top + 40);
    ctx.textAlign = 'right';
    ctx.fillText(`№ ${serial}`, x1 - 26, top + 40);
    ctx.textAlign = 'left';
    ctx.fillStyle = goldDim;
    ctx.fillRect(x0 + 26, top + 54, x1 - x0 - 52, 1);

    // name: one line (46 → 30), else two lines (34 → 24) with the series line moved down under them
    ctx.fillStyle = 'rgba(242,237,228,0.92)';
    const fit = fitLines(ctx, cert.name.toUpperCase(), {
      weight: '800',
      family: FONT_DISPLAY,
      max: 46,
      min1: 30,
      max2: 34,
      min: 24,
      maxWidth: x1 - x0 - 52,
      short: cert.short?.toUpperCase(),
    });
    let seriesY = top + 144;
    if (fit.lines.length === 1) {
      drawFitted(ctx, fit.lines[0]!, x0 + 26, top + 112, fit.sx);
    } else {
      const b1 = top + 64 + fit.size * 0.7;
      const b2 = b1 + fit.size * 0.98;
      drawFitted(ctx, fit.lines[0]!, x0 + 26, b1, fit.sx);
      drawFitted(ctx, fit.lines[1]!, x0 + 26, b2, fit.sx);
      seriesY = Math.max(seriesY, b2 + 30);
    }
    ctx.fillStyle = 'rgba(242,237,228,0.6)';
    fitFont(ctx, cert.series.toUpperCase(), '400', FONT_MONO, 18, 12, x1 - x0 - 52);
    ctx.fillText(cert.series.toUpperCase(), x0 + 26, seriesY, x1 - x0 - 52);

    const rows: [string, string][] = [
      ['CLASSE', meta.label],
      ['GRADO', meta.grade],
      ['MEDIUM', (cert.medium ?? '—').toUpperCase()],
      ['OVERALL', cert.overall === null ? 'SIGILLATO' : cert.overall.toFixed(1)],
    ];
    ctx.font = `700 13px ${FONT_MONO}`;
    rows.forEach(([k, v], i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const x = x0 + 26 + col * ((x1 - x0 - 52) / 2);
      const y = top + 196 + row * 52;
      ctx.fillStyle = goldDim;
      ctx.font = `700 12px ${FONT_MONO}`;
      ctx.fillText(k, x, y);
      ctx.fillStyle = i === 0 ? meta.accent : 'rgba(242,237,228,0.86)';
      ctx.font = `600 26px ${FONT_COND}`;
      ctx.fillText(v, x, y + 28);
    });

    // archivist's signature over a rule, and a seeded data matrix
    ctx.strokeStyle = goldDim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x0 + 26, top + 340);
    ctx.lineTo(x0 + 290, top + 340);
    ctx.stroke();
    // a quick hand: a tall initial, a run of slanted loops of uneven height, a flourish back under the name
    const sr = rng(`${cert.id}:sig`);
    ctx.strokeStyle = 'rgba(242,237,228,0.72)';
    ctx.lineWidth = 1.6;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const base = top + 330;
    ctx.beginPath();
    let sx = x0 + 36;
    ctx.moveTo(sx, base + 4);
    ctx.bezierCurveTo(sx + 2, base - 30, sx + 22, base - 34, sx + 16, base - 6);
    ctx.bezierCurveTo(sx + 12, base + 10, sx + 2, base + 2, sx + 18, base - 6);
    sx += 18;
    const loops = 7 + Math.floor(sr() * 4);
    for (let k = 0; k < loops; k++) {
      const hgt = 6 + sr() * (k % 3 === 0 ? 16 : 9);
      const wdt = 9 + sr() * 9;
      ctx.bezierCurveTo(sx + wdt * 0.2, base - hgt, sx + wdt * 0.9, base - hgt * 0.9, sx + wdt * 0.55, base - 2);
      ctx.bezierCurveTo(sx + wdt * 0.4, base + 4, sx + wdt * 0.8, base + 3, sx + wdt, base - 3);
      sx += wdt;
    }
    ctx.bezierCurveTo(sx + 20, base - 16, sx + 8, base + 14, sx - 60, base + 10);
    ctx.bezierCurveTo(sx - 130, base + 6, x0 + 60, base + 14, x0 + 44, base + 18);
    ctx.stroke();
    ctx.fillStyle = goldDim;
    ctx.font = `700 11px ${FONT_MONO}`;
    ctx.fillText("L'ARCHIVISTA", x0 + 26, top + 358);
    ctx.fillStyle = gold;
    dataMatrix(ctx, cert.id, x1 - 26 - 84, top + 246, 84, 16);
  } else {
    ctx.fillText('ARCHIVIO COMPARATIVO MULTIVERSALE · STD-PSA/VA', cx, H - 180);
  }
}

export type SlabPrint =
  | { kind: 'plaque'; spec: PlaqueSpec; scale: 1 | 3 }
  | { kind: 'footer'; spec: FooterSpec; scale: 1 | 3 }
  | { kind: 'back'; spec: BackplateCert; scale: 2 };

/** The worker and the synchronous fallback use exactly the same fonts, drawing commands and pixel grid. */
export function paintOffscreen(job: SlabPrint): ImageBitmap {
  const [w, h] = job.kind === 'plaque' ? [PLAQUE_W, PLAQUE_H] : job.kind === 'footer' ? [FOOTER_W, FOOTER_H] : [BACK_W, BACK_H];
  const canvas = new OffscreenCanvas(w * job.scale, h * job.scale);
  const ctx = canvas.getContext('2d', { willReadFrequently: job.kind !== 'back' });
  if (!ctx) throw new Error('Offscreen 2D context unavailable');
  ctx.scale(job.scale, job.scale);
  switch (job.kind) {
    case 'plaque': paintPlaque(ctx, job.spec); break;
    case 'footer': paintFooter(ctx, job.spec); break;
    case 'back': paintBack(ctx, job.spec); break;
  }
  return canvas.transferToImageBitmap();
}

/** Engraved caption for a slot on the cream deck (dark incision + light lip). Transparent bg, 2× the 512×96 design grid. */
export function engravingTexture(index: string, code: string, label: string): THREE.CanvasTexture {
  const W = 512;
  const H = 96;
  const [c, ctx] = makeScaled(W, H, 2);
  ctx.clearRect(0, 0, W, H);
  const draw = (dx: number, dy: number, col: string) => {
    ctx.fillStyle = col;
    ctx.textBaseline = 'middle';
    ctx.font = `600 58px ${FONT_COND}`;
    ctx.fillText(index, 14 + dx, 50 + dy);
    ctx.font = `700 30px ${FONT_MONO}`;
    ctx.fillText(code, 112 + dx, 34 + dy);
    ctx.font = `700 21px ${FONT_MONO}`;
    ctx.fillText(label, 112 + dx, 70 + dy);
  };
  draw(0, 1.6, 'rgba(255,250,240,0.62)');
  draw(0, 0, 'rgba(40,32,22,0.95)');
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

/**
 * Engraved legend of the central dial, for the blank ring of the pack's disc map (canvas radius 512 = the disc's
 * edge; the ring spans 382..434 px). 1024² transparent: dark incision + light lip, like the map's own engraving.
 */
export function dialLegendTexture(): THREE.CanvasTexture {
  const S = 1024;
  const [c, ctx] = makeCanvas(S, S);
  ctx.clearRect(0, 0, S, S);
  const legend = 'VERSUS // ARCHIVE — DRAFT COMPARATIVO MULTIVERSALE — CAVEAU 07 — ';
  const chars = legend.split('');
  ctx.font = `700 31px ${FONT_MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const pass = (dy: number, col: string) => {
    ctx.fillStyle = col;
    for (let i = 0; i < chars.length; i++) {
      const a = (i / chars.length) * Math.PI * 2 - Math.PI / 2;
      ctx.save();
      ctx.translate(S / 2 + Math.cos(a) * 408, S / 2 + dy + Math.sin(a) * 408);
      ctx.rotate(a + Math.PI / 2);
      ctx.fillText(chars[i]!, 0, 0);
      ctx.restore();
    }
  };
  pass(1.6, 'rgba(255,255,255,0.42)');
  pass(0, 'rgba(22,23,26,0.92)');
  return toTexture(c);
}

/**
 * The engine's engraving on the brass centre plaque, over the pack's etched "VERSUS // ARCHIVE" (1024×576, the
 * map's 16:9 band): double inset border with registration ticks, the vault caption and the archive reference.
 */
export function plaqueOverlayTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 576;
  const [c, ctx] = makeCanvas(W, H);
  ctx.clearRect(0, 0, W, H);
  const pass = (dy: number, col: string, faint: string) => {
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = 5;
    ctx.strokeRect(22, 22 + dy, W - 44, H - 44);
    ctx.lineWidth = 2;
    ctx.strokeStyle = faint;
    ctx.strokeRect(36, 36 + dy, W - 72, H - 72);
    // registration ticks on the inner border
    ctx.strokeStyle = col;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(W / 2, 36 + dy);
    ctx.lineTo(W / 2, 56 + dy);
    ctx.moveTo(W / 2, H - 36 + dy);
    ctx.lineTo(W / 2, H - 56 + dy);
    ctx.moveTo(36, H / 2 + dy);
    ctx.lineTo(56, H / 2 + dy);
    ctx.moveTo(W - 36, H / 2 + dy);
    ctx.lineTo(W - 56, H / 2 + dy);
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `800 33px ${FONT_MONO}`;
    ctx.fillText('CAVEAU 07 — DRAFT COMPARATIVO MULTIVERSALE', W / 2, 458 + dy);
    ctx.fillStyle = faint;
    ctx.textAlign = 'left';
    ctx.font = `700 16px ${FONT_MONO}`;
    ctx.fillText('REF. VS-ARC-01 // TECHNICAL DIVISION', 96, H - 58 + dy);
  };
  pass(2, 'rgba(255,232,180,0.38)', 'rgba(255,232,180,0.22)');
  pass(0, 'rgba(28,24,18,1)', 'rgba(28,24,18,0.8)');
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
