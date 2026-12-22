import { NAME_MAX } from '../../net/protocol';
import { FORMATS, isVersus, seatNames, tableOptions, type Format, type TableOptions } from '../../net/tableProtocol';
import { card, type Card } from '../../game/modes/match';
import { BOSSES } from '../../game/modes/raid';
import { puzzle, utcDay } from '../../game/modes/puzzles';
import { bestStage, loadCampaign, puzzleRecord } from '../../game/modes/records';
import type { Survival } from '../../game/modes/survival';
import { CATALOG, players } from '../modes/catalog';
import type { TitleMenu } from './TitleMenu';
import { h } from './dom';
import { icon } from './glyphs';
import { isCalm } from './motion';

type Choice = 'classic' | Format;
type Drawer = Choice | 'random';
const shelves: { label: string; rows: Drawer[] }[] = [
  { label: 'Base e co-op', rows: ['classic', 'raid', 'puzzle', 'survival', 'random'] },
  { label: 'Versus', rows: ['box', 'market', 'gift', 'allin', 'comeback'] },
  { label: 'Party', rows: ['bank', 'pairs', 'thrones', 'auction', 'king'] },
];
const classic = {
  name: 'Classica', time: '7–12 min', ink: '#803a27',
  line: 'Pescate a turno e scegliete una categoria per ogni lastra. Vince chi conquista più duelli.',
  rules: ['Sette lastre e un cambio di pesca a testa.', 'Prima di combattere potete scambiare due lastre della vostra squadra.', 'Serie, capitani e tag in comune rafforzano la squadra.'],
};
export const titleOf = (o?: TableOptions) => o ? CATALOG[o.format].name : classic.name;
export const ruleOf = (o?: TableOptions) => {
  if (!o) return 'Sette categorie · uno contro uno';
  const extra = [
    o.allIn && o.format !== 'allin' && 'All In',
    o.comeback && o.format !== 'comeback' && 'Ultima Possibilità',
    o.silent && 'Una parola',
    o.format === 'pairs' && 'Rossi 1 e 3 · Blu 2 e 4',
    o.format === 'raid' && card(BOSSES[o.boss]!.id).name,
    o.format === 'bank' && o.laps * o.seats + ' duelli',
    o.format === 'puzzle' && (o.day ? 'Giornaliera' : 'Sette Cult'),
    o.format === 'survival' && 'Comando a turno',
  ].filter(Boolean);
  return extra.join(' · ') || CATALOG[o.format].line;
};

export interface LocalMatch {
  options?: TableOptions;
  names: string[];
  bots: number[];
  resume?: Survival;
}

/** All game settings belong to the same drawers and room, even before a relay is contacted. */
export class MatchSetup {
  readonly el = h('div', 'va-setup');
  private shelf = 0;
  private choice: Choice = 'classic';
  private active = false;
  private options: Partial<TableOptions> = {};
  private names: string[] = Array(10).fill('');
  private bots = new Set<number>();
  private count = 2;
  private fixedSeats = 0;
  private replace = false;
  private day = 0;
  local = false;
  private save: Survival | null = null;

  constructor(
    private readonly title: TitleMenu,
    private readonly click: () => void,
    private readonly spotlight: (card: Card | null) => void,
    private readonly start: (choice: LocalMatch) => void,
    private readonly label: (name: string, detail: string) => void,
  ) {
    title.tabs.append(...shelves.map(({ label }, i) => {
      const button = h('button', 'va-key', { type: 'button', text: label, 'data-shelf': i });
      button.onclick = () => {
        const first = shelves[i]!.rows.find(r => this.available(r));
        if (first) { this.click(); this.select(first); }
      };
      return button;
    }));
  }

  get config(): TableOptions | undefined {
    return this.choice === 'classic' ? undefined : tableOptions(this.choice, this.count, this.options);
  }

  open(local: boolean, selected?: TableOptions, seats = 0): void {
    this.active = true;
    this.fixedSeats = seats;
    this.local = local;
    this.save = local ? loadCampaign() : null;
    this.day = utcDay();
    this.select(selected?.format ?? 'classic', selected);
  }

  close(): void {
    if (!this.active) return;
    this.active = false;
    this.title.restoreDrawers();
  }

  /** The keyboard drives the same drawers (including the selected lamp,
   * mode miniature and pedestal) as a click. Skip incompatible seat counts. */
  navigate(key: string): boolean {
    if (!this.active || this.title.tabs.inert) return false;
    const details = this.el.querySelector('details')!;
    if (key === '?' || key === 'escape' && details.open) {
      this.click();
      details.open = !details.open;
      details.querySelector('summary')?.focus({preventScroll:true});
      return true;
    }
    const cycle = (index: number, length: number, step: number) => (index + step + length) % length;
    if (key === 'arrowleft' || key === 'arrowright') {
      const tabs = [...this.title.tabs.querySelectorAll<HTMLButtonElement>('button:enabled')];
      const index = tabs.findIndex(t => t.getAttribute('aria-pressed') === 'true');
      if (tabs.length > 1) tabs[cycle(index,tabs.length,key === 'arrowleft' ? -1 : 1)]!.click();
    } else if (['arrowup','arrowdown','home','end'].includes(key)) {
      const choices = this.title.items.filter(item => !item.disabled && item.dataset.format !== 'random');
      const index = choices.findIndex(item => item.dataset.format === this.choice);
      const next = key === 'home' ? 0 : key === 'end' ? choices.length - 1 :
        cycle(index,choices.length,key === 'arrowup' ? -1 : 1);
      choices[next]?.click();
    } else return false;
    this.title.items.find(item => item.dataset.format === this.choice)?.focus({ preventScroll:true });
    return true;
  }

  private available(id: Drawer): boolean {
    if (!this.fixedSeats || id === 'random') return true;
    const [min,max] = this.limits(id);
    return this.fixedSeats >= min && this.fixedSeats <= max;
  }

  private limits(id: Choice): [number, number] {
    if (id === 'classic') return [2, 2];
    if (this.local && id === 'survival') return [1, 1];
    const [min, max] = FORMATS[id];
    return [Math.max(this.local ? 1 : 2, min), max];
  }

  private select(id: Drawer, cfg?: TableOptions): void {
    if (!this.available(id)) return;
    if (id === 'random') {
      const bag = shelves.flatMap(s => s.rows).filter(x => x !== 'random' && x !== this.choice && this.available(x));
      if (!bag.length) return;
      id = bag[Math.floor(Math.random() * bag.length)]!;
      if (id === 'random') return;
    }
    this.shelf = shelves.findIndex(s => s.rows.includes(id));
    this.choice = id;
    this.replace = false;
    this.count = this.fixedSeats || (cfg?.seats ?? this.limits(id)[0]);
    this.options = { ...cfg };
    this.bots.clear();
    const rows = shelves[this.shelf]!.rows;
    Array.from(this.title.tabs.children).forEach((el, i) => {
      el.setAttribute('aria-pressed', String(i === this.shelf));
      (el as HTMLButtonElement).disabled = !shelves[i]!.rows.some(r => r !== 'random' && this.available(r));
    });
    this.title.drawers(rows.map(row => {
      if (row === 'random') return { id: row, name: 'A sorpresa', caption: 'Estrai una modalità' };
      if (!this.available(row)) return {
        id:row, unavailable:true, name:row === 'classic' ? classic.name : CATALOG[row].name,
        caption:(row === 'classic' ? '2 giocatori' : players(row, ...this.limits(row))) + ' · Non disponibile',
      };
      if (row === 'classic') return { id: row, name: classic.name, caption: '1 contro 1 · ' + classic.time };
      return { id: row, name: CATALOG[row].name, caption: players(row, ...this.limits(row)) + ' · ' + CATALOG[row].time };
    }), id, i => {
      this.click();
      if (rows[i] !== this.choice) this.select(rows[i]!);
    });
    this.render(true);
  }

  private key(id: string, label: string, action: () => void, picked?: boolean, locked = false): HTMLButtonElement {
    const b = h('button', 'va-key', { type: 'button', 'data-opt': id, disabled: locked, 'aria-pressed': picked === undefined ? null : String(picked) },
      locked && picked && icon('lock'), label);
    b.onclick = () => {
      this.click();
      this.replace = false;
      action();
      this.render(false);
      this.el.querySelector<HTMLElement>('[data-opt="' + id + '"]')?.focus({ preventScroll: true });
    };
    return b;
  }

  private render(changed: boolean): void {
    const f = this.choice;
    const def = f === 'classic' ? classic : CATALOG[f];
    const cfg = this.config;
    const [min, max] = this.limits(f);
    const row = (...nodes: (HTMLElement | false)[]) => h('div', 'va-setup__row', null, ...nodes);
    const note = (text: string) => h('p', 'va-setup__note', { text });
    const options = h('div', 'va-setup__options');
    const heading = h('h3', 'va-setup__title', { text: def.name });
    const details = h('details', 'va-setup__rules', null, h('summary', '', null, icon('help'), 'Regole'),
      ...def.rules.map(text => note(text)));
    this.el.style.setProperty('--mode-ink', def.ink);
    this.el.replaceChildren(h('div', 'va-setup__heading', null, heading, details),
      h('p', 'va-setup__line', { text: f === 'survival' && !this.local ? 'Dieci tappe, tre vite in comune. Il comando passa al compagno dopo ogni scontro.' : def.line }));
    const count = this.count;
    const noun = this.local ? 'Giocatori' : 'Posti in stanza';
    if (!this.fixedSeats && max > min) options.append(row(h('b', '', { text: noun }),
      this.key('less', '−', () => this.count--, undefined, count === min),
      h('strong', 'va-num', { text: count, 'data-seats': count, 'aria-live': 'polite' }),
      this.key('more', '+', () => this.count++, undefined, count === max)));
    let hero: Card | null = f === 'classic' ? null : card(CATALOG[f].art);
    if (cfg) {
      if (isVersus(cfg.format)) {
        options.append(row(
          this.key('allin', 'All In', () => this.options.allIn = !cfg.allIn, cfg.allIn, f === 'allin'),
          this.key('comeback', 'Ultima Possibilità', () => this.options.comeback = !cfg.comeback, cfg.comeback, f === 'comeback'),
        ));
        if (f === 'pairs') options.append(row(this.key('silent', 'Una sola parola', () => {
          this.options.silent = !cfg.silent;
          this.bots.clear();
        }, cfg.silent)), note('Rossi ai posti 1 e 3, blu ai posti 2 e 4.' + (cfg.silent ? ' Suggerisci una parola e il compagno piazza al buio.' : '')));
      }
      if (f === 'bank') options.append(row(h('b', '', { text: 'Giri' }), ...[1, 2, 3].map(n =>
        this.key('laps-' + n, n + ' · ' + n * count, () => this.options.laps = n, cfg.laps === n))),
        note(cfg.laps * count + ' duelli in totale. Il Banco cambia a ogni duello.'));
      if (f === 'raid') {
        const boss = BOSSES[cfg.boss]!;
        hero = card(boss.id);
        const turn = (step: number) => { this.options.boss = (cfg.boss + BOSSES.length + step) % BOSSES.length; };
        options.append(row(this.key('prev-boss', '‹', () => turn(-1)),
          h('b', 'va-setup__boss', null, hero.name, h('small', '', null, 'Scudo +' + boss.armor + ' · ' + (cfg.boss + 1) + '/' + BOSSES.length)),
          this.key('next-boss', '›', () => turn(1))), note(boss.power + ' · ' + boss.rule));
      }
      if (f === 'puzzle') {
        const record = puzzleRecord(cfg.day);
        hero = puzzle(cfg.day).boss;
        options.append(row(this.key('fixed', 'Sette Cult', () => this.options.day = 0, !cfg.day),
          this.key('daily', 'Giornaliera', () => this.options.day = this.day, !!cfg.day)),
          note('7–0 contro ' + hero.name + ' · Record ' + record.best + '/7 · Tentativi ' + record.attempts));
      }
      if (f === 'survival' && this.local) {
        const save = this.save;
        options.append(note('Salvataggio automatico · Record ' + bestStage() + '/10'));
        if (save) {
          const resume = h('button', 'va-key va-key--brass', { type: 'button', 'data-resume': '' }, icon('archive'), 'Riprendi · Tappa ' + save.stage + '/10');
          resume.onclick = () => { this.click(); this.start({ options: save.options, names: save.names, bots: [], resume: save }); };
          options.append(resume);
          if (this.replace) options.append(note('La nuova corsa sostituirà quella salvata.'));
        }
      }
    }
    if (this.local) {
      const allowBots = !cfg?.silent && f !== 'raid' && f !== 'puzzle' && f !== 'survival';
      const seats = h('div', 'va-setup__names');
      for (let i = 0; i < count; i++) {
        const cpu = this.bots.has(i);
        const name = 'Giocatore ' + (i + 1);
        const input = h('input', 'va-input', { type: 'text', 'data-player': i, maxlength: NAME_MAX, placeholder: name,
          'aria-label': name, disabled: cpu, autocomplete: 'off', spellcheck: 'false' });
        input.value = cpu ? 'CPU ' + (i + 1) : this.names[i]!;
        input.oninput = () => { this.names[i] = input.value; };
        const toggle = i && allowBots ? this.key('cpu-' + i, 'CPU', () => {
          if (cpu) this.bots.delete(i);
          else this.bots.add(i);
        }, cpu) : null;
        toggle?.setAttribute('aria-label', 'CPU al posto ' + (i + 1));
        seats.append(h('div', 'va-setup__player', null, h('b', 'va-num', { 'data-side': f === 'pairs' ? i % 2 : null }, i + 1), input, toggle));
      }
      options.append(seats);
    }
    if (options.childElementCount) this.el.append(options);
    this.spotlight(hero);
    this.label(this.local ? this.replace ? 'Sostituisci e inizia' : 'Inizia partita' : this.fixedSeats ? 'Inizia con il gruppo' : 'Crea stanza',
      def.name + ' · ' + (count === 1 ? 'In solitaria' : count + (this.local ? ' giocatori' : ' posti')));
    if (changed && !isCalm()) this.el.animate([{ opacity: .25, translate: '0 -6px' }, {}],
      { duration: 230, easing: 'cubic-bezier(.16,.88,.25,1)' });
  }

  play(): void {
    if (this.choice === 'survival' && this.save && !this.replace) {
      this.replace = true;
      return this.render(false);
    }
    const bots = [...this.bots].filter(i => i < this.count);
    const names = seatNames(this.names.slice(0, this.count).map((name, i) => bots.includes(i) ? 'CPU ' + (i + 1) :
      name.trim().replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '').slice(0, NAME_MAX) || 'P' + (i + 1)));
    this.start({ options: this.config, names, bots });
  }
}
