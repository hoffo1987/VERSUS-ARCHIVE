import type { Framing } from '../engine/CameraRig';
import type { EntranceArchetype, Rarity } from '../data/roster';

/** One move of the camera: from `at` (seconds into the choreography) it takes `to`, over `over` seconds. */
export interface ShotMove {
  at: number;
  /** left out on the last move: it lasts until the camera goes back to the table */
  over?: number;
  ease?: string;
  to: Framing;
}

export interface EntranceShot {
  /** where the camera arrives from the table, while the choreography begins */
  open: Framing;
  moves: readonly ShotMove[];
}

/**
 * How long the character is held once it stands on the pedestal, before the camera goes back to the table: the beat in
 * which the face is seen and the caption is read.
 */
export const HOLD: Record<Rarity, number> = { common: 0.34, rare: 0.42, epic: 0.55, mythic: 0 };

/**
 * The camera of the entrances. Each archetype has its own shot, cut on its own beats (the `T_…` of its choreography):
 * what is being filmed decides how. They depart from the `reveal` pose, so they hold on every form factor, and they
 * all end close to it, a little lower and nearer, where the caption can be read. A mythic has its own cutscene.
 */
export const ENTRANCE_SHOTS: Record<EntranceArchetype, EntranceShot> = {
  // the lens crosses the pedestal with the blade
  slash: {
    open: { yaw: 0.34, pitch: -0.12, roll: 0.06 },
    moves: [
      { at: 0.12, over: 0.36, ease: 'expo.out', to: { yaw: -0.2, pitch: -0.16, dolly: 0.04, roll: -0.03 } },
      { at: 0.5, ease: 'power2.out', to: { yaw: -0.09, pitch: -0.12, dolly: 0.07, roll: 0 } },
    ],
  },
  // from the floor, up at what is falling; it comes down with it
  impact: {
    open: { pitch: -0.3, aim: [0, 0.8, 0], dolly: 0.04 },
    moves: [
      { at: 0.2, over: 0.1, ease: 'power3.in', to: { pitch: -0.27, aim: [0, -0.1, 0], dolly: 0.09 } },
      { at: 0.56, ease: 'power2.out', to: { pitch: -0.14, dolly: 0.07 } },
    ],
  },
  // the feed drops frames: three wrong angles, then it locks
  glitch: {
    open: { yaw: 0.2, pitch: -0.05 },
    moves: [
      { at: 0.14, over: 0, to: { yaw: -0.18, pitch: -0.2, dolly: 0.12, roll: 0.05 } },
      { at: 0.31, over: 0, to: { yaw: 0.14, pitch: -0.02, dolly: -0.04, roll: -0.04 } },
      { at: 0.65, over: 0, to: { pitch: -0.12, dolly: 0.04, roll: 0 } },
      { at: 0.68, ease: 'power1.out', to: { pitch: -0.12, dolly: 0.075 } },
    ],
  },
  // low in the embers, rising with the fire
  flame: {
    open: { yaw: -0.24, pitch: -0.32, dolly: 0.06 },
    moves: [{ at: 0.16, ease: 'power2.inOut', to: { yaw: 0.07, pitch: -0.12, dolly: 0.07 } }],
  },
  // a slow track along the ice; the shatter throws the lens back
  frost: {
    open: { yaw: -0.3, pitch: -0.22 },
    moves: [
      { at: 0.1, over: 0.5, ease: 'none', to: { yaw: -0.17, pitch: -0.22, dolly: 0.07 } },
      { at: 0.61, over: 0.16, ease: 'expo.out', to: { yaw: -0.08, pitch: -0.15, dolly: -0.03 } },
      { at: 0.8, ease: 'power2.out', to: { yaw: 0, pitch: -0.12, dolly: 0.065 } },
    ],
  },
  // too close, in the dark, on the eyes; it backs away as the thing stands up
  shadow: {
    open: { pitch: -0.3, aim: [0, 0.15, 0], dolly: 0.28 },
    moves: [
      { at: 0.4, over: 0.5, ease: 'power3.out', to: { pitch: -0.16, dolly: 0 } },
      { at: 0.92, ease: 'power2.out', to: { pitch: -0.12, dolly: 0.06 } },
    ],
  },
  // up at the gate, around it in a long curve, down with the slab
  cosmic: {
    open: { yaw: -0.32, pitch: -0.32, aim: [0, 0.9, 0] },
    moves: [
      { at: 0.1, over: 0.68, ease: 'sine.inOut', to: { yaw: 0.02, pitch: -0.16 } },
      { at: 0.8, ease: 'power1.out', to: { yaw: 0.1, pitch: -0.12, dolly: 0.065 } },
    ],
  },
  // at the sky, then thrown down with the bolt
  lightning: {
    open: { pitch: -0.3, aim: [0, 1.2, 0], roll: -0.07 },
    moves: [
      { at: 0.13, over: 0.09, ease: 'power3.in', to: { pitch: -0.22, aim: [0, -0.06, 0], dolly: 0.1, roll: 0.05 } },
      { at: 0.34, ease: 'power2.out', to: { pitch: -0.12, dolly: 0.07, roll: 0 } },
    ],
  },
  // a crash zoom onto the splash page, and the spring back
  halftone: {
    open: { pitch: -0.1, dolly: -0.14 },
    moves: [
      { at: 0.1, over: 0.15, ease: 'power3.in', to: { pitch: -0.15, dolly: 0.17, roll: 0.045 } },
      { at: 0.36, over: 0.42, ease: 'back.out(1.7)', to: { pitch: -0.12, dolly: 0.035, roll: 0 } },
      { at: 0.8, ease: 'power1.out', to: { pitch: -0.12, dolly: 0.07 } },
    ],
  },
  // at the feet of it, drawn in while it charges; the burst blows the lens back
  aura: {
    open: { pitch: -0.34, dolly: 0 },
    moves: [
      { at: 0.06, over: 0.72, ease: 'power2.in', to: { pitch: -0.3, dolly: 0.17 } },
      { at: 0.79, over: 0.16, ease: 'expo.out', to: { pitch: -0.22, dolly: -0.05 } },
      { at: 0.98, ease: 'power2.out', to: { pitch: -0.12, dolly: 0.06 } },
    ],
  },
  // from the side, where nobody was looking
  stealth: {
    open: { yaw: 0.46, pitch: -0.28, dolly: 0.05 },
    moves: [
      { at: 0.12, over: 0.32, ease: 'power3.inOut', to: { yaw: 0.13, pitch: -0.16 } },
      { at: 0.46, ease: 'power2.out', to: { yaw: 0.02, pitch: -0.12, dolly: 0.07 } },
    ],
  },
  // a machine's own moves: one axis at a time, each to its stop
  mech: {
    open: { yaw: -0.32, pitch: 0.12 },
    moves: [
      { at: 0.05, over: 0.28, ease: 'none', to: { yaw: -0.32, pitch: -0.14 } },
      { at: 0.36, over: 0.14, ease: 'power2.inOut', to: { yaw: 0, pitch: -0.14 } },
      { at: 0.51, over: 0.05, ease: 'none', to: { pitch: -0.14, dolly: 0.09 } },
      { at: 0.9, ease: 'power2.out', to: { pitch: -0.12, dolly: 0.065 } },
    ],
  },
};
