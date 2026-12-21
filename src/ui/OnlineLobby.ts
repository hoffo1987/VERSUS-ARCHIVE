import { ROOM_CODE_LENGTH, NAME_MAX, isRoomCode, normalizeRoomCode } from '../net/protocol';
import type { Peers, RoomMeta } from '../net/protocol';
import type { TableOptions } from '../net/tableProtocol';
import type { CharacterEntry } from '../data/roster';
import { MatchSetup, ruleOf, titleOf, type LocalMatch } from './hud/MatchSetup';
import type { TitleMenu } from './hud/TitleMenu';
import { flag, h, setText } from './hud/dom';
import { icon } from './hud/glyphs';
import { flip } from './hud/motion';
import { roomSeats } from './hud/RoomSeats';

export interface LobbyHandlers {
  create(name: string, options?: TableOptions): void;
  propose(options?: TableOptions): void;
  restart(options?: TableOptions): void;
  local(settings: LocalMatch): void;
  preview(hero: CharacterEntry | null): void;
  restore(): void;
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

/** One room form on the title table. The code selects the rules for every guest. */
export class OnlineLobby {
  handlers: LobbyHandlers = { propose: noop, restart: noop, local: noop, preview: noop, restore: noop, create: noop, join: noop, cancel: noop, back: noop };
  readonly el: HTMLDivElement;
  private view: 'closed' | 'form' | 'busy' | 'waiting' = 'closed';
  private returning = false;
  private proposalTimer?: number;
  private waitingChoice = '';
  private code = '';
  private busyText = '';
  private currentLink = '';

  /* ── Form View ── */
  private readonly formView: HTMLDivElement;
  private readonly setup: MatchSetup;
  private readonly seats = h('div', 'va-lobby__chairs');
  private readonly summary = h('div', 'va-setup__line');
  private readonly status = h('span', 'va-lobby__status-text', { role: 'status' });
  private readonly formTitle = h('h2', 'va-lobby__title');
  private readonly group = h('div', 'va-setup__line va-hidden', { 'data-group': '', role:'status' });
  private readonly invite = h('div', 'va-setup__line', { text: 'Inserisci il tuo nome. Le regole vengono caricate dalla stanza.' });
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
    private readonly title: TitleMenu,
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

    this.setup = new MatchSetup(title, click, hero => this.handlers.preview(hero), game => this.handlers.local(game), (label, detail) => {
      setText(this.createBtn.querySelector('.va-plaque-btn__title')!, label);
      setText(this.createBtn.querySelector('.va-plaque-btn__sub')!, detail);
      clearTimeout(this.proposalTimer);
      if (this.returning && this.view === 'form') {
        this.proposalTimer = window.setTimeout(() => {
          if (this.returning && this.view === 'form') this.handlers.propose(this.setup.config);
        },220);
      }
    });
    this.formView = h(
      'div', 'va-lobby__view',
      null, h('div', 'va-lobby__head', null, this.formTitle, this.backBtn),
      this.setup.el, this.invite, this.group, this.nameInput, this.createBtn,
      h('div', 'va-lobby__or', { 'aria-hidden': 'true' }, h('span', '', { text: 'Hai già un codice?' })),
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
      this.updateInvite();
    };
    this.codeInput.addEventListener('input', refreshCode);
    this.codeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !this.joinBtn.disabled) this.joinBtn.click();
    });
    this.nameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.isComposing) (this.joinBtn.disabled ? this.createBtn : this.joinBtn).click();
    });
    this.joinBtn.addEventListener('click', () => {
      this.click();
      this.handlers.join(this.code, playerName());
    });
    this.createBtn.addEventListener('click', () => {
      this.click();
      if (this.returning) this.handlers.restart(this.setup.config);
      else if (this.setup.local) this.setup.play();
      else this.handlers.create(playerName(), this.setup.config);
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
      head('Stanza aperta'), this.summary,
      h('div', 'va-lobby__code-row', null, this.roomEl, this.copyCodeBtn),
      this.linkEl,
      h('div', 'va-lobby__status', null, h('i', 'va-lobby__dot'), this.status), this.seats,
      h('div', 'va-lobby__actions', null, this.copyLinkBtn, this.waitCancelBtn),
    );

    title.el.appendChild(this.el);
  }

  private updateInvite(): void {
    const guest = !this.returning && !this.setup.local && isRoomCode(this.code);
    setText(this.formTitle, this.returning ? 'Stanza ' + this.code : this.setup.local ? 'In locale' : guest ? 'Entra nella stanza' : 'Online con amici');
    setText(this.backBtn.querySelector('span')!, this.returning ? 'Esci' : 'Menu');
    flag(this.group, 'va-hidden', !this.returning);
    for (const el of [this.setup.el, this.createBtn]) flag(el, 'va-hidden', guest);
    for (const el of [this.nameInput, this.formView.querySelector('.va-lobby__join')! as HTMLElement]) flag(el, 'va-hidden', this.setup.local || this.returning);
    flag(this.invite, 'va-hidden', !guest);
    flag(this.formView.querySelector('.va-lobby__or')!, 'va-hidden', this.setup.local || guest || this.returning);
    this.title.lockDrawers(guest);
  }

  handleKey(e: KeyboardEvent): void {
    if ((e.target as Element)?.closest?.('input,select,textarea,.va-settings,.va-audio')) return;
    const k = e.key.toLowerCase();
    if (this.view === 'form' && this.setup.navigate(k)) {
      e.preventDefault();
      return;
    }
    if (k === 'escape' && !e.repeat) this.escape();
  }

  escape(): void {
    if (this.returning) { (this.view === 'form' ? this.backBtn : this.waitCancelBtn).focus(); return; }
    if (this.view === 'form') {
      if (this.code) return this.open({ code: '' });
      this.handlers.back();
    } else if (this.view !== 'closed') this.handlers.cancel();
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
    if (on && this.view !== 'form') this.title.lockDrawers(true);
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
  open(opts: { code?: string; error?: string; local?: boolean; settings?: TableOptions } = {}): void {
    const reset = this.returning || this.view === 'closed' || !!opts.settings || this.setup.local !== !!opts.local;
    this.returning = false;
    this.createBtn.disabled = false;
    delete this.el.dataset.reselect;
    this.code = normalizeRoomCode(opts.code ?? (opts.error ? this.code : '')).slice(0, ROOM_CODE_LENGTH);
    this.view = 'form';
    if (reset) this.setup.open(!!opts.local, opts.settings);
    this.createBtn.querySelector('.va-plaque-btn__seal')!.replaceChildren(icon(opts.local ? 'play' : 'globe'));
    this.updateInvite();
    this.nameInput.value = this.savedName();
    this.codeInput.value = this.code;
    this.joinBtn.disabled = !isRoomCode(this.code);
    setText(this.errorEl, opts.error ?? '');
    flag(this.errorEl, 'va-hidden', !opts.error);

    this.setOpen(true);
    this.switchView(this.formView);
    if (this.code) (this.nameInput.value ? this.joinBtn : this.nameInput).focus({ preventScroll: true });
    this.el.scrollTop = 0;
  }

  /** Connecting / joining / resuming. */
  busy(text: string): void {
    if (this.view === 'busy' && this.busyText === text) return;
    if (!this.isOpen) this.setup.open(false);
    this.busyText = text;
    this.view = 'busy';
    setText(this.busyLabel, text);
    this.setOpen(true);
    this.switchView(this.busyView);
  }

  /** Keep the name plates in their assigned order as players arrive and reconnect. */
  waiting(code: string, link: string, meta: RoomMeta, peers: Peers, me: number, returning = false, pending = false): void {
    const cfg = meta.table;
    const total = cfg?.seats ?? 2;
    const online = peers.filter(Boolean).length;
    const newGroup = this.returning !== returning || code !== this.code;
    this.returning = returning;
    this.el.toggleAttribute('data-reselect',returning);
    if (returning && me === 0) {
      if (this.view !== 'form' || newGroup) {
        this.code = code;
        this.setup.open(false,cfg,total);
        this.view = 'form';
        this.updateInvite();
        this.createBtn.querySelector('.va-plaque-btn__seal')!.replaceChildren(icon('play'));
        flag(this.errorEl, 'va-hidden', true);
        this.setOpen(true);
        this.switchView(this.formView);
        this.el.scrollTop = 0;
      }
      this.createBtn.disabled = online !== total || pending;
      const players = meta.names.map((name,i) => name + (peers[i] ? '' : ' (offline)'));
      setText(this.group, online + '/' + total + ' presenti · ' + players.join(', '));
      return;
    }
    const choice = JSON.stringify(cfg ?? 'classic');
    if (this.view !== 'waiting' || newGroup || choice !== this.waitingChoice) {
      this.waitingChoice = choice;
      this.setup.open(false, cfg, returning ? total : 0);
      if (this.view !== 'waiting' || newGroup) this.seats.replaceChildren();
      setText(this.waitingView.querySelector('.va-lobby__title')!, titleOf(cfg));
      setText(this.summary, returning ? meta.names[0] + ' sta scegliendo · ' + ruleOf(cfg) : ruleOf(cfg));
      flag(this.copyLinkBtn,'va-hidden',returning);
      setText(this.waitCancelBtn, me === 0 ? 'Chiudi stanza' : 'Lascia stanza');
    }
    setText(this.status, online + '/' + total + ' presenti · ' + (returning ? 'Stesso gruppo' : online === total ? 'Si parte!' : 'In attesa dei giocatori…'));
    roomSeats(this.seats, meta, peers, me);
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
    if (!this.isOpen) return;
    clearTimeout(this.proposalTimer);
    this.setup.close();
    this.returning = false;
    delete this.el.dataset.reselect;
    const url = new URL(location.href);
    if (url.searchParams.has('table') || url.searchParams.has('room')) {
      url.searchParams.delete('table');
      url.searchParams.delete('room');
      history.replaceState(history.state, '', url);
    }
    this.handlers.restore();
    this.code = '';
    this.view = 'closed';
    this.setOpen(false);
    this.el.replaceChildren();
  }
}
