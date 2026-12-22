import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { panelBounds, PANEL_TOP, PEDESTAL, slotCenter, SLOT_WELL } from './layout';
import { formFactor, onFormFactor, type FormFactor } from './formFactor';
import { isReducedMotion, preferences } from './preferences';

/** Aspect every pose was framed for; narrower screens widen the vertical FOV to keep the same horizontal field. */
const FRAME_ASPECT = 16 / 9;
/**
 * Aspect the portrait-phone poses (`PORTRAIT_POSES`) were framed for (390 × 844, 360 × 780): narrower screens widen
 * the vertical FOV to keep their horizontal field exactly (weight 1), wider ones keep the authored FOV.
 */
const PORTRAIT_FRAME = 390 / 844;
/** Clip planes of the game camera (also used by `poseProjection`). */
const CAMERA_NEAR = 0.1;
const CAMERA_FAR = 140;
/** fittedFov weight per pose: overhead table poses fit the 16:9 horizontal field exactly, close-ups only partly. */
export const fitWeight = (p: PoseName): number => (p === 'idle' || p === 'swap' ? 1 : 0.4);
/**
 * Pointer parallax: world-space camera offset at the edges of the screen (x right, y up). The pointer at the
 * left/top edge moves the camera by (−x, +y), at the right/bottom edge by (+x, −y); the target never moves.
 */
export const PARALLAX = { x: 0.22, y: 0.11 } as const;
/** Time to reach the static opening shot on the title screen. */
const ATTRACT_OPEN = 1.8;

function handWave(t: number, f: number, o: number): number {
  return Math.sin(t * f + o) * 0.55 + Math.sin(t * f * 1.93 + o * 2.1) * 0.3 + Math.sin(t * f * 3.71 + o * 0.7) * 0.15;
}

function shakeWave(t: number, f: number, o: number): number {
  return Math.sin(t * f + o) * 0.6 + Math.sin(t * f * 2.13 + o * 1.7) * 0.3 + Math.sin(t * f * 4.37 + o * 0.3) * 0.1;
}

/**
 * Vertical FOV that keeps a pose's authored (16:9) horizontal field on narrower screens, so both rows of
 * slots stay in frame on 16:10 / 3:2 laptops and 4:3. `weight` 1 = exact fit (overhead table poses),
 * lower = partial (close-ups keep some of their tightness). Wider screens keep the authored FOV.
 */
export function fittedFov(fov: number, weight: number, aspect: number, frame = FRAME_ASPECT): number {
  if (aspect >= frame) return fov;
  const half = THREE.MathUtils.degToRad(fov) / 2;
  const fit = THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(half) * frame) / aspect));
  return Math.min(fov + (fit - fov) * weight, 80);
}

/** A named pose as the rig frames it on a form factor: the camera, its fitFov weight and the frame aspect. */
export interface ResolvedPose {
  pose: CameraPose;
  fit: number;
  frame: number;
}

/**
 * THE pose of a name on a form factor (one function for the rig and for `poseProjection`, so the HUD zones project
 * exactly what the camera shows). Phone portrait has its own poses (`PORTRAIT_POSES`, the table rotated: the camera
 * on P1's side, P1's slots at the bottom of the screen), framed for `PORTRAIT_FRAME` with an exact fit; every other
 * form factor keeps the authored 16:9 poses.
 */
export function resolvePose(name: PoseName, form: FormFactor = formFactor(), aspect?: number): ResolvedPose {
  if (form === 'phone-portrait') {
    const base = PORTRAIT_POSES[name];
    const pose = (name === 'idle' || name === 'swap') && aspect ? portraitTablePose(name, aspect) : base;
    return { pose, fit: 1, frame: PORTRAIT_FRAME };
  }
  if (form === 'phone-landscape' && aspect && (name === 'idle' || name === 'swap')) {
    return { pose: landscapeTablePose(name, aspect), fit: 1, frame: FRAME_ASPECT };
  }
  const own = form === 'phone-landscape' ? PHONE_LANDSCAPE_POSES[name] : undefined;
  return { pose: own ?? POSES[name], fit: fitWeight(name), frame: FRAME_ASPECT };
}

/**
 * The camera of a named pose at rest, written into `out`: position, look-at target, fitted FOV, aspect and clip
 * planes exactly as the rig frames that pose once its tween has landed, without breathing, shake, FOV punch,
 * dolly, roll, kick or lens shift. `parallax` is a world-space offset of the camera position, as the rig applies
 * for the pointer (see `PARALLAX` for its extremes). Lens shift is not part of the projection: a horizontal
 * shift `s` (`CameraRig.lensShift`) moves every projected point by `s × viewport width` to the right.
 * Pure: reads nothing from a live rig, so the HUD can project the pose a camera is still travelling to.
 */
export function poseProjection(
  pose: PoseName,
  aspect: number,
  out: THREE.PerspectiveCamera,
  parallax?: { x: number; y: number },
  form: FormFactor = formFactor(),
): THREE.PerspectiveCamera {
  const r = resolvePose(pose, form, aspect);
  const p = r.pose;
  out.position.set(p.position[0] + (parallax?.x ?? 0), p.position[1] + (parallax?.y ?? 0), p.position[2]);
  out.up.set(0, 1, 0);
  out.lookAt(p.target[0], p.target[1], p.target[2]);
  out.clearViewOffset();
  out.zoom = 1;
  out.near = CAMERA_NEAR;
  out.far = CAMERA_FAR;
  out.aspect = aspect;
  out.fov = fittedFov(p.fov, r.fit, aspect, r.frame);
  out.updateMatrixWorld(true);
  out.updateProjectionMatrix();
  return out;
}

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  /** fittedFov weight of a custom pose (default: that of the named pose it belongs to); 0 = the FOV as it is written */
  fit?: number;
  /** how open the lens is on a custom pose (default: that of the named pose it belongs to, `POSE_APERTURE`) */
  aperture?: number;
}

/**
 * How a shot departs from the pose the camera is on (`CameraRig.frame`): every part is 0 at the authored pose. The
 * shots of the entrances, the showdown and the victory are written this way, so one shot works on every form factor:
 * each frames it from its own version of the pose.
 */
export interface Framing {
  /** Around the subject, radians: positive takes the camera to the right (+x). */
  yaw?: number;
  /** Over (+) or under (−) the subject, radians. */
  pitch?: number;
  /** Towards what the lens looks at, as a fraction of the distance. */
  dolly?: number;
  /**
   * Dolly zoom: the camera backs off by this fraction of the distance while the lens narrows as much. The subject keeps
   * its size, what stands in front of it draws in and what stands behind it looms.
   */
  lens?: number;
  /** What the lens looks at, moved (world units): the camera turns where it stands. */
  aim?: readonly [number, number, number];
  /** Camera and target moved together (world units). */
  truck?: readonly [number, number, number];
  /** Dutch angle, radians. Left out, the roll is not touched: `dutch()` may be at work on it. */
  roll?: number;
  /**
   * What the lens is focused on (world point): the depth of field pulls to it from what the shot looks at. Left out,
   * focus goes back to what the lens looks at.
   */
  focus?: readonly [number, number, number];
  /** How open the lens is, over the pose's own (1): 2 halves the sharp band and doubles the blur. */
  aperture?: number;
}

export type PoseName = 'title' | 'idle' | 'reveal' | 'mythic' | 'showdown' | 'gallery' | 'victory' | 'swap';

export const POSES: Record<PoseName, CameraPose> = {
  title: { position: [-8.5, 3.6, 10.5], target: [0, 0.6, -0.4], fov: 30 },
  // low enough that the table runs away from the lens (48° over the top, a lens wide enough that its far edge narrows),
  // and as close as the key deck's width allows: the backboard behind the table and the key deck out of its fascia
  // both stay in frame
  idle: { position: [0, 11.0, 10.45], target: [0, -0.4, 0.2], fov: 40 },
  reveal: { position: [0, 4.6, 6.2], target: [0, 1.1, PEDESTAL.z], fov: 34 },
  mythic: { position: [0, 1.75, 4.4], target: [0, 1.55, PEDESTAL.z], fov: 42 },
  // the two slabs fill half the frame's height: the round's word over them, their counters under them
  showdown: { position: [0, 2.05, 6.1], target: [0, 1.2, 0.3], fov: 31 },
  gallery: { position: [0, 3.2, 5.4], target: [0, 1.2, PEDESTAL.z], fov: 28.5 },
  victory: { position: [0, 7.5, 8.2], target: [0, 0.4, 0], fov: 40 },
  // a step back and up from the overview: both rows of both sides, the backboard and the key deck with room to spare
  swap: { position: [0, 11.9, 9.9], target: [0, -0.35, 0.25], fov: 41 },
};

/**
 * How open the lens is on each pose (1 = the overview, everything on the table sharp). Close shots open it: the slab
 * stands out of the vault, and a shot can pull focus between two subjects (`Framing.focus`).
 */
export const POSE_APERTURE: Record<PoseName, number> = {
  // Keep the plaques nearest the lens in focus alongside the showcased slab.
  title: 0.62,
  idle: 1,
  reveal: 1.45,
  mythic: 1.6,
  showdown: 1.5,
  // The lens-mounted cabinet shares the focus band with the slab.
  gallery: 0.76,
  victory: 1,
  swap: 1,
};

/**
 * Phone portrait (docs/UI-DESIGN.md «Telefono»): the table is rotated. The overhead poses look down from P1's end
 * (−x), so world x runs up the screen (P1 at the bottom, P2 at the top) and the front edge (+z, the score console)
 * is on the right. The reference poses at 390 × 844 are fitted to the available height by portraitTablePose;
 * victory leaves room for its head and foot. The overhead cameras stay within x ≥ −10.75: further
 * back, the rays to P1's end of the table cross the ceiling purlin at x = −10.5 (y ≈ 18) and it cuts the table off;
 * swap and victory widen the FOV instead of backing away. The close-ups stay front-facing, re-framed for the narrow
 * width (the showdown keeps both slabs in frame).
 */
export const PORTRAIT_POSES: Record<PoseName, CameraPose> = {
  title: { position: [-6.5, 4.0, 6.5], target: [0, 0.85, -0.55], fov: 36 },
  idle: { position: [-10.39, 27.74, 0], target: [-3.35, 0, 0], fov: 44 },
  reveal: { position: [0, 4.6, 6.2], target: [0, 1.1, PEDESTAL.z], fov: 36 },
  mythic: { position: [0, 1.75, 4.4], target: [0, 1.5, PEDESTAL.z], fov: 44 },
  showdown: { position: [0, 2.6, 10.6], target: [0, 1.3, 0.3], fov: 50 },
  // the slab between the sound key and the archive's card along the bottom edge (≈ 200 px, gallery.css)
  gallery: { position: [0, 2.6, 8.2], target: [0, 0.95, PEDESTAL.z], fov: 27.5 },
  victory: { position: [-10.5, 31.8, 0], target: [-2.68, 0, 0], fov: 47 },
  // the swap sheet holds 4 + 3 columns with the short names: the table moves up and leaves it ≈ 300 px
  swap: { position: [-10.75, 31.3, 0], target: [-5.09, 0, 0], fov: 47 },
};

/**
 * The masthead and keys have fixed pixel heights. Frame the two outer panel edges in the space between them
 * (including tabs and safe areas). A tablet can be the same shape as a short phone but has much more room.
 * Keep the camera clear of the ceiling rails by only changing the aim and field of view.
 */
function portraitTablePose(name: 'idle' | 'swap', aspect: number): CameraPose {
  const { position } = PORTRAIT_POSES[name];
  const [x, y] = position;
  const height = typeof window === 'undefined' ? 390 / aspect : window.innerHeight;
  const tablet = Math.round(height * aspect) > 600;
  const root = typeof document === 'undefined' ? null : getComputedStyle(document.documentElement);
  const inset = (side: string): number => parseFloat(root?.getPropertyValue(`--table-safe-${side}`) ?? '') || 0;
  const top = (tablet ? 96 : 84) + inset('top');
  const dock = tablet ? 320 : name === 'idle' ? 266 : 304;
  const bottom = dock + inset('bottom');
  const h = Math.max(height, top + bottom + 160);
  const upper = 1 - (2 * top) / h;
  const lower = 1 - (2 * bottom) / h;
  const edge = panelBounds(1).x1;
  const far = Math.atan((edge - x) / (y - PANEL_TOP));
  const near = Math.atan((-edge - x) / (y - PANEL_TOP));
  const k = frameBetween(far, near, upper, lower);
  const aim = far - Math.atan(upper * k);
  return { position, target: [x + y * Math.tan(aim), 0, 0], fov: THREE.MathUtils.radToDeg(2 * Math.atan(k)) };
}

/** The rays to the two edges span atan(upper * k) + atan(lower * k), where k = tan(FOV / 2). */
function frameBetween(far: number, near: number, upper: number, lower: number): number {
  const span = Math.tan(far - near);
  const sum = upper + lower;
  return (2 * span) / (sum + Math.sqrt(sum * sum + 4 * upper * lower * span * span));
}

/**
 * On a short landscape phone the bottom row can slip behind the drawer
 * when it contains portraits. Preserve the authored lens where possible.
 * Tilt first, then widen only enough to clear both edges of the playing area.
 * Use the largest sheet for the pose so picking never pushes the camera.
 */
function landscapeTablePose(name: 'idle' | 'swap', aspect: number): CameraPose {
  const base = PHONE_LANDSCAPE_POSES[name] ?? POSES[name];
  if (typeof window === 'undefined') return base;
  const h = window.innerHeight;
  const root = getComputedStyle(document.documentElement);
  const inset = (side: string) => parseFloat(root.getPropertyValue(`--table-safe-${side}`)) || 0;
  const compact = h * aspect - inset('left') - inset('right') < 765;
  const dock = name === 'swap' ? 178 : compact ? 149 : 133;
  const top = 72 + inset('top');
  const bottom = dock + inset('bottom');
  const height = Math.max(h, top + bottom + 60);
  const upper = 1 - (2 * top) / height;
  const lower = 1 - (2 * bottom) / height;
  const [, y, z] = base.position;
  const [, ty, tz] = base.target;
  const aim = Math.atan((z - tz) / (y - ty));
  // Allow for the top of a raked slab at the back and the brass rim at the front.
  const lip = SLOT_WELL.H / 2 + 0.12;
  const far = Math.atan((z - slotCenter(1, 0).z + lip) / (y - 0.26));
  const near = Math.atan((z - slotCenter(1, 4).z - lip) / (y - PANEL_TOP));
  const scale = Math.max(1, FRAME_ASPECT / aspect);
  const lens = Math.tan(THREE.MathUtils.degToRad(base.fov) / 2) * scale;
  if (aim <= near + Math.atan(lower * lens) && aim >= far - Math.atan(upper * lens)) return base;
  const k = Math.max(lens, frameBetween(far, near, upper, lower));
  const pitch = THREE.MathUtils.clamp(aim, far - Math.atan(upper * k), near + Math.atan(lower * k));
  return { ...base, target: [0, ty, z - (y - ty) * Math.tan(pitch)], fov: THREE.MathUtils.radToDeg(2 * Math.atan(k / scale)) };
}

/** The landscape swap starts higher to clear the row of faces and matchups. */
const PHONE_LANDSCAPE_POSES: Partial<Record<PoseName, CameraPose>> = {
  swap: { position: [0, 13.5, 6.2], target: [0, -0.2, 1.3], fov: 47 },
};

/** One shot of an attract programme: a slow dolly from `from` to `to` lasting `hold` seconds. */
export interface AttractShot {
  from: CameraPose;
  to: CameraPose;
  hold: number;
}

interface PoseState {
  px: number;
  py: number;
  pz: number;
  tx: number;
  ty: number;
  tz: number;
  fov: number;
  /** fitFov weight, tweened with the pose so the aspect correction never pops between poses */
  fit: number;
  /** frame aspect the pose was authored for (16:9, or the portrait frame on a phone held upright), tweened too */
  frame: number;
  /** the pose's aperture (POSE_APERTURE), tweened with it */
  ap: number;
}

/** The framing in force (`Framing`, flat for the tweens). */
const LEVEL = { yaw: 0, pitch: 0, dolly: 0, lens: 0, ax: 0, ay: 0, az: 0, kx: 0, ky: 0, kz: 0, fx: 0, fy: 0, fz: 0, fw: 0, ap: 0 };

/**
 * Every part of a framing but the roll; `k` scales it (reduced motion). The focus point is left out when the framing
 * has none: only its weight goes back to 0, so the pull back to the look target does not drag the point along.
 */
function framingState(f: Framing, k = 1): Partial<typeof LEVEL> {
  const [ax, ay, az] = f.aim ?? [0, 0, 0];
  const [kx, ky, kz] = f.truck ?? [0, 0, 0];
  const focus = f.focus ? { fx: f.focus[0], fy: f.focus[1], fz: f.focus[2] } : {};
  return {
    yaw: (f.yaw ?? 0) * k,
    pitch: (f.pitch ?? 0) * k,
    dolly: (f.dolly ?? 0) * k,
    lens: (f.lens ?? 0) * k,
    ax: ax * k,
    ay: ay * k,
    az: az * k,
    kx,
    ky,
    kz,
    ...focus,
    fw: f.focus ? 1 : 0,
    ap: (f.aperture ?? 1) - 1,
  };
}

/** A move under way: where from, where to. */
interface Leg<T> {
  tween: gsap.core.Tween;
  from: T;
  to: Partial<T>;
  ease: (p: number) => number;
}

/** Where what `leg` moves will be in `seconds`, were it left alone; where it is now, if nothing moves it. */
function later<T extends PoseState | typeof LEVEL>(now: T, leg: Leg<T> | null, seconds: number): T {
  if (!leg || leg.tween.progress() === 1) return now;
  const p = leg.ease(Math.min(1, (leg.tween.time() + seconds * leg.tween.timeScale()) / leg.tween.duration()));
  const out = { ...now } as Record<string, number>;
  const from = leg.from as Record<string, number>;
  for (const [k, to] of Object.entries(leg.to as Record<string, number>)) out[k] = from[k]! + (to - from[k]!) * p;
  return out as T;
}

/**
 * Where the lens stands (`eye`) and what it looks at (`at`): the pose, gone round its subject by `yaw`, framed by `l`.
 * `dx`, `dy`: how far the operator's eye strays.
 */
function stand(s: PoseState, l: typeof LEVEL, yaw: number, dx: number, dy: number, eye: THREE.Vector3, at: THREE.Vector3): void {
  let { px, py, pz } = s;
  if (yaw !== 0 || l.pitch !== 0) {
    const x = px - s.tx;
    const y = py - s.ty;
    const z = pz - s.tz;
    const r = Math.hypot(x, y, z);
    const round = Math.atan2(x, z) + yaw;
    const up = THREE.MathUtils.clamp(Math.asin(y / r) + l.pitch, -0.3, 1.5);
    px = s.tx + Math.sin(round) * Math.cos(up) * r;
    py = s.ty + Math.sin(up) * r;
    pz = s.tz + Math.cos(round) * Math.cos(up) * r;
  }
  const tx = s.tx + l.ax + dx;
  const ty = s.ty + l.ay + dy;
  const tz = s.tz + l.az;
  // towards it, or away from it as the lens narrows
  const reach = (1 - l.dolly) * (1 + l.lens);
  eye.set(tx + (px - tx) * reach + l.kx, ty + (py - ty) * reach + l.ky, tz + (pz - tz) * reach + l.kz);
  at.set(tx + l.kx, ty + l.ky, tz + l.kz);
}

function lensFov(s: PoseState, l: typeof LEVEL, aspect: number): number {
  const fov = fittedFov(s.fov, s.fit, aspect, s.frame);
  return l.lens === 0 ? fov : THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(fov) / 2) / (1 + l.lens)));
}

/** Attract shots, or a function giving the shots of a form factor (the programme restarts when it changes). */
export type AttractProgramme = readonly AttractShot[] | ((form: FormFactor) => readonly AttractShot[]);

/**
 * Cinematic camera rig: pose interpolation, imperceptible breathing,
 * trauma-based camera shake, FOV punches and subtle pointer parallax.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private state: PoseState;
  private tween: gsap.core.Tween | null = null;
  /** The pose being travelled to and the framing being taken, for `ahead`. */
  private going: Leg<PoseState> | null = null;
  private reframing: Leg<typeof LEVEL> | null = null;
  private readonly scout = new THREE.PerspectiveCamera();
  private readonly eye = new THREE.Vector3();
  private trauma = 0;
  private fovPunch = 0;
  private readonly pointer = new THREE.Vector2();
  private readonly pointerSmooth = new THREE.Vector2();
  private readonly tmpTarget = new THREE.Vector3();
  /** Distance from the lens to what the shot is about (depth-of-field focus), refreshed by `update`. */
  focusDistance = 12;
  /** How open the lens is (the pose's aperture times the framing's), refreshed by `update`. */
  aperture = 1;
  /**
   * The operator's hands, 0 (locked off) to 1 (the moment that decides the match): a slow, uneven drift of where the
   * camera stands and looks, the more the higher the stakes. Off with reduced motion.
   */
  handheld = 0;
  private handCur = 0;
  private readonly focusPoint = new THREE.Vector3();
  /** Breathing amplitude multiplier (0 = locked off). */
  breathing = 1;
  /** Pointer parallax amplitude multiplier. */
  parallax = 1;
  /** The player asked for reduced motion: shots that only exist to move are left out. */
  get calm(): boolean {
    return isReducedMotion();
  }

  /** Slow swing around the subject, radians to either side (0 = none): a resting shot that never quite stops. */
  sway = 0;
  private swayCur = 0;
  /**
   * Horizontal lens shift as a fraction of the screen width (0 = centred).
   * Positive values move the framed subject to the right, e.g. to keep the
   * pedestal centred in the space left free by a side panel.
   */
  lensShift = 0;
  private shiftCur = 0;
  private shiftUp = 0;
  private readonly fitPoint = new THREE.Vector3();
  private readonly fitRotation = new THREE.Quaternion();
  private shiftGlide: { from: number; to: number } | null = null;
  current: PoseName = 'idle';
  /** Dutch angle in radians (camera roll), tweened by `dutch()`. */
  private roll = 0;
  /** How the shot departs from the pose, tweened by `frame()` (its dolly alone by `push()`). */
  private readonly lay = { ...LEVEL };
  /** Impulse offset (table thumps, clash recoil): a damped spring back to zero. */
  private readonly kickPos = new THREE.Vector3();
  private readonly kickVel = new THREE.Vector3();
  /** Dip to black 0..1 requested by the attract programme (the renderer reads it every frame). */
  fade = 0;
  private attractTl: gsap.core.Timeline | null = null;
  private attractProgramme: AttractProgramme | null = null;
  /** the camera is going to / resting on the named pose `current` (not a custom CameraPose): re-framed on a form change */
  private onNamed = true;
  /** a named pose has been asked for (goTo / snap): until then the camera sits on the title framing */
  private posed = false;
  private viewportHeight = window.innerHeight;
  private readonly poseListeners = new Set<(pose: PoseName, duration: number) => void>();

  constructor(aspect: number) {
    const r = resolvePose('title');
    const p = r.pose;
    this.camera = new THREE.PerspectiveCamera(p.fov, aspect, CAMERA_NEAR, CAMERA_FAR);
    this.state = {
      px: p.position[0],
      py: p.position[1],
      pz: p.position[2],
      tx: p.target[0],
      ty: p.target[1],
      tz: p.target[2],
      fov: p.fov,
      fit: r.fit,
      frame: r.frame,
      ap: POSE_APERTURE.title,
    };
    window.addEventListener('pointermove', (e) => {
      this.pointer.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    });
    onFormFactor(() => this.reframe());
  }

  /**
   * The form factor changed (a phone turned): the attract programme restarts with the shots of the new form, a
   * named pose moves to its variant (its tween carries on to the new framing); a custom pose (cinematic) is left
   * alone, the next named pose frames correctly.
   */
  private reframe(): void {
    if (this.attractTl && this.attractProgramme) {
      this.startAttract(this.attractProgramme);
      return;
    }
    if (!this.onNamed) return;
    const left = this.tween?.isActive() ? (this.tween.duration() - this.tween.time()) : 0;
    void this.goTo(this.current, { duration: Math.max(0.5, left) });
  }

  /** State values of a custom pose (desktop fit rule of the named pose it belongs to, 16:9 frame). */
  private custom(t: CameraPose): gsap.TweenVars {
    return {
      px: t.position[0],
      py: t.position[1],
      pz: t.position[2],
      tx: t.target[0],
      ty: t.target[1],
      tz: t.target[2],
      fov: t.fov,
      fit: t.fit ?? fitWeight(this.current),
      frame: FRAME_ASPECT,
      ap: t.aperture ?? POSE_APERTURE[this.current],
    };
  }

  /** State values of a pose: a name resolves for the form factor in force (`resolvePose`). */
  private stateOf(pose: PoseName | CameraPose): gsap.TweenVars {
    if (typeof pose !== 'string') return this.custom(pose);
    const r = resolvePose(pose, formFactor(), this.camera.aspect);
    return { ...this.custom(r.pose), fit: r.fit, frame: r.frame, ap: POSE_APERTURE[pose] };
  }

  /**
   * Viewport aspect. The lens shift is a view offset in fractions of the frame (see `update()`), so the
   * projection keeps this aspect while it is active as well.
   */
  setAspect(aspect: number): void {
    const before = this.camera.aspect;
    const resized = this.viewportHeight !== window.innerHeight || Math.abs(aspect - before) > 0.004;
    this.viewportHeight = window.innerHeight;
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
    // The usable height can change even when the aspect stays the same.
    if (
      this.posed &&
      resized &&
      formFactor() !== 'desktop' &&
      (this.current === 'idle' || this.current === 'swap')
    ) {
      this.reframe();
    }
  }

  /** The lens shift actually in the projection right now (eases towards `lensShift`, the target). */
  get lensShiftNow(): number {
    return this.shiftCur;
  }

  /**
   * Called by goTo() / snap() (and when attract mode starts, as 'title') with the DESTINATION pose and the
   * move's duration in seconds (0 for a snap), as soon as the move starts: the HUD lays out for where the camera
   * is going, not where it is. A custom CameraPose reports the rig's current pose name (the named pose it
   * belongs to, e.g. 'mythic' during a cinematic). Returns the unsubscribe function.
   */
  onPose(cb: (pose: PoseName, duration: number) => void): () => void {
    this.poseListeners.add(cb);
    return () => {
      this.poseListeners.delete(cb);
    };
  }

  private emitPose(duration: number): void {
    for (const cb of [...this.poseListeners]) {
      // a broken listener must never stall the camera (or the match flow awaiting it)
      try {
        cb(this.current, duration);
      } catch (err) {
        console.error('[CameraRig] onPose listener failed', err);
      }
    }
  }

  /** Smoothly move to a named pose or a custom pose. */
  goTo(
    pose: PoseName | CameraPose,
    opts: { duration?: number; ease?: string; glideToShift?: number } = {},
  ): Promise<void> {
    if (typeof pose === 'string') this.current = pose;
    this.onNamed = typeof pose === 'string';
    this.posed ||= this.onNamed;
    this.stopAttract();
    this.tween?.kill();
    this.shiftGlide = null;
    if (opts.glideToShift !== undefined) {
      this.lensShift = opts.glideToShift;
      this.shiftGlide = { from: this.shiftCur, to: this.lensShift };
    }
    const duration = opts.duration ?? 1.2;
    const ease = opts.ease ?? 'power3.inOut';
    const vars = this.stateOf(pose);
    const from = { ...this.state };
    const arrived = new Promise<void>((resolve) => {
      this.tween = gsap.to(this.state, {
        ...vars,
        duration,
        ease,
        onComplete: () => resolve(),
        onInterrupt: () => resolve(),
      });
    });
    this.going = { tween: this.tween!, from, to: vars as Partial<PoseState>, ease: gsap.parseEase(ease) };
    this.emitPose(duration);
    return arrived;
  }

  /** The pose move in flight (goTo), if any: cutscenes register it with the hit-stop / speed-ramp clock. */
  get moveTween(): gsap.core.Tween | null {
    return this.tween;
  }

  /**
   * The lens as it will be in `seconds` if the rig gets no other order, without its breath, its hands and its shakes:
   * where to stage something before a camera that is still travelling.
   */
  ahead(seconds: number): THREE.PerspectiveCamera {
    const s = later(this.state, this.going, seconds);
    const l = later(this.lay, this.reframing, seconds);
    const cam = this.scout;
    stand(s, l, l.yaw, 0, 0, cam.position, this.tmpTarget);
    cam.lookAt(this.tmpTarget);
    cam.aspect = this.camera.aspect;
    cam.fov = lensFov(s, l, cam.aspect);
    cam.updateMatrixWorld(true);
    return cam;
  }

  /** If the lens is on its way somewhere it is there within `seconds`: the same road, only faster. False when it stands still. */
  hurry(seconds: number): boolean {
    let late = false;
    for (const tween of [this.going?.tween, this.reframing?.tween]) {
      if (!tween || tween.progress() === 1) continue;
      late = true;
      tween.timeScale(Math.max(tween.timeScale(), (tween.duration() - tween.time()) / seconds));
    }
    return late;
  }

  /** Jump instantly. */
  snap(pose: PoseName | CameraPose): void {
    this.going = null;
    this.shiftGlide = null;
    if (typeof pose === 'string') this.current = pose;
    this.onNamed = typeof pose === 'string';
    this.posed ||= this.onNamed;
    this.stopAttract();
    this.tween?.kill();
    Object.assign(this.state, this.stateOf(pose));
    this.emitPose(0);
  }

  /**
   * Attract mode: loop through `shots`, each a slow dolly, cut together with a dip to black.
   * The first shot is reached with an ordinary move from wherever the camera is. Any goTo()/snap() ends it.
   * A function gives the shots of the form factor in force, and the programme restarts when the form changes; the
   * phone-portrait shots are framed like `PORTRAIT_POSES` (exact fit to the portrait frame).
   */
  startAttract(programme: AttractProgramme): void {
    this.shiftGlide = null;
    this.stopAttract();
    this.tween?.kill();
    const form = formFactor();
    const shots = typeof programme === 'function' ? programme(form) : programme;
    if (!shots.length) return;
    this.current = 'title';
    this.onNamed = true;
    const portrait = typeof programme === 'function' && form === 'phone-portrait';
    const fit = portrait ? 1 : fitWeight('title');
    const frame = portrait ? PORTRAIT_FRAME : FRAME_ASPECT;
    const vars = (p: CameraPose): gsap.TweenVars => ({
      px: p.position[0],
      py: p.position[1],
      pz: p.position[2],
      tx: p.target[0],
      ty: p.target[1],
      tz: p.target[2],
      fov: p.fov,
      fit: p.fit ?? fit,
      frame,
      ap: POSE_APERTURE.title,
    });
    const s = this.state;
    const cut = { immediateRender: false };
    const fadeOut = (t: gsap.core.Timeline): void => {
      t.fromTo(this, { fade: 0 }, { fade: 1, duration: 0.45, ease: 'power2.in', ...cut }, '>-0.45');
    };
    const tl = gsap.timeline();
    // opening: an ordinary move to the first shot, which then plays without a dip
    tl.to(s, { ...vars(shots[0]!.from), duration: ATTRACT_OPEN, ease: 'power3.inOut' });
    tl.to(s, { ...vars(shots[0]!.to), duration: shots[0]!.hold, ease: 'sine.inOut' });
    if (shots.length > 1) fadeOut(tl);
    // then the programme loops: 2nd … last shot, back to the first
    const loop = gsap.timeline({ repeat: -1 });
    const order = shots.length > 1 ? [...shots.slice(1), shots[0]!] : [];
    for (const shot of order) {
      loop.set(s, { ...vars(shot.from), ...cut });
      loop.fromTo(this, { fade: 1 }, { fade: 0, duration: 0.7, ease: 'power2.out', ...cut });
      loop.fromTo(s, vars(shot.from), { ...vars(shot.to), duration: shot.hold, ease: 'sine.inOut', ...cut }, '<');
      fadeOut(loop);
    }
    if (order.length) tl.add(loop);
    this.attractTl = tl;
    this.attractProgramme = programme;
    if (this.calm) tl.pause(ATTRACT_OPEN);
    this.emitPose(this.calm ? 0 : ATTRACT_OPEN);
  }

  stopAttract(): void {
    if (!this.attractTl) return;
    this.attractTl.kill();
    this.attractTl = null;
    this.attractProgramme = null;
    gsap.to(this, { fade: 0, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
  }

  /**
   * Take the shot `f` from the pose the camera is on (or travelling to): parts left out go back to the authored pose,
   * the roll excepted. With reduced motion the shot is only hinted at.
   */
  frame(f: Framing, o: { duration?: number; ease?: string } = {}): gsap.core.Tween {
    const duration = o.duration ?? 0.6;
    const ease = o.ease ?? 'power2.inOut';
    if (f.roll !== undefined) this.dutch(f.roll, duration, ease);
    const from = { ...this.lay };
    const to = framingState(f, this.calm ? 0.25 : 1);
    const tween = gsap.to(this.lay, { ...to, duration, ease, overwrite: 'auto' });
    this.reframing = { tween, from, to, ease: gsap.parseEase(ease) };
    return tween;
  }

  /** Hard cut to a pose, framed. */
  cut(pose: PoseName | CameraPose, f: Framing = {}): void {
    gsap.killTweensOf(this.lay);
    this.reframing = null;
    gsap.killTweensOf(this, 'roll');
    this.snap(pose);
    Object.assign(this.lay, framingState(f));
    this.roll = f.roll ?? 0;
  }

  /** Track between two marks after a cut. Keep the shot's fit and temporal
   * history intact while the eye, aim and lens move on the same clock. */
  track(from: Required<CameraPose>, to: Required<CameraPose>, u: number): void {
    const mix = THREE.MathUtils.lerp, s = this.state;
    s.px = mix(from.position[0], to.position[0], u);
    s.py = mix(from.position[1], to.position[1], u);
    s.pz = mix(from.position[2], to.position[2], u);
    s.tx = mix(from.target[0], to.target[0], u);
    s.ty = mix(from.target[1], to.target[1], u);
    s.tz = mix(from.target[2], to.target[2], u);
    s.fov = mix(from.fov, to.fov, u);
    s.ap = mix(from.aperture, to.aperture, u);
  }

  /** Direct manipulation of a still life. Zoom optically, without moving through a
   * cabinet or the deck. Pointer moves do not announce a new pose to the HUD. */
  inspectView(yaw: number, pitch: number, magnification: number, reach = 1, height = 0): void {
    this.lay.yaw = yaw;
    this.lay.pitch = pitch;
    this.lay.lens = magnification - 1;
    this.lay.dolly = 1 - reach / magnification;
    this.lay.ky = height;
  }

  /** Back to the authored pose, level. */
  level(duration = 0.6, ease = 'power2.out'): void {
    this.frame({ roll: 0 }, { duration, ease });
  }

  /** Dutch angle: roll the camera to `angle` radians (0 = level). */
  dutch(angle: number, duration = 0.4, ease = 'power2.out'): void {
    gsap.to(this, { roll: this.calm ? angle * 0.3 : angle, duration, ease, overwrite: 'auto' });
  }

  /** Push in: dolly towards the target by `amount` of the distance (0 = back to the authored pose). */
  push(amount: number, duration = 0.5, ease = 'power2.inOut'): void {
    gsap.to(this.lay, { dolly: amount, duration, ease, overwrite: 'auto' });
  }

  /** Positional impulse in world units (decays through a damped spring): the table kicks the camera. */
  kick(x: number, y: number, z: number): void {
    const k = this.calm ? 3 : 9;
    this.kickVel.x += x * k;
    this.kickVel.y += y * k;
    this.kickVel.z += z * k;
  }

  /** Add camera shake trauma (0..1). Shake magnitude scales with trauma². */
  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount * (this.calm ? 0.35 : 1));
  }

  /** Brief FOV kick (positive = wider), decays automatically. */
  punchFov(delta: number): void {
    this.fovPunch += delta;
  }

  update(dt: number, t: number, lowerEdge?: { halfWidth: number; y: number; z: number; weight: number }): void {
    const calm = this.calm;
    // Keep the title still even if reduced motion is enabled halfway through a cut.
    if (this.attractTl && this.attractTl.paused() !== calm) {
      if (calm) this.attractTl.pause(ATTRACT_OPEN);
      else this.attractTl.resume();
    }
    // Scale the final displacement so the slider is linear and affects impacts already in progress.
    const shake = preferences.shake / 100;
    const s = this.state;
    this.pointerSmooth.lerp(this.pointer, 1 - Math.exp(-dt * 3));

    const l = this.lay;

    // around the subject
    this.swayCur += ((calm ? 0 : this.sway) - this.swayCur) * (1 - Math.exp(-dt * 0.6));
    const yaw = l.yaw + Math.sin(t * 0.17) * this.swayCur;

    // the operator's hands: slow and uneven, in where the camera stands and where it looks
    this.handCur += ((calm ? 0 : this.handheld) - this.handCur) * (1 - Math.exp(-dt * 2.5));
    const hand = this.handCur * 0.024 * shake;

    stand(s, l, yaw, handWave(t, 1.23, 5.3) * hand * 0.5, handWave(t, 0.97, 1.1) * hand * 0.45, this.eye, this.tmpTarget);
    let { x: px, y: py, z: pz } = this.eye;

    // impulse spring (semi-implicit Euler, critically damped-ish)
    const kp = this.kickPos;
    const kv = this.kickVel;
    if (kp.lengthSq() + kv.lengthSq() > 1e-10) {
      const h = Math.min(dt, 1 / 30);
      kv.x += (-150 * kp.x - 17 * kv.x) * h;
      kv.y += (-150 * kp.y - 17 * kv.y) * h;
      kv.z += (-150 * kp.z - 17 * kv.z) * h;
      kp.addScaledVector(kv, h);
      px += kp.x * shake;
      py += kp.y * shake;
      pz += kp.z * shake;
    }

    if (hand !== 0) {
      px += handWave(t, 1.1, 0.3) * hand;
      py += handWave(t, 1.37, 2.2) * hand * 0.8;
      pz += handWave(t, 0.83, 4.1) * hand * 0.5;
    }

    // breathing: two incommensurate sines, tiny amplitude
    const b = calm ? 0 : this.breathing * 0.035;
    if (b !== 0) {
      px += Math.sin(t * 0.31) * b;
      py += Math.sin(t * 0.23 + 1.3) * b * 0.8;
      pz += Math.sin(t * 0.17 + 2.1) * b * 0.6;
    }

    // pointer parallax
    if (!calm) {
      px += this.pointerSmooth.x * PARALLAX.x * this.parallax;
      py -= this.pointerSmooth.y * PARALLAX.y * this.parallax;
    }

    // shake
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const sh = this.trauma * this.trauma * shake;
    this.tmpTarget.addScaledVector(kp, shake);
    let roll = this.roll;
    if (sh !== 0) {
      const shakeAmp = 0.28 * sh;
      px += shakeWave(t, 23, 0.1) * shakeAmp;
      py += shakeWave(t, 27, 1.7) * shakeAmp;
      pz += shakeWave(t, 19, 3.3) * shakeAmp * 0.5;
      this.tmpTarget.x += shakeWave(t, 21, 5.1) * shakeAmp * 0.4;
      this.tmpTarget.y += shakeWave(t, 25, 2.2) * shakeAmp * 0.4;
      roll += shakeWave(t, 17, 4.4) * sh * 0.03;
    }
    if (hand !== 0) roll += handWave(t, 0.71, 3.3) * hand * 0.05;

    this.camera.position.set(px, py, pz);
    this.camera.lookAt(this.tmpTarget);
    // focus: on what the lens looks at, or pulled towards the point the framing names
    const onTarget = this.camera.position.distanceTo(this.tmpTarget);
    this.focusDistance = l.fw > 1e-3 ? onTarget + (this.camera.position.distanceTo(this.focusPoint.set(l.fx, l.fy, l.fz)) - onTarget) * Math.min(1, l.fw) : onTarget;
    this.aperture = Math.max(0.2, s.ap * (1 + l.ap));
    if (roll !== 0) this.camera.rotateZ(roll);

    this.fovPunch *= Math.exp(-dt * 5);
    let fov = lensFov(s, l, this.camera.aspect) + this.fovPunch * shake * (calm ? 0.3 : 1);
    // In oblique close-ups the near side of the nameplate can leave the frame.
    // Widen around a fixed line near the top of the slab. This keeps perspective,
    // focus and the authored camera path intact, and does nothing in wide shots.
    let up = 0;
    if (lowerEdge && lowerEdge.weight > 0) {
      const tan = Math.tan(THREE.MathUtils.degToRad(fov) * 0.5);
      const inv = this.fitRotation.copy(this.camera.quaternion).invert();
      const anchor = 0.82;
      let scale = 1;
      for (let side = -1; side <= 1; side += 2) {
        const p = this.fitPoint.set(side * lowerEdge.halfWidth, lowerEdge.y, lowerEdge.z)
          .sub(this.camera.position).applyQuaternion(inv);
        if (p.z > -0.25) continue;
        const bottom = p.y / (p.z * tan);
        const width = Math.abs(p.x / (p.z * tan * this.camera.aspect));
        if (bottom > 0.95) scale = Math.min(scale, (anchor + 0.95) / (anchor + bottom));
        if (width > 0.95) scale = Math.min(scale, 0.95 / width);
      }
      if (scale < 1) {
        scale = THREE.MathUtils.lerp(1, scale, lowerEdge.weight);
        up = (1 - scale) * anchor * 0.5;
        fov = THREE.MathUtils.radToDeg(2 * Math.atan(tan / scale));
      }
    }
    if (Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // lens shift (projection offset, so HUD projections stay consistent)
    const prev = this.shiftCur;
    const glide = this.shiftGlide;
    if (glide && this.tween && this.lensShift === glide.to) {
      // Cross the frame with the dolly. Leave the last stretch for the pedestal close-up.
      const progress = THREE.MathUtils.smoothstep(this.tween.progress(), 0, 0.8);
      this.shiftCur = THREE.MathUtils.lerp(glide.from, glide.to, progress);
      if (progress === 1) this.shiftGlide = null;
    } else {
      this.shiftGlide = null;
      this.shiftCur += (this.lensShift - this.shiftCur) * (1 - Math.exp(-dt * 4));
    }
    if (Math.abs(this.shiftCur - this.lensShift) < 1e-4) this.shiftCur = this.lensShift;
    const offset = Math.abs(this.shiftCur) >= 1e-4 || up >= 1e-5;
    if (this.shiftCur !== prev || up !== this.shiftUp || offset !== (this.camera.view?.enabled ?? false)) {
      this.shiftUp = up;
      // setViewOffset() forces aspect = fullWidth / fullHeight (1 here) and clearViewOffset() never restores it:
      // keep the viewport's aspect (the offset is in fractions of the frame, so the shift itself is unchanged)
      const aspect = this.camera.aspect;
      if (!offset) this.camera.clearViewOffset();
      else this.camera.setViewOffset(1, 1, -this.shiftCur, up, 1, 1);
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }
}
