import * as THREE from 'three/webgpu';
import {
  LOSER_KNOCK,
  LOSER_REST,
  PLAYER_COLORS,
  PRESENT_BOB,
  PRESENT_SCALE,
  presentationPose,
  SLAB,
  WINNER_REST,
  duelAnchor,
  slotCenter,
  type PlayerId,
} from '../../engine/layout';
import { poseProjection, type CameraRig, type PoseName } from '../../engine/CameraRig';
import { formFactor } from '../../engine/formFactor';
import { hudOffset, setVar } from './dom';

export interface ZoneSnapshot {
  pose: PoseName;
  vw: number;
  vh: number;
  density: 'compact' | 'regular';
  topMaxY: number;
  botMinY: number;
  duelY: number;
  duelX: [number, number];
  backSlotMinY: number;
  frontSlotMaxY: number;
  duelBottomY: number;
}

function makeProjector(pose: PoseName, aspect: number, vw: number, vh: number) {
  const cam = poseProjection(pose, aspect, new THREE.PerspectiveCamera());
  const tmp = new THREE.Vector3();
  return (pt: THREE.Vector3 | readonly [number, number, number]): { x: number; y: number; visible: boolean } => {
    if (Array.isArray(pt)) tmp.set(pt[0], pt[1], pt[2]);
    else tmp.copy(pt as THREE.Vector3);
    tmp.project(cam);
    return {
      x: (tmp.x * 0.5 + 0.5) * vw,
      y: (0.5 - tmp.y * 0.5) * vh,
      visible: tmp.z >= -1 && tmp.z <= 1,
    };
  };
}

/**
 * Projects P0 3D targets from `layout.ts` through `poseProjection()` whenever camera pose
 * or viewport size changes (never per-frame) and derives safe CSS zones so HUD chrome never overlaps P0 3D targets.
 */
export class ZoneSolver {
  private rig: CameraRig | null = null;
  private pose: PoseName = 'title';
  private unsubPose: (() => void) | null = null;
  private last: ZoneSnapshot;

  constructor(private readonly root: HTMLElement) {
    this.last = this.compute('idle', window.innerWidth || 1280, window.innerHeight || 720);
    window.addEventListener('resize', () => this.recompute(), { passive: true });
  }

  attach(rig: CameraRig): void {
    this.unsubPose?.();
    this.rig = rig;
    this.pose = rig.current;
    this.unsubPose = rig.onPose((p) => {
      this.pose = p;
      this.recompute();
    });
    this.recompute();
  }

  dispose(): void {
    this.unsubPose?.();
    this.unsubPose = null;
  }

  recompute(pose: PoseName = this.rig?.current ?? this.pose): ZoneSnapshot {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const snap = this.compute(pose, vw, vh);
    this.last = snap;
    this.root.dataset.density = snap.density;
    this.root.dataset.pose = snap.pose;
    setVar(this.root, '--z-top-max', `${snap.topMaxY}px`);
    setVar(this.root, '--z-bot-max', `${snap.botMinY}px`);
    // zone values are window coordinates; the HUD root keeps to the safe area
    setVar(this.root, '--va-duel-y', `${snap.duelY - hudOffset(this.root).y}px`);
    return snap;
  }

  inspect(): ZoneSnapshot {
    return { ...this.last, duelX: [...this.last.duelX] as [number, number] };
  }

  private compute(pose: PoseName, vw: number, vh: number): ZoneSnapshot {
    const aspect = vw / Math.max(1, vh);
    const density: 'compact' | 'regular' = vh <= 780 ? 'compact' : 'regular';
    const proj = makeProjector(pose === 'title' ? 'idle' : pose, aspect, vw, vh);
    const v = new THREE.Vector3();

    let backSlotMinY = vh;
    let frontSlotMaxY = 0;
    for (const p of [0, 1] as PlayerId[]) {
      for (let i = 0; i < 7; i++) {
        slotCenter(p, i, v);
        // top/bottom slab extents on table
        for (const dz of [-SLAB.H / 2, SLAB.H / 2]) {
          const pt = proj([v.x, v.y + SLAB.D / 2, v.z + dz]);
          if (pt.visible) {
            if (pt.y < backSlotMinY) backSlotMinY = pt.y;
            if (pt.y > frontSlotMaxY) frontSlotMaxY = pt.y;
          }
        }
      }
    }

    // Also inspect pedestal top / presented slab envelope in idle
    const base = presentationPose(formFactor() === 'phone-portrait');
    v.set(0, (SLAB.H / 2 + PRESENT_BOB) * PRESENT_SCALE, 0).applyEuler(new THREE.Euler(base.rx, base.ry, base.rz));
    const pedTop = proj([base.x + v.x, base.y + v.y, base.z + v.z]);
    const topMaxY = Math.round(Math.max(58, Math.min(110, Math.min(backSlotMinY, pedTop.visible ? pedTop.y : backSlotMinY) - 8)));
    const botMinY = Math.round(Math.max(vh * 0.68, Math.min(vh - 135, frontSlotMaxY + 10)));

    // Project duel slabs in 'showdown' pose across base + knockback/rest envelope
    const sProj = makeProjector('showdown', aspect, vw, vh);
    let duelBottomY = Math.round(vh * 0.64);
    const duelX: [number, number] = [Math.round(vw * 0.34), Math.round(vw * 0.66)];
    let lowestY = 0;
    for (const p of [0, 1] as PlayerId[]) {
      const a = duelAnchor(p);
      const c = sProj(a);
      if (c.visible) {
        const margin = Math.max(150, vw * 0.16);
        duelX[p] = Math.round(Math.max(margin, Math.min(vw - margin, c.x)));
      }
      const sign = p === 0 ? -1 : 1;
      // check bottom edge of upright slab + knockback + rest extremes
      const pts: [number, number, number][] = [
        [a.x, a.y - SLAB.H * 0.54, a.z],
        [a.x + sign * LOSER_KNOCK.x[1], a.y + LOSER_KNOCK.y - SLAB.H * 0.54, a.z + LOSER_KNOCK.z],
        [a.x + sign * LOSER_REST.x, a.y + LOSER_REST.y - SLAB.H * 0.54, a.z + LOSER_REST.z],
        [a.x - sign * WINNER_REST.x, a.y - SLAB.H * 0.54, a.z + WINNER_REST.z],
      ];
      for (const pt of pts) {
        const sp = sProj(pt);
        if (sp.visible && sp.y > lowestY) lowestY = sp.y;
      }
    }
    if (lowestY > 0) duelBottomY = Math.round(lowestY);
    // Keep duel numbers strictly below duel slab bottom and comfortably above bottom edge
    const duelY = Math.round(Math.max(vh * 0.62, Math.min(vh - 142, duelBottomY + 14)));
    void PLAYER_COLORS;

    return {
      pose,
      vw,
      vh,
      density,
      topMaxY,
      botMinY,
      duelY,
      duelX,
      backSlotMinY: Math.round(backSlotMinY),
      frontSlotMaxY: Math.round(frontSlotMaxY),
      duelBottomY,
    };
  }
}
