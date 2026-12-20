import { RelayClient, type FatalCode, type RelayClientOptions, type RelayStatus, type SeatTicket } from './RelayClient';
import type { GameAction, LogEntry, Peers, RoomMeta, Seat } from './protocol';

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
  /** the room is full and caught up: the match can start (fires once) */
  ready: void;
  /** a player left the room on purpose */
  bye: Seat;
  fatal: { code: FatalCode; message: string };
  /** the two clients reported different hashes at the same point (n = 0: different game content) */
  desync: { n: number; mine: string; theirs: string };
  /** one of this client's appends was refused */
  nack: { cid: string; reason: string; a: GameAction | null };
}

type Handler<K extends keyof SessionEvents> = (payload: SessionEvents[K]) => void;

const TICKET_KEY = 'va.online.ticket';

/**
 * The game's view of an online room, on top of RelayClient: a FIFO of logged actions for the lockstep,
 * presence and names for the HUD, desync detection from `sync` entries, and the seat ticket kept in
 * sessionStorage so a reload of the tab resumes the match.
 */
export class OnlineSession {
  readonly client: RelayClient;
  closed = false;
  /** set once the opponent said bye */
  readonly left: [boolean, boolean] = [false, false];
  private readonly acts: ActEntry[] = [];
  private waiter: ((e: ActEntry | null) => void) | null = null;
  /** sync points this seat has already reported (this run, or found in the log after a reload) */
  private readonly sent = new Set<number>();
  private readonly mine = new Map<number, string>();
  private readonly theirs = new Map<number, string>();
  private readonly flagged = new Set<number>();
  /** sync points where the two screens disagreed (0 = different game content) */
  readonly desyncs: number[] = [];
  private welcomeLength = -1;
  private readyFired = false;
  private readonly handlers = new Map<keyof SessionEvents, Set<(p: never) => void>>();

  private constructor(
    private readonly contentHash: string,
    /** a resumed seat starts as soon as it caught up; a fresh room waits for both players online */
    private readonly resuming: boolean,
    opts: RelayClientOptions,
  ) {
    const c = (this.client = new RelayClient(opts));
    c.on('welcome', (w) => {
      this.welcomeLength = w.length;
      try {
        sessionStorage.setItem(TICKET_KEY, JSON.stringify(w.ticket));
      } catch {
        /* storage disabled: no resume after reload */
      }
      this.changed();
    });
    c.on('entry', (e) => this.onEntry(e));
    c.on('presence', () => this.changed());
    c.on('status', () => this.changed());
    c.on('nack', (n) => this.emit('nack', { cid: n.cid, reason: n.reason, a: n.body.k === 'act' ? n.body.a : null }));
    c.on('fatal', (f) => {
      this.closed = true;
      OnlineSession.forget();
      this.interrupt();
      this.emit('fatal', f);
    });
  }

  static create(name: string, contentHash: string, opts: RelayClientOptions = {}): OnlineSession {
    const s = new OnlineSession(contentHash, false, opts);
    s.client.create(name);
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
      const raw = sessionStorage.getItem(TICKET_KEY);
      const t = raw ? (JSON.parse(raw) as SeatTicket) : null;
      return t && typeof t.room === 'string' && (t.seat === 0 || t.seat === 1) && typeof t.token === 'string' ? t : null;
    } catch {
      return null;
    }
  }

  static forget(): void {
    try {
      sessionStorage.removeItem(TICKET_KEY);
    } catch {
      /* ignore */
    }
  }

  /* ── state ───────────────────────────────────────────────── */
  get status(): RelayStatus {
    return this.client.status;
  }
  get seat(): Seat | null {
    const seat = this.client.seat;
    return seat === 0 || seat === 1 ? seat : null;
  }
  get meta(): RoomMeta | null {
    return this.client.meta;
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
  /** both seats are taken */
  get full(): boolean {
    return !!this.meta?.names[1];
  }
  get caughtUp(): boolean {
    return this.welcomeLength >= 0 && this.client.length >= this.welcomeLength;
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
    if (e.seat !== 0 && e.seat !== 1) return;
    const body = e.body;
    if (body.k === 'act') {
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
        this.theirs.set(body.n, body.h);
        this.compare(body.n);
      }
    } else if (body.k === 'bye' && e.seat !== this.seat && !this.left[e.seat]) {
      this.left[e.seat] = true;
      this.emit('bye', e.seat);
    }
    if (!this.readyFired) this.changed();
  }

  private compare(n: number): void {
    const a = this.mine.get(n);
    const b = this.theirs.get(n);
    if (a === undefined || b === undefined || a === b || this.flagged.has(n)) return;
    this.flagged.add(n);
    this.desyncs.push(n);
    this.emit('desync', { n, mine: a, theirs: b });
  }

  private changed(): void {
    if (!this.readyFired && this.client.status === 'online' && this.full && this.caughtUp) {
      const [a, b] = this.peers;
      if (this.resuming || (a && b)) {
        this.readyFired = true;
        // first report: the game content itself (n = 0), so two different builds are caught at once
        this.report(0, this.contentHash);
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
