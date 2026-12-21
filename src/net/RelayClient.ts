import {
  CLOSE,
  PROTOCOL,
  RELAY_PATH,
  normalizeRoomCode,
  type ClientMsg,
  type EntryBody,
  type ErrorCode,
  type GameAction,
  type LogEntry,
  type Peers,
  type RoomCommand,
  type RulePreview,
  type RoomMeta,
  type ServerMsg,
} from './protocol';
import type { TableAction, TableOptions } from './tableProtocol';

/**
 * Browser side of the online relay.
 *
 * - Delivers every room-log entry exactly once and in order (`entry`), across reconnects.
 * - Reconnects on its own (Vercel closes sockets at the function's max duration, Wi-Fi drops, laptops
 *   sleep) and resumes from its cursor with the seat token.
 * - Keeps unacknowledged appends in an outbox and re-sends the ones that did not land after a reconnect,
 *   so an action is never lost or applied twice (the relay's compare-and-append rejects the duplicate).
 *
 * The client never applies its own actions optimistically: the game advances only from `entry`, which
 * is what keeps both screens identical.
 */

export type RelayStatus = 'idle' | 'connecting' | 'online' | 'reconnecting' | 'closed';

/** Everything needed to resume a seat (e.g. after a page reload): keep it in sessionStorage. */
export interface SeatTicket {
  room: string;
  seat: number;
  token: string;
}

export type FatalCode = ErrorCode | 'replaced' | 'network';

export interface RelayEvents {
  status: RelayStatus;
  /** seat bound; `resumed` = this is a reconnect of the same seat */
  welcome: { ticket: SeatTicket; meta: RoomMeta; peers: Peers; resumed: boolean; length: number };
  entry: LogEntry;
  presence: Peers;
  preview: RulePreview;
  /** an append was refused; `body` is what was refused */
  nack: { cid: string; reason: 'stale' | 'invalid' | 'full'; acts: number; body: EntryBody };
  /** the client stopped for good (bad code, room expired, seat taken by another tab, …) */
  fatal: { code: FatalCode; message: string };
}

type Handler<K extends keyof RelayEvents> = (payload: RelayEvents[K]) => void;
type AppendMsg = Extract<ClientMsg, { type: 'append' }>;

export interface RelayClientOptions {
  /** ws(s):// URL of the relay; default: same origin, RELAY_PATH (or VITE_RELAY_URL) */
  url?: string;
  /** injectable for tests */
  WebSocketImpl?: typeof WebSocket;
}

/** WebSocket.OPEN (kept literal so an injected WebSocket implementation works the same) */
const OPEN = 1;
const PING_MS = 15_000;
/** no frame from the relay for this long → the socket is dead, reconnect */
const WATCHDOG_MS = 40_000;
/** connection attempts before a create / join gives up (resumes retry forever) */
const FIRST_ATTEMPTS = 4;
const FATAL_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>(['bad_version', 'bad_message', 'not_found', 'full', 'wrong_table', 'unauthorized', 'rate_limited']);

export function defaultRelayUrl(): string {
  const override = import.meta.env?.VITE_RELAY_URL as string | undefined;
  if (override) return override;
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}${RELAY_PATH}`;
}

export class RelayClient {
  status: RelayStatus = 'idle';
  reselect = false;
  ticket: SeatTicket | null = null;
  meta: RoomMeta | null = null;
  peers: Peers = [false, false];
  /** entries received so far = next log index (the resume cursor) */
  length = 0;
  /** `act` entries received so far */
  acts = 0;

  private readonly url: string;
  private readonly WS: typeof WebSocket;
  private ws: WebSocket | null = null;
  private first: ClientMsg | null = null;
  private attempts = 0;
  private stopped = false;
  private fatalError: { code: FatalCode; message: string } | null = null;
  private readonly outbox = new Map<string, AppendMsg>();
  /** the outbox is re-sent once the catch-up reached this length (welcome.length) */
  private flushAt: number | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private lastRecv = 0;
  private cidSeq = 0;
  private readonly cidSalt = Math.random().toString(36).slice(2, 8);
  private readonly handlers = new Map<keyof RelayEvents, Set<(p: never) => void>>();

  constructor(opts: RelayClientOptions = {}) {
    this.url = opts.url ?? defaultRelayUrl();
    this.WS = opts.WebSocketImpl ?? WebSocket;
  }

  /* ── public API ───────────────────────────────────────────── */
  on<K extends keyof RelayEvents>(type: K, fn: Handler<K>): () => void {
    let set = this.handlers.get(type);
    if (!set) this.handlers.set(type, (set = new Set()));
    set.add(fn as (p: never) => void);
    return () => set.delete(fn as (p: never) => void);
  }

  /** Open a new room (seat 0). The code arrives with `welcome`. */
  create(name: string, table?: TableOptions): void {
    this.start({ type: 'create', v: PROTOCOL, name, table });
  }

  /** The room chooses the rules, and the server assigns the next available seat. */
  join(room: string, name: string, table: boolean | 'auto' = 'auto'): void {
    this.start({ type: 'join', v: PROTOCOL, room: normalizeRoomCode(room), name, table });
  }

  /** Take a seat back with its ticket; the whole log is replayed from `since` (0 = rebuild the match). */
  resume(ticket: SeatTicket, since = 0): void {
    this.ticket = ticket;
    this.length = since;
    this.start(null);
  }

  get seat(): number | null {
    return this.ticket?.seat ?? null;
  }

  get opponentOnline(): boolean {
    return this.ticket ? this.peers[this.ticket.seat === 0 ? 1 : 0] : false;
  }

  /** Append a game action; returns its client id. It takes effect when it comes back as an `entry`. */
  act(a: GameAction): string {
    // chain on own actions still in flight (e.g. reroll then place) so they keep their order
    let inFlight = 0;
    for (const m of this.outbox.values()) if (m.body.k === 'act') inFlight++;
    return this.append({ k: 'act', a }, this.acts + inFlight);
  }

  turn(action: TableAction): string {
    return this.append({ k: 'turn', action }, this.acts);
  }

  /** A preview never goes into the persistent outbox. */
  preview(choice: RulePreview): void {
    if (this.ws?.readyState === OPEN) this.ws.send(JSON.stringify(choice));
  }

  roomCommand(command: RoomCommand): string { return this.append(command); }

  /** Report the state hash after the first `n` actions (desync detection). */
  sync(n: number, h: string): string {
    return this.append({ k: 'sync', n, h });
  }

  /** Leave on purpose: tells the opponent, then closes. */
  leave(): void {
    if (this.ws?.readyState === OPEN && this.ticket) {
      this.ws.send(JSON.stringify({ type: 'append', cid: this.newCid(), body: { k: 'bye' } } satisfies AppendMsg));
    }
    this.close();
  }

  close(): void {
    this.stopped = true;
    this.clearTimers();
    const ws = this.ws;
    this.ws = null;
    ws?.close(1000, 'bye');
    this.setStatus('closed');
  }

  /** Test hook: drop the socket as a network failure would (the client reconnects). */
  dropConnection(): void {
    this.ws?.close(4999, 'test drop');
  }

  /* ── connection ───────────────────────────────────────────── */
  private start(first: ClientMsg | null): void {
    if (this.status !== 'idle') throw new Error('RelayClient: already started');
    this.first = first;
    this.connect();
  }

  private connect(): void {
    this.clearTimers();
    this.attempts++;
    this.setStatus(this.ticket && this.meta ? 'reconnecting' : 'connecting');
    let ws: WebSocket;
    try {
      ws = new this.WS(this.url);
    } catch (err) {
      return this.stop('network', err instanceof Error ? err.message : 'cannot open WebSocket');
    }
    this.ws = ws;
    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.lastRecv = Date.now();
      const hello: ClientMsg | null = this.ticket
        ? { type: 'hello', v: PROTOCOL, room: this.ticket.room, token: this.ticket.token, since: this.length }
        : this.first;
      if (hello) ws.send(JSON.stringify(hello));
      this.pingTimer = setInterval(() => this.heartbeat(ws), PING_MS);
    };
    ws.onmessage = (ev: MessageEvent) => {
      if (this.ws !== ws || typeof ev.data !== 'string') return;
      this.lastRecv = Date.now();
      let msg: ServerMsg;
      try {
        msg = JSON.parse(ev.data) as ServerMsg;
      } catch {
        return;
      }
      this.onMessage(ws, msg);
    };
    ws.onclose = (ev: CloseEvent) => {
      if (this.ws !== ws) return;
      this.ws = null;
      this.onSocketClosed(ev.code);
    };
    ws.onerror = () => undefined; // onclose follows
  }

  private heartbeat(ws: WebSocket): void {
    if (this.ws !== ws) return;
    if (Date.now() - this.lastRecv > WATCHDOG_MS) {
      ws.close(4000, 'watchdog');
      return;
    }
    if (ws.readyState === OPEN) ws.send('{"type":"ping"}');
  }

  private onSocketClosed(code: number): void {
    this.clearTimers();
    if (this.stopped) return;
    if (this.fatalError) return this.stop(this.fatalError.code, this.fatalError.message);
    if (code === CLOSE.replaced) return this.stop('replaced', 'this seat was opened in another tab or device');
    if (!this.ticket && this.attempts >= FIRST_ATTEMPTS) return this.stop('network', 'relay unreachable');
    // exponential backoff with jitter: 0.5 s, 1 s, 2 s, 4 s … capped at 10 s
    const base = Math.min(10_000, 500 * 2 ** Math.min(this.attempts - 1, 5));
    this.setStatus(this.ticket && this.meta ? 'reconnecting' : 'connecting');
    this.retryTimer = setTimeout(() => this.connect(), base * (0.75 + Math.random() * 0.5));
  }

  private stop(code: FatalCode, message: string): void {
    if (this.stopped) return;
    this.stopped = true;
    this.clearTimers();
    this.ws?.close(1000);
    this.ws = null;
    this.setStatus('closed');
    this.emit('fatal', { code, message });
  }

  private clearTimers(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    if (this.pingTimer) clearInterval(this.pingTimer);
    this.retryTimer = this.pingTimer = null;
  }

  /* ── inbound ──────────────────────────────────────────────── */
  private onMessage(ws: WebSocket, msg: ServerMsg): void {
    switch (msg.type) {
      case 'welcome': {
        const resumed = this.meta !== null;
        this.ticket = { room: msg.meta.code, seat: msg.seat, token: msg.token };
        this.meta = msg.meta;
        this.reselect = !!msg.reselect;
        this.attempts = 0;
        this.peers = msg.peers;
        this.flushAt = msg.length;
        this.setStatus('online');
        this.emit('welcome', { ticket: this.ticket, meta: msg.meta, peers: msg.peers, resumed, length: msg.length });
        this.emit('presence', msg.peers);
        this.maybeFlush(ws);
        return;
      }
      case 'entries':
        for (const e of msg.entries) {
          if (e.seq < this.length) continue; // duplicate after a resume
          if (e.seq > this.length) {
            ws.close(4000, 'gap'); // cannot happen with a healthy relay: resync from the cursor
            return;
          }
          this.length++;
          if (e.body.k === 'act' || e.body.k === 'turn') this.acts++;
          if (e.seat === this.seat) this.outbox.delete(e.cid);
          this.emit('entry', e);
        }
        this.maybeFlush(ws);
        return;
      case 'ack':
        this.outbox.delete(msg.cid);
        return;
      case 'nack': {
        const sent = this.outbox.get(msg.cid);
        this.outbox.delete(msg.cid);
        if (sent) this.emit('nack', { cid: msg.cid, reason: msg.reason, acts: msg.acts, body: sent.body });
        return;
      }
      case 'preview':
        this.emit('preview',msg);
        break;
      case 'presence':
        this.peers = msg.peers;
        if (this.meta && msg.names) this.meta = { ...this.meta, names: msg.names };
        this.emit('presence', msg.peers);
        return;
      case 'error':
        // 'server' is transient (the relay closes, we reconnect); the rest would fail again
        if (FATAL_CODES.has(msg.code)) this.fatalError = { code: msg.code, message: msg.message };
        return;
      case 'pong':
        return;
    }
  }

  /* ── outbound ─────────────────────────────────────────────── */
  private append(body: EntryBody, expect?: number): string {
    const cid = this.newCid();
    const msg: AppendMsg = expect === undefined ? { type: 'append', cid, body } : { type: 'append', cid, expect, body };
    this.outbox.set(cid, msg);
    if (this.status === 'online' && this.flushAt === null && this.ws?.readyState === OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
    return cid;
  }

  /** After (re)binding: once the catch-up is in, send whatever the log does not contain yet. */
  private maybeFlush(ws: WebSocket): void {
    if (this.flushAt === null || this.length < this.flushAt || ws.readyState !== OPEN) return;
    this.flushAt = null;
    for (const msg of this.outbox.values()) ws.send(JSON.stringify(msg));
  }

  private newCid(): string {
    return `${this.cidSalt}${(++this.cidSeq).toString(36)}`;
  }

  private setStatus(s: RelayStatus): void {
    if (s === this.status) return;
    this.status = s;
    this.emit('status', s);
  }

  private emit<K extends keyof RelayEvents>(type: K, payload: RelayEvents[K]): void {
    const set = this.handlers.get(type);
    if (set) for (const fn of [...set]) (fn as Handler<K>)(payload);
  }
}
