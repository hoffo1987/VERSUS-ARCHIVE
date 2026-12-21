import type { Bout } from '../../game/modes/match';
import { h } from '../hud/dom';

export function raidMeter(b: Bout, revealed: boolean): HTMLElement {
  const goal = b.goal!;
  const wins = b.scores[0] - (!revealed && b.round.winner === 0 ? 1 : 0);
  return h('div', 'mx-raid-meter', { role: 'img', 'aria-label': 'Vittorie ' + wins + ' su ' + goal + ' richieste' },
    ...Array.from({ length: goal }, (_, i) => h('i', i < wins ? 'is-hit' : '')),
    h('span', '', null, wins >= goal ? '✓ ' + wins : wins + '/' + goal));
}
