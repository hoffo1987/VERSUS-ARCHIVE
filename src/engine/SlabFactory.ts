import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  color,
  float,
  vec2,
  vec3,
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
      m.emissiveNode = mx_hsvtorgb(vec3(hue, 0.55, 1.0)).mul(fres.mul(0.55).add(0.03)).mul(boost);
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
      m.emissiveNode = color('#E6B84C').mul(vein).mul(pulse.mul(1.8).add(0.7)).mul(boost);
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
    const pUv = uv().mul(this.portraitRepeat).add(this.portraitOffset);
    const portraitTex = texture(portrait, pUv);
    this.portraitNode = portraitTex;
    const u = uv();
    const edge = min(min(u.x, float(1).sub(u.x)), min(u.y, float(1).sub(u.y)));
    const inset = smoothstep(0.0, 0.07, edge).mul(0.4).add(0.6);
    // Transparent wiki cut-outs are composited on a typographic backdrop in the character's colours.
    const top = color(spec.vfx.primaryColor).mul(0.5);
    const bottom = color(spec.vfx.secondaryColor).mul(0.18);
    const grad = mix(bottom, top, u.y.pow(1.4));
    const glow = smoothstep(0.75, 0.0, length(u.sub(vec2(0.5, 0.7)).mul(vec2(1.0, 1.35)))).mul(0.55);
    const cell = fract(u.mul(vec2(34.0, 40.0))).sub(0.5);
    const dotR = mix(float(0.06), float(0.36), float(1).sub(u.y));
    const dots = smoothstep(dotR, dotR.sub(0.06), length(cell)).mul(0.07);
    const backdrop = grad.add(top.mul(glow)).add(vec3(dots, dots, dots));
    const pic = mix(backdrop, portraitTex.rgb, portraitTex.a);
    const portraitMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0 });
    portraitMat.colorNode = pic.mul(inset).mul(dimFactor);
    portraitMat.emissiveNode = pic.mul(0.42).mul(inset).mul(this.portraitGlow).mul(dimFactor);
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
    const plaque = new THREE.Mesh(g.plaque, plaqueMat);
    plaque.position.set(0, PLAQUE.y, FACE_Z + 0.0016);
    this.body.add(plaque);

    // footer stats
    const fTex = footerTexture({ stats: spec.stats, keys: STAT_KEYS, accent: RARITY[rarity].accent });
    const footerMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
    const ft = texture(fTex);
    footerMat.colorNode = ft.rgb.mul(dimFactor);
    footerMat.emissiveNode = ft.rgb.mul(0.3).mul(dimFactor);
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
    glassMat.emissiveNode = vec3(1.0, 0.96, 0.88)
      .mul(band.mul(this.sweepIntensity))
      .add(vec3(scratches, scratches, scratches))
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
export class SlabFactory {
  private readonly loader = new THREE.TextureLoader();
  private readonly cache = new Map<string, Promise<THREE.Texture>>();
  private readonly resolved = new Map<string, THREE.Texture>();
  private readonly maxAnisotropy: number;
  private readonly blank: THREE.Texture;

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
          this.resolved.set(key, tex);
          resolve(tex);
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

  /** Create a slab immediately; the portrait streams in if not yet cached. */
  create(spec: SlabSpec): Slab {
    const cached = this.resolved.get(spec.imagePath);
    const slab = new Slab(spec, cached ?? this.blank);
    if (cached) slab.fitPortrait(cached);
    else slab.ready = this.loadPortrait(spec).then((t) => slab.setPortrait(t));
    return slab;
  }

  /** Create a slab once its portrait is decoded. */
  async createReady(spec: SlabSpec): Promise<Slab> {
    const tex = await this.loadPortrait(spec);
    const slab = new Slab(spec, tex);
    slab.fitPortrait(tex);
    return slab;
  }
}

/* ── helpers ────────────────────────────────────────────────────────────── */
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
