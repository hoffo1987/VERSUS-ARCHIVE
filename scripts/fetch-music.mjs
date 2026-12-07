#!/usr/bin/env node
/**
 * VERSUS // ARCHIVE — CC0 / Royalty-Free Music & Fallback Mood Themes pipeline.
 *
 * Downloads the 5 phase beds/stingers (public/assets/music/) and 14 mood fallback tracks
 * (public/assets/themes/fallback/), trims to a punchy highlight segment, loudness-normalises
 * via ffmpeg EBU R128 loudnorm, and writes public/assets/music/CREDITS.md.
 *
 * Usage: node scripts/fetch-music.mjs [--force] [--only key1,key2]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, rmSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = resolve(root, 'scripts/music-sources.json');
const CREDITS = resolve(root, 'public/assets/music/CREDITS.md');
const MIN_BYTES = 8000;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const args = process.argv.slice(2);
const force = args.includes('--force');
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = onlyArg ? (onlyArg.includes('=') ? onlyArg.split('=')[1] : args[args.indexOf(onlyArg) + 1]).split(',') : null;

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
if (!hasFfmpeg) {
  console.error('ffmpeg is required for scripts/fetch-music.mjs');
  process.exit(1);
}

const sources = JSON.parse(readFileSync(SOURCES, 'utf8'));
const work = resolve(tmpdir(), 'versus-music');
mkdirSync(work, { recursive: true });

function probeDuration(file) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString();
  return parseFloat(out) || 0;
}

async function download(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA, accept: 'audio/*,*/*;q=0.5' }, redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < MIN_BYTES) throw new Error(`too small (${buf.length} B)`);
  const ext = extname(new URL(url).pathname).toLowerCase() || '.mp3';
  return { buf, ext };
}

function masterMusic(inFile, outFile, s) {
  const totalDur = probeDuration(inFile);
  if (totalDur < 3) throw new Error(`source too short (${totalDur.toFixed(2)}s)`);
  const wantedDur = Number(s.duration) || 18;
  let ss = Math.max(0, Number(s.trimStart) || 0);
  if (ss + wantedDur > totalDur) ss = Math.max(0, totalDur - wantedDur);
  const clipDur = Math.min(wantedDur, totalDur - ss);

  const pre = ['-hide_banner', '-loglevel', 'error', '-y'];
  const cut = resolve(work, `${s.key}.cut.wav`);
  execFileSync('ffmpeg', [
    ...pre,
    '-ss', String(ss.toFixed(2)),
    '-i', inFile,
    '-t', String(clipDur.toFixed(2)),
    '-ac', '2',
    '-ar', '44100',
    cut,
  ]);

  const d = probeDuration(cut);
  const targetLufs = Number(s.lufs) || -14;
  const fadeIn = Math.min(Number(s.fadeIn) || 0.15, d * 0.15);
  const fadeOut = Math.min(Number(s.fadeOut) || 1.2, d * 0.3);
  const af = [
    'highpass=f=22',
    `loudnorm=I=${targetLufs}:TP=-2.2:LRA=8`,
    'alimiter=limit=0.80:attack=4:release=60:level=false',
    `afade=t=in:ss=0:d=${fadeIn.toFixed(3)}`,
    `afade=t=out:st=${Math.max(0, d - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`,
  ].join(',');

  mkdirSync(dirname(outFile), { recursive: true });
  execFileSync('ffmpeg', [
    ...pre,
    '-i', cut,
    '-af', af,
    '-ar', '44100',
    '-ac', '2',
    '-codec:a', 'libmp3lame',
    '-b:a', '128k',
    outFile,
  ]);
  rmSync(cut, { force: true });
  return { duration: probeDuration(outFile), sizeKB: Math.round(statSync(outFile).size / 1024) };
}

async function handle(s) {
  const out = resolve(root, s.outPath);
  mkdirSync(dirname(out), { recursive: true });
  if (!force && existsSync(out) && statSync(out).size >= MIN_BYTES) {
    return { key: s.key, status: 'cached', duration: probeDuration(out), sizeKB: Math.round(statSync(out).size / 1024) };
  }
  const errors = [];
  for (const url of [s.url, s.backupUrl].filter(Boolean)) {
    try {
      const { buf, ext } = await download(url);
      const raw = resolve(work, `${s.key}.raw${ext}`);
      writeFileSync(raw, buf);
      const info = masterMusic(raw, out, s);
      rmSync(raw, { force: true });
      return { key: s.key, status: 'ok', url, ...info };
    } catch (e) {
      errors.push(`${url} -> ${e.message}`);
    }
  }
  return { key: s.key, status: 'failed', errors };
}

const list = sources.filter((s) => !only || only.includes(s.key));
const results = [];
for (let i = 0; i < list.length; i += 3) {
  const batch = await Promise.all(list.slice(i, i + 3).map(handle));
  for (const r of batch) {
    results.push(r);
    const mark = r.status === 'failed' ? '✗' : r.status === 'cached' ? '·' : '✓';
    console.log(`${mark} ${r.key.padEnd(20)} ${r.duration ? `${r.duration.toFixed(1)}s` : ''} ${r.sizeKB ? `${r.sizeKB}KB` : ''} ${r.status === 'failed' ? r.errors.at(-1) : ''}`);
  }
}

mkdirSync(dirname(CREDITS), { recursive: true });
const lines = [
  '# VERSUS // ARCHIVE — Music & Fallback Theme Credits',
  '',
  'Local phase beds, stingers, and character mood fallbacks sourced from Mixkit Stock Music Free and Freesound CC0.',
  '',
  '| key | kind | track | licence | attribution | source |',
  '|---|---|---|---|---|---|',
  ...sources.map(
    (s) =>
      `| ${s.key} | ${s.kind} | ${String(s.title).replace(/\|/g, '/')} | ${s.license} | ${String(s.attribution).replace(/\|/g, '/')} | ${s.pageUrl} |`,
  ),
  '',
];
writeFileSync(CREDITS, lines.join('\n'));

const failed = results.filter((r) => r.status === 'failed');
if (failed.length) {
  console.error(`\nFailed (${failed.length}):`, failed.map((r) => r.key).join(', '));
  process.exitCode = 1;
} else {
  console.log(`\nmusic: ${sources.length}/${sources.length} local & normalized.`);
}
