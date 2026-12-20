import * as THREE from 'three/webgpu';
import { DEVICE } from '../../engine/device';
import { WINDOW } from '../../engine/slabParts';
import { portraitUrl } from '../../data/portraitPaths';
import { portraitFrame } from '../../data/portraitFrames';
import { slabPoint } from '../choreo';
import type { EntranceContext } from '../types';

/**
 * The cinematics were calibrated on the old portraits (640×768, each framed its own way): the point between the
 * eyes for a cut-in, an eye on the slab face, a mouth on the giant. The new files are framed canonically, and
 * `portraitFrames.json` says where each old point went. Everything a cinematic measured goes through here:
 *
 *  · image fractions (x from the left, y from the top): `legacyPoint`, spans with `legacySpan`;
 *  · points on the slab face (slab-local, through the window's cover-fit): `legacySlab`, `portraitPoint`;
 *  · the cut-in band reads its `focus`, `zoom`, `toWindow` and `geom` in the old frame by itself (the kit passes
 *    it `legacyMap`);
 *  · the giants are drawn from `legacyTexture`: the new file seen through the old frame, so the world positions
 *    measured on them (eyes, mouths, hands) still fall on the right spot.
 *
 * A character the pipeline has not reframed maps to itself. Calibrate new cinematics on the new files and leave
 * these out.
 */
export interface LegacyMap {
  sx: number;
  ox: number;
  sy: number;
  oy: number;
}

const IDENTITY: LegacyMap = { sx: 1, ox: 0, sy: 1, oy: 0 };

export function legacyMap(id: string): LegacyMap {
  const m = portraitFrame(id)?.m;
  return m ? { sx: m[0], ox: m[1], sy: m[2], oy: m[3] } : IDENTITY;
}

const isIdentity = (m: LegacyMap): boolean => m.sx === 1 && m.sy === 1 && m.ox === 0 && m.oy === 0;

/** A point of the old portrait (fractions from the top-left) in the new one. */
export function legacyPoint(id: string, p: readonly [number, number]): [number, number] {
  const m = legacyMap(id);
  return [p[0] * m.sx + m.ox, p[1] * m.sy + m.oy];
}

/** A length measured on the old portrait (a fraction of its height, or of its width with `axis` 'x'). */
export function legacySpan(id: string, s: number, axis: 'x' | 'y' = 'y'): number {
  const m = legacyMap(id);
  return s * (axis === 'x' ? m.sx : m.sy);
}

/** How much bigger the character is in the new portrait than in the old one (for marks sized on the old art). */
export function legacyScale(id: string): number {
  const m = legacyMap(id);
  return (m.sx + m.sy) / 2;
}

type Fitted = { spec: { id: string }; portraitRepeat: { value: THREE.Vector2 }; portraitOffset: { value: THREE.Vector2 } };

/**
 * A point of the slab face (slab-local x, y) measured on the old portrait, where it is now. Old and new files are
 * both 5:6, so the window's cover-fit is the same for both: face → old fraction → new fraction → face.
 */
export function legacySlab(slab: Fitted, p: readonly [number, number]): [number, number] {
  const m = legacyMap(slab.spec.id);
  if (isIdentity(m)) return [p[0], p[1]];
  const rep = slab.portraitRepeat.value;
  const off = slab.portraitOffset.value;
  // slab-local → window uv → portrait uv (v up) → fraction from the top
  const wu = p[0] / WINDOW.w + 0.5;
  const wv = (p[1] - WINDOW.y) / WINDOW.h + 0.5;
  const fx = ((wu - 0.5) / 1.08 + 0.5) * rep.x + off.x;
  const fy = 1 - (((wv - 0.5) / 1.08 + 0.5) * rep.y + off.y);
  const nx = fx * m.sx + m.ox;
  const ny = 1 - (fy * m.sy + m.oy);
  // and back
  const u = ((nx - off.x) / rep.x - 0.5) * 1.08 + 0.5;
  const v = ((ny - off.y) / rep.y - 0.5) * 1.08 + 0.5;
  return [(u - 0.5) * WINDOW.w, (v - 0.5) * WINDOW.h + WINDOW.y];
}

/** `slabPoint` for a point measured on the old portrait (an eye, a fist on the slab face). */
export function portraitPoint(ctx: EntranceContext, x: number, y: number, z = 0.08, out = new THREE.Vector3()): THREE.Vector3 {
  const [lx, ly] = legacySlab(ctx.slab, [x, y]);
  return slabPoint(ctx, lx, ly, z, out);
}

/* ── the old frame as a picture, for the giants ─────────────────────────── */
type Framed = { id: string; imagePath: string };

/** The file a slab shows on this device (the cut-ins use it too: it is already in the cache). */
export function portraitFile(c: { imagePath: string }): string {
  return DEVICE.handheld ? portraitUrl(c.imagePath, 'sd') : c.imagePath;
}

const LEGACY_KEEP = 3;
const legacyBitmaps = new Map<string, Promise<ImageBitmap | null>>();
const legacyReady = new Map<string, ImageBitmap>();

/**
 * Cut the old frame out of the new file, off the main thread, ahead of the cinematic (EntranceDirector.load).
 * What the old frame shows beyond the new file is transparent. Never fails: without it the giants use the new file.
 */
export function prepareLegacyPortrait(c: Framed): Promise<void> {
  const m = legacyMap(c.id);
  if (isIdentity(m) || typeof createImageBitmap !== 'function') return Promise.resolve();
  const key = c.id;
  let job = legacyBitmaps.get(key);
  if (!job) {
    job = (async () => {
      try {
        const res = await fetch(portraitFile(c));
        if (!res.ok) return null;
        const full = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
        const W = full.width;
        const H = full.height;
        const cut = await createImageBitmap(full, Math.round(m.ox * W), Math.round(m.oy * H), Math.max(1, Math.round(m.sx * W)), Math.max(1, Math.round(m.sy * H)), {
          resizeWidth: W,
          resizeHeight: H,
          resizeQuality: 'high',
          imageOrientation: 'flipY',
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        }).finally(() => full.close());
        // A later draw may have evicted this job while the bitmap was decoding.
        if (legacyBitmaps.get(key) !== job) {
          cut.close();
          return null;
        }
        legacyReady.set(key, cut);
        return cut;
      } catch {
        return null;
      }
    })();
    legacyBitmaps.set(key, job);
    // the oldest ones go (a texture already made from one keeps its copy on the GPU)
    while (legacyBitmaps.size > LEGACY_KEEP) {
      const oldest = legacyBitmaps.keys().next().value as string;
      legacyBitmaps.delete(oldest);
      legacyReady.get(oldest)?.close();
      legacyReady.delete(oldest);
    }
  }
  return job.then(() => undefined);
}

/**
 * The portrait in its old frame, as a texture for this cinematic (the caller disposes it), or `fallback` (the new
 * file) when there is nothing to remap or it is not ready.
 */
export function legacyTexture(c: Framed, fallback: THREE.Texture): THREE.Texture {
  const bmp = legacyReady.get(c.id);
  if (!bmp) return fallback;
  const tex = new THREE.Texture(bmp);
  tex.flipY = false;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.anisotropy = 4;
  tex.userData.pixels = [bmp.width, bmp.height];
  tex.needsUpdate = true;
  return tex;
}
