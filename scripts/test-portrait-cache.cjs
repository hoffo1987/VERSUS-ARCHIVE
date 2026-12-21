#!/usr/bin/env node
/** Exercise real WebGPU portrait uploads and eviction, including asynchronous publication. */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function run() {
  const { createServer } = await import('vite');
  const app = await createServer({
    configFile: false, logLevel: 'error', cacheDir: '.cache/portrait-test-deps',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    optimizeDeps: { include: ['three/webgpu', 'three/tsl', 'gsap'], entries: [] },
  });
  let browser;
  try {
    await app.listen();
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome' });
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route('**/__cache', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
    await page.goto('http://127.0.0.1:' + app.httpServer.address().port + '/__cache');
    const result = await page.evaluate(async () => {
      const { WebGPURenderer } = await import('/node_modules/three/build/three.webgpu.js');
      const { SlabFactory, portraitPixels } = await import('/src/engine/SlabFactory.ts');
      const { ROSTER } = await import('/src/data/roster.ts');
      const { GameState } = await import('/src/game/GameState.ts');
      const [a, b, c] = ROSTER;
      const check = (v, message) => { if (!v) throw new Error(message); };
      const game = new GameState();
      game.newMatch({ mode: 'pvp', seed: 7 });
      const { main, spares } = game.deck;
      check(game.upcoming().length === 4 && game.upcoming()[3] === spares[0], 'three draws and one spare');
      check(game.upcoming(main.length, true).length === main.length + 1, 'reserve two reachable spares after the opening draw');
      game.beginDraft();
      for (let i = 0; i < main.length; i++) {
        check(game.draw() === main[i], 'preload must not affect draw order');
        game.revealDone();
        if (i < 2) {
          check(game.reroll() === spares[i], 'reroll uses the next spare');
          game.revealDone();
          const remaining = game.upcoming(0, true);
          check(remaining.length === 1 - i && remaining[0] === (i ? undefined : spares[1]), 'remaining reroll budget');
        }
        game.place(Math.floor(i / 2));
      }
      check(!game.upcoming().length, 'no portraits needed after draft');
      const r = new WebGPURenderer();
      await r.init();
      check(r.backend.isWebGPUBackend, 'WebGPU required');
      const device = r.backend.device;
      const errors = [];
      device.addEventListener('uncapturederror', (e) => errors.push(e.error.message));
      const f = new SlabFactory();
      const bytes = () => r.info.memory.texturesSize;
      f.attachWarmup({ upload: (t) => r.initTexture(t), compile: async () => {} });
      const base = bytes();
      const first = await f.loadPortrait(a);
      const older = await f.loadPortrait(b);
      const depth = f.depthOf(b.imagePath);
      check(first.image instanceof ImageBitmap && depth.image instanceof ImageBitmap, 'real portrait and relief');
      check(await f.loadPortrait(a) === first, 'cache hit');
      check(f.trim([c.imagePath], 2) === 1, 'reserve an incoming slot');
      check(!older.image.width && !depth.image.width, 'release both bitmaps');
      const print = f.createPrinted(a);
      const duplicate = f.createPrinted(a);
      check(f.trim([], 0) === 0, 'protect prints in flight');
      const [one, two] = await Promise.all([print, duplicate]);
      one.dispose();
      one.dispose();
      check(f.trim([], 0) === 0 && first.image.width, 'the second slab still uses the portrait');
      await f.loadPortrait(c);
      const peak = bytes();
      check(peak > base, 'textures uploaded');
      check(portraitPixels(first)[0] >= first.image.width, 'retain original dimensions');
      two.dispose();
      check(f.trim([], 0) === 2, 'release last references');
      await device.queue.onSubmittedWorkDone();
      check(!older.image.width && !first.image.width, 'no late bitmap revival');
      const end = bytes();
      check(end === base, 'texture allocation did not return to baseline');
      r.dispose();
      return { base, peak, end, errors };
    });
    assert.deepEqual([...errors, ...result.errors], []);
    console.log('WebGPU portrait cache passed', result);
  } finally {
    await browser?.close();
    await app.close();
  }
}

run().catch((e) => { console.error(e); process.exitCode = 1; });
