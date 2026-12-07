import { formFactor, onFormFactor } from '../../engine/formFactor';
import { h, show } from './dom';

/**
 * «Ruota il telefono» (docs/UI-DESIGN.md «Telefono»): a small badge, never a wall. A phone outline turns 90° to
 * landscape next to one Italian line; the whole badge is one button (tap = dismiss for the rest of the session).
 * - On the title (phone portrait only): inside the title column, between the brand and the menu.
 * - At match start, once per session: in the free bottom band, until the first reveal (or 6 s, or a tap).
 * - Never shown on any other form factor (the CSS hides it too unless `data-form="phone-portrait"`).
 * prefers-reduced-motion: the icon is static (the phone already in landscape, with the turning arrow).
 */
const DISMISSED = 'va.rotate.dismissed';
const MATCH_SHOWN = 'va.rotate.match';
/** The match-start badge leaves by itself after this long. */
const MATCH_HOLD_MS = 6000;

const store = {
  get(key: string): boolean {
    try {
      return sessionStorage.getItem(key) === '1';
    } catch {
      return false;
    }
  },
  set(key: string): void {
    try {
      sessionStorage.setItem(key, '1');
    } catch {
      /* private mode: the flag lives for this page only */
    }
  },
};

const SVG_NS = 'http://www.w3.org/2000/svg';

function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string>): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

/** The icon: a 1 px phone outline (brass earpiece) that turns, and a quarter-turn arrow. */
function icon(): SVGSVGElement {
  const root = svg('svg', { class: 'va-rotate__icon', viewBox: '0 0 40 40', 'aria-hidden': 'true', focusable: 'false' });
  const phone = svg('g', { class: 'va-rotate__phone' });
  phone.append(
    svg('rect', { x: '13.5', y: '6.5', width: '13', height: '24', rx: '2', class: 'va-rotate__body' }),
    svg('line', { x1: '18', y1: '9.5', x2: '22', y2: '9.5', class: 'va-rotate__ear' }),
    svg('line', { x1: '18.5', y1: '27.5', x2: '21.5', y2: '27.5', class: 'va-rotate__btn' }),
  );
  const arrow = svg('g', { class: 'va-rotate__arrow' });
  arrow.append(
    svg('path', { d: 'M30.5 12.5a12 12 0 0 1 3 9', class: 'va-rotate__arc' }),
    svg('path', { d: 'M31 20.2l2.6 2.4 2.2-2.8', class: 'va-rotate__arc' }),
  );
  root.append(phone, arrow);
  return root;
}

export class RotateHint {
  /** `.va-rotate`, a button (the whole badge dismisses). */
  readonly el: HTMLButtonElement;
  private readonly hud: HTMLElement;
  private where: 'title' | 'match' | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private dismissed = store.get(DISMISSED);

  constructor(hud: HTMLElement, opts: { click?: () => void } = {}) {
    this.hud = hud;
    this.el = h(
      'button',
      {
        type: 'button',
        class: 'va-rotate va-panel va-plate-bg va-fade va-hidden',
        'aria-label': 'Ruota il telefono per giocare in orizzontale. Tocca per chiudere.',
      },
      icon(),
      h(
        'span',
        { class: 'va-rotate__text', 'aria-hidden': 'true' },
        h('span', { class: 'va-rotate__main' }, 'Ruota il telefono'),
        ' ',
        h('span', { class: 'va-rotate__sub' }, 'per giocare in orizzontale'),
      ),
      h('span', { class: 'va-rotate__ok', 'aria-hidden': 'true' }, 'OK'),
    );
    show(this.el, false, true);
    this.el.addEventListener('click', () => {
      opts.click?.();
      this.dismiss();
    });
    onFormFactor(() => this.sync());
  }

  /** The title is on screen: the badge sits in its column (`host` = `.va-title`, before `before`). */
  onTitle(host: HTMLElement, before: Node | null): void {
    this.clearTimer();
    if (this.el.parentNode !== host || this.el.nextSibling !== before) host.insertBefore(this.el, before);
    this.where = 'title';
    this.el.dataset.place = 'title';
    this.sync();
  }

  /** A match starts: once per session, in the bottom band until the first reveal. */
  onMatchStart(): void {
    this.clearTimer();
    if (this.dismissed || store.get(MATCH_SHOWN) || formFactor() !== 'phone-portrait') {
      this.off();
      return;
    }
    store.set(MATCH_SHOWN);
    if (this.el.parentNode !== this.hud) this.hud.appendChild(this.el);
    this.where = 'match';
    this.el.dataset.place = 'match';
    this.sync();
    this.timer = setTimeout(() => this.off(), MATCH_HOLD_MS);
  }

  /** The title left / the first reveal took the bottom band: the badge goes (not a dismissal). */
  off(): void {
    this.clearTimer();
    this.where = null;
    this.sync();
  }

  private dismiss(): void {
    this.dismissed = true;
    store.set(DISMISSED);
    this.off();
  }

  private sync(): void {
    show(this.el, this.where !== null && !this.dismissed && formFactor() === 'phone-portrait');
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
