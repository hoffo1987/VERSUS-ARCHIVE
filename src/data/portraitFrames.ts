import frames from './portraitFrames.json';

/**
 * How each portrait was framed by scripts/portraits/ (written there, read here):
 *  · `m` [sx, ox, sy, oy]: where a point of the old 640×768 portrait (fractions from the top-left) lands in the new
 *    one, `nx = fx·sx + ox`, `ny = fy·sy + oy`. The cinematics were calibrated on the old files (see
 *    `vfx/cutscene/legacy.ts`);
 *  · `style`: drawn, render or pixel art;
 *  · `face` [cx, cy, size]: the face found in the new file (fractions; size over the height). Without it the
 *    subject was framed whole;
 *  · `bg` 1: the picture keeps its scene. The slab shows it whole (a full art); the alpha is still the subject's
 *    matte, for the relief and for the cinematics that cut the character out. Without it the portrait is a cut-out.
 */
export interface PortraitFrame {
  m: readonly [number, number, number, number];
  style: 'drawn' | 'render' | 'pixel';
  face?: readonly [number, number, number];
  bg?: 1;
}

const FRAMES = frames as unknown as Record<string, PortraitFrame>;

/** The frame of a character's portrait (none for a file the pipeline has not made yet). */
export function portraitFrame(id: string): PortraitFrame | undefined {
  return FRAMES[id];
}

/** Where the canonical frame puts a face: centred, its centre at 0.36 of the height. */
export const CANONICAL_FACE: readonly [number, number] = [0.5, 0.36];
