/** Run through test-modes-ui.cjs --game --board [--names] --matrix 1366x768,390x844,667x375
 * Resize the same game, including each physical layout, instead of reloading
 * and unintentionally discarding the hand or the selected character. */
const assert = require('node:assert/strict');

function geometry() {
  const app = window.table, { table, d } = app;
  const frame=document.querySelector('.mt-table[data-board]');
  const errors = [];
  if (!frame || !table.active || app.coversTable || !d.sm.scene.getObjectById(table.root.id)) return ['Tabellone assente'];
  const drawer=frame.hasAttribute('data-drawer');
  const panel=frame.querySelector('.mt-console');
  if (drawer && (!d.hud.formatDeck.faceplate || !d.sm.scene.getObjectById(table.keys.root.id) && panel.querySelector('.mt-key')))
    errors.push('Cassetto assente');
  if (frame.querySelector('.mx-plate,.mx-decision,canvas')) errors.push('Seconda superficie di gioco');
  const strip = frame.querySelector('.mt-strip');
  if (strip) {
    const player = strip.querySelector('[data-seat="'+strip.dataset.follow+'"]');
    const active = player?.getBoundingClientRect();
    if (!active) errors.push('Punteggio del turno assente');
    if (app.game.kind==='king' && !app.game.end) {
      const order=[...strip.children].map(c=>Number(c.dataset.seat));
      if (order.join()!==[app.game.defender,...app.game.queue].join()) errors.push('Coda del trono fuori ordine');
    }
    const bar = strip.getBoundingClientRect();
    const gear = document.querySelector('.va-settings-key')?.getBoundingClientRect();
    if (gear && bar.top < gear.bottom && bar.right > gear.left) errors.push('Punteggi sotto le impostazioni');
    if (active && (active.left < bar.left-1 || active.right > bar.right+1))
      errors.push('Punteggio nascosto del giocatore '+strip.dataset.follow);
    const value=player?.querySelector('strong')?.getBoundingClientRect();
    if (value && (value.left < active.left-1 || value.right > active.right+1))
      errors.push('Valore tagliato nel segnapunti del giocatore '+strip.dataset.follow);
  }
  for (const rack of frame.querySelectorAll('.mt-insert:has(.mt-engraved)')) {
    const name=rack.querySelector('.mt-engraved').getBoundingClientRect();
    const badge=rack.nextElementSibling?.querySelector('.mt-label.is-large')?.getBoundingClientRect();
    if (name.width && badge && badge.bottom > name.top+1)
      errors.push('Targhetta coperta sul piedistallo '+rack.dataset.rack+' di '+Math.ceil(badge.bottom-name.top)+'px');
  }
  for(const node of frame.querySelectorAll('[data-pin][data-specimen]')) {
    const plate=table.plates.get(node.dataset.pin);
    if(!plate?.slab || !plate.group.visible || plate.piece.card.id!==node.dataset.specimen ||
      !d.sm.slabRoot.getObjectById(plate.slab.group.id)) errors.push('Lastra assente '+node.dataset.pin);
  }
  for(const el of frame.querySelectorAll('button:enabled,input,select,[data-drag]')) {
    if(el.hidden || el.closest('[hidden]')) continue;
    const r=el.getBoundingClientRect();
    const x=r.x+r.width/2,y=r.y+r.height/2;
    const label=el.dataset.pin || el.dataset.mx || el.className;
    if(el.matches('[data-drag],.mt-machine') && getComputedStyle(el).touchAction!=='none')
      errors.push(label+' trascinamento intercettabile dal browser');
    const where=Math.round(x)+','+Math.round(y);
    const top=document.elementFromPoint(x,y);
    if(!el.contains(top)) errors.push(label+' coperto da '+(top?.closest('button')?.dataset.pin || top?.className)+' in '+where);
    if(r.left< -2 || r.right>innerWidth+2 || r.top< -2 || r.bottom>innerHeight+2) errors.push(label+' fuori cornice '+where);
    if(r.width<21 || r.height<19) errors.push(label+' troppo piccolo '+Math.round(r.width)+'x'+Math.round(r.height));
  }
  for (const label of panel.querySelectorAll('.mt-increments button > span')) {
    if (label.offsetHeight > parseFloat(getComputedStyle(label).lineHeight)+1)
      errors.push('Etichetta offerta spezzata '+label.textContent);
  }
  for (const el of [panel, ...frame.querySelectorAll('.mt-instruction,.mt-heading,.mt-actions,.mt-keys,.mt-message,.mt-cardname,.mt-id,.mt-fields,.mt-increments')]) {
    const spill=el.scrollWidth-el.offsetWidth, depth=el.scrollHeight-el.offsetHeight;
    if(spill>3 || depth>5)errors.push(el.className+' testo eccedente '+spill+'x'+depth);
  }
  return errors;
}

async function boardTest({page, sizes, real, names, touch, press, shot, key, formats, timeout}) {
  const faults=[];
  const loc=s=>page.locator(s).first();
  const cdp=touch ? await page.context().newCDPSession(page) : null;
  if(cdp) await cdp.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  if(process.argv.includes('--input-log')) await page.evaluate(()=>{
    for (const name of ['pointerdown','pointermove','pointerup','lostpointercapture','pointercancel','click']) {
      document.addEventListener(name,e=>{
        const t=window.table.table;
        console.log('[QA] '+[name,e.pointerId,e.isPrimary,e.target.closest?.('[data-pin]')?.dataset.pin || e.target.className,
          Math.round(e.clientX),Math.round(e.clientY),t?.grip?.moving,t?.lit,t?.pos.turn].join('/'));
      },true);
    }
  });
  const finger=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{
    type, touchPoints:x===undefined?[]:[{id:1,x,y,force:.6,radiusX:4,radiusY:4}],
  });
  const ready=async()=>{
    await page.waitForFunction(()=>window.table.table?.ready && !window.table.stage.busy &&
      document.querySelector('.mt-table[data-board] .mt-console:not([hidden])') &&
      !window.table.table?.transition && window.table.table?.size === innerWidth+':'+innerHeight,null,{timeout});
    await page.waitForTimeout(real?650:52);
  };
  const drag=async(a,b)=>{
    const from=await loc(a).boundingBox(), to=await loc(b).boundingBox();
    if(cdp) {
      for(let i=0;i<=10;i++) {
        const t=i/10;
        const x=(1-t)*(from.x+from.width/2)+t*(to.x+to.width/2);
        const y=(1-t)*(from.y+from.height/2)+t*(to.y+to.height/2);
        await finger(i===0?'touchStart':'touchMove',x,y);
      }
      await page.waitForTimeout(80);
      await finger('touchEnd');
      return;
    }
    await page.mouse.move(from.x+from.width/2,from.y+from.height/2);
    await page.mouse.down();
    await page.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:10});
    await page.waitForTimeout(70);
    await page.mouse.up();
  };
  const state=()=>page.evaluate(()=>window.table.game.log.length);
  const check=async(format)=>{
    for (const [width,height] of sizes) {
      await page.setViewportSize({width,height});
      await ready();
      const problems=await page.evaluate(geometry);
      const label=format+'-'+width+'x'+height;
      if (problems.length) {
        faults.push([label,problems]);
        console.log(label,problems.slice(0,5));
      }
      await shot(page,label);
    }
    await page.setViewportSize({width:sizes[0][0],height:sizes[0][1]});
    await ready();
  };
  for (const format of formats) {
    await page.evaluate(({format,long})=>{
      const table=window.table;
      const seats=({king:10,thrones:6,bank:8,auction:6,pairs:4,survival:1,raid:4,puzzle:1})[format]||2;
      const names=long?['Capitano Michele','KnightsOfAurelia','Clara Da Meloria','Fuoriclasse_2048',
        'LancillottoDelRe','Regina della Not','Ginevra del Lago','Leone di Venezia','Guardia del Nord','Fenice di Vetro']:
        ['Luca','Clara','Leo','Asia','Nico','Simona','Bruno','Mia','Alberto','Amelia'];
      table.fast=true;
      table.local({format,seats,allIn:format==='allin',comeback:format==='comeback',silent:format==='pairs',
        boss:0,laps:1,day:0},names.slice(0,seats),[]);
    },{format,long:names});
    await ready();
    if(await loc('[data-mx=unseal]').count()) {
      assert.equal(await page.locator('.mt-table [data-specimen]').count(),0);
      assert.equal(await page.evaluate(()=>[...window.table.table.plates.live.values()].filter(p=>p.slab).length),0);
      await key(page,'unseal');
    }
    await check(format);
    if (!real) continue;
    if (format==='market' || format==='puzzle' || format==='raid') {
      // The first puzzle card also appears on the central stand.
      const selector=format==='puzzle'?'[data-card="0"]':'[data-card="1"]';
      const id=await loc(selector).getAttribute('data-specimen');
      if (cdp && format==='market') {
        const r=await loc(selector).boundingBox();
        await finger('touchStart',r.x+r.width/2,r.y+r.height/2);
        await page.waitForTimeout(690);
        await finger('touchEnd');
        await page.waitForSelector('.mt-file',{timeout:5000});
        assert.equal(await loc('.mt-file').getAttribute('data-specimen'),id);
        assert.equal(await page.evaluate(()=>window.table.pickup.loan.slab===window.__VA.director.inspect.slab),true);
        await page.waitForTimeout(530);
        assert.equal(await page.evaluate(()=>{
          const note=document.querySelector('.mt-file').getBoundingClientRect();
          const bar=document.querySelector('.va-inspect__bar').getBoundingClientRect();
          return note.bottom<=bar.top || note.left>=bar.right;
        }),true,'Scheda sovrapposta ai gesti di ispezione');
        await shot(page,'pressione-prolungata');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.mt-file',{state:'detached'});
        await ready();
        assert.equal(await state(),0,'La pressione prolungata ha effettuato una scelta');
        await finger('touchStart',r.x+r.width/2,r.y+r.height/2);
        await finger('touchMove',r.x+r.width/2,r.y+80);
        await finger('touchCancel');
        await ready();
        assert.equal(await page.evaluate(()=>!!window.table.table.grip),false,'Presa non annullata');
        assert.equal(await state(),0);
        await shot(page,'carta-riposta');
      }
      const target=loc('button[data-slot]');
      const slot=await target.getAttribute('data-slot');
      const physicalID=el=>window.table.table.plates.get(el.dataset.pin).slab.group.id;
      const origin=await loc(selector).evaluate(physicalID);
      const well=await target.getAttribute('data-pin');
      await drag(selector,'button[data-slot]');
      await ready();
      assert.equal(await state(),1,'Trascinamento '+format);
      assert.equal(await page.evaluate(([slot,id])=>window.table.game.teams.some(t=>t[slot]?.id===id),[slot,id]),true);
      assert.equal(await loc('[data-pin="'+well+'"]').evaluate(physicalID),origin,'Lastra sostituita '+format);
    }
    if (format==='survival') {
      await drag('button[data-slot="1"]','button[data-slot="5"]');
      await ready();
      assert.equal(await page.locator('button[data-slot][aria-pressed=true]').count(),2);
      await press(loc('[data-mx=swap]'));
      await ready();
      assert.equal(await state(),1);
    }
    if (format==='box') {
      await drag('.mt-offer.is-secret','button[data-slot="2"]');
      await ready();
      assert.equal(await state(),1);
      await check('box-take');
      const seal=await page.evaluate(()=>{
        const table=window.table.table;
        const packet=table.plates.get('hand-1');
        if (packet.slab || packet.piece.card) throw Error('Pacco identificabile prima della scelta');
        return {id:packet.group.id,actor:window.table.game.active};
      });
      await press(loc('[data-card="1"]'));
      await page.waitForFunction(()=>window.table.table.ready && window.table.game.log.length===2);
      assert.equal(await page.evaluate(({actor,id})=>{
        const t=window.table.table, g=window.table.game;
        const opened=t.plates.get('well-'+actor+'-2');
        return opened?.piece.card===g.revealed && !!opened?.slab?.group.visible &&
          !opened.cover && !t.plates.get('hand-1')?.slab && !t.d.sm.slabRoot.getObjectById(id);
      },seal),true,'Il sigillo deve lasciare posto alla carta destinata a questa sede');
      await ready();
      await shot(page,'apertura-pacco');
    }
    if (format==='auction') {
      await press(loc('.mt-increments button:last-child'));
      assert.equal(await page.locator('.mx-slider').evaluate(el=>el.value===el.max),true);
      await page.waitForFunction(()=>window.table.table.machine.reading===Number(document.querySelector('.mx-slider').max));
      assert.equal(await page.evaluate(()=>window.table.table.pos.stacks[0]>window.table.table.pos.stacks[1]),true);
      assert.equal(await state(),0,'Anteprima inviata al tavolo');
      await page.waitForTimeout(660);
      await shot(page,'offerta-massima');
      await press(loc('[data-mx=bid]'));
      await ready();
      assert.equal(await state(),1);
    }
    if (format==='bank') {
      await press(loc('[data-bank]'));
      await ready();await check('bank-pass');
      await press(loc('[data-mx=unseal]'));
      await ready();await check('bank-vote');
      await press(loc('[data-card="1"]'));
      await ready();
      assert.equal(await state(),2);
    }
    if(format==='king') {
      const strip=loc('.mt-strip');
      if (await strip.evaluate(el=>el.scrollWidth>el.clientWidth+1)) {
        await strip.hover();
        await page.mouse.wheel(0,125);
        await page.waitForSelector('.mt-strip[data-before]',{timeout:4000});
        await strip.focus();
        await page.keyboard.press('Home');
        await page.waitForFunction(()=>document.querySelector('.mt-strip').scrollLeft<=1,null,{timeout:4000});
        await page.keyboard.press('ArrowRight');
        await page.waitForSelector('.mt-strip[data-before]',{timeout:4000});
        await page.keyboard.press('End');
        await page.waitForSelector('.mt-strip:not([data-after])',{timeout:4000});
        await page.keyboard.press('Home');
        assert.equal(await state(),0,'Scorrendo la coda è partita una mossa');
      }
      await press(loc('[data-mx=crown]'));
      await ready();await key(page,'unseal');
      await ready();await check('king-attack');
    }
    if(format==='thrones') {
      const slot='button[data-slot="1"]';
      await press(loc(slot));await ready();
      assert.equal(await state(),1);
      assert.equal(await page.locator('.mt-table [data-specimen]').count(),0);
      assert.equal(await page.evaluate(()=>[...window.table.table.plates.live.values()].filter(p=>p.slab).length),0);
    }
    console.log('Tavolo',format,sizes.length,'viste');
  }
  await cdp?.detach();
  if(real) assert.deepEqual(await page.evaluate(()=>window.__GAME.errors),[]);
  assert.deepEqual(faults,[]);
  console.log('Apparati, comandi e carte raggiungibili su tutte le viste');
}
/** Use the same draws after warmup. Changing the cast between measurements
 * would count the portrait cache as a leaking mount. */
async function cycleTest({page, key, formats, loops, timeout}) {
  const games=new Map();
  const snapshot=()=>page.evaluate(()=>{
    const app=window.table;
    const {sm,rm,hud}=app.d;
    let rigs=0, mounts=0, trays=0;
    sm.scene.traverse(o=>{
      if(o.name==='Apparati di gioco') rigs++;
      if(o.name==='Consolle delle modalità') trays++;
      if(o.name.startsWith('Lastra · ')) mounts++;
    });
    const {memory}=rm.renderer.info;
    return {rigs,mounts,trays,face:!!hud.formatDeck?.faceplate,occupied:sm.slots.flat().filter(s=>s.occupied).length,
      geo:memory.geometries, tex:memory.textures, cache:app.d.factory.cache.size};
  });
  let base;
  for(let pass=0;pass<loops;pass++) {
    for (const format of formats) {
      if (!games.has(format)) {
        const handle=await page.evaluateHandle(format=>{
          const t=window.table;
          const seats=({king:6,thrones:6,auction:4,bank:4,pairs:4,survival:1,raid:2,puzzle:1})[format]||2;
          t.fast=true;
          t.local({format,seats,allIn:format==='allin',comeback:format==='comeback',silent:format==='pairs',
            boss:0,laps:1,day:0},['Mia','Leo','Gio','Clara','Luca','Asia'].slice(0,seats),[]);
          return t.game;
        },format);
        games.set(format,handle);
      } else await page.evaluate(game=>window.table.start(game,false),games.get(format));
      if(await page.locator('[data-mx=unseal]').count()) await key(page,'unseal');
      await page.waitForFunction(()=>window.table.table?.ready && document.querySelector('.mt-console:not([hidden])'),null,{timeout});
      await page.waitForTimeout(540);
      const live=await snapshot();
      assert.equal(live.rigs,1,format+' · apparati duplicati');
      assert.ok(live.mounts>0,format+' · nessuna carta');
      assert.equal(live.trays,Number(live.face));
      await key(page,'menu'); await key(page,'exit');
      await page.waitForFunction(()=>!window.table.table && window.table.exhibit?.cabinet?.format===window.table.lobby.format,null,{timeout});
      const idle=await snapshot();
      assert.equal(idle.rigs+idle.mounts+idle.trays+Number(idle.face)+idle.occupied,0,format+' · pezzi rimasti sul tavolo');
    }
    await page.waitForTimeout(900);
    const m=await snapshot();
    console.log('Smontaggio',pass+1,JSON.stringify(m));
    if(base) {
      assert.ok(m.geo<=base.geo+2,'Geometrie non liberate');
      assert.ok(m.tex-2*m.cache<=base.tex-2*base.cache+3,'Texture non liberate');
    }
    base??=m;
  }
  for(const handle of games.values()) await handle.dispose();
  await key(page,'close-index');
  await page.waitForFunction(()=>!window.__VA.director.formats,null,{timeout});
  assert.deepEqual(await page.evaluate(()=>window.__GAME.errors),[]);
}
async function onlineDrop(page,press,timeout) {
  const source='.mt-table [data-card][data-specimen="popeye"]';
  await press(page.locator(source));
  await page.waitForSelector(source+'.is-picked');
  await page.waitForTimeout(540);
  const id=await page.evaluate(selector=>{
    const app=window.table, room=app.room;
    const pin=document.querySelector(selector).dataset.pin;
    const piece=app.table.plates.get(pin);
    const original=room.onChange;
    room.onChange=()=>{
      original();
      if (!room.pendingMove) return;
      room.onChange=original;
      // Exercise 400 ms of the real animation before allowing a reply to
      // reach the browser. The relay and its command are left untouched.
      app.table.frame(performance.now());
      for(let i=0;i<8;i++) app.table.plates.frame(.05);
      window.heldForReply=app.table.plates.get(pin)===piece && piece.group.position.distanceTo(piece.piece.at)>.5;
    };
    return piece.slab.group.id;
  },source);
  const slot='.mt-table button[data-slot="0"]';
  const a=await page.locator(source).boundingBox(), b=await page.locator(slot).boundingBox();
  await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
  await page.mouse.down();
  await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:10});
  await page.waitForTimeout(90);
  await page.mouse.up();
  await page.waitForFunction(()=>window.table.game.log.length===1 && !window.table.table.dirty,null,{timeout});
  assert.equal(await page.evaluate(()=>window.heldForReply),true,'Carta rientrata in mano prima della conferma');
  assert.equal(await page.evaluate(()=>window.table.table.plates.get('well-0-0').slab.group.id),id,'Lastra online sostituita');
}

/** Keep a portrait phone, a landscape phone and the two desktop views in
 * the same actual room. Moves go through the buttons and the live relay. */
async function roomTest({page,screen,formats,playUI,press,shot,real,timeout}) {
  const views=[page], sizes=[[390,844],[667,375],[1180,720]];
  const names=['Capitano Michele','KnightsOfAurelia','Clara Da Meloria','Fuoriclasse_2048'];
  let total=0;
  const count=f=>({king:4,pairs:4,thrones:4,auction:3,raid:3,puzzle:4,bank:3})[f] || 2;
  const tests=formats.filter(f=>f!=='survival').sort((a,b)=>count(b)-count(a));
  for (const format of tests) {
    const seats=count(format);
    while (views.length>seats) await views.pop().close();
    while (views.length<seats) views.push(await screen(...sizes[views.length-1]));
    const pages=views.slice(0,seats);
    console.log('Stanza',format,seats);
    const config={format,seats,allIn:format==='allin',comeback:format==='comeback',silent:format==='pairs',
      boss:format==='raid'?1:0,laps:1,day:0};
    for (const [i,client] of pages.entries()) {
      const options=i ? await page.evaluate(()=>window.table.room.code) : config;
      await client.evaluate(({name,options})=>{
        window.table.fast=true;
        window.table.online(name,options);
      },{name:names[i],options});
      await client.waitForFunction(i=>window.table.room?.code && window.table.room.seat===i,i,{timeout});
    }
    const sync=async (client,step)=>{
      await client.waitForFunction(step=>{
        const app=window.table;
        if(app.room?.error) throw Error(app.room.error);
        if(app.stage.busy) document.querySelector('.mx-stage [data-mx=skip]')?.click();
        return app.game?.log.length===step && !app.stage.busy && !app.room.pendingMove &&
          app.table?.active && !app.table.dirty && app.table.ready &&
          !!document.querySelector('.mx-page:not([hidden]) .mt-table[data-board] .mt-console:not([hidden])');
      },step,{timeout});
      return client.evaluate(()=>{
        const app=window.table, g=app.game, p=app.room.seat;
        const viewer=!g.end && !g.waiting.includes(p);
        const privateCards=viewer && g.secret && g.kind==='king' ? g.hands[g.actor] :
          viewer && g.secret && g.kind==='versus' ? g.optionsOnTable :
          g.kind==='versus' && g.phase==='partner' && g.options.silent ? g.optionsOnTable : [];
        const visible=[...app.table.plates.live.values()].map(item=>item.piece.card).filter(Boolean);
        const exposed=privateCards.filter(c=>visible.includes(c) || document.querySelector('.mt-table [data-specimen="'+c.id+'"]'));
        if(exposed.length) throw Error('Carta riservata visibile da '+p);
        if (viewer && g.kind==='thrones' && visible.length) throw Error('Mano rimasta aperta');
        if (viewer && g.kind==='king' && g.phase==='attack' && !visible.includes(g.champion))
          throw Error('Il campione è sparito durante la scelta');
        return {phase:g.phase,actor:g.waiting[0],end:g.end,scores:g.scores,seed:g.seed,step:g.step,
          teams:g.teams.map(team=>team.map(c=>c?.id)),active:app.table.active};
      });
    };
    const seen=new Set();
    for(let n=0;n<800;n++){
      const states=await Promise.all(pages.map(c=>sync(c,n)));
      const current=states[0];
      for (const state of states.slice(1)) assert.deepEqual(state,current,format+' fuori sincronia alla mossa '+n);
      const phase=current.phase;
      if (!seen.has(phase)) {
        seen.add(phase);
        if(real) await page.waitForTimeout(540);
        for (const [i,c] of pages.entries()) {
          const issues=await c.evaluate(geometry);
          if (issues.length) await shot(c,format+'-'+phase+'-errore-'+i);
          assert.deepEqual(issues,[],format+' · '+phase+' · schermo '+i);
        }
        if (['recruit','attack','vote','bet','auction','partner'].includes(phase)) {
          const watcher=pages.find((_,i)=>i!==current.actor);
          await shot(watcher,format+'-'+phase+'-pubblico');
          await shot(pages[1],format+'-'+phase+'-mobile');
        }
      }
      if(current.end) {
        console.log(format,n,'comandi',current.scores,'·',Array.from(seen).join(' '));
        total+=n;
        break;
      }
      assert(n<799,'Stanza senza conclusione');
      if (real && format==='puzzle' && !n) {
        await onlineDrop(pages[current.actor],press,timeout);
        continue;
      }
      const pick=await pages[current.actor].evaluate(playUI,{online:true,fixed:format==='puzzle',voteBoth:true});
      assert.equal(pick.seat,current.actor);
    }
    await Promise.all(pages.map(c=>c.evaluate(()=>window.table.index())));
    await Promise.all(pages.map(c=>c.waitForFunction(()=>!window.table.room && !window.table.game)));
  }
  for (const view of views) {
    if(real) assert.deepEqual(await view.evaluate(()=>window.__GAME.errors),[]);
    await view.close();
  }
  console.log(total,'mosse di rete confermate da tutte le postazioni');
}
module.exports={boardTest,cycleTest,roomTest};
