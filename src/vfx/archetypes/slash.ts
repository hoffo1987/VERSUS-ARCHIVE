import type { EntranceFn } from '../types';
import { reveal, enterFrom, settle, rattle, mixHex } from '../choreo';

/**
 * SLASH — two blade cuts cross in front of the pedestal; the slab dashes in through
 * the X, sparks spray along the cuts and a cold glint runs over the glass.
 * ~0.95 s.
 */
const slash: EntranceFn = (ctx, tl) => {
  const { fx, rest, colors, character } = ctx;
  const blade = mixHex(colors.primary, '#FFFFFF', 0.45);
  const at = rest.position.clone();
  at.z += 0.35;

  tl.call(() => {
    fx.sfx(character.vfx.sfxKey || 'vfx_slash', { volume: 0.95 });
    fx.slash(at, { angle: 0.78, length: 3.4, width: 0.085, color: blade, duration: 0.34, intensity: 3.2, curve: 0.12 });
  }, [], 0);
  tl.call(() => {
    fx.slash(at, { angle: -0.72, length: 3.0, width: 0.07, color: blade, duration: 0.3, intensity: 3, curve: -0.1 });
    fx.light(at, { color: blade, intensity: 14, duration: 0.4 });
    fx.flash(blade, 0.16, 0.18);
    fx.shake(0.18);
    for (const dir of [
      [0.72, 0.7, 0],
      [-0.72, -0.7, 0],
      [-0.7, 0.72, 0],
      [0.7, -0.72, 0],
    ] as const) {
      fx.burst({
        count: 16,
        at,
        spread: 0.05,
        velocity: { dir, cone: 0.22, speed: [3.5, 8] },
        life: [0.18, 0.42],
        size: [0.025, 0.05],
        color: [blade, '#FFF4E0', colors.primaryHex],
        drag: 3,
        gravity: 3,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.2,
      });
    }
    fx.burst({
      count: 14,
      at,
      spread: 0.25,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 2] },
      life: [0.5, 0.9],
      size: [0.03, 0.06],
      color: ['#B8C4D6', '#6B7380'],
      gravity: 5,
      drag: 1.2,
      shape: 'shard',
      spin: [-12, 12],
      blend: 'alpha',
      intensity: 0.9,
    });
  }, [], 0.09);

  reveal(ctx, tl, 0.08);
  enterFrom(ctx, tl, 0.08, { offset: [-1.6, 0.05, 0.25], rot: [0, 0.75, -0.18], scale: 0.92, duration: 0.42, ease: 'expo.out' });
  tl.call(() => ctx.slab.sweep(0.45, 2.2), [], 0.32);
  rattle(ctx, tl, 0.5, 0.02, 0.22, 6);
  settle(ctx, tl, 0.8, 0.15);
  // short tail so the sparks finish while the slab is settled
  tl.to({}, { duration: 0.05 }, '>');
};

export default slash;
