#!/usr/bin/env node
/**
 * Browser test of src/net/RelayClient.ts against the relay served by the Vite dev server (memory store).
 * Two Chromium pages play the roles of two friends: create / join, ordered actions, a dropped connection
 * with an action queued while offline, a drop right after sending (no duplicate), a reload-style resume
 * (the old tab is told it was replaced), and leaving.
 *
 *   node scripts/relay-client-test.cjs [--base http://127.0.0.1:5173]   (dev server must be running)
 */
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const i = args.indexOf('--base');
const base = i >= 0 ? args[i + 1] : 'http://127.0.0.1:5173';

const STUB = '<!doctype html><meta charset="utf-8"><title>relay-client-test</title>';

/** page-side harness: a RelayClient plus an event log the test can poll */
const harness = () => {
  window.mk = async (name) => {
    const { RelayClient } = await import('/src/net/RelayClient.ts');
    const c = new RelayClient();
    const rec = { status: [], welcome: [], entry: [], presence: [], nack: [], fatal: [] };
    for (const k of Object.keys(rec)) c.on(k, (p) => rec[k].push(p));
    window[name] = { c, rec };
    return true;
  };
};

(async () => {
  // the stub page is a fulfilled route (no IP address), so Chromium would treat ws://127.0.0.1 as a
  // local-network request from a public page and block it; real pages are served by the relay host itself
  const browser = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessChecks'] });
  const problems = [];
  const check = (cond, msg) => {
    if (!cond) problems.push(msg);
    console.log(`  ${cond ? '✓' : '✗'} ${msg}`);
  };
  try {
    const pages = [];
    for (let n = 0; n < 2; n++) {
      const page = await browser.newPage();
      page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
      await page.route('**/relay-client-test.html', (r) => r.fulfill({ contentType: 'text/html', body: STUB }));
      await page.goto(`${base}/relay-client-test.html`);
      await page.evaluate(harness);
      pages.push(page);
    }
    const [P1, P2] = pages;
    const wait = (page, fn, arg, ms = 8000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 });

    await P1.evaluate(() => window.mk('a'));
    await P1.evaluate(() => window.a.c.create('Ann'));
    await wait(P1, () => window.a.rec.welcome.length === 1);
    const code = await P1.evaluate(() => window.a.c.ticket.room);
    check(/^[A-Z2-9]{5}$/.test(code), `create → room ${code}`);

    await P2.evaluate(() => window.mk('b'));
    await P2.evaluate((code) => window.b.c.join(code.toLowerCase(), 'Bob'), code);
    await wait(P2, () => window.b.rec.welcome.length === 1);
    const meta = await P2.evaluate(() => window.b.c.meta);
    check(meta.names.join() === 'Ann,Bob' && meta.code === code, 'join → names Ann,Bob, same code');
    await wait(P1, () => window.a.c.opponentOnline);
    check(true, 'host sees the opponent online');

    // 1. ordered actions reach both sides
    await P1.evaluate(() => window.a.c.act({ t: 'place', slot: 0 }));
    await wait(P2, () => window.b.c.length === 1);
    await P2.evaluate(() => window.b.c.act({ t: 'place', slot: 6 }));
    await wait(P1, () => window.a.c.length === 2);
    const acts = await P1.evaluate(() => window.a.rec.entry.map((e) => `${e.seq}:${e.seat}:${e.body.a.t}${e.body.a.slot}`).join(' '));
    check(acts === '0:0:place0 1:1:place6', `entries in order on both sides (${acts})`);

    // 2. drop the connection, act while offline: the outbox is sent after the resume
    await P2.evaluate(() => {
      window.b.c.dropConnection();
      window.b.c.act({ t: 'reroll' });
    });
    await wait(P2, () => window.b.c.status === 'online' && window.b.rec.welcome.length === 2, null, 15000);
    await wait(P1, () => window.a.c.length === 3, null, 15000);
    const resumed = await P2.evaluate(() => window.b.rec.welcome[1].resumed && window.b.rec.status.includes('reconnecting'));
    check(resumed, 'dropped socket → reconnecting → resumed');
    const third = await P1.evaluate(() => window.a.rec.entry[2]);
    check(third.seat === 1 && third.body.a.t === 'reroll', 'action queued while offline landed once');
    const offline = await P1.evaluate(() => window.a.rec.presence.some((p) => !p[1]));
    check(offline, 'host saw the opponent drop (presence)');

    // 3. drop right after sending: the action lands, is replayed by the catch-up, and is NOT re-sent
    await P1.evaluate(() => {
      window.a.c.act({ t: 'place', slot: 2 });
      window.a.c.dropConnection();
    });
    await wait(P1, () => window.a.rec.welcome.length === 2 && window.a.c.status === 'online', null, 15000);
    await P1.waitForTimeout(400);
    const lens = await Promise.all([P1.evaluate(() => window.a.c.length), P2.evaluate(() => window.b.c.length)]);
    const nacks = await P1.evaluate(() => window.a.rec.nack.length);
    check(lens[0] === 4 && lens[1] === 4 && nacks === 0, `no duplicate after drop-on-send (lengths ${lens}, nacks ${nacks})`);

    // 4. "reload": a fresh client resumes the seat from 0 and rebuilds the full log; the old one is replaced
    const ticket = await P2.evaluate(() => window.b.c.ticket);
    await P2.evaluate(() => window.mk('b2'));
    await P2.evaluate((t) => window.b2.c.resume(t, 0), ticket);
    await wait(P2, () => window.b2.c.length === 4 && window.b.rec.fatal.length === 1);
    const fatal = await P2.evaluate(() => window.b.rec.fatal[0].code);
    const replay = await P2.evaluate(() => window.b2.rec.entry.map((e) => e.seq).join());
    check(fatal === 'replaced' && replay === '0,1,2,3', `resume from 0 replays 0..3, old tab told '${fatal}'`);

    // 5. stale action: an act computed on an old count is refused and reported
    await P2.evaluate(() => {
      window.b2.c.acts -= 1; // pretend this client missed the last action
      window.b2.c.act({ t: 'pass' });
    });
    await wait(P2, () => window.b2.rec.nack.length === 1);
    const nack = await P2.evaluate(() => window.b2.rec.nack[0]);
    check(nack.reason === 'stale' && nack.body.a.t === 'pass' && nack.acts === 4, 'stale action → nack with the refused body');

    // 6. leaving: the opponent gets the bye entry and sees the seat go offline
    await P1.evaluate(() => window.a.c.leave());
    await wait(P2, () => window.b2.rec.entry.some((e) => e.body.k === 'bye') && !window.b2.c.opponentOnline);
    check(true, 'leave → bye entry + presence offline');
    check((await P1.evaluate(() => window.a.c.status)) === 'closed', 'leaver is closed');
  } catch (err) {
    problems.push(err.message);
    console.log(`  ✗ ${err.message}`);
  } finally {
    await browser.close();
  }
  console.log(problems.length ? `relay-client-test: FAILED\n  ${problems.join('\n  ')}` : 'relay-client-test: all passed');
  process.exit(problems.length ? 1 : 0);
})();
