import type { Server } from 'node:http';
import type { Plugin } from 'vite';
import { RELAY_PATH } from '../../src/net/protocol.js';
import { createStore } from './createStore.js';
import { attachRelay } from './relay.js';

/**
 * Serve the relay from `npm run dev` and `npm run preview` at the same path Vercel uses, so the client
 * needs no configuration and two browser tabs (or two machines on the LAN) can play online locally.
 * Uses MemoryStore unless REDIS_URL is set.
 */
export function relayPlugin(): Plugin {
  const attach = (httpServer: unknown, label: string): void => {
    if (!httpServer) return; // middleware mode: the host server owns the sockets
    const server = httpServer as Server;
    const store = createStore(process.env);
    const relay = attachRelay(server, store, { path: RELAY_PATH, log: (line) => console.log(`  [relay:${label}] ${line}`) });
    server.once('close', () => void relay.close().then(() => store.close()));
  };
  return {
    name: 'versus-relay',
    configureServer(server) {
      attach(server.httpServer, 'dev');
    },
    configurePreviewServer(server) {
      attach(server.httpServer, 'preview');
    },
  };
}
