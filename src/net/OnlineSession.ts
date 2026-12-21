import { RelayClient, type FatalCode, type RelayClientOptions, type RelayStatus, type SeatTicket } from './RelayClient';
import { FORMATS, type TableOptions } from './tableProtocol';
import { isRoomCode } from './protocol';
import { RoomSeries } from './RoomSeries';
import type { GameAction, LogEntry, Peers, RoomMeta, RulePreview, Seat } from './protocol';

/** A logged game action, in log order. */
export interface ActEntry {
  seq: number;
  seat: Seat;
  /** client id of the append (lets a seat recognise its own action coming back) */
  cid: string;
  a: GameAction;
}

export interface SessionEvents {
  /** status, presence or room info changed (lobby and HUD re-render) */
  change: void;
  /** The room is full and caught up. Fires once for each selected set of rules. */
  ready: void;
  /** All players agreed to return to the title drawers without leaving. */
  lobby: void;
  /** a player left the room on purpose */
  bye: number;
  /** A multi-seat move has entered the same ordered log. */
  turn: void;
  fatal: { code: FatalCode; message: string };
  /** two clients reported different hashes at the same point (n = 0: different game content) */
  desync: { n: number; mine: string; theirs: string };
  /** one of this client's appends was refused */
  nack: { cid: string; reason: string; acts: number; a: GameAction | null };
}

type Handler<K extends keyof SessionEvents> = (payload: SessionEvents[K]) => void;

const TICKET_KEY = 'va.online.ticket';
const LEGACY_KEY = 'va.table.ticket';

export function onlineError(code: string): string {
  const messages: Record<string, string> = {
    wrong_table: 'Aggiorna il gioco per entrare con questo codice.',
    not_found: 'Stanza inesistente o scaduta. Controlla il codice.',
    full: 'Stanza piena. Tutti i posti sono occupati.',
    unauthorized: 'Questo posto nella stanza è scaduto.',
    replaced: 'Un’altra scheda ha ripreso questo posto.',
    network: 'Connessione non riuscita. Controlla la rete e riprova.',
    bad_version: 'Stai usando una versione diversa del gioco. Ricarica la pagina.',
    rate_limited: 'Troppi comandi ravvicinati. Riprova tra poco.',
    log_full: 'Il registro è pieno. Crea una nuova stanza.',
  };
  return messages[code] ?? 'La stanza è stata chiusa. Riprova.';
}

/**
 * The game's view of an online room, on top of RelayClient: a FIFO of logged actions for the lockstep,
 * presence and names for the HUD, desync detection from `sync` entries, and the seat ticket kept in
 * sessionStorage so a reload of the tab resumes the match.
 */
export class OnlineSession {
  readonly client: RelayClient;
  closed = false;
  /** set once the opponent said bye */
  readonly left: boolean[] = [false, false];
  private readonly turns: LogEntry[] = [];
  private readonly acts: ActEntry[] = [];
  private waiter: ((e: ActEntry | null) => void) | null = null;
  /** sync points this seat has already reported (this run, or found in the log after a reload) */
  private readonly sent = new Set<number>();
  private readonly mine = new Map<number, string>();
  private readonly theirs = new Map<number, Map<number, string>>();
  private readonly flagged = new Set<number>();
  /** sync points where the two screens disagreed (0 = different game content) */
  readonly desyncs: number[] = [];
  private welcomeLength = -1;
  private readyFired = false;
  private series?: RoomSeries;
  private roomPending?: string;
  private choice?: RulePreview;
  private readonly handlers = new Map<keyof SessionEvents, Set<(p: never) => void>>();

  private constructor(
    private readonly contentHash: string,
    /** a resumed seat starts as soon as it caught up; a fresh room waits for everyone online */
    private readonly resuming: boolean,
    opts: RelayClientOptions,
  ) {
    const c = (this.client = new RelayClient(opts));
    c.on('welcome', (w) => {
      this.series ??= new RoomSeries(w.meta);
      this.welcomeLength = w.length;
      try {
        sessionStorage.setItem(TICKET_KEY, JSON.stringify(w.ticket));
        sessionStorage.removeItem(LEGACY_KEY);
      } catch {
        /* storage disabled: no resume after reload */
      }
      this.changed();
    });
    c.on('entry', (e) => this.onEntry(e));
    c.on('presence', () => this.changed());
    c.on('preview', choice => {
      if (this.seat === 0 || !this.series?.inLobby || this.series.after !== choice.after) return;
      this.choice = choice;
      this.changed();
    });
    c.on('status', () => this.changed());
    c.on('nack', (n) => {
      if (this.roomPending === n.cid) {
        this.roomPending = undefined;
        this.changed();
      }
      this.emit('nack', { cid: n.cid, reason: n.reason, acts: n.acts, a: n.body.k === 'act' ? n.body.a : null });
    });
    c.on('fatal', (f) => {
      this.closed = true;
      OnlineSession.forget();
      this.interrupt();
      this.emit('fatal', f);
    });
  }

  static create(name: string, contentHash: string, opts: RelayClientOptions = {}, table?: TableOptions): OnlineSession {
    const s = new OnlineSession(contentHash, false, opts);
    s.client.create(name, table);
    return s;
  }

  static join(room: string, name: string, contentHash: string, opts: RelayClientOptions = {}): OnlineSession {
    const s = new OnlineSession(contentHash, false, opts);
    s.client.join(room, name);
    return s;
  }

  static resume(ticket: SeatTicket, contentHash: string, opts: RelayClientOptions = {}): OnlineSession {
    const s = new OnlineSession(contentHash, true, opts);
    s.client.resume(ticket, 0);
    return s;
  }

  /** The seat ticket of this tab, if it was in an online room before a reload. */
  static savedTicket(): SeatTicket | null {
    try {
      const raw = sessionStorage.getItem(TICKET_KEY) ?? sessionStorage.getItem(LEGACY_KEY);
      const t = raw ? (JSON.parse(raw) as SeatTicket) : null;
      return t && typeof t.room === 'string' && isRoomCode(t.room) &&
        Number.isInteger(t.seat) && t.seat >= 0 && t.seat < 10 && typeof t.token === 'string' ? t : null;
    } catch {
      return null;
    }
  }

  static forget(): void {
    try {
      sessionStorage.removeItem(TICKET_KEY);
      sessionStorage.removeItem(LEGACY_KEY);
    } catch {
      /* ignore */
    }
  }

  /* ── state ───────────────────────────────────────────────── */
  get status(): RelayStatus {
    return this.client.status;
  }
  get seat(): number | null {
    return this.client.seat;
  }
  get meta(): RoomMeta | null {
    const m = this.client.meta;
    return m && this.series ? { ...m, table:this.series.table, seed:this.series.seed } : m;
  }
  get peers(): Peers {
    return this.client.peers;
  }
  get room(): string | null {
    return this.client.ticket?.room ?? null;
  }
  get opponentOnline(): boolean {
    return this.client.opponentOnline;
  }
  /** The required number of seats comes from the invitation. */
  get full(): boolean {
    return !!this.meta?.names.every(Boolean);
  }
  get caughtUp(): boolean {
    return this.welcomeLength >= 0 && this.client.length >= this.welcomeLength;
  }

  get inLobby(): boolean { return !!this.series?.inLobby; }
  get canReselect(): boolean {
    if (!this.client.reselect || this.closed || this.left.includes(true)) return false;
    const seats = this.client.meta?.names.length ?? 0;
    // At nine or ten seats only King fits. Don't offer a dead-end ballot.
    return seats === 2 || Object.entries(FORMATS).some(([id,[min,max]]) =>
      id !== this.series?.table?.format && seats >= min && seats <= max);
  }
  get lobbyVotes(): number { return this.series?.votes.size ?? 0; }
  get votedLobby(): boolean { return this.series?.votes.has(this.seat ?? -1) ?? false; }
  get choosing(): boolean { return !!this.roomPending; }

  voteLobby(): boolean {
    const s = this.series;
    if (!s || !this.canReselect || !this.ready || this.choosing || !s.after || this.status !== 'online') return false;
    const vote = { k:'lobby', after:s.after, yes:!this.votedLobby } as const;
    if (!s.accepts(this.seat!,vote)) return false;
    this.roomPending = this.client.roomCommand(vote);
    this.changed();
    return true;
  }

  /** Browsing is private to the room, never part of game/seed selection. */
  previewRules(table?: TableOptions): void {
    if (!this.series?.inLobby || this.seat !== 0 || this.status !== 'online' || this.choosing) return;
    this.client.preview({type:'preview', after:this.series.after, table});
  }

  get waitingMeta(): RoomMeta | null {
    const m = this.meta;
    return m && this.inLobby && this.choice ? { ...m, table:this.choice.table } : m;
  }

  selectRules(table?: TableOptions): boolean {
    const s = this.series;
    if (!s?.inLobby || !this.canReselect || this.seat !== 0 || this.status !== 'online' || this.choosing ||
        !this.peers.every(Boolean) || (table?.seats ?? 2) !== this.meta?.names.length) return false;
    this.roomPending = this.client.roomCommand({ k:'start', after:s.after, table });
    this.changed();
    return true;
  }

  /* ── actions (lockstep) ──────────────────────────────────── */
  /** Next logged action in log order; null if interrupted (nack of a pending action, or closed). */
  takeAct(): Promise<ActEntry | null> {
    const e = this.acts.shift();
    if (e) return Promise.resolve(e);
    if (this.closed) return Promise.resolve(null);
    return new Promise((resolve) => {
      this.waiter = resolve;
    });
  }

  /** All actions received and not consumed yet (replay at start / resume). */
  drain(): ActEntry[] {
    return this.acts.splice(0);
  }

  /** Includes moves received before the room finished loading its rules. */
  drainTurns(): LogEntry[] {
    return this.turns.splice(0);
  }

  get ready(): boolean { return this.readyFired && !this.closed; }

  /** Wake a pending takeAct() with null. */
  interrupt(): void {
    const w = this.waiter;
    this.waiter = null;
    w?.(null);
  }

  act(a: GameAction): string {
    return this.client.act(a);
  }

  /**
   * A deterministic sync point was reached with this state hash. Sent once per point (a reload replays
   * the log, finds its own earlier report and does not repeat it); compared with the opponent's.
   */
  report(n: number, h: string): void {
    this.mine.set(n, h);
    if (!this.sent.has(n)) {
      this.sent.add(n);
      this.client.sync(n, h);
    }
    this.compare(n);
  }

  /** Leave on purpose: the opponent is told, the ticket is dropped. */
  leave(): void {
    if (this.closed) return;
    this.closed = true;
    OnlineSession.forget();
    this.client.leave();
    this.interrupt();
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.client.close();
    this.interrupt();
  }

  /* ── inbound ─────────────────────────────────────────────── */
  private onEntry(e: LogEntry): void {
    const body = e.body;
    const series = this.series!;
    const before = series.inLobby;
    const votes = series.votes.size;
    if (e.seat === this.seat && this.roomPending === e.cid) this.roomPending = undefined;
    if (!series.accepts(e.seat, body)) {
      this.changed();
      return;
    }
    series.read(e);
    if (body.k === 'lobby' || body.k === 'start') {
      if (!before && series.inLobby) {
        const playing = this.readyFired;
        this.readyFired = false;
        this.interrupt();
        if (playing) this.emit('lobby', undefined);
      } else if (before && !series.inLobby) {
        // Keep a single transport and replay cursor. Every controller reads
        // only its own segment, even on a cold reload many games later.
        this.choice = undefined;
        this.turns.length = this.acts.length = this.desyncs.length = 0;
        this.sent.clear();
        this.flagged.clear();
        this.mine.clear();
        this.theirs.clear();
      }
      this.changed();
      return;
    }
    if (body.k === 'turn' && this.meta?.table) {
      this.turns.push(e);
      this.emit('turn', undefined);
    } else if (body.k === 'act' && (e.seat === 0 || e.seat === 1)) {
      const entry: ActEntry = { seq: e.seq, seat: e.seat, cid: e.cid, a: body.a };
      const w = this.waiter;
      if (w) {
        this.waiter = null;
        w(entry);
      } else this.acts.push(entry);
    } else if (body.k === 'sync') {
      if (e.seat === this.seat) {
        this.sent.add(body.n);
      } else {
        const peers = this.theirs.get(body.n) ?? new Map<number, string>();
        if (!peers.has(e.seat)) peers.set(e.seat, body.h);
        this.theirs.set(body.n, peers);
        this.compare(body.n);
      }
    } else if (body.k === 'bye' && e.seat !== this.seat && !this.left[e.seat]) {
      this.left[e.seat] = true;
      this.emit('bye', e.seat);
    }
    if (!this.readyFired || votes !== series.votes.size) this.changed();
  }

  private compare(n: number): void {
    const a = this.mine.get(n);
    const peers = this.theirs.get(n);
    if (a === undefined || !peers || this.flagged.has(n)) return;
    const b = Array.from(peers.values()).find(h => h !== a);
    if (b === undefined) return;
    this.flagged.add(n);
    this.desyncs.push(n);
    this.emit('desync', { n, mine: a, theirs: b });
  }

  private changed(): void {
    if (!this.inLobby && !this.readyFired && this.client.status === 'online' && this.full && this.caughtUp) {
      if (this.resuming || this.peers.every(Boolean)) {
        this.readyFired = true;
        // first report: the game content itself (n = 0), so two different builds are caught at once
        // A table reports the signature of its ordered draw pool when its rules bind.
        if (!this.meta?.table) this.report(0, this.contentHash);
        this.emit('ready', undefined);
      }
    }
    this.emit('change', undefined);
  }

  on<K extends keyof SessionEvents>(type: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => set.delete(fn as (p: never) => void);
  }

  private emit<K extends keyof SessionEvents>(type: K, payload: SessionEvents[K]): void {
    const set = this.handlers.get(type);
    if (set) for (const fn of [...set]) (fn as Handler<K>)(payload);
  }
}
