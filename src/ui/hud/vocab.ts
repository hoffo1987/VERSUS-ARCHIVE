import type { Rarity } from '../../config/rarity';
import type { ModifierId } from '../../game/types';
import { ROSTER } from '../../data/roster';

/**
 * The HUD's words: plain Italian in sentence case, one place to change them.
 * Categories read as words (Potenza…); the 3-letter codes survive only as the narrow-phone fallback.
 */
export const CAT_WORDS = ['Potenza', 'Velocità', 'Abilità', 'Resistenza', 'Intelligenza', 'Maestria', 'Capitano'] as const;
export const CAT_SHORT = ['PWR', 'SPD', 'HAX', 'DUR', 'BIQ', 'SKL', 'CAP'] as const;

export interface RarityLook {
  label: string;
  color: string;
}

/** Rarity seals (HUD palette, independent from the 3D accents). */
export const RARITY_LOOK: Record<Rarity, RarityLook> = {
  common: { label: 'Cult', color: '#B5B0A6' },
  rare: { label: 'Rara', color: '#D08A4A' },
  epic: { label: 'Epica', color: '#8FA6BF' },
  mythic: { label: 'Mitica', color: '#E6B84C' },
};

export const MEDIUM_WORDS = { anime: 'Anime', game: 'Videogiochi', comic: 'Fumetti' } as const;

/** «OVERDRIVE FINALE» → «Overdrive finale». */
export function sentence(s: string): string {
  const low = s.toLocaleLowerCase('it-IT');
  return low.charAt(0).toLocaleUpperCase('it-IT') + low.slice(1);
}

/** Short plain-language name of each match modifier (the chip tooltip carries the blurb). */
export const MOD_WORDS: Record<ModifierId, string> = {
  standard: 'Standard',
  overdrive: 'Overdrive finale',
  'cult-chaos': 'Cult chaos',
  'double-synergy': 'Sinergia doppia',
};

export const P_COLORS = ['#E83828', '#1D5BFF'] as const;

/** Archive catalogue number of a character: its place in the roster, «0412». */
let catalog: Map<string, string> | null = null;
export function catalogNo(id: string): string {
  if (!catalog) catalog = new Map(ROSTER.map((c, i) => [c.id, String(i + 1).padStart(4, '0')]));
  return catalog.get(id) ?? '0000';
}
