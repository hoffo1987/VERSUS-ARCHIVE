#!/usr/bin/env node
/**
 * Roster validator. Usage:
 *   node scripts/validate-roster.mjs                 # validates src/data/roster.json
 *   node scripts/validate-roster.mjs a.json b.json   # validates partial files (merged)
 * Flags: --partial  (skip global distribution checks)
 */
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const partial = args.includes('--partial');
const files = args.filter((a) => !a.startsWith('--'));
const paths = files.length ? files : [resolve(root, 'src/data/roster.json')];

export const ARCHETYPES = ['slash', 'impact', 'glitch', 'flame', 'frost', 'shadow', 'cosmic', 'lightning', 'halftone', 'aura', 'stealth', 'mech'];
export const TAGS = [
  'Villain', 'Anti-Hero', 'Speedster', 'Godslayer', 'Mecha', 'Shonen', 'RPG-Hero', 'Cosmic', 'Meme-Legend',
  'Swordmaster', 'Brawler', 'Genius', 'Immortal', 'Time-Bender', 'Demon', 'Marvel', 'DC',
];
export const CINEMATICS = [
  'domain-void', 'judgment-cut', 'one-punch', 'ultra-surge', 'rip-and-tear', 'atomic-reassemble', 'requiem-loop',
  'warp-star-singularity', 'spartan-rage', 'supernova-wing', 'chaos-hex', 'speedforce-blitz', 'giga-drill',
  'ultrakill-ricochet', 'solar-flare', 'shrine-slash', 'kyoka-suigetsu', 'latverian-decree', 'gaster-flash',
  'za-warudo', 'infinity-snap', 'gate-of-babylon',
 'gura-gura-quake', 'atomic-breath', 'omega-sanction', 'raging-demon', 'bullet-time', 'goal-of-all-life', 'hakai', 'cruel-sun', 'world-devourer', 'infinite-tsukuyomi', 'the-almighty', 'determination', 'triforce-of-power', 'ashina-cross', 'light-of-judgment', 'weirdmageddon', 'eye-of-agamotto', 'phoenix-force', 'psystrike', 'venuzdonoa', 'ring-rush',
  // delta 2026-12-08: 13 new Mythics + 11 promoted to Mythic
  'ryujin-jakka', 'temporal-do-over', 'legendary-wrath', 'god-in-the-flask', 'ankhseram-curse', 'kamusari', 'star-forger',
  'keeper-of-time', 'alpha-judgment', 'hyper-goner', 'gravity-beam', 'viltrum-conquest', 'planet-eater',
  'celestial-vote', 'control-art-zero', 'mantra-wrath', 'what-is-a-man', 'the-eclipse', 'demon-progenitor', 'beelzebuth',
  'golden-void', 'arise', 'sun-breathing', 'ogre-back',
];
export const SFX_KEYS = [
  ...ARCHETYPES.map((a) => `vfx_${a}`),
  'mythic_void', 'mythic_timestop', 'mythic_snap', 'mythic_coin', 'mythic_laser', 'mythic_drill', 'mythic_punch',
  'mythic_wings', 'mythic_portal', 'mythic_glass', 'mythic_thunder', 'mythic_charge', 'mythic_rumble',
  'mythic_sword_draw', 'mythic_star', 'mythic_explosion',
];
const STAT_KEYS = ['pwr', 'spd', 'hax', 'dur', 'biq', 'skl', 'cap'];
const SUM_RANGE = { common: [220, 385], rare: [360, 475], epic: [445, 565], mythic: [535, 655] };
const HEX = /^#[0-9A-Fa-f]{6}$/;
const ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const errors = [];
const warns = [];
let all = [];
for (const p of paths) {
  try {
    const data = JSON.parse(readFileSync(p, 'utf8'));
    if (!Array.isArray(data)) throw new Error('root must be an array');
    all = all.concat(data);
  } catch (e) {
    errors.push(`${p}: ${e.message}`);
  }
}

const seen = new Set();
for (const c of all) {
  const tag = c?.id ?? '(no id)';
  const err = (m) => errors.push(`${tag}: ${m}`);
  if (!c || typeof c !== 'object') { err('not an object'); continue; }
  if (!ID.test(c.id ?? '')) err('id must be kebab-case ascii');
  if (seen.has(c.id)) err('duplicate id');
  seen.add(c.id);
  for (const f of ['name', 'series', 'tagline']) if (typeof c[f] !== 'string' || !c[f].trim()) err(`missing ${f}`);
  if (typeof c.tagline === 'string' && c.tagline.length > 90) warns.push(`${tag}: tagline > 90 chars`);
  if (!['anime', 'game', 'comic'].includes(c.medium)) err('medium must be anime|game|comic');
  if (!['common', 'rare', 'epic', 'mythic'].includes(c.rarity)) err('bad rarity');
  if (!c.stats) { err('missing stats'); continue; }
  let sum = 0;
  let min = 101;
  for (const k of STAT_KEYS) {
    const v = c.stats[k];
    if (!Number.isInteger(v) || v < 1 || v > 100) err(`stat ${k} must be integer 1..100`);
    sum += v; min = Math.min(min, v);
  }
  const extra = Object.keys(c.stats).filter((k) => !STAT_KEYS.includes(k));
  if (extra.length) err(`unknown stats ${extra}`);
  const r = SUM_RANGE[c.rarity];
  if (r && (sum < r[0] || sum > r[1])) err(`stat sum ${sum} outside ${c.rarity} range ${r}`);
  if ((c.rarity === 'mythic' || c.rarity === 'epic') && min > (c.rarity === 'mythic' ? 60 : 55))
    err(`${c.rarity} needs a real weakness (min stat ${min})`);
  if (!Array.isArray(c.tags) || c.tags.length < 1 || c.tags.length > 4) err('tags must be 1..4');
  else for (const t of c.tags) if (!TAGS.includes(t)) err(`unknown tag "${t}"`);
  const v = c.vfx ?? {};
  if (!ARCHETYPES.includes(v.archetype)) err(`bad archetype ${v.archetype}`);
  if (!HEX.test(v.primaryColor ?? '') || !HEX.test(v.secondaryColor ?? '')) err('colors must be #RRGGBB');
  if (!SFX_KEYS.includes(v.sfxKey)) err(`bad sfxKey ${v.sfxKey}`);
  if (c.rarity === 'mythic') {
    if (!CINEMATICS.includes(v.mythicCinematicId)) err(`mythic needs mythicCinematicId from list (got ${v.mythicCinematicId})`);
  } else if (v.mythicCinematicId) err('only mythic characters have a mythicCinematicId');
  if (c.imagePath !== `/assets/portraits/${c.id}.webp`) err(`imagePath must be /assets/portraits/${c.id}.webp`);
}

if (!partial) {
  const by = (k) => all.reduce((m, c) => ((m[c[k]] = (m[c[k]] ?? 0) + 1), m), {});
  const rar = by('rarity');
  const med = by('medium');
  console.log('count', all.length, 'rarity', rar, 'medium', med);
  if (all.length < 130) errors.push(`roster too small: ${all.length}`);
  const cines = new Set(all.filter((c) => c.rarity === 'mythic').map((c) => c.vfx.mythicCinematicId));
  if (cines.size < 18) errors.push(`only ${cines.size} distinct mythic cinematics`);
  const tagCount = {};
  for (const c of all) for (const t of c.tags) tagCount[t] = (tagCount[t] ?? 0) + 1;
  console.log('tags', tagCount);
  const series = by('series');
  console.log('multi-character series', Object.fromEntries(Object.entries(series).filter(([, n]) => n > 1)));
}

for (const w of warns) console.warn('WARN', w);
if (errors.length) {
  for (const e of errors) console.error('ERROR', e);
  console.error(`\n${errors.length} error(s) in ${all.length} characters`);
  process.exit(1);
}
console.log(`OK — ${all.length} characters valid`);
