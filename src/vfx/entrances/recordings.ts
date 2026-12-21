import type { AudioManager, SfxDefinition, SfxManifest } from '../../engine/AudioManager';
import { SURFACES, type Surface } from './foley';
import { INSTRUMENTS } from './instruments';

// Each score already specifies pitch and intensity. Give slower, heavier
// actions a different physical take before transposing. Equivalent takes
// (e.g. hooves) instead use the mixer's non-repeating pool.
type Take = 1 | 2 | 3;
interface Recording {
  dir: 'action' | 'objects' | 'elements' | 'instrument';
  low?: Take;
  high?: Take;
  variants?: Take[];
  gain?: number;
}

const object = (low: Take, high: Take): Recording => ({ dir: 'objects', low, high });
const alternate = (dir: Recording['dir'], ...variants: Take[]): Recording => ({ dir, variants });
const heavy: Recording = { dir: 'elements', low: 2 };
const single: Recording = { dir: 'action' };
const takes: Record<Surface, Recording> = {
  paper: object(2, 3), cloth: object(3, 2), wing: object(2, 3), string: object(2, 3),
  wood: object(2, 3), knock: object(2, 3), chain: object(2, 3), steel: object(3, 2),
  hammer: object(3, 2), glass: object(3, 2), latch: object(3, 2), spring: object(3, 2),
  chip: object(2, 3), hoof: alternate('objects', 2, 3), bite: alternate('objects', 2, 3),
  clap: alternate('objects', 2, 3),
  land: heavy, growl: heavy, ice: heavy, fire: heavy, servo: heavy,
  engine: { dir: 'elements', high: 2 },
  gust: alternate('elements', 2), splash: alternate('elements', 2), drop: alternate('elements', 2),
  whistle: alternate('elements', 2), heart: alternate('elements', 2),
  rubble: alternate('elements', 2), spray: alternate('elements', 2),
  chant: { dir: 'instrument' }, choir: { dir: 'instrument' },
  shot: alternate('action', 2), pistol: { ...alternate('action', 2), gain: 1.1 },
  buckshot: { ...single, gain: 1.08 },
  burst: single, flurry: single, reed: single, pulse: single, ping: single,
  spark: alternate('action', 2), surge: { dir: 'action', low: 2 }, ray: { dir: 'action', low: 2 },
  chime: { dir: 'action', low: 2 }, gong: { dir: 'action', low: 2 }, drum: { dir: 'action', high: 2 },
  goose: single, duck: single, bray: single, roar: single,
  chainsaw: single, bike: single, jet: single, thunder: { ...single, gain: 1.13 },
  deal: alternate('action', 2, 3), slide: alternate('action', 2),
  unlock: alternate('action', 2), vault: alternate('action', 2),
};

const suffix = (take: Take) => take === 1 ? '' : '-' + take;
export function foleySound(name: Surface, rate: number) {
  const { low, high } = takes[name];
  const take = rate <= 0.84 ? low : rate >= 1.18 ? high : 1;
  return 'foley/' + name + suffix(take ?? 1);
}

function recording(path: string, volume: number, variants?: Take[]): SfxDefinition {
  const url = '/assets/entrances/' + path;
  // Several notes or projectiles can start during the same video frame.
  return {
    url: url + '.wav', volume, pitchJitter: 0, minInterval: 0, maxVoices: 8,
    variants: variants?.map(take => ({ url: url + suffix(take) + '.wav' })),
  };
}

export const RECORDINGS: SfxManifest = {};
for (const name of SURFACES) {
  const { dir, gain = 1.24, low, high, variants } = takes[name];
  for (const take of [1, low, high] as const) {
    if (!take) continue;
    const file = name + suffix(take);
    RECORDINGS['foley/' + file] = recording(dir + '/' + file, gain, variants);
  }
}
for (const name of INSTRUMENTS) {
  RECORDINGS['instrument/' + name] = recording('instrument/' + name, 1.32);
}
// Make space for the first prop over the character's music.
RECORDINGS['foley/vault']!.duck = { level: 0.72, hold: 0.32 };

// The lobby warm-up and the first draw may overlap. Only commit the cache
// once a context exists. A muted player can enable sound during a match.
const loads = new WeakMap<AudioManager, Promise<void>>();
export function prepareSounds(audio: AudioManager) {
  const pending = loads.get(audio);
  if (pending) return pending;
  const job = audio.load(RECORDINGS);
  if (audio.context) loads.set(audio, job);
  return job;
}
