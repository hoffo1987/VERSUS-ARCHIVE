#!/usr/bin/env node
/**
 * UI audit — the measured baseline (and, rerun unchanged, the final gate) of the HUD.
 *
 *   node scripts/ui-audit.cjs <outDir> [--base http://127.0.0.1:5173] [--axe <path/axe.min.js>]
 *                             [--runs normal,worst,online] [--vps all|1280x720,1920x1080|1280,tablet]
 *                             [--tag <t>] [--merge] [--only state,state…]
 *                             [--perf] [--reduced [--reduced-modes reduce,no-preference]]
 *                             [--gallery-probe [N]] [--touch]
 *
 * Drives the real game (no mock-ups) through every phase and overlay — title, lobby, gallery, modifier,
 * turn banner, mythic reveal, dossier, Squadra (S), quit dialog, final swap, showdown (impact and after the
 * recoil), sudden death, victory, online warnings — at six viewports, and for each capture measures what the
 * player actually sees:
 *   - the 3D targets the player must see, from the HUD's own geometry when the build exposes it
 *     (`__VA.hud.zones({ samples: true })`, docs/UI-DESIGN.md §3.4 «geometria unica»: P0 / P1 / soft classes)
 *     projected through the live camera; older builds fall back to the script's own geometry (14 slot wells,
 *     pedestal + revealed slab, duel slabs), kept as `legacyTargetMax` for like-for-like comparisons;
 *   - every HUD panel's "ink" (backgrounds, borders, glyph boxes — not transparent padding), its coverage of
 *     the screen and of the targets, panel collisions, the full-screen scrim (`scrimFull`);
 *   - every visible text (`.va-sr` / clip-rect sr-only text excluded): real px size against the thresholds
 *     (uppercase label ≤ 24 chars 11 px, Oswald sentence 14 px, the rest 12 px), truncation, lines,
 *     duplicates across panels outside ALLOWED_DUPES (§2), the font face it renders with (G17);
 *   - contrast measured on the render: a second screenshot with the HUD text made transparent gives the
 *     pixels behind each text, composited with the text colour × its effective opacity (WCAG ratio, p10);
 *   - axe-core violations, keyboard focus order and visibility, touch-target sizes; colour-vision
 *     deficiency screenshots of the key states; camera aspect after every resize (G0).
 * Runs: `normal` (seeded pvp match, a mythic first draw; scripted captures reveal→idle at 50%, showdown impact
 * and after the recoil; mutation counts of a decision, idle `update()`, duel digit widths), `worst` (16-character
 * player names, the longest names / series of the roster, 6+ synergies, the longest modifier text, the Squadra
 * opened with S, mirrored teams → sudden death), `online` (lobby, a relay opponent with a 16-character name
 * who drops, comes back and leaves).
 * The worst-case run picks its content from the roster: on the dev server it imports /src modules, on a built
 * preview it harvests the bundle's own roster through a detached GameState (both builds, both servers).
 * Every capture URL carries `&audit` (HUD audit registry: zones, mutation counter, GSAP tween probe); a build
 * without the registry records null where it would have answered.
 *
 * Probes (each writes its own JSON next to audit.json; with a probe flag the capture runs are skipped unless
 * --runs is given explicitly):
 *   --perf             Chrome trace via CDP (Tracing.start, devtools.timeline) over two scripted windows — a
 *                      placement decision with hover sweeps over the 3D slots and the dossier columns, and one
 *                      showdown round — → perf.json {hudMsPerFrame, styleMs, layoutMs, paintMs, hudJsMs, frames,
 *                      longTasks, windows}. Every __VA.hud method is wrapped with performance.now() accounting.
 *                      No `&audit` (the probes would cost frame time). Works on `--base` = a preview of any build.
 *   --reduced          prefers-reduced-motion: a CPU match (decisions, S, a real swap, showdown, victory) with
 *                      `reducedMotion: 'reduce'` and again with 'no-preference' (--reduced-modes) → reduced.json:
 *                      transform animations with duration > 0 (WAAPI, CSS) + GSAP probe records + match time.
 *   --gallery-probe N  gallery at scale: open time (long tasks + timestamps), filter work after typing, count of
 *                      [data-id] without filter vs roster; then __VA.hud.galleryProbe(N) (N = factor, default 2.5;
 *                      N > 20 = node count) and the same again → gallery.json.
 *   --touch            1180×820 with hasTouch (+ pointer: coarse emulation): targets ≥ 44 px, tap placement on a
 *                      free column, tap on a taken column must not call director.slotKey, pause reachable by a
 *                      visible button → touch.json.
 */
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');

const args = process.argv.slice(2);
const flag = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : d;
};
const VALUE_FLAGS = ['--base', '--axe', '--runs', '--vps', '--tag', '--only', '--reduced-modes'];
const isNum = (s) => typeof s === 'string' && /^\d+(\.\d+)?$/.test(s);
const outDir =
  args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1]) && !(args[i - 1] === '--gallery-probe' && isNum(a))) ?? '/tmp/ui-audit';
const base = flag('--base', 'http://127.0.0.1:5173');
const axePath = flag('--axe', null);
const runsExplicit = args.includes('--runs');
const runs = flag('--runs', 'normal,worst,online').split(',');
const perfMode = args.includes('--perf');
const reducedMode = args.includes('--reduced');
const reducedModes = flag('--reduced-modes', 'reduce,no-preference').split(',');
const galleryMode = args.includes('--gallery-probe');
const galleryArg = isNum(flag('--gallery-probe', undefined)) ? Number(flag('--gallery-probe', undefined)) : null;
const touchMode = args.includes('--touch');
const probeMode = perfMode || reducedMode || galleryMode || touchMode;
// with a probe flag the capture runs only happen when asked for explicitly (`--perf` alone stays a perf run)
const captureRuns = !probeMode || runsExplicit;
// --tag <t>: write audit-<t>.json only (several processes can share one outDir, one run each);
// --merge: combine every audit-*.json in outDir into audit.json + report.md + contact sheets.
const tag = flag('--tag', null);
const mergeMode = args.includes('--merge');
// --only a,b,c: play the same scripted flow but capture only these states (re-take part of a run)
const onlyStates = flag('--only', null)?.split(',') ?? null;
fs.mkdirSync(outDir, { recursive: true });

const ALL_VPS = [
  { id: '1280x720', width: 1280, height: 720 },
  { id: '1366x768', width: 1366, height: 768 },
  { id: '1920x1080', width: 1920, height: 1080 },
  { id: '2560x1440', width: 2560, height: 1440 },
  { id: '3440x1440', width: 3440, height: 1440 },
  { id: 'tablet-1180x820', width: 1180, height: 820, touch: true },
];
const vpArg = flag('--vps', 'all');
// an id, or any part of one: `--vps 1280` = 1280x720, `--vps tablet` = tablet-1180x820
const VPS = vpArg === 'all' ? ALL_VPS : ALL_VPS.filter((v) => vpArg.split(',').some((a) => v.id === a || v.id.startsWith(a) || v.id.includes(a)));
if (!VPS.length) {
  console.error(`[ui-audit] --vps ${vpArg}: no viewport matches (${ALL_VPS.map((v) => v.id).join(', ')})`);
  process.exit(2);
}
const LAUNCH = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const WORST_NAMES = ['WWWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMMM'];
const log = (...m) => console.log(`[ui-audit ${new Date().toISOString().slice(11, 19)}]`, ...m);
// roster size of the working tree: a stop hint when the roster is harvested from a built bundle
const ROSTER_HINT = (() => {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'src', 'data', 'roster.json'), 'utf8')).length;
  } catch {
    return 0;
  }
})();
// gates of docs/UI-DESIGN.md §9 / §11.2 that the summary turns into verdicts
const GATE = { p1Frac: 0.05, tableCovered: 10, scrimFull: 0.4, aspectTol: 0.002, digitsTol: 0.5, transition: 0.02 };

/* ══════════════════════════════════════════════════════════════════════════
   In-page measurement (serialised into the page by page.evaluate)
   ══════════════════════════════════════════════════════════════════════════ */
function measureInPage(opts) {
  const VA = window.__VA;
  const THREE = VA.THREE;
  const cam = VA.sm.rig.camera;
  const d = VA.director;
  const gs = d.gs;
  const W = window.innerWidth;
  const H = window.innerHeight;
  const CELL = 4;
  const GW = Math.ceil(W / CELL);
  const GH = Math.ceil(H / CELL);
  const r1 = (x) => Math.round(x * 10) / 10;
  const r4 = (x) => Math.round(x * 10000) / 10000;

  /* ── colour parsing through a canvas (handles rgb(), color(srgb …), color-mix results) ── */
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const cx = cv.getContext('2d', { willReadFrequently: true });
  const colCache = new Map();
  const col = (s) => {
    if (!s || s === 'transparent') return [0, 0, 0, 0];
    if (colCache.has(s)) return colCache.get(s);
    let out;
    const m = /^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)$/.exec(s);
    if (m) out = [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    else {
      const c = /^color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)$/.exec(s);
      if (c) out = [c[1] * 255, c[2] * 255, c[3] * 255, c[4] === undefined ? 1 : +c[4]];
      else {
        cx.clearRect(0, 0, 1, 1);
        cx.fillStyle = '#000';
        cx.fillStyle = s;
        cx.fillRect(0, 0, 1, 1);
        const p = cx.getImageData(0, 0, 1, 1).data;
        out = [p[0], p[1], p[2], p[3] / 255];
      }
    }
    colCache.set(s, out);
    return out;
  };

  /* ── visibility: effective opacity and the clip of overflow ancestors ── */
  const csCache = new Map();
  const cs = (el) => {
    let c = csCache.get(el);
    if (!c) {
      c = getComputedStyle(el);
      csCache.set(el, c);
    }
    return c;
  };
  const opCache = new Map();
  const effOpacity = (el) => {
    if (!el || el === document.documentElement || el === document.body) return 1;
    if (opCache.has(el)) return opCache.get(el);
    const s = cs(el);
    const o = s.display === 'none' || s.visibility === 'hidden' ? 0 : parseFloat(s.opacity) * effOpacity(el.parentElement);
    opCache.set(el, o);
    return o;
  };
  const clipCache = new Map();
  const clipOf = (el) => {
    if (!el || el === document.documentElement || el === document.body) return { l: 0, t: 0, r: W, b: H };
    if (clipCache.has(el)) return clipCache.get(el);
    const up = clipOf(el.parentElement);
    const s = cs(el);
    let c = up;
    if (s.overflowX !== 'visible' || s.overflowY !== 'visible') {
      const r = el.getBoundingClientRect();
      c = { l: Math.max(up.l, r.left), t: Math.max(up.t, r.top), r: Math.min(up.r, r.right), b: Math.min(up.b, r.bottom) };
    }
    clipCache.set(el, c);
    return c;
  };
  const clip = (r, c) => {
    const l = Math.max(r.left ?? r.l, c.l);
    const t = Math.max(r.top ?? r.t, c.t);
    const rr = Math.min(r.right ?? r.r, c.r);
    const b = Math.min(r.bottom ?? r.b, c.b);
    return rr - l > 0.5 && b - t > 0.5 ? { l, t, r: rr, b } : null;
  };

  /* ── screen-reader-only text (.va-sr, or a 1 px clip-rect box): a different channel, never measured (§8.4.7) ── */
  const srCache = new Map();
  const isSr = (el) => {
    if (!el || el.nodeType !== 1 || el === document.body || el === document.documentElement || el.id === 'hud') return false;
    if (srCache.has(el)) return srCache.get(el);
    let v = el.classList.contains('va-sr');
    if (!v) {
      const s = cs(el);
      if (s.position === 'absolute' || s.position === 'fixed') {
        const r = el.getBoundingClientRect();
        const tiny = r.width <= 1.5 && r.height <= 1.5;
        const clipped = /^rect\(0(px)?,? 0(px)?,? 0(px)?,? 0(px)?\)$/.test(s.clip || '') || s.clipPath === 'inset(50%)';
        v = tiny && (clipped || s.overflowX === 'hidden' || s.overflow === 'hidden');
      }
    }
    if (!v) v = isSr(el.parentElement);
    srCache.set(el, v);
    return v;
  };

  /* ── 3D targets projected through the live camera ── */
  const v = new THREE.Vector3();
  const proj = (x, y, z) => {
    v.set(x, y, z).project(cam);
    return [(v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H];
  };
  // like proj, but a point behind the camera is no point (zone samples can reach past the near plane)
  const projSafe = (x, y, z) => {
    v.set(x, y, z).applyMatrix4(cam.matrixWorldInverse);
    if (v.z > -cam.near) return null;
    v.applyMatrix4(cam.projectionMatrix);
    return [(v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H];
  };
  const hull = (pts) => {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [];
    for (const q of p) {
      while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
      lo.push(q);
    }
    const up = [];
    for (const q of p.slice().reverse()) {
      while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
      up.push(q);
    }
    return lo.slice(0, -1).concat(up.slice(0, -1));
  };
  const bboxOf = (poly) => {
    const xs = poly.map((q) => q[0]);
    const ys = poly.map((q) => q[1]);
    const l = Math.min(...xs);
    const t = Math.min(...ys);
    return { x: r1(l), y: r1(t), w: r1(Math.max(...xs) - l), h: r1(Math.max(...ys) - t) };
  };
  const boxPoly = (b) => {
    const pts = [];
    for (const x of [b.min.x, b.max.x]) for (const y of [b.min.y, b.max.y]) for (const z of [b.min.z, b.max.z]) pts.push(proj(x, y, z));
    return hull(pts);
  };
  const objPoly = (obj, fallback) => {
    if (!obj) return null;
    const b = new THREE.Box3().setFromObject(obj);
    const s = b.getSize(new THREE.Vector3());
    if (b.isEmpty() || s.x > 4 || s.y > 4 || s.z > 4) return fallback ? boxPoly(fallback) : null;
    return boxPoly(b);
  };
  const SW = 1.14 / 2;
  const SH = 1.74 / 2;
  const slotPoly = (p, i) => {
    const c = VA.sm.slots[p][i].center;
    return [proj(c.x - SW, 0.045, c.z - SH), proj(c.x + SW, 0.045, c.z - SH), proj(c.x + SW, 0.045, c.z + SH), proj(c.x - SW, 0.045, c.z + SH)];
  };
  const pedestalPoly = () => {
    const pts = [];
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const y of [0, 0.3]) pts.push(proj(1.3 * Math.cos(a), y, -0.55 + 1.3 * Math.sin(a)));
    }
    return hull(pts);
  };
  const tablePoly = () => {
    const pts = [];
    for (const x of [-8.6, 8.6]) for (const z of [-3.6, 3.35]) for (const y of [0, -1.15]) pts.push(proj(x, y, z));
    return hull(pts);
  };
  const team = (p) => (gs.players && gs.players[p] ? gs.players[p].team : []);
  const projection = {
    slots: [0, 1].map((p) => [0, 1, 2, 3, 4, 5, 6].map((i) => ({ i, filled: !!team(p)[i], bbox: bboxOf(slotPoly(p, i)), poly: slotPoly(p, i).map((q) => q.map(r1)) }))),
    pedestal: bboxOf(pedestalPoly()),
    table: bboxOf(tablePoly()),
    duelPoints: [proj(-1.15, 0.32, 0.45), proj(1.15, 0.32, 0.45)].map((q) => q.map(r1)),
    duelStage: [proj(-1.15, 1.35, 0.45), proj(1.15, 1.35, 0.45)].map((q) => q.map(r1)),
    fov: r1(cam.fov),
    camPos: cam.position.toArray().map((x) => Math.round(x * 100) / 100),
  };
  const pedSlab = d.pedestalSlab ? objPoly(d.pedestalSlab.group, null) : null;
  if (pedSlab) projection.pedestalSlab = bboxOf(pedSlab);

  /* legacy targets — the script's own geometry (pozzetto 1,14 × 1,74, piedistallo r 1,3, riquadro del gruppo
     lastra): the fallback for builds without zones(), and a like-for-like column across builds */
  const legacy = [];
  const T = opts.targets;
  const player = opts.player ?? (d.input && d.input.player !== undefined ? d.input.player : gs.turn);
  if (T === 'place') {
    team(player).forEach((c, i) => {
      if (!c) legacy.push({ id: `slot P${player + 1}·${i + 1}`, cls: 'p0', poly: slotPoly(player, i) });
    });
    legacy.push({ id: 'pedestal', cls: 'p0', poly: pedestalPoly() });
    if (pedSlab) legacy.push({ id: 'pedestal slab', cls: 'p0', poly: pedSlab });
  } else if (T === 'swap') {
    for (let i = 0; i < 7; i++) legacy.push({ id: `slot P${player + 1}·${i + 1}`, cls: 'p0', poly: slotPoly(player, i) });
  } else if (T === 'duel') {
    const idx = opts.duelIndex ?? 0;
    for (const p of [0, 1]) {
      const s = d.slabs[p][idx];
      const poly = s ? objPoly(s.group, null) : null;
      if (poly) {
        legacy.push({ id: `duel slab P${p + 1}`, cls: 'p0', poly });
        projection[`duelSlabP${p + 1}`] = bboxOf(poly);
      }
    }
  } else if (T === 'stage') {
    legacy.push({ id: 'pedestal', cls: 'p0', poly: pedestalPoly() });
    if (pedSlab) legacy.push({ id: 'pedestal slab', cls: 'p0', poly: pedSlab });
  }
  const tableTarget = { id: 'table', poly: tablePoly() };

  /* the HUD's own targets (§3.4 «geometria unica»): world samples of the current phase from zones.ts, with their
     class, projected through the live camera; the solver's rest rectangle of the same id is kept for the delta */
  let zones = null;
  let zonesError = null;
  try {
    const A = window.__VA_HUD_AUDIT;
    if (VA.hud && typeof VA.hud.zones === 'function') zones = VA.hud.zones({ samples: true });
    else if (A && typeof A.zones === 'function') zones = A.zones({ samples: true });
  } catch (e) {
    zonesError = String((e && e.message) || e);
  }
  const fromZones = !!(zones && Array.isArray(zones.samples));
  const zoneTargets = [];
  if (fromZones) {
    const zr = new Map();
    for (const cls of ['p0', 'p1', 'soft'])
      for (const r of zones[cls] || []) {
        const prev = zr.get(r.id);
        const b = { x0: r.x, y0: r.y, x1: r.x + r.w, y1: r.y + r.h };
        zr.set(r.id, prev ? { x0: Math.min(prev.x0, b.x0), y0: Math.min(prev.y0, b.y0), x1: Math.max(prev.x1, b.x1), y1: Math.max(prev.y1, b.y1) } : b);
      }
    for (const s of zones.samples) {
      const pts = [];
      for (const p of s.points || []) {
        const q = projSafe(p[0], p[1], p[2]);
        if (q) pts.push(q);
      }
      if (pts.length < 3) continue;
      let poly = hull(pts);
      // `top` samples only lift the top edge (showdown charge margin, knockback peaks), as in ZoneSolver
      if (s.top && s.top.length) {
        let ty = Infinity;
        for (const p of s.top) {
          const q = projSafe(p[0], p[1], p[2]);
          if (q) ty = Math.min(ty, q[1]);
        }
        const xs = poly.map((q) => q[0]);
        const ys = poly.map((q) => q[1]);
        if (ty < Math.min(...ys)) poly = hull([...poly, [Math.min(...xs), ty], [Math.max(...xs), ty]]);
      }
      zoneTargets.push({ id: s.id, cls: s.cls, band: !!s.band, poly, zoneRect: zr.get(s.id) || null });
    }
  }

  /* ── HUD panels and their ink ── */
  const PANELS = [
    ['top', '.va-top'],
    ['ledger P1', '.va-ledger--p1'],
    ['ledger P2', '.va-ledger--p2'],
    ['dossier', '.va-dossier'],
    ['team', '.va-team'],
    ['banner', '.va-banner'],
    ['plate', '.va-plate'],
    ['duel P1', '.va-duel', 0],
    ['duel P2', '.va-duel', 1],
    ['stamp', '.va-stamp'],
    ['toasts', '.va-toasts'],
    ['mythic', '.va-mythic'],
    ['victory', '.va-victory'],
    ['title brand', '.va-title__brand'],
    ['title menu', '.va-title__menu'],
    ['lobby', '.va-lobby'],
    ['title foot', '.va-title__foot'],
    ['gallery', '.va-gallery'],
    ['modal', '.va-modal .va-card'],
    ['help', '.va-help'],
    ['net', '.va-net'],
    ['audio', '.va-audio'],
  ];
  const panels = [];
  for (const [name, sel, nth] of PANELS) {
    const el = nth === undefined ? document.querySelector(sel) : document.querySelectorAll(sel)[nth];
    if (!el) continue;
    if (effOpacity(el) < 0.03) continue;
    panels.push({ name, el });
  }
  const panelOf = (node) => {
    for (let e = node.nodeType === 1 ? node : node.parentElement; e; e = e.parentElement) {
      const p = panels.find((q) => q.el === e);
      if (p) return p.name;
    }
    return null;
  };
  // the two seats of the Masthead read as two regions (MIRROR), not as one panel
  const regionOf = (el, panel) => {
    if (panel !== 'top' || !el || !el.closest) return panel;
    const side = el.closest('[data-side]');
    if (!side || !side.closest('.va-top')) return panel;
    const s = side.getAttribute('data-side');
    return s === '0' ? 'seat P1' : s === '1' ? 'seat P2' : panel;
  };

  const inkOf = (root) => {
    const boxes = [];
    const scrims = [];
    const walk = (el) => {
      if (el !== root && isSr(el)) return;
      const s = cs(el);
      if (s.display === 'none' || s.visibility === 'hidden' || effOpacity(el) < 0.03) return;
      const r = el.getBoundingClientRect();
      const c = clipOf(el.parentElement);
      const area = r.width * r.height;
      const bg = col(s.backgroundColor);
      const grad = s.backgroundImage && s.backgroundImage !== 'none';
      const full = area > 0.85 * W * H;
      const solid = bg[3] * effOpacity(el) >= 0.25 || ['IMG', 'INPUT', 'CANVAS', 'TEXTAREA', 'SELECT'].includes(el.tagName);
      if (solid && !full && area > 0) {
        const k = clip(r, c);
        if (k) boxes.push(k);
        return;
      }
      if ((bg[3] > 0 || grad) && area > 0) {
        const k = clip(r, c);
        if (k) scrims.push({ ...k, full });
      }
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        const bw = parseFloat(s[`border${side}Width`]);
        if (!(bw > 0) || col(s[`border${side}Color`])[3] < 0.1 || area === 0) continue;
        const b =
          side === 'Top' ? { l: r.left, t: r.top, r: r.right, b: r.top + bw } :
          side === 'Bottom' ? { l: r.left, t: r.bottom - bw, r: r.right, b: r.bottom } :
          side === 'Left' ? { l: r.left, t: r.top, r: r.left + bw, b: r.bottom } : { l: r.right - bw, t: r.top, r: r.right, b: r.bottom };
        const k = clip(b, c);
        if (k) boxes.push(k);
      }
      const cc = clipOf(el);
      for (const n of el.childNodes) {
        if (n.nodeType === 3 && n.textContent.trim()) {
          const rg = document.createRange();
          rg.selectNodeContents(n);
          for (const rr of rg.getClientRects()) {
            const k = clip(rr, cc);
            if (k) boxes.push(k);
          }
        } else if (n.nodeType === 1) walk(n);
      }
    };
    walk(root);
    return { boxes, scrims };
  };

  const grid = new Uint32Array(GW * GH);
  const scrimGrid = new Uint8Array(GW * GH);
  const mark = (b, bit, g) => {
    const x0 = Math.max(0, Math.floor(b.l / CELL));
    const x1 = Math.min(GW, Math.ceil(b.r / CELL));
    const y0 = Math.max(0, Math.floor(b.t / CELL));
    const y1 = Math.min(GH, Math.ceil(b.b / CELL));
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) g[y * GW + x] |= bit;
  };
  const panelOut = [];
  panels.forEach((p, k) => {
    const { boxes, scrims } = inkOf(p.el);
    const bit = 1 << k;
    for (const b of boxes) mark(b, bit, grid);
    for (const sc of scrims) if (!sc.full) mark(sc, 1, scrimGrid);
    let bb = null;
    for (const b of boxes) bb = bb ? { l: Math.min(bb.l, b.l), t: Math.min(bb.t, b.t), r: Math.max(bb.r, b.r), b: Math.max(bb.b, b.b) } : { ...b };
    const er = p.el.getBoundingClientRect();
    panelOut.push({
      name: p.name,
      rect: { x: r1(er.left), y: r1(er.top), w: r1(er.width), h: r1(er.height) },
      ink: bb ? { x: r1(bb.l), y: r1(bb.t), w: r1(bb.r - bb.l), h: r1(bb.b - bb.t) } : null,
      inkPx: 0,
      boxes: boxes.length,
    });
  });
  let inkCells = 0;
  let scrimCells = 0;
  const pair = new Map();
  for (let i = 0; i < grid.length; i++) {
    const g = grid[i];
    if (scrimGrid[i] && !g) scrimCells++;
    if (!g) continue;
    inkCells++;
    let bits = g;
    const on = [];
    while (bits) {
      const b = 31 - Math.clz32(bits);
      on.push(b);
      bits &= ~(1 << b);
    }
    for (const b of on) panelOut[b].inkPx += CELL * CELL;
    if (on.length > 1)
      for (let a = 0; a < on.length; a++)
        for (let c = a + 1; c < on.length; c++) {
          const key = `${panelOut[on[c]].name} × ${panelOut[on[a]].name}`;
          pair.set(key, (pair.get(key) ?? 0) + CELL * CELL);
        }
  }
  const overlaps = [...pair].map(([k, a]) => ({ pair: k, px: a })).sort((a, b) => b.px - a.px);

  const inPoly = (x, y, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i];
      const [xj, yj] = poly[j];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  };
  const hitOf = (t) => {
    const bb = bboxOf(t.poly);
    let cells = 0;
    let hit = 0;
    let rectHit = 0;
    const by = {};
    const x0 = Math.max(0, Math.floor(bb.x / CELL));
    const x1 = Math.min(GW, Math.ceil((bb.x + bb.w) / CELL));
    const y0 = Math.max(0, Math.floor(bb.y / CELL));
    const y1 = Math.min(GH, Math.ceil((bb.y + bb.h) / CELL));
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        const g = grid[y * GW + x];
        if (g) rectHit++;
        if (!inPoly(x * CELL + CELL / 2, y * CELL + CELL / 2, t.poly)) continue;
        cells++;
        if (!g) continue;
        hit++;
        let bits = g;
        while (bits) {
          const b = 31 - Math.clz32(bits);
          by[panelOut[b].name] = (by[panelOut[b].name] ?? 0) + CELL * CELL;
          bits &= ~(1 << b);
        }
      }
    // on-screen part only: a target outside the frame is a camera problem, reported apart
    const onScreen = bb.x >= -1 && bb.y >= -1 && bb.x + bb.w <= W + 1 && bb.y + bb.h <= H + 1;
    // live projection vs the solver's rest rectangle of the same target (gate: ≤ guard)
    let zoneDelta = null;
    if (t.zoneRect) {
      const L = { x0: Math.max(0, bb.x), y0: Math.max(0, bb.y), x1: Math.min(W, bb.x + bb.w), y1: Math.min(H, bb.y + bb.h) };
      const Z = t.zoneRect;
      zoneDelta = r1(Math.max(Math.abs(L.x0 - Z.x0), Math.abs(L.y0 - Z.y0), Math.abs(L.x1 - Z.x1), Math.abs(L.y1 - Z.y1)));
    }
    return { id: t.id, cls: t.cls ?? 'p0', bbox: bb, px: cells * CELL * CELL, hitPx: hit * CELL * CELL, rectHitPx: rectHit * CELL * CELL, frac: cells ? hit / cells : 0, by, onScreen, zoneDelta };
  };
  const legacyHits = legacy.map(hitOf);
  const targetHits = fromZones ? zoneTargets.map(hitOf) : legacyHits;
  const table = hitOf(tableTarget);

  /* ── fonts (G17): the faces document.fonts has loaded, and the face each HUD text asks for ── */
  const faces = [];
  try {
    for (const f of document.fonts) faces.push({ family: f.family.replace(/["']/g, '').trim(), weight: String(f.weight), style: f.style, status: f.status });
  } catch {
    /* no FontFaceSet */
  }
  const loadedFaces = faces.filter((f) => f.status === 'loaded');
  const numW = (w) => (w === 'normal' ? 400 : w === 'bold' ? 700 : parseFloat(w));
  const inW = (w, spec) => {
    const p = String(spec).trim().split(/\s+/).map(numW);
    return p.length >= 2 ? w >= p[0] && w <= p[1] : Math.abs(w - p[0]) < 0.5;
  };
  const fontCache = new Map();
  const fontCheck = (family, weight, style) => {
    const key = `${family}|${weight}|${style}`;
    if (fontCache.has(key)) return fontCache.get(key);
    const fam = family.toLowerCase();
    const w = numW(weight);
    const italic = /italic|oblique/.test(style);
    const known = faces.filter((f) => f.family.toLowerCase() === fam);
    const same = loadedFaces.filter((f) => f.family.toLowerCase() === fam);
    let r;
    if (!known.length) r = { ok: false, reason: 'non-webfont' };
    else if (!same.length) r = { ok: false, reason: 'family-not-loaded' };
    else if (!same.some((f) => inW(w, f.weight))) r = { ok: false, reason: 'weight-not-loaded', loaded: [...new Set(same.map((f) => f.weight))] };
    else if (!same.some((f) => inW(w, f.weight) && (italic ? f.style !== 'normal' : f.style === 'normal'))) r = { ok: false, reason: 'style-not-loaded' };
    else r = { ok: true };
    fontCache.set(key, r);
    return r;
  };

  /* ── G3 classes (§5): uppercase label ≤ 24 chars → 11 px; Oswald sentence (≥ 4 words or sentence
     punctuation) → 14 px; everything else → 12 px. `display` (≥ 24 px) only labels the size. ── */
  const classify = (raw, s, px) => {
    const fam = s.fontFamily.toLowerCase();
    const upper = s.textTransform === 'uppercase' || raw === raw.toUpperCase();
    const words = raw.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
    let rule;
    let min;
    if (upper && raw.length <= 24) {
      rule = 'label';
      min = 11;
    } else if (fam.includes('oswald') && (words >= 4 || /[.!?…;]/.test(raw))) {
      rule = 'sentence';
      min = 14;
    } else {
      rule = 'reading';
      min = 12;
    }
    return { rule, min, kind: px >= 24 ? 'display' : rule };
  };
  const firstFamily = (s) => s.fontFamily.split(',')[0].replace(/["']/g, '').trim();

  /* ── texts ── */
  const texts = [];
  let srTexts = 0;
  const hudRoot = document.getElementById('hud');
  const walker = document.createTreeWalker(hudRoot, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.textContent.replace(/\s+/g, ' ').trim();
    if (!raw) continue;
    const el = n.parentElement;
    const op = effOpacity(el);
    if (op < 0.03) continue;
    if (isSr(el)) {
      srTexts++;
      continue;
    }
    const rg = document.createRange();
    rg.selectNodeContents(n);
    const cc = clipOf(el);
    const rects = [...rg.getClientRects()];
    const vis = rects.map((r) => clip(r, cc)).filter(Boolean);
    if (!vis.length) continue;
    // cut text: a line hidden by a clamp, or a line shortened sideways (ellipsis, overflow). A glyph box
    // taller than a tight line-height is not a cut.
    const cut = rects.some((r) => {
      const k = clip(r, cc);
      if (!k) return r.width > 1;
      return r.width - (k.r - k.l) > 1.5 || r.height - (k.b - k.t) > r.height * 0.45;
    });
    const s = cs(el);
    const tops = new Set(rects.map((r) => Math.round(r.top)));
    const fam = s.fontFamily.toLowerCase();
    const px = parseFloat(s.fontSize);
    const k = classify(raw, s, px);
    const family = firstFamily(s);
    const fc = fontCheck(family, s.fontWeight, s.fontStyle);
    let u = null;
    for (const r of vis) u = u ? { l: Math.min(u.l, r.l), t: Math.min(u.t, r.t), r: Math.max(u.r, r.r), b: Math.max(u.b, r.b) } : { ...r };
    const panel = panelOf(el);
    texts.push({
      text: raw.slice(0, 60),
      panel,
      region: regionOf(el, panel),
      px: r1(px),
      weight: s.fontWeight,
      fontStyle: s.fontStyle,
      family: fam.split(',')[0].replace(/["']/g, ''),
      fontFamily: family,
      fontOk: fc.ok,
      fontReason: fc.reason ?? null,
      kind: k.kind,
      rule: k.rule,
      min: k.min,
      below: px < k.min - 0.05,
      lines: tops.size,
      clipped: cut,
      color: col(s.color),
      op: Math.round(op * 1000) / 1000,
      rect: { x: u.l, y: u.t, w: u.r - u.l, h: u.b - u.t },
    });
  }
  /* input values and placeholders are text too */
  for (const inp of document.querySelectorAll('#hud input:not([type=range])')) {
    const op = effOpacity(inp);
    if (op < 0.03 || isSr(inp)) continue;
    const r = clip(inp.getBoundingClientRect(), clipOf(inp.parentElement));
    if (!r) continue;
    const s = cs(inp);
    const ph = !inp.value;
    const ps = ph ? getComputedStyle(inp, '::placeholder') : s;
    const raw = (inp.value || inp.placeholder || '').trim();
    if (!raw) continue;
    const px = parseFloat(s.fontSize);
    const k = classify(raw, s, px);
    const family = firstFamily(s);
    const fc = fontCheck(family, s.fontWeight, s.fontStyle);
    const panel = panelOf(inp);
    texts.push({
      text: (ph ? '[placeholder] ' : '[input] ') + raw,
      panel,
      region: regionOf(inp, panel),
      px: r1(px),
      weight: s.fontWeight,
      fontStyle: s.fontStyle,
      family: s.fontFamily.toLowerCase().split(',')[0].replace(/["']/g, ''),
      fontFamily: family,
      fontOk: fc.ok,
      fontReason: fc.reason ?? null,
      kind: k.kind,
      rule: k.rule,
      min: k.min,
      below: px < k.min - 0.05,
      lines: 1,
      clipped: inp.scrollWidth > inp.clientWidth + 1,
      color: col(ps.color),
      op: Math.round(op * 1000) / 1000,
      rect: { x: r.l, y: r.t, w: r.r - r.l, h: r.b - r.t },
    });
  }

  /* truncation: text that is cut by its own box (ellipsis, clamp, overflow) */
  const isTruncated = (t) => t.sw > t.cw + 1 || t.sh - t.ch > Math.max(4, 0.45 * (t.lh ?? Math.min(t.ch, 20)));
  const truncated = [];
  for (const el of document.querySelectorAll('#hud *')) {
    if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    if (effOpacity(el) < 0.03 || isSr(el)) continue;
    const s = cs(el);
    const cuts = s.textOverflow === 'ellipsis' || s.overflowX !== 'visible' || s.overflowY !== 'visible' || (s.webkitLineClamp && s.webkitLineClamp !== 'none');
    if (!cuts) continue;
    // sideways overflow, or a whole hidden line (glyphs poking 1–3 px past a tight line-height are not a cut)
    const lh = parseFloat(s.lineHeight) || parseFloat(s.fontSize) * 1.2;
    const rec = { sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight, lh: Math.round(lh * 10) / 10 };
    if (isTruncated(rec)) {
      const r = el.getBoundingClientRect();
      if (!clip(r, clipOf(el.parentElement))) continue;
      truncated.push({ panel: panelOf(el), text: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 60), ...rec });
    }
  }

  /* duplicates: the same information shown by two panels at once, outside the admitted list of §2 */
  const norm = (s) => s.replace(/^\[(?:input|placeholder)\] /, '').toUpperCase().replace(/[·:—–\-/]+/g, ' ').replace(/\s+/g, ' ').trim();
  const seen = new Map();
  for (const t of texts) {
    const k = norm(t.text);
    if (k.length < 3 || !/[A-Z]{2}/.test(k) || !t.panel) continue;
    if (!seen.has(k)) seen.set(k, new Set());
    seen.get(k).add(t.region || t.panel);
  }
  // the two players' mirrored regions share their labels by design (REROLL, PWR…): only a third region repeats
  const MIRROR = [['duel P1', 'duel P2'], ['seat P1', 'seat P2']];
  const isMirror = (set) => set.size === 2 && MIRROR.some(([a, b]) => set.has(a) && set.has(b));
  const names = (gs.players || []).filter(Boolean).map((p) => norm(String(p.name || '')));
  const AXES = new Set(['seat P1', 'seat P2', 'top', 'victory', 'team']);
  // ALLOWED_DUPES = «Doppioni ammessi» of docs/UI-DESIGN.md §2
  const ALLOWED_DUPES = [
    // slot digit: engraving «03», well floor «3», key «[3]» (+ its code) in the column
    { rule: 'slot-key', test: (k) => /^\[?0?[1-7]\]? ?(PWR|SPD|HAX|DUR|BIQ|SKL|CAP)?$/.test(k) },
    // Reroll status chip in the seat (both players) vs the «Reroll [R]» command in the Scheda
    { rule: 'reroll', test: (k) => /^REROLL\b/.test(k) },
    // P1/P2 labels (or the players' names) vs the cells of the strip: the two axes of the same table
    { rule: 'p-labels', test: (k, set) => (/^(P1|P2)$/.test(k) || names.includes(k)) && [...set].every((r) => AXES.has(r)) },
    // aria-live announcements and .va-sr text: another channel (already excluded from `texts`)
    { rule: 'aria-live/.va-sr', test: () => false },
  ];
  const duplicates = [];
  const allowedDupes = [];
  for (const [text, s] of seen) {
    if (s.size < 2 || isMirror(s)) continue;
    const ok = ALLOWED_DUPES.find((a) => a.test(text, s));
    if (ok) allowedDupes.push({ text, panels: [...s], rule: ok.rule });
    else duplicates.push({ text, panels: [...s] });
  }

  /* interactive targets (pointer / touch) */
  const interactive = [];
  for (const el of document.querySelectorAll('#hud button, #hud input, #hud .va-stat.is-free, #hud [data-id]')) {
    if (effOpacity(el) < 0.03 || isSr(el)) continue;
    const r = el.getBoundingClientRect();
    if (!clip(r, clipOf(el.parentElement))) continue;
    interactive.push({ panel: panelOf(el), text: (el.textContent || el.getAttribute('aria-label') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 32), w: r1(r.width), h: r1(r.height) });
  }

  /* full-screen scrim (§8.4.11): α × opacity of the topmost element covering ≥ 85% of the screen */
  const scrimCands = [];
  const zOf = (el) => {
    for (let e = el; e && e !== hudRoot; e = e.parentElement) {
      const z = parseInt(cs(e).zIndex, 10);
      if (!Number.isNaN(z)) return z;
    }
    return 0;
  };
  const all = [hudRoot, ...hudRoot.querySelectorAll('*')];
  all.forEach((el, order) => {
    const r = el.getBoundingClientRect();
    if (r.width * r.height < 0.85 * W * H) return;
    const s = cs(el);
    if (s.display === 'none' || s.visibility === 'hidden') return;
    const op = effOpacity(el);
    if (op < 0.005) return;
    let a = col(s.backgroundColor)[3];
    if (s.backgroundImage && s.backgroundImage !== 'none')
      for (const m of s.backgroundImage.match(/rgba?\([^)]*\)|color\([^)]*\)|#[0-9a-f]{3,8}\b/gi) || []) a = Math.max(a, col(m)[3]);
    const val = a * op;
    if (val < 0.001) return;
    scrimCands.push({ el, val, z: zOf(el), order });
  });
  scrimCands.sort((p, q) => p.z - q.z || p.order - q.order);
  const top = scrimCands[scrimCands.length - 1] ?? null;
  const descr = (el) => [el.localName, ...[...el.classList].slice(0, 3)].join('.');
  const scrimFull = {
    value: top ? r4(top.val) : 0,
    max: scrimCands.length ? r4(Math.max(...scrimCands.map((c) => c.val))) : 0,
    total: r4(1 - scrimCands.reduce((p, c) => p * (1 - Math.min(1, c.val)), 1)),
    el: top ? descr(top.el) : null,
    count: scrimCands.length,
  };

  /* G0: the camera aspect against the viewport, after whatever resize preceded this measure */
  const expected = W / H;
  const e = cam.projectionMatrix.elements;
  const aspectCheck = {
    expected: r4(expected),
    actual: r4(cam.aspect),
    matrix: e[0] ? r4(e[5] / e[0]) : null,
    ok: Math.abs(cam.aspect - expected) / expected < opts.aspectTol,
  };

  /* fonts used by the HUD texts (unique faces) */
  const used = new Map();
  for (const t of texts) {
    const key = `${t.fontFamily}|${t.weight}|${t.fontStyle}`;
    const u = used.get(key) ?? { family: t.fontFamily, weight: t.weight, style: t.fontStyle, ok: t.fontOk, reason: t.fontReason, count: 0, sample: t.text.slice(0, 32), panels: [] };
    u.count++;
    if (t.panel && !u.panels.includes(t.panel)) u.panels.push(t.panel);
    used.set(key, u);
  }
  const uniqueLoaded = [];
  for (const f of loadedFaces) if (!uniqueLoaded.some((g) => g.family === f.family && g.weight === f.weight && g.style === f.style)) uniqueLoaded.push({ family: f.family, weight: f.weight, style: f.style });

  const net = document.querySelector('#hud .va-net');
  const teamEl = document.querySelector('#hud .va-team');

  return {
    vp: { w: W, h: H, s: getComputedStyle(document.documentElement).getPropertyValue('--va-s').trim() },
    phase: gs.phase,
    coverage: inkCells / (GW * GH),
    scrim: scrimCells / (GW * GH),
    scrimFull,
    panels: panelOut,
    overlaps,
    targetsSource: fromZones ? 'zones' : 'script',
    zones: zones
      ? { pose: zones.pose, phase: zones.phase, guard: zones.guard, topEnd: zones.topEnd, bot: zones.bot, botHard: zones.botHard, botSoft: zones.botSoft, targaH: zones.targaH, bandBH: zones.bandBH, laneL: zones.laneL, laneR: zones.laneR, samples: fromZones ? zones.samples.length : null }
      : null,
    zonesError,
    targets: targetHits,
    legacyTargets: legacyHits,
    table,
    projection,
    texts,
    srTexts,
    truncated,
    duplicates,
    allowedDupes,
    interactive,
    aspectCheck,
    fonts: { loaded: uniqueLoaded, used: [...used.values()] },
    netLine: net && effOpacity(net) > 0.03 ? { tone: net.getAttribute('data-tone'), side: net.getAttribute('data-side'), text: net.textContent.replace(/\s+/g, ' ').trim().slice(0, 80) } : null,
    teamOpen: !!teamEl && effOpacity(teamEl) > 0.03,
  };
}

/* ══════════════════════════════════════════════════════════════════════════
   Node side: contrast on the real render
   ══════════════════════════════════════════════════════════════════════════ */
const LIN = new Float64Array(256).map((_, i) => {
  const c = i / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const linF = (c) => {
  const x = Math.max(0, Math.min(255, c)) / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
};
async function contrastOn(bgBuf, texts) {
  const { data, info } = await sharp(bgBuf).raw().toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  for (const t of texts) {
    const a = t.color[3] * t.op;
    if (a < 0.05) {
      t.cr = null;
      continue;
    }
    const x0 = Math.max(0, Math.floor(t.rect.x));
    const y0 = Math.max(0, Math.floor(t.rect.y));
    const x1 = Math.min(width, Math.ceil(t.rect.x + t.rect.w));
    const y1 = Math.min(height, Math.ceil(t.rect.y + t.rect.h));
    if (x1 <= x0 || y1 <= y0) {
      t.cr = null;
      continue;
    }
    const step = Math.max(1, Math.floor(Math.sqrt(((x1 - x0) * (y1 - y0)) / 700)));
    const ratios = [];
    for (let y = y0; y < y1; y += step)
      for (let x = x0; x < x1; x += step) {
        const i = (y * width + x) * channels;
        const br = data[i];
        const bgc = data[i + 1];
        const bb = data[i + 2];
        const lb = 0.2126 * LIN[br] + 0.7152 * LIN[bgc] + 0.0722 * LIN[bb];
        const lf = 0.2126 * linF(a * t.color[0] + (1 - a) * br) + 0.7152 * linF(a * t.color[1] + (1 - a) * bgc) + 0.0722 * linF(a * t.color[2] + (1 - a) * bb);
        ratios.push((Math.max(lf, lb) + 0.05) / (Math.min(lf, lb) + 0.05));
      }
    ratios.sort((p, q) => p - q);
    const q = (f) => Math.round(ratios[Math.min(ratios.length - 1, Math.floor(f * ratios.length))] * 100) / 100;
    t.cr = { p10: q(0.1), p50: q(0.5), min: Math.round(ratios[0] * 100) / 100 };
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   In-page helpers: roster access on any build, audit hooks
   ══════════════════════════════════════════════════════════════════════════ */
/**
 * `window.__auditMods` = { ROSTER, getCharacter, computeTeamSynergy, MODIFIERS, source }: the /src modules on the
 * dev server; on a built preview (no /src) the bundle's own entries, harvested from a detached GameState that
 * deals decks for successive seeds (every entry is the live object the game uses).
 */
async function modsInPage(hint) {
  if (!window.__auditMods) {
    try {
      const R = await import('/src/data/roster.ts');
      const S = await import('/src/game/synergy.ts');
      const M = await import('/src/game/rules.ts');
      window.__auditMods = { source: 'src', ROSTER: R.ROSTER, getCharacter: R.getCharacter, computeTeamSynergy: S.computeTeamSynergy, MODIFIERS: M.MODIFIERS };
    } catch {
      const G = new window.__VA.director.gs.constructor();
      const byId = new Map();
      const mods = {};
      let stale = 0;
      for (let seed = 1; seed <= 6000 && stale < 400; seed++) {
        G.newMatch({ mode: 'pvp', seed });
        const n = byId.size;
        for (const c of [...G.deck.main, ...G.deck.spares]) if (!byId.has(c.id)) byId.set(c.id, c);
        if (!mods[G.modifier]) mods[G.modifier] = G.modifierDef;
        stale = byId.size === n ? stale + 1 : 0;
        if (hint && byId.size >= hint && Object.keys(mods).length >= 4) break;
      }
      const computeTeamSynergy = (t) => {
        const team = t.slice(0, 7);
        while (team.length < 7) team.push(null);
        G.modifier = 'standard';
        G.players[0].team = team;
        return G.synergy(0);
      };
      window.__auditMods = { source: 'bundle', ROSTER: [...byId.values()], getCharacter: (id) => byId.get(id), computeTeamSynergy, MODIFIERS: mods };
    }
  }
  return { source: window.__auditMods.source, count: window.__auditMods.ROSTER.length };
}
const ensureMods = (page) => page.evaluate(modsInPage, ROSTER_HINT);

/**
 * `window.__auditHooks`: wrappers the scripted captures and probes need, installed once per page.
 * - mut: mutation counts of #hud (the HUD registry `__VA_HUD_AUDIT.mutations` when ?audit is honoured, and an
 *   observer of ours in every build, with style-attribute writes apart);
 * - duelCount: duel digit box widths sampled on every tick (MutationObserver) and rAF (G13); armed, it freezes
 *   the game at the impact of the next decisive clash: a call placed 0.40 s into the clash timeline (the first one
 *   registered with vfx.registerSlowable after the count; fallback: count resolved + 0.62 s of global time);
 * - duelOutcome: armed, freezes 0.25 s after the outcome (the loser back at rest, the stamp landed);
 * - revealStart + rig.onPose (or rig.goTo on older builds): armed, freezes at 50% of the next reveal → idle move;
 * - director.slotKey: counted (touch run).
 * A freeze sets gsap.globalTimeline.timeScale(0) and `window.__auditFreeze = <state>`; the driver captures and
 * restores the time scale.
 */
function hooksInPage() {
  if (window.__auditHooks) return true;
  const VA = window.__VA;
  const g = VA.gsap;
  const hud = VA.hud;
  const d = VA.director;
  const rig = VA.sm.rig;
  const r3 = (x) => Math.round(x * 1000) / 1000;
  const H = {
    events: [],
    digits: [],
    digitRounds: 2,
    armDuel: false,
    armOutcome: false,
    armIdleOnReveal: false,
    armIdle: false,
    // impact: 0.40 s into the clash timeline (contact call at 0.37); without a hookable timeline, duelCount
    // resolved + 0.22 s pause + 0.40 s of global time
    impactAt: 0.4,
    impactDelay: 0.62,
    outcomeDelay: 0.25,
    armClash: null,
    slotKeyCalls: 0,
    slotKeyArgs: [],
    lastMeta: null,
    errors: [],
  };
  window.__auditHooks = H;
  const freeze = (name, meta) => {
    g.globalTimeline.timeScale(0);
    H.lastMeta = { name, gsapTime: r3(g.globalTimeline.time()), at: Math.round(performance.now()), ...meta };
    H.events.push(H.lastMeta);
    window.__auditFreeze = name;
  };

  /* mutation counters */
  const hudEl = document.getElementById('hud');
  const own = { childList: 0, attributes: 0, style: 0, characterData: 0 };
  const take = (rs) => {
    for (const r of rs) {
      own[r.type]++;
      if (r.type === 'attributes' && r.attributeName === 'style') own.style++;
    }
  };
  const mo = new MutationObserver(take);
  if (hudEl) mo.observe(hudEl, { subtree: true, childList: true, attributes: true, characterData: true });
  const reg = () => (window.__VA_HUD_AUDIT && window.__VA_HUD_AUDIT.mutations) || null;
  H.mut = {
    reset() {
      mo.takeRecords();
      for (const k of Object.keys(own)) own[k] = 0;
      const r = reg();
      if (r && typeof r.reset === 'function') r.reset();
    },
    read() {
      take(mo.takeRecords());
      const r = reg();
      return { registry: r && typeof r.read === 'function' ? r.read() : null, observer: { ...own } };
    },
  };

  /* the clash timeline is the first choreography registered as slowable once the duel count has resolved: the
     impact freeze is placed on that timeline itself (hit-stop slows it, and a software-rendered frame is
     compressed by GSAP's lag smoothing, so global time is not its time) */
  const vfx = VA.vfx;
  const slowableHook = !!(vfx && typeof vfx.registerSlowable === 'function');
  if (slowableHook) {
    const reg0 = vfx.registerSlowable;
    vfx.registerSlowable = function (anim, ...rest) {
      const ret = reg0.call(this, anim, ...rest);
      try {
        if (H.armClash && anim && typeof anim.call === 'function') {
          const meta = H.armClash;
          H.armClash = null;
          anim.call(() => freeze('showdown-impact', { ...meta, via: 'clash timeline', at: H.impactAt }), [], H.impactAt);
        }
      } catch (e) {
        H.errors.push(`registerSlowable: ${e && e.message}`);
      }
      return ret;
    };
  }

  /* duel: digit widths (G13) and the scripted impact / recoil captures */
  const numBoxes = () =>
    [...document.querySelectorAll('#hud .va-duel')].slice(0, 2).map((el) => el.querySelector('.va-num3, .va-num4') || el.querySelector('[data-num]'));
  if (typeof hud.duelCount === 'function') {
    const orig = hud.duelCount;
    hud.duelCount = function (...a) {
      const ret = orig.apply(this, a);
      try {
        const round = a[0] && typeof a[0].index === 'number' ? a[0].index : null;
        const winner = a[0] && 'winner' in a[0] ? a[0].winner : null;
        if (H.digits.length < H.digitRounds) {
          const rec = { round, selector: null, samples: 0, sides: [] };
          H.digits.push(rec);
          const sample = () => {
            numBoxes().forEach((el, i) => {
              if (!el) return;
              const w = el.getBoundingClientRect().width;
              if (!(w > 0)) return;
              rec.selector = el.matches('.va-num3, .va-num4') ? '.va-num3/.va-num4 box' : '[data-num]';
              const s = rec.sides[i] || (rec.sides[i] = { min: Infinity, max: -Infinity, n: 0, texts: [] });
              s.min = Math.min(s.min, w);
              s.max = Math.max(s.max, w);
              s.n++;
              const t = el.textContent.trim();
              if (s.texts[s.texts.length - 1] !== t && s.texts.length < 60) s.texts.push(t);
            });
            rec.samples++;
          };
          const mo2 = new MutationObserver(sample);
          for (const el of numBoxes()) if (el) mo2.observe(el, { subtree: true, childList: true, characterData: true });
          let on = true;
          const tick = () => {
            if (!on) return;
            sample();
            requestAnimationFrame(tick);
          };
          requestAnimationFrame(tick);
          const stop = () => {
            on = false;
            sample();
            mo2.disconnect();
          };
          Promise.resolve(ret).then(stop, stop);
        }
        // a tied round has no clash: the arm waits for the next decisive one
        if (H.armDuel && winner !== null) {
          H.armDuel = false;
          H.armOutcome = true;
          Promise.resolve(ret).then(() => {
            if (slowableHook) H.armClash = { round, winner };
            else
              g.delayedCall(H.impactDelay, () => {
                freeze('showdown-impact', { round, winner, via: 'delay' });
              });
          });
        }
      } catch (e) {
        H.errors.push(`duelCount: ${e && e.message}`);
      }
      return ret;
    };
  }
  if (typeof hud.duelOutcome === 'function') {
    const orig = hud.duelOutcome;
    hud.duelOutcome = function (...a) {
      const ret = orig.apply(this, a);
      try {
        if (H.armClash) {
          H.errors.push(`no clash timeline in round ${H.armClash.round}: impact not captured`);
          H.armClash = null;
        }
        if (H.armOutcome) {
          H.armOutcome = false;
          const round = a[0] && typeof a[0].index === 'number' ? a[0].index : null;
          const winner = a[0] && 'winner' in a[0] ? a[0].winner : null;
          g.delayedCall(H.outcomeDelay, () => {
            freeze('showdown-recoil', { round, winner });
          });
        }
      } catch (e) {
        H.errors.push(`duelOutcome: ${e && e.message}`);
      }
      return ret;
    };
  }

  /* reveal → idle at 50% of the arrival move (a named-pose move: custom cinematic poses do not count) */
  if (typeof hud.revealStart === 'function') {
    const orig = hud.revealStart;
    hud.revealStart = function (...a) {
      if (H.armIdleOnReveal) {
        H.armIdleOnReveal = false;
        H.armIdle = true;
      }
      return orig.apply(this, a);
    };
  }
  // a custom CameraPose leaves rig.current on the previous named pose: only moves through goTo(<name>) count.
  // A build that calls a goTo captured before this wrapper never sets the flag: then every pose event counts.
  let namedMove = false;
  let goToSeen = false;
  const armIdle = (pose, duration) => {
    if (!H.armIdle || pose !== 'idle' || !(duration > 0)) return;
    H.armIdle = false;
    g.delayedCall(duration * 0.5, () => {
      freeze('reveal-idle-mid', { duration: r3(duration), via: H.poseVia });
    });
  };
  const goTo = rig.goTo;
  H.poseVia = typeof rig.onPose === 'function' ? 'onPose' : 'goTo';
  rig.goTo = function (pose, o = {}) {
    namedMove = typeof pose === 'string';
    goToSeen = true;
    const ret = goTo.call(this, pose, o);
    namedMove = false;
    if (H.poseVia === 'goTo' && typeof pose === 'string') armIdle(pose, o.duration ?? 1.2);
    return ret;
  };
  if (H.poseVia === 'onPose')
    rig.onPose((pose, duration) => {
      if (namedMove || !goToSeen) armIdle(pose, duration);
    });

  /* director.slotKey (touch: a tap on a taken column must not reach it) */
  if (typeof d.slotKey === 'function') {
    const sk = d.slotKey;
    d.slotKey = function (...a) {
      H.slotKeyCalls++;
      H.slotKeyArgs.push(a[0]);
      return sk.apply(this, a);
    };
  }

  /* what this build exposes to the audit */
  const A = window.__VA_HUD_AUDIT || null;
  H.api = {
    audit: new URLSearchParams(location.search).has('audit'),
    registry: !!A,
    zones: typeof hud.zones === 'function' || !!(A && typeof A.zones === 'function'),
    mutations: !!(A && A.mutations),
    gsapProbe: !!(A && typeof A.gsapTweens === 'function'),
    galleryProbe: typeof hud.galleryProbe === 'function',
    onPose: typeof rig.onPose === 'function',
    attach: typeof hud.attach === 'function',
    update: typeof hud.update === 'function',
  };
  return true;
}
const installHooks = (page) => page.evaluate(hooksInPage);

const aspectNow = (page) =>
  page.evaluate((tol) => {
    const cam = window.__VA.sm.rig.camera;
    const expected = innerWidth / innerHeight;
    const r4 = (x) => Math.round(x * 10000) / 10000;
    return { w: innerWidth, h: innerHeight, expected: r4(expected), actual: r4(cam.aspect), ok: Math.abs(cam.aspect - expected) / expected < tol };
  }, GATE.aspectTol);

/* ══════════════════════════════════════════════════════════════════════════
   Capture machinery
   ══════════════════════════════════════════════════════════════════════════ */
const HIDE_TEXT = `#hud *, #hud *::placeholder { color: transparent !important; -webkit-text-fill-color: transparent !important; caret-color: transparent !important; }`;
const frames = (page, n = 2) =>
  page.evaluate(
    (k) =>
      new Promise((res) => {
        let i = 0;
        const f = () => (++i >= k ? res() : requestAnimationFrame(f));
        requestAnimationFrame(f);
      }),
    n,
  );

async function runAxe(page) {
  if (!axePath) return null;
  const has = await page.evaluate(() => typeof window.axe !== 'undefined');
  if (!has) await page.addScriptTag({ path: axePath });
  return page.evaluate(async () => {
    const r = await window.axe.run(document.getElementById('hud'), { resultTypes: ['violations', 'incomplete'] });
    const map = (v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 4).map((n) => n.target.join(' ')) });
    return { violations: r.violations.map(map), incomplete: r.incomplete.map(map) };
  });
}

async function keyboardProbe(page, presses = 10) {
  await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
  const out = [];
  for (let i = 0; i < presses; i++) {
    await page.keyboard.press('Tab');
    out.push(
      await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return { tag: 'BODY' };
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        const ring = (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== 'none');
        let op = 1;
        for (let e = el; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
        return {
          tag: el.tagName,
          text: (el.textContent || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').replace(/\s+/g, ' ').trim().slice(0, 40),
          focusVisible: el.matches(':focus-visible'),
          ring,
          visible: op > 0.05 && r.width > 0 && r.bottom > 0 && r.top < innerHeight,
        };
      }),
    );
  }
  await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
  return out;
}

async function cvdShots(page, dir, name) {
  const cdp = await page.context().newCDPSession(page);
  const types = ['protanopia', 'deuteranopia', 'tritanopia', 'achromatopsia'];
  const files = [];
  for (const type of types) {
    await cdp.send('Emulation.setEmulatedVisionDeficiency', { type });
    await frames(page, 2);
    const f = path.join(dir, `${name}~${type}.png`);
    await page.screenshot({ path: f });
    files.push(f);
  }
  await cdp.send('Emulation.setEmulatedVisionDeficiency', { type: 'none' });
  await cdp.detach();
  return files;
}

const pct = (f) => Math.round(f * 1000) / 10;
function summarise(m, opts = {}) {
  const texts = m.texts;
  const below = texts.filter((t) => t.below);
  const lowCr = texts.filter((t) => t.cr && t.cr.p10 < 4.5);
  const byCls = (c) => m.targets.filter((t) => t.cls === c);
  const p0 = byCls('p0');
  const p1 = byCls('p1');
  const soft = byCls('soft');
  const maxFrac = (a) => (a.length ? pct(Math.max(...a.map((t) => t.frac))) : null);
  const deltas = m.targets.map((t) => t.zoneDelta).filter((x) => typeof x === 'number');
  const tableCovered = pct(m.table.frac);
  const gated = opts.targets === 'place' || opts.targets === 'swap';
  const minBy = (k) => {
    const a = texts.filter((t) => t.rule === k);
    return a.length ? Math.min(...a.map((t) => t.px)) : null;
  };
  const fontIssues = m.fonts.used.filter((f) => !f.ok);
  return {
    vp: m.vp,
    phase: m.phase,
    coverage: pct(m.coverage),
    scrim: pct(m.scrim),
    // full-screen scrim (pause, notices): α × opacity of the topmost one; gate ≤ 0.4
    scrimFull: m.scrimFull.value,
    scrimFullMax: m.scrimFull.max,
    scrimFullTotal: m.scrimFull.total,
    scrimFullEl: m.scrimFull.el,
    scrimFullOk: m.scrimFull.value <= GATE.scrimFull,
    tableCovered,
    tableBy: m.table.by,
    // tableCovered is a gate in placement and swap states (≤ 10%, §9); null elsewhere
    tableGate: gated ? { limit: GATE.tableCovered, value: tableCovered, ok: tableCovered <= GATE.tableCovered } : null,
    targetsSource: m.targetsSource,
    zones: m.zones,
    zonesError: m.zonesError,
    targets: m.targets.map((t) => ({ id: t.id, cls: t.cls, frac: pct(t.frac), px: t.px, hitPx: t.hitPx, rectHitPx: t.rectHitPx, by: t.by, onScreen: t.onScreen, bbox: t.bbox, zoneDelta: t.zoneDelta })),
    // P0 only (with the script's geometry every active target is P0)
    targetMax: maxFrac(p0),
    p0HitPx: p0.reduce((a, t) => a + t.hitPx, 0),
    p0Hits: p0.filter((t) => t.hitPx > 0).map((t) => ({ id: t.id, hitPx: t.hitPx, frac: pct(t.frac), by: t.by })),
    p1Max: maxFrac(p1),
    p1Over: p1.filter((t) => t.frac > GATE.p1Frac).map((t) => ({ id: t.id, frac: pct(t.frac), by: t.by })),
    softMax: maxFrac(soft),
    zoneDeltaMax: deltas.length ? Math.max(...deltas) : null,
    zoneGuard: m.zones ? m.zones.guard : null,
    zoneOk: deltas.length && m.zones ? Math.max(...deltas) <= m.zones.guard : null,
    legacyTargetMax: m.legacyTargets.length ? pct(Math.max(...m.legacyTargets.map((t) => t.frac))) : null,
    overlaps: m.overlaps,
    panels: m.panels,
    textCount: texts.length,
    srTexts: m.srTexts,
    minPx: texts.length ? Math.min(...texts.map((t) => t.px)) : null,
    minPxByRule: { label: minBy('label'), reading: minBy('reading'), sentence: minBy('sentence') },
    below: below.map((t) => ({ panel: t.panel, text: t.text, px: t.px, min: t.min, kind: t.kind, rule: t.rule })),
    lowContrast: lowCr.map((t) => ({ panel: t.panel, text: t.text, p10: t.cr.p10, p50: t.cr.p50, px: t.px, color: t.color.map((x) => Math.round(x * 100) / 100), op: t.op })),
    minContrast: texts.some((t) => t.cr) ? Math.min(...texts.filter((t) => t.cr).map((t) => t.cr.p10)) : null,
    truncated: m.truncated,
    clippedTexts: texts.filter((t) => t.clipped).map((t) => ({ panel: t.panel, text: t.text })),
    multiline: texts.filter((t) => t.lines >= 3).map((t) => ({ panel: t.panel, text: t.text, lines: t.lines })),
    duplicates: m.duplicates,
    allowedDupes: m.allowedDupes,
    interactive: m.interactive,
    smallTargets: m.interactive.filter((x) => Math.min(x.w, x.h) < 24),
    touchTargets: m.interactive.filter((x) => Math.min(x.w, x.h) < 44),
    aspectCheck: m.aspectCheck,
    fontsUsed: m.fonts.used,
    fontIssues,
    netLine: m.netLine,
    teamOpen: m.teamOpen,
    projection: m.projection,
    allTexts: texts.map((t) => ({ panel: t.panel, text: t.text, px: t.px, kind: t.kind, rule: t.rule, cr: t.cr && t.cr.p10, font: `${t.fontFamily} ${t.weight}${t.fontStyle !== 'normal' ? ` ${t.fontStyle}` : ''}` })),
  };
}

function makeCapture(page, ctx) {
  return async function capture(name, opts = {}) {
    if (onlyStates && !onlyStates.includes(name)) return;
    const t0 = Date.now();
    await page.evaluate(() => {
      window.__VA.gsap.globalTimeline.timeScale(0);
    });
    await page.waitForTimeout(560); // CSS fades (420 ms) settle in real time
    const entry = { run: ctx.run, state: name, decision: !!opts.decision, targets: opts.targets ?? null, scripted: opts.scripted ?? null, meta: opts.meta ?? null, vps: {} };
    for (const [k, vp] of VPS.entries()) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await frames(page, 3);
      await page.waitForTimeout(120);
      if (opts.prep) {
        const r = await page.evaluate(opts.prep);
        if (r !== undefined && r !== null) entry.prep = r;
        await page.waitForTimeout(330);
      }
      const m = await page.evaluate(measureInPage, { targets: opts.targets ?? null, duelIndex: opts.duelIndex ?? null, player: opts.player ?? null, aspectTol: GATE.aspectTol });
      const file = path.join(ctx.shotDir, `${name}@${vp.id}.png`);
      await page.screenshot({ path: file });
      await page.evaluate((css) => {
        const s = document.createElement('style');
        s.id = '__audit_hide';
        s.textContent = css;
        document.head.appendChild(s);
      }, HIDE_TEXT);
      await frames(page, 1);
      const bg = await page.screenshot();
      await page.evaluate(() => document.getElementById('__audit_hide')?.remove());
      await contrastOn(bg, m.texts);
      const sum = summarise(m, opts);
      sum.file = path.relative(ctx.outDir, file);
      if (k === 0) {
        sum.fontsLoaded = m.fonts.loaded;
        sum.axe = await runAxe(page);
        if (opts.keyboard) sum.keyboard = await keyboardProbe(page);
        if (opts.cvd) sum.cvd = (await cvdShots(page, ctx.shotDir, `${name}@${vp.id}`)).map((f) => path.relative(ctx.outDir, f));
      }
      entry.vps[vp.id] = sum;
    }
    await page.setViewportSize({ width: VPS[0].width, height: VPS[0].height });
    await frames(page, 2);
    await page.evaluate((s) => {
      window.__auditFreeze = null;
      window.__VA.gsap.globalTimeline.timeScale(s);
    }, ctx.speed);
    ctx.results.push(entry);
    log(`  ✓ ${ctx.run}/${name} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    return entry;
  };
}

/* long tasks of the whole page life (gallery probe, perf) */
const LONGTASK_INIT = () => {
  window.__longTasks = [];
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) window.__longTasks.push({ start: Math.round(e.startTime), ms: Math.round(e.duration) });
    }).observe({ type: 'longtask', buffered: true });
  } catch {
    /* no long-task timing */
  }
};

/**
 * Open the game. `o.audit` (default true) adds `&audit`; `o.viewport`, `o.page` (newPage options: hasTouch,
 * reducedMotion…) and `o.init` (an init script) shape the page.
 */
async function openGame(browser, ctx, query = '', o = {}) {
  const page = await browser.newPage({ viewport: o.viewport ?? { width: VPS[0].width, height: VPS[0].height }, deviceScaleFactor: 1, ...(o.page ?? {}) });
  page.on('pageerror', (e) => ctx.errors.push(`pageerror: ${e.message}`));
  if (o.init) await page.addInitScript(o.init);
  const audit = o.audit === false ? '' : '&audit';
  await page.goto(`${base}/?webgl&q=high${audit}${query}`, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => window.__GAME && window.__GAME.ready, null, { timeout: 180000 });
  await page.waitForFunction(() => !!window.__VA, null, { timeout: 30000 });
  return page;
}

const status = (page) =>
  page.evaluate(() => {
    const d = window.__VA.director;
    const gs = d.gs;
    const q = (s) => !!document.querySelector(s);
    const duelName = document.querySelector('.va-duel:not(.va-hidden) .va-duel__name');
    const stamp = document.querySelector('.va-stamp');
    return {
      phase: gs.phase,
      draw: gs.drawIndex,
      input: d.input.kind,
      player: d.input.player ?? null,
      picks: d.input.picks ? d.input.picks.length : 0,
      rounds: gs.rounds.length,
      roundName: gs.rounds.length ? gs.rounds[gs.rounds.length - 1].characters[0].name : null,
      duelName: duelName ? duelName.textContent : null,
      stamp: stamp ? stamp.textContent : null,
      modal: q('.va-modal:not(.va-hidden) .va-card'),
      banner: q('.va-banner:not(.va-hidden)'),
      mythic: q('.va-mythic:not(.va-hidden)'),
      victory: q('.va-victory:not(.va-hidden) [data-rematch]'),
      entrance: !!window.__VA.entrance.active,
      swapTurn: gs.swapTurn,
      errors: window.__GAME.errors.length,
      freeze: window.__auditFreeze ?? null,
    };
  });

/* a decision is taken on the settled shot: the camera move done, the turn banner gone */
const settle = (page, banner = true) =>
  page
    .waitForFunction(
      (b) => {
        const r = window.__VA.sm.rig;
        return (!r.tween || !r.tween.isActive()) && !(b && document.querySelector('.va-banner:not(.va-hidden)'));
      },
      banner,
      { timeout: 9000, polling: 100 },
    )
    .then(() => page.waitForTimeout(480))
    .catch(() => {});

/* worst-case content, picked from the real roster */
async function worstContent(page) {
  await ensureMods(page);
  return page.evaluate(() => {
    const A = window.__auditMods;
    const ROSTER = A.ROSTER;
    const longest = (f) => ROSTER.slice().sort((a, b) => f(b) - f(a))[0];
    const longName = longest((c) => c.name.length);
    const longSeries = longest((c) => c.series.length);
    const myth = ROSTER.filter((c) => c.rarity === 'mythic' && c.vfx.mythicCinematicId).sort((a, b) => b.name.length - a.name.length)[0];
    const team = [myth];
    for (const c of [longName, longSeries]) if (!team.includes(c)) team.push(c);
    while (team.length < 7) {
      let best = null;
      let bestScore = -1;
      for (const c of ROSTER) {
        if (team.includes(c)) continue;
        const syn = A.computeTeamSynergy([...team, c]);
        const longLabel = Math.max(0, ...syn.links.map((l) => l.label.length));
        const score = syn.links.length * 10000 + longLabel * 100 + c.name.length;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      team.push(best);
    }
    const syn = A.computeTeamSynergy(team);
    const mods = Object.values(A.MODIFIERS).sort((a, b) => b.blurb.length - a.blurb.length);
    return {
      source: A.source,
      team: team.map((c) => c.id),
      names: team.map((c) => `${c.name} · ${c.series} (${c.rarity})`),
      links: syn.links.map((l) => l.label),
      modifier: mods[0].id,
      longName: longName.id,
      longSeries: longSeries.id,
    };
  });
}

async function normalContent(page) {
  await ensureMods(page);
  return page.evaluate(() => {
    const R = window.__auditMods.ROSTER;
    const myth = R.find((c) => c.rarity === 'mythic' && c.id.includes('gojo')) ?? R.find((c) => c.rarity === 'mythic' && c.vfx.mythicCinematicId);
    return { first: myth.id };
  });
}

/* G11: two `update(gs)` calls without changes — the second must add 0 childList mutations */
const idleUpdateProbe = (page) =>
  page.evaluate(() => {
    const VA = window.__VA;
    const H = window.__auditHooks;
    if (!H || typeof VA.hud.update !== 'function') return null;
    VA.hud.update(VA.director.gs);
    H.mut.reset();
    VA.hud.update(VA.director.gs);
    const r = H.mut.read();
    return { ...r, ok: r.observer.childList === 0 && (!r.registry || r.registry.childList === 0) };
  });

/* ── a local pvp match, captured at every phase ── */
async function localMatch(page, ctx, cfg) {
  const capture = makeCapture(page, ctx);
  await ensureMods(page);
  await installHooks(page);
  ctx.probes.api = await page.evaluate(() => window.__auditHooks.api);
  await page.evaluate((c) => {
    const VA = window.__VA;
    const d = VA.director;
    const gs = d.gs;
    const A = window.__auditMods;
    const orig = gs.newMatch;
    gs.newMatch = function (o) {
      gs.newMatch = orig;
      orig.call(gs, { ...o, names: c.names ?? o.names, modifier: c.modifier ?? o.modifier });
      c.deck.forEach((id, i) => {
        const ch = id ? A.getCharacter(id) : null;
        if (ch) gs.deck.main[i] = ch;
      });
    };
    void d.startMatch('pvp', { seed: c.seed });
    d.autoSkipEntrances = !c.mythicFirst;
  }, cfg);
  // G0: the camera aspect right after gallery → match, before any capture resizes the viewport; then a resize
  await page.waitForFunction(() => window.__VA.director.gs.phase !== 'TITLE', null, { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(300);
  ctx.probes.aspect.push({ when: 'gallery→match', ...(await aspectNow(page)) });
  const alt = VPS[0].width === 1366 ? { width: 1280, height: 720 } : { width: 1366, height: 768 };
  for (const vp of [alt, { width: VPS[0].width, height: VPS[0].height }]) {
    await page.setViewportSize(vp);
    await frames(page, 3);
    await page.waitForTimeout(150);
    ctx.probes.aspect.push({ when: `resize ${vp.width}x${vp.height}`, ...(await aspectNow(page)) });
  }
  ctx.speed = 1;
  const done = new Set();
  // a capture freezes the game for minutes: the stuck clock restarts after each one
  let lastChange = Date.now();
  let captureMs = 0; // the match timeout counts play time only
  const once = async (key, fn) => {
    if (done.has(key)) return false;
    done.add(key);
    const c0 = Date.now();
    await fn();
    captureMs += Date.now() - c0;
    lastChange = Date.now();
    return true;
  };
  const pick = (plan) =>
    page.evaluate((pl) => {
      const d = window.__VA.director;
      const gs = d.gs;
      const p = d.input.player;
      const free = gs.freeSlots(p);
      if (pl) {
        const s = pl[7 - free.length];
        if (free.includes(s)) return s;
      }
      const c = gs.current;
      const keys = ['pwr', 'spd', 'hax', 'dur', 'biq', 'skl', 'cap'];
      return free.slice().sort((a, b) => c.stats[keys[b]] - c.stats[keys[a]])[0];
    }, plan);
  const t0 = Date.now();
  let lastKey = '';
  lastChange = Date.now();
  for (;;) {
    const st = await status(page);
    const key = `${st.phase}:${st.draw}:${st.input}:${st.rounds}:${st.picks}:${st.swapTurn}`;
    if (key !== lastKey) {
      lastKey = key;
      lastChange = Date.now();
    }
    if (Date.now() - lastChange > (st.phase === 'VICTORY' || st.phase === 'SHOWDOWN' || st.phase === 'SUDDEN_DEATH' ? 300000 : 120000)) throw new Error(`stuck at ${key}`);
    if (Date.now() - t0 - captureMs > 1500000) throw new Error('match timeout');

    // scripted captures first: the hooks froze the game at a precise instant (§8.4.10)
    if (st.freeze) {
      const name = st.freeze;
      const meta = await page.evaluate(() => window.__auditHooks.lastMeta);
      if (name === 'reveal-idle-mid') await once(name, () => capture(name, { targets: 'place', scripted: 'reveal → idle, 50% of the arrival move', meta }));
      else if (name === 'showdown-impact') await once(name, () => capture(name, { targets: 'duel', duelIndex: meta?.round ?? 0, scripted: 'impact of the clash (0.40 s into the clash timeline)', meta }));
      else if (name === 'showdown-recoil') await once(name, () => capture(name, { targets: 'duel', duelIndex: meta?.round ?? 0, scripted: 'after the recoil (duelOutcome + 0.25 s)', meta }));
      // capture() resumes the clock; a state left out by --only (or already taken) is resumed here
      await page.evaluate((s) => {
        window.__auditFreeze = null;
        window.__VA.gsap.globalTimeline.timeScale(s);
      }, ctx.speed);
      lastChange = Date.now();
      continue;
    }

    if (st.phase === 'MODIFIER' && st.modal) {
      if (await once('modifier', () => capture('modifier', { targets: 'stage' }))) await page.click('.va-modal');
    } else if ((st.phase === 'DRAFT_REVEAL' || st.phase === 'DRAFT_DRAW') && st.banner && !done.has('turn-banner')) {
      await once('turn-banner', () => capture('turn-banner', { targets: 'stage' }));
    } else if (st.mythic && st.entrance && cfg.mythicFirst && !done.has('mythic')) {
      await once('mythic', () => capture('mythic', { targets: 'stage' }));
      await page.evaluate(() => {
        window.__VA.director.autoSkipEntrances = true;
        window.__VA.entrance.active?.skip();
      });
      ctx.speed = 2;
      await page.evaluate((s) => {
        window.__VA.gsap.globalTimeline.timeScale(s);
      }, ctx.speed);
    } else if (st.input === 'place') {
      if ([0, 1, 2, 10, 11, 12].includes(st.draw) && !done.has(`settled-${st.draw}`)) {
        done.add(`settled-${st.draw}`);
        await settle(page);
        continue;
      }
      if (st.draw === 0) {
        await once('dossier-p1-early', () => capture('dossier-p1-early', { targets: 'place', decision: true, keyboard: true, cvd: cfg.cvd }));
        await once('dossier-hover', async () => {
          await page.evaluate(() => window.__VA.director.hoverFromHud(2));
          await capture('dossier-hover', { targets: 'place', decision: true });
          await page.evaluate(() => window.__VA.director.hoverFromHud(null));
        });
      } else if (st.draw === 1) await once('dossier-p2-early', () => capture('dossier-p2-early', { targets: 'place', decision: true }));
      else if (st.draw === 2 && !done.has('quit')) {
        await page.keyboard.press('Escape');
        await page.waitForSelector('.va-modal:not(.va-hidden) [data-no]');
        await once('quit', () => capture('quit', { targets: 'place', keyboard: true }));
        await page.keyboard.press('Escape');
        await page.waitForTimeout(500);
      } else if (st.draw === 10)
        await once('dossier-late', () =>
          capture('dossier-late', {
            targets: 'place',
            decision: true,
            // a synergy toast is part of the real late-draft picture (toasts live 2.6 s: refreshed per viewport)
            prep: () => {
              const VA = window.__VA;
              const gs = VA.director.gs;
              VA.hud.synergyFormed(gs.turn, gs.synergy(gs.turn).links.slice(-2));
            },
          }),
        );
      else if (st.draw === 11) await once('dossier-p2-late', () => capture('dossier-p2-late', { targets: 'place', decision: true }));
      else if (st.draw === 12 && cfg.teamOpen && !done.has('team-open'))
        // Squadra · S opened during a decision (§3.6.4, G5 «team-open ≤ 18%»)
        await once('team-open', async () => {
          await page.keyboard.press('s');
          await page.waitForTimeout(600);
          await capture('team-open', { targets: 'place', decision: true, keyboard: true });
          const open = await page.evaluate(() => {
            const t = document.querySelector('#hud .va-team');
            return !!t && !t.classList.contains('va-hidden') && getComputedStyle(t).visibility !== 'hidden' && parseFloat(getComputedStyle(t).opacity) > 0.05;
          });
          ctx.probes.teamSheet = { opened: open };
          if (open) await page.keyboard.press('s');
          await page.waitForTimeout(400);
        });
      else if (st.draw === 5 && cfg.scripted && !done.has('mutations')) {
        // G11: an idle update() adds no childList; the mutations of one placement cycle and of one decision
        await once('mutations', async () => {
          ctx.probes.idleUpdate = await idleUpdateProbe(page);
        });
        const slot = await pick(cfg.plan);
        await page.evaluate(() => window.__auditHooks.mut.reset());
        await page.keyboard.press(String(slot + 1));
        await page
          .waitForFunction(() => {
            const d = window.__VA.director;
            return d.input.kind === 'place' && d.gs.drawIndex === 6;
          }, null, { timeout: 120000, polling: 50 })
          .catch(() => {});
        const cycle = await page.evaluate(() => window.__auditHooks.mut.read());
        await page.evaluate(() => window.__auditHooks.mut.reset());
        await settle(page);
        await page.waitForTimeout(700);
        const open = await page.evaluate(() => window.__auditHooks.mut.read());
        ctx.probes.mutations = {
          note: 'cycle = from the placement key of draw 5 to the decision of draw 6 opening; decision = from that opening to the settled Scheda + 700 ms',
          cycle,
          decision: open,
          limit: 40,
        };
        lastChange = Date.now();
        continue;
      }
      // reveal → idle at 50%: armed before the placement of draw 3, it fires on the reveal of draw 4
      if (st.draw === 3 && cfg.scripted && !done.has('arm-idle')) {
        done.add('arm-idle');
        await page.evaluate(() => {
          window.__auditHooks.armIdleOnReveal = true;
        });
      }
      const slot = await pick(cfg.plan);
      await page.keyboard.press(String(slot + 1));
      await page.waitForTimeout(150);
    } else if (st.input === 'swap') {
      if (!done.has('swap')) {
        await settle(page);
        await once('swap', () => capture('swap', { targets: 'swap', decision: true, keyboard: true }));
        await page.keyboard.press('1');
        await page.keyboard.press('3');
        await page.waitForTimeout(250);
        await once('swap-picks', () => capture('swap-picks', { targets: 'swap', decision: true }));
        // mirrored teams must stay mirrored (every category tied → sudden death): pass instead of swapping
        await page.keyboard.press(cfg.mirror ? 'p' : 'Enter');
      } else await page.keyboard.press('p');
      await page.waitForTimeout(300);
      ctx.speed = 1.2;
    } else if (st.phase === 'SHOWDOWN' && st.rounds === 2 && st.stamp && st.duelName && st.duelName === st.roundName && !done.has('showdown')) {
      await once('showdown', () => capture('showdown', { targets: 'duel', duelIndex: 1, cvd: cfg.cvd }));
      // scripted: the next clash is captured at the impact and after the recoil
      if (cfg.scripted)
        await page.evaluate(() => {
          window.__auditHooks.armDuel = true;
        });
      // the rest of the showdown is not measured: hurry (a mirrored match still needs its sudden-death stamp)
      ctx.speed = cfg.mirror ? 1.6 : cfg.scripted ? 1.5 : 3;
      await page.evaluate((sp) => {
        window.__VA.gsap.globalTimeline.timeScale(sp);
      }, ctx.speed);
    } else if ((st.phase === 'SUDDEN_DEATH' || st.phase === 'VICTORY') && st.stamp && /DECIDE|MONETA/.test(st.stamp) && !done.has('sudden')) {
      // GameState resolves the sudden death at once (phase → VICTORY) while the captains' duel still plays
      await once('sudden', () => capture('sudden', { targets: 'duel', duelIndex: 6 }));
      ctx.speed = 3;
      await page.evaluate((sp) => {
        window.__VA.gsap.globalTimeline.timeScale(sp);
      }, ctx.speed);
    } else if (st.phase === 'VICTORY' && st.victory) {
      ctx.speed = 1;
      await page.evaluate(() => {
        window.__VA.gsap.globalTimeline.timeScale(1);
      });
      await settle(page, false);
      await page.waitForTimeout(400);
      await capture('victory', { decision: true, keyboard: true, cvd: cfg.cvd });
      break;
    }
    await page.waitForTimeout(90);
  }
  // G13 + the hook log
  const hooks = await page.evaluate(() => {
    const H = window.__auditHooks;
    const fin = (x) => (Number.isFinite(x) ? Math.round(x * 100) / 100 : null);
    return {
      digits: H.digits.map((r) => ({
        round: r.round,
        selector: r.selector,
        samples: r.samples,
        sides: r.sides.map((s) => (s ? { min: fin(s.min), max: fin(s.max), spread: fin(s.max - s.min), n: s.n, texts: s.texts.slice(0, 12) } : null)),
      })),
      events: H.events,
      errors: H.errors,
    };
  });
  ctx.probes.duelDigits = hooks.digits.map((r) => ({ ...r, ok: r.sides.length ? r.sides.every((s) => !s || s.spread <= GATE.digitsTol) : null }));
  ctx.probes.hookEvents = hooks.events;
  if (hooks.errors.length) ctx.errors.push(...hooks.errors.map((e) => `${ctx.run}: hook ${e}`));
  return [...done];
}

async function titleAndGallery(page, ctx, cfg) {
  const capture = makeCapture(page, ctx);
  await page.waitForTimeout(2600);
  await capture('title', { targets: 'stage', keyboard: true });
  await page.click('[data-online]');
  await page.waitForTimeout(700);
  if (cfg.lobbyName) await page.fill('[data-name]', cfg.lobbyName);
  await capture('lobby-form', { keyboard: true });
  await page.click('[data-back]');
  await page.waitForTimeout(600);
  await page.click('[data-gallery]');
  await page.waitForTimeout(2200);
  if (cfg.galleryGrid) await capture('gallery-grid', { targets: 'stage', keyboard: true });
  const id = cfg.galleryId ?? (await page.evaluate(() => document.querySelector('[data-id]').getAttribute('data-id')));
  await page.evaluate((i) => {
    const b = document.querySelector(`[data-id="${i}"]`) ?? document.querySelector('[data-id]');
    b.scrollIntoView({ block: 'center' });
    b.click();
  }, id);
  await page.waitForTimeout(600);
  await page.waitForFunction(() => !window.__VA.entrance.active, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(800);
  await capture('gallery-detail', { targets: 'stage' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
  ctx.probes.aspect.push({ when: 'gallery→title', ...(await aspectNow(page)) });
}

/* ── online: lobby, a relay opponent who drops, comes back and leaves ── */
async function onlineRun(page, ctx) {
  const WebSocket = require('ws');
  const capture = makeCapture(page, ctx);
  await installHooks(page);
  ctx.probes.api = await page.evaluate(() => window.__auditHooks.api);
  await page.waitForTimeout(1500);
  await page.click('[data-online]');
  await page.waitForTimeout(500);
  await page.fill('[data-name]', WORST_NAMES[0]);
  await page.click('[data-create]');
  await page.waitForSelector('.va-lobby__room', { timeout: 30000 });
  await page.waitForTimeout(400);
  await capture('lobby-waiting', { keyboard: true });
  const room = (await page.textContent('.va-lobby__room')).trim();
  const wsUrl = base.replace(/^http/, 'ws') + '/api/relay';
  const connect = (hello) =>
    new Promise((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      const timer = setTimeout(() => reject(new Error('relay: no welcome')), 15000);
      ws.on('open', () => ws.send(JSON.stringify(hello)));
      ws.on('message', (raw) => {
        const m = JSON.parse(String(raw));
        if (m.type === 'welcome') {
          clearTimeout(timer);
          resolve({ ws, token: m.token });
        } else if (m.type === 'error') reject(new Error(`relay: ${m.code}`));
      });
      ws.on('error', reject);
    });
  const opp = await connect({ type: 'join', v: 2, room, name: WORST_NAMES[1] });
  // the match starts on both seats: skip the modifier, auto-skip entrances, wait for this seat's decision
  await page.waitForFunction(() => window.__VA.director.gs.phase === 'MODIFIER', null, { timeout: 60000 });
  await page.evaluate(() => {
    window.__VA.director.autoSkipEntrances = true;
  });
  await page.waitForSelector('.va-modal:not(.va-hidden) .va-card', { timeout: 20000 }).catch(() => {});
  await page.click('.va-modal').catch(() => {});
  await page.waitForFunction(() => window.__VA.director.input.kind === 'place', null, { timeout: 90000 });
  await settle(page);
  await capture('online-dossier', { targets: 'place', decision: true });
  opp.ws.terminate();
  await page.waitForSelector('.va-net[data-tone="warn"]', { timeout: 30000 });
  const oppName = WORST_NAMES[1];
  const toastCall = `window.__VA.hud.toast('<b>${oppName}</b> si è disconnesso · la partita lo aspetta', '#E6B84C')`;
  // the presence toast the director sends on a drop (re-sent per viewport: an old-build toast lives 2.6 s; the new
  // NetLine absorbs it by origin, §8.3): the capture waits for the warn line itself, deterministically (§8.4.13)
  const warnPrep = `(async () => {
    ${toastCall};
    const t0 = performance.now();
    while (performance.now() - t0 < 3000) {
      const n = document.querySelector('.va-net[data-tone="warn"]');
      if (n && n.getBoundingClientRect().width > 0 && getComputedStyle(n).visibility !== 'hidden') return { netWarn: true, ms: Math.round(performance.now() - t0) };
      await new Promise((r) => setTimeout(r, 50));
    }
    return { netWarn: false };
  })()`;
  await capture('online-warn', { targets: 'place', decision: true, prep: warnPrep });
  const slot = await page.evaluate(() => window.__VA.director.gs.freeSlots(window.__VA.director.input.player)[0]);
  await page.keyboard.press(String(slot + 1));
  await page.waitForFunction(() => {
    const gs = window.__VA.director.gs;
    return gs.drawIndex === 1 && gs.phase === 'DRAFT_PLACE';
  }, null, { timeout: 90000 });
  await settle(page);
  await capture('online-remote', { targets: 'stage', prep: `void ${toastCall}` });
  const back = await connect({ type: 'hello', v: 2, room, token: opp.token, since: 0 });
  await page.waitForTimeout(800);
  back.ws.send(JSON.stringify({ type: 'append', cid: 'audit-bye', body: { k: 'bye' } }));
  await page.waitForFunction(() => /INTERROTTA/i.test(document.querySelector('.va-modal:not(.va-hidden)')?.textContent ?? ''), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  await capture('online-notice', { keyboard: true });
  back.ws.close();
  await page.click('.va-modal button').catch(() => {});
  await page.waitForTimeout(800);
}

/* ══════════════════════════════════════════════════════════════════════════
   Probe: prefers-reduced-motion (G12)
   ══════════════════════════════════════════════════════════════════════════ */
/** Every animation of a #hud node that moves (transform / translate / scale / rotate keyframes, duration > 0). */
function animProbeInPage() {
  if (window.__auditAnims) return true;
  const P = { list: [], seen: new Set(), polls: 0 };
  window.__auditAnims = P;
  const hud = document.getElementById('hud');
  const TP = /^(transform|translate|scale|rotate)$/;
  const IDENTITY = /^(none|translate\(0(px)?(, ?0(px)?)?\)|translate3d\(0(px)?, ?0(px)?, ?0(px)?\)|scale\(1\)|rotate\(0deg\)|matrix\(1, 0, 0, 1, 0, 0\)|0px 0px|0px|1|0deg|0px 0px 0px)$/;
  const describe = (el) => [el.localName, ...[...el.classList].slice(0, 3)].join('.');
  const check = (a, via) => {
    try {
      const eff = a.effect;
      const tgt = eff && eff.target;
      if (!tgt || !hud || !hud.contains(tgt)) return;
      const timing = eff.getComputedTiming ? eff.getComputedTiming() : eff.getTiming();
      const dur = typeof timing.duration === 'number' ? timing.duration : parseFloat(timing.duration) || 0;
      if (!(dur > 0)) return;
      const kfs = eff.getKeyframes ? eff.getKeyframes() : [];
      let props = [];
      for (const k of kfs) for (const p of Object.keys(k)) if (TP.test(p)) props.push(p);
      if (a.transitionProperty && TP.test(a.transitionProperty)) props.push(a.transitionProperty);
      props = [...new Set(props)];
      if (!props.length) return;
      const moving = kfs.some((k) => props.some((p) => k[p] !== undefined && !IDENTITY.test(String(k[p]).trim())));
      const kind = a.constructor && a.constructor.name ? a.constructor.name : 'Animation';
      const name = a.animationName || a.transitionProperty || a.id || '';
      const key = `${kind}|${describe(tgt)}|${name}|${props.join(',')}|${Math.round(dur)}`;
      if (P.seen.has(key)) return;
      P.seen.add(key);
      P.list.push({
        kind,
        via,
        target: describe(tgt),
        name,
        props,
        duration: Math.round(dur),
        moving,
        at: Math.round(performance.now()),
        keyframes: kfs.slice(0, 3).map((k) => Object.fromEntries(props.map((p) => [p, String(k[p] ?? '')]))),
      });
    } catch {
      /* an animation that cannot be read is not counted */
    }
  };
  const onEvt = (e) => {
    if (e.target && e.target.getAnimations) for (const a of e.target.getAnimations()) check(a, e.type);
  };
  document.addEventListener('transitionrun', onEvt, true);
  document.addEventListener('animationstart', onEvt, true);
  const animate = Element.prototype.animate;
  Element.prototype.animate = function (...a) {
    const anim = animate.apply(this, a);
    check(anim, 'animate');
    return anim;
  };
  P.timer = setInterval(() => {
    P.polls++;
    for (const a of document.getAnimations()) check(a, 'poll');
  }, 100);
  return true;
}

/** A CPU match played by P1 from the keyboard: decisions (S opened once), a real swap, showdown, victory. */
async function playCpuMatch(page, seed) {
  await page.evaluate((s) => {
    const d = window.__VA.director;
    void d.startMatch('cpu', { seed: s });
    d.autoSkipEntrances = true;
  }, seed);
  const t0 = Date.now();
  const g0 = await page.evaluate(() => window.__VA.gsap.globalTimeline.time());
  const phases = [];
  let teamToggled = false;
  let swapped = false;
  let lastKey = '';
  let lastChange = Date.now();
  for (;;) {
    const st = await status(page);
    if (!phases.length || phases[phases.length - 1].phase !== st.phase) phases.push({ phase: st.phase, ms: Date.now() - t0 });
    const key = `${st.phase}:${st.draw}:${st.input}:${st.rounds}:${st.swapTurn}`;
    if (key !== lastKey) {
      lastKey = key;
      lastChange = Date.now();
    }
    if (Date.now() - lastChange > 180000) throw new Error(`reduced: stuck at ${key}`);
    if (Date.now() - t0 > 1800000) throw new Error('reduced: match timeout');
    if (st.phase === 'MODIFIER' && st.modal) {
      await page.waitForTimeout(300);
      await page.click('.va-modal').catch(() => {});
    } else if (st.input === 'place' && st.player === 0) {
      await page.waitForTimeout(300);
      if (!teamToggled && st.draw >= 2) {
        teamToggled = true;
        await page.keyboard.press('s');
        await page.waitForTimeout(700);
        await page.keyboard.press('s');
        await page.waitForTimeout(300);
      }
      const slot = await page.evaluate(() => {
        const d = window.__VA.director;
        const gs = d.gs;
        const free = gs.freeSlots(d.input.player);
        const c = gs.current;
        const keys = ['pwr', 'spd', 'hax', 'dur', 'biq', 'skl', 'cap'];
        return free.slice().sort((a, b) => c.stats[keys[b]] - c.stats[keys[a]])[0];
      });
      await page.keyboard.press(String(slot + 1));
      await page.waitForTimeout(200);
    } else if (st.input === 'swap' && st.player === 0) {
      await page.waitForTimeout(400);
      if (!swapped) {
        swapped = true;
        await page.keyboard.press('1');
        await page.keyboard.press('3');
        await page.waitForTimeout(300);
        await page.keyboard.press('Enter');
      } else await page.keyboard.press('p');
      await page.waitForTimeout(300);
    } else if (st.phase === 'VICTORY' && st.victory) break;
    await page.waitForTimeout(90);
  }
  const g1 = await page.evaluate(() => window.__VA.gsap.globalTimeline.time());
  return { matchMs: Date.now() - t0, gsapS: Math.round((g1 - g0) * 100) / 100, phases, swapped, teamToggled };
}

async function reducedRun(browser) {
  const out = { when: new Date().toISOString(), base, seed: 21, modes: {}, errors: [] };
  for (const mode of reducedModes) {
    const ctx = { errors: [] };
    log(`reduced motion: ${mode}`);
    const page = await openGame(browser, ctx, '', { page: { reducedMotion: mode } });
    try {
      await page.emulateMedia({ reducedMotion: mode });
      await page.waitForTimeout(1500);
      const calm = await page.evaluate(() => matchMedia('(prefers-reduced-motion: reduce)').matches);
      await page.evaluate(animProbeInPage);
      await installHooks(page);
      const api = await page.evaluate(() => window.__auditHooks.api);
      await page.evaluate(() => {
        const A = window.__VA_HUD_AUDIT;
        if (A && typeof A.gsapReset === 'function') A.gsapReset();
      });
      const play = await playCpuMatch(page, out.seed);
      const anim = await page.evaluate(() => {
        const P = window.__auditAnims;
        clearInterval(P.timer);
        return { polls: P.polls, list: P.list };
      });
      const tweens = await page.evaluate(() => {
        const A = window.__VA_HUD_AUDIT;
        return A && typeof A.gsapTweens === 'function' ? A.gsapTweens().map((x) => ({ ...x })) : null;
      });
      const uniq = (list, keyOf) => {
        const m = new Map();
        for (const x of list) {
          const k = keyOf(x);
          const e = m.get(k);
          if (e) e.count++;
          else m.set(k, { ...x, count: 1 });
        }
        return [...m.values()];
      };
      out.modes[mode] = {
        calm,
        api,
        ...play,
        animations: { count: anim.list.length, moving: anim.list.filter((a) => a.moving).length, polls: anim.polls, list: anim.list },
        gsapTweens: tweens ? { count: tweens.length, calm: tweens.filter((t) => t.calm).length, list: uniq(tweens, (t) => `${t.method}|${t.target}|${t.props.join(',')}|${t.duration}`) } : null,
        errors: [...ctx.errors, ...(await page.evaluate(() => window.__GAME.errors.slice()))],
      };
      log(`  ${mode}: ${play.matchMs} ms, ${anim.list.filter((a) => a.moving).length} moving transform animations, gsap ${tweens ? tweens.length : 'n/a'}`);
    } catch (err) {
      out.errors.push(`${mode}: ${err.message}`);
      log(`reduced ${mode} failed:`, err.message);
    } finally {
      await page.close();
    }
  }
  const r = out.modes.reduce;
  const n = out.modes['no-preference'];
  if (r && n && n.matchMs) {
    out.matchTimeDelta = Math.round(((r.matchMs - n.matchMs) / n.matchMs) * 1000) / 1000;
    out.gsapTimeDelta = n.gsapS ? Math.round(((r.gsapS - n.gsapS) / n.gsapS) * 1000) / 1000 : null;
  }
  if (r) {
    const gsapMoving = r.gsapTweens ? r.gsapTweens.count : null;
    out.verdict = {
      transformAnimations: r.animations.moving,
      gsapTransformTweens: gsapMoving,
      matchTimeDelta: out.matchTimeDelta ?? null,
      ok: r.calm && r.animations.moving === 0 && (gsapMoving === null || gsapMoving === 0) && (out.matchTimeDelta === undefined || Math.abs(out.matchTimeDelta) <= 0.05),
    };
  }
  return out;
}

/* ══════════════════════════════════════════════════════════════════════════
   Probe: gallery at scale (G15)
   ══════════════════════════════════════════════════════════════════════════ */
function galleryTimersInPage() {
  if (window.__galT) return true;
  window.__galT = { click: null, ready: null, sync: [] };
  window.addEventListener(
    'click',
    (e) => {
      if (!(e.target && e.target.closest && e.target.closest('[data-gallery]'))) return;
      const T = window.__galT;
      T.click = performance.now();
      T.ready = null;
      const poll = () => {
        const g = document.querySelector('#hud .va-gallery');
        const ok = g && !g.classList.contains('va-hidden') && g.querySelector('[data-id]') && getComputedStyle(g).visibility !== 'hidden';
        if (ok) T.ready = performance.now();
        else if (performance.now() - T.click < 30000) requestAnimationFrame(poll);
      };
      requestAnimationFrame(poll);
    },
    true,
  );
  const hud = window.__VA.hud;
  const orig = hud.openGallery;
  if (typeof orig !== 'function') return false;
  hud.openGallery = function (...a) {
    const t0 = performance.now();
    const r = orig.apply(this, a);
    void document.body.offsetHeight; // the style + layout the new DOM costs, inside the measure
    window.__galT.sync.push(Math.round((performance.now() - t0) * 10) / 10);
    return r;
  };
  return true;
}

async function galleryOpenTimed(page) {
  await page.evaluate(() => {
    window.__galT.sync = [];
  });
  await page.click('[data-gallery]');
  await page.waitForFunction(() => window.__galT.ready !== null, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return page.evaluate(() => {
    const T = window.__galT;
    const end = (T.ready ?? T.click) + 1000;
    const all = window.__longTasks || [];
    const lt = all.filter((e) => e.start >= T.click - 5 && e.start <= end);
    // a software-rendered WebGL frame is itself a long task: the median one of the 3 s before the click is the
    // floor, and only what the opening adds on top of it counts
    const before = all.filter((e) => e.start >= T.click - 3000 && e.start < T.click - 5).map((e) => e.ms).sort((a, b) => a - b);
    const frameTaskMs = before.length ? before[Math.floor(before.length / 2)] : 0;
    const longestTaskMs = lt.length ? Math.max(...lt.map((e) => e.ms)) : 0;
    return {
      clickToReadyMs: T.ready !== null ? Math.round(T.ready - T.click) : null,
      openGallerySyncMs: T.sync.length ? Math.max(...T.sync) : null,
      longTasks: lt,
      longestTaskMs,
      frameTaskMs,
      excessTaskMs: Math.max(0, longestTaskMs - frameTaskMs),
      nodes: document.querySelectorAll('#hud .va-gallery [data-id]').length,
    };
  });
}

async function galleryFilterTimed(page, q) {
  await page.evaluate(() => {
    const g = document.querySelector('#hud .va-gallery') || document.getElementById('hud');
    const F = { input: null, inputEnd: null, mut: [], timers: [], syncMs: null };
    window.__filtT = F;
    // records delivered while the input event is still being dispatched: the filter ran in the handler itself
    // (a native event runs a microtask checkpoint after every listener, so the observer, not a later listener,
    // is the first to see them)
    const mo = new MutationObserver((rs) => {
      const n = rs.filter((r) => r.type === 'childList').length;
      if (!n) return;
      const at = performance.now();
      const sync = F.input !== null && F.inputEnd === null;
      if (sync) {
        void document.body.offsetHeight;
        F.syncMs = Math.round((performance.now() - F.input) * 10) / 10;
      }
      F.mut.push({ at, n, sync });
    });
    mo.observe(g, { subtree: true, childList: true });
    F.mo = mo;
    const isQ = (e) => e.target && e.target.matches && e.target.matches('[data-q]');
    const onCap = (e) => {
      if (isQ(e)) F.input = performance.now();
    };
    const onBub = (e) => {
      if (!isQ(e)) return;
      const recs = mo.takeRecords().filter((r) => r.type === 'childList');
      if (recs.length) {
        // filtered synchronously in the input handler (older builds)
        void document.body.offsetHeight;
        F.syncMs = Math.round((performance.now() - F.input) * 10) / 10;
        F.mut.push({ at: F.input, n: recs.length, sync: true });
      }
      F.inputEnd = performance.now();
    };
    window.addEventListener('input', onCap, true);
    window.addEventListener('input', onBub, false);
    // the debounce timer scheduled by the input handler: its run time (+ the forced style/layout) is the filter work
    const st = window.setTimeout;
    window.setTimeout = function (fn, ms, ...rest) {
      if (F.input !== null && F.inputEnd === null && typeof fn === 'function') {
        const rec = { delay: ms ?? 0, scheduled: performance.now(), start: null, ms: null, mutated: false };
        F.timers.push(rec);
        const wrapped = function (...a) {
          const pre = mo.takeRecords().filter((r) => r.type === 'childList');
          if (pre.length) F.mut.push({ at: performance.now(), n: pre.length });
          rec.start = performance.now();
          try {
            return fn.apply(this, a);
          } finally {
            const recs = mo.takeRecords().filter((r) => r.type === 'childList');
            if (recs.length) {
              rec.mutated = true;
              void document.body.offsetHeight;
              F.mut.push({ at: rec.start, n: recs.length, timer: true });
            }
            rec.ms = Math.round((performance.now() - rec.start) * 10) / 10;
          }
        };
        return st.call(window, wrapped, ms, ...rest);
      }
      return st.call(window, fn, ms, ...rest);
    };
    F.done = () => {
      window.setTimeout = st;
      window.removeEventListener('input', onCap, true);
      window.removeEventListener('input', onBub, false);
      for (const r of mo.takeRecords()) if (r.type === 'childList') F.mut.push({ at: performance.now(), n: 1 });
      mo.disconnect();
    };
  });
  await page.fill('#hud [data-q]', q);
  await page.waitForTimeout(900);
  return page.evaluate((query) => {
    const F = window.__filtT;
    F.done();
    const r1 = (x) => Math.round(x * 10) / 10;
    const first = F.mut.filter((m) => F.input !== null && m.at >= F.input - 1).sort((a, b) => a.at - b.at)[0];
    const work = F.timers.filter((t) => t.mutated);
    const lt = (window.__longTasks || []).filter((e) => F.input !== null && e.start >= F.input - 5 && e.start <= F.input + 900);
    return {
      query,
      // input → first grid change: the debounce (0 when the filter runs in the input handler)
      debounceMs: work.length ? r1(work[0].start - F.input) : first ? r1(first.at - F.input) : null,
      // filter work: the synchronous handler, or the debounce timer that changed the grid (JS + style/layout)
      syncMs: F.syncMs,
      timerMs: work.length ? Math.max(...work.map((t) => t.ms)) : null,
      timerDelayMs: work.length ? work[0].delay : null,
      workMs: F.syncMs === null && !work.length ? null : Math.max(F.syncMs ?? 0, ...work.map((t) => t.ms)),
      gridMutations: F.mut.length,
      results: document.querySelectorAll('#hud .va-gallery [data-id]').length,
      longTasks: lt,
    };
  }, q);
}

async function galleryProbeRun(browser) {
  const ctx = { errors: [] };
  const out = { when: new Date().toISOString(), base, errors: [] };
  const page = await openGame(browser, ctx, '', { init: LONGTASK_INIT });
  try {
    await page.waitForTimeout(2500);
    const mods = await ensureMods(page);
    out.roster = { length: mods.count, source: mods.source };
    await page.evaluate(galleryTimersInPage);
    out.probeApi = await page.evaluate(() => typeof window.__VA.hud.galleryProbe === 'function');
    out.open = await galleryOpenTimed(page);
    // G15: without a filter every thumbnail is attached, one per roster entry
    out.dataId = { count: out.open.nodes, roster: out.roster.length, ok: out.open.nodes === out.roster.length };
    out.filter = await galleryFilterTimed(page, 'gojo');
    await page.fill('#hud [data-q]', '');
    await page.waitForTimeout(600);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(1800);
    const factor = galleryArg === null ? 2.5 : galleryArg > 20 ? galleryArg / Math.max(1, out.roster.length) : galleryArg;
    out.factor = Math.round(factor * 1000) / 1000;
    if (out.probeApi) {
      out.probe = await page.evaluate((n) => {
        const r = window.__VA.hud.galleryProbe(n);
        return { factor: n, returned: typeof r === 'number' || typeof r === 'string' || typeof r === 'boolean' ? r : r == null ? null : 'object' };
      }, factor);
      out.openProbed = await galleryOpenTimed(page);
      out.filterProbed = await galleryFilterTimed(page, 'gojo');
      await page.fill('#hud [data-q]', '');
      await page.waitForTimeout(600);
      out.nodesProbed = await page.evaluate(() => document.querySelectorAll('#hud .va-gallery [data-id]').length);
    } else out.probe = null;
    const o = out.openProbed ?? out.open;
    const f = out.filterProbed ?? out.filter;
    out.verdict = {
      scale: out.openProbed ? `×${out.factor}` : '×1 (no galleryProbe in this build)',
      openLongestTaskMs: o.longestTaskMs,
      openSyncMs: o.openGallerySyncMs,
      openExcessTaskMs: o.excessTaskMs,
      openOk: (o.openGallerySyncMs ?? 0) <= 150 && o.excessTaskMs <= 150,
      filterDebounceMs: f.debounceMs,
      filterWorkMs: f.workMs,
      filterOk: f.workMs !== null && f.workMs <= 16 && (f.debounceMs === null || f.debounceMs <= 80 + 40),
      dataIdOk: out.dataId.ok,
    };
    out.errors.push(...ctx.errors, ...(await page.evaluate(() => window.__GAME.errors.slice())));
  } catch (err) {
    out.errors.push(err.message);
    log('gallery probe failed:', err.message);
  } finally {
    await page.close();
  }
  return out;
}

/* ══════════════════════════════════════════════════════════════════════════
   Probe: touch 1180×820 (G16)
   ══════════════════════════════════════════════════════════════════════════ */
async function tapColumn(page, which) {
  const info = await page.evaluate((w) => {
    const d = window.__VA.director;
    const gs = d.gs;
    const p = d.input.player;
    const team = gs.players[p].team;
    const idx = w === 'free' ? team.findIndex((c) => !c) : team.findIndex((c) => !!c);
    if (idx < 0) return { player: p, col: null };
    const el = document.querySelector(`#hud .va-dossier [data-col="${idx}"]`) || document.querySelector(`#hud [data-col="${idx}"]`);
    const r = el ? el.getBoundingClientRect() : null;
    window.__auditHooks.slotKeyCalls = 0;
    window.__auditHooks.slotKeyArgs = [];
    return {
      player: p,
      col: idx,
      draw: gs.drawIndex,
      occupant: team[idx] ? team[idx].name : null,
      filled: team.filter(Boolean).length,
      rect: r && r.width > 0 && r.height > 0 ? { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.round(r.width), h: Math.round(r.height) } : null,
    };
  }, which);
  if (!info.rect) return { ...info, tapped: false, ok: false };
  await page.touchscreen.tap(info.rect.x, info.rect.y);
  await page.waitForTimeout(1000);
  const after = await page.evaluate((i) => {
    const d = window.__VA.director;
    const gs = d.gs;
    const H = window.__auditHooks;
    const dossier = document.querySelector('#hud .va-dossier');
    return {
      filledAfter: gs.players[i.player].team.filter(Boolean).length,
      drawAfter: gs.drawIndex,
      slotKeyCalls: H.slotKeyCalls,
      slotKeyArgs: H.slotKeyArgs.slice(),
      prompt: dossier ? dossier.textContent.replace(/\s+/g, ' ').trim().slice(0, 240) : null,
    };
  }, info);
  const placed = after.filledAfter > info.filled;
  return {
    ...info,
    tapped: true,
    ...after,
    placed,
    occupantShown: info.occupant ? (after.prompt || '').includes(info.occupant) : null,
    ok: which === 'free' ? placed : after.slotKeyCalls === 0 && !placed,
  };
}

async function tapPause(page) {
  const btn = await page.evaluate(() => {
    const cands = [...document.querySelectorAll('#hud button, #hud [role="button"]')].filter((b) => {
      const t = `${b.textContent} ${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''}`.toLowerCase();
      return b.hasAttribute('data-pause') || /\besc\b|menu|pausa|pause/.test(t);
    });
    for (const b of cands) {
      const r = b.getBoundingClientRect();
      let op = 1;
      for (let e = b; e; e = e.parentElement) op *= parseFloat(getComputedStyle(e).opacity);
      if (r.width > 0 && r.height > 0 && op > 0.05 && r.bottom > 0 && r.top < innerHeight && getComputedStyle(b).visibility !== 'hidden')
        return { text: b.textContent.replace(/\s+/g, ' ').trim().slice(0, 40), x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.round(r.width), h: Math.round(r.height) };
    }
    return null;
  });
  if (!btn) return { button: null, opened: false, ok: false };
  await page.touchscreen.tap(btn.x, btn.y);
  await page.waitForTimeout(800);
  const opened = await page.evaluate(() => !!document.querySelector('.va-modal:not(.va-hidden) [data-no]'));
  return { button: btn, opened, ok: opened && Math.min(btn.w, btn.h) >= 44 };
}

async function touchRun(browser) {
  const ctx = { errors: [] };
  const vp = { width: 1180, height: 820 };
  const out = { when: new Date().toISOString(), base, viewport: vp, states: {}, errors: [] };
  const shotDir = path.join(outDir, 'shots', 'touch');
  fs.mkdirSync(shotDir, { recursive: true });
  const page = await openGame(browser, ctx, '', { viewport: vp, page: { hasTouch: true, isMobile: false } });
  try {
    const cdp = await page.context().newCDPSession(page);
    try {
      await cdp.send('Emulation.setEmulatedMedia', {
        features: [
          { name: 'pointer', value: 'coarse' },
          { name: 'any-pointer', value: 'coarse' },
          { name: 'hover', value: 'none' },
          { name: 'any-hover', value: 'none' },
        ],
      });
      out.mediaEmulation = 'Emulation.setEmulatedMedia';
    } catch (e) {
      out.mediaEmulation = `unsupported (${e.message.slice(0, 80)}); hasTouch only`;
    }
    out.media = await page.evaluate(() => ({
      pointerCoarse: matchMedia('(pointer: coarse)').matches,
      anyPointerCoarse: matchMedia('(any-pointer: coarse)').matches,
      hoverNone: matchMedia('(hover: none)').matches,
      maxTouchPoints: navigator.maxTouchPoints,
    }));
    await installHooks(page);
    out.api = await page.evaluate(() => window.__auditHooks.api);
    await page.waitForTimeout(2500);
    const measure = async (name, targets) => {
      const m = await page.evaluate(measureInPage, { targets, duelIndex: null, player: null, aspectTol: GATE.aspectTol });
      const s = summarise(m, { targets });
      await page.screenshot({ path: path.join(shotDir, `${name}.png`) });
      return { phase: s.phase, interactive: s.interactive.length, under44: s.touchTargets.length, touchTargets: s.touchTargets, smallTargets: s.smallTargets.length, coverage: s.coverage };
    };
    out.states.title = await measure('title', 'stage');
    await page.evaluate(() => {
      window.__VA.director.autoSkipEntrances = true;
    });
    await page.tap('[data-mode="pvp"]');
    await page.waitForSelector('.va-modal:not(.va-hidden) .va-card', { timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(500);
    await page.tap('.va-modal').catch(() => page.click('.va-modal').catch(() => {}));
    const decision = async (draw) => {
      await page.waitForFunction((n) => {
        const d = window.__VA.director;
        return d.input.kind === 'place' && d.gs.drawIndex === n;
      }, draw, { timeout: 120000 });
      await settle(page);
    };
    await decision(0);
    out.states.place = await measure('place', 'place');
    out.tapFree = await tapColumn(page, 'free');
    if (!out.tapFree.placed) {
      // the tap did not place: carry on from the keyboard so the remaining checks still run
      const s = await page.evaluate(() => window.__VA.director.gs.freeSlots(window.__VA.director.input.player)[0]);
      await page.keyboard.press(String(s + 1));
    }
    await decision(1);
    const second = await tapColumn(page, 'free');
    out.tapFree2 = { placed: second.placed, col: second.col };
    if (!second.placed) {
      const s = await page.evaluate(() => window.__VA.director.gs.freeSlots(window.__VA.director.input.player)[0]);
      await page.keyboard.press(String(s + 1));
    }
    await decision(2);
    out.tapTaken = await tapColumn(page, 'taken');
    out.pause = await tapPause(page);
    if (out.pause.opened) {
      out.states.pause = await measure('pause', null);
      await page.tap('.va-modal:not(.va-hidden) [data-no]').catch(() => page.keyboard.press('Escape'));
      await page.waitForTimeout(600);
    }
    out.verdict = {
      targets44: Object.fromEntries(Object.entries(out.states).map(([k, v]) => [k, v.under44])),
      tapPlaces: !!out.tapFree.ok,
      tapTakenNoSlotKey: !!out.tapTaken.ok,
      pauseByTouch: !!out.pause.ok,
      ok: Object.values(out.states).every((v) => v.under44 === 0) && !!out.tapFree.ok && !!out.tapTaken.ok && !!out.pause.ok,
    };
    out.errors.push(...ctx.errors, ...(await page.evaluate(() => window.__GAME.errors.slice())));
  } catch (err) {
    out.errors.push(err.message);
    await page.screenshot({ path: path.join(shotDir, 'stuck.png') }).catch(() => {});
    log('touch run failed:', err.message);
  } finally {
    await page.close();
  }
  return out;
}

/* ══════════════════════════════════════════════════════════════════════════
   Perf (G10): Chrome trace (CDP) of two scripted windows
   ══════════════════════════════════════════════════════════════════════════ */
const TRACE_CATS = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'disabled-by-default-devtools.timeline.frame', 'blink.user_timing', 'toplevel'];
const STYLE_EV = ['UpdateLayoutTree', 'RecalculateStyles'];
const LAYOUT_EV = ['Layout'];
const PAINT_EV = ['PrePaint', 'Paint', 'Layerize', 'UpdateLayerTree', 'CompositeLayers'];
const LEGACY_EV = ['UpdateLayoutTree', 'Layout', 'Paint', 'PrePaint', 'Layerize', 'HitTest', 'ParseHTML', 'UpdateLayerTree', 'CompositeLayers', 'RecalculateStyles'];

/** Wrap every function of __VA.hud (own and inherited) with performance.now() accounting (outermost calls only). */
function hudTimerInPage() {
  if (window.__hudJs) return Object.keys(window.__hudJs.by).length;
  const hud = window.__VA.hud;
  const J = { on: false, ms: 0, calls: 0, depth: 0, by: {}, wrapped: 0 };
  window.__hudJs = J;
  const seen = new Set();
  for (let o = hud; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const name of Object.getOwnPropertyNames(o)) {
      if (name === 'constructor' || seen.has(name)) continue;
      seen.add(name);
      const desc = Object.getOwnPropertyDescriptor(o, name);
      if (!desc || typeof desc.value !== 'function') continue;
      const orig = desc.value;
      const wrapped = function (...a) {
        if (!J.on) return orig.apply(this, a);
        J.depth++;
        const t0 = performance.now();
        try {
          return orig.apply(this, a);
        } finally {
          J.depth--;
          if (J.depth === 0) {
            const dt = performance.now() - t0;
            J.ms += dt;
            J.calls++;
            const b = J.by[name] || (J.by[name] = { ms: 0, n: 0 });
            b.ms += dt;
            b.n++;
          }
        }
      };
      try {
        hud[name] = wrapped;
        J.wrapped++;
      } catch {
        /* read-only member */
      }
    }
  }
  return J.wrapped;
}

function parseTrace(events, ps) {
  const threads = new Map();
  for (const e of events) if (e.ph === 'M' && e.name === 'thread_name') threads.set(`${e.pid}:${e.tid}`, e.args && e.args.name);
  const sums = new Map();
  const open = new Map();
  const longTasks = new Map();
  const frameEv = new Map();
  const add = (key, name, us) => {
    let m = sums.get(key);
    if (!m) sums.set(key, (m = {}));
    m[name] = (m[name] || 0) + us;
  };
  for (const e of events) {
    const key = `${e.pid}:${e.tid}`;
    if (threads.get(key) !== 'CrRendererMain') continue;
    if (e.ph === 'X') {
      add(key, e.name, e.dur || 0);
      if (e.name === 'RunTask' && (e.dur || 0) > 50000) longTasks.set(key, [...(longTasks.get(key) || []), Math.round(e.dur / 1000)]);
    } else if (e.ph === 'B') {
      const k = `${key}|${e.name}`;
      open.set(k, [...(open.get(k) || []), e.ts]);
    } else if (e.ph === 'E') {
      const st = open.get(`${key}|${e.name}`);
      if (st && st.length) add(key, e.name, e.ts - st.pop());
    }
    if (e.name === 'FireAnimationFrame' && (e.ph === 'X' || e.ph === 'B')) frameEv.set(key, (frameEv.get(key) || 0) + 1);
  }
  // the page's renderer main thread: the one with the most rendering work
  let mainKey = null;
  let best = -1;
  for (const [k, m] of sums) {
    const w = [...STYLE_EV, ...LAYOUT_EV, ...PAINT_EV, 'FireAnimationFrame'].reduce((a, n) => a + (m[n] || 0), 0);
    if (w > best) {
      best = w;
      mainKey = k;
    }
  }
  const m = (mainKey && sums.get(mainKey)) || {};
  const ms = (names) => Math.round((names.reduce((a, n) => a + (m[n] || 0), 0) / 1000) * 10) / 10;
  const times = ps.times;
  const dts = [];
  for (let i = 1; i < times.length; i++) dts.push(times[i] - times[i - 1]);
  dts.sort((a, b) => a - b);
  const q = (f) => (dts.length ? Math.round(dts[Math.min(dts.length - 1, Math.floor(f * dts.length))] * 10) / 10 : null);
  const frames = dts.length;
  const styleMs = ms(STYLE_EV);
  const layoutMs = ms(LAYOUT_EV);
  const paintMs = ms(PAINT_EV);
  const hudJsMs = Math.round(ps.hud.ms * 10) / 10;
  const per = (x) => Math.round((x / Math.max(1, frames)) * 100) / 100;
  const lt = ps.longTasks;
  return {
    durationMs: Math.round(ps.t1 - ps.t0),
    frames,
    traceFrames: (mainKey && frameEv.get(mainKey)) || 0,
    p50: q(0.5),
    p95: q(0.95),
    p99: q(0.99),
    styleMs,
    layoutMs,
    paintMs,
    hitTestMs: ms(['HitTest']),
    hudJsMs,
    // G10: style + layout + paint/composite + HUD JS, per rAF frame (hudJsMs includes the style/layout a HUD
    // method forces synchronously, which the trace also counts: an upper bound)
    hudMsPerFrame: per(styleMs + layoutMs + paintMs + hudJsMs),
    renderMsPerFrame: per(styleMs + layoutMs + paintMs),
    legacyMsPerFrame: per(ms(LEGACY_EV)),
    mainThreadMs: Object.fromEntries(
      Object.entries(m)
        .filter(([k]) => [...LEGACY_EV, 'FireAnimationFrame', 'FunctionCall', 'TimerFire', 'EventDispatch', 'RunTask'].includes(k))
        .map(([k, v]) => [k, Math.round(v / 100) / 10]),
    ),
    longTasks: { count: lt.length, maxMs: lt.length ? Math.max(...lt.map((x) => x.ms)) : 0, totalMs: lt.reduce((a, x) => a + x.ms, 0), traceCount: ((mainKey && longTasks.get(mainKey)) || []).length },
    hudCalls: ps.hud.calls,
    hudTop: Object.entries(ps.hud.by)
      .sort((a, b) => b[1].ms - a[1].ms)
      .slice(0, 10)
      .map(([k, v]) => ({ method: k, ms: Math.round(v.ms * 100) / 100, calls: v.n })),
    traceEvents: events.length,
  };
}

async function perfRun(browser) {
  const ctx = { errors: [] };
  const page = await openGame(browser, ctx, '&seed=7', { audit: false, init: LONGTASK_INIT });
  const cdp = await page.context().newCDPSession(page);
  const windows = {};
  const wrapped = await page.evaluate(hudTimerInPage);
  log(`perf: ${wrapped} HUD methods timed`);
  const trace = async (name, drive) => {
    const events = [];
    const onData = (e) => {
      for (const x of e.value) events.push(x);
    };
    cdp.on('Tracing.dataCollected', onData);
    const complete = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
    await cdp.send('Tracing.start', { traceConfig: { recordMode: 'recordAsMuchAsPossible', includedCategories: TRACE_CATS }, transferMode: 'ReportEvents' });
    await page.evaluate(() => {
      const J = window.__hudJs;
      J.ms = 0;
      J.calls = 0;
      J.by = {};
      J.on = true;
      window.__perfTimes = [];
      window.__perfStop = false;
      window.__perfT0 = performance.now();
      const f = (t) => {
        window.__perfTimes.push(t);
        if (window.__perfTimes.length < 100000 && !window.__perfStop) requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    await drive();
    const ps = await page.evaluate(() => {
      window.__perfStop = true;
      const J = window.__hudJs;
      J.on = false;
      const t0 = window.__perfT0;
      const t1 = performance.now();
      return {
        t0,
        t1,
        times: window.__perfTimes.slice(),
        hud: { ms: J.ms, calls: J.calls, by: J.by },
        longTasks: (window.__longTasks || []).filter((e) => e.start >= t0 && e.start <= t1),
      };
    });
    await cdp.send('Tracing.end');
    await complete;
    cdp.off('Tracing.dataCollected', onData);
    windows[name] = parseTrace(events, ps);
    const w = windows[name];
    log(`perf ${name}: ${w.frames} frames, hud ${w.hudMsPerFrame} ms/frame (style ${w.styleMs}, layout ${w.layoutMs}, paint ${w.paintMs}, js ${w.hudJsMs})`);
  };
  await page.evaluate(() => {
    const d = window.__VA.director;
    void d.startMatch('pvp', { seed: 7 });
    d.autoSkipEntrances = true;
  });
  await page.waitForSelector('.va-modal:not(.va-hidden) .va-card', { timeout: 60000 });
  await page.click('.va-modal');
  await page.waitForFunction(() => window.__VA.director.input.kind === 'place', null, { timeout: 120000 });
  await settle(page);
  await page.waitForTimeout(1000);
  // window 1: a placement decision — the pointer sweeps the free 3D slots and the dossier columns
  const seq = await page.evaluate(() => {
    const VA = window.__VA;
    const v = new VA.THREE.Vector3();
    const p = VA.director.input.player ?? 0;
    const out = [];
    VA.sm.slots[p].forEach((s, i) => {
      v.copy(s.center).project(VA.sm.rig.camera);
      out.push([(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight]);
      const col = document.querySelector(`#hud .va-dossier [data-col="${i}"]`);
      const r = col ? col.getBoundingClientRect() : null;
      if (r && r.width > 0 && r.height > 0) out.push([r.left + r.width / 2, r.top + r.height / 2]);
    });
    return out;
  });
  await trace('draft-hover', async () => {
    const until = Date.now() + 8000;
    let i = 0;
    while (Date.now() < until) {
      const [x, y] = seq[i++ % seq.length];
      await page.mouse.move(x, y, { steps: 4 });
      await page.waitForTimeout(140);
    }
  });
  await page.mouse.move(5, 5);
  // place the whole draft, pass both swaps, then trace one showdown round
  await page.evaluate(() => {
    window.__VA.gsap.globalTimeline.timeScale(3);
  });
  const tHurry = Date.now();
  for (;;) {
    const st = await status(page);
    if (st.phase === 'SHOWDOWN' || st.phase === 'VICTORY') break;
    if (Date.now() - tHurry > 900000) throw new Error('perf: draft did not end');
    if (st.input === 'place') {
      const s = await page.evaluate(() => window.__VA.director.gs.freeSlots(window.__VA.director.input.player)[0]);
      await page.keyboard.press(String(s + 1));
    } else if (st.input === 'swap') await page.keyboard.press('p');
    await page.waitForTimeout(120);
  }
  await page.waitForFunction(() => window.__VA.director.gs.rounds.length >= 1, null, { timeout: 120000 });
  await page.evaluate(() => {
    window.__VA.gsap.globalTimeline.timeScale(1);
  });
  // window 2: one showdown round, from its start (rounds 1 → 2) to the start of the next
  await page.waitForFunction(() => window.__VA.director.gs.rounds.length >= 2, null, { timeout: 120000, polling: 50 });
  await trace('showdown-round', async () => {
    await page
      .waitForFunction(() => window.__VA.director.gs.rounds.length >= 3 || window.__VA.director.gs.phase !== 'SHOWDOWN', null, { timeout: 60000, polling: 50 })
      .catch(() => {});
  });
  const errs = await page.evaluate(() => window.__GAME.errors.slice());
  await page.close();
  const W = Object.values(windows);
  const tot = (k) => Math.round(W.reduce((a, w) => a + w[k], 0) * 10) / 10;
  const frames = W.reduce((a, w) => a + w.frames, 0);
  const lts = W.map((w) => w.longTasks);
  const perf = {
    when: new Date().toISOString(),
    base,
    hudMsPerFrame: Math.round(((tot('styleMs') + tot('layoutMs') + tot('paintMs') + tot('hudJsMs')) / Math.max(1, frames)) * 100) / 100,
    styleMs: tot('styleMs'),
    layoutMs: tot('layoutMs'),
    paintMs: tot('paintMs'),
    hudJsMs: tot('hudJsMs'),
    frames,
    longTasks: { count: lts.reduce((a, l) => a + l.count, 0), maxMs: Math.max(0, ...lts.map((l) => l.maxMs)), totalMs: lts.reduce((a, l) => a + l.totalMs, 0) },
    windows,
  };
  return { perf, errors: [...ctx.errors, ...errs] };
}

/* ══════════════════════════════════════════════════════════════════════════
   Report
   ══════════════════════════════════════════════════════════════════════════ */
const yes = (b) => (b === null || b === undefined ? '·' : b ? '✓' : '✕');
function writeReport(all) {
  const L = [];
  const vids = VPS.map((v) => v.id);
  const row = (cells) => `| ${cells.join(' | ')} |`;
  const table = (title, fn, note = '') => {
    L.push(`### ${title}`, '');
    if (note) L.push(note, '');
    L.push(row(['run / stato', ...vids]), row(['---', ...vids.map(() => '---:')]));
    for (const e of all.results) L.push(row([`${e.run} / ${e.state}${e.decision ? ' ◆' : ''}${e.scripted ? ' ⏱' : ''}`, ...vids.map((v) => (e.vps[v] ? fn(e.vps[v], e) : '—'))]));
    L.push('');
  };
  L.push(`# UI audit — ${all.when}`, '', `Base: \`${all.base}\` · viewport: ${vids.join(', ')} · run: ${all.runs.join(', ')} · ◆ = fase di decisione · ⏱ = cattura scriptata`, '');
  if (all.worst) L.push(`Contenuto caso peggiore (${all.worst.source ?? 'src'}): nomi giocatore \`${WORST_NAMES.join('` / `')}\`; squadra ${all.worst.names.join('; ')}; sinergie (${all.worst.links.length}): ${all.worst.links.join(', ')}; modificatore \`${all.worst.modifier}\`.`, '');
  const src = [...new Set(all.results.flatMap((e) => Object.values(e.vps).map((s) => s.targetsSource)).filter(Boolean))];
  if (src.length) L.push(`Geometria dei target: ${src.map((s) => (s === 'zones' ? '`zones()` dell’HUD (geometria unica, §3.4)' : 'geometria propria dello script (build senza `zones()`)')).join(' + ')}.`, '');
  table('Copertura HUD (% schermo, inchiostro reale)', (s) => `${s.coverage}`);
  table('Tavolo coperto dall’HUD (% della sagoma proiettata del tavolo)', (s) => (s.tableGate ? `${s.tableCovered} ${yes(s.tableGate.ok)}` : `${s.tableCovered}`), `Verdetto ✓/✕ negli stati di piazzamento e swap: ≤ ${GATE.tableCovered}% (§9).`);
  table(
    'Target P0 coperti (max % su un target · px² totali)',
    (s) => (s.targetMax === null ? '·' : `${s.targetMax} · ${s.p0HitPx ?? 0}`),
    'Con `zones()`: i target P0 della fase dell’HUD. Senza: slot liberi del giocatore di turno + piedistallo + lastra (draft); i 7 slot di chi scambia (swap); le due lastre (duello).',
  );
  table('Target P1 oltre il 5% (n · max %)', (s) => (s.p1Max === null || s.p1Max === undefined ? '·' : `${s.p1Over.length} · ${s.p1Max}`));
  table('Scarto proiezione viva / `zones()` (px max · guard)', (s) => (s.zoneDeltaMax === null || s.zoneDeltaMax === undefined ? '·' : `${s.zoneDeltaMax} · ${s.zoneGuard} ${yes(s.zoneOk)}`));
  table('Target (geometria propria, confronto tra build: max %)', (s) => (s.legacyTargetMax === null || s.legacyTargetMax === undefined ? '·' : `${s.legacyTargetMax}`));
  table('Scrim a schermo intero (`scrimFull`, α × opacità; soglia 0,4)', (s) => (s.scrimFull ? `${s.scrimFull} ${yes(s.scrimFullOk)}` : '0'));
  table('Aspect della camera dopo il resize (G0)', (s) => (s.aspectCheck ? (s.aspectCheck.ok ? '✓' : `✕ ${s.aspectCheck.actual}/${s.aspectCheck.expected}`) : '·'));
  table('Collisioni tra pannelli (coppie con > 64 px²)', (s) => {
    const o = s.overlaps.filter((x) => x.px > 64);
    return o.length ? `${o.length} (${Math.max(...o.map((x) => x.px))} px²)` : '0';
  });
  table(
    'Testi sotto soglia (n · px minimo)',
    (s) => (s.below.length ? `${s.below.length} · ${Math.min(...s.below.map((b) => b.px))}` : `0 · ${s.minPx ?? '·'}`),
    'Soglie (§5, G3): etichetta maiuscola ≤ 24 caratteri 11 px; frase in Oswald (≥ 4 parole o punteggiatura di frase) 14 px; tutto il resto 12 px. Testo `.va-sr` escluso.',
  );
  table('Contrasto < 4,5:1 sul render (n · p10 minimo)', (s) => `${s.lowContrast.length} · ${s.minContrast ?? '·'}`);
  table('Testi troncati / tagliati', (s) => `${s.truncated.length + s.clippedTexts.length}`);
  table('Informazioni duplicate tra pannelli (fuori da ALLOWED_DUPES · ammesse)', (s) => `${s.duplicates.length} · ${s.allowedDupes ? s.allowedDupes.length : '·'}`);
  table('Font: facce usate non caricate (G17)', (s) => (s.fontIssues ? `${s.fontIssues.length}` : '·'));
  table('Bersagli interattivi < 24 px (< 44 px)', (s) => `${s.smallTargets.length} (${s.touchTargets.length})`);

  L.push('### axe-core (prima viewport)', '');
  for (const e of all.results) {
    const a = e.vps[vids[0]]?.axe;
    if (!a) continue;
    L.push(`- **${e.run}/${e.state}**: ${a.violations.length ? a.violations.map((v) => `\`${v.id}\` (${v.impact}, ${v.nodes})`).join(', ') : 'nessuna violazione'}${a.incomplete.length ? ` · da verificare: ${a.incomplete.map((v) => v.id).join(', ')}` : ''}`);
  }
  L.push('', '### Tastiera (Tab ×10, prima viewport)', '');
  for (const e of all.results) {
    const k = e.vps[vids[0]]?.keyboard;
    if (!k) continue;
    const seq = k.map((x) => (x.tag === 'BODY' ? '∅' : `${x.text || x.tag}${x.visible ? '' : ' (invisibile)'}${x.ring ? '' : ' (senza anello)'}`));
    L.push(`- **${e.run}/${e.state}**: ${seq.join(' → ')}`);
  }

  /* probes of the capture runs */
  const probes = all.probes ?? {};
  if (Object.keys(probes).length) {
    L.push('', '## Sonde delle run', '');
    for (const [run, p] of Object.entries(probes)) {
      L.push(`### ${run}`, '');
      if (p.api) L.push(`- API della build: ${Object.entries(p.api).map(([k, v]) => `${k} ${yes(v)}`).join(' · ')}`);
      if (p.aspect?.length) L.push(`- G0 aspect: ${p.aspect.map((a) => `${a.when} ${a.ok ? '✓' : `✕ (${a.actual} invece di ${a.expected})`}`).join('; ')}`);
      if (p.idleUpdate !== undefined)
        L.push(`- G11 \`update()\` senza cambi: ${p.idleUpdate ? `${yes(p.idleUpdate.ok)} childList ${p.idleUpdate.observer.childList}, attributi ${p.idleUpdate.observer.attributes}${p.idleUpdate.registry ? ` (registro: ${JSON.stringify(p.idleUpdate.registry)})` : ''}` : 'n/d'}`);
      if (p.mutations) {
        const f = (r) => `osservatore ${JSON.stringify(r.observer)}${r.registry ? ` · registro ${JSON.stringify(r.registry)}` : ''}`;
        L.push(`- G11 mutazioni: ciclo ${f(p.mutations.cycle)}; decisione ${f(p.mutations.decision)} (limite ${p.mutations.limit})`);
      }
      if (p.duelDigits?.length)
        L.push(`- G13 box delle cifre del duello: ${p.duelDigits.map((r) => `round ${r.round} (${r.selector ?? '·'}, ${r.samples} campioni) ${r.sides.map((s, i) => (s ? `P${i + 1} ${s.min}–${s.max} px` : `P${i + 1} ·`)).join(', ')} ${yes(r.ok)}`).join('; ')}`);
      if (p.teamSheet) L.push(`- Squadra · S aperta con il tasto S: ${yes(p.teamSheet.opened)}`);
      if (p.hookEvents?.length) L.push(`- Catture scriptate: ${p.hookEvents.map((h) => `${h.name} @ gsap ${h.gsapTime}s${h.round !== undefined ? ` (round ${h.round}, vince ${h.winner})` : ''}`).join('; ')}`);
      L.push('');
    }
  }
  if (all.reduced) {
    const R = all.reduced;
    L.push('## Moto ridotto (G12)', '');
    for (const [mode, m] of Object.entries(R.modes ?? {}))
      L.push(`- **${mode}** (media query ${yes(m.calm)}): partita ${(m.matchMs / 1000).toFixed(1)} s (gsap ${m.gsapS} s); animazioni di transform con durata > 0: ${m.animations.moving} in moto su ${m.animations.count}${m.animations.list.length ? ` (${dedupe(m.animations.list.filter((a) => a.moving).map((a) => `${a.kind} ${a.target} ${a.name || a.props.join('/')} ${a.duration}ms`)).slice(0, 8).join('; ')})` : ''}; tween GSAP di transform: ${m.gsapTweens ? m.gsapTweens.count : 'n/d (nessuna sonda)'}`);
    if (R.matchTimeDelta !== undefined) L.push(`- Durata della partita, ridotto vs normale: ${(R.matchTimeDelta * 100).toFixed(1)}% (soglia ±5%)`);
    if (R.verdict) L.push(`- Verdetto: ${yes(R.verdict.ok)}`);
    if (R.errors?.length) L.push(`- Errori: ${R.errors.join('; ')}`);
    L.push('');
  }
  if (all.gallery) {
    const G = all.gallery;
    const fo = (o) => (o ? `clic→pronta ${o.clickToReadyMs ?? '·'} ms, \`openGallery\` ${o.openGallerySyncMs ?? '·'} ms, attività lunga max ${o.longestTaskMs} ms (+${o.excessTaskMs ?? '·'} sul frame), ${o.nodes} nodi` : '·');
    const ff = (f) => (f ? `debounce ${f.debounceMs ?? '·'} ms, lavoro ${f.workMs ?? '·'} ms, ${f.results} risultati` : '·');
    L.push('## Galleria (G15)', '');
    L.push(`- Roster ${G.roster?.length ?? '·'} (${G.roster?.source ?? '·'}); \`[data-id]\` senza filtro ${G.dataId?.count ?? '·'} ${yes(G.dataId?.ok)}`);
    L.push(`- Apertura ×1: ${fo(G.open)}; filtro «gojo»: ${ff(G.filter)}`);
    L.push(`- Sonda \`galleryProbe\`: ${G.probe ? `×${G.factor} → apertura ${fo(G.openProbed)}; filtro ${ff(G.filterProbed)}` : 'assente in questa build'}`);
    if (G.verdict) L.push(`- Verdetto: apertura ${yes(G.verdict.openOk)}, filtro ${yes(G.verdict.filterOk)}, \`[data-id]\` ${yes(G.verdict.dataIdOk)}`);
    if (G.errors?.length) L.push(`- Errori: ${G.errors.join('; ')}`);
    L.push('');
  }
  if (all.touch) {
    const T = all.touch;
    L.push('## Touch 1180×820 (G16)', '');
    L.push(`- Emulazione: ${T.mediaEmulation}; (pointer: coarse) ${yes(T.media?.pointerCoarse)}, (hover: none) ${yes(T.media?.hoverNone)}`);
    L.push(`- Bersagli < 44 px: ${Object.entries(T.states ?? {}).map(([k, v]) => `${k} ${v.under44}`).join(', ')}`);
    if (T.tapFree) L.push(`- Tocco su colonna libera: ${T.tapFree.placed ? 'piazza' : 'non piazza'} (colonna ${T.tapFree.col}, slotKey ×${T.tapFree.slotKeyCalls ?? '·'}) ${yes(T.tapFree.ok)}`);
    if (T.tapTaken) L.push(`- Tocco su colonna occupata: slotKey ×${T.tapTaken.slotKeyCalls ?? '·'}, occupante nel prompt ${yes(T.tapTaken.occupantShown)} ${yes(T.tapTaken.ok)}`);
    if (T.pause) L.push(`- Pausa al tocco: ${T.pause.button ? `«${T.pause.button.text}» ${T.pause.button.w}×${T.pause.button.h}` : 'nessun bottone visibile'} → ${T.pause.opened ? 'aperta' : 'non aperta'} ${yes(T.pause.ok)}`);
    if (T.errors?.length) L.push(`- Errori: ${T.errors.join('; ')}`);
    L.push('');
  }
  if (all.perf) {
    const P = all.perf;
    L.push('## Prestazioni (G10)', '');
    if (P.windows) {
      L.push(`- Totale: \`hudMsPerFrame\` ${P.hudMsPerFrame} ms (stile ${P.styleMs}, layout ${P.layoutMs}, paint ${P.paintMs}, JS HUD ${P.hudJsMs} ms su ${P.frames} frame); attività lunghe ${P.longTasks.count} (max ${P.longTasks.maxMs} ms)`);
      for (const [k, w] of Object.entries(P.windows)) L.push(`- ${k}: ${w.frames} frame (p50 ${w.p50} ms), ${w.hudMsPerFrame} ms/frame · stile ${w.styleMs} · layout ${w.layoutMs} · paint ${w.paintMs} · JS ${w.hudJsMs} · legacy ${w.legacyMsPerFrame} ms/frame`);
    } else L.push(`- (formato precedente) ${JSON.stringify(P)}`);
    L.push('');
  }

  L.push('', '## Dettagli (prima viewport e 3440×1440)', '');
  for (const e of all.results) {
    for (const v of [vids[0], '3440x1440']) {
      const s = e.vps[v];
      if (!s) continue;
      L.push(`#### ${e.run}/${e.state} @ ${v} — copertura ${s.coverage}% · tavolo ${s.tableCovered}% · --va-s ${s.vp.s}${s.zones ? ` · zone ${s.zones.phase}/${s.zones.pose}` : ''}`);
      if (e.scripted) L.push(`- cattura scriptata: ${e.scripted}${e.meta ? ` (${JSON.stringify(e.meta)})` : ''}`);
      const hits = s.targets.filter((t) => t.frac > 0);
      if (hits.length) L.push(`- target coperti: ${hits.map((t) => `${t.id}${t.cls ? ` [${t.cls}]` : ''} ${t.frac}% (${Object.entries(t.by).map(([k, px]) => `${k} ${px}px²`).join(', ')})`).join('; ')}`);
      const off = s.targets.filter((t) => !t.onScreen);
      if (off.length) L.push(`- target fuori inquadratura: ${off.map((t) => t.id).join(', ')}`);
      const ov = s.overlaps.filter((x) => x.px > 64);
      if (ov.length) L.push(`- collisioni: ${ov.map((o) => `${o.pair} ${o.px}px²`).join('; ')}`);
      if (s.scrimFull) L.push(`- scrim a schermo intero: ${s.scrimFull} (${s.scrimFullEl}), composito ${s.scrimFullTotal}`);
      if (s.below.length) L.push(`- sotto soglia: ${dedupe(s.below.map((b) => `${b.panel}: “${b.text.slice(0, 24)}” ${b.px}px < ${b.min} (${b.rule ?? b.kind})`)).slice(0, 14).join('; ')}${s.below.length > 14 ? ` … (+${s.below.length - 14})` : ''}`);
      if (s.lowContrast.length) L.push(`- contrasto: ${dedupe(s.lowContrast.map((b) => `${b.panel}: “${b.text.slice(0, 24)}” ${b.p10}:1`)).slice(0, 12).join('; ')}${s.lowContrast.length > 12 ? ` … (+${s.lowContrast.length - 12})` : ''}`);
      const tr = [...s.truncated.map((t) => `${t.panel}: “${t.text.slice(0, 30)}”`), ...s.clippedTexts.map((t) => `${t.panel}: “${t.text.slice(0, 30)}” (tagliato)`)];
      if (tr.length) L.push(`- troncati: ${dedupe(tr).slice(0, 10).join('; ')}${tr.length > 10 ? ' …' : ''}`);
      if (s.duplicates.length) L.push(`- duplicati: ${s.duplicates.map((d) => `“${d.text.slice(0, 30)}” in ${d.panels.join(' + ')}`).join('; ')}`);
      if (s.allowedDupes?.length) L.push(`- doppioni ammessi: ${s.allowedDupes.map((d) => `“${d.text.slice(0, 20)}” (${d.rule})`).join('; ')}`);
      if (s.fontIssues?.length) L.push(`- font non caricati: ${s.fontIssues.map((f) => `${f.family} ${f.weight} ${f.style} (${f.reason}, ${f.count}× «${f.sample}»)`).join('; ')}`);
      if (s.multiline.length) L.push(`- testi su 3+ righe: ${s.multiline.map((m) => `${m.panel}: “${m.text.slice(0, 24)}” ${m.lines}`).join('; ')}`);
      if (s.netLine) L.push(`- riga di rete: ${s.netLine.tone ?? '·'} «${s.netLine.text}»`);
      L.push('');
    }
  }
  if (all.errors.length) L.push('## Errori di pagina', '', ...all.errors.map((x) => `- ${x}`), '');
  fs.writeFileSync(path.join(outDir, 'report.md'), L.join('\n'));
}
const dedupe = (a) => [...new Set(a)];

async function contactSheets(all) {
  for (const run of all.runs) {
    const entries = all.results.filter((e) => e.run === run);
    if (!entries.length) continue;
    const TW = 320;
    const rows = [];
    for (const e of entries) {
      const cells = [];
      for (const v of VPS) {
        const s = e.vps[v.id];
        if (!s) continue;
        const th = Math.round((TW * v.height) / v.width);
        cells.push({ input: await sharp(path.join(outDir, s.file)).resize(TW, th).toBuffer(), th });
      }
      if (!cells.length) continue;
      rows.push({ e, cells, h: Math.max(...cells.map((c) => c.th)) + 22 });
    }
    if (!rows.length) continue;
    const width = TW * VPS.length + 8 * (VPS.length + 1);
    const height = rows.reduce((a, r) => a + r.h + 8, 30);
    const comps = [];
    const labels = [];
    let y = 30;
    for (const r of rows) {
      labels.push(`<text x="8" y="${y + 15}" font-family="monospace" font-size="14" fill="#f2ede4">${r.e.state}${r.e.decision ? ' ◆' : ''}</text>`);
      r.cells.forEach((c, i) => comps.push({ input: c.input, left: 8 + i * (TW + 8), top: y + 20 }));
      y += r.h + 8;
    }
    const head = VPS.map((v, i) => `<text x="${8 + i * (TW + 8)}" y="20" font-family="monospace" font-size="14" fill="#b9b3a8">${v.id}</text>`).join('');
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${head}${labels.join('')}</svg>`);
    await sharp({ create: { width, height, channels: 3, background: '#0e0f12' } })
      .composite([...comps, { input: svg, left: 0, top: 0 }])
      .jpeg({ quality: 72 })
      .toFile(path.join(outDir, `sheet-${run}.jpg`));
  }
}

/* the probe JSONs living next to audit.json */
const PROBE_FILES = { perf: 'perf.json', reduced: 'reduced.json', gallery: 'gallery.json', touch: 'touch.json' };
function readProbeFiles(all) {
  for (const [k, f] of Object.entries(PROBE_FILES)) {
    const p = path.join(outDir, f);
    if (!all[k] && fs.existsSync(p)) {
      try {
        all[k] = JSON.parse(fs.readFileSync(p, 'utf8'));
      } catch {
        /* unreadable probe file: left out */
      }
    }
  }
}

/* ══════════════════════════════════════════════════════════════════════════ */
(async () => {
  if (mergeMode) {
    const parts = fs.readdirSync(outDir).filter((f) => /^audit-.+\.json$/.test(f)).sort();
    const all = { when: new Date().toISOString(), base, runs: [], results: [], errors: [], worst: null, perf: null, probes: {}, parts };
    const order = ['normal', 'worst', 'online'];
    for (const f of parts) {
      const a = JSON.parse(fs.readFileSync(path.join(outDir, f), 'utf8'));
      for (const r of a.runs) if (!all.runs.includes(r)) all.runs.push(r);
      all.base = a.base;
      // same truncation rule for captures taken before it was tightened
      const isTruncated = (t) => t.sw > t.cw + 1 || t.sh - t.ch > Math.max(4, 0.45 * (t.lh ?? Math.min(t.ch, 20)));
      for (const e of a.results) for (const v of Object.values(e.vps)) if (v.truncated) v.truncated = v.truncated.filter(isTruncated);
      all.results.push(...a.results);
      all.errors.push(...a.errors);
      if (a.worst) all.worst = a.worst;
      if (a.probes) Object.assign(all.probes, a.probes);
    }
    readProbeFiles(all);
    all.runs.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    // a re-take (--only) of a state replaces the earlier capture of the same run/state
    const byKey = new Map();
    for (const e of all.results) byKey.set(`${e.run}/${e.state}`, e);
    all.results = [...byKey.values()];
    const flow = [
      'title', 'lobby-form', 'gallery-grid', 'gallery-detail', 'modifier', 'turn-banner', 'mythic', 'dossier-p1-early', 'dossier-hover',
      'dossier-p2-early', 'quit', 'reveal-idle-mid', 'dossier-late', 'dossier-p2-late', 'team-open', 'swap', 'swap-picks', 'showdown',
      'showdown-impact', 'showdown-recoil', 'sudden', 'victory', 'lobby-waiting', 'online-dossier', 'online-warn', 'online-remote', 'online-notice',
    ];
    const fi = (st) => (flow.includes(st) ? flow.indexOf(st) : 99);
    all.results.sort((a, b) => order.indexOf(a.run) - order.indexOf(b.run) || fi(a.state) - fi(b.state));
    fs.writeFileSync(path.join(outDir, 'audit.json'), JSON.stringify(all, null, 1));
    writeReport(all);
    await contactSheets(all).catch((e) => log('contact sheet error', e.message));
    log(`merged ${parts.join(', ')}: ${all.results.length} captures, ${all.errors.length} errors → ${outDir}`);
    return;
  }
  const browser = await chromium.launch({ args: LAUNCH });
  const all = { when: new Date().toISOString(), base, runs: [], results: [], errors: [], worst: null, perf: null, probes: {} };
  let failed = false;
  const probe = async (name, file, fn) => {
    log(`probe ${name}`);
    try {
      const r = await fn();
      fs.writeFileSync(path.join(outDir, file), JSON.stringify(r, null, 2));
      log(`  → ${file}`);
      return r;
    } catch (err) {
      failed = true;
      all.errors.push(`${name}: ${err.message}`);
      log(`probe ${name} failed:`, err.message);
      return null;
    }
  };
  try {
    if (perfMode) {
      const r = await probe('perf', PROBE_FILES.perf, async () => {
        const p = await perfRun(browser);
        all.errors.push(...p.errors.map((x) => `perf: ${x}`));
        return p.perf;
      });
      all.perf = r;
    }
    if (reducedMode) all.reduced = await probe('reduced', PROBE_FILES.reduced, () => reducedRun(browser));
    if (galleryMode) all.gallery = await probe('gallery', PROBE_FILES.gallery, () => galleryProbeRun(browser));
    if (touchMode) all.touch = await probe('touch', PROBE_FILES.touch, () => touchRun(browser));
    if (captureRuns)
      for (const run of runs) {
        const shotDir = path.join(outDir, 'shots', run);
        fs.mkdirSync(shotDir, { recursive: true });
        const probes = { aspect: [] };
        all.probes[run] = probes;
        const ctx = { run, outDir, shotDir, results: all.results, errors: all.errors, speed: 1, probes };
        log(`run ${run}`);
        const page = await openGame(browser, ctx);
        try {
          if (run === 'normal') {
            const c = await normalContent(page);
            await titleAndGallery(page, ctx, { galleryGrid: true });
            const deck = new Array(14).fill(null);
            deck[0] = c.first;
            await localMatch(page, ctx, { seed: 7, deck, mythicFirst: true, cvd: true, scripted: true });
          } else if (run === 'worst') {
            const w = await worstContent(page);
            all.worst = w;
            log('worst content', JSON.stringify(w));
            await titleAndGallery(page, ctx, { lobbyName: WORST_NAMES[0], galleryId: w.longName });
            const deck = [];
            for (const id of w.team) deck.push(id, id);
            await localMatch(page, ctx, { seed: 11, deck, names: WORST_NAMES, modifier: w.modifier, plan: [0, 1, 2, 3, 4, 5, 6], mythicFirst: true, mirror: true, teamOpen: true });
          } else if (run === 'online') {
            await onlineRun(page, ctx);
          }
          const errs = await page.evaluate(() => window.__GAME.errors.slice());
          all.errors.push(...errs.map((x) => `${run}: ${x}`));
          all.runs.push(run);
        } catch (err) {
          failed = true;
          all.errors.push(`${run}: ${err.message}`);
          await page.screenshot({ path: path.join(outDir, `stuck-${run}.png`) }).catch(() => {});
          log(`run ${run} failed:`, err.message);
          all.runs.push(run);
        } finally {
          await page.close();
        }
      }
  } finally {
    await browser.close();
    if (captureRuns && tag) {
      fs.writeFileSync(path.join(outDir, `audit-${tag}.json`), JSON.stringify(all, null, 1));
      log(`done: ${all.results.length} captures, ${all.errors.length} errors → audit-${tag}.json`);
    } else if (captureRuns) {
      readProbeFiles(all);
      fs.writeFileSync(path.join(outDir, 'audit.json'), JSON.stringify(all, null, 1));
      writeReport(all);
      await contactSheets(all).catch((e) => log('contact sheet error', e.message));
      log(`done: ${all.results.length} captures, ${all.errors.length} errors → ${outDir}`);
    } else if (all.errors.length) log(`probe errors: ${all.errors.join(' | ')}`);
  }
  process.exit(failed ? 1 : 0);
})();
