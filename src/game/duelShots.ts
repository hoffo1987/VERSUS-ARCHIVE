import * as THREE from 'three/webgpu';
import type { CameraPose, Framing } from '../engine/CameraRig';
import { SLAB } from '../engine/layout';

/**
 * The camera of the showdown and of the victory. The framings depart from the `showdown` pose (low, square to the two
 * slabs, where the counters and the round's word are read); `sign` is the direction of the charge along x, as in
 * `Showdown`: +1 when P1 strikes, −1 when P2 does. One fight has one shape, told from seven places:
 *
 *   approach (high, to one side: the two seats give up their slabs) → face-off (square and low, while the numbers
 *   climb) → charge (over the shoulder of the slab that strikes) → the blow drags the lens along → the winner.
 */

/** Where each round is first seen from. The captains, last, from the floor and dead centre. */
const APPROACH: readonly Framing[] = [
  { yaw: -0.22, pitch: 0.2 },
  { yaw: 0.28, pitch: 0.1 },
  { yaw: -0.1, pitch: 0.3 },
  { yaw: 0.34, pitch: 0.03, lens: 0.06 },
  { yaw: -0.32, pitch: 0.13 },
  { yaw: 0.13, pitch: 0.27 },
  { pitch: -0.08, dolly: 0.12 },
];
export const approach = (round: number): Framing => APPROACH[round % APPROACH.length]!;

/** The face-off keeps a trace of the side it was reached from. */
export function faceOff(round: number): Framing {
  return { yaw: (approach(round).yaw ?? 0) * 0.16 };
}
/** While the numbers climb the vault closes in behind the two of them, and the lens drifts across. */
export function counting(round: number): Framing {
  return { yaw: (approach(round).yaw ?? 0) * -0.12, lens: 0.09 };
}
/** The totals are in and it is close, or the match hangs on it: one long breath before the blow. */
export const BREATH: Framing = { lens: 0.34, pitch: -0.02 };

/** Over the shoulder of the one that strikes. By clash level. The counters stand under the slabs, near the foot of
 *  the frame: in an ordinary round no shot takes either of them out of it, so the lens tightens and never the dolly. */
export function charge(sign: number, level: number): Framing {
  return { yaw: -sign * [0.17, 0.27, 0.32][level]!, pitch: -0.03, aim: [sign * [0.1, 0.2, 0.22][level]!, 0, 0], lens: [0.01, 0.07, 0.07][level]! };
}
/** The blow drags the lens along with it. */
export function struck(sign: number): Framing {
  return { yaw: sign * 0.07, aim: [sign * 0.18, 0.02, 0], dolly: 0.04 };
}
/** Thrown against the backboard: the lens goes after it. */
export function thrown(sign: number): Framing {
  return { yaw: -sign * 0.16, aim: [sign * 2.2, 0.3, -2.9], dolly: 0.2 };
}
/** The one left standing. A heavy blow earns it the whole frame. */
export function standing(sign: number, level: number): Framing {
  return level > 0 ? { yaw: sign * 0.2, pitch: -0.05, aim: [-sign * 0.72, 0.02, 0.1], dolly: 0.12 } : { yaw: sign * 0.07, pitch: -0.02, aim: [-sign * 0.04, 0, 0], lens: 0.05 };
}

const FOV = 27;

/** How far a camera with that lens stands from a slab that fills `fill` of the frame, whichever side it is bound by. */
function reach(aspect: number, fill: number): number {
  const height = Math.max(SLAB.H / fill, SLAB.W / (fill * aspect));
  return height / 2 / Math.tan(THREE.MathUtils.degToRad(FOV) / 2);
}

/**
 * A slab's own close-up, a little under its axis. `gaze` (±1) is the side it looks to, towards its rival: the frame
 * leaves it room there, if it has any.
 */
export function closeUp(slab: THREE.Object3D, aspect: number, gaze: number): CameraPose {
  const at = slab.getWorldPosition(new THREE.Vector3());
  const out = new THREE.Vector3(0, 0, 1).applyQuaternion(slab.getWorldQuaternion(new THREE.Quaternion()));
  out.applyAxisAngle(new THREE.Vector3(0, 1, 0), -gaze * 0.3);
  out.y -= 0.12;
  const eye = at.clone().addScaledVector(out.normalize(), reach(aspect, 0.8));
  const room = aspect > 1.2 ? 0.42 : 0;
  return { position: [eye.x, eye.y, eye.z], target: [at.x + gaze * room, at.y + 0.02, at.z], fov: FOV, fit: 0 };
}

/** How high the champion stands over its seat, for its close-up. */
export const CHAMPION_Y = 1.22;

/** The champion rises from its seat, seen from just over the table; the lens stands on the side of the pedestal. */
export function championShot(seat: THREE.Vector3, aspect: number): CameraPose {
  const inwards = -Math.sign(seat.x);
  const d = reach(aspect, 0.58);
  return {
    position: [seat.x + inwards * d * 0.34, CHAMPION_Y - 0.28, seat.z + d * 0.94],
    target: [seat.x + (aspect > 1.2 ? inwards * 0.35 : 0), CHAMPION_Y - 0.06, seat.z],
    fov: FOV,
    fit: 0,
  };
}

/**
 * The table at the end of the match, from a step further back and on the side of who won it: their whole panel stays
 * in frame. A phone held upright has the table on end, from right above, and the result over its lower half: the
 * winner's panel is brought up into what is left.
 */
export function wonTable(side: number, aspect: number): Framing {
  return aspect < 1 ? { truck: [side * 4.6 - 1.7, 0, 0], dolly: 0.25 } : { truck: [side * 1.15, 0.7, 0.9], yaw: side * 0.05 };
}
/** How far the camera swings around it while the result is read (`CameraRig.sway`). */
export const wonSway = (aspect: number): number => (aspect < 1 ? 0.025 : 0.06);
