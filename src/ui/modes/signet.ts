import type { Game } from '../../game/modes';
import type { Format } from '../../net/tableProtocol';
import { h } from '../hud/dom';

/** One engraved die per display piece. These stay recognisable at the size of the tablet's
 * header, where the fully lit model would steal room from the actual cards. */
const dies: Record<Format, string> = {
  box: 'M3 13V9Q3 5 7 5H25Q29 5 29 9V13H3V26H29V13 M7 5V26 M25 5V26 M12 11H20V19H12Z M16 14V16',
  market: 'M16 3V26 M8 28H24 M13 25H19 M5 10L27 6 M7 10L2 20H12L7 10 M2 20Q7 27 12 20 M25 7L20 17H30L25 7 M20 17Q25 24 30 17',
  gift: 'M11 4H21V8H11Z M13 8V13C0 18 5 29 11 29H21C27 29 32 18 19 13V8 M12 21A4 3.5 0 1 1 20 21L18 23V25H14V23Z M14.5 20V20.5 M17.5 20V20.5 M6 6V9 M4.5 7.5H7.5 M26 10V13 M24.5 11.5H27.5',
  allin: 'M4 3H21V20H4Z M8 7H8.5 M16 16H16.5 M12 11.5H12.5 M8 16H8.5 M16 7H16.5 M24 12H29V29H12V23 M24 24H24.5 M24 17H24.5 M17 24H17.5',
  comeback: 'M6 4H26 M6 28H26 M9 4V8C9 13 14 14 14 16C14 18 9 19 9 24V28 M23 4V8C23 13 18 14 18 16C18 18 23 19 23 24V28 M9 10H23 M10 25L16 21L22 25Z',
  bank: 'M10 9A6 6 0 0 1 22 9V16A6 6 0 0 1 10 16Z M6 13V16A10 10 0 0 0 26 16V13 M16 26V29 M11 29H21 M10 10H14 M10 14H14 M18 10H22 M18 14H22',
  pairs: 'M3 11H13V28H3Z M6 11V4 M6 16H10 M6 20H10 M6 24H9 M19 11H29V28H19Z M26 11V4 M22 16H26 M22 20H26 M22 24H25 M11 5Q16 1 21 5 M13 8Q16 6 19 8',
  thrones: 'M7 17L6 10L10 13L12 6L15 10L16 3L18 10L21 6L22 13L26 10L25 17 M4 17H9V22H23V17H28V26H4Z M6 26V29 M26 26V29 M16 14L18 16L16 18L14 16Z',
  auction: 'M10 10L18 2L22 6L14 14Z M18 18L26 10L30 14L22 22Z M16 12L20 16 M21 7L25 11 M17 14L4 27L2 25L15 12 M14 29V26H29V29Z',
  king: 'M5 22L2 8L10 15L16 4L22 15L30 8L27 22Z M5 25H27V28H5Z M16 13L18 16L16 19L14 16Z',
  raid: 'M8 11Q16 1 24 11L24 25L19 28L16 19L13 28L8 25Z M8 17Q1 14 2 4Q4 10 8 11 M24 17Q31 14 30 4Q28 10 24 11 M8 14L14 17 M24 14L18 17 M16 9V14',
  puzzle: 'M16 2L29 9V23L16 30L3 23V9Z M3 9L16 16L29 9 M16 16V30 M9 6L23 13V26 M9 26V13L23 6 M3 16L16 23L29 16',
  survival: 'M16 28L10 21L15 17L20 21L16 28 M10 21L3 27H29L20 21 M16 18L16 4 M14 5L16 2L18 5 M11 8H21 M13 8L14 18 M19 8L18 18 M5 10V16 M2 13H8 M26 4V10 M23 7H29',
};

export function signet(f: Format) {
  const ring = h('span', 'mx-signet', { 'aria-hidden': 'true' });
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 32 32');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.1');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const die = document.createElementNS(svg.namespaceURI, 'path');
  die.setAttribute('d', dies[f]);
  svg.append(die);
  ring.append(svg);
  return ring;
}

/** The lamp bank measures a different physical count for each rule. Only public
 * information goes to the strip, never the number on a concealed ballot. */
function reading(g: Game): [string, number, number] {
  switch (g.kind) {
    case 'auction': return ['Lotti', g.lot, g.lots.length];
    case 'king': return ['Miglior punteggio', Math.max(...g.scores), 10];
    case 'survival': return ['Tappe superate', g.chapters.filter(c => c.win).length, 10];
    case 'versus':
      if (g.placed < 14) return g.options.format === 'box' ? ['Offerte', g.placed / 2, 7] : ['Carte piazzate', g.placed, 14];
      return ['Duelli', g.bouts.length, 7];
    case 'bank': return ['Mani', g.bouts.length, g.total];
    case 'thrones': return ['Mani passate', g.turn, 7];
    case 'raid': return ['Squadra', g.crew.filter(Boolean).length, 7];
  }
}

export function lights(g: Game) {
  if (g.end) return null;
  const [name, n, total] = reading(g);
  const number = Math.min(n, total);
  const caption = name + ' · ' + number + '/' + total;
  const lanterns = Array.from({ length: total }, (_, i) =>
    h('i', i < number ? 'is-done' : i === number ? 'is-next' : '', { 'aria-hidden': 'true' }));
  return h('div', 'mx-gauge' + (total > 14 ? ' is-dense' : ''), { title: caption, 'aria-label': caption, role: 'img' },
    h('span', 'mx-gauge-face', null, ...lanterns));
}

/** Snapshot on the spine of the book and in the table menu. Only the public
 * counter is printed here, including when a device is changing hands. */
export function counterfoil(g: Game) {
  const gauge = lights(g);
  return h('div', 'mx-counterfoil', null,
    h('span', '', null, gauge?.title ?? g.verdict?.title), gauge);
}
