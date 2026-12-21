import { CATEGORIES } from '../config/categories';
import type { CharacterEntry } from '../data/roster';
import { buildDeck, mulberry32, randomSeed, DRAFT_PICKS, type MatchDeck, type Rng } from './pool';
import {
  MODIFIERS,
  buildSummary,
  resolveRound,
  resolveSuddenDeath,
  rollModifier,
  teamSynergy,
  maxPoints,
} from './rules';
import type { TeamSynergy } from './synergy';
import type {
  GameEvent,
  MatchMode,
  MatchSummary,
  ModifierId,
  Phase,
  PlayerId,
  PlayerState,
  RoundResult,
  SuddenDeathResult,
  Team,
} from './types';

export interface MatchOptions {
  mode: MatchMode;
  names?: [string, string];
  seed?: number;
  modifier?: ModifierId;
  /**
   * Who draws first (rematch: the winner draws first). The other player has the last pick of the draft,
   * so in FINAL_SWAP the first drafter has the last word.
   */
  first?: PlayerId;
}

type Listener = (e: GameEvent) => void;

/** Legal transitions of the match state machine. */
const NEXT: Record<Phase, Phase[]> = {
  TITLE: ['MODIFIER'],
  MODIFIER: ['DRAFT_DRAW', 'TITLE'],
  DRAFT_DRAW: ['DRAFT_REVEAL', 'TITLE'],
  DRAFT_REVEAL: ['DRAFT_PLACE', 'TITLE'],
  DRAFT_PLACE: ['DRAFT_REVEAL', 'DRAFT_DRAW', 'FINAL_SWAP', 'TITLE'],
  FINAL_SWAP: ['SHOWDOWN', 'TITLE'],
  SHOWDOWN: ['SUDDEN_DEATH', 'VICTORY', 'TITLE'],
  SUDDEN_DEATH: ['VICTORY', 'TITLE'],
  VICTORY: ['MODIFIER', 'TITLE'],
};

const emptyTeam = (): Team => [null, null, null, null, null, null, null];

export const DEFAULT_NAMES: Record<MatchMode, [string, string]> = {
  pvp: ['P1', 'P2'],
  cpu: ['P1', 'CPU'],
  demo: ['CPU·A', 'CPU·B'],
  online: ['P1', 'P2'],
};

/**
 * Pure, render-agnostic match state machine:
 * TITLE → MODIFIER → (DRAFT_DRAW → DRAFT_REVEAL → DRAFT_PLACE [↺ reroll]) ×14
 *       → FINAL_SWAP → SHOWDOWN (7 rounds) → [SUDDEN_DEATH] → VICTORY.
 * Commands validate the phase and throw on illegal moves; every change is emitted as a typed event.
 */
export class GameState {
  phase: Phase = 'TITLE';
  mode: MatchMode = 'pvp';
  modifier: ModifierId = 'standard';
  seed = 0;
  deck: MatchDeck | null = null;
  players: [PlayerState, PlayerState];
  /** Draws placed so far (0…14). */
  drawIndex = 0;
  /** Character currently on the pedestal. */
  current: CharacterEntry | null = null;
  /** Characters thrown away with a reroll (gallery of shame). */
  readonly discarded: CharacterEntry[] = [];
  first: PlayerId = 0;
  swapTurn: PlayerId = 0;
  rounds: RoundResult[] = [];
  suddenDeath: SuddenDeathResult | null = null;
  summary: MatchSummary | null = null;
  private spareIndex = 0;
  private rng: Rng = mulberry32(1);
  private readonly listeners = new Set<Listener>();

  constructor() {
    this.players = [this.makePlayer(0, 'P1', false), this.makePlayer(1, 'P2', false)];
  }

  private makePlayer(id: PlayerId, name: string, isCpu: boolean): PlayerState {
    return { id, name, isCpu, team: emptyTeam(), rerolls: 1, swapDone: false, swapped: null, score: 0 };
  }

  /* ── events ─────────────────────────────────────────────────── */
  on(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(e: GameEvent): void {
    for (const l of this.listeners) l(e);
  }

  private go(phase: Phase): void {
    if (phase === this.phase) return;
    if (!NEXT[this.phase].includes(phase)) throw new Error(`GameState: illegal transition ${this.phase} → ${phase}`);
    const prev = this.phase;
    this.phase = phase;
    this.emit({ type: 'phase', phase, prev });
  }

  private assertPhase(...phases: Phase[]): void {
    if (!phases.includes(this.phase)) throw new Error(`GameState: expected ${phases.join('|')}, got ${this.phase}`);
  }

  /* ── queries ────────────────────────────────────────────────── */
  /** Player whose draft turn it is (draw `drawIndex`). */
  get turn(): PlayerId {
    return ((this.first + this.drawIndex) % 2) as PlayerId;
  }

  get draftDone(): boolean {
    return this.drawIndex >= DRAFT_PICKS;
  }

  get maxPoints(): number {
    return maxPoints(this.modifier);
  }

  player(id: PlayerId): PlayerState {
    return this.players[id];
  }

  opponent(id: PlayerId): PlayerState {
    return this.players[id === 0 ? 1 : 0];
  }

  teams(): [Team, Team] {
    return [this.players[0].team, this.players[1].team];
  }

  synergy(id: PlayerId): TeamSynergy {
    return teamSynergy(this.players[id].team, this.modifier);
  }

  freeSlots(id: PlayerId): number[] {
    return this.players[id].team.flatMap((c, i) => (c ? [] : [i]));
  }

  canReroll(id: PlayerId = this.turn): boolean {
    return (
      this.phase === 'DRAFT_PLACE' &&
      id === this.turn &&
      this.players[id].rerolls > 0 &&
      !!this.deck &&
      this.spareIndex < this.deck.spares.length
    );
  }

  /** Stream one spare at a time. When budgeting the cache, include every reachable reroll. */
  upcoming(count = 3, includeAllRerolls = false): CharacterEntry[] {
    if (!this.deck) return [];
    const out = this.deck.main.slice(this.drawIndex + 1, this.drawIndex + 1 + count);
    const rerolls = this.players[0].rerolls + this.players[1].rerolls;
    if (!this.draftDone && rerolls) {
      const end = this.spareIndex + (includeAllRerolls ? rerolls : 1);
      out.push(...this.deck.spares.slice(this.spareIndex, end));
    }
    return out;
  }

  /* ── commands ───────────────────────────────────────────────── */
  newMatch(o: MatchOptions): void { this.start(o, true); }

  /** The rules own their supply and random stream. Both kinds of match
   * initialise the same public players, clocks, phase and instruments. */
  newTable(mode: 'online' | 'pvp', seed: number, names: [string, string]): void {
    this.start({ mode, seed, names, modifier: 'standard' }, false);
  }

  private start(o: MatchOptions, deal: boolean): void {
    if (this.phase !== 'TITLE' && this.phase !== 'VICTORY') this.go('TITLE');
    this.mode = o.mode;
    this.seed = o.seed ?? randomSeed();
    this.rng = mulberry32(this.seed ^ 0x9e3779b9);
    this.deck = deal ? buildDeck(this.seed) : null;
    this.modifier = o.modifier ?? rollModifier(this.rng);
    const names = o.names ?? DEFAULT_NAMES[o.mode];
    this.players = [
      this.makePlayer(0, names[0], o.mode === 'demo'),
      this.makePlayer(1, names[1], o.mode === 'cpu' || o.mode === 'demo'),
    ];
    this.first = o.first ?? 0;
    this.drawIndex = 0;
    this.spareIndex = 0;
    this.current = null;
    this.discarded.length = 0;
    this.rounds = [];
    this.suddenDeath = null;
    this.summary = null;
    this.swapTurn = this.first;
    this.go('MODIFIER');
  }

  /**
   * Mirror just the two public rails of a table with its own turn order. The rules
   * keep their private hands, next draw and relay cursor. Never synthesise a deal
   * or a classic command to drive the instruments.
   */
  tableView(next: {
    phase: Phase; turn: PlayerId; index: number; current: CharacterEntry | null;
    sides: { name: string; team?: Team; score?: number; rerolls?: number; swaps?: number }[];
  }): void {
    this.deck = null;
    this.drawIndex = next.index;
    this.first = ((next.turn + next.index) % 2) as PlayerId;
    this.swapTurn = next.turn;
    this.current = next.current;
    for (const p of this.players) {
      const rail = next.sides[p.id]!;
      p.name = rail.name;
      p.team = rail.team?.length === 7 ? rail.team.slice() : emptyTeam();
      p.score = rail.score ?? 0;
      p.rerolls = rail.rerolls ?? 0;
      p.swapDone = !rail.swaps;
    }
    const prev = this.phase;
    this.phase = next.phase;
    if (this.phase !== prev) this.emit({ type: 'phase', phase: this.phase, prev });
  }

  /** A seven-category result can use the same winner camera and prize sheet
   * even when a wager, a market premium or a teammate decided a round. */
  tableResult(s: MatchSummary): void {
    this.summary = s;
    this.rounds = s.rounds;
    this.suddenDeath = s.suddenDeath;
    for (const p of this.players) p.score = s.scores[p.id];
    const prev = this.phase;
    this.phase = 'VICTORY';
    if (prev !== this.phase) this.emit({ type:'phase', phase:this.phase, prev });
  }

  /** Abort to the title screen from anywhere. */
  quit(): void {
    if (this.phase === 'TITLE') return;
    this.current = null;
    this.go('TITLE');
  }

  beginDraft(): void {
    this.assertPhase('MODIFIER');
    this.go('DRAFT_DRAW');
  }

  /** Pull the next character onto the pedestal. */
  draw(): CharacterEntry {
    this.assertPhase('DRAFT_DRAW');
    const c = this.deck!.main[this.drawIndex]!;
    this.current = c;
    this.go('DRAFT_REVEAL');
    this.emit({ type: 'draw', player: this.turn, character: c, viaReroll: false });
    return c;
  }

  /** The entrance animation is over: the active player may place (or reroll). */
  revealDone(): void {
    this.assertPhase('DRAFT_REVEAL');
    this.go('DRAFT_PLACE');
  }

  /** Discard the current draw and pull a spare (once per player). Returns the new character. */
  reroll(): CharacterEntry {
    const id = this.turn;
    if (!this.canReroll(id)) throw new Error('GameState: reroll not allowed');
    const discarded = this.current!;
    this.discarded.push(discarded);
    this.players[id].rerolls -= 1;
    const next = this.deck!.spares[this.spareIndex++]!;
    this.current = next;
    this.emit({ type: 'rerolled', player: id, discarded });
    this.go('DRAFT_REVEAL');
    this.emit({ type: 'draw', player: id, character: next, viaReroll: true });
    return next;
  }

  place(slot: number): void {
    this.assertPhase('DRAFT_PLACE');
    const id = this.turn;
    const p = this.players[id];
    if (slot < 0 || slot > 6 || p.team[slot]) throw new Error(`GameState: slot ${slot} not available`);
    const c = this.current!;
    p.team[slot] = c;
    this.current = null;
    this.drawIndex += 1;
    this.emit({ type: 'placed', player: id, slot, character: c });
    if (this.draftDone) {
      this.swapTurn = (this.lastSwapper === 0 ? 1 : 0) as PlayerId;
      this.go('FINAL_SWAP');
    } else {
      this.go('DRAFT_DRAW');
    }
  }

  swap(id: PlayerId, a: number, b: number): void {
    this.assertPhase('FINAL_SWAP');
    if (id !== this.swapTurn) throw new Error('GameState: not your swap window');
    const p = this.players[id];
    if (p.swapDone || a === b || a < 0 || b < 0 || a > 6 || b > 6) throw new Error('GameState: illegal swap');
    [p.team[a], p.team[b]] = [p.team[b]!, p.team[a]!];
    p.swapDone = true;
    p.swapped = [a, b];
    this.emit({ type: 'swapped', player: id, a, b });
    this.advanceSwap();
  }

  passSwap(id: PlayerId): void {
    this.assertPhase('FINAL_SWAP');
    if (id !== this.swapTurn) throw new Error('GameState: not your swap window');
    this.players[id].swapDone = true;
    this.emit({ type: 'swapPassed', player: id });
    this.advanceSwap();
  }

  /**
   * Who swaps LAST in FINAL_SWAP (the "last word"): the player who drew FIRST, since the other one had the last
   * pick of the draft. Stats are sealed until the showdown, so the order must not hint at whose team is stronger.
   */
  get lastSwapper(): PlayerId {
    return this.first;
  }

  private advanceSwap(): void {
    const other = (this.swapTurn === 0 ? 1 : 0) as PlayerId;
    if (!this.players[other].swapDone) this.swapTurn = other;
    else this.go('SHOWDOWN');
  }

  get showdownDone(): boolean {
    return this.rounds.length >= CATEGORIES.length;
  }

  /** Resolve the next category duel and update the score. */
  nextRound(): RoundResult {
    this.assertPhase('SHOWDOWN');
    if (this.showdownDone) throw new Error('GameState: showdown already complete');
    const r = resolveRound(this.teams(), this.rounds.length, this.modifier);
    this.rounds.push(r);
    if (r.winner !== null) this.players[r.winner].score += r.points;
    this.emit({ type: 'round', result: r });
    return r;
  }

  /** After the 7th round: tie → SUDDEN_DEATH, otherwise VICTORY. Returns the new phase. */
  finishShowdown(): Phase {
    this.assertPhase('SHOWDOWN');
    if (!this.showdownDone) throw new Error('GameState: showdown not complete');
    if (this.players[0].score === this.players[1].score) {
      this.go('SUDDEN_DEATH');
    } else {
      this.declareVictory();
    }
    return this.phase;
  }

  resolveSuddenDeath(): SuddenDeathResult {
    this.assertPhase('SUDDEN_DEATH');
    const r = resolveSuddenDeath(this.teams(), this.modifier, this.rng);
    this.suddenDeath = r;
    this.emit({ type: 'suddenDeath', result: r });
    this.declareVictory();
    return r;
  }

  private declareVictory(): void {
    this.summary = buildSummary(this.rounds, [this.players[0].score, this.players[1].score], this.suddenDeath);
    this.go('VICTORY');
    this.emit({ type: 'victory', summary: this.summary });
  }

  get modifierDef() {
    return MODIFIERS[this.modifier];
  }
}
