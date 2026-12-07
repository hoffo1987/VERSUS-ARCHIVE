import { h } from './dom';
import { icon, type IconName } from './glyphs';

/**
 * «Come si gioca»: three steps (Pesca → Piazza → Sfida), an icon and one sentence each, plus one line on the
 * tools. Built on demand for the title overlay and for the pause sheet.
 */
const STEPS: [IconName, string, string][] = [
  ['cards', 'Pesca', 'A turno pescate un personaggio dall’archivio.'],
  ['place', 'Piazza', 'Scegli in quale delle 7 categorie schierarlo: le statistiche sono sigillate, conta quello che sai di lui.'],
  ['trophy', 'Sfida', 'Solo ora si aprono i valori: categoria per categoria, vince chi ne prende di più.'],
];

export function buildHowTo(onClose: () => void, closeLabel = 'Ho capito'): HTMLDivElement {
  const steps = h('ol', 'va-howto__steps');
  STEPS.forEach(([ic, title, line], i) => {
    steps.appendChild(
      h(
        'li',
        'va-howto__step',
        { style: `--i:${i}` },
        h('span', 'va-howto__seal', null, icon(ic)),
        h('span', 'va-howto__step-title', { text: title }),
        h('span', 'va-howto__step-line', { text: line }),
      ),
    );
  });
  const close = h('button', 'va-key va-key--brass', { type: 'button', 'data-howto-close': '' }, h('span', '', { text: closeLabel }));
  close.addEventListener('click', () => {
    close.blur();
    onClose();
  });
  return h(
    'div',
    'va-howto__body',
    null,
    h('h2', 'va-howto__title', { text: 'Come si gioca' }),
    steps,
    h(
      'p',
      'va-howto__extra',
      null,
      h('span', 'va-howto__tools', { 'aria-hidden': 'true' }, icon('reroll'), icon('swap'), icon('link')),
      h('span', '', {
        text: 'Ognuno ha un Cambia per scartare una pesca e uno Scambio finale; personaggi affini danno bonus Sinergia.',
      }),
    ),
    h('div', 'va-howto__act', null, close),
  );
}
