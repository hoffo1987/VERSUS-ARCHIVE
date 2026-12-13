import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  clamp,
  cross,
  dot,
  float,
  int,
  max,
  mix,
  normalWorld,
  normalize,
  positionWorld,
  property,
  reflectVector,
  renderGroup,
  roughness,
  smoothstep,
  texture,
  uniform,
  uniformArray,
  vec2,
  vec3,
} from 'three/tsl';
import { SLAB } from './layout';
import { liveSlabs, type Slab } from './SlabFactory';
import { WINDOW } from './slabParts';

/**
 * Bounced light: what glows or is brightly lit on the table gives its colour to what stands around it. A slab held
 * over the pedestal throws its portrait's colours on the turned steel, two duelling slabs tint the deck under them
 * and each other, the seats of the backboard and of the duel's counters wash what lies in front of them, the cream
 * decks send their warmth up to whatever hovers over them.
 *
 * Every one of those is a rectangle the scene knows (where it is, how it turns, what it shows), so the light is
 * worked out at every pixel by a formula, with no rays and no noise: nothing for TRAA to settle, nothing that trails
 * behind a slab in flight, and a light that stays when what gives it leaves the frame (three's `SSGINode` only
 * knows what is on screen). Each rectangle gives
 *  - a diffuse light, by how much of the point's sky it fills, in the colour of the part of it that is nearest;
 *  - a reflection on glossy solids: the mirrored ray meets the rectangle's plane, and the rectangle is seen there
 *    blurred by the roughness and the distance.
 * A slab leans back towards the camera, so its portrait lights what is in front of it and never the table under it:
 * there goes what its acrylic lets out from the edges and from behind, in the slab's own colour. A slab in flight
 * carries a pool of colour over the deck, which fills its shadow and closes up under it as it lands.
 * It casts no shadows: it is a fill, and the lamps' shadows stay under it.
 *
 * It enters every lit material as one light of the scene (`BounceLight`), through the indirect terms: albedo, metal,
 * roughness and the ULTRA occlusion apply by themselves. Always in the scene: see «Numero di luci costante».
 */

/** Slabs that can give light at once: the highest over the table, up to a whole team, then the fixed panels. */
const SLABS = 7;
const PANELS = 6;
const EMITTERS = SLABS + PANELS;

/** A portrait as the bounced light sees it: a few texels, plus a border so that filtering stays inside its tile. */
const GRID = { w: 14, h: 18 };
const TILE = { w: GRID.w + 2, h: GRID.h + 2 };
/** The last tile is white: panels of one colour. */
const PLAIN = SLABS;

/** A slab starts to give light this high over its slot, and gives all of it from the second height. */
const LIFT = { from: 0.12, to: 0.75 };
/** The light of an emitter fades to nothing at this distance from its centre (the wide panels go further). */
const REACH = 4;
/** Radiance of a portrait on the glass (its emissive share, plus what it takes from the lamps). */
const PORTRAIT_LIGHT = 1;
/** Radiance of the acrylic seen from behind, in the slab's colour. */
const ACRYLIC_LIGHT = 6.5;

type Float = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

/** A flat thing that gives light: the rectangle `w` × `h` on the xy plane of `plane`, facing its +z. */
export interface BouncePanel {
  plane: THREE.Object3D;
  w: number;
  h: number;
  color: THREE.Color;
  /** Radiance now (0: dark). */
  level: () => number;
}

interface SlabSeat {
  slab: Slab | null;
  texture: THREE.Texture | null;
  level: number;
}

/** The numbers the shader reads, one entry per emitter. */
const centre = Array.from({ length: EMITTERS }, () => new THREE.Vector4());
const across = Array.from({ length: EMITTERS }, () => new THREE.Vector4(1, 0, 0, 1));
const upward = Array.from({ length: EMITTERS }, () => new THREE.Vector4(0, 1, 0, 1));
const tint = Array.from({ length: EMITTERS }, () => new THREE.Vector4());
const mean = Array.from({ length: EMITTERS }, () => new THREE.Vector4(1, 1, 1, 0));
/** light given from behind, and how far behind the face it starts (w; 0: none): what is in between is the thing itself */
const back = Array.from({ length: EMITTERS }, () => new THREE.Vector4());

export class BounceLight extends THREE.Light {
  /** Gain of the diffuse light and of the reflections (1 = what the rectangles would really give). */
  readonly diffuse = uniform(2).setGroup(renderGroup);
  readonly gloss = uniform(1).setGroup(renderGroup);

  private readonly seats: SlabSeat[] = Array.from({ length: SLABS }, () => ({ slab: null, texture: null, level: 0 }));
  private readonly panels: BouncePanel[] = [];
  private readonly levels = new Float32Array(PANELS);
  private readonly texels = new Uint16Array(TILE.w * TILE.h * (SLABS + 1) * 4);
  private readonly means: PortraitGrid['mean'][] = Array.from({ length: SLABS }, () => [1, 1, 1]);
  readonly atlas: THREE.DataTexture;

  constructor() {
    super('#FFFFFF', 1);
    this.name = 'bounce-light';
    this.texels.fill(THREE.DataUtils.toHalfFloat(1));
    this.atlas = new THREE.DataTexture(this.texels, TILE.w, TILE.h * (SLABS + 1), THREE.RGBAFormat, THREE.HalfFloatType);
    this.atlas.minFilter = this.atlas.magFilter = THREE.LinearFilter;
    this.atlas.generateMipmaps = false;
    this.atlas.needsUpdate = true;
  }

  /** A fixed panel (at most `PANELS`). */
  register(panel: BouncePanel): void {
    if (this.panels.length === PANELS) throw new Error('[Bounce] too many panels');
    this.panels.push(panel);
  }

  /** Once a frame, before the render. */
  update(dt: number): void {
    this.seatSlabs();
    const ease = 1 - Math.exp(-14 * dt);
    // the emitters that are on come first in the arrays: the shader walks only those
    let i = 0;
    this.seats.forEach((seat, tile) => {
      const slab = seat.slab;
      if (!slab) return;
      seat.level += (lift(slab) - seat.level) * ease;
      if (seat.level < 0.004) return;
      slab.body.updateWorldMatrix(true, false);
      if (!place(i, slab.body.matrixWorld, WINDOW.w, WINDOW.h, WINDOW.y, SLAB.D / 2, REACH)) return;
      if (slab.portraitNode.value !== seat.texture) {
        seat.texture = slab.portraitNode.value;
        this.paint(tile, portraitGrid(slab));
      }
      const shown = 1 - slab.dim.value * 0.75;
      const level = PORTRAIT_LIGHT * Math.min(slab.portraitGlow.value, 2.5) * shown * seat.level;
      // a pulse of the frame (arrival, win) comes out in the slab's own colour, on both sides
      const pulse = Math.max(0, slab.boost.value - 1) * 0.12 * seat.level;
      ownColor(slab);
      tint[i]!.set(level + _color.r * pulse, level + _color.g * pulse, level + _color.b * pulse, tile);
      mean[i]!.set(...this.means[tile]!, 0);
      const behind = ACRYLIC_LIGHT * shown * seat.level + pulse;
      back[i]!.set(_color.r * behind, _color.g * behind, _color.b * behind, (SLAB.D + 0.03) * slab.body.matrixWorld.getMaxScaleOnAxis());
      i++;
    });
    this.panels.forEach((panel, k) => {
      const want = shownOnStage(panel.plane) ? panel.level() : 0;
      this.levels[k]! += (want - this.levels[k]!) * (1 - Math.exp(-7 * dt));
      const level = this.levels[k]!;
      if (level < 0.002) return;
      panel.plane.updateWorldMatrix(true, false);
      if (!place(i, panel.plane.matrixWorld, panel.w, panel.h, 0, 0, REACH + Math.hypot(panel.w, panel.h) * 0.3)) return;
      tint[i]!.set(panel.color.r * level, panel.color.g * level, panel.color.b * level, PLAIN);
      mean[i]!.set(1, 1, 1, 0);
      back[i]!.setScalar(0);
      i++;
    });
    uLit.value = i;
  }

  /** Gives the free seats to the slabs that have left the table; a slab keeps its seat until it lies down. */
  private seatSlabs(): void {
    const taken = new Set<Slab>();
    for (const seat of this.seats) {
      if (!seat.slab) continue;
      if (seat.slab.group.parent && (seat.level > 0.004 || lift(seat.slab) > 0)) taken.add(seat.slab);
      else {
        seat.slab = null;
        seat.level = 0;
      }
    }
    const free = this.seats.filter((s) => !s.slab);
    if (!free.length) return;
    const up = [...liveSlabs()].filter((s) => !taken.has(s) && lift(s) > 0).sort((a, b) => lift(b) - lift(a));
    for (const seat of free) seat.slab = up.shift() ?? null;
  }

  private paint(tile: number, grid: PortraitGrid): void {
    const { texels } = this;
    for (let y = 0; y < TILE.h; y++) {
      for (let x = 0; x < TILE.w; x++) {
        const gx = Math.min(GRID.w - 1, Math.max(0, x - 1));
        const gy = Math.min(GRID.h - 1, Math.max(0, y - 1));
        const from = (gy * GRID.w + gx) * 3;
        const to = ((tile * TILE.h + y) * TILE.w + x) * 4;
        for (let k = 0; k < 3; k++) texels[to + k] = THREE.DataUtils.toHalfFloat(grid.rgb[from + k]!);
      }
    }
    this.means[tile] = grid.mean;
    this.atlas.needsUpdate = true;
  }
}

const _color = new THREE.Color();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _o = new THREE.Vector3();

/** Writes where emitter `i` is and how far its light goes; false for one shrunk to nothing. */
function place(i: number, m: THREE.Matrix4, w: number, h: number, y: number, z: number, reach: number): boolean {
  m.extractBasis(_x, _y, _z);
  _o.setFromMatrixPosition(m).addScaledVector(_y, y).addScaledVector(_z, z);
  const sx = _x.length();
  const sy = _y.length();
  if (sx * sy < 1e-5) return false;
  const far = reach * Math.max(1, sx);
  centre[i]!.set(_o.x, _o.y, _o.z, 1 / (far * far));
  across[i]!.set(_x.x / sx, _x.y / sx, _x.z / sx, (w / 2) * sx);
  upward[i]!.set(_y.x / sy, _y.y / sy, _y.z / sy, (h / 2) * sy);
  return true;
}

/** The slab's colour at full light, into `_color`: dark ones too give a light of their hue. */
function ownColor(slab: Slab): void {
  _color.set(slab.spec.vfx.primaryColor);
  _color.multiplyScalar(1 / Math.max(0.25, _color.r, _color.g, _color.b));
}

function shownOnStage(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    if (!p.visible) return false;
    if ((p as THREE.Scene).isScene) return true;
  }
  return false;
}

/** How much a slab gives for its height over the table (0 lying in its slot, or not on stage). */
function lift(slab: Slab): number {
  if (slab.group.parent?.name !== 'slabs' || !slab.group.visible || !slab.body.visible) return 0;
  return THREE.MathUtils.smoothstep(slab.group.position.y - SLAB.D / 2, LIFT.from, LIFT.to);
}

/* ── portraits in a few texels ─────────────────────────────────────────── */

interface PortraitGrid {
  /** linear, bottom row first (v up) */
  rgb: Float32Array;
  mean: [number, number, number];
}

const grids = new WeakMap<THREE.Texture, PortraitGrid>();
let sketch: CanvasRenderingContext2D | null = null;

/** The window of the portrait, averaged down to a few texels, in linear light. */
function portraitGrid(slab: Slab): PortraitGrid {
  const tex = slab.portraitNode.value;
  const known = grids.get(tex);
  if (known) return known;
  const { w, h } = GRID;
  if (!sketch) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    sketch = canvas.getContext('2d', { willReadFrequently: true })!;
    sketch.imageSmoothingQuality = 'high';
  }
  const img = tex.image as (CanvasImageSource & { width: number; height: number }) | undefined;
  const size = slab.portraitRepeat.value;
  const at = slab.portraitOffset.value;
  // what is transparent in the art shows the backdrop: a dark wash of the slab's colour
  sketch.globalAlpha = 1;
  sketch.fillStyle = '#0B0C0F';
  sketch.fillRect(0, 0, w, h);
  sketch.globalAlpha = 0.35;
  sketch.fillStyle = slab.spec.vfx.primaryColor;
  sketch.fillRect(0, 0, w, h);
  sketch.globalAlpha = 1;
  if (img?.width) sketch.drawImage(img, at.x * img.width, (1 - at.y - size.y) * img.height, size.x * img.width, size.y * img.height, 0, 0, w, h);
  const px = sketch.getImageData(0, 0, w, h).data;
  const rgb = new Float32Array(w * h * 3);
  const sum: [number, number, number] = [0, 0, 0];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const from = ((h - 1 - y) * w + x) * 4;
      const to = (y * w + x) * 3;
      _color.setRGB(px[from]! / 255, px[from + 1]! / 255, px[from + 2]! / 255, THREE.SRGBColorSpace);
      _color.toArray(rgb, to);
      sum[0] += _color.r;
      sum[1] += _color.g;
      sum[2] += _color.b;
    }
  }
  const n = w * h;
  const grid: PortraitGrid = { rgb, mean: [sum[0] / n, sum[1] / n, sum[2] / n] };
  // a portrait still streaming in is looked at again when its texture arrives
  if (img?.width) grids.set(tex, grid);
  return grid;
}

/* ── shader ────────────────────────────────────────────────────────────── */

// one copy of the numbers for the whole frame: the uniforms of an object that stands still are not sent again
const numbers = (a: THREE.Vector4[]): { element(i: THREE.Node): V4 } =>
  (uniformArray(a, 'vec4') as unknown as { setGroup(g: unknown): { element(i: THREE.Node): V4 } }).setGroup(renderGroup);
const uCentre = numbers(centre);
const uAcross = numbers(across);
const uUpward = numbers(upward);
const uTint = numbers(tint);
const uMean = numbers(mean);
const uBack = numbers(back);

const uLit = uniform(0, 'int').setGroup(renderGroup);

export class BounceLightNode extends THREE.AnalyticLightNode<BounceLight> {
  static get type(): string {
    return 'BounceLightNode';
  }

  override setup(builder: THREE.NodeBuilder): undefined {
    const { context, material } = builder as unknown as {
      context: { irradiance: V3; radiance: V3 };
      material: THREE.Material & { isMeshStandardNodeMaterial?: boolean };
    };
    // glass keeps its clear view of what is behind it, and smoke and sparks have their own light
    if (material.transparent) return undefined;
    const light = this.light!;
    if (!material.isMeshStandardNodeMaterial) {
      context.irradiance.addAssign(this.gather(light, null));
      return undefined;
    }
    // one walk over the emitters for both lights: the reflections come out in a variable of their own
    const mirrored = property('vec3', 'bounceMirrored') as unknown as V3;
    context.irradiance.addAssign(this.gather(light, mirrored));
    context.radiance.addAssign(mirrored);
    return undefined;
  }

  /** Light on the surface from all the emitters; what a glossy one mirrors of them goes into `mirrored`. */
  private gather(light: BounceLight, mirrored: V3 | null): V3 {
    /** colour at (`x`, `y`) of an emitter's face (−1…1) */
    const shown = (t: V4, m: V4, x: Float, y: Float, blur: Float): V3 => {
      const inTile = vec2(clamp(x, -1, 1), clamp(y, -1, 1)).mul(0.5).add(0.5).mul(vec2(GRID.w, GRID.h)).add(1) as V2;
      const at = vec2(inTile.x.div(TILE.w), inTile.y.add(t.w.mul(TILE.h)).div(TILE.h * (SLABS + 1)));
      return mix(texture(light.atlas, at).level(int(0)).rgb, m.xyz, clamp(blur, 0, 1)).mul(t.xyz) as V3;
    };
    /** share of a blurred stripe (half-width `h`) seen at `x` */
    const stripe = (x: Float, h: Float, blur: Float): Float =>
      smoothstep(float(-1.4), float(1.4), x.add(h).div(blur)).sub(smoothstep(float(-1.4), float(1.4), x.sub(h).div(blur))) as Float;
    /** where the point falls along a half-width `h`, held smoothly inside it */
    const held = (x: Float, h: Float): Float => x.div(x.div(h).pow2().add(1).sqrt()) as Float;

    return Fn(() => {
      const sum = vec3(0).toVar();
      mirrored?.assign(vec3(0));
      const alpha = roughness.mul(roughness).toVar();
      // a rough surface mirrors closer to its normal than a polished one; past some roughness there is nothing to see
      const dir = normalize(mix(reflectVector, normalWorld, alpha.mul(alpha))).toVar();
      const polish = smoothstep(float(0.82), float(0.62), roughness).toVar();
      Loop({ start: int(0), end: uLit, type: 'int', condition: '<' }, ({ i }) => {
        const c = uCentre.element(i).toVar();
        const to = positionWorld.sub(c.xyz).toVar();
        const near = dot(to, to).mul(c.w).oneMinus().toVar();
        If(near.greaterThan(0), () => {
          const u = uAcross.element(i).toVar();
          const v = uUpward.element(i).toVar();
          const n = cross(u.xyz, v.xyz).toVar();
          const b = uBack.element(i).toVar();
          const front = dot(to, n).toVar();
          const behind = front.lessThan(0).toVar();
          // behind it, the light starts from its back: what is in between is the thing itself
          If(behind, () => {
            to.addAssign(n.mul(b.w));
            front.addAssign(b.w);
          });
          const off = behind.select(front.negate(), front).toVar() as unknown as Float;
          If(off.greaterThan(0.004).and(behind.not().or(b.w.greaterThan(0))), () => {
            const t = uTint.element(i).toVar();
            const m = uMean.element(i).toVar();
            const x = dot(to, u.xyz).toVar() as unknown as Float;
            const y = dot(to, v.xyz).toVar() as unknown as Float;
            near.mulAssign(near);
            // diffuse: the rectangle as a patch around the part of it that is nearest, as wide as the rectangle is
            const toLight = u.xyz.mul(held(x, u.w as Float)).add(v.xyz.mul(held(y, v.w as Float))).sub(to).toVar();
            const d2 = dot(toLight, toLight).toVar();
            const area = u.w.mul(v.w).mul(4);
            const form = max(dot(toLight, normalWorld), 0).mul(off).div(d2.mul(Math.PI).add(area)).div(d2).mul(area);
            // near a portrait, the colour of what is next to the point; further away, the whole of it
            const face = shown(t, m, x.div(u.w) as Float, y.div(v.w) as Float, off.div(v.w).mul(0.7).add(0.15) as Float);
            sum.addAssign(behind.select(b.xyz, face).mul(form.mul(near)));
            if (!mirrored) return;
            const facing = behind.select(dot(dir, n), dot(dir, n).negate()).toVar();
            If(facing.greaterThan(0.01).and(polish.greaterThan(0)), () => {
              const far = off.div(facing).toVar();
              const blur = far.mul(alpha).mul(1.1).add(0.015).toVar() as unknown as Float;
              const hx = x.add(dot(dir, u.xyz).mul(far)).toVar() as unknown as Float;
              const hy = y.add(dot(dir, v.xyz).mul(far)).toVar() as unknown as Float;
              const seen = stripe(hx, u.w as Float, blur).mul(stripe(hy, v.w as Float, blur));
              const image = shown(t, m, hx.div(u.w) as Float, hy.div(v.w) as Float, blur.div(v.w) as Float);
              mirrored.addAssign(behind.select(b.xyz.mul(0.28), image).mul(seen.mul(near)));
            });
          });
        });
      });
      mirrored?.mulAssign(polish.mul(light.gloss));
      return sum.mul(light.diffuse.mul(Math.PI));
    })() as V3;
  }
}

(BounceLight as unknown as { registerNode(node: unknown): void }).registerNode(BounceLightNode);
