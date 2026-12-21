/** Calibration aid, not a prediction of success for human players. Run node scripts/sim-modes.mjs 200. */
import { createServer } from 'vite';
const server = await createServer({
  configFile: false, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const load = (name) => server.ssrLoadModule('/src/' + name + '.ts');
try {
  const { tableOptions, move } = await load('net/tableProtocol');
  const { createGame } = await load('game/modes/index');
  const { plan } = await load('game/modes/players');
  const { BOSSES } = await load('game/modes/raid');
  const { slots, free, swap, lineFor, best } = await load('game/modes/match');
  const { STAT_KEYS } = await load('config/categories');
  const { mulberry32 } = await load('game/pool');
  const n = Math.max(1, Number(process.argv[2] || 100));
  const run = (g, m) => { if (!g.play(g.actor, m)) throw Error(g.phase + JSON.stringify(m)); };
  const percent = (wins) => (wins * 100 / n).toFixed(1) + '%';
  const stats = {};
  for (const format of ['box', 'market', 'gift', 'allin', 'comeback', 'pairs']) {
    let wins = 0, tie = 0;
    const cfg = tableOptions(format);
    for(let i = 0; i < n; i++) {
      const g = createGame(cfg, Array.from({length:cfg.seats}, (_,i)=>String(i)), 2513 + i);
      while(!g.end) run(g,plan(g,g.actor));
      wins += g.verdict.winners.includes(0);
      tie += g.bouts.length > 7;
    }
    stats[format] = { sideA: percent(wins), sudden: percent(tie) };
  }
  console.table(stats);
  const raids = {};
  for (const [boss, def] of BOSSES.entries()) {
    const row = raids[def.id] = {};
    for (const strategy of ['casual', 'bot']) {
      let wins = 0, sweep = 0, score = 0;
      for(let i = 0; i < n; i++) {
        const g = createGame(tableOptions('raid',1,{boss}), ['P'], 1000 + i);
        const rng = mulberry32(i + 9);
        while(!g.end) {
          if(strategy==='bot') run(g,plan(g,0));
          else if(g.phase==='formation') run(g,move('fight'));
          else {
            const picks = g.moves(0).filter(m=>m.t==='put').map(m=>[m, g.hand[m.a].stats[STAT_KEYS[m.b]] + rng()*35]);
            run(g,picks.sort((a,b)=>b[1]-a[1])[0][0]);
          }
        }
        wins += g.verdict.success; score += g.scores[0]; sweep += g.scores[0]===7;
      }
      row[strategy] = percent(wins);
      row[strategy+'Avg'] = (score/n).toFixed(2);
      row[strategy+'7/7'] = percent(sweep);
    }
  }
  console.table(raids);

  // Approximate a player who finds each character's forte, keeps the strongest recruits,
  // but does not know the adversary's exact stats or dismantle their own team after a bad round.
  const runner = (error) => {
    const reached = Array(10).fill(0);
    let complete = 0;
    const chapters = Array(10).fill(0), victories = Array(10).fill(0);
    for(let i = 0; i < n; i++) {
      const g = createGame(tableOptions('survival'), ['Test'], 36730 + i);
      const rng = mulberry32(i + 288);
      while(!g.end) {
        if (g.phase === 'formation') {
          const lineup = g.crew.slice();
          const guesses = g.crew.map(c => STAT_KEYS.map(key => c.stats[key] + (rng()+rng()-1)*error));
          const value = (c,j) => guesses[lineup.indexOf(c)][j];
          // Re-seat until no pair swap improves the guessed strength.
          for (let k=0;k<8;k++) {
            let at = null, top = 1;
            for (const a of slots) for(const b of slots.slice(a+1)) {
              const x=g.crew[a], y=g.crew[b];
              const score=value(y,a)+value(x,b)-value(x,a)-value(y,b);
              if(score>top){top=score;at=move('swap',a,b);}
            }
            if (!at) break;
            run(g, at);
          }
          if (free(g.crew).length) throw Error('hole');
          if (g.stage===1&&g.chapters.length===0 || g.chapters.at(-1)?.win) reached[g.stage-1]++;
          chapters[g.stage-1]++;
          run(g,move('fight'));
          victories[g.stage-1]+=g.chapter.win;
        } else if (g.phase === 'report') run(g,move('next'));
        else if(g.phase==='reward'){
          const enemy=Math.max(...g.recruits.map(best));
          run(g,move('reward',enemy>90 || !g.prizes.includes('train') ? 0 : g.prizes.indexOf('train')));
        } else if(g.phase==='adopt') {
          const pick = g.moves(0).filter(m=>m.t==='adopt').map(m=>{
            const first = lineFor(g.crew,m.b).total;
            const copy=g.crew.slice(); copy[m.b]=g.recruits[m.a];
            return [m,lineFor(copy,m.b).total-first+rng()*error/2];
          }).sort((a,b)=>b[1]-a[1])[0][0];
          run(g,pick);
        } else if(g.phase==='train') {
          const at=slots.slice().sort((a,b)=>lineFor(g.crew,a).total-lineFor(g.crew,b).total)[0];
          run(g,move('train',at,at));
        } else throw Error(g.phase);
      }
      complete+=g.verdict.success;
    }
    console.log('Survival, noise',error, 'finished',percent(complete),'reached',reached,'win rate by stage',chapters.map((n,i)=>n?Math.round(victories[i]/n*100):'-'));
  };
  runner(27);
  runner(10);
} finally {
  await server.close();
}
