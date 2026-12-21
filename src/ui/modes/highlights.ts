import type { Auction, Matchday } from '../../game/modes/auction';
import type { Bout } from '../../game/modes/match';
import { h } from '../hud/dom';
import { icon } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { face, info, over, pill, row, title } from './kit';

/** The live standings must reflect only the fixtures shown up to this point. */
export function matchday(g: Auction, d: Matchday): HTMLElement {
  const order = [...g.seats].sort((a, b) => d.scores[b]! - d.scores[a]! || d.differential[b]! - d.differential[a]!);
  const games = d.games.map(({ seats: [a, b], scores, winner, bouts }) => {
    const score = scores.join(' – ') + (bouts.length > 7 ? ' ★' : '');
    return h('div', 'mx-day-game', null,
      h('div', winner === a ? 'is-won' : '', null, face(g.teams[a]![6]!), g.names[a]),
      h('strong', '', null, score),
      h('div', winner === b ? 'is-won' : '', null, face(g.teams[b]![6]!), g.names[b]));
  });
  const board = order.map((p) => {
    const diff = d.differential[p]!;
    const place = 1 + order.findIndex((s) => d.scores[s] === d.scores[p] && d.differential[s] === diff);
    return h('div', 'mx-day-row' + (place === 1 ? ' is-first' : ''), null,
      h('span', 'mx-day-place', null, place + '°'), h('b', '', null, g.names[p]),
      h('small', '', null, 'Δ ' + (diff > 0 ? '+' : '') + diff), h('strong', '', null, d.scores[p]));
  });
  const last = d === g.days.at(-1);
  return h('section', 'mx-shot mx-day', { role: 'status' },
    h('div', 'mx-day-results', null, over('Risultati'), ...games,
      d.bye !== null && info('Riposa ' + g.names[d.bye]),
      d.games.some((f) => f.bouts.length > 7) && info('★ Spareggio dei capitani')),
    h('div', 'mx-day-board', null, over(last ? 'Classifica finale' : 'Classifica provvisoria'), ...board));
}

/** Everyone appears in the reveal, including the cards left off the two physical podiums. */
export function coronation(b: Bout): HTMLElement {
  const ranking = b.ranking!;
  const top = ranking[0]!.line.total;
  return h('section', 'mx-shot mx-coronation', { role: 'status' },
    title(CAT_WORDS[b.round.index]!, b.note),
    h('div', 'mx-throne-grid', null, ...ranking.map((r) =>
      h('div', 'mx-contender' + (r.line.total === top ? ' is-won' : ''), null,
        face(r.card),
        h('div', 'mx-contender-name', null, h('b', '', null, r.name), h('small', '', null, r.card.name)),
        h('strong', '', null, r.line.total),
        row(r.doubled && pill('×2', 'is-gold'), pill('+' + r.gain, r.gain ? 'is-link' : '')),
        h('span', 'mx-running', null, icon('trophy'), r.standing)))));
}

export function raidMeter(b: Bout, revealed: boolean): HTMLElement {
  const goal = b.goal!;
  const wins = b.scores[0] - (!revealed && b.round.winner === 0 ? 1 : 0);
  return h('div', 'mx-raid-meter', { role: 'img', 'aria-label': 'Vittorie ' + wins + ' su ' + goal + ' richieste' },
    ...Array.from({ length: goal }, (_, i) => h('i', i < wins ? 'is-hit' : '')),
    h('span', '', null, wins >= goal ? '✓ ' + wins : wins + '/' + goal));
}
