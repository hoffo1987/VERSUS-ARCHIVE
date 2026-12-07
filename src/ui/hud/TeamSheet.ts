import { CATEGORIES } from '../../config/categories';
import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import { statLine } from '../../game/rules';
import { flag, h, setText, setVar, show } from './dom';
import { deltaTri, playerGlyph } from './glyphs';
import { isCalm } from './motion';

const CAT_WORDS = ['POTENZA', 'VELOCITÀ', 'ABILITÀ', 'RESISTENZA', 'INTELLIGENZA', 'MAESTRIA', 'CAPITANO'] as const;

interface TeamColRefs {
  card: HTMLDivElement;
  p0Who: HTMLSpanElement;
  p0Val: HTMLSpanElement;
  p1Who: HTMLSpanElement;
  p1Val: HTMLSpanElement;
  deltaEl: HTMLSpanElement;
}

/**
 * On-demand Squadra comparison sheet (toggled via `S` key or Masthead `S · Squadra` button).
 * Uses a compact 7-column horizontal footprint matching the bottom band so the center table stays visible,
 * closes cleanly on Esc / S / outside click, and leaves Scheda unaffected when dismissed.
 */
export class TeamSheet {
  readonly el: HTMLDivElement;
  private open = false;

  private readonly p0Name: HTMLSpanElement;
  private readonly p1Name: HTMLSpanElement;
  private readonly p0Aura: HTMLSpanElement;
  private readonly p1Aura: HTMLSpanElement;
  private readonly p0SynList: HTMLDivElement;
  private readonly p1SynList: HTMLDivElement;
  private readonly closeBtn: HTMLButtonElement;
  private readonly cols: TeamColRefs[] = [];

  constructor(private readonly onClose: () => void) {
    this.p0Name = h('span', 'va-team__pname');
    this.p1Name = h('span', 'va-team__pname');
    this.p0Aura = h('span', 'va-team__aura va-num va-hidden');
    this.p1Aura = h('span', 'va-team__aura va-num va-hidden');
    this.p0SynList = h('div', 'va-team__syns');
    this.p1SynList = h('div', 'va-team__syns');

    this.closeBtn = h(
      'button',
      'va-btn va-team__close',
      { type: 'button', 'data-team-close': '' },
      h('span', '', { text: 'Chiudi' }),
      h('kbd', '', { text: 'S' }),
    );
    this.closeBtn.addEventListener('click', () => {
      this.closeBtn.blur();
      this.hide();
      this.onClose();
    });

    const p0Head = h(
      'div',
      'va-team__side va-team__side--p1',
      { style: `--pc:${PLAYER_COLORS[0]}` },
      playerGlyph(0),
      this.p0Name,
      this.p0Aura,
      this.p0SynList,
    );
    const p1Head = h(
      'div',
      'va-team__side va-team__side--p2',
      { style: `--pc:${PLAYER_COLORS[1]}` },
      playerGlyph(1),
      this.p1Name,
      this.p1Aura,
      this.p1SynList,
    );
    const head = h('div', 'va-team__head', null, p0Head, p1Head, this.closeBtn);

    const grid = h('div', 'va-team__grid');
    for (let i = 0; i < 7; i++) {
      const cat = CATEGORIES[i]!;
      const p0Who = h('span', 'va-team__who');
      const p0Val = h('span', 'va-team__val va-num');
      const p1Who = h('span', 'va-team__who');
      const p1Val = h('span', 'va-team__val va-num');
      const deltaEl = h('span', 'va-team__delta va-num');

      const card = h(
        'div',
        'va-team__col',
        { title: cat.blurb },
        h('div', 'va-team__col-top', null, h('span', 'va-team__code', { text: cat.code }), deltaEl),
        h('div', 'va-team__word', { text: CAT_WORDS[i]! }),
        h('div', 'va-team__row is-p1', { style: `--pc:${PLAYER_COLORS[0]}` }, p0Who, p0Val),
        h('div', 'va-team__row is-p2', { style: `--pc:${PLAYER_COLORS[1]}` }, p1Who, p1Val),
      );
      this.cols.push({ card, p0Who, p0Val, p1Who, p1Val, deltaEl });
      grid.appendChild(card);
    }

    this.el = h(
      'div',
      'va-team va-hidden',
      { 'aria-hidden': 'true', 'data-interactive': '', role: 'region', 'aria-label': 'Confronto squadre' },
      head,
      grid,
    );
    this.el.inert = true;
  }

  get isOpen(): boolean {
    return this.open;
  }

  toggle(gs: GameState): boolean {
    if (this.open) {
      this.hide();
      return false;
    }
    this.render(gs);
    this.open = true;
    show(this.el, true);
    if (!isCalm() && this.el.animate) {
      this.el.animate(
        [
          { opacity: 0, transform: 'translate(-50%, 14px)' },
          { opacity: 1, transform: 'translate(-50%, 0)' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    }
    return true;
  }

  hide(): void {
    this.open = false;
    show(this.el, false);
  }

  render(gs: GameState): void {
    const s0 = gs.synergy(0);
    const s1 = gs.synergy(1);
    setText(this.p0Name, gs.player(0).name);
    setText(this.p1Name, gs.player(1).name);

    const renderSyn = (wrap: HTMLDivElement, auraEl: HTMLSpanElement, p: PlayerId) => {
      const syn = p === 0 ? s0 : s1;
      if (syn.aura > 0) {
        setText(auraEl, `AURA +${syn.aura}`);
        flag(auraEl, 'va-hidden', false);
      } else {
        flag(auraEl, 'va-hidden', true);
      }
      const chips = syn.links.slice(0, 3).map((l) =>
        h(
          'span',
          'va-tag is-matched',
          { style: `--sc:${l.color}` },
          `${l.label} +${l.bonus}`,
        ),
      );
      if (syn.links.length > 3) {
        chips.push(h('span', 'va-tag', { text: `+${syn.links.length - 3}` }));
      }
      wrap.replaceChildren(...chips);
    };
    renderSyn(this.p0SynList, this.p0Aura, 0);
    renderSyn(this.p1SynList, this.p1Aura, 1);

    for (let i = 0; i < 7; i++) {
      const col = this.cols[i]!;
      const c0 = gs.player(0).team[i];
      const c1 = gs.player(1).team[i];
      const v0 = c0 ? statLine(c0, i, s0, gs.modifier).total : null;
      const v1 = c1 ? statLine(c1, i, s1, gs.modifier).total : null;

      setText(col.p0Who, c0 ? c0.short ?? c0.name : 'Libero');
      setText(col.p0Val, v0 !== null ? String(v0) : '—');
      flag(col.p0Who, 'is-empty', !c0);

      setText(col.p1Who, c1 ? c1.short ?? c1.name : 'Libero');
      setText(col.p1Val, v1 !== null ? String(v1) : '—');
      flag(col.p1Who, 'is-empty', !c1);

      if (v0 !== null && v1 !== null) {
        const diff = v0 - v1;
        setVar(col.deltaEl, '--pc', diff > 0 ? PLAYER_COLORS[0] : diff < 0 ? PLAYER_COLORS[1] : '#9E988E');
        col.deltaEl.replaceChildren(
          deltaTri(diff > 0 ? 'up' : diff < 0 ? 'down' : 'eq', 'va-glyph'),
          document.createTextNode(diff === 0 ? 'PARI' : `${Math.abs(diff)}`),
        );
      } else {
        col.deltaEl.replaceChildren(document.createTextNode('—'));
      }
    }
  }
}
