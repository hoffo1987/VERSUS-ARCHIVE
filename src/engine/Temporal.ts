import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  OnAfterRenderPipeline,
  OnBeforeRenderPipeline,
  abs,
  context,
  convertToTexture,
  dot,
  exp,
  float,
  floor,
  int,
  interleavedGradientNoise,
  ivec2,
  length,
  max,
  min,
  mix,
  outputStruct,
  passTexture,
  perspectiveDepthToViewZ,
  property,
  rtt,
  screenCoordinate,
  screenSize,
  smoothstep,
  sqrt,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
  vec4,
  velocity,
} from 'three/tsl';
import { computeHaltonOffsets } from 'three/addons/tsl/utils/TAAUtils.js';

/**
 * Temporal anti-aliasing with upscaling, and motion blur, for the computer's frame (phones keep MSAA: see
 * `RendererManager`).
 *
 * The scene pass renders without MSAA, smaller than the screen when the machine needs it, and writes, beside the
 * colour, how far every solid surface moved on screen since the last frame (`velocityOut`). The camera moves by a
 * sub-pixel each frame and `TemporalAA` gathers the frames, along that motion, into an image of the screen's own
 * size: engravings, rails and slab bevels resolve finer than four MSAA samples did, the specular crawl on the
 * brushed metals settles, and the detail drawn by shaders (portraits, kintsugi, the board's print), which MSAA
 * never touched, is anti-aliased too. Then a short shutter (`trail`) blurs along the same motion: a slab in flight,
 * the clash, the dolly, the shake.
 */

/** Exposure of the virtual shutter, seconds: half a 60 Hz frame (180°), the same blur at any frame rate. */
const SHUTTER = 1 / 120;
/** Longest trail, in pixels of the frame. */
const MAX_TRAIL_PX = 40;
/** Below this length (pixels) a pixel is left alone: no taps spent on what does not move. */
const MIN_TRAIL_PX = 0.75;
/** A jump longer than this (fraction of the frame, in one frame) is no motion: an object put somewhere else. */
const JUMP = 0.2;
/** Pairs of taps along a trail, one either side of the pixel. */
const PAIRS = 8;
/** Side of a tile, in pixels: half the longest trail, so a trail never reaches past the next tile. */
const TILE = MAX_TRAIL_PX / 2;
/** Motion samples along the side of a tile. */
const TILE_TAPS = 8;

/** How many frames a settled pixel is the average of. */
const SETTLED = 28;
/** The camera's sub-pixel moves: a low-discrepancy walk over one pixel of the scene, the same every 32 frames. */
const JITTER = computeHaltonOffsets(32).map(([x, y]) => [x! - 0.5, y! - 0.5] as const);
/** Fall-off of the reconstruction filter: a gaussian over the distance, in pixels of the screen, to each sample. */
const FILTER = 2.29;
/** Ceiling of the scene's light entering the history (`HDR_CEIL` of the post chain). */
const CEIL = 64;

/** A camera move larger than this in one frame is a cut: world units, degrees of turn, degrees of field of view. */
const CUT_MOVE = 1.1;
const CUT_TURN = 14;
const CUT_FOV = 6;

type Built = { material: THREE.Material };
// a parameterless Fn is called with the node builder of the material being compiled
const perMaterial = Fn as unknown as (build: (b: Built) => THREE.Node) => () => THREE.Node;

type Float = THREE.Node<'float'>;

const RENEWED = 'renewed';
/** `share` (0..1, per pixel) of what `material` shows is new this frame: no history for it. */
export function renews(material: THREE.Material, share: Float): void {
  material.userData[RENEWED] = share;
}

/**
 * `root` shows again where it was not last seen. three keeps the place of a mesh from the last time it was drawn: without
 * this, all the way it made while it was hidden would be the motion of one frame.
 */
export function standsStill(root: THREE.Object3D): void {
  root.updateWorldMatrix(true, true);
  const moved = velocity as unknown as { updateAfter(frame: { object: THREE.Object3D }): void };
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) moved.updateAfter({ object: o });
  });
}

/**
 * The velocity attachment of a scene pass: screen motion (NDC, this frame minus the last) of solid materials.
 * Blended draws (glass, haze, light cones, particles) have no motion to give: a pixel keeps that of the solid
 * behind it (`velocityBlend`).
 *
 * The third channel is what motion cannot tell: how much of what the pixel shows is new (0..1). A display that
 * turns to its next words stands still, and so does what a splinter of glass passes in front of: the old sight
 * would linger in the history. Their materials say so with `renews`; the blended ones add it to what is behind.
 */
export const velocityOut = perMaterial((b) => {
  const renewed = (b.material.userData[RENEWED] as Float | undefined) ?? float(0);
  return b.material.transparent ? vec4(0, 0, renewed, 0) : vec4(velocity as unknown as THREE.Node<'vec2'>, renewed, 1);
});
/** A solid draw replaces what is there, a blended one (alpha 0) is added to it. */
export const velocityBlend = (): THREE.BlendMode => {
  const blend = new THREE.BlendMode(THREE.CustomBlending);
  blend.blendSrc = THREE.OneFactor;
  blend.blendDst = THREE.OneMinusSrcAlphaFactor;
  return blend;
};

type V2 = THREE.Node<'vec2'>;
type V3 = THREE.Node<'vec3'>;
type V4 = THREE.Node<'vec4'>;

/**
 * A texture read through a Catmull-Rom filter, in five bilinear taps (the four corner taps of the 4×4 kernel
 * dropped, their weight given back). Bilinear reprojection softens the history a little more every frame the
 * camera moves by a fraction of a pixel, and the rig's camera always does (breathing, parallax): this one keeps
 * it sharp.
 */
function catmullRom(tex: THREE.TextureNode, at: V2, size: V2): V4 {
  const pos = at.mul(size);
  const t1 = floor(pos.sub(0.5)).add(0.5);
  const f = pos.sub(t1);
  const w0 = f.mul(f.mul(f.mul(-0.5).add(1)).sub(0.5));
  const w1 = f.mul(f).mul(f.mul(1.5).sub(2.5)).add(1);
  const w2 = f.mul(f.mul(f.mul(-1.5).add(2)).add(0.5));
  const w3 = f.mul(f).mul(f.mul(0.5).sub(0.5));
  const w12 = w1.add(w2);
  const t0 = t1.sub(1).div(size);
  const t3 = t1.add(2).div(size);
  const t12 = t1.add(w2.div(w12)).div(size);
  const tap = (x: Float, y: Float, w: Float) => tex.sample(vec2(x, y)).mul(w);
  const wa = w12.x.mul(w0.y);
  const wb = w0.x.mul(w12.y);
  const wc = w12.x.mul(w12.y);
  const wd = w3.x.mul(w12.y);
  const we = w12.x.mul(w3.y);
  const sum = tap(t12.x, t0.y, wa).add(tap(t0.x, t12.y, wb)).add(tap(t12.x, t12.y, wc)).add(tap(t3.x, t12.y, wd)).add(tap(t12.x, t3.y, we));
  return sum.div(wa.add(wb).add(wc).add(wd).add(we)) as V4;
}

const peak = (c: V3): Float => max(c.r, max(c.g, c.b)) as Float;
/**
 * Scene light → the space the history lives in: folded into 0..1 by its brightest channel (Karis 2014), then
 * luma / chroma. One glint of 60 among the samples of a pixel would outweigh all the others: averaged as light, the
 * pixel (and its bloom) blinks each time the jitter finds it.
 */
const fold = (c: V3): V3 => {
  const k = c.div(peak(c).add(1)).toVar();
  return vec3(k.r.mul(0.25).add(k.g.mul(0.5)).add(k.b.mul(0.25)), k.r.sub(k.b).mul(0.5), k.g.mul(0.5).sub(k.r.add(k.b).mul(0.25))) as V3;
};
const unfold = (k: V3): V3 => {
  const t = k.x.sub(k.z);
  const c = max(vec3(t.add(k.y), k.x.add(k.z), t.sub(k.y)), vec3(0)).toVar();
  return c.div(max(float(1).sub(peak(c as V3)), float(1 / (CEIL + 1)))) as V3;
};

type Target = THREE.TextureNode & { renderTarget?: THREE.RenderTarget; passNode?: { renderTarget: THREE.RenderTarget }; isRTTNode?: boolean };
const size2 = new THREE.Vector2();

/**
 * Temporal anti-aliasing with upscaling: one image of the screen's size out of many smaller, jittered frames.
 *
 * Each pixel of the screen weighs the nine samples nearest to it by their true distance (the jitter is known), and
 * joins them to its history, read where the surface was a frame ago (`catmullRom`). What it keeps, per pixel:
 *  - the colour, folded (`fold`), and how many frames it is the average of: a pixel just uncovered averages its
 *    first frames evenly, so it is clean in a few of them;
 *  - the mean and the variance of its neighbourhood's brightness over time, the farthest surface around it, and how
 *    recently something moved or changed there.
 *
 * The last part is what keeps a still image still. The usual test, history clipped to what the 3×3 samples of this
 * frame show, throws a line thinner than a pixel away each time the jitter misses it, and takes it back when the
 * jitter finds it again: rails, engravings and bevels shimmer for ever on a table nobody touches. Here the history
 * may range over what the neighbourhood has shown lately, so it settles and stays. Where something moves, or the
 * light changes by more than the pixel's own flicker, the usual test comes back within the frame: no ghosts. What
 * tells the two apart is the way back: a line the jitter misses returns, a light that fades does not.
 *
 * The jitter goes on top of the camera's own view offset (the rig's lens shift, `CameraRig`). `restart()` drops the
 * history at a cut, so a new shot never inherits a ghost of the last one.
 */
export class TemporalAA extends THREE.Node {
  readonly beauty: Target;
  /** The resolved frame, of the renderer's drawing-buffer size. Its alpha is the distance to the surface shown. */
  readonly frame: THREE.TextureNode;
  /** The same frame for what is drawn before it: there it still holds the previous one, free of jitter. */
  readonly last: THREE.TextureNode;
  private readonly depth: THREE.TextureNode;
  private readonly motion: THREE.TextureNode;
  private readonly camera: THREE.PerspectiveCamera;
  /** [0] the frame, [1] the folded colour and its age, [2] what is known of the pixel over time */
  private resolved = new THREE.RenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType, count: 3 });
  private history: THREE.RenderTarget;
  private readonly lastColour: THREE.TextureNode;
  private readonly lastKnown: THREE.TextureNode;
  private readonly material = new THREE.NodeMaterial();
  private readonly quad = new THREE.QuadMesh(this.material);
  private kept: { view: THREE.PerspectiveCamera['view']; aspect: number } | null = null;
  private step = 0;
  private fresh = true;
  /** 1 on the first frame of a history: every pixel starts anew */
  private readonly first = uniform(1);
  /** Optional sharp foreground. x is its back plane, y the furthest edge
   * sample for the lens. With both zero, keep the filtered depth. */
  readonly foreground = uniform(new THREE.Vector2());
  private readonly jitter = uniform(new THREE.Vector2());
  private readonly outSize = uniform(new THREE.Vector2(1, 1));
  private readonly nearFar = uniform(new THREE.Vector2());
  /** clip → view of the last frame, and its view → the view of this one */
  private readonly lastUnproject = uniform(new THREE.Matrix4());
  private readonly lastToNow = uniform(new THREE.Matrix4());
  private readonly unjittered = new THREE.Matrix4();
  private readonly world = new THREE.Matrix4();
  private readonly unproject = new THREE.Matrix4();
  private rendererState: ReturnType<typeof THREE.RendererUtils.resetRendererState> | undefined;

  constructor(
    beauty: THREE.Node, depth: THREE.TextureNode, motion: THREE.TextureNode, camera: THREE.PerspectiveCamera,
    private readonly swapHistory = false, private readonly shareFrame = false,
  ) {
    super('vec4');
    this.beauty = convertToTexture(beauty, null, null, { depthBuffer: false }) as Target;
    this.depth = depth;
    this.motion = motion;
    this.camera = camera;
    this.updateBeforeType = THREE.NodeUpdateType.FRAME;
    ['frame', 'colour', 'stats'].forEach((n, i) => (this.resolved.textures[i]!.name = `TemporalAA.${n}`));
    // Two complete MRTs allow last frame's colour and statistics to stay in place.
    // On constrained devices keep the smaller, two-texture history instead.
    const offset = swapHistory ? 1 : 0;
    this.history = new THREE.RenderTarget(1, 1, { depthBuffer: false, type: THREE.HalfFloatType, count: 2 + offset });
    // SSR reads the previous image before the resolve begins. Only colour
    // history and statistics are read DURING the resolve, so both MRTs can
    // write the same full-resolution image without a read/write hazard.
    if (shareFrame && swapHistory) this.history.texture = this.resolved.texture;
    ['colour', 'stats'].forEach((n, i) => (this.history.textures[i + offset]!.name = `TemporalAA.last.${n}`));
    this.lastColour = texture(this.history.textures[offset]!);
    this.lastKnown = texture(this.history.textures[offset + 1]!);
    this.material.name = this.quad.name = 'TemporalAA';
    const link = passTexture as unknown as (owner: THREE.Node, texture: THREE.Texture) => THREE.TextureNode;
    this.frame = link(this, this.resolved.textures[0]!);
    this.last = texture((swapHistory ? this.history : this.resolved).textures[0]!);
  }

  /** Drops the history: the next frame starts a new one (a cut). */
  restart(): void {
    // A failed warm-up draw may have skipped the pipeline's after callback.
    if (this.kept) this.lower();
    this.fresh = true;
  }

  /** Frees the history while the graph is not drawn; the next frame drawn with it starts a new one. */
  release(): void {
    this.resolved.setSize(1, 1);
    this.history.setSize(1, 1);
  }

  override dispose(): void {
    super.dispose();
    this.resolved.dispose();
    this.history.dispose();
    this.material.dispose();
  }

  /** Before the frame: the velocities keep the camera as the rig left it, the scene is drawn through the jitter. */
  private aim(): void {
    const cam = this.camera;
    const { width, height } = this.source;
    cam.updateProjectionMatrix();
    this.unjittered.copy(cam.projectionMatrix);
    velocity.setProjectionMatrix(this.unjittered);
    const own = cam.view?.enabled ? { ...cam.view } : null;
    const aspect = cam.aspect;
    this.kept = { view: own, aspect };
    const [x, y] = JITTER[this.step]!;
    this.jitter.value.set(x, y);
    const shiftX = own ? (own.offsetX / own.fullWidth) * width : 0;
    const shiftY = own ? (own.offsetY / own.fullHeight) * height : 0;
    cam.setViewOffset(width, height, x + shiftX, y + shiftY, width, height);
    // setViewOffset() sets the aspect from the full size: keep the viewport's
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
  }

  private lower(): void {
    const k = this.kept;
    if (!k) return;
    this.kept = null;
    const cam = this.camera;
    cam.clearViewOffset();
    velocity.setProjectionMatrix(null);
    if (k.view) cam.setViewOffset(k.view.fullWidth, k.view.fullHeight, k.view.offsetX, k.view.offsetY, k.view.width, k.view.height);
    cam.aspect = k.aspect;
    cam.updateProjectionMatrix();
    this.step = (this.step + 1) % JITTER.length;
  }

  /**
   * Lets a pass of the pipeline see through the camera as the rig left it, not through the jitter. For what feeds the
   * frame from a coarser grid (reflections, occlusion): there a sub-pixel shift means a thin light hit or missed.
   */
  steady(node: THREE.Node): void {
    const pass = node as unknown as { updateBefore(frame: THREE.NodeFrame): unknown };
    const draw = pass.updateBefore.bind(pass);
    const jittered = new THREE.Matrix4();
    pass.updateBefore = (frame) => {
      const { projectionMatrix: to, projectionMatrixInverse: from } = this.camera;
      if (!this.kept) return draw(frame);
      jittered.copy(to);
      from.copy(to.copy(this.unjittered)).invert();
      const drawn = draw(frame);
      from.copy(to.copy(jittered)).invert();
      return drawn;
    };
  }

  /** The target the scene is drawn in. */
  private get source(): THREE.RenderTarget {
    return (this.beauty.isRTTNode ? this.beauty.renderTarget : this.beauty.passNode?.renderTarget) as THREE.RenderTarget;
  }

  override updateBefore(frame: THREE.NodeFrame): undefined {
    const renderer = frame.renderer!;
    const cam = this.camera;
    this.nearFar.value.set(cam.near, cam.far);
    this.lastUnproject.value.copy(this.unproject);
    this.lastToNow.value.multiplyMatrices(cam.matrixWorldInverse, this.world);
    this.world.copy(cam.matrixWorld);
    this.unproject.copy(this.unjittered).invert();

    const { width, height } = renderer.getDrawingBufferSize(size2);
    const resized = this.history.width !== width || this.history.height !== height;
    this.first.value = this.fresh || resized ? 1 : 0;
    this.fresh = false;
    this.outSize.value.set(width, height);
    this.resolved.setSize(width, height);
    this.history.setSize(width, height);
    if (resized && this.shareFrame && this.swapHistory) {
      // Initializing a target in r187 marks all its attachments as updated.
      // Allocate both before the first render pass caches a view of the shared one.
      renderer.initRenderTarget(this.history);
      renderer.initRenderTarget(this.resolved);
    }

    this.rendererState = THREE.RendererUtils.resetRendererState(renderer, this.rendererState as never);
    renderer.setRenderTarget(this.resolved);
    this.quad.render(renderer);
    renderer.setRenderTarget(null);
    if (this.swapHistory) {
      // SSR has already sampled the previous frame. Publish the new image to the
      // downstream passes, then keep the other target free for the next resolve.
      const written = this.resolved;
      this.resolved = this.history;
      this.history = written;
      this.frame.value = this.last.value = written.textures[0]!;
      this.lastColour.value = written.textures[1]!;
      this.lastKnown.value = written.textures[2]!;
    } else {
      renderer.copyTextureToTexture(this.resolved.textures[1]!, this.history.textures[0]!);
      renderer.copyTextureToTexture(this.resolved.textures[2]!, this.history.textures[1]!);
    }
    THREE.RendererUtils.restoreRendererState(renderer, this.rendererState);
    return undefined;
  }

  override setup(builder: THREE.NodeBuilder): THREE.Node {
    for (const n of [this.depth, this.motion, this.beauty]) (n as unknown as { build(b: THREE.NodeBuilder): void }).build(builder);
    const pipeline = (builder as unknown as { renderPipeline?: unknown }).renderPipeline;
    const state = (builder.context as unknown as { renderPipelineState: { viewOffsetOwner?: unknown } }).renderPipelineState;
    if (pipeline && !state.viewOffsetOwner) {
      state.viewOffsetOwner = this;
      OnBeforeRenderPipeline(() => this.aim());
      OnAfterRenderPipeline(() => this.lower());
    }
    const out = [property('vec4'), property('vec4'), property('vec4')] as const;
    this.material.contextNode = context((builder as unknown as { getSharedContext(): never }).getSharedContext());
    this.material.colorNode = this.resolve(out);
    this.material.outputNode = outputStruct(...out);
    return this.frame;
  }

  private resolve([shown, kept, known]: readonly [V4, V4, V4]): V4 {
    const { beauty, depth, motion, jitter, outSize, nearFar } = this;
    const { lastColour, lastKnown } = this;
    const distance = (z: Float): Float => perspectiveDepthToViewZ(z, nearFar.x, nearFar.y).negate() as Float;

    return Fn(() => {
      const at = uv();
      const inSize = vec2(beauty.size(int(0)) as THREE.Node<'ivec2'>).toVar();
      const here = at.mul(inSize).toVar();
      // texel (i, j) of the scene was drawn at (i + ½, j + ½) + jitter: the one nearest to this pixel
      const centre = here.sub(0.5).sub(jitter).round().toVar();
      // the filter narrows as the screen outgrows the scene: detail between its samples comes from the jitter
      const sharp = outSize.x.div(inSize.x).pow2().mul(FILTER).toVar();

      const sum = vec3(0).toVar();
      const weights = float(0).toVar();
      const m1 = vec3(0).toVar();
      const m2 = vec3(0).toVar();
      const nearZ = float(2).toVar();
      const farZ = float(-1).toVar();
      const nearTexel = centre.toVar();
      const deep = float(0).toVar();
      for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++) {
          const texel = centre.add(vec2(x, y)).clamp(vec2(0), inSize.sub(1)).toVar();
          const z = depth.load(ivec2(texel)).r.toVar();
          If(z.lessThan(nearZ), () => {
            nearZ.assign(z);
            nearTexel.assign(texel);
          });
          farZ.assign(max(farZ, z));
          // (max and min return their number operand when the other is not one)
          const c = fold(min(max(beauty.load(ivec2(texel)).rgb, vec3(0)), vec3(CEIL)) as V3).toVar();
          const d = here.sub(centre.add(vec2(x, y)).add(0.5).add(jitter)).toVar();
          const w = exp(dot(d, d).mul(sharp).negate()).toVar();
          sum.addAssign(c.mul(w));
          weights.addAssign(w);
          deep.addAssign(distance(z as Float).mul(w));
          m1.addAssign(c);
          m2.addAssign(c.mul(c));
        }
      const colour = sum.div(max(weights, float(1e-5))).toVar();
      const mean = m1.div(9).toVar();
      const spread = sqrt(max(m2.div(9).sub(mean.mul(mean)), vec3(0))).toVar();

      // ── where this pixel was a frame ago (the surface in front carries its edge with it)
      const told = motion.load(ivec2(nearTexel)).toVar();
      // at a cut a surface can cross the plane of the last camera, and there its motion has no end: infinite in the
      // attachment. Past the width of the screen it only says «from outside»
      const follows = abs(told.xy).lessThanEqual(vec2(2)).all();
      const step = follows.select(told.xy.mul(vec2(0.5, -0.5)), vec2(2)).toVar();
      const back = at.sub(step).toVar();
      const speed = length(step.mul(outSize)).toVar();
      const past = catmullRom(lastColour, back, outSize).toVar();
      const was = lastKnown.sample(back).toVar();

      // ── new here: off screen before, or all that stood around this pixel was nearer. The slack grows with the
      //    pixel's own motion (a slab flying away from the lens)
      const onScreen = back.greaterThanEqual(vec2(0)).all().and(back.lessThanEqual(vec2(1)).all());
      const ray = this.lastUnproject.mul(vec4(back.mul(vec2(2, -2)).add(vec2(-1, 1)), 1, 1)).toVar();
      const behind = this.lastToNow.mul(vec4(ray.xyz.div(ray.z.negate()).mul(was.z), 1)).z.negate();
      const near = distance(nearZ as Float).toVar();
      const uncovered = near.sub(behind).greaterThan(near.mul(speed.mul(0.0015).add(0.01)));
      const valid = onScreen.and(uncovered.not()).and(this.first.lessThan(0.5)).select(float(1), float(0)).toVar();

      // ── how alive the pixel is: it moves, it was just uncovered, its surface says it shows something new, or its
      //    light changed by more than its flicker
      const moved = mean.x.sub(was.x).toVar();
      // (the sign of the variance is the way the light went last: never filtered, or opposite signs cancel out)
      const swing = lastKnown.load(ivec2(back.clamp(vec2(0), vec2(1)).mul(outSize.sub(1)).round())).y.toVar();
      const flicker = sqrt(abs(swing)).toVar();
      const usual = flicker.mul(2.2).add(0.005).toVar();
      const changed = max(abs(moved).sub(usual).div(usual), told.z).saturate().toVar();
      const moving = smoothstep(0.4, 1.6, speed).toVar();
      const alive = max(max(moving, changed), max(was.w.mul(0.9), valid.oneMinus())).toVar();

      // ── the history, clipped to what the neighbourhood shows now and, where all has been calm for a while, has
      //    shown lately (any sooner, the outline of a slab that flew by would linger as a string of ghosts)
      const haste = speed.div(128).saturate().toVar();
      const loose = mix(float(0.6), float(1.15), haste.oneMinus().pow2()).toVar();
      const half = spread.mul(loose).add(1e-4).toVar();
      const calm = alive.oneMinus().pow(3).toVar();
      const lo = mix(mean.x.sub(half.x), min(mean.x.sub(half.x), was.x.sub(flicker.mul(0.5))), calm).toVar();
      const hi = mix(mean.x.add(half.x), max(mean.x.add(half.x), was.x.add(flicker.mul(0.5))), calm).toVar();
      const middle = vec3(lo.add(hi).mul(0.5), mean.yz).toVar();
      const reach = hi.sub(lo).mul(0.5).toVar();
      const box = vec3(reach, max(half.yz, vec2(reach.mul(calm)))).toVar();
      const off = past.xyz.sub(middle).toVar();
      const over = abs(off.div(box)).toVar();
      const out = max(over.x, max(over.y, over.z)).toVar();
      const trusted = middle.add(off.div(max(out, float(1)))).toVar();

      // ── an even average while the history is young, then the settled one; shorter the faster the pixel moves.
      //    A pixel with no sample near it this frame leans on its history
      const share = weights.mul(sharp.div(Math.PI)).min(1.5).toVar();
      const age = min(past.w.max(0), float(1).div(haste.add(1 / SETTLED))).mul(valid).mul(changed.oneMinus()).toVar();
      const total = age.add(share).toVar();
      const result = mix(trusted, colour, share.div(total)).toVar();
      // A subpixel strand and the sky can share this footprint. Protect
      // the strand from the far circle of confusion without dilating its
      // silhouette in colour, motion or the disocclusion history.
      const distanceToScene = deep.div(max(weights, float(1e-5)));
      const inFocus = near.lessThan(this.foreground.x);
      const edgeDepth = inFocus.select(min(distanceToScene, this.foreground.y), distanceToScene);
      shown.assign(vec4(unfold(result as V3), edgeDepth));
      kept.assign(vec4(result, total));

      // ── brightness over time: mean, variance (within a neighbourhood and from frame to frame). What is alive
      //    forgets the past at once: a pixel keeps no memory of the slab that crossed it. But a still one remembers
      //    by how much it jumped: a line thinner than a pixel comes and goes, and the next time it is no news. Only
      //    a jump back counts: a light that fades goes one way, and what it leaves behind would be taken for flicker
      const pace = max(max(valid.oneMinus(), changed), alive.mul(alive).max(0.15)).toVar();
      const still = moving.oneMinus().mul(valid).mul(told.z.saturate().oneMinus());
      const jump = moved
        .mul(moved)
        .mul(max(pace.mul(pace.oneMinus()), still.mul(0.5)))
        .mul(moved.mul(swing).lessThan(0).select(float(1), float(0)));
      known.assign(
        vec4(
          mix(was.x, mean.x, pace),
          mix(abs(swing), spread.x.mul(spread.x), pace).add(jump).max(1e-6).mul(moved.lessThan(0).select(float(-1), float(1))),
          distance(farZ as Float),
          alive,
        ),
      );
      return vec4(0);
    })() as V4;
  }
}

/**
 * The shutter: how long the trail of a frame's motion is, from the time the frame covers, and where the camera cut.
 * `frame()` runs once per frame, before it is drawn.
 */
export class Shutter {
  /** frame motion → trail */
  readonly scale = uniform(0);
  /** shifts the dither of the trails from frame to frame, so its pattern never stands still to be seen */
  readonly turn = uniform(0);
  /** 0 turns the blur off, 1 is the shutter as it is */
  strength = 1;
  private primed = false;
  private readonly pos = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private fov = 0;
  private readonly p = new THREE.Vector3();
  private readonly d = new THREE.Vector3();

  /**
   * `ms`: what the frame's motion took, from animation frame to animation frame (the clock the scene moves by: at
   * the moment of drawing it would carry the jitter of the frame's own work). True when the camera cut since then.
   */
  frame(camera: THREE.PerspectiveCamera, ms: number): boolean {
    const dt = Math.min(0.5, Math.max(1 / 240, ms / 1000));
    camera.getWorldPosition(this.p);
    camera.getWorldDirection(this.d);
    const cut =
      this.primed &&
      (this.p.distanceTo(this.pos) > CUT_MOVE || THREE.MathUtils.radToDeg(this.d.angleTo(this.dir)) > CUT_TURN || Math.abs(camera.fov - this.fov) > CUT_FOV);
    this.pos.copy(this.p);
    this.dir.copy(this.d);
    this.fov = camera.fov;
    this.primed = true;
    this.turn.value = (this.turn.value + 5.588238) % 64;
    this.scale.value = cut ? 0 : (this.strength * SHUTTER) / dt;
    return cut;
  }
}

/**
 * Motion blur, gathered in two steps (McGuire et al. 2012, with Jimenez's 2014 weights). A pixel of the table
 * beside a flying slab does not move, yet the slab sweeps over it while the shutter is open: gathering along the
 * pixel's own motion alone would cut the trail dead at the slab's edge.
 *  - `fastest`: the longest trail in each tile of the frame, then among the tile and its eight neighbours: what
 *    could reach a pixel;
 *  - each pixel gathers along that trail, in pairs of taps either side of it. A tap in front counts as far as its
 *    own trail reaches the pixel, a tap behind as far as the pixel's does, and what neither covers stays the
 *    pixel's own colour. Where a moving edge hides what is behind it, the tap across the pixel stands in for it.
 * What jumped rather than moved keeps no trail; where nothing is drawn the attachment is cleared to zero.
 */
export function trail(
  color: THREE.TextureNode,
  motion: THREE.TextureNode,
  depth: THREE.TextureNode,
  camera: THREE.PerspectiveCamera,
  shutter: Shutter,
): { frame: THREE.Node<'vec4'>; targets: THREE.RenderTarget[]; setScale(scale: number): void } {
  const sizeOf = (t: THREE.TextureNode) => vec2(t.size(int(0)) as THREE.Node<'ivec2'>);
  /** the trail of a motion sample, in pixels of the frame, end to end (NDC → pixels, y down) */
  const trailOf = (sample: THREE.Node<'vec2'>, size: THREE.Node<'vec2'>): THREE.Node<'vec2'> => {
    const step = sample.mul(vec2(0.5, -0.5));
    const px = step.mul(size).mul(shutter.scale);
    const len = length(px);
    const kept = px.mul(min(float(1), float(MAX_TRAIL_PX).div(max(len, float(1e-4)))));
    return length(step).lessThan(JUMP).select(kept, vec2(0)) as THREE.Node<'vec2'>;
  };
  const small = { resolutionScale: 1 / TILE, type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false } as const;

  const tiles = rtt(
    Fn(() => {
      const size = sizeOf(motion);
      // (the frame need not be a whole number of tiles: they stretch to cover it)
      const side = size.div(screenSize);
      const corner = screenCoordinate.xy.floor().mul(side);
      const pace = side.div(TILE_TAPS);
      const best = vec2(0).toVar();
      Loop(TILE_TAPS * TILE_TAPS, ({ i }) => {
        const cell = vec2(float(i.mod(TILE_TAPS)), float(i.div(TILE_TAPS)));
        const v = trailOf(motion.load(ivec2(corner.add(cell.add(0.5).mul(pace)))).xy, size).toVar();
        If(dot(v, v).greaterThan(dot(best, best)), () => {
          best.assign(v);
        });
      });
      return vec4(best, 0, 1);
    })(),
    null,
    null,
    small,
  );
  tiles.name = 'trailTiles';

  const fastest = rtt(
    Fn(() => {
      const last = sizeOf(tiles).sub(1);
      const best = vec2(0).toVar();
      for (let y = -1; y <= 1; y++)
        for (let x = -1; x <= 1; x++) {
          const v = tiles.load(ivec2(screenCoordinate.xy.floor().add(vec2(x, y)).clamp(vec2(0), last))).xy.toVar();
          If(dot(v, v).greaterThan(dot(best, best)), () => {
          best.assign(v);
        });
        }
      return vec4(best, 0, 1);
    })(),
    null,
    null,
    small,
  );
  fastest.name = 'trailFastest';

  const lens = { near: uniform(camera.near), far: uniform(camera.far) };
  const distance = (d: THREE.Node) => perspectiveDepthToViewZ(d, lens.near, lens.far).negate();

  const frame = Fn(() => {
    const at = uv();
    const size = sizeOf(motion).toVar();
    const here = at.mul(size).toVar();
    const own = color.sample(at).rgb.toVar();
    const out = vec3(own).toVar();
    const reach = fastest.load(ivec2(at.mul(sizeOf(fastest)))).xy.toVar();
    const span = length(reach).toVar();
    If(span.greaterThan(MIN_TRAIL_PX), () => {
      const half = span.mul(0.5);
      const ownDist = distance(depth.load(ivec2(here)).r).toVar();
      const ownTrail = length(trailOf(motion.load(ivec2(here)).xy, size)).mul(0.5).toVar();
      // surfaces within about a hundredth of their distance count as level with each other
      const layer = float(50).div(ownDist).toVar();
      const gap = half.div(PAIRS).toVar();
      // the dither hides the steps between taps: none where they are a pixel apart already
      const dither = interleavedGradientNoise(screenCoordinate.xy.add(shutter.turn)).sub(0.5).mul(smoothstep(float(1), float(2.5), gap)).toVar();
      const acc = vec3(0).toVar();
      const cover = float(0).toVar();
      for (let i = 0; i < PAIRS; i++) {
        const off = dither.add(i + 0.5).div(PAIRS);
        const away = off.mul(half);
        const tap = (side: number) => {
          const p = here.add(reach.mul(off.mul(0.5 * side))).clamp(vec2(0.5), size.sub(0.5));
          const dist = distance(depth.load(ivec2(p)).r).toVar();
          const len = length(trailOf(motion.load(ivec2(p)).xy, size)).mul(0.5).toVar();
          const behind = dist.sub(ownDist).mul(layer).add(0.5).saturate();
          // how far each trail reaches, softened over one gap between taps
          const byOwn = ownTrail.sub(away).div(max(gap, float(1))).add(1).saturate();
          const byTap = len.sub(away).div(max(gap, float(1))).add(1).saturate();
          const w = mix(byTap, byOwn, behind).toVar();
          return { rgb: color.sample(p.div(size)).rgb, dist, len, w };
        };
        const a = tap(1);
        const b = tap(-1);
        // a pair astride a moving edge: the tap behind stands in for what the edge hides on the other side
        const nearer = a.dist.greaterThan(b.dist);
        const faster = b.len.greaterThan(a.len);
        const wa = nearer.and(faster).select(b.w, a.w);
        const wb = nearer.or(faster).select(b.w, a.w);
        acc.addAssign(a.rgb.mul(wa).add(b.rgb.mul(wb)));
        cover.addAssign(wa.add(wb));
      }
      const share = float(1 / (PAIRS * 2));
      out.assign(acc.mul(share).add(own.mul(float(1).sub(cover.mul(share)).max(0))));
    });
    return vec4(out, 1);
  })() as THREE.Node<'vec4'>;

  return {
    frame,
    targets: [tiles.renderTarget!, fastest.renderTarget!],
    setScale(scale) {
      tiles.setResolutionScale(scale / TILE);
      fastest.setResolutionScale(scale / TILE);
    },
  };
}
