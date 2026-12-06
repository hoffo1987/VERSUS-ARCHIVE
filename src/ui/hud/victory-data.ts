import { PLAYER_NAMES, type PlayerId } from '../../engine/layout';
import type { GameState } from '../../game/GameState';
import type { Accolade, MatchSummary, RoundResult } from '../../game/types';
import { CATEGORY_WORDS, type Award, type DecidedBy, type RematchInfo, type RoundCell, type VictoryInfo } from './types';

/**
 * Pure adapters for the victory board (docs/UI-DESIGN.md §1 «Vittoria», §8.3 `victory` / `rematchState`, §10):
 * game data in, display data out. No DOM, no state.
 * - Awards are rebuilt from the round index (`accolade.slot` → `gs.rounds[slot]`) with the category WORD
 *   («+27 in Intelligenza»): `Accolade.detail` from rules.ts carries the codes (PWR…CAP) and is never shown.
 * - The rematch line texts are exact (online-e2e reads them): «Beta vuole la rivincita» / «In attesa di Beta…» /
 *   «Beta ha lasciato la stanza».
 */

/** A victory strip cell: the shared `RoundCell` plus the points the round was worth (2 = OVERDRIVE FINALE). */
export interface VictoryCell extends RoundCell {
  points?: number;
}

/** Victory board data: the shared `VictoryInfo`, with point-aware cells and the sudden-death scores. */
export interface VictoryView extends VictoryInfo {
  rounds: readonly VictoryCell[];
  /** captains' scores [P1, P2] when the match went to sudden death (shown as «103,5–99,0») */
  sudden?: readonly [number, number] | null;
  /** both players' display names [P1, P2] (screen-reader words of the strip and the awards) */
  names?: readonly [string, string];
}

/** Online rematch votes, as the director reports them (`HUDController.rematchState`). */
export interface RematchVotes {
  /** this screen asked for the rematch */
  mine: boolean;
  /** the opponent asked */
  theirs: boolean;
  /** the opponent left the room (no rematch possible) */
  left: boolean;
  /** the opponent's display name */
  name: string;
}

/** Category word as shown in the HUD, uppercase («INTELLIGENZA»). */
export function categoryWord(index: number): string {
  return CATEGORY_WORDS[index] ?? `CATEGORIA ${index + 1}`;
}

/** Category word in sentence case, for running text («Intelligenza»). */
export function categorySentence(index: number): string {
  const w = categoryWord(index);
  return w.charAt(0) + w.slice(1).toLocaleLowerCase('it-IT');
}

/** A decimal score with the Italian comma, one decimal («103,5»). */
export function decimal(v: number): string {
  return v.toFixed(1).replace('.', ',');
}

/** Signed integer for a margin or a bonus («+27», «−3» with a real minus sign). */
export function signed(n: number): string {
  return n < 0 ? `−${Math.abs(n)}` : `+${n}`;
}

const SIDES: readonly PlayerId[] = [0, 1];

function displayName(gs: GameState | null, p: PlayerId): string {
  const n = gs?.player(p).name?.trim();
  return n ? n : PLAYER_NAMES[p];
}

function roundAt(s: MatchSummary, gs: GameState | null, slot: number): RoundResult | undefined {
  return gs?.rounds.find((r) => r.index === slot) ?? s.rounds.find((r) => r.index === slot);
}

function award(title: string, a: Accolade | null, s: MatchSummary, gs: GameState | null): Award | null {
  if (!a) return null;
  const r = roundAt(s, gs, a.slot);
  const word = categorySentence(a.slot);
  return {
    title,
    name: a.character.name,
    side: a.player,
    line: r ? `${signed(r.margin)} in ${word}` : `in ${word}`,
  };
}

/** `MatchSummary` + `GameState` → what the victory board shows. */
export function victoryInfo(s: MatchSummary, gs: GameState | null): VictoryView {
  const decided: DecidedBy = s.suddenDeath ? (s.suddenDeath.coin ? 'coin' : 'sudden') : 'points';
  const rounds: VictoryCell[] = [];
  for (let i = 0; i < CATEGORY_WORDS.length; i++) {
    const r = s.rounds.find((x) => x.index === i);
    rounds.push(
      r
        ? { word: categoryWord(i), winner: r.winner, totals: [r.lines[0].total, r.lines[1].total], points: r.points }
        : { word: categoryWord(i) },
    );
  }
  const awards = [award('MVP', s.mvp, s, gs), award('CLUTCH', s.clutch, s, gs)].filter((a): a is Award => a !== null);
  return {
    winner: s.winner,
    name: displayName(gs, s.winner),
    score: [s.scores[0], s.scores[1]],
    decided,
    rounds,
    awards,
    sudden: s.suddenDeath ? [s.suddenDeath.scores[0], s.suddenDeath.scores[1]] : null,
    names: [displayName(gs, 0), displayName(gs, 1)],
  };
}

/** The players' display names [P1, P2] (fallback «P1» / «P2»). */
export function playerNames(gs: GameState | null): [string, string] {
  return [displayName(gs, 0), displayName(gs, 1)];
}

/** Rematch votes → button label, enabled state and the `[data-rematch-line]` sentence (exact texts). */
export function rematchInfo(st: RematchVotes): RematchInfo {
  const name = st.name.trim() || 'l\'avversario';
  const label = st.left ? 'Rivincita' : st.mine ? 'Rivincita · in attesa…' : st.theirs ? 'Accetta la rivincita' : 'Rivincita';
  const line = st.left
    ? `${name} ha lasciato la stanza`
    : st.theirs && !st.mine
      ? `${name} vuole la rivincita`
      : st.mine && !st.theirs
        ? `In attesa di ${name}…`
        : null;
  return { label, enabled: !(st.mine || st.left), line };
}

/** How the match was decided, as the foot writes it. */
export function decidedText(v: Pick<VictoryView, 'decided' | 'sudden'>): string {
  switch (v.decided) {
    case 'coin':
      return 'Decisa dalla moneta d\'archivio';
    case 'sudden':
      return v.sudden ? `Decisa in sudden death · ${decimal(v.sudden[0])}–${decimal(v.sudden[1])}` : 'Decisa in sudden death';
    default:
      return 'Decisa ai punti';
  }
}

/** Polite announcement of the result (§10): «Vince P2, 4 a 3, ai punti. MVP Scarlet Witch.» */
export function victoryAnnouncement(v: VictoryInfo): string {
  const w = v.winner;
  const l: PlayerId = w === 0 ? 1 : 0;
  const how = v.decided === 'coin' ? 'dalla moneta d\'archivio' : v.decided === 'sudden' ? 'in sudden death' : 'ai punti';
  const mvp = v.awards.find((a) => a.title === 'MVP');
  return `Vince ${v.name}, ${v.score[w]} a ${v.score[l]}, ${how}.${mvp ? ` MVP ${mvp.name}.` : ''}`;
}

/**
 * Polite announcement of a round (§10): «Round 2, Velocità. Zagreus 97, Makima 77. Punto a P1. 1 a 0.»
 * `score` is the match score [P1, P2] after this round.
 */
export function roundAnnouncement(r: RoundResult, names: readonly [string, string], score: readonly [number, number]): string {
  const totals = SIDES.map((p) => `${r.characters[p].name} ${r.lines[p].total}`).join(', ');
  const point =
    r.winner === null ? 'Pari' : r.points > 1 ? `${r.points} punti a ${names[r.winner]}` : `Punto a ${names[r.winner]}`;
  return `Round ${r.index + 1}, ${categorySentence(r.index)}. ${totals}. ${point}. ${score[0]} a ${score[1]}.`;
}
