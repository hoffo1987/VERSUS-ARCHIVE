/**
 * Mini descrizioni dei personaggi («fascicolo»), lette dal sigillo accanto al nome.
 * Stanno in bios.json (id → testo, 120–260 caratteri) e si caricano a parte, dopo l'avvio,
 * così il bundle iniziale non porta 600 paragrafi che servono solo a chi li apre.
 */
let cache: Readonly<Record<string, string>> | null = null;
let pending: Promise<Readonly<Record<string, string>>> | null = null;

export function loadBios(): Promise<Readonly<Record<string, string>>> {
  if (cache) return Promise.resolve(cache);
  pending ??= import('./bios.json')
    .then((m) => (cache = m.default as Record<string, string>))
    .catch((err: unknown) => {
      pending = null; // a later click retries
      throw err;
    });
  return pending;
}

/** The description if it is already loaded (undefined otherwise: call loadBios). */
export function bioOf(id: string): string | undefined {
  return cache?.[id];
}
