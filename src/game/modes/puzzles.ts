import { CAPTAIN_SLOT, STAT_KEYS, captainAura } from '../../config/categories';
import { mulberry32, shuffle } from '../pool';
import { teamSynergy } from '../rules';
import { card, ordered, slots, type Card } from './match';

export const utcDay = () => Math.floor(Date.now() / 86_400_000);
const legends = ['goku', 'dio-brando', 'vergil', 'kirby', 'meruem', 'doctor-doom', 'sephiroth', 'superman', 'the-flash', 'madara-uchiha', 'thanos', 'alucard-hellsing'];
const cult = ['usopp', 'mr-bean', 'mr-satan', 'homer-simpson', 'peppino-spaghetti', 'l-lawliet', 'popeye'];

/**
 * Counting perfect line-ups need not build 5040 teams. The links of a card are
 * invariant under a permutation. Only the identity of the captain changes the aura.
 * Stop on the second solution: ambiguous deals are discarded.
 */
export function solutions(hand: Card[], enemy: Card, limit = 2): number {
  const syn = teamSynergy(hand, 'standard');
  const indices = [6, 0, 1, 3, 5, 2, 4];
  let found = 0;
  function search(depth: number, used: number, aura: number): void {
    if (depth === 7) { found++; return; }
    const key = STAT_KEYS[indices[depth]!]!;
    for (let j = 0; j < 7 && found < limit; j++) {
      if (used & (1 << j)) continue;
      const c = hand[j]!;
      if (c.stats[key] + syn.perSlot[j]! + aura <= enemy.stats[key]) continue;
      search(depth + 1, used | (1 << j), depth ? aura : captainAura(c.stats.cap));
    }
  }
  search(0, 0, 0);
  return found;
}

const specialists = slots.map((i) => ordered.filter((c) => c.rarity !== 'mythic' && c.stats[STAT_KEYS[i]!] >= 75));

/** Everyone gets the same puzzle for this UTC day, including after a retry or room resume. */
export function puzzle(day: number): { hand: Card[]; boss: Card } {
  const rng = mulberry32(Math.imul(day, 0x5ca1ab1e) ^ 0xc07e);
  for (let offset = 0; day > 0 && offset < legends.length; offset++) {
    const boss = card(legends[(day + offset) % legends.length]!);
    const pools = slots.map((i) => {
      const key = STAT_KEYS[i]!;
      return specialists[i]!.filter((c) => c.id !== boss.id && c.stats[key] > boss.stats[key] - (i === CAPTAIN_SLOT ? 4 : 9));
    });
    for (let tries = 0; tries < 240; tries++) {
      const hand: Card[] = [];
      for (const pool of pools) {
        const batch = pool.filter((c) => !hand.includes(c));
        if (!batch.length) break;
        hand.push(batch[Math.floor(rng() * batch.length)]!);
      }
      if (hand.length === 7 && solutions(hand, boss) === 1) return { hand: shuffle(hand, rng), boss };
    }
  }
  // The permanent challenge doubles as a safe fallback if the roster ever changes.
  return { hand: shuffle(cult.map(card), rng), boss: card('goku') };
}
