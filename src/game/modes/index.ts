import type { TableOptions } from '../../net/tableProtocol';
import { Auction } from './auction';
import { Bank, Thrones } from './ballots';
import { King } from './king';
import { Raid } from './raid';
import { Survival } from './survival';
import { Versus } from './versus';

export type Game = Auction | Bank | Thrones | King | Raid | Survival | Versus;

/** All entry points (local play, online log replay and tests) deal through this factory. */
export function createGame(options: TableOptions, names: string[], seed: number): Game {
  switch (options.format) {
    case 'auction': return new Auction(options, names, seed);
    case 'bank': return new Bank(options, names, seed);
    case 'thrones': return new Thrones(options, names, seed);
    case 'king': return new King(options, names, seed);
    case 'raid':
    case 'puzzle': return new Raid(options, names, seed);
    case 'survival': return new Survival(options, names, seed);
    default: return new Versus(options, names, seed);
  }
}
