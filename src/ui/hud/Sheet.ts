import type { ModifierDef } from '../../game/types';
import { flag, h, setText, setVar } from './dom';
import { MotionScope, dismiss, flipTo, isCalm, present } from './motion';

type SheetKind = 'none' | 'modifier' | 'pause' | 'notice';

/**
 * Unified Modal Sheet (`.va-modal > .va-card`) owning three mutually exclusive overlays:
 * - `modifier`: non-blocking top announcement with center slit reveal that FLIP-collapses into `MOD`
 * - `pause`: bottom-anchored quit confirmation with smooth scrim + capture-phase keyboard guard
 * - `notice`: blocking online disconnect / room closure notice
 */
export class Sheet {
  readonly el: HTMLDivElement;
  private readonly card: HTMLDivElement;
  private readonly eyeEl: HTMLDivElement;
  private readonly titleEl: HTMLDivElement;
  private readonly bodyEl: HTMLDivElement;
  private readonly noteEl: HTMLDivElement;
  private readonly progressBar: HTMLDivElement;
  private readonly actionsEl: HTMLDivElement;
  private readonly yesBtn: HTMLButtonElement;
  private readonly noBtn: HTMLButtonElement;
  private readonly okBtn: HTMLButtonElement;

  private kind: SheetKind = 'none';
  private scope = new MotionScope();
  private quitDone: ((yes: boolean) => void) | null = null;
  private noticeDone: (() => void) | null = null;
  private modFinish: (() => void) | null = null;
  private keyGuard: ((e: KeyboardEvent) => void) | null = null;
  private modClick: (() => void) | null = null;
  private modKey: ((e: KeyboardEvent) => void) | null = null;

  constructor(
    private readonly hudRoot: HTMLElement,
    private readonly onClickSfx: () => void,
  ) {
    this.eyeEl = h('div', 'va-card__eye');
    this.titleEl = h('div', 'va-card__title');
    this.bodyEl = h('div', 'va-card__body');
    this.noteEl = h('div', 'va-card__note va-hidden');
    this.progressBar = h('div', 'va-card__bar va-hidden');

    this.noBtn = h(
      'button',
      'va-btn va-btn--primary',
      { type: 'button', 'data-no': '' },
      h('span', '', { text: 'Continua' }),
      h('kbd', '', { text: 'Esc' }),
    );
    this.yesBtn = h('button', 'va-btn va-btn--danger', { type: 'button', 'data-yes': '', text: 'Abbandona' });
    this.okBtn = h('button', 'va-btn va-btn--primary va-hidden', { type: 'button', 'data-ok': '', text: 'Ok' });

    this.noBtn.addEventListener('click', () => {
      this.onClickSfx();
      this.resolveQuit(false);
    });
    this.yesBtn.addEventListener('click', () => {
      this.onClickSfx();
      this.resolveQuit(true);
    });
    this.okBtn.addEventListener('click', () => {
      this.onClickSfx();
      const fn = this.noticeDone;
      this.closeAll(false);
      fn?.();
    });

    this.actionsEl = h('div', 'va-card__actions va-hidden', null, this.noBtn, this.yesBtn, this.okBtn);
    this.card = h(
      'div',
      'va-card',
      { role: 'dialog', 'aria-modal': 'false' },
      this.eyeEl,
      this.titleEl,
      this.bodyEl,
      this.noteEl,
      this.progressBar,
      this.actionsEl,
    );

    this.el = h('div', 'va-modal va-hidden', { 'aria-hidden': 'true', 'data-interactive': '' }, this.card);
    this.el.inert = true;

    this.el.addEventListener('click', (e) => {
      if (e.target === this.el && this.kind === 'pause') {
        this.onClickSfx();
        this.resolveQuit(false);
      }
    });
  }

  get isOpen(): boolean {
    return this.kind !== 'none';
  }

  get isBlocking(): boolean {
    return this.kind === 'pause' || this.kind === 'notice';
  }

  private installGuard(onEsc?: () => void): void {
    this.removeGuard();
    this.keyGuard = (e: KeyboardEvent) => {
      if (this.kind !== 'pause' && this.kind !== 'notice') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        onEsc?.();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = [...this.card.querySelectorAll<HTMLButtonElement>('button:not(.va-hidden):not(:disabled)')];
        if (focusables.length > 1) {
          const idx = focusables.indexOf(document.activeElement as HTMLButtonElement);
          e.preventDefault();
          const next = focusables[(idx + (e.shiftKey ? -1 : 1) + focusables.length) % focusables.length]!;
          next.focus({ preventScroll: true });
        }
        e.stopImmediatePropagation();
        return;
      }
      if (e.key === 'Enter' || e.key === ' ') {
        if (this.card.contains(e.target as Node)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('keydown', this.keyGuard, true);
  }

  private removeGuard(): void {
    if (this.keyGuard) {
      window.removeEventListener('keydown', this.keyGuard, true);
      this.keyGuard = null;
    }
    if (this.modClick) {
      this.el.removeEventListener('click', this.modClick);
      this.modClick = null;
    }
    if (this.modKey) {
      window.removeEventListener('keydown', this.modKey, true);
      this.modKey = null;
    }
  }

  private resolveQuit(yes: boolean): void {
    const done = this.quitDone;
    if (!done) return;
    this.quitDone = null;
    this.closeAll(!yes);
    done(yes);
  }

  settleQuit(): void {
    this.resolveQuit(false);
  }

  closeAll(animated = false): void {
    this.scope.clear();
    this.removeGuard();
    this.modFinish = null;
    this.noticeDone = null;
    this.kind = 'none';
    delete this.hudRoot.dataset.modal;
    if (animated && !isCalm() && !this.el.classList.contains('va-hidden')) {
      this.card.animate?.(
        [
          { opacity: 1, transform: 'translateY(0) scale(1)' },
          { opacity: 0, transform: 'translateY(12px) scale(0.985)' },
        ],
        { duration: 150, easing: 'cubic-bezier(0.5, 0, 0.75, 0.2)' },
      );
      void dismiss(this.el, 'fade', {
        duration: 160,
        onDone: () => {
          if (this.kind === 'none') delete this.el.dataset.sheet;
        },
      });
    } else {
      delete this.el.dataset.sheet;
      void dismiss(this.el, 'fade', { immediate: true });
    }
  }

  /** Match Modifier announcement: top Targa position, no dark backdrop, FLIPs into MOD chip. */
  showModifier(def: ModifierDef, seed: number, targetChip: HTMLElement): Promise<void> {
    this.settleQuit();
    this.scope.clear();
    this.removeGuard();
    this.kind = 'modifier';
    this.el.dataset.sheet = 'modifier';
    delete this.hudRoot.dataset.modal;
    this.card.setAttribute('aria-modal', 'false');
    setVar(this.card, '--cc', def.color);

    setText(this.eyeEl, `REGOLA DELLA PARTITA · ARCHIVIO #${String(seed % 10000).padStart(4, '0')}`);
    setText(this.titleEl, def.label);
    setText(this.bodyEl, def.blurb);
    setText(this.noteEl, 'Clic o Invio per proseguire');
    flag(this.noteEl, 'va-hidden', false);
    flag(this.progressBar, 'va-hidden', false);
    flag(this.actionsEl, 'va-hidden', true);

    present(this.el, 'fade', { duration: 180, force: true, scope: this.scope });
    if (!isCalm() && this.card.animate) {
      this.scope.trackAnim(
        this.card.animate(
          [
            { opacity: 0, transform: 'translateY(-10px) scaleX(0.94)', clipPath: 'inset(0 30% 0 30%)' },
            { opacity: 1, transform: 'translateY(0) scaleX(1)', clipPath: 'inset(0 0% 0 0%)' },
          ],
          { duration: 300, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
      this.scope.trackAnim(
        this.progressBar.animate([{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }], {
          duration: 2800,
          easing: 'linear',
        }),
      );
    }

    return new Promise((resolve) => {
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this.removeGuard();
        this.modFinish = null;
        if (this.kind !== 'modifier') {
          resolve();
          return;
        }
        void flipTo(this.card, targetChip, { duration: 240, scope: this.scope }).then(() => {
          if (this.kind === 'modifier') this.closeAll(false);
          resolve();
        });
      };
      this.modFinish = finish;
      this.modClick = () => finish();
      this.modKey = (e: KeyboardEvent) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          e.stopImmediatePropagation();
          finish();
        }
      };
      this.el.addEventListener('click', this.modClick);
      window.addEventListener('keydown', this.modKey, true);
      void this.scope.wait(2800).then(() => finish());
    });
  }

  confirmQuit(isOnline: boolean): Promise<boolean> {
    this.settleQuit();
    if (this.kind === 'modifier') this.modFinish?.();
    this.scope.clear();
    this.kind = 'pause';
    this.el.dataset.sheet = 'pause';
    this.hudRoot.dataset.modal = '1';
    this.card.setAttribute('aria-modal', 'true');
    setVar(this.card, '--cc', '#E83828');

    setText(this.eyeEl, isOnline ? 'PARTITA ONLINE IN PAUSA' : 'ARCHIVIO IN PAUSA');
    setText(this.titleEl, 'ABBANDONARE LA PARTITA?');
    setText(
      this.bodyEl,
      isOnline
        ? 'Per l’avversario il cronometro e la stanza restano attivi finché non confermi l’uscita.'
        : 'La partita corrente verrà chiusa e tornerai al menu principale.',
    );
    flag(this.noteEl, 'va-hidden', true);
    flag(this.progressBar, 'va-hidden', true);
    flag(this.actionsEl, 'va-hidden', false);
    flag(this.yesBtn, 'va-hidden', false);
    flag(this.noBtn, 'va-hidden', false);
    flag(this.okBtn, 'va-hidden', true);

    present(this.el, 'fade', { duration: 200, force: true, scope: this.scope });
    if (!isCalm() && this.card.animate) {
      this.scope.trackAnim(
        this.card.animate(
          [
            { opacity: 0, transform: 'translateY(18px) scale(0.985)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
          ],
          { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
    }

    requestAnimationFrame(() => {
      if (this.kind === 'pause') this.noBtn.focus({ preventScroll: true });
    });

    return new Promise((resolve) => {
      this.quitDone = resolve;
      this.installGuard(() => this.resolveQuit(false));
    });
  }

  notice(title: string, body: string, action: string, onAction: () => void): void {
    this.settleQuit();
    if (this.kind === 'modifier') this.modFinish?.();
    this.scope.clear();
    this.kind = 'notice';
    this.el.dataset.sheet = 'notice';
    this.hudRoot.dataset.modal = '1';
    this.card.setAttribute('aria-modal', 'true');
    setVar(this.card, '--cc', '#E83828');

    setText(this.eyeEl, 'AVVISO ONLINE');
    setText(this.titleEl, title);
    setText(this.bodyEl, body);
    flag(this.noteEl, 'va-hidden', true);
    flag(this.progressBar, 'va-hidden', true);
    flag(this.actionsEl, 'va-hidden', false);
    flag(this.yesBtn, 'va-hidden', true);
    flag(this.noBtn, 'va-hidden', true);
    flag(this.okBtn, 'va-hidden', false);
    setText(this.okBtn, action);

    this.noticeDone = onAction;
    present(this.el, 'fade', { duration: 200, force: true, scope: this.scope });
    if (!isCalm() && this.card.animate) {
      this.scope.trackAnim(
        this.card.animate(
          [
            { opacity: 0, transform: 'translateY(18px) scale(0.985)' },
            { opacity: 1, transform: 'translateY(0) scale(1)' },
          ],
          { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
    }
    this.installGuard();
    requestAnimationFrame(() => {
      if (this.kind === 'notice') this.okBtn.focus({ preventScroll: true });
    });
  }
}
