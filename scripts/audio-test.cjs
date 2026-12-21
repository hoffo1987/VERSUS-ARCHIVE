#!/usr/bin/env node
/** Run against a Vite dev server. Use the real recordings and Web Audio in Chromium, without the GPU scene. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');

async function main() {
  const flag = process.argv.indexOf('--base');
  const base = flag < 0 ? 'http://127.0.0.1:5173' : process.argv[flag + 1];
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    // Keep the test local and exercise the real fallback path.
    await page.route(url => url.origin !== new URL(base).origin, route => route.abort());
    await page.route('**/assets/themes/custom/manifest.json', route => route.fulfill({ json: {} }));
    await page.route('**/audio-test', (route) => route.fulfill({ contentType: 'text/html', body: '<body></body>' }));
    await page.goto(new URL('/audio-test', base).href);
    const counts = await page.evaluate(async () => {
      const { AudioManager } = await import('/src/engine/AudioManager.ts');
      const { MusicManager } = await import('/src/engine/MusicManager.ts');
      const { Settings } = await import('/src/ui/hud/Settings.ts');
      const { SFX_MANIFEST, ALL_SFX_FILES } = await import('/src/config/sfxManifest.ts');
      const { FOLEY } = await import('/src/vfx/cinematics/incursion/foley.ts');
      const { RECORDINGS, prepareSounds } = await import('/src/vfx/entrances/recordings.ts');
      const audio = window.audio = new AudioManager();
      const music = window.music = new MusicManager(audio);
      audio.attachUnlock();
      const lobby = prepareSounds(audio);
      const draw = prepareSounds(audio);
      await Promise.all([audio.load({ ...SFX_MANIFEST, ...FOLEY }), lobby, draw]);
      const samples = Object.values(RECORDINGS).reduce((n, def) => n + 1 + (def.variants?.length ?? 0), 0);
      await music.init();
      music.playPhase('title');
      const settings = new Settings(audio);
      document.body.append(settings.corner, settings.dialog);
      return {
        missing: audio.missing,
        decoded: [...audio.pools.values()].flat().length,
        expected: ALL_SFX_FILES.length + Object.keys(FOLEY).length + samples,
        sharedBank: lobby === draw && prepareSounds(audio) === lobby,
      };
    });
    assert.deepEqual(counts.missing, []);
    assert.ok(counts.sharedBank, 'the lobby and first draw should share a single sample bank');
    assert.equal(counts.decoded, counts.expected);
    await page.click('[data-settings]');
    await page.click('[data-tab="audio"]');
    await page.waitForFunction(() => audio.isUnlocked && music.activePhaseVoice?.src.loop);
    // Measure the rendered recording against itself. After the short strong dip,
    // the gain should recover to the underlying soft dip before returning to one.
    const levels = await page.evaluate(async () => {
      const { MusicDucking } = await import('/src/engine/musicDucking.ts');
      const buf = audio.pools.get('mythic_void')[0].buf;
      const offline = new OfflineAudioContext(2, buf.length, buf.sampleRate);
      const src = offline.createBufferSource();
      src.buffer = buf;
      const gain = offline.createGain();
      src.connect(gain).connect(offline.destination);
      const duck = new MusicDucking(gain);
      duck.add(0, 0.7, 1.4);
      duck.add(0.35, 0.3, 0.18);
      const cancel = duck.add(0.85, 0.1, 0.5);
      cancel();
      src.start();
      const original = buf.getChannelData(0);
      const mixed = (await offline.startRendering()).getChannelData(0);
      return [0.2, 0.48, 1.25, 2.15].map(t => {
        let dry = 0, wet = 0;
        const start = Math.round(t * buf.sampleRate);
        for (let i = start; i < start + 512; i++) {
          dry += original[i] ** 2;
          wet += mixed[i] ** 2;
        }
        return Math.sqrt(wet / dry);
      });
    });
    [0.7, 0.3, 0.7, 1].forEach((value, i) => assert.ok(Math.abs(value - levels[i]) < 0.015, levels.join(' / ')));
    assert.equal(await page.evaluate(() => audio.masterVolume), 1);
    await page.locator('[data-master-vol]').press('Home');
    assert.deepEqual(await page.evaluate(() => [audio.masterVolume, audio.muted, audio.play('clash_hit')]), [0, true, null]);
    await page.waitForFunction(() => audio.master.gain.value < 0.001);
    await page.click('[data-mute]');
    assert.deepEqual(await page.evaluate(() => [audio.masterVolume, audio.muted]), [0.5, false]);
    await page.waitForFunction(() => Math.abs(audio.master.gain.value - 0.25) < 0.001);
    await page.click('[data-mute]');
    await page.locator('[data-vol]').press('ArrowLeft');
    await page.locator('[data-music-vol]').press('End');
    assert.deepEqual(await page.evaluate(() => [audio.muted, audio.masterVolume, audio.volume, audio.musicVolume]), [true, 0.5, 0.89, 1]);
    await page.click('[data-mute]');
    await page.click('[data-sfx-mute]');
    assert.equal(await page.evaluate(() => {
      audio.duckMusic(0.25, 2);
      const current = music.activePhaseVoice;
      music.playPhase('draft', { delay: 0.95 });
      return current === music.activePhaseVoice && !audio.play('clash_hit') && !audio.musicMuted && !audio.ducking.dips.size;
    }), true);
    await page.locator('[data-vol]').press('Home');
    await page.click('[data-sfx-mute]');
    assert.equal(await page.evaluate(() => audio.volume), 0.5);
    await page.locator('[data-vol]').press('End');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#va-settings').evaluate(el => el.open), false);

    await page.evaluate(async () => {
      const { AudioManager } = await import('/src/engine/AudioManager.ts');
      const saved = new AudioManager();
      if (saved.masterVolume !== 0.5 || saved.volume !== 1 || saved.musicVolume !== 1 || saved.sfxMuted || saved.musicMuted || saved.muted) {
        throw Error('mixer settings did not persist');
      }
      audio.setMuted(true);
      audio.setSfxMuted(true);
      audio.setMusicMuted(true);
      audio.resetSettings();
      for (const mix of [audio, new AudioManager()]) {
        if (mix.masterVolume !== 1 || mix.volume !== 0.9 || mix.musicVolume !== 0.72 || mix.muted || mix.sfxMuted || mix.musicMuted) {
          throw Error('mixer reset did not restore defaults');
        }
      }
      audio.stopEffects();
      const later = audio.play('ui_title_manual', { delay: 1 });
      const now = audio.play('ui_title_manual', { duration: 0.06 });
      if (!later || !now) throw Error('future cue blocked a non-overlapping tap');
      later.stop();
      await new Promise(resolve => { now.onended = resolve; });
      if (audio.context.currentTime - now.start < 0.24 && audio.play('ui_title_manual')) throw Error('lost tap cooldown');
      const hit = audio.play('clash_hit', { delay: 0.3 });
      if (!hit || !audio.ducking.dips.size) throw Error('missing delayed dip');
      hit.stop();
      if (audio.ducking.dips.size) throw Error('cancelled hit left a dip');
      const slow = audio.play('mythic_rumble', { rate: 0.5, pitchJitter: 0, offset: 0.5, duration: 0.23 });
      if (Math.abs(slow.end - slow.start - 0.23) > 0.001) throw Error('incorrect slice duration');
      if (!audio.play('stat_bonus', { delay: 0.064 }) || !audio.play('stat_bonus') || audio.play('stat_bonus')) {
        throw Error('simultaneous bonus priority');
      }
      audio.setPaused(true);
      if (audio.play('clash_hit') || !audio.play('ui_panel_open')) throw Error('pause isolation');
      audio.setPaused(false);
      music.playCharacter('accelerator');
      music.playCharacter('ainz-ooal-gown');
    });
    await page.waitForFunction(() => music.currentTrack?.characterId === 'ainz-ooal-gown');
    assert.equal(await page.evaluate(() => music.currentTrack.source), 'fallback');
    await page.evaluate(() => {
      music.stopCharacter(0.12);
      music.playPhase('showdown', { delay: 0.4 });
      music.playPhase('draft');
    });
    await page.waitForFunction(() => music.bedDuck.gain.value > 0.99 && music.activePhaseVoice?.src.loop);
    await page.waitForTimeout(500);
    assert.deepEqual(await page.evaluate(() => [music.phase.id, music.currentTrack, audio.voices.size]), ['draft', null, 0]);
    assert.deepEqual(errors, []);
    console.log(`Audio OK · ${counts.decoded} files · mixer, scheduling, pause, transitions and offline fallback · gains ${levels.map(v => v.toFixed(3))}`);
  } finally {
    await browser.close();
  }
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
