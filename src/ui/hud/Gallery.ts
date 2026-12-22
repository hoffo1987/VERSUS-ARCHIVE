import { STAT_KEYS } from '../../config/categories';
import { RARITY_ORDER, type Rarity } from '../../config/rarity';
import { ROSTER, bestStat, searchRoster, type CharacterEntry, type Medium } from '../../data/roster';
import { formFactor } from '../../engine/formFactor';
import { isUnsealed } from '../../game/archiveRecord';
import { bioSeal, closeBio } from './Bio';
import { flag, h, setText, setVar } from './dom';
import { FIT, fitPending, prepareText } from './fit';
import { GalleryGrid } from './GalleryGrid';
import { catIcon, icon, inkIcon } from './glyphs';
import { dismiss, isCalm, present } from './motion';
import { CAT_WORDS, MEDIUM_WORDS, RARITY_LOOK, catalogNo } from './vocab';
import { portraitSrc } from '../../data/portraitPaths';

interface StatBarRefs {
  row: HTMLDivElement;
  bar: HTMLElement;
  val: HTMLSpanElement;
}

/** Keep in step with the case width and right inset in gallery.css. */
function panelFootprint(): number {
  const vw = window.innerWidth || 1280;
  const form = formFactor();
  if (form === 'phone-portrait') return 0;
  if (form === 'phone-landscape') return Math.min(400, vw * 0.56) + 8;
  return Math.min(650, Math.max(334, vw * 0.38)) + 24;
}

const onPhone = (): boolean => formFactor() !== 'desktop';

/** «Sfoglia» (the grid) or «Lastra» (one character on the table). Only phones show them apart. */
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
  readonly index: HTMLDivElement;
  private readonly grid: GalleryGrid;
  private readonly mediumBtns = new Map<Medium | 'all', HTMLButtonElement>();
  private readonly rarityBtns = new Map<Rarity | 'all', HTMLButtonElement>();

  readonly detail: HTMLDivElement;
  private readonly hintEl: HTMLParagraphElement;
  private readonly detBody: HTMLDivElement;
  private readonly identity: HTMLDivElement;
  private changing?: Animation;
  private readonly detFace: HTMLImageElement;
  private readonly detPill: HTMLSpanElement;
  private readonly detName: HTMLDivElement;
  private readonly detSeries: HTMLDivElement;
  private readonly serial = h('span', 'va-code');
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
  private playingEntry: CharacterEntry | null = null;
  private filterTimer = 0;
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
    private readonly onPlay: (id: string, dir?: -1 | 1) => void,
    private readonly onClickSfx: () => void,
    private readonly onInspect: () => void = () => {},
    onHover?: (id: string) => void,
  ) {
    const closeBtn = h(
      'button',
      'va-key va-key--enamel va-gallery__close',
      { type: 'button', 'data-close': '', title: 'Torna al menu (Esc)', 'aria-label': 'Torna al menu' },
      inkIcon('back'),
      h('span', '', { text: 'Menu' }),
      h('kbd', '', { text: 'Esc' }),
    );
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      this.onClose();
    });

    this.countEl = h('span', 'va-gallery__count', { role: 'status', text: `${ROSTER.length} personaggi` });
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
    const rarityRow = h('div', 'va-pills va-pills--rarity', { role: 'group', 'aria-label': 'Rarità' });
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
      h('label', 'va-gallery__searchwrap', null, inkIcon('search', 'va-ico va-gallery__searchico'), this.searchInput),
      h('div', 'va-gallery__filters', null, mediumRow, rarityRow),
    );

    this.grid = new GalleryGrid((id) => {
      this.onClickSfx();
      this.onPlay(id);
      this.setView('focus');
    }, onHover, () => {
      this.onClickSfx();
      this.filter = { medium: 'all', rarity: 'all', q: '' };
      this.searchInput.value = '';
      this.applyFilter();
      if (!onPhone()) this.searchInput.focus();
    });
    this.index = h('div', 'va-gallery__index', { 'data-interactive': '' }, head, this.grid.el);

    /* selected character */
    this.hintEl = h('p', 'va-gallery__hint', { text: 'Scegli una carta per vedere l’entrata.' });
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
    this.sealNote = h('p', 'va-gallery__sealed va-hidden', null, icon('lock'), 'Le statistiche si sbloccano al suo primo scontro.');
    this.replayBtn = h(
      'button',
      'va-key va-key--brass va-gallery__play',
      { type: 'button', 'data-replay': '', 'data-play': '', title: 'Guarda l’entrata', 'aria-label': 'Guarda l’entrata' },
      inkIcon('play'),
      h('span', '', { text: 'Guarda l’entrata' }),
    );
    this.replayBtn.addEventListener('click', () => {
      this.replayBtn.blur();
      this.onClickSfx();
      if (this.playingEntry) this.onPlay(this.playingEntry.id);
    });
    this.inspectBtn = h(
      'button',
      'va-key va-key--enamel va-gallery__inspect',
      { type: 'button', 'data-inspect-open': '', title: 'Porta la lastra vicino alla camera e ruotala (I)', 'aria-label': 'Ispeziona la lastra' },
      inkIcon('orbit'),
      h('span', '', { text: 'Ispeziona' }),
      h('kbd', '', { text: 'I' }),
    );
    this.inspectBtn.addEventListener('click', () => {
      this.inspectBtn.blur();
      this.onClickSfx();
      this.onInspect();
    });

    /* «Lastra» on a phone: previous, back to the grid, next */
    const navKey = (cls: string, label: string, glyph: HTMLElement, text: string | null, run: () => void): HTMLButtonElement => {
      const b = h('button', `va-key va-key--enamel ${cls}`, { type: 'button', 'aria-label': label }, glyph, text ? h('span', '', { text }) : null);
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
      navKey('va-gallery__prev', 'Personaggio precedente', inkIcon('chevron', 'va-ico va-ico--flip'), null, () => this.step(-1)),
      navKey('va-gallery__list', 'Torna a tutti i personaggi', inkIcon('grid'), 'Tutti i personaggi', () => {
        this.onClickSfx();
        this.setView('browse');
      }),
      navKey('va-gallery__next', 'Personaggio successivo', inkIcon('chevron'), null, () => this.step(1)),
    );

    this.identity = h(
      'div',
      'va-gallery__id',
      null,
      this.detFace,
      h('div', 'va-gallery__idtext', null, h('div', 'va-gallery__meta', null, this.detPill, this.serial), this.detName, this.detSeries),
      this.detOvr,
    );
    this.detBody = h(
      'div',
      'va-gallery__det va-hidden',
      null,
      this.identity,
      bars,
      this.sealNote,
      h('div', 'va-gallery__det-act', null, this.replayBtn, this.inspectBtn),
      this.navWrap,
    );
    this.detail = h('div', 'va-gallery__detail', { 'data-detail': '', 'data-interactive': '' }, this.hintEl, this.detBody);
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
      'va-gallery va-hidden',
      { 'aria-hidden': 'true', 'data-view': 'browse', role: 'region', 'aria-label': 'Archivio dei personaggi' },
      this.index,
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
    if (view === 'focus') this.gridScroll = this.grid.el.scrollTop;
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
    closeBio();
    if (view === 'browse') {
      this.grid.el.scrollTop = this.gridScroll;
      this.grid.revealSelection();
    }
  }

  /** Previous / next character of the filtered list (wraps round). */
  private step(dir: 1 | -1): void {
    const n = this.list.length;
    if (n === 0) return;
    const i = this.list.findIndex((c) => c.id === this.playingEntry?.id);
    const next = this.list[i < 0 ? (dir > 0 ? 0 : n - 1) : (i + dir + n) % n]!;
    this.onClickSfx();
    this.onPlay(next.id, dir);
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
    // Preserve the filter, clearing any previous session’s selection.
    this.playingEntry = null;
    this.grid.select(null);
    flag(this.hintEl, 'va-hidden', false);
    flag(this.detBody, 'va-hidden', true);
    this.gridScroll = 0;
    this.applyFilter();
    present(this.el, 'fade', { duration: 180 });
    this.grid.el.scrollTop = 0;
    // on a computer the drawer slides in first: the cards are dealt when their places can be seen
    this.grid.deal(onPhone() ? 0 : 330);
    if (!this.isOpen && onPhone()) {
      window.addEventListener('popstate', this.onPopState);
      history.pushState({ vaArchive: 'sfoglia' }, '');
      this.histDepth = 1;
    }
    this.isOpen = true;
  }

  close(immediate = false): void {
    this.changing?.cancel();
    closeBio();
    window.clearTimeout(this.filterTimer);
    this.grid.cancelHover();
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
    void dismiss(this.el, 'fade', { immediate, duration: 140 });
  }

  setBusy(busy: boolean): void {
    this.inspectBtn.disabled = busy;
    this.inspectBtn.title = busy ? 'Ispezione disponibile dopo l’entrata' : 'Ispeziona la lastra (I)';
  }

  showPlaying(c: CharacterEntry, dir: 1 | -1 = 1): void {
    const previous = this.playingEntry;
    if (previous?.id !== c.id) closeBio();
    this.playingEntry = c;
    this.grid.select(c.id);
    const look = RARITY_LOOK[c.rarity];
    // the file opens only once the character has fought in a showdown on this device
    const sealed = !isUnsealed(c.id);
    const best = sealed ? null : bestStat(c);

    setVar(this.detail, '--rc', look.color);
    this.detFace.src = portraitSrc(c);
    setText(this.detPill, look.label);
    this.detPill.dataset.rarity = c.rarity;
    prepareText(this.detName, c.name, { ...FIT.heading, short: c.short });
    setText(this.serial, `Nº ${catalogNo(c.id)}`);
    prepareText(this.detSeries, c.series, FIT.cell);
    setText(this.detOvr, sealed ? '?' : String(c.overall));
    flag(this.detOvr, 'is-sealed', sealed);
    this.detOvr.title = sealed ? 'Fascicolo del personaggio (valori sigillati)' : `Fascicolo · valore complessivo ${c.overall}`;
    this.detOvr.setAttribute('aria-label', `Fascicolo di ${c.name}, ${sealed ? 'statistiche sigillate' : `valore complessivo ${c.overall}`}`);
    flag(this.sealNote, 'va-hidden', !sealed);

    STAT_KEYS.forEach((k, i) => {
      const ref = this.detBars[i]!;
      const v = sealed ? 0 : c.stats[k];
      const frac = sealed ? 0 : Math.max(0.04, v / 100);
      flag(ref.row, 'is-sealed', sealed);
      setVar(ref.bar, '--fill', frac.toFixed(3));
      setText(ref.val, sealed ? '?' : String(v));
      flag(ref.row, 'is-best', k === best);
    });

    flag(this.hintEl, 'va-hidden', true);
    flag(this.detBody, 'va-hidden', false);
    fitPending(this.detBody);
    this.changing?.cancel();
    if (previous && previous.id !== c.id && !isCalm() && (!onPhone() || this.view === 'focus')) {
      this.changing = this.identity.animate([
        { opacity: 0.3, transform: `translateX(${dir * 12}px)` },
        { opacity: 1, transform: 'translateX(0)' },
      ], { duration: 220, easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)' });
    }
  }

  private applyFilter(): void {
    const prev = this.appliedFilter;
    const { medium, rarity, q } = this.filter;
    // Reopening or flushing a pending search must not detach an unchanged index.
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
    this.list = list;
    setText(this.countEl, list.length === 1 ? '1 personaggio' : `${list.length} personaggi`);
    this.grid.filter(list);
  }
}
