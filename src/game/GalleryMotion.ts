import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { PEDESTAL, pedestalAnchor, REST_TILT } from '../engine/layout';
import type { Slab } from '../engine/SlabFactory';
import { isCalm } from '../ui/hud/motion';
import type { EntranceHandle } from '../vfx/EntranceDirector';
import type { VFXManager } from '../vfx/VFXManager';
import { tuckAway, type Winding } from '../vfx/cards/tuck';
import { killSlabTweens } from './tableFx';

/** One rigid motion at a time. Only the outgoing slab belongs to this controller. */
export class GalleryMotion {
  static readonly arrivalDuration = 1.04;
  private move: gsap.core.Tween | null = null;
  private tuck: Winding | null = null;
  private outgoing: Slab | null = null;

  constructor(private readonly vfx: VFXManager) {}

  get outgoingPortrait(): string | undefined {
    return this.outgoing?.spec.imagePath;
  }

  clear(): void {
    this.move?.kill();
    this.move = null;
    const { tuck } = this;
    this.tuck = null;
    tuck?.stop();
    this.outgoing?.dispose();
    this.outgoing = null;
  }

  /** Follow the title dolly from the exact pose of the glass, including a half-finished reveal. */
  arrive(slab: Slab, done: () => void): void {
    if (isCalm()) {
      pedestalAnchor(slab.group.position);
      slab.group.rotation.set(REST_TILT, 0, 0);
      slab.group.scale.setScalar(1);
      done();
      return;
    }
    slab.sweep(1.1, 1.3);
    this.fly(slab, pedestalAnchor(), 0, 1, GalleryMotion.arrivalDuration, 0.1, done);
  }

  /** Raise the old slab a little while the new portrait loads. Skip normally
   * to clean up the effects, but don't show the skipped entrance's final pose. */
  lift(slab: Slab | null, active: EntranceHandle | null, direction: number): void {
    if (!slab || isCalm()) {
      this.clear();
      active?.skip();
      return;
    }
    const g = slab.group;
    // A second click during the prelude must not flash the hidden card or cut
    // short the one still leaving. The hidden one is released at the handoff.
    if (active && (!g.visible || g.scale.x <= 0.001)) {
      active.skip();
      g.visible = false;
      return;
    }
    if (!g.visible) return;
    this.clear();
    if (active) {
      // Some entrances turn the body within its parent. Skip resets both.
      g.updateMatrix();
      slab.body.updateMatrix();
      const pose = g.matrix.clone().multiply(slab.body.matrix);
      active.skip();
      pose.decompose(g.position, g.quaternion, g.scale);
    }
    const at = pedestalAnchor();
    at.y += 0.075;
    at.z += 0.11;
    slab.sweep(0.42, 1.15);
    this.fly(slab, at, direction * 0.12, 1, 0.26, 0);
  }

  /**
   * It winds down into the pedestal during the incoming prelude; where slabs cannot come apart, the glass turns
   * edge-on and tucks itself into the disc.
   */
  leave(slab: Slab, direction: number, duration: number): void {
    if (isCalm() || !slab.group.visible) {
      slab.dispose();
      return;
    }
    this.clear();
    this.outgoing = slab;
    killSlabTweens(slab);
    this.tuck = tuckAway(this.vfx, slab, duration, -direction, () => {
      if (!this.tuck) return;
      this.tuck = null;
      this.clear();
    });
    if (this.tuck) return;
    const at = pedestalAnchor();
    at.x -= direction * 0.64;
    at.y = PEDESTAL.discTopY + 0.08;
    at.z -= 0.28;
    this.fly(slab, at, -direction * 1.48, 0.04, duration, 0.12, () => this.clear());
  }

  /** Interpolate the shortest rotation even if an interrupted entrance spun several turns. */
  private fly(slab: Slab, to: THREE.Vector3, yaw: number, size: number, duration: number, lift: number, done?: () => void): void {
    killSlabTweens(slab);
    const g = slab.group;
    const from = g.position.clone();
    const rotation = g.quaternion.clone();
    const target = new THREE.Quaternion().setFromEuler(new THREE.Euler(REST_TILT, yaw, 0, 'YXZ'));
    const scale = g.scale.clone();
    const targetScale = new THREE.Vector3().setScalar(size);
    const state = { t: 0 };
    this.move = gsap.to(state, {
      t: 1, duration, ease: 'sine.inOut',
      onUpdate: () => {
        const t = state.t;
        g.position.lerpVectors(from, to, t);
        g.position.y += 4 * lift * t * (1 - t);
        g.quaternion.slerpQuaternions(rotation, target, this.outgoing ? t * (2 - t) : t);
        g.scale.lerpVectors(scale, targetScale, t);
      },
      onComplete: () => {
        this.move = null;
        done?.();
      },
    });
  }
}
