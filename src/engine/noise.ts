import * as THREE from 'three/webgpu';
import { texture, vec2, float, abs, step, mix, positionWorld, normalWorld } from 'three/tsl';

/**
 * Baked tileable noise for the vault surfaces.
 *
 * The stone, concrete, brass and floor shaders used to evaluate 3D gradient / fractal / Worley noise for every
 * pixel of the largest surfaces on screen (up to ~10 noise evaluations per fragment): the single largest cost of
 * a frame. The same signals are baked once at boot into one 256² RGBA texture and read back with a texture fetch
 * each. Mipmapping + anisotropic filtering band-limit them for free, so distant detail settles to its mean
 * instead of sparkling.
 *
 *   R  gradient noise, 8 cells per tile        → n1()
 *   G  gradient noise, 32 cells per tile       → n2() (fine grain)
 *   B  4-octave fBm, base 4 cells per tile     → fbm()
 *   A  Worley F1 distance, 16 cells per tile   → cells()
 *
 * Every helper takes a 2D coordinate in "noise cycles" (the old `p.mul(freq)`) and returns roughly the same
 * range as the MaterialX function it replaces: n1/n2/fbm in [-1, 1], cells in [0, 1].
 */

const SIZE = 256;

let tex: THREE.DataTexture | null = null;

function fade(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10);
}

/** Periodic 2D gradient noise (period = `cells` along both axes), value in about [-1, 1]. */
function makeGradient(cells: number, seed: number): (x: number, y: number) => number {
  const gx = new Float32Array(cells * cells);
  const gy = new Float32Array(cells * cells);
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = 0; i < cells * cells; i++) {
    const a = rnd() * Math.PI * 2;
    gx[i] = Math.cos(a);
    gy[i] = Math.sin(a);
  }
  return (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const x0 = ((xi % cells) + cells) % cells;
    const y0 = ((yi % cells) + cells) % cells;
    const x1 = (x0 + 1) % cells;
    const y1 = (y0 + 1) % cells;
    const d = (ix: number, iy: number, dx: number, dy: number): number => gx[iy * cells + ix]! * dx + gy[iy * cells + ix]! * dy;
    const u = fade(xf);
    const v = fade(yf);
    const a = d(x0, y0, xf, yf) + u * (d(x1, y0, xf - 1, yf) - d(x0, y0, xf, yf));
    const b = d(x0, y1, xf, yf - 1) + u * (d(x1, y1, xf - 1, yf - 1) - d(x0, y1, xf, yf - 1));
    return (a + v * (b - a)) * 1.414;
  };
}

/** Periodic Worley F1 (distance to the nearest feature point, in cell units). */
function makeWorley(cells: number, seed: number): (x: number, y: number) => number {
  const px = new Float32Array(cells * cells);
  const py = new Float32Array(cells * cells);
  let s = seed >>> 0;
  const rnd = (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < cells * cells; i++) {
    px[i] = 0.12 + rnd() * 0.76;
    py[i] = 0.12 + rnd() * 0.76;
  }
  return (x: number, y: number): number => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let best = 9;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const cx = xi + ox;
        const cy = yi + oy;
        const wx = ((cx % cells) + cells) % cells;
        const wy = ((cy % cells) + cells) % cells;
        const fx = cx + px[wy * cells + wx]! - x;
        const fy = cy + py[wy * cells + wx]! - y;
        const dd = fx * fx + fy * fy;
        if (dd < best) best = dd;
      }
    }
    return Math.sqrt(best);
  };
}

/** The shared noise texture (built on first use, ~20 ms). */
export function noiseTexture(): THREE.DataTexture {
  if (tex) return tex;
  const data = new Uint8Array(SIZE * SIZE * 4);
  const r = makeGradient(8, 11);
  const g = makeGradient(32, 23);
  const o = [makeGradient(4, 37), makeGradient(8, 41), makeGradient(16, 53), makeGradient(32, 67)];
  const w = makeWorley(16, 79);
  const to8 = (v: number): number => Math.max(0, Math.min(255, Math.round((v * 0.5 + 0.5) * 255)));
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = x / SIZE;
      const v = y / SIZE;
      const i = (y * SIZE + x) * 4;
      data[i] = to8(r(u * 8, v * 8));
      data[i + 1] = to8(g(u * 32, v * 32));
      let f = 0;
      let amp = 1;
      for (let k = 0; k < 4; k++) {
        f += o[k]!(u * (4 << k), v * (4 << k)) * amp;
        amp *= 0.5;
      }
      data[i + 2] = to8(f / 1.4);
      data[i + 3] = Math.max(0, Math.min(255, Math.round(w(u * 16, v * 16) * 255)));
    }
  }
  tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.name = 'vault-noise';
  tex.needsUpdate = true;
  return tex;
}

type V2 = THREE.Node<'vec2'>;
type F = THREE.Node<'float'>;

const sample = (q: V2) => texture(noiseTexture(), q);

/** Gradient noise of `q` (cycles), [-1, 1]. */
export function n1(q: V2): F {
  return sample(q.div(8)).r.mul(2).sub(1);
}
/** Same signal from the fine channel: decorrelated from n1, cheaper on tiling at high frequencies. */
export function n2(q: V2): F {
  return sample(q.div(32)).g.mul(2).sub(1);
}
/** 4-octave fBm of `q` (cycles of its lowest octave), about [-1, 1]. */
export function fbm(q: V2): F {
  return sample(q.div(4)).b.mul(2).sub(1).mul(1.25);
}
/** Worley F1 distance of `q` (cells), [0, ~1]. */
export function cells(q: V2): F {
  return sample(q.div(16)).a;
}

/**
 * Planar projection of the world position on the face the fragment belongs to (x/z for floors and table tops,
 * x/y for walls facing ±z, z/y for walls facing ±x): what the baked 2D noise is read with.
 */
export function planarUV(p: THREE.Node<'vec3'> = positionWorld): V2 {
  const n = abs(normalWorld);
  const useX = step(0.5, n.x);
  const useY = step(0.5, n.y);
  const u = mix(mix(p.x, p.z, useX), p.x, useY);
  const v = mix(p.y, p.z, useY);
  return vec2(u, v);
}

/** Small constant offset so two reads of the same channel do not line up. */
export function shift(q: V2, a: number, b: number): V2 {
  return q.add(vec2(float(a), float(b)));
}
