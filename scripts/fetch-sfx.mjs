#!/usr/bin/env node
/**
 * VERSUS // ARCHIVE — SFX pipeline (real recordings only, zero music, zero synthesis).
 *
 * Sources: scripts/sfx-sources.json — array of
 *   { key, url, backupUrl?, trimStart?, maxDuration?, title, pageUrl, license, attribution }
 *   discovered with Firecrawl (Openverse / Freesound CC0, BigSoundBank).
 *
 * For every key: download → validate (audio content-type, size) → [ffmpeg] trim leading silence,
 * cut to maxDuration, peak-normalise to −1 dBFS, short fade-out → public/assets/sfx/<key>.mp3
 * Also writes public/assets/sfx/CREDITS.md with licence + attribution of every clip.
 *
 * Usage: node scripts/fetch-sfx.mjs [--force] [--only key1,key2]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, rmSync, copyFileSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(root, 'public/assets/sfx');
const SOURCES = resolve(root, 'scripts/sfx-sources.json');
const REPORT = resolve(root, 'scripts/sfx-report.json');
const MIN_BYTES = 1500;
const UA = 'VersusArchiveAssetFetcher/1.0 (+local game build)';

const args = process.argv.slice(2);
const force = args.includes('--force');
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = onlyArg ? (onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1]).split(',') : null;

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const sources = JSON.parse(readFileSync(SOURCES, 'utf8'));
mkdirSync(OUT_DIR, { recursive: true });
const work = resolve(tmpdir(), 'versus-sfx');
mkdirSync(work, { recursive: true });

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'audio/*,*/*;q=0.5' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const type = res.headers.get('content-type') ?? '';
  const buf = Buffer.from(await res.arrayBuffer());
  const ext = extname(new URL(url).pathname).toLowerCase();
  const audioExt = ['.mp3', '.ogg', '.wav', '.flac', '.m4a', '.aiff'].includes(ext);
  if (!type.startsWith('audio/') && !(audioExt && /octet-stream|binary/.test(type)) && !type.includes('ogg'))
    throw new Error(`content-type ${type || 'none'}`);
  if (buf.length < MIN_BYTES) throw new Error(`too small (${buf.length} B)`);
  return { buf, ext: audioExt ? ext : type.includes('mpeg') ? '.mp3' : type.includes('wav') ? '.wav' : '.ogg' };
}

function probeDuration(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString();
  return parseFloat(out) || 0;
}

function peakDb(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /max_volume:\s*(-?[\d.]+) dB/.exec(r.stderr ?? '');
  return m ? parseFloat(m[1]) : 0;
}

function master(inFile, outFile, s) {
  const trimmed = resolve(work, `${s.key}.trim.wav`);
  const pre = ['-hide_banner', '-loglevel', 'error', '-y'];
  const ss = Math.max(0, Number(s.trimStart) || 0);
  const maxD = Math.max(0.05, Number(s.maxDuration) || 3.5);
  // 1) cut + remove leading silence
  execFileSync('ffmpeg', [
    ...pre,
    '-ss', String(ss),
    '-i', inFile,
    '-af', 'silenceremove=start_periods=1:start_threshold=-48dB:start_silence=0.005',
    '-t', String(maxD),
    '-ac', '2',
    '-ar', '44100',
    trimmed,
  ]);
  const d = probeDuration(trimmed);
  if (d < 0.02) throw new Error('empty after trim');
  // 2) peak-normalise to −1 dBFS + gentle fade-out
  const gain = Math.min(18, -1 - peakDb(trimmed));
  const fade = Math.min(0.15, d * 0.25);
  execFileSync('ffmpeg', [
    ...pre,
    '-i', trimmed,
    '-af', `volume=${gain.toFixed(2)}dB,afade=t=out:st=${Math.max(0, d - fade).toFixed(3)}:d=${fade.toFixed(3)}`,
    '-codec:a', 'libmp3lame',
    '-b:a', '160k',
    outFile,
  ]);
  rmSync(trimmed, { force: true });
  return { duration: probeDuration(outFile), gainDb: Math.round(gain * 10) / 10 };
}

async function handle(s) {
  const out = resolve(OUT_DIR, `${s.key}.mp3`);
  if (!force && existsSync(out) && statSync(out).size >= MIN_BYTES) return { key: s.key, status: 'cached' };
  const errors = [];
  for (const url of [s.url, s.backupUrl, ...(s.alternates ?? [])].filter(Boolean)) {
    try {
      const { buf, ext } = await download(url);
      const raw = resolve(work, `${s.key}.raw${ext}`);
      writeFileSync(raw, buf);
      let info = {};
      if (hasFfmpeg) info = master(raw, out, s);
      else if (ext === '.mp3') copyFileSync(raw, out);
      else throw new Error('ffmpeg missing and source is not mp3');
      rmSync(raw, { force: true });
      return { key: s.key, status: 'ok', url, ...info };
    } catch (e) {
      errors.push(`${String(url).slice(0, 90)} → ${e.message}`);
    }
  }
  return { key: s.key, status: 'failed', errors };
}

const list = sources.filter((s) => !only || only.includes(s.key));
const results = [];
for (let i = 0; i < list.length; i += 4) {
  const batch = await Promise.all(list.slice(i, i + 4).map(handle));
  for (const r of batch) {
    results.push(r);
    const mark = r.status === 'failed' ? '✗' : r.status === 'cached' ? '·' : '✓';
    console.log(`${mark} ${r.key}${r.duration ? `  ${r.duration.toFixed(2)}s` : ''}${r.status === 'failed' ? `  (${r.errors.at(-1)})` : ''}`);
  }
}

const prev = existsSync(REPORT) ? JSON.parse(readFileSync(REPORT, 'utf8')) : { results: {} };
for (const r of results) prev.results[r.key] = r;
writeFileSync(REPORT, JSON.stringify({ updated: new Date().toISOString(), results: prev.results }, null, 2));

// credits
const lines = [
  '# VERSUS // ARCHIVE — SFX credits',
  '',
  'Real sound effects only (no music). Each file was trimmed / normalised for the game.',
  '',
  '| key | clip | licence | attribution | source |',
  '|---|---|---|---|---|',
  ...sources.map(
    (s) =>
      `| ${s.key} | ${String(s.title ?? '').replace(/\|/g, '/')} | ${s.license ?? ''} | ${String(s.attribution ?? '').replace(/\|/g, '/')} | ${s.pageUrl ?? s.url} |`,
  ),
  '',
];
writeFileSync(resolve(OUT_DIR, 'CREDITS.md'), lines.join('\n'));

const failed = results.filter((r) => r.status === 'failed');
const okCount = sources.filter((s) => existsSync(resolve(OUT_DIR, `${s.key}.mp3`))).length;
console.log(`\nsfx: ${okCount}/${sources.length} local${hasFfmpeg ? '' : ' (ffmpeg not found: raw mp3 copied)'}`);
if (failed.length) {
  console.log(`missing (${failed.length}): ${failed.map((r) => r.key).join(',')}`);
  process.exitCode = 1;
}
