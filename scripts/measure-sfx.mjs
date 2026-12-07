#!/usr/bin/env node
/**
 * Measures loudness (m100 = loudest 100 ms ITU-R BS.1770 K-weighted window, LUFS-equivalent,
 * tp = true peak dBTP via ffmpeg ebur128) and duration of every mastered file in public/assets/sfx/.
 *
 * Also enforces cinematic timing contracts from src/vfx/cinematics/*.ts & src/vfx/archetypes/*.ts.
 *
 * Usage: node scripts/measure-sfx.mjs [--json]
 */
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SFX_DIR = resolve(root, 'public/assets/sfx');
const asJson = process.argv.includes('--json');

// Minimum/maximum duration contracts required by existing VFX/cinematics call sites
const CONTRACTS = {
  vfx_flame: { min: 0.6 },
  vfx_frost: { min: 0.8 },
  vfx_lightning: { max: 1.2 },
  mythic_timestop: { min: 1.5 },
  mythic_drill: { min: 1.0 },
  mythic_charge: { min: 1.8 },
  mythic_rumble: { min: 2.2 },
  clash_crack: { min: 0.65 },
};

function measureFile(file) {
  const durStr = execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim();
  const duration = parseFloat(durStr) || 0;

  // 1) True peak via ebur128
  const eb = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const tpMatch = [...(eb.stderr ?? '').matchAll(/Peak:\s*(-?[\d.]+)\s*dBFS/g)].at(-1);
  const tp = tpMatch ? parseFloat(tpMatch[1]) : -1;

  // 2) Loudest 100 ms K-weighted window (ITU-R BS.1770 pre-filter -> 48kHz f32le stereo)
  // Stage 1: high-shelf (+4 dB @ 1682 Hz, Q=0.7071), Stage 2: RLB high-pass (38.1 Hz, 2-pole)
  const pcm = execFileSync('ffmpeg', [
    '-hide_banner', '-loglevel', 'error',
    '-i', file,
    '-ar', '48000', '-ac', '2',
    '-af', 'highshelf=frequency=1681.97:gain=4.0:width_type=q:width=0.707175,highpass=frequency=38.135:poles=2',
    '-f', 'f32le', 'pipe:1',
  ], { maxBuffer: 64 * 1024 * 1024 });

  const samples = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.byteLength / 4);
  const frames = Math.floor(samples.length / 2);
  const winFrames = 4800; // 100 ms at 48 kHz
  const hopFrames = 480;  // 10 ms step

  let maxPower = 0;
  if (frames <= winFrames) {
    let sum = 0;
    for (let i = 0; i < frames; i++) {
      const l = samples[i * 2];
      const r = samples[i * 2 + 1];
      sum += l * l + r * r;
    }
    maxPower = sum / Math.max(1, frames);
  } else {
    // prefix sum of L^2 + R^2 for O(N) sliding window
    const pref = new Float64Array(frames + 1);
    for (let i = 0; i < frames; i++) {
      const l = samples[i * 2];
      const r = samples[i * 2 + 1];
      pref[i + 1] = pref[i] + l * l + r * r;
    }
    for (let s = 0; s + winFrames <= frames; s += hopFrames) {
      const p = (pref[s + winFrames] - pref[s]) / winFrames;
      if (p > maxPower) maxPower = p;
    }
    // check tail
    const tail = (pref[frames] - pref[frames - winFrames]) / winFrames;
    if (tail > maxPower) maxPower = tail;
  }

  const m100 = maxPower > 1e-12 ? -0.691 + 10 * Math.log10(maxPower) : -70;
  return {
    duration: Math.round(duration * 1000) / 1000,
    m100: Math.round(m100 * 10) / 10,
    tp: Math.round(tp * 10) / 10,
  };
}

const files = readdirSync(SFX_DIR).filter((f) => f.endsWith('.mp3')).sort();
const rows = {};
const violations = [];

for (const f of files) {
  const key = f.slice(0, -4);
  const res = measureFile(resolve(SFX_DIR, f));
  rows[key] = res;
  const c = CONTRACTS[key];
  if (c?.min && res.duration < c.min) violations.push(`${key}: ${res.duration}s < min ${c.min}s`);
  if (c?.max && res.duration > c.max) violations.push(`${key}: ${res.duration}s > max ${c.max}s`);
}

if (asJson) {
  console.log(JSON.stringify(rows, null, 2));
} else {
  for (const [k, r] of Object.entries(rows)) {
    console.log(`${k.padEnd(24)} dur=${r.duration.toFixed(2).padStart(5)}s   m100=${String(r.m100).padStart(6)}   tp=${String(r.tp).padStart(5)}`);
  }
  console.log(`\nMeasured ${Object.keys(rows).length} SFX files.`);
}

if (violations.length) {
  console.error('\nTIMING CONTRACT VIOLATIONS:');
  for (const v of violations) console.error(' ✗', v);
  process.exit(1);
}
