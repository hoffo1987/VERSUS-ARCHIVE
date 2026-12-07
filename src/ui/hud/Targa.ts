import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import { flag, h, setText, setVar, show } from './dom';
import { playerGlyph } from './glyphs';
import { MotionScope, flipTo, isCalm } from './motion';

export interface SlateOptions {
  eyebrow: string;
  title: string;
  body?: string;
  accent?: string;
  level?: 'l1' | 'l2' | 'l3';
  holdMs?: number;
}

/**
 * Exclusive top-band editorial Targa coordinator owning three direct siblings of `.va-hud`:
 * 1. `.va-banner` — brief Turn Banner that FLIP-morphs cleanly into the active Masthead seat
 * 2. `.va-plate`  — editorial Slates (Final Swap, Showdown, Round header, Sudden Death)
 * 3. `.va-mythic` — cinema-mode Mythic entrance typography (masks Masthead + Scheda)
 * Only ONE occupant may be visible at any time.
 */
export class Targa {
  readonly bannerEl: HTMLDivElement;
  readonly plateEl: HTMLDivElement;
  readonly mythicEl: HTMLDivElement;

  private readonly bannerGlyph: HTMLSpanElement;
  private readonly bannerEyebrow: HTMLSpanElement;
  private readonly bannerTitle: HTMLSpanElement;

  private readonly plateEyebrow: HTMLDivElement;
  private readonly plateTitle: HTMLDivElement;
  private readonly plateBody: HTMLDivElement;
  private readonly plateBar: HTMLDivElement;

  private readonly mythicEyebrow: HTMLDivElement;
  private readonly mythicRuleTop: HTMLDivElement;
  private readonly mythicTitle: HTMLDivElement;
  private readonly mythicRuleBot: HTMLDivElement;
  private readonly mythicSub: HTMLDivElement;

  private scope = new MotionScope();

  constructor(private readonly hudRoot: HTMLElement) {
    /* 1. Turn Banner */
    this.bannerGlyph = h('span', 'va-banner__glyph');
    this.bannerEyebrow = h('span', 'va-banner__sub');
    this.bannerTitle = h('span', 'va-banner__title');
    this.bannerEl = h(
      'div',
      'va-banner va-hidden',
      { 'aria-hidden': 'true' },
      this.bannerGlyph,
      this.bannerTitle,
      this.bannerEyebrow,
    );
    this.bannerEl.inert = true;

    /* 2. Editorial Slate Plate */
    this.plateEyebrow = h('div', 'va-plate__eye');
    this.plateTitle = h('div', 'va-plate__title');
    this.plateBody = h('div', 'va-plate__body');
    this.plateBar = h('div', 'va-plate__bar');
    this.plateEl = h(
      'div',
      'va-plate va-hidden',
      { 'aria-hidden': 'true' },
      this.plateEyebrow,
      this.plateTitle,
      this.plateBody,
      this.plateBar,
    );
    this.plateEl.inert = true;

    /* 3. Mythic Cinema Title */
    this.mythicRuleTop = h('div', 'va-mythic__rule');
    this.mythicEyebrow = h('div', 'va-mythic__eye', { text: 'ARCHIVIO · ENTRATA MITICA' });
    this.mythicTitle = h('div', 'va-mythic__title');
    this.mythicSub = h('div', 'va-mythic__sub');
    this.mythicRuleBot = h('div', 'va-mythic__rule');
    this.mythicEl = h(
      'div',
      'va-mythic va-hidden',
      { 'aria-hidden': 'true' },
      this.mythicEyebrow,
      this.mythicRuleTop,
      this.mythicTitle,
      this.mythicRuleBot,
      this.mythicSub,
    );
    this.mythicEl.inert = true;
  }

  clear(): void {
    this.scope.clear();
    show(this.bannerEl, false);
    show(this.plateEl, false);
    show(this.mythicEl, false);
    delete this.hudRoot.dataset.cinema;
  }

  hideSlate(): void {
    show(this.plateEl, false);
  }

  /**
   * Show a crisp inverted Turn Banner (<= 500ms), then FLIP-collapse smoothly into the active seat badge.
   */
  async showTurnBanner(
    p: PlayerId,
    drawIndex: number,
    playerName: string,
    isMe: boolean,
    targetSeat: HTMLElement,
  ): Promise<void> {
    this.scope.clear();
    show(this.plateEl, false);
    show(this.mythicEl, false);
    delete this.hudRoot.dataset.cinema;

    setVar(this.bannerEl, '--pc', PLAYER_COLORS[p]);
    flag(this.bannerEl, 'is-p1', p === 0);
    flag(this.bannerEl, 'is-p2', p === 1);
    this.bannerGlyph.replaceChildren(playerGlyph(p));
    setText(this.bannerTitle, isMe ? 'TOCCA A TE' : `TURNO DI ${playerName.toUpperCase()}`);
    setText(this.bannerEyebrow, `${String(drawIndex + 1).padStart(2, '0')} / 14`);

    show(this.bannerEl, true);
    if (!isCalm() && this.bannerEl.animate) {
      this.scope.trackAnim(
        this.bannerEl.animate(
          [
            { opacity: 0, transform: 'translate(-50%, -8px) scale(0.96)' },
            { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
          ],
          { duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
    }

    await this.scope.wait(480);
    if (this.bannerEl.classList.contains('va-hidden')) return;
    await flipTo(this.bannerEl, targetSeat, { duration: 220, scope: this.scope });
    show(this.bannerEl, false);
  }

  /**
   * Show an architectural Slate in the top band (never obscures pedestal or duel stage).
   */
  async showSlate(opts: SlateOptions): Promise<void> {
    this.scope.clear();
    show(this.bannerEl, false);
    show(this.mythicEl, false);
    delete this.hudRoot.dataset.cinema;

    setText(this.plateEyebrow, opts.eyebrow);
    setText(this.plateTitle, opts.title);
    setText(this.plateBody, opts.body ?? '');
    flag(this.plateBody, 'va-hidden', !opts.body);
    setVar(this.plateEl, '--sc', opts.accent ?? '#A68B5B');
    this.plateEl.dataset.level = opts.level ?? 'l2';

    show(this.plateEl, true);
    if (!isCalm() && this.plateEl.animate) {
      this.scope.trackAnim(
        this.plateEl.animate(
          [
            { opacity: 0, transform: 'translate(-50%, -10px)' },
            { opacity: 1, transform: 'translate(-50%, 0)' },
          ],
          { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
      this.scope.trackAnim(
        this.plateBar.animate(
          [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
          { duration: opts.holdMs ?? 800, easing: 'cubic-bezier(0.25, 0.9, 0.3, 1)' },
        ),
      );
    }

    if (opts.holdMs && opts.holdMs > 0) {
      await this.scope.wait(opts.holdMs);
    }
  }

  /**
   * Mythic entrance Cinema Title: masks surrounding chrome so typography & 3D stage share the entire vault.
   */
  showMythic(card: { title: string; subtitle: string } | null): void {
    if (!card) {
      show(this.mythicEl, false);
      delete this.hudRoot.dataset.cinema;
      return;
    }
    this.scope.clear();
    show(this.bannerEl, false);
    show(this.plateEl, false);
    this.hudRoot.dataset.cinema = '1';

    setText(this.mythicTitle, card.title);
    setText(this.mythicSub, card.subtitle);
    show(this.mythicEl, true);

    if (!isCalm()) {
      this.scope.trackAnim(
        this.mythicRuleTop.animate(
          [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
          { duration: 420, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
      this.scope.trackAnim(
        this.mythicRuleBot.animate(
          [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }],
          { duration: 420, delay: 80, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
        ),
      );
      this.scope.trackAnim(
        this.mythicTitle.animate(
          [
            { opacity: 0, letterSpacing: '0.14em', transform: 'translateY(8px)' },
            { opacity: 1, letterSpacing: '-0.02em', transform: 'translateY(0)' },
          ],
          { duration: 460, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
    }
  }
}
