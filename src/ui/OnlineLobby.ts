import { ROOM_CODE_LENGTH, NAME_MAX, isRoomCode, normalizeRoomCode } from '../net/protocol';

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

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Invite link for a room: opens the game with the code already in the join field. */
export function roomLink(code: string): string {
  const u = new URL(location.href);
  u.search = '';
  u.hash = '';
  u.searchParams.set('room', code);
  return u.toString();
}

/**
 * Online lobby, in place of the title menu: your name, open a room (and wait for a friend with the code
 * or the link) or enter a friend's code. It only shows states; the director owns the connection.
 */
export class OnlineLobby {
  handlers: LobbyHandlers = { create: noop, join: noop, cancel: noop, back: noop };
  readonly el: HTMLDivElement;
  private view: 'closed' | 'form' | 'busy' | 'waiting' = 'closed';
  private code = '';
  private busyText = '';

  constructor(
    private readonly title: HTMLElement,
    private readonly click: () => void,
  ) {
    this.el = document.createElement('div');
    this.el.className = 'va-lobby';
    this.el.dataset.interactive = '';
    // in the title's grid, right where the menu is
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
    this.title.classList.toggle('va-title--lobby', on);
  }

  /** The lobby form: name + create / join. `code` prefills the join field (invite link). */
  open(opts: { code?: string; error?: string } = {}): void {
    if (opts.code !== undefined) this.code = normalizeRoomCode(opts.code).slice(0, ROOM_CODE_LENGTH);
    this.view = 'form';
    this.setOpen(true);
    this.el.innerHTML = `
      <div class="va-lobby__head"><span class="va-mono">Online · a distanza</span><button class="va-mono va-dim va-lobby__back" data-back>← menu</button></div>
      <label class="va-lobby__field">
        <span class="va-mono va-dim">Il tuo nome</span>
        <input class="va-lobby__input va-cond" data-name maxlength="${NAME_MAX}" autocomplete="nickname" spellcheck="false" placeholder="ARCHIVISTA">
      </label>
      <button class="va-title__item" data-create><span class="va-mono va-dim">01</span><span class="va-cond">Crea una stanza</span><span class="va-mono va-dim">ricevi un codice</span></button>
      <div class="va-title__item va-lobby__join">
        <span class="va-mono va-dim">02</span>
        <input class="va-lobby__input va-lobby__code va-cond" data-code maxlength="${ROOM_CODE_LENGTH}" autocomplete="off" spellcheck="false" placeholder="CODICE" aria-label="Codice stanza">
        <button class="va-btn va-btn--accent" data-join disabled>Entra</button>
      </div>
      <div class="va-mono va-lobby__error" data-error>${opts.error ? esc(opts.error) : ''}</div>
      <div class="va-mono va-dim va-lobby__note">Ognuno gioca dal proprio schermo · stesso tavolo, stesse estrazioni · se cade la linea si rientra da soli</div>`;
    const name = this.el.querySelector<HTMLInputElement>('[data-name]')!;
    const code = this.el.querySelector<HTMLInputElement>('[data-code]')!;
    const join = this.el.querySelector<HTMLButtonElement>('[data-join]')!;
    name.value = this.savedName();
    code.value = this.code;
    const refresh = (): void => {
      const c = normalizeRoomCode(code.value).slice(0, ROOM_CODE_LENGTH);
      if (code.value !== c) code.value = c;
      this.code = c;
      join.disabled = !isRoomCode(c);
    };
    refresh();
    const playerName = (): string => {
      const n = name.value.trim().slice(0, NAME_MAX);
      this.saveName(n);
      return n || 'ARCHIVISTA';
    };
    code.addEventListener('input', refresh);
    code.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !join.disabled) join.click();
    });
    join.addEventListener('click', () => {
      this.click();
      this.handlers.join(this.code, playerName());
    });
    this.el.querySelector('[data-create]')!.addEventListener('click', () => {
      this.click();
      this.handlers.create(playerName());
    });
    this.el.querySelector('[data-back]')!.addEventListener('click', () => {
      this.click();
      this.handlers.back();
    });
    // invite link: the code is there, the name is what is left to type (or just press Entra)
    (this.code && name.value ? join : name).focus({ preventScroll: true });
  }

  /** Connecting / joining / resuming. */
  busy(text: string): void {
    if (this.view === 'busy' && this.busyText === text) return;
    this.busyText = text;
    this.view = 'busy';
    this.setOpen(true);
    this.el.innerHTML = `
      <div class="va-lobby__head"><span class="va-mono">Online · a distanza</span></div>
      <div class="va-lobby__status"><i class="va-lobby__dot"></i><span class="va-cond">${esc(text)}</span></div>
      <div class="va-lobby__actions"><button class="va-btn" data-cancel>Annulla</button></div>`;
    this.el.querySelector('[data-cancel]')!.addEventListener('click', () => {
      this.click();
      this.handlers.cancel();
    });
  }

  /** The room is open: show the code and the invite link until the friend arrives. */
  waiting(code: string, link: string): void {
    if (this.view === 'waiting' && this.code === code) return;
    this.view = 'waiting';
    this.code = code;
    this.setOpen(true);
    this.el.innerHTML = `
      <div class="va-lobby__head"><span class="va-mono">Stanza aperta</span><span class="va-mono va-dim">valida 6 ore</span></div>
      <div class="va-display va-lobby__room" data-room>${esc(code)}</div>
      <div class="va-mono va-dim va-lobby__link" data-link>${esc(link)}</div>
      <div class="va-lobby__actions">
        <button class="va-btn va-btn--accent" data-copy-link>Copia link</button>
        <button class="va-btn" data-copy-code>Copia codice</button>
        <button class="va-btn" data-cancel>Chiudi stanza</button>
      </div>
      <div class="va-lobby__status"><i class="va-lobby__dot"></i><span class="va-cond">In attesa dell'avversario…</span></div>
      <div class="va-mono va-dim va-lobby__note">Manda il link (o il codice) all'amico: la partita parte appena entra.</div>`;
    const copy = (text: string, btn: HTMLButtonElement): void => {
      this.click();
      const done = (ok: boolean): void => {
        const label = btn.textContent;
        btn.textContent = ok ? 'Copiato' : 'Copia a mano';
        setTimeout(() => (btn.textContent = label), 1400);
      };
      if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(() => done(true), () => done(false));
      else done(false);
    };
    this.el.querySelector<HTMLButtonElement>('[data-copy-link]')!.addEventListener('click', (e) => copy(link, e.currentTarget as HTMLButtonElement));
    this.el.querySelector<HTMLButtonElement>('[data-copy-code]')!.addEventListener('click', (e) => copy(code, e.currentTarget as HTMLButtonElement));
    this.el.querySelector('[data-cancel]')!.addEventListener('click', () => {
      this.click();
      this.handlers.cancel();
    });
  }

  /** Back to the form with a message (bad code, full room, relay unreachable…). */
  error(text: string): void {
    this.open({ error: text });
  }

  close(): void {
    this.view = 'closed';
    this.setOpen(false);
    this.el.innerHTML = '';
  }
}
