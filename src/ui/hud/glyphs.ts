import type { PlayerId } from '../../engine/layout';
import type { ModifierId } from '../../game/types';

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg(viewBox: string, cls: string, draw: (root: SVGSVGElement) => void): SVGSVGElement {
  const el = document.createElementNS(SVG_NS, 'svg');
  el.setAttribute('viewBox', viewBox);
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('focusable', 'false');
  if (cls) el.setAttribute('class', cls);
  draw(el);
  return el;
}

function shape<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  return n;
}

/**
 * One icon set for the whole HUD: 24 × 24, 2 px round strokes in `currentColor` (a few solid shapes where a
 * silhouette reads better). Category icons replace the three-letter codes; action icons replace key names.
 */
interface IconDef {
  /** stroked paths */
  s?: string[];
  /** filled paths */
  f?: string[];
  /** stroked circles [cx, cy, r] */
  c?: [number, number, number][];
  /** filled circles [cx, cy, r] */
  fc?: [number, number, number][];
}

const ICONS = {
  /* ── the 7 categories ── */
  fist: {
    s: [
      'M7.5 11V8a1.6 1.6 0 0 1 3.2 0v3',
      'M10.7 10.6V6.9a1.6 1.6 0 0 1 3.2 0v3.9',
      'M13.9 10.8V7.6a1.6 1.6 0 0 1 3.2 0v3.6',
      'M17.1 10.4a1.6 1.6 0 0 1 3.2 0v3.1c0 4-2.9 7-6.8 7h-2.3c-3.3 0-5.8-2.6-5.8-5.8v-2.3c0-1 .8-1.9 1.9-1.9h2.4a1.9 1.9 0 0 1 0 3.8H8.8',
    ],
  },
  bolt: { f: ['M13.6 2.2 4.4 13.6h6.1l-1.2 8.2 9.3-11.6h-6.2l1.2-8Z'] },
  eye: {
    s: ['M2.2 12s3.6-6.6 9.8-6.6S21.8 12 21.8 12s-3.6 6.6-9.8 6.6S2.2 12 2.2 12Z'],
    c: [[12, 12, 3.2]],
    fc: [[12, 12, 1.1]],
  },
  shield: { s: ['M12 2.6 19.6 5.4V11c0 5-3.3 8.7-7.6 10.4C7.7 19.7 4.4 16 4.4 11V5.4L12 2.6Z', 'M12 7v10'] },
  knight: {
    s: ['M6 21h12', 'M8.2 21v-1.2c0-2.3 1.2-3.8 3.1-5.2l-3.3-1.5a1.5 1.5 0 0 1-.6-2.1l2.9-4.6-.6-3 2.7 1.6c3.6.8 5.8 4.3 5.8 8.6V21'],
    fc: [[12.6, 8.9, 1]],
  },
  blades: {
    s: ['M3.5 3.5 14 14', 'M12 16.2l4.2-4.2', 'M14 14l5.6 5.6', 'M20.5 3.5 10 14', 'M7.8 12l4.2 4.2', 'M10 14l-5.6 5.6'],
  },
  crown: { s: ['M3 7.5l4.6 4.2L12 4.6l4.4 7.1L21 7.5l-1.8 9.8H4.8L3 7.5Z', 'M5 20.4h14'] },

  /* ── actions & chrome ── */
  reroll: { s: ['M19.6 12a7.6 7.6 0 1 1-2.2-5.4', 'M19.6 3.6v5.2h-5.2'] },
  swap: { s: ['M4 8h15', 'M15.5 4.5 19 8l-3.5 3.5', 'M20 16H5', 'M8.5 12.5 5 16l3.5 3.5'] },
  team: {
    s: ['M3 20c0-3.4 2.7-6 6-6s6 2.6 6 6', 'M15.4 14.2c3 .3 5.6 2.7 5.6 5.8'],
    c: [
      [9, 8, 3.4],
      [16.6, 8.6, 2.6],
    ],
  },
  menu: { s: ['M4 6.5h16', 'M4 12h16', 'M4 17.5h16'] },
  vault: {
    c: [[12, 12, 9.7]],
    s: ['M12 2.5V5M12 19v2.5M3.8 7.25l2.1 1.21M18.1 15.54l2.1 1.21M3.8 16.75l2.1-1.21M18.1 8.46l2.1-1.21', 'M11.4 8.7l-2.5 6.6M15.1 8.7l-2.5 6.6'],
  },
  settings: {
    s: ['M10.4 2h3.2l.6 2.2 1.8.7 2-1.1 2.2 2.2-1.1 2 .7 1.8 2.2.6v3.2l-2.2.6-.7 1.8 1.1 2-2.2 2.2-2-1.1-1.8.7-.6 2.2h-3.2l-.6-2.2-1.8-.7-2 1.1L3.8 18l1.1-2-.7-1.8-2.2-.6v-3.2l2.2-.6.7-1.8-1.1-2L6 3.8l2 1.1 1.8-.7Z'],
    c: [[12, 12, 3.5]],
  },
  display: { s: ['M4 4h16a1.5 1.5 0 0 1 1.5 1.5V15a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 15V5.5A1.5 1.5 0 0 1 4 4Z', 'M12 17v3M8 20h8'] },
  soundOn: { f: ['M3.5 9h4.2l5.3-4.3v14.6L7.7 15H3.5Z'], s: ['M16.2 8.6a4.8 4.8 0 0 1 0 6.8', 'M18.8 6a8.4 8.4 0 0 1 0 12'] },
  soundOff: { f: ['M3.5 9h4.2l5.3-4.3v14.6L7.7 15H3.5Z'], s: ['M16.5 9.2l5 5.6', 'M21.5 9.2l-5 5.6'] },
  musicOn: { s: ['M9 18V6.2l11-2v11.8', 'M9 10.5l11-2'], c: [[6.5, 18, 2.5], [17.5, 16, 2.5]] },
  musicOff: { s: ['M9 18V6.2l11-2v6.8', 'M15.5 14.5l5.5 5.5', 'M21 14.5l-5.5 5.5'], c: [[6.5, 18, 2.5]] },
  help: { s: ['M9.1 9a3 3 0 1 1 4.4 2.6c-.9.5-1.5 1.3-1.5 2.3v.5'], c: [[12, 12, 9.6]], fc: [[12, 17.4, 1.15]] },
  close: { s: ['M6 6l12 12', 'M18 6 6 18'] },
  back: { s: ['M19.5 12H5', 'M11 5.5 4.5 12l6.5 6.5'] },
  chevron: { s: ['M9 5l7 7-7 7'] },
  play: { f: ['M8 4.8v14.4L19.6 12Z'] },
  check: { s: ['M4.8 12.6l4.6 4.6 9.8-10'] },
  copy: { s: ['M9 9h10.5v10.5H9Z', 'M15 9V4.5H4.5V15H9'] },
  search: { s: ['M20.5 20.5l-5.2-5.2'], c: [[10.2, 10.2, 6.6]] },
  lock: { s: ['M5 10h14v11H5Z', 'M8 10V7a4 4 0 0 1 8 0v3', 'M12 14v3'] },
  /** a slab with an orbit around it: «inspect» (turn the slab in your hands), never the search lens */
  orbit: { s: ['M9 3.5h6v11H9Z', 'M4.3 12.4C2.8 13.1 2 14 2 14.9c0 2.3 4.5 4.1 10 4.1 2.3 0 4.4-.3 6.1-.8', 'M16.3 16.2l2.1 2-2.5 1.7'] },
  /** a grid of four: every character */
  grid: { s: ['M4.5 4.5h6v6h-6Z', 'M13.5 4.5h6v6h-6Z', 'M4.5 13.5h6v6h-6Z', 'M13.5 13.5h6v6h-6Z'] },
  star: { f: ['M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8Z'] },
  pause: { s: ['M9 5v14', 'M15 5v14'] },
  expand: { s: ['M4 9V4h5', 'M15 4h5v5', 'M20 15v5h-5', 'M9 20H4v-5'] },
  collapse: { s: ['M9 4v5H4', 'M20 9h-5V4', 'M15 20v-5h5', 'M4 15h5v5'] },
  ultra: { s: ['M12 2.8l2.3 6.9 6.9 2.3-6.9 2.3L12 21.2l-2.3-6.9L2.8 12l6.9-2.3Z'], fc: [[19, 5, 1.2]] },

  /* ── title / how to play ── */
  duo: {
    s: ['M2.5 20c0-3.4 2.7-6 6-6s6 2.6 6 6', 'M9.5 20c0-3.4 2.7-6 6-6s6 2.6 6 6'],
    c: [
      [8.5, 8, 3.3],
      [15.5, 8, 3.3],
    ],
  },
  chip: {
    s: ['M6.5 6.5h11v11h-11Z', 'M9 3v3.5', 'M15 3v3.5', 'M9 17.5V21', 'M15 17.5V21', 'M3 9h3.5', 'M3 15h3.5', 'M17.5 9H21', 'M17.5 15H21'],
    fc: [[12, 12, 2.2]],
  },
  globe: {
    s: ['M3 12h18', 'M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z'],
    c: [[12, 12, 9]],
  },
  archive: { s: ['M3 4.5h18v4.6H3Z', 'M4.8 9.1V19a1.4 1.4 0 0 0 1.4 1.4h11.6a1.4 1.4 0 0 0 1.4-1.4V9.1', 'M9.8 13.2h4.4'] },
  cards: { s: ['M8 3.5h11v15H8Z', 'M5 6.5v13.2a1.3 1.3 0 0 0 1.3 1.3H16'] },
  place: { s: ['M12 3v10', 'M7.8 9 12 13.2 16.2 9', 'M4 15v3.6A1.4 1.4 0 0 0 5.4 20h13.2a1.4 1.4 0 0 0 1.4-1.4V15'] },
  trophy: {
    s: ['M7.5 3.5h9v5.6a4.5 4.5 0 0 1-9 0Z', 'M16.5 5.5h3a3.2 3.2 0 0 1-3.4 4.3', 'M7.5 5.5h-3a3.2 3.2 0 0 0 3.4 4.3', 'M12 13.6V17', 'M8 20.5h8', 'M9.5 17h5'],
  },
  link: {
    s: ['M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1'],
  },
  flame: { s: ['M12 2.8c1 3.6 5.2 5.6 5.2 10.4a5.2 5.2 0 0 1-10.4 0c0-2.5 1.3-3.8 2.5-5.2.3 1.7 1.1 2.7 2.2 3.1C11.6 8.7 11 5.7 12 2.8Z'] },
  dot: { fc: [[12, 12, 4]] },
} satisfies Record<string, IconDef>;

export type IconName = keyof typeof ICONS;

/** An icon from the HUD set (`va-ico` sizes it to 1em by default). */
export function icon(name: IconName, cls = 'va-ico'): SVGSVGElement {
  const def: IconDef = ICONS[name];
  return svg('0 0 24 24', cls, (root) => {
    for (const d of def.f ?? []) root.appendChild(shape('path', { d, fill: 'currentColor' }));
    for (const [cx, cy, r] of def.fc ?? []) root.appendChild(shape('circle', { cx, cy, r, fill: 'currentColor' }));
    const stroke = { fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' };
    for (const d of def.s ?? []) root.appendChild(shape('path', { d, ...stroke }));
    for (const [cx, cy, r] of def.c ?? []) root.appendChild(shape('circle', { cx, cy, r, ...stroke }));
  });
}

/** The same icon drawn on a canvas, `size` px square with its top-left corner at (x, y). */
export function drawIcon(g: CanvasRenderingContext2D, name: IconName, x: number, y: number, size: number, color: string, weight = 2): void {
  const def: IconDef = ICONS[name];
  g.save();
  g.translate(x, y);
  g.scale(size / 24, size / 24);
  g.fillStyle = color;
  g.strokeStyle = color;
  g.lineWidth = weight;
  g.lineCap = 'round';
  g.lineJoin = 'round';
  for (const d of def.f ?? []) g.fill(new Path2D(d));
  for (const d of def.s ?? []) g.stroke(new Path2D(d));
  for (const [cx, cy, r] of def.fc ?? []) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
  }
  for (const [cx, cy, r] of def.c ?? []) {
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
}

const inkMasks = new Map<IconName, string>();
/**
 * The same icon as a bitmap mask filled with the current colour, for prints that live on a surface in perspective:
 * Chrome's rasteriser now and then draws a joined SVG stroke as a hairline inside such a layer.
 */
export function inkIcon(name: IconName, cls = 'va-ico'): HTMLElement {
  let url = inkMasks.get(name);
  if (!url) {
    const c = document.createElement('canvas');
    c.width = c.height = 192;
    // This small mask is read back immediately by toDataURL, including the first time a duel chip appears.
    const g = c.getContext('2d', { willReadFrequently: true });
    if (g) drawIcon(g, name, 4, 4, 184, '#000', 2.25);
    url = `url(${c.toDataURL()})`;
    inkMasks.set(name, url);
  }
  const el = document.createElement('i');
  el.className = `${cls} va-inkico`;
  el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('mask-image', url);
  el.style.setProperty('-webkit-mask-image', url);
  return el;
}

/** Category icons in slot order: Potenza, Velocità, Abilità, Resistenza, Intelligenza, Maestria, Capitano. */
export const CAT_ICONS: readonly IconName[] = ['fist', 'bolt', 'eye', 'shield', 'knight', 'blades', 'crown'];

export function catIcon(i: number, cls = 'va-ico'): SVGSVGElement {
  return icon(CAT_ICONS[i] ?? 'dot', cls);
}

const MOD_ICONS: Record<ModifierId, IconName> = {
  standard: 'dot',
  overdrive: 'flame',
  'cult-chaos': 'star',
  'double-synergy': 'link',
};

export function modIcon(id: ModifierId, cls = 'va-ico'): SVGSVGElement {
  return icon(MOD_ICONS[id], cls);
}

/** Player shape independent of colour: P1 = square, P2 = disc. */
export function playerGlyph(p: PlayerId, cls = 'va-ico va-ico--player'): SVGSVGElement {
  return svg('0 0 12 12', cls, (root) => {
    if (p === 0) root.appendChild(shape('rect', { x: 2, y: 2, width: 8, height: 8, rx: 1.5, fill: 'currentColor' }));
    else root.appendChild(shape('circle', { cx: 6, cy: 6, r: 4.3, fill: 'currentColor' }));
  });
}

/** ▲ win / ▼ lose / = tie marker. */
export function deltaTri(kind: 'up' | 'down' | 'eq', cls = 'va-ico va-ico--tri'): SVGSVGElement {
  return svg('0 0 10 10', cls, (root) => {
    if (kind === 'up') root.appendChild(shape('path', { d: 'M5 1.6L9.2 8H.8Z', fill: 'currentColor' }));
    else if (kind === 'down') root.appendChild(shape('path', { d: 'M5 8.4L9.2 2H.8Z', fill: 'currentColor' }));
    else {
      root.appendChild(shape('rect', { x: 1.2, y: 2.6, width: 7.6, height: 1.6, rx: 0.8, fill: 'currentColor' }));
      root.appendChild(shape('rect', { x: 1.2, y: 5.8, width: 7.6, height: 1.6, rx: 0.8, fill: 'currentColor' }));
    }
  });
}
