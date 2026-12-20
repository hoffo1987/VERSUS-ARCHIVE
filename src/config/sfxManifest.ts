import type { SfxDefinition, SfxDuck, SfxManifest, SfxVariant } from '../engine/AudioManager';

/**
 * Semantic map of every local SFX file (real recordings fetched by scripts/fetch-sfx.mjs).
 * Files live in public/assets/sfx/<key>.mp3.
 */

const BASE = '/assets/sfx/';

export const SFX_GROUPS = {
  ui: [
    'ui_hover', 'ui_click', 'ui_reroll', 'ui_swap', 'ui_denied', 'ui_panel_open', 'ui_panel_close', 'ui_select_pick', 'ui_net_event',
    'ui_title_duel', 'ui_title_cpu', 'ui_title_online', 'ui_title_archive', 'ui_title_manual',
  ],
  card: [
    'card_draw',
    'card_place',
    'card_whoosh',
    'card_inspect_open',
    'card_inspect_close',
    'card_inspect_flip',
    'rarity_rare',
    'rarity_epic',
    'rarity_mythic_alert',
  ],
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
  showdown: [
    'stat_tick',
    'stat_bonus',
    'match_modifier',
    'match_swap_intro',
    'match_showdown_intro',
    'round_plate',
    'clash_hit',
    'clash_crack',
    'clash_standoff',
    'synergy_link',
    'round_win',
    'match_victory',
    'sudden_death',
  ],
} as const;

export type SfxKey =
  | (typeof SFX_GROUPS.ui)[number]
  | (typeof SFX_GROUPS.card)[number]
  | (typeof SFX_GROUPS.vfx)[number]
  | (typeof SFX_GROUPS.mythic)[number]
  | (typeof SFX_GROUPS.showdown)[number];

type LoudnessKey =
  | SfxKey
  | 'ui_hover_2'
  | 'ui_hover_3'
  | 'ui_click_2'
  | 'ui_click_3'
  | 'card_place_2'
  | 'card_place_3'
  | 'card_whoosh_2'
  | 'card_whoosh_3'
  | 'stat_tick_2'
  | 'clash_hit_2'
  | 'clash_hit_3';

/**
 * Loudness of every file, measured offline (scripts/measure-sfx.mjs: ffmpeg ITU-R BS.1770 K-weighted 100ms window).
 *  - m100: loudest 100 ms K-weighted window, LUFS-equivalent.
 *  - tp: true peak, dBTP (ffmpeg ebur128 peak=true).
 */
const LOUDNESS: Record<LoudnessKey, readonly [m100: number, tp: number]> = {
  ui_hover: [-19.6, -4.4],
  ui_hover_2: [-21.5, -2.9],
  ui_hover_3: [-19.7, -3.4],
  ui_title_duel: [-12.9, -2.7],
  ui_title_cpu: [-6.2, -2.9],
  ui_title_online: [-12.4, -2.9],
  ui_title_archive: [-18.9, -2.8],
  ui_title_manual: [-15.7, -2.6],
  ui_click: [-16.2, -2.1],
  ui_click_2: [-10.6, -2.1],
  ui_click_3: [-17.2, -3],
  ui_reroll: [-15.1, -2.9],
  ui_swap: [-11.5, -2.8],
  ui_denied: [-13.1, -2.8],
  ui_panel_open: [-12.6, -3.1],
  ui_panel_close: [-21.9, -3.6],
  ui_select_pick: [-17.7, -3],
  ui_net_event: [-9.7, -2.5],
  card_draw: [-10.9, -3],
  card_place: [-13.1, -2.5],
  card_place_2: [-12.7, -2.4],
  card_place_3: [-14.1, -4.1],
  card_whoosh: [-13.7, -7],
  card_whoosh_2: [-15.9, -8.8],
  card_whoosh_3: [-15.4, -8.2],
  card_inspect_open: [-11, -2.8],
  card_inspect_close: [-15.4, -2.5],
  card_inspect_flip: [-14.6, -3],
  rarity_rare: [-7.7, -2.8],
  rarity_epic: [-8, -2.7],
  rarity_mythic_alert: [-7.8, -2.4],
  vfx_slash: [-9, -2.4],
  vfx_impact: [-12.9, -3.4],
  vfx_glitch: [-14.3, -2.7],
  vfx_flame: [-8.9, -2.8],
  vfx_frost: [-15.5, -2.1],
  vfx_shadow: [-13.5, -5],
  vfx_cosmic: [-9.6, -2.5],
  vfx_lightning: [-13.3, -3.1],
  vfx_halftone: [-12.2, -2.3],
  vfx_aura: [-10.6, -2.8],
  vfx_stealth: [-9.2, -2.8],
  vfx_mech: [-14.4, -2.9],
  mythic_void: [-8.6, -2.9],
  mythic_timestop: [-11.6, -3],
  mythic_snap: [-9.5, -2.4],
  mythic_coin: [-11.3, -3.2],
  mythic_laser: [-6.4, -1.4],
  mythic_drill: [-8.2, -2.9],
  mythic_punch: [-8.4, -2.7],
  mythic_wings: [-9.4, -2.4],
  mythic_portal: [-9, -2.9],
  mythic_glass: [-8.3, -2.5],
  mythic_thunder: [-10.3, -2.6],
  mythic_charge: [-10.3, -2.6],
  mythic_rumble: [-9.6, -2.6],
  mythic_sword_draw: [-13, -2],
  mythic_star: [-6.8, -2.5],
  mythic_explosion: [-8.8, -2.5],
  stat_tick: [-12.7, -3],
  stat_tick_2: [-20.4, -1.4],
  stat_bonus: [-11.7, -3],
  match_modifier: [-10.4, -2.8],
  match_swap_intro: [-9.4, -2.9],
  match_showdown_intro: [-8.4, -3],
  round_plate: [-9.7, -2.5],
  clash_hit: [-7.2, -2.9],
  clash_hit_2: [-11.8, -2.9],
  clash_hit_3: [-11.9, -2.9],
  clash_crack: [-11.4, -1.2],
  clash_standoff: [-7, -1.8],
  synergy_link: [-17.8, -7.4],
  round_win: [-10.6, -2.6],
  match_victory: [-9.7, -2.4],
  sudden_death: [-8.6, -2],
};

/** Round-robin pools for repetitive SFX. */
const VARIANT_KEYS: Partial<Record<SfxKey, readonly LoudnessKey[]>> = {
  ui_hover: ['ui_hover_2', 'ui_hover_3'],
  ui_click: ['ui_click_2', 'ui_click_3'],
  card_place: ['card_place_2', 'card_place_3'],
  card_whoosh: ['card_whoosh_2', 'card_whoosh_3'],
  stat_tick: ['stat_tick_2'],
  clash_hit: ['clash_hit_2', 'clash_hit_3'],
};

// Seconds into the individual takes. Align the latch, stone and drum with
// their visual contacts while keeping the short rise into each transient.
const ATTACK_OFFSETS: Partial<Record<LoudnessKey, number>> = {
  ui_click_3: 0.036,
  card_place_3: 0.324,
  clash_hit: 0.318,
};

/** For point accents only. A cinematic sweep still gets the entire recording. */
const ACCENTS: Readonly<Record<string, number>> = {
  vfx_slash: 0.12, vfx_impact: 0.77, vfx_flame: 0.46,
  vfx_shadow: 0.7, vfx_cosmic: 0.52, vfx_mech: 0.035,
};

export function accentOffset(key: string): number | undefined {
  return ACCENTS[key];
}

/** No single play at call volume 1 may exceed this true peak (the bus limiter handles stacks). */
const TP_CEILING = -1;

const linearGain = (key: LoudnessKey, level: number): number => {
  const [m100, tp] = LOUDNESS[key];
  const gainDb = Math.min(level - m100, TP_CEILING - tp);
  return 10 ** (gainDb / 20);
};

const f = (
  key: SfxKey,
  level: number,
  extra: Partial<Omit<SfxDefinition, 'url' | 'volume' | 'variants'>> & { duck?: SfxDuck } = {},
): [SfxKey, SfxDefinition] => {
  const varKeys = VARIANT_KEYS[key];
  const variants: SfxVariant[] | undefined = varKeys?.map((vk) => ({
    url: `${BASE}${vk}.mp3`,
    volume: linearGain(vk, level),
    offset: ATTACK_OFFSETS[vk],
  }));
  return [
    key,
    {
      url: `${BASE}${key}.mp3`,
      volume: linearGain(key, level),
      offset: ATTACK_OFFSETS[key],
      ...(variants ? { variants } : {}),
      pitchJitter: 0.04,
      ...extra,
    },
  ];
};

const DUCK_SOFT: SfxDuck = { level: 0.72, hold: 0.32 };
const DUCK_MED: SfxDuck = { level: 0.54, hold: 0.65 };
const DUCK_HEAVY: SfxDuck = { level: 0.36, hold: 1.25 };

export const SFX_MANIFEST: SfxManifest = Object.fromEntries([
  // UI & table
  f('ui_hover', -23, { pitchJitter: 0.035, minInterval: 0.085, maxVoices: 2 }),
  // The cut points follow the icon choreography. Keep the rate fixed and the music unducked.
  f('ui_title_duel', -22, { pitchJitter: 0, minInterval: 0.24, maxVoices: 1 }),
  f('ui_title_cpu', -25, { pitchJitter: 0, minInterval: 0.24, maxVoices: 1 }),
  f('ui_title_online', -23.5, { pitchJitter: 0, minInterval: 0.24, maxVoices: 1 }),
  f('ui_title_archive', -23, { pitchJitter: 0, minInterval: 0.24, maxVoices: 1 }),
  f('ui_title_manual', -24.5, { pitchJitter: 0, minInterval: 0.24, maxVoices: 1 }),
  f('ui_click', -22, { minInterval: 0.04 }),
  f('ui_reroll', -19.5, { duck: DUCK_SOFT }),
  f('ui_swap', -19),
  f('ui_denied', -20, { minInterval: 0.08 }),
  f('ui_panel_open', -20),
  f('ui_panel_close', -20.5),
  f('ui_select_pick', -20),
  f('ui_net_event', -20, { minInterval: 0.2, maxVoices: 1 }),
  // draw, slabs & rarities
  f('card_draw', -18.5, { pitchJitter: 0.025 }),
  f('card_place', -14, { pitchJitter: 0.035 }),
  f('card_whoosh', -15, { pitchJitter: 0.045 }),
  f('card_inspect_open', -16),
  f('card_inspect_close', -17),
  f('card_inspect_flip', -17),
  f('rarity_rare', -14, { pitchJitter: 0.02 }),
  f('rarity_epic', -12.5, { pitchJitter: 0.02, duck: DUCK_SOFT }),
  f('rarity_mythic_alert', -11.5, { pitchJitter: 0, duck: DUCK_HEAVY }),
  // entrance archetypes: balanced equally at −13 LUFS-eq with subtle music duck
  ...SFX_GROUPS.vfx.map((k) => f(k, -13, { duck: DUCK_SOFT })),
  // mythic cinematic layers
  ...SFX_GROUPS.mythic.map((k) => f(k, -12, { pitchJitter: 0.02, duck: DUCK_MED })),
  // showdown & match stingers
  f('stat_tick', -21, { pitchJitter: 0.07, minInterval: 0.022, maxVoices: 4 }),
  f('stat_bonus', -16.5, { pitchJitter: 0.03 }),
  f('match_modifier', -13, { pitchJitter: 0, duck: DUCK_MED }),
  f('match_swap_intro', -13.5, { pitchJitter: 0, duck: DUCK_MED }),
  f('match_showdown_intro', -12, { pitchJitter: 0, duck: DUCK_HEAVY }),
  f('round_plate', -16.5, { pitchJitter: 0.025 }),
  f('clash_hit', -10.5, { pitchJitter: 0.035, duck: DUCK_MED }),
  f('clash_crack', -14, { duck: DUCK_SOFT }),
  f('clash_standoff', -11, { pitchJitter: 0.04, duck: DUCK_MED }),
  f('synergy_link', -14.5, { pitchJitter: 0.05 }),
  f('round_win', -11.5, { pitchJitter: 0.02, duck: DUCK_SOFT }),
  f('match_victory', -11, { pitchJitter: 0, duck: DUCK_HEAVY }),
  f('sudden_death', -11.5, { pitchJitter: 0, duck: DUCK_HEAVY }),
]);

export const SFX_KEYS = Object.keys(SFX_MANIFEST) as SfxKey[];
export const ALL_SFX_FILES: LoudnessKey[] = Object.keys(LOUDNESS) as LoudnessKey[];
