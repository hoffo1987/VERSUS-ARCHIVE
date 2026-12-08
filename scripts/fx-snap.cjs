#!/usr/bin/env node
/**
 * Headless capture of an entrance choreography (FX LAB step mode).
 *   node scripts/fx-snap.cjs <key> <outDir> [ms,ms,...] [--base http://127.0.0.1:5173]
 * key: character id | arch:<archetype> | cine:<cinematic-id>
 * Writes <outDir>/<key>-<ms>.png, a contact sheet <outDir>/<key>-sheet.png and prints a JSON report
 * { key, duration, kind, marks, sheet, errors[], audit, skipAudit } — exit code 1 on runtime errors
 * or contract problems.
 *  audit      contract check after the entrance has fully played (+2.4 s): rest pose, body identity,
 *             no leftover meshes / hooks / lights, table slabs and post uniforms restored.
 *  skipAudit  the same check after replaying the entrance and skipping it at ~45 %.
 *  --no-audit skip both audits (faster).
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
  let audit = null;
  let skipAudit = null;
  if (!args.includes('--no-audit')) {
    // speed ramps and hit-stops stretch the real playback past the timeline: find the moment the entrance really
    // finishes, then audit after the 2.4 s grace its leftover effects get to fade (up to 12 s of overrun)
    let end = Math.max(total, marks[marks.length - 1]);
    await page.evaluate((m) => window.__LAB.stepTo(m), end);
    audit = await page.evaluate(() => window.__LAB.audit());
    for (let extra = 0; !audit.finished && extra < 12000; extra += 250) {
      end += 250;
      await page.evaluate((m) => window.__LAB.stepTo(m), end);
      audit = await page.evaluate(() => window.__LAB.audit());
    }
    await page.evaluate((m) => window.__LAB.stepTo(m), end + 2400);
    audit = await page.evaluate(() => window.__LAB.audit());
    await page.evaluate((k) => window.__LAB.prepare(k), key);
    await page.evaluate((m) => window.__LAB.stepTo(m), Math.round(total * 0.45));
    await page.evaluate(() => window.__LAB.skip());
    await page.evaluate((m) => window.__LAB.stepTo(m), Math.round(total * 0.45) + 2400);
    skipAudit = await page.evaluate(() => window.__LAB.audit());
  }
  const labErrors = await page.evaluate(() => window.__LAB.errors.slice());
  await browser.close();
  try {
    execFileSync('montage', [...files, '-geometry', '480x270+2+2', '-tile', '3x', '-background', '#111', path.join(outDir, `${safe}-sheet.png`)]);
  } catch {
    /* montage optional */
  }
  const errors = [...new Set([...labErrors, ...consoleErrors])].filter((e) => !/favicon|AudioContext|autoplay/i.test(e));
  const problems = [...(audit?.problems ?? []).map((p) => `end: ${p}`), ...(skipAudit?.problems ?? []).map((p) => `skip: ${p}`)];
  console.log(
    JSON.stringify(
      { key, duration: info.duration, kind: info.kind, marks, sheet: path.join(outDir, `${safe}-sheet.png`), errors, problems, audit, skipAudit },
      null,
      2,
    ),
  );
  process.exit(errors.length || problems.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
