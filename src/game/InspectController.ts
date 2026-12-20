import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { SceneManager } from '../engine/SceneManager';
import type { Slab } from '../engine/SlabFactory';
import type { AudioManager } from '../engine/AudioManager';
import { SLAB, tablePan } from '../engine/layout';
import { physics } from '../engine/Physics';
import { killSlabTweens } from './tableFx';

/** Zoom factor limits relative to the framing distance (1 = the whole slab fits the screen). */
const ZOOM_MIN = 0.3;
const ZOOM_MAX = 1.7;
/** Fraction of the viewport height the slab fills at zoom 1. */
const FILL = 0.8;
/** Radians per CSS pixel of drag. */
const DRAG_RAD = 0.0072;
/** Inertia decay per second once the pointer lets go. */
const SPIN_DECAY = 3.2;
/** Room ambience while a slab is held up to the light. */
const HELD_AMBIENCE = 0.22;

const AXIS_X = new THREE.Vector3(1, 0, 0);
const AXIS_Y = new THREE.Vector3(0, 1, 0);

interface Held {
  slab: Slab;
  parent: THREE.Object3D;
  /** where the slab was when picked up (world) — the transition starts from, and returns to, this */
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  scale: number;
  /** its local transforms, restored exactly on release */
  lPos: THREE.Vector3;
  lQuat: THREE.Quaternion;
  lScale: THREE.Vector3;
  bPos: THREE.Vector3;
  bQuat: THREE.Quaternion;
  bScale: THREE.Vector3;
  shadows: [THREE.Object3D, boolean][];
  ambience: number;
  lensShift: number;
}

export interface InspectPointerState {
  x: number;
  y: number;
}

/**
 * Inspect mode: the slab is lifted off the table and held in front of the camera, where it can be turned freely
 * (arcball drag with inertia), zoomed, panned, flipped to its back and put back. The slab's placement is computed
 * from the camera every frame (after the rig has moved), so it stays glued to the lens whatever the shot does.
 * Three dedicated lights follow it; they live in the scene from the start at intensity 0 so that turning them on
 * never changes the light count (no shader recompile at the moment of the pick-up).
 */
export class InspectController {
  /** Fired when a slab is picked up (slab) and when it starts to go back (null). */
  onChange: (slab: Slab | null) => void = () => {};
  /** After a normal return, including the keyboard shortcut. Aborts leave the table to the new session. */
  onReturn: (slab: Slab) => void = () => {};

  private held: Held | null = null;
  private closing = false;
  /** 0 = on the table, 1 = fully held up; drives the blend between the two transforms. */
  private readonly prog = { v: 0 };
  /** Lens-to-slab distance of the held slab, refreshed by `update` (depth-of-field focus). */
  focusDistance = 0;
  private anim: gsap.core.Animation | null = null;

  /** user orientation relative to the camera (identity = face towards the lens) */
  private readonly userQ = new THREE.Quaternion();
  private spinX = 0;
  private spinY = 0;
  private zoom = 1;
  private zoomT = 1;
  private readonly pan = new THREE.Vector2();
  private readonly panT = new THREE.Vector2();

  private readonly pointers = new Map<number, InspectPointerState>();
  private dragMode: 'rotate' | 'pan' = 'rotate';
  private lastMove = 0;
  private pinch = 0;

  private readonly lights: SceneManager['lensLights'];
  private readonly t = {
    fwd: new THREE.Vector3(),
    right: new THREE.Vector3(),
    up: new THREE.Vector3(),
    pos: new THREE.Vector3(),
    quat: new THREE.Quaternion(),
    goal: new THREE.Quaternion(),
    q2: new THREE.Quaternion(),
    pq: new THREE.Quaternion(),
    inv: new THREE.Matrix4(),
  };

  constructor(
    private readonly sm: SceneManager,
    private readonly canvas: HTMLCanvasElement,
    private readonly audio?: AudioManager,
    /** Close-up render quality on / off (RendererManager.setFocus). */
    private readonly focus?: (on: boolean) => void,
  ) {
    this.lights = sm.lensLights;

    canvas.addEventListener('pointerdown', (e) => this.onDown(e));
    canvas.addEventListener('pointermove', (e) => this.onMove(e));
    const up = (e: PointerEvent): void => this.onUp(e);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
    canvas.addEventListener('dblclick', () => this.held && !this.closing && this.reset());
    canvas.addEventListener('contextmenu', (e) => {
      if (this.held) e.preventDefault();
    });
  }

  /** A slab is being held (also while it travels there or back): the table must not react to input. */
  get active(): boolean {
    return this.held !== null;
  }

  get slab(): Slab | null {
    return this.held?.slab ?? null;
  }

  /** Current user zoom factor (tests / HUD). */
  get zoomLevel(): number {
    return this.zoomT;
  }

  /* ── open / close ─────────────────────────────────────────── */
  open(slab: Slab): boolean {
    if (this.held) return false;
    const g = slab.group;
    const parent = g.parent;
    if (!parent) return false;
    slab.setHover(false);
    // it goes back to the pose it is picked up from: never one it was rattling through
    physics.seat(slab.group);
    killSlabTweens(slab);
    gsap.killTweensOf(slab.crackHole);
    g.updateWorldMatrix(true, false);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    const sc = new THREE.Vector3();
    g.matrixWorld.decompose(pos, quat, sc);

    const shadows: [THREE.Object3D, boolean][] = [];
    g.traverse((o) => {
      if (o.castShadow) {
        shadows.push([o, true]);
        o.castShadow = false;
      }
    });

    this.held = {
      slab,
      parent,
      pos,
      quat,
      scale: sc.x,
      lPos: g.position.clone(),
      lQuat: g.quaternion.clone(),
      lScale: g.scale.clone(),
      bPos: slab.body.position.clone(),
      bQuat: slab.body.quaternion.clone(),
      bScale: slab.body.scale.clone(),
      shadows,
      ambience: this.sm.ambience,
      lensShift: this.sm.rig.lensShift,
    };
    // the body sits still inside the group while it is held: no bob, no hover lift
    slab.body.position.set(0, 0, 0);
    slab.body.quaternion.identity();
    slab.body.scale.setScalar(1);

    this.userQ.identity();
    this.spinX = this.spinY = 0;
    this.zoom = this.zoomT = 1;
    this.pan.set(0, 0);
    this.panT.set(0, 0);
    this.pointers.clear();
    this.closing = false;
    this.anim?.kill();
    this.prog.v = 0;
    this.anim = gsap.to(this.prog, { v: 1, duration: 0.75, ease: 'power3.out' });

    this.sm.setAmbience(HELD_AMBIENCE, 0.5);
    this.sm.rig.lensShift = 0;
    // maximum quality for the close-up: supersampled frame, reprinted plaque / stats / certificate
    this.focus?.(true);
    slab.setDetail(true);
    this.audio?.play('card_inspect_open', { volume: 0.8, pan: tablePan(pos.x), panEnd: 0 });
    this.onChange(slab);
    return true;
  }

  /** Put the slab back where it was picked up. Resolves when it has landed. */
  close(): Promise<void> {
    const held = this.held;
    if (!held || this.closing) return Promise.resolve();
    this.closing = true;
    this.pointers.clear();
    this.anim?.kill();
    this.spinX = this.spinY = 0;
    this.audio?.play('card_inspect_close', { volume: 0.7, delay: 0.21, rate: 0.92, pan: 0, panEnd: tablePan(held.pos.x) });
    this.sm.setAmbience(held.ambience, 0.6);
    this.sm.rig.lensShift = held.lensShift;
    this.onChange(null);
    return new Promise((resolve) => {
      this.anim = gsap.to(this.prog, {
        v: 0,
        duration: 0.55,
        ease: 'power2.inOut',
        onComplete: () => {
          this.release();
          this.onReturn(held.slab);
          resolve();
        },
        onInterrupt: () => resolve(),
      });
    });
  }

  /** Drop everything at once (a new match, the title screen): restores the slab with no animation. */
  abort(): void {
    if (!this.held) return;
    const held = this.held;
    this.anim?.kill();
    this.pointers.clear();
    if (!this.closing) {
      this.sm.setAmbience(held.ambience, 0.3);
      this.sm.rig.lensShift = held.lensShift;
      this.onChange(null);
    }
    this.release();
  }

  private release(): void {
    const held = this.held;
    if (!held) return;
    const { slab } = held;
    slab.group.position.copy(held.lPos);
    slab.group.quaternion.copy(held.lQuat);
    slab.group.scale.copy(held.lScale);
    slab.body.position.copy(held.bPos);
    slab.body.quaternion.copy(held.bQuat);
    slab.body.scale.copy(held.bScale);
    for (const [o, v] of held.shadows) o.castShadow = v;
    slab.inspectionKey.value.w = 0;
    slab.setDetail(false);
    this.focus?.(false);
    this.held = null;
    this.closing = false;
    this.prog.v = 0;
    for (const l of Object.values(this.lights)) l.intensity = 0;
  }

  /* ── tools ───────────────────────────────────────────────── */
  /** Back to the face-on view, centred, at the framing distance. */
  reset(): void {
    if (!this.held || this.closing) return;
    this.audio?.play('ui_click', { volume: 0.5 });
    this.rotateTo(new THREE.Quaternion());
    this.zoomT = 1;
    this.panT.set(0, 0);
  }

  /** Turn the slab over (about the screen's vertical axis) to see its back, or back to the front. */
  flip(): void {
    if (!this.held || this.closing) return;
    const side = Math.abs(this.userQ.y) > 0.7 ? -1 : 1;
    this.audio?.play('card_inspect_flip', { volume: 0.68, delay: 0.12, rate: 0.92, pan: -side * 0.22, panEnd: side * 0.22 });
    const turn = new THREE.Quaternion().setFromAxisAngle(AXIS_Y, Math.PI);
    this.rotateTo(turn.multiply(this.userQ.clone()));
  }

  private rotateTo(target: THREE.Quaternion): void {
    this.spinX = this.spinY = 0;
    const from = this.userQ.clone();
    // shortest way round
    if (from.dot(target) < 0) target.set(-target.x, -target.y, -target.z, -target.w);
    const k = { t: 0 };
    this.anim?.kill();
    this.anim = gsap.to(k, {
      t: 1,
      duration: 0.7,
      ease: 'power2.inOut',
      onUpdate: () => this.userQ.copy(from).slerp(target, k.t),
    });
    // prog keeps its own tween: restore it if rotateTo replaced it mid-transition
    if (this.prog.v < 1 && !this.closing) gsap.to(this.prog, { v: 1, duration: 0.5, ease: 'power3.out', overwrite: true });
  }

  /** Keyboard while held. Returns true when the key was consumed. */
  handleKey(e: KeyboardEvent): boolean {
    if (!this.held) return false;
    const k = e.key.toLowerCase();
    if (k === 'escape' || k === 'i' || k === 'enter') {
      void this.close();
    } else if (this.closing) {
      return true;
    } else if (k === 'f' || k === ' ') {
      this.flip();
    } else if (k === 'r' || k === '0') {
      this.reset();
    } else if (k === '+' || k === '=') {
      this.zoomT = clampZoom(this.zoomT / 1.18);
    } else if (k === '-' || k === '_') {
      this.zoomT = clampZoom(this.zoomT * 1.18);
    } else if (k.startsWith('arrow')) {
      this.anim?.kill();
      this.prog.v = Math.max(this.prog.v, 1);
      const a = 0.28;
      this.spin(k === 'arrowleft' ? -a : k === 'arrowright' ? a : 0, k === 'arrowup' ? -a : k === 'arrowdown' ? a : 0);
    } else {
      return false;
    }
    e.preventDefault();
    return true;
  }

  /* ── pointer ─────────────────────────────────────────────── */
  private onDown(e: PointerEvent): void {
    if (!this.held || this.closing) return;
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.spinX = this.spinY = 0;
    // grabbing the slab mid-flip or mid-reset hands control to the hand
    if (this.anim && this.prog.v >= 1) this.anim.kill();
    this.dragMode = e.button === 2 || e.button === 1 || e.shiftKey ? 'pan' : 'rotate';
    this.lastMove = performance.now();
    if (this.pointers.size === 2) this.pinch = this.pinchDistance();
    e.preventDefault();
  }

  private onMove(e: PointerEvent): void {
    const p = this.pointers.get(e.pointerId);
    if (!p || !this.held || this.closing) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    const now = performance.now();
    const dtS = Math.max(0.004, (now - this.lastMove) / 1000);
    this.lastMove = now;
    const h = this.canvas.clientHeight || window.innerHeight;
    if (this.pointers.size >= 2) {
      // two fingers: pinch to zoom, the midpoint drags the slab around
      const d = this.pinchDistance();
      if (this.pinch > 0 && d > 0) this.zoomT = clampZoom(this.zoomT * (this.pinch / d));
      this.pinch = d;
      this.panBy(dx / 2, dy / 2, h);
      return;
    }
    if (this.dragMode === 'pan') {
      this.panBy(dx, dy, h);
      return;
    }
    const ax = dx * DRAG_RAD;
    const ay = dy * DRAG_RAD;
    this.spin(ax, ay);
    // remember how fast the hand was going: it keeps turning after the release
    this.spinX = lerp(this.spinX, ax / dtS, 0.45);
    this.spinY = lerp(this.spinY, ay / dtS, 0.45);
  }

  private onUp(e: PointerEvent): void {
    if (!this.pointers.delete(e.pointerId)) return;
    this.canvas.releasePointerCapture?.(e.pointerId);
    // a hand that stopped before letting go leaves no momentum
    if (performance.now() - this.lastMove > 90) this.spinX = this.spinY = 0;
    this.pinch = 0;
  }

  private onWheel(e: WheelEvent): void {
    if (!this.held) return;
    e.preventDefault();
    if (this.closing) return;
    const unit = e.deltaMode === 1 ? 16 : 1;
    this.zoomT = clampZoom(this.zoomT * Math.exp(e.deltaY * unit * 0.0013));
  }

  private pinchDistance(): number {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private panBy(dx: number, dy: number, viewH: number): void {
    // normalised to the visible height at the slab: the grabbed point follows the cursor
    const k = 2 / viewH;
    const lim = 1.1 / Math.max(0.5, this.zoomT);
    this.panT.x = THREE.MathUtils.clamp(this.panT.x + dx * k, -lim * 1.4, lim * 1.4);
    this.panT.y = THREE.MathUtils.clamp(this.panT.y - dy * k, -lim, lim);
  }

  /** Turn about the screen's vertical (ax) and horizontal (ay) axes, in camera space. */
  private spin(ax: number, ay: number): void {
    if (!ax && !ay) return;
    const { q2 } = this.t;
    this.userQ.premultiply(q2.setFromAxisAngle(AXIS_Y, ax));
    this.userQ.premultiply(q2.setFromAxisAngle(AXIS_X, ay));
    this.userQ.normalize();
  }

  /* ── per frame ───────────────────────────────────────────── */
  /** Call once per frame AFTER the camera rig has updated. */
  update(dt: number): void {
    const held = this.held;
    if (!held) return;
    const cam = this.sm.rig.camera;
    const t = this.t;
    const b = this.prog.v;
    const free = !this.closing && this.pointers.size === 0;

    // glide towards the requested zoom / pan; coast on the last spin
    const k = 1 - Math.exp(-dt * 11);
    this.zoom += (this.zoomT - this.zoom) * k;
    this.pan.lerp(this.panT, k);
    if (free && (this.spinX !== 0 || this.spinY !== 0)) {
      this.spin(this.spinX * dt, this.spinY * dt);
      const decay = Math.exp(-dt * SPIN_DECAY);
      this.spinX *= decay;
      this.spinY *= decay;
      if (Math.abs(this.spinX) + Math.abs(this.spinY) < 0.01) this.spinX = this.spinY = 0;
    }

    // framing distance: the slab fills FILL of the shorter side of the frame
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    const fitH = SLAB.H / (FILL * 2 * tanHalf);
    const fitW = (SLAB.W * 1.25) / (FILL * 2 * tanHalf * cam.aspect);
    const base = Math.max(fitH, fitW);
    const dist = base * this.zoom;

    cam.updateMatrixWorld();
    t.fwd.set(0, 0, -1).applyQuaternion(cam.quaternion);
    t.right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    t.up.set(0, 1, 0).applyQuaternion(cam.quaternion);
    const halfH = tanHalf * dist;
    t.pos
      .copy(cam.position)
      .addScaledVector(t.fwd, dist)
      .addScaledVector(t.right, this.pan.x * halfH * 0.5 * cam.aspect)
      .addScaledVector(t.up, this.pan.y * halfH * 0.5);
    t.goal.copy(cam.quaternion).multiply(this.userQ);

    // blend with the table pose while travelling there / back
    const eb = b;
    t.pos.lerpVectors(held.pos, t.pos, eb);
    t.quat.copy(held.quat).slerp(t.goal, eb);
    const scale = THREE.MathUtils.lerp(held.scale, 1, eb);

    this.focusDistance = cam.position.distanceTo(t.pos);

    // world → the slab's parent space
    const g = held.slab.group;
    held.parent.updateWorldMatrix(true, false);
    t.inv.copy(held.parent.matrixWorld).invert();
    g.position.copy(t.pos).applyMatrix4(t.inv);
    held.parent.getWorldQuaternion(t.pq);
    g.quaternion.copy(t.pq.invert().multiply(t.quat));
    g.scale.setScalar(scale);

    // lights ride with the slab, scaled by how far the pick-up has got
    const s = base * 0.55;
    const place = (l: THREE.PointLight, x: number, y: number, z: number, i: number): void => {
      l.position.copy(t.pos).addScaledVector(t.right, x * s).addScaledVector(t.up, y * s).addScaledVector(t.fwd, -z * s);
      l.intensity = i * eb * eb;
    };
    const power = base * base;
    place(this.lights.key, -1.35, 1.5, 1.7, 5.2 * power);
    const key = this.lights.key.position;
    held.slab.inspectionKey.value.set(key.x, key.y, key.z, eb);
    place(this.lights.rim, 1.9, 0.6, -0.5, 5.4 * power);
    place(this.lights.fill, 0.9, -1.4, 2.2, 1.8 * power);
  }
}

function clampZoom(z: number): number {
  return THREE.MathUtils.clamp(z, ZOOM_MIN, ZOOM_MAX);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
