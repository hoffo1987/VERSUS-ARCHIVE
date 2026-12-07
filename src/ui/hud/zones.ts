import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { PARALLAX, poseProjection, type CameraRig, type PoseName } from '../../engine/CameraRig';
import {
  FACE_YAW,
  LOSER_KNOCK,
  LOSER_REST,
  PEDESTAL,
  PLAYER_NAMES,
  PRESENT_BOB,
  PRESENT_LEAN,
  PRESENT_LIFT,
  PRESENT_TILT,
  REST_TILT,
  SLAB,
  SLOT_WELL,
  TABLE,
  WINNER_REST,
  duelAnchor,
  panelBounds,
  pedestalAnchor,
  scoreLedPosition,
  slotCenter,
  type PlayerId,
} from '../../engine/layout';
import { RAIL_ASPECT } from '../../engine/textures';
import { formFactorFor } from '../../engine/formFactor';
import { setVar } from './dom';
import { AUDIT, auditRegistry } from './motion';
import type { HudPhase } from './types';

/**
 * ZoneSolver (docs/UI-DESIGN.md §3): the free bands of the screen, computed from the projection of the camera
 * pose the rig is GOING to (`CameraRig.onPose` + the pure `poseProjection`), never per frame.
 * - Target samples come from layout.ts (one geometry for the HUD and the audit: `targetSamples()`).
 * - Pointer parallax is solved three times (centred, (−x, +y), (+x, −y)) and united; breathing is in the guard.
 * - The result is written as px custom properties on #hud (`--z-*`, `--targa-h`, `--band-b-h`) only on change;
 *   tokens.css keeps the idle-pose fallbacks for when nothing is attached.
 */

/* ──────────────────────────────────────────────────────────────
   Grid metrics (tokens.css §3.1, mirrored in script)
   ────────────────────────────────────────────────────────────── */
export interface GridMetrics {
  /** layout unit: min(1vh, 0.5625vw) */
  u: number;
  /** 16:9 composition frame width and its left offset (21:9 centres it) */
  frameW: number;
  frameX: number;
  /** baseline and half baseline */
  bl: number;
  hb: number;
  /** screen margin, and the bottom one with the safe area */
  edge: number;
  edgeB: number;
  /** column gutter and column width of the 12-column frame */
  gut: number;
  col: number;
  span8: number;
  span4: number;
  /** clearance between panels and protected targets */
  guard: number;
  /** minimum hit target (44 on coarse pointers) */
  hit: number;
  /** Masthead height and its bottom edge */
  mastH: number;
  mastBot: number;
}

let safeProbe: HTMLElement | null = null;

/** env(safe-area-inset-bottom) in px, read from a hidden probe outside #hud (created once). */
function safeAreaBottom(): number {
  if (typeof document === 'undefined' || !document.body) return 0;
  if (!safeProbe) {
    safeProbe = document.createElement('div');
    safeProbe.setAttribute('aria-hidden', 'true');
    safeProbe.style.cssText =
      'position:fixed;left:0;bottom:0;width:0;height:0;visibility:hidden;pointer-events:none;' +
      'padding-bottom:env(safe-area-inset-bottom,0px)';
    document.body.appendChild(safeProbe);
  }
  return Number.parseFloat(getComputedStyle(safeProbe).paddingBottom) || 0;
}

const coarseQuery: MediaQueryList | null = typeof matchMedia === 'function' ? matchMedia('(pointer: coarse)') : null;

/** The grid tokens of tokens.css for a `w × h` viewport, in px. */
export function gridMetrics(w = innerWidth, h = innerHeight): GridMetrics {
  const u = Math.min(h / 100, (0.5625 * w) / 100);
  // phones (css/phone.css): the frame is the whole screen; portrait spans are the full width, landscape's
  // masthead is one hit tall
  const form = formFactorFor(w, h);
  const phone = form !== 'desktop';
  const frameW = phone ? w : Math.min(w, 177.78 * u);
  const frameX = phone ? 0 : (w - frameW) / 2;
  const bl = Math.max(4, 0.5556 * u);
  const edge = Math.max(12, 1.6667 * u);
  const gut = 2 * bl;
  const col = (frameW - 2 * edge - 11 * gut) / 12;
  const hit = coarseQuery?.matches ? 44 : 24;
  const mastH = form === 'phone-landscape' ? Math.max(40, hit) : Math.max(40, hit + 2 * bl, 5.5556 * u);
  const full = w - 2 * edge;
  return {
    u,
    frameW,
    frameX,
    bl,
    hb: bl / 2,
    edge,
    edgeB: Math.max(edge, safeAreaBottom()),
    gut,
    col,
    span8: form === 'phone-portrait' ? full : 8 * col + 7 * gut,
    span4: form === 'phone-portrait' ? full : 4 * col + 3 * gut,
    guard: Math.max(8, 1.2 * u),
    hit,
    mastH,
    mastBot: edge + mastH,
  };
}

/* ──────────────────────────────────────────────────────────────
   Target samples (§3.4): world points from layout.ts
   ────────────────────────────────────────────────────────────── */
/** Protection class of a target (§3.3): P0 = 0 px² of HUD, P1 = ≤ 5% of the target, soft = protected if it fits. */
export type TargetClass = 'p0' | 'p1' | 'soft';

/**
 * Ids: `slot.P1.0` … `slot.P2.6` (0-based slot index), `pedestal`, `slab.present`, `slab.rest`, `slab.mythic`,
 * `slab.title`, `duel.P1`, `duel.P2`, `rail` (score LEDs + turn bar), `decal.P1`, `decal.P2`.
 */
export interface TargetSample {
  id: string;
  cls: TargetClass;
  /** the target shapes the free bands (topEnd, bottom, lanes); P1 targets outside the band rule do not */
  band: boolean;
  /** world points whose projected bounding box is the target */
  points: readonly THREE.Vector3[];
  /** world points that only extend the TOP of the target (showdown charge margin and knockback peaks) */
  top?: readonly THREE.Vector3[];
}

/** Context of a phase: whose turn / swap it is, and which of their slots are free. */
export interface ZoneContext {
  /** player whose turn it is (turn, reveal, place) or who swaps (swap); `null` / omitted = unknown */
  player?: PlayerId | null;
  /** free slots (0-based) of `player` in the place phase; omitted = unknown */
  free?: readonly number[] | null;
}

/** Axis-aligned box in a body's local space. */
interface LocalBox {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

const SLAB_BOX: LocalBox = {
  x0: -SLAB.W / 2,
  x1: SLAB.W / 2,
  y0: -SLAB.H / 2,
  y1: SLAB.H / 2,
  z0: -SLAB.D / 2,
  z1: SLAB.D / 2,
};

const scaled = (b: LocalBox, k: number): LocalBox => ({
  x0: b.x0 * k,
  x1: b.x1 * k,
  y0: b.y0 * k,
  y1: b.y1 * k,
  z0: b.z0 * k,
  z1: b.z1 * k,
});
const inflated = (b: LocalBox, d: number): LocalBox => ({
  x0: b.x0 - d,
  x1: b.x1 + d,
  y0: b.y0 - d,
  y1: b.y1 + d,
  z0: b.z0 - d,
  z1: b.z1 + d,
});

/**
 * Push the corners of `box` placed at `pos` with Euler rotation `rot` (XYZ, three.js default) into `out`.
 * `topOnly` keeps the 4 corners of the top edge (local y1).
 */
function corners(out: THREE.Vector3[], pos: THREE.Vector3, rot: THREE.Euler, box: LocalBox, topOnly = false): void {
  const q = new THREE.Quaternion().setFromEuler(rot);
  const ys = topOnly ? [box.y1] : [box.y0, box.y1];
  for (const x of [box.x0, box.x1])
    for (const y of ys) for (const z of [box.z0, box.z1]) out.push(new THREE.Vector3(x, y, z).applyQuaternion(q).add(pos));
}

/** Corners of a world-aligned box. */
function aabb(out: THREE.Vector3[], x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
  for (const x of [x0, x1]) for (const y of [y0, y1]) for (const z of [z0, z1]) out.push(new THREE.Vector3(x, y, z));
}

/*
 * Scene geometry that layout.ts does not export (SceneManager): keep in step with it.
 * - Slot well: brass lip SLOT_WELL + 0.076 plus its 0.003 bevel (rim 0.041 around the well); engraved caption
 *   0.96 × 0.18 centred at z + H/2 + 0.14, so the slot reaches z + 1.10 towards the camera; y 0 … 0.2 covers the lip
 *   spring, the lying slab and its hover.
 * - Front console (buildFrontChamfer), rotated onto the chamfer, local y from the chamfer face with its 0.031 bevel
 *   lift included: per side a brass backing plate (LED span + 0.76 + 0.06) × 0.26 under the score lunettes, LED lenses
 *   on top at 0.063; the turn bar lunette (4.2 + 0.22) × 0.19, its centre clasp 0.21 deep reaching 0.067.
 * - Side decal 2.6 × (2.6 / RAIL_ASPECT) at (panel centre x, 0.0325, panel z1 + 0.27).
 * - Showdown wind-up (Showdown.ts): the winner backs off 0.34 outwards and 0.12 forwards, yaw +0.18, roll 0.16.
 */
const LIP_RIM = 0.041;
const CAPTION_REACH = SLOT_WELL.H / 2 + 0.14 + 0.09;
const SLOT_TOP_Y = 0.2;
const CONSOLE = { plateMargin: (0.76 + 0.06) / 2, plateD: 0.26, top: 0.067, barW: 4.2 + 0.22, barD: 0.21 } as const;
const DECAL = { w: 2.6, d: 2.6 / RAIL_ASPECT, y: 0.03, dz: 0.27 } as const;
const WIND_UP = { x: 0.34, z: 0.12, yaw: 0.18, roll: 0.16 } as const;
/**
 * Pedestal outline as rings [radius, y]: the basalt step (r baseR + 0.16, BASALT_TOP 0.03 … 0.072), the brass anchor
 * lugs and their bolts (r ≤ 1.44, y ≤ 0.135), the collar on the base (r baseR + 0.03, y 0.166), the caliper arms over
 * the gear (r 1.27, y 0.255) and the drum's brass bezel at the disc top.
 */
const PEDESTAL_RINGS: readonly (readonly [number, number])[] = [
  [PEDESTAL.baseR + 0.16, 0.03],
  [PEDESTAL.baseR + 0.16, 0.072],
  [1.44, 0.135],
  [PEDESTAL.baseR + 0.03, 0.166],
  [1.27, 0.255],
  [0.935, PEDESTAL.discTopY + 0.015],
];
const PEDESTAL_SAMPLES = 48;
/** Mythic cinema: the rest slab scaled by 25%. Title: the rest slab inflated by 0.2 u. */
const MYTHIC_SCALE = 1.25;
const TITLE_INFLATE = 0.2;

const slotId = (p: PlayerId, i: number): string => `slot.${PLAYER_NAMES[p]}.${i}`;
const SEATS: readonly PlayerId[] = [0, 1];
const SLOTS = [0, 1, 2, 3, 4, 5, 6] as const;

interface Geometry {
  points: THREE.Vector3[];
  top?: THREE.Vector3[];
}

let geometryCache: Map<string, Geometry> | null = null;

/** Every target's world geometry, built once (layout.ts is constant). */
function geometry(): Map<string, Geometry> {
  if (geometryCache) return geometryCache;
  const map = new Map<string, Geometry>();

  // slot wells (+ lip and caption)
  for (const p of SEATS)
    for (const i of SLOTS) {
      const c = slotCenter(p, i);
      const hx = SLOT_WELL.W / 2 + LIP_RIM;
      const pts: THREE.Vector3[] = [];
      aabb(pts, c.x - hx, c.x + hx, 0, SLOT_TOP_Y, c.z - SLOT_WELL.H / 2 - LIP_RIM, c.z + CAPTION_REACH);
      map.set(slotId(p, i), { points: pts });
    }

  // pedestal: foundation step, lugs, collar, calipers, drum (polygons circumscribing each ring)
  {
    const pts: THREE.Vector3[] = [];
    const out = 1 / Math.cos(Math.PI / PEDESTAL_SAMPLES);
    for (let k = 0; k < PEDESTAL_SAMPLES; k++) {
      const a = (k / PEDESTAL_SAMPLES) * Math.PI * 2;
      const cx = Math.cos(a) * out;
      const sz = Math.sin(a) * out;
      for (const [r, y] of PEDESTAL_RINGS) pts.push(new THREE.Vector3(PEDESTAL.x + cx * r, y, PEDESTAL.z + sz * r));
    }
    map.set('pedestal', { points: pts });
  }

  const anchor = pedestalAnchor();

  // the slab at rest above the pedestal (end of every entrance), mythic and title variants
  {
    const rest = new THREE.Euler(REST_TILT, 0, 0);
    const a: THREE.Vector3[] = [];
    corners(a, anchor, rest, SLAB_BOX);
    map.set('slab.rest', { points: a });
    const m: THREE.Vector3[] = [];
    corners(m, anchor, rest, scaled(SLAB_BOX, MYTHIC_SCALE));
    map.set('slab.mythic', { points: m });
    const t: THREE.Vector3[] = [];
    corners(t, anchor, rest, inflated(SLAB_BOX, TITLE_INFLATE));
    map.set('slab.title', { points: t });
  }

  // the presented slab: neutral, leaning towards each of the 14 slots, and at both yaw extremes; bob + hover in the box
  {
    const L = PRESENT_LEAN;
    const box: LocalBox = { ...SLAB_BOX, y1: SLAB_BOX.y1 + PRESENT_BOB, z1: SLAB_BOX.z1 + 0.06 };
    const pts: THREE.Vector3[] = [];
    const lifted = anchor.clone().setY(anchor.y + PRESENT_LIFT);
    corners(pts, lifted, new THREE.Euler(PRESENT_TILT, 0, 0), box);
    for (const yaw of [-L.yawMax, L.yawMax]) corners(pts, lifted, new THREE.Euler(PRESENT_TILT, yaw, 0), box);
    for (const p of SEATS)
      for (const i of SLOTS) {
        const c = slotCenter(p, i);
        const dx = c.x - anchor.x;
        const dz = c.z - anchor.z;
        const yaw = THREE.MathUtils.clamp(Math.atan2(dx, L.reach) * L.yawGain, -L.yawMax, L.yawMax);
        const rot = new THREE.Euler(PRESENT_TILT - dz * L.pitch, yaw, -Math.sign(dx) * L.roll);
        const pos = new THREE.Vector3(anchor.x + dx * L.driftX, anchor.y + PRESENT_LIFT, anchor.z + dz * L.driftZ);
        corners(pts, pos, rot, box);
      }
    map.set('slab.present', { points: pts });
  }

  // duel: rest, winner rest and loser rest; the charge margin (wind-up, knockback peaks) extends the top only
  for (const p of SEATS) {
    const at = duelAnchor(p);
    const yaw = p === 0 ? FACE_YAW : -FACE_YAW;
    const pts: THREE.Vector3[] = [];
    const top: THREE.Vector3[] = [];
    corners(pts, at, new THREE.Euler(0, yaw, 0), SLAB_BOX);
    // this slab wins: the charge runs towards the rival (sign +1 when P1 wins)
    const sw = p === 0 ? 1 : -1;
    corners(pts, at.clone().add(new THREE.Vector3(sw * WINNER_REST.x, 0, WINNER_REST.z)), new THREE.Euler(0, yaw, 0), SLAB_BOX);
    corners(
      top,
      at.clone().add(new THREE.Vector3(-sw * WIND_UP.x, 0, WIND_UP.z)),
      new THREE.Euler(0, yaw + sw * WIND_UP.yaw, sw * WIND_UP.roll),
      SLAB_BOX,
      true,
    );
    // this slab loses: thrown outwards along the rival's charge
    const sl = -sw;
    const LR = LOSER_REST;
    corners(
      pts,
      at.clone().add(new THREE.Vector3(sl * LR.x, LR.y, LR.z)),
      new THREE.Euler(LR.pitch, yaw + sl * LR.yaw, -sl * LR.roll),
      SLAB_BOX,
    );
    const K = LOSER_KNOCK;
    for (let level = 0; level < K.x.length; level++)
      corners(
        top,
        at.clone().add(new THREE.Vector3(sl * K.x[level]!, K.y, K.z)),
        new THREE.Euler(K.pitch, yaw + sl * K.yaw, -sl * K.roll[level]!),
        SLAB_BOX,
        true,
      );
    map.set(`duel.${PLAYER_NAMES[p]}`, { points: pts, top });
  }

  // front chamfer console: the two score plates + the turn bar lunette and clasp
  {
    const slope = Math.atan2(TABLE.chamferDrop, TABLE.maxZ - TABLE.chamferZ);
    const rot = new THREE.Euler(slope, 0, 0);
    const C = CONSOLE;
    const pts: THREE.Vector3[] = [];
    for (const p of SEATS) {
      const first = scoreLedPosition(p, 0);
      const last = scoreLedPosition(p, 6);
      const hw = Math.abs(first.x - last.x) / 2 + C.plateMargin;
      const plate: LocalBox = { x0: -hw, x1: hw, y0: 0, y1: C.top, z0: -C.plateD / 2, z1: C.plateD / 2 };
      corners(pts, first.clone().add(last).multiplyScalar(0.5), rot, plate);
    }
    const bar: LocalBox = { x0: -C.barW / 2, x1: C.barW / 2, y0: 0, y1: C.top, z0: -C.barD / 2, z1: C.barD / 2 };
    corners(pts, scoreLedPosition(0, 0).setX(0), rot, bar);
    map.set('rail', { points: pts });
  }

  // side decals in front of the panels
  for (const p of SEATS) {
    const b = panelBounds(p);
    const cx = (b.x0 + b.x1) / 2;
    const cz = b.z1 + DECAL.dz;
    const pts: THREE.Vector3[] = [];
    aabb(pts, cx - DECAL.w / 2, cx + DECAL.w / 2, DECAL.y, DECAL.y + 0.004, cz - DECAL.d / 2, cz + DECAL.d / 2);
    map.set(`decal.${PLAYER_NAMES[p]}`, { points: pts });
  }

  // table silhouette (not a target: it gives tableL / tableR)
  {
    const pts: THREE.Vector3[] = [];
    for (const x of [TABLE.minX, TABLE.maxX]) {
      pts.push(new THREE.Vector3(x, 0, TABLE.minZ), new THREE.Vector3(x, 0, TABLE.chamferZ));
      pts.push(new THREE.Vector3(x, -TABLE.chamferDrop, TABLE.maxZ), new THREE.Vector3(x, TABLE.bottomY, TABLE.maxZ));
    }
    map.set('table', { points: pts });
  }

  geometryCache = map;
  return map;
}

/** The phase a pause / notice sits on, from the pose under it (its targets keep the band, without P0). */
const POSE_PHASE: Readonly<Record<PoseName, Exclude<HudPhase, 'pause' | 'turn' | 'modifier'>>> = {
  title: 'title',
  idle: 'place',
  reveal: 'reveal',
  mythic: 'mythic',
  showdown: 'showdown',
  swap: 'swap',
  victory: 'victory',
  gallery: 'gallery',
};

/**
 * The protected targets of `phase` seen from `pose` (§3.3), with their class and whether they shape the bands.
 * `ctx` narrows the slots (whose turn, which are free); without it every slot is treated as the strictest case.
 * The same samples feed the solver and `ui-audit` (one geometry, §3.4).
 */
export function targetSamples(pose: PoseName, phase: HudPhase, ctx: ZoneContext = {}): TargetSample[] {
  const g = geometry();
  const out: TargetSample[] = [];
  const add = (id: string, cls: TargetClass, band: boolean): void => {
    const geo = g.get(id);
    if (!geo) return;
    out.push(geo.top ? { id, cls, band, points: geo.points, top: geo.top } : { id, cls, band, points: geo.points });
  };
  const slots = (p: PlayerId, cls: TargetClass, band: boolean, only?: (i: number) => boolean): void => {
    for (const i of SLOTS) if (!only || only(i)) add(slotId(p, i), cls, band);
  };
  const player = ctx.player ?? null;

  switch (phase) {
    case 'title':
      add('slab.title', 'p0', true);
      break;
    case 'modifier':
      add('pedestal', 'p0', true);
      for (const p of SEATS) slots(p, 'p1', true);
      add('rail', 'soft', false);
      break;
    case 'turn':
    case 'reveal':
      add('pedestal', 'p0', true);
      add('slab.rest', 'p0', true);
      // the turn Targa lives idle → reveal: in idle the presented slab bounds it (§3.2 «idle ∩ reveal»)
      if (phase === 'turn' && pose !== 'reveal') add('slab.present', 'p0', true);
      for (const p of SEATS) if (player === null || p === player) slots(p, 'p1', false);
      break;
    case 'mythic':
      add('slab.mythic', 'p0', true);
      break;
    case 'place': {
      add('pedestal', 'p0', true);
      add('slab.present', 'p0', true);
      const free = ctx.free ? new Set(ctx.free) : null;
      for (const p of SEATS) {
        if (player === null || free === null) slots(p, 'p0', true);
        else if (p === player) {
          slots(p, 'p0', true, (i) => free.has(i));
          slots(p, 'p1', true, (i) => !free.has(i));
        } else slots(p, 'p1', true);
      }
      for (const p of SEATS) add(`decal.${PLAYER_NAMES[p]}`, 'p1', false);
      add('rail', 'soft', false);
      break;
    }
    case 'swap':
      for (const p of SEATS) slots(p, player === null || p === player ? 'p0' : 'p1', true);
      add('pedestal', 'p1', true);
      add('rail', 'soft', false);
      break;
    case 'showdown':
      for (const p of SEATS) add(`duel.${PLAYER_NAMES[p]}`, 'p0', true);
      for (const p of SEATS) slots(p, 'p1', false);
      break;
    case 'victory':
      for (const p of SEATS) slots(p, 'p0', true);
      add('pedestal', 'p0', true);
      add('rail', 'soft', false);
      break;
    case 'gallery':
      add('slab.rest', 'p0', true);
      add('pedestal', 'p0', true);
      break;
    case 'pause':
      // input is blocked: nothing is P0, but the sheet keeps the low band of the phase underneath
      for (const s of targetSamples(pose, POSE_PHASE[pose], ctx)) if (s.band) out.push({ ...s, cls: 'p1' });
      break;
  }
  return out;
}

/* ──────────────────────────────────────────────────────────────
   Projection
   ────────────────────────────────────────────────────────────── */
/** A screen rectangle in CSS px (raw: no guard). */
export interface Rect {
  id: string;
  /** pose it was projected from (the turn phase unites idle and reveal) */
  pose: PoseName;
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Bounds {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const emptyBounds = (): Bounds => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
const tmpV = new THREE.Vector3();

/** Grow `b` with the screen projection of `pts` (points behind the camera are skipped). Returns `b`. */
function projectInto(
  b: Bounds,
  cam: THREE.PerspectiveCamera,
  pts: readonly THREE.Vector3[],
  w: number,
  h: number,
  shiftPx: number,
  yOnly = false,
): Bounds {
  for (const p of pts) {
    tmpV.copy(p).applyMatrix4(cam.matrixWorldInverse);
    if (tmpV.z > -cam.near) continue;
    tmpV.applyMatrix4(cam.projectionMatrix);
    const y = ((1 - tmpV.y) / 2) * h;
    if (y < b.y0) b.y0 = y;
    if (yOnly) continue;
    const x = ((tmpV.x + 1) / 2) * w + shiftPx;
    if (x < b.x0) b.x0 = x;
    if (x > b.x1) b.x1 = x;
    if (y > b.y1) b.y1 = y;
  }
  return b;
}

/** Clip to the viewport; `null` when nothing of it is on screen. */
function clip(b: Bounds, w: number, h: number): Bounds | null {
  if (!(b.x1 > b.x0) || !(b.y1 > b.y0)) return null;
  const c = { x0: Math.max(0, b.x0), y0: Math.max(0, b.y0), x1: Math.min(w, b.x1), y1: Math.min(h, b.y1) };
  return c.x1 > c.x0 && c.y1 > c.y0 ? c : null;
}

const PARALLAX_OFFSETS: readonly { x: number; y: number }[] = [
  { x: 0, y: 0 },
  { x: -PARALLAX.x, y: PARALLAX.y },
  { x: PARALLAX.x, y: -PARALLAX.y },
];

const poseCams = PARALLAX_OFFSETS.map(() => new THREE.PerspectiveCamera());

/** Screen bounds of a sample in a pose at rest, united over the three parallax extremes (unclipped). */
function projectPose(pose: PoseName, w: number, h: number, shift: number, s: Pick<TargetSample, 'points' | 'top'>): Bounds {
  const b = emptyBounds();
  const form = formFactorFor(w, h);
  PARALLAX_OFFSETS.forEach((par, k) => {
    const cam = poseProjection(pose, w / h, poseCams[k]!, par, form);
    projectInto(b, cam, s.points, w, h, shift * w);
    if (s.top) projectInto(b, cam, s.top, w, h, shift * w, true);
  });
  return b;
}

const toRectOf = (id: string, pose: PoseName, b: Bounds): Rect => ({ id, pose, x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 });

/* ──────────────────────────────────────────────────────────────
   Zones
   ────────────────────────────────────────────────────────────── */
export interface Zones {
  /** pose the zones were solved for (the destination of the camera move) */
  pose: PoseName;
  phase: HudPhase;
  w: number;
  h: number;
  /** bottom of the free high band (Targa) */
  topEnd: number;
  /** top of the free low band with the soft targets released / protected */
  botHard: number;
  botSoft: number;
  /** the one in force (`--z-bot`) */
  bot: number;
  /** free side lanes: x < laneL and x > laneR */
  laneL: number;
  laneR: number;
  /** horizontal extent of the table on screen (clamped to the viewport) */
  tableL: number;
  tableR: number;
  /** height available to the Targa (from under the Masthead, or from `edge` when the Masthead is hidden) */
  targaH: number;
  /** height of the low band in force */
  bandBH: number;
  /** clearance used around the targets */
  guard: number;
  metrics: GridMetrics;
  /** projected targets by class (raw rectangles, clipped to the viewport) */
  p0: Rect[];
  p1: Rect[];
  soft: Rect[];
}

/** Default pose of each phase (when nothing reports one). */
export const PHASE_POSE: Readonly<Record<HudPhase, PoseName>> = {
  title: 'title',
  modifier: 'idle',
  turn: 'idle',
  reveal: 'reveal',
  mythic: 'mythic',
  place: 'idle',
  swap: 'swap',
  showdown: 'showdown',
  victory: 'victory',
  gallery: 'gallery',
  pause: 'idle',
};

/**
 * The pose an HUD call implies, for when no rig is attached (§3.4 «Senza attach»). `null` = the call says nothing
 * about the camera.
 */
export function deducePose(call: string, mythic = false): PoseName | null {
  switch (call) {
    case 'matchStart':
    case 'showModifier':
    case 'dossier':
      return 'idle';
    case 'revealStart':
      return mythic ? 'mythic' : 'reveal';
    case 'swapIntro':
      return 'swap';
    case 'showdownStart':
      return 'showdown';
    case 'victory':
      return 'victory';
    case 'openGallery':
      return 'gallery';
    case 'showTitle':
      return 'title';
    default:
      return null;
  }
}

/** Phases where the Masthead is hidden and the Targa starts at `edge`. */
const MAST_HIDDEN: ReadonlySet<HudPhase> = new Set<HudPhase>(['title', 'mythic', 'victory', 'gallery']);

const CSS_VARS = [
  ['--z-top-end', 'topEnd'],
  ['--z-bot-hard', 'botHard'],
  ['--z-bot-soft', 'botSoft'],
  ['--z-bot', 'bot'],
  ['--z-lane-l', 'laneL'],
  ['--z-lane-r', 'laneR'],
  ['--z-table-l', 'tableL'],
  ['--z-table-r', 'tableR'],
  ['--targa-h', 'targaH'],
  ['--band-b-h', 'bandBH'],
] as const satisfies readonly (readonly [string, keyof Zones])[];

/** Delay of the coverage assertion after a phase change (§3.4). */
const COVERAGE_CHECK_S = 0.6;
const DEV: boolean = import.meta.env.DEV;

export class ZoneSolver {
  private readonly root: HTMLElement | null;
  private pose: PoseName = 'title';
  private phase: HudPhase = 'title';
  private ctx: ZoneContext = {};
  private occupantH: number | null = null;
  private softReleased = false;
  private shiftOverride: number | null = null;
  private rig: CameraRig | null = null;
  private unsubRig: (() => void) | null = null;
  private last: Zones | null = null;
  private readonly cache = new Map<string, Bounds | null>();
  private readonly listeners = new Set<(z: Zones) => void>();
  /** start (GSAP global time, s) and duration of the camera move to the current pose */
  private arrival = { at: 0, duration: 0 };
  private resizeTimer: ReturnType<typeof setTimeout> | null = null;
  private coverageTimer: ReturnType<typeof setTimeout> | null = null;
  private poseCheckTimer: ReturnType<typeof setTimeout> | null = null;
  private panels: (() => Iterable<Element>) | null = null;
  private readonly onResize = (): void => {
    if (this.resizeTimer !== null) clearTimeout(this.resizeTimer);
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      void document.fonts.ready.then(() => this.refresh());
    }, 100);
  };

  constructor(root: HTMLElement | null = typeof document === 'undefined' ? null : document.getElementById('hud')) {
    this.root = root;
    if (typeof window !== 'undefined') window.addEventListener('resize', this.onResize);
  }

  /**
   * Solve the zones of `phase` with the camera at rest in `pose`, for a `w × h` viewport (pure: writes nothing).
   * Uses the solver's context, band-occupant height, soft release and lens shift.
   */
  solve(pose: PoseName, phase: HudPhase, w = innerWidth, h = innerHeight): Zones {
    const m = gridMetrics(w, h);
    const guard = m.guard;
    const shift = this.shiftOverride ?? this.rig?.lensShift ?? 0;
    const poses: PoseName[] = phase === 'turn' ? ['idle', 'reveal'] : [pose];
    const p0: Rect[] = [];
    const p1: Rect[] = [];
    const soft: Rect[] = [];
    let topEnd = Infinity;
    let botHard = -Infinity;
    let softBot = -Infinity;
    let laneL = Infinity;
    let laneR = -Infinity;
    let tableL = Infinity;
    let tableR = -Infinity;
    let banded = false;

    for (const ps of poses) {
      for (const s of targetSamples(ps, phase, this.ctx)) {
        const b = this.project(ps, w, h, shift, s);
        if (!b) continue;
        const r = toRectOf(s.id, ps, b);
        (s.cls === 'p0' ? p0 : s.cls === 'p1' ? p1 : soft).push(r);
        if (s.cls === 'soft') softBot = Math.max(softBot, b.y1);
        else if (s.band) {
          banded = true;
          topEnd = Math.min(topEnd, b.y0);
          botHard = Math.max(botHard, b.y1);
          laneL = Math.min(laneL, b.x0);
          laneR = Math.max(laneR, b.x1);
        }
      }
      const table = this.project(ps, w, h, shift, { id: 'table', points: geometry().get('table')!.points });
      if (table) {
        tableL = Math.min(tableL, table.x0);
        tableR = Math.max(tableR, table.x1);
      }
    }

    // fallbacks of tokens.css (idle pose) when nothing banded is on screen
    const cx = w / 2;
    const cy = h / 2;
    const u = m.u;
    const clampY = (v: number): number => Math.min(h, Math.max(0, v));
    const clampX = (v: number): number => Math.min(w, Math.max(0, v));
    const top = clampY(banded ? Math.floor(topEnd - guard) : cy - 27.2 * u - guard);
    const hard = clampY(banded ? Math.ceil(botHard + guard) : cy + 14.6 * u + guard);
    const softEdge = Number.isFinite(softBot) ? clampY(Math.ceil(softBot + guard)) : banded ? hard : clampY(cy + 25 * u + guard);
    const botSoft = Math.max(hard, softEdge);
    const released =
      this.softReleased ||
      phase === 'swap' ||
      (this.occupantH !== null && this.occupantH > h - m.edgeB - botSoft);
    const bot = released ? hard : botSoft;
    const lanes = banded
      ? { l: clampX(Math.floor(laneL - guard)), r: clampX(Math.ceil(laneR + guard)) }
      : { l: clampX(cx - 69.2 * u - guard), r: clampX(cx + 69.2 * u + guard) };
    const tables = Number.isFinite(tableL)
      ? { l: clampX(Math.floor(tableL)), r: clampX(Math.ceil(tableR)) }
      : { l: clampX(cx - 91.9 * u), r: clampX(cx + 91.9 * u) };
    const targaTop = MAST_HIDDEN.has(phase) ? m.edge : m.mastBot + m.gut;

    return {
      pose,
      phase,
      w,
      h,
      topEnd: top,
      botHard: hard,
      botSoft,
      bot,
      laneL: lanes.l,
      laneR: lanes.r,
      tableL: tables.l,
      tableR: tables.r,
      targaH: Math.max(0, top - targaTop),
      bandBH: Math.max(0, h - m.edgeB - bot),
      guard,
      metrics: m,
      p0,
      p1,
      soft,
    };
  }

  /** Write the zones as px custom properties on #hud (only those that changed) and `data-pose` on it. */
  apply(z: Zones): void {
    const root = this.root;
    if (!root) return;
    for (const [name, key] of CSS_VARS) setVar(root, name, `${Math.round(z[key])}px`);
    if (root.dataset.pose !== z.pose) root.dataset.pose = z.pose;
  }

  /** The zones in force (solved now if nothing was applied yet). Exposed as `__VA.hud.zones()` for the audit. */
  debug(): Zones {
    return this.last ?? this.solve(this.pose, this.phase);
  }

  /** The target samples of the current phase and context (the turn phase unites its idle and reveal sets). */
  samples(): TargetSample[] {
    const poses: PoseName[] = this.phase === 'turn' ? ['idle', 'reveal'] : [this.pose];
    const byId = new Map<string, TargetSample>();
    for (const ps of poses) for (const s of targetSamples(ps, this.phase, this.ctx)) if (!byId.has(s.id)) byId.set(s.id, s);
    return [...byId.values()];
  }

  /**
   * Follow the rig: every `onPose` solves for the destination pose at once (the low band is in place while the
   * camera travels). Returns the unsubscribe function (also called by `dispose()`).
   */
  attach(rig: CameraRig): () => void {
    this.unsubRig?.();
    this.rig = rig;
    this.pose = rig.current;
    const off = rig.onPose((pose, duration) => {
      this.pose = pose;
      this.arrival = { at: gsap.globalTimeline.time(), duration };
      this.refresh();
    });
    this.unsubRig = () => {
      off();
      if (this.rig === rig) this.rig = null;
      this.unsubRig = null;
    };
    this.refresh();
    return this.unsubRig;
  }

  /**
   * The current HUD phase (and its context: whose turn, free slots; omitted = keep the previous one).
   * A new phase protects the soft targets again (`releaseSoft` is per phase).
   */
  setPhase(phase: HudPhase, ctx?: ZoneContext): void {
    const changed = phase !== this.phase;
    this.phase = phase;
    if (changed) this.softReleased = false;
    if (ctx) this.ctx = { ...ctx };
    this.refresh();
    if (changed) this.scheduleCoverage();
  }

  /** Context only (e.g. the free slots after a placement). */
  setContext(ctx: ZoneContext): void {
    this.ctx = { ...ctx };
    this.refresh();
  }

  /**
   * An HUD call that implies a camera pose (§3.4 table). Without a rig it sets the pose; with a rig it only
   * checks, in development and audit runs, that the rig went there (`rig.current` after 0.3 s).
   */
  notePose(call: string, mythic = false): void {
    const pose = deducePose(call, mythic);
    if (!pose) return;
    if (!this.rig) {
      if (pose !== this.pose) {
        this.pose = pose;
        this.arrival = { at: gsap.globalTimeline.time(), duration: 0 };
        this.refresh();
      }
      return;
    }
    if (!(DEV || AUDIT)) return;
    if (this.poseCheckTimer !== null) clearTimeout(this.poseCheckTimer);
    const rig = this.rig;
    this.poseCheckTimer = setTimeout(() => {
      this.poseCheckTimer = null;
      if (rig.current !== pose) console.warn('[hud] posa dedotta', pose, '≠ rig', rig.current, `(${call})`);
    }, 300);
  }

  /** Natural height of the low-band occupant (`null` = none): above the soft band, the rail is released (§3.6.1). */
  setOccupant(height: number | null): void {
    if (height === this.occupantH) return;
    this.occupantH = height;
    this.refresh();
  }

  /** Release (or protect again) the soft targets, e.g. the rail after the victory LED wave. */
  releaseSoft(on: boolean): void {
    if (on === this.softReleased) return;
    this.softReleased = on;
    this.refresh();
  }

  /** Force a lens shift (fraction of the width, gallery); `null` = follow `rig.lensShift`. */
  setLensShift(shift: number | null): void {
    if (shift === this.shiftOverride) return;
    this.shiftOverride = shift;
    this.refresh();
  }

  /** Solve for the current pose / phase and apply; listeners hear about real changes. */
  refresh(): void {
    if (typeof innerWidth === 'undefined') return;
    const z = this.solve(this.pose, this.phase);
    const prev = this.last;
    this.last = z;
    this.apply(z);
    if (prev && sameZones(prev, z)) return;
    for (const cb of [...this.listeners]) {
      try {
        cb(z);
      } catch (err) {
        console.error('[hud] zones listener failed', err);
      }
    }
  }

  /** Listen to zone changes. Returns the unsubscribe function. */
  onChange(cb: (z: Zones) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  /**
   * Run `fn` once the camera move to the current pose has passed `fraction` (0–1) of its duration, on the GSAP
   * clock (the Scheda enters at 60% of the tween to idle, §3.4); at once if the camera is already there.
   * Returns a cancel function.
   */
  afterArrival(fraction: number, fn: () => void): () => void {
    const due = this.arrival.at + this.arrival.duration * Math.min(1, Math.max(0, fraction));
    const wait = due - gsap.globalTimeline.time();
    if (wait <= 0) {
      fn();
      return () => undefined;
    }
    const call = gsap.delayedCall(wait, fn);
    return () => {
      call.kill();
    };
  }

  /** Seconds left before the camera reaches the current pose (0 when it is there). */
  get arrivalLeft(): number {
    return Math.max(0, this.arrival.at + this.arrival.duration - gsap.globalTimeline.time());
  }

  /**
   * P0 rectangles of the current phase seen by the LIVE camera (breathing, parallax, lens shift as they are now).
   * Empty without a rig. For the coverage assertion and the audit.
   */
  liveRects(): Rect[] {
    const rig = this.rig;
    if (!rig || typeof innerWidth === 'undefined') return [];
    const cam = rig.camera;
    cam.updateMatrixWorld();
    const w = innerWidth;
    const h = innerHeight;
    const out: Rect[] = [];
    for (const s of targetSamples(rig.current, this.phase, this.ctx)) {
      if (s.cls !== 'p0') continue;
      const b = emptyBounds();
      projectInto(b, cam, s.points, w, h, 0);
      if (s.top) projectInto(b, cam, s.top, w, h, 0, true);
      const c = clip(b, w, h);
      if (c) out.push(toRectOf(s.id, rig.current, c));
    }
    return out;
  }

  /**
   * Compare the visible panels with the live P0 targets; every overlap is warned as
   * `[hud] copre P0 <panel> <target> <px²>` and returned.
   */
  assertCoverage(panels: Iterable<Element>): { panel: string; target: string; px2: number }[] {
    const targets = this.liveRects();
    const hits: { panel: string; target: string; px2: number }[] = [];
    if (!targets.length) return hits;
    for (const el of panels) {
      if (!isShown(el)) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const name = describe(el);
      for (const t of targets) {
        const px2 = Math.round(rectOverlap(toRect(r), t));
        if (px2 > 0) {
          hits.push({ panel: name, target: t.id, px2 });
          console.warn('[hud] copre P0', name, t.id, px2);
        }
      }
    }
    return hits;
  }

  /** The measured panels (for the coverage assertion 0.6 s after each phase change, in development and audit runs). */
  setPanels(getter: (() => Iterable<Element>) | null): void {
    this.panels = getter;
  }

  dispose(): void {
    this.unsubRig?.();
    if (typeof window !== 'undefined') window.removeEventListener('resize', this.onResize);
    for (const t of [this.resizeTimer, this.coverageTimer, this.poseCheckTimer]) if (t !== null) clearTimeout(t);
    this.resizeTimer = this.coverageTimer = this.poseCheckTimer = null;
    this.listeners.clear();
    this.cache.clear();
    this.panels = null;
  }

  /** Projected bounds of a sample in a pose, cached on (pose, w, h, lens shift, target). */
  private project(pose: PoseName, w: number, h: number, shift: number, s: Pick<TargetSample, 'id' | 'points' | 'top'>): Bounds | null {
    const key = `${pose}|${w}|${h}|${shift.toFixed(4)}|${s.id}`;
    if (this.cache.has(key)) return this.cache.get(key)!;
    if (this.cache.size > 400) this.cache.clear();
    const b = clip(projectPose(pose, w, h, shift, s), w, h);
    this.cache.set(key, b);
    return b;
  }

  private scheduleCoverage(): void {
    if (!(DEV || AUDIT) || !this.panels) return;
    if (this.coverageTimer !== null) clearTimeout(this.coverageTimer);
    this.coverageTimer = setTimeout(() => {
      this.coverageTimer = null;
      const panels = this.panels?.();
      if (panels) this.assertCoverage(panels);
    }, COVERAGE_CHECK_S * 1000);
  }
}

function sameZones(a: Zones, b: Zones): boolean {
  if (a.pose !== b.pose || a.phase !== b.phase || a.w !== b.w || a.h !== b.h) return false;
  for (const [, key] of CSS_VARS) if (Math.round(a[key]) !== Math.round(b[key])) return false;
  return a.p0.length === b.p0.length && a.p1.length === b.p1.length && a.soft.length === b.soft.length;
}

function isShown(el: Element): boolean {
  if (el.closest('.va-hidden, .va-gone, [inert]')) return false;
  const c = (el as Element & { checkVisibility?: (o?: object) => boolean }).checkVisibility;
  return c ? c.call(el, { checkOpacity: true, checkVisibilityCSS: true }) : true;
}

function describe(el: Element): string {
  const cls = [...el.classList].find((c) => c.startsWith('va-')) ?? el.localName;
  return el.id ? `#${el.id}` : `.${cls}`;
}

/* ──────────────────────────────────────────────────────────────
   Degradation helpers (§3.6)
   ────────────────────────────────────────────────────────────── */
/** Natural heights of the Targa levels, measured on hidden variants. */
export interface TargaHeights {
  /** kicker + title-l (+ description only if it fits) */
  l1: number;
  /** «kicker · title» on one line */
  l2: number;
}

/** Targa level for the available height (§3.6.2): 1 if L1 fits, 2 if L2 fits, else 3 (text goes to the rail label). */
export function targaLevel(avail: number, heights: TargaHeights): 1 | 2 | 3 {
  if (avail >= heights.l1) return 1;
  if (avail >= heights.l2) return 2;
  return 3;
}

/**
 * Natural height of a laid-out element in px (its box or its content, whichever is taller). Works on panels hidden
 * with `.va-hidden` (visibility, still laid out); returns 0 for `display: none`.
 */
export function naturalHeight(el: HTMLElement): number {
  return Math.ceil(Math.max(el.getBoundingClientRect().height, el.scrollHeight));
}

/** Measure the two Targa variants once the fonts are in (§3.6.2). */
export async function measureTargaLevels(l1El: HTMLElement, l2El: HTMLElement): Promise<TargaHeights> {
  await document.fonts.ready;
  return { l1: naturalHeight(l1El), l2: naturalHeight(l2El) };
}

/** Ink coverage target in decision states (the px² budget of the density rule) and the gate ceiling. */
export const COVERAGE_TARGET = 0.165;
export const COVERAGE_CAP = 0.18;

/**
 * px² left to the Scheda in a `w × h` viewport (§3.6.3): `0.165 · W · H − Masthead − corners − net line`,
 * the three given as the areas of their real rectangles (0 when hidden).
 */
export function densityBudget(w: number, h: number, used: { mast: number; corners: number; net: number }): number {
  return COVERAGE_TARGET * w * h - used.mast - used.corners - used.net;
}

/**
 * Density of the Scheda (§3.6.3): `compact` when its natural area exceeds the budget, or when its content
 * overflows the low band (`scrollHeight > --band-b-h`).
 */
export function density(o: { naturalArea: number; budget: number; scrollHeight?: number; bandH?: number }): 'full' | 'compact' {
  if (o.naturalArea > o.budget) return 'compact';
  if (o.scrollHeight !== undefined && o.bandH !== undefined && o.scrollHeight > o.bandH) return 'compact';
  return 'full';
}

/** Minimum outer lane and viewport height for the persistent Squadra lanes (§3.6.4; today only 3440×1440). */
const LANE_MIN = 280;
const LANE_MIN_H = 900;

/**
 * The outer lanes for the persistent Squadra (`lanes` variant), or `null` when they are too narrow.
 * Pass the idle solution (the lanes the slots leave free): `solver.solve('idle', 'place')`.
 */
export function teamLanes(z: Zones): { left: [number, number]; right: [number, number] } | null {
  const e = z.metrics.edge;
  if (z.h < LANE_MIN_H || z.laneL < LANE_MIN || z.w - z.laneR < LANE_MIN) return null;
  return { left: [e, z.laneL], right: [z.laneR, z.w - e] };
}

/** Overlap area of two rectangles in px². */
export function rectOverlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** `{x, y, w, h}` of a DOMRect. */
export const toRect = (r: DOMRectReadOnly): { x: number; y: number; w: number; h: number } => ({
  x: r.left,
  y: r.top,
  w: r.width,
  h: r.height,
});

/* ──────────────────────────────────────────────────────────────
   Audit: __VA.hud.zones()
   ────────────────────────────────────────────────────────────── */
export interface ZonesSnapshot {
  pose: PoseName;
  phase: HudPhase;
  w: number;
  h: number;
  topEnd: number;
  botHard: number;
  botSoft: number;
  bot: number;
  laneL: number;
  laneR: number;
  tableL: number;
  tableR: number;
  targaH: number;
  bandBH: number;
  guard: number;
  p0: Rect[];
  p1: Rect[];
  soft: Rect[];
  /** with `{ samples: true }`: the world samples of the phase (one geometry for `ui-audit`) */
  samples?: { id: string; cls: TargetClass; band: boolean; points: [number, number, number][]; top?: [number, number, number][] }[];
  /** with `{ live: true }`: the P0 targets seen by the live camera */
  live?: Rect[];
}

const xyz = (v: THREE.Vector3): [number, number, number] => [v.x, v.y, v.z];

/**
 * The audit entry point: returns `zones(opts)`, a JSON-safe snapshot of the solver `getter()` returns (or `null`
 * when there is none), and with `?audit` registers it as `window.__VA_HUD_AUDIT.zones`. HUDController's `zones()`
 * forwards to it, so `__VA.hud.zones()` works in every run.
 */
export function installZonesDebug(
  getter: () => ZoneSolver | null,
): (opts?: { samples?: boolean; live?: boolean }) => ZonesSnapshot | null {
  const zones = (opts: { samples?: boolean; live?: boolean } = {}): ZonesSnapshot | null => {
    const solver = getter();
    if (!solver) return null;
    const z = solver.debug();
    const snap: ZonesSnapshot = {
      pose: z.pose,
      phase: z.phase,
      w: z.w,
      h: z.h,
      topEnd: z.topEnd,
      botHard: z.botHard,
      botSoft: z.botSoft,
      bot: z.bot,
      laneL: z.laneL,
      laneR: z.laneR,
      tableL: z.tableL,
      tableR: z.tableR,
      targaH: z.targaH,
      bandBH: z.bandBH,
      guard: z.guard,
      p0: z.p0.map((r) => ({ ...r })),
      p1: z.p1.map((r) => ({ ...r })),
      soft: z.soft.map((r) => ({ ...r })),
    };
    if (opts.samples)
      snap.samples = solver.samples().map((s) => ({
        id: s.id,
        cls: s.cls,
        band: s.band,
        points: s.points.map(xyz),
        ...(s.top ? { top: s.top.map(xyz) } : {}),
      }));
    if (opts.live) snap.live = solver.liveRects();
    return snap;
  };
  const reg = auditRegistry();
  if (reg) reg.zones = zones;
  return zones;
}
