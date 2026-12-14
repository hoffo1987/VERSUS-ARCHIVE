/**
 * The volumes' noise: one tileable 3D field baked on the CPU into an RGBA8 `Data3DTexture`, read with repeat
 * wrapping so a shader can scroll and twist through it forever without a seam. Every volume (fire, smoke, the
 * domain's mist) samples the same texture: one upload, one binding, no noise maths per raymarch step.
 *
 *  R  billows: Perlin fBm carved by inverted Worley (the "Perlin-Worley" of cloud renderers): round puffs
 *     with soft valleys, the body of smoke and flame
 *  G  detail: higher-frequency Perlin fBm, for eroding edges into wisps and licks
 *  B  cells: inverted Worley fBm alone, the sharp-edged pockets of ink and soot
 *  A  a second, independent Perlin fBm (decorrelated scroll for flame tongues)
 *
 * 64³ texels, ~1 MB. Baking takes some tens of milliseconds, so it is done once, at boot (`warmVolumes`).
 */

const SIZE = 64;

/** Deterministic hash of an integer triple and a seed → 0..1. */
function hash3(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144269504) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const GRADS = [
  [1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1],
  [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1],
] as const;

/** A periodic lattice: per-cell values precomputed once, read wrapped (the hot loop does no hashing). */
class Lattice {
  readonly gx: Float32Array;
  readonly gy: Float32Array;
  readonly gz: Float32Array;
  constructor(
    readonly period: number,
    seed: number,
    kind: 'gradient' | 'points',
  ) {
    const n = period ** 3;
    this.gx = new Float32Array(n);
    this.gy = new Float32Array(n);
    this.gz = new Float32Array(n);
    for (let z = 0, i = 0; z < period; z++) {
      for (let y = 0; y < period; y++) {
        for (let x = 0; x < period; x++, i++) {
          if (kind === 'gradient') {
            const g = GRADS[Math.floor(hash3(x, y, z, seed) * 12)]!;
            this.gx[i] = g[0];
            this.gy[i] = g[1];
            this.gz[i] = g[2];
          } else {
            this.gx[i] = hash3(x, y, z, seed);
            this.gy[i] = hash3(x, y, z, seed + 17);
            this.gz[i] = hash3(x, y, z, seed + 31);
          }
        }
      }
    }
  }
  /** Wrapped cell index (periods are powers of two: a mask wraps negatives too). */
  index(x: number, y: number, z: number): number {
    const m = this.period - 1;
    return ((z & m) * this.period + (y & m)) * this.period + (x & m);
  }
}

const fade = (t: number): number => t * t * t * (t * (t * 6 - 15) + 10);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Tileable Perlin noise on a gradient lattice; about −1..1. */
function perlin(L: Lattice, x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const { gx, gy, gz } = L;
  let c = L.index(xi, yi, zi);
  const n000 = gx[c]! * xf + gy[c]! * yf + gz[c]! * zf;
  c = L.index(xi + 1, yi, zi);
  const n100 = gx[c]! * (xf - 1) + gy[c]! * yf + gz[c]! * zf;
  c = L.index(xi, yi + 1, zi);
  const n010 = gx[c]! * xf + gy[c]! * (yf - 1) + gz[c]! * zf;
  c = L.index(xi + 1, yi + 1, zi);
  const n110 = gx[c]! * (xf - 1) + gy[c]! * (yf - 1) + gz[c]! * zf;
  c = L.index(xi, yi, zi + 1);
  const n001 = gx[c]! * xf + gy[c]! * yf + gz[c]! * (zf - 1);
  c = L.index(xi + 1, yi, zi + 1);
  const n101 = gx[c]! * (xf - 1) + gy[c]! * yf + gz[c]! * (zf - 1);
  c = L.index(xi, yi + 1, zi + 1);
  const n011 = gx[c]! * xf + gy[c]! * (yf - 1) + gz[c]! * (zf - 1);
  c = L.index(xi + 1, yi + 1, zi + 1);
  const n111 = gx[c]! * (xf - 1) + gy[c]! * (yf - 1) + gz[c]! * (zf - 1);
  const u = fade(xf);
  const v = fade(yf);
  const w = fade(zf);
  return lerp(lerp(lerp(n000, n100, u), lerp(n010, n110, u), v), lerp(lerp(n001, n101, u), lerp(n011, n111, u), v), w);
}

/** Tileable Worley on a point lattice: distance to the nearest feature point (0 at a point, ~1 far). */
function worley(L: Lattice, x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  let best = 9;
  for (let k = -1; k <= 1; k++) {
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const c = L.index(xi + i, yi + j, zi + k);
        const dx = xi + i + L.gx[c]! - x;
        const dy = yi + j + L.gy[c]! - y;
        const dz = zi + k + L.gz[c]! - z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < best) best = d;
      }
    }
  }
  return Math.min(1, Math.sqrt(best));
}

/** fBm over `octaves` lattices of doubling period, starting at `base` cells across the texture. */
function octaves(base: number, count: number, seed: number, kind: 'gradient' | 'points'): Lattice[] {
  return Array.from({ length: count }, (_, o) => new Lattice(base * 2 ** o, seed + o * 101, kind));
}

function perlinFbm(ls: Lattice[], x: number, y: number, z: number): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  for (const L of ls) {
    const f = L.period / SIZE;
    sum += amp * perlin(L, x * f, y * f, z * f);
    norm += amp;
    amp *= 0.5;
  }
  return sum / norm;
}

function worleyFbm(ls: Lattice[], x: number, y: number, z: number): number {
  let sum = 0;
  let amp = 0.625;
  let norm = 0;
  for (const L of ls) {
    const f = L.period / SIZE;
    sum += amp * (1 - worley(L, x * f, y * f, z * f));
    norm += amp;
    amp *= 0.4;
  }
  return sum / norm;
}

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);
const remap = (v: number, lo: number, hi: number): number => clamp01((v - lo) / (hi - lo));

/** The four channels, `SIZE`³ texels, x fastest. */
export function bakeVolumeNoise(): Uint8Array<ArrayBuffer> {
  const P1 = octaves(4, 4, 1, 'gradient');
  const W1 = octaves(4, 3, 7, 'points');
  const P2 = octaves(8, 3, 23, 'gradient');
  const W2 = octaves(8, 2, 41, 'points');
  const P3 = octaves(4, 3, 59, 'gradient');
  const out = new Uint8Array(new ArrayBuffer(SIZE * SIZE * SIZE * 4));
  let i = 0;
  for (let z = 0; z < SIZE; z++) {
    for (let y = 0; y < SIZE; y++) {
      for (let x = 0; x < SIZE; x++) {
        // fBm of Perlin sits mostly in ±0.35: stretched to fill 0..1
        const p = remap(perlinFbm(P1, x, y, z), -0.42, 0.42);
        const w = remap(worleyFbm(W1, x, y, z), 0.15, 0.85);
        // Perlin carved by Worley: puffs where both agree, valleys where the cells part
        const billow = remap(p, (1 - w) * 0.6 - 0.05, 1.05);
        out[i++] = Math.round(billow * 255);
        out[i++] = Math.round(remap(perlinFbm(P2, x, y, z), -0.42, 0.42) * 255);
        out[i++] = Math.round(remap(worleyFbm(W2, x, y, z), 0.15, 0.9) * 255);
        out[i++] = Math.round(remap(perlinFbm(P3, x, y, z), -0.42, 0.42) * 255);
      }
    }
  }
  return out;
}

export const VOLUME_NOISE_SIZE = SIZE;
