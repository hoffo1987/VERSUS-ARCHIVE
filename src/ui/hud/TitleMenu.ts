import { ROSTER } from '../../data/roster';
import type { MatchMode } from '../../game/types';
import { h } from './dom';
import { icon, type IconName } from './glyphs';
import { buildHowTo } from './HowTo';
import { dismiss, isCalm, present, staggerIn } from './motion';

/**
 * The archive's seal beside the logo: a small round rubber-stamp impression whose ring of text turns slowly
 * (still under prefers-reduced-motion). Static markup, built once.
 */
function archiveSeal(): HTMLElement {
  const el = h('div', 'va-title__seal', { 'aria-hidden': 'true' });
  const ring = `ARCHIVIO MULTIVERSALE · ${ROSTER.length} SCHEDE · VERSUS · `;
  el.innerHTML =
    '<svg viewBox="0 0 120 120">' +
    '<defs><path id="va-seal-ring" d="M60,60 m-45,0 a45,45 0 1,1 90,0 a45,45 0 1,1 -90,0"/></defs>' +
    '<circle cx="60" cy="60" r="57" class="va-title__seal-rim"/>' +
    '<circle cx="60" cy="60" r="34" class="va-title__seal-rim is-inner"/>' +
    `<g class="va-title__seal-turn"><text><textPath href="#va-seal-ring" textLength="282">${ring}</textPath></text></g>` +
    '<text x="60" y="60" class="va-title__seal-vs">VS</text>' +
    '</svg>';
  return el;
}

export interface TitleCallbacks {
  onStart: (mode: MatchMode) => void;
  onOnline: () => void;
  onGallery: () => void;
}

/**
 * Title (`.va-title`): the left third of the screen, the rest is the 3D attract camera.
 * Logo, one subtitle line, four ivory plaque buttons (title + sub-line + icon), a small «Come si gioca» text key.
 */
export class TitleMenu {
  readonly el: HTMLDivElement;
  readonly brandEl: HTMLDivElement;
  readonly menuEl: HTMLElement;
  readonly footEl: HTMLDivElement;
  /** the «Come si gioca» overlay (a sibling of `.va-title` under `.va-hud`) */
  readonly howtoEl: HTMLDivElement;
  private readonly menuItems: HTMLButtonElement[] = [];
  private readonly howtoBtn: HTMLButtonElement;
  private howtoOpen = false;

  constructor(private readonly cb: TitleCallbacks, private readonly onClickSfx: () => void) {
    this.brandEl = h(
      'div',
      'va-title__brand',
      null,
      h(
        'h1',
        'va-title__logo',
        { 'aria-label': 'Versus Archive' },
        h('span', 'va-title__word is-first', null, 'VERSUS', archiveSeal()),
        h(
          'span',
          'va-title__word',
          null,
          // one slash per player: vermilion, cobalt
          h('span', 'va-title__slash', null, h('i', 'is-p1', { text: '/' }), h('i', 'is-p2', { text: '/' })),
          h('span', '', { text: 'ARCHIVE' }),
        ),
      ),
      h('p', 'va-title__sub', { text: `Draft 1 contro 1 tra ${ROSTER.length} leggende` }),
    );

    const mkItem = (
      ic: IconName,
      title: string,
      sub: string,
      attrs: Record<string, string | boolean>,
      onClick: () => void,
      primary = false,
    ): HTMLButtonElement => {
      const btn = h(
        'button',
        `va-plaque-btn${primary ? ' is-primary' : ''}`,
        { type: 'button', ...attrs },
        h('span', 'va-plaque-btn__seal', null, icon(ic)),
        h('span', 'va-plaque-btn__text', null, h('span', 'va-plaque-btn__title', { text: title }), h('span', 'va-plaque-btn__sub', { text: sub })),
        icon('chevron', 'va-ico va-plaque-btn__chev'),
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
      mkItem('duo', 'Gioca in due', 'Stesso schermo, a turno', { 'data-mode': 'pvp' }, () => this.cb.onStart('pvp'), true),
      mkItem('chip', 'Contro la CPU', 'Una partita da solo', { 'data-mode': 'cpu' }, () => this.cb.onStart('cpu')),
      mkItem('globe', 'Online con un amico', 'Stanza con codice', { 'data-online': true }, () => this.cb.onOnline()),
      mkItem('archive', 'Archivio', 'Tutti i personaggi', { 'data-gallery': true }, () => this.cb.onGallery()),
    );

    const stepWords: [IconName, string][] = [
      ['cards', 'Pesca'],
      ['place', 'Piazza'],
      ['trophy', 'Sfida'],
    ];
    const steps = h('span', 'va-title__steps', { 'aria-hidden': 'true' });
    stepWords.forEach(([ic, word], i) => {
      if (i > 0) steps.appendChild(icon('chevron', 'va-ico va-title__arrow'));
      steps.appendChild(h('span', 'va-title__step', null, h('span', 'va-title__stepseal', null, icon(ic)), h('span', 'va-title__stepword', { text: word })));
    });
    this.howtoBtn = h(
      'button',
      'va-title__how va-plaque',
      { type: 'button', 'data-howto': '', 'aria-label': 'Come si gioca: pesca, piazza, sfida' },
      h('span', 'va-title__how-head', null, icon('help'), h('span', '', { text: 'Come si gioca' }), icon('chevron', 'va-ico va-title__how-chev')),
      steps,
    );
    this.howtoBtn.addEventListener('click', () => {
      this.howtoBtn.blur();
      this.onClickSfx();
      this.openHowTo();
    });
    this.footEl = h('div', 'va-title__foot', null, this.howtoBtn);

    this.el = h('div', 'va-title va-hidden', { 'aria-hidden': 'true' }, this.brandEl, this.menuEl, this.footEl);
    this.el.inert = true;

    const card = h('div', 'va-howto__card va-plaque va-plaque--rule', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Come si gioca' });
    card.appendChild(
      buildHowTo(() => {
        this.onClickSfx();
        this.closeHowTo();
      }),
    );
    this.howtoEl = h('div', 'va-howto va-hidden', { 'aria-hidden': 'true', 'data-interactive': '' }, card);
    this.howtoEl.inert = true;
    this.howtoEl.addEventListener('click', (e) => {
      if (e.target === this.howtoEl) this.closeHowTo();
    });
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.howtoOpen || e.key !== 'Escape') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.closeHowTo();
      },
      true,
    );
  }

  openHowTo(): void {
    this.howtoOpen = true;
    present(this.howtoEl, 'fade', { duration: 180 });
    const card = this.howtoEl.firstElementChild as HTMLElement | null;
    if (card && !isCalm()) {
      card.animate(
        [
          { opacity: 0, transform: 'translateY(24px) scale(0.97)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 380, easing: 'cubic-bezier(0.34, 1.42, 0.64, 1)' },
      );
      staggerIn(card.querySelectorAll<HTMLElement>('.va-howto__step'), { y: 12, step: 60, delay: 80 });
    }
    requestAnimationFrame(() => this.howtoEl.querySelector<HTMLButtonElement>('[data-howto-close]')?.focus({ preventScroll: true }));
  }

  closeHowTo(): void {
    if (!this.howtoOpen) return;
    this.howtoOpen = false;
    void dismiss(this.howtoEl, 'fade', { duration: 150 });
  }

  show(): void {
    const wasHidden = this.el.classList.contains('va-hidden') || this.el.classList.contains('is-exiting');
    present(this.el, 'fade', { duration: 200 });
    if (wasHidden && !isCalm()) {
      this.brandEl.animate(
        [
          { opacity: 0, transform: 'translateY(-14px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 420, easing: 'cubic-bezier(0.34, 1.42, 0.64, 1)' },
      );
      staggerIn(this.menuItems, { x: -22, y: 0, scale: 1, duration: 360, step: 45, delay: 90 });
      this.footEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 300, easing: 'ease-out', fill: 'backwards' });
    }
  }

  hide(immediate = false): void {
    this.closeHowTo();
    void dismiss(this.el, 'curtain-x', { immediate, duration: 190 });
  }
}
