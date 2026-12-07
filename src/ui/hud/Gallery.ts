import { STAT_KEYS } from '../../config/categories';
import { RARITY, RARITY_ORDER, type Rarity } from '../../config/rarity';
import type { CharacterEntry, EntranceArchetype, Medium } from '../../data/roster';
import { armedPress, attr, flag, h, setVar, show, text, type ArmedPress } from './dom';
import { delayed } from './motion';
import { p0Bounds } from './TitleMenu';
import { formFactor } from '../../engine/formFactor';
import { CATEGORY_WORDS } from './types';
import { gridMetrics } from './zones';

/* ──────────────────────────────────────────────────────────────
   Data: the gallery reads plain cards, not the roster
   ────────────────────────────────────────────────────────────── */
/** One archive entry as the gallery shows it. */
export interface GalleryCard {
  id: string;
  name: string;
  /** ≤ 14 characters, for the thumbnail (the full name is in the accessible name and the detail) */
  short?: string;
  series: string;
  medium: Medium;
  rarity: Rarity;
  overall: number;
  /** archive serial («Nº 042») */
  serial: number;
  /** the 7 stats in category order (POTENZA … CAPITANO) */
  stats: readonly number[];
  /** index of the best stat */
  best: number;
  tags: readonly string[];
  /** entrance as words: the cinematic title (mythic) or the archetype word */
  entrance: string;
  /** the entrance is an exclusive mythic cinematic */
  cinematic: boolean;
  /** local portrait URL */
  image: string;
}

/** Archetype words (§1 «Galleria · dettaglio»: «entrata (archetipo o nome della cinematica)»). */
export const ARCHETYPE_WORDS: Readonly<Record<EntranceArchetype, string>> = {
  slash: 'Fendente',
  impact: 'Impatto',
  glitch: 'Glitch',
  flame: 'Fiamma',
  frost: 'Gelo',
  shadow: 'Ombra',
  cosmic: 'Cosmica',
  lightning: 'Fulmine',
  halftone: 'Retino',
  aura: 'Aura',
  stealth: 'Furtiva',
  mech: 'Meccanica',
};

/**
 * Adapter roster → cards. `cinematicTitle(id)` names a mythic cinematic (e.g. `(id) => MYTHIC_CINEMATICS[id]?.title`);
 * a mythic without one shows its archetype, like the entrance it actually plays.
 */
export function galleryCards(
  roster: readonly CharacterEntry[],
  cinematicTitle: (id: string) => string | undefined = () => undefined,
): GalleryCard[] {
  return roster.map((c) => {
    const stats = STAT_KEYS.map((k) => c.stats[k]);
    const best = stats.reduce((b, v, i) => (v > stats[b]! ? i : b), 0);
    const cid = c.rarity === 'mythic' ? c.vfx.mythicCinematicId : undefined;
    const title = cid ? cinematicTitle(cid) : undefined;
    const card: GalleryCard = {
      id: c.id,
      name: c.name,
      series: c.series,
      medium: c.medium,
      rarity: c.rarity,
      overall: c.overall,
      serial: c.serial,
      stats,
      best,
      tags: c.tags,
      entrance: title ?? ARCHETYPE_WORDS[c.vfx.archetype] ?? c.vfx.archetype,
      cinematic: !!title,
      image: c.imagePath,
    };
    if (c.short) card.short = c.short;
    return card;
  });
}

/* ──────────────────────────────────────────────────────────────
   Constants
   ────────────────────────────────────────────────────────────── */
export interface GalleryOptions {
  /** «← titolo» (Esc is the director's) */
  onClose(): void;
  /** play this character's entrance on the pedestal (click on a thumbnail, Enter in the grid, «Riproduci entrata») */
  onPlay(id: string): void;
  /** UI click SFX */
  click?: () => void;
  /** insert the root before this child of the host (after the title, before `.va-audio`) */
  before?: Node | null;
  /**
   * Is an entrance running right now? (e.g. `() => !!director.entrance.active`). Ends the «playing» state as soon as
   * it is over or skipped. `null` = unknown. Default: `window.__VA.entrance.active` when present, else a timer.
   */
  entranceActive?: () => boolean | null;
}

type MediumFilter = Medium | 'all';
type RarityFilter = Rarity | 'all';

const MEDIUM_FILTERS: readonly { key: MediumFilter; label: string }[] = [
  { key: 'all', label: 'Tutti' },
  { key: 'anime', label: 'Anime' },
  { key: 'game', label: 'Giochi' },
  { key: 'comic', label: 'Fumetti' },
];
const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
const RARITY_FILTERS: readonly { key: RarityFilter; label: string }[] = [
  { key: 'all', label: 'Ogni rarità' },
  ...RARITY_ORDER.map((r) => ({ key: r, label: capitalize(RARITY[r].label) })),
];
/** search words for the medium (Italian and English) */
const MEDIUM_HAY: Readonly<Record<Medium, string>> = {
  anime: 'anime manga',
  game: 'gioco giochi videogioco game',
  comic: 'fumetto fumetti comic',
};

const ID = {
  title: 'va-gallery-title',
  q: 'va-gallery-q',
  count: 'va-gallery-count',
  grid: 'va-gallery-grid',
  gridHelp: 'va-gallery-grid-help',
  name: 'va-gallery-name',
} as const;

/** Debounce of the search field (G15: ≤ 80 ms), on `window.setTimeout` (not the GSAP clock: typing is never paused). */
const DEBOUNCE_MS = 80;
/** Character name floor (§5 `--t-title-s`: fit down to 18 px, then two balanced lines). */
const NAME_FLOOR = 18;
/** thumbnail words from this many letters get a fitted size (gallery.css `[data-long]`) */
const LONG_WORD = 9;
/** Panel width floor (px). */
const GAL_MIN = 300;
/** «Playing» watch: poll step, how long a slab may take to load before its entrance starts, hard cap (s, GSAP clock). */
const WATCH_TICK = 0.15;
const START_TIMEOUT = 4;
const MAX_PLAY = 8;
/** Without an entrance probe: approximate entrance lengths (s) + load allowance. */
const PLAY_MYTHIC = 2.9;
const PLAY_STANDARD = 1.4;
const LOAD_ALLOWANCE = 0.4;

/** lowercase, without diacritics: «Città» matches «citta» */
const norm = (s: string): string => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const glyph = (name: 'back' | 'play'): HTMLElement => h('i', { class: 'va-g va-g--ink', dataset: { g: name }, 'aria-hidden': 'true' });

const defaultEntranceActive = (): boolean | null => {
  const va = (window as unknown as { __VA?: { entrance?: { active?: unknown } } }).__VA;
  return va && va.entrance ? !!va.entrance.active : null;
};

interface Entry {
  card: GalleryCard;
  node: HTMLButtonElement;
  hay: string;
}

const sameList = (a: readonly Entry[], b: readonly Entry[]): boolean => {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/**
 * Archive gallery (docs/UI-DESIGN.md §1 «Galleria», §3.5, §10, G15): `.va-gallery`, a full-height panel docked to the
 * LEFT EDGE OF THE SCREEN, 0 → span-4 + edge (narrower only if the projected pedestal + slab would not fit right of
 * it once the lens shift recentres them). Measured panel, built once:
 * - «← titolo [Esc]»; search with its visible `<label>` «Cerca nell'archivio» (`[data-q]`, debounced 80 ms);
 *   medium and rarity filters (`aria-pressed`, applied at once); the counts line «42 / 332 schede · 41 cult · …»;
 * - a persistent grid of thumbnails (`[data-id]`, one node per entry, cached): filtering detaches and re-attaches
 *   nodes with one `replaceChildren` (§7.5); without a filter every thumbnail is attached. One Tab stop (roving
 *   tabindex): arrows in 2D, Home / End, Enter = play; a click selects and plays;
 * - the detail of the selected entry: name (fitted), rarity · OVR · Nº, the 7 stats (word, number, bar), series,
 *   entrance; «▶ Riproduci entrata [Invio]»; «Spazio · salta» while an entrance plays.
 * While an entrance plays, Enter / Space on the panel's buttons only get `preventDefault()` and propagate: the
 * director skips the entrance (§8.3). Esc is the director's.
 */
export class Gallery {
  /** `.va-gallery` (measured panel). */
  readonly root: HTMLElement;

  private readonly opts: GalleryOptions;
  private readonly click: () => void;
  private readonly entranceActive: () => boolean | null;

  /* data */
  private readonly base: Entry[] = [];
  private entries: Entry[] = [];
  private readonly cache = new Map<string, Entry>();
  private readonly byNode = new WeakMap<Element, Entry>();
  private list: Entry[] = [];
  private cursor: Entry | null = null;
  private sel: Entry | null = null;

  /* filter state (kept between openings) */
  private query = '';
  private medium: MediumFilter = 'all';
  private rarity: RarityFilter = 'all';
  private dirty = true;
  private timer = 0;

  /* DOM */
  private readonly q: HTMLInputElement;
  private readonly grid: HTMLElement;
  private readonly emptyGone: (on: boolean) => void;
  private readonly mediumBtns: { key: MediumFilter; pressed: (v: boolean) => void }[] = [];
  private readonly rarityBtns: { key: RarityFilter; pressed: (v: boolean) => void }[] = [];
  private readonly setShown: (v: number) => void;
  private readonly countSet: Record<Rarity, (v: number) => void>;
  private readonly detail: HTMLElement;
  private readonly detailGone: (on: boolean) => void;
  private readonly nameEl: HTMLElement;
  private readonly nameWrap: (on: boolean) => void;
  private readonly setRarity: (v: string) => void;
  private readonly setOvr: (v: number) => void;
  private readonly setNo: (v: string) => void;
  private readonly setName: (v: string) => void;
  private readonly setSeries: (v: string) => void;
  private readonly setEntrance: (v: string) => void;
  private readonly entranceKind: (v: string) => void;
  private readonly stats: { el: HTMLElement; set: (v: number) => void; best: (on: boolean) => void }[] = [];
  private readonly skipGone: (on: boolean) => void;
  private readonly playingFlag: (on: boolean) => void;
  private readonly presses: ArmedPress[] = [];

  /* playing */
  private isPlaying = false;
  private watch: ReturnType<typeof delayed> | null = null;

  /* layout */
  private fitKey = '';
  /** thumbnail names with a long single word, and that word (upper case): fitted, never broken (§5) */
  private readonly longNames: { el: HTMLElement; word: string }[] = [];
  private longFitted = false;
  private raf = 0;
  private readonly onResize = (): void => {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.fit();
      if (this.sel) this.fitName();
    });
  };

  constructor(host: HTMLElement, cards: readonly GalleryCard[], opts: GalleryOptions) {
    this.opts = opts;
    this.click = opts.click ?? ((): void => {});
    this.entranceActive = opts.entranceActive ?? defaultEntranceActive;
    const total = cards.length;

    /* ── head ── */
    const closeBtn = h(
      'button',
      { type: 'button', class: 'va-gallery__close va-t-label', dataset: { close: true }, 'aria-keyshortcuts': 'Escape' },
      glyph('back'),
      h('span', { class: 'va-sr' }, 'Torna al '),
      'titolo',
      ' ',
      h('kbd', { 'aria-hidden': 'true' }, 'Esc'),
    );
    const head = h('div', { class: 'va-gallery__head' }, h('h2', { id: ID.title, class: 'va-gallery__title va-t-title-s' }, 'Archivio'), closeBtn);

    /* ── search ── */
    this.q = h('input', {
      id: ID.q,
      class: 'va-gallery__q',
      type: 'search',
      dataset: { q: true },
      autocomplete: 'off',
      spellcheck: 'false',
      enterkeyhint: 'search',
      placeholder: 'nome, serie, tag…',
      'aria-controls': ID.grid,
      'aria-describedby': ID.count,
    });
    const search = h('div', { class: 'va-gallery__search' }, h('label', { class: 'va-gallery__label va-t-label', for: ID.q }, "Cerca nell'archivio"), this.q);

    /* ── filters ── */
    const mediumGroup = h(
      'div',
      { class: 'va-gallery__filters', role: 'group', 'aria-label': 'Medium' },
      MEDIUM_FILTERS.map(({ key, label }) => {
        const b = h('button', { type: 'button', class: 'va-gallery__chip va-t-word', dataset: { medium: key }, 'aria-pressed': key === 'all' }, label);
        this.mediumBtns.push({ key, pressed: attr(b, 'aria-pressed') });
        this.presses.push(armedPress(b, () => this.setMedium(key), { armed: true }));
        return b;
      }),
    );
    const rarityGroup = h(
      'div',
      { class: 'va-gallery__filters', role: 'group', 'aria-label': 'Rarità' },
      RARITY_FILTERS.map(({ key, label }) => {
        const b = h(
          'button',
          { type: 'button', class: 'va-gallery__chip va-t-word', dataset: { rarity: key }, 'aria-pressed': key === 'all' },
          key === 'all' ? null : h('i', { class: 'va-gallery__swatch', 'aria-hidden': 'true' }),
          label,
        );
        this.rarityBtns.push({ key, pressed: attr(b, 'aria-pressed') });
        this.presses.push(armedPress(b, () => this.setRarityFilter(key), { armed: true }));
        return b;
      }),
    );

    /* ── counts: «42 / 332 schede · 41 cult · 43 rare · …» (rarity counts ignore the rarity filter) ── */
    const shown = h('span', { class: 'va-num3 va-gallery__n' }, String(total));
    this.setShown = text(shown);
    const countSet = {} as Record<Rarity, (v: number) => void>;
    const byRarity = RARITY_ORDER.map((r, i) => {
      const n = h('span', { class: 'va-num3 va-gallery__n' }, '0');
      countSet[r] = text(n);
      return h('span', { class: 'va-gallery__rc' }, i ? ' · ' : null, n, ` ${RARITY[r].label.toLowerCase()}`);
    });
    this.countSet = countSet;
    const count = h(
      'p',
      { class: 'va-gallery__count va-t-meta' },
      h('span', { id: ID.count, class: 'va-gallery__shown', role: 'status' }, shown, ` / ${total} schede`),
      h('span', { class: 'va-gallery__byr' }, byRarity),
    );

    /* ── grid (persistent thumbnails) ── */
    this.grid = h('div', {
      id: ID.grid,
      class: 'va-gallery__grid',
      dataset: { grid: true },
      role: 'group',
      'aria-label': 'Schede',
      'aria-describedby': ID.gridHelp,
    });
    const gridHelp = h('p', { id: ID.gridHelp, class: 'va-sr' }, "Frecce per scegliere una scheda, Invio per riprodurre l'entrata.");
    const empty = h('p', { class: 'va-gallery__empty va-t-body va-gone' }, 'Nessuna scheda');
    this.emptyGone = flag(empty, 'va-gone');
    for (const card of cards) {
      const node = this.thumb(card);
      const e: Entry = {
        card,
        node,
        hay: norm([card.name, card.short ?? '', card.series, ...card.tags, RARITY[card.rarity].label, MEDIUM_HAY[card.medium]].join(' ')),
      };
      this.base.push(e);
      this.cache.set(card.id, e);
      this.byNode.set(node, e);
    }
    this.entries = [...this.base];

    /* ── detail ── */
    const kRarity = h('span', { class: 'va-rarity' }, '');
    const kOvr = h('span', { class: 'va-num3 va-gallery__n' }, '');
    const kNo = h('span', { class: 'va-gallery__n' }, '');
    this.setRarity = text(kRarity);
    this.setOvr = text(kOvr);
    this.setNo = text(kNo);
    this.nameEl = h('h3', { id: ID.name, class: 'va-gallery__name va-t-title-s' }, '');
    this.setName = text(this.nameEl);
    this.nameWrap = flag(this.nameEl, 'is-wrap');
    const series = h('dd', { class: 'va-gallery__dd va-t-body' }, '');
    const entrance = h('dd', { class: 'va-gallery__dd va-t-body' }, '');
    this.setSeries = text(series);
    this.setEntrance = text(entrance);
    this.entranceKind = attr(entrance, 'data-kind');
    const statList = h(
      'ul',
      { class: 'va-gallery__stats' },
      STAT_KEYS.map((_k, i) => {
        const num = h('span', { class: 'va-num3 va-gallery__n va-t-meta' }, '');
        const li = h(
          'li',
          { class: 'va-gallery__stat' },
          h('span', { class: 'va-gallery__word va-t-word' }, CATEGORY_WORDS[i] ?? ''),
          num,
          h('span', { class: 'va-gallery__bar', 'aria-hidden': 'true' }, h('i')),
        );
        this.stats.push({ el: li, set: text(num), best: flag(li, 'is-best') });
        return li;
      }),
    );
    const playBtn = h(
      'button',
      { type: 'button', class: 'va-gallery__play va-t-word', dataset: { play: true } },
      glyph('play'),
      h('span', null, 'Riproduci entrata'),
      ' ',
      h('kbd', { 'aria-hidden': 'true' }, 'Invio'),
    );
    const skip = h('p', { class: 'va-gallery__skip va-t-label va-gone', dataset: { skip: true } }, h('kbd', null, 'Spazio'), ' ', h('span', null, '· salta'));
    this.skipGone = flag(skip, 'va-gone');
    this.detail = h(
      'section',
      { class: 'va-gallery__detail va-gone', 'aria-labelledby': ID.name },
      h('p', { class: 'va-gallery__kicker va-t-label' }, kRarity, ' · OVR ', kOvr, ' · Nº ', kNo),
      this.nameEl,
      h(
        'dl',
        { class: 'va-gallery__facts' },
        h('dt', { class: 'va-gallery__dt va-t-label' }, 'Serie'),
        series,
        h('dt', { class: 'va-gallery__dt va-t-label' }, 'Entrata'),
        entrance,
      ),
      statList,
      h('div', { class: 'va-gallery__actions' }, playBtn, skip),
    );
    this.detailGone = flag(this.detail, 'va-gone');

    this.root = h(
      'section',
      { class: 'va-gallery va-panel va-plate-bg va-fade va-hidden', dataset: { interactive: true }, 'aria-labelledby': ID.title },
      head,
      search,
      mediumGroup,
      rarityGroup,
      count,
      this.grid,
      empty,
      gridHelp,
      this.detail,
    );
    this.root.inert = true;
    this.root.setAttribute('aria-hidden', 'true');
    this.playingFlag = flag(this.root, 'is-playing');
    const before = opts.before && opts.before.parentNode === host ? opts.before : null;
    host.insertBefore(this.root, before);

    /* ── behaviour ── */
    this.presses.push(
      armedPress(
        closeBtn,
        () => {
          this.click();
          this.opts.onClose();
        },
        { armed: true },
      ),
      armedPress(
        playBtn,
        () => {
          if (this.sel) this.play(this.sel);
        },
        { armed: true },
      ),
    );
    this.q.addEventListener('input', () => {
      this.query = this.q.value;
      this.dirty = true;
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        this.applyFilter();
      }, DEBOUNCE_MS);
    });
    this.q.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === 'ArrowDown') && this.cursor) {
        e.preventDefault();
        // a held Enter (e.g. the one that opened the gallery) never jumps into the grid
        if (e.repeat) return;
        if (this.timer) {
          window.clearTimeout(this.timer);
          this.timer = 0;
          this.applyFilter();
        }
        const c = this.cursor;
        if (!c) return;
        c.node.focus({ preventScroll: true });
        this.reveal(c.node);
      }
    });
    this.grid.addEventListener('click', (e) => this.onGridClick(e));
    this.grid.addEventListener('keydown', (e) => this.onGridKey(e));
    // an entrance is running: Enter / Space never activate a button of the panel, they reach the director (skip)
    const guard = (e: KeyboardEvent): void => {
      if (!this.isPlaying || (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar')) return;
      const t = e.target;
      if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement) return;
      e.preventDefault();
    };
    this.root.addEventListener('keydown', guard, true);
    this.root.addEventListener('keyup', guard, true);

    this.applyFilter();
    this.fit();
    addEventListener('resize', this.onResize);
  }

  /* ──────────────────────────────────────────────────────────────
     Facade API
     ────────────────────────────────────────────────────────────── */
  get isOpen(): boolean {
    return !this.root.classList.contains('va-hidden');
  }

  /** Show the panel (the filter of the last visit is kept). `focus`: put the focus in the search field (keyboard entry). */
  open(opts: { focus?: boolean } = {}): void {
    if (this.dirty) this.applyFilter();
    this.fit();
    show(this.root, true);
    this.fitLongNames();
    if (opts.focus) this.q.focus({ preventScroll: true });
  }

  close(): void {
    this.stopped();
    show(this.root, false);
  }

  /**
   * Lens shift for the camera (fraction of the screen width): half the panel's right edge, so the pedestal is
   * centred in the space right of the panel. Fits the panel to the current viewport first (call it before `open()`).
   */
  shift(): number {
    return this.panelRight() / Math.max(1, innerWidth) / 2;
  }

  /**
   * Right edge of the panel in px (MythicTitle.setOffsetLeft). Phone portrait: 0, the panel is a bottom sheet
   * (no lens shift, the gallery pose frames the slab above it).
   */
  panelRight(): number {
    if (formFactor() === 'phone-portrait') return 0;
    this.fit();
    return this.root.offsetLeft + this.root.offsetWidth;
  }

  /** The director plays `id` (HUDController.galleryPlaying): select it and show «Spazio · salta» until it ends. */
  playing(id: string): void {
    const e = this.cache.get(id);
    if (e) {
      if (this.list.includes(e)) this.setCursor(e);
      this.select(e);
    }
    this.setPlaying(true);
    this.watch?.kill();
    const fallback = (e?.card.cinematic ? PLAY_MYTHIC : PLAY_STANDARD) + LOAD_ALLOWANCE;
    let elapsed = 0;
    let seen = false;
    const tick = (): void => {
      elapsed += WATCH_TICK;
      const active = this.entranceActive();
      if (active === null) {
        if (elapsed >= fallback) return this.stopped();
      } else if (active) seen = true;
      else if (seen || elapsed >= START_TIMEOUT) return this.stopped();
      if (elapsed >= MAX_PLAY) return this.stopped();
      this.watch = delayed(WATCH_TICK, tick);
    };
    this.watch = delayed(WATCH_TICK, tick);
  }

  /** An entrance started here is running (the facade routes Enter / Space to the director's skip then). */
  get entrancePlaying(): boolean {
    return this.isPlaying;
  }

  /** The entrance is over (or the gallery closes): back to the idle state. */
  stopped(): void {
    this.watch?.kill();
    this.watch = null;
    this.setPlaying(false);
  }

  /**
   * ?audit probe (G15, §8.4 point 6): clone the thumbnail nodes into the cache so the grid holds ≈ n × roster nodes
   * (same `data-id`, `data-probe`), without touching the data. `n ≤ 1` removes the clones. Returns the node count.
   */
  probe(n: number): number {
    for (const e of this.entries) if (!this.base.includes(e)) e.node.remove();
    this.entries = [...this.base];
    const N = this.base.length;
    const extra = N ? Math.max(0, Math.floor(N * (n - 1))) : 0;
    for (let i = 0; i < extra; i++) {
      const src = this.base[i % N]!;
      const node = src.node.cloneNode(true) as HTMLButtonElement;
      node.dataset.probe = '';
      node.tabIndex = -1;
      node.removeAttribute('aria-current');
      const e: Entry = { card: src.card, node, hay: src.hay };
      this.entries.push(e);
      this.byNode.set(node, e);
    }
    if (this.cursor && !this.base.includes(this.cursor)) this.setCursor(null);
    this.dirty = true;
    if (this.isOpen) this.applyFilter();
    return this.entries.length;
  }

  dispose(): void {
    removeEventListener('resize', this.onResize);
    if (this.raf) cancelAnimationFrame(this.raf);
    window.clearTimeout(this.timer);
    this.watch?.kill();
    for (const p of this.presses) p.dispose();
    this.root.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Build
     ────────────────────────────────────────────────────────────── */
  private thumb(c: GalleryCard): HTMLButtonElement {
    const label = c.short ?? c.name;
    const name = h('span', { class: 'va-thumb__name va-t-word', 'aria-hidden': 'true' }, label);
    // the longest run the browser cannot break (a hyphen is a break opportunity): from 9 letters it may not fit
    const word = label
      .toLocaleUpperCase('it-IT')
      .split(/\s+/)
      .flatMap((w) => w.split(/(?<=-)/))
      .reduce((a, b) => (b.length > a.length ? b : a), '');
    if (word.length >= LONG_WORD) {
      name.dataset.long = '';
      this.longNames.push({ el: name, word });
    }
    return h(
      'button',
      { type: 'button', class: 'va-thumb', dataset: { id: c.id }, tabIndex: -1, style: { '--rc': `var(--c-r-${c.rarity})` } },
      // `loading` before `src`: the portrait is fetched only when its row comes near the scrollport
      h('img', { class: 'va-thumb__img', alt: '', loading: 'lazy', decoding: 'async', draggable: 'false', width: '160', height: '160', src: c.image }),
      h('span', { class: 'va-thumb__bar', 'aria-hidden': 'true' }),
      name,
      h('span', { class: 'va-sr' }, `${c.name} · ${RARITY[c.rarity].label}`),
    );
  }

  /**
   * The em width of every long thumbnail word (`--em-w`, no tracking), measured once on a canvas after the fonts
   * load: gallery.css fits it to the thumbnail (`100cqi / --em-w`), from `--t-word` down to the 11 px label floor,
   * so «BARBABIANCA» stays whole instead of «BARBABIANC / A» (§5). No layout read.
   */
  private fitLongNames(): void {
    if (this.longFitted || !this.longNames.length) return;
    const fonts = document.fonts;
    if (fonts && fonts.status !== 'loaded') {
      void fonts.ready.then(() => this.fitLongNames());
      return;
    }
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    const cs = getComputedStyle(this.longNames[0].el);
    ctx.font = `${cs.fontWeight} 100px ${cs.fontFamily}`;
    for (const { el, word } of this.longNames) setVar(el, '--em-w', (ctx.measureText(word).width / 100).toFixed(3));
    this.longFitted = true;
  }

  /* ──────────────────────────────────────────────────────────────
     Layout
     ────────────────────────────────────────────────────────────── */
  /**
   * `--gal-w` = span-4 + edge, capped so that the P0 targets of the gallery pose (pedestal + slab), moved right by
   * the lens shift (half the panel width), still start `--guard` right of the panel: w ≤ 2 × (x0 − guard).
   */
  private fit(): void {
    const vw = innerWidth;
    const vh = innerHeight;
    const key = `${vw}x${vh}`;
    if (key === this.fitKey) return;
    this.fitKey = key;
    const m = gridMetrics(vw, vh);
    const ideal = m.span4 + m.edge;
    const p0 = p0Bounds('gallery', 'gallery', vw, vh);
    let w = ideal;
    if (p0) w = Math.min(w, 2 * (p0.x0 - m.guard));
    w = Math.max(w, Math.min(ideal, GAL_MIN));
    setVar(this.root, '--gal-w', `${w.toFixed(1)}px`);
  }

  /** Character name: one line at `--t-title-s`, fitted down to 18 px, else two balanced lines (never an ellipsis). */
  private fitName(): void {
    setVar(this.detail, '--name-fit', null);
    this.nameWrap(false);
    const need = this.nameEl.scrollWidth;
    const room = this.nameEl.clientWidth;
    if (room <= 0 || need <= room + 0.5) return;
    const base = Number.parseFloat(getComputedStyle(this.nameEl).fontSize) || NAME_FLOOR;
    const fs = Math.floor(base * (room / need) * 10) / 10;
    if (fs >= NAME_FLOOR) setVar(this.detail, '--name-fit', `${fs}px`);
    else {
      setVar(this.detail, '--name-fit', `${Math.min(base, NAME_FLOOR)}px`);
      this.nameWrap(true);
    }
  }

  /** Scroll the grid (only the grid) so `node` is fully visible. */
  private reveal(node: HTMLElement): void {
    const g = this.grid;
    const top = node.offsetTop;
    const bottom = top + node.offsetHeight;
    if (top < g.scrollTop) g.scrollTop = top;
    else if (bottom > g.scrollTop + g.clientHeight) g.scrollTop = bottom - g.clientHeight;
  }

  private columns(): number {
    const n = getComputedStyle(this.grid).gridTemplateColumns.split(' ').filter(Boolean).length;
    return n > 0 ? n : 5;
  }

  /* ──────────────────────────────────────────────────────────────
     Filter
     ────────────────────────────────────────────────────────────── */
  private setMedium(key: MediumFilter): void {
    this.click();
    this.medium = key;
    for (const b of this.mediumBtns) b.pressed(b.key === key);
    this.flush();
  }

  private setRarityFilter(key: RarityFilter): void {
    this.click();
    this.rarity = key;
    for (const b of this.rarityBtns) b.pressed(b.key === key);
    this.flush();
  }

  /** Filters apply at once (a pending search debounce is folded in). */
  private flush(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
    this.query = this.q.value;
    this.applyFilter();
  }

  /** One pass over the cache, then at most one `replaceChildren` (only when the attached list changes). */
  private applyFilter(): void {
    this.dirty = false;
    const terms = norm(this.query).split(/\s+/).filter(Boolean);
    const counts: Record<Rarity, number> = { common: 0, rare: 0, epic: 0, mythic: 0 };
    const list: Entry[] = [];
    for (const e of this.entries) {
      if (this.medium !== 'all' && e.card.medium !== this.medium) continue;
      if (terms.length && !terms.every((t) => e.hay.includes(t))) continue;
      counts[e.card.rarity]++;
      if (this.rarity !== 'all' && e.card.rarity !== this.rarity) continue;
      list.push(e);
    }
    if (!sameList(list, this.list)) {
      this.grid.replaceChildren(...list.map((e) => e.node));
      this.list = list;
      this.grid.scrollTop = 0;
      if (!this.cursor || !list.includes(this.cursor)) this.setCursor(list[0] ?? null);
    }
    this.emptyGone(list.length > 0);
    this.setShown(list.length);
    for (const r of RARITY_ORDER) this.countSet[r](counts[r]);
  }

  /* ──────────────────────────────────────────────────────────────
     Grid
     ────────────────────────────────────────────────────────────── */
  private setCursor(e: Entry | null): void {
    if (this.cursor === e) return;
    if (this.cursor) this.cursor.node.tabIndex = -1;
    this.cursor = e;
    if (e) e.node.tabIndex = 0;
  }

  private entryOf(t: EventTarget | null): Entry | null {
    const node = t instanceof Element ? t.closest('.va-thumb') : null;
    return (node && this.byNode.get(node)) ?? null;
  }

  private onGridClick(e: MouseEvent): void {
    const entry = this.entryOf(e.target);
    if (!entry) return;
    const pt = (e as PointerEvent).pointerType;
    const pointer = typeof pt === 'string' ? pt !== '' : e.detail > 0;
    this.setCursor(entry);
    this.play(entry);
    if (pointer && document.activeElement === entry.node) entry.node.blur();
  }

  private onGridKey(e: KeyboardEvent): void {
    const entry = this.entryOf(e.target);
    if (!entry) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
      // native activation plays; a held key never replays
      if (e.repeat) e.preventDefault();
      return;
    }
    const i = this.list.indexOf(entry);
    if (i < 0) return;
    const cols = this.columns();
    const last = this.list.length - 1;
    let j: number;
    switch (e.key) {
      case 'ArrowLeft':
        j = Math.max(0, i - 1);
        break;
      case 'ArrowRight':
        j = Math.min(last, i + 1);
        break;
      case 'ArrowUp':
        j = i - cols >= 0 ? i - cols : i;
        break;
      case 'ArrowDown':
        j = i + cols <= last ? i + cols : i;
        break;
      case 'Home':
        j = 0;
        break;
      case 'End':
        j = last;
        break;
      default:
        return;
    }
    e.preventDefault();
    if (j === i) return;
    const next = this.list[j]!;
    this.setCursor(next);
    next.node.focus({ preventScroll: true });
    this.reveal(next.node);
    this.select(next);
  }

  private play(e: Entry): void {
    this.click();
    this.select(e);
    this.opts.onPlay(e.card.id);
  }

  /* ──────────────────────────────────────────────────────────────
     Detail
     ────────────────────────────────────────────────────────────── */
  private select(e: Entry): void {
    if (this.sel && this.sel.node !== e.node) this.sel.node.removeAttribute('aria-current');
    e.node.setAttribute('aria-current', 'true');
    const same = this.sel?.card === e.card;
    this.sel = e;
    if (same) return;
    const c = e.card;
    setVar(this.detail, '--rc', `var(--c-r-${c.rarity})`);
    this.setRarity(RARITY[c.rarity].label);
    this.setOvr(c.overall);
    this.setNo(String(c.serial).padStart(3, '0'));
    this.setName(c.name);
    this.setSeries(c.series);
    this.setEntrance(c.entrance);
    this.entranceKind(c.cinematic ? 'cinematic' : 'archetype');
    c.stats.forEach((v, i) => {
      const s = this.stats[i];
      if (!s) return;
      s.set(v);
      setVar(s.el, '--v', (Math.max(0, Math.min(100, v)) / 100).toFixed(3));
      s.best(i === c.best);
    });
    this.detailGone(false);
    this.fitName();
    if (this.cursor) this.reveal(this.cursor.node);
    // phones: the card sits at the top of the scrolling panel (css/phone.css), bring it into view
    if (formFactor() !== 'desktop') this.root.scrollTop = 0;
  }

  private setPlaying(on: boolean): void {
    if (this.isPlaying === on) return;
    this.isPlaying = on;
    this.playingFlag(on);
    this.skipGone(!on);
  }
}
