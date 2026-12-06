import { Redis } from 'ioredis';
import { LOG_MAX, type LogEntry, type Peers, type RoomMeta, type Seat, type StoredEntry } from '../../src/net/protocol.js';
import { PRESENCE_TTL_MS, ROOM_TTL_MS, parseEvent, type AppendResult, type Heartbeat, type RelayStore, type RoomEvent, type RoomRecord } from './store.js';

/*
 * Redis layout (the {CODE} hash tag keeps a room's keys in one slot, so the scripts stay cluster-safe):
 *   va:{CODE}        HASH    v, seed, created, n0, n1, h0, h1, acts
 *   va:{CODE}:log    LIST    StoredEntry JSON, index = seq
 *   va:{CODE}:on0/1  STRING  connection id owning the seat's presence (PX = presence TTL)
 *   va:{CODE}:ch     channel RoomEvent JSON (fan-out between relay instances)
 * Every room key expires ROOM_TTL_MS after the last write.
 */
const K = {
  room: (c: string) => `va:{${c}}`,
  log: (c: string) => `va:{${c}}:log`,
  on: (c: string, s: Seat) => `va:{${c}}:on${s}`,
  ch: (c: string) => `va:{${c}}:ch`,
};

const LUA_CREATE = `
if redis.call('EXISTS', KEYS[1]) == 1 then return 0 end
redis.call('HSET', KEYS[1], 'v', ARGV[1], 'seed', ARGV[2], 'created', ARGV[3], 'n0', ARGV[4], 'h0', ARGV[5], 'acts', 0)
redis.call('PEXPIRE', KEYS[1], ARGV[6])
return 1`;

const LUA_CLAIM = `
if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
if redis.call('HEXISTS', KEYS[1], 'h1') == 1 then return 0 end
redis.call('HSET', KEYS[1], 'n1', ARGV[1], 'h1', ARGV[2])
redis.call('PEXPIRE', KEYS[1], ARGV[3])
if redis.call('EXISTS', KEYS[2]) == 1 then redis.call('PEXPIRE', KEYS[2], ARGV[3]) end
return 1`;

// compare-and-append + publish in one atomic step: every instance sees entries in log order
const LUA_APPEND = `
if redis.call('EXISTS', KEYS[1]) == 0 then return {-2, 0} end
local acts = tonumber(redis.call('HGET', KEYS[1], 'acts') or '0')
local ordered = ARGV[1] ~= ''
if ordered and tonumber(ARGV[1]) ~= acts then return {-1, acts} end
if redis.call('LLEN', KEYS[2]) >= tonumber(ARGV[5]) then return {-3, acts} end
local n = redis.call('RPUSH', KEYS[2], ARGV[2])
if ordered then acts = redis.call('HINCRBY', KEYS[1], 'acts', 1) end
redis.call('PEXPIRE', KEYS[1], ARGV[3])
redis.call('PEXPIRE', KEYS[2], ARGV[3])
redis.call('PUBLISH', ARGV[4], '{"e":"entry","seq":' .. (n - 1) .. ',"entry":' .. ARGV[2] .. '}')
return {n - 1, acts}`;

// KEYS: room, own presence, other presence, log → {owned, log length, other online} (-1 = no room)
const LUA_HEARTBEAT = `
if redis.call('EXISTS', KEYS[1]) == 0 then return {-1, 0, 0} end
local cur = redis.call('GET', KEYS[2])
local owned = 1
if cur and cur ~= ARGV[1] then owned = 0 else redis.call('SET', KEYS[2], ARGV[1], 'PX', ARGV[2]) end
return {owned, redis.call('LLEN', KEYS[4]), redis.call('EXISTS', KEYS[3])}`;

const LUA_CLEAR = `
if redis.call('GET', KEYS[1]) == ARGV[1] then redis.call('DEL', KEYS[1]) return 1 end
return 0`;

interface Scripts {
  vaCreate(room: string, v: number, seed: number, created: number, n0: string, h0: string, ttl: number): Promise<number>;
  vaClaim(room: string, log: string, n1: string, h1: string, ttl: number): Promise<number>;
  vaAppend(room: string, log: string, expect: string, json: string, ttl: number, ch: string, max: number): Promise<[number, number]>;
  vaHeartbeat(room: string, on: string, other: string, log: string, conn: string, ttl: number): Promise<[number, number, number]>;
  vaClear(on: string, conn: string): Promise<number>;
}

/**
 * Production store: any Redis reachable over TCP (Vercel Marketplace: Upstash or Redis Cloud, `REDIS_URL`).
 * One command connection per instance plus one subscriber connection opened on first use.
 */
export class RedisStore implements RelayStore {
  private readonly cmd: Redis & Scripts;
  private sub: Redis | null = null;
  /** per channel: local listeners + the pending/acknowledged SUBSCRIBE */
  private readonly channels = new Map<string, { listeners: Set<(ev: RoomEvent) => void>; ready: Promise<unknown> }>();

  constructor(url: string) {
    const r = new Redis(url, { maxRetriesPerRequest: 3, enableAutoPipelining: true });
    r.defineCommand('vaCreate', { numberOfKeys: 1, lua: LUA_CREATE });
    r.defineCommand('vaClaim', { numberOfKeys: 2, lua: LUA_CLAIM });
    r.defineCommand('vaAppend', { numberOfKeys: 2, lua: LUA_APPEND });
    r.defineCommand('vaHeartbeat', { numberOfKeys: 4, lua: LUA_HEARTBEAT });
    r.defineCommand('vaClear', { numberOfKeys: 1, lua: LUA_CLEAR });
    r.on('error', (err) => console.error('[relay] redis:', err.message));
    this.cmd = r as Redis & Scripts;
  }

  async createRoom(meta: RoomMeta, tokenHash0: string): Promise<boolean> {
    const ok = await this.cmd.vaCreate(K.room(meta.code), meta.v, meta.seed, meta.created, meta.names[0], tokenHash0, ROOM_TTL_MS);
    return ok === 1;
  }

  async claimSeat1(code: string, tokenHash1: string, name: string): Promise<'ok' | 'full' | 'missing'> {
    const r = await this.cmd.vaClaim(K.room(code), K.log(code), name, tokenHash1, ROOM_TTL_MS);
    return r === 1 ? 'ok' : r === 0 ? 'full' : 'missing';
  }

  async getRoom(code: string): Promise<RoomRecord | null> {
    const [h, len] = await Promise.all([this.cmd.hgetall(K.room(code)), this.cmd.llen(K.log(code))]);
    if (!h || !h.h0) return null;
    return {
      meta: { code, v: Number(h.v), seed: Number(h.seed), created: Number(h.created), names: [h.n0 ?? '', h.n1 ?? ''] },
      seats: [h.h0 ?? null, h.h1 ?? null],
      acts: Number(h.acts ?? 0),
      length: len,
    };
  }

  async append(code: string, entry: StoredEntry, expect: number | null): Promise<AppendResult> {
    const [seq, acts] = await this.cmd.vaAppend(
      K.room(code),
      K.log(code),
      expect === null ? '' : String(expect),
      JSON.stringify(entry),
      ROOM_TTL_MS,
      K.ch(code),
      LOG_MAX,
    );
    if (seq >= 0) return { ok: true, seq, acts };
    return { ok: false, reason: seq === -1 ? 'stale' : seq === -3 ? 'full' : 'missing', acts };
  }

  async read(code: string, from: number): Promise<LogEntry[]> {
    const raw = await this.cmd.lrange(K.log(code), from, -1);
    return raw.map((json, i) => ({ ...(JSON.parse(json) as StoredEntry), seq: from + i }));
  }

  async claimPresence(code: string, seat: Seat, conn: string): Promise<void> {
    await this.cmd.set(K.on(code, seat), conn, 'PX', PRESENCE_TTL_MS);
  }

  async heartbeat(code: string, seat: Seat, conn: string): Promise<Heartbeat | null> {
    const other: Seat = seat === 0 ? 1 : 0;
    const [owned, length, otherOn] = await this.cmd.vaHeartbeat(
      K.room(code),
      K.on(code, seat),
      K.on(code, other),
      K.log(code),
      conn,
      PRESENCE_TTL_MS,
    );
    if (owned < 0) return null;
    return { owned: owned === 1, length, peers: seat === 0 ? [true, otherOn === 1] : [otherOn === 1, true] };
  }

  async clearPresence(code: string, seat: Seat, conn: string): Promise<boolean> {
    return (await this.cmd.vaClear(K.on(code, seat), conn)) === 1;
  }

  async presence(code: string): Promise<Peers> {
    const [a, b] = await this.cmd.mget(K.on(code, 0), K.on(code, 1));
    return [!!a, !!b];
  }

  async publish(code: string, ev: RoomEvent): Promise<void> {
    await this.cmd.publish(K.ch(code), JSON.stringify(ev));
  }

  async subscribe(code: string, listener: (ev: RoomEvent) => void): Promise<() => void> {
    const name = K.ch(code);
    let ch = this.channels.get(name);
    if (!ch) {
      ch = { listeners: new Set(), ready: this.subscriber().subscribe(name) };
      this.channels.set(name, ch);
      // a failed SUBSCRIBE must not stay cached: the next socket of the room retries
      ch.ready.catch(() => this.channels.get(name) === ch && this.channels.delete(name));
    }
    ch.listeners.add(listener);
    try {
      await ch.ready;
    } catch (err) {
      ch.listeners.delete(listener);
      throw err;
    }
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const cur = this.channels.get(name);
      if (!cur?.listeners.delete(listener) || cur.listeners.size) return;
      this.channels.delete(name);
      void this.sub?.unsubscribe(name).catch(() => undefined);
    };
  }

  async close(): Promise<void> {
    this.channels.clear();
    await Promise.allSettled([this.cmd.quit(), this.sub?.quit()]);
  }

  private subscriber(): Redis {
    if (!this.sub) {
      const sub = this.cmd.duplicate();
      sub.on('error', (err) => console.error('[relay] redis sub:', err.message));
      sub.on('message', (ch: string, raw: string) => {
        const set = this.channels.get(ch)?.listeners;
        if (!set?.size) return;
        const ev = parseEvent(raw);
        if (ev) for (const fn of [...set]) fn(ev);
      });
      this.sub = sub;
    }
    return this.sub;
  }
}
