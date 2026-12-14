#!/usr/bin/env node
/**
 * VERSUS // ARCHIVE — portrait pipeline.
 *
 * Sources: scripts/portrait-sources.json  →  { "<id>": { "url": "<image url>", "page": "<wiki page>" } }
 *   URLs are discovered with Firecrawl (og:image of each character's wiki article). If FIRECRAWL_API_KEY is
 *   set, entries that only have a `page` (or whose url fails) are resolved here through the Firecrawl API.
 *
 * Output: .cache/portraits/fetched/<id>.webp  (640×768 preview, cover crop: faces/top bias, alpha preserved)
 *         scripts/portrait-report.json        (ok / failed with reasons)
 *
 * This step only finds and checks the sources. The portraits the game ships are made by the studio
 * (scripts/portraits/: fetch-originals.mjs, then build.py), which reads the same scripts/portrait-sources.json.
 *
 * Usage: node scripts/fetch-portraits.mjs [--force] [--only id1,id2] [--sources=f.json] [--report=f.json] [--roster=f.json]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(root, '.cache/portraits/fetched');
const flagPath = (name, def) => {
  const a = process.argv.slice(2).find((x) => x.startsWith(`--${name}=`));
  return a ? resolve(process.cwd(), a.slice(name.length + 3)) : def;
};
// --sources=/--report=/--roster= let several batches run side by side without sharing files.
const SOURCES = flagPath('sources', resolve(root, 'scripts/portrait-sources.json'));
const REPORT = flagPath('report', resolve(root, 'scripts/portrait-report.json'));
const ROSTER = flagPath('roster', resolve(root, 'src/data/roster.json'));
const W = 640;
const H = 768;
const MIN_BYTES = 4096;
const CONCURRENCY = 6;
const UA = 'VersusArchiveAssetFetcher/1.0 (+local game build)';

const args = process.argv.slice(2);
const force = args.includes('--force');
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = onlyArg ? (onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1]).split(',') : null;

const roster = JSON.parse(readFileSync(ROSTER, 'utf8'));
const sources = existsSync(SOURCES) ? JSON.parse(readFileSync(SOURCES, 'utf8')) : {};
mkdirSync(OUT_DIR, { recursive: true });

async function firecrawlOgImage(page) {
  const key = process.env.FIRECRAWL_API_KEY;
  if (!key || !page) return null;
  const res = await fetch('https://api.firecrawl.dev/v2/scrape', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ url: page, formats: ['links'], onlyMainContent: true }),
  });
  if (!res.ok) throw new Error(`firecrawl ${res.status}`);
  const json = await res.json();
  const meta = json?.data?.metadata ?? {};
  return meta.ogImage ?? meta['og:image'] ?? null;
}

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  const buf = Buffer.from(await res.arrayBuffer());
  if (!type.startsWith('image/') && !(type.includes('octet-stream') && buf.length > MIN_BYTES))
    throw new Error(`content-type ${type || 'none'}`);
  if (buf.length < MIN_BYTES) throw new Error(`too small (${buf.length} B)`);
  return buf;
}

async function processImage(buf, outPath, crop) {
  const probe = await sharp(buf, { animated: false }).metadata();
  if (!probe.width || !probe.height || probe.width < 120 || probe.height < 120)
    throw new Error(`image too small ${probe.width}x${probe.height}`);
  let img = sharp(buf, { animated: false }).rotate();
  if (crop) {
    // manual focus box [left, top, width, height] in fractions of the source (art-directed fixes)
    const [l, t, w, h] = crop;
    const box = {
      left: Math.round(l * probe.width),
      top: Math.round(t * probe.height),
      width: Math.round(w * probe.width),
      height: Math.round(h * probe.height),
    };
    img = sharp(await img.extract(box).toBuffer());
  }
  // Trim empty margins: transparent cut-outs (wiki renders) by alpha, opaque art by its flat background colour.
  try {
    const { data, info } = await img.trim({ threshold: probe.hasAlpha ? 2 : 14 }).toBuffer({ resolveWithObject: true });
    if (info.width >= 120 && info.height >= 120) img = sharp(data);
  } catch {
    /* uniform image or trim failure: keep the original */
  }
  const meta = await img.metadata();
  const ratio = (meta.height ?? H) / (meta.width ?? W);
  // Character art puts the face in the upper part of the frame: tall images keep the top (head + torso),
  // images close to the 5:6 target are centre-cropped. Saliency ("attention") tends to lock onto hands/legs.
  const position = probe.hasAlpha || ratio >= 1.3 ? 'north' : 'centre';
  await img
    .resize(W, H, { fit: 'cover', position })
    .webp({ quality: 86, alphaQuality: 92, effort: 5 })
    .toFile(outPath);
  const st = statSync(outPath);
  if (st.size < MIN_BYTES) throw new Error(`encoded file too small (${st.size} B)`);
  return { srcW: probe.width, srcH: probe.height, alpha: !!probe.hasAlpha, bytes: st.size };
}

async function handle(c) {
  const out = resolve(OUT_DIR, `${c.id}.webp`);
  if (!force && existsSync(out) && statSync(out).size >= MIN_BYTES) return { id: c.id, status: 'cached' };
  const src = sources[c.id] ?? {};
  const candidates = [src.url, ...(src.alternates ?? [])].filter(Boolean);
  const errors = [];
  for (const url of candidates) {
    try {
      const info = await processImage(await download(url), out, url === src.url ? src.crop : undefined);
      return { id: c.id, status: 'ok', url, ...info };
    } catch (e) {
      errors.push(`${url.slice(0, 90)} → ${e.message}`);
    }
  }
  try {
    const og = await firecrawlOgImage(src.page);
    if (og) {
      const info = await processImage(await download(og), out);
      return { id: c.id, status: 'ok', url: og, via: 'firecrawl-api', ...info };
    }
  } catch (e) {
    errors.push(`firecrawl → ${e.message}`);
  }
  if (!candidates.length && !src.page) errors.push('no source');
  return { id: c.id, status: 'failed', errors };
}

const list = roster.filter((c) => !only || only.includes(c.id));
const results = [];
let i = 0;
await Promise.all(
  Array.from({ length: CONCURRENCY }, async () => {
    while (i < list.length) {
      const c = list[i++];
      const r = await handle(c);
      results.push(r);
      const mark = r.status === 'failed' ? '✗' : r.status === 'cached' ? '·' : '✓';
      process.stdout.write(`${mark} ${c.id}${r.status === 'failed' ? `  (${r.errors.at(-1)})` : ''}\n`);
    }
  }),
);

const prev = existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, 'utf8')) : { results: {} };
for (const r of results) prev.results[r.id] = r;
const failed = Object.values(prev.results).filter((r) => r.status === 'failed' && roster.some((c) => c.id === r.id));
writeFileSync(REPORT, JSON.stringify({ updated: new Date().toISOString(), results: prev.results }, null, 2));

const okCount = roster.filter((c) => existsSync(resolve(OUT_DIR, `${c.id}.webp`))).length;
console.log(`\nsources checked: ${okCount}/${roster.length} (next: scripts/portraits/fetch-originals.mjs, build.py)`);
if (failed.length) {
  console.log(`missing (${failed.length}): ${failed.map((r) => r.id).join(',')}`);
  process.exitCode = 1;
}
