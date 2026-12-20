import * as THREE from 'three/webgpu';
import {
  abs, attribute, dot, mix, normalView, normalWorld, positionViewDirection,
  smoothstep, texture, uv, vec2, vec3,
} from 'three/tsl';
import { n2 } from '../../../engine/noise';
import type { FxScope } from '../../VFXManager';
import { collarMap, velvet } from './atlas';

type Point = [x: number, y: number, z: number, u: number, v: number, metal: number, trim?: number, light?: number];
const { lerp, smoothstep: smooth } = THREE.MathUtils;
const tau = Math.PI * 2;
const bell = (v: number) => Math.exp(-v * v);

function edge(q: number) {
  // Notches in the brass edging of the stand in the collar study.
  const path = [[0, 529], [44, 436], [99, 390], [231, 294], [273, 202],
    [324, 171], [367, 134], [392, 94], [410, 55]];
  let j = 0;
  while (j + 2 < path.length && q > path[j + 1][0]) j++;
  const [a, u] = path[j], [b, v] = path[j + 1];
  return lerp(u, v, (q - a) / (b - a));
}

export function makeYoke(fx: FxScope, heat: THREE.Node<'float'>) {
  const pos: number[] = [], st: number[] = [], finish: number[] = [], idx: number[] = [];
  function shell(cols: number, rows: number, sample: (a: number, v: number) => Point, flip = false) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < cols; i++) {
        const [x, y, z, p, q, metal, trim = 0, light = 1] = sample(tau * i / cols, j / rows);
        const k = pos.length / 3, n = i + 1 === cols ? k + 1 - cols : k + 1;
        pos.push(x, y, z);
        st.push(p / 1774, 1 - q / 887);
        finish.push(metal, trim, light);
        if (!j) continue;
        if (flip) idx.push(k, k - cols, n, n, k - cols, n - cols);
        else idx.push(k - cols, k, n, k - cols, n, n - cols);
      }
    }
  }

  // A shaped navy placket, gently proud of the chest at its point. Turn
  // the top edge back inside, keeping the metal bound to the moving cloth.
  shell(168, 51, (a, v) => {
    const c = Math.cos(a), r = Math.sin(a), t = Math.abs(c);
    const front = smooth(r, 0.035, 0.557);
    const top = 0.419 - front * (0.093 - 0.086 * t ** 1.04 + 0.009 * bell((t - 0.51) / 0.13));
    const base = 0.344 - front * (0.079 - 0.069 * t ** 0.92);
    const h = Math.min(1, v / 0.937), turn = smooth(v, 0.931, 1);
    const x = c * (lerp(0.167, 0.093, h ** 0.73) - 0.011 * turn);
    const y = lerp(base, top, h) - 0.012 * turn;
    const breast = 0.139 + 0.004 * bell((t - 0.42) / 0.28);
    const neck = 0.076 + 0.032 * front * bell(c / 0.52);
    const raised = 0.0022 * bell((v - 0.92) / 0.024) - 0.0016 * bell((v - 0.78) / 0.039);
    const depth = lerp(breast, neck, h ** 0.66) + raised - 0.004 * turn + 0.0032 * bell(v / 0.052) - 0.024 * (1 - smooth(v, 0, 0.028));
    const z = Math.sign(r) * Math.abs(r) ** (0.68 + h * 0.26) * depth;
    const u = c * lerp(543, 401, h);
    const start = 798 - 322 * t ** 0.82;
    const tip = edge(t * 401) + 10;
    const row = lerp(start, tip, h) + 31 * turn;
    // The rear lining follows the sides around to the nape.
    if (r < 0) {
      const piping = bell((v - 0.919) / 0.039);
      return [x, y, z, 891 + c * 161, 667 - 78 * h + 81 * t, 0, piping, 0.72 + 0.28 * h];
    }
    const contact = bell((Math.abs(x) - 0.141) / 0.039) * bell((y - 0.332) / 0.026);
    return [x, y, z, 892 + u, row, 0, 0, 1 - 0.61 * contact];
  });

  // Several gathers drawn into the same clasp, from the pinned back row
  // of the cape to the front of the clavicle. Ridges taper near the pin.
  for (const side of [-1, 1]) {
    shell(116, 56, (a, v) => {
      const c = Math.cos(a), r = Math.sin(a);
      const top = smooth(r, 0, 0.51);
      const pinch = smooth(v, 0.373, 0.984);
      const cap = Math.sqrt(Math.max(0.0001, 1 - Math.max(0, 1 - v / 0.172) ** 2));
      const phase = c * 11.6 + v * 2.17 + 1.17 * Math.sin(c * 4.1 + v * 3.47 + side);
      const crest = Math.sin(phase) - 0.27 * Math.cos(phase * 2.07);
      const cord = bell((c - 0.857 - 0.046 * Math.sin(7 * v)) / 0.045) * top;
      const fold = top * (1 - 0.82 * pinch) * (crest * 0.0056 + 0.0044 * Math.cos(phase * 0.414));
      const roll = smooth(v, 0.067, 0.44);
      const x = side * (0.149 + roll * 0.019 + cap * c * lerp(0.066 + 0.031 * roll, 0.024, pinch)
        - 0.022 * pinch);
      const sag = 0.025 * c * cap * (1 - pinch) * (1.22 - 0.59 * v);
      const y = lerp(0.326, 0.332, v) + 0.0186 * Math.sin(2.94 * v) - sag
        + cap * (r * lerp(0.037, 0.018, pinch) + fold) + 0.0022 * cord;
      const z = lerp(-0.093, 0.098, v) + fold * v;
      const inward = 0.5 + 0.5 * c;
      const px = 899 + side * (471 + 393 * inward);
      const light = (0.74 + 0.26 * top + fold * 10) * (1 - 0.84 * smooth(v, 0.823, 1));
      return [x, y, z, px, 97 + 104 * v + 6 * crest, -1, cord, light];
    }, side > 0);
    shell(72, 32, (a, v) => {
      const c = Math.cos(a), r = Math.sin(a);
      const radius = Math.max(0.002, v);
      const x = side * 0.146 + radius * c * 0.021;
      const y = 0.335 + radius * r * 0.0176;
      const bevel = bell((v - 0.844) / 0.052);
      const z = 0.105 - side * radius * c * 0.0048 + 0.003 * (1 - v ** 2) + 0.0007 * bevel
        - 0.008 * smooth(v, 0.881, 1);
      return [x, y, z, 338 + c * radius * 59 + 13 * r * radius, 344 - r * radius * 33, 1, 0.74 * bevel];
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
  geo.setAttribute('bound', new THREE.Float32BufferAttribute(finish, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
  const photo = texture(collarMap, uv()).rgb;
  const trim = attribute('bound', 'vec3');
  const type = trim.x;
  const pile = texture(velvet, vec2(abs(uv().x.sub(0.5)).mul(1.47).add(0.19), uv().y.mul(4.09))).rgb;
  const fabric = mix(photo, photo.mul(0.22).add(pile.mul(vec3(1.82, 1.94, 1.49))), type.negate().max(0));
  const detail = mix(fabric, vec3(0.54, 0.31, 0.111), trim.y);
  const brass = smoothstep(0.049, 0.196, detail.r.sub(detail.b)).max(type.max(0));
  const nap = n2(uv().mul(vec2(687, 432))).mul(0.164).add(0.946);
  const key = dot(normalWorld, vec3(0.53, 0.73, 0.49)).clamp(0, 1);
  const sunset = dot(normalWorld, vec3(-0.71, 0.47, 0.51)).clamp(0, 1);
  const edgeLight = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const incidence = dot(normalView, vec3(-0.37, 0.127, 0.917)).clamp(0, 1);
  const sheen = edgeLight.pow(4).mul(key.add(0.14)).mul(heat.mul(0.57).add(0.41));
  const polished = incidence.pow(82).mul(2.18).add(sunset.pow(27).mul(1.19)).add(key.pow(37).mul(0.97));
  const room = mix(vec3(0.39, 0.51, 0.76), vec3(1.19, 0.99, 0.825), key);
  const diffuse = detail.mul(room.add(sunset.mul(0.64))).mul(heat.mul(0.26).add(0.84));
  mat.colorNode = diffuse.add(vec3(1, 0.556, 0.219).mul(sheen.add(polished.mul(brass))))
    .add(vec3(0.018, 0.031, 0.066).mul(sunset.pow(4)).mul(brass.oneMinus())).mul(nap).mul(trim.z);
  return new THREE.Mesh(geo, mat);
}
