import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraProjectionMatrix, cross, dot, exp, float, length, mix,
  modelWorldMatrix, modelWorldMatrixInverse, normalLocal, positionGeometry, positionLocal, positionWorld, screenSize, smoothstep,
  vec3, vec4, vertexStage,
} from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { DEVICE } from '../../../engine/device';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { growthHeight, scalpSurface } from './scalp';

const { smoothstep: smooth, lerp } = THREE.MathUtils;

function fibreBuilder(steps: number) {
  const path = Array.from({ length: steps + 1 }, () => new THREE.Vector3());
  const tangent = new THREE.Vector3();
  const positions: number[] = [], directions: number[] = [], shape: number[] = [], index: number[] = [];

  function emit(width: number, tone: number) {
    const start = positions.length / 3;
    for (let l = 0; l <= steps; l++) {
      const t = l / steps, a = path[l];
      tangent.subVectors(path[Math.min(l + 1, steps)], path[Math.max(0, l - 1)]).normalize();
      const radius = width * (1 - 0.996 * smooth(t, 0.46, 1));
      for (const sign of [-1, 1]) {
        positions.push(0.001 * a.x, 0.001 * a.y, 0.001 * a.z);
        directions.push(tangent.x, tangent.y, tangent.z);
        shape.push(sign * radius * 0.001, tone, t, sign);
      }
      const idx = start + l * 2;
      if (l) index.push(idx - 2, idx, idx - 1, idx - 1, idx, idx + 1);
    }
  }
  function finish() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(directions, 3));
    geo.setAttribute('follicle', new THREE.Float32BufferAttribute(shape, 4));
    geo.setIndex(index);
    return geo;
  }
  return { path, steps, emit, finish };
}

function roots(skull: THREE.SphereGeometry) {
  const { sample } = scalpSurface(skull);
  const normal = new THREE.Vector3();
  const rand = mulberry32(7428);
  const jitter = (n: number) => n * (rand() * 2 - 1);
  const steps = DEVICE.handheld ? 7 : 12;
  const clusters = DEVICE.handheld ? 119 : 221;
  const { path, emit, finish } = fibreBuilder(steps);

  for (let i = 0; i < clusters; i++) {
    const theta = lerp(-1.57, 1.57, (i + rand()) / clusters);
    const side = Math.sign(theta), temple = smooth(Math.abs(theta), 0.653, 1.084);
    const part = smooth(theta, 0.29, 0.486);
    const y = growthHeight(theta) + jitter(4);
    // Short, damp clumps lean downwind at the part. Each breaks
    // into independent hairs at a slightly different distance.
    const drift = Math.sin(theta * 18 + Math.sin(theta * 7.3) * 1.8);
    const sweep = lerp(lerp(-0.334, 0.327, part) + 0.089 * drift, side * 0.362, temple)
      + jitter(0.083);
    const rise = lerp(23 + drift * 4.7, 12, temple) + jitter(7);
    const lift = rand() * 5 + 2.8;
    const wave = jitter(1.7);
    const count = 7 + Math.floor(rand() * 9);
    for (let n = 0; n < count; n++) {
      const baby = n <= 2;
      const back = rand() < 0.058;
      const angle = theta + jitter(0.017);
      const root = y + jitter(3.2) + (baby ? -1.78 : rand() * 13);
      const curl = wave + jitter(0.44), arc = sweep + jitter(baby ? 0.088 : 0.041);
      const length = (0.66 + rand() * 0.64) * (baby ? 0.39 : 1);
      const reach = rise + jitter(4);
      const phase = rand() * 6.28, bend = lift + jitter(2.44);
      const fly = jitter(baby ? 3.17 : 1.47);
      const width = (0.045 + 0.06 * rand()) * (baby ? 0.64 : 1) * lerp(0.91, 1, temple);
      const tone = (0.32 + rand() * 0.73) * lerp(0.743 + drift * 0.127, 1, temple);
      for (let l = 0; l <= steps; l++) {
        const t = l / steps, q = t * length, peak = Math.sin(Math.PI * t);
        const diagonal = arc * (1.216 - 0.348 * q + 0.071 * drift * peak);
        const s = angle + q * (lerp(diagonal, arc, temple) * (back ? -0.5 : 1) + 0.065 * curl * peak)
          + 0.009 * Math.sin(phase + q * 9.6);
        const py = root + q * (reach * (back ? -0.28 : 1) + 4.3 * curl * peak)
          + fly * Math.sin(q * 7.77 + phase);
        const p = sample(s, py, path[l]);
        const raised = -0.618 + Math.sin(t * 2.41) * bend * length
          + 0.75 * q * Math.sin(q * 6.07 + phase);
        p.addScaledVector(normal.copy(p).normalize(), raised);
      }
      emit(width, tone);
    }
  }
  // A damp sideburn grows down towards the tragus. Farther round,
  // the short hooks behind the ear stay on the skin when the longer
  // locks lift away. Lay the entire path on the curved skull.
  for (const sign of [-1, 1]) {
    const count = DEVICE.handheld ? 32 : 69;
    for (let i = 0; i < count; i++) {
      const along = (i + rand()) / count;
      const front = along < 0.63;
      const w = front ? along / 0.63 : (along - 0.63) / 0.37;
      const theta = sign * (front ? 1.029 + w * 0.267 : 1.821 + w * 1.236);
      const start = front ? 37 - 31 * w + jitter(4) : -4 - 28 * smooth(w, 0, 0.67) + jitter(7);
      const bend = jitter(front ? 0.049 : 0.087), phase = rand() * Math.PI * 2;
      const run = (front ? 18 + 5.7 * w : 22) + jitter(6);
      const size = 5 + Math.floor(6 * rand());
      for (let k = 0; k < size; k++) {
        const a = theta + jitter(0.019), h = start + jitter(3.2);
        const length = run * (0.473 + rand() * 0.627);
        const curl = bend + jitter(0.017);
        const out = 1.06 + rand() * (front ? 2.19 : 6.29);
        const wave = jitter(0.48) + phase;
        for (let l = 0; l <= steps; l++) {
          const t = l / steps, arc = t * (front ? 5.7 : 7.42) + wave;
          const s = a + sign * (t * (front ? 0.048 : 0.079) + curl * Math.sin(arc));
          const y = h - t * length + (front ? 1.75 : 3.65) * Math.cos(arc);
          const p = sample(s, y, path[l]);
          const distance = -0.618 + Math.sin(t * 2.53) * out * (1 + 0.29 * Math.sin(arc));
          p.addScaledVector(normal.copy(p).normalize(), distance);
        }
        emit(0.067 + 0.057 * rand(), 0.179 + 0.43 * rand());
      }
    }
  }
  // Lay short, damp waves over the two corners of the brow. The fine
  // ends fold down across the side of the forehead or escape above the
  // temple before the longer locks leave the surface.
  const groups = DEVICE.handheld ? 23 : 47;
  for (const sign of [-1, 1]) {
    for (let i = 0; i < groups; i++) {
      const along = (i + rand()) / groups;
      const theta = sign * (0.532 + 0.594 * along);
      const h = growthHeight(theta) + jitter(5.5) + 7.4;
      const fall = rand() < 0.28;
      const sweep = (fall ? -0.084 : 0.322) + jitter(0.124);
      const tall = fall ? -18 + jitter(8) : 11 - along * 21 + jitter(11);
      const bend = 5.3 + rand() * 10.1;
      const turning = jitter(0.051), crest = rand() * Math.PI;
      const count = 7 + Math.floor(12 * rand());
      for (let j = 0; j < count; j++) {
        const a = theta + jitter(0.017);
        const b = h + jitter(1.86), phase = crest + jitter(0.33);
        const size = 0.74 + 0.51 * rand();
        const curl = turning + jitter(0.014), rise = bend + jitter(2.07);
        for (let k = 0; k <= steps; k++) {
          const t = k / steps, q = t * size, wave = phase + 5.4 * q;
          const ang = a + sign * (q * sweep + curl * Math.sin(wave));
          const height = b + q * tall + (fall ? 3.17 : 5.64) * Math.sin(wave);
          const p = sample(ang, height, path[k]);
          const distance = -0.618 + Math.sin(t * (fall ? 2.86 : 2.163)) * rise * (fall ? 0.52 : 1)
            + q * (2.31 + 1.77 * Math.sin(wave));
          p.addScaledVector(normal.copy(p).normalize(), distance);
        }
        emit(0.071 + 0.063 * rand(), 0.23 + rand() * 0.57);
      }
    }
  }
  // Fine wet curls bridge the sideburn and beard. Grow them in small
  // groups with a shared turn, then vary the phase and the free end.
  for (const sign of [-1, 1]) {
    const count = DEVICE.handheld ? 31 : 64;
    for (let i = 0; i < count; i++) {
      const along = (i + rand()) / count, ear = smooth(along, 0.39, 0.86);
      const alpha = 1.003 + along * 0.327;
      const start = 27.1 - 38.7 * along + jitter(5.5);
      const down = 15 + 7.61 * ear + jitter(6.17);
      const sway = jitter(0.054), arc = 0.022 + rand() * 0.027;
      const period = 5.89 + 3.2 * rand(), phase = rand() * 6.28;
      const bundle = 4 + Math.floor(5.87 * rand());
      for (let k = 0; k < bundle; k++) {
        const a = alpha + jitter(0.014), h = start + jitter(2.07);
        const length = 0.65 + 0.64 * rand();
        const lift = 1.19 + 2.71 * rand();
        const advance = jitter(0.017) + sway;
        const initial = phase + jitter(0.37), amplitude = arc + jitter(0.009);
        for (let j = 0; j <= steps; j++) {
          const t = j / steps, q = t * length, wave = initial + q * period;
          const ang = a + q * advance + amplitude * Math.sin(wave);
          const height = h - down * q + 2.38 * Math.cos(wave);
          const p = sample(sign * ang, height, path[j]);
          const raised = -0.618 + Math.sin(t * 2.54) * lift * (1 + 0.24 * Math.sin(wave));
          p.addScaledVector(normal.copy(p).normalize(), raised);
        }
        emit(0.068 + 0.051 * rand(), 0.208 + 0.368 * rand());
      }
    }
  }
  return finish();
}

// The lowest ring of hair lies on the flexible skin below the occiput.
// Index the back-facing neck triangles by height so every filament inherits
// both the depth and the weights of the skin immediately under it.
function napeRoots(garment: THREE.BufferGeometry) {
  const pos = garment.attributes.cut, index = garment.index!.array;
  const weight = garment.attributes.skinWeight, bone = garment.attributes.skinIndex;
  const bands = Array.from({ length: 501 }, (): number[] => []);
  const mm = (z: number) => Math.floor(z * 1000);
  for (let k = 0; k < index.length; k += 3) {
    const i = index[k], j = index[k + 1], l = index[k + 2];
    if (pos.getY(i) < 0.372 || pos.getZ(i) > -0.007) continue;
    const a = mm(pos.getY(i)), b = mm(pos.getY(j)), c = mm(pos.getY(l));
    for (let y = Math.min(a, b, c); y <= Math.max(a, b, c); y++) bands[y].push(k);
  }
  const weights: number[] = [], bones: number[] = [];
  function sample(px: number, py: number, depth: number, p: THREE.Vector3) {
    const x = px * 0.001, y = py * 0.001;
    for (const k of bands[mm(y)]) {
      const i = index[k], j = index[k + 1], l = index[k + 2];
      const ax = pos.getX(i), ay = pos.getY(i);
      const u = pos.getX(j) - ax, v = pos.getY(j) - ay;
      const r = pos.getX(l) - ax, s = pos.getY(l) - ay;
      const det = u * s - v * r;
      if (Math.abs(det) < 1e-12) continue;
      const b = ((x - ax) * s - (y - ay) * r) / det;
      const c = ((y - ay) * u - (x - ax) * v) / det;
      const a = 1 - b - c;
      if (a < 0 || b < 0 || c < 0) continue;
      const z = a * pos.getZ(i) + b * pos.getZ(j) + c * pos.getZ(l);
      const w = a * weight.getW(i) + b * weight.getW(j) + c * weight.getW(l);
      for (let side = 0; side < 2; side++) {
        weights.push(1 - w, w, 0, 0);
        bones.push(bone.getX(i), bone.getW(i), 0, 0);
      }
      p.set(px, py, z * 1000 - depth);
      return true;
    }
    return false;
  }
  const { path, steps, emit, finish } = fibreBuilder(DEVICE.handheld ? 12 : 23);
  const rand = mulberry32(15647);
  const jitter = (n: number) => (rand() * 2 - 1) * n;
  // Keep the fine short growth against the skin. A second, sparser
  // row of heavier curls rolls over it and tapers just above the braid.
  const short = DEVICE.handheld ? 27 : 57;
  const count = short + (DEVICE.handheld ? 9 : 15);
  for (let i = 0; i < count; i++) {
    const drape = i >= short;
    const x = drape ? 73 * (i - short + rand()) / (count - short) - 42
      : 89 * (i + rand()) / short - 44.5;
    const h = 448.9 + 2.8 * Math.cos(x * 0.27) + jitter(4);
    const reach = drape ? 35 + rand() * 14 : 16 + (rand() ** 2) * 21 - 0.047 * Math.abs(x) + (i % 7 === 0 ? 9 : 0);
    const phase = rand() * 6.28, wave = (drape ? 9.79 : 6.72) + jitter(2.42);
    const sweep = drape ? 18 + jitter(14.4) : 6 + jitter(7.7);
    const arch = drape ? 6.41 + 5.38 * rand() : 2.96 + rand() * 4.42;
    const n = Math.floor((drape ? 7 : 4) + 8 * rand());
    for (let j = 0; j < n; j++) {
      const a = x + jitter(1.69), b = h + jitter(3.2);
      const curl = phase + jitter(0.276), size = reach * (1 + jitter(0.199));
      const rad = arch + jitter(1), bend = sweep + jitter(1.8);
      const start = bones.length;
      for (let k = 0; k <= steps; k++) {
        const t = k / steps, f = t * wave + curl;
        const u = a + t * bend + rad * Math.sin(f);
        const v = b - t * Math.min(size, b - 397) + (drape ? 3.73 : 2.41) * Math.cos(f);
        const rise = Math.sin(t * 2.241) * (drape ? 8.97 + 2.36 * Math.cos(f) : 3.86 + 1.588 * Math.cos(f));
        if (!sample(THREE.MathUtils.clamp(u, -54, 54), v, -0.67 + rise, path[k])) break;
      }
      // If the neckline is recut, drop an outlying filament as a whole.
      if (bones.length - start < 8 * (steps + 1)) {
        bones.length = weights.length = start;
        continue;
      }
      emit((drape ? 0.081 : 0.068) + 0.071 * rand(), 0.096 + 0.361 * rand());
    }
  }
  const geo = finish();
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  return geo;
}

/** Short fine hair growing directly out of the triangles of the forehead.
 * Its half-width is in metres. Below one sample per hair distribute the
 * same coverage over the footprint of a pixel. */
function hairlineMaterial(fx: FxScope, light: THREE.Node<'float'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
  }));
  const detail = attribute('follicle', 'vec4'), along = normalLocal;
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const side = cross(eye.sub(positionLocal), along).normalize();
  const footprint = length(eye.sub(positionLocal)).mul(1.89)
    .div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(screenSize.y));
  const half = abs(detail.x).max(footprint);
  mat.positionNode = positionLocal.add(side.mul(half).mul(detail.w));
  const opacity = vertexStage(abs(detail.x).div(half.max(0.000001)));
  const dir = vertexStage(modelWorldMatrix.mul(vec4(along, 0)).xyz.normalize());
  const view = cameraPosition.sub(positionWorld).normalize();
  const d = dot(view.add(vec3(-0.68, 0.51, -0.39)).normalize(), dir).add(detail.y.mul(0.27)).sub(0.13);
  const reflected = exp(d.mul(d).mul(-47)).mul(smoothstep(0.13, 0.86, detail.z));
  const dark = mix(vec3(0.012, 0.005, 0.003), vec3(0.289, 0.143, 0.047), detail.y.mul(detail.y));
  const soft = smoothstep(0.052, 0.105, abs(positionGeometry.x));
  const honey = vec3(0.724, 0.432, 0.227).mul(reflected).mul(soft.mul(0.65).add(0.35));
  const nape = smoothstep(0.233, 0.381, positionGeometry.y);
  const cheek = smoothstep(0.026, -0.007, positionGeometry.y).mul(soft);
  const fore = smoothstep(0.049, 0.092, positionGeometry.z).mul(smoothstep(0.039, 0.074, positionGeometry.y));
  mat.colorNode = dark.add(honey.mul(cheek.mul(-0.38).add(1))).mul(light.mul(0.46).add(0.734))
    .mul(nape.mul(-0.53).add(1)).mul(mix(1, 0.635, fore));
  mat.opacityNode = opacity.mul(smoothstep(1, 0.241, abs(detail.w))).mul(0.936).mul(mix(1, 0.809, fore));
  renews(mat, float(0.32));
  return mat;
}

export function addHairline(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, jacket: THREE.SkinnedMesh, light: THREE.Node<'float'>) {
  const mesh = new THREE.Mesh(roots(head.geometry), hairlineMaterial(fx, light));
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  head.add(mesh);
  const nape = new THREE.SkinnedMesh(napeRoots(jacket.geometry), hairlineMaterial(fx, light));
  nape.bind(jacket.skeleton, new THREE.Matrix4());
  // Draw on top of the opaque neck but behind the long, translucent
  // strands. Their depth writes otherwise chop the short hairs into dots.
  nape.renderOrder = -1;
  nape.frustumCulled = false;
  jacket.add(nape);
  return { mesh, nape };
}
