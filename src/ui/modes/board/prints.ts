import type { PlayerId } from '../../../engine/layout';
import type { Card } from '../../../game/modes/match';
import { slots } from '../../../game/modes/match';
import { isSynergyTag } from '../../../game/synergy';
import { h } from '../../hud/dom';
import { icon, catIcon } from '../../hud/glyphs';
import { CAT_SHORT, CAT_WORDS } from '../../hud/vocab';
import { CATALOG, displayStyle } from '../catalog';
import { upgrades } from '../kit';
import { signet } from '../signet';
import { lifted, linksFor, type Position, type Station, type Offer } from './position';
import { offerId, players, slotId, standId } from './layout';

export type Inspect = (c: Card, place?: string) => void;

function rack(s: Station, p: PlayerId) {
  const box = h('div','mt-insert',{'data-rack':p});
  const c = s.stand?.card;
  if (c) {
    const name = c.short ?? c.name;
    const note = [s.name !== name ? s.name : '', s.reading !== name && s.reading !== c.series ? s.reading : '']
      .filter(Boolean).join(' · ');
    box.append(h('div','mt-engraved',null,h('b','',null,name),note && h('small','',null,note)));
  }
  if (s.rackTitle && !s.hand) box.append(h('b','mt-legend',null,s.rackTitle));
  if (s.keys) {
    const n = s.keys.length;
    box.append(h('div','mt-choices',{'data-count':n},...s.keys));
  }
  if (s.badges?.length) {
    box.append(h('div','mt-notes'+(!s.stand && s.badges.length>1 ? ' mt-indicators' : ''),null,...s.badges.map(mark =>
      h('span','',{'data-ink':mark.tone},mark.text))));
  }
  return box;
}

export function link(c?: Card | null, other?: Card) {
  return !!c && !!other && c.id !== other.id && (c.series === other.series || c.tags.some(t => isSynergyTag(t) && other.tags.includes(t)));
}

function wells(pos: Position, s: Station, p: PlayerId, see: Inspect) {
  const team = s.team!;
  const links = linksFor(s);
  return slots.map(i => {
    const card = team[i];
    const allowed = s.select?.allowed.includes(i);
    const marked = s.select?.marked?.includes(i);
    const frozen = s.select?.frozen === i;
    const hint = [CAT_WORDS[i], card?.name ?? (frozen ? 'Bloccata' : 'Libera'), ...(card ? upgrades(card) : [])].join(' · ');
    const a = allowed ? () => s.select!.choose(i) : card ? () => see(card,s.name + ' · ' + CAT_WORDS[i]) : null;
    const caption = allowed ? hint : 'Apri fascicolo · ' + hint;
    const el = a ? h('button','mt-hit mt-well', { type:'button', 'aria-label':caption, title:caption,
      'data-slot':allowed ? i : undefined, 'aria-pressed':allowed && s.select?.marked ? String(!!marked) : null }) :
      h('div','mt-hit mt-well',{'aria-hidden':'true'});
    el.dataset.pin = slotId(p,i);
    el.dataset.well = String(i);
    el.dataset.side = String(p);
    if (a) el.addEventListener('click',a);
    if (card && allowed && s.select?.pair) el.dataset.drag = String(i);
    if (marked || pos.round === i) el.classList.add('is-picked');
    if (lifted(pos,p,i)) {
      el.append(h('span','mt-tab is-lifted',null,icon('blades')));
    } else if (card) {
      el.dataset.specimen = card.id;
      const bonus = links.perSlot[i]! + (s.heat?.get(card.id) ?? 0);
      if (s.fallen === i) el.append(h('span','mt-tab is-negative',null,'Fuori'));
      else if (bonus || link(card,pos.panel.focus) && !!s.select || upgrades(card).length)
        el.append(h('span','mt-tab',null,link(card,pos.panel.focus) && !!s.select && icon('link'), upgrades(card).length ? icon('bolt') : null, bonus ? '+'+bonus : ''));
    }
    if (frozen) el.append(h('span','mt-frozen',null,icon('lock')));
    return el;
  });
}

/** All we lay over a piece is an invisible hit area and, if required, its
 * price or caption. The portrait, seal, stat strip and back are all geometry. */
function offer(o: Offer, key: string, see: Inspect, pos: Position) {
  const c = o.card;
  const title = [c?.name ?? 'Carta sigillata', o.label, o.detail, o.premium ? '+' + o.premium : ''].filter(Boolean).join(' · ');
  const action = o.choose ?? (c ? () => see(c) : undefined);
  const el = action ? h('button','mt-hit mt-offer',{
    type:'button', 'aria-label':title, title, 'data-card':o.choose ? o.key : undefined,
    'aria-pressed':o.selected === undefined ? null : String(!!o.selected),
  }) : h('div','mt-hit mt-offer',{'aria-label':title});
  if (action) el.addEventListener('click', action);
  el.dataset.pin = key;
  if (o.selected) el.classList.add('is-picked');
  if (c) el.dataset.specimen = c.id;
  else el.classList.add('is-secret');
  if (pos.turn !== null && pos.sides[pos.turn].select?.drop && !key.startsWith('stand-')) el.dataset.drag = String(o.key ?? '');
  if (o.premium !== undefined) el.append(h('span','mt-value',{'data-sum':o.premium}, o.premium ? '+' + o.premium : 'Nuova'));
  if (o.label) {
    const large = key.startsWith('stand');
    const label = h('span','mt-label'+(large ? ' is-large' : ''),null,o.label);
    if (!large) {
      const wide = pos.hand.length===1 && key.startsWith('hand-');
      label.classList.toggle('is-wide',wide);
      label.style.setProperty('--caption-fit',Math.max(19,(wide ? 365 : 250)/o.label.length)+'px');
    }
    el.append(label);
  }
  if (o.selected && key.startsWith('rack')) el.append(h('span','mt-check',null,icon('check')));
  return el;
}

/** Only hit areas and printing that physically belong on a card or a rack.
 * The permanent HUD owns menus, the keyboard, the name drum and connection status. */
export function prints(pos: Position, see: Inspect, phase: string) {
  const def = CATALOG[pos.mode], prop = displayStyle(pos.device);
  const mobile = h('div','mt-mobile',null,signet(pos.mode),h('div','',null,h('b','',null,def.name),h('small','',null,pos.compact ?? pos.number)));
  const head = h('header','mt-header',null,mobile);
  if (pos.room) {
    // Buttons are pinned to the live score rail. Their ink, score, colour
    // and light are the display behind them, even during a camera move.
    const scores = h('div','mt-rail',{role:'group','aria-label':'Giocatori nella stanza'});
    for (const seat of pos.room) {
      const other = pos.browse?.find(s => s.name === seat.name);
      const who = [seat.name, seat.mine && 'Tu', seat.note, seat.amount, seat.active && 'di turno'].filter(Boolean).join(' · ');
      if (other) {
        const button = h('button','',{type:'button','aria-label':'Mostra la formazione di ' + who,
          title:'Mostra la formazione di ' + seat.name,'aria-pressed':String(!!seat.watching),'data-rival':seat.seat});
        button.addEventListener('click',other.switch);
        scores.append(button);
      } else scores.append(h('span','', { 'aria-label':who,role:'img',title:who }));
    }
    head.append(scores);
  }
  const pane = h('div','mt-surface',{'data-phase':phase, 'data-watch':pos.waiting ? phase : undefined});
  const device = h('button','mt-hit mt-machine',{ type:'button', 'aria-label':'Aziona ' + prop.name, 'data-device':pos.device,
    title: 'Aziona ' + prop.name + ' · Trascina per ruotare' });
  pane.append(device);
  if (pos.seal) {
    const category = CAT_WORDS.findIndex(w => w === pos.seal);
    pane.append(h('b','mt-seal',null,h('span','',null,pos.seal),
      category >= 0 && h('abbr','',{ title:pos.seal },catIcon(category),CAT_SHORT[category])));
  }
  for (const p of players) {
    const s = pos.sides[p];
    if (s.team?.length === 7) pane.append(...wells(pos,s,p,see));
    else if (s.stand || s.hand || s.keys || s.badges) {
      pane.append(rack(s,p));
      if (s.stand) pane.append(offer(s.stand,standId(p),see,pos));
      if (s.hand) pane.append(...s.hand.map((o,i) => offer(o,offerId(i,p),see,pos)));
    }
  }
  pane.append(...pos.hand.map((o,i) => offer(o,offerId(i),see,pos)));
  const body = h('div','mt-table',{'data-side':pos.turn,'data-phase':phase,'data-handover':!!pos.private, 'data-final':pos.win === undefined ? null : String(pos.win)},
    head,pane);
  if (pos.browse) {
    const list = h('select','mt-select',{'aria-label':'Mostra la formazione di'},
      ...pos.browse.map((s,i) => h('option','',{value:i, selected:s.name === pos.sides[1].name},s.name)));
    list.addEventListener('change',() => pos.browse![Number(list.value)]!.switch());
    head.append(h('label','mt-cycle',null,icon('team'),list));
  }
  return body;
}
