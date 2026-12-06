import { setVar } from './dom';
import { TargaView, type Claim, type Targa } from './Targa';

/**
 * MythicTitle (docs/UI-DESIGN.md §1 «Reveal mythic», «Galleria · entrata in riproduzione», §7.2): `.va-mythic`,
 * the reduced Targa of cinema mode (priority 4: it finishes the turn banner). Kicker «MYTHIC · OVR 86 · SATORU
 * GOJO» in kintsugi gold + the sequence title in `--t-title-m`; the cinematic's subtitle is accessible-only
 * (cinema coverage ≤ 6%). The Masthead is hidden in cinema, so it sits from `--edge`. It enters with
 * `--dur-stage` and leaves with `--dur-state` (fade; opacity only under CALM).
 * In the gallery it is centred in the space right of the gallery panel (`setOffsetLeft`).
 */

export interface MythicCard {
  /** character name (uppercased in the kicker) */
  name: string;
  /** OVERALL («OVR 86») */
  overall: number;
  /** sequence title (EntranceDirector `onTitle` card) */
  title: string;
  /** sequence subtitle: screen readers only */
  subtitle?: string;
}

export class MythicTitle {
  /** `.va-mythic` root (a measured panel, sibling under #hud) */
  readonly el: HTMLDivElement;
  private readonly view: TargaView;
  private claimRef: Claim | null = null;

  constructor(
    host: HTMLElement,
    private readonly targa: Targa,
  ) {
    this.view = new TargaView(['va-mythic', 'va-plate-bg'], { dataset: { targaSize: 'm' } });
    this.el = this.view.el;
    host.appendChild(this.el);
  }

  /** `mythicTitle(card)`: take the Targa (finishes the turn banner) until `hide()`. */
  show(c: MythicCard): void {
    const kicker = `MYTHIC · OVR ${Math.round(c.overall)} · ${c.name.toUpperCase()}`;
    this.view.set({ kicker, title: c.title, sr: c.subtitle ?? '' });
    this.claimRef = this.targa.claim('mythic', this.el, { rail: c.title });
  }

  /** `mythicTitle(null)`: leave (fade, `--dur-state`). Resolves when it has left (at once when not showing). */
  hide(): Promise<void> {
    const c = this.claimRef;
    this.claimRef = null;
    return c ? c() : Promise.resolve();
  }

  /**
   * Gallery: centre the title in the space right of `px` (the gallery panel's right edge, px from the viewport's
   * left); `null` = centred on the screen again.
   */
  setOffsetLeft(px: number | null): void {
    setVar(this.el, '--targa-x0', px === null || !(px > 0) ? null : `${Math.round(px)}px`);
  }

  /** The title is in the Targa now. */
  get active(): boolean {
    return this.targa.holds(this.el);
  }
}
