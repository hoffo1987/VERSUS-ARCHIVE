#!/usr/bin/env node
/** Check the table's bounced light without a GPU. Run: node scripts/test-light.mjs */
import assert from 'node:assert/strict';
import { DataUtils, Group, PointLight, Scene, SpotLight, Texture, Vector2 } from 'three/webgpu';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { FIELD, TableIrradiance } = await server.ssrLoadModule('/src/engine/TableIrradiance.ts');
  const { w, h, x0, x1, z0, z1 } = FIELD;
  const field = new TableIrradiance();
  const scene = new Scene();
  const root = new Group();
  root.name = 'slabs';
  scene.add(root);
  const cards = new Set();
  const lamps = [];
  const update = (room = 1, spot = null) => field.update(cards, lamps, spot, room);

  // Sample an off-centre cell to catch flipped axes and wrong row strides.
  const i = Math.floor(w / 3), j = Math.floor(h / 3);
  const x = x0 + i * (x1 - x0) / (w - 1), z = z0 + j * (z1 - z0) / (h - 1);
  const k = 3 * (j * w + i);
  assert.ok(update());
  const base = field.rgb.slice();
  assert.ok(base[k] > 0);
  assert.equal(update(), false, 'idle table should reuse its grid');

  const group = new Group(), body = new Group();
  group.add(body);
  root.add(group);
  group.position.set(x, 0.06, z);
  cards.add({ group, body, spec: { vfx: { primaryColor: '#ff0000' } }, boost: { value: 1 }, dim: { value: 0 } });
  assert.ok(update());
  const red = field.rgb[k];
  assert.ok(red > base[k] && red > field.rgb[k + 2], 'card adds its colour locally');
  group.position.x += 0.001;
  assert.equal(update(), false, 'subtle motion should not trigger an upload');
  group.position.y = 1.4;
  assert.ok(update() && field.rgb[k] < red, 'the pool weakens as the card rises');
  group.removeFromParent();
  assert.ok(update());
  assert.deepEqual(field.rgb, base, 'detached cards leave no light');

  assert.ok(update(0.2) && field.rgb[k] < base[k], 'the table follows the room');
  const flash = new PointLight('#0000ff', 30);
  flash.position.set(x, 1, z);
  scene.add(flash);
  lamps.push(flash);
  assert.ok(update(0) && field.rgb[k + 2] > 0.2, 'flash survives a blackout');
  assert.ok(field.rgb.every(v => Number.isFinite(v) && v >= 0 && v <= 0.5));
  for (let n = 0; n < w * h; n++) {
    if (n < w || n >= w * (h - 1) || n % w === 0 || n % w === w - 1) {
      assert.ok(field.rgb.subarray(3 * n, 3 * n + 3).every(v => v === 0), 'dark outer border');
    }
  }
  flash.removeFromParent();
  assert.ok(update(0) && field.rgb.every(v => v === 0), 'removed lamp leaves a dark table');

  const spot = new SpotLight('#ffffff', 40, 0, Math.PI / 6, 0.5);
  spot.position.set(x, 2, z);
  spot.target.position.set(x, 0, z);
  scene.add(spot, spot.target);
  assert.ok(update(0, spot) && field.rgb[k] > 0, 'impact lights its target');
  spot.target.position.x += 4;
  assert.ok(update(0, spot) && field.rgb[k] === 0, 'impact follows the cone direction');
  assert.equal(update(0, spot), false);
  console.log('Table light OK across idle, card, flash, blackout and impact states.');

  const { reflectionPrint, TILE } = await server.ssrLoadModule('/src/engine/reflectionPrint.ts');
  // The bitmap path has the bottom row first. The image-element fallback has the top row first.
  let reads = 0;
  const context = {
    clearRect() {},
    drawImage(img) { this.inverted = img.inverted; },
    getImageData(x, y, w, h) {
      reads++;
      const data = new Uint8ClampedArray(w * h * 4);
      for (let i = 0; i < w * h; i++) {
        const bottom = (i < w * h / 2) === this.inverted;
        data[4 * i + (bottom ? 0 : 2)] = 255;
        data[4 * i + 3] = 255;
      }
      return { data };
    },
  };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  for (const inverted of [true, false]) {
    const texture = new Texture({ width: 100, height: 120, inverted });
    texture.flipY = !inverted;
    const card = {
      spec: { rarity: 'rare', vfx: { primaryColor: '#ffffff', secondaryColor: '#888888' } },
      portraitNode: { value: texture },
      portraitRepeat: { value: new Vector2(1, 1) },
      portraitOffset: { value: new Vector2() },
    };
    const print = reflectionPrint(card);
    assert.equal(reflectionPrint(card), print, 'reuse the prepared tile');
    const row = TILE.w * 4;
    const channel = (v, c) => DataUtils.fromHalfFloat(print.pixels[Math.floor(v * TILE.h) * row + row / 2 + c]);
    assert.equal(channel(0.3, 0), 1, 'red at the foot of the portrait');
    assert.equal(channel(0.64, 2), 1, 'blue at the head');
    assert.deepEqual(print.pixels.slice(0, row), print.pixels.slice(row, row * 2), 'bottom gutter');
    assert.deepEqual(print.pixels.slice(-row), print.pixels.slice(-row * 2, -row), 'top gutter');
  }
  assert.equal(reads, 2, 'one CPU read per image');
  console.log('Reflection orientation, gutters and cache OK.');
} finally {
  delete globalThis.document;
  await server.close();
}
