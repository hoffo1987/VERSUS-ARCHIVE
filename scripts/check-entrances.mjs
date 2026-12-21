#!/usr/bin/env node
/** Validate the same lazy registry used by the game. No renderer or dev server required. */
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { createServer } from 'vite';

const roster = JSON.parse(readFileSync(new URL('../src/data/roster.json', import.meta.url), 'utf8'));
const problems = [];
const check = (ok, id, message) => { if (!ok) problems.push(`${id} — ${message}`); };
const byTier = { common: 0, rare: 0, epic: 0 };
const motions = new Map(), cuts = new Map(), builds = new Map(), sounds = new Map(), scenery = new Map();
let cueCount = 0;
let bankSize = 0, instruments = 0;
function unique(map, value, id, what) {
  check(!map.has(value), id, `${what} shared with ${map.get(value)}`);
  map.set(value, id);
}
function finite(item, id, path) {
  if (typeof item === 'number') check(Number.isFinite(item), id, `non-finite ${path}`);
  else if (item && typeof item === 'object') {
    for (const [k, child] of Object.entries(item)) finite(child, id, `${path}.${k}`);
  }
}
function checkRecordings(bank) {
  const root = new URL('../public/assets/entrances/', import.meta.url);
  const urls = new Map(), hashes = new Map();
  for (const [key, def] of Object.entries(bank)) {
    check(def.pitchJitter === 0 && def.minInterval === 0, key, 'score must control pitch and timing');
    for (const { url } of [def, ...(def.variants ?? [])]) unique(urls, url, key, 'audio file');
  }
  for (const group of readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory())) {
    const dir = new URL(group.name + '/', root);
    const credits = JSON.parse(readFileSync(new URL('credits.json', dir), 'utf8'));
    const files = readdirSync(dir).filter(file => file.endsWith('.wav'));
    for (const c of credits) {
      check(files.includes(c.file) && c.author && c.title && c.changes && c.url.startsWith('https://'),
        c.file, 'missing file or incomplete recording credits');
      check(c.license === 'CC0-1.0' && c.licenseUrl === 'https://creativecommons.org/publicdomain/zero/1.0/',
        c.file, 'review recording license');
    }
    for (const file of files) {
      const url = '/assets/entrances/' + group.name + '/' + file;
      check(urls.delete(url), file, 'recording is absent from the bank');
      check(credits.some(c => c.file === file), file, 'missing attribution');
      const wav = readFileSync(new URL(file, dir));
      const bytes = wav.length - 44;
      check(wav.toString('ascii', 0, 4) === 'RIFF' && wav.toString('ascii', 8, 16) === 'WAVEfmt ' &&
        wav.readUInt32LE(4) === wav.length - 8 && wav.readUInt16LE(20) === 1 && wav.readUInt16LE(22) === 1 &&
        wav.readUInt32LE(24) === 44100 && wav.readUInt16LE(34) === 16 && wav.toString('ascii', 36, 40) === 'data' &&
        wav.readUInt32LE(40) === bytes && bytes > 0 && bytes % 2 === 0, file, 'expected mono PCM16 WAV at 44100 Hz');
      unique(hashes, createHash('sha256').update(wav.subarray(44)).digest('hex'), file, 'duplicate audio');
      let peak = 0, sum = 0, energy = 0;
      for (let i = 44; i < wav.length; i += 2) {
        const x = wav.readInt16LE(i) / 32768;
        peak = Math.max(peak, Math.abs(x));
        sum += x;
        energy += x * x;
      }
      const rms = Math.sqrt(energy * 2 / bytes);
      check(peak < 0.99 && rms > 0.05 && rms < 0.2 && Math.abs(sum * 2 / bytes) < 0.01,
        file, 'check clipping, loudness and DC offset');
      check(!wav.readInt16LE(44) && !wav.readInt16LE(wav.length - 2), file, 'fade the cut at both ends');
    }
  }
  for (const [url, key] of urls) check(false, key, 'missing recording ' + url);
  return hashes.size;
}

// Canvas Path2D silently stops at an incomplete command. Check the subset used
// for the masks, including repeated coordinates and implicit line segments.
function checkPath(d, id) {
  const arity = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
  check(/^\s*[Mm]/.test(d), id, 'mask needs a starting point');
  check(!/[^a-z0-9+.,\s-]/i.test(d), id, 'unknown mask symbol');
  for (const [part, op, args] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const n = arity[op.toUpperCase()];
    const numbers = args.match(/[-+]?(?:\d*\.\d+|\d+\.?\d*)/g) ?? [];
    check(n === 0 ? !numbers.length : numbers.length > 0 && numbers.length % n === 0, id, `invalid mask command ${part}`);
    if (op.toUpperCase() === 'A') {
      for (let i = 0; i < numbers.length; i += n) {
        check(+numbers[i] > 0 && +numbers[i + 1] > 0 && /^[01]$/.test(numbers[i + 3]) &&
          /^[01]$/.test(numbers[i + 4]), id, `invalid arc ${part}`);
      }
    }
  }
}

const app = await createServer({
  configFile: false, appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
  optimizeDeps: { noDiscovery: true },
  resolve: { alias: [{ find: /^three$/, replacement: 'three/webgpu' }] },
});
try {
  const { TAKES } = await app.ssrLoadModule('/src/vfx/entrances/index.ts');
  const { OPENINGS } = await app.ssrLoadModule('/src/vfx/entrances/epic/index.ts');
  const { SCENERY } = await app.ssrLoadModule('/src/vfx/entrances/epic/scenery.ts');
  const { sequence } = await app.ssrLoadModule('/src/vfx/entrances/epic/rig.ts');
  const { INSTRUMENTS } = await app.ssrLoadModule('/src/vfx/entrances/instruments.ts');
  const { SURFACES } = await app.ssrLoadModule('/src/vfx/entrances/foley.ts');
  const { RECORDINGS, foleySound } = await app.ssrLoadModule('/src/vfx/entrances/recordings.ts');
  bankSize = checkRecordings(RECORDINGS);
  instruments = INSTRUMENTS.length;
  for (const name of INSTRUMENTS) check(RECORDINGS['instrument/' + name], name, 'missing instrument');
  for (const name of SURFACES) for (const rate of [0.5, 1, 2]) {
    check(RECORDINGS[foleySound(name, rate)], name, 'missing recording at playback rate ' + rate);
  }

  // An immediate draw may interrupt a partially baked brush. The paused
  // generator must not overwrite the result or allocate another texture.
  const { palette } = await app.ssrLoadModule('/src/vfx/entrances/bake.ts');
  let bakes = 0;
  const brushes = palette(function* (key) { bakes++; yield; yield; return { key }; });
  const warm = brushes.prime('foil');
  warm.next();
  const brush = brushes.get('foil');
  check(warm.next().done && brush.key === 'foil' && brushes.get('foil') === brush && bakes === 1,
    'brushes', 'on-demand and background work must share the same texture');
  const { SIGNATURES, entranceFor } = await app.ssrLoadModule('/src/vfx/signatures/sets/index.ts');
  const ids = new Set(roster.map(c => c.id));
  for (const id of new Set([...Object.keys(TAKES), ...Object.keys(OPENINGS), ...Object.keys(SCENERY)])) {
    check(ids.has(id), id, 'no character in roster');
  }
  for (const c of roster) {
    const { id, rarity } = c;
    const score = TAKES[id], opening = OPENINGS[id], sig = SIGNATURES[id];
    check(!!opening === (rarity === 'epic'), id, 'prologues belong on all Epic cards only');
    const pieces = SCENERY[id];
    check(!!pieces === (rarity === 'epic'), id, 'personal scenery belongs on all Epic cards only');
    if (pieces) {
      finite(pieces, id, 'scenery');
      unique(scenery, JSON.stringify(pieces.map(p => p.profile)), id, 'scenery silhouette');
      check(pieces.length > 0, id, 'empty scenery');
      for (const p of pieces) {
        check(p.scale !== 0, id, 'invisible scenery');
        checkPath(p.profile, id);
        for (const detail of [p.facet, p.line, p.lamps]) if (detail) checkPath(detail, id);
      }
    }
    if (rarity === 'mythic') {
      check(!score && !entranceFor(c), id, 'personal entrance overrides a Mythic');
      continue;
    }
    byTier[rarity]++;
    check(score, id, 'missing choreography');
    check(typeof sig === 'function' || typeof sig?.main === 'function', id, 'missing signature prop');
    if (!score) continue;
    unique(motions, JSON.stringify(score.keys), id, 'choreography');
    if (opening) {
      check(opening.lead > 0 && opening.cues.length && typeof opening.build === 'function', id, 'incomplete prologue');
      check(opening.cues.some(e => e.kind === 'foley' && e.at < opening.lead), id, 'missing prologue sound');
      unique(builds, opening.build, id, 'prologue');
    }
    const take = opening ? sequence(score, opening) : score;
    check(score.effects.some(e => e.kind === 'foley'), id, 'missing prop sound');
    const cues = take.effects.filter(e => e.kind === 'foley').sort((a, b) => a.at - b.at);
    unique(sounds, JSON.stringify(cues), id, 'prop sound sequence');
    for (const e of cues) {
      cueCount++;
      check(SURFACES.includes(e.surface) && e.rate > 0 && e.volume > 0 && e.volume <= 1, id, 'invalid prop sound');
      check(Math.abs(e.pan) <= 1 && Math.abs(e.panEnd) <= 1, id, 'invalid stereo pan');
    }
    check(take.keys.length && score.beat > 0, id, 'no movement or signature mark');
    for (const keys of [take.keys, take.views]) {
      for (const [i, k] of keys.entries()) {
        const last = i ? keys[i - 1].at : k.kind === 'view' ? -1 : opening?.lead ?? 0;
        check(k.at > last, id, `${k.kind} at ${k.at} follows ${last}`);
      }
    }
    const { shot } = entranceFor(c);
    check(shot.moves.every(m => m.over === undefined || m.over > 0), id, 'invalid camera duration');
    finite(take, id, 'take');
    finite(shot, id, 'shot');
    for (const pose of [take.from, ...take.keys.map(k => k.pose)]) {
      check(pose.length >= 2 && (pose[6] ?? 100) > 0, id, 'invalid position or scale');
    }
    const backgrounds = take.effects.filter(e => e.kind === 'setting' || e.kind === 'gobo');
    const kind = opening ? 'setting' : 'gobo';
    check(backgrounds.length === 1 && backgrounds[0].kind === kind, id, `expected one ${kind}`);
    check(take.effects.some(e => e.kind === 'rim'), id, 'missing rim reflection');
    for (const e of take.effects) {
      check(e.at >= 0 && (!('span' in e) || e.span > 0), id, `invalid timing for ${e.kind}`);
      if (e.kind === 'stroke') check(e.path.length >= 2 && e.width > 0, id, 'empty stroke');
      if (e.kind === 'rim') check(e.from !== e.to && e.power > 0, id, 'empty rim reflection');
      if (e.kind === 'fan' || e.kind === 'scatter') check(Number.isInteger(e.count) && e.count > 0, id, 'invalid particle count');
      if (e.kind === 'blink') check(e.at > take.beat || e.at + e.span <= take.beat, id, 'portrait hidden at the signature');
      if (e.kind === 'setting') {
        check(!!e.moon === (e.sky === 'moon'), id, 'missing or misplaced lunar phase');
        if (e.moon) check(e.moon.lit >= 0 && e.moon.lit <= 1 && e.moon.radius > 0, id, 'invalid moon');
      }
      if (e.kind === 'gobo') {
        unique(cuts, e.shade, id, 'light mask');
        checkPath(e.shade, id);
        if (e.edge) checkPath(e.edge, id);
      }
    }
  }
} finally {
  await app.close();
}

console.log(`${motions.size} individual entrances (${byTier.common} Cult, ${byTier.rare} Rare, ${byTier.epic} Epic), ${cuts.size} masks, ${builds.size} prologues, ${scenery.size} backdrops.`);
console.log(`${sounds.size} prop sound sequences, ${cueCount} scored cues. Tested ${bankSize} sounds and ${instruments} instruments.`);
if (problems.length) {
  console.error(problems.join('\n'));
  process.exitCode = 1;
}
