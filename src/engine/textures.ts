import * as THREE from 'three/webgpu';
import { RARITY, type Rarity } from '../config/rarity';
import type { EntranceArchetype } from '../data/roster';
import { EDITION, NAMEPLATE, REVERSE, STAT_STRIP, statCell } from './slabDesign';
import { cartouche, foilGradient, mediumScreen, mediumStamp, polygon, punch, reverseSeal, ring, roseEngine, rule } from './slabEngraving';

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
const backplates = new Map<Rarity, THREE.CanvasTexture>();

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

/** A monochrome printing plate, including its mip chain, at one quarter
 * of the RGBA memory. Source is the red channel. Data textures start with
 * the bottom row, Canvas starts with the top row. */
export function inkTexture(c: CanvasRenderingContext2D, name: string): THREE.DataTexture {
  const page = c.canvas;
  const W = page.width, H = page.height;
  const source = c.getImageData(0, 0, W, H).data;
  const channel = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    let dest = (H - y - 1) * W;
    for (let j = y * W * 4, end = j + W * 4; j < end; j += 4) channel[dest++] = source[j]!;
  }
  const sheet = new THREE.DataTexture(channel, W, H, THREE.RedFormat);
  sheet.name = name;
  sheet.generateMipmaps = true;
  sheet.minFilter = THREE.LinearMipmapLinearFilter;
  sheet.magFilter = THREE.LinearFilter;
  sheet.anisotropy = 4;
  sheet.needsUpdate = true;
  return sheet;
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
  // Keep the qualifier together. 'LANCER (CÚ' / 'CHULAINN)' both cuts the
  // name in half and puts the first parenthesis on the next line's capitals.
  const qualifier = text.lastIndexOf(' (');
  if (qualifier > 0 && text.endsWith(')')) return [[text.slice(0, qualifier), text.slice(qualifier + 1)]];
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
    // A long unbroken word can still use the space between min1 and min.
    if (!pair) {
      for (let size = o.min1 - 1; size > o.min; size -= 2) if (w(t, size) <= o.maxWidth) return { lines: [t], size, sx: 1 };
    }
    const one: FittedLines = { lines: [t], size: o.min, sx: Math.min(1, o.maxWidth / w(t, o.min)) };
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
  const random = rng(w * 31 + h);
  const img = ctx.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (random() - 0.5) * amount;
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
  archetype?: EntranceArchetype;
  /** the short form of the name (roster `short`): printed only if the full name cannot fit legibly */
  short?: string;
}

const PLAQUE_W = NAMEPLATE.w;
const PLAQUE_H = NAMEPLATE.h;

/** Printed inset under the crystal. The close-up press works on the same grid at 3×. */
export function plaqueTexture(spec: PlaqueSpec, scale = 1): THREE.CanvasTexture {
  const [c, ctx] = makeScaled(PLAQUE_W, PLAQUE_H, scale, true);
  paintPlaque(ctx, spec);
  return toTexture(c);
}

/** Measure the visible ink, including diacritics. Oswald's line box includes a lot of
 * unused space above uppercase, and the shortest and longest names have to sit on
 * the same optical centre. This is used on both sides, at both print resolutions. */
function imprintName(g: PrintContext, spec: PlaqueSpec, x: number, y: number, w: number, h: number, centred = false): void {
  const scale = h / 132;
  const fit = fitLines(g, spec.name.toUpperCase(), {
    family: FONT_COND, weight: '600', max: Math.round(139 * scale),
    min1: Math.round(76 * scale), max2: Math.round(73 * scale), min: Math.round(55 * scale),
    maxWidth: w, short: spec.short?.toUpperCase(),
  });
  const alias = fit.lines[1]?.startsWith('(');
  const sizes = alias
    ? [fitFont(g, fit.lines[0]!, '600', FONT_COND, Math.round(91 * scale), fit.size, w), Math.min(fit.size, Math.round(55 * scale))]
    : fit.lines.map(() => fit.size);
  const fonts = sizes.map(size => `600 ${size}px ${FONT_COND}`);
  const metrics = fit.lines.map((s, i) => {
    g.font = fonts[i]!;
    return g.measureText(s);
  });
  const ascent = metrics[0]!.actualBoundingBoxAscent;
  const pitch = metrics[1] ? metrics[0]!.actualBoundingBoxDescent + metrics[1].actualBoundingBoxAscent + 10 * scale : 0;
  const height = ascent + (metrics.length - 1) * pitch + metrics[metrics.length - 1]!.actualBoundingBoxDescent;
  const sy = h / Math.max(height, h);
  g.save();
  g.textAlign = centred ? 'center' : 'left';
  g.textBaseline = 'alphabetic';
  g.translate(centred ? x + w * 0.5 : x, y);
  g.scale(1, sy);
  fit.lines.forEach((s, i) => {
    g.font = fonts[i]!;
    drawFitted(g, s, 0, ascent - height * 0.5 + pitch * i, fit.sx);
  });
  g.restore();
}

/** Heat-stamped grade to the right of the name. The one to four lozenges remain
 * countable without colour and repeat in the casting at the foot of the case. */
function gradeInsert(g: PrintContext, rarity: Rarity): void {
  const [x, y, w, h, corner] = NAMEPLATE.grade;
  const meta = RARITY[rarity];
  const { enamel, foil: [, mid, light] } = EDITION[rarity];
  const foil = foilGradient(g, rarity, x, y, w, h);
  g.save();
  cartouche(g, rarity, x, y, w, h, corner);
  g.fillStyle = foil;
  g.fill();
  cartouche(g, rarity, x + 5, y + 5, w - 10, h - 10, 28);
  g.fillStyle = enamel;
  g.fill();
  g.clip();
  const { dialX: cx, dialY: cy, dialRadius: radius } = NAMEPLATE;
  g.save();
  g.translate(cx, cy);
  g.globalAlpha = 0.46;
  roseEngine(g, rarity, 118, 22, foil);
  const polish = g.createRadialGradient(-28, -62, 1, 0, 0, radius);
  polish.addColorStop(0, mid);
  polish.addColorStop(1, enamel);
  g.globalAlpha = 0.21;
  g.fillStyle = polish;
  g.beginPath();
  g.arc(0, 0, radius, 0, 2 * Math.PI);
  g.fill();
  g.globalAlpha = 0.84;
  ring(g, radius - 9, 1.6, mid);
  ring(g, radius + 7, 1.5, mid);
  g.globalAlpha = 0.12;
  for (let i = 5; i < radius - 12; i += 3) ring(g, i, 0.8, mid);
  g.restore();
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  // The number and the grade prefix are separate punches. The number can be
  // substantially larger than a single run of "GEM 10" would permit.
  const [grade, numeral] = meta.grade.split(' ');
  g.font = `700 26px ${FONT_MONO}`;
  g.fillStyle = light;
  g.fillText(grade!, cx, cy - 48);
  g.font = `600 113px ${FONT_COND}`;
  g.textBaseline = 'alphabetic';
  g.fillStyle = foilGradient(g, rarity, cx - 52, cy - 32, 98, 70);
  g.fillText(numeral!, cx, cy + 56);
  cartouche(g, rarity, ...NAMEPLATE.tab);
  g.fillStyle = foil;
  g.fill();
  g.fillStyle = '#090D14';
  g.font = `700 41px ${FONT_MONO}`;
  g.fillText(meta.label, cx, 257);
  g.restore();
}

function paintPlaque(g: PrintContext, spec: PlaqueSpec): void {
  const W = PLAQUE_W, H = PLAQUE_H;
  const { rarity, medium } = spec;
  const { text, caption, enamel, paper, foil: [, mid] } = EDITION[rarity];
  const serial = String(spec.serial).padStart(4, '0');
  const dark = rarity === 'epic' || rarity === 'mythic';
  const metallic = foilGradient(g, rarity, 4, 18, W, 224);
  const bg = g.createLinearGradient(0, H * 0.72, 754, -112);
  bg.addColorStop(0, paper[0]);
  bg.addColorStop(0.35, paper[1]);
  bg.addColorStop(0.72, paper[2]);
  bg.addColorStop(1, paper[1]);
  g.fillStyle = enamel;
  g.fillRect(0, 0, W, H);
  cartouche(g, rarity, 14, 14, 737, 272, 30);
  g.fillStyle = bg;
  g.fill();
  g.save();
  g.clip();
  g.globalAlpha = dark ? 0.105 : 0.085;
  mediumScreen(g, medium, 665, 140, dark ? mid : caption);
  g.globalAlpha = 1;
  drawGuilloche(g, 14, 14, 729, 272, dark ? 'rgba(255,244,211,0.12)' : 'rgba(25,34,41,0.1)', spec.id);
  paperFibres(g, W, H, spec.id, dark ? 'rgba(255,240,201,0.2)' : 'rgba(54,44,40,0.16)', 280);
  g.restore();
  // Outside keyline, inner reveal, proof line in the lower margin.
  cartouche(g, rarity, ...NAMEPLATE.paper);
  g.strokeStyle = metallic;
  g.lineWidth = 4;
  g.stroke();
  cartouche(g, rarity, 22, 22, 719, 255, 24);
  g.strokeStyle = dark ? mid : caption;
  g.lineWidth = 1.7;
  g.stroke();

  g.textBaseline = 'alphabetic';
  g.textAlign = 'left';
  mediumStamp(g, medium, 65, 58, 34, caption);
  g.fillStyle = caption;
  g.font = `700 32px ${FONT_MONO}`;
  const source = medium?.toUpperCase() || 'ARCHIVE';
  g.fillText(source, 97, 70, 230);
  const code = `VA  /  ${serial}`;
  const start = 113 + Math.min(g.measureText(source).width, 230);
  const end = 699 - g.measureText(code).width;
  g.textAlign = 'right';
  g.fillText(code, 714, 70);
  g.textAlign = 'left';
  g.save();
  g.globalAlpha = 0.65;
  const centre = (start + end) / 2;
  rule(g, caption, 2, start, 58, centre - 28, 58);
  rule(g, caption, 2, centre + 28, 58, end, 58);
  g.restore();
  if (spec.archetype) punch(g, spec.archetype, centre, 58, 35, caption);
  else polygon(g, caption, [centre - 11, 58], [centre, 47], [centre + 11, 58], [centre, 69]);

  // The large, uninterrupted name band is the only type competing with the art.
  g.fillStyle = rarity === 'mythic' ? foilGradient(g, rarity, 68, 0, 502, 224) : text;
  imprintName(g, spec, 46, 150, 669, 132);
  g.fillStyle = caption;
  const series = spec.series.toUpperCase();
  fitFont(g, series, '700', FONT_MONO, 35, 25, 663);
  g.fillText(series, 48, 258, 663);
  g.fillStyle = mid;
  microLine(g, `VERSUS // ARCHIVE  ·  CAVEAU 07  ·  ${serial}  ·  `, 36, 293, 690, 0, 7.5);
  gradeInsert(g, rarity);
  paperNoise(g, dark ? 4 : 7);
}

export interface FooterSpec {
  /** Null until the duel opens the file. */
  stats: Record<string, number> | null;
  keys: readonly string[];
  rarity: Rarity;
}

/** Archive rank letter of a stat. */
function rankOf(v: number): string {
  return v >= 90 ? 'S' : v >= 75 ? 'A' : v >= 60 ? 'B' : v >= 40 ? 'C' : 'D';
}

const sealedFooters = new Map<string, THREE.CanvasTexture>();

export function footerTexture(spec: FooterSpec, scale = 1): THREE.CanvasTexture {
  const sealed = spec.stats === null;
  const cacheKey = `${spec.rarity}|${spec.keys.join(',')}`;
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

const FOOTER_W = STAT_STRIP.w;
const FOOTER_H = STAT_STRIP.h;
function paintFooter(g: PrintContext, spec: FooterSpec): void {
  const { stats, keys, rarity } = spec;
  const { enamel, foil: [, mid, light] } = EDITION[rarity];
  const W = FOOTER_W, H = FOOTER_H;
  const pad = STAT_STRIP.pad, cell = statCell(keys.length);
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, enamel);
  bg.addColorStop(0.65, '#080B10');
  bg.addColorStop(1, enamel);
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'center';
  for (const [i, key] of keys.entries()) {
    const x = pad + i * cell;
    const cx = x + cell * 0.5;
    const value = stats && Math.max(0, Math.min(100, Math.round(stats[key] ?? 0)));
    const peak = value !== null && value >= 90;
    const tint = peak ? '#FFCE63' : mid;
    if (i) rule(g, '#65616A', 1.5, x, 14, x, H - 14);
    if (peak) {
      const field = g.createLinearGradient(0, 0, 0, H);
      field.addColorStop(0, 'rgba(255,182,32,0.28)');
      field.addColorStop(1, 'rgba(255,182,32,0)');
      g.fillStyle = field;
      g.fillRect(x + 2, 0, cell - 4, H);
      rule(g, tint, 4, x + 3, 5, x + cell - 3, 5);
    }
    g.fillStyle = peak ? '#FFE4A0' : light;
    g.font = `700 28px ${FONT_MONO}`;
    g.fillText(key.toUpperCase(), cx, 35);
    if (value === null) {
      // A sealed strip has neither a rank nor a lit gauge. All seven clasps are alike.
      g.save();
      g.translate(cx, 71);
      g.strokeStyle = g.fillStyle = mid;
      g.lineWidth = 5;
      g.beginPath();
      g.arc(0, -6, 11, Math.PI, 2 * Math.PI);
      g.lineTo(11, -1);
      g.stroke();
      cartouche(g, rarity, -17, -4, 34, 24, 5);
      g.fill();
      g.fillStyle = '#090B10';
      g.beginPath();
      g.arc(0, 5, 4, 0, Math.PI * 2);
      g.fill();
      g.fillRect(-2, 6, 4, 8);
      g.globalAlpha = 0.62;
      for (const s of [-1, 1]) rule(g, mid, 2, s * 25, 6, s * 48, 6);
      g.restore();
      continue;
    }
    g.fillStyle = peak ? '#FFF0BA' : '#FFF9EF';
    g.font = `600 58px ${FONT_COND}`;
    g.fillText(String(value), cx - 14, 90);
    g.font = `700 25px ${FONT_MONO}`;
    g.fillStyle = tint;
    g.fillText(rankOf(value), cx + 42, 87);
    const step = (cell - 30) / 20;
    const lit = Math.round(value / 5);
    for (let k = 0; k < 20; k++) {
      g.fillStyle = k < lit ? tint : '#413D41';
      g.fillRect(x + 15 + k * step, 100, step - 1, 6);
    }
  }
  paperNoise(g, 4);
}

/** Only a card in the hand bears a name on its back. Face-down cards in the
 * vault share one unmarked plate per edition and cannot spoil the next draw. */
export interface BackplateCert extends PlaqueSpec {
  overall: number | null;
}

const BACK_W = REVERSE.w;
const BACK_H = REVERSE.h;

export function backplateTexture(rarity: Rarity, cert?: BackplateCert): THREE.CanvasTexture {
  if (!cert) {
    const hit = backplates.get(rarity);
    if (hit) return hit;
  }
  // 4 × 480 × 800 base prints. The large certificate belongs to the held slab alone.
  const [canvas, g] = makeScaled(BACK_W, BACK_H, cert ? 2 : 0.625);
  paintBack(g, rarity, cert);
  const texture = toTexture(canvas);
  if (!cert) backplates.set(rarity, texture);
  return texture;
}

/** Facsimile signature, cut from the same stroke for a given archive number. */
function signCertificate(g: PrintContext, cert: BackplateCert, x: number, y: number): void {
  const rand = rng(cert.id + ':sig');
  g.save();
  g.translate(x, y);
  g.lineWidth = 2.2;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = EDITION[cert.rarity].foil[2];
  g.beginPath();
  g.moveTo(1, -6);
  g.bezierCurveTo(8, -54, 45, -41, 25, -14);
  g.bezierCurveTo(0, 17, -8, -5, 37, -8);
  let u = 25;
  for (let i = 0; i < 10; i++) {
    const h = 8 + rand() * (i % 3 === 0 ? 23 : 12);
    const w = 11 + rand() * 7;
    g.bezierCurveTo(u + 0.8 * w, -h, u + w, -h - 3, u + 0.57 * w, -4);
    g.bezierCurveTo(u + 0.4 * w, 5, u + 0.65 * w, 4, u + w, -6);
    u += w;
  }
  g.bezierCurveTo(u + 34, -26, u + 30, 11, 80, 9);
  g.bezierCurveTo(16, 8, 18, 12, 8, 19);
  g.stroke();
  g.restore();
}

function certificate(g: PrintContext, rarity: Rarity, cert?: BackplateCert): void {
  const meta = RARITY[rarity];
  const { enamel, foil: [, mid, light] } = EDITION[rarity];
  const foil = foilGradient(g, rarity, 90, 800, 595, 260);
  const { cx } = REVERSE;
  const x = 78, y = 790, w = 612, h = 360;
  cartouche(g, rarity, x, y, w, h, 32);
  g.fillStyle = enamel;
  g.fill();
  g.strokeStyle = foil;
  g.lineWidth = 3;
  g.stroke();
  cartouche(g, rarity, x + 8, y + 8, w - 16, h - 16, 26);
  g.lineWidth = 1.2;
  g.strokeStyle = mid;
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  if (!cert) {
    g.save();
    g.globalAlpha = 0.2;
    drawGuilloche(g, 106, 819, 556, 300, mid, rarity);
    g.restore();
    g.fillStyle = mid;
    g.font = `700 25px ${FONT_MONO}`;
    g.fillText('ARCHIVIO MULTIVERSALE', cx, 865);
    g.font = `800 74px ${FONT_DISPLAY}`;
    g.fillStyle = foil;
    g.fillText(meta.label, cx, 963, 530);
    g.font = `600 58px ${FONT_COND}`;
    g.fillText(meta.grade, cx, 1041);
    g.font = `700 21px ${FONT_MONO}`;
    g.fillStyle = light;
    g.fillText('C A V E A U   /   0 7', cx, 1111);
    return;
  }

  const serial = String(cert.serial).padStart(4, '0');
  g.fillStyle = mid;
  g.font = `700 22px ${FONT_MONO}`;
  g.textAlign = 'left';
  g.fillText('CERTIFICATO DI AUTENTICITÀ', 110, 843);
  g.textAlign = 'right';
  g.fillText(`N° ${serial}`, 655, 843);
  rule(g, mid, 1.6, 110, 858, 658, 858);
  g.fillStyle = light;
  imprintName(g, cert, 111, 912, 546, 79, true);
  const series = cert.series.toUpperCase();
  fitFont(g, series, '700', FONT_MONO, 25, 20, 544);
  g.textAlign = 'center';
  g.fillStyle = '#F1ECE4';
  g.fillText(series, cx, 992, 544);
  rule(g, mid, 1.6, 110, 1011, 658, 1011);

  mediumStamp(g, cert.medium, 128, 1047, 27, mid);
  g.font = `700 23px ${FONT_MONO}`;
  g.textAlign = 'left';
  g.fillStyle = mid;
  g.fillText(cert.medium?.toUpperCase() ?? 'ARCHIVE', 156, 1055, 181);
  g.fillText('OVERALL', 396, 1055);
  g.font = `600 40px ${FONT_COND}`;
  g.fillStyle = light;
  g.fillText(`${meta.label}  /  ${meta.grade}`, 110, 1113, 244);
  g.fillText(cert.overall === null ? 'SIGILLATO' : cert.overall.toFixed(1), 395, 1113, 152);
  g.fillStyle = mid;
  dataMatrix(g, cert.id, 566, 1031, 90, 16);

  g.save();
  g.fillStyle = light;
  barcode(g, cert.id, 121, 1172, 182, 28);
  if (cert.archetype) {
    g.save();
    g.translate(cx, 1187);
    ring(g, 29, 1.8, mid);
    for (const sx of [-1, 1]) rule(g, mid, 2, 35 * sx, 0, 46 * sx, 0);
    punch(g, cert.archetype, 0, 0, 36, light);
    g.restore();
  }
  signCertificate(g, cert, 440, 1200);
  g.restore();
}

function paintBack(g: PrintContext, rarity: Rarity, cert?: BackplateCert): void {
  const { w: W, h: H, cx, cy } = REVERSE;
  const { enamel, foil: [, mid, light] } = EDITION[rarity];
  const foil = foilGradient(g, rarity, 0, 190, W, 680);
  const bg = g.createRadialGradient(cx, cy, 10, cx, cy, 720);
  bg.addColorStop(0, enamel);
  bg.addColorStop(1, '#080910');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  // Fine diagonal machine hatching, clipped at both sides of the mat.
  g.save();
  cartouche(g, rarity, 30, 30, W - 60, H - 60, 75);
  g.clip();
  g.globalAlpha = 0.12;
  for (let i = -H; i < W; i += 9) rule(g, mid, 1.2, i, 0, i + H, H);
  g.restore();
  for (const [d, width] of [[20, 4], [32, 1.4], [50, 2.4], [56, 1]] as const) {
    cartouche(g, rarity, d, d, W - 2 * d, H - 2 * d, 99 - d);
    g.lineWidth = width;
    g.strokeStyle = foil;
    g.stroke();
  }
  // A pair of engraved leaves either side of the spindle. Their tips follow the
  // outside of the watch ring and keep the open space above the certificate.
  for (const s of [-1, 1]) {
    g.save();
    g.translate(cx, cy);
    g.scale(s, 1);
    for (const sy of [-1, 1]) {
      g.save();
      g.scale(1, sy);
      g.globalAlpha = 0.63;
      for (let k = 0; k < 8; k++) {
        const d = 6 * k;
        g.lineWidth = k === 0 ? 3.2 : 1;
        g.strokeStyle = foil;
        g.beginPath();
        g.moveTo(306 - d, 103 - d);
        if (rarity === 'rare') {
          g.bezierCurveTo(309 - d, 251, 102, 277 - d, 140, 284 - d);
        } else {
          g.lineTo(306 - d, 207 - d * 0.4);
          g.lineTo(222 - d * 0.4, 291 - d);
          g.lineTo(134 - d, 291 - d);
        }
        g.stroke();
      }
      g.restore();
    }
    g.restore();
  }
  // The text and the physical rings share a centre even as the close-up replaces the base print.
  reverseSeal(g, rarity, foil);
  g.fillStyle = light;
  microRing(g, 'VERSUS // ARCHIVE  ·  CAVEAU 07  ·  ', cx, cy, 187, 14);
  g.textBaseline = 'alphabetic';
  g.textAlign = 'center';
  g.fillStyle = foilGradient(g, rarity, 146, 50, 490, 92);
  g.font = `800 65px ${FONT_DISPLAY}`;
  g.fillText('VERSUS', cx, 126, 501);
  g.fillStyle = light;
  g.font = `700 26px ${FONT_MONO}`;
  g.fillText('A R C H I V E', cx, 168);
  for (const s of [-1, 1]) rule(g, mid, 2.2, cx + s * 122, 159, cx + s * 213, 159);
  certificate(g, rarity, cert);
  g.textAlign = 'left';
  g.fillStyle = mid;
  const marks = `VERSUS // ARCHIVE  ·  ${RARITY[rarity].label}  ·  ${RARITY[rarity].grade}  ·  `;
  microLine(g, marks, 41, 186, 903, Math.PI / 2, 10);
  microLine(g, marks, W - 41, H - 186, 903, -Math.PI / 2, 10);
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
    case 'back': paintBack(ctx, job.spec.rarity, job.spec); break;
  }
  return canvas.transferToImageBitmap();
}

const CAPTION_HEIGHT = 96;
const CAPTION_STEP = 128;
/** A clear gutter between captions keeps the lip out of neighbouring mip levels. */
export const CAPTION_FILL = CAPTION_HEIGHT / CAPTION_STEP;

/** The seven engraved captions share one texture. Row zero is at the bottom, as in the shader's UVs. */
export function engravingSheet(categories: readonly { code: string; label: string }[]): THREE.CanvasTexture {
  const [canvas, ctx] = makeScaled(512, CAPTION_STEP * categories.length, 2);
  categories.forEach(({ code, label }, i) => {
    ctx.save();
    ctx.translate(0, (categories.length - 1 - i) * CAPTION_STEP + (CAPTION_STEP - CAPTION_HEIGHT) / 2);
    paintEngraving(ctx, String(i + 1).padStart(2, '0'), code, label);
    ctx.restore();
  });
  return toTexture(canvas);
}

function paintEngraving(ctx: CanvasRenderingContext2D, index: string, code: string, label: string): void {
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
 * Single set of masks on the dial. Gold lettering on the navy vitreous enamel occupies the
 * outer ring. Two strokes a fraction apart give each cut on the steel a dark and a bright lip.
 * One revolution of the spindle is 360 degrees, the chapter ring has 144 divisions.
 */
export function dialLegendTexture(): THREE.CanvasTexture {
  const size = 1536;
  const [canvas, c] = makeCanvas(size, size);
  c.fillStyle = '#000';
  c.fillRect(0, 0, size, size);
  c.translate(size / 2, size / 2);
  const px = size / (2 * 0.905);
  c.scale(px / 1000, px / 1000);
  const tau = 2 * Math.PI;
  const stroke = (r: number, ink: string, w: number) => {
    c.strokeStyle = ink;
    c.lineWidth = w;
    c.beginPath();
    c.arc(0, 0, r, 0, tau);
    c.stroke();
  };
  c.globalCompositeOperation = 'lighter';
  // Eight fields, with clear lanes for the crosshair, the two pockets and the emitters.
  const cuts = new Path2D();
  for (let k = 0; k < 8; k++) {
    const theta = (k + 0.5) * tau / 8;
    for (let j = 0; j < 15; j++) {
      const t = j / 14;
      const a = theta + (t - 0.5) * 0.35;
      const radius = 471 - t * 43;
      const x = Math.cos(a) * radius, y = Math.sin(a) * radius;
      const r = 171 + 43 * t;
      const rot = a + (t - 0.5) * 0.205;
      cuts.moveTo(x + Math.cos(rot) * r, y + Math.sin(rot) * r);
      cuts.ellipse(x, y, r, 58 + 28 * (1 - t), rot, 0, tau);
    }
  }
  c.save();
  c.beginPath();
  c.arc(0, 0, 634, 0, tau);
  c.clip();
  c.lineWidth = 3.8;
  c.strokeStyle = '#ca0000';
  c.stroke(cuts);
  c.translate(1.6, 2.9);
  c.lineWidth = 2.7;
  c.strokeStyle = '#0000c7';
  c.stroke(cuts);
  c.restore();

  for (const r of [272, 279, 638, 652, 671, 807, 854]) {
    stroke(r, '#cf0000', 2.3);
    stroke(r - 2, '#0000ba', 1.7);
  }
  for (const r of [663, 680, 849]) stroke(r, '#00e800', 3.2);
  for (let i = 0; i < 144; i++) {
    const main = i % 12 === 0;
    const sub = i % 3 === 0;
    const w = main ? 6.5 : sub ? 4.2 : 2.2;
    const h = main ? 52 : sub ? 35 : 16;
    c.fillStyle = sub ? '#00ff00' : '#00c300';
    c.fillRect(-w / 2, -843, w, h);
    if (main) {
      c.beginPath();
      c.arc(0, -781, 5.3, 0, tau);
      c.fill();
    }
    c.rotate(tau / 144);
  }

  c.font = `660 57px ${FONT_MONO}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const legend = (word: string, theta: number, spacing: number, flip = false) => {
    const direction = flip ? -1 : 1;
    for (let i = 0; i < word.length; i++) {
      c.save();
      const a = theta + (i - (word.length - 1) / 2) * direction * spacing;
      c.rotate(a);
      c.translate(0, -739);
      if (flip) c.rotate(Math.PI);
      c.fillStyle = '#00ff00';
      c.fillText(word[i]!, 0, 0);
      c.restore();
    }
  };
  legend('CAVEAU 07', 0, 0.093);
  legend('ARCHIVE', Math.PI / 2, 0.114);
  legend('COMPARATIVO', Math.PI, 0.098, true);
  legend('VERSUS', -Math.PI / 2, 0.117);
  for (let i = 0; i < 4; i++) {
    c.save();
    c.rotate((i + 0.5) * tau / 4);
    c.fillStyle = '#00ef00';
    c.translate(0, -739);
    c.rotate(Math.PI * 0.12);
    c.fillRect(-13, -17, 7, 34);
    c.fillRect(4, -17, 7, 34);
    c.restore();
  }
  return toTexture(canvas, false);
}

/** Unrolled scale of the 72-tooth drive. Leave the repeat seam between the numbers. */
export function gearScaleTexture(): THREE.CanvasTexture {
  const w = 4032, h = 64;
  const [canvas, c] = makeCanvas(w, h);
  c.fillStyle = '#000';
  c.fillRect(0, 0, w, h);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = `600 43px ${FONT_COND}`;
  for (let j = 0; j < 144; j++) {
    const x = j * w / 144;
    const number = j % 12 === 6;
    if (number) {
      const degrees = ((j / 12 - 0.5 + 9) % 12) * 30;
      c.fillStyle = '#ffff00';
      c.fillText(String(degrees).padStart(3, '0'), x, 34, 65);
    } else if (Math.abs(j % 12 - 6) > 1) {
      const main = j % 4 === 2;
      c.fillStyle = main ? '#ff5800' : '#c90000';
      c.fillRect(x - (main ? 2 : 1.3), 9, main ? 4 : 2.6, main ? 43 : 21);
    }
  }
  const t = toTexture(canvas, false);
  t.wrapS = THREE.RepeatWrapping;
  t.name = 'pedestal:index';
  return t;
}

/** Etching plate, registered to the 1024 × 576 lettering of the original brass.
 * Red is the recess, green the bright wire in its bed, blue the polished edge.
 * Two samples per drawing unit keep the five fine lines distinct in a close shot. */
export function plaqueOverlayTexture(): THREE.CanvasTexture {
  const w = 1024, h = 576;
  const [canvas, c] = makeCanvas(w * 2, h * 2);
  c.fillStyle = '#000';
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.scale(2, 2);
  c.globalCompositeOperation = 'lighter';
  const rim = new Path2D();
  const r = 22, cut = 50;
  // A pair of right-angle shoulders at each corner leaves the fastener on solid metal.
  rim.moveTo(cut, r);
  rim.lineTo(w - cut, r); rim.lineTo(w - cut, r + 17);
  rim.lineTo(w - r, r + 17); rim.lineTo(w - r, h - r - 17);
  rim.lineTo(w - cut, h - r - 17); rim.lineTo(w - cut, h - r);
  rim.lineTo(cut, h - r); rim.lineTo(cut, h - r - 17);
  rim.lineTo(r, h - r - 17); rim.lineTo(r, r + 17);
  rim.lineTo(cut, r + 17);
  rim.closePath();
  const trace = (path: Path2D, width: number, colour: string) => {
    c.strokeStyle = colour;
    c.lineWidth = width;
    c.stroke(path);
  };
  trace(rim, 25, '#0000d1');
  trace(rim, 22.5, '#ff0000');
  // Pass the same scalloped wire around each side. Taper both ends of a run onto
  // a narrow connecting wire at the corner so the waves never break the channel.
  trace(rim, 1.4, '#003a00');
  for (const [x, y, angle, run] of [
    [cut, r, 0, w - 2 * cut], [w - r, r + 17, Math.PI / 2, h - 2 * (r + 17)],
    [w - cut, h - r, Math.PI, w - 2 * cut], [r, h - r - 17, -Math.PI / 2, h - 2 * (r + 17)],
  ] as const) {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    const paths = new Path2D();
    for (let k = -2; k <= 2; k++) {
      paths.moveTo(0, 0);
      for (let i = 0; i <= run; i++) {
        const a = i / run * Math.round(run / 36) * 2 * Math.PI;
        const spread = Math.min(1, (run - i) / 18, i / 18);
        paths.lineTo(i, (k * 2.82 + Math.sin(a + k * 0.63) * 1.86) * spread);
      }
    }
    trace(paths, 1.18, '#00ff00');
    c.restore();
  }

  // The maker's stamp is struck with the same die as the double slash on the room.
  const stamp = new Path2D();
  stamp.arc(512, 97, 30, 0, Math.PI * 2);
  stamp.moveTo(151, 97); stamp.lineTo(466, 97);
  stamp.moveTo(558, 97); stamp.lineTo(873, 97);
  const slash = new Path2D();
  for (const x of [501, 513]) {
    slash.moveTo(x, 112);
    slash.lineTo(x + 10, 82);
  }
  const strike = (col: string) => {
    trace(stamp, 3.2, col);
    trace(slash, 5.2, col);
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = '710 29px ' + FONT_MONO;
    c.fillStyle = col;
    c.fillText('CAVEAU 07 — DRAFT COMPARATIVO MULTIVERSALE', w / 2, 461, w - 216);
  };
  c.save();
  c.translate(0, 1.55);
  strike('#000099');
  c.restore();
  strike('#ff0000');
  const sheet = toTexture(canvas, false);
  sheet.name = 'table:hallmark';
  return sheet;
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
 * Fit long engravings without reducing letter height. At the smallest size,
 * compress the wide Syne glyphs by up to 22% (e.g. SQUADRA ROSSA) before
 * ellipsizing the name. The seat number and TU always stay legible.
 */
function railTexture(parts: readonly string[], shrink: number, colorHex: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(RAIL_W, RAIL_H);
  const maxW = RAIL_W - 2 * RAIL_PAD;
  let text = railLabel(...parts);
  fitFont(ctx, text, '800', FONT_DISPLAY, RAIL_MAX_SIZE, RAIL_MIN_SIZE, maxW);
  const chars = Array.from(parts[shrink] ?? '');
  const lineLimit = maxW / .78;
  while (chars.length > 1 && ctx.measureText(text).width > lineLimit) {
    chars.pop();
    const cut = `${chars.join('').trimEnd()}…`;
    text = railLabel(...parts.map((p, i) => (i === shrink ? cut : p)));
  }
  ctx.clearRect(0, 0, RAIL_W, RAIL_H);
  ctx.fillStyle = colorHex;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'center';
  ctx.fillText(text, RAIL_W / 2, RAIL_H / 2 + 4, maxW);
  return toTexture(c);
}

/**
 * Side decal in front of a player's panel: "P1 · VERMIGLIO", "P2 · BETA · TU". Shrinks to fit the 768×128 canvas;
 * past the minimum size only `name` is ellipsized, so the seat and the "TU" tag always survive. Transparent bg.
 */
export function sideDecalTexture(seat: string, name: string, tail: string, colorHex: string): THREE.CanvasTexture {
  return railTexture([seat, name, tail], 1, colorHex);
}
