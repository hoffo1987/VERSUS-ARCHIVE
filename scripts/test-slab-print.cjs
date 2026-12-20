#!/usr/bin/env node
/** Browser proof for the actual printing code. Requires Playwright like flow-test.cjs.
 *  CHROME_CHANNEL=chrome node scripts/test-slab-print.cjs  (or use bundled Chromium). */
const assert = require('node:assert/strict');
const { chromium } = require('playwright');

async function proof() {
  const { createServer } = await import('vite');
  const app = await createServer({
    configFile: false, logLevel: 'error',
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    optimizeDeps: { include: ['three/webgpu'], entries: [] },
    cacheDir: '.cache/slab-print-deps',
  });
  let browser;
  try {
    await app.listen();
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL });
    const page = await browser.newPage();
    await page.route('**/__press', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Press</title>' }));
    await page.goto('http://127.0.0.1:' + app.httpServer.address().port + '/__press');
    const result = await page.evaluate(async () => {
      const t = await import('/src/engine/textures.ts');
      const { ROSTER, ARCHETYPES } = await import('/src/data/roster.ts');
      const { STAT_KEYS } = await import('/src/config/categories.ts');
      const { RARITY } = await import('/src/config/rarity.ts');
      const { tryPrintSlab } = await import('/src/engine/slabPrint.ts');
      await Promise.all(['syne/800', 'oswald/600', 'jetbrains-mono/400', 'jetbrains-mono/700']
        .map(font => import('/node_modules/@fontsource/' + font + '.css')));
      await t.ensureFonts();
      // Measure the actual ink in printer coordinates, including the optical
      // baseline, two-line layout and any squeezing done by Canvas.fillText.
      const proto = CanvasRenderingContext2D.prototype;
      const draw = proto.fillText;
      const failures = [], runs = [];
      let scale = 1, twoLines = 0, comparisons = 0;
      proto.fillText = function (text, x, y, maxWidth) {
        const tr = this.getTransform();
        if (tr.b === 0 && tr.c === 0 && parseFloat(this.font.match(/([\d.]+)px/)?.[1]) >= 18) {
          const m = this.measureText(text);
          const sx = Math.min(1, (maxWidth ?? Infinity) / m.width);
          const a = tr.transformPoint({ x: x - m.actualBoundingBoxLeft * sx, y: y - m.actualBoundingBoxAscent });
          const b = tr.transformPoint({ x: x + m.actualBoundingBoxRight * sx, y: y + m.actualBoundingBoxDescent });
          runs.push({ text, x: a.x / scale, y: a.y / scale, r: b.x / scale, b: b.y / scale });
        }
        draw.apply(this, arguments);
      };
      const label = s => ({ id: s.id, name: s.name, short: s.short, series: s.series, medium: s.medium,
        serial: s.serial, rarity: s.rarity, archetype: s.vfx.archetype });
      const dispose = tex => { tex.dispose(); tex.image.width = 1; };
      const contains = str => runs.some(run => run.text === str);
      const cases = new Map(), marks = new Set();
      for (const card of ROSTER) {
        const s = label(card);
        const key = s.medium + '/' + s.rarity;
        if (!cases.has(key) || cases.get(key).name.length < s.name.length) cases.set(key, s);
        marks.add(s.archetype);
        runs.length = 0;
        dispose(t.plaqueTexture(s));
        const name = runs.filter(r => r.x < 740 && r.y > 74 && r.y < 218);
        const series = runs.find(r => r.text === s.series.toUpperCase() && r.y > 217);
        const clean = str => str.toUpperCase().replace(/\s/g, '');
        if (clean(name.map(n => n.text).join('')) !== clean(s.name) ||
            name.some(r => r.x < 37 || r.r > 725 || r.y < 79 || r.b > 221) ||
            name.length === 2 && name[0].b > name[1].y ||
            !series || series.r > 720 || series.b > 271 || !contains(RARITY[s.rarity].label) ||
            !contains('VA  /  ' + String(s.serial).padStart(4, '0'))) failures.push([s.id, name, series]);
        if (name.length === 2) twoLines++;
      }
      // Compare worker output to the fallback at the same resolution. Downsample
      // before comparison to allow for platform-specific subpixel rasterization.
      const thumb = document.createElement('canvas');
      thumb.width = 256;
      const g = thumb.getContext('2d', { willReadFrequently: true });
      const pixels = (tex) => {
        thumb.height = Math.round(256 * tex.image.height / tex.image.width);
        g.imageSmoothingQuality = 'high';
        g.drawImage(tex.image, 0, 0, 256, thumb.height);
        dispose(tex);
        return g.getImageData(0, 0, 256, thumb.height).data;
      };
      for (const s of cases.values()) {
        for (const job of [
          { kind: 'plaque', spec: s, scale: 3 },
          { kind: 'footer', spec: { keys: STAT_KEYS, stats: null, rarity: s.rarity }, scale: 3 },
          { kind: 'back', spec: { ...s, overall: null }, scale: 2 },
          { kind: 'back', spec: { ...s, overall: 89.3 }, scale: 2 },
        ]) {
          runs.length = 0;
          scale = job.scale;
          const texture = job.kind === 'plaque' ? t.plaqueTexture(s, 3) : job.kind === 'footer'
            ? t.footerTexture(job.spec, 3) : t.backplateTexture(s.rarity, job.spec);
          if (job.kind === 'footer' && (runs.length !== STAT_KEYS.length ||
              STAT_KEYS.some(k => !contains(k.toUpperCase())))) failures.push([s.id, 'sealed strip', runs.slice()]);
          if (job.kind === 'back' && (contains('SIGILLATO') !== (job.spec.overall === null) ||
              contains('89.3') !== (job.spec.overall !== null))) failures.push([s.id, 'overall']);
          const expected = pixels(texture);
          const worker = await tryPrintSlab(job);
          if (!worker) throw Error('Could not run print worker for ' + s.id);
          const actual = pixels(worker);
          let delta = 0;
          for (let i = 0; i < expected.length; i++) delta += Math.abs(expected[i] - actual[i]);
          const error = delta / expected.length;
          if (!(error <= 1.5)) failures.push([s.id, job.kind, 'mean difference', error]);
          comparisons++;
        }
      }
      // Browser-only: the geometry test under Node exercises the fallback.
      // Measure the real displaced surface with the shipped atlas decoded.
      const { preloadSlabMaterials, backplateGeometry } = await import('/src/engine/slabMaterials.ts');
      const { DIE_RECESS, BACK_Z } = await import('/src/engine/slabParts.ts');
      await preloadSlabMaterials();
      const depthMm = {};
      for (const rarity of Object.keys(RARITY)) for (const detail of ['standard', 'fine']) {
        const plate = backplateGeometry(rarity, detail);
        plate.computeBoundingBox();
        const { min, max } = plate.boundingBox;
        const span = max.z - min.z;
        depthMm[rarity + '/' + detail] = Math.round(span * 1000) / 10;
        if (!(max.z <= DIE_RECESS + 1e-6 && max.z > DIE_RECESS - 0.0001 &&
            min.z + BACK_Z > -0.07 && span > 0.025)) failures.push([rarity, detail, 'relief', min.z, max.z]);
      }
      return { names: ROSTER.length, twoLines, combinations: cases.size, comparisons, marks: marks.size, depthMm,
        missing: ARCHETYPES.filter(kind => !marks.has(kind)), failures };
    });
    assert.deepEqual(result.failures, []);
    assert.deepEqual(result.missing, []);
    assert.equal(result.combinations, 12);
    console.log(result);
  } finally {
    await browser?.close();
    await app.close();
  }
}

proof().catch(e => { console.error(e); process.exitCode = 1; });
