import type { SfxManifest } from '../engine/AudioManager';

/**
 * Semantic map of every local SFX file (real recordings fetched by scripts/fetch-sfx.mjs).
 * SOLO effetti sonori — zero musica. Files live in public/assets/sfx/<key>.mp3.
 */

const BASE = '/assets/sfx/';
const f = (key: string, volume = 1, extra: Partial<SfxManifest[string]> = {}): [string, SfxManifest[string]] => [
  key,
  { url: `${BASE}${key}.mp3`, volume, pitchJitter: 0.04, ...extra },
];

export const SFX_GROUPS = {
  ui: ['ui_hover', 'ui_click', 'ui_reroll', 'ui_swap'],
  card: ['card_draw', 'card_place', 'card_whoosh', 'rarity_rare', 'rarity_epic', 'rarity_mythic_alert'],
  vfx: [
    'vfx_slash',
    'vfx_impact',
    'vfx_glitch',
    'vfx_flame',
    'vfx_frost',
    'vfx_shadow',
    'vfx_cosmic',
    'vfx_lightning',
    'vfx_halftone',
    'vfx_aura',
    'vfx_stealth',
    'vfx_mech',
  ],
  mythic: [
    'mythic_void',
    'mythic_timestop',
    'mythic_snap',
    'mythic_coin',
    'mythic_laser',
    'mythic_drill',
    'mythic_punch',
    'mythic_wings',
    'mythic_portal',
    'mythic_glass',
    'mythic_thunder',
    'mythic_charge',
    'mythic_rumble',
    'mythic_sword_draw',
    'mythic_star',
    'mythic_explosion',
  ],
  showdown: ['stat_tick', 'clash_hit', 'clash_crack', 'synergy_link', 'round_win', 'match_victory', 'sudden_death'],
} as const;

export type SfxKey =
  | (typeof SFX_GROUPS.ui)[number]
  | (typeof SFX_GROUPS.card)[number]
  | (typeof SFX_GROUPS.vfx)[number]
  | (typeof SFX_GROUPS.mythic)[number]
  | (typeof SFX_GROUPS.showdown)[number];

export const SFX_MANIFEST: SfxManifest = Object.fromEntries([
  // UI & table
  f('ui_hover', 0.32, { pitchJitter: 0.06, minInterval: 0.045, maxVoices: 3 }),
  f('ui_click', 0.7, { minInterval: 0.04 }),
  f('ui_reroll', 0.85),
  f('ui_swap', 0.85),
  // draw & slabs
  f('card_draw', 0.75),
  f('card_place', 1.0, { pitchJitter: 0.05 }),
  f('card_whoosh', 0.55, { pitchJitter: 0.08 }),
  f('rarity_rare', 0.6, { pitchJitter: 0.02 }),
  f('rarity_epic', 0.7, { pitchJitter: 0.02 }),
  f('rarity_mythic_alert', 1.0, { pitchJitter: 0 }),
  // entrance archetypes
  ...SFX_GROUPS.vfx.map((k) => f(k, 0.78)),
  // mythic cinematic layers
  ...SFX_GROUPS.mythic.map((k) => f(k, 0.9, { pitchJitter: 0.02 })),
  // showdown
  f('stat_tick', 0.38, { pitchJitter: 0.07, minInterval: 0.022, maxVoices: 4 }),
  f('clash_hit', 1.0, { pitchJitter: 0.05 }),
  f('clash_crack', 0.8),
  f('synergy_link', 0.62, { pitchJitter: 0.05 }),
  f('round_win', 0.7, { pitchJitter: 0.02 }),
  f('match_victory', 1.0, { pitchJitter: 0 }),
  f('sudden_death', 1.0, { pitchJitter: 0 }),
]);

export const SFX_KEYS = Object.keys(SFX_MANIFEST) as SfxKey[];
