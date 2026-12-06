import * as THREE from 'three/webgpu';
import {
  pass,
  uniform,
  screenUV,
  vec2,
  vec3,
  vec4,
  float,
  mix,
  smoothstep,
  length,
  luminance,
  time,
  fract,
  sin,
  dot,
  Fn,
  clamp,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export type BackendKind = 'webgpu' | 'webgl2';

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
  /** Film grain intensity (subtle, editorial). */
  grain: THREE.UniformNode<'float', number>;
  /** Radial chromatic aberration in UV units (0 = off). */
  chroma: THREE.UniformNode<'float', number>;
  /** Global exposure multiplier applied before tone mapping (dim the vault for OP drops). */
  exposure: THREE.UniformNode<'float', number>;
  /** Colour inversion mix 0..1 (used by a couple of OP cinematics). */
  invert: THREE.UniformNode<'float', number>;
}

type ResizeListener = (width: number, height: number) => void;

/** Full-screen flash gain; prefers-reduced-motion players get a much softer flash (photosensitivity). */
const FLASH_GAIN = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 1.1 : 3.0;
/** Fill-rate budget for the MSAA HalfFloat scene pass + bloom chain (≈ 2560×1600 device pixels). */
const MAX_RENDER_PIXELS = 2560 * 1600;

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

  private resizeListeners = new Set<ResizeListener>();
  private resizeObserver: ResizeObserver | null = null;
  private width = 1;
  private height = 1;

  constructor(container: HTMLElement) {
    this.container = container;
    const params = new URLSearchParams(window.location.search);
    const forceWebGL = params.has('webgl') || !('gpu' in navigator);

    this.renderer = new THREE.WebGPURenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
      forceWebGL,
    });

    this.post = {
      bloomStrength: uniform(0.62),
      bloomThreshold: uniform(0.92),
      flash: uniform(0),
      flashColor: uniform(new THREE.Color('#fff4e0')),
      saturation: uniform(1.04),
      vignette: uniform(0.82),
      grain: uniform(0.035),
      chroma: uniform(0),
      exposure: uniform(1),
      invert: uniform(0),
    };
  }

  async init(): Promise<BackendKind> {
    const r = this.renderer;
    r.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 0.95;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.setClearColor(new THREE.Color('#0b0c0f'), 1);

    await r.init();
    this.retainShaders();

    const backend = r.backend as unknown as { isWebGPUBackend?: boolean };
    this.backend = backend.isWebGPUBackend ? 'webgpu' : 'webgl2';

    r.domElement.setAttribute('tabindex', '0');
    r.domElement.setAttribute('aria-label', 'VERSUS // ARCHIVE — tavolo 3D');
    this.container.appendChild(r.domElement);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(this.container);
    this.handleResize();
    return this.backend;
  }

  /** Builds the cinematic post chain: scene → chroma → bloom → grade → vignette → grain. */
  setupPipeline(scene: THREE.Scene, camera: THREE.Camera): void {
    const p = this.post;
    const scenePass = pass(scene, camera);
    const sceneTex = scenePass.getTextureNode('output');

    // Radial chromatic aberration sampled directly from the scene texture (no extra RTT).
    const chromaColor = Fn(() => {
      const uvC = screenUV;
      const dir = uvC.sub(vec2(0.5, 0.5));
      const off = dir.mul(p.chroma);
      const r = sceneTex.sample(uvC.add(off)).r;
      const g = sceneTex.sample(uvC).g;
      const b = sceneTex.sample(uvC.sub(off)).b;
      return vec3(r, g, b);
    })();

    const bloomPass = bloom(sceneTex, 0.62, 0.38, 0.92);
    bloomPass.strength = p.bloomStrength;
    bloomPass.threshold = p.bloomThreshold;

    const graded = Fn(() => {
      const base = chromaColor.add(bloomPass.rgb).mul(p.exposure).toVar();
      // saturation
      const lum = luminance(base);
      base.assign(mix(vec3(lum, lum, lum), base, p.saturation));
      // inversion (HDR-safe: invert after soft clamp)
      const soft = base.div(base.add(1.0));
      const inv = vec3(1.0).sub(soft).mul(1.6);
      base.assign(mix(base, inv, p.invert));
      // flash
      base.addAssign(p.flashColor.mul(p.flash).mul(FLASH_GAIN));
      // vignette (elliptical, editorial)
      const d = length(screenUV.sub(0.5).mul(vec2(1.0, 0.82)));
      const vig = smoothstep(0.82, 0.18, d);
      base.mulAssign(mix(float(1.0), vig, p.vignette));
      // grain (zero-mean, luminance-weighted so blacks stay inky)
      const n = fract(sin(dot(screenUV.add(fract(time.mul(0.371))), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
      const g = n.mul(p.grain).mul(clamp(lum.mul(2.0).add(0.15), 0.0, 1.0));
      base.addAssign(vec3(g, g, g));
      return vec4(base, 1.0);
    })();

    const pipeline = new THREE.RenderPipeline(this.renderer);
    pipeline.outputNode = graded;
    this.pipeline = pipeline;
  }

  private compileQueue: Promise<void> = Promise.resolve();
  private pendingCompiles = 0;

  /**
   * Builds node shaders, GPU pipelines and texture uploads for `object` (it need not be in the scene yet)
   * exactly as it will render inside `scene`, sliced by three's compile scheduler (~8 ms per frame) so the
   * animation keeps flowing. No render target is set on purpose: the renderer's framebuffer target has the
   * same attachment state (HalfFloat RGBA, MSAA samples, depth) as the post pipeline's scene pass, so the
   * render objects built here are the ones the scene pass reuses. Calls are serialized: concurrent
   * compileAsync() calls would interleave the renderer's shared pre-compile state.
   */
  precompile(object: THREE.Object3D, scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    const run = async (): Promise<void> => {
      // compile even what the current camera pose would cull (staging slabs sit at the origin)
      const culled: THREE.Object3D[] = [];
      object.traverse((o) => {
        if (o.frustumCulled) {
          o.frustumCulled = false;
          culled.push(o);
        }
      });
      try {
        await this.renderer.compileAsync(object, camera, scene);
      } finally {
        for (const o of culled) o.frustumCulled = true;
      }
    };
    this.pendingCompiles++;
    const job = this.compileQueue.then(run, run);
    this.compileQueue = job
      .catch(() => undefined)
      .then(() => {
        if (--this.pendingCompiles === 0) this.releaseCompileTarget();
      });
    return job;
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

  render(scene: THREE.Scene, camera: THREE.Camera): void {
    if (this.pipeline) this.pipeline.render();
    else this.renderer.render(scene, camera);
  }

  setAnimationLoop(fn: ((time: number) => void) | null): void {
    void this.renderer.setAnimationLoop(fn);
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

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    if (w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    // A 4K / Retina laptop panel at full DPR is 6–8 MP through MSAA + bloom: cap the device pixels instead.
    const dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_RENDER_PIXELS / (w * h)));
    this.renderer.setPixelRatio(Math.max(1, dpr));
    this.renderer.setSize(w, h, false);
    for (const l of this.resizeListeners) l(w, h);
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.renderer.setAnimationLoop(null);
    this.renderer.dispose();
  }
}
