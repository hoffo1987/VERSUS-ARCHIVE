import { CATEGORIES } from '../../config/categories';
import { PLAYER_COLORS } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import type { Accolade, MatchSummary } from '../../game/types';
import { flag, h, setText, setVar, show } from './dom';
import { dirArrow, playerGlyph } from './glyphs';
import { isCalm } from './motion';

const CAT_WORDS = ['POTENZA', 'VELOCITÀ', 'ABILITÀ', 'RESISTENZA', 'INTELLIGENZA', 'MAESTRIA', 'CAPITANO'] as const;

interface RoundStripCell {
  el: HTMLDivElement;
  code: HTMLSpanElement;
  word: HTMLSpanElement;
  arrow: HTMLSpanElement;
  score: HTMLSpanElement;
}

/**
 * Split Victory Board (`.va-victory`):
 * - Top header frames the winner glyph, Syne 800 title, and tabular final score.
 * - Center remains open so the 3D levitating winning slabs shine cleanly over the monolith.
 * - Bottom footer presents the 7-round editorial recap, portrait-free accolades, online vote line, and actions.
 */
export class VictoryBoard {
  readonly el: HTMLDivElement;
  private readonly headBox: HTMLDivElement;
  private readonly footBox: HTMLDivElement;
  private readonly eyeEl: HTMLDivElement;
  private readonly glyphEl: HTMLSpanElement;
  private readonly nameEl: HTMLDivElement;
  private readonly scoreEl: HTMLDivElement;
  private readonly stripCells: RoundStripCell[] = [];
  private readonly awardsWrap: HTMLDivElement;
  private readonly rematchLine: HTMLDivElement;
  private readonly rematchBtn: HTMLButtonElement;
  private readonly titleBtn: HTMLButtonElement;

  constructor(
    private readonly onRematch: () => void,
    private readonly onTitle: () => void,
  ) {
    this.eyeEl = h('div', 'va-victory__eye');
    this.glyphEl = h('span', 'va-victory__glyph');
    this.nameEl = h('div', 'va-victory__name');
    this.scoreEl = h('div', 'va-victory__score va-num');

    this.headBox = h(
      'div',
      'va-victory__head',
      null,
      this.eyeEl,
      h('div', 'va-victory__headline', null, h('div', 'va-victory__who', null, this.glyphEl, this.nameEl), this.scoreEl),
    );

    const strip = h('div', 'va-victory__strip');
    for (let i = 0; i < 7; i++) {
      const code = h('span', 'va-vcell__code', { text: CATEGORIES[i]!.code });
      const word = h('span', 'va-vcell__word', { text: CAT_WORDS[i]! });
      const arrow = h('span', 'va-vcell__arrow');
      const score = h('span', 'va-vcell__score va-num');
      const el = h('div', 'va-vcell', null, h('div', 'va-vcell__top', null, code, arrow), word, score);
      this.stripCells.push({ el, code, word, arrow, score });
      strip.appendChild(el);
    }

    this.awardsWrap = h('div', 'va-awards');
    this.rematchLine = h('div', 'va-victory__vote va-hidden', { 'data-rematch-line': '' });

    this.rematchBtn = h('button', 'va-btn va-btn--primary', { type: 'button', 'data-rematch': '', text: 'Rivincita' });
    this.rematchBtn.addEventListener('click', () => {
      this.rematchBtn.blur();
      this.onRematch();
    });

    this.titleBtn = h('button', 'va-btn', { type: 'button', 'data-title': '', text: 'Torna al titolo' });
    this.titleBtn.addEventListener('click', () => {
      this.titleBtn.blur();
      this.onTitle();
    });

    const actions = h('div', 'va-victory__actions', null, this.rematchBtn, this.titleBtn);
    this.footBox = h(
      'div',
      'va-victory__foot',
      null,
      strip,
      h('div', 'va-victory__bottom', null, this.awardsWrap, h('div', 'va-victory__cta', null, this.rematchLine, actions)),
    );

    this.el = h(
      'div',
      'va-victory va-hidden',
      { 'aria-hidden': 'true', 'data-interactive': '' },
      this.headBox,
      this.footBox,
    );
    this.el.inert = true;
  }

  hide(): void {
    this.rematchBtn.disabled = false;
    setText(this.rematchBtn, 'Rivincita');
    setText(this.rematchLine, '');
    flag(this.rematchLine, 'va-hidden', true);
    show(this.el, false);
  }

  present(s: MatchSummary, gs: GameState): void {
    const w = gs.player(s.winner);
    setVar(this.el, '--pc', PLAYER_COLORS[s.winner]);
    flag(this.el, 'is-p1', s.winner === 0);
    flag(this.el, 'is-p2', s.winner === 1);

    const subtitle = s.suddenDeath
      ? s.suddenDeath.coin
        ? 'VERDETTO D’ARCHIVIO · DECISA DALLA MONETA'
        : 'VERDETTO D’ARCHIVIO · DECISA IN SUDDEN DEATH'
      : 'VERDETTO D’ARCHIVIO · PARTITA CONCLUSA';
    setText(this.eyeEl, subtitle);
    this.glyphEl.replaceChildren(playerGlyph(s.winner));
    setText(this.nameEl, `${w.name.toUpperCase()} VINCE`);
    setText(this.scoreEl, `${s.scores[0]} — ${s.scores[1]}`);

    s.rounds.forEach((r, i) => {
      const cell = this.stripCells[i];
      if (!cell) return;
      flag(cell.el, 'is-p1', r.winner === 0);
      flag(cell.el, 'is-p2', r.winner === 1);
      flag(cell.el, 'is-tie', r.winner === null);
      setText(cell.score, `${r.lines[0].total}–${r.lines[1].total}`);
      if (r.winner === null) cell.arrow.replaceChildren(document.createTextNode('='));
      else cell.arrow.replaceChildren(dirArrow(r.winner === 0 ? 'left' : 'right', 'va-glyph'));
    });

    const awards: HTMLElement[] = [];
    const mkAward = (a: Accolade | null) => {
      if (!a) return;
      const owner = gs.player(a.player);
      awards.push(
        h(
          'div',
          'va-award',
          { style: `--pc:${PLAYER_COLORS[a.player]}` },
          h(
            'div',
            'va-award__top',
            null,
            h('span', 'va-award__label', { text: a.label }),
            h('span', 'va-award__owner', null, playerGlyph(a.player), h('span', '', { text: owner.name })),
          ),
          h('div', 'va-award__name', { text: a.character.name }),
          h('div', 'va-award__detail', { text: `${CAT_WORDS[a.slot]} · ${a.detail}` }),
        ),
      );
    };
    mkAward(s.mvp);
    mkAward(s.clutch);
    this.awardsWrap.replaceChildren(...awards);

    this.rematchBtn.disabled = false;
    setText(this.rematchBtn, 'Rivincita');
    setText(this.rematchLine, '');
    flag(this.rematchLine, 'va-hidden', true);

    show(this.el, true);
    // Keep [data-rematch] unfocused initially so Tab starts intentionally without triggering accidental clicks
    if (document.activeElement && this.el.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }

    if (!isCalm()) {
      this.headBox.animate(
        [
          { opacity: 0, transform: 'translateY(-14px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 320, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
      this.footBox.animate(
        [
          { opacity: 0, transform: 'translateY(16px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 360, delay: 70, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
      );
    }
  }

  rematchState(st: { mine: boolean; theirs: boolean; left: boolean; name: string }): void {
    this.rematchBtn.disabled = st.mine || st.left;
    setText(
      this.rematchBtn,
      st.left ? 'Rivincita' : st.mine ? 'Rivincita · attesa…' : st.theirs ? 'Accetta rivincita' : 'Rivincita',
    );
    const msg = st.left
      ? `${st.name} ha lasciato la stanza`
      : st.theirs && !st.mine
        ? `${st.name} chiede la rivincita`
        : st.mine && !st.theirs
          ? `Voto registrato · in attesa di ${st.name}…`
          : '';
    setText(this.rematchLine, msg);
    flag(this.rematchLine, 'is-bad', st.left);
    flag(this.rematchLine, 'va-hidden', !msg);
  }
}
