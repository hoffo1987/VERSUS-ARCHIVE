import type { CinematicDef } from '../types';
import placeholder from './hakai';

/**
 * PLACEHOLDER — father: the dedicated cutscene is being written (docs/CUTSCENES.md).
 * Until then the sequence borrows a generic one so the roster stays playable.
 */
const def: CinematicDef = {
  ...placeholder,
  id: 'god-in-the-flask',
  owner: null,
  lineFits: undefined,
};

export default def;
