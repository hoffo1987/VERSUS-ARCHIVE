import { STAT_KEYS } from '../../config/categories';
import { shuffle } from '../pool';
import {
  Match, baseLine, deal, duel, lineFor, move, ordered, putMoves, slots,
  type Card, type Move, type Phase, type TableOptions,
} from './match';

/** At one device the curtain changes hands. In a room every seat can lock in at the same time. */
abstract class Ballot extends Match {
  readonly locked = new Map<number, Move>();
  override get step(): number { return this.log.length - this.locked.size; }
  override get waiting(): number[] {
    if (!this.secret) return super.waiting;
    return this.seats.filter((i) => this.voter(i) && !this.locked.has(i));
  }
  protected voter(_seat: number): boolean { return true; }
  protected lock(seat: number, m: Move): boolean {
    this.locked.set(seat, m);
    return !this.waiting.length;
  }
}

export class Bank extends Ballot {
  readonly kind = 'bank';
  phase: Phase = 'choose';
  contestants!: [Card, Card];
  categories!: number[];
  pitch = '';
  category = -1;
  readonly total: number;
  private readonly used = new Set<string>();

  constructor(options: TableOptions, names: string[], seed: number) {
    super(options, names, seed);
    this.total = options.laps * options.seats;
    this.draw();
  }

  get banker(): number { return this.actor; }
  override get secret(): boolean { return this.phase === 'vote'; }
  protected override voter(s: number): boolean { return s !== this.banker; }

  private draw(): void {
    this.phase = 'choose';
    this.actor = this.bouts.length % this.names.length;
    this.pitch = '';
    this.category = -1;
    // At least one real choice for both cards and a close call whenever the deck allows it.
    // Avoid ties: a binary ballot must have one right answer.
    const pool = shuffle(ordered.filter((c) => !this.used.has(c.id)), this.rng);
    let quality = -Infinity;
    for (let i = 0; i < 80; i += 2) {
      const a = pool[i]!;
      const b = pool[i + 1]!;
      const diff = (j: number) => a.stats[STAT_KEYS[j]!] - b.stats[STAT_KEYS[j]!];
      const playable = shuffle(slots.filter((j) => diff(j) !== 0), this.rng);
      if (playable.length < 3) continue;
      const close = playable.reduce((x, y) => Math.abs(diff(x)) < Math.abs(diff(y)) ? x : y);
      const opposite = playable.find((j) => diff(j) * diff(close) < 0);
      const picks = [close, opposite ?? playable.find((j) => j !== close)!];
      picks.push(playable.find((j) => !picks.includes(j))!);
      const score = (opposite === undefined ? 0 : 20) - Math.abs(diff(close)) + this.rng() * 5;
      if (score > quality) {
        this.contestants = [a, b];
        this.categories = shuffle(picks, this.rng);
        quality = score;
      }
    }
    this.contestants.forEach((c) => this.used.add(c.id));
  }

  protected override acceptsText(m: Move): boolean {
    return m.t === 'choose' || m.text === undefined;
  }
  protected choices(): Move[] {
    if (this.phase === 'choose') return this.categories.map((i) => move('choose', i));
    if (this.phase === 'vote') return [move('vote', 0), move('vote', 1)];
    return [move('next')];
  }

  protected perform(m: Move, seat: number): void {
    if (m.t === 'next') return this.draw();
    if (m.t === 'choose') {
      this.category = m.a;
      this.pitch = m.text ?? '';
      this.phase = 'vote';
      return;
    }
    if (!this.lock(seat, m)) return;
    const i = this.category;
    const [a, b] = this.contestants;
    const round = duel(i, [a, b], [baseLine(a, i), baseLine(b, i)]);
    let fooled = 0;
    const votes = this.seats.filter((p) => p !== this.banker).map((p) => {
      const pick = this.locked.get(p)!.a;
      const points = Number(round.winner === pick);
      this.scores[p]! += points;
      if (!points) fooled++;
      return { name: this.names[p]!, pick, points };
    });
    this.locked.clear();
    this.scores[this.banker]! += fooled;
    const note = this.names[this.banker] + ' al Banco · ' + fooled + ' su ' + votes.length + ' in trappola';
    this.announce(note);
    const step = this.bouts.length + 1;
    const plate = { step, caption: 'Mano ' + step + ' di ' + this.total + ' · ' + this.names[this.banker] };
    this.bouts.push({ round, plate, names: ['A', 'B'], scores: round.winner === 0 ? [1, 0] : [0, 1], votes, note });
    if (this.bouts.length === this.total) this.podium(this.total + ' verdetti · ' + Math.max(...this.scores) + ' punti');
    else this.phase = 'result';
  }
}

export class Thrones extends Ballot {
  readonly kind = 'thrones';
  phase: Phase = 'deal';
  hands: Card[][];
  readonly bets: number[] = [];
  turn = 0;

  constructor(options: TableOptions, names: string[], seed: number) {
    super(options, names, seed);
    this.hands = deal(this.rng, names.length);
  }

  override get secret(): boolean { return !this.end; }
  protected choices(seat: number): Move[] {
    if (this.phase === 'bet') return slots.map((i) => move('bet', i));
    return putMoves(this.teams[seat]!, this.hands[seat]!.length);
  }

  protected perform(m: Move, seat: number): void {
    if (!this.lock(seat, m)) return;
    if (this.phase === 'deal') {
      // Only now are cards removed. A vote from another seat never changes the indices of your hand.
      this.seats.forEach((p) => {
        const { a, b } = this.locked.get(p)!;
        this.teams[p]![b] = this.hands[p]!.splice(a, 1)[0]!;
      });
      this.locked.clear();
      this.turn++;
      this.hands.unshift(this.hands.pop()!);
      if (this.turn === 7) this.phase = 'bet';
      return;
    }
    this.seats.forEach((p) => this.bets.push(this.locked.get(p)!.a));
    this.locked.clear();
    for (const i of slots) this.contest(i);
    this.podium('Sette troni · ' + Math.max(...this.scores) + ' punti');
  }

  private contest(i: number): void {
    const ranking = this.seats.map((seat) => ({
      seat, name: this.names[seat]!, card: this.teams[seat]![i]!, line: lineFor(this.teams[seat]!, i),
      gain: 0, standing: 0, doubled: this.bets[seat] === i,
    })).sort((a, b) => b.line.total - a.line.total || a.seat - b.seat);
    const [a, b] = ranking;
    const tie = a!.line.total === b!.line.total;
    // Equal totals never use seat order to split points. Two or more firsts share the top spot.
    for (const row of ranking) {
      const value = row.line.total;
      const gain = value === a!.line.total ? (tie ? 2 : 3) : value === b!.line.total ? 1 : 0;
      row.gain = row.doubled ? gain * 2 : gain;
      this.scores[row.seat]! += row.gain;
      row.standing = this.scores[row.seat]!;
    }
    const round = duel(i, [a!.card, b!.card], [a!.line, b!.line], a!.gain);
    this.bouts.push({
      round, ranking, scores: [this.scores[a!.seat]!, this.scores[b!.seat]!],
      plate: { step: i + 1, caption: 'Trono ' + (i + 1) + ' di 7' },
      names: [this.names[a!.seat]!, this.names[b!.seat]!],
      note: tie ? 'Trono condiviso · 2 punti di base' : this.names[a!.seat] + ' conquista il trono',
    });
  }
}
