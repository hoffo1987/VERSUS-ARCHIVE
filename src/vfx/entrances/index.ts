import type { CharacterData } from '../../data/roster';
import { production } from './player';
import { cult } from './cult';
import { rare } from './rare';
import { epic } from './epic';
import { OPENINGS } from './epic/index';
import type { Book } from './score';
import { brushJobs } from './strokes';
import { reflectionJobs } from './reflection';
export { prepareSounds } from './recordings';

export const TAKES: Book = Object.freeze({ ...cult, ...rare, ...epic });

// Use spare frames after the loading curtain. No scenes or timelines are
// created. A draw can always use the identical synchronous path first.
if (typeof requestIdleCallback === 'function') {
  const jobs = (function* () { yield* reflectionJobs(); yield* brushJobs(); })();
  const stop = performance.now() + 8000;
  const run = (idle: IdleDeadline) => {
    const until = performance.now() + 2;
    while (idle.timeRemaining() > 1 && performance.now() < until) {
      if (jobs.next().done) return;
    }
    if (performance.now() < stop) requestIdleCallback(run);
  };
  requestIdleCallback(run);
}

export function entranceFor({ id, rarity }: CharacterData) {
  const take = TAKES[id];
  return take && rarity !== 'mythic' ? production(take, rarity, rarity === 'epic' ? OPENINGS[id] : undefined) : undefined;
}
