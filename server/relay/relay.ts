import type { IncomingMessage, Server } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import {
  CLOSE,
  MESSAGE_MAX,
  PROTOCOL,
  type ClientMsg,
  type ErrorCode,
  type LogEntry,
  type Peers,
  type RoomMeta,
  type RulePreview,
  type ServerMsg,
  type StoredEntry,
} from '../../src/net/protocol.js';
import { RoomSeries } from '../../src/net/RoomSeries.js';
import type { RelayStore, RoomEvent } from './store.js';
import { clientMsg, hashToken, newConnId, newRoomCode, newSeed, newToken, rawCid } from './validate.js';

export interface RelayOptions {
  /** Only upgrade requests on this path (needed when sharing a server, e.g. with Vite's HMR socket). */
  path?: string;
  log?: (line: string) => void;
}

export interface Relay {
  readonly wss: WebSocketServer;
  /** open sockets on this instance */
  readonly size: number;
  close(): Promise<void>;
}

/** No create / join / hello within this window → close. */
const HANDSHAKE_MS = 10_000;
/** Clients ping every 15 s (≤ 60 s in a throttled background tab); silent longer = dead (half-open TCP). */
const IDLE_MS = 90_000;
/** Flood guard: at most RATE_MAX frames per RATE_WINDOW_MS. */
const RATE_WINDOW_MS = 10_000;
const RATE_MAX = 120;
/** Catch-up is sent in frames of at most this many entries. */
const CHUNK = 200;

const pathOf = (url: string | undefined): string => (url ?? '/').split('?')[0]!.replace(/\/+$/, '') || '/';
const peersKey = (p: Peers): string => p.map(Number).join('');

/**
 * Attach the VERSUS // ARCHIVE relay to an HTTP server (Vercel Function, Vite dev/preview, plain Node).
 * The relay is stateless apart from open sockets: rooms, logs and presence live in `store`, and entries
 * fan out through the store's pub/sub, so any number of instances can serve one room.
 */
export function attachRelay(server: Server, store: RelayStore, opts: RelayOptions = {}): Relay {
  const log = opts.log ?? ((line: string) => console.log(`[relay] ${line}`));
  const wss = new WebSocketServer({ noServer: true, maxPayload: MESSAGE_MAX, perMessageDeflate: false });
  const sessions = new Set<Session>();
  const path = opts.path ? pathOf(opts.path) : null;

  const onUpgrade = (req: IncomingMessage, socket: Duplex, head: Buffer): void => {
    if (path && pathOf(req.url) !== path) return; // someone else's upgrade (e.g. Vite HMR)
    wss.handleUpgrade(req, socket, head, (ws) => {
      const s = new Session(ws, store, log, () => sessions.delete(s));
      sessions.add(s);
    });
  };
  server.on('upgrade', onUpgrade);

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const s of sessions) if (now - s.lastSeen > IDLE_MS) s.terminate();
  }, IDLE_MS / 4);
  sweep.unref();

  return {
    wss,
    get size() {
      return sessions.size;
    },
    async close() {
      clearInterval(sweep);
      server.off('upgrade', onUpgrade);
      for (const s of sessions) s.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
    },
  };
}

/** One socket. All work is serialized on a promise chain, so the session never interleaves store calls. */
class Session {
  readonly conn = newConnId();
  lastSeen = Date.now();
  private code: string | null = null;
  private seat: number | null = null;
  private series!: RoomSeries;
  private choice?: RulePreview;
  /** next log index this socket has not received yet */
  private next = 0;
  private peers = '';
  private names: string[] = ['', ''];
  private unsub: (() => void) | null = null;
  private chain: Promise<void> = Promise.resolve();
  private closed = false;
  private readonly handshake: NodeJS.Timeout;
  private rateStart = Date.now();
  private rateCount = 0;

  constructor(
    private readonly ws: WebSocket,
    private readonly store: RelayStore,
    private readonly log: (line: string) => void,
    private readonly onGone: () => void,
  ) {
    this.handshake = setTimeout(() => {
      if (this.code === null) this.end(CLOSE.handshakeTimeout, 'handshake timeout');
    }, HANDSHAKE_MS);
    ws.on('message', (data, isBinary) => this.onFrame(data, isBinary));
    ws.on('close', () => this.onClose());
    ws.on('error', () => undefined); // 'close' follows
  }

  /* ── plumbing ─────────────────────────────────────────────── */
  private enqueue(task: () => Promise<void>): void {
    this.chain = this.chain.then(task).catch((err: unknown) => {
      this.log(`session ${this.conn} ${this.code ?? '-'}: ${err instanceof Error ? err.message : String(err)}`);
      this.fail('server', 'relay storage unavailable, reconnect');
    });
  }

  private send(msg: ServerMsg): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  private end(code: number, reason: string): void {
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) this.ws.close(code, reason);
  }

  /** Fatal: tell the client why, then close. */
  private fail(code: ErrorCode, message: string): void {
    this.send({ type: 'error', code, message });
    this.end(CLOSE.rejected, code);
  }

  terminate(): void {
    this.ws.terminate();
  }

  /* ── inbound ──────────────────────────────────────────────── */
  private onFrame(data: RawData, isBinary: boolean): void {
    this.lastSeen = Date.now();
    if (this.lastSeen - this.rateStart > RATE_WINDOW_MS) {
      this.rateStart = this.lastSeen;
      this.rateCount = 0;
    }
    if (++this.rateCount > RATE_MAX) return this.fail('rate_limited', 'too many messages');
    if (isBinary) return this.fail('bad_message', 'text frames only');
    const raw = Array.isArray(data) ? Buffer.concat(data).toString('utf8') : Buffer.from(data as ArrayBuffer).toString('utf8');
    const msg = clientMsg(raw);
    if (msg) return this.enqueue(() => this.handle(msg));
    // a malformed append is refused on its own (the client drops it); anything else is a broken client
    const cid = this.code !== null ? rawCid(raw) : null;
    if (cid) this.send({ type: 'nack', cid, reason: 'invalid', acts: -1 });
    else this.fail('bad_message', 'malformed message');
  }

  private async handle(msg: ClientMsg): Promise<void> {
    if (this.closed) return;
    if (msg.type === 'ping') return this.ping();
    if (msg.type === 'preview') {
      if (this.code !== null && this.seat === 0 && this.series.accepts(0, {k:'start', after:msg.after, table:msg.table})) {
        this.choice = msg;
        await this.store.publish(this.code,{ e:'preview', choice:msg });
      }
      return;
    }
    if (msg.type === 'append') {
      if (this.code === null) return this.fail('bad_message', 'append before handshake');
      return this.append(msg.cid, msg.expect ?? null, msg.body);
    }
    if (this.code !== null) return this.fail('bad_message', 'already in a room');
    if (msg.v !== PROTOCOL) return this.fail('bad_version', `relay speaks protocol ${PROTOCOL}, client ${msg.v}`);

    if (msg.type === 'create') {
      const token = newToken();
      for (let attempt = 0; attempt < 8; attempt++) {
        const names = Array.from({ length: msg.table?.seats ?? 2 }, (_, i) => i ? '' : msg.name);
        const meta: RoomMeta = { code: newRoomCode(), v: PROTOCOL, seed: newSeed(), created: Date.now(), names, table: msg.table };
        if (await this.store.createRoom(meta, hashToken(token))) return this.bind(meta.code, 0, token, 0);
      }
      return this.fail('server', 'no free room code, retry');
    }

    const room = await this.store.getRoom(msg.room);
    if (!room) return this.fail('not_found', `room ${msg.room} does not exist or expired`);
    if (room.meta.v !== PROTOCOL) return this.fail('bad_version', 'room was created by another protocol version');

    if (msg.type === 'join') {
      if (msg.table !== 'auto' && !!room.meta.table !== !!msg.table) return this.fail('wrong_table', 'different room format');
      const token = newToken();
      const r = await this.store.claimSeat(msg.room, hashToken(token), msg.name);
      if (r === 'missing') return this.fail('not_found', `room ${msg.room} does not exist or expired`);
      if (r === 'full') return this.fail('full', `room ${msg.room} has no free seats`);
      return this.bind(msg.room, r, token, 0);
    }

    // hello: resume a seat with its token
    const hash = hashToken(msg.token);
    const seat = room.seats.indexOf(hash);
    if (seat < 0) return this.fail('unauthorized', 'invalid seat token');
    return this.bind(msg.room, seat, msg.token, Math.min(msg.since, room.length));
  }

  /** Take `seat` of room `code` on this socket, then replay the log from `since`. */
  private async bind(code: string, seat: number, token: string, since: number): Promise<void> {
    clearTimeout(this.handshake);
    this.code = code;
    this.seat = seat;
    // subscribe first: everything appended from now on is either in the read below or delivered live
    this.unsub = await this.store.subscribe(code, (ev) => this.onEvent(ev));
    await this.store.claimPresence(code, seat, this.conn);
    const room = await this.store.getRoom(code);
    if (!room) return this.fail('not_found', `room ${code} expired`);
    this.series = new RoomSeries(room.meta);
    // A resumed socket starts after its cursor. Rebuild the rules for the
    // skipped prefix too, including a possible switch between log types.
    if (since) {
      for (const entry of await this.store.read(code, 0)) {
        if (entry.seq >= since) break;
        this.series.read(entry);
      }
    }
    const peers = await this.store.presence(code, room.meta.names.length);
    this.peers = peersKey(peers);
    this.names = room.meta.names;
    this.send({ type: 'welcome', reselect: true, seat, token, meta: room.meta, peers, acts: room.acts, length: room.length });
    this.next = since;
    await this.catchUp();
    // older sockets of this seat (any instance) close themselves; the opponent learns we are here
    await this.store.publish(code, { e: 'claim', seat, conn: this.conn });
    await this.store.publish(code, { e: 'presence' });
    this.log(`${code} seat ${seat} bound (${this.conn}, since ${since})`);
  }

  private async append(cid: string, expect: number | null, body: StoredEntry['body']): Promise<void> {
    if (!this.series.accepts(this.seat!,body)) {
      this.send({ type: 'nack', cid, reason: 'invalid', acts: -1 });
      return;
    }
    const entry: StoredEntry = { seat: this.seat!, ts: Date.now(), cid, body };
    const r = await this.store.append(this.code!, entry, expect);
    if (r.ok) return this.send({ type: 'ack', cid, seq: r.seq });
    if (r.reason === 'missing') return this.fail('not_found', 'room expired');
    this.send({ type: 'nack', cid, reason: r.reason, acts: r.acts });
  }

  private async ping(): Promise<void> {
    if (this.code === null) return this.send({ type: 'pong' });
    const hb = await this.store.heartbeat(this.code, this.seat!, this.conn, this.names.length);
    if (!hb) return this.fail('not_found', 'room expired');
    if (!hb.owned) return this.end(CLOSE.replaced, 'seat taken by a newer connection');
    if (hb.length > this.next) await this.catchUp(); // a pub/sub message was lost: heal from the log
    // A missed join notification must not leave the host waiting for names indefinitely.
    // Once a seat has a name it is immutable, so live games need no extra read here.
    const missingName = hb.peers.some((online, i) => online && !this.names[i]);
    this.sendPresence(hb.peers, missingName ? (await this.store.getRoom(this.code))?.meta.names : undefined);
    this.send({ type: 'pong' });
  }

  /* ── outbound ─────────────────────────────────────────────── */
  private onEvent(ev: RoomEvent): void {
    if (this.closed) return;
    switch (ev.e) {
      case 'entry':
        return this.enqueue(() => this.deliver(ev.seq, ev.entry));
      case 'presence':
        // presence changes are rare (join / leave): re-read the names too, the guest's arrives this way
        return this.enqueue(async () => {
          const [peers, room] = await Promise.all([this.store.presence(this.code!, this.names.length), this.store.getRoom(this.code!)]);
          this.sendPresence(peers, room?.meta.names);
        });
      case 'preview':
        if (this.seat !== 0 && this.series?.inLobby && this.series.after === ev.choice.after) this.send(ev.choice);
        return;
      case 'claim':
        // Synchronise the selection even when the guest reloads fast enough
        // that no offline/online change is visible to the other players.
        if (ev.seat && this.seat === 0 && this.choice && this.series.inLobby && this.series.after === this.choice.after) {
          const choice = this.choice;
          this.enqueue(() => this.store.publish(this.code!,{ e:'preview', choice }));
        }
        if (ev.seat === this.seat && ev.conn !== this.conn) this.end(CLOSE.replaced, 'seat taken by a newer connection');
        return;
    }
  }

  private async deliver(seq: number, entry: StoredEntry): Promise<void> {
    if (seq < this.next) return; // already sent by a catch-up
    if (seq > this.next) return this.catchUp(); // gap: read it from the log instead
    this.series.read({ ...entry, seq });
    this.send({ type: 'entries', from: seq, entries: [{ ...entry, seq }] });
    this.next = seq + 1;
  }

  private async catchUp(): Promise<void> {
    const entries: LogEntry[] = await this.store.read(this.code!, this.next);
    for (let i = 0; i < entries.length; i += CHUNK) {
      const part = entries.slice(i, i + CHUNK);
      for (const entry of part) this.series.read(entry);
      this.send({ type: 'entries', from: part[0]!.seq, entries: part });
    }
    this.next += entries.length;
  }

  private sendPresence(peers: Peers, names = this.names): void {
    const key = peersKey(peers);
    if (key === this.peers && names.every((name, i) => name === this.names[i])) return;
    this.peers = key;
    this.names = names;
    this.send({ type: 'presence', peers, names });
  }

  /* ── teardown ─────────────────────────────────────────────── */
  private onClose(): void {
    if (this.closed) return;
    this.closed = true;
    clearTimeout(this.handshake);
    this.onGone();
    // queued behind any in-flight bind, so it always sees the final room / seat
    this.chain = this.chain
      .then(async () => {
        this.unsub?.();
        this.unsub = null;
        if (this.code === null || this.seat === null) return;
        if (await this.store.clearPresence(this.code, this.seat, this.conn)) {
          await this.store.publish(this.code, { e: 'presence' });
        }
      })
      .catch(() => undefined);
  }
}
