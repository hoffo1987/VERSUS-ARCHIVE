import * as THREE from 'three/webgpu';
import {
  attribute, dot, mix, normalView, normalWorld, texture, uniform, uv, vec3,
} from 'three/tsl';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { dictionMap } from './atlas';
import { SHOT_TIME } from './blocking';
import { trackExpression } from './poseHistory';

const { smoothstep: smooth } = THREE.MathUtils;
const bell = (x: number) => Math.exp(-x * x);

// Unzip one short arc of the sphere. The lip corners still share vertices
// with both cheeks. The two free edges meet exactly in the closed poses.
export function splitLips(head: THREE.SphereGeometry) {
  const pitch = head.parameters.widthSegments + 1;
  const row = 92 * pitch, first = row + 32, last = row + 52;
  const original = head.attributes.position.count;
  for (const key of ['position', 'uv']) {
    const src = head.getAttribute(key);
    const n = src.itemSize;
    const out = new Float32Array((original + last - first + 1) * n);
    out.set(src.array);
    out.set(src.array.slice(first * n, (last + 1) * n), original * n);
    head.setAttribute(key, new THREE.BufferAttribute(out, n));
  }
  const index = head.index!.array;
  for (let i = 0; i < index.length; i += 3) {
    if (Math.max(index[i], index[i + 1], index[i + 2]) < row + pitch) continue;
    for (let j = i; j < i + 3; j++) if (index[j] >= first && index[j] <= last) {
      index[j] = original + index[j] - first;
    }
  }
  return original;
}

// Pixel coordinates in the 1254 px closed-mouth study, from left to right.
// Two shallow peaks turn up at the base of the philtrum.
export function seamHeight(x: number) {
  return 871 - 4.1 * bell((Math.abs(x - 7) - 57) / 33) + 2.1 * bell((x + 124) / 28);
}

// Keep the maxillary arch rigid. Only the bottom incisors move with
// the jaw. The tongue and oral vault sit further back. Their
// relief and shading remain visible through the changing lip aperture.
function oralCavity() {
  const pos: number[] = [], fold: number[] = [], tongue: number[] = [];
  const maps: number[] = [], occlusion: number[] = [], triangles: number[] = [];
  function panel(w: number, h: number, sample: (x: number, y: number) => void) {
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
      const k = pos.length / 3;
      sample(i * 2 / w - 1, j / h);
      if (i * j) triangles.push(k - w - 2, k - w - 1, k, k, k - 1, k - w - 2);
    }
  }
  function point(x: number, y: number, z: number, u: number, v: number,
    enamel: number, shade: number, jaw: number, lift: number) {
    pos.push(x * 0.001, y * 0.001, z * 0.001);
    fold.push(0.001 * x, 0.001 * (y - jaw * 13.6), 0.001 * (z - jaw * 3.06));
    tongue.push(0.001 * x, 0.001 * (y + lift * 6.1), 0.001 * (z + lift * 1.64));
    maps.push(u / 1448, 1 - v / 1086);
    occlusion.push(enamel, shade);
  }
  // Oral vault. Under the curve of the cheek it returns into the head.
  panel(42, 24, (s, t) => {
    point(s * 37, -106 + t * 43, 82 - s * s * 12,
      1093 + 102 * s, 837 - 44 * t, 0, 0.0071, 0, 0);
  });
  // Tongue blade, seen briefly at the alveolar stops.
  panel(52, 23, (s, t) => {
    const y = -100 + 13.94 * t - s * s * 3.2;
    const z = 101.91 - 4.41 * (t - 0.81) ** 2 - 14 * s * s - 0.47 * bell(s * 19);
    const ao = 0.29 + 0.41 * bell((t - 0.83) / 0.19);
    point(s * 22, y, z, 371 + 94 * s, 823 - 26 * t, 0, ao, 0.151, 0.59 + 0.23 * t);
  });
  for (const side of [-1, 1]) for (const upper of [true, false]) {
    const widths = upper ? [9.56, 7.83, 7.62, 7.31] : [6.64, 6.33, 7.05, 7.42];
    let x0 = upper ? -0.024 : 0.091;
    widths.forEach((width, i) => {
      // The incisors overlap vertically at rest. The lower teeth sit
      // behind the upper arch and fall into its shadow on contact.
      const edgeY = (upper ? -84.38 : -79.622) + i * (upper ? 0.69 : -0.39);
      panel(16, 13, (s, t) => {
        const height = upper ? t : 1 - t;
        const lip = bell(height / 0.087);
        const edge = Math.pow(s, 6);
        const local = 0.5 + s * (0.506 - lip * 0.057 - 0.017 * height);
        const offset = side > 0 ? local : 1 - local;
        const r = x0 + width * offset;
        const x = side * r + 0.63;
        const y = edgeY + (9.74 * height + lip * (0.63 * edge + 0.151 * s * side) + 0.096 * side) * (upper ? 1 : -1);
        const z = (upper ? 109.9 : 106.2) - 0.0158 * r * r - 0.602 * s * s - 0.417 * edge
          - 0.831 * lip - 1.12 * height * height;
        const shade = (1 - 0.52 * height - 0.143 * edge) * (upper ? 1 : 0.472)
          * (1 - smooth(r, 11.1, 29.5) * 0.869);
        const u = (i === 0 ? 2 + 46 * offset : 57 + 29 * offset) * side;
        point(x, y, z, 1095 + u, 787 - 21 * height - (i ? 7 : 0), 1, shade, upper ? 0 : 1, 0);
      });
      x0 += width;
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(maps, 2));
  geometry.setAttribute('enamel', new THREE.Float32BufferAttribute(occlusion, 2));
  geometry.morphAttributes.position = [fold, tongue].map(array => new THREE.Float32BufferAttribute(array, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}


// Separate the tongue contacts in "tut-ti" and anticipate the lip
// rounding in "due". The lower incisors track the same opening as the chin.
export function createDiction(fx: FxScope, head: THREE.Mesh, fire: THREE.Node<'float'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const detail = attribute('enamel', 'vec2');
  const studio = texture(dictionMap, uv()).rgb;
  const light = uniform(0);
  const day = dot(normalWorld, vec3(0.71, 0.53, 0.45)).mul(0.53).add(0.51);
  const reflection = dot(normalView, vec3(-0.25, 0.32, 0.913)).clamp(0, 1).pow(38);
  const scatter = mix(vec3(0.956, 0.631, 0.591), vec3(1.12, 1.203, 1.31), detail.x);
  const gleam = vec3(0.051, 0.034, 0.021).mul(reflection).mul(detail.x.mul(0.71).add(0.29));
  const hue = studio.mul(scatter).mul(day.mul(0.59).add(0.537)).add(gleam);
  mat.colorNode = hue.mul(detail.y).mul(light).mul(fire.mul(0.429).add(0.884));
  renews(mat, fire.mul(0.32).add(0.41));
  const mouth = new THREE.Mesh(oralCavity(), mat);
  trackExpression(fx, mouth, mat);
  head.add(mouth);
  mouth.frustumCulled = false;
  const { FIST, STREET, EYES, IGNITION, OPEN } = SHOT_TIME;
  const visible = uniform(0);
  return { visible, update(time: number) {
    const active = time < FIST || (time >= EYES && time < OPEN);
    visible.value = Number(active);
    mouth.visible = active;
    const pulse = (centre: number, span: number) => bell((time - IGNITION - centre) / span);
    const tongue = pulse(-0.629, 0.074) + pulse(-0.336, 0.084) + pulse(0.037, 0.077);
    const round = 0.873 * pulse(-0.501, 0.113) + 0.968 * pulse(0.165, 0.119);
    const line = smooth(time, IGNITION - 1.01, IGNITION - 0.63) * (1 - smooth(time, IGNITION + 0.57, IGNITION + 0.92));
    const speech = 0.14 + 0.106 * tongue + 0.126 * round + 0.199 * pulse(-0.166, 0.123)
      + 0.518 * pulse(0.427, 0.168);
    const inhale = smooth(time, STREET + 0.66, FIST - 0.863) * (0.287 + 0.163 * bell((time - FIST + 0.626) / 0.43));
    const jaw = active ? THREE.MathUtils.lerp(inhale, speech, line) : 0;
    light.value = (0.393 + 0.766 * jaw) * (1 - 0.967 * round);
    mouth.morphTargetInfluences![0] = jaw;
    mouth.morphTargetInfluences![1] = tongue;
    const pose = head.morphTargetInfluences!;
    pose[0] = jaw;
    pose[2] = round;
    pose[6] = round * jaw;
  } };
}
