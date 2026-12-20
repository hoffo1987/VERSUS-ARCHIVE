#!/usr/bin/env node
/**
 * Browser regression for all new tables. The rapid pass loads the actual UI and rules, with the
 * WebGL stage replaced by a clock so hundreds of decisions can use real buttons in a headless run.
 * --game uses the live renderer and title, including entrances, replays and exits.
 */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const args = process.argv.slice(2);
const arg = (k) => args.includes(k) ? args[args.indexOf(k)+1] : undefined;
const real = args.includes('--game');
const screens = arg('--screens');
const timeout = 120000;
const errors = [];
let server, browser, base;

async function session() {
  base = arg('--base');
  if (!base) {
    const {createServer} = await import('vite');
    server = await createServer({
      cacheDir: '.cache/modes/vite-ui',
      server: { host: '127.0.0.1', port: 5348, watch: null, hmr: false },
      logLevel: 'error',
    });
    await server.listen();
    base = server.resolvedUrls.local[0];
  }
  console.log('Interfaccia', real ? '3D' : 'DOM', base);
  browser = await chromium.launch({
    ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: process.env.CHROME_CHANNEL }),
    headless: true, timeout,
    args: ['--disable-background-networking', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader',
      '--autoplay-policy=no-user-gesture-required', ...(real ? ['--enable-gpu'] : ['--disable-gpu'])],
  });
}

async function screen(width = 1366, height = 768, invite = '') {
  const page = await browser.newPage({ viewport: {width, height}, isMobile: width <= 580, hasTouch: width <= 580 });
  page.setDefaultTimeout(30000);
  page.on('pageerror', e => { console.error(e); errors.push(String(e)); });
  page.on('console', m => {
    if (m.type() === 'error' || m.text().includes('[Modalità]')) {
      const problem = m.text().slice(0, 500);
      console.warn(problem);
      errors.push(problem);
    }
  });
  page.on('response', r => { if (r.status()>=400 && r.url().startsWith(base)) errors.push(r.status() + ' ' + r.url()); });
  await page.route(url => url.origin !== new URL(base).origin, route => route.abort());
  if (real) {
    const url = new URL('/?webgl&q=low&gfxdiag=noshadow,nopost,noprintwarm', base);
    if (invite) url.searchParams.set('table', invite);
    await page.goto(url.href, { waitUntil: 'commit', timeout });
    await page.waitForFunction(() => window.__GAME?.ready, null, {timeout: 300000});
    if (!invite) {
      await page.waitForTimeout(1200);
      await shot(page, 'titolo');
      await page.locator('.va-formats-key').click();
    }
    await page.waitForFunction(() => window.__VA.director.formats, null, {timeout});
    await page.evaluate(() => { window.table = window.__VA.director.formats; });
  } else {
    await page.route('**/modes-test*', route => route.fulfill({ contentType:'text/html',
      body:'<!doctype html><html lang="it"><head><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><div class="va-hud" id="hud"></div></body></html>' }));
    await page.goto(new URL('/modes-test' + (invite ? '?table=' + invite : ''), base).href, {timeout});
    await page.evaluate(async (invite) => {
      const {ModeApp} = await import('/src/ui/modes/ModeApp.ts');
      const {savedTableTicket} = await import('/src/net/tableTicket.ts');
      const {plan} = await import('/src/game/modes/players.ts');
      await import('/src/style.css');
      await import('/src/ui/HUDController.ts');
      const {installFormFactor} = await import('/src/engine/formFactor.ts');
      installFormFactor();
      const noop = () => {};
      const app = new ModeApp({
        audio: {play:noop},
        hud: {mountFormats: el=>document.querySelector('#hud').append(el),formatTitle:noop},
        sm: {rig:{goTo:noop},setTurn:noop,hazePulse:noop},
      },{clear:noop},noop,noop,savedTableTicket() || invite || undefined);
      app.stage.show = async () => {};
      app.fast = true;
      window.table = app;
      window.plan = plan;
    }, invite);
  }
  return page;
}

const key = (page, k) => page.locator('[data-mx="'+k+'"]:visible').first().click();
async function shot(page, name) {
  if (!screens) return;
  await fs.mkdir(screens, {recursive:true});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(470);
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
  if (await btn.getAttribute('aria-pressed') !== 'true') await btn.click();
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
async function playUI({max=800, stopAt=0, fixed=false, voteBoth=false}) {
  const app = window.table;
  const game = app.game;
  const f = game.options.format;
  const journal = [];
  const cover = document.querySelector('.mx-page');
  const fail = text => {throw new Error(f+' / '+game.phase+' / '+game.log.length+' · '+text+'\n'+cover.innerText.slice(0,800))};
  const get = (s) => cover.querySelector(s);
  function click(s) {
    const b = get(s);
    if (!b || b.disabled || !b.getClientRects().length || b.closest('[inert]')) fail('Comando assente '+s);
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
  const solved = ['popeye','peppino-spaghetti','mr-bean','homer-simpson','l-lawliet','usopp','mr-satan'];
  while (!game.end && journal.length < max) {
    if (app.stage.busy || cover.hidden) fail('Si attende lo spettacolo');
    const before = game.log.length, phase = game.phase, seat = game.waiting[0];
    if (get('[data-mx="unseal"]')) {
      if (get('[data-card], .mx-plate, .mx-decision, [data-slot], input')) fail('Informazione privata prima dello sblocco');
      action('unseal');
    }
    const rect = cover.getBoundingClientRect();
    const overflow = cover.scrollWidth - cover.clientWidth;
    if (overflow > 1) fail('Scorrimento orizzontale di '+overflow);
    for (const b of cover.querySelectorAll('button:not(:disabled)')) {
      const r = b.getBoundingClientRect();
      if (r.x < rect.x-1 || r.right > rect.right+1 || r.height < 15) fail('Fuori schermo '+b.outerHTML.slice(0,130));
    }
    if (stopAt && before >= stopAt) break;
    let m = window.plan(game, seat);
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
        if (!get('.mx-plate.is-sealed') || get('.mx-portrait')?.closest('.mx-specimen') || get('.mx-specimen .mx-identity')) fail('Indizio non cieco');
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
      case 'train':
      case 'tag': slot(m.a); if (m.t==='tag') action('tag-'+m.b); else click('[data-train="'+m.b+'"]'); break;
      case 'refresh':
        if (phase === 'formation') { action('refresh'); break; }
        // fall through
      case 'recover':
      case 'adopt':
        card(m.a); slot(m.b); break;
      default: action(m.t);
    }
    await Promise.resolve();
    if (game.log.length !== before+1) fail('Comando ignorato '+ JSON.stringify(m));
    journal.push(m.t);
  }
  if (!game.end && journal.length>=max) fail('Troppi turni');
  if (game.end) {
    if (!get('.mx-final') || !get('[data-mx="again"]')) fail('Verdetto mancante');
    if (fixed && game.scores[0]!==7) fail('La soluzione 7–0 non vince');
    if (get('.mx-clue b')) fail('Testo interpretato come HTML');
  }
  return {phases, log:journal.length, bouts:game.bouts.length, result:game.verdict?.title};
}

async function allModes(page) {
  const results = [];
  for (const f of Object.keys(sections)) {
    await setup(page,f);
    if (f==='pairs') await key(page,'silent');
    if (f==='market') { await key(page,'allin'); await key(page,'comeback'); }
    if (f==='king' || f==='thrones' || f==='auction') {
      while (await page.locator('[data-mx="more"]').isEnabled()) await key(page,'more');
    }
    await key(page,'start');
    if (f === 'survival') {
      for (const k of ['refresh','back']) await key(page,k);
      await page.locator('[data-slot="0"]').click();
      await page.locator('[data-slot="3"]').click();
      await key(page,'swap');
      const team = () => page.evaluate(() => JSON.stringify([window.table.game.seed,window.table.game.crew.map(c=>c.id)]));
      const first = await team();
      await key(page,'menu'); await key(page,'exit'); await key(page,'resume');
      assert.equal(first,await team());
    }
    if (await page.locator('[data-mx="unseal"]').count()) await key(page,'unseal');
    await shot(page, 'play-'+f);
    const report = await page.evaluate(playUI, {fixed:f==='puzzle',voteBoth:f==='market'});
    console.log(f, JSON.stringify(report));
    results.push(report);
    if (f === 'auction') {
      assert.equal(await page.locator('[data-fixture]').count(),15);
      await page.locator('[data-fixture="0"]').click();
      await page.waitForSelector('[data-mx="watch-fixture"]');
    }
    if (f !== 'survival') {
      await page.locator('.mx-recap > summary').first().click();
      await page.waitForSelector('.mx-expanded .mx-battle-detail');
    }
    if (['box','raid','bank','survival','auction'].includes(f)) await shot(page,'fine-'+f);
    await key(page,'book'); await key(page,'close-modal');
    await key(page,'again');
    await page.waitForSelector('.mx-state');
    await key(page,'menu'); await key(page,'exit');
  }
  console.log('Partite complete',results.length,results.reduce((n,a)=>a.log+n,0),'decisioni');
}

async function main() {
  try {
    await session();
    const page = await screen(Number(arg('--width') || 1366), Number(arg('--height') || 768));
    await catalog(page);
    if (!real) await allModes(page);
    assert.deepEqual(errors,[]);
  } finally { await browser?.close(); await server?.close(); }
}
main().catch(e=>{ console.error(e); process.exitCode = 1; });
