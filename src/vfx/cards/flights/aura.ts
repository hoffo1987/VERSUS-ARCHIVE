import * as THREE from 'three/webgpu';
import { abs, dot, normalView, positionViewDirection } from 'three/tsl';
import { _internal } from '../../meshFx';
import type { BurstOptions } from '../../particles';
import { shared } from '../../shared';
import type { FxScope } from '../../VFXManager';
import { newFrame, type Frame } from '../Double';
import { backIn, bump, clamp01, curve, easeIn, easeInOut, easeOut, hash, mix, ramp, steps } from '../motion';
import { leap, type Flight, type FlightCtx } from './kit';

/**
 * DRILL — the card makes a tool of its own will. Before the lens it gathers itself: it shudders in its rows like a
 * stack of plates, dust and stones come up and hang about it, the wind goes round. Then the rows turn, the lowest
 * first and each a little behind the one under it, their ends curling back as cloth does on a spindle, until the slab
 * is a bit with the picture wound on it and two cutting edges of light. It tips over, points at the slot and dives.
 * Where it bites, sparks fly off in a spiral and row after row lies down in a plate that is still spinning; the last
 * quarter turn is a ratchet's.
 */

const COLS = 6;
const ROWS = 24;

/** Before the lens; the rows start to turn; it dives; the tip bites; the plate is whole. */
const UP = 0.15;
const WIND = 0.22;
const DIVE = 0.62;
const BITE = 0.79;
const SLOW = 1.08;
const SECONDS = 1.34;

/** Whole turns from the first to the last, and the clicks of the last quarter. */
const TURNS = 2;
const CLICKS = 3;
/** The winding from the head to the tip, in turns; how far the end of a row curls back; how thin the tip is. */
const TWIST = 1.3;
const CURL = 1.15;
const TIP = 0.08;
/** How much longer than the card the bit is, and how much bigger it grows as it winds up. */
const STRETCH = 1.12;
const SWELL = 1.15;
/** Its size when it bites, how high over the slot it works (clear of the neighbours), how much of the card lies down at once. */
const BIT = 2;
const CLEAR = 0.24;
const LYING = 0.4;

const Y = new THREE.Vector3(0, 1, 0);
const X = new THREE.Vector3(1, 0, 0);
const bit = newFrame();
const axis = new THREE.Vector3();
const eye = new THREE.Vector3();
const right = new THREE.Vector3();
const foot = new THREE.Vector3();
const over = new THREE.Vector3();
const high = new THREE.Vector3();
const v = new THREE.Vector3();
const q = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const row = new THREE.Quaternion();
const aim = new THREE.Quaternion();
const basis = new THREE.Matrix4();

/** The bit by its height, 0 the tip, 1 the head: how thick it is there, how many turns it is ahead of the head. */
const thick = (h: number): number => mix(TIP, 1, h ** 0.8);
const ahead = (h: number): number => TWIST * (1 - h) ** 1.3;

/** What a wheel has rolled by `t` whose speed goes from 0 to 1 between `a` and `b`. */
const rolled = (t: number, a: number, b: number): number => (t <= a ? 0 : t < b ? (t - a) ** 2 / (2 * (b - a)) : t - (a + b) / 2);
const spun = (t: number): number => rolled(t, WIND, 0.56) - 0.75 * rolled(t, BITE + 0.12, SLOW);
const SPEED = (TURNS - 0.25) / spun(SLOW);

/** The turns still to go (0 at the end): up to speed, down again in the slot, then one click after the other. */
function toGo(t: number): number {
  if (t < SLOW) return TURNS - SPEED * spun(t);
  const k = ramp(t, SLOW, SECONDS - 0.05) * CLICKS;
  const n = Math.min(CLICKS, Math.floor(k));
  return 0.25 * (1 - (n + easeOut((k - n) / 0.5, 3)) / CLICKS);
}

/** How far the row at height `h` is wound up: from the tip to the head. */
const wound = (h: number, t: number): number => easeInOut(ramp(t, WIND + 0.11 * h, WIND + 0.11 * h + 0.18));

/** In the slot the bit stands on its tip and is fed into the plate: up to which of its rows (−.8 .. .8, and past it). */
const fed = (t: number): number => mix(-0.8, 0.8 + LYING, easeIn(ramp(t, BITE, SLOW), 1.5));

/** A frame that stands on `up` and shows its face to the lens. */
function stand(c: FlightCtx, up: THREE.Vector3, out: THREE.Quaternion): void {
  eye.set(0, 0, 1).applyQuaternion(c.lens.q);
  right.crossVectors(up, eye).normalize();
  eye.crossVectors(right, up);
  out.setFromRotationMatrix(basis.makeBasis(right, up, eye));
}

/** Where the bit is at `t`: its middle, its axis, its size. */
function carry(c: FlightCtx, t: number, out: Frame): void {
  leap(c, t, UP, out);
  // it draws in, then swells as it winds
  out.s *= mix(1, SWELL, backIn(ramp(t, UP - 0.02, WIND + 0.3), 2.6));
  if (t <= DIVE - 0.08) return;
  const { lens, to } = c;
  foot.copy(to.p).addScaledVector(Y, CLEAR);
  if (t >= BITE) {
    // on its tip, lower and lower as it is fed in
    out.s = mix(BIT, 1, easeInOut(ramp(t, BITE + 0.04, SLOW)));
    out.p.copy(foot).addScaledVector(Y, -fed(t) * STRETCH * out.s);
    stand(c, Y, out.q);
    return;
  }
  over.copy(foot).addScaledVector(Y, 0.8 * STRETCH * BIT);
  high.copy(over).addScaledVector(Y, 0.9);
  const k = easeIn(ramp(t, DIVE, BITE), 1.6);
  curve(lens.p, high, over, k, out.p);
  // it draws back before it goes
  out.p.addScaledVector(v.set(0, 0, 1).applyQuaternion(lens.q), 0.45 * bump(ramp(t, DIVE - 0.08, DIVE + 0.08)));
  out.s = mix(lens.s * SWELL, BIT, k);
  // the tip points at the slot all the way down
  axis.set(0, 1, 0).applyQuaternion(lens.q);
  v.subVectors(out.p, foot).normalize();
  axis.lerp(v, easeInOut(ramp(t, DIVE - 0.05, BITE - 0.02))).normalize();
  stand(c, axis, out.q);
}

/** Its colour: the livelier of the two, never a dark one. */
function ki(primary: string, secondary: string): THREE.Color {
  const o = { h: 0, s: 0, l: 0 };
  const life = (hex: string): number => {
    new THREE.Color(hex).getHSL(o, THREE.SRGBColorSpace);
    return o.l < 0.2 ? o.l : o.s * (1 - Math.abs(o.l - 0.5)) + 0.3;
  };
  const c = new THREE.Color(life(primary) >= life(secondary) - 0.12 ? primary : secondary);
  c.getHSL(o, THREE.SRGBColorSpace);
  return c.setHSL(o.h, o.s > 0.2 ? Math.max(o.s, 0.75) : o.s, Math.min(0.6, Math.max(o.l, 0.46)), THREE.SRGBColorSpace);
}

/** A line of light round the axis: radius, angle and height along it (0..1), in slab units; half its width; its joints. */
interface Strand {
  at: (u: number) => readonly [number, number, number];
  wide: number;
  points: number;
}

const strand = shared<{ tint: THREE.Color; intensity: number }>(({ tint, intensity }) => ({
  colorNode: tint.mul(intensity).mul(abs(dot(normalView, positionViewDirection)).pow(0.7)),
  renewed: intensity.mul(0.4).min(0.7),
}));

/** Lines of light, thin at both ends, in one mesh. */
function strands(fx: FxScope, color: THREE.Color, lines: readonly Strand[]) {
  const SIDES = 5;
  const pos: number[] = [];
  const nor: number[] = [];
  const index: number[] = [];
  const p = new THREE.Vector3();
  const e = new THREE.Vector3();
  for (const { at, wide, points } of lines) {
    const base = pos.length / 3;
    const put = (u: number, out: THREE.Vector3): THREE.Vector3 => {
      const [r, w, y] = at(clamp01(u));
      return out.set(r * Math.cos(w), y, -r * Math.sin(w));
    };
    for (let i = 0; i <= points; i++) {
      const u = i / points;
      axis.subVectors(put(u + 0.5 / points, p), put(u - 0.5 / points, e)).normalize();
      right.crossVectors(axis, Y).normalize();
      eye.crossVectors(right, axis);
      put(u, p);
      const r = wide * Math.sin(Math.PI * Math.min(1, u * 1.02 + 0.01)) ** 0.6;
      for (let k = 0; k < SIDES; k++) {
        const w = (k / SIDES) * Math.PI * 2;
        v.copy(right).multiplyScalar(Math.cos(w)).addScaledVector(eye, Math.sin(w));
        nor.push(v.x, v.y, v.z);
        pos.push(p.x + v.x * r, p.y + v.y * r, p.z + v.z * r);
        if (i === points) continue;
        const n = base + i * SIDES;
        const m = (k + 1) % SIDES;
        index.push(n + k, n + SIDES + k, n + m, n + m, n + SIDES + k, n + SIDES + m);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setIndex(index);
  const material = fx.track(_internal.additive(THREE.FrontSide));
  const { intensity } = strand(material, { tint: color.clone(), intensity: 0 });
  const mesh = new THREE.Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 24;
  return { mesh, intensity };
}

/** The two edges the bit cuts with: the ends of its rows, one line each. */
const edges = (fx: FxScope, color: THREE.Color) => strands(fx, color, [0, Math.PI].map((half) => ({
  at: (u) => [(Math.sin(CURL / 2) / CURL) * thick(u) + 0.02, half + CURL / 2 - Math.PI * 2 * ahead(u), (u * 1.6 - 0.8) * STRETCH],
  wide: 0.016, points: 72,
})));

/** The wind: arcs that run round it, wider than it is. */
const gale = (fx: FxScope, color: THREE.Color) => strands(fx, color, Array.from({ length: 7 }, (_, i) => {
  const h = (i + hash(i, 3)) / 7;
  const far = (0.56 + 0.2 * hash(i, 9)) * mix(0.5, 1, h);
  const start = hash(i, 5) * Math.PI * 2;
  const long = 1.5 + 1.5 * hash(i, 7);
  return { at: (u) => [far, start - long * u, (h + 0.08 * u) * 1.8 - 0.94], wide: 0.005 + 0.007 * hash(i, 11), points: 26 };
}));

/** Their program, drawn once at boot (`VFXManager.stageKit`). */
export const warmDrill = (fx: FxScope, park: THREE.Object3D): void => void park.add(edges(fx, new THREE.Color()).mesh);

export const aura: Flight = {
  seconds: SECONDS,
  launch: 0.02,

  cut: () => ({ kind: 'tiles', cols: COLS, rows: ROWS }),

  // out before it touches the table, where they would burn it white
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.16)) * (1 - easeInOut(ramp(t, DIVE + 0.06, BITE))),

  stage(c, tl) {
    const { fx, d, lens, to } = c;
    const light = ki(c.primary, c.secondary);
    const pale = light.clone().lerp(new THREE.Color('#FFF1D8'), 0.65);
    d.hot.value.copy(light);

    const thread = edges(fx, light);
    const wind = gale(fx, pale);
    const round = new THREE.Group();
    round.add(thread.mesh, wind.mesh);
    fx.add(round);
    const f = newFrame();
    const play = (): void => {
      const t = tl.time();
      round.visible = t < SLOW;
      carry(c, t, f);
      round.position.copy(f.p);
      round.quaternion.copy(f.q);
      round.scale.setScalar(f.s);
      const spin = Math.PI * 2 * toGo(t);
      thread.mesh.rotation.y = spin;
      thread.intensity.value = 2 * wound(1, t) * (1 - ramp(t, SLOW - 0.1, SLOW));
      wind.mesh.rotation.y = -9 * Math.max(0, t - 0.1) + 1.3 * spin;
      wind.intensity.value = 1.5 * easeOut(ramp(t, UP - 0.02, WIND + 0.06)) * (1 - ramp(t, BITE - 0.06, BITE + 0.06));
    };
    play();
    tl.to({}, { duration: SECONDS, ease: 'none', onUpdate: play }, 0);

    // the table answers: dust behind it, and stones that come up from under the picture and go round it
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(lens.q);
    const back = new THREE.Vector3(0, 0, -1).applyQuaternion(lens.q);
    const stone = { solid: 'stone', color: ['#D8D2C5', '#B8AE9E', '#8E877B'], gravity: 0, spin: [-7, 7], linger: 0 } satisfies Partial<BurstOptions>;
    fx.burst({
      ...stone, count: 12, at: lens.p.clone().addScaledVector(up, -3.3), ring: { radius: [1.3, 3.6] }, spread: 0.3,
      velocity: { dir: up, cone: 0.12, speed: [7, 15] }, life: [0.5, 0.72], size: [0.1, 0.46], drag: 3, delay: [0.02, 0.2],
    });
    fx.burst({
      ...stone, count: 16, at: [0, 0.2, 0.6], ring: { radius: [2.6, 7.4] }, spread: [0.6, 0.05, 0.5],
      velocity: { dir: [0, 1, 0], cone: 0.16, speed: [5, 11] }, life: [0.5, 0.75], size: [0.14, 0.6], drag: 3.6, delay: [0.05, 0.22],
    });
    fx.burst({
      count: 30, at: lens.p.clone().addScaledVector(up, -2.6).addScaledVector(back, 1.8), ring: { radius: [0.6, 2.4] }, spread: 0.3,
      velocity: { dir: up, cone: 0.25, speed: [4, 11] }, life: [0.45, 0.85], size: [0.5, 1.2], endScale: 2,
      color: ['#D8C9AE', '#A8977C'], shape: 'smoke', blend: 'alpha', intensity: [0.35, 0.6], drag: 2.8, spin: [-2, 2], delay: [0.03, 0.24],
    });
    const whirl = fx.well(lens.p, { radius: 7, pull: 9, swirl: 6 });
    tl.call(() => fx.sfx('foley/gust', { volume: 0.5 }), [], 0.06);
    tl.call(() => fx.sfx('mythic_drill', { volume: 0.42, pan: 0, panEnd: c.pan, duration: SLOW - WIND }), [], WIND);
    tl.call(() => {
      whirl.release();
      fx.gust(lens.p, 8, 5);
      fx.shock(lens.p, { strength: 0.02, duration: 0.4 });
    }, [], DIVE);

    // it bites
    const at = new THREE.Vector3(to.p.x, to.p.y + 0.12, to.p.z);
    const sparks = {
      count: 1, at, life: [0.2, 0.5], size: [0.018, 0.044], color: ['#FFF1D8', light, '#FFC27A'],
      gravity: 11, drag: 0.7, shape: 'spark', stretch: 5, intensity: [2, 3.4],
    } satisfies BurstOptions;
    tl.call(() => {
      fx.shake(0.16);
      fx.light([at.x, at.y + 1.2, at.z + 0.8], { color: light, intensity: 5, distance: 6, duration: SLOW - BITE });
      fx.shockwave([at.x, 0.09, at.z], { color: light, radius: 2.1, duration: 0.34, thickness: 0.05, intensity: 1.2, facing: 'y' });
      fx.stream({
        ...sparks, rate: 900, duration: 0.17, ring: { radius: [0.06, 0.26] },
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.6, 5.5], radial: [2.4, 6], swirl: [-11, -5] },
      });
      fx.burst({
        count: 12, at, ring: { radius: [0.1, 0.3] }, solid: 'metal', velocity: { dir: [0, 1, 0], cone: 0.4, speed: [2, 5], radial: [1, 3.4], swirl: [-5, -2] },
        life: [0.5, 0.9], size: [0.03, 0.06], color: ['#A68B5B', '#D8B778'], gravity: 12, spin: [-14, 14], delay: [0, 0.22], linger: 0.5,
      });
    }, [], BITE);
    // then they leave the rim of the plate, as from a grindstone, and its face is clear
    tl.call(() => {
      fx.stream({
        ...sparks, rate: 560, duration: SLOW - BITE - 0.17, ring: { radius: [0.62, 0.86] },
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.6, 2.6], radial: [1.4, 4], swirl: [-10, -5] },
      });
    }, [], BITE + 0.14);
    for (let n = 1; n <= CLICKS; n++) {
      tl.call(() => fx.sfx(n === CLICKS ? 'foley/latch-3' : 'foley/latch', { volume: n === CLICKS ? 0.6 : 0.34, pan: c.pan, rate: 1 + 0.06 * n }), [], SLOW + ((SECONDS - 0.05 - SLOW) * (n - 1)) / CLICKS);
    }
  },

  pose(c, t) {
    const { d, to } = c;
    const spin = Math.PI * 2 * toGo(t);

    // the plate is whole: it works itself round, then drops
    if (t >= SLOW) {
      bit.p.copy(to.p).addScaledVector(Y, CLEAR * (1 - easeIn(ramp(t, SECONDS - 0.05, SECONDS))));
      bit.q.setFromAxisAngle(Y, spin).multiply(to.q);
      bit.s = 1;
      d.assemble(bit);
      const cool = 1 - ramp(t, SLOW, SECONDS - 0.04);
      d.showAll(0.6 * cool, 0.12 * cool);
      return;
    }

    carry(c, t, bit);
    const gather = ramp(t, UP - 0.03, WIND + 0.06) * (1 - ramp(t, WIND + 0.1, WIND + 0.24));
    const beat = steps(t, 60) * 60;
    const feed = t < BITE ? -2 : fed(t);

    let at = -1, lain = 0, w = 0, long = 1, thin = 1;
    for (let i = 0; i < d.count; i++) {
      const { x, y, j } = d.pieces[i]!;
      // a row is one stick: it turns whole
      if (j !== at) {
        at = j;
        const h = clamp01((y + 0.8) / 1.6);
        lain = easeInOut(clamp01((feed - y) / LYING));
        w = wound(h, t);
        long = mix(1, STRETCH, w);
        w *= 1 - lain;
        thin = mix(1, thick(h), w);
        turn.setFromAxisAngle(Y, spin - Math.PI * 2 * ahead(h) * w);
        row.copy(bit.q).multiply(turn);
      }
      // the row is a spindle's: its ends bent back into arcs
      const reach = Math.abs(x);
      const side = Math.sign(x);
      const bend = Math.max(1e-4, CURL * w * reach * 2);
      const along = (reach * Math.sin(bend)) / bend;
      const back = (reach * (1 - Math.cos(bend))) / bend;

      v.set(side * along * thin, 0, -side * back * thin - y * lain).applyQuaternion(turn);
      // what has been fed in lies at the foot of the bit
      v.y += Math.max(y, feed) * long;
      v.multiplyScalar(bit.s).applyQuaternion(bit.q).add(bit.p);
      d.sit(i, bit);
      d.put(i, v.x, v.y, v.z);
      aim.copy(row).multiply(q.setFromAxisAngle(X, (-Math.PI / 2) * lain)).multiply(q.setFromAxisAngle(Y, bend));
      d.aim(i, aim);
      d.grow(i, thin);
      d.draw(i, 0, 1, 1 / thin - 1);
      // a stack of plates that shudders
      if (gather > 0) d.slide(i, bit, (hash(j, beat) - 0.5) * 0.05 * gather, 0, (hash(j, beat + 50) - 0.5) * 0.05 * gather);
      d.show(i, Math.max(0.45 * w, 0.5 * gather, 0.6 * lain), w * (reach > 0.33 ? 0.3 : 0.04) + 0.12 * lain);
    }
  },
};
