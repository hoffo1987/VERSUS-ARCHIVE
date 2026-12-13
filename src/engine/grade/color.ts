/**
 * Colour math of the grade, on the CPU: what the 3D LUTs are baked from and what the displays' inverse is solved
 * with. Plain functions on plain arrays (no three, no DOM): the same code runs in the page and in the bake worker.
 *
 * Spaces: `lin` is linear sRGB; `enc` is sRGB-encoded (what the screen gets); `lab` is OKLab; `lch` is OKLab in
 * polar form (L, C, h in radians).
 */

export type V3 = [number, number, number];
type M3 = readonly number[];

const mul = (m: M3, v: V3): V3 => [m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2], m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2], m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2]];

function inv(m: M3): number[] {
  const [a, b, c, d, e, f, g, h, i] = m as [number, number, number, number, number, number, number, number, number];
  const A = e * i - f * h;
  const B = -(d * i - f * g);
  const C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

/* ── sRGB transfer ─────────────────────────────────────────────────────────── */
export const encode = (x: number): number => (x <= 0.0031308 ? 12.92 * Math.max(0, x) : 1.055 * Math.min(1, x) ** (1 / 2.4) - 0.055);
export const decode = (x: number): number => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

/* ── tone mappings: three's own, row by row (ToneMappingFunctions.js) ──────────── */
const S2R = [0.6274, 0.3293, 0.0433, 0.0691, 0.9195, 0.0113, 0.0164, 0.088, 0.8956];
const R2S = [1.6605, -0.5876, -0.0728, -0.1246, 1.1329, -0.0083, -0.0182, -0.1006, 1.1187];
const INSET = [0.856627153315983, 0.0951212405381588, 0.0482516061458583, 0.137318972929847, 0.761241990602591, 0.101439036467562, 0.11189821299995, 0.0767994186031903, 0.811302368396859];
const OUTSET = [1.1271005818144368, -0.11060664309660323, -0.016493938717834573, -0.1413297634984383, 1.157823702216272, -0.016493938717834257, -0.14132976349843826, -0.11060664309660294, 1.2519364065950405];
const S2R_INV = inv(S2R);
const INSET_INV = inv(INSET);
const OUTSET_INV = inv(OUTSET);
const R2S_INV = inv(R2S);
const MIN_EV = -12.47393;
const MAX_EV = 4.026069;

const sigmoid = (x: number): number => 15.5 * x ** 6 - 40.14 * x ** 5 + 31.96 * x ** 4 - 6.868 * x ** 3 + 0.4298 * x * x + 0.1191 * x - 0.00232;

/** three's `agxToneMapping`: scene-referred linear sRGB → display linear sRGB (0..1). */
export function agx(c: V3, exposure: number): V3 {
  let v = mul(INSET, mul(S2R, [c[0] * exposure, c[1] * exposure, c[2] * exposure]));
  v = v.map((x) => sigmoid(Math.min(1, Math.max(0, (Math.log2(Math.max(x, 1e-10)) - MIN_EV) / (MAX_EV - MIN_EV))))) as V3;
  v = mul(OUTSET, v).map((x) => Math.max(0, x) ** 2.2) as V3;
  return mul(R2S, v).map((x) => Math.min(1, Math.max(0, x))) as V3;
}

/** The inverse of `agx` (for a display colour it can produce; others land on the nearest it can). */
export function agxInverse(d: V3, exposure: number): V3 {
  let v = mul(R2S_INV, d).map((x) => Math.max(0, x) ** (1 / 2.2)) as V3;
  v = mul(OUTSET_INV, v).map((y) => {
    // the sigmoid rises over [0, 1]: bisection
    let lo = 0;
    let hi = 1;
    for (let i = 0; i < 30; i++) {
      const m = (lo + hi) / 2;
      if (sigmoid(m) < y) lo = m;
      else hi = m;
    }
    return 2 ** ((lo + hi) / 2 * (MAX_EV - MIN_EV) + MIN_EV);
  }) as V3;
  return mul(S2R_INV, mul(INSET_INV, v)).map((x) => x / exposure) as V3;
}

const ACES_IN = [0.59719, 0.35458, 0.04823, 0.076, 0.90834, 0.01566, 0.0284, 0.13383, 0.83777];
const ACES_OUT = [1.60475, -0.53108, -0.07367, -0.10208, 1.10813, -0.00605, -0.00327, -0.07276, 1.07602];

/** three's `acesFilmicToneMapping` (the grade before AgX: its tone curve is what the base look keeps). */
export function aces(c: V3, exposure: number): V3 {
  const v = mul(ACES_IN, c.map((x) => (x * exposure) / 0.6) as V3).map((x) => (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081)) as V3;
  return mul(ACES_OUT, v).map((x) => Math.min(1, Math.max(0, x))) as V3;
}

/* ── OKLab ─────────────────────────────────────────────────────────────────── */
const LMS = [0.4122214708, 0.5363325363, 0.0514459929, 0.2119034982, 0.6806995451, 0.1073969566, 0.0883024619, 0.2817188376, 0.6299787005];
const LAB = [0.2104542553, 0.793617785, -0.0040720468, 1.9779984951, -2.428592205, 0.4505937099, 0.0259040371, 0.7827717662, -0.808675766];
const LMS_INV = inv(LMS);
const LAB_INV = inv(LAB);

export const toLab = (c: V3): V3 => mul(LAB, mul(LMS, c).map(Math.cbrt) as V3);
export const fromLab = (l: V3): V3 => mul(LMS_INV, mul(LAB_INV, l).map((x) => x * x * x) as V3);
export const toLch = (l: V3): V3 => [l[0], Math.hypot(l[1], l[2]), Math.atan2(l[2], l[1])];
export const fromLch = (l: V3): V3 => [l[0], l[1] * Math.cos(l[2]), l[1] * Math.sin(l[2])];

/** OKLab hue of a hex colour, in radians. */
export function hueOf(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  return toLch(toLab([decode(((n >> 16) & 255) / 255), decode(((n >> 8) & 255) / 255), decode((n & 255) / 255)]))[2];
}

const inside = (c: V3): boolean => c[0] >= -1e-5 && c[1] >= -1e-5 && c[2] >= -1e-5 && c[0] <= 1 + 1e-5 && c[1] <= 1 + 1e-5 && c[2] <= 1 + 1e-5;

/** The most chroma the screen shows at this lightness and hue. */
export function maxChroma(L: number, h: number): number {
  if (L <= 0 || L >= 1) return 0;
  const ca = Math.cos(h);
  const sa = Math.sin(h);
  let lo = 0;
  let hi = 0.42;
  for (let i = 0; i < 16; i++) {
    const m = (lo + hi) / 2;
    if (inside(fromLab([L, m * ca, m * sa]))) lo = m;
    else hi = m;
  }
  return lo;
}

/** Chroma rolls into the screen's gamut from KNEE of its edge on, never past it: hue and lightness stay. */
const KNEE = 0.82;
export function knee(C: number, Cmax: number): number {
  const s = KNEE * Cmax;
  if (C <= s || Cmax <= 0) return Math.min(C, Cmax);
  const w = Cmax - s;
  return s + w * Math.tanh((C - s) / w);
}
export function kneeInverse(C: number, Cmax: number): number {
  const s = KNEE * Cmax;
  if (C <= s || Cmax <= 0) return C;
  const w = Cmax - s;
  return s + w * Math.atanh(Math.min(0.995, (C - s) / w));
}

/** An LCh colour into the screen's gamut (chroma rolled in), as linear sRGB. */
export function toScreen(lch: V3): V3 {
  const L = Math.min(1, Math.max(0, lch[0]));
  const C = knee(Math.max(0, lch[1]), maxChroma(L, lch[2]));
  return fromLab(fromLch([L, C, lch[2]])).map((x) => Math.min(1, Math.max(0, x))) as V3;
}

/** Signed distance between two hues (radians), in (−π, π]. */
export function hueDelta(a: number, b: number): number {
  let d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) d -= 2 * Math.PI;
  if (d <= -Math.PI) d += 2 * Math.PI;
  return d;
}

/** A float as IEEE half (the bits), for half-float textures. */
export function toHalf(v: number): number {
  const f = new Float32Array([v]);
  const x = new Uint32Array(f.buffer)[0]!;
  const sign = (x >> 16) & 0x8000;
  let e = ((x >> 23) & 0xff) - 127 + 15;
  const m = x & 0x7fffff;
  if (e <= 0) return e < -10 ? sign : sign | ((m | 0x800000) >> (14 - e));
  if (e >= 31) return sign | 0x7c00;
  return sign | (e << 10) | (m >> 13);
}
