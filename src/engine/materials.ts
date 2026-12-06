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
  mx_noise_float,
  mx_fractal_noise_float,
  mx_worley_noise_float,
  time,
} from 'three/tsl';

/**
 * TSL material library for the "Archivio Cinetico" vault.
 * All surfaces are procedural (zero external texture maps): honed volcanic basalt,
 * porous Roman travertine, directional brushed brass, Tadao-Ando form-tie concrete,
 * CNC-milled steel, and joint-inlaid vault stone — all with real screen-space
 * Mikkelsen surface-gradient normal relief.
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

/**
 * Unparametrized screen-space surface-gradient bump mapping (Morten S. Mikkelsen).
 * Works directly on procedural world/local TSL height fields (unlike Three's `bumpMap`,
 * which only perturbs `TextureNode` UVs) and guards `fDet` against zero so grazing
 * silhouettes can never emit `NaN` into the HDR bloom chain.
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
 * Builds a tailored procedural studio scene for `PMREMGenerator.fromScene(...)` matching the
 * Archivio Cinetico vault: warm overhead gallery louvers, warm brass rim reflectors, subtle
 * vermilion/cobalt lateral accents, travertine floor bounce, and a controlled dark zone along
 * the overhead-front mirror angle so slab glass never whites out while metals gleam richly.
 */
export function buildVaultEnvironment(): { scene: THREE.Scene; dispose(): void } {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#090A0D');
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

  // Overhead warm architectural louvers (split behind & to the sides of zenith so the -0.8 slab pitch stays clean)
  panel(14, 3.2, '#FFEAD0', 3.4, [0, 11.5, -5.2], [0, 0, 0]);
  panel(12, 2.4, '#FFF2E0', 2.4, [0, 12.0, -1.2], [0, 0, 0]);
  panel(3.0, 11, '#FFE4BE', 2.6, [-7.5, 9.5, -1.0], [0, 0, 0]);
  panel(3.0, 11, '#FFE4BE', 2.6, [7.5, 9.5, -1.0], [0, 0, 0]);

  // Warm brass horizon rim strips — give chamfered brass, bronze, milled steel & obsidian crisp specular edges
  panel(18, 1.4, '#E6B86A', 2.2, [0, 2.6, -12], [0, 1.2, 0]);
  panel(14, 1.1, '#D9AA66', 1.5, [-12, 3.2, 1.5], [0, 1.0, 0]);
  panel(14, 1.1, '#D9AA66', 1.5, [12, 3.2, 1.5], [0, 1.0, 0]);

  // Subtle player-side atmospheric rim whispers (vermilion left, cobalt right — restrained, editorial)
  panel(8, 3.5, PALETTE.vermilion, 0.65, [-13, 5.5, 3.5], [0, 0.5, 0]);
  panel(8, 3.5, PALETTE.cobalt, 0.65, [13, 5.5, 3.5], [0, 0.5, 0]);

  // Soft low front fill (kept dim so glass stays transparent, just enough for front bevels)
  panel(14, 1.8, '#F2E6D6', 0.75, [0, 2.0, 13.5], [0, 0.5, 0]);

  // Warm travertine/basalt bounce from below
  panel(22, 22, '#3A342C', 0.85, [0, -8, 0], [0, 0, 0]);

  return {
    scene,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}

/** Dark honed volcanic basalt with micro-grain, stone relief, and sparse mineral flecks. */
export function basaltMaterial(tint: string = PALETTE.basalt): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0,
    roughness: 0.82,
    clearcoat: 0.08,
    clearcoatRoughness: 0.62,
  });
  const p = positionWorld;
  const grain = mx_fractal_noise_float(p.mul(7.5), 3, 2.0, 0.5, 1.0);
  const med = mx_noise_float(p.mul(28.0));
  const micro = mx_noise_float(p.mul(95.0));
  const fleck = smoothstep(0.6, 0.74, mx_noise_float(p.mul(165.0)));
  const pit = smoothstep(0.09, 0.02, mx_worley_noise_float(p.mul(34.0)));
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
export function travertineMaterial(): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0,
    roughness: 0.58,
    clearcoat: 0.14,
    clearcoatRoughness: 0.48,
  });
  const p = positionWorld;
  const warp = mx_fractal_noise_float(p.mul(0.9), 3, 2.0, 0.5, 1.0);
  const bands = sin(p.z.mul(5.2).add(p.x.mul(0.55)).add(warp.mul(3.6))).mul(0.5).add(0.5);
  const fineBands = sin(p.z.mul(19.0).add(warp.mul(6.2))).mul(0.5).add(0.5);
  const cA = color('#D2CABB');
  const cB = color('#B1A48C');
  const cC = color('#E2DBD0');
  const c1 = mix(cA, cB, bands.pow(2.6).mul(0.58).add(fineBands.mul(0.1)));
  const cloud = smoothstep(0.35, 1.0, mx_noise_float(p.mul(2.6)));
  const c2 = mix(c1, cC, cloud.mul(0.42));
  const pore = mx_worley_noise_float(p.mul(vec3(16.0, 16.0, 44.0)));
  const poreMask = smoothstep(0.13, 0.04, pore);
  const microPore = smoothstep(0.08, 0.02, mx_worley_noise_float(p.mul(vec3(42.0, 42.0, 96.0)))).mul(0.45);
  const allPores = max(poreMask, microPore);
  const fine = mx_noise_float(p.mul(125.0)).mul(0.028);
  m.colorNode = c2.mul(float(1.0).sub(allPores.mul(0.52)).add(fine));
  m.roughnessNode = float(0.54).add(allPores.mul(0.36)).add(fine).clamp(0.28, 0.95);
  const height = bands.mul(0.0025).add(fineBands.mul(0.0008)).sub(poreMask.mul(0.011)).sub(microPore.mul(0.004)).add(fine.mul(0.02));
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
  let streakCoord;
  if (axis === 'x') streakCoord = vec3(p.x.mul(1.4), p.y.mul(185.0), p.z.mul(185.0));
  else if (axis === 'z') streakCoord = vec3(p.x.mul(185.0), p.y.mul(185.0), p.z.mul(1.4));
  else streakCoord = vec3(length(vec2(p.x, p.z)).mul(230.0), p.y.mul(45.0), float(0.0));
  const streak = mx_noise_float(streakCoord);
  const fineStreak = mx_noise_float(streakCoord.mul(2.3));
  const patina = smoothstep(0.45, 0.92, mx_noise_float(p.mul(3.2))).mul(0.13);
  const fres = float(1.0).sub(abs(dot(normalView, positionViewDirection))).pow(3.2);
  const baseCol = color(tint);
  const warmEdge = color('#DEC089').mul(fres.mul(0.16));
  m.colorNode = baseCol.mul(float(1.04).add(streak.mul(0.075)).add(fineStreak.mul(0.03)).sub(patina)).add(warmEdge);
  m.roughnessNode = float(0.24).add(streak.mul(0.07)).add(patina).clamp(0.12, 0.55);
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
  const r = length(vec2(p.x, p.z));
  const rings = sin(r.mul(420.0)).mul(0.5).add(0.5);
  const fineRings = sin(r.mul(1100.0)).mul(0.5).add(0.5);
  const n = mx_noise_float(p.mul(32.0));
  const fres = float(1.0).sub(abs(dot(normalView, positionViewDirection))).pow(3.0);
  m.colorNode = color('#9498A0')
    .mul(float(0.92).add(rings.mul(0.08)).add(fineRings.mul(0.03)).add(n.mul(0.03)))
    .add(color('#C8D0DC').mul(fres.mul(0.1)));
  m.roughnessNode = float(0.16).add(rings.mul(0.09)).add(n.mul(0.03)).clamp(0.09, 0.42);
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
  const seamX = max(smoothstep(0.007, 0.0, f.x), smoothstep(0.993, 1.0, f.x));
  const seamY = max(smoothstep(0.014, 0.0, f.y), smoothstep(0.986, 1.0, f.y));
  const seam = max(seamX, seamY);
  const hu = fract(f.x.mul(3.0)).sub(0.5).mul(panelW / 3);
  const hv = fract(f.y.mul(2.0)).sub(0.5).mul(panelH / 2);
  const hd = length(vec2(hu, hv));
  const hole = smoothstep(0.035, 0.02, hd);
  const holeRim = smoothstep(0.052, 0.035, hd).sub(hole).mul(0.55);
  const blotch = mx_fractal_noise_float(p.mul(0.7), 3, 2.0, 0.5, 1.0);
  const grain = mx_noise_float(vec3(pu.mul(6.0), pv.mul(38.0), float(0.0))).mul(0.04);
  const pores = smoothstep(0.1, 0.03, mx_worley_noise_float(p.mul(22.0)));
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
export function floorMaterial(): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    metalness: 0.08,
    roughness: 0.34,
    clearcoat: 0.22,
    clearcoatRoughness: 0.36,
  });
  const p = positionWorld;
  const tile = fract(vec2(p.x.div(3.6), p.z.div(3.6)));
  const jx = min(tile.x, float(1.0).sub(tile.x));
  const jz = min(tile.y, float(1.0).sub(tile.y));
  const joint = smoothstep(0.0045, 0.001, min(jx, jz));
  const brassInlay = smoothstep(0.0016, 0.0, min(jx, jz));
  const blotch = mx_fractal_noise_float(p.mul(0.35), 3, 2.0, 0.5, 1.0);
  const fine = mx_noise_float(p.mul(42.0));
  const stoneCol = color('#101114').mul(float(1.0).add(blotch.mul(0.18)).sub(joint.mul(0.35)));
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
 * Unlit modules look like smoked acrylic/glass jewels with specular clearcoat; lit modules have a
 * hot inner diode filament core that blooms cleanly without washing out their hue.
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
    .add(vec3(1.0, 0.96, 0.9).mul(core.pow(3.0)).mul(iU.mul(0.14)).mul(active).mul(pulseMix));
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
  m.colorNode = cU.mul(total).add(vec3(1.0, 0.96, 0.88).mul(hotCore)).mul(oU).mul(pulseMix).mul(2.2);
  m.name = 'slot-glow';
  return { material: m, color: cU, opacity: oU, pulse: pU };
}
