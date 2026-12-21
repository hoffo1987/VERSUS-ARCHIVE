#!/usr/bin/env node
/**
 * Roster-wide entrance audit (FX Lab, step mode). Plays each personal entrance or
 * mythic cinematic in one headless session and runs the lab's contract audit after the end
 * (+2.4 s) and after a skip at ~45 %.
 *   node scripts/fx-audit-roster.cjs [outDir] [--base http://127.0.0.1:5173] [--only id1,id2] [--workers 3]
 *                                    [--no-skip | --skip-at 0.15,0.45,0.72] [--shots 0.72]
 *                                    [--personal] [--audio] [--phone] [--calm] [--gpu | --native-gl] [--channel chrome]
 * --personal   exclude Mythics, check every prop cue and fail on an archetype fallback.
 * --audio      check the timing and release of personal sound effects (implies --personal).
 * --hz         simulation ticks per second in step mode (default 60).
 * --gpu        require WebGPU on the local device instead of WebGL2 on SwiftShader.
 * --native-gl  use the browser's own WebGL2 driver.
 * --shots f   also saves one frame per entrance at fraction f of its duration (<outDir>/<id>.png);
 *              a comma list (0.45,0.7,0.9,1.15) saves <outDir>/<id>@<f>.png for each fraction.
 * Requires the dev server. Exit 1 if any entrance logs runtime errors or breaks the contract.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i < 0) return undefined;
  const value = args[i + 1];
  if (!value?.trim() || value.startsWith('--')) throw new Error(`${name} needs a value`);
  return value;
};
const FLAGS_WITH_VALUE = ['--base', '--only', '--workers', '--shots', '--skip-at', '--channel', '--hz'];
const base = flag('--base') ?? 'http://127.0.0.1:5173';
const only = flag('--only');
const hz = Number(flag('--hz') ?? 60);
if (!Number.isInteger(hz) || hz < 24 || hz > 240) throw new Error('--hz expects an integer from 24 to 240');
const workers = Number(flag('--workers') ?? 3);
if (!Number.isSafeInteger(workers) || workers < 1) throw new Error('--workers expects a positive integer');
const fractions = (value) => value.split(',').map(v => v.trim() ? Number(v) : NaN);
const shots = flag('--shots') === undefined ? null : fractions(flag('--shots')).sort((a, b) => a - b);
if (shots?.some(f => !Number.isFinite(f) || f < 0)) throw new Error('--shots expects non-negative fractions');
const skips = args.includes('--no-skip') ? [] : fractions(flag('--skip-at') ?? '0.45');
if (skips.some(f => !(f >= 0 && f < 1))) throw new Error('--skip-at expects fractions in [0,1)');
const phone = args.includes('--phone'), calm = args.includes('--calm'), gpu = args.includes('--gpu');
const sound = args.includes('--audio'), nativeGL = args.includes('--native-gl');
if (nativeGL && gpu) throw new Error('Choose either --gpu or --native-gl');
const personal = args.includes('--personal') || sound;
const outDir = args.find((a, i) => !a.startsWith('--') && !FLAGS_WITH_VALUE.includes(args[i - 1])) ?? '/tmp/fx-audit-roster';
const roster = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'roster.json'), 'utf8'));
const nonMythics = new Set(roster.filter(c => c.rarity !== 'mythic').map(c => c.id));
let ids = personal ? [...nonMythics] : roster.map(c => c.id);
if (only) {
  const selected = new Set(only.split(',').map(id => id.trim()));
  for (const id of selected) {
    if (!roster.some(c => c.id === id)) throw new Error(`Unknown roster ID in --only: "${id}"`);
  }
  ids = ids.filter(id => selected.has(id));
}
if (!ids.length) throw new Error('Empty roster selection');
fs.mkdirSync(outDir, { recursive: true });

// Checking audio.play alone cannot detect an impact lost *before* it asks
// for a voice. Count the calls as the prop timelines schedule them. A
// hit-stop must not skip the next callback or replay an earlier one.
function monitorProps() {
  const { vfx } = window.__VA;
  const register = vfx.registerSlowable.bind(vfx);
  let cues = [];
  vfx.registerSlowable = (timeline, options) => {
    const release = register(timeline, options);
    if (options?.preserveCues) {
      const call = timeline.call.bind(timeline);
      timeline.call = (fn, params, at) => {
        const cue = { at, hits: 0 };
        cues.push(cue);
        return call(function (...args) {
          cue.hits++;
          return fn.apply(this, args);
        }, params, at);
      };
    }
    return release;
  };
  window.propAudit = {
    reset() { cues = []; },
    read() {
      const errors = cues.filter(c => c.hits !== 1).map(c => `prop cue at ${c.at}s fired ${c.hits} times`);
      if (!cues.length) errors.push('no prop cues registered');
      return { count: cues.length, errors };
    },
  };
}

// A seek advances several seconds in one JS task. The real audio clock
// barely moves in that time, which would turn a sequence into a chord.
// Keep the real sample pools, cooldowns, overlap checks and skip handling.
// Use a silent Web Audio graph per run and read time from the lab.
function monitorSound() {
  const { audio } = window.__VA;
  const deck = new Set(['foley/deal', 'foley/slide', 'foley/unlock', 'foley/vault']);
  const play = audio.play.bind(audio);
  let state;
  audio.play = (key, options) => {
    const voice = play(key, options);
    if (state) {
      state.cues++;
      if (!deck.has(key) && (key.startsWith('foley/') || key.startsWith('instrument/'))) state.props++;
      if (!voice) state.errors.push(`lost ${key} at ${audio.ctx.currentTime.toFixed(3)}s`);
    }
    return voice;
  };
  window.soundAudit = {
    reset() {
      audio.stopEffects(0);
      const start = window.__LAB.clock();
      const context = new OfflineAudioContext(2, 1, 48000);
      Object.defineProperties(context, {
        currentTime: { get: () => window.__LAB.clock() - start },
        state: { value: 'running' },
      });
      audio.ctx = context;
      audio.bus = context.createGain();
      audio.ducking = null;
      state = { cues: 0, props: 0, errors: [] };
    },
    read(skipped) {
      if (!skipped && !state.props) state.errors.push('no prop sounds');
      if (skipped && audio.voices.size) state.errors.push(`${audio.voices.size} voices left after skip`);
      return state;
    },
  };
}

async function runWorker(browser, slice, rows) {
  const page = await browser.newPage({
    viewport: phone ? { width: 390, height: 844 } : { width: 960, height: 540 },
    isMobile: phone, hasTouch: phone, deviceScaleFactor: 1,
    reducedMotion: calm ? 'reduce' : 'no-preference',
  });
  const consoleErrors = [];
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') consoleErrors.push(m.text());
  });
  const query = 'lab&step&clean&nomusic&hz=' + hz + (gpu ? '' : '&webgl') + (phone ? '&device=phone' : '');
  await page.goto(`${base}/?${query}`, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => window.__LAB && window.__LAB.ready, null, { timeout: 180000 });
  await page.evaluate(() => window.__LAB.ready);
  const { backend, aspect, reduced, cadence } = await page.evaluate(() => ({
    backend: window.__VA.rm.backend,
    cadence: window.__LAB.hz,
    aspect: window.__VA.sm.rig.camera.aspect,
    reduced: window.__VA.sm.rig.calm,
  }));
  const { width, height } = page.viewportSize();
  if (cadence !== hz) throw new Error(`Expected ${hz} Hz, got ${cadence}`);
  if (Math.abs(aspect - width / height) > 0.01) throw new Error(`Camera aspect ${aspect} does not match ${width}×${height}`);
  if (calm && !reduced) throw new Error('Reduced motion is inactive');
  if (gpu && backend !== 'webgpu') throw new Error(`WebGPU unavailable, got ${backend}`);
  if (!gpu && backend !== 'webgl2') throw new Error(`WebGL2 unavailable, got ${backend}`);
  if (personal) await page.evaluate(monitorProps);
  if (sound) {
    await page.waitForFunction(() => {
      const a = window.__VA.audio;
      return a.pools.size + a.missing.length >= Object.keys(a.manifest).length;
    }, null, { timeout: 60000 });
    await page.evaluate(monitorSound);
  }
  for (const id of slice) {
    const errStart = await page.evaluate(() => window.__LAB.errors.length);
    const conStart = consoleErrors.length;
    let row;
    try {
      const info = await page.evaluate((k) => {
        window.propAudit?.reset();
        window.soundAudit?.reset();
        return window.__LAB.prepare(k);
      }, id);
      const total = Math.round(info.duration * 1000);
      let reached = 0;
      for (const f of shots ?? []) {
        reached = Math.max(reached, Math.round(total * f));
        await page.evaluate((m) => window.__LAB.stepTo(m), reached);
        await page.screenshot({ path: path.join(outDir, shots.length > 1 ? `${id}@${f}.png` : `${id}.png`) });
      }
      // speed ramps and hit-stops stretch the real playback past the timeline (up to 1.6 s): the 2.4 s its last
      // effects get to fade count from the moment the entrance really finishes, as in fx-snap
      let end = Math.max(reached, total);
      await page.evaluate((m) => window.__LAB.stepTo(m), end);
      for (let extra = 0; extra < 12000 && !(await page.evaluate(() => window.__LAB.audit().finished)); extra += 250) {
        end += 250;
        await page.evaluate((m) => window.__LAB.stepTo(m), end);
      }
      await page.evaluate((m) => window.__LAB.stepTo(m), end + 2400);
      const audit = await page.evaluate(() => ({ ...window.__LAB.audit(), props: window.propAudit?.read() }));
      const problems = audit.problems.map(p => `end: ${p}`);
      if (audit.props) problems.push(...audit.props.errors);
      const audio = sound ? await page.evaluate(() => window.soundAudit.read(false)) : undefined;
      if (audio) problems.push(...audio.errors);
      if (nonMythics.has(id) && info.kind !== 'personal') problems.push(`unexpected ${info.kind} fallback`);
      for (const fraction of skips) {
        const skipErrors = await page.evaluate(async ([key, at]) => {
          const lab = window.__LAB;
          window.soundAudit?.reset();
          await lab.prepare(key);
          await lab.stepTo(at);
          lab.skip();
          const immediate = lab.audit();
          const audio = window.soundAudit?.read(true);
          await lab.stepTo(at + 2400);
          const errors = lab.audit().problems;
          if (audio) errors.push(...audio.errors);
          if (!immediate.finished || !immediate.visible) errors.push('skip left the card hidden or playing');
          return errors;
        }, [id, Math.round(total * fraction)]);
        problems.push(...skipErrors.map(p => `skip ${fraction}: ${p}`));
      }
      const labErrors = await page.evaluate((n) => window.__LAB.errors.slice(n), errStart);
      const errors = [...new Set([...labErrors, ...consoleErrors.slice(conStart)])].filter((e) => !/favicon|AudioContext|autoplay/i.test(e));
      row = { id, kind: info.kind, duration: +info.duration.toFixed(2), backend, hz, phone, calm, skips, propCues: audit.props?.count, audio, errors, problems };
    } catch (e) {
      row = { id, kind: '?', duration: 0, errors: [`capture failed: ${e.message}`], problems: [] };
    }
    rows.push(row);
    const ok = !row.errors.length && !row.problems.length;
    console.log(`${ok ? 'OK  ' : 'FAIL'} ${id.padEnd(26)} ${row.kind.padEnd(9)} ${String(row.duration).padStart(5)}s ${row.errors.length ? `${row.errors.length} errors: ${row.errors[0].slice(0, 160)} ` : ''}${row.problems.join('; ')}`);
  }
  await page.close();
}

(async () => {
  const browser = await chromium.launch({
    channel: flag('--channel'),
    args: gpu || nativeGL ? ['--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const rows = [];
  const slices = Array.from({ length: Math.min(ids.length, workers) }, (_, w) => ids.filter((_, i) => i % workers === w));
  await Promise.all(slices.map((s) => runWorker(browser, s, rows)));
  await browser.close();
  rows.sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id));
  if (rows.length !== ids.length || rows.some((r, i) => r.id !== ids[i])) throw new Error('Incomplete roster audit');
  const failed = rows.filter((r) => r.errors.length || r.problems.length);
  fs.writeFileSync(path.join(outDir, 'roster-audit.json'), JSON.stringify(rows, null, 2));
  const byKind = rows.reduce((m, r) => ((m[r.kind] = (m[r.kind] ?? 0) + 1), m), {});
  console.log(`\n${rows.length - failed.length}/${rows.length} entrances clean (${Object.entries(byKind).map(([k, v]) => `${k} ${v}`).join(', ')}).`);
  if (failed.length) console.log(`failed: ${failed.map((r) => r.id).join(', ')}`);
  console.log(`report: ${path.join(outDir, 'roster-audit.json')}`);
  process.exit(failed.length ? 1 : 0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
