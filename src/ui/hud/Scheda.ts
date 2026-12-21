import { CATEGORIES, TAG_SYNERGIES } from '../../config/categories';
import type { CharacterEntry } from '../../data/roster';
import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import type { SlotPreview } from '../../game/MatchDirector';
import { teamSynergy } from '../../game/rules';
import { isSynergyTag } from '../../game/synergy';
import type { Team } from '../../game/types';
import { bioSeal, closeBio } from './Bio';
import { flag, h, setText, setVar } from './dom';
import { FIT, fitPending, fitText, prepareText } from './fit';
import { catIcon, icon } from './glyphs';
import { dismiss, flip, isCalm, present, staggerIn } from './motion';
import { CAT_SHORT, CAT_WORDS, RARITY_LOOK, catalogNo, sentence } from './vocab';
import { portraitSrc } from '../../data/portraitPaths';

export type SchedaMode = 'hidden' | 'reveal' | 'place' | 'watch' | 'sending' | 'swap';

export interface SchedaCallbacks {
  onSlotClick: (slot: number) => void;
  onSlotHover: (slot: number | null) => void;
  onReroll: () => void;
  onSwapConfirm: () => void;
  onSwapPass: () => void;
}

/** One key of the console, as the 3D deck needs it (plain strings: the fitted DOM text may be split in lines). */
export interface ConsoleKey {
  free: boolean;
  taken: boolean;
  /** it can be pressed now */
  enabled: boolean;
  hover: boolean;
  /** order of the pick in the final swap (0: not picked) */
  pick: number;
  /** who the opponent fields in this category (name and portrait) */
  vs: string;
  vsFace: string;
  /** synergy: «+8», or the change a swap would bring */
  chip: string;
  neg: boolean;
  /** who occupies the key (name and portrait) */
  who: string;
  face: string;
}

/** The console's state for its 3D twin (`instruments/KeyDeck`). */
export interface ConsoleState {
  mode: SchedaMode;
  /** on screen (not hidden, not stepped aside for the team sheet) */
  shown: boolean;
  seat: PlayerId;
  prompt: string;
  character: { id: string; name: string; short: string; series: string; rarity: string; color: string; thumb: string } | null;
  /** the character being revealed, while the entrance plays */
  reveal: { id: string; name: string; short: string; series: string; line: string; rarity: string; color: string; no: string } | null;
  tags: { text: string; color: string }[];
  keys: ConsoleKey[];
  /** the action keys are offered (the seat is local and choosing) */
  actionsShown: boolean;
  /** final swap: the action keys are «Scambia» and «Salta» */
  swapKeys: boolean;
  reroll: boolean;
  rerolls: number;
  confirm: boolean;
}

interface TileRefs {
  btn: HTMLButtonElement;
  flagEl: HTMLSpanElement;
  val: HTMLSpanElement;
  vs: HTMLSpanElement;
  chip: HTMLSpanElement;
  aura: HTMLSpanElement;
  occ: HTMLSpanElement;
  face: HTMLImageElement;
  who: HTMLSpanElement;
  pick: HTMLSpanElement;
}

/**
 * The Scheda (`.va-dossier`), the console at the bottom of the screen, the one players look at most:
 * - `reveal`: a compact card (rarity pill, name, series, the tagline, «Tocca per saltare»);
 * - `place` / `watch` / `sending`: left the character (portrait, name, rarity pill, OVR seal, ≤ 2 synergy pills),
 *   right one prompt («Dove lo metti?») and 7 category keys (icon, word, value, vs marker, +N synergy, aura,
 *   «Consigliato»), Reroll at the end;
 * - `swap`: «Scambio finale», one line, 7 portrait keys, «Scambia» and «Salta».
 */
export class Scheda {
  readonly el: HTMLDivElement;
  private mode: SchedaMode = 'hidden';
  private readonly swapMotion: Animation[] = [];

  /* reveal card */
  private readonly revealWrap: HTMLDivElement;
  private readonly revPill: HTMLSpanElement;
  private readonly revName: HTMLDivElement;
  private readonly revSeries: HTMLSpanElement;
  private readonly revLine: HTMLDivElement;

  /* decision panel */
  private readonly panelWrap: HTMLDivElement;
  private readonly idWrap: HTMLDivElement;
  private readonly thumbImg: HTMLImageElement;
  private readonly idName: HTMLDivElement;
  private readonly idPill: HTMLSpanElement;
  private readonly idSeal: HTMLButtonElement;
  private idChar: CharacterEntry | null = null;
  private readonly idTags: HTMLDivElement;
  private readonly introWrap: HTMLDivElement;
  private readonly promptText: HTMLSpanElement;
  private readonly promptDots: HTMLSpanElement;
  private readonly rerollBtn: HTMLButtonElement;
  private readonly rerollBadge: HTMLSpanElement;
  private readonly swapConfirmBtn: HTMLButtonElement;
  private readonly swapPassBtn: HTMLButtonElement;
  private readonly keysWrap: HTMLDivElement;
  private readonly tilesWrap: HTMLDivElement;
  private readonly tiles: TileRefs[] = [];

  private suppressed = false;
  private hoveredCol: number | null = null;
  private armedKeyCol: number | null = null;
  private lastCharId: string | null = null;
  private seat: PlayerId = 0;
  private rerolls = 0;
  private consoleState: ConsoleState | null = null;
  private rawTags: { text: string; color: string }[] = [];
  private rawReveal: ConsoleState['reveal'] = null;
  private readonly raw: { vs: string; vsFace: string; chip: string; neg: boolean; who: string; face: string }[] = Array.from({ length: 7 }, () => ({
    vs: '',
    vsFace: '',
    chip: '',
    neg: false,
    who: '',
    face: '',
  }));

  constructor(private readonly cb: SchedaCallbacks) {
    /* ── reveal ── */
    this.revPill = h('span', 'va-rpill');
    this.revName = h('div', 'va-dock__rev-name');
    this.revSeries = h('span', 'va-dock__rev-series');
    this.revLine = h('div', 'va-dock__rev-line');
    this.revealWrap = h(
      'div',
      'va-dock__reveal va-hidden',
      null,
      h('div', 'va-dock__rev-top', null, this.revPill, this.revName, this.revSeries),
      this.revLine,
      h(
        'div',
        'va-dock__rev-skip',
        null,
        h('span', '', { 'data-only': 'touch', text: 'Tocca per saltare' }),
        h('span', '', { 'data-only': 'pointer', text: 'Clicca per saltare' }),
        h('span', '', { 'data-only': 'kbd' }, h('kbd', '', { text: 'Spazio' }), ' per saltare'),
      ),
    );

    /* ── identity (left zone) ── */
    this.thumbImg = h('img', 'va-dock__thumb-img', { alt: '', decoding: 'async' });
    this.idName = h('div', 'va-dock__name');
    this.idPill = h('span', 'va-rpill');
    // the seal no longer only says «sealed»: it opens the character's file (mini description)
    this.idSeal = bioSeal('va-seal va-num is-sealed', () => this.idChar);
    this.idSeal.textContent = '?';
    this.idSeal.title = 'Fascicolo del personaggio (statistiche sigillate fino allo scontro)';
    this.idTags = h('div', 'va-dock__tags');
    this.idWrap = h(
      'div',
      'va-dock__id',
      null,
      h('div', 'va-dock__thumb', { 'aria-hidden': 'true' }, this.thumbImg),
      h('div', 'va-dock__idtext', null, this.idName, h('div', 'va-dock__meta', null, this.idPill, this.idSeal), this.idTags),
    );
    this.introWrap = h('div', 'va-dock__intro va-hidden', null, h('div', 'va-dock__headline', { text: 'Scambio finale' }));

    /* ── prompt ── */
    this.promptText = h('span', 'va-dock__prompt-text');
    this.promptDots = h('span', 'va-dots', null, h('i'), h('i'), h('i'));
    const prompt = h('div', 'va-dock__prompt', { 'aria-live': 'off' }, this.promptText, this.promptDots);

    /* ── action keys ── */
    this.rerollBadge = h('span', 'va-badge va-num', { text: '×1' });
    this.rerollBtn = h(
      'button',
      'va-key va-key--tall va-dock__reroll',
      { type: 'button', 'data-reroll': '', 'aria-label': 'Cambia personaggio' },
      icon('reroll', 'va-ico va-key__ico'),
      h('span', 'va-key__label', { text: 'Cambia' }),
      this.rerollBadge,
      h('kbd', '', { text: 'R' }),
    );
    this.rerollBtn.addEventListener('click', () => {
      this.rerollBtn.blur();
      this.cb.onReroll();
    });
    this.swapConfirmBtn = h(
      'button',
      'va-key va-key--brass',
      { type: 'button', 'data-confirm': '', disabled: true },
      icon('swap'),
      h('span', '', { text: 'Scambia' }),
      h('kbd', '', { text: 'Invio' }),
    );
    this.swapConfirmBtn.addEventListener('click', () => {
      this.swapConfirmBtn.blur();
      this.cb.onSwapConfirm();
    });
    this.swapPassBtn = h('button', 'va-key', { type: 'button', 'data-pass': '' }, h('span', '', { text: 'Salta' }), h('kbd', '', { text: 'P' }));
    this.swapPassBtn.addEventListener('click', () => {
      this.swapPassBtn.blur();
      this.cb.onSwapPass();
    });
    this.keysWrap = h('div', 'va-dock__keys', null, this.rerollBtn, this.swapConfirmBtn, this.swapPassBtn);

    /* ── the 7 category keys ── */
    this.tilesWrap = h('div', 'va-tiles', { role: 'group', 'aria-label': 'Categorie' });
    for (let i = 0; i < 7; i++) this.tilesWrap.appendChild(this.buildTile(i));

    this.panelWrap = h(
      'div',
      'va-dock__panel va-hidden',
      null,
      this.idWrap,
      this.introWrap,
      h('div', 'va-dock__main', null, prompt, h('div', 'va-dock__row', null, this.tilesWrap, this.keysWrap)),
    );

    this.el = h(
      'div',
      'va-dossier va-dock va-plaque va-hidden',
      { 'aria-hidden': 'true', 'data-interactive': '' },
      this.revealWrap,
      this.panelWrap,
    );
    this.el.inert = true;
  }

  private buildTile(i: number): HTMLElement {
    const cat = CATEGORIES[i]!;
    const flagEl = h('span', 'va-tile__flag va-hidden', { text: 'Consigliato' });
    const val = h('span', 'va-tile__val va-num', { text: '0' });
    const vs = h('span', 'va-tile__vs va-num');
    const chip = h('span', 'va-tile__chip va-num va-hidden');
    const aura = h('span', 'va-tile__aura va-num va-hidden');
    const face = h('img', 'va-tile__face', { alt: '', decoding: 'async' });
    const who = h('span', 'va-tile__who');
    const occ = h('span', 'va-tile__occ va-hidden', null, face, who);
    const pick = h('span', 'va-tile__pick va-num va-hidden');
    const btn = h(
      'button',
      'va-tile va-stat',
      { type: 'button', 'data-col': i, style: `--i:${i}`, title: `${CAT_WORDS[i]}: ${cat.blurb}` },
      flagEl,
      pick,
      h('span', 'va-tile__head', null,
        h('kbd', 'va-tile__kbd', { text: String(i + 1) }),
        catIcon(i, 'va-ico va-tile__ico'),
        h('span', 'va-tile__word', { text: CAT_WORDS[i]! }),
        h('span', 'va-tile__code', { text: CAT_SHORT[i]! }),
      ),
      occ,
      val,
      h('span', 'va-tile__foot', null, vs, chip, aura),
    );

    btn.addEventListener('pointerenter', () => {
      if (btn.disabled) return;
      this.setHoverCol(i);
      this.cb.onSlotHover(i);
    });
    btn.addEventListener('pointerleave', () => {
      if (this.hoveredCol === i) this.setHoverCol(null);
      this.cb.onSlotHover(null);
    });
    btn.addEventListener('focus', () => {
      if (btn.disabled) return;
      this.setHoverCol(i);
      this.cb.onSlotHover(i);
    });
    btn.addEventListener('blur', () => {
      if (this.hoveredCol === i) this.setHoverCol(null);
      this.cb.onSlotHover(null);
    });
    btn.addEventListener('click', (ev) => {
      if (btn.disabled) return;
      if (ev.detail > 0) btn.blur();
      this.cb.onSlotClick(i);
    });
    btn.addEventListener('keydown', (ev) => {
      if (ev.key === 'ArrowRight' || ev.key === 'ArrowLeft') {
        ev.preventDefault();
        this.focusRelative(i, ev.key === 'ArrowRight' ? 1 : -1);
        return;
      }
      if (ev.key === ' ' || ev.key === 'Enter') {
        ev.preventDefault();
        if (!ev.repeat) this.armedKeyCol = i;
      }
    });
    btn.addEventListener('keyup', (ev) => {
      if (ev.key === ' ' || ev.key === 'Enter') {
        ev.preventDefault();
        if (this.armedKeyCol === i && !btn.disabled) {
          this.armedKeyCol = null;
          this.cb.onSlotClick(i);
        }
      }
    });

    this.tiles.push({ btn, flagEl, val, vs, chip, aura, occ, face, who, pick });
    return btn;
  }

  get currentMode(): SchedaMode {
    return this.mode;
  }

  showingDraft(c: CharacterEntry, p: PlayerId, mode: 'place' | 'watch'): boolean {
    return this.idChar === c && this.seat === p && this.mode === mode;
  }

  /** The key of category `i` (the tether to its slot starts here). */
  tileEl(i: number): HTMLElement | null {
    return this.tiles[i]?.btn ?? null;
  }

  /** The controls the 3D deck lays over its caps. */
  get controls(): { keys: HTMLElement[]; reroll: HTMLElement; confirm: HTMLElement; pass: HTMLElement } {
    return { keys: this.tiles.map((t) => t.btn), reroll: this.rerollBtn, confirm: this.swapConfirmBtn, pass: this.swapPassBtn };
  }

  /** Who the console is about (its file opens from the seal). */
  get current(): CharacterEntry | null {
    return this.idChar;
  }

  /** Shared until a console action changes it. Animating its 3D twin does not change the controls. */
  snapshot(): ConsoleState {
    if (this.consoleState) return this.consoleState;
    const c = this.idChar;
    const look = c ? RARITY_LOOK[c.rarity] : null;
    const swap = this.mode === 'swap';
    this.consoleState = {
      mode: this.mode,
      shown: this.mode !== 'hidden' && !this.suppressed,
      seat: this.seat,
      prompt: this.promptText.textContent ?? '',
      character: c && look ? { id: c.id, name: c.name, short: c.short ?? c.name, series: c.series, rarity: look.label, color: look.color, thumb: portraitSrc(c) } : null,
      reveal: this.mode === 'reveal' ? this.rawReveal : null,
      tags: this.rawTags,
      keys: this.tiles.map((t, i) => {
        const r = this.raw[i]!;
        const picked = t.btn.classList.contains('is-picked');
        return {
          free: t.btn.classList.contains('is-free'),
          taken: t.btn.classList.contains('is-taken'),
          enabled: !t.btn.disabled,
          hover: t.btn.classList.contains('is-hover'),
          pick: picked ? Number(t.pick.textContent) || 1 : 0,
          vs: r.vs,
          vsFace: r.vsFace,
          chip: r.chip,
          neg: r.neg,
          who: r.who,
          face: r.face,
        };
      }),
      actionsShown: !this.keysWrap.classList.contains('va-hidden'),
      swapKeys: swap,
      reroll: !this.rerollBtn.disabled,
      rerolls: this.rerolls,
      confirm: !this.swapConfirmBtn.disabled,
    };
    return this.consoleState;
  }

  private focusRelative(from: number, dir: 1 | -1): void {
    for (let step = 1; step <= 7; step++) {
      const idx = (from + dir * step + 7) % 7;
      const b = this.tiles[idx]!.btn;
      if (!b.disabled) {
        this.tiles.forEach((t, k) => (t.btn.tabIndex = k === idx ? 0 : -1));
        b.focus({ preventScroll: true });
        return;
      }
    }
  }

  setHoverCol(col: number | null): void {
    if (this.hoveredCol === col) return;
    this.consoleState = null;
    this.hoveredCol = col;
    for (let i = 0; i < 7; i++) flag(this.tiles[i]!.btn, 'is-hover', i === col);
  }

  hide(animated = false): void {
    this.stopSwapMotion();
    this.consoleState = null;
    this.mode = 'hidden';
    this.suppressed = false;
    this.hoveredCol = null;
    this.armedKeyCol = null;
    this.lastCharId = null;
    this.idChar = null;
    closeBio();
    this.el.dataset.mode = 'hidden';
    this.el.dataset.stage = 'out';
    void dismiss(this.el, 'dock-up', { immediate: !animated, duration: 180 });
  }

  /** Step aside while the team sheet is open. */
  setSuppressed(on: boolean): void {
    if (this.suppressed === on) return;
    this.consoleState = null;
    this.suppressed = on;
    if (this.mode === 'hidden') return;
    if (on) void dismiss(this.el, 'dock-up', { duration: 160 });
    else present(this.el, 'dock-up', { duration: 300 });
  }

  private setPrompt(text: string, waiting: boolean): void {
    setText(this.promptText, text);
    flag(this.promptDots, 'va-hidden', !waiting);
  }

  private presentDock(fresh: boolean): void {
    this.el.dataset.stage = 'in';
    if (this.suppressed) return;
    present(this.el, 'dock-up', { duration: 380 });
    if (fresh && !this.onDeck()) staggerIn(this.tiles.map((t) => t.btn), { y: 14, duration: 300, step: 30, delay: 40 });
  }

  /** KeyDeck projects and animates each button itself. The flat panel has zero size in this mode. */
  private onDeck(): boolean {
    return !!this.el.closest('.va-hud[data-instruments="1"]');
  }

  /** The reveal card shown during the entrance. */
  showReveal(c: CharacterEntry, p: PlayerId, cineTitle: string | null): void {
    this.consoleState = null;
    this.mode = 'reveal';
    this.seat = p;
    this.hoveredCol = null;
    this.armedKeyCol = null;
    this.lastCharId = c.id;
    const look = RARITY_LOOK[c.rarity];
    this.rawReveal = {
      id: c.id,
      name: c.name,
      short: c.short ?? c.name,
      series: c.series,
      line: cineTitle ? `${sentence(cineTitle)} · ${c.tagline}` : c.tagline,
      rarity: look.label,
      color: look.color,
      no: catalogNo(c.id),
    };
    setVar(this.el, '--rc', look.color);
    setVar(this.el, '--pc', PLAYER_COLORS[p]);
    this.el.dataset.mode = 'reveal';
    this.el.dataset.rarity = c.rarity;
    this.el.dataset.code = this.rawReveal.no;

    setText(this.revPill, look.label);
    setText(this.revSeries, c.series);
    setText(this.revLine, this.rawReveal.line);
    flag(this.revealWrap, 'va-hidden', false);
    flag(this.panelWrap, 'va-hidden', true);
    // Decode the decision panel's portrait during the entrance. The deck reuses the same URL.
    // Skipping or replacing a reveal can cancel decode; presenting a card never waits for it.
    const thumb = portraitSrc(c);
    if (this.thumbImg.getAttribute('src') !== thumb) {
      this.thumbImg.setAttribute('src', thumb);
      void this.thumbImg.decode?.().catch(() => undefined);
    }
    const spec = { ...FIT.display, short: c.short };
    if (this.onDeck()) prepareText(this.revName, c.name, spec, true);
    else fitText(this.revName, c.name, spec);

    this.el.dataset.stage = 'in';
    if (!this.suppressed) present(this.el, 'dock-up', { duration: 360 });
  }

  /** The decision dock (or the same dock, read-only, while the other seat decides). */
  showDraft(
    c: CharacterEntry,
    p: PlayerId,
    previews: (SlotPreview | null)[],
    gs: GameState,
    mode: 'place' | 'watch' | 'sending',
    _showTip: boolean,
  ): void {
    this.consoleState = null;
    const prevMode = this.mode;
    const fresh = prevMode === 'hidden' || prevMode === 'reveal' || prevMode === 'swap' || this.lastCharId !== c.id;
    this.mode = mode;
    this.seat = p;
    this.lastCharId = c.id;
    this.hoveredCol = null;
    this.armedKeyCol = null;
    const look = RARITY_LOOK[c.rarity];
    const pl = gs.player(p);
    this.rerolls = pl.rerolls;
    const opp = gs.opponent(p);
    const interactive = mode === 'place';
    // On the 3D deck only the projected copies of these labels participate in layout.
    const onDeck = this.onDeck();

    setVar(this.el, '--rc', look.color);
    setVar(this.el, '--pc', PLAYER_COLORS[p]);
    this.el.dataset.mode = mode;
    this.el.dataset.rarity = c.rarity;
    this.el.dataset.code = catalogNo(c.id);

    /* identity */
    flag(this.idWrap, 'va-hidden', false);
    flag(this.introWrap, 'va-hidden', true);
    const thumb = portraitSrc(c);
    if (this.thumbImg.getAttribute('src') !== thumb) this.thumbImg.setAttribute('src', thumb);
    prepareText(this.idName, c.name, { ...FIT.heading, short: c.short }, onDeck);
    setText(this.idPill, look.label);
    if (this.idChar?.id !== c.id) closeBio();
    this.idChar = c;
    this.idSeal.setAttribute('aria-label', `Fascicolo di ${c.name}`);

    const teamCards = pl.team.filter((x): x is CharacterEntry => !!x);
    const pills: HTMLElement[] = [];
    if (teamCards.some((x) => x.series === c.series)) {
      pills.push(h('span', 'va-tag is-on', { title: 'Stessa serie in squadra' }, icon('link'), h('span', '', { text: c.series })));
    }
    for (const tag of c.tags.filter(isSynergyTag)) {
      if (pills.length >= 2) break;
      const def = TAG_SYNERGIES[tag];
      if (!teamCards.some((x) => x.tags.includes(tag))) continue;
      pills.push(h('span', 'va-tag is-on', { style: `--sc:${def.color}`, title: def.blurb }, icon('link'), h('span', '', { text: sentence(def.label) })));
    }
    this.idTags.replaceChildren(...pills);
    this.rawTags = pills.map((pill) => ({ text: pill.lastElementChild?.textContent ?? '', color: pill.style.getPropertyValue('--sc') || '#C9A86A' }));
    flag(this.idTags, 'va-hidden', pills.length === 0);
    for (const pill of pills) {
      const label = pill.lastElementChild as HTMLElement;
      prepareText(label, label.textContent ?? '', FIT.cell, onDeck);
    }

    /* prompt */
    if (mode === 'place') this.setPrompt('Dove lo metti?', false);
    else if (mode === 'sending') this.setPrompt('Invio della mossa', true);
    else this.setPrompt(pl.isCpu ? `${pl.name} sta scegliendo` : `In attesa di ${pl.name}`, true);

    /* keys */
    flag(this.rerollBtn, 'va-hidden', !interactive);
    this.rerollBtn.disabled = !(interactive && gs.canReroll(p));
    setText(this.rerollBadge, `×${Math.max(0, pl.rerolls)}`);
    flag(this.swapConfirmBtn, 'va-hidden', true);
    flag(this.swapPassBtn, 'va-hidden', true);
    flag(this.keysWrap, 'va-hidden', !interactive);

    /* values: sealed until the showdown; a free key shows only who the opponent fields there and the synergy */
    let firstFree = -1;
    for (let i = 0; i < 7; i++) {
      const t = this.tiles[i]!;
      const taken = pl.team[i];
      const isFree = !taken;
      if (isFree && interactive && firstFree < 0) firstFree = i;

      t.btn.disabled = !(interactive && isFree);
      t.btn.tabIndex = interactive && isFree && i === firstFree ? 0 : -1;
      flag(t.btn, 'is-free', isFree);
      flag(t.btn, 'is-taken', !isFree);
      flag(t.btn, 'is-hover', false);
      flag(t.btn, 'is-picked', false);
      flag(t.btn, 'is-best', false);
      flag(t.flagEl, 'va-hidden', true);
      flag(t.pick, 'va-hidden', true);

      if (isFree) {
        setText(t.val, '?');
        flag(t.val, 'is-sealed', true);
        flag(t.val, 'va-hidden', false);
        flag(t.occ, 'va-hidden', true);
        const line = previews[i]?.line;
        const syn = line?.synergy ?? 0;
        setText(t.chip, `+${syn}`);
        t.chip.title = `Sinergia +${syn}`;
        flag(t.chip, 'va-hidden', syn <= 0);
        flag(t.aura, 'va-hidden', true);
        const rival = opp.team[i] ?? null;
        this.renderVs(t.vs, rival, onDeck);
        this.raw[i] = { vs: rival ? (rival.short ?? rival.name) : '', vsFace: rival ? portraitSrc(rival) : '', chip: syn > 0 ? `+${syn}` : '', neg: false, who: '', face: '' };
        t.btn.setAttribute('aria-label', `${CAT_WORDS[i]}${rival ? `, contro ${rival.name}` : ''}${syn > 0 ? `, sinergia più ${syn}` : ''}`);
      } else {
        flag(t.val, 'va-hidden', true);
        flag(t.chip, 'va-hidden', true);
        flag(t.aura, 'va-hidden', true);
        t.vs.replaceChildren();
        flag(t.vs, 'va-hidden', true);
        flag(t.occ, 'va-hidden', false);
        if (t.face.getAttribute('src') !== portraitSrc(taken)) t.face.setAttribute('src', portraitSrc(taken));
        prepareText(t.who, taken.short ?? taken.name, FIT.cell, onDeck);
        this.raw[i] = { vs: '', vsFace: '', chip: '', neg: false, who: taken.short ?? taken.name, face: portraitSrc(taken) };
        t.btn.setAttribute('aria-label', `${CAT_WORDS[i]}: occupato da ${taken.name}`);
      }
    }

    const morphFromReveal = prevMode === 'reveal' && !this.el.classList.contains('va-hidden') && !this.suppressed;
    if (morphFromReveal && !onDeck) {
      flip(
        this.el,
        () => {
          flag(this.revealWrap, 'va-hidden', true);
          flag(this.panelWrap, 'va-hidden', false);
          fitPending(this.el);
        },
        { duration: 320, scale: true },
      );
      // Skipping an entrance can leave its fade running. Settle it once the FLIP has measured both panels.
      this.presentDock(false);
      staggerIn(this.tiles.map((t) => t.btn), { y: 16, duration: 320, step: 30, delay: 60 });
    } else {
      flag(this.revealWrap, 'va-hidden', true);
      flag(this.panelWrap, 'va-hidden', false);
      if (!onDeck) fitPending(this.el);
      this.presentDock(fresh);
    }
  }

  /** Final swap: pick two of your seven. */
  showSwap(p: PlayerId, picks: number[], gs: GameState, who: 'human' | 'cpu' | 'remote'): void {
    this.stopSwapMotion();
    const fresh = this.mode !== 'swap' || this.el.classList.contains('va-hidden');
    this.mode = 'swap';
    this.seat = p;
    this.rawTags = [];
    this.lastCharId = null;
    this.idChar = null;
    closeBio();
    this.hoveredCol = null;
    this.armedKeyCol = null;
    const pl = gs.player(p);
    const interactive = who === 'human';

    setVar(this.el, '--rc', '#A68B5B');
    setVar(this.el, '--pc', PLAYER_COLORS[p]);
    this.el.dataset.mode = 'swap';
    delete this.el.dataset.rarity;
    delete this.el.dataset.code;
    flag(this.idWrap, 'va-hidden', true);
    flag(this.introWrap, 'va-hidden', false);

    if (interactive) this.setPrompt(this.swapLine(picks.length), false);
    else this.setPrompt(who === 'cpu' ? `${pl.name} valuta lo scambio` : `In attesa di ${pl.name}`, true);

    flag(this.rerollBtn, 'va-hidden', true);
    flag(this.swapConfirmBtn, 'va-hidden', !interactive);
    flag(this.swapPassBtn, 'va-hidden', !interactive);
    this.swapConfirmBtn.disabled = picks.length !== 2;
    this.swapPassBtn.disabled = !interactive;
    flag(this.keysWrap, 'va-hidden', !interactive);

    this.updateSwapTiles(p, picks, gs, interactive);
    flag(this.revealWrap, 'va-hidden', true);
    flag(this.panelWrap, 'va-hidden', false);
    fitPending(this.el);
    this.presentDock(fresh);
  }

  private swapLine(n: number): string {
    return n === 0
      ? 'Tocca due personaggi della tua squadra per scambiarli'
      : n === 1
        ? 'Ora tocca il secondo'
        : 'Pronto: conferma lo scambio';
  }

  updateSwapPicks(p: PlayerId, picks: number[], gs: GameState): void {
    if (this.mode !== 'swap') return;
    this.swapConfirmBtn.disabled = picks.length !== 2;
    this.setPrompt(this.swapLine(picks.length), false);
    this.updateSwapTiles(p, picks, gs, true);
    fitPending(this.el);
  }

  private stopSwapMotion(): void {
    for (const clip of this.swapMotion) clip.cancel();
    this.swapMotion.length = 0;
  }

  /** Show the committed pair until the next seat takes over. The 3D key
   * transforms belong to Pin, so only the flat dock translates its buttons. */
  commitSwap(p: PlayerId, a: number, b: number, gs: GameState): void {
    if (this.mode !== 'swap' || this.seat !== p) return;
    this.stopSwapMotion();
    this.swapConfirmBtn.disabled = this.swapPassBtn.disabled = true;
    this.setPrompt('Scambio completato', false);
    const ta = this.tiles[a]?.btn;
    const tb = this.tiles[b]?.btn;
    this.updateSwapTiles(p, [], gs, false);
    fitPending(this.el);
    if (this.onDeck() || !ta || !tb || isCalm() || !ta.animate) return;
    const from = ta.getBoundingClientRect();
    const to = tb.getBoundingClientRect();
    const dx = to.left - from.left;
    const dy = to.top - from.top;
    const ease = 'cubic-bezier(0.2, 0.9, 0.25, 1.06)';
    for (const [button, sign] of [[ta, 1], [tb, -1]] as const) {
      this.swapMotion.push(button.animate([
        { transform: `translate(${sign * dx}px, ${sign * dy}px)` },
        { transform: 'translate(0, -10px)', offset: 0.6 },
        { transform: 'translate(0, 0)' },
      ], { duration: 420, easing: ease }));
    }
  }

  private updateSwapTiles(p: PlayerId, picks: number[], gs: GameState, interactive: boolean): void {
    this.consoleState = null;
    const team = gs.player(p).team;
    const preview: Team = team.slice();
    const pair = picks.length === 2;
    if (pair) [preview[picks[0]!], preview[picks[1]!]] = [preview[picks[1]!]!, preview[picks[0]!]!];
    const synNow = gs.synergy(p);
    const synNext = pair ? teamSynergy(preview, gs.modifier) : null;

    for (let i = 0; i < 7; i++) {
      const t = this.tiles[i]!;
      const now = team[i]!;
      const next = preview[i]!;
      const order = picks.indexOf(i);
      const picked = order >= 0;
      const shown = pair ? next : now;

      t.btn.disabled = !interactive;
      t.btn.tabIndex = interactive && i === 0 ? 0 : -1;
      flag(t.btn, 'is-free', interactive);
      flag(t.btn, 'is-taken', false);
      flag(t.btn, 'is-hover', i === this.hoveredCol);
      flag(t.btn, 'is-picked', picked);
      flag(t.btn, 'is-best', false);
      flag(t.flagEl, 'va-hidden', true);
      flag(t.pick, 'va-hidden', !picked);
      if (picked) setText(t.pick, String(order + 1));

      flag(t.occ, 'va-hidden', false);
      if (t.face.getAttribute('src') !== portraitSrc(shown)) t.face.setAttribute('src', portraitSrc(shown));
      prepareText(t.who, shown.short ?? shown.name, FIT.cell);
      setText(t.val, '?');
      flag(t.val, 'is-sealed', true);
      flag(t.val, 'va-hidden', false);
      flag(t.aura, 'va-hidden', true);
      const rival = gs.opponent(p).team[i] ?? null;
      this.renderVs(t.vs, rival);
      // only the synergy is public: what the swap would do to this key's bonus
      const diff = synNext ? (synNext.perSlot[i] ?? 0) - (synNow.perSlot[i] ?? 0) : 0;
      flag(t.chip, 'va-hidden', !pair || diff === 0);
      flag(t.chip, 'is-neg', diff < 0);
      setText(t.chip, `${diff > 0 ? '+' : ''}${diff}`);
      t.chip.title = 'Sinergia dopo lo scambio';
      this.raw[i] = {
        vs: rival ? (rival.short ?? rival.name) : '',
        vsFace: rival ? portraitSrc(rival) : '',
        chip: !pair || diff === 0 ? '' : `${diff > 0 ? '+' : ''}${diff}`,
        neg: diff < 0,
        who: shown.short ?? shown.name,
        face: portraitSrc(shown),
      };
      t.btn.setAttribute('aria-label', `${CAT_WORDS[i]}: ${shown.name}${rival ? `, contro ${rival.name}` : ''}${picked ? ', scelto' : ''}`);
    }
  }

  /** «vs <name>»: who the opponent already fields in this category (names only: the values are sealed). */
  private renderVs(el: HTMLElement, rival: CharacterEntry | null, onDeck = false): void {
    if (!rival) {
      el.replaceChildren();
      flag(el, 'va-hidden', true);
      return;
    }
    el.className = 'va-tile__vs is-rival';
    el.title = `L’avversario qui schiera ${rival.name}`;
    flag(el, 'va-hidden', false);
    prepareText(el, `vs ${rival.short ?? rival.name}`, FIT.cell, onDeck);
  }

}
