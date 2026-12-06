#!/usr/bin/env node
/**
 * kbd-flow — G7 of docs/UI-DESIGN.md: the game played with the KEYBOARD ONLY, plus the probes of §8.3
 * («Tastiera senza conflitti») and the Tab orders of §10.
 *
 *   NODE_PATH=$(npm root -g) node scripts/kbd-flow.cjs [--out /tmp/kbd-flow] [--base http://127.0.0.1:5173]
 *        [--vp 1280x720] [--seed 7|random] [--matches A,B,C] [--fast] [--timeout 2400] [--q high] [--cpu-entrances]
 *
 *   --timeout  seconds of game time per match (time spent recording / probing is not counted)
 *   --q        quality passed in the URL (?q=…), default high as ui-audit
 *   --cpu-entrances  match A plays the CPU's entrances in full (default: auto-skipped — not judged, minutes under swiftshader)
 *
 * Works on a static build too (`npx vite preview`): nothing is imported from /src.
 *
 * Matches (same page, one after the other):
 *   A  1P vs CPU, keyboard only, complete: title → «1P vs CPU» with Tab/Enter; modifier skipped with Enter; every
 *      own placement with a digit key or with Tab to the column group + arrows + Enter; R used once; entrances
 *      skipped with Space / Enter; final swap with «1, 3, Invio»; showdown; victory → «Rivincita» with Tab + Enter.
 *   B  the rematch (entrances auto-skipped: not judged): placements by keyboard, final swap with Tab to the column
 *      group + Space on two columns + Enter; then, mid-showdown, Esc → pause → Tab to «Sì, torna al titolo» → Enter.
 *   C  2 players (local) from the title with Tab/Enter, entrances auto-skipped: the pointer probes — click on a
 *      column then Enter at the next decision; «clic, clic, Invio» in the first swap window; click + Enter in the
 *      second (no toggle); then Esc → pause → leave with the keyboard.
 *
 * Records (kbd.json + kbd.md in --out):
 *   - tabs.<state>: the Tab sequence (document.activeElement after each Tab, classified into tokens) against §10,
 *     the focus ring on every stop (computed outline / box-shadow, own or ::before/::after, visible AND different
 *     from the same element unfocused), no stop on a hidden / inert / transparent element, never the canvas;
 *   - probes a–g (pass / fail / null = not run, with evidence):
 *       a «Spazio tenuto»: Space held (key repeat) from inside an entrance until after the decision opens → nothing placed;
 *       b «1, 3, Invio» in FINAL_SWAP → exactly one swap of columns 1 and 3;
 *       c «clic, clic, Invio» (mouse on two HUD swap columns, then Enter) → exactly one swap;
 *       d Enter after a mouse click on a column does not repeat the action (place mode: next decision; swap mode: no toggle);
 *       e no auto-focus at decisions: activeElement stays body / where it was, no focusin while nobody pressed a key;
 *       f the pause blocks 1–7, R, P and the canvas click (state unchanged while the sheet is open) and Esc closes it;
 *       g S opens / closes the team sheet (.va-team) in the draft and the showdown, is ignored on the title and in
 *         VICTORY, and Esc closes it without opening the pause;
 *   - focusLog: every focusin of the run with its cause (Tab, arrows, pointer, other key, none), the canvas, hidden
 *     targets and auto-focus;
 *   - flow / placements: every keyboard step of the matches.
 * Timing: the judged parts run at gsap timeScale 1 (never sped up); `director.cpuPace` is raised for ONE CPU turn so
 * that the «watch» Tab order can be recorded while the CPU thinks; --fast speeds up only match A's showdown (no input).
 * Exit code: 0 all judged checks pass, 1 some check fails, 2 the script itself crashed.
 */
'use strict';
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');

const args = process.argv.slice(2);
const flag = (n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && i + 1 < args.length ? args[i + 1] : d;
};
const VALUE_FLAGS = ['--base', '--vp', '--out', '--seed', '--matches', '--timeout', '--q'];
const positional = args.find((a, i) => !a.startsWith('--') && !VALUE_FLAGS.includes(args[i - 1]));
const outDir = flag('--out', positional ?? '/tmp/kbd-flow');
const base = flag('--base', 'http://127.0.0.1:5173').replace(/\/$/, '');
const vpArg = flag('--vp', '1280x720');
const [VW, VH] = vpArg.split('x').map(Number);
if (!(VW > 0 && VH > 0)) {
  console.error(`--vp must be WxH, got ${vpArg}`);
  process.exit(2);
}
const seedArg = flag('--seed', '7');
const SEED = seedArg === 'random' ? null : Number(seedArg) >>> 0;
const MATCHES = flag('--matches', 'A,B,C').toUpperCase().split(',').map((s) => s.trim()).filter(Boolean);
const FAST = args.includes('--fast');
// match A: play the CPU's entrances in full too (default: auto-skipped, they are not judged and cost minutes)
const CPU_ENTRANCES = args.includes('--cpu-entrances');
const QUALITY = flag('--q', 'high');
const TIMEOUT_S = Number(flag('--timeout', '2400'));
const URL_ = `${base}/?webgl&q=${encodeURIComponent(QUALITY)}&audit`;
const LAUNCH = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'];
fs.mkdirSync(outDir, { recursive: true });

const T0 = Date.now();
const log = (...m) => console.log(`[kbd-flow ${new Date().toISOString().slice(11, 19)}]`, ...m);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const secs = () => Math.round((Date.now() - T0) / 100) / 10;
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const GAME_PHASES = ['MODIFIER', 'DRAFT_DRAW', 'DRAFT_REVEAL', 'DRAFT_PLACE', 'FINAL_SWAP', 'SHOWDOWN', 'SUDDEN_DEATH', 'VICTORY'];

/* ══════════════════════════════════════════════════════════════════════════
   In-page library (installed before the app's scripts with addInitScript)
   ══════════════════════════════════════════════════════════════════════════ */
function installKbdLib() {
  if (window.__KBD) return;
  const K = {
    log: [],
    ev: [],
    cpuSkip: false,
    paceNext: 0,
    pacedDraw: null,
    seq: 0,
    lastKey: null,
    lastPointer: -1e9,
    markEl: null,
    markLog: 0,
    markT: 0,
    inModalNow: false,
    beforeModal: null,
    hooked: false,
    _prev: null,
    _prevSig: null,
  };
  window.__KBD = K;
  const now = () => performance.now();
  const is = (el, s) => {
    try {
      return !!el && !!el.matches && el.matches(s);
    } catch (e) {
      return false;
    }
  };
  const within = (el, s) => {
    try {
      return !!el && !!el.closest && !!el.closest(s);
    } catch (e) {
      return false;
    }
  };
  const txt = (el) => {
    if (!el) return '';
    const t = ((el.innerText !== undefined ? el.innerText : el.textContent) || el.textContent || '').trim();
    return String(t || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.value || '')
      .replace(/\s+/g, ' ')
      .trim();
  };
  K.txt = txt;
  K.effOpacity = (el) => {
    let o = 1;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden') return 0;
      o *= parseFloat(s.opacity);
    }
    return o;
  };
  /** why a focused element should not be focusable (null = fine); `withOpacity` also flags a transparent one */
  K.hiddenReason = (el, withOpacity) => {
    if (!el || el === document.body || el === document.documentElement) return null;
    if (!el.isConnected) return 'detached';
    if (within(el, '[inert]')) return 'inert';
    if (within(el, '[aria-hidden="true"]')) return 'aria-hidden';
    if (within(el, '.va-hidden')) return 'va-hidden';
    if (within(el, '[hidden]')) return 'hidden';
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden') return 'display/visibility';
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return 'zero-size';
    if (r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight) return 'off-screen';
    if (withOpacity && K.effOpacity(el) < 0.05) return 'transparent';
    return null;
  };
  /** semantic token of a focus stop (tolerant: data-attributes first, then aria-keyshortcuts, then text) */
  K.classify = (el) => {
    if (!el || el === document.body || el === document.documentElement) return 'body';
    if (el.tagName === 'CANVAS') return 'canvas';
    const t = txt(el).toLowerCase();
    const ks = (el.getAttribute('aria-keyshortcuts') || '').toLowerCase();
    if (is(el, '[data-mode="pvp"]')) return 'menu:pvp';
    if (is(el, '[data-mode="cpu"]')) return 'menu:cpu';
    if (is(el, '[data-mode]')) return 'menu:' + el.getAttribute('data-mode');
    if (is(el, '[data-online]') && within(el, '.va-title')) return 'menu:online';
    if (is(el, '[data-gallery]') && within(el, '.va-title')) return 'menu:gallery';
    if (within(el, '.va-team')) return 'team:item';
    if (is(el, '[data-col]') || is(el, '.va-stat') || (is(el, '[role="group"]') && el.querySelector('[data-col]'))) return 'cols';
    if (is(el, '[data-yes]')) return 'yes';
    if (is(el, '[data-no]')) return 'no';
    if (is(el, '[data-ok]')) return 'ok';
    if (is(el, '[data-rematch]')) return 'rematch';
    if (is(el, '[data-reroll]')) return 'reroll';
    if (is(el, '[data-confirm]')) return 'confirm';
    if (is(el, '[data-pass]')) return 'pass';
    if (is(el, '[data-mute]')) return 'sfx';
    if (is(el, '[data-vol]') || is(el, 'input[type="range"]')) return 'vol';
    if (is(el, '[data-team], [data-squadra], .va-rail__team, [aria-controls*="team"]')) return 'team';
    if (is(el, '[data-mod], [data-chip="mod"], .va-rail__mod') || within(el, '[data-mod]')) return 'mod';
    if (is(el, '[data-pause], [data-menu]')) return 'menu';
    if (within(el, '.va-victory') && (is(el, '[data-title]') || /^titolo/.test(t))) return 'title';
    if (within(el, '.va-gallery')) {
      if (is(el, '[data-close]')) return 'gallery:back';
      if (is(el, '[data-q]') || is(el, 'input[type="search"], input[type="text"]')) return 'gallery:search';
      if (is(el, '[data-medium]')) return 'gallery:medium';
      if (is(el, '[data-rarity]')) return 'gallery:rarity';
      if (is(el, '[data-id]') || within(el, '[data-grid]')) return 'gallery:grid';
      if (is(el, '[data-play]') || /riproduci/.test(t)) return 'gallery:play';
    }
    if (within(el, '.va-lobby')) {
      const a = [...el.attributes].find((x) => x.name.startsWith('data-'));
      return 'lobby:' + (a ? a.name.slice(5) : el.tagName.toLowerCase());
    }
    if (ks === 's') return 'team';
    if (ks === 'm') return 'sfx';
    if (ks === 'r') return 'reroll';
    if (ks === 'p') return 'pass';
    if (ks === 'escape' || ks === 'esc') return 'menu';
    if (/squadra/.test(t)) return 'team';
    if (/^mod\b/.test(t)) return 'mod';
    if (/^reroll/.test(t)) return 'reroll';
    if (/^scambia/.test(t)) return 'confirm';
    if (/^passa/.test(t)) return 'pass';
    if (/rivincita/.test(t)) return 'rematch';
    if (/^continua/.test(t)) return 'no';
    if (/torna al titolo/.test(t)) return 'yes';
    if (/^sfx/.test(t)) return 'sfx';
    if (within(el, '.va-help') || /esc\s*[·:\-]?\s*menu/.test(t) || /^menu$/.test(t)) return 'menu';
    return 'other:' + el.tagName.toLowerCase() + (t ? ':' + t.slice(0, 18) : '');
  };
  const alpha = (c) => {
    if (!c || c === 'transparent') return 0;
    const m = /rgba?\(([^)]*)\)/.exec(c);
    if (m) {
      const p = m[1].split(/[\s,/]+/).filter(Boolean);
      return p.length >= 4 ? parseFloat(p[3]) : 1;
    }
    const m2 = /color\([^)]*\/\s*([\d.]+)\s*\)/.exec(c);
    return m2 ? parseFloat(m2[1]) : 1;
  };
  const layers = (sh) => {
    const out = [];
    let depth = 0;
    let cur = '';
    for (const ch of sh) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        out.push(cur.trim());
        cur = '';
      } else cur += ch;
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  const layerVisible = (l) => {
    const cm = l.match(/rgba?\([^)]*\)|color\([^)]*\)/);
    const col = cm ? cm[0] : 'rgb(0, 0, 0)';
    const lens = (l.replace(col, '').match(/-?[\d.]+px/g) || []).map(parseFloat);
    return alpha(col) > 0.05 && lens.some((x) => Math.abs(x) > 0.2);
  };
  /** the focus ring as computed now: outline, box-shadow, and the same on ::before / ::after */
  K.ringOf = (el) => {
    const part = (pseudo) => {
      const s = getComputedStyle(el, pseudo);
      if (pseudo && (s.content === 'none' || s.content === 'normal')) return null;
      const ow = parseFloat(s.outlineWidth) || 0;
      const outline = s.outlineStyle !== 'none' && ow > 0 ? `${s.outlineStyle} ${ow}px ${s.outlineColor}` : 'none';
      const outlineVis = outline !== 'none' && (s.outlineStyle === 'auto' || alpha(s.outlineColor) > 0.05);
      const shadow = s.boxShadow || 'none';
      const shadowVis = shadow !== 'none' && layers(shadow).some(layerVisible);
      return { outline, shadow, visible: outlineVis || shadowVis };
    };
    const self = part(null);
    const before = part('::before');
    const after = part('::after');
    return {
      visible: !!(self.visible || (before && before.visible) || (after && after.visible)),
      outline: self.outline,
      shadow: self.shadow.slice(0, 140),
      pseudo: [before, after].filter(Boolean).filter((p) => p.visible).map((p) => `${p.outline} | ${p.shadow}`.slice(0, 140)),
      sig: JSON.stringify([self, before, after]),
    };
  };
  K.describe = (el) => {
    if (el === undefined) el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return { token: 'body', key: 'body', tag: 'BODY' };
    const token = K.classify(el);
    if (!el.__kbdUid) el.__kbdUid = ++K.seq;
    const r = el.getBoundingClientRect();
    const PANELS = ['va-dossier', 'va-top', 'va-team', 'va-help', 'va-audio', 'va-victory', 'va-modal', 'va-title', 'va-gallery', 'va-lobby', 'va-net', 'va-toasts'];
    const col = el.getAttribute('data-col');
    return {
      token,
      key: token === 'cols' ? 'cols' : `${token}#${el.__kbdUid}`,
      tag: el.tagName,
      text: txt(el).slice(0, 48),
      label: el.getAttribute('aria-label'),
      col: col === null ? null : Number(col),
      role: el.getAttribute('role'),
      ariaDisabled: el.getAttribute('aria-disabled'),
      ariaPressed: el.getAttribute('aria-pressed'),
      disabled: !!el.disabled,
      panel: PANELS.find((c) => within(el, '.' + c)) || null,
      inHud: within(el, '#hud'),
      hidden: K.hiddenReason(el, true),
      opacity: Math.round(K.effOpacity(el) * 100) / 100,
      focusVisible: is(el, ':focus-visible'),
      ring: K.ringOf(el),
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
    };
  };
  const activeOrNull = () => {
    const a = document.activeElement;
    return a && a !== document.body && a !== document.documentElement ? a : null;
  };
  /** start of a Tab recording: remember the focused element and its (focused) ring */
  K.resetStop = () => {
    const el = activeOrNull();
    K._prev = el;
    K._prevSig = el ? K.ringOf(el).sig : null;
    return K.describe(el || document.body);
  };
  /** after a Tab: describe the new stop, and tell whether the previous stop's ring changed when it lost focus */
  K.stop = () => {
    const el = activeOrNull();
    let prevChanged = null;
    if (K._prev && K._prev !== el && K._prev.isConnected) prevChanged = K.ringOf(K._prev).sig !== K._prevSig;
    const cur = K.describe(el || document.body);
    K._prev = el;
    K._prevSig = el && cur.ring ? cur.ring.sig : null;
    if (cur.ring) delete cur.ring.sig;
    return { cur, prevChanged };
  };
  K.mark = () => {
    K.markEl = document.activeElement;
    K.markLog = K.log.length;
    K.markT = now();
    const d = K.describe(K.markEl);
    if (d.ring) delete d.ring;
    return d;
  };
  K.checkMark = () => {
    const a = document.activeElement;
    const after = K.describe(a);
    const before = K.describe(K.markEl && K.markEl.isConnected ? K.markEl : document.body);
    for (const d of [after, before]) if (d.ring) delete d.ring;
    return { before, after, same: a === K.markEl, focusins: K.log.slice(K.markLog), ms: Math.round(now() - K.markT) };
  };
  K.guardSig = () => {
    const d = window.__VA.director;
    return `${d.gs.phase}:${d.gs.drawIndex}:${d.input.kind}:${d.input.player === undefined ? '' : d.input.player}:${d.gs.swapTurn}`;
  };
  K.snap = () => {
    const d = window.__VA.director;
    const gs = d.gs;
    return {
      phase: gs.phase,
      draw: gs.drawIndex,
      input: d.input.kind,
      inputPlayer: d.input.player === undefined ? null : d.input.player,
      picks: d.input.picks ? d.input.picks.slice() : null,
      teams: gs.players.map((p) => p.team.map((c) => (c ? c.id : null))),
      rerolls: gs.players.map((p) => p.rerolls),
      swapDone: gs.players.map((p) => p.swapDone),
      current: gs.current ? gs.current.id : null,
      ev: K.ev.length,
    };
  };
  K.sfxState = () => {
    const b = document.querySelector('[data-mute]');
    return b ? b.getAttribute('aria-checked') || b.getAttribute('aria-pressed') || txt(b) : null;
  };
  K.teamOpen = () => {
    const team = document.querySelector('.va-team');
    return !!team && !team.classList.contains('va-hidden') && !team.inert && team.getAttribute('aria-hidden') !== 'true' && K.effOpacity(team) > 0.05;
  };
  K.pauseOpen = () => !!document.querySelector('.va-modal:not(.va-hidden) [data-yes]') || !!document.querySelector('.va-modal:not(.va-hidden) .va-card[data-kind="pause"]');
  K.status = () => {
    const VA = window.__VA;
    if (!VA) return null;
    const d = VA.director;
    const gs = d.gs;
    const inp = d.input || { kind: 'none' };
    const q = (s) => document.querySelector(s);
    const pauseOpen = K.pauseOpen();
    const modalCard = q('.va-modal:not(.va-hidden) .va-card');
    const modOpen = !!q('.va-modal:not(.va-hidden) .va-card[data-kind="modifier"]') || (gs.phase === 'MODIFIER' && !!modalCard && !pauseOpen);
    const rm = q('.va-victory:not(.va-hidden) [data-rematch]');
    const victoryReady = !!rm && !K.hiddenReason(rm, false) && K.effOpacity(rm) > 0.5 && !rm.disabled;
    const ip = inp.player === undefined ? null : inp.player;
    const turn = gs.turn;
    return {
      phase: gs.phase,
      draw: gs.drawIndex,
      turn,
      first: gs.first,
      modifier: gs.modifier,
      input: inp.kind,
      inputPlayer: ip,
      picks: inp.picks ? inp.picks.slice() : null,
      cpu: gs.players.map((p) => p.isCpu),
      filled: gs.players.map((p) => p.team.filter(Boolean).length),
      rerolls: gs.players.map((p) => p.rerolls),
      canReroll: [0, 1].map((p) => {
        try {
          return gs.canReroll(p);
        } catch (e) {
          return false;
        }
      }),
      swapDone: gs.players.map((p) => p.swapDone),
      swapTurn: gs.swapTurn,
      rounds: gs.rounds.length,
      scores: gs.players.map((p) => p.score),
      summary: !!gs.summary,
      turnHuman: !!gs.players[turn] && !gs.players[turn].isCpu,
      inputHuman: ip !== null && !gs.players[ip].isCpu,
      entrance: !!(VA.entrance && VA.entrance.active),
      pauseOpen,
      modOpen,
      teamOpen: K.teamOpen(),
      victoryReady,
      timeScale: VA.gsap.globalTimeline.timeScale(),
      active: K.classify(document.activeElement),
      ev: K.ev.length,
      errors: window.__GAME ? window.__GAME.errors.length : 0,
      paced: K.pacedDraw,
    };
  };
  /** game events (placed, rerolled, swapped…), counted from the GameState emitter */
  K.hookGame = () => {
    if (K.hooked) return true;
    const d = window.__VA && window.__VA.director;
    if (!d) return false;
    d.gs.on((e) => {
      // match A: CPU entrances auto-skipped (not judged), the human's played in full; one CPU turn slowed down
      if (e.type === 'draw') {
        const pl = d.gs.players[e.player];
        if (K.cpuSkip) d.autoSkipEntrances = !!(pl && pl.isCpu);
        if (K.paceNext && pl && pl.isCpu) {
          d.cpuPace = K.paceNext;
          K.pacedDraw = d.gs.drawIndex;
          K.paceNext = 0;
        }
      }
      if (e.type === 'placed' && K.pacedDraw !== null && d.cpuPace !== 1 && d.gs.players[e.player] && d.gs.players[e.player].isCpu) d.cpuPace = 1;
      if (!['placed', 'rerolled', 'swapped', 'swapPassed', 'phase', 'victory'].includes(e.type)) return;
      K.ev.push({
        type: e.type,
        t: Math.round(now()),
        player: e.player === undefined ? null : e.player,
        slot: e.slot === undefined ? null : e.slot,
        a: e.a === undefined ? null : e.a,
        b: e.b === undefined ? null : e.b,
        phase: e.phase || null,
        id: e.character ? e.character.id : null,
      });
    });
    K.hooked = true;
    return true;
  };
  K.bestSlot = (p) => {
    const gs = window.__VA.director.gs;
    const free = gs.freeSlots(p);
    const c = gs.current;
    if (!c || !c.stats) return free[0];
    const keys = ['pwr', 'spd', 'hax', 'dur', 'biq', 'skl', 'cap'];
    return free.slice().sort((a, b) => c.stats[keys[b]] - c.stats[keys[a]])[0];
  };
  /** centre of the visible HUD column `i` (Scheda / dossier, not the team sheet), for mouse clicks */
  K.colPoint = (i) => {
    const els = [...document.querySelectorAll(`#hud [data-col="${i}"]`)].filter((e) => !within(e, '.va-team') && !K.hiddenReason(e, true));
    for (const el of els) {
      const r = el.getBoundingClientRect();
      if (r.width < 4 || r.height < 4) continue;
      for (const fy of [0.5, 0.3, 0.7]) {
        const x = r.left + r.width / 2;
        const y = r.top + r.height * fy;
        const hit = document.elementFromPoint(x, y);
        if (hit && (hit === el || el.contains(hit))) return { x, y, tag: el.tagName, hit: true };
      }
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, tag: el.tagName, hit: false };
    }
    return null;
  };
  /** screen point of a 3D slot centre (canvas clicks) */
  K.slotPoint = (p, i) => {
    const VA = window.__VA;
    const v = new VA.THREE.Vector3().copy(VA.sm.slots[p][i].center).project(VA.sm.rig.camera);
    return { x: (v.x * 0.5 + 0.5) * innerWidth, y: (-v.y * 0.5 + 0.5) * innerHeight };
  };

  addEventListener(
    'keydown',
    (e) => {
      K.lastKey = { key: e.key, t: now(), repeat: e.repeat };
    },
    true,
  );
  addEventListener(
    'pointerdown',
    () => {
      K.lastPointer = now();
    },
    true,
  );
  addEventListener(
    'focusin',
    (e) => {
      const el = e.target;
      if (!el || el.nodeType !== 1) return;
      const t = now();
      const inModal = within(el, '.va-modal');
      let cause = 'none';
      if (t - K.lastPointer < 400) cause = 'pointer';
      else if (K.lastKey && t - K.lastKey.t < 400) {
        const k = K.lastKey.key;
        cause = k === 'Tab' ? 'tab' : /^(Arrow|Home$|End$|Page)/.test(k) ? 'nav' : 'key:' + k;
      }
      let restore = false;
      if (inModal) {
        if (!K.inModalNow) K.beforeModal = e.relatedTarget || null;
        K.inModalNow = true;
      } else {
        if (K.inModalNow && el === K.beforeModal) restore = true;
        K.inModalNow = false;
      }
      let phase = null;
      let input = null;
      try {
        const d = window.__VA && window.__VA.director;
        if (d) {
          phase = d.gs.phase;
          input = d.input.kind;
        }
      } catch (err) {
        /* booting */
      }
      if (K.log.length < 4000)
        K.log.push({
          t: Math.round(t),
          token: K.classify(el),
          text: txt(el).slice(0, 40),
          tag: el.tagName,
          cause,
          restore,
          inModal,
          inHud: within(el, '#hud'),
          hidden: K.hiddenReason(el, false),
          phase,
          input,
        });
    },
    true,
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   Expected Tab orders (docs/UI-DESIGN.md §10). «x?» = optional stop.
   ══════════════════════════════════════════════════════════════════════════ */
const EXPECT = {
  // «4 voci di menu → SFX → Volume»
  title: () => ['menu:pvp', 'menu:cpu', 'menu:online', 'menu:gallery', 'sfx', 'vol'],
  // «Gruppo colonne → Reroll → Squadra (S) → chip MOD → Esc · menu (se esiste handlers.pause) → SFX → Volume»;
  // the MOD chip exists only with a modifier other than STANDARD; a spent (disabled) Reroll may leave the order
  place: (c) => ['cols', c.canReroll ? 'reroll' : 'reroll?', 'team', ...(c.mod ? ['mod'] : []), ...(c.pauseBtn ? ['menu'] : []), 'sfx', 'vol'],
  // «Gruppo colonne in sola lettura → Squadra (S) → chip MOD → Esc · menu → SFX → Volume»
  watch: (c) => ['cols', 'team', ...(c.mod ? ['mod'] : []), ...(c.pauseBtn ? ['menu'] : []), 'sfx', 'vol'],
  // «Gruppo colonne → Scambia → Passa → Squadra (S) → Esc · menu → SFX → Volume»; «Scambia» may be disabled (out of
  // the order) before 2 picks; §10 does not list the MOD chip here: tolerated, reported in optionalSeen
  swap: (c) => ['cols', c.twoPicks ? 'confirm' : 'confirm?', 'pass', 'team', 'mod?', ...(c.pauseBtn ? ['menu'] : []), 'sfx', 'vol'],
  // «Rivincita → Titolo → SFX → Volume»
  victory: () => ['rematch', 'title', 'sfx', 'vol'],
  // focus trap «Continua ↔ Sì, torna al titolo»
  pause: () => ['no', 'yes'],
};

function matchSeq(actual, expected) {
  const rec = (i, j) => {
    if (j === expected.length) return i === actual.length;
    const e = expected[j];
    const opt = e.endsWith('?');
    const tok = opt ? e.slice(0, -1) : e;
    if (i < actual.length && actual[i] === tok && rec(i + 1, j + 1)) return true;
    return opt && rec(i, j + 1);
  };
  return rec(0, 0);
}
const matchCyclic = (actual, expected) => {
  for (let r = 0; r < Math.max(1, actual.length); r++) if (matchSeq(actual.slice(r).concat(actual.slice(0, r)), expected)) return true;
  return false;
};

/* ══════════════════════════════════════════════════════════════════════════
   Node helpers
   ══════════════════════════════════════════════════════════════════════════ */
async function until(page, fn, arg, timeout, polling = 80) {
  try {
    await page.waitForFunction(fn, arg === undefined ? null : arg, { timeout, polling });
    return true;
  } catch (e) {
    return false;
  }
}
const status = (page) => page.evaluate(() => window.__KBD.status());
const desc = (page) =>
  page.evaluate(() => {
    const d = window.__KBD.describe();
    if (d.ring) delete d.ring.sig;
    return d;
  });
const snap = (page) => page.evaluate(() => window.__KBD.snap());
const evSince = (page, n) => page.evaluate((k) => window.__KBD.ev.slice(k), n);
const setScale = (page, s) =>
  page.evaluate((x) => {
    window.__VA.gsap.globalTimeline.timeScale(x);
  }, s);
const setCpuPace = (page, p) =>
  page.evaluate((x) => {
    window.__VA.director.cpuPace = x;
  }, p);
const setAutoSkip = (page, on) =>
  page.evaluate((x) => {
    window.__KBD.cpuSkip = false;
    window.__VA.director.autoSkipEntrances = x;
  }, on);
const ctxOf = (page) =>
  page.evaluate(() => {
    const VA = window.__VA;
    const d = VA.director;
    const gs = d.gs;
    const p = d.input.player === undefined ? gs.turn : d.input.player;
    let canReroll = false;
    try {
      canReroll = gs.canReroll(p);
    } catch (e) {
      /* not in the draft */
    }
    return {
      mod: gs.modifier !== 'standard',
      modifier: gs.modifier,
      pauseBtn: !!(VA.hud.handlers && typeof VA.hud.handlers.pause === 'function'),
      canReroll,
      twoPicks: !!(d.input.picks && d.input.picks.length === 2),
    };
  });

function step(R, match, name, ok, extra = {}) {
  const e = { t: secs(), match, step: name, ok: ok === null ? null : !!ok, ...extra };
  R.flow.push(e);
  log(`${match} · ${name} ${ok === null ? '·' : ok ? 'ok' : 'FAIL'}${extra.note ? ' — ' + extra.note : ''}`);
  return e;
}

/** the camera move is over and the turn banner is gone, then the HUD's CSS fade (420 ms) */
async function settle(page, banner = true) {
  await until(
    page,
    (b) => {
      const r = window.__VA.sm.rig;
      return (!r.tween || !r.tween.isActive()) && !(b && document.querySelector('.va-banner:not(.va-hidden)'));
    },
    banner,
    6000,
    100,
  );
  await sleep(480);
}

/** press Tab until the focus is on a stop with `token` (max presses); keyboard only */
async function tabTo(page, token, max) {
  const pathT = [];
  let last = await desc(page);
  if (last.token === token) return { ok: true, presses: 0, path: pathT, last };
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    await sleep(110);
    last = await desc(page);
    pathT.push(last.token);
    if (last.token === token) return { ok: true, presses: i + 1, path: pathT, last };
  }
  return { ok: false, presses: max, path: pathT, last };
}

/** press Tab until the focus leaves the page content (document.body); no-op inside a focus trap after `max` */
async function toBody(page, max = 16) {
  const r = await tabTo(page, 'body', max);
  return r.ok;
}

/**
 * Tab until the focus wraps past the end of the document (at least one Tab): the browser's sequential-navigation
 * starting point is then the top of the document, so the next Tab lands on the first stop of §10.
 */
async function toDocStart(page, max = 20) {
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    await sleep(110);
    if ((await desc(page)).token === 'body') return true;
  }
  return false;
}

/** one Tab cycle of the current state, classified and checked against `expected` */
async function tabCycle(page, name, expected, opts = {}) {
  const trap = !!opts.trap;
  const guard0 = opts.guard ? await page.evaluate(() => window.__KBD.guardSig()) : null;
  const start = await page.evaluate(() => {
    const d = window.__KBD.resetStop();
    if (d.ring) delete d.ring.sig;
    return d;
  });
  const startKey = start.token === 'body' ? null : start.key;
  const raw = [];
  const max = opts.max ?? Math.max(10, expected.length * 2 + 5);
  let interrupted = false;
  for (let i = 0; i < max; i++) {
    await page.keyboard.press('Tab');
    await sleep(opts.wait ?? 170);
    const r = await page.evaluate((g) => {
      const o = window.__KBD.stop();
      o.sig = g ? window.__KBD.guardSig() : null;
      return o;
    }, !!opts.guard);
    if (raw.length) raw[raw.length - 1].ringChanged = r.prevChanged;
    else start.ringChanged = r.prevChanged;
    raw.push(r.cur);
    if (opts.guard && r.sig !== guard0) {
      interrupted = true;
      break;
    }
    const bodies = raw.map((d, k) => (d.token === 'body' ? k : -1)).filter((k) => k >= 0);
    const cur = r.cur;
    if (startKey === null) {
      // from body: the browser's sequential-navigation starting point may sit mid-document (e.g. where a button
      // that was activated and then hidden used to be), so go on past the body until the first stop comes back
      if (bodies.length >= 2) break;
      if (raw.length > 1 && cur.key === raw[0].key) break;
      if (bodies.length === 1 && bodies[0] === 0 && raw.length > 1 && cur.token === 'body') break;
    } else {
      if (bodies.length >= 2) break;
      if (cur.key === startKey && (bodies.length === 0 || raw.length - 1 > bodies[0])) break;
    }
  }
  // the cycle as a sequence starting after document.body (or, inside a trap, as visited)
  const bodies = raw.map((d, k) => (d.token === 'body' ? k : -1)).filter((k) => k >= 0);
  let cycle;
  let linear = true;
  if (startKey === null) {
    if (bodies.length) {
      // document order: what follows the body (until the first stop returns or a 2nd body) + what preceded it
      const b = bodies[0];
      let end = raw.findIndex((d, k) => k > b && (d.token === 'body' || (b > 0 && d.key === raw[0].key)));
      if (end < 0) end = raw.length;
      cycle = raw.slice(b + 1, end).concat(raw.slice(0, b));
    } else {
      const end = raw.findIndex((d, k) => k > 0 && d.key === raw[0].key);
      cycle = end >= 0 ? raw.slice(0, end) : raw.slice();
      linear = false;
    }
  } else if (bodies.length >= 2) cycle = raw.slice(bodies[0] + 1, bodies[1]);
  else if (bodies.length === 1) {
    // start … body … start: s1…start (after the body) then what followed the start before the body
    const tail = raw.slice(bodies[0] + 1);
    cycle = tail.concat(raw.slice(0, bodies[0]));
    // the start element closes `tail`; its focused description is the start one
  } else {
    // a trap: the cycle as visited (rotation-insensitive comparison)
    cycle = raw.slice();
    linear = false;
  }
  const actual = cycle.map((d) => d.token);
  const match = linear && !trap ? matchSeq(actual, expected) : matchCyclic(actual, expected);
  const stops = cycle.filter((d) => d.token !== 'body');
  const ringMissing = [];
  for (const d of stops) {
    const ok = d.ring && d.ring.visible && d.ringChanged !== false;
    d.ringOk = !!ok;
    if (!ok) ringMissing.push(`${d.token}${d.col !== null && d.col !== undefined ? '@' + (d.col + 1) : ''}${d.ring && d.ring.visible ? ' (anello non cambia col focus)' : ''}`);
  }
  const hiddenStops = stops.filter((d) => d.hidden).map((d) => `${d.token}: ${d.hidden}`);
  const canvasStops = stops.filter((d) => d.token === 'canvas').length;
  const colsStops = actual.filter((t) => t === 'cols').length;
  const optionalSeen = expected.filter((e) => e.endsWith('?') && actual.includes(e.slice(0, -1))).map((e) => e.slice(0, -1));
  const res = {
    expected,
    actual,
    match,
    trap,
    fromBody: startKey === null,
    start: start.token,
    firstStop: raw.length ? raw[0].token : null,
    presses: raw.length,
    interrupted,
    colsStops,
    optionalSeen,
    ringMissing,
    hiddenStops,
    canvasStops,
    stops: stops.map((d) => ({
      token: d.token,
      tag: d.tag,
      text: d.text,
      col: d.col,
      panel: d.panel,
      hidden: d.hidden,
      opacity: d.opacity,
      focusVisible: d.focusVisible,
      ring: d.ring ? { visible: d.ring.visible, outline: d.ring.outline, shadow: d.ring.shadow, pseudo: d.ring.pseudo } : null,
      ringChanged: d.ringChanged ?? null,
      ringOk: d.ringOk,
      ariaDisabled: d.ariaDisabled,
      ariaPressed: d.ariaPressed,
      rect: d.rect,
    })),
  };
  res.pass = !interrupted && match && !ringMissing.length && !hiddenStops.length && !canvasStops;
  log(`tabs ${name}: ${actual.join(' → ') || '∅'} ${res.pass ? 'ok' : `FAIL (atteso ${expected.join(' → ')})${interrupted ? ' interrotta' : ''}`}`);
  return res;
}

async function injectSeed(page, seed) {
  if (seed === null) return;
  await page.evaluate((s) => {
    const gs = window.__VA.director.gs;
    if (Object.prototype.hasOwnProperty.call(gs, 'newMatch')) return;
    const orig = gs.newMatch;
    gs.newMatch = function (o) {
      delete gs.newMatch;
      return orig.call(gs, { ...o, seed: o && o.seed !== undefined ? o.seed : s });
    };
  }, seed);
}

async function waitTitle(page) {
  await until(
    page,
    () => {
      const gs = window.__VA.director.gs;
      const b = document.querySelector('[data-mode="cpu"]');
      return gs.phase === 'TITLE' && !!b && !window.__KBD.hiddenReason(b, true);
    },
    null,
    20000,
    150,
  );
  await sleep(1200);
}

async function waitPlaced(page, ev0, p, timeout) {
  const ok = await until(page, (a) => window.__KBD.ev.slice(a[0]).some((e) => e.type === 'placed' && e.player === a[1]), [ev0, p], timeout, 60);
  if (!ok) return null;
  const evs = await evSince(page, ev0);
  const e = evs.find((x) => x.type === 'placed' && x.player === p);
  return e ? e.slot : null;
}

/** focus the column `target` of the group: Tab into the group if needed, then ← / → (Home + → as a fallback) */
async function navToCol(page, target) {
  const pathT = [];
  let d = await desc(page);
  if (d.token !== 'cols') {
    const t = await tabTo(page, 'cols', 10);
    pathT.push(...t.path.map((x) => `Tab:${x}`));
    if (!t.ok) return { ok: false, reason: 'gruppo colonne non raggiungibile con Tab', path: pathT };
    d = t.last;
  }
  let cur = d.col;
  if (!Number.isInteger(cur)) return { ok: false, reason: `colonna a fuoco senza data-col (${d.tag})`, path: pathT };
  pathT.push(`@${cur + 1}`);
  for (let g = 0; cur !== target && g < 9; g++) {
    const k = cur < target ? 'ArrowRight' : 'ArrowLeft';
    await page.keyboard.press(k);
    await sleep(90);
    d = await desc(page);
    pathT.push(`${k === 'ArrowRight' ? '→' : '←'}${Number.isInteger(d.col) ? d.col + 1 : d.token}`);
    if (d.token !== 'cols' || !Number.isInteger(d.col) || d.col === cur) break;
    cur = d.col;
  }
  if (cur !== target && d.token === 'cols') {
    await page.keyboard.press('Home');
    await sleep(90);
    for (let i = 0; i < target; i++) {
      await page.keyboard.press('ArrowRight');
      await sleep(70);
    }
    d = await desc(page);
    cur = d.col;
    pathT.push(`Home+→×${target}:${Number.isInteger(cur) ? cur + 1 : d.token}`);
  }
  if (d.token !== 'cols' || cur !== target) return { ok: false, reason: `focus su ${d.token}${Number.isInteger(cur) ? ' ' + (cur + 1) : ''} invece della colonna ${target + 1}`, path: pathT };
  return { ok: true, path: pathT };
}

/** place the current draw of player `p` with `method` (digit | arrows); digit fallback if the method fails */
async function placeOnce(page, R, match, p, method) {
  const s0 = await status(page);
  const slot = await page.evaluate((x) => window.__KBD.bestSlot(x), p);
  const ev0 = s0.ev;
  const res = { match, k: s0.filled[p], draw: s0.draw, player: p, slot, method, ok: false, fallback: false };
  const t0 = Date.now();
  if (method === 'arrows') {
    const nav = await navToCol(page, slot);
    res.path = nav.path;
    if (nav.ok) {
      await page.keyboard.press('Enter');
      const got = await waitPlaced(page, ev0, p, 5000);
      res.ok = got === slot;
      if (got !== null && got !== slot) res.reason = `piazzato in ${got + 1} invece di ${slot + 1}`;
      else if (got === null) res.reason = 'Invio sulla colonna a fuoco non ha piazzato';
    } else res.reason = nav.reason;
  } else {
    await page.keyboard.press(String(slot + 1));
    const got = await waitPlaced(page, ev0, p, 5000);
    res.ok = got === slot;
    if (!res.ok) res.reason = got === null ? `il tasto ${slot + 1} non ha piazzato` : `piazzato in ${got + 1}`;
  }
  if (!res.ok) {
    const st = await status(page);
    if (st.input === 'place' && st.inputPlayer === p && st.ev === ev0) {
      res.fallback = true;
      await page.keyboard.press(String(slot + 1));
      res.fallbackOk = (await waitPlaced(page, ev0, p, 5000)) !== null;
    }
  }
  res.ms = Date.now() - t0;
  const placed = (await evSince(page, ev0)).filter((e) => e.type === 'placed' && e.player === p).length;
  res.placedEvents = placed;
  R.placements.push(res);
  log(`${match} · piazzamento ${res.k + 1}/7 (P${p + 1}) con ${method} → slot ${slot + 1}: ${res.ok ? 'ok' : 'FAIL ' + (res.reason ?? '')}${res.fallback ? ' (ripiego cifra)' : ''}`);
  if (method === 'arrows') await toBody(page);
  return res;
}

/* ══════════════════════════════════════════════════════════════════════════
   Probes
   ══════════════════════════════════════════════════════════════════════════ */
/** (e) no auto-focus: the decision opened without a key press after `mark()` */
async function noAutoFocusCheck(page, R, label) {
  const r = await page.evaluate(() => window.__KBD.checkMark());
  const pass = r.focusins.length === 0 && (r.after.token === 'body' || r.same);
  const inst = { label, pass, before: r.before.token, after: r.after.token, same: r.same, focusins: r.focusins, ms: r.ms };
  R.probes.e_noAutoFocus.instances.push(inst);
  log(`e · ${label}: ${r.before.token} → ${r.after.token}${r.focusins.length ? ` (${r.focusins.length} focusin)` : ''} ${pass ? 'ok' : 'FAIL'}`);
  return inst;
}

/** (a) Space held from inside an entrance until after the decision opens: nothing may be placed */
async function spaceHeldProbe(page) {
  const pre = await page.evaluate(() => ({ snap: window.__KBD.snap(), focus: window.__KBD.describe(), entrance: !!window.__VA.entrance.active, sfx: window.__KBD.sfxState() }));
  const res = { valid: false, pass: null, focusAtDown: pre.focus.token, focusAtDownCol: pre.focus.col ?? null };
  if (!pre.entrance) {
    res.reason = "entrata già finita prima dell'inizio della pressione";
    return res;
  }
  await sleep(150);
  if (!(await page.evaluate(() => !!window.__VA.entrance.active))) {
    res.reason = "entrata finita prima del keydown";
    return res;
  }
  const t0 = Date.now();
  await page.keyboard.down('Space');
  let repeats = 0;
  let skippedAt = null;
  let decisionAt = null;
  let broke = null;
  for (;;) {
    await sleep(40);
    await page.keyboard.down('Space'); // auto-repeat: Playwright sends keydown with repeat = true
    repeats++;
    const q = await page.evaluate((n) => {
      const d = window.__VA.director;
      const acts = window.__KBD.ev.slice(n).filter((e) => ['placed', 'rerolled', 'swapped', 'swapPassed'].includes(e.type)).length;
      return { e: !!window.__VA.entrance.active, input: d.input.kind, draw: d.gs.drawIndex, acts };
    }, pre.snap.ev);
    const el = Date.now() - t0;
    if (!q.e && skippedAt === null) skippedAt = el;
    if (q.input === 'place' && decisionAt === null) decisionAt = el;
    // 'phase' events (DRAFT_REVEAL → DRAFT_PLACE) are expected: only an action or a new draw ends the hold early
    if (q.acts > 0 || q.draw !== pre.snap.draw) {
      broke = q.acts > 0 ? 'azione durante la pressione' : 'nuova estrazione durante la pressione';
      break;
    }
    if (decisionAt !== null && el - decisionAt >= 800) break;
    if (el > 12000) {
      broke = 'la decisione non si è aperta entro 12 s';
      break;
    }
  }
  const atRelease = await desc(page);
  await page.keyboard.up('Space');
  const holdMs = Date.now() - t0;
  await sleep(800);
  const post = await page.evaluate(() => ({ snap: window.__KBD.snap(), st: window.__KBD.status(), focus: window.__KBD.describe(), sfx: window.__KBD.sfxState() }));
  const evs = (await evSince(page, pre.snap.ev)).filter((e) => e.type !== 'phase');
  const acted = evs.filter((e) => ['placed', 'rerolled', 'swapped', 'swapPassed'].includes(e.type));
  // valid: the hold spanned the opening of the decision by ≥ 800 ms, or something was triggered meanwhile
  res.heldAfterDecisionMs = decisionAt !== null ? holdMs - decisionAt : null;
  res.valid = (decisionAt !== null && holdMs - decisionAt >= 800) || acted.length > 0 || post.snap.draw !== pre.snap.draw;
  if (!res.valid && !res.reason) res.reason = broke ?? (decisionAt === null ? 'la decisione non si è aperta durante la pressione' : 'pressione troppo breve dopo l’apertura della decisione');
  res.evidence = {
    repeats,
    holdMs,
    skippedAtMs: skippedAt,
    skipWorked: skippedAt !== null && skippedAt < 700,
    decisionAtMs: decisionAt,
    focusAtDown: pre.focus.token,
    focusAtRelease: atRelease.token,
    focusAfter: post.focus.token,
    drawBefore: pre.snap.draw,
    drawAfter: post.snap.draw,
    inputAfter: post.st.input,
    events: acted.map((e) => `${e.type}${e.slot !== null ? ' ' + (e.slot + 1) : ''}`),
    pauseOpenAfter: post.st.pauseOpen,
    teamOpenAfter: post.st.teamOpen,
    sfxBefore: pre.sfx,
    sfxAfter: post.sfx,
    broke,
  };
  const sideEffects = [];
  if (post.st.pauseOpen) sideEffects.push('pausa aperta');
  if (post.st.teamOpen) sideEffects.push('Squadra aperta');
  if (pre.sfx !== post.sfx) sideEffects.push('SFX commutato');
  res.sideEffects = sideEffects;
  if (res.valid) res.pass = acted.length === 0 && post.snap.draw === pre.snap.draw && eq(post.snap.teams, pre.snap.teams) && post.st.input === 'place' && !post.st.pauseOpen && !post.st.teamOpen;
  res.summary = res.valid
    ? `Spazio tenuto ${holdMs} ms (${repeats} ripetizioni; salto a ${skippedAt} ms, decisione aperta a ${decisionAt} ms; focus ${pre.focus.token} → ${post.focus.token}): ${acted.length ? 'AZIONE ' + res.evidence.events.join(', ') : 'nessuna azione'}${sideEffects.length ? ' · effetti: ' + sideEffects.join(', ') : ''}`
    : `non valida: ${res.reason ?? broke}`;
  if (post.st.pauseOpen) {
    await page.keyboard.press('Escape');
    await until(page, () => !window.__KBD.pauseOpen(), null, 4000);
  }
  if (post.st.teamOpen) await page.keyboard.press('s');
  log(`a · ${res.summary} ${res.pass === null ? '' : res.pass ? 'ok' : 'FAIL'}`);
  return res;
}

/** (g) S toggles the team sheet; Esc closes it without opening the pause. `mode`: full | toggle | ignored */
async function teamProbe(page, where, mode) {
  const s0 = await snap(page);
  const r = { where, mode };
  const isOpen = () => page.evaluate(() => window.__KBD.teamOpen());
  const exists = await page.evaluate(() => !!document.querySelector('.va-team'));
  r.panelExists = exists;
  await page.keyboard.press('s');
  await sleep(520);
  r.openAfterS = await isOpen();
  if (mode === 'ignored') {
    r.pass = !r.openAfterS;
    if (r.openAfterS) {
      await page.keyboard.press('s');
      await sleep(400);
    }
    r.summary = `${where}: S ${r.openAfterS ? 'APRE la Squadra' : 'ignorato'}`;
    return r;
  }
  await page.keyboard.press('s');
  await sleep(520);
  r.closedAfterS = !(await isOpen());
  if (mode === 'full') {
    await page.keyboard.press('s');
    await sleep(520);
    r.reopened = await isOpen();
    await page.keyboard.press('Escape');
    await sleep(560);
    const st = await status(page);
    r.closedByEsc = !st.teamOpen;
    r.pauseAfterEsc = st.pauseOpen;
    r.timeScaleAfterEsc = st.timeScale;
    if (st.pauseOpen) {
      await page.keyboard.press('Escape');
      await until(page, () => !window.__KBD.pauseOpen(), null, 4000);
      await sleep(300);
    }
    if (await isOpen()) {
      await page.keyboard.press('s');
      await sleep(400);
    }
  }
  const s1 = await snap(page);
  r.stateUnchanged = eq({ ...s0, ev: 0 }, { ...s1, ev: 0 }) && s1.ev === s0.ev;
  r.pass = !!(r.openAfterS && r.closedAfterS && (mode !== 'full' || (r.reopened && r.closedByEsc && !r.pauseAfterEsc)) && r.stateUnchanged);
  r.summary = `${where}: S ${r.openAfterS ? 'apre' : 'NON apre'}, S ${!r.openAfterS ? '(niente da chiudere)' : r.closedAfterS ? 'chiude' : 'NON chiude'}${mode === 'full' ? `; Esc ${r.closedByEsc ? 'chiude' : 'NON chiude'}${r.pauseAfterEsc ? ' e APRE la pausa' : ' senza pausa'}` : ''}${r.stateUnchanged ? '' : '; stato cambiato'}${exists ? '' : ' (.va-team assente)'}`;
  log(`g · ${r.summary} ${r.pass ? 'ok' : 'FAIL'}`);
  return r;
}

/** (f) the pause blocks 1–7, R, P and canvas clicks; records the focus trap's Tab order */
async function pauseProbe(page, R, p) {
  const s0 = await snap(page);
  const focusBefore = await desc(page);
  const r = { focusBefore: focusBefore.token };
  await page.keyboard.press('Escape');
  r.opened = await until(page, () => window.__KBD.pauseOpen(), null, 6000);
  await sleep(480);
  const onOpen = await desc(page);
  r.focusOnOpen = onOpen.token;
  r.timeScaleOpen = (await status(page)).timeScale;
  if (r.opened) R.tabs.pause = await tabCycle(page, 'pause', EXPECT.pause(), { trap: true, max: 6 });
  const keys = ['1', '2', '3', '4', '5', '6', '7', 'r', 'p'];
  for (const k of keys) {
    await page.keyboard.press(k);
    await sleep(70);
  }
  await sleep(300);
  const afterKeys = await snap(page);
  r.openAfterKeys = await page.evaluate(() => window.__KBD.pauseOpen());
  r.keysBlocked = eq({ ...afterKeys }, { ...s0 });
  const free = s0.teams[p].findIndex((c) => c === null);
  const pt = free >= 0 ? await page.evaluate((a) => window.__KBD.slotPoint(a[0], a[1]), [p, free]) : null;
  if (pt) {
    await page.mouse.click(pt.x, pt.y);
    await sleep(450);
    await page.mouse.move(2, 2);
  }
  const afterClick = await snap(page);
  r.canvasClickAt = pt ? { slot: free + 1, x: Math.round(pt.x), y: Math.round(pt.y) } : null;
  r.openAfterClick = await page.evaluate(() => window.__KBD.pauseOpen());
  r.clickBlocked = eq(afterClick, s0);
  if (r.openAfterClick) await page.keyboard.press('Escape');
  r.closed = await until(page, () => !window.__KBD.pauseOpen(), null, 5000);
  await sleep(480);
  const s2 = await snap(page);
  const st2 = await status(page);
  const focusAfter = await desc(page);
  r.focusAfterClose = focusAfter.token;
  r.focusRestored = focusAfter.token === focusBefore.token;
  r.timeScaleAfter = st2.timeScale;
  r.stateUnchanged = eq(s2, s0);
  const evs = (await evSince(page, s0.ev)).filter((e) => e.type !== 'phase');
  r.events = evs.map((e) => `${e.type}${e.slot !== null ? ' ' + (e.slot + 1) : ''}`);
  r.pass = !!(r.opened && r.keysBlocked && r.openAfterKeys && r.clickBlocked && r.closed && r.stateUnchanged);
  r.summary = `Esc ${r.opened ? 'apre' : 'NON apre'} la pausa (focus su ${r.focusOnOpen}, timeScale ${r.timeScaleOpen}); 1–7/R/P ${r.keysBlocked ? 'bloccati' : 'PASSANO (' + r.events.join(', ') + ')'}; clic sul canvas ${r.clickBlocked ? 'bloccato' : 'PASSA'}${r.openAfterClick ? '' : ' (e chiude il foglio)'}; Esc ${r.closed ? 'chiude' : 'NON chiude'}; focus dopo: ${r.focusAfterClose}`;
  log(`f · ${r.summary} ${r.pass ? 'ok' : 'FAIL'}`);
  return r;
}

/** (b) «1, 3, Invio» in FINAL_SWAP */
async function keys13Enter(page, p) {
  await toBody(page);
  const s0 = await snap(page);
  const r = { focusAtStart: (await desc(page)).token };
  await page.keyboard.press('1');
  await sleep(220);
  await page.keyboard.press('3');
  await sleep(320);
  r.picks = (await snap(page)).picks;
  r.focusAtEnter = (await desc(page)).token;
  await page.keyboard.press('Enter');
  await until(page, (x) => window.__VA.director.gs.players[x].swapDone || window.__VA.director.gs.phase !== 'FINAL_SWAP', p, 20000);
  await sleep(900);
  const s1 = await snap(page);
  const evs = await evSince(page, s0.ev);
  const sw = evs.filter((e) => e.type === 'swapped' && e.player === p);
  r.swapEvents = sw.map((e) => [e.a + 1, e.b + 1]);
  r.passEvents = evs.filter((e) => e.type === 'swapPassed' && e.player === p).length;
  const pair = sw.length === 1 ? [sw[0].a, sw[0].b].sort() : null;
  r.exchanged = s1.teams[p][0] === s0.teams[p][2] && s1.teams[p][2] === s0.teams[p][0];
  r.pass = eq(r.picks, [0, 2]) && sw.length === 1 && eq(pair, [0, 2]) && r.exchanged && r.passEvents === 0;
  r.summary = `1, 3 → scelte ${JSON.stringify((r.picks || []).map((x) => x + 1))}; Invio (focus ${r.focusAtEnter}) → ${sw.length} scambi ${JSON.stringify(r.swapEvents)}${r.passEvents ? ', PASSA' : ''}; squadra ${r.exchanged ? 'scambiata 1⇄3' : 'NON scambiata'}`;
  log(`b · ${r.summary} ${r.pass ? 'ok' : 'FAIL'}`);
  return r;
}

/** match B: the final swap with Tab to the column group, Space on two columns, Enter */
async function swapTabSpace(page, p) {
  const A = 1;
  const B = 4;
  await toDocStart(page);
  const s0 = await snap(page);
  const r = { a: A + 1, b: B + 1, path: [] };
  await page.keyboard.press('Tab');
  await sleep(150);
  const first = await desc(page);
  r.firstTab = first.token;
  let ok = true;
  const pick = async (target, tag) => {
    const nav = await navToCol(page, target);
    r.path.push(...nav.path);
    if (!nav.ok) {
      r[`${tag}Reason`] = nav.reason;
      return false;
    }
    await page.keyboard.press('Space');
    await sleep(320);
    const d = await desc(page);
    r[`${tag}AriaPressed`] = d.ariaPressed;
    r[`${tag}Picks`] = (await snap(page)).picks;
    return true;
  };
  ok = (await pick(A, 'first')) && ok;
  if (ok) ok = (await pick(B, 'second')) && ok;
  if (!ok) {
    r.fallback = 'cifre';
    const st = await status(page);
    if (st.input === 'swap' && st.inputPlayer === p) {
      for (const x of [A, B]) if (!(st.picks || []).includes(x)) await page.keyboard.press(String(x + 1));
      await sleep(300);
    }
  }
  r.focusAtEnter = (await desc(page)).token;
  await page.keyboard.press('Enter');
  await until(page, (x) => window.__VA.director.gs.players[x].swapDone || window.__VA.director.gs.phase !== 'FINAL_SWAP', p, 20000);
  await sleep(900);
  const s1 = await snap(page);
  const evs = await evSince(page, s0.ev);
  const sw = evs.filter((e) => e.type === 'swapped' && e.player === p);
  r.swapEvents = sw.map((e) => [e.a + 1, e.b + 1]);
  r.exchanged = s1.teams[p][A] === s0.teams[p][B] && s1.teams[p][B] === s0.teams[p][A];
  r.pass = ok && r.firstTab === 'cols' && eq(r.firstPicks, [A]) && eq(r.secondPicks, [A, B]) && sw.length === 1 && r.exchanged;
  r.summary = `primo Tab → ${r.firstTab}; Spazio su ${A + 1} → ${JSON.stringify((r.firstPicks || []).map((x) => x + 1))} (aria-pressed ${r.firstAriaPressed ?? '—'}); Spazio su ${B + 1} → ${JSON.stringify((r.secondPicks || []).map((x) => x + 1))}; Invio (focus ${r.focusAtEnter}) → ${sw.length} scambi${r.fallback ? ' (ripiego cifre: ' + (r.firstReason || r.secondReason) + ')' : ''}`;
  log(`swap Tab+Spazio · ${r.summary} ${r.pass ? 'ok' : 'FAIL'}`);
  return r;
}

/** (c) «clic, clic, Invio»: mouse on two HUD swap columns, then Enter → exactly one swap */
async function clickClickEnter(page, p) {
  const A = 2;
  const B = 5;
  const s0 = await snap(page);
  const r = { a: A + 1, b: B + 1 };
  const ptA = await page.evaluate((i) => window.__KBD.colPoint(i), A);
  const ptB = await page.evaluate((i) => window.__KBD.colPoint(i), B);
  r.columnsFound = !!(ptA && ptB);
  if (!r.columnsFound) {
    r.pass = false;
    r.summary = 'colonne dello swap non trovate nell’HUD';
    log(`c · ${r.summary} FAIL`);
    return r;
  }
  r.hit = [ptA.hit, ptB.hit];
  await page.mouse.click(ptA.x, ptA.y);
  await sleep(320);
  r.focusAfterFirst = (await desc(page)).token;
  r.picksAfterFirst = (await snap(page)).picks;
  await page.mouse.click(ptB.x, ptB.y);
  await sleep(320);
  const fd = await desc(page);
  r.focusAfterSecond = fd.token;
  r.focusAfterSecondCol = fd.col ?? null;
  r.picksAfterSecond = (await snap(page)).picks;
  await page.keyboard.press('Enter');
  await until(page, (x) => window.__VA.director.gs.players[x].swapDone || window.__VA.director.gs.phase !== 'FINAL_SWAP', p, 20000);
  await sleep(1000);
  await page.mouse.move(2, VH - 2);
  const s1 = await snap(page);
  const evs = await evSince(page, s0.ev);
  const sw = evs.filter((e) => e.type === 'swapped' && e.player === p);
  r.swapEvents = sw.map((e) => [e.a + 1, e.b + 1]);
  r.exchanged = s1.teams[p][A] === s0.teams[p][B] && s1.teams[p][B] === s0.teams[p][A];
  r.pass = eq(r.picksAfterSecond, [A, B]) && sw.length === 1 && eq([sw[0].a, sw[0].b].sort(), [A, B]) && r.exchanged;
  r.summary = `clic ${A + 1} → ${JSON.stringify((r.picksAfterFirst || []).map((x) => x + 1))}, clic ${B + 1} → ${JSON.stringify((r.picksAfterSecond || []).map((x) => x + 1))} (focus dopo il clic: ${r.focusAfterSecond}); Invio → ${sw.length} scambi ${JSON.stringify(r.swapEvents)}`;
  log(`c · ${r.summary} ${r.pass ? 'ok' : 'FAIL'}`);
  return r;
}

/** (d, place) mouse click on a free HUD column: placed once; the focus does not stay on the column */
async function clickPlace(page, p) {
  const slot = await page.evaluate((x) => window.__KBD.bestSlot(x), p);
  const s0 = await snap(page);
  const r = { slot: slot + 1 };
  const pt = await page.evaluate((i) => window.__KBD.colPoint(i), slot);
  if (!pt) {
    r.columnFound = false;
    return r;
  }
  r.columnFound = true;
  r.hit = pt.hit;
  await page.mouse.click(pt.x, pt.y);
  await sleep(140);
  const fd = await desc(page);
  r.focusAfterClick = fd.token;
  r.focusAfterClickCol = fd.col ?? null;
  const got = await waitPlaced(page, s0.ev, p, 5000);
  r.placedSlot = got === null ? null : got + 1;
  await sleep(400);
  r.placedEvents = (await evSince(page, s0.ev)).filter((e) => e.type === 'placed').length;
  r.ok = got === slot && r.placedEvents === 1;
  await page.mouse.move(2, VH - 2);
  log(`d · clic sulla colonna ${slot + 1}: ${r.ok ? 'piazzato una volta' : 'FAIL'} (focus dopo il clic: ${r.focusAfterClick})`);
  return r;
}

/** (d, next decision) Enter after the click must not act */
async function enterNoRepeat(page, p) {
  const s0 = await snap(page);
  const f = await desc(page);
  const r = { player: p + 1, focusAtEnter: f.token, focusCol: f.col ?? null };
  await page.keyboard.press('Enter');
  await sleep(900);
  const s1 = await snap(page);
  const evs = (await evSince(page, s0.ev)).filter((e) => ['placed', 'rerolled'].includes(e.type));
  r.events = evs.map((e) => `${e.type}${e.slot !== null ? ' ' + (e.slot + 1) : ''}`);
  r.pass = evs.length === 0 && s1.draw === s0.draw && s1.input === 'place';
  log(`d · Invio alla decisione successiva (focus ${r.focusAtEnter}): ${r.pass ? 'nessuna azione' : 'AZIONE ' + r.events.join(', ')}`);
  return r;
}

/** (d, swap) click on a swap column, then Enter: the pick stays, nothing is swapped */
async function clickEnterSwap(page, p) {
  const A = 1;
  const s0 = await snap(page);
  const r = { a: A + 1 };
  const pt = await page.evaluate((i) => window.__KBD.colPoint(i), A);
  if (!pt) {
    r.pass = false;
    r.columnFound = false;
    return r;
  }
  await page.mouse.click(pt.x, pt.y);
  await sleep(320);
  r.focusAfterClick = (await desc(page)).token;
  r.picksAfterClick = (await snap(page)).picks;
  await page.keyboard.press('Enter');
  await sleep(800);
  const s1 = await snap(page);
  r.picksAfterEnter = s1.picks;
  const evs = (await evSince(page, s0.ev)).filter((e) => e.type === 'swapped' || e.type === 'swapPassed');
  r.events = evs.map((e) => e.type);
  r.pass = eq(r.picksAfterClick, [A]) && eq(r.picksAfterEnter, [A]) && evs.length === 0 && s1.input === 'swap';
  await page.mouse.move(2, VH - 2);
  log(`d · swap: clic ${A + 1} → ${JSON.stringify((r.picksAfterClick || []).map((x) => x + 1))}, Invio → ${JSON.stringify((r.picksAfterEnter || []).map((x) => x + 1))} ${r.pass ? 'ok' : 'FAIL'}`);
  return r;
}

/** Esc → pause → Tab to «Sì, torna al titolo» → Enter; the title must come back clean */
async function leaveViaPause(page, R, match) {
  const r = {};
  await page.keyboard.press('Escape');
  r.opened = await until(page, () => window.__KBD.pauseOpen(), null, 6000);
  await sleep(480);
  r.focusOnOpen = (await desc(page)).token;
  const t = await tabTo(page, 'yes', 8);
  r.tabPath = t.path;
  if (t.ok) await page.keyboard.press('Enter');
  else {
    r.fallback = 'click';
    await page.click('.va-modal [data-yes]').catch(() => {});
  }
  r.atTitle = await until(page, () => window.__VA.director.gs.phase === 'TITLE', null, 10000);
  await sleep(2200);
  Object.assign(
    r,
    await page.evaluate(() => {
      const b = document.querySelector('[data-mode="cpu"]');
      return {
        phase: window.__VA.director.gs.phase,
        duelsVisible: [...document.querySelectorAll('.va-duel')].filter((e) => !e.classList.contains('va-hidden')).length,
        stamps: document.querySelectorAll('.va-stamp').length,
        teamOpen: window.__KBD.teamOpen(),
        timeScale: window.__VA.gsap.globalTimeline.timeScale(),
        titleVisible: !!b && !window.__KBD.hiddenReason(b, true),
      };
    }),
  );
  const ok = r.opened && t.ok && r.atTitle && r.duelsVisible === 0 && r.stamps === 0 && !r.teamOpen && r.titleVisible;
  step(R, match, 'pausa → esci (tastiera)', ok, { ...r, note: `focus all'apertura ${r.focusOnOpen}; Tab ${t.path.join(' → ')}; titolo ${r.atTitle ? 'sì' : 'no'}; timeScale ${r.timeScale}` });
  return ok;
}

async function modifierEnter(page, R, match) {
  await sleep(380);
  const t0 = Date.now();
  await page.keyboard.press('Enter');
  const ok = await until(page, () => window.__VA.director.gs.phase !== 'MODIFIER', null, 9000, 50);
  const ms = Date.now() - t0;
  step(R, match, 'modificatore saltato con Invio', ok && ms <= 1200, { ms, note: `fase dopo ${ms} ms${ms > 1200 ? ' (chiuso dal timer, non da Invio)' : ''}` });
}

/** a human reveal: mark for (e), then skip with Enter / Space when the focus is on body */
async function skipEntrance(page, R, match, key) {
  const mk = await page.evaluate(() => window.__KBD.mark());
  if (mk.token !== 'body') return { marked: mk.token, pressed: false };
  await sleep(320);
  if (!(await page.evaluate(() => !!window.__VA.entrance.active))) return { marked: 'body', pressed: false };
  await page.keyboard.press(key);
  const skipped = await until(page, () => !window.__VA.entrance.active, null, 1500, 40);
  step(R, match, `entrata saltata con ${key === 'Space' ? 'Spazio' : 'Invio'}`, skipped, {});
  return { marked: 'body', pressed: true, skipped };
}

/* ══════════════════════════════════════════════════════════════════════════
   Match driver
   ══════════════════════════════════════════════════════════════════════════ */
async function drive(page, label, handler) {
  const t0 = Date.now();
  let inHandler = 0;
  let lastKey = '';
  let lastChange = Date.now();
  for (;;) {
    const s = await status(page);
    const key = `${s.phase}:${s.draw}:${s.input}:${s.inputPlayer}:${s.rounds}:${s.swapTurn}:${(s.picks || []).join('')}:${s.entrance}:${s.victoryReady}`;
    if (key !== lastKey) {
      lastKey = key;
      lastChange = Date.now();
    }
    const stuck = ['SHOWDOWN', 'SUDDEN_DEATH', 'VICTORY'].includes(s.phase) ? 240000 : 120000;
    if (Date.now() - lastChange > stuck) throw new Error(`${label}: fermo a ${key}`);
    // the match timeout counts the game's own time only, not the time spent recording / probing in the handler
    if (Date.now() - t0 - inHandler > TIMEOUT_S * 1000) throw new Error(`${label}: timeout della partita (${TIMEOUT_S} s)`);
    const th = Date.now();
    const r = await handler(s);
    if (r) inHandler += Date.now() - th;
    if (r === 'done') return s;
    if (r) lastChange = Date.now();
    else await sleep(80);
  }
}

/* ── A: 1P vs CPU, keyboard only, complete ── */
async function matchA(page, R) {
  const M = { reveals: new Set(), decided: new Set(), markLabel: null, watchArmed: false, watchTries: 0, watchSettled: false, spaceTries: 0, spaceDone: false, spacePrepDraw: null, rerollAt: null, swapMarked: false, swapHandled: false, gShow: false, fastOn: false, victoryMarked: false, mod: false };
  R.matchInfo.A = { started: false, completed: false };
  await waitTitle(page);
  await toBody(page);
  R.tabs.title = await tabCycle(page, 'title', EXPECT.title());
  R.probes.g_teamSheet.title = await teamProbe(page, 'titolo', 'ignored');
  await toBody(page);
  const t = await tabTo(page, 'menu:cpu', 14);
  await injectSeed(page, SEED);
  if (t.ok) await page.keyboard.press('Enter');
  else await page.click('[data-mode="cpu"]').catch(() => {});
  const started = await until(page, () => window.__VA.director.gs.phase !== 'TITLE', null, 15000);
  step(R, 'A', 'titolo → 1P vs CPU (Tab + Invio)', t.ok && started, { presses: t.presses, path: t.path, note: t.ok ? `${t.presses} Tab` : 'voce non raggiungibile con Tab: clic di ripiego' });
  if (!started) throw new Error('A: la partita non parte');
  R.matchInfo.A.started = true;
  R.matchInfo.A.cpuEntrances = CPU_ENTRANCES ? 'full' : 'auto-skipped';
  if (!CPU_ENTRANCES)
    await page.evaluate(() => {
      window.__KBD.cpuSkip = true;
    });
  const h = 0;

  await drive(page, 'A', async (s) => {
    if (s.phase === 'TITLE') return false;
    if (s.pauseOpen) {
      step(R, 'A', 'pausa aperta inattesa: chiusa con Esc', null, {});
      await page.keyboard.press('Escape');
      await until(page, () => !window.__KBD.pauseOpen(), null, 4000);
      return true;
    }
    if (s.phase === 'MODIFIER') {
      if (s.modOpen && !M.mod) {
        M.mod = true;
        R.matchInfo.A.modifier = s.modifier;
        await modifierEnter(page, R, 'A');
        return true;
      }
      return false;
    }
    // human reveal
    if (s.phase === 'DRAFT_REVEAL' && s.entrance && s.turnHuman) {
      const rk = `${s.draw}:${s.rerolls[s.turn]}`;
      if (M.reveals.has(rk)) return false;
      M.reveals.add(rk);
      const k = s.filled[s.turn];
      if (!M.spaceDone && k >= 2 && M.spaceTries < 3 && M.watchSettled) {
        M.spaceTries++;
        M.markLabel = null;
        const res = await spaceHeldProbe(page);
        R.probes.a_spaceHeld.attempts.push(res);
        if (res.valid) M.spaceDone = true;
        return true;
      }
      const after = s.rerolls[s.turn] === 0 && M.rerollAt === s.draw;
      M.markLabel = `A:piazzamento ${k + 1}${after ? ' (dopo il reroll)' : ''}`;
      await skipEntrance(page, R, 'A', k % 2 ? 'Space' : 'Enter');
      return true;
    }
    // arm one slowed-down CPU turn (cpuPace 10 from its draw, in-page) to record the «watch» Tab order while it thinks
    if (!M.watchSettled && !M.watchArmed && s.filled[h] >= 2 && s.phase.startsWith('DRAFT')) {
      M.watchArmed = true;
      await page.evaluate(() => {
        window.__KBD.paceNext = 10;
        window.__KBD.pacedDraw = null;
      });
      return true;
    }
    // CPU decision
    if (s.phase === 'DRAFT_PLACE' && !s.turnHuman && s.input === 'none' && !s.entrance) {
      if (M.watchArmed && !M.watchSettled && s.paced === s.draw) {
        await sleep(480);
        const ctx = await ctxOf(page);
        const res = await tabCycle(page, 'watch', EXPECT.watch(ctx), { guard: true });
        await setCpuPace(page, 1);
        M.watchTries++;
        R.tabs.watch = res;
        // interrupted (the CPU placed mid-recording): one more try on the next CPU turn
        if (!res.interrupted || M.watchTries >= 2) M.watchSettled = true;
        else M.watchArmed = false;
        M.spacePrepDraw = s.draw;
        const c = await tabTo(page, 'cols', 10);
        if (!c.ok) await toBody(page);
        step(R, 'A', 'focus nel gruppo colonne prima dell’entrata (per «Spazio tenuto»)', null, { note: c.ok ? 'colonna a fuoco' : 'gruppo colonne non raggiungibile: focus su body' });
        return true;
      }
      if (!M.spaceDone && M.watchSettled && M.spacePrepDraw !== s.draw && s.filled[h] >= 2) {
        M.spacePrepDraw = s.draw;
        const c = await tabTo(page, 'cols', 10);
        if (!c.ok) await toBody(page);
        return true;
      }
      return false;
    }
    // human decision
    if (s.input === 'place' && s.inputHuman && !s.entrance) {
      const dk = `${s.draw}:${s.rerolls[s.inputPlayer]}`;
      if (M.decided.has(dk)) return false;
      M.decided.add(dk);
      await settle(page);
      const k = s.filled[h];
      if (M.markLabel) {
        await noAutoFocusCheck(page, R, M.markLabel);
        M.markLabel = null;
      }
      if (k === 0 && !R.tabs.place) {
        R.tabs.place = await tabCycle(page, 'place', EXPECT.place(await ctxOf(page)), { guard: true });
        await toBody(page);
        R.probes.g_teamSheet.decision = await teamProbe(page, 'piazzamento', 'full');
        R.probes.f_pauseBlocks = await pauseProbe(page, R, h);
        await toBody(page);
      }
      let st = await status(page);
      if (!(st.input === 'place' && st.inputPlayer === h)) {
        step(R, 'A', `decisione ${k + 1} consumata da una sonda`, false, {});
        return true;
      }
      if (k === 1 && M.rerollAt === null && st.canReroll[h]) {
        M.rerollAt = s.draw;
        const tR = Date.now();
        await page.keyboard.press('r');
        // the 'rerolled' event comes after the ejection animation (slow under swiftshader): wait generously
        const ok = await until(page, (n) => window.__KBD.ev.slice(n).some((e) => e.type === 'rerolled'), st.ev, 20000);
        step(R, 'A', 'reroll con R', ok, { ms: Date.now() - tR });
        return true;
      }
      if (M.rerollAt === s.draw && !R.tabs['place-after-reroll']) {
        R.tabs['place-after-reroll'] = await tabCycle(page, 'place-after-reroll', EXPECT.place(await ctxOf(page)), { guard: true });
        await toBody(page);
      }
      st = await status(page);
      if (!(st.input === 'place' && st.inputPlayer === h)) return true;
      const method = k % 2 ? 'arrows' : 'digit';
      await placeOnce(page, R, 'A', h, method);
      if (k === 2) await toBody(page);
      return true;
    }
    // final swap
    if (s.phase === 'FINAL_SWAP' && !M.swapMarked) {
      M.swapMarked = true;
      await setAutoSkip(page, false); // the draft is over: back to plain entrances (none until the rematch)
      await toBody(page);
      await page.evaluate(() => window.__KBD.mark());
      return true;
    }
    if (s.input === 'swap' && s.inputHuman && !M.swapHandled) {
      M.swapHandled = true;
      await settle(page);
      await noAutoFocusCheck(page, R, 'A:swap');
      R.tabs.swap = await tabCycle(page, 'swap', EXPECT.swap(await ctxOf(page)), { guard: true });
      await toBody(page);
      R.probes.b_keys13Enter = await keys13Enter(page, s.inputPlayer);
      step(R, 'A', 'swap «1, 3, Invio»', R.probes.b_keys13Enter.pass, {});
      const st = await status(page);
      if (st.input === 'swap' && st.inputPlayer === s.inputPlayer) {
        await page.keyboard.press('p');
        step(R, 'A', 'swap non riuscito: passo con P', null, {});
      }
      return true;
    }
    // showdown: S toggles the team sheet here too; --fast hurries the rest (no input)
    if ((s.phase === 'SHOWDOWN' || s.phase === 'SUDDEN_DEATH') && !M.gShow && s.rounds >= 1) {
      M.gShow = true;
      R.probes.g_teamSheet.showdown = await teamProbe(page, 'showdown', 'toggle');
      if (FAST) {
        M.fastOn = true;
        await setScale(page, 3);
      }
      return true;
    }
    if (s.phase === 'VICTORY') {
      if (!M.victoryMarked) {
        M.victoryMarked = true;
        await page.evaluate(() => window.__KBD.mark());
      }
      if (!s.victoryReady) return false;
      if (M.fastOn) await setScale(page, 1);
      await sleep(800);
      R.matchInfo.A.completed = true;
      R.matchInfo.A.scores = s.scores;
      step(R, 'A', 'vittoria raggiunta', true, { note: `punteggio ${s.scores.join('–')}` });
      await noAutoFocusCheck(page, R, 'A:vittoria');
      R.probes.g_teamSheet.victory = await teamProbe(page, 'vittoria', 'ignored');
      await toBody(page);
      R.tabs.victory = await tabCycle(page, 'victory', EXPECT.victory());
      await toBody(page);
      const r = await tabTo(page, 'rematch', 8);
      await injectSeed(page, SEED === null ? null : SEED + 1);
      if (r.ok) await page.keyboard.press('Enter');
      const ok = await until(
        page,
        () => {
          const gs = window.__VA.director.gs;
          return gs.phase !== 'VICTORY' && !gs.summary;
        },
        null,
        10000,
      );
      step(R, 'A', 'Rivincita con Tab + Invio', r.ok && ok, { presses: r.presses, note: `${r.presses} Tab (${r.path.join(' → ')})` });
      if (!ok) {
        await page.click('.va-victory [data-rematch]').catch(() => {});
        await until(page, () => window.__VA.director.gs.phase !== 'VICTORY', null, 10000);
      }
      return 'done';
    }
    return false;
  });
}

/* ── B: the rematch: keyboard placements, swap with Tab + Space + Enter, leave mid-showdown ── */
async function matchB(page, R) {
  const M = { autoSkip: false, mod: false, firstMark: false, markLabel: null, decided: new Set(), swapMarked: false, swapHandled: false, left: false };
  R.matchInfo.B = { started: true, completed: false };
  await drive(page, 'B', async (s) => {
    if (s.phase === 'TITLE') return 'done';
    if (s.pauseOpen && !M.left) {
      step(R, 'B', 'pausa aperta inattesa: chiusa con Esc', null, {});
      await page.keyboard.press('Escape');
      await until(page, () => !window.__KBD.pauseOpen(), null, 4000);
      return true;
    }
    if (!M.autoSkip && GAME_PHASES.includes(s.phase)) {
      M.autoSkip = true;
      await setAutoSkip(page, true); // the entrances of B are not judged
      return true;
    }
    if (s.phase === 'MODIFIER') {
      if (s.modOpen && !M.mod) {
        M.mod = true;
        R.matchInfo.B.modifier = s.modifier;
        await modifierEnter(page, R, 'B');
        return true;
      }
      return false;
    }
    const h = s.cpu.indexOf(false);
    if (s.phase === 'DRAFT_REVEAL' && s.turnHuman && !M.firstMark) {
      M.firstMark = true;
      await page.evaluate(() => window.__KBD.mark());
      M.markLabel = 'B:piazzamento 1';
      return true;
    }
    if (s.input === 'place' && s.inputHuman && !s.entrance) {
      const dk = `${s.draw}:${s.rerolls[s.inputPlayer]}`;
      if (M.decided.has(dk)) return false;
      M.decided.add(dk);
      await settle(page);
      if (M.markLabel) {
        await noAutoFocusCheck(page, R, M.markLabel);
        M.markLabel = null;
      }
      const k = s.filled[h];
      await placeOnce(page, R, 'B', h, k === 3 ? 'arrows' : 'digit');
      return true;
    }
    if (s.phase === 'FINAL_SWAP' && !M.swapMarked) {
      M.swapMarked = true;
      await page.evaluate(() => window.__KBD.mark());
      return true;
    }
    if (s.input === 'swap' && s.inputHuman && !M.swapHandled) {
      M.swapHandled = true;
      await settle(page);
      await noAutoFocusCheck(page, R, 'B:swap');
      R.swapTabSpace = await swapTabSpace(page, s.inputPlayer);
      step(R, 'B', 'swap con Tab + Spazio + Invio', R.swapTabSpace.pass, {});
      const st = await status(page);
      if (st.input === 'swap' && st.inputPlayer === s.inputPlayer) await page.keyboard.press('p');
      return true;
    }
    if ((s.phase === 'SHOWDOWN' && s.rounds >= 1) || s.phase === 'SUDDEN_DEATH' || s.phase === 'VICTORY') {
      if (M.left) return false;
      M.left = true;
      await sleep(400);
      R.matchInfo.B.leftAt = `${s.phase} round ${s.rounds}`;
      await leaveViaPause(page, R, 'B');
      return 'done';
    }
    return false;
  });
}

/* ── C: 2 players, the pointer probes ── */
async function matchC(page, R) {
  const M = { autoSkip: false, mod: false, decided: new Set(), dPlaceDone: false, dNext: false, swaps: new Set(), left: false };
  R.matchInfo.C = { started: false };
  await waitTitle(page);
  await toBody(page);
  const t = await tabTo(page, 'menu:pvp', 14);
  await injectSeed(page, SEED === null ? null : SEED + 2);
  if (t.ok) await page.keyboard.press('Enter');
  else await page.click('[data-mode="pvp"]').catch(() => {});
  const started = await until(page, () => window.__VA.director.gs.phase !== 'TITLE', null, 15000);
  step(R, 'C', 'titolo → 2 giocatori (Tab + Invio)', t.ok && started, { note: `${t.presses} Tab` });
  if (!started) throw new Error('C: la partita non parte');
  R.matchInfo.C.started = true;
  await drive(page, 'C', async (s) => {
    if (s.phase === 'TITLE') return M.left ? 'done' : false;
    if (s.pauseOpen && !M.left) {
      await page.keyboard.press('Escape');
      await until(page, () => !window.__KBD.pauseOpen(), null, 4000);
      return true;
    }
    if (!M.autoSkip && GAME_PHASES.includes(s.phase)) {
      M.autoSkip = true;
      await setAutoSkip(page, true);
      return true;
    }
    if (s.phase === 'MODIFIER') {
      if (s.modOpen && !M.mod) {
        M.mod = true;
        await modifierEnter(page, R, 'C');
        return true;
      }
      return false;
    }
    if (s.input === 'place' && s.inputHuman && !s.entrance) {
      const dk = `${s.draw}:${s.rerolls[s.inputPlayer]}`;
      if (M.decided.has(dk)) return false;
      M.decided.add(dk);
      await settle(page);
      const p = s.inputPlayer;
      if (!M.dPlaceDone && s.draw >= 2) {
        M.dPlaceDone = true;
        R.probes.d_enterAfterClick.place = await clickPlace(page, p);
        if (R.probes.d_enterAfterClick.place.ok) {
          M.dNext = true;
          return true;
        }
        const st = await status(page);
        if (!(st.input === 'place' && st.inputPlayer === p)) return true;
      } else if (M.dNext) {
        M.dNext = false;
        R.probes.d_enterAfterClick.next = await enterNoRepeat(page, p);
        const st = await status(page);
        if (!(st.input === 'place' && st.inputPlayer === p)) return true;
      }
      await placeOnce(page, R, 'C', p, 'digit');
      return true;
    }
    if (s.input === 'swap' && s.inputHuman) {
      const wk = `${s.swapTurn}`;
      if (M.swaps.has(wk)) return false;
      M.swaps.add(wk);
      await settle(page);
      const p = s.inputPlayer;
      if (M.swaps.size === 1) {
        R.probes.c_clickClickEnter = await clickClickEnter(page, p);
        const st = await status(page);
        if (st.input === 'swap' && st.inputPlayer === p) await page.keyboard.press('p');
        return true;
      }
      R.probes.d_enterAfterClick.swap = await clickEnterSwap(page, p);
      M.left = true;
      await leaveViaPause(page, R, 'C');
      return 'done';
    }
    if (['SHOWDOWN', 'SUDDEN_DEATH', 'VICTORY'].includes(s.phase) && !M.left) {
      // the second swap window never came (a probe passed it): leave from here
      M.left = true;
      await leaveViaPause(page, R, 'C');
      return 'done';
    }
    return false;
  });
}

/** after a failed match: back to the title with the keyboard, or reload */
async function recoverToTitle(page, R) {
  const st = await status(page).catch(() => null);
  if (st && st.phase === 'TITLE') return;
  try {
    if (st && !st.pauseOpen) await page.keyboard.press('Escape');
    if (await until(page, () => window.__KBD.pauseOpen(), null, 4000)) {
      await page.click('.va-modal [data-yes]').catch(() => {});
      if (await until(page, () => window.__VA.director.gs.phase === 'TITLE', null, 8000)) {
        step(R, '-', 'ripristino: titolo dalla pausa', null, {});
        return;
      }
    }
  } catch (e) {
    /* fall through to the reload */
  }
  R.focusLogParts.push(await page.evaluate(() => window.__KBD.log.slice()).catch(() => []));
  await page.reload({ waitUntil: 'load', timeout: 180000 });
  await page.waitForFunction(() => window.__GAME && window.__GAME.ready && window.__VA, null, { timeout: 180000 });
  await page.evaluate(() => window.__KBD.hookGame());
  step(R, '-', 'ripristino: pagina ricaricata', null, {});
}

/* ══════════════════════════════════════════════════════════════════════════
   Verdict + report
   ══════════════════════════════════════════════════════════════════════════ */
function finalize(R) {
  const P = R.probes;
  // a
  const valid = P.a_spaceHeld.attempts.find((x) => x.valid);
  P.a_spaceHeld.pass = valid ? valid.pass : null;
  P.a_spaceHeld.summary = valid ? valid.summary : P.a_spaceHeld.attempts.length ? `nessun tentativo valido (${P.a_spaceHeld.attempts.map((x) => x.reason ?? x.evidence?.broke).join('; ')})` : 'non eseguita';
  // b, c
  for (const k of ['b_keys13Enter', 'c_clickClickEnter', 'f_pauseBlocks']) if (P[k] && P[k].pass === undefined) P[k].pass = null;
  // d
  const d = P.d_enterAfterClick;
  const parts = [];
  if (d.place) parts.push(!!d.place.ok && !!d.next && !!d.next.pass);
  if (d.swap) parts.push(!!d.swap.pass);
  d.pass = parts.length ? parts.every(Boolean) : null;
  d.summary = [
    d.place ? `piazzamento: clic sulla colonna ${d.place.slot} ${d.place.ok ? 'piazza una volta' : 'NON piazza correttamente'}, focus dopo il clic ${d.place.focusAfterClick ?? '—'}` : null,
    d.next ? `Invio alla decisione successiva (focus ${d.next.focusAtEnter}) ${d.next.pass ? 'non agisce' : 'AGISCE: ' + d.next.events.join(', ')}` : d.place ? 'decisione successiva non raggiunta' : null,
    d.swap ? `swap: clic + Invio ${d.swap.pass ? 'lascia la scelta' : 'NON lascia la scelta'} (${JSON.stringify(d.swap.picksAfterClick)} → ${JSON.stringify(d.swap.picksAfterEnter)})` : null,
  ]
    .filter(Boolean)
    .join('; ');
  // e
  const e = P.e_noAutoFocus;
  e.pass = e.instances.length ? e.instances.every((x) => x.pass) : null;
  e.summary = e.instances.map((x) => `${x.label}: ${x.before} → ${x.after}${x.pass ? '' : ' ✘'}`).join('; ');
  // g
  const g = P.g_teamSheet;
  const gp = ['title', 'decision', 'showdown', 'victory'].map((k) => g[k]).filter(Boolean);
  g.pass = gp.length ? gp.every((x) => x.pass) : null;
  g.summary = gp.map((x) => x.summary).join('; ');
  for (const k of ['b_keys13Enter', 'c_clickClickEnter', 'f_pauseBlocks']) if (P[k] && P[k].pass === null && !P[k].summary) P[k].summary = 'non eseguita';

  // focus log
  const logAll = [...R.focusLogParts.flat(), ...R.focusLogTail];
  const canvas = logAll.filter((x) => x.tag === 'CANVAS');
  const hidden = logAll.filter((x) => x.hidden);
  const auto = logAll.filter((x) => x.inHud && !x.inModal && !x.restore && !['tab', 'nav', 'pointer'].includes(x.cause) && GAME_PHASES.includes(x.phase) && !(x.token === 'team:item' && x.cause === 'key:s'));
  R.focusLog = { total: logAll.length, canvas, hidden, autoFocus: auto, teamFocus: logAll.filter((x) => x.token === 'team:item' && x.cause === 'key:s'), tail: logAll.slice(-40) };

  // verdict
  const v = {};
  for (const [k, t] of Object.entries(R.tabs)) v[`tabs.${k}`] = t ? t.pass : null;
  v['probe.a_spaceHeld'] = P.a_spaceHeld.pass;
  v['probe.b_keys13Enter'] = P.b_keys13Enter.pass ?? null;
  v['probe.c_clickClickEnter'] = P.c_clickClickEnter.pass ?? null;
  v['probe.d_enterAfterClick'] = d.pass;
  v['probe.e_noAutoFocus'] = e.pass;
  v['probe.f_pauseBlocks'] = P.f_pauseBlocks.pass ?? null;
  v['probe.g_teamSheet'] = g.pass;
  const aSteps = R.flow.filter((f) => f.match === 'A' && f.ok !== null);
  const aPlace = R.placements.filter((p) => p.match === 'A');
  v['flow.keyboardOnlyMatch'] = R.matchInfo.A ? !!R.matchInfo.A.completed && aSteps.every((f) => f.ok) && aPlace.length === 7 && aPlace.every((p) => p.ok && !p.fallback) : null;
  v['flow.swapTabSpace'] = R.swapTabSpace ? R.swapTabSpace.pass : null;
  const leaves = R.flow.filter((f) => f.step.startsWith('pausa → esci'));
  v['flow.leaveWithKeyboard'] = leaves.length ? leaves.every((f) => f.ok) : null;
  v['focus.canvasNever'] = canvas.length === 0 && Object.values(R.tabs).every((t) => !t || !t.canvasStops);
  v['focus.noHiddenFocus'] = hidden.length === 0 && Object.values(R.tabs).every((t) => !t || !t.hiddenStops.length);
  v['focus.noAutoFocus'] = auto.length === 0;
  R.verdict = v;
  const judged = Object.values(v).filter((x) => x !== null);
  R.pass = judged.length > 0 && judged.every(Boolean);
  R.counts = { judged: judged.length, passed: judged.filter(Boolean).length, notRun: Object.values(v).filter((x) => x === null).length };
}

function writeMd(R) {
  const yn = (x) => (x === null || x === undefined ? '—' : x ? '✔' : '✘');
  const L = [];
  L.push(`# kbd-flow · G7 solo tastiera — ${R.when}`, '');
  L.push(`Base \`${R.base}\` · viewport ${R.vp} · seed ${R.seed ?? 'casuale'} · partite ${R.matches.join(', ')}${R.fast ? ' · --fast' : ''} · HUD: ${R.build ? (R.build.zonesFn ? 'nuovo (`__VA.hud.zones()`)' : 'senza `zones()` (vecchio)') : '?'} · registro \`?audit\`: ${R.build && R.build.auditRegistry ? 'sì' : 'no'} · \`handlers.pause\`: ${R.build && R.build.handlersPause ? 'sì' : 'no'}`, '');
  L.push(`**Esito: ${R.pass ? 'PASS' : 'FAIL'}** — ${R.counts.passed}/${R.counts.judged} verifiche superate, ${R.counts.notRun} non eseguite.`, '');
  L.push('| Verifica | Esito |', '|---|:---:|');
  for (const [k, x] of Object.entries(R.verdict)) L.push(`| \`${k}\` | ${yn(x)} |`);
  L.push('', '## Sequenze di Tab (§10)', '', '| Stato | Atteso | Reale | Ordine | Anello | Nascosti / canvas |', '|---|---|---|:---:|:---:|:---:|');
  for (const [k, t] of Object.entries(R.tabs)) {
    if (!t) continue;
    L.push(`| ${k} | ${t.expected.join(' → ')} | ${t.actual.join(' → ') || '∅'}${t.interrupted ? ' (interrotta)' : ''} | ${yn(t.match)} | ${t.ringMissing.length ? '✘ ' + t.ringMissing.join(', ') : '✔'} | ${t.hiddenStops.length || t.canvasStops ? '✘ ' + [...t.hiddenStops, ...(t.canvasStops ? ['canvas'] : [])].join(', ') : '✔'} |`);
  }
  L.push('', '## Sonde', '');
  const names = {
    a_spaceHeld: 'a · Spazio tenuto',
    b_keys13Enter: 'b · 1, 3, Invio',
    c_clickClickEnter: 'c · clic, clic, Invio',
    d_enterAfterClick: 'd · Invio dopo un clic',
    e_noAutoFocus: 'e · nessun auto-focus',
    f_pauseBlocks: 'f · la pausa blocca',
    g_teamSheet: 'g · Squadra con S',
  };
  for (const [k, n] of Object.entries(names)) L.push(`- **${n}** ${yn(R.probes[k].pass)} — ${R.probes[k].summary ?? ''}`);
  if (R.swapTabSpace) L.push(`- **swap Tab + Spazio + Invio (partita B)** ${yn(R.swapTabSpace.pass)} — ${R.swapTabSpace.summary}`);
  L.push('', '## Flusso', '');
  for (const f of R.flow) L.push(`- ${f.t} s · ${f.match} · ${f.step} ${yn(f.ok)}${f.note ? ' — ' + f.note : ''}`);
  L.push('', '## Piazzamenti', '', '| Partita | # | Giocatore | Metodo | Slot | Esito | Percorso |', '|---|---:|---|---|---:|:---:|---|');
  for (const p of R.placements) L.push(`| ${p.match} | ${p.k + 1} | P${p.player + 1} | ${p.method}${p.fallback ? ' → cifra' : ''} | ${p.slot + 1} | ${yn(p.ok)} | ${(p.path || []).join(' ')}${p.reason ? ' · ' + p.reason : ''} |`);
  const F = R.focusLog;
  L.push('', '## Focus (registro globale)', '', `- focusin registrati: ${F.total}; sul canvas: ${F.canvas.length}; su elementi nascosti/inert: ${F.hidden.length}; auto-focus nelle fasi di gioco: ${F.autoFocus.length}`);
  for (const x of F.autoFocus.slice(0, 10)) L.push(`  - auto-focus: ${x.token} «${x.text}» (${x.phase}/${x.input}, causa ${x.cause})`);
  for (const x of F.hidden.slice(0, 10)) L.push(`  - nascosto: ${x.token} «${x.text}» (${x.hidden})`);
  if (R.errors.length) L.push('', '## Errori', '', ...R.errors.slice(0, 40).map((x) => `- ${String(x).slice(0, 300)}`));
  fs.writeFileSync(path.join(outDir, 'kbd.md'), L.join('\n') + '\n');
}

/* ══════════════════════════════════════════════════════════════════════════ */
(async () => {
  const R = {
    tool: 'kbd-flow',
    version: 1,
    when: new Date().toISOString(),
    base,
    url: URL_,
    vp: `${VW}x${VH}`,
    seed: SEED,
    matches: MATCHES,
    fast: FAST,
    build: null,
    pass: false,
    counts: null,
    verdict: {},
    tabs: { title: null, place: null, 'place-after-reroll': null, watch: null, swap: null, victory: null, pause: null },
    probes: {
      a_spaceHeld: { pass: null, attempts: [] },
      b_keys13Enter: { pass: null },
      c_clickClickEnter: { pass: null },
      d_enterAfterClick: { pass: null, place: null, next: null, swap: null },
      e_noAutoFocus: { pass: null, instances: [] },
      f_pauseBlocks: { pass: null },
      g_teamSheet: { pass: null, title: null, decision: null, showdown: null, victory: null },
    },
    swapTabSpace: null,
    matchInfo: {},
    flow: [],
    placements: [],
    focusLog: null,
    focusLogParts: [],
    focusLogTail: [],
    errors: [],
  };
  let crashed = false;
  const browser = await chromium.launch({ args: LAUNCH });
  const page = await browser.newPage({ viewport: { width: VW, height: VH }, deviceScaleFactor: 1 });
  await page.addInitScript(installKbdLib);
  page.on('pageerror', (e) => R.errors.push(`pageerror: ${e.message}`));
  try {
    log(`apro ${URL_} @ ${VW}x${VH}`);
    await page.goto(URL_, { waitUntil: 'load', timeout: 180000 });
    await page.waitForFunction(() => window.__GAME && window.__GAME.ready && window.__VA, null, { timeout: 180000 });
    await page.evaluate(() => window.__KBD.hookGame());
    R.build = await page.evaluate(() => {
      const VA = window.__VA;
      const reg = window.__VA_HUD_AUDIT;
      const cv = document.querySelector('#stage canvas, canvas');
      return {
        zonesFn: typeof VA.hud.zones === 'function',
        auditRegistry: !!reg,
        registryKeys: reg ? Object.keys(reg) : null,
        galleryProbe: typeof VA.hud.galleryProbe === 'function',
        handlersPause: !!(VA.hud.handlers && typeof VA.hud.handlers.pause === 'function'),
        teamPanel: !!document.querySelector('.va-team'),
        canvasTabindex: cv ? cv.getAttribute('tabindex') : null,
        backend: String(VA.backend),
      };
    });
    log('build', JSON.stringify(R.build));
    const run = async (id, fn) => {
      try {
        await fn(page, R);
        return true;
      } catch (err) {
        R.errors.push(`${id}: ${err.message}`);
        log(`partita ${id} interrotta: ${err.message}`);
        await page.screenshot({ path: path.join(outDir, `stuck-${id}.png`) }).catch(() => {});
        await recoverToTitle(page, R).catch((e) => R.errors.push(`ripristino: ${e.message}`));
        return false;
      }
    };
    let aOk = false;
    if (MATCHES.includes('A')) aOk = await run('A', matchA);
    if (MATCHES.includes('B')) {
      const st = await status(page);
      if (aOk && st && GAME_PHASES.includes(st.phase) && st.phase !== 'VICTORY') await run('B', matchB);
      else {
        R.errors.push('B: saltata (richiede la Rivincita della partita A)');
        await recoverToTitle(page, R).catch(() => {});
      }
    }
    if (MATCHES.includes('C')) {
      const st = await status(page);
      if (st && st.phase !== 'TITLE') await recoverToTitle(page, R).catch(() => {});
      await run('C', matchC);
    }
  } catch (err) {
    crashed = true;
    R.errors.push(`fatale: ${err.stack || err.message}`);
    await page.screenshot({ path: path.join(outDir, 'crash.png') }).catch(() => {});
  } finally {
    R.focusLogTail = await page.evaluate(() => window.__KBD.log.slice()).catch(() => []);
    const gameErrs = await page.evaluate(() => (window.__GAME ? window.__GAME.errors.slice() : [])).catch(() => []);
    R.errors.push(...gameErrs.map((x) => `console.error: ${String(x).slice(0, 400)}`));
    await browser.close().catch(() => {});
    finalize(R);
    delete R.focusLogParts;
    delete R.focusLogTail;
    fs.writeFileSync(path.join(outDir, 'kbd.json'), JSON.stringify(R, null, 1));
    writeMd(R);
    log(`${R.pass ? 'PASS' : 'FAIL'} — ${R.counts.passed}/${R.counts.judged} verifiche, ${R.counts.notRun} non eseguite → ${path.join(outDir, 'kbd.json')}`);
    process.exit(crashed ? 2 : R.pass ? 0 : 1);
  }
})();
