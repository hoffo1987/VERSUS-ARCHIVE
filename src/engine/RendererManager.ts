import * as THREE from 'three/webgpu';
import {
  pass,
  uniform,
  screenUV,
  screenSize,
  viewport,
  vec2,
  vec3,
  vec4,
  float,
  ivec2,
  mix,
  smoothstep,
  length,
  luminance,
  time,
  fract,
  sin,
  dot,
  Fn,
  If,
  clamp,
  abs,
  max,
  min,
  pow,
  mrt,
  output,
  metalness,
  roughness,
  packNormalToRGB,
  unpackRGBToNormal,
  sample as sampleAt,
  sign,
  normalView,
  normalViewGeometry,
  faceDirection,
  builtinAOContext,
  texture,
  passTexture,
  rtt,
  agxToneMapping,
  sRGBTransferOETF,
  interleavedGradientNoise,
  screenCoordinate,
  perspectiveDepthToViewZ,
  textureSize,
  uv as quadUV,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { denoise } from 'three/addons/tsl/display/DenoiseNode.js';
import { ssr } from 'three/addons/tsl/display/SSRNode.js';
import { dof } from 'three/addons/tsl/display/DepthOfFieldNode.js';
import { DEVICE } from './device';
import { FrameBudget } from './FramePacer';
import { isReducedMotion, preferences, type GraphicsSettings } from './preferences';
import { Grade } from './grade/Grade';
import { AGX_EXPOSURE } from './grade/looks';
import { Shafts, type ShaftLights } from './Shafts';
import { Bokeh } from './Lens';
import { Shutter, TemporalAA, trail, velocityBlend, velocityOut } from './Temporal';
import { setDetail } from './detail';
import { SceneDrawingPipeline } from './SceneDrawingPipeline';
import { prepareSlabDetail } from './slabPrepare';
import { unveil } from './ShaderGate';

/** Largest per-axis perturbation to retain from a material's engraving or normal map. */
const SSR_SLOPE = 0.084;

/**
 * Ceiling for scene radiance entering the post chain. Legit highlights (kintsugi, flashes, lamp lens) stay far below.
 */
const HDR_CEIL = 64;

/**
 * Finite, non-negative HDR colour. A single NaN or ±Inf pixel in the half-float scene target (an extreme specular
 * glint, a 0/0 in some shader) is invisible on its own, but every blur after it (bloom mips, depth of field)
 * smears it into a black block: on WebGPU, where WGSL keeps those values, it showed as a black square flashing
 * over the pedestal. max/min return their non-NaN operand, so NaN becomes 0 and Inf the ceiling.
 */
function finiteColor(c: THREE.Node<'vec3'>): THREE.Node<'vec3'> {
  return min(max(c, vec3(0.0)), vec3(HDR_CEIL)) as THREE.Node<'vec3'>;
}

export type BackendKind = 'webgpu' | 'webgl2';
/**
 * The active tier. Auto starts at high. Medium preserves the lens and atmospheric layers at reduced
 * resolution, with fewer light samples and no contact AO. Low also strips back the lens and atmosphere.
 * Ultra adds occlusion, reflections, larger shadow maps and finer slab geometry.
 */
export type QualityTier = Exclude<GraphicsSettings['profile'], 'auto'>;
const SHAFT_QUALITY: Record<QualityTier, number> = { low: 0.5, medium: 0.75, high: 1, ultra: 1 };

/**
 * Uniform post-processing "knobs" exposed to the rest of the game (VFX, camera, game state).
 * Every value is a live TSL uniform: change `.value` and the next frame picks it up.
 */
export interface PostUniforms {
  bloomStrength: THREE.UniformNode<'float', number>;
  bloomThreshold: THREE.UniformNode<'float', number>;
  /** 0..1 additive screen flash (impacts, mythic drops). */
  flash: THREE.UniformNode<'float', number>;
  flashColor: THREE.UniformNode<'color', THREE.Color>;
  /** 1 = neutral, 0 = grayscale, >1 = punchy. */
  saturation: THREE.UniformNode<'float', number>;
  /** 0..1 vignette amount. */
  vignette: THREE.UniformNode<'float', number>;
  /** Film grain of an effect (a broken signal, a hex). 0 at rest: on a still table it reads as noise. */
  grain: THREE.UniformNode<'float', number>;
  /** Radial chromatic aberration in UV units (0 = off). */
  chroma: THREE.UniformNode<'float', number>;
  /** Global exposure multiplier applied before tone mapping (dim the vault for OP drops). */
  exposure: THREE.UniformNode<'float', number>;
  /** Colour inversion mix 0..1 (used by a couple of OP cinematics). */
  invert: THREE.UniformNode<'float', number>;
  /** Screen-space shockwave: refraction strength of the ring in UV units (0 = off). */
  shock: THREE.UniformNode<'float', number>;
  /** Radius of the shock ring, in screen heights. */
  shockRadius: THREE.UniformNode<'float', number>;
  /** Centre of the shock ring in screen UV (origin top-left). */
  shockCenter: THREE.UniformNode<'vec2', THREE.Vector2>;
  /** Light pooling at the edges of the frame, inside the vignette (0 = off): mythic heartbeat, sudden death. */
  edgeGlow: THREE.UniformNode<'float', number>;
  edgeColor: THREE.UniformNode<'color', THREE.Color>;
  /** Dip to black 0..1 (attract-mode cuts). Driven by the camera rig, not by effects. */
  curtain: THREE.UniformNode<'float', number>;
  /**
   * Cinemascope bars 0..1 (mythic cutscenes): at 1 a black bar covers `LETTERBOX_BAR` of the frame height at the
   * top and at the bottom (≈ 2.39:1 on a 16:9 screen), with a hairline of `edgeColor` on the inner edge.
   */
  letterbox: THREE.UniformNode<'float', number>;
  /** Filmic contrast around middle grey (1 = linear): deeper blacks, livelier highlights. */
  contrast: THREE.UniformNode<'float', number>;
  /** Clamped unsharp-mask gain (set by the render scale: more when upscaling, less when supersampling). */
  sharpen: THREE.UniformNode<'float', number>;
  /** One scene-pass texel in UV units. */
  texel: THREE.UniformNode<'vec2', THREE.Vector2>;
}

type ResizeListener = (width: number, height: number) => void;

/** Height of one cinemascope bar (fraction of the frame) at `letterbox` = 1: ≈ 2.39:1 inside a 16:9 frame. */
const LETTERBOX_BAR = 0.128;
/**
 * Fill-rate budget for the MSAA HalfFloat scene pass + bloom chain: ≈ 2560×1600 device pixels on a computer.
 * Handhelds draw a 3× DPR panel with a fraction of the bandwidth and heat up within minutes: a phone gets
 * ≈ 1.15 MP (a 390×844 screen at ≈ 1.85×), a tablet ≈ 2.3 MP; the sharpener recovers most of the bite.
 */
const MAX_RENDER_PIXELS = DEVICE.phone ? 1_150_000 : DEVICE.handheld ? 2_300_000 : 2560 * 1600;
/** Device pixel ratio ceiling (phones: above ≈ 1.85 the difference does not show at arm's length). */
const MAX_DPR = DEVICE.phone ? 1.85 : 2;
/** Supersampling budget: a 1080p, DPR-1 panel may render at ~1.3× when the GPU proves it can hold the frame rate. */
const SUPERSAMPLE_PIXELS = 2496 * 1404;
/**
 * Render-scale ladder (× the device pixel ratio, inside the budgets above). Rung 1 is where every machine starts;
 * rung 0 supersamples (probed, only on DPR < 1.5 panels), the last rung also drops to the low tier (atmosphere).
 */
const SCALE_LADDER = [1.3, 1, 0.86, 0.74] as const;
/**
 * Pixel budget of the close-up focus mode (a slab held up to the lens, see `setFocus`): one object fills the frame,
 * so it is drawn supersampled whatever rung the table runs on (≈ 2880×1620 device pixels at most).
 */
const FOCUS_PIXELS = 2880 * 1620;
const START_RUNG = 1;
/**
 * ULTRA: fill-rate ceiling of the supersampled frame. The scene pass alone is two MSAA attachments, and the
 * screen-space buffers follow its size: ≈ 3200×1800 device pixels keeps the whole graph well inside 1 GB.
 */
const ULTRA_PIXELS = 3200 * 1800;
/**
 * ULTRA supersampling steps (× the device pixel ratio, on panels under 1.5 DPR; denser panels render native).
 * Two slow windows in a row step down: the effects stay, only the extra resolution goes.
 */
const ULTRA_SCALES = [1.5, 1.25, 1] as const;
/*
 * Under TRAA the frame has two sizes: the image the history gathers, which is the screen's own (a browser stretching
 * a smaller one over the screen turns its edges into steps again), and the scene drawn each frame, which may be
 * smaller. The ladder moves the second alone: no buffer of the screen's size is re-allocated, no edge changes.
 */
/** Pixels of the image at most (≈ 3200×1800: a 3440×1440 screen fits whole). */
const IMAGE_PIXELS = 3200 * 1800;
/** Pixels of the scene at most, drawn every frame: standard and ULTRA. */
const SCENE_PIXELS = 2048 * 1280;
const SCENE_PIXELS_ULTRA = 2560 * 1440;
/** Sides of the scene over the image's, rung by rung (rung 1 is where every machine starts; the last is the low tier). */
const SCENE_LADDER = [1, 1, 0.84, 0.7, 0.58] as const;
const SCENE_STEPS_ULTRA = [1, 0.84, 0.7] as const;

// GTAO and SSR in r187 rebuild their internal quad materials (with fresh TSL
// function names) whenever another consumer builds the same pass texture.
// Each instance below belongs to one fixed graph, camera and renderer. Cache
// only its setup result. updateBefore still draws the pass with live uniforms.
function reuseScreenPass(node: THREE.Node): void {
  const setup = node.setup.bind(node);
  let output: ReturnType<typeof setup>;
  node.setup = (builder) => (output ??= setup(builder));
}

// Three's display nodes own scratch targets (including arrays of bloom mips).
// Collect only direct members at graph construction. Following the graph into
// input nodes could pick up the scene attachments shared with another profile.
function scratchTargets(...passes: (object | undefined)[]): THREE.RenderTarget[] {
  const targets = new Set<THREE.RenderTarget>();
  for (const pass of passes) {
    if (!pass) continue;
    for (const value of Object.values(pass)) {
      if (value instanceof THREE.RenderTarget) targets.add(value);
      else if (Array.isArray(value)) {
        for (const item of value) if (item instanceof THREE.RenderTarget) targets.add(item);
      }
    }
  }
  return [...targets];
}

/**
 * r187's ScreenNode.setup creates a fresh uniform for the exact same Vector2
 * (or Vector4) per material. Its id then prevents sharing the entire render
 * group, including the lights and shadow matrices. Reuse just those two
 * wrappers. ScreenNode.update still refreshes the vectors on every pass and
 * Three still allocates separate bind groups for different render contexts.
 */
let sharedScreenUniforms = false;
function shareScreenUniforms(): void {
  if (sharedScreenUniforms || THREE.REVISION !== '187') return;
  for (const node of [screenSize, viewport]) {
    const setup = node.setup.bind(node);
    let output: ReturnType<typeof setup>;
    node.setup = (builder) => output ??= setup(builder);
  }
  sharedScreenUniforms = true;
}

/**
 * r187 writes one WebGPU command per disjoint set of modified uniforms.
 * A moving camera and several spotlights can leave dozens of tiny gaps in
 * the same small block. Three maintains a complete CPU mirror for these
 * groups. Send one contiguous span, including the unchanged words between
 * the first and last updates. Leave storage buffers and texture data alone.
 */
function coalesceUniformWrites(renderer: THREE.WebGPURenderer): void {
  if (THREE.REVISION !== '187') return;
  type Binding = {
    isNodeUniformsGroup?: boolean;
    updateRanges: { start: number; count: number }[];
  };
  const backend = renderer.backend as unknown as { updateBinding?(binding: Binding): void };
  const write = backend.updateBinding?.bind(backend);
  if (!write) return;
  backend.updateBinding = (binding) => {
    if (binding.isNodeUniformsGroup) {
      const ranges = binding.updateRanges;
      if (ranges.length > 1) {
        const first = ranges[0];
        let start = first.start, end = start + first.count;
        for (let i = 1; i < ranges.length; i++) {
          const next = ranges[i];
          start = Math.min(start, next.start);
          end = Math.max(end, next.start + next.count);
        }
        // Offsets and counts are in 32-bit components. The caller clears the
        // ranges immediately after this write and resets them on the next edit.
        if (end - start <= 512) {
          first.start = start;
          first.count = end - start;
          ranges.length = 1;
        }
      }
    }
    write(binding);
  };
}

/** WebGPURenderer internals that compileAsync() applies while it compiles (three r187). */
interface PrecompileInternals {
  _precompilationState: unknown;
  _callDepth: number;
  _currentRenderContext: unknown;
}

/** A post graph: its scene pass, what a compile has to set to match that pass (`compileFor`), and its output. */
interface SceneGraph {
  pass: ReturnType<typeof pass>;
  normalPass?: { target: THREE.RenderTarget; material: THREE.NodeMaterial };
  /** the pass's attachments (none: the standard MSAA pass, compiled with the renderer's own framebuffer state) */
  mrt: ReturnType<typeof mrt> | null;
  /** MSAA samples of the scene pass (0 under TRAA) */
  samples: number;
  /** TRAA, on a temporal graph */
  taa: TemporalAA | null;
  /** render targets freed while the graph is not drawn (they are re-allocated on its next frame) */
  targets: THREE.RenderTarget[];
  /** Sides of the scene over the image's (TRAA: the history gathers an image of the screen's size out of it). */
  setScale?: (scale: number) => void;
  output: THREE.Node;
  /** The standard graph's depth of field (computers), and the same frame without it (the low tier draws that one). */
  bokeh?: Bokeh;
  plain?: THREE.Node;
  /** Intermediate buffers, for `?view=` (debugging the graph stage by stage). */
  views: Record<string, THREE.Node>;
}
/**
 * Contact occlusion of the high tier (`contactShadow`): how far the corners, the joints and the foot of what stands on
 * a surface sink. Not drawn on the last two rungs of the ladder (a machine that had to give back pixels gives this
 * back first) nor in the low tier; `?ao=0` turns it off.
 */
const CONTACT_AO = 0.78;

/**
 * Owns the WebGPURenderer (with transparent WebGL2 fallback), tone mapping,
 * the post-processing RenderPipeline and resize handling.
 */
export class RendererManager {
  readonly renderer: THREE.WebGPURenderer;
  readonly container: HTMLElement;
  backend: BackendKind = 'webgl2';
  pipeline: THREE.RenderPipeline | null = null;
  readonly post: PostUniforms;
  /** The look of the frame after AgX, by moment of the match (`set`, `hold`, `release`). */
  readonly grading = new Grade();
  /**
   * TRAA and motion blur in place of MSAA (`Temporal`): on computers; phones keep MSAA, whose cost does not grow
   * with the frame's history and whose edges stay put on a small, dense screen. A browser without WebGPU keeps it
   * too: its passes take Direct3D's old shader compiler a quarter of a minute at boot. `?aa=msaa|traa` chooses.
   */
  readonly temporal: boolean;
  /** The post chain draws the light in the air (`Shafts`): its dither needs TRAA. `?shafts=0` turns it off. */
  readonly volumetric: boolean;
  private readonly shafts: Shafts[] = [];
  /** The motion blur's shutter (its `strength` scales it, 0 turns it off; `?mblur=0`). */
  readonly shutter = new Shutter();
  /** Protect in-focus filaments from background defocus on a tight shot. */
  holdForeground = false;

  private resizeListeners = new Set<ResizeListener>();
  private resizeObserver: ResizeObserver | null = null;
  private width = 1;
  private height = 1;
  private readonly aspect = uniform(16 / 9);
  /** The selected profile stays unchanged when the adaptive ladder lowers the active tier. */
  private graphics: GraphicsSettings = { ...preferences.graphics };
  private readonly flashGain = uniform(3);
  quality: QualityTier = 'high';
  private qualityPinned = false;
  private readonly qualityListeners = new Set<(q: QualityTier) => void>();
  /** Duration of the last animation frame, ms: what the motion on screen took (`Shutter`). */
  private frameMs = 1000 / 60;
  private readonly perf = new FrameBudget();
  /** Index into `ladder`. */
  private rung: number = START_RUNG;
  /** Sides of the scene over the image's, under TRAA (see SCENE_LADDER). */
  private sceneScale = 1;
  /** Close-up focus: render scale pinned high, ladder sampling paused (see `setFocus`). */
  private focus = false;

  /* ── ULTRA ── */
  private scene: THREE.Scene | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private lights: ShaftLights | null = null;
  private standardGraph: SceneGraph | null = null;
  private ultraGraph: SceneGraph | null = null;
  private readonly pipelines = new Map<SceneGraph, THREE.RenderPipeline>();
  private readonly bloomTargets = new WeakMap<THREE.Node, THREE.RenderTarget[]>();
  private sharedAO?: { input: THREE.TextureNode; white: THREE.DataTexture; ultra?: THREE.Texture };
  /** The graph the pipeline draws. */
  private active: SceneGraph | null = null;
  /** `?gfxdiag=` switches (see main.ts): each turns one suspect subsystem off, to isolate a backend-specific fault. */
  readonly diag = new Set((new URLSearchParams(location.search).get('gfxdiag') ?? '').split(',').filter(Boolean));
  /** Renderer context before the scene pass applies its ambient term. */
  private homeContext: THREE.WebGPURenderer['contextNode'] | null = null;
  /** Index into ULTRA_SCALES (SCENE_STEPS_ULTRA under TRAA). */
  private ultraStep = 0;
  private switching: 'ultra' | 'standard' | null = null;
  private drawing!: SceneDrawingPipeline;
  /** Lens focus (world units along the view direction), eased towards `focusTarget` every frame. */
  private readonly lens = {
    focus: uniform(12),
    /** half-depth of the band around the focal plane that stays perfectly sharp */
    dead: uniform(5),
    /** distance past the band over which the blur reaches full strength */
    range: uniform(14),
    /** bokeh radius in scene-pass texels */
    bokeh: uniform(3),
  };
  private focusTarget = 12;
  /** The high tier's contact occlusion (see `contactShadow`); `gate` runs it only where the frame can afford it. */
  private readonly contact = {
    strength: uniform(0),
    near: uniform(0.1),
    far: uniform(100),
    off: new URLSearchParams(location.search).get('ao') === '0',
    blurred: null as (THREE.TextureNode & { autoUpdate: boolean; setResolutionScale(k: number): void }) | null,
  };
  /** aperture in use (eased towards the shot's), ULTRA's bokeh radius at aperture 1, the standard graph's (image px) */
  private apertureNow = 1;
  private bokehBase = 3;
  private lensPixels = 9;

  constructor(container: HTMLElement) {
    this.container = container;
    const params = new URLSearchParams(window.location.search);
    const forceWebGL = params.has('webgl') || !('gpu' in navigator);
    const aa = params.get('aa');
    this.temporal = aa === 'msaa' ? false : aa === 'traa' ? true : !DEVICE.handheld && !forceWebGL;
    this.volumetric = this.temporal && params.get('shafts') !== '0';
    if (params.get('mblur') === '0') this.shutter.strength = 0;

    this.renderer = new THREE.WebGPURenderer({
      // under TRAA nothing is drawn multisampled: the canvas only takes the finished frame
      antialias: !this.temporal,
      alpha: false,
      powerPreference: 'high-performance',
      forceWebGL,
    });

    this.post = {
      bloomStrength: uniform(0.62),
      bloomThreshold: uniform(1.0),
      flash: uniform(0),
      flashColor: uniform(new THREE.Color('#fff4e0')),
      saturation: uniform(1.04),
      vignette: uniform(0.82),
      grain: uniform(0),
      chroma: uniform(0),
      exposure: uniform(1),
      invert: uniform(0),
      shock: uniform(0),
      shockRadius: uniform(0),
      shockCenter: uniform(new THREE.Vector2(0.5, 0.5)),
      edgeGlow: uniform(0),
      edgeColor: uniform(new THREE.Color('#E6B84C')),
      curtain: uniform(0),
      letterbox: uniform(0),
      contrast: uniform(1.07),
      sharpen: uniform(0.3),
      texel: uniform(new THREE.Vector2(1 / 1920, 1 / 1080)),
    };
    this.quality = this.startProfile();
    if (params.get('q') === 'ultra') this.qualityPinned = true; // benchmarks also pin Ultra's supersampling
  }

  async init(): Promise<BackendKind> {
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, MAX_DPR));
    // AgX: a bright colour rolls towards white along its own hue (ACES bent the vermilion and the gold towards
    // orange and yellow). The post chain applies it itself, with the grade's LUT after it (`grade`); this is for
    // a frame drawn without the chain (`?nopost`).
    r.toneMapping = THREE.AgXToneMapping;
    r.toneMappingExposure = AGX_EXPOSURE;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(new THREE.Color('#0b0c0f'), 1);

    await r.init();
    this.retainShaders();

    const backend = r.backend as unknown as { isWebGPUBackend?: boolean };
    this.backend = backend.isWebGPUBackend ? 'webgpu' : 'webgl2';
    if (this.backend === 'webgpu') {
      if (!this.diag.has('splitgroups')) shareScreenUniforms();
      if (!this.diag.has('splituniforms')) coalesceUniformWrites(r);
      // three r187 runs viewportSharedTexture's updateBefore during compileAsync, before a frame
      // exists. Copying the BGRA canvas into the glass's RGBA16F texture is invalid. The node still
      // sizes its texture here. Real frames, including those between compiler slices, copy as usual.
      const raw = r as unknown as PrecompileInternals;
      const copy = r.copyFramebufferToTexture.bind(r);
      const gpu = r.backend as unknown as { get(t: THREE.Texture): { texture?: { format: string } } };
      r.copyFramebufferToTexture = (texture, rectangle) => {
        if (raw._precompilationState != null) return;
        // The shared glass texture can already be allocated in the canvas
        // format when the slab returns to the HDR pass. If the dimensions
        // match, three otherwise reuses that allocation for every copy.
        const source = r.getRenderTarget()?.texture;
        if (source && !('isDepthTexture' in texture)) {
          const from = gpu.get(source).texture, to = gpu.get(texture).texture;
          if (from && to && from.format !== to.format) texture.needsUpdate = true;
        }
        copy(texture, rectangle);
      };
    }

    // out of the Tab order: every game key listens on window, so a focused canvas would only be a stop without a ring
    r.domElement.setAttribute('tabindex', '-1');
    r.domElement.setAttribute('aria-label', 'VERSUS // ARCHIVE — tavolo 3D');
    this.container.appendChild(r.domElement);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.handleResize();
    return this.backend;
  }

  /**
   * Builds the post chain. The standard graph is scene → chroma → bloom → grade; the ULTRA graph (built on demand,
   * see `buildUltra`) feeds the same grade from a scene pass with occlusion, reflections and depth of field.
   * Under TRAA the chain also draws the light in the air, of `lights` (see `volumetric`).
   */
  setupPipeline(scene: THREE.Scene, camera: THREE.PerspectiveCamera, lights: ShaftLights): void {
    this.scene = scene;
    this.renderer.drawingPipeline = this.drawing = new SceneDrawingPipeline(scene);
    this.camera = camera;
    this.lights = lights;
    this.standardGraph = this.buildStandard();
    this.homeContext = this.renderer.contextNode;
    this.useGraph(this.quality === 'ultra');
  }

  /** Whether a tier switch keeps the same material shaders, including the gate's warm effects. */
  get sharedScenePass(): boolean {
    return !!this.sharedAO;
  }

  /** Retain the output quad and its compiled post-processing nodes for each graph. */
  private pipelineFor(g: SceneGraph): THREE.RenderPipeline {
    let pipeline = this.pipelines.get(g);
    if (!pipeline) {
      pipeline = new THREE.RenderPipeline(this.renderer, g.output);
      pipeline.outputColorTransform = false; // grade already applies AgX, the LUT and sRGB
      this.pipelines.set(g, pipeline);
    }
    return pipeline;
  }

  private useGraph(ultra: boolean): void {
    if (!this.standardGraph) return;
    const g = ultra ? (this.ultraGraph ??= this.buildUltra()) : this.standardGraph;
    const pipeline = this.pipelineFor(g);
    this.pipeline = pipeline;
    if (this.sharedAO) this.sharedAO.input.value = ultra ? this.sharedAO.ultra! : this.sharedAO.white;
    const params = new URLSearchParams(window.location.search);
    const view = params.get('view') ?? params.get('ultraview');
    const output = (view && g.views[view]) || this.outputOf(g);
    if (pipeline.outputNode !== output) {
      pipeline.outputNode = output;
      pipeline.needsUpdate = true;
    }
    this.active = g;
    g.setScale?.(this.sceneScale);
    // Release exclusive targets. Keep the active scene attachments and the cached post shaders.
    const idle = ultra ? this.standardGraph : this.ultraGraph;
    if (idle) {
      for (const t of idle.targets) if (t !== g.pass.renderTarget) t.dispose();
      this.releaseBloom(idle.output);
      if (idle.plain) this.releaseBloom(idle.plain);
      idle.taa?.release();
    }
  }

  private releaseBloom(output: THREE.Node): void {
    for (const target of this.bloomTargets.get(output) ?? []) target.dispose();
  }

  /**
   * A cold post chain submits up to two dozen synchronous WebGPU pipeline
   * requests on its first draw. Prepare only the incoming graph, using the
   * current scene textures. Small scratch buffers avoid holding two complete
   * full-resolution histories while the user changes profile.
   */
  private async preparePost(g: SceneGraph): Promise<void> {
    if (this.pipelines.has(g) || !this.sharedAO || !this.temporal || DEVICE.handheld ||
        this.backend !== 'webgpu' || THREE.REVISION !== '187' ||
        this.diag.has('coldpost') || this.diag.has('nopost') || this.diag.has('nocompile')) return;
    const r = this.renderer;
    const backend = r.backend as unknown as {
      createRenderPipeline?(object: unknown, pending: Promise<unknown>[] | null): void;
    };
    const create = backend.createRenderPipeline;
    if (!create) return;
    await this.afterFrame();
    const pending: Promise<unknown>[] = [];
    const target = new THREE.RenderTarget(1, 1, { depthBuffer: false });
    const active = this.active;
    const size = r.getDrawingBufferSize;
    const scene = g.pass.updateBefore;
    const contact = this.contact.blurred;
    const pipeline = this.pipelineFor(g);
    // RenderPipeline.render() restores these only on a successful draw.
    // Keep the outgoing graph usable even if an incoming pass fails.
    const { toneMapping, outputColorSpace } = r;
    const xr = r.xr.enabled;
    const offscreen = this.drawing.includeOffscreen;
    this.cleanFrame(() => {
      // r187 builds its nested passes during render(). Supplying a promise
      // list selects the same asynchronous path used by compileAsync().
      // All overrides are synchronous, never held over a frame or an await.
      try {
        this.active = g;
        if (contact && g === this.standardGraph) contact.autoUpdate = true;
        backend.createRenderPipeline = (object, queue) => create.call(backend, object, queue ?? pending);
        r.getDrawingBufferSize = out => out.set(64, 64);
        g.pass.updateBefore = () => undefined;
        // Include normal-pass variants just outside the current field of view.
        if (g.normalPass) this.drawing.includeOffscreen = true;
        r.setRenderTarget(target);
        pipeline.render();
      } finally {
        this.drawing.includeOffscreen = offscreen;
        r.toneMapping = toneMapping;
        r.outputColorSpace = outputColorSpace;
        r.xr.enabled = xr;
        r.setRenderTarget(null);
        r.setMRT(null);
        g.pass.updateBefore = scene;
        r.getDrawingBufferSize = size;
        backend.createRenderPipeline = create;
        this.active = active;
        if (this.camera) this.gateContact(this.camera);
        g.taa?.restart();
        target.dispose();
      }
    });
    await Promise.all(pending);
  }

  /**
   * The standard graph: the scene pass, then the usual chroma / bloom / grade. Under TRAA the pass draws without
   * MSAA and writes its velocities, and TRAA and the shutter run before the grade (`temporalChain`).
   */
  private buildStandard(): SceneGraph {
    const scene = this.scene!;
    const camera = this.camera!;
    if (!this.temporal) {
      const scenePass = pass(scene, camera);
      // Share the multisampled scene on WebGPU too. Compile directly against
      // these attachments, avoiding a second full-size MSAA compile buffer.
      const targets = this.backend === 'webgpu' && !this.diag.has('splitpasses') ? this.sharedSurface(scenePass) : null;
      const color = scenePass.getTextureNode('output');
      const lens = this.lensOn(color, scenePass.getViewZNode().negate());
      return {
        pass: scenePass,
        mrt: targets,
        samples: this.renderer.samples,
        taa: null,
        targets: [scenePass.renderTarget, ...(lens?.targets ?? [])],
        output: this.grade(lens?.frame ?? color),
        ...(lens && { bokeh: lens, plain: this.grade(color) }),
        views: { color, ...lens?.views },
      };
    }
    const scenePass = pass(scene, camera, { samples: 0 });
    scenePass.name = 'scene';
    let targets: ReturnType<typeof mrt>;
    if (this.backend === 'webgpu' && !DEVICE.handheld) {
      targets = this.sharedSurface(scenePass);
    } else {
      targets = mrt({ output, velocity: velocityOut() });
      targets.setBlendMode('velocity', velocityBlend());
      scenePass.setMRT(targets);
    }
    const color = scenePass.getTextureNode('output');
    const contact = this.contactShadow(color, scenePass.getTextureNode('depth'), camera);
    const chain = this.temporalChain(contact.beauty, scenePass, camera);
    // the resolved frame's alpha is the distance to what it shows (TemporalAA)
    const lens = this.lensOn(chain.frame, chain.taa.frame.a);
    return {
      pass: scenePass,
      mrt: targets,
      samples: 0,
      taa: chain.taa,
      targets: [scenePass.renderTarget, ...contact.targets, ...chain.targets, ...(lens?.targets ?? [])],
      setScale: (k) => {
        scenePass.setResolutionScale(k);
        contact.setScale(k);
        chain.setScale(k);
      },
      output: this.grade(lens?.frame ?? chain.frame, scenePass.getViewZNode()),
      ...(lens && { bokeh: lens, plain: this.grade(chain.frame, scenePass.getViewZNode()) }),
      views: { color, contact: contact.view, ...chain.views, ...lens?.views },
    };
  }

  /** The standard graph's depth of field (`Lens.ts`), on computers only: phones keep a sharp frame. */
  private lensOn(frame: THREE.TextureNode, distance: THREE.Node<'float'>): Bokeh | null {
    if (DEVICE.handheld || this.diag.has('nodof')) return null;
    return new Bokeh(frame, distance, this.lens, this.post.texel);
  }

  /** What a graph shows: the low tier draws the standard graph without its depth of field. */
  private outputOf(g: SceneGraph): THREE.Node {
    return g.plain && this.quality === 'low' ? g.plain : g.output;
  }

  /**
   * Contact occlusion for the high tier, with no pre-pass: GTAO at half the scene's size on the scene pass's own depth
   * (normals rebuilt from it), 8 samples, then a 5×5 box at the same size that only gathers texels at the centre's
   * distance. GTAO's rotations repeat every 5 texels, so the box takes their pattern out whole, and nothing bleeds
   * across an edge. The frame is multiplied by it before TRAA, which smooths what the jitter moves.
   *  - It darkens a pixel's light, not only its ambient part (ULTRA's pre-pass feeds the materials themselves): so
   *    it is kept to contact (a short radius), and what glows keeps its energy. Lamps, emissives, highlights and the
   *    additive effects over a dark corner are spared by their luminance.
   *  - `gateContact` runs it only in the high tier, on the first rungs of the ladder.
   */
  private contactShadow(
    beauty: THREE.TextureNode,
    depth: THREE.TextureNode,
    camera: THREE.PerspectiveCamera,
  ): { beauty: THREE.Node; targets: THREE.RenderTarget[]; setScale: (k: number) => void; view: THREE.Node } {
    const c = this.contact;
    // (no normal buffer: GTAO rebuilds the normals from the depth)
    const occlusion = ao(depth, null as unknown as THREE.Node, camera);
    occlusion.resolutionScale = 0.5;
    occlusion.radius.value = 0.32;
    occlusion.thickness.value = 0.9;
    occlusion.scale.value = 1.4;
    occlusion.samples.value = 8;
    reuseScreenPass(occlusion);
    const raw = occlusion.getTextureNode();
    const distance = (d: THREE.Node<'float'>): THREE.Node<'float'> => perspectiveDepthToViewZ(d, c.near, c.far).negate();
    const gathered = Fn(() => {
      const at = quadUV();
      const texel = vec2(1.0).div(vec2(textureSize(raw) as unknown as THREE.Node<'ivec2'>));
      const z0 = distance(depth.sample(at).x).toConst();
      // a texel 4 % farther or nearer than the centre (plus a hair) belongs to another surface
      const tolerance = z0.mul(0.04).add(0.02).toConst();
      const sum = float(0).toVar();
      const weight = float(0).toVar();
      for (let y = -2; y <= 2; y++) {
        for (let x = -2; x <= 2; x++) {
          const q = at.add(texel.mul(vec2(x, y)));
          const w = clamp(float(1).sub(abs(distance(depth.sample(q).x).sub(z0)).div(tolerance)), 0.0, 1.0);
          sum.addAssign(raw.sample(q).r.mul(w));
          weight.addAssign(w);
        }
      }
      const o = sum.div(max(weight, 1e-4));
      return vec4(o, o, o, 1.0);
    })();
    const blurred = rtt(gathered, null, null, { resolutionScale: 0.5, format: THREE.RedFormat, depthBuffer: false });
    c.blurred = blurred;
    const shaded = Fn(() => {
      const lit = beauty.rgb;
      // lamps, emissives, highlights and the additive effects keep their energy
      const spared = smoothstep(0.3, 1.6, luminance(lit));
      const k = c.strength.mul(float(1).sub(spared));
      return vec4(lit.mul(mix(float(1), blurred.r, k)), 1.0);
    })();
    return {
      beauty: shaded,
      targets: [blurred.renderTarget!, ...scratchTargets(occlusion)],
      setScale: (k) => {
        occlusion.resolutionScale = 0.5 * k;
        blurred.setResolutionScale(0.5 * k);
      },
      view: vec4(blurred.r, blurred.r, blurred.r, 1.0),
    };
  }

  /** Runs the contact occlusion only where the frame affords it (see CONTACT_AO), and tells it the camera's range. */
  private gateContact(camera: THREE.Camera): void {
    const c = this.contact;
    if (!c.blurred) return;
    const live = !c.off && this.active === this.standardGraph && this.quality === 'high' && this.rung < SCENE_LADDER.length - 2;
    c.blurred.autoUpdate = live;
    c.strength.value = live ? CONTACT_AO : 0;
    const cam = camera as THREE.PerspectiveCamera;
    if (cam.isPerspectiveCamera) {
      c.near.value = cam.near;
      c.far.value = cam.far;
    }
  }

  /**
   * The light in the air, TRAA, then the shutter, on the frame of a scene pass that writes velocities: the frame
   * the grade starts from. They read the pass's depth and velocity attachments.
   */
  private temporalChain(
    beauty: THREE.Node,
    scenePass: ReturnType<typeof pass>,
    camera: THREE.PerspectiveCamera,
  ): { frame: THREE.TextureNode; taa: TemporalAA; targets: THREE.RenderTarget[]; setScale: (scale: number) => void; views: Record<string, THREE.Node> } {
    const depth = scenePass.getTextureNode('depth');
    const motion = scenePass.getTextureNode('velocity');
    const shafts = this.volumetric && this.lights ? new Shafts(depth, camera, this.lights) : null;
    if (shafts) {
      shafts.quality.value = SHAFT_QUALITY[this.quality];
      this.shafts.push(shafts);
    }
    const swapHistory = this.backend === 'webgpu' && !DEVICE.handheld && !this.diag.has('copyhistory');
    const shareFrame = swapHistory && THREE.REVISION === '187' && !this.diag.has('splitframe');
    const taa = new TemporalAA(shafts ? shafts.over(beauty) : beauty, depth, motion, camera, swapHistory, shareFrame);
    const resolved = taa.frame;
    const views = { velocity: vec4(abs(motion.xy).mul(40), 0, 1), taa: resolved, ...(shafts && { shafts: shafts.over(vec4(0, 0, 0, 1)) }) };
    // what the history reads is drawn at the scene's size; with nothing over the scene it is the pass itself
    const lit = taa.beauty.isRTTNode ? (taa.beauty as unknown as ReturnType<typeof rtt>) : null;
    const targets = [...(lit ? [lit.renderTarget!] : []), ...(shafts?.targets ?? [])];
    const scaleInput = (k: number): void => {
      lit?.setResolutionScale(k);
      shafts?.setScale(k);
    };
    if (this.shutter.strength === 0) return { frame: resolved, taa, targets, setScale: scaleInput, views };
    const swept = trail(resolved, motion, depth, camera, this.shutter);
    const blurred = rtt(swept.frame, null, null, { depthBuffer: false });
    const setScale = (k: number): void => {
      scaleInput(k);
      swept.setScale(k);
    };
    return { frame: blurred, taa, targets: [...targets, blurred.renderTarget!, ...swept.targets], setScale, views: { ...views, trail: blurred } };
  }

  /** Reuse one material layout for all tiers. The standard graph samples unity
   * for the Ultra ambient term and keeps its own contact shadows. */
  private sharedSurface(scenePass: SceneGraph['pass']): ReturnType<typeof mrt> {
    const white = new THREE.DataTexture(new Uint16Array([0x3c00]), 1, 1, THREE.RedFormat, THREE.HalfFloatType);
    white.minFilter = white.magFilter = THREE.LinearFilter;
    white.needsUpdate = true;
    const input = texture(white, screenUV);
    this.sharedAO = { input, white };
    scenePass.contextNode = builtinAOContext(input.r);
    return this.surfaceTargets(scenePass);
  }

  private surfaceTargets(scenePass: SceneGraph['pass']): ReturnType<typeof mrt> {
    // 1 on solid materials, 0 on blended ones: with alpha blending on the attachment, a blended draw writes nothing
    // (a parameterless Fn is called with the node builder of the material being compiled)
    type Built = { material: THREE.MeshStandardNodeMaterial };
    const perMaterial = Fn as unknown as (build: (b: Built) => THREE.Node) => () => THREE.Node;
    // Surface.b is unused. Store two signed four-bit slopes there, in a basis around the
    // geometric normal. Only the single-sample graph can preserve packed bits through resolve.
    const packDetail = this.temporal && this.sharedAO !== undefined;
    const surfaceOut = perMaterial(({ material }) => {
      if (material.transparent) return vec4(0);
      if (!material.isMeshStandardNodeMaterial) return vec4(0, 1, 0, 1);
      if (!packDetail || !(material.normalNode || material.normalMap || material.bumpMap)) return vec4(metalness, roughness, 0, 1);
      const n = normalViewGeometry.mul(faceDirection);
      const delta = normalView.sub(n);
      const slope = delta.xy.sub(n.xy.mul(delta.z.div(n.z.add(1).max(0.5))));
      const code = slope.mul(7 / SSR_SLOPE).clamp(-7, 7).round().add(8);
      return vec4(metalness, roughness, dot(code, vec2(1, 16)).div(255), 1);
    });
    const targets = mrt(this.temporal ? { output, surface: surfaceOut(), velocity: velocityOut() } : { output, surface: surfaceOut() });
    targets.setBlendMode('surface', new THREE.BlendMode(THREE.NormalBlending));
    if (this.temporal) targets.setBlendMode('velocity', velocityBlend());
    scenePass.setMRT(targets);
    scenePass.getTexture('surface').type = THREE.UnsignedByteType;
    return targets;
  }

  /**
   * ULTRA scene graph.
   *  - A depth / normal pre-pass of the solid geometry (one override material, no lighting, no MSAA) feeds
   *    everything screen-space. Effects, haze, light cones and the slab crystal are blended draws and stay out of
   *    it, so the surface data always belongs to the solid behind them.
   *  - GTAO at half resolution, denoised, enters the scene pass through three's ambient-occlusion context:
   *    every solid material multiplies its *ambient* light by it. Direct light, emissives and effects keep their
   *    energy; slabs, rails and inlays gain the contact shadow the hemisphere and the environment cannot give.
   *    The context also gives the pass its own shader cache, apart from the standard graph's.
   *  - The scene pass keeps the standard MSAA and writes a second attachment, metalness / roughness (under TRAA:
   *    no MSAA, and a third attachment, the velocities; TRAA and the shutter run on the lit frame).
   *  - Screen-space reflections, blurred by roughness: the brass and the slab metals mirror what stands next to
   *    them, the stone keeps a faint polished bounce at grazing angles.
   *  - Depth of field with a sharp band around the subject (the whole table from the overview, one slab up close).
   *  - Then the usual chroma / bloom / grade.
   */
  private buildUltra(): SceneGraph {
    const scene = this.scene!;
    const camera = this.camera!;

    const prePass = pass(scene, camera, { samples: 0 });
    prePass.name = 'ultra-prepass';
    prePass.transparent = false;
    const normals = new THREE.NodeMaterial();
    normals.fog = false;
    normals.lights = false;
    normals.fragmentNode = vec4(packNormalToRGB(normalViewGeometry.mul(faceDirection)), 1.0);
    prePass.overrideMaterial = normals;
    this.drawing.normals = normals;
    const depthTex = prePass.getTextureNode('depth');
    const normalTex = prePass.getTextureNode('output');
    const viewNormal = sampleAt((uv) => unpackRGBToNormal(normalTex.sample(uv)));

    const occlusion = ao(depthTex, viewNormal, camera);
    occlusion.resolutionScale = 0.5;
    occlusion.radius.value = 0.3;
    occlusion.thickness.value = 1.2;
    occlusion.scale.value = 1.15;
    occlusion.samples.value = 16;
    reuseScreenPass(occlusion);
    // Both the ambient light and the debug view read a scalar. Keep the same half-float precision.
    const occlusionTex = rtt(denoise(occlusion.getTextureNode(), depthTex, viewNormal, camera), null, null, {
      format: THREE.RedFormat, depthBuffer: false,
    });

    // under TRAA the pass draws without MSAA and writes its velocities too
    const shared = this.sharedAO ? this.standardGraph : null;
    const scenePass = shared?.pass ?? pass(scene, camera, this.temporal ? { samples: 0 } : undefined);
    if (!shared) scenePass.name = 'ultra-scene';
    // Let the pass own the AO graph. Referencing the RTT node directly from every material
    // runs its setup again for each new shader, invalidating the denoiser and GTAO pipelines
    // in the middle of entrances. Materials only need the resulting texture.
    const setup = scenePass.setup.bind(scenePass);
    scenePass.setup = (builder) => {
      if (this.active === this.ultraGraph) occlusionTex.build(builder);
      return setup(builder);
    };
    if (this.sharedAO) this.sharedAO.ultra = occlusionTex.value;
    else scenePass.contextNode = builtinAOContext(texture(occlusionTex.value, screenUV).r);
    const targets = shared?.mrt ?? this.surfaceTargets(scenePass);
    const colorTex = scenePass.getTextureNode('output');
    const surfaceTex = scenePass.getTextureNode('surface');

    // Three reads the normal at the ray origin directly and calls sample(uv) at hit points.
    // Perturb only the former: the depth test, back-face rejection and GTAO stay geometric.
    const mirrorNormal = sampleAt((uv) => viewNormal.sample(uv));
    if (shared && this.temporal) {
      mirrorNormal.setup = () => {
        const uv = quadUV();
        const n = viewNormal.sample(uv);
        // Never filter across packed bytes. Match the depth texel selected by SSRNode.
        const size = vec2(textureSize(surfaceTex) as unknown as THREE.Node<'ivec2'>);
        const material = surfaceTex.load(ivec2(uv.mul(size)));
        const code = material.b.mul(255).round();
        const high = code.div(16).floor();
        const slope = vec2(code.sub(high.mul(16)), high).sub(8).mul(SSR_SLOPE / 7);
        const z = dot(n.xy, slope).negate();
        const perturbation = vec3(slope.add(n.xy.mul(z.div(n.z.add(1).max(0.5)))), z);
        // A shorter filtered normal straddles geometry. Keep silhouettes stable as the
        // colour pass jitters over the unjittered prepass, and damp unresolved rough grain.
        const weight = smoothstep(0.78, 0.995, dot(n, n)).mul(material.g.oneMinus()).mul(0.52);
        return n.add(perturbation.mul(weight).mul(code.greaterThan(0).select(1, 0)));
      };
    }
    const reflections = ssr(colorTex, depthTex, mirrorNormal, {
      metalnessNode: surfaceTex.r,
      roughnessNode: surfaceTex.g,
      // r187's mirror path multiplies the hit RGB by metalness before blurring. At zero its
      // contribution is exactly the clear colour. The composite only reads RGB, never hit distance.
      reflectNonMetals: false,
      camera,
    });
    reflections.resolutionScale = 0.5;
    reflections.maxDistance.value = 2.6;
    reflections.thickness.value = 0.06;
    reflections.quality.value = 0.5;
    reflections.maxLuminance.value = 6;
    reflections.screenEdgeFadeBlack = true;
    reuseScreenPass(reflections);
    const reflectionTex = reflections.getTextureNode();

    // The reflection takes the place of the share of light that the surface mirrors (in the metals, mostly the
    // environment's reflection, already in the frame): it is mixed in, never added on top, so a mirrored lamp is not
    // counted twice. The share is Schlick's fresnel on the view-space normal (n·v ≈ n.z), from 4 % on the stone to
    // the metal's own reflectance, and only the glossy surfaces trade it (rough ones keep the environment's blur).
    // A metal tints what it mirrors with its own colour. Where the ray found nothing the frame keeps its light.
    const lit = Fn(() => {
      const base = colorTex.rgb;
      const metal = surfaceTex.r;
      const gloss = float(1).sub(surfaceTex.g);
      const nv = clamp(unpackRGBToNormal(normalTex.rgb).z, 0.0, 1.0);
      const f0 = mix(float(0.04), float(0.7), metal);
      const fresnel = f0.add(float(1).sub(f0).mul(pow(float(1).sub(nv), 5.0)));
      const hue = clamp(base.div(max(luminance(base), 1e-3)), 0.0, 2.0);
      const mirrored = reflectionTex.rgb.mul(mix(vec3(1.0), hue, metal));
      const found = smoothstep(0.0, 0.02, luminance(reflectionTex.rgb));
      const share = clamp(fresnel.mul(gloss.mul(gloss)), 0.0, 0.85).mul(found);
      return vec4(finiteColor(mix(base, mirrored, share)), 1.0);
    })();

    // sharp band around the focal plane: distances inside it read as "in focus" to the depth-of-field node
    const lens = this.lens;
    // TRAA and the shutter before the depth of field: the bokeh blurs a resolved frame, by the distance that frame
    // shows
    const chain = this.temporal ? this.temporalChain(lit, scenePass, camera) : null;
    if (chain) {
      // a half-size ray through the jitter hits a thin light one frame and misses it the next: the metals would
      // glitter for ever. It marches over still surfaces, and takes its colours from the last resolved frame
      for (const p of [prePass, occlusion, reflections]) chain.taa.steady(p);
      reflections.colorNode = chain.taa.last;
    }
    // Three reuses one render list per scene/camera. Finish the solid pass before collecting
    // the lit list, even without TRAA. World transforms stay valid across the two projections.
    const draw = scenePass.updateBefore.bind(scenePass);
    scenePass.updateBefore = (frame) => {
      if (this.active !== this.ultraGraph) return draw(frame);
      frame.updateBeforeNode(prePass);
      frame.updateBeforeNode(occlusionTex);
      const auto = scene.matrixWorldAutoUpdate;
      scene.matrixWorldAutoUpdate = false;
      try {
        return draw(frame);
      } finally {
        scene.matrixWorldAutoUpdate = auto;
      }
    };
    const seen = chain ? chain.taa.frame.a : prePass.getViewZNode().negate();
    const fromFocus = seen.sub(lens.focus);
    const outside = sign(fromFocus).mul(max(abs(fromFocus).sub(lens.dead), 0.0));
    const lensZ = lens.focus.add(outside).negate();
    const focused = dof(chain ? chain.frame : lit, lensZ, lens.focus, lens.range, lens.bokeh);

    // the grade samples the frame at its own UVs (shock ring, chroma, sharpen): a pass texture keeps the
    // depth-of-field node in the graph, so it still renders every frame
    const { _compositeRT: focusedRT, _CoCBlurNode: coc } = focused as unknown as {
      _compositeRT: THREE.RenderTarget;
      _CoCBlurNode?: { _horizontalRT?: THREE.RenderTarget; _verticalRT?: THREE.RenderTarget };
    };
    // Three's near field starts and ends as R16F. The separable Gaussian between them
    // operates channel by channel, so keep its two full-size scratch targets R16F too.
    if (coc?._horizontalRT && coc._verticalRT) {
      coc._horizontalRT.texture.format = coc._verticalRT.texture.format = THREE.RedFormat;
    }
    const linkTexture = passTexture as unknown as (owner: THREE.Node, texture: THREE.Texture) => THREE.TextureNode;
    const graded = this.grade(linkTexture(focused, focusedRT.texture), prePass.getViewZNode());
    const views = {
      color: colorTex,
      normal: normalTex,
      mirrorNormal: vec4(packNormalToRGB(mirrorNormal), 1),
      depth: prePass.getLinearDepthNode(),
      ao: vec4(occlusionTex.r, occlusionTex.r, occlusionTex.r, 1.0),
      surface: surfaceTex,
      // (the metals mirror the last resolved frame: the view has to keep TRAA running)
      ssr: vec4(chain ? reflectionTex.rgb.add(chain.taa.frame.rgb.mul(0)) : reflectionTex.rgb, 1.0),
      lit,
      dof: focused,
      ...chain?.views,
    };
    return {
      pass: scenePass,
      mrt: targets,
      samples: this.temporal ? 0 : this.renderer.samples,
      taa: chain?.taa ?? null,
      targets: [
        scenePass.renderTarget, prePass.renderTarget, occlusionTex.renderTarget!, ...(chain?.targets ?? []),
        ...scratchTargets(occlusion, reflections, focused, coc),
      ],
      normalPass: { target: prePass.renderTarget, material: normals },
      setScale: chain
        ? (k) => {
            for (const p of [prePass, scenePass]) p.setResolutionScale(k);
            occlusion.resolutionScale = reflections.resolutionScale = 0.5 * k;
            occlusionTex.setResolutionScale(k);
            chain.setScale(k);
          }
        : undefined,
      output: graded,
      views,
    };
  }

  /**
   * chroma / shock / sharpen → bloom → grade → vignette → grain, on a scene-referred frame; then AgX, the look of
   * the moment (a 3D LUT on the encoded frame, `Grade`), the dither, and what has to stay black: the dip and the bars.
   * With the frame's depth (`viewZ`) the dip leaves alone what hangs in front of the lens: the title's plaques stay
   * lit under their print while the vault behind them cuts to another shot.
   */
  private grade(sceneTex: THREE.TextureNode, viewZ?: THREE.Node<'float'>): THREE.Node {
    const p = this.post;

    // Shock ring refraction + radial chromatic aberration, sampled directly from the scene texture (no extra RTT).
    const chromaColor = Fn(() => {
      // a ring of bent air expanding from shockCenter: pixels on the ring are pulled towards the centre
      const asp = vec2(this.aspect, 1.0);
      const dv = screenUV.sub(p.shockCenter).mul(asp);
      const dist = length(dv);
      const ring = smoothstep(0.13, 0.0, abs(dist.sub(p.shockRadius))).mul(p.shock);
      const bend = dv.div(max(dist, 0.0001)).div(asp).mul(ring);
      const uvC = screenUV.sub(bend);
      const dir = uvC.sub(vec2(0.5, 0.5));
      // the ring bends the air: the three channels go together, with a hair of dispersion at its crest (the
      // full prism split read as a cheap rainbow glitch over the Backboard's print)
      const off = dir.mul(p.chroma).add(bend.mul(0.08));
      const c = sceneTex.sample(uvC).rgb;
      // Clamped unsharp mask: the 4-neighbour cross gives the local blur and the local range; detail is boosted
      // and the result clamped into that range, so edges, engravings and portraits crisp up without halos or
      // ringing (and an upscaled frame on the lower rungs recovers most of its bite).
      const t = p.texel;
      const n0 = sceneTex.sample(uvC.add(vec2(t.x, 0))).rgb;
      const n1 = sceneTex.sample(uvC.sub(vec2(t.x, 0))).rgb;
      const n2 = sceneTex.sample(uvC.add(vec2(0, t.y))).rgb;
      const n3 = sceneTex.sample(uvC.sub(vec2(0, t.y))).rgb;
      const lo = min(min(min(n0, n1), min(n2, n3)), c);
      const hi = max(max(max(n0, n1), max(n2, n3)), c);
      const blur = n0.add(n1).add(n2).add(n3).mul(0.25);
      const sharp = clamp(c.add(c.sub(blur).mul(p.sharpen)), lo, hi);
      // the fringes keep their own channels (only the green carrier is sharpened where chroma splits them)
      // Outside a shock / chromatic effect both extra full-screen samples would be multiplied by zero.
      const result = sharp.toVar();
      If(p.chroma.notEqual(0).or(p.shock.notEqual(0)), () => {
        const split = clamp(length(off).mul(400.0), 0.0, 1.0);
        const r = sceneTex.sample(uvC.add(off)).r;
        const b = sceneTex.sample(uvC.sub(off)).b;
        result.assign(vec3(mix(result.r, r, split), result.g, mix(result.b, b, split)));
      });
      return result;
    })();

    const bloomPass = bloom(vec4(finiteColor(sceneTex.rgb), 1.0), 0.62, 0.38, 1.0);
    bloomPass.strength = p.bloomStrength;
    bloomPass.threshold = p.bloomThreshold;

    const graded = Fn(() => {
      // Warm optical halation: bright bloom carries a whisper of warm editorial amber in the mid-tones
      const bloomRgb = bloomPass.rgb;
      const bloomLum = luminance(bloomRgb);
      const halation = mix(bloomRgb, bloomRgb.mul(vec3(1.05, 0.99, 0.92)), clamp(bloomLum.mul(0.45), 0.0, 0.55));
      const base = finiteColor(chromaColor.add(halation)).mul(p.exposure).toVar();
      // contrast around middle grey (0.18): the vault reads deep and solid instead of milky
      base.assign(pow(max(base, vec3(1e-5)).div(0.18), vec3(p.contrast, p.contrast, p.contrast)).mul(0.18));
      // Subtle editorial micro-contrast toe: only the deepest shadows (luminance < 0.055) sink, by up to 8%, keeping
      // the basalt rich and crisp without crushing the midtones
      base.mulAssign(smoothstep(0.0, 0.055, luminance(base)).mul(0.08).add(0.92));
      // saturation
      const lum = luminance(base);
      base.assign(mix(vec3(lum, lum, lum), base, p.saturation));
      // inversion (HDR-safe: invert after soft clamp)
      const soft = base.div(base.add(1.0));
      const inv = vec3(1.0).sub(soft).mul(1.6);
      base.assign(mix(base, inv, p.invert));
      // flash
      base.addAssign(p.flashColor.mul(p.flash).mul(this.flashGain));
      // vignette (elliptical, editorial)
      const d = length(screenUV.sub(0.5).mul(vec2(1.0, 0.82)));
      const vig = smoothstep(0.82, 0.18, d);
      base.mulAssign(mix(float(1.0), vig, p.vignette));
      // edge glow: light pooling in the vignette's shadow
      const rim = float(1.0).sub(vig);
      base.addAssign(p.edgeColor.mul(p.edgeGlow).mul(rim.mul(rim)).mul(0.55));
      // grain (zero-mean, luminance-weighted so blacks stay inky)
      const n = fract(sin(dot(screenUV.add(fract(time.mul(0.371))), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      const g = n.mul(p.grain).mul(clamp(lum.mul(2.0).add(0.15), 0.0, 1.0));
      base.addAssign(vec3(g, g, g));
      // cinemascope bars: the frame closes from both edges, a kintsugi hairline rides the inner edge
      const bar = p.letterbox.mul(LETTERBOX_BAR);
      const edgeDist = min(screenUV.y, float(1.0).sub(screenUV.y));
      const inBar = smoothstep(bar.add(0.0015), bar.sub(0.0015), edgeDist);
      const hair = smoothstep(0.0022, 0.0, abs(edgeDist.sub(bar).sub(0.0024))).mul(smoothstep(0.0, 0.2, p.letterbox)).mul(0.55);
      base.addAssign(p.edgeColor.mul(hair));
      // AgX, then the moment's look
      const shown = this.grading.apply(sRGBTransferOETF(agxToneMapping(finiteColor(base), float(AGX_EXPOSURE))) as THREE.Node<'vec3'>).toVar();
      // half a step of the screen's 8 bits, still from frame to frame: the haze and the walls fade without bands
      shown.addAssign(interleavedGradientNoise(screenCoordinate.xy).sub(0.5).div(255));
      // the dip to black and the bars come after the look: whatever it does to the blacks, these stay black
      shown.mulAssign(float(1.0).sub(viewZ ? p.curtain.mul(smoothstep(3.2, 3.6, viewZ.negate())) : p.curtain));
      shown.assign(mix(shown, vec3(0.0), inBar));
      return vec4(shown, 1.0);
    })();
    this.bloomTargets.set(graded, scratchTargets(bloomPass));
    return graded;
  }

  private compileQueue: Promise<void> = Promise.resolve();
  private pendingCompiles = 0;
  private releaseTimer: ReturnType<typeof setTimeout> | null = null;

  /**
   * In play, effects compile their new shaders through here every few seconds (ShaderGate): re-allocating the
   * compile framebuffer each time would itself hitch. Keep it while compiles keep coming, free it after a lull.
   */
  private scheduleRelease(): void {
    if (this.releaseTimer) clearTimeout(this.releaseTimer);
    this.releaseTimer = setTimeout(() => {
      this.releaseTimer = null;
      if (this.pendingCompiles === 0) this.releaseCompileTarget();
    }, 20000);
  }

  /** Wait for work submitted so far without blocking the render loop. */
  afterCompiles(): Promise<void> {
    return this.compileQueue;
  }

  /**
   * Builds node shaders, GPU pipelines and texture uploads for `object` (it need not be in the scene yet)
   * exactly as it will render inside `scene`, sliced by three's compile scheduler (~8 ms per frame) so the
   * animation keeps flowing. On the standard MSAA graph no render target is set on purpose: the renderer's
   * framebuffer target has the same attachment state (HalfFloat RGBA, MSAA samples, depth) as the post
   * pipeline's scene pass, so the render objects built here are the ones the scene pass reuses. For TRAA
   * or ULTRA, match the pass attachments, MRT and context in `compileFor`. Calls are serialized:
   * concurrent compileAsync() calls would interleave the renderer's shared pre-compile state.
   */
  precompile(object: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera, graph: 'current' | 'standard' | 'ultra' | 'normals' = 'current', includeHidden = false): Promise<void> {
    if (this.diag.has('nocompile')) return Promise.resolve();
    const run = async (): Promise<void> => {
      const target = graph === 'current' || graph === 'normals' ? this.switching : graph;
      const ultra = target ? target === 'ultra' : this.ultra;
      const g = (ultra && this.ultraGraph) || this.standardGraph;
      if (!g) return;
      // r187 collects the list synchronously, then yields while compiling it. Include staging
      // meshes here only, so actual frames still cull off-camera objects during a long compile.
      const hide = includeHidden ? unveil(object) : null;
      this.drawing.includeOffscreen = true;
      try {
        if (graph === 'normals') {
          if (g.normalPass && this.backend === 'webgpu') return this.compileNormals(g.normalPass, object, camera, scene);
          return;
        }
        return this.compileFor(g, object, camera, scene);
      } finally {
        this.drawing.includeOffscreen = false;
        hide?.();
      }
    };
    this.pendingCompiles++;
    const job = this.compileQueue.then(run, run);
    this.compileQueue = job
      .catch(() => undefined)
      .then(() => {
        if (--this.pendingCompiles === 0) this.scheduleRelease();
      });
    if (this.releaseTimer) {
      clearTimeout(this.releaseTimer);
      this.releaseTimer = null;
    }
    return job;
  }

  /**
   * The colour pass has different attachments from ULTRA's opaque depth/normal pass.
   * In r187 the compile scheduler retains each material by reference. Using a single
   * scene override loses the mesh's positionNode by the time the queue runs, so
   * keep one immutable variant for each distinct vertex deformation.
   */
  private async compileNormals(pass: NonNullable<SceneGraph['normalPass']>, object: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    const r = this.renderer;
    const variants = new Map<THREE.Node, THREE.NodeMaterial>();
    const normal = (m: THREE.Material): THREE.Material => {
      if (m.transparent || !m.allowOverride) return m;
      const position = (m as THREE.NodeMaterial).positionNode;
      if (!position) return pass.material;
      let flat = variants.get(position);
      if (!flat) {
        flat = pass.material.clone();
        flat.fragmentNode = pass.material.fragmentNode;
        flat.positionNode = position;
        variants.set(position, flat);
      }
      return flat;
    };
    const restore: [THREE.Mesh, THREE.Mesh['material']][] = [];
    const mask = camera.layers.mask;
    const transparent = r.transparent;
    const collect = () => {
      try {
        object.traverse((child) => {
          const mesh = child as THREE.Mesh;
          const m = mesh.material;
          if (!m) return;
          restore.push([mesh, m]);
          mesh.material = Array.isArray(m) ? m.map(normal) : normal(m);
        });
        camera.layers.enableAll(); // include meshes parked by ShaderGate
        r.transparent = false;
        r.setMRT(null);
        r.setRenderTarget(pass.target);
        return r.compileAsync(object, camera, scene);
      } finally {
        // Only collection is synchronous. Restore the live objects before yielding.
        for (const [mesh, m] of restore) mesh.material = m;
        camera.layers.mask = mask;
        r.transparent = transparent;
      }
    };
    try {
      await collect();
    } catch (err) {
      this.compileFailed(err);
    } finally {
      r.setRenderTarget(null);
      r.setMRT(null);
      for (const m of variants.values()) m.dispose();
    }
  }

  /**
   * compileAsync() for a graph's scene pass. The standard MSAA pass compiles with the renderer's own framebuffer
   * state (see `precompile`); a pass with attachments (TRAA's velocities, ULTRA's surface data) has its render
   * target (samples, attachments), its MRT and its context node set like the pass sets them when it renders. three keeps
   * re-applying that state while the compile runs, and leaves it applied between its time slices: `render()`
   * clears it for each frame drawn meanwhile, and it is cleared for good when the compile ends.
   */
  private compileFor(g: SceneGraph, object: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): Promise<void> {
    const r = this.renderer;
    const targets = g.mrt;
    if (!targets) return r.compileAsync(object, camera, scene).catch((err: unknown) => this.compileFailed(err));
    const home = this.homeContext ?? r.contextNode;
    const db = r.getDrawingBufferSize(new THREE.Vector2());
    g.pass.renderTarget.samples = g.samples;
    g.pass.setSize(db.x, db.y);
    r.contextNode = home;
    const context = g.pass.contextNode
      ? (g.pass as unknown as { _getContextNode(r: THREE.WebGPURenderer): THREE.WebGPURenderer['contextNode'] })._getContextNode(r)
      : home;
    r.setRenderTarget(g.pass.renderTarget);
    r.setMRT(targets);
    r.contextNode = context;
    const done = (): void => {
      r.setRenderTarget(null);
      r.setMRT(null);
      r.contextNode = home;
    };
    return r.compileAsync(object, camera, scene).then(done, (err: unknown) => {
      done();
      return this.compileFailed(err);
    });
  }

  /**
   * A compileAsync() that throws mid-item never runs three's `_finishPreCompile()`: its render target, MRT, render
   * context and call depth stay applied. Compiles are serialized (see `precompile`), so none is in flight now:
   * put the renderer back to its idle state, then report the failure to the caller.
   */
  private compileFailed(err: unknown): never {
    const r = this.renderer;
    const raw = r as unknown as PrecompileInternals;
    raw._precompilationState = null;
    raw._callDepth = -1;
    raw._currentRenderContext = null;
    r.setRenderTarget(null);
    r.setMRT(null);
    if (this.homeContext) r.contextNode = this.homeContext;
    throw err;
  }

  /**
   * compileAsync() with no render target makes three allocate its own tone-mapping framebuffer target
   * (drawing-buffer size, HalfFloat, MSAA, depth: ~116 MB at 1080p) only for its attachment state; the post
   * pipeline never draws into it. Free its GPU memory once the queue drains. The RenderTarget object stays
   * in three's map (its dispose listener is registered once) and the next compileAsync re-allocates it,
   * exactly as three does on resize. Render objects are keyed by attachment state, so the warm-up survives.
   */
  private releaseCompileTarget(): void {
    const targets = (this.renderer as unknown as { _frameBufferTargets?: Map<unknown, THREE.RenderTarget> })._frameBufferTargets;
    if (!targets) return;
    for (const t of targets.values()) t.dispose();
  }

  /**
   * three releases a shader program / pipeline as soon as its last material is disposed. Entrance VFX are
   * rebuilt and disposed on every reveal, so the same programs were compiled + linked again each time
   * (measured: 'impact' 21 programs, 'halftone' 15, on every play). Keep them for the session instead —
   * the set is bounded by the distinct shaders the game uses. Guarded: no-op if three's internals change.
   */
  private retainShaders(): void {
    const pipelines = (this.renderer as unknown as { _pipelines?: Record<string, unknown> })._pipelines;
    if (!pipelines || typeof pipelines._releasePipeline !== 'function' || typeof pipelines._releaseProgram !== 'function') return;
    pipelines._releasePipeline = () => undefined;
    pipelines._releaseProgram = () => undefined;
  }

  /**
   * compileAsync covers the colour pass. The normal and shadow passes use
   * different materials and attachments, and only see what is on screen.
   * Exercise their off-camera variants once, behind the loading curtain.
   */
  warmStage(scene: THREE.Scene, camera: THREE.Camera): void {
    const hide = unveil(scene);
    const culling = this.drawing.includeOffscreen;
    const graph = this.active;
    const pipeline = this.pipeline;
    // Low bypasses the standard lens. Exercise it on this covered frame
    // so increasing the quality later doesn't compile it over live play.
    const bypass = pipeline && graph?.plain === pipeline.outputNode ? graph.plain : null;
    this.drawing.includeOffscreen = true;
    try {
      if (bypass && graph && pipeline) {
        pipeline.outputNode = graph.output;
        pipeline.needsUpdate = true;
      }
      this.render(scene, camera);
    } finally {
      this.drawing.includeOffscreen = culling;
      hide();
      graph?.taa?.restart();
      if (bypass && graph && pipeline) {
        this.releaseBloom(graph.output);
        for (const t of graph.bokeh?.targets ?? []) t.dispose();
        pipeline.outputNode = bypass;
        pipeline.needsUpdate = true;
      }
    }
  }

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    // The catalogue has its own lens and lights. Do not feed its pixels into the
    // vault's temporal history, focus or bloom, or allocate a second renderer.
    const pipeline = this.pipeline;
    if (scene !== this.scene || !pipeline || this.diag.has('nopost')) {
      this.cleanFrame(() => this.renderer.render(scene, camera));
      return;
    }
    this.gateContact(camera);
    this.flashGain.value = (isReducedMotion() ? 1.1 : 3) * this.graphics.flashes / 100;
    // the shutter follows the time the frame covers; at a cut the trail is off and TRAA starts a new history
    if (this.active?.taa && (camera as THREE.PerspectiveCamera).isPerspectiveCamera && this.shutter.frame(camera as THREE.PerspectiveCamera, this.frameMs)) this.active.taa.restart();
    const foreground = this.active?.taa?.foreground;
    if (foreground) {
      const { focus, dead, range } = this.lens;
      const back = focus.value + dead.value;
      foreground.value.set(this.holdForeground ? back : 0, back + range.value * 0.235);
    }
    // Cinematics animate strength directly. Gate the final exposure so their cleanup cannot undo this choice.
    if (!this.graphics.motionBlur) this.shutter.scale.value = 0;
    this.cleanFrame(() => pipeline.render());
  }

  /** Draw a complete frame (including a secondary lens) outside any concurrent shader warm-up. */
  cleanFrame(draw: () => void): void {
    const r = this.renderer;
    // A background compileAsync (entrance warm-ups, the ShaderGate, the ULTRA switch) can leave the renderer's
    // pre-compile state applied when a frame comes due: three only lifts it around its own time slices, so an
    // await that escapes them, or a compile that throws, hands the frame the compiler's render target, MRT,
    // render context and call depth, and ShadowNode skips every shadow map while it is set. On WebGPU such a
    // frame lands in the wrong attachments: a black flash. Draw every frame with a clean state, then hand the
    // compile its own state back.
    const raw = r as unknown as PrecompileInternals;
    const leaked = raw._precompilationState !== null || raw._callDepth !== -1 || r.getRenderTarget() !== null || r.getMRT() !== null;
    if (!leaked) {
      draw();
      return;
    }
    const saved = {
      state: raw._precompilationState,
      depth: raw._callDepth,
      context: raw._currentRenderContext,
      target: r.getRenderTarget(),
      face: r.getActiveCubeFace(),
      mip: r.getActiveMipmapLevel(),
      mrt: r.getMRT(),
      node: r.contextNode,
    };
    raw._precompilationState = null;
    raw._callDepth = -1;
    raw._currentRenderContext = null;
    r.setRenderTarget(null);
    r.setMRT(null);
    if (this.homeContext) r.contextNode = this.homeContext;
    try {
      draw();
    } finally {
      raw._precompilationState = saved.state;
      raw._callDepth = saved.depth;
      raw._currentRenderContext = saved.context;
      r.setRenderTarget(saved.target, saved.face, saved.mip);
      r.setMRT(saved.mrt);
      r.contextNode = saved.node;
    }
  }

  setAnimationLoop(fn: ((time: number) => void) | null): void {
    void this.renderer.setAnimationLoop(fn);
  }

  /**
   * Back pressure for speculative work only. Give the next visible frame its turn
   * before submitting more uploads. A busy GPU slows the producer, never the game
   * loop. Coalesce callers to avoid polling the queue once per texture.
   */
  private backgroundFrame: Promise<void> | null = null;
  afterFrame(): Promise<void> {
    if (!this.backgroundFrame) {
      this.backgroundFrame = new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          // Leave the animation callbacks before taking a fence, regardless of RAF registration order.
          setTimeout(() => {
            const queue = (this.renderer.backend as { device?: GPUDevice }).device?.queue;
            if (queue) void queue.onSubmittedWorkDone().then(() => resolve(), () => resolve());
            else resolve();
          }, 0);
        });
      }).finally(() => { this.backgroundFrame = null; });
    }
    return this.backgroundFrame;
  }

  /** True when the manual profile or a diagnostic override disabled adaptive resolution. */
  get isQualityPinned(): boolean {
    return this.qualityPinned;
  }

  /** Subscribe to quality-tier changes (called at once with the current tier). */
  onQuality(listener: (q: QualityTier) => void): () => void {
    this.qualityListeners.add(listener);
    listener(this.quality);
    return () => this.qualityListeners.delete(listener);
  }

  setQuality(q: QualityTier): void {
    if (q === this.quality) return;
    this.quality = q;
    const g = this.active;
    if (g?.plain && this.pipeline && this.pipeline.outputNode !== this.outputOf(g) && !new URLSearchParams(location.search).get('view')) {
      // Low bypasses the standard lens and has its own bloom input.
      this.releaseBloom(this.pipeline.outputNode);
      if (q === 'low') for (const t of g.bokeh?.targets ?? []) t.dispose();
      this.pipeline.outputNode = this.outputOf(g);
      this.pipeline.needsUpdate = true;
    }
    for (const s of this.shafts) s.quality.value = SHAFT_QUALITY[q];
    this.applySize(true);
    for (const l of this.qualityListeners) l(q);
  }

  get ultra(): boolean {
    return this.quality === 'ultra';
  }

  private startProfile(): QualityTier {
    const profile = this.graphics.profile;
    this.qualityPinned = profile !== 'auto' && profile !== 'ultra';
    this.rung = profile === 'low' ? this.ladder.length - 1 : profile === 'medium' ? 2 : START_RUNG;
    this.ultraStep = 0;
    // A profile change starts a fresh sampling window. TRAA already resolves at the panel's resolution.
    this.perf.start(profile === 'auto' && !DEVICE.handheld && !this.temporal);
    return profile === 'auto' ? 'high' : profile;
  }

  /**
   * Keep rendering the active profile while preparing a different scene graph. Only commit the
   * new settings after preparation succeeds. Adjustments to a single option keep Auto's current rung.
   */
  async applyGraphics(settings: GraphicsSettings): Promise<void> {
    if (this.switching) throw new Error('Cambio di qualità già in corso.');
    const previous = this.graphics;
    const next = { ...settings };
    const ultra = next.profile === 'ultra';
    const changeGraph = ultra !== this.ultra;
    if (changeGraph && this.scene && this.camera) {
      this.switching = ultra ? 'ultra' : 'standard';
      try {
        if (ultra) this.ultraGraph ??= this.buildUltra();
        await Promise.all([
          prepareSlabDetail(ultra ? 'fine' : 'standard'),
          this.sharedAO
            ? this.preparePost((ultra ? this.ultraGraph : this.standardGraph)!)
            : this.precompile(this.scene, this.scene, this.camera, this.switching, true),
        ]);
      } finally {
        this.switching = null;
      }
    }

    this.graphics = next;
    if (next.profile !== previous.profile) {
      const tier = this.startProfile();
      if (tier !== this.quality) this.setQuality(tier);
      else this.applySize(true); // switching from Auto to High also restores native resolution
      if (changeGraph) this.useGraph(ultra);
    } else if (next.scale !== previous.scale || next.fps !== previous.fps) {
      this.perf.resetWindow();
      if (next.scale !== previous.scale) this.applySize(true);
    }
  }

  /** Programmatic switch used by the renderer benchmark, independent of stored preferences. */
  async setUltra(on: boolean): Promise<void> {
    if (on !== this.ultra) await this.applyGraphics({ ...this.graphics, profile: on ? 'ultra' : 'auto' });
  }

  /**
   * Lens focus for the depth of field (ULTRA's, and the standard graph's on computers): the distance (world units)
   * from the camera to what the shot is about, eased so a cut between poses pulls focus instead of snapping. From the
   * overview the whole table sits inside the sharp band and only the vault behind it softens; the closer the subject,
   * the narrower the band, until a slab held up to the lens stands alone and the table behind it melts away.
   * `aperture` (1 = the pose's own, `CameraRig.aperture`) opens the lens: the band narrows and the blur widens, so a
   * shot can pull focus from one slab to the other.
   */
  setLens(distance: number, dt: number, aperture = 1): void {
    const bokeh = this.active?.bokeh;
    if (!this.ultra && !bokeh) return;
    const l = this.lens;
    this.focusTarget = Math.max(0.4, distance);
    const k = 1 - Math.exp(-dt * 7);
    const f = l.focus.value + (this.focusTarget - l.focus.value) * k;
    l.focus.value = f;
    const ap = (this.apertureNow += (Math.max(0.2, aperture) - this.apertureNow) * k);
    const closeUp = Math.min(1, Math.max(0, (6.5 - f) / 4));
    l.dead.value = (f * (0.52 - 0.24 * closeUp)) / ap;
    l.range.value = (f * (1.2 - 0.4 * closeUp) + 0.8) / Math.sqrt(ap);
    l.bokeh.value = this.bokehBase * Math.min(ap, 2.5);
    if (bokeh) bokeh.radius.value = this.quality === 'low' ? 0 : this.lensPixels * Math.min(ap, 2.5) * (0.55 + 0.45 * closeUp);
  }

  /** Keep the requested effects while adapting the render scale in Auto and Ultra. */
  sample(ms: number): void {
    this.frameMs = ms;
    if (this.qualityPinned || this.focus || this.switching) return;
    const level = this.ultra ? this.ultraStep : this.rung - START_RUNG;
    const last = this.ultra
      ? (this.temporal ? SCENE_STEPS_ULTRA : ULTRA_SCALES).length - 1
      : this.ladder.length - 1 - START_RUNG;
    const next = this.perf.sample(document.hidden ? 0 : ms, this.graphics.fps, level, last);
    if (next === level) return;
    if (this.ultra) {
      this.ultraStep = next;
      this.applySize(true);
    } else if (next >= 0 || this.supersampleDpr() > this.baseDpr() * 1.08) {
      this.setRung(START_RUNG + next);
    }
  }

  /**
   * Close-up focus (inspect mode): while a single slab fills the screen the frame is supersampled (up to 1.35× the
   * panel's DPR, never past 2 or `FOCUS_PIXELS`; under TRAA the scene is drawn at the image's own size, inside
   * `SCENE_PIXELS_ULTRA`) and gently sharpened, whatever rung the table runs on; the
   * automatic ladder is paused meanwhile, so a slow close-up never costs the table its resolution afterwards.
   */
  setFocus(on: boolean): void {
    if (on === this.focus) return;
    this.focus = on;
    this.perf.resetWindow();
    this.applySize(true);
  }

  private focusDpr(): number {
    const dpr = window.devicePixelRatio || 1;
    const want = Math.min(MAX_DPR, dpr < 1.5 ? dpr * 1.35 : dpr);
    return Math.max(this.baseDpr(), Math.min(want, Math.sqrt(FOCUS_PIXELS / (this.width * this.height))));
  }

  /** ULTRA device pixel ratio: supersampled on ordinary panels, native on dense ones, inside a 4K fill budget. */
  private ultraDpr(): number {
    const dpr = window.devicePixelRatio || 1;
    const want = dpr < 1.5 ? Math.min(2, dpr * ULTRA_SCALES[this.ultraStep]) : Math.min(dpr, 2);
    return Math.max(0.6, Math.min(want, Math.sqrt(ULTRA_PIXELS / (this.width * this.height))));
  }

  /** The render scale, rung by rung: of the whole frame, or under TRAA of the scene drawn each frame. */
  private get ladder(): readonly number[] {
    return this.temporal ? SCENE_LADDER : SCALE_LADDER;
  }

  private setRung(rung: number): void {
    this.rung = rung;
    const low = rung === this.ladder.length - 1;
    if (low !== (this.quality === 'low')) this.setQuality(low ? 'low' : 'high');
    else this.applySize(true);
  }

  /** Device pixel ratio of the starting rung: the panel's own, inside the fill-rate budget. */
  private baseDpr(): number {
    return Math.min(window.devicePixelRatio || 1, MAX_DPR, Math.sqrt(MAX_RENDER_PIXELS / (this.width * this.height)));
  }

  /** Device pixel ratio of the supersampled rung (never above 2, never past the supersampling budget). */
  private supersampleDpr(): number {
    const dpr = window.devicePixelRatio || 1;
    if (dpr >= 1.5) return this.baseDpr();
    return Math.max(this.baseDpr(), Math.min(2, dpr * SCALE_LADDER[0], Math.sqrt(SUPERSAMPLE_PIXELS / (this.width * this.height))));
  }

  /** Under TRAA: device pixel ratio of the image, the panel's own inside its budget. */
  private imageDpr(): number {
    return Math.min(window.devicePixelRatio || 1, MAX_DPR, Math.sqrt(IMAGE_PIXELS / (this.width * this.height)));
  }

  /** Under TRAA: sides of the scene over the image's. A close-up is drawn at the image's size, whatever the rung. */
  private fitScene(dpr: number): number {
    const rich = this.ultra || this.focus;
    const step = this.ultra ? SCENE_STEPS_ULTRA[this.ultraStep]! : this.focus ? 1 : SCENE_LADDER[this.rung]!;
    const fit = Math.sqrt((rich ? SCENE_PIXELS_ULTRA : SCENE_PIXELS) / (this.width * this.height * dpr * dpr));
    return Math.max(0.5, Math.min(1, fit) * step);
  }

  onResize(listener: ResizeListener): () => void {
    this.resizeListeners.add(listener);
    listener(this.width, this.height);
    return () => this.resizeListeners.delete(listener);
  }

  get size(): { width: number; height: number } {
    return { width: this.width, height: this.height };
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Scene pixels before temporal reconstruction, using PassNode's rounding convention. */
  get sceneResolution(): string {
    const { width, height } = this.canvas;
    const scale = this.diag.has('nopost') ? 1 : this.sceneScale;
    return `${Math.floor(width * scale)} × ${Math.floor(height * scale)}`;
  }

  private handleResize(): void {
    this.applySize(false);
  }

  private applySize(force: boolean): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    const resized = w !== this.width || h !== this.height;
    if (!force && !resized) return;
    this.width = w;
    this.height = h;
    this.aspect.value = w / h;
    // A 4K / Retina laptop panel at full DPR is 6–8 MP through MSAA + bloom: cap the device pixels instead, then
    // apply the ladder's rung (supersampled, native, or one of two reduced scales).
    // The user's scale multiplies the profile budget, including in inspect mode.
    const renderScale = this.graphics.scale / 100;
    let dpr: number;
    if (this.temporal) {
      dpr = this.imageDpr();
      // Keep the output sharp while TRAA can reconstruct up to 2×. Below half resolution
      // shrink the output too, so every slider step still cuts the intended number of pixels.
      const requested = this.fitScene(dpr) * renderScale;
      this.sceneScale = Math.max(0.5, requested);
      dpr *= requested / this.sceneScale;
      this.active?.setScale?.(this.sceneScale);
      setDetail(this.sceneScale);
    } else {
      const scale = SCALE_LADDER[this.rung] ?? 1;
      dpr = this.ultra ? this.ultraDpr() : this.rung === 0 ? this.supersampleDpr() : Math.max(0.6, this.baseDpr() * scale);
      if (this.focus) dpr = Math.max(dpr, this.focusDpr());
      dpr *= renderScale;
    }
    if (resized || dpr !== this.renderer.getPixelRatio()) {
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
    }
    const db = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.texel.value.set(1 / Math.max(1, db.x), 1 / Math.max(1, db.y));
    // the sharpener follows the sampling: gentle when supersampled, stronger when the frame is upscaled
    const density = dpr / (window.devicePixelRatio || 1);
    // (TRAA resolves a touch softer than MSAA: a little more of it there)
    this.post.sharpen.value = (density > 1.05 ? 0.22 : density > 0.95 ? 0.34 : 0.55) + (this.temporal ? 0.14 : 0);
    // bokeh radius in texels, constant on screen whatever the render scale
    this.bokehBase = Math.max(1.5, db.y / 360);
    this.lens.bokeh.value = this.bokehBase * this.apertureNow;
    // the standard graph's blur at full defocus: about a hundredth of the frame's height
    this.lensPixels = Math.max(4, db.y * 0.0095);
    for (const l of this.resizeListeners) l(w, h);
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.renderer.setAnimationLoop(null);
    for (const pipeline of this.pipelines.values()) pipeline.dispose();
    this.sharedAO?.white.dispose();
    this.renderer.dispose();
  }
}
