import * as THREE from 'three/webgpu';
import {
  abs,
  clamp,
  dot,
  float,
  floor,
  fract,
  length,
  luminance,
  max,
  mix,
  mx_noise_float,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { FxScope } from '../VFXManager';
import { toVec3, type Vec3In } from '../particles';

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V2U = THREE.UniformNode<'vec2', THREE.Vector2>;

/**
 * Look of an apparition:
 *  - 'duotone'   opaque editorial poster: shadows in `colorA`, highlights in `colorB` (alpha blended, darkens the haze)
 *  - 'ink'       the same with a hard threshold: a two-tone stencil / woodcut silhouette
 *  - 'hologram'  additive scan-line projection tinted `colorA`, with flicker and interference bands
 *  - 'spectral'  additive ghost: only the light of the image, tinted from `colorA` to white
 */
export type ApparitionLook = 'duotone' | 'ink' | 'hologram' | 'spectral';

export interface ApparitionOptions {
  /** Centre of the figure, world space (default: high in the haze behind the pedestal). */
  at?: Vec3In;
  /** World height of the figure (default 5.2: it towers over the vault). Width follows the portrait's aspect. */
  height?: number;
  look?: ApparitionLook;
  /** Shadow / tint colour (default: the character's primary). */
  colorA?: THREE.ColorRepresentation;
  /** Highlight / burn-edge colour (default: the character's secondary). */
  colorB?: THREE.ColorRepresentation;
  /** 'camera' turns to face the camera every frame (default); 'z' stays flat, facing +z (the players' side). */
  facing?: 'camera' | 'z';
  /**
   * How the dissolve travels when `reveal` goes 0 → 1: 'up' (rises from the bottom), 'down', 'center' (blooms out
   * of the middle), 'noise' (blotches everywhere). Default 'up'.
   */
  from?: 'up' | 'down' | 'center' | 'noise';
  /** Brightness of the image (additive looks) / of the burn edge (all looks). Default 1. */
  intensity?: number;
  /** Oval feather of the frame: 1 = soft oval vignette (default), 0 = the full rectangle. */
  feather?: number;
  /**
   * Respect the portrait's alpha channel (default true): a cut-out portrait becomes a silhouette instead of a
   * rectangle, and the junk RGB hidden under its transparent pixels never shows. false = the old behaviour (the
   * transparent area reads as whatever colour is stored there).
   */
  cutout?: boolean;
  /** Mirror horizontally (a figure that should face the other way). */
  mirror?: boolean;
  /** Draw order (default −2: behind every slab and effect, it lives in the back of the room). */
  renderOrder?: number;
}

export interface Apparition {
  readonly mesh: THREE.Mesh;
  /** 0 = gone, 1 = fully materialised (animate it: the dissolve has a burning edge in colorB). */
  readonly reveal: FU;
  /** Global opacity 0..1. */
  readonly opacity: FU;
  /** Brightness multiplier. */
  readonly intensity: FU;
  /** Horizontal band tearing 0..1 (glitch, interference, a figure being torn apart). */
  readonly glitch: FU;
  /** Ripple / heat distortion 0..1 (water, heat, a domain warping space). */
  readonly warp: FU;
  /** Inversion of the image 0..1 (negative flash). */
  readonly negative: FU;
  readonly colorA: CU;
  readonly colorB: CU;
  /** World height (scale the mesh for a zoom; this is the base). */
  readonly height: number;
  readonly width: number;
}

/** Portrait texture of a slab (the loaded image; the whole image is used, not the slab's cover-fit window). */
export function portraitTexture(slab: { portraitNode: THREE.TextureNode }): THREE.Texture {
  return slab.portraitNode.value as THREE.Texture;
}

/**
 * A giant spectral projection of the character's portrait in the haze of the vault: the character "appears" over
 * the table before condensing into the slab. One program per blending (alpha: duotone / ink; additive: hologram /
 * spectral), every look is driven by uniforms, so all 43 cutscenes share two shaders (warmed at boot).
 *
 * Created invisible (reveal 0): animate `reveal` / `opacity` on the cutscene timeline. Tracked by the scope.
 */
export function createApparition(fx: FxScope, tex: THREE.Texture, o: ApparitionOptions & { primary: string; secondary: string }): Apparition {
  const look = o.look ?? 'duotone';
  const additive = look === 'hologram' || look === 'spectral';
  const img = tex.image as { width?: number; height?: number } | undefined;
  const aspect = img?.width && img?.height ? img.width / img.height : 0.83;
  const height = o.height ?? 5.2;
  const width = height * aspect;

  const reveal = uniform(0);
  const opacity = uniform(1);
  const intensity = uniform(o.intensity ?? 1);
  const glitch = uniform(0);
  const warp = uniform(0);
  const negative = uniform(0);
  const colorA = uniform(new THREE.Color(o.colorA ?? o.primary));
  const colorB = uniform(new THREE.Color(o.colorB ?? o.secondary));
  const feather = uniform(o.feather ?? 1);
  const mirror = uniform(o.mirror ? 1 : 0);
  const cutout = uniform(o.cutout === false ? 0 : 1);
  // look weights (uniforms, not branches: one program per blending)
  const ink = uniform(look === 'ink' ? 1 : 0);
  const scan = uniform(look === 'hologram' ? 1 : 0);
  // dissolve direction: dir · (uv − 0.5) + radial weight
  const dirMap: Record<NonNullable<ApparitionOptions['from']>, [number, number, number]> = {
    up: [0, 1, 0],
    down: [0, -1, 0],
    center: [0, 0, 1],
    noise: [0, 0, 0],
  };
  const d = dirMap[o.from ?? 'up'];
  const dir: V2U = uniform(new THREE.Vector2(d[0], d[1]));
  const radial = uniform(d[2]);
  const time = fx.vfx.simTime;

  const m = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    }),
  );

  const q = vec2(mix(uv().x, float(1).sub(uv().x), mirror), uv().y);
  // tearing: horizontal bands shift by a hashed amount that changes ~14 times a second
  const band = floor(q.y.mul(26.0)).add(floor(time.mul(14.0)).mul(7.13));
  const h1 = fract(sin(band.mul(91.7)).mul(43758.55));
  const tear = step(0.62, h1).mul(h1.sub(0.5)).mul(glitch).mul(0.16);
  // ripple: two travelling sines
  const ripple = vec2(
    sin(q.y.mul(31.0).add(time.mul(9.0))).mul(0.012),
    sin(q.x.mul(23.0).sub(time.mul(7.0))).mul(0.008),
  ).mul(warp);
  const sUv = q.add(vec2(tear, 0)).add(ripple);
  const px = texture(tex, sUv);
  // chromatic split under glitch
  const pr = texture(tex, sUv.add(vec2(glitch.mul(0.012), 0))).r;
  const pb = texture(tex, sUv.sub(vec2(glitch.mul(0.012), 0))).b;
  const rgb = mix(px.rgb, vec3(pr, px.g, pb), clamp(glitch.mul(3.0), 0, 1));
  const lumRaw = luminance(rgb);
  const lum = mix(lumRaw, float(1).sub(lumRaw), negative);

  // frame: oval feather + the figure dissolves into the floor haze at the bottom
  const e = length(q.sub(0.5).mul(vec2(1.95, 1.95)));
  const oval = mix(float(1), smoothstep(1.0, 0.5, e), feather);
  const foot = smoothstep(0.0, 0.2, q.y);
  // alpha of the portrait (a uniform weight: one program whatever the option)
  const alphaW = mix(float(1), px.a, cutout);
  const frame = oval.mul(foot).mul(alphaW);

  // dissolve with a burning edge
  const n = mx_noise_float(vec3(q.x.mul(6.0), q.y.mul(8.0), 2.3)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(q.x.mul(19.0), q.y.mul(23.0), 7.1)).mul(0.5).add(0.5);
  const noise = n.mul(0.75).add(n2.mul(0.25));
  const lin = dot(q.sub(0.5), dir).add(0.5);
  const rad = length(q.sub(0.5)).mul(1.4);
  // directional looks travel along `dir` (or out of the centre), roughened by noise; 'noise' is blotches only
  const dirW = clamp(abs(dir.x).add(abs(dir.y)).add(radial), 0, 1);
  const base = mix(lin, rad, radial);
  const field = mix(noise, base.mul(0.7).add(noise.mul(0.3)), dirW);
  const front = reveal.mul(1.24).sub(0.12);
  const dv = front.sub(field);
  const vis = smoothstep(0.0, 0.035, dv);
  const edge = smoothstep(0.07, 0.0, abs(dv.sub(0.02))).mul(step(reveal, 0.999)).mul(step(0.001, reveal));

  // scan lines + flicker (hologram)
  const lines = sin(q.y.mul(420.0).sub(time.mul(14.0))).mul(0.5).add(0.5);
  const sweep = smoothstep(0.06, 0.0, abs(fract(q.y.mul(0.5).sub(time.mul(0.45))).sub(0.5))).mul(0.9);
  const flick = sin(time.mul(61.0)).mul(sin(time.mul(17.3))).mul(0.08).add(0.96);
  const scanMod = mix(float(1), lines.mul(0.55).add(0.45).mul(flick).add(sweep), scan);

  if (additive) {
    // light only: dark pixels vanish
    const tint = mix(colorA, vec3(1, 1, 1), lum.mul(lum).mul(0.7));
    const body = tint.mul(lum.mul(1.5).add(0.04)).mul(scanMod).mul(intensity);
    m.colorNode = body.add(colorB.mul(edge).mul(intensity.mul(3.0)));
    m.opacityNode = clamp(vis.mul(frame).mul(lum.mul(0.75).add(0.25)).add(edge.mul(frame)), 0, 1).mul(opacity);
  } else {
    // duotone poster / ink stencil (contrast window narrows to a threshold for ink)
    const lo = mix(float(0.12), float(0.46), ink);
    const hi = mix(float(0.86), float(0.5), ink);
    const k = smoothstep(lo, hi, lum);
    const shadow = colorA.mul(0.16);
    const tone = mix(shadow, colorB.mul(intensity), k);
    m.colorNode = tone.add(colorB.mul(edge).mul(intensity.mul(3.2)));
    m.opacityNode = clamp(vis.mul(frame).add(edge.mul(frame)), 0, 1).mul(opacity).mul(max(scanMod, 0.0));
  }

  const geo = new THREE.PlaneGeometry(width, height);
  const mesh = new THREE.Mesh(geo, m);
  mesh.name = 'cutscene-apparition';
  mesh.renderOrder = o.renderOrder ?? -2;
  mesh.frustumCulled = false;
  toVec3(o.at ?? [0, 3.3, -3.6], mesh.position);
  fx.add(mesh);
  if ((o.facing ?? 'camera') === 'camera') {
    const cam = fx.camera;
    mesh.quaternion.copy(cam.quaternion);
    fx.onUpdate(() => mesh.quaternion.copy(cam.quaternion));
  }
  return { mesh, reveal, opacity, intensity, glitch, warp, negative, colorA, colorB, height, width };
}

/** Boot warm-up: both apparition programs, parked (see VFXManager.stageWarmEffects). */
export function warmApparitions(fx: FxScope, parent: THREE.Object3D, blank: THREE.Texture): void {
  for (const look of ['duotone', 'hologram'] as const) {
    const a = createApparition(fx, blank, { look, primary: '#808080', secondary: '#FFFFFF', facing: 'z' });
    a.opacity.value = 0;
    parent.add(a.mesh);
  }
}
