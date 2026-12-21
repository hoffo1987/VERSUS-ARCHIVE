import type { AudioManager, SfxManifest } from '../../../engine/AudioManager';
import { CinematicAudio } from '../../../engine/CinematicAudio';
import { SHOT_TIME } from './blocking';
import scoreURL from './local/sentry-score.mp3?url';

// The stems include the 450 ms prelude. Measured on the 24 and 60 fps
// captures, the contact ramp and hold add 300 ms, the title hold 50 ms.
// This conversion is only used for seeks, never for retiming the scene.
export function screenTime(t: number): number {
  const contact = t - (SHOT_TIME.CONTACT + .45);
  const landing = t - (SHOT_TIME.LAND + .45);
  const unit = (value: number) => Math.min(1, Math.max(0, value));
  return t + .11 * unit((contact + .11) / .11)
    + .06 * unit(contact / .003)
    + .13 * unit((contact - .003) / .17)
    + .05 * unit(landing / .003);
}

export const soundtrack = new CinematicAudio('/assets/cinematics/golden-void/scape.mp3', {
  url: scoreURL,
  title: 'Do I Wanna Know?',
  artist: 'Arctic Monkeys',
}, screenTime, 39.2, [8.98, 17.58, 23.32, 31.78, 37.07]);

// Kept out of the global sound bank. Only staging this performance
// requests these seven CC0 recordings. See assets/cinematics/golden-void/CREDITS.md.
const sounds = ['avenue', 'pulse', 'cloth', 'water', 'leather', 'corona', 'pressure'] as const;
export const FOLEY: SfxManifest = Object.fromEntries(sounds.map((name) => [
  'incursion_' + name,
  { url: '/assets/cinematics/golden-void/' + name + '.mp3', pitchJitter: 0, volume: 1 },
]));

const loading = new WeakSet<AudioManager>();

export function loadFoley(audio: AudioManager) {
  if (loading.has(audio)) return;
  const missing = Object.entries(FOLEY).filter(([id]) => !audio.has(id));
  if (!missing.length) return;
  loading.add(audio);
  void audio.load(Object.fromEntries(missing)).finally(() => loading.delete(audio));
}
