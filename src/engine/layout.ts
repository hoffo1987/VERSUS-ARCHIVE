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

/**
 * The stepped plinth the table stands on: its concrete body and the chassis foot it stands in (centred on x = 0, at
 * z). The cove strip runs round the body on the foot (front and sides); the floor paints the strip's light and the
 * foot's contact shadow from these (`floorMaterial`).
 */
export const PLINTH = {
  w: TABLE.maxX - TABLE.minX - 3.2,
  d: 3.4,
  z: -0.2,
  footW: TABLE.maxX - TABLE.minX - 2.4,
  footD: 4.1,
  footH: 0.18,
} as const;

/** The carriage comes out below the score. Solid limits shared by the
 * casting, the pocket doors, the linear slides and the touch controls. */
export const DRAWER = {
  w: 16.1, d: 1.98, shoe: 6.24,
  homeY: -1.104, homeZ: 0.88, openY: -0.97, openZ: TABLE.maxZ + 0.02, tilt: 0.3,
  hingeY: -0.424, recess: 0.777, ceiling: -0.954, bed: -1.608, sole: -1.687,
  gate: 2.958,
} as const;

/**
 * The backboard's housing behind the table (`ui/instruments/Backboard`): its foot, how far it leans back, its size and
 * the height of its middle along the lean. A slab knocked out of a duel is thrown against it (`engine/Physics`).
 */
export const BOARD = { y: 0.02, z: TABLE.minZ - 0.42, lean: THREE.MathUtils.degToRad(27), W: 16.6, H: 1.72, middle: 1.72 / 2 + 0.16 } as const;

/**
 * What is on the table's top beside decks and pedestal, shared by the scene and by what is engraved round it
 * (`tableGraphics`): world x, z of their middles, their plan.
 */
export const WORKS = {
  /** True top of the chassis (its extrusion's bevel grows it by 0.03). */
  top: 0.03,
  /** The etched centre plaque: a 16:9 plate between the pedestal and the front rail. */
  plaque: { w: 2.44, d: (2.44 * 9) / 16, z: 1.9 },
  /** Slatted vents behind the decks. */
  vent: { x: 6.3, z: -2.86, w: 1.5, d: 0.34, slats: 15 },
  /** Mechanical count of free wells behind each player's panel. */
  counter: { x: 3.64, z: -2.885, w: 3.146, d: 0.348 },
  /** Joint and register between the two rows of wells. */
  seamZ: 0.04,
  /** Optical centres. The engraved scale, the emitters and the floor all use these pitches. */
  turn: { w: 4.2, cells: 32 },
  meter: { w: 4.6, cells: 32, y: -0.56 },
  point: { x: 7.25, pitch: 0.62, w: 0.43, h: 0.115 },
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

/** Project the table onto the stereo field. Keep edge impacts audible in both ears. */
export function tablePan(x: number): number {
  return THREE.MathUtils.clamp(x / TABLE.maxX, -1, 1) * 0.78;
}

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

export const SLOT_WELL = { W: SLAB.W + 0.14, H: SLAB.H + 0.14, R: 0.106 } as const;

/** Repeated registration lamp beside each line of the printed index. */
export function registerPosition(player: PlayerId, index: number): { x: number; z: number } {
  const sign = player === 0 ? -1 : 1;
  return { x: sign * (panelBounds(1).x0 + 0.43) - 0.289, z: 0.52 + index * 0.205 };
}

/** Where the revealed slab hovers above the pedestal. */
export function pedestalAnchor(out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(PEDESTAL.x, PEDESTAL.slabY, PEDESTAL.z);
}

/*
 * Slab rest poses shared by the staging code (MatchDirector, EntranceDirector, Showdown, tableFx) and by the
 * HUD zone solver, which projects the same boxes to keep its panels off them. Change a value here and both follow.
 */

/** Pitch of a revealed slab at rest above the pedestal (end of every entrance), tilted towards the camera. */
export const REST_TILT = -0.12;

/**
 * Pitch of the slab presented on the pedestal while a player decides (tilted towards the overhead camera).
 * -0.8 ≈ square to the idle camera. Keep clear of ~-0.55…-0.72: there the glass mirrors the front fill light
 * straight into the lens (white veil + glare spot). The environment map (buildVaultEnvironment, materials.ts)
 * keeps that overhead-front mirror angle dark; its dim front fill panel is mirrored at a shallower ~-0.45…-0.52.
 */
const PRESENT_TILT = -0.82;
export const PRESENT_SCALE = 1.48;
/** Move towards the lens to leave the backboard clear. In portrait, screen up is +X and right is +Z. */
export function presentationPose(portrait: boolean) {
  const y = PEDESTAL.slabY + 0.18;
  return portrait
    ? { x: PEDESTAL.x - 0.48, y, z: PEDESTAL.z, rx: -Math.PI / 2, ry: -0.36, rz: -Math.PI / 2 }
    : { x: PEDESTAL.x, y, z: PEDESTAL.z + 0.65, rx: PRESENT_TILT, ry: 0, rz: 0 };
}
/** …and bobs by this much along its own up axis (body-local y, yoyo). */
export const PRESENT_BOB = 0.03;
/**
 * The presented slab leans towards the hovered slot (dx, dz = slot centre − pedestal anchor):
 * yaw = clamp(atan2(dx, reach) · yawGain, ±yawMax), pitch = PRESENT_TILT − dz · pitch, roll = −sign(dx) · roll,
 * drift x + dx · driftX, z + dz · driftZ.
 */
export const PRESENT_LEAN = { reach: 9, yawGain: 0.5, yawMax: 0.32, pitch: 0.028, roll: 0.035, driftX: 0.018, driftZ: 0.025 } as const;

/** Showdown: each duelling slab turns towards its rival by this yaw (P1 +FACE_YAW, P2 −FACE_YAW). */
export const FACE_YAW = 0.36;

/*
 * Showdown clash, as offsets from the duel anchors. `sign` is the direction of the charge along x
 * (+1 when P1 wins, −1 when P2 wins): the loser is thrown outwards along it, the winner recoils inwards along it.
 * x and yaw are multiplied by `sign`, roll by `−sign`; y, z and pitch are absolute offsets.
 */

/** Peak of the loser's knockback (0.24 s out, then it eases to `LOSER_REST`); `x` and `roll` are indexed by clash level 0 | 1 | 2. */
export const LOSER_KNOCK = { x: [0.9, 1.2, 1.6], y: 0.18, z: -0.25, pitch: -0.18, yaw: 0.75, roll: [0.38, 0.52, 0.7] } as const;
/** Where the loser comes to rest after the knockback (until both slabs fly back to their slots). */
export const LOSER_REST = { x: 0.42, y: -0.05, z: -0.1, pitch: -0.08, yaw: 0.25, roll: 0.12 } as const;
/** Where the winner comes to rest after the strike (its height, pitch and roll are those of its duel anchor pose). */
export const WINNER_REST = { x: 0.2, z: 0.08 } as const;

/**
 * Showdown duel stage: slabs face each other above the table centre, a step towards the lens. Their counters rise
 * in front of them, under their feet (`DuelCounters`), and the round's word is written in light over their heads
 * (`LightType`): the three are framed together by the `showdown` pose.
 */
export function duelAnchor(player: PlayerId, out = new THREE.Vector3()): THREE.Vector3 {
  return out.set(player === 0 ? -1.1 : 1.1, 1.4, 0.5);
}

/** Front-chamfer score LED position. */
export function scoreLedPosition(player: PlayerId, i: number, out = new THREE.Vector3()): THREE.Vector3 {
  const sign = player === 0 ? -1 : 1;
  const x = sign * (WORKS.point.x - i * WORKS.point.pitch);
  const t = 0.5;
  const z = TABLE.chamferZ + (TABLE.maxZ - TABLE.chamferZ) * t;
  const y = -TABLE.chamferDrop * t;
  return out.set(x, y, z);
}
