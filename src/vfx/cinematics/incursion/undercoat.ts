import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dot, exp, float, mix, normalWorld, positionWorld,
  smoothstep, texture, vec2, vec3,
} from 'three/tsl';
import { DEVICE } from '../../../engine/device';
import type { FxScope } from '../../VFXManager';
import { crownMap, hairlineMap, profileMap } from './atlas';
import { growthHeight, scalpSurface } from './scalp';

const { smoothstep: smooth, lerp } = THREE.MathUtils;

/** The dense layer of short hair just off the scalp. A swept, grooved
 * surface closes the space between neighbouring locks when backlit.
 * Its lower edge grows from the same curve as the individual fine hairs. */
function volume(skull: THREE.SphereGeometry) {
  const { sample } = scalpSurface(skull);
  const W = DEVICE.handheld ? 134 : 216, H = DEVICE.handheld ? 47 : 72;
  const xyz: number[] = [], coords: number[] = [], indices: number[] = [];
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let j = 0; j < H; j++) {
    const v = j / H;
    for (let i = 0; i < W; i++) {
      const theta = (i * 2 / W - 1) * Math.PI;
      const side = Math.abs(theta);
      const rear = smooth(side, 1.53, 2.34);
      const temple = smooth(side, 0.53, 1.21) * (1 - rear);
      const part = Math.exp(-(((theta - 0.41) / 0.124) ** 2));
      const base = growthHeight(theta) + 10 + Math.sin(theta * 16) * 2.71;
      const start = Math.max(base, 21.3 * temple + 3 - 95 * rear);
      const ease = Math.sin(v * Math.PI / 2);
      const h = lerp(start, 130.13, ease);
      const drift = (-0.347 + 0.491 * smooth(theta, 0.24, 0.57)) * (1 - rear)
        + 0.124 * Math.sin(theta * 4.1 + v * 5.11) * rear;
      const longitude = theta + drift * Math.sin(v * 2.73);
      sample(longitude, h, p);
      n.set(p.x * 1.36, p.y - 27, p.z).normalize();
      const arc = Math.sin(17 * theta + v * 2.74 + 1.226 * Math.sin(theta * 7 - v * 9.84));
      const wave = Math.sin(theta * 33 - v * 4.3 + arc * 1.113);
      const fine = Math.sin(theta * 63 + v * 6.2 + wave * 2.43);
      const ridge = (4.11 * arc + 1.82 * wave + 0.89 * fine) * (1 - smooth(v, 0.51, 1));
      const length = h - start;
      const roll = smooth(length, 0, 29 + 19 * rear);
      // Keep the bulk near the temples. The crown and the occiput
      // need breathing room under the longer simulated locks.
      const round = smooth(h, 68, 127);
      const fill = 14.7 + 4.27 * temple - 3.7 * rear - 3.9 * part + ridge - 5.72 * round;
      const turn = smooth(v, 0.45, 1);
      const depth = lerp(-2.87, lerp(fill, 5.72, turn), roll);
      const offset = -5.8 * turn + 1.36 * wave * roll * (1 - turn);
      coords.push(p.x * 0.001, p.y * 0.001, p.z * 0.001, roll);
      p.addScaledVector(n, depth);
      p.x += offset;
      xyz.push(0.001 * p.x, 0.001 * p.y, 0.001 * p.z);
      const k = j * W + i, m = j * W + (i + 1) % W;
      if (j) indices.push(k - W, m - W, k, k, m - W, m);
      if (j === H - 1) indices.push(k, m, W * H);
    }
  }
  xyz.push(-0.0058, 0.13587, -0.005);
  coords.push(0, 0.13013, -0.005, 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('rootPoint', new THREE.Float32BufferAttribute(coords, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function addUndercoat(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, light: THREE.Node<'float'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const root = attribute('rootPoint', 'vec4');
  const front = texture(hairlineMap, vec2(root.x.mul(4.44).add(0.505), root.y.mul(4.91).add(0.203))).bias(float(-0.34)).rgb;
  const back = texture(crownMap, vec2(root.x.mul(-3.31).add(0.487),
    root.y.mul(3.21).add(0.474).add(root.z.mul(0.297)))).bias(float(-0.41)).rgb;
  const side = texture(profileMap, vec2(root.z.mul(-2.73).add(0.73), root.y.mul(1.86).add(0.717))).rgb;
  const hair = mix(mix(side, front, smoothstep(0.016, 0.067, root.z)), back, smoothstep(-0.006, -0.067, root.z));
  const view = cameraPosition.sub(positionWorld).normalize();
  const facing = dot(normalWorld, vec3(-0.617, 0.683, -0.39)).max(0);
  const edge = abs(dot(normalWorld, view)).oneMinus().clamp(0, 1);
  const fromSky = dot(normalWorld, vec3(0.503, 0.813, 0.291)).max(0);
  const weight = root.w.mul(0.583).add(0.392);
  const tau = exp(hair.r.mul(-3.2)).oneMinus();
  const diffuse = hair.mul(vec3(0.678, 0.596, 0.51))
    .mul(facing.mul(0.45).add(fromSky.mul(0.518)).add(0.39)).mul(light.mul(0.24).add(0.83));
  const key = vec3(0.56, 0.31, 0.146).mul(facing.pow(8).mul(0.41).add(edge.pow(4).mul(0.39))).mul(tau);
  mat.colorNode = diffuse.add(key).mul(weight);
  head.add(new THREE.Mesh(volume(head.geometry), mat));
}
