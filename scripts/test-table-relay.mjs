/** Multi-seat integration. Real WebSockets, simultaneous ballot races, reconnect and replay on a fresh client. */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { createServer as viteServer } from 'vite';
import { WebSocket } from 'ws';

const vite = await viteServer({
  configFile: false, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const load = (name) => vite.ssrLoadModule('/' + name + '.ts');
const redisPort = Number(process.env.VA_TEST_REDIS_PORT || 0);
const stores = [], relays = [], servers = [];
const urls = [];
const all = [];
try {
  const { MemoryStore } = await load('server/relay/memoryStore');
  const { attachRelay } = await load('server/relay/relay');
  const { TableRoom, gameSignature } = await load('src/net/TableRoom');
  const { FORMATS, tableOptions, move } = await load('src/net/tableProtocol');
  const { plan } = await load('src/game/modes/players');
  const { clientMsg } = await load('server/relay/validate');
  const { PROTOCOL } = await load('src/net/protocol');
  assert.equal(clientMsg(JSON.stringify({ type: 'create', v: PROTOCOL, table: {format:'king',seats:11} })), null);
  assert.equal(clientMsg(JSON.stringify({ type: 'create', v: PROTOCOL, table: {format:'survival',seats:2} })), null);
  // Use only an explicitly selected loopback test store. Never run this suite against REDIS_URL.
  const { RedisStore } = await load('server/relay/redisStore');
  for(let i=0;i<(redisPort?2:1);i++) {
    const http = createServer();
    const store = redisPort ? new RedisStore('redis://127.0.0.1:'+redisPort) : new MemoryStore();
    stores.push(store);
    servers.push(http);
    relays.push(attachRelay(http, store, { log: () => {} }));
    await new Promise((ok) => http.listen(0, '127.0.0.1', ok));
    urls.push('ws://127.0.0.1:' + http.address().port);
  }
  console.log('Relay instances', urls.length);
  const make = () => {
    const r = new TableRoom({url:urls[all.length % urls.length],WebSocketImpl:WebSocket});
    all.push(r); return r;
  };
  for (const [format, [, max]] of Object.entries(FORMATS)) {
    if (max < 2) continue;
    const cfg = tableOptions(format, max, { silent:true, allIn:true, comeback:true, boss:2, laps:1 });
    const rooms = Array.from({length:max}, make);
    const host = rooms[0];
    const wait = async (test, what, leaving=false) => {
      const t = Date.now();
      while (!test()) {
        const failed = !leaving && rooms.find((r) => r.error);
        if (failed || Date.now()-t>(redisPort?30000:10000)) throw Error(format+' '+what+' '+(failed?.error || 'timeout')+' '+JSON.stringify(
          rooms.map((r)=>[r.seat,r.game?.phase,r.game?.step,r.client.acts,r.pendingMove,r.client.status,r.votes.size])));
        await sleep(2);
      }
    };
    // Drop the lobby's presence fan-out in the first room. The heartbeat must repair
    // missing names even when the game cannot yet start and there are no turns to replay.
    const missed = format==='box';
    const publish = stores.map(s=>s.publish.bind(s));
    if (missed) stores.forEach((s,i)=>{
      s.publish = async (code,ev)=> { if(ev.e!=='presence') await publish[i](code,ev); };
    });
    host.create('Host',cfg);
    await wait(()=>!!host.code,'create');
    if (missed) {
      const wrong=make();
      let reason;
      wrong.client.on('fatal',e=>{reason=e.code;});
      wrong.client.join(host.code,'Duello classico');
      await wait(()=>!!reason,'wrong lobby');
      assert.equal(reason,'wrong_table');
    }
    rooms.slice(1).forEach((r,i) => r.join('Ospite '+i,host.code));
    if (missed) {
      await wait(()=>rooms[1].ready,'last seat');
      assert.equal(host.ready,false);
      host.client.ws.send(JSON.stringify({type:'ping'}));
      await wait(()=>host.ready,'missed names');
      stores.forEach((s,i)=>{s.publish=publish[i];});
    }
    await wait(()=>rooms.every((r)=>r.ready && r.client.peers.every(Boolean)),'join');
    rooms.sort((a,b)=>a.seat-b.seat);
    assert.deepEqual(rooms.map(r=>r.seat), rooms.map((_,i)=>i));
    for (const r of rooms) {
      assert.deepEqual(r.names,host.names);
      assert.deepEqual(r.game.options,cfg);
    }
    const extra = make();
    extra.join('extra',host.code);
    await wait(()=>!!extra.error,'full');
    assert.match(extra.error,/occupati/);
    let turns=0;
    while(!host.game.end){
      const step = host.game.step;
      const waiting = host.game.waiting;
      const count = host.game.log.length + waiting.length;
      for(const i of waiting){
        const r = rooms[i];
        assert.equal(r.submit(move('put',90,99)),false);
        if (format==='pairs' && r.game.phase==='recruit') {
          assert.equal(r.submit({...move('hint',0),text:'due parole'}),false);
          assert.equal(r.submit(move('hint',0)),false);
          assert.equal(r.pendingMove,false);
        }
        assert.equal(r.submit(plan(r.game,i)),true);
      }
      await wait(()=>rooms.every(r=>!r.pendingMove && r.game.step>step && r.game.log.length===count), 'turn ' + step);
      if (++turns===2) {
        const ix=max-1, r = rooms[ix], ticket = r.client.ticket;
        r.client.close();
        rooms[ix]=make();
        rooms[ix].resume(ticket);
        await wait(()=>rooms[ix].ready&&rooms.every(x=>x.client.peers.every(Boolean)),'reload');
        assert.equal(rooms[ix].game.step,host.game.step);
        assert.deepEqual(rooms[ix].game.log,host.game.log);
      }
      if (turns===4 && format==='thrones') {
        host.client.dropConnection();
        await wait(()=>host.client.status==='reconnecting','drop');
        await wait(()=>rooms.every((r)=>r.client.peers.every(Boolean))&&host.client.status==='online','resume');
      }
    }
    assert.equal(new Set(rooms.map((r)=>gameSignature(r.game))).size,1);
    rooms.forEach(r=>assert.equal(r.submit(move('again')),true));
    await wait(()=>rooms.every(r=>r.epoch===1&&!r.game.end&&!r.pendingMove),'rematch');
    assert.equal(new Set(rooms.map((r)=>r.game.seed)).size,1);
    assert.ok(rooms.every((r)=>!r.error));
    host.close();
    await wait(()=>rooms.slice(1).every(r=>!!r.error), 'bye', true);
    rooms.slice(1).forEach(r=>r.close());
    console.log('PASS',format,max,'seats',turns,'steps');
  }
} finally {
  for (const r of all) r.client.close();
  await Promise.all(relays.map(r=>r.close()));
  servers.forEach(s=>s.close());
  await Promise.all(stores.map(s=>s.close()));
  await vite.close();
}
