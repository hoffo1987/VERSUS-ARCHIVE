import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { AudioManager } from '../../engine/AudioManager';
import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { RoundResult, SuddenDeathResult } from '../../game/types';
import { flag, h, hudOffset, setText, setVar } from './dom';
import { FIT, fitText } from './fit';
import { playerGlyph } from './glyphs';
import { formFactor } from '../../engine/formFactor';
import { MotionScope, dismiss, isCalm, present, pulseNum } from './motion';
import type { ZoneSolver } from './zones';
import { ensureInkDefs, inkBody } from './stamps';

interface DuelCardRefs {
  root: HTMLDivElement;
  name: HTMLDivElement;
  num: HTMLDivElement;
  parts: HTMLDivElement;
}

const PART_WORDS = { synergy: 'sinergia', captain: 'capitano', modifier: 'modificatore' } as const;

/**
 * Showdown number plates (2 × `.va-duel`): solid player-colour plates under the two slabs, a huge number that
 * counts up, the character's name small, bonus chips («+18 sinergia») popping in. On the outcome the winner pops
 * and the loser dims. The stamp sits above both readouts, independently of camera motion.
 */
export class Duel {
  readonly cards: [DuelCardRefs, DuelCardRefs];
  readonly elements: [HTMLDivElement, HTMLDivElement];
  /** the two names as plain strings, and whether the readouts are up (for the 3D counters) */
  readonly names: [string, string] = ['', ''];
  live = false;
  private stampEl: HTMLDivElement | null = null;
  private anchors: [THREE.Vector3, THREE.Vector3] = [new THREE.Vector3(), new THREE.Vector3()];
  private anchorsOn = false;
  private readonly tmp = new THREE.Vector3();
  private scope = new MotionScope();

  constructor(
    private readonly hudRoot: HTMLElement,
    private readonly audio: AudioManager,
    private readonly zones: ZoneSolver,
  ) {
    const mkCard = (p: PlayerId): DuelCardRefs => {
      const name = h('div', 'va-duel__name');
      const num = h('div', 'va-duel__num va-num', { 'data-num': '', text: '0' });
      const parts = h('div', 'va-duel__parts', { 'data-parts': '' });
      const root = h(
        'div',
        `va-duel va-duel--p${p + 1} va-hidden`,
        { 'aria-hidden': 'true', style: `--pc:${PLAYER_COLORS[p]}` },
        h('div', 'va-duel__head', null, playerGlyph(p), name),
        num,
        parts,
      );
      root.inert = true;
      return { root, name, num, parts };
    };

    this.cards = [mkCard(0), mkCard(1)];
    this.elements = [this.cards[0].root, this.cards[1].root];
  }

  setAnchors(a: THREE.Vector3, b: THREE.Vector3): void {
    this.anchors[0].set(a.x, a.y - 0.5, a.z);
    this.anchors[1].set(b.x, b.y - 0.5, b.z);
    this.anchorsOn = true;
    this.placeAt(this.zones.inspect().duelX);
  }

  /** Centre x of each plate: under its slab, never overlapping the other plate or the screen edge. */
  private placeAt(xs: [number, number]): void {
    const vw = window.innerWidth || 1280;
    const w = this.cards[0].root.offsetWidth || (formFactor() === 'phone-portrait' ? Math.min(172, vw * 0.44) : 220);
    const gap = vw < 600 ? 12 : 28;
    const half = vw / 2;
    const edge = w / 2 + (vw < 600 ? 8 : 24);
    const x0 = Math.max(edge, Math.min(half - w / 2 - gap / 2, xs[0]));
    const x1 = Math.min(vw - edge, Math.max(half + w / 2 + gap / 2, xs[1]));
    const ox = hudOffset(this.hudRoot).x;
    setVar(this.cards[0].root, '--dx', `${(x0 - ox).toFixed(1)}px`);
    setVar(this.cards[1].root, '--dx', `${(x1 - ox).toFixed(1)}px`);
  }

  frame(camera: THREE.PerspectiveCamera): void {
    // The projected 3D counters replace the flat plates entirely while instruments are active.
    if (!this.anchorsOn || (this.hudRoot.dataset.instruments === '1' && formFactor() === 'desktop')) return;
    const w = window.innerWidth || 1280;
    const xs: [number, number] = [0, 0];
    for (const p of [0, 1] as PlayerId[]) {
      this.tmp.copy(this.anchors[p]).project(camera);
      xs[p] = (this.tmp.x * 0.5 + 0.5) * w;
    }
    this.placeAt(xs);
  }

  clear(animated = false): void {
    this.scope.clear();
    this.anchorsOn = false;
    this.live = false;
    for (const p of [0, 1] as PlayerId[]) {
      const card = this.cards[p];
      if (!animated) {
        flag(card.root, 'is-win', false);
        flag(card.root, 'is-lose', false);
        card.parts.replaceChildren();
        void dismiss(card.root, 'dock-up', { immediate: true });
      } else {
        void dismiss(card.root, 'dock-up', {
          duration: 180,
          onDone: () => {
            flag(card.root, 'is-win', false);
            flag(card.root, 'is-lose', false);
            card.parts.replaceChildren();
          },
        });
      }
    }
    this.removeStamp(animated);
  }

  private removeStamp(animated = false): void {
    if (this.stampEl) {
      const el = this.stampEl;
      this.stampEl = null;
      if (animated && !isCalm() && el.animate) {
        const tilt = el.style.getPropertyValue('--tilt') || '-5deg';
        const anim = el.animate(
          [
            { opacity: 1, transform: `rotate(${tilt}) scale(1)` },
            { opacity: 0, transform: `rotate(${tilt}) translateY(8px) scale(0.9)` },
          ],
          { duration: 150, easing: 'cubic-bezier(0.5, 0, 0.75, 0.2)', fill: 'forwards' },
        );
        anim.finished.then(() => el.remove(), () => el.remove());
      } else {
        el.remove();
      }
    }
    if (!animated) {
      this.hudRoot.querySelectorAll('.va-stamp').forEach((n) => n.remove());
    }
  }

  /**
   * The round's verdict as a rubber stamp on a paper slip: the winner's name inked in
   * their colour (or PARI in brass), with the points in mono underneath.
   */
  private showStamp(text: string, accent: string, kind: 'win' | 'tie' | 'sd', big = ''): void {
    this.removeStamp(false);
    ensureInkDefs();
    const sub = kind === 'tie' ? 'nessun punto' : kind === 'sd' ? big || 'spareggio' : `${big} ${big === '+1' ? 'punto' : 'punti'}`;
    const tilt = kind === 'tie' ? -2 : -3;
    const el = h('div', `va-stamp va-stamp--${kind}`, { style: `--ink:${accent};--tilt:${tilt}deg` }, inkBody(text, sub));
    this.stampEl = el;
    this.hudRoot.appendChild(el);
    const word = el.querySelector<HTMLElement>('.va-ink__word');
    if (word) fitText(word, text, FIT.display);
    if (!isCalm()) {
      this.scope.trackAnim(el.animate(
        [
          { opacity: 0, transform: `rotate(${tilt - 2}deg) scale(1.12)` },
          { opacity: 1, transform: `rotate(${tilt}deg) scale(0.96)`, offset: 0.6 },
          { transform: `rotate(${tilt}deg)` },
        ],
        { duration: 180, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' },
      ));
    }
  }

  /** One ratchet for both readouts. Steps spread out as the counters slow,
   * on their own timeline so the pause sheet stops the sound too. */
  private countSound(tl: gsap.core.Timeline, duration: number, sudden = false): void {
    const steps = sudden ? 11 : 8;
    for (let i = 1; i <= steps; i++) {
      const progress = i / steps;
      const at = duration * (0.62 * progress + 0.38 * progress ** 2);
      tl.call(() => {
        this.audio.play('stat_tick', {
          volume: (sudden ? 0.38 : 0.3) + progress * 0.17, pitchJitter: 0.012,
          rate: (sudden ? 0.66 : 0.8) + progress * (sudden ? 0.68 : 0.35),
        });
      }, [], at);
    }
  }

  async duelCount(
    r: RoundResult,
    onPart: (side: PlayerId, part: 'synergy' | 'captain' | 'modifier') => void,
  ): Promise<void> {
    this.scope.clear();
    this.removeStamp(false);

    for (const p of [0, 1] as PlayerId[]) {
      const c = r.characters[p];
      const card = this.cards[p];
      flag(card.root, 'is-win', false);
      flag(card.root, 'is-lose', false);
      fitText(card.name, c.short ?? c.name, FIT.heading);
      this.names[p] = c.short ?? c.name;
      this.live = true;
      setText(card.num, '0');
      card.parts.replaceChildren();
      present(card.root, 'dock-up', { duration: 380, delay: p * 60, force: true, scope: this.scope });
    }

    const vals = [{ v: 0 }, { v: 0 }];
    const tl = gsap.timeline();
    this.scope.trackTween(tl);
    this.countSound(tl, 0.62);

    ([0, 1] as PlayerId[]).forEach((p) => {
      tl.to(
        vals[p]!,
        {
          v: r.lines[p].base,
          duration: 0.62,
          ease: 'power2.out',
          onUpdate: () => {
            setText(this.cards[p].num, String(Math.round(vals[p]!.v)));
          },
        },
        0,
      );
    });

    let t = 0.72;
    let bonusIdx = 0;
    const parts = ['synergy', 'captain', 'modifier'] as const;

    for (const part of parts) {
      if (!r.lines[0][part] && !r.lines[1][part]) continue;
      ([0, 1] as PlayerId[]).forEach((p) => {
        const add = r.lines[p][part];
        if (!add) return;
        const both = !!r.lines[0][part] && !!r.lines[1][part];
        const rate = add < 0 ? 0.8 : 1 + bonusIdx * 0.06;
        bonusIdx++;
        tl.call(
          () => {
            const chip = h('span', `va-duel__chip is-${part}`, null, h('b', 'va-num', { text: `${add > 0 ? '+' : ''}${add}` }), ` ${PART_WORDS[part]}`);
            this.cards[p].parts.appendChild(chip);
            if (!isCalm() && chip.animate) {
              chip.animate(
                [
                  { opacity: 0, transform: 'translateY(10px) scale(0.6)' },
                  { opacity: 1, transform: 'translateY(0) scale(1)' },
                ],
                { duration: 320, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1.12)' },
              );
            }
            pulseNum(this.cards[p].num, { scale: 1.16, y: -4, duration: 220, scope: this.scope });
            this.audio.play('stat_bonus', {
              volume: both ? 0.57 : 0.74, rate, pitchJitter: 0.012,
              delay: both && p === 1 ? 0.064 : 0, pan: p === 0 ? -0.44 : 0.44,
            });
            onPart(p, part);
          },
          [],
          t,
        );
        tl.to(
          vals[p]!,
          {
            v: `+=${add}`,
            duration: 0.22,
            ease: 'power1.out',
            onUpdate: () => {
              setText(this.cards[p].num, String(Math.round(vals[p]!.v)));
            },
          },
          t,
        );
      });
      t += 0.32;
    }

    tl.call(
      () => {
        setText(this.cards[0].num, String(r.lines[0].total));
        setText(this.cards[1].num, String(r.lines[1].total));
      },
      [],
      t,
    );

    await new Promise<void>((res) => tl.eventCallback('onComplete', () => res()));
  }

  duelOutcome(r: RoundResult): void {
    ([0, 1] as PlayerId[]).forEach((p) => {
      const won = r.winner === p;
      const lost = r.winner !== null && r.winner !== p;
      flag(this.cards[p].root, 'is-win', won);
      flag(this.cards[p].root, 'is-lose', lost);
      if (won) pulseNum(this.cards[p].root, { scale: 1.12, y: -6, duration: 360, scope: this.scope });
    });
    if (r.winner === null) {
      this.showStamp('PARI', '#A68B5B', 'tie', '=');
    } else {
      const w = r.characters[r.winner];
      this.showStamp((w.short ?? w.name).toUpperCase(), PLAYER_COLORS[r.winner], 'win', `+${Math.max(1, r.points)}`);
    }
  }

  async suddenDeathCount(r: SuddenDeathResult): Promise<void> {
    this.scope.clear();
    this.removeStamp(false);
    for (const p of [0, 1] as PlayerId[]) {
      const c = r.characters[p];
      const card = this.cards[p];
      flag(card.root, 'is-win', false);
      flag(card.root, 'is-lose', false);
      fitText(card.name, c.short ?? c.name, FIT.heading);
      this.names[p] = c.short ?? c.name;
      this.live = true;
      setText(card.num, '0.0');
      card.parts.replaceChildren(h('span', 'va-duel__chip is-captain', { text: 'Capitano' }));
      present(card.root, 'dock-up', { duration: 380, delay: p * 60, force: true, scope: this.scope });
    }

    const vals = [{ v: 0 }, { v: 0 }];
    const tl = gsap.timeline();
    this.scope.trackTween(tl);
    this.countSound(tl, 0.9, true);
    ([0, 1] as PlayerId[]).forEach((p) => {
      tl.to(
        vals[p]!,
        {
          v: r.scores[p],
          duration: 0.9,
          ease: 'power2.out',
          onUpdate: () => {
            setText(this.cards[p].num, vals[p]!.v.toFixed(1));
          },
        },
        0,
      );
    });
    await new Promise<void>((res) => tl.eventCallback('onComplete', () => res()));
  }

  suddenDeathOutcome(r: SuddenDeathResult): void {
    ([0, 1] as PlayerId[]).forEach((p) => {
      flag(this.cards[p].root, 'is-win', r.winner === p);
      flag(this.cards[p].root, 'is-lose', r.winner !== p);
    });
    pulseNum(this.cards[r.winner].root, { scale: 1.12, y: -6, duration: 360, scope: this.scope });
    const w = r.characters[r.winner];
    this.showStamp((w.short ?? w.name).toUpperCase(), PLAYER_COLORS[r.winner], 'sd', r.coin ? 'decide la moneta' : 'vince lo spareggio');
  }
}
