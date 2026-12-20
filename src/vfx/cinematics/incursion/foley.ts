import type { AudioManager, SfxManifest } from '../../../engine/AudioManager';

// Kept out of the global sound bank. Only staging this performance
// requests the seven original recordings made by incursion-foley.mjs.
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
