import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dot, exp, float, mix, normalWorld, positionWorld,
  smoothstep, texture, vec2, vec3,
} from 'three/tsl';
import { DEVICE } from '../../../engine/device';
import type { FxScope } from '../../VFXManager';
import { crownMap, hairlineMap, lockMap, profileMap } from './atlas';
import { growthHeight, scalpSurface } from './scalp';

const { smoothstep: smooth, lerp } = THREE.MathUtils;

/** The dense layer of short hair just off the scalp. A swept, grooved
 * surface closes the space between neighbouring locks when backlit.
 * Its lower edge grows from the same curve as the individual fine hairs. */
function volume(skull: THREE.SphereGeometry) {
  const { sample } = scalpSurface(skull);
  const W = DEVICE.handheld ? 134 : 216, H = DEVICE.handheld ? 47 : 72;
  const xyz: number[] = [], coords: number[] = [], flow: number[] = [], indices: number[] = [];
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
      // Roll the temple gently back towards the ear. Smooth the
      // intersection of the two curves before lifting the volume.
      const shelf = 12.9 * temple + 9 - 95 * rear;
      const start = (base + shelf + Math.sqrt((base - shelf) ** 2 + 348)) * 0.5;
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
      const roll = smooth(length, 0, 28 + 19 * rear + 10 * temple);
      // Keep the bulk near the temples. The crown and the occiput
      // need breathing room under the longer simulated locks.
      const round = smooth(h, 68, 127);
      const bank = smooth(h, 55, 87) * temple * (1 - smooth(h, 111, 130));
      const fill = 14.7 - 3.91 * temple - 3.7 * rear - 3.9 * part + ridge * (1 - 0.46 * temple)
        - 6.14 * round + 2.71 * bank;
      const turn = smooth(v, 0.45, 1);
      const depth = lerp(-2.87, lerp(fill, 5.11, turn), roll)
        - 3.45 * smooth(v, 0.104, 0.53) * (1 - turn) * (1 - temple) * (1 - rear);
      const offset = -5.8 * turn + 1.36 * wave * roll * (1 - turn);
      // Follow each comb line up into the part. A frontal projection
      // alone would fold over itself where the crown turns horizontal.
      const strand = Math.sin(theta * 9 + 0.093 * arc + 0.106 * v);
      flow.push(0.493 + strand * 0.217 + wave * 0.012, 0.974 - ease * 0.562 + arc * 0.022);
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
  flow.push(0.5, 0.412);
  coords.push(0, 0.13013, -0.005, 1);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('combUV', new THREE.Float32BufferAttribute(flow, 2));
  geo.setAttribute('rootPoint', new THREE.Float32BufferAttribute(coords, 4));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function addUndercoat(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, light: THREE.Node<'float'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, transparent: true, depthWrite: true, alphaTest: 0.041,
  }));
  const root = attribute('rootPoint', 'vec4');
  const front = texture(hairlineMap, vec2(root.x.mul(4.44).add(0.505), root.y.mul(4.91).add(0.203))).bias(float(-0.34)).rgb;
  const back = texture(crownMap, vec2(root.x.mul(-3.31).add(0.487),
    root.y.mul(3.21).add(0.474).add(root.z.mul(0.297)))).bias(float(-0.41)).rgb;
  const side = texture(profileMap, vec2(root.z.mul(-2.73).add(0.73), root.y.mul(1.86).add(0.717))).rgb;
  const base = mix(mix(side, front, smoothstep(0.016, 0.067, root.z)), back, smoothstep(-0.006, -0.067, root.z));
  const along = texture(lockMap, attribute('combUV', 'vec2')).bias(float(-0.583)).rgb;
  const curl = smoothstep(0.048, 0.106, root.y).mul(smoothstep(-0.051, 0.034, root.z)).mul(root.w);
  const hair = mix(base, along.mul(vec3(0.757, 0.683, 0.647)), curl.mul(0.874));
  const view = cameraPosition.sub(positionWorld).normalize();
  const facing = dot(normalWorld, vec3(-0.617, 0.683, -0.39)).max(0);
  const edge = abs(dot(normalWorld, view)).oneMinus().clamp(0, 1);
  const fromSky = dot(normalWorld, vec3(0.503, 0.813, 0.291)).max(0);
  const weight = root.w.mul(0.583).add(0.392);
  const tau = exp(hair.r.mul(-3.2)).oneMinus();
  const diffuse = hair.mul(vec3(0.836, 0.827, 0.794))
    .mul(facing.mul(0.473).add(fromSky.mul(0.557)).add(0.514)).mul(light.mul(0.18).add(0.905));
  const key = vec3(0.56, 0.31, 0.146).mul(facing.pow(8).mul(0.41).add(edge.pow(4).mul(0.39))).mul(tau);
  // Keep the deep mass beneath the occipital curls in shadow.
  const depth = smoothstep(-0.024, -0.092, root.z);
  // The deep layer stays in the shadow of the locks in front of it.
  // Transmission favours the thinner new growth along the border.
  const part = smoothstep(0.037, 0.104, root.y).mul(smoothstep(-0.109, -0.048, root.z));
  const occlusion = mix(vec3(0.621, 0.716, 0.794), vec3(0.173, 0.204, 0.318), part);
  const buried = mix(vec3(1), occlusion, 0.84);
  mat.colorNode = diffuse.add(key).mul(weight).mul(mix(buried, vec3(0.392, 0.433, 0.527), depth));
  // Backlight can see straight through the thin temple wisps. Let the
  // fine comb texture break up this edge before the thicker hair starts.
  const recede = smoothstep(0.048, 0.081, abs(root.x))
    .mul(smoothstep(-0.028, 0.014, root.z)).mul(smoothstep(0.088, 0.044, root.y));
  const edgeHair = along.r.mul(0.365).add(0.018).add(root.w.mul(0.49));
  const turn = smoothstep(0.127, 0.517, root.w.add(along.r.mul(0.16)));
  mat.opacityNode = turn.mul(mix(1, edgeHair.min(1), recede));
  const cap = new THREE.Mesh(volume(head.geometry), mat);
  cap.renderOrder = -1;
  head.add(cap);
}
