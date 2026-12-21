#!/usr/bin/env node
/** Production check for the table. Requires Playwright and a Vite build, like perf-test.cjs.
 * node scripts/test-table.cjs [--webgl] [--mobile] [--ultra] [--echo] [--tour|--guide] [--swap] [--dist dist] [--out dir]
 * --tour checks the inspection controls. --guide also watches one entire guided sequence.
 * Optional pictures are taken in the live draft, with the HUD and real camera in place. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const args = process.argv.slice(2);
const has = flag => args.includes(flag);
const value = (flag, fallback) => has(flag) ? args[args.indexOf(flag) + 1] : fallback;
const mobile = has('--mobile');
const out = value('--out');
const dist = value('--dist', 'dist');

/** Stretch the exchange past the change of player. Only the flat dock may
 * animate a button's transform. The new prompt has to outlive both clips. */
async function checkSwap(page, waitForPick) {
  await page.evaluate(() => {
    __VA.sm.resetScore();
    __VA.gsap.globalTimeline.timeScale(5);
  });
  for (let i = 1; i < 14; i++) {
    await waitForPick(i);
    const slot = await page.evaluate(() => {
      const d = __VA.director;
      return d.gs.freeSlots(d.input.player)[0];
    });
    await page.keyboard.press(String(slot + 1));
  }
  await page.waitForFunction(() => __VA.director.input.kind === 'swap');
  const seat = await page.evaluate(() => {
    __VA.gsap.globalTimeline.timeScale(1);
    window.testExchanges = [];
    for (const tile of document.querySelectorAll('.va-dossier .va-tile')) {
      const animate = tile.animate.bind(tile);
      tile.animate = (frames, options) => {
        if (options?.duration !== 420) return animate(frames, options);
        const clip = animate(frames, { ...options, duration: 1800 });
        window.testExchanges.push(clip);
        return clip;
      };
    }
    return __VA.director.input.player;
  });
  const press = async selector => {
    // The projected hitbox moves by fractions of a pixel with the camera.
    // Test the live hit at its centre, as for the seven physical keys.
    const point = await page.waitForFunction(sel => {
      const { hud } = __VA.director.d;
      if (hud.root.dataset.instruments === '1' && hud.instruments.deck.out < 0.995) return;
      const button = document.querySelector('.va-dossier ' + sel);
      if (!button || button.disabled) return;
      const box = button.getBoundingClientRect();
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      if (box.width && box.height && button.contains(document.elementFromPoint(x, y))) return { x, y };
    }, selector, { timeout: 8000 });
    const { x, y } = await point.jsonValue();
    if (mobile) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y, { delay: 75 });
  };
  await page.keyboard.press('1');
  await page.keyboard.press('3');
  await page.waitForFunction(() => __VA.director.input.picks?.length === 2);
  await press('[data-confirm]');
  await page.waitForFunction(p => {
    const { input } = __VA.director;
    return input.kind === 'swap' && input.player !== p;
  }, seat, { timeout: 20000 });
  await page.waitForTimeout(2100);
  const state = await page.evaluate(() => {
    const { hud } = __VA.director.d;
    const pass = document.querySelector('.va-dossier [data-pass]');
    const box = pass.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
    return {
      enabled: !pass.disabled && pass.contains(hit), clips: window.testExchanges.length,
      active: window.testExchanges.some(a => a.playState === 'running'),
      projected: hud.root.dataset.instruments === '1',
    };
  });
  assert.equal(state.enabled, true, 'The last swap must leave the next player in control');
  assert.equal(state.active, false);
  assert.equal(state.clips, state.projected ? 0 : 2);
  await press('[data-pass]');
  await page.waitForFunction(() => __VA.director.gs.phase === 'SHOWDOWN', undefined, { timeout: 15000 });
  console.log('Swap OK: 14 placements, confirmation, delayed transition, next player, pass and showdown.');
}

/** Use actual modal controls and the application loop. Sample the mechanisms for
 * several frames rather than relying on one frame landing at a particular time. */
async function tour(page, photo, settle) {
  const button = page.locator('button[data-vault]');
  const dialog = page.locator('dialog.va-vault[open]');
  const use = id => dialog.locator('[data-tool="' + id + '"]').click();
  const view = n => page.waitForFunction(i => {
    const d = document.querySelector('dialog.va-vault[open]');
    return d && d.dataset.view === String(i);
  }, n);
  const position = () => page.evaluate(() => {
    const { sm, director } = __VA;
    const nav = document.querySelector('.va-vault__nav').getBoundingClientRect();
    const camera = sm.rig.camera;
    return {
      fov: camera.fov, eye: camera.position.toArray(),
      name: document.querySelector('.va-vault__name').textContent,
      menu: director.attract.active, phase: director.gs.phase,
      reachable: nav.x >= 0 && nav.right <= innerWidth && nav.bottom <= innerHeight && nav.width > 0,
      leaks: ['Backboard', 'KeyDeck', 'Caption', 'DuelCounter1', 'DuelCounter2']
        .filter(n => sm.scene.getObjectByName(n)?.visible),
    };
  });
  const clean = async () => {
    await page.waitForFunction(() => __VA.director.attract.active && !document.querySelector('.va-vault'));
    await page.waitForFunction(() => document.activeElement?.matches('button[data-vault]'), undefined, { timeout: 5000 });
    assert.equal(await button.evaluate(b => b === document.activeElement), true, 'Focus was not returned to the menu');
    assert.equal(await page.evaluate(() => {
      const { sm, director } = __VA;
      return !director.tour && director.gs.phase === 'TITLE' && sm.printOverride == null
        && sm.vacancies.sample.every(free => free === null)
        && !sm.nameDrum.active && !sm.nameDrum.showing
        && !director.d.hud.instruments.model && !sm.scene.getObjectByName('engraved-keys')?.visible
        && !sm.scene.getObjectByName('archive-case').visible && sm.slots.flat().every(s => !s.occupied);
    }), true, 'Activity carried over to the title');
  };
  await button.click();
  await view(1);
  await settle();
  const initial = await position();
  assert.ok(initial.reachable && !initial.menu && initial.phase === 'TITLE');
  assert.deepEqual(initial.leaks, []);
  await photo('hall');
  const index = dialog.locator('.va-vault__index');
  const pages = index.locator('[data-page]');
  await use('index');
  const count = await pages.count();
  assert.equal(count, 24);
  assert.ok(await index.isVisible());
  assert.equal(await index.locator('[aria-current=true]').getAttribute('data-page'), '1');
  await photo('directory');
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await view(count);
  assert.ok(await index.isHidden());
  await page.keyboard.press('i');
  assert.equal(await index.locator('[aria-current=true]').getAttribute('data-page'), String(count));
  await page.keyboard.press('Escape');
  await index.waitFor({ state: 'hidden', timeout: 5000 });
  assert.ok(await dialog.isVisible());
  await use('index');
  await pages.first().click();
  await view(1);
  await page.keyboard.press('ArrowRight');
  await view(2);
  await page.keyboard.press('Shift+ArrowLeft');
  // The lens widens as the casting turns across a portrait viewport. Check the
  // user's zoom at a fixed bearing, independently of the automatic framing.
  await settle();
  const turned = await position();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('h');
  assert.ok(await dialog.locator('.va-vault__controls').isHidden());
  await page.keyboard.press('h');
  await settle();
  const altered = await position();
  await page.keyboard.press('0');
  await settle();
  const home = await position();
  // The portrait home is almost on the X axis, so its horizontal arc travels mostly along Z.
  const sweep = Math.hypot(home.eye[0] - altered.eye[0], home.eye[2] - altered.eye[2]);
  assert.ok(turned.fov > altered.fov && sweep > 0.45, JSON.stringify({ home, turned, altered, sweep }));
  const names = new Set([initial.name, home.name]);
  for (let i = 3; i <= count; i++) {
    await use('next');
    await view(i);
    const report = await position();
    assert.ok(report.reachable && !report.menu && report.phase === 'TITLE', report.name);
    names.add(report.name);
    if (i >= 20) {
      assert.deepEqual(report.leaks,
        i === 20 ? ['Backboard', 'KeyDeck'] : i === 21 ? ['KeyDeck'] : i === 24 ? [] : ['Backboard']);
      await settle();
      await photo(['station', 'keys', 'panel', 'socket', 'aisle'][i - 20]);
    }
    if (report.name === 'Postazione') {
      await use('drive');
      // Both leaves close in front of the tray. Its inner track must
      // return to the same stop before the cap can rise again.
      await page.waitForFunction(() => {
        const { group, slide } = __VA.director.d.hud.instruments.deck;
        return !group.visible && slide.top.visible && slide.bottom.visible && !slide.inner.visible;
      }, undefined, { timeout: 8500 });
      await photo('stowed');
      await page.waitForFunction(() => {
        const { group, slide, caps } = __VA.director.d.hud.instruments.deck;
        return group.visible && group.rotation.x > 0.299 && slide.inner.visible && !slide.top.visible &&
          !slide.bottom.visible && caps.every(c => c.group.position.y === 0);
      }, undefined, { timeout: 8500 });
      await use('drive');
    }
    if (report.name === 'Pulsantiera') {
      const settled = () => page.evaluate(() => {
        const { bank, caps } = __VA.director.d.hud.instruments.deck;
        return caps.every((cap, i) => !cap.pressed && cap.group.position.y === 0 &&
          bank.moving.instanceMatrix.getComponent(i, 13) === 0 && bank.paints[3 * i + 2].w === 0);
      });
      assert.ok(await settled(), 'Stationary keys must accumulate antialiasing samples');
      await use('drive');
      await page.waitForFunction(() => {
        const { deck } = __VA.director.d.hud.instruments;
        return deck.group.visible && deck.caps[2].group.position.y > 0.06;
      });
      await photo('lifted-key');
      await page.waitForFunction(() => {
        const { deck } = __VA.director.d.hud.instruments;
        const height = deck.caps[2].group.position.y;
        const pos = deck.specimen.mesh.geometry.getAttribute('position');
        const metal = deck.bank.moving.instanceMatrix.getComponent(2, 13);
        return height < -0.035 && Math.abs(pos.getY(8) - height - 0.151) < 0.00001 && metal === Math.fround(height);
      }, undefined, { timeout: 8500 });
      await use('drive');
      assert.ok(await settled(), 'Stop left an active plunger or a stale history mask');
    }
    if (report.name === 'Tabellone') {
      await use('drive');
      await page.waitForFunction(() => {
        const { board } = __VA.director.d.hud.instruments;
        return board.shown.seats[0].slots[2] && board.lamps[1].intensity.value > 2.5;
      }, undefined, { timeout: 11000 });
      await photo('turn');
      if (await dialog.locator('[data-tool="drive"]').getAttribute('aria-pressed') === 'true') await use('drive');
    }
    if (report.name === 'Contatti') {
      await use('drive');
      await page.waitForFunction(() => {
        const { board } = __VA.director.d.hud.instruments;
        const [left, right] = __VA.sm.works.service.springs;
        return board.group.visible && left.x > 4 && right.x < 0.01 && board.lamps[0].intensity.value > 2;
      }, undefined, { timeout: 8500 });
      await photo('jack');
      if (await dialog.locator('[data-tool="drive"]').getAttribute('aria-pressed') === 'true') await use('drive');
    }
    if (report.name === 'Posti liberi') {
      await use('drive');
      await page.waitForFunction(() => __VA.sm.vacancies.target[1] > 0 && __VA.sm.vacancies.target[1] < 7);
      await photo('register');
      if (await dialog.locator('[data-tool="drive"]').getAttribute('aria-pressed') === 'true') await use('drive');
    }
    if (report.name === 'Targa in ottone') {
      await use('drive');
      await page.waitForFunction(() => {
        const d = __VA.sm.nameDrum;
        return d.showing && d.sample.visible && d.drive.group.visible && d.leaf.rotation.x < -1;
      }, undefined, { timeout: 8500 });
      await photo('cartouche');
      await use('drive');
      assert.deepEqual(await page.evaluate(() => {
        const d = __VA.sm.nameDrum;
        return [d.showing, d.front.visible, d.drive.group.visible, d.leaf.rotation.x];
      }), [false, false, false, Math.PI / 2]);
    }
    if (report.name === 'Contatori') {
      // Watch the lift, lens, pointer and file move in one actual demonstration.
      await settle();
      await use('drive');
      await page.waitForFunction(() => {
        const { sm } = __VA;
        return sm.lock.lift.value > 0.03 && sm.pedestal.stage.iris.aperture > 0.1
          && sm.scene.getObjectByName('archive-case').visible
          && sm.works.service.springs[0].x > 0.1;
      }, undefined, { timeout: 8500 });
      await photo('needles');
      if (await dialog.locator('[data-tool="drive"]').getAttribute('aria-pressed') === 'true') await use('drive');
      await page.waitForFunction(() => {
        const { sm } = __VA;
        return sm.lock.lift.value === 0 && sm.pedestal.stage.iris.aperture === 0
          && sm.works.service.springs.every(s => s.x === 0) && !sm.scene.getObjectByName('archive-case').visible;
      }, undefined, { timeout: 15000 });
    }
    if (report.name === 'Vestibolo') {
      await use('drive');
      await page.waitForFunction(() => __VA.director.tour.travel.lift === 1);
      await photo('lift');
      await use('drive');
      assert.deepEqual(await page.evaluate(() => {
        const { travel, foley } = __VA.director.tour;
        return [travel.file, travel.lift, foley.playing.size];
      }), [0, 0, 0]);
    }
    if (report.name === 'Proiettore') {
      await settle();
      await use('drive');
      await page.waitForFunction(() => __VA.sm.key.spot.target.position.x < -1);
      await photo('beam');
      await page.waitForFunction(() => __VA.sm.key.spot.target.position.x > 1);
      await use('drive');
    }
  }
  assert.equal(names.size, count);
  await use('next');
  await view(1);
  await use('prev');
  await view(count);
  const player = dialog.locator('.va-vault__player');
  await use('index');
  await use('guide');
  await view(18);
  assert.ok(await player.isVisible() && await index.isHidden());
  await page.keyboard.press('h');
  assert.ok(await player.isHidden());
  await page.keyboard.press('h');
  await photo('guide');
  await page.keyboard.press('Escape');
  await player.waitFor({ state: 'hidden', timeout: 5000 });
  assert.ok((await position()).reachable, 'Escape left the inspection');
  assert.equal(await page.evaluate(() => __VA.director.tour.guide), null);
  await use('watch');
  await view(18);
  await use('explore');
  assert.equal((await position()).name, 'Vestibolo');
  if (has('--guide')) {
    // Sample the state the player sees. Do not fast-forward or invoke internal cues.
    await page.keyboard.press('g');
    await player.waitFor({ state: 'visible', timeout: 5000 });
    const report = await page.evaluate(async () => {
      const { sm, director } = __VA;
      const views = new Set(), signals = new Set();
      const start = performance.now();
      while (director.tour?.guide) {
        const guide = director.tour.guide;
        if (performance.now() - start > 240000) throw Error('Guided visit did not finish');
        views.add(guide.view);
        if (guide.view === 18 && guide.travel.lift > 0.96) signals.add('cabin');
        if (guide.view === 14 && sm.lock.lift.value > 0.8) signals.add('bolts');
        if (guide.view === 15 && guide.travel.file > 0.96) signals.add('drawer');
        if (guide.view === 19 && sm.key.spot.target.position.x < -1) signals.add('aim');
        if (guide.view === 9 && sm.nameDrum.showing && sm.nameDrum.leaf.rotation.x < -1) signals.add('plate');
        if (guide.view === 8 && sm.vacancies.target[1] === 3) signals.add('drum');
        if (guide.view === 4 && sm.slots[0][5].state === 'hover') signals.add('glass');
        const { board, deck } = director.d.hud.instruments;
        if (guide.view === 20 && board.group.visible && deck.group.visible) signals.add('station');
        if (guide.view === 21 && deck.bank.moving.instanceMatrix.getComponent(2, 13) < -0.025) signals.add('key');
        if (guide.view === 22 && board.shown.seats[1].active && board.lamps[1].intensity.value > 2) signals.add('board');
        if (guide.view === 13 && sm.works.service.springs[0].x > 4.5) signals.add('needles');
        if (guide.view === 6 && sm.pedestal.stage.iris.aperture > 0.83) signals.add('iris');
        await new Promise(resolve => requestAnimationFrame(resolve));
      }
      return { views: [...views], signals: [...signals] };
    });
    assert.equal(report.views.length, count, JSON.stringify(report));
    assert.deepEqual(report.signals, ['cabin', 'bolts', 'drawer', 'aim', 'plate', 'drum', 'glass', 'station', 'key', 'board', 'needles', 'iris']);
    await view(count);
    assert.ok((await position()).reachable);
    assert.ok(await player.isHidden());
    console.log('Guided visit OK:', report);
  }
  await use('back');
  await clean();

  // Test a second visit, with a different motion preference and an early exit.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await button.click();
  await view(1);
  assert.ok(await dialog.locator('[data-tool="watch"]').isHidden());
  await page.keyboard.press('g');
  assert.ok(await player.isHidden());
  await use('index');
  assert.ok(await dialog.locator('[data-tool="guide"]').isHidden());
  await pages.filter({ hasText: 'Schedario' }).click();
  await view(15);
  await settle();
  const drive = () => page.evaluate(() => {
    const { sm } = __VA;
    return [sm.rig.calm, sm.pedestal.ring.rotation.y, sm.lock.lift.value, sm.pedestal.stage.iris.aperture];
  });
  const stopped = await drive();
  assert.ok(stopped[0]);
  assert.deepEqual(stopped.slice(2), [0, 0]);
  await page.keyboard.press('Space');
  await page.waitForFunction(() => __VA.sm.scene.getObjectByName('archive-case').visible, undefined, { timeout: 8000 });
  await settle();
  assert.deepEqual(await drive(), stopped, 'Motor moved with reduced motion');
  assert.deepEqual(await page.evaluate(() => __VA.sm.vacancies.springs.map(s => s.x)), [5, 3], 'Static counter preview');
  await photo('files');
  if (mobile) {
    await page.setViewportSize({ width: 844, height: 390 });
    await settle();
    assert.ok((await position()).reachable);
    await page.setViewportSize({ width: 390, height: 844 });
    await settle();
  }
  await page.keyboard.press('Escape');
  await clean();
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  console.log('Tour OK:', count, 'views, index, zoom, reset, register, lift, projector, drive, reduced motion and focus return.');
}

/** Measure the touch controls in their real grid. On a paired keyboard the
 * key number occupies the pictogram's position instead of covering it. */
async function checkDock(page) {
  const keys = await page.evaluate(() => {
    const buttons = document.querySelectorAll('.va-dossier .va-tile, .va-dossier [data-reroll]');
    const keyboard = document.documentElement.dataset.input === 'keyboard';
    return [...buttons].map(button => {
      const r = button.getBoundingClientRect();
      const label = button.querySelector('.va-tile__code, .va-key__label').getBoundingClientRect();
      const icon = button.querySelector('.va-tile__ico, .va-key__ico');
      const hotkey = button.querySelector('kbd');
      const mark = (keyboard ? hotkey : icon).getBoundingClientRect();
      const other = (keyboard ? icon : hotkey).getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      const inside = item => item.width > 0 && item.left >= r.left && item.right <= r.right && item.top >= r.top && item.bottom <= r.bottom;
      return r.width >= 44 && r.height >= 44 && button.contains(hit) && inside(label) &&
        inside(mark) && other.width === 0 && (mark.right <= label.left || mark.bottom <= label.top);
    });
  });
  assert.deepEqual(keys, Array(8).fill(true), 'Phone drawer must keep eight readable touch targets');
}

async function run() {
  assert.ok(fs.existsSync(path.join(dist, 'index.html')), 'Run npm run build first');
  if (out) fs.mkdirSync(out, { recursive: true });
  const { preview } = await import('vite');
  const app = await preview({ configFile: false, build: { outDir: dist }, preview: { host: '127.0.0.1', port: 0 } });
  let browser;
  try {
    browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || 'chrome', args: ['--mute-audio', '--enable-unsafe-swiftshader'] });
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1600, height: 900 };
    const page = await browser.newPage({ viewport, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 2 : 1 });
    page.setDefaultTimeout(160000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => {
      if (m.type() === 'error' || /GPU error|AttributeNode: Vertex attribute|invalid shader|pipeline error|INVALID_OPERATION/i.test(m.text())) {
        errors.push(m.text());
      }
    });
    // The test is local. Music previews have no bearing on the scene.
    await page.route(/^https?:\/\/([a-z0-9-]+\.)*apple\.com\//i, r => r.fulfill({ json: { results: [] } }));
    const tier = has('--ultra') ? 'ultra' : mobile ? 'low' : 'high';
    const flags = (mobile ? '&device=phone' : '') + (has('--webgl') ? '&webgl' : '') + (has('--echo') ? '&diegetic=wells' : '');
    await page.goto(`http://127.0.0.1:${app.httpServer.address().port}/?seed=7&gfxdiag=monitor&q=${tier}${flags}`);
    await page.waitForFunction(() => window.__GAME?.ready);
    const photo = async name => {
      if (out) await page.screenshot({ path: path.join(out, name + '.png') });
    };
    const settle = async () => {
      await page.waitForTimeout(650);
      await page.evaluate(async () => {
        for (let i = 0; i < 6; i++) await new Promise(resolve => requestAnimationFrame(resolve));
      });
    };
    if (has('--tour') || has('--guide')) await tour(page, photo, settle);
    await page.evaluate(() => {
      __VA.gsap.globalTimeline.timeScale(6);
      void __VA.director.startMatch('pvp', { seed: 7, first: 0 });
    });
    const waitForPick = i => page.waitForFunction(n => __VA.director.input.kind === 'place' && __VA.director.gs.drawIndex === n, i);
    await waitForPick(0);
    await page.evaluate(() => { __VA.gsap.globalTimeline.timeScale(1); });
    async function checkLayout(name) {
      await settle();
      const state = await page.evaluate(() => {
        const { sm, rm } = __VA;
        const slots = sm.slots.flat();
        // Re-project the centre of each hit volume through the actual camera, including its lens shift.
        const misses = slots.filter(s => {
          const p = s.hit.getCenter(s.center.clone()).project(sm.rig.camera);
          return Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || sm.pickSlot(p) !== s;
        });
        const prints = ['well-legends-0', 'well-legends-1', 'well-captions-0', 'well-captions-1'].map(n => sm.scene.getObjectByName(n));
        return { slots: slots.length, misses: misses.map(s => s.group.name), backend: rm.backend, quality: rm.quality,
          batched: prints.every(mesh => mesh?.isInstancedMesh && mesh.count === 7),
          fixtures: ['vault-hardware', 'pedestal-stage', 'table-works', 'archive', 'service-panel',
            'vault-lock', 'vestibule', 'side-bays', 'iris-objective', 'upper-gallery', 'projector'].every(n => sm.scene.getObjectByName(n)),
          roof: sm.roof.visible && sm.roof.ceiling.visible,
          iris: sm.scene.getObjectByName('iris-blades')?.count, side: sm.wellPrint.side,
          drawers: ['archive-front', 'archive-label', 'archive-pull'].map(n => sm.scene.getObjectByName(n)?.count) };
      });
      assert.equal(state.slots, 14);
      assert.deepEqual(state.misses, [], 'Offscreen or obstructed wells');
      assert.ok(state.fixtures, 'Missing hardware');
      assert.equal(state.roof, false, 'Overhead hardware in the draft');
      assert.equal(state.iris, 8);
      assert.deepEqual(state.drawers, [640, 640, 640]);
      assert.equal(state.side, mobile && page.viewportSize().width < page.viewportSize().height, 'Incorrect direction of the well print');
      assert.ok(state.batched, 'Expected one set of captions and one set of legends per deck');
      if (!mobile) {
        const plate = await page.evaluate(() => {
          const d = __VA.sm.nameDrum;
          const name = document.querySelector('.vc__name').getBoundingClientRect();
          const at = d.label.getWorldPosition(__VA.sm.rig.camera.position.clone()).project(__VA.sm.rig.camera);
          return {
            caption: d.front.visible && d.active && !d.showing && !d.sample.visible,
            aligned: Math.abs((at.x + 1) * innerWidth / 2 - (name.left + name.right) / 2) < 6,
          };
        });
        assert.ok(plate.caption && plate.aligned, 'Live name plate failed to align: ' + JSON.stringify(plate));
      }
      if (mobile) {
        await checkDock(page);
        const clear = await page.evaluate(() => {
          const { sm } = __VA;
          const top = document.querySelector('.va-dossier').getBoundingClientRect().top;
          return sm.slots.flat().every(slot => {
            const p = slot.center.clone();
            // The forward rim of a landscape slot is closer than the hit centre.
            if (innerWidth > innerHeight) p.z += 0.87;
            return (1 - p.project(sm.rig.camera).y) * innerHeight / 2 < top;
          });
        });
        assert.ok(clear, 'The drawer covered a well in ' + name);
      }
      if (has('--webgl')) assert.equal(state.backend, 'webgl2');
      console.log(name, state.backend, state.quality, '14/14 picks');
      await photo(name);
    }
    await checkLayout('draft');
    if (mobile) {
      await page.setViewportSize({ width: viewport.height, height: viewport.width });
      await checkLayout('landscape');
      await page.setViewportSize({ width: 568, height: 320 });
      await checkLayout('compact');
      await page.keyboard.press('Shift');
      await checkDock(page);
      await page.setViewportSize(viewport);
      await checkLayout('portrait');
    }
    const jaws = () => page.evaluate(() => __VA.sm.scene.getObjectByName('well-jaws').visible);
    const counter = () => page.evaluate(() => {
      const lamps = __VA.sm.scene.getObjectByName('vacancy-lights').geometry.getAttribute('lit');
      const wheels = __VA.sm.scene.getObjectByName('vacancy-drums').instanceMatrix.array;
      const digits = [1, 3].map(i => {
        const angle = Math.atan2(-wheels[i * 16 + 6], wheels[i * 16 + 5]);
        return Math.round(100 * ((8 + 4 * angle / Math.PI) % 8)) / 100;
      });
      return { digits, lamps: Array.from(lamps.array) };
    });
    const lit = Array(14).fill(1);
    assert.deepEqual(await counter(), { digits: [7, 7], lamps: lit });
    assert.equal(await jaws(), false, 'Empty docks must retract');
    // The projected controls remain real buttons. Drive the first spring
    // with an actual pointer. Its jewel stays in the chassis as the cap moves.
    if (mobile) await page.locator('.va-dossier .va-tile').first().tap();
    else {
      await page.waitForFunction(() => __VA.director.d.hud.root.dataset.deck === '1');
      await settle();
      const pins = await page.evaluate(() => {
        const { director, sm } = __VA, { deck } = director.d.hud.instruments;
        const { moving, sockets } = deck.bank;
        if (![moving, sockets].every(m => m.isInstancedMesh && m.count === 7)) throw Error('Expected two rows of seven');
        return deck.caps.map(({ group, pool }, i) => {
          const matrix = group.matrix.clone();
          moving.getMatrixAt(i, matrix);
          const center = group.position.clone().set(0, 0.15, 0).applyMatrix4(matrix);
          const hit = moving.localToWorld(center).project(sm.rig.camera);
          const x = (1 + hit.x) * innerWidth / 2, y = (1 - hit.y) * innerHeight / 2;
          const el = deck.controls.keys[i];
          sockets.getMatrixAt(i, matrix);
          const aligned = Math.abs(matrix.elements[12] - group.position.x) < 1e-5 && Math.abs(matrix.elements[14] - group.position.z) < 1e-5;
          return { x, y, matches: aligned && el.contains(document.elementFromPoint(x, y)), base: pool.position.y + matrix.elements[13] };
        });
      });
      assert.ok(pins.every(p => p.matches), 'Projected button missed its cap: ' + JSON.stringify(pins));
      await page.mouse.move(pins[0].x, pins[0].y);
      await page.waitForFunction(() => __VA.director.d.hud.instruments.deck.caps[0].group.position.y > 0.061,
        undefined, { timeout: 5000 });
      await page.mouse.down();
      await page.waitForFunction(() => {
        const { caps, bank } = __VA.director.d.hud.instruments.deck;
        return caps[0].pressed && caps[0].group.position.y < -0.035 &&
          caps.every((cap, i) => bank.moving.instanceMatrix.getComponent(i, 13) === Math.fround(cap.group.position.y));
      }, undefined, { timeout: 5000 });
      const base = await page.evaluate(() => {
        const { sockets } = __VA.director.d.hud.instruments.deck.bank;
        return sockets.position.y + sockets.instanceMatrix.getComponent(0, 13);
      });
      assert.equal(base, pins[0].base);
      await page.mouse.up();
      await page.mouse.move(2, 2);
      console.log('Keys OK: 7/7 aligned, hover, downstroke, fixed jewel and release.');
    }
    await waitForPick(1);
    await settle();
    assert.equal(await jaws(), true, 'Landing must raise the jaws');
    lit[0] = 0;
    assert.deepEqual(await counter(), { digits: [6, 7], lamps: lit }, 'A landing must lower its own counter');
    await page.evaluate(() => {
      const { sm } = __VA;
      sm.setScore(0, 3);
      sm.setScore(1, 5);
      sm.setTurn(1);
    });
    await settle();
    await photo('score');
    assert.deepEqual(await counter(), { digits: [6, 7], lamps: lit }, 'Points changed the available places');
    const lights = await page.evaluate(() => __VA.sm.scoreLeds.map(row => row.map(l => l.level > 1)));
    assert.deepEqual(lights, [3, 5].map(count => Array.from({ length: 7 }, (_, i) => i < count)));
    // A hover, a showdown highlight and an optional echo can coincide on the same glass.
    // Check that no channel cancels either of the other two, or spills into its neighbour.
    const ink = () => page.evaluate(() => __VA.sm.slots[0].slice(5).map(s => s.ink.toArray()));
    await page.evaluate(() => {
      const [next, target] = __VA.sm.slots[0].slice(5);
      next.setState('idle');
      target.setState('hover');
      target.lightEngraving(true);
      target.setEcho('115');
    });
    await settle();
    assert.deepEqual(await ink(), [[0, 0, 1], [1, 1, has('--echo') ? 0 : 1]]);
    await photo('engraving');
    await page.evaluate(() => {
      const target = __VA.sm.slots[0][6];
      target.lightEngraving(false);
      target.setState('idle');
      target.setEcho(null);
    });
    await settle();
    assert.deepEqual(await ink(), [[0, 0, 1], [0, 0, 1]]);
    if (has('--swap')) await checkSwap(page, waitForPick);
    errors.push(...await page.evaluate(() => __GAME.errors));
    assert.deepEqual(errors, []);
    console.log('Table OK: docking, both score rails, independent print channels and render diagnostics.');
  } finally {
    await browser?.close();
    await new Promise(resolve => app.httpServer.close(resolve));
  }
}

run().catch(e => { console.error(e); process.exitCode = 1; });
