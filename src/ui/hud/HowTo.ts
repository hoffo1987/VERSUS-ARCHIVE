import { flag, h, setText } from './dom';
import { isCalm } from './motion';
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

const ONLINE: typeof STEPS = [
  ['globe', 'Scegli', 'Apri Online con amici. Scegli un cassetto e premi Regole per scoprire come si vince.'],
  ['duo', 'Invita', 'Decidi i posti e crea la stanza. Condividi il link o il codice di cinque caratteri. Si parte appena siete tutti.'],
  ['trophy', 'Rigioca', 'Al verdetto votate Rivincita o Cambia modalità. Quando siete tutti d’accordo, il gruppo riparte con lo stesso codice.'],
];

export function buildHowTo(onClose: () => void, closeLabel = 'Ho capito', online?: { open(): void; click(): void }): HTMLDivElement {
  const heading = h('div','va-howto__head',null,h('h2','va-howto__title',{text:'Come si gioca'}));
  const steps = h('ol','va-howto__steps',{'aria-live':'polite'});
  const tools = h('span','va-howto__tools',{'aria-hidden':'true'});
  const extra = h('span');
  const paint = (friends: boolean) => {
    const rows = friends ? ONLINE : STEPS;
    steps.replaceChildren(...rows.map(([ic,title,line],i) =>
      h('li', 'va-howto__step', { style: `--i:${i}` },
        h('span', 'va-howto__seal', null, icon(ic)),
        h('span', 'va-howto__step-title', { text: title }),
        h('span', 'va-howto__step-line', { text: line }))));
    tools.replaceChildren(...(friends ? [icon('link')] : [icon('reroll'),icon('swap'),icon('link')]));
    setText(extra, friends ?
      'Hai un invito? Inserisci il nome e il codice. La stanza carica le regole per te. Se cade la linea, resta nella stessa scheda. Il gioco prova a ricollegarsi.' :
      'Ognuno ha un Cambia per scartare una pesca e uno Scambio finale. I personaggi affini danno bonus Sinergia.');
  };
  paint(false);
  const close = h('button', 'va-key va-key--brass', { type: 'button', 'data-howto-close': '' }, h('span', '', { text: closeLabel }));
  close.addEventListener('click', () => {
    close.blur();
    onClose();
  });
  const actions = h('div','va-howto__act',null,close);
  if (online) {
    const modes = h('div','va-howto__switch',{role:'group','aria-label':'Guida'});
    const open = h('button','va-key va-key--brass va-hidden',{type:'button','data-howto-open':''},icon('globe'),'Apri Online');
    open.onclick = () => { onClose(); online.open(); };
    actions.append(open);
    ['Classica','Online con amici'].forEach((label,i)=>{
      const key=h('button','va-key',{type:'button','data-manual':i,'aria-pressed':String(i===0)},label);
      key.onclick=()=>{
        if (key.getAttribute('aria-pressed')==='true') return;
        online.click();
        for(const other of modes.children) other.setAttribute('aria-pressed',String(other===key));
        flag(open,'va-hidden',i===0);
        flag(close,'va-key--brass',i===0);
        paint(i===1);
        if(!isCalm()) steps.animate([{opacity:.25,transform:'translateY(5px)'},{}],{duration:200,easing:'ease-out'});
      };
      modes.append(key);
    });
    heading.append(modes);
  }
  return h('div','va-howto__body',null,heading,steps,h('p','va-howto__extra',null,tools,extra),actions);
}
