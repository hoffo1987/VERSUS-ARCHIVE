import { matchSeed, type GameAction, type Seat } from '../net/protocol';
import { ROSTER } from '../data/roster';
import type { GameState } from './GameState';
import type { PlayerId } from './types';

/*
 * Online lockstep: the match is a pure function of the room seed and the ordered action log.
 *
 * Both clients evaluate every logged action at a *decision point* (DRAFT_PLACE, FINAL_SWAP, VICTORY)
 * with the same rule (`isLegal`) and apply it only if legal, so they stay identical without trusting
 * each other's input. Live play (MatchDirector, with animations) and silent replay (after a reload or a
 * late reconnect) share this module: the director reaches each decision point through its animations,
 * replay through `advanceToDecision`, and both count every consumed action in the same order.
 */

/** Phases where the game waits for a player: the only places an action is ever evaluated. */
export const DECISION_PHASES = ['DRAFT_PLACE', 'FINAL_SWAP', 'VICTORY'] as const;

/** Run the automatic steps (draws, reveals, showdown) up to the next decision phase, without animation. */
export function advanceToDecision(gs: GameState): void {
  for (let guard = 0; guard < 64; guard++) {
    switch (gs.phase) {
      case 'MODIFIER':
        gs.beginDraft();
        break;
      case 'DRAFT_DRAW':
        gs.draw();
        break;
      case 'DRAFT_REVEAL':
        gs.revealDone();
        break;
      case 'SHOWDOWN':
        while (!gs.showdownDone) gs.nextRound();
        gs.finishShowdown();
        break;
      case 'SUDDEN_DEATH':
        gs.resolveSuddenDeath();
        break;
      default:
        return; // DRAFT_PLACE, FINAL_SWAP, VICTORY (or TITLE)
    }
  }
  throw new Error(`lockstep: no decision phase reached (stuck in ${gs.phase})`);
}

/** FNV-1a 32-bit, base36. */
function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Hash of everything that decides the match: two clients with different hashes have desynced. */
export function stateHash(gs: GameState, matchIndex: number): string {
  const team = (p: PlayerId) => {
    const pl = gs.player(p);
    return `${pl.team.map((c) => c?.id ?? '-').join(',')}|${pl.rerolls}|${+pl.swapDone}|${pl.score}`;
  };
  return fnv(`${matchIndex}|${gs.seed}|${gs.modifier}|${gs.phase}|${gs.drawIndex}|${gs.first}|${team(0)}|${team(1)}|${gs.summary?.winner ?? '-'}`);
}

/** Hash of the game content that the lockstep depends on: both players must run the same archive. */
export function contentHash(): string {
  return fnv(ROSTER.map((c) => `${c.id}:${c.rarity}:${Object.values(c.stats).join('.')}:${c.tags.join('.')}`).join('|'));
}

export type SyncKind = 'draft' | 'victory';

/**
 * Lockstep bookkeeping for one room: which match of the room is on the table, the rematch votes,
 * how many logged actions were consumed, and the deterministic sync points.
 */
export class Lockstep {
  matchIndex = 0;
  /** logged actions consumed so far (legal or not): the `n` of sync entries */
  consumed = 0;
  /** rematch requested by seat (both → next match) */
  votes: [boolean, boolean] = [false, false];
  /** called once per (match, kind) with the consumed count and the state hash */
  onSync: (n: number, h: string) => void = () => {};
  private readonly synced = new Set<string>();

  constructor(
    readonly gs: GameState,
    readonly room: { seed: number; names: [string, string] },
  ) {}

  /** First match of the room (seat 0 draws first). */
  begin(): void {
    this.startIndex(0, 0);
  }

  private startIndex(index: number, first: PlayerId): void {
    this.matchIndex = index;
    this.votes = [false, false];
    this.gs.newMatch({ mode: 'online', seed: matchSeed(this.room.seed, index), names: this.room.names, first });
  }

  /** Both seats voted at VICTORY: the next match of the room, the previous winner drawing first. */
  nextMatch(): void {
    this.startIndex(this.matchIndex + 1, this.gs.summary?.winner ?? 0);
  }

  /** Is `a` by `seat` legal right now? The game must be at a decision phase. */
  isLegal(seat: Seat, a: GameAction): boolean {
    const gs = this.gs;
    switch (a.t) {
      case 'place':
        return gs.phase === 'DRAFT_PLACE' && gs.turn === seat && !gs.player(seat).team[a.slot];
      case 'reroll':
        return gs.phase === 'DRAFT_PLACE' && gs.turn === seat && gs.canReroll(seat);
      case 'swap':
        return gs.phase === 'FINAL_SWAP' && gs.swapTurn === seat && !gs.player(seat).swapDone && a.a !== a.b;
      case 'pass':
        return gs.phase === 'FINAL_SWAP' && gs.swapTurn === seat && !gs.player(seat).swapDone;
      case 'rematch':
        return gs.phase === 'VICTORY' && !this.votes[seat];
      case 'withdraw':
        return gs.phase === 'VICTORY' && this.votes[seat];
    }
  }

  /** Live play: count one logged action at the current decision point and say whether it applies. */
  check(seat: Seat, a: GameAction): boolean {
    this.consumed++;
    return this.isLegal(seat, a);
  }

  /** Record a rematch vote; true when both seats have voted and the next match has started. */
  vote(seat: Seat, yes = true): boolean {
    this.votes[seat] = yes;
    if (!this.votes[0] || !this.votes[1]) return false;
    this.nextMatch();
    return true;
  }

  /** Silent replay of one logged action (reload / late join): advance, check, apply. */
  replay(seat: Seat, a: GameAction): boolean {
    this.advance();
    if (!this.check(seat, a)) return false;
    const gs = this.gs;
    switch (a.t) {
      case 'place':
        gs.place(a.slot);
        if (gs.phase === 'FINAL_SWAP') this.syncPoint('draft');
        break;
      case 'reroll':
        gs.reroll();
        break;
      case 'swap':
        gs.swap(seat, a.a, a.b);
        break;
      case 'pass':
        gs.passSwap(seat);
        break;
      case 'rematch':
      case 'withdraw':
        this.vote(seat, a.t === 'rematch');
        break;
    }
    return true;
  }

  private advance(): void {
    advanceToDecision(this.gs);
    if (this.gs.phase === 'VICTORY') this.syncPoint('victory');
  }

  /**
   * Report the state at a deterministic point of the match (draft complete, match decided). Each point is
   * reported once per match, so live play and a replay of the same log report identical (n, hash) pairs.
   */
  syncPoint(kind: SyncKind): void {
    const key = `${this.matchIndex}:${kind}`;
    if (this.synced.has(key)) return;
    this.synced.add(key);
    this.onSync(this.consumed, stateHash(this.gs, this.matchIndex));
  }
}
