import * as THREE from 'three/webgpu';
import { newFrame } from '../Double';
import { decay, easeOut, hash, mix, ramp, steps } from '../motion';
import { leap, type Flight } from './kit';

/**
 * LOST PACKETS — the card is data, and the line is bad. Rows of it slip sideways, blocks go missing; then it is sent
 * block by block: each travels along the axes of the room, in jerks, as on a grid nobody sees, and lands in the
 * wrong place before it is put in the right one.
 */

const COLS = 8;
const ROWS = 13;
/** It is before the lens. */
const UP = 0.14;
const LAG = 0.36;
const SEND = 0.42;
const HOP = 0.32;
/** How high over the table the blocks cross. */
const LOW = 3;
/** The machine redraws so many times a second. */
const HZ = 30;

const f = newFrame();
const hold = newFrame();
const goal = new THREE.Vector3();
const from = new THREE.Vector3();

/** When block `i` leaves: from the top down, by rows, with some out of turn. */
const leaves = (row: number, seed: number): number => LAG + ((ROWS - 1 - row) / (ROWS - 1)) * SEND * 0.72 + seed * SEND * 0.28;

export const glitch: Flight = {
  seconds: LAG + SEND + HOP + 0.14,
  launch: 0.02,

  cut: () => ({ kind: 'tiles', cols: COLS, rows: ROWS }),

  stage(c, tl) {
    const { fx, d } = c;
    d.hot.value.set(c.primary);
    d.glow.value.set(c.primary).lerp(new THREE.Color('#FFFFFF'), 0.35);
    tl.call(() => {
      fx.sfx('vfx_glitch', { volume: 0.55, duration: 0.42, pitchJitter: 0.05 });
    }, [], UP - 0.06);
    for (let k = 0; k < 10; k++) {
      const at = LAG + HOP + (k / 10) * SEND;
      tl.call(() => fx.sfx('stat_tick', { volume: 0.2, rate: 1.25 + (k % 3) * 0.16, pan: c.pan, pitchJitter: 0.02 }), [], at);
    }
    tl.call(() => fx.sfx('foley/latch-2', { volume: 0.4, pan: c.pan, rate: 1.1 }), [], c.seconds - 0.05);
  },

  pose(c, t) {
    const { d, to } = c;
    const q = steps(t, HZ);
    const sick = ramp(q, UP * 0.6, UP + 0.12) * (1 - ramp(q, LAG + SEND * 0.6, LAG + SEND));
    leap(c, t, UP, hold);
    for (let i = 0; i < d.count; i++) {
      const p = d.pieces[i]!;
      const row = p.j;
      const go = leaves(row, p.seed);
      const u = ramp(q, go, go + HOP);
      const tick = Math.floor(q * HZ);
      if (u <= 0) {
        d.sit(i, hold);
        // rows slip, a block here and there is not drawn at all, or drawn too big
        const rowNoise = hash(row, Math.floor(tick / 2));
        const slip = rowNoise > 1 - sick * 0.55 ? (hash(row, tick) - 0.5) * 0.7 * sick : 0;
        const odd = hash(p.i * 31 + row, Math.floor(tick / 2));
        d.slide(i, hold, slip, 0, odd > 1 - sick * 0.12 ? 0.22 : 0);
        if (odd < sick * 0.1) d.grow(i, 0);
        d.show(i, sick, 0.3 * sick * rowNoise, odd > 1 - sick * 0.05 ? 0.5 : 0);
        continue;
      }
      d.sit(i, hold);
      from.fromArray(d.at, i * 3);
      // it is sent to the wrong cell first
      f.p.copy(to.p);
      f.q.copy(to.q);
      f.s = to.s;
      d.sit(i, f);
      goal.fromArray(d.at, i * 3);
      const wrong = 1 - ramp(q, go + HOP + 0.05, go + HOP + 0.06);
      const wx = (hash(i, 11) - 0.5) * 1.5 * wrong;
      const wz = (hash(i, 13) - 0.5) * 1.9 * wrong;
      const wy = (0.25 + hash(i, 17) * 0.55) * wrong;
      // down, back, across, down: one axis at a time, on a grid of a quarter of a unit; low, and back first, because so
      // near to the lens the picture is narrower than the table
      const lift = Math.min(from.y, LOW) + Math.floor(hash(i, 19) * 5 - 1.5) * 0.35;
      const y1 = ramp(u, 0, 0.22);
      const z1 = ramp(u, 0.2, 0.4);
      const x1 = ramp(u, 0.38, 0.8);
      const y2 = ramp(u, 0.78, 1);
      const snap = (v: number): number => Math.round(v * 5) / 5;
      const x = mix(from.x, goal.x + wx, easeOut(x1, 2));
      const z = mix(from.z, goal.z + wz, z1);
      const y = mix(mix(from.y, lift, y1), goal.y + wy, y2);
      const free = u < 1;
      d.put(i, free ? snap(x) : x, free ? snap(y) : y, free ? snap(z) : z);
      d.aim(i, u < 0.5 ? hold.q : to.q);
      d.size[i] = mix(hold.s, to.s, u) * (free ? 0.85 + hash(i, tick) * 0.5 : 1);
      const done = t - go - HOP - 0.06;
      d.show(i, done > 0.08 ? 1 - ramp(t, c.seconds - 0.08, c.seconds) : 1, free ? 0.4 : 0.7 * decay(done, 8), free && hash(i, tick) > 0.86 ? 0.5 : 0.3 * decay(done, 16));
      if (done < 0 && u >= 1) d.grow(i, 1.12);
    }
  },
};
