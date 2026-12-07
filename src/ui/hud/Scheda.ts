import { RARITY } from '../../config/rarity';
import { PLAYER_NAMES, type PlayerId } from '../../engine/layout';
import { armedPress, attr, cancelFlips, flag, flip, h, setVar, show, text, type ArmedPress } from './dom';
import { g, marginGlyph, setGlyph, sideGlyph } from './glyphs';
import { CALM, DUR_MS, EASE, HOLD, MotionScope, moveS } from './motion';
import { occupantText } from './scheda-data';
import type { Actions, ActionState, Identity, PlaceCol, Prompt, PromptTone, SchedaApi, SwapCol, SwapHead } from './types';
import { density, densityBudget, naturalHeight, type Zones } from './zones';
import { formFactor } from '../../engine/formFactor';

/**
 * Scheda (docs/UI-DESIGN.md §0.5, §1, §3.5, §3.6.1, §3.6.3, §3.6.6, §5, §7.2–§7.5, §8.2–§8.4, §10): `.va-dossier`,
 * the decision panel of the low band. One root, built once:
 * - an identity block (the reveal line «Satoru Gojo · MYTHIC · OVR 86 · motto» in `reveal`, the identity with
 *   rarity · OVR and the synergies it would light in the decision);
 * - one `role="group"` of 7 `button.va-stat[data-col]` with the named areas key / word / num / bar / vs (`name`
 *   in place of `bar` in swap), one Tab stop with a roving tabindex over all 7 columns;
 * - the foot: prompt (seal ■ / ●, sentence, «· 12 s» counter), «2 ⇄ 5», the reason of a disabled button,
 *   Reroll [R] / Scambia [Invio] / Passa [P]; the captain note under it in the first swaps.
 * After the constructor only text / class / attribute / custom-property setters run (0 childList).
 *
 * Modes (`data-mode` on the root): reveal · place · watch · sending · swap. Every change of mode other than into
 * `reveal` finishes the Targa first (`finishTarga`, §0.3). The decision columns enter once the camera tween to idle
 * has run 60% (`zones.afterArrival(HOLD.arrival)`), or at once.
 *
 * Keyboard (§8.3): no automatic focus. Enter / Space act on a column only when the keydown started on it after
 * the decision opened and is not a repeat. Place mode: Enter / Space never leave the column (the director never
 * sees them); swap mode: Space toggles the focused column, Enter cancels the native activation and propagates so
 * the director confirms the swap once; the buttons keep their own (armed) activation and stop Enter / Space.
 * A taken column never calls `onPick`: hover, focus or a tap write its occupant in the prompt (§3.6.6).
 */

/** What the Scheda shows. `hidden` = between phases. */
export type SchedaMode = 'hidden' | 'reveal' | 'place' | 'watch' | 'sending' | 'swap';

/** The ZoneSolver as the Scheda uses it (structural: `ZoneSolver` satisfies it). */
export interface SchedaZones {
  afterArrival(fraction: number, fn: () => void): () => void;
  onChange(cb: (z: Zones) => void): () => void;
  debug?(): Zones;
}

export interface SchedaOptions {
  /** the zone solver: entry at 60% of the camera arrival, low-band heights for the density rule */
  zones?: SchedaZones | null;
  /** close the Targa at once (`targa.finish()`): called on every mode change except into `reveal` */
  finishTarga?: () => void;
  /** real areas (px²) of the Masthead, the low corners and the net line (0 when hidden), for the density budget */
  used?: () => { mast: number; corners: number; net: number };
  /** natural height of the Scheda as occupant of the low band (`null` = gone): wire to `zones.setOccupant` */
  onOccupant?: (height: number | null) => void;
  /** a free column was chosen (click, tap, armed Enter / Space): `handlers.slotKey(i)` */
  onPick?: (i: number) => void;
  /** local hover / focus on a column (free ones in place, any in swap), `null` when it leaves: `handlers.slotHover` */
  onHover?: (i: number | null) => void;
  /** Reroll [R] pressed (enabled): `handlers.reroll()` */
  onReroll?: () => void;
  /** a swap column was toggled: `handlers.slotKey(i)` (the director toggles the pick) */
  onSwapToggle?: (i: number) => void;
  /** Scambia [Invio] pressed (enabled): `handlers.swapConfirm()` */
  onSwapConfirm?: () => void;
  /** Passa [P] pressed: `handlers.swapPass()` */
  onSwapPass?: () => void;
}

/** Options of `reveal()`. */
export interface RevealOptions {
  /** the line enters when this settles: the turn banner's hold (`TurnBanner.show()`), §7.2 */
  after?: Promise<unknown>;
}

/** Extra data of `swap()` that the shared `SwapCol` / `SwapHead` shapes do not carry. */
export interface SwapExtra {
  /** whose team the columns are (group name «Slot di P1», side hooks); omitted = unchanged */
  side?: PlayerId;
  /** the captain note of the first 2 swaps (`CAPTAIN_NOTE`), `null` / omitted = none */
  note?: string | null;
}

type ColState = 'free' | 'taken' | 'locked' | 'sent' | 'swap';
type Setter = (v: string | number | null | undefined) => void;
type AttrSetter = (v: string | number | boolean | null | undefined) => void;
type Flag = (on: boolean) => void;

/** One column and its setters. */
interface Col {
  readonly i: number;
  readonly btn: HTMLButtonElement;
  readonly key: HTMLElement;
  readonly word: HTMLElement;
  readonly name: HTMLElement;
  readonly num: HTMLElement;
  readonly bar: HTMLElement;
  readonly vs: HTMLElement;
  readonly marg: HTMLElement;
  readonly setCode: Setter;
  readonly setWord: Setter;
  readonly setName: Setter;
  readonly setPrev: Setter;
  readonly setTotal: Setter;
  readonly setBonus: Setter;
  readonly setVsVal: Setter;
  readonly setMargin: Setter;
  readonly setPick: Setter;
  readonly srLead: Setter;
  readonly srVs: Setter;
  readonly srMargin: Setter;
  readonly srEnd: Setter;
  readonly srTail: Setter;
  readonly state: AttrSetter;
  readonly disabled: AttrSetter;
  readonly pressed: AttrSetter;
  readonly tab: AttrSetter;
  readonly barStyle: AttrSetter;
  readonly isFree: Flag;
  readonly isTaken: Flag;
  readonly isFocus: Flag;
  readonly isHover: Flag;
  readonly isPicked: Flag;
  readonly isSent: Flag;
  readonly isX2: Flag;
  readonly isZero: Flag;
  readonly hasNext: Flag;
  readonly noVs: Flag;
}

/** One persistent action button. */
interface Btn {
  readonly el: HTMLButtonElement;
  readonly defaultLabel: string;
  readonly setLabel: Setter;
  readonly gone: Flag;
  readonly inert: AttrSetter;
  readonly disabled: AttrSetter;
  readonly described: AttrSetter;
  readonly press: ArmedPress;
}

/** A synergy chip of the identity row. */
interface Chip {
  readonly el: HTMLElement;
  readonly gone: Flag;
  readonly long: AttrSetter;
  readonly setLabel: Setter;
  readonly setFrom: Setter;
  readonly setTo: Setter;
}

const COLS = 7;
/** total that fills the bar (totals reach ≈ 125 with synergy, aura and modifier) */
const BAR_MAX = 120;
/** fit floor of the character name in the identity block (§5) */
const NAME_FLOOR_PX = 18;
/** the identity name never takes more than 2 lines (§5); past that the roster's short name is shown */
const NAME_MAX_LINES = 2;

/** Fit of the identity name for one card at one viewport. */
interface NameFit {
  /** px font size below the token (`null` = `--t-title-s`) */
  size: number | null;
  /** two balanced lines at the floor */
  wrap: boolean;
  /** the full name needs more than 2 lines even at the floor: the short name is shown */
  short: boolean;
}
/** chips longer than this (label + « 2→3») are not short labels any more: 12 px, no wide tracking (§5) */
const LABEL_MAX = 24;

const isSpace = (k: string): boolean => k === ' ' || k === 'Spacebar';
const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const frac = (v: number): string => clamp01(v / BAR_MAX).toFixed(3);
const isDecideTone = (t: PromptTone): boolean => t === 'decide' || t === 'hint';
const modeOfTone = (t: PromptTone): 'place' | 'watch' | 'sending' => (isDecideTone(t) ? 'place' : t === 'sending' ? 'sending' : 'watch');
const now = (): number => performance.now();

/** `.va-sr` span with fixed or settable text. */
const sr = (s = ''): HTMLSpanElement => h('span', { class: 'va-sr' }, s);
/** The «→» of «2→3» / «107 → 114»: an SVG mask (the font subsets have no U+2192), aria-hidden. */
const arrow = (): HTMLElement => h('i', { class: 'va-g va-g--ink', dataset: { g: 'to' }, 'aria-hidden': 'true' });

let uid = 0;

export class Scheda implements SchedaApi {
  /** `.va-dossier` root (a measured panel, sibling under #hud) */
  readonly el: HTMLDivElement;

  private readonly opts: SchedaOptions;
  private readonly group: HTMLDivElement;
  private readonly cols: Col[] = [];
  private readonly foot: HTMLDivElement;
  private readonly noteEl: HTMLParagraphElement;
  private readonly nameEl: HTMLSpanElement;
  private readonly metaEl: HTMLSpanElement;
  private readonly idEl: HTMLDivElement;
  /** focused and blurred when a decision opens with nothing focused: the next Tab lands on the columns (§10) */
  private readonly tabStart: HTMLElement;
  private readonly seal: HTMLElement;
  private readonly chips: Chip[] = [];
  private readonly btns: { reroll: Btn; confirm: Btn; pass: Btn };
  private readonly reasonId: string;
  private readonly motion = new MotionScope();
  private readonly unsubs: (() => void)[] = [];

  /* root attributes / flags */
  private readonly modeAttr: AttrSetter;
  private readonly stageAttr: AttrSetter;
  private readonly sideAttr: AttrSetter;
  private readonly rarityAttr: AttrSetter;
  private readonly densityAttr: AttrSetter;
  private readonly dropAttr: AttrSetter;
  private readonly groupLabel: AttrSetter;
  private readonly tight: Flag;
  /* identity */
  private readonly setName: Setter;
  private readonly setRarity: Setter;
  private readonly setOvr: Setter;
  private readonly setTag: Setter;
  private readonly tagDrop: Flag;
  private readonly nameWrap: Flag;
  private readonly synEmpty: Flag;
  private readonly setMore: Setter;
  private readonly moreGone: Flag;
  /* foot */
  private readonly setPText: Setter;
  private readonly toneAttr: AttrSetter;
  private readonly sealGone: Flag;
  private readonly setCount: Setter;
  private readonly countGone: Flag;
  private readonly setPickA: Setter;
  private readonly setPickB: Setter;
  private readonly picksGone: Flag;
  private readonly setReason: Setter;
  private readonly reasonGone: Flag;
  private readonly setNote: Setter;
  private readonly noteGone: Flag;

  /* state */
  private modeNow: SchedaMode = 'hidden';
  private stage: 'pre' | 'in' = 'pre';
  private side: PlayerId = 0;
  private cardId: string | null = null;
  private nameStr = '';
  /** the roster's short name of the card (`null` = none): the identity falls back to it past 2 lines (§5) */
  private shortStr: string | null = null;
  private placeData: PlaceCol[] | null = null;
  private swapData: SwapCol[] | null = null;
  private readonly colState: ColState[] = Array.from({ length: COLS }, () => 'locked' as ColState);
  private basePrompt: Prompt | null = null;
  private actionsData: Actions = {};
  private interactive = false;
  private suspended = false;
  private armedAt = Number.POSITIVE_INFINITY;
  private spaceArmed = false;
  private roveIdx = -1;
  private pointerIdx: number | null = null;
  private focusIdx: number | null = null;
  private tapIdx: number | null = null;
  private extIdx: number | null = null;
  private sentHover: number | null = null;
  private countOn = false;
  private counterTimer: ReturnType<typeof setTimeout> | null = null;
  private cancelArrival: (() => void) | null = null;
  private token = 0;
  private contentRev = 0;
  private measureKey = '';
  private tightKey = '';
  private lastZones: Zones | null = null;
  private layoutRaf = 0;
  private readonly fits = new Map<string, NameFit>();

  constructor(host: HTMLElement, opts: SchedaOptions = {}) {
    this.opts = opts;
    this.reasonId = `va-dossier-reason-${++uid}`;

    /* identity */
    this.nameEl = h('span', { class: 'va-dossier__name' }, '');
    const rarity = h('span', { class: 'va-dossier__rarity' }, '');
    const ovr = h('span', { class: 'va-dossier__ovr' }, '');
    this.metaEl = h('span', { class: 'va-dossier__meta' }, rarity, ' · ', ovr);
    const tag = h('span', { class: 'va-dossier__tag' }, '');
    const head = h(
      'div',
      { class: 'va-dossier__head' },
      this.nameEl,
      h('span', { class: 'va-dossier__sep', 'aria-hidden': 'true' }, ' · '),
      this.metaEl,
      h('span', { class: 'va-dossier__sep va-dossier__sep--tag', 'aria-hidden': 'true' }, ' · '),
      tag,
    );
    for (let k = 0; k < 2; k++) {
      const label = h('span', { class: 'va-dossier__chiplabel' }, '');
      const from = h('span', null, '');
      const to = h('span', null, '');
      const el = h('span', { class: 'va-dossier__chip va-gone' }, label, ' ', from, arrow(), sr(' a '), to);
      this.chips.push({
        el,
        gone: flag(el, 'va-gone'),
        long: attr(el, 'data-long'),
        setLabel: text(label),
        setFrom: text(from),
        setTo: text(to),
      });
    }
    const more = h('span', { class: 'va-dossier__more va-gone' }, '');
    const syn = h('div', { class: 'va-dossier__syn' }, ...this.chips.map((c) => c.el), more);
    this.idEl = h('div', { class: 'va-dossier__id' }, head, syn);

    /* the decision's sequential-focus starting point, right before the columns (never in the Tab order itself) */
    this.tabStart = h('span', { class: 'va-sr', tabIndex: -1, 'aria-hidden': 'true' });

    /* columns */
    for (let i = 0; i < COLS; i++) this.cols.push(this.buildCol(i));
    this.group = h('div', { class: 'va-dossier__cols', role: 'group', 'aria-label': 'Slot di P1' }, ...this.cols.map((c) => c.btn));

    /* foot */
    this.seal = g('p1');
    const ptext = h('span', { class: 'va-dossier__ptext' }, '');
    const cnum = h('span', { class: 'va-dossier__cnum' }, '');
    const count = h('span', { class: 'va-dossier__count va-gone' }, ' · ', cnum, ' s');
    const prompt = h('p', { class: 'va-dossier__prompt', dataset: { tone: 'decide' } }, this.seal, ptext, count);
    const pickA = h('span', null, '');
    const pickB = h('span', null, '');
    const picks = h('span', { class: 'va-dossier__picks va-gone' }, pickA, ' ', g('swap', ' scambia con '), ' ', pickB);
    const reason = h('span', { class: 'va-dossier__reason va-gone', id: this.reasonId }, '');
    this.btns = {
      reroll: this.buildBtn('Reroll', 'R', 'R', { 'data-reroll': true }, () => this.opts.onReroll?.()),
      confirm: this.buildBtn('Scambia', 'Invio', 'Enter', { 'data-confirm': true }, () => this.opts.onSwapConfirm?.()),
      pass: this.buildBtn('Passa', 'P', 'P', { 'data-pass': true }, () => this.opts.onSwapPass?.()),
    };
    const actions = h('div', { class: 'va-dossier__actions' }, reason, this.btns.reroll.el, this.btns.confirm.el, this.btns.pass.el);
    this.foot = h('div', { class: 'va-dossier__foot' }, prompt, picks, actions);
    // the captain note: its own full-width row under the foot (one line at 720p; the first to go in compact)
    this.noteEl = h('p', { class: 'va-dossier__note va-gone' }, '');

    this.el = h(
      'div',
      {
        class: 'va-dossier va-panel va-plate-bg va-fade va-hidden',
        dataset: { mode: 'reveal', stage: 'pre', player: 0, rarity: 'common', density: 'full', drop: 0 },
        inert: true,
        'aria-hidden': 'true',
      },
      this.idEl,
      this.tabStart,
      this.group,
      this.foot,
      this.noteEl,
    );

    this.modeAttr = attr(this.el, 'data-mode');
    this.stageAttr = attr(this.el, 'data-stage');
    // the seat as plain data (`data-player`, not `data-side`): the card is not a side-coloured sign, and its seat
    // reaches the eye through the prompt's seal when it shows one (G8: every `[data-side]` carries a `[data-g]`)
    this.sideAttr = attr(this.el, 'data-player');
    this.rarityAttr = attr(this.el, 'data-rarity');
    this.densityAttr = attr(this.el, 'data-density');
    this.dropAttr = attr(this.el, 'data-drop');
    this.groupLabel = attr(this.group, 'aria-label');
    this.tight = flag(this.group, 'is-tight');
    this.setName = text(this.nameEl);
    this.setRarity = text(rarity);
    this.setOvr = text(ovr);
    this.setTag = text(tag);
    this.tagDrop = flag(this.el, 'is-tag-drop');
    this.nameWrap = flag(this.nameEl, 'is-wrap');
    this.synEmpty = flag(syn, 'is-empty');
    this.setMore = text(more);
    this.moreGone = flag(more, 'va-gone');
    this.setPText = text(ptext);
    this.toneAttr = attr(prompt, 'data-tone');
    this.sealGone = flag(this.seal, 'va-gone');
    this.setCount = text(cnum);
    this.countGone = flag(count, 'va-gone');
    this.setPickA = text(pickA);
    this.setPickB = text(pickB);
    this.picksGone = flag(picks, 'va-gone');
    this.setReason = text(reason);
    this.reasonGone = flag(reason, 'va-gone');
    this.setNote = text(this.noteEl);
    this.noteGone = flag(this.noteEl, 'va-gone');
    this.sealGone(true);

    /* column events: one listener each on the group (delegated), pointer enter / leave per column */
    this.group.addEventListener('keydown', this.onKeyDown);
    this.group.addEventListener('keyup', this.onKeyUp);
    this.group.addEventListener('click', this.onClick);
    this.group.addEventListener('focusin', this.onFocusIn);
    this.group.addEventListener('focusout', this.onFocusOut);
    this.rove(0);

    host.appendChild(this.el);

    const z = opts.zones;
    if (z) {
      this.lastZones = z.debug?.() ?? null;
      this.unsubs.push(
        z.onChange((zz) => {
          this.lastZones = zz;
          this.layoutSoon();
        }),
      );
    } else if (typeof window !== 'undefined') {
      const onResize = (): void => this.layoutSoon();
      window.addEventListener('resize', onResize);
      this.unsubs.push(() => window.removeEventListener('resize', onResize));
    }
    void document.fonts?.ready.then(() => {
      this.fits.clear();
      this.tightKey = '';
      this.measureKey = '';
      this.layoutSoon();
    });
  }

  /* ──────────────────────────────────────────────────────────────
     Public API
     ────────────────────────────────────────────────────────────── */
  /** Current mode (`hidden` between phases). */
  get mode(): SchedaMode {
    return this.modeNow;
  }

  /** A local decision is open (columns and buttons act). */
  get deciding(): boolean {
    return this.interactive;
  }

  /**
   * One-line reveal «Satoru Gojo · MYTHIC · OVR 86 · motto» (the motto drops when it does not fit). It enters
   * (rising by --move-s over --dur-swap) once `o.after` settles — the turn Targa leaving its hold — or at once.
   * Does not finish the Targa: the line waits for it instead (§7.2).
   */
  reveal(id: Identity, o: RevealOptions = {}): void {
    this.stopWork();
    this.setInteractive(false);
    this.clearLocal();
    this.cardId = id.id;
    this.placeData = null;
    this.swapData = null;
    this.actionsData = {};
    this.renderActions();
    this.writeIdentity(id);
    this.setMode('reveal');
    this.setStage('pre');
    this.measureTag();
    const token = ++this.token;
    const wasShown = this.shown;
    const go = (): void => {
      if (token !== this.token || this.modeNow !== 'reveal' || this.suspended) return;
      this.enterLine(wasShown);
    };
    if (o.after) void o.after.then(go, go);
    else go();
  }

  /**
   * Decision (prompt tone `decide` / `hint`), watch (`watch` / `info`: CPU, remote, after a reroll) or sending
   * (`sending`). The same card twice (watch → decide, decide → sending) only updates; a new card enters: the
   * reveal line becomes the identity (FLIP of the name) and the columns cascade in at 60% of the camera arrival.
   */
  place(id: Identity, cols: readonly PlaceCol[], prompt: Prompt, actions: Actions): void {
    const fam = this.isPlaceFamily();
    const entering = !fam || this.cardId !== id.id || this.side !== id.side || this.suspended;
    if (entering) {
      this.stopWork();
      this.clearLocal();
    }
    this.cardId = id.id;
    this.swapData = null;
    this.writeIdentity(id, !entering && this.stage === 'in');
    const mode = modeOfTone(prompt.tone);
    this.setMode(mode);
    this.writePlace(cols);
    this.actionsData = actions;
    this.setInteractive(mode === 'place' && isDecideTone(prompt.tone));
    this.setBase(prompt);
    this.renderActions();
    if (entering) {
      this.suspended = false;
      this.setStage('pre');
      this.scheduleEnter();
    } else if (this.stage === 'in') this.layoutPass();
  }

  /**
   * Final swap: the 7 columns of the swapping team (word, short name, total or «107 → 114», «vs 104 ▼11»), picks
   * as toggles (2 px border + «1» / «2»), «2 ⇄ 5» once both are picked, Scambia / Passa. Read-only when the prompt
   * tone is not `decide` / `hint` (CPU, remote, sending). `extra.side` names the group, `extra.note` is the
   * captain note. Never shows an aggregate balance (§0.5).
   */
  swap(cols: readonly SwapCol[], head: SwapHead, prompt: Prompt, actions: Actions, extra: SwapExtra = {}): void {
    const side = extra.side ?? prompt.side ?? this.side;
    const entering = this.modeNow !== 'swap' || side !== this.side || this.suspended;
    if (entering) {
      this.stopWork();
      this.clearLocal();
      this.cardId = null;
      this.placeData = null;
      this.swapData = null;
    }
    this.setSide(side);
    this.setMode('swap');
    const before = this.swapData;
    this.writeSwap(cols, head);
    this.setNoteText(extra.note ?? null);
    this.actionsData = actions;
    this.setInteractive(isDecideTone(prompt.tone));
    this.setBase(prompt);
    this.renderActions();
    if (entering) {
      this.suspended = false;
      this.setStage('pre');
      this.scheduleEnter();
      return;
    }
    if (this.stage === 'in') {
      this.layoutPass();
      // second pick: the new totals of the two columns appear (--dur-swap)
      if (before && DUR_MS.swap > 0)
        cols.forEach((c, k) => {
          if (c.next !== undefined && before[k]?.next === undefined) {
            const col = this.cols[k];
            if (col) this.motion.add(col.num.animate([{ opacity: 0 }, { opacity: 1 }], { duration: DUR_MS.swap, easing: EASE.enter }));
          }
        });
    }
  }

  /**
   * Highlight from outside (`previewSlot`: the 3D hover, the CPU sweep), 0-based, `null` = none. On a taken
   * column the occupant goes into the prompt. Kept apart from the local pointer / focus highlight.
   */
  hover(i: number | null): void {
    const v = i !== null && i >= 0 && i < COLS ? i : null;
    if (v === this.extIdx) return;
    this.extIdx = v;
    this.renderHighlight();
  }

  /**
   * Replace the prompt. In place / watch / sending the tone picks the mode (decide · hint → place, watch · info →
   * watch, sending → sending); in swap it only turns the columns read-only or interactive.
   */
  setPrompt(p: Prompt): void {
    if (this.isPlaceFamily()) {
      const mode = modeOfTone(p.tone);
      this.setMode(mode);
      this.setInteractive(mode === 'place' && isDecideTone(p.tone));
      this.writeColStates();
    } else if (this.modeNow === 'swap') {
      this.setInteractive(isDecideTone(p.tone));
      this.writeColStates();
    }
    this.setBase(p);
    this.renderActions();
    if (this.stage === 'in') this.layoutPass();
  }

  /** Update the persistent buttons (same nodes: state, label, reason). Buttons show only in a local decision. */
  setActions(a: Actions): void {
    this.actionsData = a;
    this.renderActions();
  }

  /**
   * Online, `sending(seat, action)` with a known action: mark those columns «inviato» (0-based). In place mode the
   * sent column takes `sent`, the other free ones `locked`; in swap the picks stay as they are.
   */
  markSent(slots: readonly number[]): void {
    if (!this.placeData || !this.isPlaceFamily()) return;
    const set = new Set(slots);
    this.writePlace(
      this.placeData.map((c, k): PlaceCol => (c.state === 'taken' ? c : { ...c, state: set.has(k) ? 'sent' : 'locked' })),
    );
  }

  /**
   * After the director's `gs.swap`: the two columns trade their content with a FLIP (--dur-panel, in sync with the
   * slabs), then stay read-only. `cols` = the columns of the swapped team (`swapCols(p, [], gs)`).
   */
  swapped(a: number, b: number, cols?: readonly SwapCol[]): Promise<void> {
    if (this.modeNow !== 'swap') return Promise.resolve();
    this.setInteractive(false);
    this.writeColStates();
    this.renderActions();
    const A = this.cols[a];
    const B = this.cols[b];
    const xa = A?.btn.getBoundingClientRect().left ?? 0;
    const xb = B?.btn.getBoundingClientRect().left ?? 0;
    if (cols) this.writeSwap(cols, { picks: [] });
    if (!A || !B || CALM || !this.shown || Math.abs(xa - xb) < 0.5 || DUR_MS.panel <= 0) return Promise.resolve();
    const runs: Promise<unknown>[] = [];
    for (const [col, dx] of [
      [A, xb - xa],
      [B, xa - xb],
    ] as const)
      for (const el of [col.name, col.num]) {
        const an = this.motion.add(
          el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'translateX(0px)' }], { duration: DUR_MS.panel, easing: EASE.move }),
        );
        runs.push(an.finished.catch(() => undefined));
      }
    return Promise.all(runs).then(() => undefined);
  }

  /**
   * Take the Scheda off screen for a moment without losing its state (the Squadra · S band replaces it, a sheet,
   * a mythic cinematic); `suspend(false)` brings it back as it was (the decision re-arms: only new key presses act).
   */
  suspend(on: boolean): void {
    if (on === this.suspended || this.modeNow === 'hidden') return;
    this.suspended = on;
    if (on) {
      this.motion.skip();
      this.cancelArrival?.();
      this.cancelArrival = null;
      this.disarm();
      show(this.el, false);
      this.opts.onOccupant?.(null);
      return;
    }
    if (this.interactive) this.arm();
    if (this.modeNow === 'reveal') this.enterLine(false);
    else if (this.stage === 'pre') this.scheduleEnter();
    else {
      show(this.el, true);
      this.layoutPass(true);
    }
  }

  /** Hide between phases (placed, swap over, showdown, title): exits in --dur-state. */
  hide(): void {
    if (this.modeNow === 'hidden') return;
    this.stopWork();
    this.setInteractive(false);
    this.clearLocal();
    this.modeNow = 'hidden';
    this.suspended = false;
    this.cardId = null;
    this.basePrompt = null;
    show(this.el, false);
    this.opts.onOccupant?.(null);
  }

  /** Re-run the density rule (e.g. the net line appeared or left: the budget changed). */
  remeasure(): void {
    this.measureKey = '';
    this.layoutPass();
  }

  dispose(): void {
    this.hide();
    for (const u of this.unsubs.splice(0)) u();
    if (this.layoutRaf) cancelAnimationFrame(this.layoutRaf);
    for (const b of Object.values(this.btns)) b.press.dispose();
    this.group.removeEventListener('keydown', this.onKeyDown);
    this.group.removeEventListener('keyup', this.onKeyUp);
    this.group.removeEventListener('click', this.onClick);
    this.group.removeEventListener('focusin', this.onFocusIn);
    this.group.removeEventListener('focusout', this.onFocusOut);
    this.el.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Construction
     ────────────────────────────────────────────────────────────── */
  private buildCol(i: number): Col {
    const code = h('span', { class: 'va-stat__code', 'aria-hidden': 'true' }, '');
    const pick = h('span', { class: 'va-stat__pick', 'aria-hidden': 'true' }, '');
    const key = h(
      'span',
      { class: 'va-stat__key' },
      h('kbd', null, String(i + 1)),
      sr(', '),
      code,
      pick,
      h('span', { class: 'va-stat__x2', 'aria-hidden': 'true' }, '×2'),
    );
    const word = h('span', { class: 'va-stat__word' }, '');
    const nameText = h('span', null, '');
    const name = h('span', { class: 'va-stat__name' }, sr(', '), nameText);
    const srLead = sr(': totale ');
    const prevText = h('span', { class: 'va-stat__prevnum' }, '');
    const prev = h('span', { class: 'va-stat__prev' }, prevText, arrow(), sr(', dopo lo scambio '));
    const total = h('span', { class: 'va-stat__total va-num3', dataset: { num: true } }, '0');
    const bonusText = h('span', null, '');
    const bonus = h('span', { class: 'va-stat__bonus' }, sr(', bonus '), bonusText);
    const num = h('span', { class: 'va-stat__num' }, prev, total, bonus);
    const bar = h('span', { class: 'va-stat__bar', 'aria-hidden': 'true' });
    const srVs = sr('. Avversario adesso ');
    const vsVal = h('span', { class: 'va-stat__vsval', dataset: { num: true } }, '');
    const marg = g('eq');
    const srMargin = sr('');
    const margin = h('span', { class: 'va-stat__margin', dataset: { num: true } }, '');
    const srEnd = sr('');
    const cmp = h(
      'span',
      { class: 'va-stat__cmp' },
      h('span', { class: 'va-stat__vsw', 'aria-hidden': 'true' }, 'vs'),
      ' ',
      srVs,
      vsVal,
      h('span', { class: 'va-stat__mg' }, ' ', marg, srMargin, margin),
      srEnd,
    );
    const vs = h(
      'span',
      { class: 'va-stat__vs' },
      cmp,
      h('span', { class: 'va-stat__occ', 'aria-hidden': 'true' }, 'occupato'),
      h('span', { class: 'va-stat__sentw', 'aria-hidden': 'true' }, 'inviato'),
    );
    const srTail = sr('');
    const btn = h(
      'button',
      {
        type: 'button',
        class: 'va-stat',
        dataset: { col: i, state: 'locked' },
        tabIndex: -1,
        'aria-keyshortcuts': String(i + 1),
        'aria-disabled': 'true',
      },
      key,
      word,
      name,
      srLead,
      num,
      bar,
      vs,
      srTail,
    );
    btn.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      this.pointerIdx = i;
      this.renderHighlight();
    });
    btn.addEventListener('pointerleave', (e) => {
      if (e.pointerType === 'touch' || this.pointerIdx !== i) return;
      this.pointerIdx = null;
      this.renderHighlight();
    });
    return {
      i,
      btn,
      key,
      word,
      name,
      num,
      bar,
      vs,
      marg,
      setCode: text(code),
      setWord: text(word),
      setName: text(nameText),
      setPrev: text(prevText),
      setTotal: text(total),
      setBonus: text(bonusText),
      setVsVal: text(vsVal),
      setMargin: text(margin),
      setPick: text(pick),
      srLead: text(srLead),
      srVs: text(srVs),
      srMargin: text(srMargin),
      srEnd: text(srEnd),
      srTail: text(srTail),
      state: attr(btn, 'data-state'),
      disabled: attr(btn, 'aria-disabled'),
      pressed: attr(btn, 'aria-pressed'),
      tab: attr(btn, 'tabindex'),
      barStyle: attr(bar, 'style'),
      isFree: flag(btn, 'is-free'),
      isTaken: flag(btn, 'is-taken'),
      isFocus: flag(btn, 'is-focus'),
      isHover: flag(btn, 'is-hover'),
      isPicked: flag(btn, 'is-picked'),
      isSent: flag(btn, 'is-sent'),
      isX2: flag(btn, 'is-x2'),
      isZero: flag(btn, 'is-zero'),
      hasNext: flag(btn, 'has-next'),
      noVs: flag(btn, 'no-vs'),
    };
  }

  private buildBtn(label: string, key: string, shortcut: string, data: Record<string, boolean>, act: () => void): Btn {
    const lab = h('span', { class: 'va-dossier__blabel' }, label);
    const el = h(
      'button',
      { type: 'button', class: 'va-dossier__btn va-gone', inert: true, 'aria-keyshortcuts': shortcut, ...data },
      lab,
      ' ',
      h('kbd', null, key),
    );
    const press = armedPress(
      el,
      () => {
        if (!this.interactive || el.getAttribute('aria-disabled') === 'true') return;
        this.motion.skip();
        act();
      },
      { stopKeys: true },
    );
    return {
      el,
      defaultLabel: label,
      setLabel: text(lab),
      gone: flag(el, 'va-gone'),
      inert: attr(el, 'inert'),
      disabled: attr(el, 'aria-disabled'),
      described: attr(el, 'aria-describedby'),
      press,
    };
  }

  /* ──────────────────────────────────────────────────────────────
     Writes (setters only: they touch the DOM only on change)
     ────────────────────────────────────────────────────────────── */
  /** @param fitted the identity stays in stage `in`: keep the fitted form of the name (it may be the short name) */
  private writeIdentity(id: Identity, fitted = false): void {
    this.setSide(id.side);
    if (id.name !== this.nameStr) {
      this.nameStr = id.name;
      this.contentRev++;
    }
    this.shortStr = id.short?.trim() || null;
    // an update of the same decision keeps the fitted name (no full-name frame before the next layout pass);
    // the reveal line always shows the full name
    const known = fitted ? this.fits.get(this.nameKey()) : undefined;
    this.setName(known?.short && this.shortStr ? this.shortStr : id.name);
    this.rarityAttr(id.rarity);
    this.setRarity(RARITY[id.rarity]?.label ?? id.rarity.toUpperCase());
    this.setOvr(`OVR ${id.overall}`);
    this.setTag(id.tagline);
    const syn = id.synergies;
    this.chips.forEach((chip, k) => {
      const s = syn[k];
      chip.gone(!s);
      if (!s) return;
      chip.setLabel(s.label);
      chip.setFrom(s.from);
      chip.setTo(s.to);
      chip.long(s.label.length + 4 > LABEL_MAX ? true : null);
    });
    const extra = Math.max(0, syn.length - this.chips.length);
    this.setMore(extra ? `+${extra}` : '');
    this.moreGone(extra === 0);
    this.synEmpty(syn.length === 0);
  }

  private setSide(p: PlayerId): void {
    this.side = p;
    this.sideAttr(p);
    this.groupLabel(`Slot di ${PLAYER_NAMES[p]}`);
  }

  private writePlace(cols: readonly PlaceCol[]): void {
    this.placeData = cols.slice(0, COLS).map((c) => ({ ...c }));
    this.placeData.forEach((d, k) => {
      const c = this.cols[k];
      if (!c) return;
      const st: ColState = d.state;
      this.colState[k] = st;
      c.setCode(d.code);
      c.setWord(d.word);
      c.isX2(d.x2);
      c.setTotal(d.total);
      c.setBonus(d.bonus > 0 ? `+${d.bonus}` : '');
      c.isZero(d.bonus <= 0);
      c.hasNext(false);
      c.setPrev('');
      c.isPicked(false);
      c.setPick('');
      const bonus = Math.max(0, Math.min(d.bonus, BAR_MAX - d.base));
      c.barStyle(`--b:${frac(d.base)};--x:${frac(bonus)}`);
      this.writeVs(c, d.vs, d.vs === null ? null : d.total - d.vs, false);
      c.isTaken(st === 'taken');
      c.isSent(st === 'sent');
      c.state(st);
      c.srLead(st === 'taken' ? `: occupato da ${d.occupant ?? '—'}, ` : ': totale ');
      c.srTail((st === 'taken' ? '.' : st === 'sent' ? ' Inviato.' : '') + (d.x2 ? ' Vale 2 punti.' : ''));
    });
    this.contentRev++;
    this.writeColStates();
    this.renderPrompt();
  }

  private writeSwap(cols: readonly SwapCol[], head: SwapHead): void {
    this.swapData = cols.slice(0, COLS).map((c) => ({ ...c }));
    this.swapData.forEach((d, k) => {
      const c = this.cols[k];
      if (!c) return;
      this.colState[k] = 'swap';
      const shown = d.next ?? d.total;
      c.setCode(d.code);
      c.setWord(d.word);
      c.isX2(d.x2);
      c.setName(d.name);
      c.hasNext(d.next !== undefined);
      c.setPrev(d.next !== undefined ? d.total : '');
      c.setTotal(shown);
      c.setBonus('');
      c.isZero(true);
      this.writeVs(c, d.vs, d.vs === null ? null : shown - d.vs, true);
      c.isPicked(d.picked > 0);
      c.setPick(d.picked > 0 ? d.picked : '');
      c.isTaken(false);
      c.isSent(false);
      c.state('swap');
      c.srLead(', ');
      c.srTail((d.picked > 0 ? '; selezionato.' : '.') + (d.x2 ? ' Vale 2 punti.' : ''));
    });
    const [a, b] = head.picks;
    this.picksGone(a === undefined || b === undefined);
    this.setPickA(a ?? '');
    this.setPickB(b ?? '');
    this.contentRev++;
    this.writeColStates();
  }

  /** The «vs» row: value now (or «libero»), ▲ / ▼ / = and the margin, with its screen-reader words. */
  private writeVs(c: Col, vs: number | null, margin: number | null, swap: boolean): void {
    c.noVs(vs === null);
    c.setVsVal(vs === null ? 'libero' : vs);
    if (vs === null || margin === null) {
      c.srVs(swap ? '; avversario: ' : '. Avversario: ');
      c.srMargin('');
      c.setMargin('');
      c.srEnd(swap ? '' : '.');
      return;
    }
    setGlyph(c.marg, marginGlyph(margin));
    c.setMargin(margin === 0 ? '' : Math.abs(margin));
    c.srVs(swap ? '; avversario adesso ' : '. Avversario adesso ');
    if (swap) c.srMargin(margin > 0 ? ', sopra di ' : margin < 0 ? ', sotto di ' : ', pari');
    else c.srMargin(margin > 0 ? ': vinceresti di ' : margin < 0 ? ': perderesti di ' : ': pareggeresti');
    c.srEnd(swap ? '' : ', se non cambia.');
  }

  /** aria-disabled, is-free, aria-pressed: they depend on the column state AND on whether a decision is open. */
  private writeColStates(): void {
    const swap = this.modeNow === 'swap';
    this.cols.forEach((c, k) => {
      const st = this.colState[k];
      const act = this.interactive && (swap || st === 'free');
      c.isFree(act);
      c.disabled(act ? null : 'true');
      c.pressed(swap ? (this.swapData?.[k]?.picked ?? 0) > 0 : null);
    });
  }

  private setNoteText(note: string | null): void {
    this.setNote(note ?? '');
    this.noteGone(!note);
  }

  /* ──────────────────────────────────────────────────────────────
     Mode, stage, entry
     ────────────────────────────────────────────────────────────── */
  private get shown(): boolean {
    return !this.el.classList.contains('va-hidden');
  }

  private isPlaceFamily(): boolean {
    return this.modeNow === 'place' || this.modeNow === 'watch' || this.modeNow === 'sending';
  }

  private isDecisionMode(): boolean {
    return this.isPlaceFamily() || this.modeNow === 'swap';
  }

  private setMode(m: SchedaMode): void {
    if (m === this.modeNow) return;
    this.modeNow = m;
    if (m !== 'hidden') this.modeAttr(m);
    // one primary at a time: a new Scheda mode closes the Targa (§0.3, §7.3); the reveal line waits for it instead
    if (m !== 'reveal' && m !== 'hidden') this.opts.finishTarga?.();
    this.measureKey = '';
  }

  private setStage(s: 'pre' | 'in'): void {
    this.stage = s;
    this.stageAttr(s);
  }

  /** The decision columns enter at 60% of the camera tween to idle (§3.4, §7.2), or at once. */
  private scheduleEnter(): void {
    this.cancelArrival?.();
    this.cancelArrival = null;
    const z = this.opts.zones;
    const token = this.token;
    const run = (): void => {
      this.cancelArrival = null;
      if (token === this.token) this.enter();
    };
    if (!z) {
      run();
      return;
    }
    const cancel = z.afterArrival(HOLD.arrival, run);
    if (this.stage === 'pre' && token === this.token) this.cancelArrival = cancel;
  }

  /** Stage `in`: the line becomes the identity (FLIP of name and meta), then the cascade (≤ 450 ms). */
  private enter(): void {
    if (!this.isDecisionMode() || this.suspended || this.stage === 'in') return;
    this.motion.skip();
    const wasShown = this.shown;
    const nodes = wasShown && this.isPlaceFamily() ? [this.nameEl, this.metaEl] : [];
    void flip(
      nodes,
      () => {
        this.setStage('in');
        this.layoutPass(true);
      },
      { scale: false },
    );
    if (!wasShown) show(this.el, true);
    this.markTabStart();
    this.cascade();
  }

  /**
   * «Niente focus automatico … la prima pressione di Tab porta al gruppo colonne» (§10): when nothing has the
   * focus, the browser's sequential-focus starting point is moved right before the columns (focus + blur of a
   * non-tabbable marker; the focus itself stays on the body, no ring). Without it the starting point stays where the
   * last press was — the hidden title item that started the match — and the first Tab reaches SFX.
   */
  private markTabStart(): void {
    const a = document.activeElement;
    if (a && a !== document.body && a !== document.documentElement) return;
    this.tabStart.focus({ preventScroll: true });
    this.tabStart.blur();
  }

  /** The reveal line enters: rises by --move-s over --dur-swap (opacity only under CALM). */
  private enterLine(wasShown: boolean): void {
    const y = moveS();
    if (wasShown && this.shown) {
      // reroll: the Scheda was up, only its content changes
      const kf = y > 0 ? [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'translateY(0px)' }] : [{ opacity: 0 }, { opacity: 1 }];
      this.motion.add(this.idEl.animate(kf, { duration: Math.max(DUR_MS.swap, DUR_MS.state), easing: EASE.enter }));
    } else {
      show(this.el, true);
      if (y > 0 && DUR_MS.swap > 0)
        this.motion.add(
          this.el.animate([{ transform: `translateY(${y}px)` }, { transform: 'translateY(0px)' }], { duration: DUR_MS.swap, easing: EASE.enter }),
        );
    }
    this.reportOccupant();
  }

  /**
   * Cascade of the decision (§7.2): key + word (--dur-state, --stagger), then total and «vs» (+60 ms), then bar /
   * name, prompt and buttons (+240 ms). Total ≤ 450 ms; opacity only under CALM. Tracked: a pick or a new state
   * settles it at once.
   */
  private cascade(): void {
    if (DUR_MS.state <= 0) return;
    const y = moveS();
    const st = DUR_MS.stagger;
    const kf: Keyframe[] =
      y > 0 ? [{ opacity: 0, transform: `translateY(${y}px)` }, { opacity: 1, transform: 'translateY(0px)' }] : [{ opacity: 0 }, { opacity: 1 }];
    const run = (el: HTMLElement, delay: number): void => {
      this.motion.add(el.animate(kf, { duration: DUR_MS.state, delay, easing: EASE.enter, fill: 'backwards' }));
    };
    const swap = this.modeNow === 'swap';
    this.cols.forEach((c, k) => {
      run(c.key, k * st);
      run(c.word, k * st);
      run(c.num, 60 + k * st);
      run(c.vs, 60 + k * st);
      if (swap) run(c.name, 60 + k * st);
      else run(c.bar, 240);
    });
    run(this.foot, 240);
    if (swap) run(this.noteEl, 240);
  }

  /** Settle every motion and pending wait of the current state (§7.3). */
  private stopWork(): void {
    this.token++;
    this.cancelArrival?.();
    this.cancelArrival = null;
    this.motion.skip();
    cancelFlips(this.nameEl);
    cancelFlips(this.metaEl);
    this.stopCounter();
  }

  /** Forget local pointer / focus / tap highlights (a new card or a new team). */
  private clearLocal(): void {
    this.pointerIdx = null;
    this.tapIdx = null;
    this.extIdx = null;
    const a = document.activeElement;
    if (a instanceof HTMLElement && this.group.contains(a)) a.blur();
    this.focusIdx = null;
    this.sentHover = null;
    this.cols.forEach((c) => {
      c.isHover(false);
      c.isFocus(false);
    });
  }

  /* ──────────────────────────────────────────────────────────────
     Decision: arming, roving, highlight, prompt, actions
     ────────────────────────────────────────────────────────────── */
  private setInteractive(on: boolean): void {
    if (on === this.interactive) return;
    this.interactive = on;
    if (on) {
      this.arm();
      const first = this.colState.findIndex((s) => s === 'free' || s === 'swap');
      this.rove(first >= 0 ? first : 0);
    } else {
      this.disarm();
      this.sentHover = null;
    }
    this.writeColStates();
  }

  /** The decision opens now: only key presses that start after this instant can act (§8.3). */
  private arm(): void {
    this.armedAt = now();
    this.spaceArmed = false;
    for (const b of Object.values(this.btns)) b.press.arm();
  }

  private disarm(): void {
    this.armedAt = Number.POSITIVE_INFINITY;
    this.spaceArmed = false;
    for (const b of Object.values(this.btns)) b.press.disarm();
  }

  private rove(i: number): void {
    if (i === this.roveIdx) return;
    this.roveIdx = i;
    this.cols.forEach((c, k) => c.tab(k === i ? 0 : -1));
  }

  private renderHighlight(): void {
    const local = this.pointerIdx ?? this.focusIdx ?? this.tapIdx;
    const hi = local ?? this.extIdx;
    this.cols.forEach((c, k) => {
      c.isHover(hi === k);
      c.isFocus(this.focusIdx === k);
    });
    if (this.interactive) {
      let send: number | null = null;
      if (local !== null) send = this.modeNow === 'swap' || this.colState[local] === 'free' ? local : null;
      if (send !== this.sentHover) {
        this.sentHover = send;
        this.opts.onHover?.(send);
      }
    }
    this.renderPrompt();
  }

  private setBase(p: Prompt): void {
    const prev = this.basePrompt;
    this.basePrompt = { ...p };
    if (!prev || prev.text !== p.text || prev.tone !== p.tone) this.contentRev++;
    this.startCounter(p);
    this.renderPrompt();
  }

  /** The prompt line: the base prompt, or the occupant of a highlighted taken column («03 Abilità · … · 115»). */
  private renderPrompt(): void {
    const hi = this.pointerIdx ?? this.focusIdx ?? this.tapIdx ?? this.extIdx;
    const col = hi !== null && this.isPlaceFamily() ? this.placeData?.[hi] : undefined;
    if (col && col.state === 'taken') {
      this.setPText(occupantText(col));
      this.toneAttr('info');
      this.sealGone(true);
      this.countGone(true);
      return;
    }
    const p = this.basePrompt;
    this.setPText(p?.text ?? '');
    this.toneAttr(p?.tone ?? 'decide');
    if (p?.side !== undefined) setGlyph(this.seal, sideGlyph(p.side));
    this.sealGone(p?.side === undefined);
    this.countGone(!this.countOn);
  }

  /** «· 12 s» after `counterAfter` seconds from `since`, on the real clock (a network wait does not pause). */
  private startCounter(p: Prompt): void {
    this.stopCounter();
    if (p.since === undefined || p.counterAfter === undefined) return;
    const since = p.since;
    const after = p.counterAfter * 1000;
    const tick = (): void => {
      const el = now() - since;
      if (el < after) {
        this.counterTimer = setTimeout(tick, Math.max(16, after - el));
        return;
      }
      const first = !this.countOn;
      this.countOn = true;
      this.setCount(Math.max(1, Math.round(el / 1000)));
      if (first) this.renderPrompt();
      this.counterTimer = setTimeout(tick, 1000);
    };
    tick();
  }

  private stopCounter(): void {
    if (this.counterTimer !== null) clearTimeout(this.counterTimer);
    this.counterTimer = null;
    if (this.countOn) {
      this.countOn = false;
      this.countGone(true);
    }
  }

  private renderActions(): void {
    const a = this.actionsData;
    let reason: string | null = null;
    const entries: [ActionState | undefined, Btn][] = [
      [a.reroll, this.btns.reroll],
      [a.confirm, this.btns.confirm],
      [a.pass, this.btns.pass],
    ];
    for (const [s, b] of entries) {
      const on = !!s?.shown && this.interactive && this.isDecisionMode();
      if (!on && document.activeElement === b.el) b.el.blur();
      b.gone(!on);
      b.inert(!on);
      const enabled = on && !!s?.enabled;
      b.disabled(on && !enabled ? 'true' : null);
      b.setLabel(s?.label ?? b.defaultLabel);
      const r = on && !enabled ? (s?.reason ?? null) : null;
      b.described(r ? this.reasonId : null);
      if (r && reason === null) reason = r;
    }
    this.setReason(reason ?? '');
    this.reasonGone(reason === null);
  }

  /* ──────────────────────────────────────────────────────────────
     Events
     ────────────────────────────────────────────────────────────── */
  private colIndex(t: EventTarget | null): number {
    if (!(t instanceof Element)) return -1;
    const b = t.closest<HTMLElement>('.va-stat');
    if (!b || !this.group.contains(b)) return -1;
    const i = Number(b.dataset.col);
    return Number.isInteger(i) && i >= 0 && i < COLS ? i : -1;
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const i = this.colIndex(e.target);
    if (i < 0) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      const n =
        e.key === 'Home' ? 0 : e.key === 'End' ? COLS - 1 : Math.min(COLS - 1, Math.max(0, i + (e.key === 'ArrowRight' ? 1 : -1)));
      this.rove(n);
      this.cols[n]?.btn.focus();
      return;
    }
    if (e.key !== 'Enter' && !isSpace(e.key)) return;
    const ok = this.interactive && !e.repeat && e.timeStamp >= this.armedAt;
    if (this.modeNow === 'swap' && this.interactive) {
      // Enter = confirm the swap from any column: no native activation, the director's onKey gets it
      if (e.key === 'Enter') {
        e.preventDefault();
        return;
      }
      e.stopPropagation();
      this.spaceArmed = ok;
      if (!ok) e.preventDefault();
      return;
    }
    if (this.modeNow === 'place' && this.interactive) {
      // place: only the armed native activation of this column acts; the director never sees Enter / Space here
      e.stopPropagation();
      const free = this.colState[i] === 'free';
      if (isSpace(e.key)) this.spaceArmed = ok && free;
      if (!ok || !free) e.preventDefault();
      return;
    }
    // read-only: never activate; an entrance skip still reaches the director
    e.preventDefault();
    if (isSpace(e.key)) this.spaceArmed = false;
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (this.colIndex(e.target) < 0 || !isSpace(e.key)) return;
    if (this.interactive && (this.modeNow === 'swap' || this.modeNow === 'place')) e.stopPropagation();
    // buttons activate on Space keyup: cancel it unless its keydown was armed
    if (!this.spaceArmed) e.preventDefault();
    this.spaceArmed = false;
  };

  private readonly onClick = (e: MouseEvent): void => {
    const i = this.colIndex(e.target);
    if (i < 0) return;
    const btn = this.cols[i]!.btn;
    const pt = (e as PointerEvent).pointerType;
    const pointer = typeof pt === 'string' ? pt !== '' : e.detail > 0;
    // blur after a pointer: «click, click, Enter» must confirm, not repeat the last column (§8.3)
    if (pointer && document.activeElement === btn) btn.blur();
    if (this.modeNow === 'swap') {
      if (!this.interactive) return;
      this.motion.skip();
      this.opts.onSwapToggle?.(i);
      return;
    }
    if (!this.isPlaceFamily()) return;
    if (this.colState[i] === 'taken') {
      // a tap / click on a taken column writes its occupant in the prompt, never slotKey (no nudge, §3.6.6)
      this.tapIdx = i;
      this.renderHighlight();
      return;
    }
    if (this.tapIdx !== null) {
      this.tapIdx = null;
      this.renderHighlight();
    }
    if (this.modeNow === 'place' && this.interactive && this.colState[i] === 'free') {
      this.motion.skip();
      this.opts.onPick?.(i);
    }
  };

  private readonly onFocusIn = (e: FocusEvent): void => {
    const i = this.colIndex(e.target);
    if (i < 0) return;
    this.focusIdx = i;
    this.rove(i);
    this.renderHighlight();
  };

  private readonly onFocusOut = (e: FocusEvent): void => {
    const i = this.colIndex(e.target);
    if (i < 0) return;
    if (this.focusIdx === i) this.focusIdx = null;
    if (this.colIndex(e.relatedTarget) < 0) this.renderHighlight();
  };

  /* ──────────────────────────────────────────────────────────────
     Layout reads: name fit, tight words, density (§3.6.3), occupant height (§3.6.1)
     ────────────────────────────────────────────────────────────── */
  private layoutSoon(): void {
    if (this.layoutRaf || typeof requestAnimationFrame === 'undefined') return;
    this.layoutRaf = requestAnimationFrame(() => {
      this.layoutRaf = 0;
      if (this.modeNow === 'reveal') {
        this.measureTag();
        this.reportOccupant();
      } else this.layoutPass();
    });
  }

  /** Fit the name, check the word widths, pick the density, report the occupant height. */
  private layoutPass(force = false): void {
    if (!this.isDecisionMode() || this.stage !== 'in' || this.suspended) return;
    this.fitName();
    this.checkTight();
    this.measure(force);
  }

  private nameKey(): string {
    return `${this.nameStr}|${innerWidth}x${innerHeight}`;
  }

  /**
   * Character name in the identity block (§5): from --t-title-s down to 18 px, then 2 balanced lines broken between
   * words (never inside one, never an ellipsis). When even 2 lines at 18 px do not hold it («Saber (Artoria
   * Pendragon)» in the 184 px identity at 720p), the roster's short name takes its place («Saber», as in the swap
   * columns and the Squadra); the full name was on the reveal line and in the polite announcement.
   */
  private fitName(): void {
    if (!this.isPlaceFamily()) return;
    const el = this.nameEl;
    const key = this.nameKey();
    let fit = this.fits.get(key);
    if (!fit) {
      fit = this.measureName(this.nameStr, false);
      if (fit.wrap && this.shortStr && !this.nameHolds()) fit = this.measureName(this.shortStr, true);
      if (this.fits.size > 32) this.fits.clear();
      this.fits.set(key, fit);
    }
    this.setName(fit.short && this.shortStr ? this.shortStr : this.nameStr);
    setVar(el, '--fit', fit.size === null ? null : `${fit.size}px`);
    this.nameWrap(fit.wrap);
  }

  /** One name on one line: the token, a fitted size ≥ 18 px, or (below the floor) 2 lines at 18 px. */
  private measureName(name: string, short: boolean): NameFit {
    const el = this.nameEl;
    this.setName(name);
    setVar(el, '--fit', null);
    this.nameWrap(false);
    const w = el.scrollWidth;
    const avail = el.clientWidth;
    const px = Number.parseFloat(getComputedStyle(el).fontSize);
    if (!(w > avail + 0.5 && avail > 0 && px > 0)) return { size: null, wrap: false, short };
    const size = Math.floor(((px * avail) / w) * 10) / 10;
    if (size >= NAME_FLOOR_PX) return { size, wrap: false, short };
    const floor = Math.min(px, NAME_FLOOR_PX);
    setVar(el, '--fit', `${floor}px`);
    this.nameWrap(true);
    return { size: floor, wrap: true, short };
  }

  /** The wrapped name (already at the floor) holds in 2 lines, with no word wider than the column. */
  private nameHolds(): boolean {
    const el = this.nameEl;
    const lh = Number.parseFloat(getComputedStyle(el).lineHeight);
    const lines = lh > 0 ? Math.round(el.offsetHeight / lh) : 1;
    return lines <= NAME_MAX_LINES && el.scrollWidth <= el.clientWidth + 0.5;
  }

  /** «INTELLIGENZA» must fit the column (74 px inside at 720p): otherwise every word drops to 11 px (§5). */
  private checkTight(): void {
    const key = `${innerWidth}x${innerHeight}|${this.modeNow === 'swap' ? 's' : 'p'}`;
    if (key === this.tightKey) return;
    this.tightKey = key;
    this.tight(false);
    this.tight(this.cols.some((c) => c.word.scrollWidth > c.word.clientWidth + 0.5));
  }

  /** Reveal: the motto stays only if the whole line fits. */
  private measureTag(): void {
    this.tagDrop(false);
    const id = this.idEl;
    if (id.scrollWidth > id.clientWidth + 0.5) this.tagDrop(true);
  }

  /**
   * Density (§3.6.3): `compact` when the natural area exceeds the px² budget or the panel overflows its band;
   * content goes in this order — (1) the base+bonus bar, (2) the synergy row, (3) the prompt folds into the
   * identity (not while it is a long hint). Swap has neither bar nor identity: its compact step drops the captain
   * note. Text never shrinks.
   */
  private measure(force = false): void {
    const z = this.lastZones ?? this.opts.zones?.debug?.() ?? null;
    const used = this.opts.used?.() ?? { mast: 0, corners: 0, net: 0 };
    const W = innerWidth;
    const H = innerHeight;
    // phones (docs/UI-DESIGN.md «Telefono»): the full-width sheet is laid out for the phone, only the band height
    // drives the density (the 16.5% ink budget is a rule of the 16:9 frame)
    const budget = formFactor() === 'desktop' ? densityBudget(W, H, used) : Number.POSITIVE_INFINITY;
    const swap = this.modeNow === 'swap';
    // decision: the soft band (the rail stays protected, §3.6.1); swap: the band in force (rail released)
    const bandH = z ? (swap ? z.bandBH : z.h - z.metrics.edgeB - z.botSoft) : undefined;
    const tone = this.basePrompt?.tone ?? 'decide';
    const key = [W, H, this.modeNow, tone, this.contentRev, Math.round(budget / 64), bandH === undefined ? '-' : Math.round(bandH)].join('|');
    if (!force && key === this.measureKey) {
      this.reportOccupant();
      return;
    }
    this.measureKey = key;
    const maxDrop = swap ? 1 : tone === 'hint' ? 2 : 3;
    let drop = 0;
    for (;;) {
      this.dropAttr(drop);
      const box = this.el;
      const hgt = Math.max(box.offsetHeight, box.scrollHeight);
      const d = density({ naturalArea: box.offsetWidth * hgt, budget, scrollHeight: hgt, bandH });
      if (d === 'full' || drop >= maxDrop) break;
      drop++;
    }
    this.densityAttr(drop > 0 ? 'compact' : 'full');
    this.reportOccupant();
  }

  private reportOccupant(): void {
    if (this.modeNow === 'hidden' || this.suspended) return;
    this.opts.onOccupant?.(naturalHeight(this.el));
  }
}
