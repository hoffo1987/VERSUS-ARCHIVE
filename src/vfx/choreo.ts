import * as THREE from 'three/webgpu';
import type { EntranceContext } from './types';
import type { Vec3In } from './particles';

/**
 * Shared choreography building blocks for archetypes and cinematics.
 * They only add tweens/calls to the given timeline, so they stay skippable.
 */

/** Make the slab visible at time `t`. */
export function reveal(ctx: EntranceContext, tl: gsap.core.Timeline, t: number | string = 0): void {
  tl.set(ctx.slab.group, { visible: true }, t);
}

/**
 * Animate the slab FROM an offset pose TO the rest pose.
 * `offset` is added to rest.position; `rot` is added to rest.rotation; `scale` is the start scale.
 */
export function enterFrom(
  ctx: EntranceContext,
  tl: gsap.core.Timeline,
  t: number | string,
  o: { offset?: Vec3In; rot?: Vec3In; scale?: number; duration?: number; ease?: string; rotEase?: string },
): void {
  const { slab, rest } = ctx;
  const off = o.offset ?? [0, 0, 0];
  const rot = o.rot ?? [0, 0, 0];
  const ox = Array.isArray(off) ? off[0] : (off as THREE.Vector3).x;
  const oy = Array.isArray(off) ? off[1] : (off as THREE.Vector3).y;
  const oz = Array.isArray(off) ? off[2] : (off as THREE.Vector3).z;
  const rx = Array.isArray(rot) ? rot[0] : (rot as THREE.Vector3).x;
  const ry = Array.isArray(rot) ? rot[1] : (rot as THREE.Vector3).y;
  const rz = Array.isArray(rot) ? rot[2] : (rot as THREE.Vector3).z;
  const d = o.duration ?? 0.6;
  const s0 = o.scale ?? 1;
  tl.fromTo(
    slab.group.position,
    { x: rest.position.x + ox, y: rest.position.y + oy, z: rest.position.z + oz },
    { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration: d, ease: o.ease ?? 'power3.out', immediateRender: false },
    t,
  );
  tl.fromTo(
    slab.group.rotation,
    { x: rest.rotation.x + rx, y: rest.rotation.y + ry, z: rest.rotation.z + rz },
    { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration: d, ease: o.rotEase ?? o.ease ?? 'power3.out', immediateRender: false },
    t,
  );
  if (s0 !== 1)
    tl.fromTo(
      slab.group.scale,
      { x: s0, y: s0, z: s0 },
      { x: 1, y: 1, z: 1, duration: d, ease: o.ease ?? 'power3.out', immediateRender: false },
      t,
    );
}

/** Guarantee the end state: group at rest, body at identity. Call at the very end of a timeline. */
export function settle(ctx: EntranceContext, tl: gsap.core.Timeline, t: number | string = '>', duration = 0.18, ease = 'power2.out'): void {
  const { slab, rest } = ctx;
  tl.to(slab.group.position, { x: rest.position.x, y: rest.position.y, z: rest.position.z, duration, ease }, t);
  tl.to(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration, ease }, '<');
  tl.to(slab.group.scale, { x: 1, y: 1, z: 1, duration, ease }, '<');
  tl.to(slab.body.position, { x: 0, y: 0, z: 0, duration, ease }, '<');
  tl.to(slab.body.rotation, { x: 0, y: 0, z: 0, duration, ease }, '<');
  tl.to(slab.body.scale, { x: 1, y: 1, z: 1, duration, ease }, '<');
}

/** Body squash on landing (local scale + small dip), returns to identity. */
export function squash(ctx: EntranceContext, tl: gsap.core.Timeline, t: number | string, amount = 0.12, duration = 0.32): void {
  const b = ctx.slab.body;
  tl.to(b.scale, { x: 1 + amount * 0.6, y: 1 - amount, z: 1, duration: duration * 0.25, ease: 'power2.out' }, t);
  tl.to(b.scale, { x: 1, y: 1, z: 1, duration: duration * 0.75, ease: 'elastic.out(1.1, 0.45)' }, '>');
}

/** Body shake (vibration) for `duration`, returns to identity. */
export function rattle(ctx: EntranceContext, tl: gsap.core.Timeline, t: number | string, amplitude = 0.03, duration = 0.3, steps = 8): void {
  const b = ctx.slab.body;
  const dt = duration / steps;
  for (let i = 0; i < steps; i++) {
    const k = 1 - i / steps;
    tl.to(
      b.position,
      { x: (Math.random() * 2 - 1) * amplitude * k, y: (Math.random() * 2 - 1) * amplitude * k, duration: dt, ease: 'none' },
      i === 0 ? t : '>',
    );
  }
  tl.to(b.position, { x: 0, y: 0, z: 0, duration: dt, ease: 'power1.out' }, '>');
}

/**
 * The all-purpose "hit": shockwave + sparks + light + shake + flash, tinted.
 * Call it from inside tl.call().
 */
export function impact(
  ctx: EntranceContext,
  at: Vec3In,
  o: { color?: THREE.ColorRepresentation; strength?: number; ground?: boolean; sparks?: number } = {},
): void {
  const { fx } = ctx;
  const s = o.strength ?? 1;
  const color = o.color ?? ctx.colors.primaryHex;
  fx.shockwave(at, { color, radius: 1.6 + s * 1.4, duration: 0.45 + s * 0.2, facing: o.ground ? 'y' : 'camera', intensity: 2.5 + s });
  fx.burst({
    count: Math.round((o.sparks ?? 40) * s),
    at,
    spread: 0.08,
    velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2.5 * s, 6.5 * s] },
    life: [0.25, 0.6],
    size: [0.03, 0.07],
    color: [color, '#FFF4E0'],
    gravity: 6,
    drag: 2.5,
    shape: 'spark',
    stretch: 0.06,
    hot: 0.8,
    intensity: 3,
  });
  fx.light(at, { color, intensity: 22 * s, duration: 0.35 + s * 0.2 });
  fx.shake(0.25 * s);
  fx.flash(color, 0.18 * s, 0.25);
}

/** Point on the slab face (local x/y in slab units) converted to world space at call time. */
export function slabPoint(ctx: EntranceContext, x = 0, y = 0, z = 0.08, out = new THREE.Vector3()): THREE.Vector3 {
  ctx.slab.group.updateWorldMatrix(true, false);
  return out.set(x, y, z).applyMatrix4(ctx.slab.group.matrixWorld);
}

/** Mix two colours to a hex string. */
export function mixHex(a: THREE.ColorRepresentation, b: THREE.ColorRepresentation, t: number): string {
  return `#${new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString()}`;
}
