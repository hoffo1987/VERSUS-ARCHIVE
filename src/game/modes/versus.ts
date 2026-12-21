import { CATEGORIES } from '../../config/categories';
import { buildDeck, shuffle } from '../pool';
import type { PlayerId, Team } from '../types';
import {
  Match, captainDuel, deal, duel, free, lineFor, move, ordered, other, putMoves, sample, side, slots, swap, swapMoves,
  type Card, type Move, type Phase, type TableOptions,
} from './match';

const wordKey = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const forbidden = new Set([...CATEGORIES.flatMap((c) => [c.code, c.label]), 'hax', 'abilità', 'forza', 'capitano'].map(wordKey));

/** One shared seven-duel finale. The draft determines who owns each slab, not who clicked it. */
export class Versus extends Match {
  readonly kind = 'versus';
  phase: Phase;
  readonly pool: Card[];
  readonly spares: Card[];
  readonly heat = new Map<string, number>();
  readonly rerolls: number[];
  readonly swaps: number[];
  readonly canRaise: boolean[];
  readonly canReturn: boolean[];
  readonly opener: PlayerId;
  private askOrder: PlayerId[] = [];
  private swapOrder: PlayerId[] = [];
  /** Public count of placed slabs (box opens two at once). */
  placed = 0;
  index = 0;
  offered = -1;
  tag = '';
  clue = '';
  chosen = -1;
  revealed: Card | null = null;
  raiser: PlayerId | null = null;

  constructor(options: TableOptions, names: string[], seed: number) {
    super(options, names, seed, options.format === 'pairs' ? ['Squadra rossa', 'Squadra blu'] : names);
    const f = options.format;
    this.opener = this.rng() < 0.5 ? 0 : 1;
    this.actor = this.opener;
    this.canRaise = [options.allIn, options.allIn];
    this.canReturn = [options.comeback, options.comeback];
    this.swaps = f === 'gift' ? [2, 2] : f === 'box' ? [0, 0] : [1, 1];
    this.rerolls = f === 'allin' || f === 'comeback' ? [1, 1] : [0, 0];
    const deck = buildDeck(seed, ordered);
    this.spares = deck.spares;
    if (f === 'market') {
      this.pool = shuffle(deal(this.rng, 1, [5, 5, 4, 2])[0]!, this.rng);
      this.phase = 'market';
    } else if (f === 'pairs') {
      // Both recruiting pairs see the same grade mix, but never the same character.
      const [a, b] = deal(this.rng, 2, [4, 5, 3, 2]);
      this.pool = slots.flatMap((i) => [...a!.slice(i * 2, i * 2 + 2), ...b!.slice(i * 2, i * 2 + 2)]);
      this.phase = 'recruit';
    } else {
      this.pool = f === 'box' ? shuffle(deck.main, this.rng) : deck.main;
      this.phase = f === 'box' ? 'offer' : f === 'gift' ? 'give' : 'draw';
      if (f === 'box') this.beginOffer();
    }
  }

  get pair(): boolean { return this.options.format === 'pairs'; }
  get active(): PlayerId { return side(this.actor); }
  get recipient(): PlayerId { return this.phase === 'give' ? other(this.active) : this.active; }
  override get secret(): boolean { return this.options.silent && this.phase === 'recruit'; }
  get optionsOnTable(): Card[] {
    if (this.phase === 'partner') return [this.pool[this.chosen]!];
    return this.pool.slice(0, this.phase === 'market' ? 3 : this.phase === 'recruit' ? 2 : 1);
  }

  private person(p: PlayerId, turn: number): number {
    return this.pair ? p + (turn % 2) * 2 : p;
  }

  clueError(c: Card, value: string): string {
    if (!/^[\p{L}\p{M}][\p{L}\p{M}'’\-]{0,27}$/u.test(value.trim())) return 'Scrivi una sola parola, senza spazi né numeri.';
    const key = wordKey(value);
    const names = [c.name, c.series, c.short ?? ''];
    if (forbidden.has(key) || names.some((n) => wordKey(n) === key || n.split(/[^\p{L}\p{N}]/u).some((w) => wordKey(w) === key))) {
      return 'Non puoi usare il nome, la serie o una categoria. Prova un altro indizio.';
    }
    return '';
  }

  protected override acceptsText(m: Move): boolean {
    return m.t === 'hint' ? !this.clueError(this.pool[m.a]!, m.text ?? '') : m.text === undefined;
  }

  protected choices(): Move[] {
    switch (this.phase) {
      case 'offer': return free(this.teams[0]!).map((i) => move('offer', i));
      case 'take': return [move('take', 0), move('take', 1)];
      case 'recruit': return [0, 1].map((i) => move(this.options.silent ? 'hint' : 'recruit', i));
      case 'draw':
      case 'market':
      case 'give':
      case 'partner': {
        const choices = putMoves(this.teams[this.recipient]!, this.phase === 'market' ? 3 : 1);
        if (this.rerolls[this.active] && this.spares.length) choices.push(move('reroll'));
        return choices;
      }
      case 'swap': return [...swapMoves(this.teams[this.active]!), move('pass')];
      case 'raise': return [move('raise'), move('pass')];
      case 'call': return [move('call'), move('fold')];
      case 'return': return [...slots.filter((i) => i >= this.index).map((i) => move('return', i)), move('pass')];
      default: return [];
    }
  }

  protected perform(m: Move): void {
    this.revealed = null;
    const p = this.active;
    switch (m.t) {
      case 'offer':
        this.offered = m.a;
        this.actor = other(p);
        this.phase = 'take';
        return;
      case 'take': {
        const pair = this.pool.splice(0, 2);
        this.revealed = pair[1]!;
        this.teams[p]![this.offered] = pair[m.a]!;
        this.teams[other(p)]![this.offered] = pair[1 - m.a]!;
        this.announce('Il pacco nascondeva ' + pair[1]!.name + ' · ' + CATEGORIES[this.offered]!.code);
        this.placed += 2;
        if (this.placed < 14) this.beginOffer();
        else this.beginSwaps();
        return;
      }
      case 'recruit':
      case 'hint':
        this.chosen = m.a;
        this.clue = m.text ?? '';
        this.phase = 'partner';
        this.actor = (this.actor + 2) % 4;
        return;
      case 'reroll':
        this.rerolls[p] -= 1;
        this.announce(this.names[this.actor] + ' scarta ' + this.pool[0]!.name);
        this.pool[0] = this.spares.shift()!;
        return;
      case 'put': {
        const c = this.optionsOnTable[m.a]!;
        if (this.pair || this.phase === 'market') this.revealed = c;
        const team = this.recipient;
        this.teams[team]![m.b] = c;
        if (this.phase === 'market') {
          this.pool.slice(0, 3).filter((o) => o !== c).forEach((o) => this.heat.set(o.id, Math.min(12, (this.heat.get(o.id) ?? 0) + 3)));
        }
        this.announce(c.name + ' · ' + CATEGORIES[m.b]!.code + ' per ' + this.labels[team]);
        this.pool.splice(m.a, this.pair ? 2 : 1);
        this.placed++;
        this.clue = '';
        if (this.placed === 14) this.beginSwaps();
        else {
          this.actor = this.person(side(this.placed + this.opener), Math.floor(this.placed / 2));
          if (this.pair) this.phase = 'recruit';
        }
        return;
      }
      case 'swap':
      case 'pass':
        if (this.phase === 'swap') {
          if (m.t === 'swap') {
            swap(this.teams[p]!, m.a, m.b);
            this.announce(this.labels[p] + ' · ' + CATEGORIES[m.a]!.code + ' ⇄ ' + CATEGORIES[m.b]!.code);
          }
          this.swaps[p] -= 1;
          this.nextSwap();
        } else if (this.phase === 'raise') {
          this.askOrder.shift();
          if (this.askOrder.length) this.actor = this.person(this.askOrder[0]!, this.index);
          else this.resolve();
        } else this.advance();
        return;
      case 'raise':
        this.raiser = p;
        this.canRaise[p] = false;
        this.phase = 'call';
        this.actor = this.person(other(p), this.index);
        return;
      case 'call':
      case 'fold':
        this.resolve(m.t === 'fold');
        return;
      case 'return': {
        const team = this.teams[p]!;
        const returning = team[this.index - 1]!;
        this.announce(returning.name + ' rientra al posto di ' + team[m.a]!.name);
        // Completed round snapshots stay intact. The original slot no longer grants any link bonus.
        team[this.index - 1] = null;
        team[m.a] = returning;
        this.canReturn[p] = false;
        this.advance();
        return;
      }
    }
  }

  private beginOffer(): void {
    this.phase = 'offer';
    this.actor = side(this.placed / 2 + this.opener);
    this.offered = -1;
    this.tag = sample(this.rng, this.pool[1]!.tags);
  }

  private beginSwaps(): void {
    const first = this.opener;
    const second = other(first);
    this.swapOrder = this.swaps[0] === 2 ? [second, first, first, second] : this.swaps[0] ? [second, first] : [];
    this.nextSwap();
  }

  private nextSwap(): void {
    const p = this.swapOrder.shift();
    if (p === undefined) return this.advance();
    this.phase = 'swap';
    this.actor = this.person(p, 1);
  }

  private advance(): void {
    if (this.index === 7) {
      let winner: PlayerId = this.scores[0]! > this.scores[1]! ? 0 : 1;
      const tie = this.scores[0] === this.scores[1];
      if (tie) {
        const sd = captainDuel(this.teams as [Team, Team], this.rng);
        this.bouts.push({ ...sd, names: this.labels.slice() as [string, string], scores: this.scores.slice() as [number, number], sudden: true });
        winner = sd.round.winner!;
      }
      this.finish('Vince ' + this.labels[winner], this.scores.join(' – ') + (tie ? ' · spareggio dei capitani' : ' · sette categorie'), [winner]);
      return;
    }
    this.raiser = null;
    const first = side(this.index + this.opener);
    this.askOrder = [first, other(first)].filter((p) => this.canRaise[p]);
    if (this.askOrder.length) {
      this.phase = 'raise';
      this.actor = this.person(this.askOrder[0]!, this.index);
    } else this.resolve();
  }

  private resolve(folded = false): void {
    const i = this.index++;
    const [a, b] = this.teams as [Team, Team];
    const line = (team: Team) => lineFor(team, i, this.heat.get(team[i]!.id) ?? 0);
    const r = duel(i, [a[i]!, b[i]!], [line(a), line(b)], this.raiser !== null ? 2 : 1);
    if (folded) {
      r.winner = this.raiser;
      r.points = 1;
    }
    if (r.winner !== null) this.scores[r.winner]! += r.points;
    const note = this.raiser === null ? undefined : 'All In di ' + this.labels[this.raiser] + (folded ? ' · 1 punto' : ' · posta doppia');
    this.bouts.push({
      round: r, scores: this.scores.slice() as [number, number], names: this.labels.slice() as [string, string],
      plate: note ? { step: i + 1, caption: note } : undefined,
      note, forfeit: folded ? 'Ritirata di ' + this.labels[other(this.raiser!)] : undefined,
    });
    if (!folded && r.winner !== null && i < 6 && this.canReturn[other(r.winner)]) {
      this.phase = 'return';
      this.actor = this.person(other(r.winner), i);
    } else this.advance();
  }
}
