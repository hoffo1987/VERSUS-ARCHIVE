import type { PlayerId } from '../../engine/layout';
import { attr, h, show, text } from './dom';
import { setGlyph } from './glyphs';
import type { Live } from './live';
import type { NetLineApi, NetSide, NetTone } from './types';

/**
 * Network line, zone N (docs/UI-DESIGN.md §1 «Rete», §2 «Stato di rete», §6, §8.3 extension 2): `.va-net`, a sibling
 * of `.va-top`, one line under the seat it concerns (grid columns 1–2 for P1, 11–12 for P2; never column 3, which
 * belongs to the Targa). `data-tone` ok | warn | bad drives the glyph ✓ / ▲ / ✕ and the 2 px bar (the only coloured
 * marks); the words stay in ink-1. `data-side` is the seat (0 / 1), `data-who` me | opp.
 *
 * - «ok» hides itself after 3 s (and stays hidden while the same message repeats);
 * - the opponent's two presence toasts are absorbed by origin (`absorb()` / `isPresenceToast()`), never by time;
 * - `suppressLeft` (VICTORY): «… ha lasciato la stanza» is not repeated here (it lives in `[data-rematch-line]`);
 * - `quiet` (mythic cinema): only ▲ / ✕ stay on screen.
 * warn / bad messages are announced assertively through `Live` (at most one every 3 s).
 */

/** ms an «ok» line stays on screen. */
const OK_HOLD_MS = 3000;

type Setter = (v: string | number | null | undefined) => void;
type AttrSetter = (v: string | number | boolean | null | undefined) => void;

/* ──────────────────────────────────────────────────────────────
   Pure helpers (unit-testable without a DOM)
   ────────────────────────────────────────────────────────────── */
/**
 * Whose connection a director status text is about, when `netStatus` gets no `side` (§8.3 extension 2):
 * «offline», «ha lasciato» → the opponent; «linea persa», «disconnesso», «non allineati», «riconnessione»,
 * «online · stanza …» and anything else → this screen ('me').
 * The six phrases of MatchDirector.netChip:
 * - 'tavoli non allineati · ricaricate la pagina' → me
 * - 'linea persa · riconnessione…' → me
 * - 'disconnesso' → me
 * - '<name> ha lasciato la stanza' → opp
 * - '<name> offline · la partita aspetta' → opp
 * - 'online · stanza <code> · <name> connesso' → me
 */
export function deduceNetSide(text: string): NetSide {
  const t = text.trim().toLowerCase();
  // the «online» status names the opponent («· Beta connesso»): a name must not flip it
  if (/^online\b/.test(t)) return 'me';
  if (/\boffline\b/.test(t) || /\bha lasciato\b/.test(t)) return 'opp';
  // 'linea persa', 'disconnesso', 'non allineati', 'riconnessione' and the rest: this screen's line
  return 'me';
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'", nbsp: ' ' };

/** Plain text of a small HTML snippet (tags dropped, the common entities decoded, spaces collapsed). */
function plain(html: string): string {
  return html
    .replace(/<[^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|apos|nbsp);/g, (_m, e: string) => ENTITIES[e] ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** A presence toast of the opponent: who, and whether they dropped or came back. */
export interface Presence {
  name: string;
  back: boolean;
}

/**
 * Parse the director's two opponent presence toasts (MatchDirector.netChip):
 * `<b>Beta</b> si è disconnesso · la partita lo aspetta` and `<b>Beta</b> è rientrato`. `null` for anything else.
 */
export function presenceOf(html: string): Presence | null {
  const t = plain(html);
  let m = /^(.+?)\s+si è disconness[oa]\b/i.exec(t);
  if (m) return { name: m[1]!, back: false };
  m = /^(.+?)\s+è rientrat[oa]\s*[.!]?$/i.exec(t);
  if (m) return { name: m[1]!, back: true };
  return null;
}

/** True for the two opponent presence toasts, which the network line absorbs (they never reach the ticker). */
export function isPresenceToast(html: string): boolean {
  return presenceOf(html) !== null;
}

/**
 * The assertive announcement of a warn / bad line (§10): «Beta è offline: la partita aspetta.»,
 * «Linea persa, riconnessione in corso.»; otherwise the text in sentence case with «·» read as a comma.
 */
export function netAnnouncement(text: string): string {
  const t = text.trim();
  const off = /^(.+?) offline · la partita aspetta$/i.exec(t);
  if (off) return `${off[1]} è offline: la partita aspetta.`;
  if (/^linea persa\b/i.test(t)) return 'Linea persa, riconnessione in corso.';
  const s = t.replace(/\s+·\s+/g, ', ').replace(/…$/, '');
  if (!s) return '';
  const head = s.charAt(0).toUpperCase() + s.slice(1);
  return /[.!?]$/.test(head) ? head : `${head}.`;
}

/* ──────────────────────────────────────────────────────────────
   Component
   ────────────────────────────────────────────────────────────── */
export interface NetLineOptions {
  /** assertive announcements of warn / bad lines */
  live?: Live;
}

interface NetState {
  text: string;
  tone: NetTone;
  side: NetSide;
}

export class NetLine implements NetLineApi {
  /** `.va-net` (measured panel). */
  readonly root: HTMLElement;
  private readonly live: Live | undefined;
  private readonly icon: HTMLElement;
  private readonly setText: Setter;
  private readonly setTone: AttrSetter;
  private readonly setSide: AttrSetter;
  private readonly setWho: AttrSetter;
  private readonly listeners = new Set<(visible: boolean) => void>();
  private localSeat: PlayerId | null = null;
  private cur: NetState | null = null;
  private shown = false;
  private okTimer: ReturnType<typeof setTimeout> | null = null;
  private okExpired = false;
  private leftSuppressed = false;
  private quietOn = false;

  constructor(host: HTMLElement, opts: NetLineOptions = {}) {
    this.live = opts.live;
    this.icon = h('i', { class: 'va-g', dataset: { g: 'ok' }, 'aria-hidden': 'true' });
    const label = h('span', { class: 'va-net__text' });
    this.root = h(
      'div',
      {
        class: 'va-net va-panel va-plate-bg va-fade va-hidden',
        dataset: { tone: 'ok', side: 0, who: 'me' },
        inert: true,
        'aria-hidden': 'true',
      },
      this.icon,
      label,
    );
    this.setText = text(label);
    this.setTone = attr(this.root, 'data-tone');
    this.setSide = attr(this.root, 'data-side');
    this.setWho = attr(this.root, 'data-who');
    host.appendChild(this.root);
  }

  /** The seat played on this screen (online), so 'me' / 'opp' map to the left or right seat. `null` = P1. */
  setSeat(seat: PlayerId | null): void {
    this.localSeat = seat;
    if (this.cur) this.setSide(this.seatOf(this.cur.side));
  }

  /**
   * Show a status line (MatchDirector.netStatus). `side` omitted → deduced from the text (`deduceNetSide`).
   * The same text / tone / side again is a no-op (an expired «ok» stays hidden). `null` or '' clears the line.
   */
  set(text: string | null, tone: NetTone, side?: NetSide): void {
    if (text === null || !text.trim()) {
      this.clear();
      return;
    }
    const who = side ?? deduceNetSide(text);
    const c = this.cur;
    if (c && c.text === text && c.tone === tone && c.side === who) return;
    this.cur = { text, tone, side: who };
    this.stopOkTimer();
    this.okExpired = false;
    this.setText(text);
    setGlyph(this.icon, tone);
    this.setTone(tone);
    this.setWho(who);
    this.setSide(this.seatOf(who));
    if (tone === 'ok')
      this.okTimer = setTimeout(() => {
        this.okTimer = null;
        this.okExpired = true;
        this.render();
      }, OK_HOLD_MS);
    else if (!this.isSuppressed(this.cur)) this.live?.assertive(netAnnouncement(text));
    this.render();
  }

  /** Hide the line and forget its message (match start, leaving online play). */
  clear(): void {
    this.stopOkTimer();
    this.cur = null;
    this.okExpired = false;
    this.render();
  }

  /**
   * Absorb an opponent presence toast (§8.3 `toast`): returns true when `html` is one, and the caller must not
   * show it anywhere else. The director already updates the line through `netStatus` right before the toast; if
   * the line does not say it yet, it is written here.
   */
  absorb(html: string): boolean {
    const p = presenceOf(html);
    if (!p) return false;
    const c = this.cur;
    const oppDown = !!c && c.side === 'opp' && c.tone !== 'ok';
    if (!p.back && !oppDown) this.set(`${p.name} offline · la partita aspetta`, 'warn', 'opp');
    else if (p.back && oppDown) this.set(`${p.name} è rientrato`, 'ok', 'opp');
    return true;
  }

  /** VICTORY: «… ha lasciato la stanza» is not repeated on the line (it is in `[data-rematch-line]`). */
  get suppressLeft(): boolean {
    return this.leftSuppressed;
  }
  set suppressLeft(on: boolean) {
    if (on === this.leftSuppressed) return;
    this.leftSuppressed = on;
    this.render();
  }

  /** Mythic cinema: the «ok» line steps aside; ▲ / ✕ stay. */
  get quiet(): boolean {
    return this.quietOn;
  }
  set quiet(on: boolean) {
    if (on === this.quietOn) return;
    this.quietOn = on;
    this.render();
  }

  /** The line is on screen. */
  get visible(): boolean {
    return this.shown;
  }

  /** Current message, `null` when cleared. */
  get state(): Readonly<NetState> | null {
    return this.cur;
  }

  /** Screen rectangle while visible (the Targa starts below it if they share x; density budget), else `null`. */
  rect(): DOMRect | null {
    return this.shown ? this.root.getBoundingClientRect() : null;
  }

  /** Called whenever the line appears or disappears (the ZoneSolver re-checks the Scheda density). */
  onChange(cb: (visible: boolean) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  dispose(): void {
    this.stopOkTimer();
    this.listeners.clear();
  }

  private seatOf(side: NetSide): PlayerId {
    const me: PlayerId = this.localSeat ?? 0;
    return side === 'me' ? me : ((1 - me) as PlayerId);
  }

  private isSuppressed(c: NetState): boolean {
    return this.leftSuppressed && /\bha lasciato\b/i.test(c.text);
  }

  private wanted(): boolean {
    const c = this.cur;
    if (!c) return false;
    if (c.tone === 'ok') return !this.okExpired && !this.quietOn;
    return !this.isSuppressed(c);
  }

  private render(): void {
    const on = this.wanted();
    if (on === this.shown) return;
    this.shown = on;
    show(this.root, on);
    for (const cb of [...this.listeners]) cb(on);
  }

  private stopOkTimer(): void {
    if (this.okTimer !== null) clearTimeout(this.okTimer);
    this.okTimer = null;
  }
}
