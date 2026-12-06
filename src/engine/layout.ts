import * as THREE from 'three/webgpu';

/** World-space layout of the Monolith Table. 1 unit ≈ 10 cm. Table top at y = 0. */

export type PlayerId = 0 | 1;

export const PLAYER_COLORS: Record<PlayerId, string> = {
  0: '#E83828', // Vermiglio Tipografico
  1: '#1D5BFF', // Cobalto Elettrico
};

export const PLAYER_NAMES: Record<PlayerId, string> = { 0: 'P1', 1: 'P2' };

export const SLAB = { W: 1.0, H: 1.6, D: 0.12 } as const;

export const TABLE = {
  minX: -8.6,
  maxX: 8.6,
  minZ: -3.6,
  maxZ: 3.35,
  /** front chamfer starts at this z on the top surface */
  chamferZ: 2.95,
  chamferDrop: 0.4,
  bottomY: -1.15,
  floorY: -3.4,
} as const;

/** Raised travertine inlay height above the basalt. */
export const PANEL_TOP = 0.045;

export const PEDESTAL = {
  x: 0,
  z: -0.55,
  baseR: 1.3,
  discTopY: 0.3,
  /** Hover centre height of a revealed slab. */
  slabY: 1.42,
} as const;

const BACK_ROW_Z = -1.22;
const FRONT_ROW_Z = 1.12;
const COLS_BACK = [6.73, 5.31, 3.89, 2.47];
const COLS_FRONT = [6.02, 4.6, 3.18];

/** Resting centre of a slab lying in slot `index` (0..6) of `player`. */
export function slotCenter(player: PlayerId, index: number, out = new THREE.Vector3()): THREE.Vector3 {
  const sign = player === 0 ? -1 : 1;
  if (index < 4) out.set(sign * COLS_BACK[index]!, SLAB.D / 2, BACK_ROW_Z);
  else out.set(sign * COLS_FRONT[index - 4]!, SLAB.D / 2, FRONT_ROW_Z);
  return out;
}

/** Player inlay panel bounds (x0 < x1). */
export function panelBounds(player: PlayerId): { x0: number; x1: number; z0: number; z1: number } {
  const x0 = 1.72;
  const x1 = 7.62;
  return player === 0
    ? { x0: -x1, x1: -x0, z0: -2.42, z1: 2.42 }
    : { x0, x1, z0: -2.42, z1: 2.42 };
}

export const SLOT_WELL = { W: SLAB.W + 0.14, H: SLAB.H + 0.14 } as const;

/** Where the revealed slab hovers above the pedestal. */
export function pedestalAnchor(out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(PEDESTAL.x, PEDESTAL.slabY, PEDESTAL.z);
}

/** Showdown duel stage: slabs face each other above the table centre. */
export function duelAnchor(player: PlayerId, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(player === 0 ? -1.15 : 1.15, 1.35, 0.45);
}

/** Front-chamfer score LED position. */
export function scoreLedPosition(player: PlayerId, i: number, out = new THREE.Vector3()): THREE.Vector3 {
  const sign = player === 0 ? -1 : 1;
  const x = sign * (7.25 - i * 0.62);
  const t = 0.5;
  const z = TABLE.chamferZ + (TABLE.maxZ - TABLE.chamferZ) * t;
  const y = -TABLE.chamferDrop * t;
  return out.set(x, y, z);
}
