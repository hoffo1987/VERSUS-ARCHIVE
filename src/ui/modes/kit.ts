import { portraitSrc } from '../../data/roster';
import { slots, type Card } from '../../game/modes/match';
import { teamSynergy } from '../../game/rules';
import type { StatLine, Team } from '../../game/types';
import { h, type Child } from '../hud/dom';
import { catIcon, icon, type IconName } from '../hud/glyphs';
import { CAT_SHORT, CAT_WORDS, RARITY_LOOK } from '../hud/vocab';

export const pad = (n: number) => String(n).padStart(2, '0');
export const row = (...children: Child[]) => h('div', 'mx-row', null, ...children);
export const band = (...children: Child[]) => h('div', 'mx-band', null, ...children);
export const over = (text: string) => h('span', 'mx-over', null, text);
export const info = (text: string) => h('p', 'mx-info', null, text);
export const pill = (text: string, cls = '') => h('span', 'mx-pill ' + cls, null, text);
export const title = (text: string, caption?: string) =>
  h('div', 'mx-head', null, h('h2', '', null, text), caption && info(caption));
export const actions = (...children: Child[]) => h('div', 'mx-actions', null, ...children);
export function button(text: string, action: () => void, glyph?: IconName, cls = '', key?: string): HTMLButtonElement {
  const b = h('button', 'mx-btn ' + cls, { type: 'button', 'data-mx': key }, glyph && icon(glyph), h('span', '', null, text));
  b.addEventListener('click', action);
  return b;
}
export function primary(text: string, action: () => void, glyph: IconName = 'play', key?: string) {
  return button(text, action, glyph, 'mx-primary', key);
}

export function tiny(text: string, action: () => void, glyph: IconName, key?: string) {
  const b = button(text, action, glyph, 'mx-tiny', key);
  b.title = text;
  b.setAttribute('aria-label', text);
  return b;
}

export function field(caption: string, value: string, placeholder: string, change: (v: string) => void, max = 16) {
  const input = h('input', 'mx-input', {
    type: 'text', value, placeholder, maxlength: max, 'aria-label': caption, autocomplete: 'off', spellcheck: 'false',
  });
  input.addEventListener('input', () => change(input.value));
  return input;
}

export function art(c: Card, large = false) {
  const img = h('img', 'mx-portrait', { src: portraitSrc(c, large), alt: '', draggable: 'false', decoding: 'async' });
  if (large) img.addEventListener('error', () => { img.src = portraitSrc(c); }, { once: true });
  return img;
}

export function colors(el: HTMLElement, c: Card): void {
  el.style.setProperty('--hero', c.vfx.primaryColor);
  el.style.setProperty('--secondary', c.vfx.secondaryColor);
  el.style.setProperty('--grade', RARITY_LOOK[c.rarity].color);
}

export function face(c: Card) {
  const el = h('span', 'mx-face', null, art(c));
  colors(el, c);
  return el;
}

export function profile(c: Card, extra?: string) {
  const out = h('div', 'mx-profile', null, face(c),
    h('div', '', null, h('b', '', null, c.name), h('small', '', null, c.series)), extra && pill(extra));
  colors(out, c);
  return out;
}

export interface PlateOptions {
  badge?: string;
  rank?: string;
  chosen?: boolean;
  onClick?: () => void;
  index?: number;
  big?: boolean;
  linked?: Team;
  hidden?: string;
  text?: string;
}

export function plate(c: Card | null, o: PlateOptions = {}): HTMLElement {
  const el = o.onClick ? h('button', 'mx-plate', {
    type: 'button', 'data-card': o.index, 'aria-pressed': o.chosen === undefined ? null : String(o.chosen),
  }) : h('div', 'mx-plate');
  if (o.onClick) el.addEventListener('click', o.onClick);
  if (o.chosen) el.classList.add('is-picked');
  if (o.big) el.classList.add('is-large');
  if (c) {
    colors(el, c);
    el.dataset.tier = c.rarity;
    el.append(
      h('span', 'mx-plate__seal', null, h('b', '', null, o.rank ?? RARITY_LOOK[c.rarity].label), h('span', '', null, 'Nº ' + String(c.serial).padStart(3, '0'))),
      h('span', 'mx-plate__art', null, art(c, !!o.big)),
      h('span', 'mx-plate__foot', null, h('b', '', null, c.name), h('small', '', null, o.text ?? c.series)),
    );
  } else {
    el.classList.add('is-sealed');
    el.append(
      h('span', 'mx-plate__seal', null, icon('lock'), 'Sigillo intatto'),
      h('span', 'mx-plate__art', null, h('b', '', null, '?')),
      h('span', 'mx-plate__foot', null, h('b', '', null, o.hidden ?? 'Lastra coperta'), h('small', '', null, o.text ?? 'Unico indizio')),
    );
  }
  if (o.badge) el.append(h('strong', 'mx-plate__badge', null, o.badge));
  if (o.chosen) el.append(h('span', 'mx-plate__check', null, icon('check')));
  return el;
}

export function identity(c: Card, team?: Team) {
  const links = (s: string) => team?.some((m) => m && m.id !== c.id && (m.tags.includes(s) || m.series === s));
  return h('div', 'mx-identity', null,
    h('span', 'mx-fullname', null, c.name),
    ...[c.series, ...c.tags].map((s) => pill(s, links(s) ? 'is-link' : '')));
}

export function hand(cards: Card[], selected: number, choose: (i: number) => void, badge?: (c: Card, i: number) => string) {
  const size = cards.length > 4 ? ' mx-many' : '';
  return h('div', 'mx-hand' + size, { style: '--cards:' + cards.length }, ...cards.map((c, i) =>
    plate(c, { index: i, badge: badge?.(c, i), chosen: selected === i, onClick: () => choose(i) })));
}

export function category(i: number) {
  return h('span', 'mx-cat', null, catIcon(i), h('span', '', null, CAT_WORDS[i]), h('abbr', '', { title: CAT_WORDS[i] }, CAT_SHORT[i]));
}

interface RailOpts {
  onPick?: (i: number) => void;
  allowed?: number[];
  selected?: number;
  heat?: Map<string, number>;
  frozen?: number;
  anchor?: Card;
  compact?: boolean;
  gains?: number[];
  fallen?: number;
}

export function rail(name: string, team: Team, o: RailOpts = {}) {
  const syn = teamSynergy(team, 'standard');
  const label = h('div', 'mx-line', null, h('b', '', null, name),
    h('span', 'mx-links', null, ...syn.links.slice(0, 4).map((l) =>
      h('span', '', { title: l.label + ' · +' + l.bonus }, icon('link'), l.label.toLowerCase(), ' +' + l.bonus))),
    h('span', 'mx-count', null, team.filter(Boolean).length + '/7'));
  const buttons = slots.map((i) => {
    const c = team[i];
    const linked = c && o.anchor && (c.series === o.anchor.series || c.tags.some((t) => o.anchor!.tags.includes(t)));
    const allowed = o.onPick && (!o.allowed || o.allowed.includes(i));
    const selected = o.selected === i;
    const cls = ['mx-cell', c ? 'is-filled' : '', linked ? 'is-link' : '', selected ? 'is-picked' : '', o.fallen === i ? 'is-fallen' : ''].join(' ');
    const entry = allowed ? h('button', cls, { type: 'button', 'data-slot': i, 'aria-pressed': String(selected) }) : h('div', cls);
    const frozen = o.frozen === i;
    const tip = CAT_WORDS[i] + ' · ' + (c?.name ?? (frozen ? 'Bloccata' : 'Libera'));
    entry.title = tip;
    entry.setAttribute('aria-label', tip);
    if (allowed) entry.addEventListener('click', () => o.onPick!(i));
    const bonus = c ? (o.heat?.get(c.id) ?? 0) : 0;
    entry.append(category(i));
    if (c) {
      colors(entry, c);
      entry.append(art(c), h('b', '', null, c.short ?? c.name));
      const extra = o.gains?.[i] ?? (syn.perSlot[i]! + bonus);
      if (extra) entry.append(h('span', 'mx-cell__bonus', null, '+' + extra));
      if (o.fallen === i) entry.append(h('span', 'mx-cell__out', null, 'Svaporata'));
    } else entry.append(h('span', 'mx-cell__empty', null, frozen ? icon('lock') : (allowed ? '+' : '–')));
    return entry;
  });
  return h('div', 'mx-rail' + (o.compact ? ' is-small' : ''), null, label, h('div', 'mx-slots', null, ...buttons));
}

export function lineItems(line: StatLine) {
  const show = (x: number, caption: string) => x !== 0 && h('span', '', null, (x > 0 ? '+' : '') + x + ' ' + caption);
  return h('span', 'mx-math', null, h('span', '', null, line.base + ' base'), show(line.synergy, 'legami'),
    show(line.captain, 'CAP'), show(line.modifier, 'regola'));
}
