import { RARITY, RARITY_ORDER } from '../../config/rarity';
import { ROSTER } from '../../data/roster';
import type { MatchMode } from '../../game/types';
import { h } from './dom';
import { dirArrow } from './glyphs';
import { dismiss, isCalm, present, staggerIn } from './motion';

export interface TitleCallbacks {
  onStart: (mode: MatchMode) => void;
  onOnline: () => void;
  onGallery: () => void;
}

/**
 * Title Screen (`.va-title`): sculptural Swiss/Japanese editorial monograph rail (<= 42% width)
 * with chamfered plates, proportional rarity spectrum bar, kinetic paper-curtain menu items,
 * and choreographed curtain-x enter/exit transitions.
 */
export class TitleMenu {
  readonly el: HTMLDivElement;
  readonly brandEl: HTMLDivElement;
  readonly menuEl: HTMLElement;
  readonly footEl: HTMLDivElement;
  private readonly slashEl: HTMLElement;
  private readonly ruleEl: HTMLDivElement;
  private readonly spectrumSegs: HTMLElement[] = [];
  private readonly menuItems: HTMLButtonElement[] = [];

  constructor(private readonly cb: TitleCallbacks, private readonly onClickSfx: () => void) {
    const total = ROSTER.length;
    const rarityCounts = RARITY_ORDER.map((r) => ({
      rarity: r,
      meta: RARITY[r],
      count: ROSTER.filter((c) => c.rarity === r).length,
    }));
    const countsText = rarityCounts.map((x) => `${x.count} ${x.meta.label}`).join(' · ');

    const spectrum = h('div', 'va-title__spectrum', { 'aria-hidden': 'true' });
    for (const x of rarityCounts) {
      const seg = h('i', 'va-title__spec-seg', {
        style: `--sc:${x.meta.accent};flex-grow:${x.count}`,
        title: `${x.meta.label}: ${x.count}`,
      });
      this.spectrumSegs.push(seg);
      spectrum.appendChild(seg);
    }

    this.slashEl = h('i', 'va-title__slash', { text: '//' });
    this.ruleEl = h('div', 'va-title__rule');

    this.brandEl = h(
      'div',
      'va-title__brand',
      null,
      h(
        'div',
        'va-title__eye-row',
        null,
        h('span', 'va-title__eye', null, h('i', 'va-title__seal'), h('span', '', { text: 'CAVEAU 07 · ARCHIVIO COMPARATIVO' })),
        h('span', 'va-title__serial va-num', { text: `N° ${total}` }),
      ),
      h(
        'h1',
        'va-title__word',
        null,
        h('span', 'va-title__main', { text: 'VERSUS' }),
        h('span', 'va-title__subword', null, this.slashEl, h('span', '', { text: 'ARCHIVE' })),
      ),
      this.ruleEl,
      h(
        'div',
        'va-title__sub',
        null,
        h('div', 'va-title__sub-top', null, h('span', 'va-title__total', { text: `${total} schede sigillate` }), h('span', 'va-title__ed', { text: 'ED. KINETIC' })),
        spectrum,
        h('span', 'va-title__counts va-num', { text: countsText }),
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
    const wasHidden = this.el.classList.contains('va-hidden') || this.el.classList.contains('is-exiting');
    present(this.el, 'fade', { duration: 220 });
    if (wasHidden && !isCalm()) {
      this.brandEl.animate(
        [
          { opacity: 0, transform: 'translateX(-22px)', clipPath: 'inset(0 28% 0 0)' },
          { opacity: 1, transform: 'translateX(0)', clipPath: 'inset(0 0% 0 0)' },
        ],
        { duration: 380, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
      this.slashEl.animate(
        [
          { opacity: 0, transform: 'translateX(-10px) skewX(-16deg)' },
          { opacity: 1, transform: 'translateX(0) skewX(0deg)' },
        ],
        { duration: 340, delay: 90, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
      );
      this.ruleEl.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
        duration: 420,
        delay: 110,
        easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
        fill: 'backwards',
      });
      this.spectrumSegs.forEach((seg, i) => {
        seg.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
          duration: 320,
          delay: 150 + i * 45,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'backwards',
        });
      });
      staggerIn(this.menuItems, { x: -16, y: 0, scale: 1, duration: 300, step: 42, delay: 75 });
      this.footEl.animate(
        [
          { opacity: 0, transform: 'translateY(10px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 300, delay: 190, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
      );
    }
  }

  hide(immediate = false): void {
    void dismiss(this.el, 'curtain-x', { immediate, duration: 190 });
  }
}
