import { PLAYER_NAMES, type PlayerId } from '../../engine/layout';
import { attr, flag, h, setVar, text } from './dom';
import { g, setGlyph, sideGlyph } from './glyphs';
import { HOLD } from './motion';
import { TargaView, type Claim, type Targa } from './Targa';
import { gridMetrics } from './zones';

/**
 * TurnBanner (docs/UI-DESIGN.md §0.4, §1 «Inizio turno», §7.2, §8.4): `.va-banner`, the turn announcement in the
 * Targa. Inverted paper plate with the seat's 4 px bar on its side (P1 left, P2 right, text mirrored):
 * «TOCCA A ■ P1» / «TOCCA A TE» / «TURNO DI ● CPU» / «TURNO DI ● BETA», kicker «ESTRAZIONE 03/14».
 * It holds ≤ 600 ms from the claim, then flies (visual FLIP) into the active seat's rectangle and takes
 * `.va-hidden` (ui-audit `settle()` waits for no visible `.va-banner`); `finish()` of the Targa (every Scheda mode
 * change, a mythic cinematic) closes it at once.
 * Long names (16 «W»): the title is fitted once per name and viewport from `--t-title-l` down to `--t-title-m`
 * (28 px at 720p); below that the seat code takes the title and the name moves to the kicker (§11.1.4).
 */

/** Who the turn is for, as this screen sees it. */
export type TurnActor =
  /** the local seat of an online match: «TOCCA A TE» */
  | 'you'
  /** a human playing at this screen (local 2P, or the human against the CPU): «TOCCA A ■ P1» */
  | 'local'
  /** the CPU or the remote opponent: «TURNO DI ● CPU» */
  | 'other';

export interface TurnInfo {
  /** seat whose turn it is */
  side: PlayerId;
  /** player display name (≤ 16) */
  name: string;
  actor: TurnActor;
  /** 1-based draw number (gs.drawIndex + 1) */
  draw: number;
  /** draws in the match (14) */
  total: number;
}

export interface BannerOptions {
  /** destination of the FLIP: the active seat's rectangle (`masthead.rectOf('seat0' | 'seat1')`) */
  collapseTo?: () => DOMRect;
  /** the banner has left the screen (FLIP over, finished or dropped): e.g. pulse the current draft tick */
  onLeft?: () => void;
}

/** Fit of the title for one name at one viewport. */
interface Fit {
  /** px font size below the token, `null` = the token (`--t-title-l`) */
  size: number | null;
  /** the name does not fit even at the floor: the seat code takes the title, the name goes to the kicker */
  nameInKicker: boolean;
}

const pad2 = (n: number): string => String(Math.max(0, Math.round(n))).padStart(2, '0');
const clamp = (lo: number, v: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export class TurnBanner {
  /** `.va-banner` root (a measured panel, sibling under #hud) */
  readonly el: HTMLDivElement;
  private readonly view: TargaView;
  private readonly glyph: HTMLElement;
  private readonly setLead: (v: string) => void;
  private readonly setWho: (v: string) => void;
  private readonly glyphGone: (on: boolean) => void;
  private readonly sideAttr: (v: string | number | null) => void;
  private readonly measuring: (on: boolean) => void;
  private readonly fits = new Map<string, Fit>();
  private current: Claim | null = null;

  constructor(
    host: HTMLElement,
    private readonly targa: Targa,
  ) {
    const lead = h('span', { class: 'va-banner__lead' }, 'TOCCA A');
    this.glyph = g('p1');
    const who = h('span', { class: 'va-banner__who' }, 'P1');
    this.view = new TargaView(['va-banner', 'va-paper'], { dataset: { side: 0 } }, [lead, ' ', this.glyph, ' ', who]);
    this.el = this.view.el;
    this.setLead = text(lead);
    this.setWho = text(who);
    this.glyphGone = flag(this.glyph, 'va-gone');
    this.sideAttr = attr(this.el, 'data-side');
    this.measuring = flag(this.view.titleEl, 'is-measure');
    host.appendChild(this.el);
  }

  /**
   * Announce the turn. Resolves when the hold is over (≤ 600 ms after the call) or at once when the Targa finishes
   * it or a higher occupant has the band: the standard reveal line enters then (§7.2). Not a contract duration:
   * `turn()` is not awaited by the director.
   */
  show(t: TurnInfo, o: BannerOptions = {}): Promise<void> {
    const name = t.name.trim() || PLAYER_NAMES[t.side];
    const lead = t.actor === 'other' ? 'TURNO DI' : 'TOCCA A';
    const you = t.actor === 'you';
    const kicker = `ESTRAZIONE ${pad2(t.draw)}/${pad2(t.total)}`;

    this.sideAttr(t.side);
    setGlyph(this.glyph, sideGlyph(t.side));
    this.glyphGone(you);
    this.setLead(lead);
    this.setWho(you ? 'TE' : name);
    this.view.kicker(kicker, true);

    const fit = you ? { size: null, nameInKicker: false } : this.fit(t, name);
    setVar(this.view.titleEl, '--fit', fit.size === null ? null : `${fit.size}px`);
    if (fit.nameInKicker) {
      this.setWho(PLAYER_NAMES[t.side]);
      this.view.kicker(`${kicker} · ${name.toUpperCase()}`);
    }

    const who = you ? 'TE' : name.toUpperCase();
    this.current = this.targa.claim('banner', this.el, {
      hold: HOLD.turn,
      collapseTo: o.collapseTo,
      onLeft: o.onLeft,
      rail: `${lead} ${who}`,
      side: you ? undefined : t.side,
    });
    return this.current.held;
  }

  /** The banner is in the Targa now (holding or flying to the seat). */
  get active(): boolean {
    return this.targa.holds(this.el);
  }

  /** Close it at once (no animation) if it is the occupant. */
  finish(): void {
    if (this.active) this.targa.finish();
  }

  /** Resolves when the current banner has left the screen (at once when none). */
  get left(): Promise<void> {
    return this.current ? this.current.left : Promise.resolve();
  }

  /**
   * Fit «TOCCA A ■ NAME» in the widest Targa (span-8 minus padding and the seat bar): one layout read per name and
   * viewport (cached). Width scales linearly with the font size (tracking and glyph are in em), so a single
   * measure at the current size gives the size that fits.
   */
  private fit(t: TurnInfo, name: string): Fit {
    if (typeof innerWidth === 'undefined') return { size: null, nameInKicker: false };
    const key = `${t.actor}|${t.side}|${name}|${innerWidth}x${innerHeight}`;
    const hit = this.fits.get(key);
    if (hit) return hit;
    const title = this.view.titleEl;
    setVar(title, '--fit', null);
    // the natural width: `max-inline-size: 100%` would cap the read at the room we are testing against
    this.measuring(true);
    const width = title.offsetWidth;
    const fontPx = Number.parseFloat(getComputedStyle(title).fontSize);
    this.measuring(false);
    let out: Fit = { size: null, nameInKicker: false };
    if (width > 0 && fontPx > 0) {
      const m = gridMetrics();
      const u = m.u;
      const full = clamp(40, 4 + 5 * u, 76); // --t-title-l
      const floor = clamp(28, 2 + 3.6111 * u, 54); // --t-title-m: «fit to 28 px» at 720p
      // padding-inline 3·bl ×2, the 1 px rule on one side + the seat bar (--bl, 4 px at 720p) on the other
      const avail = Math.min(m.span8, innerWidth - 2 * m.edge) - 7 * m.bl - 1;
      const perPx = width / fontPx;
      if (perPx * full > avail) {
        const size = Math.floor((avail / perPx) * 10) / 10;
        out = size >= floor ? { size, nameInKicker: false } : { size: null, nameInKicker: true };
      }
    }
    if (this.fits.size > 16) this.fits.clear();
    this.fits.set(key, out);
    return out;
  }
}
