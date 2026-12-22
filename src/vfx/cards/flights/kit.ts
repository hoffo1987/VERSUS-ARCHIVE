import type * as THREE from 'three/webgpu';
import type { SceneManager } from '../../../engine/SceneManager';
import type { Slab } from '../../../engine/SlabFactory';
import type { PlayerId } from '../../../engine/layout';
import type { FxScope, VFXManager } from '../../VFXManager';
import type { CutSpec } from '../cuts';
import { mixFrames, type Double, type Frame } from '../Double';
import { hush } from '../hush';
import { backOut, ramp } from '../motion';

/**
 * A flight: how a card travels from the pedestal to its slot. The nature of the character decides it: a swordsman's
 * card is sliced and its slices dart home, a hacker's loses packets on the way.
 *
 * It is written as a function of time. `pose(c, t)` places every piece of the double at second `t`; it is called once
 * a frame with whatever `t` is due, so it must not remember anything between calls (hit-stop, ramps and seeks come
 * free). What happens once — sounds, sparks, lights, props — goes in `stage`, on a timeline whose 0 is the click.
 * The runner (`fly.ts`) puts the pieces home exactly at `seconds`, gives the place back to the real slab and lands it.
 */
export interface Flight {
  /** From the click to the contact (s). Keep it between .9 and 1.35: the table is waiting. */
  readonly seconds: number;
  /** When it leaves the pedestal (s): the stage kicks, the whoosh starts. */
  readonly launch: number;
  /**
   * The contact (s), when it comes before the end: the table takes the blow (light, dust, the jaws, the neighbours
   * hop) while the card is still closing. Left out: at `seconds`.
   */
  readonly land?: number;
  /** How many cards wide it is before the lens: a phone held upright stands so much further off. Left out: a third more than one. */
  readonly across?: number;
  /** How the card is cut for it. */
  cut(c: FlightCtx): CutSpec;
  /**
   * How bright the lamps that follow the pieces are at second `t` (0..1); the print's own light rises with them.
   * Left out: on from the leap, off with the landing.
   */
  lamps?(c: FlightCtx, t: number): number;
  /** What happens once: cues on a timeline that starts at the click. */
  stage?(c: FlightCtx, tl: gsap.core.Timeline): void;
  /** Where every piece is, and how it shows, at second `t`. */
  pose(c: FlightCtx, t: number): void;
}

export interface FlightCtx {
  /** Everything it spawns dies with the flight (a breath after the landing). */
  readonly fx: FxScope;
  readonly vfx: VFXManager;
  readonly sm: SceneManager;
  /** The real slab: hidden while the double flies in its place; its group follows the pieces. */
  readonly slab: Slab;
  /** The slab in pieces. */
  readonly d: Double;
  /** Where it leaves from (in the presentation pose it is 1.48 times its size) and where it lands, flat in its slot. */
  readonly from: Frame;
  readonly to: Frame;
  /**
   * The stage of the flight: a place in the air before the lens, square to it, where the card stands half as high as
   * the picture. It leaps there from the pedestal, comes apart where everyone sees it, and pours into the slot. The
   * runner lights it (three lamps that follow the pieces).
   */
  readonly lens: Frame;
  /** `lens` is low over the table and the card small in it: it shares the picture with whatever else is being looked at. */
  readonly near: boolean;
  /**
   * How much of the picture there is to either side of its middle, at a place in the air (u). On a phone held upright
   * the table lies the other way (world x runs up the picture) and there is little: what goes sideways keeps to this.
   */
  room(p: THREE.Vector3): number;
  readonly player: PlayerId;
  readonly slot: number;
  /** +1 when it flies to the right, −1 to the left. */
  readonly side: 1 | -1;
  /** Where the slot is in the stereo field (−1..1). */
  readonly pan: number;
  /** Colours of the character; `mark` is the light it lands with (gold for a mythic, else the player's). */
  readonly primary: string;
  readonly secondary: string;
  readonly mark: string;
  /** 1 for an ordinary card, up to 1.35 for a mythic. */
  readonly heavy: number;
  readonly seconds: number;
  /** An object that goes where piece `i` goes, for a trail or a light. Ask for it in `stage`. */
  follow(i: number): THREE.Object3D;
}

/** The leap every flight may start with: from the pedestal to before the lens, there at second `by`. */
export function leap(c: FlightCtx, t: number, by: number, out: Frame, over = 0.9): Frame {
  return mixFrames(c.from, c.lens, backOut(ramp(t, 0, by), over), out);
}

/** The room steps back for it between two instants (s): its light goes down to `level`. Not for a card that keeps low. */
export function dusk(c: FlightCtx, tl: gsap.core.Timeline, level: number, from: number, to: number, into = 0.22): void {
  if (c.near) return;
  let back = (): void => {};
  tl.call(() => {
    back = hush(c.fx, c.sm, level, into);
  }, [], from);
  tl.call(() => back(), [], to);
}
