import * as THREE from 'three/webgpu';
import { PEDESTAL } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import type { VFXManager } from '../VFXManager';
import { frameOf } from './Double';
import { canFly } from './fly';
import { clamp01, easeIn, easeInOut, mix, ramp } from './motion';

/**
 * The archive takes a card back: it comes apart in ribbons, from the foot up, and they wind down the iris of the
 * pedestal one after the other, like a tape running back on its reel. Played the other way, it hands one out.
 */

const RIBBONS = 26;
/** How deep under the disc a ribbon is gone. */
const DEEP = 0.42;

const UP = new THREE.Vector3(0, 1, 0);

export interface Winding {
  /** Cut it short: whatever was to come at the end comes now. */
  stop(): void;
}

/**
 * Put `slab` away in `seconds`, winding by `turn` (its sign is the way round). `done` is called once, when it is gone
 * or `stop` was called; the slab stays hidden and is the caller's to dispose of. Null where slabs cannot come apart.
 */
export const tuckAway = (vfx: VFXManager, slab: Slab, seconds: number, turn: number, done: () => void): Winding | null =>
  wind(vfx, slab, seconds, turn, false, done);

/** Bring `slab` out of the iris to where it stands (it may move meanwhile), whole and in sight when it is `done`. */
export const windOut = (vfx: VFXManager, slab: Slab, seconds: number, turn: number, done: () => void): Winding | null =>
  wind(vfx, slab, seconds, turn, true, done);

function wind(vfx: VFXManager, slab: Slab, seconds: number, turn: number, out: boolean, done: () => void): Winding | null {
  if (!canFly(vfx)) return null;
  const fx = vfx.scope();
  const d = vfx.doubles!.take(fx);
  if (!d) {
    fx.dispose();
    return null;
  }
  const from = frameOf(slab.body);
  d.dress(slab, { kind: 'tiles', cols: 1, rows: RIBBONS }, from);
  vfx.sm.pedestal.kick(6, seconds + 0.25);
  const each = seconds * 0.5;
  const step = (seconds - each) / RIBBONS;
  const ends = PEDESTAL.discTopY - DEEP;

  const place = (time: number): void => {
    const t = out ? seconds - time : time;
    if (out) frameOf(slab.body, from);
    for (let i = 0; i < d.count; i++) {
      const p = d.pieces[i]!;
      const u = ramp(t, p.j * step, p.j * step + each);
      d.sit(i, from);
      if (u <= 0) continue;
      const k = i * 3;
      const down = easeIn(u, 2.2);
      const inward = easeInOut(clamp01(u * 1.25), 2);
      d.put(i,
        mix(d.at[k]!, PEDESTAL.x, inward),
        mix(d.at[k + 1]!, ends, down),
        mix(d.at[k + 2]!, PEDESTAL.z, inward));
      // the ribbon narrows to pass the ring, and winds
      d.spin(i, UP, turn * Math.PI * 1.6 * easeIn(u, 1.5));
      d.grow(i, mix(1, 0.34, inward));
      d.show(i, 1, 0.5 * down, 0, u >= 1 ? 1 : 0);
    }
    d.commit();
  };
  place(0);

  let over = false;
  fx.onDispose(() => {
    if (over) return;
    over = true;
    vfx.doubles?.give(d, out);
    done();
  });
  const clock = { t: 0 };
  fx.timeline({ onComplete: () => fx.dispose() })
    .to(clock, { t: seconds, duration: seconds, ease: 'none', onUpdate: () => place(clock.t) });
  return { stop: () => fx.dispose() };
}
