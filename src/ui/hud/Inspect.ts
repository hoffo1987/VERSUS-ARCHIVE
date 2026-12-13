import { RARITY, type Rarity } from '../../config/rarity';
import { h, setText, show } from './dom';
import { FIT, fitText } from './fit';

export interface InspectInfo {
  name: string;
  series: string;
  rarity: Rarity;
  serial?: number;
  /** roster short form: printed only if the full name cannot fit */
  short?: string;
}

export type InspectAction = 'close' | 'flip' | 'reset';

/**
 * Inspect overlay (`.va-inspect`): while a slab is held up to the camera every other panel of the HUD steps aside
 * (`data-inspect` on the HUD root) and this slim frame takes over: the plate's name, the control legend and the
 * flip / reset / close buttons. The canvas keeps all the pointer input (drag, wheel, pinch).
 */
export class InspectOverlay {
  readonly el: HTMLDivElement;
  /** set by the director: what the three buttons do */
  onAction: (a: InspectAction) => void = () => {};

  private readonly nameEl: HTMLElement;
  private readonly seriesEl: HTMLElement;
  private readonly sealEl: HTMLElement;
  private readonly serialEl: HTMLElement;

  constructor(private readonly hudRoot: HTMLElement) {
    this.serialEl = h('span', 'va-inspect__serial');
    this.nameEl = h('h2', 'va-inspect__name');
    this.seriesEl = h('span', 'va-inspect__series');
    this.sealEl = h('span', 'va-inspect__seal');
    const head = h(
      'header',
      'va-inspect__head',
      null,
      h('div', 'va-inspect__id', null, this.serialEl, this.sealEl),
      this.nameEl,
      this.seriesEl,
    );

    const btn = (label: string, key: string, action: InspectAction, title: string): HTMLButtonElement => {
      const b = h('button', 'va-inspect__btn', { type: 'button', title }, h('span', '', { text: label }), h('kbd', '', { text: key }));
      b.addEventListener('click', () => {
        b.blur();
        this.onAction(action);
      });
      return b;
    };
    // the gesture words are printed caps, not <kbd> (the HUD shows <kbd> to keyboard players only); a finger gets
    // the touch gestures, a mouse or a keyboard the desk ones
    const item = (only: 'touch' | 'desk', gesture: string, what: string): HTMLLIElement =>
      h('li', '', { 'data-legend': only }, h('span', 'va-inspect__key', { text: gesture }), what);
    const legend = h(
      'ul',
      'va-inspect__legend',
      { 'aria-label': 'Comandi' },
      item('desk', 'Trascina', 'ruota'),
      item('desk', 'Rotella', 'zoom'),
      item('desk', 'Maiusc + trascina', 'sposta'),
      item('touch', 'Trascina', 'ruota'),
      item('touch', 'Pizzica', 'zoom'),
      item('touch', 'Due dita', 'sposta'),
    );
    const bar = h(
      'footer',
      'va-inspect__bar',
      null,
      legend,
      h(
        'div',
        'va-inspect__actions',
        null,
        btn('Gira', 'F', 'flip', 'Gira la lastra sul retro (F)'),
        btn('Reimposta', 'R', 'reset', 'Torna alla vista frontale (R, doppio clic)'),
        btn('Chiudi', 'ESC', 'close', 'Rimetti la lastra sul tavolo (Esc)'),
      ),
    );

    this.el = h('div', 'va-inspect va-hidden', { role: 'group', 'aria-label': 'Ispezione lastra', 'aria-hidden': 'true' }, head, bar);
    this.el.inert = true;
    hudRoot.appendChild(this.el);
  }

  open(info: InspectInfo): void {
    const r = RARITY[info.rarity];
    setText(this.seriesEl, info.series);
    setText(this.sealEl, `${r.label} · ${r.grade}`);
    setText(this.serialEl, info.serial !== undefined ? `№ ${String(info.serial).padStart(4, '0')}` : 'ARCHIVIO');
    this.el.dataset.rarity = info.rarity;
    this.hudRoot.dataset.inspect = '1';
    show(this.el, true);
    fitText(this.nameEl, info.name, { ...FIT.display, short: info.short });
  }

  close(): void {
    delete this.hudRoot.dataset.inspect;
    show(this.el, false);
  }

  get isOpen(): boolean {
    return this.hudRoot.dataset.inspect === '1';
  }
}
