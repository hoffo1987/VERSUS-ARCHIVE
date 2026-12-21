import { shuffle } from '../pool';
import { Match, baseLine, duel, move, ordered, slots, type Card, type Move, type Phase, type TableOptions } from './match';

export class King extends Match {
  readonly kind = 'king';
  phase: Phase = 'crown';
  readonly goal = 10;
  readonly hands: Card[][];
  readonly queue: number[];
  readonly records = this.seats.map(() => 0);
  defender = 0;
  champion!: Card;
  streak = 0;
  category = 0;
  private readonly pool: Card[];
  private categories: number[] = [];

  constructor(options: TableOptions, names: string[], seed: number) {
    super(options, names, seed);
    this.pool = shuffle([...ordered], this.rng);
    this.hands = this.seats.map(() => this.pool.splice(0, 3));
    this.queue = this.seats.slice(1);
    this.nextCategory();
  }

  get tired(): number { return this.streak * 5; }
  get bounty(): number { return this.streak >= 3 ? 2 : 0; }
  override get secret(): boolean { return this.phase === 'crown' || this.phase === 'attack'; }

  private nextCategory(): void {
    if (!this.categories.length) {
      this.categories = shuffle([...slots], this.rng);
      if (this.categories.at(-1) === this.category) this.categories.reverse();
    }
    this.category = this.categories.pop()!;
  }

  protected choices(p: number): Move[] {
    if (this.phase === 'result') return [move('next')];
    return this.hands[p]!.map((_, i) => move(this.phase === 'crown' ? 'crown' : 'attack', i));
  }

  protected perform(m: Move, p: number): void {
    if (m.t === 'next') {
      this.nextCategory();
      this.actor = this.queue[0]!;
      this.phase = 'attack';
      return;
    }
    const c = this.hands[p]![m.a]!;
    this.hands[p]![m.a] = this.pool.pop()!;
    if (m.t === 'crown') {
      this.champion = c;
      this.actor = this.queue[0]!;
      this.phase = 'attack';
      return;
    }
    this.queue.shift();
    const i = this.category;
    const king = this.defender;
    const step = this.bouts.length + 1;
    const plate = { step, caption: 'Duello ' + step + (this.bounty ? ' · Taglia +2' : ' · Trono di ' + this.names[king]) };
    const lines = [baseLine(this.champion, i, -Math.min(this.tired, baseLine(this.champion, i).base)), baseLine(c, i)] as const;
    const round = duel(i, [this.champion, c], [...lines]);
    // The challenger has to beat the incumbent, not merely match the mark.
    const tied = round.winner === null;
    if (tied) {
      round.winner = 0;
      round.points = 1;
    }
    const bounty = round.winner === 1 ? this.bounty : 0;
    round.points += bounty;
    if (round.winner === 1) {
      this.defender = p;
      this.champion = c;
      this.streak = 0;
      this.queue.push(king);
    } else this.queue.push(p);
    this.streak++;
    this.records[this.defender] = Math.max(this.records[this.defender]!, this.streak);
    this.scores[this.defender]! += round.points;
    const note = (tied ? 'Pari · il trono resiste' : bounty ? 'Taglia incassata · +2' : this.streak === 1 ? 'Cambio sul trono' : this.streak + ' vittorie di fila');
    this.announce(this.names[this.defender] + ' · ' + note);
    this.bouts.push({ round, plate, names: [this.names[king]!, this.names[p]!], scores: [this.scores[king]!, this.scores[p]!], note });
    if (this.scores[this.defender]! >= this.goal) this.podium('Trono conquistato · ' + this.champion.name);
    else this.phase = 'result';
  }
}
