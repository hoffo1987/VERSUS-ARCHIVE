import * as THREE from 'three/webgpu';
import { Fn, clamp, dot, float, length, max, mix, normalLocal, normalView, positionViewDirection, pow, sRGBTransferOETF, screenUV, smoothstep, sqrt, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { crisp } from '../../engine/detail';
import { displayScene } from '../../engine/grade/Grade';
import { renews } from '../../engine/Temporal';

/**
 * Parts shared by the vault's instruments (the HUD built as physical objects of the scene).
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

/* ── geometry ──────────────────────────────────────────────────────────── */

type Cut = number | [number, number, number, number];

/** A w × h outline with its corners cut by `cut` (per corner: tl, tr, br, bl), centred on the origin. */
export function cutShape(w: number, h: number, cut: Cut): THREE.Shape {
  const [tl, tr, br, bl] = typeof cut === 'number' ? [cut, cut, cut, cut] : cut;
  const x = w / 2;
  const y = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + bl, -y);
  s.lineTo(x - br, -y);
  if (br) s.lineTo(x, -y + br);
  s.lineTo(x, y - tr);
  if (tr) s.lineTo(x - tr, y);
  s.lineTo(-x + tl, y);
  if (tl) s.lineTo(-x, y - tl);
  s.lineTo(-x, -y + bl);
  if (bl) s.lineTo(-x + bl, -y);
  return s;
}

/** A w × h outline with rounded corners, centred on the origin. */
export function roundShape(w: number, h: number, r: number): THREE.Shape {
  const x = w / 2;
  const y = h / 2;
  const s = new THREE.Shape();
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.absarc(x - r, -y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x, y - r);
  s.absarc(x - r, y - r, r, 0, Math.PI / 2, false);
  s.lineTo(-x + r, y);
  s.absarc(-x + r, y - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(-x, -y + r);
  s.absarc(-x + r, -y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}

function extrude(shape: THREE.Shape, depth: number, b: number, segs = 3): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth: depth - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: segs, curveSegments: 8 });
  g.translate(0, 0, -depth + b);
  return g;
}

/**
 * A plate standing in the XY plane, `depth` thick, bevelled on both faces; its front face is at z = 0 and the
 * body goes back to z = −depth.
 */
export function plate(w: number, h: number, depth: number, cut: Cut, bevel = 0.012): THREE.BufferGeometry {
  const b = Math.min(bevel, depth / 2 - 0.0005);
  const k = (c: number): number => Math.max(0, c - b * 0.59);
  return extrude(cutShape(w - 2 * b, h - 2 * b, typeof cut === 'number' ? k(cut) : (cut.map(k) as [number, number, number, number])), depth, b, 2);
}

/** The same with rounded corners. */
export function roundPlate(w: number, h: number, depth: number, r: number, bevel = 0.012): THREE.BufferGeometry {
  const b = Math.min(bevel, depth / 2 - 0.0005);
  return extrude(roundShape(w - 2 * b, h - 2 * b, Math.max(0.001, r - b)), depth, b);
}

/** Lay a standing plate flat: its face looks up (+y), its «up» points to −z. */
export function lieDown(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.rotateX(-Math.PI / 2);
  return g;
}

/** A frame (outer outline with a rectangular opening), `depth` thick, front face at z = `depth`. */
export function frame(w: number, h: number, band: number, depth: number, cut = 0): THREE.BufferGeometry {
  const s = cutShape(w, h, cut);
  const hole = new THREE.Path();
  const x = w / 2 - band;
  const y = h / 2 - band;
  hole.moveTo(-x, -y);
  hole.lineTo(-x, y);
  hole.lineTo(x, y);
  hole.lineTo(x, -y);
  hole.lineTo(-x, -y);
  s.holes.push(hole);
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
}

/* ── materials ─────────────────────────────────────────────────────────── */

const tmpA = new THREE.Color();

/** A change of an enamel's light that shows, in one frame. */
const CHANGES = 0.004;
const apart = (a: THREE.Color, b: THREE.Color): number => Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b));

/**
 * An enamelled surface to print on: matte (a highlight on it would wash the print out), shaded by the room, and
 * carrying most of its light itself on the side that is read, so the print keeps its contrast wherever the lamps
 * point. `paint()` gives it a new colour; `step()` eases towards it.
 */
export class Enamel {
  readonly material: THREE.MeshStandardNodeMaterial;
  private readonly color: THREE.UniformNode<'color', THREE.Color>;
  private readonly glow: THREE.UniformNode<'float', number>;
  /** light passing over the surface (a wave along the deck): added on top, it can bloom */
  private readonly flareU = uniform(new THREE.Color(0, 0, 0));
  private readonly want = new THREE.Color();
  private wantGlow: number;
  /** 1 while its light changes: the temporal antialiasing keeps nothing of how it was */
  private readonly renewed = uniform(0);
  private readonly was = { color: new THREE.Color(), glow: 0, flare: new THREE.Color() };

  constructor(color: string, glow: number, axis: 'y' | 'z') {
    this.want.set(color);
    this.wantGlow = glow;
    this.color = uniform(new THREE.Color(color));
    this.glow = uniform(glow);
    const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 1 });
    const face = smoothstep(float(0.35), float(0.98), axis === 'y' ? normalLocal.y : normalLocal.z);
    // the read side takes little of the lamps, the bevels and the sides take them in full: the form stays legible
    m.colorNode = this.color.mul(mix(float(1), float(0.3), face));
    m.emissiveNode = this.color.mul(this.glow).mul(face.mul(0.86).add(0.14)).add(this.flareU.mul(face.mul(0.75).add(0.25)));
    m.name = 'instrument-enamel';
    renews(m, this.renewed);
    this.material = m;
  }

  paint(color: string, glow: number): void {
    this.want.set(color);
    this.wantGlow = glow;
  }

  /** Light passing over it: `color` × `k` (0 = none). */
  flare(color: THREE.Color, k: number): void {
    this.flareU.value.copy(color).multiplyScalar(k);
  }

  step(dt: number, rate = 14): void {
    const k = 1 - Math.exp(-rate * dt);
    this.color.value.lerp(this.want, k);
    this.glow.value += (this.wantGlow - this.glow.value) * k;
    const { was } = this;
    const change = apart(was.color, this.color.value) + Math.abs(was.glow - this.glow.value) + apart(was.flare, this.flareU.value);
    this.renewed.value = Math.min(1, change / CHANGES);
    was.color.copy(this.color.value);
    was.glow = this.glow.value;
    was.flare.copy(this.flareU.value);
  }
}

/** Plain machined metals for parts that travel with the camera (the world-anchored table maps would swim). */
export function metal(color: string, roughness: number, clearcoat = 0): THREE.MeshPhysicalNodeMaterial {
  return new THREE.MeshPhysicalNodeMaterial({ color: new THREE.Color(color), metalness: 1, roughness, clearcoat, clearcoatRoughness: 0.2 });
}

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
    this.ctx = this.canvas.getContext('2d')!;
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
  camera.updateMatrixWorld();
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

  /** `ox`, `oy`: window position of the box the element is positioned in. */
  place(ox: number, oy: number): void {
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

/** Frame-rate independent approach of `current` to `target`. */
export function approach(current: number, target: number, rate: number, dt: number): number {
  return target + (current - target) * Math.exp(-rate * dt);
}

/** `a` mixed with `b` by `k`, as a hex string (canvas fills). */
export function blend(a: string, b: string, k: number): string {
  return `#${tmpA.set(a).lerp(new THREE.Color(b), k).getHexString()}`;
}
