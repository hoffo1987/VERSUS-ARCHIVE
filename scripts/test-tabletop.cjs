// The first two seats use independent browsers, real menus, physical instruments
// and real WebSockets. The optional remaining players use the production rules and
// OnlineSession over the same relay, so a four-seat test doesn't need four GPUs.
const assert = require('node:assert/strict');
const {setTimeout: delay} = require('node:timers/promises');
const {WebSocket} = require('ws');

async function peers(base) {
  const {createServer} = await import('vite');
  const vite = await createServer({configFile:false, appType:'custom', logLevel:'error',
    server:{middlewareMode:true,hmr:false,ws:false,watch:null}, optimizeDeps:{noDiscovery:true}});
  const load = name => vite.ssrLoadModule('/src/'+name+'.ts');
  const {OnlineSession} = await load('net/OnlineSession');
  const {TableRoom,gameSignature} = await load('net/TableRoom');
  const {move} = await load('net/tableProtocol');
  const {RELAY_PATH} = await load('net/protocol');
  const {plan} = await load('game/modes/players');
  const url = new URL(RELAY_PATH, base);
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
  return {close:()=>vite.close(), plan, move, gameSignature, attach:net=>new TableRoom(net), join(code,name) {
    return new TableRoom(OnlineSession.join(code,name,'', {url:url.href, WebSocketImpl:WebSocket}));
  }};
}

async function until(test, label, timeout=60000) {
  const end = Date.now()+timeout;
  while (!(await test())) {
    if (Date.now() > end) throw Error(label);
    await delay(15);
  }
}

// Wait for the committed turn, not an arbitrary animation delay. This can
// deliberately put the two screens in different phases of the same cut.
async function synchronized(page, step, epoch=0, cinema=false) {
  await page.waitForFunction(([step,epoch,cinema])=>{
    const a=window.__VA.director.formats;
    if (a?.room?.error) throw Error(a.room.error);
    if (!a?.game) return false;
    if (a.stage.busy && !cinema) document.querySelector('[data-mx=skip]:not([disabled])')?.click();
    if (cinema && a.stage.busy) {
      const {director,sm,entrance}=window.__VA;
      if (sm.scene!==window.initialScene) throw Error('Cambio di scena durante il duello');
      const film=window.stageFrames ??= {moves:0,entrance:0,duel:0,visible:false};
      if (entrance?.active) film.entrance++;
      const duel=document.querySelectorAll('.va-duel:not(.va-hidden)').length===2 &&
        director.slabs.every(row=>row.some(s=>s && s.group.visible && s.group.parent===sm.slabRoot));
      if (duel) {
        film.duel++;
        if (!film.visible) {
          film.moves++;
          if (film.moves===1) window.captureDuel?.(a.game.options.format);
        }
      }
      film.visible=duel;
    }
    return a.room.epoch===epoch && a.game.log.length===step && !a.stage.busy &&
      !a.room.pendingMove && a.table?.active && !!document.querySelector('.mt-table[data-board]');
  },[step,epoch,cinema],{timeout:cinema?480000:100000});
  return page.evaluate(()=>{
    const {director}=window.__VA, a=director.formats, g=a.game, p=a.room.seat;
    const viewer=!g.end && !g.waiting.includes(p);
    const privateCards=viewer && g.secret && g.kind==='king' ? g.hands[g.actor] :
      viewer && g.secret && g.kind==='versus' ? g.optionsOnTable :
      g.kind==='versus' && g.phase==='partner' && g.options.silent ? g.optionsOnTable : [];
    const visible=[...a.table.plates.live.values()].map(item=>item.piece.card).filter(Boolean);
    const exposed=privateCards.filter(c=>visible.includes(c) || director.gs.current===c ||
      document.querySelector('.mt-table [data-specimen="'+c.id+'"]'));
    if (exposed.length) throw Error('Carta riservata visibile da '+p);
    if (viewer && g.kind==='thrones' && visible.length) throw Error('Mano rimasta aperta');
    if (viewer && g.kind==='king' && g.phase==='attack' && !visible.includes(g.champion))
      throw Error('Il campione è sparito durante la scelta');
    if (g.kind==='bank') {
      const rail=a.table.pos.room;
      if (g.phase==='vote' && rail.some(t=>t.side!==undefined)) throw Error('Voto visibile prima del verdetto');
      if (g.phase==='result' || g.end) {
        const choices=rail.filter(t=>t.seat!==g.banker).map(t=>t.side);
        if(choices.join()!==g.last.votes.map(v=>v.pick).join()) throw Error('Indicazione di voto errata');
      }
    }
    const net=director.onlineProbe();
    if (net.desync || director.gs.mode!=='online' || net.status!=='online') throw Error(JSON.stringify(net));
    return {hash:net.hash,phase:g.phase,waiting:g.waiting,end:!!g.end,seed:g.seed,step:g.step,
      players:g.names, room:net.room, format:g.options.format, consumed:net.consumed};
  });
}

async function roomTest({base, screen, formats, setup, ready, playUI, press, shot, checkBoard, click, args}) {
  const names=['Aurora','Leone','Giada','Tiziano'];
  const count=f=>({king:3,pairs:4,thrones:3,bank:3})[f] || 2;
  const cinema=args.includes('--cinema');
  const windows=args.includes('--windows')?Number(args[args.indexOf('--windows')+1]):2;
  assert.ok(Number.isInteger(windows) && windows>=2 && windows<=4);
  const bots=await peers(base), pages=[];
  let total=0;
  try {
    const host=await screen();
    const guest=await screen(args.includes('--invite'));
    pages.push(host,guest);
    if(cinema) await host.exposeFunction('captureDuel',async format=>{
      await delay(680);
      if(!host.isClosed()) await shot(host,format+'-duello',false);
    });
    const each=fn=>Promise.all(pages.map(fn));
    for (const [index,format] of formats.entries()) {
      const seats=count(format);
      const extra=[];
      console.log('Stanza',format,seats,'· finestre',Math.min(seats,windows));
      try {
        await setup(host,format,true);
        await host.locator('.va-lobby [data-name]').fill(names[0]);
        await click(host,'.va-lobby [data-create]');
        const tag=host.locator('.va-lobby [data-room]');
        await tag.waitFor({state:'visible'});
        const code=await tag.innerText();
        assert.match(code,/^[A-Z0-9]{5}$/);
        if (!index && args.includes('--invite')) {
          const invite=new URL(host.url());
          invite.searchParams.set('room',code);
          await guest.goto(invite.href,{waitUntil:'commit'});
          await ready(guest);
          assert.equal(await guest.locator('.va-lobby [data-code]').inputValue(),code);
        } else {
          await click(guest,'[data-online]');
          // Guests can join while the default choice is still Classica.
          await guest.locator('.va-lobby [data-code]').fill(code);
        }
        await guest.locator('.va-lobby [data-name]').fill(names[1]);
        await click(guest,'.va-lobby [data-join]');
        if(seats>2) {
          await guest.waitForFunction(code=>document.querySelector('.va-lobby [data-room]')?.innerText===code,code);
          for (let i=2;i<seats;i++) {
            if (i<windows) {
              const page=await screen();
              pages.push(page);
              await click(page,'[data-online]');
              await page.locator('.va-lobby [data-code]').fill(code);
              await page.locator('.va-lobby [data-name]').fill(names[i]);
              await click(page,'.va-lobby [data-join]');
              if(i+1<seats)await page.waitForFunction(code=>document.querySelector('.va-lobby [data-room]')?.innerText===code,code);
              continue;
            }
            const peer=bots.join(code,names[i]);
            extra.push(peer);
            await until(()=>peer.error || peer.seat===i,'Posto '+i);
            assert.equal(peer.error,'');
          }
        }
        const check=async(step,epoch=0)=>{
          const [current,...others]=await each(p=>synchronized(p,step,epoch,cinema));
          for (const other of others) assert.deepEqual(other,current,format+' fuori sincronia alla mossa '+step);
          assert.deepEqual(current.players,names.slice(0,seats));
          assert.equal(current.format,format);
          assert.equal(current.room,code);
          for (const peer of extra) {
            await until(()=>peer.error || peer.ready && peer.epoch===epoch && peer.game.log.length===step && !peer.pendingMove,'Sincronizzazione del posto '+peer.seat);
            assert.equal(peer.error,'');
            assert.equal(bots.gameSignature(peer.game),current.hash);
          }
          return current;
        };
        const seen=new Set();
        let step=0;
        for (;step<800;) {
          const state=await check(step);
          if (!index && step===2 && args.includes('--reload')) {
            await guest.reload({waitUntil:'commit'});
            await ready(guest);
            assert.deepEqual(await check(step),state);
          }
          if (!seen.has(state.phase)) {
            seen.add(state.phase);
            console.log(' ',step,state.phase);
            if (!step || args.includes('--board')) await each((p,i)=>checkBoard(p,format+'-'+state.phase+'-'+i));
            if (!step && args.includes('--series')) {
              await press(host,'[data-menu]');
              const list=host.locator('.va-modal .va-card__party');
              await list.waitFor({state:'visible'});
              assert.equal(await list.locator('[data-chair]').count(),seats);
              assert.equal(await list.locator('[data-mine] span').innerText(),names[0]);
              assert.deepEqual(await list.locator('[data-chair] span').allInnerTexts(),names.slice(0,seats));
              await shot(host,format+'-gruppo');
              if (extra.length) {
                const last=extra.at(-1), chair=list.locator('[data-chair="'+last.seat+'"]');
                last.client.dropConnection();
                await until(async()=>await chair.getAttribute('data-lit')==='false','Disconnessione');
                await until(async()=>await chair.getAttribute('data-lit')==='true','Riconnessione');
                assert.equal(await list.locator('[data-chair]').count(),seats);
              }
              await host.keyboard.press('Escape');
              await list.waitFor({state:'detached'});
            }
            if (!step || state.end || ['partner','attack','vote','bet'].includes(state.phase))
              await each((p,i)=>shot(p,format+'-'+state.phase+'-'+i));
          }
          if (state.end) break;
          const actors=state.waiting;
          assert.ok(actors.length,'Nessuna mossa disponibile');
          await Promise.all(actors.map(async seat=>{
            const page=pages[seat];
            if (page) await page.evaluate(playUI,{seat,online:true,voteBoth:format==='allin'});
            else {
              const peer=extra[seat-pages.length];
              assert.ok(peer.submit(bots.plan(peer.game,seat)),'Mossa aggiuntiva rifiutata');
            }
          }));
          step+=actors.length;
        }
        assert.ok(step<800);
        total+=step;
        if(cinema) {
          const filmed=await each(p=>p.evaluate(()=>{
            const data=window.stageFrames;
            window.stageFrames=undefined;
            return data;
          }));
          console.log('  Regia',JSON.stringify(filmed));
          for(const data of filmed) assert.ok(data?.duel>0 && data.moves>0,format+' duello non visibile');
        }
        if (args.includes('--series')) {
          const key='.va-victory [data-next-game]';
          const swap=async(target,reload)=>{
            await each(p=>p.locator(key).waitFor({state:'visible',timeout:160000}));
            const again='.va-victory [data-rematch]';
            // Different proposals in the same room, then both people change their minds.
            await Promise.all([click(host,again),click(guest,key)]);
            await host.locator(again+':enabled').filter({hasText:'Annulla voto'}).waitFor();
            await guest.locator(key+'[aria-pressed=true]:enabled').waitFor();
            assert.ok(await host.locator(key).isDisabled());
            assert.ok(await guest.locator(again).isDisabled());
            await click(host,again);
            await host.locator(key+':enabled').waitFor();
            assert.equal(await guest.locator(key).getAttribute('aria-pressed'),'true');
            await click(guest,key);
            await guest.locator(again+':enabled').waitFor();
            if (reload) {
              await click(host,key);
              await host.locator(key+'[aria-pressed=true]:enabled').waitFor();
              assert.ok(await host.locator('[data-rematch]').isDisabled());
              await click(host,key);
              await host.locator(key+'[aria-pressed=false]:enabled').waitFor();
              await host.locator('[data-rematch]:enabled').waitFor();
            }
            // The final vote can land while a previous voter has a menu open.
            await click(guest,key);
            await guest.locator(key+'[aria-pressed=true]:enabled').waitFor();
            await guest.keyboard.press('Escape');
            await guest.locator('.va-modal .va-card__party').waitFor();
            await each((p,i)=>i===1?undefined:click(p,key));
            for (const peer of extra) assert.ok(peer.net.voteLobby());
            const hostReady='.va-lobby[data-reselect] [data-create]:enabled';
            const stillHere=async()=>{
              await host.locator(hostReady).waitFor({state:'visible'});
              await guest.locator('.va-lobby[data-reselect] [data-room]').waitFor({state:'visible'});
              assert.equal(await guest.locator('[data-room]').innerText(),code);
              for (const name of names.slice(0,seats))
                assert.ok((await host.locator('[data-group]').innerText()).includes(name));
            };
            await stillHere();
            assert.ok(await guest.evaluate(()=>!__VA.director.pauseOpen && !document.querySelector('.va-card__party')));
            if (reload) {
              await guest.reload({waitUntil:'commit'});
              await ready(guest);
              await stillHere();
            }
            for (const peer of extra) {
              await until(()=>peer.net.inLobby,'Cambio stanza');
              peer.detach();
            }
            await click(host,'[data-shelf="0"]');
            if (seats>2) assert.ok(await host.locator('[data-format=classic]').isDisabled());
            await click(host,'[data-format="'+target+'"]');
            await guest.locator('[data-format="'+target+'"][aria-pressed=true]').waitFor({state:'visible'});
            assert.equal(await guest.evaluate(()=>__VA.director.lobbyNet.waitingMeta.table?.format ?? 'classic'),target);
            await each((p,i)=>shot(p,format+'-verso-'+target+'-'+i));
            await click(host,hostReady);
            for (let i=0;i<extra.length;i++) extra[i]=bots.attach(extra[i].net);
          };
          if (seats===2) {
            await swap('classic',true);
            await each(p=>p.waitForFunction(()=>window.__VA.director.online && !window.__VA.director.formats,null,{timeout:45000}));
            await each(p=>p.locator(key).waitFor({state:'visible',timeout:220000}));
            const probes=await each(p=>p.evaluate(()=>window.__VA.director.onlineProbe()));
            assert.deepEqual(probes.map(p=>[p.seat,p.room,p.phase,p.desync]),[[0,code,'VICTORY',false],[1,code,'VICTORY',false]]);
            assert.equal(probes[0].hash,probes[1].hash);
            console.log('  Classica · stessi giocatori, stesso codice, stesso verdetto');
          }
          const target=format==='puzzle'?'raid':'puzzle';
          await swap(target,seats>2);
          const fresh=await each(p=>synchronized(p,0));
          for(const other of fresh.slice(1))assert.deepEqual(fresh[0],other);
          assert.equal(fresh[0].room,code);
          assert.equal(fresh[0].format,target);
          assert.deepEqual(fresh[0].players,names.slice(0,seats));
          await each((p,i)=>checkBoard(p,'nuovo-'+target+'-'+i));
          for (const peer of extra) {
            await until(()=>peer.ready,'Nuova partita');
            assert.equal(bots.gameSignature(peer.game),fresh[0].hash);
          }
          console.log(format,'→',target,'· codice e posti mantenuti');
        } else {
          if (!index && args.includes('--reload')) {
            await click(host,'.va-victory [data-rematch]');
            await host.locator('[data-rematch]:enabled').filter({hasText:'Annulla voto'}).waitFor();
            await host.keyboard.press('Escape');
            await host.locator('.va-modal .va-card__party').waitFor();
            await each((p,i)=>i?click(p,'.va-victory [data-rematch]'):undefined);
          } else await each(p=>click(p,'.va-victory [data-rematch]'));
          for (const peer of extra) assert.ok(peer.submit(bots.move('again')));
          await check(0,1);
          assert.ok(await host.evaluate(()=>!__VA.director.pauseOpen && !__VA.director.formats.paused));
          console.log(format,step,'comandi ·',Array.from(seen).join(' '),'· rivincita OK');
        }
        await host.keyboard.press('Escape');
        await click(host,'.va-modal [data-yes]');
        await Promise.all(pages.slice(1).map(p=>click(p,'.va-modal [data-ok]')));
        await each(p=>p.locator('[data-online]').first().waitFor({state:'visible'}));
        await each(p=>p.waitForTimeout(600));
      } catch(e) {
        await each((p,i)=>shot(p,'errore-'+format+'-'+i,false).catch(()=>{}));
        for (const p of pages) console.error(await p.evaluate(()=>[__VA.director.onlineProbe(),
          document.querySelector('.va-hud').innerText.slice(-400)]).catch(()=>null));
        throw e;
      } finally {
        for(const r of extra)r.close();
        await Promise.all(pages.splice(2).map(p=>p.close()));
      }
    }
    console.log('Online WebGPU ·',formats.length,'modalità,',total,'mosse.');
  } finally { await bots.close(); }
}

module.exports={roomTest};
