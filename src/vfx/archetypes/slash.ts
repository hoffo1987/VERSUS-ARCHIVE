import * as THREE from 'three/webgpu';
import type { EntranceContext, EntranceFn } from '../types';
import { reveal, enterFrom, settle, rattle, mixHex, slabPoint } from '../choreo';

/**
 * SLASH — "Iai". The vault holds its breath, a hair-thin horizon of light crosses the pedestal, then
 * two blade cuts open an X in the air. The slab dashes in through the wound trailing steel light and
 * afterimages, a third cut passes straight through it and brands a glowing X on the travertine;
 * sliced shards rain down and a single glint pings off the frame as the blade is sheathed.
 *
 *  0.00  IAI — room lights dip, horizon glint, character SFX.
 *  0.07  FIRST CUT (rising diagonal) + its lingering scar.
 *  0.14  SECOND CUT (falling diagonal): the X flashes, air refracts, shards fly.
 *  0.10  The slab dashes in through the X (ribbon trail, two afterimages).
 *  0.34  THIRD CUT (horizontal, through the slab) + the X etched on the pedestal disc.
 *  0.56  CHIBURI — the frame shivers; one sharp star glint on the corner. Lights back.
 *  0.84  Settle. ~1.04 s.
 */

function cut(ctx: EntranceContext, at: THREE.Vector3, blade: string, edge: string, angle: number, length: number, width: number, curve: number): void {
  const { fx, colors } = ctx;
  fx.slash(at, { angle, length, width, color: blade, duration: 0.32, intensity: 3.4, curve });
  // the wound stays open for a moment: a hair-thin afterglow along the same line
  fx.slash(at, { angle, length: length * 0.94, width: 0.018, color: edge, duration: 0.8, intensity: 2.2, curve });
  const cam = ctx.fx.camera;
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion);
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
  const along = right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
  const across = right.clone().multiplyScalar(-Math.sin(angle)).addScaledVector(up, Math.cos(angle));
  for (const k of [-0.34, -0.12, 0.12, 0.34]) {
    const p = at.clone().addScaledVector(along, k * length);
    for (const s of [1, -1]) {
      fx.burst({
        count: 5,
        at: p,
        spread: 0.04,
        velocity: { dir: across.clone().multiplyScalar(s).addScaledVector(along, 0.55), cone: 0.28, speed: [2.5, 7] },
        life: [0.16, 0.4],
        size: [0.022, 0.045],
        color: [blade, '#FFF4E0', colors.primaryHex],
        drag: 3,
        gravity: 3,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.2,
      });
    }
  }
}

const slash: EntranceFn = (ctx, tl) => {
  const { fx, rest, colors, character, pedestalTop } = ctx;
  const blade = mixHex(colors.primary, '#FFFFFF', 0.45);
  const edge = mixHex(colors.secondary, '#FFFFFF', 0.3);
  const at = rest.position.clone();
  at.z += 0.35;
  const disc = pedestalTop.clone();
  disc.y += 0.025;
  let stopTrail: ((fade?: number) => void) | null = null;

  // 0.00 — iai: the draw
  tl.call(() => {
    fx.ambience(0.5, 0.1);
    fx.sfx(character.vfx.sfxKey || 'vfx_slash', { volume: 0.95 });
    fx.slash(at, { angle: 0, length: 5.4, width: 0.016, color: '#FFFFFF', duration: 0.24, intensity: 5 });
    fx.light(at, { color: blade, intensity: 6, duration: 0.25 });
  }, [], 0);

  // 0.07 / 0.14 — the X
  tl.call(() => cut(ctx, at, blade, edge, 0.78, 3.6, 0.09, 0.12), [], 0.07);
  tl.call(() => {
    cut(ctx, at, blade, edge, -0.72, 3.2, 0.075, -0.1);
    fx.light(at, { color: blade, intensity: 18, duration: 0.4 });
    fx.flash(blade, 0.18, 0.18);
    fx.shake(0.2);
    fx.shock(at, { strength: 0.016, duration: 0.4, radius: 0.5 });
    fx.burst({
      count: 16,
      at,
      spread: 0.25,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 2.2] },
      life: [0.5, 0.95],
      size: [0.03, 0.06],
      color: ['#B8C4D6', '#6B7380'],
      gravity: 5,
      drag: 1.2,
      shape: 'shard',
      spin: [-12, 12],
      blend: 'alpha',
      intensity: 0.9,
    });
  }, [], 0.14);

  // 0.10 — the dash through the wound
  reveal(ctx, tl, 0.1);
  enterFrom(ctx, tl, 0.1, { offset: [-1.9, 0.05, 0.3], rot: [0, 0.85, -0.2], scale: 0.9, duration: 0.42, ease: 'expo.out' });
  tl.call(() => {
    stopTrail = fx.trail(ctx.slab.body, { color: blade, width: 0.2, length: 18, intensity: 1.5 });
  }, [], 0.1);
  for (const t of [0.13, 0.17]) {
    tl.call(() => {
      const g = fx.ghost(ctx.slab, { color: blade, opacity: 0.5, intensity: 1.4, portrait: 0.5, duration: 0.3 });
      fx.tween(g.opacity, { value: 0, duration: 0.28, ease: 'power1.in' });
    }, [], t);
  }
  tl.call(() => stopTrail?.(0.25), [], 0.44);

  // 0.34 — the cut that passes through, and the brand it leaves on the pedestal
  tl.call(() => {
    fx.slash(at, { angle: 0.06, length: 6.2, width: 0.05, color: '#FFFFFF', duration: 0.2, intensity: 4 });
    fx.slash(disc, { facing: 'y', angle: 0.62, length: 1.9, width: 0.05, color: blade, duration: 1.0, intensity: 2.6 });
    fx.slash(disc, { facing: 'y', angle: -0.62, length: 1.9, width: 0.05, color: blade, duration: 1.0, intensity: 2.6, delay: 0.04 });
    fx.shockwave(disc, { color: edge, radius: 1.9, duration: 0.5, facing: 'y', intensity: 1.8, thickness: 0.04 });
    fx.light(disc, { color: blade, intensity: 10, duration: 0.5 });
    fx.shake(0.14);
    ctx.slab.sweep(0.45, 2.2);
  }, [], 0.34);

  // 0.56 — chiburi + glint
  rattle(ctx, tl, 0.54, 0.02, 0.2, 6);
  tl.call(() => {
    fx.ambience(1, 0.35);
    const tip = slabPoint(ctx, 0.44, 0.74, 0.09);
    fx.burst({ count: 1, at: tip, life: 0.4, size: 0.36, endScale: 0.15, color: '#FFFFFF', shape: 'star', intensity: 5, spin: 2.2 });
    fx.light(tip, { color: blade, intensity: 5, duration: 0.3, distance: 4 });
    ctx.slab.pulse(2.6, 0.6);
  }, [], 0.6);

  settle(ctx, tl, 0.84, 0.15);
  // short tail so the sparks finish while the slab is settled
  tl.to({}, { duration: 0.05 }, '>');
};

export default slash;
