#!/usr/bin/env node
/**
 * Online end-to-end: two real browsers play each other through the relay of a running server
 * (`npm run preview` after a build, or `npm run dev`: both mount the relay at /api/relay with the
 * in-memory store; prefer preview, a source edit during the run would make dev hot-reload both pages).
 *   node scripts/online-e2e.cjs [outDir] [--base http://127.0.0.1:5173] [--speed 4] [--webgpu]
 *
 * A (ALFA) opens a room from the lobby, B (BETA) comes in through the invite link (?room=CODE).
 * Both screens play their own seat with the test bot (?netbot): the decisions travel through the relay.
 *   1. B reloads mid-draft            → resumes its seat, the table is rebuilt from the log
 *   2. A loses its socket in the swap → reconnects by itself, nothing is lost or doubled
 *   3. match end                      → identical final state on both screens (hash), no desync
 *   4. rematch                        → needs both votes; the loser of match 1 sees the vote, match 2 starts
 *   5. A leaves mid-match             → B is told the opponent left
 * Exit 1 on any problem (errors in either page included).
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
const speed = flag('--speed', '4');
const outDir = args.find((a, i) => !a.startsWith('--') && !['--base', '--speed'].includes(args[i - 1])) ?? '/tmp/online-e2e';
fs.mkdirSync(outDir, { recursive: true });

const LONG = 900000;
const gpu = args.includes('--webgpu');
const query = (gpu ? 'q=high' : 'webgl') + '&netbot&skip&speed=' + speed;

(async () => {
  const browser = await chromium.launch({
    ...(gpu ? process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.CHROME_CHANNEL || 'chrome' } : {}),
    args: [
      ...(gpu ? ['--enable-gpu', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] :
        ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']),
      '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required',
    ],
  });
  const problems = [];
  const report = { room: null, steps: [], problems };
  const step = (name, data = {}) => {
    report.steps.push({ name, t: Math.round((Date.now() - t0) / 1000), ...data });
    console.log(`[${Math.round((Date.now() - t0) / 1000)}s] ${name}`, Object.keys(data).length ? JSON.stringify(data) : '');
  };
  const t0 = Date.now();
  const pageErrors = { A: [], B: [] };

  const open = async (who) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    if (gpu) {
      await page.addInitScript(() => localStorage.setItem('versus-archive.settings', JSON.stringify({ graphics: { fps: 30 } })));
      await page.route(url => url.origin !== new URL(base).origin, r => r.fulfill({
        status: 200, headers: { 'Access-Control-Allow-Origin': '*' }, body: '{"results":[]}',
      }));
    }
    page.on('pageerror', (e) => pageErrors[who].push(`pageerror: ${e.message}`));
    return page;
  };
  const ready = async (page) => {
    await page.waitForFunction(() => window.__GAME && window.__GAME.ready, null, { timeout: 300000 });
    if (gpu && !(await page.evaluate(() => __VA.backend === 'webgpu' && __VA.rm.quality === 'high'))) {
      throw Error('WebGPU in qualità alta richiesto per entrambe le sessioni');
    }
  };
  const probe = (page) => page.evaluate(() => window.__VA.director.onlineProbe());
  const until = (page, fn, arg, timeout = LONG) => page.waitForFunction(fn, arg, { timeout, polling: 250 }).then((h) => h.jsonValue());
  const shot = (page, name) => page.screenshot({ path: path.join(outDir, `${name}.png`) });
  const errorsOf = (page) => page.evaluate(() => window.__GAME.errors.slice());

  try {
    const A = await open('A');
    const B = await open('B');

    /* ── lobby: A opens a room ─────────────────────────────────── */
    await A.goto(`${base}/?${query}`, { waitUntil: 'load', timeout: 180000 });
    await ready(A);
    await A.click('.va-title [data-online]');
    await A.fill('.va-lobby [data-name]', 'Alfa');
    await A.click('.va-lobby [data-create]');
    const code = await until(A, () => document.querySelector('.va-lobby [data-room]')?.textContent?.trim() || null, null, 30000);
    report.room = code;
    step('room open', { code });
    await A.waitForTimeout(500);
    await shot(A, 'a-lobby-waiting');

    /* ── B comes in through the invite link ────────────────────── */
    await B.goto(`${base}/?${query}&room=${code}`, { waitUntil: 'load', timeout: 180000 });
    await ready(B);
    const prefilled = await B.inputValue('.va-lobby [data-code]').catch(() => '');
    if (prefilled !== code) problems.push(`invite link: join field holds "${prefilled}", expected ${code}`);
    await B.fill('.va-lobby [data-name]', 'Beta');
    await shot(B, 'b-lobby-invite');
    await B.click('.va-lobby [data-join]');
    const [pa, pb] = await Promise.all([until(A, () => window.__VA.director.onlineProbe(), null, 60000), until(B, () => window.__VA.director.onlineProbe(), null, 60000)]);
    step('match started', { A: pa, B: pb });
    if (pa.seat !== 0 || pb.seat !== 1) problems.push(`seats: A=${pa.seat} B=${pb.seat}`);
    const names = await A.evaluate(() => window.__VA.director.gs.players.map((p) => p.name));
    if (names.join() !== 'Alfa,Beta') problems.push(`names on A: ${names.join()}`);

    /* ── 1. B reloads mid-draft ────────────────────────────────── */
    await until(B, () => window.__VA.director.gs.drawIndex >= 5);
    await shot(A, 'c-draft-A');
    await shot(B, 'c-draft-B');
    const before = await probe(B);
    await B.reload({ waitUntil: 'load', timeout: 180000 });
    await ready(B);
    const resumed = await until(B, () => window.__VA.director.onlineProbe(), null, 60000);
    step('B reloaded and resumed', { before, resumed });
    if (resumed.seat !== 1 || resumed.consumed < before.consumed) problems.push(`resume lost progress: ${JSON.stringify({ before, resumed })}`);
    // Socket resumption precedes portrait decoding and shader compilation. Check the first published
    // table against the replayed roster, including position and render layer. Never accept a partial team.
    const restored = await until(B, () => {
      const { director, sm } = window.__VA;
      const slabs = director.slabs.flat();
      if (!slabs.some(Boolean)) return null;
      const placed = director.gs.players.flatMap((p) => p.team.map((c) => c?.id ?? null));
      const actual = slabs.map((s) => s?.spec.id ?? null);
      const shown = slabs.every((s) => !s || (s.group.parent === sm.slabRoot && s.group.visible &&
        s.frame.layers.test(sm.rig.camera.layers) && s.body.children.every((o) => !o.visible || o.layers.test(sm.rig.camera.layers))));
      return { placed, actual, shown };
    }, null, 30000);
    if (!restored.shown || JSON.stringify(restored.actual) !== JSON.stringify(restored.placed)) {
      problems.push(`restored table: ${JSON.stringify(restored)}`);
    }
    step('restored table published', { cards: restored.actual.filter(Boolean).length, shown: restored.shown });
    await B.waitForTimeout(1500);
    await shot(B, 'd-B-resumed');

    /* ── 2. A loses its socket during the final swap ───────────── */
    await until(A, () => window.__VA.director.gs.phase === 'FINAL_SWAP');
    await A.evaluate(() => window.__VA.director.online.net.client.dropConnection());
    step('A socket dropped in FINAL_SWAP');
    await until(A, () => window.__VA.director.onlineProbe()?.status !== 'online', null, 10000);
    await until(A, () => window.__VA.director.onlineProbe()?.status === 'online', null, 60000);
    step('A reconnected');
    await shot(A, 'e-swap-A');

    /* ── 3. match end: same state on both screens ──────────────── */
    await Promise.all([A, B].map((p) => p.waitForSelector('.va-victory:not(.va-hidden) [data-rematch]', { timeout: LONG })));
    const [va, vb] = await Promise.all([probe(A), probe(B)]);
    step('match 1 over', { A: va, B: vb });
    if (va.hash !== vb.hash || va.phase !== 'VICTORY' || vb.phase !== 'VICTORY') problems.push(`final state differs: ${JSON.stringify({ va, vb })}`);
    if (va.desync || vb.desync) problems.push('desync flagged');
    const summary = await A.evaluate(() => {
      const gs = window.__VA.director.gs;
      return { winner: gs.summary.winner, scores: gs.players.map((p) => p.score), teams: gs.players.map((p) => p.team.map((c) => c.name)) };
    });
    step('result', summary);
    await A.waitForTimeout(800);
    await shot(A, 'f-victory-A');

    /* ── 4. rematch: both votes needed ─────────────────────────── */
    const loser = summary.winner === 0 ? B : A;
    const winner = summary.winner === 0 ? A : B;
    await winner.click('.va-victory [data-rematch]');
    const line = await until(loser, () => document.querySelector('.va-victory [data-rematch-line]')?.textContent || null, null, 30000);
    const waitingLine = await until(winner, () => document.querySelector('.va-victory [data-rematch-line]')?.textContent || null, null, 30000);
    step('rematch asked', { loserSees: line, winnerSees: waitingLine });
    if (!/rivincita/i.test(line)) problems.push(`loser does not see the rematch request: "${line}"`);
    await loser.waitForTimeout(400);
    await shot(loser, 'g-rematch-vote');
    const still = await probe(winner);
    if (still.phase !== 'VICTORY') problems.push('rematch started with a single vote');
    await loser.click('.va-victory [data-rematch]');
    const [ra, rb] = await Promise.all([
      until(A, () => { const p = window.__VA.director.onlineProbe(); return p && p.matchIndex === 1 ? { ...p, first: window.__VA.director.gs.first } : null; }, null, 60000),
      until(B, () => { const p = window.__VA.director.onlineProbe(); return p && p.matchIndex === 1 ? { ...p, first: window.__VA.director.gs.first } : null; }, null, 60000),
    ]);
    step('match 2 started', { A: ra, B: rb });
    if (ra.first !== summary.winner || rb.first !== summary.winner) problems.push(`rematch: winner (${summary.winner}) should draw first, got A=${ra.first} B=${rb.first}`);

    /* ── 5. A leaves mid-match ─────────────────────────────────── */
    await until(A, () => window.__VA.director.gs.drawIndex >= 2);
    await A.keyboard.press('Escape');
    await A.waitForSelector('.va-modal:not(.va-hidden) [data-yes]', { timeout: 10000 });
    await A.click('.va-modal [data-yes]');
    const notice = await until(B, () => {
      const m = document.querySelector('.va-modal:not(.va-hidden)');
      return m && /interrotta/i.test(m.textContent) ? m.textContent.replace(/\s+/g, ' ').trim() : null;
    }, null, 60000);
    step('B told that A left', { notice });
    await B.waitForTimeout(500);
    await shot(B, 'h-opponent-left');
    const aTicket = await A.evaluate(() => sessionStorage.getItem('va.online.ticket'));
    if (aTicket) problems.push('A still holds its seat ticket after leaving');
    await B.click('.va-modal [data-ok]');
    await until(B, () => window.__VA.director.gs.phase === 'TITLE' && !window.__VA.director.onlineProbe(), null, 20000);

    for (const [who, page] of [['A', A], ['B', B]]) {
      const errs = [...(await errorsOf(page)), ...pageErrors[who]];
      if (errs.length) problems.push(`${who}: ${errs.length} errors: ${errs.slice(0, 3).join(' | ')}`);
    }
  } catch (err) {
    problems.push(`exception: ${err.message}`);
  } finally {
    await browser.close();
  }
  report.seconds = Math.round((Date.now() - t0) / 1000);
  fs.writeFileSync(path.join(outDir, 'online-report.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify({ room: report.room, seconds: report.seconds, problems }, null, 2));
  process.exit(problems.length ? 1 : 0);
})();
