import type { DisplayId } from '../catalog';
import type { Workshop } from './Workshop';
import { lock } from './Lock';
import { mystery, scales, timepiece, venom, wager } from './versus';
import { broadcast, diadem, gavel, radios, throne } from './party';
import { cipher, odyssey, warden } from './quests';

/** Identical mechanisms for the miniature in the drawer and its working counterpart on the plinth. */
export const builders: Record<DisplayId, (k: Workshop) => void> = {
  access: lock,
  box: mystery, market: scales, gift: venom, allin: wager, comeback: timepiece,
  bank: broadcast, pairs: radios, auction: gavel, thrones: throne, king: diadem,
  raid: warden, puzzle: cipher, survival: odyssey,
};
