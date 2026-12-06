import { HOLD, delayed } from './motion';
import { TargaView, type Claim, type Targa, type TargaClaimOpts } from './Targa';

/**
 * Slate (docs/UI-DESIGN.md §1 «Final swap», «Showdown · targa round», «Sudden death», §7.1–§7.2): `.va-plate`,
 * the graphite plate of the Targa for FINAL SWAP, SHOWDOWN, the round plate and SUDDEN DEATH. One node for all
 * four (one measured panel), its content swapped in place between occupants.
 *
 * Promise durations are the director's CONTRACT (§7.1) and run on the GSAP clock (they freeze with the pause):
 * `finalSwap` 1.2 s, `showdown` 1.3 s, `round` 0.45 s, `suddenDeath` 1.2 s. They resolve at once when the Targa
 * finishes the plate (`finish()`, a higher claim) or on `skip()`; a dropped claim or an L3 plate (text moved to
 * the rail) still keeps the contract time.
 * - FINAL SWAP and SHOWDOWN hold exactly their promise time, then leave (FINAL SWAP: FLIP into the rail label).
 * - The round plate and SUDDEN DEATH stay until `clear()` (`clearDuel`).
 */

/** FINAL SWAP description: the weaker team by total OVERALL swaps last (GameState.lastSwapper). Text kept verbatim. */
export const FINAL_SWAP_DESC = 'Scambia 2 lastre della tua squadra, oppure passa · l’ultima parola spetta alla squadra più debole';

/** Sudden-death score formula (L1 only; in the accessible text at every level). */
export const SUDDEN_DEATH_FORMULA = 'OVR + CAP/4 + aura';

/** One showdown round as the plate shows it. */
export interface RoundPlateInfo {
  /** 0-based round = slot index */
  index: number;
  /** category word («VELOCITÀ») */
  word: string;
  /** category description (categories.ts `blurb`), shown at L1 when it fits */
  desc: string;
  /** CAPITANO under OVERDRIVE: «· ×2» */
  x2: boolean;
  /** rounds in the showdown (default 7) */
  of?: number;
}

export interface SlateCollapse {
  /** destination of the exit FLIP (FINAL SWAP → the rail label); omitted = fade */
  collapseTo?: () => DOMRect;
  /** the plate has left the screen: e.g. write «SCAMBIO FINALE · ■ P1» on the rail now (§2: never both at once) */
  onLeft?: () => void;
}

interface Wait {
  done: () => void;
}

export class Slate {
  /** `.va-plate` root (a measured panel, sibling under #hud) */
  readonly el: HTMLDivElement;
  private readonly view: TargaView;
  private claimRef: Claim | null = null;
  /** the current plate leaves by itself (FINAL SWAP, SHOWDOWN) */
  private timed = false;
  private readonly waits = new Set<Wait>();

  constructor(
    host: HTMLElement,
    private readonly targa: Targa,
  ) {
    this.view = new TargaView(['va-plate', 'va-plate-bg']);
    this.el = this.view.el;
    host.appendChild(this.el);
  }

  /** `swapIntro`: «FINAL SWAP» for exactly 1.2 s, then FLIP into the rail label. Resolves at 1.2 s. */
  finalSwap(o: SlateCollapse = {}): Promise<void> {
    this.view.set({
      kicker: 'draft completato · finestra tattica',
      label: false,
      title: 'FINAL SWAP',
      desc: FINAL_SWAP_DESC,
      sr: `${FINAL_SWAP_DESC}.`,
    });
    return this.present({ hold: HOLD.swapIntro, ...o, rail: 'FINAL SWAP' }, HOLD.swapIntro, true);
  }

  /** `showdownIntro`: «SHOWDOWN», kicker «7 categorie · {maxPoints} punti in palio», 1.3 s. Resolves at 1.3 s. */
  showdown(maxPoints: number, o: SlateCollapse = {}): Promise<void> {
    this.view.set({
      kicker: `7 categorie · ${maxPoints} punti in palio`,
      label: false,
      title: 'SHOWDOWN',
      sr: '',
    });
    return this.present({ hold: HOLD.showdownIntro, ...o, rail: 'SHOWDOWN' }, HOLD.showdownIntro, true);
  }

  /**
   * `roundPlate`: L1 «ROUND 2/7» over «VELOCITÀ» (+ description when it fits), L2 «ROUND 2/7 · VELOCITÀ»;
   * OVERDRIVE on CAPITANO appends «· ×2». Resolves after 0.45 s; the plate stays until `clear()`.
   */
  round(r: RoundPlateInfo): Promise<void> {
    const of = r.of ?? 7;
    const kicker = `ROUND ${r.index + 1}/${of}`;
    this.view.set({
      kicker,
      label: true,
      title: r.word,
      desc: r.desc,
      x2: r.x2,
      sr: `${r.desc}${r.x2 ? ' Vale 2 punti.' : ''}`,
    });
    return this.present({ rail: `${kicker} · ${r.word}${r.x2 ? ' · ×2' : ''}` }, HOLD.roundPlate, false);
  }

  /**
   * `suddenDeathIntro`: «SUDDEN DEATH · decidono i Capitani», formula «OVR + CAP/4 + aura» at L1 only (always in the
   * accessible text). Resolves after 1.2 s; the plate stays until `clear()`.
   */
  suddenDeath(): Promise<void> {
    this.view.set({
      kicker: 'decidono i Capitani',
      label: false,
      title: 'SUDDEN DEATH',
      desc: SUDDEN_DEATH_FORMULA,
      formula: true,
      tail: true,
      sr: `Punteggio dei Capitani: ${SUDDEN_DEATH_FORMULA}.`,
    });
    return this.present({ rail: 'SUDDEN DEATH · decidono i Capitani' }, HOLD.suddenDeathIntro, false);
  }

  /** `clearDuel`: the plate leaves (fade, `--dur-state`). Resolves when it has left (at once when not showing). */
  clear(): Promise<void> {
    const c = this.claimRef;
    this.claimRef = null;
    this.timed = false;
    return c ? c() : Promise.resolve();
  }

  /**
   * The director skipped: every pending promise resolves now; a timed plate (FINAL SWAP, SHOWDOWN) jumps to its
   * final state; the round plate and SUDDEN DEATH stay until `clear()`.
   */
  skip(): void {
    for (const w of [...this.waits]) w.done();
    if (this.timed && this.active) this.targa.finish();
  }

  /** The plate is in the Targa now. */
  get active(): boolean {
    return this.targa.holds(this.el);
  }

  private present(opts: TargaClaimOpts, wait: number, timed: boolean): Promise<void> {
    this.timed = timed;
    const c = this.targa.claim('plate', this.el, opts);
    this.claimRef = c;
    return new Promise<void>((resolve) => {
      let settled = false;
      let timer: ReturnType<typeof delayed> | null = null;
      const w: Wait = {
        done: () => {
          if (settled) return;
          settled = true;
          timer?.kill();
          this.waits.delete(w);
          resolve();
        },
      };
      this.waits.add(w);
      timer = delayed(wait, w.done);
      void c.forced.then(w.done);
    });
  }
}
