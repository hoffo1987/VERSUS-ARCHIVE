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
let sketch: CanvasRenderingContext2D | null = null;
const _color = new THREE.Color();

/** The window of the portrait, averaged down to a few texels, in linear light. */
export function portraitGrid(slab: Slab): PortraitGrid {
  const tex = slab.portraitNode.value;
  const known = grids.get(tex);
  if (known) return known;
  const { w, h } = GRID;
  if (!sketch) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    sketch = canvas.getContext('2d', { willReadFrequently: true })!;
    sketch.imageSmoothingQuality = 'high';
  }
  const img = tex.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  const size = slab.portraitRepeat.value;
  const at = slab.portraitOffset.value;
  // what is transparent in the art shows the backdrop: a dark wash of the slab's colour
  sketch.globalAlpha = 1;
  sketch.fillStyle = '#0B0C0F';
  sketch.fillRect(0, 0, w, h);
  sketch.globalAlpha = 0.35;
  sketch.fillStyle = slab.spec.vfx.primaryColor;
  sketch.fillRect(0, 0, w, h);
  sketch.globalAlpha = 1;
  if (img?.width) sketch.drawImage(img, at.x * img.width, (1 - at.y - size.y) * img.height, size.x * img.width, size.y * img.height, 0, 0, w, h);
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
