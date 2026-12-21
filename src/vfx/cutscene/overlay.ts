import gsap from 'gsap';
import type { FxScope } from '../VFXManager';

/**
 * DOM layer of a mythic cutscene: anime / fighting-game cut-ins, subtitle captions in the letterbox, kinetic
 * stamps and manga focus lines. Crisp at any resolution, real fonts, no bloom / DOF on them.
 *
 * Everything is built hidden when the cutscene is built and animated by tweens on the cutscene timeline (gsap
 * drives the CSS), so it follows hit-stop, speed ramps, skip and the FX lab's deterministic stepping. The layer
 * sits between the 3D canvas and the HUD, ignores the pointer, and is removed when the scope is disposed.
 */

export const OVERLAY_FONTS = {
  syne: `Syne, "Arial Black", sans-serif`,
  display: `Oswald, "Arial Black", Impact, sans-serif`,
  archivo: `"Archivo Variable", Archivo, "Helvetica Neue", Arial, sans-serif`,
  mono: `"JetBrains Mono", ui-monospace, monospace`,
  cjk: `"Noto Serif JP", "Yu Mincho", "Hiragino Mincho ProN", "MS Mincho", "Noto Sans CJK JP", serif`,
  serif: `Georgia, "Times New Roman", serif`,
} as const;
export type OverlayFont = keyof typeof OVERLAY_FONTS;

/** Height of one letterbox bar as a fraction of the viewport (must match RendererManager's LETTERBOX_BAR). */
export const BAR = 0.128;

type Css = Partial<Record<string, string>>;

export function el(tag: string, css: Css = {}, parent?: HTMLElement): HTMLDivElement {
  const e = document.createElement(tag) as HTMLDivElement;
  Object.assign(e.style, css);
  parent?.appendChild(e);
  return e;
}

/** The cutscene's overlay root (one per scope, created on first use). */
export function overlayRoot(fx: FxScope): HTMLDivElement {
  const key = fx as unknown as { __csOverlay?: HTMLDivElement };
  if (key.__csOverlay) return key.__csOverlay;
  const root = el('div', {
    position: 'fixed',
    inset: '0',
    pointerEvents: 'none',
    overflow: 'hidden',
    zIndex: '1',
    contain: 'strict',
  });
  root.className = 'cs-overlay';
  root.setAttribute('aria-hidden', 'true');
  const stage = document.getElementById('stage');
  if (stage?.parentNode) stage.after(root);
  else document.body.appendChild(root);
  key.__csOverlay = root;
  fx.onDispose(() => {
    root.remove();
    delete key.__csOverlay;
  });
  return root;
}

let measureCtx: CanvasRenderingContext2D | null = null;
/** Largest font size (px) at which every line of `text` fits in `room` px (uppercase unless CJK). */
export function fitFont(text: string, family: string, weight: number, room: number, tracking = 0): number {
  measureCtx ??= document.createElement('canvas').getContext('2d');
  if (!measureCtx) return room / Math.max(1, text.length * 0.7);
  measureCtx.font = `${weight} 100px ${family}`;
  let widest = 1;
  for (const line of text.split('\n')) {
    const w = measureCtx.measureText(/[\u3040-\u30ff\u4e00-\u9fff]/.test(line) ? line : line.toUpperCase()).width + line.length * tracking * 100;
    widest = Math.max(widest, w);
  }
  return (room / widest) * 100;
}

/** Resolve the first CJK fallback and its glyph metrics before a cut-in needs them. */
export function warmOverlayFonts(): void {
  fitFont('一撃 カタカナ ひらがな', OVERLAY_FONTS.cjk, 800, 640);
  fitFont('ARCHIVE', OVERLAY_FONTS.display, 800, 640);
}

/** Draw the static strips on the CPU once. Only their transforms animate. */
function streakTexture(color: string, seed: number, w = 512, h = 128, count = 70): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  let s = seed * 9301 + 49297;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < count; i++) {
    const y = r() * h;
    const len = 40 + r() * 260;
    const x = r() * w;
    const th = 0.5 + r() * 2.2;
    const grad = g.createLinearGradient(x, 0, x + len, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.7, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.globalAlpha = 0.25 + r() * 0.6;
    g.fillRect(x, y, len, th);
    if (x + len > w) g.fillRect(x - w, y, len, th);
  }
  return c;
}

/** A detached strip can be painted along with the other props, before the timeline exists. */
export function prepareStreaks(fx: FxScope, colorB: string, seed: number) {
  const tile = streakTexture(colorB, seed);
  const streaks = document.createElement('canvas');
  streaks.height = tile.height;
  // One extra repeat lets the compositor slide the strip at the original 512 px pitch.
  const fillStrip = () => {
    const width = Math.ceil(1.4 * window.innerWidth) + tile.width;
    // Fit exactly when attaching. Once active a narrower window just clips the existing repeats.
    if (streaks.width === width || (streaks.isConnected && streaks.width > width)) return;
    streaks.width = width;
    streaks.style.width = `${width}px`;
    const ctx = streaks.getContext('2d', { willReadFrequently: true })!;
    for (let x = 0; x < width; x += tile.width) ctx.drawImage(tile, x, 0);
  };
  fillStrip();
  fx.onDispose(() => {
    tile.width = streaks.width = 0;
  });
  return { colorB, seed, preparedStreaks: { tile, streaks, fillStrip } };
}

/** Manga focus lines: thin wedges from the edges towards `cx, cy`, the centre left clear. */
function focusTexture(color: string, seed: number, inner: number, density: number, w = 960, h = 540): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  let s = seed * 7919 + 104729;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const cx = w / 2;
  const cy = h / 2;
  const R = Math.hypot(w, h) * 0.6;
  const n = Math.round(160 * density);
  g.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.04;
    const spread = 0.002 + r() * 0.009;
    const start = R * (inner + r() * 0.22);
    g.globalAlpha = 0.35 + r() * 0.65;
    g.beginPath();
    g.moveTo(cx + Math.cos(a) * start, cy + Math.sin(a) * start * 0.75);
    g.lineTo(cx + Math.cos(a - spread) * R, cy + Math.sin(a - spread) * R);
    g.lineTo(cx + Math.cos(a + spread) * R, cy + Math.sin(a + spread) * R);
    g.closePath();
    g.fill();
  }
  return c;
}

export interface CutInOptions {
  /** URL of the character's portrait (`character.imagePath`). */
  image: string;
  /** Pixel size of that image (from the loaded texture), to frame the crop exactly. */
  imageSize: { w: number; h: number };
  /**
   * The point of the portrait the panel centres on, as fractions of the image (x from the left, y from the top):
   * usually between the eyes. Calibrate it on public/assets/portraits/<id>.* — a wrong focus shows a shoulder.
   * Measured on the old 640×768 files: the band maps it, with `zoom`, `toWindow` and `geom`, through `legacy`.
   */
  focus: readonly [number, number];
  /** Fraction of the image height visible in the band (0.12 = the eyes only, 0.3 = the whole face). Default 0.2. */
  zoom?: number;
  /**
   * Where the old portrait lies in the file shown (`nx = fx·sx + ox`, see cutscene/legacy.ts): focus, zoom and the
   * handle's `toWindow`/`geom` stay in the old frame. Without it they are fractions of the file itself.
   */
  legacy?: { sx: number; ox: number; sy: number; oy: number };
  /** Band centre, fraction of the viewport height from the top (default 0.5). */
  y?: number;
  /** Band height, fraction of the viewport height (default 0.26). */
  height?: number;
  /** Band slant in degrees (default −6). */
  slant?: number;
  /** Side the band slides in from (it leaves on the other side). Default 'right'. */
  from?: 'left' | 'right';
  /** Portrait window width as a fraction of the viewport width (default 0.5). */
  window?: number;
  /** Horizontal position of the window centre, fraction of the viewport width (default 0.5). */
  windowX?: number;
  /** 'color' keeps the art; 'duotone' maps it shadows→colorA, highlights→colorB; 'mono' is black & white, high contrast. */
  look?: 'color' | 'duotone' | 'mono';
  /** Band background / duotone shadows (default: the character's primary). */
  colorA?: string;
  /** Rules, streaks, duotone highlights (default: the character's secondary). */
  colorB?: string;
  /** Big lettering on the band (the move's name, a kanji, a catchphrase). */
  label?: string;
  /** Smaller line under the label (mono). */
  sublabel?: string;
  labelFont?: OverlayFont;
  /** Label side: 'left' or 'right' of the window (default: the side opposite `from`). */
  labelSide?: 'left' | 'right';
  labelColor?: string;
  /** Seconds: slide in, hold (the streaks keep racing), slide out. Defaults 0.16 / 0.7 / 0.16. */
  in?: number;
  hold?: number;
  out?: number;
  /** Streak seed (vary between cut-ins of the same cutscene). */
  seed?: number;
  preparedStreaks?: ReturnType<typeof prepareStreaks>['preparedStreaks'];
}

/** A cut-in band, with its portrait window and art layer (to put glows / marks on the art). */
export type CutInHandle = HTMLDivElement & {
  /** the slanted portrait window (clips the art) */
  readonly window: HTMLDivElement;
  /** the portrait layer inside the window (background image) */
  readonly art: HTMLDivElement;
  /**
   * window geometry in px, band coordinates (the band is 140vw wide, starting 20vw left of the viewport); `imgW`,
   * `imgH` and `focus` are those of the frame the caller measured in (the old one with `legacy`)
   */
  readonly geom: { left: number; width: number; height: number; imgW: number; imgH: number; focus: readonly [number, number] };
  /** px position, in window coordinates, of an image point given as fractions (x from left, y from top) */
  toWindow(fx: number, fy: number): { x: number; y: number };
};

/**
 * Fighting-game super-art cut-in: a slanted band crosses the screen with a tight crop of the character's portrait
 * (the eyes, the grin, the fist), racing speed streaks and a big label. Returns the band element.
 */
export function cutIn(fx: FxScope, tl: gsap.core.Timeline, t: number, o: CutInOptions & { primary: string; secondary: string }): CutInHandle {
  const root = overlayRoot(fx);
  const A = o.colorA ?? o.primary;
  const B = o.colorB ?? o.secondary;
  const hFrac = o.height ?? 0.26;
  const yFrac = o.y ?? 0.5;
  const from = o.from ?? 'right';
  const dir = from === 'right' ? 1 : -1;
  const labelSide = o.labelSide ?? (from === 'right' ? 'left' : 'right');
  const winFrac = o.window ?? (o.label ? 0.38 : 0.5);
  const winX = o.windowX ?? (o.label ? (labelSide === 'left' ? 0.66 : 0.34) : 0.5);
  const look = o.look ?? 'color';
  const lm = o.legacy ?? { sx: 1, ox: 0, sy: 1, oy: 0 };
  // the band works on the file shown; the caller's points and spans are in the old frame
  const zoom = (o.zoom ?? 0.2) * lm.sy;
  const focus: readonly [number, number] = [o.focus[0] * lm.sx + lm.ox, o.focus[1] * lm.sy + lm.oy];
  const slant = o.slant ?? -6;

  const band = el(
    'div',
    {
      position: 'absolute',
      left: '-20vw',
      width: '140vw',
      top: `${(yFrac - hFrac / 2) * 100}vh`,
      height: `${hFrac * 100}vh`,
      transformOrigin: '50% 50%',
      overflow: 'hidden',
      background: `linear-gradient(90deg, #050506 0%, ${A} 22%, ${A} 78%, #050506 100%)`,
      boxShadow: `0 0 0 2px ${B}, 0 0 40px rgba(0,0,0,0.6)`,
      visibility: 'hidden',
      willChange: 'transform',
    },
    root,
  );
  gsap.set(band, { rotation: slant, x: `${dir * 140}vw` });
  // darker core so the art reads, then the racing streaks
  el('div', { position: 'absolute', inset: '0', background: 'linear-gradient(180deg, rgba(0,0,0,0.55), rgba(0,0,0,0.15) 50%, rgba(0,0,0,0.55))' }, band);
  const { tile, streaks, fillStrip } = o.preparedStreaks ?? prepareStreaks(fx, B, o.seed ?? 3).preparedStreaks;
  Object.assign(streaks.style, {
    position: 'absolute', top: '0', left: '0', height: '100%', maxWidth: 'none',
    mixBlendMode: 'screen', opacity: '0.85',
  });
  if (o.preparedStreaks) fillStrip(); // the screen may have rotated since preparation
  band.appendChild(streaks);
  window.addEventListener('resize', fillStrip);
  fx.onDispose(() => window.removeEventListener('resize', fillStrip));

  // the portrait window: a slanted parallelogram in the middle of the band
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const bandPx = hFrac * vh;
  const winPx = winFrac * vw;
  const imgH = bandPx / zoom;
  const imgW = imgH * (o.imageSize.w / Math.max(1, o.imageSize.h));
  const winLeftPx = 0.2 * vw + winX * vw - winPx / 2; // band starts 20vw left of the viewport
  const skew = 6; // % of the window width
  const win = el(
    'div',
    {
      position: 'absolute',
      top: '0',
      bottom: '0',
      left: `${winLeftPx}px`,
      width: `${winPx}px`,
      clipPath: `polygon(${skew}% 0, 100% 0, ${100 - skew}% 100%, 0 100%)`,
      backgroundColor: '#000',
      overflow: 'hidden',
    },
    band,
  );
  const art = el(
    'div',
    {
      position: 'absolute',
      inset: '0',
      backgroundImage: `url(${o.image})`,
      backgroundRepeat: 'no-repeat',
      backgroundSize: `${imgW}px ${imgH}px`,
      backgroundPosition: `${winPx / 2 - focus[0] * imgW}px ${bandPx / 2 - focus[1] * imgH}px`,
      filter: look === 'color' ? 'contrast(1.12) saturate(1.15)' : look === 'mono' ? 'grayscale(1) contrast(1.7) brightness(1.05)' : 'grayscale(1) contrast(1.35)',
      transformOrigin: `50% 50%`,
    },
    win,
  );
  if (look === 'duotone') {
    el('div', { position: 'absolute', inset: '0', background: B, mixBlendMode: 'multiply' }, win);
    el('div', { position: 'absolute', inset: '0', background: A, mixBlendMode: 'lighten' }, win);
  }
  // window rules
  el('div', { position: 'absolute', inset: '0', boxShadow: `inset 0 0 0 2px ${B}`, clipPath: `polygon(${skew}% 0, 100% 0, ${100 - skew}% 100%, 0 100%)` }, win);
  const flashEl = el('div', { position: 'absolute', inset: '0', background: '#FFF8EC', opacity: '0' }, band);
  // top / bottom rules
  el('div', { position: 'absolute', left: '0', right: '0', top: '6%', height: '2px', background: B, opacity: '0.9' }, band);
  el('div', { position: 'absolute', left: '0', right: '0', bottom: '6%', height: '2px', background: B, opacity: '0.9' }, band);

  let label: HTMLDivElement | null = null;
  if (o.label) {
    const side = labelSide;
    const fam = OVERLAY_FONTS[o.labelFont ?? 'syne'];
    // room between the window and the screen edge, minus margins; the label shrinks to fit it
    const room = (side === 'left' ? winX * vw - winPx / 2 : vw - (winX * vw + winPx / 2)) - 0.05 * vw;
    const fontPx = Math.max(14, Math.min(bandPx * 0.42, vw * 0.07, fitFont(o.label, fam, 800, room, o.labelFont === 'cjk' ? 0.04 : -0.02)));
    label = el(
      'div',
      {
        position: 'absolute',
        top: '0',
        bottom: '0',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: side === 'left' ? 'flex-end' : 'flex-start',
        [side === 'left' ? 'right' : 'left']: `${side === 'left' ? 140 * vw / 100 - winLeftPx + 12 : winLeftPx + winPx + 12}px`,
        width: `${Math.max(40, room)}px`,
        color: o.labelColor ?? '#F2EDE4',
        fontFamily: fam,
        fontWeight: '800',
        fontSize: `${fontPx}px`,
        lineHeight: '0.92',
        letterSpacing: o.labelFont === 'cjk' ? '0.04em' : '-0.02em',
        textTransform: o.labelFont === 'cjk' ? 'none' : 'uppercase',
        textShadow: `0 0 18px rgba(0,0,0,0.65), 3px 3px 0 ${A}`,
        whiteSpace: 'pre',
        textAlign: side === 'left' ? 'right' : 'left',
      },
      band,
    );
    label.textContent = o.label;
    if (o.sublabel) {
      const sub = el(
        'div',
        {
          fontFamily: OVERLAY_FONTS.mono,
          fontWeight: '500',
          fontSize: `${Math.max(10, bandPx * 0.075)}px`,
          letterSpacing: '0.22em',
          textTransform: 'uppercase',
          color: B,
          marginTop: `${bandPx * 0.04}px`,
          textShadow: 'none',
        },
        label,
      );
      sub.textContent = o.sublabel;
    }
  }

  const tin = o.in ?? 0.16;
  const hold = o.hold ?? 0.7;
  const tout = o.out ?? 0.16;
  tl.set(band, { visibility: 'visible' }, t);
  tl.fromTo(band, { x: `${dir * 140}vw` }, { x: `${dir * 2}vw`, duration: tin, ease: 'power4.out', immediateRender: false }, t);
  tl.to(band, { x: `${-dir * 2}vw`, duration: hold, ease: 'none' }, t + tin);
  tl.to(band, { x: `${-dir * 140}vw`, duration: tout, ease: 'power3.in' }, t + tin + hold);
  tl.set(band, { visibility: 'hidden' }, t + tin + hold + tout);
  tl.fromTo(flashEl, { opacity: 0.55 }, { opacity: 0, duration: 0.12, ease: 'power2.out', immediateRender: false }, t + tin * 0.85);
  tl.fromTo(art, { scale: 1.22 }, { scale: 1.04, duration: tin + hold, ease: 'power2.out', immediateRender: false }, t);
  tl.fromTo(
    streaks,
    { x: 0 },
    {
      x: -dir * 4200, duration: tin + hold + tout, ease: 'none', immediateRender: false,
      modifiers: { x: gsap.utils.unitize(gsap.utils.wrap(-tile.width, 0), 'px') },
    },
    t,
  );
  if (label) tl.fromTo(label, { x: dir * 120, opacity: 0 }, { x: 0, opacity: 1, duration: tin + 0.12, ease: 'power3.out', immediateRender: false }, t + tin * 0.5);
  // the old frame, in band pixels: where its origin lies and how big it is drawn
  const oldW = imgW * lm.sx;
  const oldH = imgH * lm.sy;
  const bgX = winPx / 2 - focus[0] * imgW + lm.ox * imgW;
  const bgY = bandPx / 2 - focus[1] * imgH + lm.oy * imgH;
  return Object.assign(band, {
    window: win,
    art,
    geom: { left: winLeftPx, width: winPx, height: bandPx, imgW: oldW, imgH: oldH, focus: o.focus },
    toWindow: (x: number, y: number) => ({ x: bgX + x * oldW, y: bgY + y * oldH }),
  });
}

export interface CaptionOptions {
  /** The line (Italian, or the original language when it is iconic). */
  line: string;
  /** Who speaks (small mono, in the character's colour). Omit for narration. */
  speaker?: string;
  /** The original wording (kanji, English…) in small mono under the line. */
  original?: string;
  /** Seconds on screen after the typing ends (default 0.9). */
  hold?: number;
  /** Characters per second of the typewriter (0 = the line appears at once). Default 46. */
  cps?: number;
  /** Where: 'bottom' bar (default) or 'top' bar. */
  bar?: 'bottom' | 'top';
  color?: string;
}

/**
 * A subtitle in the letterbox bar, typed in like a film's captions. Returns its duration (s). The type follows the
 * width and, on a phone held upright (narrow but with tall bars), the bar's height, so it never drops to 9 px there.
 */
export function caption(fx: FxScope, tl: gsap.core.Timeline, t: number, o: CaptionOptions & { primary: string }): number {
  const root = overlayRoot(fx);
  const box = el(
    'div',
    {
      position: 'absolute',
      left: '0',
      right: '0',
      [o.bar === 'top' ? 'top' : 'bottom']: '0',
      height: `${BAR * 100}vh`,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: '0.35em',
      opacity: '0',
      padding: '0 6vw',
      textAlign: 'center',
    },
    root,
  );
  if (o.speaker) {
    const sp = el(
      'div',
      {
        fontFamily: OVERLAY_FONTS.mono,
        fontSize: 'clamp(9px, max(1.05vw, 1.3vh), 13px)',
        letterSpacing: '0.28em',
        textTransform: 'uppercase',
        color: o.color ?? o.primary,
        filter: 'brightness(1.5) saturate(1.1)',
      },
      box,
    );
    sp.textContent = o.speaker;
  }
  const lineEl = el(
    'div',
    {
      fontFamily: OVERLAY_FONTS.archivo,
      fontWeight: '600',
      fontSize: 'clamp(13px, max(2.05vw, 1.95vh), 28px)',
      lineHeight: '1.15',
      color: '#F2EDE4',
      letterSpacing: '0.005em',
      whiteSpace: 'pre-wrap',
    },
    box,
  );
  if (o.original) {
    const og = el(
      'div',
      {
        fontFamily: /[぀-ヿ一-鿿]/.test(o.original) ? OVERLAY_FONTS.cjk : OVERLAY_FONTS.mono,
        fontSize: 'clamp(9px, max(1.1vw, 1.3vh), 14px)',
        letterSpacing: '0.12em',
        color: 'rgba(242,237,228,0.55)',
      },
      box,
    );
    og.textContent = o.original;
  }
  const cps = o.cps ?? 46;
  const typeDur = cps > 0 ? o.line.length / cps : 0;
  const hold = o.hold ?? 0.9;
  const prog = { n: 0 };
  lineEl.textContent = '';
  tl.to(box, { opacity: 1, duration: 0.12, ease: 'power1.out' }, t);
  if (typeDur > 0) {
    tl.fromTo(
      prog,
      { n: 0 },
      {
        n: o.line.length,
        duration: typeDur,
        ease: 'none',
        immediateRender: false,
        onUpdate: () => {
          lineEl.textContent = o.line.slice(0, Math.round(prog.n));
        },
      },
      t,
    );
  } else tl.call(() => (lineEl.textContent = o.line), [], t);
  tl.to(box, { opacity: 0, duration: 0.2, ease: 'power1.in' }, t + typeDur + hold);
  return typeDur + hold + 0.2;
}

export interface StampOptions {
  text: string;
  /** Centre, fractions of the viewport (default 0.5, 0.5). */
  x?: number;
  y?: number;
  /** Font size as a fraction of the viewport height (default 0.16). */
  size?: number;
  rotate?: number;
  color?: string;
  /** Outline only (hollow letters) in `color`. */
  hollow?: boolean;
  font?: OverlayFont;
  /** 'slam' (drops from big, shakes), 'pop' (springs up), 'wipe' (revealed left → right), 'fade'. Default 'slam'. */
  enter?: 'slam' | 'pop' | 'wipe' | 'fade';
  hold?: number;
  out?: number;
  /** CSS mix-blend-mode, e.g. 'difference' for a stamp that inverts what it covers. */
  blend?: string;
  letterSpacing?: string;
}

/** Big kinetic lettering anywhere on screen (SFX words, kanji, «OK.», «ゴゴゴ»). */
export function stamp(fx: FxScope, tl: gsap.core.Timeline, t: number, o: StampOptions & { primary: string }): HTMLDivElement {
  const root = overlayRoot(fx);
  const color = o.color ?? '#F2EDE4';
  const s = el(
    'div',
    {
      position: 'absolute',
      left: `${(o.x ?? 0.5) * 100}vw`,
      top: `${(o.y ?? 0.5) * 100}vh`,
      fontFamily: OVERLAY_FONTS[o.font ?? 'syne'],
      fontWeight: '800',
      fontSize: `${(o.size ?? 0.16) * 100}vh`,
      lineHeight: '1',
      whiteSpace: 'nowrap',
      letterSpacing: o.letterSpacing ?? (o.font === 'cjk' ? '0.02em' : '-0.03em'),
      color: o.hollow ? 'transparent' : color,
      webkitTextStroke: o.hollow ? `${Math.max(1.5, (o.size ?? 0.16) * 12)}px ${color}` : '0',
      textShadow: o.hollow ? 'none' : '0 0 30px rgba(0,0,0,0.5)',
      mixBlendMode: o.blend ?? 'normal',
      opacity: '0',
    },
    root,
  );
  s.textContent = o.text;
  const rot = o.rotate ?? 0;
  gsap.set(s, { xPercent: -50, yPercent: -50, rotation: rot });
  const hold = o.hold ?? 0.6;
  const out = o.out ?? 0.18;
  const enter = o.enter ?? 'slam';
  if (enter === 'slam') {
    tl.fromTo(s, { scale: 2.6, opacity: 0, filter: 'blur(8px)' }, { scale: 1, opacity: 1, filter: 'blur(0px)', duration: 0.14, ease: 'power4.in', immediateRender: false }, t);
    tl.to(s, { x: 6, y: -4, duration: 0.03, repeat: 5, yoyo: true, ease: 'none' }, t + 0.14);
  } else if (enter === 'pop') {
    tl.fromTo(s, { scale: 0.2, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.32, ease: 'back.out(3)', immediateRender: false }, t);
  } else if (enter === 'wipe') {
    tl.fromTo(s, { opacity: 1, clipPath: 'inset(0 100% 0 0)' }, { clipPath: 'inset(0 0% 0 0)', duration: 0.28, ease: 'power3.out', immediateRender: false }, t);
  } else {
    tl.fromTo(s, { opacity: 0 }, { opacity: 1, duration: 0.25, ease: 'power1.out', immediateRender: false }, t);
  }
  tl.to(s, { opacity: 0, duration: out, ease: 'power1.in' }, t + (enter === 'slam' ? 0.14 : 0.2) + hold);
  return s;
}

export interface FocusLinesOptions {
  color?: string;
  /** 0..1 radius of the clear centre (default 0.32). */
  inner?: number;
  /** Line count multiplier (default 1). */
  density?: number;
  opacity?: number;
  in?: number;
  hold?: number;
  out?: number;
  /** 'screen' (default, light lines) / 'multiply' (ink lines on a bright scene) / 'normal'. */
  blend?: string;
  preparedFrames?: HTMLCanvasElement[];
}

/** Reuse the same three seeded frames on every swap. No live DOM or global canvas cache. */
export function prepareFocusLines(fx: FxScope, color: string, inner: number, density = 1) {
  const preparedFrames = [1, 2, 3].map((seed) => focusTexture(color, seed, inner, density));
  fx.onDispose(() => {
    for (const frame of preparedFrames) frame.width = 0;
  });
  return { color, inner, density, preparedFrames };
}

/** Manga focus lines (集中線) closing on the centre of the frame, boiling a few times a second. */
export function focusLines(fx: FxScope, tl: gsap.core.Timeline, t: number, o: FocusLinesOptions = {}): void {
  const root = overlayRoot(fx);
  const frames = o.preparedFrames ?? prepareFocusLines(fx, o.color ?? '#F2EDE4', o.inner ?? 0.32, o.density).preparedFrames;
  for (const frame of frames) {
    Object.assign(frame.style, {
      position: 'absolute', left: '-4%', top: '-4%', width: '108%', height: '108%', maxWidth: 'none',
      mixBlendMode: o.blend ?? 'screen', opacity: '0',
    });
    root.appendChild(frame);
  }
  const tin = o.in ?? 0.08;
  const hold = o.hold ?? 0.6;
  const out = o.out ?? 0.2;
  const op = o.opacity ?? 0.85;
  // boil: one of three frames at a time, 12 swaps a second
  const step = 1 / 12;
  const n = Math.max(1, Math.round((tin + hold) / step));
  for (let i = 0; i < n; i++) {
    const f = frames[i % 3]!;
    const prev = frames[(i + 2) % 3]!;
    tl.set(prev, { opacity: 0 }, t + i * step);
    tl.set(f, { opacity: i === 0 ? op * 0.5 : op, scale: 1 + (i % 2) * 0.015 }, t + i * step);
  }
  const last = frames[(n - 1) % 3]!;
  tl.to(last, { opacity: 0, duration: out, ease: 'power1.in' }, t + n * step);
  for (const f of frames) tl.set(f, { opacity: 0 }, t + n * step + out);
}

export interface WipeOptions {
  color?: string;
  /** Direction of travel. Default 'right'. */
  dir?: 'left' | 'right' | 'up' | 'down';
  /** Seconds to cover the screen (then it uncovers the same way in the same time). Default 0.16. */
  duration?: number;
  /** Seconds fully covered (cut the camera in this window). Default 0.04. */
  hold?: number;
  /** Slant of the leading edge in degrees (default 12). */
  slant?: number;
}

/**
 * Panel wipe transition: a solid slanted panel sweeps across and leaves the other way, hiding a hard cut. The
 * screen is fully covered from `t + duration` to `t + duration + hold`: cut the camera at `t + duration`.
 */
export function wipe(fx: FxScope, tl: gsap.core.Timeline, t: number, o: WipeOptions = {}): number {
  const root = overlayRoot(fx);
  const dir = o.dir ?? 'right';
  const horiz = dir === 'left' || dir === 'right';
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  const p = el(
    'div',
    {
      position: 'absolute',
      left: '-30vw',
      top: '-30vh',
      width: '160vw',
      height: '160vh',
      background: o.color ?? '#0E0F12',
      visibility: 'hidden',
    },
    root,
  );
  gsap.set(p, { rotation: (o.slant ?? 12) * (horiz ? 1 : 0) });
  const d = o.duration ?? 0.16;
  const hold = o.hold ?? 0.04;
  const prop = horiz ? 'x' : 'y';
  const unit = horiz ? 'vw' : 'vh';
  tl.set(p, { visibility: 'visible', [prop]: `${-sign * 170}${unit}` }, t);
  tl.to(p, { [prop]: `0${unit}`, duration: d, ease: 'power3.in' }, t);
  tl.to(p, { [prop]: `${sign * 170}${unit}`, duration: d, ease: 'power3.out' }, t + d + hold);
  tl.set(p, { visibility: 'hidden' }, t + d * 2 + hold);
  return t + d;
}
