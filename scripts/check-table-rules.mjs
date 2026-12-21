import assert from 'node:assert/strict';

/** Directed scenarios complement simulating general play. No stateful browser storage is required. */
export async function checkRules(load) {
  const { tableOptions, move, parseAction, parseTable } = await load('net/tableProtocol');
  const { createGame } = await load('game/modes/index');
  const { card, free, slots, other } = await load('game/modes/match');
  const { plan } = await load('game/modes/players');
  const { puzzle } = await load('game/modes/puzzles');
  const { BOSSES, encounter } = await load('game/modes/raid');
  const { STAT_KEYS } = await load('config/categories');
  const { teamSynergy } = await load('game/rules');
  const setup = (f, n=2, seed=7, cfg={}) => createGame(tableOptions(f,n,cfg),Array.from({length:n},(_,i)=>'P'+(i+1)),seed);
  const doMove = (g, m) => assert.equal(g.play(g.waiting[0],m),true,g.phase+' '+JSON.stringify(m));
  const ai = (g) => doMove(g,plan(g,g.waiting[0]));
  const until = (g,phase) => {
    for(let i=0;i<500 && g.phase!==phase && !g.end;i++) ai(g);
    assert.equal(g.phase,phase);
  };
  assert.equal(parseTable({format:'toString',seats:2}),null);
  assert.equal(parseAction({epoch:0,step:0,move:move('put',-1,2)}),null);
  assert.equal(parseAction({epoch:0,step:0,move:{...move('put'),text:'x'}}),null);
  assert.equal(parseAction({epoch:0,step:1,move:{...move('choose'),text:'  x\u202e   '}}).move.text,'x');
  const box = setup('box');
  for(const slot of [1,6,0,3,5,4,2]) {
    const [a,b] = box.pool;
    const dealer = box.active;
    assert.equal(box.optionsOnTable.length,1);
    assert.ok(b.tags.includes(box.tag));
    doMove(box,move('offer',slot));
    assert.equal(box.active,other(dealer));
    doMove(box,move('take',1));
    assert.equal(box.teams[dealer][slot],a);
    assert.equal(box.teams[other(dealer)][slot],b);
    if (!box.end) assert.equal(box.active,other(dealer));
  }
  assert.equal(box.end,true);
  const market = setup('market');
  const linger = market.pool[0];
  for(let i=0;i<6;i++) {
    doMove(market,move('put',2,free(market.teams[market.active])[0]));
    assert.equal(market.heat.get(linger.id),Math.min(12,3*(i+1)));
  }
  const owner = market.active;
  doMove(market,move('put',0,3));
  until(market,'swap');
  while(!market.end) doMove(market,market.active===owner?move('swap',3,6):move('pass'));
  assert.equal(market.bouts[6].round.characters[owner].id,linger.id);
  assert.equal(market.bouts[6].round.lines[owner].modifier,12);

  const gift = setup('gift');
  const foe = other(gift.active);
  const firstGift = gift.pool[0];
  doMove(gift,move('put',0,6));
  assert.equal(gift.teams[foe][6],firstGift);
  until(gift,'swap');
  const turns = [];
  while(!gift.end) { turns.push(gift.active); doMove(gift,move('pass')); }
  assert.deepEqual(turns,[foe,other(foe),other(foe),foe]);

  const poker = setup('allin',2,5,{comeback:true});
  until(poker,'raise');
  const bluff=poker.active;
  doMove(poker,move('raise')); doMove(poker,move('fold'));
  assert.equal(poker.phase,'raise');
  assert.equal(poker.scores[bluff],1);
  assert.ok(poker.bouts[0].forfeit);
  assert.equal(poker.active,other(bluff));
  doMove(poker,move('raise')); doMove(poker,move('call'));
  assert.equal(poker.bouts[1].round.points,2);
  assert.deepEqual(poker.canRaise,[false,false]);
  assert.equal(poker.phase,'return');
  const loser=poker.active, returned=poker.teams[loser][1];
  const snapshot=JSON.stringify(poker.bouts.slice(0,2));
  assert.equal(poker.play(poker.actor,move('return',0)),false);
  doMove(poker,move('return',6));
  assert.equal(poker.teams[loser][1],null);
  assert.equal(poker.teams[loser][6],returned);
  assert.equal(poker.canReturn[loser],false);
  assert.equal(JSON.stringify(poker.bouts.slice(0,2)),snapshot);
  until(poker,'complete');

  const duo=setup('pairs',4,99,{silent:true});
  const first=duo.actor;
  const selected=duo.pool[1];
  for (const word of ['','due parole','Abilita','HAX','potenza','Capitano',selected.name]) {
    assert.equal(duo.play(first,{...move('hint',1),text:word}),false);
  }
  assert.equal(duo.log.length,0);
  doMove(duo,{...move('hint',1),text:'Imprevedibile'});
  assert.equal(duo.actor,(first+2)%4);
  assert.equal(duo.clue,'Imprevedibile');
  doMove(duo,move('put',0,4));
  assert.equal(duo.teams[first][4],selected);
  assert.equal(duo.clue,'');
  ai(duo); ai(duo); assert.equal(duo.actor,(first+2)%4);

  const bank=setup('bank',4);
  const which=bank.categories[0];
  const [a,b]=bank.contestants;
  const good=Number(a.stats[STAT_KEYS[which]]<b.stats[STAT_KEYS[which]]);
  doMove(bank,{...move('choose',which),text:'Bluff'});
  doMove(bank,move('vote',good));
  doMove(bank,move('vote',1-good));
  assert.deepEqual(bank.scores,[0,0,0,0]);
  assert.equal(bank.bouts.length,0);
  doMove(bank,move('vote',good));
  assert.deepEqual(bank.scores,[1,1,0,1]);
  assert.equal(bank.phase,'result');
  doMove(bank,move('next')); assert.equal(bank.banker,1);

  const pass=setup('thrones',6);
  const left=pass.hands.map(h=>h.slice(1));
  for (const p of pass.seats) {
    doMove(pass,move('put',0,0));
    if(p!==5) assert.equal(pass.teams.flat().filter(Boolean).length,0);
  }
  assert.deepEqual(pass.hands,[left[5],...left.slice(0,5)]);
  until(pass,'bet');
  for(const p of pass.seats) doMove(pass,move('bet',p));
  for (const {round,ranking} of pass.bouts) for (const row of ranking) {
    assert.equal(row.doubled,round.index===row.seat);
    const total=row.line.total;
    const points=total===ranking[0].line.total ? (total===ranking[1].line.total?2:3) : (total===ranking[1].line.total?1:0);
    assert.equal(row.gain,points*(row.doubled?2:1));
  }
  const sale=setup('auction',6);
  const buyer=sale.actor;
  assert.equal(sale.limit(buyer),94);
  assert.equal(sale.play(buyer,move('bid',95)),false);
  doMove(sale,move('bid',94));
  assert.equal(sale.credits[buyer],6);
  assert.equal(sale.phase,'award');
  doMove(sale,move('put',0,1));
  assert.equal(sale.limit(buyer),1);
  until(sale,'complete');
  assert.equal(sale.credits[buyer],0);
  assert.equal(new Set(sale.fixtures.map(f=>f.seats.slice().sort().join(','))).size,15);

  const king=setup('king',10);
  let bonuses=0;
  while (!king.end) {
    const defending=king.defender, streak=king.streak, attack=king.phase==='attack';
    const old=king.scores.slice();
    ai(king);
    if (!attack) continue;
    assert.equal(king.last.round.lines[0].modifier, -Math.min(king.last.round.lines[0].base,streak*5));
    const bounty=streak>=3 && defending!==king.defender;
    if (bounty) bonuses++;
    assert.equal(king.scores[king.defender]-old[king.defender],bounty?3:1);
    assert.equal(king.queue.length,9);
  }
  assert.ok(bonuses>0);

  const formation = puzzle(0).hand;
  for (const [boss,def] of BOSSES.entries()) {
    const run=setup('raid',4,655,{boss});
    doMove(run,move('reroll')); doMove(run,move('reroll'));
    assert.equal(run.play(0,move('reroll')),false);
    if (def.id==='dio-brando') {
      assert.ok(run.locked>=0);
      assert.equal(run.play(0,move('put',0,run.locked)),false);
    }
    until(run,'formation');
    doMove(run,move('swap',1,5));
    assert.equal(run.play(run.actor,move('swap',1,5)),false);
    doMove(run,move('fight'));
    assert.equal(run.bouts.length,7);
    const {bouts}=encounter(formation,card(def.id),'P',true,1,def.armor);
    if(def.id==='thanos') {
      assert.equal(bouts[1].round.winner,1);
      assert.equal(bouts.filter(b=>b.forfeit).length,1);
    }
    if(def.id==='goku') {
      let losses=0;
      for(const b of bouts) {
        assert.equal(b.round.lines[1].modifier,4*losses);
        losses+=b.round.winner===0;
      }
    }
    if(def.id==='saitama') assert.equal(bouts[0].round.winner,1);
    if(def.id==='madara-uchiha') assert.equal(bouts[3].round.lines[1].modifier,def.armor+teamSynergy(formation,'standard').links[0].bonus);
    if(def.id==='sans') assert.equal(bouts[3].round.lines[1].total,1);
  }

  // Verify the generator independently against the actual battle routine for all 7! assignments.
  for (const day of [0,20701,20744]) {
    const {hand,boss}=puzzle(day);
    let count=0;
    function perm(prefix, pool) {
      if (!pool.length) {
        count+=encounter(prefix,boss,'P',false,-1).scores[0]===7;
        return;
      }
      pool.forEach((c,i)=>perm([...prefix,c],pool.filter((_,k)=>k!==i)));
    }
    perm([],hand);
    assert.equal(count,1,'Failed full permutation check '+day);
  }

  const { saveCampaign, loadCampaign, recordPuzzle, puzzleRecord, bestStage } = await load('game/modes/records');
  const storage=new Map();
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{
    getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k),
  }});
  try {
    assert.equal(loadCampaign(),null);
    storage.set('va.survival.v1','{');
    assert.equal(loadCampaign(),null);
    storage.set('va.survival.v1',JSON.stringify({name:'x',v:1,seed:1,moves:[{seat:0,move:move('train',0,1)}]}));
    assert.equal(loadCampaign(),null);
    for(const n of [3,5,4,7,6]) assert.ok(recordPuzzle(0,n));
    assert.deepEqual(puzzleRecord(0),{attempts:5,best:7,solvedAt:4});
    assert.equal(puzzleRecord(21112).attempts,0);

    const g=setup('survival',1);
    doMove(g,move('refresh'));
    const offered=g.rewardPool.slice();
    doMove(g,move('back')); doMove(g,move('refresh'));
    assert.deepEqual(g.rewardPool,offered);
    doMove(g,move('refresh',0,1));
    assert.equal(g.rerolls,0);
    assert.equal(g.reserve.length,1);
    assert.equal(g.crew[1],offered[0]);
    assert.ok(saveCampaign(g));
    assert.deepEqual(loadCampaign().reserve,g.reserve);

    // Every prize at least once, both campaign endings, reloads mid-choice and between fights.
    const { lineFor }=await load('game/modes/match');
    const seen=new Set();
    const campaigns=[];
    let cleared=false, lost=false;
    for(let i=0;i<100 && (!cleared || !lost || seen.size!==5);i++) {
      const before=seen.size;
      let run=setup('survival',1,36730+i);
      const smart=i%2===0;
      for (let turn=0;turn<150 && !run.end;turn++) {
        const choices=run.moves(0);
        const best=(set,score)=>set.map(m=>[m,score(m)]).sort((a,b)=>b[1]-a[1])[0][0];
        let m=plan(run,0);
        if(run.phase==='formation' && smart) {
          const value=(i,j)=>run.crew[i].stats[STAT_KEYS[j]];
          const delta=({a,b})=>value(a,b)+value(b,a)-value(a,a)-value(b,b);
          const change=best(choices.filter(x=>x.t==='swap'),delta);
          if(delta(change)>0) m=change;
        }
        if(run.phase==='reward') {
          const unseen=run.prizes.findIndex(p=>!seen.has(p));
          if(unseen!==-1) m=move('reward',unseen);
          seen.add(run.prizes[m.a]);
        }
        if(run.phase==='adopt' && smart) {
          m=best(choices.filter(c=>c.t==='adopt'),({a,b})=>{
            const next=run.crew.slice(); next[b]=run.recruits[a];
            return lineFor(next,b).total-lineFor(run.crew,b).total;
          });
        }
        const snap=JSON.stringify(run.chapters);
        doMove(run,m);
        if(m.t!=='fight') assert.equal(JSON.stringify(run.chapters),snap);
        assert.equal(new Set([...run.crew,...run.reserve].map(c=>c.id)).size,7+run.reserve.length);
        assert.equal(saveCampaign(run),true);
        const restored=loadCampaign();
        if (!run.end) {
          assert.equal(restored.phase,run.phase);
          for (const k of ['lives','stage','crew','foes','chapters','prizes','reserve','rewardPool','log']) assert.deepEqual(restored[k],run[k]);
          run=restored;
        } else assert.equal(restored,null);
      }
      assert.equal(run.end,true);
      if (before!==seen.size || (run.verdict.success ? !cleared : !lost)) {
        campaigns.push({seed:run.seed,moves:run.log.map(e=>e.move),success:run.verdict.success,lives:run.lives});
      }
      if(run.verdict.success) {
        cleared=true;
        assert.equal(run.chapters.filter(ch=>ch.win).length,10);
        assert.equal(bestStage(),10);
      } else {
        lost=true; assert.equal(run.lives,0);
        assert.equal(run.chapters.filter(ch=>!ch.win).length,3);
      }
    }
    assert.ok(cleared && lost);
    assert.equal(seen.size,5);
    console.log('PASS · scambi, offerte, puntate, indizi, 6 poteri, 3 × 5040 permutazioni, 5 premi, 10 tappe, salvataggi e record');
    return campaigns;
  } finally {
    if (descriptor) Object.defineProperty(globalThis,'localStorage',descriptor);
    else delete globalThis.localStorage;
  }
}
