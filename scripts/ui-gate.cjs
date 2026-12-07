#!/usr/bin/env node
/**
 * UI gate — the verdict of docs/UI-DESIGN.md §11.2 (G0–G17) on a new ui-audit measure, and the «foglio prima/dopo»
 * against the measured baseline (docs/UI-BASELINE.md, docs/ui-audit/baseline/). Nothing is re-measured here: every
 * number comes from the files below.
 *
 *   node scripts/ui-gate.cjs <newAuditDir | audit.json[.gz]> [--out DIR]
 *        [--baseline docs/ui-audit/baseline] [--baseline-shots DIR] [--new-shots DIR] [--before-extra DIR]
 *        [--perf-before perf.json] [--perf-after perf.json] [--perf-tol MS]
 *        [--kbd kbd.json] [--kbd-before kbd.json]
 *        [--tests flow-test=pass,quit-test=pass,online-e2e=pass | tests.json]
 *        [--tablet supported|unsupported] [--src src] [--base-commit 1c6d380]
 *        [--map new=old,new=old~] [--states run/state,…] [--no-sheets] [--strict]
 *
 * Reads
 *   - <newAuditDir>: audit.json (or audit.json.gz, or the audit-<tag>.json parts of `ui-audit --tag` runs, merged
 *     here like `--merge` does), the probe files next to it — perf.json, reduced.json, gallery.json, touch.json (or
 *     the same objects embedded in audit.json) — and kbd.json of scripts/kbd-flow.cjs (also <dir>/kbd/kbd.json);
 *   - the baseline (--baseline): audit.json.gz + summary.json + perf.json, written by the ui-audit of the baseline
 *     (no zones, no P0/P1 classes, no probes: what a side does not measure becomes N.A. with its reason);
 *     --before-extra DIR adds a new-ui-audit measure of the OLD build (aspect, mutations, duel digits, fonts, perf,
 *     gallery, touch, reduced) to the «prima» column where the baseline has no such measure;
 *   - src/ui of the working tree and of the baseline commit (git) for the static checks: `backdrop-filter` (G10),
 *     `innerHTML` (G11, information only: the runtime counter of the HUD registry is the gate).
 * Writes into --out (default <newAuditDir>/gate)
 *   - gate.json, gate.md: each criterion G0–G17 with value, threshold, worst offender (state, viewport, element)
 *     and PASS / FAIL / N.A. (N.A. = not measured or not applicable, always with its reason);
 *   - before-after.md: «foglio prima/dopo» (italiano) per viewport and per criterion with deltas, the issues 1–10
 *     of docs/UI-BASELINE.md with their status now, the state map old → new, links to the contact sheets;
 *   - compare-1280x720.jpg, compare-1920x1080.jpg (+ compare-cvd-1280x720.jpg): baseline left, new right.
 * A criterion is PASS only when every required part of it was measured and passed; FAIL as soon as one measured
 * part fails; N.A. when a required part is missing and nothing measured fails.
 * Exit code: 0 no criterion FAILs (with --strict: and none is N.A.), 1 otherwise, 2 bad input or crash.
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { execFileSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const TOOL = { name: 'ui-gate', version: 1 };

/* ══════════════════════════════════════════════════════════════════════════
   CLI
   ══════════════════════════════════════════════════════════════════════════ */
const USAGE = `usage: node scripts/ui-gate.cjs <newAuditDir|audit.json[.gz]> [--out DIR] [--baseline DIR]
  [--baseline-shots DIR] [--new-shots DIR] [--before-extra DIR] [--perf-before F] [--perf-after F] [--perf-tol MS]
  [--kbd F] [--kbd-before F] [--tests name=pass,… | F.json] [--tablet supported|unsupported] [--src DIR]
  [--base-commit SHA] [--map new=old,…] [--states run/state,…] [--no-sheets] [--strict]`;
const VALUE_FLAGS = new Set([
  '--out', '--baseline', '--baseline-shots', '--new-shots', '--before-extra', '--perf-before', '--perf-after', '--perf-tol',
  '--kbd', '--kbd-before', '--tests', '--tablet', '--src', '--base-commit', '--map', '--states',
]);
const opt = {};
const pos = [];
{
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) {
      pos.push(a);
      continue;
    }
    const eq = a.indexOf('=');
    const k = eq > 0 ? a.slice(0, eq) : a;
    if (VALUE_FLAGS.has(k)) opt[k] = eq > 0 ? a.slice(eq + 1) : argv[++i];
    else opt[k] = true;
  }
}
if (opt['--help'] || !pos.length) {
  console.log(USAGE);
  process.exit(pos.length || opt['--help'] ? 0 : 2);
}
const log = (...m) => console.log('[ui-gate]', ...m);
const warn = (...m) => console.warn('[ui-gate] !', ...m);

/* ══════════════════════════════════════════════════════════════════════════
   The gate of docs/UI-DESIGN.md §9 / §11.2
   ══════════════════════════════════════════════════════════════════════════ */
const VPS = [
  { id: '1280x720', w: 1280, h: 720, label: '1280×720' },
  { id: '1366x768', w: 1366, h: 768, label: '1366×768' },
  { id: '1920x1080', w: 1920, h: 1080, label: '1920×1080' },
  { id: '2560x1440', w: 2560, h: 1440, label: '2560×1440' },
  { id: '3440x1440', w: 3440, h: 1440, label: '3440×1440' },
  { id: 'tablet-1180x820', w: 1180, h: 820, label: 'tablet' },
];
const VP_IDS = VPS.map((v) => v.id);
const vpLabel = (id) => VPS.find((v) => v.id === id)?.label ?? id;
const RUNS = ['normal', 'worst', 'online'];
const LIM = {
  overlapPx: 64, // G1
  p0Px: 0, // G2, camera still
  p1Pct: 5, // G2
  transitionPct: 2, // G2, reveal → idle and the recoil
  contrast: 4.5, // G4
  tableCovered: 10, // G5 (§9)
  scrimFull: 0.4, // G5
  veil: 0, // G5: «0 veli negli stati ◆»
  digits: 0.5, // G13
  mutations: 40, // G11, per decision
  matchTime: 0.05, // G12
  perfTol: Number.isFinite(Number(opt['--perf-tol'])) ? Number(opt['--perf-tol']) : 0, // G10, ms/frame
};
/* screen-coverage limit per state class (§9 «Altri limiti»); `scrim` adds scrimFull ≤ 0,4 */
const CLASSES = {
  decision: { limit: 18, label: '◆ decisione (piazzamento, swap, vittoria, online)' },
  team: { limit: 18, label: 'Squadra · S aperta (team-open)' },
  watch: { limit: 18, label: 'attesa CPU / remoto (come una decisione)' },
  reveal: { limit: 8, label: 'reveal standard (turno, reveal → idle)' },
  showdown: { limit: 12, label: 'showdown e sudden death' },
  mythic: { limit: 6, label: 'cinematica mythic' },
  pause: { limit: 18, scrim: true, label: 'pausa e avvisi' },
  notice: { limit: 18, scrim: true, label: 'modificatore (Targa nel foglio modale)' },
  gallery: { limit: 35, label: 'galleria' },
  title: { limit: 35, label: 'titolo e lobby (colonna sinistra)' },
};
const STATE_CLASS = {
  title: 'title',
  'lobby-form': 'title',
  'lobby-waiting': 'title',
  'gallery-grid': 'gallery',
  'gallery-detail': 'gallery',
  modifier: 'notice',
  'turn-banner': 'reveal',
  'reveal-idle-mid': 'reveal',
  mythic: 'mythic',
  'dossier-p1-early': 'decision',
  'dossier-hover': 'decision',
  'dossier-p2-early': 'decision',
  'dossier-late': 'decision',
  'dossier-p2-late': 'decision',
  swap: 'decision',
  'swap-picks': 'decision',
  victory: 'decision',
  'online-dossier': 'decision',
  'online-warn': 'decision',
  'team-open': 'team',
  'online-remote': 'watch',
  quit: 'pause',
  'online-notice': 'pause',
  showdown: 'showdown',
  sudden: 'showdown',
  'showdown-impact': 'showdown',
  'showdown-recoil': 'showdown',
};
const classOf = (e) => STATE_CLASS[e.state] ?? (e.decision ? 'decision' : 'other');
/* G2: camera still → P0 = 0 px²; transitions → ≤ 2% */
const STILL_DUEL = new Set(['showdown', 'sudden', 'showdown-impact']);
const TRANSITION = new Set(['reveal-idle-mid', 'showdown-recoil']);
const SCRIPTED = ['reveal-idle-mid', 'showdown-impact', 'showdown-recoil'];
const FLASH = ['mythic', 'showdown-impact'];
/* states the gate expects (G5 «stati richiesti»): run/state */
const REQUIRED_STATES = ['worst/team-open', 'worst/dossier-p1-early', 'worst/swap', 'worst/victory', 'worst/mythic', 'worst/turn-banner', 'worst/showdown', 'worst/sudden', 'worst/quit', 'normal/gallery-grid', 'worst/title', 'online/online-warn', 'online/online-notice'];

/* new state → baseline state (identity when absent). `approx` marks a stand-in, not the same instant. */
const STATE_MAP = {
  'team-open': { old: 'dossier-late', approx: 'nel baseline le squadre erano sempre visibili nei ledger: lo stato più vicino è il dossier di fine draft' },
  'showdown-impact': { old: 'showdown', approx: 'il baseline non ha catture scriptate: showdown dopo il timbro' },
  'showdown-recoil': { old: 'showdown', approx: 'il baseline non ha catture scriptate: showdown dopo il timbro' },
  'reveal-idle-mid': { old: null, approx: 'stato nuovo (§8.4 punto 10), nessun equivalente nel baseline' },
};
if (typeof opt['--map'] === 'string')
  for (const kv of opt['--map'].split(',')) {
    const [n, o] = kv.split('=');
    if (!n) continue;
    const approx = o && o.endsWith('~');
    STATE_MAP[n.trim()] = { old: o ? o.replace(/~$/, '').trim() || null : null, approx: approx ? 'corrispondenza indicata a mano (≈)' : null };
  }
const mapState = (state) => (state in STATE_MAP ? STATE_MAP[state] : { old: state, approx: null });
/* panel names that changed meaning (labels only) */
const PANEL_NOTE = { 'ledger P1': 'ledger P1 (abolito: ora Squadra · S)', 'ledger P2': 'ledger P2 (abolito: ora Squadra · S)', team: 'Squadra · S' };

/* contact sheets: fixed pairs (run/state of the new measure) */
const SHEET_STATES =
  typeof opt['--states'] === 'string'
    ? opt['--states'].split(',').map((s) => s.trim()).filter(Boolean)
    : [
        'normal/title', 'normal/gallery-detail', 'normal/modifier', 'normal/turn-banner', 'normal/mythic', 'normal/dossier-p1-early',
        'normal/dossier-hover', 'normal/reveal-idle-mid', 'normal/quit', 'normal/swap-picks', 'normal/showdown', 'normal/showdown-impact',
        'normal/victory', 'worst/dossier-late', 'worst/team-open', 'worst/swap', 'worst/sudden', 'worst/victory', 'online/online-warn',
        'online/online-notice',
      ];
const CVD_STATES = ['normal/dossier-p1-early', 'normal/showdown', 'normal/victory'];

/* ══════════════════════════════════════════════════════════════════════════
   Formatting (Italian numbers in the .md files; raw numbers in gate.json)
   ══════════════════════════════════════════════════════════════════════════ */
const isNum = (x) => typeof x === 'number' && Number.isFinite(x);
function it(x, d = 1) {
  if (x === null || x === undefined || (typeof x === 'number' && !Number.isFinite(x))) return '—';
  if (typeof x !== 'number') return String(x);
  const f = 10 ** d;
  const v = Math.round(x * f) / f;
  const [ip, fp] = String(Math.abs(v)).split('.');
  const g = ip.length > 4 ? ip.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') : ip;
  return `${v < 0 ? '−' : ''}${g}${fp ? `,${fp}` : ''}`;
}
const r1 = (x) => Math.round(x * 10) / 10;
const r2 = (x) => Math.round(x * 100) / 100;
const mdEsc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const rel = (p) => {
  if (!p) return '—';
  const r = path.relative(ROOT, p);
  return r && !r.startsWith('..') ? r : p;
};
const ICON = { PASS: '✓ PASS', FAIL: '✕ FAIL', 'N.A.': '· N.A.', INFO: 'ℹ' };
/** «prima → dopo (Δ ✓/✗)»: ✓ = migliora, ✗ = peggiora */
function delta(b, n, better = 'lower', d = 1) {
  if (!isNum(b) || !isNum(n)) return '';
  const x = Math.round((n - b) * 10 ** d) / 10 ** d;
  if (x === 0) return '=';
  const good = better === 'lower' ? x < 0 : better === 'higher' ? x > 0 : null;
  return `${x > 0 ? '+' : ''}${it(x, d)}${good === null ? '' : good ? ' ✓' : ' ✗'}`;
}
const pair = (b, n, better, d = 1) => {
  if (b === undefined && n === undefined) return '—';
  const dl = delta(b, n, better, d);
  return `${it(b, d)} → ${it(n, d)}${dl ? ` (${dl})` : ''}`;
};
const wstr = (w) => {
  if (!w) return '—';
  const at = w.run ? `${w.run}/${w.state}` : w.state ?? '';
  return `${at}${w.vp ? ` @ ${vpLabel(w.vp)}` : ''}${w.element ? ` · ${w.element}` : ''}`;
};

/* ══════════════════════════════════════════════════════════════════════════
   Loading
   ══════════════════════════════════════════════════════════════════════════ */
function parseJsonFile(p) {
  let buf;
  try {
    buf = fs.readFileSync(p);
  } catch {
    return null;
  }
  try {
    return JSON.parse((p.endsWith('.gz') ? zlib.gunzipSync(buf) : buf).toString('utf8'));
  } catch (e) {
    warn(`${p}: ${e.message}`);
    return null;
  }
}
const exists = (p) => !!p && fs.existsSync(p);
const isDir = (p) => exists(p) && fs.statSync(p).isDirectory();

function normAudit(a) {
  a.results = Array.isArray(a.results) ? a.results.filter((e) => e && e.vps && typeof e.vps === 'object' && e.state) : [];
  a.runs = Array.isArray(a.runs) && a.runs.length ? a.runs : [...new Set(a.results.map((e) => e.run))];
  a.errors = Array.isArray(a.errors) ? a.errors : [];
  a.probes = a.probes && typeof a.probes === 'object' ? a.probes : {};
  return a;
}
/** audit.json | audit.json.gz | the audit-<tag>.json parts (merged: a re-take of run/state replaces the earlier one) */
function loadAudit(p) {
  if (!exists(p)) return null;
  if (!isDir(p)) {
    const a = parseJsonFile(p);
    return a ? { audit: normAudit(a), path: p, dir: path.dirname(p) } : null;
  }
  for (const f of ['audit.json', 'audit.json.gz']) {
    const q = path.join(p, f);
    if (!exists(q)) continue;
    const a = parseJsonFile(q);
    if (a) return { audit: normAudit(a), path: q, dir: p };
  }
  const parts = fs.readdirSync(p).filter((f) => /^audit-.+\.json(\.gz)?$/.test(f)).sort();
  if (!parts.length) return null;
  const all = { when: null, base: null, runs: [], results: [], errors: [], probes: {}, parts };
  for (const f of parts) {
    const a = parseJsonFile(path.join(p, f));
    if (!a) continue;
    all.when = a.when ?? all.when;
    all.base = a.base ?? all.base;
    for (const r of a.runs ?? []) if (!all.runs.includes(r)) all.runs.push(r);
    all.results.push(...(a.results ?? []));
    all.errors.push(...(a.errors ?? []));
    if (a.worst) all.worst = a.worst;
    if (a.probes) Object.assign(all.probes, a.probes);
    for (const k of ['perf', 'reduced', 'gallery', 'touch']) if (a[k]) all[k] = a[k];
  }
  const byKey = new Map();
  for (const e of all.results) byKey.set(`${e.run}/${e.state}`, e);
  all.results = [...byKey.values()];
  return { audit: normAudit(all), path: `${path.join(p, parts[0])}${parts.length > 1 ? ` (+${parts.length - 1})` : ''}`, dir: p };
}
/** a probe JSON next to the audit, else the same object embedded in audit.json */
function probeOf(dir, loaded, file, key) {
  const p = dir ? path.join(dir, file) : null;
  if (exists(p)) {
    const d = parseJsonFile(p);
    if (d) return { data: d, path: p };
  }
  const emb = loaded?.audit?.[key];
  if (emb && typeof emb === 'object') return { data: emb, path: `${loaded.path}#${key}` };
  return null;
}
function loadJsonArg(p, what) {
  if (!p) return null;
  if (!exists(p)) {
    warn(`${what}: ${p} non esiste`);
    return null;
  }
  const d = parseJsonFile(p);
  return d ? { data: d, path: p } : null;
}

/* perf.json: the trace format of the current ui-audit ({hudMsPerFrame, windows{…}}) or the baseline one
   ({<window>: {hudMsPerFrame}} with the legacy formula) */
const canonWin = (k) => (k === 'showdown' ? 'showdown-round' : k);
function normPerf(d) {
  if (!d || typeof d !== 'object') return null;
  const num = (x) => (isNum(x) ? x : null);
  if (d.windows && typeof d.windows === 'object') {
    const windows = {};
    for (const [k, w] of Object.entries(d.windows)) if (w && typeof w === 'object') windows[canonWin(k)] = { hud: num(w.hudMsPerFrame), legacy: num(w.legacyMsPerFrame), frames: num(w.frames), p50: num(w.p50) };
    return { format: 'trace', total: num(d.hudMsPerFrame), windows, when: d.when ?? null, base: d.base ?? null };
  }
  const windows = {};
  for (const [k, w] of Object.entries(d)) if (w && typeof w === 'object' && 'hudMsPerFrame' in w) windows[canonWin(k)] = { hud: null, legacy: num(w.hudMsPerFrame), frames: num(w.frames), p50: num(w.p50) };
  return Object.keys(windows).length ? { format: 'legacy', total: null, windows } : null;
}
function comparePerf(b, a) {
  if (!b || !a) return null;
  if (b.format === 'trace' && a.format === 'trace' && isNum(b.total) && isNum(a.total)) {
    const windows = {};
    for (const k of Object.keys(a.windows)) if (b.windows[k]) windows[k] = { before: b.windows[k].hud, after: a.windows[k].hud };
    return { metric: 'hudMsPerFrame (stile + layout + paint + JS HUD)', before: b.total, after: a.total, ok: a.total <= b.total + LIM.perfTol, windows };
  }
  // one side in the baseline format: like for like on the legacy formula, window by window
  const windows = {};
  for (const k of Object.keys(a.windows)) {
    const av = a.windows[k].legacy;
    const bv = b.windows[k] ? b.windows[k].legacy : null;
    if (isNum(av) && isNum(bv)) windows[k] = { before: bv, after: av };
  }
  const ks = Object.keys(windows);
  if (!ks.length) return null;
  const mean = (side) => r2(ks.reduce((s, k) => s + windows[k][side], 0) / ks.length);
  return { metric: 'ms/frame con la formula del baseline (legacy), finestra per finestra', before: mean('before'), after: mean('after'), ok: ks.every((k) => windows[k].after <= windows[k].before + LIM.perfTol), windows };
}

function parseTests(v) {
  if (!v || v === true) return null;
  let obj = null;
  if (exists(v)) obj = parseJsonFile(v);
  else {
    obj = {};
    for (const kv of String(v).split(',')) {
      const [k, val] = kv.split('=');
      if (k) obj[k.trim()] = (val ?? '').trim();
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const out = {};
  const okv = (x) => x === true || x === 0 || /^(pass|ok|true|0|green|verde|✓)$/i.test(String(x));
  for (const [k, x] of Object.entries(obj)) {
    const name = k.replace(/\.c?js$/, '').replace(/^(flow|quit)$/, '$1-test').replace(/^online$/, 'online-e2e');
    out[name] = typeof x === 'object' && x !== null ? okv(x.pass ?? x.ok ?? x.exit ?? x.code) : okv(x);
  }
  return out;
}

/* ══════════════════════════════════════════════════════════════════════════
   Static checks (G10 backdrop-filter, G11 innerHTML): working tree or a git commit
   ══════════════════════════════════════════════════════════════════════════ */
function stripComments(text, ts) {
  let t = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  if (ts) t = t.replace(/(^|[^:'"`\\/])\/\/[^\n]*/g, (m, p1) => p1 + ' '.repeat(m.length - p1.length));
  return t;
}
const MEMBER = /^\s{0,4}(?:(?:public|private|protected|static|async|override|readonly|get|set)\s+)*([A-Za-z_$][\w$]*)\s*(?:<[^>]*>)?\s*\([^;]*$/;
const TOPFN = /^(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)|^(?:export\s+)?const\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/;
const NOT_FN = new Set(['if', 'for', 'while', 'switch', 'catch', 'return', 'function', 'new', 'typeof', 'await', 'super', 'else']);
function scanFiles(files) {
  const backdrop = [];
  const innerHTML = [];
  for (const f of files) {
    const ts = /\.[cm]?[jt]s$/.test(f.name);
    const lines = stripComments(f.text, ts).split('\n');
    let fn = null;
    lines.forEach((ln, i) => {
      if (ts) {
        const top = TOPFN.exec(ln);
        const mem = MEMBER.exec(ln);
        if (top) fn = top[1] || top[2];
        else if (mem && !NOT_FN.has(mem[1])) fn = mem[1];
      }
      if (/backdrop-filter\s*:|backdropFilter\b/.test(ln)) backdrop.push({ file: f.name, line: i + 1, text: ln.trim().slice(0, 100) });
      if (ts && /\.(?:innerHTML|outerHTML)\s*\+?=(?!=)|\.insertAdjacentHTML\s*\(/.test(ln))
        innerHTML.push({ file: f.name, line: i + 1, fn, inCtor: fn === 'constructor', text: ln.trim().slice(0, 100) });
    });
  }
  return { backdrop, innerHTML, files: files.length };
}
function walk(dir, out = []) {
  for (const n of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, n.name);
    if (n.isDirectory()) walk(p, out);
    else if (/\.(ts|css|js|mjs|cjs)$/.test(n.name)) out.push(p);
  }
  return out;
}
function staticWorktree(srcDir) {
  const ui = path.join(srcDir, 'ui');
  const dir = isDir(ui) ? ui : srcDir;
  if (!isDir(dir)) return null;
  const files = walk(dir).map((p) => ({ name: rel(p), text: fs.readFileSync(p, 'utf8') }));
  return { source: `albero di lavoro (${rel(dir)})`, ...scanFiles(files) };
}
function staticGit(commit) {
  if (!commit) return null;
  try {
    const list = execFileSync('git', ['-C', ROOT, 'ls-tree', '-r', '--name-only', commit, '--', 'src/ui'], { encoding: 'utf8' })
      .split('\n')
      .filter((f) => /\.(ts|css|js)$/.test(f));
    if (!list.length) return null;
    const files = list.map((f) => ({ name: f, text: execFileSync('git', ['-C', ROOT, 'show', `${commit}:${f}`], { encoding: 'utf8', maxBuffer: 64 << 20 }) }));
    return { source: `commit ${commit}`, ...scanFiles(files) };
  } catch (e) {
    warn(`git ${commit}: ${String(e.message).split('\n')[0]}`);
    return null;
  }
}

/* ══════════════════════════════════════════════════════════════════════════
   Rows and per-capture readers (old and new ui-audit formats)
   ══════════════════════════════════════════════════════════════════════════ */
function rowsOf(audit) {
  const rows = [];
  for (const e of audit.results)
    for (const [vp, s] of Object.entries(e.vps || {})) {
      if (!s || typeof s !== 'object') continue;
      rows.push({ run: e.run, state: e.state, decision: !!e.decision, tkind: e.targets ?? null, scripted: e.scripted ?? null, vp, s, cls: classOf(e) });
    }
  return rows;
}
const hasCls = (r) => Array.isArray(r.s.targets) && r.s.targets.some((t) => t && t.cls);
const p0Targets = (r) => (Array.isArray(r.s.targets) ? r.s.targets : []).filter((t) => t && (hasCls(r) ? t.cls === 'p0' : true));
const p0Px = (r) => (isNum(r.s.p0HitPx) ? r.s.p0HitPx : p0Targets(r).reduce((a, t) => a + (t.hitPx || 0), 0));
const p0MaxPct = (r) => {
  const t = p0Targets(r);
  if (t.length) return Math.max(...t.map((x) => x.frac || 0));
  return isNum(r.s.targetMax) ? r.s.targetMax : null;
};
const byStr = (by) => Object.entries(by || {}).map(([k, v]) => `${PANEL_NOTE[k] ?? k} ${it(v, 0)} px²`).join(', ');
const p0Worst = (r) => {
  const t = p0Targets(r).filter((x) => x.hitPx > 0).sort((a, b) => b.hitPx - a.hitPx)[0];
  return t ? `${t.id}${t.cls ? ` [${t.cls}]` : ''} ${it(t.frac)}% (${byStr(t.by)})` : null;
};
const W = (r, element, value) => ({ run: r.run, state: r.state, vp: r.vp, element: element ?? null, value: value ?? null });
const distinct = (items, keyOf) => {
  const m = new Map();
  for (const x of items) {
    const k = keyOf(x);
    if (!m.has(k)) m.set(k, x);
  }
  return [...m.values()];
};
const tkey = (x) => `${x.panel ?? ''}|${x.text}`;

/* ══════════════════════════════════════════════════════════════════════════
   Criteria
   ══════════════════════════════════════════════════════════════════════════ */
function crit(id, title, threshold) {
  return { id, title, threshold, status: null, value: '', worst: null, key: null, keyLabel: '', keyBetter: 'lower', subs: [], notes: [], reason: null };
}
function add(c, name, status, value, extra = {}) {
  c.subs.push({ name, status, value: String(value ?? ''), required: status !== 'INFO' && extra.required !== false });
}
function done(c, naReason) {
  const req = c.subs.filter((s) => s.required);
  if (req.some((s) => s.status === 'FAIL')) c.status = 'FAIL';
  else if (!req.length || req.some((s) => s.status === 'N.A.')) c.status = 'N.A.';
  else c.status = 'PASS';
  if (c.status === 'N.A.')
    c.reason =
      naReason ??
      (req
        .filter((s) => s.status === 'N.A.')
        .map((s) => `${s.name}: ${s.value}`)
        .join('; ') || 'nessuna misura');
  if (c.value === '' || c.value == null) c.value = c.status === 'N.A.' ? 'non misurato' : '—';
  return c;
}
function completeness(ctx, c, needRuns = RUNS, needVps = VP_IDS) {
  const mr = needRuns.filter((r) => !ctx.rows.some((x) => x.run === r));
  const mv = needVps.filter((v) => !ctx.vps.includes(v));
  const name = `misura completa (${needRuns.join(' + ')} × ${needVps.length} viewport)`;
  if (!mr.length && !mv.length) add(c, name, 'PASS', `${ctx.rows.length} catture-viewport`);
  else add(c, name, 'N.A.', `mancano ${[mr.length ? `run ${mr.join(', ')}` : '', mv.length ? `viewport ${mv.map(vpLabel).join(', ')}` : ''].filter(Boolean).join('; ')}`);
}
/** the side itself, else its extra measure (before only), for the fields the baseline audit lacks */
function pick(ctx, has) {
  if (has(ctx)) return ctx;
  if (ctx.extra && has(ctx.extra)) return ctx.extra;
  return null;
}
const fromNote = (ctx, src, c) => {
  if (src && src !== ctx) c.notes.push(`misura presa da ${src.label} (${rel(src.dir)})`);
};

function G0(ctx) {
  const c = crit('G0', 'Aspect della camera', '`camera.aspect` = innerWidth/innerHeight dopo galleria → partita e dopo ogni resize (tolleranza 0,2%)');
  const has = (x) => x.rows.some((r) => r.s.aspectCheck) || Object.values(x.probes).some((p) => Array.isArray(p?.aspect) && p.aspect.length);
  const src = pick(ctx, has);
  if (!src) {
    add(c, 'asserzione', 'N.A.', 'la misura non registra l’aspect (ui-audit precedente al §8.4 punto 1)');
    c.notes.push('Nel baseline il bug è noto (UI-BASELINE.md, problema 9): 11 catture a 1280×720 falsate, camera ad aspect 1.');
    return done(c);
  }
  fromNote(ctx, src, c);
  const err = (a) => (a && a.expected ? Math.abs(a.actual - a.expected) / a.expected : 0);
  const caps = src.rows.filter((r) => r.s.aspectCheck);
  const probes = Object.entries(src.probes).flatMap(([run, p]) => (Array.isArray(p?.aspect) ? p.aspect : []).map((a) => ({ run, ...a })));
  const badC = caps.filter((r) => !r.s.aspectCheck.ok);
  const badP = probes.filter((a) => !a.ok);
  add(c, 'catture (aspectCheck a ogni viewport)', caps.length ? (badC.length ? 'FAIL' : 'PASS') : 'N.A.', caps.length ? `${badC.length} su ${caps.length} fuori tolleranza` : 'nessuna cattura con aspectCheck');
  const g2m = probes.filter((a) => /gallery→match/.test(a.when || ''));
  add(
    c,
    'sonde (galleria → titolo / partita, resize)',
    !probes.length ? 'N.A.' : badP.length ? 'FAIL' : g2m.length ? 'PASS' : 'N.A.',
    probes.length ? `${badP.length} su ${probes.length} fuori tolleranza${g2m.length ? '' : '; manca la sonda galleria → partita'}` : 'nessuna sonda (run normal/worst)',
  );
  const worstC = badC.sort((a, b) => err(b.s.aspectCheck) - err(a.s.aspectCheck))[0];
  const worstP = badP.sort((a, b) => err(b) - err(a))[0];
  if (worstP && (!worstC || err(worstP) >= err(worstC.s.aspectCheck))) c.worst = { run: worstP.run, state: `sonda «${worstP.when}»`, vp: `${worstP.w}x${worstP.h}`, element: `aspect ${worstP.actual} invece di ${worstP.expected}`, value: worstP.actual };
  else if (worstC) c.worst = W(worstC, `aspect ${worstC.s.aspectCheck.actual} invece di ${worstC.s.aspectCheck.expected}`, worstC.s.aspectCheck.actual);
  c.key = badC.length + badP.length;
  c.keyLabel = 'misure fuori tolleranza';
  c.value = `${badC.length + badP.length} misure fuori tolleranza su ${caps.length + probes.length}`;
  return done(c);
}

function G1(ctx) {
  const c = crit('G1', 'Sovrapposizioni tra pannelli', `0 coppie > ${LIM.overlapPx} px² (normal, worst, online × 6 viewport)`);
  const hits = ctx.rows.flatMap((r) => (Array.isArray(r.s.overlaps) ? r.s.overlaps : []).filter((o) => o && o.px > LIM.overlapPx).map((o) => ({ r, o })));
  const caps = distinct(hits, (h) => `${h.r.run}/${h.r.state}@${h.r.vp}`);
  const states = distinct(hits, (h) => `${h.r.run}/${h.r.state}`).map((h) => `${h.r.run}/${h.r.state}`);
  const top = hits.slice().sort((a, b) => b.o.px - a.o.px)[0];
  add(c, `coppie di pannelli > ${LIM.overlapPx} px²`, ctx.rows.length ? (hits.length ? 'FAIL' : 'PASS') : 'N.A.', hits.length ? `${hits.length} coppie in ${caps.length} catture-viewport; stati: ${states.join(', ')}` : '0');
  completeness(ctx, c);
  c.worst = top ? W(top.r, top.o.pair, top.o.px) : null;
  c.key = hits.length;
  c.keyLabel = 'coppie > 64 px²';
  c.value = hits.length ? `${hits.length} coppie (${caps.length} catture-viewport), max ${it(top.o.px, 0)} px²` : '0 coppie';
  return done(c);
}

function G2(ctx) {
  const c = crit('G2', 'Target 3D', 'P0 = 0 px² a camera ferma negli stati ◆ e nello showdown; P1 ≤ 5%; ≤ 2% del target nelle transizioni e nel rinculo; scarto proiezione / `zones()` ≤ guard');
  const still = ctx.rows.filter((r) => r.decision || STILL_DUEL.has(r.state));
  const trans = ctx.rows.filter((r) => TRANSITION.has(r.state));
  const stillHits = still.filter((r) => p0Px(r) > LIM.p0Px).sort((a, b) => p0Px(b) - p0Px(a));
  add(
    c,
    'P0 a camera ferma (◆ + showdown, sudden, impatto)',
    still.length ? (stillHits.length ? 'FAIL' : 'PASS') : 'N.A.',
    !still.length ? 'nessuna cattura ◆ o di showdown' : stillHits.length ? `${stillHits.length} catture-viewport su ${still.length}; max ${it(p0Px(stillHits[0]), 0)} px² (${it(p0MaxPct(stillHits[0]))}% di un target)` : `0 px² in ${still.length} catture-viewport`,
  );
  const transBad = trans.filter((r) => (p0MaxPct(r) ?? 0) > LIM.transitionPct).sort((a, b) => p0MaxPct(b) - p0MaxPct(a));
  const transMax = trans.length ? Math.max(...trans.map((r) => p0MaxPct(r) ?? 0)) : null;
  add(
    c,
    `transizione reveal → idle e rinculo (≤ ${LIM.transitionPct}% del target)`,
    trans.length ? (transBad.length ? 'FAIL' : 'PASS') : 'N.A.',
    trans.length ? `max ${it(transMax)}%${transBad.length ? ` (${transBad.length} catture-viewport oltre)` : ''}` : 'catture scriptate assenti',
  );
  const missing = SCRIPTED.filter((s) => !ctx.results.some((e) => e.state === s));
  add(c, 'catture scriptate (§8.4 punto 10)', missing.length ? 'N.A.' : 'PASS', missing.length ? `mancano ${missing.join(', ')}` : SCRIPTED.join(', '));
  const zr = still.filter((r) => r.s.targetsSource === 'zones');
  if (!zr.length) add(c, `P1 ≤ ${LIM.p1Pct}%`, 'N.A.', 'target senza classi P1 (build senza `zones()`)');
  else {
    const bad = zr.filter((r) => Array.isArray(r.s.p1Over) && r.s.p1Over.length);
    const mx = Math.max(0, ...zr.map((r) => r.s.p1Max ?? 0));
    add(c, `P1 ≤ ${LIM.p1Pct}%`, bad.length ? 'FAIL' : 'PASS', bad.length ? `${bad.length} catture-viewport con P1 oltre il 5% (max ${it(mx)}%)` : `max ${it(mx)}%`);
    if (bad.length && !c.worst) {
      const r = bad.sort((a, b) => (b.s.p1Max ?? 0) - (a.s.p1Max ?? 0))[0];
      const t = r.s.p1Over[0];
      c.worstP1 = W(r, `${t.id} [p1] ${it(t.frac)}% (${byStr(t.by)})`, t.frac);
    }
  }
  const zd = ctx.rows.filter((r) => r.decision && typeof r.s.zoneOk === 'boolean');
  if (!zd.length) add(c, 'scarto proiezione viva / `zones()` ≤ guard (◆)', 'N.A.', 'nessuna cattura ◆ con `zones()`');
  else {
    const bad = zd.filter((r) => !r.s.zoneOk).sort((a, b) => (b.s.zoneDeltaMax ?? 0) - (a.s.zoneDeltaMax ?? 0));
    add(c, 'scarto proiezione viva / `zones()` ≤ guard (◆)', bad.length ? 'FAIL' : 'PASS', bad.length ? `${bad.length} catture-viewport; max ${it(bad[0].s.zoneDeltaMax)} px (guard ${it(bad[0].s.zoneGuard)})` : `max ${it(Math.max(...zd.map((r) => r.s.zoneDeltaMax ?? 0)))} px`);
  }
  const src = {};
  for (const r of ctx.rows) {
    const k = r.s.targetsSource ?? (hasCls(r) ? 'zones' : 'script (formato del baseline)');
    src[k] = (src[k] ?? 0) + 1;
  }
  add(c, 'geometria dei target', 'INFO', Object.entries(src).map(([k, n]) => `${k}: ${n}`).join(', ') || '—');
  const leg = still.filter((r) => isNum(r.s.legacyTargetMax));
  if (leg.length) add(c, 'geometria propria dello script (confronto tra build, max %)', 'INFO', it(Math.max(...leg.map((r) => r.s.legacyTargetMax))));
  completeness(ctx, c);
  if (stillHits[0]) c.worst = W(stillHits[0], p0Worst(stillHits[0]), p0Px(stillHits[0]));
  else if (transBad[0]) c.worst = W(transBad[0], p0Worst(transBad[0]), p0MaxPct(transBad[0]));
  else if (c.worstP1) c.worst = c.worstP1;
  delete c.worstP1;
  c.key = stillHits.length ? p0Px(stillHits[0]) : still.length ? 0 : null;
  c.keyLabel = 'P0 px² max (camera ferma)';
  c.value = still.length ? `P0 max ${it(c.key, 0)} px² (${it(stillHits.length ? p0MaxPct(stillHits[0]) : 0)}%)${isNum(transMax) ? `; transizioni max ${it(transMax)}%` : '; nessuna cattura di transizione'}` : 'nessuna cattura';
  return done(c);
}

function G3(ctx) {
  const c = crit('G3', 'Testi sotto soglia', '0 sotto 11 px (etichette maiuscole ≤ 24 car.), 0 sotto 12 px (lettura), 0 frasi Oswald sotto 14 px; `.va-sr` escluso');
  const all = ctx.rows.flatMap((r) => (Array.isArray(r.s.below) ? r.s.below : []).map((b) => ({ r, b })));
  const uniq = distinct(all, (x) => tkey(x.b));
  const worst = all.slice().sort((a, b) => (b.b.min ?? 12) - b.b.px - ((a.b.min ?? 12) - a.b.px) || a.b.px - b.b.px)[0];
  add(c, 'testi sotto soglia (distinti)', ctx.rows.length ? (uniq.length ? 'FAIL' : 'PASS') : 'N.A.', uniq.length ? `${uniq.length} distinti, ${all.length} occorrenze` : '0');
  const byRule = {};
  for (const x of all) byRule[x.b.rule ?? x.b.kind ?? '?'] = (byRule[x.b.rule ?? x.b.kind ?? '?'] ?? 0) + 1;
  if (all.length) add(c, 'per regola (occorrenze)', 'INFO', Object.entries(byRule).map(([k, n]) => `${k} ${n}`).join(', '));
  if (all.length && !all.some((x) => x.b.rule)) c.notes.push('Regole del vecchio ui-audit (etichetta = maiuscola ≤ 40 caratteri a 11 px; il resto 12 px): non identiche al §8.4 punto 8.');
  const minPx = Math.min(...ctx.rows.map((r) => (isNum(r.s.minPx) ? r.s.minPx : 99)));
  add(c, 'corpo minimo misurato', 'INFO', minPx < 99 ? `${it(minPx)} px` : '—');
  completeness(ctx, c);
  c.worst = worst ? W(worst.r, `${worst.b.panel}: «${worst.b.text}» ${it(worst.b.px)} px < ${it(worst.b.min)} (${worst.b.rule ?? worst.b.kind})`, worst.b.px) : null;
  c.key = uniq.length;
  c.keyLabel = 'testi distinti sotto soglia';
  c.value = `${uniq.length} testi distinti sotto soglia; corpo minimo ${it(minPx < 99 ? minPx : null)} px`;
  return done(c);
}

function G4(ctx) {
  const c = crit('G4', 'Contrasto sul render', `ogni testo p10 ≥ ${it(LIM.contrast)}:1, compresi disabilitati e placeholder, anche nei flash mythic e all’impatto; segni P1/P2 ≥ 3:1`);
  const all = ctx.rows.flatMap((r) => (Array.isArray(r.s.lowContrast) ? r.s.lowContrast : []).map((b) => ({ r, b })));
  const uniq = distinct(all, (x) => tkey(x.b));
  const worst = all.slice().sort((a, b) => a.b.p10 - b.b.p10)[0];
  add(c, `testi sotto ${it(LIM.contrast)}:1 (distinti)`, ctx.rows.length ? (uniq.length ? 'FAIL' : 'PASS') : 'N.A.', uniq.length ? `${uniq.length} distinti, ${all.length} occorrenze` : '0');
  const flash = FLASH.filter((s) => ctx.results.some((e) => e.state === s));
  add(c, 'fotogrammi di flash misurati', flash.length === FLASH.length ? 'PASS' : 'N.A.', flash.length === FLASH.length ? flash.join(', ') : `mancano ${FLASH.filter((s) => !flash.includes(s)).join(', ')}`);
  add(c, 'segni P1/P2 ≥ 3:1', 'INFO', 'non misurato: i glifi sono maschere SVG senza testo (verifica sui fogli CVD)');
  const minCr = Math.min(...ctx.rows.map((r) => (isNum(r.s.minContrast) ? r.s.minContrast : 99)));
  completeness(ctx, c);
  c.worst = worst ? W(worst.r, `${worst.b.panel}: «${worst.b.text}» ${it(worst.b.p10, 2)}:1`, worst.b.p10) : null;
  c.key = uniq.length;
  c.keyLabel = 'testi distinti < 4,5:1';
  c.value = `${uniq.length} testi distinti sotto ${it(LIM.contrast)}:1; minimo ${it(minCr < 99 ? minCr : null, 2)}:1`;
  return done(c);
}

function G5(ctx) {
  const c = crit(
    'G5',
    'Copertura',
    '◆ ≤ 18% (worst, 6 viewport), team-open ≤ 18%; reveal ≤ 8%; showdown ≤ 12%; mythic ≤ 6%; pausa e avvisi ≤ 18% + `scrimFull` ≤ 0,4; galleria ≤ 35%; titolo ≤ 35%; tavolo ≤ 10% in piazzamento e swap; 0 veli negli stati ◆',
  );
  const lim = (r) => CLASSES[r.cls]?.limit;
  const judged = ctx.rows.filter((r) => isNum(lim(r)) && isNum(r.s.coverage));
  const over = judged.filter((r) => r.s.coverage > lim(r)).sort((a, b) => b.s.coverage - lim(b) - (a.s.coverage - lim(a)));
  const overCls = distinct(over.map((r) => r.cls), (x) => x);
  add(c, 'copertura dello schermo per classe di stato', judged.length ? (over.length ? 'FAIL' : 'PASS') : 'N.A.', over.length ? `${over.length} catture-viewport su ${judged.length} oltre il limite (classi: ${overCls.join(', ')})` : `${judged.length} catture-viewport nel limite`);
  const tab = ctx.rows.filter((r) => r.decision && (r.tkind === 'place' || r.tkind === 'swap') && isNum(r.s.tableCovered));
  const tabBad = tab.filter((r) => r.s.tableCovered > LIM.tableCovered).sort((a, b) => b.s.tableCovered - a.s.tableCovered);
  const tabMax = tab.length ? Math.max(...tab.map((r) => r.s.tableCovered)) : null;
  add(c, `tavolo coperto ≤ ${LIM.tableCovered}% (◆ piazzamento e swap)`, tab.length ? (tabBad.length ? 'FAIL' : 'PASS') : 'N.A.', tab.length ? `max ${it(tabMax)}%${tabBad.length ? ` (${tabBad.length} catture-viewport oltre)` : ''}` : 'nessuna cattura di piazzamento o swap');
  const pz = ctx.rows.filter((r) => CLASSES[r.cls]?.scrim);
  const pzm = pz.filter((r) => isNum(r.s.scrimFull));
  const pzBad = pzm.filter((r) => r.s.scrimFull > LIM.scrimFull).sort((a, b) => b.s.scrimFull - a.s.scrimFull);
  add(
    c,
    `\`scrimFull\` ≤ ${it(LIM.scrimFull)} (pausa, avvisi, modificatore)`,
    !pz.length || !pzm.length ? 'N.A.' : pzBad.length ? 'FAIL' : 'PASS',
    !pz.length ? 'nessuna cattura di pausa o avviso' : !pzm.length ? 'la misura non registra `scrimFull` (§8.4 punto 11)' : `max ${it(Math.max(...pzm.map((r) => r.s.scrimFull)), 2)}${pzBad.length ? ` (${pzBad.length} oltre)` : ''}`,
  );
  const veil = ctx.rows.filter((r) => r.decision && isNum(r.s.scrim));
  const veilBad = veil.filter((r) => r.s.scrim > LIM.veil).sort((a, b) => b.s.scrim - a.s.scrim);
  add(c, 'veli negli stati ◆ (% schermo) = 0', veil.length ? (veilBad.length ? 'FAIL' : 'PASS') : 'N.A.', veil.length ? `max ${it(veilBad[0]?.s.scrim ?? 0)}%${veilBad.length ? ` (${veilBad.length} catture-viewport con veli)` : ''}` : 'nessuna cattura ◆');
  const have = new Set(ctx.results.map((e) => `${e.run}/${e.state}`));
  const missing = REQUIRED_STATES.filter((s) => !have.has(s));
  add(c, 'stati richiesti presenti', missing.length ? 'N.A.' : 'PASS', missing.length ? `mancano ${missing.join(', ')}` : `${REQUIRED_STATES.length} stati`);
  completeness(ctx, c);
  /* max per class × viewport */
  const byClass = {};
  for (const r of judged) {
    const k = (byClass[r.cls] ??= { limit: lim(r), label: CLASSES[r.cls].label, vps: {} });
    const cur = k.vps[r.vp];
    if (!cur || r.s.coverage > cur.v) k.vps[r.vp] = { v: r.s.coverage, st: `${r.run}/${r.state}` };
  }
  c.byClass = byClass;
  if (over[0]) c.worst = W(over[0], `classe ${over[0].cls}: ${it(over[0].s.coverage)}% > ${lim(over[0])}%`, over[0].s.coverage);
  else if (tabBad[0]) c.worst = W(tabBad[0], `tavolo coperto ${it(tabBad[0].s.tableCovered)}% (${byStr(tabBad[0].s.tableBy)})`, tabBad[0].s.tableCovered);
  else if (pzBad[0]) c.worst = W(pzBad[0], `scrimFull ${it(pzBad[0].s.scrimFull, 2)} (${pzBad[0].s.scrimFullEl ?? '·'})`, pzBad[0].s.scrimFull);
  else if (veilBad[0]) c.worst = W(veilBad[0], `veli ${it(veilBad[0].s.scrim)}% dello schermo`, veilBad[0].s.scrim);
  else if (judged.length) {
    const r = judged.slice().sort((a, b) => b.s.coverage / lim(b) - a.s.coverage / lim(a))[0];
    c.worst = W(r, `il più vicino al limite: ${it(r.s.coverage)}% su ${lim(r)}% (${r.cls})`, r.s.coverage);
  }
  const dec = ctx.rows.filter((r) => r.decision && isNum(r.s.coverage));
  c.key = dec.length ? Math.max(...dec.map((r) => r.s.coverage)) : null;
  c.keyLabel = '◆ copertura max %';
  c.value = `◆ max ${it(c.key)}%; tavolo ◆ max ${it(tabMax)}%; ${over.length} catture-viewport oltre il limite della classe`;
  return done(c);
}

function G6(ctx) {
  const c = crit('G6', 'axe-core', '0 violazioni serious/critical; moderate/minor riportate');
  const ax = ctx.rows.filter((r) => r.s.axe && Array.isArray(r.s.axe.violations));
  if (!ax.length) {
    add(c, 'axe', 'N.A.', 'nessuna cattura con axe (ui-audit senza --axe)');
    return done(c);
  }
  const by = new Map();
  for (const r of ax)
    for (const v of r.s.axe.violations) {
      const e = by.get(v.id) ?? { id: v.id, impact: v.impact, states: new Set(), nodes: 0, targets: v.targets || [], first: r };
      e.states.add(`${r.run}/${r.state}`);
      e.nodes += v.nodes || 0;
      by.set(v.id, e);
    }
  const sev = [...by.values()].filter((v) => v.impact === 'serious' || v.impact === 'critical');
  const other = [...by.values()].filter((v) => !(v.impact === 'serious' || v.impact === 'critical'));
  add(c, 'serious / critical', sev.length ? 'FAIL' : 'PASS', sev.length ? sev.map((v) => `\`${v.id}\` (${v.impact}, ${v.states.size} stati)`).join('; ') : `0 in ${ax.length} catture`);
  add(c, 'moderate / minor', 'INFO', other.length ? other.map((v) => `\`${v.id}\` (${v.impact}, ${v.states.size} stati)`).join('; ') : '0');
  c.worst = sev[0] ? W(sev[0].first, `${sev[0].id} → ${sev[0].targets.join(', ')}`, sev[0].impact) : null;
  c.key = sev.length;
  c.keyLabel = 'regole serious/critical';
  c.value = `${sev.length} regole serious/critical, ${other.length} moderate/minor (${ax.length} catture con axe)`;
  return done(c);
}

function G7(ctx) {
  const c = crit('G7', 'Solo tastiera', 'sequenze del §10; anello su ogni fermata; nessun focus nascosto; canvas fuori sequenza; partita completa da tastiera; nessun auto-focus; sonde «Spazio tenuto», «1, 3, Invio», «clic, clic, Invio», Invio dopo un clic');
  const kp = ctx.rows.filter((r) => Array.isArray(r.s.keyboard));
  let probeWorst = null;
  if (!kp.length) add(c, 'keyboardProbe di ui-audit (Tab ×10)', 'N.A.', 'nessuna cattura con la sonda Tab');
  else {
    const bad = [];
    for (const r of kp)
      for (const x of r.s.keyboard) {
        if (!x || x.tag === 'BODY') continue;
        if (x.tag === 'CANVAS') bad.push({ r, why: 'canvas nella sequenza', x });
        else if (x.visible === false) bad.push({ r, why: 'fermata invisibile', x });
        else if (!x.ring) bad.push({ r, why: 'senza anello', x });
      }
    const kinds = {};
    for (const b of bad) kinds[b.why] = (kinds[b.why] ?? 0) + 1;
    add(c, 'keyboardProbe di ui-audit (Tab ×10)', bad.length ? 'FAIL' : 'PASS', bad.length ? Object.entries(kinds).map(([k, n]) => `${k} ×${n}`).join(', ') : `${kp.length} sequenze pulite`);
    if (bad[0]) probeWorst = W(bad[0].r, `${bad[0].why}: «${bad[0].x.text || bad[0].x.tag}»`, null);
  }
  const k = ctx.kbd?.data;
  let kbdWorst = null;
  if (!k || !k.verdict) add(c, 'kbd-flow.cjs', 'N.A.', 'kbd.json assente (scripts/kbd-flow.cjs, poi --kbd)');
  else {
    const v = Object.entries(k.verdict);
    const fail = v.filter(([, x]) => x === false).map(([n]) => n);
    const notRun = v.filter(([, x]) => x === null || x === undefined).map(([n]) => n);
    const pass = v.filter(([, x]) => x === true).length;
    add(c, 'kbd-flow.cjs (verdetti)', fail.length ? 'FAIL' : notRun.length ? 'N.A.' : 'PASS', `${pass}/${v.length} passati${fail.length ? `; falliti: ${fail.join(', ')}` : ''}${notRun.length ? `; non eseguiti: ${notRun.join(', ')}` : ''}`);
    if (k.build) add(c, 'build vista da kbd-flow', 'INFO', Object.entries(k.build).map(([a, b]) => `${a} ${b === true ? '✓' : b === false ? '✕' : b}`).join(' · '));
    if (Array.isArray(k.errors) && k.errors.length) add(c, 'errori di pagina in kbd-flow', 'INFO', `${k.errors.length} (non contano nel verdetto)`);
    const f0 = fail[0];
    if (f0) {
      const tab = f0.startsWith('tabs.') ? k.tabs?.[f0.slice(5)] : null;
      const pr = f0.startsWith('probe.') ? k.probes?.[f0.slice(6)] : null;
      kbdWorst = { run: 'kbd-flow', state: f0, vp: k.vp ? String(k.vp).replace('×', 'x') : null, element: tab ? `atteso ${(tab.expected || []).join(' → ')}; reale ${(tab.actual || []).join(' → ')}` : pr?.summary ?? null, value: false };
    }
    c.key = fail.length;
    c.keyLabel = 'verdetti di kbd-flow falliti';
  }
  c.worst = kbdWorst ?? probeWorst;
  c.value = k && k.verdict ? `kbd-flow ${Object.values(k.verdict).filter((x) => x === true).length}/${Object.keys(k.verdict).length}; ${c.subs[0].value}` : c.subs[0].value;
  return done(c);
}

function G8(ctx) {
  const c = crit('G8', 'Daltonismo', 'in acromatopsia ogni `[data-side]` ha `[data-g]` e una posizione coerente; frecce della striscia; mezza barra turno visibile');
  const cvd = distinct(ctx.rows.flatMap((r) => (Array.isArray(r.s.cvd) ? r.s.cvd : []).map((f) => ({ r, f }))), (x) => x.f);
  add(c, 'fogli CVD', 'INFO', cvd.length ? `${cvd.length} catture (${distinct(cvd.map((x) => `${x.r.run}/${x.r.state}`), (x) => x).join(', ')})` : 'nessuna cattura CVD');
  add(c, 'controllo del DOM (`[data-side]` + `[data-g]`)', 'N.A.', 'verifica a vista: ui-audit non registra `[data-side]`/`[data-g]`; confrontare i fogli in acromatopsia (compare-cvd-1280x720.jpg)');
  c.files = cvd.map((x) => x.f);
  c.value = `${cvd.length} catture CVD da guardare`;
  return done(c);
}

function G9(ctx) {
  const c = crit('G9', 'Troncamenti e doppioni', '0 testi troncati (worst: nomi di 16 «W»/«M», «INTELLIGENZA», «Saber (Artoria Pendragon)»); 0 doppioni fuori da `ALLOWED_DUPES` (§2)');
  const trunc = ctx.rows.flatMap((r) => [...(Array.isArray(r.s.truncated) ? r.s.truncated : []), ...(Array.isArray(r.s.clippedTexts) ? r.s.clippedTexts : [])].map((t) => ({ r, t })));
  const tu = distinct(trunc, (x) => tkey(x.t));
  add(c, 'troncati', ctx.rows.length ? (tu.length ? 'FAIL' : 'PASS') : 'N.A.', tu.length ? `${tu.length} distinti: ${tu.slice(0, 8).map((x) => `«${x.t.text}»`).join(', ')}${tu.length > 8 ? ' …' : ''}` : '0');
  const dups = ctx.rows.flatMap((r) => (Array.isArray(r.s.duplicates) ? r.s.duplicates : []).map((d) => ({ r, d })));
  const du = distinct(dups, (x) => `${x.d.text}|${(x.d.panels || []).join('+')}`);
  add(c, 'doppioni fuori da ALLOWED_DUPES', ctx.rows.length ? (du.length ? 'FAIL' : 'PASS') : 'N.A.', du.length ? `${du.length} distinti: ${du.slice(0, 6).map((x) => `«${x.d.text}» in ${(x.d.panels || []).join(' + ')}`).join('; ')}${du.length > 6 ? ' …' : ''}` : '0');
  const allowed = ctx.rows.some((r) => Array.isArray(r.s.allowedDupes));
  if (!allowed && ctx.rows.length) c.notes.push('La misura non distingue i doppioni ammessi (§2): conta tutto.');
  else add(c, 'doppioni ammessi (§2)', 'INFO', `${distinct(ctx.rows.flatMap((r) => r.s.allowedDupes || []), (d) => d.text).length} distinti`);
  completeness(ctx, c, ['worst']);
  c.worst = tu[0] ? W(tu[0].r, `troncato: ${tu[0].t.panel}: «${tu[0].t.text}»`, null) : du[0] ? W(du[0].r, `doppione: «${du[0].d.text}» in ${(du[0].d.panels || []).join(' + ')}`, null) : null;
  c.key = tu.length + du.length;
  c.keyLabel = 'troncati + doppioni (distinti)';
  c.value = `${tu.length} troncati, ${du.length} doppioni (distinti)`;
  return done(c);
}

function G10(ctx, ref) {
  const c = crit('G10', 'Prestazioni', '`hudMsPerFrame` (stile + layout + paint) di `ui-audit --perf` ≤ baseline; 0 letture di layout in `frame()`; niente `backdrop-filter`');
  const a = ctx.perf?.norm ?? null;
  if (!a) add(c, 'hudMsPerFrame', 'N.A.', 'perf.json assente (ui-audit --perf su `npm run preview`)');
  else if (!ref) {
    const v = isNum(a.total) ? `${it(a.total, 2)} ms/frame` : Object.entries(a.windows).map(([k, w]) => `${k} ${it(w.hud ?? w.legacy, 2)} ms/frame${w.hud === null ? ' (legacy)' : ''}`).join(', ');
    add(c, 'hudMsPerFrame (riferimento)', 'INFO', v);
    c.perf = a;
  } else {
    const b = ref.perf?.norm ?? null;
    const cmp = comparePerf(b, a);
    if (!b) add(c, 'hudMsPerFrame ≤ baseline', 'N.A.', 'perf del baseline assente');
    else if (!cmp) add(c, 'hudMsPerFrame ≤ baseline', 'N.A.', 'nessuna finestra confrontabile tra i due perf.json');
    else {
      add(c, 'hudMsPerFrame ≤ baseline', cmp.ok ? 'PASS' : 'FAIL', `${it(cmp.after, 2)} ms/frame contro ${it(cmp.before, 2)} (${cmp.metric}${LIM.perfTol ? `, tolleranza ${it(LIM.perfTol, 2)}` : ''})`);
      add(c, 'per finestra', 'INFO', Object.entries(cmp.windows).map(([k, w]) => `${k} ${it(w.before, 2)} → ${it(w.after, 2)}`).join('; '));
      c.cmp = cmp;
      const wk = Object.entries(cmp.windows).sort((x, y) => y[1].after - y[1].before - (x[1].after - x[1].before))[0];
      if (!cmp.ok && wk) c.worst = { run: 'perf', state: wk[0], vp: '1280x720', element: `${it(wk[1].before, 2)} → ${it(wk[1].after, 2)} ms/frame`, value: wk[1].after };
    }
    c.perf = a;
  }
  const st = ctx.statics;
  if (!st) add(c, 'niente `backdrop-filter`', 'N.A.', 'sorgenti non disponibili');
  else {
    add(c, 'niente `backdrop-filter`', st.backdrop.length ? 'FAIL' : 'PASS', `${st.backdrop.length} usi in ${st.source}${st.backdrop.length ? `: ${st.backdrop.slice(0, 4).map((b) => `${b.file}:${b.line}`).join(', ')}` : ''}`);
    if (st.backdrop.length && !c.worst) c.worst = { run: 'src', state: st.backdrop[0].file, vp: null, element: `riga ${st.backdrop[0].line}: ${st.backdrop[0].text}`, value: null };
  }
  add(c, 'letture di layout in `frame()`', 'INFO', 'non misurate da questo strumento (grep a mano / revisione)');
  c.key = c.cmp ? c.cmp.after : isNum(a?.total) ? a.total : null;
  c.keyLabel = 'ms/frame';
  c.value = c.cmp ? `${it(c.cmp.after, 2)} ms/frame (baseline ${it(c.cmp.before, 2)})` : a ? c.subs[0].value : 'perf assente';
  return done(c);
}

function G11(ctx) {
  const c = crit('G11', 'Aggiornamenti per parti', `0 \`childList\` in #hud durante un \`update()\` senza cambi; ≤ ${LIM.mutations} mutazioni per decisione; 0 \`innerHTML\` fuori dai costruttori`);
  const has = (x) => Object.values(x.probes).some((p) => p && (p.idleUpdate || p.mutations));
  const src = pick(ctx, has);
  if (!src) add(c, 'sonde delle mutazioni', 'N.A.', 'la misura non registra le mutazioni (ui-audit precedente al §8.4, run normal)');
  else {
    fromNote(ctx, src, c);
    const probes = Object.entries(src.probes).filter(([, p]) => p);
    const idle = probes.filter(([, p]) => p.idleUpdate).map(([run, p]) => ({ run, ...p.idleUpdate }));
    const cl = (x) => (x.registry && isNum(x.registry.childList) ? x.registry.childList : x.observer?.childList);
    if (!idle.length) add(c, '`update()` senza cambi: 0 childList', 'N.A.', 'sonda non eseguita');
    else {
      const bad = idle.filter((x) => !x.ok);
      add(c, '`update()` senza cambi: 0 childList', bad.length ? 'FAIL' : 'PASS', idle.map((x) => `${x.run}: childList ${cl(x) ?? '·'}${x.registry ? ' (registro)' : ' (osservatore)'}`).join('; '));
      if (bad[0]) c.worst = { run: bad[0].run, state: 'update() senza cambi', vp: '1280x720', element: `childList ${cl(bad[0])}, attributi ${bad[0].registry?.attributes ?? bad[0].observer?.attributes ?? '·'}`, value: cl(bad[0]) };
    }
    const mut = probes.filter(([, p]) => p.mutations).map(([run, p]) => ({ run, ...p.mutations }));
    const tot = (x) => {
      if (!x) return null;
      const s = x.registry && isNum(x.registry.childList) ? x.registry : x.observer;
      return s ? (s.childList || 0) + (s.attributes || 0) + (s.characterData || 0) : null;
    };
    if (!mut.length) add(c, `mutazioni per decisione ≤ ${LIM.mutations}`, 'N.A.', 'sonda non eseguita');
    else {
      const bad = mut.filter((m) => tot(m.decision) > LIM.mutations);
      add(c, `mutazioni per decisione ≤ ${LIM.mutations}`, bad.length ? 'FAIL' : 'PASS', mut.map((m) => `${m.run}: decisione ${tot(m.decision) ?? '·'}, ciclo di piazzamento ${tot(m.cycle) ?? '·'}${m.decision?.registry ? ' (registro)' : ' (osservatore)'}`).join('; '));
      if (bad[0] && !c.worst) c.worst = { run: bad[0].run, state: 'decisione (draw 6)', vp: '1280x720', element: JSON.stringify(bad[0].decision.registry ?? bad[0].decision.observer), value: tot(bad[0].decision) };
      const reg = mut.filter((m) => m.decision?.registry && isNum(m.decision.registry.innerHTML));
      if (!reg.length) add(c, '`innerHTML` a runtime (registro HUD) = 0', 'N.A.', 'registro `__VA_HUD_AUDIT.mutations` assente (build senza `?audit`)');
      else {
        const ih = reg.map((m) => ({ run: m.run, n: (m.decision.registry.innerHTML || 0) + (m.cycle?.registry?.innerHTML || 0) }));
        const badI = ih.filter((x) => x.n > 0);
        add(c, '`innerHTML` a runtime (registro HUD) = 0', badI.length ? 'FAIL' : 'PASS', ih.map((x) => `${x.run}: ${x.n}`).join('; '));
        if (badI[0] && !c.worst) c.worst = { run: badI[0].run, state: 'ciclo + decisione', vp: '1280x720', element: `${badI[0].n} innerHTML`, value: badI[0].n };
      }
    }
    c.key = idle.length ? Math.max(...idle.map((x) => cl(x) ?? 0)) : null;
    c.keyLabel = 'childList su update() senza cambi';
  }
  const st = ctx.statics;
  if (st) {
    const out = st.innerHTML.filter((x) => !x.inCtor);
    add(c, '`innerHTML` nei sorgenti (euristica, informativa)', 'INFO', `${st.innerHTML.length} assegnazioni in ${st.source}, ${out.length} fuori da un \`constructor\`${out.length ? `: ${distinct(out, (x) => `${x.file}:${x.fn}`).slice(0, 6).map((x) => `${x.file}:${x.line} (${x.fn ?? '?'})`).join(', ')}${out.length > 6 ? ' …' : ''}` : ''}`);
  }
  c.value = c.subs.filter((s) => s.required).map((s) => `${s.name}: ${s.value}`).join(' · ');
  return done(c);
}

function G12(ctx) {
  const c = crit('G12', 'Moto ridotto', 'flusso completo; 0 animazioni di `transform` con durata > 0 (WAAPI, CSS, GSAP); tempi di partita ±5%');
  const R = ctx.reduced?.data;
  if (!R) {
    add(c, 'run con moto ridotto', 'N.A.', 'reduced.json assente (ui-audit --reduced)');
    return done(c);
  }
  const m = R.modes?.reduce;
  if (!m) {
    add(c, 'run con moto ridotto', 'N.A.', `modo «reduce» non eseguito${R.errors?.length ? ` (${R.errors.join('; ')})` : ''}`);
    return done(c);
  }
  const flow = Array.isArray(m.phases) && m.phases.some((p) => p.phase === 'VICTORY');
  add(c, 'media query attiva', m.calm ? 'PASS' : 'FAIL', m.calm ? '(prefers-reduced-motion: reduce) ✓' : 'la media query non risulta attiva');
  add(c, 'flusso completo fino alla vittoria', flow ? 'PASS' : 'FAIL', (m.phases || []).map((p) => p.phase).join(' → ') || '—');
  const moving = m.animations?.moving;
  add(c, 'animazioni di transform WAAPI/CSS con durata > 0', isNum(moving) ? (moving ? 'FAIL' : 'PASS') : 'N.A.', isNum(moving) ? `${moving} su ${m.animations.count}` : 'non misurate');
  const gs = m.gsapTweens;
  add(c, 'tween GSAP di transform', gs ? (gs.count ? 'FAIL' : 'PASS') : 'N.A.', gs ? `${gs.count}` : 'sonda GSAP assente (registro `?audit`)');
  const d = R.matchTimeDelta;
  add(c, `durata della partita ±${LIM.matchTime * 100}%`, isNum(d) ? (Math.abs(d) <= LIM.matchTime ? 'PASS' : 'FAIL') : 'N.A.', isNum(d) ? `${d > 0 ? '+' : ''}${it(d * 100)}%` : 'manca il modo no-preference');
  const mv = (m.animations?.list || []).filter((x) => x.moving)[0];
  const tw = (gs?.list || [])[0];
  c.worst = mv ? { run: 'reduce', state: mv.kind ?? 'animazione', vp: null, element: `${mv.target ?? ''} ${mv.name || (mv.props || []).join('/')} ${mv.duration ?? ''}ms`, value: null } : tw ? { run: 'reduce', state: `gsap.${tw.method}`, vp: null, element: `${tw.target} ${(tw.props || []).join('/')} ${tw.duration}s`, value: null } : null;
  c.key = (isNum(moving) ? moving : 0) + (gs ? gs.count : 0);
  c.keyLabel = 'animazioni di transform';
  c.value = `${isNum(moving) ? moving : '·'} WAAPI/CSS, ${gs ? gs.count : '·'} GSAP; durata ${isNum(d) ? `${d > 0 ? '+' : ''}${it(d * 100)}%` : '·'}`;
  return done(c);
}

function G13(ctx) {
  const c = crit('G13', 'Cifre tabulari', `larghezza del box del numero del duello costante ±${it(LIM.digits)} px durante il conteggio`);
  const has = (x) => Object.values(x.probes).some((p) => Array.isArray(p?.duelDigits) && p.duelDigits.length);
  const src = pick(ctx, has);
  if (!src) {
    add(c, 'box delle cifre', 'N.A.', 'la misura non registra le cifre del duello (run normal del nuovo ui-audit)');
    return done(c);
  }
  fromNote(ctx, src, c);
  const dd = Object.entries(src.probes).flatMap(([run, p]) => (Array.isArray(p?.duelDigits) ? p.duelDigits : []).map((d) => ({ run, ...d })));
  const sides = dd.flatMap((d) => (d.sides || []).map((s, i) => (s ? { d, i, ...s } : null)).filter(Boolean));
  const spread = sides.length ? Math.max(...sides.map((s) => s.spread ?? 0)) : null;
  const bad = dd.filter((d) => d.ok === false);
  const unk = dd.filter((d) => d.ok === null || d.ok === undefined);
  add(c, 'escursione del box per round', bad.length ? 'FAIL' : unk.length || !dd.length ? 'N.A.' : 'PASS', `${dd.length} round, ${sides.length} lati; escursione max ${it(spread, 2)} px (${dd[0]?.selector ?? '·'})`);
  const w = sides.sort((a, b) => (b.spread ?? 0) - (a.spread ?? 0))[0];
  if (w && (w.spread ?? 0) > LIM.digits) c.worst = { run: w.d.run, state: `round ${w.d.round}`, vp: '1280x720', element: `duello P${w.i + 1}: ${it(w.min, 2)}–${it(w.max, 2)} px`, value: w.spread };
  c.key = spread;
  c.keyLabel = 'escursione max px';
  c.value = `escursione max ${it(spread, 2)} px su ${dd.length} round`;
  return done(c);
}

function G14(ctx) {
  const c = crit('G14', 'Test funzionali', '`flow-test`, `quit-test`, `online-e2e` verdi senza modifiche');
  const t = ctx.tests;
  const need = ['flow-test', 'quit-test', 'online-e2e'];
  if (!t) add(c, 'esiti', 'N.A.', 'non eseguiti da questo strumento: passare --tests flow-test=pass,quit-test=pass,online-e2e=pass (o un JSON)');
  else
    for (const n of need) {
      const v = t[n];
      add(c, n, v === undefined ? 'N.A.' : v ? 'PASS' : 'FAIL', v === undefined ? 'esito non fornito' : v ? 'verde' : 'rosso');
      if (v === false && !c.worst) c.worst = { run: 'test', state: n, vp: null, element: 'rosso', value: false };
    }
  c.key = t ? need.filter((n) => t[n] === false).length : null;
  c.keyLabel = 'test rossi';
  c.value = t ? need.map((n) => `${n} ${t[n] === undefined ? '·' : t[n] ? '✓' : '✕'}`).join(', ') : 'non forniti';
  return done(c);
}

function G15(ctx) {
  const c = crit('G15', 'Galleria a 360 schede', 'apertura ≤ 150 ms (attività lunga); filtro ≤ 16 ms di lavoro dopo un debounce ≤ 80 ms; `[data-id]` senza filtro = roster; misurato a ×2,5 nodi (`galleryProbe`)');
  const G = ctx.gallery?.data;
  if (!G) {
    add(c, 'sonda della galleria', 'N.A.', 'gallery.json assente (ui-audit --gallery-probe)');
    return done(c);
  }
  const v = G.verdict ?? {};
  const o = G.openProbed ?? G.open;
  const f = G.filterProbed ?? G.filter;
  add(c, 'apertura ≤ 150 ms', v.openOk === undefined ? 'N.A.' : v.openOk ? 'PASS' : 'FAIL', o ? `openGallery ${it(o.openGallerySyncMs)} ms, eccesso sull’attività lunga ${it(o.excessTaskMs)} ms (max ${it(o.longestTaskMs)} ms), ${o.nodes ?? '·'} nodi` : '—');
  add(c, 'filtro ≤ 16 ms dopo debounce ≤ 80 ms', v.filterOk === undefined ? 'N.A.' : v.filterOk ? 'PASS' : f && f.workMs === null ? 'N.A.' : 'FAIL', f ? `debounce ${it(f.debounceMs)} ms, lavoro ${it(f.workMs)} ms, ${f.results ?? '·'} risultati` : '—');
  add(c, '`[data-id]` senza filtro = roster', G.dataId ? (G.dataId.ok ? 'PASS' : 'FAIL') : 'N.A.', G.dataId ? `${G.dataId.count} su ${G.dataId.roster}` : '—');
  add(c, 'misura a ×2,5 nodi (`galleryProbe`)', G.openProbed ? 'PASS' : 'N.A.', G.openProbed ? `×${it(G.factor, 2)}, ${G.nodesProbed ?? o?.nodes ?? '·'} nodi` : 'galleryProbe assente in questa build: misurato solo ×1');
  if (v.openOk === false) c.worst = { run: 'gallery', state: 'apertura', vp: '1280x720', element: `openGallery ${it(o?.openGallerySyncMs)} ms, eccesso ${it(o?.excessTaskMs)} ms`, value: o?.excessTaskMs };
  else if (v.filterOk === false) c.worst = { run: 'gallery', state: 'filtro «gojo»', vp: '1280x720', element: `debounce ${it(f?.debounceMs)} ms, lavoro ${it(f?.workMs)} ms`, value: f?.workMs };
  c.key = isNum(o?.excessTaskMs) ? o.excessTaskMs : null;
  c.keyLabel = 'ms oltre il frame all’apertura';
  c.value = `apertura ${it(o?.openGallerySyncMs)} ms${isNum(o?.excessTaskMs) ? ` (+${it(o.excessTaskMs)} ms oltre il frame)` : isNum(o?.longestTaskMs) ? ` (attività lunga max ${it(o.longestTaskMs)} ms)` : ''}; filtro ${isNum(f?.workMs) ? `${it(f.workMs)} ms` : 'non misurato'}; scala ${G.openProbed ? `×${it(G.factor, 2)}` : '×1'}`;
  return done(c);
}

function G16(ctx) {
  const c = crit('G16', 'Touch 1180×820', 'tablet obiettivo: `hasTouch`, bersagli ≥ 44 px; nessuna informazione solo su hover; piazzamento al tocco; tocco su colonna occupata senza `slotKey`; pausa al tocco');
  if (ctx.tablet === 'unsupported') {
    add(c, 'tablet', 'N.A.', 'tablet dichiarato non supportato (--tablet unsupported)');
    return done(c);
  }
  const T = ctx.touch?.data;
  if (!T) {
    add(c, 'run touch', 'N.A.', 'touch.json assente (ui-audit --touch)');
    return done(c);
  }
  const st = T.states ?? {};
  const under = Object.entries(st).map(([k, v]) => [k, v.under44]);
  const tot = under.reduce((a, [, n]) => a + (n || 0), 0);
  add(c, 'bersagli ≥ 44 px (titolo, piazzamento, pausa)', under.length ? (tot ? 'FAIL' : st.pause ? 'PASS' : 'N.A.') : 'N.A.', under.length ? `${under.map(([k, n]) => `${k} ${n}`).join(', ')} sotto 44 px${st.pause ? '' : '; pausa non misurata'}` : '—');
  add(c, 'piazzamento al tocco', T.tapFree ? (T.tapFree.ok ? 'PASS' : 'FAIL') : 'N.A.', T.tapFree ? `colonna ${T.tapFree.col}: ${T.tapFree.placed ? 'piazza' : 'non piazza'}` : '—');
  add(c, 'colonna occupata senza `slotKey`', T.tapTaken ? (T.tapTaken.ok ? 'PASS' : 'FAIL') : 'N.A.', T.tapTaken ? `slotKey ×${T.tapTaken.slotKeyCalls ?? '·'}, occupante nel prompt ${T.tapTaken.occupantShown ? 'sì' : 'no'}` : '—');
  add(c, 'pausa al tocco', T.pause ? (T.pause.ok ? 'PASS' : 'FAIL') : 'N.A.', T.pause ? (T.pause.button ? `«${T.pause.button.text}» ${T.pause.button.w}×${T.pause.button.h} → ${T.pause.opened ? 'aperta' : 'non aperta'}` : 'nessun bottone visibile') : '—');
  add(c, 'nessuna informazione solo su hover', 'INFO', 'non misurato (revisione)');
  add(c, 'emulazione', 'INFO', `${T.mediaEmulation ?? '·'}; pointer coarse ${T.media?.pointerCoarse ? 'sì' : 'no'}`);
  const tabRows = ctx.rows.filter((r) => r.vp === 'tablet-1180x820');
  if (tabRows.length) add(c, 'catture alla viewport tablet (senza tocco emulato): bersagli < 44 px', 'INFO', `${distinct(tabRows.flatMap((r) => r.s.touchTargets || []), tkey).length} distinti`);
  const worstState = under.sort((a, b) => (b[1] || 0) - (a[1] || 0))[0];
  if (worstState && worstState[1]) {
    const t0 = st[worstState[0]].touchTargets?.[0];
    c.worst = { run: 'touch', state: worstState[0], vp: 'tablet-1180x820', element: t0 ? `${t0.panel}: «${t0.text}» ${t0.w}×${t0.h}` : `${worstState[1]} bersagli`, value: worstState[1] };
  } else if (T.pause && !T.pause.ok) c.worst = { run: 'touch', state: 'pausa', vp: 'tablet-1180x820', element: T.pause.button ? `«${T.pause.button.text}» ${T.pause.button.w}×${T.pause.button.h}` : 'nessun bottone di pausa', value: null };
  c.key = tot;
  c.keyLabel = 'bersagli < 44 px (touch)';
  c.value = `${tot} bersagli < 44 px; tocco libero ${T.tapFree?.ok ? '✓' : '✕'}, occupato ${T.tapTaken?.ok ? '✓' : '✕'}, pausa ${T.pause?.ok ? '✓' : '✕'}`;
  return done(c);
}

function G17(ctx) {
  const c = crit('G17', 'Font e glifi', 'nessun peso sintetizzato (solo pesi caricati in `document.fonts`); glifi resi come SVG');
  const has = (x) => x.rows.some((r) => Array.isArray(r.s.fontsUsed));
  const src = pick(ctx, has);
  if (!src) {
    add(c, 'facce usate dai testi', 'N.A.', 'la misura non registra i font (ui-audit precedente al G17)');
    return done(c);
  }
  fromNote(ctx, src, c);
  const rows = src.rows.filter((r) => Array.isArray(r.s.fontsUsed));
  const issues = rows.flatMap((r) => (r.s.fontIssues || []).map((f) => ({ r, f })));
  const du = distinct(issues, (x) => `${x.f.family}|${x.f.weight}|${x.f.style}`);
  add(c, 'facce non caricate', du.length ? 'FAIL' : 'PASS', du.length ? du.map((x) => `${x.f.family} ${x.f.weight}${x.f.style !== 'normal' ? ` ${x.f.style}` : ''} (${x.f.reason}, es. «${x.f.sample}»)`).join('; ') : `0 in ${rows.length} catture-viewport`);
  const loaded = rows.find((r) => Array.isArray(r.s.fontsLoaded))?.s.fontsLoaded;
  if (loaded) add(c, 'facce caricate', 'INFO', loaded.map((f) => `${f.family} ${f.weight}${f.style !== 'normal' ? ` ${f.style}` : ''}`).join(', '));
  add(c, 'glifi resi come SVG', 'INFO', 'non verificato dal DOM registrato (revisione)');
  if (du[0]) c.worst = W(du[0].r, `${du[0].f.family} ${du[0].f.weight} ${du[0].f.reason}, ${du[0].f.count}× «${du[0].f.sample}» (${(du[0].f.panels || []).join(', ')})`, du[0].f.count);
  c.key = du.length;
  c.keyLabel = 'facce non caricate';
  c.value = `${du.length} facce usate ma non caricate`;
  return done(c);
}

const CRITERIA = [G0, G1, G2, G3, G4, G5, G6, G7, G8, G9, G10, G11, G12, G13, G14, G15, G16, G17];
function evaluate(ctx, ref) {
  return CRITERIA.map((f) => {
    try {
      return f(ctx, ref);
    } catch (e) {
      const c = crit(f.name, f.name, '—');
      add(c, 'valutazione', 'N.A.', `errore dello strumento: ${e.message}`);
      warn(`${ctx.label} ${f.name}: ${e.stack}`);
      return done(c);
    }
  });
}

/* ══════════════════════════════════════════════════════════════════════════
   Per-viewport numbers (same definitions as docs/ui-audit/baseline/summary.json)
   ══════════════════════════════════════════════════════════════════════════ */
function vpMetrics(ctx) {
  const out = {};
  for (const vp of VP_IDS) {
    const rows = ctx.rows.filter((r) => r.vp === vp);
    if (!rows.length) {
      out[vp] = null;
      continue;
    }
    const dec = rows.filter((r) => r.decision);
    const uniq = (f) => {
      const m = new Map();
      for (const r of rows) for (const x of f(r) ?? []) m.set(tkey(x), x);
      return m.size;
    };
    const maxBy = (arr, f) => {
      let best = null;
      for (const r of arr) {
        const v = f(r);
        if (isNum(v) && (best === null || v > best.v)) best = { v, st: `${r.run}/${r.state}` };
      }
      return best;
    };
    const minOf = (f) => {
      const v = rows.map(f).filter(isNum);
      return v.length ? Math.min(...v) : null;
    };
    const gated = rows.filter((r) => r.decision || STILL_DUEL.has(r.state));
    out[vp] = {
      captures: rows.length,
      decisionCaptures: dec.length,
      coverageDecisionMean: dec.length ? r1(dec.reduce((s, r) => s + (r.s.coverage || 0), 0) / dec.length) : null,
      coverageDecisionMax: maxBy(dec, (r) => r.s.coverage),
      coverageAllMax: maxBy(rows, (r) => r.s.coverage),
      tableCoveredDecisionMax: maxBy(dec, (r) => r.s.tableCovered),
      p0DecisionMax: maxBy(dec, (r) => p0MaxPct(r) ?? 0),
      p0PxGatedMax: maxBy(gated, (r) => p0Px(r)),
      legacyDecisionMax: maxBy(dec, (r) => (isNum(r.s.legacyTargetMax) ? r.s.legacyTargetMax : hasCls(r) ? null : p0MaxPct(r) ?? 0)),
      statesWithCollisions: rows.filter((r) => (r.s.overlaps || []).length).length,
      collisions64: rows.filter((r) => (r.s.overlaps || []).some((o) => o.px > LIM.overlapPx)).length,
      textsBelowUnique: uniq((r) => r.s.below),
      minPx: minOf((r) => r.s.minPx),
      lowContrastUnique: uniq((r) => r.s.lowContrast),
      minContrast: minOf((r) => r.s.minContrast),
      truncatedUnique: uniq((r) => r.s.truncated),
      clippedUnique: uniq((r) => r.s.clippedTexts),
      duplicatesUnique: uniq((r) => (r.s.duplicates || []).map((d) => ({ ...d, panel: (d.panels || []).join('+') }))),
      smallTargets: uniq((r) => r.s.smallTargets),
      touchTargets: uniq((r) => r.s.touchTargets),
      aspectBad: rows.some((r) => r.s.aspectCheck) ? rows.filter((r) => r.s.aspectCheck && !r.s.aspectCheck.ok).length : null,
      fontIssues: rows.some((r) => Array.isArray(r.s.fontsUsed)) ? distinct(rows.flatMap((r) => r.s.fontIssues || []), (f) => `${f.family}|${f.weight}|${f.style}`).length : null,
      scrimFullMax: rows.some((r) => isNum(r.s.scrimFull)) ? Math.max(...rows.filter((r) => CLASSES[r.cls]?.scrim && isNum(r.s.scrimFull)).map((r) => r.s.scrimFull), 0) : null,
    };
  }
  return out;
}
/** the baseline numbers recomputed here against summary.json: proves the readers match the baseline's own */
function checkSummary(metrics, summary) {
  if (!summary) return null;
  const diffs = [];
  let compared = 0;
  const same = (a, b) => (isNum(a) && isNum(b) ? Math.abs(a - b) < 0.051 : a === b);
  for (const vp of VP_IDS) {
    const m = metrics[vp];
    const s = summary[vp];
    if (!m || !s) continue;
    const pairs = [
      ['coverageDecisionMean', m.coverageDecisionMean, s.coverageDecisionMean],
      ['coverageDecisionMax', m.coverageDecisionMax?.v, s.coverageDecisionMax?.v],
      ['coverageAllMax', m.coverageAllMax?.v, s.coverageAllMax],
      ['tableCoveredDecisionMax', m.tableCoveredDecisionMax?.v, s.tableCoveredDecisionMax],
      ['activeTargetCoveredDecisionMax', m.p0DecisionMax?.v, s.activeTargetCoveredDecisionMax?.v],
      ['statesWithCollisions', m.statesWithCollisions, Array.isArray(s.statesWithCollisions) ? s.statesWithCollisions.length : undefined],
      ['textsBelowUnique', m.textsBelowUnique, s.textsBelowUnique],
      ['minPx', m.minPx, s.minPx],
      ['lowContrastUnique', m.lowContrastUnique, s.lowContrastUnique],
      ['minContrast', m.minContrast, s.minContrast],
      ['truncatedUnique', m.truncatedUnique, s.truncatedUnique],
      ['duplicatesUnique', m.duplicatesUnique, s.duplicatesUnique],
      ['smallTargets', m.smallTargets, s.smallTargets],
      ['touchTargets', m.touchTargets, s.touchTargets],
    ];
    for (const [k, a, b] of pairs) {
      if (b === undefined) continue;
      compared++;
      if (!same(a, b)) diffs.push({ vp, key: k, computed: a, summary: b });
    }
  }
  return { compared, ok: diffs.length === 0, diffs };
}

/* ══════════════════════════════════════════════════════════════════════════
   Contact sheets (sharp)
   ══════════════════════════════════════════════════════════════════════════ */
const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function findShot(dirs, entry, run, state, vpId, suffix = '') {
  const short = vpId.startsWith('tablet') ? 'tablet' : vpId.split('x')[0];
  const cands = [];
  for (const d of dirs) {
    if (!d) continue;
    const f = entry?.vps?.[vpId]?.file;
    if (f) cands.push(path.join(d, suffix ? f.replace(/\.png$/, `${suffix}.png`) : f));
    cands.push(path.join(d, 'shots', run, `${state}@${vpId}${suffix}.png`));
    cands.push(path.join(d, run, `${state}@${vpId}${suffix}.png`));
    if (!suffix) for (const ext of ['jpg', 'png']) cands.push(path.join(d, `shots-${short}`, `${run}--${state}.${ext}`));
  }
  return cands.find((p) => exists(p)) ?? null;
}
async function compareSheet(sharp, vpId, pairs, outFile, title) {
  const vp = VPS.find((v) => v.id === vpId);
  const TW = 560;
  const th = Math.round((TW * vp.h) / vp.w);
  const GAP = 12;
  const LAB = 28;
  const HEAD = 52;
  const rowH = LAB + th + GAP;
  const width = GAP * 3 + TW * 2;
  const height = HEAD + pairs.length * rowH + GAP;
  const comps = [];
  const svg = [
    `<text x="${GAP}" y="22" font-family="monospace" font-size="16" fill="#f2ede4">${xmlEsc(title)}</text>`,
    `<text x="${GAP}" y="44" font-family="monospace" font-size="13" fill="#b9b3a8">BASELINE · prima</text>`,
    `<text x="${GAP * 2 + TW}" y="44" font-family="monospace" font-size="13" fill="#b9b3a8">NUOVO · dopo</text>`,
  ];
  for (const [i, p] of pairs.entries()) {
    const y = HEAD + i * rowH;
    svg.push(`<text x="${GAP}" y="${y + 19}" font-family="monospace" font-size="13" fill="#f2ede4">${xmlEsc(p.label)}</text>`);
    for (const [k, file] of [p.left, p.right].entries()) {
      const x = GAP + k * (TW + GAP);
      if (file) {
        try {
          comps.push({ input: await sharp(file).resize(TW, th, { fit: 'fill' }).toBuffer(), left: x, top: y + LAB });
          continue;
        } catch (e) {
          warn(`${file}: ${e.message}`);
        }
      }
      svg.push(`<rect x="${x}" y="${y + LAB}" width="${TW}" height="${th}" fill="#1b1c20" stroke="#3a3b40"/>`);
      svg.push(`<text x="${x + TW / 2}" y="${y + LAB + th / 2}" text-anchor="middle" font-family="monospace" font-size="14" fill="#8a857c">${xmlEsc(k === 0 ? p.leftMissing ?? 'assente nel baseline' : 'assente nella nuova misura')}</text>`);
    }
  }
  const overlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">${svg.join('')}</svg>`);
  await sharp({ create: { width, height, channels: 3, background: '#0e0f12' } })
    .composite([...comps, { input: overlay, left: 0, top: 0 }])
    .jpeg({ quality: 74 })
    .toFile(outFile);
}
async function makeSheets(before, after, outDir) {
  let sharp;
  try {
    sharp = require('sharp');
  } catch {
    return { error: 'sharp non disponibile', sheets: [] };
  }
  const sheets = [];
  const byKey = (ctx) => new Map(ctx.audit.results.map((e) => [`${e.run}/${e.state}`, e]));
  const B = byKey(before);
  const N = byKey(after);
  const cov = (e, vp) => (e?.vps?.[vp] && isNum(e.vps[vp].coverage) ? e.vps[vp].coverage : null);
  const build = (vpId, list, suffix = '') =>
    list
      .map((key) => {
        const [run, state] = key.split('/');
        const m = mapState(state);
        const eN = N.get(key);
        const oldKey = m.old ? `${run}/${m.old}` : null;
        const eB = oldKey ? B.get(oldKey) : null;
        const left = oldKey ? findShot(before.shotDirs, eB, run, m.old, vpId, suffix) : null;
        const right = findShot(after.shotDirs, eN, run, state, vpId, suffix);
        if (!left && !right) return null;
        const map = !m.old ? ' (nuovo stato)' : m.old !== state ? ` ← ${m.old}${m.approx ? ' ≈' : ''}` : '';
        const cb = cov(eB, vpId);
        const cn = cov(eN, vpId);
        return {
          key,
          label: `${key}${map}${cb !== null || cn !== null ? `   copertura ${it(cb)}% → ${it(cn)}%` : ''}`,
          left,
          right,
          leftMissing: !m.old ? 'stato nuovo: nessun equivalente' : null,
        };
      })
      .filter(Boolean);
  for (const vpId of ['1280x720', '1920x1080']) {
    const pairs = build(vpId, SHEET_STATES);
    const file = path.join(outDir, `compare-${vpId}.jpg`);
    if (!pairs.length) {
      sheets.push({ vp: vpId, file: null, pairs: 0, missing: SHEET_STATES.length });
      continue;
    }
    await compareSheet(sharp, vpId, pairs, file, `VERSUS // ARCHIVE · HUD prima / dopo · ${vpLabel(vpId)}`);
    sheets.push({ vp: vpId, file, pairs: pairs.length, leftMissing: pairs.filter((p) => !p.left).map((p) => p.key), rightMissing: pairs.filter((p) => !p.right).map((p) => p.key) });
  }
  const cvd = build('1280x720', CVD_STATES, '~achromatopsia');
  if (cvd.length) {
    const file = path.join(outDir, 'compare-cvd-1280x720.jpg');
    await compareSheet(sharp, '1280x720', cvd, file, 'Acromatopsia (CDP) · prima / dopo · 1280×720');
    sheets.push({ vp: '1280x720', kind: 'cvd', file, pairs: cvd.length, leftMissing: cvd.filter((p) => !p.left).map((p) => p.key), rightMissing: cvd.filter((p) => !p.right).map((p) => p.key) });
  }
  return { sheets };
}

/* ══════════════════════════════════════════════════════════════════════════
   Reports
   ══════════════════════════════════════════════════════════════════════════ */
const tally = (cs) => ({ pass: cs.filter((c) => c.status === 'PASS').length, fail: cs.filter((c) => c.status === 'FAIL').length, na: cs.filter((c) => c.status === 'N.A.').length });
const verdictOf = (t) => (t.fail ? 'FAIL' : t.na ? (opt['--strict'] ? 'FAIL' : 'PASS (con N.A.)') : 'PASS');
const apiOf = (ctx) => {
  const a = {};
  for (const p of Object.values(ctx.probes)) if (p?.api) for (const [k, v] of Object.entries(p.api)) a[k] = a[k] || v;
  return Object.keys(a).length ? a : null;
};

function writeGateMd(file, after, before, crits, extra) {
  const L = [];
  const t = tally(crits);
  L.push('# Gate UI · G0–G17 (docs/UI-DESIGN.md §11.2)', '');
  L.push(`Esito: **${verdictOf(t)}** · ${t.pass} PASS · ${t.fail} FAIL · ${t.na} N.A. — generato da \`scripts/ui-gate.cjs\` il ${extra.when}.`, '');
  L.push('**Input**', '');
  L.push(`- Misura nuova: \`${rel(after.path)}\` (${after.audit.when ?? 's.d.'}, base \`${after.audit.base ?? '·'}\`), run ${after.audit.runs.join(', ') || '—'}, ${after.audit.results.length} catture, viewport ${after.vps.map(vpLabel).join(', ') || '—'}`);
  L.push(`- Baseline: \`${rel(before.path)}\` (${before.audit.when ?? 's.d.'})${before.extra ? `; misura aggiuntiva della build prima: \`${rel(before.extra.dir)}\`` : ''}`);
  for (const [k, v] of Object.entries({ 'perf nuovo': after.perf?.path, 'perf baseline': before.perf?.path, kbd: after.kbd?.path, reduced: after.reduced?.path, gallery: after.gallery?.path, touch: after.touch?.path, 'statico nuovo': after.statics?.source, 'statico baseline': before.statics?.source }))
    L.push(`- ${k}: ${v ? `\`${rel(v)}\`` : '—'}`);
  if (after.tests) L.push(`- test funzionali: ${Object.entries(after.tests).map(([k, v]) => `${k} ${v ? '✓' : '✕'}`).join(', ')}`);
  const api = apiOf(after);
  if (api) L.push(`- API della build (sonde di ui-audit): ${Object.entries(api).map(([k, v]) => `${k} ${v ? '✓' : '✕'}`).join(' · ')}`);
  if (after.audit.errors.length) L.push(`- Errori registrati dalla misura: ${after.audit.errors.length} (${after.audit.errors.slice(0, 4).map(mdEsc).join('; ')}${after.audit.errors.length > 4 ? ' …' : ''})`);
  L.push('');
  L.push('| # | Criterio | Soglia | Misura | Caso peggiore | Esito |', '| --- | --- | --- | --- | --- | --- |');
  for (const c of crits) L.push(`| ${c.id} | ${mdEsc(c.title)} | ${mdEsc(c.threshold)} | ${mdEsc(c.value)} | ${mdEsc(wstr(c.worst))} | ${ICON[c.status]} |`);
  L.push('', 'PASS = misurato per intero e nel limite; FAIL = almeno una parte misurata fuori limite; N.A. = una parte richiesta non è stata misurata (motivo sotto).', '');
  L.push('## Dettaglio', '');
  for (const c of crits) {
    L.push(`### ${c.id} · ${c.title} — ${ICON[c.status]}`, '', `Soglia: ${c.threshold}`, '');
    for (const s of c.subs) L.push(`- ${s.status === 'INFO' ? 'ℹ' : ICON[s.status].split(' ')[0]} ${s.name}: ${s.value}${s.required ? '' : ''}`);
    if (c.worst) L.push(`- **Caso peggiore**: ${wstr(c.worst)}`);
    if (c.status === 'N.A.') L.push(`- **N.A.**: ${c.reason}`);
    for (const n of c.notes) L.push(`- Nota: ${n}`);
    if (c.files?.length) L.push(`- File: ${c.files.slice(0, 12).map((f) => `\`${f}\``).join(', ')}`);
    L.push('');
  }
  const g5 = crits.find((c) => c.id === 'G5');
  if (g5?.byClass) {
    L.push('## Copertura massima per classe di stato (% schermo)', '');
    L.push(`| Classe | Limite | ${VP_IDS.map(vpLabel).join(' | ')} |`, `| --- | ---: | ${VP_IDS.map(() => '---:').join(' | ')} |`);
    for (const [k, v] of Object.entries(g5.byClass))
      L.push(`| ${v.label} | ${v.limit}% | ${VP_IDS.map((vp) => (v.vps[vp] ? `${it(v.vps[vp].v)}${v.vps[vp].v > v.limit ? ' ✕' : ''} <sub>${v.vps[vp].st}</sub>` : '—')).join(' | ')} |`);
    L.push('');
  }
  L.push('## Copertura per stato (nuova misura, % schermo)', '');
  L.push(`| Stato | Classe | Limite | ${VP_IDS.map(vpLabel).join(' | ')} |`, `| --- | --- | ---: | ${VP_IDS.map(() => '---:').join(' | ')} |`);
  for (const e of after.audit.results) {
    const cls = classOf(e);
    const lim = CLASSES[cls]?.limit;
    L.push(`| ${e.run}/${e.state}${e.decision ? ' ◆' : ''}${e.scripted ? ' ⏱' : ''} | ${cls} | ${lim ? `${lim}%` : '—'} | ${VP_IDS.map((vp) => {
      const s = e.vps[vp];
      if (!s || !isNum(s.coverage)) return '—';
      return `${it(s.coverage)}${lim && s.coverage > lim ? ' ✕' : ''}`;
    }).join(' | ')} |`);
  }
  L.push('', '◆ = stato di decisione · ⏱ = cattura scriptata · ✕ = oltre il limite della classe', '');
  const na = crits.filter((c) => c.status === 'N.A.');
  if (na.length) {
    L.push('## Dati mancanti (N.A.)', '');
    for (const c of na) L.push(`- **${c.id}** ${c.title}: ${c.reason}`);
    L.push('');
  }
  if (extra.baselineCheck) {
    const b = extra.baselineCheck;
    L.push('## Controllo: i numeri del baseline ricalcolati qui', '');
    L.push(b.ok ? `Tutte le ${b.compared} cifre di \`summary.json\` coincidono con il ricalcolo di questo strumento.` : `${b.diffs.length} differenze su ${b.compared}: ${b.diffs.map((d) => `${vpLabel(d.vp)} ${d.key} ${d.computed} ≠ ${d.summary}`).join('; ')}`, '');
  }
  fs.writeFileSync(file, `${L.join('\n')}\n`);
}

function parseIssues() {
  const fallback = ['Testo troppo piccolo', 'Contrasto insufficiente sul render reale', 'Pannelli che si sovrappongono', 'Target 3D coperti', 'Nomi troncati', 'Doppioni', 'Copertura dello schermo', 'Accessibilità', 'Bug del motore trovato con le proiezioni', 'Frame time'];
  try {
    const t = fs.readFileSync(path.join(ROOT, 'docs', 'UI-BASELINE.md'), 'utf8');
    const sec = t.split('## Problemi trovati')[1]?.split('\n## ')[0] ?? '';
    const out = [];
    for (const m of sec.matchAll(/^(\d+)\. \*\*(.+?)\.?\*\*/gm)) out[Number(m[1]) - 1] = m[2].replace(/\s*\(.*\)$/, '').trim();
    return fallback.map((f, i) => out[i] || f);
  } catch {
    return fallback;
  }
}

function writeBeforeAfter(file, before, after, cb, ca, mB, mN, sheets, outDir) {
  const L = [];
  const tb = tally(cb);
  const ta = tally(ca);
  const find = (cs, id) => cs.find((c) => c.id === id);
  const link = (p) => (p ? path.relative(outDir, p).split(path.sep).join('/') : null);
  L.push('# Foglio prima/dopo · HUD di VERSUS // ARCHIVE', '');
  L.push(`**Prima**: baseline misurato il ${before.audit.when ?? 's.d.'} (\`${rel(before.path)}\`, ${before.audit.results.length} catture). **Dopo**: \`${rel(after.path)}\`, misurato il ${after.audit.when ?? 's.d.'} (${after.audit.results.length} catture, run ${after.audit.runs.join(', ') || '—'}).`, '');
  L.push('Come si legge: ogni cella è «prima → dopo (Δ)». Nel Δ, ✓ vuol dire che il numero migliora e ✗ che peggiora; «=» che non cambia; «—» che quel lato non ha la misura. I criteri G0–G17 sono quelli del §11.2 di `docs/UI-DESIGN.md`; il dettaglio di ogni verdetto è in [`gate.md`](gate.md).', '');
  L.push('## In breve', '');
  L.push(`- Gate dopo: **${verdictOf(ta)}** — ${ta.pass} PASS, ${ta.fail} FAIL, ${ta.na} N.A. (prima: ${tb.pass} PASS, ${tb.fail} FAIL, ${tb.na} N.A.).`);
  const fixed = ca.filter((c) => c.status === 'PASS' && find(cb, c.id)?.status === 'FAIL').map((c) => c.id);
  const still = ca.filter((c) => c.status === 'FAIL').map((c) => c.id);
  if (fixed.length) L.push(`- Criteri passati da FAIL a PASS: ${fixed.join(', ')}.`);
  if (still.length) L.push(`- Criteri ancora in FAIL: ${still.join(', ')}.`);
  const m1 = mB['1280x720'];
  const n1 = mN['1280x720'];
  if (m1 || n1) L.push(`- A 1280×720: copertura media nelle decisioni ${pair(m1?.coverageDecisionMean, n1?.coverageDecisionMean, 'lower')} % dello schermo; testi distinti sotto soglia ${pair(m1?.textsBelowUnique, n1?.textsBelowUnique, 'lower', 0)}; sotto 4,5:1 ${pair(m1?.lowContrastUnique, n1?.lowContrastUnique, 'lower', 0)}.`);
  L.push('');

  L.push('## Per criterio', '');
  L.push('| # | Criterio | Soglia | Prima | Dopo | Δ | Esito prima → dopo |', '| --- | --- | --- | --- | --- | --- | --- |');
  for (const a of ca) {
    const b = find(cb, a.id);
    let d = '';
    if (a.id === 'G10' && a.cmp) d = delta(a.cmp.before, a.cmp.after, 'lower', 2);
    else if (b && b.keyLabel === a.keyLabel) d = delta(b.key, a.key, a.keyBetter, a.id === 'G13' ? 2 : 1);
    const bval = a.id === 'G10' && a.cmp ? `${it(a.cmp.before, 2)} ms/frame` : b?.value || '—';
    L.push(`| ${a.id} | ${mdEsc(a.title)} | ${mdEsc(a.threshold)} | ${mdEsc(bval)} | ${mdEsc(a.value || '—')} | ${mdEsc(d)} | ${b ? b.status : '—'} → **${a.status}** |`);
  }
  L.push('');

  L.push('## Per risoluzione', '');
  L.push('Stesse definizioni di `docs/UI-BASELINE.md` («Numeri per risoluzione»): testi distinti per pannello e testo, su tutte le catture di quella risoluzione. ◆ = fasi di decisione.', '');
  const rows = [
    ['Catture', 'captures', null, 0],
    ['G5 · Copertura HUD ◆, media (% schermo)', 'coverageDecisionMean', 'lower', 1],
    ['G5 · Copertura HUD ◆, massima', (m) => m.coverageDecisionMax?.v, 'lower', 1],
    ['G5 · Copertura HUD, qualunque fase', (m) => m.coverageAllMax?.v, 'lower', 1],
    ['G5 · Sagoma del tavolo coperta ◆, massima (%)', (m) => m.tableCoveredDecisionMax?.v, 'lower', 1],
    ['G2 · Target P0 coperto ◆, massimo (%)', (m) => m.p0DecisionMax?.v, 'lower', 1],
    ['G2 · Target P0 coperto, px² max (◆ + showdown)', (m) => m.p0PxGatedMax?.v, 'lower', 0],
    ['G2 · Target con la geometria propria dello script ◆, max (%)', (m) => m.legacyDecisionMax?.v, 'lower', 1],
    ['G1 · Catture con pannelli sovrapposti (qualunque area)', 'statesWithCollisions', 'lower', 0],
    ['G1 · Catture con una coppia > 64 px²', 'collisions64', 'lower', 0],
    ['G3 · Testi distinti sotto soglia', 'textsBelowUnique', 'lower', 0],
    ['G3 · Corpo minimo misurato (px)', 'minPx', 'higher', 1],
    ['G4 · Testi distinti sotto 4,5:1', 'lowContrastUnique', 'lower', 0],
    ['G4 · Contrasto minimo', 'minContrast', 'higher', 2],
    ['G9 · Testi troncati (distinti)', 'truncatedUnique', 'lower', 0],
    ['G9 · Testi tagliati dal riquadro (distinti)', 'clippedUnique', 'lower', 0],
    ['G9 · Informazioni ripetute in più pannelli', 'duplicatesUnique', 'lower', 0],
    ['Bersagli < 24 px', 'smallTargets', 'lower', 0],
    ['Bersagli < 44 px', 'touchTargets', 'lower', 0],
    ['G0 · Catture con aspect della camera errato', 'aspectBad', 'lower', 0],
    ['G17 · Facce di font usate ma non caricate', 'fontIssues', 'lower', 0],
    ['G5 · `scrimFull` massimo (pausa, avvisi)', 'scrimFullMax', 'lower', 2],
  ];
  L.push(`| Misura | ${VP_IDS.map(vpLabel).join(' | ')} |`, `| --- | ${VP_IDS.map(() => '---').join(' | ')} |`);
  for (const [label, k, better, d] of rows) {
    const get = (m) => (m ? (typeof k === 'function' ? k(m) : m[k]) : undefined);
    L.push(`| ${label} | ${VP_IDS.map((vp) => pair(get(mB[vp]), get(mN[vp]), better, d)).join(' | ')} |`);
  }
  L.push('', 'Il numero di catture cresce nella nuova misura (stati nuovi: Squadra aperta, catture scriptate): i conteggi di testi distinti restano confrontabili, le medie e i massimi anche. Nel baseline 11 catture a 1280×720 sono falsate dal bug dell’aspect (problema 9).', '');

  const issues = parseIssues();
  const MAP = [
    { crit: ['G3'], m: 'textsBelowUnique', d: 0, extra: (m) => `corpo minimo ${it(m?.minPx)} px` },
    { crit: ['G4'], m: 'lowContrastUnique', d: 0, extra: (m) => `minimo ${it(m?.minContrast, 2)}:1` },
    { crit: ['G1'], m: 'collisions64', d: 0 },
    { crit: ['G2'], m: (m) => m?.p0DecisionMax?.v, d: 1, unit: '%' },
    { crit: ['G9'], sub: 'troncati', m: 'truncatedUnique', d: 0 },
    { crit: ['G9'], sub: 'doppioni', m: 'duplicatesUnique', d: 0 },
    { crit: ['G5'], m: 'coverageDecisionMean', d: 1, unit: '%' },
    { crit: ['G6', 'G7', 'G8', 'G16'], m: 'touchTargets', d: 0, label: 'bersagli < 44 px' },
    { crit: ['G0'], m: 'aspectBad', d: 0 },
    { crit: ['G10'] },
  ];
  L.push('## I problemi del baseline (`docs/UI-BASELINE.md`, 1–10)', '');
  L.push('| # | Problema | Criteri | Prima (1280×720) | Adesso (1280×720) | Stato |', '| --- | --- | --- | --- | --- | --- |');
  MAP.forEach((x, i) => {
    const sts = x.crit.map((id) => {
      const c = find(ca, id);
      if (!c) return 'N.A.';
      if (x.sub) return c.subs.find((s) => s.name.startsWith(x.sub))?.status ?? 'N.A.';
      return c.status;
    });
    const get = (m) => (typeof x.m === 'function' ? x.m(m) : x.m ? m?.[x.m] : undefined);
    let b = x.m ? get(m1) : undefined;
    let n = x.m ? get(n1) : undefined;
    if (x.crit[0] === 'G10') {
      const g = find(ca, 'G10');
      b = g?.cmp?.before;
      n = g?.cmp?.after;
    }
    if (x.crit[0] === 'G0' && b === null) b = 11;
    const improved = isNum(b) && isNum(n) && n < b;
    const st = sts.includes('FAIL') ? (improved ? 'migliorato, ancora aperto' : 'aperto') : sts.every((s) => s === 'PASS') ? 'risolto' : sts.some((s) => s === 'PASS') ? 'in parte verificato' : 'non verificato';
    const d = x.crit[0] === 'G10' ? 2 : x.d;
    const fmt = (v, m) => `${it(v, d)}${x.unit ?? ''}${x.label ? ` ${x.label}` : ''}${x.extra && m ? `; ${x.extra(m)}` : ''}`;
    L.push(`| ${i + 1} | ${mdEsc(issues[i])} | ${x.crit.map((id, k) => `${id} ${sts[k]}`).join(', ')} | ${x.crit[0] === 'G10' ? `${it(b, 2)} ms/frame` : x.crit[0] === 'G0' && !isNum(m1?.aspectBad) ? '11 catture falsate (bug noto)' : fmt(b, m1)} | ${x.crit[0] === 'G10' ? `${it(n, 2)} ms/frame` : fmt(n, n1)} | **${st}** |`);
  });
  L.push('', 'Stato: «risolto» = tutti i criteri collegati in PASS; «aperto» = almeno uno in FAIL; «migliorato, ancora aperto» = FAIL ma il numero è sceso; «non verificato» = criteri N.A. (manca la misura).', '');

  L.push('## Fogli di contatto', '');
  const sh = sheets?.sheets ?? [];
  if (sheets?.error) L.push(`Fogli non generati: ${sheets.error}.`, '');
  else if (!sh.length) L.push('Fogli non generati (--no-sheets).', '');
  for (const s of sh) {
    const what = s.kind === 'cvd' ? `Acromatopsia, ${vpLabel(s.vp)} (G8)` : vpLabel(s.vp);
    if (!s.file) L.push(`- ${what}: nessuna coppia disponibile (mancano le catture di entrambi i lati).`);
    else L.push(`- [${what}](${link(s.file)}): ${s.pairs} coppie, a sinistra il baseline e a destra la nuova misura${s.leftMissing?.length ? `; senza baseline: ${s.leftMissing.join(', ')}` : ''}${s.rightMissing?.length ? `; senza nuova cattura: ${s.rightMissing.join(', ')}` : ''}.`);
  }
  L.push('', `Baseline a 1280×720 da \`docs/ui-audit/baseline/shots-1280/\`; alle altre risoluzioni dalla cartella del baseline completo (${before.shotDirs.slice(1).filter(Boolean).map((d) => `\`${rel(d)}\``).join(', ') || 'non disponibile'}).`, '');

  L.push('## Corrispondenza degli stati (prima → dopo)', '');
  L.push('| Stato nuovo | Stato del baseline | Nota |', '| --- | --- | --- |');
  const oldStates = new Set(before.audit.results.map((e) => `${e.run}/${e.state}`));
  const used = new Set();
  for (const e of after.audit.results) {
    const m = mapState(e.state);
    const o = m.old ? `${e.run}/${m.old}` : null;
    if (o) used.add(o);
    L.push(`| ${e.run}/${e.state} | ${o ? (oldStates.has(o) ? o : `${o} (assente)`) : '—'} | ${m.approx ? `≈ ${m.approx}` : m.old === e.state ? 'stessa fase' : ''} |`);
  }
  for (const o of oldStates) if (!used.has(o)) L.push(`| — | ${o} | non più catturato nella nuova misura |`);
  L.push('', 'Pannelli: `ledger P1` e `ledger P2` del baseline non esistono più (abolite, §0.2); la squadra intera è nella **Squadra · S** (`.va-team`, stato `team-open`).', '');

  L.push('## Copertura per stato e risoluzione (% schermo)', '');
  L.push(`| Stato | ${VP_IDS.map(vpLabel).join(' | ')} |`, `| --- | ${VP_IDS.map(() => '---').join(' | ')} |`);
  const B = new Map(before.audit.results.map((e) => [`${e.run}/${e.state}`, e]));
  for (const e of after.audit.results) {
    const m = mapState(e.state);
    const eb = m.old ? B.get(`${e.run}/${m.old}`) : null;
    L.push(`| ${e.run}/${e.state}${e.decision ? ' ◆' : ''}${m.approx && m.old ? ' ≈' : ''} | ${VP_IDS.map((vp) => {
      const b = eb?.vps?.[vp]?.coverage;
      const n = e.vps?.[vp]?.coverage;
      return b === undefined && n === undefined ? '—' : pair(b, n, 'lower');
    }).join(' | ')} |`);
  }
  L.push('');

  L.push('## Note di misura', '');
  L.push('- Baseline: ui-audit della Fase B (commit `1c6d380`): target con la geometria propria dello script (nessuna classe P0/P1), soglie di testo precedenti al §8.4 punto 8 (etichetta maiuscola ≤ 40 caratteri a 11 px), nessuna sonda (aspect, mutazioni, cifre, font): dove manca la misura la colonna «prima» dice N.A. o «—».');
  if (before.extra) L.push(`- La colonna «prima» usa anche \`${rel(before.extra.dir)}\` (nuovo ui-audit sulla build prima) per i criteri che il baseline non misura.`);
  const g10 = find(ca, 'G10');
  if (g10?.cmp) L.push(`- G10 confronta ${g10.cmp.metric}.`);
  L.push('- Tutti i numeri vengono dai file JSON indicati in `gate.md`; questo foglio non rimisura nulla.');
  fs.writeFileSync(file, `${L.join('\n')}\n`);
}

/* ══════════════════════════════════════════════════════════════════════════
   Main
   ══════════════════════════════════════════════════════════════════════════ */
function sideCtx(label, loaded, more) {
  const rows = rowsOf(loaded.audit);
  return {
    label,
    path: loaded.path,
    dir: loaded.dir,
    audit: loaded.audit,
    results: loaded.audit.results,
    probes: loaded.audit.probes,
    rows,
    vps: VP_IDS.filter((v) => rows.some((r) => r.vp === v)),
    ...more,
  };
}
const withNorm = (p) => (p ? { ...p, norm: normPerf(p.data) } : null);

(async () => {
  const newArg = path.resolve(pos[0]);
  const after0 = loadAudit(newArg);
  if (!after0) {
    console.error(`[ui-gate] nessun audit in ${newArg} (audit.json, audit.json.gz o audit-*.json)`);
    process.exit(2);
  }
  const baseDir = path.resolve(typeof opt['--baseline'] === 'string' ? opt['--baseline'] : path.join(ROOT, 'docs', 'ui-audit', 'baseline'));
  const before0 = loadAudit(baseDir);
  if (!before0) {
    console.error(`[ui-gate] baseline non trovato in ${baseDir}`);
    process.exit(2);
  }
  const outDir = path.resolve(typeof opt['--out'] === 'string' ? opt['--out'] : path.join(after0.dir, 'gate'));
  fs.mkdirSync(outDir, { recursive: true });
  const sameAsBaseline = path.resolve(after0.dir) === path.resolve(before0.dir);

  /* baseline shots: docs (1280 only) + the full baseline folder, when present */
  const fullBase = [opt['--baseline-shots'], process.env.UI_BASELINE_SHOTS, '/tmp/claude-0/s/275216403673/scratchpad/ui-baseline'].find((d) => typeof d === 'string' && isDir(d)) ?? null;
  const baseShotDirs = [before0.dir, fullBase];
  const newShotDirs = [after0.dir, typeof opt['--new-shots'] === 'string' ? path.resolve(opt['--new-shots']) : null, ...(sameAsBaseline ? baseShotDirs : [])];

  /* extra measure of the OLD build (new ui-audit): only for the fields the baseline lacks */
  let extra = null;
  if (typeof opt['--before-extra'] === 'string') {
    const ex = loadAudit(path.resolve(opt['--before-extra']));
    if (ex) extra = sideCtx('la misura aggiuntiva della build prima', ex, {});
    else warn(`--before-extra ${opt['--before-extra']}: nessun audit`);
  }
  const exDir = extra ? extra.dir : null;
  const pf = (side, file, key, flag) => (flag ? loadJsonArg(path.resolve(flag), file) : side);

  const kbdNew =
    typeof opt['--kbd'] === 'string'
      ? loadJsonArg(path.resolve(opt['--kbd']), 'kbd')
      : [path.join(after0.dir, 'kbd.json'), path.join(after0.dir, 'kbd', 'kbd.json')].filter(exists).map((p) => ({ data: parseJsonFile(p), path: p })).find((x) => x.data) ?? null;
  const kbdOld = typeof opt['--kbd-before'] === 'string' ? loadJsonArg(path.resolve(opt['--kbd-before']), 'kbd-before') : null;

  const perfAfter = withNorm(pf(probeOf(after0.dir, after0, 'perf.json', 'perf'), 'perf.json', 'perf', opt['--perf-after']));
  const perfBefore = withNorm(
    typeof opt['--perf-before'] === 'string' ? loadJsonArg(path.resolve(opt['--perf-before']), 'perf-before') : (exDir && probeOf(exDir, null, 'perf.json', 'perf')) || probeOf(before0.dir, before0, 'perf.json', 'perf'),
  );
  const baseCommit = typeof opt['--base-commit'] === 'string' ? opt['--base-commit'] : (() => {
    try {
      return /commit `([0-9a-f]{7,40})`/.exec(fs.readFileSync(path.join(ROOT, 'docs', 'UI-BASELINE.md'), 'utf8'))?.[1] ?? null;
    } catch {
      return null;
    }
  })();
  const srcDir = path.resolve(typeof opt['--src'] === 'string' ? opt['--src'] : path.join(ROOT, 'src'));
  const tablet = opt['--tablet'] === 'unsupported' ? 'unsupported' : 'supported';

  const before = sideCtx('il baseline', before0, {
    extra,
    shotDirs: baseShotDirs,
    perf: perfBefore,
    reduced: exDir ? probeOf(exDir, null, 'reduced.json', 'reduced') : null,
    gallery: exDir ? probeOf(exDir, null, 'gallery.json', 'gallery') : null,
    touch: exDir ? probeOf(exDir, null, 'touch.json', 'touch') : null,
    kbd: kbdOld,
    tests: null,
    statics: staticGit(baseCommit),
    tablet,
    summary: parseJsonFile(path.join(before0.dir, 'summary.json')),
  });
  const after = sideCtx('la nuova misura', after0, {
    extra: null,
    shotDirs: newShotDirs,
    perf: perfAfter,
    reduced: probeOf(after0.dir, after0, 'reduced.json', 'reduced'),
    gallery: probeOf(after0.dir, after0, 'gallery.json', 'gallery'),
    touch: probeOf(after0.dir, after0, 'touch.json', 'touch'),
    kbd: kbdNew,
    tests: parseTests(opt['--tests']),
    statics: staticWorktree(srcDir),
    tablet,
  });

  const cb = evaluate(before, null);
  const ca = evaluate(after, before);
  const mB = vpMetrics(before);
  const mN = vpMetrics(after);
  const baselineCheck = checkSummary(mB, before.summary);
  const sheets = opt['--no-sheets'] ? { sheets: [] } : await makeSheets(before, after, outDir).catch((e) => ({ error: e.message, sheets: [] }));
  const when = new Date().toISOString();
  const t = tally(ca);

  const strip = (c) => ({ id: c.id, title: c.title, threshold: c.threshold, status: c.status, value: c.value, worst: c.worst, reason: c.reason, key: c.key, keyLabel: c.keyLabel, subs: c.subs, notes: c.notes, ...(c.byClass ? { byClass: c.byClass } : {}), ...(c.cmp ? { perf: c.cmp } : {}), ...(c.files ? { files: c.files } : {}) });
  const gate = {
    tool: TOOL,
    when,
    verdict: verdictOf(t),
    counts: t,
    strict: !!opt['--strict'],
    inputs: {
      new: after.path,
      baseline: before.path,
      beforeExtra: extra ? extra.dir : null,
      perfAfter: perfAfter?.path ?? null,
      perfBefore: perfBefore?.path ?? null,
      kbd: kbdNew?.path ?? null,
      kbdBefore: kbdOld?.path ?? null,
      reduced: after.reduced?.path ?? null,
      gallery: after.gallery?.path ?? null,
      touch: after.touch?.path ?? null,
      tests: after.tests,
      tablet,
      staticNew: after.statics?.source ?? null,
      staticBaseline: before.statics?.source ?? null,
      baselineShots: fullBase,
    },
    measure: {
      when: after.audit.when ?? null,
      base: after.audit.base ?? null,
      runs: after.audit.runs,
      captures: after.audit.results.length,
      viewports: after.vps,
      errors: after.audit.errors,
      api: apiOf(after),
      targetsSource: [...new Set(after.rows.map((r) => r.s.targetsSource ?? 'baseline-format'))],
    },
    limits: { ...LIM, classes: Object.fromEntries(Object.entries(CLASSES).map(([k, v]) => [k, { limit: v.limit, scrimFull: v.scrim ? LIM.scrimFull : null, label: v.label }])) },
    stateClass: Object.fromEntries(after.audit.results.map((e) => [`${e.run}/${e.state}`, classOf(e)])),
    stateMap: Object.fromEntries(after.audit.results.map((e) => [`${e.run}/${e.state}`, mapState(e.state)])),
    criteria: ca.map(strip),
    baseline: { counts: tally(cb), criteria: cb.map(strip), check: baselineCheck },
    perViewport: { baseline: mB, new: mN },
    sheets: (sheets.sheets || []).map((s) => ({ ...s, file: s.file ? path.relative(outDir, s.file) : null })),
  };
  fs.writeFileSync(path.join(outDir, 'gate.json'), JSON.stringify(gate, null, 1));
  writeGateMd(path.join(outDir, 'gate.md'), after, before, ca, { when, baselineCheck });
  writeBeforeAfter(path.join(outDir, 'before-after.md'), before, after, cb, ca, mB, mN, sheets, outDir);

  log(`${t.pass} PASS · ${t.fail} FAIL · ${t.na} N.A. → ${verdictOf(t)}`);
  for (const c of ca) log(`  ${c.id.padEnd(3)} ${c.status.padEnd(4)} ${c.title}: ${c.value}${c.status === 'N.A.' ? ` [${c.reason}]` : ''}`);
  if (baselineCheck) log(`baseline ricalcolato: ${baselineCheck.ok ? `${baselineCheck.compared} cifre coincidono con summary.json` : `${baselineCheck.diffs.length} differenze`}`);
  if (sheets.error) warn(`fogli: ${sheets.error}`);
  log(`→ ${rel(outDir)}/{gate.json, gate.md, before-after.md${(sheets.sheets || []).filter((s) => s.file).map((s) => `, ${path.basename(s.file)}`).join('')}}`);
  process.exit(t.fail || (opt['--strict'] && t.na) ? 1 : 0);
})().catch((e) => {
  console.error('[ui-gate] errore:', e.stack || e);
  process.exit(2);
});
