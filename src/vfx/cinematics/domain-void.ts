import * as THREE from 'three/webgpu';
import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle, slabPoint } from '../choreo';

/**
 * DOMINIO // VUOTO INFINITO — Gojo Satoru.
 * A pin-point of light swallows the vault into an expanding black sphere; the image inverts
 * to white/cyan while debris floats at zero gravity inside "infinite information"; the void
 * collapses into the slab, which lands with a cold ring and two six-eyed glints.
 * ~2.55 s.
 */
const CYAN = '#7FE3FF';
const ICE = '#E8FBFF';

const domainVoid: CinematicDef = {
  id: 'domain-void',
  title: 'DOMINIO // VUOTO INFINITO',
  subtitle: "Gojo Satoru — l'infinito ti guarda",
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const core = rest.position.clone();
    let voidSphere: ReturnType<typeof fx.sphere> | null = null;
    let floatStop: (() => void) | null = null;

    // 0.00 — pin-point of light, the room holds its breath
    tl.call(() => {
      fx.post('exposure', 0.55, 0.25);
      fx.sphere(core, { mode: 'energy', radius: 0.09, color: ICE, intensity: 6, duration: 0.45, grow: 0.12 });
      fx.light(core, { color: CYAN, intensity: 18, duration: 0.5, attack: 0.15 });
      fx.burst({
        count: 60,
        at: core,
        ring: { radius: [1.4, 2.2], axis: 'z' },
        velocity: { radial: [-2.6, -1.8] },
        life: [0.35, 0.5],
        size: [0.02, 0.04],
        color: [CYAN, ICE],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], 0);

    // 0.25 — the void opens
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_void', { volume: 1 });
      voidSphere = fx.sphere(core, { mode: 'void', radius: 1.75, color: CYAN, intensity: 2.2, duration: 1.2, grow: 0.55, hold: true });
      fx.shockwave(core, { color: CYAN, radius: 3.2, duration: 0.7, facing: 'camera', intensity: 3, thickness: 0.05 });
      fx.fov(7);
      fx.shake(0.3);
      fx.haze(CYAN, 1.4, 1.6);
      fx.post('chroma', 0.008, 0.2);
      // zero-gravity debris drifting inside the domain
      floatStop = fx.stream({
        rate: 70,
        duration: 1.2,
        count: 0,
        at: core,
        spread: [2.6, 1.3, 1.2],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.25] },
        life: [1.0, 1.6],
        size: [0.04, 0.11],
        endScale: 0.8,
        color: ['#9AA3AE', '#5D646E', '#C9D3DC'],
        gravity: -0.15,
        drag: 0.4,
        shape: 'shard',
        spin: [-2.5, 2.5],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.stream({
        rate: 90,
        duration: 1.1,
        count: 0,
        at: core,
        ring: { radius: [0.9, 2.4], axis: 'z' },
        velocity: { swirl: [0.6, 1.6] },
        life: [0.6, 1.1],
        size: [0.015, 0.035],
        color: [CYAN, ICE],
        shape: 'dot',
        intensity: 2.5,
      });
    }, [], 0.25);

    // 0.80 — inversion: infinite information
    tl.call(() => {
      fx.post('invert', 1, 0.06, 'none');
      fx.post('saturation', 0.15, 0.06);
      fx.flash(ICE, 0.5, 0.25);
      fx.burst({
        count: 260,
        at: core,
        spread: 2.4,
        life: [0.45, 0.7],
        size: [0.012, 0.03],
        endScale: 1,
        color: ['#FFFFFF', CYAN],
        shape: 'star',
        intensity: 4,
      });
      fx.sphere(core, { mode: 'shell', radius: 2.6, color: ICE, intensity: 2, duration: 0.6 });
      fx.sfx('mythic_glass', { volume: 0.35, rate: 1.3 });
    }, [], 0.8);

    // 1.22 — reality snaps back, the void collapses into the slab
    tl.call(() => {
      fx.post('invert', 0, 0.12, 'power2.out');
      fx.post('saturation', 1.15, 0.2);
      if (voidSphere) fx.tween(voidSphere.object.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.3, ease: 'expo.in', onComplete: () => voidSphere?.dispose() });
      fx.burst({
        count: 90,
        at: core,
        ring: { radius: [1.6, 2.6], axis: 'z' },
        velocity: { radial: [-7, -5] },
        life: [0.25, 0.35],
        size: [0.03, 0.06],
        color: [CYAN, ICE],
        shape: 'spark',
        stretch: 0.06,
        intensity: 3.5,
      });
    }, [], 1.22);

    reveal(ctx, tl, 1.5);
    enterFrom(ctx, tl, 1.5, { scale: 0.35, rot: [0, Math.PI * 0.6, 0], duration: 0.55, ease: 'back.out(1.6)', rotEase: 'expo.out' });

    // 1.50 — landing: cold ring, debris finally falls, six-eyed glints
    tl.call(() => {
      floatStop?.();
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: CYAN, radius: 3, duration: 0.6, facing: 'y', intensity: 3.5 });
      fx.light(core, { color: CYAN, intensity: 34, duration: 0.6 });
      fx.flash(CYAN, 0.25, 0.3);
      fx.shake(0.35);
      fx.hitStop(0.06, 0.05);
      fx.post('chroma', 0, 0.4);
      fx.burst({
        count: 40,
        at: core,
        spread: [1.6, 0.8, 0.8],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.5, 1.5] },
        life: [0.6, 0.9],
        size: [0.04, 0.09],
        color: ['#9AA3AE', '#5D646E'],
        gravity: 9,
        shape: 'shard',
        spin: [-8, 8],
        blend: 'alpha',
      });
    }, [], 1.52);
    tl.call(() => {
      const eyeL = slabPoint(ctx, -0.13, 0.28, 0.1, new THREE.Vector3());
      const eyeR = slabPoint(ctx, 0.13, 0.28, 0.1, new THREE.Vector3());
      for (const e of [eyeL, eyeR])
        fx.burst({ count: 1, at: e, life: 0.45, size: 0.42, endScale: 0.2, color: CYAN, shape: 'star', intensity: 5, spin: 1.5 });
      ctx.slab.pulse(4, 0.8);
    }, [], 1.95);

    settle(ctx, tl, 2.3, 0.2);
  },
};

export default domainVoid;
