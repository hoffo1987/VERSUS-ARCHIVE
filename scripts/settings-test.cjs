#!/usr/bin/env node
/** Settings regression on a Vite server, without needing a GPU. Optional --shots saves the responsive layouts. */
const assert = require('node:assert/strict');
const path = require('node:path');
const { chromium } = require('playwright');

const flag = (key, fallback) => process.argv.includes(key) ? process.argv[process.argv.indexOf(key) + 1] : fallback;
const base = flag('--base', 'http://127.0.0.1:5173');
const shots = flag('--shots');

async function main() {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage({ viewport: { width: 1120, height: 720 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/settings-test*', route => route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><meta charset="utf-8"><div class="va-hud"></div>',
    }));
    async function mount(query = '') {
      await page.goto(base + '/settings-test' + query);
      await page.evaluate(async () => {
        await import('/src/style.css');
        await import('/node_modules/@fontsource-variable/archivo/wdth.css');
        await import('/src/ui/hud/tokens.css');
        await import('/src/ui/hud/hud.css');
        await import('/src/ui/hud/css/phone.css');
        await import('/src/ui/hud/css/settings.css');
        const { AudioManager } = await import('/src/engine/AudioManager.ts');
        const { Settings } = await import('/src/ui/hud/Settings.ts');
        const { FullscreenControl } = await import('/src/ui/hud/Chrome.ts');
        const { preferences } = await import('/src/engine/preferences.ts');
        window.prefs = preferences;
        const settings = new Settings(new AudioManager(), new FullscreenControl(() => {}, () => {}));
        settings.attach({
          backend: 'WebGPU', resolution: '1920 × 1080', frames: 0, supportsBlur: true,
          async apply(next) {
            if (window.fail) throw new Error('test');
            window.applied = next;
          },
        });
        document.querySelector('.va-hud').append(settings.corner, settings.dialog);
        await document.fonts.ready;
      });
      await page.click('[data-settings]');
    }
    const tab = id => page.click('[data-tab=' + id + ']');
    const press = key => page.keyboard.press(key);
    const prefs = () => page.evaluate(() => window.prefs);
    await mount();
    await press('Shift+Tab');
    await press('Shift+Tab');
    assert.ok(await page.locator('[data-done]').evaluate(el => el === document.activeElement));
    await press('Tab');
    assert.ok(await page.locator('.va-settings__close').evaluate(el => el === document.activeElement));
    for (const [width, height] of [[1120, 720], [320, 568], [390, 844], [568, 320]]) {
      await page.setViewportSize({ width, height });
      await page.evaluate(([w, h]) => {
        document.documentElement.dataset.form = w > 700 ? 'desktop' : w > h ? 'phone-landscape' : 'phone-portrait';
      }, [width, height]);
      for (const id of ['graphics', 'audio', 'access']) {
        await tab(id);
        const overflow = await page.evaluate(() => {
          const el = document.querySelector('.va-settings__page:not([inert])');
          const done = document.querySelector('[data-done]').getBoundingClientRect();
          return el.scrollWidth > el.clientWidth + 1 || el.clientHeight < 120 || done.bottom > innerHeight || done.right > innerWidth;
        });
        assert.ok(!overflow, id + ' overflow at ' + width);
        if (shots) await page.screenshot({ path: path.join(shots, id + width + '.png'), animations: 'disabled' });
      }
    }
    await page.setViewportSize({ width: 1120, height: 720 });
    await page.evaluate(() => { document.documentElement.dataset.form = 'desktop'; });
    await press('Home');
    assert.equal(await page.locator('[aria-selected=true]').getAttribute('data-tab'), 'graphics');
    await page.check('[name=quality][value=medium]');
    await page.locator('[name=scale]').press('Home');
    await page.locator('[name=particles]').press('ArrowLeft');
    await page.check('[name=shadows][value=low]');
    await page.check('[name=fps][value="30"]');
    await page.getByRole('switch', { name: 'Sfocatura di movimento' }).click();
    assert.deepEqual(await page.evaluate(() => window.applied),
      { profile: 'medium', scale: 60, fps: 30, particles: 95, shadows: 'low', motionBlur: false, flashes: 100 });
    await page.evaluate(() => { window.fail = true; });
    await page.click('[name=quality][value=ultra]');
    assert.equal((await prefs()).graphics.profile, 'medium');
    assert.ok(await page.isChecked('[name=quality][value=medium]'));
    await page.evaluate(() => { window.fail = false; });
    await tab('access');
    await page.getByRole('switch', { name: 'Riduci movimento' }).click();
    await page.locator('[name=shake]').press('Home');
    await page.locator('[name=flashes]').press('Home');
    await press('Escape');
    assert.equal(await page.evaluate(() => document.activeElement.matches('[data-settings]')), true);
    await mount();
    const saved = await prefs();
    assert.equal(saved.shake, 0);
    assert.equal(saved.graphics.profile, 'medium');
    assert.equal(saved.graphics.flashes, 0);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-reduce-motion')), true);
    await page.click('[data-reset]');
    await page.click('[data-reset]');
    assert.equal((await prefs()).graphics.profile, 'auto');
    assert.equal((await prefs()).graphics.flashes, 0);
    await tab('access');
    await page.click('[data-reset]');
    await page.click('[data-reset]');
    assert.equal((await prefs()).graphics.flashes, 100);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.waitForSelector('button[aria-label="Riduci movimento"]:disabled[aria-checked=true]');
    await page.evaluate(() => {
      localStorage.removeItem('versus-archive.settings');
      localStorage.setItem('va.gfx', 'ultra');
    });
    await mount('?device=phone');
    assert.equal((await prefs()).graphics.profile, 'ultra');
    assert.equal((await prefs()).graphics.fps, 60);
    await page.evaluate(() => localStorage.setItem('versus-archive.settings', JSON.stringify({
      graphics: { profile: 'low', fps: -10, scale: -1, shadows: 'xxx', particles: 500 }, reducedMotion: 'no',
    })));
    await mount('?q=medium');
    const safe = await prefs();
    assert.deepEqual([safe.graphics.profile, safe.graphics.scale, safe.graphics.shadows, safe.graphics.particles, safe.reducedMotion],
      ['medium', 60, 'auto', 100, false]);
    await page.locator('[name=scale]').press('End');
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('versus-archive.settings')).graphics.profile), 'low');
    assert.deepEqual(errors, []);
    console.log('Settings OK · 12 layouts, keyboard, apply, failure recovery, persistence, scoped resets, system motion, legacy Ultra');
  } finally {
    await browser.close();
  }
}

main().catch(e => { console.error(e); process.exitCode = 1; });
