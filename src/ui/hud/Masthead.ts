import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import type { Phase, RoundResult } from '../../game/types';
import { flag, h, setText, setVar, hudOffset } from './dom';
import { FIT, fitText, prepareText } from './fit';
import { icon, modIcon } from './glyphs';
import { dismiss, flipDigit as flipTo, isCalm, present, pulseNum } from './motion';
import { MOD_WORDS } from './vocab';

/** Where the match stands, for who is watching (see `HUDController.staged`). */
export interface Standing {
  phase: Phase;
  score: [number, number];
  winner: PlayerId | null;
}

interface SeatRefs {
  box: HTMLButtonElement;
  name: HTMLSpanElement;
  pips: HTMLSpanElement[];
  pipWrap: HTMLSpanElement;
  reroll: HTMLSpanElement;
  rerollN: HTMLElement;
  swap: HTMLSpanElement;
  swapN: HTMLElement;
  score: HTMLSpanElement;
  tab: HTMLSpanElement;
  tabText: HTMLSpanElement;
}

/**
 * Masthead (`.va-top`): two solid player plates (P1 vermilion left, P2 cobalt right) around a small enamel
 * centre plate. A plate shows the name big, 7 pips (draft) or the score (showdown), and the ↻ / ⇄ tokens.
 * The active plate lifts and hangs a tab: «Tocca a te», «CPU sta scegliendo…», «In attesa di …».
 * Clicking a plate opens the team sheet.
 */
export class Masthead {
  readonly el: HTMLDivElement;
  private readonly seats: [SeatRefs, SeatRefs];
  private readonly mid: HTMLDivElement;
  private readonly phaseEl: HTMLSpanElement;
  private readonly trackFill: HTMLElement;
  private readonly track: HTMLSpanElement;
  private readonly rounds: HTMLSpanElement;
  private readonly roundDots: HTMLElement[] = [];
  private readonly modBtn: HTMLButtonElement;
  private readonly modTipTitle: HTMLSpanElement;
  private readonly modTipText: HTMLSpanElement;
  private lastScore: [number, number] = [-1, -1];
  private lastActive: PlayerId | null = null;
  private lastMod = '';
  private ro: ResizeObserver | null = null;
  /** A tap anywhere else closes the rule tip (iOS Safari never focuses a tapped button, so `blur` alone would not). */
  private readonly onOutsideTip = (e: PointerEvent): void => {
    if (!this.modBtn.contains(e.target as Node | null)) this.setModTip(false);
  };

  constructor(
    private readonly hudRoot: HTMLElement,
    private readonly onToggleTeam: (p: PlayerId) => void,
  ) {
    const mkSeat = (p: PlayerId): SeatRefs => {
      const name = h('span', 'va-seat__name', { text: p === 0 ? 'P1' : 'P2' });
      const pips: HTMLSpanElement[] = [];
      const pipWrap = h('span', 'va-seat__pips', { 'aria-hidden': 'true' });
      for (let i = 0; i < 7; i++) {
        const pip = h('span', 'va-pip');
        pips.push(pip);
        pipWrap.appendChild(pip);
      }
      const rerollN = h('b', 'va-num', { text: '1' });
      const swapN = h('b', 'va-num', { text: '1' });
      const reroll = h('span', 'va-token', { title: 'Cambio' }, icon('reroll'), rerollN);
      const swap = h('span', 'va-token', { title: 'Scambio finale' }, icon('swap'), swapN);
      const score = h('span', 'va-seat__score va-num va-hidden', { text: '0' });
      const tabText = h('span', 'va-seat__tab-text');
      const tab = h('span', 'va-seat__tab', { 'aria-hidden': 'true' }, tabText, h('span', 'va-dots', null, h('i'), h('i'), h('i')));
      const box = h(
        'button',
        `va-seat va-seat--p${p + 1}`,
        {
          type: 'button',
          'data-player': p,
          'data-team-toggle': '',
          'data-team': '',
          style: `--pc:${PLAYER_COLORS[p]}`,
          'aria-label': `Squadra di ${p === 0 ? 'P1' : 'P2'}`,
        },
        h('span', 'va-seat__main', null, name, pipWrap),
        h('span', 'va-seat__tokens', null, reroll, swap),
        score,
        tab,
      );
      box.addEventListener('click', () => {
        box.blur();
        this.onToggleTeam(p);
      });
      return { box, name, pips, pipWrap, reroll, rerollN, swap, swapN, score, tab, tabText };
    };
    this.seats = [mkSeat(0), mkSeat(1)];

    this.phaseEl = h('span', 'va-top__phase', { text: 'Pesca 1 di 14' });
    this.trackFill = h('i', 'va-top__fill');
    this.track = h('span', 'va-top__track', { 'aria-hidden': 'true' }, this.trackFill);
    this.rounds = h('span', 'va-top__rounds va-hidden', { 'aria-hidden': 'true' });
    for (let i = 0; i < 7; i++) {
      const d = h('i');
      this.roundDots.push(d);
      this.rounds.appendChild(d);
    }
    this.modTipTitle = h('span', 'va-top__tip-title');
    this.modTipText = h('span', 'va-top__tip-text');
    this.modBtn = h(
      'button',
      'va-top__mod',
      { type: 'button', 'data-mod': '', 'aria-label': 'Regola della partita' },
      icon('dot'),
      h('span', 'va-top__tip', { role: 'tooltip' }, this.modTipTitle, this.modTipText),
    );
    this.modBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setModTip(!this.modBtn.classList.contains('is-open'));
    });
    this.modBtn.addEventListener('blur', () => this.setModTip(false));

    this.mid = h(
      'div',
      'va-top__mid',
      null,
      h('span', 'va-top__row', null, this.phaseEl, this.modBtn, h('kbd', 'va-top__kbd', { text: 'S', title: 'Squadre' })),
      this.track,
      this.rounds,
    );

    this.el = h('div', 'va-top va-hidden', { 'aria-hidden': 'true' }, this.seats[0].box, this.mid, this.seats[1].box);
    this.el.inert = true;

    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.syncLayout());
      this.ro.observe(this.el);
    }
  }

  seatEl(p: PlayerId): HTMLElement {
    return this.seats[p].box;
  }

  modEl(): HTMLElement {
    return this.modBtn;
  }

  setTeamOpen(open: boolean): void {
    for (const s of this.seats) s.box.setAttribute('aria-expanded', String(open));
  }

  showVisible(on: boolean, immediate = false): void {
    if (on) {
      present(this.el, 'dock-down', { duration: 340 });
      requestAnimationFrame(() => this.syncLayout());
    } else {
      this.lastScore = [-1, -1];
      this.lastActive = null;
      this.lastMod = '';
      void dismiss(this.el, 'dock-down', { immediate });
    }
  }

  private syncLayout(): void {
    if (this.hudRoot.dataset.instruments === '1' || this.el.classList.contains('va-hidden')) return;
    const r = this.el.getBoundingClientRect();
    if (r.height > 0) setVar(this.hudRoot, '--va-top-h', `${Math.round(r.bottom - hudOffset(this.hudRoot).y)}px`);
  }

  update(gs: GameState, now: Standing, localSeat: PlayerId | null, rounds: (RoundResult | null)[], activeRound: number | null = null): void {
    const inShowdown = now.phase === 'SHOWDOWN' || now.phase === 'SUDDEN_DEATH' || now.phase === 'VICTORY';
    const active: PlayerId | null = gs.phase.startsWith('DRAFT') ? gs.turn : gs.phase === 'FINAL_SWAP' ? gs.swapTurn : null;
    const onBoard = this.hudRoot.dataset.instruments === '1';
    flag(this.el, 'is-showdown', inShowdown);

    ([0, 1] as PlayerId[]).forEach((p) => {
      const s = this.seats[p];
      const pl = gs.player(p);
      // On the backboard the button is a hit target only. Its flat label is hidden.
      const label = `Squadra di ${pl.name}`;
      const renamed = s.box.getAttribute('aria-label') !== label;
      if (!onBoard) fitText(s.name, pl.name, FIT.line);
      else if (renamed || !s.name.classList.contains('va-fit')) prepareText(s.name, pl.name, FIT.line, true);
      if (renamed) s.box.setAttribute('aria-label', label);

      pl.team.forEach((c, i) => flag(s.pips[i]!, 'is-on', !!c));
      flag(s.pipWrap, 'va-hidden', inShowdown);

      setText(s.rerollN, String(Math.max(0, pl.rerolls)));
      flag(s.reroll, 'is-spent', pl.rerolls <= 0);
      setText(s.swapN, pl.swapDone ? '0' : '1');
      flag(s.swap, 'is-spent', pl.swapDone);

      flag(s.score, 'va-hidden', !inShowdown);
      if (inShowdown) {
        const score = now.score[p];
        if (this.lastScore[p] >= 0 && this.lastScore[p] !== score) flipTo(s.score, String(score));
        else setText(s.score, String(score));
        this.lastScore[p] = score;
      } else {
        this.lastScore[p] = -1;
      }

      const isActive = active === p;
      const becameActive = isActive && this.lastActive !== p;
      flag(s.box, 'is-active', isActive);
      flag(s.box, 'is-winner', now.winner === p);
      if (isActive) {
        const local = !pl.isCpu && (localSeat === null || localSeat === p);
        const waiting = !local;
        setText(s.tabText, local ? 'Tocca a te' : pl.isCpu ? `${pl.name} sta scegliendo` : `In attesa di ${pl.name}`);
        flag(s.tab, 'is-waiting', waiting);
      }
      if (becameActive && !isCalm() && s.tab.animate) {
        s.tab.animate(
          [
            { opacity: 0, transform: 'translateY(-8px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          { duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)', delay: 60, fill: 'backwards' },
        );
      }
    });
    this.lastActive = active;

    /* centre plate */
    let phase = '';
    if (gs.phase.startsWith('DRAFT') || gs.phase === 'MODIFIER') phase = `Pesca ${Math.min(14, gs.drawIndex + 1)} di 14`;
    else if (gs.phase === 'FINAL_SWAP') phase = 'Scambio finale';
    else if (now.phase === 'SHOWDOWN') {
      const n = activeRound !== null ? activeRound + 1 : Math.max(1, gs.rounds.length);
      phase = `Round ${Math.min(7, n)} di 7`;
    } else if (now.phase === 'SUDDEN_DEATH') phase = 'Spareggio';
    else if (now.phase === 'VICTORY') phase = 'Fine partita';
    setText(this.phaseEl, phase);

    flag(this.track, 'va-hidden', inShowdown);
    flag(this.rounds, 'va-hidden', !inShowdown);
    if (!inShowdown) {
      const frac = gs.phase === 'FINAL_SWAP' ? 1 : Math.min(1, gs.drawIndex / 14);
      this.trackFill.style.transform = `scaleX(${frac.toFixed(3)})`;
    } else {
      this.roundDots.forEach((d, i) => {
        const r = rounds[i] ?? null;
        const was = d.className;
        d.className = r ? (r.winner === 0 ? 'is-p1' : r.winner === 1 ? 'is-p2' : 'is-tie') : activeRound === i ? 'is-now' : '';
        if (r && was !== d.className && !isCalm() && d.animate) {
          d.animate([{ transform: 'scale(1.8)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)' });
        }
      });
    }

    const def = gs.modifierDef;
    flag(this.modBtn, 'va-hidden', def.id === 'standard');
    if (this.lastMod !== def.id) {
      this.modBtn.replaceChildren(modIcon(def.id), this.modBtn.querySelector('.va-top__tip')!);
      setVar(this.modBtn, '--chip', def.color);
      setText(this.modTipTitle, MOD_WORDS[def.id]);
      setText(this.modTipText, def.blurb);
      this.modBtn.setAttribute('aria-label', `Regola della partita: ${MOD_WORDS[def.id]}. ${def.blurb}`);
      if (this.lastMod) pulseNum(this.modBtn, { scale: 1.2, y: -2, duration: 240 });
      this.lastMod = def.id;
    }
    if (!onBoard) requestAnimationFrame(() => this.syncLayout());
  }

  private setModTip(open: boolean): void {
    flag(this.modBtn, 'is-open', open);
    if (open) document.addEventListener('pointerdown', this.onOutsideTip, true);
    else document.removeEventListener('pointerdown', this.onOutsideTip, true);
  }

  dispose(): void {
    this.setModTip(false);
    this.ro?.disconnect();
  }
}
