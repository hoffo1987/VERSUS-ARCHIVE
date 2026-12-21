import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { MythicCard } from '../../vfx/EntranceDirector';
import { letterboxTitle } from './letterboxTitle';
import { flag, h, setText, setVar } from './dom';
import { icon, playerGlyph, type IconName } from './glyphs';
import { MotionScope, dismiss, flipTo, isCalm, present } from './motion';

export interface SlateOptions {
  title: string;
  /** one supporting line */
  body?: string;
  icon?: IconName;
  accent?: string;
  /** l1 = phase intro (bigger), l2 = round banner */
  level?: 'l1' | 'l2';
  holdMs?: number;
  /** a catalogue numeral set large and hollow behind the text («01»…«07») */
  num?: string;
}

/**
 * Top-band plaques under the masthead, one at a time:
 * 1. `.va-banner` — the turn banner: a solid player-colour block («Tocca a te») that flies into the active plate;
 * 2. `.va-plate`  — ivory slate: phase intros («Scambio finale», «Resa dei conti», «Spareggio») and the round banner
 *    (category icon, category word, «Round 1 di 7»);
 * 3. `.va-mythic` — the mythic title card: gold seal, the move's name large, who plays it.
 */
export class Targa {
  readonly bannerEl: HTMLDivElement;
  readonly plateEl: HTMLDivElement;
  readonly mythicEl: HTMLDivElement;

  private readonly bannerGlyph: HTMLSpanElement;
  private readonly bannerTitle: HTMLSpanElement;

  private readonly plateSeal: HTMLSpanElement;
  private readonly plateTitle: HTMLDivElement;
  private readonly plateBody: HTMLDivElement;
  private readonly plateBar: HTMLElement;

  private readonly mythicTitle: HTMLDivElement;
  private readonly mythicWho: HTMLSpanElement;
  private readonly mythicLine: HTMLSpanElement;
  private letterbox?: HTMLDivElement;

  private scope = new MotionScope();

  constructor(private readonly hudRoot: HTMLElement) {
    this.bannerGlyph = h('span', 'va-banner__glyph');
    this.bannerTitle = h('span', 'va-banner__title');
    this.bannerEl = h('div', 'va-banner va-hidden', { 'aria-hidden': 'true' }, this.bannerGlyph, this.bannerTitle);
    this.bannerEl.inert = true;

    this.plateSeal = h('span', 'va-plate__seal');
    this.plateTitle = h('div', 'va-plate__title');
    this.plateBody = h('div', 'va-plate__body');
    this.plateBar = h('i', 'va-plate__bar');
    this.plateEl = h(
      'div',
      'va-plate va-plaque va-hidden',
      { 'aria-hidden': 'true' },
      this.plateSeal,
      h('div', 'va-plate__text', null, this.plateTitle, this.plateBody),
      this.plateBar,
    );
    this.plateEl.inert = true;

    this.mythicTitle = h('div', 'va-mythic__title');
    this.mythicWho = h('span', 'va-mythic__who');
    this.mythicLine = h('span', 'va-mythic__line');
    this.mythicEl = h(
      'div',
      'va-mythic va-plaque va-plaque--rule va-hidden',
      { 'aria-hidden': 'true' },
      h('span', 'va-mythic__seal', null, icon('star')),
      h('div', 'va-mythic__text', null, this.mythicTitle, h('div', 'va-mythic__sub', null, this.mythicWho, this.mythicLine)),
    );
    this.mythicEl.inert = true;
  }

  private clearLetterbox(): void {
    this.letterbox?.remove();
    this.letterbox = undefined;
  }

  private clearMythic(immediate = true): void {
    this.clearLetterbox();
    delete this.hudRoot.dataset.cinema;
    void dismiss(this.mythicEl, 'fade-lift', { immediate, duration: 200 });
  }

  clear(): void {
    this.scope.clear();
    void dismiss(this.bannerEl, 'pop', { immediate: true });
    void dismiss(this.plateEl, 'curtain-center', { immediate: true });
    this.clearMythic();
  }

  hideSlate(immediate = false): void {
    void dismiss(this.plateEl, 'curtain-center', { immediate, duration: 170 });
  }

  /** The turn banner: a solid colour block for ~0.45 s, then it flies into the active plate of the masthead. */
  async showTurnBanner(p: PlayerId, _drawIndex: number, playerName: string, isMe: boolean, targetSeat: HTMLElement): Promise<void> {
    this.scope.clear();
    void dismiss(this.plateEl, 'curtain-center', { immediate: true });
    this.clearMythic();

    setVar(this.bannerEl, '--pc', PLAYER_COLORS[p]);
    flag(this.bannerEl, 'is-p1', p === 0);
    flag(this.bannerEl, 'is-p2', p === 1);
    this.bannerGlyph.replaceChildren(playerGlyph(p));
    setText(this.bannerTitle, isMe ? 'Tocca a te' : `Tocca a ${playerName}`);

    present(this.bannerEl, 'pop', { duration: 300, force: true, scope: this.scope });
    await this.scope.wait(480);
    if (this.bannerEl.classList.contains('va-hidden')) return;
    await flipTo(this.bannerEl, targetSeat, { duration: 260, scope: this.scope });
    void dismiss(this.bannerEl, 'pop', { immediate: true });
  }

  /** An ivory slate under the masthead (phase intro or round banner). */
  async showSlate(opts: SlateOptions): Promise<void> {
    this.scope.clear();
    void dismiss(this.bannerEl, 'pop', { immediate: true });
    this.clearMythic();

    this.plateEl.dataset.level = opts.level ?? 'l2';
    if (opts.num) this.plateEl.dataset.num = opts.num;
    else delete this.plateEl.dataset.num;
    setVar(this.plateEl, '--sc', opts.accent ?? '#A68B5B');
    this.plateSeal.replaceChildren(...(opts.icon ? [icon(opts.icon)] : []));
    flag(this.plateSeal, 'va-hidden', !opts.icon);
    setText(this.plateTitle, opts.title);
    setText(this.plateBody, opts.body ?? '');
    flag(this.plateBody, 'va-hidden', !opts.body);

    present(this.plateEl, 'curtain-center', { duration: 340, force: true, scope: this.scope });
    if (!isCalm()) {
      if (opts.icon && this.plateSeal.animate) {
        this.scope.trackAnim(
          this.plateSeal.animate(
            [
              { transform: 'scale(0.4) rotate(-30deg)', opacity: 0 },
              { transform: 'scale(1) rotate(0)', opacity: 1 },
            ],
            { duration: 420, delay: 60, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.12)', fill: 'backwards' },
          ),
        );
      }
      if (this.plateBar.animate) {
        this.scope.trackAnim(
          this.plateBar.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], {
            duration: Math.max(300, opts.holdMs ?? 800),
            easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }),
        );
      }
    }
    if (opts.holdMs && opts.holdMs > 0) await this.scope.wait(opts.holdMs);
  }

  /** Mythic title card (cinema mode: the rest of the chrome steps back). */
  showMythic(card: MythicCard | null): void {
    if (!card) {
      this.clearMythic(false);
      return;
    }
    this.clearLetterbox();
    this.scope.clear();
    void dismiss(this.bannerEl, 'pop', { immediate: true });
    void dismiss(this.plateEl, 'curtain-center', { immediate: true });
    this.hudRoot.dataset.cinema = '1';
    // a cutscene is starting: the chrome steps back now, the card lands on the cutscene's title beat
    if (card.pending || card.titleLayout === 'letterbox') {
      void dismiss(this.mythicEl, 'fade-lift', { immediate: true });
      if (!card.pending) this.letterbox = this.hudRoot.appendChild(letterboxTitle(card));
      return;
    }

    setText(this.mythicTitle, card.title);
    const cut = card.subtitle.indexOf(' — ');
    setText(this.mythicWho, cut >= 0 ? card.subtitle.slice(0, cut) : card.subtitle);
    setText(this.mythicLine, cut >= 0 ? card.subtitle.slice(cut + 3) : '');
    flag(this.mythicLine, 'va-hidden', cut < 0);
    present(this.mythicEl, 'dock-up', { duration: 420, force: true, scope: this.scope });

    if (!isCalm()) {
      const seal = this.mythicEl.querySelector<HTMLElement>('.va-mythic__seal');
      if (seal?.animate) {
        this.scope.trackAnim(
          seal.animate(
            [
              { transform: 'scale(0.2) rotate(-120deg)', opacity: 0 },
              { transform: 'scale(1.15) rotate(8deg)', opacity: 1, offset: 0.7 },
              { transform: 'scale(1) rotate(0)', opacity: 1 },
            ],
            { duration: 560, delay: 120, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
          ),
        );
      }
      this.scope.trackAnim(
        this.mythicTitle.animate(
          [
            { opacity: 0, letterSpacing: '0.12em' },
            { opacity: 1, letterSpacing: '-0.01em' },
          ],
          { duration: 520, delay: 80, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
        ),
      );
    }
  }
}
