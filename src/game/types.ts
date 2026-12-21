import type { CharacterEntry } from '../data/roster';
import type { StatKey } from '../config/categories';
import type { PlayerId } from '../engine/layout';

export type { PlayerId };

/**
 * pvp = 2 players on one screen · cpu = P1 vs CPU · demo = CPU vs CPU (attract / autoplay)
 * · online = 2 players on 2 machines (lockstep over the relay, see src/game/lockstep.ts).
 */
export type MatchMode = 'pvp' | 'cpu' | 'demo' | 'online';

export type Phase =
  | 'TITLE'
  | 'MODIFIER'
  | 'DRAFT_DRAW'
  | 'DRAFT_REVEAL'
  | 'DRAFT_PLACE'
  | 'FINAL_SWAP'
  | 'SHOWDOWN'
  | 'SUDDEN_DEATH'
  | 'VICTORY';

/** 7 slots, index = category index (0 PWR … 6 CAP). */
export type Team = (CharacterEntry | null)[];

export interface PlayerState {
  readonly id: PlayerId;
  name: string;
  isCpu: boolean;
  team: Team;
  /** Rerolls left (1 per match). */
  rerolls: number;
  /** Final-swap window resolved (swapped or passed). */
  swapDone: boolean;
  /** The slots swapped in the final window, if any. */
  swapped: [number, number] | null;
  score: number;
}

export type ModifierId = 'standard' | 'overdrive' | 'cult-chaos' | 'double-synergy';

export interface ModifierDef {
  id: ModifierId;
  label: string;
  short: string;
  blurb: string;
  /** Relative draw weight. */
  weight: number;
  color: string;
}

/** One side of a category duel, with a transparent breakdown. */
export interface StatLine {
  key: StatKey;
  base: number;
  synergy: number;
  captain: number;
  modifier: number;
  total: number;
}

/** A table may count hands or challenges independently of the seven categories. */
export interface RoundCaption {
  step: number;
  caption: string;
}

export interface RoundResult {
  index: number;
  key: StatKey;
  characters: [CharacterEntry, CharacterEntry];
  lines: [StatLine, StatLine];
  /** null = PARI (no point). */
  winner: PlayerId | null;
  /** Points awarded to the winner (Overdrive Finale: 2 on the last round). */
  points: number;
  margin: number;
}

export interface SuddenDeathResult {
  characters: [CharacterEntry, CharacterEntry];
  scores: [number, number];
  winner: PlayerId;
  /** Decided by the archive coin (perfect tie). */
  coin: boolean;
}

export interface Accolade {
  player: PlayerId;
  slot: number;
  character: CharacterEntry;
  label: string;
  detail: string;
}

export interface MatchSummary {
  winner: PlayerId;
  scores: [number, number];
  rounds: RoundResult[];
  suddenDeath: SuddenDeathResult | null;
  mvp: Accolade | null;
  clutch: Accolade | null;
}

export type GameEvent =
  | { type: 'phase'; phase: Phase; prev: Phase }
  | { type: 'draw'; player: PlayerId; character: CharacterEntry; viaReroll: boolean }
  | { type: 'placed'; player: PlayerId; slot: number; character: CharacterEntry }
  | { type: 'rerolled'; player: PlayerId; discarded: CharacterEntry }
  | { type: 'swapped'; player: PlayerId; a: number; b: number }
  | { type: 'swapPassed'; player: PlayerId }
  | { type: 'round'; result: RoundResult }
  | { type: 'suddenDeath'; result: SuddenDeathResult }
  | { type: 'victory'; summary: MatchSummary };

export type PlacementDecision = { kind: 'place'; slot: number } | { kind: 'reroll' };
export type SwapDecision = { kind: 'swap'; a: number; b: number } | { kind: 'pass' };
