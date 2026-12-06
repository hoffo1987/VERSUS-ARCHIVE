import { CAPTAIN_SLOT, CATEGORIES, suddenDeathScore } from '../config/categories';
import { RARITY } from '../config/rarity';
import type { CharacterEntry } from '../data/roster';
import { computeTeamSynergy, type TeamSynergy } from './synergy';
import type {
  Accolade,
  MatchSummary,
  ModifierDef,
  ModifierId,
  PlayerId,
  RoundResult,
  StatLine,
  SuddenDeathResult,
  Team,
} from './types';

/* ──────────────────────────────────────────────────────────────────────────
   Match modifiers (one per match, announced before the draft)
   ────────────────────────────────────────────────────────────────────────── */
export const MODIFIERS: Record<ModifierId, ModifierDef> = {
  standard: {
    id: 'standard',
    label: 'STANDARD',
    short: 'STD',
    blurb: 'Regole d’archivio pure. Vince chi legge meglio il tavolo.',
    weight: 4,
    color: '#F2EDE4',
  },
  overdrive: {
    id: 'overdrive',
    label: 'OVERDRIVE FINALE',
    short: 'OVR',
    blurb: 'Lo scontro dei CAPITANI vale 2 punti. Il gran finale pesa doppio.',
    weight: 2,
    color: '#E83828',
  },
  'cult-chaos': {
    id: 'cult-chaos',
    label: 'CULT CHAOS',
    short: 'CULT',
    blurb: 'Le lastre CULT ricevono +8 nella categoria in cui giocano. Mai sottovalutare un meme.',
    weight: 2,
    color: '#C9CCD1',
  },
  'double-synergy': {
    id: 'double-synergy',
    label: 'SINERGIA DOPPIA',
    short: 'SYN×1.5',
    blurb: 'Bonus Sinergia ×1.5 (tetto 18 per lastra). Costruisci reti, non solo campioni.',
    weight: 2,
    color: '#E6B84C',
  },
};

export const MODIFIER_IDS = Object.keys(MODIFIERS) as ModifierId[];

export const CULT_CHAOS_BONUS = 8;

export function synergyMultiplier(mod: ModifierId): number {
  return mod === 'double-synergy' ? 1.5 : 1;
}

export function rollModifier(rng: () => number): ModifierId {
  const total = MODIFIER_IDS.reduce((s, id) => s + MODIFIERS[id].weight, 0);
  let r = rng() * total;
  for (const id of MODIFIER_IDS) {
    r -= MODIFIERS[id].weight;
    if (r < 0) return id;
  }
  return 'standard';
}

/** Points the winner of round `index` receives. */
export function roundPoints(index: number, mod: ModifierId): number {
  return mod === 'overdrive' && index === CAPTAIN_SLOT ? 2 : 1;
}

export function maxPoints(mod: ModifierId): number {
  return CATEGORIES.reduce((s, c) => s + roundPoints(c.index, mod), 0);
}

export function teamSynergy(team: Team, mod: ModifierId): TeamSynergy {
  return computeTeamSynergy(team, synergyMultiplier(mod));
}

/**
 * Effective value of `character` fighting in category `slot` for a team whose
 * synergy is `syn` (pass the synergy computed WITH the character in place).
 */
export function statLine(character: CharacterEntry, slot: number, syn: TeamSynergy, mod: ModifierId): StatLine {
  const key = CATEGORIES[slot]!.key;
  const base = character.stats[key];
  const synergy = syn.perSlot[slot] ?? 0;
  const captain = slot === CAPTAIN_SLOT ? 0 : syn.aura;
  const modifier = mod === 'cult-chaos' && character.rarity === 'common' ? CULT_CHAOS_BONUS : 0;
  return { key, base, synergy, captain, modifier, total: base + synergy + captain + modifier };
}

/** Category duel. Equal totals = PARI (no point). */
export function resolveRound(teams: [Team, Team], index: number, mod: ModifierId): RoundResult {
  const c0 = teams[0][index];
  const c1 = teams[1][index];
  if (!c0 || !c1) throw new Error(`resolveRound: slot ${index} is empty`);
  const s0 = teamSynergy(teams[0], mod);
  const s1 = teamSynergy(teams[1], mod);
  const l0 = statLine(c0, index, s0, mod);
  const l1 = statLine(c1, index, s1, mod);
  const winner: PlayerId | null = l0.total === l1.total ? null : l0.total > l1.total ? 0 : 1;
  return {
    index,
    key: l0.key,
    characters: [c0, c1],
    lines: [l0, l1],
    winner,
    points: winner === null ? 0 : roundPoints(index, mod),
    margin: Math.abs(l0.total - l1.total),
  };
}

/** Full showdown without side effects (CPU swap search, previews, tests). */
export function simulateShowdown(teams: [Team, Team], mod: ModifierId): { points: [number, number]; margin: number; rounds: RoundResult[] } {
  const rounds = CATEGORIES.map((c) => resolveRound(teams, c.index, mod));
  const points: [number, number] = [0, 0];
  let margin = 0;
  for (const r of rounds) {
    if (r.winner !== null) points[r.winner] += r.points;
    margin += r.lines[0].total - r.lines[1].total;
  }
  return { points, margin, rounds };
}

/** Sudden death between captains: OVERALL + CAP/4 (+ aura of their own synergy web); coin if still tied. */
export function resolveSuddenDeath(teams: [Team, Team], mod: ModifierId, coin: () => number): SuddenDeathResult {
  const c0 = teams[0][CAPTAIN_SLOT];
  const c1 = teams[1][CAPTAIN_SLOT];
  if (!c0 || !c1) throw new Error('resolveSuddenDeath: captain missing');
  const s0 = teamSynergy(teams[0], mod);
  const s1 = teamSynergy(teams[1], mod);
  const a = Math.round((suddenDeathScore(c0.stats) + s0.aura) * 10) / 10;
  const b = Math.round((suddenDeathScore(c1.stats) + s1.aura) * 10) / 10;
  if (a !== b) return { characters: [c0, c1], scores: [a, b], winner: a > b ? 0 : 1, coin: false };
  return { characters: [c0, c1], scores: [a, b], winner: coin() < 0.5 ? 0 : 1, coin: true };
}

/**
 * MVP: the winner's slab with the widest winning margin.
 * CLUTCH PICK: the lowest-rated slab (either side) that still won its duel — the steal of the draft.
 */
export function accolades(
  rounds: RoundResult[],
  winner: PlayerId,
): { mvp: Accolade | null; clutch: Accolade | null } {
  let mvp: Accolade | null = null;
  let best = -1;
  for (const r of rounds) {
    if (r.winner !== winner || r.margin <= best) continue;
    best = r.margin;
    const c = r.characters[winner];
    mvp = { player: winner, slot: r.index, character: c, label: 'MVP', detail: `+${r.margin} in ${CATEGORIES[r.index]!.code}` };
  }
  let clutch: Accolade | null = null;
  let low = Infinity;
  for (const r of rounds) {
    if (r.winner === null) continue;
    const c = r.characters[r.winner];
    const score = c.overall + RARITY[c.rarity].tier * 6;
    if (score >= low) continue;
    if (mvp && mvp.character.id === c.id) continue;
    low = score;
    const opp = r.characters[r.winner === 0 ? 1 : 0];
    clutch = {
      player: r.winner,
      slot: r.index,
      character: c,
      label: 'CLUTCH PICK',
      detail: `${RARITY[c.rarity].label} · OVR ${c.overall} batte ${opp.name} in ${CATEGORIES[r.index]!.code}`,
    };
  }
  return { mvp, clutch };
}

export function buildSummary(
  rounds: RoundResult[],
  scores: [number, number],
  suddenDeath: SuddenDeathResult | null,
): MatchSummary {
  const winner: PlayerId = suddenDeath ? suddenDeath.winner : scores[0] > scores[1] ? 0 : 1;
  const { mvp, clutch } = accolades(rounds, winner);
  return { winner, scores: [scores[0], scores[1]], rounds, suddenDeath, mvp, clutch };
}
