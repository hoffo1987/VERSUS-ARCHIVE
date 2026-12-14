#!/usr/bin/env node
/**
 * Roster-wide entrance audit (FX Lab, step mode): plays EVERY character's entrance — archetype + signature,
 * or its mythic cinematic — in one headless session and runs the lab's contract audit after the end
 * (+2.4 s) and after a skip at ~45 %.
 *   node scripts/fx-audit-roster.cjs [outDir] [--base http://127.0.0.1:5173] [--only id1,id2] [--workers 3]
 *                                    [--no-skip] [--shots 0.72]
 * --shots f   also saves one frame per entrance at fraction f of its duration (<outDir>/<id>.png);
 *              a comma list (0.45,0.7,0.9,1.15) saves <outDir>/<id>@<f>.png for each fraction.
 * Requires the dev server. Exit 1 if any entrance logs runtime errors or breaks the contract.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : undefined;
};
const FLAGS_WITH_VALUE = ['--base', '--only', '--workers', '--shots'];
const base = flag('--base') ?? 'http://127.0.0.1:5173';
const only = flag('--only');
const workers = Math.max(1, Number(flag('--workers') ?? 3));
const shots = flag('--shots') !== undefined ? flag('--shots').split(',').map(Number).sort((a, b) => a - b) : null;
const doSkip = !args.includes('--no-skip');
const outDir = args.find((a, i) => !a.startsWith('--') && !FLAGS_WITH_VALUE.includes(args[i - 1])) ?? '/tmp/fx-audit-roster';
fs.mkdirSync(outDir, { recursive: true });

const roster = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'roster.json'), 'utf8'));
let ids = roster.map((c) => c.id);
if (only) ids = ids.filter((id) => only.split(',').includes(id));

async function runWorker(browser, slice, rows) {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  await page.goto(`${base}/?lab&webgl&step`, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => window.__LAB && window.__LAB.ready, null, { timeout: 180000 });
  await page.evaluate(() => window.__LAB.ready);
  for (const id of slice) {
    const errStart = await page.evaluate(() => window.__LAB.errors.length);
    const conStart = consoleErrors.length;
    let row;
    try {
      const info = await page.evaluate((k) => window.__LAB.prepare(k), id);
      const total = Math.round(info.duration * 1000);
      let reached = 0;
      for (const f of shots ?? []) {
        reached = Math.max(reached, Math.round(total * f));
        await page.evaluate((m) => window.__LAB.stepTo(m), reached);
        await page.screenshot({ path: path.join(outDir, shots.length > 1 ? `${id}@${f}.png` : `${id}.png`) });
      }
      // speed ramps and hit-stops stretch the real playback past the timeline (up to 1.6 s): the 2.4 s its last
      // effects get to fade count from the moment the entrance really finishes, as in fx-snap
      let end = Math.max(reached, total);
      await page.evaluate((m) => window.__LAB.stepTo(m), end);
      for (let extra = 0; extra < 12000 && !(await page.evaluate(() => window.__LAB.audit().finished)); extra += 250) {
        end += 250;
        await page.evaluate((m) => window.__LAB.stepTo(m), end);
      }
      await page.evaluate((m) => window.__LAB.stepTo(m), end + 2400);
      const audit = await page.evaluate(() => window.__LAB.audit());
      let skipAudit = null;
      if (doSkip) {
        await page.evaluate((k) => window.__LAB.prepare(k), id);
        await page.evaluate((m) => window.__LAB.stepTo(m), Math.round(total * 0.45));
        await page.evaluate(() => window.__LAB.skip());
        await page.evaluate((m) => window.__LAB.stepTo(m), Math.round(total * 0.45) + 2400);
        skipAudit = await page.evaluate(() => window.__LAB.audit());
      }
      const labErrors = await page.evaluate((n) => window.__LAB.errors.slice(n), errStart);
      const errors = [...new Set([...labErrors, ...consoleErrors.slice(conStart)])].filter((e) => !/favicon|AudioContext|autoplay/i.test(e));
      const problems = [...audit.problems.map((p) => `end: ${p}`), ...(skipAudit?.problems ?? []).map((p) => `skip: ${p}`)];
      row = { id, kind: info.kind, duration: +info.duration.toFixed(2), errors, problems };
    } catch (e) {
      row = { id, kind: '?', duration: 0, errors: [`capture failed: ${e.message}`], problems: [] };
    }
    rows.push(row);
    const ok = !row.errors.length && !row.problems.length;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${id.padEnd(26)} ${row.kind.padEnd(9)} ${String(row.duration).padStart(5)}s ${row.errors.length ? `${row.errors.length} errors: ${row.errors[0].slice(0, 160)} ` : ''}${row.problems.join('; ')}`);
  }
  await page.close();
}

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const rows = [];
  const slices = Array.from({ length: workers }, (_, w) => ids.filter((_, i) => i % workers === w));
  await Promise.all(slices.map((s) => runWorker(browser, s, rows)));
  await browser.close();
  rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  const failed = rows.filter((r) => r.errors.length || r.problems.length);
  fs.writeFileSync(path.join(outDir, 'roster-audit.json'), JSON.stringify(rows, null, 2));
  const byKind = rows.reduce((m, r) => ((m[r.kind] = (m[r.kind] ?? 0) + 1), m), {});
  console.log(`\n${rows.length - failed.length}/${rows.length} entrances clean (${Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(', ')}).`);
  if (failed.length) console.log(`failed: ${failed.map((r) => r.id).join(', ')}`);
  console.log(`report: ${path.join(outDir, 'roster-audit.json')}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
