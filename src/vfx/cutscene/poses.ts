import { POSES, type CameraPose } from '../../engine/CameraRig';
import { PEDESTAL } from '../../engine/layout';

/**
 * Camera framings for mythic cutscenes, all built around the slab's hover point above the pedestal.
 *
 * World layout (units ≈ metres): the table top is at y ≈ 0, the pedestal disc top at y = 0.3, the revealed slab
 * hovers at (0, 1.42, −0.55), 1.0 wide × 1.6 tall. The game camera looks from +z towards −z; P1's slots are at
 * −x, P2's at +x (x ∈ ±7.6, z ∈ −2.4…+2.4); the architecture (pillars, light slits) stands behind, at −z.
 * Keep cameras above the table top (y > 0.25 over |x| < 8.6, z < 3.35) and inside the room (|x| < 12, z < 12).
 */

export type V3 = readonly [number, number, number];

/** Where the revealed slab hovers (its centre). */
export const SLAB_POINT: V3 = [PEDESTAL.x, PEDESTAL.slabY, PEDESTAL.z];
/** Centre of the pedestal disc top. */
export const PEDESTAL_POINT: V3 = [PEDESTAL.x, PEDESTAL.discTopY, PEDESTAL.z];

const DEG = Math.PI / 180;

export interface OrbitOptions {
  /** Degrees around the target: 0 = from the front (+z, the players' side), +90 = from P2's side (+x), −90 = P1's. */
  yaw?: number;
  /** Degrees above the target's horizon (negative = looking up from below). */
  pitch?: number;
  /** Distance from the target. */
  dist?: number;
  /** What the camera looks at (default: the slab's hover point). */
  target?: V3;
  /** Vertical field of view in degrees. */
  fov?: number;
}

/** A pose orbiting `target` (default the slab) at `yaw` / `pitch` / `dist`. */
export function orbit(o: OrbitOptions = {}): CameraPose {
  const t = o.target ?? SLAB_POINT;
  const yaw = (o.yaw ?? 0) * DEG;
  const pitch = (o.pitch ?? 4) * DEG;
  const d = o.dist ?? 4.2;
  return {
    position: [t[0] + Math.sin(yaw) * Math.cos(pitch) * d, t[1] + Math.sin(pitch) * d, t[2] + Math.cos(yaw) * Math.cos(pitch) * d],
    target: [t[0], t[1], t[2]],
    fov: o.fov ?? 40,
  };
}

/** Offset a pose's target and camera together (a truck / pedestal move). */
export function shift(p: CameraPose, dx = 0, dy = 0, dz = 0): CameraPose {
  return {
    position: [p.position[0] + dx, p.position[1] + dy, p.position[2] + dz],
    target: [p.target[0] + dx, p.target[1] + dy, p.target[2] + dz],
    fov: p.fov,
  };
}

/** The same pose `amount` of the way towards its target (0 = unchanged, 0.3 = 30 % closer), optionally re-lensed. */
export function dollyIn(p: CameraPose, amount: number, fov = p.fov): CameraPose {
  const k = amount;
  return {
    position: [
      p.position[0] + (p.target[0] - p.position[0]) * k,
      p.position[1] + (p.target[1] - p.position[1]) * k,
      p.position[2] + (p.target[2] - p.position[2]) * k,
    ],
    target: [...p.target] as [number, number, number],
    fov,
  };
}

/** Interpolate two poses (0 = a, 1 = b). */
export function lerpPose(a: CameraPose, b: CameraPose, t: number): CameraPose {
  const l = (x: number, y: number) => x + (y - x) * t;
  return {
    position: [l(a.position[0], b.position[0]), l(a.position[1], b.position[1]), l(a.position[2], b.position[2])],
    target: [l(a.target[0], b.target[0]), l(a.target[1], b.target[1]), l(a.target[2], b.target[2])],
    fov: l(a.fov, b.fov),
  };
}

/**
 * Ready-made framings (functions, so each call returns a fresh pose; pass overrides to adjust).
 * All of them are tested against the vault's geometry; vary yaw / pitch / dist freely within the comments' ranges.
 */
export const SHOT = {
  /** The director's mythic pose: the end frame every cutscene should land on (or near) before the settle. */
  mythic: (): CameraPose => ({ position: [...POSES.mythic.position], target: [...POSES.mythic.target], fov: POSES.mythic.fov }),
  /** Wide establishing shot of the whole vault from high and far (the table, both rows, the pillars). */
  establishing: (o: OrbitOptions = {}): CameraPose =>
    orbit({ yaw: 0, pitch: 24, dist: 11, fov: 42, target: [0, 0.9, -0.8], ...o }),
  /** Low hero angle: the camera near the table edge looking up at the slab (pitch −6…−18). */
  hero: (o: OrbitOptions = {}): CameraPose => orbit({ yaw: 0, pitch: -10, dist: 3.4, fov: 46, target: [0, 1.62, -0.55], ...o }),
  /** Medium close-up on the slab: the portrait and plaque fill the frame. */
  closeUp: (o: OrbitOptions = {}): CameraPose => orbit({ yaw: 0, pitch: 3, dist: 2.3, fov: 34, ...o }),
  /** Extreme close-up on a point of the slab face (local x, y in slab units, e.g. the portrait's eyes). */
  extreme: (local: readonly [number, number] = [0, 0.15], o: OrbitOptions = {}): CameraPose =>
    orbit({ yaw: 0, pitch: 2, dist: 1.05, fov: 24, target: [SLAB_POINT[0] + local[0], SLAB_POINT[1] + local[1], SLAB_POINT[2] + 0.06], ...o }),
  /** Profile from one side (yaw ±60…±85), slightly above. */
  profile: (side: -1 | 1 = 1, o: OrbitOptions = {}): CameraPose => orbit({ yaw: 74 * side, pitch: 5, dist: 3.6, fov: 38, ...o }),
  /** Worm's eye: from just above the pedestal looking up (things loom). */
  worm: (o: OrbitOptions = {}): CameraPose => orbit({ yaw: 12, pitch: -24, dist: 2.2, fov: 58, target: [0, 1.9, -0.55], ...o }),
  /** Top-down crane over the pedestal (pitch 62…82): rings, circles and floor effects read best. */
  crane: (o: OrbitOptions = {}): CameraPose => orbit({ yaw: 0, pitch: 72, dist: 6.4, fov: 46, target: [0, 0.3, -0.55], ...o }),
  /**
   * Over the shoulder of one player's row (side −1 = P1, +1 = P2): low over that side's slabs, looking at the
   * pedestal across the table — the table slabs in the foreground, the event in the back.
   */
  overTable: (side: -1 | 1 = -1, o: OrbitOptions = {}): CameraPose =>
    orbit({ yaw: 58 * side, pitch: 9, dist: 6.8, fov: 36, target: [0, 1.1, -0.6], ...o }),
  /** Looking up into the space above the pedestal (pillars of light, things descending from the dark). */
  sky: (o: OrbitOptions = {}): CameraPose => orbit({ yaw: 0, pitch: -32, dist: 4.4, fov: 52, target: [0, 3.6, -0.9], ...o }),
  /** Back of the vault: the camera behind the pedestal looking out at the players' side (yaw ≈ 180 ± 30). */
  reverse: (o: OrbitOptions = {}): CameraPose => orbit({ yaw: 180, pitch: 10, dist: 3.6, fov: 40, ...o }),
} as const;
