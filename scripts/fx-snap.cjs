#!/usr/bin/env node
/**
 * Headless capture of an entrance choreography (FX LAB step mode).
 *   node scripts/fx-snap.cjs <key> <outDir> [ms,ms,...] [--base http://127.0.0.1:5173]
 * key: character id | arch:<archetype> | cine:<cinematic-id>
 * Writes <outDir>/<key>-<ms>.png, a contact sheet <outDir>/<key>-sheet.png and prints a JSON report
 * { key, duration, kind, errors[] } (exit code 1 if runtime errors were logged).
 */
const { chromium } = require('playwright');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const baseIdx = args.indexOf('--base');
const base = baseIdx >= 0 ? args[baseIdx + 1] : 'http://127.0.0.1:5173';
const pos = args.filter((a, i) => !a.startsWith('--') && (baseIdx < 0 || (i !== baseIdx + 1)));
const [key, outDir = '/tmp/fx-snap', msArg] = pos;
if (!key) {
  console.error('usage: fx-snap.cjs <key> <outDir> [ms,...]');
  process.exit(2);
}
fs.mkdirSync(outDir, { recursive: true });
const safe = key.replace(/[^a-z0-9-]+/gi, '_');

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  await page.goto(`${base}/?lab&webgl&step`, { waitUntil: 'load', timeout: 120000 });
  await page.waitForFunction(() => window.__LAB && window.__LAB.ready, null, { timeout: 120000 });
  await page.evaluate(() => window.__LAB.ready);
  const info = await page.evaluate((k) => window.__LAB.prepare(k), key);
  const total = Math.round(info.duration * 1000);
  const marks = msArg
    ? msArg.split(',').map(Number)
    : [0.12, 0.3, 0.5, 0.7, 0.9, 1.0].map((f) => Math.round(total * f) + (f === 1 ? 250 : 0));
  const files = [];
  for (const ms of marks) {
    await page.evaluate((m) => window.__LAB.stepTo(m), ms);
    const f = path.join(outDir, `${safe}-${String(ms).padStart(4, '0')}.png`);
    await page.screenshot({ path: f });
    files.push(f);
  }
  const labErrors = await page.evaluate(() => window.__LAB.errors.slice());
  await browser.close();
  try {
    execFileSync('montage', [...files, '-geometry', '480x270+2+2', '-tile', '3x', '-background', '#111', path.join(outDir, `${safe}-sheet.png`)]);
  } catch {
    /* montage optional */
  }
  const errors = [...new Set([...labErrors, ...consoleErrors])].filter((e) => !/favicon|AudioContext|autoplay/i.test(e));
  console.log(JSON.stringify({ key, duration: info.duration, kind: info.kind, marks, sheet: path.join(outDir, `${safe}-sheet.png`), errors }, null, 2));
  process.exit(errors.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
