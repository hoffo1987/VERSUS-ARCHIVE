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
  cameraPosition,
  modelWorldMatrixInverse,
} from 'three/tsl';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { RARITY, type Rarity } from '../config/rarity';
import { STAT_KEYS, type StatKey } from '../config/categories';
import { SLAB } from './layout';
import { proceduralBump, pixelFootprint, detailFade, aaLine, getSurfaceDetail } from './materials';
import { plaqueTexture, footerTexture, backplateTexture, monogramPortrait } from './textures';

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

/** Strip a geometry down to non-indexed { position, normal, uv } so mergeGeometries always succeeds. */
function toStandardNonIndexed(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const nonIdx = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(nonIdx.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'uv') nonIdx.deleteAttribute(name);
  }
  return nonIdx;
}

/* ── shared geometry (built once for the whole session) ─────────────────── */
let GEO: {
  frame: THREE.BufferGeometry;
  casing: THREE.BufferGeometry;
  fasteners: THREE.BufferGeometry;
  rimLine: THREE.BufferGeometry;
  backing: THREE.BufferGeometry;
  backplate: THREE.BufferGeometry;
  window: THREE.BufferGeometry;
  plaque: THREE.BufferGeometry;
  footer: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
} | null = null;

function geometries() {
  if (GEO) return GEO;

  const casingParts: THREE.BufferGeometry[] = [];

  // 1. Front beveled outer rim
  const rimShape = rrShape(W - 0.012, H - 0.012, 0.045);
  rimShape.holes.push(rrPath(W - 0.098, H - 0.098, 0.022));
  const frontRim = new THREE.ExtrudeGeometry(rimShape, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.004,
    bevelSegments: 2,
    curveSegments: 8,
  });
  frontRim.translate(0, 0, FACE_Z - 0.003);
  casingParts.push(toStandardNonIndexed(frontRim));
  frontRim.dispose();

  // 2. Rear beveled vault rim framing the engraved backplate
  const backRimShape = rrShape(W - 0.016, H - 0.016, 0.044);
  backRimShape.holes.push(rrPath(W - 0.11, H - 0.11, 0.024));
  const backRim = new THREE.ExtrudeGeometry(backRimShape, {
    depth: 0.01,
    bevelEnabled: true,
    bevelThickness: 0.003,
    bevelSize: 0.003,
    bevelSegments: 2,
    curveSegments: 8,
  });
  backRim.translate(0, 0, -FACE_Z - 0.007);
  casingParts.push(toStandardNonIndexed(backRim));
  backRim.dispose();

  // 3. 3D Inner Divider Bezel: symmetrical beveled cross-bars & side stiles separating Plaque, Portrait Vault and Footer
  const bezelZ = FACE_Z + 0.0046;
  const bezelD = 0.0068;
  const innerSpanW = W - 0.096; // 0.904
  const plaqueTop = PLAQUE.y + PLAQUE.h / 2; // 0.721
  const plaqueBot = PLAQUE.y - PLAQUE.h / 2; // 0.463
  const winTop = WINDOW.y + WINDOW.h / 2; // 0.430
  const winBot = WINDOW.y - WINDOW.h / 2; // -0.600
  const footTop = FOOTER.y + FOOTER.h / 2; // -0.620
  const footBot = FOOTER.y - FOOTER.h / 2; // -0.724
  const hBars: [number, number][] = [
    [(0.752 + plaqueTop) / 2, 0.752 - plaqueTop],
    [(plaqueBot + winTop) / 2, plaqueBot - winTop + 0.004],
    [(winBot + footTop) / 2, winBot - footTop + 0.004],
    [(footBot - 0.752) / 2, footBot + 0.752],
  ];
  for (const [cy, bh] of hBars) {
    const bar = new RoundedBoxGeometry(innerSpanW, Math.max(0.014, bh), bezelD, 2, 0.0022);
    bar.translate(0, cy, bezelZ);
    casingParts.push(toStandardNonIndexed(bar));
    bar.dispose();
  }
  const stileW = (innerSpanW - (WINDOW.w - 0.004)) / 2;
  const stileX = (WINDOW.w - 0.004 + stileW) / 2;
  for (const sx of [-1, 1]) {
    const stile = new RoundedBoxGeometry(Math.max(0.012, stileW), H - 0.096, bezelD, 2, 0.002);
    stile.translate(sx * stileX, 0, bezelZ);
    casingParts.push(toStandardNonIndexed(stile));
    stile.dispose();
  }

  // 4. Machined flank rails & precision grip flutes on left/right sides + top serial crown bar.
  // They sit on the frame's rounded shoulders (the RoundedBox sides are flat only for |z| < D/2 - 0.045),
  // so each piece reaches down to x/y = ±(edge - 0.006): seated in the curve, no floating gap at grazing angles.
  const seat = (outer: number): [number, number] => [outer - (W / 2 - 0.006), (outer + (W / 2 - 0.006)) / 2];
  const [railW, railX] = seat(W / 2 + 0.0042);
  const [notchW, notchX] = seat(W / 2 + 0.0049);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const rail = new THREE.BoxGeometry(railW, H * 0.72, 0.012);
      rail.translate(sx * railX, 0, sz * 0.024);
      casingParts.push(toStandardNonIndexed(rail));
      rail.dispose();
    }
    // 5 tactile grip notches near the middle of each flank
    for (let k = -2; k <= 2; k++) {
      const notch = new THREE.BoxGeometry(notchW, 0.014, D * 0.56);
      notch.translate(sx * notchX, k * 0.045 - 0.08, 0);
      casingParts.push(toStandardNonIndexed(notch));
      notch.dispose();
    }
  }
  const crownTop = H / 2 + 0.0045;
  const crownBot = H / 2 - 0.006;
  const crown = new THREE.BoxGeometry(0.36, crownTop - crownBot, D * 0.54);
  crown.translate(0, (crownTop + crownBot) / 2, 0);
  casingParts.push(toStandardNonIndexed(crown));
  crown.dispose();

  // Re-index the merged casing: the parts were flattened only so mergeGeometries accepts them all,
  // shared vertices cut its vertex work (colour + shadow passes) by roughly 3x
  const merged = mergeGeometries(casingParts, false)!;
  for (const p of casingParts) p.dispose();
  const casing = mergeVertices(merged, 1e-5);
  merged.dispose();

  // 5. 8 machined fastener pins (4 front + 4 back), a separate mesh in contrasting brass: chamfered
  // heads ~1.5 mm proud of the rim caps, inside the corner curve of the rare+ rim light line.
  // uv carries the pin-local cap coordinates (-1..1) for the hex socket.
  const pinParts: THREE.BufferGeometry[] = [];
  const pinR = 0.009;
  const pinProfile = [
    new THREE.Vector2(pinR, -0.003),
    new THREE.Vector2(pinR, 0.0004),
    new THREE.Vector2(pinR - 0.0016, 0.0015),
    new THREE.Vector2(0, 0.0015),
  ];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const [face, capZ] of [
        [1, FACE_Z + 0.015],
        [-1, -FACE_Z - 0.01],
      ] as const) {
        const pin = new THREE.LatheGeometry(pinProfile, 16);
        const pos = pin.getAttribute('position');
        const uvs = pin.getAttribute('uv');
        for (let k = 0; k < pos.count; k++) uvs.setXY(k, pos.getX(k) / pinR, pos.getZ(k) / pinR);
        pin.rotateX((face * Math.PI) / 2);
        pin.translate(sx * (W / 2 - 0.042), sy * (H / 2 - 0.042), capZ);
        pinParts.push(pin);
      }
    }
  }
  const fasteners = mergeGeometries(pinParts, false)!;
  for (const p of pinParts) p.dispose();

  const lineShape = rrShape(W - 0.034, H - 0.034, 0.036);
  lineShape.holes.push(rrPath(W - 0.05, H - 0.05, 0.03));

  // 3D beveled crystal cover pane (extruded acrylic crystal with 45° chamfered optical edges)
  const glassShape = rrShape(W - 0.1, H - 0.1, 0.02);
  const glass = new THREE.ExtrudeGeometry(glassShape, {
    depth: 0.004,
    bevelEnabled: true,
    bevelThickness: 0.0024,
    bevelSize: 0.0024,
    bevelSegments: 2,
    curveSegments: 6,
  });

  const backplate = new THREE.PlaneGeometry(W - 0.11, H - 0.11);
  backplate.rotateY(Math.PI);

  GEO = {
    frame: new RoundedBoxGeometry(W, H, D, 5, 0.045),
    casing,
    fasteners,
    rimLine: new THREE.ShapeGeometry(lineShape, 8),
    backing: new THREE.PlaneGeometry(W - 0.1, H - 0.1),
    backplate,
    window: new THREE.PlaneGeometry(WINDOW.w, WINDOW.h),
    plaque: new THREE.PlaneGeometry(PLAQUE.w, PLAQUE.h),
    footer: new THREE.PlaneGeometry(FOOTER.w, FOOTER.h),
    glass,
  };
  return GEO;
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
      m.colorNode = color('#BEC1C7').mul(n.mul(0.026).add(fine.mul(0.014)).add(1.0));
      m.roughnessNode = float(0.44).add(n.mul(0.04)).add(float(1).sub(nFade).mul(0.04)).clamp(0.3, 0.58);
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
      m.colorNode = color('#78542E').mul(float(1.04).add(streak.mul(0.065)).add(fine.mul(0.025)).sub(patina));
      m.roughnessNode = float(0.25).add(streak.mul(0.065)).add(patina).add(float(1).sub(streakFade).mul(0.05)).clamp(0.14, 0.5);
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
      m.roughnessNode = float(0.16).add(n.mul(0.05)).add(float(1).sub(nFade).mul(0.04)).clamp(0.09, 0.32);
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
      const q = p.mul(4.2);
      const v1 = abs(mx_noise_float(q));
      const v2 = abs(mx_noise_float(q.mul(2.4).add(11.7)));
      const v3 = abs(mx_noise_float(q.mul(5.2).sub(4.3)));
      // Seams are pre-filtered lines: crisp up close, and once thinner than a pixel they widen and dim
      // together, so the capillary web fades into a faint continuous crackle instead of dotted glitter.
      const mainVein = aaLine(v1, 0.052);
      const subVein = aaLine(v2, 0.03).mul(0.78);
      const hairVein = aaLine(v3, 0.018).mul(0.42);
      const vein = max(mainVein, max(subVein, hairVein));
      // Obsidian fissure groove around each raised hammered-gold Kintsugi repair seam
      const v1Step = length(vec2(v1.dFdx(), v1.dFdy()));
      const fissure = smoothstep(0.09, 0.048, v1)
        .mul(float(1.0).sub(mainVein))
        .mul(float(0.042).div(v1Step.add(0.042)));
      const stoneGrain = mx_noise_float(p.mul(65.0)).mul(detailFade(fp, 65.0).mul(0.12));
      const bumpH = mainVein.mul(0.0022).add(subVein.mul(0.0012)).sub(fissure.mul(0.0016)).add(stoneGrain.mul(0.0005));

      m.colorNode = mix(color('#050508'), color('#E8BC52'), vein);
      m.metalnessNode = mix(float(0.22), float(1.0), vein);
      m.roughnessNode = mix(float(0.055), float(0.2), vein);
      m.normalNode = proceduralBump(bumpH, 1.0);

      const pulse = sin(time.mul(2.0).sub(p.y.mul(3.2))).mul(0.5).add(0.5);
      // Molten gold creeping through the seams: slow hot fronts on top of the pulse
      const flow = smoothstep(0.48, 0.95, mx_noise_float(q.mul(0.55).add(vec3(0, time.mul(0.3).negate(), 0))).mul(0.5).add(0.5));
      const rimGold = color('#E6B84C').mul(fresnelNode(3.5).mul(edgeFade())).mul(0.08);
      m.emissiveNode = mix(color('#E6B84C'), color('#FFEFBE'), flow)
        .mul(vein)
        .mul(pulse.mul(1.85).add(0.72).add(flow.mul(1.75)))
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
    const backing = new THREE.Mesh(g.backing, backingMat);
    backing.position.z = FACE_Z + 0.0008;
    this.body.add(backing);

    const bpTex = backplateTexture();
    const bpAccent = uniform(new THREE.Color(RARITY[rarity].accent));
    const bpGlow = uniform(rarity === 'mythic' ? 0.42 : rarity === 'epic' ? 0.24 : 0.14);
    const backMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.48, metalness: 0.55 });
    const bpt = texture(bpTex);
    backMat.colorNode = bpt.rgb.mul(dimFactor);
    // pulse peaks (boost 3+) stay off the reverse: a slab spun in a cinematic must not bloom from its back
    backMat.emissiveNode = bpt.rgb.mul(bpAccent).mul(bpGlow).mul(min(this.boost, 1.5)).mul(dimFactor);
    const backMesh = new THREE.Mesh(g.backplate, backMat);
    backMesh.position.z = -FACE_Z - 0.0012;
    this.body.add(backMesh);

    // 4. Portrait Vault Window: 3-plane depth parallax + view-reactive collector foil (1 shared program for all 146 characters!)
    const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const eyeDir = eye.div(length(eye));
    const lean = eyeDir.xy.div(max(eyeDir.z, float(0.35)));
    const parallax = lean.mul(-0.017).clamp(-0.029, 0.029);
    const pUv = uv().sub(0.5).div(1.06).add(0.5).add(parallax).mul(this.portraitRepeat).add(this.portraitOffset);
    const portraitTex = texture(portrait, pUv);
    this.portraitNode = portraitTex;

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

    const pic = mix(backdrop, portraitTex.rgb, portraitTex.a).add(foilAdd);
    const portraitMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.52, metalness: 0 });
    portraitMat.colorNode = pic.mul(inset).mul(0.3).mul(dimFactor);
    portraitMat.emissiveNode = pic.mul(0.6).mul(inset).mul(this.portraitGlow).mul(dimFactor);
    portraitMat.outputNode = printShoulder();
    const win = new THREE.Mesh(g.window, portraitMat);
    win.position.set(0, WINDOW.y, FACE_Z + 0.0018);
    this.body.add(win);

    // 5. Header Plaque
    const pTex = plaqueTexture({
      id: spec.id,
      name: spec.name,
      series: spec.series,
      rarity,
      serial: spec.serial ?? serialFromId(spec.id),
      medium: spec.medium,
    });
    const plaqueMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.68, metalness: 0 });
    const pt = texture(pTex);
    plaqueMat.colorNode = pt.rgb.mul(dimFactor);
    plaqueMat.emissiveNode = pt.rgb.mul(rarity === 'mythic' ? 0.5 : 0.16).mul(dimFactor);
    plaqueMat.outputNode = printShoulder();
    const plaque = new THREE.Mesh(g.plaque, plaqueMat);
    plaque.position.set(0, PLAQUE.y, FACE_Z + 0.0018);
    this.body.add(plaque);

    // 6. Footer Stat Strip
    const fTex = footerTexture({ stats: spec.stats, keys: STAT_KEYS, accent: RARITY[rarity].accent });
    const footerMat = new THREE.MeshStandardNodeMaterial({ roughness: 0.58, metalness: 0 });
    const ft = texture(fTex);
    footerMat.colorNode = ft.rgb.mul(dimFactor);
    footerMat.emissiveNode = ft.rgb.mul(0.3).mul(dimFactor);
    footerMat.outputNode = printShoulder();
    const footer = new THREE.Mesh(g.footer, footerMat);
    footer.position.set(0, FOOTER.y, FACE_Z + 0.0018);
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
    const diag = gu.x.add(gu.y.mul(0.55)).sub(this.sweepPos);
    const band = smoothstep(0.09, 0.0, abs(diag)).mul(0.75).add(smoothstep(0.018, 0.0, abs(diag)).mul(0.65));
    const band2 = smoothstep(0.025, 0.0, abs(diag.add(0.11))).mul(0.38);
    const scratches = smoothstep(0.83, 1.0, mx_noise_float(vec3(gu.x.mul(3.0), gu.y.mul(260.0), 0.0)))
      .mul(detailFade(pixelFootprint(positionLocal), 175.0))
      .mul(0.014);
    // Soft window reflection walking across the pane with the view angle
    const gEye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1.0)).xyz.sub(positionLocal);
    const gDir = gEye.div(length(gEye));
    const walk = gDir.x.mul(0.9).add(gDir.y.mul(0.5));
    const reflA = smoothstep(0.2, 0.0, abs(gu.x.add(gu.y.mul(0.55)).sub(walk.add(0.95))));
    const reflB = smoothstep(0.05, 0.0, abs(gu.x.add(gu.y.mul(0.55)).sub(walk.add(0.62))));
    const refl = reflA.mul(0.028).add(reflB.mul(0.02));
    // 45° beveled crystal edge rim refraction: zero on the flat face, bright on the chamfered acrylic edges
    const bevelMask = smoothstep(0.96, 0.35, abs(normalLocal.z));
    const bevelGlint = vec3(1.0, 0.97, 0.92).mul(bevelMask).mul(fresnelNode(1.8).mul(0.22).add(0.055)).mul(edgeFade());

    glassMat.emissiveNode = vec3(1.0, 0.96, 0.88)
      .mul(band.add(band2).mul(this.sweepIntensity))
      .add(vec3(scratches, scratches, scratches))
      .add(vec3(0.92, 0.95, 1.0).mul(refl))
      .add(bevelGlint)
      .add(color('#FFF4E0').mul(fresnelNode(3.0)).mul(0.048));
    const glass = new THREE.Mesh(g.glass, glassMat);
    glass.position.z = FACE_Z + 0.0095;
    glass.renderOrder = 5;
    this.body.add(glass);

    this.disposables.push(frameMat, backingMat, backMat, portraitMat, plaqueMat, footerMat, glassMat, pTex, fTex);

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
