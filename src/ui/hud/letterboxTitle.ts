import type { MythicCard } from '../../vfx/EntranceDirector';
import { h } from './dom';

/** Centre both lines inside the upper 12.8% bar in the lab and the game.
 * Allow 60px on each side for the 44px settings key, its inset and a gap.
 * The type stays at its final tracking so the reveal never reflows text. */
export function letterboxTitle(card: MythicCard): HTMLDivElement {
  return h(
    'div',
    'fixed left-1/2 top-[6.4vh] -translate-x-1/2 -translate-y-1/2 text-center whitespace-nowrap pointer-events-none',
    { style: 'width:calc(100vw - 120px);container-type:inline-size' },
    h('div', 'display text-paper', { style: 'font-size:min(7vw,5.2vh,62px,8.8cqw);letter-spacing:.035em' }, card.title),
    h('div', 'label-mono', {
      style: 'color:#e1b977;margin-top:.94vh;font-size:min(2.15vw,1.58vh,14px,3.1cqw);letter-spacing:.18em',
    }, card.subtitle),
  );
}
