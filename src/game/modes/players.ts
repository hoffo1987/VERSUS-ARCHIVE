import { STAT_KEYS } from '../../config/categories';
import { mulberry32, type Rng } from '../pool';
import { teamSynergy } from '../rules';
import type { Team } from '../types';
import type { Game } from './index';
import { free, lineFor, move, other, sample, slots, swap, type Card, type Move } from './match';

/** A player remembers specialists imperfectly and never consults a hidden hand, future draw or sealed package. */
function estimate(c: Card, i: number, rng: Rng): number {
  return c.stats[STAT_KEYS[i]!] + (rng() + rng() - 1) * 17;
}

function preferred(choices: Move[], score: (m: Move) => number): Move {
  let best = choices[0]!, top = -Infinity;
  for (const m of choices) {
    const value = score(m);
    if (value > top) {
      best = m;
      top = value;
    }
  }
  return best;
}

function fit(team: Team, c: Card, slot: number, rng: Rng): number {
  const withCard = team.slice();
  withCard[slot] = c;
  const syn = teamSynergy(withCard, 'standard');
  return estimate(c, slot, rng) + syn.perSlot[slot]! + (slot === 6 ? syn.aura * 1.5 : 0)
    + (syn.total - teamSynergy(team, 'standard').total) * 0.18;
}

const value = (team: Team, c: Card, rng: Rng) => Math.max(...free(team).map((i) => fit(team, c, i, rng)));

export function plan(game: Game, seat: number): Move {
  const legal = game.moves(seat);
  if (!legal.length) throw new Error('Nessuna mossa per questo posto');
  if (legal.length === 1 && legal[0]!.t !== 'hint') return legal[0]!;
  // Separate stream: thinking cannot alter the next card or a tied game.
  const rng = mulberry32(game.seed ^ Math.imul(1 + seat, 0x2325c1) ^ Math.imul(1 + game.step, 0xef10b5));
  switch (game.kind) {
    case 'bank': {
      const [a, b] = game.contestants;
      const diff = (i: number) => estimate(a, i, rng) - estimate(b, i, rng);
      if (game.phase === 'choose') return preferred(legal, (m) => -Math.abs(diff(m.a)));
      return move('vote', diff(game.category) >= 0 ? 0 : 1);
    }
    case 'auction': {
      const team = game.teams[seat]!;
      if (game.phase === 'award') return preferred(legal, (m) => fit(team, game.current, m.b, rng));
      const allowance = game.credits[seat]! / free(team).length;
      const budget = Math.min(game.limit(seat), Math.round(allowance * Math.max(0.15, 1 + (value(team, game.current, rng) - 87) / 22)));
      return budget > game.price ? move('bid', Math.min(budget, game.price + 1 + Math.floor(rng() * 5))) : move('pass');
    }
    case 'thrones': {
      const team = game.teams[seat]!;
      return game.phase === 'bet'
        ? preferred(legal, (m) => estimate(team[m.a]!, m.a, rng) + teamSynergy(team, 'standard').perSlot[m.a]!)
        : preferred(legal, (m) => fit(team, game.hands[seat]![m.a]!, m.b, rng));
    }
    case 'king': return preferred(legal, (m) => estimate(game.hands[seat]![m.a]!, game.category, rng));
    case 'versus': {
      const p = game.active;
      const team = game.teams[p]!;
      const foe = game.teams[other(p)]!;
      const current = game.optionsOnTable[0];
      const i = game.index;
      const diff = (slot: number) => fit(team, team[slot]!, slot, rng) - fit(foe, foe[slot]!, slot, rng)
        + (game.heat.get(team[slot]!.id) ?? 0) - (game.heat.get(foe[slot]!.id) ?? 0);
      switch (game.phase) {
        case 'offer':
          // Force a hard call by showing a card that is neither hopeless nor an obvious keep.
          return preferred(legal, (m) => -Math.abs(fit(foe, current!, m.a, rng) - 74));
        case 'take': return move('take', fit(team, current!, game.offered, rng) > 69 ? 0 : 1);
        case 'recruit': {
          const pick = preferred(legal, (m) => value(team, game.pool[m.a]!, rng));
          if (pick.t !== 'hint') return pick;
          const c = game.pool[pick.a]!;
          const clues = ['Meteorite', 'Lampo', 'Incanto', 'Acciaio', 'Scacchi', 'Virtuoso', 'Condottiero'];
          const at = preferred(free(team).map((s) => move('put', 0, s)), (m) => fit(team, c, m.b, rng));
          return { ...pick, text: game.clueError(c, clues[at.b]!) ? 'Misterioso' : clues[at.b] };
        }
        case 'partner':
        case 'draw':
        case 'market':
        case 'give': {
          const cards = game.optionsOnTable;
          if (game.phase === 'give') return preferred(legal, (m) => -fit(foe, current!, m.b, rng));
          return preferred(legal, (m) => {
            if (m.t === 'reroll') return 62;
            const c = cards[m.a]!;
            const raw = fit(team, c, m.b, rng) + (game.heat.get(c.id) ?? 0);
            const opponent = foe[m.b];
            return raw + (opponent ? Math.tanh((raw - estimate(opponent, m.b, rng)) / 9) * 4 : 0);
          });
        }
        case 'swap': {
          const noise = slots.map(() => (rng() - 0.5) * 12);
          const power = (t: Team, s: number) => lineFor(t, s, game.heat.get(t[s]!.id)).total;
          return preferred(legal, (m) => {
            const changed = team.slice();
            if (m.t === 'swap') swap(changed, m.a, m.b);
            return slots.reduce((sum, s) => sum + Math.tanh((power(changed, s) - power(foe, s) + noise[s]!) / 8), 0);
          });
        }
        case 'raise': return move(diff(i) > 6 || (i === 6 && game.scores[p]! < game.scores[other(p)]!) || rng() < 0.06 ? 'raise' : 'pass');
        case 'call': return move(diff(i) > -15 || rng() < 0.22 ? 'call' : 'fold');
        case 'return': return preferred(legal, (m) => {
          if (m.t === 'pass') return 6;
          const next = team.slice();
          next[i - 1] = null;
          return fit(next, team[i - 1]!, m.a, rng) - fit(team, team[m.a]!, m.a, rng);
        });
      }
      break;
    }
    case 'raid': {
      if (game.phase === 'formation') return move('fight');
      return preferred(legal, (m) => {
        if (m.t === 'reroll') return 57;
        const raw = fit(game.crew, game.hand[m.a]!, m.b, rng);
        const delta = raw - estimate(game.enemy, m.b, rng);
        return raw + Math.tanh(delta / 14) * 6;
      });
    }
    case 'survival':
      // Solo-only. Useful for exercising the state machine in automated play.
      if (game.phase === 'formation') return move('fight');
      if (game.phase === 'reward') return move('reward', 0);
      return sample(rng, legal.filter((m) => m.t !== 'back'));
  }
  return legal[0]!;
}
