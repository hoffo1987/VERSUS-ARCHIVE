import { h } from './dom';
import type { PlayerId } from '../../engine/layout';

/**
 * Glyphs (docs/UI-DESIGN.md §5, §6): inline SVG masks drawn by base.css (`.va-g[data-g=…]`, 0.72em, currentColor
 * or their sign colour), never characters — the latin subsets of the loaded fonts lack the Geometric Shapes and a
 * system fallback would change width and drawing. Each shape has exactly one meaning:
 * - `p1` ■ and `p2` ● — the players, nothing else (■ left of the text, ● right of it, mirrored);
 * - `up` ▲ / `down` ▼ — a margin («vs 88 ▲27»);
 * - `left` ◀ / `right` ▶ / `eq` = — who is ahead / who took the round (towards P1 / towards P2 / tie);
 * - `ok` ✓ / `warn` (triangle with "!") / `bad` ✕ — the network only;
 * - `swap` ⇄ — the two columns a final swap exchanges.
 * The icon is `aria-hidden`; what a screen reader hears goes in an adjacent `.va-sr`.
 */
export type GlyphName = 'p1' | 'p2' | 'up' | 'down' | 'left' | 'right' | 'eq' | 'ok' | 'warn' | 'bad' | 'swap';

/** Default words for screen readers (Italian), when a caller has nothing more specific to say. */
export const GLYPH_SR: Readonly<Record<GlyphName, string>> = {
  p1: 'P1',
  p2: 'P2',
  up: 'più',
  down: 'meno',
  left: 'verso P1',
  right: 'verso P2',
  eq: 'pari',
  ok: 'collegato',
  warn: 'attenzione',
  bad: 'errore',
  swap: 'scambia con',
};

/** The glyph element alone: `<i class="va-g" data-g="…" aria-hidden="true">`. */
export function g(name: GlyphName): HTMLElement;
/** The glyph followed by its screen-reader text: `<i …></i><span class="va-sr">srText</span>`. */
export function g(name: GlyphName, srText: string): DocumentFragment;
export function g(name: GlyphName, srText?: string): HTMLElement | DocumentFragment {
  const icon = h('i', { class: 'va-g', dataset: { g: name }, 'aria-hidden': 'true' });
  if (srText === undefined) return icon;
  const frag = document.createDocumentFragment();
  frag.append(icon, h('span', { class: 'va-sr' }, srText));
  return frag;
}

/** Change the shape of an existing glyph (only on change). */
export function setGlyph(icon: HTMLElement, name: GlyphName): void {
  if (icon.dataset.g !== name) icon.dataset.g = name;
}

/** The seal of a player: ■ for P1, ● for P2. */
export const sideGlyph = (p: PlayerId): GlyphName => (p === 0 ? 'p1' : 'p2');

/** ▲ / ▼ / = for a margin (positive = ahead). */
export const marginGlyph = (n: number): GlyphName => (n > 0 ? 'up' : n < 0 ? 'down' : 'eq');

/** ◀ / ▶ / = for who is ahead or who took a round (`null` = tie). */
export const outcomeGlyph = (winner: PlayerId | null): GlyphName => (winner === null ? 'eq' : winner === 0 ? 'left' : 'right');
