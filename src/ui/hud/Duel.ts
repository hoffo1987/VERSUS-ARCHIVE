import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { AudioManager } from '../../engine/AudioManager';
import { PLAYER_COLORS, type PlayerId } from '../../engine/layout';
import type { RoundResult, SuddenDeathResult } from '../../game/types';
import { flag, h, setText, setVar, show } from './dom';
import { playerGlyph } from './glyphs';
import { MotionScope, isCalm } from './motion';
import type { ZoneSolver } from './zones';

interface DuelCardRefs {
  root: HTMLDivElement;
  bar: HTMLDivElement;
  head: HTMLDivElement;
  glyph: HTMLSpanElement;
  name: HTMLDivElement;
  num: HTMLDivElement;
  parts: HTMLDivElement;
}

/**
 * Showdown Duel numbers (2x `.va-duel`) + center outcome stamp (`.va-stamp` as a direct sibling
 * under `.va-hud`). Positioned horizontally by live camera projection (with a guaranteed center bay
 * so `.va-stamp` never touches `.va-duel`) and vertically via `ZoneSolver.duelY` (0px overlap with slabs).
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
      const root = h(
        'div',
        `va-duel va-duel--p${p + 1} va-hidden`,
        { 'aria-hidden': 'true', style: `--pc:${PLAYER_COLORS[p]}` },
        bar,
        head,
        num,
        parts,
      );
      root.inert = true;
      return { root, bar, head, glyph, name, num, parts };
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
    const minCardGap = vw < 960 ? 155 : 212;
    const half = vw / 2;
    const margin = Math.max(126, vw * 0.12);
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

  clear(): void {
    this.scope.clear();
    this.anchorsOn = false;
    for (const p of [0, 1] as PlayerId[]) {
      flag(this.cards[p].root, 'is-win', false);
      flag(this.cards[p].root, 'is-lose', false);
      this.cards[p].parts.replaceChildren();
      show(this.cards[p].root, false);
    }
    this.removeStamp();
  }

  private removeStamp(): void {
    if (this.stampEl) {
      this.stampEl.remove();
      this.stampEl = null;
    }
    // Defensive sweep in case any stray stamp lingered
    this.hudRoot.querySelectorAll('.va-stamp').forEach((n) => n.remove());
  }

  private showStamp(text: string, accent: string, kind: 'win' | 'tie' | 'sd'): void {
    this.removeStamp();
    const label = h('span', 'va-stamp__text', { text });
    const el = h('div', `va-stamp va-stamp--${kind}`, { style: `--sc:${accent}` }, label);
    this.stampEl = el;
    this.hudRoot.appendChild(el);
    if (!isCalm() && el.animate) {
      this.scope.trackAnim(
        el.animate(
          [
            { opacity: 0, transform: 'translate(-50%, 6px) scale(0.88)' },
            { opacity: 1, transform: 'translate(-50%, 0) scale(1)' },
          ],
          { duration: 220, easing: 'cubic-bezier(0.2, 1.35, 0.4, 1)' },
        ),
      );
    }
  }

  async duelCount(
    r: RoundResult,
    onPart: (side: PlayerId, part: 'synergy' | 'captain' | 'modifier') => void,
  ): Promise<void> {
    this.scope.clear();
    this.removeStamp();

    for (const p of [0, 1] as PlayerId[]) {
      const c = r.characters[p];
      const card = this.cards[p];
      flag(card.root, 'is-win', false);
      flag(card.root, 'is-lose', false);
      setText(card.name, c.short ?? c.name);
      setText(card.num, '0');
      card.parts.replaceChildren();
      show(card.root, true);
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
            setText(this.cards[p].num, String(Math.round(vals[p]!.v)));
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
                  { opacity: 0, transform: 'translateY(6px) scale(0.84)' },
                  { opacity: 1, transform: 'translateY(0) scale(1)' },
                ],
                { duration: 200, easing: 'cubic-bezier(0.2, 1.35, 0.4, 1)' },
              );
            }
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
            onUpdate: () => setText(this.cards[p].num, String(Math.round(vals[p]!.v))),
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
      flag(this.cards[p].root, 'is-win', r.winner === p);
      flag(this.cards[p].root, 'is-lose', r.winner !== null && r.winner !== p);
    });
    if (r.winner === null) {
      this.showStamp('PARI · 0', '#F2EDE4', 'tie');
      return;
    }
    const wName = r.characters[r.winner].short ?? r.characters[r.winner].name;
    this.showStamp(`+${r.points} · ${wName.toUpperCase()}`, PLAYER_COLORS[r.winner], 'win');
  }

  async suddenDeathCount(r: SuddenDeathResult): Promise<void> {
    this.scope.clear();
    this.removeStamp();
    for (const p of [0, 1] as PlayerId[]) {
      const card = this.cards[p];
      flag(card.root, 'is-win', false);
      flag(card.root, 'is-lose', false);
      setText(card.name, r.characters[p].short ?? r.characters[p].name);
      setText(card.num, '0.0');
      card.parts.replaceChildren(h('span', 'va-duel__chip is-syn', { text: 'OVR + CAP/4 + AURA' }));
      show(card.root, true);
    }

    const vals = [{ v: 0 }, { v: 0 }];
    const tl = gsap.timeline();
    this.scope.trackTween(tl);
    ([0, 1] as PlayerId[]).forEach((p) => {
      tl.to(
        vals[p]!,
        {
          v: r.scores[p],
          duration: 1.05,
          ease: 'power3.out',
          onUpdate: () => setText(this.cards[p].num, vals[p]!.v.toFixed(1)),
        },
        0,
      );
    });
    for (let i = 0; i < 10; i++) tl.call(() => this.audio.play('stat_tick', { volume: 0.5 }), [], i * 0.09);
    await new Promise<void>((res) => tl.eventCallback('onComplete', () => res()));
    if (r.coin) {
      this.showStamp('MONETA D’ARCHIVIO', '#E6B84C', 'sd');
      this.audio.play('mythic_coin', { volume: 0.8 });
      await this.scope.wait(1000);
    }
  }

  suddenDeathOutcome(r: SuddenDeathResult): void {
    ([0, 1] as PlayerId[]).forEach((p) => {
      flag(this.cards[p].root, 'is-win', r.winner === p);
      flag(this.cards[p].root, 'is-lose', r.winner !== p);
    });
    const wName = r.characters[r.winner].short ?? r.characters[r.winner].name;
    this.showStamp(`${wName.toUpperCase()} DECIDE`, PLAYER_COLORS[r.winner], 'sd');
  }
}
