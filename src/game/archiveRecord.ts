const KEY = 'va.archive.unsealed';

/**
 * The archive's record of broken seals: a character's stats stay sealed (draft, final swap, gallery) until it has
 * fought in a showdown on this device; from then on the gallery shows its file in full.
 */
let ids: Set<string> | null = null;

function load(): Set<string> {
  if (ids) return ids;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown;
    ids = new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    ids = new Set();
  }
  return ids;
}

export function isUnsealed(id: string): boolean {
  return load().has(id);
}

export function markUnsealed(list: readonly string[]): void {
  const set = load();
  let changed = false;
  for (const id of list) {
    if (!set.has(id)) {
      set.add(id);
      changed = true;
    }
  }
  if (!changed) return;
  try {
    localStorage.setItem(KEY, JSON.stringify([...set]));
  } catch {
    /* private mode: the record lasts for the session */
  }
}
