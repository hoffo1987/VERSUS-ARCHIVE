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
  const { OnlineSession } = await load('src/net/OnlineSession');
  const { RelayClient } = await load('src/net/RelayClient');
  const { TableRoom, gameSignature } = await load('src/net/TableRoom');
  const { FORMATS, tableOptions, move } = await load('src/net/tableProtocol');
  const { plan } = await load('src/game/modes/players');
  const { clientMsg } = await load('server/relay/validate');
  const { PROTOCOL } = await load('src/net/protocol');
  assert.equal(clientMsg(JSON.stringify({ type: 'create', v: PROTOCOL, table: {format:'king',seats:11} })), null);
  assert.equal(clientMsg(JSON.stringify({ type: 'create', v: PROTOCOL, table: {format:'survival',seats:5} })), null);
  // Use only an explicitly selected loopback test store. Never run this suite against REDIS_URL.
  const { RedisStore } = await load('server/relay/redisStore');
  // Even the default run puts the two browsers behind separate socket servers.
  // Only the room store (and its presence / preview bus) is shared.
  const memory = redisPort ? null : new MemoryStore();
  for(let i=0;i<2;i++) {
    const http = createServer();
    const store = memory ?? new RedisStore('redis://127.0.0.1:'+redisPort);
    if(!stores.includes(store)) stores.push(store);
    servers.push(http);
    relays.push(attachRelay(http, store, { log: () => {} }));
    await new Promise((ok) => http.listen(0, '127.0.0.1', ok));
    urls.push('ws://127.0.0.1:' + http.address().port);
  }
  console.log('Relay instances', urls.length);
  let nextRelay=0;
  const opts = () => ({url:urls[nextRelay++ % urls.length],WebSocketImpl:WebSocket});
  const make = net => {
    const r = new TableRoom(net);
    all.push(r); return r;
  };
  // No format selection is required of guests. Both types of room use join().
  const classic = OnlineSession.create('A','test',opts());
  try {
    await new Promise((ok,fail)=>{ classic.on('change',()=>classic.room && ok()); classic.on('fatal',fail); });
    let guest = OnlineSession.join(classic.room,'B','test',opts());
    try {
      await new Promise((ok,fail)=>{ guest.on('ready',ok); guest.on('fatal',fail); });
      assert.equal(guest.seat,1);
      assert.equal(guest.meta.table,undefined);
      const both=()=>[classic,guest];
      const wait=async(test,label)=>{
        const start=Date.now();
        while (!test()) {
          if (Date.now()-start>12000) throw Error('series: '+label+' '+JSON.stringify(
            both().map(n=>[n.status,n.ready,n.inLobby,n.choosing,n.lobbyVotes,n.client.length,n.meta?.table,n.desyncs])));
          await sleep(3);
        }
      };
      const code=classic.room, seed=classic.meta.seed;
      await wait(()=>both().every(n=>n.ready),'classica');
      assert.equal(classic.voteLobby(),false);
      classic.act({t:'pass'});
      await wait(()=>both().every(n=>n.client.acts===1),'first action');
      assert.ok(guest.voteLobby());
      await wait(()=>both().every(n=>n.lobbyVotes===1),'first vote');
      assert.ok(guest.voteLobby());
      await wait(()=>both().every(n=>n.lobbyVotes===0),'withdraw vote');
      assert.ok(both().every(n=>n.voteLobby()));
      await wait(()=>both().every(n=>n.inLobby&&!n.ready),'unanimous');
      const reload=()=>{
        const ticket=guest.client.ticket;
        guest.close();
        guest=OnlineSession.resume(ticket,'test',opts());
      };
      reload();
      await wait(()=>guest.caughtUp && guest.inLobby && both().every(n=>n.peers.every(Boolean)),'lobby reload');
      const market=tableOptions('market',2);
      const length=classic.client.length;
      assert.equal(guest.selectRules(market),false);
      classic.previewRules(market);
      await wait(()=>guest.waitingMeta?.table?.format==='market','live preview');
      assert.equal(guest.meta.table,undefined);
      assert.equal(guest.client.length,length);
      assert.equal(guest.meta.seed,seed);
      reload();
      await wait(()=>guest.inLobby && guest.waitingMeta?.table?.format==='market' && classic.peers.every(Boolean),'lobby preview on reload');
      classic.previewRules();
      await wait(()=>!guest.waitingMeta.table,'preview reset');
      assert.equal(classic.selectRules(tableOptions('king',3)),false);
      assert.ok(classic.selectRules(market));
      await wait(()=>both().every(n=>n.ready && n.meta.table?.format==='market'),'market');
      assert.notEqual(classic.meta.seed,seed);
      assert.equal(guest.meta.seed,classic.meta.seed);
      assert.ok(both().every(n=>!n.drain().length));
      const tables=both().map(make);
      for (let i=0;i<4;i++) {
        const round=tables[0].game, seat=round.waiting[0];
        assert.ok(tables[seat].submit(plan(round,seat)));
        await wait(()=>tables.every(r=>!r.pendingMove && r.game?.log.length===i+1),'market turn '+i);
      }
      tables[1].detach();
      reload();
      tables[1]=make(guest);
      await wait(()=>tables.every(r=>r.ready && r.game.log.length===4),'market reload');
      assert.equal(gameSignature(tables[0].game),gameSignature(tables[1].game));
      classic.client.dropConnection();
      await wait(()=>classic.status==='reconnecting','drop');
      await wait(()=>both().every(n=>n.status==='online' && n.peers.every(Boolean)),'resume');
      assert.ok(both().every(n=>n.voteLobby()));
      await wait(()=>both().every(n=>n.inLobby),'second unanimous vote');
      tables.forEach(r=>r.detach());
      assert.ok(classic.selectRules());
      await wait(()=>both().every(n=>n.ready && !n.meta.table),'classic again');
      classic.act({t:'pass'});
      await wait(()=>both().every(n=>n.client.acts===6),'new classic');
      reload();
      await wait(()=>guest.ready && !guest.meta.table,'cold reload in new classic');
      for (const n of both()) {
        assert.equal(n.room,code);
        assert.equal(n.meta.seed,classic.meta.seed);
        assert.deepEqual(n.meta.names,['A','B']);
        assert.deepEqual(n.drain().map(e=>e.a),[{t:'pass'}]);
        assert.equal(n.drainTurns().length,0);
        assert.deepEqual(n.desyncs,[]);
      }
      console.log('PASS same room · classic → market → classic · reload and reconnect');
    } finally { guest.leave(); }
  } finally { classic.leave(); }
  for (const [format, [, max]] of Object.entries(FORMATS)) {
    if (max < 2) continue;
    const cfg = tableOptions(format, max, { silent:true, allIn:true, comeback:true, boss:2, laps:1 });
    const rooms = [];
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
    const host=make(OnlineSession.create('Host','test',opts(),cfg));
    rooms.push(host);
    await wait(()=>!!host.code,'create');
    if (missed) {
      const wrong=new RelayClient(opts());
      let reason;
      wrong.on('fatal',e=>{reason=e.code;});
      wrong.join(host.code,'Versione precedente',false);
      await wait(()=>!!reason,'wrong lobby');
      assert.equal(reason,'wrong_table');
    }
    for (let i=1;i<max;i++) rooms.push(make(OnlineSession.join(host.code.toLowerCase(),'Ospite '+i,'test',opts())));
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
    const extra=make(OnlineSession.join(host.code,'extra','test',opts()));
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
        rooms[ix]=make(OnlineSession.resume(ticket,'test',opts()));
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
    if (format==='survival') {
      const turns=host.game.log.filter(e=>e.move.t==='fight').map(e=>e.seat);
      assert.ok(turns.length>=3);
      assert.deepEqual(turns,turns.map((_,i)=>i%max));
    }
    assert.equal(new Set(rooms.map((r)=>gameSignature(r.game))).size,1);
    if (format==='market' || format==='pairs' || format==='king') {
      // Split ballots must never start a match or make another seat lose its vote.
      const change=rooms[1].net.canReselect;
      if (change) assert.ok(rooms[1].net.voteLobby());
      assert.ok(host.submit(move('again')));
      await wait(()=>rooms.every(r=>r.votes.has(0) && r.net.lobbyVotes===Number(change)),'split votes');
      assert.equal(host.net.voteLobby(),false);
      if (change) assert.equal(rooms[1].submit(move('again')),false);
      const ix=max-1, r=rooms[ix], ticket=r.client.ticket;
      r.detach();
      r.net.close();
      rooms[ix]=make(OnlineSession.resume(ticket,'test',opts()));
      await wait(()=>rooms.every(r=>r.ready && r.client.peers.every(Boolean) && r.votes.has(0) &&
        r.net.lobbyVotes===Number(change) && r.epoch===0 && r.game.end),'reload votes');
      assert.ok(host.submit(move('withdraw')));
      await wait(()=>rooms.every(r=>r.votes.size===0 && r.net.lobbyVotes===Number(change)),'rematch withdrawal');
      if (change) assert.ok(rooms[1].net.voteLobby());
      await wait(()=>rooms.every(r=>!r.net.lobbyVotes && !r.net.choosing),'switch withdrawal');
    }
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
