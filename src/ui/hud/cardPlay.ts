import { isCalm } from './motion';

/** Degrees the card under the pointer leans, degrees its neighbours give way, and how many cards away they stop. */
const LEAN = 15;
const YIELD = 10;
const REACH = 1.9;
/** Milliseconds of a deal: one card's flight, and the wave that crosses the whole drawer. */
const FLIGHT = 460;
const WAVE = 240;
/** How much of its own height a figure steps over the top of its card. */
const HEAD = 0.28;
/** How far from the held card (px) the pointer may be on the cloth without letting go of it. */
const SLACK = 12;

interface Place {
  x: number;
  y: number;
  /** How it is turned at this very moment, if it is in the air. */
  pose?: string;
}

/**
 * The archive's flat cards behave like cards on a cloth: the one under the pointer lifts and leans, with the light
 * running over its glass; the ones around it give way; every new list is dealt again, and who was already on the
 * table slides to the new place.
 */
export class CardPlay {
  private held: HTMLElement | null = null;
  private readonly size = { w: 1, h: 1 };
  /** The held card and the ones near it, with their places: read once, when it is taken. */
  private near: { card: HTMLElement; x: number; y: number }[] = [];
  private readonly bent = new Set<HTMLElement>();
  private readonly flights = new Map<HTMLElement, Animation>();
  private readonly at: Place = { x: 0, y: 0 };
  private frame = 0;

  constructor(
    private readonly grid: HTMLElement,
    private readonly cards: () => readonly HTMLElement[],
  ) {
    grid.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || isCalm()) return;
      if (!(e.target instanceof HTMLButtonElement) || !e.target.dataset.id) {
        this.stray(e);
        return;
      }
      if (e.target !== this.held) this.hold(e.target);
      this.at.x = e.offsetX;
      this.at.y = e.offsetY;
      this.frame ||= requestAnimationFrame(() => this.lean());
    });
    const release = (): void => this.release();
    grid.addEventListener('pointerleave', release);
    grid.addEventListener('pointercancel', release);
    // the list runs away under a still pointer: nobody is under it any more
    grid.addEventListener('scroll', release, { passive: true });
  }

  /** Where the cards in view are now. To be asked before the list changes. */
  read(): Map<HTMLElement, Place> {
    const seen = new Map<HTMLElement, Place>();
    if (isCalm()) return seen;
    const top = this.grid.offsetTop + this.grid.scrollTop;
    const height = this.grid.clientHeight;
    for (const card of this.cards()) {
      const y = card.offsetTop - top;
      if (y > height) break;
      if (y + card.offsetHeight <= 0) continue;
      seen.set(card, { x: card.offsetLeft, y, pose: this.flights.has(card) ? getComputedStyle(card).transform : undefined });
    }
    return seen;
  }

  /**
   * Deal the cards in view after `wait` ms: those of `before` slide to their new place, the others turn over out of the
   * deck.
   */
  deal(before?: ReadonlyMap<HTMLElement, Place>, wait = 0): void {
    this.release();
    for (const flight of this.flights.values()) flight.cancel();
    this.flights.clear();
    const { clientWidth: width, clientHeight: height, scrollTop } = this.grid;
    if (!height || isCalm()) return;
    const top = this.grid.offsetTop + scrollTop;
    const right = this.grid.offsetLeft + width;
    const far = Math.hypot(width, height);
    const turns: [HTMLElement, Keyframe[], number][] = [];
    for (const card of this.cards()) {
      const x = card.offsetLeft;
      const y = card.offsetTop - top;
      if (y > height) break;
      if (y + card.offsetHeight < 0) continue;
      // the deck lies past the upper right corner: the nearest cards are dealt first
      const toDeck = right - x;
      const delay = (Math.hypot(toDeck, y) / far) * WAVE;
      const from = before?.get(card);
      const flat = { transform: 'perspective(640px) translate3d(0, 0, 0) rotateZ(0deg) rotateY(0deg)' };
      if (!from) {
        turns.push([card, [
          { transform: `perspective(640px) translate3d(${toDeck * 0.34}px, ${-60 - y * 0.24}px, 110px) rotateZ(16deg) rotateY(-94deg)` },
          flat,
        ], delay]);
        continue;
      }
      const dx = from.x - x;
      const dy = from.y - y;
      if (from.pose) {
        // caught in the air by another list: it goes on from there
        turns.push([card, [{ transform: `translate(${dx}px, ${dy}px) ${from.pose}` }, flat], 0]);
        continue;
      }
      if (!dx && !dy) continue;
      turns.push([card, [
        { transform: `perspective(640px) translate3d(${dx}px, ${dy}px, 0) rotateY(0deg)` },
        { transform: `perspective(640px) translate3d(${dx * 0.42}px, ${dy * 0.42}px, 90px) rotateY(${dx < 0 ? 24 : -24}deg)`, offset: 0.42 },
        { transform: 'perspective(640px) translate3d(0, 0, 0) rotateY(0deg)' },
      ], delay * 0.4]);
    }
    for (const [card, keyframes, delay] of turns) {
      const flight = card.animate(keyframes, { duration: FLIGHT, delay: wait + delay, fill: 'backwards', easing: 'cubic-bezier(0.22, 0.9, 0.28, 1.08)' });
      this.flights.set(card, flight);
      flight.onfinish = () => {
        if (this.flights.get(card) === flight) this.flights.delete(card);
      };
    }
  }

  release(): void {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.drop();
    this.near = [];
    for (const card of this.bent) card.classList.remove('is-bent');
    this.bent.clear();
  }

  /** The held card goes back down; its figure needs a moment to get back into the frame. */
  private drop(): void {
    const card = this.held;
    if (!card) return;
    this.held = null;
    card.classList.replace('is-held', 'was-held');
    window.setTimeout(() => card.classList.remove('was-held'), 240);
  }

  /** The pointer is on the cloth, between the cards or past the last of them. */
  private stray(e: PointerEvent): void {
    if (!this.held) return;
    const { left, right, top, bottom } = this.held.getBoundingClientRect();
    if (e.clientX < left - SLACK || e.clientX > right + SLACK || e.clientY < top - SLACK || e.clientY > bottom + SLACK) this.release();
  }

  private hold(card: HTMLElement): void {
    const cards = this.cards();
    const index = cards.indexOf(card);
    let columns = 1;
    while (columns < cards.length && cards[columns]!.offsetTop === cards[0]!.offsetTop) columns++;
    this.size.w = card.offsetWidth;
    this.size.h = card.offsetHeight;
    const around = columns * 2 + 2;
    const near = [];
    for (let i = Math.max(0, index - around); i <= Math.min(cards.length - 1, index + around); i++) {
      const c = cards[i]!;
      near.push({ card: c, x: c.offsetLeft, y: c.offsetTop });
    }
    const low = card.offsetTop - this.grid.offsetTop - this.grid.scrollTop < HEAD * this.size.h;
    // from here on it only writes
    this.drop();
    this.held = card;
    this.near = near;
    const now = new Set(near.map((n) => n.card));
    for (const c of this.bent) {
      if (c !== card && now.has(c)) continue;
      this.bent.delete(c);
      c.classList.remove('is-bent');
    }
    // it may still be on its way to its place
    this.flights.get(card)?.finish();
    card.classList.toggle('is-low', low);
    card.classList.add('is-held');
  }

  private lean(): void {
    this.frame = 0;
    const { held, at, size: { w, h } } = this;
    if (!held?.isConnected) return this.release();
    const x = Math.min(1, Math.max(0, at.x / w));
    const y = Math.min(1, Math.max(0, at.y / h));
    let px = 0;
    let py = 0;
    for (const n of this.near) if (n.card === held) [px, py] = [n.x + at.x, n.y + at.y];
    const { style } = held;
    style.setProperty('--rx', `${((0.5 - y) * 2 * LEAN).toFixed(2)}deg`);
    style.setProperty('--ry', `${((x - 0.5) * 2 * LEAN).toFixed(2)}deg`);
    style.setProperty('--lx', `${(x * 100).toFixed(1)}%`);
    style.setProperty('--ly', `${(y * 100).toFixed(1)}%`);
    // the cloth sinks under the pointer: whoever is near leans in
    for (const n of this.near) {
      const { card } = n;
      if (card === held) continue;
      const dx = (n.x + w / 2 - px) / w;
      const dy = (n.y + h / 2 - py) / w;
      const d = Math.hypot(dx, dy);
      if (d >= REACH) {
        if (this.bent.delete(card)) card.classList.remove('is-bent');
        continue;
      }
      const give = YIELD * (1 - d / REACH) ** 0.7;
      card.style.setProperty('--rx', `${((dy / d) * give).toFixed(2)}deg`);
      card.style.setProperty('--ry', `${((-dx / d) * give).toFixed(2)}deg`);
      if (!this.bent.has(card)) {
        this.bent.add(card);
        card.classList.add('is-bent');
      }
    }
  }
}
