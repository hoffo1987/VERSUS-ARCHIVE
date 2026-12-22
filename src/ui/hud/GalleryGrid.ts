import { portraitFrame } from '../../data/portraitFrames';
import { getCharacter, portraitSrc, type CharacterEntry } from '../../data/roster';
import { CardPlay } from './cardPlay';
import { h } from './dom';
import { batchFits, FIT, fitText, prepareText } from './fit';
import { icon } from './glyphs';
import { inputModality } from './input';
import { RARITY_LOOK } from './vocab';

/**
 * Keep a native button per result for scrolling, keyboard navigation and assistive technology.
 * The fixed-size slots only need their picture and name fitting as they approach the viewport.
 */
export class GalleryGrid {
  readonly el = h('div', 'va-grid', { 'data-grid': '', role: 'group', 'aria-label': 'Personaggi', tabindex: -1 });
  private readonly empty = h('div', 'va-gallery__empty', null, icon('cards'), h('p', '', { text: 'Nessun personaggio trovato' }));
  private readonly cards = new Map<string, HTMLButtonElement>();
  private readonly observer: IntersectionObserver | null;
  // Keep the native buttons and a short scroll-back buffer. Six hundred decoded
  // thumbnails can otherwise occupy ~180 MiB after browsing the full archive.
  private readonly offscreen = new Set<Element>();
  private visible: HTMLButtonElement[] = [];
  private selected: HTMLButtonElement | null = null;
  private tabStop: HTMLButtonElement | null = null;
  private hoverTimer = 0;
  private readonly play = new CardPlay(this.el, () => this.visible);

  constructor(onChoose: (id: string) => void, onHover?: (id: string) => void, onReset?: () => void) {
    if (onReset) {
      const reset = h('button', 'va-gallery__reset', { type: 'button', text: 'Azzera filtri' });
      reset.addEventListener('click', onReset);
      this.empty.appendChild(reset);
    }

    this.observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
      batchFits(() => {
        for (const { target, isIntersecting } of entries) {
          if (!isIntersecting || target.parentElement !== this.el || !target.isConnected) {
            if (target.firstChild) this.offscreen.add(target);
            continue;
          }
          this.offscreen.delete(target);
          if (target.firstChild) continue;
          const c = getCharacter((target as HTMLButtonElement).dataset.id!);
          if (c) this.load(target, c);
        }
        for (const card of this.offscreen) {
          if (this.offscreen.size <= 48) break;
          this.offscreen.delete(card);
          card.replaceChildren();
        }
      });
    }, { root: this.el, rootMargin: '180px 0px' });

    this.el.addEventListener('click', (e) => {
      const id = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.va-thumb')?.dataset.id : undefined;
      if (!id) return;
      this.cancelHover();
      this.select(id);
      onChoose(id);
    });
    this.el.addEventListener('keydown', (e) => this.navigate(e));

    const schedule = (card: HTMLButtonElement): void => {
      this.cancelHover();
      if (onHover && card !== this.selected) this.hoverTimer = window.setTimeout(() => onHover(card.dataset.id!), 90);
    };
    this.el.addEventListener('focusin', (e) => {
      if (!(e.target instanceof HTMLButtonElement && e.target.dataset.id)) return;
      this.setTabStop(e.target);
      if (inputModality() === 'keyboard') schedule(e.target);
    });
    if (onHover) {
      this.el.addEventListener('focusout', () => this.cancelHover());
      // Capture the button's own entry/exit. Crossing its label or picture keeps the timer running.
      this.el.addEventListener('pointerenter', (e) => {
        if (e.pointerType !== 'touch' && e.target instanceof HTMLButtonElement && e.target.dataset.id) schedule(e.target);
      }, true);
      this.el.addEventListener('pointerleave', (e) => {
        if (e.target instanceof HTMLButtonElement) this.cancelHover();
      }, true);
    }
  }

  private cardFor(c: CharacterEntry): HTMLButtonElement {
    const cached = this.cards.get(c.id);
    if (cached) return cached;
    const look = RARITY_LOOK[c.rarity];
    const card = h(
      'button',
      'va-thumb',
      {
        type: 'button', tabindex: -1, 'data-id': c.id, 'data-rarity-tier': c.rarity, style: `--rc:${look.color}`,
        'aria-label': `${c.name}, ${look.label}`, 'aria-pressed': 'false',
      },
    );
    // a die-cut can step out of its window; a full scene stays in it
    if (portraitFrame(c.id)?.bg !== 1) card.dataset.cut = '';
    this.cards.set(c.id, card);
    if (this.observer) this.observer.observe(card);
    else this.load(card, c);
    return card;
  }

  private load(card: Element, c: CharacterEntry): void {
    const label = h('span', 'va-thumb__name', { text: c.name });
    card.append(h('img', 'va-thumb__img', { src: portraitSrc(c), alt: '', loading: 'lazy', decoding: 'async' }), label);
    // Fit a newly visible batch together. Without IntersectionObserver the cards
    // are still detached here, so let the shared ResizeObserver fit them on show.
    const fit = this.observer ? fitText : prepareText;
    fit(label, c.name, { ...FIT.cell, short: c.short });
  }

  filter(list: readonly CharacterEntry[]): void {
    this.cancelHover();
    const next = list.map((c) => this.cardFor(c));
    if (this.el.firstChild && next.length === this.visible.length && next.every((card, i) => card === this.visible[i])) return;
    const before = this.play.read();
    this.visible = next;
    if (next.length) this.el.replaceChildren(...next);
    else this.el.replaceChildren(this.empty);
    this.el.scrollTop = 0;
    this.play.deal(before);
    this.setTabStop(this.selected?.parentElement === this.el ? this.selected : next[0] ?? null);
  }

  /** Deal the whole drawer, `wait` ms after the archive opens. */
  deal(wait: number): void {
    this.play.deal(undefined, wait);
  }

  select(id: string | null): void {
    const card = id ? this.cards.get(id) ?? null : null;
    if (this.selected === card) return;
    this.selected?.classList.remove('is-on');
    this.selected?.setAttribute('aria-pressed', 'false');
    this.selected = card;
    card?.classList.add('is-on');
    card?.setAttribute('aria-pressed', 'true');
    this.setTabStop(card?.parentElement === this.el ? card : this.visible[0] ?? null);
  }

  revealSelection(): void {
    if (this.selected?.isConnected && this.selected.parentElement === this.el) {
      this.selected.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }
  }

  cancelHover(): void {
    window.clearTimeout(this.hoverTimer);
    this.hoverTimer = 0;
  }

  private setTabStop(card: HTMLButtonElement | null): void {
    if (this.tabStop === card) return;
    if (this.tabStop) this.tabStop.tabIndex = -1;
    this.tabStop = card;
    if (card) card.tabIndex = 0;
  }

  private navigate(e: KeyboardEvent): void {
    if (e.altKey || e.ctrlKey || e.metaKey || !(e.target instanceof HTMLButtonElement)) return;
    const i = this.visible.indexOf(e.target);
    if (i < 0) return;
    const last = this.visible.length - 1;
    let dest: number;
    switch (e.key) {
      case 'Home': dest = 0; break;
      case 'End': dest = last; break;
      case 'ArrowLeft': dest = Math.max(0, i - 1); break;
      case 'ArrowRight': dest = Math.min(last, i + 1); break;
      case 'ArrowUp':
      case 'ArrowDown': {
        // The resolved CSS tracks follow resizing, rotation and the phone column rules.
        const cols = getComputedStyle(this.el).gridTemplateColumns.split(/\s+/).length;
        const row = i - i % cols;
        if (e.key === 'ArrowUp') dest = row > 0 ? i - cols : i;
        else dest = row + cols <= last ? Math.min(last, i + cols) : i;
        break;
      }
      default: return; // native button activation, and the director's entrance skip
    }
    e.preventDefault();
    if (dest !== i) this.visible[dest]!.focus();
  }
}
