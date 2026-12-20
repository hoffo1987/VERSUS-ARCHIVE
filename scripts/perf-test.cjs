#!/usr/bin/env node
/**
 * Local production benchmark. Requires Playwright (as in flow-test.cjs) and a fresh npm run build.
 * npm run test:perf -- [--webgl] [--ultra] [--mobile] [--short|--transitions [--repeat]] [--no-print-warm] [--switch] [--shaders] [--queue] [--speed 2] [--channel chrome]
 * The opening, inspection and crowded table always run at 1x. Avoid screenshots, tracing and disk writes
 * while sampling. Compare the same seed, backend, viewport, display, driver and browser with no competing load.
 */
const { chromium } = require('playwright');
const { existsSync } = require('node:fs');
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const value = (flag, fallback) => (has(flag) ? args[args.indexOf(flag) + 1] : fallback);
const speed = Number(value('--speed', '1'));
const mobile = has('--mobile');
const seed = 7;
const transitions = has('--transitions');

function summarize(frames) {
  const groups = Map.groupBy(frames, ([name]) => name);
  return Array.from(groups, ([scene, rows]) => {
    const times = rows.map((r) => r[1]).sort((a, b) => a - b);
    const q = (p) => Math.round(times[Math.floor((times.length - 1) * p)] * 10) / 10;
    const queued = rows.map((r) => r[4]).filter(Number.isFinite).sort((a, b) => a - b);
    const avg = (i) => rows.reduce((a, r) => a + r[i], 0) / rows.length;
    return {
      scene, frames: rows.length, fps: Math.round(1000 / avg(1)), p50ms: q(0.5), p95ms: q(0.95),
      p99ms: q(0.99), maxMs: q(1), over33ms: times.filter((t) => t > 1000 / 30).length,
      over100ms: times.filter((t) => t > 100).length, over250ms: times.filter((t) => t > 250).length,
      ...(queued.length && { queue95ms: +queued[Math.floor((queued.length - 1) * 0.95)].toFixed(1), queueMaxMs: +queued.at(-1).toFixed(1) }),
      cpuMs: +avg(2).toFixed(2), draws: Math.round(avg(3)),
    };
  });
}

async function run() {
  if (!existsSync('dist/index.html')) throw new Error('Run npm run build first.');
  if (!(speed > 0 && speed <= 8)) throw new Error('Expected 0 < speed <= 8');
  if (has('--repeat') && !transitions) throw new Error('Use --repeat with --transitions');
  const { preview } = await import('vite');
  const server = await preview({ configFile: false, preview: { host: '127.0.0.1' } });
  let browser;
  try {
    browser = await chromium.launch({ channel: value('--channel', 'chrome'), headless: true, args: ['--mute-audio'] });
    const page = await browser.newPage({
      viewport: mobile ? { width: 390, height: 844 } : { width: 1366, height: 768 },
      deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile,
    });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (m) => {
      if (m.text().includes('[gfxdiag] GPU error')) errors.push(m.text());
    });
    page.setDefaultTimeout(160000);
    if (has('--shaders')) {
      // Install before boot. Count pipeline requests, without reading shader sources
      // or awaiting driver promises on the measured rendering path.
      await page.addInitScript(() => {
        if (!window.GPUDevice) return;
        const counts = window.shaderCounts = {};
        const device = GPUDevice.prototype;
        for (const kind of ['Render', 'Compute']) {
          for (const mode of ['sync', 'async']) {
            const method = 'create' + kind + 'Pipeline' + (mode === 'async' ? 'Async' : '');
            const create = device[method];
            if (!create) continue;
            device[method] = function (descriptor) {
              const phase = window.bench?.scene ?? 'boot';
              const row = counts[phase] ??= { syncRender: 0, asyncRender: 0, syncCompute: 0, asyncCompute: 0 };
              row[mode + kind]++;
              return create.call(this, descriptor);
            };
          }
        }
      });
    }
    const params = new URLSearchParams({ seed, gfxdiag: 'monitor', q: has('--ultra') ? 'ultra' : 'high' });
    if (has('--no-print-warm')) params.set('gfxdiag', 'monitor,noprintwarm');
    if (has('--webgl')) params.set('webgl', '');
    const wait = (ms) => page.waitForTimeout(ms);
    const mark = (name) => page.evaluate((n) => { window.bench.scene = n; }, name);
    const scale = (x) => page.evaluate((t) => { __VA.gsap.globalTimeline.timeScale(t); }, x);
    const turn = (index) => page.waitForFunction((i) => {
      const d = __VA.director;
      return d.input.kind === 'place' && d.gs.drawIndex === i;
    }, index);
    const start = Date.now();
    await page.goto(server.resolvedUrls.local[0] + '?' + params);
    await page.waitForFunction(() => window.__VA && window.__GAME.ready);
    const info = await page.evaluate((trackQueue) => {
      const { rm, backend } = __VA;
      const bench = window.bench = { scene: 'startup', frames: [] };
      const queue = trackQueue && rm.renderer.backend.device?.queue;
      const sample = rm.sample;
      const render = rm.render;
      let last = 0;
      let begin = 0;
      rm.sample = function (ms) {
        begin = performance.now();
        return sample.call(this, ms);
      };
      rm.render = function (scene, camera) {
        render.call(this, scene, camera);
        if (last && bench.scene) {
          const end = performance.now();
          const row = [bench.scene, begin - last, end - begin, this.renderer.info.render.drawCalls];
          bench.frames.push(row);
          // Optional sampling only. Delays include the time until JS can run the completion callback.
          if (queue && bench.frames.length % 6 === 0) {
            queue.onSubmittedWorkDone().then(() => { row[4] = performance.now() - end; });
          }
        }
        last = begin;
      };
      return { backend, tier: rm.quality, width: rm.canvas.width, height: rm.canvas.height, sceneScale: rm.sceneScale };
    }, has('--queue'));
    console.log({ ...info, seed, speed, bootMs: Date.now() - start });
    await wait(transitions ? 1800 : 2200);
    await mark('title');
    await wait(transitions ? 1800 : 2400);
    if (!transitions) {
      await mark('open');
      await page.locator('[data-gallery]').click({ force: true });
      await wait(1400);
      await mark('archive');
      await wait(1400);
      await mark('select');
      await page.locator('.va-grid [data-id="akame"]').click({ force: true });
      await wait(4000);
      await mark('return');
      await page.evaluate(() => __VA.director.toTitle());
      await wait(1500);
    }
    const startMatch = async (label) => {
      await mark(label);
      await page.evaluate(({ seed, speed }) => {
        void __VA.director.startMatch('pvp', { seed, first: 0 });
        __VA.gsap.globalTimeline.timeScale(speed);
      }, { seed, speed });
      await turn(0);
    };
    const place = async () => {
      await wait(440);
      const slot = await page.evaluate(() => {
        const d = __VA.director;
        return d.gs.freeSlots(d.input.player)[0];
      });
      await page.keyboard.press(String(slot + 1));
    };
    await startMatch('start');
    if (transitions) {
      // Keep the tab, device and seed for a second run with the same effects already in cache.
      const sequence = async (label, keys) => {
        // Isolate the first projected prints from the rule announcement and the entrance.
        await mark(keys);
        await wait(1900);
        await mark(label);
        for (let i = 0; i < 6; i++) {
          await turn(i);
          await place();
        }
        await turn(6);
        await wait(600);
      };
      await sequence('picks', 'keys');
      if (has('--repeat')) {
        await mark('return');
        await page.evaluate(() => __VA.director.toTitle());
        await wait(4000);
        await startMatch('restart');
        await sequence('repicks', 'rekeys');
      }
    } else {
      await scale(1);
      await wait(2200);
      await mark('first');
      await wait(3200);
      await mark('inspect');
      await page.keyboard.press('i');
      await page.waitForFunction(() => __VA.director.inspect.active);
      await wait(1800);
      await mark('detail');
      await wait(1600);
      await mark('close');
      await page.keyboard.press('Escape');
      await wait(1300);
    }
    if (!transitions && !has('--short')) {
      await mark('picks');
      await scale(speed);
      for (let i = 0; i < 14; i++) {
        await turn(i);
        if (i === 11) {
          await scale(1);
          await wait(1800);
          await mark('late');
          await wait(3400);
          await mark('picks');
          await scale(speed);
        }
        await place();
      }
      await mark('swap');
      for (let i = 0; i < 2; i++) {
        await page.waitForFunction(() => __VA.director.input.kind === 'swap');
        await wait(700);
        await page.keyboard.press('p');
        await wait(500);
      }
      await page.waitForFunction(() => __VA.director.gs.phase === 'SHOWDOWN');
      await mark('duels');
      await page.waitForFunction(() => __VA.director.gs.phase === 'VICTORY');
      await mark('win');
      await wait(2600);
    }
    if (has('--switch')) {
      // Run last. A manual quality change releases the pinned tier and can restart adaptation.
      const switches = [];
      for (const ultra of [!has('--ultra'), has('--ultra')]) {
        await mark(ultra ? 'toUltra' : 'toHigh');
        const row = await page.evaluate(async (on) => {
          const { rm } = __VA;
          const start = performance.now();
          const done = rm.setUltra(on);
          const syncMs = performance.now() - start;
          await done;
          if (rm.ultra !== on) throw new Error('Graphics tier did not change');
          const elapsedMs = Math.round(performance.now() - start);
          // Wait for a real render with the new graph, even if setUltra settled between RAF callbacks.
          const before = window.bench.frames.length;
          while (window.bench.frames.length === before) await new Promise(requestAnimationFrame);
          const firstFrameMs = Math.round(performance.now() - start);
          return { tier: rm.quality, syncMs: +syncMs.toFixed(1), elapsedMs, firstFrameMs };
        }, ultra);
        switches.push(row);
        await wait(1800);
      }
      console.table(switches);
    }
    const result = await page.evaluate(() => ({ frames: window.bench.frames, errors: __GAME.errors }));
    console.table(summarize(result.frames));
    if (has('--shaders')) {
      const counts = await page.evaluate(() => window.shaderCounts);
      if (counts && Object.keys(counts).length) console.table(counts);
      else console.log('No WebGPU pipeline counters available on this backend.');
    }
    errors.push(...result.errors);
    if (errors.length) throw new Error(errors.slice(0, 5).join('\n'));
  } finally {
    await browser?.close();
    await server.close();
  }
}

run().catch((err) => { console.error(err); process.exitCode = 1; });
