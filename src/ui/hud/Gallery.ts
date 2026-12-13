import { STAT_KEYS } from '../../config/categories';
import { RARITY_ORDER, type Rarity } from '../../config/rarity';
import { ROSTER, bestStat, searchRoster, type CharacterEntry, type Medium } from '../../data/roster';
import { formFactor } from '../../engine/formFactor';
import { isUnsealed } from '../../game/archiveRecord';
import { bioSeal, closeBio } from './Bio';
import { flag, h, setText, setVar } from './dom';
import { FIT, fitText } from './fit';
import { catIcon, icon } from './glyphs';
import { dismiss, isCalm, present } from './motion';
import { CAT_WORDS, MEDIUM_WORDS, RARITY_LOOK, catalogNo } from './vocab';

interface StatBarRefs {
  row: HTMLDivElement;
  bar: HTMLElement;
  val: HTMLSpanElement;
}

/** Right-hand panel width (px) — mirrors `.va-gallery` width + right inset in hud.css / phone.css. */
function panelFootprint(): number {
  const vw = window.innerWidth || 1280;
  const form = formFactor();
  if (form === 'phone-portrait') return 0;
  if (form === 'phone-landscape') return Math.min(420, vw * 0.5) + 8;
  return Math.min(460, Math.max(320, vw * 0.28)) + 16;
}

/**
 * Archive (`.va-gallery`): an ivory panel on the right (a bottom sheet on phones in portrait). Search, two rows of
 * filter pills, the portrait grid with rarity borders, and the selected character's card with its 7 stat bars and
 * «Guarda l'entrata». The thumbnails are built once and only re-attached by the filter.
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

  private filter: { medium: Medium | 'all'; rarity: Rarity | 'all'; q: string } = { medium: 'all', rarity: 'all', q: '' };
  private selectedId: string | null = null;
  private playingEntry: CharacterEntry | null = null;
  private filterTimer = 0;
  private hoverTimer = 0;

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
      { type: 'button', 'data-close': '', 'aria-label': 'Torna al menu' },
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
      placeholder: 'Cerca nome o serie',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Cerca un personaggio',
    });
    this.searchInput.addEventListener('input', () => {
      window.clearTimeout(this.filterTimer);
      this.filter.q = this.searchInput.value;
      this.filterTimer = window.setTimeout(() => this.applyFilter(), 75);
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

    for (const c of ROSTER) {
      const look = RARITY_LOOK[c.rarity];
      const card = h(
        'button',
        'va-thumb',
        { type: 'button', 'data-id': c.id, 'data-rarity-tier': c.rarity, style: `--rc:${look.color}`, 'aria-label': `${c.name}, ${look.label}` },
        h('img', 'va-thumb__img', { src: c.imagePath, alt: '', loading: 'lazy', decoding: 'async' }),
        h('span', 'va-thumb__name', { text: c.name }),
      );
      fitText(card.lastElementChild as HTMLElement, c.name, { ...FIT.cell, short: c.short });
      card.addEventListener('click', () => {
        this.onClickSfx();
        this.selectCard(c.id);
        this.onPlay(c.id);
      });
      if (this.onHover) {
        const scheduleHover = () => {
          window.clearTimeout(this.hoverTimer);
          this.hoverTimer = window.setTimeout(() => this.onHover?.(c.id), 90);
        };
        card.addEventListener('pointerenter', scheduleHover);
        card.addEventListener('focus', scheduleHover);
      }
      this.cardCache.set(c.id, card);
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
        null,
        h('span', 'va-gbar__ico', null, catIcon(i)),
        h('span', 'va-gbar__word', { text: CAT_WORDS[i]! }),
        h('span', 'va-gbar__track', null, fill),
        val,
      );
      this.detBars.push({ row, bar: fill, val });
      bars.appendChild(row);
    }
    this.sealNote = h('p', 'va-gallery__sealed va-hidden', {
      text: 'Fascicolo sigillato: le statistiche si aprono dopo che il personaggio ha combattuto in uno scontro.',
    });
    this.replayBtn = h(
      'button',
      'va-key va-key--brass va-gallery__play',
      { type: 'button', 'data-replay': '', 'data-play': '', 'aria-label': 'Guarda l’entrata' },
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
      icon('search'),
      h('span', '', { text: 'Ispeziona' }),
      h('kbd', '', { text: 'I' }),
    );
    this.inspectBtn.addEventListener('click', () => {
      this.inspectBtn.blur();
      this.onClickSfx();
      this.onInspect();
    });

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
    );
    this.detail = h('div', 'va-gallery__detail', { 'data-detail': '' }, this.hintEl, this.detBody);

    this.el = h(
      'div',
      'va-gallery va-plaque va-hidden',
      { 'aria-hidden': 'true', 'data-interactive': '', role: 'region', 'aria-label': 'Archivio dei personaggi' },
      head,
      this.gridEl,
      this.detail,
    );
    this.el.inert = true;
  }

  /** Lens shift that centres the table in the space left free by the panel (negative = scene moves left). */
  shift(): number {
    const vw = Math.max(1, window.innerWidth || 1280);
    return -panelFootprint() / vw / 2;
  }

  open(): void {
    this.applyFilter();
    present(this.el, formFactor() === 'phone-portrait' ? 'dock-up' : 'slide-right', { duration: 340 });
  }

  close(immediate = false): void {
    closeBio();
    window.clearTimeout(this.filterTimer);
    window.clearTimeout(this.hoverTimer);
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
    this.detFace.src = c.imagePath;
    setText(this.detPill, look.label);
    this.detPill.dataset.rarity = c.rarity;
    fitText(this.detName, c.name, { ...FIT.heading, short: c.short });
    const series = h('span', 'va-gallery__series-name');
    this.detSeries.replaceChildren(h('span', 'va-code', { text: `Nº ${catalogNo(c.id)} ·` }), series);
    fitText(series, c.series, FIT.cell);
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
    if (wasHidden && !isCalm()) {
      this.detBody.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }], {
        duration: 320,
        easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)',
      });
    }
  }

  private selectCard(id: string): void {
    if (this.selectedId) {
      const prev = this.cardCache.get(this.selectedId);
      if (prev) {
        flag(prev, 'is-on', false);
        prev.removeAttribute('aria-pressed');
      }
    }
    this.selectedId = id;
    const next = this.cardCache.get(id);
    if (next) {
      flag(next, 'is-on', true);
      next.setAttribute('aria-pressed', 'true');
    }
  }

  private applyFilter(): void {
    for (const [k, btn] of this.mediumBtns) {
      flag(btn, 'is-on', k === this.filter.medium);
      btn.setAttribute('aria-pressed', String(k === this.filter.medium));
    }
    for (const [k, btn] of this.rarityBtns) {
      flag(btn, 'is-on', k === this.filter.rarity);
      btn.setAttribute('aria-pressed', String(k === this.filter.rarity));
    }
    const list = searchRoster(this.filter.q).filter(
      (c) => (this.filter.medium === 'all' || c.medium === this.filter.medium) && (this.filter.rarity === 'all' || c.rarity === this.filter.rarity),
    );
    setText(this.countEl, list.length === 1 ? '1 personaggio' : `${list.length} personaggi`);
    if (list.length === 0) {
      this.gridEl.replaceChildren(this.emptyEl);
      return;
    }
    this.gridEl.replaceChildren(...list.map((c) => this.cardCache.get(c.id)!));
  }
}
