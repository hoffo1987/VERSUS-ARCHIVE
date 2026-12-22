import { SYNERGY_TAGS, TAG_SYNERGIES } from '../../config/categories';
import type { Game } from '../../game/modes';
import type { Auction } from '../../game/modes/auction';
import type { Bank, Thrones } from '../../game/modes/ballots';
import type { King } from '../../game/modes/king';
import { free, move, other, slots, type Bout, type Card, type Move } from '../../game/modes/match';
import { BOSSES, type Raid } from '../../game/modes/raid';
import { puzzleRecord } from '../../game/modes/records';
import type { Prize, Survival } from '../../game/modes/survival';
import type { Versus } from '../../game/modes/versus';
import { h } from '../hud/dom';
import { icon, type IconName } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { category, credits, field } from './kit';
import { order as button, primary, type Order } from '../hud/Desk';
import { CAT_ICONS } from '../hud/glyphs';
import { position, scores, track, type Offer, type Position, type Station } from './board/position';

export interface PlayHost {
  send(m: Move): void;
  refresh(): void;
  see(c: Card): void;
  book(): void;
}

export interface Decision {
  seat: number;
  who: string;
  progress: string;
  watching: boolean;
  sent: boolean;
  unlock?: () => void;
  again(): void;
  index(): void;
  vote: string;
  replay(bouts: Bout[], league?: Auction): void;
}

const player = (g: Game, n: number): Station => ({
  name: g.labels[n]!, team: g.teams[n], score: g.scores[n], winner: g.verdict?.winners.includes(n),
});
const award = (g: Game, n: number) => g.scores[n] + (g.scores[n] === 1 ? ' punto' : ' punti');

/** Public commentary on a friend's turn. No instructions addressed to the
 * player in control, and no private choices in the text of the other seats. */
function spectator(g: Game, d: Decision, pos: Position): [string, string] {
  if (d.sent) return ['Scelta inviata', 'In attesa della conferma del tavolo.'];
  if (g.kind === 'thrones') {
    const remaining = g.waiting.length;
    return [g.phase === 'bet' ? 'Puntate coperte' : 'Mani coperte',
      remaining === 1 ? 'Manca solo la scelta di ' + g.names[g.waiting[0]!] + '.' : 'Mancano ancora ' + remaining + ' scelte.'];
  }
  if (g.kind === 'bank') {
    if (g.phase === 'choose') return ['Preparazione del bluff', 'Il Banco sta scegliendo la categoria.'];
    const voted = g.locked.has(d.seat);
    return [(voted ? 'Voto sigillato' : 'Voti segreti') + '  ·  ' + CAT_WORDS[g.category],
      g.pitch ? '«' + g.pitch + '»' : 'Ogni errore vale un punto per il Banco.'];
  }
  if (g.kind === 'king') return [g.phase === 'crown' ? 'Trono libero' : 'Sfida in ' + CAT_WORDS[g.category],
    g.phase === 'crown' ? 'Il primo giocatore sta scegliendo il campione.' : pos.panel.instruction];
  if (g.kind === 'auction') return [pos.panel.heading, g.phase === 'award'
    ? 'Una nuova carta entra in squadra.' : 'Il prossimo rilancio parte da ' + credits(g.price+1) + '.'];
  if (g.kind === 'raid') return [g.phase === 'formation' ? 'Formazione finale' : 'Scelta di squadra',
    g.goal === 7 ? 'La squadra deve vincere tutte e sette le categorie.' : 'Servono quattro vittorie contro il boss.'];
  if (g.kind === 'versus') {
    switch (g.phase) {
      case 'offer': return ['Categoria in comune', 'Indizio sul pacco  ·  ' + g.tag];
      case 'take': return ['Il pacco o la carta?', 'In palio  ·  ' + CAT_WORDS[g.offered]];
      case 'give': return ['Regalo per ' + g.labels[g.recipient], 'La carta andrà nella squadra rivale.'];
      case 'market': return ['Scelta fra tre offerte', 'Le altre due salgono di +3 fino a +12.'];
      case 'recruit': return [g.options.silent ? 'Indizio in preparazione' : 'Reclutamento',
        'La prossima scelta spetta a ' + g.names[(g.actor+2)%4] + '.'];
      case 'partner': return [g.options.silent ? 'Indizio  ·  ' + g.clue : 'Gioco di coppia',
        g.options.silent ? 'La carta si scopre dopo il piazzamento.' : 'Il compagno sceglie la categoria.'];
      case 'swap': return ['Scambi finali', 'Ultimi spostamenti prima dei duelli.'];
      case 'raise': return ['Possibile All In', 'In palio  ·  ' + CAT_WORDS[g.index]];
      case 'call': return ['All In  ·  ' + CAT_WORDS[g.index], 'Due punti in palio. Il ritiro ne costa uno.'];
      case 'return': return ['Possibile rientro', 'Per rientrare in gara serve il posto di un titolare.'];
    }
  }
  return ['Piazzamento in corso', 'La prossima categoria si accende sul tavolo.'];
}

/** Inputs belong to one decision. Only the final confirmed move goes to the match. */
export class Play {
  private pick = 0;
  private first = -1;
  private second = -1;
  private typed = '';
  private bid = 0;
  private tagPage = 0;
  private rival = -1;
  private watch = false;

  constructor(private readonly host: PlayHost) {}

  private submit = (m: Move) => () => this.host.send(m);
  private select = (i: number) => { this.pick = i; this.host.refresh(); };
  private slot = (i: number) => {
    if (i === this.first || this.first === -1 || this.second !== -1) {
      this.first = i === this.first ? -1 : i;
      this.second = -1;
    } else this.second = i;
    this.host.refresh();
  };

  render(g: Game, d: Decision): Position {
    this.watch = d.watching;
    const pos = position(g.options.format, d.progress, d.who);
    pos.beat = g.step;
    const ui = pos.panel;
    if (g.end) return this.finale(pos, g, d);
    // At handover the entire surface is private. A remote spectator can
    // still follow the champion, the two teams or the public bank cards.
    if (d.unlock || (d.watching && g.secret && g.kind === 'thrones')) {
      // Private transitions are deliberately empty, even when the previous viewer
      // had a hand on the same display. No face is requested until the next unlock.
      pos.private = true;
      pos.device = 'access';
      if (g.kind === 'thrones' || g.kind === 'bank') pos.meter = g.locked.size;
      pos.sides = [
        { name: 'Sigillato', reading: 'Scelta privata' },
        { name: g.names[d.seat]!, reading: d.progress },
      ];
      pos.hand = [{ card: null }];
      if (g.kind === 'thrones' && d.watching) {
        pos.sides[1].rackTitle = 'Conferme';
        pos.sides[1].badges = g.seats.map(i => ({
          text: g.names[i]! + (g.locked.has(i) ? '   ✓' : '   …'), tone: g.locked.has(i) ? 'good' : undefined,
        }));
      }
      if (d.unlock) {
        ui.kicker = g.kind === 'bank' ? 'Voto segreto' : g.kind === 'king' ? 'Scelta del campione' :
          g.kind === 'versus' ? 'Indizio segreto' : g.phase === 'bet' ? 'Puntata segreta' : 'Mano privata';
        ui.heading = 'Passa a ' + g.names[d.seat];
        ui.instruction = 'Solo chi gioca deve guardare il tavolo.';
        ui.controls.push(primary('Sono ' + g.names[d.seat], d.unlock, 'eye', 'unseal'));
        return pos;
      }
    } else if (g.phase === 'result' && g.last) {
      this.result(pos, g.last);
      const next = g.kind === 'bank' ? 'Banco a ' + g.names[(g.banker + 1) % g.names.length] :
        g.kind === 'king' ? 'Sfida di ' + g.names[g.queue[0]!] : 'Avanti';
      ui.controls.push(primary(next, this.submit(move('next')), 'chevron', 'next'));
      if (g.kind === 'king') pos.meter = g.streak;
      if (g.kind === 'bank') pos.meter = 1;
    } else {
      switch (g.kind) {
        case 'versus': this.versus(g, pos); break;
        case 'thrones': this.thrones(g, pos, d.seat); break;
        case 'king': this.king(g, pos); break;
        case 'auction': this.auction(g, pos); break;
        case 'bank': this.bank(g, pos); break;
        case 'raid': this.raid(g, pos); break;
        case 'survival': this.survival(g, pos); break;
      }
    }
    if (d.watching) {
      pos.waiting = true;
      pos.pending = d.sent;
      for (const item of pos.hand) { item.choose = undefined; item.selected = false; }
      for (const s of pos.sides) {
        s.select = s.keys = undefined;
        for (const item of s.hand ?? []) { item.choose = undefined; item.selected = false; }
        if (s.stand) s.stand.choose = undefined;
      }
      ui.controls = [button('Registro', () => this.host.book(), 'archive', 'watch-book')];
      ui.keys = ui.fields = undefined;
      if (!pos.result) [ui.heading,ui.instruction] = spectator(g,d,pos);
    }
    if (!pos.private && !g.secret && !pos.result) pos.event ??= g.feed[0];
    return pos;
  }

  private choices(cards: Card[]): Offer[] {
    return cards.map((card, i) => ({ card, key: i, selected: !this.watch && i === this.pick,
      choose: () => this.select(i) }));
  }

  private place(s: Station, frozen = -1) {
    s.select = {
      allowed: free(s.team!).filter(i => i !== frozen), frozen, drop: true,
      choose: (i, pick = this.pick) => this.host.send(move('put', pick, i)),
    };
  }

  private swap(pos: Position, s: Station, extra: Order, allow = true) {
    const team = s.team!;
    const ui = pos.panel;
    const swap = primary('Scambia', this.submit(move('swap', Math.min(this.first, this.second), Math.max(this.first, this.second))), 'swap', 'swap');
    swap.disabled = this.second < 0;
    if (allow) {
      s.select = { choose: this.slot, marked: [this.first,this.second], allowed: slots,
        pair: (from,to) => { this.first = from; this.second = to; this.host.refresh(); } };
      ui.instruction = this.first < 0 ? 'Tocca due carte o trascina una sull’altra.' :
        this.second < 0 ? team[this.first]!.name + ' · ora scegli la seconda' :
        team[this.first]!.name + ' ⇄ ' + team[this.second]!.name;
      if (this.first >= 0) ui.controls.push(button('Annulla', () => this.slot(this.first), 'close', 'cancel'));
      ui.controls.push(swap);
    } else ui.instruction = 'Scambio utilizzato. La squadra è pronta.';
    ui.controls.push(extra);
  }

  private versus(g: Versus, pos: Position): void {
    const p = g.active, t = g.recipient, i = g.index;
    const ui = pos.panel;
    const side = (n: number): Station => ({
      ...player(g,n), swaps: g.swaps[n], rerolls: g.rerolls[n], heat: g.heat, hot: n === p,
      reading: g.placed === 14 && g.phase !== 'swap' ?
        [award(g,n), g.canRaise[n] && 'All In', g.canReturn[n] && 'Rientro'].filter(Boolean).join(' · ') : undefined,
    });
    pos.sides = [side(0),side(1)];
    pos.turn = t;
    const s = pos.sides[t], team = s.team!;
    const ally = g.names[(g.actor + 2) % 4]!;
    const cards = g.optionsOnTable, c = cards[this.pick]!;
    pos.progress = g.placed === 14 && g.phase !== 'swap' ? scores(g.bouts) :
      track(g.placed, 14).map((cell,j) => cell === 'p1' && (g.opener+j)%2 ? 'p2' : cell);
    switch (g.phase) {
      case 'offer':
      case 'take': {
        const take = g.phase === 'take';
        const choose = (a: number) => take ? this.submit(move('take', a)) : undefined;
        pos.hand = [
          { card: c, key: 0, choose: choose(0), label: take ? 'Prendi' : undefined },
          { card: null, packet:true, key: 1, choose: choose(1), label: g.tag, detail: take ? 'Apri il pacco' : 'Indizio' },
        ];
        ui.heading = take ? 'Quale prendi per ' + CAT_WORDS[g.offered] + '?' : 'Scegli una categoria per entrambi';
        ui.instruction = 'Indizio · ' + g.tag + '. ' + (take ? 'L’altra carta va a ' + g.labels[other(p)] + '.' : 'Il rivale sceglie per primo.');
        ui.focus = c;
        if (take) {
          pos.round = g.offered;
          ui.controls.push(primary(c.short ?? c.name, choose(0)!, 'check', 'opened'), button('Il pacco', choose(1)!, 'lock', 'sealed'));
        } else s.select = { allowed: free(team), drop:true, choose: n => this.host.send(move('offer', n)) };
        break;
      }
      case 'market':
        pos.hand = this.choices(cards).map(o => ({ ...o, premium: g.heat.get(o.card!.id) ?? 0 }));
        pos.meter = g.heat.get(c.id) ?? 0;
        pos.stacks = [1 + pos.meter/3,1 + pos.meter/3];
        ui.focus = c;
        ui.heading = 'Scegli e piazza';
        ui.instruction = 'Le altre due salgono di +3 fino a +12.';
        this.place(s);
        break;
      case 'recruit': {
        if (g.options.silent && this.watch) {
          // Public squads remain inspectable. Do not mount either candidate
          // or put their name, tags or identity in the spectator's controls.
          pos.hand = [{ card:null },{ card:null }];
          break;
        }
        pos.hand = this.choices(cards);
        ui.focus = c;
        ui.heading = 'Recluta per ' + ally;
        ui.instruction = g.options.silent ? 'Una parola. Evita nomi, serie e categorie.' : 'Il compagno decide dove piazzare la carta.';
        if (g.options.silent) {
          const err = h('span', 'mx-error', { role: 'alert' });
          const hint = field('Il tuo indizio', this.typed, 'Una sola parola', v => { this.typed = v; err.textContent = ''; }, 28);
          const send = () => {
            const error = g.clueError(c, this.typed);
            if (error) { err.textContent = error; hint.focus(); }
            else this.host.send({ ...move('hint', this.pick), text: this.typed.trim() });
          };
          hint.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.repeat) send(); });
          ui.fields = [hint, err];
          ui.controls.push(primary('Sigilla e passa', send, 'lock', 'hint'));
        } else ui.controls.push(primary('Passa a ' + ally, this.submit(move('recruit', this.pick)), 'chevron', 'recruit'));
        break;
      }
      case 'draw':
      case 'give':
      case 'partner': {
        const covered = g.phase === 'partner' && g.options.silent;
        const give = g.phase === 'give';
        pos.hand = [covered ? { card: null, packet:true, label: g.clue } : { card: c }];
        ui.focus = covered ? undefined : c;
        ui.heading = give ? 'Regala a ' + s.name : covered ? 'Indizio  ·  ' + g.clue : 'Dove metti la carta?';
        ui.instruction = give ? 'Scegli il suo punto debole. Anche i legami sono un regalo.' :
          g.phase === 'partner' ? 'Scelta di ' + ally + ' · decidi tu la categoria.' : 'Scegli una categoria libera.';
        this.place(s);
        if (g.phase === 'draw' && g.rerolls[p] && g.spares.length)
          ui.controls.push(button('Cambia', this.submit(move('reroll')), 'reroll', 'reroll'));
        break;
      }
      case 'swap':
        ui.heading = 'Scambio finale · ' + g.swaps[p] + (g.swaps[p] === 1 ? ' mossa' : ' mosse');
        this.swap(pos,s,button('Passa',this.submit(move('pass')),'chevron','pass'));
        break;
      case 'raise':
      case 'call': {
        const call = g.phase === 'call';
        pos.device = 'allin';
        pos.meter = call ? 2 : 1;
        pos.stacks = [g.raiser === 0 ? 2 : 1,g.raiser === 1 ? 2 : 1];
        pos.round = i;
        pos.hand = pos.sides.map(s => ({ card: s.team![i]!, label: s.name }));
        ui.heading = CAT_WORDS[i] + (call ? ' · All In' : ' · Alzi la posta?');
        ui.instruction = call ? g.labels[other(p)] + ' punta due punti. Accetta o cedine uno.' : 'Puoi farlo una sola volta. Se passi, conservi il potere.';
        ui.controls = call ? [primary('Accetta ×2', this.submit(move('call')), 'blades', 'call'), button('Cedi 1 punto', this.submit(move('fold')), 'back', 'fold')] :
          [primary('All In', this.submit(move('raise')), 'flame', 'raise'), button('Passa', this.submit(move('pass')), 'chevron', 'pass')];
        break;
      }
      case 'return': {
        const loser = team[i-1]!;
        pos.device = 'comeback';
        pos.round = i-1;
        pos.hand = [{ card: loser, label: CAT_WORDS[i-1] }];
        ui.focus = loser;
        ui.heading = 'Una seconda occasione?';
        ui.instruction = this.first < 0 ? 'Tocca il titolare da sacrificare o conserva il rientro.' :
          loser.name + ' al posto di ' + team[this.first]!.name + ' in ' + CAT_WORDS[this.first];
        const enter = primary('Fai rientrare', this.submit(move('return', this.first)), 'reroll', 'return');
        enter.disabled = this.first < i;
        s.select = { marked: [this.first], drop:true, allowed: slots.filter(n => n >= i), choose: n => { this.first = n; this.host.refresh(); } };
        ui.controls.push(enter, button('Passa', this.submit(move('pass')), 'chevron', 'pass'));
        break;
      }
    }
  }

  private thrones(g: Thrones, pos: Position, p: number): void {
    const s = player(g,p);
    const ui = pos.panel;
    const pass = g.names[(p + 1) % g.names.length]!;
    s.reading = 'La tua squadra  ·  ' + g.turn + '/7';
    const right: Station = { name: pass, reading: 'Prossima mano' };
    pos.sides = [s,right];
    pos.turn = 0;
    pos.progress = track(g.turn,7);
    if (g.phase === 'bet') {
      ui.heading = 'Puntata segreta ×2';
      ui.instruction = 'Scegli una categoria. I punti che conquisterai qui valgono il doppio.';
      s.select = { allowed: slots, choose: n => this.host.send(move('bet', n)) };
      right.name = 'Puntate';
      right.reading = 'Confermate  ·  ' + g.locked.size + '/' + g.seats.length;
      right.badges = g.seats.map(i => ({ text: g.names[i]! + (g.locked.has(i) ? '   ✓' : '   …'), tone: g.locked.has(i) ? 'good' : undefined }));
      right.rackTitle = 'Urne sigillate';
      pos.meter = g.locked.size;
      pos.stacks = [g.locked.size,g.seats.length - g.locked.size];
      return;
    }
    pos.meter = g.turn;
    const cards = g.hands[p]!;
    right.hand = this.choices(cards);
    right.rackTitle = 'La tua mano';
    if (cards.length === 1) {
      right.name = 'Ultima carta';
      right.reading = 'Poi si punta';
    }
    pos.hand = [{ card: cards[this.pick]! }];
    ui.focus = cards[this.pick];
    ui.heading = 'Scegli e piazza';
    ui.instruction = cards.length > 1 ? 'Le carte rimaste andranno a ' + pass + '.' : 'Ultima carta della mano. Poi si punta al raddoppio.';
    this.place(s);
  }

  private bank(g: Bank, pos: Position): void {
    const vote = g.phase === 'vote', ui = pos.panel;
    const side = (card: Card, n: number): Station => ({
      name: card.short ?? card.name, reading: card.series,
      stand: { card, key: n, label: (n === 0 ? 'A' : 'B'), choose: vote ? this.submit(move('vote', n)) : undefined },
    });
    pos.sides = [side(g.contestants[0],0), side(g.contestants[1],1)];
    pos.progress = track(g.locked.size, g.names.length - 1, 'tie');
    pos.meter = g.locked.size / (g.names.length - 1);
    ui.kicker = 'Banco  ·  ' + g.names[g.banker];
    if (vote) {
      ui.heading = 'Chi vince in ' + CAT_WORDS[g.category] + '?';
      ui.instruction = g.pitch ? '«' + g.pitch + '»' : 'Il Banco incassa un punto se sbagli.';
      pos.seal = g.locked.size + '/' + (g.names.length - 1) + ' voti';
      ui.controls.push(primary('Vota A', this.submit(move('vote',0)), 'check', 'vote-a'), primary('Vota B', this.submit(move('vote',1)), 'check', 'vote-b'));
    } else {
      ui.heading = 'Mettili in trappola';
      ui.instruction = 'Scegli la categoria che farà sbagliare più persone.';
      ui.fields = [field('La tua provocazione', this.typed, 'Provocazione facoltativa…', v => { this.typed = v; }, 100)];
      ui.keys = g.categories.map(i => ({
        ...button(CAT_WORDS[i]!, () => this.host.send({ ...move('choose', i), text: this.typed || undefined }), CAT_ICONS[i]!, 'bank-' + i),
        category: i,
      }));
    }
  }

  private king(g: King, pos: Position): void {
    const crown = g.phase === 'crown', ui = pos.panel, cards = g.hands[g.actor]!;
    const challenger: Station = { name: g.names[g.actor]!, reading: award(g,g.actor) + '  ·  Traguardo 10',
      rackTitle: this.watch ? g.names[g.actor]! : crown ? 'Candidati' : 'Sfidanti' };
    const defender: Station = crown ? {
      name: 'Trono libero', reading: 'Sale il primo campione', rackTitle: 'Prossimi sfidanti',
      badges: g.queue.map((n,i) => ({ text: (i+1) + '   ' + g.names[n] })),
    } : {
      name: g.names[g.defender]!, reading: g.tired ? 'Serie ' + g.streak + '  ·  Fatica −' + g.tired : 'Nessuna fatica',
      stand: { card: g.champion, label: g.bounty ? 'Taglia +2' : 'Campione', detail: g.champion.name },
    };
    pos.sides = [challenger,defender];
    pos.turn = 0;
    pos.meter = g.streak;
    pos.progress = track(Math.min(g.goal, g.scores[g.defender]!), g.goal, 'p2');
    if (!this.watch) {
      challenger.hand = this.choices(cards);
      pos.hand = [{ card: cards[this.pick]! }];
      ui.focus = cards[this.pick];
    } else {
      challenger.badges = [{ text: 'Mano coperta' }];
      pos.seal = CAT_WORDS[g.category];
    }
    ui.heading = (crown ? 'Prendi il trono' : 'Sfida il campione') + '  ·  ' + CAT_WORDS[g.category];
    ui.instruction = crown ? 'Scegli chi difenderà il trono.' : (g.bounty ? 'Taglia +2. ' : '') + 'A parità il campione resiste.';
    ui.controls.push(primary(crown ? 'Sul trono' : 'Attacca', this.submit(move(crown ? 'crown' : 'attack',this.pick)), crown ? 'crown' : 'blades', crown ? 'crown' : 'attack'));
  }

  private opponent(pos: Position, g: Auction | Thrones, left: number, initial: number) {
    const right = this.rival >= 0 ? this.rival : initial;
    pos.sides = [player(g,left),player(g,right)];
    for (const [i,n] of [left,right].entries()) {
      pos.sides[i]!.reading = g.end ? award(g,n) : g.kind === 'auction' ?
        credits(g.credits[n]!) + (n === g.high ? '  ·  In testa' : g.passed.has(n) ? '  ·  Passa' : '  ·  ' + g.teams[n]!.filter(Boolean).length + '/7') : undefined;
    }
    if (g.names.length > 2) pos.browse = g.seats.filter(n => n !== left).map(n => ({
      name: g.names[n]!, switch: () => { this.rival = n; this.host.refresh(); },
    }));
  }

  private auction(g: Auction, pos: Position): void {
    const p = g.actor, ui = pos.panel;
    const won = g.phase === 'award';
    pos.progress = track(g.lot % 7,7,'tie');
    pos.hand = [{ card: g.current, label: credits(g.price) }];
    pos.meter = g.price;
    const pile = (amount: number) => 1 + Math.floor(Math.sqrt(amount / 2));
    pos.stacks = [pile(g.price),pile(g.price)];
    pos.turn = 0;
    this.opponent(pos,g,p,p === g.high ? (p+1)%g.names.length : g.high);
    ui.focus = g.current;
    ui.heading = (won ? 'Aggiudicato a ' : '') + g.names[g.high] + '  ·  ' + credits(g.price);
    if (won) {
      this.place(pos.sides[0]);
      ui.instruction = 'Scegli un posto. Restano ' + credits(g.credits[p]!) + '.';
      return;
    }
    const max = g.limit(p), min = g.price + 1;
    this.bid = Math.min(max, Math.max(min, this.bid));
    ui.instruction = 'Hai ' + credits(g.credits[p]!) + '  ·  Limite ' + max;
    if (this.watch) return;
    const range = h('input', 'va-range', { type: 'range', min, max, value: this.bid, step: 1, 'aria-label': 'Importo offerta' });
    const main = primary('Offri ' + this.bid, () => this.host.send(move('bid', this.bid)), 'chevron', 'bid');
    const set = (n: number) => {
      this.bid = Math.max(min, Math.min(max, n));
      // Only this bidder sees the preview. The right pile and the card still
      // carry the standing bid until someone actually places an offer.
      pos.meter = this.bid;
      pos.stacks![0] = pile(this.bid);
      range.value = String(this.bid);
      main.label = 'Offri ' + this.bid;
      range.style.setProperty('--pct',(max === min ? 100 : 100*(this.bid-min)/(max-min))+'%');
      range.setAttribute('aria-valuetext', credits(this.bid));
    };
    range.addEventListener('input', () => set(Number(range.value)));
    set(this.bid);
    ui.fields = [range];
    const adjust = (n: number) => {
      range.value = String(n);
      range.dispatchEvent(new Event('input'));
    };
    ui.keys = [
      button('Min', () => adjust(min), 'back', 'bid-min'),
      button('−5', () => adjust(this.bid-5), 'back', 'bid-down5'),
      button('−1', () => adjust(this.bid-1), 'back', 'bid-down1'),
      button('+1', () => adjust(this.bid+1), 'chevron', 'bid-up1'),
      button('+5', () => adjust(this.bid+5), 'chevron', 'bid-up5'),
      button('+10', () => adjust(this.bid+10), 'chevron', 'bid-up10'),
      button('Max', () => adjust(max), 'bolt', 'bid-max'),
    ];
    ui.controls.push(main, button('Passa',this.submit(move('pass')),'back','pass'));
  }

  private raid(g: Raid, pos: Position): void {
    const puzzle = g.goal === 7;
    const boss = BOSSES[g.options.boss]!, ui = pos.panel;
    const crew = player(g,0);
    crew.name = g.names[g.actor]!;
    crew.rerolls = g.rerolls;
    crew.swaps = g.swaps;
    crew.reading = puzzle ? 'Scambi illimitati' : 'Alleanza  ·  ' + g.crew.filter(Boolean).length + '/7';
    const foe: Station = {
      name: g.enemy.short ?? g.enemy.name,
      reading: puzzle ? 'Serve il 7–0' : boss.power + '  ·  Scudo +' + boss.armor,
      stand: { card: g.enemy, label: puzzle ? '7 / 7' : 'Boss', detail: puzzle ? 'Una sola soluzione' : boss.rule },
    };
    pos.sides = [crew,foe];
    pos.boss = puzzle ? undefined : g.enemy.id;
    pos.turn = 0;
    pos.meter = g.crew.filter(Boolean).length;
    pos.progress = track(pos.meter,7);
    pos.number = puzzle ? 'Obiettivo 7–0' : 'Obiettivo 4 vittorie';
    pos.compact = puzzle ? 'Squadra ' + pos.meter + '/7' : 'Scudo +' + boss.armor + '  ·  ' + pos.meter + '/7';
    if (g.phase === 'formation') {
      ui.heading = puzzle ? 'Verifica il 7–0' : 'Ultimo scambio';
      this.swap(pos,crew,primary(puzzle ? 'Verifica soluzione' : 'Affronta il boss', this.submit(move('fight')), 'blades', 'fight'),
        puzzle || !!g.swaps);
    } else {
      ui.focus = g.hand[this.pick];
      ui.heading = 'Scegli e piazza';
      if (puzzle) {
        foe.stand = undefined;
        foe.hand = this.choices(g.hand);
        foe.rackTitle = 'Le tue carte';
        pos.hand = [{ card: ui.focus! }];
        ui.instruction = 'Puoi riordinare la squadra prima della prova.';
      } else {
        pos.hand = this.choices(g.hand);
        ui.instruction = g.locked >= 0 ? CAT_WORDS[g.locked] + ' bloccata fino all’ultima scelta.' : boss.rule;
        if (g.rerolls) ui.controls.push(button('Cambia', this.submit(move('reroll')), 'reroll', 'reroll'));
      }
      this.place(crew,g.locked);
    }
  }

  private survival(g: Survival, pos: Position): void {
    const ui = pos.panel;
    const boss = BOSSES.find(b => b.id === g.boss?.id);
    const crew: Station = { ...player(g,0), reading: g.lives + (g.lives === 1 ? ' vita' : ' vite') + '  ·  Cambi ' + g.rerolls };
    const foe: Station = g.boss && boss ? {
      name: g.boss.short ?? g.boss.name, reading: boss.power + '  ·  Scudo +' + g.armor,
      stand: { card: g.boss, label: 'Boss', detail: boss.rule },
    } : { ...player(g,1), reading: 'Squadra rivale' };
    pos.sides = [crew,foe];
    pos.meter = g.lives;
    pos.number = 'Tappa ' + g.stage + ' / 10';
    pos.compact = g.stage + '/10  ·  ' + g.lives + (g.lives === 1 ? ' vita' : ' vite');
    pos.progress = track(g.stage-1,10,'tie');
    pos.turn = 0;
    switch (g.phase) {
      case 'formation':
        ui.heading = g.title;
        this.swap(pos,crew,primary('Combatti', this.submit(move('fight')), 'blades', 'fight'));
        if (g.rerolls) ui.controls.unshift(button('Cambia ×' + g.rerolls, this.submit(move('refresh')), 'reroll', 'refresh'));
        if (g.reserve.length) ui.controls.unshift(button('Riserve · ' + g.reserve.length, () => this.host.book(), 'archive', 'reserve'));
        break;
      case 'report': {
        const { win, bouts, scores: pts } = g.chapter!;
        pos.progress = scores(bouts);
        ui.heading = win ? 'Tappa superata' : 'Una vita in meno';
        ui.instruction = g.title + '  ·  ' + pts.join(' – ') + (bouts.at(-1)?.sudden ? '  ·  Spareggio' : '');
        crew.reading = award(g,0);
        foe.reading = award(g,1);
        pos.turn = win ? 0 : 1;
        ui.controls.push(button('Diario', () => this.host.book(), 'archive', 'journal'),
          primary(win ? 'Scegli il premio' : 'Rivincita', this.submit(move('next')), 'chevron', 'next'));
        break;
      }
      case 'reward': {
        const defs: Record<Prize, [string,string,IconName]> = {
          adopt: ['Recluta', 'Scambia un titolare con un rivale sconfitto.', 'team'],
          train: ['Allenamento', '+8 permanenti a un voto, anche oltre 100.', 'bolt'],
          tag: ['Alleanza', 'Aggiungi un tag e crea nuove sinergie.', 'link'],
          recover: ['Recupero', 'Riporta in squadra una riserva.', 'reroll'],
          reroll: ['Cambio extra', 'Sostituisci un titolare prima di una sfida.', 'swap'],
        };
        ui.heading = 'Prendi un premio';
        ui.instruction = 'La squadra e i potenziamenti ti seguono fino alla fine della corsa.';
        pos.sides[1] = {
          name: 'Ricompense', reading: 'Scegline una', rackTitle: g.title,
          keys: g.prizes.map((prize,i) => {
            const [text,detail,glyph] = defs[prize];
            const b = h('button','mt-reward',{ type: 'button', 'data-prize': prize }, icon(glyph),
              h('b','',null,text), h('span','',null,detail));
            b.addEventListener('click',this.submit(move('reward',i)));
            return b;
          }),
        };
        break;
      }
      case 'adopt':
      case 'recover':
      case 'refresh': {
        const action = g.phase;
        const pool = g.rewardPool;
        ui.heading = 'Chi entra in squadra?';
        ui.instruction = 'Scegli una carta e poi il titolare da mandare in riserva.';
        ui.focus = pool[this.pick];
        const from = action === 'recover' ? 'Riserve' : action === 'adopt' ? 'Avversari' : 'Cambio';
        pos.sides[1] = { name: from, reading: 'Scelta ' + (this.pick+1) + '/' + pool.length, rackTitle: 'Recluta', hand: this.choices(pool) };
        pos.hand = [{ card: ui.focus! }];
        crew.select = { allowed: slots, drop: true, choose: (i,pick = this.pick) => this.host.send(move(action,pick,i)) };
        ui.controls.push(button('Indietro',this.submit(move('back')),'back','back'));
        break;
      }
      case 'train':
      case 'tag': {
        const train = g.phase === 'train', c = g.crew[this.pick]!;
        ui.focus = c;
        ui.heading = train ? 'Allenamento' : 'Nuova alleanza';
        ui.instruction = train ? 'Scegli il personaggio e il voto da aumentare di 8.' : 'Scegli un personaggio e un tag. In verde i nuovi legami.';
        crew.select = { allowed: slots, choose: this.select, marked: [this.pick] };
        pos.hand = [{ card: c }];
        const pageSize = 6;
        const pages = Math.ceil(SYNERGY_TAGS.length/pageSize);
        const offset = pageSize*this.tagPage;
        if (!train) {
          const flip = (delta: number) => () => {
            this.tagPage = (this.tagPage + delta + pages) % pages;
            this.host.refresh();
          };
          ui.controls.push(button('Precedenti',flip(-1),'back','tag-prev'), button('Successivi',flip(1),'chevron','tag-next'));
        }
        pos.sides[1] = {
          name: train ? 'Allenamento' : 'Legami', reading: c.short ?? c.name,
          rackTitle: train ? 'Potenzia un voto' : 'Legami  ·  ' + (this.tagPage+1) + '/' + pages,
          keys: train ? slots.map(i => {
            const b = h('button','mt-train',{ type:'button', 'data-train': i },category(i),'+8');
            b.addEventListener('click',this.submit(move('train', this.pick, i)));
            return b;
          }) : SYNERGY_TAGS.slice(offset,offset+pageSize).map((tag,j) => {
            const i = offset+j;
            const n = g.crew.filter(o => o !== c && o.tags.includes(tag)).length;
            const b = h('button', n ? 'mt-tag is-link' : 'mt-tag',
              { type:'button', 'data-mx':'tag-' + i }, h('span','',null,tag));
            b.onclick = this.submit(move('tag',this.pick,i));
            if (n) b.append(h('small','',null,icon('link'),String(n)));
            b.title = TAG_SYNERGIES[tag].label;
            b.disabled = c.tags.includes(tag);
            return b;
          }),
        };
        ui.controls.push(button('Altri premi',this.submit(move('back')),'back','back'));
        break;
      }
    }
  }

  private result(pos: Position, b: Bout) {
    const r = b.round;
    const side = (i: 0 | 1): Station => {
      const card = r.characters[i];
      const count = b.votes?.filter(v => v.pick === i).length;
      const right = r.winner === i;
      return {
        name: b.names[i]!, reading: card.short ?? card.name, winner: r.winner === i,
        stand: { card, label: String(r.lines[i]!.total), detail: card.name },
        // The individual choices are printed beside the names on the score rail.
        // Leave this stand clear of the card's value, even with seven matching votes.
        badges: count === undefined ? undefined : [{
          text: !count ? 'Nessun voto' : right ? count === 1 ? '1 voto giusto' : count + ' voti giusti' : count + ' in trappola',
          tone: !count ? undefined : right ? 'good' : 'bad',
        }],
      };
    };
    pos.sides = [side(0),side(1)];
    pos.result = b;
    pos.turn = r.winner;
    pos.panel.heading = r.winner === null ? 'Pari' : r.characters[r.winner].name + '  +' + r.points;
    pos.panel.instruction = b.note ?? b.names.join('  /  ');
    pos.seal = CAT_WORDS[r.index];
    pos.number = CAT_WORDS[r.index] + '  ·  ' + r.lines.map(l => l.total).join(' – ');
  }

  private finale(pos: Position, g: Game, d: Decision): Position {
    const v = g.verdict!, ui = pos.panel;
    const won = v.success !== false;
    pos.win = won;
    pos.actor = 'Verdetto';
    pos.number = 'Verdetto';
    ui.heading = v.title;
    ui.instruction = v.detail;
    if (g.kind === 'bank' || g.kind === 'king') {
      this.result(pos, g.last!);
      for (const [i,s] of pos.sides.entries()) {
        const seat = g.names.indexOf(s.name);
        s.score = g.kind === 'king' ? g.scores[seat] : g.last!.round.lines[i]!.total;
        s.winner = g.kind === 'king' ? v.winners.includes(seat) : false;
      }
      if (g.kind === 'bank') pos.turn = null;
      pos.actor = 'Verdetto';
      ui.heading = v.title;
      ui.instruction = v.detail;
      pos.meter = g.kind === 'king' ? g.streak : 1;
    } else {
      if (g.kind === 'auction' || g.kind === 'thrones') {
        const order = [...g.seats].sort((a,b) => g.scores[b]! - g.scores[a]! || (g.kind === 'auction' ? g.differential[b]! - g.differential[a]! : 0));
        this.opponent(pos,g,order[0]!,order[1]!);
        pos.number = g.kind === 'auction' ? 'Classifica finale' : 'Sette troni';
      } else {
        pos.sides = [player(g,0),player(g,1)];
        pos.sides[0].reading = award(g,0);
        pos.sides[1].reading = award(g,1);
        const boss = g.kind === 'raid' ? g.enemy : g.kind === 'survival' ? g.boss : null;
        if (boss) pos.sides[1] = {
          name: boss.short ?? boss.name, reading: award(g,1), winner: !won, score:g.scores[1],
          stand: { card: boss, label: won ? 'Sconfitto' : 'Boss' },
        };
        if (g.kind === 'raid') {
          pos.boss = g.enemy.id;
          pos.sides[0].fallen = g.lost;
          pos.meter = g.scores[0];
        } else if (g.kind === 'survival') pos.meter = g.lives;
        else for (const s of pos.sides) s.heat = g.heat;
        pos.number = g.scores.join('  –  ');
      }
      pos.progress = scores(g.kind === 'survival' ? g.chapter!.bouts : g.bouts);
      if (g.kind === 'auction' || g.kind === 'thrones') pos.progress = [];
      pos.turn = pos.sides[0].winner ? 0 : pos.sides[1].winner ? 1 : null;
    }
    const puzzle = g.options.format === 'puzzle';
    if (puzzle) {
      const record = puzzleRecord(g.options.day);
      if (record) pos.event = 'Record ' + record.best + '/7  ·  Tentativi ' + record.attempts + (record.solvedAt ? '  ·  Risolto al tentativo ' + record.solvedAt : '');
    }
    const again = primary(d.vote || (puzzle ? 'Riprova' : g.kind === 'survival' ? 'Nuova corsa' : 'Rivincita'), d.again, 'reroll', 'again');
    again.disabled = !!d.vote;
    ui.controls.push(button('Risultati', () => this.host.book(), 'archive', 'results'));
    if (g.bouts.length || g.kind === 'auction') ui.controls.push(button('Replay', () => d.replay(
      g.kind === 'survival' ? g.chapter!.bouts : g.kind === 'bank' || g.kind === 'king' ? [g.last!] : g.bouts,
      g.kind === 'auction' ? g : undefined), 'play', 'replay'));
    ui.controls.push(button('Modalità',d.index,'grid','index'),again);
    return pos;
  }
}
