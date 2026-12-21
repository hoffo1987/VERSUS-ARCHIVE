import type { Format } from '../../net/tableProtocol';
import { isCalm } from '../hud/motion';

const ease = 'cubic-bezier(.16,1,.3,1)';
const settle = 'cubic-bezier(.24,.76,.25,1.08)';

function animate(node: Element | null, frames: Keyframe[], duration: number, delay = 0, easing = ease) {
  return node?.animate(frames, { duration, easing, delay, fill: 'backwards' });
}

function fan(body: HTMLElement, selector: string, start: Keyframe, ms: number, gap = 36, delay = 0) {
  body.querySelectorAll(selector).forEach((el, i) => animate(el, [start, {}], ms, delay + Math.min(i, 8) * gap));
}

export type Screen = 'index' | 'setup' | 'waiting' | 'join' | 'final' | 'private' | 'play';

/** Menu transitions only. The table owns the trajectories of all cards. */
export class Motion {
  private before?: { format: Format; screen: Screen; section: string };

  clear() { this.before = undefined; }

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

  stage(body: HTMLElement, screen: Screen, format: Format, section: string) {
    if (isCalm()) { this.before = undefined; return; }
    const last = this.before;
    this.before = { format, screen, section };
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
      }
    }
  }
}
