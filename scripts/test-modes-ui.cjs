#!/usr/bin/env node
/**
 * Browser regression through the real title, lobby, camera, physical deck, and victory board.
 * No test-only table, alternate scene or stubbed renderer. --rooms uses a live relay.
 * Requires Playwright and a hardware-accelerated Chrome installation (CHROME_PATH or CHROME_CHANNEL).
 */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs/promises');
const args=process.argv.slice(2);
const arg=k=>args.includes(k)?args[args.indexOf(k)+1]:undefined;
const shelves={box:1,market:1,gift:1,allin:1,comeback:1,bank:2,pairs:2,thrones:2,auction:2,king:2,raid:0,puzzle:0,survival:0};
const formats=arg('--formats')?.split(',') ?? Object.keys(shelves);
const sizes=arg('--matrix')?.split(',').map(p=>p.split('x').map(Number)) ??
  [[Number(arg('--width')||1536), Number(arg('--height')||864)]];
const output=arg('--screens');
const quality=args.includes('--ultra')?'ultra':'high';
const timeout=300000;
const errors=[];
const rooms=args.includes('--series') || args.includes('--rooms') || args.includes('--net-only') || args.includes('--sealed');
const fromBuild=args.includes('--preview') || !!arg('--base');
let server, browser, base, size=sizes[0], screens=output;

async function session() {
  base=arg('--base');
  if (!base) {
    const {createServer,preview}=await import('vite');
    const address={host:'127.0.0.1',port:5348};
    if (fromBuild) {
      server=await preview({build:{outDir:arg('--dist')||'dist'},preview:address,logLevel:'error'});
    } else {
      server=await createServer({cacheDir:'.cache/modes/vite2',logLevel:'error',
        server:{...address,hmr:false,watch:{ignored:()=>true}}});
      await server.listen();
    }
    base=server.resolvedUrls.local[0];
  }
  console.log('PC WebGPU',quality,base,size);
  browser=await chromium.launch({
    ...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{channel:process.env.CHROME_CHANNEL||'chrome'}),
    headless:true,timeout,
    args:['--disable-background-networking','--disable-renderer-backgrounding','--disable-background-timer-throttling',
      '--ignore-gpu-blocklist','--enable-gpu','--autoplay-policy=no-user-gesture-required'],
  });
}

async function screen(defer = false) {
  const [width,height]=size;
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});
  page.setDefaultTimeout(40000);
  page.on('crash',()=>errors.push('Chrome · crash'));
  page.on('pageerror',e=>{errors.push(e.message); console.error(e);});
  page.on('console',m=>{
    if (m.type()==='error' || /uncaptured|device lost|\[Tavolo\]|\[Modalità\]|\[MatchDirector\]/i.test(m.text())) {
      console.error(m.text().slice(0,480));
      errors.push(m.text());
    }
  });
  // External music searches have no role in room synchronisation. Local audio
  // and every card, effect, shadow and post-processing pass remain enabled.
  await page.route(url=>url.origin!==new URL(base).origin,r=>r.fulfill({
    status:200,headers:{'Access-Control-Allow-Origin':'*'},body:'{"results":[]}' }));
  await page.addInitScript(({fps,fast})=>{
    localStorage.setItem('va.formats.fast',fast?'1':'0');
    if (fps) localStorage.setItem('versus-archive.settings',JSON.stringify({graphics:{fps}}));
  },{fps:Number(arg('--fps')||0),fast:!args.includes('--game') && !args.includes('--cinema')});
  if (defer) return page;
  await page.goto(new URL('/?q='+quality+(args.includes('--series')?'&netbot&skip&speed=6':''),base).href,{waitUntil:'commit',timeout});
  await ready(page);
  return page;
}

async function ready(page) {
  await page.waitForFunction(()=>window.__GAME?.ready,null,{timeout});
  const config=await page.evaluate(()=>{
    const {backend,rm,sm}=window.__VA;
    window.initialScene=sm.scene;
    return [backend,rm.quality];
  });
  assert.deepEqual(config,['webgpu',quality]);
  if(!fromBuild) await page.evaluate(async()=>{window.plan=(await import('/src/game/modes/players.ts')).plan;});
  await page.waitForTimeout(1000);
}
const click=(p,s)=>p.locator(s).first().click();

async function shot(page,name,settle=true) {
  if(!screens)return;
  if(settle) {
    await page.waitForFunction(()=>!__VA.director.formats?.table?.active || __VA.director.formats.table.ready,null,{timeout:60000});
    await page.waitForTimeout(790);
  }
  await fs.mkdir(screens,{recursive:true});
  await page.screenshot({path:path.join(screens,name+'.jpg'),quality:94,timeout:50000});
}

function hit(el) {
  const box=el.getBoundingClientRect();
  const x=box.x+box.width*.5, y=box.y+box.height*.52;
  const top=document.elementFromPoint(x,y);
  return {x,y,accessible:el.contains(top),top:top?.outerHTML.slice(0,100)};
}

// A Pin moves a fraction of a pixel with the rig every frame. Wait for its
// actual centre to accept input rather than forcing a click through a cover.
async function press(page,selector) {
  const b=page.locator(selector).first();
  await b.waitFor({state:'visible'});
  await page.waitForTimeout(450);
  let p;
  for(let i=0;i<40;i++) {
    p=await b.evaluate(hit);
    if(p.accessible && await b.isEnabled())return page.mouse.click(p.x,p.y,{delay:75});
    await page.waitForTimeout(100);
  }
  throw Error('Comando coperto '+selector+' '+JSON.stringify(p));
}

async function setup(page,f,online=false) {
  assert.ok(f in shelves,f);
  await click(page,online?'[data-online]':'[data-mode=pvp]');
  await click(page,'[data-shelf="'+shelves[f]+'"]');
  await click(page,'[data-format="'+f+'"]');
  if(f==='pairs')await click(page,'[data-opt=silent]');
  if(f==='bank')await click(page,'[data-opt=laps-1]');
  if(f==='raid')await click(page,'[data-opt=next-boss]');
  if(!online && args.includes('--names')) {
    while(await page.locator('[data-opt=more]:enabled').count())await click(page,'[data-opt=more]');
    await page.locator('input[data-player]').evaluateAll(inputs=>inputs.forEach((input,i)=>{
      const names=['Capitano Michele','Fuoriclasse_2048','KnightsOfAurelia','Clara Da Meloria',
        'Alessandro Russo','GioiaDelMondo_88','Thunderbolt 1986','LancillottoDelRe','Sabrina & Amiche','FiammaDiMezzodì'];
      input.value=names[i].slice(0,input.maxLength);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    }));
  }
}

async function checkBoard(page,where) {
  await page.waitForFunction(()=>{
    const a=window.__VA.director.formats;
    return a?.table?.ready && !a.stage.busy && !a.table.docking &&
      (a.game.end || document.querySelector('.va-hud[data-deck="1"]'));
  },null,{timeout:80000}).catch(async e=>{
    console.error(where,await page.evaluate(()=>{
      const {director,factory,rm}=window.__VA,a=director.formats,t=a?.table;
      return {ready:t?.ready,active:t?.active,docking:t?.docking,dirty:t?.dirty,filming:t?.filming,
        pending:rm.pendingCompiles,printing:factory.printing.size,prepared:factory.prepared.size,
        plates:t && [...t.plates.live].map(([key,v])=>[key,v.piece.card?.id,!!v.slab,!!v.cover,!!v.flight,!!v.throw])};
    }).catch(()=>null));
    throw e;
  });
  await page.waitForTimeout(850);
  const errors=await page.evaluate(()=>{
    const {sm,director,hud}=window.__VA;
    const a=director.formats;
    const issues=[];
    if (window.initialScene!==sm.scene || !hud.hasDeck || a.table.director!==director) issues.push('Tabellone scollegato');
    if (document.querySelector('.mt-console,.va-formats-key,.mx-lobby')) issues.push('Comandi duplicati');
    if (a.game.kind==='bank' && a.table.pos.result) {
      for (const plate of document.querySelectorAll('.mt-insert:has(.mt-notes)')) {
        const labels=plate.querySelectorAll('.mt-notes span');
        if(labels.length>1)issues.push('Troppi totali sulla stessa pedana');
        const result=plate.nextElementSibling?.querySelector('.mt-label');
        if(result && labels.length && labels[0].getBoundingClientRect().top < result.getBoundingClientRect().bottom-1)
          issues.push('Totale dei voti sovrapposto alla carta');
      }
    }
    const selector=a.game.end?'.va-victory [data-rematch]':'.va-tile[data-mx],.va-dock__extras input';
    for (const el of document.querySelectorAll(selector)) {
      if (el.disabled || el.closest('.va-hidden,[hidden],[inert]') || !el.offsetWidth) continue;
      const r=el.getBoundingClientRect();
      const top=document.elementFromPoint(r.x+r.width*.5,r.y+r.height*.5);
      if(!el.contains(top))issues.push((el.dataset.mx||el.tagName)+' coperto da '+top?.outerHTML.slice(0,100));
    }
    return issues;
  });
  if(errors.length)await shot(page,'geometria-'+where,false);
  assert.deepEqual(errors,[],where);
}

async function playUI({max=800, stopAt=0, until, fixed=false, voteBoth=false, moves, online=false, seat:actor, cinema=false}) {
  const app = window.__VA.director.formats;
  const game = app.game;
  const f = game.options.format;
  const journal = [];
  const cover = document.querySelector('.va-hud');
  const fail = text => {throw new Error(f+' / '+game.phase+' / '+game.log.length+' · '+text+'\n'+cover.innerText.slice(0,800))};
  const get = s => [...cover.querySelectorAll(s)].find(el=>!el.closest('[inert], .va-hidden, [hidden]') && !el.classList.contains('va-hidden'));
  function click(s) {
    const b = get(s);
    if (!b || b.disabled || b.closest('[inert]')) fail('Comando assente '+s);
    b.click();
  }
  const action = s => click('[data-mx="'+s+'"]');
  const card = i => click('[data-card="'+i+'"]');
  const slot = i => action('slot-'+i);
  const type = (value) => {
    const input = get('.va-dock__extras input:not([type=range])');
    input.value = value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const phases = {};
  async function skip(){
    const until=performance.now()+(cinema?480000:45000);
    while(app.stage.busy && performance.now()<until) {
      const btn=get('[data-mx="skip"]');
      if(btn && !cinema) btn.click();
      await new Promise(resolve=>requestAnimationFrame(resolve));
    }
    await Promise.resolve();
    if (app.stage.busy) fail(cinema?'Regia bloccata':'Salta non interrompe la presentazione');
  }
  function firstChoice(seat) {
    const choices = game.moves(seat);
    const pick = choices.find(m=>m.t==='fight' || m.t==='pass') || choices.find(m=>m.t!=='back');
    if (pick?.t === 'hint') return {...pick, text:'Zaffirissimo'};
    return pick;
  }
  const solved = ['popeye','peppino-spaghetti','mr-bean','homer-simpson','l-lawliet','usopp','mr-satan'];
  while (!game.end && journal.length < max) {
    if (app.stage.busy) { await skip(); }
    const before = game.log.length, phase = game.phase, seat = actor ?? game.waiting[0];
    if (get('[data-mx="unseal"]')) {
      if (get('.mt-table [data-card], .mt-table [data-specimen], .mt-table [data-slot], .va-dock__extras input')) fail('Informazione privata prima dello sblocco');
      action('unseal');
    }
    if ((stopAt || until) && before >= stopAt && (!until || phase === until)) break;
    let m = moves ? moves[before] : window.plan ? window.plan(game,seat) : firstChoice(seat);
    if (f === 'puzzle' && phase === 'puzzle' && fixed) {
      m = { t:'put', a:game.hand.findIndex(c=>c.id === solved[before]), b:before };
    } else if (voteBoth && phase === 'raise') m = { t:'raise' };
    else if (voteBoth && phase === 'call') m = { t: game.index === 0 ? 'fold':'call' };
    else if (phase === 'return') m = {t:'return', a:game.index};
    phases[phase] = (phases[phase] || 0)+1;
    switch(m.t) {
      case 'offer':
      case 'bet': slot(m.a); break;
      case 'take':
      case 'vote': card(m.a); break;
      case 'hint':
        card(m.a);
        type('due parole');
        action('hint');
        if (game.log.length !== before || !get('.mx-error')?.textContent) fail('Indizio illegale accettato');
        type(m.text); action('hint');
        if (!online && (!get('.mt-offer.is-secret') || get('.mt-offer[data-specimen], .mt-cardname'))) fail('Indizio non cieco');
        break;
      case 'recruit':
      case 'attack':
      case 'crown':
        card(m.a); action(m.t); break;
      case 'put':
        if (get('[data-card]')) card(m.a);
        slot(m.b); break;
      case 'swap':
        slot(m.a); slot(m.b); action('swap'); break;
      case 'return':
        slot(m.a); action('return'); break;
      case 'choose':
        type('Punto su A. <b>Sicuro?</b>');
        click('[data-bank="'+m.a+'"]'); break;
      case 'bid': {
        const input = get('.va-dock__extras input[type="range"]');
        if (Number(input.max)!==game.limit(seat)) fail('Budget errato');
        input.value = m.a;
        input.dispatchEvent(new Event('input',{bubbles:true}));
        action('bid'); break;
      }
      case 'reward': click('[data-prize="'+game.prizes[m.a]+'"]'); break;
      case 'train': slot(m.a); click('[data-train="'+m.b+'"]'); break;
      case 'tag': {
        slot(m.a);
        for(let i=0;i<3 && !get('[data-mx="tag-'+m.b+'"]');i++) action('tag-next');
        action('tag-'+m.b);
        break;
      }
      case 'refresh':
        if (phase === 'formation') { action('refresh'); break; }
        // fall through
      case 'recover':
      case 'adopt':
        card(m.a); slot(m.b); break;
      default: action(m.t);
    }
    // A real room commits only after the relay has acknowledged the command.
    // The test runner waits for every other screen before the next decision.
    if (online) return {phase,move:m.t,seat};
    await Promise.resolve();
    if (app.stage.busy) await skip();
    if (game.log.length !== before+1) fail('Comando ignorato '+ JSON.stringify(m));
    journal.push(m.t);
    if (!(journal.length%6)) await new Promise(resolve=>requestAnimationFrame(resolve));
  }
  if (!game.end && journal.length>=max) fail('Troppi turni');
  if (game.end) {
    if (!get('.mt-table[data-final]') || !get('[data-rematch]')) fail('Verdetto mancante');
    if (fixed && game.scores[0]!==7) fail('La soluzione 7–0 non vince');
    if (get('.mx-clue b')) fail('Testo interpretato come HTML');
  }
  return {phases, log:game.log.length, bouts:game.bouts.length, result:game.verdict?.title};
}

// Actual pointer and keyboard input against the projected geometry. Surface
// coordinates move with the rig, even on a board whose decisions did not change.
async function hands(page) {
  const wait=fn=>page.waitForFunction(fn,null,{timeout:16000});
  const ready=()=>checkBoard(page,'materiali');
  const centre=async s=>{
    const loc=page.locator(s).first();
    await loc.waitFor({state:'visible'});
    const p=await loc.evaluate(hit);
    assert.ok(p.accessible, s+' coperto da '+p.top);
    return p;
  };
  const drag=async(s,to)=>{
    const start=await centre(s), dest=await centre(to);
    await page.mouse.move(start.x,start.y,{steps:5});
    await page.mouse.down();
    await page.mouse.move(dest.x,dest.y,{steps:16});
    await page.mouse.up();
  };
  const key=k=>page.keyboard.press(k);
  const closeInspect=async()=>{
    await key('Escape');
    await wait(()=>!__VA.director.inspect.active && !__VA.director.formats.pickup);
    await page.waitForTimeout(360);
  };
  await click(page,'[data-howto]');
  await click(page,'.va-howto [data-manual="1"]');
  await shot(page,'guida-online');
  await page.locator('.va-howto [data-manual="1"]').focus();
  await key('Tab');
  assert.ok(await page.evaluate(()=>document.activeElement?.matches('[data-howto-close]')));
  await key('Tab');
  assert.ok(await page.evaluate(()=>document.activeElement?.matches('[data-howto-open]')));
  await key('Enter');
  await page.locator('.va-lobby [data-code]').waitFor({state:'visible'});
  await click(page,'.va-lobby [data-back]');
  await click(page,'[data-mode=pvp]');
  await key('ArrowRight');
  await key('End');
  await page.locator('[data-format=comeback][aria-pressed=true]').waitFor();
  await key('Home');
  await key('ArrowDown');
  await page.locator('[data-format=market][aria-pressed=true]').waitFor();
  await key('?');
  await page.locator('.va-setup__rules[open]').waitFor();
  await key('Escape');
  await page.locator('.va-setup__rules:not([open])').waitFor();
  await shot(page,'scelta');
  await click(page,'[data-create]');
  await ready();
  await key('ArrowRight');
  await wait(()=>document.querySelector('[data-card="1"][aria-pressed=true]'));
  const current=await page.evaluate(()=>__VA.director.gs.current.id);
  const pick=await centre('[data-card="1"]');
  await page.mouse.click(pick.x,pick.y,{button:'right'});
  await wait(()=>__VA.director.inspect.active && document.querySelector('.mt-file'));
  assert.equal(await page.locator('.mt-file').getAttribute('data-specimen'),current);
  await shot(page,'esamina');
  await key('f');
  await shot(page,'dorso');
  await closeInspect();
  await ready();
  await drag('[data-card="1"]','[data-slot="3"]');
  await wait(()=>__VA.director.formats.game.log.length===1);
  await ready();
  assert.equal(await page.evaluate(()=>__VA.director.formats.game.teams.flat()[3]?.id ?? __VA.director.formats.game.teams[1][3]?.id),current);
  await shot(page,'piazzamento');
  await key('s');
  await page.locator('[data-team-close]').waitFor({state:'visible'});
  await shot(page,'squadre');
  assert.ok((await page.locator('.va-team').boundingBox()).width>600,'Squadre troppo strette');
  assert.equal(await page.locator('.va-team__cell:not(.is-empty) .va-team__face[src]').count(),1);
  await key('Escape');
  await page.locator('[data-team-close]').waitFor({state:'hidden'});
  await key('l');
  await page.locator('.mx-book').waitFor({state:'visible'});
  await click(page,'.mx-divider:has-text("Squadre")');
  await click(page,'[data-review="3"]');
  await wait(()=>__VA.director.inspect.active);
  await shot(page,'fascicolo');
  await closeInspect();
  await page.locator('.mx-divider[aria-pressed=true]:has-text("Squadre")').waitFor({state:'visible'});
  await key('Escape');
  await page.locator('.mx-book').waitFor({state:'hidden'});
  await key('2');
  await wait(()=>__VA.director.formats.game.log.length===2);
  await ready();
  // The actual drawer keys must also accept the dragged card.
  await drag('[data-card="0"]','.va-tile[data-key]:enabled');
  await wait(()=>__VA.director.formats.game.log.length===3);
  await page.evaluate(playUI,{until:'swap'});
  await ready();
  await drag('[data-slot="1"]','[data-slot="3"]');
  await wait(()=>document.querySelector('[data-mx=swap]:enabled'));
  await press(page,'[data-mx=swap]');
  await wait(()=>__VA.director.formats.game.log.length===15);
  await page.evaluate(playUI,{});
  await ready();
  await page.evaluate(()=>{
    window.endEvents=[];
    for (const type of ['pointerdown','pointerup','click'])
      document.addEventListener(type,e=>window.endEvents.push([type,e.target.closest('button')?.dataset.mx,e.clientX,e.clientY]),true);
  });
  await click(page,'.va-victory [data-mx=results]');
  await wait(()=>document.querySelector('.mx-book'));
  await click(page,'.mx-recap summary');
  await click(page,'[data-mx=watch-0]');
  await wait(()=>__VA.director.formats.stage.busy && __VA.director.slabs[0].some(Boolean));
  await shot(page,'replay');
  await key('Escape');
  await page.locator('.mx-recap[open] [data-mx=watch-0]').waitFor({state:'visible'});
  await shot(page,'ritorno-al-registro');
  await key('Escape');
  await ready();
  await click(page,'.va-victory [data-title]');
  await page.locator('[data-mode=pvp]').first().waitFor({state:'visible'});
  console.log('PC · selezione, ispezione, piazzamento, squadre, registro, scambio e replay OK');
}

async function campaignTest(page) {
  const {checkRules} = await import('./check-table-rules.mjs');
  const {createServer} = await import('vite');
  const api = await createServer({configFile:false, appType:'custom', logLevel:'error',
    server:{middlewareMode:true,hmr:false,ws:false,watch:null}, optimizeDeps:{noDiscovery:true}});
  let campaigns;
  try { campaigns=await checkRules(name=>api.ssrLoadModule('/src/'+name+'.ts')); }
  finally { await api.close(); }
  const resume=async()=>{
    await setup(page,'survival');
    await click(page,'[data-resume]');
    await checkBoard(page,'ripresa');
  };
  for (const {seed,moves,success,lives} of campaigns) {
    await page.evaluate(seed=>localStorage.setItem('va.survival.v1', JSON.stringify({v:1,seed,name:'Mira',moves:[]})),seed);
    await resume();
    const stopAt = moves.findIndex(m=>m.t==='reward') + 1;
    if (stopAt) {
      await page.evaluate(playUI, {moves,stopAt});
      await shot(page,'premio-'+seed);
      await page.keyboard.press('Escape');
      await click(page,'.va-modal [data-yes]');
      await page.locator('[data-mode=pvp]').first().waitFor({state:'visible'});
      await resume();
      assert.equal(await page.evaluate(()=>__VA.director.formats.game.log.length),stopAt);
    }
    await page.evaluate(playUI,{moves});
    const result = await page.evaluate(()=>{
      const g=__VA.director.formats.game;
      return [g.verdict.success,g.lives,g.log.length,localStorage.getItem('va.survival.v1')];
    });
    assert.deepEqual(result,[success,lives,moves.length,null]);
    await checkBoard(page,'campagna');
    if (success) await shot(page,'consiglio-finale');
    await click(page,'.va-victory [data-title]');
    await page.locator('[data-mode=pvp]').first().waitFor({state:'visible'});
    console.log('Campagna',seed,success?'Consiglio sconfitto':'Eliminazione',moves.length,'mosse');
  }
  assert.equal(await page.evaluate(()=>Number(localStorage.getItem('va.survival.best'))),10);
  console.log('Campagne complete · tutti i premi, rientro, eliminazione e vittoria al Consiglio OK');
}

async function cycleTest(page) {
  const loops=Number(arg('--loops')||2);
  for(let n=0;n<loops;n++){
    for (const format of formats) {
      await setup(page,format);
      if(await page.locator('[data-resume]').count())await click(page,'.va-lobby [data-create]');
      await click(page,'.va-lobby [data-create]');
      await checkBoard(page,format);
      await page.keyboard.press('Escape');
      await click(page,'.va-modal [data-yes]');
      await page.locator('[data-mode=pvp]').first().waitFor({state:'visible'});
      const leak=await page.evaluate(()=>{
        const {sm,director,backend}=window.__VA;
        return !!director.formats || !!director.onlineProbe() || sm.scene!==window.initialScene ||
          backend!=='webgpu' || !!sm.scene.getObjectByName('Apparati di gioco') ||
          !!document.querySelector('.mt-table, .mx-stage, [data-format]');
      });
      assert.equal(leak,false,format+' non rimosso al ritorno al titolo');
    }
    console.log('Ciclo',n+1,'·',formats.length,'modalità, stessa scena e nessun tavolo superstite');
  }
}

async function localTest(page) {
  for (const format of formats) {
    try {
      await setup(page,format);
      await shot(page,format+'-menu');
      if(await page.locator('[data-resume]').count())await click(page,'.va-lobby [data-create]');
      await click(page,'.va-lobby [data-create]');
      await checkBoard(page,format);
      if(await page.locator('[data-mx=unseal]').count()) {
        await press(page,'[data-mx=unseal]');
        await checkBoard(page,format+'-privato');
      }
      await shot(page,format+'-tavolo');
      if (format==='auction') await press(page,'[data-mx=bid-up5]');
      if (format===formats[0] || args.includes('--board')) {
        await press(page,'[data-menu]');
        await click(page,'.va-modal [data-help]');
        await page.locator('.va-modal .mx-instructions').waitFor({state:'visible'});
        await shot(page,format+'-regole');
        await page.keyboard.press('Escape');
        await page.locator('.va-modal').first().waitFor({state:'hidden'});
      }
      const result=await page.evaluate(playUI,{voteBoth:format==='allin',fixed:format==='puzzle',cinema:args.includes('--cinema')});
      console.log(format,JSON.stringify(result));
      await checkBoard(page,format+'-verdetto');
      await shot(page,format+'-verdetto');
      await click(page,'.va-victory [data-mx=results]');
      await page.locator('.mx-book').waitFor({state:'visible'});
      await shot(page,format+'-registro');
      await click(page,'[data-mx=close-modal]');
      await click(page,'.va-victory [data-rematch]');
      await page.waitForFunction(()=>!__VA.director.formats.game.end);
      // During an entrance Escape skips the film, then it opens the pause menu.
      await checkBoard(page,format+'-rivincita');
      await page.keyboard.press('Escape');
      await click(page,'.va-modal [data-yes]');
      await page.locator('[data-mode=pvp]').first().waitFor({state:'visible'});
      await page.waitForTimeout(620);
    } catch (e) {
      await shot(page,format+'-errore',false);
      console.error(await page.evaluate(()=>document.querySelector('.va-hud').innerText.slice(-600)));
      throw e;
    }
  }
}

async function main() {
  try {
    await session();
    if(rooms) {
      await require('./test-tabletop.cjs').roomTest({base,screen,formats,setup,ready,playUI,press,shot,checkBoard,click,args});
    } else {
      for (size of sizes) {
        if(output && sizes.length>1)screens=path.join(output,size.join('x'));
        const page=await screen();
        await shot(page,'menu');
        if (args.includes('--hands')) {
          try { await hands(page); }
          catch (e) {
            await shot(page,'errore-controlli',false);
            console.error(await page.evaluate(()=>{
              const a=__VA.director.formats;
              return [window.endEvents,!!a?.modal,!!a?.pickup,a?.stage.busy,a?.game?.phase,
                document.querySelector('.va-hud').innerText.slice(-420)];
            }));
            throw e;
          }
        } else if (args.includes('--campaign')) await campaignTest(page);
        else if (args.includes('--soak')) await cycleTest(page);
        else await localTest(page);
        assert.deepEqual(await page.evaluate(()=>window.__GAME.errors),[]);
        await page.close();
      }
    }
    assert.deepEqual(errors,[]);
  } finally { await browser?.close(); await server?.close(); }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
