import * as THREE from 'three/webgpu';
import { CANONICAL_FACE, portraitFrame } from '../../data/portraitFrames';
import type { Slab } from '../../engine/SlabFactory';
import { formFactor } from '../../engine/formFactor';
import { PEDESTAL } from '../../engine/layout';
import { WINDOW } from '../../engine/slabParts';
import { killSlabTweens } from '../../game/tableFx';
import type { VFXManager } from '../VFXManager';
import { frameOf, lensFrame, mixFrames, newFrame, type Frame } from './Double';
import { canFly, lampsOn, landCard } from './fly';
import { hush } from './hush';
import { bump, curve, decay, easeIn, easeInOut, easeOut, hash, mix, ramp } from './motion';

/**
 * The reroll: nobody wants the card on the pedestal, and the archive takes it back. One blow and it is a web of
 * cracks; it leaps at the lens and goes to pieces, and for a moment they hang there with the face still in them. Then
 * the iris opens underneath and drinks them: they turn round it, faster and faster, drawn out thin, and go down one
 * after the other. The eyes stay behind, look at us, and go last. The iris snaps shut.
 */

/* ── the blow ───────────────────────────────────────────────────────────── */
/**
 * One web of cracks for every card. Three of its pieces are large enough to hold a look, each this far from the blow
 * and on this ring and spoke: one for a small face, one above and one below for a larger face or for an eye alone.
 * The blow falls where the right one of them comes to lie over the eyes.
 */
const WEB = { spokes: 12, seed: 280 } as const;
interface Hold {
  dx: number;
  dy: number;
  i: number;
  j: number;
}
const SMALL: Hold = { dx: 0.085, dy: 0.409, i: 6, j: 1 };
const ABOVE: Hold = { dx: 0.014, dy: 0.659, i: 7, j: 1 };
const BELOW: Hold = { dx: 0.243, dy: -0.544, i: 7, j: 8 };
/** Faces are measured against their usual size (over the height of the portrait); this large, only one eye fits. */
const USUAL = 0.19;
const HUGE = 0.44;

/* ── beats, s ───────────────────────────────────────────────────────────── */
/** The web has run to the frame, and the card leaps. */
const LEAP = 0.07;
const RISE = 0.2;
const BREAK = 0.18;
/** The iris opens. The first pieces go, the others follow from the outside in, each this long on its way. */
const DRINK = 0.4;
const FOLLOW = 0.22;
const FALL = 0.4;
/** The eyes hold out, then go, faster. */
const LAST = 0.86;
const PLUNGE = 0.26;
const SHUT = LAST + PLUNGE;
/** The leaves of the iris meet. */
const SNAP = 0.06;
const SECONDS = SHUT + SNAP + 0.02;
/** How much of the breaking glass is heard backwards. */
const BACK = 0.62;

/* ── before the lens ────────────────────────────────────────────────────── */
/** How big the card is there, and how much of the picture's height, or of its width, it fills while it is whole. */
const SIZE = 1.9;
const FILL = [0.46, 0.5] as const;
/** Height in the slab of the line from the eye to the iris, and of the point the pieces fly away from. */
const AXIS = -0.02;
const MIDDLE = -0.3;
/** How far apart they fly, and how far out of their plane. */
const APART = 1.32;
const DEEP = 0.95;
/** The eyes come to stand here over the axis, this much nearer and bigger, while the rest goes. */
const STANDS = 0.17;
const NEARER = 2.8;
const BIGGER = 1.4;

/* ── the way down ───────────────────────────────────────────────────────── */
/** How far it all turns while it waits, and how much more each piece turns on its way (rad). */
const STIR = 0.5;
const WIND = Math.PI * 2.7;
/** The eyes hardly turn: they look at the lens as long as they can. */
const HELD = 0.3;
/** Thrown out before it is drawn in: how much wider than it hung. The eyes are not: they fall. */
const FLUNG = 1.35;
/** The hole is this wide for them, and a piece is this big when it passes; the eyes just fit. */
const NECK = 0.06;
const THREAD = 0.075;
const FITS = 0.17;
const DRAWN = 3;
/** How deep under the edge of the iris they are gone. */
const GONE = 0.02;

/* ── the room ───────────────────────────────────────────────────────────── */
/** It goes this dark, and the lens opens. */
const DUSK = 0.28;
const APERTURE = 2.1;
/**
 * The lens turns to the iris, this much of the way, and comes nearer: twice in parts of its distance from the card, at
 * last of that from the table.
 */
const LOOK = [0.55, 0.72, 0.82] as const;
const DIVE = [0.085, 0.27, 0.5] as const;
/** On a phone held sideways the header hangs over the table: all of it happens lower, by this much of half the picture. */
const LOWER = 0.3;
const WARM = new THREE.Color('#FFE6C4');
const UP = new THREE.Vector3(0, 1, 0);
const FORE = new THREE.Vector3(0, 0, 1);

const now = newFrame();
const from = newFrame();
const lens = newFrame();
const soon = newFrame();
/** The axis of the whirl: before the lens, over the iris, in it. */
const top = new THREE.Vector3();
const over = new THREE.Vector3();
const mouth = new THREE.Vector3();
/** Its plane down there: the table's, by the shortest way from the lens'. */
const flat = new THREE.Quaternion();
/** How many times further from the eye the iris is than the pieces. */
let depth = 1;
/** Where the lamps are. */
const light = new THREE.Vector3();
/** What is left of the leap when it breaks. */
const late = new THREE.Vector3();
const plane = new THREE.Quaternion();
const own = new THREE.Quaternion();
const step = new THREE.Quaternion();
const at = new THREE.Vector3();
const next = new THREE.Vector3();
const off = new THREE.Vector3();
const axis = new THREE.Vector3();

/** How far from the axis a piece is, `w` of its way: out, then all at once in. */
const wide = (w: number, flung: number): number => (1 - w ** 1.8) * (1 + (flung - 1) * 4 * w * (1 - w));

/**
 * Where a piece is, `w` of its way, having turned to `a`; it began `far` from the axis, `lift` before its plane. The
 * distance from the axis is told in the picture, not in the room, or everything would crowd in the middle on its way
 * to something so far.
 */
function whirl(w: number, a: number, far: number, lift: number, flung: number, out: THREE.Vector3): THREE.Vector3 {
  const z = easeIn(w, 2.2);
  curve(top, over, mouth, z, out);
  plane.slerpQuaternions(lens.q, flat, z);
  const r = far * wide(w, flung) * mix(1, depth, z) + NECK * z;
  return out.add(off.set(Math.cos(a) * r, Math.sin(a) * r, lift * (1 - z)).applyQuaternion(plane));
}

interface Blow {
  /** Where it falls, in the slab. */
  at: [number, number];
  /** The eyes, how much larger than usual the face is, and the piece that has them. */
  x: number;
  y: number;
  scale: number;
  hold: Hold;
}

function blowFor(slab: Slab): Blow {
  const [fx, fy, size = USUAL] = portraitFrame(slab.spec.id)?.face ?? CANONICAL_FACE;
  const { portraitOffset: { value: o }, portraitRepeat: { value: r } } = slab;
  // the eyes are over the middle of a face, the more so the closer it was drawn
  const u = fx - (size > HUGE ? 0.24 * size : 0);
  const v = 1 - fy + size * mix(0.08, 0.14, ramp(size, 0.2, 0.4));
  const x = ((u - o.x) / r.x - 0.5) * 1.08 * WINDOW.w;
  const y = ((v - o.y) / r.y - 0.5) * 1.08 * WINDOW.h + WINDOW.y;
  const hold = size < 0.24 ? SMALL : y > -0.08 ? ABOVE : BELOW;
  // in steps, so that the many portraits framed alike share their pieces
  const near = (c: number): number => Math.round(c * 50) / 50;
  return { at: [near(x - hold.dx), near(y - hold.dy)], x, y, scale: Math.min(1.7, Math.max(1, size / USUAL)), hold };
}

/**
 * The archive swallows `slab`, wherever it stands over the pedestal, and disposes of it. Resolves when the next card
 * may come; null when it cannot be done here (the caller throws it away whole). It opens and shuts the iris itself.
 */
export function swallowCard(vfx: VFXManager, slab: Slab): Promise<void> | null {
  if (!canFly(vfx)) return null;
  landCard(slab);
  const fx = vfx.scope();
  const doubles = vfx.doubles!;
  const d = doubles.take(fx);
  if (!d) {
    fx.dispose();
    return null;
  }
  killSlabTweens(slab);
  slab.setHover(false);
  const { group: g, body } = slab;
  frameOf(body, from);
  body.position.set(0, 0, 0);
  body.rotation.set(0, 0, 0);
  body.scale.setScalar(1);
  g.position.copy(from.p);
  g.quaternion.copy(from.q);
  g.scale.setScalar(from.s);
  const blow = blowFor(slab);
  const [sx, sy] = blow.at;
  d.dress(slab, { kind: 'shards', at: blow.at, ...WEB }, from);
  const { primaryColor, secondaryColor } = slab.spec.vfx;
  d.hot.value.set(primaryColor).lerp(WARM, 0.45);
  const glowing = d.glowing.value;

  // it hangs where the eye sees the iris, so one looks straight down the whirl. The camera may still be on its way back
  // from the entrance: it is home when the card is up there, and until then the card goes to where the picture is
  const { sm } = vfx;
  const chased = sm.rig.hurry(LEAP + RISE);
  const stage = (seconds: number, out: Frame): THREE.PerspectiveCamera => {
    const cam = sm.rig.ahead(seconds);
    lensFrame(cam, SIZE, Math.min(FILL[0], 1.6 * cam.aspect * FILL[1]), 0, out);
    return cam;
  };
  const camera = stage(LEAP + RISE, lens);
  mouth.set(PEDESTAL.x, PEDESTAL.discTopY + 0.085 - GONE, PEDESTAL.z);
  const eye = new THREE.Vector3().setFromMatrixPosition(camera.matrixWorld);
  const back = new THREE.Vector3(0, 0, 1).applyQuaternion(lens.q);
  const far = off.subVectors(eye, lens.p).dot(back);
  top.subVectors(mouth, eye);
  depth = -top.dot(back) / far;
  top.divideScalar(depth).add(eye);
  lens.p.copy(top).add(off.set(0, -AXIS * SIZE, 0).applyQuaternion(lens.q));
  over.copy(mouth).addScaledVector(UP, 1.7).addScaledVector(off.subVectors(top, mouth).setY(0).normalize(), 0.35);
  flat.setFromUnitVectors(back, UP).multiply(lens.q);
  const sight = (eye.y - mouth.y) / back.y;
  const turn = mouth.clone().sub(eye).addScaledVector(back, sight);
  const higher = new THREE.Vector3(0, 1, 0).applyQuaternion(lens.q)
    .multiplyScalar(formFactor() === 'phone-landscape' ? LOWER * sight * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2) : 0);

  // from the outside in, towards the eyes
  const eyes = Math.max(0, d.pieces.findIndex((p) => p.i === blow.hold.i && p.j === blow.hold.j));
  const wait = new Float32Array(d.count);
  d.pieces
    .map((p, i) => ({ i, way: Math.hypot(p.x - blow.x, p.y - blow.y) + 0.12 * (hash(i, 4) - 0.5) }))
    .sort((p, q) => q.way - p.way)
    .forEach(({ i }, n) => {
      wait[i] = DRINK + (FOLLOW * n) / Math.max(1, d.count - 1);
    });
  wait[eyes] = LAST;
  const bigger = Math.min(BIGGER, Math.max(0.85, 0.19 / d.pieces[eyes]!.r));

  let here = true;
  const place = (t: number): void => {
    if (!here) return;
    const on = easeInOut(ramp(t, LEAP, BREAK)) * (1 - easeInOut(ramp(t, SHUT - 0.16, SHUT - 0.02)));
    d.glowing.value = glowing + 0.35 * on;
    // the blow, then the leap; what carries it still carries the pieces when it breaks
    const hit = bump(ramp(t, 0, LEAP * 1.7));
    const there = chased && t < LEAP + RISE ? soon : lens;
    if (there === soon) stage(0, soon);
    mixFrames(from, there, easeOut(ramp(t, LEAP, LEAP + RISE), 2.3), now);
    now.p.add(off.set(0, 0, -0.16 * hit).applyQuaternion(from.q));
    now.q.multiply(step.setFromAxisAngle(axis.set(1, 0, 0), 0.2 * hit));
    late.subVectors(now.p, lens.p);
    const b = t - BREAK;
    const open = 0.88 * easeOut(ramp(b, 0, 0.14), 3) + 0.12 * ramp(b, 0.06, 0.45);
    d.thick.value = 1 - 0.5 * easeOut(ramp(b, 0, 0.12));
    // caught: at first the whole picture turns
    const stir = STIR * easeIn(ramp(t, DRINK - 0.03, LAST + 0.06), 1.8);
    const stare = easeInOut(ramp(t, DRINK + 0.05, LAST - 0.06));

    for (let i = 0; i < d.count; i++) {
      const p = d.pieces[i]!;
      const rx = p.x - sx;
      const ry = p.y - sy;
      const reach = Math.hypot(rx, ry);
      // the smaller, the more of it is edge
      const edge = Math.min(1, p.r / 0.13);
      if (b <= 0) {
        // the web runs out from the blow, and the pieces no longer lie quite in one plane
        const cracked = ramp(t, reach * 0.045, reach * 0.045 + 0.02);
        d.sit(i, now);
        d.tumble(i, (hash(i, 1) - 0.5) * 0.09 * cracked, (hash(i, 2) - 0.5) * 0.09 * cracked, 0);
        d.show(i, cracked, edge * cracked * (0.06 + 0.4 * decay(t - reach * 0.045, 20)));
        continue;
      }
      const looks = i === eyes;
      const loose = 1 - ramp(reach, 0.05, 0.3);
      const face = 1 - ramp(Math.hypot(p.x - blow.x, p.y - blow.y), 0.12 * blow.scale, 0.5 * blow.scale);
      const w = ramp(t, wait[i]!, wait[i]! + (looks ? PLUNGE : FALL));
      const stays = looks ? stare * (1 - easeIn(w, 1.5)) : 0;
      // where it hangs, from the axis: right, up, to the lens
      const apart = 1 + (APART - 1) * open;
      const burst = 0.6 * open * loose * hash(i, 5);
      let x = (p.x * apart + rx * burst) * now.s;
      let y = (MIDDLE + (p.y - MIDDLE) * apart + ry * burst - AXIS) * now.s;
      if (looks) {
        x *= 1 - 0.7 * stare;
        y = mix(y, STANDS * now.s, stare);
      }
      const lift = open * now.s * (DEEP * (0.35 * reach + (hash(i, 6) - 0.5) * (1 - 0.7 * face)) + 0.8 * loose * hash(i, 7)) + NEARER * stays;
      const tilt = open * (1 - 0.8 * face) * (0.25 + 0.6 * hash(i, 8));
      const roll = b * (hash(i, 9) - 0.5) * mix(1.4, 9, loose) * (1 - 0.8 * face);
      const round = hash(i, 10) * Math.PI * 2;

      const wind = WIND * (looks ? HELD : 1);
      const flung = looks ? 1 : FLUNG;
      const turned = stir + wind * w ** 1.9;
      const r = Math.hypot(x, y);
      const a = Math.atan2(y, x) + turned;
      whirl(w, a, r, lift, flung, at);
      if (looks) own.slerpQuaternions(lens.q, flat, w ** 4).multiply(step.setFromAxisAngle(FORE, turned * HELD));
      else own.copy(plane).multiply(step.setFromAxisAngle(FORE, turned));
      if (open < 1) own.slerp(now.q, 1 - open);
      // while it still flies to the lens, so does the axis
      d.put(i, at.x + late.x, at.y + late.y, at.z + late.z);
      d.aim(i, own);
      d.tumble(i, Math.cos(round) * tilt + roll * 0.6, Math.sin(round) * tilt, roll);
      d.size[i] = now.s * mix(1, bigger, stays);
      if (w <= 0) {
        d.draw(i, 0, 1, 0);
        d.show(i, 1, edge * (0.1 + 0.4 * decay(b, 9)));
        continue;
      }
      // it lies along the way it goes, and is drawn out along it
      const w1 = Math.min(1, w + 0.02);
      whirl(w1, a + wind * (w1 ** 1.9 - w ** 1.9), r, lift, flung, next).sub(at);
      next.applyQuaternion(own.fromArray(d.rot, i * 4).invert());
      d.draw(i, next.x, next.y, (looks ? 1 : DRAWN) * easeIn(ramp(w, looks ? 0.6 : 0.1, 1), 1.2));
      const fits = Math.min(0.6, (looks ? FITS : THREAD) / (p.r * now.s));
      d.grow(i, looks ? mix(1, fits, easeIn(w, 2.5)) : Math.max(fits, Math.min(1, wide(w, flung)) ** 1.2));
      d.show(i, 1, edge * (0.1 + 0.4 * easeIn(w, 1.5)), 0, w >= 1 ? 1 : 0);
    }
    d.commit();
    // what a card gives the room comes from its group: behind the pieces, or it would burn the ones it is in front of
    g.position.copy(d.centre(light)).addScaledVector(back, -1.8 * ramp(t, LEAP, BREAK));
    g.scale.setScalar(from.s * (1 - ramp(t, DRINK, SHUT)));
    // the lamps stay with the eyes
    light.fromArray(d.at, eyes * 3).lerp(top, 0.5 * (1 - ramp(t, LAST - 0.1, LAST)));
    lampsOn(vfx, light, 0.7 * on);
  };

  /** It shuts behind the last one: everything that turned stops dead, the light goes out. */
  const swallowed = (): void => {
    if (!here) return;
    here = false;
    lampsOn(vfx, light, 0);
    sm.pedestal.present(false);
    sm.pedestal.kick(0, 0.01);
    sm.pedestal.setGlow('#3A2E22', 0.6, 0.16);
    doubles.give(d, false);
    slab.dispose();
  };
  /** The lens and the light go back to the table. Once: from then on they are somebody else's. */
  let dawn = (): void => {};

  return new Promise((resolve) => {
    const clock = { t: 0 };
    const tl = fx.timeline();
    const free = vfx.registerSlowable(tl, { preserveCues: true });
    // torn down half way: nobody wants the card back, nobody waits for it
    fx.onDispose(() => {
      free();
      swallowed();
      dawn();
      resolve();
    });

    const hole = [mouth.x, mouth.y + 0.05, mouth.z] as const;
    // the lens, on the card, on the eyes, down the hole
    const shots = [top.toArray(), off.copy(top).addScaledVector(back, NEARER).toArray(), hole] as const;
    const shoot = (k: 0 | 1 | 2, duration: number, ease: string): void => {
      const aim = off.copy(turn).multiplyScalar(LOOK[k]).add(higher).toArray();
      void sm.rig.frame({ aim, dolly: DIVE[k] / (k < 2 ? depth : 1), focus: shots[k], aperture: k < 2 ? APERTURE : 0.8 }, { duration, ease });
    };
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.6, rate: 1.12, pitchJitter: 0.02 });
      fx.shake(0.16);
      sm.pedestal.present(false);
      off.set(sx, sy, 0.08).multiplyScalar(from.s).applyQuaternion(from.q).add(from.p);
      axis.set(0, 0, 1).applyQuaternion(from.q);
      fx.burst({
        count: 14, at: off, velocity: { dir: axis, cone: 1.1, speed: [1.5, 5] }, life: [0.12, 0.3], size: [0.012, 0.03],
        color: ['#FFF4E0', primaryColor], shape: 'spark', stretch: 4, drag: 3, gravity: 4, intensity: [1.4, 2.4],
      });
    }, [], 0);
    // the table goes dark and soft behind it
    tl.call(() => {
      const lit = hush(fx, sm, DUSK, 0.2, 0.5);
      shoot(0, 0.22, 'power2.out');
      dawn = () => {
        dawn = () => {};
        lit();
        sm.rig.level(0.6, 'power2.inOut');
      };
    }, [], LEAP);
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.5, rate: 1.1, duration: 0.5 });
      fx.shake(0.2);
      off.set(sx, sy - AXIS, 0.1).multiplyScalar(SIZE).applyQuaternion(lens.q).add(top);
      fx.shock(off, { strength: 0.014, duration: 0.32, radius: 0.6 });
      fx.burst({
        count: 26, at: off, spread: 0.3, velocity: { dir: back, cone: 1.5, speed: [1.5, 7], radial: [0.5, 2] },
        life: [0.8, 1], size: [0.025, 0.07], color: ['#F4F0E6', primaryColor], shape: 'shard', solid: 'glass', gravity: 0, drag: 5, linger: 0,
      });
    }, [], BREAK);
    // the hole opens: light comes up through it, and everything loose goes to it
    tl.call(() => {
      sm.pedestal.present(true);
      sm.pedestal.kick(11, 0.7);
      sm.pedestal.setGlow(primaryColor, 4, 0.12);
      fx.sfx('vfx_shadow', { volume: 0.75, rate: 1.05, offset: 0.13, duration: SHUT - DRINK + 0.05, pitchJitter: 0 });
      fx.light([mouth.x, mouth.y - 0.25, mouth.z], { color: primaryColor, intensity: 16, distance: 6, attack: 0.2, duration: SHUT - DRINK + 0.1 });
      const well = fx.well(hole, { radius: 14, pull: 260, swirl: -0.7 });
      tl.call(() => well.release(), [], SHUT - 0.01);
      fx.burst({
        count: 90, at: [mouth.x, 0.34, mouth.z], ring: { radius: [1, 2.8] }, spread: [0, 0.2, 0],
        velocity: { radial: [-3.4, -1.4], swirl: [2.5, 5], speed: [0, 0.6] }, life: [0.3, 0.6], size: [0.012, 0.03],
        color: [primaryColor, secondaryColor, '#FFE9C8'], shape: 'ember', stretch: 3, gravity: 0, intensity: [1, 2],
      });
    }, [], DRINK - 0.05);
    tl.call(() => shoot(1, LAST - 0.06 - DRINK, 'power1.in'), [], DRINK);
    // the lens goes after the eyes, and the iris shuts in its face
    tl.call(() => {
      sm.pedestal.kick(12, 0.6);
      shoot(2, PLUNGE + 0.04, 'power2.in');
    }, [], LAST - 0.06);
    for (const [when, rate] of [[DRINK + 0.2, 1], [DRINK + 0.4, 1.25]] as const) {
      tl.call(() => void fx.sfx('foley/deal', { volume: 0.36, rate }), [], when);
    }
    // the glass that broke, back to front: it all comes together in the hole
    tl.call(() => {
      const length = vfx.audio.duration('mythic_glass');
      if (length > 0) fx.sfx('mythic_glass', { reverse: true, offset: Math.max(0, length - BACK), volume: 0.42, pitchJitter: 0 });
    }, [], SHUT + SNAP - BACK);
    tl.to(clock, { t: SECONDS, duration: SECONDS, ease: 'none', onUpdate: () => place(clock.t) }, 0);
    tl.call(swallowed, [], SHUT);
    tl.call(() => {
      dawn();
      fx.sfx('foley/latch-2', { volume: 0.7, rate: 0.92 });
      fx.sfx('foley/vault', { volume: 0.4, rate: 1.1 });
      fx.shake(0.14);
      sm.wave(PEDESTAL.x, PEDESTAL.z, primaryColor, 0.45, 5);
      fx.burst({
        count: 40, at: [mouth.x, mouth.y + 0.05, mouth.z], ring: { radius: [0.16, 0.3] },
        velocity: { radial: [1.6, 5.6], dir: [0, 1, 0], cone: 0.6, speed: [0.3, 1.5] }, life: [0.5, 1], size: [0.2, 0.42], endScale: 2.6,
        color: ['#E4D8C4', '#B8AE9E'], drag: 3.6, shape: 'smoke', blend: 'alpha', intensity: [0.6, 0.95],
      });
    }, [], SHUT + SNAP);
    tl.call(resolve, [], SECONDS);
    tl.call(() => fx.dispose(), [], SECONDS + 1.2);
    place(0);
  });
}
