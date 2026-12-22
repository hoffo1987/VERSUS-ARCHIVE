import * as THREE from 'three/webgpu';
import type { Slab } from '../../engine/SlabFactory';
import type { FxScope, VFXManager } from '../VFXManager';
import { frameOf, newFrame, type Double } from './Double';
import { canFly } from './fly';
import { bump, clamp01, easeInOut, hash, ramp } from './motion';

/**
 * The board turns over: a card becomes another one cell by cell, the way a departures board changes its destination.
 * Every cell carries the old print on one face and the new one on the other. It comes forward, turns half a turn and
 * falls back in its place; the turn runs across the card from a corner, and the eyes are the last to change.
 */

const GRID = { cols: 8, rows: 13 };
/** How long the wave takes to cross the card, how long one cell takes to turn. */
const CROSS = 0.95;
const TURN = 0.38;
/** Seconds from the first cell that moves to the last one home. */
export const FLAP_SECONDS = CROSS + TURN;

const frame = newFrame();
const X = new THREE.Vector3(1, 0, 0);
const axis = new THREE.Vector3();

export interface FlapOptions {
  /** Which way the wave runs: 1 from the left. */
  across?: 1 | -1;
  delay?: number;
}

/**
 * Turn `from` into `to`, both standing wherever `from` stands (it may go on moving). Resolves with `to` whole and in
 * sight, `from` hidden; null when slabs cannot come apart here. Disposing `fx` half way leaves `to` whole.
 */
export function turnOver(vfx: VFXManager, fx: FxScope, from: Slab, to: Slab, o: FlapOptions = {}): Promise<void> | null {
  if (!canFly(vfx)) return null;
  const doubles = vfx.doubles!;
  const a = doubles.take(fx);
  const b = a && doubles.take(fx);
  if (!a || !b) {
    if (a) doubles.give(a);
    return null;
  }
  const across = o.across ?? 1;
  const wear = (d: Double, slab: Slab): void => {
    d.dress(slab, { kind: 'tiles', ...GRID }, frame);
    d.hot.value.set('#FFC890');
  };
  frameOf(from.body, frame);
  wear(a, from);
  wear(b, to);

  // when each cell starts: along the diagonal, a little unevenly, later the nearer it is to the eyes
  const starts = a.pieces.map((p, i) => {
    const line = clamp01(0.5 + (p.x * across * 0.62 - p.y * 0.3));
    const eyes = 1 - clamp01(Math.hypot(p.x, (p.y - 0.18) * 0.9) / 0.34);
    return CROSS * clamp01((line - 0.18) * 0.95 + eyes * 0.3 + (hash(i, 5) - 0.5) * 0.1);
  });

  const place = (t: number): void => {
    frameOf(from.body, frame);
    to.group.position.copy(from.group.position);
    to.group.quaternion.copy(from.group.quaternion);
    to.group.scale.copy(from.group.scale);
    axis.copy(X).applyQuaternion(frame.q);
    for (let i = 0; i < a.count; i++) {
      const u = ramp(t, starts[i]!, starts[i]! + TURN);
      const angle = -Math.PI * easeInOut(u, 2.4);
      const out = bump(u);
      const old = angle > -Math.PI / 2;
      for (const d of [a, b]) {
        const shown = d === a ? old : !old;
        d.sit(i, frame);
        if (!shown) {
          d.grow(i, 0);
          continue;
        }
        d.slide(i, frame, 0, 0, 0.19 * out);
        d.spin(i, axis, d === a ? angle : angle + Math.PI);
        d.grow(i, 1 - 0.13 * out);
        d.show(i, u > 0 && u < 1 ? 1 : 0, 0.32 * out * out);
      }
    }
    a.commit();
    b.commit();
  };
  place(0);

  return new Promise((resolve) => {
    let over = false;
    const settle = (): void => {
      if (over) return;
      over = true;
      doubles.give(a, false);
      doubles.give(b);
      resolve();
    };
    fx.onDispose(settle);
    const clock = { t: 0 };
    fx.timeline({ delay: o.delay ?? 0, onComplete: settle })
      .to(clock, { t: FLAP_SECONDS, duration: FLAP_SECONDS, ease: 'none', onUpdate: () => place(clock.t) });
  });
}
