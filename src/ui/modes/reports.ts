import type { Game } from '../../game/modes';
import type { Auction, Fixture } from '../../game/modes/auction';
import type { Bout } from '../../game/modes/match';
import { puzzleRecord } from '../../game/modes/records';
import { h } from '../hud/dom';
import { icon } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { actions, band, between, button, category, credits, exhibit, face, feature, identity, info, type Inspect, lineItems, over, pad, piece, pill, plate, primary, profile, rail, rove, row, tiny, title, upgrades } from './kit';
import { CATALOG } from './catalog';

/** Only the current round owns the turntable. Replays and ledger details keep the medal. */
export function liveBattle(b: Bout, g: Game): HTMLElement {
  const centre = g.kind === 'king' ? piece('king', g.streak) : g.kind === 'bank' ? piece('bank', 1) : undefined;
  return battleLine(b, true, centre);
}

export function battleLine(b: Bout, detail = false, centre?: HTMLElement): HTMLElement {
  const r = b.round;
  const verdict = b.forfeit ?? (r.winner === null ? 'Pari' : r.characters[r.winner].name + (r.points ? ' +' + r.points : ''));
  const box = h('div', detail ? 'mx-battle-detail' : 'mx-battle-line');
  const label = b.sudden ? pill('Spareggio') : category(r.index);
  if (!detail) {
    const cols = r.characters.map((c, i) => h('span', 'mx-rival' + (r.winner === i ? ' is-won' : ''), null,
      face(c), h('span', '', null, c.short ?? c.name), h('b', '', null, b.forfeit ? (r.winner === i ? '✓' : '–') : r.lines[i]!.total)));
    box.append(label, cols[0]!, cols[1]!, h('span', 'mx-gain', null, r.winner === null ? '=' : b.sudden ? '★' : '+' + r.points));
    return box;
  }
  const fighters = r.characters.map((c, i) =>
    h('div', 'mx-fighter' + (r.winner === i ? ' is-won' : ''), null,
      plate(c, { big: true, rank: b.names[i], badge: b.forfeit ? undefined : String(r.lines[i]!.total) }),
      !b.forfeit && lineItems(r.lines[i]!)));
  const special = b.forfeit || b.sudden;
  const seal = h('div', 'mx-duel-seal',
    { 'aria-label': special ? verdict : 'Scarto di ' + r.margin, 'data-side': r.winner ?? 'tie' },
    centre,
    h('div', 'mx-duel-medal', null, special ? icon(b.sudden ? 'star' : 'blades') :
      r.winner === null ? '=' : r.margin), !special && r.winner !== null && h('small', '', null, 'Scarto'));
  box.append(band(label, h('b', 'mx-verdict', null, verdict)),
    h('div', 'mx-matchup', null, fighters[0]!, seal, fighters[1]!));
  if (b.note) box.append(info(b.note));
  if (b.votes) box.append(h('div', 'mx-row mx-votes', null, ...b.votes.map((vote) =>
    pill(vote.name + ' · ' + (vote.pick ? 'B' : 'A') + (vote.points ? ' +1' : ' ×'), vote.points ? 'is-link' : 'is-missed'))));
  if (b.ranking) box.append(h('div', 'mx-ranking', null, ...b.ranking.map((rec) =>
    band(face(rec.card), h('span', '', null, h('b', '', null, rec.name), h('small', '', null, rec.card.name)),
      h('b', '', null, rec.line.total), rec.doubled && pill('×2'), pill('+' + rec.gain, rec.gain ? 'is-link' : '')))));
  return box;
}

export function standings(g: Game): HTMLElement {
  const labels = g.labels;
  const order = labels.map((_, i) => i);
  if (g.kind === 'bank' || g.kind === 'king' || g.kind === 'auction' || g.kind === 'thrones') {
    order.sort((a,b) => g.scores[b]! - g.scores[a]! || (g.kind === 'auction' ? g.differential[b]! - g.differential[a]! : 0));
  }
  return h('div', 'mx-places', null, ...order.map((i) => {
    const win = g.verdict?.winners.includes(i);
    const diff = g.kind === 'auction' ? g.differential[i]! : 0;
    const sub = g.kind === 'auction' ? 'Δ ' + (diff > 0 ? '+' : '') + diff : g.kind === 'king' ? 'Serie ' + g.records[i] : '';
    return h('div', 'mx-place' + (win ? ' is-gold' : ''), null, win ? icon('trophy') : h('span', 'mx-seat', null, i+1),
      h('b', '', null, labels[i]), sub && h('small', '', null, sub), h('strong', '', null, g.scores[i]));
  }));
}

export type Replay = (bouts: Bout[], league?: Auction) => void;

function review(bouts: Bout[], replay: Replay) {
  const list = h('div', 'mx-ledger');
  for (const [i, b] of bouts.entries()) {
    const label = (b.sudden ? 'Spareggio' : CAT_WORDS[b.round.index]) + ' · ' + b.round.characters.map((c) => c.name).join(' contro ');
    const details = h('details', 'mx-recap', null, h('summary', '', { 'aria-label': label }, battleLine(b), icon('chevron')));
    details.addEventListener('toggle', () => {
      if (!details.open || details.childElementCount > 1) return;
      details.append(h('div', 'mx-expanded', null, battleLine(b, true),
        !b.forfeit && !b.sudden && actions(button('Rivedi in 3D', () => replay([b]), 'play', '', 'watch-' + i))));
    });
    list.append(details);
  }
  return list;
}

function championship(g: Auction, replay: Replay) {
  const list = h('div', 'mx-fixtures', null,
    band(over('Calendario · apri un incontro'), button('Rivedi il girone', () => replay([], g), 'play', '', 'watch-league')));
  const fixture = (f: Fixture) => {
    const i = g.fixtures.indexOf(f);
    const [a,b] = f.seats;
    const label = h('summary', '', { 'data-fixture': i },
      h('span', f.winner === a ? 'is-won' : '', null, g.names[a]),
      h('b', '', null, f.scores.join(' – ') + (f.bouts.length > 7 ? ' ★' : '')),
      h('span', f.winner === b ? 'is-won' : '', null, g.names[b]), icon('chevron'));
    const item = h('details', 'mx-fixture', null, label);
    item.addEventListener('toggle', () => {
      if (!item.open || item.childElementCount > 1) return;
      item.append(actions(primary('Guarda in 3D', () => replay(f.bouts), 'play', 'watch-fixture')), review(f.bouts, replay));
    });
    list.append(item);
  };
  g.days.forEach((d,k) => {
    list.append(over('Giornata ' + (k+1) + (d.bye === null ? '' : ' · Riposa ' + g.names[d.bye])));
    d.games.forEach(fixture);
  });
  return list;
}

export function logbook(g: Game, replay: Replay, inspect: Inspect, bound = false): HTMLElement {
  const book = h('div', 'mx-book');
  const out = h('section', 'mx-folio');
  const squads = h('section', 'mx-folio');
  const news = h('section', 'mx-folio');
  if (g.kind === 'auction') {
    out.append(h('div', 'mx-places', null, ...g.seats.map((s) => pill(g.names[s] + ' · ' + credits(g.credits[s]!)))));
    if (g.end) out.append(championship(g, replay));
  } else if (g.kind === 'survival') {
    const trained = g.crew.filter((c) => upgrades(c).length);
    if (trained.length) out.append(over('Potenziamenti permanenti'),
      row(...trained.map((c) => pill([c.name,...upgrades(c)].join(' · '), 'is-gold'))));
    if (g.reserve.length) out.append(over('Riserve · ' + g.reserve.length),
      row(...g.reserve.map((c) => pill([c.name,...upgrades(c)].join(' · ')))));
    if (g.chapters.length) out.append(over('Diario di viaggio'));
    for (const [i, ch] of [...g.chapters.entries()].reverse()) {
      const attempt = 1 + i - g.chapters.findIndex((other) => other.stage === ch.stage);
      out.append(h('details', 'mx-chapter', null,
        h('summary', ch.win ? 'is-won' : 'is-lost', null,
          h('strong', 'mx-milestone', null, pad(ch.stage)),
          h('div', 'mx-foes', null, h('b', '', null, ch.foes),
            h('small', '', null, 'Tentativo ' + attempt + (ch.bouts.at(-1)?.sudden ? ' · Spareggio' : ''))),
          h('b', 'mx-chapter-score', null, ch.scores.join(' – ')),
          pill(ch.win ? 'Vittoria' : 'Sconfitta', ch.win ? 'is-link' : 'is-missed'), icon('chevron')),
        review(ch.bouts, replay)));
    }
  } else if (g.bouts.length) {
    out.append(over('Duelli · ' + g.bouts.length), review(g.bouts, replay));
  }
  if (g.kind !== 'bank' && g.kind !== 'king' && (g.kind !== 'thrones' || g.end)) {
    g.teams.forEach((t, i) => {
      if (t.length !== 7 || !t.some(Boolean)) return;
      squads.append(rail(g.labels[i]!, t, {
        heat: g.kind === 'versus' ? g.heat : undefined,
        fallen: g.kind === 'raid' ? g.lost : -1,
        prices: g.kind === 'auction' ? g.prices : undefined,
        inspect,
      }));
    });
    if (squads.childElementCount) squads.prepend(h('div', 'mx-roster-hint', null,
      icon('search'), info('Seleziona una carta per aprire il fascicolo.' +
        (g.kind === 'auction' ? ' Le targhette dorate indicano i crediti spesi.' : ''))));
  }
  if (g.feed.length) {
    news.append(over('Ultimi eventi'), h('ul', 'mx-log', null, ...g.feed.map((s) => h('li', '', null, s))));
  }
  const record = g.kind === 'auction' ? (g.end ? 'Girone' : 'Crediti') : g.kind === 'survival' ? 'Diario' : 'Duelli';
  const leaves = [{ title: record, el: out }, { title: 'Squadre', el: squads }, { title: 'Cronaca', el: news }]
    .filter(({ el }) => el.childElementCount);
  if (!leaves.length) book.append(info('Qui compariranno i verdetti man mano che si gioca.'));
  if (!bound || leaves.length < 2) {
    // The full podium remains a continuous report, with every verdict reachable.
    for (const { el } of leaves) book.append(...el.children);
    return book;
  }
  const index = h('div', 'mx-dividers', { role: 'group', 'aria-label': 'Sezioni del registro' });
  const select = (page: number) => {
    for (const [i, { el }] of leaves.entries()) {
      el.hidden = i !== page;
      index.children[i]!.setAttribute('aria-pressed', String(i === page));
    }
    // Keep details open between leaves. Start each at the top even after a
    // long fixture list, without scrolling the table behind the overlay.
    const wrap = index.closest('.mx-overlay');
    if (wrap) wrap.scrollTop = 0;
  };
  for (const [i, { title, el }] of leaves.entries()) {
    el.setAttribute('aria-label', title);
    const tab = button(title, () => select(i), undefined, 'mx-divider');
    tab.prepend(h('small', '', { 'aria-hidden': 'true' }, pad(i + 1)));
    index.append(tab);
  }
  book.append(index, ...leaves.map(({ el }) => el));
  rove(index, 'button', true);
  select(0);
  return book;
}

export function finale(g: Game, replay: Replay, inspect: Inspect, rematch: () => void, index: () => void, status = ''): HTMLElement {
  const v = g.verdict!;
  const puzzle = g.options.format === 'puzzle';
  const record = puzzle ? puzzleRecord(g.options.day) : null;
  const retry = primary(status || (puzzle ? 'Riprova' : g.kind === 'survival' ? 'Nuova corsa' : 'Rivincita'), rematch, 'reroll', 'again');
  retry.disabled = !!status;
  const last = g.kind === 'survival' ? g.chapter?.bouts.at(-1) : null;
  const plaque = h('div', 'mx-prize-plaque', null,
    h('div', 'mx-end-title', null, icon(v.success === false ? 'shield' : 'trophy'), title(v.title, v.detail)),
    standings(g),
    last?.sudden && info(last.note ?? 'Spareggio dei capitani'),
    record && info('Record ' + record.best + '/7 · Tentativi ' + record.attempts + (record.solvedAt ? ' · Risolta al tentativo ' + record.solvedAt : '')),
    actions(retry, button('Modalità', index, 'grid', '', 'index')));
  const podium = h('div', 'mx-podium' + (v.success===false ? ' is-lost' : ''), null,
    exhibit(CATALOG[g.options.format].name), plaque);
  if (g.kind === 'raid' || g.kind === 'survival') podium.dataset.lamps = String(g.kind === 'survival' ? g.lives : g.scores[0]);
  return h('section', 'mx-final', null, podium, logbook(g, replay, inspect));
}

/** Information public at every point. Keep individual hands off the spectator view. */
export function scoreboard(g: Game): HTMLElement {
  if (g.kind === 'survival') {
    const lives=pill(g.lives + (g.lives === 1 ? ' vita' : ' vite'), 'mx-lives');
    lives.prepend(h('span','mx-stones',{'aria-hidden':'true'},...[1,2,3].map(n=>h('i',n>g.lives?'is-empty':''))));
    return row(pill('Tappa ' + g.stage + '/10'), lives, pill('Cambi ' + g.rerolls));
  }
  if (g.kind === 'auction' && !g.end) return h('div', 'mx-strip' + (g.names.some(n => n.length > 10) ? ' is-budget' : ''), null, ...g.seats.map((i) => {
    const p = i === g.high ? ' is-gold' : g.passed.has(i) ? ' is-out' : i === g.actor ? ' is-active' : '';
    return h('span', 'mx-score' + p, null, h('b', '', null, g.names[i]), h('small', '', null, g.teams[i]!.filter(Boolean).length + '/7'), h('strong', '', null, g.credits[i]));
  }));
  if (g.kind === 'raid') return row(pill(g.goal + ' vittorie richieste'), pill('Squadra ' + g.crew.filter(Boolean).length + '/7'));
  return h('div', 'mx-strip', null, ...g.labels.map((name,i) => {
    const draft = (g.kind === 'versus' && g.placed < 14) || g.kind === 'thrones';
    const value = draft ? g.teams[i]!.filter(Boolean).length + '/7' : String(g.scores[i]);
    const active = !g.end && (g.kind === 'versus' ? g.active === i : g.waiting.includes(i));
    const status = (g.kind === 'bank' && g.banker === i) || (g.kind === 'king' && g.defender === i);
    return h('span', 'mx-score' + (active ? ' is-active' : '') + (status ? ' is-gold' : ''), {'data-player':g.kind==='versus'?i:null},
      status && icon('crown'), h('b', '', null, name), h('strong', '', null, value),
      g.kind === 'versus' && g.canRaise[i] && icon('flame'), g.kind === 'versus' && g.canReturn[i] && icon('reroll'));
  }));
}

export function viewer(g: Game, sent: boolean, book: () => void): HTMLElement {
  const handover = g.phase === 'result' && g.last;
  const out = h('section', 'mx-decision mx-wait', { 'data-watch': g.phase });
  const waiting = h('div', 'mx-live', { role: 'status' },
    h('i', 'mx-antenna', { 'aria-hidden': 'true' }),
    h('div', '', null, h('b', '', null, sent ? 'Scelta inviata' : 'In attesa di ' + g.waiting.map((i) => g.names[i]).join(', ')),
      info(g.secret ? 'Le scelte restano coperte fino alla conferma.' : 'La partita continua appena arriva la mossa.')),
    tiny('Registro della partita', book, 'archive'));
  if (handover) out.append(liveBattle(handover, g));
  else if (g.kind === 'bank') {
    if (g.phase === 'vote') out.append(row(category(g.category), pill(g.locked.size + '/' + (g.names.length-1) + ' voti')));
    out.append(h('div', 'mx-hand mx-two', null, plate(g.contestants[0], { big: true, badge: 'A' }),
      between('bank','VS', g.locked.size / (g.names.length - 1)), plate(g.contestants[1], { big: true, badge: 'B' })));
    if (g.pitch) out.append(h('q', 'mx-clue', null, g.pitch));
  } else if (g.kind === 'auction') {
    out.append(h('div', 'mx-specimen', { 'data-price': g.price }, plate(g.current, { big: true }),
      h('div', 'mx-copy mx-dial', null, over('Lotto ' + pad(g.lot + 1) + ' / ' + g.lots.length),
        h('div', 'mx-price', null, h('b', '', null, g.price), g.price === 1 ? ' credito' : ' crediti'),
        h('p', 'mx-auction-status', null, (g.phase === 'award' ? 'Aggiudicato a ' : 'In testa · ') + g.names[g.high]),
        identity(g.current))));
  } else if (g.kind === 'versus') {
    const cards = g.optionsOnTable;
    if (g.phase === 'market') {
      out.classList.add('mx-counter');
      out.append(piece('market'), over('Offerte disponibili'), h('div', 'mx-hand', null,
        ...cards.map((c) => plate(c, { badge: g.heat.get(c.id) ? '+' + g.heat.get(c.id) : 'Nuova' }))));
    } else if (g.phase === 'draw' || g.phase === 'give') {
      const card = cards[0]!;
      out.append(h('div', 'mx-specimen', null, plate(card, { big: true }),
        h('div', 'mx-copy', null, over(g.phase === 'give' ? 'In regalo' : 'Ultima pesca'),
          identity(card), h('p', 'mx-quote', null, card.tagline))));
    } else if (g.phase === 'offer' || g.phase === 'take') {
      if (g.phase === 'take') out.append(category(g.offered));
      out.append(h('div', 'mx-hand mx-two', null, plate(cards[0]!), between('box','//'), plate(null,{hidden:g.tag})));
    } else if (g.phase === 'raise' || g.phase === 'call') {
      out.append(row(category(g.index),g.phase === 'call' && pill('All In · ×2', 'is-gold')),
        h('div', 'mx-hand mx-two', null, plate(g.teams[0]![g.index]!,{rank:g.labels[0]}), between('allin','×2'),
          plate(g.teams[1]![g.index]!,{rank:g.labels[1]})));
    } else if (g.phase === 'partner' && g.options.silent) {
      out.append(plate(null, {hidden:'Sigillata',text:'Solo il compagno riceve l’indizio'}));
    } else if (g.phase === 'swap' || g.phase === 'return') {
      out.append(...g.teams.map((t,i) => rail(g.labels[i]!,t,{compact:true,heat:g.heat})));
    } else if (!g.secret) out.append(h('div', 'mx-hand', null, ...cards.map((c) => plate(c))));
    else out.append(feature(g.options.format, [row(icon('lock'), over('Scelta in corso')), waiting]));
  } else if (g.kind === 'king' && g.champion) {
    out.append(feature('king', [row(category(g.category), pill('Fatica −' + g.tired), g.bounty > 0 && pill('Taglia +2','is-gold')),
      profile(g.champion, 'Campione di ' + g.names[g.defender]), waiting], g.streak));
  } else if (g.kind === 'raid') {
    out.append(feature(g.options.format, [profile(g.enemy, g.goal + ' vittorie richieste'), waiting],
      g.crew.filter(Boolean).length));
    if (g.hand.length) out.append(h('div', 'mx-hand' + (g.hand.length>4 ? ' mx-many' : ''), {style:'--cards:'+g.hand.length},
      ...g.hand.map((c) => plate(c))));
    out.append(rail(g.labels[0]!, g.crew,{frozen:g.locked}));
  } else if (g.kind === 'thrones') {
    out.append(feature('thrones', [row(icon('lock'), over(g.phase === 'bet' ? 'Puntate sigillate' : 'Scelte sigillate')),
      row(...g.names.map((name,i) => pill(name + (g.locked.has(i) ? ' ✓' : ' …'),g.locked.has(i)?'is-link':''))), waiting]));
  } else out.append(feature(g.options.format, [waiting]));
  if (!out.contains(waiting)) out.append(waiting);
  return out;
}
