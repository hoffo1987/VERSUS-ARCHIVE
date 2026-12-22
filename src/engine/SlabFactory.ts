import { DEVICE } from './device';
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
  cos,
  abs,
  dot,
  mix,
  max,
  min,
  fract,
  hash,
  length,
  smoothstep,
  step,
  instanceIndex,
  normalLocal,
  normalView,
  fwidth,
  positionLocal,
  positionPrevious,
  positionViewDirection,
  mx_noise_float,
  exp,
  output,
  Fn,
  If,
  Break,
  Loop,
  dFdx,
  dFdy,
  exp2,
  transformNormalToView,
  normalGeometry,
  cameraPosition,
  modelWorldMatrixInverse,
  atan,
  pow,
  luminance,
  normalMap,
  pmremTexture,
  refract,
  reflect,
  positionWorld,
  normalWorld,
  modelWorldMatrix,
  materialEnvIntensity,
  normalize,
} from 'three/tsl';
import { RARITY, RARITY_ORDER, type Rarity } from '../config/rarity';
import { STAT_KEYS, type StatKey } from '../config/categories';
import { proceduralBump, pixelFootprint, detailFade, aaLine, getSurfaceDetail, whenVisible } from './materials';
import { batchSlab } from './SceneDrawingPipeline';
import { plaqueTexture, footerTexture, backplateTexture, monogramPortrait, type PlaqueSpec, type SlabPrint } from './textures';
import { disposePortrait, dropPixels, loadPortraitImage } from './portraitImage';
import { printSlab, tryPrintSlab } from './slabPrint';
import { portraitUrl } from '../data/portraitPaths';
import type { EntranceArchetype } from '../data/roster';
import { CANONICAL_FACE, portraitFrame } from '../data/portraitFrames';
import { tableTextures } from './tableTextures';
import { crisp, mipBias, pixelScale } from './detail';
import { ENV_INTENSITY, studioMap } from './studio';
import { foilSpectrum, printFinish, printLight, shadowOffset, stockScreen } from './slabFinish';
import { GLASS_IOR, crystalCoating, crystalTransmission, crystalWear } from './slabGlass';
import { reflectionPrint } from './reflectionPrint';
import { BACKDROP } from './portraitGrid';
import { EDITION } from './slabDesign';
import { backplateGeometry, caseMetal, struckMetal } from './slabMaterials';
import { resinReturn, scatter } from './slabScattering';
import { BACK_W, BACK_H, BACK_Z, FACE_Z, FOOTER, GLASS_Z, H, LAYER_Z, PLAQUE, RESIN_RISE, RIM_TOP, W, WINDOW, Z_F, sharedGeometry, slabGeometry, setSlabDetail, type SlabDetail, type SlabGeometry } from './slabParts';

/** Minimal data a slab needs (CharacterData from the roster satisfies it structurally). */
export interface SlabSpec {
  id: string;
  name: string;
  series: string;
  medium?: string;
  rarity: Rarity;
  stats: Record<StatKey, number>;
  vfx: { primaryColor: string; secondaryColor: string; archetype?: EntranceArchetype };
  imagePath: string;
  serial?: number;
  /** roster short form of the name: the plaque prints it only when the full name cannot fit legibly */
  short?: string;
}

/* ── rarity frame materials (with 3D Mikkelsen bump relief) ─────────────── */
type BoostU = THREE.UniformNode<'float', number>;

function fresnelNode(power = 3.0) {
  return float(1).sub(abs(dot(normalView, positionViewDirection))).pow(power);
}

/**
 * 1 on smooth surfaces, fading to 0 where the normal swings within a pixel. Applied to fresnel edge light:
 * the 2 mm bezel / rim bevels would otherwise flash as broken dashes of rim colour instead of reading as edges.
 */
function edgeFade() {
  return float(1).sub(smoothstep(0.35, 1.0, length(fwidth(normalView))));
}

/** A thin protective clear lacquer pools in the cuts and recedes at the
 * polished edge. The underlying conductor retains its physical specular. */
function coatedAlloy(material: THREE.MeshSSSNodeMaterialParameters): THREE.MeshSSSNodeMaterial {
  const m = new THREE.MeshSSSNodeMaterial(material);
  const coat = float(1).sub(chamferMask().mul(0.82));
  scatter(m, 'lacquer', vec3(0.84, 0.9, 1), coat.mul(0.046).add(0.008), coat.mul(0.16));
  return m;
}

/** Keep the moving facets of the titanium within the ink's cyan–violet gamut. */
function prism(phase: THREE.Node<'float'>) {
  const [violet, teal] = EDITION.epic.foil;
  return mix(color(violet), color(teal), sin(phase).mul(0.5).add(0.5));
}

/**
 * Highlight shoulder for the printed face layers (portrait, plaque, stats strip): identity below
 * `knee`, asymptotic to `ceil`. A print can never out-shine its paper white, so the face stays under
 * the bloom threshold (1.0) even under the pedestal key spot and never blooms into a white veil.
 */
function printShoulder(knee = 0.6, ceil = 0.82) {
  const head = ceil - knee;
  const c = output.rgb;
  const over = max(c.sub(knee), 0.0).div(head);
  return vec4(min(c, knee).add(float(1).sub(exp(over.negate())).mul(head)), output.a);
}

/**
 * Highlight shoulder for the light the crystal mirrors: identity below `knee`, asymptotic to `ceil`. A punctual
 * light mirrored by a near-perfect pane is an HDR spike with a wide GGX skirt that the bloom would blow up into a
 * white disc over the portrait.
 */
function glassShoulder(lit: THREE.Node<'vec3'>, ceil: THREE.Node<'float'>, knee = 0.1): THREE.Node<'vec3'> {
  const head = ceil.sub(knee);
  const over = max(lit.sub(knee), 0.0).div(head);
  return min(lit, knee).add(float(1).sub(exp(over.negate())).mul(head));
}

/** Roll the brightest lamp reflections off by luminance. Preserve metallic
 * colour in the highlight and leave enough headroom for the reveal pulse. */
function metalHighlight(peak: THREE.Node<'float'>) {
  const c = output.rgb;
  const level = max(max(c.r, c.g), c.b);
  const excess = max(level.sub(1.05), 0);
  const mapped = min(level, 1.05).add(peak.mul(excess).div(peak.add(excess)));
  return vec4(c.mul(mapped.div(level.max(0.00001))), output.a);
}

/**
 * Diamond-cut chamfers: 1 on the frame's bevel faces (the geometry normal is neither face-on nor side-on), 0 on
 * the flats. Jewellers polish exactly these edges, so the frame reads as machined metal with crisp bright arrises.
 */
function chamferMask() {
  const n = normalGeometry;
  const nz = abs(n.z);
  const side = max(abs(n.x), abs(n.y));
  return smoothstep(0.1, 0.32, nz).mul(smoothstep(0.1, 0.32, side));
}

/**
 * Watchmaker's graduation engraved on the front rim, along its inner half (the rim line of the ornate slabs runs on
 * the outer half): a tick every 2 mm, a longer one every 10, cut across the edge on all four sides. 0..1, already
 * band-limited: at table distance the scale melts into the rim, in a close-up it is the detail the eye lands on.
 */
function rimGraduation(): THREE.Node<'float'> {
  const p = positionLocal;
  const dx = float(W / 2).sub(abs(p.x));
  const dy = float(H / 2).sub(abs(p.y));
  const d = min(dx, dy);
  // on the long flanks the scale runs along y, on the top and bottom along x; nothing in the corners
  const along = mix(p.x, p.y, step(dx, dy));
  const corner = smoothstep(0.075, 0.11, max(dx, dy));
  const tick = aaLine(abs(fract(along.div(0.02)).sub(0.5)).mul(0.02), 0.0011);
  const major = aaLine(abs(fract(along.div(0.1)).sub(0.5)).mul(0.1), 0.0016);
  const short = smoothstep(0.0295, 0.031, d).mul(smoothstep(0.0385, 0.037, d));
  const long = smoothstep(0.027, 0.0285, d).mul(smoothstep(0.041, 0.0395, d));
  const onRim = smoothstep(RIM_TOP - 0.0045, RIM_TOP - 0.003, p.z).mul(smoothstep(0.9, 0.98, normalLocal.z));
  const fp = pixelFootprint(p);
  const scale = max(tick.mul(short), major.mul(long)).mul(detailFade(fp, 50));
  // Two interlaced cuts in the outer rail, 0.22 mm across. Reuse the engraved scale's
  // metal/oxide and physical groove so the highlight breaks across each crossing on tilt.
  const swing = sin(along.mul(2 * Math.PI / 0.052)).mul(0.0044);
  const groove = aaLine(abs(abs(d.sub(0.019)).sub(abs(swing))), 0.0011);
  return max(scale, groove.mul(detailFade(fp, 115)).mul(0.86)).mul(corner).mul(onRim);
}

/**
 * Recess shading of a printed zone (a plane with uv 0..1, `w` × `h` slab units): the bars of the web plate shade the
 * print sunk below them. The light of the room comes from above the slab's head, so the shadow under the top bar is
 * the long soft one, those along the flanks and the bottom are tight contact shadows. 1 = unshaded.
 */
function recessShade(w: number, h: number, reach = 1): THREE.Node<'float'> {
  const u = uv();
  const top = float(1).sub(u.y).mul(h);
  const bottom = u.y.mul(h);
  const side = min(u.x, float(1).sub(u.x)).mul(w);
  const shade = exp(top.div(-0.034 * reach))
    .mul(0.5)
    .add(exp(side.div(-0.015 * reach)).mul(0.34))
    .add(exp(bottom.div(-0.011 * reach)).mul(0.24));
  return float(1).sub(shade.min(0.74));
}

/** How much of the light pipe's glow reaches a printed zone at this fragment: strongest at its edges, 0 in the middle. */
function pipeWash(w: number, h: number, reach = 0.05): THREE.Node<'float'> {
  const u = uv();
  const edge = min(min(u.x, float(1).sub(u.x)).mul(w), min(u.y, float(1).sub(u.y)).mul(h));
  return exp(edge.div(-reach));
}

/* ── the light a slab receives ───────────────────────────────────────────── */
let STUDIO: THREE.Node<'vec3'> | null = null;

/**
 * The studio the instruments are lit in (`studio.ts`: soft boxes behind, above and at the sides of a product
 * table) as the environment of the slab's metals and stones. The vault's own light-box is kept dark along a slab's
 * mirror angle, and a jewel with nothing to mirror is flat paint: here every bevel, tier edge and screw head finds a
 * box and draws its line of light, a line that slides as the slab turns because it is a reflection, filtered by
 * the material's own roughness, Fresnel and colour. `k` is its strength against the vault's environment at full
 * light; it dims with the room like the vault's (three multiplies an `envNode` by `scene.environmentIntensity`).
 * null before `bakeStudio`: the material keeps the vault's environment.
 */
function studioEnv(k: number): THREE.Node<'vec3'> | null {
  const map = studioMap();
  if (!map) return null;
  STUDIO ??= pmremTexture(map) as unknown as THREE.Node<'vec3'>;
  return STUDIO.mul(k / ENV_INTENSITY);
}

/**
 * What a pulse adds (`boost` above its rest value of 1): a slab flaring in a choreography is light it emits, at rest
 * its metals only show what they mirror.
 */
function surge(boost: BoostU): THREE.Node<'float'> {
  return max(boost.sub(1.0), 0.0);
}

/**
 * The crystal of the slabs built from now on. 'refract' (WebGPU under TRAA): through its chamfer and its edge the
 * pane shows what lies behind it, bent by the glass, split a little into its colours and greened by the light's path
 * in it (one copy of the frame per render, shared by every slab). 'lite' (WebGL2, MSAA, phones): the chamfer only
 * absorbs. Set at boot, before the first slab is built.
 */
export type SlabGlass = 'refract' | 'lite';
let GLASS: SlabGlass = 'lite';
export function setSlabGlass(path: SlabGlass): void {
  GLASS = path;
}

/**
 * Rarity frame (monolith block + casing). Every relief / grain term is band-limited by the pixel footprint
 * (object space, so it follows the slab's scale-pops): millimetre brushing reads as relief in close-ups and
 * settles into a slightly broader highlight at table distance instead of sparkling. (three's lighting already
 * widens roughness by the geometry-normal derivative, which covers the casing's millimetre bevels.)
 */
function frameMaterial(rarity: Rarity, boost: BoostU): THREE.MeshStandardNodeMaterial {
  const p = positionLocal;
  const fp = pixelFootprint(p);
  const alloy = caseMetal(rarity);
  const relief = luminance(alloy).mul(detailFade(fp, 92));
  switch (rarity) {
    case 'common': {
      // Anodized satin brushed aluminium with fine CNC hairline relief: a wide lobe mirroring the studio's boxes,
      // the oxide layer keeps a diffuse share
      const m = coatedAlloy({
        metalness: 0.74,
        roughness: 0.44,
        anisotropy: 0.54,
        anisotropyRotation: Math.PI / 2,
        clearcoat: 0.22,
        clearcoatRoughness: 0.32,
      });
      const nFade = detailFade(fp, 175.0);
      const n = mx_noise_float(p.mul(vec3(6.0, 175.0, 6.0))).mul(nFade);
      const fine = mx_noise_float(p.mul(vec3(14.0, 340.0, 14.0))).mul(detailFade(fp, 340.0));
      const ch = chamferMask();
      // graduation: cut through the anodised skin, filled with black lacquer
      const grad = rimGraduation();
      m.colorNode = mix(color('#BEC1C7'), alloy, 0.78)
        .mul(n.mul(0.026).add(fine.mul(0.014)).add(1.0))
        .mul(ch.mul(0.12).add(1.0))
        .mul(float(1).sub(grad.mul(0.82)));
      m.roughnessNode = float(0.44).add(n.mul(0.04)).add(float(1).sub(nFade).mul(0.04)).mul(ch.mul(-0.55).add(1.0)).add(grad.mul(0.3)).clamp(0.16, 0.8);
      m.metalnessNode = mix(mix(float(0.74), float(0.95), ch), float(0.1), grad);
      m.normalNode = proceduralBump(n.mul(0.5).add(fine.mul(0.2)).add(relief.mul(2.4)).mul(0.00032).sub(grad.mul(0.0007)), 1.0);
      m.envNode = studioEnv(0.65);
      // a pulse lights the anodised skin from its edges; at rest it only mirrors
      m.emissiveNode = color('#D2D6DC').mul(fresnelNode(3.2).mul(edgeFade()).mul(0.1)).mul(surge(boost));
      return m;
    }
    case 'rare': {
      // Dark brushed architectural bronze with directional grain relief & warm amber rim
      const m = coatedAlloy({
        metalness: 1,
        roughness: 0.27,
        anisotropy: 0.39,
        anisotropyRotation: Math.PI / 2,
        clearcoat: 0.42,
        clearcoatRoughness: 0.2,
      });
      const streakFade = detailFade(fp, 230.0);
      const streak = mx_noise_float(vec3(p.x.mul(2.2), p.y.mul(230.0), p.z.mul(230.0))).mul(streakFade);
      const fine = mx_noise_float(vec3(p.x.mul(5.0), p.y.mul(440.0), p.z.mul(440.0))).mul(detailFade(fp, 440.0));
      const patina = smoothstep(0.42, 0.9, mx_noise_float(p.mul(6.0))).mul(0.14);
      // graduation: engraved through the patina, the bare cut dark with oxide
      const grad = rimGraduation();
      const copper = mix(color('#6A381F'), alloy, 0.79);
      m.colorNode = mix(copper.mul(float(1.04).add(streak.mul(0.065)).add(fine.mul(0.025)).sub(patina)), color('#CF855A'), chamferMask().mul(0.6)).mul(
        float(1).sub(grad.mul(0.78)),
      );
      // polished bronze arrises: the patina and the brushing are worn off the chamfers
      const ch = chamferMask();
      m.roughnessNode = mix(float(0.25).add(streak.mul(0.065)).add(patina).add(float(1).sub(streakFade).mul(0.05)), float(0.12), ch)
        .add(grad.mul(0.3))
        .clamp(0.1, 0.7);
      m.normalNode = proceduralBump(streak.mul(0.6).add(fine.mul(0.24)).sub(patina.mul(1.2)).mul(0.00021)
        .add(relief.mul(0.0026)).sub(grad.mul(0.0007)), 1.0);
      m.envNode = studioEnv(0.9);
      m.emissiveNode = color('#EEA65B').mul(fresnelNode(2.8).mul(edgeFade()).mul(0.2)).mul(surge(boost));
      return m;
    }
    case 'epic': {
      // Burnished titanium-steel with 3D machined grain & animated dichroic thin-film iridescence
      const m = coatedAlloy({
        metalness: 1,
        roughness: 0.18,
        anisotropy: 0.29,
        anisotropyRotation: Math.PI / 2,
        iridescence: 0.58,
        iridescenceIOR: 1.65,
        clearcoat: 0.54,
        clearcoatRoughness: 0.13,
      });
      const nFade = detailFade(fp, 110.0);
      const n = mx_noise_float(p.mul(vec3(3.5, 110.0, 3.5))).mul(nFade);
      // graduation: laser-etched, a matte frost on the mirror finish
      const grad = rimGraduation();
      const phase = p.y.mul(4.5).add(p.x.mul(3.2)).add(time.mul(0.35));
      const titanium = mix(color('#505B75'), alloy.mul(2.2), 0.78);
      m.colorNode = mix(titanium, prism(phase), 0.15).mul(n.mul(0.045).add(1)).mul(grad.mul(0.55).add(1));
      m.roughnessNode = float(0.235).add(n.mul(0.025)).add(float(1).sub(nFade).mul(0.04)).mul(chamferMask().mul(-0.5).add(1.0)).add(grad.mul(0.45)).clamp(0.09, 0.7);
      m.normalNode = proceduralBump(n.mul(0.00011).add(relief.mul(0.0032)).sub(grad.mul(0.0005)), 1.0);
      m.iridescenceThicknessNode = mix(
        float(260), float(430), sin(phase).mul(0.5).add(0.5),
      );
      // the dichroic colour is the film's, on what the coated titanium mirrors (the studio's boxes slide across
      // every facet as the slab turns, the film's thickness breathes); a pulse adds a prism flare of its own
      m.envNode = studioEnv(0.9);
      const fres = fresnelNode(2.6);
      const hue = phase.add(fres.mul(3.1));
      const drift = smoothstep(0.16, 0.0, abs(fract(p.y.mul(0.32).add(p.x.mul(0.21)).sub(time.mul(0.09))).sub(0.5)));
      const sheen = prism(hue.add(2.1)).mul(drift).mul(0.18);
      m.emissiveNode = prism(hue)
        .mul(fres.mul(edgeFade()).mul(0.42).add(0.03))
        .add(sheen)
        .mul(surge(boost));
      return m;
    }
    case 'mythic':
    default: {
      // Mirror-polished volcanic obsidian with 3D relief Kintsugi gold seams & fine capillary fractures
      const m = coatedAlloy({
        metalness: 0.22,
        roughness: 0.055,
        clearcoat: 1,
        clearcoatRoughness: 0.018,
      });
      const q = p.mul(1.93);
      const v1 = abs(mx_noise_float(q));
      const v2 = abs(mx_noise_float(q.mul(2.3).add(11.7)));
      // Seams are pre-filtered lines: crisp up close, and once thinner than a pixel they widen and dim
      // together, so the web fades into a faint continuous crackle instead of dotted glitter. Few, deliberate
      // veins: the obsidian stays dark so the gilt ornaments read as the jewellery they are.
      const mainVein = max(aaLine(v1, 0.012), smoothstep(0.02, 0.14, alloy.r));
      const subVein = aaLine(v2, 0.007).mul(0.24);
      const vein = max(mainVein, subVein);
      // Obsidian fissure groove around each raised hammered-gold Kintsugi repair seam
      const v1Step = length(vec2(v1.dFdx(), v1.dFdy()));
      const fissure = smoothstep(0.08, 0.04, v1)
        .mul(float(1.0).sub(mainVein))
        .mul(float(0.042).div(v1Step.add(0.042)));
      const stoneGrain = mx_noise_float(p.mul(65.0)).mul(detailFade(fp, 65.0).mul(0.12));
      const bumpH = mainVein.mul(0.002).add(subVein.mul(0.001)).sub(fissure.mul(0.0014)).add(stoneGrain.mul(0.0005));

      // graduation: cut into the obsidian and gilded, like the seams
      const grad = rimGraduation();
      const gilt = max(vein, grad);
      m.colorNode = mix(alloy.mul(1.32), color('#E8BC52'), gilt);
      m.metalnessNode = mix(float(0.22), float(1.0), gilt);
      m.roughnessNode = mix(float(0.055), float(0.2), gilt);
      m.normalNode = proceduralBump(bumpH.sub(grad.mul(0.0006)), 1.0);

      const pulse = sin(time.mul(1.6).sub(p.y.mul(3.2))).mul(0.5).add(0.5);
      // Molten gold creeping through the seams: slow hot fronts on top of the pulse
      const flow = smoothstep(0.48, 0.95, mx_noise_float(q.mul(0.55).add(vec3(0, time.mul(0.3).negate(), 0))).mul(0.5).add(0.5));
      // the obsidian is a black mirror of the studio; only the molten gold in the seams glows (and the rim, in a pulse)
      m.envNode = studioEnv(0.9);
      const rimGold = color('#E6B84C').mul(fresnelNode(3.5).mul(edgeFade())).mul(0.16).mul(surge(boost));
      m.emissiveNode = mix(color('#E6B84C'), color('#FFEFBE'), flow)
        .mul(vein)
        .mul(pulse.mul(0.6).add(0.35).add(flow.mul(0.7)))
        .mul(boost)
        .add(rimGold);
      return m;
    }
  }
}

/* ── shared fastener material (one program for every slab) ───────────────── */
let FASTENER_MAT: THREE.MeshPhysicalNodeMaterial | null = null;

/**
 * Polished brass fastener heads: a warm contrasting metal on aluminium, bronze, titanium and obsidian alike.
 * Shared by every slab and never disposed, like the shared slab geometry. uv = pin-local cap coordinates.
 */
function fastenerMaterial(): THREE.MeshPhysicalNodeMaterial {
  if (FASTENER_MAT) return FASTENER_MAT;
  const m = coatedAlloy({
    metalness: 1,
    roughness: 0.28,
    clearcoat: 0.4,
    clearcoatRoughness: 0.2,
  });
  const q = uv();
  // hex socket: edge pre-filtered, and gone once the head is only a few pixels wide
  const hex = max(abs(q.x).mul(0.866).add(abs(q.y).mul(0.5)), abs(q.y));
  const hw = length(vec2(hex.dFdx(), hex.dFdy())).mul(0.75);
  const socket = smoothstep(hw.add(0.42), float(0.42).sub(hw), hex).mul(detailFade(pixelFootprint(positionLocal), 140.0));
  m.colorNode = mix(color('#B89A62'), color('#2A2216'), socket.mul(0.85));
  m.roughnessNode = mix(float(0.28), float(0.6), socket);
  m.envNode = studioEnv(0.9);
  m.name = 'slab-fastener';
  FASTENER_MAT = m;
  return m;
}

/* ── rarity ornaments: contrasting metals, rubber ledge, stones ───────────── */
let GASKET_MAT: THREE.MeshSSSNodeMaterial | null = null;
const TRIM_MATS = new Map<Rarity, THREE.MeshPhysicalNodeMaterial>();

/** Dark ceramic seats, grips and undercuts. Shared by every slab. */
function gasketMaterial(): THREE.MeshSSSNodeMaterial {
  if (!GASKET_MAT) {
    GASKET_MAT = new THREE.MeshSSSNodeMaterial({ color: '#0A0D16', roughness: 0.48, clearcoat: 0.12, clearcoatRoughness: 0.31 });
    scatter(GASKET_MAT, 'enamel', color('#23304A').rgb, float(0.55), float(0.68));
    GASKET_MAT.name = 'slab-gasket';
  }
  return GASKET_MAT;
}

/**
 * Cast ornaments in a metal that contrasts with the frame: polished copper on bronze, mirror steel on titanium,
 * gold leaf on obsidian. Lit, never glowing: their highlights are the studio's boxes mirrored on every tier edge.
 * One shared material per rarity (no per-slab uniforms), never disposed.
 */
function trimMaterial(rarity: Rarity): THREE.MeshPhysicalNodeMaterial {
  const hit = TRIM_MATS.get(rarity);
  if (hit) return hit;
  const p = positionLocal;
  const fp = pixelFootprint(p);
  let m: THREE.MeshPhysicalNodeMaterial;
  if (rarity === 'common') {
    m = coatedAlloy({ metalness: 0.88, roughness: 0.2, clearcoat: 0.45, clearcoatRoughness: 0.15 });
    m.colorNode = color('#A9C6E2');
    m.envNode = studioEnv(0.94);
  } else if (rarity === 'rare') {
    // polished cast copper-bronze: fine directional polish lines
    m = coatedAlloy({ metalness: 0.88, roughness: 0.22, clearcoat: 0.6, clearcoatRoughness: 0.1 });
    const n = mx_noise_float(vec3(p.x.mul(6.0), p.y.mul(260.0), p.z.mul(260.0))).mul(detailFade(fp, 260));
    m.colorNode = color('#EB9D5E').mul(n.mul(0.035).add(1.0));
    m.roughnessNode = float(0.2).add(n.mul(0.04)).clamp(0.12, 0.32);
    m.normalNode = proceduralBump(n, 0.00012);
    m.envNode = studioEnv(1.0);
  } else if (rarity === 'epic') {
    // mirror-polished steel with a thin-film bloom: a dichroic tint walking on the facets
    m = coatedAlloy({
      metalness: 0.9,
      roughness: 0.14,
      iridescence: 0.58,
      iridescenceIOR: 1.7,
      clearcoat: 1,
      clearcoatRoughness: 0.03,
    });
    const phase = p.x.mul(7).add(p.y.mul(5)).add(time.mul(0.32));
    m.colorNode = mix(color('#C3EBFF'), prism(phase), 0.46);
    m.iridescenceThicknessNode = mix(float(265), float(445), sin(phase).mul(0.5).add(0.5));
    m.envNode = studioEnv(1.0);
  } else {
    // polished 22k gold leaf on cast brass: smooth (no hammered dimples that glitter at distance), very fine
    // burnishing lines
    m = coatedAlloy({ metalness: 0.91, roughness: 0.15, clearcoat: 0.45, clearcoatRoughness: 0.08 });
    const n = mx_noise_float(vec3(p.x.mul(220.0), p.y.mul(8.0), p.z.mul(220.0))).mul(detailFade(fp, 220));
    m.colorNode = color('#E8BC5E').mul(n.mul(0.03).add(1.0));
    m.roughnessNode = float(0.15).add(n.mul(0.035)).clamp(0.08, 0.26);
    m.normalNode = proceduralBump(n, 0.00018);
    m.envNode = studioEnv(1.0);
  }
  m.name = `slab-trim-${rarity}`;
  m.outputNode = metalHighlight(float(2.7));
  TRIM_MATS.set(rarity, m);
  return m;
}

/** How much of the studio a stone sends back to the eye through its body (see `gemMaterial`). */
const GEM_FIRE = 0.4;

/**
 * Brilliant-cut stones (flat facets). The table mirrors the studio like any polished face; the rest is the light
 * that comes through the stone: a ray from the eye is bent by the facet it enters, turned back by the pavilion (the
 * stone's axis, the slab's face) and leaves towards a part of the studio, read there and filtered by the stone's
 * colour. Each facet sends it somewhere else, so the stone twinkles as the slab turns; each colour bends by its own
 * index, so the boxes come back split (fire). Epic: a prism sapphire; mythic: a fire topaz. A pulse lights them from
 * within.
 */
function gemMaterial(rarity: Rarity, boost: BoostU, dimFactor: THREE.Node<'float'>): THREE.MeshPhysicalNodeMaterial | null {
  if (rarity === 'common' || rarity === 'rare') return null;
  const epic = rarity === 'epic';
  const ior = epic ? 1.77 : 1.63;
  const m = new THREE.MeshSSSNodeMaterial({ metalness: 0, roughness: 0.035, ior, specularIntensity: 1 });
  const tint = color(epic ? '#2DE1D6' : '#FC8D20');
  scatter(m, 'mineral', tint.rgb, abs(normalLocal.z).mul(1.05).add(0.17), dimFactor);
  m.colorNode = tint.mul(0.24);
  m.envNode = studioEnv(1.0);
  let through: THREE.Node<'vec3'> = vec3(0, 0, 0);
  const map = studioMap();
  if (map) {
    const eye = positionWorld.sub(cameraPosition).normalize();
    const axis = modelWorldMatrix.mul(vec4(0, 0, 1, 0)).xyz.normalize();
    const seen = (n: number) => pmremTexture(map, reflect(refract(eye, normalWorld, 1 / n), axis), float(0.06));
    const light = vec3(seen(ior - 0.04).r, seen(ior).g, seen(ior + 0.04).b);
    // as the mirror does, the light through the stone dims with the room
    through = light.mul(tint).mul(materialEnvIntensity).mul(GEM_FIRE / ENV_INTENSITY);
  }
  m.emissiveNode = through.add(tint.mul(surge(boost)).mul(0.6)).mul(dimFactor);
  m.name = `slab-gem-${rarity}`;
  return m;
}

/* ── portrait window ─────────────────────────────────────────────────────── */
/** How deep the printed backdrop sits behind the nearest point of the character (slab-local units). */
const PORTRAIT_RELIEF = 0.063;
/** How far the window may be leaned into (window uv): past it, a grazing look would smear the relief. */
const PORTRAIT_REACH = 0.085;
/** Light of its own at rest (`portraitGlow` 1): the print is lit by the room, this only keeps it legible in the dark. */
const PORTRAIT_EMIT = 0.12;
/**
 * The height map a portrait is drawn with when it has none (a monogram, the warm-up slabs, a file that failed):
 * flat, half-way up, so the print sits in front of its backdrop without relief.
 */
let flatDepth: THREE.DataTexture | null = null;
export function flatDepthTexture(): THREE.DataTexture {
  if (!flatDepth) {
    flatDepth = new THREE.DataTexture(new Uint8Array([128, 128, 190, 255]), 1, 1, THREE.RGBAFormat);
    flatDepth.colorSpace = THREE.NoColorSpace;
    flatDepth.needsUpdate = true;
  }
  return flatDepth;
}

/* ── slab ───────────────────────────────────────────────────────────────── */
type SlabGeoPart = Exclude<keyof SlabGeometry, 'crestTop'>;
// every part is a geometry (or null) of the set: a renamed field fails here, not at run time
const _partCheck: SlabGeometry[SlabGeoPart] | undefined = undefined;
void _partCheck;
/** Slabs alive right now (built, not yet disposed): the ones a detail switch has to re-point. */
const LIVE_SLABS = new Set<Slab>();
export const liveSlabs = (): ReadonlySet<Slab> => LIVE_SLABS;

/**
 * Slab tessellation, live: every slab already built swaps to the other geometry set (both are cached), every
 * slab built from now on starts with it.
 */
export function setSlabTessellation(detail: SlabDetail): void {
  setSlabDetail(detail);
  for (const slab of LIVE_SLABS) slab.retessellate();
}

export class Slab {
  readonly spec: SlabSpec;
  /** Root: position/rotate this in world space. */
  readonly group = new THREE.Group();
  /** Inner pivot for wobble / tilt / impact animations. */
  readonly body = new THREE.Group();
  /** Its body is hidden because a double flies in its place (`vfx/cards`): the group is where the card is, and goes on giving light. */
  standIn = false;
  /** Multiplier for rim / kintsugi / iridescent emission (1 = rest). */
  readonly boost = uniform(1);
  readonly sweepPos = uniform(-1.2);
  readonly sweepIntensity = uniform(0);
  readonly portraitGlow = uniform(1);
  /** Position of the inspection lamp and the handover from the table lights (0 at rest). */
  readonly inspectionKey = uniform(new THREE.Vector4(0, 0, 0, 0));
  private readonly depthReady = uniform(0);
  /**
   * Light of the case: a hairline pipe round the print, under the crystal, in the character's own colour, washing
   * the edges of the three printed zones. 0.6 at rest, brighter under the cursor.
   */
  readonly caseLight = uniform(0.6);
  /** Crater of a broken crystal (slab-local x, y, radius): the pane's own sheen is cut away inside it (see crackDecals). */
  readonly crackHole = uniform(new THREE.Vector3(0, 0, 0));
  /** 0..1 dims the whole slab (losers, non-active). */
  readonly dim = uniform(0);
  readonly frame: THREE.Mesh;
  readonly portraitNode: THREE.TextureNode;
  /** The portrait's relief: normal xy in rg, height in b (see `portraitPaths`). Follows the portrait. */
  readonly depthNode: THREE.TextureNode;
  readonly portraitRepeat = uniform(new THREE.Vector2(1, 1));
  readonly portraitOffset = uniform(new THREE.Vector2(0, 0));
  /** 1: the portrait keeps its scene and fills the window (a full art); 0: a cut-out over the printed backdrop. */
  readonly portraitFill = uniform(0);
  /** 1: the figure is in its print; 0: it has left it (`vfx/cards/Breakout`) and the window shows what was behind it. */
  readonly figure = uniform(1);
  /** Pixel size of the current portrait (drives the magnification sharpener). */
  private readonly portraitSize = uniform(new THREE.Vector2(1040, 1248));
  private readonly plaqueNode: THREE.TextureNode;
  private readonly footerNode: THREE.TextureNode;
  private readonly backNode: THREE.TextureNode;
  private readonly backMesh: THREE.Mesh;
  private readonly portraitMesh: THREE.Mesh;
  private readonly baseTex: { plaque: THREE.Texture; footer: THREE.Texture; back: THREE.Texture };
  /** Close-up textures while the slab is held up to the camera (see `setDetail`). */
  private detailTex: THREE.Texture[] | null = null;
  private detailJob = 0;
  /** Stats are sealed until the showdown: the strip shows redacted cells (shared print) until `setSealed(false)`. */
  private sealedFlag = true;
  private readonly sealedFooter: THREE.Texture;
  private openFooter: THREE.Texture | null = null;
  private printingFooter = false;
  private disposables: { dispose(): void }[] = [];
  /** Meshes drawn from the rarity's shared geometry set, with the part each one shows (see `retessellate`). */
  private readonly setParts: [THREE.Mesh, SlabGeoPart][] = [];
  private hovered = false;
  private hoverTween: gsap.core.Tween | null = null;
  ready: Promise<void> = Promise.resolve();

  constructor(spec: SlabSpec, portrait: THREE.Texture, depth: THREE.Texture = flatDepthTexture(), plaquePrint?: THREE.CanvasTexture) {
    this.spec = spec;
    this.group.name = `slab-${spec.id}`;
    this.group.add(this.body);
    const rarity = spec.rarity;
    const g = slabGeometry(rarity);
    const sg = sharedGeometry();
    const dimFactor = float(1).sub(this.dim.mul(0.75));

    // 1. Main monolith block + merged 3D casing details (front/back bevel rims, 3-bay inner divider bezel, flank flutes, crown)
    const frameMat = frameMaterial(rarity, this.boost);
    frameMat.outputNode = metalHighlight(this.boost.mul(1.8).add(0.7));
    this.frame = new THREE.Mesh(g.frame, frameMat);
    this.setParts.push([this.frame, 'frame']);
    this.frame.castShadow = true;
    this.frame.receiveShadow = true;
    this.body.add(this.frame);

    // 8 brass corner fasteners (shared material; 1.5 mm proud, too small to matter in the shadow pass)
    const fasteners = new THREE.Mesh(g.fasteners, fastenerMaterial());
    this.setParts.push([fasteners, 'fasteners']);
    fasteners.receiveShadow = true;
    this.body.add(fasteners);

    // rubber ledge under the crystal, and the rarity's own ornaments in a contrasting metal
    const gasket = new THREE.Mesh(g.gasket, gasketMaterial());
    this.setParts.push([gasket, 'gasket']);
    gasket.receiveShadow = true;
    this.body.add(gasket);
    const trim = new THREE.Mesh(g.trim, trimMaterial(rarity));
    this.setParts.push([trim, 'trim']);
    // Casts onto the frame; does not receive: millimetre tiers under a table-sized shadow map only show acne.
    trim.castShadow = true;
    this.body.add(trim);
    const gemMat = gemMaterial(rarity, this.boost, dimFactor);
    if (g.gems && gemMat) {
      const gems = new THREE.Mesh(g.gems, gemMat);
      this.setParts.push([gems, 'gems']);
      this.body.add(gems);
      this.disposables.push(gemMat);
    }

    // 2. Rim light line (rare+): a hairline of light on the vault rim. Rare breathes; epic and mythic carry
    //    "runners", comets of light that travel round the silhouette (a prism comet; two gold comets chasing).
    if (rarity !== 'common') {
      const lineMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const lp = positionLocal;
      const perim = atan(lp.y.div(H / 2), lp.x.div(W / 2)).div(Math.PI * 2).add(0.5);
      const comet = (speed: number, phase: number) => {
        const dd = fract(perim.sub(time.mul(speed)).add(phase));
        return exp(dd.mul(-26.0)).add(exp(float(1).sub(dd).mul(-260.0)).mul(0.6));
      };
      let lineCol;
      if (rarity === 'rare') {
        const breathe = sin(time.mul(1.1)).mul(0.5).add(0.5);
        lineCol = color('#EEA65B').mul(breathe.mul(0.22).add(0.42));
      } else if (rarity === 'epic') {
        const hue = time.mul(0.48).add(perim.mul(4 * Math.PI));
        lineCol = prism(hue).mul(comet(0.16, 0).mul(1.7).add(0.38));
      } else {
        lineCol = mix(color('#E6B84C'), color('#FFF0C8'), comet(0.12, 0).add(comet(0.12, 0.5)).clamp(0, 1)).mul(
          comet(0.12, 0).add(comet(0.12, 0.5)).mul(1.6).add(0.34),
        );
      }
      lineMat.colorNode = lineCol.mul(this.boost).mul(dimFactor);
      const line = new THREE.Mesh(g.rimLine, lineMat);
      this.setParts.push([line, 'rimLine']);
      line.position.z = RIM_TOP - 0.0016;
      this.body.add(line);
      this.disposables.push(lineMat);
    }

    // 2b. Light pipe: the case's own light, a hairline on the gasket's inner edge in the character's colour. It
    //     follows `boost` up to 2× (a pulse makes the whole case flare, never the pipe alone into a neon tube).
    const pipeColor = uniform(new THREE.Color(spec.vfx.primaryColor));
    const pipeLevel = this.caseLight.mul(min(this.boost, 2.0)).mul(dimFactor);
    const pipeTint = mix(pipeColor, vec3(1.0, 0.96, 0.9), 0.3);
    {
      const pipeMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      pipeMat.colorNode = pipeTint.mul(pipeLevel).mul(1.35);
      const pipe = new THREE.Mesh(g.pipe, pipeMat);
      this.setParts.push([pipe, 'pipe']);
      pipe.position.z = FACE_Z + 0.0048;
      pipe.renderOrder = 4;
      this.body.add(pipe);
      this.disposables.push(pipeMat);
    }

    // 3. Dark inner chamber backing + Engraved 3D Archive Backplate on the reverse side (-FACE_Z)
    const backingMat = new THREE.MeshSSSNodeMaterial({ color: '#0C0D10', roughness: 0.9, metalness: 0 });
    scatter(backingMat, 'fibre', color('#0C0D10').rgb, float(0.24), dimFactor);
    const backing = new THREE.Mesh(sg.backing, backingMat);
    backing.position.z = Z_F + 0.0008;
    this.body.add(backing);

    const bpTex = backplateTexture(rarity);
    const bpt = crisp(texture(bpTex));
    this.backNode = bpt;
    // Only the blind centre of the stock supplies the leather grain. The old map's
    // perimeter would put a second, gold border across the new silver/copper dies.
    const card = tableTextures();
    const grainUv = uv().sub(0.5).mul(vec2(0.66, 0.76)).add(0.5);
    const stock = crisp(texture(card.cardbackAlbedo, grainUv));
    const stockOrm = crisp(texture(card.cardbackOrm, grainUv));
    const light = printLight(this.inspectionKey);
    const strike = struckMetal(rarity, bpt.rgb, light);
    const ink = max(smoothstep(0.024, 0.24, luminance(strike.albedo)), strike.metal);
    const backMat = new THREE.MeshSSSNodeMaterial({ clearcoat: 0.16, clearcoatRoughness: 0.25 });
    backMat.name = 'slab-struck-relief';
    const shade = recessShade(BACK_W, BACK_H, 0.6);
    const grain = luminance(stock.rgb).mul(1.7).add(0.94);
    const enamel = strike.albedo.mul(grain).mul(stockOrm.r).mul(1.26);
    backMat.colorNode = mix(enamel, strike.albedo, ink).mul(shade).mul(dimFactor);
    backMat.metalnessNode = ink.mul(0.64).add(0.06).add(strike.metal.mul(0.16));
    backMat.roughnessNode = mix(stockOrm.g.mul(0.78), float(0.26), ink)
      .add(strike.metal.mul(0.085)).add(strike.cavity.mul(0.22));
    const grainNormal = normalMap(crisp(texture(card.cardbackNormal, grainUv)), vec2(0.24).mul(float(1).sub(ink.mul(0.88))));
    const pressure = proceduralBump(ink.mul(detailFade(pixelFootprint(positionLocal), 68)), 0.00068);
    backMat.normalNode = normalize(mix(pressure.add(grainNormal.sub(normalView)), strike.normal, strike.metal));
    backMat.clearcoatNormalNode = backMat.normalNode;
    backMat.envNode = studioEnv(0.94);
    backMat.aoNode = float(1).sub(strike.cavity.mul(0.62));
    scatter(backMat, 'enamel', strike.albedo, float(0.13).add(strike.height.mul(0.75)),
      float(1).sub(ink.mul(0.74)).mul(dimFactor));
    // A diffuse return from the foil keeps even the microtype readable when the
    // medallion turns out of the key. It cannot flare up during an entrance pulse.
    backMat.emissiveNode = strike.albedo.mul(ink.mul(0.24).add(0.21)).mul(float(1).sub(strike.metal.mul(0.96)))
      .mul(min(this.boost, 1.15)).mul(shade).mul(dimFactor);
    backMat.outputNode = metalHighlight(float(0.85));
    this.backMesh = new THREE.Mesh(backplateGeometry(rarity), backMat);
    this.backMesh.position.z = BACK_Z;
    this.body.add(this.backMesh);

    // 4. Portrait Vault Window. Every portrait is a cut-out (scripts/portraits/) with a height map: the character
    //    stands in relief in front of a printed backdrop sunk deeper into the case. One ray per fragment is marched
    //    through the height field (parallax occlusion), and the print is lit by the room through the map's normals:
    //    the key spot, the side lights and the case's own light pipe model it, it no longer glows like a screen.
    //    Uniforms only (never per-character constants): every character shares one compiled program.
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const eyeDir = eye.div(length(eye));
    const lean = eyeDir.xy.div(max(eyeDir.z, float(0.35)));
    const portraitBase = texture(portrait);
    const depthBase = texture(depth);
    this.portraitNode = portraitBase;
    this.depthNode = depthBase;
    this.depthReady.value = depth === flatDepth ? 0 : 1;
    /** window uv → portrait uv: the print is cover-fitted with an 8 % bleed under the web plate */
    const toPortrait = (w: THREE.Node<'vec2'>) => w.sub(0.5).div(1.08).add(0.5).mul(this.portraitRepeat).add(this.portraitOffset);
    // Cast the broad forms in resin. Only the close-up uses the dense grid.
    // A low mip makes the shoulders continuous, even at alpha-cut hair.
    const border = min(uv(), vec2(1).sub(uv()));
    const poured = smoothstep(0.012, 0.075, min(border.x, border.y)).mul(this.depthReady);
    const castZ = depthBase.sample(toPortrait(uv())).level(float(3)).b.mul(poured).mul(RESIN_RISE);
    // Start the parallax ray at the reference plane, removing the part
    // already travelled through the carrier by the displaced vertices.
    const reach = lean.mul(-PORTRAIT_RELIEF).div(vec2(WINDOW.w, WINDOW.h)).clamp(-PORTRAIT_REACH, PORTRAIT_REACH);
    const u = uv().add(reach.mul(positionLocal.z.div(PORTRAIT_RELIEF)));
    const base = toPortrait(u);
    // the gradients of the flat print, for every read along the ray (a ray that jumps at the outline would otherwise
    // pick a blurred mip there), sharpened as `crisp` does under temporal anti-aliasing
    const sharpen = exp2(mipBias);
    const gx = dFdx(base).mul(sharpen);
    const gy = dFdy(base).mul(sharpen);
    const heightAt = (w: THREE.Node<'vec2'>) => depthBase.sample(toPortrait(w)).grad(gx, gy).b;
    const steps = DEVICE.handheld ? 6 : getSurfaceDetail() === 'full' ? 18 : 12;
    // The first crossing fixes the answer. Keep the same layer spacing and interpolation, and stop sampling
    // there. Every texture read in the loop uses gradients computed outside divergent control flow.
    const hitUv = Fn(() => {
      const at = u.add(reach).toVar();
      const prevUv = vec2(u).toVar();
      const prevGap = heightAt(u).sub(1).toVar();
      Loop(steps, ({ i }) => {
        const t = float(i).add(1).div(steps);
        const w = u.add(reach.mul(t));
        const gap = t.sub(float(1).sub(heightAt(w))).toVar();
        If(gap.greaterThanEqual(0), () => {
          const f = prevGap.div(min(prevGap.sub(gap), float(-1e-5))).clamp(0, 1);
          at.assign(mix(prevUv, w, f));
          Break();
        });
        prevUv.assign(w);
        prevGap.assign(gap);
      });
      return at;
    })();
    const pUv = toPortrait(hitUv);
    const portraitTex = portraitBase.sample(pUv).grad(gx, gy);
    const relief = depthBase.sample(pUv).grad(gx, gy);
    // Magnification sharpener: a portrait blown up past its texels (a slab held to the lens) gets a clamped 4-tap
    // unsharp mask in texel space, so the kernel follows the art, not the screen; minified portraits skip it.
    const texelPx = max(abs(gx.x).add(abs(gy.x)).mul(this.portraitSize.x), abs(gx.y).add(abs(gy.y)).mul(this.portraitSize.y))
      .div(sharpen)
      .mul(pixelScale);
    const magnify = float(1).sub(smoothstep(0.3, 0.6, texelPx));
    const portraitRgb = Fn(() => {
      const out = portraitTex.rgb.toVar();
      If(magnify.greaterThan(0.01), () => {
        const t = vec2(1).div(this.portraitSize);
        const a = portraitBase.sample(pUv.add(vec2(t.x, 0))).grad(gx, gy).rgb;
        const b = portraitBase.sample(pUv.sub(vec2(t.x, 0))).grad(gx, gy).rgb;
        const c = portraitBase.sample(pUv.add(vec2(0, t.y))).grad(gx, gy).rgb;
        const d = portraitBase.sample(pUv.sub(vec2(0, t.y))).grad(gx, gy).rgb;
        const lo = min(min(a, b), min(min(c, d), out));
        const hi = max(max(a, b), max(max(c, d), out));
        const blur = a.add(b).add(c).add(d).mul(0.25);
        out.assign(out.add(out.sub(blur).mul(magnify.mul(0.85))).clamp(lo, hi));
      });
      return out;
    })();
    // Where the figure has left the print: a cut-out leaves its backdrop; in a full art the scene round it runs on, out
    // of focus and in its shade, and where none is near there is a dark hollow. In w, where that was, a little past the
    // outline: the relief that raised it must not be seen round an empty place.
    const absent = float(1).sub(this.figure);
    const cutout = portraitTex.a.mul(this.figure);
    const left = Fn(() => {
      const out = vec4(portraitRgb, portraitTex.a.mul(absent)).toVar();
      if (DEVICE.handheld) return out; // nobody leaves a print on a phone
      If(this.portraitFill.mul(absent).greaterThan(0.001), () => {
        const beside = vec4(0).toVar();
        for (let k = 0; k < 16; k++) {
          const t = (k * Math.PI) / 4;
          const [r, mip, share] = k < 8 ? [0.09, 4, 1] : [0.2, 5, 0.3];
          const p = portraitBase.sample(pUv.add(vec2(Math.cos(t) * r, Math.sin(t) * r * 0.83))).level(float(mip));
          beside.addAssign(vec4(p.rgb, 1).mul(float(1).sub(p.a).pow2().mul(share)));
        }
        const far = portraitBase.sample(pUv).level(float(6));
        const hollow = mix(vec3(dot(far.rgb, vec3(0.2126, 0.7152, 0.0722))), far.rgb, 0.4).mul(0.3);
        const scene = beside.rgb.div(max(beside.w, 0.001)).mul(float(1).sub(smoothstep(0.45, 1, far.a).mul(0.5)));
        const behind = mix(hollow, scene, smoothstep(0, 0.8, beside.w));
        const where = max(out.w, smoothstep(0.02, 0.3, portraitBase.sample(pUv).level(float(4)).a).mul(absent));
        out.assign(vec4(mix(out.rgb, behind, where), where));
      });
      return out;
    })();
    const print = left.rgb;
    const gone = left.w;

    // the backdrop is printed on the floor of the window (deep layer), the aura floats a little above it
    const deepU = u.add(reach);
    const midU = u.add(reach.mul(0.8));
    // the window is sunk under the web plate: its bars shade the print, and the light pipe washes its edges
    const inset = recessShade(WINDOW.w, WINDOW.h);
    const windowWash = pipeTint.mul(pipeWash(WINDOW.w, WINDOW.h)).mul(pipeLevel).mul(0.3);

    // the face, where the pipeline found it (portrait uv, v up), seen in the window: the backdrop's light, rings,
    // halo and sunburst are centred on it
    const measured = portraitFrame(spec.id)?.face;
    const face = measured ?? CANONICAL_FACE;
    const faceUv = uniform(new THREE.Vector2(face[0], 1 - face[1]));
    const faceAt = faceUv.sub(this.portraitOffset).div(this.portraitRepeat).sub(0.5).mul(1.08).add(0.5);
    const primary = uniform(new THREE.Color(spec.vfx.primaryColor));
    const secondary = uniform(new THREE.Color(spec.vfx.secondaryColor));
    const look = BACKDROP[rarity];
    const paper = uniform(new THREE.Color(look.stock));
    const tintAmount = uniform(look.tint);
    const foilTint = uniform(new THREE.Color(RARITY[rarity].accent));
    const foilStrength = uniform(rarity === 'mythic' ? 0.95 : rarity === 'epic' ? 0.78 : rarity === 'rare' ? 0.4 : 0.07);
    const foilKind = uniform(rarity === 'mythic' ? 3 : rarity === 'epic' ? 2 : rarity === 'rare' ? 1 : 0);

    // Backdrop: the rarity's card stock washed with the character's colours, a studio light behind the head, the
    // archive target rings and the medium's screen, the vignette of a print under a bezel, and the character's own
    // shadow cast on it along the dominant light.
    const top = mix(paper, primary, tintAmount);
    const bottom = mix(paper.mul(0.45), secondary, tintAmount.mul(0.55)).mul(0.6);
    const grad = mix(bottom, top, deepU.y.clamp(0, 1).pow(1.2));
    const ffp = pixelFootprint(positionLocal);
    const ringDist = length(deepU.sub(faceAt).add(vec2(0, 0.02)).mul(vec2(1.0, 1.18)));
    const spot = smoothstep(0.66, 0.0, ringDist);
    const targetRings = aaLine(abs(fract(ringDist.mul(4.5)).sub(0.5)), 0.012).mul(0.026);
    const screen = stockScreen(spec.medium, deepU, ringDist, ffp);
    const vignette = smoothstep(0.78, 0.22, length(deepU.sub(vec2(0.5, 0.55)).mul(vec2(1.15, 0.92))));
    // Mid layer: character aura halo + rising energy wisps behind the cutout
    const aura = smoothstep(0.74, 0.0, length(midU.sub(faceAt).mul(vec2(1.0, 1.28)))).mul(0.5);
    // animated wisps: one more noise per portrait pixel on every slab, left out on the 'lite' surface tier
    const wisps =
      getSurfaceDetail() === 'full'
        ? smoothstep(0.35, 0.85, mx_noise_float(vec3(midU.x.mul(7.0), midU.y.mul(4.5).sub(time.mul(0.18)), float(1.7)))).mul(0.12)
        : float(0);
    // A close contact shadow under the die-cut (height starts at .22) and a softer penumbra
    // for the highest relief. Full-art scenes have their own depth below .20. It softens as its caster leaves the print.
    const delta = shadowOffset(light, PORTRAIT_RELIEF);
    const caster = (t: number, mip: number) => depthBase.sample(toPortrait(deepU.add(delta.mul(t)))).level(absent.mul(1.7).add(mip)).b;
    const contact = smoothstep(0.19, 0.42, caster(0.28, 2));
    const cast = getSurfaceDetail() === 'full' ? mix(contact, smoothstep(0.31, 0.7, caster(0.7, 3.3)), 0.46) : contact;
    const dropShadow = cast.mul(uniform(look.shadow)).mul(smoothstep(-0.04, 0.32, light.z)).mul(this.depthReady);
    const backdrop = grad
      .mul(spot.mul(0.75).add(0.5))
      .add(top.mul(aura.add(wisps)).mul(0.6))
      .add(mix(foilTint, vec3(1), 0.62).mul(screen).add(vec3(targetRings)))
      .mul(mix(float(0.55), float(1), vignette));

    // View-reactive collector foil, one print technique per rarity (vivid on the backdrop matting, a whisper over
    // the character). Uniform-driven branches: every character of every rarity shares one compiled program.
    //  · rare   — linear holo: a fine engraved line screen that lights up in a band following the tilt;
    //  · epic   — shattered-prism foil: crystalline shards (two skewed grids), each with its own facet angle and
    //             hue, flaring in turn as the slab leans;
    //  · mythic — gilt sunburst: fine rays from behind the character, a glint running round them with the tilt,
    //             and sparse gold-leaf glitter that catches the light flake by flake.
    const tiltPhase = lean.x.mul(2.4).add(lean.y.mul(1.5)).add(time.mul(0.07));
    const foilBandA = smoothstep(0.24, 0.0, abs(fract(deepU.x.mul(1.15).add(deepU.y.mul(0.72)).sub(tiltPhase)).sub(0.5)));
    const foilBandB = smoothstep(0.12, 0.0, abs(fract(deepU.x.mul(-0.85).add(deepU.y.mul(1.1)).add(tiltPhase.mul(0.7))).sub(0.5))).mul(0.6);
    const finish = printFinish(print, relief.rgb, cutout, pUv.sub(faceUv), measured?.[2] ?? 0, ffp, this.depthReady);
    const solid = max(cutout, this.portraitFill);
    const shaded = normalize(mix(vec3(0, 0, 1), finish.normal, solid.sub(gone).max(0)));
    const { film, highlight } = foilSpectrum(eyeDir, light, shaded, deepU.x.mul(185).add(deepU.y.mul(110)).add(relief.b.mul(86)).add(245));
    const foilCol = Fn(() => {
      const out = vec3(0).toVar();
      If(foilKind.equal(1), () => {
        const lines = sin(deepU.y.mul(420.0)).mul(0.5).add(0.5).mul(detailFade(ffp, 120.0)).mul(0.5).add(0.5);
        out.assign(mix(foilTint, vec3(1.0, 0.93, 0.8), foilBandA.mul(0.64)).mul(lines).mul(foilBandA.add(foilBandB.mul(0.6))).mul(1.5));
      })
        .ElseIf(foilKind.equal(2), () => {
          const ca = deepU.mul(vec2(15.0, 19.0)).add(vec2(deepU.y.mul(5.2), 0));
          const cb = deepU.mul(vec2(19.0, 13.0)).add(vec2(0, deepU.x.mul(-6.4)));
          const idA = ca.floor();
          const idB = cb.floor();
          const shard = hash(idA.x.add(idA.y.mul(31.0)).add(idB.x.mul(57.0)).add(idB.y.mul(113.0)));
          const shard2 = hash(shard.mul(91.7).add(3.3));
          const edgeA = min(min(fract(ca.x), float(1).sub(fract(ca.x))), min(fract(ca.y), float(1).sub(fract(ca.y))));
          const edgeB = min(min(fract(cb.x), float(1).sub(fract(cb.x))), min(fract(cb.y), float(1).sub(fract(cb.y))));
          const web = aaLine(min(edgeA, edgeB), 0.035).mul(detailFade(ffp, 40.0));
          const facet = smoothstep(0.72, 1.0, sin(shard.mul(6.283).add(lean.x.mul(5.5)).add(lean.y.mul(3.5)).add(time.mul(0.12))).mul(0.5).add(0.5));
          const prism = mix(foilTint, vec3(0.92, 0.99, 1), shard2.mul(0.5).add(0.32));
          // the shards themselves stay a faint tint; their fracture lines and the shard catching the light carry it
          out.assign(prism.mul(facet.mul(0.5).add(web.mul(foilBandA.mul(0.8).add(0.35))).add(foilBandA.mul(0.12))));
        })
        .ElseIf(foilKind.equal(3), () => {
          const c = deepU.sub(faceAt).mul(vec2(1.0, 1.25));
          const ang = atan(c.y, c.x);
          const rays = aaLine(abs(fract(ang.mul(48.0 / (Math.PI * 2))).sub(0.5)), 0.08).mul(detailFade(ffp, 60.0));
          const sweep = pow(cos(ang.sub(lean.x.mul(3.2)).sub(lean.y.mul(1.6)).sub(time.mul(0.15))).mul(0.5).add(0.5), 6.0);
          const g = deepU.mul(vec2(130.0, 165.0));
          const gid = g.floor();
          const h1 = hash(gid.x.add(gid.y.mul(173.0)).add(5.0));
          const h2 = hash(gid.x.mul(1.71).add(gid.y.mul(37.0)).add(19.0));
          const flake = step(0.94, h1).mul(smoothstep(0.42, 0.1, length(fract(g).sub(0.5))));
          const glint = pow(max(sin(h2.mul(6.283).add(lean.x.mul(16.0)).add(lean.y.mul(10.0)).add(time.mul(0.4))), 0.0), 10.0);
          const glitter = flake.mul(glint).mul(detailFade(ffp, 200.0)).mul(2.2);
          const gold = mix(color('#E6B84C'), color('#FFF1C9'), sweep);
          // Interlaced guilloché cut into the sunburst, bright only on the arc facing the light.
          const ring = abs(length(c).sub(0.343));
          const loops = aaLine(abs(ring.sub(abs(sin(ang.mul(16))).mul(0.028))), 0.0024).mul(finish.macro);
          const corona = loops.mul(sweep.mul(0.84).add(0.36));
          out.assign(gold.mul(rays.mul(sweep.mul(0.9).add(0.12)).add(foilBandA.mul(0.3)).add(glitter).add(corona)));
        })
        .Else(() => {
          out.assign(foilTint.mul(foilBandA));
        });
      return out;
    })();
    // Keep the foil behind the subject. Only the raised lacquer on the subject takes a highlight.
    const matting = float(1).sub(cutout).mul(float(1).sub(this.portraitFill.mul(0.64)));
    const spectral = mix(vec3(1), film, mix(float(0.8), float(0.24), step(2.5, foilKind)));
    const foilAdd = foilCol.mul(spectral).mul(foilStrength).mul(matting).mul(0.33);

    // Light: the relief's normals on the character (x right, y up, as the window's own axes), the flat print around
    // it. A touch of the case's light catches the outline where the relief turns away (its rim).
    const rim = smoothstep(0.45, 0.9, float(1).sub(shaded.z)).mul(cutout);
    // Foil pressed around the outside of the die-cut. Read a softened matte only in close-ups,
    // at the same parallax hit as the ink. Faces and the interiors of opaque shapes stay clear.
    const edgeInk = getSurfaceDetail() === 'full'
      ? whenVisible(finish.macro, () => smoothstep(0.035, 0.4, portraitBase.sample(pUv).level(float(3.4)).a.sub(portraitTex.a)).mul(this.figure))
      : float(0);
    const stamp = edgeInk.mul(finish.macro).mul(foilStrength).mul(foilBandA.mul(0.37).add(0.21));
    const plated = mix(foilTint, vec3(1.0, 0.95, 0.82), 0.34).mul(spectral).mul(stamp);
    const lacquer = mix(vec3(1), spectral, 0.58).mul(highlight).mul(finish.polish).mul(0.17);
    const shadow = dropShadow.mul(matting);
    const pic = mix(backdrop, print, solid).add(foilAdd).mul(float(1).sub(shadow)).add(plated);
    // `portraitGlow` 1 = at rest: lit by the room with a faint glow of its own; below 1 the print goes dark (a
    // cinematic dims it), above 1 it lights up as it did when the portrait was a screen
    const glow = this.portraitGlow;
    const portraitMat = new THREE.MeshSSSNodeMaterial({ roughness: 0.6, metalness: 0 });
    portraitMat.name = 'slab-pigmented-resin';
    portraitMat.positionNode = Fn(() => {
      // The resin is rigid. Give the temporal pass the same local surface
      // on both frames, or it sees phantom motion along every raised edge.
      const surface = positionLocal.add(vec3(0, 0, castZ)).toVar();
      positionPrevious.assign(surface);
      return surface;
    })();
    const resin = relief.b.mul(this.depthReady).mul(RESIN_RISE * 100).add(0.105);
    const perMm = this.portraitRepeat.div(vec2(WINDOW.w, WINDOW.h).mul(108));
    const pigment = resinReturn(portraitBase, pUv, this.portraitSize.x.mul(perMm.x), perMm, resin, light,
      solid.sub(gone).max(0).mul(finish.macro).mul(this.depthReady), pic);
    scatter(portraitMat, 'resin', pigment, resin, dimFactor.mul(inset).mul(solid.mul(0.8).add(0.2)));
    portraitMat.colorNode = pic.add(lacquer).mul(inset).mul(mix(float(0.3), float(1), min(glow, 1))).mul(dimFactor);
    portraitMat.normalNode = transformNormalToView(shaded);
    portraitMat.roughnessNode = finish.roughness;
    portraitMat.emissiveNode = pic
      .mul(inset)
      .mul(glow.mul(PORTRAIT_EMIT).add(max(glow.sub(1), 0).mul(0.45)))
      .add(pipeTint.mul(rim).mul(pipeLevel).mul(0.12))
      .mul(dimFactor)
      .add(windowWash);
    portraitMat.outputNode = printShoulder();
    this.portraitMesh = new THREE.Mesh(sg.window, portraitMat);
    this.portraitMesh.position.set(0, WINDOW.y, LAYER_Z);
    this.body.add(this.portraitMesh);

    // 5. Header Plaque
    const pTex = plaquePrint ?? plaqueTexture(plaqueSpec(spec));
    const plaqueMat = new THREE.MeshSSSNodeMaterial({ roughness: 0.68, metalness: 0 });
    plaqueMat.name = 'slab-pressed-fibre';
    const pt = crisp(texture(pTex));
    this.plaqueNode = pt;
    const plaqueShade = recessShade(PLAQUE.w, PLAQUE.h, 0.52);
    // Cold-pressed ink on bright stock, hot foil on dark enamel and on the grade.
    // Infer the height of the cut from the same texel as the ink. No second atlas
    // or program is needed when a different edition replaces the one in hand.
    const darkStock = uniform(rarity === 'epic' || rarity === 'mythic' ? 1 : 0);
    const metal = max(darkStock, smoothstep(0.726, 0.744, uv().x));
    const bright = smoothstep(0.065, 0.48, luminance(pt.rgb));
    const gilding = bright.mul(metal);
    scatter(plaqueMat, 'fibre', pt.rgb, bright.mul(0.14).add(0.12), float(1).sub(gilding.mul(0.85)).mul(dimFactor));
    const reliefH = bright.sub(float(1).sub(metal)).mul(detailFade(pixelFootprint(positionLocal), 98));
    plaqueMat.normalNode = proceduralBump(reliefH, 0.00052);
    plaqueMat.metalnessNode = gilding.mul(0.38);
    plaqueMat.roughnessNode = metal.mul(-0.15).add(0.71).sub(gilding.mul(0.26));
    plaqueMat.clearcoatNode = metal.mul(0.11).add(gilding.mul(0.22));
    plaqueMat.clearcoatRoughnessNode = float(0.32).sub(gilding.mul(0.16));
    plaqueMat.clearcoatNormalNode = plaqueMat.normalNode;
    plaqueMat.envNode = studioEnv(0.56);
    plaqueMat.colorNode = pt.rgb.mul(plaqueShade).mul(dimFactor);
    plaqueMat.emissiveNode = pt.rgb
      .mul(metal.mul(0.24).add(0.18))
      .mul(plaqueShade)
      .mul(dimFactor)
      .add(pipeTint.mul(pipeWash(PLAQUE.w, PLAQUE.h, 0.022)).mul(pipeLevel).mul(0.055));
    plaqueMat.outputNode = printShoulder();
    const plaque = new THREE.Mesh(g.plaque, plaqueMat);
    this.setParts.push([plaque, 'plaque']);
    plaque.position.set(0, PLAQUE.y, LAYER_Z);
    this.body.add(plaque);

    // 6. Footer Stat Strip
    const fTex = footerTexture({ stats: null, keys: STAT_KEYS, rarity });
    this.sealedFooter = fTex;
    const footerMat = new THREE.MeshSSSNodeMaterial({ roughness: 0.58, metalness: 0 });
    footerMat.name = 'slab-enamel-inlay';
    const ft = crisp(texture(fTex));
    this.footerNode = ft;
    this.baseTex = { plaque: pTex, footer: fTex, back: bpTex };
    const footerShade = recessShade(FOOTER.w, FOOTER.h, 0.4);
    const inlay = smoothstep(0.065, 0.58, luminance(ft.rgb));
    scatter(footerMat, 'enamel', ft.rgb, inlay.mul(0.19).add(0.16), dimFactor.mul(footerShade));
    footerMat.normalNode = proceduralBump(inlay.mul(detailFade(pixelFootprint(positionLocal), 90)), 0.00048);
    footerMat.roughnessNode = inlay.mul(-0.2).add(0.62);
    footerMat.clearcoatNode = inlay.mul(0.12).add(0.14);
    footerMat.clearcoatRoughnessNode = float(0.23);
    footerMat.clearcoatNormalNode = footerMat.normalNode;
    footerMat.colorNode = ft.rgb.mul(footerShade).mul(dimFactor);
    footerMat.emissiveNode = ft.rgb
      .mul(0.3)
      .mul(footerShade)
      .mul(dimFactor)
      .add(pipeTint.mul(pipeWash(FOOTER.w, FOOTER.h, 0.02)).mul(pipeLevel).mul(0.1));
    footerMat.outputNode = printShoulder();
    const footer = new THREE.Mesh(g.footer, footerMat);
    this.setParts.push([footer, 'footer']);
    footer.position.set(0, FOOTER.y, LAYER_Z);
    this.body.add(footer);

    // 7. Crystal: a pane of museum glass, 1 mm thick, with a wide polished chamfer. Everything on it is light it
    //    receives: the studio mirrored by its faces (through an anti-reflective coat: a quiet mirror face-on, a faint
    //    violet-green film on what it mirrors, a Fresnel that still climbs at grazing angles), the lamps' highlights,
    //    dust and hairlines lit like any surface. The chamfer and the edge show what lies behind them, bent and
    //    greened by the light's path in the glass (`setSlabGlass`); on 'lite' they only absorb. Drawn premultiplied
    //    (ONE, ONE_MINUS_SRC_ALPHA): on the faces (alpha 0) the mirrored light is added to what is behind, on the
    //    chamfer what the glass lets through takes its place.
    const glassMat = new THREE.MeshSSSNodeMaterial({
      color: 0x000000,
      metalness: 0,
      roughness: 0.03,
      ior: GLASS_IOR,
      // the anti-reflective coat: a third of the bare pane's reflectance face-on (about 1.3 %), all of it at grazing
      specularColor: new THREE.Color(0.3, 0.3, 0.3),
      specularIntensity: 1,
      iridescence: 0.25,
      iridescenceIOR: 1.38,
      transparent: true,
      depthWrite: false,
    });
    glassMat.blending = THREE.CustomBlending;
    glassMat.blendSrc = THREE.OneFactor;
    glassMat.blendDst = THREE.OneMinusSrcAlphaFactor;
    glassMat.blendSrcAlpha = THREE.ZeroFactor;
    glassMat.blendDstAlpha = THREE.OneFactor;
    // the coat: a quarter wave of magnesium fluoride for green
    glassMat.iridescenceThicknessNode = float(105);
    glassMat.envNode = studioEnv(0.6);
    // Normalized 0..1 crystal face coordinates from positionLocal (independent of ExtrudeGeometry UVs)
    const gu = positionLocal.xy.div(vec2(W - 0.1, H - 0.1)).add(0.5);
    // the sweep: a strip light drawn across the pane (hover, the flash of a choreography)
    const diag = gu.x.add(gu.y.mul(0.55)).sub(this.sweepPos);
    const band = smoothstep(0.09, 0.0, abs(diag)).mul(0.75).add(smoothstep(0.018, 0.0, abs(diag)).mul(0.65));
    const band2 = smoothstep(0.025, 0.0, abs(diag.add(0.11))).mul(0.38);
    // What use leaves on the face: hairline scratches and dust motes scatter the light that falls on them (a lit
    // albedo, resolved in close-ups only), thumb smudges of grease widen the mirror's lobe.
    const { smudge, dust, scratches } = crystalWear(spec.serial ?? serialFromId(spec.id));
    glassMat.colorNode = vec3(0.32, 0.31, 0.3).mul(dust).add(vec3(0.06, 0.06, 0.06).mul(scratches));
    glassMat.roughnessNode = float(0.03).add(smudge.mul(0.14)).add(scratches.mul(0.12)).add(dust.mul(0.6)).min(0.7);

    // chamfer and edge: 0 on the two faces, 1 where the pane turns (geometry normal)
    const coat = crystalCoating(rarity, this.inspectionKey.w, smudge);
    const { edge } = coat;
    glassMat.name = 'slab-cut-crystal';
    scatter(glassMat, 'crystal', coat.tint.rgb, float(1).add(edge.mul(0.52)), edge.add(smudge.mul(0.08)).mul(dimFactor));
    const holeR = this.crackHole.z;
    const inHole = smoothstep(holeR.add(0.0001), holeR.mul(0.8), length(positionLocal.xy.sub(this.crackHole.xy))).mul(step(0.002, holeR));
    const keep = float(1).sub(inHole);
    const sweepGlow = mix(vec3(1.0, 0.96, 0.88), coat.tint, 0.22)
      .mul(band.add(band2).mul(this.sweepIntensity).mul(smudge.mul(0.6).add(1.0)))
      .mul(keep);
    glassMat.emissiveNode = sweepGlow;
    // what crosses the glass where it turns: what lies behind, bent ('refract'), or only absorbed ('lite')
    const cover = edge.mul(GLASS === 'refract' ? 0.94 : 0.34).mul(keep);
    const through = GLASS === 'refract' ? crystalTransmission().mul(cover) : vec3(0, 0, 0);
    // the mirror is softened on the faces (a lamp's spike on a near-perfect pane would bloom into a white disc over
    // the portrait), much less on the chamfer, whose lines of light are what says "glass"; the sweep keeps its flare
    const mirrored = glassShoulder(max(output.rgb.sub(sweepGlow), 0.0), coat.ceiling, 0.009);
    glassMat.outputNode = vec4(mirrored.add(coat.reflected).mul(keep).add(sweepGlow).add(through), cover);
    const glass = new THREE.Mesh(g.glass, glassMat);
    this.setParts.push([glass, 'glass']);
    glass.position.z = GLASS_Z;
    glass.renderOrder = 5;
    this.body.add(glass);

    this.disposables.push(frameMat, backingMat, backMat, portraitMat, plaqueMat, footerMat, glassMat, pTex);

    if (rarity === 'mythic') this.addMotes();
    // Animations act on the two pivots. The case parts are rigid, even during a retessellation.
    for (const part of this.body.children) {
      part.updateMatrix();
      part.matrixAutoUpdate = false;
      // Three keeps per-object bindings even when a mesh uses a shared material.
      // Only own the original case parts, never effects attached during play.
      this.disposables.push(part);
    }
    batchSlab(this.body.children, this.frame, this.backMesh);
    LIVE_SLABS.add(this);
  }

  /** Re-points the slab's meshes at the geometry set of the current detail level (see `setSlabDetail`). */
  retessellate(): void {
    const g = slabGeometry(this.spec.rarity);
    this.backMesh.geometry = backplateGeometry(this.spec.rarity);
    for (const [mesh, part] of this.setParts) {
      const geo = g[part];
      if (geo) mesh.geometry = geo;
    }
  }

  /** Golden Kintsugi leaf shards & rising embers drifting around mythic slabs. */
  private addMotes(): void {
    const mat = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const id = instanceIndex.toFloat().mul(4.0);
    const r1 = hash(id.add(1));
    const r2 = hash(id.add(2));
    const r3 = hash(id.add(3));
    const life = fract(r2.add(time.mul(0.12).mul(r3.add(0.5))));
    const ang = r1.mul(6.283).add(time.mul(r3.sub(0.5).mul(0.95)));
    const radius = float(0.6).add(r3.mul(0.28));
    const x = cos(ang).mul(radius).mul(0.96);
    const y = life.mul(2.0).sub(1.0).mul(0.96);
    const z = sin(ang).mul(0.24).add(0.05);
    mat.positionNode = vec3(x, y, z);
    mat.rotationNode = time.mul(r3.sub(0.5).mul(3.2)).add(r1.mul(6.28));

    const fade = smoothstep(0.0, 0.2, life).mul(smoothstep(1.0, 0.7, life));
    const q = uv().sub(vec2(0.5, 0.5));
    const d = length(q);
    // Alternate between faceted gold-leaf diamonds and soft glowing kintsugi embers
    const isLeaf = step(0.55, r3);
    const diamond = smoothstep(0.46, 0.12, abs(q.x).mul(1.5).add(abs(q.y)));
    const softOrb = smoothstep(0.5, 0.0, d);
    const shapeMask = mix(softOrb, diamond, isLeaf);
    const twinkle = sin(time.mul(5.0).add(r1.mul(25.0))).mul(0.25).add(0.85);

    mat.colorNode = mix(color('#FFD27A'), color('#FFF1C2'), isLeaf).mul(1.5).mul(twinkle).mul(this.boost);
    mat.opacityNode = shapeMask.mul(fade).mul(float(1).sub(this.dim));
    mat.scaleNode = r1.mul(0.018).add(0.01);
    const motes = new THREE.Sprite(mat);
    motes.count = 30;
    motes.frustumCulled = false;
    motes.renderOrder = 6;
    this.body.add(motes);
    this.disposables.push(mat);
  }

  get sealed(): boolean {
    return this.sealedFlag;
  }

  /** What is printed on the case at table size: a stand-in that breaks in its place wears the same (`vfx/cards`). */
  get prints(): Readonly<{ plaque: THREE.Texture; footer: THREE.Texture; back: THREE.Texture }> {
    return this.baseTex;
  }

  /** Prepare the scores without changing what the card shows. An early reveal always wins the race. */
  async primeFooter(hooks: SlabWarmHooks): Promise<void> {
    if (this.printingFooter || this.openFooter || !LIVE_SLABS.has(this)) return;
    this.printingFooter = true;
    try {
      const { stats, rarity } = this.spec;
      const footer = await tryPrintSlab({ kind: 'footer', spec: { stats, keys: STAT_KEYS, rarity }, scale: 1 });
      if (!footer) return;
      if (this.openFooter || !LIVE_SLABS.has(this)) {
        footer.dispose();
        return;
      }
      this.openFooter = footer;
      await (hooks.afterFrame?.() ?? idle());
      if (this.openFooter === footer && this.sealedFlag) hooks.upload(footer);
    } finally {
      this.printingFooter = false;
    }
  }

  /** `false` breaks the seal: the stat strip (and the certificate's OVERALL) print the real values. */
  setSealed(on: boolean): void {
    if (on === this.sealedFlag) return;
    this.sealedFlag = on;
    if (!on && !this.openFooter) {
      this.openFooter = footerTexture({ stats: this.spec.stats, keys: STAT_KEYS, rarity: this.spec.rarity });
    }
    this.baseTex.footer = on ? this.sealedFooter : this.openFooter!;
    if (this.detailTex) {
      this.setDetail(false);
      this.setDetail(true);
    } else this.footerNode.value = this.baseTex.footer;
  }

  /**
   * Close-up detail: `true` reprints the plaque (3×), the stat strip (3×) and a personal certificate on the back (2×)
   * for a slab held up to the camera, one texture per frame so the pick-up never hitches; `false` puts the shared
   * table-resolution prints back and frees the close-up ones.
   */
  setDetail(high: boolean): void {
    if (high === (this.detailTex !== null)) return;
    const sg = sharedGeometry();
    this.portraitMesh.geometry = high ? sg.heldWindow : sg.window;
    const job = ++this.detailJob;
    if (!high) {
      this.plaqueNode.value = this.baseTex.plaque;
      this.footerNode.value = this.baseTex.footer;
      this.backNode.value = this.baseTex.back;
      for (const t of this.detailTex ?? []) t.dispose();
      this.detailTex = null;
      return;
    }
    const list: THREE.Texture[] = [];
    this.detailTex = list;
    const spec = this.spec;
    const sealed = this.sealedFlag;
    const overall = sealed ? null : STAT_KEYS.reduce((sum, k) => sum + spec.stats[k], 0) / STAT_KEYS.length;
    const label = plaqueSpec(spec);
    const steps: [THREE.TextureNode, SlabPrint][] = [
      [this.plaqueNode, { kind: 'plaque', spec: label, scale: 3 }],
      [this.footerNode, { kind: 'footer', spec: { stats: sealed ? null : spec.stats, keys: STAT_KEYS, rarity: spec.rarity }, scale: 3 }],
      [this.backNode, { kind: 'back', spec: { ...label, overall }, scale: 2 }],
    ];
    const next = async (): Promise<void> => {
      if (job !== this.detailJob) return;
      const step = steps.shift();
      if (!step) return;
      const [node, print] = step;
      const texture = await printSlab(print);
      // The slab may have been put down, unsealed, or disposed while the worker was drawing.
      if (job !== this.detailJob) {
        texture.dispose();
        return;
      }
      list.push(texture);
      node.value = texture;
      if (steps.length) requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }

  /**
   * Sets the cover-fit window for a portrait of the given aspect (w/h). The portraits are 5:6, a hair narrower than
   * the window: 2 % of their height is left out, nearly all of it at the bottom, so the face sits where the
   * backdrop's light and rings are centred. Monograms and other pictures fit the same way.
   */
  fitPortrait(tex: THREE.Texture): void {
    const [iw, ih] = portraitPixels(tex);
    this.portraitSize.value.set(iw, ih);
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

  /** A new portrait and its relief (flat without one); `whole`: a full art, shown with its scene. */
  setPortrait(tex: THREE.Texture, depth: THREE.Texture = flatDepthTexture(), whole = false): void {
    this.portraitNode.value = tex;
    this.depthNode.value = depth;
    this.depthReady.value = depth === flatDepth ? 0 : 1;
    this.portraitFill.value = whole ? 1 : 0;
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
    gsap.to(this.caseLight, { value: on ? 1.25 : 0.6, duration: 0.25, ease: 'power2.out', overwrite: true });
    if (on) this.sweep(0.7, 1.1);
  }

  setDim(amount: number, duration = 0.4): void {
    gsap.to(this.dim, { value: amount, duration, ease: 'power2.out' });
  }

  dispose(): void {
    if (!LIVE_SLABS.delete(this)) return;
    this.group.removeFromParent();
    this.setDetail(false);
    this.openFooter?.dispose();
    this.openFooter = null;
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
  }
}

/* ── factory ────────────────────────────────────────────────────────────── */
/** Renderer-side warm-up services (callbacks keep the factory renderer-agnostic; the FX lab runs without them). */
export interface SlabWarmHooks {
  /** Stage the small planar reflection with the rest of the print on receivers that support it. */
  reflections?: boolean;
  /** Pre-builds shaders, pipelines and texture uploads for an object that is about to be shown. */
  compile(object: THREE.Object3D): Promise<void>;
  /** Uploads a texture (+ mipmaps) to the GPU ahead of its first render. */
  upload(texture: THREE.Texture): void;
  /** Yield to foreground draws before starting a speculative upload. */
  afterFrame?(): Promise<void>;
}

/** A portrait that keeps its own scene (the manifest's `bg`): the slab shows it whole, not as a cut-out. */
const isFullArt = (spec: SlabSpec): boolean => portraitFrame(spec.id)?.bg === 1;

export class SlabFactory {
  private readonly cache = new Map<string, Promise<THREE.Texture>>();
  private readonly resolved = new Map<string, THREE.Texture>();
  /** The relief of each resolved portrait, by the same key. */
  private readonly depths = new Map<string, THREE.Texture>();
  // A portrait can finish before the worker prints its plaque. Protect that
  // gap until a live slab owns the texture, including concurrent duplicates.
  private readonly printing = new Map<string, number>();
  private readonly maxAnisotropy: number;
  private readonly blank: THREE.Texture;
  private warm: SlabWarmHooks | null = null;
  /** Slabs built + precompiled ahead of their reveal (each consumed once by createReady). */
  private readonly prepared = new Map<string, Promise<Slab>>();
  private streamId = 0;
  /** Reuse each boot specimen once, leaving the renderer to retain the programs. */
  private readonly anchors = new Map<SlabSpec, Slab>();
  private bootPrints?: Map<SlabSpec, THREE.CanvasTexture | undefined>;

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

  /** Only placed cards need a second footer. Its synchronous reveal remains the fallback. */
  primeFooter(slab: Slab): void {
    if (this.warm) void slab.primeFooter(this.warm).catch(() => undefined);
  }

  /**
   * Load (and cache) a local portrait with its relief; resolves to the portrait once both are on their way to the
   * GPU (a telephone reads the `sd` file). A portrait that cannot decode becomes a monogram, a missing relief a
   * flat one: the slab is never left waiting.
   */
  loadPortrait(spec: Pick<SlabSpec, 'imagePath' | 'name' | 'vfx'>): Promise<THREE.Texture> {
    const key = spec.imagePath;
    const hit = this.cache.get(key);
    if (hit) {
      const texture = this.resolved.get(key);
      if (texture) {
        this.resolved.delete(key);
        this.resolved.set(key, texture);
      }
      return hit;
    }
    const p = Promise.all([this.fetchPortrait(spec), this.fetchDepth(key)]).then(([portrait, depth]) => {
      this.resolved.set(key, portrait.tex);
      // a monogram has no relief: the one on disk belongs to a picture that is not there
      this.depths.set(key, portrait.ok ? depth : flatDepthTexture());
      if (!portrait.ok && depth !== flatDepthTexture()) disposePortrait(depth);
      return portrait.tex;
    });
    this.cache.set(key, p);
    return p;
  }

  /** The relief loaded with a portrait (flat until it is). */
  depthOf(imagePath: string): THREE.Texture {
    return this.depths.get(imagePath) ?? flatDepthTexture();
  }

  private async fetchPortrait(spec: Pick<SlabSpec, 'imagePath' | 'name' | 'vfx'>): Promise<{ tex: THREE.Texture; ok: boolean }> {
    const key = spec.imagePath;
    const urls = DEVICE.handheld ? [portraitUrl(key, 'sd'), key] : [key];
    for (const url of urls) {
      try {
        const tex = await loadPortraitImage(url);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = this.maxAnisotropy;
        this.toGpu(tex, key);
        return { tex, ok: true };
      } catch {
        /* the next file, or the monogram */
      }
    }
    console.warn(`[SlabFactory] portrait failed: ${key}`);
    const tex = monogramPortrait({ name: spec.name, primary: spec.vfx.primaryColor, secondary: spec.vfx.secondaryColor });
    return { tex, ok: false };
  }

  private async fetchDepth(key: string): Promise<THREE.Texture> {
    try {
      const tex = await loadPortraitImage(portraitUrl(key, 'depth'));
      tex.colorSpace = THREE.NoColorSpace;
      tex.anisotropy = Math.min(4, this.maxAnisotropy);
      this.toGpu(tex, key);
      return tex;
    } catch {
      return flatDepthTexture();
    }
  }

  /**
   * Mipmaps, then to the GPU now instead of on the reveal frame; the page keeps only a small copy of the pixels.
   * The size the picture was drawn at stays in `userData.pixels` (the copy is a quarter of it).
   */
  private toGpu(tex: THREE.Texture, key: string): void {
    const img = tex.image as { width?: number; height?: number } | undefined;
    if (img?.width && img.height) tex.userData.pixels = [img.width, img.height];
    tex.generateMipmaps = true;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    try {
      if (this.warm) {
        // A disabled or failed early upload must leave the full-size pixels for the first real render.
        tex.onUpdate = () => {
          tex.onUpdate = null;
          void dropPixels(tex).catch(() => undefined);
        };
        this.warm.upload(tex);
      }
    } catch (err) {
      console.warn(`[SlabFactory] early upload skipped: ${key}`, err);
    }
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
   * Reserve room for the incoming cast as well as decoded and in-flight portraits.
   * An HD portrait and its relief take ~8.25 MiB including mips. Never evict
   * a live texture: after upload only a small CPU copy of the art remains.
   */
  trim(keep: Iterable<string>, max = DEVICE.handheld ? 20 : 26): number {
    const keepSet = new Set(keep);
    let excess = this.cache.size - max;
    for (const key of keepSet) if (!this.cache.has(key)) excess++;
    if (excess <= 0) return 0;
    for (const slab of LIVE_SLABS) {
      const key = slab.spec.imagePath;
      if (this.resolved.get(key) === slab.portraitNode.value) keepSet.add(key);
    }
    let evicted = 0;
    for (const [key, tex] of this.resolved) {
      if (excess <= 0) break;
      if (keepSet.has(key) || this.printing.has(key)) continue;
      this.resolved.delete(key);
      this.cache.delete(key);
      disposePortrait(tex);
      const depth = this.depths.get(key);
      this.depths.delete(key);
      if (depth && depth !== flatDepthTexture()) disposePortrait(depth);
      excess--;
      evicted++;
    }
    return evicted;
  }

  /** Create a slab immediately; the portrait streams in if not yet cached. */
  create(spec: SlabSpec): Slab {
    const cached = this.resolved.get(spec.imagePath);
    const slab = new Slab(spec, cached ?? this.blank, this.depthOf(spec.imagePath));
    if (cached) slab.setPortrait(cached, this.depthOf(spec.imagePath), isFullArt(spec));
    else slab.ready = this.loadPortrait(spec).then((t) => slab.setPortrait(t, this.depthOf(spec.imagePath), isFullArt(spec)));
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
    this.streamId++;
    for (const p of this.prepared.values()) void p.then((s) => s.dispose());
    this.prepared.clear();
  }

  /** Stream portraits one at a time, idle-paced, so background loading never competes with a reveal. */
  async stream(specs: Pick<SlabSpec, 'imagePath' | 'name' | 'vfx'>[]): Promise<void> {
    const id = ++this.streamId;
    for (const s of specs) {
      if (id !== this.streamId) break;
      if (this.cache.has(s.imagePath)) continue;
      await this.warm?.afterFrame?.();
      if (id !== this.streamId) break;
      await this.loadPortrait(s);
      await idle();
    }
  }

  /** Cover all rarities. Phones only need one specimen per rarity. */
  private bootSpecimens(specimens: readonly SlabSpec[]): SlabSpec[] {
    const stats = Object.fromEntries(STAT_KEYS.map((k) => [k, 50])) as Record<StatKey, number>;
    const warm = DEVICE.handheld ? [] : [...specimens];
    for (const rarity of ['common', 'rare', 'epic', 'mythic'] as const) {
      if (warm.some((s) => s.rarity === rarity)) continue;
      warm.push(specimens.find((s) => s.rarity === rarity) ?? {
        id: `warmup-${rarity}`,
        name: 'Archive',
        series: 'Warm-up',
        rarity,
        stats,
        vfx: { primaryColor: '#808080', secondaryColor: '#404040' },
        imagePath: '',
      });
    }
    return warm;
  }

  /** Start the print worker and its fonts while the vault shaders compile. Never hold the curtain for it. */
  primePrints(specimens: readonly SlabSpec[]): void {
    if (!this.warm || this.anchors.size || this.bootPrints) return;
    const prints = new Map<SlabSpec, THREE.CanvasTexture | undefined>();
    this.bootPrints = prints;
    for (const spec of this.bootSpecimens(specimens)) {
      prints.set(spec, undefined);
      void tryPrintSlab({ kind: 'plaque', spec: plaqueSpec(spec), scale: 1 }).then((texture) => {
        if (!texture) return;
        if (this.bootPrints === prints) prints.set(spec, texture);
        else texture.dispose();
      }).catch(() => undefined);
    }
  }

  /**
   * Stage the archive specimens to avoid building their node graphs during the first camera move.
   * Portraits still load on demand, so a player who never opens the archive pays no image bandwidth.
   */
  async warmup(specimens: readonly SlabSpec[] = []): Promise<THREE.Group | null> {
    if (!this.warm || this.anchors.size) return null;
    try {
      for (const rarity of RARITY_ORDER) this.warm.upload(backplateTexture(rarity));
    } catch {
      /* optional early upload */
    }
    const stage = new THREE.Group();
    stage.name = 'slab-warmup';
    // Warm the same filtered sampler as a real relief. The flat DataTexture uses nearest sampling,
    // which would otherwise leave the portrait's filtered pipeline cold until the title.
    const relief = this.blank.clone();
    relief.colorSpace = THREE.NoColorSpace;
    relief.anisotropy = Math.min(4, this.maxAnisotropy);
    const prints = this.bootPrints;
    this.bootPrints = undefined;
    for (const spec of prints?.keys() ?? this.bootSpecimens(specimens)) {
      const slab = new Slab(spec, this.blank, relief, prints?.get(spec));
      // Synthetic specimens can never be claimed by the gallery. Release them when the stage clears.
      if (spec.imagePath) this.anchors.set(spec, slab);
      else slab.group.addEventListener('removed', () => slab.dispose());
      stage.add(slab.group);
    }
    await this.warm.compile(stage);
    return stage;
  }

  /** Gallery props can go straight to ShaderGate as soon as the print is ready. */
  async createPrinted(spec: SlabSpec): Promise<Slab> {
    // Reserve synchronously: the same character can be selected while the archive is still opening.
    const staged = this.anchors.get(spec);
    if (staged) this.anchors.delete(spec);
    const key = spec.imagePath;
    this.printing.set(key, (this.printing.get(key) ?? 0) + 1);
    try {
      const [tex, plaque] = await Promise.all([
        this.loadPortrait(spec),
        staged ? undefined : printSlab({ kind: 'plaque', spec: plaqueSpec(spec), scale: 1 }),
      ]);
      const slab = staged ?? new Slab(spec, tex, this.depthOf(key), plaque);
      slab.setPortrait(tex, this.depthOf(key), isFullArt(spec));
      if (this.warm?.reflections) reflectionPrint(slab);
      return slab;
    } finally {
      const remaining = this.printing.get(key)! - 1;
      if (remaining) this.printing.set(key, remaining);
      else this.printing.delete(key);
    }
  }

  private async build(spec: SlabSpec): Promise<Slab> {
    const slab = await this.createPrinted(spec);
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
/**
 * The size a portrait was drawn at. Once on the GPU the page keeps only a quarter-size copy of its pixels
 * (`dropPixels`): the real size is the one recorded at load time.
 */
export function portraitPixels(tex: THREE.Texture): [number, number] {
  const kept = tex.userData.pixels as [number, number] | undefined;
  if (kept) return kept;
  const img = tex.image as { width?: number; height?: number } | undefined;
  return [Math.max(1, img?.width ?? 1), Math.max(1, img?.height ?? 1)];
}

/** Resolves on the next idle period (bounded) so background work yields to animation frames. */
function idle(timeout = 200): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve(), { timeout });
    else setTimeout(resolve, 32);
  });
}

function plaqueSpec(spec: SlabSpec): PlaqueSpec {
  const { id, name, series, rarity, medium, short } = spec;
  return { id, name, series, rarity, medium, short, archetype: spec.vfx.archetype, serial: spec.serial ?? serialFromId(id) };
}

function serialFromId(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) % 9973;
  return h;
}
