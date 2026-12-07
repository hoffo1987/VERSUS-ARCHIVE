import type { ModifierDef } from '../../game/types';
import { flag, h, setText, setVar, show } from './dom';
import { MotionScope, flipTo, isCalm } from './motion';

type SheetKind = 'none' | 'modifier' | 'pause' | 'notice';

/**
 * Unified Modal/Sheet container (`.va-modal > .va-card`) handling:
 * 1. `modifier` — upper Targa band announcement, no dark backdrop scrim, drains & FLIPs into MOD chip
 * 2. `pause`    — bottom band over light scrim (`α=0.38`) with capture-phase keyboard blocker + focus trap
 * 3. `notice`   — bottom blocking card (online disconnect / room closed) with capture-phase guard + focus trap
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
  private modClick: ((e: MouseEvent) => void) | null = null;
  private modKey: ((e: KeyboardEvent) => void) | null = null;

  constructor(
    private readonly hudRoot: HTMLElement,
    private readonly onClickSfx: () => void,
  ) {
    this.eyeEl = h('div', 'va-card__eye');
    this.titleEl = h('div', 'va-card__title');
    this.bodyEl = h('div', 'va-card__body');
    this.noteEl = h('div', 'va-card__note va-hidden');
    this.progressBar = h('div', 'va-card__drain');

    this.yesBtn = h('button', 'va-btn va-btn--danger', { type: 'button', 'data-yes': '', text: 'Abbandona' });
    this.noBtn = h(
      'button',
      'va-btn va-btn--primary',
      { type: 'button', 'data-no': '' },
      h('span', '', { text: 'Continua' }),
      h('kbd', '', { text: 'ESC' }),
    );
    this.okBtn = h('button', 'va-btn va-btn--primary', { type: 'button', 'data-ok': '', text: 'Ok' });
    this.actionsEl = h('div', 'va-card__actions', null, this.noBtn, this.yesBtn, this.okBtn);

    this.card = h(
      'div',
      'va-card',
      { 'data-interactive': '', role: 'dialog', 'aria-modal': 'true' },
      this.eyeEl,
      this.titleEl,
      this.bodyEl,
      this.noteEl,
      this.actionsEl,
      this.progressBar,
    );

    this.el = h('div', 'va-modal va-hidden', { 'aria-hidden': 'true' }, this.card);
    this.el.inert = true;

    this.yesBtn.addEventListener('click', () => {
      if (this.kind !== 'pause') return;
      this.onClickSfx();
      this.resolveQuit(true);
    });
    this.noBtn.addEventListener('click', () => {
      if (this.kind !== 'pause') return;
      this.onClickSfx();
      this.resolveQuit(false);
    });
    this.okBtn.addEventListener('click', () => {
      if (this.kind !== 'notice') return;
      this.onClickSfx();
      const cb = this.noticeDone;
      this.closeAll();
      cb?.();
    });
  }

  get isBlocking(): boolean {
    return this.kind === 'pause' || this.kind === 'notice';
  }

  /** Capture-phase blocker preventing 1–7 / R / P / S / Space leaks behind Pause/Notice dialogs. */
  private installGuard(onEscape?: () => void): void {
    this.removeGuard();
    this.keyGuard = (e: KeyboardEvent) => {
      if (!this.isBlocking) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onEscape?.();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = [...this.actionsEl.querySelectorAll<HTMLButtonElement>('button:not(.va-hidden):not(:disabled)')];
        if (!focusables.length) return;
        const idx = focusables.indexOf(document.activeElement as HTMLButtonElement);
        e.preventDefault();
        e.stopPropagation();
        const next = e.shiftKey
          ? focusables[(idx <= 0 ? focusables.length : idx) - 1]!
          : focusables[(idx + 1) % focusables.length]!;
        next.focus();
        return;
      }
      // Allow Enter/Space ONLY on focused dialog buttons; stop everything else from leaking to MatchDirector
      const targetBtn = (e.target as HTMLElement | null)?.closest('button');
      if (targetBtn && this.card.contains(targetBtn) && (e.key === 'Enter' || e.key === ' ')) {
        return;
      }
      e.stopPropagation();
      if (e.key === ' ') e.preventDefault();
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
    this.closeAll();
    done(yes);
  }

  settleQuit(): void {
    this.resolveQuit(false);
  }

  closeAll(): void {
    this.scope.clear();
    this.removeGuard();
    this.modFinish = null;
    this.noticeDone = null;
    this.kind = 'none';
    delete this.el.dataset.sheet;
    delete this.hudRoot.dataset.modal;
    show(this.el, false);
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

    setText(this.eyeEl, `REGOLA DEL TAVOLO · ARCHIVIO #${seed.toString(16).toUpperCase()}`);
    setText(this.titleEl, def.label);
    setText(this.bodyEl, def.blurb);
    setText(this.noteEl, 'Clic o Spazio per aprire il draft');
    flag(this.noteEl, 'va-hidden', false);
    flag(this.actionsEl, 'va-hidden', true);
    flag(this.progressBar, 'va-hidden', false);
    show(this.el, true);

    if (!isCalm() && this.card.animate) {
      this.scope.trackAnim(
        this.card.animate(
          [
            { opacity: 0, transform: 'translateY(-10px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
      this.scope.trackAnim(
        this.progressBar.animate(
          [{ transform: 'scaleX(1)' }, { transform: 'scaleX(0)' }],
          { duration: 2800, easing: 'linear' },
        ),
      );
    }

    return new Promise((resolve) => {
      let finished = false;
      const finish = async () => {
        if (finished) return;
        finished = true;
        this.modFinish = null;
        this.removeGuard();
        // If pause dialog took over meanwhile, leave it untouched
        if (this.kind === 'modifier') {
          await flipTo(this.card, targetChip, { duration: 220, scope: this.scope });
          if (this.kind === 'modifier') this.closeAll();
        }
        resolve();
      };
      this.modFinish = () => void finish();
      this.modClick = () => void finish();
      this.modKey = (e: KeyboardEvent) => {
        if (this.kind !== 'modifier') return;
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          void finish();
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

    show(this.el, true);
    if (!isCalm() && this.card.animate) {
      this.scope.trackAnim(
        this.card.animate(
          [
            { opacity: 0, transform: 'translateY(12px)' },
            { opacity: 1, transform: 'translateY(0)' },
          ],
          { duration: 180, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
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
    show(this.el, true);
    this.installGuard();
    requestAnimationFrame(() => {
      if (this.kind === 'notice') this.okBtn.focus({ preventScroll: true });
    });
  }
}
