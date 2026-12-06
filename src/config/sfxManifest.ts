import type { SfxDefinition, SfxManifest } from '../engine/AudioManager';

/**
 * Semantic map of every local SFX file (real recordings fetched by scripts/fetch-sfx.mjs).
 * SOLO effetti sonori — zero musica. Files live in public/assets/sfx/<key>.mp3.
 */

const BASE = '/assets/sfx/';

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

/**
 * Loudness of every file, measured offline (ffmpeg decode → ITU-R BS.1770 K-weighting).
 *  - m100: loudest 100 ms K-weighted window, LUFS-equivalent. Integrated LUFS is useless here:
 *    ui_click, ui_hover, stat_tick, vfx_halftone and mythic_snap are shorter than one 400 ms gating
 *    block (ffmpeg reports I = −70) and most other files are a 20–60 ms transient plus a tail;
 *    100 ms ≈ the ear's loudness-integration time, so clicks and long beds compare fairly.
 *  - tp: true peak, dBTP (ffmpeg ebur128 peak=true).
 * Re-measure a row whenever its file is replaced: `f` derives the gain from it.
 */
const LOUDNESS: Record<SfxKey, readonly [m100: number, tp: number]> = {
  ui_hover: [-14.9, -1.5],
  ui_click: [-24.7, -3.9],
  ui_reroll: [-19, -1.3],
  ui_swap: [-11.9, -1.5],
  card_draw: [-15, -1.3],
  card_place: [-12.9, -1],
  card_whoosh: [-8.2, -1.5],
  rarity_rare: [-12.2, -0.9],
  rarity_epic: [-9.2, -5],
  rarity_mythic_alert: [-7, -1.4],
  vfx_slash: [-4.9, -0.7],
  vfx_impact: [-9.4, -1.4],
  vfx_glitch: [-13, -1.8],
  vfx_flame: [-9.2, -1.3],
  vfx_frost: [-23, -11],
  vfx_shadow: [-12.3, -1.4],
  vfx_cosmic: [-10.1, -1.4],
  vfx_lightning: [-16.5, -1.4],
  vfx_halftone: [-11.4, -1.2],
  vfx_aura: [-6.7, -1.4],
  vfx_stealth: [-5.2, -1],
  vfx_mech: [-13.4, -1],
  mythic_void: [-7.8, -0.8],
  mythic_timestop: [-13.2, -1.2],
  mythic_snap: [-10, -1.1],
  mythic_coin: [-16, 0],
  mythic_laser: [-2.6, -0.2],
  mythic_drill: [-7.5, -1.7],
  mythic_punch: [-9.5, -1.4],
  mythic_wings: [-12.7, -1.4],
  mythic_portal: [-8.1, -0.9],
  mythic_glass: [-15.7, 0.2],
  mythic_thunder: [-5.2, -1.2],
  mythic_charge: [-6.5, -1.4],
  mythic_rumble: [-4.5, -0.7],
  mythic_sword_draw: [-7.9, -1.1],
  mythic_star: [-7.1, -1.4],
  mythic_explosion: [-6.5, -1],
  stat_tick: [-14.5, -1.5],
  clash_hit: [-10, -1.4],
  clash_crack: [-17.1, -1.4],
  synergy_link: [-10.6, -1],
  round_win: [-7.9, -1.5],
  match_victory: [-10, -1.5],
  sudden_death: [-5.5, -1.4],
};

/** No single play at call volume 1 may exceed this true peak (the bus limiter only exists for stacks). */
const TP_CEILING = -1;

/**
 * `level` = loudness (M100, LUFS-eq) a key plays at when a call site passes volume 1; per-call volumes
 * are relative trims on top. gain = level − measured m100, capped by TP_CEILING (so the sharpest
 * transients — mythic_coin, mythic_glass, clash_crack, vfx_lightning — land a little under their level).
 */
const f = (key: SfxKey, level: number, extra: Partial<SfxDefinition> = {}): [SfxKey, SfxDefinition] => {
  const [m100, tp] = LOUDNESS[key];
  const gainDb = Math.min(level - m100, TP_CEILING - tp);
  return [key, { url: `${BASE}${key}.mp3`, volume: 10 ** (gainDb / 20), pitchJitter: 0.04, ...extra }];
};

/*
 * Mix by role, as heard at each key's main call site (pre-master, LUFS-eq): ui_hover −31 · stat_tick −27 ·
 * ui_click −25 · reroll / swap / whoosh −20 · card_draw −19 · rarity_rare −17 · card_place / rarity_epic −15 ·
 * archetype signatures −13 (all 12 equal) · mythic layers −11 · clash_hit −10 · mythic alert / victory −8…−9.5.
 */
export const SFX_MANIFEST: SfxManifest = Object.fromEntries([
  // UI & table (HUD calls trim further: hover ×0.35–0.45, click ×0.7–0.8)
  f('ui_hover', -23, { pitchJitter: 0.06, minInterval: 0.045, maxVoices: 3 }),
  f('ui_click', -22.5, { minInterval: 0.04 }),
  f('ui_reroll', -19.5),
  f('ui_swap', -19),
  // draw & slabs
  f('card_draw', -17),
  f('card_place', -13.5, { pitchJitter: 0.05 }),
  f('card_whoosh', -14, { pitchJitter: 0.08 }),
  f('rarity_rare', -14, { pitchJitter: 0.02 }),
  f('rarity_epic', -12.5, { pitchJitter: 0.02 }),
  f('rarity_mythic_alert', -8, { pitchJitter: 0 }),
  // entrance archetypes: one level for all 12 (the raw files span 18 dB: vfx_slash −4.9 vs vfx_frost −23)
  ...SFX_GROUPS.vfx.map((k) => f(k, -13)),
  // mythic cinematic layers (raw files span 13 dB: mythic_laser −2.6 vs mythic_coin −16)
  ...SFX_GROUPS.mythic.map((k) => f(k, -11, { pitchJitter: 0.02 })),
  // showdown
  f('stat_tick', -21, { pitchJitter: 0.07, minInterval: 0.022, maxVoices: 4 }),
  f('clash_hit', -10, { pitchJitter: 0.05 }),
  f('clash_crack', -12.5),
  f('synergy_link', -14.5, { pitchJitter: 0.05 }),
  f('round_win', -11, { pitchJitter: 0.02 }),
  f('match_victory', -8, { pitchJitter: 0 }),
  f('sudden_death', -10, { pitchJitter: 0 }),
]);

export const SFX_KEYS = Object.keys(SFX_MANIFEST) as SfxKey[];
