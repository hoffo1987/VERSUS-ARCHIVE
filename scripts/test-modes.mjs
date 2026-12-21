#!/usr/bin/env node
/** Headless rules, bot decisions, illegal moves, simultaneous ballots and full deterministic replay. */
import assert from 'node:assert/strict';
import { createServer } from 'vite';
import { checkRules } from './check-table-rules.mjs';
const server = await createServer({
  configFile: false, appType: 'custom', logLevel: 'error',
  server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
});
const load = (name) => server.ssrLoadModule('/src/' + name + '.ts');
try {
  const { FORMATS, tableOptions, move } = await load('net/tableProtocol');
  const { createGame } = await load('game/modes/index');
  const { plan } = await load('game/modes/players');
  const { puzzle, solutions } = await load('game/modes/puzzles');
  const { encounter } = await load('game/modes/raid');
  const { slots, free, ordered } = await load('game/modes/match');
  const rosterBefore = JSON.stringify(ordered);
  await checkRules(load);
  const runs = Number(process.argv[2] || 12);
  let matches = 0, events = 0;
  const counts = {};
  const play = (g, seat, m) => {
    assert.ok(g.play(seat, m), g.kind + ' ' + g.phase + ' ' + seat + ' ' + JSON.stringify(m));
    assert.ok(g.log.length < 1900, 'match loops: ' + g.kind);
  };
  const names = (n) => Array.from({ length: n }, (_, i) => 'Nome ' + i);
  for (const [format, [min, max]] of Object.entries(FORMATS)) {
    const stats = counts[format] = { plays: 0, longest: 0, bouts: 0, seat0: 0 };
    for (let k = 0; k < Math.max(runs, max - min + 1); k++) {
      const n = min + k % (max - min + 1);
      const opts = tableOptions(format, n, { silent: k % 2 === 0, allIn: k % 4 >= 2, comeback: k % 4 === 3, laps: 1 + k % 3, boss: k % 6, day: k % 2 ? 20000 + k : 0 });
      const game = createGame(opts, names(n), k + 73);
      const clone = createGame(opts, names(n), k + 73);
      while (!game.end) {
        const eligible = game.waiting;
        assert.ok(eligible.length, format + ' stalled at ' + game.phase);
        const before = game.log.length;
        assert.equal(game.play(n + 1, move('pass')), false);
        assert.equal(game.play(eligible[0], move('put', 97, 81)), false);
        assert.equal(game.log.length, before);
        const ballot = eligible.map((seat) => [seat, plan(game, seat)]);
        for (const [seat, m] of ballot) {
          play(game, seat, m);
          if (ballot.length > 1 && game.log.length < before + ballot.length) assert.equal(game.play(seat, m), false);
        }
        // Even a reversed network arrival order yields the same board.
        for (const [seat, m] of ballot.reverse()) play(clone, seat, m);
        assert.equal(clone.step, game.step);
        assert.equal(game.phase, clone.phase);
        assert.equal(game.step, game.log.length);
        if (game.kind === 'auction') game.teams.forEach((team, p) => {
          assert.ok(game.credits[p] >= free(team).length - Number(game.actor === p && game.phase === 'award'));
        });
      }
      assert.equal(game.waiting.length, 0);
      assert.equal(game.play(0, move('next')), false);
      assert.deepEqual(game.verdict, clone.verdict);
      assert.deepEqual(game.scores, clone.scores);
      assert.deepEqual(game.bouts, clone.bouts);
      assert.deepEqual(game.teams, clone.teams);
      assert.ok(game.verdict.winners.length);
      assert.ok(game.scores.every(Number.isFinite));
      for (const b of game.bouts) for (const l of b.round.lines) {
        assert.equal(l.base + l.synergy + l.captain + l.modifier, l.total);
      }
      if (game.kind === 'versus') {
        assert.equal(game.placed, 14);
        assert.ok([7, 8].includes(game.bouts.length));
        if (format === 'market') assert.ok([...game.heat.values()].every((h) => h <= 12 && h % 3 === 0));
      } else if (format === 'bank') {
        assert.equal(game.bouts.length, n * opts.laps);
        assert.equal(game.scores.reduce((a, b) => a + b), n * opts.laps * (n - 1));
      } else if (format === 'thrones') {
        assert.equal(game.bouts.length, 7);
        assert.equal(game.bets.length, n);
        assert.equal(new Set(game.teams.flat()).size, n * 7);
      } else if (format === 'king') {
        assert.ok(Math.max(...game.scores) >= 10);
        assert.equal(new Set([...game.queue, game.defender]).size, n);
      } else if (format === 'auction') {
        assert.equal(game.fixtures.length, n * (n - 1) / 2);
        assert.equal(game.days.length, n % 2 ? n : n - 1);
        assert.equal(new Set(game.days.flatMap(d => d.games)).size, game.fixtures.length);
        for (const [k,d] of game.days.entries()) {
          const participants = d.games.flatMap(f => f.seats);
          if (d.bye !== null) participants.push(d.bye);
          assert.deepEqual(participants.sort((a,b)=>a-b), game.seats);
          assert.equal(d.scores.reduce((a,b)=>a+b), (k+1)*Math.floor(n/2)*3);
          assert.equal(d.differential.reduce((a,b)=>a+b),0);
        }
        assert.deepEqual(game.days.at(-1).scores,game.scores);
        assert.deepEqual(game.days.at(-1).differential,game.differential);
        game.teams.forEach((t, p) => {
          assert.equal(t.filter(Boolean).length, 7);
          assert.equal(t.reduce((sum, c) => sum + game.prices.get(c.id), game.credits[p]), 100);
        });
        assert.equal(game.scores.reduce((a, b) => a + b), game.fixtures.length * 3);
      } else if (game.kind === 'raid') {
        assert.equal(game.bouts.length, 7);
        assert.equal(game.verdict.success, game.scores[0] >= game.goal);
      }
      matches++;
      events += game.log.length;
      stats.plays++;
      stats.longest = Math.max(stats.longest, game.log.length);
      stats.bouts += game.bouts.length;
      stats.seat0 += Number(game.verdict.winners.includes(0));
    }
  }
  console.table(counts);

  const puzzles = new Set();
  for (let k = 0; k <= 365; k++) {
    const { hand, boss } = puzzle(k ? 20700 + k : 0);
    assert.equal(solutions(hand, boss), 1, 'ambiguous puzzle ' + k);
    assert.equal(new Set(hand).size, 7);
    puzzles.add(hand.map((c) => c.id).sort().join());
    if (k) continue;
    assert.ok(hand.every((c) => c.rarity === 'common'));
    const layout = ['popeye', 'peppino-spaghetti', 'mr-bean', 'homer-simpson', 'l-lawliet', 'usopp', 'mr-satan'].map((id) => hand.find((c) => c.id === id));
    assert.deepEqual(encounter(layout, boss, 'P', false, -1).scores, [7, 0]);
  }
  assert.ok(puzzles.size >= 360, 'too many duplicates: ' + puzzles.size);
  assert.equal(JSON.stringify(ordered), rosterBefore, 'a game edited the roster');
  console.log('PASS', { matches, events, uniquePuzzles: puzzles.size, categories: slots.length });
} finally {
  await server.close();
}
