import * as THREE from 'three/webgpu';
import {
  Fn, abs, atan, attribute, buffer, cameraPosition, cos, cross, dFdx, dFdy, exp, float, fract, int, length, max, min, mix,
  mx_noise_float, normalGeometry, normalLocal, normalize, output, pmremTexture, positionGeometry, positionPrevious, pow, renderGroup, sin, smoothstep, step,
  texture, time, transformNormalToView, uniform, varying, vec2, vec3, vec4,
} from 'three/tsl';
import type { Rarity } from '../../config/rarity';
import { CANONICAL_FACE, portraitFrame } from '../../data/portraitFrames';
import { aaLine, detailFade, pixelFootprint } from '../../engine/materials';
import { BACKDROP } from '../../engine/portraitGrid';
import { flatDepthTexture, type Slab } from '../../engine/SlabFactory';
import { alloyAt, alloyQuarter } from '../../engine/slabMaterials';
import { BACK_H, BACK_W, FOOTER, LAYER_Z, PLAQUE, WINDOW, cornerStep } from '../../engine/slabParts';
import { ENV_INTENSITY, studioMap } from '../../engine/studio';
import { renews, standsStill } from '../../engine/Temporal';
import { FRONT, MAX_PIECES, Side, cutOf, hold, letGo, type Cut, type CutSpec, type Piece } from './cuts';

/**
 * The double: a slab made of loose pieces. For the seconds in which a card has to come apart, the real slab hides
 * (`slab.body.visible = false`) and this one stands exactly in its place, in the same print and the same metal, cut
 * by one of the patterns of `cuts.ts`. Every piece is a solid with a thickness: on the faces the cut opened one sees
 * the crystal, the print's foil and the steel of the case.
 *
 * Where each piece is, how it is turned and how hot it is are written here on the CPU, in world space, once a frame
 * (`commit`), and read by the shader from one small block of uniforms: a choreography is a function of time that
 * places the pieces, so it can slow down, stop and run backwards. One material and one draw for the whole slab; the
 * motion of every piece reaches the temporal pass (this frame's place and the last one's), so they blur as they fly.
 */

type F = THREE.Node<'float'>;
type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

/** place + size, rotation, look, mood, last place + size, last rotation */
const STRIDE = 6;
/** Where the past of a piece starts in its record. */
const PAST = 16;

/** Where a slab stands: the pose of its `body` in the room. */
export interface Frame {
  p: THREE.Vector3;
  q: THREE.Quaternion;
  s: number;
}

export const newFrame = (): Frame => ({ p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1 });

const size = new THREE.Vector3();
const p0 = new THREE.Vector3();
const v0 = new THREE.Vector3();
const q0 = new THREE.Quaternion();
const q1 = new THREE.Quaternion();

/** The pose of an object, scale taken as uniform. */
export function frameOf(o: THREE.Object3D, out: Frame = newFrame()): Frame {
  o.updateWorldMatrix(true, false);
  o.matrixWorld.decompose(out.p, out.q, size);
  out.s = size.x;
  return out;
}

/**
 * A place in the air before the lens, square to it, where a card `s` times its size fills `fill` of the picture's
 * height, `drop` of the height under the middle. On a narrow screen it stands further off: the picture is there at
 * least `across` cards wide.
 */
export function lensFrame(cam: THREE.PerspectiveCamera, s: number, fill: number, drop = 0, out: Frame = newFrame(), across = 4 / 3): Frame {
  cam.updateWorldMatrix(true, false);
  const tan = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
  const far = Math.max((1.6 * s) / (2 * tan * fill), (s * across) / (2 * tan * cam.aspect));
  cam.matrixWorld.decompose(out.p, out.q, size);
  out.p.add(v0.set(0, -2 * tan * far * drop, -far).applyQuaternion(out.q));
  out.s = s;
  return out;
}

export function copyFrame(from: Frame, to: Frame = newFrame()): Frame {
  to.p.copy(from.p);
  to.q.copy(from.q);
  to.s = from.s;
  return to;
}

/** Straight from `a` to `b`. */
export function mixFrames(a: Frame, b: Frame, t: number, out: Frame): Frame {
  out.p.lerpVectors(a.p, b.p, t);
  out.q.slerpQuaternions(a.q, b.q, t);
  out.s = a.s + (b.s - a.s) * t;
  return out;
}

const turn = (q: V4, v: V3): V3 => v.add(cross(q.xyz, cross(q.xyz, v).add(v.mul(q.w))).mul(2)) as unknown as V3;

type Bank = { element(i: THREE.Node): V4 };
type Built = { needsPreviousData(): boolean };
const withBuilder = Fn as unknown as (build: (b: Built) => THREE.Node) => () => THREE.Node;

/**
 * The case under the print, by rarity: colour of the stock, how much of the alloy shows, metal, roughness; the colour
 * of its edges, how much of a thread of it runs round the window and the frame, how much the metal turns colour with
 * the eye.
 */
const CASE: Record<Rarity, { stock: string; alloy: number; gain: number; metal: number; rough: number; edge: string; trim: number; iris: number }> = {
  common: { stock: '#BEC1C7', alloy: 0.78, gain: 1, metal: 0.76, rough: 0.42, edge: '#DDE2EA', trim: 0.3, iris: 0 },
  rare: { stock: '#6A381F', alloy: 0.79, gain: 1, metal: 1, rough: 0.27, edge: '#CF855A', trim: 0.55, iris: 0 },
  epic: { stock: '#505B75', alloy: 0.78, gain: 2.2, metal: 1, rough: 0.22, edge: '#A9C4EA', trim: 0.65, iris: 0.6 },
  mythic: { stock: '#0B0A0D', alloy: 0.9, gain: 1.32, metal: 0.4, rough: 0.09, edge: '#E8BC52', trim: 1, iris: 0 },
};

const blankTexture = (srgb: boolean): THREE.DataTexture => {
  const t = new THREE.DataTexture(new Uint8Array([40, 40, 44, 255]), 1, 1, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  // a filtering sampler: the prints that take its place are filtered, and the layout of the bindings must not change
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.needsUpdate = true;
  return t;
};

const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);

export class Double {
  readonly mesh: THREE.Mesh;
  /** The slab it stands in for, null when it is put away. */
  slab: Slab | null = null;
  pieces: readonly Piece[] = [];
  count = 0;

  /* ── what a choreography writes, piece by piece ─────────────── */
  /** centre of each piece in the room (x, y, z) */
  readonly at = new Float32Array(MAX_PIECES * 3);
  /** rotation of each piece (quaternion) */
  readonly rot = new Float32Array(MAX_PIECES * 4);
  /** size of each piece, 1 = as it was cut, in slab units */
  readonly size = new Float32Array(MAX_PIECES);
  /** open 0..1 (the edges of the cut show), heat 0..1 (they glow), flash 0..1 (it is all light), gone 0..1 (it burns away) */
  readonly look = new Float32Array(MAX_PIECES * 4);
  /** rime 0..1, ink 0..1, and how it is drawn out: a direction across its face times how much longer it is along it */
  readonly mood = new Float32Array(MAX_PIECES * 4);

  /* ── what it writes for all the pieces at once ──────────────── */
  /** Colour of the hot edges and of the embers where a piece burns away. */
  readonly hot = uniform(new THREE.Color('#FFB066'));
  /** Colour a piece turns to when it is all light. */
  readonly glow = uniform(new THREE.Color('#FFFFFF'));
  /** 0..1: rime over everything (a piece may have more: `wear`). */
  readonly frost = uniform(0);
  /** 0..1: black, wet, no print, on everything (a piece may have more: `wear`). */
  readonly ink = uniform(0);
  /** 1 = the case's own thickness; near 0 the pieces are paper. */
  readonly thick = uniform(1);
  /** 0..1, the print's own light (the slab's `portraitGlow`). */
  readonly glowing = uniform(1);

  private readonly data = new Float32Array(MAX_PIECES * STRIDE * 4);
  private readonly portrait = texture(blankTexture(true));
  private readonly relief = texture(blankTexture(false));
  private readonly plaque = texture(blankTexture(true));
  private readonly footer = texture(blankTexture(true));
  private readonly back = texture(blankTexture(true));
  private readonly rests: THREE.Texture[] = [];
  private readonly repeat = uniform(new THREE.Vector2(1, 1));
  private readonly offset = uniform(new THREE.Vector2(0, 0));
  private readonly fill = uniform(0);
  private readonly primary = uniform(new THREE.Color());
  private readonly secondary = uniform(new THREE.Color());
  private readonly paper = uniform(new THREE.Color());
  private readonly tint = uniform(0.3);
  private readonly face = uniform(new THREE.Vector2(0.5, 0.64));
  private readonly stock = uniform(new THREE.Color());
  private readonly arris = uniform(new THREE.Color());
  /** alloy share, alloy gain, metalness, roughness */
  private readonly alloy = uniform(new THREE.Vector4(0.78, 1, 1, 0.3));
  private readonly quarter = uniform(new THREE.Vector2(0.25, 0.75));
  /**
   * thread round the window and the frame, iridescence, the gilt sunburst of a mythic's backdrop, how much of the
   * frame's own edge is not metal but black glass with two hairlines of gold in it
   */
  private readonly finish = uniform(new THREE.Vector4(0, 0, 0, 0));
  /** How far its corners step in. */
  private readonly notch = uniform(0);
  private readonly dim = uniform(0);
  /** How much the pieces changed where they stand since the last frame (light, rime, ink): old pictures of them go. */
  private readonly changing = uniform(0);
  private readonly dressed = new THREE.Vector2();
  private cut: Cut | null = null;
  /** What is in the block has been on screen: it is the past of the next one. */
  private drawn = false;
  /** The next block has no past. */
  private fresh = true;
  /** The pieces were moved since the last frame. */
  private moved = false;

  constructor(parent: THREE.Object3D) {
    for (const node of [this.portrait, this.relief, this.plaque, this.footer, this.back]) this.rests.push(node.value);
    this.mesh = new THREE.Mesh(cutOf('common', { kind: 'whole', count: 1 }).geometry, this.build());
    this.mesh.name = 'slab-double';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.raycast = () => {};
    this.mesh.userData.sharedGeometry = true;
    this.mesh.onAfterRender = () => {
      this.drawn = true;
    };
    this.mesh.visible = false;
    // parked: one whole slab of no size, so the programs can be built before the first card breaks
    this.data[3] = this.data[PAST + 3] = 0;
    this.data[7] = this.data[PAST + 7] = 1;
    parent.add(this.mesh);
  }

  /**
   * Stand in the slab's place, in one piece still: every piece is where it belongs, so the picture is the same.
   * The real slab goes on existing (its group can be moved, and lands), only its body is not drawn.
   */
  dress(slab: Slab, spec: CutSpec, frame?: Frame): this {
    if (this.slab) this.undress(true);
    const { spec: c } = slab;
    this.slab = slab;
    this.cut = cutOf(c.rarity, spec);
    hold(this.cut);
    this.pieces = this.cut.pieces;
    this.count = Math.min(MAX_PIECES, this.pieces.length);
    this.mesh.geometry = this.cut.geometry;

    this.portrait.value = slab.portraitNode.value;
    this.relief.value = slab.depthNode.value;
    const prints = slab.prints;
    this.plaque.value = prints.plaque;
    this.footer.value = prints.footer;
    this.back.value = prints.back;
    this.repeat.value.copy(slab.portraitRepeat.value);
    this.offset.value.copy(slab.portraitOffset.value);
    this.fill.value = slab.portraitFill.value;
    this.dim.value = slab.dim.value;
    this.glowing.value = slab.portraitGlow.value;
    this.primary.value.set(c.vfx.primaryColor);
    this.secondary.value.set(c.vfx.secondaryColor);
    const paper = BACKDROP[c.rarity];
    this.paper.value.set(paper.stock);
    this.tint.value = paper.tint;
    const face = portraitFrame(c.id)?.face ?? CANONICAL_FACE;
    this.face.value.set(face[0], 1 - face[1]);
    const shell = CASE[c.rarity];
    this.stock.value.set(shell.stock);
    this.arris.value.set(shell.edge);
    this.alloy.value.set(shell.alloy, shell.gain, shell.metal, shell.rough);
    this.quarter.value.copy(alloyQuarter(c.rarity));
    const mythic = c.rarity === 'mythic';
    this.finish.value.set(shell.trim, shell.iris, mythic ? 0.31 : 0, mythic ? 1 : 0);
    this.notch.value = cornerStep(c.rarity);

    this.hot.value.set('#FFB066');
    this.glow.value.set('#FFFFFF');
    this.frost.value = 0;
    this.ink.value = 0;
    this.thick.value = 1;
    this.look.fill(0);
    this.mood.fill(0);
    this.size.fill(1);
    this.assemble(frame ?? frameOf(slab.body));
    this.fresh = true;
    slab.body.visible = false;
    slab.standIn = true;
    this.mesh.visible = true;
    this.commit();
    return this;
  }

  /** Give the place back to the real slab, which stands where it is to be seen by now (or leave it hidden). */
  undress(show: boolean): void {
    if (!this.slab) return;
    if (show) {
      this.slab.body.visible = true;
      standsStill(this.slab.body);
    }
    this.slab.standIn = false;
    this.slab = null;
    this.mesh.visible = false;
    this.count = 0;
    this.pieces = [];
    this.cut && letGo(this.cut);
    this.cut = null;
    // the prints die with their slab: nothing here may still point at them
    const nodes = [this.portrait, this.relief, this.plaque, this.footer, this.back];
    nodes.forEach((node, i) => {
      node.value = this.rests[i]!;
    });
  }

  /** The fracture lines of the cut it wears. */
  get seams(): Float32Array {
    return this.cut?.seams ?? new Float32Array();
  }

  /* ── placing the pieces ─────────────────────────────────────── */

  /** Piece `i` where it belongs in a slab that stands at `f`, in its own shape. */
  sit(i: number, f: Frame): void {
    const c = this.pieces[i]!;
    p0.set(c.x * f.s, c.y * f.s, 0).applyQuaternion(f.q).add(f.p);
    p0.toArray(this.at, i * 3);
    f.q.toArray(this.rot, i * 4);
    this.size[i] = f.s;
    this.mood[i * 4 + 2] = this.mood[i * 4 + 3] = 0;
  }

  /** Every piece in its place: the slab, whole, at `f`. */
  assemble(f: Frame): void {
    for (let i = 0; i < this.count; i++) this.sit(i, f);
  }

  /** From where piece `i` is now towards its place in a slab at `f`: 0 stays, 1 is home, exactly. */
  home(i: number, f: Frame, t: number): void {
    if (t <= 0) return;
    if (t >= 1) {
      this.sit(i, f);
      return;
    }
    const c = this.pieces[i]!;
    p0.set(c.x * f.s, c.y * f.s, 0).applyQuaternion(f.q).add(f.p);
    v0.fromArray(this.at, i * 3).lerp(p0, t).toArray(this.at, i * 3);
    q0.fromArray(this.rot, i * 4).slerp(f.q, t).toArray(this.rot, i * 4);
    this.size[i] += (f.s - this.size[i]!) * t;
  }

  /** Put the centre of piece `i` at a point of the room. */
  put(i: number, x: number, y: number, z: number): void {
    this.at[i * 3] = x;
    this.at[i * 3 + 1] = y;
    this.at[i * 3 + 2] = z;
  }

  /** Shift piece `i` in the room. */
  move(i: number, x: number, y: number, z: number): void {
    this.at[i * 3] += x;
    this.at[i * 3 + 1] += y;
    this.at[i * 3 + 2] += z;
  }

  /** Shift piece `i` along the axes of a slab at `f` (x right, y up its face, z out of it), in slab units. */
  slide(i: number, f: Frame, x: number, y: number, z: number): void {
    p0.set(x, y, z).multiplyScalar(f.s).applyQuaternion(f.q);
    this.move(i, p0.x, p0.y, p0.z);
  }

  /** Turn piece `i` about its own centre, round an axis of the room. */
  spin(i: number, axis: THREE.Vector3, angle: number): void {
    q0.setFromAxisAngle(axis, angle).multiply(q1.fromArray(this.rot, i * 4)).toArray(this.rot, i * 4);
  }

  /** Turn piece `i` about its own axes, in order: x (across its face), y (up it), z (out of it). */
  tumble(i: number, x: number, y: number, z: number): void {
    q0.fromArray(this.rot, i * 4);
    if (x) q0.multiply(q1.setFromAxisAngle(X, x));
    if (y) q0.multiply(q1.setFromAxisAngle(Y, y));
    if (z) q0.multiply(q1.setFromAxisAngle(Z, z));
    q0.toArray(this.rot, i * 4);
  }

  aim(i: number, q: THREE.Quaternion): void {
    q.toArray(this.rot, i * 4);
  }

  grow(i: number, k: number): void {
    this.size[i] *= k;
  }

  /**
   * Draw piece `i` out along a direction across its own face (x right, y up, in the slab it was cut from): by 1 it is
   * twice as long that way. Make it smaller at the same time (`grow`) and it thins as it stretches: a drop, a streak,
   * what falls into a black hole. `sit` gives it its shape back.
   */
  draw(i: number, x: number, y: number, by: number): void {
    const l = Math.hypot(x, y) || 1;
    this.mood[i * 4 + 2] = (x / l) * by;
    this.mood[i * 4 + 3] = (y / l) * by;
  }

  /** What covers piece `i`, on top of what covers them all (`frost`, `ink`). */
  wear(i: number, frost: number, ink: number): void {
    this.mood[i * 4] = frost;
    this.mood[i * 4 + 1] = ink;
  }

  /** How piece `i` shows (see `look`). */
  show(i: number, open: number, heat = 0, flash = 0, gone = 0): void {
    const k = i * 4;
    this.look[k] = open;
    this.look[k + 1] = heat;
    this.look[k + 2] = flash;
    this.look[k + 3] = gone;
  }

  showAll(open: number, heat = 0, flash = 0, gone = 0): void {
    for (let i = 0; i < this.count; i++) this.show(i, open, heat, flash, gone);
  }

  /** The middle of all the pieces (what a camera or a light that follows the slab looks at). */
  centre(out: THREE.Vector3): THREE.Vector3 {
    out.set(0, 0, 0);
    let mass = 0;
    for (let i = 0; i < this.count; i++) {
      const m = this.pieces[i]!.area;
      out.x += this.at[i * 3]! * m;
      out.y += this.at[i * 3 + 1]! * m;
      out.z += this.at[i * 3 + 2]! * m;
      mass += m;
    }
    return mass > 0 ? out.divideScalar(mass) : out;
  }

  /** A jump cut: what comes next has no past (no blur from where the pieces were). */
  cutTo(): void {
    this.fresh = true;
  }

  /** Send the pieces to the screen. Once a frame, after they have all been placed. */
  commit(): void {
    const { data } = this;
    let change = Math.abs(this.frost.value - this.dressed.x) + Math.abs(this.ink.value - this.dressed.y);
    this.dressed.set(this.frost.value, this.ink.value);
    for (let i = 0; i < this.count; i++) {
      const o = i * STRIDE * 4;
      if (this.drawn && !this.fresh) for (let k = 0; k < 8; k++) data[o + PAST + k] = data[o + k]!;
      const c = this.pieces[i]!;
      const s = this.look[i * 4 + 3]! >= 1 ? 0 : this.size[i]!;
      q0.fromArray(this.rot, i * 4).normalize();
      // the shader turns the vertices as they lie in the slab: take the piece's own centre out of its place here
      const ex = this.mood[i * 4 + 2]!;
      const ey = this.mood[i * 4 + 3]!;
      const el = Math.hypot(ex, ey);
      const along = el > 1e-5 ? (c.x * ex + c.y * ey) / el : 0;
      p0.set((c.x + along * ex) * s, (c.y + along * ey) * s, 0).applyQuaternion(q0);
      data[o] = this.at[i * 3]! - p0.x;
      data[o + 1] = this.at[i * 3 + 1]! - p0.y;
      data[o + 2] = this.at[i * 3 + 2]! - p0.z;
      data[o + 3] = s;
      q0.toArray(data, o + 4);
      for (let k = 0; k < 4; k++) {
        const v = this.look[i * 4 + k]!;
        change = Math.max(change, Math.abs(v - data[o + 8 + k]!));
        data[o + 8 + k] = v;
      }
      for (let k = 0; k < 2; k++) {
        const v = this.mood[i * 4 + k]!;
        change = Math.max(change, Math.abs(v - data[o + 12 + k]!));
        data[o + 12 + k] = v;
      }
      data[o + 14] = ex;
      data[o + 15] = ey;
      if (this.fresh) for (let k = 0; k < 8; k++) data[o + PAST + k] = data[o + k]!;
    }
    this.changing.value = Math.min(1, change * 6);
    this.drawn = false;
    this.fresh = false;
    this.moved = true;
  }

  /**
   * Once a frame: the pieces are lit as their slab is (a loser goes dark on its way home), and those nobody moved since
   * they were last drawn stand still (the game is paused, a choreography holds its breath). Without this their last
   * movement would go on blurring them.
   */
  rest(): void {
    if (!this.slab) return;
    this.dim.value = this.slab.dim.value;
    if (this.moved) {
      this.moved = false;
      return;
    }
    if (!this.drawn) return;
    this.changing.value = 0;
    const { data } = this;
    for (let i = 0; i < this.count; i++) {
      const o = i * STRIDE * 4;
      for (let k = 0; k < 8; k++) data[o + PAST + k] = data[o + k]!;
    }
  }

  /* ── the material ───────────────────────────────────────────── */

  private build(): THREE.MeshPhysicalNodeMaterial {
    const bank = (buffer(this.data, 'vec4', MAX_PIECES * STRIDE) as unknown as { setGroup(g: unknown): Bank }).setGroup(renderGroup);
    const own = attribute('piece', 'vec2') as unknown as V2;
    const first = int(own.x.add(0.5)).mul(STRIDE);
    const read = (n: number): V4 => bank.element(first.add(n));
    // drawn out along a direction across its face (the CPU has moved its centre accordingly)
    const pull = read(3).zw;
    const pulled = length(pull);
    const flat0 = positionGeometry.xy.add(pull.mul(positionGeometry.xy.dot(pull).div(pulled.max(1e-5))));
    const rest = vec3(flat0, positionGeometry.z.mul(this.thick)) as unknown as V3;

    const m = new THREE.MeshPhysicalNodeMaterial();
    m.name = 'slab-double';
    m.positionNode = withBuilder((b) => {
      const place = read(0).toVar();
      if (b.needsPreviousData()) {
        const was = read(4).toVar();
        positionPrevious.assign(was.xyz.add(turn(read(5), rest.mul(was.w) as unknown as V3)));
      }
      // for the passes that draw these vertices with a material of their own (ULTRA's depth and normals)
      normalLocal.assign(turn(read(1), normalGeometry as unknown as V3));
      return place.xyz.add(turn(read(1), rest.mul(place.w) as unknown as V3));
    })() as V3;

    /* what the fragment knows of its piece */
    const p = positionGeometry;
    const rim = varying(attribute('rim', 'vec4')) as unknown as V4;
    const shore = varying(attribute('shore', 'vec3')) as unknown as V3;
    const side = varying(own.y) as unknown as F;
    const q = varying(read(1)) as unknown as V4;
    const look = varying(read(2)) as unknown as V4;
    const mood = varying(read(3)) as unknown as V4;
    const conj = vec4(read(1).xyz.negate(), read(1).w) as unknown as V4;
    // the eye, in the space of the slab this piece was cut from
    const eye0 = varying(turn(conj, cameraPosition.sub(read(0).xyz) as unknown as V3).div(max(read(0).w, 1e-3))) as unknown as V3;
    const eye = eye0.sub(p).normalize();
    const open = look.x;
    const heat = look.y;
    const flash = look.z;
    const gone = look.w;
    const isFront = float(1).sub(step(Side.front + 0.5, side));
    const isBack = step(Side.front + 0.5, side).mul(float(1).sub(step(Side.back + 0.5, side)));
    const isCut = step(Side.outline + 0.5, side);
    const isOutline = float(1).sub(isFront).sub(isBack).sub(isCut);
    const fp = pixelFootprint(p).toVar();

    /* ── the front: the print under the crystal ── */
    // (paper has nothing under its surface)
    const lean = eye.xy.div(max(eye.z, 0.35)).mul(isFront).mul(this.thick).toVar();
    const s = p.xy.sub(lean.mul(FRONT - LAYER_Z)).toVar();
    const box = (y: number, w: number, h: number): F => {
      const d = abs(s.sub(vec2(0, y))).sub(vec2(w / 2, h / 2));
      return max(d.x, d.y) as unknown as F;
    };
    const cover = (d: F): F => smoothstep(fp, fp.negate(), d) as unknown as F;
    const wd = box(WINDOW.y, WINDOW.w, WINDOW.h);
    const pd = box(PLAQUE.y, PLAQUE.w, PLAQUE.h);
    const fd = box(FOOTER.y, FOOTER.w, FOOTER.h);
    const inWindow = cover(wd);
    const inPlaque = cover(pd);
    const inFooter = cover(fd);
    const printed = max(inWindow, max(inPlaque, inFooter));

    const w = s.sub(vec2(0, WINDOW.y)).div(vec2(WINDOW.w, WINDOW.h)).add(0.5);
    const toPortrait = (at: V2): V2 => at.sub(0.5).div(1.08).add(0.5).mul(this.repeat).add(this.offset) as unknown as V2;
    // the character stands in relief before a deeper backdrop: one step of the ray the real window marches
    const reach = lean.mul(-0.063).div(vec2(WINDOW.w, WINDOW.h)).clamp(-0.085, 0.085);
    const flat = toPortrait(w as unknown as V2).toVar();
    const gx = dFdx(flat).toVar();
    const gy = dFdy(flat).toVar();
    const height = this.relief.sample(flat).grad(gx, gy).b;
    const pUv = toPortrait(w.add(reach.mul(float(1).sub(height))) as unknown as V2).toVar();
    const pic = this.portrait.sample(pUv).grad(gx, gy).toVar();
    const bump = this.relief.sample(pUv).grad(gx, gy).toVar();
    const solid = max(pic.a, this.fill);
    const deep = w.add(reach);
    const faceAt = this.face.sub(this.offset).div(this.repeat).sub(0.5).mul(1.08).add(0.5);
    const top = mix(this.paper, this.primary, this.tint);
    const bottom = mix(this.paper.mul(0.45), this.secondary, this.tint.mul(0.55)).mul(0.6);
    const wash = mix(bottom, top, deep.y.clamp(0, 1).pow(1.2));
    const spot = smoothstep(0.66, 0.0, length(deep.sub(faceAt).add(vec2(0, 0.02)).mul(vec2(1.0, 1.18))));
    const aura = smoothstep(0.74, 0.0, length(deep.sub(faceAt).mul(vec2(1.0, 1.28)))).mul(0.5);
    const vignette = smoothstep(0.78, 0.22, length(deep.sub(vec2(0.5, 0.55)).mul(vec2(1.15, 0.92))));
    const backdrop = wash.mul(spot.mul(0.75).add(0.5)).add(top.mul(aura).mul(0.6)).mul(mix(float(0.55), float(1), vignette));
    // the same gold rays and guilloche as the slab's own print
    const from = deep.sub(faceAt).mul(vec2(1.0, 1.25)).toVar();
    const angle = atan(from.y, from.x).toVar();
    const rays = aaLine(abs(fract(angle.mul(48 / (Math.PI * 2))).sub(0.5)), 0.08).mul(detailFade(fp, 60));
    const loops = aaLine(abs(abs(length(from).sub(0.343)).sub(abs(sin(angle.mul(16))).mul(0.028))), 0.0024);
    const glint = pow(cos(angle.sub(lean.x.mul(3.2)).sub(lean.y.mul(1.6)).sub(time.mul(0.15))).mul(0.5).add(0.5), 6);
    const gilt = mix(vec3(0.79, 0.48, 0.07), vec3(1, 0.88, 0.58), glint)
      .mul(rays.mul(glint.mul(0.9).add(0.12)).add(loops.mul(glint.mul(0.84).add(0.36))))
      .mul(this.finish.z).mul(float(1).sub(this.fill.mul(0.64)));
    const shown = mix(backdrop.add(gilt), pic.rgb, solid);
    // sunk under the web plate: its bars shade the print
    const shade = (d: F, depth: number): F => float(1).sub(exp(min(d, 0).div(depth)).mul(0.42)) as unknown as F;
    const picture = shown.mul(shade(wd, 0.02)).toVar();
    const label = this.plaque.sample(s.sub(vec2(0, PLAQUE.y)).div(vec2(PLAQUE.w, PLAQUE.h)).add(0.5) as unknown as V2).rgb
      .mul(shade(pd, 0.012));
    const strip = this.footer.sample(s.sub(vec2(0, FOOTER.y)).div(vec2(FOOTER.w, FOOTER.h)).add(0.5) as unknown as V2).rgb
      .mul(shade(fd, 0.009));

    /* ── the case ── */
    const raw = alloyAt(p, this.quarter);
    const plain = raw ? mix(this.stock, raw.mul(this.alloy.y), this.alloy.x) : this.stock.mul(1);
    const swing = sin(eye.x.mul(3.4).add(eye.y.mul(2.2)).add(p.y.mul(3.1)).sub(p.x.mul(2))).mul(0.5).add(0.5);
    const film = mix(vec3(0.1, 0.42, 0.36), vec3(0.36, 0.3, 0.72), swing);
    const metal = mix(plain, film, this.finish.y).toVar();
    // the drawn threads: one round the window, one just inside the frame
    const band = (d: F, at: number, half: number): F => smoothstep(fp.add(half), half, abs(d.sub(at))) as unknown as F;
    const glass = this.finish.w;
    // (hairlines: thinner than a pixel they fade, they do not widen)
    const hairs = max(aaLine(abs(shore.z.sub(0.007)), 0.0013), max(aaLine(abs(shore.z.sub(0.034)), 0.0016), aaLine(abs(shore.z.sub(0.052)), 0.001)));
    const thread = max(band(wd, 0.013, 0.0032), mix(band(shore.z, 0.034, 0.0036), hairs, glass))
      .mul(this.finish.x).mul(isFront).toVar();
    const threaded = mix(metal, this.arris, thread);
    const print = mix(mix(mix(threaded, picture, inWindow), label, inPlaque), strip, inFooter);

    /* ── the reverse ── */
    const seal = this.back.sample(vec2(float(0.5).sub(p.x.div(BACK_W)), p.y.div(BACK_H).add(0.5))).rgb;
    const onPlate = smoothstep(fp, fp.negate(), max(abs(p.x).sub(BACK_W / 2), abs(p.y).sub(BACK_H / 2)));

    /* ── what the cut opened: crystal, a thread of foil, the laminated steel of the core, the back plate ── */
    const z = p.z;
    const glassy = smoothstep(LAYER_Z - 0.001, LAYER_Z + 0.001, z).mul(printed);
    const foil = smoothstep(0.0034, 0.0016, abs(z.sub(LAYER_Z - 0.0042))).mul(printed);
    const seams = sin(z.mul(520)).mul(0.5).add(0.5).mul(detailFade(fp, 90));
    const core = mix(vec3(0.055, 0.06, 0.07), vec3(0.16, 0.165, 0.18), seams).add(metal.mul(0.12));
    // the edge of a lit pane carries the colours of what is printed under it
    const lit = mix(vec3(0.42, 0.62, 0.58), picture.mul(1.5).add(0.05), 0.72);
    const strata = mix(mix(core, vec3(0.66, 0.48, 0.25), foil), lit, glassy);

    /* ── putting the sides together ── */
    const grip = smoothstep(0.036, 0.03, abs(z));
    const wall = metal.mul(mix(float(1), float(0.4), grip));
    const albedo = print.mul(isFront).add(mix(metal, seal, onPlate).mul(isBack)).add(wall.mul(isOutline)).add(strata.mul(isCut)).toVar();
    const isMetal = float(1).sub(printed).mul(isFront)
      .add(float(1).sub(onPlate).add(0.25).min(1).mul(isBack))
      .add(isOutline)
      .add(float(1).sub(glassy).mul(isCut)).toVar();

    /* ── the edges: a chamfer that takes the light, the slab's own always, the cut's once it has opened ── */
    const onFace = isFront.add(isBack);
    const ownEdge = smoothstep(max(float(0.028), fp.mul(1.35)), 0, shore.z).toVar();
    const cutEdge = smoothstep(max(float(0.013), fp.mul(1.35)), 0, rim.z).mul(rim.w).mul(open).toVar();
    const bevel = max(ownEdge, cutEdge).mul(onFace).toVar();
    const outward = mix(shore.xy, rim.xy, step(ownEdge, cutEdge));
    const reliefN = bump.rg.mul(2).sub(1).mul(inWindow).mul(solid).mul(isFront).mul(0.85);
    const facing = varying(attribute('normal', 'vec3')) as unknown as V3;
    const flatN = facing.add(vec3(outward.mul(bevel.mul(1.1)), 0));
    const local = normalize(flatN.add(vec3(reliefN, 0)));
    m.normalNode = transformNormalToView(turn(q, local as unknown as V3).normalize());
    m.clearcoatNormalNode = transformNormalToView(turn(q, normalize(flatN) as unknown as V3).normalize());

    /* ── rime, ink ── */
    const frost = max(this.frost, mood.x).toVar();
    const ink = max(this.ink, mood.y).toVar();
    const crystals = mx_noise_float(p.mul(vec3(13, 13, 9))).mul(0.5).add(0.5).mul(0.7)
      .add(abs(mx_noise_float(p.mul(vec3(46, 46, 30)))).mul(0.45)).toVar();
    const rime = smoothstep(float(1.02).sub(frost.mul(1.15)), float(1.3).sub(frost.mul(1.15)), crystals.add(bevel.mul(0.35)));
    const frosted = mix(albedo, mix(vec3(0.5, 0.68, 0.82), vec3(0.9, 0.96, 1), crystals), rime.mul(0.88));
    const body = mix(frosted, vec3(0.006, 0.006, 0.009), ink);

    /* ── burning away: the print chars, a line of embers eats it, then there is nothing ── */
    const grain = mx_noise_float(p.mul(vec3(7, 7, 5))).mul(0.5).add(0.5).mul(0.78)
      .add(mx_noise_float(p.mul(27)).mul(0.5).add(0.5).mul(0.22)).toVar();
    const left = grain.sub(gone.mul(1.12).sub(0.06)).toVar();
    // (the pieces of a mythic fill the steps of its corners: there is nothing there either)
    const nook = abs(p.xy).sub(vec2(0.5, 0.8)).add(this.notch).sub(1e-4);
    const whole = min(nook.x, nook.y).lessThanEqual(0).or(max(nook.x, nook.y).lessThanEqual(this.notch.mul(0.5)));
    m.maskNode = left.greaterThan(0).and(whole) as unknown as THREE.Node<'bool'>;
    const burning = step(0.001, gone);
    const char = mix(float(1), smoothstep(0.02, 0.26, left), burning);
    const ember = smoothstep(0.085, 0.0, left).mul(burning);

    const lamp = float(1).sub(this.dim.mul(0.75));
    const dark = float(1).sub(flash);
    const worn = max(ownEdge.mul(float(1).sub(glass.mul(0.94))), cutEdge).mul(onFace);
    m.colorNode = mix(body, this.arris, worn.mul(isMetal).mul(0.5)).mul(char).mul(lamp).mul(dark);
    m.metalnessNode = mix(float(0), this.alloy.z, isMetal).mul(float(1).sub(rime)).mul(float(1).sub(ink));
    m.roughnessNode = mix(mix(float(0.58), this.alloy.w, isMetal), float(0.2), bevel)
      .add(glassy.mul(isCut).mul(-0.42)).add(rime.mul(0.3)).add(ink.mul(-0.4)).clamp(0.08, 0.9);
    // the crystal: quiet while the slab is whole, as on the real one; loose, every piece flashes as it turns
    m.clearcoatNode = mix(float(0.16), float(1), max(open, ink)).mul(float(1).sub(isMetal.mul(0.55))).mul(float(1).sub(rime.mul(0.8)));
    m.clearcoatRoughnessNode = float(0.07);
    const map = studioMap();
    if (map) m.envNode = (pmremTexture(map) as unknown as V3).mul(0.85 / ENV_INTENSITY);

    /* ── its own light: the print's faint one, the hot edges, the flash ── */
    const own0 = picture.mul(inWindow).mul(this.glowing.mul(0.12).add(max(this.glowing.sub(1), 0).mul(0.45)))
      .add(label.mul(inPlaque).mul(0.24)).add(strip.mul(inFooter).mul(0.3)).mul(isFront)
      .add(seal.mul(onPlate).mul(0.24).mul(isBack))
      .add(lit.mul(glassy).mul(isCut).mul(0.42))
      .mul(char).mul(lamp).mul(float(1).sub(ink)).mul(dark);
    const near = exp(rim.z.div(-0.013)).mul(rim.w).mul(onFace).add(isCut.mul(0.7));
    const line = exp(rim.z.div(fp.mul(1.2).max(0.0045)).negate()).mul(rim.w).mul(onFace).add(isCut.mul(exp(z.sub(0.02).abs().div(-0.03)).mul(0.6)));
    const molten = this.hot.mul(near.mul(heat).mul(1.7)).add(mix(this.hot, vec3(1, 0.95, 0.86), 0.7).mul(line.mul(heat).mul(heat).mul(4)));
    const edgeOn = float(1).sub(abs(local.dot(eye))).pow(2);
    const all = this.glow.mul(flash.mul(edgeOn.mul(1.6).add(1.1)));
    const given = molten.add(all).add(this.hot.mul(ember.mul(5))).add(vec3(1, 0.93, 0.8).mul(ember.pow(3).mul(2))).toVar();
    m.emissiveNode = own0.add(given).add(vec3(0.35, 0.55, 0.7).mul(rime).mul(0.07));

    // what it mirrors rolls off like the real slab's; only what it gives off may pass white
    const seen = max(output.rgb.sub(given), 0).toVar();
    const lightest = max(max(seen.r, seen.g), seen.b);
    const over = max(lightest.sub(0.82), 0);
    const mapped = min(lightest, 0.82).add(over.mul(0.5).div(over.add(0.5)));
    m.outputNode = vec4(seen.mul(mapped.div(lightest.max(1e-5))).add(given), output.a);
    renews(m, this.changing as unknown as F);
    return m;
  }

  dispose(): void {
    this.undress(true);
    this.mesh.removeFromParent();
    (this.mesh.material as THREE.Material).dispose();
    for (const t of this.rests) t.dispose();
  }
}

/** True once a slab's relief has arrived (a flat stand-in has none). */
export const hasRelief = (slab: Slab): boolean => slab.depthNode.value !== flatDepthTexture();
