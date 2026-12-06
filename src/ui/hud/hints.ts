/**
 * Progressive hints (docs/UI-DESIGN.md §1 «Suggerimenti progressivi»): the first 2 decisions of each kind carry a
 * longer explanation in the prompt, then the prompt shortens. Counts persist in localStorage
 * (`va.hint.place`, `va.hint.swap`, `va.hint.reroll`); without storage (private mode, blocked) they live in memory
 * for the session.
 */

export type HintKind = 'place' | 'swap' | 'reroll';

/** Decisions of each kind that carry a hint. */
const HINTED = 2;

const KEY: Readonly<Record<HintKind, string>> = {
  place: 'va.hint.place',
  swap: 'va.hint.swap',
  reroll: 'va.hint.reroll',
};

const memory = new Map<HintKind, number>();

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // access itself can throw (blocked third-party storage)
  }
}

function read(kind: HintKind): number {
  const mem = memory.get(kind);
  if (mem !== undefined) return mem;
  let n = 0;
  try {
    const raw = storage()?.getItem(KEY[kind]);
    const v = raw ? Number.parseInt(raw, 10) : 0;
    n = Number.isFinite(v) && v > 0 ? v : 0;
  } catch {
    n = 0;
  }
  memory.set(kind, n);
  return n;
}

function write(kind: HintKind, n: number): void {
  memory.set(kind, n);
  try {
    storage()?.setItem(KEY[kind], String(n));
  } catch {
    // quota or blocked storage: the in-memory count still serves this session
  }
}

/**
 * Which hint the next decision of `kind` shows: 1 = first, 2 = second, 0 = none (already seen twice).
 * Pure read: call `consume(kind)` once the decision is actually made.
 */
export function hint(kind: HintKind): 0 | 1 | 2 {
  const n = read(kind);
  return n >= HINTED ? 0 : ((n + 1) as 1 | 2);
}

/** A decision of `kind` was made: the next one moves to the following hint (stops counting at 2). */
export function consume(kind: HintKind): void {
  const n = read(kind);
  if (n < HINTED) write(kind, n + 1);
}

/** Forget every hint count (back to the first hint). */
export function resetHints(): void {
  for (const kind of Object.keys(KEY) as HintKind[]) {
    memory.delete(kind);
    try {
      storage()?.removeItem(KEY[kind]);
    } catch {
      // nothing stored to forget
    }
  }
}

/** Hint texts by kind and level (index 1 and 2; `null` = no text at that level). */
const TEXT: Readonly<Record<HintKind, readonly [null, string | null, string | null]>> = {
  place: [
    null,
    'Metti il numero grande dove supera il "vs" (l\'avversario adesso): vinci quella categoria · 1–7',
    '"vs libero": l\'avversario non ha ancora riempito quella categoria · R = reroll',
  ],
  swap: [null, 'Puoi scambiare di posto 2 tue lastre, una volta sola', null],
  reroll: [null, 'Reroll: scarti questo personaggio e ne peschi un altro, una volta sola · R', null],
};

/** The hint sentence for `kind` at level `n` (from `hint(kind)`), or `null` when there is none. */
export function hintText(kind: HintKind, n: 0 | 1 | 2): string | null {
  return n === 0 ? null : TEXT[kind][n];
}

/** The short placement prompt, once the hints are over. */
export const placeQuestion = (name: string): string => `Dove piazzi ${name}?`;

/** Captain note, shown in the first 2 swaps (with the swap hint level 1 or 2). */
export const CAPTAIN_NOTE = 'Il Capitano (7) dà l\'aura alle altre 6: spostarlo cambia tutto';
