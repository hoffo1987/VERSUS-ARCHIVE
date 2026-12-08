import type { CinematicDef } from '../types';
import placeholder from './hakai';

/**
 * PLACEHOLDER — asriel-dreemurr: the dedicated cutscene is being written (docs/CUTSCENES.md).
 * Until then the sequence borrows a generic one so the roster stays playable.
 */
const def: CinematicDef = {
  ...placeholder,
  id: 'hyper-goner',
  owner: null,
  lineFits: undefined,
};

export default def;
