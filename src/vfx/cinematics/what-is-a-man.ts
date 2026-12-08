import type { CinematicDef } from '../types';
import placeholder from './hakai';

/**
 * PLACEHOLDER — dracula-castlevania: the dedicated cutscene is being written (docs/CUTSCENES.md).
 * Until then the sequence borrows a generic one so the roster stays playable.
 */
const def: CinematicDef = {
  ...placeholder,
  id: 'what-is-a-man',
  owner: null,
  lineFits: undefined,
};

export default def;
