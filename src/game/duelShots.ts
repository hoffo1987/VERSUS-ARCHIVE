import * as THREE from 'three/webgpu';
import { resolvePose, type CameraPose, type Framing } from '../engine/CameraRig';
import { LOSER_REST, SLAB, duelAnchor } from '../engine/layout';
import { ARENA } from '../vfx/cards/formations';

/**
 * The camera of the showdown and of the victory. The framings depart from the `showdown` pose (low, square to the two
 * slabs, where the counters and the round's word are read); `sign` is the direction of the charge along x, as in
 * `Showdown`: +1 when P1 strikes, −1 when P2 does. One fight has one shape, told from eight places:
 *
 *   approach (from one side, high or low: the two seats give up their slabs) → face-off (most of the way round to
 *   them, a trace of the side kept) → the count (a slow drift across while the lens closes in) → charge (over the
 *   shoulder of the slab that strikes, focus on the one it strikes) → the blow, the loser goes to pieces and time all
 *   but stops: the lens walks round them, then turns after them to the seat where they close. Where slabs cannot come
 *   apart, the blow drags the lens along and it ends on the winner, in focus.
 *
 * In an ordinary round no shot takes the counters out of the frame (they stand under the slabs, near its foot), nor
 * the round's word out of its top: the lens tightens, never the dolly. The blow that decides the match and the
 * captains' duel may go in close (the charge over the shoulder, the knock-out).
 */

/** Where a slab stands in the duel (focus points). */
const at = (x: number): [number, number, number] => {
  const a = duelAnchor(x < 0 ? 0 : 1);
  return [a.x, a.y, a.z];
};

/** Where the middle of the beaten slab hangs. */
const fallen = (sign: number): [number, number, number] => {
  const [x, y, z] = at(sign);
  return [x + sign * LOSER_REST.x, y + LOSER_REST.y, z + LOSER_REST.z];
};

/**
 * Where each round is first seen from: sides and heights take turns, high shots look a little up so the round's word
 * keeps its place at the top. The captains, last, from the floor and dead centre.
 */
const APPROACH: readonly Framing[] = [
  { yaw: -0.26, pitch: 0.13, aim: [0, 0.2, 0] },
  { yaw: 0.3, pitch: -0.06, lens: 0.08 },
  { yaw: -0.08, pitch: 0.2, aim: [0, 0.34, 0] },
  { yaw: 0.38, pitch: 0.02, lens: 0.1, aim: [0, 0.06, 0] },
  { yaw: -0.36, pitch: -0.05, lens: 0.04 },
  { yaw: 0.16, pitch: 0.18, aim: [0, 0.3, 0] },
  { pitch: -0.08, dolly: 0.12 },
];
export const approach = (round: number): Framing => APPROACH[round % APPROACH.length]!;

/** The opening: up over the backboard, to the wall where the archive takes sides and writes VS (`Flock.versus`). */
export const HALL: Framing = { pitch: -0.1, aim: [0, 0.9, 0], focus: [ARENA.x, ARENA.y, ARENA.z] };

/** The face-off keeps a trace of the side and the height it was reached from. */
export function faceOff(round: number): Framing {
  const a = approach(round);
  return { yaw: (a.yaw ?? 0) * 0.3, pitch: (a.pitch ?? 0) * 0.25 };
}
/** While the numbers climb the camera drifts across to the other side and the lens closes in, slowly. */
export function counting(round: number): Framing {
  const a = approach(round);
  return { yaw: (a.yaw ?? 0) * -0.2, pitch: (a.pitch ?? 0) * 0.15, truck: [-Math.sign(a.yaw ?? 0) * 0.16, 0, 0], lens: 0.13 };
}
/** The totals are in and it is close, or the match hangs on it: one long breath before the blow. */
export const BREATH: Framing = { lens: 0.34, pitch: -0.02 };

/**
 * The charge, by clash level. In an ordinary round: low, off the striker's side, focus pulled to the one it strikes.
 * The blow that decides the match, and the captains', go in over the striker's shoulder: it fills a corner of the
 * frame, out of focus, and the one it is about to hit stands sharp across the gap.
 */
export function charge(sign: number, level: number): Framing {
  const target = at(sign);
  if (level === 0) return { yaw: -sign * 0.34, pitch: -0.08, aim: [sign * 0.36, -0.04, 0], lens: 0.07, focus: target, aperture: 1.3 };
  const big = level > 1;
  return {
    yaw: -sign * (big ? 0.5 : 0.46),
    pitch: -0.02,
    dolly: big ? 0.38 : 0.36,
    aim: [sign * (big ? 0.72 : 0.68), 0.38, 0],
    focus: target,
    aperture: big ? 2.3 : 2.1,
  };
}
/** The blow drags the lens along with it. */
export function struck(sign: number): Framing {
  return { yaw: sign * 0.07, aim: [sign * 0.18, 0.02, 0], dolly: 0.04 };
}
/** Thrown against the backboard: the lens goes after it. */
export function thrown(sign: number): Framing {
  return { yaw: -sign * 0.16, aim: [sign * 2.2, 0.3, -2.9], dolly: 0.2 };
}
/**
 * The loser breaks. The lens stays on the side it was struck from and goes in with the blow. Then it walks round the
 * pieces, so that the near ones cross the far ones; half way it comes to rest where they are all in line (`shatter`
 * scatters them along the lines of sight from there) and for an instant the picture is whole again, hanging in the
 * air. It walks on, and the picture falls apart. The lens turns about a point between the two slabs: both counters
 * keep their place in the frame.
 */
export function breaking(sign: number): Framing {
  return { yaw: -sign * 0.3, pitch: -0.07, truck: [sign * 0.5, 0, 0], focus: fallen(sign), aperture: 1.5 };
}
export function facing(sign: number): Framing {
  return { yaw: sign * 0.04, pitch: -0.05, truck: [sign * 0.56, 0.02, 0], lens: 0.06, focus: fallen(sign), aperture: 1.5 };
}
export function around(sign: number): Framing {
  return { yaw: sign * 0.36, pitch: -0.02, truck: [sign * 0.56, 0.03, 0], lens: 0.08, focus: fallen(sign), aperture: 1.7 };
}
/** Where the lens stands for a framing of the duel (`CameraRig.update`, steady hands). */
export function lensAt({ yaw = 0, pitch = 0, aim = [0, 0, 0], truck = [0, 0, 0], dolly = 0, lens = 0 }: Framing): THREE.Vector3 {
  const { pose } = resolvePose('showdown');
  const eye = new THREE.Vector3(...pose.position);
  const target = new THREE.Vector3(...pose.target);
  const from = new THREE.Spherical().setFromVector3(eye.sub(target));
  from.theta += yaw;
  from.phi -= pitch;
  const reach = (1 - dolly) * (1 + lens);
  // seen from the point it is aimed at, moved
  eye.setFromSpherical(from).sub(target.set(...aim)).multiplyScalar(reach).add(target);
  return eye.add(target.set(...pose.target)).add(target.set(...truck));
}
/** The pieces close up on the way home: the lens turns after them and looks down where they land (all the way, when the frame is narrow). */
export function homing(sign: number, seat: THREE.Vector3, aspect: number): Framing {
  const turn = aspect < 1 ? 0.8 : 0.4;
  return { yaw: sign * 0.26, pitch: 0.13, truck: [sign * 0.5, 0, 0], aim: [seat.x * turn, -0.4, seat.z * 0.3], dolly: -0.08, focus: [seat.x, 0.3, seat.z], aperture: 1.2 };
}
/**
 * Broken on the backboard: the lens draws back, the pieces come after it and hang right before it, over the counters and
 * beside the one that won: the beaten picture, a giant, in line for as long as the lens stands still. Then they rain.
 */
const under = (sign: number): Framing => ({ yaw: sign * 0.14, pitch: -0.12, aim: [sign * 1.1, 0.5, -1.4], dolly: -0.03, lens: 0.1 });
export function looming(sign: number): THREE.Vector3 {
  return new THREE.Vector3(sign * 0.125, 0.087, -0.988).multiplyScalar(4.5).add(lensAt(under(sign)));
}
export function raining(sign: number): Framing {
  const { x, y, z } = looming(sign);
  return { ...under(sign), focus: [x, y, z], aperture: 0.8 };
}
/** The one left standing, in focus. A heavy blow earns it more of the frame: the lens, not the dolly, so both counters stay. */
export function standing(sign: number, level: number): Framing {
  const winner = at(-sign);
  return level > 0
    ? { yaw: sign * 0.17, pitch: -0.05, aim: [-sign * 0.42, 0.02, 0.05], lens: 0.12, focus: winner, aperture: 1.4 }
    : { yaw: sign * 0.12, pitch: -0.03, aim: [-sign * 0.12, 0, 0], lens: 0.07, focus: winner, aperture: 1.25 };
}

/**
 * How unsteady the operator's hands are (`CameraRig.handheld`): still between rounds, a little while the numbers
 * climb, more when it is close, most when the match hangs on it.
 */
export const HANDS = { rise: 0.15, count: 0.3, tense: 0.6, decisive: 0.85, sudden: 0.75, after: 0.2 } as const;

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
  // the lens opened up: the slab alone, the vault behind it gone soft
  return { position: [eye.x, eye.y, eye.z], target: [at.x + gaze * room, at.y + 0.02, at.z], fov: FOV, fit: 0, aperture: 1.9 };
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
    aperture: 1.8,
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
