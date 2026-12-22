#!/usr/bin/env node
/**
 * Asset audit gate: 100% local portraits (all four cuts of the portrait studio) + 100% local SFX (+ variants) + 100% local music phase beds
 * & fallback mood themes + 100% character theme manifest coverage.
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
const loudnessBlock = manifestSrc.slice(manifestSrc.indexOf('const LOUDNESS'), manifestSrc.indexOf('const VARIANT_KEYS'));
const commonSfx = [...loudnessBlock.matchAll(/^\s*([a-z0-9_]+):/gm)].map((m) => m[1]);
// Tra due mondi loads its own bank on demand. Check its recordings and credits too.
const foleySrc = readFileSync(resolve(root, 'src/vfx/cinematics/incursion/foley.ts'), 'utf8');
const sounds = foleySrc.match(/const sounds\s*=\s*\[([^\]]+)\]/)?.[1] ?? '';
const foley = [...sounds.matchAll(/['"]([a-z0-9_]+)['"]/g)].map(m => m[1]);
const foleyDir = 'public/assets/cinematics/golden-void';
sfxKeys.push(...foley.map(name => 'incursion_' + name));
const allSfxFiles = [
  ...commonSfx.map(name => ({ dir: 'public/assets/sfx', name, credit: name })),
  ...foley.map(name => ({ dir: foleyDir, name, credit: name + '.mp3' })),
  { dir: foleyDir, name: 'scape', credit: 'scape.mp3', duration: 39.2 },
];
const hasProbe = spawnSync('ffprobe', ['-version']).status === 0;

const problems = [];
let portraitsOk = 0;
const PORTRAIT_CUTS = [
  ['', 1040, 1248, true],
  ['sd', 640, 768, true],
  ['thumb', 256, 307, true],
  ['depth', 520, 624, false],
];
const portraitFrames = JSON.parse(readFileSync(resolve(root, 'src/data/portraitFrames.json'), 'utf8'));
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
    // the studio's cuts (scripts/portraits/build.py): the slab's picture, the handheld one, the interface thumbnail,
    // the relief map; every one a WebP of its exact size, the pictures cut out (alpha)
    for (const [dir, w, h, alpha] of PORTRAIT_CUTS) {
      const f = resolve(root, 'public/assets/portraits', dir, `${c.id}.webp`);
      if (!existsSync(f)) throw new Error(`${dir || 'hd'} missing`);
      const m = await sharp(f).metadata();
      if (m.format !== 'webp' || m.width !== w || m.height !== h) throw new Error(`${dir || 'hd'} ${m.format} ${m.width}×${m.height}`);
      if (alpha && !m.hasAlpha) throw new Error(`${dir || 'hd'} without alpha`);
    }
    if (!portraitFrames[c.id]?.m) throw new Error('no entry in src/data/portraitFrames.json');
    portraitsOk++;
  } catch (e) {
    problems.push(`portrait not built: ${c.id} (${e.message})`);
  }
}

// the sheet the flock flies with (`npm run flock`): everybody has a card on it, and the file is the one its index names
const flock = JSON.parse(readFileSync(resolve(root, 'src/data/flockAtlas.json'), 'utf8'));
const flockSheet = resolve(root, 'public', flock.image.replace(/^\//, ''));
if (!existsSync(flockSheet)) problems.push(`flock sheet missing: ${flock.image}`);
else {
  const m = await sharp(flockSheet).metadata();
  if (m.format !== 'webp' || m.width !== flock.width || m.height !== flock.height) problems.push(`flock sheet ${m.format} ${m.width}×${m.height}, not what its index says`);
}
const onSheet = new Set(flock.ids);
for (const c of roster) if (!onSheet.has(c.id)) problems.push(`no card in the flock: ${c.id} (npm run flock)`);

let sfxOk = 0;
const credits = new Map();
for (const { dir, name: k, credit, duration } of allSfxFiles) {
  const p = resolve(root, dir, `${k}.mp3`);
  const creditsPath = resolve(root, dir, 'CREDITS.md');
  if (!credits.has(dir)) credits.set(dir, existsSync(creditsPath) ? readFileSync(creditsPath, 'utf8') : '');
  if (!credits.get(dir).includes(`| ${credit} |`)) problems.push(`sfx not credited in ${dir}/CREDITS.md: ${k}`);
  if (!existsSync(p)) {
    problems.push(`sfx missing: ${k}`);
    continue;
  }
  if (statSync(p).size < 1500) {
    problems.push(`sfx too small: ${k}`);
    continue;
  }
  if (hasProbe) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:stream=codec_name,channels', '-of', 'json', p], { encoding: 'utf8' });
    try {
      const j = JSON.parse(r.stdout);
      const d = parseFloat(j.format.duration);
      if (duration !== undefined) {
        if (!(Math.abs(d - duration) < .05 && j.streams[0]?.channels === 2)) {
          throw new Error(`expected a ${duration}s stereo track, got ${d}s with ${j.streams[0]?.channels} channels`);
        }
      } else if (!(d > 0.02 && d < 6.5)) throw new Error(`duration ${d}s outside 0.02–6.5s (SFX only)`);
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
const SFX_LITERAL = /['"`]((?:ui|card|rarity|vfx|mythic|stat|clash|synergy|round|match|sudden|incursion)_[a-z0-9_]+)['"`]/g;
for (const f of srcFiles) for (const m of readFileSync(f, 'utf8').matchAll(SFX_LITERAL)) played.add(m[1]);
for (const k of played) if (!sfxKeys.includes(k)) problems.push(`sfx key used but not in manifest: ${k}`);
const neverPlayed = sfxKeys.filter((k) => !played.has(k));

const portraitSources = JSON.parse(readFileSync(resolve(root, 'scripts/portrait-sources.json'), 'utf8'));
for (const c of roster) if (!portraitSources[c.id]?.url) problems.push(`portrait without recorded source: ${c.id}`);
const rosterFiles = new Set(roster.map((c) => c.imagePath.split('/').pop()));
const extraPortraits = readdirSync(resolve(root, 'public/assets/portraits')).filter((f) => f.endsWith('.webp') && !rosterFiles.has(f));
const extraSfx = [...credits.keys()].flatMap(dir => readdirSync(resolve(root, dir))
  .filter(f => f.endsWith('.mp3') && !allSfxFiles.some(clip => clip.dir === dir && clip.name + '.mp3' === f)));

// Music phase beds & 14 fallback moods + 332 character theme mappings
const musicSources = JSON.parse(readFileSync(resolve(root, 'scripts/music-sources.json'), 'utf8'));
const musicCreditsPath = resolve(root, 'public/assets/music/CREDITS.md');
const musicCredits = existsSync(musicCreditsPath) ? readFileSync(musicCreditsPath, 'utf8') : '';
const validMoods = new Set();
let musicOk = 0;

for (const m of musicSources) {
  if (m.kind === 'fallback') validMoods.add(m.key);
  const p = resolve(root, m.outPath);
  if (!existsSync(p) || statSync(p).size < 8000) {
    problems.push(`music file missing or too small: ${m.outPath}`);
    continue;
  }
  if (hasProbe) {
    const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p], { encoding: 'utf8' });
    const d = parseFloat(r.stdout);
    if (!(d >= 5 && d <= 60)) {
      problems.push(`music invalid duration: ${m.outPath} (${d}s)`);
      continue;
    }
  }
  if (!musicCredits.includes(`| ${m.key} |`)) problems.push(`music not credited in public/assets/music/CREDITS.md: ${m.key}`);
  musicOk++;
}

let themesOk = 0;
const themesPath = resolve(root, 'src/data/themes.json');
if (!existsSync(themesPath)) {
  problems.push('themes.json missing: run npm run fetch:themes');
} else {
  const themes = JSON.parse(readFileSync(themesPath, 'utf8'));
  for (const c of roster) {
    const t = themes[c.id];
    if (!t) {
      problems.push(`theme missing for character: ${c.id}`);
      continue;
    }
    if (!validMoods.has(t.mood)) {
      problems.push(`invalid theme mood for ${c.id}: ${t.mood}`);
      continue;
    }
    if (t.previewUrl && !String(t.previewUrl).startsWith('https://')) {
      problems.push(`invalid previewUrl for ${c.id}: ${t.previewUrl}`);
      continue;
    }
    themesOk++;
  }
}

const customManifestPath = resolve(root, 'public/assets/themes/custom/manifest.json');
try {
  JSON.parse(readFileSync(customManifestPath, 'utf8'));
} catch (e) {
  problems.push(`invalid custom/manifest.json: ${e.message}`);
}

// table PBR maps (CAVEAU 07 master pack → scripts/build-table-textures.mjs): every map the engine declares is local
const tableSrc = readFileSync(resolve(root, 'src/engine/tableTextures.ts'), 'utf8');
const tableFiles = [...tableSrc.slice(tableSrc.indexOf('const DEFS'), tableSrc.indexOf('} as const')).matchAll(/\['([a-z0-9_]+)'/g)].map((m) => m[1]);
let tableOk = 0;
for (const f of tableFiles) {
  const p = resolve(root, 'public/assets/textures/table', `${f}.webp`);
  if (!existsSync(p) || statSync(p).size < 2048) {
    problems.push(`table texture missing or too small: ${f}.webp (run node scripts/build-table-textures.mjs <pack-dir>)`);
    continue;
  }
  try {
    const m = await sharp(p).metadata();
    if (m.format !== 'webp' || !m.width || !m.height) throw new Error(`format ${m.format}`);
    tableOk++;
  } catch (e) {
    problems.push(`table texture undecodable: ${f}.webp (${e.message})`);
  }
}
if (!tableFiles.length) problems.push('no table textures declared in src/engine/tableTextures.ts');

const pPct = Math.round((portraitsOk / roster.length) * 1000) / 10;
const sPct = Math.round((sfxOk / allSfxFiles.length) * 1000) / 10;
const mPct = Math.round((musicOk / musicSources.length) * 1000) / 10;
const tPct = Math.round((themesOk / roster.length) * 1000) / 10;
console.log(`PORTRAITS  ${portraitsOk}/${roster.length}  (${pPct}%)`);
console.log(`SFX        ${sfxOk}/${allSfxFiles.length}  (${sPct}%) · ${sfxKeys.length} semantic keys${hasProbe ? '' : '  [ffprobe unavailable]'}`);
console.log(`MUSIC      ${musicOk}/${musicSources.length}  (${mPct}%) · phase beds + fallback moods`);
console.log(`THEMES     ${themesOk}/${roster.length}  (${tPct}%) · character OSTs & fallback moods`);
console.log(`TABLE MAPS ${tableOk}/${tableFiles.length}  · PBR textures of the console table`);
if (extraSfx.length) console.log(`note: unreferenced sfx files: ${extraSfx.join(', ')}`);
if (extraPortraits.length) console.log(`note: portrait files not in the roster: ${extraPortraits.join(', ')}`);
if (neverPlayed.length) console.log(`note: sfx loaded but never played by the code: ${neverPlayed.join(', ')}`);
console.log(`CROSSCHECK ${played.size} keys played by code/roster · ${allSfxFiles.length} SFX files credited · ${roster.length} portrait sources`);
if (problems.length) {
  for (const p of problems) console.error('✗', p);
  process.exit(1);
}
console.log('AUDIT OK — 100% local portraits, 100% local SFX, 100% local music beds/fallbacks, 100% character themes, 100% table maps');
