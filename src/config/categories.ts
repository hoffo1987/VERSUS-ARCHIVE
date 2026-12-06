/**
 * The 7 team categories. Order = slot index = showdown order.
 * (Phase 2 extends this module with Captain rules and Synergy definitions.)
 */
export type StatKey = 'pwr' | 'spd' | 'hax' | 'dur' | 'biq' | 'skl' | 'cap';

export interface CategoryDef {
  key: StatKey;
  /** Slot / showdown index, 0-based. */
  index: number;
  code: string;
  label: string;
  blurb: string;
}

export const CATEGORIES: readonly CategoryDef[] = [
  { key: 'pwr', index: 0, code: 'PWR', label: 'POTENZA', blurb: 'Forza fisica, output distruttivo, impatto bruto.' },
  { key: 'spd', index: 1, code: 'SPD', label: 'VELOCITÀ', blurb: 'Movimento, blitz, riflessi, iniziativa.' },
  { key: 'hax', index: 2, code: 'HAX', label: 'HAX / ABILITÀ', blurb: 'Poteri concettuali, realtà e tempo piegati.' },
  { key: 'dur', index: 3, code: 'DUR', label: 'RESISTENZA', blurb: 'Tanking, rigenerazione, sopravvivenza.' },
  { key: 'biq', index: 4, code: 'BIQ', label: 'INTELLIGENZA', blurb: 'Battle IQ, strategia, genio, manipolazione.' },
  { key: 'skl', index: 5, code: 'SKL', label: 'MAESTRIA', blurb: 'Tecnica marziale, armi, precisione assoluta.' },
  { key: 'cap', index: 6, code: 'CAP', label: 'CAPITANO', blurb: 'Aura, leadership, carisma, fattore clutch.' },
] as const;

export const STAT_KEYS: readonly StatKey[] = CATEGORIES.map((c) => c.key);
