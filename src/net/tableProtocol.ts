/** Shared by the relay and the rules. A seat is a person, a side is one of the two rails of the table. */
export const FORMATS = {
  box: [2, 2],
  market: [2, 2],
  gift: [2, 2],
  auction: [2, 6],
  bank: [3, 8],
  pairs: [4, 4],
  thrones: [3, 6],
  king: [3, 10],
  raid: [1, 4],
  puzzle: [1, 4],
  allin: [2, 2],
  comeback: [2, 2],
  survival: [1, 4],
} as const;

export type Format = keyof typeof FORMATS;

/** Names can repeat, including the default chosen by several guest devices. Seats cannot. */
export function seatNames(names: string[]): string[] {
  const keys = names.map((s) => s.trim().normalize('NFC').toLowerCase());
  const seen = new Set<string>();
  return names.map((name,i) => {
    let label = name || 'P' + (i + 1);
    if (keys.indexOf(keys[i]!) !== keys.lastIndexOf(keys[i]!)) label += ' · ' + (i + 1);
    while (seen.has(label.toLowerCase())) label += ' · ' + (i + 1);
    seen.add(label.toLowerCase());
    return label;
  });
}
export const VERSUS = ['box', 'market', 'gift', 'allin', 'comeback', 'pairs'] as const;
export type VersusFormat = typeof VERSUS[number];
export const isVersus = (id: Format): id is VersusFormat => VERSUS.some((f) => id === f);

export interface TableOptions {
  format: Format;
  seats: number;
  allIn: boolean;
  comeback: boolean;
  silent: boolean;
  /** Index of a raid boss. */
  boss: number;
  /** Complete rotations of the bank. */
  laps: number;
  /** 0 = permanent seven-Cult challenge, otherwise a UTC day number. */
  day: number;
}

export function tableOptions(format: Format, seats: number = FORMATS[format][0], o: Partial<TableOptions> = {}): TableOptions {
  const [min, max] = FORMATS[format];
  return {
    format, seats: Number.isInteger(seats) ? Math.min(max, Math.max(min, seats)) : min,
    allIn: format === 'allin' || (isVersus(format) && o.allIn === true),
    comeback: format === 'comeback' || (isVersus(format) && o.comeback === true),
    silent: format === 'pairs' && o.silent === true,
    boss: format === 'raid' && Number.isInteger(o.boss) && o.boss! >= 0 && o.boss! < 6 ? o.boss! : 0,
    laps: format === 'bank' && (o.laps === 1 || o.laps === 3) ? o.laps : 2,
    day: format === 'puzzle' && Number.isInteger(o.day) && o.day! > 0 && o.day! < 1_000_000 ? o.day! : 0,
  };
}

const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function parseTable(o: unknown): TableOptions | null {
  if (!object(o) || typeof o.format !== 'string' || !Object.hasOwn(FORMATS, o.format) || typeof o.seats !== 'number') return null;
  const cfg = tableOptions(o.format as Format, o.seats, o as Partial<TableOptions>);
  return cfg.seats === o.seats ? cfg : null;
}

const COMMANDS = [
  'put', 'reroll', 'offer', 'take', 'recruit', 'hint', 'swap', 'pass', 'raise', 'call', 'fold', 'return',
  'choose', 'bid', 'vote', 'crown', 'attack', 'bet', 'fight', 'next', 'reward', 'train', 'adopt', 'tag',
  'recover', 'refresh', 'back', 'again', 'withdraw',
] as const;
export type Command = typeof COMMANDS[number];

/** Only choices cross the wire. Card identities, bonuses, credits, scores and turns are derived locally. */
export interface Move {
  t: Command;
  a: number;
  b: number;
  text?: string;
}
export interface TableAction {
  epoch: number;
  step: number;
  move: Move;
}

export const move = (t: Command, a = 0, b = 0): Move => ({ t, a, b });

const bounded = (x: unknown, max: number): x is number => typeof x === 'number' && Number.isInteger(x) && x >= 0 && x <= max;
export function parseAction(o: unknown): TableAction | null {
  if (!object(o) || !bounded(o.epoch, 9999) || !bounded(o.step, 1_000_000) || !object(o.move)) return null;
  const { t, a, b, text } = o.move;
  if (!COMMANDS.some((c) => c === t) || !bounded(a, 100) || !bounded(b, 100)) return null;
  const m = move(t as Command, a, b);
  if (text !== undefined) {
    if (typeof text !== 'string' || (m.t !== 'choose' && m.t !== 'hint')) return null;
    m.text = text.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, m.t === 'hint' ? 28 : 100);
  }
  return { epoch: o.epoch, step: o.step, move: m };
}
