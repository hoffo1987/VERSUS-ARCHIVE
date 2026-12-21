import * as THREE from 'three/webgpu';
import type { EntranceContext } from '../types';
import type { FxScope } from '../VFXManager';
import type { GlowMaterialHandle } from '../meshFx';
import { toVec3, type BurstOptions, type Range, type Vec3In } from '../particles';
import { mixHex, slabPoint } from '../choreo';
import { DEVICE } from '../../engine/device';
import { isCrisp, plateMaterial } from '../plate';
import { SLAB } from '../../engine/layout';

/**
 * FIRME D'ARCHIVIO — signature kit.
 *
 * A signature is a character-specific flourish layered on top of the card choreography
 * (Spider-Man's web lines, Wolverine's three claws, Mario's coin, Spike's cigarette smoke...).
 * The player owns the slab's motion. The signature adds the effects around it.
 *
 * CONTRACT (every SigFn):
 *  - Fires once at the `sig` label. The optional `intro` starts when the card appears (`reveal`),
 *    after any Epic prologue. Sequence everything on `s.tl` (a fresh timeline that starts at fire time,
 *    killed on skip) with `s.tl.call(fn, [], t)` / `s.tl.to(...)` / the helpers below.
 *  - NEVER move, rotate or scale `ctx.slab.group` / `ctx.slab.body` (the player owns them) and never
 *    parent anything to the slab. Table slabs only through `fx.jolt` (restored exactly).
 *  - Spawn only through `fx` / the kit (tracked, removed on skip). No scene.add, no new lights (fx.light).
 *  - Do not touch post / ambience / key lamp (fx.post, fx.ambience, fx.key, fx.edgeGlow, fx.cameraTo): the
 *    player and the director drive them. Allowed screen effects: fx.flash (≤ 0.25), fx.shake (≤ 0.25),
 *    fx.fov (≤ 3), fx.shock, fx.hitStop (≤ 0.05 s).
 *  - Materials ONLY from the kit (`spriteMat`, `glowMat`, `solidMat`, or the helpers that use them): they
 *    share a handful of GPU programs warmed at boot, so a signature never stalls the first frame on a shader
 *    compile. No custom TSL node graphs, no other material classes.
 *  - Visible for ~0.4–1.0 s after firing; every custom object is faded and removed (`s.drop(obj, t)`) within
 *    1.3 s. Use separate materials for objects fading at different times. Particles may linger on their own.
 *  - SFX: the player already plays the character's `sfxKey`. A signature may add at most two extra
 *    one-shots from the existing manifest (see config/sfxManifest.ts), quiet (volume ≤ 0.6), pitched with
 *    `rate` to fit (e.g. mythic_coin at rate 1.5 for a coin, ui_click for a lighter, card_whoosh for a throw).
 *  - Scale ambition with `s.k` (rarity): commons are a crisp single idea, rares add a second beat, epics are
 *    small set pieces. Always coherent with the character (weapon, power, catchphrase, iconic object, gag).
 */

export type Rng = () => number;

export interface SigPalette {
  primary: string;
  secondary: string;
  /** primary lifted toward white (readable glows). */
  light: string;
  /** primary pushed hot (near white with a hint of hue). */
  hot: string;
  /** primary pushed toward black (inks, smoke). */
  dark: string;
}

export interface Sig {
  readonly ctx: EntranceContext;
  readonly fx: FxScope;
  /** Fresh timeline starting at fire time (killed on skip, slowed by hit-stop). */
  readonly tl: gsap.core.Timeline;
  /** Rarity weight: common 0.75 · rare 0.9 · epic 1.05 · mythic 1.2. Scale counts / sizes / intensity with it. */
  readonly k: number;
  /** Slab rest centre (world). */
  readonly center: THREE.Vector3;
  /** Pedestal disc top centre (world). */
  readonly disc: THREE.Vector3;
  /** Camera basis at fire time (unit vectors, world). */
  readonly right: THREE.Vector3;
  readonly up: THREE.Vector3;
  /** From the slab toward the camera. */
  readonly toCam: THREE.Vector3;
  readonly c: SigPalette;
  /** Deterministic per-character random in [0, 1). */
  readonly rng: Rng;
  /** Size, reach or placement of a prop. The portrait shot gives a little
   * under one card width on each side. Keep matching contact points together. */
  fit(wide: number, portrait: number): number;
  /**
   * Point in the slab's screen plane around its rest centre: x along `right`, y along `up`, z toward the camera
   * (world units: the slab is 1.0 wide and 1.6 tall, so x = ±0.5 / y = ±0.8 are its edges).
   */
  p(x: number, y: number, z?: number, out?: THREE.Vector3): THREE.Vector3;
  /** Live world point on the slab face (slab-local x/y; edges at ±0.5 / ±0.8), read when called. */
  onSlab(x: number, y: number, z?: number, out?: THREE.Vector3): THREE.Vector3;
  /** Run `fn` at `t` seconds on the signature timeline. */
  at(t: number, fn: () => void): void;
  /** Fade (if it has kit materials) and remove `obj` at `t` (fade duration `fade`). */
  drop(obj: THREE.Object3D, t: number, fade?: number): void;
  /** Keep `obj` facing the camera every frame (for groups not built with `sprite`). */
  billboard(obj: THREE.Object3D): void;
}

export type SigFn = (s: Sig) => void;
export interface SignatureDef {
  main: SigFn;
  /** Optional anticipation, fired right as the entrance starts (the slab is not there yet). */
  intro?: SigFn;
  /** Seconds added to the archetype's `sig` label for `main` (−0.2 … +0.2). */
  offset?: number;
}
export type SignatureEntry = SigFn | SignatureDef;
export type SignatureSet = Record<string, SignatureEntry>;

const RARITY_K = { common: 0.75, rare: 0.9, epic: 1.05, mythic: 1.2 } as const;

/* ── materials (shared programs, warmed at boot by warmSignatureKit) ───────── */

const MAT_KIND = Symbol('sigMat');
type Tagged = { [MAT_KIND]?: 'sprite' | 'solid' | 'glow'; userData: Record<string, unknown> };

/** Flat textured material (canvas sprites, emblems, words). Tween `.opacity` / `.color`. */
export function spriteMat(
  s: Pick<Sig, 'fx'>,
  map: THREE.Texture | null,
  o: { blend?: 'add' | 'alpha'; color?: THREE.ColorRepresentation; opacity?: number } = {},
): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: (o.blend ?? 'add') === 'add' ? THREE.AdditiveBlending : THREE.NormalBlending,
    forceSinglePass: (o.blend ?? 'add') === 'add',
    color: new THREE.Color(o.color ?? '#FFFFFF'),
    opacity: o.opacity ?? 1,
  });
  m.map = map ?? WHITE();
  (m as unknown as Tagged)[MAT_KIND] = 'sprite';
  return s.fx.track(m);
}

/**
 * Additive (or alpha) emissive material for energy shapes: blades of light, rings, orbs, beams.
 * `fresnel` makes the edges glow (energy shells). Tween `h.intensity.value` / `h.opacity.value` / `h.color.value`.
 */
export function glowMat(
  s: Pick<Sig, 'fx'>,
  color: THREE.ColorRepresentation,
  o: { intensity?: number; opacity?: number; fresnel?: boolean; blend?: 'add' | 'alpha' } = {},
): GlowMaterialHandle {
  const h = s.fx.glowMaterial({
    color,
    intensity: o.intensity ?? 2,
    opacity: o.opacity ?? 1,
    fresnelPower: o.fresnel ? 2.5 : 0,
    blending: o.blend ?? 'add',
  });
  (h.material as unknown as Tagged)[MAT_KIND] = 'glow';
  h.material.userData.sigGlow = h;
  return h;
}

/** Lit physical-looking prop material (steel, gold, wood, cloth...). Transparent so it can fade. Tween `.opacity`. */
export function solidMat(
  s: Pick<Sig, 'fx'>,
  color: THREE.ColorRepresentation,
  o: { metal?: number; rough?: number; emissive?: THREE.ColorRepresentation; emissiveIntensity?: number; opacity?: number } = {},
): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({
    color: new THREE.Color(color),
    metalness: o.metal ?? 0.6,
    roughness: o.rough ?? 0.35,
    emissive: new THREE.Color(o.emissive ?? '#000000'),
    emissiveIntensity: o.emissiveIntensity ?? 1,
    transparent: true,
    opacity: o.opacity ?? 1,
    side: THREE.DoubleSide,
  });
  (m as unknown as Tagged)[MAT_KIND] = 'solid';
  return s.fx.track(m);
}

let whiteTex: THREE.DataTexture | null = null;
function WHITE(): THREE.DataTexture {
  if (!whiteTex) {
    whiteTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    // Match the sampling and colour conversion of the canvas sprites used in a real entrance.
    whiteTex.colorSpace = THREE.SRGBColorSpace;
    whiteTex.magFilter = THREE.LinearFilter;
    whiteTex.minFilter = THREE.LinearMipmapLinearFilter;
    whiteTex.generateMipmaps = true;
    whiteTex.needsUpdate = true;
  }
  return whiteTex;
}

/** One mesh per kit program, parked by VFXManager.warmup() so the boot precompile builds them. */
export function warmSignatureKit(fx: FxScope, parent: THREE.Object3D): void {
  const s = { fx };
  const geo = new THREE.PlaneGeometry(0.01, 0.01);
  const mats: THREE.Material[] = [
    spriteMat(s, null, { blend: 'add', opacity: 0 }),
    spriteMat(s, null, { blend: 'alpha', opacity: 0 }),
    glowMat(s, '#FFFFFF', { opacity: 0 }).material,
    glowMat(s, '#FFFFFF', { opacity: 0, fresnel: true }).material,
    glowMat(s, '#FFFFFF', { opacity: 0, blend: 'alpha' }).material,
    glowMat(s, '#FFFFFF', { opacity: 0, fresnel: true, blend: 'alpha' }).material,
    solidMat(s, '#808080', { opacity: 0 }),
  ];
  // the thick cut-out (crisp alpha sprites, the halftone lettering), with and without the depth test
  if (!DEVICE.handheld) {
    // A zero metalness value changes Three's material cache key.
    if (fx.vfx.rm.backend === 'webgpu') mats.push(solidMat(s, '#808080', { opacity: 0, metal: 0 }));
    for (const depthTest of [true, false]) {
      const p = fx.track(plateMaterial(WHITE(), { w: 0.01, h: 0.01, depth: 0.001, opacity: 0 }));
      p.depthTest = depthTest;
      mats.push(p);
    }
  }
  for (const m of mats) {
    const mesh = new THREE.Mesh(geo, m);
    mesh.userData.sharedGeometry = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
    // Mirrored sprites and the two faces of solid wings need the opposite
    // winding in WebGPU, even when both sides use the same material.
    const kind = (m as unknown as Tagged)[MAT_KIND];
    if ((kind === 'sprite' && m.blending === THREE.NormalBlending) ||
        (kind === 'solid' && !DEVICE.handheld && fx.vfx.rm.backend === 'webgpu')) {
      const mirrored = new THREE.Mesh(geo, m);
      mirrored.userData.sharedGeometry = true;
      mirrored.frustumCulled = false;
      mirrored.scale.x = -1;
      parent.add(mirrored);
    }
  }
  fx.track(geo);
}

/* ── canvas drawing ─────────────────────────────────────────────────────── */

export const FONTS = {
  display: `Oswald, "Arial Black", Impact, sans-serif`,
  syne: `Syne, "Arial Black", sans-serif`,
  mono: `"JetBrains Mono", ui-monospace, monospace`,
  serif: `Georgia, "Times New Roman", serif`,
  /** CJK glyphs (kanji / kana): falls back on the system's Japanese fonts. */
  cjk: `"Noto Serif JP", "Yu Mincho", "Hiragino Mincho ProN", "MS Mincho", "Noto Sans CJK JP", serif`,
} as const;

export type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;

/** Canvas texture (sRGB, tracked by the scope). `px` is the canvas width; height follows `aspect` (h / w). */
export function canvasTex(s: Pick<Sig, 'fx'>, draw: Draw, px = 256, aspect = 1): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(8, Math.round(px));
  canvas.height = Math.max(8, Math.round(px * aspect));
  // These are drawn once, then read by isCrisp or uploaded to a texture.
  // Keep the new paths and gradients off the GPU queue during the entrance.
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  c.lineJoin = 'round';
  c.lineCap = 'round';
  draw(c, canvas.width, canvas.height);
  const tex = s.fx.track(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft glow around whatever `fn` draws (canvas shadow blur). */
export function glow(c: CanvasRenderingContext2D, color: string, blur: number, fn: () => void): void {
  c.save();
  c.shadowColor = color;
  c.shadowBlur = blur;
  fn();
  c.restore();
}

/**
 * Draw an SVG path string (`d`, in its own units) scaled by `scale` and offset to (x, y).
 * Great for silhouettes and emblems: `path(c, 'M0 0 L10 0 L5 9 Z', { x: 128, y: 128, scale: 10, fill: '#fff' })`.
 */
export function path(
  c: CanvasRenderingContext2D,
  d: string,
  o: { x?: number; y?: number; scale?: number; rotate?: number; fill?: string; stroke?: string; lineWidth?: number; center?: boolean } = {},
): void {
  const p = new Path2D(d);
  c.save();
  c.translate(o.x ?? 0, o.y ?? 0);
  if (o.rotate) c.rotate(o.rotate);
  const sc = o.scale ?? 1;
  c.scale(sc, sc);
  if (o.fill) {
    c.fillStyle = o.fill;
    c.fill(p);
  }
  if (o.stroke) {
    c.strokeStyle = o.stroke;
    c.lineWidth = (o.lineWidth ?? 2) / sc;
    c.stroke(p);
  }
  c.restore();
}

/** Closed polygon through `pts` (canvas px). */
export function poly(c: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], o: { fill?: string; stroke?: string; lineWidth?: number } = {}): void {
  if (!pts.length) return;
  c.beginPath();
  c.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) c.lineTo(pts[i]![0], pts[i]![1]);
  c.closePath();
  if (o.fill) {
    c.fillStyle = o.fill;
    c.fill();
  }
  if (o.stroke) {
    c.strokeStyle = o.stroke;
    c.lineWidth = o.lineWidth ?? 2;
    c.stroke();
  }
}

/** n-pointed star outline points (canvas px). */
export function starPts(cx: number, cy: number, rOuter: number, rInner: number, n = 5, rot = -Math.PI / 2): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? rInner : rOuter;
    const a = rot + (i * Math.PI) / n;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** Regular polygon points (canvas px). */
export function ngonPts(cx: number, cy: number, r: number, n: number, rot = -Math.PI / 2): [number, number][] {
  const pts: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = rot + (i * Math.PI * 2) / n;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }
  return pts;
}

/** Centered text. `size` in px; `font` a FONTS key or a CSS family list. */
export function text(
  c: CanvasRenderingContext2D,
  str: string,
  o: {
    x: number;
    y: number;
    size: number;
    font?: keyof typeof FONTS | string;
    weight?: number | string;
    fill?: string;
    stroke?: string;
    lineWidth?: number;
    align?: CanvasTextAlign;
    italic?: boolean;
    /** Horizontal shear (comic lettering), e.g. -0.2. */
    skew?: number;
    maxWidth?: number;
  },
): void {
  const fam = o.font && o.font in FONTS ? FONTS[o.font as keyof typeof FONTS] : (o.font ?? FONTS.display);
  c.save();
  c.font = `${o.italic ? 'italic ' : ''}${o.weight ?? 700} ${o.size}px ${fam}`;
  c.textAlign = o.align ?? 'center';
  c.textBaseline = 'middle';
  c.translate(o.x, o.y);
  if (o.skew) c.transform(1, 0, o.skew, 1, 0, 0);
  if (o.stroke) {
    c.strokeStyle = o.stroke;
    c.lineWidth = o.lineWidth ?? Math.max(2, o.size * 0.08);
    c.strokeText(str, 0, 0, o.maxWidth);
  }
  if (o.fill ?? !o.stroke) {
    c.fillStyle = o.fill ?? '#FFFFFF';
    c.fillText(str, 0, 0, o.maxWidth);
  }
  c.restore();
}

/** Radial soft blob (glow sprite base). */
export function radial(c: CanvasRenderingContext2D, cx: number, cy: number, r: number, stops: readonly (readonly [number, string])[]): void {
  const g = c.createRadialGradient(cx, cy, 0, cx, cy, r);
  for (const [o, col] of stops) g.addColorStop(o, col);
  c.fillStyle = g;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.fill();
}

/* ── sprites & emblems ──────────────────────────────────────────────────── */

export interface SpriteHandle {
  /** Position / scale this (billboarded unless `billboard: false`). */
  obj: THREE.Group;
  /** The plane (child of obj): rotate `.rotation.z` to spin it in its own plane. */
  mesh: THREE.Mesh;
  /** a flat sprite, or (crisp alpha cut-outs on computers) a thick card lit by the room: both tint with `.color` */
  mat: THREE.MeshBasicNodeMaterial | THREE.MeshStandardNodeMaterial;
}

export type Where = 'center' | 'behind' | 'front' | 'above' | 'below' | 'left' | 'right' | 'floor';

/** World position for a placement preset around the slab (floor = pedestal disc, lying flat). */
export function placeAt(s: Sig, where: Where, out = new THREE.Vector3()): THREE.Vector3 {
  switch (where) {
    case 'center':
      return out.copy(s.center);
    case 'behind':
      return s.p(0, 0.05, -0.45, out);
    case 'front':
      return s.p(0, 0, 0.55, out);
    case 'above':
      return s.p(0, 1.15, 0.05, out);
    case 'below':
      return s.p(0, -1.0, 0.15, out);
    case 'left':
      return s.p(-1.05, 0, 0.05, out);
    case 'right':
      return s.p(1.05, 0, 0.05, out);
    case 'floor':
      return out.copy(s.disc).setY(s.disc.y + 0.012);
  }
}

/**
 * A flat canvas-drawn plane: glyphs, emblems, silhouettes, words, decals.
 * `w` is the world width; height follows the canvas aspect. Billboarded by default; `floor: true` lays it flat
 * on the pedestal disc instead (then `billboard` is ignored).
 */
export function sprite(
  s: Sig,
  o: {
    draw: Draw;
    w: number;
    /** canvas height / width (default 1). */
    aspect?: number;
    px?: number;
    at?: Vec3In;
    where?: Where;
    blend?: 'add' | 'alpha';
    color?: THREE.ColorRepresentation;
    opacity?: number;
    billboard?: boolean;
    floor?: boolean;
    renderOrder?: number;
    /** thickness of a crisp alpha cut-out (world units; 0 keeps it flat). Default: 5 % of `w` when crisp. */
    depth?: number;
  },
): SpriteHandle {
  const aspect = o.aspect ?? 1;
  // a crisp cut-out drawn in ink (not light) stands in the room as a thick card; light and soft shapes stay flat
  const blend = o.blend ?? 'add';
  const canExtrude = blend === 'alpha' && !DEVICE.handheld && !o.floor && o.where !== 'floor';
  const tex = canvasTex(s, o.draw, o.px ?? 256, aspect);
  const depth = canExtrude ? (o.depth ?? (isCrisp(tex.image as HTMLCanvasElement) ? Math.min(0.08, o.w * 0.05) : 0)) : 0;
  let mat: SpriteHandle['mat'];
  if (depth > 0) {
    mat = s.fx.track(plateMaterial(tex, { w: o.w, h: o.w * aspect, depth, opacity: o.opacity ?? 1, glow: 0.7 }));
    if (o.color !== undefined) mat.color.set(o.color);
  } else {
    mat = spriteMat(s, tex, { blend: o.blend, color: o.color, opacity: o.opacity ?? 1 });
  }
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(o.w, o.w * aspect), mat);
  mesh.renderOrder = o.renderOrder ?? 30;
  mesh.frustumCulled = false;
  const obj = s.fx.add(new THREE.Group());
  obj.add(mesh);
  const floor = o.floor ?? o.where === 'floor';
  if (o.at) toVec3(o.at, obj.position);
  else placeAt(s, o.where ?? 'behind', obj.position);
  if (floor) obj.rotation.set(-Math.PI / 2, 0, 0);
  else if (o.billboard !== false) s.billboard(obj);
  else obj.quaternion.copy(s.fx.camera.quaternion);
  return { obj, mesh, mat };
}

/**
 * Emblem: a glyph that pops in around the slab, holds, then fades and is removed.
 * Default timing: pop at `t`, hold `hold` s, fade 0.25 s.
 */
export function emblem(
  s: Sig,
  draw: Draw,
  o: {
    t?: number;
    w?: number;
    aspect?: number;
    px?: number;
    where?: Where;
    at?: Vec3In;
    blend?: 'add' | 'alpha';
    color?: THREE.ColorRepresentation;
    opacity?: number;
    hold?: number;
    /** Radians per second around its own normal. */
    spin?: number;
    pop?: number;
    ease?: string;
    /** Extra growth while held (scale multiplier reached at the end). */
    drift?: number;
    renderOrder?: number;
  } = {},
): SpriteHandle {
  const t = o.t ?? 0;
  const h = sprite(s, {
    draw,
    w: o.w ?? 1.6,
    aspect: o.aspect,
    px: o.px,
    at: o.at,
    where: o.where ?? 'behind',
    blend: o.blend,
    color: o.color,
    opacity: 0,
    renderOrder: o.renderOrder,
  });
  const peak = o.opacity ?? 1;
  const hold = o.hold ?? 0.45;
  const pop = o.pop ?? 0.18;
  h.obj.scale.setScalar(0.001);
  s.tl.set(h.mat, { opacity: peak }, t);
  s.tl.fromTo(h.obj.scale, { x: 0.4, y: 0.4, z: 0.4 }, { x: 1, y: 1, z: 1, duration: pop, ease: o.ease ?? 'back.out(2.2)', immediateRender: false }, t);
  if (o.drift && o.drift !== 1) s.tl.to(h.obj.scale, { x: o.drift, y: o.drift, z: o.drift, duration: hold + 0.25, ease: 'power1.out' }, t + pop);
  if (o.spin) s.tl.to(h.mesh.rotation, { z: o.spin * (pop + hold + 0.25), duration: pop + hold + 0.25, ease: 'none' }, t);
  s.drop(h.obj, t + pop + hold, 0.25);
  return h;
}

/** A word / catchphrase / kanji that slams in (display font by default) and fades. */
export function word(
  s: Sig,
  str: string,
  o: {
    t?: number;
    w?: number;
    where?: Where;
    at?: Vec3In;
    fill?: string;
    stroke?: string;
    font?: keyof typeof FONTS | string;
    weight?: number | string;
    skew?: number;
    blend?: 'add' | 'alpha';
    hold?: number;
    /** canvas height / width (default 0.32). */
    aspect?: number;
    italic?: boolean;
    /** Paint a soft glow of this colour behind the letters. */
    halo?: string;
  } = {},
): SpriteHandle {
  const aspect = o.aspect ?? 0.32;
  const draw: Draw = (c, w, h) => {
    const size = Math.min(h * 0.78, (w * 1.6) / Math.max(1, str.length));
    const opts = {
      x: w / 2,
      y: h / 2,
      size,
      font: o.font ?? 'display',
      weight: o.weight ?? 700,
      skew: o.skew,
      italic: o.italic,
      fill: o.fill ?? '#FFFFFF',
      stroke: o.stroke,
      lineWidth: size * 0.12,
      maxWidth: w * 0.94,
    } as const;
    if (o.halo) glow(c, o.halo, size * 0.35, () => text(c, str, opts));
    else text(c, str, opts);
  };
  const narrow = s.ctx.rarity === 'mythic' ? 0 : 1 - THREE.MathUtils.smoothstep(s.fx.camera.aspect, 0.46, 0.79);
  const width = o.w ?? 1.5;
  const w = THREE.MathUtils.lerp(width, Math.min(width, 2.03), narrow);
  const h = emblem(s, draw, {
    t: o.t,
    w,
    aspect,
    px: 512,
    where: o.where ?? 'above',
    at: o.at,
    blend: o.blend ?? 'alpha',
    hold: o.hold ?? 0.5,
    pop: 0.16,
    ease: narrow > 0.5 ? 'back.out(1.35)' : 'back.out(3)',
  });
  if (narrow) {
    // Measure along the camera basis at launch, as for s.p(). Leave room for
    // the overshoot and the closing dolly. Long side captions arc above the
    // nameplate instead of sliding across the face. Keep the original depth.
    const offset = h.obj.position.clone().sub(s.center);
    const x = offset.dot(s.right), y = offset.dot(s.up);
    const limit = Math.max(0, 1.14 - w * 0.55);
    const dx = THREE.MathUtils.clamp(x, -limit, limit) - x;
    h.obj.position.addScaledVector(s.right, dx * narrow);
    if (Math.abs(dx) > 0.015 && limit - 0.5 * w < 0.56 && Math.abs(y) < 1.08) {
      const top = y < -0.3 ? -1.02 : 1.13;
      h.obj.position.addScaledVector(s.up, (top - y) * narrow);
    }
  }
  return h;
}

/* ── 3D props ───────────────────────────────────────────────────────────── */

/** Extruded flat shape from canvas-like points (units: world). Depth along +z; centred on its bounds. */
export function shapeGeo(pts: readonly (readonly [number, number])[], depth = 0.03, bevel = 0): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
    curveSegments: 6,
  });
  g.center();
  return g;
}

/** World-space star / n-gon point lists for shapeGeo. */
export function starShape(rOuter: number, rInner: number, n = 5): [number, number][] {
  return starPts(0, 0, rOuter, rInner, n, Math.PI / 2);
}

/** A mesh added to the FX root (or `parent`), positioned at `at`. */
export function prop(s: Sig, geo: THREE.BufferGeometry, mat: THREE.Material, at?: Vec3In, parent?: THREE.Object3D): THREE.Mesh {
  const m = s.fx.add(new THREE.Mesh(geo, mat), parent);
  m.frustumCulled = false;
  if (at) toVec3(at, m.position);
  return m;
}

/**
 * Fly `obj` from → to between t and t + dur on a parabolic arc (`arc` = apex height in world units),
 * optionally spinning (`spin` radians per second around each local axis) and leaving a ribbon trail.
 */
export function fly(
  s: Sig,
  obj: THREE.Object3D,
  o: {
    from: Vec3In;
    to: Vec3In;
    t?: number;
    dur?: number;
    arc?: number;
    ease?: string;
    spin?: readonly [number, number, number];
    trail?: { color: THREE.ColorRepresentation; width?: number; length?: number; intensity?: number };
    onArrive?: () => void;
  },
): void {
  const a = toVec3(o.from);
  const b = toVec3(o.to);
  const t = o.t ?? 0;
  const dur = o.dur ?? 0.35;
  const arc = o.arc ?? 0;
  const mid = a.clone().lerp(b, 0.5);
  mid.y += arc * 2;
  const r0 = obj.rotation.clone();
  const st = { u: 0 };
  obj.position.copy(a);
  if (t > 0) obj.visible = false;
  let stopTrail: ((fade?: number) => void) | null = null;
  s.tl.call(
    () => {
      obj.visible = true;
      if (o.trail) stopTrail = s.fx.trail(obj, { color: o.trail.color, width: o.trail.width ?? 0.06, length: o.trail.length ?? 12, intensity: o.trail.intensity ?? 1.6 });
    },
    [],
    t,
  );
  s.tl.to(
    st,
    {
      u: 1,
      duration: dur,
      ease: o.ease ?? 'power1.inOut',
      onUpdate: () => {
        const u = st.u;
        const iu = 1 - u;
        obj.position.set(
          iu * iu * a.x + 2 * iu * u * mid.x + u * u * b.x,
          iu * iu * a.y + 2 * iu * u * mid.y + u * u * b.y,
          iu * iu * a.z + 2 * iu * u * mid.z + u * u * b.z,
        );
        if (o.spin) {
          const el = u * dur;
          obj.rotation.set(r0.x + o.spin[0] * el, r0.y + o.spin[1] * el, r0.z + o.spin[2] * el);
        }
      },
    },
    t,
  );
  s.tl.call(
    () => {
      stopTrail?.(0.2);
      o.onArrive?.();
    },
    [],
    t + dur,
  );
}

/**
 * Orbit `objs` evenly around `center` in the plane spanned by `axisA`/`axisB` (default: the slab's screen plane,
 * i.e. right/up; pass s.right + toCam for a horizontal ring around the slab).
 */
export function orbit(
  s: Sig,
  objs: readonly THREE.Object3D[],
  o: {
    t?: number;
    dur?: number;
    radius?: number | [number, number];
    speed?: number;
    center?: Vec3In;
    axisA?: THREE.Vector3;
    axisB?: THREE.Vector3;
    phase?: number;
    /** Ellipse squash on axisB (1 = circle). */
    squash?: number;
    /** Make each object face along its path. */
    face?: boolean;
  },
): void {
  const c0 = o.center ? toVec3(o.center) : s.center.clone();
  const A = (o.axisA ?? s.right).clone().normalize();
  const B = (o.axisB ?? s.up).clone().normalize();
  const t = o.t ?? 0;
  const dur = o.dur ?? 0.8;
  const r0 = Array.isArray(o.radius) ? o.radius[0] : (o.radius ?? 1.1);
  const r1 = Array.isArray(o.radius) ? o.radius[1] : r0;
  const sp = o.speed ?? 6;
  const sq = o.squash ?? 1;
  const st = { u: 0 };
  const tmp = new THREE.Vector3();
  const look = new THREE.Vector3();
  const n = objs.length;
  s.tl.to(
    st,
    {
      u: 1,
      duration: dur,
      ease: 'none',
      onUpdate: () => {
        const r = r0 + (r1 - r0) * st.u;
        for (let i = 0; i < n; i++) {
          const ang = (o.phase ?? 0) + (i / n) * Math.PI * 2 + st.u * dur * sp;
          const obj = objs[i]!;
          tmp.copy(c0).addScaledVector(A, Math.cos(ang) * r).addScaledVector(B, Math.sin(ang) * r * sq);
          if (o.face) {
            look.copy(c0).addScaledVector(A, Math.cos(ang + 0.1) * r).addScaledVector(B, Math.sin(ang + 0.1) * r * sq);
            obj.position.copy(tmp);
            obj.lookAt(look);
          } else obj.position.copy(tmp);
        }
      },
    },
    t,
  );
}

/** Pop scale in (0 → 1 with overshoot) at t. */
export function popIn(s: Sig, obj: THREE.Object3D, t = 0, dur = 0.2, to = 1, ease = 'back.out(2.4)'): void {
  obj.scale.setScalar(0.001);
  s.tl.to(obj.scale, { x: to, y: to, z: to, duration: dur, ease }, t);
}

/* ── particle presets (all world space, scaled by s.k) ──────────────────── */

type ColorIn = THREE.ColorRepresentation | readonly THREE.ColorRepresentation[];
const n = (s: Sig, count: number) => Math.max(1, Math.round(count * s.k));

export function sparks(
  s: Sig,
  at: Vec3In,
  o: { color?: ColorIn; count?: number; speed?: Range; dir?: Vec3In; cone?: number; size?: Range; gravity?: number; life?: Range } = {},
): void {
  s.fx.burst({
    count: n(s, o.count ?? 24),
    at,
    spread: 0.04,
    velocity: { dir: o.dir ?? [0, 1, 0], cone: o.cone ?? Math.PI, speed: o.speed ?? [2.5, 6] },
    life: o.life ?? [0.2, 0.5],
    size: o.size ?? [0.018, 0.04],
    color: o.color ?? [s.c.light, '#FFF4E0'],
    gravity: o.gravity ?? 5,
    drag: 2.2,
    shape: 'spark',
    stretch: 0.07,
    hot: 0.9,
    intensity: [2.2, 3.4],
  });
}

export function embers(s: Sig, at: Vec3In, o: { color?: ColorIn; count?: number; spread?: number; rise?: Range; life?: Range } = {}): void {
  s.fx.burst({
    count: n(s, o.count ?? 18),
    at,
    spread: o.spread ?? 0.3,
    velocity: { dir: [0, 1, 0], cone: 0.6, speed: o.rise ?? [0.4, 1.4], swirl: [0.2, 0.8] },
    life: o.life ?? [0.6, 1.2],
    size: [0.016, 0.034],
    color: o.color ?? [s.c.light, s.c.primary],
    gravity: -0.6,
    drag: 0.9,
    shape: 'ember',
    hot: 0.6,
    intensity: [1.6, 2.6],
  });
}

export function smoke(s: Sig, at: Vec3In, o: { color?: ColorIn; count?: number; spread?: number; size?: Range; rise?: Range; life?: Range; opacity?: Range } = {}): void {
  s.fx.burst({
    count: n(s, o.count ?? 10),
    at,
    spread: o.spread ?? 0.15,
    velocity: { dir: [0, 1, 0], cone: 0.9, speed: o.rise ?? [0.2, 0.7] },
    life: o.life ?? [0.7, 1.3],
    size: o.size ?? [0.22, 0.42],
    endScale: 2.2,
    color: o.color ?? ['#8C877F', '#6A665F'],
    gravity: -0.3,
    drag: 1.6,
    shape: 'smoke',
    blend: 'alpha',
    spin: [-1, 1],
    intensity: o.opacity ?? [0.18, 0.32],
  });
}

export function shards(s: Sig, at: Vec3In, o: { color?: ColorIn; count?: number; speed?: Range; dir?: Vec3In; cone?: number; size?: Range } = {}): void {
  s.fx.burst({
    count: n(s, o.count ?? 16),
    at,
    spread: 0.08,
    velocity: { dir: o.dir ?? [0, 1, 0], cone: o.cone ?? Math.PI, speed: o.speed ?? [1.2, 3.6] },
    life: [0.5, 1.0],
    size: o.size ?? [0.03, 0.07],
    color: o.color ?? [s.c.light, '#DDE6EE'],
    gravity: 7,
    drag: 0.8,
    shape: 'shard',
    solid: 'glass',
    spin: [-12, 12],
    intensity: [1.2, 2],
  });
}

/** Confetti / petals / feathers / leaves — slow tumbling alpha flakes. */
export function flakes(
  s: Sig,
  at: Vec3In,
  o: { color?: ColorIn; count?: number; spread?: number | readonly [number, number, number]; shape?: 'feather' | 'square' | 'shard' | 'star' | 'dot'; size?: Range; speed?: Range; dir?: Vec3In; cone?: number; gravity?: number; life?: Range; blend?: 'add' | 'alpha' } = {},
): void {
  s.fx.burst({
    count: n(s, o.count ?? 20),
    at,
    spread: o.spread ?? 0.3,
    velocity: { dir: o.dir ?? [0, 1, 0], cone: o.cone ?? 1.2, speed: o.speed ?? [0.6, 2], swirl: [0.3, 1.2] },
    life: o.life ?? [0.9, 1.6],
    size: o.size ?? [0.04, 0.08],
    color: o.color ?? [s.c.primary, s.c.secondary],
    gravity: o.gravity ?? 1.4,
    drag: 1.8,
    shape: o.shape ?? 'feather',
    blend: o.blend ?? 'alpha',
    spin: [-6, 6],
    intensity: (o.blend ?? 'alpha') === 'alpha' ? [0.75, 1] : [1.4, 2.2],
  });
}

/** Tiny glowing motes drifting / swirling (magic dust, spores, fireflies). */
export function motes(s: Sig, at: Vec3In, o: { color?: ColorIn; count?: number; spread?: number | readonly [number, number, number]; speed?: Range; life?: Range; gravity?: number; shape?: 'dot' | 'star' | 'ember' | 'square' | 'ring' } = {}): void {
  s.fx.burst({
    count: n(s, o.count ?? 24),
    at,
    spread: o.spread ?? 0.6,
    velocity: { dir: [0, 1, 0], cone: Math.PI, speed: o.speed ?? [0.1, 0.6], swirl: [0.2, 0.9] },
    life: o.life ?? [0.6, 1.3],
    size: [0.012, 0.03],
    color: o.color ?? [s.c.light, s.c.secondary],
    gravity: o.gravity ?? -0.2,
    drag: 1.2,
    shape: o.shape ?? 'dot',
    intensity: [1.6, 2.8],
  });
}

/** Speed lines streaking along `dir` through `at` (motion blur accents). */
export function streaks(s: Sig, at: Vec3In, dir: Vec3In, o: { color?: ColorIn; count?: number; spread?: number | readonly [number, number, number]; speed?: Range; life?: Range } = {}): void {
  s.fx.burst({
    count: n(s, o.count ?? 14),
    at,
    spread: o.spread ?? 0.5,
    velocity: { dir, cone: 0.05, speed: o.speed ?? [9, 15] },
    life: o.life ?? [0.08, 0.16],
    size: [0.012, 0.022],
    color: o.color ?? [s.c.light, '#FFFFFF'],
    drag: 0.4,
    shape: 'spark',
    stretch: 0.09,
    intensity: [1.8, 2.8],
  });
}

/** Four-point star glint. */
export function glint(s: Sig, at: Vec3In, o: { color?: THREE.ColorRepresentation; size?: number; life?: number } = {}): void {
  s.fx.burst({ count: 1, at, life: o.life ?? 0.35, size: o.size ?? 0.34, endScale: 0.15, color: o.color ?? '#FFFFFF', shape: 'star', intensity: 5, spin: 2.4 });
}

/** Raw burst passthrough with rarity scaling of `count`. */
export function burst(s: Sig, o: BurstOptions): void {
  s.fx.burst({ ...o, count: n(s, o.count) });
}

/* ── the Sig factory ────────────────────────────────────────────────────── */

function strHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fadeTargets(obj: THREE.Object3D, out: { opacity: number }[], glows: { value: number }[]): void {
  obj.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) {
      const g = mat.userData.sigGlow as GlowMaterialHandle | undefined;
      if (g) glows.push(g.opacity);
      else if (mat.transparent) out.push(mat as unknown as { opacity: number });
    }
  });
}

/** How fast a billboard catches up with the camera (1/s), and past what angle (rad) it snaps instead. */
const BILLBOARD_FOLLOW = 6;
const BILLBOARD_SNAP = 0.5;

/** Build the Sig handed to a signature function (fires now). */
export function makeSig(ctx: EntranceContext): Sig {
  const { fx, vfx, character, rest, pedestalTop, colors } = ctx;
  const cam = fx.camera;
  cam.updateMatrixWorld();
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(cam.quaternion).normalize();
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion).normalize();
  const center = rest.position.clone();
  const toCam = new THREE.Vector3().subVectors(cam.position, center).normalize();
  const tl = fx.timeline();
  const unSlow = vfx.registerSlowable(tl, { preserveCues: true });
  tl.eventCallback('onComplete', unSlow);
  fx.onDispose(unSlow);

  const billboards: THREE.Object3D[] = [];
  let hooked = false;

  const prim = colors.primary;
  const c: SigPalette = {
    primary: colors.primaryHex,
    secondary: colors.secondaryHex,
    light: mixHex(prim, '#FFFFFF', 0.4),
    hot: mixHex(prim, '#FFFFFF', 0.72),
    dark: mixHex(prim, '#000000', 0.78),
  };

  const width = THREE.MathUtils.smoothstep(cam.aspect, 0.74, 1.04);
  const s: Sig = {
    ctx,
    fx,
    tl,
    k: RARITY_K[character.rarity],
    center,
    disc: pedestalTop.clone(),
    right,
    up,
    toCam,
    c,
    rng: mulberry(strHash(character.id)),
    fit: (wide, portrait) => THREE.MathUtils.lerp(portrait, wide, width),
    p: (x, y, z = 0, out = new THREE.Vector3()) => out.copy(center).addScaledVector(right, x).addScaledVector(up, y).addScaledVector(toCam, z),
    onSlab: (x, y, z = 0.08, out = new THREE.Vector3()) => slabPoint(ctx, x * (SLAB.W / 1.0), y * (SLAB.H / 1.6), z, out),
    at: (t, fn) => {
      tl.call(fn, [], t);
    },
    drop: (obj, t, fade = 0.2) => {
      const mats: { opacity: number }[] = [];
      const glows: { value: number }[] = [];
      tl.call(
        () => {
          mats.length = 0;
          glows.length = 0;
          fadeTargets(obj, mats, glows);
          if (mats.length) fx.tween(mats, { opacity: 0, duration: fade, ease: 'power1.in' });
          if (glows.length) fx.tween(glows, { value: 0, duration: fade, ease: 'power1.in' });
        },
        [],
        t,
      );
      tl.call(() => fx.remove(obj), [], t + fade + 0.02);
    },
    billboard: (obj) => {
      obj.quaternion.copy(cam.quaternion);
      billboards.push(obj);
      if (hooked) return;
      hooked = true;
      // billboards turn after the camera a beat late, as a card hung in the room would be turned by hand: while
      // the shot moves they show their edge (and a thick one its side); after a cut they snap
      fx.onUpdate((dt) => {
        const k = 1 - Math.exp(-dt * BILLBOARD_FOLLOW);
        for (const b of billboards) {
          if (!b.parent) continue;
          if (ctx.sm.rig.calm || b.quaternion.angleTo(cam.quaternion) > BILLBOARD_SNAP) b.quaternion.copy(cam.quaternion);
          else b.quaternion.slerp(cam.quaternion, k);
        }
      });
    },
  };
  return s;
}
