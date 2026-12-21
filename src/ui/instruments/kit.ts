import * as THREE from 'three/webgpu';
import { Fn, clamp, dot, float, length, max, mix, normalView, positionViewDirection, pow, sRGBTransferOETF, screenUV, smoothstep, sqrt, texture, uv, vec2, vec3 } from 'three/tsl';
import { crisp } from '../../engine/detail';
import { displayScene } from '../../engine/grade/Grade';

/**
 * Parts shared by the vault's instruments (the HUD built as physical objects of the scene). How they are made:
 * `machining.ts` (shapes), `finishes.ts` (materials), `engine/studio.ts` (what their metals mirror).
 *
 * The rule of the house: **the scene makes the surfaces, the page makes the print.** A key cap, a plate, a counter
 * are lit 3D objects; what is written on them is real DOM (type, icons, portraits), laid on the surface by the
 * exact projection of the camera (`Pin`). The browser rasterises it at the screen's own resolution, so it is as
 * sharp as any page, it is selectable by CSS states, and it is the control itself: focus and hit areas follow.
 * Only the backboard, which slabs and effects must be able to cover, is a texture; `displayMaterial` undoes the
 * renderer's grade for it, so a colour drawn on it arrives on screen as that colour.
 */

export const INK = '#17181C';
export const PAPER = '#F6F1E7';
export const IVORY = '#EFE7D8';
export const BRASS = '#CDAA68';
export const GOLD = '#E6B84C';
export const DARK = '#24272D';
export const COAL = '#121418';
/** The players' colours as solid surfaces, and as light. */
export const SEAT = ['#E83828', '#1D5BFF'] as const;
export const SEAT_LIGHT = ['#FF3B2E', '#3D8BFF'] as const;

/* ── a display in the scene ─────────────────────────────────────────────── */

/* the post chain's resting contrast and vignette (`RendererManager`) */
const CONTRAST = 1.07;
const VIGNETTE = 0.82;

/**
 * The scene-referred colour that the post chain (contrast, vignette, AgX and the base look; see
 * `RendererManager.grade`) turns back into `c` (linear, 0..1). Without it a display in the scene comes out grey
 * and darker towards the edges. The tone mapping and the look are undone by the grade's own inverse LUT; a
 * moment's look (showdown, victory…) then tints the displays with the rest of the frame.
 */
export const displayColor = Fn(([c]: [THREE.Node<'vec3'>]) => {
  const s = displayScene(sRGBTransferOETF(clamp(c, 0.0, 1.0)) as THREE.Node<'vec3'>);
  const d = length(screenUV.sub(0.5).mul(vec2(1, 0.82)));
  const vig = mix(float(1), smoothstep(0.82, 0.18, d), VIGNETTE);
  // the vignette is undone by half: made up in full, the ends of a long display would cross the bloom's threshold
  return pow(s.div(max(sqrt(vig), 0.7)).div(0.18), vec3(1 / CONTRAST)).mul(0.18);
});

/**
 * A lit display showing `show` in its true colours, with the faint sheen of its glass at grazing angles. `light`,
 * scene-referred, is added past the colour correction: it can be brighter than the display's white, and bloom.
 */
export function displayMaterial(show: THREE.Node<'vec3'>, light?: THREE.Node<'vec3'>): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ fog: false });
  const graze = pow(float(1).sub(clamp(dot(normalView, positionViewDirection), 0, 1)), 4);
  const lit = displayColor(show.mul(0.72)).add(vec3(0.5, 0.45, 0.38).mul(graze.mul(0.12)));
  m.colorNode = light ? lit.add(light) : lit;
  m.name = 'instrument-display';
  return m;
}

/** A canvas that is a display: draw on `ctx`, then `commit()`. */
export class Screen {
  readonly canvas = document.createElement('canvas');
  readonly ctx: CanvasRenderingContext2D;
  readonly map: THREE.CanvasTexture;

  constructor(readonly w: number, readonly h: number, fill = '#08090B') {
    this.canvas.width = w;
    this.canvas.height = h;
    // The scoreboard is printed on a change and read back as a texture. Keep
    // the canvas CPU-backed so new 2D effects cannot stall the game's GPU queue.
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true })!;
    this.ctx.fillStyle = fill;
    this.ctx.fillRect(0, 0, w, h);
    this.map = new THREE.CanvasTexture(this.canvas);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.map.anisotropy = 16;
    this.map.generateMipmaps = true;
  }

  sample(): THREE.Node<'vec3'> {
    return crisp(texture(this.map, uv())).rgb;
  }

  commit(): void {
    this.map.needsUpdate = true;
  }
}

/* ── type on a canvas ──────────────────────────────────────────────────── */

/** Archivo's wide cut, the HUD's display face (the axis is reached through the font shorthand's keyword). */
export function face(g: CanvasRenderingContext2D, weight: number, size: number, width: 'normal' | 'semi-expanded' | 'expanded' = 'expanded', tracking = 0): void {
  g.font = `${weight} ${width === 'normal' ? '' : `${width} `}${size}px 'Archivo Variable', system-ui, sans-serif`;
  g.letterSpacing = `${(tracking * size).toFixed(2)}px`;
}

let faces: Promise<void> | null = null;
/** The widths and weights the canvases draw with, loaded (a canvas never waits for a webfont). */
export function ensureFaces(): Promise<void> {
  faces ??= Promise.all(
    ["850 expanded 64px 'Archivo Variable'", "700 semi-expanded 64px 'Archivo Variable'", "650 64px 'Archivo Variable'"].map((f) =>
      document.fonts.load(f, 'AÉŌĀŁŞŽ 0123').catch(() => []),
    ),
  ).then(() => undefined);
  return faces;
}

/** Largest size ≤ `max` at which `text` fits `width` (never below `min`). Leaves the font set. */
export function fitFace(g: CanvasRenderingContext2D, text: string, weight: number, max_: number, min_: number, width: number, cut: 'normal' | 'semi-expanded' | 'expanded' = 'expanded', tracking = 0): number {
  let size = max_;
  face(g, weight, size, cut, tracking);
  const w = g.measureText(text).width;
  if (w > width) {
    size = Math.max(min_, Math.floor((size * width) / w));
    face(g, weight, size, cut, tracking);
  }
  return size;
}

/* ── the page's print on the scene's surfaces ──────────────────────────── */

const VP = new THREE.Matrix4();
const MVP = new THREE.Matrix4();
let viewW = 1;
let viewH = 1;

/** Take the camera of this frame (after the rig has moved it) for the pins that follow. */
export function setView(camera: THREE.PerspectiveCamera): void {
  // Only the camera is needed for VP. The cabinet under it updates its own hierarchy after posing.
  camera.updateWorldMatrix(true, false);
  VP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
  viewW = window.innerWidth || 1;
  viewH = window.innerHeight || 1;
}

/**
 * Pins an element to a rectangle of an object: the element's own box (`dw × dh` CSS pixels, its artboard) is
 * mapped onto the `w × h` rectangle centred on the object's origin by the camera's full projection, written as a
 * `matrix3d`. Perspective, tilt and travel are exact, and so are the hit areas.
 */
export class Pin {
  private last = '';

  constructor(
    readonly el: HTMLElement,
    private readonly obj: THREE.Object3D,
    private readonly w: number,
    private readonly h: number,
    private dw: number,
    private dh: number,
    /** the rectangle lies in the object's XY plane, or flat in XZ (its top edge towards −z) */
    private readonly plane: 'xy' | 'xz',
    /** height of the surface above the object's origin, along the plane's normal */
    private readonly off = 0,
  ) {}

  /** A new artboard size (an element whose box is laid out by the page). */
  size(dw: number, dh: number): void {
    this.dw = dw;
    this.dh = dh;
  }

  /** The parent is current. Refresh the surface itself, leaving its meshes to the renderer.
   * `ox`, `oy`: window position of the box the element is positioned in. */
  place(ox: number, oy: number): void {
    this.obj.updateWorldMatrix(false, false);
    MVP.multiplyMatrices(VP, this.obj.matrixWorld);
    const m = MVP.elements;
    const { w, h, dw, dh, off } = this;
    // clip-space rows as functions of the element's pixels: k(x, y) = a·x + b·y + c
    const row = (i: number): [number, number, number] => {
      const X = m[i]!;
      const Y = m[4 + i]!;
      const Z = m[8 + i]!;
      const T = m[12 + i]!;
      return this.plane === 'xy'
        ? [(X * w) / dw, (-Y * h) / dh, (-X * w) / 2 + (Y * h) / 2 + Z * off + T]
        : [(X * w) / dw, (Z * h) / dh, (-X * w) / 2 - (Z * h) / 2 + Y * off + T];
    };
    const cx = row(0);
    const cy = row(1);
    const cw = row(3);
    // behind the lens at any corner: not shown
    const wMin = Math.min(cw[2], cw[0] * dw + cw[2], cw[1] * dh + cw[2], cw[0] * dw + cw[1] * dh + cw[2]);
    const st = this.el.style;
    if (wMin <= 0.02) {
      if (this.last !== 'off') {
        this.last = 'off';
        st.setProperty('visibility', 'hidden', 'important');
      }
      return;
    }
    const hw = viewW / 2;
    const hh = viewH / 2;
    const n = cw[2];
    const sx = (i: 0 | 1 | 2): number => (hw * cx[i] + (hw - ox) * cw[i]) / n;
    const sy = (i: 0 | 1 | 2): number => (-hh * cy[i] + (hh - oy) * cw[i]) / n;
    const f = (v: number): string => (Math.abs(v) < 1e-9 ? '0' : v.toPrecision(8));
    const t = `matrix3d(${f(sx(0))},${f(sy(0))},0,${f(cw[0] / n)},${f(sx(1))},${f(sy(1))},0,${f(cw[1] / n)},0,0,1,0,${f(sx(2))},${f(sy(2))},0,1)`;
    if (t === this.last) return;
    if (this.last === 'off') st.removeProperty('visibility');
    this.last = t;
    // `important`: the page's own presence animations also write `transform`
    st.setProperty('transform', t, 'important');
  }

  /** Give the element back to the stylesheet. */
  release(): void {
    if (!this.last) return;
    this.last = '';
    this.el.style.removeProperty('transform');
    this.el.style.removeProperty('visibility');
  }
}

/**
 * A spring (position and speed): `freq` in Hz, `damp` 1 = lands without overshoot, less = settles. Stepped finely,
 * so it is the same at any frame rate.
 */
export class Spring {
  v = 0;

  constructor(public x = 0, private readonly freq = 3, private readonly damp = 1) {}

  step(to: number, dt: number): number {
    if (this.x === to && this.v === 0) return to;
    const w = this.freq * Math.PI * 2;
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v += (w * w * (to - this.x) - 2 * this.damp * w * this.v) * h;
      this.x += this.v * h;
    }
    if (Math.abs(this.x - to) < 1e-4 && Math.abs(this.v) < 1e-3) {
      this.x = to;
      this.v = 0;
    }
    return this.x;
  }

  set(x: number): void {
    this.x = x;
    this.v = 0;
  }
}

/** Frame-rate independent approach of `current` to `target`. */
export function approach(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

const tmpA = new THREE.Color();

/** `a` mixed with `b` by `k`, as a hex string (canvas fills). */
export function blend(a: string, b: string, k: number): string {
  return `#${tmpA.set(a).lerp(new THREE.Color(b), k).getHexString()}`;
}
