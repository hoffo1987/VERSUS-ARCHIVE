#!/usr/bin/env node
/**
 * UI audit — the measured baseline (and, rerun unchanged, the final gate) of the HUD.
 *
 *   node scripts/ui-audit.cjs <outDir> [--base http://127.0.0.1:5173] [--axe <path/axe.min.js>]
 *                             [--runs normal,worst,online] [--vps all|1280x720,1920x1080] [--perf]
 *
 * Drives the real game (no mock-ups) through every phase and overlay — title, lobby, gallery, modifier,
 * turn banner, mythic reveal, dossier, quit dialog, final swap, showdown, sudden death, victory, online
 * warnings — at six viewports, and for each capture measures what the player actually sees:
 *   - the screen polygons of the 3D targets (14 slot wells, pedestal + revealed slab, duel slabs, duel
 *     points, the table) projected through the live camera, so HUD zones can be derived from them;
 *   - every HUD panel's "ink" (backgrounds, borders, glyph boxes — not transparent padding), its
 *     coverage of the screen and of the targets the player must see while deciding, panel collisions;
 *   - every visible text: real px size against the thresholds (11 px labels, 12 px reading text),
 *     truncation, lines, duplicates across panels;
 *   - contrast measured on the render: a second screenshot with the HUD text made transparent gives the
 *     pixels behind each text, composited with the text colour × its effective opacity (WCAG ratio, p10);
 *   - axe-core violations, keyboard focus order and visibility, touch-target sizes; colour-vision
 *     deficiency screenshots of the key states.
 * Runs: `normal` (seeded pvp match, a mythic first draw), `worst` (16-character player names, the
 * longest names / series of the roster, 6+ synergies, the longest modifier text, mirrored teams → sudden
 * death), `online` (lobby, a relay opponent with a 16-character name who drops, comes back and leaves).
 * Needs the dev server (`npm run dev`): the worst-case run imports /src modules to pick its content.
 * --perf: instead of the captures, Chrome traces of two scripted scenes (draft hover sweep, showdown)
 * → frame-time percentiles and the main-thread style/layout/paint cost (use `npm run preview`).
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
const VALUE_FLAGS = ['--base', '--axe', '--runs', '--vps', '--tag', '--only'];
const outDir = args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1])) ?? '/tmp/ui-audit';
const base = flag('--base', 'http://127.0.0.1:5173');
const axePath = flag('--axe', null);
const runs = flag('--runs', 'normal,worst,online').split(',');
const perfMode = args.includes('--perf');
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
const VPS = vpArg === 'all' ? ALL_VPS : ALL_VPS.filter((v) => vpArg.split(',').includes(v.id));
const LAUNCH = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
const WORST_NAMES = ['WWWWWWWWWWWWWWWW', 'MMMMMMMMMMMMMMMM'];
const log = (...m) => console.log(`[ui-audit ${new Date().toISOString().slice(11, 19)}]`, ...m);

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

  /* ── 3D targets projected through the live camera ── */
  const v = new THREE.Vector3();
  const proj = (x, y, z) => {
    v.set(x, y, z).project(cam);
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

  /* active targets of the capture: what the player must see right now */
  const targets = [];
  const T = opts.targets;
  const player = opts.player ?? (d.input && d.input.player !== undefined ? d.input.player : gs.turn);
  if (T === 'place') {
    team(player).forEach((c, i) => {
      if (!c) targets.push({ id: `slot P${player + 1}·${i + 1}`, poly: slotPoly(player, i) });
    });
    targets.push({ id: 'pedestal', poly: pedestalPoly() });
    if (pedSlab) targets.push({ id: 'pedestal slab', poly: pedSlab });
  } else if (T === 'swap') {
    for (let i = 0; i < 7; i++) targets.push({ id: `slot P${player + 1}·${i + 1}`, poly: slotPoly(player, i) });
  } else if (T === 'duel') {
    const idx = opts.duelIndex ?? 0;
    for (const p of [0, 1]) {
      const s = d.slabs[p][idx];
      const poly = s ? objPoly(s.group, null) : null;
      if (poly) {
        targets.push({ id: `duel slab P${p + 1}`, poly });
        projection[`duelSlabP${p + 1}`] = bboxOf(poly);
      }
    }
  } else if (T === 'stage') {
    targets.push({ id: 'pedestal', poly: pedestalPoly() });
    if (pedSlab) targets.push({ id: 'pedestal slab', poly: pedSlab });
  }
  const tableTarget = { id: 'table', poly: tablePoly() };

  /* ── HUD panels and their ink ── */
  const PANELS = [
    ['top', '.va-top'],
    ['ledger P1', '.va-ledger--p1'],
    ['ledger P2', '.va-ledger--p2'],
    ['dossier', '.va-dossier'],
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

  const inkOf = (root) => {
    const boxes = [];
    const scrims = [];
    const walk = (el) => {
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
    const by = {};
    const x0 = Math.max(0, Math.floor(bb.x / CELL));
    const x1 = Math.min(GW, Math.ceil((bb.x + bb.w) / CELL));
    const y0 = Math.max(0, Math.floor(bb.y / CELL));
    const y1 = Math.min(GH, Math.ceil((bb.y + bb.h) / CELL));
    for (let y = y0; y < y1; y++)
      for (let x = x0; x < x1; x++) {
        if (!inPoly(x * CELL + CELL / 2, y * CELL + CELL / 2, t.poly)) continue;
        cells++;
        const g = grid[y * GW + x];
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
    return { id: t.id, bbox: bb, px: cells * CELL * CELL, hitPx: hit * CELL * CELL, frac: cells ? hit / cells : 0, by, onScreen };
  };
  const targetHits = targets.map(hitOf);
  const table = hitOf(tableTarget);

  /* ── texts ── */
  const texts = [];
  const walker = document.createTreeWalker(document.getElementById('hud'), NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const raw = n.textContent.replace(/\s+/g, ' ').trim();
    if (!raw) continue;
    const el = n.parentElement;
    const op = effOpacity(el);
    if (op < 0.03) continue;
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
    const upper = s.textTransform === 'uppercase' || raw === raw.toUpperCase();
    const fam = s.fontFamily.toLowerCase();
    const px = parseFloat(s.fontSize);
    const label = upper && raw.length <= 40 && (fam.includes('mono') || fam.includes('oswald'));
    const kind = px >= 24 ? 'display' : label ? 'label' : 'reading';
    const min = kind === 'label' ? 11 : 12;
    let u = null;
    for (const r of vis) u = u ? { l: Math.min(u.l, r.l), t: Math.min(u.t, r.t), r: Math.max(u.r, r.r), b: Math.max(u.b, r.b) } : { ...r };
    texts.push({
      text: raw.slice(0, 60),
      panel: panelOf(el),
      px: r1(px),
      weight: s.fontWeight,
      family: fam.split(',')[0].replace(/["']/g, ''),
      kind,
      min,
      below: px < min - 0.05,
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
    if (op < 0.03) continue;
    const r = clip(inp.getBoundingClientRect(), clipOf(inp.parentElement));
    if (!r) continue;
    const s = cs(inp);
    const ph = !inp.value;
    const ps = ph ? getComputedStyle(inp, '::placeholder') : s;
    const raw = (inp.value || inp.placeholder || '').trim();
    if (!raw) continue;
    const px = parseFloat(s.fontSize);
    texts.push({
      text: (ph ? '[placeholder] ' : '[input] ') + raw,
      panel: panelOf(inp),
      px: r1(px),
      weight: s.fontWeight,
      family: s.fontFamily.toLowerCase().split(',')[0].replace(/["']/g, ''),
      kind: px >= 24 ? 'display' : 'reading',
      min: 12,
      below: px < 11.95,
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
    if (effOpacity(el) < 0.03) continue;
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

  /* duplicates: the same information shown by two panels at once */
  const seen = new Map();
  for (const t of texts) {
    const k = t.text.replace(/^\[(?:input|placeholder)\] /, '').toUpperCase().replace(/[·:—–\-/]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (k.length < 3 || !/[A-Z]{2}/.test(k) || !t.panel) continue;
    if (!seen.has(k)) seen.set(k, new Set());
    seen.get(k).add(t.panel);
  }
  // the two players' mirrored panels share their labels by design (PWR, SQUADRA…): only a third panel repeats
  const MIRROR = [['ledger P1', 'ledger P2'], ['duel P1', 'duel P2']];
  const isMirror = (set) => set.size === 2 && MIRROR.some(([a, b]) => set.has(a) && set.has(b));
  const duplicates = [...seen].filter(([, s]) => s.size > 1 && !isMirror(s)).map(([text, s]) => ({ text, panels: [...s] }));

  /* interactive targets (pointer / touch) */
  const interactive = [];
  for (const el of document.querySelectorAll('#hud button, #hud input, #hud .va-stat.is-free, #hud [data-id]')) {
    if (effOpacity(el) < 0.03) continue;
    const r = el.getBoundingClientRect();
    if (!clip(r, clipOf(el.parentElement))) continue;
    interactive.push({ panel: panelOf(el), text: (el.textContent || el.getAttribute('aria-label') || el.tagName).replace(/\s+/g, ' ').trim().slice(0, 32), w: r1(r.width), h: r1(r.height) });
  }

  return {
    vp: { w: W, h: H, s: getComputedStyle(document.documentElement).getPropertyValue('--va-s').trim() },
    phase: gs.phase,
    coverage: inkCells / (GW * GH),
    scrim: scrimCells / (GW * GH),
    panels: panelOut,
    overlaps,
    targets: targetHits,
    table,
    projection,
    texts,
    truncated,
    duplicates,
    interactive,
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

function summarise(m) {
  const texts = m.texts;
  const below = texts.filter((t) => t.below);
  const lowCr = texts.filter((t) => t.cr && t.cr.p10 < 4.5);
  return {
    vp: m.vp,
    phase: m.phase,
    coverage: Math.round(m.coverage * 1000) / 10,
    scrim: Math.round(m.scrim * 1000) / 10,
    tableCovered: Math.round(m.table.frac * 1000) / 10,
    tableBy: m.table.by,
    targets: m.targets.map((t) => ({ id: t.id, frac: Math.round(t.frac * 1000) / 10, hitPx: t.hitPx, by: t.by, onScreen: t.onScreen, bbox: t.bbox })),
    targetMax: m.targets.length ? Math.round(Math.max(...m.targets.map((t) => t.frac)) * 1000) / 10 : null,
    overlaps: m.overlaps,
    panels: m.panels,
    textCount: texts.length,
    minPx: texts.length ? Math.min(...texts.map((t) => t.px)) : null,
    below: below.map((t) => ({ panel: t.panel, text: t.text, px: t.px, min: t.min, kind: t.kind })),
    lowContrast: lowCr.map((t) => ({ panel: t.panel, text: t.text, p10: t.cr.p10, p50: t.cr.p50, px: t.px, color: t.color.map((x) => Math.round(x * 100) / 100), op: t.op })),
    minContrast: texts.some((t) => t.cr) ? Math.min(...texts.filter((t) => t.cr).map((t) => t.cr.p10)) : null,
    truncated: m.truncated,
    clippedTexts: texts.filter((t) => t.clipped).map((t) => ({ panel: t.panel, text: t.text })),
    multiline: texts.filter((t) => t.lines >= 3).map((t) => ({ panel: t.panel, text: t.text, lines: t.lines })),
    duplicates: m.duplicates,
    interactive: m.interactive,
    smallTargets: m.interactive.filter((x) => Math.min(x.w, x.h) < 24),
    touchTargets: m.interactive.filter((x) => Math.min(x.w, x.h) < 44),
    projection: m.projection,
    allTexts: texts.map((t) => ({ panel: t.panel, text: t.text, px: t.px, kind: t.kind, cr: t.cr && t.cr.p10 })),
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
    const entry = { run: ctx.run, state: name, decision: !!opts.decision, targets: opts.targets ?? null, vps: {} };
    for (const [k, vp] of VPS.entries()) {
      await page.setViewportSize({ width: vp.width, height: vp.height });
      await frames(page, 3);
      await page.waitForTimeout(120);
      if (opts.prep) {
        await page.evaluate(opts.prep);
        await page.waitForTimeout(330);
      }
      const m = await page.evaluate(measureInPage, { targets: opts.targets ?? null, duelIndex: opts.duelIndex ?? null, player: opts.player ?? null });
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
      const sum = summarise(m);
      sum.file = path.relative(ctx.outDir, file);
      if (k === 0) {
        sum.axe = await runAxe(page);
        if (opts.keyboard) sum.keyboard = await keyboardProbe(page);
        if (opts.cvd) sum.cvd = (await cvdShots(page, ctx.shotDir, `${name}@${vp.id}`)).map((f) => path.relative(ctx.outDir, f));
      }
      entry.vps[vp.id] = sum;
    }
    await page.setViewportSize({ width: VPS[0].width, height: VPS[0].height });
    await frames(page, 2);
    await page.evaluate((s) => {
      window.__VA.gsap.globalTimeline.timeScale(s);
    }, ctx.speed);
    ctx.results.push(entry);
    log(`  ✓ ${ctx.run}/${name} (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
    return entry;
  };
}

async function openGame(browser, ctx, query = '') {
  const page = await browser.newPage({ viewport: { width: VPS[0].width, height: VPS[0].height }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => ctx.errors.push(`pageerror: ${e.message}`));
  await page.goto(`${base}/?webgl&q=high${query}`, { waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => window.__GAME && window.__GAME.ready, null, { timeout: 180000 });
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
  return page.evaluate(async () => {
    const R = await import('/src/data/roster.ts');
    const S = await import('/src/game/synergy.ts');
    const M = await import('/src/game/rules.ts');
    const ROSTER = R.ROSTER;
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
        const syn = S.computeTeamSynergy([...team, c]);
        const longLabel = Math.max(0, ...syn.links.map((l) => l.label.length));
        const score = syn.links.length * 10000 + longLabel * 100 + c.name.length;
        if (score > bestScore) {
          bestScore = score;
          best = c;
        }
      }
      team.push(best);
    }
    const syn = S.computeTeamSynergy(team);
    const mods = Object.values(M.MODIFIERS).sort((a, b) => b.blurb.length - a.blurb.length);
    return {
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
  return page.evaluate(async () => {
    const R = await import('/src/data/roster.ts');
    const myth = R.ROSTER.find((c) => c.rarity === 'mythic' && c.id.includes('gojo')) ?? R.ROSTER.find((c) => c.rarity === 'mythic' && c.vfx.mythicCinematicId);
    return { first: myth.id };
  });
}

/* ── a local pvp match, captured at every phase ── */
async function localMatch(page, ctx, cfg) {
  const capture = makeCapture(page, ctx);
  await page.evaluate(async (c) => {
    const VA = window.__VA;
    const d = VA.director;
    const gs = d.gs;
    const R = await import('/src/data/roster.ts');
    const orig = gs.newMatch;
    gs.newMatch = function (o) {
      gs.newMatch = orig;
      orig.call(gs, { ...o, names: c.names ?? o.names, modifier: c.modifier ?? o.modifier });
      c.deck.forEach((id, i) => {
        if (id) gs.deck.main[i] = R.getCharacter(id);
      });
    };
    void d.startMatch('pvp', { seed: c.seed });
    d.autoSkipEntrances = !c.mythicFirst;
  }, cfg);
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
      if ([0, 1, 2, 10, 11].includes(st.draw) && !done.has(`settled-${st.draw}`)) {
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
      // the rest of the showdown is not measured: hurry (a mirrored match still needs its sudden-death stamp)
      ctx.speed = cfg.mirror ? 1.6 : 3;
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
    const b = document.querySelector(`[data-id="${i}"]`);
    b.scrollIntoView({ block: 'center' });
    b.click();
  }, id);
  await page.waitForTimeout(600);
  await page.waitForFunction(() => !window.__VA.entrance.active, null, { timeout: 30000 }).catch(() => {});
  await page.waitForTimeout(800);
  await capture('gallery-detail', { targets: 'stage' });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1500);
}

/* ── online: lobby, a relay opponent who drops, comes back and leaves ── */
async function onlineRun(page, ctx) {
  const WebSocket = require('ws');
  const capture = makeCapture(page, ctx);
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
  const opp = await connect({ type: 'join', v: 1, room, name: WORST_NAMES[1] });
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
  const toast = `window.__VA.hud.toast('<b>${oppName}</b> si è disconnesso · la partita lo aspetta', '#E6B84C')`;
  await capture('online-warn', { targets: 'place', decision: true, prep: toast });
  const slot = await page.evaluate(() => window.__VA.director.gs.freeSlots(window.__VA.director.input.player)[0]);
  await page.keyboard.press(String(slot + 1));
  await page.waitForFunction(() => {
    const gs = window.__VA.director.gs;
    return gs.drawIndex === 1 && gs.phase === 'DRAFT_PLACE';
  }, null, { timeout: 90000 });
  await settle(page);
  await capture('online-remote', { targets: 'stage', prep: toast });
  const back = await connect({ type: 'hello', v: 1, room, token: opp.token, since: 0 });
  await page.waitForTimeout(800);
  back.ws.send(JSON.stringify({ type: 'append', cid: 'audit-bye', body: { k: 'bye' } }));
  await page.waitForFunction(() => /INTERROTTA/.test(document.querySelector('.va-modal:not(.va-hidden)')?.textContent ?? ''), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  await capture('online-notice', { keyboard: true });
  back.ws.close();
  await page.click('.va-modal button').catch(() => {});
  await page.waitForTimeout(800);
}

/* ══════════════════════════════════════════════════════════════════════════
   Perf: Chrome trace of two scripted scenes
   ══════════════════════════════════════════════════════════════════════════ */
async function perfRun(browser) {
  const ctx = { errors: [] };
  const page = await openGame(browser, ctx, '&seed=7');
  const out = {};
  const scene = async (name, seconds, drive) => {
    await page.evaluate(() => {
      window.__perfTimes = [];
      const f = (t) => {
        window.__perfTimes.push(t);
        if (window.__perfTimes.length < 100000 && !window.__perfStop) requestAnimationFrame(f);
      };
      window.__perfStop = false;
      requestAnimationFrame(f);
    });
    await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink.user_timing'] });
    const until = Date.now() + seconds * 1000;
    await drive(until);
    const buf = await browser.stopTracing();
    const times = await page.evaluate(() => {
      window.__perfStop = true;
      return window.__perfTimes;
    });
    const trace = JSON.parse(buf.toString());
    const events = trace.traceEvents ?? trace;
    const sum = {};
    for (const e of events) {
      if (e.ph !== 'X' || !e.dur) continue;
      if (['UpdateLayoutTree', 'Layout', 'Paint', 'PrePaint', 'Layerize', 'HitTest', 'ParseHTML', 'UpdateLayerTree', 'CompositeLayers', 'RecalculateStyles'].includes(e.name)) sum[e.name] = (sum[e.name] ?? 0) + e.dur / 1000;
    }
    const dts = [];
    for (let i = 1; i < times.length; i++) dts.push(times[i] - times[i - 1]);
    dts.sort((a, b) => a - b);
    const q = (f) => Math.round(dts[Math.min(dts.length - 1, Math.floor(f * dts.length))] * 10) / 10;
    const frames = dts.length;
    const styleLayout = Object.values(sum).reduce((a, b) => a + b, 0);
    out[name] = {
      frames,
      p50: q(0.5),
      p95: q(0.95),
      p99: q(0.99),
      mean: Math.round((dts.reduce((a, b) => a + b, 0) / Math.max(1, frames)) * 10) / 10,
      mainThreadMs: Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, Math.round(v * 10) / 10])),
      hudMsPerFrame: Math.round((styleLayout / Math.max(1, frames)) * 100) / 100,
    };
    log(`perf ${name}:`, JSON.stringify(out[name]));
  };
  await page.evaluate(() => {
    const d = window.__VA.director;
    void d.startMatch('pvp', { seed: 7 });
    d.autoSkipEntrances = true;
  });
  await page.waitForSelector('.va-modal:not(.va-hidden) .va-card', { timeout: 60000 });
  await page.click('.va-modal');
  await page.waitForFunction(() => window.__VA.director.input.kind === 'place', null, { timeout: 120000 });
  await page.waitForTimeout(1500);
  // scene 1: draft — the pointer sweeps the free slots (3D hover → dossier column highlight)
  const pts = await page.evaluate(() => {
    const VA = window.__VA;
    const v = new VA.THREE.Vector3();
    return VA.sm.slots[0].map((s) => {
      v.copy(s.center).project(VA.sm.rig.camera);
      return [(v.x * 0.5 + 0.5) * innerWidth, (-v.y * 0.5 + 0.5) * innerHeight];
    });
  });
  await scene('draft-hover', 8, async (until) => {
    let i = 0;
    while (Date.now() < until) {
      const [x, y] = pts[i++ % pts.length];
      await page.mouse.move(x, y, { steps: 4 });
      await page.waitForTimeout(140);
    }
  });
  await page.mouse.move(5, 5);
  // place the whole draft, pass both swaps, then trace the showdown
  await page.evaluate(() => {
    window.__VA.gsap.globalTimeline.timeScale(3);
  });
  for (;;) {
    const st = await status(page);
    if (st.phase === 'SHOWDOWN') break;
    if (st.input === 'place') {
      const s = await page.evaluate(() => window.__VA.director.gs.freeSlots(window.__VA.director.input.player)[0]);
      await page.keyboard.press(String(s + 1));
    } else if (st.input === 'swap') await page.keyboard.press('p');
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => {
    window.__VA.gsap.globalTimeline.timeScale(1);
  });
  await page.waitForFunction(() => window.__VA.director.gs.rounds.length >= 1, null, { timeout: 60000 });
  await scene('showdown', 8, async (until) => {
    while (Date.now() < until) await page.waitForTimeout(200);
  });
  await page.close();
  return { perf: out, errors: ctx.errors };
}

/* ══════════════════════════════════════════════════════════════════════════
   Report
   ══════════════════════════════════════════════════════════════════════════ */
function writeReport(all) {
  const L = [];
  const vids = VPS.map((v) => v.id);
  const row = (cells) => `| ${cells.join(' | ')} |`;
  const table = (title, fn, note = '') => {
    L.push(`### ${title}`, '');
    if (note) L.push(note, '');
    L.push(row(['run / stato', ...vids]), row(['---', ...vids.map(() => '---:')]));
    for (const e of all.results) L.push(row([`${e.run} / ${e.state}${e.decision ? ' ◆' : ''}`, ...vids.map((v) => (e.vps[v] ? fn(e.vps[v], e) : '—'))]));
    L.push('');
  };
  L.push(`# UI audit — ${all.when}`, '', `Base: \`${all.base}\` · viewport: ${vids.join(', ')} · run: ${all.runs.join(', ')} · ◆ = fase di decisione`, '');
  if (all.worst) L.push(`Contenuto caso peggiore: nomi giocatore \`${WORST_NAMES.join('` / `')}\`; squadra ${all.worst.names.join('; ')}; sinergie (${all.worst.links.length}): ${all.worst.links.join(', ')}; modificatore \`${all.worst.modifier}\`.`, '');
  table('Copertura HUD (% schermo, inchiostro reale)', (s) => `${s.coverage}`);
  table('Tavolo coperto dall’HUD (% della sagoma proiettata del tavolo)', (s) => `${s.tableCovered}`);
  table('Target 3D attivi coperti (max % su un target)', (s) => (s.targetMax === null ? '·' : `${s.targetMax}`), 'Target: slot liberi del giocatore di turno + piedistallo + lastra (draft); i 7 slot di chi scambia (swap); le due lastre (duello).');
  table('Collisioni tra pannelli (coppie con > 64 px²)', (s) => {
    const o = s.overlaps.filter((x) => x.px > 64);
    return o.length ? `${o.length} (${Math.max(...o.map((x) => x.px))} px²)` : '0';
  });
  table('Testi sotto soglia (n · px minimo)', (s) => (s.below.length ? `${s.below.length} · ${Math.min(...s.below.map((b) => b.px))}` : `0 · ${s.minPx ?? '·'}`), 'Soglie: label maiuscole mono/condensed 11 px, testo da leggere 12 px.');
  table('Contrasto < 4,5:1 sul render (n · p10 minimo)', (s) => `${s.lowContrast.length} · ${s.minContrast ?? '·'}`);
  table('Testi troncati / tagliati', (s) => `${s.truncated.length + s.clippedTexts.length}`);
  table('Informazioni duplicate tra pannelli', (s) => `${s.duplicates.length}`);
  table('Bersagli interattivi < 24 px (< 44 px)', (s) => `${s.smallTargets.length} (${s.touchTargets.length})`);

  L.push('### axe-core (1280×720)', '');
  for (const e of all.results) {
    const a = e.vps[vids[0]]?.axe;
    if (!a) continue;
    L.push(`- **${e.run}/${e.state}**: ${a.violations.length ? a.violations.map((v) => `\`${v.id}\` (${v.impact}, ${v.nodes})`).join(', ') : 'nessuna violazione'}${a.incomplete.length ? ` · da verificare: ${a.incomplete.map((v) => v.id).join(', ')}` : ''}`);
  }
  L.push('', '### Tastiera (Tab ×10, 1280×720)', '');
  for (const e of all.results) {
    const k = e.vps[vids[0]]?.keyboard;
    if (!k) continue;
    const seq = k.map((x) => (x.tag === 'BODY' ? '∅' : `${x.text || x.tag}${x.visible ? '' : ' (invisibile)'}${x.ring ? '' : ' (senza anello)'}`));
    L.push(`- **${e.run}/${e.state}**: ${seq.join(' → ')}`);
  }

  L.push('', '## Dettagli (1280×720 e 3440×1440)', '');
  for (const e of all.results) {
    for (const v of [vids[0], '3440x1440']) {
      const s = e.vps[v];
      if (!s) continue;
      L.push(`#### ${e.run}/${e.state} @ ${v} — copertura ${s.coverage}% · tavolo ${s.tableCovered}% · --va-s ${s.vp.s}`);
      const hits = s.targets.filter((t) => t.frac > 0);
      if (hits.length) L.push(`- target coperti: ${hits.map((t) => `${t.id} ${t.frac}% (${Object.entries(t.by).map(([k, px]) => `${k} ${px}px²`).join(', ')})`).join('; ')}`);
      const off = s.targets.filter((t) => !t.onScreen);
      if (off.length) L.push(`- target fuori inquadratura: ${off.map((t) => t.id).join(', ')}`);
      const ov = s.overlaps.filter((x) => x.px > 64);
      if (ov.length) L.push(`- collisioni: ${ov.map((o) => `${o.pair} ${o.px}px²`).join('; ')}`);
      if (s.below.length) L.push(`- sotto soglia: ${dedupe(s.below.map((b) => `${b.panel}: “${b.text.slice(0, 24)}” ${b.px}px`)).slice(0, 14).join('; ')}${s.below.length > 14 ? ` … (+${s.below.length - 14})` : ''}`);
      if (s.lowContrast.length) L.push(`- contrasto: ${dedupe(s.lowContrast.map((b) => `${b.panel}: “${b.text.slice(0, 24)}” ${b.p10}:1`)).slice(0, 12).join('; ')}${s.lowContrast.length > 12 ? ` … (+${s.lowContrast.length - 12})` : ''}`);
      const tr = [...s.truncated.map((t) => `${t.panel}: “${t.text.slice(0, 30)}”`), ...s.clippedTexts.map((t) => `${t.panel}: “${t.text.slice(0, 30)}” (tagliato)`)];
      if (tr.length) L.push(`- troncati: ${dedupe(tr).slice(0, 10).join('; ')}${tr.length > 10 ? ' …' : ''}`);
      if (s.duplicates.length) L.push(`- duplicati: ${s.duplicates.map((d) => `“${d.text.slice(0, 30)}” in ${d.panels.join(' + ')}`).join('; ')}`);
      if (s.multiline.length) L.push(`- testi su 3+ righe: ${s.multiline.map((m) => `${m.panel}: “${m.text.slice(0, 24)}” ${m.lines}`).join('; ')}`);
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
      rows.push({ e, cells, h: Math.max(...cells.map((c) => c.th)) + 22 });
    }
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

/* ══════════════════════════════════════════════════════════════════════════ */
(async () => {
  if (mergeMode) {
    const parts = fs.readdirSync(outDir).filter((f) => /^audit-.+\.json$/.test(f)).sort();
    const all = { when: new Date().toISOString(), base, runs: [], results: [], errors: [], worst: null, perf: null, parts };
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
    }
    all.runs.sort((a, b) => order.indexOf(a) - order.indexOf(b));
    // a re-take (--only) of a state replaces the earlier capture of the same run/state
    const byKey = new Map();
    for (const e of all.results) byKey.set(`${e.run}/${e.state}`, e);
    all.results = [...byKey.values()];
    const flow = ['title', 'lobby-form', 'gallery-grid', 'gallery-detail', 'modifier', 'turn-banner', 'mythic', 'dossier-p1-early', 'dossier-hover', 'dossier-p2-early', 'quit', 'dossier-late', 'dossier-p2-late', 'swap', 'swap-picks', 'showdown', 'sudden', 'victory', 'lobby-waiting', 'online-dossier', 'online-warn', 'online-remote', 'online-notice'];
    const fi = (st) => (flow.includes(st) ? flow.indexOf(st) : 99);
    all.results.sort((a, b) => order.indexOf(a.run) - order.indexOf(b.run) || fi(a.state) - fi(b.state));
    fs.writeFileSync(path.join(outDir, 'audit.json'), JSON.stringify(all, null, 1));
    writeReport(all);
    await contactSheets(all).catch((e) => log('contact sheet error', e.message));
    log(`merged ${parts.join(', ')}: ${all.results.length} captures, ${all.errors.length} errors → ${outDir}`);
    return;
  }
  const browser = await chromium.launch({ args: LAUNCH });
  const all = { when: new Date().toISOString(), base, runs: [], results: [], errors: [], worst: null, perf: null };
  let failed = false;
  try {
    if (perfMode) {
      const r = await perfRun(browser);
      all.perf = r.perf;
      all.errors.push(...r.errors);
      fs.writeFileSync(path.join(outDir, 'perf.json'), JSON.stringify(all.perf, null, 2));
      return;
    }
    for (const run of runs) {
      const shotDir = path.join(outDir, 'shots', run);
      fs.mkdirSync(shotDir, { recursive: true });
      const ctx = { run, outDir, shotDir, results: all.results, errors: all.errors, speed: 1 };
      log(`run ${run}`);
      const page = await openGame(browser, ctx);
      try {
        if (run === 'normal') {
          const c = await normalContent(page);
          await titleAndGallery(page, ctx, { galleryGrid: true });
          const deck = new Array(14).fill(null);
          deck[0] = c.first;
          await localMatch(page, ctx, { seed: 7, deck, mythicFirst: true, cvd: true });
        } else if (run === 'worst') {
          const w = await worstContent(page);
          all.worst = w;
          log('worst content', JSON.stringify(w));
          await titleAndGallery(page, ctx, { lobbyName: WORST_NAMES[0], galleryId: w.longName });
          const deck = [];
          for (const id of w.team) deck.push(id, id);
          await localMatch(page, ctx, { seed: 11, deck, names: WORST_NAMES, modifier: w.modifier, plan: [0, 1, 2, 3, 4, 5, 6], mythicFirst: true, mirror: true });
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
    if (!perfMode && tag) {
      fs.writeFileSync(path.join(outDir, `audit-${tag}.json`), JSON.stringify(all, null, 1));
      log(`done: ${all.results.length} captures, ${all.errors.length} errors → audit-${tag}.json`);
    } else if (!perfMode) {
      fs.writeFileSync(path.join(outDir, 'audit.json'), JSON.stringify(all, null, 1));
      writeReport(all);
      await contactSheets(all).catch((e) => log('contact sheet error', e.message));
      log(`done: ${all.results.length} captures, ${all.errors.length} errors → ${outDir}`);
    }
  }
  process.exit(failed ? 1 : 0);
})();
