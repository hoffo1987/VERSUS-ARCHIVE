import { SYNERGY_TAGS, TAG_SYNERGIES } from '../../config/categories';
import type { Game } from '../../game/modes';
import type { Auction } from '../../game/modes/auction';
import type { Bank, Thrones } from '../../game/modes/ballots';
import type { King } from '../../game/modes/king';
import { free, move, other, slots, type Card, type Move } from '../../game/modes/match';
import { BOSSES, type Raid } from '../../game/modes/raid';
import { STAGES, type Prize, type Survival } from '../../game/modes/survival';
import type { Versus } from '../../game/modes/versus';
import type { Team } from '../../game/types';
import { h } from '../hud/dom';
import { icon, type IconName } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { actions, band, between, button, category, credits, face, feature, field, hand, identity, info, over, pad, piece, pill, plate, primary, profile, rail, row, tiny, title, upgrades } from './kit';
import { battleLine, liveBattle, standings } from './reports';

export interface PlayHost {
  send(m: Move): void;
  refresh(): void;
  see(c: Card): void;
  book(): void;
}

/** Ephemeral selections are local to one decision. Only the final confirmed move goes to the game. */
export class Play {
  private pick = 0;
  private first = -1;
  private second = -1;
  private typed = '';
  private bid = 0;

  constructor(private readonly host: PlayHost) {}

  private submit = (m: Move) => () => this.host.send(m);
  private select = (i: number) => {
    this.pick = i;
    this.host.refresh();
  };
  private slot = (i: number) => {
    if (i === this.first || this.first === -1 || this.second !== -1) {
      this.first = i === this.first ? -1 : i;
      this.second = -1;
    } else this.second = i;
    this.host.refresh();
  };

  render(g: Game, seat: number): HTMLElement {
    const body = h('div', 'mx-decision', { 'data-phase': g.phase });
    if (g.phase === 'result' && g.last) {
      const next = g.kind === 'bank' ? 'Banco a ' + g.names[(g.banker + 1) % g.names.length] :
        g.kind === 'king' ? 'Sfida di ' + g.names[g.queue[0]!] : 'Avanti';
      body.append(liveBattle(g.last, g), standings(g), actions(primary(next, this.submit(move('next')), 'chevron', 'next')));
      return body;
    }
    switch (g.kind) {
      case 'versus': this.versus(g, body); break;
      case 'thrones': this.thrones(g, body, seat); break;
      case 'king': this.king(g, body); break;
      case 'auction': this.auction(g, body); break;
      case 'bank': this.bank(g, body); break;
      case 'raid': this.raid(g, body); break;
      case 'survival': this.survival(g, body); break;
    }
    return body;
  }

  private inspect(c: Card) {
    return tiny('Fascicolo di ' + c.name, () => this.host.see(c), 'search', 'inspect');
  }

  private place(name: string, team: Team, selected?: Card, market?: Map<string, number>, frozen = -1, index = this.pick) {
    return rail(name, team, {
      allowed: free(team).filter((i) => i !== frozen), frozen, heat: market, anchor: selected,
      onPick: (b) => this.host.send(move('put', index, b)),
    });
  }

  private swapping(body: HTMLElement, name: string, team: Team, extra: HTMLElement, allow = true, market?: Map<string, number>): void {
    const swap = primary('Scambia', this.submit(move('swap', Math.min(this.first, this.second), Math.max(this.first, this.second))), 'swap', 'swap');
    swap.disabled = this.second < 0;
    const message = this.first < 0 ? 'Scegli due carte da scambiare' :
      this.second < 0 ? team[this.first]!.name + ' · ora scegli la seconda' :
      team[this.first]!.name + ' ⇄ ' + team[this.second]!.name;
    const cells = rail(name, team, { onPick: allow ? this.slot : undefined, selected: this.first, heat: market });
    if (this.second >= 0) {
      const selected = cells.querySelector('[data-slot="' + this.second + '"]');
      selected?.classList.add('is-picked');
      selected?.setAttribute('aria-pressed', 'true');
    }
    body.append(cells, allow ? info(message) : info('Scambio utilizzato. La squadra è pronta.'), actions(
      allow && swap, this.first >= 0 && button('Annulla', this.slot.bind(this, this.first), 'close'), extra));
  }

  private versus(g: Versus, body: HTMLElement): void {
    const p = g.active;
    const t = g.recipient;
    const rival = other(t);
    const team = g.teams[t]!;
    const label = g.labels[t]!;
    const ally = g.names[(g.actor + 2) % 4]!;
    const cards = g.optionsOnTable;
    const c = cards[this.pick]!;
    const i = g.index;
    const covered = g.phase === 'partner' && g.options.silent;
    const heat = (a: Card) => g.heat.get(a.id) ?? 0;
    switch (g.phase) {
      case 'offer':
      case 'take': {
        const take = g.phase === 'take';
        const choose = (a: number) => take ? this.submit(move('take', a)) : undefined;
        body.append(title(take ? 'Quale prendi per ' + CAT_WORDS[g.offered] + '?' : 'Scegli una categoria per entrambi',
          take ? 'La carta che lasci andrà a ' + g.labels[other(p)] + '.' : 'Il rivale sceglierà la lastra. A te resta l’altra.'),
          h('div', 'mx-hand mx-two', null,
            plate(c, { big: true, index: 0, onClick: choose(0), badge: take ? 'Prendi questa' : undefined }),
            between('box',take ? 'O' : '//'),
            plate(null, { big: true, index: 1, hidden: g.tag, onClick: choose(1), badge: take ? 'Apri il pacco' : undefined })),
          row(identity(c, team), this.inspect(c)));
        if (!take) body.append(rail(label, team, { allowed: free(team), onPick: (n) => this.host.send(move('offer', n)) }));
        else body.append(info('Seleziona direttamente una delle due lastre. Il pacco rivela solo un tag.'));
        break;
      }
      case 'market':
        body.classList.add('mx-counter');
        body.append(piece('market', heat(c)), title('Quale ritiri dal mercato?', 'Le altre due saliranno di +3, fino a +12. Scegli una carta e poi uno slot.'),
          hand(cards, this.pick, this.select, (a) => heat(a) ? '+' + heat(a) : 'Nuova'),
          row(identity(c, team), this.inspect(c)), this.place(label, team, c, g.heat));
        body.querySelectorAll('.mx-plate').forEach((el,i)=>{
          const value=heat(cards[i]!);
          el.append(h('span','mx-bid-ladder',{'aria-hidden':'true'},
            ...[3,6,9,12].map(price=>h('i',value>=price?'is-lit':''))));
        });
        break;
      case 'recruit': {
        const options = hand(cards, this.pick, this.select);
        options.children[0]?.after(between('pairs','//'));
        body.append(title('Recluta per ' + ally, g.options.silent ? 'Guarda solo tu. Dai un indizio senza usare nomi, serie o categorie.' : 'Il compagno deciderà dove piazzare il personaggio.'),
          options, row(identity(c, team), this.inspect(c)));
        if (g.options.silent) {
          const err = h('span', 'mx-error', { role: 'alert' });
          const hint = field('Il tuo indizio', this.typed, 'Una sola parola', (v) => { this.typed = v; err.textContent = ''; }, 28);
          const send = () => {
            const error = g.clueError(c, this.typed);
            if (error) {
              err.textContent = error;
              hint.focus();
            } else this.host.send({ ...move('hint', this.pick), text: this.typed.trim() });
          };
          hint.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.repeat) send(); });
          body.append(actions(hint, primary('Sigilla e passa', send, 'lock', 'hint')), err);
        } else body.append(actions(primary('Passa a ' + ally, this.submit(move('recruit', this.pick)), 'chevron', 'recruit')));
        body.append(rail(label, team, { compact: true, anchor: c }));
        break;
      }
      case 'draw':
      case 'give':
      case 'partner': {
        const give = g.phase === 'give';
        const heading = give ? 'Regala una carta a ' + label : covered ? 'Dove metti la carta misteriosa?' : 'Scegli una categoria';
        const blurb = give ? 'Cerca il punto debole della carta. Anche i legami che crei sono un regalo.' :
          g.phase === 'partner' ? 'Scelta di ' + ally + ' · l’ultima parola è tua.' : 'Le statistiche si aprono durante il duello.';
        const panel = h('div', 'mx-specimen', null, plate(covered ? null : c, { big: true, hidden: 'Top secret', text: covered ? 'Indizio a lato' : undefined }),
          h('div', 'mx-copy', null, title(heading, blurb), covered ? h('q', 'mx-clue', null, g.clue) : identity(c, team),
            !covered && h('p', 'mx-quote', null, c.tagline),
            !covered && actions(this.inspect(c), g.phase === 'draw' && !!g.rerolls[p] && button('Cambia pesca ×1', this.submit(move('reroll')), 'reroll', '', 'reroll'))));
        body.append(panel, this.place(label, team, covered ? undefined : c));
        break;
      }
      case 'swap':
        body.append(title('Scambio finale', 'Mosse rimaste per ' + label + ' · ' + g.swaps[p]),
          rail(g.labels[rival]!, g.teams[rival]!, { compact: true, heat: g.heat }));
        this.swapping(body, label, team, button('Passa', this.submit(move('pass')), 'chevron', '', 'pass'), true, g.heat);
        break;
      case 'raise':
      case 'call': {
        const isCall = g.phase === 'call';
        const cardA = g.teams[0]![i]!, cardB = g.teams[1]![i]!;
        body.append(title(isCall ? g.labels[other(p)] + ' ha dichiarato All In' : 'Vuoi alzare la posta?',
          isCall ? 'Accetta per giocarti due punti o concedine uno.' : 'Puoi farlo una sola volta. Se passi, conservi il potere.'),
          band(pill(g.labels[0]! + ' · ' + g.scores[0]), category(i), pill(g.labels[1]! + ' · ' + g.scores[1])),
          h('div', 'mx-hand mx-two', null, plate(cardA, { big: true, rank: g.labels[0] }),
            between('allin',isCall ? '×2' : 'VS'), plate(cardB, { big: true, rank: g.labels[1] })),
          isCall ? actions(primary('Accetta ×2', this.submit(move('call')), 'blades', 'call'), button('Cedi 1 punto', this.submit(move('fold')), 'back', '', 'fold')) :
            actions(primary('All In', this.submit(move('raise')), 'flame', 'raise'), button('Passa', this.submit(move('pass')), 'chevron', '', 'pass')));
        break;
      }
      case 'return': {
        const loser = team[i-1]!;
        const benefit = this.first < 0 ? 'Scegli il titolare da sacrificare o conserva il rientro.' :
          loser.name + ' al posto di ' + team[this.first]!.name + ' in ' + CAT_WORDS[this.first];
        const enter = primary('Fai rientrare', this.submit(move('return', this.first)), 'reroll', 'return');
        enter.disabled = this.first < i;
        body.append(feature('comeback', [
          title('Una seconda occasione?', 'Il risultato appena ottenuto resta valido. I legami si ricalcolano.'),
          profile(loser, 'Sconfitto in ' + CAT_WORDS[i - 1]),
        ]), rail(label, team, {
            selected: this.first, heat: g.heat, allowed: slots.filter((n) => n >= i), onPick: (n) => { this.first = n; this.host.refresh(); },
          }), info(benefit), actions(enter, button('Passa', this.submit(move('pass')), 'chevron', '', 'pass')));
        break;
      }
    }
  }

  private thrones(g: Thrones, body: HTMLElement, p: number): void {
    const team = g.teams[p]!;
    if (g.phase === 'bet') {
      body.append(feature('thrones', [row(icon('lock'), over('Puntata ×2')),
          title('Scommessa segreta', 'Scegli una categoria. I punti che conquisterai qui valgono il doppio.')]),
        rail(g.names[p]!, team, { onPick: (n) => this.host.send(move('bet', n)) }));
    } else {
      const cards = g.hands[p]!;
      const pass = g.names[(p + 1) % g.names.length]!;
      body.append(title('Scegli e piazza', cards.length > 1 ? 'Le carte rimaste andranno a ' + pass + '.' : 'Ultima carta della mano. Poi si punta al raddoppio.'),
        hand(cards, this.pick, this.select), row(identity(cards[this.pick]!, team), this.inspect(cards[this.pick]!)),
        this.place(g.names[p]!, team, cards[this.pick]));
    }
  }

  private bank(g: Bank, body: HTMLElement): void {
    const vote = g.phase === 'vote';
    const choose = (n: number) => vote ? this.submit(move('vote', n)) : undefined;
    body.append(title(vote ? 'Chi vince in ' + CAT_WORDS[g.category] + '?' : 'Mettili in trappola',
      vote ? 'Scegli la carta vincente. Il Banco incassa un punto se sbagli.' : 'Scegli la categoria che farà sbagliare più persone.'),
      h('div', 'mx-hand mx-two', null, plate(g.contestants[0], { big: true, index: 0, onClick: choose(0), badge: vote ? 'Vota A' : 'A' }),
        between('bank','VS', g.locked.size / (g.names.length - 1)), plate(g.contestants[1], { big: true, index: 1, onClick: choose(1), badge: vote ? 'Vota B' : 'B' })));
    if (vote) {
      if (g.pitch) body.append(h('q', 'mx-clue', null, g.pitch));
      body.append(info('Banco · ' + g.names[g.banker] + '     /     Voti chiusi ' + g.locked.size + ' di ' + (g.names.length - 1)));
    } else {
      const pitch = field('La tua provocazione', this.typed, 'Vuoi bluffare? Scrivi qualcosa prima di scegliere…', (v) => { this.typed = v; }, 100);
      body.append(pitch, actions(...g.categories.map((i) => {
        const b = h('button', 'mx-btn mx-primary', { type: 'button', 'data-bank': i }, category(i));
        b.addEventListener('click', () => this.host.send({ ...move('choose', i), text: this.typed || undefined }));
        return b;
      })));
    }
  }

  private king(g: King, body: HTMLElement): void {
    const crown = g.phase === 'crown';
    const cards = g.hands[g.actor]!;
    body.classList.add('mx-counter');
    body.append(piece('king', g.streak),
      h('div','mx-royal',null,
        title(crown ? 'Chi prenderà il trono?' : 'Sfida il campione', 'Si combatte in ' + CAT_WORDS[g.category] + '. A parità il campione resiste.'),
        band(category(g.category), g.bounty ? pill('Taglia +2', 'is-gold') : pill('Vittoria +1'), pill('Traguardo · 10')),
        crown ? '' : profile(g.champion, g.names[g.defender] + ' · serie ' + g.streak + ' · fatica −' + g.tired)),
      hand(cards, this.pick, this.select), row(identity(cards[this.pick]!), this.inspect(cards[this.pick]!)),
      actions(primary(crown ? 'Sul trono' : 'Attacca', this.submit(move(crown ? 'crown' : 'attack', this.pick)), crown ? 'crown' : 'blades', crown ? 'crown' : 'attack')));
  }

  private auction(g: Auction, body: HTMLElement): void {
    const p = g.actor;
    const c = g.current;
    const award = g.phase === 'award';
    const dial = h('div', 'mx-copy mx-dial', null,
      over('Lotto ' + pad(g.lot + 1) + ' / ' + g.lots.length),
      h('div', 'mx-price', null, h('b', '', null, g.price), g.price === 1 ? ' credito' : ' crediti'),
      h('p', 'mx-auction-status', null, (award ? 'Aggiudicato a ' : g.price === 1 ? 'Apre ' : 'In testa · ') + g.names[g.high]),
      row(identity(c, g.teams[p]), this.inspect(c)));
    if (award) dial.append(info('Scegli uno slot per ' + c.name + '. ' + (g.credits[p] === 1 ? 'Ti resta 1 credito.' : 'Ti restano ' + g.credits[p] + ' crediti.')));
    else {
      const max = g.limit(p);
      const min = g.price + 1;
      this.bid = Math.min(max, Math.max(min, this.bid));
      const range = h('input', 'mx-slider', { type: 'range', min, max, value: this.bid, step: 1, 'aria-label': 'Importo offerta' });
      const main = primary('Offri ' + this.bid, () => this.host.send(move('bid', this.bid)), 'chevron', 'bid');
      const set = (n: number) => {
        this.bid = Math.max(min, Math.min(max, n));
        range.value = String(this.bid);
        main.querySelector('span')!.textContent = 'Offri ' + this.bid;
        progress();
      };
      const progress=()=>{
        const pct=max===min?100:100*(this.bid-min)/(max-min);
        range.style.setProperty('--bid',pct+'%');
        range.setAttribute('aria-valuetext', credits(this.bid));
      };
      range.addEventListener('input', () => set(Number(range.value)));
      progress();
      dial.append(info('Hai ' + credits(g.credits[p]!) + ' · puoi offrire fino a ' + max + '.'),
        range, row(button('Min', () => set(min)), button('+1', () => set(this.bid + 1)), button('+5', () => set(this.bid + 5)),
          button('Max', () => set(max))), actions(main, button('Passa', this.submit(move('pass')), 'back', '', 'pass')));
    }
    body.append(h('div', 'mx-specimen', { 'data-price': g.price }, plate(c, { big: true }), dial),
      award ? this.place(g.names[p]!, g.teams[p]!, c) : rail(g.names[p]!, g.teams[p]!, { compact: true, anchor: c }));
  }

  private raid(g: Raid, body: HTMLElement): void {
    const challenge = g.goal === 7;
    const boss = BOSSES[g.options.boss]!;
    const bossTitle = challenge ? 'Nessun potere · serve il 7–0' : boss.power + ' · Scudo +' + boss.armor;
    body.classList.add('mx-counter');
    body.append(piece(challenge ? 'puzzle' : 'raid',g.crew.filter(Boolean).length),h('div', 'mx-boss', null, profile(g.enemy, bossTitle),
      info(challenge ? 'Unica soluzione. Puoi riordinare la squadra prima della prova.' :
        g.locked >= 0 ? CAT_WORDS[g.locked] + ' resta bloccata fino all’ultima scelta.' : boss.rule)));
    if (g.phase === 'formation') {
      body.append(title('Pronti allo scontro?', challenge ? 'Scambi illimitati. Ogni categoria deve superare il boss.' : 'Un ultimo scambio di coppia. Obiettivo 4 vittorie.'));
      this.swapping(body, g.labels[0]!, g.crew, primary(challenge ? 'Verifica soluzione' : 'Affronta il boss', this.submit(move('fight')), 'blades', 'fight'),
        challenge || !!g.swaps);
    } else {
      const c = g.hand[this.pick]!;
      body.append(title('Scegli e piazza'), hand(g.hand, this.pick, this.select),
        row(identity(c, g.crew), this.inspect(c), !challenge && !!g.rerolls && button('Cambia ×' + g.rerolls, this.submit(move('reroll')), 'reroll', '', 'reroll')),
        this.place(g.labels[0]!, g.crew, c, undefined, g.locked));
    }
  }

  private survival(g: Survival, body: HTMLElement): void {
    body.append(h('div', 'mx-expedition', null, ...STAGES.map((s, i) =>
      h('span', i+1 === g.stage ? 'is-here' : i+1 < g.stage ? 'is-done' : '', { title: s }, (i+1)%3 === 0 ? icon('flame') : pad(i+1)))));
    const boss = BOSSES.find((b) => b.id === g.boss?.id);
    switch (g.phase) {
      case 'formation':
        body.append(band(title(g.title, 'Riordina liberamente la squadra prima di entrare.'), !!g.rerolls && button('Cambia ×' + g.rerolls,
          this.submit(move('refresh')), 'reroll', '', 'refresh')),
          g.boss && boss ? h('div', 'mx-boss', null, profile(g.boss, 'Scudo +' + g.armor), info(boss.rule + ' Servono 4 vittorie.')) :
            rail('Rivali', g.foes, { compact: true }));
        this.swapping(body, g.names[0]!, g.crew, primary('Combatti', this.submit(move('fight')), 'blades', 'fight'));
        const enhanced = g.crew.filter((c) => upgrades(c).length);
        if (enhanced.length || g.reserve.length) body.append(row(
          ...enhanced.map((c) => pill([c.short ?? c.name,...upgrades(c)].join(' · '), 'is-gold')),
          g.reserve.length > 0 && button('Riserve · ' + g.reserve.length, () => this.host.book(), 'archive', '', 'reserve')));
        break;
      case 'report': {
        const { win, bouts, scores } = g.chapter!;
        const tie = bouts.at(-1)?.sudden ? ' · Spareggio dei capitani' : '';
        body.append(h('div', 'mx-checkpoint', { 'data-passed': String(win) },
          piece('survival', g.lives),
          title(win ? 'Tappa superata' : 'Una vita in meno', g.title + ' · ' + scores.join(' – ') + tie),
          !win && info(g.feed[0]!)),
          h('div', 'mx-ledger', null, ...bouts.map((b) => battleLine(b))),
          actions(primary(win ? 'Scegli il premio' : 'Prepara la rivincita', this.submit(move('next')), 'chevron', 'next')));
        break;
      }
      case 'reward': {
        const defs: Record<Prize, [string,string,IconName]> = {
          adopt: ['Recluta', 'Prendi un avversario appena battuto e manda un titolare in riserva.', 'team'],
          train: ['Allenamento', '+8 permanenti a un voto di un tuo personaggio, anche oltre 100.', 'bolt'],
          tag: ['Alleanza', 'Aggiungi un tag e crea nuove sinergie con la squadra.', 'link'],
          recover: ['Recupero', 'Riporta in squadra un personaggio dalla riserva.', 'reroll'],
          reroll: ['Cambio extra', 'Sostituisci un titolare scegliendo tra tre carte prima di uno scontro.', 'swap'],
        };
        body.append(feature('survival',[over('Tappa ' + pad(g.stage) + ' · ' + g.title),
          title('Prendi un premio', 'La squadra e i potenziamenti ti seguono fino alla fine della corsa.')],g.lives),
          h('div', 'mx-prizes', null, ...g.prizes.map((p, i) => {
            const [text, detail, glyph] = defs[p];
            const b = h('button', 'mx-prize', { type: 'button', 'data-prize': p },
              h('i', 'mx-prize-token', null, icon(glyph)), h('b', '', null, text), h('span', '', null, detail));
            b.addEventListener('click', this.submit(move('reward', i)));
            return b;
          })), rail('Squadra', g.crew, { compact: true }));
        break;
      }
      case 'adopt':
      case 'recover':
      case 'refresh': {
        const action = g.phase;
        const pool = g.rewardPool;
        const current = pool[this.pick]!;
        body.append(title('Chi entra in squadra?', 'Seleziona una carta e poi il titolare da sostituire. Uscirà in riserva.'),
          hand(pool, this.pick, this.select), row(identity(current, g.crew), this.inspect(current)),
          rail('Sostituisci', g.crew, { anchor: current, onPick: (i) => this.host.send(move(action, this.pick, i)) }),
          actions(button('Indietro', this.submit(move('back')), 'back', '', 'back')));
        break;
      }
      case 'tag':
      case 'train': {
        const train = g.phase === 'train';
        const c = g.crew[this.pick]!;
        body.append(title(train ? 'Allena un personaggio' : 'Aggiungi un tag', train ? 'Scegli il personaggio e il voto da aumentare di 8.' : 'Scegli il personaggio e un nuovo tag. In verde i legami disponibili.'),
          rail('Squadra', g.crew, { onPick: this.select, selected: this.pick }), row(face(c), identity(c, g.crew)),
          train ? h('div', 'mx-train', null, ...slots.map((i) => {
            const b = h('button', 'mx-btn', { type: 'button', 'data-train': i }, category(i), '+8');
            b.addEventListener('click', this.submit(move('train', this.pick, i)));
            return b;
          })) : h('div', 'mx-tags', null, ...SYNERGY_TAGS.map((tag, i) => {
            const n = g.crew.filter((o) => o !== c && o.tags.includes(tag)).length;
            const b = button(tag + (n ? ' · ' + n : ''), this.submit(move('tag', this.pick, i)), n ? 'link' : undefined, n ? 'is-link' : '', 'tag-' + i);
            b.title = TAG_SYNERGIES[tag].label;
            b.disabled = c.tags.includes(tag);
            return b;
          })), actions(button('Altri premi', this.submit(move('back')), 'back', '', 'back')));
        break;
      }
    }
  }
}
