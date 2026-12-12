#!/usr/bin/env node
/**
 * Builds the table's PBR texture set from the "VERSUS ARCHIVE // CAVEAU 07" master pack (the folder that holds
 * `textures_extracted_pbr/`, `references/`, `specs/`). The pack's 1024² baselines are crops of a material sheet,
 * so each one is adapted to how the engine maps it:
 *
 *   chassis / cream / knurl  tileable crops (frame, screws, rivet and LED strips cut away), baked lighting
 *                            flattened, albedo re-centred on the spec's base colour. Mapped in world space.
 *   plaque                   16:9 band of the etched brass, the "//" filled with vermilion / cobalt enamel.
 *   glass_p1 / glass_p2      circuit glass, as is.
 *   dial                     the inner disc of the mechanism; the legend ring (unreadable in the baseline) is
 *                            filled with the lathe-turned steel next to it, the engine engraves its own legend.
 *   cardback                 768×1280 card back: the foil frame kept at its own scale (only the straight middle
 *                            of the sides is stretched), over a mirror-tiled field of the cardstock.
 *
 * Output: public/assets/textures/table/*.webp (+ a copy of the spec and references in docs/art-pack/).
 * Usage:  node scripts/build-table-textures.mjs <pack-dir>
 */
import sharp from 'sharp';
import { mkdirSync, existsSync, copyFileSync, readdirSync, statSync } from 'node:fs';
import { resolve, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const pack = process.argv[2] ? resolve(process.argv[2]) : null;
if (!pack || !existsSync(join(pack, 'textures_extracted_pbr'))) {
  console.error('Usage: node scripts/build-table-textures.mjs <pack-dir>   (the folder holding textures_extracted_pbr/)');
  process.exit(1);
}
const SRC = join(pack, 'textures_extracted_pbr');
const OUT = resolve(root, 'public/assets/textures/table');
const DOCS = resolve(root, 'docs/art-pack');
mkdirSync(OUT, { recursive: true });
mkdirSync(join(DOCS, 'references'), { recursive: true });

const SETS = {
  chassis: '01_chassis_metal_brushed_gunmetal',
  cream: '02_panel_base_warm_cream_composite',
  brass: '03_ornament_aged_etched_brass',
  glassP1: '04_p1_vermiglio_emissive_red_circuit',
  glassP2: '05_p2_cobalto_emissive_blue_circuit',
  dial: '06_mechanism_engraved_radial_steel',
  front: '07_front_trim_knurled_dark_metal_led',
  card: '08_card_substrate_textured_matte_foil',
};

/* ── tiny raster helpers (8-bit, 1 or 3 channels) ───────────────────────── */
const img = (w, h, c, data = new Uint8ClampedArray(w * h * c)) => ({ w, h, c, data });

async function load(set, map, channels) {
  let s = sharp(join(SRC, set, `${map}.png`)).removeAlpha();
  s = channels === 1 ? s.greyscale() : s.toColourspace('srgb');
  const { data, info } = await s.raw().toBuffer({ resolveWithObject: true });
  if (info.channels === channels) return img(info.width, info.height, channels, new Uint8ClampedArray(data));
  // a grey file asked as RGB (or the reverse): spread / take the first channel
  const out = img(info.width, info.height, channels);
  for (let i = 0, n = info.width * info.height; i < n; i++) {
    for (let k = 0; k < channels; k++) out.data[i * channels + k] = data[i * info.channels + Math.min(k, info.channels - 1)];
  }
  return out;
}

const raw = (a) => sharp(Buffer.from(a.data.buffer, a.data.byteOffset, a.data.length), { raw: { width: a.w, height: a.h, channels: a.c } });
const back = async (s, c) => {
  // single-channel pipelines are pinned to b-w: sharp would otherwise hand a grey raw buffer back as sRGB
  const { data, info } = await (c === 1 ? s.toColourspace('b-w') : s).raw().toBuffer({ resolveWithObject: true });
  if (info.channels === c) return img(info.width, info.height, c, new Uint8ClampedArray(data));
  const out = img(info.width, info.height, c);
  for (let i = 0, n = info.width * info.height; i < n; i++) {
    for (let k = 0; k < c; k++) out.data[i * c + k] = data[i * info.channels + Math.min(k, info.channels - 1)];
  }
  return out;
};

function crop(a, x, y, w, h) {
  const out = img(w, h, a.c);
  for (let j = 0; j < h; j++) {
    const from = ((y + j) * a.w + x) * a.c;
    out.data.set(a.data.subarray(from, from + w * a.c), j * w * a.c);
  }
  return out;
}

const resize = (a, w, h) => back(raw(a).resize(w, h, { fit: 'fill', kernel: 'lanczos3' }), a.c);
const blur = (a, sigma) => back(raw(a).blur(sigma), a.c);

function vstack(parts) {
  const w = parts[0].w;
  const c = parts[0].c;
  const out = img(w, parts.reduce((s, p) => s + p.h, 0), c);
  let off = 0;
  for (const p of parts) {
    out.data.set(p.data, off);
    off += p.data.length;
  }
  return out;
}

function means(a) {
  const m = new Array(a.c).fill(0);
  for (let i = 0; i < a.data.length; i++) m[i % a.c] += a.data[i];
  return m.map((v) => v / (a.data.length / a.c));
}

/** Removes the baked low-frequency lighting (divide by a wide blur) and re-centres each channel on `target`. */
async function flatten(a, sigma, target = null) {
  const low = await blur(a, sigma);
  const out = img(a.w, a.h, a.c);
  const t = target ?? means(a);
  for (let i = 0; i < a.data.length; i++) out.data[i] = (a.data[i] / Math.max(1, low.data[i])) * t[i % a.c];
  return out;
}

/** Stretches a data map so its 1st..99th percentiles span 0..255 (the shader maps that onto the spec's range). */
function normalizeRange(a) {
  const hist = new Uint32Array(256);
  for (let i = 0; i < a.data.length; i++) hist[a.data[i]]++;
  const at = (q) => {
    let acc = 0;
    for (let v = 0; v < 256; v++) {
      acc += hist[v];
      if (acc >= q * a.data.length) return v;
    }
    return 255;
  };
  const lo = at(0.01);
  const hi = Math.max(lo + 1, at(0.99));
  const out = img(a.w, a.h, a.c);
  for (let i = 0; i < a.data.length; i++) out.data[i] = ((a.data[i] - lo) / (hi - lo)) * 255;
  return out;
}

function pack3(r, g, b) {
  const out = img(r.w, r.h, 3);
  for (let i = 0, n = r.w * r.h; i < n; i++) {
    out.data[i * 3] = r.data[i];
    out.data[i * 3 + 1] = g.data[i];
    out.data[i * 3 + 2] = b.data[i];
  }
  return out;
}

const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const report = [];

async function save(a, name, quality = 88) {
  const file = join(OUT, `${name}.webp`);
  await raw(a).webp({ quality, smartSubsample: true, effort: 5 }).toFile(file);
  report.push(`${name}.webp  ${a.w}×${a.h}  ${(statSync(file).size / 1024).toFixed(0)} KB  mean ${means(a).map((v) => v.toFixed(0)).join(',')}`);
}

/* ── tileable, world-mapped surfaces: albedo + AHR (R = AO, G = height, B = roughness) ───────────────── */
// height rides the green channel: WebP keeps luma at full resolution and green carries most of it
async function tileable(set, name, rect, base, sigma) {
  const [x, y, w, h] = rect;
  const cut = async (map, ch) => crop(await load(set, map, ch), x, y, w, h);
  await save(await flatten(await cut('albedo', 3), sigma, hex(base)), `${name}_albedo`);
  const ao = await flatten(await cut('ao', 1), sigma, [235]);
  const height = await flatten(await cut('height', 1), sigma, [128]);
  const rough = normalizeRange(await flatten(await cut('roughness', 1), sigma));
  await save(pack3(ao, height, rough), `${name}_ahr`, 90);
}

/* ── UV-mapped surfaces: albedo + normal + ORM (R = AO, G = roughness, B = metallic) ─────────────────── */
async function uvSet(set, name, edit, withEmissive = false) {
  const albedo = await edit(await load(set, 'albedo', 3), 'albedo');
  const normal = await edit(await load(set, 'normal', 3), 'normal');
  const orm = await edit(pack3(await load(set, 'ao', 1), await load(set, 'roughness', 1), await load(set, 'metallic', 1)), 'orm');
  await save(albedo, `${name}_albedo`);
  await save(normal, `${name}_normal`, 92);
  await save(orm, `${name}_orm`);
  if (withEmissive) await save(await edit(await load(set, 'emissive', 3), 'emissive'), `${name}_emissive`, 90);
}

/* ── plaque: enamel "//" ───────────────────────────────────────────────── */
/** Anti-aliased convex quad fill (3×3 coverage). `write(i, coverage)` receives the pixel's data index. */
function fillQuad(a, pts, write) {
  const inside = (px, py) => {
    let sign = 0;
    for (let i = 0; i < 4; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[(i + 1) % 4];
      const cr = (x1 - x0) * (py - y0) - (y1 - y0) * (px - x0);
      if (cr !== 0) {
        if (sign === 0) sign = Math.sign(cr);
        else if (Math.sign(cr) !== sign) return false;
      }
    }
    return true;
  };
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  for (let y = Math.floor(Math.min(...ys)); y <= Math.ceil(Math.max(...ys)); y++) {
    for (let x = Math.floor(Math.min(...xs)); x <= Math.ceil(Math.max(...xs)); x++) {
      let cov = 0;
      for (let sy = 0; sy < 3; sy++) for (let sx = 0; sx < 3; sx++) if (inside(x + (sx + 0.5) / 3, y + (sy + 0.5) / 3)) cov++;
      if (cov) write((y * a.w + x) * a.c, cov / 9);
    }
  }
}

// the two strokes of the etched "//" (source pixels, measured on the baseline): 16 px of lean over 48 px of height
const SLASH = (dx) => [
  [261 + dx, 574],
  [275.5 + dx, 574],
  [255.5 + dx, 634],
  [241 + dx, 634],
];
const ENAMEL = [
  { quad: SLASH(0), rgb: hex('#E83828') },
  { quad: SLASH(43), rgb: hex('#1D5BFF') },
];
const PLAQUE_Y = 256; // 16:9 band: rows 256..832 of the square baseline
const PLAQUE_H = 576;

async function plaqueEdit(a, kind) {
  if (kind !== 'normal') {
    for (const e of ENAMEL) {
      fillQuad(a, e.quad, (i, cov) => {
        // enamel: flat colour; in the ORM a glossy dielectric (AO 255, roughness 0.3, metal 0)
        const v = kind === 'albedo' ? e.rgb : [255, 76, 0];
        for (let k = 0; k < 3; k++) a.data[i + k] = a.data[i + k] * (1 - cov) + v[k] * cov;
      });
    }
  }
  return crop(a, 0, PLAQUE_Y, a.w, PLAQUE_H);
}

/* ── dial: legend ring filled with the turned steel next to it ──────────── */
const DIAL = { cx: 512, cy: 512, r0: 215, r1: 244, shift: 42, half: 290, out: 768 };

function sampleBilinear(a, x, y, k) {
  const x0 = Math.max(0, Math.min(a.w - 2, Math.floor(x)));
  const y0 = Math.max(0, Math.min(a.h - 2, Math.floor(y)));
  const fx = x - x0;
  const fy = y - y0;
  const p = (xx, yy) => a.data[(yy * a.w + xx) * a.c + k];
  return (p(x0, y0) * (1 - fx) + p(x0 + 1, y0) * fx) * (1 - fy) + (p(x0, y0 + 1) * (1 - fx) + p(x0 + 1, y0 + 1) * fx) * fy;
}

async function dialEdit(a) {
  const out = img(a.w, a.h, a.c, new Uint8ClampedArray(a.data));
  const { cx, cy, r0, r1, shift } = DIAL;
  for (let y = cy - r1 - 2; y <= cy + r1 + 2; y++) {
    for (let x = cx - r1 - 2; x <= cx + r1 + 2; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const r = Math.hypot(dx, dy);
      if (r < r0 || r > r1) continue;
      // same angle, one ring inwards (lathe marks are concentric, so the copy lines up); next to the horizontal
      // axis the source would land in the stand's slot, so it is taken up to 8° off the axis instead
      const d = Math.atan2(dy, Math.abs(dx));
      const ad = (Math.abs(d) * 180) / Math.PI;
      const k = ad >= 7 ? 0 : ad <= 3 ? 1 : (7 - ad) / 4;
      const d2 = d + ((k * 8 * Math.PI) / 180) * (d >= 0 ? 1 : -1);
      const rs = r - shift;
      const sx = cx + (dx >= 0 ? 1 : -1) * Math.cos(d2) * rs;
      const sy = cy + Math.sin(d2) * rs;
      const feather = Math.min(1, (r - r0) / 2, (r1 - r) / 2);
      const i = (y * a.w + x) * a.c;
      for (let c = 0; c < a.c; c++) out.data[i + c] = a.data[i + c] * (1 - feather) + sampleBilinear(a, sx, sy, c) * feather;
    }
  }
  const side = DIAL.half * 2;
  return resize(crop(out, DIAL.cx - DIAL.half, DIAL.cy - DIAL.half, side, side), DIAL.out, DIAL.out);
}

/* ── card back: 768×1280 ───────────────────────────────────────────────── */
const CARD = { W: 768, H: 1280, band: 300, patch0: 100, patch: 568 };

/** Vertical 3-slice of the (768² scaled) baseline: both ends at their own scale, the straight middle stretched. */
async function slice3(a) {
  const s = await resize(a, CARD.W, CARD.W);
  const mid = CARD.W - 2 * CARD.band;
  return vstack([
    crop(s, 0, 0, CARD.W, CARD.band),
    await resize(crop(s, 0, CARD.band, CARD.W, mid), CARD.W, CARD.H - 2 * CARD.band),
    crop(s, 0, CARD.W - CARD.band, CARD.W, CARD.band),
  ]);
}

/** Mirror-tiles the clean cardstock inside the frame over the whole card (normal maps flip with the mirror). */
async function cardstock(a, isNormal) {
  const s = await resize(a, CARD.W, CARD.W);
  const out = img(CARD.W, CARD.H, a.c);
  const n = CARD.patch;
  const fold = (v) => {
    const p = (((v - CARD.patch0) % (2 * n)) + 2 * n) % (2 * n);
    return p >= n ? [2 * n - 1 - p, true] : [p, false];
  };
  for (let y = 0; y < CARD.H; y++) {
    const [sy, my] = fold(y);
    for (let x = 0; x < CARD.W; x++) {
      const [sx, mx] = fold(x);
      const from = ((CARD.patch0 + sy) * s.w + CARD.patch0 + sx) * a.c;
      const to = (y * CARD.W + x) * a.c;
      for (let k = 0; k < a.c; k++) out.data[to + k] = s.data[from + k];
      if (isNormal) {
        if (mx) out.data[to] = 255 - out.data[to];
        if (my) out.data[to + 1] = 255 - out.data[to + 1];
      }
    }
  }
  return out;
}

async function buildCardBack() {
  const set = SETS.card;
  const metal = await slice3(await load(set, 'metallic', 1));
  const soft = await blur(metal, 1.0);
  const mask = new Float32Array(CARD.W * CARD.H);
  for (let i = 0; i < mask.length; i++) mask[i] = Math.max(0, Math.min(1, (soft.data[i] - 25) / 90));

  const mix = (stock, frame, norm = false) => {
    const out = img(CARD.W, CARD.H, 3);
    for (let i = 0; i < mask.length; i++) {
      const m = mask[i];
      let v = [0, 1, 2].map((k) => stock.data[i * 3 + k] * (1 - m) + frame.data[i * 3 + k] * m);
      if (norm) {
        const n = v.map((c) => c / 127.5 - 1);
        const l = Math.hypot(...n) || 1;
        v = n.map((c) => (c / l + 1) * 127.5);
      }
      for (let k = 0; k < 3; k++) out.data[i * 3 + k] = v[k];
    }
    return out;
  };

  const albedo = await load(set, 'albedo', 3);
  await save(mix(await flatten(await cardstock(albedo, false), 70), await slice3(albedo)), 'cardback_albedo');
  const normal = await load(set, 'normal', 3);
  await save(mix(await cardstock(normal, true), await slice3(normal), true), 'cardback_normal', 92);

  // ORM from the spec: fibrous cardstock (roughness 0.86, metal 0) under gold foil (roughness 0.22, metal 0.94);
  // the baseline's own roughness only adds the paper's grain
  const ao = await cardstock(await load(set, 'ao', 1), false);
  const grain = await cardstock(await load(set, 'roughness', 1), false);
  const gMean = means(grain)[0];
  const orm = img(CARD.W, CARD.H, 3);
  for (let i = 0; i < mask.length; i++) {
    const m = mask[i];
    orm.data[i * 3] = ao.data[i] * (1 - m) + 255 * m;
    orm.data[i * 3 + 1] = (219 + (grain.data[i] - gMean) * 0.6) * (1 - m) + 56 * m;
    orm.data[i * 3 + 2] = 240 * m;
  }
  await save(orm, 'cardback_orm');
}

/* ── run ───────────────────────────────────────────────────────────────── */
// rect = [x, y, w, h] in the 1024² baseline: clear of the chassis frame + Torx screws, the cream rivet, the LED strips
await tileable(SETS.chassis, 'chassis', [32, 128, 768, 768], '#2B3036', 64);
await tileable(SETS.cream, 'cream', [40, 40, 768, 768], '#D8D2C5', 64);
await tileable(SETS.front, 'knurl', [0, 326, 1024, 368], '#22262B', 48);
await uvSet(SETS.brass, 'plaque', plaqueEdit);
const glass = (a) => resize(a, 768, 768);
await uvSet(SETS.glassP1, 'glass_p1', glass, true);
await uvSet(SETS.glassP2, 'glass_p2', glass, true);
await uvSet(SETS.dial, 'dial', dialEdit);
await buildCardBack();

// the pack's spec and reference renders travel with the repo (art direction of the table)
for (const f of ['AI_MASTER_SPEC.md', 'EXTERNAL_AI_PROMPT.txt', 'specs/material_spec.json', 'specs/table_layout_coordinates.json']) {
  const from = join(pack, f);
  if (existsSync(from)) copyFileSync(from, join(DOCS, f.split('/').pop()));
}
const refs = join(pack, 'references');
if (existsSync(refs)) {
  for (const f of readdirSync(refs)) {
    if (!/\.(png|jpe?g|webp)$/i.test(f)) continue;
    await sharp(join(refs, f))
      .resize({ width: 1920, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toFile(join(DOCS, 'references', f.replace(/\.\w+$/, '.webp')));
  }
}

console.log(report.join('\n'));
console.log(`\n${report.length} textures → ${OUT}`);
