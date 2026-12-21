import type { EntranceContext } from '../types';

export const INSTRUMENTS = ['piano', 'lyre', 'comb', 'bell', 'guitar', 'bamboo'] as const;
type Instrument = typeof INSTRUMENTS[number];

// E minor, from the wound low E to the first string. Both the pick and
// the moving strings use this timing, including the slight acceleration.
export const STRUM = [
  [0, 82.41], [0.039, 123.47], [0.075, 164.81],
  [0.108, 196], [0.139, 246.94], [0.168, 329.63],
] as const;

// Jin's breath spans the three pitches. The same two bends pass through
// the grass and the instrument without retriggering the attack.
export const BENDS = [0.217, 0.368] as const;

/** Fire from the instrument's own animation callback so a pause or skip cannot
 * leave a tune running ahead of the action. Pitch is relative to the sample. */
export function instrument(ctx: EntranceContext, name: Instrument) {
  const key = 'instrument/' + name;
  return (semitones: number, volume: number, pan = 0, duration?: number) =>
    ctx.fx.sfx(key, { rate: 2 ** (semitones / 12), volume, pan, duration });
}
