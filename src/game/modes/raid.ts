import { CATEGORIES } from '../../config/categories';
import { shuffle } from '../pool';
import { statLine, teamSynergy } from '../rules';
import type { Team } from '../types';
import { Match, baseLine, boost, card, deal, duel, free, move, putMoves, sample, slots, swap, swapMoves,
  type Bout, type Card, type Move, type Phase, type TableOptions } from './match';
import { puzzle } from './puzzles';

export const BOSSES = [
  { id: 'saitama', armor: 9, power: 'Un solo pugno', rule: 'Vince sempre la Potenza. Puntate sulle altre sei categorie.' },
  { id: 'dio-brando', armor: 12, power: 'Tempo fermo', rule: 'Una categoria rimane congelata fino alla settima scelta.' },
  { id: 'thanos', armor: 6, power: 'Lo schiocco', rule: 'Cancella una lastra e i suoi legami prima dello scontro. Quel punto è suo.' },
  { id: 'madara-uchiha', armor: 9, power: 'Occhio riflesso', rule: 'Copia il vostro legame più forte e lo somma a ogni voto.' },
  { id: 'goku', armor: 0, power: 'Oltre il limite', rule: 'Ogni sua sconfitta gli dà +4 in tutti i duelli successivi.' },
  { id: 'sans', armor: 8, power: 'Un solo PV', rule: 'I pareggi vanno a lui. Ha solo 1 in Resistenza.' },
] as const;

/** A single enemy fights seven times. It must not be scored as seven copies sharing series and tags. */
export function encounter(
  team: Team, enemy: Card, owner: string, rules: boolean, lostSlot: number, armor = 0,
): { scores: [number, number]; bouts: Bout[] } {
  const id = rules ? enemy.id : '';
  const playing = team.slice();
  if (id === 'thanos') playing[lostSlot] = null;
  const syn = teamSynergy(playing, 'standard');
  const scores: [number, number] = [0, 0];
  const bouts: Bout[] = [];
  for (const i of slots) {
    const ally = team[i]!;
    const l = statLine(ally, i, syn, 'standard');
    let r = baseLine(enemy, i, id === 'sans' && i === 3 ? 0 : armor);
    let note: string | undefined;
    let forfeit: string | undefined;
    if (id === 'saitama' && !i) {
      r = boost(r, Math.max(0, l.total - r.total + 1));
      note = 'Un solo pugno · Potenza invincibile';
    }
    if (id === 'madara-uchiha' && syn.links[0]) {
      r = boost(r, syn.links[0].bonus);
      note = 'Legame copiato · ' + syn.links[0].label + ' +' + syn.links[0].bonus;
    }
    if (id === 'goku' && scores[0]) {
      r = boost(r, 4 * scores[0]);
      note = 'Oltre il limite · Goku +' + 4 * scores[0];
    }
    const round = duel(i, [ally, enemy], [l, r]);
    if (id === 'sans' && round.winner === null) {
      round.winner = 1;
      round.points = 1;
      note = 'Pari · Sans schiva il colpo';
    }
    if (id === 'thanos' && i === lostSlot) {
      round.winner = 1;
      round.points = 1;
      forfeit = 'Lo schiocco · ' + ally.name + ' in polvere';
      note = 'I suoi legami non contano in questa battaglia';
    }
    if (round.winner !== null) scores[round.winner]++;
    const shield = armor && !(id === 'sans' && i === 3) ? 'Scudo +' + armor : '';
    const plate = { step: i+1, caption: (rules ? 'Assalto ' : 'Sigillo ') + (i+1) + ' di 7' };
    bouts.push({ round, plate, names: [owner, enemy.name], goal: rules ? 4 : 7, scores: [...scores], note: [shield, note].filter(Boolean).join(' · '), forfeit });
  }
  return { scores, bouts };
}

export class Raid extends Match {
  readonly kind = 'raid';
  phase: Phase;
  readonly enemy: Card;
  readonly blocked: number;
  readonly goal: number;
  readonly supplies: Card[];
  hand: Card[];
  rerolls: number;
  swaps = 1;
  lost = -1;

  constructor(options: TableOptions, names: string[], seed: number) {
    super(options, names, seed, [names.length === 1 ? names[0]! : 'Alleanza', 'Boss']);
    this.goal = options.format === 'puzzle' ? 7 : 4;
    if (this.goal === 7) {
      const problem = puzzle(options.day);
      this.phase = 'puzzle';
      this.enemy = problem.boss;
      this.hand = problem.hand;
      this.supplies = [];
      this.rerolls = 0;
    } else {
      this.phase = 'raid';
      this.enemy = card(BOSSES[options.boss]!.id);
      // Three stacks. Nine offers include the two team rerolls.
      const stacks = deal(this.rng, 3, [3, 3, 2, 1], [this.enemy]);
      this.supplies = Array.from({ length: 9 }, (_, i) => shuffle(stacks.map((s) => s[i]!), this.rng)).flat();
      this.hand = this.supplies.splice(0, 3);
      this.rerolls = 2;
    }
    this.labels[1] = this.enemy.name;
    this.blocked = this.goal === 4 && this.enemy.id === 'dio-brando' ? sample(this.rng, slots) : -1;
    if (this.blocked !== -1) this.announce('Tempo fermo · ' + CATEGORIES[this.blocked]!.label + ' bloccata fino all’ultima scelta');
  }

  get crew(): Team { return this.teams[0]!; }
  get locked(): number { return free(this.crew).length > 1 ? this.blocked : -1; }

  protected choices(): Move[] {
    if (this.phase === 'formation') {
      const choices = this.swaps || this.goal === 7 ? swapMoves(this.crew) : [];
      choices.push(move('fight'));
      return choices;
    }
    const choices = putMoves(this.crew, this.hand.length).filter((m) => m.b !== this.locked);
    if (this.rerolls > 0) choices.push(move('reroll'));
    return choices;
  }

  protected perform(m: Move, p: number): void {
    if (m.t === 'reroll') {
      this.rerolls--;
      this.hand = this.supplies.splice(0, 3);
      this.announce(this.names[p] + ' cambia l’offerta');
    } else if (m.t === 'put') {
      const pick = this.hand.splice(m.a, 1)[0]!;
      this.crew[m.b] = pick;
      this.announce(this.names[p] + ' · ' + pick.name + ' in ' + CATEGORIES[m.b]!.code);
      this.actor = (p + 1) % this.names.length;
      if (!free(this.crew).length) {
        this.hand = [];
        this.phase = 'formation';
      } else if (this.goal === 4) this.hand = this.supplies.splice(0, 3);
    } else if (m.t === 'swap') {
      swap(this.crew, m.a, m.b);
      if (this.goal === 4) this.swaps--;
      this.actor = (p + 1) % this.names.length;
    } else {
      if (this.goal === 4 && this.enemy.id === 'thanos') this.lost = sample(this.rng, slots);
      const result = encounter(this.crew, this.enemy, this.labels[0]!, this.goal === 4, this.lost,
        this.goal === 4 ? BOSSES[this.options.boss]!.armor : 0);
      this.scores.splice(0, 2, ...result.scores);
      this.bouts.push(...result.bouts);
      const win = this.scores[0]! >= this.goal;
      const title = this.goal === 7 ? (win ? 'Sette su sette' : 'Sigillo intatto') : (win ? 'Boss sconfitto' : 'Il boss resiste');
      this.finish(title, this.enemy.name + ' · ' + this.scores[0] + (this.scores[0] === 1 ? ' vittoria' : ' vittorie') +
        ' su 7 · obiettivo ' + this.goal, [win ? 0 : 1], win);
    }
  }
}
