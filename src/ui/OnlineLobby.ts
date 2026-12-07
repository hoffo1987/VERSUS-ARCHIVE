import { ROOM_CODE_LENGTH, NAME_MAX, isRoomCode, normalizeRoomCode } from '../net/protocol';
import { armedPress, attr, flag, h, show, text, type ArmedPress } from './hud/dom';
import { CALM, DUR_MS, EASE } from './hud/motion';

export interface LobbyHandlers {
  create(name: string): void;
  join(code: string, name: string): void;
  /** leave the room being opened / joined, back to the lobby form */
  cancel(): void;
  /** close the lobby, back to the title menu */
  back(): void;
}

/** Optional hooks (TitleMenu): the title hides its menu while the lobby is open, and takes the focus back after. */
export interface LobbyOptions {
  /** The lobby opened or closed. `hadFocus`: the focus was inside the lobby when it closed. */
  onOpenChange?(open: boolean, hadFocus: boolean): void;
}

const noop = (): void => {};
const NAME_KEY = 'va.online.name';
const NAME_FALLBACK = 'ARCHIVISTA';
/** «Copiato» / «Copia a mano» stays on the button this long (ms). */
const COPY_FEEDBACK_MS = 1400;

type View = 'closed' | 'form' | 'busy' | 'waiting';
type OpenView = Exclude<View, 'closed'>;
type Field = 'name' | 'code';
const VIEWS: readonly OpenView[] = ['form', 'busy', 'waiting'];

/** Kicker of each view (the lobby's accessible name). */
const KICKER: Readonly<Record<OpenView, string>> = {
  form: 'Online · a distanza',
  busy: 'Online · connessione',
  waiting: 'Stanza aperta',
};

const ID = {
  kicker: 'va-lobby-kicker',
  name: 'va-lobby-name',
  nameErr: 'va-lobby-name-err',
  code: 'va-lobby-code',
  codeHint: 'va-lobby-code-hint',
  codeErr: 'va-lobby-code-err',
  roomLabel: 'va-lobby-room-label',
} as const;

/** Invite link for a room: opens the game with the code already in the join field. */
export function roomLink(code: string): string {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  return u.toString();
}

const capitalize = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** Select the text of `el` (copy fallback: the player copies by hand). */
function selectText(el: HTMLElement): void {
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.selectAllChildren(el);
}

/** «←»: drawn as a mask in lobby.css (the arrow is not in the loaded font subsets). */
const backGlyph = (): HTMLElement => h('i', { class: 'va-g va-g--ink', dataset: { g: 'back' }, 'aria-hidden': 'true' });

interface ErrorSlot {
  input: HTMLInputElement;
  /** ids the input is always described by (the code hint) */
  base: string | null;
  errId: string;
  set: (v: string) => void;
  on: (on: boolean) => void;
  invalid: (v: boolean | null) => void;
  describedBy: (v: string | null) => void;
}

/**
 * Online lobby (docs/UI-DESIGN.md §1 «Lobby», §7.5 FLIP 5, §10), in place of the title menu: three persistent
 * views built once and switched with `show()` / `.va-gone`, with a FLIP of the panel height between them.
 * - form: «Il tuo nome» + «Crea una stanza»; «Codice» + «Entra»; the error under the field that caused it;
 *   «Ognuno gioca dal proprio schermo»; «← menu».
 * - connection: the director's status text + «Annulla» (initial focus).
 * - waiting: the room code in Mono 700 (`.va-lobby__room[data-room]`, textContent = the code only) + «Copia link»
 *   (initial focus), «Copia codice», «Chiudi stanza»; «valida 6 ore»; the link as selectable text.
 * It only shows states; the director owns the connection. Same API as before (open / busy / waiting / error /
 * close / isOpen, handlers create / join / cancel / back); `opts` is new and optional.
 */
export class OnlineLobby {
  handlers: LobbyHandlers = { create: noop, join: noop, cancel: noop, back: noop };
  /** `.va-lobby` (measured panel), inserted right after `.va-title__menu` in the title. */
  readonly el: HTMLDivElement;

  private readonly title: HTMLElement;
  private readonly click: () => void;
  private readonly onOpenChange: (open: boolean, hadFocus: boolean) => void;

  private view: View = 'closed';
  /**
   * How the last press that leads here was made (the title's «Online» item, «Annulla»): a tap or a click opens the
   * form without focusing a field (no on-screen keyboard over it, G7 / G16); a key press focuses it.
   */
  private via: 'pointer' | 'key' | null = null;
  /** the join field's code */
  private code = '';
  /** the open room (waiting view) */
  private room = '';
  private link = '';
  private busyText = '';
  /** which button produced the request an error answers: the error goes under that field */
  private lastAction: 'create' | 'join' | null = null;

  private readonly views: Record<OpenView, HTMLElement>;
  private readonly gone: Record<OpenView, (on: boolean) => void>;
  private readonly presses: Record<OpenView, ArmedPress[]>;
  private readonly setKicker: (v: string) => void;
  private readonly metaGone: (on: boolean) => void;

  private readonly nameIn: HTMLInputElement;
  private readonly codeIn: HTMLInputElement;
  private readonly joinBtn: HTMLButtonElement;
  private readonly joinDisabled: (v: boolean | null) => void;
  private readonly errors: Record<Field, ErrorSlot>;

  private readonly cancelBtn: HTMLButtonElement;
  private readonly setStatus: (v: string) => void;

  private readonly roomEl: HTMLElement;
  private readonly linkEl: HTMLElement;
  private readonly setRoom: (v: string) => void;
  private readonly setLink: (v: string) => void;
  private readonly copyLinkBtn: HTMLButtonElement;
  private readonly copyCodeBtn: HTMLButtonElement;
  private readonly setCopyLink: (v: string) => void;
  private readonly setCopyCode: (v: string) => void;
  private readonly copyTimers = new Map<HTMLButtonElement, number>();

  private heightAnim: Animation | null = null;
  private fadeAnim: Animation | null = null;

  constructor(title: HTMLElement, click: () => void, opts: LobbyOptions = {}) {
    this.title = title;
    this.click = click;
    this.onOpenChange = opts.onOpenChange ?? noop;

    /* ── head (shared by the three views) ── */
    const kicker = h('h2', { id: ID.kicker, class: 'va-lobby__kicker va-t-label' }, KICKER.form);
    const meta = h('span', { class: 'va-lobby__meta va-t-label va-gone' }, 'valida 6 ore');
    this.setKicker = text(kicker);
    this.metaGone = flag(meta, 'va-gone');
    const head = h('div', { class: 'va-lobby__head' }, kicker, meta);

    /* ── form ── */
    this.nameIn = h('input', {
      id: ID.name,
      class: 'va-lobby__input va-lobby__input--name',
      type: 'text',
      dataset: { name: true },
      maxlength: String(NAME_MAX),
      autocomplete: 'nickname',
      autocapitalize: 'characters',
      spellcheck: 'false',
      enterkeyhint: 'go',
      placeholder: NAME_FALLBACK,
    });
    const nameErr = h('p', { id: ID.nameErr, class: 'va-lobby__error va-t-meta', role: 'alert' }, '');
    const createBtn = h('button', { type: 'button', class: 'va-lobby__btn va-lobby__btn--wide va-t-word', dataset: { create: true } }, 'Crea una stanza');
    const nameGroup = h(
      'div',
      { class: 'va-lobby__group' },
      h('label', { class: 'va-lobby__label va-t-label', for: ID.name }, 'Il tuo nome'),
      this.nameIn,
      nameErr,
      createBtn,
    );

    this.codeIn = h('input', {
      id: ID.code,
      class: 'va-lobby__input va-lobby__input--code',
      type: 'text',
      dataset: { code: true },
      maxlength: String(ROOM_CODE_LENGTH),
      autocomplete: 'off',
      autocapitalize: 'characters',
      spellcheck: 'false',
      enterkeyhint: 'go',
      'aria-describedby': ID.codeHint,
    });
    this.joinBtn = h(
      'button',
      { type: 'button', class: 'va-lobby__btn va-lobby__btn--join va-t-word', dataset: { join: true }, 'aria-disabled': 'true', 'aria-describedby': ID.codeHint },
      'Entra',
    );
    this.joinDisabled = attr(this.joinBtn, 'aria-disabled');
    const codeErr = h('p', { id: ID.codeErr, class: 'va-lobby__error va-t-meta', role: 'alert' }, '');
    const codeGroup = h(
      'div',
      { class: 'va-lobby__group' },
      h(
        'div',
        { class: 'va-lobby__labelrow' },
        h('label', { class: 'va-lobby__label va-t-label', for: ID.code }, 'Codice'),
        h('span', { id: ID.codeHint, class: 'va-lobby__hint va-t-label' }, `${ROOM_CODE_LENGTH} caratteri`),
      ),
      h('div', { class: 'va-lobby__joinrow' }, this.codeIn, this.joinBtn),
      codeErr,
    );

    const backBtn = h(
      'button',
      { type: 'button', class: 'va-lobby__back va-t-label', dataset: { back: true } },
      backGlyph(),
      h('span', { class: 'va-sr' }, 'Torna al '),
      'menu',
    );
    const form = h(
      'div',
      { class: 'va-lobby__view', dataset: { view: 'form' } },
      nameGroup,
      codeGroup,
      h('p', { class: 'va-lobby__note va-t-body' }, 'Ognuno gioca dal proprio schermo'),
      backBtn,
    );

    const slot = (input: HTMLInputElement, err: HTMLElement, errId: string, base: string | null): ErrorSlot => ({
      input,
      base,
      errId,
      set: text(err),
      on: flag(err, 'is-on'),
      invalid: attr(input, 'aria-invalid'),
      describedBy: attr(input, 'aria-describedby'),
    });
    this.errors = {
      name: slot(this.nameIn, nameErr, ID.nameErr, null),
      code: slot(this.codeIn, codeErr, ID.codeErr, ID.codeHint),
    };

    /* ── connection ── */
    const statusText = h('span', { class: 'va-lobby__status-text va-t-body' }, '');
    this.setStatus = text(statusText);
    this.cancelBtn = h('button', { type: 'button', class: 'va-lobby__btn va-t-word', dataset: { cancel: true } }, 'Annulla');
    const busy = h(
      'div',
      { class: 'va-lobby__view va-gone', dataset: { view: 'busy' } },
      h('p', { class: 'va-lobby__status', role: 'status' }, h('i', { class: 'va-lobby__pulse', 'aria-hidden': 'true' }), statusText),
      h('div', { class: 'va-lobby__actions' }, this.cancelBtn),
    );

    /* ── waiting ── */
    this.roomEl = h('p', { class: 'va-lobby__room va-t-code', dataset: { room: true }, 'aria-describedby': ID.roomLabel }, '');
    this.setRoom = text(this.roomEl);
    this.copyLinkBtn = h('button', { type: 'button', class: 'va-lobby__btn va-lobby__btn--paper va-t-word', dataset: { copyLink: true } }, 'Copia link');
    this.copyCodeBtn = h('button', { type: 'button', class: 'va-lobby__btn va-t-word', dataset: { copyCode: true } }, 'Copia codice');
    const closeRoomBtn = h('button', { type: 'button', class: 'va-lobby__btn va-t-word', dataset: { closeRoom: true } }, 'Chiudi stanza');
    this.setCopyLink = text(this.copyLinkBtn);
    this.setCopyCode = text(this.copyCodeBtn);
    this.linkEl = h('p', { class: 'va-lobby__link va-t-meta', dataset: { link: true } }, '');
    this.setLink = text(this.linkEl);
    const waiting = h(
      'div',
      { class: 'va-lobby__view va-gone', dataset: { view: 'waiting' } },
      h('p', { id: ID.roomLabel, class: 'va-lobby__label va-t-label' }, 'Codice stanza'),
      this.roomEl,
      h(
        'p',
        { class: 'va-lobby__status', role: 'status' },
        h('i', { class: 'va-lobby__pulse', 'aria-hidden': 'true' }),
        h('span', { class: 'va-lobby__status-text va-t-body' }, "In attesa dell'avversario…"),
      ),
      h('div', { class: 'va-lobby__actions va-lobby__actions--three' }, this.copyLinkBtn, this.copyCodeBtn, closeRoomBtn),
      this.linkEl,
      h('p', { class: 'va-lobby__note va-t-body' }, "Manda il link (o il codice) all'amico: la partita parte appena entra."),
    );

    this.views = { form, busy, waiting };
    this.gone = { form: flag(form, 'va-gone'), busy: flag(busy, 'va-gone'), waiting: flag(waiting, 'va-gone') };

    this.el = h(
      'div',
      { class: 'va-lobby va-panel va-plate-bg va-fade va-hidden', dataset: { interactive: true }, role: 'region', 'aria-labelledby': ID.kicker },
      head,
      form,
      busy,
      waiting,
    );
    this.el.inert = true;
    this.el.setAttribute('aria-hidden', 'true');
    // in the title's grid, in the same area as the menu (the menu hides while the lobby is open)
    const menu = title.querySelector('.va-title__menu');
    if (menu) menu.after(this.el);
    else title.appendChild(this.el);

    /* ── behaviour ── */
    this.nameIn.addEventListener('input', () => this.clearError('name'));
    this.nameIn.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (e.repeat) return;
      if (isRoomCode(this.code)) this.doJoin();
      else this.doCreate();
    });
    this.codeIn.addEventListener('input', () => {
      this.refreshCode();
      this.clearError('code');
    });
    this.codeIn.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (!e.repeat && isRoomCode(this.code)) this.doJoin();
    });

    this.presses = {
      form: [
        armedPress(createBtn, () => this.doCreate()),
        armedPress(this.joinBtn, () => {
          if (isRoomCode(this.code)) this.doJoin();
        }),
        armedPress(backBtn, () => {
          this.click();
          this.handlers.back();
        }),
      ],
      busy: [
        armedPress(this.cancelBtn, (_e, via) => {
          this.via = via;
          this.click();
          this.handlers.cancel();
        }),
      ],
      waiting: [
        armedPress(this.copyLinkBtn, () => this.copy(this.copyLinkBtn, this.setCopyLink, 'Copia link', this.link, this.linkEl)),
        armedPress(this.copyCodeBtn, () => this.copy(this.copyCodeBtn, this.setCopyCode, 'Copia codice', this.room, this.roomEl)),
        armedPress(closeRoomBtn, () => {
          this.click();
          this.handlers.cancel();
        }),
      ],
    };
  }

  get isOpen(): boolean {
    return this.view !== 'closed';
  }

  /** The press that is about to open the lobby (the title menu tells it): see `via`. */
  noteVia(via: 'pointer' | 'key' | null): void {
    this.via = via;
  }

  /**
   * The lobby form: name + create / join. `code` prefills the join field (invite link); `error` goes under its field.
   * A field takes the focus after a key press, an invite link or an error; never after a tap or a click (§10).
   */
  open(opts: { code?: string; error?: string } = {}): void {
    const fromClosed = this.view === 'closed';
    if (opts.code !== undefined) this.code = normalizeRoomCode(opts.code).slice(0, ROOM_CODE_LENGTH);
    if (fromClosed) this.nameIn.value = this.savedName();
    this.codeIn.value = this.code;
    this.refreshCode();
    this.setView('form');
    this.clearError('name');
    this.clearError('code');
    // invite link: the code is there, the name is what is left to type (or just press Entra)
    let target: HTMLElement = isRoomCode(this.code) && this.nameIn.value ? this.joinBtn : this.nameIn;
    if (opts.error) {
      const field = this.errorField();
      this.setError(field, opts.error);
      target = this.errors[field].input;
    }
    if (this.via === 'pointer' && opts.error === undefined && opts.code === undefined) return;
    target.focus({ preventScroll: true });
    if (target === this.codeIn) this.codeIn.select();
  }

  /** Connecting / joining / resuming: the director's status text + «Annulla». */
  busy(text: string): void {
    if (this.view === 'busy' && this.busyText === text) return;
    this.busyText = text;
    this.setStatus(capitalize(text));
    const entering = this.view !== 'busy';
    this.setView('busy');
    if (entering) this.cancelBtn.focus({ preventScroll: true });
  }

  /** The room is open: show the code and the invite link until the friend arrives. */
  waiting(code: string, link: string): void {
    if (this.view === 'waiting' && this.room === code) return;
    this.room = code;
    this.link = link;
    this.setRoom(code);
    this.setLink(link);
    this.resetCopy();
    this.setView('waiting');
    this.copyLinkBtn.focus({ preventScroll: true });
  }

  /** Back to the form with a message (bad code, full room, relay unreachable…), under the field that caused it. */
  error(text: string): void {
    this.open({ error: text });
  }

  close(): void {
    if (this.view === 'closed') return;
    this.setView('closed');
  }

  /* ──────────────────────────────────────────────────────────────
     Views
     ────────────────────────────────────────────────────────────── */
  private hasFocus(): boolean {
    const a = document.activeElement;
    return !!a && a !== document.body && this.el.contains(a);
  }

  /**
   * Switch view: only the next one is displayed; its buttons are armed (Enter / Space that started before do not
   * activate them). Between two open views the panel height FLIPs (`--dur-panel · --ease-move`, none under CALM)
   * and the incoming view fades in (opacity only).
   */
  private setView(next: View): void {
    const prev = this.view;
    if (next === prev) return;
    const hadFocus = this.hasFocus();
    const animate = prev !== 'closed' && next !== 'closed' && !CALM && this.el.isConnected;
    const before = animate ? this.el.getBoundingClientRect().height : 0;
    this.heightAnim?.cancel();
    this.fadeAnim?.cancel();
    this.heightAnim = this.fadeAnim = null;

    this.view = next;
    for (const v of VIEWS) {
      this.gone[v](v !== next);
      for (const p of this.presses[v]) {
        if (v === next) p.arm();
        else p.disarm();
      }
    }
    if (next !== 'waiting') {
      this.room = '';
      this.setRoom('');
      this.resetCopy();
    }
    if (next !== 'busy') this.busyText = '';

    if (next === 'closed') {
      show(this.el, false);
      this.title.classList.remove('va-title--lobby');
      this.onOpenChange(false, hadFocus);
      return;
    }
    this.setKicker(KICKER[next]);
    this.metaGone(next !== 'waiting');
    if (prev === 'closed') {
      show(this.el, true);
      this.title.classList.add('va-title--lobby');
      this.onOpenChange(true, false);
      return;
    }
    if (animate) {
      const after = this.el.getBoundingClientRect().height;
      if (Math.abs(after - before) > 0.5) {
        this.heightAnim = this.el.animate([{ blockSize: `${before}px` }, { blockSize: `${after}px` }], {
          duration: DUR_MS.panel,
          easing: EASE.move,
        });
      }
    }
    this.fadeAnim = this.views[next].animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: DUR_MS.state,
      easing: EASE.enter,
      fill: 'backwards',
    });
  }

  /* ──────────────────────────────────────────────────────────────
     Form
     ────────────────────────────────────────────────────────────── */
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
      /* private mode: the name is just not remembered */
    }
  }

  private playerName(): string {
    const n = this.nameIn.value.trim().slice(0, NAME_MAX);
    this.saveName(n);
    return n || NAME_FALLBACK;
  }

  private refreshCode(): void {
    const c = normalizeRoomCode(this.codeIn.value).slice(0, ROOM_CODE_LENGTH);
    if (this.codeIn.value !== c) this.codeIn.value = c;
    this.code = c;
    this.joinDisabled(isRoomCode(c) ? null : true);
  }

  private doCreate(): void {
    this.lastAction = 'create';
    this.click();
    this.handlers.create(this.playerName());
  }

  private doJoin(): void {
    this.lastAction = 'join';
    this.click();
    this.handlers.join(this.code, this.playerName());
  }

  /** The field an error belongs to: the one of the last request; unknown → the code if there is one. */
  private errorField(): Field {
    if (this.lastAction === 'join') return 'code';
    if (this.lastAction === 'create') return 'name';
    return this.code ? 'code' : 'name';
  }

  private setError(field: Field, msg: string): void {
    const s = this.errors[field];
    s.set(msg);
    s.on(true);
    s.invalid(true);
    s.describedBy(s.base ? `${s.base} ${s.errId}` : s.errId);
  }

  private clearError(field: Field): void {
    const s = this.errors[field];
    s.set('');
    s.on(false);
    s.invalid(null);
    s.describedBy(s.base);
  }

  /* ──────────────────────────────────────────────────────────────
     Waiting: copy buttons
     ────────────────────────────────────────────────────────────── */
  private copy(btn: HTMLButtonElement, set: (v: string) => void, label: string, value: string, source: HTMLElement): void {
    this.click();
    const done = (ok: boolean): void => {
      if (this.view !== 'waiting') return;
      set(ok ? 'Copiato' : 'Copia a mano');
      if (!ok) selectText(source);
      window.clearTimeout(this.copyTimers.get(btn));
      this.copyTimers.set(
        btn,
        window.setTimeout(() => {
          this.copyTimers.delete(btn);
          set(label);
        }, COPY_FEEDBACK_MS),
      );
    };
    const clip = navigator.clipboard;
    if (clip && typeof clip.writeText === 'function') clip.writeText(value).then(() => done(true), () => done(false));
    else done(false);
  }

  private resetCopy(): void {
    for (const t of this.copyTimers.values()) window.clearTimeout(t);
    this.copyTimers.clear();
    this.setCopyLink('Copia link');
    this.setCopyCode('Copia codice');
  }
}
