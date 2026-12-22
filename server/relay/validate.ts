import { createHash, randomBytes, randomInt } from 'node:crypto';
import { parseAction, parseTable } from '../../src/net/tableProtocol.js';
import {
  NAME_MAX,
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isRoomCode,
  normalizeRoomCode,
  type ClientMsg,
  type EntryBody,
  type GameAction,
} from '../../src/net/protocol.js';

/* ── identifiers ──────────────────────────────────────────────────────────── */
export function newRoomCode(): string {
  let s = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i++) s += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
  return s;
}

/** Seat token: 144 random bits, URL-safe. Only its hash is stored. */
export const newToken = (): string => randomBytes(18).toString('base64url');
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
export const newConnId = (): string => randomBytes(9).toString('base64url');
/** Room seed: uniform 32-bit, drawn by the relay. */
export const newSeed = (): number => randomBytes(4).readUInt32LE(0);

/** `cid` of a frame that failed validation, so the relay can nack it instead of dropping the socket. */
export function rawCid(raw: string): string | null {
  const m = /"cid"\s*:\s*"([A-Za-z0-9_-]{1,24})"/.exec(raw);
  return m ? m[1]! : null;
}

/* ── message validation (the relay trusts nothing it receives) ────────────── */
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isSlot = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 6;
const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= 1_000_000;

/** Player name: printable, trimmed, at most NAME_MAX characters; empty → fallback. */
export function cleanName(x: unknown, fallback: string): string {
  if (typeof x !== 'string') return fallback;
  const s = [...x.replace(/[\u0000-\u001f\u007f-\u009f]/g, '').trim()].slice(0, NAME_MAX).join('');
  return s || fallback;
}

function action(x: unknown): GameAction | null {
  if (!isObj(x)) return null;
  switch (x.t) {
    case 'place':
      return isSlot(x.slot) ? { t: 'place', slot: x.slot } : null;
    case 'reroll':
      return { t: 'reroll' };
    case 'swap':
      return isSlot(x.a) && isSlot(x.b) && x.a !== x.b ? { t: 'swap', a: x.a, b: x.b } : null;
    case 'pass':
      return { t: 'pass' };
    case 'rematch':
      return { t: 'rematch' };
    case 'withdraw':
      return { t: 'withdraw' };
    default:
      return null;
  }
}

export function entryBody(x: unknown): EntryBody | null {
  if (!isObj(x)) return null;
  if (x.k === 'turn') {
    const action = parseAction(x.action);
    return action ? { k: 'turn', action } : null;
  }
  if (x.k === 'act') {
    const a = action(x.a);
    return a ? { k: 'act', a } : null;
  }
  if (x.k === 'lobby' && isCount(x.after) && typeof x.yes === 'boolean') {
    return { k: 'lobby', after: x.after, yes: x.yes };
  }
  if (x.k === 'start' && isCount(x.after)) {
    if (x.table === undefined) return { k: 'start', after: x.after };
    const table = parseTable(x.table);
    return table && table.seats >= 2 ? { k: 'start', after: x.after, table } : null;
  }
  if (x.k === 'sync') {
    return isCount(x.n) && typeof x.h === 'string' && /^[0-9a-z]{1,32}$/.test(x.h) ? { k: 'sync', n: x.n, h: x.h } : null;
  }
  if (x.k === 'bye') return { k: 'bye' };
  return null;
}

/**
 * Parse one client frame. Returns the normalized message, or null if it is malformed.
 * Rebuilding every field (instead of passing the parsed object on) keeps unknown keys out of the log.
 */
export function clientMsg(raw: string): ClientMsg | null {
  let x: unknown;
  try {
    x = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isObj(x)) return null;
  switch (x.type) {
    case 'create': {
      if (!isCount(x.v)) return null;
      const name = cleanName(x.name, 'P1');
      if (x.table === undefined) return { type: 'create', v: x.v, name };
      const table = parseTable(x.table);
      return table && table.seats >= 2 ? { type: 'create', v: x.v, name, table } : null;
    }
    case 'join': {
      const room = typeof x.room === 'string' ? normalizeRoomCode(x.room) : '';
      if (x.table !== undefined && typeof x.table !== 'boolean' && x.table !== 'auto') return null;
      return isCount(x.v) && isRoomCode(room) ? { type: 'join', v: x.v, room, name: cleanName(x.name, 'P2'), table: x.table ?? false } : null;
    }
    case 'hello': {
      const room = typeof x.room === 'string' ? normalizeRoomCode(x.room) : '';
      const ok = isCount(x.v) && isRoomCode(room) && typeof x.token === 'string' && x.token.length <= 64 && isCount(x.since);
      return ok ? { type: 'hello', v: x.v as number, room, token: x.token as string, since: x.since as number } : null;
    }
    case 'append': {
      if (typeof x.cid !== 'string' || !/^[A-Za-z0-9_-]{1,24}$/.test(x.cid)) return null;
      const body = entryBody(x.body);
      if (!body) return null;
      // actions must say how many actions their author had seen; sync / bye are unordered
      if (body.k === 'act' || body.k === 'turn') return isCount(x.expect) ? { type: 'append', cid: x.cid, expect: x.expect, body } : null;
      return { type: 'append', cid: x.cid, body };
    }
    case 'preview': {
      if (!isCount(x.after)) return null;
      if (x.table === undefined) return { type:'preview', after:x.after };
      const table = parseTable(x.table);
      return table && table.seats >= 2 ? { type:'preview', after:x.after, table } : null;
    }
    case 'ping':
      return { type: 'ping' };
    default:
      return null;
  }
}
