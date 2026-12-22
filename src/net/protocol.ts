/**
 * VERSUS // ARCHIVE — online relay protocol (shared by the browser client and the relay server).
 *
 * The match itself never crosses the wire: every client runs the same deterministic rules from the
 * room's seed, and the relay only keeps an ordered, append-only log of what the players did. A client
 * that (re)connects asks for the log from its cursor and replays it; the state is f(seed, log).
 *
 * Shared protocol files have no browser or Node runtime dependencies.
 */
import type { TableAction, TableOptions } from './tableProtocol.js';

/**
 * Bump on any wire-incompatible change; client and relay must match. Also bumped when the lockstep
 * game rules change (v4 adds configurable tables and simultaneous choices), so clients of an older
 * build are turned away at create/join instead of desyncing mid-match.
 */
export const PROTOCOL = 4;
/** WebSocket endpoint, served by api/relay.ts on Vercel and by the Vite plugin in dev/preview. */
export const RELAY_PATH = '/api/relay';

export type Seat = 0 | 1;
export type Peers = boolean[];

/** Room codes: 5 chars, no 0/O/1/I/L so they can be read out loud. */
export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 5;
export const NAME_MAX = 16;
/** Hard cap on log length. Larger auctions need several hundred entries. Rematches append more. */
export const LOG_MAX = 5000;
/** Largest message the relay accepts, in bytes of JSON. */
export const MESSAGE_MAX = 2048;

/** What a player did. Slots and swap indices are 0-based category slots (0 = PWR … 6 = CAP). */
export type GameAction =
  | { t: 'place'; slot: number }
  | { t: 'reroll' }
  | { t: 'swap'; a: number; b: number }
  | { t: 'pass' }
  /**
   * Start the next match of the room (legal in VICTORY, from either seat). Both clients derive its
   * seed as matchSeed(room seed, match index) and let the previous winner draw first, so no player
   * ever chooses a seed.
   */
  | { t: 'rematch' }
  | { t: 'withdraw' };

/**
 * Body of a log entry.
 * - `act`  — a game action; strictly ordered (compare-and-append on the room's action counter).
 * - `turn` — a table action, including the epoch and decision shared by simultaneous voters.
 * - `lobby` / `start` — unanimous return to the drawers and host selection, without releasing seats.
 * - `sync` — "after my first `n` actions-log entries the state hashes to `h`": desync detection.
 * - `bye`  — the player left the room on purpose (closing the tab is detected by presence instead).
 */
export type RoomCommand = { k: 'lobby'; after: number; yes: boolean } | { k: 'start'; after: number; table?: TableOptions };
export type EntryBody = RoomCommand | { k: 'act'; a: GameAction } | { k: 'turn'; action: TableAction } | { k: 'sync'; n: number; h: string } | { k: 'bye' };

/** A log entry as stored by the relay: who, when, the client's idempotency id, and the body. */
export interface StoredEntry {
  seat: number;
  ts: number;
  cid: string;
  body: EntryBody;
}

/** A log entry as delivered to clients: `seq` is its index in the room log (0-based, gap-free). */
export interface LogEntry extends StoredEntry {
  seq: number;
}

export interface RoomMeta {
  code: string;
  /** protocol the room was created with */
  v: number;
  /** seed of the room's first match, drawn by the relay (rematch k uses matchSeed(seed, k)) */
  seed: number;
  created: number;
  names: string[];
  /** Absent in a classic two-seat room. */
  table?: TableOptions;
}

/* ── client → relay ───────────────────────────────────────────────────────── */
/** The physical drawer currently selected by the host. This is transient:
 * browsing the collection must not consume a turn, log space, or change the seed. */
export type RulePreview = { type: 'preview'; after: number; table?: TableOptions };

export type ClientMsg =
  | RulePreview
  /** open a new room and take seat 0; the relay picks the seed so neither player controls the deck */
  | { type: 'create'; v: number; name: string; table?: TableOptions }
  /** Current clients accept every room. Legacy clients request one log type explicitly. */
  | { type: 'join'; v: number; room: string; name: string; table?: boolean | 'auto' }
  /** resume a seat with its token; the relay replays the log from `since` */
  | { type: 'hello'; v: number; room: string; token: string; since: number }
  /**
   * Append to the room log. `expect` (actions only) is the number of `act` entries the client had seen
   * when it decided: the relay rejects the action as stale if another action landed in between.
   */
  | { type: 'append'; cid: string; expect?: number; body: EntryBody }
  | { type: 'ping' };

/* ── relay → client ───────────────────────────────────────────────────────── */
export type ErrorCode =
  | 'bad_version'
  | 'bad_message'
  | 'not_found'
  | 'full'
  | 'wrong_table'
  | 'unauthorized'
  | 'rate_limited'
  | 'server';

export type ServerMsg =
  | RulePreview
  /** seat bound (after create / join / hello); keep `token` to resume the seat later */
  | { type: 'welcome'; reselect?: boolean; seat: number; token: string; meta: RoomMeta; peers: Peers; acts: number; length: number }
  /** contiguous log entries starting at `from` (catch-up or live) */
  | { type: 'entries'; from: number; entries: LogEntry[] }
  | { type: 'ack'; cid: string; seq: number }
  /** append refused: `stale` (another action landed first; `acts` = current count), `invalid` (acts -1), `full` */
  | { type: 'nack'; cid: string; reason: 'stale' | 'invalid' | 'full'; acts: number }
  /** who is connected, and the seat names (seat 1's name arrives this way when the guest joins) */
  | { type: 'presence'; peers: Peers; names: string[] }
  | { type: 'error'; code: ErrorCode; message: string }
  | { type: 'pong' };

/** WebSocket close codes used by the relay (4000–4999 is the application range). */
export const CLOSE = {
  /** no create/join/hello within the handshake window */
  handshakeTimeout: 4001,
  /** fatal protocol error (see the preceding `error` message) */
  rejected: 4002,
  /** the same seat connected from another socket (newest wins) */
  replaced: 4003,
} as const;

export const normalizeRoomCode = (s: string): string => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');

export const isRoomCode = (s: string): boolean =>
  s.length === ROOM_CODE_LENGTH && [...s].every((ch) => ROOM_CODE_ALPHABET.includes(ch));

/** Seed of match `index` (0 = the room's first match) of a room: a 32-bit integer hash, identical on every client. */
export function matchSeed(roomSeed: number, index: number): number {
  if (index === 0) return roomSeed >>> 0;
  let h = (roomSeed ^ Math.imul(index, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}
