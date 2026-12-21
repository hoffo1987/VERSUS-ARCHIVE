import { shuffle } from '../pool';
import { resolveRound } from '../rules';
import type { Team } from '../types';
import { Match, captainDuel, deal, free, move, slots, type Bout, type Card, type Move, type Phase, type TableOptions } from './match';

export interface Fixture {
  seats: [number, number];
  scores: [number, number];
  winner: number;
  bouts: Bout[];
}

export interface Matchday {
  games: Fixture[];
  bye: number | null;
  scores: number[];
  differential: number[];
}

export class Auction extends Match {
  readonly kind = 'auction';
  phase: Phase = 'auction';
  readonly credits = this.seats.map(() => 100);
  readonly prices = new Map<string, number>();
  readonly lots: Card[];
  readonly passed = new Set<number>();
  readonly fixtures: Fixture[] = [];
  readonly days: Matchday[] = [];
  readonly differential = this.seats.map(() => 0);
  lot = 0;
  high = 0;
  price = 1;

  constructor(options: TableOptions, names: string[], seed: number) {
    super(options, names, seed);
    this.lots = shuffle(deal(this.rng, names.length).flat(), this.rng);
    this.open();
  }

  get current(): Card { return this.lots[this.lot]!; }

  /** One credit must remain for every hole after this purchase. */
  limit(seat: number): number {
    const n = free(this.teams[seat]!).length;
    return n ? this.credits[seat]! - n + 1 : 0;
  }

  private open(): void {
    this.passed.clear();
    this.price = 1;
    this.high = this.cycle(this.lot - 1, (p) => this.limit(p) >= 1)!;
    this.actor = this.high;
    this.nextBid();
  }

  private cycle(after: number, allow: (p: number) => boolean): number | undefined {
    for (let d = 1; d <= this.seats.length; d++) {
      const p = (after + d) % this.seats.length;
      if (allow(p)) return p;
    }
  }

  private nextBid(): void {
    const next = this.cycle(this.actor, (p) => p !== this.high && !this.passed.has(p) && this.limit(p) > this.price);
    if (next !== undefined) {
      this.phase = 'auction';
      this.actor = next;
    } else {
      this.phase = 'award';
      this.actor = this.high;
      this.credits[this.high]! -= this.price;
      this.prices.set(this.current.id, this.price);
      this.announce(this.names[this.high] + ' prende ' + this.current.name + ' per ' + this.price);
    }
  }

  protected choices(seat: number): Move[] {
    if (this.phase === 'award') return free(this.teams[seat]!).map((i) => move('put', 0, i));
    return [move('pass'), ...Array.from({ length: this.limit(seat) - this.price }, (_, i) => move('bid', this.price + i + 1))];
  }

  protected perform(m: Move, p: number): void {
    if (m.t === 'put') {
      this.teams[p]![m.b] = this.current;
      if (++this.lot === this.lots.length) this.league();
      else this.open();
      return;
    }
    if (m.t === 'pass') this.passed.add(p);
    else {
      this.high = p;
      this.price = m.a;
    }
    this.nextBid();
  }

  private league(): void {
    // All fixtures are scored once. The result book lets the table replay *any* of them on demand.
    for (const a of this.seats) for (const b of this.seats.slice(a + 1)) {
      const teams: [Team, Team] = [this.teams[a]!, this.teams[b]!];
      const names: [string, string] = [this.names[a]!, this.names[b]!];
      const scores: [number, number] = [0, 0];
      const bouts: Bout[] = [];
      for (const i of slots) {
        const round = resolveRound(teams, i, 'standard');
        if (round.winner !== null) scores[round.winner]++;
        bouts.push({ round, names, scores: [...scores] });
      }
      let winner: number;
      if (scores[0] === scores[1]) {
        const sd = captainDuel(teams, this.rng);
        winner = sd.round.winner === 0 ? a : b;
        bouts.push({ ...sd, names, scores: [...scores], sudden: true });
      } else winner = scores[0] > scores[1] ? a : b;
      this.fixtures.push({ seats: [a, b], scores, winner, bouts });
    }
    this.schedule();
    const best = Math.max(...this.leaders.map((p) => this.differential[p]!));
    const winners = this.leaders.filter((p) => this.differential[p] === best);
    this.finish(winners.length === 1 ? 'Campione · ' + this.names[winners[0]!] : 'Titolo condiviso',
      (this.fixtures.length === 1 ? 'Un incontro' : this.fixtures.length + ' incontri') + ' · 3 punti per vittoria, poi differenza categorie', winners);
  }

  /** Rotate all but the first seat. A dummy seat gives each odd-sized league one bye per player.
   * Results were resolved in canonical seat order, so presentation never affects a tie-break. */
  private schedule(): void {
    const ring = [...this.seats];
    if (ring.length % 2) ring.push(-1);
    for (let i = 0; i < ring.length - 1; i++) {
      const games: Fixture[] = [];
      let bye: number | null = null;
      for (let j = 0; j < ring.length / 2; j++) {
        const x = ring[j]!, y = ring[ring.length - j - 1]!;
        const a = Math.min(x, y), b = Math.max(x, y);
        if (a < 0) { bye = b; continue; }
        const f = this.fixtures.find(({ seats }) => seats[0] === a && seats[1] === b)!;
        games.push(f);
        this.differential[a]! += f.scores[0] - f.scores[1];
        this.differential[b]! += f.scores[1] - f.scores[0];
        this.scores[f.winner]! += 3;
      }
      this.days.push({ games, bye, scores: [...this.scores], differential: [...this.differential] });
      ring.splice(1, 0, ring.pop()!);
    }
  }
}
