import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  color,
  float,
  vec2,
  vec3,
  vec4,
  uv,
  uniform,
  texture,
  time,
  sin,
  abs,
  dot,
  mix,
  max,
  min,
  fract,
  hash,
  length,
  smoothstep,
  instanceIndex,
  normalView,
  positionLocal,
  positionViewDirection,
  mx_noise_float,
  mx_hsvtorgb,
  cos,
  exp,
  output,
  cameraPosition,
  modelWorldMatrixInverse,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RARITY, type Rarity } from '../config/rarity';
import { STAT_KEYS, type StatKey } from '../config/categories';
import { SLAB } from './layout';
import { plaqueTexture, footerTexture, monogramPortrait } from './textures';

/** Minimal data a slab needs (CharacterData from the roster satisfies it structurally). */
export interface SlabSpec {
  id: string;
  name: string;
  series: string;
  medium?: string;
  rarity: Rarity;
  stats: Record<StatKey, number>;
  vfx: { primaryColor: string; secondaryColor: string };
  imagePath: string;
  serial?: number;
}

const W = SLAB.W;
const H = SLAB.H;
const D = SLAB.D;
const FACE_Z = D / 2;

const WINDOW = { w: 0.88, h: 1.03, y: -0.085 };
const PLAQUE = { w: 0.88, h: 0.258, y: 0.592 };
const FOOTER = { w: 0.88, h: 0.104, y: -0.672 };

/* ── shared geometry (built once) ───────────────────────────────────────── */
let GEO: {
  frame: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  rimLine: THREE.BufferGeometry;
  backing: THREE.BufferGeometry;
  window: THREE.BufferGeometry;
  plaque: THREE.BufferGeometry;
  footer: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
} | null = null;

function geometries() {
  if (GEO) return GEO;
  const rimShape = rrShape(W - 0.012, H - 0.012, 0.045);
  rimShape.holes.push(rrPath(W - 0.1, H - 0.1, 0.02));
  const rim = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 6,
  });
  const lineShape = rrShape(W - 0.034, H - 0.034, 0.036);
  lineShape.holes.push(rrPath(W - 0.05, H - 0.05, 0.03));
  GEO = {
    frame: new RoundedBoxGeometry(W, H, D, 4, 0.045),
    rim,
    rimLine: new THREE.ShapeGeometry(lineShape, 6),
    backing: new THREE.PlaneGeometry(W - 0.1, H - 0.1),
    window: new THREE.PlaneGeometry(WINDOW.w, WINDOW.h),
    plaque: new THREE.PlaneGeometry(PLAQUE.w, PLAQUE.h),
    footer: new THREE.PlaneGeometry(FOOTER.w, FOOTER.h),
    glass: new THREE.PlaneGeometry(W - 0.1, H - 0.1),
  };
  return GEO;
}

/* ── rarity frame materials ─────────────────────────────────────────────── */
type BoostU = THREE.UniformNode<'float', number>;

function fresnelNode() {
  return float(1).sub(abs(dot(normalView, positionViewDirection))).pow(3.0);
}

/**
 * Highlight shoulder for the printed face layers (portrait, plaque, stats strip): identity below
 * `knee`, asymptotic to `ceil`. A print can never out-shine its paper white, so the face stays under
 * the bloom threshold (0.92) even under the pedestal key spot and never blooms into a white veil.
 */
function printShoulder(knee = 0.6, ceil = 0.8) {
  const head = ceil - knee;
  const c = output.rgb;
  const over = max(c.sub(knee), 0.0).div(head);
  return vec4(min(c, knee).add(float(1).sub(exp(over.negate())).mul(head)), output.a);
}

function frameMaterial(rarity: Rarity, boost: BoostU): THREE.MeshStandardNodeMaterial {
  const p = positionLocal;
  switch (rarity) {
    case 'common': {
      // anodized satin aluminium, clean engravings
      const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.85, roughness: 0.42 });
      const n = mx_noise_float(p.mul(vec3(5.0, 140.0, 5.0)));
      m.colorNode = color('#A3A7AD').mul(n.mul(0.035).add(1.0));
      m.roughnessNode = float(0.4).add(n.mul(0.05));
      m.emissiveNode = color('#C9CCD1').mul(fresnelNode()).mul(0.04).mul(boost);
      return m;
    }
    case 'rare': {
      // dark brushed bronze
      const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.3, clearcoat: 0.35, clearcoatRoughness: 0.25 });
      const streak = mx_noise_float(vec3(p.x.mul(2.0), p.y.mul(220.0), p.z.mul(220.0)));
      const patina = smoothstep(0.4, 0.9, mx_noise_float(p.mul(6.0))).mul(0.15);
      m.colorNode = color('#6F4E2B').mul(float(1.0).add(streak.mul(0.08)).sub(patina));
      m.roughnessNode = float(0.28).add(streak.mul(0.08)).add(patina);
      m.emissiveNode = color('#E8A15A').mul(fresnelNode()).mul(0.12).mul(boost);
      return m;
    }
    case 'epic': {
      // burnished steel with animated dichroic iridescence
      const m = new THREE.MeshPhysicalNodeMaterial({
        metalness: 1,
        roughness: 0.2,
        iridescence: 1,
        iridescenceIOR: 1.8,
        clearcoat: 0.6,
        clearcoatRoughness: 0.1,
      });
      const n = mx_noise_float(p.mul(vec3(3.0, 90.0, 3.0)));
      m.colorNode = color('#5A5F69').mul(n.mul(0.05).add(1.0));
      m.roughnessNode = float(0.18).add(n.mul(0.05));
      m.iridescenceThicknessNode = mix(
        float(180),
        float(860),
        sin(time.mul(0.9).add(p.y.mul(5.0)).add(p.x.mul(3.0))).mul(0.5).add(0.5),
      );
      const fres = fresnelNode();
      const hue = fract(time.mul(0.06).add(p.y.mul(0.45)).add(fres.mul(0.5)));
      // a band of dichroic colour drifts slowly across the steel, like light walking over a coated lens
      const drift = smoothstep(0.16, 0.0, abs(fract(p.y.mul(0.32).add(p.x.mul(0.21)).sub(time.mul(0.09))).sub(0.5)));
      const sheen = mx_hsvtorgb(vec3(fract(hue.add(0.33)), 0.6, 1.0)).mul(drift).mul(0.16);
      m.emissiveNode = mx_hsvtorgb(vec3(hue, 0.55, 1.0)).mul(fres.mul(0.55).add(0.03)).add(sheen).mul(boost);
      return m;
    }
    case 'mythic':
    default: {
      // glossy obsidian with emissive kintsugi gold veins
      const m = new THREE.MeshPhysicalNodeMaterial({
        metalness: 0.25,
        roughness: 0.07,
        clearcoat: 1,
        clearcoatRoughness: 0.02,
      });
      const q = p.mul(4.2);
      const v1 = abs(mx_noise_float(q));
      const v2 = abs(mx_noise_float(q.mul(2.4).add(11.7)));
      const vein = max(smoothstep(0.05, 0.0, v1), smoothstep(0.028, 0.0, v2).mul(0.75));
      m.colorNode = mix(color('#060608'), color('#E6B84C'), vein);
      m.metalnessNode = mix(float(0.25), float(1.0), vein);
      m.roughnessNode = mix(float(0.07), float(0.24), vein);
      const pulse = sin(time.mul(2.0).sub(p.y.mul(3.2))).mul(0.5).add(0.5);
      // molten gold creeping through the seams: slow hot fronts on top of the pulse
      const flow = smoothstep(0.5, 0.95, mx_noise_float(q.mul(0.55).add(vec3(0, time.mul(0.3).negate(), 0))).mul(0.5).add(0.5));
      m.emissiveNode = mix(color('#E6B84C'), color('#FFE9B0'), flow)
        .mul(vein)
        .mul(pulse.mul(1.8).add(0.7).add(flow.mul(1.7)))
        .mul(boost);
      return m;
    }
  }
}

/* ── slab ───────────────────────────────────────────────────────────────── */
export class Slab {
  readonly spec: SlabSpec;
  /** Root: position/rotate this in world space. */
  readonly group = new THREE.Group();
  /** Inner pivot for wobble / tilt / impact animations. */
  readonly body = new THREE.Group();
  /** Multiplier for rim / kintsugi / iridescent emission (1 = rest). */
  readonly boost = uniform(1);
  readonly sweepPos = uniform(-1.2);
  readonly sweepIntensity = uniform(0);
  readonly portraitGlow = uniform(1);
  /** 0..1 dims the whole slab (losers, non-active). */
  readonly dim = uniform(0);
  readonly frame: THREE.Mesh;
  readonly portraitNode: THREE.TextureNode;
  readonly portraitRepeat = uniform(new THREE.Vector2(1, 1));
  readonly portraitOffset = uniform(new THREE.Vector2(0, 0));
  private disposables: { dispose(): void }[] = [];
  private hovered = false;
  private hoverTween: gsap.core.Tween | null = null;
  ready: Promise<void> = Promise.resolve();

  constructor(spec: SlabSpec, portrait: THREE.Texture) {
    this.spec = spec;
    this.group.name = `slab-${spec.id}`;
    this.group.add(this.body);
    const g = geometries();
    const rarity = spec.rarity;
    const dimFactor = float(1).sub(this.dim.mul(0.75));

    // frame
    const frameMat = frameMaterial(rarity, this.boost);
    this.frame = new THREE.Mesh(g.frame, frameMat);
    this.frame.castShadow = true;
    this.frame.receiveShadow = true;
    this.body.add(this.frame);

    const rim = new THREE.Mesh(g.rim, frameMat);
    rim.position.z = FACE_Z - 0.003;
    rim.castShadow = true;
    this.body.add(rim);

    // rim light line (rare+)
    if (rarity !== 'common') {
      const lineMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const lp = positionLocal;
      let lineCol;
      if (rarity === 'rare') lineCol = color('#E8A15A').mul(1.6);
      else if (rarity === 'epic') {
        const hue = fract(time.mul(0.12).add(lp.y.mul(0.35)).add(lp.x.mul(0.2)));
        lineCol = mx_hsvtorgb(vec3(hue, 0.6, 1.0)).mul(1.8);
      } else {
        const run = sin(time.mul(3.0).sub(lp.y.mul(6.0)).add(lp.x.mul(4.0))).mul(0.5).add(0.5);
        lineCol = color('#FFD27A').mul(run.mul(2.2).add(1.2));
      }
      lineMat.colorNode = lineCol.mul(this.boost).mul(dimFactor);
      const line = new THREE.Mesh(g.rimLine, lineMat);
      line.position.z = FACE_Z + 0.0155;
      this.body.add(line);
      this.disposables.push(lineMat);
    }

    // dark backing
    const backingMat = new THREE.MeshStandardNodeMaterial({ color: '#0E0F12', roughness: 0.9, metalness: 0 });
    const backing = new THREE.Mesh(g.backing, backingMat);
    backing.position.z = FACE_Z + 0.0008;
    this.body.add(backing);

    // portrait (cover-fit UV, inset vignette, mild self-illumination so it reads in the vault)
    // Subtle parallax: the print sits behind the glass, so it slides against the frame as the view angle
    // changes (camera position in the slab's own space → tangent-plane offset, clamped inside a 6% over-scan).
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const eyeDir = eye.div(length(eye));
    const lean = eyeDir.xy.div(max(eyeDir.z, float(0.35)));
    const parallax = lean.mul(-0.016).clamp(-0.027, 0.027);
    const pUv = uv().sub(0.5).div(1.06).add(0.5).add(parallax).mul(this.portraitRepeat).add(this.portraitOffset);
    const portraitTex = texture(portrait, pUv);
    this.portraitNode = portraitTex;
    const u = uv();
    const edge = min(min(u.x, float(1).sub(u.x)), min(u.y, float(1).sub(u.y)));
    const inset = smoothstep(0.0, 0.07, edge).mul(0.4).add(0.6);
    // Transparent wiki cut-outs are composited on a typographic backdrop in the character's colours.
    // uniforms, not constants: one compiled portrait shader for the whole roster (constant colours made every
    // character's portrait a brand-new program, compiled on the frame its slab first appeared)
    const top = uniform(new THREE.Color(spec.vfx.primaryColor)).mul(0.5);
    const bottom = uniform(new THREE.Color(spec.vfx.secondaryColor)).mul(0.18);
    const grad = mix(bottom, top, u.y.pow(1.4));
    const glow = smoothstep(0.75, 0.0, length(u.sub(vec2(0.5, 0.7)).mul(vec2(1.0, 1.35)))).mul(0.55);
    const cell = fract(u.mul(vec2(34.0, 40.0))).sub(0.5);
    const dotR = mix(float(0.06), float(0.36), float(1).sub(u.y));
    const dots = smoothstep(dotR, dotR.sub(0.06), length(cell)).mul(0.07);
    const backdrop = grad.add(top.mul(glow)).add(vec3(dots, dots, dots));
    const pic = mix(backdrop, portraitTex.rgb, portraitTex.a);
    const portraitMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0 });
    // Back-lit transparency with a lit share: the pedestal key spot puts ~2.2x the table's light on the
    // face, so a lit-dominant print blew out there while table slots stayed fine.
    portraitMat.colorNode = pic.mul(inset).mul(0.3).mul(dimFactor);
    portraitMat.emissiveNode = pic.mul(0.6).mul(inset).mul(this.portraitGlow).mul(dimFactor);
    portraitMat.outputNode = printShoulder();
    const win = new THREE.Mesh(g.window, portraitMat);
    win.position.set(0, WINDOW.y, FACE_Z + 0.0016);
    this.body.add(win);

    // plaque
    const pTex = plaqueTexture({
      id: spec.id,
      name: spec.name,
      series: spec.series,
      rarity,
      serial: spec.serial ?? serialFromId(spec.id),
      medium: spec.medium,
    });
    const plaqueMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.7, metalness: 0 });
    const pt = texture(pTex);
    plaqueMat.colorNode = pt.rgb.mul(dimFactor);
    plaqueMat.emissiveNode = pt.rgb.mul(rarity === 'mythic' ? 0.5 : 0.16).mul(dimFactor);
    plaqueMat.outputNode = printShoulder();
    const plaque = new THREE.Mesh(g.plaque, plaqueMat);
    plaque.position.set(0, PLAQUE.y, FACE_Z + 0.0016);
    this.body.add(plaque);

    // footer stats
    const fTex = footerTexture({ stats: spec.stats, keys: STAT_KEYS, accent: RARITY[rarity].accent });
    const footerMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
    const ft = texture(fTex);
    footerMat.colorNode = ft.rgb.mul(dimFactor);
    footerMat.emissiveNode = ft.rgb.mul(0.3).mul(dimFactor);
    footerMat.outputNode = printShoulder();
    const footer = new THREE.Mesh(g.footer, footerMat);
    footer.position.set(0, FOOTER.y, FACE_Z + 0.0016);
    this.body.add(footer);

    // physical glass (additive: only reflections + sheen add light)
    const glassMat = new THREE.MeshPhysicalNodeMaterial({
      color: 0x000000,
      metalness: 0,
      roughness: 0.04,
      clearcoat: 1,
      clearcoatRoughness: 0.02,
      ior: 1.52,
      specularIntensity: 1,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const gu = uv();
    const band = smoothstep(0.085, 0.0, abs(gu.x.add(gu.y.mul(0.55)).sub(this.sweepPos)));
    const scratches = smoothstep(0.82, 1.0, mx_noise_float(vec3(gu.x.mul(3.0), gu.y.mul(260.0), 0.0))).mul(0.015);
    // a soft window reflection that walks across the pane with the view angle (the room in the glass)
    const gEye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const gDir = gEye.div(length(gEye));
    const walk = gDir.x.mul(0.9).add(gDir.y.mul(0.5));
    const reflA = smoothstep(0.2, 0.0, abs(gu.x.add(gu.y.mul(0.55)).sub(walk.add(0.95))));
    const reflB = smoothstep(0.05, 0.0, abs(gu.x.add(gu.y.mul(0.55)).sub(walk.add(0.62))));
    const refl = reflA.mul(0.028).add(reflB.mul(0.02));
    glassMat.emissiveNode = vec3(1.0, 0.96, 0.88)
      .mul(band.mul(this.sweepIntensity))
      .add(vec3(scratches, scratches, scratches))
      .add(vec3(0.92, 0.95, 1.0).mul(refl))
      .add(color('#FFF4E0').mul(fresnelNode()).mul(0.05));
    const glass = new THREE.Mesh(g.glass, glassMat);
    glass.position.z = FACE_Z + 0.0125;
    glass.renderOrder = 5;
    this.body.add(glass);

    this.disposables.push(frameMat, backingMat, portraitMat, plaqueMat, footerMat, glassMat, pTex, fTex);

    if (rarity === 'mythic') this.addMotes();
  }

  /** Light gold motes drifting around mythic slabs. */
  private addMotes(): void {
    const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const id = instanceIndex.toFloat().mul(4.0);
    const r1 = hash(id.add(1));
    const r2 = hash(id.add(2));
    const r3 = hash(id.add(3));
    const life = fract(r2.add(time.mul(0.12).mul(r3.add(0.5))));
    const ang = r1.mul(6.283).add(time.mul(r3.sub(0.5).mul(0.9)));
    const radius = float(0.62).add(r3.mul(0.25));
    const x = cos(ang).mul(radius).mul(0.95);
    const y = life.mul(2.0).sub(1.0).mul(0.95);
    const z = sin(ang).mul(0.22).add(0.05);
    mat.positionNode = vec3(x, y, z);
    const fade = smoothstep(0.0, 0.2, life).mul(smoothstep(1.0, 0.7, life));
    const d = length(uv().sub(vec2(0.5, 0.5)));
    mat.colorNode = color('#FFD27A').mul(2.2).mul(this.boost);
    mat.opacityNode = smoothstep(0.5, 0.0, d).mul(fade).mul(float(1).sub(this.dim));
    mat.scaleNode = r1.mul(0.022).add(0.014);
    const motes = new THREE.Sprite(mat);
    motes.count = 30;
    motes.frustumCulled = false;
    motes.renderOrder = 6;
    this.body.add(motes);
    this.disposables.push(mat);
  }

  /** Sets the cover-fit window for a portrait of the given aspect (w/h). */
  fitPortrait(tex: THREE.Texture): void {
    const img = tex.image as { width?: number; height?: number } | undefined;
    const iw = img?.width ?? 1;
    const ih = img?.height ?? 1;
    const ia = iw / ih;
    const wa = WINDOW.w / WINDOW.h;
    if (ia > wa) {
      const rx = wa / ia;
      this.portraitRepeat.value.set(rx, 1);
      this.portraitOffset.value.set((1 - rx) / 2, 0);
    } else {
      const ry = ia / wa;
      this.portraitRepeat.value.set(1, ry);
      // keep faces: bias the crop towards the top of the image
      this.portraitOffset.value.set(0, (1 - ry) * 0.88);
    }
  }

  setPortrait(tex: THREE.Texture): void {
    this.portraitNode.value = tex;
    this.fitPortrait(tex);
  }

  /** Glass sheen sweep (tactile collectible glint). */
  sweep(duration = 0.9, intensity = 1.6): void {
    gsap.killTweensOf(this.sweepPos);
    gsap.killTweensOf(this.sweepIntensity);
    this.sweepPos.value = -0.3;
    this.sweepIntensity.value = intensity;
    gsap.to(this.sweepPos, { value: 1.9, duration, ease: 'power2.inOut' });
    gsap.to(this.sweepIntensity, { value: 0, duration: duration * 0.4, delay: duration * 0.6 });
  }

  /** Emission pulse (rarity rim, kintsugi, iridescence). */
  pulse(peak = 3, duration = 0.8): void {
    gsap.killTweensOf(this.boost);
    this.boost.value = peak;
    gsap.to(this.boost, { value: 1, duration, ease: 'power2.out' });
  }

  setHover(on: boolean): void {
    if (on === this.hovered) return;
    this.hovered = on;
    this.hoverTween?.kill();
    this.hoverTween = gsap.to(this.body.position, { z: on ? 0.06 : 0, duration: 0.25, ease: 'power2.out' });
    if (on) this.sweep(0.7, 1.1);
  }

  setDim(amount: number, duration = 0.4): void {
    gsap.to(this.dim, { value: amount, duration, ease: 'power2.out' });
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}

/* ── factory ────────────────────────────────────────────────────────────── */
/** Renderer-side warm-up services (callbacks keep the factory renderer-agnostic; the FX lab runs without them). */
export interface SlabWarmHooks {
  /** Pre-builds shaders, pipelines and texture uploads for an object that is about to be shown. */
  compile(object: THREE.Object3D): Promise<void>;
  /** Uploads a texture (+ mipmaps) to the GPU ahead of its first render. */
  upload(texture: THREE.Texture): void;
}

export class SlabFactory {
  private readonly loader = new THREE.TextureLoader();
  private readonly cache = new Map<string, Promise<THREE.Texture>>();
  private readonly resolved = new Map<string, THREE.Texture>();
  private readonly maxAnisotropy: number;
  private readonly blank: THREE.Texture;
  private warm: SlabWarmHooks | null = null;
  /** Slabs built + precompiled ahead of their reveal (each consumed once by createReady). */
  private readonly prepared = new Map<string, Promise<Slab>>();
  /** One never-shown slab per rarity: keeps the shared slab programs referenced for the session. */
  private readonly anchors: Slab[] = [];

  constructor(maxAnisotropy = 8) {
    this.maxAnisotropy = maxAnisotropy;
    const c = document.createElement('canvas');
    c.width = c.height = 4;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#1a1b1f';
    ctx.fillRect(0, 0, 4, 4);
    this.blank = new THREE.CanvasTexture(c);
    this.blank.colorSpace = THREE.SRGBColorSpace;
  }

  /** Wire the renderer: portraits are decoded + uploaded when loaded, slabs are compiled before they are handed out. */
  attachWarmup(hooks: SlabWarmHooks): void {
    this.warm = hooks;
  }

  /** Load (and cache) a local portrait; resolves to a monogram if the file cannot decode. */
  loadPortrait(spec: Pick<SlabSpec, 'imagePath' | 'name' | 'vfx'>): Promise<THREE.Texture> {
    const key = spec.imagePath;
    const hit = this.cache.get(key);
    if (hit) return hit;
    const p = new Promise<THREE.Texture>((resolve) => {
      this.loader.load(
        key,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.anisotropy = this.maxAnisotropy;
          tex.generateMipmaps = true;
          tex.minFilter = THREE.LinearMipmapLinearFilter;
          // decode off the main thread, then upload (+ mipmaps) now instead of on the reveal frame
          void decodeImage(tex.image).then(() => {
            try {
              this.warm?.upload(tex);
            } catch (err) {
              console.warn(`[SlabFactory] early upload skipped: ${key}`, err);
            }
            this.resolved.set(key, tex);
            resolve(tex);
          });
        },
        undefined,
        () => {
          console.warn(`[SlabFactory] portrait failed: ${key}`);
          const t = monogramPortrait({ name: spec.name, primary: spec.vfx.primaryColor, secondary: spec.vfx.secondaryColor });
          this.resolved.set(key, t);
          resolve(t);
        },
      );
    });
    this.cache.set(key, p);
    return p;
  }

  /** Warm the cache for a list of characters (e.g. the match pool). */
  async preload(
    specs: Pick<SlabSpec, 'imagePath' | 'name' | 'vfx'>[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<void> {
    let done = 0;
    await Promise.all(
      specs.map((s) =>
        this.loadPortrait(s).then(() => {
          done++;
          onProgress?.(done, specs.length);
        }),
      ),
    );
  }

  /**
   * Bound portrait memory across many rematches / gallery sessions: drop the oldest cached portraits
   * beyond `max` (each 640×768 portrait is ≈2.6 MB of VRAM with mips + its decoded image), never touching
   * `keep`. Call when no live slab needs the dropped ones (match start); if one still does, three simply
   * re-uploads it from its image on next use.
   */
  trim(keep: Iterable<string>, max = 40): number {
    const keepSet = new Set(keep);
    let excess = this.resolved.size - max;
    let evicted = 0;
    for (const [key, tex] of this.resolved) {
      if (excess <= 0) break;
      if (keepSet.has(key)) continue;
      this.resolved.delete(key);
      this.cache.delete(key);
      tex.dispose();
      excess--;
      evicted++;
    }
    return evicted;
  }

  /** Create a slab immediately; the portrait streams in if not yet cached. */
  create(spec: SlabSpec): Slab {
    const cached = this.resolved.get(spec.imagePath);
    const slab = new Slab(spec, cached ?? this.blank);
    if (cached) slab.fitPortrait(cached);
    else slab.ready = this.loadPortrait(spec).then((t) => slab.setPortrait(t));
    return slab;
  }

  /**
   * Create a slab once its portrait is decoded and (with warm hooks) its shaders/pipelines are compiled,
   * so its first frame on screen does no codegen, shader compile or texture upload.
   * Picks up a slab built ahead of time by `prepare()`.
   */
  createReady(spec: SlabSpec): Promise<Slab> {
    const ahead = this.prepared.get(spec.id);
    if (ahead) {
      this.prepared.delete(spec.id);
      return ahead;
    }
    return this.build(spec);
  }

  /** Build + precompile a slab in the background (the next draw / reroll spare while the player decides). */
  prepare(spec: SlabSpec): void {
    if (!this.prepared.has(spec.id)) this.prepared.set(spec.id, this.build(spec));
  }

  /** Dispose slabs prepared for reveals that will not happen (match aborted / restarted). */
  discardPrepared(): void {
    for (const p of this.prepared.values()) void p.then((s) => s.dispose());
    this.prepared.clear();
  }

  /** Stream portraits one at a time, idle-paced, so background loading never competes with a reveal. */
  async stream(specs: Pick<SlabSpec, 'imagePath' | 'name' | 'vfx'>[]): Promise<void> {
    for (const s of specs) {
      if (this.cache.has(s.imagePath)) continue;
      await this.loadPortrait(s);
      await idle();
    }
  }

  /**
   * Boot warm-up: compile one slab per rarity (frame, rim line, backing, portrait, plaque, footer, glass,
   * mythic motes) so no rarity compiles shaders on its first reveal. These slabs are never disposed: their
   * live materials keep the shared programs referenced for the whole session. Returns the staging group so
   * the caller can also draw it once behind the boot curtain (shadow-pass variants), or null if already done.
   */
  async warmup(): Promise<THREE.Group | null> {
    if (!this.warm || this.anchors.length) return null;
    const stage = new THREE.Group();
    stage.name = 'slab-warmup';
    const stats = Object.fromEntries(STAT_KEYS.map((k) => [k, 50])) as Record<StatKey, number>;
    for (const rarity of ['common', 'rare', 'epic', 'mythic'] as const) {
      const slab = new Slab(
        {
          id: `warmup-${rarity}`,
          name: 'Archive',
          series: 'Warm-up',
          rarity,
          stats,
          vfx: { primaryColor: '#808080', secondaryColor: '#404040' },
          imagePath: '',
        },
        this.blank,
      );
      this.anchors.push(slab);
      stage.add(slab.group);
    }
    await this.warm.compile(stage);
    stage.traverse((o) => (o.frustumCulled = false));
    return stage;
  }

  private async build(spec: SlabSpec): Promise<Slab> {
    const tex = await this.loadPortrait(spec);
    const slab = new Slab(spec, tex);
    slab.fitPortrait(tex);
    if (this.warm) {
      try {
        await this.warm.compile(slab.group);
      } catch (err) {
        console.warn(`[SlabFactory] precompile failed: ${spec.id}`, err);
      }
    }
    return slab;
  }
}

/* ── helpers ────────────────────────────────────────────────────────────── */
/** HTMLImageElement.decode(): decodes off the main thread so the GPU upload doesn't stall on it. */
function decodeImage(image: unknown): Promise<void> {
  const img = image as { decode?: () => Promise<void> } | null | undefined;
  return img && typeof img.decode === 'function' ? img.decode().catch(() => undefined) : Promise.resolve();
}

/** Resolves on the next idle period (bounded) so background work yields to animation frames. */
function idle(timeout = 200): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout });
    else setTimeout(resolve, 32);
  });
}

function serialFromId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) % 9973;
  return h;
}

function rrShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  rrTrace(s, w, h, r);
  return s;
}

function rrPath(w: number, h: number, r: number): THREE.Path {
  const p = new THREE.Path();
  rrTrace(p, w, h, r);
  return p;
}

function rrTrace(p: THREE.Path, w: number, h: number, r: number): void {
  const x = -w / 2;
  const y = -h / 2;
  p.moveTo(x + r, y);
  p.lineTo(x + w - r, y);
  p.quadraticCurveTo(x + w, y, x + w, y + r);
  p.lineTo(x + w, y + h - r);
  p.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  p.lineTo(x + r, y + h);
  p.quadraticCurveTo(x, y + h, x, y + h - r);
  p.lineTo(x, y + r);
  p.quadraticCurveTo(x, y, x + r, y);
}
