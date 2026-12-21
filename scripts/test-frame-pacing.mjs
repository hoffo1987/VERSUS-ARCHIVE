#!/usr/bin/env node
/** Deterministic display clocks. No browser, GPU or wall-clock sleeps. */
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
try {
  const { FramePacer, FrameBudget } = await server.ssrLoadModule('/src/engine/FramePacer.ts');
  let cases = 0;
  for (const hz of [60, 75, 90, 120, 144, 165, 240, 360]) {
    for (const cap of [0, 30, 60, 90, 120]) {
      for (const scene of [0, 10, 18, 30, 60]) {
        const pacer = new FramePacer();
        const expected = Math.min(hz, cap || Infinity, scene || Infinity);
        const label = JSON.stringify({ hz, cap, scene });
        let count = 0, last = 0;
        for (let tick = 0; tick < hz * 20; tick++) {
          const time = Math.round(tick * 10000 / hz) / 10;
          if (!pacer.ready(time, cap, scene && 1000 / scene)) continue;
          if (count) assert.ok(Math.abs(tick - last - hz / expected) < 1, label + ' uneven frames');
          last = tick;
          count++;
        }
        assert.ok(Math.abs(count - 20 * expected) <= 1, label + ' wrong count');
        cases++;
      }
    }
  }

  // Fractional desktop refresh rates run slightly below the integer cap.
  // Over a minute the clocks drift through several full periods. Vary the
  // timestamps within a millisecond to expose repeated phase resets.
  for (const cap of [30, 60, 90, 120]) {
    for (const divisor of [1, 2, 3, 4]) {
      if (cap * divisor > 360) continue;
      const hz = cap * divisor * 1000 / 1001;
      const pacer = new FramePacer();
      for (let tick = 0; tick < cap * divisor * 60; tick++) {
        const now = tick * 1000 / hz + 0.85 * Math.sin(tick * 1.787);
        assert.equal(pacer.ready(now, cap), tick % divisor === 0, 'fractional refresh at ' + hz + ' Hz, tick ' + tick);
      }
      cases++;
    }
  }

  const changing = new FramePacer();
  for (let i = 0; i <= 240; i++) changing.ready(i * 1000 / 120, 60);
  assert.ok(changing.ready(2100, 60), 'recover from a stall while locked');
  let draws = 0;
  for (let i = 1; i <= 1440; i++) if (changing.ready(2100 + i * 1000 / 144, 60)) draws++;
  assert.equal(draws, 600, 'relock after a change of refresh rate');

  const clock = new FramePacer();
  assert.ok(clock.ready(0, 60));
  assert.ok(clock.ready(48, 60));
  assert.ok(!clock.ready(54, 60), 'no burst after a stall');
  assert.ok(clock.ready(65, 60));
  assert.ok(clock.ready(67, 60, 100));
  assert.ok(!clock.ready(83, 60, 100));
  assert.ok(clock.ready(84, 60), 'no delay when leaving the catalogue');
  assert.ok(clock.ready(85, 0), 'remove cap immediately');
  const delayed = new FramePacer();
  assert.ok(delayed.ready(0, 60));
  assert.ok(delayed.ready(32, 60));
  assert.ok(!delayed.ready(33.3, 60), 'no back-to-back frames just below a missed deadline');
  assert.ok(delayed.ready(50, 60));
  assert.ok(delayed.ready(66.7, 60));

  const budget = new FrameBudget();
  let level = 0;
  function run(frames, ms, cap = 0, last = 3) {
    for (let i = 0; i < frames; i++) level = budget.sample(ms, cap, level, last);
    return level;
  }
  budget.start(false);
  assert.equal(run(1200, 1000 / 30, 30), 0);
  assert.equal(run(1, 420), 0);
  assert.equal(run(50, 40), 0);
  assert.equal(run(1, 0), 0, 'hidden tabs break the sequence of slow windows');
  assert.equal(run(50, 40), 0);
  assert.equal(run(50, 40), 1, 'sustained load');
  assert.equal(run(720, 16), 1, 'wait for stable recovery');
  assert.equal(run(120, 16), 0, 'restore original resolution');
  assert.equal(run(100, 40), 1);
  assert.equal(run(840, 16), 1, 'back off after a failed recovery');
  assert.equal(run(840, 16), 0);
  assert.equal(run(1000, 40, 0, 2), 2, 'respect last rung');
  level = 0;
  budget.start(true);
  assert.equal(run(900, 16), -1, 'desktop supersampling probe');
  assert.equal(run(300, 22), 0);
  assert.equal(run(1500, 16), 0, 'only one probe per profile');
  console.log('Frame pacing OK across ' + cases + ' display and cap combinations. Adaptive recovery OK.');
} finally {
  await server.close();
}
