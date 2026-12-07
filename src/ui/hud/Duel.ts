import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { AudioManager } from '../../engine/AudioManager';
import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { RoundResult, SuddenDeathResult } from '../../game/types';
import { flag, h, setText, setVar } from './dom';
import { playerGlyph } from './glyphs';
import { MotionScope, dismiss, isCalm, present, pulseNum } from './motion';
import type { ZoneSolver } from './zones';

interface DuelCardRefs {
  root: HTMLDivElement;
  bar: HTMLDivElement;
  head: HTMLDivElement;
  glyph: HTMLSpanElement;
  name: HTMLDivElement;
  num: HTMLDivElement;
  parts: HTMLDivElement;
  meterFill: HTMLElement;
}

/**
 * Showdown Duel monoliths (2x `.va-duel`) + center archival seal (`.va-stamp` as a direct sibling
 * under `.va-hud`). Features live bottom tension gauges, bonus impact numeral punches, winner gold
 * triumph sheen, loser recoil, and smooth entrance/exit transitions.
 */
export class Duel {
  readonly cards: [DuelCardRefs, DuelCardRefs];
  readonly elements: [HTMLDivElement, HTMLDivElement];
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
      const bar = h('div', 'va-duel__bar');
      const glyph = h('span', 'va-duel__glyph', null, playerGlyph(p));
      const name = h('div', 'va-duel__name');
      const head = h('div', 'va-duel__head', null, glyph, name);
      const num = h('div', 'va-duel__num va-num', { 'data-num': '', text: '0' });
      const parts = h('div', 'va-duel__parts', { 'data-parts': '' });
      const meterFill = h('i', 'va-duel__meter-fill');
      const meter = h('div', 'va-duel__meter', null, meterFill);
      const root = h(
        'div',
        `va-duel va-duel--p${p + 1} va-hidden`,
        { 'aria-hidden': 'true', style: `--pc:${PLAYER_COLORS[p]}` },
        bar,
        head,
        num,
        parts,
        meter,
      );
      root.inert = true;
      return { root, bar, head, glyph, name, num, parts, meterFill };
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

  private placeAt(xs: [number, number]): void {
    const vw = window.innerWidth || 1280;
    const minCardGap = vw < 960 ? 158 : 216;
    const half = vw / 2;
    const margin = Math.max(128, vw * 0.12);
    const x0 = Math.max(margin, Math.min(half - minCardGap, xs[0]));
    const x1 = Math.min(vw - margin, Math.max(half + minCardGap, xs[1]));
    setVar(this.cards[0].root, '--dx', `${x0.toFixed(1)}px`);
    setVar(this.cards[1].root, '--dx', `${x1.toFixed(1)}px`);
  }

  frame(camera: THREE.PerspectiveCamera): void {
    if (!this.anchorsOn) return;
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
    for (const p of [0, 1] as PlayerId[]) {
      const card = this.cards[p];
      if (!animated) {
        flag(card.root, 'is-win', false);
        flag(card.root, 'is-lose', false);
        card.parts.replaceChildren();
        card.meterFill.style.transform = 'scaleX(0)';
        void dismiss(card.root, 'dock-up', { immediate: true });
      } else {
        void dismiss(card.root, 'dock-up', {
          duration: 180,
          onDone: () => {
            flag(card.root, 'is-win', false);
            flag(card.root, 'is-lose', false);
            card.parts.replaceChildren();
            card.meterFill.style.transform = 'scaleX(0)';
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
        const anim = el.animate(
          [
            { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
            { opacity: 0, transform: 'translate(-50%, 8px) scale(0.92)' },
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

  private showStamp(text: string, accent: string, kind: 'win' | 'tie' | 'sd'): void {
    this.removeStamp(false);
    const label = h('span', 'va-stamp__text', { text });
    const el = h('div', `va-stamp va-stamp--${kind}`, { style: `--sc:${accent}` }, label);
    this.stampEl = el;
    this.hudRoot.appendChild(el);
    if (!isCalm() && el.animate) {
      this.scope.trackAnim(
        el.animate(
          [
            { opacity: 0, transform: 'translate(-50%, 10px) scale(1.24)' },
            { opacity: 1, transform: 'translate(-50%, -2px) scale(0.95)', offset: 0.62 },
            { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
          ],
          { duration: 280, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' },
        ),
      );
    }
  }

  private setMeter(p: PlayerId, val: number, cap = 125): void {
    const frac = Math.max(0.04, Math.min(1, val / cap));
    this.cards[p].meterFill.style.transform = `scaleX(${frac.toFixed(3)})`;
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
      setText(card.name, c.short ?? c.name);
      setText(card.num, '0');
      card.parts.replaceChildren();
      card.meterFill.style.transform = 'scaleX(0)';
      present(card.root, 'dock-up', { duration: 280, delay: p * 50, force: true, scope: this.scope });
    }

    const vals = [{ v: 0 }, { v: 0 }];
    const tl = gsap.timeline();
    this.scope.trackTween(tl);
    let lastTick = 0;
    const tick = () => {
      const now = tl.time();
      if (now - lastTick > 0.055) {
        lastTick = now;
        this.audio.play('stat_tick', { volume: 0.45 });
      }
    };

    ([0, 1] as PlayerId[]).forEach((p) => {
      tl.to(
        vals[p]!,
        {
          v: r.lines[p].base,
          duration: 0.62,
          ease: 'power2.out',
          onUpdate: () => {
            const v = Math.round(vals[p]!.v);
            setText(this.cards[p].num, String(v));
            this.setMeter(p, v);
            tick();
          },
        },
        0,
      );
    });

    let t = 0.72;
    const parts: ['synergy' | 'captain' | 'modifier', string][] = [
      ['synergy', 'SIN'],
      ['captain', 'CAP'],
      ['modifier', 'MOD'],
    ];

    for (const [part, label] of parts) {
      if (!r.lines[0][part] && !r.lines[1][part]) continue;
      ([0, 1] as PlayerId[]).forEach((p) => {
        const add = r.lines[p][part];
        if (!add) return;
        tl.call(
          () => {
            const chip = h('span', `va-duel__chip${part === 'synergy' ? ' is-syn' : ''}`, null, `+${add} ${label}`);
            this.cards[p].parts.appendChild(chip);
            if (!isCalm() && chip.animate) {
              chip.animate(
                [
                  { opacity: 0, transform: 'translateY(8px) scale(0.82)' },
                  { opacity: 1, transform: 'translateY(0) scale(1)' },
                ],
                { duration: 220, easing: 'cubic-bezier(0.2, 1.32, 0.4, 1)' },
              );
            }
            pulseNum(this.cards[p].num, { scale: 1.16, y: -4, duration: 220, scope: this.scope });
            this.audio.play('stat_tick', { volume: 0.6, rate: 1.25 });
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
              const v = Math.round(vals[p]!.v);
              setText(this.cards[p].num, String(v));
              this.setMeter(p, v);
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
        this.setMeter(0, r.lines[0].total);
        this.setMeter(1, r.lines[1].total);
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
      if (won) pulseNum(this.cards[p].num, { scale: 1.2, y: -4, duration: 260, scope: this.scope });
    });
    if (r.winner === null) {
      this.showStamp('PARITÀ', '#A68B5B', 'tie');
    } else {
      const w = r.characters[r.winner];
      const tag = r.points > 1 ? `+${r.points}` : '+1';
      this.showStamp(`${tag} · ${(w.short ?? w.name).toUpperCase()}`, PLAYER_COLORS[r.winner], 'win');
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
      setText(card.name, c.short ?? c.name);
      setText(card.num, '0.0');
      card.parts.replaceChildren(h('span', 'va-duel__chip is-syn', { text: 'CAPITANO' }));
      card.meterFill.style.transform = 'scaleX(0)';
      present(card.root, 'dock-up', { duration: 280, delay: p * 50, force: true, scope: this.scope });
    }

    const vals = [{ v: 0 }, { v: 0 }];
    const tl = gsap.timeline();
    this.scope.trackTween(tl);
    ([0, 1] as PlayerId[]).forEach((p) => {
      tl.to(
        vals[p]!,
        {
          v: r.scores[p],
          duration: 0.9,
          ease: 'power2.out',
          onUpdate: () => {
            setText(this.cards[p].num, vals[p]!.v.toFixed(1));
            this.setMeter(p, vals[p]!.v, 140);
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
    pulseNum(this.cards[r.winner].num, { scale: 1.2, y: -4, duration: 280, scope: this.scope });
    const w = r.characters[r.winner];
    this.showStamp(
      r.coin ? `MONETA · ${(w.short ?? w.name).toUpperCase()}` : `DECIDE ${(w.short ?? w.name).toUpperCase()}`,
      '#E6B84C',
      'sd',
    );
  }
}
