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
  select,
  instanceIndex,
  normalLocal,
  normalView,
  fwidth,
  positionLocal,
  positionViewDirection,
  mx_noise_float,
  mx_hsvtorgb,
  exp,
  output,
  Fn,
  If,
  normalGeometry,
  cameraPosition,
  modelWorldMatrixInverse,
} from 'three/tsl';
import { RARITY, type Rarity } from '../config/rarity';
import { STAT_KEYS, type StatKey } from '../config/categories';
import { proceduralBump, pixelFootprint, detailFade, aaLine, getSurfaceDetail } from './materials';
import { plaqueTexture, footerTexture, backplateTexture, monogramPortrait, type PlaqueSpec } from './textures';
import { FACE_Z, FOOTER, GLASS_Z, H, LAYER_Z, PLAQUE, W, WINDOW, Z_F, sharedGeometry, slabGeometry } from './slabParts';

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

/**
 * Highlight shoulder for the printed face layers (portrait, plaque, stats strip): identity below
 * `knee`, asymptotic to `ceil`. A print can never out-shine its paper white, so the face stays under
 * the bloom threshold (0.92) even under the pedestal key spot and never blooms into a white veil.
 */
function printShoulder(knee = 0.6, ceil = 0.82) {
  const head = ceil - knee;
  const c = output.rgb;
  const over = max(c.sub(knee), 0.0).div(head);
  return vec4(min(c, knee).add(float(1).sub(exp(over.negate())).mul(head)), output.a);
}

/**
 * Highlight shoulder for the additive crystal. A punctual light mirrored by a near-perfect pane is an HDR spike with
 * a wide GGX skirt that the bloom blows up into a white disc over the portrait: the reflected light (everything but
 * `emissive`) is compressed to a soft gleam (identity below `knee`, asymptotic to `ceil`), while the pane's own
 * emissive terms (sweep glint, dust, bevel) pass through untouched and keep their flare.
 */
function glassShoulder(emissive: THREE.Node<'vec3'>, knee = 0.1, ceil = 0.26) {
  const head = ceil - knee;
  const lit = max(output.rgb.sub(emissive), 0.0);
  const over = max(lit.sub(knee), 0.0).div(head);
  return vec4(min(lit, knee).add(float(1).sub(exp(over.negate())).mul(head)).add(emissive), output.a);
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
 * Rarity frame (monolith block + casing). Every relief / grain term is band-limited by the pixel footprint
 * (object space, so it follows the slab's scale-pops): millimetre brushing reads as relief in close-ups and
 * settles into a slightly broader highlight at table distance instead of sparkling. (three's lighting already
 * widens roughness by the geometry-normal derivative, which covers the casing's millimetre bevels.)
 */
function frameMaterial(rarity: Rarity, boost: BoostU): THREE.MeshStandardNodeMaterial {
  const p = positionLocal;
  const fp = pixelFootprint(p);
  switch (rarity) {
    case 'common': {
      // Anodized satin brushed aluminium with fine CNC hairline relief. Satin, not mirror: the vault
      // environment is kept dark along the slab's mirror angle, so a glossier, fully metallic finish
      // reads as gunmetal; the wider lobe gathers the overhead louvers and the oxide layer keeps a diffuse share.
      const m = new THREE.MeshPhysicalNodeMaterial({
        metalness: 0.74,
        roughness: 0.44,
        clearcoat: 0.22,
        clearcoatRoughness: 0.32,
      });
      const nFade = detailFade(fp, 175.0);
      const n = mx_noise_float(p.mul(vec3(6.0, 175.0, 6.0))).mul(nFade);
      const fine = mx_noise_float(p.mul(vec3(14.0, 340.0, 14.0))).mul(detailFade(fp, 340.0));
      const ch = chamferMask();
      m.colorNode = color('#BEC1C7').mul(n.mul(0.026).add(fine.mul(0.014)).add(1.0)).mul(ch.mul(0.12).add(1.0));
      m.roughnessNode = float(0.44).add(n.mul(0.04)).add(float(1).sub(nFade).mul(0.04)).mul(ch.mul(-0.55).add(1.0)).clamp(0.16, 0.58);
      m.metalnessNode = mix(float(0.74), float(0.95), ch);
      m.normalNode = proceduralBump(n.mul(0.7).add(fine.mul(0.3)), 0.00032);
      m.emissiveNode = color('#D2D6DC').mul(fresnelNode(3.2).mul(edgeFade())).mul(0.055).mul(boost);
      return m;
    }
    case 'rare': {
      // Dark brushed architectural bronze with directional grain relief & warm amber rim
      const m = new THREE.MeshPhysicalNodeMaterial({
        metalness: 1,
        roughness: 0.27,
        clearcoat: 0.42,
        clearcoatRoughness: 0.2,
      });
      const streakFade = detailFade(fp, 230.0);
      const streak = mx_noise_float(vec3(p.x.mul(2.2), p.y.mul(230.0), p.z.mul(230.0))).mul(streakFade);
      const fine = mx_noise_float(vec3(p.x.mul(5.0), p.y.mul(440.0), p.z.mul(440.0))).mul(detailFade(fp, 440.0));
      const patina = smoothstep(0.42, 0.9, mx_noise_float(p.mul(6.0))).mul(0.14);
      m.colorNode = mix(color('#78542E').mul(float(1.04).add(streak.mul(0.065)).add(fine.mul(0.025)).sub(patina)), color('#A87A48'), chamferMask().mul(0.6));
      // polished bronze arrises: the patina and the brushing are worn off the chamfers
      const ch = chamferMask();
      m.roughnessNode = mix(float(0.25).add(streak.mul(0.065)).add(patina).add(float(1).sub(streakFade).mul(0.05)), float(0.12), ch).clamp(0.1, 0.5);
      m.normalNode = proceduralBump(streak.mul(0.75).add(fine.mul(0.25)).sub(patina.mul(1.2)), 0.00048);
      m.emissiveNode = color('#EEA65B').mul(fresnelNode(2.8).mul(edgeFade())).mul(0.15).mul(boost);
      return m;
    }
    case 'epic': {
      // Burnished titanium-steel with 3D machined grain & animated dichroic thin-film iridescence
      const m = new THREE.MeshPhysicalNodeMaterial({
        metalness: 1,
        roughness: 0.18,
        iridescence: 1,
        iridescenceIOR: 1.78,
        clearcoat: 0.68,
        clearcoatRoughness: 0.08,
      });
      const nFade = detailFade(fp, 110.0);
      const n = mx_noise_float(p.mul(vec3(3.5, 110.0, 3.5))).mul(nFade);
      m.colorNode = color('#5E6470').mul(n.mul(0.055).add(1.0));
      m.roughnessNode = float(0.16).add(n.mul(0.05)).add(float(1).sub(nFade).mul(0.04)).mul(chamferMask().mul(-0.5).add(1.0)).clamp(0.06, 0.32);
      m.normalNode = proceduralBump(n, 0.0007);
      m.iridescenceThicknessNode = mix(
        float(190),
        float(860),
        sin(time.mul(0.9).add(p.y.mul(5.0)).add(p.x.mul(3.0))).mul(0.5).add(0.5),
      );
      const fres = fresnelNode(2.6);
      const hue = fract(time.mul(0.06).add(p.y.mul(0.45)).add(fres.mul(0.5)));
      // Dichroic band drifting over the coated titanium like light walking across an optical prism
      const drift = smoothstep(0.16, 0.0, abs(fract(p.y.mul(0.32).add(p.x.mul(0.21)).sub(time.mul(0.09))).sub(0.5)));
      const sheen = mx_hsvtorgb(vec3(fract(hue.add(0.33)), 0.58, 1.0)).mul(drift).mul(0.18);
      m.emissiveNode = mx_hsvtorgb(vec3(hue, 0.55, 1.0))
        .mul(fres.mul(edgeFade()).mul(0.58).add(0.035))
        .add(sheen)
        .mul(boost);
      return m;
    }
    case 'mythic':
    default: {
      // Mirror-polished volcanic obsidian with 3D relief Kintsugi gold seams & fine capillary fractures
      const m = new THREE.MeshPhysicalNodeMaterial({
        metalness: 0.22,
        roughness: 0.055,
        clearcoat: 1,
        clearcoatRoughness: 0.018,
      });
      const q = p.mul(2.6);
      const v1 = abs(mx_noise_float(q));
      const v2 = abs(mx_noise_float(q.mul(2.3).add(11.7)));
      // Seams are pre-filtered lines: crisp up close, and once thinner than a pixel they widen and dim
      // together, so the web fades into a faint continuous crackle instead of dotted glitter. Few, deliberate
      // veins: the obsidian stays dark so the gilt ornaments read as the jewellery they are.
      const mainVein = aaLine(v1, 0.034);
      const subVein = aaLine(v2, 0.017).mul(0.5);
      const vein = max(mainVein, subVein);
      // Obsidian fissure groove around each raised hammered-gold Kintsugi repair seam
      const v1Step = length(vec2(v1.dFdx(), v1.dFdy()));
      const fissure = smoothstep(0.08, 0.04, v1)
        .mul(float(1.0).sub(mainVein))
        .mul(float(0.042).div(v1Step.add(0.042)));
      const stoneGrain = mx_noise_float(p.mul(65.0)).mul(detailFade(fp, 65.0).mul(0.12));
      const bumpH = mainVein.mul(0.002).add(subVein.mul(0.001)).sub(fissure.mul(0.0014)).add(stoneGrain.mul(0.0005));

      m.colorNode = mix(color('#050508'), color('#E8BC52'), vein);
      m.metalnessNode = mix(float(0.22), float(1.0), vein);
      m.roughnessNode = mix(float(0.055), float(0.2), vein);
      m.normalNode = proceduralBump(bumpH, 1.0);

      const pulse = sin(time.mul(1.6).sub(p.y.mul(3.2))).mul(0.5).add(0.5);
      // Molten gold creeping through the seams: slow hot fronts on top of the pulse
      const flow = smoothstep(0.48, 0.95, mx_noise_float(q.mul(0.55).add(vec3(0, time.mul(0.3).negate(), 0))).mul(0.5).add(0.5));
      const rimGold = color('#E6B84C').mul(fresnelNode(3.5).mul(edgeFade())).mul(0.08);
      m.emissiveNode = mix(color('#E6B84C'), color('#FFEFBE'), flow)
        .mul(vein)
        .mul(pulse.mul(1.0).add(0.5).add(flow.mul(1.0)))
        .add(rimGold)
        .mul(boost);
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
  const m = new THREE.MeshPhysicalNodeMaterial({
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
  m.name = 'slab-fastener';
  FASTENER_MAT = m;
  return m;
}

/* ── rarity ornaments: contrasting metals, rubber ledge, stones ───────────── */
let GASKET_MAT: THREE.MeshStandardNodeMaterial | null = null;
const TRIM_MATS = new Map<Rarity, THREE.MeshPhysicalNodeMaterial>();

/** Black rubber seat of the crystal. Shared by every slab, never disposed. */
function gasketMaterial(): THREE.MeshStandardNodeMaterial {
  if (!GASKET_MAT) {
    GASKET_MAT = new THREE.MeshStandardNodeMaterial({ color: '#08090B', roughness: 0.82, metalness: 0 });
    GASKET_MAT.name = 'slab-gasket';
  }
  return GASKET_MAT;
}

/**
 * Cast ornaments in a metal that contrasts with the frame: polished copper on bronze, mirror steel on titanium,
 * hammered gold on obsidian. One shared material per rarity (no per-slab uniforms), never disposed.
 */
function trimMaterial(rarity: Rarity): THREE.MeshPhysicalNodeMaterial | null {
  if (rarity === 'common') return null;
  const hit = TRIM_MATS.get(rarity);
  if (hit) return hit;
  const p = positionLocal;
  const fp = pixelFootprint(p);
  let m: THREE.MeshPhysicalNodeMaterial;
  if (rarity === 'rare') {
    m = new THREE.MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.2, clearcoat: 0.5, clearcoatRoughness: 0.12 });
    const n = mx_noise_float(p.mul(110)).mul(detailFade(fp, 110));
    m.colorNode = color('#D98F52').mul(n.mul(0.05).add(1.04));
    m.roughnessNode = float(0.2).add(n.mul(0.05)).clamp(0.1, 0.4);
    m.normalNode = proceduralBump(n, 0.0005);
    m.emissiveNode = color('#C9783A').mul(fresnelNode(2.2).mul(0.5).add(0.14));
  } else if (rarity === 'epic') {
    m = new THREE.MeshPhysicalNodeMaterial({
      metalness: 1,
      roughness: 0.085,
      iridescence: 0.9,
      iridescenceIOR: 1.7,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
    });
    m.colorNode = color('#D3DCEA');
    m.emissiveNode = color('#9FB6D4').mul(fresnelNode(2.0).mul(0.45).add(0.1));
    m.iridescenceThicknessNode = mix(float(240), float(720), sin(p.x.mul(9).add(p.y.mul(6)).add(time.mul(0.6))).mul(0.5).add(0.5));
  } else {
    m = new THREE.MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.2, clearcoat: 0.35, clearcoatRoughness: 0.15 });
    // hammered gold: shallow dimples, broken highlights
    const n = mx_noise_float(p.mul(70)).mul(detailFade(fp, 70));
    const fine = mx_noise_float(p.mul(190)).mul(detailFade(fp, 190));
    m.colorNode = color('#EDBF58').mul(n.mul(0.07).add(1.0));
    m.roughnessNode = float(0.19).add(n.mul(0.07)).add(fine.mul(0.03)).clamp(0.09, 0.42);
    m.normalNode = proceduralBump(n.mul(0.75).add(fine.mul(0.25)), 0.0007);
    m.emissiveNode = color('#E6B84C').mul(fresnelNode(2.2).mul(0.35).add(0.17));
  }
  m.name = `slab-trim-${rarity}`;
  TRIM_MATS.set(rarity, m);
  return m;
}

/** Faceted stones: a drifting prism on the epic slab, a molten amber on the mythic one. */
function gemMaterial(rarity: Rarity, boost: BoostU, dimFactor: THREE.Node<'float'>): THREE.MeshStandardNodeMaterial | null {
  if (rarity === 'common' || rarity === 'rare') return null;
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.1, roughness: 0.1 });
  const p = positionLocal;
  const fres = fresnelNode(1.5);
  if (rarity === 'epic') {
    const hue = fract(time.mul(0.09).add(p.x.mul(7.0)).add(p.y.mul(5.0)));
    m.colorNode = mx_hsvtorgb(vec3(hue, 0.45, 0.8));
    m.emissiveNode = mx_hsvtorgb(vec3(fract(hue.add(0.12)), 0.62, 1.0)).mul(fres.mul(1.7).add(0.7)).mul(boost).mul(dimFactor);
  } else {
    const pulse = sin(time.mul(1.7).add(p.y.mul(14.0))).mul(0.5).add(0.5);
    m.colorNode = color('#7A3304');
    m.emissiveNode = mix(color('#FF9E2E'), color('#FFE8A6'), fres).mul(pulse.mul(0.7).add(1.15)).mul(boost).mul(dimFactor);
  }
  m.name = `slab-gem-${rarity}`;
  return m;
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
  /** Crater of a broken crystal (slab-local x, y, radius): the pane's own sheen is cut away inside it (see crackDecals). */
  readonly crackHole = uniform(new THREE.Vector3(0, 0, 0));
  /** 0..1 dims the whole slab (losers, non-active). */
  readonly dim = uniform(0);
  readonly frame: THREE.Mesh;
  readonly portraitNode: THREE.TextureNode;
  readonly portraitRepeat = uniform(new THREE.Vector2(1, 1));
  readonly portraitOffset = uniform(new THREE.Vector2(0, 0));
  /** Pixel size of the current portrait (drives the magnification sharpener). */
  private readonly portraitSize = uniform(new THREE.Vector2(640, 800));
  private readonly plaqueNode: THREE.TextureNode;
  private readonly footerNode: THREE.TextureNode;
  private readonly backNode: THREE.TextureNode;
  private readonly baseTex: { plaque: THREE.Texture; footer: THREE.Texture; back: THREE.Texture };
  /** Close-up textures while the slab is held up to the camera (see `setDetail`). */
  private detailTex: THREE.Texture[] | null = null;
  private detailJob = 0;
  /** Stats are sealed until the showdown: the strip shows redacted cells (shared print) until `setSealed(false)`. */
  private sealedFlag = true;
  private readonly sealedFooter: THREE.Texture;
  private openFooter: THREE.Texture | null = null;
  private disposables: { dispose(): void }[] = [];
  private hovered = false;
  private hoverTween: gsap.core.Tween | null = null;
  ready: Promise<void> = Promise.resolve();

  constructor(spec: SlabSpec, portrait: THREE.Texture) {
    this.spec = spec;
    this.group.name = `slab-${spec.id}`;
    this.group.add(this.body);
    const rarity = spec.rarity;
    const g = slabGeometry(rarity);
    const sg = sharedGeometry();
    const dimFactor = float(1).sub(this.dim.mul(0.75));

    // 1. Main monolith block + merged 3D casing details (front/back bevel rims, 3-bay inner divider bezel, flank flutes, crown)
    const frameMat = frameMaterial(rarity, this.boost);
    this.frame = new THREE.Mesh(g.frame, frameMat);
    this.frame.castShadow = true;
    this.frame.receiveShadow = true;
    this.body.add(this.frame);

    const casing = new THREE.Mesh(g.casing, frameMat);
    casing.castShadow = true;
    casing.receiveShadow = true;
    this.body.add(casing);

    // 8 brass corner fasteners (shared material; 1.5 mm proud, too small to matter in the shadow pass)
    const fasteners = new THREE.Mesh(g.fasteners, fastenerMaterial());
    fasteners.receiveShadow = true;
    this.body.add(fasteners);

    // rubber ledge under the crystal, and the rarity's own ornaments in a contrasting metal
    const gasket = new THREE.Mesh(g.gasket, gasketMaterial());
    gasket.receiveShadow = true;
    this.body.add(gasket);
    const trimMat = trimMaterial(rarity);
    if (g.trim && trimMat) {
      const trim = new THREE.Mesh(g.trim, trimMat);
      trim.castShadow = true;
      trim.receiveShadow = true;
      this.body.add(trim);
    }
    const gemMat = gemMaterial(rarity, this.boost, dimFactor);
    if (g.gems && gemMat) {
      this.body.add(new THREE.Mesh(g.gems, gemMat));
      this.disposables.push(gemMat);
    }

    // 2. Rim light line (rare+)
    if (rarity !== 'common') {
      const lineMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
      const lp = positionLocal;
      let lineCol;
      if (rarity === 'rare') lineCol = color('#EEA65B').mul(1.65);
      else if (rarity === 'epic') {
        const hue = fract(time.mul(0.12).add(lp.y.mul(0.35)).add(lp.x.mul(0.2)));
        lineCol = mx_hsvtorgb(vec3(hue, 0.6, 1.0)).mul(1.85);
      } else {
        const run = sin(time.mul(3.0).sub(lp.y.mul(6.0)).add(lp.x.mul(4.0))).mul(0.5).add(0.5);
        lineCol = color('#FFD580').mul(run.mul(2.3).add(1.25));
      }
      lineMat.colorNode = lineCol.mul(this.boost).mul(dimFactor);
      const line = new THREE.Mesh(g.rimLine, lineMat);
      line.position.z = FACE_Z + 0.0162;
      this.body.add(line);
      this.disposables.push(lineMat);
    }

    // 3. Dark inner chamber backing + Engraved 3D Archive Backplate on the reverse side (-FACE_Z)
    const backingMat = new THREE.MeshStandardNodeMaterial({ color: '#0C0D10', roughness: 0.9, metalness: 0 });
    const backing = new THREE.Mesh(sg.backing, backingMat);
    backing.position.z = Z_F + 0.0008;
    this.body.add(backing);

    const bpTex = backplateTexture();
    const bpAccent = uniform(new THREE.Color(RARITY[rarity].accent));
    const bpGlow = uniform(rarity === 'mythic' ? 0.42 : rarity === 'epic' ? 0.24 : 0.14);
    const backMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.48, metalness: 0.55 });
    const bpt = texture(bpTex);
    this.backNode = bpt;
    backMat.colorNode = bpt.rgb.mul(dimFactor);
    // pulse peaks (boost 3+) stay off the reverse: a slab spun in a cinematic must not bloom from its back
    backMat.emissiveNode = bpt.rgb.mul(bpAccent).mul(bpGlow).mul(min(this.boost, 1.5)).mul(dimFactor);
    const backMesh = new THREE.Mesh(sg.backplate, backMat);
    backMesh.position.z = -FACE_Z - 0.0012;
    this.body.add(backMesh);

    // 4. Portrait Vault Window: 3-plane depth parallax + view-reactive collector foil (1 shared program for all 146 characters!)
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const eyeDir = eye.div(length(eye));
    const lean = eyeDir.xy.div(max(eyeDir.z, float(0.35)));
    const parallax = lean.mul(-0.027).clamp(-0.045, 0.045);
    const pUv = uv().sub(0.5).div(1.08).add(0.5).add(parallax).mul(this.portraitRepeat).add(this.portraitOffset);
    const portraitTex = texture(portrait, pUv);
    this.portraitNode = portraitTex;
    // Magnification sharpener: the 640 px portraits are blown up 3-4× when a slab is held close to the lens.
    // Where one texel spans more than ~2 screen pixels, a clamped 4-tap unsharp mask (in texel space, so the
    // kernel follows the art, not the screen) restores the line art without halos; minified portraits skip it.
    const texelPx = max(fwidth(pUv.x).mul(this.portraitSize.x), fwidth(pUv.y).mul(this.portraitSize.y));
    const magnify = float(1).sub(smoothstep(0.3, 0.6, texelPx));
    const portraitRgb = Fn(() => {
      const out = portraitTex.rgb.toVar();
      If(magnify.greaterThan(0.01), () => {
        const t = vec2(1).div(this.portraitSize);
        const a = portraitTex.sample(pUv.add(vec2(t.x, 0))).rgb;
        const b = portraitTex.sample(pUv.sub(vec2(t.x, 0))).rgb;
        const c = portraitTex.sample(pUv.add(vec2(0, t.y))).rgb;
        const d = portraitTex.sample(pUv.sub(vec2(0, t.y))).rgb;
        const lo = min(min(a, b), min(min(c, d), out));
        const hi = max(max(a, b), max(max(c, d), out));
        const blur = a.add(b).add(c).add(d).mul(0.25);
        out.assign(out.add(out.sub(blur).mul(magnify.mul(0.85))).clamp(lo, hi));
      });
      return out;
    })();

    const u = uv();
    const deepU = u.add(parallax.mul(1.85));
    const midU = u.add(parallax.mul(1.35));
    const edge = min(min(u.x, float(1).sub(u.x)), min(u.y, float(1).sub(u.y)));
    const inset = smoothstep(0.0, 0.075, edge).mul(0.42).add(0.58);

    // Uniforms (never per-character constants) so all characters share one compiled portrait shader
    const top = uniform(new THREE.Color(spec.vfx.primaryColor)).mul(0.52);
    const bottom = uniform(new THREE.Color(spec.vfx.secondaryColor)).mul(0.2);
    const foilTint = uniform(new THREE.Color(RARITY[rarity].accent));
    const foilStrength = uniform(rarity === 'mythic' ? 0.95 : rarity === 'epic' ? 0.78 : rarity === 'rare' ? 0.4 : 0.07);
    const isEpic = uniform(rarity === 'epic' ? 1 : 0);

    // Deep layer: gradient + subtle concentric archive target rings + halftone weave
    const grad = mix(bottom, top, deepU.y.clamp(0, 1).pow(1.35));
    const ringDist = length(deepU.sub(vec2(0.5, 0.56)).mul(vec2(1.0, 1.18)));
    const targetRings = aaLine(abs(fract(ringDist.mul(4.5)).sub(0.5)), 0.012).mul(0.045);
    const cell = fract(deepU.mul(vec2(34.0, 40.0))).sub(0.5);
    const dotR = mix(float(0.06), float(0.36), float(1).sub(deepU.y));
    const dots = smoothstep(dotR, dotR.sub(0.06), length(cell)).mul(0.065);

    // Mid layer: character aura halo + rising energy wisps behind the cutout
    const aura = smoothstep(0.74, 0.0, length(midU.sub(vec2(0.5, 0.64)).mul(vec2(1.0, 1.28)))).mul(0.62);
    // animated wisps: one more noise per portrait pixel on every slab, left out on the 'lite' surface tier
    const wisps =
      getSurfaceDetail() === 'full'
        ? smoothstep(0.35, 0.85, mx_noise_float(vec3(midU.x.mul(7.0), midU.y.mul(4.5).sub(time.mul(0.18)), float(1.7)))).mul(0.14)
        : float(0);
    const backdrop = grad.add(top.mul(aura.add(wisps))).add(vec3(dots.add(targetRings)));

    // View-reactive Collector Foil / Holographic Sheen (vivid on backdrop matting, subtle 16% whisper over portrait)
    const tiltPhase = lean.x.mul(2.4).add(lean.y.mul(1.5)).add(time.mul(0.07));
    const foilBandA = smoothstep(0.24, 0.0, abs(fract(u.x.mul(1.15).add(u.y.mul(0.72)).sub(tiltPhase)).sub(0.5)));
    const foilBandB = smoothstep(0.12, 0.0, abs(fract(u.x.mul(-0.85).add(u.y.mul(1.1)).add(tiltPhase.mul(0.7))).sub(0.5))).mul(0.6);
    const grating = sin(u.x.mul(96.0).add(u.y.mul(64.0)).add(lean.x.mul(22.0))).mul(0.5).add(0.5);
    // Epic dichroic foil walks the rarity's own triad (teal → lilac → warm gold), not a full-spectrum rainbow
    const foilT = fract(u.x.mul(0.55).add(u.y.mul(0.38)).add(lean.x.mul(0.85)).add(time.mul(0.04)));
    const triA = color(RARITY.epic.accent);
    const triad = mix(
      mix(mix(triA, color(RARITY.epic.accent2), smoothstep(0.0, 0.333, foilT)), color('#E8C87A'), smoothstep(0.333, 0.667, foilT)),
      triA,
      smoothstep(0.667, 1.0, foilT),
    );
    const epicFoil = triad.mul(1.25).mul(grating.mul(0.45).add(0.55));
    const metalFoil = mix(foilTint, vec3(1.0, 0.95, 0.84), foilBandA.mul(0.55)).mul(grating.mul(0.25).add(0.75));
    const foilCol = select(isEpic.greaterThan(0.5), epicFoil, metalFoil);
    const foilMask = mix(float(1.0), float(0.16), portraitTex.a);
    const foilAdd = foilCol.mul(foilBandA.add(foilBandB)).mul(foilStrength).mul(foilMask).mul(0.26);

    const pic = mix(backdrop, portraitRgb, portraitTex.a).add(foilAdd);
    const portraitMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.52, metalness: 0 });
    portraitMat.colorNode = pic.mul(inset).mul(0.3).mul(dimFactor);
    portraitMat.emissiveNode = pic.mul(0.6).mul(inset).mul(this.portraitGlow).mul(dimFactor);
    portraitMat.outputNode = printShoulder();
    const win = new THREE.Mesh(sg.window, portraitMat);
    win.position.set(0, WINDOW.y, LAYER_Z);
    this.body.add(win);

    // 5. Header Plaque
    const pTex = plaqueTexture(this.plaqueSpec());
    const plaqueMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.68, metalness: 0 });
    const pt = texture(pTex);
    this.plaqueNode = pt;
    plaqueMat.colorNode = pt.rgb.mul(dimFactor);
    plaqueMat.emissiveNode = pt.rgb.mul(rarity === 'mythic' ? 0.5 : 0.16).mul(dimFactor);
    plaqueMat.outputNode = printShoulder();
    const plaque = new THREE.Mesh(sg.plaque, plaqueMat);
    plaque.position.set(0, PLAQUE.y, LAYER_Z);
    this.body.add(plaque);

    // 6. Footer Stat Strip
    const fTex = footerTexture({ stats: null, keys: STAT_KEYS, accent: RARITY[rarity].accent });
    this.sealedFooter = fTex;
    const footerMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.58, metalness: 0 });
    const ft = texture(fTex);
    this.footerNode = ft;
    this.baseTex = { plaque: pTex, footer: fTex, back: bpTex };
    footerMat.colorNode = ft.rgb.mul(dimFactor);
    footerMat.emissiveNode = ft.rgb.mul(0.3).mul(dimFactor);
    footerMat.outputNode = printShoulder();
    const footer = new THREE.Mesh(sg.footer, footerMat);
    footer.position.set(0, FOOTER.y, LAYER_Z);
    this.body.add(footer);

    // 7. 3D Beveled Crystal Pane (additive: physical clearcoat reflections + chamfered bevel edge glints + sweep)
    const glassMat = new THREE.MeshPhysicalNodeMaterial({
      color: 0x000000,
      metalness: 0,
      roughness: 0.035,
      clearcoat: 1,
      clearcoatRoughness: 0.018,
      ior: 1.52,
      specularIntensity: 1,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    // Normalized 0..1 crystal face coordinates from positionLocal (independent of ExtrudeGeometry UVs)
    const gu = positionLocal.xy.div(vec2(W - 0.1, H - 0.1)).add(0.5);
    const gfp = pixelFootprint(positionLocal);
    const diag = gu.x.add(gu.y.mul(0.55)).sub(this.sweepPos);
    const band = smoothstep(0.09, 0.0, abs(diag)).mul(0.75).add(smoothstep(0.018, 0.0, abs(diag)).mul(0.65));
    const band2 = smoothstep(0.025, 0.0, abs(diag.add(0.11))).mul(0.38);
    const scratches = smoothstep(0.83, 1.0, mx_noise_float(vec3(gu.x.mul(3.0), gu.y.mul(260.0), 0.0)))
      .mul(detailFade(gfp, 175.0))
      .mul(0.012);
    // Handling marks: soft thumb smudges that only show where the pane catches light (they modulate the
    // reflection terms instead of fogging the print), plus sparse dust motes that resolve in close-ups only.
    const smudge = smoothstep(0.5, 0.95, mx_noise_float(vec3(gu.x.mul(4.2), gu.y.mul(2.9), 3.3)).mul(0.5).add(0.5)).mul(
      smoothstep(0.25, 0.85, mx_noise_float(vec3(gu.x.mul(26.0), gu.y.mul(19.0), 1.1)).mul(0.5).add(0.5)),
    );
    const dCell = gu.mul(vec2(150.0, 240.0));
    const dId = dCell.floor();
    const dF = fract(dCell).sub(0.5);
    const dR = hash(dId.x.add(dId.y.mul(157.0)).add(11.0)).mul(0.12).add(0.05);
    const dust = smoothstep(dR, dR.mul(0.35), length(dF))
      .mul(step(0.955, hash(dId.x.mul(1.37).add(dId.y.mul(91.0)))))
      .mul(detailFade(gfp, 900.0))
      .mul(0.03);
    // Soft studio reflections walking across the pane with the view angle (two softbox edges)
    const gEye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const gDir = gEye.div(length(gEye));
    const walk = gDir.x.mul(0.9).add(gDir.y.mul(0.5));
    const reflA = smoothstep(0.2, 0.0, abs(gu.x.add(gu.y.mul(0.55)).sub(walk.add(0.95))));
    const reflB = smoothstep(0.05, 0.0, abs(gu.x.add(gu.y.mul(0.55)).sub(walk.add(0.62))));
    const lit = smudge.mul(2.2).add(1.0);
    const refl = reflA.mul(0.026).add(reflB.mul(0.018)).mul(lit);
    // Chamfered crystal edge: the thickness of the pane shows as a faint green-white glint (soda-lime edge colour)
    const bevelMask = smoothstep(0.96, 0.35, abs(normalLocal.z));
    const bevelGlint = mix(vec3(1.0, 0.97, 0.92), vec3(0.82, 0.95, 0.86), bevelMask.mul(0.6))
      .mul(bevelMask)
      .mul(fresnelNode(1.8).mul(0.22).add(0.055))
      .mul(edgeFade());
    // Museum-glass anti-reflective coating: the residual grazing reflection turns faintly green-amber, never white
    const fres = fresnelNode(3.0);
    const arTint = mix(color('#E9F2DA'), color('#F4DEC4'), fres);

    const holeR = this.crackHole.z;
    const inHole = smoothstep(holeR.add(0.0001), holeR.mul(0.8), length(positionLocal.xy.sub(this.crackHole.xy))).mul(step(0.002, holeR));
    const glassGlow = vec3(1.0, 0.96, 0.88)
      .mul(band.add(band2).mul(this.sweepIntensity).mul(smudge.mul(0.6).add(1.0)))
      .add(vec3(scratches, scratches, scratches))
      .add(vec3(dust, dust, dust))
      .add(vec3(0.92, 0.95, 1.0).mul(refl))
      .add(bevelGlint)
      .add(arTint.mul(fres).mul(lit).mul(0.042))
      .mul(float(1).sub(inHole));
    glassMat.emissiveNode = glassGlow;
    glassMat.outputNode = glassShoulder(glassGlow);
    const glass = new THREE.Mesh(g.glass, glassMat);
    glass.position.z = GLASS_Z;
    glass.renderOrder = 5;
    this.body.add(glass);

    this.disposables.push(frameMat, backingMat, backMat, portraitMat, plaqueMat, footerMat, glassMat, pTex);

    if (rarity === 'mythic') this.addMotes();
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

    mat.colorNode = mix(color('#FFD27A'), color('#FFF1C2'), isLeaf).mul(2.3).mul(twinkle).mul(this.boost);
    mat.opacityNode = shapeMask.mul(fade).mul(float(1).sub(this.dim));
    mat.scaleNode = r1.mul(0.024).add(0.014);
    const motes = new THREE.Sprite(mat);
    motes.count = 40;
    motes.frustumCulled = false;
    motes.renderOrder = 6;
    this.body.add(motes);
    this.disposables.push(mat);
  }

  private plaqueSpec(): PlaqueSpec {
    const spec = this.spec;
    return {
      id: spec.id,
      name: spec.name,
      series: spec.series,
      rarity: spec.rarity,
      serial: spec.serial ?? serialFromId(spec.id),
      medium: spec.medium,
    };
  }

  get sealed(): boolean {
    return this.sealedFlag;
  }

  /** `false` breaks the seal: the stat strip (and the certificate's OVERALL) print the real values. */
  setSealed(on: boolean): void {
    if (on === this.sealedFlag) return;
    this.sealedFlag = on;
    if (!on && !this.openFooter) {
      this.openFooter = footerTexture({ stats: this.spec.stats, keys: STAT_KEYS, accent: RARITY[this.spec.rarity].accent });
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
    const steps: (() => void)[] = [
      () => {
        const t = plaqueTexture(this.plaqueSpec(), 3);
        list.push(t);
        this.plaqueNode.value = t;
      },
      () => {
        const t = footerTexture({ stats: sealed ? null : spec.stats, keys: STAT_KEYS, accent: RARITY[spec.rarity].accent }, 3);
        list.push(t);
        this.footerNode.value = t;
      },
      () => {
        const t = backplateTexture(2, { ...this.plaqueSpec(), overall });
        list.push(t);
        this.backNode.value = t;
      },
    ];
    const next = (): void => {
      if (job !== this.detailJob) return;
      const step = steps.shift();
      if (!step) return;
      step();
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  }

  /** Sets the cover-fit window for a portrait of the given aspect (w/h). */
  fitPortrait(tex: THREE.Texture): void {
    const img = tex.image as { width?: number; height?: number } | undefined;
    const iw = img?.width ?? 1;
    const ih = img?.height ?? 1;
    this.portraitSize.value.set(Math.max(1, iw), Math.max(1, ih));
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
   * Boot warm-up: compile one slab per rarity (frame, casing, fasteners, rim line, backing, backplate, portrait,
   * plaque, footer, beveled crystal, mythic motes) so no rarity compiles shaders on its first reveal. These slabs
   * are never disposed: their live materials keep the shared programs referenced for the whole session. Returns
   * the staging group so the caller can also draw it once behind the boot curtain (shadow-pass variants), or
   * null if already done.
   */
  async warmup(): Promise<THREE.Group | null> {
    if (!this.warm || this.anchors.length) return null;
    try {
      this.warm.upload(backplateTexture());
    } catch {
      /* optional early upload */
    }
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
