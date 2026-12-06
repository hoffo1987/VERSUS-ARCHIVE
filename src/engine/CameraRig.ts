import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { PEDESTAL } from './layout';

/** Aspect every pose was framed for; narrower screens widen the vertical FOV to keep the same horizontal field. */
const FRAME_ASPECT = 16 / 9;
/** prefers-reduced-motion: camera shake is toned down. */
/** fitFov weight per pose: overhead table poses fit the 16:9 horizontal field exactly, close-ups only partly. */
const fitWeight = (p: PoseName): number => (p === 'idle' || p === 'swap' ? 1 : 0.4);
const CALM = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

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

  constructor(aspect: number) {
    const p = POSES.title;
    this.camera = new THREE.PerspectiveCamera(p.fov, aspect, 0.1, 140);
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

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  /**
   * Vertical FOV that keeps a pose's authored (16:9) horizontal field on narrower screens, so both rows of
   * slots stay in frame on 16:10 / 3:2 laptops and 4:3. `weight` 1 = exact fit (overhead table poses),
   * lower = partial (close-ups keep some of their tightness). Wider screens keep the authored FOV.
   */
  private fitFov(fov: number, weight: number): number {
    const a = this.camera.aspect;
    if (a >= FRAME_ASPECT) return fov;
    const half = THREE.MathUtils.degToRad(fov) / 2;
    const fit = THREE.MathUtils.radToDeg(2 * Math.atan((Math.tan(half) * FRAME_ASPECT) / a));
    return Math.min(fov + (fit - fov) * weight, 80);
  }

  /** Smoothly move to a named pose or a custom pose. */
  goTo(
    pose: PoseName | CameraPose,
    opts: { duration?: number; ease?: string } = {},
  ): Promise<void> {
    const target = typeof pose === 'string' ? POSES[pose] : pose;
    if (typeof pose === 'string') this.current = pose;
    this.tween?.kill();
    const duration = opts.duration ?? 1.2;
    return new Promise((resolve) => {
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
  }

  /** Jump instantly. */
  snap(pose: PoseName | CameraPose): void {
    const t = typeof pose === 'string' ? POSES[pose] : pose;
    if (typeof pose === 'string') this.current = pose;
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

    // breathing: two incommensurate sines, tiny amplitude
    const b = this.breathing * 0.035;
    px += Math.sin(t * 0.31) * b;
    py += Math.sin(t * 0.23 + 1.3) * b * 0.8;
    pz += Math.sin(t * 0.17 + 2.1) * b * 0.6;

    // pointer parallax
    const par = this.parallax * 0.22;
    px += this.pointerSmooth.x * par;
    py -= this.pointerSmooth.y * par * 0.5;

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
    this.tmpTarget.set(s.tx + n(21, 5.1) * shakeAmp * 0.4, s.ty + n(25, 2.2) * shakeAmp * 0.4, s.tz);
    this.camera.lookAt(this.tmpTarget);
    this.camera.rotateZ(n(17, 4.4) * sh * 0.03);

    this.fovPunch *= Math.exp(-dt * 5);
    const fov = this.fitFov(s.fov, s.fit) + this.fovPunch;
    if (Math.abs(this.camera.fov - fov) > 1e-4) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }

    // lens shift (projection offset, so HUD projections stay consistent)
    const prev = this.shiftCur;
    this.shiftCur += (this.lensShift - this.shiftCur) * (1 - Math.exp(-dt * 4));
    if (Math.abs(this.shiftCur - this.lensShift) < 1e-4) this.shiftCur = this.lensShift;
    if (this.shiftCur !== prev || (this.shiftCur !== 0) !== (this.camera.view?.enabled ?? false)) {
      if (Math.abs(this.shiftCur) < 1e-4) this.camera.clearViewOffset();
      else this.camera.setViewOffset(1, 1, -this.shiftCur, 0, 1, 1);
    }
  }
}
