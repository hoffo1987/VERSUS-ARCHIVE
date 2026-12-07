import * as THREE from 'three/webgpu';
import {
  color,
  float,
  vec2,
  vec3,
  mix,
  smoothstep,
  step,
  abs,
  fract,
  sin,
  max,
  min,
  length,
  uniform,
  uv,
  positionWorld,
  positionView,
  normalWorld,
  normalView,
  positionViewDirection,
  faceDirection,
  dot,
  luminance,
  Fn,
  If,
  time,
} from 'three/tsl';
import { n1, n2, fbm, cells, planarUV, shift } from './noise';

/**
 * TSL material library for the "Archivio Cinetico" vault.
 * All surfaces are procedural (zero external texture maps): honed volcanic basalt,
 * porous Roman travertine, directional brushed brass, Tadao-Ando form-tie concrete,
 * CNC-milled steel, and joint-inlaid vault stone — all with real screen-space
 * Mikkelsen surface-gradient normal relief, band-limited to what the pixel grid can resolve.
 */

export const PALETTE = {
  basalt: '#16171A',
  travertine: '#CFC7B8',
  brass: '#A68B5B',
  paper: '#F2EDE4',
  graphite: '#0E0F12',
  vermilion: '#E83828',
  cobalt: '#1D5BFF',
  kintsugi: '#E6B84C',
} as const;

type FloatNode = THREE.Node<'float'>;
type Vec3Node = THREE.Node<'vec3'>;

/* ── surface detail tier ─────────────────────────────────────────────────── */
/**
 * Shader detail of the procedural surfaces. 'lite' drops the layers that cost the most per fragment
 * for the least on screen (worley micro-pits / micro-pores, the animated portrait wisps) and the
 * clearcoat lobe of the largest surfaces (travertine, floor). Pick it once at boot, before
 * SceneManager / SlabFactory build their materials: the boot (main.ts, dev/fxLab.ts) picks 'lite' when the
 * tier is pinned `?q=low`, or on the WebGL2 backend unless pinned `?q=high`.
 * Every builder also takes an explicit `detail` argument that overrides this default.
 */
export type SurfaceDetail = 'full' | 'lite';
let surfaceDetail: SurfaceDetail = 'full';

export function setSurfaceDetail(detail: SurfaceDetail): void {
  surfaceDetail = detail;
}

export function getSurfaceDetail(): SurfaceDetail {
  return surfaceDetail;
}

/* ── band-limiting helpers ───────────────────────────────────────────────── */
/** Size of one screen pixel at the fragment, in the units of `p` (world or object space). */
export function pixelFootprint(p: Vec3Node = positionWorld): FloatNode {
  return max(length(p.dFdx()), length(p.dFdy()));
}

/**
 * Band limit for procedural detail of `freq` cycles per unit: 1 while a cycle spans 5+ pixels,
 * 0 by the pixel Nyquist limit (2 px per cycle), where the detail could only sparkle and crawl.
 */
export function detailFade(footprint: FloatNode, freq: number): FloatNode {
  return float(1).sub(smoothstep(0.2, 0.5, footprint.mul(freq)));
}

/**
 * Pre-filtered soft line on a distance-like field `d` (0 on the line, profile `smoothstep(width, 0, d)`):
 * widened to about a pixel when it gets thinner and dimmed by the same ratio, so sub-pixel lines fade
 * evenly instead of breaking into dotted glitter. Identical to the plain profile up close.
 */
export function aaLine(d: FloatNode, width: number): FloatNode {
  const w = length(vec2(d.dFdx(), d.dFdy())).mul(0.75).add(width);
  return smoothstep(w, 0.0, d).mul(float(width).div(w));
}

/**
 * Evaluates `build()` only where `weight` > 0 (a dynamic branch, coherent across the screen because
 * the weight follows the pixel footprint): sub-pixel layers cost nothing at gameplay distance.
 * The result is not faded; multiply it by `weight` where it is used.
 */
export function whenVisible(weight: FloatNode, build: () => FloatNode): FloatNode {
  return Fn(() => {
    const out = float(0).toVar();
    If(weight.greaterThan(0.001), () => {
      out.assign(build());
    });
    return out;
  })() as unknown as FloatNode;
}

/**
 * Unparametrized screen-space surface-gradient bump mapping (Morten S. Mikkelsen).
 * Works directly on procedural world/local TSL height fields (unlike Three's `bumpMap`,
 * which only perturbs `TextureNode` UVs) and guards `fDet` against zero so grazing
 * silhouettes can never emit `NaN` into the HDR bloom chain. Feed it band-limited heights
 * (`detailFade` / `aaLine`): a height that varies within a pixel turns into specular glitter.
 */
export function proceduralBump(height: FloatNode, scale: number | FloatNode = 1): Vec3Node {
  const s = typeof scale === 'number' ? float(scale) : scale;
  const vSigmaX = positionView.dFdx();
  const vSigmaY = positionView.dFdy();
  const vN = normalView;
  const R1 = vSigmaY.cross(vN);
  const R2 = vN.cross(vSigmaX);
  const fDet = vSigmaX.dot(R1).mul(faceDirection);
  const dBs = height.dFdx().mul(s);
  const dBt = height.dFdy().mul(s);
  const vGrad = fDet.sign().mul(R1.mul(dBs).add(R2.mul(dBt)));
  return max(fDet.abs(), float(1e-7)).mul(vN).sub(vGrad).normalize();
}

/**
 * Hot-core tint for a lit colour: the colour itself, bleached toward warm white only as far as its own
 * luminance allows — warm-white lenses go white-hot, vermilion / cobalt stay saturated.
 */
function hotTint(c: THREE.UniformNode<'color', THREE.Color>) {
  return mix(c, vec3(1.0, 0.96, 0.9), luminance(c).mul(0.6).clamp(0.0, 0.6));
}

/**
 * Builds a tailored procedural studio scene for `PMREMGenerator.fromScene(...)` matching the
 * Archivio Cinetico vault: soft overhead gallery louvers, brass rim reflectors, restrained
 * vermilion/cobalt lateral accents, a stone floor bounce, and a controlled dark zone along the
 * overhead-front mirror angle so slab glass never whites out while metals gleam. The louvers and
 * the bounce stay close to neutral: the warmth of the vault comes from its lights and its stone,
 * a strongly tinted environment would cast sepia over every metal and the grey concrete.
 */
export function buildVaultEnvironment(): { scene: THREE.Scene; dispose(): void } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#090A0C');
  const disposables: { dispose(): void }[] = [];

  const panel = (
    w: number,
    h: number,
    hex: string,
    intensity: number,
    pos: [number, number, number],
    look: [number, number, number] = [0, 0, 0],
  ): void => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(hex).multiplyScalar(intensity),
      side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos[0], pos[1], pos[2]);
    m.lookAt(look[0], look[1], look[2]);
    scene.add(m);
    disposables.push(geo, mat);
  };

  // Overhead gallery louvers (split behind & to the sides of zenith so the -0.8 slab pitch stays clean)
  panel(14, 3.2, '#FFF3E6', 3.4, [0, 11.5, -5.2], [0, 0, 0]);
  panel(12, 2.4, '#FFF7EE', 2.4, [0, 12.0, -1.2], [0, 0, 0]);
  panel(3.0, 11, '#FFF0DE', 2.6, [-7.5, 9.5, -1.0], [0, 0, 0]);
  panel(3.0, 11, '#FFF0DE', 2.6, [7.5, 9.5, -1.0], [0, 0, 0]);

  // Brass horizon rim strips — give chamfered brass, bronze, milled steel & obsidian crisp specular edges
  panel(18, 1.4, '#E6CDA2', 2.2, [0, 2.6, -12], [0, 1.2, 0]);
  panel(14, 1.1, '#DCC59F', 1.5, [-12, 3.2, 1.5], [0, 1.0, 0]);
  panel(14, 1.1, '#DCC59F', 1.5, [12, 3.2, 1.5], [0, 1.0, 0]);

  // Subtle player-side atmospheric rim whispers (vermilion left, cobalt right — restrained, editorial)
  panel(8, 3.5, PALETTE.vermilion, 0.65, [-13, 5.5, 3.5], [0, 0.5, 0]);
  panel(8, 3.5, PALETTE.cobalt, 0.65, [13, 5.5, 3.5], [0, 0.5, 0]);

  // Soft low front fill (kept dim so glass stays transparent, just enough for front bevels)
  panel(14, 1.8, '#F2ECE4', 0.75, [0, 2.0, 13.5], [0, 0.5, 0]);

  // Stone bounce from below (basalt/travertine average, barely warm)
  panel(22, 22, '#34322E', 0.85, [0, -8, 0], [0, 0, 0]);

  return {
    scene,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

/**
 * Dark honed volcanic basalt with micro-grain, stone relief, and sparse mineral flecks.
 * Standard (no clearcoat): a 0.08 coat at roughness 0.62 was invisible but doubled the specular work
 * of the largest surface on screen.
 */
export function basaltMaterial(
  tint: string = PALETTE.basalt,
  detail: SurfaceDetail = surfaceDetail,
): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.82 });
  const q = planarUV();
  // baked noise (see noise.ts): one fetch per layer, mip-filtered, so distant grain settles instead of sparkling
  const grain = fbm(q.mul(7.5));
  const med = n1(shift(q, 0.37, 0.71).mul(28.0));
  const micro = n2(q.mul(95.0));
  const fleck = smoothstep(0.55, 0.72, n2(shift(q, 0.13, 0.29).mul(61.0)));
  const pit: FloatNode = detail === 'full' ? smoothstep(0.1, 0.03, cells(q.mul(34.0))) : float(0);
  const base = color(tint);
  m.colorNode = base
    .mul(float(1.0).add(grain.mul(0.15)).add(med.mul(0.05)).add(micro.mul(0.05)).sub(pit.mul(0.22)))
    .add(vec3(fleck.mul(0.036), fleck.mul(0.032), fleck.mul(0.028)));
  m.roughnessNode = float(0.82).add(micro.mul(0.06)).add(pit.mul(0.12)).sub(fleck.mul(0.44)).clamp(0.18, 0.96);
  m.metalnessNode = fleck.mul(0.42);
  const height = grain.mul(0.006).add(med.mul(0.0022)).add(micro.mul(0.0011)).sub(pit.mul(0.003)).add(fleck.mul(0.0007));
  m.normalNode = proceduralBump(height, 1.0);
  m.name = 'basalt';
  return m;
}

/** Warm honed Roman travertine with sedimentary vein banding and 3D recessed elongated pores. */
export function travertineMaterial(detail: SurfaceDetail = surfaceDetail): THREE.MeshStandardNodeMaterial {
  const full = detail === 'full';
  const m = full
    ? new THREE.MeshPhysicalNodeMaterial({
        metalness: 0,
        roughness: 0.58,
        clearcoat: 0.14,
        clearcoatRoughness: 0.48,
      })
    : new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.6 });
  const p = positionWorld;
  const q = planarUV(p);
  // two fBm reads at incommensurate scales: the vein warp never visibly repeats across a panel
  const warp = fbm(q.mul(0.9)).mul(0.75).add(fbm(shift(q, 3.1, 1.7).mul(0.37)).mul(0.5));
  const bands = sin(p.z.mul(5.2).add(p.x.mul(0.55)).add(warp.mul(3.6))).mul(0.5).add(0.5);
  const fineBands = sin(p.z.mul(19.0).add(warp.mul(6.2))).mul(0.5).add(0.5);
  const cA = color('#D2CABB');
  const cB = color('#B1A48C');
  const cC = color('#E2DBD0');
  const c1 = mix(cA, cB, bands.pow(2.6).mul(0.58).add(fineBands.mul(0.1)));
  const cloud = smoothstep(0.35, 1.0, n1(shift(q, 0.5, 0.2).mul(2.6)));
  const c2 = mix(c1, cC, cloud.mul(0.42));
  // Elongated pores (stretched along the bedding), domain-warped so the baked Worley cells never read as the
  // square texels they are stored in, and clustered in the sedimentary layers (travertine is holed in bands, not
  // evenly peppered). Band-limited: where a pore shrinks to a couple of pixels it melts into an average tone
  // instead of a shimmering dot grid.
  const fp = pixelFootprint(p);
  const poreFade = detailFade(fp, 30.0);
  const warpP = vec2(n2(q.mul(7.0)), n2(shift(q, 4.2, 1.3).mul(7.0))).mul(0.42);
  const pore = cells(vec2(q.x.mul(14.0), q.y.mul(40.0)).add(warpP));
  const layer = smoothstep(0.3, 0.78, bands.mul(0.7).add(n1(shift(q, 2.2, 0.4).mul(2.4)).mul(0.3)).add(0.15));
  // pore size wanders across the slab (dense fields of pinholes, bare stretches, a few large voids): an even
  // peppering is what made it read as printed speckle instead of stone
  const sizeVar = n1(shift(q, 7.7, 3.1).mul(1.7)).mul(0.5).add(0.5);
  const thr = mix(float(0.025), float(0.15), sizeVar.mul(layer));
  const poreShape = smoothstep(thr, thr.mul(0.35), pore);
  const big = cells(vec2(q.x.mul(4.2), q.y.mul(12.5)).add(warpP.mul(0.6)).add(vec2(3.3, 1.9)));
  const bigShape = smoothstep(0.1, 0.03, big).mul(smoothstep(0.55, 0.85, sizeVar)).mul(detailFade(fp, 10.0));
  const poreMask = max(poreShape.mul(poreFade), bigShape);
  const microPore: FloatNode = full
    ? smoothstep(0.12, 0.04, cells(shift(q, 0.31, 0.77).mul(vec2(42.0, 96.0)).add(warpP.mul(1.6))))
        .mul(0.4)
        .mul(layer.mul(0.6).add(0.4))
        .mul(detailFade(fp, 80.0))
    : float(0);
  const allPores = max(poreMask, microPore);
  const fine = n2(q.mul(125.0)).mul(0.028).mul(detailFade(fp, 125.0));
  // pores are shadowed hollows lined with darker calcite, warm rather than black; far away only their average shows
  const poreTint = mix(vec3(1.0, 1.0, 1.0), vec3(0.62, 0.55, 0.46), allPores);
  const farTone = float(1).sub(layer.mul(0.05).mul(float(1).sub(poreFade)));
  m.colorNode = c2.mul(poreTint).mul(farTone).add(fine.mul(c2));
  m.roughnessNode = float(0.54).add(allPores.mul(0.36)).add(fine).clamp(0.28, 0.95);
  const height = bands
    .mul(0.0025)
    .add(fineBands.mul(0.0008))
    .sub(poreMask.mul(0.0065))
    .sub(microPore.mul(0.004))
    .add(fine.mul(0.02));
  m.normalNode = proceduralBump(height, 1.0);
  m.name = 'travertine';
  return m;
}

/** Brushed horological brass. `axis` selects the brushing direction in world space. */
export function brassMaterial(
  axis: 'x' | 'z' | 'radial' = 'x',
  tint: string = PALETTE.brass,
): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 1,
    roughness: 0.26,
    clearcoat: 0.32,
    clearcoatRoughness: 0.24,
  });
  const p = positionWorld;
  // brushing: slow along the stroke, fast across it (anisotropic filtering keeps the streaks clean at grazing angles)
  let streakCoord: THREE.Node<'vec2'>;
  if (axis === 'x') streakCoord = vec2(p.x.mul(1.4), p.y.add(p.z).mul(185.0));
  else if (axis === 'z') streakCoord = vec2(p.z.mul(1.4), p.y.add(p.x).mul(185.0));
  else streakCoord = vec2(length(vec2(p.x, p.z)).mul(230.0), p.y.mul(45.0));
  const streak = n2(streakCoord);
  const fineStreak = n2(shift(streakCoord, 0.41, 0.17).mul(2.3));
  const patina = smoothstep(0.45, 0.92, n1(planarUV(p).mul(3.2))).mul(0.13);
  const fres = float(1.0).sub(abs(dot(normalView, positionViewDirection))).pow(3.2);
  const baseCol = color(tint);
  const warmEdge = color('#DEC089').mul(fres.mul(0.16));
  m.colorNode = baseCol.mul(float(1.04).add(streak.mul(0.075)).add(fineStreak.mul(0.03)).sub(patina)).add(warmEdge);
  m.roughnessNode = float(0.25).add(streak.mul(0.07)).add(patina).clamp(0.12, 0.55);
  m.normalNode = proceduralBump(streak.mul(0.75).add(fineStreak.mul(0.25)), 0.0011);
  m.name = 'brass';
  return m;
}

/** CNC-milled steel with concentric lathe tool marks and radial micro-grooves (pedestal gear ring). */
export function milledSteelMaterial(): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 1,
    roughness: 0.2,
    clearcoat: 0.45,
    clearcoatRoughness: 0.14,
  });
  const p = positionWorld;
  const fp = pixelFootprint(p);
  const r = length(vec2(p.x, p.z));
  // lathe rings at 420 / 1100 rad per unit = 67 / 175 cycles per unit: resolved only in close-ups,
  // otherwise they settle to their mean (no moiré, no speckle) and widen the highlight a touch
  const ringFade = detailFade(fp, 67.0);
  const fineFade = detailFade(fp, 175.0);
  const rings = mix(float(0.5), sin(r.mul(420.0)).mul(0.5).add(0.5), ringFade);
  const fineRings = mix(float(0.5), sin(r.mul(1100.0)).mul(0.5).add(0.5), fineFade);
  const n = n1(planarUV(p).mul(32.0));
  const fres = float(1.0).sub(abs(dot(normalView, positionViewDirection))).pow(3.0);
  m.colorNode = color('#9498A0')
    .mul(float(0.92).add(rings.mul(0.08)).add(fineRings.mul(0.03)).add(n.mul(0.03)))
    .add(color('#C8D0DC').mul(fres.mul(0.1)));
  m.roughnessNode = float(0.16)
    .add(rings.mul(0.09))
    .add(n.mul(0.03))
    .add(float(1.0).sub(ringFade).mul(0.05))
    .clamp(0.09, 0.42);
  m.normalNode = proceduralBump(rings.mul(0.0008).add(fineRings.mul(0.00025)).add(n.mul(0.0006)), 1.0);
  m.name = 'milled-steel';
  return m;
}

/**
 * Tadao-Ando architectural concrete: recessed formwork panel V-seams, 6 conical
 * form-tie holes with mortar collars per panel, and board-grain / aggregate relief.
 */
export function andoConcreteMaterial(tint = '#5C5A55'): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.88 });
  const p = positionWorld;
  const useX = step(0.5, abs(normalWorld.x));
  const useY = step(0.5, abs(normalWorld.y));
  const pu = mix(mix(p.x, p.z, useX), p.x, useY);
  const pv = mix(p.y, p.z, useY);
  const panelW = 1.8;
  const panelH = 0.9;
  const f = fract(vec2(pu.div(panelW), pv.div(panelH)));
  // formwork seams as pre-filtered lines: crisp up close, an even hairline at the far wall (no crawl)
  const seamX = aaLine(min(f.x, float(1.0).sub(f.x)), 0.007);
  const seamY = aaLine(min(f.y, float(1.0).sub(f.y)), 0.014);
  const seam = max(seamX, seamY);
  const hu = fract(f.x.mul(3.0)).sub(0.5).mul(panelW / 3);
  const hv = fract(f.y.mul(2.0)).sub(0.5).mul(panelH / 2);
  const hd = length(vec2(hu, hv));
  const hole = smoothstep(0.035, 0.02, hd);
  const holeRim = smoothstep(0.052, 0.035, hd).sub(hole).mul(0.55);
  const q = vec2(pu, pv);
  const blotch = fbm(q.mul(0.7));
  const grain = n2(vec2(pu.mul(6.0), pv.mul(38.0))).mul(0.04);
  const pores = smoothstep(0.13, 0.05, cells(shift(q, 0.21, 0.63).mul(22.0)));
  const base = color(tint);
  const shade = float(1.0)
    .add(blotch.mul(0.13))
    .add(grain)
    .sub(seam.mul(0.38))
    .sub(hole.mul(0.78))
    .add(holeRim.mul(0.09))
    .sub(pores.mul(0.18));
  m.colorNode = base.mul(shade);
  m.roughnessNode = float(0.87).add(pores.mul(0.1)).sub(holeRim.mul(0.28)).clamp(0.45, 0.98);
  const height = blotch
    .mul(0.018)
    .add(grain.mul(0.08))
    .sub(seam.mul(0.0042))
    .sub(hole.mul(0.006))
    .add(holeRim.mul(0.0018))
    .sub(pores.mul(0.005));
  m.normalNode = proceduralBump(height, 1.0);
  m.name = 'ando-concrete';
  return m;
}

/** Honed dark vault floor with subtle architectural stone slabs, brass/graphite joints, and light-pool sheen. */
export function floorMaterial(detail: SurfaceDetail = surfaceDetail): THREE.MeshStandardNodeMaterial {
  const m =
    detail === 'full'
      ? new THREE.MeshPhysicalNodeMaterial({
          metalness: 0.08,
          roughness: 0.34,
          clearcoat: 0.22,
          clearcoatRoughness: 0.36,
        })
      : new THREE.MeshStandardNodeMaterial({ metalness: 0.08, roughness: 0.33 });
  const p = positionWorld;
  const tile = fract(vec2(p.x.div(3.6), p.z.div(3.6)));
  const jx = min(tile.x, float(1.0).sub(tile.x));
  const jz = min(tile.y, float(1.0).sub(tile.y));
  const jd = min(jx, jz);
  // 1-2 cm joints seen at grazing distance: pre-filtered so they read as steady hairlines, not dashes
  const joint = aaLine(jd, 0.0045);
  const brassInlay = aaLine(jd, 0.0016);
  const q = vec2(p.x, p.z);
  const blotch = fbm(q.mul(0.35));
  const fine = n2(q.mul(42.0));
  const stoneCol = color('#101114').mul(float(1.0).add(blotch.mul(0.1)).sub(joint.mul(0.35)));
  m.colorNode = mix(stoneCol, color('#6E5B3B'), brassInlay.mul(0.55));
  m.roughnessNode = mix(float(0.31).add(blotch.mul(0.14)).add(fine.mul(0.05)), float(0.24), brassInlay).clamp(0.18, 0.65);
  m.metalnessNode = mix(float(0.08), float(0.85), brassInlay.mul(0.6));
  const height = blotch.mul(0.01).add(fine.mul(0.0008)).sub(joint.mul(0.0025));
  m.normalNode = proceduralBump(height, 1.0);
  m.name = 'floor';
  return m;
}

export interface EmissiveHandle {
  material: THREE.MeshPhysicalNodeMaterial;
  color: THREE.UniformNode<'color', THREE.Color>;
  intensity: THREE.UniformNode<'float', number>;
  pulse: THREE.UniformNode<'float', number>;
}

/**
 * Diffused optical LED / indicator lens material driven by uniforms (colour, intensity, pulse speed).
 * Unlit modules look like smoked acrylic/glass jewels with specular clearcoat; lit modules gain a hot,
 * view-facing core in their own hue (warm-white lenses go white-hot, player LEDs stay vermilion/cobalt).
 */
export function emissiveMaterial(hex: string, intensity = 1, pulseSpeed = 0): EmissiveHandle {
  const cU = uniform(new THREE.Color(hex));
  const iU = uniform(intensity);
  const pU = uniform(pulseSpeed);
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.05,
    roughness: 0.22,
    clearcoat: 0.85,
    clearcoatRoughness: 0.12,
  });
  const pulse = sin(time.mul(pU)).mul(0.35).add(0.65);
  const pulseMix = mix(float(1.0), pulse, step(0.001, pU));
  const facing = abs(dot(normalView, positionViewDirection));
  const core = facing.pow(2.2);
  const active = smoothstep(0.7, 2.2, iU);
  m.colorNode = cU.mul(0.24);
  m.emissiveNode = cU
    .mul(iU)
    .mul(pulseMix)
    .mul(core.mul(0.32).add(0.82))
    .add(hotTint(cU).mul(core.pow(3.0)).mul(iU.mul(0.14)).mul(active).mul(pulseMix));
  m.name = 'emissive';
  return { material: m, color: cU, intensity: iU, pulse: pU };
}

export interface GlowHandle {
  material: THREE.MeshBasicNodeMaterial;
  color: THREE.UniformNode<'color', THREE.Color>;
  opacity: THREE.UniformNode<'float', number>;
  pulse: THREE.UniformNode<'float', number>;
}

/** Additive frame glow drawn as a precision rectangular ring + corner brackets (uv-space) — slot highlights. */
export function slotGlowMaterial(hex: string): GlowHandle {
  const cU = uniform(new THREE.Color(hex));
  const oU = uniform(0);
  const pU = uniform(0);
  const m = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const q = abs(uv().sub(0.5)).mul(2.0);
  const edge = max(q.x, q.y);
  const ring = smoothstep(0.72, 0.965, edge).mul(smoothstep(1.0, 0.965, edge));
  const hairline = smoothstep(0.94, 0.972, edge).mul(smoothstep(0.992, 0.972, edge)).mul(0.85);
  // Crisp Swiss corner registration accents inside the well rim
  const inCorner = step(0.72, q.x).mul(step(0.78, q.y)).add(step(0.78, q.x).mul(step(0.72, q.y))).min(1.0);
  const cornerLine = smoothstep(0.9, 0.955, edge).mul(smoothstep(0.985, 0.955, edge)).mul(inCorner).mul(0.9);
  const inner = smoothstep(0.98, 0.18, edge).mul(0.13);
  const pulse = sin(time.mul(pU)).mul(0.3).add(0.7);
  const pulseMix = mix(float(1.0), pulse, step(0.001, pU));
  const total = ring.add(hairline).add(cornerLine).add(inner);
  const hotCore = hairline.add(cornerLine).mul(0.35);
  m.colorNode = cU.mul(total).add(hotTint(cU).mul(hotCore)).mul(oU).mul(pulseMix).mul(2.2);
  m.name = 'slot-glow';
  return { material: m, color: cU, opacity: oU, pulse: pU };
}
