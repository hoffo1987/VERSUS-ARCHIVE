import { CATEGORIES } from '../../config/categories';
import { PLAYER_NAMES, type PlayerId } from '../../engine/layout';
import { roundPoints, statLine } from '../../game/rules';
import type { TeamSynergy } from '../../game/synergy';
import type { ModifierId, Team } from '../../game/types';
import { CATEGORY_WORDS, type TeamCol, type TeamCounts } from './types';

/**
 * Pure adapter for the Squadra · S table (docs/UI-DESIGN.md §1 «Squadra», §2 «Sinergie», §3.6.4, §10): game state
 * in, the plain shapes of types.ts out. No DOM, no state.
 * Totals are computed exactly as the old `renderLedger` (and the showdown) did: `statLine(c, i, gs.synergy(p),
 * gs.modifier).total`, i.e. base + synergy (capped per slab) + captain aura + modifier. The synergy count line is
 * «■ 6 · +41 · aura +5»: slabs linked by at least one synergy · the team's total synergy bonus · the captain aura.
 * Vocabulary: always the synergy LABEL (series links carry the series name), never the tag id.
 */

/* ──────────────────────────────────────────────────────────────
   Narrow game view
   ────────────────────────────────────────────────────────────── */
/** The part of a player the table reads. `PlayerState` satisfies it. */
export interface TeamPlayer {
  readonly team: Team;
}

/** The part of `GameState` the adapter reads (structural: `GameState` satisfies it, tests can fake it). */
export interface TeamGame {
  readonly modifier: ModifierId;
  player(id: PlayerId): TeamPlayer;
  synergy(id: PlayerId): TeamSynergy;
}

/** A column of the table: the shared `TeamCol` plus what the band shows around it. */
export interface TeamColView extends TeamCol {
  /** 0-based category index (= slot = round) */
  index: number;
  /** category code (PWR…CAP): accessible text only */
  code: string;
  /** CAPITANO under OVERDRIVE: the round is worth 2 points («×2») */
  x2: boolean;
  /** the round being played now (showdown), marked in the header */
  current: boolean;
  /** full names [P1, P2] for the accessible text (the cells show `short ?? name`) */
  full: [string | null, string | null];
}

/** Everything the table needs, both sides. */
export interface TeamView {
  cols: TeamColView[];
  counts: [TeamCounts, TeamCounts];
}

/* ──────────────────────────────────────────────────────────────
   Builders
   ────────────────────────────────────────────────────────────── */
/** The name a tight place uses: `short` when the roster gives one (≤ 14 characters), else the full name. */
export function shortName(c: { name: string; short?: string }): string {
  return c.short?.trim() || c.name;
}

/** Synergy count of one team: linked slabs, total bonus, captain aura, one detail line per link. */
export function teamCounts(syn: TeamSynergy): TeamCounts {
  const linked = new Set<number>();
  for (const l of syn.links) for (const s of l.slots) linked.add(s);
  return {
    links: linked.size,
    bonus: syn.total,
    aura: syn.aura,
    // «CONSIGLIO DEL MALE · 2, 5 · +8»: label · 1-based slots · bonus per linked slab (before the per-slab cap)
    detail: syn.links.map((l) => `${l.label} · ${l.slots.map((s) => s + 1).join(', ')} · +${l.bonus}`),
  };
}

/**
 * Both teams, category by category. `current` marks the round being played (showdown); `ahead` is who leads the
 * category NOW (`null` when tied or when either slot is empty: an empty slot is not a comparison).
 */
export function teamView(gs: TeamGame, opts: { current?: number | null } = {}): TeamView {
  const syn: [TeamSynergy, TeamSynergy] = [gs.synergy(0), gs.synergy(1)];
  const teams: [Team, Team] = [gs.player(0).team, gs.player(1).team];
  const cols = CATEGORIES.map((cat, i): TeamColView => {
    const c0 = teams[0][i] ?? null;
    const c1 = teams[1][i] ?? null;
    const t0 = c0 ? statLine(c0, i, syn[0], gs.modifier).total : null;
    const t1 = c1 ? statLine(c1, i, syn[1], gs.modifier).total : null;
    const ahead: PlayerId | null = t0 !== null && t1 !== null && t0 !== t1 ? (t0 > t1 ? 0 : 1) : null;
    return {
      index: i,
      code: cat.code,
      word: CATEGORY_WORDS[i] ?? cat.label,
      names: [c0 ? shortName(c0) : null, c1 ? shortName(c1) : null],
      full: [c0 ? c0.name : null, c1 ? c1.name : null],
      totals: [t0, t1],
      ahead,
      x2: roundPoints(i, gs.modifier) === 2,
      current: opts.current === i,
    };
  });
  return { cols, counts: [teamCounts(syn[0]), teamCounts(syn[1])] };
}

/* ──────────────────────────────────────────────────────────────
   Texts
   ────────────────────────────────────────────────────────────── */
/** Visible count line of one side, without the seal: «6 · +41 · aura +5» (the aura only when there is one). */
export function countsText(c: TeamCounts): string {
  return `${c.links} · +${c.bonus}${c.aura > 0 ? ` · aura +${c.aura}` : ''}`;
}

/** Accessible words of the count button: «Sinergie di P1: 6 lastre collegate, bonus 41, aura del Capitano più 5.» */
export function countsSr(c: TeamCounts, p: PlayerId): string {
  const aura = c.aura > 0 ? `, aura del Capitano più ${c.aura}` : '';
  return `Sinergie di ${PLAYER_NAMES[p]}: ${c.links} ${c.links === 1 ? 'lastra collegata' : 'lastre collegate'}, bonus ${c.bonus}${aura}.`;
}

/**
 * The detail shown in the table's prompt on focus / tap of a count: the first `max` links with label, slots and
 * bonus («CONSIGLIO DEL MALE · 2, 5 · +8 / SPEEDSTER · 1, 3 · +5 / +2 altre»), or «Nessuna sinergia».
 */
export function detailText(c: TeamCounts, max = 3): string {
  if (!c.detail.length) return c.aura > 0 ? `Nessuna sinergia · aura del Capitano +${c.aura}` : 'Nessuna sinergia';
  const shown = c.detail.slice(0, max);
  const more = c.detail.length - shown.length;
  return more > 0 ? `${shown.join(' / ')} / +${more} ${more === 1 ? 'altra' : 'altre'}` : shown.join(' / ');
}

/** Every link for screen readers: «Consiglio del male: slot 2, 5, più 8. Speedster: …». */
export function detailSr(c: TeamCounts): string {
  if (!c.detail.length) return 'Nessuna sinergia.';
  return c.detail
    .map((line) => {
      const [label = '', slots = '', bonus = ''] = line.split(' · ');
      const name = label.charAt(0) + label.slice(1).toLowerCase();
      return `${name}: slot ${slots}, più ${bonus.replace(/^\+/, '')}.`;
    })
    .join(' ');
}

/** What `columnSr` reads: a `TeamCol`, with the full names and the ×2 when the caller has them. */
export type TeamColLike = TeamCol & { x2?: boolean; full?: readonly [string | null, string | null] };

/** Accessible summary of one column: «Potenza: P1 Satoru Gojo 107, P2 Makima 99. Avanti P1.» */
export function columnSr(col: TeamColLike): string {
  const side = (p: PlayerId): string => {
    const name = col.full?.[p] ?? col.names[p];
    const tot = col.totals[p];
    return name === null || tot === null ? `${PLAYER_NAMES[p]} libero` : `${PLAYER_NAMES[p]} ${name} ${tot}`;
  };
  const word = col.word.charAt(0) + col.word.slice(1).toLowerCase();
  const lead =
    col.totals[0] === null || col.totals[1] === null
      ? ''
      : col.ahead === null
        ? ' Pari.'
        : ` Avanti ${PLAYER_NAMES[col.ahead]}.`;
  return `${word}${col.x2 ? ', vale 2 punti' : ''}: ${side(0)}, ${side(1)}.${lead}`;
}
