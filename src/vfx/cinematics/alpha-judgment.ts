import type { CinematicDef } from '../types';
import borrowed from './light-of-judgment';

/**
 * PLACEHOLDER — arceus: the dedicated cutscene is still to be written (docs/CUTSCENES.md).
 * Until then it borrows «light-of-judgment», the closest sequence in theme. The owner stays the original one, so
 * cinematicCard() puts this character's own name and tagline on the title card.
 */
const def: CinematicDef = {
  ...borrowed,
  id: 'alpha-judgment',
  lineFits: undefined,
};

export default def;
