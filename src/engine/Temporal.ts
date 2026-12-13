import * as THREE from 'three/webgpu';
import {
  Fn,
  If,
  Loop,
  convertToTexture,
  dot,
  float,
  floor,
  int,
  interleavedGradientNoise,
  ivec2,
  length,
  max,
  min,
  mix,
  perspectiveDepthToViewZ,
  rtt,
  screenCoordinate,
  smoothstep,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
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
/** Pairs of taps along a trail, one either side of the pixel. */
const PAIRS = 8;
/** Side of a tile, in pixels: half the longest trail, so a trail never reaches past the next tile. */
const TILE = MAX_TRAIL_PX / 2;
/** Motion samples along the side of a tile. */
const TILE_TAPS = 8;

/** Weight of the current frame once a pixel's history has settled (≈ the last twenty frames). */
const SETTLED = 0.05;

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
 * three's TRAA, with four changes:
 *  - the history is read through a Catmull-Rom filter (`catmullRom`), so a camera that never stands quite still
 *    does not blur the frame; the sub-pixel correction, three's remedy for that blur at the price of a weaker
 *    anti-aliasing, is off;
 *  - the jitter goes on top of the camera's own view offset (the rig's lens shift, `CameraRig`): three replaces
 *    the offset with the jitter and clears it after the frame, which would draw every frame unshifted;
 *  - `restart()` drops the history at a cut, so a new shot never inherits a ghost of the last one;
 *  - every pixel knows how old its own history is, and what a slab uncovers is told by distance (`resolve`).
 */
export class TemporalAA extends TRAANode {
  private kept: { view: THREE.PerspectiveCamera['view']; aspect: number } | null = null;
  private fresh = false;
  /** 1 on the first frame of a history: every pixel starts anew */
  private readonly first = uniform(0);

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
    const beauty = this.beautyNode as THREE.TextureNode & { renderTarget?: THREE.RenderTarget; passNode?: { renderTarget: THREE.RenderTarget } };
    const size = (beauty.renderTarget ?? beauty.passNode?.renderTarget)?.texture as { width: number; height: number } | undefined;
    const history = (this as unknown as TRAAInternals)._historyRenderTarget;
    this.first.value = this.fresh || history.width !== size?.width || history.height !== size?.height ? 1 : 0;
    this.fresh = false;
    return super.updateBefore(frame);
  }

  /** three's setup (render targets, jitter, velocities), then its resolve swapped for `resolve()`. */
  override setup(builder: THREE.NodeBuilder): THREE.Node | null | undefined {
    const out = super.setup(builder);
    (this as unknown as TRAAInternals)._resolveMaterial.colorNode = this.resolve();
    return out;
  }

  /**
   * three's resolve (r187: reprojection, variance clipping, flicker reduction), with a Catmull-Rom history and two
   * changes to what the history is worth:
   *  - whether something new came out from behind is told in view distance, relative to it. three compares raw depth
   *    values: with this camera's near plane, a slab had to fly seven tenths of a unit above the table before what
   *    it uncovered counted as new;
   *  - the alpha of the frame keeps, pixel by pixel, the weight its last sample had: 1, 1/2, 1/3… down to
   *    `SETTLED`. A pixel just uncovered averages its first frames evenly, so it is clean in a few of them; at a
   *    flat 5% its single first sample, aliased, stayed on screen for a third of a second.
   */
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
    const range = raw._cameraNearFar;
    const distance = (depth: THREE.Node) => perspectiveDepthToViewZ(depth, range.x, range.y).negate();
    return Fn(() => {
      const at = uv();
      const size = vec2(beauty.size(int(0)) as THREE.Node<'ivec2'>);
      const texel = at.mul(size);

      // the closest depth around the pixel carries the motion (edges reproject with what is in front)
      const current = sampleCurrentDepth(this.depthNode, texel, raw._cameraNearFar);
      const motionUV = this.velocityNode.load(current.get('closestPositionTexel')).xy.mul(vec2(0.5, -0.5));
      const historyUV = at.sub(motionUV).toVar();
      const speed = length(motionUV.mul(size)).toVar();
      const previousDepth = samplePreviousDepth(
        raw._previousDepthNode,
        historyUV,
        raw._previousCameraProjectionMatrixInverse,
        raw._previousCameraWorldMatrix,
        raw._cameraWorldMatrixInverse,
        raw._cameraNearFar,
        this.camera,
      );
      // the history counts where it was on screen and nothing new came out from behind. The slack: what the
      // neighbourhood itself spans (slopes, edges), and some of the pixel's own motion (a slab flying away)
      const onScreen = historyUV.greaterThanEqual(vec2(0)).all().and(historyUV.lessThanEqual(vec2(1)).all());
      const near = distance(current.get('closestDepth')).toVar();
      const slack = distance(current.get('farthestDepth')).sub(near).mul(2).add(near.mul(speed.mul(0.0015).add(0.008)));
      const uncovered = near.sub(distance(previousDepth)).greaterThan(slack);
      const valid = onScreen.and(uncovered.not()).and(this.first.lessThan(0.5));

      const color = beauty.sample(at);
      const past = catmullRom(history, historyUV, size);

      // an even average while the history is young, then the settled weight; the faster the pixel moves, the more
      // of the current frame
      const motion = speed.div(this.maxVelocityLength).saturate().toVar();
      const last = history.sample(historyUV).a;
      const weight = valid.select(max(last.div(last.add(1)), motion.add(SETTLED)).saturate(), float(1)).toVar();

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
      return vec4(flickerReduction(color, clipped, weight).rgb, weight);
    })() as THREE.Node<'vec4'>;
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
): { frame: THREE.Node<'vec4'>; targets: THREE.RenderTarget[] } {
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
      const side = size.div(floor(size.div(TILE).add(0.001)));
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

  return { frame, targets: [tiles.renderTarget!, fastest.renderTarget!] };
}
