#!/usr/bin/env node
/**
 * Protocol tests for the online relay, run against the real function entry (api/relay.ts) compiled the
 * way Vercel compiles it (per-file TypeScript → ESM, `.js` specifiers).
 *
 *   node scripts/relay-test.mjs            memory store, one instance
 *   node scripts/relay-test.mjs --redis    local redis-server + TWO relay processes: every test puts the
 *                                          two players on different instances, like Vercel can
 *
 * Needs `redis-server` on PATH for --redis.
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUILD = path.join(root, '.relay-build');
const useRedis = process.argv.includes('--redis');
const children = [];
let failures = 0;

const freePort = () =>
  new Promise((resolve) => {
    const s = createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => resolve(port));
    });
  });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function launch(cmd, args, env, readyRe, label) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd: root, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    children.push(child);
    let out = '';
    const timer = setTimeout(() => reject(new Error(`${label} did not start:\n${out}`)), 15000);
    const onData = (d) => {
      out += d;
      if (readyRe.test(out)) {
        clearTimeout(timer);
        resolve(child);
      }
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('exit', (code) => code && reject(new Error(`${label} exited ${code}:\n${out}`)));
  });
}

/* ── a scripted player: a raw WebSocket with an inbox ─────────────────── */
class Peer {
  constructor(url, name) {
    this.name = name;
    this.inbox = [];
    this.waiters = [];
    this.ws = new WebSocket(url);
    this.closed = new Promise((resolve) => this.ws.addEventListener('close', (e) => resolve(e.code)));
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve);
      this.ws.addEventListener('error', () => reject(new Error(`${name}: cannot connect`)));
    });
    this.ws.addEventListener('message', (e) => {
      const msg = JSON.parse(e.data);
      this.inbox.push(msg);
      for (const w of [...this.waiters]) w();
    });
  }
  async send(obj) {
    await this.opened;
    this.ws.send(typeof obj === 'string' ? obj : JSON.stringify(obj));
  }
  /** first unconsumed message of `type` matching `pred` (waits up to 5 s) */
  next(type, pred = () => true, ms = 5000) {
    return new Promise((resolve, reject) => {
      const check = () => {
        const i = this.inbox.findIndex((m) => m.type === type && pred(m));
        if (i < 0) return false;
        const [m] = this.inbox.splice(i, 1);
        this.waiters = this.waiters.filter((w) => w !== check);
        clearTimeout(timer);
        resolve(m);
        return true;
      };
      const timer = setTimeout(() => {
        this.waiters = this.waiters.filter((w) => w !== check);
        reject(new Error(`${this.name}: no '${type}' within ${ms} ms (inbox: ${JSON.stringify(this.inbox).slice(0, 400)})`));
      }, ms);
      if (!check()) this.waiters.push(check);
    });
  }
  /** all entries received so far, flattened, consumed */
  async entriesUntil(seq) {
    const got = [];
    while (!got.some((e) => e.seq === seq)) got.push(...(await this.next('entries')).entries);
    return got;
  }
  close() {
    this.ws.close();
    return this.closed;
  }
}

async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    console.log(`  ✓ ${name} (${Date.now() - t0} ms)`);
  } catch (err) {
    failures++;
    console.log(`  ✗ ${name}\n      ${err.message}`);
  }
}
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}
const eq = (a, b, msg) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`);

/* ── main ─────────────────────────────────────────────────────────────── */
let redisDir = null;
try {
  console.log(`relay-test · store: ${useRedis ? 'redis (2 instances)' : 'memory (1 instance)'}`);
  rmSync(BUILD, { recursive: true, force: true });
  execFileSync(process.execPath, [path.join(root, 'node_modules/typescript/bin/tsc'), '-p', 'api/tsconfig.json', '--noEmit', 'false', '--outDir', BUILD, '--rootDir', '.'], {
    cwd: root,
    stdio: 'inherit',
  });

  const env = {};
  let redisPort = 0;
  if (useRedis) {
    redisPort = await freePort();
    redisDir = mkdtempSync(path.join(tmpdir(), 'relay-redis-'));
    await launch('redis-server', ['--port', String(redisPort), '--save', '', '--appendonly', 'no', '--dir', redisDir], {}, /Ready to accept connections/, 'redis-server');
    env.REDIS_URL = `redis://127.0.0.1:${redisPort}`;
  }
  const { PROTOCOL } = await import(pathToFileURL(path.join(BUILD, 'src/net/protocol.js')).href);
  const serve = `const { default: s } = await import(${JSON.stringify(pathToFileURL(path.join(BUILD, 'api/relay.js')).href)}); s.listen(Number(process.env.PORT), '127.0.0.1', () => console.log('READY'));`;
  const ports = [await freePort()];
  if (useRedis) ports.push(await freePort());
  for (const [i, port] of ports.entries()) {
    await launch(process.execPath, ['--input-type=module', '-e', serve], { ...env, PORT: String(port) }, /READY/, `relay ${'AB'[i]}`);
  }
  const A = `ws://127.0.0.1:${ports[0]}/api/relay`;
  const B = `ws://127.0.0.1:${ports.at(-1)}/api/relay`;
  const redisCli = (...a) => execFileSync('redis-cli', ['-p', String(redisPort), ...a]).toString().trim();

  /** two players in a fresh room: p0 on instance A, p1 on instance B */
  async function room() {
    const p0 = new Peer(A, 'p0');
    await p0.send({ type: 'create', v: PROTOCOL, name: 'Ann' });
    const w0 = await p0.next('welcome');
    const p1 = new Peer(B, 'p1');
    await p1.send({ type: 'join', v: PROTOCOL, room: w0.meta.code.toLowerCase(), name: 'Bob' });
    const w1 = await p1.next('welcome');
    const pres = await p0.next('presence', (m) => m.peers[0] && m.peers[1]);
    if (pres.names?.[1] !== 'Bob') throw new Error(`host presence should carry the guest's name: ${JSON.stringify(pres)}`);
    return { p0, p1, w0, w1, code: w0.meta.code };
  }

  await test('HTTP GET answers 426 (WebSocket only)', async () => {
    const res = await fetch(A.replace('ws:', 'http:'));
    eq(res.status, 426, 'status');
  });

  await test('create + join: seats, names, shared relay-drawn seed, presence', async () => {
    const { p0, p1, w0, w1 } = await room();
    eq(w0.seat, 0, 'creator seat');
    eq(w1.seat, 1, 'joiner seat');
    assert(/^[A-HJ-NP-Z2-9]{5}$/.test(w0.meta.code), `room code ${w0.meta.code}`);
    eq(w1.meta.names, ['Ann', 'Bob'], 'names');
    eq(w1.meta.seed, w0.meta.seed, 'seed');
    assert(Number.isInteger(w0.meta.seed) && w0.meta.seed >= 0 && w0.meta.seed <= 0xffffffff, 'seed is uint32');
    eq(w1.peers, [true, true], 'joiner peers');
    assert(w0.token !== w1.token && w0.token.length >= 20, 'tokens');
    await Promise.all([p0.close(), p1.close()]);
  });

  await test('actions: ordered compare-and-append, fan-out to both instances, stale nack', async () => {
    const { p0, p1 } = await room();
    await p0.send({ type: 'append', cid: 'a1', expect: 0, body: { k: 'act', a: { t: 'place', slot: 3 } } });
    eq((await p0.next('ack')).seq, 0, 'ack seq');
    for (const p of [p0, p1]) {
      const m = await p.next('entries');
      eq([m.from, m.entries[0].seat, m.entries[0].body], [0, 0, { k: 'act', a: { t: 'place', slot: 3 } }], `${p.name} entry`);
    }
    await p1.send({ type: 'append', cid: 'b1', expect: 0, body: { k: 'act', a: { t: 'reroll' } } });
    const nack = await p1.next('nack');
    eq([nack.cid, nack.reason, nack.acts], ['b1', 'stale', 1], 'stale nack');
    await p1.send({ type: 'append', cid: 'b2', expect: 1, body: { k: 'act', a: { t: 'swap', a: 1, b: 4 } } });
    eq((await p1.next('ack')).seq, 1, 'second ack');
    eq((await p0.next('entries')).entries[0].body.a, { t: 'swap', a: 1, b: 4 }, 'p0 sees swap');
    await p1.next('entries');
    // unordered sync entries need no expect and do not move the action counter
    await p0.send({ type: 'append', cid: 's1', body: { k: 'sync', n: 2, h: 'k3x9' } });
    eq((await p0.next('ack')).seq, 2, 'sync seq');
    await p1.send({ type: 'append', cid: 'b3', expect: 2, body: { k: 'act', a: { t: 'pass' } } });
    eq((await p1.next('ack')).seq, 3, 'act after sync');
    await Promise.all([p0.close(), p1.close()]);
  });

  await test('simultaneous rematch from both seats: exactly one lands', async () => {
    const { p0, p1 } = await room();
    await Promise.all([
      p0.send({ type: 'append', cid: 'r0', expect: 0, body: { k: 'act', a: { t: 'rematch' } } }),
      p1.send({ type: 'append', cid: 'r1', expect: 0, body: { k: 'act', a: { t: 'rematch' } } }),
    ]);
    const res = await Promise.all([p0, p1].map((p) => Promise.race([p.next('ack'), p.next('nack')])));
    eq(res.map((r) => r.type).sort(), ['ack', 'nack'], 'one ack + one nack');
    await Promise.all([p0.close(), p1.close()]);
  });

  await test('invalid append is nacked, socket survives; malformed frame is fatal', async () => {
    const { p0, p1 } = await room();
    await p0.send({ type: 'append', cid: 'bad1', expect: 0, body: { k: 'act', a: { t: 'place', slot: 9 } } });
    eq((await p0.next('nack')).reason, 'invalid', 'nack reason');
    await p0.send({ type: 'ping' });
    await p0.next('pong');
    await p1.send('{"type":"teleport"}');
    eq((await p1.next('error')).code, 'bad_message', 'error code');
    eq(await p1.closed, 4002, 'close code');
    await p0.close();
  });

  await test('reconnect on the other instance resumes from the cursor; old socket is replaced', async () => {
    const { p0, p1, w1, code } = await room();
    await p0.send({ type: 'append', cid: 'a1', expect: 0, body: { k: 'act', a: { t: 'place', slot: 0 } } });
    await p1.entriesUntil(0);
    await p1.close();
    eq((await p0.next('presence')).peers, [true, false], 'p0 sees p1 leave');
    // two entries land while p1 is away
    await p0.send({ type: 'append', cid: 'a2', expect: 1, body: { k: 'act', a: { t: 'reroll' } } });
    await p0.send({ type: 'append', cid: 'a3', expect: 2, body: { k: 'act', a: { t: 'place', slot: 5 } } });
    await p0.next('ack', (m) => m.cid === 'a3');
    const back = new Peer(A, 'p1-back'); // the instance p0 is on, not the one p1 joined through
    await back.send({ type: 'hello', v: PROTOCOL, room: code, token: w1.token, since: 1 });
    eq((await back.next('welcome')).seat, 1, 'resumed seat');
    eq((await back.entriesUntil(2)).map((e) => e.seq), [1, 2], 'catch-up from cursor');
    eq((await p0.next('presence')).peers, [true, true], 'p0 sees p1 back');
    // the same seat from a third socket (other instance): the previous one is closed with 4003
    const again = new Peer(B, 'p1-again');
    await again.send({ type: 'hello', v: PROTOCOL, room: code, token: w1.token, since: 3 });
    await again.next('welcome');
    eq(await back.closed, 4003, 'replaced close code');
    // live delivery still works on the newest socket
    await p0.send({ type: 'append', cid: 'a4', expect: 3, body: { k: 'act', a: { t: 'pass' } } });
    eq((await again.next('entries')).from, 3, 'live entry on new socket');
    await Promise.all([p0.close(), again.close()]);
  });

  await test('bye entry reaches the opponent', async () => {
    const { p0, p1 } = await room();
    await p1.send({ type: 'append', cid: 'x', body: { k: 'bye' } });
    const e = (await p0.next('entries')).entries[0];
    eq([e.seq, e.seat, e.cid, e.body], [0, 1, 'x', { k: 'bye' }], 'bye entry');
    assert(typeof e.ts === 'number' && Math.abs(e.ts - Date.now()) < 10_000, 'relay timestamp');
    await Promise.all([p0.close(), p1.close()]);
  });

  await test('rejections: wrong token, full room, unknown room, bad version, junk before handshake', async () => {
    const { p0, p1, code } = await room();
    const cases = [
      [{ type: 'hello', v: PROTOCOL, room: code, token: 'nope', since: 0 }, 'unauthorized'],
      [{ type: 'join', v: PROTOCOL, room: code, name: 'Eve' }, 'full'],
      [{ type: 'join', v: PROTOCOL, room: 'ZZZZZ', name: 'Eve' }, 'not_found'],
      [{ type: 'join', v: 2, room: code, name: 'Pre-rebalance' }, 'bad_version'],
      [{ type: 'create', v: 99, name: 'Old' }, 'bad_version'],
      ['hello?', 'bad_message'],
    ];
    for (const [msg, code] of cases) {
      const p = new Peer(B, `reject:${code}`);
      await p.send(msg);
      eq((await p.next('error')).code, code, 'error code');
      eq(await p.closed, 4002, `${code} close code`);
    }
    await Promise.all([p0.close(), p1.close()]);
  });

  if (useRedis) {
    await test('lost pub/sub message is healed by the next ping', async () => {
      const { p0, p1, code } = await room();
      // an entry written to the log behind the relay's back (no PUBLISH), as if the message were lost
      redisCli('RPUSH', `va:{${code}}:log`, JSON.stringify({ seat: 0, ts: Date.now(), cid: 'ghost', body: { k: 'sync', n: 0, h: 'zz' } }));
      await p1.send({ type: 'ping' });
      const m = await p1.next('entries');
      eq([m.from, m.entries[0].cid], [0, 'ghost'], 'healed entry');
      await p1.next('pong');
      await Promise.all([p0.close(), p1.close()]);
    });

    await test('room keys carry a TTL and the token is stored hashed', async () => {
      const { p0, p1, w0, code } = await room();
      const ttl = Number(redisCli('PTTL', `va:{${code}}`));
      assert(ttl > 5 * 3600_000, `room ttl ${ttl}`);
      const h0 = redisCli('HGET', `va:{${code}}`, 'h0');
      assert(h0.length === 64 && h0 !== w0.token, 'h0 is a sha256, not the token');
      await Promise.all([p0.close(), p1.close()]);
      await sleep(200);
      eq(redisCli('EXISTS', `va:{${code}}:on0`), '0', 'presence cleared on close');
    });
  }
} catch (err) {
  failures++;
  console.error(err);
} finally {
  for (const c of children) c.kill('SIGTERM');
  if (redisDir) rmSync(redisDir, { recursive: true, force: true });
  rmSync(BUILD, { recursive: true, force: true });
}
console.log(failures ? `relay-test: ${failures} FAILED` : 'relay-test: all passed');
process.exit(failures ? 1 : 0);
