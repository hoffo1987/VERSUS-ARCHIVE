#!/usr/bin/env node
/**
 * Browser regression for all new tables. The rapid pass loads the actual UI and rules, with the
 * WebGL stage replaced by a clock so hundreds of decisions can use real buttons in a headless run.
 * --game uses the live renderer and title, including entrances, replays and exits.
 * --studio isolates the cabinet. --graded enables the title LUT, --native allows WebGPU.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const html = '<!doctype html><html lang="it"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div class="va-hud" id="hud"></div></body></html>';
const fs = require('node:fs/promises');
const args = process.argv.slice(2);
const arg = (k) => args.includes(k) ? args[args.indexOf(k)+1] : undefined;
const real = args.includes('--game');
const studio = !real && args.includes('--studio');
const output = arg('--screens');
let screens = output;
const timeout = 120000;
const errors = [];
let server, browser, base;

// Build one immutable copy of the decision screens in memory. All four viewport sizes and
// all seats then load the same snapshot, without re-transforming the full renderer per tab.
async function tableShell() {
  const { build } = await import('vite');
  const id = 'virtual:table-ui';
  const built = await build({
    logLevel: 'error',
    plugins: [{ name:'table-test-entry', resolveId(k) { if (k===id) return '\0'+id; }, load(k) {
      if (k==='\0'+id) return `
        import '/src/style.css';
        import '/src/ui/HUDController.ts';
        import { ModeApp } from '/src/ui/modes/ModeApp.ts';
        import { savedTableTicket } from '/src/net/tableTicket.ts';
        import { plan } from '/src/game/modes/players.ts';
        import { installFormFactor } from '/src/engine/formFactor.ts';
        import * as THREE from 'three/webgpu';
        import {slotCenter} from '/src/engine/layout.ts';
        window.tableDeps = {ModeApp, savedTableTicket, plan, installFormFactor, THREE, slotCenter};
        ${studio ? `
          import * as T from 'three/webgpu';
          import {bakeStudio} from '/src/engine/studio.ts';
          import {Grade} from '/src/engine/grade/Grade.ts';
          window.makeStudio=async () => {
            const renderer=new T.WebGPURenderer({forceWebGL:${!args.includes('--native')},antialias:true});
            renderer.toneMapping=T.AgXToneMapping;
            renderer.toneMappingExposure=.7;
            renderer.shadowMap.enabled=true;
            renderer.shadowMap.type=T.PCFShadowMap;
            await renderer.init();
            const resize=()=>renderer.setSize(innerWidth,innerHeight);
            resize();
            window.addEventListener('resize',resize);
            document.body.prepend(renderer.domElement);
            bakeStudio(new T.PMREMGenerator(renderer));
            const rm={renderer,canvas:renderer.domElement,quality:'high',
              grading:${args.includes('--graded')?'new Grade()':'null'},cleanFrame:fn=>fn(),
              get size(){return {width:innerWidth,height:innerHeight}},
              render:(scene,camera)=>renderer.render(scene,camera)};
            return rm;
          };` : ''}`;
    } }],
    build: {write:false,copyPublicDir:false,cssCodeSplit:false,rolldownOptions:{input:id}},
  });
  const out = (Array.isArray(built)?built[0]:built).output;
  const files = new Map(out.map(f=>['/'+f.fileName,f]));
  const js = out.find(f=>f.type==='chunk' && f.isEntry);
  const css = out.find(f=>f.fileName.endsWith('.css'));
  const doc = html.replace('</head>','<link rel="stylesheet" href="/'+css.fileName+'"><script type="module" src="/'+js.fileName+'"></script></head>');
  return { name:'table-test-page', configureServer(s) {
    s.middlewares.use((req,res,next)=>{
      const uri=req.url.split('?')[0], file=files.get(uri);
      if(!file && uri!=='/modes-test') return next();
      const type = !file ? 'text/html; charset=utf-8' : uri.endsWith('.js') ? 'text/javascript' :
        uri.endsWith('.css') ? 'text/css' : uri.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream';
      res.setHeader('content-type',type);
      res.end(file ? file.code ?? file.source : doc);
    });
  } };
}

async function session() {
  base = arg('--base');
  if (!base) {
    const {createServer, preview} = await import('vite');
    if (args.includes('--preview')) {
      assert.ok(real, 'The built game requires --game');
      server = await preview({preview:{host:'127.0.0.1',port:5348},logLevel:'error'});
    } else {
      server = await createServer({
        cacheDir: real ? '.cache/modes/vite2' : '.cache/modes/vite-ui',
        // Vite drops a null watch option when merging the project config.
        // A test run is immutable. Never subscribe to thousands of art files.
        server: { host: '127.0.0.1', port: 5348, watch: { ignored: () => true }, hmr: false },
        plugins: real ? [] : [await tableShell()],
        optimizeDeps: real ? {} : { noDiscovery:true },
        logLevel: 'error',
      });
      await server.listen();
    }
    base = server.resolvedUrls.local[0];
  }
  console.log('Interfaccia', real ? '3D' : studio ? 'Vetrina 3D' : 'DOM', base);
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.CHROME_CHANNEL }),
    headless: true, timeout,
    args: ['--disable-background-networking', '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
      '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required', ...(real || studio ? (args.includes('--software') ?
        ['--use-angle=swiftshader','--disable-gpu-watchdog'] : ['--enable-gpu']) : ['--disable-gpu'])],
  });
}

async function screen(width = 1366, height = 768, invite = '') {
  const page = await browser.newPage({
    viewport: {width, height}, isMobile: width <= 580 || height <= 500, hasTouch: width <= 580 || height <= 500,
    deviceScaleFactor: Number(arg('--dpr') ?? 1),
    reducedMotion: !args.includes('--reduce') && (real || studio || args.includes('--motion')) ? 'no-preference' : 'reduce',
  });
  page.setDefaultTimeout(timeout);
  page.on('crash', () => console.error('Browser terminato'));
  if (real) page.on('console',m=>{ if(m.text().startsWith('[QA]')) console.log(m.text()); });
  page.on('pageerror', e => { console.error(e); errors.push(String(e)); });
  page.on('console', m => {
    if (m.type() === 'error' || m.text().includes('[Modalità]')) {
      const problem = [m.text().slice(0, 500),m.location().url].join(' ');
      console.warn(problem);
      errors.push(problem);
    }
  });
  page.on('response', r => { if (r.status()>=400 && r.url().startsWith(base)) errors.push(r.status() + ' ' + r.url()); });
  await page.route(url => url.origin !== new URL(base).origin, route => {
    // Keep this suite offline. Empty previews exercise MusicManager's local fallback.
    const u = new URL(route.request().url());
    if (u.hostname==='itunes.apple.com' || u.hostname.endsWith('.itunes.apple.com')) {
      return route.fulfill({ status:200, headers:{'Access-Control-Allow-Origin':'*'}, body:u.pathname==='/lookup'?'{"results":[]}':'' });
    }
    return route.abort();
  });
  if (real) {
    const url = new URL(args.includes('--graded') ? '/?webgl&q=medium' : '/?webgl&q=low&gfxdiag=noshadow,nopost,noprintwarm', base);
    if (args.includes('--native')) url.searchParams.delete('webgl');
    if (arg('--quality')) url.searchParams.set('q',arg('--quality'));
    if (invite) url.searchParams.set('table', invite);
    await page.goto(url.href, { waitUntil: 'commit', timeout });
    console.log('Caricamento del gioco');
    await page.waitForFunction(() => window.__GAME?.ready, null, {timeout: 480000});
    console.log('Gioco pronto', await page.evaluate(()=>window.__VA.backend));
    if (!invite) {
      await page.waitForTimeout(1200);
      await shot(page, 'titolo');
      await page.locator('.va-formats-key').click();
    }
    await page.waitForFunction(() => window.__VA.director.formats, null, {timeout});
    await page.evaluate(() => { window.table = window.__VA.director.formats; });
  } else {
    // Load from the same real HTTP origin as the WebSocket server (Chromium local-network checks).
    const root = server ? '/modes-test' : '/src/ui/modes/catalog.ts';
    await page.goto(new URL(root + (invite ? '?table=' + invite : ''), base).href, {timeout});
    await mountTable(page,invite);
  }
  console.log('Vista pronta',width,height);
  return page;
}

async function mountTable(page,invite='') {
    if (!server) await page.setContent(html);
    await page.evaluate(async (invite) => {
      const { ModeApp } = window.tableDeps || await import('/src/ui/modes/ModeApp.ts');
      const { savedTableTicket } = window.tableDeps || await import('/src/net/tableTicket.ts');
      const { plan } = window.tableDeps || await import('/src/game/modes/players.ts');
      if (!window.tableDeps) {
        await import('/src/style.css');
        await import('/src/ui/HUDController.ts');
      }
      const { installFormFactor } = window.tableDeps || await import('/src/engine/formFactor.ts');
      installFormFactor();
      const noop = () => {};
      // Run the same table projection even in the rules suite. Only GPU
      // resources and the heavy photographic slab are replaced. --game
      // independently exercises their real lighting, mounting and disposal.
      const {THREE:T,slotCenter} = window.tableDeps;
      const scene = new T.Scene(), camera = new T.PerspectiveCamera();
      const slabRoot = new T.Group(); scene.add(slabRoot);
      const snap = pose => {
        if(typeof pose==='string')return;
        camera.position.set(...pose.position);
        camera.lookAt(...pose.target);
        camera.aspect=innerWidth/innerHeight;
        camera.fov=pose.fov;
        camera.updateProjectionMatrix();camera.updateWorldMatrix();
      };
      const fakeSlab=()=>({group:new T.Group(),body:new T.Group(),caseLight:{},dim:{},setSealed:noop,sweep:noop,dispose:noop});
      const lens=document.createElement('div');
      document.querySelector('#hud').append(lens);
      const inspect={
        open(slab){this.active=true;this.slab=slab;return true;},
        abort(){this.active=false;this.slab=null;},
        handleKey(e){if(e.key==='Escape')this.abort();},
      };
      const app = new ModeApp({
        rm: await window.makeStudio?.(),
        audio: {play:noop},
        factory:{createReady:async()=>fakeSlab(),trim:noop},
        hud: {inspectUi:{el:lens},mountFormats: el=>document.querySelector('#hud').append(el),formatTitle:noop,formatBoard:noop},
        sm: {scene,slabRoot,rig:{camera,snap,goTo:snap,kick:noop},setTurn:noop,hazePulse:noop,resetScore:noop,
          slots:[0,1].map(p=>Array.from({length:7},(_,i)=>({center:slotCenter(p,i),dock:noop,release:noop,flare:noop,setState:noop}))),
          dock:noop,setScore:noop,setSideLabels:noop,scoreWave:noop,pedestal:{setGlow:noop,present:noop,launch:noop}},
      },{clear:noop,root:new T.Group(),sync:noop,highlight:noop},noop,noop,inspect,savedTableTicket() || invite || undefined);
      app.stage.show = async () => {};
      app.fast = true;
      window.table = app;
      window.plan = plan;
      {
        let last=0;
        const frame=now=>{
          if (app.game || window.makeStudio && now-last>app.frameInterval) {app.drawCabinet(now);last=now;}
          requestAnimationFrame(frame);
        };
        requestAnimationFrame(frame);
      }
    }, invite);
}

const click = async (target) => {
  if (real || args.includes('--direct')) {
    await target.waitFor({state:'visible'});
    await target.evaluate(b=>b.click());
  } else await target.click();
};
// A projected control moves every frame with the camera, so Playwright's
// pixel-perfect "stable" check cannot be used. Still go through a real pointer
// and fail if the centre is clipped, obscured or covered by another control.
async function press(target) {
  if (!real) return click(target);
  await target.waitFor({state:'visible'});
  const point=await target.evaluate(async el=>{
    let last=el.getBoundingClientRect();
    for(let i=0;i<100;i++) {
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const r=el.getBoundingClientRect(), x=r.x+r.width/2, y=r.y+r.height/2;
      if(r.width>1 && r.height>1 && Math.abs(last.x-r.x)+Math.abs(last.y-r.y)<1.5 &&
        el.contains(document.elementFromPoint(x,y))) return {x,y};
      last=r;
    }
    throw Error('Comando irraggiungibile sul tavolo '+el.outerHTML.slice(0,170)+' '+JSON.stringify(last));
  });
  await target.page().mouse.click(point.x,point.y);
}
const key = (page,k) => click(page.locator('[data-mx="'+k+'"]:visible').first());
async function shot(page, name) {
  if (!screens) return;
  await fs.mkdir(screens, {recursive:true});
  await page.evaluate(() => document.fonts.ready);
  if ((studio || real) && name.startsWith('vetrina-')) {
    await page.waitForFunction(() => {
      const {cabinet} = window.table.exhibit;
      return cabinet.arrive >= .998 && cabinet.format === window.table.lobby.format;
    },null,{timeout});
  }
  if (real && await page.locator('.mt-table:visible').count()) {
    await page.waitForFunction(()=>window.table.table?.ready,null,{timeout});
    await page.waitForTimeout(540);
  }
  await page.waitForTimeout(name.startsWith('vetrina-') ? 650 : 470);
  if (studio || real) {
    const pocket = await page.evaluate(() => {
      const marker = document.querySelector('.mx-page:not([hidden]) .mx-pocket:not([hidden])');
      if (!marker || !marker.offsetWidth) return;
      const r = marker.getBoundingClientRect();
      const bar = marker.parentElement.querySelector('.mx-toolbar, .mx-lobby-head').getBoundingClientRect();
      const page = document.querySelector('.mx-page');
      return [r.top, bar.top - r.bottom, page.scrollHeight - page.clientHeight];
    });
    if (pocket) assert.ok(pocket[0] >= -1 && pocket[1] >= 0 && pocket[2] <= 1, name+' · vetrina mobile fuori area '+pocket);
  }
  await page.screenshot({path: path.join(screens,name+'.jpg'), quality:92, timeout});
}

const sections = {
  box:'versus', market:'versus', gift:'versus', allin:'versus', comeback:'versus',
  bank:'party', pairs:'party', thrones:'party', auction:'party', king:'party',
  raid:'coop', puzzle:'coop', survival:'campaign',
};
async function setup(page, f) {
  await key(page, sections[f]);
  const btn = page.locator('.mx-index-entry[data-format="'+f+'"]');
  if (await btn.getAttribute('aria-pressed') !== 'true') await click(btn);
  await key(page,'setup');
}
async function status(page) {
  return page.evaluate(() => {
    const app = window.table;
    const g = app.game;
    const el = document.querySelector('.mx-page');
    return [g?.phase, g?.log.length, g?.options.format, el.scrollWidth-el.clientWidth, el.scrollHeight-el.clientHeight, app.stage.busy];
  });
}
async function catalog(page) {
  await shot(page, 'indice');
  for (const f of Object.keys(sections)) {
    await setup(page,f);
    if (['raid','king','pairs'].includes(f)) await shot(page, 'config-'+f);
    await key(page,'guide');
    await key(page,'understood');
    await key(page,'back');
  }
  await key(page,'join');
  await key(page,'enter');
  assert.ok(await page.locator('.mx-error').textContent());
  await key(page,'back');
  console.log('Catalogo, configurazioni, regole e invito non valido OK');
}

/** Traverse the gameplay controls, including seat changes and private ballots, without calling Match.play. */
async function playUI({max=800, stopAt=0, until, fixed=false, voteBoth=false, moves, online=false}) {
  const app = window.table;
  const game = app.game;
  const f = game.options.format;
  const journal = [];
  const cover = document.querySelector('.mx-page');
  const fail = text => {throw new Error(f+' / '+game.phase+' / '+game.log.length+' · '+text+'\n'+cover.innerText.slice(0,800))};
  const get = (s) => cover.querySelector(s);
  function click(s) {
    const b = get(s);
    if (!b || b.disabled || b.closest('[inert]')) fail('Comando assente '+s);
    b.click();
  }
  const action = s => click('[data-mx="'+s+'"]');
  const card = i => click('[data-card="'+i+'"]');
  const slot = i => click('[data-slot="'+i+'"]');
  const type = (value) => {
    const input = get('input[type="text"]');
    input.value = value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  };
  const phases = {};
  function firstChoice(seat) {
    const choices = game.moves(seat);
    const pick = choices.find(m=>m.t==='fight' || m.t==='pass') || choices.find(m=>m.t!=='back');
    if (pick?.t === 'hint') return {...pick, text:'Zaffirissimo'};
    return pick;
  }
  const solved = ['popeye','peppino-spaghetti','mr-bean','homer-simpson','l-lawliet','usopp','mr-satan'];
  while (!game.end && journal.length < max) {
    if (app.stage.busy || cover.hidden) fail('Si attende lo spettacolo');
    const before = game.log.length, phase = game.phase, seat = game.waiting[0];
    if (get('[data-mx="unseal"]')) {
      if (get('[data-card], .mx-plate, .mx-decision, [data-slot], input')) fail('Informazione privata prima dello sblocco');
      action('unseal');
    }
    // The tight loop coalesces paints. Check the real geometry on the first
    // decision and on any stop, not between two unrendered synchronous clicks.
    if (!journal.length || ((stopAt || until) && before >= stopAt && (!until || phase === until))) {
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      if (app.table?.dirty) app.table.frame(performance.now());
      if (!get('.mt-table[data-board]') || get('.mx-plate, .mx-decision, .mx-hand')) fail('Tabellone 3D assente');
      // A fresh table slides its keyboard up from inside the cabinet.
      for (let frame=0; frame<120 && get('.mt-console')?.hidden; frame++)
        await new Promise(resolve=>requestAnimationFrame(resolve));
      if (get('.mt-console').clientWidth < 100) fail('Comandi non proiettati');
      if (!app.table?.active || app.coversTable) fail('La partita non usa la scena del tavolo');
      const surfaces=app.table.plates.live;
      for(const node of cover.querySelectorAll('[data-pin][data-specimen]')) {
        const rendered=surfaces.get(node.dataset.pin);
        if (!rendered || rendered.piece.card.id!==node.dataset.specimen || !rendered.group.parent) fail('Lastra fuori scena '+node.dataset.pin);
      }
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
        if (!get('.mt-offer.is-secret') || get('.mt-offer[data-specimen], .mt-cardname')) fail('Indizio non cieco');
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
        const input = get('input[type="range"]');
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
    if (app.stage.busy) {
      const skip = document.querySelector('.mx-stage [data-mx="skip"]');
      if (!skip) fail('Comando Salta mancante');
      skip.click();
      await new Promise(resolve=>requestAnimationFrame(resolve));
      if (app.stage.busy || cover.hidden) fail('Tavolo ancora nascosto dopo Salta');
    }
    if (game.log.length !== before+1) fail('Comando ignorato '+ JSON.stringify(m));
    journal.push(m.t);
  }
  if (!game.end && journal.length>=max) fail('Troppi turni');
  if (game.end) {
    if (!get('.mt-table[data-final]') || !get('[data-mx="again"]')) fail('Verdetto mancante');
    if (fixed && game.scores[0]!==7) fail('La soluzione 7–0 non vince');
    if (get('.mx-clue b')) fail('Testo interpretato come HTML');
  }
  return {phases, log:game.log.length, bouts:game.bouts.length, result:game.verdict?.title};
}

async function nameSeats(page) {
  if (!args.includes('--names')) return;
  await page.locator('.mx-names .mx-input:enabled').evaluateAll(fields=>{
    const names=['Capitano Michele','Fuoriclasse_2048','KnightsOfAurelia','Clara Da Meloria',
      'Alessandro Russo','GioiaDelMondo_88','Thunderbolt 1986','LancillottoDelRe','Sabrina & Amiche','FiammaDiMezzodì'];
    fields.forEach((input,i)=>{
      input.value=names[i].slice(0,input.maxLength);
      input.dispatchEvent(new Event('input',{bubbles:true}));
    });
  });
}

async function allModes(page) {
  const results = [];
  for (const f of arg('--formats')?.split(',') ?? Object.keys(sections)) {
    await setup(page,f);
    if (real && !await page.evaluate(()=>window.table.fast)) await key(page,'speed');
    if (f==='pairs') await key(page,'silent');
    if (f==='market') { await key(page,'allin'); await key(page,'comeback'); }
    if (f==='king' || f==='thrones' || f==='auction' || f==='bank' && args.includes('--names')) {
      while (await page.locator('[data-mx="more"]').isEnabled()) await key(page,'more');
    }
    await nameSeats(page);
    await key(page,'start');
    if (f === 'survival') {
      for (const k of ['refresh','back']) await key(page,k);
      await press(page.locator('[data-slot="3"]'));
      await press(page.locator('[data-slot="0"]'));
      await key(page,'swap');
      assert.equal(await page.evaluate(()=>window.table.game.log.at(-1)?.move.t),'swap');
      const team = () => page.evaluate(() => JSON.stringify([window.table.game.seed,window.table.game.crew.map(c=>c.id)]));
      const first = await team();
      await key(page,'menu'); await key(page,'exit'); await key(page,'resume');
      assert.equal(first,await team());
    }
    if (await page.locator('[data-mx="unseal"]').count()) await key(page,'unseal');
    await shot(page, 'play-'+f);
    const policy = {fixed:f==='puzzle',voteBoth:f==='market'};
    if (args.includes('--moments')) {
      const steps = {
        box:['take'], market:[3,'swap','raise','call','return'], pairs:['partner'],
        raid:['formation'], puzzle:[4,'formation'], king:['attack','result'],
        bank:['vote','result'], thrones:['bet'], auction:['award'], survival:['report','reward'],
      };
      for (const step of steps[f] || []) {
        const stop = typeof step==='number' ? {stopAt:step} : {until:step};
        const state = await page.evaluate(playUI,{...policy,...stop});
        if (state.result) break;
        console.log('Momento',f,step,await status(page));
        await shot(page, f+'-'+step);
        if (args.includes('--keys') && step === 'attack') {
          await page.keyboard.press('2');
          assert.equal(await page.locator('[data-card="1"]').getAttribute('aria-pressed'),'true');
          await page.keyboard.press('1');
        }
        if (args.includes('--keys') && step === 'vote') {
          await page.keyboard.press('a');
          assert.equal(await page.evaluate(()=>window.table.game.log.at(-1)?.move.t),'vote');
        }
      }
    }
    const report = await page.evaluate(playUI,policy);
    await page.waitForSelector('.mt-table[data-final][data-board]');
    assert.equal(await page.locator('.mt-table[data-final] .mx-plate').count(),0);
    console.log(f, JSON.stringify(report));
    results.push(report);
    if (args.includes('--moments') || ['box','raid','bank','survival','auction'].includes(f)) await shot(page,'fine-'+f);
    await key(page,'book');
    if (f === 'auction') {
      assert.equal(await page.locator('[data-fixture]').count(),15);
      await page.locator('[data-fixture="0"]').click();
      await page.waitForSelector('[data-mx="watch-fixture"]');
    }
    if (f !== 'survival') {
      await page.locator('.mx-recap > summary').first().click();
      await page.waitForSelector('.mx-expanded .mx-battle-detail');
    }
    const tabs = page.locator('.mx-overlay .mx-divider');
    const count = await tabs.count();
    if (args.includes('--moments') && ['auction','king','survival','pairs'].includes(f)) await shot(page,'registro-'+f);
    if (args.includes('--keys') && f==='auction') {
      // Return to the first focus stop after opening a fixture and its recap with the pointer.
      await page.locator('.mx-overlay [data-mx="close-modal"]').focus();
      for (const k of ['Tab','ArrowRight','Tab','End']) await page.keyboard.press(k);
      assert.equal(await tabs.nth(1).getAttribute('aria-pressed'),'true');
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset.review),'6');
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset.review),'0');
      assert.equal(await page.locator('.mx-overlay .mx-rail [data-review][tabindex="0"]').count(),6);
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset.review),'6');
    }
    for (let i=0;i<count;i++) {
      await tabs.nth(i).click();
      assert.equal(await tabs.nth(i).getAttribute('aria-pressed'),'true');
      assert.equal(await page.locator('.mx-overlay .mx-folio:visible').count(),1);
      assert.equal(await page.locator('.mx-overlay .mx-folio:visible').getAttribute('aria-label'),await tabs.nth(i).locator('span').textContent());
      const spill = await page.locator('.mx-overlay').evaluate(el=>el.scrollWidth-el.clientWidth);
      assert.ok(spill < 3, 'Registro '+f+' pagina '+i+' fuori cornice di '+spill+'px');
      if (i===1 && f==='auction') {
        const cards=page.locator('.mx-overlay [data-review]');
        assert.equal(await cards.count(),42);
        assert.equal(await page.locator('.mx-overlay .mx-cost').count(),42);
        if (args.includes('--moments')) await shot(page,'registro-rose');
        const last=cards.last();
        await last.evaluate(el=>el.scrollIntoView({block:'center'}));
        const id=await last.getAttribute('data-specimen');
        const scroll=await page.locator('.mx-overlay').evaluate(el=>el.scrollTop);
        await last.click();
        assert.equal(await page.locator('.mt-file').getAttribute('data-specimen'),id);
        if (real) await page.waitForFunction(id=>window.__VA.director.inspect.slab?.spec.id===id,id,{timeout});
        if (args.includes('--moments')) await shot(page,'registro-fascicolo');
        await page.keyboard.press('Escape');
        await page.waitForSelector('.mt-file',{state:'detached'});
        assert.equal(await tabs.nth(i).getAttribute('aria-pressed'),'true');
        assert.ok(await last.evaluate((el,top)=>el===document.activeElement && Math.abs(el.closest('.mx-overlay').scrollTop-top)<2,scroll),
          'Il registro ha perso il punto di lettura');
      }
    }
    await key(page,'close-modal');
    await key(page,'again');
    await page.waitForSelector('.mt-table:not([data-final])');
    await key(page,'menu');
    if (args.includes('--moments') && ['comeback','raid','survival','pairs','auction'].includes(f)) {
      await page.waitForSelector('.mt-pause');
      await shot(page,'pausa-'+f);
      const spill = await page.locator('.mx-overlay').evaluate(el=>el.scrollWidth-el.clientWidth);
      assert.ok(spill < 3, 'Menu '+f+' fuori cornice di '+spill+'px');
    }
    await key(page,'exit');
  }
  console.log('Partite complete',results.length,results.reduce((n,a)=>a.log+n,0),'decisioni');
}

/** Real renderer. Use the exposed controls to pass every bid and put each card in the first
 * open slot. All six players get a team and the reveal plays without mocking the timeline. */
async function highlightsTest(page, skip, waitIdle) {
  for (const mode of ['auction','thrones']) {
    await setup(page,mode);
    while (await page.locator('[data-mx="more"]').isEnabled()) await key(page,'more');
    await nameSeats(page);
    if (!await page.evaluate(()=>window.table.fast)) await key(page,'speed');
    await key(page,'start');
    await page.evaluate(()=>{
      const app=window.table;
      const body=document.querySelector('.mx-page');
      let n=0;
      while (!app.game.end && n++<600) {
        if (app.stage.busy) throw new Error('Rivelazione prematura');
        const target = body.querySelector('[data-mx="unseal"]') ||
          body.querySelector('[data-mx="pass"]') || body.querySelector('button[data-slot]');
        if (!target) throw new Error('Manca una decisione in '+app.game.phase);
        target.click();
      }
      if(!app.game.end) throw new Error('Girone bloccato');
    });
    await page.waitForSelector('.mt-highlight .mt-standings');
    assert.equal(await page.locator('.mt-highlight .mt-standings > span').count(),6);
    assert.equal(await page.locator('.mt-highlight [data-specimen]').count(),6);
    assert.equal(await page.locator('.mx-stage .mx-plate').count(),0);
    await shot(page,mode==='auction'?'giornata':'trono');
    await skip();
    if (mode==='auction') {
      await key(page,'book');
      await key(page,'watch-league');
      await page.waitForSelector('.mt-highlight');
      await page.keyboard.press('Space');
      await page.waitForFunction(()=>window.table.table?.pos.number==='Giornata 2');
      await skip();
      await click(page.locator('[data-fixture="0"]'));
      await key(page,'watch-fixture');
      await page.waitForFunction(()=>window.__VA.sm.slabRoot.children.length >= 2);
      await skip();
      await page.waitForSelector('.mx-fixture[open]');
      await key(page,'close-modal');
    }
    await waitIdle();
    await key(page,'index');
    console.log(mode,'· rivelazione a sei giocatori OK');
  }
}

/** Replay the deterministic scenarios via real selections, with an exit in the middle of
 * the first prize. Seed the opening save only. After that the game owns every saved move. */
async function campaignTest(page) {
  const {checkRules} = await import('./check-table-rules.mjs');
  const {createServer} = await import('vite');
  const api = await createServer({configFile:false, appType:'custom', logLevel:'error',
    server:{middlewareMode:true,hmr:false,ws:false,watch:null}, optimizeDeps:{noDiscovery:true}});
  let campaigns;
  try { campaigns=await checkRules(name=>api.ssrLoadModule('/src/'+name+'.ts')); }
  finally { await api.close(); }
  for (const {seed,moves,success,lives} of campaigns) {
    await page.evaluate(seed=>localStorage.setItem('va.survival.v1', JSON.stringify({v:1,seed,name:'Mira',moves:[]})),seed);
    await key(page,'campaign');
    await key(page,'resume');
    const stopAt = moves.findIndex(m=>m.t==='reward') + 1;
    if (stopAt) {
      if (args.includes('--moments') && screens) {
        await page.evaluate(playUI, {moves,stopAt:stopAt-1});
        console.log('Ricompense',seed,await status(page));
        await shot(page,'ricompense-'+seed);
      }
      await page.evaluate(playUI, {moves,stopAt});
      await shot(page,'premio-'+seed);
      await key(page,'menu'); await key(page,'exit'); await key(page,'resume');
      assert.equal(await page.evaluate(()=>window.table.game.log.length),stopAt);
    }
    await page.evaluate(playUI,{moves});
    const result = await page.evaluate(()=>{
      const g=window.table.game;
      return [g.verdict.success,g.lives,g.log.length,localStorage.getItem('va.survival.v1')];
    });
    assert.deepEqual(result,[success,lives,moves.length,null]);
    if (success) await shot(page,'consiglio-finale');
    await key(page,'index');
  }
  assert.equal(await page.evaluate(()=>Number(localStorage.getItem('va.survival.best'))),10);
  console.log('Campagne complete · tutti i premi, rientro, eliminazione e vittoria al Consiglio OK');
}

async function stageTest(page) {
  console.log('Banco · visione 3D');
  const waitIdle = () => page.waitForFunction(()=> !window.table.stage.busy && !document.querySelector('.mx-page').hidden,null,{timeout});
  const skip = async () => {
    await page.waitForSelector('.mx-stage:not([hidden])',{timeout});
    await key(page,'skip');
    await waitIdle();
  };
  await setup(page,'bank');
  await key(page,'laps-1');
  if (await page.evaluate(()=> window.table.fast)) await key(page,'speed');
  await key(page,'start');
  // Never return the GSAP timeline from evaluate. It is thenable and the vault loops forever.
  await page.evaluate(()=>{ window.__VA.gsap.globalTimeline.timeScale(2); });
  for (let i=0;i<3;i++) {
    console.log('Mano',i+1,await status(page));
    if (i===1) {
      await key(page,'speed');
      await page.evaluate(()=>{ window.__VA.gsap.globalTimeline.timeScale(.3); });
    }
    await click(page.locator('[data-bank]').first());
    for (let n=0;n<2;n++) {
      await key(page,'unseal');
      await click(page.locator('[data-card="'+n+'"]'));
    }
    if (i===0) {
      console.log('Carte votate',await status(page));
      await page.waitForFunction(()=>window.__VA.sm.slabRoot.children.length >= 2,null,{timeout});
      await shot(page,'duello');
      await waitIdle();
      await page.waitForFunction(()=>window.table.table?.ready);
      assert.equal(await page.evaluate(()=>window.__VA.sm.slabRoot.children.filter(o=>o.visible).length),2);
    } else if (i===1) {
      await page.waitForSelector('.mx-stage.is-quick .mt-highlight');
      assert.equal(await page.locator('.mx-stage .mt-offer').count(),2);
      await shot(page,'rapido');
      await skip();
      await key(page,'speed');
      await page.evaluate(()=>{ window.__VA.gsap.globalTimeline.timeScale(2); });
      await shot(page,'punteggio');
    } else await skip();
    if (i!==2) await key(page,'next');
  }
  await key(page,'replay');
  await skip();
  await page.waitForSelector('.mt-table[data-final]');
  await key(page,'book');
  await click(page.locator('.mx-overlay .mx-recap > summary').first());
  await click(page.locator('.mx-overlay [data-mx="watch-0"]'));
  await skip();
  await page.waitForSelector('.mx-overlay .mx-recap[open] [data-mx="watch-0"]');
  await key(page,'close-modal');
  await key(page,'index');
  await setup(page,'puzzle');
  await key(page,'start');
  await page.waitForFunction(()=>window.__VA.entrance.active !== null && !!window.__VA.entrance.active,null,{timeout});
  await shot(page,'ingresso');
  await skip();
  for(let i=0;i<7;i++) await click(page.locator('[data-slot="'+i+'"]'));
  await key(page,'fight');
  await page.waitForFunction(()=>window.__VA.sm.slabRoot.children.length >= 2,null,{timeout});
  await page.waitForSelector('.mx-raid-meter');
  await shot(page,'obiettivo');
  await skip();
  assert.ok(await page.locator('.mt-table[data-final]').isVisible());
  await key(page,'index');
  if (args.includes('--highlights')) await highlightsTest(page,skip,waitIdle);
  await key(page,'close-index');
  await page.waitForFunction(()=>!window.__VA.director.formats && !window.__VA.entrance.active);
  await page.waitForTimeout(1000);
  await shot(page,'ritorno');
  assert.equal(await page.locator('.mx').count(),0);
  assert.equal(await page.locator('.va-formats-key').isVisible(),true);
  assert.deepEqual(await page.evaluate(()=>window.__GAME.errors),[]);
  console.log('Titolo, scontro 3D integrale, interruzione, replay, ingresso boss e ritorno OK');
}

async function cpuTest(page) {
  await setup(page,'box');
  await key(page,'cpu-1'); await key(page,'start');
  for(let i=0;i<15;i++) {
    await page.waitForFunction(()=>window.table.game.end || window.table.game.actor===0);
    if(await page.locator('.mt-table[data-final]').count()) break;
    const g = await page.evaluate(()=>window.table.game.phase);
    if (g==='offer') await press(page.locator('[data-slot]').first());
    else if (g==='take') await press(page.locator('[data-card="1"]'));
    else throw new Error('CPU · '+g);
  }
  assert.equal(await page.locator('.mt-table[data-final]').count(),1);
  await key(page,'index');
  console.log('Pacco contro la CPU OK');
}

async function threeSeats(host, format) {
  await setup(host,format);
  if (format==='bank') await key(host,'laps-1');
  await key(host,'online');
  await host.locator('.mx-name input').fill('Nina');
  await key(host,'start');
  const code = await host.locator('[data-room-code]').textContent();
  console.log('Stanza a tre',code);
  await shot(host,'attesa-ospiti');
  const a = await screen(390,844,code), b = await screen(1180,720,code);
  const pages = [host,a,b];
  for (const [i,client] of [a,b].entries()) {
    await client.locator('.mx-room input').first().fill(['Luca','Sara'][i]);
    await key(client,'enter');
    await client.waitForFunction(()=>window.table.room?.seat >= 0);
  }
  await Promise.all(pages.map(c=>c.waitForSelector('.mt-table')));
  return pages;
}

async function sealedTest(host) {
  const pages=await threeSeats(host,'thrones');
  const [a,b]=pages.slice(1);
  const hidden=async (page,phase)=>{
    await page.waitForSelector('.mt-table:has([data-watch="'+phase+'"]) .mt-pulse');
    const privateContent=page.locator('.mx-page [data-specimen], .mx-page [data-slot], .mx-flight, .mx[data-card-camera]');
    assert.equal(await privateContent.count(),0,'Carte rimaste sul tavolo dopo la conferma');
  };
  for(let turn=0;turn<8;turn++) {
    const pick=async (c,slot)=>{
      await c.waitForFunction(n=>{
        const g=window.table.game;
        return g.turn===n && !g.end && g.waiting.includes(window.table.room.seat);
      },turn);
      await press(c.locator('[data-slot="'+slot+'"]'));
    };
    const phase=turn===7?'bet':'deal';
    await pick(host,turn===7?4:turn);
    await hidden(host,phase);
    await pick(a,turn===7?2:turn);
    if(turn===0 || turn===7) {
      await hidden(a,phase);
      await host.waitForFunction(()=>window.table.game.locked.size===2);
      assert.equal(await host.locator('.mt-table [data-ink="good"]').count(),2);
      await shot(host,'attesa-'+phase);
      await shot(a,'telefono-'+phase);
      // The new book can inspect public rosters. Before the last bid, even
      // complete teams must remain unavailable on the shared display.
      await key(host,'book');
      await host.waitForSelector('.mx-overlay .mx-book');
      assert.equal(await host.locator('.mx-overlay [data-review], .mx-overlay [data-specimen], .mx-overlay .mx-rail').count(),0);
      await key(host,'close-modal');
      await hidden(host,phase);
    }
    await pick(b,turn===7?0:turn);
  }
  await Promise.all(pages.map(c=>c.waitForSelector('.mt-table[data-final]')));
  const results=await Promise.all(pages.map(c=>c.evaluate(()=>[window.table.game.scores,window.table.game.bets])));
  assert.deepEqual(results[0],results[1]);
  assert.deepEqual(results[0],results[2]);
  assert.deepEqual(results[0][1],[4,2,0]);
  await key(host,'index');
  await a.close(); await b.close();
  console.log('Sette Troni online · sette mani coperte, conferme e rivelazione delle puntate OK');
}

async function netTest(host) {
  const pages=await threeSeats(host,'bank');
  const [,a,b]=pages;
  for (let i=0;i<3;i++) {
    const banker=pages[i], players=pages.filter(c=>c!==banker);
    await banker.locator('input[type="text"]').fill('Prendo A, davvero');
    await press(banker.locator('[data-bank]').first());
    await Promise.all(players.map(c=>c.waitForSelector('[data-card="1"]')));
    await banker.waitForSelector('.mt-table:has([data-watch="vote"]) .mt-pulse');
    assert.equal(await banker.locator('[data-watch] [data-specimen]').count(),2);
    assert.equal(await banker.locator('[data-watch] [data-card]').count(),0);
    if (!i) {
      await shot(b,'voto-online');
      await shot(banker,'banco-attesa');
      const old = await b.evaluate(()=>window.table.game.seed);
      await b.reload({ timeout });
      if (real) {
        await b.waitForFunction(()=>window.__GAME?.ready && !!window.__VA?.director.formats,null,{timeout:480000});
        await b.evaluate(()=>{window.table=window.__VA.director.formats;});
      } else await mountTable(b);
      await b.waitForSelector('[data-card="1"]');
      assert.equal(await b.evaluate(()=>window.table.game.seed),old);
      assert.equal(await b.evaluate(()=>window.table.room.seat),2);
    }
    if (i===1) {
      await press(players[0].locator('[data-card="0"]'));
      await banker.waitForFunction(()=>window.table.game.locked.size===1);
      await banker.waitForSelector('.mt-table[data-board] [data-watch] .mt-seal:visible');
      assert.match(await banker.locator('[data-watch] .mt-seal').innerText(),/1\/2 voti/);
      await shot(banker,'banco-un-voto');
      await press(players[1].locator('[data-card="1"]'));
    } else await Promise.all(players.map((c,n)=>press(c.locator('[data-card="'+n+'"]'))));
    if(i<2) await key(banker,'next');
  }
  await Promise.all(pages.map(c=>c.waitForSelector('.mt-table[data-final]')));
  const scores = await Promise.all(pages.map(c=>c.evaluate(()=>window.table.game.scores)));
  assert.deepEqual(scores[0],scores[1]);
  assert.deepEqual(scores[0],scores[2]);
  await Promise.all(pages.map(c=>key(c,'again')));
  await Promise.all(pages.map(c=>c.waitForSelector('.mt-table:not([data-final])')));
  await key(host,'menu'); await key(host,'exit');
  await a.waitForSelector('.mx-room');
  await b.waitForSelector('.mx-room');
  await a.close(); await b.close();
  console.log('Banco online · scelte simultanee, rientro, rivincita, abbandono OK');
}

async function tour(page) {
  const subset=arg('--formats')?.split(',') ?? Object.keys(sections);
  if(real || studio) await page.waitForSelector('.mx[data-lit] .mx-exhibit');
  for (const f of subset) {
    await key(page,sections[f]);
    const entry=page.locator('.mx-index-entry[data-format="'+f+'"]');
    if(await entry.getAttribute('aria-pressed')!=='true') await click(entry);
    const print=await entry.locator('img.mx-miniature').evaluate(async img=>{
      await img.decode();
      return [new URL(img.src).pathname,img.naturalWidth,img.naturalHeight];
    });
    assert.deepEqual(print,['/assets/modes/'+f+'.webp',236,200],'Miniatura sbagliata per '+f);
    await page.evaluate(()=>document.querySelector('.mx-page').scrollTo(0,0));
    await shot(page,'vetrina-'+f);
    const view=await page.evaluate(()=>{
      const el=document.querySelector('.mx-page');
      const outside=[...el.querySelectorAll('button,h2,p')].filter(x=>{
        const r=x.getBoundingClientRect();
        return r.left<-1 || r.right>innerWidth+1;
      });
      const label=el.querySelector('.mx-cover-text h2');
      const lines=Math.round(label.offsetHeight/parseFloat(getComputedStyle(label).lineHeight));
      const spill=Math.max(0,label.scrollWidth-label.offsetWidth);
      for (const tab of el.querySelectorAll('.mx-tabs > button > span')) {
        const range=document.createRange();
        range.selectNodeContents(tab);
        if (range.getClientRects().length>1) throw Error('Collezione spezzata · '+tab.textContent);
      }
      return {edges:outside.map(x=>x.outerHTML.slice(0,90)),wide:el.scrollWidth-el.clientWidth,height:el.scrollHeight-el.clientHeight,lines,spill};
    });
    console.log(f,view);
    assert.deepEqual(view.edges,[]);
    assert.ok(view.wide<2);
    assert.ok(view.lines<=3 && view.spill<=2,'Titolo fuori misura in '+f);
    if(args.includes('--configure')) {
      await key(page,'setup');
      assert.equal(await page.locator('.mx-setup .mx-diagram[data-demo="'+f+'"]').count(),1);
      assert.equal((await status(page))[3],0,'Configurazione troppo larga in '+f);
      await shot(page,'postazioni-'+f);
      if(f==='box' || args.includes('--manuals')){
        await key(page,'guide');
        await page.waitForSelector('.mx-instructions .mx-diagram[data-demo="'+f+'"]');
        assert.equal(await page.evaluate(()=>{
          const el=document.querySelector('.mx-dialog');
          return el.scrollWidth-el.clientWidth;
        }),0,'Regole troppo larghe in '+f);
        await shot(page,f==='box'?'regole':'regole-'+f);
        await key(page,'understood');
      }
      await key(page,'back');
    }
  }
  await key(page,'join');
  await shot(page,'stanza');
  if (studio || real) {
    const dial = page.locator('.mx-room input.mx-code');
    for (const value of ['ABC','ABCDE','A','']) {
      await dial.fill(value);
      await page.waitForFunction(count=>{
        const c = window.table.exhibit.cabinet;
        return c.format==='access' && c.specimen?.result===count;
      },value.length,{timeout});
      if (value.length===5) await shot(page,'combinazione');
    }
  }
  await key(page,'back');
}

async function keyboardTest(page) {
  const active = page.locator('.mx-index-entry.is-picked');
  for (const [key,mode] of [['ArrowDown','market'],['End','comeback'],['Home','box'],
    ['ArrowRight','bank'],['ArrowUp','king'],['ArrowLeft','box']]) {
    await page.keyboard.press(key);
    assert.equal(await active.getAttribute('data-format'),mode);
  }
  await page.keyboard.press('Shift+?');
  await page.waitForSelector('.mx-instructions .mx-diagram[data-demo="box"]');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.mx-setup');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.mx-index');
  console.log('Tastiera · collezione, cassetti, manuale e ritorno OK');
}

/** Repeated round trips expose leaks that a single tour misses. Sample after
 * the same entry each time, so geometric complexity never changes the baseline. */
async function orbitTest(page) {
  await page.waitForSelector('.mx[data-lit] .mx-exhibit');
  const passes = Number(arg('--loops') ?? 2);
  const mem = () => page.evaluate(() => {
    const { memory } = window.table.exhibit.d.rm.renderer.info;
    return [memory.geometries, memory.textures];
  });
  let baseline;
  for(let n=0;n<passes;n++) {
    for (const f of [...Object.keys(sections), 'box']) {
      await key(page,sections[f]);
      const entry = page.locator('.mx-index-entry[data-format="'+f+'"]');
      if (await entry.getAttribute('aria-pressed')!=='true') await click(entry);
      await page.waitForFunction(f => window.table.exhibit.cabinet.format === f, f, {timeout});
      const calm = await page.evaluate(()=>matchMedia('(prefers-reduced-motion: reduce)').matches);
      const grip = page.locator('.mx-exhibit').first();
      const before = await page.evaluate(()=>window.table.exhibit.cabinet.target);
      if (await page.evaluate(()=>navigator.maxTouchPoints>0)) await grip.tap();
      else await grip.click();
      const [target,action] = await page.evaluate(()=>{
        const c = window.table.exhibit.cabinet;
        return [c.target,c.action];
      });
      assert.ok(Math.abs((target-before)-(calm?Math.PI/2:Math.PI*2))<.001,
        'Rotazione errata per '+f+' al giro '+(n+1)+' · '+before+' → '+target);
      if (calm) assert.equal(action,1);
      else assert.ok(action<1,'Animazione non avviata per '+f);
      if (screens && n===0) await shot(page,'azione-'+f);
    }
    await key(page,'join');
    await page.locator('.mx-code').fill('ABCDE');
    await page.waitForFunction(()=>{
      const {cabinet}=window.table.exhibit;
      return cabinet.format==='access' && cabinet.specimen?.result===5;
    },null,{timeout});
    await key(page,'back');
    await page.waitForFunction(()=>window.table.exhibit.cabinet.format==='box',null,{timeout});
    if (!n) await reframeTest(page);
    const now = await mem();
    console.log('Giro',n+1,'· geometrie e texture attive',now);
    if (baseline && studio) {
      assert.ok(now[0] <= baseline[0]+1 && now[1] <= baseline[1]+1,'Risorse non liberate');
    }
    baseline ??= now;
  }
  if (studio) {
    await page.evaluate(()=>window.table.destroy());
    const after = await mem();
    console.log('Vetrina smontata',after);
    assert.ok(after[0]<baseline[0] && after[1]<baseline[1]);
  } else {
    await key(page,'close-index');
    await page.waitForFunction(()=>!window.__VA.director.formats);
    assert.deepEqual(await page.evaluate(()=>window.__GAME.errors),[]);
  }
}

/** Trigger a real layout change with the same renderer and active object. */
async function reframeTest(page) {
  const {width,height}=page.viewportSize();
  for (const viewport of [{width:height,height:width},{width,height}]) {
    await page.setViewportSize(viewport);
    await page.waitForFunction(({width,height})=>{
      const {frame:f,marker,d}=window.table.exhibit;
      if (!marker || !f || f.width!==width || f.height!==height) return false;
      const anchor=marker.getBoundingClientRect(), canvas=d.rm.canvas.getBoundingClientRect();
      return Math.abs(f.x+canvas.left-anchor.left-anchor.width/2)<1 &&
        Math.abs(f.y+canvas.top-anchor.top-anchor.height/2)<1 && f.span>0;
    },viewport,{timeout});
    assert.equal(await page.locator('.mx-page').evaluate(el=>el.scrollWidth-el.clientWidth),0);
  }
  console.log('Rotazione dello schermo · pedana allineata');
}

async function cabinetTest(page) {
  const ready=async()=>{
    await page.waitForFunction(()=>window.table.table?.ready && document.querySelector('.mt-table[data-board]:not([hidden])'),null,{timeout});
    await page.waitForTimeout(770);
  };
  const raised=async()=>{
    await page.waitForFunction(()=>window.__VA.director.inspect.active && !!document.querySelector('.mt-file'),null,{timeout});
    await page.waitForTimeout(890);
  };
  const lower=async()=>{
    await page.keyboard.press('Escape');
    await page.waitForSelector('.mt-file',{state:'detached'});
    await ready();
  };
  await page.waitForSelector('.mx[data-lit] .mx-exhibit');
  await shot(page,'vetrina-baule');
  const grip=page.locator('.mx-exhibit').first();
  const p=await grip.boundingBox();
  await page.mouse.move(p.x+p.width*.4,p.y+p.height*.5);
  await page.mouse.down();
  await page.mouse.move(p.x+p.width*.7,p.y+p.height*.5,{steps:5});
  await page.waitForFunction(()=>window.table.exhibit.cabinet.rotation>1);
  await shot(page,'ruotata');
  await page.mouse.up();
  await page.mouse.move(10,10);
  await page.waitForFunction(()=>{
    const c=window.table.exhibit.cabinet;
    return !c.dragging && Math.abs(c.rotation-c.target)<.035;
  },null,{timeout});
  const detent=await page.evaluate(()=>window.table.exhibit.cabinet.target*4/Math.PI);
  assert.ok(detent>0 && detent<8 && Math.abs(detent-Math.round(detent))<.001);
  if (args.includes('--resize')) await reframeTest(page);
  await setup(page,'allin');
  if(!await page.evaluate(()=>window.table.fast)) await key(page,'speed');
  await key(page,'start');
  await ready();
  await shot(page,'lastra');
  const held=()=>page.evaluate(()=>window.table.table.plates.get('hand-0').slab.spec.id);
  const printed=await held();
  await page.keyboard.press('Escape');
  await page.waitForSelector('.mt-pause');
  await key(page,'resume');
  await ready();
  assert.equal(await held(),printed);
  await key(page,'inspect');
  await raised();
  assert.ok(await page.evaluate(()=>{
    const {table,d}=window.table;
    const slab=window.__VA.director.inspect.slab;
    return slab===table.plates.get('hand-0').slab && slab.group.parent===d.sm.slabRoot && !window.table.coversTable;
  }),'Il fascicolo deve sollevare la lastra in gioco nello stesso ambiente');
  await shot(page,'fascicolo');
  await page.keyboard.press('f');
  await page.waitForFunction(()=>Math.abs(window.__VA.director.inspect.userQ.y)>.98);
  await shot(page,'rovescio');
  await key(page,'watch-intro');
  await page.waitForSelector('.mx-stage [data-mx=skip]');
  await key(page,'skip');
  await raised();
  await lower();
  await key(page,'reroll');
  await ready();
  assert.notEqual(await held(),printed);
  await press(page.locator('button[data-slot]').first());
  await ready();
  await key(page,'menu'); await key(page,'exit');
  await setup(page,'market'); await key(page,'start');
  await ready();
  await shot(page,'mercato');
  await key(page,'inspect');
  await raised();
  await lower();
  await key(page,'menu'); await key(page,'exit');
  await key(page,'close-index');
  await page.waitForFunction(()=>!window.__VA.director.formats);
  assert.deepEqual(await page.evaluate(()=>window.__GAME.errors),[]);
  console.log('Vetrina, trascinamento, stampa fronte/retro, ingresso, nuova pesca e smontaggio OK');
  if(args.includes('--classic')) {
    // Same page, renderer, backboard and drawer. The very next draft has to
    // accept a classic slot without inheriting the last variant's adapter.
    await page.locator('[data-mode="pvp"]').click();
    await page.waitForFunction(()=>{
      if(window.__VA.entrance.active) window.__VA.entrance.skipActive();
      return window.__GAME.director.gs.phase==='DRAFT_PLACE';
    },null,{timeout});
    const tile=page.locator('.va-dossier[data-mode="place"] .va-tile:enabled').first();
    await tile.waitFor({state:'visible'});
    await shot(page,'classica-dopo-modalita');
    assert.equal(await page.evaluate(()=>{
      const {sm,director}=window.__VA;
      return !!(director.d.hud.formatDeck?.faceplate || sm.scene.getObjectByName('Apparati di gioco') ||
        document.querySelector('.mt-table, .mt-file, .mx-stage'));
    }),false,'Accessori rimasti nel draft classico');
    await press(tile);
    await page.waitForFunction(()=>window.__GAME.director.gs.drawIndex===1,null,{timeout});
    await page.keyboard.press('Escape');
    await page.locator('.va-modal:not(.va-hidden) [data-yes]').click({timeout:10000});
    await page.waitForFunction(()=>window.__GAME.director.gs.phase==='TITLE');
    assert.deepEqual(await page.evaluate(()=>window.__GAME.errors),[]);
    console.log('Ritorno alla classica, primo piazzamento e rientro al titolo OK');
  }
}

async function main() {
  try {
    await session();
    const sizes = arg('--matrix')?.split(',').map(p=>p.split('x').map(Number)) ??
      [[Number(arg('--width') || 1366), Number(arg('--height') || 768)]];
    if (args.includes('--rooms') || args.includes('--board') || args.includes('--soak')) {
      const {boardTest,cycleTest,roomTest}=require('./test-tabletop.cjs');
      const page = await screen(...sizes[0]);
      const formats=arg('--formats')?.split(',') ?? Object.keys(sections);
      if(args.includes('--rooms')) {
        await roomTest({page,screen,formats,playUI,press,shot,real,timeout});
      } else if(args.includes('--soak')) {
        assert.ok(real,'Usa --game per la prova di memoria');
        await cycleTest({page, key, formats, loops:Number(arg('--loops')??3), timeout});
      } else await boardTest({page, sizes, real, names:args.includes('--names'), touch:args.includes('--touch'), press, shot, key, formats, timeout});
      assert.deepEqual(errors,[]);
      return;
    }
    for (const [i,[width,height]] of sizes.entries()) {
      if (output && sizes.length>1) screens=path.join(output,width+'x'+height);
      const page = await screen(width,height);
      if (args.includes('--keys')) await keyboardTest(page);
      if (args.includes('--sealed')) await sealedTest(page);
      else if (args.includes('--orbit')) await orbitTest(page);
      else if (args.includes('--cabinet')) await cabinetTest(page);
      else if (args.includes('--tour')) await tour(page);
      else if (real) {
        await shot(page,'indice');
        if (args.includes('--net-only')) await netTest(page);
        else if (args.includes('--all')) {
          await catalog(page);
          await allModes(page);
          if (!i && args.includes('--campaign')) await campaignTest(page);
          await key(page,'close-index');
          await page.waitForSelector('.va-formats-key');
          assert.deepEqual(await page.evaluate(()=>window.__GAME.errors),[]);
        } else await stageTest(page);
      } else {
        if (!args.includes('--net-only')) {
          await catalog(page);
          await allModes(page);
          if (!i) await campaignTest(page);
          if (!i) await cpuTest(page);
        }
        if (!i && !args.includes('--local-only')) await netTest(page);
      }
      await page.close();
    }
    assert.deepEqual(errors,[]);
  } catch(e) {
    console.error('Verifica interrotta', e);
    throw e;
  } finally { await browser?.close(); await server?.close(); }
}
main().catch(e=>{ console.error(e); process.exitCode = 1; });
