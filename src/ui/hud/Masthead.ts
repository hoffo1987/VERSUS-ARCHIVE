import type { PlayerId } from '../../engine/layout';
import { CATEGORIES } from '../../config/categories';
import { armedPress, attr, flag, flip, h, setVar, show, text, type ArmedPress } from './dom';
import { outcomeGlyph, setGlyph, sideGlyph } from './glyphs';
import { CALM, DUR_MS, EASE, MotionScope, finishAll, moveS } from './motion';
import { CATEGORY_WORDS, type MastMode, type MastheadApi, type RoundCell, type SeatInfo } from './types';

/**
 * Masthead, zone T (docs/UI-DESIGN.md §1 «Turno», §2, §3.1, §3.5.1, §6, §7.2): `.va-top`, a 12-column row with
 * three separate plates — P1 seat (columns 1–3), rail (5–8), P2 seat (10–12) — plus the MOD description row.
 *
 * - Seat: ■ / ● seal, name (`data-pname`, fitted ONCE per name change with measureText, never below 12 px),
 *   «TU» / «CPU» tag, status chips «REROLL ×1» / «SWAP ×1» (draft) or the score in Mono 700 (showdown),
 *   a 4 px bar in the player colour on the outer edge, inverted paper when the seat is active.
 * - Rail, draft: «03/14» (Mono 700) + 14 ticks (P1 solid, P2 hatched 45°, current one pulses unless CALM),
 *   or a phase label («SCAMBIO FINALE · ■ P1») that replaces label and ticks.
 *   Rail, showdown: a 7-cell strip (category code, full word in `.va-sr`, ◀ / ▶ / = once played, «×2» on CAPITANO).
 *   Both modes: the «S» button (Squadra) and the MOD chip (label, never the code; absent with STANDARD) whose
 *   description is reachable by hover, focus and tap (`aria-describedby`). DOM order S → MOD is the Tab order of §10.
 * - The seats hold no targets; the rail holds one row of targets (44 px on coarse pointers, Testata 52 px).
 *
 * DOM built once; afterwards only text / class / attribute / custom-property updates.
 */

const TICKS = 14;
const ROUNDS = 7;
const CAP_SLOT = 6;
/** Minimum player-name size (px): the type minimum for anything read (§5). */
const NAME_MIN_PX = 12;
/** --tr-name in em. */
const NAME_TRACK = 0.02;
/** Sub-pixel safety margin of the name fit (px). */
const FIT_SAFETY = 2;

type Setter = (v: string | number | null | undefined) => void;
type Toggle = (on: boolean) => void;
type AttrSetter = (v: string | number | boolean | null | undefined) => void;

interface ChipRefs {
  el: HTMLElement;
  count: Setter;
  sr: Setter;
  spent: Toggle;
}

interface SeatRefs {
  side: PlayerId;
  el: HTMLElement;
  glyph: HTMLElement;
  name: HTMLElement;
  tag: HTMLElement;
  chips: HTMLElement;
  score: HTMLElement;
  setName: Setter;
  setTag: Setter;
  tagGone: Toggle;
  setScore: Setter;
  setTurn: Setter;
  paper: Toggle;
  active: Toggle;
  wrapDraft: Toggle;
  wrapShow: Toggle;
  reroll: ChipRefs;
  swap: ChipRefs;
  nameVal: string;
  tagVal: SeatInfo['tag'];
  scoreVal: number | null;
}

interface TickRefs {
  el: HTMLElement;
  owner: AttrSetter;
  state: AttrSetter;
}

interface CellRefs {
  el: HTMLElement;
  mark: HTMLElement;
  g1: HTMLElement;
  g2: HTMLElement;
  g2Gone: Toggle;
  x2Gone: Toggle;
  state: AttrSetter;
  sr: Setter;
  winner: PlayerId | null | undefined;
}

/** Options of the Masthead. */
export interface MastheadOptions {
  /** The «S» button: open / close the Squadra (the S key itself is handled by the facade). */
  onTeam?: () => void;
}

/** A FLIP destination inside the Masthead. */
export type MastTarget = 'seat0' | 'seat1' | 'label' | 'mod';

const px = (v: string): number => Number.parseFloat(v) || 0;
const pad2 = (n: number): string => String(n).padStart(2, '0');
/** «VELOCITÀ» → «Velocità» (screen-reader sentences). */
const sentence = (w: string): string => (w ? w.charAt(0) + w.slice(1).toLowerCase() : w);
const sideWord = (p: PlayerId): string => (p === 0 ? 'P1' : 'P2');

let measureCtx: CanvasRenderingContext2D | null | undefined;
function ctx2d(): CanvasRenderingContext2D | null {
  if (measureCtx === undefined) measureCtx = document.createElement('canvas').getContext('2d');
  return measureCtx;
}

let uid = 0;

/** A rail label layer (phase label or Targa fallback): text, optional seal side and player name. */
interface RailLabel {
  text: string;
  side?: PlayerId;
  name?: string;
}

export class Masthead implements MastheadApi {
  /** `.va-top` (measured panel). */
  readonly root: HTMLElement;
  private readonly opts: MastheadOptions;
  private readonly seats: readonly [SeatRefs, SeatRefs];
  private readonly rail: HTMLElement;
  private readonly railLabelMode: AttrSetter;
  private readonly label: HTMLElement;
  private readonly lText: Setter;
  private readonly lSr: Setter;
  private readonly lGlyph: HTMLElement;
  private readonly lName: Setter;
  private readonly lSealGone: readonly Toggle[];
  private readonly labelHeld: Toggle;
  private readonly ticksBox: HTMLElement;
  private readonly ticks: TickRefs[] = [];
  private readonly cells: CellRefs[] = [];
  private readonly teamBtn: HTMLButtonElement;
  private readonly teamExpanded: AttrSetter;
  private readonly teamPress: ArmedPress;
  private readonly mod: HTMLButtonElement;
  private readonly modLabel: Setter;
  private readonly modGone: Toggle;
  private readonly modHeld: Toggle;
  private readonly modExpanded: AttrSetter;
  private readonly modPress: ArmedPress;
  private readonly desc: HTMLElement;
  private readonly descText: Setter;
  private readonly descGone: Toggle;
  private readonly scope = new MotionScope();

  private curMode: MastMode = 'draft';
  private progress = { done: 0, total: TICKS, first: 0 as PlayerId, drafting: true };
  private phaseLabel: RailLabel | null = null;
  private fallback: RailLabel | null = null;
  private modOn = false;
  private modHeldOn = false;
  private descHover = false;
  private descFocus = false;
  private descPinned = false;
  private x2 = false;
  private fontWait = false;
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(host: HTMLElement, opts: MastheadOptions = {}) {
    this.opts = opts;
    this.seats = [this.buildSeat(0), this.buildSeat(1)];

    /* ── rail: label ── */
    const lText = h('span', null, '01/14');
    const lSep = h('span', { class: 'va-gone' }, ' · ');
    this.lGlyph = h('i', { class: 'va-g va-gone', dataset: { g: 'p1' }, 'aria-hidden': 'true' });
    const lName = h('span', { class: 'va-gone' });
    const lSr = h('span', { class: 'va-sr' }, 'Estrazione 1 di 14');
    this.label = h(
      'span',
      { class: 'va-rail__label va-t-label is-on' },
      h('span', { class: 'va-rail__vis', 'aria-hidden': 'true' }, lText, lSep, this.lGlyph, lName),
      lSr,
    );
    this.lText = text(lText);
    this.lSr = text(lSr);
    this.lName = text(lName);
    this.lSealGone = [flag(lSep, 'va-gone'), flag(this.lGlyph, 'va-gone'), flag(lName, 'va-gone')];
    this.labelHeld = flag(this.label, 'is-held');

    /* ── rail: 14 ticks ── */
    this.ticksBox = h('span', { class: 'va-rail__ticks', 'aria-hidden': 'true' });
    for (let i = 0; i < TICKS; i++) {
      const el = h('i', { class: 'va-tick', dataset: { owner: i % 2, t: 'todo' } });
      this.ticksBox.appendChild(el);
      this.ticks.push({ el, owner: attr(el, 'data-owner'), state: attr(el, 'data-t') });
    }

    /* ── rail: showdown strip ── */
    const strip = h('ol', { class: 'va-strip', 'aria-label': 'Categorie dello scontro' });
    for (let i = 0; i < ROUNDS; i++) {
      const g1 = h('i', { class: 'va-g va-g--ink', dataset: { g: 'eq' }, 'aria-hidden': 'true' });
      const g2 = h('i', { class: 'va-g va-g--ink va-gone', dataset: { g: 'eq' }, 'aria-hidden': 'true' });
      const x2 = h('span', { class: 'va-cell__x2 va-gone' }, '×2');
      const mark = h('span', { class: 'va-cell__mark' }, g1, g2, x2);
      const sr = h('span', { class: 'va-sr' }, `${sentence(CATEGORY_WORDS[i] ?? '')}: da giocare`);
      const el = h(
        'li',
        { class: 'va-cell', dataset: { t: 'todo' } },
        h('span', { class: 'va-cell__vis', 'aria-hidden': 'true' }, h('span', { class: 'va-cell__code' }, CATEGORIES[i]?.code ?? ''), mark),
        sr,
      );
      strip.appendChild(el);
      this.cells.push({
        el,
        mark,
        g1,
        g2,
        g2Gone: flag(g2, 'va-gone'),
        x2Gone: flag(x2, 'va-gone'),
        state: attr(el, 'data-t'),
        sr: text(sr),
        winner: undefined,
      });
    }

    /* ── rail: Squadra button (S) ── */
    this.teamBtn = h(
      'button',
      {
        class: 'va-rail__team',
        type: 'button',
        'aria-keyshortcuts': 'S',
        'aria-expanded': 'false',
        title: 'Squadra (S)',
      },
      h('span', { 'aria-hidden': 'true' }, 'S'),
      h('span', { class: 'va-sr' }, 'Squadra'),
    );
    this.teamExpanded = attr(this.teamBtn, 'aria-expanded');
    this.teamPress = armedPress(this.teamBtn, () => this.opts.onTeam?.(), { armed: true });

    /* ── rail: MOD chip + its description (row 2, same columns) ── */
    const descId = `va-mod-desc-${++uid}`;
    const descText = h('span');
    this.desc = h('div', { class: 'va-top__desc va-plate-bg va-gone', id: descId, role: 'tooltip' }, descText);
    this.descText = text(descText);
    this.descGone = flag(this.desc, 'va-gone');
    const modLabel = h('span', { class: 'va-rail__modlabel' });
    this.mod = h(
      'button',
      {
        class: 'va-rail__mod va-gone',
        type: 'button',
        'aria-describedby': descId,
        'aria-controls': descId,
        'aria-expanded': 'false',
      },
      modLabel,
    );
    this.modLabel = text(modLabel);
    this.modGone = flag(this.mod, 'va-gone');
    this.modHeld = flag(this.mod, 'is-held');
    this.modExpanded = attr(this.mod, 'aria-expanded');
    // a tap pins the description (touch has no hover); the keyboard focus already shows it
    this.modPress = armedPress(
      this.mod,
      (_e, via) => {
        if (via !== 'pointer') return;
        this.descPinned = !this.descPinned;
        this.syncDesc();
      },
      { armed: true },
    );
    this.mod.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      this.descHover = true;
      this.syncDesc();
    });
    this.mod.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch') return;
      this.descHover = false;
      this.syncDesc();
    });
    this.mod.addEventListener('focus', () => {
      this.descFocus = this.mod.matches(':focus-visible');
      this.syncDesc();
    });
    this.mod.addEventListener('blur', () => {
      this.descFocus = false;
      this.syncDesc();
    });
    document.addEventListener('pointerdown', this.onDocPointer, true);

    this.rail = h(
      'div',
      { class: 'va-rail va-plate-bg', dataset: { label: 'progress' } },
      this.label,
      this.ticksBox,
      strip,
      this.teamBtn,
      this.mod,
    );
    this.railLabelMode = attr(this.rail, 'data-label');

    this.root = h(
      'div',
      {
        class: 'va-top va-row12 va-panel va-fade va-hidden',
        dataset: { mode: 'draft' },
        inert: true,
        'aria-hidden': 'true',
      },
      this.seats[0].el,
      this.rail,
      this.seats[1].el,
      this.desc,
    );
    host.appendChild(this.root);
    window.addEventListener('resize', this.onResize);
  }

  /* ──────────────────────────────────────────────────────────────
     Seats
     ────────────────────────────────────────────────────────────── */
  private buildSeat(side: PlayerId): SeatRefs {
    const chip = (kind: 'reroll' | 'swap', word: string): ChipRefs => {
      const count = h('span', { class: 'va-seat__n', dataset: { num: true } }, '×1');
      const sr = h('span', { class: 'va-sr' }, `${sentence(word)} disponibile`);
      const el = h(
        'span',
        { class: 'va-seat__chip va-t-label', dataset: { chip: kind } },
        h('span', { 'aria-hidden': 'true' }, h('span', { class: 'va-seat__cw', dataset: { short: word.charAt(0) } }, word), ' ', count),
        sr,
      );
      return { el, count: text(count), sr: text(sr), spent: flag(el, 'is-spent') };
    };
    const reroll = chip('reroll', 'REROLL');
    const swap = chip('swap', 'SWAP');
    const glyph = h('i', { class: 'va-g', dataset: { g: sideGlyph(side) }, 'aria-hidden': 'true' });
    const name = h('span', { class: 'va-seat__name', dataset: { pname: side } });
    const tag = h('span', { class: 'va-seat__tag va-t-label va-gone' });
    const digits = h('span', { class: 'va-seat__digits' }, '0');
    const score = h('span', { class: 'va-seat__score', dataset: { num: true } }, digits, h('span', { class: 'va-sr' }, ' punti'));
    const chips = h('span', { class: 'va-seat__chips' }, reroll.el, swap.el);
    const turn = h('span', { class: 'va-sr' });
    const el = h(
      'div',
      { class: 'va-seat va-plate-bg', dataset: { side } },
      glyph,
      h('span', { class: 'va-sr' }, sideWord(side)),
      name,
      tag,
      chips,
      score,
      turn,
    );
    return {
      side,
      el,
      glyph,
      name,
      tag,
      chips,
      score,
      setName: text(name),
      setTag: text(tag),
      tagGone: flag(tag, 'va-gone'),
      setScore: text(digits),
      setTurn: text(turn),
      paper: flag(el, 'va-paper'),
      active: flag(el, 'is-active'),
      wrapDraft: flag(name, 'is-wrap'),
      wrapShow: flag(name, 'is-wrap-sd'),
      reroll,
      swap,
      nameVal: '',
      tagVal: null,
      scoreVal: null,
    };
  }

  /**
   * Names, tags, status chips and scores of both seats (diffed: call it from every `update()`).
   * The name fit (measureText, down to 12 px) runs only when a name or a tag changes, plus on resize.
   */
  setPlayers(seats: readonly [SeatInfo, SeatInfo]): void {
    let refit = false;
    for (const info of seats) {
      const s = this.seats[info.side];
      if (s.nameVal !== info.name || s.tagVal !== info.tag) refit = true;
      s.nameVal = info.name;
      s.tagVal = info.tag;
      s.setName(info.name);
      s.setTag(info.tag ?? '');
      s.tagGone(!info.tag);
      this.setChips(info.side, info.reroll, info.swap);
      this.setScore(info.side, info.score);
    }
    if (refit) this.fitNames();
  }

  /** Status chips of a seat: «REROLL ×1» / «SWAP ×1» while available, «×0» on a dashed chip once spent. */
  setChips(p: PlayerId, reroll: boolean, swap: boolean): void {
    const s = this.seats[p];
    s.reroll.count(reroll ? '×1' : '×0');
    s.reroll.sr(reroll ? 'Reroll disponibile' : 'Reroll usato');
    s.reroll.spent(!reroll);
    s.swap.count(swap ? '×1' : '×0');
    s.swap.sr(swap ? 'Swap disponibile' : 'Swap usato');
    s.swap.spent(!swap);
  }

  /** Score digits of a seat (shown in showdown mode only; `null` = 0). A change in showdown flashes in. */
  setScore(p: PlayerId, n: number | null): void {
    const s = this.seats[p];
    const v = n ?? 0;
    if (s.scoreVal === v) return;
    const first = s.scoreVal === null;
    s.scoreVal = v;
    s.setScore(v);
    if (!first && this.curMode === 'showdown' && this.visible)
      this.scope.add(s.score.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: DUR_MS.state, easing: EASE.enter }));
  }

  /** The active seat turns to inverted paper (`--dur-state`); `null` = nobody (showdown, victory). */
  setActive(p: PlayerId | null): void {
    for (const s of this.seats) {
      const on = s.side === p;
      s.paper(on);
      s.active(on);
      s.setTurn(on ? 'di turno' : '');
    }
  }

  /** Screen rectangle of a seat plate (destination of the turn Targa's FLIP). */
  rectOfSeat(p: PlayerId): DOMRect {
    return this.seats[p].el.getBoundingClientRect();
  }

  /* ──────────────────────────────────────────────────────────────
     Rail: progress, label, modifier, strip
     ────────────────────────────────────────────────────────────── */
  /**
   * Draft progress: `done` picks made (= drawIndex), `first` = who drew first (tick i belongs to (first + i) % 2),
   * `drafting` = a draw is in progress (its tick pulses and the label reads `done + 1`).
   */
  setProgress(done: number, total: number, first: PlayerId = 0, drafting = done < total): void {
    const t = Math.max(1, Math.min(TICKS, total));
    this.progress = { done, total: t, first, drafting };
    this.ticks.forEach((k, i) => {
      k.el.classList.toggle('va-gone', i >= t);
      k.owner(((first + i) % 2) as PlayerId);
      k.state(i < done ? 'done' : i === done && drafting ? 'now' : 'todo');
    });
    this.renderLabel();
  }

  /**
   * Phase label replacing «03/14» and the ticks («SCAMBIO FINALE · ■ P1»): `setLabel('SCAMBIO FINALE', 0)`.
   * With `side` the seal and `name` (default «P1» / «P2») follow the text. `null` restores the progress label.
   */
  setLabel(text: string | null, side?: PlayerId, name?: string): void {
    this.phaseLabel = text === null ? null : { text, side, name };
    this.renderLabel();
  }

  /**
   * Targa level-3 fallback (§3.6.2, the Targa's `RailFallback`): the occupant's text goes to the rail label and wins
   * over the phase label until `null` gives the label back. Shown in showdown mode too (next to the strip).
   */
  setFallback(text: string | null, side?: PlayerId): void {
    this.fallback = text === null ? null : { text, side };
    this.renderLabel();
  }

  private renderLabel(): void {
    const lab = this.fallback ?? this.phaseLabel;
    this.railLabelMode(this.fallback ? 'fallback' : this.phaseLabel ? 'phase' : 'progress');
    if (!lab) {
      for (const gone of this.lSealGone) gone(true);
      const { done, total, drafting } = this.progress;
      const n = Math.max(1, Math.min(total, drafting ? done + 1 : done));
      this.lText(`${pad2(n)}/${pad2(total)}`);
      this.lSr(`Estrazione ${n} di ${total}`);
      return;
    }
    const { text, side, name } = lab;
    for (const gone of this.lSealGone) gone(side === undefined);
    this.lText(text);
    if (side !== undefined) {
      const who = name ?? sideWord(side);
      setGlyph(this.lGlyph, sideGlyph(side));
      this.lName(who);
      this.lSr(`${text} · ${who === sideWord(side) ? who : `${sideWord(side)} ${who}`}`);
    } else this.lSr(text);
  }

  /**
   * Keep a rail part laid out but invisible while the Targa says the same thing (§2: never the same datum in two
   * places at once): `label` during the turn / FINAL SWAP Targa, `mod` during the modifier Targa. Release it when
   * the Targa's FLIP lands.
   */
  hold(part: 'label' | 'mod', on: boolean): void {
    if (part === 'label') this.labelHeld(on);
    else {
      this.modHeldOn = on;
      this.modHeld(on);
      this.syncDesc();
    }
  }

  /**
   * MOD chip: the modifier LABEL (never its code), its one-sentence effect as the description (hover, focus, tap),
   * its colour only as a mark. `null` (STANDARD) = no chip.
   */
  setModifier(label: string | null, blurb = '', color?: string): void {
    this.modOn = !!label;
    this.modGone(!label);
    this.modLabel(label ?? '');
    this.descText(blurb);
    setVar(this.mod, '--mc', color ?? null);
    if (!label) this.descPinned = false;
    this.syncDesc();
  }

  /**
   * Showdown strip: `cells[i]` is round i (category order); `current` the round being played; `x2` = OVERDRIVE
   * («×2» on CAPITANO, ◀◀ / ▶▶ once that round is won).
   */
  setRounds(cells: readonly RoundCell[], current: number | null, x2 = this.x2): void {
    this.x2 = x2;
    for (let i = 0; i < ROUNDS; i++) {
      const c = this.cells[i]!;
      const cell = cells[i];
      const word = sentence(cell?.word || CATEGORY_WORDS[i] || '');
      const winner = cell?.winner;
      const played = winner !== undefined;
      const double = x2 && i === CAP_SLOT;
      c.state(played ? 'done' : i === current ? 'now' : 'todo');
      c.x2Gone(!double);
      const glyph = outcomeGlyph(winner ?? null);
      setGlyph(c.g1, glyph);
      setGlyph(c.g2, glyph);
      c.g2Gone(!(double && played && winner !== null));
      let state: string;
      if (!played) state = i === current ? 'in corso' : 'da giocare';
      else {
        const who = winner === null ? 'pari' : `punto a ${this.seatLabel(winner)}`;
        state = cell?.totals ? `${who}, ${cell.totals[0]} a ${cell.totals[1]}` : who;
      }
      c.sr(`${word}${double ? ' (vale 2 punti)' : ''}: ${state}`);
      if (played && c.winner === undefined && this.curMode === 'showdown' && this.visible)
        this.scope.add(c.mark.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR_MS.state, easing: EASE.enter }));
      c.winner = winner;
    }
  }

  private seatLabel(p: PlayerId): string {
    const name = this.seats[p].nameVal;
    return name ? `${sideWord(p)} ${name}` : sideWord(p);
  }

  /** «S» button state (the Squadra is open). */
  setTeamOpen(on: boolean): void {
    this.teamExpanded(on);
  }

  /* ──────────────────────────────────────────────────────────────
     Mode, visibility, FLIP rectangles
     ────────────────────────────────────────────────────────────── */
  get currentMode(): MastMode {
    return this.curMode;
  }

  /**
   * Draft ↔ showdown (§7.2): the rail FLIPs to its new width (`--dur-stage`), the 7 cells come in with `--stagger`,
   * the seats swap their chips for the score digits (`--dur-swap`). Under CALM: fades only. `instant` for a reset.
   */
  mode(m: MastMode, instant = false): void {
    if (m === this.curMode) return;
    this.finish();
    const mutate = (): void => {
      this.curMode = m;
      this.root.dataset.mode = m;
    };
    if (instant || !this.visible) {
      mutate();
      return;
    }
    void flip([this.rail, this.seats[0].el, this.seats[1].el], mutate, { duration: DUR_MS.stage, scale: false });
    const dy = moveS();
    const rise = (el: HTMLElement, delay: number, duration: number): void => {
      const kf: Keyframe[] =
        CALM || !dy
          ? [{ opacity: 0 }, { opacity: 1 }]
          : [
              { opacity: 0, transform: `translateY(${dy}px)` },
              { opacity: 1, transform: 'translateY(0px)' },
            ];
      this.scope.add(el.animate(kf, { duration, delay, easing: EASE.enter, fill: 'backwards' }));
    };
    const swapDur = DUR_MS.swap || DUR_MS.state;
    if (m === 'showdown') {
      const step = DUR_MS.stagger;
      const each = Math.max(DUR_MS.state, DUR_MS.stage - step * (ROUNDS - 1));
      this.cells.forEach((c, i) => rise(c.el, i * step, each));
      for (const s of this.seats) rise(s.score, 0, swapDur);
    } else {
      rise(this.label, 0, DUR_MS.stage);
      rise(this.ticksBox, 0, DUR_MS.stage);
      for (const s of this.seats) rise(s.chips, 0, swapDur);
    }
  }

  /** Alias of `mode()`. */
  setMode(m: MastMode, instant = false): void {
    this.mode(m, instant);
  }

  /** Bring every running Masthead motion to its end state (§7.3). */
  finish(): void {
    this.scope.skip();
    finishAll(this.rail);
    for (const s of this.seats) finishAll(s.el);
  }

  /** Show / hide the whole Testata (mythic cinema and victory hide it; `.va-fade`: in --dur-panel, out --dur-state). */
  show(on: boolean, instant = false): void {
    if (!on) {
      this.descPinned = false;
      this.descHover = false;
      this.syncDesc();
    }
    show(this.root, on, instant);
  }

  get visible(): boolean {
    return !this.root.classList.contains('va-hidden');
  }

  /**
   * Area (px²) the Masthead really occupies: the two seats, the rail and the MOD description when it shows. The
   * root `.va-top` is the 12-column row across the frame, so its box is not what the Scheda's budget subtracts
   * (§3.6.3 «sui rettangoli reali», §9 «Testata: 2 sedi + binario»). 0 when hidden.
   */
  occupiedArea(): number {
    if (!this.visible) return 0;
    const area = (el: Element): number => {
      const r = el.getBoundingClientRect();
      return r.width * r.height;
    };
    let sum = area(this.seats[0].el) + area(this.rail) + area(this.seats[1].el);
    if (!this.desc.classList.contains('va-gone')) sum += area(this.desc);
    return sum;
  }

  /** Screen rectangle of a FLIP destination (falls back to the rail when the part is not laid out). */
  rectOf(target: MastTarget): DOMRect {
    const el =
      target === 'seat0'
        ? this.seats[0].el
        : target === 'seat1'
          ? this.seats[1].el
          : target === 'label'
            ? this.label
            : this.mod;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 ? r : this.rail.getBoundingClientRect();
  }

  /** Remove the global listeners. */
  dispose(): void {
    document.removeEventListener('pointerdown', this.onDocPointer, true);
    window.removeEventListener('resize', this.onResize);
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
    this.teamPress.dispose();
    this.modPress.dispose();
    this.scope.kill();
  }

  /* ──────────────────────────────────────────────────────────────
     MOD description
     ────────────────────────────────────────────────────────────── */
  private syncDesc(): void {
    const on = this.modOn && !this.modHeldOn && this.visible && (this.descHover || this.descFocus || this.descPinned);
    this.descGone(!on);
    this.modExpanded(on);
  }

  private readonly onDocPointer = (e: PointerEvent): void => {
    if (!this.descPinned) return;
    const t = e.target;
    if (t instanceof Node && this.mod.contains(t)) return;
    this.descPinned = false;
    this.syncDesc();
  };

  /* ──────────────────────────────────────────────────────────────
     Name fit (§3.5.1): from --t-name down to 12 px, never below; draft and showdown widths
     ────────────────────────────────────────────────────────────── */
  private readonly onResize = (): void => {
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      this.fitNames();
    }, 100);
  };

  private fitNames(): void {
    if (typeof document === 'undefined') return;
    const fonts = document.fonts;
    if (fonts && fonts.status !== 'loaded' && !this.fontWait) {
      this.fontWait = true;
      void fonts.ready.then(() => {
        this.fontWait = false;
        this.measureNames();
      });
    }
    this.measureNames();
  }

  private measureNames(): void {
    const c = ctx2d();
    const W = this.root.clientWidth;
    if (!c || !W || !this.root.isConnected) return;
    const rcs = getComputedStyle(this.root);
    const gap = px(rcs.columnGap);
    // the seat's grid area: columns 1–3 (P1) or 10–12 (P2); phones span `--seat-cols` columns (css/phone.css)
    const cols = Number.parseFloat(rcs.getPropertyValue('--seat-cols')) || 3;
    const area = (cols * (W - 11 * gap)) / 12 + (cols - 1) * gap;
    for (const s of this.seats) {
      const label = s.nameVal.toUpperCase();
      if (!label) {
        setVar(s.name, '--fs-draft', null);
        setVar(s.name, '--fs-show', null);
        s.wrapDraft(false);
        s.wrapShow(false);
        continue;
      }
      const gcs = getComputedStyle(s.glyph);
      // the glyph is sized on --t-name: its computed font size is the name's starting size
      const base = px(gcs.fontSize);
      if (!base) continue;
      c.font = `600 ${base}px ${getComputedStyle(s.name).fontFamily}`;
      const perPx = (c.measureText(label).width + label.length * NAME_TRACK * base) / base;
      const scs = getComputedStyle(s.el);
      const frame = px(scs.paddingLeft) + px(scs.paddingRight) + px(scs.borderLeftWidth) + px(scs.borderRightWidth);
      const glyphW = s.glyph.getBoundingClientRect().width + px(gcs.marginLeft) + px(gcs.marginRight);
      let tagW = 0;
      if (s.tagVal) {
        const tcs = getComputedStyle(s.tag);
        tagW = s.tag.getBoundingClientRect().width + px(tcs.marginLeft) + px(tcs.marginRight);
      }
      const sc = getComputedStyle(s.score);
      c.font = `700 ${sc.fontSize} ${sc.fontFamily}`;
      const scoreW = c.measureText('00').width + px(sc.marginLeft) + px(sc.marginRight);
      const availDraft = area - frame - glyphW - tagW - FIT_SAFETY;
      const fit = (avail: number): { size: number; wrap: boolean } => {
        const size = Math.floor((avail / perPx) * 4) / 4;
        if (size >= base) return { size: base, wrap: false };
        if (size >= NAME_MIN_PX) return { size, wrap: false };
        return { size: NAME_MIN_PX, wrap: true };
      };
      const d = fit(availDraft);
      const sd = fit(availDraft - scoreW);
      setVar(s.name, '--fs-draft', d.size < base ? `${d.size}px` : null);
      setVar(s.name, '--fs-show', sd.size < base ? `${sd.size}px` : null);
      s.wrapDraft(d.wrap);
      s.wrapShow(sd.wrap);
    }
  }
}
