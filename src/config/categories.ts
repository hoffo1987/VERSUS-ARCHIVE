/**
 * The 7 team categories, Captain rules and Synergy ("Sinergie d'Archivio") definitions.
 * Order = slot index = showdown order.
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

/* ──────────────────────────────────────────────────────────────────────────
   Captain
   ────────────────────────────────────────────────────────────────────────── */
export const CAPTAIN_SLOT = 6;

/**
 * Captain aura: the character in the CAP slot pushes every OTHER slot of the team.
 * CAP 46–57 → +1 … CAP 94–100 → +5. Shown as a brass halo on the table.
 */
export function captainAura(cap: number): number {
  return Math.max(0, Math.min(5, Math.round((cap - 40) / 12)));
}

export const CAPTAIN_RULES = {
  aura: 'Il Capitano dona +1…+5 (in base al suo CAP) a tutte le altre 6 categorie della squadra.',
  suddenDeath:
    'Parità finale? SUDDEN DEATH tra i Capitani: OVERALL (media delle 7 stat) + CAP/4 + aura del Capitano (+0…+5). Se ancora pari: lancio della moneta d\'archivio.',
} as const;

/** Sudden-death score for a captain. */
export function suddenDeathScore(stats: Record<StatKey, number>): number {
  const overall = STAT_KEYS.reduce((s, k) => s + stats[k], 0) / STAT_KEYS.length;
  return Math.round((overall + stats.cap / 4) * 10) / 10;
}

/* ──────────────────────────────────────────────────────────────────────────
   Synergies
   ────────────────────────────────────────────────────────────────────────── */
export const SYNERGY_TAGS = [
  'Villain',
  'Anti-Hero',
  'Speedster',
  'Godslayer',
  'Mecha',
  'Shonen',
  'RPG-Hero',
  'Cosmic',
  'Meme-Legend',
  'Swordmaster',
  'Brawler',
  'Genius',
  'Immortal',
  'Time-Bender',
  'Demon',
  'Marvel',
  'DC',
] as const;

export type SynergyTag = (typeof SYNERGY_TAGS)[number];

export interface SynergyDef {
  id: string;
  /** Display label (Italian, uppercase). */
  label: string;
  /** Filament colour on the table. */
  color: string;
  /** Bonus per linked slab when 2 / 3 / 4+ slabs share it. */
  bonus: readonly [number, number, number];
  blurb: string;
}

export const TAG_SYNERGIES: Record<SynergyTag, SynergyDef> = {
  Villain: { id: 'Villain', label: 'CONSIGLIO DEL MALE', color: '#B3261E', bonus: [3, 5, 7], blurb: 'I cattivi fanno rete.' },
  'Anti-Hero': { id: 'Anti-Hero', label: 'ZONA GRIGIA', color: '#9A6A44', bonus: [3, 5, 7], blurb: 'Nessuna regola, solo risultati.' },
  Speedster: { id: 'Speedster', label: 'SCIA CINETICA', color: '#F2C230', bonus: [4, 6, 8], blurb: 'La velocità chiama velocità.' },
  Godslayer: { id: 'Godslayer', label: 'DEICIDI', color: '#D4462A', bonus: [4, 6, 8], blurb: 'Hanno già ucciso un dio. O due.' },
  Mecha: { id: 'Mecha', label: 'RETE SERVO', color: '#9AA7B0', bonus: [3, 5, 7], blurb: 'Protocolli sincronizzati.' },
  Shonen: { id: 'Shonen', label: 'POTERE DELL\'AMICIZIA', color: '#FF7A1A', bonus: [3, 5, 8], blurb: 'Più sono, più urlano.' },
  'RPG-Hero': { id: 'RPG-Hero', label: 'PARTY COMPLETO', color: '#3FA77A', bonus: [3, 5, 7], blurb: 'Tank, DPS e un healer immaginario.' },
  Cosmic: { id: 'Cosmic', label: 'ALLINEAMENTO COSMICO', color: '#7B86FF', bonus: [4, 6, 8], blurb: 'Le stelle si mettono in fila.' },
  'Meme-Legend': { id: 'Meme-Legend', label: 'ASCENSIONE MEME', color: '#FF4FA3', bonus: [8, 10, 12], blurb: 'Il caos ha sempre ragione.' },
  Swordmaster: { id: 'Swordmaster', label: 'SCUOLA DELLA LAMA', color: '#CFD8E3', bonus: [3, 5, 7], blurb: 'Acciaio contro acciaio, insieme.' },
  Brawler: { id: 'Brawler', label: 'RISSA TOTALE', color: '#C9733A', bonus: [3, 5, 7], blurb: 'Pugni prima, domande mai.' },
  Genius: { id: 'Genius', label: 'CONSIGLIO DEI GENI', color: '#49C2D6', bonus: [3, 5, 7], blurb: 'Avevano già previsto tutto.' },
  Immortal: { id: 'Immortal', label: 'ETERNI', color: '#9BD36A', bonus: [3, 5, 7], blurb: 'Il tempo lavora per loro.' },
  'Time-Bender': { id: 'Time-Bender', label: 'PARADOSSO', color: '#E6B84C', bonus: [5, 7, 9], blurb: 'Il turno era già finito ieri.' },
  Demon: { id: 'Demon', label: 'PATTO DEMONIACO', color: '#8C2A4A', bonus: [3, 5, 7], blurb: 'Le maledizioni si sommano.' },
  Marvel: { id: 'Marvel', label: 'UNIVERSO MARVEL', color: '#E23636', bonus: [2, 4, 6], blurb: 'Excelsior.' },
  DC: { id: 'DC', label: 'UNIVERSO DC', color: '#2D6BFF', bonus: [2, 4, 6], blurb: 'Trinità e dintorni.' },
};

export const SERIES_SYNERGY: SynergyDef = {
  id: 'series',
  label: 'STESSA SERIE',
  color: '#F2EDE4',
  bonus: [6, 9, 12],
  blurb: 'Stesso universo narrativo: si conoscono, si coprono le spalle.',
};

/** Maximum synergy bonus a single slab can receive (keeps the numbers legible). */
export const SYNERGY_CAP_PER_SLAB = 12;

export function synergyBonus(def: SynergyDef, linked: number): number {
  if (linked < 2) return 0;
  return def.bonus[Math.min(2, linked - 2)]!;
}
