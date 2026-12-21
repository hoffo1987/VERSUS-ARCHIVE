import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import type { Slab } from '../engine/SlabFactory';
import { physics } from '../engine/Physics';
import { REST_TILT, SLOT_WELL, slotCenter, pedestalAnchor, tablePan, type PlayerId } from '../engine/layout';
import { crumble } from '../vfx/crumble';
import type { FxScope, VFXManager } from '../vfx/VFXManager';

// the rest pitch lives in layout.ts (shared with the HUD zone solver); re-exported for the staging code
export { REST_TILT };

/** Promise that resolves after `s` seconds of gsap time (honours global time scale & step mode). */
export function wait(s: number): Promise<void> {
  return new Promise((r) => gsap.delayedCall(Math.max(0, s), r));
}

/** Stop whatever moves a slab: every transform tween (group + body), and the physics. It stays where it is. */
export function killSlabTweens(slab: Slab): void {
  physics.release(slab.group);
  gsap.killTweensOf(slab.group.position);
  gsap.killTweensOf(slab.group.rotation);
  gsap.killTweensOf(slab.group.scale);
  gsap.killTweensOf(slab.body.position);
  gsap.killTweensOf(slab.body.rotation);
  gsap.killTweensOf(slab.body.scale);
}

export const FLAT = -Math.PI / 2;
const FLAT_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(FLAT, 0, 0));

/** Pose a slab flat in its slot. */
export function snapToSlot(slab: Slab, player: PlayerId, slot: number): void {
  killSlabTweens(slab);
  slotCenter(player, slot, slab.group.position);
  slab.group.rotation.set(FLAT, 0, 0);
  slab.group.scale.setScalar(1);
  slab.body.position.set(0, 0, 0);
  slab.body.rotation.set(0, 0, 0);
  slab.body.scale.setScalar(1);
}

/** The long axis of a slab (it tumbles about it in flight). */
const LONG = new THREE.Vector3(0, 1, 0);
/** How high over its well a slab is caught by the magnets before they pull it in. */
const CATCH = 0.17;

/**
 * Parabolic flight from wherever the slab is to a slot: lift, arc, flip flat, slam.
 * Calls `onLand` at contact. Resolves when settled.
 *
 * A placement from the pedestal asks for the whole throw (`windup`, `flip`, `catch`): the slab gathers itself, a
 * breath back from where it is going; it tumbles once about its long axis on the way, showing its back; the magnets
 * of the well catch it a hand above the dock (`onCatch`), hold it a beat, and pull it in.
 */
export function flyToSlot(
  slab: Slab,
  player: PlayerId,
  slot: number,
  o: {
    /** A mount includes the physical envelope during a blind placement. */
    mount?: THREE.Group;
    signal?: AbortSignal;
    duration?: number;
    apex?: number;
    spin?: number;
    onLand?: () => void;
    /** Glass glint + emission pulse on landing (default true; off for a slab coming home beaten). */
    glint?: boolean;
    /** Draws a ribbon of light behind the slab for the flight (owned by `fx`). */
    trail?: { fx: FxScope; color: string; width?: number };
    /** Seconds the slab takes to gather itself before it leaves (default 0: it leaves at once). */
    windup?: number;
    /** Whole turns about its long axis during the flight (default 0). */
    flip?: number;
    /** The well's magnets catch it above the dock and pull it in (default false: it comes straight down). */
    catch?: boolean;
    /** The slab leaves (after the wind-up). */
    onLaunch?: () => void;
    /** The magnets have it, a hand above the dock. */
    onCatch?: () => void;
  } = {},
): Promise<void> {
  if (o.signal?.aborted) return Promise.resolve();
  killSlabTweens(slab);
  const g = o.mount ?? slab.group;
  const origin = g.position.clone();
  const from = origin.clone();
  const to = slotCenter(player, slot);
  // where the flight ends: on the dock, or in the magnets' hold above it
  const aim = to.clone();
  if (o.catch) aim.y += CATCH;
  const dur = o.duration ?? 0.72;
  const windup = Math.max(0, o.windup ?? 0);
  const ctrl = new THREE.Vector3();
  // by the shortest turn, from whatever pose it is in (a beaten slab may be lying anyhow on the table)
  const startQ = g.quaternion.clone();
  /** The flight starts from where the slab is now. */
  const arm = (): void => {
    from.copy(g.position);
    startQ.copy(g.quaternion);
    const apex = o.apex ?? Math.max(from.y, aim.y) + 1.15 + from.distanceTo(aim) * 0.08;
    ctrl.copy(from).lerp(aim, 0.45).setY(apex);
  };
  arm();
  const spin = o.spin ?? (player === 0 ? 1 : -1) * 0.18;
  // it rolls the way it travels, like a wheel
  const roll = (o.flip ?? 0) * Math.PI * 2 * (to.x >= origin.x ? 1 : -1);
  const sway = new THREE.Euler();
  const swayQ = new THREE.Quaternion();
  const rollQ = new THREE.Quaternion();
  const st = { t: 0 };
  const p = new THREE.Vector3();
  let stopTrail: ((fade?: number) => void) | null = null;
  return new Promise((resolve) => {
    const finish = () => {
      o.signal?.removeEventListener('abort', cancel);
      resolve();
    };
    const tl = gsap.timeline({ onComplete: finish });
    const cancel = () => {
      tl.kill();
      stopTrail?.(0);
      physics.release(g);
      slab.body.scale.setScalar(1);
      finish();
    };
    o.signal?.addEventListener('abort', cancel, { once: true });
    if (windup > 0) {
      // it gathers itself: down a little and back from where it is going, its face turning up
      const away = origin.clone().sub(to).setY(0).normalize();
      tl.to(g.position, { x: origin.x + away.x * 0.15, y: origin.y - 0.11, z: origin.z + away.z * 0.15, duration: windup, ease: 'power2.out' }, 0);
      tl.to(g.rotation, { x: g.rotation.x - 0.16, duration: windup, ease: 'power2.out' }, 0);
      tl.to(slab.body.scale, { y: 0.965, duration: windup, ease: 'power2.out' }, 0);
      tl.to(slab.body.scale, { y: 1, duration: 0.18, ease: 'power2.out' }, windup);
    }
    tl.call(
      () => {
        arm();
        if (o.trail && g.parent) stopTrail = o.trail.fx.trail(slab.body, { color: o.trail.color, width: o.trail.width ?? 0.06, length: 22, intensity: 2.6 });
        if (g.parent) o.onLaunch?.();
      },
      [],
      windup,
    );
    // settle any idle-bob / hover offset on the body while flying
    if (g.scale.x !== 1) tl.to(g.scale, { x: 1, y: 1, z: 1, duration: dur * 0.7, ease: 'power2.inOut' }, windup);
    tl.to(slab.body.position, { x: 0, y: 0, z: 0, duration: dur * 0.6, ease: 'power2.out' }, windup);
    tl.to(slab.body.rotation, { x: 0, y: 0, z: 0, duration: dur * 0.6, ease: 'power2.out' }, windup);
    tl.to(st, {
      t: 1,
      duration: dur,
      // caught, it arrives slowing down; uncaught, it comes down on the dock with all its speed
      ease: o.catch ? 'sine.inOut' : 'power2.in',
      onUpdate: () => {
        const t = st.t;
        const u = 1 - t;
        // quadratic bezier
        p.set(
          u * u * from.x + 2 * u * t * ctrl.x + t * t * aim.x,
          u * u * from.y + 2 * u * t * ctrl.y + t * t * aim.y,
          u * u * from.z + 2 * u * t * ctrl.z + t * t * aim.z,
        );
        g.position.copy(p);
        const k = Math.min(1, t * 1.25);
        const e = k * k * (3 - 2 * k);
        sway.set(0, Math.sin(t * Math.PI) * spin, Math.sin(t * Math.PI) * spin * 0.6);
        g.quaternion.slerpQuaternions(startQ, FLAT_Q, e).multiply(swayQ.setFromEuler(sway));
        if (roll) {
          // the tumble is over a little before the flight is: it arrives flat
          const f = Math.min(1, t / 0.84);
          g.quaternion.multiply(rollQ.setFromAxisAngle(LONG, roll * f * f * (3 - 2 * f)));
        }
      },
    }, windup);
    if (o.catch) {
      // the magnets have it: flat over the dock, a beat held with a shiver, then pulled in
      const twist = (player === 0 ? 1 : -1) * 0.045;
      tl.call(() => {
        g.position.copy(aim);
        g.rotation.set(FLAT, 0, twist);
        if (g.parent) o.onCatch?.();
      });
      tl.to(g.position, { y: aim.y + 0.025, duration: 0.06, ease: 'sine.out' });
      tl.to(g.rotation, { z: -twist * 0.5, duration: 0.06, ease: 'sine.inOut' }, '<');
      tl.to(g.position, { y: to.y, duration: 0.085, ease: 'power3.in' });
      tl.to(g.rotation, { z: 0, duration: 0.085, ease: 'power2.in' }, '<');
    }
    tl.call(() => {
      g.position.copy(to);
      g.rotation.set(FLAT, 0, 0);
      slab.body.position.set(0, 0, 0);
      slab.body.rotation.set(0, 0, 0);
      stopTrail?.(0.22);
      // a slab removed from the table meanwhile (quit / new match) lands silently
      if (g.parent) {
        if (o.glint !== false) {
          slab.sweep(0.55, 1.35);
          slab.pulse(1.9, 0.45);
        }
        o.onLand?.();
      }
    });
    // squash on contact (body scale in local z = vertical when flat)
    tl.to(slab.body.scale, { x: 1.04, y: 1.03, z: 0.7, duration: 0.05, ease: 'power2.out' });
    // and the weight it came down with: it rocks on the far edge and claps flat
    tl.call(() => void physics.hop(g, { height: 0.035, tilt: 0.1, duration: 0.4, from: origin }), [], '>');
    tl.to(slab.body.scale, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'elastic.out(1, 0.45)' });
  });
}

/** Thud effects when a slab lands in a slot. */
export function landingFx(vfx: VFXManager, player: PlayerId, slot: number, color: string, strength = 1, delay = 0): void {
  const fx = vfx.scope();
  const c = slotCenter(player, slot);
  const pan = tablePan(c.x);
  // Two slabs return together after a duel or a swap. Stagger the contacts
  // and give each just one latch click, keeping the longer ratchet for the draft.
  const returning = strength < 1;
  fx.sfx('card_place', {
    volume: Math.min(1, 0.85 * strength), pan, delay,
    rate: returning ? 1.08 : 1 / Math.sqrt(strength),
  });
  fx.shockwave([c.x, 0.07, c.z], { color, radius: 1.25 * strength, duration: 0.45, facing: 'y', intensity: 1.6 });
  fx.burst({
    count: Math.round(22 * strength),
    at: [c.x, 0.3, c.z],
    ring: { radius: [0.55, 0.75] },
    velocity: { radial: [0.8, 1.8] },
    life: [0.45, 0.8],
    size: [0.18, 0.3],
    endScale: 1.9,
    color: ['#B8AE9E', '#8E877B'],
    drag: 3.5,
    shape: 'smoke',
    blend: 'alpha',
    intensity: [0.22, 0.36],
  });
  fx.burst({
    count: Math.round(12 * strength),
    at: [c.x, 0.18, c.z],
    ring: { radius: [0.5, 0.7] },
    velocity: { dir: [0, 1, 0], cone: 1.2, speed: [2, 4.5], radial: [1, 2] },
    life: [0.2, 0.45],
    size: [0.02, 0.045],
    color: [color, '#FFE9CF'],
    gravity: 7,
    shape: 'spark',
    stretch: 4,
    intensity: [1.6, 2.4],
  });
  // the brass lip takes the hit: sparks skitter out along the four edges of the well
  const hx = SLOT_WELL.W / 2;
  const hz = SLOT_WELL.H / 2;
  for (let e = 0; e < 4; e++) {
    const ax = e < 2 ? (e === 0 ? -hx : hx) : 0;
    const az = e < 2 ? 0 : e === 2 ? -hz : hz;
    fx.burst({
      count: Math.round(5 * strength),
      at: [c.x + ax, 0.09, c.z + az],
      spread: e < 2 ? [0.02, 0.01, hz * 0.9] : [hx * 0.9, 0.01, 0.02],
      velocity: { dir: [Math.sign(ax), 0.35, Math.sign(az)], cone: 0.5, speed: [1.6, 3.8] },
      life: [0.18, 0.4],
      size: [0.016, 0.034],
      color: ['#FFD9A0', '#E6B84C', color],
      gravity: 6,
      drag: 1.2,
      shape: 'spark',
      stretch: 5,
      intensity: [1.8, 2.8],
    });
  }
  // a second, slower pressure ring hugging the basalt
  fx.shockwave([c.x, 0.05, c.z], { color: '#CFC7B8', radius: 2.3 * strength, duration: 0.7, facing: 'y', intensity: 0.5, thickness: 0.1 });
  fx.light([c.x, 0.7, c.z], { color, intensity: 5 * strength, distance: 5, duration: 0.4 });
  if (strength >= 0.75) vfx.screenShock([c.x, 0.1, c.z], { strength: 0.007 * strength, duration: 0.42, radius: 0.34 });
  const rig = vfx.sm.rig;
  rig.addTrauma(0.2 * strength);
  // weight: the table takes the blow (a damped dip of the camera) plus a tiny zoom-in thump
  rig.kick(0, -0.07 * strength, 0);
  rig.punchFov(-0.6 * strength);
  const anchor = vfx.sm.slots[player][slot]!;
  anchor.flashLed(9);
  anchor.flare(1.5 + strength * 0.6, 0.7);
  // the dock takes it: jaws up round its corners, the ring flashes, a wave of light runs through the table
  vfx.sm.dock(player, slot, color, strength);
  // the jaws clack home one after the other, each a little higher than the last
  for (let k = 0; k < (returning ? 1 : 4); k++) {
    fx.sfx('stat_tick', { volume: 0.18 * strength, rate: 0.72 + k * 0.07, pitchJitter: 0.01, delay: delay + 0.09 + k * 0.045, pan });
  }
  gsap.delayedCall(2, () => fx.dispose());
}

/** A slab resting in its slot jumps as the table takes a hit at `from`, then drops back and settles. */
export function hopSlab(slab: Slab, height = 0.04, delay = 0, from?: THREE.Vector3): void {
  if (physics.lies(slab.group)) {
    const at = from?.clone();
    gsap.delayedCall(delay, () => void physics.hop(slab.group, { height, tilt: height * 2, duration: 0.42, from: at }));
    return;
  }
  // without the engine: on the body, so it composes with whatever the group is doing
  const b = slab.body;
  gsap.killTweensOf(b.position, 'z');
  gsap.killTweensOf(b.rotation, 'x,y');
  const tilt = (height * 1.4) * (slab.group.position.x < 0 ? 1 : -1);
  gsap
    .timeline({ delay })
    .to(b.position, { z: height, duration: 0.07, ease: 'power2.out' }, 0)
    .to(b.rotation, { y: tilt, duration: 0.07, ease: 'power2.out' }, 0)
    .to(b.position, { z: 0, duration: 0.3, ease: 'bounce.out' }, 0.07)
    .to(b.rotation, { y: 0, duration: 0.3, ease: 'power2.out' }, 0.07);
}

/** A slab leaves its slot for the duel: the well exhales dust and a rim of light. */
export function liftOffFx(fx: FxScope, player: PlayerId, slot: number, color: string): void {
  const c = slotCenter(player, slot);
  fx.shockwave([c.x, 0.06, c.z], { color, radius: 0.95, duration: 0.4, facing: 'y', intensity: 1.1 });
  fx.burst({
    count: 10,
    at: [c.x, 0.12, c.z],
    ring: { radius: [0.45, 0.7] },
    velocity: { dir: [0, 1, 0], speed: [0.3, 0.9], radial: [0.2, 0.6] },
    life: [0.4, 0.7],
    size: [0.14, 0.24],
    endScale: 1.8,
    color: ['#B8AE9E', '#8E877B'],
    drag: 3,
    shape: 'smoke',
    blend: 'alpha',
    intensity: [0.16, 0.28],
  });
  fx.burst({
    count: 8,
    at: [c.x, 0.1, c.z],
    ring: { radius: [0.4, 0.62] },
    velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1.2, 2.6] },
    life: [0.25, 0.5],
    size: [0.016, 0.032],
    color: [color, '#FFE9CF'],
    gravity: 2,
    shape: 'spark',
    stretch: 4,
    intensity: [1.4, 2.2],
  });
  const anchor = fx.vfx.sm.slots[player][slot]!;
  anchor.flare(1.4, 0.5);
  anchor.release();
}

/** Reroll: when the slab breaks (s). */
const BREAK = 0.46;

/** Reroll: the slab is kicked off the pedestal and goes to pieces in the air, portrait first; they rain on the table. */
export function ejectSlab(vfx: VFXManager, slab: Slab): Promise<void> {
  killSlabTweens(slab);
  const fx = vfx.scope();
  const g = slab.group;
  const ped = pedestalAnchor();
  const accent = slab.spec.vfx.primaryColor;
  // the pedestal's brass takes the kick; kintsugi gold stays the mythic signature
  const metal = slab.spec.rarity === 'mythic' ? '#E6B84C' : '#A68B5B';
  let stopTrail: ((fade?: number) => void) | null = null;
  fx.sfx('ui_reroll', { volume: 0.95 });
  return new Promise((resolve) => {
    const tl = gsap.timeline({
      onComplete: () => {
        slab.dispose();
        gsap.delayedCall(1.2, () => fx.dispose());
        resolve();
      },
    });
    tl.to(g.rotation, { x: REST_TILT - 0.35, duration: 0.12, ease: 'power2.out' }, 0);
    tl.to(g.position, { y: ped.y - 0.12, duration: 0.12, ease: 'power2.out' }, 0);
    tl.call(() => {
      // the stage throws it off
      vfx.sm.pedestal.launch(1.4);
      vfx.sm.pedestal.kick(12, 0.95);
      // the discarded character streams away in its own colour
      stopTrail = fx.trail(slab.body, { color: accent, width: 0.1, length: 16, intensity: 2.2 });
      fx.shockwave([ped.x, 0.32, ped.z], { color: metal, radius: 1.6, duration: 0.42, facing: 'y', intensity: 1.8, thickness: 0.06 });
      fx.burst({
        count: 26,
        at: [ped.x, 0.55, ped.z],
        ring: { radius: [0.5, 0.85] },
        velocity: { radial: [0.8, 2.2], dir: [0, 1, -0.4], speed: [0.3, 0.9] },
        life: [0.5, 0.9],
        size: [0.22, 0.36],
        endScale: 2.2,
        color: ['#9C9285', '#6E675D'],
        drag: 3,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.25, 0.4],
      });
      fx.burst({
        count: 22,
        at: [ped.x, 0.4, ped.z],
        ring: { radius: [0.7, 1.05] },
        velocity: { dir: [0.2, 1, -0.5], cone: 0.7, speed: [2.2, 5.2] },
        life: [0.22, 0.48],
        size: [0.02, 0.042],
        color: ['#FFD9A0', '#E6B84C', accent],
        gravity: 6.5,
        shape: 'spark',
        stretch: 3.5,
        hot: 0.8,
        intensity: 2.6,
      });
      vfx.sm.rig.addTrauma(0.18);
    }, [], 0.12);
    for (const gt of [0.18, 0.28]) {
      tl.call(() => {
        const gh = fx.ghost(slab, { color: accent, opacity: 0.38, intensity: 1.2, portrait: 0.4, duration: 0.25 });
        fx.tween(gh.opacity, { value: 0, duration: 0.22, ease: 'power1.in' });
      }, [], gt);
    }
    tl.to(g.position, { y: ped.y + 0.95, z: ped.z - 0.9, x: ped.x + 0.25, duration: BREAK - 0.12, ease: 'power2.out' }, 0.12);
    tl.to(g.rotation, { x: REST_TILT - 0.75, z: -0.34, y: 0.3, duration: BREAK - 0.12, ease: 'power1.out' }, 0.12);
    tl.call(() => {
      g.updateWorldMatrix(true, true);
      crumble(fx, slab, { carry: new THREE.Vector3(0.5, 1.6, -0.9), burst: 2.6, linger: 1.1 });
      g.visible = false;
      stopTrail?.(0.2);
      fx.sfx('clash_crack', { volume: 0.5, rate: 1.1 });
      fx.gust(g.position, 1.6, 1.8);
      fx.shockwave(g.position, { color: accent, radius: 1.5, duration: 0.34, facing: 'camera', intensity: 1.5, thickness: 0.05 });
      fx.light(g.position, { color: accent, intensity: 9, distance: 5, duration: 0.35 });
      vfx.sm.rig.addTrauma(0.16);
    }, [], BREAK);
    // the pieces have the stage to themselves for a moment before the next draw
    tl.to({}, { duration: 0.01 }, BREAK + 0.34);
  });
}
