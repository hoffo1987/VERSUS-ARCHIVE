#!/usr/bin/env node
/**
 * Regression: quitting in the middle of the showdown must stop the running round
 * (no duel HUD / LEDs over the title, no unhandled errors), and a new match must start clean.
 *   node scripts/quit-test.cjs [outDir] [--base http://127.0.0.1:5173] [--seed 11] [--speed 6]
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const flag = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const base = flag('--base', 'http://127.0.0.1:5173');
const seed = flag('--seed', '11');
const speed = flag('--speed', '6');
const outDir = args.find((a, i) => !a.startsWith('--') && !['--base', '--seed', '--speed'].includes(args[i - 1])) ?? '/tmp/quit-test';
fs.mkdirSync(outDir, { recursive: true });

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const problems = [];
  const errors = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => m.type() === 'error' && errors.push(`console: ${m.text()}`));
    await page.goto(`${base}/?autoplay&webgl&skip&speed=${speed}&seed=${seed}`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.__GAME && window.__GAME.ready, null, { timeout: 120000 });
    // wait until the second round of the showdown is under way
    await page.waitForFunction(() => {
      const gs = window.__GAME.director.gs;
      return gs.phase === 'SHOWDOWN' && gs.rounds.length >= 2;
    }, null, { timeout: 900000, polling: 250 });
    await page.waitForTimeout(400);
    await page.keyboard.press('Escape');
    await page.waitForSelector('.va-modal:not(.va-hidden) [data-yes]', { timeout: 10000 });
    await page.click('.va-modal [data-yes]');
    // let the interrupted round's timers run out
    await page.waitForTimeout(6000);
    const st = await page.evaluate(() => ({
      phase: window.__GAME.director.gs.phase,
      duelVisible: [...document.querySelectorAll('.va-duel')].filter((e) => !e.classList.contains('va-hidden')).length,
      stamps: document.querySelectorAll('.va-stamp').length,
      errors: window.__GAME.errors.slice(),
    }));
    await page.screenshot({ path: path.join(outDir, 'after-quit.png') });
    if (st.phase !== 'TITLE') problems.push(`expected TITLE after quit, got ${st.phase}`);
    if (st.duelVisible) problems.push(`${st.duelVisible} duel panels visible over the title`);
    if (st.stamps) problems.push(`${st.stamps} outcome stamps left over the title`);
    // a fresh human match from the title starts clean at normal speed
    await page.click('[data-mode="cpu"]').catch(() => page.click('[data-mode]'));
    await page.waitForFunction(() => window.__GAME.director.gs.phase === 'MODIFIER' || window.__GAME.director.gs.phase === 'DRAFT_DRAW', null, { timeout: 20000 });
    const fresh = await page.evaluate(() => ({
      timeScale: window.__VA.gsap.globalTimeline.timeScale(),
      scores: window.__GAME.director.gs.players.map((p) => p.score),
    }));
    if (fresh.timeScale !== 1) problems.push(`human match runs at timeScale ${fresh.timeScale}`);
    if (fresh.scores.some((x) => x)) problems.push('scores not reset');
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(outDir, 'new-match.png') });
    errors.push(...st.errors);
  } catch (err) {
    problems.push(`exception: ${err.message}`);
  } finally {
    await browser.close();
  }
  if (errors.length) problems.push(...errors);
  const report = { problems };
  fs.writeFileSync(path.join(outDir, 'quit-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(problems.length ? 1 : 0);
})();
