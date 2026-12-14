import rosterJson from './roster.json';
import type { Rarity } from '../config/rarity';
import { RARITY } from '../config/rarity';
import { STAT_KEYS, type StatKey } from '../config/categories';

export type { Rarity } from '../config/rarity';
export { portraitUrl, portraitSrc, type PortraitFile } from './portraitPaths';
export type Medium = 'anime' | 'game' | 'comic';
export type EntranceArchetype =
  | 'slash'
  | 'impact'
  | 'glitch'
  | 'flame'
  | 'frost'
  | 'shadow'
  | 'cosmic'
  | 'lightning'
  | 'halftone'
  | 'aura'
  | 'stealth'
  | 'mech';

export const ARCHETYPES: readonly EntranceArchetype[] = [
  'slash',
  'impact',
  'glitch',
  'flame',
  'frost',
  'shadow',
  'cosmic',
  'lightning',
  'halftone',
  'aura',
  'stealth',
  'mech',
];

export interface CharacterData {
  id: string;
  /** Display name, ≤ 28 characters. */
  name: string;
  /**
   * Short name for tight HUD columns (swap columns, team table), ≤ 14 characters.
   * Required when `name` is longer than 14 characters (enforced by scripts/lint-roster.mjs).
   */
  short?: string;
  series: string;
  medium: Medium;
  rarity: Rarity;
  tagline: string;
  stats: Record<StatKey, number>;
  tags: string[];
  vfx: {
    archetype: EntranceArchetype;
    mythicCinematicId?: string;
    primaryColor: string;
    secondaryColor: string;
    sfxKey: string;
  };
  imagePath: string;
}

export interface CharacterEntry extends CharacterData {
  /** 1-based archive serial (stable, alphabetical within medium). */
  serial: number;
  /** Mean of the 7 stats, rounded. */
  overall: number;
}

const MEDIUM_ORDER: Record<Medium, number> = { anime: 0, game: 1, comic: 2 };

function build(): CharacterEntry[] {
  const raw = rosterJson as unknown as CharacterData[];
  const sorted = [...raw].sort(
    (a, b) => MEDIUM_ORDER[a.medium] - MEDIUM_ORDER[b.medium] || a.name.localeCompare(b.name),
  );
  return sorted.map((c, i) => ({ ...c, serial: i + 1, overall: overallOf(c.stats) }));
}

export function overallOf(stats: Record<StatKey, number>): number {
  return Math.round(STAT_KEYS.reduce((s, k) => s + stats[k], 0) / STAT_KEYS.length);
}

export const ROSTER: readonly CharacterEntry[] = build();

const BY_ID = new Map(ROSTER.map((c) => [c.id, c]));

export function getCharacter(id: string): CharacterEntry | undefined {
  return BY_ID.get(id);
}

export function byRarity(r: Rarity): CharacterEntry[] {
  return ROSTER.filter((c) => c.rarity === r);
}

export function byMedium(m: Medium): CharacterEntry[] {
  return ROSTER.filter((c) => c.medium === m);
}

/** Best category (stat key) of a character. */
export function bestStat(c: CharacterData): StatKey {
  return STAT_KEYS.reduce((best, k) => (c.stats[k] > c.stats[best] ? k : best), STAT_KEYS[0]!);
}

/** Search helper for the Archive Gallery. */
export function searchRoster(q: string): CharacterEntry[] {
  const s = q.trim().toLowerCase();
  if (!s) return [...ROSTER];
  return ROSTER.filter(
    (c) =>
      c.name.toLowerCase().includes(s) ||
      c.series.toLowerCase().includes(s) ||
      c.tags.some((t) => t.toLowerCase().includes(s)) ||
      RARITY[c.rarity].label.toLowerCase() === s,
  );
}

export const ROSTER_STATS = {
  total: ROSTER.length,
  byRarity: Object.fromEntries(
    (['common', 'rare', 'epic', 'mythic'] as Rarity[]).map((r) => [r, ROSTER.filter((c) => c.rarity === r).length]),
  ) as Record<Rarity, number>,
};
