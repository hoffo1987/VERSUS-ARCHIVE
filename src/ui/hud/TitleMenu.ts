import { ROSTER } from '../../data/roster';
import './css/formats.css';
import { formFactor } from '../../engine/formFactor';
import type { MatchMode } from '../../game/types';
import { h } from './dom';
import { icon, inkIcon, type IconName } from './glyphs';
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

/** What a menu entry points at: the table answers in 3D while the pointer (or the focus) is on it. */
export type TitleCue = 'pvp' | 'cpu' | 'online' | 'gallery';
type Selection = { button: HTMLButtonElement; cue: TitleCue | null };

export interface TitleCallbacks {
  onStart: (mode: MatchMode) => void;
  onOnline: () => void;
  onGallery: () => void;
  onLocal: () => void;
  onManual?: (open: boolean) => void;
  onCue?: (cue: TitleCue | null, button: HTMLButtonElement | null) => void;
}

/**
 * Title (`.va-title`): the left third of the screen, the rest is the 3D attract camera.
 * Logo, one subtitle line, four plaque buttons (icon, title, sub-line; the one under the pointer cues the table,
 * `onCue`), a small «Come si gioca» key.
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
  private choose: ((index: number) => void) | null = null;
  private labels: { name: string; caption: Node[] }[] = [];
  readonly tabs = h('div', 'va-title__tabs va-hidden', { role: 'group', 'aria-label': 'Gruppi di modalità' });
  private readonly plaqued: readonly HTMLButtonElement[];
  private howtoOpen = false;
  private pointer: Selection | null = null;
  private focus: Selection | null = null;
  private selected: Selection | null = null;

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
      h('p', 'va-title__sub', { text: `${ROSTER.length} leggende · da 1 a 10 giocatori` }),
    );

    const mkItem = (
      ic: IconName,
      title: string,
      sub: string,
      attrs: Record<string, string | boolean>,
      onClick: () => void,
      cue: TitleCue,
      primary = false,
    ): HTMLButtonElement => {
      const btn = h(
        'button',
        `va-plaque-btn${primary ? ' is-primary' : ''}`,
        { type: 'button', ...attrs },
        // the print (on a computer screen it is laid on the menu's 3D plaque, see instruments/TitlePlaques)
        h(
          'span',
          'va-plaque-btn__face',
          { 'data-print': '' },
          h('span', 'va-plaque-btn__seal', { 'data-miniature': '', 'aria-hidden': 'true' }, inkIcon(ic)),
          h('span', 'va-plaque-btn__text', null, h('span', 'va-plaque-btn__title', { text: title }), h('span', 'va-plaque-btn__sub', { text: sub })),
          inkIcon('chevron', 'va-ico va-plaque-btn__chev'),
        ),
      );
      btn.addEventListener('click', () => {
        btn.blur();
        if (this.choose) return this.choose(this.menuItems.indexOf(btn));
        if (cue !== 'gallery') this.onClickSfx();
        onClick();
      });
      this.watch({ button: btn, cue });
      this.menuItems.push(btn);
      return btn;
    };

    this.menuEl = h(
      'nav',
      'va-title__menu',
      { 'aria-label': 'Modalità di gioco' },
      mkItem('duo', 'In locale', 'Da 1 a 10 sullo stesso PC', { 'data-mode': 'pvp' }, () => this.cb.onLocal(), 'pvp', true),
      mkItem('chip', 'Contro la CPU', 'Una partita da solo', { 'data-mode': 'cpu' }, () => this.cb.onStart('cpu'), 'cpu'),
      mkItem('globe', 'Online con amici', 'Crea o entra · 2–10 giocatori', { 'data-online': true }, () => this.cb.onOnline(), 'online'),
      mkItem('archive', 'Archivio', 'Tutti i personaggi', { 'data-gallery': true }, () => this.cb.onGallery(), 'gallery'),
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
      { type: 'button', 'data-howto': '', 'aria-label': 'Come si gioca · Classica e Online con amici' },
      h(
        'span',
        'va-title__how-face',
        { 'data-print': '' },
        h('span', 'va-title__book', { 'data-miniature': '', 'aria-hidden': 'true' }),
        h('span', 'va-title__how-head', null, icon('help'), h('span', '', { text: 'Come si gioca' }), icon('chevron', 'va-ico va-title__how-chev')),
        steps,
      ),
    );
    this.howtoBtn.addEventListener('click', () => {
      this.howtoBtn.blur();
      if (this.choose) return this.choose(4);
      this.openHowTo();
    });
    this.watch({ button: this.howtoBtn, cue: null });
    this.footEl = h('div', 'va-title__foot', null, this.howtoBtn);
    this.plaqued = [...this.menuItems, this.howtoBtn];

    this.brandEl.append(this.tabs);
    this.el = h('div', 'va-title va-hidden', { 'aria-hidden': 'true' }, this.brandEl, this.menuEl, this.footEl);
    this.labels = this.plaqued.map(button => ({
      name: this.nameOf(button).textContent!,
      caption: Array.from(this.captionOf(button).childNodes),
    }));
    this.el.inert = true;

    const card = h('div', 'va-howto__card va-plaque va-plaque--rule', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Come si gioca' });
    card.appendChild(buildHowTo(() => this.closeHowTo(), 'Ho capito', {
      click: this.onClickSfx, open: () => { this.onClickSfx(); this.cb.onOnline(); },
    }));
    this.howtoEl = h('div', 'va-howto va-hidden', { 'aria-hidden': 'true', 'data-interactive': '' }, card);
    this.howtoEl.inert = true;
    this.howtoEl.addEventListener('click', (e) => {
      if (e.target === this.howtoEl) this.closeHowTo();
    });
    window.addEventListener(
      'keydown',
      (e) => {
        if (!this.howtoOpen) return;
        if (e.key === 'Tab') {
          const keys = [...card.querySelectorAll<HTMLButtonElement>('button:not(.va-hidden):enabled')];
          const i = keys.findIndex(k => k === document.activeElement);
          e.preventDefault();
          keys[(i + keys.length + (e.shiftKey ? -1 : 1)) % keys.length]?.focus();
          return;
        }
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopImmediatePropagation();
        this.closeHowTo();
      },
      true,
    );
  }

  /** The index's buttons, then «Come si gioca» (the 3D plaques sit where these are). */
  get items(): readonly HTMLButtonElement[] {
    return this.plaqued;
  }

  /** One selection for the drawer, lamp and pedestal. The last input takes over,
   * even when a different key still has focus underneath the pointer. */
  private watch(item: Selection): void {
    const { button } = item;
    button.addEventListener('pointerenter', () => {
      this.pointer = item;
      this.select(item);
    });
    button.addEventListener('focus', () => {
      this.focus = item;
      this.select(item);
    });
    button.addEventListener('pointerleave', () => {
      if (this.pointer === item) this.pointer = null;
      if (this.selected === item) this.select(this.focus);
    });
    button.addEventListener('blur', () => {
      if (this.focus === item) this.focus = null;
      if (this.selected === item) this.select(this.pointer);
    });
  }

  private select(item: Selection | null): void {
    if (item === this.selected) return;
    this.selected = item;
    this.cb.onCue?.(this.choose ? null : item?.cue ?? null, item?.button ?? null);
  }

  private nameOf(button: HTMLButtonElement): HTMLElement {
    return button.querySelector('.va-plaque-btn__title, .va-title__how-head > span')!;
  }

  private captionOf(button: HTMLButtonElement): HTMLElement {
    return button.querySelector('.va-plaque-btn__sub, .va-title__steps')!;
  }

  /** Re-engrave the five physical drawers without replacing the surfaces tracked by TitlePlaques. */
  drawers(entries: { id: string; name: string; caption: string; unavailable?: boolean }[], selected: string, choose: (index: number) => void): void {
    this.choose = choose;
    this.el.classList.add('va-title--lobby');
    this.tabs.classList.remove('va-hidden');
    this.plaqued.forEach((b, i) => {
      const row = entries[i]!;
      b.disabled = !!row.unavailable;
      b.setAttribute('aria-pressed', String(row.id === selected));
      b.setAttribute('aria-label', row.name + ', ' + row.caption);
      if (b.dataset.format === row.id && this.captionOf(b).textContent === row.caption) return;
      b.dataset.format = row.id;
      const name = this.nameOf(b);
      name.textContent = row.name;
      const caption = this.captionOf(b);
      caption.textContent = row.caption;
      if (!isCalm()) for (const part of [name, caption]) part.animate(
        [{ opacity: 0, translate: '0 -45%' }, { opacity: 1, translate: '0 0' }],
        { duration: 230, delay: i * 31, easing: 'cubic-bezier(.15,.83,.3,1)', fill: 'backwards' });
    });
  }

  lockDrawers(locked: boolean): void {
    this.tabs.inert = this.menuEl.inert = this.footEl.inert = locked;
  }

  restoreDrawers(): void {
    if (!this.choose) return;
    this.choose = null;
    this.lockDrawers(false);
    this.el.classList.remove('va-title--lobby');
    this.tabs.classList.add('va-hidden');
    this.plaqued.forEach((b, i) => {
      b.disabled = false;
      delete b.dataset.format;
      b.removeAttribute('aria-pressed');
      b.removeAttribute('aria-label');
      this.nameOf(b).textContent = this.labels[i]!.name;
      this.captionOf(b).replaceChildren(...this.labels[i]!.caption);
    });
    this.howtoBtn.setAttribute('aria-label', 'Come si gioca · Classica e Online con amici');
  }

  openHowTo(): void {
    if (this.howtoOpen) return;
    this.howtoOpen = true;
    this.cb.onManual?.(true);
    present(this.howtoEl, 'fade', { duration: 180 });
    const card = this.howtoEl.firstElementChild as HTMLElement | null;
    if (card && !isCalm()) {
      card.animate(
        [
          { opacity: 0, transform: 'translateY(24px) scale(0.97)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 380, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)' },
      );
      staggerIn(card.querySelectorAll<HTMLElement>('.va-howto__step'), { y: 12, step: 60, delay: 80 });
    }
    requestAnimationFrame(() => this.howtoEl.querySelector<HTMLButtonElement>('[data-howto-close]')?.focus({ preventScroll: true }));
  }

  closeHowTo(): void {
    if (!this.howtoOpen) return;
    this.howtoOpen = false;
    this.cb.onManual?.(false);
    this.howtoBtn.focus({preventScroll:true});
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
        { duration: 420, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)' },
      );
      // on a computer screen the buttons are plaques of the scene, which make their own entrance
      if (formFactor() === 'desktop') return;
      staggerIn(this.menuItems, { x: -28, y: 0, scale: 1, duration: 380, step: 55, delay: 110 });
      this.footEl.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, delay: 300, easing: 'ease-out', fill: 'backwards' });
    }
  }

  hide(immediate = false): void {
    this.pointer = this.focus = null;
    this.select(null);
    this.closeHowTo();
    void dismiss(this.el, 'curtain-x', { immediate, duration: 190 });
  }
}
