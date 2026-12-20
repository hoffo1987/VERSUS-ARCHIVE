import type { Game } from '../../game/modes';
import type { Auction, Fixture } from '../../game/modes/auction';
import type { Bout } from '../../game/modes/match';
import { puzzleRecord } from '../../game/modes/records';
import { teamSynergy } from '../../game/rules';
import { h } from '../hud/dom';
import { icon } from '../hud/glyphs';
import { CAT_WORDS } from '../hud/vocab';
import { actions, band, button, category, face, info, lineItems, over, pad, pill, plate, primary, rail, row, tiny, title } from './kit';

export function battleLine(b: Bout, detail = false): HTMLElement {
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
  box.append(band(label, h('b', 'mx-verdict', null, verdict)),
    h('div', 'mx-matchup', null, ...r.characters.map((c, i) =>
      h('div', 'mx-fighter' + (r.winner === i ? ' is-won' : ''), null,
        plate(c, { big: true, rank: b.names[i], badge: b.forfeit ? undefined : String(r.lines[i]!.total) }),
        !b.forfeit && lineItems(r.lines[i]!)))));
  if (b.note) box.append(info(b.note));
  if (b.votes) box.append(row(...b.votes.map((vote) => pill(vote.name + ' · ' + (vote.pick ? 'B' : 'A') + (vote.points ? ' +1' : ' ×'), vote.points ? 'is-link' : ''))));
  if (b.ranking) box.append(h('div', 'mx-ranking', null, ...b.ranking.map((rec) =>
    band(face(rec.card), h('span', '', null, rec.card.name), h('b', '', null, rec.line.total), rec.doubled && pill('×2'), pill('+' + rec.gain)))));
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

export type Replay = (bouts: Bout[]) => void;

function review(bouts: Bout[], replay: Replay, g: Game) {
  const list = h('div', 'mx-ledger');
  for (const [i, b] of bouts.entries()) {
    const label = (b.sudden ? 'Spareggio' : CAT_WORDS[b.round.index]) + ' · ' + b.round.characters.map((c) => c.name).join(' contro ');
    const details = h('details', 'mx-recap', null, h('summary', '', { 'aria-label': label }, battleLine(b), icon('chevron')));
    details.addEventListener('toggle', () => {
      if (!details.open || details.childElementCount > 1) return;
      const note = b.ranking ? row(...b.ranking.map((r) =>
        pill(g.names[r.seat] + ' · ' + r.card.name + ' +' + r.gain, r.gain ? 'is-link' : ''))) : null;
      details.append(h('div', 'mx-expanded', null, battleLine(b, true), note,
        !b.forfeit && !b.sudden && actions(button('Rivedi in 3D', () => replay([b]), 'play', '', 'watch-' + i))));
    });
    list.append(details);
  }
  return list;
}

function championship(g: Auction, replay: Replay) {
  const list = h('div', 'mx-fixtures', null, over('Calendario · apri un incontro'));
  g.fixtures.forEach((f: Fixture, i) => {
    const [a,b] = f.seats;
    const label = h('summary', '', { 'data-fixture': i },
      h('span', f.winner === a ? 'is-won' : '', null, g.names[a]),
      h('b', '', null, f.scores.join(' – ') + (f.bouts.length > 7 ? ' ★' : '')),
      h('span', f.winner === b ? 'is-won' : '', null, g.names[b]), icon('chevron'));
    const item = h('details', 'mx-fixture', null, label);
    item.addEventListener('toggle', () => {
      if (!item.open || item.childElementCount > 1) return;
      item.append(actions(primary('Guarda in 3D', () => replay(f.bouts), 'play', 'watch-fixture')), review(f.bouts, replay, g));
    });
    list.append(item);
  });
  return list;
}

export function logbook(g: Game, replay: Replay): HTMLElement {
  const out = h('div', 'mx-book');
  if (g.kind === 'auction') {
    out.append(h('div', 'mx-places', null, ...g.seats.map((s) => pill(g.names[s] + ' · ' + g.credits[s] + ' crediti'))));
    if (g.end) out.append(championship(g, replay));
  } else if (g.kind === 'survival') {
    for (const ch of [...g.chapters].reverse()) {
      out.append(h('details', 'mx-chapter', null,
        h('summary', '', null, pad(ch.stage) + ' · ' + ch.foes + ' · ' + ch.scores.join(' – ') + (ch.win ? ' · vittoria' : ' · sconfitta')),
        review(ch.bouts, replay, g)));
    }
  } else if (g.bouts.length) {
    out.append(review(g.bouts, replay, g));
  }
  if (g.kind !== 'bank' && g.kind !== 'king' && (g.kind !== 'thrones' || g.end)) {
    g.teams.forEach((t, i) => {
      if (t.length !== 7 || !t.some(Boolean)) return;
      const links = teamSynergy(t, 'standard').links;
      out.append(rail(g.labels[i]!, t, {
        heat: g.kind === 'versus' ? g.heat : undefined,
        fallen: g.kind === 'raid' ? g.lost : -1,
        gains: g.kind === 'auction' ? t.map((c) => c ? g.prices.get(c.id) ?? 0 : 0) : undefined,
      }));
      if (g.kind === 'auction') out.append(info('I numeri indicano il prezzo di acquisto in crediti.'));
      if (links.length) out.append(row(...links.map((l) => pill(l.label + ' +' + l.bonus, 'is-link'))));
    });
  }
  if (g.feed.length) {
    out.append(over('Ultimi eventi'), h('ul', 'mx-log', null, ...g.feed.map((s) => h('li', '', null, s))));
  }
  if (!out.childElementCount) out.append(info('Qui compariranno i verdetti mano a mano che si gioca.'));
  return out;
}

export function finale(g: Game, replay: Replay, rematch: () => void, index: () => void, status = ''): HTMLElement {
  const v = g.verdict!;
  const puzzle = g.options.format === 'puzzle';
  const record = puzzle ? puzzleRecord(g.options.day) : null;
  const retry = primary(status || (puzzle ? 'Riprova' : g.kind === 'survival' ? 'Nuova corsa' : 'Rivincita'), rematch, 'reroll', 'again');
  retry.disabled = !!status;
  const out = h('section', 'mx-final', null,
    h('div', 'mx-end-title', null, icon(v.success === false ? 'shield' : 'trophy'), title(v.title, v.detail)),
    standings(g),
    record && info('Record ' + record.best + '/7 · Tentativi ' + record.attempts + (record.solvedAt ? ' · Risolta al tentativo ' + record.solvedAt : '')),
    actions(retry, button('Modalità', index, 'grid', '', 'index')),
    logbook(g, replay));
  return out;
}

/** Information public at every point. Keep individual hands off the spectator view. */
export function scoreboard(g: Game): HTMLElement {
  if (g.kind === 'survival') {
    return row(pill('Tappa ' + g.stage + '/10'), pill(g.lives + (g.lives === 1 ? ' vita' : ' vite'), 'is-gold'), pill('Cambi ' + g.rerolls));
  }
  if (g.kind === 'auction' && !g.end) return h('div', 'mx-strip', null, ...g.seats.map((i) => {
    const p = i === g.high ? ' is-gold' : g.passed.has(i) ? ' is-out' : i === g.actor ? ' is-active' : '';
    return h('span', 'mx-score' + p, null, h('b', '', null, g.names[i]), h('small', '', null, g.teams[i]!.filter(Boolean).length + '/7'), h('strong', '', null, g.credits[i]));
  }));
  if (g.kind === 'raid') return row(pill(g.goal + ' vittorie richieste'), pill('Squadra ' + g.crew.filter(Boolean).length + '/7'));
  return h('div', 'mx-strip', null, ...g.labels.map((name,i) => {
    const draft = (g.kind === 'versus' && g.placed < 14) || g.kind === 'thrones';
    const value = draft ? g.teams[i]!.filter(Boolean).length + '/7' : String(g.scores[i]);
    const active = !g.end && (g.kind === 'versus' ? g.active === i : g.waiting.includes(i));
    const status = (g.kind === 'bank' && g.banker === i) || (g.kind === 'king' && g.defender === i);
    return h('span', 'mx-score' + (active ? ' is-active' : '') + (status ? ' is-gold' : ''), null,
      status && icon('crown'), h('b', '', null, name), h('strong', '', null, value),
      g.kind === 'versus' && g.canRaise[i] && icon('flame'), g.kind === 'versus' && g.canReturn[i] && icon('reroll'));
  }));
}

export function viewer(g: Game, sent: boolean, book: () => void): HTMLElement {
  const handover = g.phase === 'result' && g.last;
  const publicPair = g.kind === 'bank' && !handover;
  const out = h('section', 'mx-decision mx-wait', null);
  if (handover) out.append(battleLine(handover, true));
  else if (publicPair) out.append(h('div', 'mx-hand mx-two', null, ...g.contestants.map((c) => plate(c))), g.pitch ? h('q', 'mx-clue', null, g.pitch) : '');
  else if (g.kind === 'auction') out.append(plate(g.current, { big: true, badge: g.price + ' crediti' }));
  else if (g.kind === 'versus' && g.phase === 'market') out.append(h('div', 'mx-hand', null, ...g.optionsOnTable.map((c) => plate(c, { badge: '+' + (g.heat.get(c.id) ?? 0) }))));
  else if (g.kind === 'versus' && (g.phase === 'draw' || g.phase === 'give')) out.append(plate(g.optionsOnTable[0]!, { big: true }));
  else if (g.kind === 'king' && g.champion) out.append(plate(g.champion, { big: true, badge: 'Campione' }));
  else if (g.kind === 'raid') out.append(rail(g.labels[0]!, g.crew));
  else out.append(h('div', 'mx-hold', null, icon(g.secret ? 'lock' : 'team')));
  out.append(title(sent ? 'Scelta inviata' : 'In attesa di ' + g.waiting.map((i) => g.names[i]).join(', '),
    g.secret ? 'Le scelte restano coperte fino alla conferma.' : g.feed[0] ?? 'La partita continua appena arriva la mossa.'),
    tiny('Registro della partita', book, 'archive'));
  return out;
}
