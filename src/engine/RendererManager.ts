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
  abs,
  max,
  min,
  pow,
} from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

export type BackendKind = 'webgpu' | 'webgl2';
/** Render quality tier: 'low' trades resolution and a few atmospheric layers for frame rate. */
export type QualityTier = 'high' | 'low';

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
  /** Filmic contrast around middle grey (1 = linear): deeper blacks, livelier highlights. */
  contrast: THREE.UniformNode<'float', number>;
  /** Clamped unsharp-mask gain (set by the render scale: more when upscaling, less when supersampling). */
  sharpen: THREE.UniformNode<'float', number>;
  /** One scene-pass texel in UV units. */
  texel: THREE.UniformNode<'vec2', THREE.Vector2>;
}

type ResizeListener = (width: number, height: number) => void;

/** Full-screen flash gain; prefers-reduced-motion players get a much softer flash (photosensitivity). */
const FLASH_GAIN = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches ? 1.1 : 3.0;
/** Fill-rate budget for the MSAA HalfFloat scene pass + bloom chain (≈ 2560×1600 device pixels). */
const MAX_RENDER_PIXELS = 2560 * 1600;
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
/** Average frame time (ms) above which a sampling window counts as slow (≈ 37 fps). */
const SLOW_FRAME_MS = 27;
/** A window this fast (≈ a steady 60 fps or better) lets the renderer probe the supersampled rung. */
const STEADY_FRAME_MS = 17.4;
/** While probing supersampling, one window slower than this (≈ 54 fps) falls back and never probes again. */
const PROBE_FAIL_MS = 18.6;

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
  private readonly aspect = uniform(16 / 9);
  /** Current quality tier (see `sample()` for the automatic downgrade, `?q=low|high` to pin it). */
  quality: QualityTier = 'high';
  private qualityPinned = false;
  private readonly qualityListeners = new Set<(q: QualityTier) => void>();
  private readonly perf = { settle: 0, acc: 0, frames: 0, slowWindows: 0, fastWindows: 0, probeLocked: false };
  /** Index into SCALE_LADDER. */
  private rung: number = START_RUNG;
  /** Close-up focus: render scale pinned high, ladder sampling paused (see `setFocus`). */
  private focus = false;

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
      shock: uniform(0),
      shockRadius: uniform(0),
      shockCenter: uniform(new THREE.Vector2(0.5, 0.5)),
      edgeGlow: uniform(0),
      edgeColor: uniform(new THREE.Color('#E6B84C')),
      curtain: uniform(0),
      contrast: uniform(1.07),
      sharpen: uniform(0.3),
      texel: uniform(new THREE.Vector2(1 / 1920, 1 / 1080)),
    };
    const q = params.get('q');
    if (q === 'low' || q === 'high' || q === 'ultra') {
      this.quality = q === 'low' ? 'low' : 'high';
      this.rung = q === 'ultra' ? 0 : q === 'low' ? SCALE_LADDER.length - 1 : START_RUNG;
      this.qualityPinned = true;
    }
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

    // out of the Tab order: every game key listens on window, so a focused canvas would only be a stop without a ring
    r.domElement.setAttribute('tabindex', '-1');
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
      const off = dir.mul(p.chroma).add(bend.mul(0.55));
      const r = sceneTex.sample(uvC.add(off)).r;
      const c = sceneTex.sample(uvC).rgb;
      const b = sceneTex.sample(uvC.sub(off)).b;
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
      const split = clamp(length(off).mul(400.0), 0.0, 1.0);
      return vec3(mix(sharp.r, r, split), sharp.g, mix(sharp.b, b, split));
    })();

    const bloomPass = bloom(sceneTex, 0.62, 0.38, 0.92);
    bloomPass.strength = p.bloomStrength;
    bloomPass.threshold = p.bloomThreshold;

    const graded = Fn(() => {
      // Warm optical halation: bright bloom carries a whisper of warm editorial amber in the mid-tones
      const bloomRgb = bloomPass.rgb;
      const bloomLum = luminance(bloomRgb);
      const halation = mix(bloomRgb, bloomRgb.mul(vec3(1.05, 0.99, 0.92)), clamp(bloomLum.mul(0.45), 0.0, 0.55));
      const base = chromaColor.add(halation).mul(p.exposure).toVar();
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
      base.addAssign(p.flashColor.mul(p.flash).mul(FLASH_GAIN));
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
      // dip to black
      base.mulAssign(float(1.0).sub(p.curtain));
      return vec4(base, 1.0);
    })();

    const pipeline = new THREE.RenderPipeline(this.renderer);
    pipeline.outputNode = graded;
    this.pipeline = pipeline;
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
        if (--this.pendingCompiles === 0) this.scheduleRelease();
      });
    if (this.releaseTimer) {
      clearTimeout(this.releaseTimer);
      this.releaseTimer = null;
    }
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

  /** True when `?q=low|high` pinned the tier (the automatic downgrade is off). */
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
    this.applySize(true);
    for (const l of this.qualityListeners) l(q);
  }

  /**
   * Feed the real duration of every frame (ms), in ~2 s windows of 120 frames; hidden tabs, hitches over 250 ms
   * and the first seconds after boot are ignored.
   *  - Two slow windows in a row (≈ under 37 fps for ~6 s, never a one-off compile hitch) step one rung down
   *    the render-scale ladder; the last rung also switches to the low tier. Stepping down is for good.
   *  - Three steady windows (a locked 60 fps or better) on the starting rung probe the supersampled rung once,
   *    on panels where it adds pixels; the first window that misses ~54 fps falls back and ends the probing.
   */
  sample(ms: number): void {
    if (this.qualityPinned || this.focus) return;
    const f = this.perf;
    if (ms > 250 || document.hidden) {
      f.acc = 0;
      f.frames = 0;
      return;
    }
    if (f.settle < 5000) {
      f.settle += ms;
      return;
    }
    f.acc += ms;
    if (++f.frames < 120) return;
    const avg = f.acc / f.frames;
    f.acc = 0;
    f.frames = 0;
    if (this.rung === 0) {
      if (avg > PROBE_FAIL_MS) {
        f.probeLocked = true;
        this.setRung(START_RUNG);
      }
      return;
    }
    f.slowWindows = avg > SLOW_FRAME_MS ? f.slowWindows + 1 : 0;
    f.fastWindows = avg < STEADY_FRAME_MS ? f.fastWindows + 1 : 0;
    if (f.slowWindows >= 2 && this.rung < SCALE_LADDER.length - 1) {
      f.slowWindows = 0;
      f.probeLocked = true;
      this.setRung(this.rung + 1);
    } else if (f.fastWindows >= 3 && this.rung === START_RUNG && !f.probeLocked) {
      f.fastWindows = 0;
      if (this.supersampleDpr() > this.baseDpr() * 1.08) this.setRung(0);
      else f.probeLocked = true;
    }
  }

  /**
   * Close-up focus (inspect mode): while a single slab fills the screen the frame is supersampled (up to 1.35× the
   * panel's DPR, never past 2 or `FOCUS_PIXELS`) and gently sharpened, whatever rung the table runs on; the
   * automatic ladder is paused meanwhile, so a slow close-up never costs the table its resolution afterwards.
   */
  setFocus(on: boolean): void {
    if (on === this.focus) return;
    this.focus = on;
    this.perf.acc = 0;
    this.perf.frames = 0;
    this.perf.slowWindows = 0;
    this.perf.fastWindows = 0;
    this.applySize(true);
  }

  private focusDpr(): number {
    const dpr = window.devicePixelRatio || 1;
    const want = Math.min(2, dpr < 1.5 ? dpr * 1.35 : dpr);
    return Math.max(this.baseDpr(), Math.min(want, Math.sqrt(FOCUS_PIXELS / (this.width * this.height))));
  }

  private setRung(rung: number): void {
    this.rung = rung;
    const low = rung === SCALE_LADDER.length - 1;
    if (low !== (this.quality === 'low')) this.setQuality(low ? 'low' : 'high');
    else this.applySize(true);
  }

  /** Device pixel ratio of the starting rung: the panel's own, inside the fill-rate budget. */
  private baseDpr(): number {
    return Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(MAX_RENDER_PIXELS / (this.width * this.height)));
  }

  /** Device pixel ratio of the supersampled rung (never above 2, never past the supersampling budget). */
  private supersampleDpr(): number {
    const dpr = window.devicePixelRatio || 1;
    if (dpr >= 1.5) return this.baseDpr();
    return Math.max(this.baseDpr(), Math.min(2, dpr * SCALE_LADDER[0], Math.sqrt(SUPERSAMPLE_PIXELS / (this.width * this.height))));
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
    this.applySize(false);
  }

  private applySize(force: boolean): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    if (!force && w === this.width && h === this.height) return;
    this.width = w;
    this.height = h;
    this.aspect.value = w / h;
    // A 4K / Retina laptop panel at full DPR is 6–8 MP through MSAA + bloom: cap the device pixels instead, then
    // apply the ladder's rung (supersampled, native, or one of two reduced scales).
    const scale = SCALE_LADDER[this.rung] ?? 1;
    let dpr = this.rung === 0 ? this.supersampleDpr() : Math.max(0.6, this.baseDpr() * scale);
    if (this.focus) dpr = Math.max(dpr, this.focusDpr());
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    const db = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.post.texel.value.set(1 / Math.max(1, db.x), 1 / Math.max(1, db.y));
    // the sharpener follows the sampling: gentle when supersampled, stronger when the frame is upscaled
    const density = dpr / (window.devicePixelRatio || 1);
    this.post.sharpen.value = density > 1.05 ? 0.22 : density > 0.95 ? 0.34 : 0.55;
    for (const l of this.resizeListeners) l(w, h);
  }

  dispose(): void {
    this.resizeObserver?.disconnect();
    this.renderer.setAnimationLoop(null);
    this.renderer.dispose();
  }
}
