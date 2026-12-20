import type { CharacterData } from '../../data/roster';
import { production } from './player';
import { cult } from './cult';
import { rare } from './rare';
import { epic } from './epic';
import { OPENINGS } from './epic/index';
import type { Book } from './score';

export const TAKES: Book = Object.freeze({ ...cult, ...rare, ...epic });

export function entranceFor({ id, rarity }: CharacterData) {
  const take = TAKES[id];
  return take && rarity !== 'mythic' ? production(take, rarity, rarity === 'epic' ? OPENINGS[id] : undefined) : undefined;
}
