import { CAPTAIN_SLOT, CATEGORIES, TAG_SYNERGIES } from '../../config/categories';
import { RARITY } from '../../config/rarity';
import { bestStat, type CharacterEntry } from '../../data/roster';
import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import type { SlotPreview } from '../../game/MatchDirector';
import { statLine, teamSynergy } from '../../game/rules';
import { isSynergyTag } from '../../game/synergy';
import type { Team } from '../../game/types';
import { flag, h, setText, setVar } from './dom';
import { deltaTri, playerGlyph, rerollIcon } from './glyphs';
import { dismiss, flip, isCalm, present, staggerIn } from './motion';

const CAT_WORDS = ['POTENZA', 'VELOCITÀ', 'ABILITÀ', 'RESISTENZA', 'INTELLIGENZA', 'MAESTRIA', 'CAPITANO'] as const;

export type SchedaMode = 'hidden' | 'reveal' | 'place' | 'watch' | 'sending' | 'swap';

export interface SchedaCallbacks {
  onSlotClick: (slot: number) => void;
  onSlotHover: (slot: number | null) => void;
  onReroll: () => void;
  onSwapConfirm: () => void;
  onSwapPass: () => void;
}

interface StatColRefs {
  btn: HTMLButtonElement;
  keyEl: HTMLSpanElement;
  codeEl: HTMLSpanElement;
  bestEl: HTMLSpanElement;
  pickEl: HTMLSpanElement;
  wordEl: HTMLSpanElement;
  numEl: HTMLSpanElement;
  bonusEl: HTMLSpanElement;
  barWrap: HTMLSpanElement;
  barBase: HTMLSpanElement;
  barBonus: HTMLSpanElement;
  whoEl: HTMLSpanElement;
  vsEl: HTMLSpanElement;
}

/**
 * Persistent Decision Scheda (`.va-dossier`):
 * - `reveal` mode: single-line sculptural footer leaving the 3D entrance & pedestal unobstructed
 * - `place` / `watch` / `sending` mode: framed Specimen Portrait + identity header + 7 interactive
 *   chamfered columns with graduated ruler meters, best-stat Kintsugi crown, and live opponent `vs`
 * - `swap` mode: interactive 2-slot exchange preview (`107 -> 114`) + WAAPI FLIP column swap
 */
export class Scheda {
  readonly el: HTMLDivElement;
  private mode: SchedaMode = 'hidden';

  /* ── Reveal bar subtree ── */
  private readonly revealWrap: HTMLDivElement;
  private readonly revGrade: HTMLSpanElement;
  private readonly revName: HTMLSpanElement;
  private readonly revMeta: HTMLSpanElement;
  private readonly revTagline: HTMLSpanElement;
  private readonly revHint: HTMLSpanElement;

  /* ── Full decision/swap panel subtree ── */
  private readonly panelWrap: HTMLDivElement;
  private readonly thumbWrap: HTMLDivElement;
  private readonly thumbImg: HTMLImageElement;
  private readonly idGrade: HTMLSpanElement;
  private readonly idName: HTMLSpanElement;
  private readonly idSeries: HTMLSpanElement;
  private readonly idOvr: HTMLSpanElement;
  private readonly idTags: HTMLDivElement;
  private readonly statusWrap: HTMLDivElement;
  private readonly statusGlyph: HTMLSpanElement;
  private readonly statusText: HTMLSpanElement;
  private readonly tipEl: HTMLSpanElement;
  private readonly actionsWrap: HTMLDivElement;
  private readonly rerollBtn: HTMLButtonElement;
  private readonly rerollLabel: HTMLSpanElement;
  private readonly swapConfirmBtn: HTMLButtonElement;
  private readonly swapPassBtn: HTMLButtonElement;
  private readonly statsGrid: HTMLDivElement;
  private readonly cols: StatColRefs[] = [];

  private suppressed = false;
  private hoveredCol: number | null = null;
  private armedKeyCol: number | null = null;
  private currentPicks: number[] = [];
  private lastCharId: string | null = null;

  constructor(private readonly cb: SchedaCallbacks) {
    /* Reveal compact bar */
    this.revGrade = h('span', 'va-dossier__badge');
    this.revName = h('span', 'va-dossier__rev-name');
    this.revMeta = h('span', 'va-dossier__rev-meta va-num');
    this.revTagline = h('span', 'va-dossier__rev-tag');
    this.revHint = h('span', 'va-dossier__rev-hint', { text: 'Spazio · Salta' });
    this.revealWrap = h(
      'div',
      'va-dossier__reveal va-hidden',
      null,
      h('div', 'va-dossier__rev-left', null, this.revGrade, this.revName, this.revMeta, this.revTagline),
      this.revHint,
    );

    /* Full Decision Header with framed Specimen Portrait */
    this.thumbImg = h('img', 'va-dossier__thumb-img', { alt: '', decoding: 'async' });
    this.thumbWrap = h('div', 'va-dossier__thumb va-hidden', { 'aria-hidden': 'true' }, this.thumbImg);

    this.idGrade = h('span', 'va-dossier__badge');
    this.idName = h('div', 'va-dossier__name');
    this.idSeries = h('span', 'va-dossier__series');
    this.idOvr = h('span', 'va-dossier__ovr va-num');
    this.idTags = h('div', 'va-dossier__tags');
    const idMeta = h(
      'div',
      'va-dossier__id-col',
      null,
      h('div', 'va-dossier__eyebrow', null, this.idGrade, this.idOvr, this.idSeries),
      h('div', 'va-dossier__id-main', null, this.idName, this.idTags),
    );
    const idBlock = h('div', 'va-dossier__id', null, this.thumbWrap, idMeta);

    this.statusGlyph = h('span', 'va-dossier__status-glyph');
    this.statusText = h('span', 'va-dossier__status-text');
    this.statusWrap = h('div', 'va-dossier__status', null, this.statusGlyph, this.statusText);
    this.tipEl = h('span', 'va-dossier__tip va-hidden');

    this.rerollLabel = h('span', '', { text: 'Cambia' });
    this.rerollBtn = h(
      'button',
      'va-btn va-btn--reroll',
      { type: 'button', 'data-reroll': '' },
      rerollIcon('va-glyph'),
      this.rerollLabel,
      h('kbd', '', { text: 'R' }),
    );
    this.rerollBtn.addEventListener('click', () => {
      this.rerollBtn.blur();
      this.cb.onReroll();
    });

    this.swapConfirmBtn = h(
      'button',
      'va-btn va-btn--primary',
      { type: 'button', 'data-confirm': '', disabled: true },
      h('span', '', { text: 'Scambia' }),
      h('kbd', '', { text: 'Invio' }),
    );
    this.swapConfirmBtn.addEventListener('click', () => {
      this.swapConfirmBtn.blur();
      this.cb.onSwapConfirm();
    });

    this.swapPassBtn = h(
      'button',
      'va-btn',
      { type: 'button', 'data-pass': '' },
      h('span', '', { text: 'Passa' }),
      h('kbd', '', { text: 'P' }),
    );
    this.swapPassBtn.addEventListener('click', () => {
      this.swapPassBtn.blur();
      this.cb.onSwapPass();
    });

    this.actionsWrap = h(
      'div',
      'va-dossier__actions',
      null,
      this.rerollBtn,
      this.swapConfirmBtn,
      this.swapPassBtn,
    );

    const rightControls = h(
      'div',
      'va-dossier__ctrl',
      null,
      h('div', 'va-dossier__state', null, this.statusWrap, this.tipEl),
      this.actionsWrap,
    );

    const head = h('div', 'va-dossier__head', null, idBlock, rightControls);

    /* 7 Persistent Stat Columns */
    this.statsGrid = h('div', 'va-stats');
    for (let i = 0; i < 7; i++) {
      const cat = CATEGORIES[i]!;
      const keyEl = h('span', 'va-stat__key va-num', { text: String(i + 1) });
      const codeEl = h('span', 'va-stat__code', { text: cat.code });
      const bestEl = h('span', 'va-stat__best va-hidden', { text: 'TOP' });
      const pickEl = h('span', 'va-stat__pick va-num va-hidden');
      const top = h('span', 'va-stat__top', null, keyEl, bestEl, codeEl, pickEl);

      const wordEl = h('span', 'va-stat__word', { text: CAT_WORDS[i]! });
      const numEl = h('span', 'va-stat__val va-num', { text: '0' });
      const bonusEl = h('span', 'va-stat__bonus va-num va-hidden');
      const mid = h('span', 'va-stat__mid', null, numEl, bonusEl);

      const barBase = h('i', 'va-stat__bar-base');
      const barBonus = h('i', 'va-stat__bar-bonus');
      const barWrap = h('span', 'va-stat__bar', null, barBase, barBonus);

      const whoEl = h('span', 'va-stat__who');
      const vsEl = h('span', 'va-stat__vs va-num');

      const btn = h(
        'button',
        'va-stat',
        {
          type: 'button',
          'data-col': i,
          style: `--i:${i}`,
          title: `${cat.label}: ${cat.blurb}`,
        },
        top,
        wordEl,
        mid,
        barWrap,
        whoEl,
        vsEl,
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
          const dir = ev.key === 'ArrowRight' ? 1 : -1;
          this.focusRelative(i, dir);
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

      this.cols.push({ btn, keyEl, codeEl, bestEl, pickEl, wordEl, numEl, bonusEl, barWrap, barBase, barBonus, whoEl, vsEl });
      this.statsGrid.appendChild(btn);
    }

    this.panelWrap = h('div', 'va-dossier__panel va-hidden', null, head, this.statsGrid);
    this.el = h(
      'div',
      'va-dossier va-hidden',
      { 'aria-hidden': 'true', 'data-interactive': '' },
      this.revealWrap,
      this.panelWrap,
    );
    this.el.inert = true;
  }

  get currentMode(): SchedaMode {
    return this.mode;
  }

  private focusRelative(from: number, dir: 1 | -1): void {
    for (let step = 1; step <= 7; step++) {
      const idx = (from + dir * step + 7) % 7;
      const b = this.cols[idx]!.btn;
      if (!b.disabled) {
        this.cols.forEach((c, k) => (c.btn.tabIndex = k === idx ? 0 : -1));
        b.focus({ preventScroll: true });
        return;
      }
    }
  }

  setHoverCol(col: number | null): void {
    this.hoveredCol = col;
    for (let i = 0; i < 7; i++) {
      flag(this.cols[i]!.btn, 'is-hover', i === col);
    }
  }

  hide(animated = false): void {
    this.mode = 'hidden';
    this.suppressed = false;
    this.hoveredCol = null;
    this.armedKeyCol = null;
    this.lastCharId = null;
    this.el.dataset.mode = 'hidden';
    void dismiss(this.el, 'dock-up', { immediate: !animated, duration: 180 });
  }

  /** Suppress Scheda visibility smoothly while TeamSheet owns the bottom band. */
  setSuppressed(on: boolean): void {
    if (this.suppressed === on) return;
    this.suppressed = on;
    if (this.mode === 'hidden') return;
    if (on) {
      void dismiss(this.el, 'dock-up', { duration: 160 });
    } else {
      present(this.el, 'dock-up', { duration: 240 });
    }
  }

  private sweepBars(baseFracs: number[], bonusFracs: number[]): void {
    if (isCalm()) return;
    this.cols.forEach((col, i) => {
      const bf = baseFracs[i] ?? 0.1;
      const tf = bonusFracs[i] ?? bf;
      if (col.barBase.animate) {
        col.barBase.animate([{ transform: 'scaleX(0)' }, { transform: `scaleX(${bf.toFixed(3)})` }], {
          duration: 340,
          delay: 60 + i * 26,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'backwards',
        });
      }
      if (col.barBonus.classList.contains('is-on') && col.barBonus.animate) {
        col.barBonus.animate([{ transform: 'scaleX(0)' }, { transform: `scaleX(${tf.toFixed(3)})` }], {
          duration: 380,
          delay: 90 + i * 26,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'backwards',
        });
      }
    });
  }

  /** Compact single-line reveal bar shown during character entrance. */
  showReveal(c: CharacterEntry, p: PlayerId, cineTitle: string | null): void {
    this.mode = 'reveal';
    this.hoveredCol = null;
    this.armedKeyCol = null;
    this.lastCharId = c.id;
    const meta = RARITY[c.rarity];
    setVar(this.el, '--rc', meta.accent);
    setVar(this.el, '--pc', PLAYER_COLORS[p]);
    this.el.dataset.mode = 'reveal';
    this.el.dataset.rarity = c.rarity;

    setText(this.revGrade, meta.label);
    setVar(this.revGrade, '--rc', meta.accent);
    setText(this.revName, c.name);
    setText(this.revMeta, `${c.series} · OVR ${c.overall}`);
    setText(this.revTagline, cineTitle ? `${cineTitle} — ${c.tagline}` : c.tagline);
    flag(this.revealWrap, 'va-hidden', false);
    flag(this.panelWrap, 'va-hidden', true);

    if (!this.suppressed) {
      present(this.el, 'dock-up', { duration: 260 });
    }
  }

  /** Full 7-column Draft Decision or Watch Scheda. */
  showDraft(
    c: CharacterEntry,
    p: PlayerId,
    previews: (SlotPreview | null)[],
    gs: GameState,
    mode: 'place' | 'watch' | 'sending',
    showTip: boolean,
  ): void {
    const prevMode = this.mode;
    const isFreshCard = prevMode === 'hidden' || prevMode === 'reveal' || this.lastCharId !== c.id;
    this.mode = mode;
    this.lastCharId = c.id;
    this.hoveredCol = null;
    this.armedKeyCol = null;
    const meta = RARITY[c.rarity];
    const best = bestStat(c);
    const pl = gs.player(p);
    const opp = gs.opponent(p);
    const plSyn = gs.synergy(p);
    const oppSyn = gs.synergy(opp.id);
    const interactive = mode === 'place';

    setVar(this.el, '--rc', meta.accent);
    setVar(this.el, '--pc', PLAYER_COLORS[p]);
    this.el.dataset.mode = mode;
    this.el.dataset.rarity = c.rarity;

    if (this.thumbImg.getAttribute('src') !== c.imagePath) {
      this.thumbImg.setAttribute('src', c.imagePath);
    }
    flag(this.thumbWrap, 'va-hidden', false);

    setText(this.idGrade, `${meta.label} · ${meta.grade}`);
    setText(this.idOvr, `OVR ${c.overall}`);
    setText(this.idSeries, `${c.series} · #${String(c.serial).padStart(3, '0')}`);
    setText(this.idName, c.name);
    flag(this.idName, 'is-compact', c.name.length > 18);

    const teamCards = pl.team.filter((x): x is CharacterEntry => !!x);
    const seriesMatch = teamCards.some((x) => x.series === c.series);
    const pills: HTMLElement[] = [];
    if (seriesMatch) {
      pills.push(h('span', 'va-tag is-matched', { style: '--sc:#F2EDE4', title: 'Stessa serie in squadra' }, `${c.series.toUpperCase()} ✓`));
    }
    const synTags = c.tags.filter(isSynergyTag).slice(0, 3);
    for (const tag of synTags) {
      const def = TAG_SYNERGIES[tag];
      const matched = teamCards.some((x) => x.tags.includes(tag));
      pills.push(
        h(
          'span',
          `va-tag${matched ? ' is-matched' : ''}`,
          { style: `--sc:${def.color}`, title: `${def.label}: ${def.blurb}` },
          matched ? `${def.label} ✓` : def.label,
        ),
      );
    }
    this.idTags.replaceChildren(...pills);
    flag(this.idTags, 'va-hidden', pills.length === 0);

    this.statusGlyph.replaceChildren(playerGlyph(p));
    setVar(this.statusWrap, '--pc', PLAYER_COLORS[p]);
    const promptMsg =
      mode === 'place'
        ? `${pl.name} · Scegli slot [1–7]`
        : mode === 'sending'
          ? 'Invio mossa in corso…'
          : pl.isCpu
            ? `${pl.name} sta valutando il tavolo…`
            : `${pl.name} sta scegliendo dal suo schermo…`;
    setText(this.statusText, promptMsg);

    if (showTip && mode === 'place') {
      setText(this.tipEl, 'Suggerimento: il tag ✓ indica sinergia attiva · slot 07 dà aura Capitano');
      flag(this.tipEl, 'va-hidden', false);
    } else {
      flag(this.tipEl, 'va-hidden', true);
    }

    const canReroll = interactive && gs.canReroll(p);
    flag(this.rerollBtn, 'va-hidden', !interactive);
    this.rerollBtn.disabled = !canReroll;
    setText(this.rerollLabel, pl.rerolls > 0 ? `Cambia (${pl.rerolls})` : 'Cambio usato');
    flag(this.swapConfirmBtn, 'va-hidden', true);
    flag(this.swapPassBtn, 'va-hidden', true);
    flag(this.actionsWrap, 'va-hidden', !interactive);

    let firstFree = -1;
    const baseFracs: number[] = [];
    const bonusFracs: number[] = [];

    for (let i = 0; i < 7; i++) {
      const cat = CATEGORIES[i]!;
      const col = this.cols[i]!;
      const taken = pl.team[i];
      const oppCard = opp.team[i];
      const oppVal = oppCard ? statLine(oppCard, i, oppSyn, gs.modifier).total : null;
      const isFree = !taken;
      const pv = isFree ? previews[i] : null;
      const takenTotal = taken ? statLine(taken, i, plSyn, gs.modifier).total : 0;
      const projTotal = pv ? pv.line.total : c.stats[cat.key];
      const bonus = pv ? pv.line.total - pv.line.base : 0;
      const isBest = isFree && cat.key === best;

      if (isFree && interactive && firstFree < 0) firstFree = i;

      col.btn.disabled = !(interactive && isFree);
      col.btn.tabIndex = interactive && isFree && i === firstFree ? 0 : -1;
      flag(col.btn, 'is-free', interactive && isFree);
      flag(col.btn, 'is-taken', !isFree);
      flag(col.btn, 'is-focus', false);
      flag(col.btn, 'is-hover', false);
      flag(col.btn, 'is-best', isBest);

      setText(col.keyEl, String(i + 1));
      flag(col.keyEl, 'va-hidden', !(interactive && isFree));
      flag(col.bestEl, 'va-hidden', !isBest);
      flag(col.pickEl, 'va-hidden', true);
      setText(col.codeEl, cat.code);
      setText(col.wordEl, CAT_WORDS[i]!);

      if (isFree) {
        setText(col.numEl, String(projTotal));
        if (bonus > 0) {
          setText(col.bonusEl, `+${bonus}`);
          flag(col.bonusEl, 'va-hidden', false);
          flag(col.bonusEl, 'is-neg', false);
        } else {
          flag(col.bonusEl, 'va-hidden', true);
        }
        const baseFrac = Math.max(0.06, Math.min(1, c.stats[cat.key] / 120));
        const totFrac = Math.max(baseFrac, Math.min(1, projTotal / 120));
        baseFracs.push(baseFrac);
        bonusFracs.push(totFrac);
        col.barBase.style.transform = `scaleX(${baseFrac.toFixed(3)})`;
        col.barBonus.style.transform = `scaleX(${totFrac.toFixed(3)})`;
        flag(col.barBonus, 'is-on', bonus > 0);
        setText(col.whoEl, i === CAPTAIN_SLOT ? 'Aura squadra' : 'Slot libero');
        flag(col.whoEl, 'is-resident', false);
        this.renderVs(col.vsEl, projTotal, oppVal);
      } else {
        setText(col.numEl, String(takenTotal));
        flag(col.bonusEl, 'va-hidden', true);
        const totFrac = Math.max(0.06, Math.min(1, takenTotal / 120));
        baseFracs.push(totFrac);
        bonusFracs.push(totFrac);
        col.barBase.style.transform = `scaleX(${totFrac.toFixed(3)})`;
        col.barBonus.style.transform = `scaleX(${totFrac.toFixed(3)})`;
        flag(col.barBonus, 'is-on', false);
        setText(col.whoEl, taken.short ?? taken.name);
        flag(col.whoEl, 'is-resident', true);
        this.renderVs(col.vsEl, takenTotal, oppVal);
      }
    }

    const morphFromReveal = prevMode === 'reveal' && !this.el.classList.contains('va-hidden') && !this.suppressed;
    if (morphFromReveal) {
      flip(
        this.el,
        () => {
          flag(this.revealWrap, 'va-hidden', true);
          flag(this.panelWrap, 'va-hidden', false);
        },
        { duration: 280 },
      );
      staggerIn(
        this.cols.map((col) => col.btn),
        { y: 12, duration: 240, step: 24, delay: 20 },
      );
      this.sweepBars(baseFracs, bonusFracs);
    } else {
      flag(this.revealWrap, 'va-hidden', true);
      flag(this.panelWrap, 'va-hidden', false);
      if (!this.suppressed) {
        present(this.el, 'dock-up', { duration: 280 });
        if (isFreshCard) {
          staggerIn(
            this.cols.map((col) => col.btn),
            { y: 10, duration: 220, step: 22 },
          );
          this.sweepBars(baseFracs, bonusFracs);
        }
      }
    }
  }

  /** Final Swap interactive / watch Scheda. */
  showSwap(
    p: PlayerId,
    picks: number[],
    gs: GameState,
    who: 'human' | 'cpu' | 'remote',
  ): void {
    const wasHidden = this.mode === 'hidden' || this.el.classList.contains('va-hidden');
    this.mode = 'swap';
    this.lastCharId = null;
    this.currentPicks = picks.slice();
    this.hoveredCol = null;
    this.armedKeyCol = null;
    const pl = gs.player(p);
    const interactive = who === 'human';

    setVar(this.el, '--rc', PLAYER_COLORS[p]);
    setVar(this.el, '--pc', PLAYER_COLORS[p]);
    this.el.dataset.mode = 'swap';
    delete this.el.dataset.rarity;
    flag(this.thumbWrap, 'va-hidden', true);

    setText(this.idGrade, 'FASE TATTICA · FINAL SWAP');
    setText(this.idOvr, '1 SCAMBIO');
    setText(this.idSeries, pl.name);
    setText(this.idName, who === 'cpu' ? 'CPU VALUTA LO SCAMBIO' : who === 'remote' ? `DECIDE ${pl.name.toUpperCase()}` : 'SCAMBIA DUE LASTRE');
    flag(this.idName, 'is-compact', true);
    this.idTags.replaceChildren();
    flag(this.idTags, 'va-hidden', true);

    this.statusGlyph.replaceChildren(playerGlyph(p));
    setVar(this.statusWrap, '--pc', PLAYER_COLORS[p]);
    setText(
      this.statusText,
      interactive
        ? picks.length === 2
          ? 'Anteprima pronta · Conferma [Invio] o cambia scelta'
          : `Seleziona ${2 - picks.length} slot [1–7] oppure Passa [P]`
        : who === 'cpu'
          ? 'Analisi dei 21 scambi possibili…'
          : `In attesa di ${pl.name}…`,
    );
    setText(this.tipEl, 'Spostare il Capitano (07) aggiorna l’aura su tutta la squadra');
    flag(this.tipEl, 'va-hidden', !interactive);

    flag(this.rerollBtn, 'va-hidden', true);
    flag(this.swapConfirmBtn, 'va-hidden', !interactive);
    flag(this.swapPassBtn, 'va-hidden', !interactive);
    this.swapConfirmBtn.disabled = picks.length !== 2;
    flag(this.actionsWrap, 'va-hidden', !interactive);

    this.updateSwapColumns(p, picks, gs, interactive);
    flag(this.revealWrap, 'va-hidden', true);
    flag(this.panelWrap, 'va-hidden', false);
    if (!this.suppressed) {
      present(this.el, 'dock-up', { duration: 280 });
      if (wasHidden) {
        staggerIn(
          this.cols.map((col) => col.btn),
          { y: 10, duration: 230, step: 22 },
        );
      }
    }
  }

  updateSwapPicks(p: PlayerId, picks: number[], gs: GameState): void {
    if (this.mode !== 'swap') return;
    this.currentPicks = picks.slice();
    this.swapConfirmBtn.disabled = picks.length !== 2;
    setText(
      this.statusText,
      picks.length === 2
        ? 'Anteprima pronta · Conferma [Invio] o cambia scelta'
        : `Seleziona ${2 - picks.length} slot [1–7] oppure Passa [P]`,
    );
    this.updateSwapColumns(p, picks, gs, true);
  }

  /** WAAPI visual column swap synced with the 3D slabs flying across the table. */
  async animateSwapCols(p: PlayerId, a: number, b: number, gs: GameState): Promise<void> {
    if (this.mode !== 'swap') return;
    const colA = this.cols[a]?.btn;
    const colB = this.cols[b]?.btn;
    if (!colA || !colB || isCalm() || !colA.animate) {
      this.updateSwapColumns(p, [], gs, false);
      return;
    }
    const ra = colA.getBoundingClientRect();
    const rb = colB.getBoundingClientRect();
    const dx = rb.left - ra.left;
    this.updateSwapColumns(p, [], gs, false);
    await Promise.all([
      colA.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0)' }], {
        duration: 300,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }).finished,
      colB.animate([{ transform: `translateX(${-dx}px)` }, { transform: 'translateX(0)' }], {
        duration: 300,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      }).finished,
    ]).catch(() => {});
  }

  private updateSwapColumns(p: PlayerId, picks: number[], gs: GameState, interactive: boolean): void {
    const team = gs.player(p).team;
    const preview: Team = team.slice();
    const hasPair = picks.length === 2;
    if (hasPair) {
      [preview[picks[0]!], preview[picks[1]!]] = [preview[picks[1]!]!, preview[picks[0]!]!];
    }
    const synNow = gs.synergy(p);
    const synNext = hasPair ? teamSynergy(preview, gs.modifier) : null;
    const opp = gs.opponent(p);
    const oppSyn = gs.synergy(opp.id);

    for (let i = 0; i < 7; i++) {
      const cat = CATEGORIES[i]!;
      const col = this.cols[i]!;
      const c = team[i]!;
      const nextCard = preview[i]!;
      const nowTotal = statLine(c, i, synNow, gs.modifier).total;
      const nextTotal = synNext ? statLine(nextCard, i, synNext, gs.modifier).total : nowTotal;
      const oppCard = opp.team[i];
      const oppVal = oppCard ? statLine(oppCard, i, oppSyn, gs.modifier).total : null;
      const pickOrder = picks.indexOf(i);
      const picked = pickOrder >= 0;

      col.btn.disabled = !interactive;
      col.btn.tabIndex = interactive && i === 0 ? 0 : -1;
      flag(col.btn, 'is-free', interactive);
      flag(col.btn, 'is-taken', false);
      flag(col.btn, 'is-focus', picked);
      flag(col.btn, 'is-best', hasPair && nextTotal > nowTotal);

      setText(col.keyEl, String(i + 1));
      flag(col.keyEl, 'va-hidden', !interactive);
      flag(col.bestEl, 'va-hidden', true);
      if (picked) {
        setText(col.pickEl, String(pickOrder + 1));
        flag(col.pickEl, 'va-hidden', false);
      } else {
        flag(col.pickEl, 'va-hidden', true);
      }
      setText(col.codeEl, cat.code);
      setText(col.wordEl, CAT_WORDS[i]!);

      if (hasPair && (picked || nextTotal !== nowTotal)) {
        setText(col.numEl, String(nextTotal));
        const diff = nextTotal - nowTotal;
        if (diff !== 0) {
          setText(col.bonusEl, `${diff > 0 ? '+' : ''}${diff}`);
          flag(col.bonusEl, 'va-hidden', false);
          flag(col.bonusEl, 'is-neg', diff < 0);
        } else {
          flag(col.bonusEl, 'va-hidden', true);
          flag(col.bonusEl, 'is-neg', false);
        }
      } else {
        setText(col.numEl, String(nowTotal));
        flag(col.bonusEl, 'va-hidden', true);
        flag(col.bonusEl, 'is-neg', false);
      }

      const frac = Math.max(0.06, Math.min(1, (hasPair ? nextTotal : nowTotal) / 120));
      col.barBase.style.transform = `scaleX(${frac.toFixed(3)})`;
      col.barBonus.style.transform = `scaleX(${frac.toFixed(3)})`;
      flag(col.barBonus, 'is-on', picked);

      setText(col.whoEl, (hasPair ? nextCard : c).short ?? (hasPair ? nextCard : c).name);
      flag(col.whoEl, 'is-resident', true);
      this.renderVs(col.vsEl, hasPair ? nextTotal : nowTotal, oppVal);
    }
    void this.currentPicks;
  }

  private renderVs(el: HTMLElement, myTotal: number, oppVal: number | null): void {
    if (oppVal === null) {
      el.className = 'va-stat__vs va-num is-open';
      el.replaceChildren(document.createTextNode('vs libero'));
      return;
    }
    const d = myTotal - oppVal;
    const kind = d > 0 ? 'up' : d < 0 ? 'down' : 'eq';
    el.className = `va-stat__vs va-num ${d > 0 ? 'is-ahead' : d < 0 ? 'is-behind' : 'is-even'}`;
    el.replaceChildren(
      document.createTextNode(`vs ${oppVal} `),
      deltaTri(kind, 'va-glyph'),
      document.createTextNode(d === 0 ? '' : `${Math.abs(d)}`),
    );
  }
}
