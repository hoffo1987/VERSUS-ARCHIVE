import { FORMATS, isVersus, tableOptions, type Format, type TableOptions } from '../../net/tableProtocol';
import { isRoomCode, normalizeRoomCode } from '../../net/protocol';
import { roomURL, type TableRoom } from '../../net/TableRoom';
import { card } from '../../game/modes/match';
import { BOSSES } from '../../game/modes/raid';
import { utcDay, puzzle } from '../../game/modes/puzzles';
import { bestStage, loadCampaign, puzzleRecord } from '../../game/modes/records';
import type { Survival } from '../../game/modes/survival';
import { h } from '../hud/dom';
import { icon } from '../hud/glyphs';
import { CATALOG, SECTIONS, players, type Section } from './catalog';
import { actions, art, band, button, face, field, info, over, pad, pill, primary, row, tiny, title } from './kit';

export interface LobbyHost {
  show(body: HTMLElement, format: Format, preserve?: boolean): void;
  leave(): void;
  rules(f: Format): void;
  local(options: TableOptions, names: string[], bots: number[], resume?: Survival): void;
  online(name: string, cfg: TableOptions | string): void;
  cancelRoom(): void;
  classic(): void;
  fast: boolean;
  toggleSpeed(): void;
}

const order = Object.keys(CATALOG) as Format[];
const sections = Object.keys(SECTIONS) as Section[];
const localName = (s: string) => Array.from(s.trim().replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, '')).slice(0, 16).join('');
export function distinct(names: string[]): string[] {
  const clean = names.map((name, i) => localName(name) || 'P' + (i + 1));
  return clean.map((name, i) => clean.filter((n) => n.toLowerCase() === name.toLowerCase()).length > 1 ? name + ' · ' + (i + 1) : name);
}

export class Lobby {
  view: 'index' | 'setup' | 'join' | 'waiting' = 'index';
  format: Format = 'box';
  private count = 2;
  private seats = Array.from({length: 10}, () => '');
  private guests = new Set<number>();
  private net = false;
  private o: Partial<TableOptions> = {};
  private confirm = false;
  private code = '';
  private section: Section = 'versus';
  private last = new Map<Section, Format>();
  private save: Survival | null = null;
  private joining = false;
  private day = utcDay();

  constructor(private readonly host: LobbyHost) {}

  index(section = this.section, select?: Format, preserve = false): void {
    this.view = 'index';
    this.section = section;
    this.save = loadCampaign();
    const group = order.filter((f) => CATALOG[f].section === section);
    this.format = select ?? this.last.get(section) ?? group[0]!;
    this.last.set(section, this.format);
    const f = this.format;
    const def = CATALOG[f];
    const c = card(def.art);
    const tabs = h('div', 'mx-tabs', { role: 'group', 'aria-label': 'Collezioni' }, ...sections.map((s, i) => {
      const b = button(SECTIONS[s], () => this.index(s), (['blades', 'team', 'shield', 'archive'] as const)[i],
        section === s ? 'is-picked' : '', s);
      b.setAttribute('aria-pressed', String(section === s));
      return b;
    }));
    const header = h('div', 'mx-lobby-head', null,
      tiny('Titolo', () => this.host.leave(), 'back', 'close-index'),
      h('h1', '', null, 'Modalità di gioco'), button('Entra con codice', () => this.join(), 'globe', 'mx-join-key', 'join'));
    const selectors = h('div', 'mx-index-list', null, ...group.map((id) => {
      const d = CATALOG[id];
      const entry = h('button', 'mx-index-entry' + (f === id ? ' is-picked' : ''), {
        type: 'button', 'data-format': id, 'aria-pressed': String(f === id),
      }, face(card(d.art)), h('span', '', null, h('b', '', null, d.name), h('small', '', null, players(id, FORMATS[id][0], FORMATS[id][1]))),
      icon('chevron'));
      entry.style.setProperty('--swatch', d.accent);
      entry.addEventListener('click', () => {
        if (id === f) this.setup(id);
        else this.index(section, id, true);
      });
      return entry;
    }));
    if (section === 'versus') selectors.append(button('Classica · due giocatori', () => this.host.classic(), 'duo', 'mx-classic', 'classic'));
    if (section === 'campaign') {
      selectors.append(h('div', 'mx-index-note', null, over('Record locale'), h('b', '', null, bestStage() + ' / 10 tappe'),
        this.save ? info('Partita salvata alla tappa ' + this.save.stage) : info('Puoi interrompere la corsa e riprenderla su questo dispositivo.')));
    }
    const resume = this.save && f === 'survival' ? primary('Riprendi · ' + this.save.stage + '/10', () => this.resume(), 'play', 'resume') : null;
    const open = resume ? button('Nuova', () => this.setup(f), 'reroll', '', 'setup') :
      primary('Configura', () => this.setup(f), 'chevron', 'setup');
    const showcase = h('article', 'mx-showcase', { 'data-cover': f },
      h('div', 'mx-cover-bg', { 'aria-hidden': 'true' }, h('span', 'mx-stencil', null, pad(order.indexOf(f)+1)), art(c, true)),
      h('div', 'mx-cover-text', null,
        over('Nº ' + pad(order.indexOf(f)+1) + '   /   ' + SECTIONS[section]),
        h('h2', '', null, def.name), h('p', '', null, def.line),
        row(pill(players(f, FORMATS[f][0], FORMATS[f][1])), pill(def.time)),
        actions(resume, open, button('Regole', () => this.host.rules(f), 'help', '', 'guide'))));
    this.host.show(h('section', 'mx-lobby', null, header, tabs,
      h('div', 'mx-index', null, selectors, showcase)), f, preserve);
  }

  private resume(): void {
    const existing = loadCampaign();
    if (existing) this.host.local(existing.options, existing.names, [], existing);
    else this.setup('survival');
  }

  setup(f: Format, net = false): void {
    this.format = f;
    this.section = CATALOG[f].section;
    this.last.set(this.section, f);
    this.count = FORMATS[f][0];
    this.net = net;
    this.guests.clear();
    this.o = { day: 0 };
    this.day = utcDay();
    this.confirm = false;
    this.configure(false);
  }

  private get settings(): TableOptions { return tableOptions(this.format, this.count, this.o); }

  private top(label: string, back: () => void, guide = true) {
    return h('div', 'mx-lobby-head', null, tiny('Indietro', back, 'back', 'back'), h('h1', '', null, label),
      guide && button('Regole', () => this.host.rules(this.format), 'help', 'mx-guide-key', 'guide'));
  }

  private pick(text: string, on: boolean, action: () => void, key: string, locked = false) {
    const b = button(text, () => { action(); this.configure(); }, on ? 'check' : undefined, on ? 'is-picked' : '', key);
    b.disabled = locked;
    b.setAttribute('aria-pressed', String(on));
    return b;
  }

  private special(cfg: TableOptions): HTMLElement {
    const f = cfg.format;
    const block = h('div', 'mx-options');
    if (f === 'bank') {
      block.append(over('Giri del Banco'), row(...[1, 2, 3].map((n) =>
        this.pick(n + ' · ' + n * cfg.seats + ' duelli', cfg.laps === n, () => { this.o.laps = n; }, 'laps-' + n))));
    }
    if (isVersus(f)) {
      if (f === 'pairs') block.append(
        this.pick('Comunicazione interrotta', cfg.silent, () => {
          this.o.silent = !cfg.silent;
          if (!cfg.silent) this.guests.clear();
        }, 'silent'),
        info(cfg.silent ? 'Quattro persone. Il compagno riceve una sola parola e piazza al buio.' : 'I compagni possono discutere. Il piazzatore vede la scelta del compagno.'));
      block.append(over('Poteri in battaglia'), row(
        this.pick('All In', cfg.allIn, () => { this.o.allIn = !cfg.allIn; }, 'allin', f === 'allin'),
        this.pick('Ultima Possibilità', cfg.comeback, () => { this.o.comeback = !cfg.comeback; }, 'comeback', f === 'comeback')),
        info('All In raddoppia la posta. Ultima Possibilità fa rientrare una carta sconfitta. Un uso per squadra.'));
    }
    if (f === 'raid') {
      const def = BOSSES[cfg.boss]!;
      const chosen = card(def.id);
      block.append(over('Scegli il boss'), h('div', 'mx-bosses', null,
        ...BOSSES.map((boss, i) => {
          const c = card(boss.id);
          const b = h('button', cfg.boss === i ? 'is-picked' : '', {
            type: 'button', 'data-boss': i, title: c.name, 'aria-pressed': String(cfg.boss === i),
          }, face(c), h('span', '', null, c.short ?? c.name));
          b.addEventListener('click', () => { this.o.boss = i; this.configure(); });
          return b;
        })), band(h('b', '', null, chosen.name), pill('Scudo +' + def.armor)),
        info(def.power + ' · ' + def.rule));
    }
    if (f === 'puzzle') {
      const { boss } = puzzle(cfg.day);
      const record = puzzleRecord(cfg.day);
      block.append(over('Scegli la sfida'), row(
        this.pick('Sette Cult', cfg.day === 0, () => { this.o.day = 0; }, 'fixed'),
        this.pick('Giornaliera', !!cfg.day, () => { this.o.day = this.day; }, 'daily')),
        h('b', '', null, '7–0 contro ' + boss.name),
        info(cfg.day ? 'Stessa mano per tutti. Si rinnova a mezzanotte UTC.' : 'Sette carte Cult contro Goku. Solo una formazione vince 7–0.'),
        row(pill('Record ' + record.best + '/7'), pill(record.attempts + ' tentativi'), record.solvedAt > 0 && pill('Risolta', 'is-link')));
    }
    if (f === 'survival') {
      block.append(over('Nuova campagna'), title('Tre vite. Dieci tappe.'), info(CATALOG.survival.rules[1]!),
        info('Salvataggio automatico su questo dispositivo. Record di ' + bestStage() + ' tappe.'));
      if (this.save) block.append(info('Una nuova corsa sostituirà quella salvata alla tappa ' + this.save.stage + '.'),
        button('Riprendi la partita salvata', () => this.resume(), 'archive', '', 'resume'));
    }
    if (!block.childElementCount) block.append(over('Obiettivo'), info(CATALOG[f].rules[0]!), info(CATALOG[f].rules.at(-1)!));
    return block;
  }

  configure(preserve = true): void {
    this.view = 'setup';
    this.joining = false;
    const f = this.format;
    const def = CATALOG[f];
    const [min, max] = FORMATS[f];
    if (this.net && this.count < 2) this.count = 2;
    const cfg = this.settings;
    const screen = h('section', 'mx-lobby mx-setup', null, this.top(def.name, () => this.index()));
    const people = h('div', 'mx-options mx-people');
    if (max > 1) people.append(h('div', 'mx-tabs mx-pairtabs', null,
      this.pick('In locale', !this.net, () => { this.net = false; }, 'offline'),
      this.pick('Stanza online', this.net, () => { this.net = true; }, 'online')));
    if (max > min) {
      const decrement = button('−', () => { this.count--; this.configure(); }, undefined, '', 'less');
      const increment = button('+', () => { this.count++; this.configure(); }, undefined, '', 'more');
      decrement.setAttribute('aria-label', 'Un giocatore in meno');
      increment.setAttribute('aria-label', 'Un giocatore in più');
      decrement.disabled = this.count <= Math.max(this.net ? 2 : 1, min);
      increment.disabled = this.count >= max;
      people.append(band(over('Giocatori'), row(decrement, h('b', 'mx-unit', null, this.count), increment)));
    } else people.append(over(players(f, min, max)));
    const allowBots = !cfg.silent && f !== 'raid' && f !== 'puzzle' && max > 1;
    const entries = h('div', 'mx-names' + (this.count > 4 && !this.net ? ' is-many' : ''));
    for (let i = 0; i < (this.net ? 1 : this.count); i++) {
      const cpu = this.guests.has(i);
      const team = f === 'pairs' ? (i%2 === 0 ? 'Rossi' : 'Blu') : '';
      const placeholder = this.net ? 'Il tuo nome' : team ? team + ' · P' + (i+1) : 'Giocatore ' + (i + 1);
      const input = field(placeholder, cpu ? 'CPU ' + (i + 1) : this.seats[i]!, placeholder, (v) => { this.seats[i] = v; });
      input.disabled = cpu;
      const toggle = allowBots && !this.net && i > 0 ? this.pick('CPU', cpu, () => {
        if (cpu) this.guests.delete(i);
        else this.guests.add(i);
      }, 'cpu-' + i) : null;
      if (toggle) toggle.setAttribute('aria-label', 'CPU al posto ' + (i+1));
      entries.append(h('div', 'mx-name', null, h('span', 'mx-seat' + (team ? ' side-' + (i % 2) : ''), null, i+1), input, toggle));
    }
    people.append(entries);
    if (this.net) people.append(info('Apri una stanza da ' + cfg.seats + ' posti. Potrai copiare il codice o il link di invito.'));
    else if (allowBots) people.append(info('Puoi lasciare i posti agli amici o attivare la CPU.'));
    if (f === 'pairs') people.append(info('Rossi ai posti 1 e 3, blu ai posti 2 e 4.'));
    const controls = actions(
      button(this.host.fast ? 'Duelli rapidi' : 'Spettacolo 3D', () => { this.host.toggleSpeed(); this.configure(); },
        this.host.fast ? 'bolt' : 'play', '', 'speed'),
      primary(this.net ? 'Crea stanza' : this.confirm ? 'Sostituisci e inizia' : 'Inizia partita', () => {
        if (this.net) return this.host.online(localName(this.seats[0]!) || 'P1', cfg);
        if (f === 'survival' && this.save && !this.confirm) {
          this.confirm = true;
          return this.configure();
        }
        const bots = [...this.guests].filter((i) => i < this.count);
        const names = distinct(this.seats.slice(0, this.count).map((s, i) => bots.includes(i) ? 'CPU ' + (i+1) : s));
        this.host.local(cfg, names, bots);
      }, this.net ? 'globe' : 'play', 'start'));
    screen.append(h('div', 'mx-columns', null, people, this.special(cfg)), controls);
    this.host.show(screen, f, preserve);
  }

  join(code = ''): void {
    this.view = 'join';
    this.joining = true;
    this.code = code;
    const name = field('Il tuo nome', this.seats[0]!, 'Il tuo nome', (v) => { this.seats[0] = v; });
    const input = field('Codice stanza', code, 'ABCDE', (v) => {
      this.code = normalizeRoomCode(v);
      input.value = this.code;
    }, 5);
    input.classList.add('mx-code');
    const msg = h('p', 'mx-error', { role: 'alert' });
    const confirm = primary('Entra nella stanza', () => {
      if (!isRoomCode(this.code)) {
        msg.textContent = 'Controlla il codice di cinque caratteri.';
        input.focus();
        return;
      }
      this.host.online(localName(this.seats[0]!) || 'Ospite', this.code);
    }, 'globe', 'enter');
    const body = h('section', 'mx-lobby mx-room', null, this.top('Entra con codice', () => this.index(), false),
      info('Inserisci il codice ricevuto per una delle nuove modalità.'), over('Nome'), name, over('Codice stanza'), input, msg, confirm);
    body.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) confirm.click(); });
    this.host.show(body, this.format);
  }

  leaveRoom(): void {
    this.host.cancelRoom();
    if (this.joining) this.join(this.code);
    else this.configure(false);
  }

  waiting(r: TableRoom): void {
    this.view = 'waiting';
    const cfg = r.client.meta?.table;
    if (cfg) {
      this.format = cfg.format;
      this.section = CATALOG[cfg.format].section;
      this.count = cfg.seats;
      this.o = cfg;
      this.net = true;
    }
    const cancel = () => this.leaveRoom();
    const body = h('section', 'mx-lobby mx-room', null, this.top('Stanza online', cancel, false));
    if (r.error) body.append(title('Stanza non disponibile'), info(r.error), primary('Indietro', cancel, 'back'));
    else if (!cfg || !r.code) body.append(over('Collegamento in corso…'), button('Annulla', cancel, 'close'));
    else {
      const feedback = h('p', 'mx-info', { role: 'status' });
      const copy = async (value: string) => {
        try {
          await navigator.clipboard.writeText(value);
          feedback.textContent = 'Copiato negli appunti';
        } catch {
          const temp = field('Invito', value, '', () => {}, value.length);
          temp.readOnly = true;
          feedback.replaceChildren(temp);
          temp.focus();
          temp.select();
        }
      };
      body.append(over(CATALOG[cfg.format].name), h('b', 'mx-room-code', { 'data-room-code': '' }, r.code),
        actions(button('Copia codice', () => void copy(r.code), 'copy'), button('Copia link', () => void copy(roomURL(r.code)), 'link')),
        feedback, h('div', 'mx-names is-many', null, ...r.names.map((n, i) =>
          h('div', 'mx-room-seat', null, h('span', 'mx-seat' + (cfg.format === 'pairs' ? ' side-' + (i%2) : ''), null, i+1),
            n || 'In attesa…', r.client.peers[i] && icon('check')))),
        info(r.client.status === 'online' ? 'Si parte quando i posti sono occupati.' : 'Riconnessione in corso…'),
        button('Lascia la stanza', cancel, 'close'));
    }
    this.host.show(body, this.format, true);
  }
}
