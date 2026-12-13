import { ROOM_CODE_LENGTH, NAME_MAX, isRoomCode, normalizeRoomCode } from '../net/protocol';
import { flag, h, setText } from './hud/dom';
import { icon } from './hud/glyphs';
import { flip } from './hud/motion';

export interface LobbyHandlers {
  create(name: string): void;
  join(code: string, name: string): void;
  /** leave the room being opened / joined, back to the lobby form */
  cancel(): void;
  /** close the lobby, back to the title menu */
  back(): void;
}

const noop = () => {};
const NAME_KEY = 'va.online.name';

/** Invite link for a room: opens the game with the code already in the join field. */
export function roomLink(code: string): string {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  return u.toString();
}

/**
 * Online lobby, in place of the title menu: one ivory plaque with three views (`form`, `busy`, `waiting`).
 * Waiting shows the room code huge, a copy key and one status line.
 */
export class OnlineLobby {
  handlers: LobbyHandlers = { create: noop, join: noop, cancel: noop, back: noop };
  readonly el: HTMLDivElement;
  private view: 'closed' | 'form' | 'busy' | 'waiting' = 'closed';
  private code = '';
  private busyText = '';
  private currentLink = '';

  /* ── Form View ── */
  private readonly formView: HTMLDivElement;
  private readonly nameInput: HTMLInputElement;
  private readonly codeInput: HTMLInputElement;
  private readonly createBtn: HTMLButtonElement;
  private readonly joinBtn: HTMLButtonElement;
  private readonly backBtn: HTMLButtonElement;
  private readonly errorEl: HTMLDivElement;

  /* ── Busy View ── */
  private readonly busyView: HTMLDivElement;
  private readonly busyLabel: HTMLSpanElement;
  private readonly busyCancelBtn: HTMLButtonElement;

  /* ── Waiting View ── */
  private readonly waitingView: HTMLDivElement;
  private readonly roomEl: HTMLDivElement;
  private readonly linkEl: HTMLDivElement;
  private readonly copyLinkBtn: HTMLButtonElement;
  private readonly copyCodeBtn: HTMLButtonElement;
  private readonly waitCancelBtn: HTMLButtonElement;

  constructor(
    private readonly title: HTMLElement,
    private readonly click: () => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'va-lobby va-plaque va-hidden';
    this.el.dataset.interactive = '';
    this.el.inert = true;
    this.el.setAttribute('aria-hidden', 'true');

    const head = (title: string, extra?: HTMLElement): HTMLDivElement =>
      h('div', 'va-lobby__head', null, h('h2', 'va-lobby__title', { text: title }), extra ?? null);

    /* Form view: name, create, join */
    this.backBtn = h('button', 'va-key va-key--ghost va-key--ink', { type: 'button', 'data-back': '' }, icon('back'), h('span', '', { text: 'Menu' }));
    this.nameInput = h('input', 'va-input', {
      type: 'text',
      'data-name': '',
      maxlength: NAME_MAX,
      autocomplete: 'nickname',
      spellcheck: 'false',
      placeholder: 'Il tuo nome',
      'aria-label': 'Il tuo nome',
    });
    this.createBtn = h(
      'button',
      'va-plaque-btn is-primary va-plaque-btn--flat',
      { type: 'button', 'data-create': '' },
      h('span', 'va-plaque-btn__seal', null, icon('globe')),
      h('span', 'va-plaque-btn__text', null, h('span', 'va-plaque-btn__title', { text: 'Crea una stanza' }), h('span', 'va-plaque-btn__sub', { text: 'Ricevi un codice da condividere' })),
      icon('chevron', 'va-ico va-plaque-btn__chev'),
    );
    this.codeInput = h('input', 'va-input va-input--code va-num', {
      type: 'text',
      'data-code': '',
      maxlength: ROOM_CODE_LENGTH,
      autocomplete: 'off',
      spellcheck: 'false',
      placeholder: 'Codice',
      'aria-label': 'Codice stanza',
    });
    this.joinBtn = h('button', 'va-key va-key--brass', { type: 'button', 'data-join': '', disabled: true, text: 'Entra' });
    this.errorEl = h('div', 'va-lobby__error va-hidden', { 'data-error': '', role: 'alert' });

    this.formView = h(
      'div',
      'va-lobby__view',
      null,
      head('Online con un amico', this.backBtn),
      this.nameInput,
      this.createBtn,
      h('div', 'va-lobby__or', { 'aria-hidden': 'true' }, h('span', '', { text: 'oppure' })),
      h('div', 'va-lobby__join', null, this.codeInput, this.joinBtn),
      this.errorEl,
    );

    const playerName = (): string => {
      const n = this.nameInput.value.trim().slice(0, NAME_MAX);
      this.saveName(n);
      return n || 'ARCHIVISTA';
    };
    const refreshCode = (): void => {
      const c = normalizeRoomCode(this.codeInput.value).slice(0, ROOM_CODE_LENGTH);
      if (this.codeInput.value !== c) this.codeInput.value = c;
      this.code = c;
      this.joinBtn.disabled = !isRoomCode(c);
    };
    this.codeInput.addEventListener('input', refreshCode);
    this.codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !this.joinBtn.disabled) this.joinBtn.click();
    });
    this.joinBtn.addEventListener('click', () => {
      this.click();
      this.handlers.join(this.code, playerName());
    });
    this.createBtn.addEventListener('click', () => {
      this.click();
      this.handlers.create(playerName());
    });
    this.backBtn.addEventListener('click', () => {
      this.click();
      this.handlers.back();
    });

    /* Busy view: one status line + cancel */
    this.busyLabel = h('span', 'va-lobby__status-text');
    this.busyCancelBtn = h('button', 'va-key', { type: 'button', 'data-cancel': '', text: 'Annulla' });
    this.busyCancelBtn.addEventListener('click', () => {
      this.click();
      this.handlers.cancel();
    });
    this.busyView = h(
      'div',
      'va-lobby__view',
      null,
      head('Connessione'),
      h('div', 'va-lobby__status', null, h('i', 'va-lobby__dot'), this.busyLabel),
      h('div', 'va-lobby__actions', null, this.busyCancelBtn),
    );

    /* Waiting view: the huge code, copy, one status line */
    this.roomEl = h('div', 'va-lobby__room va-num', { 'data-room': '' });
    this.linkEl = h('div', 'va-lobby__link va-sr', { 'data-link': '' });
    this.copyLinkBtn = h('button', 'va-key va-key--brass', { type: 'button', 'data-copy-link': '' }, icon('link'), h('span', '', { text: 'Copia link' }));
    this.copyCodeBtn = h('button', 'va-key va-key--icon', { type: 'button', 'data-copy-code': '', 'aria-label': 'Copia codice', title: 'Copia codice' }, icon('copy'));
    this.waitCancelBtn = h('button', 'va-key va-key--ghost va-key--ink', { type: 'button', 'data-cancel': '', text: 'Chiudi stanza' });

    const copyText = (what: () => string, btn: HTMLButtonElement): void => {
      this.click();
      const label = btn.querySelector('span');
      const orig = label?.textContent ?? '';
      const done = (ok: boolean): void => {
        flag(btn, 'is-done', ok);
        if (label) setText(label, ok ? 'Copiato' : 'Copia a mano');
        window.setTimeout(() => {
          flag(btn, 'is-done', false);
          if (label) setText(label, orig);
        }, 1400);
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(what()).then(() => done(true), () => done(false));
      else done(false);
    };
    this.copyLinkBtn.addEventListener('click', () => copyText(() => this.currentLink, this.copyLinkBtn));
    this.copyCodeBtn.addEventListener('click', () => copyText(() => this.code, this.copyCodeBtn));
    this.waitCancelBtn.addEventListener('click', () => {
      this.click();
      this.handlers.cancel();
    });

    this.waitingView = h(
      'div',
      'va-lobby__view',
      null,
      head('Stanza aperta'),
      h('div', 'va-lobby__code-row', null, this.roomEl, this.copyCodeBtn),
      this.linkEl,
      h('div', 'va-lobby__status', null, h('i', 'va-lobby__dot'), h('span', 'va-lobby__status-text', { text: 'In attesa dell’avversario…' })),
      h('div', 'va-lobby__actions', null, this.copyLinkBtn, this.waitCancelBtn),
    );

    // in place of the menu inside the title column
    const menu = title.querySelector('.va-title__menu');
    if (menu) menu.after(this.el);
    else title.appendChild(this.el);
  }

  get isOpen(): boolean {
    return this.view !== 'closed';
  }

  private savedName(): string {
    try {
      return localStorage.getItem(NAME_KEY) ?? '';
    } catch {
      return '';
    }
  }

  private saveName(name: string): void {
    try {
      localStorage.setItem(NAME_KEY, name);
    } catch {
      /* ignore */
    }
  }

  private setOpen(on: boolean): void {
    const wasOpen = !this.el.classList.contains('va-hidden');
    this.title.classList.toggle('va-title--lobby', on);
    this.el.inert = !on;
    this.el.setAttribute('aria-hidden', String(!on));
    flag(this.el, 'va-hidden', !on);
    if (on && !wasOpen && this.el.animate) {
      this.el.animate(
        [
          { opacity: 0, transform: 'translateY(18px) scale(0.97)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 360, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.06)' },
      );
    }
  }

  private switchView(nextView: HTMLElement): void {
    if (this.el.firstElementChild === nextView) return;
    if (this.el.childElementCount > 0) {
      flip(this.el, () => this.el.replaceChildren(nextView), { duration: 240, scale: true });
      nextView.animate?.(
        [
          { opacity: 0, transform: 'translateY(8px)' },
          { opacity: 1, transform: 'translateY(0)' },
        ],
        { duration: 220, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
      );
    } else {
      this.el.replaceChildren(nextView);
    }
  }

  /** The lobby form: name + create / join. `code` prefills the join field (invite link). */
  open(opts: { code?: string; error?: string } = {}): void {
    if (opts.code !== undefined) this.code = normalizeRoomCode(opts.code).slice(0, ROOM_CODE_LENGTH);
    this.view = 'form';
    this.nameInput.value = this.savedName();
    this.codeInput.value = this.code;
    this.joinBtn.disabled = !isRoomCode(this.code);
    setText(this.errorEl, opts.error ?? '');
    flag(this.errorEl, 'va-hidden', !opts.error);

    this.setOpen(true);
    this.switchView(this.formView);
    (this.code && this.nameInput.value ? this.joinBtn : this.nameInput).focus({ preventScroll: true });
  }

  /** Connecting / joining / resuming. */
  busy(text: string): void {
    if (this.view === 'busy' && this.busyText === text) return;
    this.busyText = text;
    this.view = 'busy';
    setText(this.busyLabel, text);
    this.setOpen(true);
    this.switchView(this.busyView);
  }

  /** The room is open: show strictly the room code in `[data-room]` and invite link until friend arrives. */
  waiting(code: string, link: string): void {
    if (this.view === 'waiting' && this.code === code) return;
    this.view = 'waiting';
    this.code = code;
    this.currentLink = link;
    setText(this.roomEl, code);
    setText(this.linkEl, link);
    this.setOpen(true);
    this.switchView(this.waitingView);
  }

  /** Back to the form with a message (bad code, full room, relay unreachable…). */
  error(text: string): void {
    this.open({ error: text });
  }

  close(): void {
    this.view = 'closed';
    this.setOpen(false);
    this.el.replaceChildren();
  }
}
