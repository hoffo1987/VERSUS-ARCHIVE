import type { Format } from '../../net/tableProtocol';

export const SECTIONS = {
  versus: 'Versus', party: 'Party', coop: 'Co-op', campaign: 'Campagna',
} as const;
export type Section = keyof typeof SECTIONS;
export type DisplayId = Format | 'access';

/** Entering an invitation is common to all tables, before the host's choice is known. */
export const ACCESS = { name: 'Serratura del caveau', ink: '#16625a', accent: '#93f4d8' };
export const displayStyle = (id: DisplayId) => id === 'access' ? ACCESS : CATALOG[id];

export interface Description {
  name: string;
  section: Section;
  time: string;
  interaction: string;
  art: string;
  ink: string;
  accent: string;
  line: string;
  rules: string[];
}

export const CATALOG: Record<Format, Description> = {
  box: {
    interaction: 'Apri il baule',
    name: 'Il Pacco', section: 'versus', time: '5–8 min', art: 'batman', ink: '#244468', accent: '#a2d9ff',
    line: 'Una lastra scoperta, una sigillata. Chi sceglie la categoria prende lo scarto.',
    rules: [
      'Guarda il personaggio a sinistra e l’unico tag della lastra coperta. Scegli una categoria libera per entrambi.',
      'Il rivale prende una delle due lastre. L’altra va a te. Il pacco si apre solo quando la scelta è definitiva.',
      'Invertite i ruoli a ogni offerta. Dopo sette offerte le squadre sono definitive. Nessuno scambio finale.',
    ],
  },
  market: {
    interaction: 'Muovi la bilancia',
    name: 'Mercato Nero', section: 'versus', time: '6–10 min', art: 'jinx', ink: '#274e44', accent: '#94e8c3',
    line: 'Le carte ignorate guadagnano valore. Quanto puoi aspettare prima che te le rubino?',
    rules: [
      'Prendi una delle tre offerte e scegli una categoria libera. Al suo posto entra una nuova lastra.',
      'Le due offerte rimaste guadagnano +3 per turno, fino a +12. La lastra conserva il bonus anche se la sposti.',
      'Dopo sette acquisti a testa avete uno scambio ciascuno, poi si combatte.',
    ],
  },
  gift: {
    interaction: 'Stappa la fiala',
    name: 'Regalo Avvelenato', section: 'versus', time: '6–10 min', art: 'harley-quinn', ink: '#70243b', accent: '#ffacbd',
    line: 'Costruisci la peggior squadra possibile. Poi spera che il tuo rivale non abbia fatto di peggio.',
    rules: [
      'Ogni turno piazzi una lastra nella squadra rivale. Cerca un punto debole e fai attenzione alle sinergie che regali.',
      'Finite le estrazioni, riprendi la tua squadra. Puoi cambiare due coppie di posto oppure passare una mossa.',
      'In battaglia vinci con la squadra che hai ricevuto e corretto.',
    ],
  },
  allin: {
    interaction: 'Lancia i dadi',
    name: 'All In', section: 'versus', time: '7–12 min', art: 'joker-p5', ink: '#7f271e', accent: '#ffb68a',
    line: 'Puoi vincere un duello senza combattere. Devi solo convincere il rivale a ritirarsi.',
    rules: [
      'Pesca e piazza sette lastre. Hai un cambio di pesca e uno scambio finale.',
      'Prima di un duello puoi alzare la posta una volta a partita. Se passi, conservi la possibilità per dopo.',
      'Chi riceve la sfida può ritirarsi e cedere un punto o accettare per giocarne due. Un pareggio dà zero.',
    ],
  },
  comeback: {
    interaction: 'Gira la clessidra',
    name: 'Ultima Possibilità', section: 'versus', time: '7–12 min', art: 'hulk', ink: '#3e552b', accent: '#c9eb88',
    line: 'Perdere un duello può essere la tua mossa migliore. Richiama lo sconfitto per la rivincita.',
    rules: [
      'Pesca e piazza sette lastre. Hai un cambio di pesca e uno scambio finale.',
      'Dopo una sconfitta in combattimento puoi richiamare la lastra appena battuta per una categoria ancora da giocare.',
      'Il titolare esce, i legami si ricalcolano. Il punto già assegnato resta. Un solo rientro per squadra.',
    ],
  },
  bank: {
    interaction: 'Vai in onda',
    name: 'Il Banco', section: 'party', time: '5–15 min', art: 'homer-simpson', ink: '#85561b', accent: '#ffda82',
    line: 'Scegli lo scontro più ingannevole. Ogni amico che sbaglia ti regala un punto.',
    rules: [
      'Il Banco vede due personaggi e sceglie una delle tre categorie. Può suggerire la verità o inventare una storia.',
      'Gli altri votano in segreto. Si confrontano i voti base dei personaggi, senza bonus e senza pareggi.',
      'Ogni previsione corretta vale 1. Ogni errore dà 1 al Banco. L’incarico ruota. Vince chi ha più punti dopo i giri scelti.',
    ],
  },
  pairs: {
    interaction: 'Invia un segnale',
    name: 'Draft a coppie', section: 'party', time: '8–14 min', art: 'naruto-uzumaki', ink: '#86502a', accent: '#ffc37c',
    line: 'Tu scegli chi combatterà. Il compagno decide dove. Bastano due parole per rovinare tutto.',
    rules: [
      'Posti 1 e 3 contro posti 2 e 4. Un compagno recluta tra due carte e l’altro piazza. Al prossimo turno i ruoli si invertono.',
      'Con Comunicazione interrotta chi recluta scrive una sola parola. Niente nomi, serie o categorie. Il compagno piazza alla cieca.',
      'Uno scambio finale per squadra. Le decisioni in battaglia passano da un compagno all’altro.',
    ],
  },
  thrones: {
    interaction: 'Accendi le gemme',
    name: 'Sette Troni', section: 'party', time: '8–18 min', art: 'wonder-woman', ink: '#42355f', accent: '#dcc3ff',
    line: 'Prendi una carta e passa le altre. Il campione che lasci andare potrebbe batterti.',
    rules: [
      'Scegli in segreto una carta e una categoria libera. Quando tutti hanno scelto, passa la mano rimasta al posto successivo.',
      'Dopo sette scelte punta su una categoria. Solo i tuoi punti in quel duello vengono raddoppiati.',
      'I due migliori salgono sul tavolo. Primo posto 3 punti, secondo 1. Primi pari a 2 ciascuno, secondi pari a 1. Vince il totale più alto.',
    ],
  },
  auction: {
    interaction: 'Batti il martello',
    name: 'Fantarchive', section: 'party', time: '15–35 min', art: 'tom-nook', ink: '#165650', accent: '#8de8d9',
    line: 'Cento crediti, sette acquisti. Costruisci la squadra e affronta tutti in campionato.',
    rules: [
      'A turno si apre a 1 credito. Rilancia o passa per uscire dal lotto. Chi offre di più prende la carta e la piazza.',
      'Conserva 1 credito per ogni slot che resterà vuoto. Se non puoi rilanciare, passi in automatico.',
      'Affronti ogni rivale una volta. Ogni vittoria vale 3 punti. Se un incontro finisce pari, decidono i capitani. A pari punti conta la differenza tra categorie vinte e perse.',
    ],
  },
  king: {
    interaction: 'Posa la corona',
    name: 'King of the Table', section: 'party', time: '8–20 min', art: 'kratos', ink: '#733b22', accent: '#ffbb73',
    line: 'Resta in piedi. Più resisti, più vale la taglia sulla tua testa.',
    rules: [
      'Hai sempre tre carte. Il primo giocatore manda un campione sul trono. A turno ogni sfidante sceglie chi mandargli contro.',
      'Ogni vittoria vale 1 punto e affatica il campione di 5 per i prossimi duelli. Cambia la categoria, resta il vincitore. A parità vince il difensore.',
      'Chi interrompe una serie di almeno tre vittorie incassa anche 2 punti di taglia. Vince chi raggiunge 10.',
    ],
  },
  raid: {
    interaction: 'Sveglia il boss',
    name: 'Raid Boss', section: 'coop', time: '5–10 min', art: 'thanos', ink: '#54365f', accent: '#f4c3ff',
    line: 'Un solo nemico affronta tutti e sette i vostri campioni. Servono quattro vittorie.',
    rules: [
      'A turno scegliete una delle tre carte e la categoria in cui attaccare. Due cambi d’offerta e uno scambio finale in comune.',
      'Sfruttate i tag e l’aura del capitano. Il boss usa i propri voti più lo scudo indicato e il suo potere, senza copie né sinergie di squadra.',
      'Il boss cade se vincete almeno quattro duelli. Un pareggio non conta come vittoria.',
    ],
  },
  puzzle: {
    interaction: 'Ruota il cubo',
    name: 'Sette su sette', section: 'coop', time: '3–8 min', art: 'mr-bean', ink: '#1e4b56', accent: '#92e8f3',
    line: 'Sette carte, una sola soluzione. Puoi vincere tutte le categorie?',
    rules: [
      'Scegliete il rompicapo del giorno o la sfida permanente delle sette Cult contro Goku.',
      'Distribuite tutte le carte. Potete riordinarle liberamente prima di confermare. Tag, serie e capitano seguono le regole normali.',
      'Il boss combatte con i voti base. Per risolvere la sfida serve un 7–0. Riprovate la stessa mano, anche dopo aver visto i risultati.',
    ],
  },
  survival: {
    interaction: 'Solleva la spada',
    name: 'Multiverse Survival', section: 'campaign', time: '20–40 min', art: 'guts', ink: '#6e2824', accent: '#ffa886',
    line: 'Dieci tappe, tre vite. Porta una squadra di sconosciuti fino al Consiglio finale.',
    rules: [
      'Riordina la squadra prima di ogni battaglia. Vinci più categorie del rivale. Alle tappe 3, 6 e 9 un boss richiede quattro vittorie.',
      'Dopo una vittoria prendi un premio tra tre. Puoi reclutare i rivali, allenarti, aggiungere tag, ottenere cambi o richiamare riserve.',
      'Se perdi, consumi una vita e un sostituto prende il posto della lastra più battuta. Riprova la stessa tappa. La partita si salva sul dispositivo.',
    ],
  },
};

export function players(format: Format, min: number, max: number): string {
  return format === 'pairs' ? '2 contro 2' : min === max ? (min === 1 ? 'In solitaria' : '1 contro 1') : min + '–' + max + ' giocatori';
}
