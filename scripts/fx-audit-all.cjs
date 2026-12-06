#!/usr/bin/env node
/**
 * Phase-3 gate helper: run every entrance (12 archetypes + all mythic cinematics) through the
 * FX lab headless capture with the contract audit, and print a summary table.
 *   node scripts/fx-audit-all.cjs [outDir] [--base http://127.0.0.1:5173] [--only key1,key2]
 * Requires the dev server. Exit 1 if any entrance has runtime errors or contract problems.
 */
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const base = flag('--base') ?? 'http://127.0.0.1:5173';
const only = flag('--only');
const outDir = args.find((a, i) => !a.startsWith('--') && !['--base', '--only'].includes(args[i - 1])) ?? '/tmp/fx-audit';
fs.mkdirSync(outDir, { recursive: true });

const ARCHETYPES = ['slash', 'impact', 'glitch', 'flame', 'frost', 'shadow', 'cosmic', 'lightning', 'halftone', 'aura', 'stealth', 'mech'];
const cineDir = path.join(__dirname, '..', 'src', 'vfx', 'cinematics');
const CINEMATICS = fs
  .readdirSync(cineDir)
  .filter((f) => f.endsWith('.ts'))
  .map((f) => f.replace(/\.ts$/, ''))
  .sort();

let keys = [...ARCHETYPES.map((a) => `arch:${a}`), ...CINEMATICS.map((c) => `cine:${c}`)];
if (only) keys = keys.filter((k) => only.split(',').includes(k));

const rows = [];
for (const key of keys) {
  let report = null;
  let raw = '';
  try {
    raw = execFileSync('node', [path.join(__dirname, 'fx-snap.cjs'), key, outDir, '--base', base], {
      encoding: 'utf8',
      timeout: 240000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (e) {
    raw = String(e.stdout ?? '');
  }
  try {
    report = JSON.parse(raw.slice(raw.indexOf('{')));
  } catch {
    report = null;
  }
  const row = report
    ? {
        key,
        duration: +(report.duration ?? 0).toFixed(2),
        kind: report.kind,
        errors: report.errors.length,
        problems: report.problems.length ? report.problems.join('; ') : '',
        sheet: report.sheet,
      }
    : { key, duration: 0, kind: '?', errors: 1, problems: 'capture failed', sheet: '' };
  rows.push(row);
  const ok = row.errors === 0 && !row.problems;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${key.padEnd(30)} ${String(row.duration).padStart(5)}s  ${row.errors ? `${row.errors} errors ` : ''}${row.problems}`);
}
const failed = rows.filter((r) => r.errors || r.problems);
fs.writeFileSync(path.join(outDir, 'audit-summary.json'), JSON.stringify(rows, null, 2));
console.log(`\n${rows.length - failed.length}/${rows.length} entrances clean. Summary: ${path.join(outDir, 'audit-summary.json')}`);
process.exit(failed.length ? 1 : 0);
