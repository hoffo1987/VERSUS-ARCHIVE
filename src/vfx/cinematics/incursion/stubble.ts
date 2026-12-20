import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, dot, mix, normalWorld, positionWorld, vec3,
} from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { DEVICE } from '../../../engine/device';
import { renews } from '../../../engine/Temporal';
import { trackExpression } from './poseHistory';
import type { FxScope } from '../../VFXManager';

const smooth = THREE.MathUtils.smoothstep;

// Short individual brow and beard fibres. The surface maps carry the
// very finest stubble. These tapered fibres catch the light beyond the
// silhouette and stay seated in a particular moving triangle of the jaw.
function follicles(source: THREE.BufferGeometry) {
  const pos = source.getAttribute('position'), uv = source.getAttribute('uv');
  const indices = source.index!;
  const random = mulberry32(72138);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const normal = new THREE.Vector3(), growth = new THREE.Vector3(), side = new THREE.Vector3();
  const maps = [pos, ...(source.morphAttributes.position ?? [])];
  const positions: number[][] = maps.map(() => []);
  const normals: number[] = [], fibres: number[] = [];
  const density = DEVICE.handheld ? 179000 : 552000;
  for (let i = 0; i < indices.count; i += 3) {
    const ia = indices.getX(i), ib = indices.getX(i + 1), ic = indices.getX(i + 2);
    const y = (1 - uv.getY(ia)) * 1254;
    if (y < 328 || (y > 449 && y < 593) || pos.getZ(ia) < 0.006 || pos.getY(ia) > 0.036) continue;
    const x = uv.getX(ia) * 1254 - 635, d = Math.abs(x), s = Math.sign(x);
    const brow = smooth(d, 24, 96) * (1 - smooth(d, 236, 307))
      * (1 - smooth(Math.abs(y - (435 - 0.161 * d)), 12, 39));
    const cheek = smooth(y, 861 - d * 0.79, 974 - d * 0.79) * smooth(d, 143, 254);
    const chin = smooth(y, 952 - 0.042 * d, 1024 - 0.134 * d);
    const moustache = smooth(y, 728 + 0.095 * d, 774 + 0.136 * d) * (1 - smooth(y, 791, 824))
      * (1 - smooth(d, 127, 176));
    const beard = Math.max(cheek, chin, moustache);
    if (brow + beard < 0.037) continue;
    a.fromBufferAttribute(pos, ia);
    b.fromBufferAttribute(pos, ib).sub(a);
    c.fromBufferAttribute(pos, ic).sub(a);
    normal.crossVectors(b, c);
    const area = 0.5 * normal.length();
    normal.normalize();
    const count = Math.floor(random() + area * density * (beard + brow * 1.37));
    for (let j = 0; j < count; j++) {
      const t = Math.sqrt(random());
      const wa = 1 - t, wb = t * random(), wc = t - wb;
      if (brow) {
        growth.set(s * (0.32 + d * 0.004), 0.742 - 0.0047 * d + 0.31 * (random() - 0.5), 0.05);
        growth.addScaledVector(normal, 0.29 - growth.dot(normal));
      } else {
        growth.set((random() - 0.5) * 0.648 + s * (0.29 - cheek * 0.37), -0.721, 0.09);
        growth.addScaledVector(normal, 0.35 + random() * 0.66 - growth.dot(normal));
      }
      growth.setLength((brow ? 0.00216 : 0.000673) * (0.71 + random() * 0.98));
      side.crossVectors(normal, growth).setLength((brow ? 0.000143 : 0.000114) * (0.76 + 0.49 * random()));
      // Same barycentric coordinates on every expression target.
      for (let k = 0; k < maps.length; k++) {
        const map = maps[k];
        const px = wa * map.getX(ia) + wb * map.getX(ib) + wc * map.getX(ic);
        const py = wa * map.getY(ia) + wb * map.getY(ib) + wc * map.getY(ic);
        const pz = wa * map.getZ(ia) + wb * map.getZ(ib) + wc * map.getZ(ic);
        positions[k].push(px - side.x, py - side.y, pz - side.z,
          px + side.x, py + side.y, pz + side.z, px + growth.x, py + growth.y, pz + growth.z);
      }
      const shade = random();
      for (let q = 0; q < 3; q++) {
        normals.push(normal.x, normal.y, normal.z);
        fibres.push(shade, brow, q === 2 ? 1 : 0);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions[0], 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('filament', new THREE.Float32BufferAttribute(fibres, 3));
  geo.morphAttributes.position = positions.slice(1).map(target => new THREE.Float32BufferAttribute(target, 3));
  return geo;
}

export function createStubble(fx: FxScope, head: THREE.Mesh, heat: THREE.Node<'float'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
  }));
  const fibre = attribute('filament', 'vec3').clamp(0, 1);
  const view = cameraPosition.sub(positionWorld).normalize();
  const rim = dot(normalWorld, view).abs().oneMinus().clamp(0, 1);
  const daylight = dot(normalWorld, vec3(-0.74, 0.572, 0.373)).mul(0.451).add(0.51);
  const tip = fibre.z.mul(0.47).add(0.59);
  const scatter = rim.pow(3.2).mul(heat.mul(0.26).add(0.21)).mul(daylight).add(daylight.mul(0.17));
  const amb = mix(vec3(0.009, 0.005, 0.004), vec3(0.159, 0.061, 0.024), fibre.x);
  const glint = scatter.mul(fibre.x.pow(4).mul(1.71).add(0.18)).mul(tip);
  mat.colorNode = amb.mul(fibre.y.mul(-0.7).add(1)).add(vec3(1, 0.68, 0.42).mul(glint));
  mat.opacityNode = rim.mul(0.18).add(0.328).add(fibre.y.mul(0.23));
  renews(mat, fibre.x.mul(0.32).add(0.19));
  const hairs = new THREE.Mesh(follicles(head.geometry), mat);
  hairs.morphTargetInfluences = head.morphTargetInfluences;
  trackExpression(fx, hairs, mat);
  hairs.frustumCulled = false;
  head.add(hairs);
  return hairs;
}
