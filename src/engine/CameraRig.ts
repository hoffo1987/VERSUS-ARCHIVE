import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { PEDESTAL } from './layout';

/** Aspect every pose was framed for; narrower screens widen the vertical FOV to keep the same horizontal field. */
const FRAME_ASPECT = 16 / 9;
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
/** prefers-reduced-motion: camera shake is toned down. */
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * Vertical FOV that keeps a pose's authored (16:9) horizontal field on narrower screens, so both rows of
 * slots stay in frame on 16:10 / 3:2 laptops and 4:3. `weight` 1 = exact fit (overhead table poses),
 * lower = partial (close-ups keep some of their tightness). Wider screens keep the authored FOV.
 */
export function fittedFov(fov: number, weight: number, aspect: number): number {
  if (aspect >= FRAME_ASPECT) return fov;
  const half = THREE.MathUtils.degToRad(fov) / 2;
  const fit = THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(half) * FRAME_ASPECT) / aspect));
  return Math.min(fov + (fit - fov) * weight, 80);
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
): THREE.PerspectiveCamera {
  const p = POSES[pose];
  out.position.set(p.position[0] + (parallax?.x ?? 0), p.position[1] + (parallax?.y ?? 0), p.position[2]);
  out.up.set(0, 1, 0);
  out.lookAt(p.target[0], p.target[1], p.target[2]);
  out.clearViewOffset();
  out.zoom = 1;
  out.near = CAMERA_NEAR;
  out.far = CAMERA_FAR;
  out.aspect = aspect;
  out.fov = fittedFov(p.fov, fitWeight(pose), aspect);
  out.updateMatrixWorld(true);
  out.updateProjectionMatrix();
  return out;
}

export interface CameraPose {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export type PoseName = 'title' | 'idle' | 'reveal' | 'mythic' | 'showdown' | 'gallery' | 'victory' | 'swap';

export const POSES: Record<PoseName, CameraPose> = {
  title: { position: [-8.5, 3.6, 10.5], target: [0, 0.6, -0.4], fov: 30 },
  idle: { position: [0, 12.4, 9.4], target: [0, -0.35, 0.2], fov: 38 },
  reveal: { position: [0, 4.6, 6.2], target: [0, 1.1, PEDESTAL.z], fov: 34 },
  mythic: { position: [0, 1.75, 4.4], target: [0, 1.55, PEDESTAL.z], fov: 42 },
  showdown: { position: [0, 2.15, 6.6], target: [0, 1.25, 0.2], fov: 33 },
  gallery: { position: [0, 3.2, 5.4], target: [0, 1.35, PEDESTAL.z], fov: 32 },
  victory: { position: [0, 7.5, 8.2], target: [0, 0.4, 0], fov: 40 },
  swap: { position: [0, 13.5, 6.0], target: [0, -0.2, 0.05], fov: 40 },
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
}

/**
 * Cinematic camera rig: pose interpolation, imperceptible breathing,
 * trauma-based camera shake, FOV punches and subtle pointer parallax.
 */
export class CameraRig {
  readonly camera: THREE.PerspectiveCamera;
  private state: PoseState;
  private tween: gsap.core.Tween | null = null;
  private trauma = 0;
  private fovPunch = 0;
  private readonly pointer = new THREE.Vector2();
  private readonly pointerSmooth = new THREE.Vector2();
  private readonly tmpTarget = new THREE.Vector3();
  /** Breathing amplitude multiplier (0 = locked off). */
  breathing = 1;
  /** Pointer parallax amplitude multiplier. */
  parallax = 1;
  /** Optional orbit (title screen). Radians/sec around the target. */
  orbitSpeed = 0;
  private orbitAngle = 0;
  /**
   * Horizontal lens shift as a fraction of the screen width (0 = centred).
   * Positive values move the framed subject to the right, e.g. to keep the
   * pedestal centred in the space left free by a side panel.
   */
  lensShift = 0;
  private shiftCur = 0;
  current: PoseName = 'idle';
  /** Dutch angle in radians (camera roll), tweened by `dutch()`. */
  private roll = 0;
  /** Dolly towards the target as a fraction of the distance (0 = authored pose), tweened by `push()`. */
  private dolly = 0;
  /** Impulse offset (table thumps, clash recoil): a damped spring back to zero. */
  private readonly kickPos = new THREE.Vector3();
  private readonly kickVel = new THREE.Vector3();
  /** Dip to black 0..1 requested by the attract programme (the renderer reads it every frame). */
  fade = 0;
  private attractTl: gsap.core.Timeline | null = null;
  private readonly poseListeners = new Set<(pose: PoseName, duration: number) => void>();

  constructor(aspect: number) {
    const p = POSES.title;
    this.camera = new THREE.PerspectiveCamera(p.fov, aspect, CAMERA_NEAR, CAMERA_FAR);
    this.state = {
      px: p.position[0],
      py: p.position[1],
      pz: p.position[2],
      tx: p.target[0],
      ty: p.target[1],
      tz: p.target[2],
      fov: p.fov,
      fit: fitWeight('title'),
    };
    window.addEventListener('pointermove', (e) => {
      this.pointer.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
    });
  }

  /**
   * Viewport aspect. The lens shift is a view offset in fractions of the frame (see `update()`), so the
   * projection keeps this aspect while it is active as well.
   */
  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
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
    opts: { duration?: number; ease?: string } = {},
  ): Promise<void> {
    const target = typeof pose === 'string' ? POSES[pose] : pose;
    if (typeof pose === 'string') this.current = pose;
    this.stopAttract();
    this.tween?.kill();
    const duration = opts.duration ?? 1.2;
    const arrived = new Promise<void>((resolve) => {
      this.tween = gsap.to(this.state, {
        px: target.position[0],
        py: target.position[1],
        pz: target.position[2],
        tx: target.target[0],
        ty: target.target[1],
        tz: target.target[2],
        fov: target.fov,
        fit: fitWeight(this.current),
        duration,
        ease: opts.ease ?? 'power3.inOut',
        onComplete: () => resolve(),
        onInterrupt: () => resolve(),
      });
    });
    this.emitPose(duration);
    return arrived;
  }

  /** Jump instantly. */
  snap(pose: PoseName | CameraPose): void {
    const t = typeof pose === 'string' ? POSES[pose] : pose;
    if (typeof pose === 'string') this.current = pose;
    this.stopAttract();
    this.tween?.kill();
    Object.assign(this.state, {
      px: t.position[0],
      py: t.position[1],
      pz: t.position[2],
      tx: t.target[0],
      ty: t.target[1],
      tz: t.target[2],
      fov: t.fov,
      fit: fitWeight(this.current),
    });
    this.emitPose(0);
  }

  /**
   * Attract mode: loop through `shots`, each a slow dolly, cut together with a dip to black.
   * The first shot is reached with an ordinary move from wherever the camera is. Any goTo()/snap() ends it.
   */
  startAttract(shots: readonly AttractShot[]): void {
    this.stopAttract();
    this.tween?.kill();
    if (!shots.length) return;
    this.current = 'title';
    const vars = (p: CameraPose): gsap.TweenVars => ({
      px: p.position[0],
      py: p.position[1],
      pz: p.position[2],
      tx: p.target[0],
      ty: p.target[1],
      tz: p.target[2],
      fov: p.fov,
      fit: fitWeight('title'),
    });
    const s = this.state;
    const cut = { immediateRender: false };
    const fadeOut = (t: gsap.core.Timeline): void => {
      t.fromTo(this, { fade: 0 }, { fade: 1, duration: 0.45, ease: 'power2.in', ...cut }, '>-0.45');
    };
    const tl = gsap.timeline();
    // opening: an ordinary move to the first shot, which then plays without a dip
    tl.to(s, { ...vars(shots[0]!.from), duration: 1.8, ease: 'power3.inOut' });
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
    // the opening move above takes 1.8 s
    this.emitPose(1.8);
  }

  stopAttract(): void {
    if (!this.attractTl) return;
    this.attractTl.kill();
    this.attractTl = null;
    gsap.to(this, { fade: 0, duration: 0.3, ease: 'power2.out', overwrite: 'auto' });
  }

  /** Dutch angle: roll the camera to `angle` radians (0 = level). */
  dutch(angle: number, duration = 0.4, ease = 'power2.out'): void {
    gsap.to(this, { roll: CALM ? angle * 0.3 : angle, duration, ease, overwrite: 'auto' });
  }

  /** Push in: dolly towards the target by `amount` of the distance (0 = back to the authored pose). */
  push(amount: number, duration = 0.5, ease = 'power2.inOut'): void {
    gsap.to(this, { dolly: amount, duration, ease, overwrite: 'auto' });
  }

  /** Positional impulse in world units (decays through a damped spring): the table kicks the camera. */
  kick(x: number, y: number, z: number): void {
    const k = CALM ? 3 : 9;
    this.kickVel.x += x * k;
    this.kickVel.y += y * k;
    this.kickVel.z += z * k;
  }

  /** Add camera shake trauma (0..1). Shake magnitude scales with trauma². */
  addTrauma(amount: number): void {
    this.trauma = Math.min(1, this.trauma + amount * (CALM ? 0.35 : 1));
  }

  /** Brief FOV kick (positive = wider), decays automatically. */
  punchFov(delta: number): void {
    this.fovPunch += delta;
  }

  update(dt: number, t: number): void {
    const s = this.state;
    this.pointerSmooth.lerp(this.pointer, 1 - Math.exp(-dt * 3));

    let px = s.px;
    let py = s.py;
    let pz = s.pz;
    if (this.orbitSpeed !== 0) {
      this.orbitAngle += dt * this.orbitSpeed;
      const dx = px - s.tx;
      const dz = pz - s.tz;
      const r = Math.hypot(dx, dz);
      const a0 = Math.atan2(dz, dx) + this.orbitAngle;
      px = s.tx + Math.cos(a0) * r;
      pz = s.tz + Math.sin(a0) * r;
    } else {
      this.orbitAngle *= Math.exp(-dt * 2);
    }

    // push-in along the line of sight
    if (this.dolly !== 0) {
      px += (s.tx - px) * this.dolly;
      py += (s.ty - py) * this.dolly;
      pz += (s.tz - pz) * this.dolly;
    }

    // impulse spring (semi-implicit Euler, critically damped-ish)
    const kp = this.kickPos;
    const kv = this.kickVel;
    if (kp.lengthSq() + kv.lengthSq() > 1e-10) {
      const h = Math.min(dt, 1 / 30);
      kv.x += (-150 * kp.x - 17 * kv.x) * h;
      kv.y += (-150 * kp.y - 17 * kv.y) * h;
      kv.z += (-150 * kp.z - 17 * kv.z) * h;
      kp.addScaledVector(kv, h);
      px += kp.x;
      py += kp.y;
      pz += kp.z;
    }

    // breathing: two incommensurate sines, tiny amplitude
    const b = this.breathing * 0.035;
    px += Math.sin(t * 0.31) * b;
    py += Math.sin(t * 0.23 + 1.3) * b * 0.8;
    pz += Math.sin(t * 0.17 + 2.1) * b * 0.6;

    // pointer parallax
    px += this.pointerSmooth.x * PARALLAX.x * this.parallax;
    py -= this.pointerSmooth.y * PARALLAX.y * this.parallax;

    // shake
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const sh = this.trauma * this.trauma;
    const n = (f: number, o: number) =>
      Math.sin(t * f + o) * 0.6 + Math.sin(t * f * 2.13 + o * 1.7) * 0.3 + Math.sin(t * f * 4.37 + o * 0.3) * 0.1;
    const shakeAmp = 0.28 * sh;
    px += n(23, 0.1) * shakeAmp;
    py += n(27, 1.7) * shakeAmp;
    pz += n(19, 3.3) * shakeAmp * 0.5;

    this.camera.position.set(px, py, pz);
    this.tmpTarget.set(s.tx + kp.x + n(21, 5.1) * shakeAmp * 0.4, s.ty + kp.y + n(25, 2.2) * shakeAmp * 0.4, s.tz + kp.z);
    this.camera.lookAt(this.tmpTarget);
    this.camera.rotateZ(n(17, 4.4) * sh * 0.03 + this.roll);

    this.fovPunch *= Math.exp(-dt * 5);
    const fov = fittedFov(s.fov, s.fit, this.camera.aspect) + this.fovPunch;
    if (Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // lens shift (projection offset, so HUD projections stay consistent)
    const prev = this.shiftCur;
    this.shiftCur += (this.lensShift - this.shiftCur) * (1 - Math.exp(-dt * 4));
    if (Math.abs(this.shiftCur - this.lensShift) < 1e-4) this.shiftCur = this.lensShift;
    if (this.shiftCur !== prev || (this.shiftCur !== 0) !== (this.camera.view?.enabled ?? false)) {
      // setViewOffset() forces aspect = fullWidth / fullHeight (1 here) and clearViewOffset() never restores it:
      // keep the viewport's aspect (the offset is in fractions of the frame, so the shift itself is unchanged)
      const aspect = this.camera.aspect;
      if (Math.abs(this.shiftCur) < 1e-4) this.camera.clearViewOffset();
      else this.camera.setViewOffset(1, 1, -this.shiftCur, 0, 1, 1);
      this.camera.aspect = aspect;
      this.camera.updateProjectionMatrix();
    }
  }
}
