import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import { statLine } from '../../game/rules';
import { flag, h, setText } from './dom';
import { FIT, fitPending, prepareText } from './fit';
import { catIcon, icon } from './glyphs';
import { dismiss, present, staggerIn } from './motion';
import { CAT_WORDS, sentence } from './vocab';
import { portraitSrc } from '../../data/portraitPaths';

interface SideCell {
  cell: HTMLDivElement;
  face: HTMLImageElement;
  name: HTMLSpanElement;
  val: HTMLSpanElement;
}

interface RowRefs {
  row: HTMLDivElement;
  sides: [SideCell, SideCell];
}

/**
 * Team sheet (`.va-team`), opened from a masthead plate or with S: one ivory panel, the 7 categories as rows,
 * each side with a mini portrait, the name and the value (the higher value is set in the player's colour).
 * Synergy links sit under each name as brass chips.
 */
export class TeamSheet {
  readonly el: HTMLDivElement;
  private open = false;
  private readonly names: [HTMLSpanElement, HTMLSpanElement];
  private readonly syns: [HTMLDivElement, HTMLDivElement];
  private readonly heads: [HTMLDivElement, HTMLDivElement];
  private readonly rows: RowRefs[] = [];

  constructor(private readonly onClose: () => void) {
    const mkHead = (p: PlayerId): [HTMLDivElement, HTMLSpanElement, HTMLDivElement] => {
      const name = h('span', 'va-team__pname');
      const syn = h('div', 'va-team__syns');
      const head = h('div', `va-team__side is-p${p + 1}`, { style: `--pc:${PLAYER_COLORS[p]}` }, name, syn);
      return [head, name, syn];
    };
    const [h0, n0, s0] = mkHead(0);
    const [h1, n1, s1] = mkHead(1);
    this.names = [n0, n1];
    this.syns = [s0, s1];
    this.heads = [h0, h1];

    const closeBtn = h(
      'button',
      'va-key va-key--icon va-team__close',
      { type: 'button', 'data-team-close': '', 'aria-label': 'Chiudi squadre' },
      icon('close'),
      h('kbd', '', { text: 'S' }),
    );
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      this.hide(true);
      this.onClose();
    });

    const list = h('div', 'va-team__rows');
    for (let i = 0; i < 7; i++) {
      const mkCell = (p: PlayerId): SideCell => {
        const face = h('img', 'va-team__face', { alt: '', decoding: 'async' });
        const name = h('span', 'va-team__who');
        const val = h('span', 'va-team__val va-num');
        const cell = h('div', `va-team__cell is-p${p + 1}`, { style: `--pc:${PLAYER_COLORS[p]}` }, face, name, val);
        return { cell, face, name, val };
      };
      const a = mkCell(0);
      const b = mkCell(1);
      const row = h(
        'div',
        'va-team__row',
        null,
        a.cell,
        h('div', 'va-team__cat', null, catIcon(i), h('span', '', { text: CAT_WORDS[i]! })),
        b.cell,
      );
      this.rows.push({ row, sides: [a, b] });
      list.appendChild(row);
    }

    this.el = h(
      'div',
      'va-team va-plaque va-hidden',
      { 'aria-hidden': 'true', 'data-interactive': '', role: 'region', 'aria-label': 'Squadre a confronto' },
      h('div', 'va-team__head', null, h0, closeBtn, h1),
      list,
    );
    this.el.inert = true;
  }

  get isOpen(): boolean {
    return this.open;
  }

  /** `told`: how many rounds the table has shown to the end. The GameState already knows the next one. */
  toggle(gs: GameState, told: number, focus?: PlayerId): boolean {
    if (this.open) {
      this.hide(true);
      return false;
    }
    this.render(gs, told);
    this.open = true;
    this.heads.forEach((hd, p) => flag(hd, 'is-focus', focus === p));
    present(this.el, 'dock-down', { duration: 360 });
    fitPending(this.el);
    staggerIn(this.rows.map((r) => r.row), { y: 10, duration: 280, step: 30, delay: 40 });
    return true;
  }

  hide(animated = false): void {
    this.open = false;
    void dismiss(this.el, 'dock-down', { immediate: !animated, duration: 170 });
  }

  render(gs: GameState, told: number): void {
    const syn = [gs.synergy(0), gs.synergy(1)] as const;
    // values stay sealed until their category has been fought in the showdown
    const done = gs.phase === 'VICTORY' || gs.phase === 'SUDDEN_DEATH';
    const unsealed = (i: number) => done || i < told;
    ([0, 1] as PlayerId[]).forEach((p) => {
      setText(this.names[p], gs.player(p).name);
      const chips: HTMLElement[] = syn[p].links.slice(0, 3).map((l) =>
        h('span', 'va-tag is-on', { style: `--sc:${l.color}` }, icon('link'), h('span', '', { text: `${sentence(l.label)} +${l.bonus}` })),
      );
      if (syn[p].aura > 0 && (done || told > 0)) chips.push(h('span', 'va-tag is-on', null, icon('crown'), h('span', '', { text: `Aura +${syn[p].aura}` })));
      this.syns[p].replaceChildren(...chips);
      flag(this.syns[p], 'va-hidden', chips.length === 0);
    });

    for (let i = 0; i < 7; i++) {
      const r = this.rows[i]!;
      const vals = ([0, 1] as PlayerId[]).map((p) => {
        const c = gs.player(p).team[i];
        return c && unsealed(i) ? statLine(c, i, syn[p], gs.modifier).total : null;
      });
      ([0, 1] as PlayerId[]).forEach((p) => {
        const c = gs.player(p).team[i];
        const cell = r.sides[p];
        const v = vals[p] ?? null;
        const o = vals[p === 0 ? 1 : 0] ?? null;
        flag(cell.cell, 'is-empty', !c);
        flag(cell.cell, 'is-ahead', v !== null && o !== null && v > o);
        if (c) {
          if (cell.face.getAttribute('src') !== portraitSrc(c)) cell.face.setAttribute('src', portraitSrc(c));
          prepareText(cell.name, c.short ?? c.name, FIT.cell);
          setText(cell.val, v === null ? '?' : String(v));
          flag(cell.val, 'is-sealed', v === null);
        } else {
          cell.face.removeAttribute('src');
          prepareText(cell.name, 'Libero', FIT.cell);
          setText(cell.val, '—');
          flag(cell.val, 'is-sealed', false);
        }
      });
    }
    // On first open, toggle() fits the grid just after showing it.
    if (this.open) fitPending(this.el);
  }
}
