import type { CinematicDef } from '../types';
import borrowed from './determination';

/**
 * PLACEHOLDER — asriel-dreemurr: the dedicated cutscene is still to be written (docs/CUTSCENES.md).
 * Until then it borrows «determination», the closest sequence in theme. The owner stays the original one, so
 * cinematicCard() puts this character's own name and tagline on the title card.
 */
const def: CinematicDef = {
  ...borrowed,
  id: 'hyper-goner',
  lineFits: undefined,
};

export default def;
