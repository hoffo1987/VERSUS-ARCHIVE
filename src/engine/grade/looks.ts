import { type V3, aces, agx, agxInverse, decode, encode, fromLab, fromLch, hueDelta, hueOf, kneeInverse, maxChroma, toLab, toLch, toScreen } from './color';

/**
 * The looks of the vault, baked into 3D LUTs (see `Grade`).
 *
 * Every LUT takes the frame as AgX leaves it (sRGB-encoded) and starts from the **base look**, which gives AgX the
 * old grade's tone curve and its own colour:
 *  - tone: on greys it is the ACES curve the scene was lit for, stop for stop, so no light needs retuning;
 *  - colour: AgX rolls a bright colour towards white along its own hue (ACES bent the vermilion and the gold
 *    towards orange and yellow as they brightened: LEDs, flashes, kintsugi), then chroma comes back in OKLab,
 *    where it cannot move the hue, rolled into the screen's gamut instead of clipped;
 *  - the one hue AgX turns, the cobalt (a few degrees towards cyan), is turned back.
 * A moment's look (`LOOKS`) works on top of it, in OKLab too: tone, chroma by hue band, split toning.
 */

/** The scene into AgX: it only places the frame in AgX's 16.5 stops (the base look reshapes the tone). */
export const AGX_EXPOSURE = 0.7;
/** What the scene was lit for: three's ACES at this exposure. */
const ACES_EXPOSURE = 0.8;
/** Lattice points per side of a look LUT. */
export const LUT_SIZE = 33;
/** Lattice points per side of the displays' inverse. */
export const INVERSE_SIZE = 33;

/* ── the base look ─────────────────────────────────────────────────────────── */
const TONE_N = 1024;
const toneIn = new Float64Array(TONE_N);
const toneOut = new Float64Array(TONE_N);
for (let i = 0; i < TONE_N; i++) {
  const g = 2 ** (-16 + (22 * i) / (TONE_N - 1));
  toneIn[i] = Math.cbrt(agx([g, g, g], AGX_EXPOSURE)[0]);
  toneOut[i] = Math.cbrt(aces([g, g, g], ACES_EXPOSURE)[0]);
}

function lookup(x: number, xs: Float64Array, ys: Float64Array): number {
  if (x <= xs[0]!) return (ys[0]! * x) / Math.max(xs[0]!, 1e-9);
  const n = xs.length - 1;
  if (x >= xs[n]!) return ys[n]! + (x - xs[n]!) * ((1 - ys[n]!) / Math.max(1 - xs[n]!, 1e-6));
  let lo = 0;
  let hi = n;
  while (hi - lo > 1) {
    const m = (lo + hi) >> 1;
    if (xs[m]! <= x) lo = m;
    else hi = m;
  }
  const t = (x - xs[lo]!) / Math.max(xs[hi]! - xs[lo]!, 1e-12);
  return ys[lo]! + t * (ys[hi]! - ys[lo]!);
}
/** OKLab lightness out of AgX → the lightness ACES gave the same grey. */
const tone = (L: number): number => lookup(L, toneIn, toneOut);
const toneInverse = (L: number): number => lookup(L, toneOut, toneIn);

/**
 * Chroma back into AgX's frame (it trades chroma for headroom), in OKLab; more as a colour brightens, where AgX
 * whitens it sooner than ACES did (the gamut's knee still has the last word).
 */
const BASE_CHROMA = 1.36;
const BRIGHT_CHROMA = 0.4;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// the cobalt as AgX shows it, and how far that is from the cobalt itself
const COBALT = '#1D5BFF';
const BLUE_AT = (() => {
  const n = parseInt(COBALT.slice(1), 16);
  const c: V3 = [decode(((n >> 16) & 255) / 255), decode(((n >> 8) & 255) / 255), decode((n & 255) / 255)];
  return toLch(toLab(agx(c, 1 / AGX_EXPOSURE)))[2];
})();
const BLUE_SHIFT = hueDelta(hueOf(COBALT), BLUE_AT);
const BLUE_W = 0.38;
/** the hue turn around the cobalt, for a colour of chroma C (greys never turn) */
const blueTurn = (h: number, C: number): number => BLUE_SHIFT * Math.exp(-((hueDelta(h, BLUE_AT) / BLUE_W) ** 2)) * smooth(0.02, 0.07, C);

/** the chroma gain at lightness L (after the tone) */
const chromaGain = (L: number): number => BASE_CHROMA * (1 + BRIGHT_CHROMA * smooth(0.6, 0.95, L));

/** The base look on a colour as AgX leaves it (OKLab): LCh, before the gamut. */
function baseLook(lab: V3): V3 {
  const [L, C, h] = toLch(lab);
  const L1 = tone(L);
  return [L1, C * chromaGain(L1), h + blueTurn(h, C)];
}

/* ── a moment's look ───────────────────────────────────────────────────────── */
export interface Tint {
  /** the colour whose hue it leans to */
  color: string;
  /** how far, in OKLab a/b */
  amount: number;
}
export interface Band {
  color: string;
  /** half-width of the band, in radians of hue */
  width: number;
  /** its chroma, in place of the look's (1 = as the base look has it) */
  chroma: number;
}
export interface Look {
  /** > 1 deepens what is under mid grey (OKLab lightness, a power about the pivot) */
  shadows?: number;
  /** > 1 lifts what is over it */
  highlights?: number;
  /** the black lifted to this lightness (a print's matte black) */
  fade?: number;
  chroma?: number;
  /** hues that keep (or take) their own chroma */
  bands?: Band[];
  shadowTint?: Tint;
  highlightTint?: Tint;
}

/** OKLab lightness of mid grey through the base look (the pivot of a look's tone). */
const PIVOT = tone(Math.cbrt(agx([0.18, 0.18, 0.18], AGX_EXPOSURE)[0]));

function moment(lch: V3, k: Look): V3 {
  let [L, C, h] = lch;
  const lo = k.shadows ?? 1;
  const hi = k.highlights ?? 1;
  L = Math.min(1, Math.max(0, L));
  L = L < PIVOT ? PIVOT * (L / PIVOT) ** lo : 1 - (1 - PIVOT) * ((1 - L) / (1 - PIVOT)) ** hi;
  if (k.fade) L = k.fade + L * (1 - k.fade);
  let f = k.chroma ?? 1;
  for (const b of k.bands ?? []) f += (b.chroma - f) * Math.exp(-((hueDelta(h, hueOf(b.color)) / b.width) ** 2));
  C *= f;
  let a = C * Math.cos(h);
  let bb = C * Math.sin(h);
  const tint = (t: Tint | undefined, w: number): void => {
    if (!t) return;
    const th = hueOf(t.color);
    a += Math.cos(th) * t.amount * w;
    bb += Math.sin(th) * t.amount * w;
  };
  tint(k.shadowTint, (1 - L) ** 2);
  tint(k.highlightTint, L * L);
  return [L, Math.hypot(a, bb), Math.atan2(bb, a)];
}

/* ── the moments ───────────────────────────────────────────────────────────── */
const VERMILION = '#E83828';
const GOLD = '#E6B84C';
const STEEL = '#5F6F80';
const WARM = '#F2B36B';
const seatBands = (chroma: number, width = 0.42): Band[] => [
  { color: VERMILION, width, chroma },
  { color: COBALT, width, chroma },
];

export type Moment = 'draft' | 'title' | 'showdown' | 'sudden' | 'mythic' | 'victory0' | 'victory1';

/**
 * The vault through the match. The draft is the base look itself (the displays show their colours exactly);
 * the others lean on it.
 */
export const LOOKS: Record<Moment, Look | null> = {
  draft: null,
  // the title: a solemn print, matte blacks, steel in the shadows and lamp-light in the highlights, colour held back
  title: { chroma: 0.86, fade: 0.025, shadows: 0.96, highlights: 0.97, shadowTint: { color: STEEL, amount: 0.012 }, highlightTint: { color: WARM, amount: 0.012 } },
  // the showdown: harder light, denser shadows, the two seats' colours to the front
  showdown: { shadows: 1.14, highlights: 1.07, chroma: 1.02, bands: seatBands(1.16), shadowTint: { color: STEEL, amount: 0.006 }, highlightTint: { color: WARM, amount: 0.01 } },
  // sudden death: the colour drains from the vault, only the two seats and the brass keep theirs
  sudden: { shadows: 1.2, highlights: 1.08, chroma: 0.3, bands: [...seatBands(1.08, 0.36), { color: GOLD, width: 0.26, chroma: 0.95 }], shadowTint: { color: STEEL, amount: 0.004 } },
  // a mythic drop: inky blacks, highlights that lean to the kintsugi gold; every cinematic keeps its own palette
  mythic: { shadows: 1.18, highlights: 1.05, chroma: 1.04, highlightTint: { color: GOLD, amount: 0.018 } },
  // victory: warm, open, the winner's colour in the shadows
  victory0: { shadows: 0.97, highlights: 1.06, chroma: 1.08, shadowTint: { color: VERMILION, amount: 0.014 }, highlightTint: { color: WARM, amount: 0.02 } },
  victory1: { shadows: 0.97, highlights: 1.06, chroma: 1.08, shadowTint: { color: COBALT, amount: 0.014 }, highlightTint: { color: WARM, amount: 0.02 } },
};

/* ── the bakes ─────────────────────────────────────────────────────────────── */

/** A look as a LUT: RGBA8, red fastest, for the frame as AgX leaves it (sRGB-encoded). */
export function bake(look: Look | null, n = LUT_SIZE): Uint8Array {
  const out = new Uint8Array(n * n * n * 4);
  let o = 0;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        let lch = baseLook(toLab([decode(r / (n - 1)), decode(g / (n - 1)), decode(b / (n - 1))]));
        if (look) lch = moment(lch, look);
        const c = toScreen(lch);
        out[o++] = Math.round(encode(c[0]) * 255);
        out[o++] = Math.round(encode(c[1]) * 255);
        out[o++] = Math.round(encode(c[2]) * 255);
        out[o++] = 255;
      }
  return out;
}

/** The identity LUT (before the bakes are in). */
export function identity(n = LUT_SIZE): Uint8Array {
  const out = new Uint8Array(n * n * n * 4);
  let o = 0;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        out[o++] = Math.round((r / (n - 1)) * 255);
        out[o++] = Math.round((g / (n - 1)) * 255);
        out[o++] = Math.round((b / (n - 1)) * 255);
        out[o++] = 255;
      }
  return out;
}

/**
 * The displays' inverse: for the colour a display has to show (sRGB-encoded, as the lattice), the scene-referred
 * colour that AgX and the base look turn into it; stored as log2 (AgX encodes in stops, so it interpolates
 * there). RGBA float, red fastest. `crude` is the stand-in until the bake is in.
 */
export function bakeInverse(n = INVERSE_SIZE, crude = false): Float32Array {
  const out = new Float32Array(n * n * n * 4);
  let o = 0;
  for (let b = 0; b < n; b++)
    for (let g = 0; g < n; g++)
      for (let r = 0; r < n; r++) {
        // the top of the range is out of AgX's reach: aim just under it
        const t: V3 = [decode(Math.min(r / (n - 1), 0.985)), decode(Math.min(g / (n - 1), 0.985)), decode(Math.min(b / (n - 1), 0.985))];
        let s: V3;
        if (crude) s = t;
        else {
          const [L1, C1, h1] = toLch(toLab(t));
          const L = toneInverse(L1);
          const Cb = kneeInverse(C1, maxChroma(L1, h1)) / chromaGain(L1);
          let h = h1;
          for (let i = 0; i < 6; i++) h = h1 - blueTurn(h, Cb);
          s = agxInverse(fromLab(fromLch([L, Cb, h])).map((x) => Math.min(1, Math.max(0, x))) as V3, AGX_EXPOSURE);
        }
        out[o++] = Math.log2(Math.max(s[0], 2 ** -14));
        out[o++] = Math.log2(Math.max(s[1], 2 ** -14));
        out[o++] = Math.log2(Math.max(s[2], 2 ** -14));
        out[o++] = 1;
      }
  return out;
}
