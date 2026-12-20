import * as THREE from 'three/webgpu';
import {
  abs, attribute, dot, mix, normalView, normalWorld, positionViewDirection,
  smoothstep, texture, uv, vec2, vec3,
} from 'three/tsl';
import { n2 } from '../../../engine/noise';
import type { FxScope } from '../../VFXManager';
import { collarMap, velvet } from './atlas';

type Point = [x: number, y: number, z: number, u: number, v: number, metal: number];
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
  const pos: number[] = [], st: number[] = [], plate: number[] = [], idx: number[] = [];
  function shell(cols: number, rows: number, sample: (a: number, v: number) => Point, flip = false) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < cols; i++) {
        const [x, y, z, p, q, metal] = sample(tau * i / cols, j / rows);
        const k = pos.length / 3, n = i + 1 === cols ? k + 1 - cols : k + 1;
        pos.push(x, y, z);
        st.push(p / 1774, 1 - q / 887);
        plate.push(metal);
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
    const raised = 0.0026 * bell((v - 0.92) / 0.024) - 0.0016 * bell((v - 0.78) / 0.039);
    const depth = lerp(breast, neck, h ** 0.66) + raised - 0.004 * turn + 0.005 * bell(v / 0.053);
    const z = Math.sign(r) * Math.abs(r) ** (0.68 + h * 0.26) * depth;
    const u = c * lerp(543, 401, h);
    const start = 798 - 322 * t ** 0.82;
    const tip = edge(t * 401) + 10;
    const row = lerp(start, tip, h) + 31 * turn;
    // The rear lining follows the sides around to the nape.
    return [x, y, z, 892 + u, r < 0 ? 595 - 193 * t : row, 0];
  });

  // Several gathers drawn into the same clasp, from the pinned back row
  // of the cape to the front of the clavicle. Ridges taper near the pin.
  for (const side of [-1, 1]) {
    shell(88, 52, (a, v) => {
      const c = Math.cos(a), r = Math.sin(a);
      const top = smooth(r, 0, 0.51);
      const pinch = smooth(v, 0.42, 0.992);
      const cap = Math.sqrt(Math.max(0.0001, 1 - Math.max(0, 1 - v / 0.236) ** 2));
      const phase = c * 11.6 + v * 3.4 + 0.87 * Math.sin(c * 3 + v * 2.67 + side);
      const crest = Math.sin(phase) - 0.27 * Math.cos(phase * 2.13);
      const fold = top * (1 - 0.82 * pinch) * (crest * 0.006 + 0.008 * Math.cos(phase * 0.414));
      const x = side * (0.18 + cap * c * lerp(0.123, 0.026, pinch) - 0.034 * v);
      const y = lerp(0.32, 0.332, v) + 0.015 * Math.sin(2.94 * v) - 0.018 * c * cap * (1 - pinch)
        + cap * (r * lerp(0.051, 0.018, pinch) + fold);
      const z = lerp(-0.175, 0.096, v) + fold * v;
      const inward = 0.5 + 0.5 * c;
      const px = 899 + side * (471 + 393 * inward);
      return [x, y, z, px, 125 + 146 * v + 10 * crest, -1];
    }, side > 0);
    shell(56, 22, (a, v) => {
      const c = Math.cos(a), r = Math.sin(a);
      const radius = Math.max(0.002, v);
      const x = side * 0.146 + radius * c * 0.021;
      const y = 0.335 + radius * r * 0.0176;
      const z = 0.102 - side * radius * c * 0.0039 + 0.0016 * (1 - v ** 2)
        - 0.009 * smooth(v, 0.873, 1);
      return [x, y, z, 337 + c * radius * 66, 346 - r * radius * 47, 1];
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
  geo.setAttribute('bound', new THREE.Float32BufferAttribute(plate, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
  const photo = texture(collarMap, uv()).rgb;
  const type = attribute('bound', 'float');
  const pile = texture(velvet, vec2(abs(uv().x.sub(0.5)).mul(1.47).add(0.19), uv().y.mul(4.09))).rgb;
  const detail = mix(photo, photo.mul(0.361).add(pile.mul(1.28)), type.negate().max(0));
  const brass = smoothstep(0.049, 0.196, detail.r.sub(detail.b)).max(type.max(0));
  const nap = n2(uv().mul(vec2(687, 432))).mul(0.164).add(0.946);
  const key = dot(normalWorld, vec3(0.53, 0.73, 0.49)).clamp(0, 1);
  const sunset = dot(normalWorld, vec3(-0.71, 0.47, 0.51)).clamp(0, 1);
  const edgeLight = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const incidence = dot(normalView, vec3(-0.37, 0.127, 0.917)).clamp(0, 1);
  const sheen = edgeLight.pow(4).mul(key.add(0.14)).mul(heat.mul(0.57).add(0.41));
  const polished = incidence.pow(178).mul(1.97).add(sunset.pow(27).mul(1.19)).add(key.pow(37).mul(0.97));
  const room = mix(vec3(0.39, 0.51, 0.76), vec3(1.19, 0.99, 0.825), key);
  const diffuse = detail.mul(room.add(sunset.mul(0.64))).mul(heat.mul(0.26).add(0.84));
  mat.colorNode = diffuse.add(vec3(1, 0.556, 0.219).mul(sheen.add(polished.mul(brass))))
    .add(vec3(0.018, 0.031, 0.066).mul(sunset.pow(4)).mul(brass.oneMinus())).mul(nap);
  return new THREE.Mesh(geo, mat);
}
