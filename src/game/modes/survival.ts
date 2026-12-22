import { STAT_KEYS, SYNERGY_TAGS } from '../../config/categories';
import { overallOf } from '../../data/roster';
import { shuffle } from '../pool';
import { resolveRound } from '../rules';
import type { Team } from '../types';
import { Match, captainDuel, card, deal, move, sample, slots, swap, swapMoves,
  type Bout, type Card, type Move, type Phase, type TableOptions } from './match';
import { encounter } from './raid';

export const STAGES = [
  'Soglia', 'Sala delle copie', 'Un solo pugno', 'Corridoio nord', 'Piano proibito',
  'Oltre il limite', 'Zona di quarantena', 'Ultima barriera', 'Lo schiocco', 'Consiglio finale',
];
const GUARDIANS: Record<number, string> = { 3: 'saitama', 6: 'goku', 9: 'thanos' };
const ARMOR: Record<number, number> = { 3: 7, 6: 5, 9: 10 };
const MIX = [
  [5, 2, 0, 0], [3, 3, 1, 0], [], [2, 3, 2, 0], [1, 3, 2, 1],
  [], [1, 2, 3, 1], [1, 1, 3, 2], [], [0, 0, 3, 4],
];
export const PRIZES = ['adopt', 'train', 'reroll', 'tag', 'recover'] as const;
export type Prize = typeof PRIZES[number];

export interface Chapter {
  stage: number;
  win: boolean;
  foes: string;
  scores: [number, number];
  bouts: Bout[];
  casualty?: Card;
}

/** Lay out an enemy with a noisy preference for its specialists. Late teams waste fewer slots. */
function arrange(cards: Card[], precision: number, rng: () => number): Card[] {
  const out: Card[] = [];
  const available = slots.slice();
  while (cards.length) {
    let v = -Infinity, slot = -1, index = -1;
    const spread = (1 - precision) * 55;
    cards.forEach((c, i) => {
      for (const j of available) {
        const val = c.stats[STAT_KEYS[j]!] + rng() * spread;
        if (val > v) {
          v = val;
          slot = j;
          index = i;
        }
      }
    });
    out[slot] = cards.splice(index, 1)[0]!;
    available.splice(available.indexOf(slot), 1);
  }
  return out;
}

export class Survival extends Match {
  readonly kind = 'survival';
  phase: Phase = 'formation';
  readonly chapters: Chapter[] = [];
  readonly reserve: Card[] = [];
  readonly guardians = Object.values(GUARDIANS).map(card);
  stage = 1;
  lives = 3;
  rerolls = 1;
  prizes: Prize[] = [];
  recruits: Card[] = [];
  boss: Card | null = null;
  private refreshStock: Card[] = [];

  constructor(options: TableOptions, names: string[], seed: number) {
    super(options, names, seed, [names.length > 1 ? 'Alleanza' : names[0]!, '']);
    this.teams[0] = deal(this.rng, 1, [3, 3, 1, 0], this.guardians)[0]!;
    this.open();
  }

  get crew(): Card[] { return this.teams[0] as Card[]; }
  get foes(): Card[] { return this.teams[1] as Card[]; }
  get chapter(): Chapter | undefined { return this.chapters.at(-1); }
  get title(): string { return STAGES[this.stage - 1]!; }
  get armor(): number { return ARMOR[this.stage] ?? 0; }
  get rewardPool(): Card[] {
    if (this.phase === 'recover') return this.reserve;
    if (this.phase === 'refresh') return this.refreshStock;
    return this.recruits;
  }

  private stock(): Card[] {
    return deal(this.rng, 1, [0, 1, this.stage < 5 ? 2 : 1, this.stage < 5 ? 0 : 1],
      [...this.crew, ...this.foes, ...this.reserve, ...this.guardians])[0]!;
  }

  private open(): void {
    this.phase = 'formation';
    // One commander arranges the formation. The next one inherits the
    // result and picks the reward, then leads the following encounter.
    this.actor = this.chapters.length % this.seats.length;
    this.prizes = [];
    this.recruits = [];
    this.refreshStock = [];
    this.scores.fill(0);
    const id = GUARDIANS[this.stage];
    this.boss = id ? card(id) : null;
    this.labels[1] = this.boss?.name ?? this.title;
    if (this.boss) this.teams[1] = [this.boss];
    else {
      const cards = deal(this.rng, 1, MIX[this.stage - 1]!, [...this.crew, ...this.reserve, ...this.guardians])[0]!;
      this.teams[1] = this.stage === 1 ? cards : arrange(cards, this.stage === 2 ? -0.5 : 0.1 + this.stage * 0.085, this.rng);
    }
    this.announce('Tappa ' + this.stage + ' · ' + this.title);
  }

  protected choices(): Move[] {
    switch (this.phase) {
      case 'formation': {
        const out = [...swapMoves(this.crew), move('fight')];
        if (this.rerolls) out.push(move('refresh'));
        return out;
      }
      case 'report': return [move('next')];
      case 'reward': return this.prizes.map((_, i) => move('reward', i));
      case 'train': return [move('back'), ...slots.flatMap((i) => slots.map((j) => move('train', i, j)))];
      case 'tag': return [move('back'), ...slots.flatMap((i) =>
        SYNERGY_TAGS.flatMap((tag, j) => this.crew[i]!.tags.includes(tag) ? [] : [move('tag', i, j)]))];
      case 'refresh':
      case 'recover':
      case 'adopt': {
        const action = this.phase;
        return [move('back'), ...this.rewardPool.flatMap((_, i) => slots.map((j) => move(action, i, j)))];
      }
      default: return [];
    }
  }

  protected perform(m: Move): void {
    if (m.t === 'back') {
      this.phase = this.phase === 'refresh' ? 'formation' : 'reward';
    } else if (m.t === 'swap') {
      swap(this.crew, m.a, m.b);
    } else if (m.t === 'fight') {
      this.battle();
      if (!this.end) this.actor = this.chapters.length % this.seats.length;
    } else if (m.t === 'next') {
      if (this.chapter?.win) this.phase = 'reward';
      else this.phase = 'formation';
    } else if (m.t === 'refresh' && this.phase === 'formation') {
      // Opening the same drawer again does not roll three new candidates for free.
      if (!this.refreshStock.length) this.refreshStock = this.stock();
      this.phase = 'refresh';
    } else if (m.t === 'reward') {
      const prize = this.prizes[m.a]!;
      if (prize === 'reroll') {
        this.rerolls++;
        this.announce('Un cambio extra per i prossimi incontri');
        this.nextStage();
      } else this.phase = prize;
    } else if (m.t === 'train') {
      const c = this.crew[m.a]!;
      const key = STAT_KEYS[m.b]!;
      const stats = { ...c.stats, [key]: c.stats[key] + 8 };
      // Never mutate the roster: earlier duels and independent saves keep their original numbers.
      this.crew[m.a] = { ...c, stats, overall: overallOf(stats) };
      this.announce(c.name + ' · +8 ' + key.toUpperCase());
      this.nextStage();
    } else if (m.t === 'tag') {
      const c = this.crew[m.a]!;
      const tag = SYNERGY_TAGS[m.b]!;
      this.crew[m.a] = { ...c, tags: [...c.tags, tag] };
      this.announce(c.name + ' · nuovo tag ' + tag);
      this.nextStage();
    } else {
      const c = this.rewardPool[m.a]!;
      const leaving = this.crew[m.b]!;
      if (m.t === 'recover') this.reserve.splice(m.a, 1);
      this.reserve.push(leaving);
      this.crew[m.b] = c;
      this.announce(c.name + ' prende il posto di ' + leaving.name);
      if (m.t === 'refresh') {
        this.rerolls--;
        this.refreshStock = [];
        this.phase = 'formation';
      } else this.nextStage();
    }
  }

  private nextStage(): void {
    this.stage++;
    this.open();
  }

  private battle(): void {
    const bouts: Bout[] = [];
    let win: boolean;
    const scores: [number, number] = [0, 0];
    if (this.boss) {
      const result = encounter(this.crew, this.boss, this.labels[0]!, true, sample(this.rng, slots), this.armor);
      scores.splice(0, 2, ...result.scores);
      bouts.push(...result.bouts);
      win = scores[0] >= 4;
    } else {
      const teams = this.teams as [Team, Team];
      const names = this.labels.slice() as [string, string];
      for (const i of slots) {
        const round = resolveRound(teams, i, 'standard');
        if (round.winner !== null) scores[round.winner]++;
        bouts.push({ round, names, scores: [...scores] });
      }
      if (scores[0] === scores[1]) {
        const sd = captainDuel(teams, this.rng);
        bouts.push({ ...sd, names, scores: [...scores], sudden: true });
        win = sd.round.winner === 0;
      } else win = scores[0] > scores[1];
    }
    for (const b of bouts) {
      const step = b.round.index + 1;
      b.plate = { step, caption: 'Tappa ' + this.stage + ' · ' + (b.sudden ? 'Spareggio' : 'Duello ' + step + ' di 7') };
    }
    this.bouts.push(...bouts);
    this.scores.splice(0, 2, ...scores);
    const chapter: Chapter = { stage: this.stage, win, scores, foes: this.labels[1]!, bouts };
    this.chapters.push(chapter);
    this.announce((win ? 'Vittoria · ' : 'Sconfitta · ') + scores.join(' – '));
    if (win && this.stage === 10) return this.finish('Multiverso conquistato', 'Dieci tappe superate · vite rimaste ' + this.lives, [0], true);
    if (!win && --this.lives === 0) return this.finish('Fine della corsa', 'Sei arrivato alla tappa ' + this.stage + ' · ' + this.title, [1], false);
    this.phase = 'report';
    if (win) {
      this.recruits = this.foes.slice();
      const others = shuffle(PRIZES.filter((p) => p !== 'adopt' && (p !== 'recover' || this.reserve.length)), this.rng);
      this.prizes = ['adopt', ...others.slice(0, 2)];
    } else {
      // A replacement keeps all seven categories playable even after an elimination.
      const fallen = bouts.filter((b) => !b.sudden && b.round.winner === 1).sort((a, b) => b.round.margin - a.round.margin)[0];
      const i = fallen?.round.index ?? 6;
      chapter.casualty = this.crew[i]!;
      const recruit = this.stock()[0]!;
      this.reserve.push(chapter.casualty);
      this.crew[i] = recruit;
      this.refreshStock = [];
      this.announce(chapter.casualty.name + ' in riserva · entra ' + recruit.name);
    }
  }
}
