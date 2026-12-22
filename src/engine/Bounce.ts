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
  metalness,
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
} from 'three/tsl';
import { SLAB } from './layout';
import { TILE, reflectionPrint } from './reflectionPrint';
import { liveSlabs, type Slab } from './SlabFactory';
import { FIELD, TableIrradiance } from './TableIrradiance';

/**
 * Bounced light: what glows or is brightly lit on the table gives its colour to what stands around it. A slab held
 * over the pedestal throws its portrait's colours on the turned steel, two duelling slabs tint the deck under them
 * and each other, the seats of the backboard and of the duel's counters wash what lies in front of them, the cream
 * decks send their warmth up to whatever hovers over them.
 *
 * A small irradiance field carries the broad spill from the table, docked cards and attack lights. For lifted cards
 * and display panels we also know each rectangle (where it is, how it turns, what it shows), so the light is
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

/** Panels are uniform emitters and need no atlas lookup. */
const PLAIN = SLABS;

/** A slab starts to give light this high over its slot, and gives all of it from the second height. */
const LIFT = { from: 0.12, to: 0.75 };
/** The light of an emitter fades to nothing at this distance from its centre (the wide panels go further). */
const REACH = 4;
/** Radiance of a portrait on the glass (its emissive share, plus what it takes from the lamps). */
const PORTRAIT_LIGHT = 1.65;
/** Radiance of the acrylic seen from behind, in the slab's colour. */
const ACRYLIC_LIGHT = 4.1;
/** What is left of it when the slab is in pieces: they stand in their own light, which would stain their print. */
const LOOSE_LIGHT = 0.14;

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
  /** 1 a whole slab, lower as it comes apart. */
  whole: number;
  color: THREE.Color;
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
  screenReflections = false;
  flashes: readonly THREE.PointLight[] = [];
  private readonly field = new TableIrradiance();
  private readonly fieldPixels = new Uint16Array(FIELD.w * FIELD.h * 4);
  readonly irradianceMap = new THREE.DataTexture(this.fieldPixels, FIELD.w, FIELD.h, THREE.RGBAFormat, THREE.HalfFloatType);
  private readonly clip = new THREE.Matrix4();
  private readonly projected = new THREE.Vector4();

  private readonly seats: SlabSeat[] = Array.from({ length: SLABS }, () => ({ slab: null, texture: null, level: 0, whole: 1, color: new THREE.Color() }));
  private readonly seated = new Set<Slab>();
  private readonly panels: BouncePanel[] = [];
  private readonly levels = new Float32Array(PANELS);
  private readonly reaches = new Float64Array(PANELS);
  private readonly texels = new Uint16Array(TILE.w * TILE.h * SLABS * 4);
  private readonly means: THREE.Vector3[] = Array.from({ length: SLABS }, () => new THREE.Vector3());
  readonly atlas: THREE.DataTexture;

  constructor() {
    super('#FFFFFF', 1);
    this.name = 'bounce-light';
    this.irradianceMap.minFilter = this.irradianceMap.magFilter = THREE.LinearFilter;
    this.irradianceMap.generateMipmaps = false;
    this.irradianceMap.name = 'table-irradiance';
    this.atlas = new THREE.DataTexture(this.texels, TILE.w, TILE.h * SLABS, THREE.RGBAFormat, THREE.HalfFloatType);
    this.atlas.name = 'reflected-slabs';
    this.atlas.minFilter = this.atlas.magFilter = THREE.LinearFilter;
    this.atlas.generateMipmaps = false;
    this.atlas.needsUpdate = true;
  }

  /** A fixed panel (at most `PANELS`). */
  register(panel: BouncePanel): void {
    if (this.panels.length === PANELS) throw new Error('[Bounce] too many panels');
    this.reaches[this.panels.length] = REACH + Math.hypot(panel.w, panel.h) * 0.3;
    this.panels.push(panel);
  }

  /** Once a frame, before the render. */
  update(dt: number, camera: THREE.PerspectiveCamera, impact: THREE.SpotLight | null, room: number): void {
    if (this.field.update(liveSlabs(), this.flashes, impact, room)) {
      // Upload only the 3.5 KiB field when a light moves. The portrait atlas stays resident.
      const { rgb } = this.field;
      for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
        this.fieldPixels[j] = THREE.DataUtils.toHalfFloat(rgb[i]!);
        this.fieldPixels[j + 1] = THREE.DataUtils.toHalfFloat(rgb[i + 1]!);
        this.fieldPixels[j + 2] = THREE.DataUtils.toHalfFloat(rgb[i + 2]!);
      }
      this.irradianceMap.needsUpdate = true;
    }
    if (this.screenReflections) {
      camera.updateWorldMatrix(true, false);
      this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    }
    this.seatSlabs();
    const ease = 1 - Math.exp(-14 * dt);
    // the emitters that are on come first in the arrays: the shader walks only those
    let i = 0;
    for (let tile = 0; tile < this.seats.length; tile++) {
      const seat = this.seats[tile]!;
      const slab = seat.slab;
      if (!slab) continue;
      seat.level += (lift(slab) - seat.level) * ease;
      seat.whole += ((slab.standIn ? LOOSE_LIGHT : 1) - seat.whole) * ease;
      if (seat.level < 0.004) continue;
      slab.body.updateWorldMatrix(true, false);
      if (!place(i, slab.body.matrixWorld, SLAB.W, SLAB.H, 0, SLAB.D / 2, REACH)) continue;
      if (slab.portraitNode.value !== seat.texture) {
        seat.texture = slab.portraitNode.value;
        const print = reflectionPrint(slab);
        this.texels.set(print.pixels, tile * TILE.w * TILE.h * 4);
        this.means[tile]!.fromArray(print.mean);
        this.atlas.needsUpdate = true;
      }
      const shown = 1 - slab.dim.value * 0.75;
      const level = PORTRAIT_LIGHT * Math.min(slab.portraitGlow.value, 2.5) * shown * seat.level;
      // a pulse of the frame (arrival, win) comes out in the slab's own colour, on both sides
      const pulse = Math.max(0, slab.boost.value - 1) * 0.12 * seat.level;
      const c = seat.color;
      tint[i]!.set(level + c.r * pulse, level + c.g * pulse, level + c.b * pulse, tile);
      const rgb = this.means[tile]!;
      mean[i]!.set(rgb.x, rgb.y, rgb.z, this.coverage(i));
      const behind = (ACRYLIC_LIGHT * shown * seat.level + pulse) * seat.whole;
      back[i]!.set(c.r * behind, c.g * behind, c.b * behind, (SLAB.D + 0.03) * slab.body.matrixWorld.getMaxScaleOnAxis());
      i++;
    }
    const panelEase = 1 - Math.exp(-7 * dt);
    for (let k = 0; k < this.panels.length; k++) {
      const panel = this.panels[k]!;
      const want = shownOnStage(panel.plane) ? panel.level() : 0;
      this.levels[k]! += (want - this.levels[k]!) * panelEase;
      const level = this.levels[k]!;
      if (level < 0.002) continue;
      panel.plane.updateWorldMatrix(true, false);
      if (!place(i, panel.plane.matrixWorld, panel.w, panel.h, 0, 0, this.reaches[k]!)) continue;
      tint[i]!.set(panel.color.r * level, panel.color.g * level, panel.color.b * level, PLAIN);
      mean[i]!.set(1, 1, 1, this.coverage(i));
      back[i]!.setScalar(0);
      i++;
    }
    uLit.value = i;
  }

  /** Gives the free seats to the slabs that have left the table; a slab keeps its seat until it lies down. */
  private seatSlabs(): void {
    for (const seat of this.seats) {
      if (!seat.slab) continue;
      if (seat.slab.group.parent && (seat.level > 0.004 || lift(seat.slab) > 0)) continue;
      this.seated.delete(seat.slab);
      seat.slab = null;
      seat.level = 0;
    }
    // Most frames have no newcomers. Find just the highest one for each vacancy, preserving the
    // insertion order on ties, without materialising or sorting a list of the whole cast each frame.
    for (const seat of this.seats) {
      if (seat.slab) continue;
      let next: Slab | null = null;
      let highest = 0;
      for (const slab of liveSlabs()) {
        if (this.seated.has(slab)) continue;
        const height = lift(slab);
        if (!(height > highest)) continue;
        highest = height;
        next = slab;
        if (height === 1) break;
      }
      if (!next) break;
      this.seated.add(next);
      seat.slab = next;
      seat.whole = next.standIn ? LOOSE_LIGHT : 1;
      // The hue stays constant for the entire time this slab owns its tile.
      const c = seat.color.set(next.spec.vfx.primaryColor);
      c.multiplyScalar(1 / Math.max(0.25, c.r, c.g, c.b));
    }
  }

  /** Smooth handover near the edges of the camera frustum, before temporal jitter. */
  private coverage(i: number): number {
    if (!this.screenReflections) return 0;
    const c = centre[i]!;
    const p = this.projected.set(c.x, c.y, c.z, 1).applyMatrix4(this.clip);
    if (p.w <= 0.001) return 0;
    const edge = Math.max(Math.abs(p.x), Math.abs(p.y)) / p.w;
    return 1 - THREE.MathUtils.smoothstep(edge, 0.60, 1.08);
  }
}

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

function shownOnStage(o: THREE.Object3D): boolean {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) {
    if (!p.visible) return false;
    if ((p as THREE.Scene).isScene) return true;
  }
  return false;
}

/** How much a slab gives for its height over the table (0 lying in its slot, or not on stage). */
function lift(slab: Slab): number {
  if (slab.group.parent?.name !== 'slabs' || !slab.group.parent.visible || !slab.group.visible || !(slab.body.visible || slab.standIn)) return 0;
  return THREE.MathUtils.smoothstep(slab.group.position.y - SLAB.D / 2, LIFT.from, LIFT.to);
}

/* ── shader ────────────────────────────────────────────────────────────── */

// The six columns change together. Keep the existing Vector4 references in one
// buffer so every lit program binds and uploads them together, at full precision.
const emitters = uniformArray<'vec4'>([...centre, ...across, ...upward, ...tint, ...mean, ...back], 'vec4');
emitters.setGroup(renderGroup);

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
      const inTile = vec2(clamp(x, -1, 1), clamp(y, -1, 1)).mul(0.5).add(0.5).mul(vec2(TILE.w - 2, TILE.h - 2)).add(1) as V2;
      const at = vec2(inTile.x.div(TILE.w), inTile.y.add(t.w.mul(TILE.h)).div(TILE.h * SLABS));
      return mix(texture(light.atlas, at).level(int(0)).rgb, m.xyz, clamp(blur, 0, 1)).mul(t.xyz) as V3;
    };
    /** share of a blurred stripe (half-width `h`) seen at `x` */
    const stripe = (x: Float, h: Float, blur: Float): Float =>
      smoothstep(float(-1.4), float(1.4), x.add(h).div(blur)).sub(smoothstep(float(-1.4), float(1.4), x.sub(h).div(blur))) as Float;
    /** where the point falls along a half-width `h`, held smoothly inside it */
    const held = (x: Float, h: Float): Float => x.div(x.div(h).pow2().add(1).sqrt()) as Float;

    return Fn(() => {
      // One bilinear sample of the low-frequency table field. A vertical receiver sees
      // about half the deck. Upward-facing metal still catches the surrounding rails.
      const f = FIELD;
      const cell = positionWorld.xz.sub(vec2(f.x0, f.z0)).mul(vec2((f.w - 1) / (f.x1 - f.x0), (f.h - 1) / (f.z1 - f.z0)));
      const probe = texture(light.irradianceMap, cell.add(0.5).div(vec2(f.w, f.h))).level(int(0)).rgb;
      const height = positionWorld.y.sub(0.14);
      const indirect = probe.mul(float(1).div(height.mul(height).mul(1.6).add(1))).toVar();
      const sum = indirect.mul(normalWorld.y.mul(-0.27).add(0.6)).toVar();
      mirrored?.assign(indirect);
      const alpha = roughness.mul(roughness).toVar();
      // a rough surface mirrors closer to its normal than a polished one; past some roughness there is nothing to see
      const dir = normalize(mix(reflectVector, normalWorld, alpha.mul(alpha))).toVar();
      const polish = smoothstep(0.62, 0.82, roughness).oneMinus().toVar();
      Loop({ start: int(0), end: uLit, type: 'int', condition: '<' }, ({ i }) => {
        const c = emitters.element(i).toVar();
        const to = positionWorld.sub(c.xyz).toVar();
        const near = dot(to, to).mul(c.w).oneMinus().toVar();
        If(near.greaterThan(0), () => {
          const u = emitters.element(i.add(EMITTERS)).toVar();
          const v = emitters.element(i.add(2 * EMITTERS)).toVar();
          const n = cross(u.xyz, v.xyz).toVar();
          const b = emitters.element(i.add(5 * EMITTERS)).toVar();
          const front = dot(to, n).toVar();
          const behind = front.lessThan(0).toVar();
          // behind it, the light starts from its back: what is in between is the thing itself
          If(behind, () => {
            to.addAssign(n.mul(b.w));
            front.addAssign(b.w);
          });
          const off = behind.select(front.negate(), front).toVar() as unknown as Float;
          If(off.greaterThan(0.004).and(behind.not().or(b.w.greaterThan(0))), () => {
            const t = emitters.element(i.add(3 * EMITTERS)).toVar();
            const m = emitters.element(i.add(4 * EMITTERS)).toVar();
            const x = dot(to, u.xyz).toVar() as unknown as Float;
            const y = dot(to, v.xyz).toVar() as unknown as Float;
            near.mulAssign(near);
            // diffuse: the rectangle as a patch around the part of it that is nearest, as wide as the rectangle is
            const toLight = u.xyz.mul(held(x, u.w as Float)).add(v.xyz.mul(held(y, v.w as Float))).sub(to).toVar();
            const d2 = dot(toLight, toLight).toVar();
            const area = u.w.mul(v.w).mul(4);
            const form = max(dot(toLight, normalWorld), 0).mul(off).div(d2.mul(Math.PI).add(area)).div(d2).mul(area);
            // Far from the print, use its mean colour and skip the texture lookup entirely.
            const portrait = t.w.lessThan(PLAIN).and(behind.not());
            const blurD = off.div(v.w).mul(0.7).add(0.15).toVar();
            const face = behind.select(b.xyz, m.xyz.mul(t.xyz)).toVar();
            If(portrait.and(blurD.lessThan(1)), () => {
              face.assign(shown(t, m, x.div(u.w) as Float, y.div(v.w) as Float, blurD));
            });
            sum.addAssign(face.mul(form.mul(near)));
            if (!mirrored) return;
            const facing = behind.select(dot(dir, n), dot(dir, n).negate()).toVar();
            If(facing.greaterThan(0.01).and(polish.greaterThan(0)), () => {
              const far = off.div(facing).toVar();
              const blur = far.mul(alpha).mul(1.1).add(0.015).toVar() as unknown as Float;
              const hx = x.add(dot(dir, u.xyz).mul(far)).toVar() as unknown as Float;
              const hy = y.add(dot(dir, v.xyz).mul(far)).toVar() as unknown as Float;
              const seen = stripe(hx, u.w as Float, blur).mul(stripe(hy, v.w as Float, blur));
              const blurR = blur.div(v.w).toVar();
              const image = behind.select(b.xyz.mul(0.28), m.xyz.mul(t.xyz)).toVar();
              If(portrait.and(seen.greaterThan(0)).and(blurR.lessThan(1)), () => {
                image.assign(shown(t, m, hx.div(u.w) as Float, hy.div(v.w) as Float, blurR));
              });
              // Only short rays on visible metals can also have an SSR hit. Retain the
              // full planar reflection off screen, on dielectrics and past the march limit.
              const overlap = smoothstep(1.7, 2.6, far).oneMinus().mul(m.w).mul(metalness).mul(0.5);
              mirrored.addAssign(image.mul(seen.mul(near)).mul(overlap.oneMinus()));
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
