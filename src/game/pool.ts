import { RARITY } from '../config/rarity';
import type { Rarity } from '../config/rarity';
import { ROSTER, type CharacterEntry } from '../data/roster';

/* ──────────────────────────────────────────────────────────────────────────
   Seeded randomness — a match is fully reproducible from its seed.
   ────────────────────────────────────────────────────────────────────────── */
export type Rng = () => number;

export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randomSeed(): number {
  return (Math.random() * 0xffffffff) >>> 0;
}

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

/* ──────────────────────────────────────────────────────────────────────────
   Match deck
   ────────────────────────────────────────────────────────────────────────── */
export const DRAFT_PICKS = 14;
export const SPARE_COUNT = 6;

export interface MatchDeck {
  seed: number;
  /** The 14 draft draws, in order (even = first player, odd = second). */
  main: CharacterEntry[];
  /** Reroll replacements, consumed in order. */
  spares: CharacterEntry[];
  quota: Record<Rarity, number>;
}

const SPARE_WEIGHTS: Record<Rarity, number> = { common: 0.36, rare: 0.34, epic: 0.22, mythic: 0.08 };

function pickWeighted(pool: CharacterEntry[], rng: Rng): CharacterEntry {
  const total = pool.reduce((s, c) => s + SPARE_WEIGHTS[c.rarity], 0);
  let r = rng() * total;
  for (const c of pool) {
    r -= SPARE_WEIGHTS[c.rarity];
    if (r < 0) return c;
  }
  return pool[pool.length - 1]!;
}

/**
 * Balanced-but-unpredictable deck:
 * - 2–3 MYTHIC guaranteed, 3–4 EPIC, 4–5 RARE, the rest CULT;
 * - mythics are split between the players (1–1 or 2–1, never 3–0); there is a mythic
 *   in each half of the draft and never two in a row;
 * - the remaining draws are shuffled several times and one of the fairest
 *   orders (rarity tiers split evenly between the players, mythics included) is kept,
 *   so the player with fewer mythics tends to get the stronger rest of the deck.
 */
export function buildDeck(seed: number, roster: readonly CharacterEntry[] = ROSTER): MatchDeck {
  const rng = mulberry32(seed);
  const buckets: Record<Rarity, CharacterEntry[]> = { common: [], rare: [], epic: [], mythic: [] };
  for (const c of roster) buckets[c.rarity].push(c);
  for (const r of Object.keys(buckets) as Rarity[]) shuffle(buckets[r], rng);

  const mythic = Math.min(buckets.mythic.length, rng() < 0.42 ? 3 : 2);
  const epic = Math.min(buckets.epic.length, 3 + (rng() < 0.5 ? 1 : 0));
  const rare = Math.min(buckets.rare.length, 4 + (rng() < 0.5 ? 1 : 0));
  const common = DRAFT_PICKS - mythic - epic - rare;
  const quota: Record<Rarity, number> = { common, rare, epic, mythic };

  const mythics = buckets.mythic.splice(0, mythic);
  const others = [...buckets.epic.splice(0, epic), ...buckets.rare.splice(0, rare), ...buckets.common.splice(0, common)];

  // mythic positions
  let mPos: number[] = [];
  for (let attempt = 0; attempt < 400; attempt++) {
    const cand = shuffle(Array.from({ length: DRAFT_PICKS }, (_, i) => i), rng).slice(0, mythic).sort((a, b) => a - b);
    const noAdjacent = cand.every((p, i) => i === 0 || p - cand[i - 1]! > 1);
    const bothHalves = mythic < 2 || (cand.some((p) => p < 7) && cand.some((p) => p >= 7));
    // both players must get at least one mythic (2 → 1–1, 3 → 2–1)
    const parity = mythic < 2 || new Set(cand.map((p) => p % 2)).size === 2;
    const notFirst = cand[0]! > 0; // let the vault warm up before the first OP drop
    if (noAdjacent && bothHalves && parity && notFirst) {
      mPos = cand;
      break;
    }
  }
  if (mPos.length !== mythic) mPos = [3, 10, 6].slice(0, mythic);

  // fairest of a few shuffles for the rest
  const free = Array.from({ length: DRAFT_PICKS }, (_, i) => i).filter((i) => !mPos.includes(i));
  let bestOrder = others.slice();
  let bestScore = Infinity;
  const weight = (c: CharacterEntry) => RARITY[c.rarity].tier * 10 + c.overall / 10;
  let mEven = 0;
  let mOdd = 0;
  mPos.forEach((p, i) => {
    if (p % 2 === 0) mEven += weight(mythics[i]!);
    else mOdd += weight(mythics[i]!);
  });
  for (let k = 0; k < 24; k++) {
    const order = shuffle(others.slice(), rng);
    let even = mEven;
    let odd = mOdd;
    order.forEach((c, j) => {
      const w = weight(c);
      if (free[j]! % 2 === 0) even += w;
      else odd += w;
    });
    const score = Math.abs(even - odd) + rng() * 4; // a little noise keeps it from being too "solved"
    if (score < bestScore) {
      bestScore = score;
      bestOrder = order;
    }
  }

  const main: CharacterEntry[] = new Array(DRAFT_PICKS);
  mPos.forEach((p, i) => (main[p] = mythics[i]!));
  free.forEach((p, j) => (main[p] = bestOrder[j]!));

  const used = new Set(main.map((c) => c.id));
  const rest = roster.filter((c) => !used.has(c.id));
  const spares: CharacterEntry[] = [];
  for (let i = 0; i < SPARE_COUNT && rest.length; i++) {
    const c = pickWeighted(rest, rng);
    spares.push(c);
    rest.splice(rest.indexOf(c), 1);
  }
  return { seed, main, spares, quota };
}
