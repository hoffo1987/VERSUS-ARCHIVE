import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { float, mx_worley_noise_vec2, smoothstep, uniform, uv, vec2, length, max } from 'three/tsl';
import type { Slab } from '../engine/SlabFactory';
import { SLAB, slotCenter, pedestalAnchor, type PlayerId } from '../engine/layout';
import type { VFXManager } from '../vfx/VFXManager';

/** Promise that resolves after `s` seconds of gsap time (honours global time scale & step mode). */
export function wait(s: number): Promise<void> {
  return new Promise((r) => gsap.delayedCall(Math.max(0, s), r));
}

/** Kill every transform tween on a slab (group + body). */
export function killSlabTweens(slab: Slab): void {
  gsap.killTweensOf(slab.group.position);
  gsap.killTweensOf(slab.group.rotation);
  gsap.killTweensOf(slab.group.scale);
  gsap.killTweensOf(slab.body.position);
  gsap.killTweensOf(slab.body.rotation);
  gsap.killTweensOf(slab.body.scale);
}

export const FLAT = -Math.PI / 2;
export const REST_TILT = -0.12;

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

/**
 * Parabolic flight from wherever the slab is to a slot: lift, arc, flip flat, slam.
 * Calls `onLand` at contact. Resolves when settled.
 */
export function flyToSlot(
  slab: Slab,
  player: PlayerId,
  slot: number,
  o: { duration?: number; apex?: number; spin?: number; onLand?: () => void } = {},
): Promise<void> {
  killSlabTweens(slab);
  const g = slab.group;
  const from = g.position.clone();
  const to = slotCenter(player, slot);
  const dur = o.duration ?? 0.72;
  const apex = o.apex ?? Math.max(from.y, to.y) + 1.15 + from.distanceTo(to) * 0.08;
  const ctrl = from.clone().lerp(to, 0.45).setY(apex);
  const startRot = g.rotation.clone();
  const spin = o.spin ?? (player === 0 ? 1 : -1) * 0.18;
  const st = { t: 0 };
  const p = new THREE.Vector3();
  return new Promise((resolve) => {
    const tl = gsap.timeline({ onComplete: () => resolve() });
    // settle any idle-bob / hover offset on the body while flying
    tl.to(slab.body.position, { x: 0, y: 0, z: 0, duration: dur * 0.6, ease: 'power2.out' }, 0);
    tl.to(slab.body.rotation, { x: 0, y: 0, z: 0, duration: dur * 0.6, ease: 'power2.out' }, 0);
    tl.to(st, {
      t: 1,
      duration: dur,
      ease: 'power2.in',
      onUpdate: () => {
        const t = st.t;
        const u = 1 - t;
        // quadratic bezier
        p.set(
          u * u * from.x + 2 * u * t * ctrl.x + t * t * to.x,
          u * u * from.y + 2 * u * t * ctrl.y + t * t * to.y,
          u * u * from.z + 2 * u * t * ctrl.z + t * t * to.z,
        );
        g.position.copy(p);
        const k = Math.min(1, t * 1.25);
        const e = k * k * (3 - 2 * k);
        g.rotation.x = startRot.x + (FLAT - startRot.x) * e;
        g.rotation.y = startRot.y * (1 - e) + Math.sin(t * Math.PI) * spin;
        g.rotation.z = startRot.z * (1 - e) + Math.sin(t * Math.PI) * spin * 0.6;
      },
    }, 0);
    tl.call(() => {
      g.position.copy(to);
      g.rotation.set(FLAT, 0, 0);
      slab.body.position.set(0, 0, 0);
      slab.body.rotation.set(0, 0, 0);
      // a slab removed from the table meanwhile (quit / new match) lands silently
      if (g.parent) o.onLand?.();
    });
    // squash on contact (body scale in local z = vertical when flat)
    tl.to(slab.body.scale, { x: 1.04, y: 1.03, z: 0.7, duration: 0.05, ease: 'power2.out' });
    tl.to(slab.body.scale, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'elastic.out(1, 0.45)' });
  });
}

/** Thud effects when a slab lands in a slot. */
export function landingFx(vfx: VFXManager, player: PlayerId, slot: number, color: string, strength = 1): void {
  const fx = vfx.scope();
  const c = slotCenter(player, slot);
  const pan = player === 0 ? -0.55 : 0.55;
  fx.sfx('card_place', { volume: 0.85 * strength, pan });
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
  vfx.sm.rig.addTrauma(0.16 * strength);
  // weight: a tiny zoom-in thump (trauma 0.16 alone is ~0.007 units of shake, sub-pixel from overhead)
  vfx.sm.rig.punchFov(-0.5 * strength);
  vfx.sm.slots[player][slot]!.flashLed(9);
  gsap.delayedCall(2, () => fx.dispose());
}

/** Reroll: the slab is kicked off the pedestal, tumbling into the dark. */
export function ejectSlab(vfx: VFXManager, slab: Slab): Promise<void> {
  killSlabTweens(slab);
  const fx = vfx.scope();
  const g = slab.group;
  const ped = pedestalAnchor();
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
      vfx.sm.pedestal.kick(10, 0.9);
      fx.burst({
        count: 26,
        at: [ped.x, 0.55, ped.z],
        ring: { radius: [0.5, 0.8] },
        velocity: { radial: [0.8, 2], dir: [0, 1, -0.4], speed: [0.3, 0.8] },
        life: [0.5, 0.9],
        size: [0.22, 0.36],
        endScale: 2.2,
        color: ['#9C9285', '#6E675D'],
        drag: 3,
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.25, 0.4],
      });
      vfx.sm.rig.addTrauma(0.18);
    }, [], 0.12);
    tl.to(g.position, { y: ped.y + 2.6, z: ped.z - 5.5, x: ped.x + 1.4, duration: 0.65, ease: 'power2.in' }, 0.12);
    tl.to(g.rotation, { x: REST_TILT - 4.2, z: 1.6, y: 0.8, duration: 0.65, ease: 'power1.in' }, 0.12);
    tl.to(g.scale, { x: 0.6, y: 0.6, z: 0.6, duration: 0.65, ease: 'power2.in' }, 0.12);
    tl.call(() => slab.setDim(1, 0.3), [], 0.3);
  });
}

/* ──────────────────────────────────────────────────────────────────────────
   Glass micro-crack: an emissive fissure network on the face of a slab that
   flares on impact and fades away (temporary, as per the showdown brief).
   ────────────────────────────────────────────────────────────────────────── */
export function glassCrack(slab: Slab, o: { color?: string; at?: [number, number]; duration?: number; intensity?: number } = {}): void {
  const grow = uniform(0);
  const heat = uniform(1);
  const col = uniform(new THREE.Color(o.color ?? '#FFF2DC'));
  const center = uniform(new THREE.Vector2(...(o.at ?? [0.2 * (Math.random() - 0.5), 0.15])));
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
  const p = uv().sub(0.5).mul(vec2(SLAB.W, SLAB.H));
  const d = length(p.sub(center));
  const cells = mx_worley_noise_vec2(p.mul(7.5).add(center.mul(3)));
  const edge = smoothstep(0.075, 0.0, cells.y.sub(cells.x));
  const radial = smoothstep(grow.mul(0.9), grow.mul(0.9).sub(0.25), d);
  const star = smoothstep(0.03, 0.0, max(d.sub(0.02), float(0))).mul(2);
  mat.colorNode = col.mul(heat.mul(3).add(0.4));
  mat.opacityNode = edge.mul(radial).add(star.mul(radial)).mul(heat.add(0.15)).clamp(0, 1);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SLAB.W * 0.92, SLAB.H * 0.94), mat);
  mesh.position.z = SLAB.D / 2 + 0.006;
  mesh.renderOrder = 6;
  slab.body.add(mesh);
  const dur = o.duration ?? 1.6;
  gsap.timeline({
    onComplete: () => {
      mesh.removeFromParent();
      mesh.geometry.dispose();
      mat.dispose();
    },
  })
    .to(grow, { value: 1, duration: 0.16, ease: 'power3.out' }, 0)
    .to(heat, { value: 0.25, duration: 0.4, ease: 'power2.out' }, 0.05)
    .to(heat, { value: 0, duration: dur - 0.45, ease: 'power1.in' }, 0.45);
}
