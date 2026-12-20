import * as THREE from 'three/webgpu';
import { RARITY } from '../config/rarity';
import { SLAB } from './layout';
import { portraitGrid, REFLECTION_GRID } from './portraitGrid';
import type { Slab } from './SlabFactory';
import { FOOTER, PLAQUE, WINDOW } from './slabParts';
import { EDITION } from './slabDesign';

/** A planar reflection proxy: one texel of guard band around the complete slab. */
const W = Math.round(REFLECTION_GRID.w * SLAB.W / WINDOW.w);
const H = Math.round(REFLECTION_GRID.h * SLAB.H / WINDOW.h);
export const TILE = { w: W + 2, h: H + 2 };

interface Print {
  pixels: Uint16Array;
  mean: [number, number, number];
}

const prints = new WeakMap<THREE.Texture, Print>();
const half = THREE.DataUtils.toHalfFloat;

/**
 * Prepare once while the slab is staged. Only the portrait has detail at this footprint:
 * the casing, certificate and score strip are bands of their respective stock and metal.
 * The shader filters towards the same tile's mean when the reflection spreads out.
 */
export function reflectionPrint(slab: Slab): Print {
  const tex = slab.portraitNode.value;
  const cached = prints.get(tex);
  if (cached) return cached;
  const { reflection } = portraitGrid(slab);
  const { w, h } = REFLECTION_GRID;
  const rim = new THREE.Color(RARITY[slab.spec.rarity].accent).multiplyScalar(0.64).toArray();
  const paper = new THREE.Color(EDITION[slab.spec.rarity].reflected).toArray();
  const dark = new THREE.Color('#25232A').toArray();
  const pixels = new Uint16Array(TILE.w * TILE.h * 4);
  const mean: Print['mean'] = [0, 0, 0];
  const xStart = Math.round((W - w) / 2);
  const yStart = Math.round((0.5 + WINDOW.y / SLAB.H) * H - h / 2);
  for (let y = 0; y < TILE.h; y++) {
    const iy = THREE.MathUtils.clamp(y - 1, 0, H - 1);
    const v = ((iy + 0.5) / H - 0.5) * SLAB.H;
    const label = Math.abs(v - PLAQUE.y) < PLAQUE.h / 2;
    const stats = Math.abs(v - FOOTER.y) < FOOTER.h / 2;
    for (let x = 0; x < TILE.w; x++) {
      const ix = THREE.MathUtils.clamp(x - 1, 0, W - 1);
      const inside = ix >= xStart && ix < xStart + w;
      const isInk = inside && iy >= yStart && iy < yStart + h;
      const src = ((iy - yStart) * w + ix - xStart) * 3;
      const dst = (y * TILE.w + x) * 4;
      const base = inside && label ? paper : inside && stats ? dark : rim;
      for (let k = 0; k < 3; k++) {
        const c = isInk ? reflection[src + k]! : base[k]!;
        pixels[dst + k] = half(c);
        if (x > 0 && x <= W && y > 0 && y <= H) mean[k]! += c;
      }
      pixels[dst + 3] = 0x3c00;
    }
  }
  for (let k = 0; k < 3; k++) mean[k]! /= W * H;
  const print = { pixels, mean };
  prints.set(tex, print);
  return print;
}
