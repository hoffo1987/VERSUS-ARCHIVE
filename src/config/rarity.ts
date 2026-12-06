export type Rarity = 'common' | 'rare' | 'epic' | 'mythic';

export interface RarityMeta {
  id: Rarity;
  /** Display name on slab plaques and HUD. */
  label: string;
  /** Short grade code engraved on the plaque (PSA-style). */
  grade: string;
  /** Accent colour used for badges, pedestal channel, key light tint. */
  accent: string;
  /** Secondary tone for gradients. */
  accent2: string;
  /** Pedestal key-light intensity multiplier on reveal. */
  lightBoost: number;
  /** Ordinal for sorting / weighting. */
  tier: number;
}

export const RARITY: Record<Rarity, RarityMeta> = {
  common: {
    id: 'common',
    label: 'CULT',
    grade: 'GR 7',
    accent: '#8C8F94',
    accent2: '#C9CCD1',
    lightBoost: 1,
    tier: 0,
  },
  rare: {
    id: 'rare',
    label: 'RARE',
    grade: 'GR 8',
    accent: '#C07A3A',
    accent2: '#E8B57A',
    lightBoost: 1.25,
    tier: 1,
  },
  epic: {
    id: 'epic',
    label: 'EPIC',
    grade: 'GR 9',
    accent: '#4FA89A',
    accent2: '#C7A6E8',
    lightBoost: 1.55,
    tier: 2,
  },
  mythic: {
    id: 'mythic',
    label: 'MYTHIC',
    grade: 'GEM 10',
    accent: '#E6B84C',
    accent2: '#FFE7A8',
    lightBoost: 2.1,
    tier: 3,
  },
};

export const RARITY_ORDER: Rarity[] = ['common', 'rare', 'epic', 'mythic'];
