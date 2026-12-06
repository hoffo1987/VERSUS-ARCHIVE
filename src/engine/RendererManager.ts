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
      base.addAssign(p.flashColor.mul(p.flash).mul(3.0));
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
    this.renderer.setSize(w, h, false);
    for (const l of this.resizeListeners) l(w, h);
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.renderer.setAnimationLoop(null);
    this.renderer.dispose();
  }
}
