import type { CharacterEntry } from '../../data/roster';
import type { PlayerId } from '../../engine/layout';
import type { IconName } from './glyphs';

/** The same console handles choices on the seven main keys and one or two end keys. */
export interface Order {
  id: string;
  label: string;
  icon: IconName;
  run(): void;
  disabled?: boolean;
  primary?: boolean;
  note?: string;
  selected?: boolean;
  /** A hand is centred in the tray. Its shortcuts follow the cards, not the physical wells. */
  shortcut?: string;
  /** A category order retains that cap's etched icon, name and numerical shortcut. */
  category?: number;
}

export function order(label: string, run: () => void, icon: IconName, id: string): Order {
  return { id, label, icon, run };
}
export function primary(label: string, run: () => void, icon: IconName, id: string): Order {
  return { ...order(label, run, icon, id), primary: true };
}

export interface DecisionPanel {
  heading: string;
  instruction: string;
  focus?: CharacterEntry;
  controls: Order[];
  keys?: Order[];
  kicker?: string;
  fields?: HTMLElement[];
}

export interface Desk {
  seat: PlayerId;
  title: string;
  caption: string;
  instruction: string;
  accent: string;
  focus?: CharacterEntry;
  fields: HTMLElement[];
  keys: (Order | undefined)[];
  actions: Order[];
  extra: Order[];
  waiting: boolean;
  categories: boolean;
  swap?: number[];
  sealed?: boolean;
  frozen?: number;
  highlighted?: number;
  premium?: number;
  hover?(slot: number | null): void;
  sound(): void;
}
