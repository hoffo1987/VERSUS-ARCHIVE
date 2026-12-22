import type { OnlineSession } from '../../net/OnlineSession';
import type { Peers, RoomMeta } from '../../net/protocol';
import { h, setText } from './dom';
import { isCalm } from './motion';

/** Keep the same seat numbers, team colours and presence lamps in the lobby and in play. */
export function roomSeats(box: HTMLElement, meta: RoomMeta, peers: Peers, me: number): void {
  const count = meta.names.length;
  while (box.children.length > count) box.lastElementChild!.remove();
  meta.names.forEach((name, i) => {
    const row = box.children[i] as HTMLElement | undefined ?? h('div', 'va-lobby__chair', { 'data-chair': i });
    const lit = !!peers[i];
    const side = meta.table?.format === 'pairs' ? i % 2 : null;
    const label = name || 'Libero';
    const note = !name ? '' : me === i ? 'Tu' : !lit ? 'Offline' : '';
    const key = JSON.stringify([label,note,side,lit]);
    if (row.dataset.label === key) return;
    row.dataset.label = key;
    row.dataset.lit = String(lit);
    row.toggleAttribute('data-mine',me === i);
    row.title = [label, note, side === null ? '' : side === 0 ? 'Squadra rossa' : 'Squadra blu'].filter(Boolean).join(' · ');
    row.replaceChildren(h('b', 'va-num', { 'data-side': side }, i + 1), h('span', '', { text: label }));
    if (note) row.append(h('small','',{text:note}));
    if (!row.parentElement) box.append(row);
    if (lit && !isCalm()) row.animate([{ opacity: .3, translate: '0 -4px' }, {}], { duration: 300 });
  });
}

/** Only subscribe while the pause sheet is open. Never retain a previous room's names. */
export function pauseSeats(before: HTMLElement, net: OnlineSession): () => void {
  const count = h('span');
  const box = h('div','va-lobby__chairs');
  const group = h('section','va-card__party',{'aria-label':'Giocatori nella stanza',role:'status'},
    h('div','va-card__attendance',null,h('b','va-num',{text:'Stanza ' + net.room}),count),box);
  const update = () => {
    const meta = net.meta;
    if (!meta || net.seat === null) return;
    const peers = net.peers.map((online,i) => online && !net.left[i] && (i !== net.seat || net.status === 'online'));
    setText(count, peers.filter(Boolean).length + '/' + meta.names.length + ' presenti');
    roomSeats(box,meta,peers,net.seat);
  };
  update();
  before.before(group);
  const off = net.on('change', update);
  return () => { off(); group.remove(); };
}
