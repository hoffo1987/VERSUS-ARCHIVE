#!/usr/bin/env node
/**
 * Local production benchmark. Requires Playwright (as in flow-test.cjs) and a fresh npm run build.
 * npm run test:perf -- [--webgpu|--webgl] [--profile ultra] [--mobile] [--size 1920x1080] [--fps 60] [--seed 7] [--short|--transitions [--repeat]]
 *   [--stored] [--scale 100] [--shadows auto] [--aa traa|msaa] [--no-blur] [--no-print-warm] [--switch|--cycle]
 *   [--shaders] [--queue] [--system] [--heap] [--speed 2] [--channel chrome] [--dist dist] [--json report.json]
 * The opening, inspection and crowded table always run at 1x. Avoid screenshots, tracing and disk writes
 * while sampling. Compare the same seed, backend, viewport, display, driver and browser with no competing load.
 */
const { chromium } = require('playwright');
const { existsSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const os = require('node:os');
const args = process.argv.slice(2);
const has = (flag) => args.includes(flag);
const value = (flag, fallback) => (has(flag) ? args[args.indexOf(flag) + 1] : fallback);
const speed = Number(value('--speed', '1'));
const mobile = has('--mobile');
const fps = has('--fps') ? Number(value('--fps')) : null;
const seed = Number(value('--seed', '7'));
const profile = value('--profile', has('--ultra') ? 'ultra' : 'high');
const stored = has('--stored');
const scalePercent = Number(value('--scale', '100'));
const shadows = value('--shadows', 'auto');
const aa = value('--aa', 'default');
const dist = value('--dist', 'dist');
const size = value('--size', mobile ? '390x844' : '1366x768');
const transitions = has('--transitions');

// Sample outside the game process so the raw trace can be checked for spikes
// in total machine load, including competing work. Do not discard any frames.
function systemMonitor() {
  const rows = [];
  let prevIdle, prevTotal;
  const sample = () => {
    let idle = 0, total = 0;
    for (const { times } of os.cpus()) {
      idle += times.idle;
      total += times.idle + times.sys + times.user + times.nice + times.irq;
    }
    if (total > prevTotal) rows.push([Date.now(), Math.round(100 * (1 - (idle - prevIdle) / (total - prevTotal))),
      Math.round(os.freemem() / 1048576)]);
    prevIdle = idle;
    prevTotal = total;
  };
  sample();
  const timer = setInterval(sample, 500);
  return {
    data: { columns: ['timeMs', 'systemCpuPct', 'freeMiB'], rows },
    stop: () => clearInterval(timer),
  };
}

function summarize(frames) {
  const groups = Map.groupBy(frames, ([name]) => name);
  const game = frames.filter(([name]) => ['start', 'first', 'inspect', 'detail', 'close', 'picks', 'late', 'swap', 'duels', 'win', 'keys', 'rekeys', 'restart', 'repicks'].includes(name));
  if (game.length) groups.set('game', game);
  groups.set('all', frames);
  return Array.from(groups, ([scene, rows]) => {
    const times = rows.map((r) => r[1]).sort((a, b) => a - b);
    const q = (p) => +times[Math.ceil(times.length * p) - 1].toFixed(1);
    // FPS over the slowest fraction of intervals. Don't claim a 0.1% sample from e.g. 80 frames.
    const low = (fraction) => {
      if (times.length * fraction < 1) return null;
      const tail = times.slice(-Math.ceil(times.length * fraction));
      return +(1000 * tail.length / tail.reduce((a, t) => a + t, 0)).toFixed(1);
    };
    const queued = rows.map((r) => r[4]).filter(Number.isFinite).sort((a, b) => a - b);
    const avg = (i) => rows.reduce((a, r) => a + r[i], 0) / rows.length;
    return {
      scene, frames: rows.length, fps: Math.round(1000 / avg(1)), p50ms: q(0.5), p95ms: q(0.95),
      p99ms: q(0.99), p999ms: times.length >= 1000 ? q(0.999) : null,
      low1: low(0.01), low01: low(0.001), maxMs: q(1), over33ms: times.filter((t) => t > 1000 / 30).length,
      over100ms: times.filter((t) => t > 100).length, over250ms: times.filter((t) => t > 250).length,
      ...(queued.length && { queue95ms: +queued[Math.floor((queued.length - 1) * 0.95)].toFixed(1), queueMaxMs: +queued.at(-1).toFixed(1) }),
      cpuMs: +avg(2).toFixed(2), draws: Math.round(avg(3)),
      peakMiB: Math.ceil(rows.reduce((peak, r) => Math.max(peak, r[5]), 0) / 1048576),
    };
  });
}

async function run() {
  if (!existsSync(join(dist, 'index.html'))) throw new Error('Run npm run build first.');
  if (!['auto', 'low', 'medium', 'high', 'ultra'].includes(profile)) throw new Error('Unknown --profile');
  if (!(scalePercent >= 60 && scalePercent <= 100 && scalePercent % 5 === 0)) throw new Error('Expected --scale 60..100 in steps of 5');
  if (!['auto', 'low', 'medium', 'high'].includes(shadows)) throw new Error('Unknown --shadows');
  if (!['default', 'traa', 'msaa'].includes(aa)) throw new Error('Unknown --aa');
  if (!Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) throw new Error('Expected unsigned --seed');
  if (!/^[1-9]\d*x[1-9]\d*$/.test(size)) throw new Error('Expected --size WIDTHxHEIGHT');
  const [width, height] = size.split('x').map(Number);
  if (!(speed > 0 && speed <= 8)) throw new Error('Expected 0 < speed <= 8');
  if (fps !== null && ![0, 30, 60, 90, 120].includes(fps)) throw new Error('Expected --fps 0|30|60|90|120');
  if (has('--repeat') && !transitions) throw new Error('Use --repeat with --transitions');
  if (has('--cycle') && has('--switch')) throw new Error('Choose --cycle or --switch');
  if (has('--webgpu') && has('--webgl')) throw new Error('Choose one backend');
  if (has('--json') && !value('--json')) throw new Error('Expected --json PATH');
  const { preview } = await import('vite');
  const server = await preview({ configFile: false, build: { outDir: dist }, preview: { host: '127.0.0.1' } });
  let browser;
  const system = has('--system') ? systemMonitor() : null;
  try {
    const flags = ['--mute-audio'];
    if (has('--heap')) flags.push('--enable-precise-memory-info');
    browser = await chromium.launch({ channel: value('--channel', 'chrome'), headless: true, args: flags });
    const page = await browser.newPage({
      viewport: { width, height },
      deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile,
    });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.on('console', (m) => {
      if (/\[gfxdiag\] GPU error|Shader Error|WebGL: INVALID|GPUValidationError|pipeline creation failed/i.test(m.text())) errors.push(m.text());
    });
    page.setDefaultTimeout(160000);
    if (stored || fps !== null || scalePercent !== 100 || shadows !== 'auto' || has('--no-blur')) {
      // Private Playwright context. --stored uses the Settings path, including
      // adaptive resolution for Ultra, instead of pinning it with ?q=ultra.
      await page.addInitScript((graphics) => {
        localStorage.setItem('versus-archive.settings', JSON.stringify({ graphics }));
      }, { ...(stored && { profile }), ...(fps !== null && { fps }), scale: scalePercent, shadows, motionBlur: !has('--no-blur') });
    }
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
    const params = new URLSearchParams({ seed, gfxdiag: 'monitor' });
    if (!stored) params.set('q', profile);
    if (aa !== 'default') params.set('aa', aa);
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
    const info = await page.evaluate(({ trackQueue, trackHeap }) => {
      const { rm, backend } = __VA;
      const bench = window.bench = { scene: 'startup', frames: [] };
      const queue = trackQueue && rm.renderer.backend.device?.queue;
      const adapter = rm.renderer.backend.device?.adapterInfo;
      if (trackHeap && performance.memory) {
        // Chromium's JS heap is distinct from renderer.info and system free memory.
        // Sample away from the render callback without forcing garbage collection.
        const rows = [];
        bench.heap = { columns: ['startMs', 'scene', 'usedJSHeapBytes', 'totalJSHeapBytes'], rows };
        const sample = () => {
          const { usedJSHeapSize, totalJSHeapSize } = performance.memory;
          rows.push([performance.now(), bench.scene, usedJSHeapSize, totalJSHeapSize]);
        };
        sample();
        setInterval(sample, 1000);
      }
      const sample = rm.sample;
      const render = rm.render;
      let previous;
      let begin = 0;
      rm.sample = function (ms) {
        begin = performance.now();
        return sample.call(this, ms);
      };
      rm.render = function (scene, camera) {
        render.call(this, scene, camera);
        const end = performance.now();
        const { render: draw, memory } = this.renderer.info;
        // The interval ending here belongs to the previous frame, including its CPU work and submission.
        if (previous) {
          previous[1] = begin - previous[6];
          bench.frames.push(previous);
        }
        const row = previous = [bench.scene, 0, end - begin, draw.drawCalls, null, memory.total, begin,
          __VA.director.gs.drawIndex, draw.triangles, this.quality, this.sceneScale];
        if (queue && bench.frames.length % 6 === 0) {
          queue.onSubmittedWorkDone().then(() => { row[4] = performance.now() - end; });
        }
      };
      return { backend, tier: rm.quality, width: rm.canvas.width, height: rm.canvas.height, sceneScale: rm.sceneScale,
        cap: rm.graphics.fps, pinned: rm.isQualityPinned, timeOrigin: performance.timeOrigin,
        graphics: { ...rm.graphics }, aa: rm.temporal ? 'traa' : 'msaa',
        adapter: adapter && { vendor: adapter.vendor, architecture: adapter.architecture } };
    }, { trackQueue: has('--queue'), trackHeap: has('--heap') });
    Object.assign(info, { profile, seed, speed, mobile, size, stored, browser: browser.version(), bootMs: Date.now() - start });
    console.log(info);
    if (has('--webgpu') && info.backend !== 'webgpu') throw new Error('WebGPU was requested but did not start');
    if (has('--webgl') && info.backend !== 'webgl2') throw new Error('WebGL2 was requested but did not start');
    if (profile !== 'auto' && info.tier !== profile) throw new Error('Requested graphics tier did not start');
    if (info.graphics.profile !== profile || info.graphics.scale !== scalePercent || info.graphics.shadows !== shadows ||
        info.graphics.motionBlur !== !has('--no-blur') || (aa !== 'default' && info.aa !== aa)) throw new Error('Graphics options did not apply');
    if (fps !== null && info.cap !== fps) throw new Error('Requested frame cap did not apply');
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
    const switches = [];
    if (has('--switch') || has('--cycle')) {
      // Run last. Use the same change path as Settings and return to the requested profile.
      const sequence = has('--cycle')
        ? ['ultra', 'high', 'medium', 'low', 'auto'].filter((q) => q !== profile)
        : [profile === 'ultra' ? 'high' : 'ultra'];
      for (const next of [...sequence, profile]) {
        await mark('to' + next[0].toUpperCase() + next.slice(1));
        const row = await page.evaluate(async (profile) => {
          const { rm } = __VA;
          const start = performance.now();
          const done = rm.applyGraphics({ ...rm.graphics, profile });
          const syncMs = performance.now() - start;
          await done;
          if (rm.graphics.profile !== profile || (profile !== 'auto' && rm.quality !== profile)) {
            throw new Error('Graphics tier did not change to ' + profile);
          }
          const elapsedMs = Math.round(performance.now() - start);
          // Wait for a real render with the new graph, even if applyGraphics settled between RAF callbacks.
          const before = window.bench.frames.length;
          while (window.bench.frames.length === before) await new Promise(requestAnimationFrame);
          const firstFrameMs = Math.round(performance.now() - start);
          const memory = rm.renderer.info.memory;
          return { profile, tier: rm.quality, syncMs: +syncMs.toFixed(1), elapsedMs, firstFrameMs,
            rendererMiB: Math.ceil(memory.total / 1048576), renderTargets: memory.renderTargets };
        }, next);
        switches.push(row);
        await wait(1800);
      }
      console.table(switches);
    }
    const result = await page.evaluate(() => ({
      frames: window.bench.frames, errors: __GAME.errors, shaders: window.shaderCounts, heap: window.bench.heap,
      memory: __VA.rm.renderer.info.memory,
    }));
    const summary = summarize(result.frames);
    console.table(summary);
    if (has('--shaders')) {
      const counts = result.shaders;
      if (counts && Object.keys(counts).length) console.table(counts);
      else console.log('No WebGPU pipeline counters available on this backend.');
    }
    errors.push(...result.errors);
    if (has('--json')) writeFileSync(value('--json'), JSON.stringify({
      info, switches, summary, columns: ['scene', 'ms', 'cpuMs', 'draws', 'queueMs', 'rendererBytes', 'startMs', 'pick', 'triangles', 'tier', 'sceneScale'],
      ...result, errors, system: system?.data,
    }));
    if (errors.length) throw new Error(errors.slice(0, 5).join('\n'));
  } finally {
    system?.stop();
    await browser?.close();
    await server.close();
  }
}

run().catch((err) => { console.error(err); process.exitCode = 1; });
