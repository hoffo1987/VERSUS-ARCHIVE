import { STAT_KEYS } from '../../config/categories';
import { RARITY_ORDER, type Rarity } from '../../config/rarity';
import { ROSTER, bestStat, searchRoster, type CharacterEntry, type Medium } from '../../data/roster';
import { formFactor } from '../../engine/formFactor';
import { isUnsealed } from '../../game/archiveRecord';
import { bioSeal, closeBio } from './Bio';
import { flag, h, setText, setVar } from './dom';
import { FIT, fitPending, prepareText } from './fit';
import { catIcon, icon } from './glyphs';
import { dismiss, isCalm, present } from './motion';
import { CAT_WORDS, MEDIUM_WORDS, RARITY_LOOK, catalogNo } from './vocab';
import { portraitSrc } from '../../data/portraitPaths';

interface StatBarRefs {
  row: HTMLDivElement;
  bar: HTMLElement;
  val: HTMLSpanElement;
}

/**
 * Right-hand panel width (px) — mirrors `.va-gallery` width + right inset in hud.css / phone.css. On a phone held
 * sideways it is the «Lastra» card (the grid covers the table anyway while browsing); upright the card sits below.
 */
function panelFootprint(): number {
  const vw = window.innerWidth || 1280;
  const form = formFactor();
  if (form === 'phone-portrait') return 0;
  if (form === 'phone-landscape') return Math.min(400, vw * 0.56) + 8;
  return Math.min(760, Math.max(360, vw * 0.44)) + 16;
}

const onPhone = (): boolean => formFactor() !== 'desktop';

/** «Sfoglia» (the grid) or «Lastra» (one character on the table). Only phones show them apart (phone.css). */
type GalleryView = 'browse' | 'focus';

/**
 * Archive (`.va-gallery`): the index stays on the right. On wide screens the character file sits below the 3D
 * preview, so selecting a portrait never displaces the grid. The thumbnails are built once and only re-attached
 * by the filter.
 *
 * On a phone the panel has two states (`data-view`): «Sfoglia» gives the grid the screen; a tap on a portrait plays
 * the entrance and turns the panel into «Lastra», a compact card under the slab with previous / next (keys or a
 * swipe) and the way back to the grid. The system back gesture walks the same way back (Lastra → Sfoglia → menu).
 */
export class Gallery {
  readonly el: HTMLDivElement;
  private readonly searchInput: HTMLInputElement;
  private readonly countEl: HTMLSpanElement;
  private readonly gridEl: HTMLDivElement;
  private readonly emptyEl: HTMLDivElement;
  private readonly mediumBtns = new Map<Medium | 'all', HTMLButtonElement>();
  private readonly rarityBtns = new Map<Rarity | 'all', HTMLButtonElement>();
  private readonly cardCache = new Map<string, HTMLButtonElement>();

  private readonly detail: HTMLDivElement;
  private readonly hintEl: HTMLParagraphElement;
  private readonly detBody: HTMLDivElement;
  private readonly detFace: HTMLImageElement;
  private readonly detPill: HTMLSpanElement;
  private readonly detName: HTMLDivElement;
  private readonly detSeries: HTMLDivElement;
  private readonly detOvr: HTMLButtonElement;
  private readonly detBars: StatBarRefs[] = [];
  private readonly sealNote: HTMLParagraphElement;
  private readonly replayBtn: HTMLButtonElement;
  private readonly inspectBtn: HTMLButtonElement;

  private readonly navWrap: HTMLDivElement;

  private filter: { medium: Medium | 'all'; rarity: Rarity | 'all'; q: string } = { medium: 'all', rarity: 'all', q: '' };
  private appliedFilter: typeof this.filter | null = null;
  /** the characters the filter shows, in grid order (previous / next walk it) */
  private list: readonly CharacterEntry[] = ROSTER;
  private selectedId: string | null = null;
  private playingEntry: CharacterEntry | null = null;
  private filterTimer = 0;
  private hoverTimer = 0;
  private view: GalleryView = 'browse';
  private gridScroll = 0;
  private isOpen = false;
  /** history entries pushed for the system back gesture (phones), and pops of our own to let pass */
  private histDepth = 0;
  private ownPops = 0;
  /**
   * «Lastra» asked for while one of our own `history.back()` calls is still on its way (back to the grid, then a
   * portrait tapped at once): the entry is pushed when that back has landed, or it would be pushed first and the back
   * would then take it away, leaving the history one step short.
   */
  private pushPending = false;
  private swipe: { id: number; x: number; y: number } | null = null;

  constructor(
    private readonly onClose: () => void,
    private readonly onPlay: (id: string) => void,
    private readonly onClickSfx: () => void,
    private readonly onInspect: () => void = () => {},
    private readonly onHover?: (id: string) => void,
  ) {
    const closeBtn = h(
      'button',
      'va-key va-key--ghost va-key--ink va-gallery__close',
      { type: 'button', 'data-close': '', title: 'Torna al menu (Esc)', 'aria-label': 'Torna al menu' },
      icon('back'),
      h('span', '', { text: 'Menu' }),
      h('kbd', '', { text: 'Esc' }),
    );
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      this.onClickSfx();
      this.onClose();
    });

    this.countEl = h('span', 'va-gallery__count', { text: `${ROSTER.length} personaggi` });
    this.searchInput = h('input', 'va-input va-gallery__search', {
      type: 'search',
      'data-q': '',
      placeholder: 'Nome o serie',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Cerca un personaggio',
    });
    this.searchInput.addEventListener('input', () => {
      window.clearTimeout(this.filterTimer);
      this.filter.q = this.searchInput.value;
      this.filterTimer = window.setTimeout(() => this.applyFilter(), 75);
    });
    // «Vai» on a phone keyboard: the results are already there, the keyboard goes away so the grid shows
    this.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && onPhone()) this.searchInput.blur();
    });

    const mediumRow = h('div', 'va-pills', { role: 'group', 'aria-label': 'Provenienza' });
    const mediums: [Medium | 'all', string][] = [['all', 'Tutti'], ...(Object.entries(MEDIUM_WORDS) as [Medium, string][])];
    for (const [key, label] of mediums) {
      const b = h('button', 'va-pill', { type: 'button', 'data-medium': key, text: label });
      b.addEventListener('click', () => {
        b.blur();
        this.onClickSfx();
        this.filter.medium = key;
        this.applyFilter();
      });
      this.mediumBtns.set(key, b);
      mediumRow.appendChild(b);
    }
    const rarityRow = h('div', 'va-pills', { role: 'group', 'aria-label': 'Rarità' });
    const rarities: [Rarity | 'all', string][] = [['all', 'Tutte'], ...RARITY_ORDER.map((r) => [r, RARITY_LOOK[r].label] as [Rarity, string])];
    for (const [key, label] of rarities) {
      const b = h('button', 'va-pill', { type: 'button', 'data-rarity': key }, key === 'all' ? null : h('i', 'va-pill__dot'), label);
      if (key !== 'all') setVar(b, '--rc', RARITY_LOOK[key].color);
      b.addEventListener('click', () => {
        b.blur();
        this.onClickSfx();
        this.filter.rarity = key;
        this.applyFilter();
      });
      this.rarityBtns.set(key, b);
      rarityRow.appendChild(b);
    }

    const head = h(
      'div',
      'va-gallery__head',
      null,
      h('div', 'va-gallery__top', null, closeBtn, h('div', 'va-gallery__titles', null, h('h2', 'va-gallery__title', { text: 'Archivio' }), this.countEl)),
      h('label', 'va-gallery__searchwrap', null, icon('search', 'va-ico va-gallery__searchico'), this.searchInput),
      // one block for both rows of pills: on a phone held upright they slide sideways on a single row
      h('div', 'va-gallery__filters', null, mediumRow, rarityRow),
    );

    this.gridEl = h('div', 'va-grid', { 'data-grid': '' });
    this.emptyEl = h('div', 'va-gallery__empty', { text: 'Nessun personaggio trovato' });

    // One set of listeners for the whole roster, including cards restored by a filter.
    this.gridEl.addEventListener('click', (e) => {
      const id = e.target instanceof Element ? e.target.closest<HTMLButtonElement>('.va-thumb')?.dataset.id : undefined;
      if (!id) return;
      this.onClickSfx();
      this.selectCard(id);
      this.onPlay(id);
      this.setView('focus');
    });
    if (this.onHover) {
      const scheduleHover = (e: Event) => {
        const id = e.target instanceof HTMLButtonElement ? e.target.dataset.id : undefined;
        if (!id) return;
        window.clearTimeout(this.hoverTimer);
        this.hoverTimer = window.setTimeout(() => this.onHover?.(id), 90);
      };
      // Neither event bubbles. Capture at the grid and ignore each button's image and label.
      this.gridEl.addEventListener('pointerenter', scheduleHover, true);
      this.gridEl.addEventListener('focus', scheduleHover, true);
    }

    for (const c of ROSTER) {
      const look = RARITY_LOOK[c.rarity];
      const card = h(
        'button',
        'va-thumb',
        { type: 'button', 'data-id': c.id, 'data-rarity-tier': c.rarity, style: `--rc:${look.color}`, 'aria-label': `${c.name}, ${look.label}` },
        h('img', 'va-thumb__img', { src: portraitSrc(c), alt: '', loading: 'lazy', decoding: 'async' }),
        h('span', 'va-thumb__name', { text: c.name }),
      );
      // Detached labels already contain the name. The fitter observes their first visible size.
      prepareText(card.lastElementChild as HTMLElement, c.name, { ...FIT.cell, short: c.short });
      this.cardCache.set(c.id, card);
      this.gridEl.appendChild(card);
    }

    /* selected character */
    this.hintEl = h('p', 'va-gallery__hint', { text: 'Scegli un personaggio per vederne l’entrata sul tavolo.' });
    this.detFace = h('img', 'va-gallery__face', { alt: '', decoding: 'async' });
    this.detPill = h('span', 'va-rpill');
    this.detName = h('div', 'va-gallery__name');
    this.detSeries = h('div', 'va-gallery__series');
    // the seal (OVR, or «?» while sealed) opens the character's file
    this.detOvr = bioSeal('va-seal va-num', () => this.playingEntry, () => this.onClickSfx());
    const bars = h('div', 'va-gallery__bars');
    for (let i = 0; i < 7; i++) {
      const fill = h('i', 'va-gbar__fill');
      const val = h('span', 'va-gbar__val va-num', { text: '0' });
      const row = h(
        'div',
        'va-gbar',
        { title: CAT_WORDS[i]! },
        h('span', 'va-gbar__ico', null, catIcon(i)),
        h('span', 'va-gbar__word', { text: CAT_WORDS[i]! }),
        h('span', 'va-gbar__track', null, fill),
        val,
      );
      this.detBars.push({ row, bar: fill, val });
      bars.appendChild(row);
    }
    this.sealNote = h('p', 'va-gallery__sealed va-hidden', {
      text: 'Le statistiche si sbloccano dopo il primo scontro del personaggio.',
    });
    this.replayBtn = h(
      'button',
      'va-key va-key--brass va-gallery__play',
      { type: 'button', 'data-replay': '', 'data-play': '', title: 'Guarda l’entrata', 'aria-label': 'Guarda l’entrata' },
      icon('play'),
      h('span', '', { text: 'Guarda l’entrata' }),
    );
    this.replayBtn.addEventListener('click', () => {
      this.replayBtn.blur();
      this.onClickSfx();
      if (this.playingEntry) this.onPlay(this.playingEntry.id);
    });
    this.inspectBtn = h(
      'button',
      'va-key va-gallery__inspect',
      { type: 'button', 'data-inspect-open': '', title: 'Porta la lastra vicino alla camera e ruotala (I)', 'aria-label': 'Ispeziona la lastra' },
      icon('orbit'),
      h('span', '', { text: 'Ispeziona' }),
      h('kbd', '', { text: 'I' }),
    );
    this.inspectBtn.addEventListener('click', () => {
      this.inspectBtn.blur();
      this.onClickSfx();
      this.onInspect();
    });

    /* «Lastra» on a phone: previous, back to the grid, next */
    const navKey = (cls: string, label: string, glyph: SVGSVGElement, text: string | null, run: () => void): HTMLButtonElement => {
      const b = h('button', `va-key ${cls}`, { type: 'button', 'aria-label': label }, glyph, text ? h('span', '', { text }) : null);
      b.addEventListener('click', () => {
        b.blur();
        run();
      });
      return b;
    };
    this.navWrap = h(
      'div',
      'va-gallery__nav',
      null,
      navKey('va-gallery__prev', 'Personaggio precedente', icon('chevron', 'va-ico va-ico--flip'), null, () => this.step(-1)),
      navKey('va-key--ink va-gallery__list', 'Torna a tutti i personaggi', icon('grid'), 'Tutti i personaggi', () => {
        this.onClickSfx();
        this.setView('browse');
      }),
      navKey('va-gallery__next', 'Personaggio successivo', icon('chevron'), null, () => this.step(1)),
    );

    this.detBody = h(
      'div',
      'va-gallery__det va-hidden',
      null,
      h(
        'div',
        'va-gallery__id',
        null,
        this.detFace,
        h('div', 'va-gallery__idtext', null, this.detPill, this.detName, this.detSeries),
        this.detOvr,
      ),
      bars,
      this.sealNote,
      h('div', 'va-gallery__det-act', null, this.replayBtn, this.inspectBtn),
      this.navWrap,
    );
    this.detail = h('div', 'va-gallery__detail', { 'data-detail': '' }, this.hintEl, this.detBody);
    // a sideways swipe on the card flips to the previous / next character (phones)
    this.detail.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'touch' || this.view !== 'focus') return;
      this.swipe = { id: e.pointerId, x: e.clientX, y: e.clientY };
    });
    this.detail.addEventListener('pointerup', (e) => {
      const sw = this.swipe;
      this.swipe = null;
      if (!sw || sw.id !== e.pointerId) return;
      const dx = e.clientX - sw.x;
      const dy = e.clientY - sw.y;
      if (Math.abs(dx) >= 56 && Math.abs(dy) < Math.abs(dx) * 0.6) this.step(dx < 0 ? 1 : -1);
    });
    this.detail.addEventListener('pointercancel', () => {
      this.swipe = null;
    });

    this.el = h(
      'div',
      'va-gallery va-plaque va-hidden',
      { 'aria-hidden': 'true', 'data-interactive': '', 'data-view': 'browse', role: 'region', 'aria-label': 'Archivio dei personaggi' },
      head,
      this.detail,
    );
    this.el.inert = true;
  }

  /**
   * «Sfoglia» ↔ «Lastra» (they look apart on phones only). `fromHistory`: the system back gesture asked for it, so
   * no history entry is pushed or popped here.
   */
  private setView(view: GalleryView, fromHistory = false): void {
    if (view === this.view) return;
    if (view === 'focus') this.gridScroll = this.gridEl.scrollTop;
    this.view = view;
    this.el.dataset.view = view;
    if (!onPhone() || !this.isOpen) return;
    if (!fromHistory) {
      if (view === 'focus') {
        if (this.ownPops > 0) this.pushPending = true;
        else this.pushFocus();
      } else if (this.pushPending) {
        // the «Lastra» entry was never pushed: nothing to take back
        this.pushPending = false;
      } else if (this.histDepth > 1) {
        this.histDepth--;
        this.ownPops++;
        history.back();
      }
    }
    if (view === 'focus') {
      closeBio();
      present(this.el, 'dock-up', { force: true, duration: 260 });
      return;
    }
    closeBio();
    present(this.el, 'dock-up', { force: true, duration: 280 });
    // the grid comes back where it was, the character just seen in view
    this.gridEl.scrollTop = this.gridScroll;
    const on = this.selectedId ? this.cardCache.get(this.selectedId) : undefined;
    if (on?.isConnected) on.scrollIntoView({ block: 'nearest' });
  }

  /** Previous / next character of the filtered list (wraps round). */
  private step(dir: 1 | -1): void {
    const n = this.list.length;
    if (n === 0) return;
    const i = this.list.findIndex((c) => c.id === this.selectedId);
    const next = this.list[i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n]!;
    this.onClickSfx();
    this.selectCard(next.id);
    this.onPlay(next.id);
  }

  private pushFocus(): void {
    history.pushState({ vaArchive: 'lastra' }, '');
    this.histDepth++;
  }

  /** The system back gesture (phones): Lastra → Sfoglia → menu. */
  private readonly onPopState = (): void => {
    if (this.ownPops > 0) {
      this.ownPops--;
      if (this.ownPops === 0 && this.pushPending) {
        this.pushPending = false;
        if (this.isOpen && this.view === 'focus') this.pushFocus();
      }
      return;
    }
    if (!this.isOpen || this.histDepth === 0) return;
    this.histDepth--;
    if (this.view === 'focus') {
      this.onClickSfx();
      this.setView('browse', true);
      return;
    }
    this.onClickSfx();
    this.onClose();
  };

  /** Lens shift that centres the table in the space left free by the panel (negative = scene moves left). */
  shift(): number {
    const vw = Math.max(1, window.innerWidth || 1280);
    return -panelFootprint() / vw / 2;
  }

  open(): void {
    // opened again while open: back to the grid first, so the history keeps one entry for it
    if (this.isOpen) this.setView('browse');
    this.view = 'browse';
    this.el.dataset.view = 'browse';
    // Reopening starts with an empty pedestal. Keep the filters, not the previous slab's controls.
    this.playingEntry = null;
    this.selectCard(null);
    flag(this.hintEl, 'va-hidden', false);
    flag(this.detBody, 'va-hidden', true);
    this.gridScroll = 0;
    this.applyFilter();
    // The full index was assembled off-document alongside the cards. Attach it as one subtree
    // on first use, keeping the lazy images out of the landing page until then.
    if (!this.gridEl.parentNode) this.el.insertBefore(this.gridEl, this.detail);
    else this.gridEl.scrollTop = 0;
    present(this.el, formFactor() === 'phone-portrait' ? 'dock-up' : 'slide-right', { duration: 340 });
    if (!this.isOpen && onPhone()) {
      window.addEventListener('popstate', this.onPopState);
      history.pushState({ vaArchive: 'sfoglia' }, '');
      this.histDepth = 1;
    }
    this.isOpen = true;
  }

  close(immediate = false): void {
    closeBio();
    window.clearTimeout(this.filterTimer);
    window.clearTimeout(this.hoverTimer);
    if (this.isOpen) {
      this.isOpen = false;
      // leave the history as it was before the archive opened (the back gesture then leaves the page as usual)
      window.removeEventListener('popstate', this.onPopState);
      if (this.histDepth > 0) {
        const n = this.histDepth;
        this.histDepth = 0;
        this.ownPops = 0;
        history.go(-n);
      }
      this.pushPending = false;
    }
    void dismiss(this.el, formFactor() === 'phone-portrait' ? 'dock-up' : 'slide-right', { immediate, duration: 200 });
  }

  showPlaying(c: CharacterEntry): void {
    if (this.playingEntry?.id !== c.id) closeBio();
    this.playingEntry = c;
    this.selectCard(c.id);
    const look = RARITY_LOOK[c.rarity];
    // the file opens only once the character has fought in a showdown on this device
    const sealed = !isUnsealed(c.id);
    const best = sealed ? null : bestStat(c);

    setVar(this.detail, '--rc', look.color);
    this.detFace.src = portraitSrc(c);
    setText(this.detPill, look.label);
    this.detPill.dataset.rarity = c.rarity;
    prepareText(this.detName, c.name, { ...FIT.heading, short: c.short });
    const series = h('span', 'va-gallery__series-name');
    this.detSeries.replaceChildren(h('span', 'va-code', { text: `Nº ${catalogNo(c.id)} ·` }), series);
    prepareText(series, c.series, FIT.cell);
    setText(this.detOvr, sealed ? '?' : String(c.overall));
    flag(this.detOvr, 'is-sealed', sealed);
    this.detOvr.title = sealed ? 'Fascicolo del personaggio (valori sigillati)' : `Fascicolo · valore complessivo ${c.overall}`;
    this.detOvr.setAttribute('aria-label', `Fascicolo di ${c.name}`);
    flag(this.sealNote, 'va-hidden', !sealed);

    STAT_KEYS.forEach((k, i) => {
      const ref = this.detBars[i]!;
      const v = sealed ? 0 : c.stats[k];
      const frac = sealed ? 0 : Math.max(0.04, v / 100);
      flag(ref.row, 'is-sealed', sealed);
      ref.bar.style.transform = `scaleX(${frac.toFixed(3)})`;
      if (!isCalm() && !sealed) {
        ref.bar.animate([{ transform: 'scaleX(0)' }, { transform: `scaleX(${frac.toFixed(3)})` }], {
          duration: 360,
          delay: i * 30,
          easing: 'cubic-bezier(0.34, 1.32, 0.64, 1)',
          fill: 'backwards',
        });
      }
      setText(ref.val, sealed ? '?' : String(v));
      flag(ref.row, 'is-best', k === best);
    });

    const wasHidden = this.detBody.classList.contains('va-hidden');
    flag(this.hintEl, 'va-hidden', true);
    flag(this.detBody, 'va-hidden', false);
    fitPending(this.detBody);
    if (wasHidden && !isCalm()) {
      this.detBody.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], {
        duration: 320,
        easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)',
      });
    }
  }

  private selectCard(id: string | null): void {
    if (id === this.selectedId) return;
    if (this.selectedId) {
      const prev = this.cardCache.get(this.selectedId);
      if (prev) {
        flag(prev, 'is-on', false);
        prev.removeAttribute('aria-pressed');
      }
    }
    this.selectedId = id;
    if (!id) return;
    const next = this.cardCache.get(id);
    if (next) {
      flag(next, 'is-on', true);
      next.setAttribute('aria-pressed', 'true');
    }
  }

  private applyFilter(): void {
    const prev = this.appliedFilter;
    const { medium, rarity, q } = this.filter;
    // Reopening, repeating a click or flushing a pending search must not detach 602 images.
    if (prev && prev.medium === medium && prev.rarity === rarity && prev.q === q) return;
    this.appliedFilter = { medium, rarity, q };
    if (prev?.medium !== medium) {
      for (const [k, btn] of this.mediumBtns) {
        flag(btn, 'is-on', k === medium);
        btn.setAttribute('aria-pressed', String(k === medium));
      }
    }
    if (prev?.rarity !== rarity) {
      for (const [k, btn] of this.rarityBtns) {
        flag(btn, 'is-on', k === rarity);
        btn.setAttribute('aria-pressed', String(k === rarity));
      }
    }
    const matches = q.trim() ? searchRoster(q) : ROSTER;
    const list = medium === 'all' && rarity === 'all' ? matches
      : matches.filter((c) => (medium === 'all' || c.medium === medium) && (rarity === 'all' || c.rarity === rarity));
    if (list === this.list || (list.length === this.list.length && list.every((c, i) => c === this.list[i]))) return;
    this.list = list;
    setText(this.countEl, list.length === 1 ? '1 personaggio' : `${list.length} personaggi`);
    if (list.length === 0) {
      this.gridEl.replaceChildren(this.emptyEl);
      return;
    }
    this.gridEl.replaceChildren(...list.map((c) => this.cardCache.get(c.id)!));
  }
}
