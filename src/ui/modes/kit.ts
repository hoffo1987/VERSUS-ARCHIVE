import { STAT_KEYS } from '../../config/categories';
import { getCharacter, portraitSrc } from '../../data/roster';
import { slots, type Card } from '../../game/modes/match';
import { teamSynergy } from '../../game/rules';
import type { StatLine, Team } from '../../game/types';
import { h, type Child } from '../hud/dom';
import { catIcon, icon, type IconName } from '../hud/glyphs';
import { CAT_SHORT, CAT_WORDS, RARITY_LOOK } from '../hud/vocab';
import type { Format } from '../../net/tableProtocol';
import { CATALOG } from './catalog';

export const pad = (n: number) => String(n).padStart(2, '0');
export const credits = (n: number) => n + (n === 1 ? ' credito' : ' crediti');
export const row = (...children: Child[]) => h('div', 'mx-row', null, ...children);
export const band = (...children: Child[]) => h('div', 'mx-band', null, ...children);
export const over = (text: string) => h('span', 'mx-over', null, text);
export const info = (text: string) => h('p', 'mx-info', null, text);
export const pill = (text: string, cls = '') => h('span', 'mx-pill ' + cls, null, text);
export const title = (text: string, caption?: string) =>
  h('div', 'mx-head', null, h('h2', '', null, text), caption && info(caption));
export const actions = (...children: Child[]) => h('div', 'mx-actions', null, ...children);
export function exhibit(name: string, interaction?: string) {
  const label = 'Ruota la miniatura di ' + name;
  return h('button', 'mx-exhibit', {
    type: 'button', 'aria-label': label,
    title: interaction ? interaction + ' · Trascina per ruotare' : label,
  }, h('span', 'mx-orbit', { 'aria-hidden': 'true' }, icon('orbit'), '360°',
    interaction && h('span', 'mx-interaction', null, interaction)));
}

/** Some tables can borrow a rule from another one. The object at the centre of
 * the choice belongs to the rule, while the header keeps the host colours. */
export function piece(f: Format, lamps?: number) {
  const view = exhibit(CATALOG[f].name);
  view.dataset.piece = f;
  if (lamps !== undefined) view.dataset.lamps = String(lamps);
  return view;
}

export function between(f: Format, text: string, lamps?: number) {
  return h('div', 'mx-between', null, piece(f, lamps), h('span', 'mx-vs', null, text));
}

export function feature(f: Format, content: HTMLElement[], lamps?: number) {
  return h('div', 'mx-feature', null, piece(f, lamps), h('div', 'mx-script', null, ...content));
}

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
  const img = h('img', 'mx-portrait', { src: portraitSrc(c, large), alt: '', draggable: 'false', decoding: large ? 'async' : 'auto' });
  if (large) img.addEventListener('error', () => { img.src = portraitSrc(c); }, { once: true });
  return img;
}

// Ballots and hands already have the thumbnail. Keep that print in place during
// the reveal, even if the larger cutout needs another network round trip.
function printArt(c: Card, large = false) {
  const thumb = art(c);
  if (!large) return thumb;
  thumb.decoding = 'sync';
  queueMicrotask(() => {
    if (!thumb.isConnected) return;
    const full = art(c, true);
    void full.decode().then(() => {
      if (thumb.isConnected) thumb.replaceWith(full);
    }).catch(() => { /* Keep the original print. */ });
  });
  return thumb;
}

export function colors(el: HTMLElement, c: Card): void {
  el.style.setProperty('--hero', c.vfx.primaryColor);
  el.style.setProperty('--secondary', c.vfx.secondaryColor);
  el.style.setProperty('--grade', RARITY_LOOK[c.rarity].color);
}

export function face(c: Card) {
  const el = h('span', 'mx-face', { 'data-portrait': c.id }, art(c));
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
    el.dataset.specimen = c.id;
    el.append(
      h('span', 'mx-plate__seal', null, h('b', '', null, o.rank ?? RARITY_LOOK[c.rarity].label), h('span', '', null, 'Nº ' + String(c.serial).padStart(3, '0'))),
      h('span', 'mx-plate__art', null, printArt(c, o.big)),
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
  el.append(h('i','mx-coating',{'aria-hidden':'true'},h('i','mx-glint')));
  if (o.badge) el.append(h('strong', 'mx-plate__badge', null, o.badge));
  if (o.chosen) el.append(h('span', 'mx-plate__check', null, icon('check')));
  return el;
}

export function identity(c: Card, team?: Team) {
  const links = (s: string) => team?.some((m) => m && m.id !== c.id && (m.tags.includes(s) || m.series === s));
  return h('div', 'mx-identity', null,
    h('span', 'mx-fullname', null, c.name),
    ...[c.series, ...c.tags].map((s) => pill(s, links(s) ? 'is-link' : '')),
    ...upgrades(c).map((text) => pill(text, 'is-gold')));
}

/** Separate permanent training and extra tags from the underlying, still sealed votes. */
export function upgrades(c: Card): string[] {
  const raw = getCharacter(c.id);
  if (!raw || raw === c) return [];
  return [
    ...STAT_KEYS.flatMap((k,i) => c.stats[k] > raw.stats[k] ? [CAT_WORDS[i] + ' +' + (c.stats[k]-raw.stats[k])] : []),
    ...c.tags.filter((t) => !raw.tags.includes(t)).map((t) => '+' + t),
  ];
}

export function hand(cards: Card[], selected: number, choose: (i: number) => void, badge?: (c: Card, i: number) => string) {
  const size = cards.length > 4 ? ' mx-many' : '';
  return h('div', 'mx-hand' + size, { style: '--cards:' + cards.length }, ...cards.map((c, i) =>
    plate(c, { index: i, badge: badge?.(c, i), chosen: selected === i, onClick: () => choose(i) })));
}

export function category(i: number) {
  return h('span', 'mx-cat', null, catIcon(i), h('span', '', null, CAT_WORDS[i]), h('abbr', '', { title: CAT_WORDS[i] }, CAT_SHORT[i]));
}

export type Inspect = (card: Card, placement: string) => void;
interface RailOpts {
  onPick?: (i: number) => void;
  allowed?: number[];
  selected?: number;
  heat?: Map<string, number>;
  frozen?: number;
  anchor?: Card;
  compact?: boolean;
  inspect?: Inspect;
  prices?: ReadonlyMap<string, number>;
  fallen?: number;
}

export function rail(name: string, team: Team, o: RailOpts = {}) {
  const live = o.fallen !== undefined && o.fallen >= 0 ? team.map((c,i) => i === o.fallen ? null : c) : team;
  const syn = teamSynergy(live, 'standard');
  const prices = o.prices;
  const cost = prices ? team.reduce((sum,c) => sum + (c ? prices.get(c.id) ?? 0 : 0), 0) : 0;
  const label = h('div', 'mx-line', null, h('b', '', null, name),
    h('span', 'mx-links', null, ...(o.inspect ? [] : syn.links.slice(0, 4)).map((l) =>
      h('span', '', { title: l.label + ' · +' + l.bonus }, icon('link'), l.label.toLowerCase(), ' +' + l.bonus))),
    cost > 0 && h('span', 'mx-expense', null, credits(cost)),
    syn.aura > 0 && h('span', 'mx-aura', { title: 'Bonus del capitano per le altre sei categorie' }, icon('crown'), '+' + syn.aura),
    h('span', 'mx-count', null, live.filter(Boolean).length + '/7'));
  const buttons = slots.map((i) => {
    const c = team[i];
    const linked = c && o.anchor && (c.series === o.anchor.series || c.tags.some((t) => o.anchor!.tags.includes(t)));
    const allowed = o.onPick && (!o.allowed || o.allowed.includes(i));
    const selected = o.selected === i;
    const cls = ['mx-cell', c ? 'is-filled' : '', linked ? 'is-link' : '', selected ? 'is-picked' : '', o.fallen === i ? 'is-fallen' : ''].join(' ');
    const browse = c && o.inspect && !allowed;
    const entry = allowed ? h('button', cls, { type: 'button', 'data-slot': i, 'aria-pressed': String(selected) }) :
      browse ? h('button', cls, { type: 'button', 'data-review': i, 'aria-haspopup': 'dialog' }) : h('div', cls);
    const frozen = o.frozen === i;
    const training = c ? upgrades(c) : [];
    const tip = [CAT_WORDS[i], c?.name ?? (frozen ? 'Bloccata' : 'Libera'), ...training].join(' · ');
    entry.title = browse ? 'Apri fascicolo · ' + tip : tip;
    entry.setAttribute('aria-label', entry.title);
    if (allowed) entry.addEventListener('click', () => o.onPick!(i));
    const bonus = c ? (o.heat?.get(c.id) ?? 0) : 0;
    entry.append(category(i));
    if (c) {
      colors(entry, c);
      entry.dataset.specimen = c.id;
      entry.append(art(c), h('b', '', null, c.short ?? c.name));
      const price = prices?.get(c.id);
      const extra = syn.perSlot[i]! + bonus;
      if (price) entry.append(h('span', 'mx-cell__bonus mx-cost', null, price));
      else if (extra) entry.append(h('span', 'mx-cell__bonus', null, '+' + extra));
      if (browse) {
        const amount = price ? ' · ' + credits(price) : '';
        const placement = name + ' · ' + CAT_WORDS[i] + amount;
        entry.addEventListener('click', () => o.inspect!(c, placement));
      }
      if (training.length) entry.append(h('span', 'mx-cell__trained', null, icon('bolt')));
      if (o.fallen === i) entry.append(h('span', 'mx-cell__out', null, 'Svaporata'));
    } else entry.append(h('span', 'mx-cell__empty', {'aria-hidden':'true'},
      h('i', 'mx-well-dial', null, frozen ? icon('lock') : (allowed ? i+1 : '–'))));
    return entry;
  });
  const links = o.inspect && syn.links.length ? h('div', 'mx-record-links', null,
    ...syn.links.map(l => h('span','',null,icon('link'), l.label, ' +' + l.bonus))) : null;
  const rack = h('div', 'mx-slots', null, ...buttons);
  if (o.inspect) {
    rack.setAttribute('role', 'group');
    rack.setAttribute('aria-label', name + ' · Usa le frecce per scorrere i fascicoli');
    rove(rack, '[data-review]');
  }
  return h('div', 'mx-rail' + (o.compact ? ' is-small' : ''), null, label, rack, links);
}

/** A team is one stop in the Tab order, even in a 42-card league. The remembered
 * card also follows a pointer selection, so the two input methods can be mixed. */
export function rove(group: HTMLElement, selector: string, activate = false) {
  const buttons = [...group.querySelectorAll<HTMLButtonElement>(selector)];
  if (buttons.length < 2) return;
  for (const [i, button] of buttons.entries()) {
    button.tabIndex = i === 0 ? 0 : -1;
    button.addEventListener('focus', () => {
      for (const b of buttons) b.tabIndex = b === button ? 0 : -1;
    });
    button.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const n = buttons.length;
      const next = e.key === 'Home' ? 0 : e.key === 'End' ? n-1 :
        e.key === 'ArrowLeft' ? (i+n-1)%n : e.key === 'ArrowRight' ? (i+1)%n : -1;
      if (next < 0) return;
      e.preventDefault();
      const target = buttons[next]!;
      target.focus();
      if (activate && target !== button) target.click();
    });
  }
}

export function lineItems(line: StatLine) {
  const show = (x: number, caption: string) => x !== 0 && h('span', '', null, (x > 0 ? '+' : '') + x + ' ' + caption);
  return h('span', 'mx-math', null, h('span', '', null, line.base + ' base'), show(line.synergy, 'legami'),
    show(line.captain, 'CAP'), show(line.modifier, 'regola'));
}
