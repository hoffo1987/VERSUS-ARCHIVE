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
  length,
  uniform,
  uv,
  positionWorld,
  normalWorld,
  mx_noise_float,
  mx_fractal_noise_float,
  mx_worley_noise_float,
  time,
} from 'three/tsl';

/**
 * TSL material library for the "Archivio Cinetico" vault.
 * All surfaces are procedural (no textures): basalt grain, travertine banding & pores,
 * brushed brass, Tadao-Ando form-tie concrete, milled steel.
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

/** Dark matte basalt with micro-grain and sparse mineral flecks. */
export function basaltMaterial(tint: string = PALETTE.basalt): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.86 });
  const p = positionWorld;
  const grain = mx_fractal_noise_float(p.mul(7.5), 3, 2.0, 0.5, 1.0);
  const micro = mx_noise_float(p.mul(90.0));
  const fleck = smoothstep(0.58, 0.72, mx_noise_float(p.mul(160.0)));
  const base = color(tint);
  m.colorNode = base
    .mul(float(1.0).add(grain.mul(0.14)).add(micro.mul(0.06)))
    .add(vec3(fleck.mul(0.03), fleck.mul(0.028), fleck.mul(0.026)));
  m.roughnessNode = float(0.86).add(micro.mul(0.06)).sub(fleck.mul(0.38));
  m.metalnessNode = fleck.mul(0.35);
  m.name = 'basalt';
  return m;
}

/** Warm travertine with vein banding and elongated pores. */
export function travertineMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.64 });
  const p = positionWorld;
  const warp = mx_fractal_noise_float(p.mul(0.9), 3, 2.0, 0.5, 1.0);
  const bands = sin(p.z.mul(5.2).add(p.x.mul(0.55)).add(warp.mul(3.6))).mul(0.5).add(0.5);
  const cA = color('#CFC7B8');
  const cB = color('#B4A891');
  const cC = color('#DED7CA');
  const c1 = mix(cA, cB, bands.pow(3.0).mul(0.55));
  const cloud = smoothstep(0.35, 1.0, mx_noise_float(p.mul(2.6)));
  const c2 = mix(c1, cC, cloud.mul(0.4));
  const pore = mx_worley_noise_float(p.mul(vec3(16.0, 16.0, 44.0)));
  const poreMask = smoothstep(0.13, 0.04, pore);
  const fine = mx_noise_float(p.mul(120.0)).mul(0.03);
  m.colorNode = c2.mul(float(1.0).sub(poreMask.mul(0.5)).add(fine));
  m.roughnessNode = float(0.6).add(poreMask.mul(0.3)).add(fine);
  m.name = 'travertine';
  return m;
}

/** Brushed brass. `axis` selects the brushing direction in world space. */
export function brassMaterial(
  axis: 'x' | 'z' | 'radial' = 'x',
  tint: string = PALETTE.brass,
): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.3 });
  const p = positionWorld;
  let streakCoord;
  if (axis === 'x') streakCoord = vec3(p.x.mul(1.2), p.y.mul(170.0), p.z.mul(170.0));
  else if (axis === 'z') streakCoord = vec3(p.x.mul(170.0), p.y.mul(170.0), p.z.mul(1.2));
  else streakCoord = vec3(length(vec2(p.x, p.z)).mul(220.0), p.y.mul(40.0), float(0.0));
  const streak = mx_noise_float(streakCoord);
  const patina = smoothstep(0.45, 0.9, mx_noise_float(p.mul(3.0))).mul(0.12);
  m.colorNode = color(tint).mul(float(1.0).add(streak.mul(0.07)).sub(patina));
  m.roughnessNode = float(0.27).add(streak.mul(0.08)).add(patina);
  m.clearcoat = 0.25;
  m.clearcoatRoughness = 0.3;
  m.name = 'brass';
  return m;
}

/** CNC-milled steel with concentric tool marks (for the pedestal ring). */
export function milledSteelMaterial(): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 1, roughness: 0.22 });
  const p = positionWorld;
  const r = length(vec2(p.x, p.z));
  const rings = sin(r.mul(420.0)).mul(0.5).add(0.5);
  const n = mx_noise_float(p.mul(30.0));
  m.colorNode = color('#8F9298').mul(float(0.92).add(rings.mul(0.08)).add(n.mul(0.03)));
  m.roughnessNode = float(0.18).add(rings.mul(0.1));
  m.clearcoat = 0.4;
  m.clearcoatRoughness = 0.15;
  m.name = 'milled-steel';
  return m;
}

/**
 * Tadao-Ando architectural concrete: formwork panel seams and the iconic
 * 6 form-tie holes per panel. Uses a world-space planar mapping chosen by normal.
 */
export function andoConcreteMaterial(tint = '#5C5A55'): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.9 });
  const p = positionWorld;
  const useX = step(0.5, abs(normalWorld.x));
  const useY = step(0.5, abs(normalWorld.y));
  const pu = mix(mix(p.x, p.z, useX), p.x, useY);
  const pv = mix(p.y, p.z, useY);
  const panelW = 1.8;
  const panelH = 0.9;
  const f = fract(vec2(pu.div(panelW), pv.div(panelH)));
  const seamX = max(smoothstep(0.006, 0.0, f.x), smoothstep(0.994, 1.0, f.x));
  const seamY = max(smoothstep(0.012, 0.0, f.y), smoothstep(0.988, 1.0, f.y));
  const seam = max(seamX, seamY);
  const hu = fract(f.x.mul(3.0)).sub(0.5).mul(panelW / 3);
  const hv = fract(f.y.mul(2.0)).sub(0.5).mul(panelH / 2);
  const hd = length(vec2(hu, hv));
  const hole = smoothstep(0.034, 0.024, hd);
  const holeRim = smoothstep(0.05, 0.034, hd).sub(hole).mul(0.5);
  const blotch = mx_fractal_noise_float(p.mul(0.7), 3, 2.0, 0.5, 1.0);
  const pores = smoothstep(0.1, 0.03, mx_worley_noise_float(p.mul(22.0)));
  const base = color(tint);
  const shade = float(1.0)
    .add(blotch.mul(0.12))
    .sub(seam.mul(0.35))
    .sub(hole.mul(0.75))
    .add(holeRim.mul(0.08))
    .sub(pores.mul(0.18));
  m.colorNode = base.mul(shade);
  m.roughnessNode = float(0.88).add(pores.mul(0.1)).sub(holeRim.mul(0.3));
  m.name = 'ando-concrete';
  return m;
}

/** Polished dark floor that catches the vault's light pools. */
export function floorMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0.1, roughness: 0.35 });
  const p = positionWorld;
  const blotch = mx_fractal_noise_float(p.mul(0.35), 3, 2.0, 0.5, 1.0);
  const fine = mx_noise_float(p.mul(40.0));
  m.colorNode = color('#101114').mul(float(1.0).add(blotch.mul(0.18)));
  m.roughnessNode = float(0.32).add(blotch.mul(0.15)).add(fine.mul(0.05));
  m.name = 'floor';
  return m;
}

export interface EmissiveHandle {
  material: THREE.MeshStandardNodeMaterial;
  color: THREE.UniformNode<'color', THREE.Color>;
  intensity: THREE.UniformNode<'float', number>;
  pulse: THREE.UniformNode<'float', number>;
}

/**
 * Generic emissive "LED" material driven by uniforms (colour, intensity, pulse speed).
 * Used for score modules, slot status lights, turn bar, pedestal channel.
 */
export function emissiveMaterial(hex: string, intensity = 1, pulseSpeed = 0): EmissiveHandle {
  const cU = uniform(new THREE.Color(hex));
  const iU = uniform(intensity);
  const pU = uniform(pulseSpeed);
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0, roughness: 0.4 });
  const pulse = sin(time.mul(pU)).mul(0.35).add(0.65);
  const pulseMix = mix(float(1.0), pulse, step(0.001, pU));
  m.colorNode = cU.mul(0.25);
  m.emissiveNode = cU.mul(iU).mul(pulseMix);
  m.name = 'emissive';
  return { material: m, color: cU, intensity: iU, pulse: pU };
}

export interface GlowHandle {
  material: THREE.MeshBasicNodeMaterial;
  color: THREE.UniformNode<'color', THREE.Color>;
  opacity: THREE.UniformNode<'float', number>;
  pulse: THREE.UniformNode<'float', number>;
}

/** Additive frame glow drawn as a soft rectangular ring (uv-space) — slot highlights. */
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
  const ring = smoothstep(0.7, 0.97, edge).mul(smoothstep(1.0, 0.97, edge));
  const inner = smoothstep(0.98, 0.2, edge).mul(0.12);
  const pulse = sin(time.mul(pU)).mul(0.3).add(0.7);
  const pulseMix = mix(float(1.0), pulse, step(0.001, pU));
  m.colorNode = cU.mul(ring.add(inner)).mul(oU).mul(pulseMix).mul(2.2);
  m.name = 'slot-glow';
  return { material: m, color: cU, opacity: oU, pulse: pU };
}
