import * as THREE from 'three/webgpu';
import { renderGroup, uniform } from 'three/tsl';

/**
 * Fine detail under temporal anti-aliasing (`Temporal`). The scene may be drawn smaller than the image its history
 * gathers, so what decides how much detail a pixel can hold (mip levels, the fade of drawn lines) has to count the
 * image's pixels, not the scene's: left alone, the GPU would read the portraits and the engravings from blurrier
 * maps, and no history gives back what was never drawn.
 */

// (in the render group: three does not send an object's own uniforms again while it stands still)
/** Added to the mip level of the maps read through `crisp` (0 without temporal anti-aliasing). */
export const mipBias = uniform(0).setGroup(renderGroup);
/** Sides of the scene over the image's: turns the footprint of a scene pixel into that of an image pixel. */
export const pixelScale = uniform(1).setGroup(renderGroup);

/** A map read with the detail the image can hold. `sample()` keeps it. */
export function crisp<T extends THREE.TextureNode>(map: T): T {
  map.biasNode = mipBias;
  return map;
}

/**
 * Maps are read this much sharper than one sample per pixel of the image could bear: a settled pixel is the average
 * of dozens of samples, all at different points of it.
 */
const EXTRA = 0.75;

/** `scale`: sides of the scene over the image's, under temporal anti-aliasing. */
export function setDetail(scale: number): void {
  pixelScale.value = scale;
  mipBias.value = Math.log2(scale) - EXTRA;
}
