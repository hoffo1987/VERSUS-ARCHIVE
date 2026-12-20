import { DEVICE } from './device';

export const PROFILES = ['auto', 'low', 'medium', 'high', 'ultra'] as const;
export const FRAME_LIMITS = [30, 60, 90, 120, 0] as const;
export const SHADOW_LEVELS = ['auto', 'low', 'medium', 'high'] as const;
export interface GraphicsSettings {
  profile: typeof PROFILES[number];
  /** Percentage of the current profile's render budget. */
  scale: number;
  fps: typeof FRAME_LIMITS[number];
  particles: number;
  shadows: typeof SHADOW_LEVELS[number];
  motionBlur: boolean;
  flashes: number;
}

interface Preferences {
  graphics: GraphicsSettings;
  shake: number;
  reducedMotion: boolean;
  contrast: boolean;
  nowPlaying: boolean;
}

export const defaults: Preferences = {
  graphics: { profile: 'auto', scale: 100, fps: DEVICE.handheld ? 60 : 0, particles: 100, shadows: 'auto', motionBlur: true, flashes: 100 },
  shake: 100,
  reducedMotion: false,
  contrast: false,
  nowPlaying: true,
};

const KEY = 'versus-archive.settings';
const params = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);
const boolean = (v: unknown, fallback: boolean) => typeof v === 'boolean' ? v : fallback;
const percent = (v: unknown, min: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(100, Math.max(min, Math.round(v / 5) * 5)) : 100;

function read(): Preferences {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<Preferences> | null;
    const g = saved?.graphics;
    const legacy = localStorage.getItem('va.gfx') === 'ultra' ? 'ultra' : defaults.graphics.profile;
    return {
      graphics: {
        profile: g && PROFILES.includes(g.profile) ? g.profile : legacy,
        scale: percent(g?.scale, 60),
        fps: g && FRAME_LIMITS.includes(g.fps) ? g.fps : defaults.graphics.fps,
        particles: percent(g?.particles, 25),
        shadows: g && SHADOW_LEVELS.includes(g.shadows) ? g.shadows : defaults.graphics.shadows,
        motionBlur: boolean(g?.motionBlur, defaults.graphics.motionBlur),
        flashes: percent(g?.flashes, 0),
      },
      shake: percent(saved?.shake, 0),
      reducedMotion: boolean(saved?.reducedMotion, defaults.reducedMotion),
      contrast: boolean(saved?.contrast, defaults.contrast),
      nowPlaying: boolean(saved?.nowPlaying, defaults.nowPlaying),
    };
  } catch {
    return { ...defaults, graphics: { ...defaults.graphics } };
  }
}

// Keep URL diagnostics local to this run. Editing another option must not save a benchmark override.
const stored = read();
export const preferences: Preferences = { ...stored, graphics: { ...stored.graphics } };
const profile = PROFILES.find((p) => p === params.get('q'));
if (profile) preferences.graphics.profile = profile;
if (params.has('uncapped')) preferences.graphics.fps = 0;

export const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
export const contrastQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-contrast: more)') : null;
export const isReducedMotion = () => preferences.reducedMotion || !!motionQuery?.matches;

function syncDocument(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.toggleAttribute('data-reduce-motion', preferences.reducedMotion);
  root.toggleAttribute('data-high-contrast', preferences.contrast);
  root.toggleAttribute('data-hide-track', !preferences.nowPlaying);
}
syncDocument();

export type PreferenceChange = Partial<Omit<Preferences, 'graphics'>> & { graphics?: Partial<GraphicsSettings> };

/** Call after the renderer has accepted a change. Also works in memory if site storage is blocked. */
export function savePreferences(change: PreferenceChange): boolean {
  const { graphics, ...rest } = change;
  for (const target of [preferences, stored]) {
    Object.assign(target, rest);
    if (graphics) target.graphics = { ...target.graphics, ...graphics };
  }
  syncDocument();
  try {
    localStorage.setItem(KEY, JSON.stringify(stored));
    return true;
  } catch {
    return false;
  }
}
