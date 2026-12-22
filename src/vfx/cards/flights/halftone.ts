import * as THREE from 'three/webgpu';
import { abs, atan, fract, fwidth, length, max, mix as blend, smoothstep, uniform, uv, vec2 } from 'three/tsl';
import { renews } from '../../../engine/Temporal';
import { BACK, FRONT, type Line, type Piece } from '../cuts';
import { newFrame } from '../Double';
import { backOut, bump, easeIn, easeInOut, easeOut, mix, ramp } from '../motion';
import { leap, type Flight, type FlightCtx } from './kit';

/**
 * PAPER PLANE — before the lens the slab loses its weight: it is a sheet of paper, and hands nobody sees fold it.
 * The corners behind, the edges behind, a keel, two wings with the picture on them. It is aimed and thrown, goes once
 * round a loop over the table for the fun of it, skims to its slot, pulls up, springs open and claps down flat: a
 * star of printed dots flies out from under it.
 */

/** Every crease leaves from the nose, a hair above the crown of the case. */
const NOSE = 0.826;
/** The folds, by the angle they make with the middle line: corners, edges, the hem from the nose to a tail corner, the keel. */
const CORNER = Math.PI / 4;
const EDGE = Math.PI / 8;
const HEM = Math.atan2(0.5, NOSE + 0.8);
const KEEL = 0.055;
/** Its thickness as paper (1 = the slab's). */
const PAPER = 0.045;
/** How far the keel closes, and how far the wings stay up. */
const SHUT = 1.1;
const WINGS = 0.4;

const UP = 0.12;
/** When each fold starts: corners, edges, hems, keel. */
const FOLD = [0.07, 0.15, 0.215, 0.25] as const;
const AIM = 0.36;
const THROW = 0.44;
/** The loop; then it skims to its slot and pulls up over it; then it is down. */
const LOOP = [0.55, 0.9] as const;
const OVER = 1.17;
const DOWN = 1.32;
/** The loop's radius, and from which angle to which it goes round (0 the lowest point, going the way of the slot). */
const ROUND = 1.5;
const TURN = [-0.45, 2 * Math.PI + 0.1] as const;
/** How big it is while it flies, for a card that stands as large as this before the lens. */
const SIZE = 1.5;
const FULL = 2;
/** How high over the slot it springs open. */
const LIFT = 0.8;

const X = new THREE.Vector3(1, 0, 0);
const Z = new THREE.Vector3(0, 0, 1);
const f = newFrame();
const sheet = newFrame();
const held = new THREE.Quaternion();
const aimed = new THREE.Quaternion();
const q = new THREE.Quaternion();
const axis = new THREE.Vector3();
const pivot = new THREE.Vector3();
const v = new THREE.Vector3();
/** The picture's own axes: towards the slot, up, out to the eye. */
const along = new THREE.Vector3();
const up = new THREE.Vector3();
const out = new THREE.Vector3();
/** Where the plane is thrown from, the middle of the loop and its radius, over the slot. */
const hand = new THREE.Vector3();
const middle = new THREE.Vector3();
let wide = ROUND;
/** How hard it may swing out of the loop: no further than the picture goes. */
let swing = Infinity;
const over = new THREE.Vector3();
const from = new THREE.Vector3();
const leave = new THREE.Vector3();
const arrive = new THREE.Vector3();
const here = new THREE.Vector3();
const heading = new THREE.Vector3();
const top = new THREE.Vector3();
const wing = new THREE.Vector3();
const basis = new THREE.Matrix4();

/* ── the splash ──────────────────────────────────────────────────────── */

type Float = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;

/** The screen the dots are printed with, the points of the star, how long it lasts (s). */
const DOTS = 0.2;
const POINTS = 11;
const SPLASH = 0.42;

/**
 * What a card claps out of a comic page: a star of dots over the table round it, fat near the card and fine at the
 * points, in two inks a little out of register. It bursts out in a few frames, and is eaten from within.
 */
class Splash {
  readonly mesh: THREE.Mesh;
  private readonly ink = uniform(new THREE.Color());
  private readonly under = uniform(new THREE.Color());
  /** How far out its points are; as far as there is nothing left. */
  private readonly edge = uniform(0);
  private readonly eaten = uniform(0);

  constructor() {
    const size = 5;
    const p = uv().sub(0.5).mul(size) as unknown as V2;
    /** Where one of the inks is, `by` out of register. */
    const print = (by: V2): Float => {
      const q = p.sub(by);
      const screen = vec2(q.x.add(q.y), q.y.sub(q.x)).mul(Math.SQRT1_2 / DOTS).toVar();
      const cell = screen.floor().add(0.5).toVar();
      // every dot is as big as the star is dense at its centre
      const at = vec2(cell.x.sub(cell.y), cell.x.add(cell.y)).mul(Math.SQRT1_2 * DOTS).toVar();
      const r = length(at).toVar();
      const point = abs(fract(atan(at.y, at.x).mul(POINTS / (2 * Math.PI))).sub(0.5)).mul(2);
      const out = this.edge.mul(point.mul(0.45).add(0.55));
      const beside = length(max(abs(at).sub(vec2(0.5, 0.8)), 0));
      const tone = smoothstep(out, out.mul(0.3), r).mul(smoothstep(0, 0.12, beside)).mul(smoothstep(this.eaten.sub(0.15), this.eaten.add(0.3), r));
      const dot = tone.sqrt().mul(0.68).toVar();
      const soft = max(length(fwidth(screen)).mul(0.5), 0.02);
      return smoothstep(dot, dot.sub(soft), length(screen.sub(cell))).mul(smoothstep(0, 0.02, tone)) as unknown as Float;
    };
    const over = print(vec2(0, 0) as unknown as V2).toVar();
    const below = print(vec2(0.07, -0.05) as unknown as V2).toVar();
    const material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
    material.name = 'comic-splash';
    material.colorNode = blend(this.under, this.ink, over);
    material.opacityNode = max(over, below).mul(0.94);
    renews(material, max(over, below).mul(0.6) as unknown as Float);
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2), material);
    this.mesh.name = 'comic-splash';
    this.mesh.renderOrder = 22;
    this.mesh.raycast = () => {};
    this.mesh.visible = false;
  }

  dip(ink: string, under: string): void {
    this.ink.value.set(ink);
    this.under.value.set(under);
  }

  /** The star, `w` seconds after the clap. */
  burst(w: number): void {
    this.mesh.visible = w >= 0 && w < SPLASH;
    this.edge.value = mix(0.9, 2.4, easeOut(ramp(w, 0, 0.15), 3));
    this.eaten.value = mix(0, 2.5, easeInOut(ramp(w, 0.08, SPLASH), 1.5));
  }
}

let splash: Splash | null = null;
/** The one star there is, hidden. Ask for it at boot, so that its program is built with the others. */
export const comicSplash = (): THREE.Mesh => (splash ??= new Splash()).mesh;
/** Two cards may be in the air at once: the last to land has it. */
let holder: FlightCtx | null = null;

/* ── the paper ───────────────────────────────────────────────────────── */

/** Which layer of the dart a facet ends in (0 the middle, 1 the edge, 2 and 3 the corner) and how far from the middle line. */
function facet(p: Piece): { layer: number; at: number } {
  const a = Math.atan2(Math.abs(p.x), NOSE - p.y);
  const layer = Math.min(3, Math.floor(a / EDGE));
  return { layer, at: layer & 1 ? (layer + 1) * EDGE - a : a - layer * EDGE };
}

/** Turn what follows round the crease that leaves the nose at `angle`, `depth` into the sheet. */
function crease(angle: number, depth: number, by: number): void {
  q.setFromAxisAngle(axis.set(Math.sin(angle), -Math.cos(angle), 0), by);
  pivot.set(0, NOSE, depth);
  sheet.p.add(pivot.sub(v.copy(pivot).applyQuaternion(q)).applyQuaternion(sheet.q));
  sheet.q.multiply(q);
}

/** A flap goes over: quick, flat, and lifts a hair as the finger leaves it. */
const press = (t: number, at: number, by: number): number => easeInOut(ramp(t, at, at + by), 2.4) - 0.05 * bump(ramp(t, at + by, at + by + 0.05));
/** …and springs back when it is let go, a little past flat. */
const spring = (t: number, at: number, by = 0.07): number => 1 - backOut(ramp(t, at, at + by), 1.3);

/** The way it will go: out of the hand, round a loop square to the eye, then away to its slot from the players' side. */
function chart(c: FlightCtx): void {
  const { lens, near, side, to } = c;
  along.set(side, 0, 0).applyQuaternion(lens.q);
  up.set(0, 1, 0).applyQuaternion(lens.q);
  out.set(0, 0, 1).applyQuaternion(lens.q);
  // held up to be admired, its nose up the picture; then aimed a little down, where it will go
  held.copy(lens.q).multiply(q.setFromAxisAngle(Z, -0.8 * side)).multiply(q.setFromAxisAngle(X, -0.62));
  aimed.copy(lens.q).multiply(q.setFromAxisAngle(Z, -1.85 * side)).multiply(q.setFromAxisAngle(X, -0.5));
  const k = lens.s / FULL;
  hand.copy(lens.p).addScaledVector(along, -0.8 * k).addScaledVector(up, 0.35 * k);
  wide = ROUND * k;
  middle.copy(lens.p).addScaledVector(up, 0.5 * k);
  // (thrown from low over the table, it has no room to go away from the eye)
  swing = Infinity;
  if (near) middle.addScaledVector(along, 0.3);
  else {
    const room = c.room(middle.addScaledVector(out, -3));
    middle.addScaledVector(along, Math.min(Math.abs(to.p.x) * 0.45 - 0.5, room - wide - 0.6 * SIZE));
    swing = 2.6 * room;
  }
  over.copy(to.p).setY(to.p.y + LIFT);
}

/** From `a`, leaving along `ta`, to `b`, arriving along `tb`. */
function reach(a: THREE.Vector3, ta: THREE.Vector3, b: THREE.Vector3, tb: THREE.Vector3, u: number, to: THREE.Vector3): THREE.Vector3 {
  const uu = u * u;
  const uuu = uu * u;
  return to.set(0, 0, 0)
    .addScaledVector(a, 2 * uuu - 3 * uu + 1).addScaledVector(ta, uuu - 2 * uu + u)
    .addScaledVector(b, 3 * uu - 2 * uuu).addScaledVector(tb, uuu - uu);
}

/** How far round the loop: it hangs for a moment at the top. */
function round(t: number): number {
  const k = ramp(t, LOOP[0], LOOP[1]);
  return mix(TURN[0], TURN[1], k + (0.35 * Math.sin(2 * Math.PI * k)) / (2 * Math.PI) + 0.12 * k * (1 - k));
}

/** Where it is at second `t`, between the throw and the slot. */
function path(t: number, to: THREE.Vector3): THREE.Vector3 {
  const w = round(t);
  from.copy(middle).addScaledVector(along, wide * Math.sin(w)).addScaledVector(up, -wide * Math.cos(w));
  if (t >= LOOP[0] && t <= LOOP[1]) return to.copy(from);
  const way = v.copy(along).multiplyScalar(Math.cos(w)).addScaledVector(up, Math.sin(w));
  if (t < LOOP[0]) {
    leave.set(0, 1, 0).applyQuaternion(aimed);
    const far = hand.distanceTo(from);
    return reach(hand, leave.multiplyScalar(far), from, arrive.copy(way).multiplyScalar(far), ramp(t, THROW, LOOP[0]), to);
  }
  const far = from.distanceTo(over);
  leave.copy(way).multiplyScalar(Math.min(far * 1.15, swing));
  // (from the bottom of the picture up, whichever way the table lies in it)
  return reach(from, leave, over, arrive.copy(up).setY(0).setLength(far * 0.35).setY(far * 0.3), ramp(t, LOOP[1], OVER), to);
}

/** Nose along the path. Its back is to the middle of the loop, but it always lets the eye see the picture on it. */
function steer(t: number, to: THREE.Quaternion): void {
  path(t - 0.002, here);
  path(t + 0.002, heading).sub(here).normalize();
  const w = round(t);
  top.copy(out).addScaledVector(along, -0.9 * Math.sin(w)).addScaledVector(up, 0.9 * Math.cos(w));
  wing.crossVectors(heading, top).normalize();
  top.crossVectors(wing, heading);
  to.setFromRotationMatrix(basis.makeBasis(wing, heading, top));
  path(t, here);
}

export const halftone: Flight = {
  seconds: DOWN,
  launch: 0.02,
  across: 2.4,

  cut() {
    // (the two level cuts part no fold: they keep the shine of the case's border from running down the creases)
    const lines: Line[] = [[1, 0, 0], [0, 1, 0.721], [0, 1, -0.61]];
    for (const a of [KEEL, HEM, EDGE, 2 * EDGE - HEM, CORNER - KEEL, CORNER, CORNER + KEEL, CORNER + HEM, 3 * EDGE, 4 * EDGE - HEM, 4 * EDGE - KEEL]) {
      for (const s of [-1, 1]) lines.push([Math.cos(a), s * Math.sin(a), s * Math.sin(a) * NOSE]);
    }
    return { kind: 'chop', lines };
  },

  stage(c, tl) {
    const { fx, to } = c;
    const say = (at: number, key: string, volume: number, rate = 1, pan = 0): void => {
      tl.call(() => fx.sfx(key, { volume, rate, pan, pitchJitter: 0.03 }), [], at);
    };
    say(FOLD[0] + 0.03, 'foley/paper', 0.5, 1.1);
    say(FOLD[1] + 0.03, 'foley/paper-3', 0.5, 1.16);
    say(FOLD[3] + 0.02, 'foley/paper-2', 0.5, 1);
    say(OVER - 0.05, 'vfx_halftone', 0.5, 1.1, c.pan);

    // the way it went stays in the air, dashed, as on the page of a comic
    chart(c);
    const last = path(THROW, new THREE.Vector3());
    let gone = 0;
    for (let k = 1, due = 1; k <= 400; k++) {
      const when = mix(THROW, OVER, k / 400);
      path(when, here);
      gone += here.distanceTo(last);
      if (gone >= due && when < OVER - 0.06) {
        due += 0.36;
        const at = here.toArray() as [number, number, number];
        const dir = here.clone().sub(last).normalize().toArray() as [number, number, number];
        const dash = (size: number, stretch: number, color: string, intensity: number): void => fx.burst({
          count: 1, at, velocity: { dir, speed: 0.05 }, life: mix(0.75, 0.4, k / 400), size, endScale: 1, color,
          shape: 'square', blend: 'alpha', stretch, intensity,
        });
        // paper on a line of ink: it reads over the dark table and over the cream one. The last of it goes with the plane
        tl.call(() => {
          dash(0.07, 62, '#14110E', 0.55);
          dash(0.046, 90, '#F2EDE4', 0.95);
        }, [], when + 0.04);
      }
      last.copy(here);
    }
    if (!comicSplash().parent) c.vfx.root.add(comicSplash());
    fx.onDispose(() => {
      if (holder !== c) return;
      holder = null;
      comicSplash().visible = false;
    });
    tl.call(() => {
      holder = c;
      splash!.dip(c.primary, c.secondary);
      splash!.mesh.position.copy(to.p).setY(to.p.y + 0.14);
      const age = { t: 0 };
      fx.tween(age, {
        t: SPLASH, duration: SPLASH, ease: 'none',
        onUpdate: () => {
          if (holder === c) splash!.burst(age.t);
        },
      });
      fx.burst({
        count: 16, at: [to.p.x, 0.14, to.p.z], ring: { radius: [0.5, 0.8] },
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1.6, 3.6], radial: [0.8, 2] },
        life: [0.8, 1.3], size: [0.05, 0.1], color: [c.primary, c.secondary, '#F2EDE4'], gravity: 6, drag: 1.6,
        shape: 'shard', blend: 'alpha', solid: 'print', crowd: 1, spin: [-8, 8], intensity: 0.5,
      });
    }, [], DOWN - 0.01);
  },

  // (low over the table they would burn its paint)
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.16)) * (1 - easeInOut(ramp(t, 0.82, 1))),

  pose(c, t) {
    const { d, lens, to } = c;
    chart(c);
    // the whole of it: before the lens, along its way, over the slot, down
    if (t < THROW) {
      leap(c, t, UP, f);
      const turn = easeInOut(ramp(t, 0.14, 0.34));
      f.q.slerp(held, turn).slerp(aimed, easeInOut(ramp(t, AIM, THROW)));
      f.p.lerp(hand, turn);
      // drawn back before the throw
      f.p.add(v.set(0, -0.45 * easeInOut(ramp(t, AIM, THROW)), 0).applyQuaternion(aimed));
    } else {
      steer(Math.min(t, OVER), f.q);
      f.q.copy(q.slerpQuaternions(aimed, f.q, easeInOut(ramp(t, THROW, LOOP[0]))));
      f.p.copy(here).addScaledVector(v.set(0, 1, 0).applyQuaternion(aimed), -0.45 * (1 - easeOut(ramp(t, THROW, THROW + 0.06))));
      f.s = lens.s * mix(1, SIZE / FULL, easeInOut(ramp(t, THROW, LOOP[0] + 0.04)));
      // it pulls up square to the eye, and falls on its back
      const open = ramp(t, OVER - 0.1, OVER);
      f.q.slerp(lens.q, easeInOut(open));
      f.q.slerp(to.q, easeIn(ramp(t, OVER, DOWN), 1.7));
      f.p.y -= LIFT * easeIn(ramp(t, OVER, DOWN), 2);
      f.s = mix(f.s, to.s, easeInOut(ramp(t, OVER - 0.06, DOWN)));
    }

    const paper = mix(1, PAPER, easeOut(ramp(t, 0.03, UP))) + (1 - PAPER) * easeIn(ramp(t, DOWN - 0.045, DOWN), 2);
    d.thick.value = paper;
    const shut = SHUT * backOut(ramp(t, FOLD[3], FOLD[3] + 0.1), 1.8) * spring(t, OVER - 0.13);
    const wings = WINGS * Math.min(1, shut / SHUT);
    const level = Math.atan2(Math.sin(KEEL) * Math.sin(shut), Math.cos(KEEL));
    for (let i = 0; i < d.count; i++) {
      const p = d.pieces[i]!;
      const s = p.x < 0 ? -1 : 1;
      const { layer, at } = facet(p);
      const late = s * c.side > 0 ? 0 : 0.02;
      sheet.p.set(0, 0, 0);
      sheet.q.setFromAxisAngle(X, level);
      crease(0, FRONT * paper, s * shut);
      if (at > KEEL) crease(s * KEEL, FRONT * paper, -s * (shut - wings));
      if (at > HEM) crease(s * HEM, (4 * BACK - 3 * FRONT) * paper, -s * Math.PI * press(t, FOLD[2] + late, 0.05) * spring(t, OVER - 0.12, 0.05));
      if (layer === 1 || layer === 2) crease(s * EDGE, (2 * BACK - FRONT) * paper, -s * Math.PI * press(t, FOLD[1] + late, 0.065) * spring(t, OVER - 0.08));
      if (layer > 1) crease(s * CORNER, BACK * paper, -s * Math.PI * press(t, FOLD[0] + late, 0.075) * spring(t, OVER - 0.03));
      v.set(p.x, p.y, 0).applyQuaternion(sheet.q).add(sheet.p).multiplyScalar(f.s).applyQuaternion(f.q).add(f.p);
      d.put(i, v.x, v.y, v.z);
      d.aim(i, q.multiplyQuaternions(f.q, sheet.q));
      d.size[i] = f.s;
      d.show(i, 0);
    }
  },
};
