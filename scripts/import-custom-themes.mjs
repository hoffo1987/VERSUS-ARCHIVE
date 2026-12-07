#!/usr/bin/env node
/**
 * Indexes local drop-in custom character themes placed in public/assets/themes/custom/.
 *
 * File naming: <character-id>.mp3 (or .m4a / .ogg / .wav) — e.g. `sephiroth.mp3`.
 * Writes public/assets/themes/custom/manifest.json so the game loads only files that exist
 * (zero 404 console errors for unmapped characters).
 *
 * Usage: node scripts/import-custom-themes.mjs [--normalize]
 */
import { readdirSync, readFileSync, writeFileSync, existsSync, renameSync } from 'node:fs';
import { resolve, dirname, extname, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CUSTOM_DIR = resolve(root, 'public/assets/themes/custom');
const MANIFEST = resolve(CUSTOM_DIR, 'manifest.json');
const roster = JSON.parse(readFileSync(resolve(root, 'src/data/roster.json'), 'utf8'));
const byId = new Map(roster.map((c) => [c.id, c]));

const normalize = process.argv.includes('--normalize');
const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0;
const EXTS = new Set(['.mp3', '.m4a', '.ogg', '.wav', '.flac']);

const prev = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, 'utf8')) : {};
const next = {};

for (const file of readdirSync(CUSTOM_DIR).sort()) {
  const ext = extname(file).toLowerCase();
  if (!EXTS.has(ext)) continue;
  const id = basename(file, ext);
  const full = resolve(CUSTOM_DIR, file);
  let targetFile = file;

  if (normalize && hasFfmpeg) {
    const tmpOut = resolve(CUSTOM_DIR, `${id}.norm.mp3`);
    execFileSync('ffmpeg', [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-i', full,
      '-af', 'loudnorm=I=-14:TP=-1.5:LRA=9',
      '-ar', '44100', '-ac', '2',
      '-codec:a', 'libmp3lame', '-b:a', '160k',
      tmpOut,
    ]);
    const mp3Dest = resolve(CUSTOM_DIR, `${id}.mp3`);
    renameSync(tmpOut, mp3Dest);
    targetFile = `${id}.mp3`;
  }

  const char = byId.get(id);
  const old = prev[id];
  next[id] = {
    url: `/assets/themes/custom/${targetFile}`,
    title: old?.title ?? (char ? `Tema · ${char.name}` : id),
    artist: old?.artist ?? 'Traccia locale',
  };
  if (!char) console.warn(`! Note: "${id}" does not match a character id in roster.json`);
  else console.log(`✓ ${id} -> ${targetFile}`);
}

writeFileSync(MANIFEST, JSON.stringify(next, null, 2) + '\n');
console.log(`\ncustom themes indexed: ${Object.keys(next).length} in public/assets/themes/custom/manifest.json`);
