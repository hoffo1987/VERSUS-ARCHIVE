import type { Openings } from './rig';
import { overture } from './overture';
import { blades } from './blades';
import { horizons } from './horizons';
import { panels } from './panels';
import { shadows } from './shadows';
import { machines } from './machines';
import { arena } from './arena';
import { thunder } from './thunder';
import { spirits } from './spirits';
import { legends } from './legends';
import { umbra } from './umbra';
import { abyss } from './abyss';

export const OPENINGS: Openings = Object.freeze({
  ...overture,
  ...blades,
  ...horizons,
  ...panels,
  ...shadows,
  ...machines,
  ...arena,
  ...thunder,
  ...spirits,
  ...legends,
  ...umbra,
  ...abyss,
});
