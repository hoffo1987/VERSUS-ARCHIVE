import type { LogEntry, Peers, RoomMeta, RulePreview, StoredEntry } from '../../src/net/protocol.js';

/** Room lifetime, refreshed by every append / seat claim. */
export const ROOM_TTL_MS = 6 * 60 * 60 * 1000;
/**
 * Presence lifetime, refreshed by client pings (every 15 s). Long enough to ride out the 1-per-minute
 * timer throttling browsers apply to background tabs.
 */
export const PRESENCE_TTL_MS = 75_000;

/** Fan-out events on a room's channel (delivered to every relay instance that holds a socket of the room). */
export type RoomEvent =
  | { e: 'entry'; seq: number; entry: StoredEntry }
  | { e: 'presence' }
  | { e: 'preview'; choice: RulePreview }
  /** a seat was bound by connection `conn`: older sockets of that seat close themselves */
  | { e: 'claim'; seat: number; conn: string };

export interface RoomRecord {
  meta: RoomMeta;
  /** sha256 of each seat's token (null = seat free) */
  seats: (string | null)[];
  /** number of `act` entries in the log */
  acts: number;
  /** number of entries in the log */
  length: number;
}

/** Result of a presence heartbeat. */
export interface Heartbeat {
  /** false = another socket owns the seat now (this one must close) */
  owned: boolean;
  /** log length: a socket that delivered less missed a pub/sub message and catches up */
  length: number;
  peers: Peers;
}

export type AppendResult =
  | { ok: true; seq: number; acts: number }
  | { ok: false; reason: 'stale' | 'full' | 'missing'; acts: number };

/**
 * Durable, shared room state. Every method must be atomic on its own: two relay instances can serve
 * the two players of one room. Implementations: MemoryStore (one process: dev, tests) and RedisStore.
 */
export interface RelayStore {
  /** Create a room with seat 0 bound to `tokenHash0`. False if the code is already taken. */
  createRoom(meta: RoomMeta, tokenHash0: string): Promise<boolean>;
  /** Atomically take the next free seat. */
  claimSeat(code: string, tokenHash: string, name: string): Promise<number | 'full' | 'missing'>;
  getRoom(code: string): Promise<RoomRecord | null>;
  /**
   * Append one entry and publish it on the room channel, atomically. `expect` (actions only) must equal
   * the room's action count, else the append is refused as stale. `null` = unordered (sync / bye).
   */
  append(code: string, entry: StoredEntry, expect: number | null): Promise<AppendResult>;
  /** Log entries from index `from` to the end. */
  read(code: string, from: number): Promise<LogEntry[]>;
  /** Mark `seat` online, owned by connection `conn` (overwrites: the newest socket of a seat wins). */
  claimPresence(code: string, seat: number, conn: string): Promise<void>;
  /**
   * Refresh the presence TTL if `conn` still owns the seat (or nobody does), in one round trip that
   * also reports the log length and both seats' presence. Null if the room is gone.
   */
  heartbeat(code: string, seat: number, conn: string, size: number): Promise<Heartbeat | null>;
  /** Clear presence if `conn` still owns it. True if it was cleared. */
  clearPresence(code: string, seat: number, conn: string): Promise<boolean>;
  presence(code: string, size: number): Promise<Peers>;
  publish(code: string, ev: RoomEvent): Promise<void>;
  /**
   * Listen to a room's channel on this instance. Resolves once the subscription is live, so a log read
   * issued afterwards cannot miss an entry: it is either in the read or delivered to the listener.
   * Returns the unsubscribe function.
   */
  subscribe(code: string, listener: (ev: RoomEvent) => void): Promise<() => void>;
  close(): Promise<void>;
}

export function parseEvent(raw: string): RoomEvent | null {
  try {
    const ev = JSON.parse(raw) as RoomEvent;
    return ev && typeof ev === 'object' && typeof ev.e === 'string' ? ev : null;
  } catch {
    return null;
  }
}
