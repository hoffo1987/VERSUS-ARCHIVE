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

// The desktop WebGPU boot has time between shader batches. An uncapped
// render loop can starve idle callbacks for the whole first turn, leaving
// e.g. the 512 x 128 flame brush to be baked on the reveal frame.
const jobs = (function* () { yield* reflectionJobs(); yield* brushJobs(); })();
const stop = performance.now() + 8000;
let bootBake = false;
function run(idle?: IdleDeadline): void {
  if (idle && bootBake) return;
  const until = performance.now() + 2;
  while ((!idle || idle.timeRemaining() > 1) && performance.now() < until) {
    if (jobs.next().done) return;
  }
  if (!idle) setTimeout(run, 0);
  else if (performance.now() < stop) requestIdleCallback(run);
}

export function prepareEntranceTextures(): void {
  if (bootBake) return;
  bootBake = true;
  run();
}
if (typeof requestIdleCallback === 'function') requestIdleCallback(run);

export function entranceFor({ id, rarity }: CharacterData) {
  const take = TAKES[id];
  return take && rarity !== 'mythic' ? production(take, rarity, rarity === 'epic' ? OPENINGS[id] : undefined) : undefined;
}
