import { MemoryStore } from './memoryStore.js';
import { RedisStore } from './redisStore.js';
import type { RelayStore } from './store.js';

/**
 * Pick the store from the environment:
 * - `REDIS_URL` (Vercel Marketplace Redis / Upstash, also `KV_URL`) → RedisStore, shared by every instance;
 * - nothing, outside Vercel → MemoryStore (single process: `npm run dev`, `vite preview`, tests).
 * On Vercel without Redis the relay refuses to start: in-memory rooms would split across instances.
 */
export function createStore(env: Record<string, string | undefined> = process.env): RelayStore {
  const url = env.REDIS_URL || env.KV_URL;
  if (url) return new RedisStore(url);
  if (env.VERCEL) throw new Error('REDIS_URL is not set: connect a Redis database to the project (Vercel → Storage)');
  return new MemoryStore();
}
