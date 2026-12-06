#!/usr/bin/env node
/**
 * Asset audit gate: 100% local portraits + 100% local SFX, all decodable.
 * Usage: node scripts/audit-assets.mjs
 */
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const roster = JSON.parse(readFileSync(resolve(root, 'src/data/roster.json'), 'utf8'));
const manifestSrc = readFileSync(resolve(root, 'src/config/sfxManifest.ts'), 'utf8');
const groupsBlock = manifestSrc.slice(manifestSrc.indexOf('SFX_GROUPS'), manifestSrc.indexOf('} as const'));
const sfxKeys = [...groupsBlock.matchAll(/'([a-z0-9_]+)'/g)].map((m) => m[1]);
const hasProbe = spawnSync('ffprobe', ['-version']).status === 0;

const problems = [];
let portraitsOk = 0;
for (const c of roster) {
  const p = resolve(root, 'public', c.imagePath.replace(/^\//, ''));
  if (!existsSync(p)) {
    problems.push(`portrait missing: ${c.id}`);
    continue;
  }
  const size = statSync(p).size;
  if (size < 4096) {
    problems.push(`portrait too small: ${c.id} (${size} B)`);
    continue;
  }
  try {
    const m = await sharp(p).metadata();
    if (m.format !== 'webp' || !m.width || !m.height) throw new Error(`format ${m.format}`);
    portraitsOk++;
  } catch (e) {
    problems.push(`portrait undecodable: ${c.id} (${e.message})`);
  }
}

let sfxOk = 0;
const durations = {};
for (const k of sfxKeys) {
  const p = resolve(root, 'public/assets/sfx', `${k}.mp3`);
  if (!existsSync(p)) {
    problems.push(`sfx missing: ${k}`);
    continue;
  }
  if (statSync(p).size < 1500) {
    problems.push(`sfx too small: ${k}`);
    continue;
  }
  if (hasProbe) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name', '-of', 'json', p], { encoding: 'utf8' });
    try {
      const j = JSON.parse(r.stdout);
      const d = parseFloat(j.format.duration);
      durations[k] = Math.round(d * 100) / 100;
      if (!(d > 0.02 && d < 6.5)) throw new Error(`duration ${d}s outside 0.02–6.5s (SFX only)`);
    } catch (e) {
      problems.push(`sfx invalid: ${k} (${e.message})`);
      continue;
    }
  }
  sfxOk++;
}

// cross-checks: every key the code / roster plays exists, every clip is credited, every portrait has a source
const srcFiles = [];
const walk = (d) => {
  for (const f of readdirSync(d, { withFileTypes: true })) {
    const p = resolve(d, f.name);
    if (f.isDirectory()) walk(p);
    else if (p.endsWith('.ts') && !p.endsWith('sfxManifest.ts')) srcFiles.push(p);
  }
};
walk(resolve(root, 'src'));
const played = new Set(roster.map((c) => c.vfx.sfxKey));
const SFX_LITERAL = /['"`]((?:ui|card|rarity|vfx|mythic|stat|clash|synergy|round|match|sudden)_[a-z0-9_]+)['"`]/g;
for (const f of srcFiles) for (const m of readFileSync(f, 'utf8').matchAll(SFX_LITERAL)) played.add(m[1]);
for (const k of played) if (!sfxKeys.includes(k)) problems.push(`sfx key used but not in manifest: ${k}`);
const neverPlayed = sfxKeys.filter((k) => !played.has(k));
const creditsPath = resolve(root, 'public/assets/sfx/CREDITS.md');
const credits = existsSync(creditsPath) ? readFileSync(creditsPath, 'utf8') : '';
for (const k of sfxKeys) if (!credits.includes(`| ${k} |`)) problems.push(`sfx not credited in public/assets/sfx/CREDITS.md: ${k}`);
const portraitSources = JSON.parse(readFileSync(resolve(root, 'scripts/portrait-sources.json'), 'utf8'));
for (const c of roster) if (!portraitSources[c.id]?.url) problems.push(`portrait without recorded source: ${c.id}`);
const rosterFiles = new Set(roster.map((c) => c.imagePath.split('/').pop()));
const extraPortraits = readdirSync(resolve(root, 'public/assets/portraits')).filter((f) => !f.endsWith('.md') && !rosterFiles.has(f));

const extraSfx = readdirSync(resolve(root, 'public/assets/sfx')).filter((f) => f.endsWith('.mp3') && !sfxKeys.includes(f.slice(0, -4)));
const pPct = Math.round((portraitsOk / roster.length) * 1000) / 10;
const sPct = Math.round((sfxOk / sfxKeys.length) * 1000) / 10;
console.log(`PORTRAITS  ${portraitsOk}/${roster.length}  (${pPct}%)`);
console.log(`SFX        ${sfxOk}/${sfxKeys.length}  (${sPct}%)${hasProbe ? '' : '  [ffprobe unavailable: durations not checked]'}`);
if (extraSfx.length) console.log(`note: unreferenced sfx files: ${extraSfx.join(', ')}`);
if (extraPortraits.length) console.log(`note: portrait files not in the roster: ${extraPortraits.join(', ')}`);
if (neverPlayed.length) console.log(`note: sfx loaded but never played by the code: ${neverPlayed.join(', ')}`);
console.log(`CROSSCHECK ${played.size} keys played by code/roster · ${sfxKeys.length} credited · ${roster.length} portrait sources`);
if (problems.length) {
  for (const p of problems) console.error('✗', p);
  process.exit(1);
}
console.log('AUDIT OK — 100% local portraits, 100% local SFX');
