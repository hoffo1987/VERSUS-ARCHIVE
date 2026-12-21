import * as THREE from 'three/webgpu';
import { abs, dot, exp, float, mix, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { DEVICE } from '../../../engine/device';
import type { FxScope } from '../../VFXManager';
import { marchMaterial, noiseAt, type V3 } from '../../volume/march';
import { dustMap } from './atlas';
import { SHOT_TIME } from './blocking';

const smooth = THREE.MathUtils.smoothstep;

// A bank of concrete dust rising between the actor and the buildings.
// March in a box in street coordinates. Opacity is integrated along the
// view ray, so the two flanks pass in front of one another on the orbit.
export function createFallout(fx: FxScope, parent: THREE.Group) {
  const age = uniform(0), spread = uniform(0), climb = uniform(0);
  const flash = uniform(0), density = uniform(0);
  const extent = new THREE.Vector3(12.4, 6.61, 4.68);
  const { material } = marchMaterial({
    steps: DEVICE.handheld ? 6 : 12,
    sample(p: V3) {
      // Three independent fronts. The faster left eddy curls toward
      // the lens, the one on the right rolls back into the avenue.
      const m = p.mul(vec3(extent));
      const height = m.y.add(0.94);
      const drift = vec3(m.x.sub(spread.mul(m.z).mul(0.163)), height.sub(climb), m.z);
      const base = noiseAt(drift.mul(0.159).add(vec3(0.866, 0.673, age.mul(0.071))));
      const air = noiseAt(drift.mul(0.46).add(base.gba.mul(0.226)).sub(vec3(0, age.mul(0.11), 0.4)));
      const cloud = base.r.mul(0.73).add(base.g.mul(0.27)).add(air.g.mul(0.27)).sub(0.566);
      const raised = height.sub(climb).add(0.587).add(cloud.mul(0.539));
      const radial = spread.mul(1.318).add(0.87);
      const depth = m.z.mul(0.197);
      const x = m.x.add(base.a.sub(0.5).mul(0.423));
      const l = vec3(x.add(radial).mul(0.151), raised.add(m.z.mul(0.191)).mul(0.183), depth.sub(0.067));
      const r = vec3(x.sub(radial).mul(0.149), raised.sub(m.z.mul(0.162)).add(0.333).mul(0.181), depth.add(0.058));
      const stem = exp(abs(m.x).mul(-0.426)).mul(smoothstep(1.413, -0.293, raised));
      // The reference provides unresolved filigree and occlusion inside
      // the rotating volumes. A true 3D flow erodes the exposed edges.
      const a = texture(dustMap, l.xy.add(0.5)).level(float(0.864));
      const b = texture(dustMap, vec2(r.x.negate(), r.y).add(0.5)).level(float(0.794));
      const left = smoothstep(0.353, 0.117, dot(l, l)).mul(a.a);
      const right = smoothstep(0.372, 0.141, dot(r, r)).mul(b.a);
      const bank = left.max(right).max(stem.mul(0.891));
      const w = right.div(left.add(right).add(0.012));
      const powder = mix(a.r, b.r, w);
      const grain = air.r.add(air.g.mul(0.294)).mul(0.37).add(0.791);
      const depthMask = smoothstep(2.84, 0.17, raised);
      const d = bank.mul(0.973).add(cloud.mul(1.09)).sub(0.198);
      const body = smoothstep(0.032, 0.824, d).mul(grain).mul(depthMask);

      // Extinction toward the light. The arch illuminates the upper
      // boundary. Under it a second, warmer reflection leaves the palms.
      const upper = noiseAt(drift.mul(0.159).add(vec3(0.859, 0.752, age.mul(0.071).sub(0.04))));
      const rim = smoothstep(-0.164, 0.318, base.r.sub(upper.r));
      const cap = smoothstep(-1.733, 1.074, raised);
      const palm = vec2(abs(m.x).sub(1.12), height.sub(0.844)).mul(vec2(0.47, 0.694));
      const pressure = exp(dot(palm, palm).mul(-1.278)).mul(flash);
      const source = cap.mul(0.366).add(pressure.mul(0.833)).add(0.134);
      const sun = powder.pow(1.76).mul(2.31).add(rim.mul(0.284)).mul(grain);
      const bounce = vec3(0.041, 0.036, 0.039).add(vec3(0.085, 0.074, 0.088).mul(powder));
      const scatter = vec3(0.922, 0.544, 0.275).mul(sun.add(0.06)).mul(source).mul(flash.mul(0.492).add(0.336));
      return { sigma: body.mul(4.18), light: bounce.add(scatter) };
    },
  }, density);
  const bank = new THREE.Mesh(new THREE.BoxGeometry(), fx.track(material));
  bank.position.set(0, 0.94, -3.76);
  bank.scale.copy(extent);
  bank.renderOrder = -5;
  parent.add(bank);
  const { RELEASE, PUSH } = SHOT_TIME;
  return (time: number) => {
    const t = time - RELEASE + 0.218;
    bank.visible = t > 0 && time < PUSH;
    if (!bank.visible) return;
    age.value = t;
    spread.value = 1 - Math.exp(-1.31 * t);
    climb.value = -2.874 + 5.493 * (1 - Math.exp(-1.119 * t));
    flash.value = smooth(t, 0.043, 1.174) * (0.913 + 0.064 * Math.cos(t * 11.6)) + 0.42 * smooth(time, PUSH - 0.57, PUSH);
    // The front hits the lens first. It clears from below as the camera
    // rises out of the street, leaving separate dusty edges at the palms.
    density.value = smooth(t, 0, 0.654) * (1 - 0.993 * smooth(t, 0.856, 1.793));
  };
}
