import * as THREE from 'three/webgpu';
import { abs, exp, float, mix, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { west } from './atlas';
import { SHOT_TIME } from './blocking';

const { smoothstep: smooth } = THREE.MathUtils;

export function eclipseAt(t: number) {
  const { CONTACT, WEIGHT, RELEASE, PUSH } = SHOT_TIME;
  return smooth(t, CONTACT + 0.18, WEIGHT - 0.31)
    * (1 - 0.229 * smooth(t, RELEASE - 0.37, RELEASE + 0.59) - 0.65 * smooth(t, PUSH - 0.43, PUSH));
}

// Both the wet asphalt and the distant elevation end in the same haze.
// Back-project the far paving through the survey camera. The two surfaces
// now meet on the same road, including while the camera crosses the axis.
export function distantPaving(xz: THREE.Node<'vec2'>, heat: THREE.Node<'float'>, eclipse: THREE.Node<'float'>) {
  const d = float(3.05).sub(xz.y).max(3.74);
  const scale = float(15.9 / 0.0198).div(d);
  const px = xz.x.mul(scale).add(978);
  const py = scale.mul(1.85).add(603);
  const st = vec2(px.div(1774), py.div(887).oneMinus()).clamp(0.002, 0.998);
  const ground = texture(west, st).rgb;
  const axial = exp(abs(px.sub(1066)).mul(-0.0059));
  const beam = exp(abs(px.sub(1066)).mul(-0.024));
  const veil = smoothstep(4.5, 15.1, d).mul(axial.mul(0.89).add(0.11));
  const vapour = vec3(0.732, 0.308, 0.126).mul(veil).mul(heat.add(0.57));
  const shadow = mix(vec3(1), vec3(0.18, 0.272, 0.437), eclipse);
  const light = vec3(1.211, 0.652, 0.372).mul(beam).mul(heat.add(0.11));
  const colour = ground.mul(vec3(1.171, 1.16, 1.317)).mul(beam.mul(0.86).add(1.11));
  return colour.add(light).add(vapour).add(vec3(0.021, 0.024, 0.029)).mul(shadow);
}
