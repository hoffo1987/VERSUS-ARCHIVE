#!/usr/bin/env node
/**
 * Regression test for the WebGPU effects. Run after npm run build with Playwright and local Chrome.
 * Only this test reads the simulation back. The FX Lab's clock advances explicitly.
 */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function run() {
  const { preview } = await import('vite');
  const server = await preview({ configFile: false, preview: { host: '127.0.0.1' } });
  let browser;
  try {
    browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] });
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (/\[gfxdiag\] GPU error|uncaptured GPU|invalid shader/i.test(m.text())) errors.push(m.text());
    });
    await page.goto(server.resolvedUrls.local[0] + '?lab&step&nomusic&q=ultra&gfxdiag=monitor');
    await page.waitForFunction(() => window.__LAB, null, { timeout: 120000 });
    const result = await page.evaluate(async () => {
      await __LAB.ready;
      const { sm, rm, vfx } = __VA;
      const sim = vfx.sim;
      if (rm.backend !== 'webgpu' || rm.quality !== 'ultra' || !sim?.flow) throw Error('Desktop WebGPU Ultra required');
      const air = sim.flow;
      const r = rm.renderer;
      const origin = sm.rig.camera.position.clone().set(0, 1.3, -0.55);
      const step = () => sim.step(1 / 60);
      // A slice through the centre of the blast. Values are RGBA16F (vx, vy, vz, heat).
      async function sample() {
        const { width, height, depth } = air.field.image;
        const data = await r.backend.copyTextureToBuffer(air.field, 0, 0, width, height, Math.floor(depth / 2));
        const values = new Float16Array(data.buffer);
        let left = 0, right = 0, forward = 0, heat = 0, moment = 0, border = 0, up = 0;
        for (let i = 0; i < width * height; i++) {
          const x = i % width, y = Math.floor(i / width), j = 4 * i;
          const vx = values[j], vy = values[j + 1], vz = values[j + 2], t = values[j + 3];
          if (!Number.isFinite(vx + vy + vz + t) || t < 0 || t > 1) throw Error('Invalid cell ' + i);
          if (!x || x === width - 1 || !y || y === height - 1) border += Math.hypot(vx, vy, vz, t);
          if (x < width / 2) left += vx;
          else right += vx;
          forward += vz;
          up = Math.max(up, vy);
          heat += t;
          moment += t * y;
        }
        if (border) throw Error('Non-zero volume border');
        return { left, right, forward, heat, up, y: moment / Math.max(heat, 1e-8) };
      }
      sim.warm();
      sim.clear();
      const before = r.info.compute.calls;
      step();
      const idle = r.info.compute.calls - before;
      sim.gust(origin, 4, 3);
      step();
      const shock = await sample();
      for (let i = 0; i < 100; i++) step();
      const after = r.info.compute.calls;
      for (let i = 0; i < 8; i++) step();
      const settled = r.info.compute.calls - after;
      for (let i = 0; i < 20; i++) {
        air.source(origin, 1, 1, 0.6);
        step();
      }
      const hot = await sample();
      for (let i = 0; i < 8; i++) step();
      const cooling = await sample();
      sim.clear();
      sim.gust(origin, 4, 3);
      step();
      const restarted = await sample();
      // The moving slab alone should wake the solver and push air in its direction of travel.
      const card = sm.slabRoot.children[0];
      card.rotation.set(0, 0, 0);
      const wake = [];
      for (const dz of [0.1, -0.1]) {
        sim.clear();
        card.position.set(0, 1.5, origin.z - dz);
        step();
        card.position.z = origin.z;
        step();
        wake.push((await sample()).forward);
      }
      // A spark travelling 0.5 units per frame crosses the whole case between samples.
      // Test front glass, rim, back and a clean miss.
      sim.clear();
      card.position.set(0, 1.5, 0);
      step();
      for (const [x, z] of [[0, 0.23], [0.48, 0.23], [-0.2, -0.23], [0.6, 0.23]]) {
        sim.burst({
          shape: 'spark', count: 1, at: [x, 1.5, z], color: '#ffffff',
          velocity: { dir: [0, 0, -Math.sign(z)], cone: 0, speed: 30 }, life: 1, gravity: 2, size: 0.01,
        }, 1);
      }
      step();
      // The sprite kernel binds position/age and velocity/life first. Read only the four velocity rows.
      const buffers = r._bindings.getForCompute(sim.add.move).flatMap(g => g.bindings).filter(b => b.isStorageBuffer);
      const velocities = await r.getArrayBufferAsync(buffers[1].attribute, null, sim.add.ring.first * 16, 64);
      const vz = Array.from(new Float32Array(velocities)).filter((_, i) => i % 4 === 2);
      return { idle, settled, shock, hot, cooling, restarted, wake, vz, errors: __LAB.errors };
    });
    const { idle, settled, shock, hot, cooling, restarted } = result;
    assert.deepEqual([...errors, ...result.errors], []);
    assert.equal(idle, 0);
    assert.equal(settled, 0);
    assert.ok(shock.left < 0 && shock.right > 0, 'shock expands in both directions');
    assert.ok(hot.heat > cooling.heat && cooling.heat > 0, 'heat dissipates');
    assert.ok(hot.up > 0 && cooling.y > hot.y, 'warm air rises');
    assert.deepEqual(restarted, shock, 'reset discards previous heat and velocity');
    assert.ok(result.wake[0] > 0 && result.wake[1] < 0, 'unexpected card wake ' + result.wake);
    const [glass, rim, back, miss] = result.vz;
    const freeFlight = -30 * Math.exp(-0.001 / 60); // the particle integrator has a minimum drag
    assert.ok(glass > rim && rim > 0 && back < 0 && back > freeFlight, 'unexpected impacts ' + result.vz);
    assert.ok(Math.abs(miss - freeFlight) < 1e-4, 'unobstructed spark changed course ' + miss);
    console.log('WebGPU air, idle, impact, buoyancy, cooling, boundaries, reset, card wake and spark collisions OK.');
  } finally {
    await browser?.close();
    await server.close();
  }
}

run().catch(e => { console.error(e); process.exitCode = 1; });
