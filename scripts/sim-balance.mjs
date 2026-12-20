#!/usr/bin/env node
/**
 * Balance simulation on the pure game logic (no rendering):
 *   node scripts/sim-balance.mjs [matches=2000] [--no-swap] [--details]
 * Plays CPU vs CPU matches through GameState + CpuOpponent and reports first-player
 * advantage, sudden-death rate, ties, reroll / swap usage, modifiers and invariants.
 */
import { createServer } from 'vite';

const N = Number(process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 2000);
if (!Number.isSafeInteger(N) || N < 1) throw new Error('Expected a positive match count');
const NO_SWAP = process.argv.includes('--no-swap');
const details = process.argv.includes('--details');
// Each side counts as one appearance, including ties. No weighting by round points.
const duels = { rarity: {}, medium: {}, rarityByModifier: {}, character: {} };
function record(group, key, winner, seat) {
  const row = group[key] ??= { played: 0, wins: 0, ties: 0 };
  row.played++;
  if (winner === seat) row.wins++;
  if (winner === null) row.ties++;
}
const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { GameState } = await server.ssrLoadModule('/src/game/GameState.ts');
  const { CpuOpponent } = await server.ssrLoadModule('/src/game/CpuOpponent.ts');
  const { mulberry32 } = await server.ssrLoadModule('/src/game/pool.ts');

  const stats = {
    matches: 0,
    winsFirst: 0,
    winsP0: 0,
    sudden: 0,
    coin: 0,
    roundTies: 0,
    rerolls: 0,
    swaps: 0,
    mythicPerPlayer: [0, 0],
    modifiers: {},
    margins: [],
    invariantFailures: [],
    clutchFound: 0,
    winnerScore: [],
  };
  const rng = mulberry32(7);
  for (let m = 0; m < N; m++) {
    const gs = new GameState();
    const cpu = [new CpuOpponent(rng, 0.82), new CpuOpponent(rng, 0.82)];
    const first = m % 2;
    gs.newMatch({ mode: 'demo', seed: 1000 + m, first });
    stats.modifiers[gs.modifier] = (stats.modifiers[gs.modifier] ?? 0) + 1;
    gs.beginDraft();
    while (!gs.draftDone) {
      gs.draw();
      gs.revealDone();
      for (;;) {
        const plan = cpu[gs.turn].planPlacement(gs);
        if (plan.decision.kind === 'reroll') {
          stats.rerolls++;
          gs.reroll();
          gs.revealDone();
          continue;
        }
        gs.place(plan.decision.slot);
        break;
      }
    }
    while (gs.phase === 'FINAL_SWAP') {
      const p = gs.swapTurn;
      const d = NO_SWAP ? { kind: 'pass' } : cpu[p].planSwap(gs, p);
      if (d.kind === 'swap') {
        stats.swaps++;
        gs.swap(p, d.a, d.b);
      } else gs.passSwap(p);
    }
    while (!gs.showdownDone) {
      const r = gs.nextRound();
      if (r.winner === null) stats.roundTies++;
      if (details) {
        const byRarity = duels.rarityByModifier[gs.modifier] ??= {};
        r.characters.forEach((c, seat) => {
          record(duels.rarity, c.rarity, r.winner, seat);
          record(duels.medium, c.medium, r.winner, seat);
          record(byRarity, c.rarity, r.winner, seat);
          record(duels.character, c.id, r.winner, seat);
        });
      }
    }
    if (gs.finishShowdown() === 'SUDDEN_DEATH') {
      stats.sudden++;
      const sd = gs.resolveSuddenDeath();
      if (sd.coin) stats.coin++;
    }
    const s = gs.summary;
    stats.matches++;
    if (s.winner === first) stats.winsFirst++;
    if (s.winner === 0) stats.winsP0++;
    stats.margins.push(Math.abs(s.scores[0] - s.scores[1]));
    stats.winnerScore.push(s.scores[s.winner]);
    if (s.clutch) stats.clutchFound++;
    // invariants
    const ids = gs.players.flatMap((p) => p.team.map((c) => c && c.id));
    if (ids.some((x) => !x)) stats.invariantFailures.push(`m${m}: empty slot`);
    if (new Set(ids).size !== 14) stats.invariantFailures.push(`m${m}: duplicate character`);
    gs.players.forEach((p, i) => (stats.mythicPerPlayer[i] += p.team.filter((c) => c.rarity === 'mythic').length));
  }
  const pct = (x) => `${((100 * x) / stats.matches).toFixed(1)}%`;
  const avg = (a) => (a.reduce((s, v) => s + v, 0) / a.length).toFixed(2);
  const dist = {};
  for (const m of stats.margins) dist[m] = (dist[m] ?? 0) + 1;
  console.log(
    JSON.stringify(
      {
        matches: stats.matches,
        firstPlayerWinRate: pct(stats.winsFirst),
        p1WinRate: pct(stats.winsP0),
        suddenDeathRate: pct(stats.sudden),
        coinFlipRate: pct(stats.coin),
        roundTiesPerMatch: (stats.roundTies / stats.matches).toFixed(2),
        reroll: (stats.rerolls / stats.matches).toFixed(2) + ' per match',
        swaps: (stats.swaps / stats.matches).toFixed(2) + ' per match',
        avgMythicPerPlayer: stats.mythicPerPlayer.map((v) => (v / stats.matches).toFixed(2)),
        modifiers: stats.modifiers,
        scoreMarginDistribution: dist,
        avgWinnerScore: avg(stats.winnerScore),
        clutchFound: pct(stats.clutchFound),
        invariantFailures: stats.invariantFailures.slice(0, 10),
        ...(details && { duels }),
      },
      null,
      2,
    ),
  );
  if (stats.invariantFailures.length) process.exitCode = 1;
} finally {
  await server.close();
}
