#!/usr/bin/env node
/**
 * VERSUS // ARCHIVE — Restyled SFX pipeline (real recordings only, zero synthesis).
 *
 * Sources: scripts/sfx-sources.json — array of
 *   { key, url, backupUrl?, trimStart?, maxDuration?, highpass?, layers?, title, pageUrl, license, attribution }
 *   sourced from Mixkit, Freesound and CC0 sample libraries.
 *
 * For every key: download (or layer composite real recordings) → validate (audio content-type, size) →
 * [ffmpeg] trim leading silence, cut to maxDuration, optional highpass, 3ms anti-click fade-in,
 * peak-normalise to −1 dBFS, gentle fade-out → public/assets/sfx/<key>.mp3
 * Also writes public/assets/sfx/CREDITS.md with licence + attribution of every clip.
 *
 * Usage: node scripts/fetch-sfx.mjs [--force] [--prune] [--only key1,key2]
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync, statSync, rmSync, copyFileSync, readdirSync } from 'node:fs';
import { resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(root, 'public/assets/sfx');
const SOURCES = resolve(root, 'scripts/sfx-sources.json');
const REPORT = resolve(root, 'scripts/sfx-report.json');
const MIN_BYTES = 1500;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36';

const args = process.argv.slice(2);
const force = args.includes('--force');
const prune = args.includes('--prune') || force;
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

function truePeakDb(file) {
  const r = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = /True peak:\s*\n\s*Peak:\s*(-?[\d.]+)\s*dBFS/.exec(r.stderr ?? '');
  return m ? parseFloat(m[1]) : -99;
}

function master(inFile, outFile, s) {
  const trimmed = resolve(work, `${s.key}.trim.wav`);
  const pre = ['-hide_banner', '-loglevel', 'error', '-y'];
  const ss = Math.max(0, Number(s.trimStart) || 0);
  const maxD = Math.max(0.05, Number(s.maxDuration) || 3.5);
  const hp = Number(s.highpass) || 24;
  const lp = Number(s.lowpass) ? `,lowpass=f=${Number(s.lowpass)}` : '';
  const trimFilter = s.keepLeadingSilence
    ? 'anull'
    : 'silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.004';
  const af1 = `highpass=f=${hp}${lp},${trimFilter}`;
  execFileSync('ffmpeg', [
    ...pre,
    '-ss', String(ss),
    '-i', inFile,
    '-af', af1,
    '-t', String(maxD),
    '-ac', '2',
    '-ar', '44100',
    trimmed,
  ]);
  const d = probeDuration(trimmed);
  if (d < 0.02) throw new Error('empty after trim');
  const drive = Math.max(0, Math.min(10, Number(s.driveDb) || 0));
  const gain = Math.min(22, -2.0 - peakDb(trimmed) + drive);
  const fadeIn = Math.min(0.003, d * 0.1);
  const fadeOut = Math.min(s.fadeOut ?? 0.14, d * 0.28);
  const encodeWith = (postTrimDb) => {
    const post = postTrimDb < -0.05 ? `,volume=${postTrimDb.toFixed(2)}dB` : '';
    execFileSync('ffmpeg', [
      ...pre,
      '-i', trimmed,
      '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=0.75:attack=0.5:release=35:level=false${post},afade=t=in:ss=0:d=${fadeIn.toFixed(4)},afade=t=out:st=${Math.max(0, d - fadeOut).toFixed(3)}:d=${fadeOut.toFixed(3)}`,
      '-codec:a', 'libmp3lame',
      '-b:a', '160k',
      outFile,
    ]);
  };
  encodeWith(0);
  const tp = truePeakDb(outFile);
  if (tp > -0.95) {
    encodeWith(-1.6 - tp);
  }
  rmSync(trimmed, { force: true });
  return { duration: probeDuration(outFile), gainDb: Math.round(gain * 10) / 10 };
}

async function handleComposite(s, out) {
  if (!hasFfmpeg) throw new Error('ffmpeg required for composite SFX');
  const pre = ['-hide_banner', '-loglevel', 'error', '-y'];
  const layerFiles = [];
  for (let i = 0; i < s.layers.length; i++) {
    const L = s.layers[i];
    const { buf, ext } = await download(L.url);
    const raw = resolve(work, `${s.key}.L${i}.raw${ext}`);
    const prepRaw = resolve(work, `${s.key}.L${i}.pre.wav`);
    const prep = resolve(work, `${s.key}.L${i}.wav`);
    writeFileSync(raw, buf);
    const stage1 = [];
    if (!L.keepLeadingSilence) stage1.push('silenceremove=start_periods=1:start_threshold=-46dB:start_silence=0.003');
    if (L.highpass) stage1.push(`highpass=f=${Number(L.highpass)}`);
    if (L.lowpass) stage1.push(`lowpass=f=${Number(L.lowpass)}`);
    execFileSync('ffmpeg', [
      ...pre,
      '-ss', String(Math.max(0, Number(L.trimStart) || 0)),
      '-i', raw,
      '-t', String(Number(L.duration) || 2),
      '-ac', '2',
      '-ar', '44100',
      ...(stage1.length ? ['-af', stage1.join(',')] : []),
      prepRaw,
    ]);
    rmSync(raw, { force: true });

    // Keep onsets on the animation timeline. Tune each recording before its fades
    // and delay, so a change of pitch never moves the next beat.
    const rate = Math.min(2, Math.max(0.5, Number(L.rate) || 1));
    const ldur = probeDuration(prepRaw) / rate;
    const stage2 = [];
    if (rate !== 1) stage2.push(`asetrate=${Math.round(44100 * rate)}`, 'aresample=44100');
    if (L.pan != null) {
      const start = Math.max(-1, Math.min(1, L.pan));
      const end = Math.max(-1, Math.min(1, L.panEnd ?? start));
      const pan = `(${start}+(${end - start})*t/${Math.max(0.001, ldur)})`;
      stage2.push(`aeval=val(0)*sqrt(1-${pan})|val(1)*sqrt(1+${pan}):c=stereo`);
    }
    if (L.fadeIn && ldur > 0.02) {
      const fi = Math.min(Number(L.fadeIn), ldur * 0.45);
      if (fi > 0.001) stage2.push(`afade=t=in:ss=0:d=${fi.toFixed(4)}`);
    }
    if (L.fadeOut && ldur > 0.02) {
      const fo = Math.min(Number(L.fadeOut), ldur * 0.45);
      if (fo > 0.001) stage2.push(`afade=t=out:st=${Math.max(0, ldur - fo).toFixed(4)}:d=${fo.toFixed(4)}`);
    }
    if (L.gainDb) stage2.push(`volume=${Number(L.gainDb)}dB`);
    const ms = Math.round((Number(L.delay) || 0) * 1000);
    if (ms > 0) stage2.push(`adelay=${ms}|${ms}`);

    if (stage2.length) {
      execFileSync('ffmpeg', [
        ...pre,
        '-i', prepRaw,
        '-ac', '2',
        '-ar', '44100',
        '-af', stage2.join(','),
        prep,
      ]);
      rmSync(prepRaw, { force: true });
      layerFiles.push(prep);
    } else {
      layerFiles.push(prepRaw);
    }
  }
  const mixed = resolve(work, `${s.key}.mix.wav`);
  const inputs = layerFiles.flatMap((f) => ['-i', f]);
  execFileSync('ffmpeg', [
    ...pre,
    ...inputs,
    '-filter_complex', `amix=inputs=${layerFiles.length}:duration=longest:normalize=0`,
    '-ac', '2',
    '-ar', '44100',
    mixed,
  ]);
  for (const f of layerFiles) rmSync(f, { force: true });
  const info = master(mixed, out, { ...s, trimStart: 0, keepLeadingSilence: true });
  rmSync(mixed, { force: true });
  return { key: s.key, status: 'ok', url: s.url, ...info };
}

async function handle(s) {
  const out = resolve(OUT_DIR, `${s.key}.mp3`);
  if (!force && existsSync(out) && statSync(out).size >= MIN_BYTES) return { key: s.key, status: 'cached' };
  if (Array.isArray(s.layers) && s.layers.length > 0) {
    try {
      return await handleComposite(s, out);
    } catch (e) {
      // fall through to standard url/backupUrl if composite failed
      console.warn(`composite fallback for ${s.key}: ${e.message}`);
    }
  }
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

if (prune && !only) {
  const expected = new Set(sources.map((s) => `${s.key}.mp3`));
  for (const f of readdirSync(OUT_DIR)) {
    if (f.endsWith('.mp3') && !expected.has(f)) {
      rmSync(resolve(OUT_DIR, f), { force: true });
      console.log(`pruned stale ${f}`);
    }
  }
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

const prev = existsSync(REPORT) && only ? JSON.parse(readFileSync(REPORT, 'utf8')) : { results: {} };
for (const r of results) prev.results[r.key] = r;
writeFileSync(REPORT, JSON.stringify({ updated: new Date().toISOString(), results: prev.results }, null, 2));

const lines = [
  '# VERSUS // ARCHIVE — SFX credits',
  '',
  'Real sound effects only (zero procedural synthesis). Each file was trimmed, cleaned, and peak-normalised for the game.',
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
