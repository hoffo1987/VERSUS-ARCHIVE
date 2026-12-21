import { CATEGORIES, STAT_KEYS } from '../../config/categories';
import { ROSTER, getCharacter, type CharacterEntry } from '../../data/roster';
import { move, parseAction, type Move, type TableOptions } from '../../net/tableProtocol';
import { mulberry32, shuffle, type Rng } from '../pool';
import { resolveSuddenDeath, statLine, teamSynergy } from '../rules';
import type { PlayerId, RoundCaption, RoundResult, StatLine, Team } from '../types';

export type Card = CharacterEntry;
export type { Move, TableOptions };
export { move };
export const slots = CATEGORIES.map((c) => c.index);
export const empty = (): Team => slots.map(() => null);
export const free = (team: Team) => slots.filter((i) => !team[i]);
export const other = (i: number): PlayerId => i === 0 ? 1 : 0;
export const side = (i: number): PlayerId => (i % 2) as PlayerId;
export const best = (c: Card) => Math.max(...Object.values(c.stats));
export const card = (id: string): Card => {
  const c = getCharacter(id);
  if (!c) throw new Error('Scheda assente: ' + id);
  return c;
};

// A browser's locale can change between two devices. Never base a seeded deal on localeCompare.
export const ordered = [...ROSTER].sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const archives = ['common', 'rare', 'epic', 'mythic'].map((r) => ordered.filter((c) => c.rarity === r));

/** Equal proportions by grade across the hands, no repeated character in a deal. */
export function deal(rng: Rng, count: number, mix = [2, 2, 2, 1], exclude: Card[] = []): Card[][] {
  const hands = Array.from({ length: count }, (): Card[] => []);
  const banned = new Set(exclude.map((c) => c.id));
  archives.forEach((pool, tier) => {
    const n = mix[tier] ?? 0;
    if (!n) return;
    const batch = shuffle(pool.filter((c) => !banned.has(c.id)), rng);
    if (batch.length < n * count) throw new RangeError('La riserva non basta per le mani richieste');
    hands.forEach((h, i) => h.push(...batch.slice(i * n, (i + 1) * n)));
  });
  return hands.map((h) => shuffle(h, rng));
}

export function sample<T>(rng: Rng, list: readonly T[]): T {
  if (!list.length) throw new Error('Lista vuota');
  return list[Math.floor(rng() * list.length)]!;
}

export function swap(team: Team, a: number, b: number): void {
  [team[a], team[b]] = [team[b], team[a]];
}

export function swapMoves(team: Team): Move[] {
  return slots.flatMap((i) => team[i] ? slots.filter((j) => j > i && team[j]).map((j) => move('swap', i, j)) : []);
}
export const putMoves = (team: Team, n = 1): Move[] =>
  Array.from({ length: n }, (_, a) => free(team).map((b) => move('put', a, b))).flat();

export function baseLine(c: Card, i: number, modifier = 0): StatLine {
  const key = STAT_KEYS[i]!;
  return { key, base: c.stats[key], captain: 0, synergy: 0, modifier, total: c.stats[key] + modifier };
}

export function boost(line: StatLine, value: number): StatLine {
  return { ...line, modifier: line.modifier + value, total: line.total + value };
}
export function lineFor(team: Team, i: number, bonus = 0): StatLine {
  return boost(statLine(team[i]!, i, teamSynergy(team, 'standard'), 'standard'), bonus);
}

export function duel(i: number, characters: [Card, Card], lines: [StatLine, StatLine], points = 1): RoundResult {
  const delta = lines[0].total - lines[1].total;
  return {
    index: i, key: STAT_KEYS[i]!, characters, lines, margin: Math.abs(delta),
    winner: !delta ? null : delta > 0 ? 0 : 1, points: delta ? points : 0,
  };
}

export function captainDuel(teams: [Team, Team], rng: Rng): { round: RoundResult; note: string } {
  const sd = resolveSuddenDeath(teams, 'standard', rng);
  const values = sd.scores.map((value, i) => ({ ...baseLine(sd.characters[i]!, 6), base: value, total: value })) as [StatLine, StatLine];
  const r = duel(6, sd.characters, values, 0);
  r.winner = sd.winner;
  return { round: r, note: sd.coin ? 'Spareggio perfetto · decide la moneta' : 'Spareggio · media dei voti, CAP e aura' };
}

export interface Ranking {
  seat: number;
  name: string;
  card: Card;
  line: StatLine;
  gain: number;
  standing: number;
  doubled: boolean;
}

/** All fields are snapshots. A later swap, reward or draw must not edit an old verdict. */
export interface Bout {
  round: RoundResult;
  plate?: RoundCaption;
  /** Raid victories required, including the 7–0 puzzles. */
  goal?: number;
  names: [string, string];
  scores: [number, number];
  note?: string;
  /** Ended off the battlefield, e.g. a fold or a disintegration. */
  forfeit?: string;
  ranking?: Ranking[];
  sudden?: boolean;
  votes?: { name: string; pick: number; points: number }[];
}

export interface Verdict {
  title: string;
  detail: string;
  /** Indices in the standings (team indices for duels). */
  winners: number[];
  success?: boolean;
}

export type Phase =
  | 'draw' | 'market' | 'give' | 'offer' | 'take' | 'recruit' | 'partner' | 'swap' | 'raise' | 'call' | 'return'
  | 'choose' | 'vote' | 'deal' | 'bet' | 'auction' | 'award' | 'crown' | 'attack'
  | 'raid' | 'puzzle' | 'formation' | 'report' | 'reward' | 'train' | 'adopt' | 'tag' | 'recover' | 'refresh'
  | 'result' | 'complete';

export interface Played {
  seat: number;
  move: Move;
}

export const sameMove = (l: Move, r: Move) => l.t === r.t && l.a === r.a && l.b === r.b;

/** No renderer, storage, timers or unseeded draws. Every choice is checked again on replay. */
export abstract class Match {
  abstract readonly kind: 'versus' | 'bank' | 'thrones' | 'auction' | 'king' | 'raid' | 'survival';
  abstract phase: Phase;
  readonly rng: Rng;
  readonly seats: number[];
  readonly teams: Team[];
  readonly scores: number[];
  readonly bouts: Bout[] = [];
  readonly log: Played[] = [];
  /** Public events, newest first. Never include an uncommitted secret. */
  readonly feed: string[] = [];
  verdict: Verdict | null = null;
  actor = 0;

  constructor(
    readonly options: TableOptions,
    readonly names: string[],
    readonly seed: number,
    readonly labels: string[] = names,
  ) {
    if (names.length !== options.seats) throw new Error('Numero di posti errato');
    this.rng = mulberry32(seed);
    this.seats = names.map((_, i) => i);
    this.teams = labels.map(empty);
    this.scores = labels.map(() => 0);
  }

  /** Simultaneous ballots share a step until all votes arrive, even when sockets race. */
  get step(): number { return this.log.length; }
  get waiting(): number[] { return this.verdict ? [] : [this.actor]; }
  get secret(): boolean { return false; }
  get last(): Bout | undefined { return this.bouts.at(-1); }
  get end(): boolean { return this.verdict !== null; }
  get leaders(): number[] {
    const top = Math.max(...this.scores);
    return this.scores.flatMap((s, i) => s === top ? [i] : []);
  }

  moves(seat: number): Move[] {
    return this.waiting.includes(seat) && !this.end ? this.choices(seat) : [];
  }

  private choice(seat: number, input: Move): Move | null {
    const valid = parseAction({ epoch: 0, step: this.step, move: input });
    if (!valid || !this.moves(seat).some((m) => sameMove(m, valid.move)) || !this.acceptsText(valid.move)) return null;
    return valid.move;
  }

  canPlay(seat: number, input: Move): boolean { return this.choice(seat, input) !== null; }

  play(seat: number, input: Move): boolean {
    const selected = this.choice(seat, input);
    if (!selected) return false;
    this.log.push({ seat, move: selected });
    this.perform(selected, seat);
    return true;
  }

  protected acceptsText(m: Move): boolean { return m.text === undefined; }
  protected abstract choices(seat: number): Move[];
  protected abstract perform(m: Move, seat: number): void;
  protected announce(text: string): void {
    this.feed.unshift(text);
    this.feed.length = Math.min(20, this.feed.length);
  }

  protected finish(title: string, detail: string, winners = this.leaders, success?: boolean): void {
    this.verdict = { title, detail, winners, success };
    this.phase = 'complete';
  }

  protected podium(detail: string): void {
    const winners = this.leaders;
    this.finish(winners.length > 1 ? 'Vittoria condivisa' : 'Vince ' + this.labels[winners[0]!], detail);
  }
}
