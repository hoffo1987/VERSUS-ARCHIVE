import type { Ticket } from '../instruments/ScoreRail';
import type { Game } from '../../game/modes';
import type { Auction, Fixture } from '../../game/modes/auction';
import type { Bout } from '../../game/modes/match';
import { h } from '../hud/dom';
import { icon } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { actions, band, button, category, credits, face, info, type Inspect, lineItems, over, pad, pill, plate, primary, rail, rove, row, upgrades } from './kit';

function battleLine(b: Bout, detail = false): HTMLElement {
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
      plate(c, { rank: b.names[i], badge: b.forfeit ? undefined : String(r.lines[i]!.total) }),
      !b.forfeit && lineItems(r.lines[i]!)));
  const special = b.forfeit || b.sudden;
  const seal = h('div', 'mx-duel-seal',
    { 'aria-label': special ? verdict : 'Scarto di ' + r.margin, 'data-side': r.winner ?? 'tie' },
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

function standings(g: Game): HTMLElement {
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

export function logbook(g: Game, replay: Replay, inspect: Inspect): HTMLElement {
  const book = h('div', 'mx-book');
  const out = h('section', 'mx-folio');
  const squads = h('section', 'mx-folio');
  const news = h('section', 'mx-folio');
  if (g.end) out.append(over('Risultato finale'),standings(g));
  else if (g.kind !== 'auction') {
    // At turn zero the room roster is already useful. The public counter
    // never includes names or values of unplayed cards.
    out.append(over(g.kind === 'king' ? 'Trono e coda' : 'Al tavolo'), scoreboard(g));
  }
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
  if (leaves.length < 2) {
    for (const { el } of leaves) book.append(...el.children);
    return book;
  }
  const index = h('div', 'mx-dividers', { role: 'group', 'aria-label': 'Sezioni del registro' });
  const select = (page: number) => {
    for (const [i, { el }] of leaves.entries()) {
      el.hidden = i !== page;
      index.children[i]!.setAttribute('aria-pressed', String(i === page));
      index.children[i]!.classList.toggle('va-key--brass', i === page);
    }
    // Keep details open between leaves. Start each at the top even after a
    // long fixture list, without scrolling the table behind the overlay.
    const wrap = index.closest('.va-card');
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

/** Information public at every point. Keep individual hands off the spectator view. */
export function scoreboard(g: Game): HTMLElement {
  if (g.kind === 'survival') {
    const lives=pill(g.lives + (g.lives === 1 ? ' vita' : ' vite'), 'mx-lives');
    lives.prepend(h('span','mx-stones',{'aria-hidden':'true'},...[1,2,3].map(n=>h('i',n>g.lives?'is-empty':''))));
    return row(pill('Tappa ' + g.stage + '/10'), lives, pill('Cambi ' + g.rerolls));
  }
  if (g.kind === 'auction' && !g.end) return h('div', 'mx-strip is-budget', null, ...g.seats.map((i) => {
    const p = i === g.high ? ' is-gold' : g.passed.has(i) ? ' is-out' : i === g.actor ? ' is-active' : '';
    return h('span', 'mx-score' + p, {'data-seat':i}, h('b', '', null, g.names[i]), h('small', '', null, g.teams[i]!.filter(Boolean).length + '/7'), h('strong', '', null, g.credits[i]));
  }));
  if (g.kind === 'raid') return row(pill(g.goal + ' vittorie richieste'), pill('Squadra ' + g.crew.filter(Boolean).length + '/7'));
  if (g.kind === 'thrones' && !g.end) return row(...g.names.map((name,i) =>
    pill(name + (g.locked.has(i) ? ' · Confermato' : ' · In scelta'))));
  const queue = g.kind === 'king' && !g.end ? [g.defender,...g.queue] : undefined;
  return h('div', 'mx-strip', null, ...(queue ?? g.labels.map((_,i)=>i)).map((i,n) => {
    const name = g.labels[i]!;
    const draft = g.kind === 'versus' && g.placed < 14;
    const value = draft ? g.teams[i]!.filter(Boolean).length + '/7' : String(g.scores[i]);
    const active = !g.end && (g.kind === 'versus' ? g.active === i : g.waiting.includes(i));
    const status = (g.kind === 'bank' && g.banker === i) || (g.kind === 'king' && g.defender === i);
    const place = n - Number(g.phase==='attack');
    const next = queue && n > 0 && h('small','mt-order',{'aria-label':place ? 'In coda al posto ' + place : 'Sfidante in gioco'},
      place ? place + '°' : icon('blades'));
    return h('span', 'mx-score' + (active ? ' is-active' : '') + (status ? ' is-gold' : ''), {'data-player':g.kind==='versus'?i:null,'data-seat':i},
      status && icon('crown'), next, h('b', '', null, name), h('strong', '', null, value),
      g.kind === 'versus' && g.canRaise[i] && icon('flame'), g.kind === 'versus' && g.canReturn[i] && icon('reroll'));
  }));
}

/** Data printed above the two stations. Never pass the contents of a hand or ballot to the display. */
export function roomScores(g: Game, me?: number, lookingAt?: string): Ticket[] | undefined {
  const { names, waiting } = g;
  if (g.kind === 'versus' && g.options.format !== 'pairs' ||
      (g.kind === 'raid' || g.kind === 'survival') && names.length === 1) return;
  const order = g.kind === 'king' && !g.end ? [g.defender,...g.queue] : [...g.seats];
  return order.map((seat,index) => {
    const name = names[seat]!;
    const active = !g.end && waiting.includes(seat);
    const mine = me === seat;
    const t: Ticket = { seat, name, amount:'', active, mine };
    if (g.kind === 'versus') {
      t.side = seat % 2 as 0 | 1;
      t.note = active ? (g.phase === 'recruit' ? 'RECLUTA' : g.phase === 'partner' ? 'PIAZZA' : 'DI TURNO') :
        t.side ? 'BLU' : 'ROSSI';
    } else if (g.kind === 'raid' || g.kind === 'survival') {
      t.mark = active ? 'team' : undefined;
      t.note = active ? 'AL COMANDO' : undefined;
    } else {
      t.amount = String(g.scores[seat]);
      if (g.kind === 'auction' && !g.end) {
        t.amount = String(g.credits[seat]);
        t.out = g.passed.has(seat);
        t.note = [g.teams[seat]!.filter(Boolean).length + '/7', t.out ? 'PASSA' : seat === g.high ? 'IN TESTA' : ''].filter(Boolean).join(' · ');
      } else if (g.kind === 'thrones' && !g.end) {
        t.amount = g.turn + '/7';
        if (g.locked.has(seat)) t.mark = 'check';
      } else if (g.kind === 'bank') {
        // Only a published hand may disclose a pick. In the next hand the
        // previous bout still exists but no badge can reveal a pending vote.
        const votes = g.end || g.phase === 'result' ? g.last?.votes : undefined;
        if (seat === g.banker) {
          if (!g.end) t.mark = 'crown';
          if (votes) t.note = 'BANCO +' + votes.filter(v => !v.points).length;
        } else if (votes) {
          const vote = votes[seat - Number(seat > g.banker)]!;
          t.side = vote.pick as 0 | 1;
          t.note = (vote.pick ? 'B' : 'A') + (vote.points ? ' +1' : ' ×');
        } else if (g.locked.has(seat)) t.mark = 'check';
      } else if (g.kind === 'king' && !g.end) {
        if (!index) t.mark = 'crown';
        else if (active) t.mark = 'blades';
        else t.note = (index - Number(g.phase === 'attack')) + (names.length > 7 ? '°' : '° IN CODA');
      }
      if (g.verdict?.winners.includes(seat)) t.mark = 'crown';
      t.watching = name === lookingAt;
    }
    return t;
  });
}
