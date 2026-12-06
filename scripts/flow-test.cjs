#!/usr/bin/env node
/**
 * Phase-4 gate: headless full-flow test.
 *   node scripts/flow-test.cjs [outDir] [--base http://127.0.0.1:5173] [--seed 42] [--speed 4] [--stall 120000]
 * 1. CPU vs CPU match (?autoplay): TITLE → MODIFIER → DRAFT ×14 → FINAL_SWAP → SHOWDOWN
 *    [→ SUDDEN_DEATH] → VICTORY, zero console errors, screenshots of every stage.
 * 2. Title screen + Archive Gallery (play one archetype and one mythic entrance).
 * Exit 1 on errors, a stuck flow or an illegal phase sequence.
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
/** No state change for this long = stuck (generous: software GL in CI renders a few fps). */
const STALL_MS = Number(flag('--stall', '120000'));
const seed = flag('--seed', '42');
const speed = flag('--speed', '4');
const outDir = args.find((a, i) => !a.startsWith('--') && !['--base', '--seed', '--speed'].includes(args[i - 1])) ?? '/tmp/flow-test';
fs.mkdirSync(outDir, { recursive: true });

const EXPECTED = ['MODIFIER', 'DRAFT_DRAW', 'DRAFT_REVEAL', 'DRAFT_PLACE'];

(async () => {
  const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
  const report = { match: null, gallery: null, problems: [] };
  try {
    /* ── 1. full match ─────────────────────────────────────────── */
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const consoleErrors = [];
    page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
    await page.goto(`${base}/?autoplay&webgl&skip&speed=${speed}&seed=${seed}`, { waitUntil: 'load', timeout: 120000 });
    await page.waitForFunction(() => window.__GAME && window.__GAME.ready, null, { timeout: 120000 });
    const shots = new Set();
    const t0 = Date.now();
    let last = '';
    let lastChange = Date.now();
    for (;;) {
      const st = await page.evaluate(() => {
        const g = window.__GAME;
        const gs = g.director.gs;
        const swap = gs.phase === 'FINAL_SWAP' ? `${gs.swapTurn}${gs.players.map((p) => +p.swapDone).join('')}` : '';
        return { phase: gs.phase, draw: gs.drawIndex, rounds: gs.rounds.length, swap, errors: g.errors.length };
      });
      // every swap decision counts as progress: under software GL two CPU swaps + their slab
      // animations can legitimately take longer than a single stall window
      const key = `${st.phase}:${st.draw}:${st.rounds}${st.swap ? `:${st.swap}` : ''}`;
      if (key !== last) {
        last = key;
        lastChange = Date.now();
      }
      const shotName =
        st.phase === 'MODIFIER' ? 'a-modifier' :
        st.phase === 'DRAFT_PLACE' && st.draw === 3 ? 'b-draft-early' :
        st.phase === 'DRAFT_PLACE' && st.draw === 11 ? 'c-draft-late' :
        st.phase === 'FINAL_SWAP' ? 'd-swap' :
        st.phase === 'SHOWDOWN' && st.rounds === 2 ? 'e-showdown' :
        st.phase === 'SUDDEN_DEATH' ? 'f-sudden' : null;
      if (shotName && !shots.has(shotName)) {
        shots.add(shotName);
        await page.waitForTimeout(st.phase === 'SHOWDOWN' ? 900 : 350);
        await page.screenshot({ path: path.join(outDir, `${shotName}.png`) });
      }
      if (st.phase === 'VICTORY') {
        // the victory overlay lands after the slab wave; software GL is slow, so wait for it
        const shown = await page
          .waitForSelector('.va-victory:not(.va-hidden) [data-rematch]', { timeout: 60000 })
          .then(() => true)
          .catch(() => false);
        if (!shown) report.problems.push('victory overlay never appeared');
        await page.waitForTimeout(700);
        await page.screenshot({ path: path.join(outDir, 'g-victory.png') });
        break;
      }
      if (Date.now() - lastChange > STALL_MS) {
        report.problems.push(`flow stuck at ${key}`);
        await page.screenshot({ path: path.join(outDir, 'stuck.png') });
        break;
      }
      if (Date.now() - t0 > 900000) {
        report.problems.push('flow timeout (15 min)');
        break;
      }
      await page.waitForTimeout(250);
    }
    const match = await page.evaluate(() => {
      const g = window.__GAME;
      const gs = g.director.gs;
      return {
        phases: g.phases.slice(),
        errors: g.errors.slice(),
        modifier: gs.modifier,
        scores: gs.players.map((p) => p.score),
        teams: gs.players.map((p) => p.team.map((c) => (c ? `${c.name} (${c.rarity})` : null))),
        rerolls: gs.players.map((p) => p.rerolls),
        swapped: gs.players.map((p) => p.swapped),
        summary: gs.summary && { winner: gs.summary.winner, mvp: gs.summary.mvp?.character.name, clutch: gs.summary.clutch?.character.name, sudden: !!gs.summary.suddenDeath },
        discarded: gs.discarded.map((c) => c.name),
      };
    });
    match.seconds = Math.round((Date.now() - t0) / 1000);
    // rematch: the winner draws first, so the loser swaps last
    if (match.summary) {
      await page.click('.va-victory [data-rematch]').catch((e) => report.problems.push(`rematch click: ${e.message}`));
      const re = await page
        .waitForFunction(() => {
          const gs = window.__GAME.director.gs;
          return gs.phase !== 'VICTORY' && gs.drawIndex === 0 ? { phase: gs.phase, first: gs.first, scores: gs.players.map((p) => p.score) } : null;
        }, null, { timeout: 30000 })
        .then((h) => h.jsonValue())
        .catch(() => null);
      match.rematch = re;
      if (!re) report.problems.push('rematch did not start a new match');
      else if (re.first !== match.summary.winner) report.problems.push(`rematch: expected first=${match.summary.winner}, got ${re.first}`);
      else if (re.scores.some((x) => x !== 0)) report.problems.push('rematch: scores not reset');
    }
    match.pageErrors = consoleErrors;
    report.match = match;
    const seq = match.phases;
    if (seq.filter((p) => p === 'DRAFT_DRAW').length !== 14) report.problems.push(`expected 14 DRAFT_DRAW, got ${seq.filter((p) => p === 'DRAFT_DRAW').length}`);
    if (!seq.includes('FINAL_SWAP') || !seq.includes('SHOWDOWN') || seq[seq.length - 1] !== 'VICTORY') report.problems.push(`bad phase tail: ${seq.slice(-4).join(' → ')}`);
    if (EXPECTED.some((p, i) => seq[i] !== p)) report.problems.push(`bad phase head: ${seq.slice(0, 4).join(' → ')}`);
    if (match.errors.length || consoleErrors.length) report.problems.push(`${match.errors.length + consoleErrors.length} runtime errors`);
    await page.close();

    /* ── 2. title + gallery ────────────────────────────────────── */
    const g = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const gErrors = [];
    g.on('pageerror', (e) => gErrors.push(`pageerror: ${e.message}`));
    await g.goto(`${base}/?webgl`, { waitUntil: 'load', timeout: 120000 });
    await g.waitForFunction(() => window.__GAME && window.__GAME.ready, null, { timeout: 120000 });
    await g.waitForTimeout(2600);
    await g.screenshot({ path: path.join(outDir, 'h-title.png') });
    await g.click('[data-gallery]');
    await g.waitForTimeout(1800);
    const ids = await g.evaluate(() => {
      const all = [...document.querySelectorAll('[data-id]')].map((b) => b.getAttribute('data-id'));
      return all;
    });
    await g.click(`[data-id="${ids[0]}"]`);
    await g.waitForTimeout(2200);
    await g.screenshot({ path: path.join(outDir, 'i-gallery.png') });
    await g.fill('[data-q]', 'gojo');
    await g.waitForTimeout(300);
    await g.click('[data-id]');
    await g.waitForTimeout(1400);
    await g.screenshot({ path: path.join(outDir, 'j-gallery-mythic.png') });
    await g.waitForTimeout(3000);
    await g.keyboard.press('Escape');
    await g.waitForTimeout(1500);
    const gstate = await g.evaluate(() => ({ phase: window.__GAME.director.gs.phase, errors: window.__GAME.errors.slice() }));
    report.gallery = { count: ids.length, ...gstate, pageErrors: gErrors };
    if (gstate.errors.length || gErrors.length) report.problems.push(`${gstate.errors.length + gErrors.length} gallery errors`);
    if (ids.length < 130) report.problems.push(`gallery shows only ${ids.length} cards`);
    await g.close();
  } catch (err) {
    report.problems.push(`exception: ${err.message}`);
  } finally {
    await browser.close();
  }
  fs.writeFileSync(path.join(outDir, 'flow-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.problems.length ? 1 : 0);
})();
