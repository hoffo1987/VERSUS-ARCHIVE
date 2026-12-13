import * as THREE from 'three/webgpu';
import { GRID, portraitGrid } from '../engine/portraitGrid';
import type { Slab } from '../engine/SlabFactory';
import { WINDOW } from '../engine/slabParts';
import type { FxScope } from './VFXManager';

export interface CrumbleOptions {
  /** Speed every fragment starts with (the slab's own, usually). */
  carry?: THREE.Vector3;
  /** Speed away from the slab's centre, at its edge. */
  burst?: number;
  /** Fragments of the portrait on computers with WebGPU (elsewhere some three hundred sprites). */
  pieces?: number;
  gravity?: number;
  /** Seconds they lie on the table. */
  linger?: number;
}

/** The portrait is thrown as this many patches, each in the four colours of its place. */
const PATCH = { w: GRID.w / 2, h: GRID.h / 2 };
/** Fragments of a patch on the CPU pools. */
const PER_PATCH = 5;

const _at = new THREE.Vector3();
const _centre = new THREE.Vector3();
const _out = new THREE.Vector3();

/**
 * A slab goes to pieces where it stands: its portrait in fragments that keep the colour of the place they come from,
 * the acrylic in splinters. Whoever calls it hides the slab.
 */
export function crumble(fx: FxScope, slab: Slab, o: CrumbleOptions = {}): void {
  const { rgb } = portraitGrid(slab);
  const carry = o.carry ?? new THREE.Vector3();
  const away = o.burst ?? 2.2;
  const crowd = (o.pieces ?? 2000) / (PATCH.w * PATCH.h * PER_PATCH);
  const scale = slab.body.getWorldScale(_at).x;
  slab.body.localToWorld(_centre.set(0, WINDOW.y, 0));
  for (let y = 0; y < PATCH.h; y++) {
    for (let x = 0; x < PATCH.w; x++) {
      const color = [0, 1, 2, 3].map((k) => {
        const i = ((y * 2 + (k >> 1)) * GRID.w + x * 2 + (k & 1)) * 3;
        return new THREE.Color(rgb[i]!, rgb[i + 1]!, rgb[i + 2]!);
      });
      slab.body.localToWorld(_at.set(((x + 0.5) / PATCH.w - 0.5) * WINDOW.w, WINDOW.y + ((y + 0.5) / PATCH.h - 0.5) * WINDOW.h, 0.03));
      const dir = _out.copy(_at).sub(_centre).multiplyScalar(away / (0.6 * scale)).add(carry);
      const speed = dir.length();
      fx.burst({
        count: PER_PATCH,
        crowd,
        at: _at,
        spread: 0.06 * scale,
        velocity: { dir, cone: 0.22, speed: [speed * 0.5, speed * 1.1], radial: [0.1, 0.9] },
        life: [0.9, 1.5],
        size: [0.035 * scale, 0.085 * scale],
        color,
        intensity: [1, 1.2],
        gravity: o.gravity ?? 7,
        drag: 0.5,
        shape: 'shard',
        solid: 'print',
        blend: 'alpha',
        spin: [-12, 12],
        linger: o.linger,
      });
    }
  }
  fx.burst({
    count: 30,
    crowd: 8,
    at: _centre,
    spread: 0.45 * scale,
    velocity: { dir: carry.lengthSq() > 0.01 ? carry : [0, 1, 0], cone: 1.2, speed: [1, 2 + carry.length()], radial: [0.6, 2.6] },
    life: [0.8, 1.4],
    size: [0.04 * scale, 0.11 * scale],
    color: ['#F2F7FF', '#D5E2F2', slab.spec.vfx.primaryColor],
    gravity: o.gravity ?? 7,
    drag: 0.6,
    shape: 'shard',
    solid: 'glass',
    spin: [-14, 14],
    intensity: [1.2, 1.9],
    linger: o.linger,
  });
}
