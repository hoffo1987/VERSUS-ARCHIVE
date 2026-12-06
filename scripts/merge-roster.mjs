#!/usr/bin/env node
/**
 * Merges authored roster chunks into src/data/roster.json and portrait discovery results into
 * scripts/portrait-sources.json.
 *
 * Usage:
 *   node scripts/merge-roster.mjs roster <chunk.json...>      # chunks: arrays of CharacterData (+ optional wikiUrl)
 *   node scripts/merge-roster.mjs portraits <result.json...>  # results: { "<id>": { url, page, note? } }
 */
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const [mode, ...files] = process.argv.slice(2);
const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const MEDIUM_ORDER = { anime: 0, game: 1, comic: 2 };

if (mode === 'roster') {
  const seen = new Set();
  const out = [];
  const pages = {};
  for (const f of files) {
    const data = read(f);
    const list = Array.isArray(data) ? data : data.characters;
    for (const c of list) {
      if (seen.has(c.id)) throw new Error(`duplicate id ${c.id} in ${f}`);
      seen.add(c.id);
      if (c.wikiUrl) pages[c.id] = c.wikiUrl;
      const { wikiUrl: _drop, ...clean } = c;
      out.push(clean);
    }
  }
  out.sort((a, b) => MEDIUM_ORDER[a.medium] - MEDIUM_ORDER[b.medium] || a.name.localeCompare(b.name));
  writeFileSync(resolve(root, 'src/data/roster.json'), JSON.stringify(out, null, 2) + '\n');
  const srcPath = resolve(root, 'scripts/portrait-sources.json');
  const sources = existsSync(srcPath) ? read(srcPath) : {};
  for (const [id, page] of Object.entries(pages)) sources[id] = { url: sources[id]?.url ?? '', page: sources[id]?.page || page, ...(sources[id]?.alternates ? { alternates: sources[id].alternates } : {}) };
  writeFileSync(srcPath, JSON.stringify(sources, null, 2) + '\n');
  console.log(`roster.json: ${out.length} characters · portrait pages: ${Object.keys(pages).length}`);
} else if (mode === 'portraits') {
  const srcPath = resolve(root, 'scripts/portrait-sources.json');
  const sources = existsSync(srcPath) ? read(srcPath) : {};
  let n = 0;
  for (const f of files) {
    for (const [id, entry] of Object.entries(read(f))) {
      if (!entry || !entry.url) continue;
      const prev = sources[id] ?? {};
      const alternates = [...new Set([...(prev.alternates ?? []), ...(prev.url && prev.url !== entry.url ? [prev.url] : []), ...(entry.alternates ?? [])])];
      sources[id] = { url: entry.url, page: entry.page || prev.page || '', ...(alternates.length ? { alternates } : {}) };
      n++;
    }
  }
  writeFileSync(srcPath, JSON.stringify(sources, null, 2) + '\n');
  console.log(`portrait-sources.json: ${n} urls merged (${Object.keys(sources).length} entries)`);
} else {
  console.error('usage: merge-roster.mjs roster|portraits <files...>');
  process.exit(1);
}
