import { PLAYER_NAMES, type PlayerId } from '../../engine/layout';
import { armedPress, attr, flag, h, setVar, show, text, type ArmedPress } from './dom';
import { g, outcomeGlyph, setGlyph, sideGlyph } from './glyphs';
import { DUR_MS, EASE, HOLD, MotionScope, delayed, moveS } from './motion';
import type { Claim, Targa } from './Targa';
import { CATEGORY_WORDS, type RematchInfo, type VictoryBoardApi } from './types';
import { decidedText, type VictoryCell, type VictoryView } from './victory-data';
import { gridMetrics } from './zones';

/**
 * Victory board `.va-victory` (docs/UI-DESIGN.md §1 «Vittoria», «Vittoria online», §3.5, §7.2 «Vittoria», §8.3,
 * §8.4, §10). One measured panel (a transparent full-screen root, a sibling under #hud) holding two plates:
 * - the HEAD (zone G, a Targa occupant of kind `victoryHead`, `data-targa-size="fixed"`, ≤ 640 × 88 at 720p):
 *   kicker «VINCE» over «■ ALFA» (Syne 800 `--t-title-xl`, fitted down to `--t-title-s`, then two balanced lines)
 *   and the score «4 — 3» (Mono 700 `--t-code`, P1 — P2, the winner's digit in accent gold). Enters at once
 *   (`--dur-stage`) while the Masthead leaves.
 * - the FOOT (zone S, ≤ 620 × 136 at 720p): how it was decided («Decisa ai punti» / «… in sudden death» /
 *   «… dalla moneta d'archivio»), the strip of the 7 categories (word, ◀ / ▶ / =, totals; ◀◀ / ▶▶ for a 2-point
 *   round), MVP and Clutch on two text lines with the category word («+27 in Intelligenza», NO portraits: the MVP is
 *   the slab rising on the table), and the actions: «Rivincita» `[data-rematch]` (first Tab stop, NO auto-focus,
 *   armed only for keydowns that start after the actions appear) and «Titolo» `[data-title]`, with
 *   `[data-rematch-line]` («Beta vuole la rivincita» / «In attesa di Beta…» / «Beta ha lasciato la stanza»).
 *   It enters at the end of the LED wave: `waveDuration() − 1.1 s` after `show()` (Showdown.victory waits 1.1 s
 *   after starting the 3-lap wave), fallback `HOLD.victoryFoot` (1.3 s): strip cells with `--stagger`, awards
 *   +200 ms, actions +400 ms (reduced motion: opacity only).
 * DOM built once; afterwards only setters. The root precedes `.va-audio` in #hud (Tab: Rivincita → Titolo → SFX).
 */

export interface VictoryBoardOptions {
  /** the Targa band manager (the head is its `victoryHead` occupant) */
  targa: Targa;
  /** `handlers.rematch` */
  onRematch: () => void;
  /** `handlers.title` */
  onTitle: () => void;
  /** UI click sound */
  click?: () => void;
  /** seconds of the 3-lap LED wave (`table.scoreWaveDuration(3)`), `null` without a table port */
  waveDuration?: () => number | null;
  /** the foot entered: the LED rail is no longer protected (`zones.releaseSoft(true)`) */
  onFootIn?: () => void;
  /** insert the root before this #hud child (e.g. `.va-audio`, so Tab reads Rivincita → Titolo → SFX → Volume) */
  before?: Node | null;
}

export interface VictoryShowOptions {
  /** seconds before the foot enters (default: end of the LED wave); 0 for a restored VICTORY with no wave */
  footDelay?: number;
}

type Setter = (v: string | number | null | undefined) => void;
type Toggle = (on: boolean) => void;
type AttrSetter = (v: string | number | boolean | null | undefined) => void;

interface CellRefs {
  el: HTMLLIElement;
  setSide: AttrSetter;
  setWord: Setter;
  setT0: Setter;
  setT1: Setter;
  lead0: Toggle;
  lead1: Toggle;
  glyph: HTMLElement;
  glyph2: HTMLElement;
  glyphGone: Toggle;
  glyph2Gone: Toggle;
  setSr: Setter;
}

interface AwardRefs {
  el: HTMLLIElement;
  gone: Toggle;
  setSide: AttrSetter;
  setTitle: Setter;
  seal: HTMLElement;
  setWhose: Setter;
  setName: Setter;
  setLine: Setter;
}

/** Showdown.victory starts the 3-lap LED wave, waits this long, then the director calls `victory()`. */
const WAVE_LEAD = 1.1;
/** foot choreography after its entry (s): awards, then actions (armed at that instant) */
const AWARDS_AT = 0.2;
const ACTIONS_AT = 0.4;
const VOTE_ID = 'va-victory-vote';

/** `--t-title-s` in px for the current viewport: the head name's fit floor (§5). */
function titleSFloor(): number {
  const { u } = gridMetrics();
  return Math.min(38, Math.max(22, 6 + 2.2222 * u));
}

export class VictoryBoard implements VictoryBoardApi {
  /** `.va-victory` (measured panel: transparent full-screen root, sibling under #hud) */
  readonly root: HTMLDivElement;
  /** the two plates, for `zones.setPanels` */
  readonly head: HTMLDivElement;
  readonly foot: HTMLDivElement;

  private readonly opts: VictoryBoardOptions;
  private readonly scope = new MotionScope();
  private claimRef: Claim | null = null;
  private on = false;
  private footOn = false;
  private resizeRaf = 0;

  // head
  private readonly who: HTMLElement;
  private readonly nameLine: HTMLElement;
  private readonly headSeal: HTMLElement;
  private readonly setHeadSide: AttrSetter;
  private readonly setKicker: Setter;
  private readonly setFirst: Setter;
  private readonly setRest: Setter;
  /** winner's name and seat code of the current board (the fit may move the name to the kicker) */
  private headName = '';
  private headSeat = '';
  private readonly setS0: Setter;
  private readonly setS1: Setter;
  private readonly win0: Toggle;
  private readonly win1: Toggle;
  private readonly headWrap: Toggle;
  private readonly headMeasure: Toggle;

  // foot
  private readonly setHow: Setter;
  private readonly strip: HTMLOListElement;
  private readonly cells: CellRefs[] = [];
  private readonly awardsEl: HTMLUListElement;
  private readonly awards: AwardRefs[] = [];
  private readonly actionsEl: HTMLDivElement;
  private readonly rematchBtn: HTMLButtonElement;
  private readonly titleBtn: HTMLButtonElement;
  private readonly setRematchLabel: Setter;
  private readonly setVote: Setter;
  private readonly voteEmpty: Toggle;
  private readonly rematchPress: ArmedPress;
  private readonly titlePress: ArmedPress;

  constructor(host: HTMLElement, opts: VictoryBoardOptions) {
    this.opts = opts;

    /* ── head (zone G) ── */
    const kicker = h('span', { class: 'va-victory__kicker' }, 'VINCE');
    this.headSeal = g('p1');
    this.headSeal.classList.add('va-victory__seal');
    // «■ ALFA» + « BETA»: the seal and the first word never part (nowrap); the name breaks only between words
    const nameFirst = h('span', null, PLAYER_NAMES[0]);
    const nameRest = h('span', null, '');
    this.nameLine = h(
      'span',
      { class: 'va-victory__name' },
      h('span', { class: 'va-victory__lead' }, this.headSeal, ' ', nameFirst),
      nameRest,
    );
    this.who = h('div', { class: 'va-victory__who' }, kicker, this.nameLine);
    const s0 = h('span', { class: 'va-victory__digit', dataset: { p: 0 } }, '0');
    const s1 = h('span', { class: 'va-victory__digit', dataset: { p: 1 } }, '0');
    const score = h('div', { class: 'va-victory__score', dataset: { num: true } }, s0, h('span', { class: 'va-victory__dash' }, ' — '), s1);
    this.head = h(
      'div',
      {
        class: 'va-targa va-victory__head va-plate-bg va-hidden',
        dataset: { targaSize: 'fixed', side: 0 },
        inert: true,
        'aria-hidden': 'true',
      },
      this.who,
      score,
    );
    this.setHeadSide = attr(this.head, 'data-side');
    this.setKicker = text(kicker);
    this.setFirst = text(nameFirst);
    this.setRest = text(nameRest);
    this.setS0 = text(s0);
    this.setS1 = text(s1);
    this.win0 = flag(s0, 'is-win');
    this.win1 = flag(s1, 'is-win');
    this.headWrap = flag(this.head, 'is-wrap');
    this.headMeasure = flag(this.head, 'is-measure');

    /* ── foot (zone S) ── */
    const how = h('p', { class: 'va-victory__how' }, '');
    this.setHow = text(how);

    this.strip = h('ol', { class: 'va-victory__strip', 'aria-label': 'Categorie' });
    for (let i = 0; i < CATEGORY_WORDS.length; i++) {
      const word = h('span', { class: 'va-victory__word' }, CATEGORY_WORDS[i]);
      const t0 = h('span', { class: 'va-victory__t', dataset: { p: 0 } }, '—');
      const t1 = h('span', { class: 'va-victory__t', dataset: { p: 1 } }, '—');
      const glyph = g('eq');
      const glyph2 = g('eq');
      glyph2.classList.add('va-gone');
      const sr = h('span', { class: 'va-sr' }, '');
      const el = h(
        'li',
        { class: 'va-victory__cell' },
        word,
        h('span', { class: 'va-victory__tot', dataset: { num: true } }, t0, h('span', { class: 'va-victory__arrow' }, glyph, glyph2), t1),
        sr,
      );
      this.strip.appendChild(el);
      this.cells.push({
        el,
        setSide: attr(el, 'data-side'),
        setWord: text(word),
        setT0: text(t0),
        setT1: text(t1),
        lead0: flag(t0, 'is-lead'),
        lead1: flag(t1, 'is-lead'),
        glyph,
        glyph2,
        glyphGone: flag(glyph, 'va-gone'),
        glyph2Gone: flag(glyph2, 'va-gone'),
        setSr: text(sr),
      });
    }

    this.awardsEl = h('ul', { class: 'va-victory__awards' });
    for (let i = 0; i < 2; i++) {
      const title = h('span', { class: 'va-victory__atitle' }, i === 0 ? 'MVP' : 'CLUTCH');
      const seal = g('p1');
      seal.classList.add('va-victory__seal');
      const whose = h('span', { class: 'va-sr' }, '');
      const name = h('span', { class: 'va-victory__aname' }, '');
      const line = h('span', { class: 'va-victory__aline' }, '');
      const el = h('li', { class: 'va-victory__award va-gone' }, title, h('span', { class: 'va-victory__aid' }, seal, whose, name), line);
      this.awardsEl.appendChild(el);
      this.awards.push({
        el,
        gone: flag(el, 'va-gone'),
        setSide: attr(el, 'data-side'),
        setTitle: text(title),
        seal,
        setWhose: text(whose),
        setName: text(name),
        setLine: text(line),
      });
    }

    const rematchLabel = h('span', null, 'Rivincita');
    this.rematchBtn = h(
      'button',
      { type: 'button', class: 'va-victory__btn is-primary', dataset: { rematch: true }, 'aria-describedby': VOTE_ID },
      rematchLabel,
    );
    this.titleBtn = h('button', { type: 'button', class: 'va-victory__btn', dataset: { title: true } }, 'Titolo');
    const vote = h('p', { class: 'va-victory__vote is-empty', id: VOTE_ID, dataset: { rematchLine: true } }, '');
    this.setRematchLabel = text(rematchLabel);
    this.setVote = text(vote);
    this.voteEmpty = flag(vote, 'is-empty');
    this.actionsEl = h('div', { class: 'va-victory__actions' }, h('div', { class: 'va-victory__btns' }, this.rematchBtn, this.titleBtn), vote);

    this.foot = h(
      'div',
      { class: 'va-victory__foot va-plate-bg va-fade va-hidden', inert: true, 'aria-hidden': 'true' },
      how,
      this.strip,
      h('div', { class: 'va-victory__bottom' }, this.awardsEl, this.actionsEl),
    );

    this.root = h(
      'div',
      { class: 'va-victory va-panel va-fade va-hidden', inert: true, 'aria-hidden': 'true' },
      this.head,
      this.foot,
    );
    host.insertBefore(this.root, opts.before && opts.before.parentNode === host ? opts.before : null);

    // Enter / Space only for keydowns born on the button after the actions appeared (§8.3); no auto-focus
    this.rematchPress = armedPress(
      this.rematchBtn,
      () => {
        this.opts.click?.();
        this.opts.onRematch();
      },
      { stopKeys: true },
    );
    this.titlePress = armedPress(
      this.titleBtn,
      () => {
        this.opts.click?.();
        this.opts.onTitle();
      },
      { stopKeys: true },
    );
    if (typeof window !== 'undefined') window.addEventListener('resize', this.onResize, { passive: true });
  }

  /**
   * `victory(s, gs)` → `show(victoryInfo(s, gs))`: head now (Targa `victoryHead`), foot at the end of the LED wave.
   * The rematch line is reset («Rivincita», enabled, no sentence); `rematch()` may follow at any time.
   */
  show(v: VictoryView, opts: VictoryShowOptions = {}): void {
    this.scope.kill();
    this.disarm();
    this.footOn = false;
    show(this.foot, false, true);
    this.write(v);
    this.rematch({ label: 'Rivincita', enabled: true, line: null });
    this.on = true;
    show(this.root, true);
    this.fitName();
    this.claimRef = this.opts.targa.claim('victoryHead', this.head);
    const delay = opts.footDelay ?? this.footDelay();
    this.scope.add(delayed(delay, () => this.showFoot()));
  }

  /** The foot enters (normally by itself at the end of the LED wave): strip → +200 ms awards → +400 ms actions. */
  showFoot(): void {
    if (!this.on || this.footOn) return;
    this.footOn = true;
    show(this.foot, true);
    const dy = moveS();
    const frames: Keyframe[] = dy > 0 ? [{ opacity: 0, translate: `0 ${dy}px` }, { opacity: 1, translate: '0 0' }] : [{ opacity: 0 }, { opacity: 1 }];
    const enter = (el: Element, delayMs: number): void => {
      this.scope.add(el.animate(frames, { duration: DUR_MS.panel, delay: delayMs, easing: EASE.enter, fill: 'backwards' }));
    };
    this.cells.forEach((c, i) => enter(c.el, i * DUR_MS.stagger));
    enter(this.awardsEl, AWARDS_AT * 1000);
    enter(this.actionsEl, ACTIONS_AT * 1000);
    this.scope.add(delayed(ACTIONS_AT, () => this.arm()));
    this.opts.onFootIn?.();
  }

  /** Online votes (`rematchState`): button label and state, and the `[data-rematch-line]` sentence. */
  rematch(r: RematchInfo): void {
    this.setRematchLabel(r.label);
    if (this.rematchBtn.disabled === r.enabled) this.rematchBtn.disabled = !r.enabled;
    this.setVote(r.line ?? '');
    this.voteEmpty(!r.line);
  }

  /** The foot's entry jumps to its end (actions shown and armed now). */
  skip(): void {
    if (!this.on) return;
    this.showFoot();
    this.scope.skip();
  }

  /**
   * Leave the victory (`hideMatch`, rematch, title): timers stop, buttons disarm, the head releases the Targa,
   * the foot and the root fade out (`instant`: no fade, the Targa is finished at once).
   */
  hide(instant = false): void {
    this.scope.kill();
    this.disarm();
    this.on = false;
    this.footOn = false;
    show(this.foot, false, instant);
    const c = this.claimRef;
    this.claimRef = null;
    if (c) {
      if (instant && this.opts.targa.holds(this.head)) this.opts.targa.finish();
      else void c();
    }
    show(this.root, false, instant);
  }

  /** The measured plates (head, foot), for `zones.setPanels`. */
  panels(): HTMLElement[] {
    return [this.head, this.foot];
  }

  /** The board is showing (between `show()` and `hide()`). */
  get active(): boolean {
    return this.on;
  }

  dispose(): void {
    this.hide(true);
    this.rematchPress.dispose();
    this.titlePress.dispose();
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.onResize);
    if (this.resizeRaf) cancelAnimationFrame(this.resizeRaf);
    this.resizeRaf = 0;
    this.root.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Content
     ────────────────────────────────────────────────────────────── */
  private write(v: VictoryView): void {
    const names: readonly [string, string] = v.names ?? [
      v.winner === 0 ? v.name : PLAYER_NAMES[0],
      v.winner === 1 ? v.name : PLAYER_NAMES[1],
    ];

    // head
    this.setHeadSide(v.winner);
    setGlyph(this.headSeal, sideGlyph(v.winner));
    this.headName = v.name;
    this.headSeat = PLAYER_NAMES[v.winner];
    this.setS0(v.score[0]);
    this.setS1(v.score[1]);
    this.win0(v.winner === 0);
    this.win1(v.winner === 1);

    // foot: how, strip, awards
    this.setHow(decidedText(v));
    for (let i = 0; i < this.cells.length; i++) this.writeCell(this.cells[i]!, v.rounds[i] ?? { word: CATEGORY_WORDS[i] ?? '' }, names);
    for (let i = 0; i < this.awards.length; i++) {
      const a = v.awards[i];
      const ref = this.awards[i]!;
      ref.gone(!a);
      if (!a) continue;
      ref.setSide(a.side);
      ref.setTitle(a.title);
      setGlyph(ref.seal, sideGlyph(a.side));
      ref.setWhose(`di ${names[a.side]}:`);
      ref.setName(a.name);
      ref.setLine(a.line);
    }
  }

  private writeCell(c: CellRefs, rc: VictoryCell, names: readonly [string, string]): void {
    c.setWord(rc.word);
    const played = rc.totals !== undefined && rc.winner !== undefined;
    const w: PlayerId | null = played ? (rc.winner ?? null) : null;
    const pts = rc.points ?? 1;
    c.setSide(w);
    c.setT0(played ? rc.totals![0] : '—');
    c.setT1(played ? rc.totals![1] : '—');
    c.lead0(w === 0);
    c.lead1(w === 1);
    setGlyph(c.glyph, outcomeGlyph(w));
    setGlyph(c.glyph2, outcomeGlyph(w));
    c.glyphGone(!played);
    c.glyph2Gone(w === null || pts < 2);
    c.setSr(!played ? 'non giocata' : w === null ? 'pari' : `${pts > 1 ? `${pts} punti` : 'punto'} a ${names[w]}`);
  }

  /**
   * The winner's name is never truncated nor broken inside a word: `--t-title-xl` when it fits, fitted down to the
   * `--t-title-s` floor, else at most two balanced lines at the floor, broken between words (the seal stays with the
   * first word). A name that still does not hold (one 16-«W» word) moves to the kicker («VINCE · WWWW…») and the
   * seat code takes the title, as on the turn Targa (§11.1.4). One measurement per show (and per resize).
   */
  private fitName(): void {
    this.writeName(this.headName, 'VINCE');
    if (this.fitHead()) return;
    const lh = Number.parseFloat(getComputedStyle(this.nameLine).lineHeight);
    const lines = lh > 0 ? Math.round(this.nameLine.offsetHeight / lh) : 1;
    if (lines <= 2 && this.nameLine.scrollWidth <= this.nameLine.clientWidth + 0.5) return;
    this.writeName(this.headSeat, `VINCE · ${this.headName.toLocaleUpperCase('it-IT')}`);
    this.fitHead();
  }

  private writeName(name: string, kicker: string): void {
    const t = name.trim();
    const cut = t.search(/\s/);
    this.setFirst(cut < 0 ? t : t.slice(0, cut));
    this.setRest(cut < 0 ? '' : t.slice(cut));
    this.setKicker(kicker);
  }

  /** One line (token or fitted size): `true`; below the floor the name wraps at the floor: `false`. */
  private fitHead(): boolean {
    setVar(this.head, '--fit', null);
    this.headWrap(false);
    this.headMeasure(true);
    const need = this.nameLine.scrollWidth;
    const room = this.who.clientWidth;
    const base = Number.parseFloat(getComputedStyle(this.nameLine).fontSize) || 56;
    this.headMeasure(false);
    if (room <= 0 || need <= room + 0.5) return true;
    const floor = Math.min(base, titleSFloor());
    const fs = Math.floor(base * (room / need) * 10) / 10;
    if (fs >= floor) {
      setVar(this.head, '--fit', `${fs}px`);
      return true;
    }
    setVar(this.head, '--fit', `${floor}px`);
    this.headWrap(true);
    return false;
  }

  /* ──────────────────────────────────────────────────────────────
     Timing and keys
     ────────────────────────────────────────────────────────────── */
  private footDelay(): number {
    const wave = this.opts.waveDuration?.() ?? null;
    return wave !== null && Number.isFinite(wave) ? Math.max(0, wave - WAVE_LEAD) : HOLD.victoryFoot;
  }

  private arm(): void {
    this.rematchPress.arm();
    this.titlePress.arm();
  }

  private disarm(): void {
    this.rematchPress.disarm();
    this.titlePress.disarm();
  }

  private readonly onResize = (): void => {
    if (this.resizeRaf || !this.on) return;
    this.resizeRaf = requestAnimationFrame(() => {
      this.resizeRaf = 0;
      if (this.on) this.fitName();
    });
  };
}
