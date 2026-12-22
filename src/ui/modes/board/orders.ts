import { CAT_ICONS } from '../../hud/glyphs';
import { CAT_WORDS } from '../../hud/vocab';
import { order, type Desk, type Order } from '../../hud/Desk';
import { CATALOG } from '../catalog';
import type { Position } from './position';

/** Resolve decisions into the console's seven plungers, end key(s) and glass dossier.
 * The only input here is the public position for this seat, including at a handover. */
export function orders(pos: Position, book: () => void, sound: () => void, hover: (n: number | null) => void): Desk {
  const panel = pos.panel;
  const seat = pos.turn ?? 0;
  const rail = pos.sides[seat];
  const selection = rail.select;
  const keys: Desk['keys'] = Array(7).fill(undefined);
  const extra: Order[] = [];
  let actions = [...panel.controls];
  let categories = !!rail.team;
  if (selection) {
    for (const i of selection.allowed) {
      keys[i] = { ...order(CAT_WORDS[i]!, () => selection.choose(i), CAT_ICONS[i]!, 'slot-' + i), category: i };
    }
  } else if (panel.keys) {
    categories = panel.keys.some(k => k.category !== undefined);
    panel.keys.forEach((key, i) => { keys[key.category ?? i] = key; });
  } else if (!pos.waiting && !pos.private) {
    const hand = (rail.hand ?? pos.hand).filter(o => o.choose);
    // Private hands and two-card offers have a physical selector as well as a draggable slab.
    if (hand.length && pos.round === undefined && !actions.some(k => k.id === 'opened')) {
      categories = false;
      const start = Math.floor((7 - hand.length) / 2);
      hand.forEach((item, i) => {
        keys[i + start] = { ...order(item.card?.short ?? item.card?.name ?? 'Coperta', item.choose!, 'cards', 'card-' + i),
          selected: item.selected, shortcut: String(i + 1), note: 'Carta ' + (i + 1) };
      });
    }
  }

  // End keys retain the same positions and shortcuts as the classic draft and final switch.
  if (actions.length > 2) {
    const pair = actions.filter(o => ['swap','pass','fight','tag-prev','tag-next','again','index'].includes(o.id));
    if (pair.length === 2) {
      extra.push(...actions.filter(o => !pair.includes(o)));
      actions = pair;
    }
  }
  if (!actions.length) actions.push(order('Registro', book, 'archive', 'book'));
  if (!categories && !panel.keys && !keys.some(Boolean)) {
    const hints = pos.private ? [] : [...pos.sides.flatMap(s => s.stand ? [s.stand] : []), ...pos.hand];
    // Vote and bluff keys sit under the cards to which they belong. Dark caps mark sealed choices.
    if (actions.length === 2 && !pos.waiting && !pos.private && !pos.result && pos.win === undefined) {
      actions.forEach((a, i) => {
        const card = hints[i]?.card;
        keys[i ? 5 : 1] = { ...a, shortcut: a.id.startsWith('vote-') ? (i ? 'B' : 'A') : String(i+1), note: card?.short ?? card?.name };
      });
      actions = [order('Registro', book, 'archive', 'book')];
    }
  }
  const bet = actions.find(a => a.id === 'bid');
  const reroll = actions.find(a => a.id === 'reroll');
  if (reroll && rail.rerolls) reroll.note = '×' + rail.rerolls;
  if (bet) bet.primary = true;
  return {
    seat, title: panel.heading, caption: panel.kicker ?? pos.actor, instruction: panel.instruction,
    accent: CATALOG[pos.mode].accent, focus: panel.focus, fields: panel.fields ?? [],
    keys, actions, extra, waiting: !!pos.waiting, categories, sound,
    swap: selection?.marked?.filter(i => i >= 0),
    frozen: selection?.frozen, sealed: pos.private, highlighted: pos.round,
    premium: pos.hand.find(o => o.card && o.card === panel.focus)?.premium,
    hover: selection && rail.team ? hover : undefined,
  };
}
