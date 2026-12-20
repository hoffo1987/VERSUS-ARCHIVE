import { EventEmitter } from 'node:events';
import { LOG_MAX, type LogEntry, type Peers, type RoomMeta, type StoredEntry } from '../../src/net/protocol.js';
import { PRESENCE_TTL_MS, ROOM_TTL_MS, parseEvent, type AppendResult, type Heartbeat, type RelayStore, type RoomEvent, type RoomRecord } from './store.js';

interface MemRoom {
  meta: RoomMeta;
  seats: (string | null)[];
  acts: number;
  /** entries as JSON, exactly like the Redis list */
  log: string[];
  expires: number;
  online: ({ conn: string; until: number } | null)[];
}

/**
 * Single-process store for `npm run dev` / `vite preview` and the relay tests. Same semantics as
 * RedisStore (TTL, compare-and-append, newest-socket-wins presence), events go through JSON so the
 * wire shapes are exercised too. Not for deployment: two function instances would not share it.
 */
export class MemoryStore implements RelayStore {
  private readonly rooms = new Map<string, MemRoom>();
  private readonly bus = new EventEmitter();

  constructor() {
    this.bus.setMaxListeners(0);
  }

  private room(code: string): MemRoom | null {
    const r = this.rooms.get(code);
    if (!r) return null;
    if (r.expires < Date.now()) {
      this.rooms.delete(code);
      return null;
    }
    return r;
  }

  async createRoom(meta: RoomMeta, tokenHash0: string): Promise<boolean> {
    if (this.room(meta.code)) return false;
    this.rooms.set(meta.code, {
      meta: { ...meta, names: meta.names.slice() },
      seats: meta.names.map((_, i) => i ? null : tokenHash0),
      acts: 0,
      log: [],
      expires: Date.now() + ROOM_TTL_MS,
      online: meta.names.map(() => null),
    });
    return true;
  }

  async claimSeat(code: string, tokenHash: string, name: string): Promise<number | 'full' | 'missing'> {
    const r = this.room(code);
    if (!r) return 'missing';
    const i = r.seats.indexOf(null);
    if (i < 0) return 'full';
    r.seats[i] = tokenHash;
    r.meta.names[i] = name;
    r.expires = Date.now() + ROOM_TTL_MS;
    return i;
  }

  async getRoom(code: string): Promise<RoomRecord | null> {
    const r = this.room(code);
    if (!r) return null;
    return { meta: { ...r.meta, names: [...r.meta.names] }, seats: [...r.seats], acts: r.acts, length: r.log.length };
  }

  async append(code: string, entry: StoredEntry, expect: number | null): Promise<AppendResult> {
    const r = this.room(code);
    if (!r) return { ok: false, reason: 'missing', acts: 0 };
    if (expect !== null && expect !== r.acts) return { ok: false, reason: 'stale', acts: r.acts };
    if (r.log.length >= LOG_MAX) return { ok: false, reason: 'full', acts: r.acts };
    const json = JSON.stringify(entry);
    r.log.push(json);
    if (expect !== null) r.acts++;
    r.expires = Date.now() + ROOM_TTL_MS;
    const seq = r.log.length - 1;
    this.emit(code, `{"e":"entry","seq":${seq},"entry":${json}}`);
    return { ok: true, seq, acts: r.acts };
  }

  async read(code: string, from: number): Promise<LogEntry[]> {
    const r = this.room(code);
    if (!r) return [];
    return r.log.slice(from).map((json, i) => ({ ...(JSON.parse(json) as StoredEntry), seq: from + i }));
  }

  async claimPresence(code: string, seat: number, conn: string): Promise<void> {
    const r = this.room(code);
    if (r) r.online[seat] = { conn, until: Date.now() + PRESENCE_TTL_MS };
  }

  async heartbeat(code: string, seat: number, conn: string): Promise<Heartbeat | null> {
    const r = this.room(code);
    if (!r) return null;
    const now = Date.now();
    const cur = r.online[seat];
    const owned = !(cur && cur.until >= now && cur.conn !== conn);
    if (owned) r.online[seat] = { conn, until: now + PRESENCE_TTL_MS };
    return { owned, length: r.log.length, peers: r.online.map((other) => !!other && other.until >= now) };
  }

  async clearPresence(code: string, seat: number, conn: string): Promise<boolean> {
    const r = this.room(code);
    if (!r || r.online[seat]?.conn !== conn) return false;
    r.online[seat] = null;
    return true;
  }

  async presence(code: string): Promise<Peers> {
    const r = this.room(code);
    const now = Date.now();
    return r?.online.map((peer) => !!peer && peer.until >= now) ?? [];
  }

  async publish(code: string, ev: RoomEvent): Promise<void> {
    this.emit(code, JSON.stringify(ev));
  }

  async subscribe(code: string, listener: (ev: RoomEvent) => void): Promise<() => void> {
    const fn = (raw: string): void => {
      const ev = parseEvent(raw);
      if (ev) listener(ev);
    };
    this.bus.on(code, fn);
    return () => this.bus.off(code, fn);
  }

  async close(): Promise<void> {
    this.bus.removeAllListeners();
  }

  /** async delivery, like a pub/sub round trip (never re-enters the caller) */
  private emit(code: string, raw: string): void {
    queueMicrotask(() => this.bus.emit(code, raw));
  }
}
