import type { TableOptions } from '../../net/tableProtocol';
import { BOSSES } from '../../game/modes/raid';
import { STAGES } from '../../game/modes/survival';
import { bestStage, puzzleRecord } from '../../game/modes/records';
import { card } from '../../game/modes/match';
import { h, type Child } from '../hud/dom';
import { icon, type IconName } from '../hud/glyphs';
import { face, pad } from './kit';

const tile = (mark: Child, tag?: string, kind = '') =>
  h('span', 'mx-etch ' + kind, null, h('b', '', null, mark), tag && h('small', '', null, tag));

const counter = (n: Child, label?: string, kind = '') => tile(n, label, 'is-round ' + kind);
const arrow = (name: IconName = 'chevron') => icon(name);
const die = (name: IconName, label: string, style = '') => tile(icon(name), label, 'is-card ' + style);
const route = (count: number, done: number) => h('div', 'mx-sockets', null,
  ...Array.from({ length: count }, (_, i) => h('i', i < done ? 'is-full' : '', null, i < done ? icon('check') : i + 1)));

/** A short example on the nameplate and in the manual. All numbers are public
 * setup values or local records. Never take sample cards from the live deck. */
export function diagram(cfg: TableOptions): HTMLElement {
  const { format, seats, silent, day } = cfg;
  const panel = (caption: string, ...parts: Child[]) =>
    h('figure', 'mx-diagram', { 'data-demo': format },
      h('div', 'mx-model', { 'aria-hidden': 'true' }, ...parts), h('figcaption', '', null, caption));

  switch (format) {
    case 'box':
      return panel('Chi propone tiene lo scarto', die('eye', 'Aperta'), arrow('swap'), die('lock', 'Sigillata', 'is-dark'));
    case 'market':
      return panel('Bonus per ogni turno invenduto', ...[3, 6, 9, 12].map((n) => counter('+' + n, undefined, 'is-coin')));
    case 'gift':
      return panel('Sette regali a testa, poi due scambi', counter('P1', undefined, 'is-red'),
        die('cards', 'Al rivale', 'is-ribbon'), counter('P2', undefined, 'is-blue'));
    case 'allin':
      return panel('Alza la posta una volta a partita',
        counter('1', 'Se si ritira', 'is-coin'), arrow('blades'), counter('2', 'Se accetta', 'is-red'));
    case 'comeback':
      return panel('Il risultato precedente resta valido',
        die('close', 'Sconfitto', 'is-dark'), arrow('reroll'), die('place', 'Rientro'));
    case 'bank':
      return panel('Un Banco e ' + (seats - 1) + ' votanti per mano',
        counter('A', undefined, 'is-red'),
        h('span', 'mx-waveform', null, ...[2, 4, 7, 3, 6, 9, 7, 5, 8, 4, 2].map((v, i) =>
          h('i', '', { style: '--h:' + v + ';--i:' + i }))), counter('B', undefined, 'is-blue'));
    case 'pairs':
      return panel(silent ? 'Una parola al compagno' : 'Uno recluta, il compagno piazza',
        counter('1 + 3', 'Rossi', 'is-red'), arrow(silent ? 'lock' : 'soundOn'), counter('2 + 4', 'Blu', 'is-blue'));
    case 'thrones':
      return panel('La puntata raddoppia i tuoi punti', counter('3', 'Primo', 'is-coin'),
        counter('1', 'Secondo'), die('lock', 'Puntata ×2', 'is-dark'));
    case 'auction': {
      const games = seats * (seats - 1) / 2;
      return panel(games === 1 ? 'Un solo incontro decide il titolo' : 'Girone di ' + games + ' incontri',
        counter('100', 'Crediti', 'is-coin'), arrow(), tile(seats * 7, 'Lotti'), arrow(), tile(seats - 1, seats === 2 ? 'Rivale' : 'Rivali'));
    }
    case 'king':
      return panel('Taglia di 2 punti dopo tre vittorie',
        tile(icon('crown'), 'Campione'), arrow(), tile('−5', 'Fatica'), arrow(), counter('10', 'Traguardo', 'is-coin'));
    case 'raid': {
      const boss = card(BOSSES[cfg.boss]!.id);
      return panel('Servono 4 vittorie contro ' + boss.name, face(boss), route(7, 4));
    }
    case 'puzzle': {
      const record = puzzleRecord(day);
      return panel((day ? 'Giornaliera' : 'Sette Cult') + ' · record ' + record.best + ' su 7', route(7, record.best));
    }
    case 'survival': {
      const best = bestStage();
      return panel('Tre guardiani prima del Consiglio', h('div', 'mx-atlas', null, ...STAGES.map((name, i) => {
        const guard = (i + 1) % 3 === 0;
        const medal = guard || i === 9;
        return h('span', (medal ? 'is-guard ' : '') + (i < best ? 'is-complete' : ''), { title: name },
          medal ? icon(guard ? 'flame' : 'trophy') : pad(i + 1));
      })));
    }
  }
}
