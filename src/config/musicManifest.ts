import { Lazy } from '../data/lazy';

export type PhaseBedId = 'title' | 'draft' | 'showdown' | 'sudden_death' | 'victory';

export type MoodId =
  | 'epic_boss'
  | 'shonen_hype'
  | 'heroic_brass'
  | 'dark_gothic'
  | 'heavy_metal'
  | 'cyber_synth'
  | 'chiptune_retro'
  | 'samurai_blade'
  | 'jazz_noir'
  | 'cosmic_ethereal'
  | 'stealth_spy'
  | 'fighting_arcade'
  | 'comedy_meme'
  | 'western_grit';

export interface PhaseBedDef {
  id: PhaseBedId;
  url: string;
  loop: boolean;
  /** Seconds between downbeats at the two ends of the overlap, excluding the crossfade. */
  period?: number;
  /** Mix trim relative to music bus (0..1). */
  volume: number;
}

export interface MoodDef {
  id: MoodId;
  url: string;
  label: string;
  volume: number;
  period?: number;
}

export interface CharacterThemeSpec {
  mood: MoodId;
  trackId?: number;
  previewUrl?: string;
  title?: string;
  artist?: string;
  country?: string;
  startOffset?: number;
}

// Measured from the local edits. Keep the heartbeat of each bed across the seam.
const beats = (count: number, bpm: number) => count * 60 / bpm;
export const PHASE_BEDS: Record<PhaseBedId, PhaseBedDef> = {
  title: { id: 'title', url: '/assets/music/bed_title.mp3', loop: true, volume: 0.6, period: beats(80, 140) },
  draft: { id: 'draft', url: '/assets/music/bed_draft.mp3', loop: true, volume: 0.45, period: beats(64, 129) },
  showdown: { id: 'showdown', url: '/assets/music/bed_showdown.mp3', loop: true, volume: 0.47, period: beats(80, 145) },
  sudden_death: { id: 'sudden_death', url: '/assets/music/bed_sudden_death.mp3', loop: true, volume: 0.53, period: beats(56, 150) },
  victory: { id: 'victory', url: '/assets/music/stinger_victory.mp3', loop: false, volume: 0.58 },
};

export const FALLBACK_MOODS: Record<MoodId, MoodDef> = {
  epic_boss: { id: 'epic_boss', url: '/assets/themes/fallback/epic_boss.mp3', label: 'Tema Epico', volume: 0.62 },
  shonen_hype: { id: 'shonen_hype', url: '/assets/themes/fallback/shonen_hype.mp3', label: 'Carica Shonen', volume: 0.62, period: beats(32, 120) },
  heroic_brass: { id: 'heroic_brass', url: '/assets/themes/fallback/heroic_brass.mp3', label: 'Marcia Eroica', volume: 0.62 },
  dark_gothic: { id: 'dark_gothic', url: '/assets/themes/fallback/dark_gothic.mp3', label: 'Ombra Gotica', volume: 0.62, period: beats(24, 93) },
  heavy_metal: { id: 'heavy_metal', url: '/assets/themes/fallback/heavy_metal.mp3', label: 'Riff Metal', volume: 0.6, period: beats(24, 130) },
  cyber_synth: { id: 'cyber_synth', url: '/assets/themes/fallback/cyber_synth.mp3', label: 'Sintesi Cyber', volume: 0.62, period: 15.595 },
  chiptune_retro: { id: 'chiptune_retro', url: '/assets/themes/fallback/chiptune_retro.mp3', label: 'Tema 8-Bit', volume: 0.58, period: 12.7129 },
  samurai_blade: { id: 'samurai_blade', url: '/assets/themes/fallback/samurai_blade.mp3', label: 'Lama d’Oriente', volume: 0.62, period: beats(32, 142) },
  jazz_noir: { id: 'jazz_noir', url: '/assets/themes/fallback/jazz_noir.mp3', label: 'Jazz Noir', volume: 0.62, period: beats(16, 70) },
  cosmic_ethereal: { id: 'cosmic_ethereal', url: '/assets/themes/fallback/cosmic_ethereal.mp3', label: 'Cosmo Etereo', volume: 0.62, period: beats(16, 59) },
  stealth_spy: { id: 'stealth_spy', url: '/assets/themes/fallback/stealth_spy.mp3', label: 'Infiltrazione', volume: 0.62, period: 12.4316 },
  fighting_arcade: { id: 'fighting_arcade', url: '/assets/themes/fallback/fighting_arcade.mp3', label: 'Arena Arcade', volume: 0.6, period: beats(32, 120) },
  comedy_meme: { id: 'comedy_meme', url: '/assets/themes/fallback/comedy_meme.mp3', label: 'Tema Cult', volume: 0.6, period: beats(24, 100) },
  western_grit: { id: 'western_grit', url: '/assets/themes/fallback/western_grit.mp3', label: 'Frontiera', volume: 0.62, period: 14.19 },
};

const THEMES = new Lazy<Record<string, CharacterThemeSpec>>(() => import('../data/themes.json').then((m) => m.default as Record<string, CharacterThemeSpec>));

/** Never rejects: without the theme list every character gets the default mood. */
export async function getCharacterTheme(id: string): Promise<CharacterThemeSpec> {
  const themes = await THEMES.load().catch(() => null);
  return themes?.[id] ?? { mood: 'epic_boss' };
}
