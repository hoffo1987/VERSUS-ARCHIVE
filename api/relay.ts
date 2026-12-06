/**
 * Vercel Function: the online relay. Vercel routes WebSocket upgrades on /api/relay to this server
 * (Fluid compute, Node.js runtime). See docs/ONLINE.md for the architecture and setup.
 */
import { createServer } from 'node:http';
import { createStore } from '../server/relay/createStore.js';
import { attachRelay } from '../server/relay/relay.js';

const server = createServer((_req, res) => {
  res.writeHead(426, { 'content-type': 'text/plain; charset=utf-8', upgrade: 'websocket', 'cache-control': 'no-store' });
  res.end('VERSUS // ARCHIVE relay: WebSocket only\n');
});

try {
  attachRelay(server, createStore(process.env));
} catch (err) {
  const reason = err instanceof Error ? err.message : String(err);
  console.error(`[relay] not started: ${reason}`);
  server.on('upgrade', (_req, socket) => socket.end('HTTP/1.1 503 Service Unavailable\r\ncontent-type: text/plain\r\n\r\nrelay not configured\n'));
}

export default server;
