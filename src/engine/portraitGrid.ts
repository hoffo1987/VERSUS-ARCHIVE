import * as THREE from 'three/webgpu';
import type { Rarity } from '../config/rarity';
import type { Slab } from './SlabFactory';

/**
 * The backdrop behind the cut-out, per rarity: card stock (darkened toward graphite, so the character always
 * stands out), how much of the character's own colours it takes, and how dark the character's shadow falls on it.
 */
export const BACKDROP: Record<Rarity, { stock: string; tint: number; shadow: number }> = {
  common: { stock: '#5E6166', tint: 0.22, shadow: 0.42 },
  rare: { stock: '#5A4630', tint: 0.32, shadow: 0.48 },
  epic: { stock: '#3C434D', tint: 0.4, shadow: 0.52 },
  mythic: { stock: '#17151A', tint: 0.38, shadow: 0.6 },
};

/** A portrait in a few texels, read on the CPU: the bounced light and the fragments of a slab take their colours here. */
export const GRID = { w: 14, h: 18 } as const;
export const REFLECTION_GRID = { w: 28, h: 36 } as const;

export interface PortraitGrid {
  /** Both grids are linear RGB, bottom row first (v up). */
  rgb: Float32Array;
  reflection: Float32Array;
}

const grids = new WeakMap<THREE.Texture, PortraitGrid>();
let board: CanvasRenderingContext2D | null = null;
const paper = new THREE.Color();
const top = new THREE.Color();
const bottom = new THREE.Color();
const wash = new THREE.Color();
const linear = Float32Array.from({ length: 256 }, (_, i) => wash.setRGB(i / 255, 0, 0, THREE.SRGBColorSpace).r);

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  return g;
}

/** One 56 × 72 CPU read. Each 2 × 2 block becomes a reflection texel, four of those give a diffuse texel. */
export function portraitGrid(slab: Slab): PortraitGrid {
  const tex = slab.portraitNode.value;
  const known = grids.get(tex);
  if (known) return known;
  const w = REFLECTION_GRID.w * 2;
  const h = REFLECTION_GRID.h * 2;
  board ??= canvas(w, h);
  const img = tex.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  const size = slab.portraitRepeat.value;
  const at = slab.portraitOffset.value;
  board.clearRect(0, 0, w, h);
  if (img?.width) {
    // Same centred 8 % bleed as the window shader in SlabFactory.
    const sw = size.x / 1.08;
    const sh = size.y / 1.08;
    const x = at.x + (size.x - sw) / 2;
    const y = at.y + (size.y - sh) / 2;
    board.drawImage(img, x * img.width, (tex.flipY ? 1 - y - sh : y) * img.height, sw * img.width, sh * img.height, 0, 0, w, h);
  }
  const px = board.getImageData(0, 0, w, h).data;
  const reflection = new Float32Array(REFLECTION_GRID.w * REFLECTION_GRID.h * 3);
  // Composite cut-outs over a dark wash of the two print colours in linear light.
  const { stock, tint } = BACKDROP[slab.spec.rarity];
  paper.set(stock);
  top.set(slab.spec.vfx.primaryColor).lerp(paper, 1 - tint);
  bottom.set(slab.spec.vfx.secondaryColor).lerp(paper.multiplyScalar(0.45), 1 - tint * 0.55).multiplyScalar(0.6);
  for (let y = 0; y < h; y++) {
    wash.lerpColors(bottom, top, ((y + 0.5) / h) ** 1.2);
    // ImageBitmaps from portraitImage.ts already have the bottom row first.
    const row = (tex.flipY ? h - 1 - y : y) * w;
    for (let x = 0; x < w; x++) {
      const from = (row + x) * 4;
      const to = ((y >> 1) * REFLECTION_GRID.w + (x >> 1)) * 3;
      const a = px[from + 3]! / (255 * 4);
      const b = 0.25 - a;
      reflection[to]! += linear[px[from]!]! * a + wash.r * b;
      reflection[to + 1]! += linear[px[from + 1]!]! * a + wash.g * b;
      reflection[to + 2]! += linear[px[from + 2]!]! * a + wash.b * b;
    }
  }
  const rgb = new Float32Array(GRID.w * GRID.h * 3);
  for (let y = 0; y < REFLECTION_GRID.h; y++) {
    for (let x = 0; x < REFLECTION_GRID.w; x++) {
      const from = (y * REFLECTION_GRID.w + x) * 3;
      const to = ((y >> 1) * GRID.w + (x >> 1)) * 3;
      for (let k = 0; k < 3; k++) {
        rgb[to + k]! += reflection[from + k]! * 0.25;
      }
    }
  }
  const grid: PortraitGrid = { rgb, reflection };
  // a portrait still streaming in is looked at again when its texture arrives
  if (img?.width) grids.set(tex, grid);
  return grid;
}
