import * as THREE from 'three/webgpu';
import type { EntranceArchetype } from '../../data/roster';
import { physics } from '../../engine/Physics';
import type { Slab } from '../../engine/SlabFactory';
import { slotCenter, tablePan, type PlayerId } from '../../engine/layout';
import { killSlabTweens } from '../../game/tableFx';
import type { FxScope, VFXManager } from '../VFXManager';
import { copyFrame, frameOf, lensFrame, newFrame, type Frame } from './Double';
import { flightOf } from './flights';
import type { FlightCtx } from './flights/kit';
import { easeInOut, ramp } from './motion';

const FLAT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
const centre = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();
const back = new THREE.Vector3();
const between = new THREE.Vector3();

/** How big a card is before the lens: this many times its size, this share of the picture's height, how far under its middle. */
const LENS_SIZE = 2;
const LENS_FILL = 0.6;
const LENS_DROP = 0.035;
/** The camera may still be on its way back from an entrance: it is home within so many seconds, and the stage is where that is. */
const LENS_AT = 0.35;
/** Until then the stage goes with it, but not into the table. */
const LENS_LOW = 2.1;
/** How much more of its own light the print gives up there, away from the lamps of the table. */
const LENS_GLOW = 0.75;
/** The camera goes after the card: how much of the way to the slot it turns to, how far it leans in. */
const CHASE = { aim: 0.13, dolly: 0.05 };
/** A card that keeps low: its size on the way, how high over the table it goes, how much of the lamps it gets there. */
const NEAR = { size: 1.3, height: 1.7, lamps: 0.3 };

/**
 * The three lamps kept for what is held up to the lens follow the pieces: over the left shoulder, a cool edge from
 * behind, a little from below. `on` 0..1.
 */
export function lampsOn(vfx: VFXManager, at: THREE.Vector3, on: number): void {
  const { key, rim, fill } = vfx.sm.lensLights;
  key.intensity = 25 * on;
  rim.intensity = 40 * on;
  fill.intensity = 9 * on;
  if (on <= 0) return;
  vfx.camera.matrixWorld.extractBasis(right, up, back);
  const put = (l: THREE.PointLight, x: number, y: number, z: number): void => {
    l.position.copy(at).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(back, z);
  };
  put(key, -2.3, 2.5, 2.9);
  put(rim, 3.1, 1.3, -1.4);
  put(fill, 1.5, -2.4, 3.4);
}

export interface FlyOptions {
  /** The light it lands with. */
  mark: string;
  heavy?: number;
  /** The nature it flies with, when it is not the character's own. */
  as?: EntranceArchetype;
  /** Keep it low, half way between the two places: what stands before the lens is needed for something else. */
  near?: boolean;
  onLaunch?: () => void;
  /** Contact: the last piece is home. */
  onLand?: () => void;
  /** Nothing here moves the slab any more: it lies in its slot, even when the flight was cut short. */
  onRest?: () => void;
}

const flying = new WeakMap<Slab, FxScope>();

/** Whatever `slab` was doing in the air is over: it lies in its slot, now. */
export const landCard = (slab: Slab): void => flying.get(slab)?.dispose();

function lowFrame(vfx: VFXManager, from: Frame, to: Frame): Frame {
  const f = newFrame();
  f.p.lerpVectors(from.p, to.p, 0.45).setY(Math.max(from.p.y, to.p.y) + NEAR.height);
  f.q.copy(vfx.camera.quaternion);
  f.s = NEAR.size;
  return f;
}

/** Whether cards can come apart here: computers and phones with WebGPU, unless the table is asked to stay calm. */
export const canFly = (vfx: VFXManager): boolean => !!vfx.doubles && !vfx.sm.rig.calm;

/**
 * Fly a card from where it is to its slot, the way its character would. Resolves when it is at rest in the slot; null
 * when it cannot be done here (no free double): the caller throws it whole, as before.
 */
export function flyCard(vfx: VFXManager, slab: Slab, player: PlayerId, slot: number, o: FlyOptions): Promise<void> | null {
  if (!canFly(vfx)) return null;
  landCard(slab);
  const fx = vfx.scope();
  const d = vfx.doubles!.take(fx);
  if (!d) {
    fx.dispose();
    return null;
  }
  flying.set(slab, fx);
  killSlabTweens(slab);
  const { group: g, body } = slab;
  const flight = flightOf(o.as ?? slab.spec.vfx.archetype ?? 'impact');
  const from = frameOf(body);
  const to = newFrame();
  slotCenter(player, slot, to.p);
  to.q.copy(FLAT_Q);
  // the group takes over whatever the body was doing (the hover, the idle bob), so the pose is in one place
  body.position.set(0, 0, 0);
  body.rotation.set(0, 0, 0);
  body.scale.setScalar(1);
  g.position.copy(from.p);
  g.quaternion.copy(from.q);
  g.scale.setScalar(from.s);
  slab.setHover(false);

  const { rig } = vfx.sm;
  const late = !o.near && rig.hurry(LENS_AT);
  const stage = (seconds: number, out?: Frame): Frame => lensFrame(rig.ahead(seconds), LENS_SIZE, LENS_FILL, LENS_DROP, out, flight.across);
  const lens = o.near ? lowFrame(vfx, from, to) : stage(LENS_AT);
  const eye = rig.ahead(LENS_AT);
  const seen = { p: eye.position.clone(), ahead: eye.getWorldDirection(new THREE.Vector3()), slope: Math.tan(THREE.MathUtils.degToRad(eye.fov) / 2) * eye.aspect };
  const followers: { o: THREE.Object3D; i: number }[] = [];
  const c: FlightCtx = {
    fx, vfx, sm: vfx.sm, slab, d, player, slot,
    from: copyFrame(from), to,
    lens: copyFrame(lens),
    near: !!o.near,
    room: (p) => seen.slope * Math.max(0, between.copy(p).sub(seen.p).dot(seen.ahead)),
    side: to.p.x >= from.p.x ? 1 : -1,
    pan: tablePan(to.p.x),
    primary: slab.spec.vfx.primaryColor,
    secondary: slab.spec.vfx.secondaryColor,
    mark: o.mark,
    heavy: o.heavy ?? 1,
    seconds: flight.seconds,
    follow(i) {
      const dot = new THREE.Object3D();
      dot.position.fromArray(d.at, i * 3);
      fx.add(dot);
      followers.push({ o: dot, i });
      return dot;
    },
  };
  d.dress(slab, flight.cut(c), from);

  const own = d.glowing.value;
  const lamps = o.near ? NEAR.lamps : 1;
  const place = (t: number): void => {
    if (late) {
      if (t < LENS_AT) stage(0, c.lens).p.setY(Math.max(c.lens.p.y, LENS_LOW));
      else copyFrame(lens, c.lens);
    }
    const on = lamps * (flight.lamps ? flight.lamps(c, t) : easeInOut(ramp(t, 0.02, 0.18)) * (1 - easeInOut(ramp(t, flight.seconds - 0.3, flight.seconds))));
    d.glowing.value = own + LENS_GLOW * on;
    flight.pose(c, t);
    d.commit();
    for (const f of followers) f.o.position.fromArray(d.at, f.i * 3);
    // the light it gives the table, and whoever looks at it, go with the pieces
    d.centre(centre);
    g.position.copy(centre);
    lampsOn(vfx, centre, on);
    const k = Math.min(1, t / flight.seconds);
    g.quaternion.slerpQuaternions(from.q, to.q, k);
    g.scale.setScalar(from.s + (to.s - from.s) * k);
  };

  let landed = false;
  const settle = (): void => {
    if (landed) return;
    landed = true;
    if (!o.near) void rig.level(0.9, 'power2.inOut');
    lampsOn(vfx, centre, 0);
    g.position.copy(to.p);
    g.rotation.set(-Math.PI / 2, 0, 0);
    g.scale.setScalar(1);
    // (a close-up that was still closing has laid its hands on the hidden slab)
    body.position.set(0, 0, 0);
    body.rotation.set(0, 0, 0);
    vfx.doubles?.give(d);
  };
  let resting = false;
  const rest = (): void => {
    if (resting) return;
    resting = true;
    body.scale.setScalar(1);
    o.onRest?.();
  };

  return new Promise((resolve) => {
    const clock = { t: 0 };
    const tl = fx.timeline({
      onComplete: () => {
        resolve();
      },
    });
    const free = vfx.registerSlowable(tl, { preserveCues: true });
    // torn down half way (the players left, a new match): the slab is where it was going, nobody waits for it
    fx.onDispose(() => {
      free();
      if (flying.get(slab) === fx) flying.delete(slab);
      settle();
      rest();
      resolve();
    });
    const first = fx.root.children.length;
    flight.stage?.(c, tl);
    fx.stageEffects(first);
    tl.call(() => {
      if (g.parent) o.onLaunch?.();
    }, [], flight.launch);
    tl.to(clock, { t: flight.seconds, duration: flight.seconds, ease: 'none', onUpdate: () => place(clock.t) }, 0);
    if (!o.near) tl.call(() => void rig.frame(
      { aim: [(to.p.x - from.p.x) * CHASE.aim, 0, (to.p.z - from.p.z) * CHASE.aim], dolly: CHASE.dolly },
      { duration: flight.seconds * 0.6, ease: 'power2.inOut' },
    ), [], flight.seconds * 0.34);
    tl.call(() => {
      if (g.parent) o.onLand?.();
    }, [], flight.land ?? flight.seconds);
    tl.call(() => {
      settle();
      if (!g.parent) return;
      slab.sweep(0.55, 1.35);
      slab.pulse(1.9, 0.45);
    }, [], flight.seconds);
    // the weight it came down with
    tl.to(body.scale, { x: 1.04, y: 1.03, z: 0.7, duration: 0.05, ease: 'power2.out' }, flight.seconds);
    tl.call(() => void physics.hop(g, { height: 0.035, tilt: 0.1, duration: 0.4, from: c.from.p }), [], flight.seconds + 0.05);
    tl.to(body.scale, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'elastic.out(1, 0.45)' }, flight.seconds + 0.05);
    tl.call(() => {
      fx.tween({ k: 0 }, { k: 1, duration: 0.2, onComplete: rest });
      // the last sparks burn out on their own
      fx.tween({ k: 0 }, { k: 1, duration: 1.6, onComplete: () => fx.dispose() });
    }, [], flight.seconds + 0.33);
    place(0);
  });
}
