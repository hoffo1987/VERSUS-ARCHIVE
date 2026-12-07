import type { PlayerId } from '../../engine/layout';
import { armedPress, attr, flag, h, setVar, show, text, type ArmedPress } from './dom';
import { g, outcomeGlyph, setGlyph } from './glyphs';
import { countsSr, countsText, detailSr, detailText, type TeamColLike } from './team-data';
import { CATEGORY_WORDS, type TeamCounts, type TeamSheetApi } from './types';
import { teamLanes, type ZoneSolver } from './zones';

/**
 * Squadra · S (docs/UI-DESIGN.md §1 «Squadra», §2 «Nome dei personaggi», «Sinergie», §3.6.4, §8.3, §9, §10):
 * `.va-team` (id `va-team`), a measured panel, sibling of the Scheda under #hud. The root's visibility IS the
 * open state (`show()`), as the audits read it.
 *
 * - **band** (on request, everywhere): a real `<table>` of 7 category columns in the Scheda's rectangle, which it
 *   replaces (≈ 800 × 136 at 720p): word · ■ P1 short name · P1 total · ◀/▶/= (who is ahead NOW) · P2 total ·
 *   ● P2 short name; an empty slot is «—» in ink-3. Below, the synergy counts «■ 6 · +41 · aura +5» and
 *   «● 4 · +22»; their detail (label, slots, bonus) appears in the table's prompt on focus, hover or tap of a count.
 *   Names: `short` (≤ 14) or the full name, fitted down to 12 px, then 2 balanced lines (never an ellipsis).
 * - **lanes** (persistent): only when `teamLanes(solver.solve('idle', 'place'))` passes (outer lane ≥ 280 px and
 *   H ≥ 900: today 3440×1440). Two vertical plates (7 rows word · name · total + the count), P2 mirrored.
 *
 * Keys and pointer (§3.6.4, §8.3), in capture on `window`, ignored while a sheet blocks (`blocked`), in text
 * inputs, with Ctrl / Meta / Alt, and when the phase does not allow it (`setAvailable(false)`: title, lobby,
 * gallery, mythic cinema, victory):
 * - S opens and closes it (both variants);
 * - band only: Esc closes it without opening the pause (its auto-repeats are swallowed until the key is up);
 *   1–7, R, P close it and propagate (the game acts normally); a press outside the panel closes it and is
 *   consumed (`pointerdown` and the following `click`), so it never places a slab.
 * No focus is ever moved here; focus inside the panel is dropped when it closes (`show`).
 */

type Setter = (v: string | number | null | undefined) => void;
type AttrSetter = (v: string | number | boolean | null | undefined) => void;
type Flag = (on: boolean) => void;

/** A column as the facade passes it: the shared `TeamCol` (+ `x2`, `current`, `full` from `teamView`). */
export type TeamColIn = TeamColLike & { current?: boolean; code?: string };

export interface TeamSheetOptions {
  /** the ZoneSolver: decides the variant (lanes at 3440×1440) and re-checks it when the viewport changes */
  zones?: Pick<ZoneSolver, 'solve' | 'onChange'> | null;
  /** a sheet (modifier, pause, notice) blocks the input now; default: a visible, non-leaving `.va-modal` */
  blocked?: () => boolean;
  /** the panel opened / closed (the facade mirrors it on the Masthead button: `setTeamOpen`) */
  onToggle?: (open: boolean) => void;
  /** SFX of a button press */
  click?: () => void;
}

interface BandCol {
  word: Setter;
  current: Flag;
  ariaCurrent: AttrSetter;
  x2: Flag;
  x2Sr: Flag;
  names: [NameCell, NameCell];
  totals: [TotalCell, TotalCell];
  cmpIcon: HTMLElement;
  cmpGone: Flag;
  cmpSr: Setter;
}

interface NameCell {
  td: HTMLTableCellElement;
  span: HTMLSpanElement;
  set: Setter;
  empty: Flag;
  hidden: AttrSetter;
  sr: Setter;
  wrap: Flag;
}

interface TotalCell {
  set: Setter;
  empty: Flag;
  trail: Flag;
  hidden: AttrSetter;
}

interface LaneRow {
  name: Setter;
  nameEmpty: Flag;
  total: Setter;
  totalEmpty: Flag;
  x2: Flag;
}

interface Lane {
  rows: LaneRow[];
  count: Setter;
  countSr: Setter;
}

interface CountBtn {
  el: HTMLButtonElement;
  /** the detail for screen readers (`aria-describedby`), outside the button so it is not part of its name */
  detailEl: HTMLSpanElement;
  text: Setter;
  sr: Setter;
  detailSr: Setter;
  pressed: AttrSetter;
  press: ArmedPress;
}

const COLS = 7;
/** Smallest name size before wrapping to 2 lines (px, §5: 12 px for anything read). */
const NAME_MIN_PX = 12;
const SIDES: readonly PlayerId[] = [0, 1];

const isTextInput = (t: EventTarget | null): boolean => {
  if (!(t instanceof HTMLElement)) return false;
  if (t.isContentEditable) return true;
  if (t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement) return true;
  if (t instanceof HTMLInputElement) return !['button', 'checkbox', 'radio', 'range', 'submit', 'reset', 'color', 'file', 'image'].includes(t.type);
  return false;
};

const isGameKey = (k: string): boolean => /^[1-7]$/.test(k) || k === 'r' || k === 'R' || k === 'p' || k === 'P';

const EMPTY_COUNTS: TeamCounts = { links: 0, bonus: 0, aura: 0, detail: [] };

export class TeamSheet implements TeamSheetApi {
  readonly root: HTMLElement;
  private readonly host: HTMLElement;
  private readonly opts: TeamSheetOptions;
  private readonly cols: BandCol[] = [];
  private readonly counts: [CountBtn, CountBtn];
  private readonly lanes: [Lane, Lane];
  private readonly closePress: ArmedPress;
  private readonly variantAttr: AttrSetter;
  private readonly hostTeam: AttrSetter;
  private readonly hintGone: Flag;
  private readonly detailGone: Flag;
  private readonly setDetail: Setter;
  private readonly detailSeal: HTMLElement;
  private readonly toggles = new Set<(open: boolean) => void>();
  private readonly unsubZones: (() => void) | null;
  /** category words of the two lanes (P1 rows 0–6, P2 rows 7–13) */
  private readonly laneWords: Setter[] = [];

  private kind: 'band' | 'lanes' = 'band';
  private sizeKey = '';
  private available = false;
  private bandOn = false;
  private lanesOn = true;
  private shown = false;
  private lastCounts: readonly [TeamCounts, TeamCounts] = [EMPTY_COUNTS, EMPTY_COUNTS];
  private hovered: PlayerId | null = null;
  private focused: PlayerId | null = null;
  private pinned: PlayerId | null = null;
  private namesDirty = true;
  private eatClick = false;
  private eatTimer: ReturnType<typeof setTimeout> | null = null;
  private escHeld = false;

  constructor(host: HTMLElement, opts: TeamSheetOptions = {}) {
    this.host = host;
    this.opts = opts;

    /* ── band: the table ── */
    const headRow = h('tr', null, h('td', { class: 'va-team__corner' }));
    const rows = {
      name0: h('tr', { class: 'va-team__row is-name', dataset: { side: 0 } }, h('th', { scope: 'row', class: 'va-team__rh' }, g('p1', 'P1'))),
      // the totals carry their seal too: a row with `data-side` is never told apart by position alone (G8)
      tot0: h('tr', { class: 'va-team__row is-total', dataset: { side: 0 } }, h('th', { scope: 'row', class: 'va-team__rh' }, g('p1', 'Totale P1'))),
      cmp: h('tr', { class: 'va-team__row is-cmp' }, h('th', { scope: 'row', class: 'va-team__rh' }, h('span', { class: 'va-sr' }, 'Avanti adesso'))),
      tot1: h('tr', { class: 'va-team__row is-total', dataset: { side: 1 } }, h('th', { scope: 'row', class: 'va-team__rh' }, g('p2', 'Totale P2'))),
      name1: h('tr', { class: 'va-team__row is-name', dataset: { side: 1 } }, h('th', { scope: 'row', class: 'va-team__rh' }, g('p2', 'P2'))),
    };
    for (let i = 0; i < COLS; i++) {
      const word = h('span', { class: 'va-team__w' }, CATEGORY_WORDS[i] ?? '');
      const x2 = h('span', { class: 'va-team__x2 va-gone', 'aria-hidden': 'true' }, '×2');
      const x2Sr = h('span', { class: 'va-sr va-gone' }, ', vale 2 punti');
      const th = h('th', { scope: 'col', class: 'va-team__word' }, word, x2, x2Sr);
      headRow.append(th);
      const nameCell = (tr: HTMLTableRowElement): NameCell => {
        const span = h('span', { class: 'va-team__nm is-empty', 'aria-hidden': 'true' }, '—');
        const sr = h('span', { class: 'va-sr' }, 'libero');
        const td = h('td', { class: 'va-team__name' }, span, sr);
        tr.append(td);
        return {
          td,
          span,
          set: text(span),
          empty: flag(span, 'is-empty'),
          hidden: attr(span, 'aria-hidden'),
          sr: text(sr),
          wrap: flag(span, 'is-wrap'),
        };
      };
      const totalCell = (tr: HTMLTableRowElement): TotalCell => {
        const span = h('span', { class: 'va-team__tv va-num3 is-empty', dataset: { num: true }, 'aria-hidden': 'true' }, '—');
        tr.append(h('td', { class: 'va-team__tot' }, span));
        return { set: text(span), empty: flag(span, 'is-empty'), trail: flag(span, 'is-trail'), hidden: attr(span, 'aria-hidden') };
      };
      const n0 = nameCell(rows.name0);
      const t0 = totalCell(rows.tot0);
      const cmpIcon = h('i', { class: 'va-g va-gone', dataset: { g: 'eq' }, 'aria-hidden': 'true' });
      const cmpSr = h('span', { class: 'va-sr' });
      rows.cmp.append(h('td', { class: 'va-team__cmp' }, cmpIcon, cmpSr));
      const t1 = totalCell(rows.tot1);
      const n1 = nameCell(rows.name1);
      this.cols.push({
        word: text(word),
        current: flag(th, 'is-current'),
        ariaCurrent: attr(th, 'aria-current'),
        x2: flag(x2, 'va-gone'),
        x2Sr: flag(x2Sr, 'va-gone'),
        names: [n0, n1],
        totals: [t0, t1],
        cmpIcon,
        cmpGone: flag(cmpIcon, 'va-gone'),
        cmpSr: text(cmpSr),
      });
    }
    const table = h(
      'table',
      { class: 'va-team__table' },
      h('caption', { class: 'va-sr' }, 'Le due squadre, categoria per categoria: nome, totale e chi è avanti adesso.'),
      h('thead', null, headRow),
      h('tbody', null, rows.name0, rows.tot0, rows.cmp, rows.tot1, rows.name1),
    );

    /* ── band: the foot (counts, prompt, close) ── */
    const countBtn = (p: PlayerId): CountBtn => {
      const vis = h('span', { class: 'va-team__ct', 'aria-hidden': 'true' }, '0 · +0');
      const sr = h('span', { class: 'va-sr' });
      const dsr = h('span', { class: 'va-sr', id: `va-team-detail-${p}` });
      const el = h(
        'button',
        {
          type: 'button',
          class: 'va-team__count',
          dataset: { side: p },
          'aria-pressed': 'false',
          'aria-describedby': `va-team-detail-${p}`,
          on: {
            focus: () => this.focusCount(p, true),
            blur: () => this.focusCount(p, false),
            pointerenter: (e: PointerEvent) => {
              if (e.pointerType === 'mouse') this.hoverCount(p, true);
            },
            pointerleave: (e: PointerEvent) => {
              if (e.pointerType === 'mouse') this.hoverCount(p, false);
            },
          },
        },
        p === 0 ? g('p1') : null,
        vis,
        p === 1 ? g('p2') : null,
        sr,
      );
      const press = armedPress(el, () => this.pinCount(p), { stopKeys: true });
      return { el, detailEl: dsr, text: text(vis), sr: text(sr), detailSr: text(dsr), pressed: attr(el, 'aria-pressed'), press };
    };
    this.counts = [countBtn(0), countBtn(1)];
    this.detailSeal = h('i', { class: 'va-g', dataset: { g: 'p1' }, 'aria-hidden': 'true' });
    const detail = h('span', { class: 'va-team__detail' });
    const detailWrap = h('span', { class: 'va-team__dwrap va-gone' }, this.detailSeal, detail);
    const hint = h(
      'span',
      { class: 'va-team__hint' },
      h('span', { class: 'va-team__fine' }, 'S o Esc per chiudere'),
      h('span', { class: 'va-team__coarse' }, 'Tocca fuori per chiudere'),
    );
    const prompt = h('p', { class: 'va-team__prompt', 'aria-hidden': 'true' }, hint, detailWrap);
    const closeBtn = h(
      'button',
      { type: 'button', class: 'va-team__close', 'aria-keyshortcuts': 'S Escape' },
      h('span', { 'aria-hidden': 'true' }, '×'),
      h('span', { class: 'va-sr' }, 'Chiudi la squadra'),
    );
    this.closePress = armedPress(
      closeBtn,
      () => {
        this.opts.click?.();
        this.toggle(false);
      },
      { stopKeys: true },
    );
    const foot = h(
      'div',
      { class: 'va-team__foot' },
      this.counts[0].el,
      prompt,
      this.counts[1].el,
      closeBtn,
      this.counts[0].detailEl,
      this.counts[1].detailEl,
    );
    const band = h('div', { class: 'va-team__band' }, table, foot);

    /* ── lanes: two vertical plates ── */
    const lane = (p: PlayerId): [HTMLElement, Lane] => {
      const list = h('ol', { class: 'va-team__lrows' });
      const laneRows: LaneRow[] = [];
      for (let i = 0; i < COLS; i++) {
        const word = h('span', { class: 'va-team__lw' }, CATEGORY_WORDS[i] ?? '');
        const x2 = h('span', { class: 'va-team__x2 va-gone', 'aria-hidden': 'true' }, '×2');
        const name = h('span', { class: 'va-team__ln is-empty' }, '—');
        const tot = h('span', { class: 'va-team__lt va-num3 is-empty', dataset: { num: true } }, '—');
        list.append(h('li', { class: 'va-team__lrow' }, h('span', { class: 'va-team__lwc' }, word, x2), name, tot));
        laneRows.push({
          name: text(name),
          nameEmpty: flag(name, 'is-empty'),
          total: text(tot),
          totalEmpty: flag(tot, 'is-empty'),
          x2: flag(x2, 'va-gone'),
        });
        this.laneWords.push(text(word));
      }
      const count = h('span', { class: 'va-team__lcv', 'aria-hidden': 'true' }, '0 · +0');
      const countSr = h('span', { class: 'va-sr' });
      const el = h(
        'div',
        { class: 'va-team__lane va-plate-bg', dataset: { side: p } },
        h('p', { class: 'va-team__lhead' }, p === 0 ? g('p1', 'P1') : null, h('span', null, 'SQUADRA'), p === 1 ? g('p2', 'P2') : null),
        list,
        h('p', { class: 'va-team__lcount' }, p === 0 ? g('p1') : null, count, p === 1 ? g('p2') : null, countSr),
      );
      return [el, { rows: laneRows, count: text(count), countSr: text(countSr) }];
    };
    const [laneL, l0] = lane(0);
    const [laneR, l1] = lane(1);
    this.lanes = [l0, l1];
    const lanes = h('div', { class: 'va-team__lanes' }, laneL, h('span', { class: 'va-team__gap', 'aria-hidden': 'true' }), laneR);

    this.root = h(
      'section',
      {
        class: 'va-team va-panel va-plate-bg va-hidden',
        id: 'va-team',
        'aria-label': 'Squadra',
        dataset: { variant: 'band' },
        inert: true,
        'aria-hidden': 'true',
      },
      band,
      lanes,
    );
    this.variantAttr = attr(this.root, 'data-variant');
    this.hostTeam = attr(host, 'data-va-team');
    this.hintGone = flag(hint, 'va-gone');
    this.detailGone = flag(detailWrap, 'va-gone');
    this.setDetail = text(detail);
    for (const c of this.counts) c.press.disarm();
    this.closePress.disarm();

    host.appendChild(this.root);
    this.writeCounts();
    if (opts.onToggle) this.toggles.add(opts.onToggle);
    this.unsubZones = opts.zones ? opts.zones.onChange(() => this.checkVariant()) : null;
    if (!opts.zones && typeof window !== 'undefined') window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
    window.addEventListener('pointerdown', this.onPointerDown, true);
    window.addEventListener('click', this.onClick, true);
    this.checkVariant();
  }

  /* ──────────────────────────────────────────────────────────────
     Public API
     ────────────────────────────────────────────────────────────── */
  /** band (on request, replaces the Scheda) or lanes (21:9 persistent). */
  get variant(): 'band' | 'lanes' {
    return this.kind;
  }

  /** The panel is on screen. */
  get open(): boolean {
    return this.shown;
  }

  /**
   * The phase allows the Squadra (DRAFT_*, FINAL_SWAP, SHOWDOWN, SUDDEN_DEATH, not in the mythic cinema): S works
   * and the lanes show. `false` closes the band and hides the lanes.
   */
  setAvailable(on: boolean): void {
    if (this.available === on) return;
    this.available = on;
    if (!on) this.bandOn = false;
    this.render();
  }

  /** Write both teams (only what changed). `cols`: 7 columns in category order (`teamView(gs).cols`). */
  set(cols: readonly TeamColIn[], counts: readonly [TeamCounts, TeamCounts]): void {
    for (let i = 0; i < COLS; i++) {
      const col = cols[i];
      if (col) this.writeCol(i, col);
    }
    this.lastCounts = counts;
    this.writeCounts();
    if (this.shown && this.kind === 'band' && this.namesDirty) this.fitNames();
  }

  /** Open / close (no argument: flip). In the band variant it opens only while available. */
  toggle(on?: boolean): void {
    if (this.kind === 'lanes') {
      this.lanesOn = on ?? !this.lanesOn;
    } else {
      const next = on ?? !this.bandOn;
      this.bandOn = next && this.available;
    }
    this.render();
  }

  /** Listen to open / close. Returns the unsubscribe function. */
  onToggle(cb: (open: boolean) => void): () => void {
    this.toggles.add(cb);
    return () => {
      this.toggles.delete(cb);
    };
  }

  /** Remove listeners and the panel. */
  dispose(): void {
    this.bandOn = false;
    this.render();
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    window.removeEventListener('pointerdown', this.onPointerDown, true);
    window.removeEventListener('click', this.onClick, true);
    window.removeEventListener('resize', this.onResize);
    this.unsubZones?.();
    if (this.eatTimer) clearTimeout(this.eatTimer);
    for (const c of this.counts) c.press.dispose();
    this.closePress.dispose();
    this.toggles.clear();
    this.root.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Writing
     ────────────────────────────────────────────────────────────── */
  private writeCol(i: number, col: TeamColIn): void {
    const c = this.cols[i];
    if (!c) return;
    const x2 = !!col.x2;
    this.laneWords[i]?.(col.word);
    this.laneWords[i + COLS]?.(col.word);
    c.word(col.word);
    c.x2(!x2);
    c.x2Sr(!x2);
    const cur = !!col.current;
    c.current(cur);
    c.ariaCurrent(cur ? 'true' : null);
    const both = col.totals[0] !== null && col.totals[1] !== null;
    for (const p of SIDES) {
      const name = col.names[p];
      const n = c.names[p];
      const before = n.span.textContent;
      n.set(name ?? '—');
      if (n.span.textContent !== before) this.namesDirty = true;
      n.empty(name === null);
      n.hidden(name === null ? 'true' : null);
      n.sr(name === null ? 'libero' : '');
      const tot = col.totals[p];
      const t = c.totals[p];
      t.set(tot ?? '—');
      t.empty(tot === null);
      t.hidden(tot === null ? 'true' : null);
      t.trail(both && col.ahead !== null && col.ahead !== p);
      const lr = this.lanes[p].rows[i];
      if (lr) {
        lr.name(name ?? '—');
        lr.nameEmpty(name === null);
        lr.total(tot ?? '—');
        lr.totalEmpty(tot === null);
        lr.x2(!x2);
      }
    }
    c.cmpGone(!both);
    if (both) setGlyph(c.cmpIcon, outcomeGlyph(col.ahead));
    c.cmpSr(both ? (col.ahead === null ? 'pari' : `${col.ahead === 0 ? 'P1' : 'P2'} avanti`) : '');
  }

  private writeCounts(): void {
    for (const p of SIDES) {
      const k = this.lastCounts[p] ?? EMPTY_COUNTS;
      const b = this.counts[p];
      b.text(countsText(k));
      b.sr(countsSr(k, p));
      b.detailSr(detailSr(k));
      const l = this.lanes[p];
      l.count(countsText(k));
      l.countSr(countsSr(k, p));
    }
    this.writeDetail();
  }

  /** The prompt: the detail of the hovered / focused / pinned count, else the closing hint. */
  private writeDetail(): void {
    const p = this.hovered ?? this.focused ?? this.pinned;
    for (const s of SIDES) this.counts[s].pressed(this.pinned === s ? 'true' : 'false');
    if (p === null) {
      this.hintGone(false);
      this.detailGone(true);
      return;
    }
    setGlyph(this.detailSeal, p === 0 ? 'p1' : 'p2');
    this.setDetail(detailText(this.lastCounts[p] ?? EMPTY_COUNTS));
    this.hintGone(true);
    this.detailGone(false);
  }

  private focusCount(p: PlayerId, on: boolean): void {
    if (on) this.focused = p;
    else if (this.focused === p) this.focused = null;
    this.writeDetail();
  }

  private hoverCount(p: PlayerId, on: boolean): void {
    if (on) this.hovered = p;
    else if (this.hovered === p) this.hovered = null;
    this.writeDetail();
  }

  /** Tap / click / Enter on a count: pin its detail (again: unpin). */
  private pinCount(p: PlayerId): void {
    this.opts.click?.();
    this.pinned = this.pinned === p ? null : p;
    this.writeDetail();
  }

  /**
   * Names fit down to 12 px, then wrap to 2 balanced lines (§5: never an ellipsis). One batch of writes (reset),
   * one of reads, one of writes; only while the band is on screen and the names changed.
   */
  private fitNames(): void {
    this.namesDirty = false;
    const cells: NameCell[] = [];
    for (const c of this.cols) cells.push(c.names[0], c.names[1]);
    for (const n of cells) {
      setVar(n.span, '--fit', null);
      n.wrap(false);
    }
    const first = cells[0];
    if (!first) return;
    const base = Number.parseFloat(getComputedStyle(first.span).fontSize) || NAME_MIN_PX;
    const plan = cells.map((n) => {
      const avail = n.td.clientWidth;
      const need = n.span.scrollWidth;
      if (!avail || !need || need <= avail) return { size: null as number | null, wrap: false };
      const size = Math.floor(((base * avail) / need) * 2) / 2;
      return size >= NAME_MIN_PX ? { size, wrap: false } : { size: NAME_MIN_PX, wrap: true };
    });
    cells.forEach((n, k) => {
      const q = plan[k];
      if (!q) return;
      setVar(n.span, '--fit', q.size === null || q.size >= base ? null : `${q.size}px`);
      n.wrap(q.wrap);
    });
  }

  /* ──────────────────────────────────────────────────────────────
     Variant and visibility
     ────────────────────────────────────────────────────────────── */
  private readonly onResize = (): void => this.checkVariant();

  /** lanes when the solver's idle lanes are wide enough (cached per viewport size), else band. */
  private checkVariant(): void {
    if (typeof innerWidth === 'undefined') return;
    const key = `${innerWidth}x${innerHeight}`;
    if (key === this.sizeKey) return;
    this.sizeKey = key;
    let next: 'band' | 'lanes' = 'band';
    const zones = this.opts.zones;
    if (zones) {
      try {
        const z = zones.solve('idle', 'place');
        const l = teamLanes(z);
        if (l) {
          next = 'lanes';
          setVar(this.root, '--team-l0', `${Math.round(l.left[0])}px`);
          setVar(this.root, '--team-lw', `${Math.round(l.left[1] - l.left[0])}px`);
          setVar(this.root, '--team-rw', `${Math.round(l.right[1] - l.right[0])}px`);
          setVar(this.root, '--team-rpad', `${Math.round(z.w - l.right[1])}px`);
        }
      } catch {
        next = 'band';
      }
    }
    if (next !== this.kind) {
      this.kind = next;
      this.variantAttr(next);
      if (next === 'lanes') this.bandOn = false;
    }
    this.namesDirty = true;
    this.render();
  }

  private render(): void {
    const vis = this.available && (this.kind === 'band' ? this.bandOn : this.lanesOn);
    const band = vis && this.kind === 'band';
    this.hostTeam(band ? 'open' : null);
    if (vis === this.shown) {
      if (band && this.namesDirty) this.fitNames();
      return;
    }
    this.shown = vis;
    show(this.root, vis);
    if (band) {
      for (const c of this.counts) c.press.arm();
      this.closePress.arm();
      this.fitNames();
    } else {
      for (const c of this.counts) c.press.disarm();
      this.closePress.disarm();
      this.hovered = this.focused = this.pinned = null;
      this.writeDetail();
    }
    for (const cb of [...this.toggles]) {
      try {
        cb(vis);
      } catch (err) {
        console.error('[hud] team onToggle failed', err);
      }
    }
  }

  private isBlocked(): boolean {
    if (this.opts.blocked) return this.opts.blocked();
    return !!this.host.querySelector('.va-modal:not(.va-hidden):not(.is-leaving)');
  }

  /* ──────────────────────────────────────────────────────────────
     Input (capture on window)
     ────────────────────────────────────────────────────────────── */
  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (!this.available || this.isBlocked() || isTextInput(e.target)) return;
    const k = e.key;
    if (k === 's' || k === 'S') {
      e.preventDefault();
      e.stopPropagation();
      if (!e.repeat) this.toggle();
      return;
    }
    if (k === 'Escape' && this.escHeld) {
      if (e.repeat) {
        // the auto-repeat of the Esc that closed the panel must not open the pause
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      this.escHeld = false;
    }
    if (this.kind !== 'band' || !this.shown) return;
    if (k === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.escHeld = true;
      this.toggle(false);
      return;
    }
    // a game key closes the panel and acts normally
    if (isGameKey(k)) this.toggle(false);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === 'Escape') this.escHeld = false;
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.eatClick = false;
    if (this.kind !== 'band' || !this.shown || this.isBlocked()) return;
    const t = e.target;
    if (t instanceof Node && this.root.contains(t)) return;
    // a press outside closes the panel and reaches nothing (it must not place a slab)
    e.preventDefault();
    e.stopPropagation();
    this.eatClick = true;
    if (this.eatTimer) clearTimeout(this.eatTimer);
    this.eatTimer = setTimeout(() => {
      this.eatClick = false;
      this.eatTimer = null;
    }, 1000);
    this.toggle(false);
  };

  private readonly onClick = (e: MouseEvent): void => {
    if (!this.eatClick) return;
    this.eatClick = false;
    if (this.eatTimer) clearTimeout(this.eatTimer);
    this.eatTimer = null;
    e.preventDefault();
    e.stopPropagation();
  };
}
