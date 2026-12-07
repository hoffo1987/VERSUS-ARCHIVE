import { RARITY, RARITY_ORDER } from '../../config/rarity';
import { ROSTER } from '../../data/roster';
import type { MatchMode } from '../../game/types';
import { h, show } from './dom';
import { dirArrow } from './glyphs';
import { isCalm } from './motion';

export interface TitleCallbacks {
  onStart: (mode: MatchMode) => void;
  onOnline: () => void;
  onGallery: () => void;
}

/**
 * Title Screen (`.va-title`): left editorial rail (<= 42% screen width) built from three
 * crisp opaque graphite plates (`.va-title__brand`, `.va-title__menu`, `.va-title__foot`)
 * leaving the right half clear for the illuminated 3D vault & pedestal attract mode.
 */
export class TitleMenu {
  readonly el: HTMLDivElement;
  readonly brandEl: HTMLDivElement;
  readonly menuEl: HTMLElement;
  readonly footEl: HTMLDivElement;
  private readonly menuItems: HTMLButtonElement[] = [];

  constructor(private readonly cb: TitleCallbacks, private readonly onClickSfx: () => void) {
    const counts = RARITY_ORDER.map((r) => `${ROSTER.filter((c) => c.rarity === r).length} ${RARITY[r].label}`).join(' · ');

    this.brandEl = h(
      'div',
      'va-title__brand',
      null,
      h('div', 'va-title__eye', { text: 'CAVEAU 07 · ARCHIVIO COMPARATIVO' }),
      h(
        'h1',
        'va-title__word',
        null,
        h('span', 'va-title__main', { text: 'VERSUS' }),
        h('span', 'va-title__subword', null, h('i', 'va-title__slash', { text: '//' }), h('span', '', { text: 'ARCHIVE' })),
      ),
      h(
        'div',
        'va-title__sub',
        null,
        h('span', 'va-title__total', { text: `${ROSTER.length} schede sigillate` }),
        h('span', 'va-title__counts va-num', { text: counts }),
      ),
    );

    const mkItem = (
      num: string,
      title: string,
      desc: string,
      attrs: Record<string, string | boolean>,
      onClick: () => void,
    ): HTMLButtonElement => {
      const btn = h(
        'button',
        'va-title__item',
        { type: 'button', style: `--i:${this.menuItems.length}`, ...attrs },
        h('span', 'va-title__idx va-num', { text: num }),
        h('span', 'va-title__label', { text: title }),
        h('span', 'va-title__desc', { text: desc }),
        h('span', 'va-title__chev', null, dirArrow('right')),
      );
      btn.addEventListener('click', () => {
        btn.blur();
        this.onClickSfx();
        onClick();
      });
      this.menuItems.push(btn);
      return btn;
    };

    this.menuEl = h(
      'nav',
      'va-title__menu',
      { 'aria-label': 'Modalità di gioco' },
      mkItem('01', '2 Giocatori · Locale', 'Stesso tavolo', { 'data-mode': 'pvp' }, () => this.cb.onStart('pvp')),
      mkItem('02', '1P vs CPU', 'Allenamento tattico', { 'data-mode': 'cpu' }, () => this.cb.onStart('cpu')),
      mkItem('03', 'Sfida Online', 'Stanza a distanza', { 'data-online': true }, () => this.cb.onOnline()),
      mkItem('04', 'Archive Gallery', 'Catalogo ed entrate 3D', { 'data-gallery': true }, () => this.cb.onGallery()),
    );

    this.footEl = h(
      'div',
      'va-title__foot',
      null,
      h('div', 'va-title__rules', { text: '7 categorie · 14 estrazioni · 1 cambio · 1 scambio finale · sinergie di tag e serie' }),
      h('div', 'va-title__keys', { text: '1–7 slot · R cambio · S squadra · Spazio salta · M · Esc' }),
    );

    this.el = h(
      'div',
      'va-title va-hidden',
      { 'aria-hidden': 'true' },
      this.brandEl,
      this.menuEl,
      this.footEl,
    );
    this.el.inert = true;
  }

  show(): void {
    const wasHidden = this.el.classList.contains('va-hidden');
    show(this.el, true);
    if (wasHidden && !isCalm()) {
      this.brandEl.animate(
        [
          { opacity: 0, transform: 'translateX(-14px)' },
          { opacity: 1, transform: 'translateX(0)' },
        ],
        { duration: 300, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
      this.menuItems.forEach((btn, i) => {
        btn.animate(
          [
            { opacity: 0, transform: 'translateX(-12px)' },
            { opacity: 1, transform: 'translateX(0)' },
          ],
          { duration: 280, delay: 50 + i * 36, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
        );
      });
    }
  }

  hide(): void {
    show(this.el, false);
  }
}
