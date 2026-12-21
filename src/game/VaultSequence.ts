import gsap from 'gsap';
import type { CameraPose } from '../engine/CameraRig';
import type { SceneManager } from '../engine/SceneManager';
import { PLAYER_COLORS, type PlayerId } from '../engine/layout';
import type { VaultFoley } from './VaultFoley';

export type VaultPose = [x: number, y: number, z: number, tx: number, ty: number, tz: number, fov: number, aperture: number];
export const TOUR_SECONDS = 60;
const CUT_EPSILON = 1e-7;

interface Shot {
  at: number;
  /** Folio in the visitor's index. Return to this precise exhibit on interruption. */
  view: number;
  a: VaultPose;
  b: VaultPose;
  /** An independent, shorter portrait arc about the exhibit, in radians. */
  swing: number;
}

// From the vestibule to the seal, then follow the light to the console. The
// register, well, two banks and both sides of the score tell a single stroke.
const SHOTS: readonly Shot[] = [
  { at: 0, view: 18, swing: -0.12,
    a: [5.12, 2.61, 8.44, 0.1, 1.42, 28.1, 43, 0.6],
    b: [0.81, 1.38, 17.6, 0, 0.94, 30.75, 43, 0.52] },
  { at: 3.25, view: 16, swing: 0.095,
    a: [-13.65, 1.53, 3.19, -20.48, 2.29, -12.1, 48, 0.63],
    b: [-12.19, 2.51, -0.83, -18.81, 1.51, -14.75, 50, 0.7] },
  { at: 5.5, view: 14, swing: 0.2,
    a: [-4.62, 3.19, -5.68, 0.12, 1.97, -16.38, 51, 0.44],
    b: [0.13, 1.97, -6.68, 0, 2.08, -16.71, 53, 0.45] },
  { at: 8.5, view: 15, swing: 0.18,
    a: [6.82, 1.62, -13.32, 7.18, 1.16, -16.47, 40, 0.39],
    b: [5.84, 2.91, -14.23, 7.22, 1.11, -16.01, 37, 0.33] },
  { at: 11.25, view: 17, swing: -0.24,
    a: [13.38, -2.54, 8.18, 12.63, -3.25, 6.15, 50, 0.41],
    b: [14.06, -1.78, 7.55, 12.59, -3.31, 6.09, 49, 0.48] },
  { at: 13.25, view: 19, swing: 0.34,
    a: [-2.49, 8.22, 3.38, 0, 9.5, 0.39, 39, 0.5],
    b: [-0.66, 8.85, 3.15, 0, 9.49, 0.38, 42, 0.42] },
  { at: 15.5, view: 1, swing: 0.086,
    a: [-0.73, 2.7, 21.63, 0, 1.47, -1.28, 38, 0.63],
    b: [2.83, 5.28, 18.59, 0, 0.55, -1.97, 39, 0.71] },
  { at: 18, view: 2, swing: -0.083,
    a: [-6.25, 6.91, 17.61, 0, -0.1, -0.3, 40, 0.71],
    b: [-10.2, 4.65, 16.25, -0.64, -0.8, 0, 39, 0.75] },
  { at: 20.5, view: 11, swing: -0.2,
    a: [-14.62, -0.66, 3.95, -6.68, -1.2, -0.11, 42, 0.78],
    b: [-12.65, 0.19, 0.45, -7.64, -0.64, -0.22, 39, 0.79] },
  { at: 22.75, view: 9, swing: 0.22,
    a: [-0.85, 3.11, 3.78, 0, 0.09, 2.12, 45, 0.72],
    b: [0.08, 3.34, 3.58, 0, 0.29, 1.99, 40, 0.76] },
  { at: 25, view: 8, swing: -0.24,
    a: [4.87, 2.36, -1.16, 3.84, 0.04, -2.7, 43, 0.46],
    b: [3.66, 1.97, -1.26, 3.64, 0.05, -2.78, 43, 0.43] },
  { at: 27.5, view: 7, swing: 0.2,
    a: [5.26, 5.28, 4.04, 4.55, 0.04, -0.11, 44, 0.76],
    b: [6.94, 3.87, 3.67, 4.69, 0.06, 0.31, 45, 0.82] },
  { at: 29.75, view: 4, swing: -0.27,
    a: [-5.09, 1.28, 2.65, -4.59, 0.06, 1.42, 44, 0.4],
    b: [-5.84, 1.99, 2.34, -4.53, 0.06, 1.29, 43, 0.49] },
  { at: 32, view: 3, swing: -0.2,
    a: [-7.58, 3.6, 4.16, -5.17, 0.03, 0.48, 45, 0.74],
    b: [-5.84, 5.18, 3.63, -4.67, 0.01, -0.02, 45, 0.68] },
  { at: 34, view: 20, swing: 0.13,
    a: [-6.19, 7.4, 15.76, -0.28, 0.08, 0.54, 49.5, 0.83],
    b: [-2.77, 7.56, 12.74, -0.08, -0.52, 1.05, 49.5, 0.77] },
  { at: 36.5, view: 21, swing: -0.21,
    a: [-2.23, -0.14, 6.69, -0.77, -1.24, 4.51, 42, 0.37],
    b: [-0.86, 0.96, 5.67, -0.52, -1.18, 4.37, 39, 0.34] },
  { at: 39, view: 22, swing: 0.23,
    a: [-10.45, 1.74, -0.47, -5.67, 1.02, -4.43, 36, 0.47],
    b: [-8.9, 2.46, 1.19, -4.4, 0.87, -4.47, 45.25, 0.46] },
  { at: 41.75, view: 23, swing: -0.23,
    a: [8.46, 1.16, -7.51, 6.79, 0.42, -4.53, 41, 0.42],
    b: [6.57, 0.24, -8.13, 3.42, 0.06, -4.41, 42, 0.47] },
  { at: 44, view: 10, swing: 0.21,
    a: [-6.03, 1.17, 8.64, -5.08, -0.41, 3.17, 44, 0.78],
    b: [1.82, 0.76, 10.74, 2.41, -0.43, 3.15, 44, 0.81] },
  { at: 46.25, view: 12, swing: 0.21,
    a: [-4.11, 1.19, -8.37, 0.49, -0.72, -2.66, 41, 0.55],
    b: [-1.57, 0.27, -7.81, 0.12, -0.69, -3.28, 41, 0.56] },
  { at: 48, view: 13, swing: -0.22,
    a: [-0.44, -0.49, -7.03, 0.05, -0.56, -3.63, 35, 0.47],
    b: [0.45, -0.23, -6.42, -0.04, -0.61, -3.67, 36, 0.47] },
  { at: 50.25, view: 6, swing: -0.47,
    a: [0.33, 1.3, 0.1, 0, 0.23, -0.55, 41, 0.32],
    b: [-0.04, 1.05, -0.37, 0, 0.398, -0.55, 33, 0.23] },
  { at: 53.25, view: 5, swing: -0.38,
    a: [1.01, 1.77, 1.56, 0, 0.27, -0.55, 43, 0.77],
    b: [-0.87, 3.86, 2.58, 0, 0.08, -0.43, 43, 0.72] },
  { at: 55.75, view: 24, swing: 0.092,
    a: [-3.35, 2.38, 19.61, -0.54, 2.48, -1.67, 49, 0.63],
    b: [0, 1.66, 21.88, 0, 2.62, -1.7, 54, 0.55] },
];

function mark([x, y, z, tx, ty, tz, fov, aperture]: VaultPose, fit = 1): Required<CameraPose> {
  return { position: [x, y, z], target: [tx, ty, tz], fov, aperture, fit };
}

/** A visitor can enter or leave this sequence at any point. Advance it from the
 * game's fixed/clamped delta, never a DOM timer. Pause/resume, sounds, mechanisms
 * and the live camera all share one playhead, even on a missed frame. */
export class VaultSequence {
  private readonly movement = gsap.timeline({ paused: true });
  private readonly travel = { lift: 0, file: 0, plate: 0 };
  private elapsed = 0;
  private shot = 0;
  private tall?: boolean;
  private from!: Required<CameraPose>;
  private to!: Required<CameraPose>;

  constructor(
    private readonly sm: SceneManager,
    private readonly views: readonly { tall: VaultPose; across?: boolean }[],
    foley: VaultFoley,
  ) {
    const track = this.movement;
    const at = (time: number, event: () => void) => track.call(event, [], time);
    const cue = (time: number, ...args: Parameters<VaultFoley['cue']>) => at(time, () => foley.cue(...args));
    const arm = (p: PlayerId) => sm.key.aimAt(sm.slots[p][4]!.center);
    const light = (p: PlayerId, i: number) => {
      const bank = sm.slots[p], slot = bank[i]!;
      slot.setState('hover');
      sm.wave(slot.center.x, slot.center.z, PLAYER_COLORS[p], 0.68, 5.6);
    };
    const score = (time: number, p: PlayerId, count: number, pan: number) => at(time, () => {
      sm.setScore(p, count);
      foley.cue('latch', 0.17, 0.95 + count * 0.07, pan);
    });

    // Arrival. The two leaves and the drawer use their own motion profiles.
    cue(0.17, 'chime', 0.17, 0.82, 0.24);
    cue(0.56, 'latch', 0.24, 0.71);
    cue(0.64, 'rail', 0.46, 1 / 1.65);
    track.to(this.travel, { lift: 1, duration: 1.65, ease: 'sine.inOut' }, 0.64);
    cue(2.29, 'knock', 0.25, 0.67);
    track.to(this.travel, { lift: 0, duration: 1.58, ease: 'sine.inOut' }, 3.53);
    cue(3.55, 'rail', 0.12, 1 / 1.58, 0.32);
    cue(5.83, 'hammer', 0.44, 0.63, -0.07);
    at(5.83, () => sm.pedestal.kick(5.3, 3.8));
    cue(6.09, 'latch', 0.24, 0.52, 0.15);
    cue(7.7, 'steel', 0.19, 0.63, 0.04);
    cue(8.81, 'latch', 0.37, 0.89, 0.12);
    cue(8.89, 'rail', 0.33, 1 / 0.96, 0.14, -0.13);
    track.to(this.travel, { file: 1, duration: 0.96, ease: 'power2.inOut' }, 8.89);
    cue(9.45, 'paper', 0.27, 0.97, -0.12);
    cue(9.85, 'knock', 0.24, 1.1, -0.17);
    track.to(this.travel, { file: 0, duration: 0.95, ease: 'power2.inOut' }, 11.31);
    cue(11.31, 'rail', 0.11, 1 / 0.95, -0.38, -0.22);
    cue(12.26, 'latch', 0.14, 0.73, -0.22);

    // Gimbal follows one pool of light onto the casting.
    at(13.71, () => arm(0));
    cue(13.71, 'servo', 0.28, 0.52, 0, -0.38);
    at(15.87, () => arm(1));
    cue(15.87, 'servo', 0.17, 0.47, -0.38, 0.38);
    at(17.37, () => sm.key.resetAim());
    cue(17.37, 'servo', 0.12, 0.66, 0.38, 0);
    at(19.22, () => sm.pedestal.kick(0.97, 2.45));
    cue(19.22, 'engine', 0.13, 0.66);
    cue(22.84, 'chime', 0.092, 0.65, -0.09);
    cue(23.37, 'servo', 0.24, 0.68);
    track.to(this.travel, { plate: 1, duration: 0.76, ease: 'sine.inOut' }, 23.37);
    cue(24.11, 'latch', 0.23, 1.16);
    track.to(this.travel, { plate: 0, duration: 0.91, ease: 'sine.inOut' }, 25.11);

    // Each detent extinguishes its own jewel. The remaining places light up
    // under glass. No actual slot or game score is ever reserved.
    at(25.15, () => sm.setTurn(1));
    for (let i = 1; i <= 4; i++) {
      at(25.02 + i * 0.42, () => {
        sm.exhibitVacancies(1, 7 - i);
        foley.cue('latch', 0.21, 1.46 - i * 0.07, -0.25);
      });
    }
    for (let i = 0; i < 3; i++) {
      at(27.64 + i * 0.17, () => {
        sm.slots[1][i]!.setState('available');
        foley.cue('ping', 0.092, 0.84 + i * 0.11, 0.41 - 0.3 * i);
      });
    }
    at(28.55, () => light(1, 2));
    cue(28.55, 'spring', 0.13, 0.88, -0.09);
    at(29.79, () => {
      sm.setTurn(0);
      sm.slots[1].forEach(slot => slot.setState('idle'));
      sm.exhibitVacancies(1, null);
    });
    at(30.37, () => light(0, 5));
    cue(30.37, 'spring', 0.17, 0.73, -0.1);
    for (let i = 0; i < 7; i++) {
      at(31.98 + i * 0.16, () => {
        sm.slots[0][i]!.setState('available');
        foley.cue('latch', 0.092, 1.17 + i * 0.046, -0.48 + 0.15 * i);
      });
    }
    at(33.53, () => sm.slots[0].forEach(slot => slot.setState('idle')));
    // The drawer comes out on its guides. P1 selects the third cap,
    // the light runs across the glass, then the axle leads to the meters.
    cue(34.1, 'rail', 0.29, 1 / 0.86, -0.23);
    cue(34.89, 'knock', 0.24, 1.05);
    for (let i = 0; i < 7; i++)
      cue(35.28 + i / 12, 'ping', 0.068, 0.79 + i * 0.078, -0.59 + i * 0.19);
    cue(36.98, 'spring', 0.26, 0.83);
    cue(38.03, 'latch', 0.46, 1.11);
    cue(38.33, 'latch', 0.24, 1.49);
    at(39.64, () => sm.setTurn(1));
    cue(39.64, 'glass', 0.15, 0.88, -0.54, 0.54);
    cue(40.53, 'chime', 0.11, 0.78, 0.53);
    cue(41.94, 'servo', 0.12, 0.66, -0.48, 0.28);
    at(43.83, () => sm.setTurn(0));

    for (let n = 1; n <= 3; n++) score(43.85 + n * 0.196, 0, n, -0.41);
    at(44.92, () => sm.setTurn(1));
    score(45.19, 1, 1, 0.51);
    score(45.49, 1, 2, 0.48);
    score(46.99, 1, 3, -0.24);
    at(48.1, () => sm.setTurn(0));
    score(48.28, 0, 4, 0.38);
    score(48.69, 0, 5, 0.35);
    score(49.35, 1, 4, -0.37);
    at(50.28, () => {
      sm.setTurn(null);
      sm.resetScore();
    });

    // Lens, release, and the long pull back along the central aisle.
    at(50.79, () => {
      sm.pedestal.present(true);
      sm.pedestal.setGlow('#FBC474', 2.45, 0.29);
    });
    cue(50.79, 'servo', 0.26, 0.83, -0.1, 0.09);
    cue(51.16, 'latch', 0.24, 1.34);
    cue(51.52, 'glass', 0.095, 0.76);
    at(53.86, () => {
      sm.pedestal.launch(0.87);
      sm.wave(0, -0.55, '#FFD289', 0.96, 8.73);
      sm.pedestal.setGlow('#FFCE8B', 1.27, 0.97);
    });
    cue(53.86, 'hammer', 0.41, 0.75);
    cue(54.04, 'servo', 0.22, 0.67);
    at(56.04, () => sm.pedestal.kick(3.89, 4.1));
    cue(56.04, 'hammer', 0.31, 0.61);
    cue(56.33, 'gong', 0.135, 0.78);
    at(58.29, () => sm.pedestal.setGlow('#F2BF76', 0.85, 0.85));
    this.update(0);
  }

  get progress(): number { return this.elapsed / TOUR_SECONDS; }
  get instrumentTime(): number { return Math.max(0, this.elapsed - 34); }
  get view(): number { return SHOTS[this.shot]!.view; }

  update(dt: number): void {
    this.elapsed += dt;
    if (this.elapsed + CUT_EPSILON >= TOUR_SECONDS) this.elapsed = TOUR_SECONDS;
    this.movement.time(this.elapsed, false);
    this.sm.exhibitTravel(this.travel.file, this.travel.lift);
    this.sm.nameDrum.exhibit(this.travel.plate || null);
    const rig = this.sm.rig, tall = rig.camera.aspect < 0.91;
    const previous = this.shot;
    while ((SHOTS[this.shot + 1]?.at ?? Infinity) <= this.elapsed + CUT_EPSILON) this.shot++;
    const shot = SHOTS[this.shot]!, next = SHOTS[this.shot + 1];
    if (previous !== this.shot || this.tall !== tall) {
      this.tall = tall;
      const view = this.views[shot.view - 1]!;
      this.sm.exhibitPrint(tall && !!view.across);
      this.from = tall ? mark(view.tall, 0) : mark(shot.a);
      this.to = mark(shot.b);
      rig.cut(this.from);
    }
    const t = Math.max(0, this.elapsed - shot.at) / ((next?.at ?? TOUR_SECONDS) - shot.at);
    // Keep velocity through a cut. Let the final dolly come to a full stop.
    const u = next ? t * (0.66 + 0.34 * t * (3 - 2 * t)) : t * (1 + t - t * t);
    if (tall) rig.inspectView((u - 0.5) * shot.swing, 0, 0.97 + 0.09 * u);
    else rig.track(this.from, this.to, u);
  }

  destroy(): void {
    this.movement.kill();
  }
}
