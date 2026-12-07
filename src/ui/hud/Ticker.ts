import gsap from 'gsap';
import type { PlayerId } from '../../engine/layout';
import { attr, flag, h, setVar, show, text } from './dom';
import { setGlyph, sideGlyph } from './glyphs';
import { DUR, HOLD, delayed } from './motion';
import type { TickerApi, TickerItem } from './types';
import { gridMetrics } from './zones';

/**
 * Ticker (docs/UI-DESIGN.md §1 «Sinergie», §2, §7.2 «Sinergia», §8.1, §10): `.va-toasts`, a measured panel of the
 * low band (zone S), sibling of the Scheda under #hud. One message at a time on an opaque plate, Mono `--t-meta`
 * (`<strong>` in Mono 700), with the seal ■ / ● of the player it concerns (never coloured text).
 *
 * - Queue of at most 3 (the oldest waiting message is dropped); a message that waited more than 3 s on the GSAP
 *   clock is dropped too (the pause freezes that clock, so a paused match loses nothing).
 * - Hold `item.hold` ms (default `HOLD.ticker`), entry `--dur-swap` with a `--move-s` lift (opacity only under
 *   CALM, in `--dur-state`), exit `--dur-state`.
 * - `setBusy(true)` hides the message at once and keeps the queue waiting (the next reveal row takes the band:
 *   «cede subito il posto»); `clear()` drops everything.
 * - When a low-band occupant is on screen (the Scheda during a swap or a wait), the message stands on top of it
 *   (`obstacle`), one gutter above, instead of covering it. One layout read per message.
 * - `setPlace('title')`: on the title screen the ticker sits right of the brand column, above the audio corner
 *   («ERRORE · partita interrotta»).
 * - The content goes into one persistent span (`replaceChildren`, an allowed ticker childList mutation, §7.5);
 *   the root is `role="status"` (§10).
 */

/** A waiting message older than this (s, GSAP clock) is dropped. */
const STALE_S = 3;
/** Longest queue (waiting messages, the one on screen excluded). */
const QUEUE_MAX = 3;

type Tween = ReturnType<typeof delayed>;

interface Waiting {
  item: TickerItem;
  /** GSAP global time when it was pushed (s) */
  at: number;
}

export interface TickerOptions {
  /**
   * The low-band occupant the message must not cover (default: the Scheda `.va-dossier` of the host, when it is
   * visible). `null` = nothing to avoid.
   */
  obstacle?: () => Element | null;
}

/** GSAP global time (s): frozen with the director's pause (`globalTimeline.timeScale(0)`), follows `?speed`. */
const clock = (): number => gsap.globalTimeline.time();

/** The element is on screen (not `.va-hidden`, not visibility-hidden or transparent through an ancestor). */
function visible(el: Element): boolean {
  if (el.classList.contains('va-hidden')) return false;
  const ev = el as Element & { checkVisibility?: (o?: Record<string, boolean>) => boolean };
  if (typeof ev.checkVisibility === 'function') return ev.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  return true;
}

export class Ticker implements TickerApi {
  readonly root: HTMLDivElement;
  private readonly host: HTMLElement;
  private readonly opts: TickerOptions;
  private readonly msg: HTMLSpanElement;
  private readonly seal: HTMLElement;
  private readonly setSealSr: (v: string | number | null | undefined) => void;
  private readonly sealGone: (on: boolean) => void;
  private readonly sealSrGone: (on: boolean) => void;
  private readonly sideAttr: (v: string | number | boolean | null | undefined) => void;
  private readonly placeAttr: (v: string | number | boolean | null | undefined) => void;
  private queue: Waiting[] = [];
  /** a message is on screen (or entering) */
  private showing = false;
  private hold: Tween | null = null;
  /** the exit of the previous message is running: the next one waits for it */
  private gap: Tween | null = null;
  private busy = false;
  private place: 'band' | 'title' = 'band';

  constructor(host: HTMLElement, opts: TickerOptions = {}) {
    this.host = host;
    this.opts = opts;
    this.seal = h('i', { class: 'va-g va-toasts__seal va-gone', dataset: { g: 'p1' }, 'aria-hidden': 'true' });
    const sealSr = h('span', { class: 'va-sr va-gone' });
    this.msg = h('span', { class: 'va-toasts__msg' });
    this.root = h(
      'div',
      {
        class: 'va-toasts va-panel va-plate-bg va-hidden',
        role: 'status',
        'aria-atomic': 'true',
        dataset: { place: 'band' },
        inert: true,
        'aria-hidden': 'true',
      },
      this.seal,
      sealSr,
      this.msg,
    );
    this.setSealSr = text(sealSr);
    this.sealGone = flag(this.seal, 'va-gone');
    this.sealSrGone = flag(sealSr, 'va-gone');
    this.sideAttr = attr(this.root, 'data-side');
    this.placeAttr = attr(this.root, 'data-place');
    host.appendChild(this.root);
  }

  /** A message is on screen now. */
  get visible(): boolean {
    return this.showing;
  }

  /** Queue a message (shown at once when the band is free). */
  push(item: TickerItem): void {
    if (!this.showing && !this.gap && !this.busy) {
      this.display(item);
      return;
    }
    this.queue.push({ item, at: clock() });
    while (this.queue.length > QUEUE_MAX) this.queue.shift();
  }

  /** Drop the message on screen and every waiting one (at once: the panel leaves empty, nothing of the match stays). */
  clear(): void {
    this.queue = [];
    this.hold?.kill();
    this.gap?.kill();
    this.hold = this.gap = null;
    this.showing = false;
    show(this.root, false, true);
    this.msg.replaceChildren();
    this.sealGone(true);
    this.sealSrGone(true);
    this.sideAttr(null);
  }

  /**
   * The low band is taken by another occupant (`true`): the message on screen leaves at once and the queue waits;
   * `false` lets the queue run again (stale messages are dropped then).
   */
  setBusy(busy: boolean): void {
    if (this.busy === busy) return;
    this.busy = busy;
    if (busy) {
      this.hold?.kill();
      this.gap?.kill();
      this.hold = this.gap = null;
      this.showing = false;
      show(this.root, false);
    } else this.next();
  }

  /** Band (match) or title-screen placement. */
  setPlace(place: 'band' | 'title'): void {
    this.place = place;
    this.placeAttr(place);
    if (place === 'title') setVar(this.root, '--ticker-b', null);
  }

  /** Remove the panel and every timer. */
  dispose(): void {
    this.clear();
    this.root.remove();
  }

  /* ──────────────────────────────────────────────────────────────
     Internals
     ────────────────────────────────────────────────────────────── */
  private display(item: TickerItem): void {
    this.lift();
    const side: PlayerId | undefined = item.side;
    const sided = side === 0 || side === 1;
    const content = item.content;
    // the seal's words for a screen reader: «P2: SINERGIA …», never run into the message; none when the message
    // already opens with the seat code («P1 · SCAMBIO …» for a player still named P1)
    const seat = side === 0 ? 'P1' : 'P2';
    const words = (typeof content === 'string' ? content : (content.textContent ?? '')).trimStart();
    const sealSr = sided && !words.toLocaleUpperCase('it-IT').startsWith(seat);
    if (sided) {
      setGlyph(this.seal, sideGlyph(side));
      this.setSealSr(`${seat}: `);
      this.sideAttr(side);
    } else this.sideAttr(null);
    this.sealGone(!sided);
    this.sealSrGone(!sealSr);
    // visible first, then the words: the status region announces a change of its content
    this.showing = true;
    show(this.root, true);
    if (typeof content === 'string') this.msg.replaceChildren(document.createTextNode(content));
    else this.msg.replaceChildren(content);
    const ms = item.hold ?? HOLD.ticker * 1000;
    this.hold?.kill();
    this.hold = delayed(Math.max(0, ms) / 1000, () => this.leave());
  }

  private leave(): void {
    this.hold = null;
    this.showing = false;
    show(this.root, false);
    this.gap?.kill();
    this.gap = delayed(DUR.state, () => {
      this.gap = null;
      this.next();
    });
  }

  private next(): void {
    if (this.busy || this.showing || this.gap) return;
    const now = clock();
    this.queue = this.queue.filter((w) => now - w.at <= STALE_S);
    const w = this.queue.shift();
    if (w) this.display(w.item);
  }

  /** In the band, stand on top of a visible low-band occupant (one gutter above it). */
  private lift(): void {
    if (this.place !== 'band') return;
    const find = this.opts.obstacle ?? (() => this.host.querySelector('.va-dossier'));
    const el = find();
    if (!el || !visible(el)) {
      setVar(this.root, '--ticker-b', null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) {
      setVar(this.root, '--ticker-b', null);
      return;
    }
    const bottom = this.host.getBoundingClientRect().bottom;
    const gut = gridMetrics().gut;
    setVar(this.root, '--ticker-b', `${Math.round(bottom - r.top + gut)}px`);
  }
}
