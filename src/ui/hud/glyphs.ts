import type { PlayerId } from '../../engine/layout';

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
 * Unmistakable player shape glyph independent of colour:
 * P1 = solid architectural square ■ · P2 = solid disc ●.
 */
export function playerGlyph(p: PlayerId, cls = 'va-glyph va-glyph--player'): SVGSVGElement {
  return svg('0 0 12 12', cls, (root) => {
    if (p === 0) root.appendChild(shape('rect', { x: 2, y: 2, width: 8, height: 8, rx: 1, fill: 'currentColor' }));
    else root.appendChild(shape('circle', { cx: 6, cy: 6, r: 4.3, fill: 'currentColor' }));
  });
}

export function dirArrow(dir: 'left' | 'right', cls = 'va-glyph'): SVGSVGElement {
  return svg('0 0 12 12', cls, (root) => {
    root.appendChild(
      shape('path', {
        d: dir === 'left' ? 'M8.5 2L3.5 6L8.5 10Z' : 'M3.5 2L8.5 6L3.5 10Z',
        fill: 'currentColor',
      }),
    );
  });
}

export function deltaTri(kind: 'up' | 'down' | 'eq', cls = 'va-glyph'): SVGSVGElement {
  return svg('0 0 10 10', cls, (root) => {
    if (kind === 'up') root.appendChild(shape('path', { d: 'M5 1.8L9 7.8H1Z', fill: 'currentColor' }));
    else if (kind === 'down') root.appendChild(shape('path', { d: 'M5 8.2L9 2.2H1Z', fill: 'currentColor' }));
    else root.appendChild(shape('rect', { x: 1.5, y: 4.1, width: 7, height: 1.8, fill: 'currentColor' }));
  });
}

export function swapIcon(cls = 'va-glyph'): SVGSVGElement {
  return svg('0 0 16 16', cls, (root) => {
    root.appendChild(
      shape('path', {
        d: 'M3 5.2H12.5M12.5 5.2L9.8 2.5M12.5 5.2L9.8 7.9M13 10.8H3.5M3.5 10.8L6.2 8.1M3.5 10.8L6.2 13.5',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.5,
        'stroke-linecap': 'square',
      }),
    );
  });
}

export function rerollIcon(cls = 'va-glyph'): SVGSVGElement {
  return svg('0 0 16 16', cls, (root) => {
    root.appendChild(
      shape('path', {
        d: 'M12.5 6.2A4.8 4.8 0 1 0 13 9.5M12.8 2.8V6.4H9.2',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.5,
        'stroke-linecap': 'square',
      }),
    );
  });
}

export function soundIcon(muted: boolean, cls = 'va-glyph'): SVGSVGElement {
  return svg('0 0 16 16', cls, (root) => {
    root.appendChild(shape('path', { d: 'M2.2 6.2H5.2L8.8 3.2V12.8L5.2 9.8H2.2Z', fill: 'currentColor' }));
    if (muted) {
      root.appendChild(
        shape('path', {
          d: 'M11 5.4L14.4 10.6M14.4 5.4L11 10.6',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': 1.5,
          'stroke-linecap': 'square',
        }),
      );
    } else {
      root.appendChild(
        shape('path', {
          d: 'M11 5.6A3.4 3.4 0 0 1 11 10.4M12.9 3.9A5.8 5.8 0 0 1 12.9 12.1',
          fill: 'none',
          stroke: 'currentColor',
          'stroke-width': 1.4,
          'stroke-linecap': 'square',
        }),
      );
    }
  });
}

export function menuIcon(cls = 'va-glyph'): SVGSVGElement {
  return svg('0 0 16 16', cls, (root) => {
    root.appendChild(shape('rect', { x: 2.5, y: 3.5, width: 11, height: 1.5, fill: 'currentColor' }));
    root.appendChild(shape('rect', { x: 2.5, y: 7.25, width: 11, height: 1.5, fill: 'currentColor' }));
    root.appendChild(shape('rect', { x: 2.5, y: 11, width: 11, height: 1.5, fill: 'currentColor' }));
  });
}

export function teamIcon(cls = 'va-glyph'): SVGSVGElement {
  return svg('0 0 16 16', cls, (root) => {
    root.appendChild(shape('rect', { x: 2, y: 2.5, width: 5, height: 11, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 }));
    root.appendChild(shape('rect', { x: 9, y: 2.5, width: 5, height: 11, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.4 }));
  });
}
