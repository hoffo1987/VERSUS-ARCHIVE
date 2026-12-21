import { LABEL, type NameDrum } from '../../engine/NameDrum';
import { h, setText } from '../hud/dom';
import { fitText } from '../hud/fit';
import { isCalm } from '../hud/motion';
import type { ConsoleState } from '../hud/Scheda';
import { Pin, Spring } from './kit';

const PX: [number, number] = [980, 285];

/** The player-facing print is pinned to the back of the maker's plate.
 * The label stands up during presentation and folds down for placement. */
export class Caption {
  readonly el: HTMLElement;
  private readonly pin: Pin;
  private readonly name = h('div', 'vc__name');
  private readonly rarity = h('span', 'vc__rarity');
  private readonly series = h('span', 'vc__series');
  private readonly no = h('span', 'vc__no va-num');
  private readonly line = h('div', 'vc__line');
  private readonly rise = new Spring(0, 1.65, 1);
  private readonly swing = new Spring(1, 1.5, 0.62);
  private readonly fold = new Spring(0, 1.8, 1);
  private compact = false;
  private want = 0;
  private lit = false;
  private shown = '';

  constructor(private readonly drum: NameDrum, private readonly root: HTMLElement) {
    this.el = h('div', 'va-print vc', { 'aria-hidden': 'true' }, h('div', 'vc__top', null, this.rarity, this.series, this.no), this.name, this.line);
    this.pin = new Pin(this.el, drum.label, LABEL.w, LABEL.h, PX[0], PX[1], 'xy', 0.0006);
  }

  apply(s: ConsoleState): void {
    const compact = s.mode === 'place' || s.mode === 'watch' || s.mode === 'sending';
    const r = compact ? s.character : s.reveal;
    this.want = r && s.shown ? 1 : 0;
    if (!r) {
      this.shown = '';
      return;
    }
    if (r.id === this.shown && compact === this.compact) return;
    this.compact = compact;
    this.el.classList.toggle('is-compact', compact);
    this.shown = r.id;
    this.el.style.setProperty('--rc', r.color);
    this.drum.color(r.color);
    setText(this.rarity, r.rarity);
    setText(this.series, r.series);
    if (s.reveal) {
      setText(this.no, `Nº ${s.reveal.no}`);
      setText(this.line, s.reveal.line);
    }
    fitText(this.name, r.name, { lines: 1, min: compact ? 0.62 : 0.5, minPx: 30, short: r.short });
  }

  step(dt: number, on: boolean): void {
    const want = on ? this.want : 0;
    const calm = isCalm();
    if (calm) {
      this.rise.set(want);
      this.fold.set(this.compact ? 1 : 0);
    }
    const k = this.rise.step(want, dt);
    // it starts leaning back, and swings upright a moment behind the lift
    if (want === 0 && k < 0.02) this.swing.set(1);
    else this.swing.step(want && k > 0.25 ? 0 : want ? 1 : 0.6, dt);
    const fold = this.fold.step(this.compact ? 1 : 0, dt);
    this.drum.set(k, fold, calm ? 0 : this.swing.x);
    const lit = want === 1 && k > 0.9;
    if (lit !== this.lit) {
      this.lit = lit;
      if (lit) this.root.dataset.caption = '1';
      else delete this.root.dataset.caption;
    }
  }

  place(on: boolean, ox: number, oy: number): void {
    if (!on || this.rise.x <= 0.001) return;
    this.drum.label.updateWorldMatrix(true, false);
    this.pin.place(ox, oy);
  }
}
