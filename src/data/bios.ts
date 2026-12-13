import { Lazy } from './lazy';

/**
 * Mini descrizioni dei personaggi («fascicolo»), lette dal sigillo accanto al nome.
 * Stanno in bios.json (id → testo, 120–260 caratteri) e si caricano a parte, dopo l'avvio,
 * così il bundle iniziale non porta 600 paragrafi che servono solo a chi li apre.
 */
const BIOS = new Lazy<Readonly<Record<string, string>>>(() => import('./bios.json').then((m) => m.default as Record<string, string>));

export function loadBios(): Promise<Readonly<Record<string, string>>> {
  return BIOS.load();
}

/** The description if it is already loaded (undefined otherwise: call loadBios). */
export function bioOf(id: string): string | undefined {
  return BIOS.now?.[id];
}
