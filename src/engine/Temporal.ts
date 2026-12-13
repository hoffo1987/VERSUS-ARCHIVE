import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  convertToTexture,
  float,
  floor,
  int,
  interleavedGradientNoise,
  ivec2,
  length,
  max,
  min,
  mix,
  screenCoordinate,
  texture,
  uniform,
  uv,
  vec2,
  vec4,
  velocity,
} from 'three/tsl';
import TRAANode from 'three/addons/tsl/display/TRAANode.js';
import { clipAABB, flickerReduction, sampleCurrentDepth, samplePreviousDepth } from 'three/addons/tsl/utils/TAAUtils.js';

/**
 * Temporal anti-aliasing and motion blur, for the computer's frame (phones keep MSAA: see `RendererManager`).
 *
 * The scene pass renders without MSAA and writes, beside the colour, how far every solid surface moved on screen
 * since the last frame (`velocityOut`). TRAA moves the camera by a sub-pixel each frame (a Halton sequence) and
 * accumulates the frames along that motion: engravings, rails and slab bevels resolve finer than four MSAA
 * samples did, the specular crawl on the brushed metals settles, and the detail drawn by shaders (portraits,
 * kintsugi, the board's print), which MSAA never touched, is anti-aliased too. Then a short shutter (`trail`)
 * blurs along the same motion: a slab in flight, the clash, the dolly, the shake.
 */

/** Exposure of the virtual shutter, seconds: half a 60 Hz frame (180°), the same blur at any frame rate. */
const SHUTTER = 1 / 120;
/** Longest trail, in pixels of the frame. */
const MAX_TRAIL_PX = 40;
/** Below this length (pixels) a pixel is left alone: no taps spent on what does not move. */
const MIN_TRAIL_PX = 0.75;
/** A jump longer than this (fraction of the frame, in one frame) is no motion: an object put somewhere else. */
const JUMP = 0.2;
/** Taps along a trail. */
const TAPS = 9;

/** A camera move larger than this in one frame is a cut: world units, degrees of turn, degrees of field of view. */
const CUT_MOVE = 1.1;
const CUT_TURN = 14;
const CUT_FOV = 6;

type Built = { material: THREE.Material };
// a parameterless Fn is called with the node builder of the material being compiled
const perMaterial = Fn as unknown as (build: (b: Built) => THREE.Node) => () => THREE.Node;

/**
 * The velocity attachment of a scene pass: screen motion (NDC, this frame minus the last) of solid materials.
 * Blended draws (glass, haze, light cones, particles) write nothing, alpha 0 under the attachment's normal
 * blending (`velocityBlend`): a pixel keeps the motion of the solid behind it.
 */
export const velocityOut = perMaterial((b) => vec4(velocity as unknown as THREE.Node<'vec2'>, 0, b.material.transparent ? 0 : 1));
export const velocityBlend = (): THREE.BlendMode => new THREE.BlendMode(THREE.NormalBlending);

/**
 * A texture read through a Catmull-Rom filter, in five bilinear taps (the four corner taps of the 4×4 kernel
 * dropped, their weight given back). Bilinear reprojection softens the history a little more every frame the
 * camera moves by a fraction of a pixel, and the rig's camera always does (breathing, parallax): this one keeps
 * it sharp.
 */
function catmullRom(tex: THREE.TextureNode, at: THREE.Node<'vec2'>, size: THREE.Node<'vec2'>): THREE.Node<'vec4'> {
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
  const tap = (x: THREE.Node<'float'>, y: THREE.Node<'float'>, w: THREE.Node<'float'>) => tex.sample(vec2(x, y)).mul(w);
  const wa = w12.x.mul(w0.y);
  const wb = w0.x.mul(w12.y);
  const wc = w12.x.mul(w12.y);
  const wd = w3.x.mul(w12.y);
  const we = w12.x.mul(w3.y);
  const sum = tap(t12.x, t0.y, wa).add(tap(t0.x, t12.y, wb)).add(tap(t12.x, t12.y, wc)).add(tap(t3.x, t12.y, wd)).add(tap(t12.x, t3.y, we));
  return max(sum.div(wa.add(wb).add(wc).add(wd).add(we)), vec4(0)) as THREE.Node<'vec4'>;
}

/** What `TemporalAA` reads of three's TRAA (r187). */
interface TRAAInternals {
  setViewOffset(width: number, height: number): void;
  clearViewOffset(): void;
  _historyRenderTarget: THREE.RenderTarget;
  _resolveRenderTarget: THREE.RenderTarget;
  _resolveMaterial: THREE.NodeMaterial;
  _textureNode: THREE.TextureNode;
  _previousDepthNode: THREE.TextureNode;
  _cameraNearFar: THREE.UniformNode<'vec2', THREE.Vector2>;
  _cameraWorldMatrixInverse: THREE.Node;
  _previousCameraWorldMatrix: THREE.Node;
  _previousCameraProjectionMatrixInverse: THREE.Node;
}
const traaBase = TRAANode.prototype as unknown as TRAAInternals;

/**
 * three's TRAA, with three changes:
 *  - the history is read through a Catmull-Rom filter (`catmullRom`), so a camera that never stands quite still
 *    does not blur the frame; the sub-pixel correction, three's remedy for that blur at the price of a weaker
 *    anti-aliasing, is off;
 *  - the jitter goes on top of the camera's own view offset (the rig's lens shift, `CameraRig`): three replaces
 *    the offset with the jitter and clears it after the frame, which would draw every frame unshifted;
 *  - `restart()` drops the history at a cut, so a new shot never inherits a ghost of the last one.
 */
export class TemporalAA extends TRAANode {
  private kept: { view: THREE.PerspectiveCamera['view']; aspect: number } | null = null;
  private fresh = false;

  constructor(beauty: THREE.Node, depth: THREE.TextureNode, motion: THREE.TextureNode, camera: THREE.Camera) {
    super(convertToTexture(beauty), depth, motion, camera);
    this.useSubpixelCorrection = false;
  }

  /** The resolved frame. */
  get frame(): THREE.TextureNode {
    return (this as unknown as TRAAInternals)._textureNode;
  }

  /** Drops the history: the next frame starts a new one (a cut). */
  restart(): void {
    this.fresh = true;
  }

  /** Frees the history while the graph is not drawn; the next frame drawn with it refills it. */
  release(): void {
    const raw = this as unknown as TRAAInternals;
    raw._historyRenderTarget.setSize(1, 1);
    raw._resolveRenderTarget.setSize(1, 1);
  }

  setViewOffset(width: number, height: number): void {
    const cam = this.camera as THREE.PerspectiveCamera;
    const own = cam.view?.enabled ? { ...cam.view } : null;
    const aspect = cam.aspect;
    this.kept = { view: own, aspect };
    // three keeps the projection as it is now (the shift included) for the velocities, then sets the jitter alone
    traaBase.setViewOffset.call(this, width, height);
    if (own && cam.view) {
      cam.view.offsetX += (own.offsetX / own.fullWidth) * width;
      cam.view.offsetY += (own.offsetY / own.fullHeight) * height;
    }
    // setViewOffset() sets the aspect from the full size: keep the viewport's
    cam.aspect = aspect;
    cam.updateProjectionMatrix();
  }

  clearViewOffset(): void {
    traaBase.clearViewOffset.call(this);
    const k = this.kept;
    if (!k) return;
    this.kept = null;
    const cam = this.camera as THREE.PerspectiveCamera;
    if (k.view) cam.setViewOffset(k.view.fullWidth, k.view.fullHeight, k.view.offsetX, k.view.offsetY, k.view.width, k.view.height);
    cam.aspect = k.aspect;
    cam.updateProjectionMatrix();
  }

  override updateBefore(frame: THREE.NodeFrame): boolean | undefined {
    if (this.fresh) {
      this.fresh = false;
      // a history of another size is refilled from the current frame, and its old depth no longer counts
      (this as unknown as TRAAInternals)._historyRenderTarget.setSize(1, 1);
    }
    return super.updateBefore(frame);
  }

  /** three's setup (render targets, jitter, velocities), then its resolve swapped for `resolve()`. */
  override setup(builder: THREE.NodeBuilder): THREE.Node | null | undefined {
    const out = super.setup(builder);
    (this as unknown as TRAAInternals)._resolveMaterial.colorNode = this.resolve();
    return out;
  }

  /** three's resolve (r187: reprojection, disocclusion, variance clipping, flicker reduction), Catmull-Rom history. */
  private resolve(): THREE.Node<'vec4'> {
    const raw = this as unknown as TRAAInternals;
    const beauty = this.beautyNode;
    const history = texture(raw._historyRenderTarget.texture);
    const NEIGHBOURS = [
      [-1, -1],
      [-1, 1],
      [1, -1],
      [1, 1],
      [1, 0],
      [0, -1],
      [0, 1],
      [-1, 0],
    ];
    return Fn(() => {
      const at = uv();
      const size = vec2(beauty.size(int(0)) as THREE.Node<'ivec2'>);
      const texel = at.mul(size);

      // the closest depth around the pixel carries the motion (edges reproject with what is in front)
      const current = sampleCurrentDepth(this.depthNode, texel, raw._cameraNearFar);
      const closestDepth = current.get('closestDepth');
      const farthestDepth = current.get('farthestDepth');
      const motionUV = this.velocityNode.load(current.get('closestPositionTexel')).xy.mul(vec2(0.5, -0.5));
      const historyUV = at.sub(motionUV);
      const previousDepth = samplePreviousDepth(
        raw._previousDepthNode,
        historyUV,
        raw._previousCameraProjectionMatrixInverse,
        raw._previousCameraWorldMatrix,
        raw._cameraWorldMatrixInverse,
        raw._cameraNearFar,
        this.camera,
      );
      // the history counts where it was on screen and nothing new came out from behind (edges always count)
      const onScreen = historyUV.greaterThanEqual(vec2(0)).all().and(historyUV.lessThanEqual(vec2(1)).all());
      const edge = farthestDepth.sub(closestDepth).greaterThan(this.edgeDepthDiff);
      const uncovered = closestDepth.sub(previousDepth).greaterThan(this.depthThreshold);
      const valid = onScreen.and(edge.or(uncovered.not()));

      const color = beauty.sample(at);
      const past = catmullRom(history, historyUV, size);

      // the faster the pixel moves, the more of the current frame
      const motion = at.sub(historyUV).mul(size).length().div(this.maxVelocityLength).saturate();
      const weight = valid.select(float(0.05).add(motion).saturate(), float(1));

      // variance clipping of the history into the current 3×3 neighbourhood
      const m1 = color.toVar();
      const m2 = color.pow2().toVar();
      for (const [x, y] of NEIGHBOURS) {
        const n = beauty.offset(ivec2(x!, y!)).load(texel).max(vec4(0));
        m1.addAssign(n);
        m2.addAssign(n.pow2());
      }
      const mean = m1.div(NEIGHBOURS.length + 1);
      const gamma = mix(float(0.5), float(1), motion.oneMinus().pow2());
      const spread = m2.div(NEIGHBOURS.length + 1).sub(mean.pow2()).max(vec4(0)).sqrt().mul(gamma);
      const lo = mean.sub(spread);
      const hi = mean.add(spread);
      const clipped = clipAABB(mean.clamp(lo, hi), past, lo, hi);
      return flickerReduction(color, clipped, weight);
    })() as THREE.Node<'vec4'>;
  }
}

/**
 * The shutter: how long the trail of a frame's motion is, from the real frame time, and where the camera cut.
 * `frame()` runs once per frame, before it is drawn.
 */
export class Shutter {
  /** frame motion → trail */
  readonly scale = uniform(0);
  /** 0 turns the blur off, 1 is the shutter as it is */
  strength = 1;
  private last = 0;
  private primed = false;
  private readonly pos = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private fov = 0;
  private readonly p = new THREE.Vector3();
  private readonly d = new THREE.Vector3();

  /** True when the camera cut since the last frame. */
  frame(camera: THREE.PerspectiveCamera): boolean {
    const now = performance.now();
    const dt = this.last ? Math.min(0.5, Math.max(1 / 240, (now - this.last) / 1000)) : 1 / 60;
    this.last = now;
    camera.getWorldPosition(this.p);
    camera.getWorldDirection(this.d);
    const cut =
      this.primed &&
      (this.p.distanceTo(this.pos) > CUT_MOVE || THREE.MathUtils.radToDeg(this.d.angleTo(this.dir)) > CUT_TURN || Math.abs(camera.fov - this.fov) > CUT_FOV);
    this.pos.copy(this.p);
    this.dir.copy(this.d);
    this.fov = camera.fov;
    this.primed = true;
    this.scale.value = cut ? 0 : (this.strength * SHUTTER) / dt;
    return cut;
  }
}

/**
 * Motion blur: each pixel gathers along its own motion (frame motion × the shutter), stratified taps dithered per
 * pixel. What jumped rather than moved keeps no trail; where nothing is drawn the attachment is cleared to zero.
 */
export function trail(
  color: THREE.TextureNode,
  motion: THREE.TextureNode,
  texel: THREE.UniformNode<'vec2', THREE.Vector2>,
  shutter: Shutter,
): THREE.Node<'vec4'> {
  return Fn(() => {
    const at = uv();
    const c = color.sample(at).toVar();
    // NDC → UV (y down)
    const step = motion.sample(at).xy.mul(vec2(0.5, -0.5));
    const span = step.mul(shutter.scale);
    const px = length(span.div(texel));
    If(length(step).lessThan(JUMP).and(px.greaterThan(MIN_TRAIL_PX)), () => {
      const reach = span.mul(min(float(1), float(MAX_TRAIL_PX).div(px)));
      const dither = interleavedGradientNoise(screenCoordinate.xy).sub(0.5);
      const acc = vec4(0).toVar();
      for (let i = 0; i < TAPS; i++) acc.addAssign(color.sample(at.add(reach.mul(dither.add(i + 0.5).div(TAPS).sub(0.5)))));
      c.assign(acc.div(TAPS));
    });
    return c;
  })() as THREE.Node<'vec4'>;
}
