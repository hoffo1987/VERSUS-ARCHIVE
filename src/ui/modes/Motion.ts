import { isCalm } from '../hud/motion';

const ease = 'cubic-bezier(.16,1,.3,1)';
const settle = 'cubic-bezier(.24,.76,.25,1.08)';

function animate(node: Element | null, frames: Keyframe[], duration: number, delay = 0, easing = ease) {
  return node?.animate(frames, { duration, easing, delay, fill: 'backwards' });
}

function fan(body: HTMLElement, selector: string, start: Keyframe, ms: number, gap = 36, delay = 0) {
  body.querySelectorAll(selector).forEach((el, i) => animate(el, [start, {}], ms, delay + Math.min(i, 8) * gap));
}

export function animateDiagram(body: HTMLElement) {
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
