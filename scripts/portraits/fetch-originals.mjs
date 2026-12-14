#!/usr/bin/env node
/**
 * Portrait pipeline, step 1: the originals.
 *
 * Downloads every portrait's source image (scripts/portrait-sources.json: url, then alternates) at full size into
 * .cache/portraits/src/<id>.png, and finds where the shipped 640×768 portrait sat in it: the old fetch
 * (scripts/fetch-portraits.mjs) applied an art-directed crop, trimmed the margins and cover-fitted the rest. That
 * box is what the mythic cutscenes were calibrated on (eyes, mouths, focus points in fractions of the portrait), so
 * the new framing must be able to map the old fractions onto the new picture.
 *
 * The calibration was done once, against the 640×768 portraits that shipped before the studio (`--calibrate`, which
 * needs those files in public/assets/portraits/): re-running the old crop had to give back the same picture. Its
 * result is kept in scripts/portraits/legacy.json, so a normal run only downloads each recorded source and checks
 * its size. A source that matched nothing is kept in scripts/portraits/fallback/ (the old portrait itself).
 * A character added later has no old frame: its sources come from scripts/portrait-sources.json (url, crop).
 *
 * Output: .cache/portraits/src/<id>.png, .cache/portraits/legacy.json
 *   { "<id>": { "file", "url", "w", "h", "region": [x, y, w, h], "legacy": [x, y, w, h] | null } }
 *   region: the art-directed crop (the part of the source the character may use), legacy: the old 640×768 frame,
 *   both in source pixels.
 *
 * Usage: node scripts/portraits/fetch-originals.mjs [--only id1,id2] [--force] [--calibrate]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const SHIPPED = resolve(root, 'public/assets/portraits');
const CACHE = resolve(root, '.cache/portraits');
const SRC = resolve(CACHE, 'src');
const OUT = resolve(CACHE, 'legacy.json');
const W = 640;
const H = 768;
const UA = 'VersusArchiveAssetFetcher/1.0 (+local game build)';
/** mean absolute difference (0..255) under which a re-run of the old crop counts as the shipped picture */
const SAME = 9;

const args = process.argv.slice(2);
const force = args.includes('--force');
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = onlyArg ? (onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1]).split(',') : null;

const roster = JSON.parse(readFileSync(resolve(root, 'src/data/roster.json'), 'utf8'));
const sources = JSON.parse(readFileSync(resolve(root, 'scripts/portrait-sources.json'), 'utf8'));
mkdirSync(SRC, { recursive: true });
const out = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : {};
const RECORDED = resolve(root, 'scripts/portraits/legacy.json');
const recorded = existsSync(RECORDED) ? JSON.parse(readFileSync(RECORDED, 'utf8')) : {};
const FALLBACK = resolve(root, 'scripts/portraits/fallback');
const calibrate = args.includes('--calibrate');

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

/** The old pipeline, step by step, keeping track of the box it ends on (source pixels). */
async function oldFrame(buf, crop) {
  const probe = await sharp(buf, { animated: false }).metadata();
  let img = sharp(buf, { animated: false }).rotate();
  let region = [0, 0, probe.width, probe.height];
  if (crop) {
    const [l, t, w, h] = crop;
    region = [Math.round(l * probe.width), Math.round(t * probe.height), Math.round(w * probe.width), Math.round(h * probe.height)];
    img = sharp(await img.extract({ left: region[0], top: region[1], width: region[2], height: region[3] }).toBuffer());
  }
  let [ox, oy, tw, th] = region;
  try {
    const { data, info } = await img.trim({ threshold: probe.hasAlpha ? 2 : 14 }).toBuffer({ resolveWithObject: true });
    if (info.width >= 120 && info.height >= 120) {
      img = sharp(data);
      // sharp reports where the trimmed picture starts as negative offsets
      ox += -(info.trimOffsetLeft ?? 0);
      oy += -(info.trimOffsetTop ?? 0);
      tw = info.width;
      th = info.height;
    }
  } catch {
    /* uniform picture: no trim */
  }
  const ratio = th / tw;
  const position = probe.hasAlpha || ratio >= 1.3 ? 'north' : 'centre';
  const rendered = await img.resize(W, H, { fit: 'cover', position }).ensureAlpha().raw().toBuffer();
  const s = Math.max(W / tw, H / th);
  const rw = Math.round(tw * s);
  const rh = Math.round(th * s);
  const left = Math.floor((rw - W) / 2);
  const top = position === 'north' ? 0 : Math.floor((rh - H) / 2);
  const legacy = [ox + left / s, oy + top / s, W / s, H / s];
  return { probe, region, legacy, rendered };
}

async function shippedRaw(id) {
  return sharp(resolve(SHIPPED, `${id}.webp`)).ensureAlpha().raw().toBuffer();
}

/** Mean |a − b| over RGB weighted by alpha, plus the alpha difference itself. */
function diff(a, b) {
  let sum = 0;
  let n = 0;
  for (let i = 0; i < a.length; i += 4) {
    const wa = Math.max(a[i + 3], b[i + 3]) / 255;
    sum += (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2])) / 3 * wa + Math.abs(a[i + 3] - b[i + 3]);
    n++;
  }
  return sum / n;
}

/** The box rendered the plain way (extract + resize): checks the box itself, not only the source. */
async function boxRender(buf, legacy) {
  const [x, y, w, h] = legacy;
  const meta = await sharp(buf).metadata();
  const l = Math.max(0, Math.round(x));
  const t = Math.max(0, Math.round(y));
  const ww = Math.min(meta.width - l, Math.round(w));
  const hh = Math.min(meta.height - t, Math.round(h));
  return sharp(buf).rotate().extract({ left: l, top: t, width: ww, height: hh }).resize(W, H, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
}

/** The recorded source (scripts/portraits/legacy.json), or a new character's first working source. */
async function fetchRecorded(id) {
  const rec = recorded[id];
  if (rec && !rec.url) {
    await sharp(resolve(FALLBACK, `${id}.webp`)).png().toFile(resolve(SRC, `${id}.png`));
    return { file: `src/${id}.png`, ...rec };
  }
  if (rec) {
    const buf = await download(rec.url);
    const m = await sharp(buf).metadata();
    if (m.width !== rec.w || m.height !== rec.h) throw new Error(`source changed upstream: ${m.width}×${m.height}, recorded ${rec.w}×${rec.h}`);
    await sharp(buf).rotate().png({ compressionLevel: 3 }).toFile(resolve(SRC, `${id}.png`));
    return { file: `src/${id}.png`, ...rec };
  }
  const src = sources[id] ?? {};
  for (const url of [src.url, ...(src.alternates ?? [])].filter(Boolean)) {
    try {
      const buf = await download(url);
      const m = await sharp(buf).metadata();
      const crop = url === src.url ? src.crop : undefined;
      const region = crop
        ? [Math.round(crop[0] * m.width), Math.round(crop[1] * m.height), Math.round(crop[2] * m.width), Math.round(crop[3] * m.height)]
        : [0, 0, m.width, m.height];
      await sharp(buf).rotate().png({ compressionLevel: 3 }).toFile(resolve(SRC, `${id}.png`));
      return { file: `src/${id}.png`, url, w: m.width, h: m.height, region, legacy: null };
    } catch {
      /* next candidate */
    }
  }
  throw new Error('no working source');
}

async function handle(c) {
  const id = c.id;
  if (!force && out[id] && existsSync(resolve(SRC, `${id}.png`))) return out[id];
  if (!calibrate) return fetchRecorded(id);
  const src = sources[id] ?? {};
  const shipped = await shippedRaw(id);
  const tried = [];
  for (const url of [src.url, ...(src.alternates ?? [])].filter(Boolean)) {
    try {
      const buf = await download(url);
      const f = await oldFrame(buf, url === src.url ? src.crop : undefined);
      const d = diff(f.rendered, shipped);
      tried.push(`${d.toFixed(1)} ${url.slice(0, 80)}`);
      if (d > SAME) continue;
      const b = diff(await boxRender(buf, f.legacy), shipped);
      await sharp(buf).rotate().png({ compressionLevel: 3 }).toFile(resolve(SRC, `${id}.png`));
      return { file: `src/${id}.png`, url, w: f.probe.width, h: f.probe.height, region: f.region, legacy: f.legacy.map((v) => +v.toFixed(2)), diff: +d.toFixed(2), boxDiff: +b.toFixed(2) };
    } catch (e) {
      tried.push(`${e.message} ${url.slice(0, 80)}`);
    }
  }
  // nothing matches the shipped art any more: the shipped portrait is its own source
  await sharp(resolve(SHIPPED, `${id}.webp`)).png().toFile(resolve(SRC, `${id}.png`));
  return { file: `src/${id}.png`, url: null, w: W, h: H, region: [0, 0, W, H], legacy: [0, 0, W, H], diff: 0, fallback: tried };
}

const list = roster.filter((c) => !only || only.includes(c.id));
let next = 0;
let done = 0;
await Promise.all(
  Array.from({ length: 6 }, async () => {
    while (next < list.length) {
      const c = list[next++];
      try {
        out[c.id] = await handle(c);
      } catch (e) {
        console.error(c.id, e.message);
      }
      if (++done % 25 === 0) {
        console.log(`${done}/${list.length}`);
        writeFileSync(OUT, JSON.stringify(out, null, 1));
      }
    }
  }),
);
writeFileSync(OUT, JSON.stringify(out, null, 1));
const all = Object.values(out);
console.log(`sources: ${all.length}, from upstream: ${all.filter((r) => !r.fallback).length}, fallback to shipped: ${all.filter((r) => r.fallback).length}`);
console.log(`box check (mean diff > 6): ${Object.entries(out).filter(([, r]) => r.boxDiff > 6).map(([k, r]) => `${k}:${r.boxDiff}`).join(' ')}`);
