import type { Auction, Matchday } from '../../../game/modes/auction';
import type { Bout } from '../../../game/modes/match';
import type { Format } from '../../../net/tableProtocol';
import { h } from '../../hud/dom';
import { CAT_WORDS } from '../../hud/vocab';
import { lineItems } from '../kit';
import { position, track, type Position, type Station } from './position';

export function instantResult(format: Format, b: Bout, n: number, count: number) {
  const r = b.round;
  const title = b.sudden ? 'Spareggio' : CAT_WORDS[r.index]!;
  const pos = position(format,title,b.plate?.caption ?? (n + ' / ' + count));
  pos.result = b;
  pos.turn = r.winner;
  pos.progress = b.goal ? track(b.scores[0],b.goal) : count > 1 ? track(n-1,count) : [];
  pos.seal = b.goal ? b.scores[0] + ' / ' + b.goal : b.forfeit ? 'Rinuncia' : r.winner === null ? 'Pari' : '+' + r.points;
  pos.meter = b.goal ? b.scores[0] : b.votes ? 1 : undefined;
  const side = (i: 0 | 1): Station => {
    const card = r.characters[i];
    return {
      name: b.names[i], reading: card.short ?? card.name, score:b.scores[i], winner:r.winner === i,
      stand: { card, label: b.forfeit ? (r.winner === i ? 'Vince' : 'Cede') : String(r.lines[i].total) },
    };
  };
  pos.sides = [side(0),side(1)];
  const ui = pos.panel;
  ui.heading = b.forfeit ?? (r.winner === null ? 'Pari' : r.characters[r.winner].name + '  +' + r.points);
  ui.instruction = b.note ?? (b.names.join('  /  ') + '    ·    ' + b.scores.join(' – '));
  if (b.ranking) {
    // All seats travel with their own score. Split the real contenders across
    // the two trays, instead of hiding players 3–6 behind the leading pair.
    const all = b.ranking;
    const split = Math.ceil(all.length/2);
    const tray = (start:number): Station => ({
      name: all[start]!.name, reading:'Voto ' + all[start]!.line.total + '  ·  Totale ' + all[start]!.standing,
      hand: all.slice(start,start+split).map(row => ({
        card:row.card, selected:row.line.total === all[0]!.line.total,
        label:String(row.line.total) + (row.doubled ? '  ×2' : ''),
      })),
    });
    pos.sides = [tray(0),tray(split)];
    pos.room = all.map((row,seat) => ({
      seat, name:row.name, amount:String(row.standing), note:'+' + row.gain + (row.doubled ? '  ×2' : ''),
      mark:seat === 0 ? 'crown' : undefined,
    }));
    pos.seal = 'Trono ' + n;
    pos.turn = r.winner === null ? null : 0;
    ui.heading = b.note ?? 'Puntate';
    ui.instruction = all.map(row => row.name + ' +' + row.gain).join('   ·   ');
    ui.fields = [h('div','mt-standings',null,...all.map(row =>
      h('span','',null,row.name,' ',h('b','',null,row.standing))))];
  } else if (b.votes) {
    ui.fields = [h('div','mt-standings',null,...b.votes.map(v =>
      h('span', v.points ? 'is-good' : 'is-bad',null,v.name,' ',h('b','',null,v.pick ? 'B' : 'A'),v.points ? ' +1' : ' ×')))];
  } else if (!b.forfeit) {
    ui.fields = [h('div','mt-detail',null,...r.lines.map(l =>
      h('div','',null,h('b','',null,l.total),lineItems(l))))];
  }
  return pos;
}

/** The league has already been scored. Pick the closest fixture and the blow
 * that made the winner unreachable. Never draw again for the camera. */
export function decisiveBout(day: Matchday, i: number): Bout {
  const match = day.games.reduce((a,b) =>
    Math.abs(a.scores[0]-a.scores[1]) <= Math.abs(b.scores[0]-b.scores[1]) ? a : b);
  const win = match.seats[0] === match.winner ? 0 : 1;
  const decisive = match.bouts.find(b => b.sudden ||
    b.round.winner === win && b.scores[win] > match.scores[win === 0 ? 1 : 0])!;
  return { ...decisive, plate: { step:i, caption:'Giornata ' + i + ' · ' + decisive.names.join(' / ') } };
}

export function leagueDay(g: Auction, day: Matchday, i: number): Position {
  const order = [...g.seats].sort((a,b) => day.scores[b]! - day.scores[a]! || day.differential[b]! - day.differential[a]!);
  const pos = position('auction','Giornata ' + i, 'Girone  ·  ' + i + '/' + g.days.length);
  pos.progress = track(i-1,g.days.length);
  pos.room = order.map((seat,index) => ({
    seat, name:g.names[seat]!, amount:String(day.scores[seat]), mark:index ? undefined : 'crown',
    note:day.bye === seat ? 'RIPOSO' : 'Δ ' + day.differential[seat],
  }));
  pos.sides = ([0,1] as const).map(p => ({
    name: p ? 'Ospiti' : 'Casa', reading: 'Capitani in campo',
    hand:day.games.map(f => ({ card:g.teams[f.seats[p]]![6]!, label:String(f.scores[p]), selected:f.winner === f.seats[p] })),
  })) as Position['sides'];
  const ui = pos.panel;
  ui.heading = i === g.days.length ? 'Classifica finale' : 'Classifica provvisoria';
  ui.instruction = day.games.map(f => g.names[f.seats[0]] + ' ' + f.scores.join('–') + ' ' + g.names[f.seats[1]] + (f.bouts.length > 7 ? ' ★' : '')).join('   ·   ');
  if (day.bye !== null) ui.instruction += '  ·  Riposa ' + g.names[day.bye];
  ui.fields = [h('div','mt-standings',null,...order.map(n => h('span',n === order[0] ? 'is-good' : '',null,
    g.names[n], ' ', h('b','',null,day.scores[n]), ' (Δ ' + day.differential[n] + ')')))];
  return pos;
}
