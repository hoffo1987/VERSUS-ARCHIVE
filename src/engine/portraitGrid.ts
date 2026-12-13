import * as THREE from 'three/webgpu';
import type { Slab } from './SlabFactory';

/** A portrait in a few texels, read on the CPU: the bounced light and the fragments of a slab take their colours here. */
export const GRID = { w: 14, h: 18 } as const;

export interface PortraitGrid {
  /** linear, bottom row first (v up) */
  rgb: Float32Array;
  mean: [number, number, number];
}

const grids = new WeakMap<THREE.Texture, PortraitGrid>();
/** The window over its backdrop, then the same reduced to the grid (in one step the cut-outs' edges would bleed). */
let board: CanvasRenderingContext2D | null = null;
let sketch: CanvasRenderingContext2D | null = null;
const FINE = 8;
const _color = new THREE.Color();

function canvas(w: number, h: number): CanvasRenderingContext2D {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  return g;
}

/** The window of the portrait, averaged down to a few texels, in linear light. */
export function portraitGrid(slab: Slab): PortraitGrid {
  const tex = slab.portraitNode.value;
  const known = grids.get(tex);
  if (known) return known;
  const { w, h } = GRID;
  board ??= canvas(w * FINE, h * FINE);
  sketch ??= canvas(w, h);
  const img = tex.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  const size = slab.portraitRepeat.value;
  const at = slab.portraitOffset.value;
  // what is transparent in the art shows the backdrop: a dark wash of the slab's colour
  board.globalAlpha = 1;
  board.fillStyle = '#0B0C0F';
  board.fillRect(0, 0, w * FINE, h * FINE);
  board.globalAlpha = 0.35;
  board.fillStyle = slab.spec.vfx.primaryColor;
  board.fillRect(0, 0, w * FINE, h * FINE);
  board.globalAlpha = 1;
  if (img?.width) {
    // a bitmap decoded for the GPU has its bottom row first (portraitImage.ts): drawn upside down, it stands up
    if (!tex.flipY) board.setTransform(1, 0, 0, -1, 0, h * FINE);
    const top = tex.flipY ? 1 - at.y - size.y : at.y;
    board.drawImage(img, at.x * img.width, top * img.height, size.x * img.width, size.y * img.height, 0, 0, w * FINE, h * FINE);
    board.resetTransform();
  }
  sketch.drawImage(board.canvas, 0, 0, w, h);
  const px = sketch.getImageData(0, 0, w, h).data;
  const rgb = new Float32Array(w * h * 3);
  const sum: [number, number, number] = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = ((h - 1 - y) * w + x) * 4;
      const to = (y * w + x) * 3;
      _color.setRGB(px[from]! / 255, px[from + 1]! / 255, px[from + 2]! / 255, THREE.SRGBColorSpace);
      _color.toArray(rgb, to);
      sum[0] += _color.r;
      sum[1] += _color.g;
      sum[2] += _color.b;
    }
  }
  const n = w * h;
  const grid: PortraitGrid = { rgb, mean: [sum[0] / n, sum[1] / n, sum[2] / n] };
  // a portrait still streaming in is looked at again when its texture arrives
  if (img?.width) grids.set(tex, grid);
  return grid;
}
