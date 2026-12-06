#!/usr/bin/env node
/**
 * Roster data contract for the HUD (runs before every build):
 *   node scripts/lint-roster.mjs [roster.json]
 *
 * - unique ids;
 * - the 7 stats are integers 1..100;
 * - imagePath points to an existing file under public/;
 * - name ≤ 28 characters; `short` ≤ 14 and required when name > 14;
 * - series ≤ 28 characters; tagline ≤ 90 characters.
 *
 * Exits 1 with the list of ids out of contract. (Rarity ranges, tags, archetypes and cinematics are
 * checked by scripts/validate-roster.mjs.)
 */
import { readFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const roster = JSON.parse(readFileSync(process.argv[2] ?? resolve(root, 'src/data/roster.json'), 'utf8'));

export const LIMITS = { name: 28, short: 14, series: 28, tagline: 90 };
const STAT_KEYS = ['pwr', 'spd', 'hax', 'dur', 'biq', 'skl', 'cap'];

const problems = new Map();
const flag = (id, msg) => problems.set(id, [...(problems.get(id) ?? []), msg]);
const len = (s) => [...(s ?? '')].length; // code points: "Ō" counts as one

const seen = new Set();
for (const c of roster) {
  const id = c?.id ?? '(no id)';
  if (seen.has(id)) flag(id, 'duplicate id');
  seen.add(id);
  for (const k of STAT_KEYS) {
    const v = c.stats?.[k];
    if (!Number.isInteger(v) || v < 1 || v > 100) flag(id, `stat ${k}=${v} not an integer 1..100`);
  }
  if (typeof c.imagePath !== 'string' || !existsSync(resolve(root, 'public', c.imagePath.replace(/^\//, ''))))
    flag(id, `imagePath missing on disk: ${c.imagePath}`);
  if (typeof c.name !== 'string' || !c.name.trim()) flag(id, 'missing name');
  else if (len(c.name) > LIMITS.name) flag(id, `name "${c.name}" is ${len(c.name)} > ${LIMITS.name}`);
  if (c.short !== undefined) {
    if (typeof c.short !== 'string' || !c.short.trim()) flag(id, 'short must be a non-empty string');
    else if (len(c.short) > LIMITS.short) flag(id, `short "${c.short}" is ${len(c.short)} > ${LIMITS.short}`);
  } else if (len(c.name) > LIMITS.short) flag(id, `name "${c.name}" is ${len(c.name)} > ${LIMITS.short}: needs short`);
  if (len(c.series) > LIMITS.series) flag(id, `series "${c.series}" is ${len(c.series)} > ${LIMITS.series}`);
  if (len(c.tagline) > LIMITS.tagline) flag(id, `tagline is ${len(c.tagline)} > ${LIMITS.tagline}`);
}

if (problems.size) {
  console.error(`lint-roster: ${problems.size} character(s) out of contract`);
  for (const [id, msgs] of problems) console.error(`  ${id}: ${msgs.join('; ')}`);
  process.exit(1);
}
console.log(`lint-roster: OK — ${roster.length} characters in contract (name ≤ ${LIMITS.name}, short ≤ ${LIMITS.short}, series ≤ ${LIMITS.series}, tagline ≤ ${LIMITS.tagline})`);
