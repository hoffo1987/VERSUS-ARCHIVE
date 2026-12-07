import { CATEGORIES, STAT_KEYS } from '../../config/categories';
import { RARITY, RARITY_ORDER, type Rarity } from '../../config/rarity';
import { ROSTER, bestStat, searchRoster, type CharacterEntry, type Medium } from '../../data/roster';
import { MYTHIC_CINEMATICS } from '../../vfx/mythicCinematics';
import { flag, h, setText, setVar } from './dom';
import { dismiss, isCalm, present } from './motion';

interface StatBarRefs {
  row: HTMLDivElement;
  bar: HTMLSpanElement;
  val: HTMLSpanElement;
}

/**
 * Left-docked Archive Gallery drawer (`.va-gallery`):
 * - Persistent `Map<string, HTMLButtonElement>` card cache across all 332+ characters
 * - `content-visibility: auto` + lazy thumbnails for effortless 60fps scrolling
 * - 80ms debounced detachment filter keeping `[data-id]` strictly on matching cards in DOM
 * - Animated 7-stat inspector + Replay entrance button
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

  /* ── Inspector ── */
  private readonly detailPrompt: HTMLDivElement;
  private readonly detailBody: HTMLDivElement;
  private readonly detEyebrow: HTMLDivElement;
  private readonly detName: HTMLDivElement;
  private readonly detSub: HTMLDivElement;
  private readonly detTagline: HTMLDivElement;
  private readonly detBars: StatBarRefs[] = [];
  private readonly replayBtn: HTMLButtonElement;
  private readonly inspectBtn: HTMLButtonElement;

  private filter: { medium: Medium | 'all'; rarity: Rarity | 'all'; q: string } = {
    medium: 'all',
    rarity: 'all',
    q: '',
  };
  private selectedId: string | null = null;
  private playingEntry: CharacterEntry | null = null;
  private filterTimer = 0;

  constructor(
    private readonly onClose: () => void,
    private readonly onPlay: (id: string) => void,
    private readonly onClickSfx: () => void,
    private readonly onInspect: () => void = () => {},
  ) {
    const closeBtn = h('button', 'va-gallery__close', { type: 'button', 'data-close': '' }, h('span', '', { text: '← Titolo' }), h('kbd', '', { text: 'ESC' }));
    closeBtn.addEventListener('click', () => {
      closeBtn.blur();
      this.onClickSfx();
      this.onClose();
    });

    this.countEl = h('span', 'va-gallery__count va-num', { text: `${ROSTER.length}` });
    this.searchInput = h('input', 'va-gallery__search', {
      type: 'search',
      'data-q': '',
      placeholder: 'Cerca nome, serie, tag…',
      autocomplete: 'off',
      spellcheck: 'false',
      'aria-label': 'Cerca personaggio nell’archivio',
    });
    this.searchInput.addEventListener('input', () => {
      window.clearTimeout(this.filterTimer);
      this.filter.q = this.searchInput.value;
      this.filterTimer = window.setTimeout(() => this.applyFilter(), 75);
    });

    const mediums: [Medium | 'all', string][] = [
      ['all', 'Tutti'],
      ['anime', 'Anime'],
      ['game', 'Game'],
      ['comic', 'Comic'],
    ];
    const rarities: [Rarity | 'all', string][] = [
      ['all', 'Ogni rarità'],
      ...RARITY_ORDER.map((r) => [r, RARITY[r].label] as [Rarity, string]),
    ];

    const filtersBar = h('div', 'va-filters');
    for (const [key, label] of mediums) {
      const b = h('button', 'va-filter', { type: 'button', 'data-medium': key, text: label });
      b.addEventListener('click', () => {
        b.blur();
        this.onClickSfx();
        this.filter.medium = key;
        this.applyFilter();
      });
      this.mediumBtns.set(key, b);
      filtersBar.appendChild(b);
    }
    filtersBar.appendChild(h('span', 'va-filters__sep'));
    for (const [key, label] of rarities) {
      const b = h('button', 'va-filter', { type: 'button', 'data-rarity': key, text: label });
      b.addEventListener('click', () => {
        b.blur();
        this.onClickSfx();
        this.filter.rarity = key;
        this.applyFilter();
      });
      this.rarityBtns.set(key, b);
      filtersBar.appendChild(b);
    }

    const head = h(
      'div',
      'va-gallery__head',
      null,
      h('div', 'va-gallery__top', null, h('span', 'va-gallery__eye', null, 'ARCHIVE GALLERY · ', this.countEl, ' LASTRE'), closeBtn),
      h('h2', 'va-gallery__title', { text: 'ARCHIVIO' }),
      this.searchInput,
    );

    this.gridEl = h('div', 'va-grid', { 'data-grid': '' });
    this.emptyEl = h('div', 'va-gallery__empty', { text: 'Nessuna lastra trovata nell’archivio.' });

    // Prebuild persistent thumbnail button elements once
    for (const c of ROSTER) {
      const meta = RARITY[c.rarity];
      const img = h('img', 'va-thumb__img', { src: c.imagePath, alt: '', loading: 'lazy', decoding: 'async' });
      const cap = h(
        'div',
        'va-thumb__cap',
        null,
        h('span', 'va-thumb__name', { text: c.name }),
        h('span', 'va-thumb__rarity', { text: meta.label }),
      );
      const card = h(
        'button',
        'va-thumb',
        { type: 'button', 'data-id': c.id, style: `--rc:${meta.accent}` },
        img,
        cap,
      );
      card.addEventListener('click', () => {
        this.onClickSfx();
        this.selectCard(c.id);
        this.onPlay(c.id);
      });
      this.cardCache.set(c.id, card);
    }

    /* Inspector */
    this.detailPrompt = h('div', 'va-gallery__hint', { text: 'Seleziona una lastra per riprodurne l’entrata sul tavolo 3D.' });
    this.detEyebrow = h('div', 'va-gallery__det-eye');
    this.detName = h('div', 'va-gallery__det-name');
    this.detSub = h('div', 'va-gallery__det-sub');
    this.detTagline = h('div', 'va-gallery__det-tag');

    const barsWrap = h('div', 'va-gallery__bars');
    for (let i = 0; i < 7; i++) {
      const fill = h('i', 'va-gbar__fill');
      const val = h('span', 'va-gbar__val va-num', { text: '0' });
      const row = h(
        'div',
        'va-gbar',
        null,
        h('span', 'va-gbar__code', { text: CATEGORIES[i]!.code }),
        h('span', 'va-gbar__track', null, fill),
        val,
      );
      this.detBars.push({ row, bar: fill, val });
      barsWrap.appendChild(row);
    }

    this.replayBtn = h('button', 'va-btn va-btn--primary', { type: 'button', 'data-replay': '', text: '▶ Riproduci entrata' });
    this.replayBtn.addEventListener('click', () => {
      this.replayBtn.blur();
      this.onClickSfx();
      if (this.playingEntry) this.onPlay(this.playingEntry.id);
    });

    this.inspectBtn = h(
      'button',
      'va-btn',
      { type: 'button', 'data-inspect-open': '', title: 'Porta la lastra vicino alla camera e ruotala (I)' },
      h('span', '', { text: 'Ispeziona' }),
      h('kbd', '', { text: 'I' }),
    );
    this.inspectBtn.addEventListener('click', () => {
      this.inspectBtn.blur();
      this.onClickSfx();
      this.onInspect();
    });

    this.detailBody = h(
      'div',
      'va-gallery__det-body va-hidden',
      null,
      this.detEyebrow,
      this.detName,
      this.detSub,
      this.detTagline,
      barsWrap,
      h('div', 'va-gallery__det-act', null, this.replayBtn, this.inspectBtn),
    );

    const detail = h('div', 'va-gallery__detail', { 'data-detail': '' }, this.detailPrompt, this.detailBody);

    this.el = h(
      'div',
      'va-gallery va-hidden',
      { 'aria-hidden': 'true', 'data-interactive': '' },
      head,
      filtersBar,
      this.gridEl,
      detail,
    );
    this.el.inert = true;
  }

  shift(): number {
    return this.el.getBoundingClientRect().width / Math.max(1, window.innerWidth) / 2;
  }

  open(): void {
    this.applyFilter();
    present(this.el, 'slide-left', { duration: 320 });
  }

  close(immediate = false): void {
    window.clearTimeout(this.filterTimer);
    void dismiss(this.el, 'slide-left', { immediate, duration: 200 });
  }

  showPlaying(c: CharacterEntry): void {
    this.playingEntry = c;
    this.selectCard(c.id);
    const meta = RARITY[c.rarity];
    const best = bestStat(c);
    const cine = c.rarity === 'mythic' && c.vfx.mythicCinematicId ? MYTHIC_CINEMATICS[c.vfx.mythicCinematicId] : null;

    setVar(this.detailBody, '--rc', meta.accent);
    setText(this.detEyebrow, `${meta.label} · ${meta.grade} · OVR ${c.overall} · #${String(c.serial).padStart(3, '0')}`);
    setText(this.detName, c.name);
    setText(this.detSub, `${c.series} · Entrata: ${cine ? cine.title : c.vfx.archetype.toUpperCase()}`);
    setText(this.detTagline, c.tagline);

    STAT_KEYS.forEach((k, i) => {
      const ref = this.detBars[i]!;
      const val = c.stats[k];
      const frac = Math.max(0.05, val / 100);
      ref.bar.style.transform = `scaleX(${frac.toFixed(3)})`;
      if (!isCalm() && ref.bar.animate) {
        ref.bar.animate([{ transform: 'scaleX(0)' }, { transform: `scaleX(${frac.toFixed(3)})` }], {
          duration: 320,
          delay: i * 24,
          easing: 'cubic-bezier(0.16, 1, 0.3, 1)',
          fill: 'backwards',
        });
      }
      setText(ref.val, String(val));
      flag(ref.row, 'is-best', k === best);
    });

    flag(this.detailPrompt, 'va-hidden', true);
    flag(this.detailBody, 'va-hidden', false);
  }

  private selectCard(id: string): void {
    if (this.selectedId) {
      const prev = this.cardCache.get(this.selectedId);
      if (prev) flag(prev, 'is-on', false);
    }
    this.selectedId = id;
    const next = this.cardCache.get(id);
    if (next) flag(next, 'is-on', true);
  }

  private applyFilter(): void {
    for (const [k, btn] of this.mediumBtns) flag(btn, 'is-on', k === this.filter.medium);
    for (const [k, btn] of this.rarityBtns) flag(btn, 'is-on', k === this.filter.rarity);

    const list = searchRoster(this.filter.q).filter(
      (c) =>
        (this.filter.medium === 'all' || c.medium === this.filter.medium) &&
        (this.filter.rarity === 'all' || c.rarity === this.filter.rarity),
    );
    setText(this.countEl, `${list.length}/${ROSTER.length}`);

    if (list.length === 0) {
      this.gridEl.replaceChildren(this.emptyEl);
      return;
    }
    const nodes = list.map((c) => this.cardCache.get(c.id)!);
    this.gridEl.replaceChildren(...nodes);
  }
}
