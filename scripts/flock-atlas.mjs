#!/usr/bin/env node
/**
 * Bakes the whole archive on one sheet: the print of the cards of the flock (`src/vfx/cards/Flock.ts`). One small
 * card per character: the head and shoulders of its portrait, cut out over a plain ground in the character's own
 * colours, in a thin frame of its rarity's metal.
 *
 *   public/assets/textures/flock/archive-<hash>.webp   the sheet, `COLS` cards to a row
 *   src/data/flockAtlas.json                           its name, its grid, who is in which cell, the mean colour of
 *                                                      each print (the mosaic of the champion is built from them)
 *
 * The name of the file carries the hash of what is in it and the index is written with it, so the two can never be of
 * different days. Run it again when the roster or the portraits change: until then a new character just has no card.
 *
 * Usage:  node scripts/flock-atlas.mjs [preview.jpg]
 */
import sharp from 'sharp';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const THUMBS = join(root, 'public/assets/portraits/thumb');
const OUT = join(root, 'public/assets/textures/flock');
const INDEX = join(root, 'src/data/flockAtlas.json');

const COLS = 28;
/** Sides of a card on the sheet, in pixels: multiples of 16, so four mip levels never mix two neighbours. */
const CW = 80;
const CH = 112;
/** The metal round the print, and the dark line that sets it off. */
const FRAME = 3.4;
const REBATE = 1.1;
/** How tall a face stands in the print, and where its centre is. */
const FACE = 0.37;
const FACE_Y = 0.43;
const QUALITY = 62;
/** Cards made at a time. */
const BATCH = 16;

const METAL = { common: '#C3C8D0', rare: '#CF8850', epic: '#86AED6', mythic: '#F0C25A' };
/** The paper under the character, by rarity, and how much of the character's colour is in it. */
const PAPER = { common: ['#7C8087', 0.5], rare: ['#7A624A', 0.55], epic: ['#4F5E78', 0.55], mythic: ['#3A3238', 0.62] };

const roster = JSON.parse(readFileSync(join(root, 'src/data/roster.json'), 'utf8'));
const frames = JSON.parse(readFileSync(join(root, 'src/data/portraitFrames.json'), 'utf8'));

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => '#' + c.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('');
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
const luma = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
/** The same colour at another brightness (0..1). */
const at = (c, l) => {
  const k = l / Math.max(0.02, luma(c));
  const up = c.map((v) => v * k);
  const over = Math.max(...up);
  // what a channel cannot hold goes to the others: it pales instead of changing hue
  return over <= 255 ? up : mix(up.map((v) => (v * 255) / over), [255, 255, 255], Math.min(1, (over - 255) / 420));
};

/** The part of a portrait that goes on the card, in pixels. */
function cropOf(id, w, h, alpha) {
  const face = frames[id]?.face;
  const slim = (CW / CH) * (h / w);
  if (face) {
    const [fx, fy, size] = face;
    const ch = Math.min(1, Math.max(0.46, size / FACE));
    const cw = ch * slim;
    return [Math.min(1 - cw, Math.max(0, fx - cw / 2)), Math.min(1 - ch, Math.max(0, fy - ch * FACE_Y)), cw, ch];
  }
  // no face to centre on (a mascot, a monster): all of it, from its own outline
  let [x0, y0, x1, y1] = [w, h, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (alpha[y * w + x] > 96) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  const ch = Math.min(1, Math.max(0.5, ((y1 - y0) / h) * 1.06, ((x1 - x0) / w / slim) * 0.94));
  const cw = ch * slim;
  return [
    Math.min(1 - cw, Math.max(0, (x0 + x1) / 2 / w - cw / 2)),
    Math.min(1 - ch, Math.max(0, (y0 + y1) / 2 / h - ch / 2)),
    cw,
    ch,
  ];
}

async function card(c) {
  const file = join(THUMBS, `${c.id}.webp`);
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  const alpha = new Uint8Array(w * h);
  const sum = [0, 0, 0];
  let seen = 0;
  for (let i = 0; i < w * h; i++) {
    alpha[i] = data[i * 4 + 3];
    if (alpha[i] < 128) continue;
    seen++;
    for (let k = 0; k < 3; k++) sum[k] += data[i * 4 + k];
  }
  const figure = luma(sum.map((v) => v / Math.max(1, seen)));

  // the ground: the character's colour, darker or lighter than the character so that its outline reads at any size
  const [paper, tint] = PAPER[c.rarity];
  const first = mix(rgb(paper), rgb(c.vfx.primaryColor), tint);
  const second = mix(rgb(paper), rgb(c.vfx.secondaryColor), tint);
  const lift = figure < 0.34 ? 0.56 : figure < 0.5 ? 0.44 : 0.3;
  const glow = hex(at(first, lift));
  const deep = hex(at(mix(first, second, 0.55), lift * 0.42));
  const ground = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CW}" height="${CH}">
      <defs><radialGradient id="g" cx=".5" cy=".4" r=".78"><stop offset="0" stop-color="${glow}"/><stop offset="1" stop-color="${deep}"/></radialGradient></defs>
      <rect width="${CW}" height="${CH}" fill="url(#g)"/></svg>`,
  );
  const metal = rgb(METAL[c.rarity]);
  const f = FRAME;
  const band = Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${CW}" height="${CH}">
      <defs>
        <linearGradient id="m" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stop-color="${hex(at(metal, Math.min(0.96, luma(metal) * 1.22)))}"/><stop offset=".5" stop-color="${hex(metal)}"/>
          <stop offset="1" stop-color="${hex(at(metal, luma(metal) * 0.8))}"/></linearGradient>
        <linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset=".72" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".42"/></linearGradient>
      </defs>
      <rect width="${CW}" height="${CH}" fill="url(#s)"/>
      <rect x="${f + REBATE / 2}" y="${f + REBATE / 2}" width="${CW - 2 * f - REBATE}" height="${CH - 2 * f - REBATE}" rx="2.4" fill="none" stroke="#0B0A0C" stroke-width="${REBATE}"/>
      <path fill="url(#m)" fill-rule="evenodd" d="M0 0H${CW}V${CH}H0Z M${f + 2} ${f}H${CW - f - 2}a2 2 0 0 1 2 2V${CH - f - 2}a2 2 0 0 1 -2 2H${f + 2}a2 2 0 0 1 -2 -2V${f + 2}a2 2 0 0 1 2 -2Z"/>
    </svg>`,
  );

  const [cx, cy, cw, ch] = cropOf(c.id, w, h, alpha);
  const left = Math.round(cx * w);
  const top = Math.round(cy * h);
  const figureLayer = await sharp(file)
    .extract({ left, top, width: Math.min(w - left, Math.round(cw * w)), height: Math.min(h - top, Math.round(ch * h)) })
    .resize(CW, CH, { fit: 'fill', kernel: 'lanczos3' })
    .png()
    .toBuffer();
  const picture = await sharp(ground).composite([{ input: figureLayer }]).removeAlpha().png().toBuffer();
  // the mean of the print alone, without its frame
  const inner = await sharp(picture).extract({ left: 5, top: 5, width: CW - 10, height: CH - 10 }).stats();
  const pixels = await sharp(picture).composite([{ input: band }]).removeAlpha().raw().toBuffer();
  return { pixels, tone: hex(inner.channels.slice(0, 3).map((k) => k.mean)).slice(1) };
}

const cast = roster.filter((c) => existsSync(join(THUMBS, `${c.id}.webp`)));
const rows = Math.ceil(cast.length / COLS);
const W = COLS * CW;
const H = rows * CH;
const sheet = Buffer.alloc(W * H * 3, 10);
const tones = [];
for (let first = 0; first < cast.length; first += BATCH) {
  const cards = await Promise.all(cast.slice(first, first + BATCH).map(card));
  for (const { pixels, tone } of cards) {
    const i = tones.push(tone) - 1;
    const x = (i % COLS) * CW;
    const y = Math.floor(i / COLS) * CH;
    for (let r = 0; r < CH; r++) pixels.copy(sheet, ((y + r) * W + x) * 3, r * CW * 3, (r + 1) * CW * 3);
  }
}

const raw = { raw: { width: W, height: H, channels: 3 } };
const file = await sharp(sheet, raw).webp({ quality: QUALITY, effort: 6, smartSubsample: true }).toBuffer();
const version = createHash('sha256').update(file).update(cast.map((c) => c.id).join()).digest('hex').slice(0, 8);
const name = `archive-${version}.webp`;
mkdirSync(OUT, { recursive: true });
for (const old of readdirSync(OUT)) if (/^archive-.*\.webp$/.test(old) && old !== name) rmSync(join(OUT, old));
writeFileSync(join(OUT, name), file);
writeFileSync(
  INDEX,
  JSON.stringify({ image: `/assets/textures/flock/${name}`, cols: COLS, rows, width: W, height: H, ids: cast.map((c) => c.id), tones: tones.join('') }) + '\n',
);
if (process.argv[2]) await sharp(sheet, raw).jpeg({ quality: 88 }).toFile(process.argv[2]);
console.log(`${name}: ${cast.length} cards, ${W}x${H}, ${(file.length / 1024).toFixed(0)} KB (${roster.length - cast.length} without a thumbnail)`);
