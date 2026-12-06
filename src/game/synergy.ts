import {
  CAPTAIN_SLOT,
  SERIES_SYNERGY,
  SYNERGY_CAP_PER_SLAB,
  SYNERGY_TAGS,
  TAG_SYNERGIES,
  captainAura,
  synergyBonus,
  type SynergyDef,
  type SynergyTag,
} from '../config/categories';
import type { CharacterData } from '../data/roster';

/** A synergy group on one side of the table (2+ slabs sharing a tag or a series). */
export interface SynergyLink {
  /** Stable id: `tag:Villain` / `series:Batman`. */
  id: string;
  def: SynergyDef;
  /** Display label (series links carry the series name). */
  label: string;
  color: string;
  /** Slot indices, ascending. */
  slots: number[];
  /** Bonus granted to every linked slab (before the per-slab cap). */
  bonus: number;
}

export interface TeamSynergy {
  links: SynergyLink[];
  /** Effective synergy bonus per slot, capped. */
  perSlot: number[];
  /** Captain aura (+0…+5) pushed to the other 6 slots; 0 while the CAP slot is empty. */
  aura: number;
  /** Sum of perSlot. */
  total: number;
}

const TAG_SET = new Set<string>(SYNERGY_TAGS);

export function isSynergyTag(tag: string): tag is SynergyTag {
  return TAG_SET.has(tag);
}

/** Per-slab cap under a given multiplier (Sinergia Doppia ×1.5 → 18). */
export function synergyCap(multiplier = 1): number {
  return Math.round(SYNERGY_CAP_PER_SLAB * multiplier);
}

/**
 * Pure synergy calculation for one team. Every shared tag / series between 2+ placed
 * slabs forms a link; each linked slab gets the link bonus, summed and capped per slab.
 */
export function computeTeamSynergy(team: readonly (CharacterData | null)[], multiplier = 1): TeamSynergy {
  const groups = new Map<string, { def: SynergyDef; label: string; slots: number[] }>();
  const push = (id: string, def: SynergyDef, label: string, slot: number) => {
    let g = groups.get(id);
    if (!g) {
      g = { def, label, slots: [] };
      groups.set(id, g);
    }
    if (!g.slots.includes(slot)) g.slots.push(slot);
  };
  team.forEach((c, i) => {
    if (!c) return;
    for (const tag of c.tags) if (isSynergyTag(tag)) push(`tag:${tag}`, TAG_SYNERGIES[tag], TAG_SYNERGIES[tag].label, i);
    push(`series:${c.series}`, SERIES_SYNERGY, c.series.toUpperCase(), i);
  });

  const links: SynergyLink[] = [];
  for (const [id, g] of groups) {
    if (g.slots.length < 2) continue;
    g.slots.sort((a, b) => a - b);
    links.push({
      id,
      def: g.def,
      label: g.label,
      color: g.def.color,
      slots: g.slots,
      bonus: Math.round(synergyBonus(g.def, g.slots.length) * multiplier),
    });
  }
  links.sort((a, b) => b.bonus - a.bonus || b.slots.length - a.slots.length || a.id.localeCompare(b.id));

  const cap = synergyCap(multiplier);
  const perSlot = [0, 0, 0, 0, 0, 0, 0];
  for (const l of links) for (const s of l.slots) perSlot[s]! += l.bonus;
  for (let i = 0; i < 7; i++) perSlot[i] = Math.min(cap, perSlot[i]!);
  const captain = team[CAPTAIN_SLOT];
  return {
    links,
    perSlot,
    aura: captain ? captainAura(captain.stats.cap) : 0,
    total: perSlot.reduce((s, v) => s + v, 0),
  };
}

/** Team synergy if `character` were placed in `slot` (does not mutate `team`). */
export function synergyWith(
  team: readonly (CharacterData | null)[],
  slot: number,
  character: CharacterData,
  multiplier = 1,
): TeamSynergy {
  const next = team.slice();
  next[slot] = character;
  return computeTeamSynergy(next, multiplier);
}
