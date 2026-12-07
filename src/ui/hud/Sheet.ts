import gsap from 'gsap';
import { armedPress, attr, cancelFlips, flag, flipTo, h, setVar, show, text, type ArmedPress } from './dom';
import type { Live } from './live';
import { CALM, DUR_MS, HOLD, delayed } from './motion';
import type { Claim, Targa } from './Targa';
import type { ModifierInfo, NoticeInfo, PauseInfo, SheetApi } from './types';

/**
 * Sheet (docs/UI-DESIGN.md §1 «Modificatore», «Abbandono (Esc)», «Rete · avversario uscito»; §3.5; §7.2 «Pausa»;
 * §8.2; §8.3 «Pausa, avvisi e modificatore»; §8.4): ONE `.va-modal` (full screen, `pointer-events: auto`) holding
 * ONE `.va-card[data-kind]` whose kind switches between `modifier`, `pause` and `notice`. One card, so that every
 * test selector (`.va-modal:not(.va-hidden) .va-card`, `.va-modal [data-yes]`, `[data-ok]`, `.va-modal button`)
 * finds the visible one, and «un solo `.va-modal` visibile alla volta» holds by construction. The three bodies are
 * built once; only the body of the current kind is attached to the card (the others wait detached), so a button of
 * another kind never matches a selector while it is not shown (e.g. `[data-yes]` exists only under the pause).
 *
 * - **modifier**: the card is a Targa occupant of zone G (`claim('modifier')`, priority 3, `data-targa-size=fixed`
 *   → always L1, the description always shown). The modal is transparent and catches the pointer: a click anywhere,
 *   Enter or Space (not a repeat, pressed after the opening) or 2.8 s on the GSAP clock end it; the promise
 *   resolves then, and the card leaves with a FLIP towards `collapseTo` (the MOD chip) or a fade. Esc and M
 *   propagate (Esc lets the director open the pause, which suspends the modifier and restores it on «Continua»).
 *   A 2 px bar in the modifier colour drains over the hold (clip-path; an opacity fade under CALM).
 * - **pause**: bottom band + scrim 0.35. Local «Partita in pausa · Abbandonare?», online «Menu · la partita
 *   continua per Beta» + «Se esci, la partita finisce anche per Beta»; «modo · archivio #seed · stanza»;
 *   «Continua [Esc]» (`[data-no]`, focused on open) and «Sì, torna al titolo» (`[data-yes]`); the keys line.
 *   Resolves `true` to leave; `false` on Continua, Esc, `close()`, a newer pause or a notice.
 * - **notice**: bottom band + scrim, `role="alertdialog"`, title («PARTITA INTERROTTA»), one sentence, one
 *   `[data-ok]` button, focused but armed only for key presses that start after the opening. Esc does nothing.
 *
 * Input (§8.3): while a sheet blocks, a `keydown` listener in capture on `window` stops and cancels every key
 * except Tab / Shift+Tab (focus trap), Enter / Space whose target is inside the card (the armed buttons decide),
 * Esc (→ Continua) and M; browser combinations (Ctrl / Meta / Alt, F-keys) are stopped but not cancelled. The modal
 * catches every pointer. Every wait of the pause and the notice runs on timers or CSS, never on the GSAP clock
 * (the director freezes it during the pause).
 */

type Tween = ReturnType<typeof delayed>;

/** What the card shows. */
export type SheetKind = 'modifier' | 'pause' | 'notice';

/** How a modifier ended: its 2.8 s, a click / Enter / Space, taken by another Targa occupant, or `close()`. */
export type ModifierEnd = 'timer' | 'user' | 'forced' | 'closed';

export interface ModifierOptions {
  /** destination of the exit FLIP (the MOD chip of the Masthead); omitted = fade (STANDARD has no chip) */
  collapseTo?: () => DOMRect;
  /** the modifier has left the screen (after the FLIP / fade; at once when closed): show the MOD chip here */
  onLeft?: (how: ModifierEnd) => void;
}

/** The part of the Targa the Sheet uses (a `Targa` satisfies it). */
export type SheetTarga = Pick<Targa, 'claim' | 'finish' | 'holds'>;

export interface SheetOptions {
  /** zone G manager: the modifier card is its occupant; without it the card shows and leaves on its own */
  targa?: SheetTarga | null;
  /** announcements: the modifier (polite), the notice (assertive) */
  live?: Pick<Live, 'polite' | 'assertive'> | null;
  /** SFX of a button press (Continua, Sì, the notice button) */
  click?: () => void;
  /** the card kind changed (`null` = closed): the facade can follow it (e.g. the Masthead, the Ticker) */
  onOpenChange?: (kind: SheetKind | null) => void;
}

interface ModRun {
  def: ModifierInfo;
  opts: ModifierOptions;
  resolve: () => void;
  /** the 2.8 s hold on the GSAP clock */
  timer: Tween;
  /** the drain bar (WAAPI) */
  bar: Animation | null;
  /** the Targa claim while the card is its occupant */
  claim: Claim | null;
  /** id of the claim whose `onLeft` counts */
  token: number;
  /** a pause took the card: the hold and the bar are paused until «Continua» */
  suspended: boolean;
  /** ended: the promise has resolved and the card is leaving */
  leaving: boolean;
  how: ModifierEnd;
}

/** The keys line of the pause sheet (§1 «Abbandono»: «riga dei tasti»). */
const KEYS: readonly (readonly [string, string])[] = [
  ['1–7', 'slot'],
  ['R', 'reroll'],
  ['Invio', 'scambia'],
  ['P', 'passa'],
  ['S', 'squadra'],
  ['Spazio', 'salta'],
  ['M', 'audio'],
];

const ID = {
  pauseTitle: 'va-sheet-pause-title',
  pauseWarn: 'va-sheet-pause-warn',
  pauseInfo: 'va-sheet-pause-info',
  noticeTitle: 'va-sheet-notice-title',
  noticeBody: 'va-sheet-notice-body',
} as const;

/* ──────────────────────────────────────────────────────────────
   Pure texts
   ────────────────────────────────────────────────────────────── */
const opponentOf = (info: PauseInfo): string => info.opponent.trim() || "l'avversario";

/** Heading of the pause sheet: online it is a menu, never «pausa» (only the local timeline stops). */
export function pauseTitle(info: PauseInfo): string {
  return info.online ? `Menu · la partita continua per ${opponentOf(info)}` : 'Partita in pausa · Abbandonare?';
}

/** The online warning («Se esci, la partita finisce anche per Beta»), `null` offline. */
export function pauseWarn(info: PauseInfo): string | null {
  return info.online ? `Se esci, la partita finisce anche per ${opponentOf(info)}` : null;
}

/** «Contro la CPU · archivio #3F2A9C» (+ «· stanza K7QX» online). A numeric seed is shown in uppercase hex. */
export function pauseInfoLine(info: PauseInfo): string {
  const seed = typeof info.seed === 'number' ? info.seed.toString(16).toUpperCase() : String(info.seed);
  const parts = [info.modeLabel, `archivio #${seed}`];
  if (info.room) parts.push(`stanza ${info.room}`);
  return parts.join(' · ');
}

/** «PARTITA INTERROTTA» → «Partita interrotta» (for the spoken text). */
const sentence = (s: string): string => {
  const t = s.trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

const isActivate = (k: string): boolean => k === 'Enter' || k === ' ' || k === 'Spacebar';
const isMute = (e: KeyboardEvent): boolean => (e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey;
const isBrowserKey = (e: KeyboardEvent): boolean => e.ctrlKey || e.metaKey || e.altKey || /^F\d{1,2}$/.test(e.key);

function safeRect(fn: () => DOMRect): DOMRect | null {
  try {
    return fn();
  } catch {
    return null;
  }
}

/** Focus without scrolling, with the ring (the sheets open from the keyboard or replace a keyboard context). */
function focusNow(el: HTMLElement): void {
  const o: FocusOptions & { focusVisible?: boolean } = { preventScroll: true, focusVisible: true };
  el.focus(o);
}

type Setter = (v: string | number | null | undefined) => void;
type AttrSetter = (v: string | number | boolean | null | undefined) => void;

export class Sheet implements SheetApi {
  /** `.va-modal`: the full-screen layer (scrim for pause / notice, transparent for the modifier) */
  readonly root: HTMLDivElement;
  /** `.va-card[data-kind]`: the measured panel */
  readonly card: HTMLDivElement;
  private readonly opts: SheetOptions;

  // modifier body
  private readonly barEl: HTMLElement;
  private readonly setModTitle: Setter;
  private readonly setModDesc: Setter;
  // pause body
  private readonly noBtn: HTMLButtonElement;
  private readonly yesBtn: HTMLButtonElement;
  private readonly setPauseTitle: Setter;
  private readonly setPauseWarn: Setter;
  private readonly pauseWarnGone: (on: boolean) => void;
  private readonly setPauseInfo: Setter;
  // notice body
  private readonly okBtn: HTMLButtonElement;
  private readonly setNoticeTitle: Setter;
  private readonly setNoticeBody: Setter;
  private readonly setOkLabel: Setter;
  // switches: the body of each kind (only the current one is attached to the card)
  private readonly bodies: Readonly<Record<SheetKind, HTMLElement>>;
  private readonly instant: (on: boolean) => void;
  private readonly leavingFlag: (on: boolean) => void;
  private readonly cardKind: AttrSetter;
  private readonly modalKind: AttrSetter;
  private readonly role: AttrSetter;
  private readonly ariaModal: AttrSetter;
  private readonly labelled: AttrSetter;
  private readonly described: AttrSetter;
  private readonly hostSheet: AttrSetter;
  private readonly noPress: ArmedPress;
  private readonly yesPress: ArmedPress;
  private readonly okPress: ArmedPress;

  /** what the card shows now (`null` = closed) */
  private kind: SheetKind | null = null;
  private announced: SheetKind | null = null;
  private run: ModRun | null = null;
  private pauseRes: ((leave: boolean) => void) | null = null;
  private noticeRes: (() => void) | null = null;
  private noticeAction: (() => void) | null = null;
  /** `performance.now()` at the last opening: key presses that started before it never act */
  private openedAt = 0;
  private returnFocus: Element | null = null;
  private token = 0;
  /** inside `targa.claim()`: an `onLeft` now means the claim was dropped */
  private claiming = false;
  private dropped = false;
  /** inside our own `targa.finish()` (suspend / drop): its `onLeft` is not a dismissal */
  private suspending = false;

  /**
   * @param host the #hud root: the modal is appended to it, and `data-va-sheet` on it tells the CSS what is open
   *   (pause / notice hide the low-band occupants they replace)
   */
  constructor(host: HTMLElement, opts: SheetOptions = {}) {
    this.opts = opts;

    /* modifier: kicker label + hint, title (Targa metrics), description, drain bar */
    const modTitle = h('span', { class: 'va-targa__title' });
    const modDesc = h('p', { class: 'va-sheet__desc' });
    this.barEl = h('i', { class: 'va-sheet__bar', 'aria-hidden': 'true' });
    const modBody = h(
      'div',
      { class: 'va-sheet__mod' },
      h(
        'div',
        { class: 'va-sheet__kick' },
        h('span', { class: 'va-sheet__label' }, 'MODIFICATORE DI PARTITA'),
        h(
          'span',
          { class: 'va-sheet__hint' },
          h('span', { class: 'va-sheet__fine' }, 'Clic o Invio per iniziare'),
          h('span', { class: 'va-sheet__coarse' }, 'Tocca per iniziare'),
        ),
      ),
      h('div', { class: 'va-targa__line' }, modTitle),
      modDesc,
      this.barEl,
    );

    /* pause: heading, online warning, info line, Continua / Sì, keys line */
    const pTitle = h('h2', { class: 'va-sheet__title', id: ID.pauseTitle });
    const pWarn = h('p', { class: 'va-sheet__warn va-gone', id: ID.pauseWarn });
    const pInfo = h('p', { class: 'va-sheet__info', id: ID.pauseInfo });
    this.noBtn = h(
      'button',
      { type: 'button', class: 'va-sheet__btn is-primary', 'data-no': true, 'aria-keyshortcuts': 'Escape' },
      h('span', null, 'Continua'),
      ' ',
      h('kbd', { 'aria-hidden': 'true' }, 'Esc'),
    );
    this.yesBtn = h('button', { type: 'button', class: 'va-sheet__btn', 'data-yes': true }, 'Sì, torna al titolo');
    const keys = h(
      'p',
      { class: 'va-sheet__keys' },
      ...KEYS.map(([k, w]) => h('span', { class: 'va-sheet__key' }, h('kbd', null, k), ' ', w)),
    );
    const pauseBody = h(
      'div',
      { class: 'va-sheet__pause' },
      pTitle,
      pWarn,
      pInfo,
      h('div', { class: 'va-sheet__actions' }, this.noBtn, this.yesBtn),
      keys,
    );

    /* notice: title, one sentence, one button */
    const nTitle = h('h2', { class: 'va-sheet__title is-upper', id: ID.noticeTitle });
    const nBody = h('p', { class: 'va-sheet__body', id: ID.noticeBody });
    const okLabel = h('span', null, '');
    this.okBtn = h(
      'button',
      { type: 'button', class: 'va-sheet__btn is-primary', 'data-ok': true, 'aria-keyshortcuts': 'Enter' },
      okLabel,
      ' ',
      h('kbd', { 'aria-hidden': 'true' }, 'Invio'),
    );
    const noticeBody = h(
      'div',
      { class: 'va-sheet__notice' },
      nTitle,
      nBody,
      h('div', { class: 'va-sheet__actions' }, this.okBtn),
    );

    this.card = h(
      'div',
      {
        class: 'va-card va-panel va-plate-bg va-hidden',
        dataset: { kind: 'modifier', targaSize: 'fixed', level: '1' },
        inert: true,
        'aria-hidden': 'true',
      },
      modBody,
    );
    this.bodies = { modifier: modBody, pause: pauseBody, notice: noticeBody };
    this.root = h(
      'div',
      {
        class: 'va-modal va-hidden',
        dataset: { kind: 'modifier' },
        inert: true,
        'aria-hidden': 'true',
        on: { pointerdown: this.onPointerDown, click: this.onClick },
      },
      this.card,
    );

    this.setModTitle = text(modTitle);
    this.setModDesc = text(modDesc);
    this.setPauseTitle = text(pTitle);
    this.setPauseWarn = text(pWarn);
    this.pauseWarnGone = flag(pWarn, 'va-gone');
    this.setPauseInfo = text(pInfo);
    this.setNoticeTitle = text(nTitle);
    this.setNoticeBody = text(nBody);
    this.setOkLabel = text(okLabel);
    this.instant = flag(this.card, 'va-instant');
    this.leavingFlag = flag(this.root, 'is-leaving');
    this.cardKind = attr(this.card, 'data-kind');
    this.modalKind = attr(this.root, 'data-kind');
    this.role = attr(this.card, 'role');
    this.ariaModal = attr(this.card, 'aria-modal');
    this.labelled = attr(this.card, 'aria-labelledby');
    this.described = attr(this.card, 'aria-describedby');
    this.hostSheet = attr(host, 'data-va-sheet');

    this.noPress = armedPress(this.noBtn, () => this.answer(false), { stopKeys: true });
    this.yesPress = armedPress(this.yesBtn, () => this.answer(true), { stopKeys: true });
    this.okPress = armedPress(this.okBtn, () => this.acknowledge(), { stopKeys: true });

    host.appendChild(this.root);
    window.addEventListener('keydown', this.onKeyDown, true);
    window.addEventListener('keyup', this.onKeyUp, true);
  }

  /* ──────────────────────────────────────────────────────────────
     Public API
     ────────────────────────────────────────────────────────────── */
  /** A sheet blocks the game input now (pause, notice, or a modifier still on hold). */
  get open(): boolean {
    return this.blocking();
  }

  /** What the card shows (`null` = closed; a modifier that is leaving still reads `modifier`). */
  get current(): SheetKind | null {
    return this.kind;
  }

  /**
   * The match modifier in the Targa: resolves after 2.8 s (GSAP clock, frozen by the pause) or earlier on a
   * click anywhere, Enter or Space; the card then leaves (FLIP towards `o.collapseTo`, or a fade) and
   * `o.onLeft` runs once it is gone.
   */
  modifier(def: ModifierInfo, o: ModifierOptions = {}): Promise<void> {
    if (this.kind === 'notice') {
      // the match is over: nothing to announce
      o.onLeft?.('closed');
      return Promise.resolve();
    }
    if (this.run) this.dropModifier('closed');
    this.setModTitle(def.label);
    this.setModDesc(def.blurb);
    setVar(this.card, '--mc', def.color);
    return new Promise<void>((resolve) => {
      const timer = delayed(HOLD.modifier, () => this.endModifier('timer'));
      const run: ModRun = {
        def,
        opts: o,
        resolve,
        timer,
        bar: null,
        claim: null,
        token: 0,
        suspended: false,
        leaving: false,
        how: 'closed',
      };
      this.run = run;
      this.opts.live?.polite(`Modificatore di partita: ${def.label}. ${def.blurb}`);
      if (this.kind === 'pause') {
        // opened under a pause: it starts on «Continua»
        run.suspended = true;
        timer.pause();
        return;
      }
      this.presentModifier(run);
    });
  }

  /** The pause / quit sheet. Resolves `true` to leave the match, `false` to continue. */
  pause(info: PauseInfo): Promise<boolean> {
    if (this.kind === 'notice') return Promise.resolve(false);
    if (this.pauseRes) {
      // a newer pause replaces the open one (which counts as «Continua»); the sheet stays
      const prev = this.pauseRes;
      this.pauseRes = null;
      prev(false);
    }
    this.suspendModifier();
    const warn = pauseWarn(info);
    this.setPauseTitle(pauseTitle(info));
    this.setPauseWarn(warn ?? '');
    this.pauseWarnGone(warn === null);
    this.setPauseInfo(pauseInfoLine(info));
    this.described(warn === null ? ID.pauseInfo : `${ID.pauseWarn} ${ID.pauseInfo}`);
    return new Promise<boolean>((resolve) => {
      this.pauseRes = resolve;
      this.openSheet('pause');
    });
  }

  /**
   * A blocking notice with one `[data-ok]` button («PARTITA INTERROTTA» · reason · «Torna al titolo»). Ends a pause
   * (as «Continua») and a modifier. The promise resolves when the notice closes (button or `close()`);
   * `onAction` runs only when the button is pressed, after the notice has closed.
   */
  notice(n: NoticeInfo, onAction?: () => void): Promise<void> {
    if (this.pauseRes) {
      const prev = this.pauseRes;
      this.pauseRes = null;
      prev(false);
    }
    if (this.noticeRes) {
      const prev = this.noticeRes;
      this.noticeRes = null;
      prev();
    }
    if (this.run) this.dropModifier('closed');
    this.setNoticeTitle(n.title);
    this.setNoticeBody(n.body);
    this.setOkLabel(n.action);
    this.noticeAction = onAction ?? null;
    this.opts.live?.assertive(`${sentence(n.title)}. ${n.body}`);
    return new Promise<void>((resolve) => {
      this.noticeRes = resolve;
      this.openSheet('notice');
    });
  }

  /** Close whatever is open at once: a pause resolves `false`, a notice resolves (no action), a modifier ends. */
  close(): void {
    const pr = this.pauseRes;
    const nr = this.noticeRes;
    this.pauseRes = null;
    this.noticeRes = null;
    this.noticeAction = null;
    if (this.run) this.dropModifier('closed');
    this.disarm();
    this.kind = null;
    this.returnFocus = null;
    this.leavingFlag(false);
    show(this.card, false, true);
    show(this.root, false, true);
    this.clearDialog();
    this.syncHost();
    pr?.(false);
    nr?.();
  }

  /** Alias of `close()` (the facade's `hideMatch` settles every sheet). */
  settle(): void {
    this.close();
  }

  /** Remove the listeners and the DOM; every pending promise resolves. */
  dispose(): void {
    this.close();
    window.removeEventListener('keydown', this.onKeyDown, true);
    window.removeEventListener('keyup', this.onKeyUp, true);
    this.noPress.dispose();
    this.yesPress.dispose();
    this.okPress.dispose();
    this.root.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Modifier
     ────────────────────────────────────────────────────────────── */
  private presentModifier(run: ModRun): void {
    this.switchKind('modifier');
    this.clearDialog();
    this.leavingFlag(false);
    show(this.root, true);
    this.openedAt = performance.now();
    run.claim = null;
    const targa = this.opts.targa;
    let shownByTarga = false;
    if (targa) {
      const token = ++this.token;
      run.token = token;
      this.claiming = true;
      this.dropped = false;
      let claim: Claim | null = null;
      try {
        claim = targa.claim('modifier', this.card, {
          collapseTo: run.opts.collapseTo,
          onLeft: () => this.onTargaLeft(run, token),
        });
      } finally {
        this.claiming = false;
      }
      if (claim && !this.dropped) {
        run.claim = claim;
        shownByTarga = claim.shown;
      }
    }
    // dropped by a higher occupant, or no Targa: the modifier still shows (it is this phase's primary)
    if (!shownByTarga) show(this.card, true);
    this.startBar(run);
    this.syncHost();
  }

  /** A click, Enter / Space or the 2.8 s: the promise resolves now, the card leaves (FLIP or fade). */
  private endModifier(how: ModifierEnd): void {
    const run = this.run;
    if (!run || run.leaving) return;
    run.leaving = true;
    run.how = how;
    run.timer.kill();
    run.resolve();
    if (run.suspended) {
      this.finalModifier(run);
      return;
    }
    // the transparent modal stops catching the pointer at once; the keys are free again
    this.leavingFlag(true);
    if (run.claim) {
      void run.claim();
      return;
    }
    const to = !CALM && run.opts.collapseTo ? safeRect(run.opts.collapseTo) : null;
    if (to && to.width > 0 && to.height > 0) {
      void flipTo(this.card, to, { uniform: true }).then(() => this.finalModifier(run));
    } else {
      show(this.card, false);
      window.setTimeout(() => this.finalModifier(run), DUR_MS.state);
    }
  }

  /** The Targa ended our claim: dropped (during `claim`), our own `finish()`, a normal exit, or taken by another occupant. */
  private onTargaLeft(run: ModRun, token: number): void {
    if (this.claiming) {
      this.dropped = true;
      return;
    }
    if (this.suspending || run.token !== token || this.run !== run) return;
    if (!run.leaving) {
      // a higher occupant or a foreign finish(): the modifier is over
      run.leaving = true;
      run.how = 'forced';
      run.timer.kill();
      run.resolve();
    }
    this.finalModifier(run);
  }

  /** The modifier is gone: the modal goes (unless a pause / notice took it), `onLeft` runs. */
  private finalModifier(run: ModRun): void {
    if (this.run !== run) return;
    this.run = null;
    run.timer.kill();
    run.bar?.cancel();
    run.bar = null;
    run.claim = null;
    if (this.kind === 'modifier') {
      this.kind = null;
      this.leavingFlag(false);
      cancelFlips(this.card);
      show(this.card, false);
      show(this.root, false);
      this.syncHost();
    }
    try {
      run.opts.onLeft?.(run.how);
    } catch (err) {
      console.error('[hud] modifier onLeft failed', err);
    }
  }

  /** End the modifier at once, without animation (close, notice, a new modifier, quit). */
  private dropModifier(how: ModifierEnd): void {
    const run = this.run;
    if (!run) return;
    if (!run.leaving) {
      run.leaving = true;
      run.how = how;
      run.timer.kill();
      run.resolve();
    }
    this.releaseClaim(run);
    this.finalModifier(run);
  }

  /** A pause takes the card: the hold and the bar wait, the card leaves the Targa without animation. */
  private suspendModifier(): void {
    const run = this.run;
    if (!run || run.suspended) return;
    if (run.leaving) {
      // already collapsing: finish it now
      this.dropModifier(run.how);
      return;
    }
    run.suspended = true;
    run.timer.pause();
    run.bar?.pause();
    this.releaseClaim(run);
    cancelFlips(this.card);
  }

  /** «Continua»: the modifier comes back where it was (remaining hold, bar in sync). */
  private restoreModifier(run: ModRun): void {
    run.suspended = false;
    run.timer.resume();
    this.presentModifier(run);
  }

  private releaseClaim(run: ModRun): void {
    const targa = this.opts.targa;
    if (run.claim && targa?.holds(this.card)) {
      this.suspending = true;
      try {
        targa.finish();
      } finally {
        this.suspending = false;
      }
    }
    run.claim = null;
  }

  /** The 2 px bar drains over the hold (real time ÷ the GSAP time scale); an opacity fade under CALM. */
  private startBar(run: ModRun): void {
    const progress = Math.min(1, Math.max(0, run.timer.progress()));
    if (run.bar) {
      const d = Number(run.bar.effect?.getTiming().duration) || 0;
      run.bar.currentTime = progress * d;
      run.bar.play();
      return;
    }
    const scale = gsap.globalTimeline.timeScale() || 1;
    const ms = Math.max(1, (HOLD.modifier * 1000) / scale);
    const frames: Keyframe[] = CALM
      ? [{ opacity: 1 }, { opacity: 0.25 }]
      : [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 100% 0 0)' }];
    run.bar = this.barEl.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' });
    if (progress > 0) run.bar.currentTime = progress * ms;
  }

  /* ──────────────────────────────────────────────────────────────
     Pause and notice
     ────────────────────────────────────────────────────────────── */
  private openSheet(kind: 'pause' | 'notice'): void {
    if (this.kind !== 'pause' && this.kind !== 'notice') this.returnFocus = document.activeElement;
    this.switchKind(kind);
    this.leavingFlag(false);
    this.role(kind === 'pause' ? 'dialog' : 'alertdialog');
    this.ariaModal('true');
    this.labelled(kind === 'pause' ? ID.pauseTitle : ID.noticeTitle);
    if (kind === 'notice') this.described(ID.noticeBody);
    show(this.root, true);
    show(this.card, true);
    this.openedAt = performance.now();
    this.disarm();
    if (kind === 'pause') {
      this.noPress.arm();
      this.yesPress.arm();
      focusNow(this.noBtn);
    } else {
      this.okPress.arm();
      focusNow(this.okBtn);
    }
    this.syncHost();
  }

  private answer(leave: boolean): void {
    if (!this.pauseRes) return;
    this.opts.click?.();
    this.resolvePause(leave);
  }

  private resolvePause(leave: boolean): void {
    const res = this.pauseRes;
    if (!res) return;
    this.pauseRes = null;
    this.endSheet(!leave);
    if (leave && this.run) this.dropModifier('closed');
    res(leave);
  }

  private acknowledge(): void {
    const res = this.noticeRes;
    if (!res) return;
    this.opts.click?.();
    this.noticeRes = null;
    const act = this.noticeAction;
    this.noticeAction = null;
    this.endSheet(false);
    res();
    try {
      act?.();
    } catch (err) {
      console.error('[hud] notice action failed', err);
    }
  }

  /** A pause or notice is over: back to a suspended modifier, or close (scrim and card fade), focus back. */
  private endSheet(restore: boolean): void {
    this.disarm();
    const run = this.run;
    if (restore && run && run.suspended) {
      this.restoreModifier(run);
    } else {
      this.kind = null;
      show(this.card, false);
      show(this.root, false);
      this.clearDialog();
      this.syncHost();
    }
    this.restoreFocus();
  }

  private restoreFocus(): void {
    const el = this.returnFocus;
    this.returnFocus = null;
    if (
      el instanceof HTMLElement &&
      el.isConnected &&
      el !== document.body &&
      !this.root.contains(el) &&
      !el.closest('.va-hidden, [inert]')
    ) {
      el.focus({ preventScroll: true });
      return;
    }
    const a = document.activeElement;
    if (a instanceof HTMLElement && this.root.contains(a)) a.blur();
  }

  private disarm(): void {
    this.noPress.disarm();
    this.yesPress.disarm();
    this.okPress.disarm();
  }

  /* ──────────────────────────────────────────────────────────────
     Card state
     ────────────────────────────────────────────────────────────── */
  /** Switch the card body: hidden at once, re-styled without transition, so the next `show` runs the entry. */
  private switchKind(k: SheetKind): void {
    this.kind = k;
    if (this.card.dataset.kind === k) return;
    this.instant(true);
    cancelFlips(this.card);
    show(this.card, false);
    this.cardKind(k);
    this.modalKind(k);
    this.card.replaceChildren(this.bodies[k]);
    // style the hidden state of the new kind now, so the entry transition starts from it
    void this.card.offsetWidth;
    this.instant(false);
  }

  private clearDialog(): void {
    this.role(null);
    this.ariaModal(null);
    this.labelled(null);
    this.described(null);
  }

  /** `data-va-sheet` on #hud (the CSS hides the low-band occupants under a pause / notice) + `onOpenChange`. */
  private syncHost(): void {
    const k = this.kind;
    this.hostSheet(k);
    if (k === this.announced) return;
    this.announced = k;
    try {
      this.opts.onOpenChange?.(k);
    } catch (err) {
      console.error('[hud] sheet onOpenChange failed', err);
    }
  }

  private blocking(): boolean {
    if (this.kind === 'pause' || this.kind === 'notice') return true;
    const run = this.run;
    return this.kind === 'modifier' && !!run && !run.leaving && !run.suspended;
  }

  /* ──────────────────────────────────────────────────────────────
     Input
     ────────────────────────────────────────────────────────────── */
  /** Stop a key for the game; cancel its default unless it is a browser combination. */
  private consume(e: KeyboardEvent): void {
    e.stopPropagation();
    if (!isBrowserKey(e)) e.preventDefault();
  }

  private inCard(t: EventTarget | null): boolean {
    return t instanceof Node && this.card.contains(t);
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (!this.blocking()) return;
    const k = this.kind;
    if (k === 'modifier') {
      // Esc → the director's pause; M → mute; Tab moves on (nothing to trap)
      if (e.key === 'Escape' || e.key === 'Tab' || isMute(e)) return;
      if (isActivate(e.key) && !isBrowserKey(e)) {
        e.preventDefault();
        e.stopPropagation();
        if (!e.repeat && e.timeStamp >= this.openedAt) this.endModifier('user');
        return;
      }
      this.consume(e);
      return;
    }
    // pause / notice
    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      this.cycle(e.shiftKey);
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (k === 'pause' && !e.repeat && e.timeStamp >= this.openedAt) {
        this.opts.click?.();
        this.resolvePause(false);
      }
      return;
    }
    if (isMute(e)) return;
    // Enter / Space on a card button: its armed activation decides (armedPress stops it there)
    if (isActivate(e.key) && this.inCard(e.target)) return;
    this.consume(e);
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (!this.blocking() || !isActivate(e.key)) return;
    if (this.kind !== 'modifier' && this.inCard(e.target)) return;
    // a Space released on a button behind the sheet must not activate it
    e.preventDefault();
    e.stopPropagation();
  };

  /** Focus trap: Continua ↔ Sì (pause), the single button (notice). */
  private cycle(back: boolean): void {
    const list = this.kind === 'pause' ? [this.noBtn, this.yesBtn] : [this.okBtn];
    const a = document.activeElement;
    const i = list.findIndex((b) => b === a);
    const n = list.length;
    const next = i < 0 ? list[back ? n - 1 : 0] : list[(i + (back ? -1 : 1) + n) % n];
    if (next) focusNow(next);
  }

  private readonly onPointerDown = (e: PointerEvent): void => {
    // pause / notice: a press on the scrim keeps the focus in the card and reaches nothing below
    if ((this.kind === 'pause' || this.kind === 'notice') && !this.inCard(e.target)) e.preventDefault();
  };

  private readonly onClick = (e: MouseEvent): void => {
    if (this.kind !== 'modifier' || !this.blocking()) return;
    e.stopPropagation();
    this.endModifier('user');
  };
}
