import * as THREE from 'three/webgpu';
import { abs, dot, exp, float, mix, normalView, positionViewDirection, vec3 } from 'three/tsl';
import { getSurfaceDetail } from './materials';

type F = THREE.Node<'float'>;
type V3 = THREE.Node<'vec3'>;

/** Art-directed transport coefficients in inverse millimetres. Materials
 * respond to the same light rig but have different diffusion lengths. */
interface Medium {
  extinction: [number, number, number];
  spread: number;
  power: number;
  strength: number;
  ambient: number;
}

const MEDIA = {
  fibre:   { extinction: [1.73, 2.40, 3.17], spread: 0.39, power: 2.2, strength: 0.13, ambient: 0.075 },
  resin:   { extinction: [1.26, 1.71, 2.30], spread: 0.32, power: 2.9, strength: 0.16, ambient: 0.055 },
  enamel:  { extinction: [1.69, 1.40, 1.25], spread: 0.27, power: 3.4, strength: 0.11, ambient: 0.045 },
  mineral: { extinction: [0.71, 0.52, 0.69], spread: 0.17, power: 4.5, strength: 0.24, ambient: 0.042 },
  crystal: { extinction: [0.19, 0.07, 0.12], spread: 0.08, power: 6.0, strength: 0.065, ambient: 0.016 },
  lacquer: { extinction: [3.15, 3.42, 3.75], spread: 0.21, power: 4.0, strength: 0.048, ambient: 0.016 },
} satisfies Record<string, Medium>;

/**
 * Two length scales of spectral attenuation feed the per-light forward
 * scattering lobe in Three's SSS lighting model. The viewing path through
 * the layer grows at grazing angles. Limit it at the refracted grazing ray.
 * Mask the scattering medium itself: the coating scatters, its metal base
 * conducts. Specular, engraving normals and lettering remain sharp.
 */
export function scatter(
  m: THREE.MeshSSSNodeMaterial, medium: keyof typeof MEDIA, tint: V3, thicknessMm: F, coverage: F,
): void {
  const { extinction, spread, power, strength, ambient } = MEDIA[medium];
  const cosine = abs(dot(normalView, positionViewDirection)).clamp(0, 1);
  const path = thicknessMm.div(cosine.mul(0.37).add(0.63));
  const tau = vec3(...extinction).mul(path).negate();
  const narrow = exp(tau);
  const returnLight = getSurfaceDetail() === 'full' ? mix(narrow, exp(tau.mul(0.28)), 0.23) : narrow;
  m.thicknessColorNode = tint.mul(returnLight).mul(coverage);
  m.thicknessDistortionNode = float(spread);
  m.thicknessPowerNode = float(power);
  m.thicknessAttenuationNode = float(strength);
  m.thicknessAmbientNode = float(ambient);
  m.thicknessScaleNode = float(1);
}
