import * as THREE from 'three/webgpu';
import type { Line } from '../cuts';
import { newFrame } from '../Double';
import { bump, curve, decay, easeIn, easeInOut, easeOut, hash, mix, ramp } from '../motion';
import { leap, type Flight } from './kit';

/**
 * IAI — the card is already cut when one sees the blade. It leaps up before the lens; seven strokes at a slant go
 * through it in a breath; for a moment it holds, its slices slipped along the cuts; then they leave one after the
 * other, spinning on their edge like thrown blades, and stack in the slot, each with its own click.
 */

/** The angle of the cuts across the slab. */
const SLANT = -0.62;
const CUTS = 7;
const CUT = 0.19;
const LEAVE = 0.46;
const EACH = 0.047;
const FLY = 0.42;

const along = new THREE.Vector3(Math.cos(SLANT), -Math.sin(SLANT), 0);
const axis = new THREE.Vector3();
const hold = newFrame();
const carrier = newFrame();
const start = new THREE.Vector3();
const goal = new THREE.Vector3();
const at = new THREE.Vector3();
const ctrl = new THREE.Vector3();

/** When slice `k` leaves. */
const leaves = (k: number): number => LEAVE + k * EACH;

export const slash: Flight = {
  seconds: LEAVE + CUTS * EACH + FLY,
  launch: 0.02,

  cut() {
    const nx = Math.sin(SLANT);
    const ny = Math.cos(SLANT);
    const lines: Line[] = [];
    for (let k = 0; k < CUTS; k++) lines.push([nx, ny, -0.72 + (k + 0.5) * (1.44 / CUTS) + (hash(k, 3) - 0.5) * 0.07]);
    return { kind: 'chop', lines };
  },

  stage(c, tl) {
    const { fx, d, lens } = c;
    d.hot.value.set(c.primary).lerp(new THREE.Color('#FFFFFF'), 0.3);
    // the strokes, faster than they can be counted
    for (let k = 0; k < 3; k++) {
      tl.call(() => {
        at.set(0, (k - 1) * 0.42, 0.25).applyQuaternion(lens.q).add(lens.p);
        fx.slash(at, { color: c.primary, length: 5.6, width: 0.045, angle: k === 1 ? SLANT * 0.72 : -SLANT, duration: 0.24, intensity: 2.6 });
        fx.sfx('foley/steel-2', { volume: 0.34, rate: 1.1 + k * 0.12, pitchJitter: 0.03 });
      }, [], CUT - 0.05 + k * 0.04);
    }
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 0.5, rate: 1.12 });
      fx.burst({
        count: 34, at: lens.p, spread: [0.7, 0.6, 0.3],
        velocity: { dir: [Math.cos(SLANT), 0.6, 0.2], cone: 0.6, speed: [2, 8] },
        life: [0.2, 0.55], size: [0.014, 0.034], color: ['#FFF4E0', c.primary], gravity: 5, shape: 'spark', stretch: 4, intensity: 2.4,
      });
    }, [], CUT + 0.03);
    for (let k = 0; k <= CUTS; k++) {
      // each slice is home: the stack clicks shut, higher and higher
      tl.call(() => {
        fx.sfx('foley/latch-3', { volume: 0.2 + k * 0.02, rate: 0.95 + k * 0.06, pan: c.pan, pitchJitter: 0.01 });
        fx.burst({
          count: 6, at: [c.to.p.x, 0.16, c.to.p.z], spread: [0.4, 0.02, 0.5],
          velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.5, 3.6] },
          life: [0.14, 0.32], size: [0.014, 0.028], color: ['#FFF4E0', c.primary], gravity: 7, shape: 'spark', stretch: 4, intensity: 2.2,
        });
      }, [], leaves(k) + FLY - 0.01);
    }
    for (const k of [0, 2, 4, 6]) {
      tl.call(() => {
        const stop = fx.trail(c.follow(k), { color: c.primary, width: 0.045, length: 20, intensity: 1.6 });
        fx.tween({ k: 0 }, { k: 1, duration: FLY, onComplete: () => stop(0.18) });
      }, [], leaves(k));
    }
  },

  pose(c, t) {
    const { d, to } = c;
    // up before the lens in one leap
    leap(c, t, CUT, hold);
    const slip = easeOut(ramp(t, CUT, CUT + 0.14), 4) + ramp(t, CUT + 0.14, LEAVE + 0.3) * 0.22;
    const cut = ramp(t, CUT - 0.02, CUT + 0.02);
    for (let i = 0; i < d.count; i++) {
      const k = d.pieces[i]!.i;
      const way = k % 2 ? 1 : -1;
      const out = way * (0.1 + hash(k, 7) * 0.15) * slip;
      d.sit(i, hold);
      d.slide(i, hold, along.x * out, along.y * out, slip * 0.05 * (k - CUTS / 2));
      const u = ramp(t, leaves(k), leaves(k) + FLY);
      if (u <= 0) {
        d.show(i, cut, cut * (0.12 + 0.5 * decay(t - CUT, 7)));
        continue;
      }
      // off it goes, on its edge
      const e = easeInOut(u, 1.7);
      start.fromArray(d.at, i * 3);
      d.sit(i, to);
      goal.fromArray(d.at, i * 3);
      ctrl.lerpVectors(start, goal, 0.3).y += 0.7 + hash(k, 5) * 0.7;
      curve(start, ctrl, goal, e, at);
      // the slices fan out sideways, and close
      at.x += bump(e) * (k - CUTS / 2) * 0.2 * c.side;
      at.z += bump(e) * (k - CUTS / 2) * 0.12;
      d.put(i, at.x, at.y, at.z);
      carrier.q.slerpQuaternions(hold.q, to.q, easeOut(e, 1.5));
      d.aim(i, carrier.q);
      d.size[i] = mix(hold.s, to.s, e);
      // round the axis of the cut, whole turns: it lands on its face
      axis.copy(along).applyQuaternion(carrier.q);
      d.spin(i, axis, Math.PI * 2 * (1 + (k % 2)) * c.side * (1 - (1 - e) ** 1.6));
      const home = t - leaves(k) - FLY;
      d.show(i, 1 - easeIn(ramp(t, c.seconds - 0.1, c.seconds)), home >= 0 ? 0.7 * decay(home, 9) : 0.12 + 0.2 * bump(u));
      // it skips once on the pile, and lies still when the last one closes it
      if (home >= 0) d.move(i, 0, 0.05 * decay(home, 22) * (1 - ramp(t, c.seconds - 0.03, c.seconds)), 0);
    }
  },
};
