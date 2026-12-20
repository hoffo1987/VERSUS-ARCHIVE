import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cameraProjectionMatrix, cross, dot, exp, float, length, mix,
  modelWorldMatrix, modelWorldMatrixInverse, positionGeometry, positionWorld, screenSize, smoothstep,
  vec3, vec4, vertexStage,
} from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { DEVICE } from '../../../engine/device';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { growthHeight, scalpSurface } from './scalp';

const { smoothstep: smooth, lerp } = THREE.MathUtils;

function roots(skull: THREE.SphereGeometry) {
  const { sample } = scalpSurface(skull);
  const rand = mulberry32(7428);
  const jitter = (n: number) => n * (rand() * 2 - 1);
  const steps = DEVICE.handheld ? 7 : 12;
  const clusters = DEVICE.handheld ? 119 : 221;
  const path = Array.from({ length: steps + 1 }, () => new THREE.Vector3());
  const tangent = new THREE.Vector3(), normal = new THREE.Vector3();
  const positions: number[] = [], directions: number[] = [], shape: number[] = [], index: number[] = [];

  for (let i = 0; i < clusters; i++) {
    const theta = lerp(-1.57, 1.57, (i + rand()) / clusters);
    const side = Math.sign(theta), temple = smooth(Math.abs(theta), 0.653, 1.084);
    const part = smooth(theta, 0.29, 0.486);
    const y = growthHeight(theta) + jitter(4);
    const sweep = lerp(lerp(-0.15, 0.187, part), side * 0.362, temple) + jitter(0.071);
    const rise = lerp(28, 12, temple) + jitter(7);
    const lift = rand() * 5 + 2.8;
    const wave = jitter(1.7);
    const count = 7 + Math.floor(rand() * 9);
    for (let n = 0; n < count; n++) {
      const baby = n <= 2;
      const back = rand() < 0.058;
      const angle = theta + jitter(0.023);
      const root = y + jitter(3.2) + (baby ? -1.78 : rand() * 13);
      const curl = wave + jitter(0.44), arc = sweep + jitter(baby ? 0.088 : 0.041);
      const length = (0.66 + rand() * 0.64) * (baby ? 0.39 : 1);
      const reach = rise + jitter(4);
      const phase = rand() * 6.28, bend = lift + jitter(2.44);
      const fly = jitter(baby ? 3.17 : 1.47);
      const width = (0.045 + 0.06 * rand()) * (baby ? 0.71 : 1);
      const tone = 0.32 + rand() * 0.73;
      const start = positions.length / 3;
      for (let l = 0; l <= steps; l++) {
        const t = l / steps, q = t * length, peak = Math.sin(Math.PI * t);
        const s = angle + q * (arc * (back ? -0.5 : 1) + 0.046 * curl * peak)
          + 0.009 * Math.sin(phase + q * 9.6);
        const py = root + q * (reach * (back ? -0.28 : 1) + 4.3 * curl * peak)
          + fly * Math.sin(q * 7.77 + phase);
        const p = sample(s, py, path[l]);
        const raised = -0.618 + Math.sin(t * 2.41) * bend * length
          + 0.75 * q * Math.sin(q * 6.07 + phase);
        p.addScaledVector(normal.copy(p).normalize(), raised);
      }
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
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(directions, 3));
  geo.setAttribute('follicle', new THREE.Float32BufferAttribute(shape, 4));
  geo.setIndex(index);
  return geo;
}

/** Short fine hair growing directly out of the triangles of the forehead.
 * Its half-width is in metres. Below one sample per hair distribute the
 * same coverage over the footprint of a pixel. */
export function addHairline(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, light: THREE.Node<'float'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
  }));
  const detail = attribute('follicle', 'vec4'), along = attribute('normal', 'vec3');
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const side = cross(eye.sub(positionGeometry), along).normalize();
  const footprint = length(eye.sub(positionGeometry)).mul(1.89)
    .div(cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(screenSize.y));
  const half = abs(detail.x).max(footprint);
  mat.positionNode = positionGeometry.add(side.mul(half).mul(detail.w));
  const opacity = vertexStage(abs(detail.x).div(half.max(0.000001)));
  const dir = vertexStage(modelWorldMatrix.mul(vec4(along, 0)).xyz.normalize());
  const view = cameraPosition.sub(positionWorld).normalize();
  const d = dot(view.add(vec3(-0.68, 0.51, -0.39)).normalize(), dir).add(detail.y.mul(0.27)).sub(0.13);
  const reflected = exp(d.mul(d).mul(-47)).mul(smoothstep(0.13, 0.86, detail.z));
  const dark = mix(vec3(0.012, 0.005, 0.003), vec3(0.157, 0.063, 0.017), detail.y.mul(detail.y));
  const soft = smoothstep(0.052, 0.105, abs(positionGeometry.x));
  const honey = vec3(0.64, 0.333, 0.127).mul(reflected).mul(soft.mul(0.86).add(0.14));
  mat.colorNode = dark.add(honey).mul(light.mul(0.46).add(0.734));
  mat.opacityNode = opacity.mul(smoothstep(1, 0.241, abs(detail.w))).mul(0.936);
  renews(mat, float(0.32));
  const mesh = new THREE.Mesh(roots(head.geometry), mat);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  head.add(mesh);
  return mesh;
}
