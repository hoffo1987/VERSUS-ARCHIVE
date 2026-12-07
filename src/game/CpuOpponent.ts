import { CAPTAIN_SLOT, CATEGORIES, STAT_KEYS, type StatKey } from '../config/categories';
import { ROSTER, type CharacterEntry } from '../data/roster';
import type { GameState } from './GameState';
import type { Rng } from './pool';
import { roundPoints, simulateShowdown, statLine, synergyMultiplier, teamSynergy } from './rules';
import { computeTeamSynergy, synergyWith } from './synergy';
import type { PlacementDecision, PlayerId, SwapDecision, Team } from './types';

export interface PlacementPlan {
  decision: PlacementDecision;
  /** Free slots ranked best → worst (used to stage a "thinking" hover). */
  ranking: number[];
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

/**
 * Light-weight draft AI.
 * Placement: maximise the gain in win probability for a category over the value we
 * would expect to fill it with later, plus synergy and captain-aura side effects.
 * Reroll: only for a clearly weak draw early enough. Final swap: exhaustive search
 * (21 pairs + pass) against the opponent's visible team.
 * `skill` (0..1) controls how much noise is mixed into the evaluation.
 * Stats are sealed until the showdown for the humans, so the CPU plays on its own *impression* of each character
 * (the true stats plus a fixed per-character error, smaller with more skill), never on the exact numbers.
 */
export class CpuOpponent {
  private readonly rng: Rng;
  skill: number;

  /** Per-character impression, kept for the CPU's lifetime, like a player's memory of a fiction. */
  private readonly felt = new Map<string, CharacterEntry>();

  constructor(rng: Rng, skill = 0.82) {
    this.rng = rng;
    this.skill = skill;
  }

  /** How the CPU "remembers" `c` from its fiction: every stat off by a roughly gaussian error. */
  private perceive(c: CharacterEntry): CharacterEntry {
    let f = this.felt.get(c.id);
    if (!f) {
      const sigma = 4 + (1 - this.skill) * 20;
      const stats = { ...c.stats };
      for (const k of STAT_KEYS) {
        const g = (this.rng() + this.rng() + this.rng() - 1.5) * 2;
        stats[k] = Math.max(1, Math.min(100, Math.round(c.stats[k] + g * sigma)));
      }
      f = { ...c, stats, overall: Math.round(STAT_KEYS.reduce((s, k) => s + stats[k], 0) / STAT_KEYS.length) };
      this.felt.set(c.id, f);
    }
    return f;
  }

  private perceiveTeam(team: Team): Team {
    return team.map((c) => (c ? this.perceive(c) : c)) as Team;
  }

  /** Average of each stat over the characters not yet seen in this match. */
  private expectations(gs: GameState): Record<StatKey, number> {
    const seen = new Set<string>();
    for (const p of gs.players) for (const c of p.team) if (c) seen.add(c.id);
    if (gs.current) seen.add(gs.current.id);
    const pool = ROSTER.filter((c) => !seen.has(c.id));
    const out = {} as Record<StatKey, number>;
    for (const k of STAT_KEYS) out[k] = pool.reduce((s, c) => s + c.stats[k], 0) / Math.max(1, pool.length);
    return out;
  }

  planPlacement(gs: GameState): PlacementPlan {
    const me = gs.turn;
    const c = this.perceive(gs.current!);
    const mine = { team: this.perceiveTeam(gs.player(me).team) };
    const opp = { team: this.perceiveTeam(gs.opponent(me).team) };
    const free = gs.freeSlots(me);
    if (free.length === 1) return { decision: { kind: 'place', slot: free[0]! }, ranking: free };

    const mod = gs.modifier;
    const mult = synergyMultiplier(mod);
    const exp = this.expectations(gs);
    const cur = computeTeamSynergy(mine.team, mult);
    const oppSyn = teamSynergy(opp.team, mod);
    const picksLeft = free.length; // including this one
    const noise = (1 - this.skill) * 0.35 + 0.02;

    const scored = free.map((slot) => {
      const key = CATEGORIES[slot]!.key;
      const syn = synergyWith(mine.team, slot, c, mult);
      const line = statLine(c, slot, syn, mod);
      const oc = opp.team[slot];
      // what the opponent fields here (known, or expected: a decent fit + their aura)
      const oppVal = oc ? statLine(oc, slot, oppSyn, mod).total : exp[key] + 8 + oppSyn.aura;
      // what we would expect to put here later instead (better with more picks left)
      const later = exp[key] + Math.min(14, 3 * (picksLeft - 1)) + (slot === CAPTAIN_SLOT ? 0 : cur.aura);
      const pts = roundPoints(slot, mod);
      let gain = (sigmoid((line.total - oppVal) / 7) - sigmoid((later - oppVal) / 7)) * pts;
      // synergy ripple on the other slots
      gain += (syn.total - cur.total - (syn.perSlot[slot]! - cur.perSlot[slot]!)) * 0.018;
      // a strong captain lifts the whole team
      if (slot === CAPTAIN_SLOT) gain += syn.aura * 0.035 * (7 - picksLeft + 3);
      gain += (this.rng() - 0.5) * noise;
      return { slot, gain, total: line.total, later };
    });
    scored.sort((a, b) => b.gain - a.gain);
    const ranking = scored.map((s) => s.slot);
    const best = scored[0]!;

    // reroll a clearly weak draw while there is still time to recover
    if (gs.canReroll(me) && picksLeft >= 3) {
      const shortfall = best.later - best.total;
      const weak = best.gain < 0.02 && shortfall > 6;
      if (weak || (c.rarity === 'common' && c.overall < 45 && best.gain < 0.06)) {
        if (this.rng() < 0.85) return { decision: { kind: 'reroll' }, ranking };
      }
    }
    return { decision: { kind: 'place', slot: best.slot }, ranking };
  }

  /** Exhaustive final-swap search from `me`'s point of view. */
  planSwap(gs: GameState, me: PlayerId): SwapDecision {
    const real = gs.teams();
    const teams: [Team, Team] = [this.perceiveTeam(real[0]), this.perceiveTeam(real[1])];
    const evalTeams = (t: [Team, Team]) => {
      const r = simulateShowdown(t, gs.modifier);
      const diff = me === 0 ? r.points[0] - r.points[1] : r.points[1] - r.points[0];
      const margin = me === 0 ? r.margin : -r.margin;
      return diff * 1000 + margin;
    };
    const baseline = evalTeams(teams);
    let best: SwapDecision = { kind: 'pass' };
    let bestScore = baseline;
    for (let a = 0; a < 7; a++) {
      for (let b = a + 1; b < 7; b++) {
        const t: [Team, Team] = [teams[0].slice(), teams[1].slice()];
        const mine = t[me];
        [mine[a], mine[b]] = [mine[b]!, mine[a]!];
        const s = evalTeams(t) + (this.rng() - 0.5) * (1 - this.skill) * 40;
        if (s > bestScore + 4) {
          bestScore = s;
          best = { kind: 'swap', a, b };
        }
      }
    }
    return best;
  }

  /** Human-ish pause before committing (seconds). */
  thinkTime(): number {
    return 0.55 + this.rng() * 0.6;
  }
}

/** Utility shared with the HUD: what `c` would score in `slot` for player `id` right now. */
export function previewLine(gs: GameState, id: PlayerId, slot: number, c: CharacterEntry) {
  const mult = synergyMultiplier(gs.modifier);
  const team = gs.player(id).team;
  const before = computeTeamSynergy(team, mult);
  const after = synergyWith(team, slot, c, mult);
  return { line: statLine(c, slot, after, gs.modifier), synergyDelta: after.total - before.total, after };
}
