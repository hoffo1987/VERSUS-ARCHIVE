#!/usr/bin/env node
/**
 * Safely install a choreography draft into src/ while the dev server is running.
 *   node scripts/fx-install.cjs <draft.ts> <dest.ts>
 * A syntax error in any entrance module breaks the whole FX lab (every module is statically
 * imported), so the draft is parsed first (oxc, via rolldown) and only copied into place when it
 * is syntactically valid. Exit 1 with the diagnostics otherwise.
 */
const fs = require('node:fs');
const { parseSync } = require('rolldown/experimental');

const [draft, dest] = process.argv.slice(2);
if (!draft || !dest) {
  console.error('usage: fx-install.cjs <draft.ts> <dest.ts>');
  process.exit(2);
}
const src = fs.readFileSync(draft, 'utf8');
const res = parseSync(dest, src, { lang: 'ts', sourceType: 'module' });
const errors = res.errors ?? [];
if (errors.length) {
  for (const e of errors) {
    const at = e.labels?.[0]?.start ?? 0;
    const line = src.slice(0, at).split('\n').length;
    console.error(`${dest}:${line} ${e.message}`);
  }
  process.exit(1);
}
fs.writeFileSync(dest, src);
console.log(`installed ${dest}`);
