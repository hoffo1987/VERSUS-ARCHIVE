import { CATEGORIES, SERIES_SYNERGY, TAG_SYNERGIES, synergyBonus, type SynergyDef } from '../../config/categories';
import type { CharacterEntry } from '../../data/roster';
import { PLAYER_NAMES, type PlayerId } from '../../engine/layout';
import type { SlotPreview } from '../../game/MatchDirector';
import { roundPoints, statLine, synergyMultiplier, teamSynergy } from '../../game/rules';
import { isSynergyTag, type TeamSynergy } from '../../game/synergy';
import type { ModifierId, Team } from '../../game/types';
import type { GameAction } from '../../net/protocol';
import { CAPTAIN_NOTE, hintText, placeQuestion } from './hints';
import { CATEGORY_WORDS, type Actions, type Identity, type PlaceCol, type Prompt, type SwapCol, type SwapHead, type SynergyChip } from './types';

/**
 * Pure adapters for the Scheda (docs/UI-DESIGN.md §0.5, §1, §8.2, §8.3): game state → the plain shapes of types.ts.
 * Rebuilt from the old `HUDController.dossier()` / `renderSwapCols()` logic, without markup and without side
 * effects (hint levels are passed in: reading and consuming `hints.ts` is the facade's job).
 * Numbers come from `rules.ts` exactly as the showdown computes them, so «vs» and «107 → 114» never disagree with
 * the duel.
 */

/* ──────────────────────────────────────────────────────────────
   Narrow game view
   ────────────────────────────────────────────────────────────── */
/** The part of a player the Scheda reads. `PlayerState` satisfies it. */
export interface SchedaPlayer {
  readonly id: PlayerId;
  readonly name: string;
  readonly team: Team;
}

/** The part of `GameState` the adapters read (structural: `GameState` satisfies it, tests can fake it). */
export interface SchedaGame {
  readonly modifier: ModifierId;
  player(id: PlayerId): SchedaPlayer;
  opponent(id: PlayerId): SchedaPlayer;
  synergy(id: PlayerId): TeamSynergy;
  canReroll(id: PlayerId): boolean;
}

/** Whose decision the Scheda shows, as this screen sees it. */
export type SchedaWho = 'human' | 'cpu' | 'remote';

/* ──────────────────────────────────────────────────────────────
   Small helpers
   ────────────────────────────────────────────────────────────── */
const pad2 = (n: number): string => String(Math.max(0, Math.round(n))).padStart(2, '0');

/** «ABILITÀ» → «Abilità» (prompt and occupant line are sentence case). */
export function sentenceWord(word: string): string {
  return word ? word.charAt(0) + word.slice(1).toLowerCase() : word;
}

/** The name a tight place uses: `short` when the roster gives one, else the full name. */
export function shortName(c: { name: string; short?: string }): string {
  return c.short?.trim() || c.name;
}

/** Current total of every slot of `team` (0 for empty slots), synergy and aura computed on that very team. */
function teamTotals(team: Team, mod: ModifierId): number[] {
  const syn = teamSynergy(team, mod);
  return team.map((c, i) => (c ? statLine(c, i, syn, mod).total : 0));
}

/** The opponent's value in category `i` NOW (`null` = their slot is empty). */
function opponentValue(p: PlayerId, i: number, gs: SchedaGame, oppSyn: TeamSynergy): number | null {
  const o = gs.opponent(p).team[i];
  return o ? statLine(o, i, oppSyn, gs.modifier).total : null;
}

/* ──────────────────────────────────────────────────────────────
   Identity
   ────────────────────────────────────────────────────────────── */
/**
 * Synergies `c` would light on `p`'s side: every synergy tag and the series that at least one placed slab shares.
 * `from` = slabs of the team sharing it now, `to` = with `c` placed («CONSIGLIO DEL MALE 2→3»). Sorted by the bonus
 * the group gives once `c` is in, then by size: the Scheda shows the first 2 with their label, then «+n».
 */
export function synergyChips(c: CharacterEntry, team: Team, mod: ModifierId): SynergyChip[] {
  const mult = synergyMultiplier(mod);
  const groups: { def: SynergyDef; label: string; n: number }[] = [];
  for (const tag of new Set(c.tags)) {
    if (!isSynergyTag(tag)) continue;
    const n = team.filter((m) => m && m.id !== c.id && m.tags.includes(tag)).length;
    if (n > 0) groups.push({ def: TAG_SYNERGIES[tag], label: TAG_SYNERGIES[tag].label, n });
  }
  const sameSeries = team.filter((m) => m && m.id !== c.id && m.series === c.series).length;
  if (sameSeries > 0) groups.push({ def: SERIES_SYNERGY, label: c.series.toUpperCase(), n: sameSeries });
  return groups
    .map((g) => ({ g, gain: Math.round(synergyBonus(g.def, g.n + 1) * mult) }))
    .sort((a, b) => b.gain - a.gain || b.g.n - a.g.n || a.g.label.localeCompare(b.g.label))
    .map(({ g }) => ({ label: g.label, from: g.n, to: g.n + 1 }));
}

/**
 * The drawn character for the reveal line and the identity block. `cinematic` (the title of a mythic sequence) is
 * left to the caller: the Scheda does not show it (the Targa does, in cinema mode).
 */
export function identityOf(c: CharacterEntry, p: PlayerId, gs: Pick<SchedaGame, 'player' | 'modifier'>, cinematic?: string): Identity {
  const short = c.short?.trim();
  return {
    id: c.id,
    name: c.name,
    ...(short && short !== c.name ? { short } : {}),
    series: c.series,
    rarity: c.rarity,
    overall: c.overall,
    tagline: c.tagline,
    side: p,
    synergies: synergyChips(c, gs.player(p).team, gs.modifier),
    ...(cinematic ? { cinematic } : {}),
  };
}

/* ──────────────────────────────────────────────────────────────
   Columns
   ────────────────────────────────────────────────────────────── */
/** How the 7 place columns are offered: a decision (free columns selectable), someone watching, or a choice sent. */
export type PlaceColsMode = 'decide' | 'watch' | 'sending';

/**
 * The 7 columns of place / watch / sending.
 * - free slot: the projection of `c` there — `previews[i].line` (the director's `SlotPreview`, synergy and aura
 *   computed WITH `c` in place); without a preview it is computed the same way here;
 * - taken slot: the current total of its occupant (`occupant` = its full name, written in the prompt on request);
 * - `vs`: the opponent's value in that category NOW, with their current synergy (it can still change: the prompt
 *   hint and the screen-reader text say so); `null` = their slot is empty («vs libero»);
 * - `x2`: the category is worth 2 points (OVERDRIVE on CAP).
 * `sent` (online, `sending(seat, action)`): that slot becomes `sent`, the others `locked`.
 */
export function placeCols(
  c: CharacterEntry,
  p: PlayerId,
  previews: readonly (SlotPreview | null)[] | null,
  gs: SchedaGame,
  mode: PlaceColsMode = 'decide',
  sent: number | null = null,
): PlaceCol[] {
  const mod = gs.modifier;
  const team = gs.player(p).team;
  const syn = gs.synergy(p);
  const oppSyn = gs.synergy(gs.opponent(p).id);
  return CATEGORIES.map((cat, i): PlaceCol => {
    const taken = team[i] ?? null;
    let base: number;
    let total: number;
    if (taken) {
      const line = statLine(taken, i, syn, mod);
      base = line.base;
      total = line.total;
    } else {
      const pv = previews?.[i] ?? null;
      const line = pv?.line ?? projected(c, team, i, mod);
      base = line.base;
      total = line.total;
    }
    const vs = opponentValue(p, i, gs, oppSyn);
    const state: PlaceCol['state'] = taken
      ? 'taken'
      : sent === i
        ? 'sent'
        : mode === 'decide'
          ? 'free'
          : 'locked';
    return {
      key: i + 1,
      code: cat.code,
      word: CATEGORY_WORDS[i] ?? cat.label,
      state,
      x2: roundPoints(i, mod) === 2,
      total,
      bonus: total - base,
      base,
      vs,
      margin: vs === null ? null : total - vs,
      ...(taken ? { occupant: taken.name } : {}),
    };
  });
}

/** `c` placed in slot `i` of `team` (synergy and aura recomputed with it), as `previewLine` of CpuOpponent does. */
function projected(c: CharacterEntry, team: Team, i: number, mod: ModifierId): { base: number; total: number } {
  const next = team.slice();
  next[i] = c;
  return statLine(c, i, teamSynergy(next, mod), mod);
}

/**
 * The 7 columns of the final swap for `p`. `picks` are 0-based slots in pick order. Once 2 are picked, ONLY those
 * two columns get `next`: the total of the character that would land there, computed on the swapped team like the
 * old `renderSwapCols()` (no aggregate balance, §0.5). `vs` = the opponent's current value (they may still swap).
 */
export function swapCols(p: PlayerId, picks: readonly number[], gs: SchedaGame): SwapCol[] {
  const mod = gs.modifier;
  const team = gs.player(p).team;
  const now = teamTotals(team, mod);
  let next: number[] | null = null;
  if (picks.length === 2) {
    const [a, b] = picks as [number, number];
    const preview = team.slice();
    [preview[a], preview[b]] = [preview[b] ?? null, preview[a] ?? null];
    next = teamTotals(preview, mod);
  }
  const oppSyn = gs.synergy(gs.opponent(p).id);
  return CATEGORIES.map((cat, i): SwapCol => {
    const c = team[i] ?? null;
    const at = picks.indexOf(i);
    const n = next && at >= 0 ? next[i] : undefined;
    return {
      key: i + 1,
      code: cat.code,
      word: CATEGORY_WORDS[i] ?? cat.label,
      name: c ? shortName(c) : '—',
      total: now[i] ?? 0,
      ...(n !== undefined ? { next: n } : {}),
      vs: opponentValue(p, i, gs, oppSyn),
      picked: at === 0 ? 1 : at === 1 ? 2 : 0,
      x2: roundPoints(i, mod) === 2,
    };
  });
}

/** «2 ⇄ 5»: the 1-based keys of the picks, in pick order. */
export function swapHead(picks: readonly number[]): SwapHead {
  const [a, b] = picks;
  return { picks: [a === undefined ? undefined : a + 1, b === undefined ? undefined : b + 1] };
}

/** 0-based slots an online action marks as sent (`sending(seat, action)`); none when the action is unknown. */
export function sentSlots(a: GameAction | null | undefined): number[] {
  if (!a) return [];
  if (a.t === 'place') return [a.slot];
  if (a.t === 'swap') return [a.a, a.b];
  return [];
}

/* ──────────────────────────────────────────────────────────────
   Prompts (§1, «Regole trasversali»)
   ────────────────────────────────────────────────────────────── */
/** Hint levels as `hint(kind)` of hints.ts returns them (1, 2 = first / second decision of that kind; 0 = none). */
export interface HintLevels {
  place?: 0 | 1 | 2;
  swap?: 0 | 1 | 2;
  reroll?: 0 | 1 | 2;
}

/** A prompt plus the hint it shows (the facade calls `consume(kind)` once that decision is actually made). */
export interface PromptPick {
  prompt: Prompt;
  hint: 'place' | 'swap' | 'reroll' | null;
}

/**
 * The placement prompt of the local player: the place hint in the first 2 decisions, then the reroll hint once
 * (while a reroll is available), then «Dove piazzi Satoru Gojo? · 1–7 o clic sul tavolo».
 */
export function placePrompt(c: { name: string; short?: string }, levels: HintLevels = {}, canReroll = false): PromptPick {
  const place = hintText('place', levels.place ?? 0);
  if (place) return { prompt: { text: place, tone: 'hint' }, hint: 'place' };
  const reroll = canReroll ? hintText('reroll', levels.reroll ?? 0) : null;
  if (reroll) return { prompt: { text: reroll, tone: 'hint' }, hint: 'reroll' };
  const name = c.name.length > 18 ? shortName(c) : c.name;
  return { prompt: { text: `${placeQuestion(name)} · 1–7 o clic sul tavolo`, tone: 'decide' }, hint: null };
}

/** «● La CPU sta scegliendo…» */
export function cpuThinkingPrompt(p: PlayerId): Prompt {
  return { text: 'La CPU sta scegliendo…', tone: 'watch', side: p };
}

/** «● Beta sceglie dal suo schermo…», with the «· 12 s» counter after 10 s. */
export function remoteThinkingPrompt(p: PlayerId, name: string, since = now()): Prompt {
  return { text: `${displayName(p, name)} sceglie dal suo schermo…`, tone: 'watch', side: p, since, counterAfter: 10 };
}

/** «Inviato · aspetto il tavolo…», with «· 2 s» after 1.5 s. */
export function sendingPrompt(since = now()): Prompt {
  return { text: 'Inviato · aspetto il tavolo…', tone: 'sending', since, counterAfter: 1.5 };
}

/** After a reroll, while the slab is ejected and the next one is drawn (read-only columns). */
export function rerolledPrompt(c: { name: string; short?: string }): Prompt {
  return { text: `Reroll · ${shortName(c)} scartato, nuova estrazione…`, tone: 'info' };
}

/**
 * The final-swap prompt.
 * - human: the swap hint on the first swap with nothing picked, else «Scegli 2 slot da scambiare, o passa · 1–7»,
 *   «Scegli il secondo slot · 1–7», «Invio per scambiare, P per passare»;
 * - cpu: «● La CPU valuta i 21 scambi possibili…»;
 * - remote: «● Beta sceglie lo scambio dal suo schermo…» (counter after 10 s).
 */
export function swapPrompt(who: SchedaWho, p: PlayerId, name: string, picks: number, levels: HintLevels = {}, since = now()): PromptPick {
  if (who === 'cpu') return { prompt: { text: 'La CPU valuta i 21 scambi possibili…', tone: 'watch', side: p }, hint: null };
  if (who === 'remote')
    return {
      prompt: { text: `${displayName(p, name)} sceglie lo scambio dal suo schermo…`, tone: 'watch', side: p, since, counterAfter: 10 },
      hint: null,
    };
  if (picks >= 2) return { prompt: { text: 'Invio per scambiare, P per passare', tone: 'decide' }, hint: null };
  if (picks === 1) return { prompt: { text: 'Scegli il secondo slot · 1–7', tone: 'decide' }, hint: null };
  const h = hintText('swap', levels.swap ?? 0);
  if (h) return { prompt: { text: h, tone: 'hint' }, hint: 'swap' };
  return { prompt: { text: 'Scegli 2 slot da scambiare, o passa · 1–7', tone: 'decide' }, hint: null };
}

/** The captain note of the first 2 swaps (pass `hint('swap')`), `null` afterwards. */
export function captainNote(swapLevel: 0 | 1 | 2): string | null {
  return swapLevel > 0 ? CAPTAIN_NOTE : null;
}

/** After `swapped(a, b)`: «Scambiate Potenza e Capitano» (read-only, until the next swap window or the showdown). */
export function swappedPrompt(a: number, b: number): Prompt {
  const w = (i: number): string => sentenceWord(CATEGORY_WORDS[i] ?? '');
  return { text: `Scambiate ${w(a)} e ${w(b)}`, tone: 'info' };
}

/** After `swapPassed`: «Nessuno scambio». */
export function passedPrompt(): Prompt {
  return { text: 'Nessuno scambio', tone: 'info' };
}

/** «03 Abilità · Satoru Gojo · 115»: the occupant of a taken column, written in the prompt on hover / focus / tap. */
export function occupantText(col: Pick<PlaceCol, 'key' | 'word' | 'total' | 'occupant'>): string {
  return `${pad2(col.key)} ${sentenceWord(col.word)} · ${col.occupant ?? '—'} · ${col.total}`;
}

/* ──────────────────────────────────────────────────────────────
   Actions
   ────────────────────────────────────────────────────────────── */
/** Reroll [R] in a local placement: shown, disabled with its reason once spent. */
export function placeActions(canReroll: boolean): Actions {
  return { reroll: canReroll ? { shown: true, enabled: true } : { shown: true, enabled: false, reason: 'Reroll già usato' } };
}

/** Scambia [Invio] (enabled with 2 picks, else dashed + «Scegli prima 2 slot») and Passa [P]. */
export function swapActions(picks: number): Actions {
  return {
    confirm: picks >= 2 ? { shown: true, enabled: true } : { shown: true, enabled: false, reason: 'Scegli prima 2 slot' },
    pass: { shown: true, enabled: true },
  };
}

/** Watch / sending / after the choice: no buttons. */
export const NO_ACTIONS: Actions = {};

/* ──────────────────────────────────────────────────────────────
   internals
   ────────────────────────────────────────────────────────────── */
function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** A player's display name, falling back to the seat code. */
function displayName(p: PlayerId, name: string): string {
  return name.trim() || PLAYER_NAMES[p];
}
