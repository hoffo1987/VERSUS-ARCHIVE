import * as THREE from 'three/webgpu';
import { abs, attribute, dot, exp, float, floor, fract, mix as blend, normalView, positionViewDirection, sin, step, vec3 } from 'three/tsl';
import { SLAB, slotCenter } from '../../../engine/layout';
import { _internal } from '../../meshFx';
import { shared } from '../../shared';
import type { FxScope } from '../../VFXManager';
import { mixFrames, newFrame, type Frame } from '../Double';
import { bump, decay, easeIn, easeInOut, easeOut, hash, mix, ramp, steps } from '../motion';
import { dusk, leap, type Flight, type FlightCtx } from './kit';

/**
 * ARC — the card stops being matter. Before the lens it draws sparks out of everything that is metal, blinks to its own
 * negative — black, its picture drawn in light — and is not there any more: it is a bolt, and the bolt goes round the
 * vault, a corner of the table, the rail at the back, the pedestal, the air above the slot, and stands for an instant
 * wherever it touches. Whenever it leaves, the negative stays behind, burnt into the air. Then the whole path lights up
 * at once and comes down on the slot.
 */

/** It is before the lens; it is charged; it is gone. */
const UP = 0.14;
const GO = 0.3;
/** From one departure to the next, and how long the bolt runs between two places. */
const HOP = 0.125;
const RUN = 0.036;
/** The corner, the rail, the pedestal, over the slot. */
const STOPS = 4;
const STRIKE = GO + STOPS * HOP + 0.04;
const LAND = STRIKE + 0.032;
const SECONDS = 1.0;

/** Copy 0 is the card before the lens, 1 to 4 stand at the stops; the last one goes home. */
const arrives = (k: number): number => GO + (k - 1) * HOP + RUN;
const leaves = (k: number): number => (k === STOPS ? STRIKE : GO + k * HOP);

const now = newFrame();
const live = newFrame();
const stop = Array.from({ length: STOPS + 1 }, newFrame);
const v = new THREE.Vector3();
const way = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const q = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

/** Where it stands on its way round: a wide zigzag that ends over the slot, square to the lens and thrown askew. */
function stops(c: FlightCtx): void {
  const { lens, to } = c;
  // the first jump goes away from the seat in the front row, over it in the back row: the last two never overlap
  const hand = c.slot > 3 ? -c.side : c.side;
  const place = (k: number, x: number, y: number, z: number, s: number, roll: number, yaw: number): void => {
    const f = stop[k]!;
    f.p.set(x, y, z);
    f.q.copy(lens.q).multiply(q.setFromAxisAngle(Z, roll)).multiply(q.setFromAxisAngle(Y, yaw));
    f.s = s;
  };
  place(0, lens.p.x, lens.p.y, lens.p.z, lens.s, 0, 0);
  place(1, hand * 6.2, 1.3, 2.1, 1.5, -hand * 0.3, -hand * 0.42);
  place(2, -hand * 4.6, 1.25, -3.6, 1.7, hand * 0.26, hand * 0.38);
  // where the card keeps low it does so for the next hand, which already stands over the pedestal: it passes above it
  if (c.near) place(3, 0, 3.4, -0.9, 1.3, -hand * 0.22, -hand * 0.3);
  else place(3, 0, 1.8, -0.5, 1.6, -hand * 0.22, -hand * 0.3);
  place(4, to.p.x, c.slot > 3 ? 1.75 : 2.15, to.p.z, 1.7, -c.side * 0.12, -c.side * 0.22);
}

/** The light of the character: the livelier of its two colours, never a dark one. */
function rays(primary: string, secondary: string): THREE.Color {
  const o = { h: 0, s: 0, l: 0 };
  const life = (hex: string): number => {
    new THREE.Color(hex).getHSL(o, THREE.SRGBColorSpace);
    return o.l < 0.2 ? o.l : o.s * (1 - Math.abs(o.l - 0.55)) + 0.35;
  };
  const c = new THREE.Color(life(primary) >= life(secondary) ? primary : secondary);
  c.getHSL(o, THREE.SRGBColorSpace);
  return c.setHSL(o.h, o.s > 0.2 ? Math.max(o.s, 0.7) : o.s, Math.min(0.66, Math.max(o.l, 0.5)), THREE.SRGBColorSpace);
}

/** Before the lens: it jumps there and shivers with what it has in it. How much that is, 0..1. */
function charged(c: FlightCtx, t: number, out: Frame): number {
  leap(c, t, UP, out);
  const charge = easeIn(ramp(t, UP - 0.02, GO), 1.4);
  const beat = steps(t, 60) * 60;
  out.p.addScaledVector(v.set(1, 0, 0).applyQuaternion(c.lens.q), (hash(beat, 2) - 0.5) * 0.05 * charge);
  out.p.addScaledVector(v.set(0, 1, 0).applyQuaternion(c.lens.q), (hash(beat, 3) - 0.5) * 0.04 * charge);
  return charge;
}

/** At stop `k`: flung there, it overruns the place and swings back; from the last one it falls into the slot. */
function thrown(c: FlightCtx, k: number, t: number, out: Frame): void {
  const f = stop[k]!;
  const hit = Math.max(0, t - arrives(k));
  way.subVectors(f.p, stop[k - 1]!.p).normalize();
  out.p.copy(f.p).addScaledVector(way, 0.34 * decay(hit, 26) * Math.cos(hit * 34));
  out.q.copy(f.q).multiply(q.setFromAxisAngle(X, 0.3 * decay(hit, 20)));
  out.s = f.s * (1 + 0.22 * decay(hit, 40));
  if (k === STOPS) mixFrames(out, c.to, easeIn(ramp(t, STRIKE, LAND), 1.6), out);
}

/** The current is still in it when it gets somewhere, and in it again before the last blow. */
const crackling = (k: number, t: number): boolean => (t >= arrives(k) && t < arrives(k) + 0.03) || (k === STOPS && t > STRIKE - 0.025 && t < STRIKE);

/** The current goes through it: a blink of its negative, then for good. */
const negative = (t: number): boolean => (t > 0.182 && t < 0.2) || t > 0.232;

/** No wider than the bolt that leaves from there: 0 whole, 1 a line. */
const thinned = (t: number): number => easeIn(ramp(t, GO - 0.012, GO + 0.03), 0.7);

/** One crooked line of light. */
interface Stroke {
  /** Half its width at the root and at the tip. */
  wide: number;
  tip?: number;
  /** How far it strays, as a share of its length. */
  stray: number;
  /** The second its head leaves, how long it takes to arrive, how long it glows. */
  at: number;
  run: number;
  glow: number;
  power?: number;
  forks?: number;
  /** Part of the path of the card: it lights up again every time the card jumps, and dies with the last blow. */
  path?: boolean;
}

/**
 * All the lightning of one flight, written beforehand in one mesh: every vertex knows the second at which the bolt
 * goes through it. One clock runs it all.
 */
class Storm {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly beat: number[] = [];
  private readonly kind: number[] = [];
  private readonly index: number[] = [];
  private dice: number;

  constructor(private readonly eye: THREE.Vector3, seed: number) {
    this.dice = seed * 97;
  }

  private roll(): number {
    return hash(this.dice++, 3);
  }

  stroke(a: THREE.Vector3, b: THREE.Vector3, o: Stroke): void {
    const pts = this.crooked(a, b, o.stray);
    const { tip = o.wide * 0.7, power = 1, path = false } = o;
    // the white of it, and the light round it
    this.tube(pts, o.wide, tip, o.at, o.run, o.glow, power, path, 0);
    this.tube(pts, o.wide * 3.4, tip * 3.4, o.at, o.run, o.glow, power, path, 1);
    for (let i = 0; i < (o.forks ?? 0); i++) {
      const k = Math.floor((0.12 + 0.7 * this.roll()) * (pts.length - 1));
      const root = pts[k]!;
      way.subVectors(b, a).applyAxisAngle(this.eye, (this.roll() < 0.5 ? -1 : 1) * (0.35 + 0.5 * this.roll())).multiplyScalar(0.12 + 0.2 * this.roll());
      this.stroke(root, way.clone().add(root), {
        wide: o.wide * 0.5, tip: 0.002, stray: o.stray * 1.5, at: o.at + (o.run * k) / (pts.length - 1), run: o.run * 0.6, glow: o.glow * 0.35, power: power * 0.7,
      });
    }
  }

  /** Kinks at every scale, mostly across the picture. */
  private crooked(a: THREE.Vector3, b: THREE.Vector3, stray: number): THREE.Vector3[] {
    let pts = [a, b];
    let amp = a.distanceTo(b) * stray;
    for (let step = a.distanceTo(b); step > 0.3 && pts.length < 40; step /= 2) {
      const next = [a];
      for (let i = 1; i < pts.length; i++) {
        const p = pts[i - 1]!;
        const e = pts[i]!;
        v.subVectors(e, p).cross(this.eye).normalize();
        const m = p.clone().lerp(e, 0.34 + 0.32 * this.roll());
        m.addScaledVector(v, (this.roll() * 2 - 1) * amp).addScaledVector(this.eye, (this.roll() - 0.5) * amp * 0.5);
        next.push(m, e);
      }
      pts = next;
      amp *= 0.55;
    }
    return pts;
  }

  private tube(pts: THREE.Vector3[], r0: number, r1: number, at: number, run: number, glow: number, power: number, path: boolean, shell: number): void {
    const SIDES = 5;
    const base = this.pos.length / 3;
    const last = pts.length - 1;
    for (let i = 0; i <= last; i++) {
      const p = pts[i]!;
      way.subVectors(pts[Math.min(last, i + 1)]!, pts[Math.max(0, i - 1)]!).normalize();
      right.crossVectors(way, this.eye).normalize();
      up.crossVectors(right, way);
      const r = mix(r0, r1, i / last);
      for (let k = 0; k < SIDES; k++) {
        const w = (k / SIDES) * Math.PI * 2;
        v.copy(right).multiplyScalar(Math.cos(w)).addScaledVector(up, Math.sin(w));
        this.nor.push(v.x, v.y, v.z);
        this.pos.push(p.x + v.x * r, p.y + v.y * r, p.z + v.z * r);
        this.beat.push(at + (run * i) / last, glow, power);
        this.kind.push(shell, path ? 1 : 0);
        if (i === last) continue;
        const n = base + i * SIDES;
        const e = (k + 1) % SIDES;
        this.index.push(n + k, n + e, n + SIDES + k, n + e, n + SIDES + e, n + SIDES + k);
      }
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('beat', new THREE.Float32BufferAttribute(this.beat, 3));
    g.setAttribute('kind', new THREE.Float32BufferAttribute(this.kind, 2));
    g.setIndex(this.index);
    return g;
  }
}

/** What the bolts are made of. `clock` runs them, `again` lights the path up once more, `held` lets go of it. */
const arcs = shared<{ color: THREE.Color; clock: number; again: number; held: number }>(({ color, clock, again, held }) => {
  const beat = attribute('beat', 'vec3') as unknown as THREE.Node<'vec3'>;
  const kind = attribute('kind', 'vec2') as unknown as THREE.Node<'vec2'>;
  const age = clock.sub(beat.x);
  const flick = fract(sin(floor(clock.mul(60)).mul(12.99).add(beat.y.mul(78.23))).mul(4375.85)).mul(0.5).add(0.5);
  const lit = exp(age.div(beat.y).mul(-3.2)).mul(flick).add(again.mul(kind.y)).mul(blend(float(1), held, kind.y)).mul(beat.z).mul(step(0, age)).toVar();
  const round = abs(dot(normalView, positionViewDirection));
  const core = blend(color, vec3(1, 1, 1), lit.min(1).mul(0.8)).mul(lit.mul(5));
  return { colorNode: blend(core, color.mul(lit.min(1.4)).mul(round.pow(2)).mul(1.5), kind.x), renewed: lit.mul(0.6).min(0.8) };
});
function boltMaterial(fx: FxScope, ray: THREE.Color) {
  const material = fx.track(_internal.additive(THREE.FrontSide));
  return { material, ...arcs(material, { color: ray.clone(), clock: 0, again: 0, held: 1 }) };
}

/** Its program, drawn once at boot (`VFXManager.stageKit`). */
export function warmBolts(fx: FxScope, park: THREE.Object3D): void {
  const storm = new Storm(Z, 1);
  storm.stroke(new THREE.Vector3(), Y, { wide: 0.01, stray: 0.1, at: 0, run: 0.01, glow: 1 });
  park.add(new THREE.Mesh(storm.geometry(), boltMaterial(fx, new THREE.Color()).material));
}

/** A point on the frame of a slab at `f`: `u` goes round it once, 0..1, from the upper left corner. */
function rim(f: Frame, u: number): THREE.Vector3 {
  const w = (u - Math.floor(u)) * 5.2;
  const p = new THREE.Vector3();
  if (w < 1) p.set(w - 0.5, 0.8, 0);
  else if (w < 2.6) p.set(0.5, 1.8 - w, 0);
  else if (w < 3.6) p.set(3.1 - w, -0.8, 0);
  else p.set(-0.5, w - 4.4, 0);
  return p.multiplyScalar(1.03).setZ(0.09).multiplyScalar(f.s).applyQuaternion(f.q).add(f.p);
}

/** Lay something flat on the face of a slab that stands at `f`. */
function hang(o: THREE.Object3D, f: Frame): void {
  o.quaternion.copy(f.q);
  o.scale.setScalar(f.s);
  o.position.copy(f.p).addScaledVector(v.set(0, 0, 1).applyQuaternion(f.q), (SLAB.D / 2 + 0.012) * f.s);
}

/** How much of the light of the path comes back: every jump goes through all of it, the last one most. */
const surge = (t: number): number => {
  let s = 1.5 * decay(t - STRIKE + 0.012, 11);
  for (let k = 1; k < STOPS; k++) s += 0.6 * decay(t - leaves(k), 22);
  return s;
};

export const lightning: Flight = {
  seconds: SECONDS,
  launch: 0.02,
  land: LAND,

  cut: () => ({ kind: 'whole', count: STOPS + 1 }),

  // full before the lens; near the table the bolts give the light
  lamps: (_, t) => easeInOut(ramp(t, 0.02, 0.16)) * mix(1, 0.32, ramp(t, GO, GO + 0.02)) * (1 - ramp(t, STRIKE - 0.02, LAND)),

  stage(c, tl) {
    const { fx, d, sm, lens, to } = c;
    const ray = rays(c.primary, c.secondary);
    const tint = `#${ray.getHexString()}`;
    d.glow.value.copy(ray).lerp(new THREE.Color('#FFFFFF'), 0.5).multiplyScalar(2.4);
    d.hot.value.copy(ray).multiplyScalar(0.45);
    stops(c);
    const eye = new THREE.Vector3(0, 0, 1).applyQuaternion(lens.q);
    const storm = new Storm(eye, c.player * 7 + c.slot + 1);

    // before the lens: sparks walk round its frame, and it reaches for the metal of the vault
    for (let i = 0; i < 12; i++) {
      const u = hash(i, 21);
      const at = UP - 0.02 + (GO - UP - 0.02) * (i / 12);
      storm.stroke(rim(lens, u), rim(lens, u + 0.09 + 0.13 * hash(i, 22)), { wide: 0.009, stray: 0.2, at, run: 0.02, glow: 0.06, power: 0.9 });
    }
    const metal: [number, number, number, number, number][] = [
      [0.66, -6.4, 0.2, 2.6, 0.15], [0.36, 6.2, 0.2, 2.6, 0.17], [0.98, -4.4, 1.3, -4.1, 0.19], [0.22, 4.8, 1.3, -4.1, 0.205], [0.72, -4.6, 0.2, 0, 0.225], [0.3, 4.4, 0.2, 0, 0.24],
    ];
    for (const [u, x, y, z, at] of metal) storm.stroke(rim(lens, u), new THREE.Vector3(x, y, z), { wide: 0.014, tip: 0.024, stray: 0.09, at, run: 0.02, glow: 0.1, forks: 2 });

    // the path: the cards hang in front of it, far enough that it never crosses a face, turned as they are
    const behind = (k: number): THREE.Vector3 => stop[k]!.p.clone().addScaledVector(eye, -0.36 * stop[k]!.s);
    for (let k = 1; k <= STOPS; k++) {
      storm.stroke(behind(k - 1), behind(k), { wide: k === 1 ? 0.006 : 0.03, tip: 0.03, stray: 0.1, at: leaves(k - 1), run: RUN, glow: 1.1, forks: 3, path: true });
      for (let i = 0; i < 4; i++) {
        const u = hash(i, 30 + k);
        storm.stroke(rim(stop[k]!, u), rim(stop[k]!, u + 0.1 + 0.12 * hash(i, 40 + k)), { wide: 0.01, stray: 0.22, at: arrives(k) + 0.012 + i * 0.018, run: 0.014, glow: 0.05 });
      }
    }
    // the last one falls from the ceiling, through the card
    const sky = new THREE.Vector3(to.p.x + c.side * 0.5, 9.2, to.p.z - 1.2);
    storm.stroke(sky, behind(STOPS), { wide: 0.045, stray: 0.08, at: STRIKE - 0.012, run: 0.012, glow: 0.11, forks: 5 });
    storm.stroke(behind(STOPS), to.p, { wide: 0.05, stray: 0.05, at: STRIKE, run: LAND - STRIKE, glow: 0.1 });
    // what is left of it jumps from frame to frame over the seats round about
    const seat = newFrame();
    seat.q.copy(to.q);
    for (let k = 0; k < 7; k++) {
      slotCenter(c.player, k, seat.p);
      const far = seat.p.distanceTo(to.p);
      if (k === c.slot || far > 3.4) continue;
      for (let i = 0; i < 3; i++) {
        storm.stroke(rim(to, hash(k, i)), rim(seat, hash(k, i + 3)), {
          wide: 0.013, tip: 0.008, stray: 0.2, at: LAND + 0.01 + 0.055 * i + 0.03 * hash(k, i + 6) + 0.012 * far, run: 0.02, glow: 0.075, forks: 1,
        });
      }
    }
    for (let i = 0; i < 9; i++) {
      const u = hash(i, 51);
      storm.stroke(rim(to, u), rim(to, u + 0.1 + 0.16 * hash(i, 52)), { wide: 0.009, stray: 0.2, at: LAND + 0.02 + i * 0.024, run: 0.014, glow: 0.06 });
    }

    const { material, clock, again, held } = boltMaterial(fx, ray);
    const bolts = fx.add(new THREE.Mesh(storm.geometry(), material));
    bolts.frustumCulled = false;
    bolts.renderOrder = 26;

    // the picture drawn in light, over the black of each negative
    const etched = stop.map((_, k) => fx.ghost(c.slab, { color: ray, opacity: 0, intensity: k ? 1.6 : 2.1, portrait: 1 }));

    const play = (): void => {
      const t = tl.time();
      stops(c);
      clock.value = t;
      again.value = surge(t);
      held.value = 1 - ramp(t, LAND + 0.01, LAND + 0.09);
      etched.forEach(({ object, opacity }, k) => {
        if (k === 0) {
          const thin = thinned(t);
          charged(c, t, live);
          hang(object, live);
          object.scale.x *= 1 - 0.97 * thin;
          opacity.value = negative(t) ? 1 - thin : 0;
          return;
        }
        thrown(c, k, t, live);
        hang(object, live);
        const since = t - leaves(k);
        const lit = crackling(k, t) ? 1.25 : 0;
        const kept = k < STOPS && since >= 0 ? (0.45 * decay(since, 5) + 0.3 + 0.35 * Math.min(1, surge(t))) * (1 - ramp(t, STRIKE + 0.02, LAND + 0.035)) : 0;
        opacity.value = lit + kept;
      });
    };
    play();
    tl.to({}, { duration: SECONDS + 0.32, ease: 'none', onUpdate: play }, 0);

    dusk(c, tl, 0.42, UP - 0.02, LAND - 0.01, 0.12);
    tl.call(() => fx.sfx('foley/surge', { volume: 0.6 }), [], UP - 0.02);
    tl.call(() => fx.sfx('foley/surge-2', { volume: 0.55, pan: -c.pan, panEnd: c.pan }), [], GO);
    for (let k = 1; k <= STOPS; k++) {
      const { p } = stop[k]!;
      const at = p.clone();
      const from = stop[k - 1]!.p.clone();
      tl.call(() => {
        // from behind it: the light is for the vault, not for its face
        sm.impact?.fire(at, { color: tint, intensity: 34, duration: 0.14 });
        fx.light([at.x, at.y + 0.5, at.z - 0.9], { color: tint, intensity: 14, distance: 7, duration: 0.16 });
        way.subVectors(at, from).normalize();
        fx.burst({
          count: 22, at, spread: [0.6, 0.6, 0.3], velocity: { dir: [way.x, way.y + 0.3, way.z], cone: 0.7, speed: [2.5, 7] },
          life: [0.16, 0.42], size: [0.012, 0.028], color: ['#FFFFFF', ray], gravity: 6, drag: 1.2, shape: 'spark', stretch: 5, intensity: 2.2,
        });
      }, [], arrives(k));
    }
    tl.call(() => {
      sm.impact?.fire(new THREE.Vector3(to.p.x, 1.1, to.p.z), { color: tint, intensity: 26, duration: 0.24 });
      fx.sfx('vfx_lightning', { volume: 0.62, pan: c.pan });
    }, [], LAND - 0.01);
  },

  pose(c, t) {
    const { d } = c;
    stops(c);
    const charge = charged(c, t, now);
    // it stutters; less on the way, where one has only a moment to see who it is
    if (t < STRIKE) d.glowing.value += charge * (hash(steps(t, 60) * 60, 1) - 0.35) * (t < GO ? 1.6 : 0.45);

    // the one that is alive now, and where the ones to come are waiting, unseen
    let k = 0;
    while (k < STOPS && t >= leaves(k)) k++;
    const next = k < STOPS && t > leaves(k) - 0.045 ? k + 1 : k;

    const thin = thinned(t);
    d.sit(0, thin < 1 ? now : stop[k]!);
    d.wear(0, 0, negative(t) ? 0.95 : 0);
    d.show(0, 0, 0, thin, thin < 1 ? 0 : 1);
    d.grow(0, 1 - 0.97 * thin);
    d.draw(0, 0, 1, 1 / (1 - 0.97 * thin) - 1);

    for (let i = 1; i <= STOPS; i++) {
      if (t < arrives(i)) {
        d.sit(i, stop[Math.max(1, next)]!);
        d.show(i, 0, 0, 0, 1);
        continue;
      }
      thrown(c, i, t, live);
      d.sit(i, live);
      const black = crackling(i, t) || (i < STOPS && t >= leaves(i));
      d.wear(i, 0, black ? 0.95 : 0);
      if (i < STOPS) {
        d.show(i, 0, 0, 0, easeOut(ramp(t, STRIKE + 0.012 * i, SECONDS - 0.016 * (STOPS - i)), 1.2));
        continue;
      }
      // on the way down it is a bolt again, white-hot when it hits; then only its own light, going down
      const fall = ramp(t, STRIKE, LAND);
      const cool = 1 - ramp(t, LAND, SECONDS - 0.01);
      d.show(i, 0, 0, 0.86 * (t < LAND ? ramp(fall, 0, 0.2) : cool ** 5));
      if (t > LAND) d.glowing.value += 0.8 * cool ** 2;
      const slim = 1 - 0.7 * bump(fall);
      d.grow(i, slim);
      d.draw(i, 0, 1, (1 + 1.1 * bump(fall)) / slim - 1);
    }
  },
};
