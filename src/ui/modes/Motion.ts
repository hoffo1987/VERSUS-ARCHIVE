import type { Format } from '../../net/tableProtocol';
import { isCalm } from '../hud/motion';
import { h } from '../hud/dom';

const ease = 'cubic-bezier(.16,1,.3,1)';
const settle = 'cubic-bezier(.24,.76,.25,1.08)';
const glide = 'cubic-bezier(.36,.03,.13,.98)';

function animate(node: Element | null, frames: Keyframe[], duration: number, delay = 0, easing = ease) {
  return node?.animate(frames, { duration, easing, delay, fill: 'backwards' });
}

function fan(body: HTMLElement, selector: string, start: Keyframe, ms: number, gap = 36, delay = 0) {
  body.querySelectorAll(selector).forEach((el, i) => animate(el, [start, {}], ms, delay + Math.min(i, 8) * gap));
}

interface Position {
  rect: DOMRect;
  slot: boolean;
  badge: string;
}

export type Screen = 'index' | 'setup' | 'waiting' | 'join' | 'final' | 'private' | 'play';

interface Moment {
  format: Format;
  screen: Screen;
  phase: string;
  section: string;
  chosen: string;
  turn: string;
  cost: string;
  points: string[];
}

/** No outgoing page is retained. The next screen can only animate a portrait that's
 * visible there too. In particular a private hand never flies over the pass screen. */
export class Motion {
  private before?: Moment;
  private pictures = new Map<string, Position>();
  private flights = new Set<HTMLElement>();
  private hover: HTMLElement | null = null;

  constructor(private readonly root: HTMLElement, signal: AbortSignal) {
    const clear = () => {
      if (!this.hover) return;
      this.hover.classList.remove('has-light');
      this.hover = null;
    };
    root.addEventListener('pointermove', e => {
      if (e.pointerType !== 'mouse' || isCalm()) return;
      const plate = (e.target as Element).closest<HTMLElement>('.mx-plate');
      if (plate !== this.hover) clear();
      if (!plate) return;
      this.hover = plate;
      const r = plate.getBoundingClientRect();
      const x = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width));
      const y = Math.max(0, Math.min(1, (e.clientY - r.top) / r.height));
      plate.style.setProperty('--beam-x', (x * 100).toFixed(1) + '%');
      plate.style.setProperty('--beam-y', (y * 100).toFixed(1) + '%');
      plate.style.setProperty('--tilt-x', ((.5 - y) * 10).toFixed(2) + 'deg');
      plate.style.setProperty('--tilt-y', ((x - .5) * 13).toFixed(2) + 'deg');
      plate.classList.add('has-light');
    }, { passive: true, signal });
    root.addEventListener('pointerout', e => {
      if (this.hover && (!(e.relatedTarget instanceof Node) || !this.hover.contains(e.relatedTarget))) clear();
    }, { signal });
    signal.addEventListener('abort', () => { clear(); this.clear(); }, { once: true });
  }

  clear() {
    this.flights.forEach(el => el.remove());
    this.flights.clear();
    this.pictures.clear();
    this.hover?.classList.remove('has-light');
    this.hover = null;
  }

  take(page: HTMLElement, screen: Screen) {
    this.clear();
    if (screen !== 'play' || this.before?.screen !== 'play' || isCalm() || page.hidden) return;
    for (const node of page.querySelectorAll<HTMLElement>('.mx-decision [data-specimen]')) {
      const rect = node.getBoundingClientRect();
      if (!rect.width || rect.bottom < 0 || rect.top > innerHeight) continue;
      this.pictures.set(node.dataset.specimen!, {
        rect, slot: node.classList.contains('mx-cell'),
        badge: node.querySelector('.mx-plate__badge')?.textContent ?? ''
      });
    }
  }

  diagram(body: HTMLElement) {
    if (isCalm()) return;
    const example = body.querySelector<HTMLElement>('.mx-diagram');
    if (!example?.offsetWidth) return;
    const demo = example.dataset.demo;
    fan(example, '.mx-sockets i, .mx-atlas span', { opacity: .2, transform: 'scale(.64)' }, 326, 46, 135);
    fan(example, '.mx-etch:not(.is-card) b',
      { opacity: .16, transform: 'perspective(310px) translateY(-12px) rotateX(76deg)' }, 389, 82, 147);
    for (const card of example.querySelectorAll('.is-card b')) {
      const direction = demo === 'gift' ? -1 : card.parentElement?.matches(':first-child') ? 1 : -1;
      animate(card, [
        { opacity: .14, transform: 'perspective(340px) translateX(' + direction * 92 + '%) rotateY(89deg)' },
        { opacity: 1, transform: 'perspective(340px) translateY(-19%) rotateY(28deg)', offset: .59 },
        {}
      ], 628, 115, settle);
    }
    if (demo === 'comeback') animate(example.querySelector('.mx-model > svg'),
      [{ rotate: '-245deg', opacity: 0 }, {}], 580, 188);
  }

  stage(body: HTMLElement, screen: Screen, format: Format, section: string, turn: string) {
    if (isCalm()) { this.before = undefined; return; }
    const last = this.before;
    const phase = body.querySelector<HTMLElement>('.mx-decision')?.dataset.phase ?? '';
    const chosen = body.querySelector<HTMLElement>('.mx-plate.is-picked')?.dataset.specimen ?? '';
    const price = body.querySelector('.mx-price b');
    const scores = [...body.querySelectorAll('.mx-score strong')];
    this.before = { format, screen, section, phase, turn, chosen, cost: price?.textContent ?? '', points: scores.map(s => s.textContent ?? '') };
    const entering = last?.screen !== screen;
    if (screen === 'index') {
      if (entering) {
        fan(body, '.mx-lobby-head > *, .mx-tabs > button', { opacity: 0, translate: '0 -10px' }, 410, 27);
      }
      if (entering || section !== last?.section) {
        fan(body, '.mx-index-entry, .mx-index-note', { opacity: .24, transform: 'perspective(680px) translateX(-8px) rotateY(-7deg)' }, 395, 40);
      } else if (last?.format !== format) {
        animate(body.querySelector('.mx-index-entry.is-picked'), [{ transform: 'translateX(-7px)' }, { transform: 'translateX(1.5px)', offset: .6 }, {}], 260);
      }
      if (entering || last?.format !== format) {
        fan(body, '.mx-cover-text > *', { opacity: 0, translate: '-13px 6px' }, 460, 42, 30);
      }
    } else if (entering) {
      if (screen === 'setup') {
        this.diagram(body);
        fan(body, '.mx-options', { opacity: 0, transform: 'perspective(1300px) translateY(18px) rotateX(-4deg)' }, 410, 65);
        fan(body, '.mx-setup > .mx-actions', { opacity: 0, translate: '0 10px' }, 355, 0, 124);
      } else if (screen === 'join' || screen === 'waiting') {
        fan(body, '.mx-room > *', { opacity: 0, translate: '0 10px' }, 315, 24);
      } else if (screen === 'private') {
        fan(body, '.mx-private > *', { opacity: .12, translate: '0 -8px' }, 340, 45);
      } else if (screen === 'final') {
        fan(body, '.mx-end-title, .mx-place, .mx-prize-plaque .mx-actions', { opacity: 0, translate: '0 10px' }, 391, 45);
        fan(body, '.mx-end-title .va-ico', { transform: 'rotate(-19deg) scale(1.38)', opacity: 0 }, 448, 0, 116);
        fan(body, '.mx-book', { opacity: 0, translate: '0 14px' }, 470, 0, 200);
      }
    }

    if (screen !== 'play') return;
    if (entering || turn !== last?.turn) {
      fan(body, '.mx-turn > b', { opacity: .15, translate: '0 -5px' }, 256);
      fan(body, '.mx-ticker', { opacity: 0, translate: '0 6px' }, 325, 0, 55);
    }
    if (entering || phase !== last?.phase) {
      fan(body, '.mx-decision .mx-head, .mx-boss, .mx-quote, .mx-clue, .mx-prize > *', { opacity: .16, translate: '0 7px' }, 315, 26);
      fan(body, '.mx-cell__empty', { opacity: .2, transform: 'scale(.75)' }, 312, 28);
      fan(body, '.mx-expedition .is-here', { opacity: .2, transform: 'scale(1.34)' }, 336);
      fan(body, '.mx-vs', { opacity: .05, transform: 'scale(1.32) rotate(-17deg)' }, 312, 0, 104);
    }
    scores.forEach((s, i) => {
      if (s.textContent !== last?.points[i]) animate(s, [{ opacity: .15, transform: 'perspective(140px) rotateX(-75deg)' }, {}], 276, 0, settle);
    });
    if (price && price.textContent !== last?.cost) animate(price, [{ opacity: .2, translate: '0 -12px' }, {}], 260, 0, settle);

    let count = 0;
    for (const el of body.querySelectorAll<HTMLElement>('.mx-decision .mx-plate')) {
      if (el.classList.contains('is-sealed') && last?.turn === turn && phase === last.phase && !entering) continue;
      const old = this.pictures.get(el.dataset.specimen ?? '');
      if (!old) {
        // Only the printing and glint move. The hit rectangle is immediately stable.
        const tilt = format === 'gift' ? -26 : (count % 2 === 0 ? -1 : 1) * 12;
        animate(el, [{ opacity: .18, filter: 'brightness(.52)' }, {}], 325, count * 31);
        animate(el.querySelector('.mx-plate__art'), [
          { opacity: .3, transform: 'perspective(600px) rotateY(' + tilt + 'deg) translateY(-13%) scale(.91)' },
          { opacity: 1, transform: 'perspective(600px) rotateY(0deg) translateY(0) scale(1)' }
        ], 427, count * 31, settle);
        animate(el.querySelector('.mx-glint'), [{ translate: '-150% 0' }, { translate: '155% 0' }], 708, 65 + count * 32, glide);
        count++;
      }
      const badge = el.querySelector('.mx-plate__badge');
      if (badge && badge.textContent !== old?.badge) animate(badge, [{ opacity: .1, scale: '1.22' }, {}], 310, 78, settle);
      if (el.classList.contains('is-picked') && last?.chosen !== chosen) {
        animate(el.querySelector('.mx-plate__check'), [{ scale: '.38', opacity: 0 }, {}], 271, 0, settle);
      }
    }
    for (const node of body.querySelectorAll<HTMLElement>('.mx-decision .mx-cell[data-specimen]')) {
      const old = this.pictures.get(node.dataset.specimen!);
      if (!old) continue;
      const rect = node.getBoundingClientRect();
      if (old.slot && Math.abs(rect.left - old.rect.left) < 10 && Math.abs(rect.top - old.rect.top) < 10) continue;
      const to = node.querySelector<HTMLImageElement>('img');
      if (to && rect.top < innerHeight && rect.bottom > 0) this.fly(old.rect, to, node);
    }
    this.pictures.clear();
  }

  private fly(from: DOMRect, img: HTMLImageElement, slot: HTMLElement) {
    const r = img.getBoundingClientRect();
    if (!r.width || !r.height || r.y < 0 || r.y + r.height > innerHeight) return;
    const dx = from.x + from.width / 2 - r.x - r.width / 2, dy = from.y + from.height / 2 - r.y - r.height / 2;
    const scale = Math.min(1.8, Math.max(1, from.width / r.width));
    const flyer = h('span', 'mx-flight', { 'aria-hidden': 'true' }, img.cloneNode(false) as HTMLImageElement);
    Object.assign(flyer.style, {
      left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
      background: slot.style.getPropertyValue('--hero')
    });
    this.root.append(flyer);
    this.flights.add(flyer);
    animate(img, [{ opacity: 0 }, { opacity: 0, offset: .7 }, {}], 385);
    const flight = animate(flyer, [
      { translate: dx + 'px ' + dy + 'px', scale: String(scale), rotate: '-6deg' },
      { translate: dx * .52 + 'px ' + (dy * .54 - 24) + 'px', scale: '1.19', rotate: '4deg', offset: .46 },
      { translate: '0px 0px', scale: '1', rotate: '0deg', opacity: 1, offset: .84 },
      { opacity: 0 }
    ], 410, 0, glide)!;
    const clear = () => { flyer.remove(); this.flights.delete(flyer); };
    flight.onfinish = flight.oncancel = clear;
    animate(slot, [{ filter: 'brightness(1.54)' }, {}], 257, 270);
  }
}
