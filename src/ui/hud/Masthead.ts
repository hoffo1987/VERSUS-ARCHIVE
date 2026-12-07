import { CATEGORIES } from '../../config/categories';
import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import type { ModifierDef, RoundResult } from '../../game/types';
import { flag, h, setText, setVar } from './dom';
import { dirArrow, playerGlyph, teamIcon } from './glyphs';
import { dismiss, flip, isCalm, present, pulseNum } from './motion';

interface SeatRefs {
  box: HTMLDivElement;
  bar: HTMLDivElement;
  glyphWrap: HTMLSpanElement;
  name: HTMLSpanElement;
  roleTag: HTMLSpanElement;
  pips: HTMLDivElement;
  pipReroll: HTMLSpanElement;
  pipSwap: HTMLSpanElement;
  score: HTMLSpanElement;
}

interface RoundChip {
  box: HTMLDivElement;
  code: HTMLSpanElement;
  mark: HTMLSpanElement;
}

/**
 * Editorial Masthead (`.va-top`): chamfered architectural scoreboard rail with
 * warm-paper active turn inversion + sheen sweep, mechanical score flip-pops,
 * 14-draw progress ticks morphing into a 7-round outcome ledger, and Squadra (`S`) toggle.
 */
export class Masthead {
  readonly el: HTMLDivElement;
  private readonly seats: [SeatRefs, SeatRefs];
  private readonly rail: HTMLDivElement;
  private readonly phaseLabel: HTMLSpanElement;
  private readonly modChip: HTMLSpanElement;
  private readonly teamBtn: HTMLButtonElement;
  private readonly progressEl: HTMLDivElement;
  private readonly ticks: HTMLElement[] = [];
  private readonly roundStripEl: HTMLDivElement;
  private readonly roundChips: RoundChip[] = [];
  private stripMode: 'draft' | 'showdown' = 'draft';
  private lastScoreText: [string, string] = ['', ''];
  private lastActiveSeat: PlayerId | null = null;
  private lastModShort = '';
  private ro: ResizeObserver | null = null;

  constructor(
    private readonly hudRoot: HTMLElement,
    private readonly onToggleTeam: () => void,
  ) {
    const mkSeat = (p: PlayerId): SeatRefs => {
      const bar = h('div', 'va-seat__bar');
      const glyphWrap = h('span', 'va-seat__glyph', null, playerGlyph(p));
      const name = h('span', 'va-seat__name', { text: p === 0 ? 'P1' : 'P2' });
      const roleTag = h('span', 'va-seat__tag va-hidden', { text: 'TU' });
      const pipReroll = h('span', 'va-pip', { title: 'Cambio disponibile' }, 'C1');
      const pipSwap = h('span', 'va-pip', { title: 'Scambio finale disponibile' }, 'S1');
      const pips = h('div', 'va-seat__pips', null, pipReroll, pipSwap);
      const head = h('div', 'va-seat__head', null, glyphWrap, name, roleTag);
      const sub = h('div', 'va-seat__sub', null, pips);
      const info = h('div', 'va-seat__info', null, head, sub);
      const score = h('span', 'va-seat__score va-num', { text: '0/7' });
      const box = h(
        'div',
        `va-seat va-seat--p${p + 1}`,
        { 'data-player': p, style: `--pc:${PLAYER_COLORS[p]}` },
        bar,
        info,
        score,
      );
      return { box, bar, glyphWrap, name, roleTag, pips, pipReroll, pipSwap, score };
    };

    this.seats = [mkSeat(0), mkSeat(1)];
    this.phaseLabel = h('span', 'va-top__phase', { text: 'DRAFT · 01/14' });
    this.modChip = h('span', 'va-chip va-top__mod', { 'data-mod': '', text: 'STD' });
    this.teamBtn = h(
      'button',
      'va-top__team',
      { type: 'button', 'data-team-toggle': '', 'aria-expanded': 'false', title: 'Confronto squadre (S)' },
      teamIcon('va-glyph'),
      h('span', '', { text: 'Squadra' }),
      h('kbd', '', { text: 'S' }),
    );
    this.teamBtn.addEventListener('click', () => {
      this.teamBtn.blur();
      this.onToggleTeam();
    });

    this.progressEl = h('div', 'va-progress', { 'data-progress': '' });
    for (let i = 0; i < 14; i++) {
      const tick = h('i');
      this.ticks.push(tick);
      this.progressEl.appendChild(tick);
    }

    this.roundStripEl = h('div', 'va-rstrip va-hidden', { 'data-rstrip': '' });
    for (let i = 0; i < 7; i++) {
      const cat = CATEGORIES[i]!;
      const code = h('span', 'va-rstrip__code', { text: cat.code });
      const mark = h('span', 'va-rstrip__mark');
      const box = h('div', 'va-rstrip__cell', { title: cat.label }, code, mark);
      this.roundChips.push({ box, code, mark });
      this.roundStripEl.appendChild(box);
    }

    const railTop = h('div', 'va-top__rail-head', null, this.phaseLabel, this.modChip, this.teamBtn);
    this.rail = h('div', 'va-top__rail', null, railTop, this.progressEl, this.roundStripEl);

    this.el = h('div', 'va-top va-hidden', { 'aria-hidden': 'true' }, this.seats[0].box, this.rail, this.seats[1].box);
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
    return this.modChip;
  }

  setTeamOpen(open: boolean): void {
    flag(this.teamBtn, 'is-on', open);
    this.teamBtn.setAttribute('aria-expanded', String(open));
  }

  showVisible(on: boolean, immediate = false): void {
    if (on) {
      present(this.el, 'dock-down', { duration: 280 });
      requestAnimationFrame(() => this.syncLayout());
    } else {
      this.lastScoreText = ['', ''];
      this.lastActiveSeat = null;
      this.lastModShort = '';
      void dismiss(this.el, 'dock-down', { immediate });
    }
  }

  private syncLayout(): void {
    if (this.el.classList.contains('va-hidden')) return;
    const r = this.el.getBoundingClientRect();
    if (r.height > 0) setVar(this.hudRoot, '--va-top-h', `${Math.round(r.bottom)}px`);
  }

  update(gs: GameState, localSeat: PlayerId | null, rounds: (RoundResult | null)[], activeRound: number | null = null): void {
    const inShowdown = gs.phase === 'SHOWDOWN' || gs.phase === 'SUDDEN_DEATH' || gs.phase === 'VICTORY';
    const nextActive: PlayerId | null = gs.phase.startsWith('DRAFT')
      ? gs.turn
      : gs.phase === 'FINAL_SWAP'
        ? gs.swapTurn
        : null;

    ([0, 1] as PlayerId[]).forEach((p) => {
      const s = this.seats[p];
      const pl = gs.player(p);
      const placed = pl.team.filter(Boolean).length;
      const isMe = localSeat === p;
      const isActive = nextActive === p;

      setText(s.name, pl.name);
      flag(s.name, 'is-compact', pl.name.length > 11);

      const roleText = isMe ? 'TU' : pl.isCpu && !pl.name.toUpperCase().includes('CPU') ? 'CPU' : '';
      setText(s.roleTag, roleText);
      flag(s.roleTag, 'va-hidden', !roleText);

      flag(s.pipReroll, 'is-spent', pl.rerolls <= 0);
      setText(s.pipReroll, pl.rerolls > 0 ? `C${pl.rerolls}` : 'C0');
      flag(s.pipSwap, 'is-spent', pl.swapDone);
      setText(s.pipSwap, pl.swapDone ? 'S0' : 'S1');

      const becameActive = isActive && this.lastActiveSeat !== p;
      flag(s.box, 'is-active', isActive);
      flag(s.box, 'is-winner', gs.phase === 'VICTORY' && gs.summary?.winner === p);
      if (becameActive && !isCalm() && s.box.animate) {
        s.box.animate(
          [
            { transform: 'scale(0.985)' },
            { transform: 'scale(1.018)', offset: 0.45 },
            { transform: 'scale(1)' },
          ],
          { duration: 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        );
      }

      const nextScore = inShowdown ? String(pl.score) : `${placed}/7`;
      const scoreChanged = this.lastScoreText[p] !== '' && this.lastScoreText[p] !== nextScore;
      this.lastScoreText[p] = nextScore;

      if (inShowdown) {
        setText(s.score, nextScore);
        flag(s.score, 'is-score', true);
        flag(s.pips, 'va-hidden', true);
      } else {
        setText(s.score, nextScore);
        flag(s.score, 'is-score', false);
        flag(s.pips, 'va-hidden', false);
      }
      if (scoreChanged) pulseNum(s.score, { scale: inShowdown ? 1.24 : 1.14, y: -5, duration: 260 });
    });

    this.lastActiveSeat = nextActive;

    const wantMode: 'draft' | 'showdown' = inShowdown ? 'showdown' : 'draft';
    if (wantMode !== this.stripMode) {
      this.stripMode = wantMode;
      flip(
        this.rail,
        () => {
          flag(this.progressEl, 'va-hidden', wantMode === 'showdown');
          flag(this.roundStripEl, 'va-hidden', wantMode === 'draft');
        },
        { duration: 260 },
      );
    }

    if (wantMode === 'draft') {
      this.ticks.forEach((t, i) => {
        const owner = ((gs.first + i) % 2) as PlayerId;
        const done = i < gs.drawIndex;
        const now = i === gs.drawIndex && gs.phase.startsWith('DRAFT');
        t.className = done ? `is-p${owner + 1}` : now ? `is-now is-now-p${owner + 1}` : `is-pend-p${owner + 1}`;
      });
    } else {
      this.roundChips.forEach((c, i) => {
        const r = rounds[i];
        const wasEmpty = !c.box.classList.contains('is-p1') && !c.box.classList.contains('is-p2') && !c.box.classList.contains('is-tie');
        flag(c.box, 'is-now', activeRound === i);
        flag(c.box, 'is-p1', r?.winner === 0);
        flag(c.box, 'is-p2', r?.winner === 1);
        flag(c.box, 'is-tie', !!r && r.winner === null);
        if (!r) {
          c.mark.replaceChildren();
        } else if (r.winner === null) {
          c.mark.replaceChildren(document.createTextNode('='));
        } else {
          c.mark.replaceChildren(dirArrow(r.winner === 0 ? 'left' : 'right', 'va-glyph'));
        }
        if (r && wasEmpty && !isCalm() && c.box.animate) {
          c.box.animate(
            [
              { transform: 'scale(1.18)', opacity: 0.7 },
              { transform: 'scale(1)', opacity: 1 },
            ],
            { duration: 260, easing: 'cubic-bezier(0.2, 1.32, 0.4, 1)' },
          );
        }
      });
    }

    const phaseText =
      gs.phase.startsWith('DRAFT') || gs.phase === 'MODIFIER'
        ? `DRAFT · ${String(Math.min(14, gs.drawIndex + 1)).padStart(2, '0')}/14`
        : gs.phase === 'FINAL_SWAP'
          ? 'SCAMBIO FINALE'
          : gs.phase === 'SHOWDOWN'
            ? `RESA DEI CONTI · ${gs.rounds.length}/7`
            : gs.phase === 'SUDDEN_DEATH'
              ? 'SUDDEN DEATH'
              : gs.phase === 'VICTORY'
                ? `FINALE · AL MEGLIO DI ${gs.maxPoints}`
                : '';
    setText(this.phaseLabel, phaseText);

    const def: ModifierDef = gs.modifierDef;
    setVar(this.modChip, '--chip', def.color);
    setText(this.modChip, def.short);
    this.modChip.title = `${def.label}: ${def.blurb}`;
    if (this.lastModShort && this.lastModShort !== def.short) {
      pulseNum(this.modChip, { scale: 1.15, y: -2, duration: 220 });
    }
    this.lastModShort = def.short;
    requestAnimationFrame(() => this.syncLayout());
  }

  dispose(): void {
    this.ro?.disconnect();
  }
}
