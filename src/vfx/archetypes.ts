import type { EntranceArchetype } from '../data/roster';
import type { EntranceFn } from './types';
import slash from './archetypes/slash';
import impact from './archetypes/impact';
import glitch from './archetypes/glitch';
import flame from './archetypes/flame';
import frost from './archetypes/frost';
import shadow from './archetypes/shadow';
import cosmic from './archetypes/cosmic';
import lightning from './archetypes/lightning';
import halftone from './archetypes/halftone';
import aura from './archetypes/aura';
import stealth from './archetypes/stealth';
import mech from './archetypes/mech';

/**
 * Level 1 — the 12 parametric entrance archetypes (~0.8–1.2 s each).
 * Every roster character plays one of these, tinted by its primary/secondary colours
 * and voiced by its own SFX key (see EntranceContext contract in ./types).
 */
export const ARCHETYPE_ENTRANCES: Record<EntranceArchetype, EntranceFn> = {
  slash,
  impact,
  glitch,
  flame,
  frost,
  shadow,
  cosmic,
  lightning,
  halftone,
  aura,
  stealth,
  mech,
};

export const ARCHETYPE_LABELS: Record<EntranceArchetype, string> = {
  slash: 'FENDENTE',
  impact: 'IMPATTO',
  glitch: 'GLITCH',
  flame: 'FIAMMA',
  frost: 'GELO',
  shadow: 'OMBRA',
  cosmic: 'COSMO',
  lightning: 'FULMINE',
  halftone: 'RETINO',
  aura: 'AURA',
  stealth: 'FURTIVO',
  mech: 'MECCANICA',
};
