import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, dot, mix, normalWorld, positionLocal, positionWorld, smoothstep, vec3,
} from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { DEVICE } from '../../../engine/device';
import { renews } from '../../../engine/Temporal';
import { skinPoint } from './cranium';
import { trackExpression } from './poseHistory';
import type { FxScope } from '../../VFXManager';

const smooth = THREE.MathUtils.smoothstep;

// Short individual brow and beard fibres. The surface maps carry the
// very finest stubble. These tapered fibres catch the light beyond the
// silhouette and stay seated in a particular moving triangle of the jaw.
function follicles(source: THREE.SphereGeometry) {
  const pos = source.getAttribute('position'), uv = source.getAttribute('uv');
  const indices = source.index!;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const normal = new THREE.Vector3(), growth = new THREE.Vector3(), side = new THREE.Vector3();
  const maps = [pos, ...(source.morphAttributes.position ?? [])];
  const steps = DEVICE.handheld ? 4 : 7;
  const density = DEVICE.handheld ? 206000 : 794000;
  // Replay the seeded placements to size the shared topology exactly.
  // Eight expression targets plus the rest pose otherwise need millions
  // of temporary JS numbers, and another copy when sent to the GPU.
  let vertex = 0, index = 0;
  plant(false);
  const buffer = () => new THREE.BufferAttribute(new Float32Array(vertex * 3), 3);
  const positions = maps.map(buffer);
  const normals = buffer(), fibres = buffer();
  const triangles = vertex > 65535 ? new Uint32Array(index) : new Uint16Array(index);
  vertex = index = 0;

  // Each brow hair starts inside one face triangle, curves over the
  // orbital ridge and lies back down on the skin. Locate the whole
  // arc in rest UVs so it crumples with the glabella and the lids.
  const curl = mulberry32(8427);
  const surface = source.attributes.normal;
  const arcNormal = new THREE.Vector3(), local = new THREE.Vector3(), along = new THREE.Vector3();
  function arch(x: number, y: number, density: number) {
    const sign = Math.sign(x - 635), d = Math.abs(x - 635);
    const outer = smooth(d, 52, 248);
    const length = 0.66 + 0.81 * curl();
    const rise = (22.5 - 17.1 * outer + (curl() - 0.5) * 16.4) * length;
    const run = (13.4 + 19.2 * smooth(d, 38, 158) + (curl() - 0.5) * 7) * length;
    const wave = 2.12 + 6.37 * curl(), reach = (1.26 + curl() * 1.63) * (1.053 - 0.56 * outer);
    const bend = 0.856 + curl() * 0.54;
    const width = (0.00006 + 0.000041 * curl()) * (1.16 - outer * 0.19);
    const tone = 0.057 + 0.94 * curl();
    for (let j = 0; j <= steps; j++) {
      const t = j / steps, q = t * t, i = vertex;
      const shape = t * (1 - t);
      const px = x + sign * (run * t - wave * shape);
      const py = y - rise * t - 2.84 * wave * shape;
      const { i0, i1, i2, w0, w1, w2 } = skinPoint(source, px, py);
      arcNormal.fromBufferAttribute(surface, i0).multiplyScalar(w0)
        .addScaledVector(local.fromBufferAttribute(surface, i1), w1)
        .addScaledVector(local.fromBufferAttribute(surface, i2), w2).normalize();
      along.set(sign * (run - wave * (1 - 2 * t)), rise + 2.84 * wave * (1 - 2 * t), 0);
      side.crossVectors(arcNormal, along).setLength(width * (1 - 0.924 * q));
      const height = 0.001 * (-0.124 + reach * Math.sin(t * bend * 1.946));
      for (let k = 0; k < maps.length; k++) {
        const map = maps[k];
        const cx = w0 * map.getX(i0) + w1 * map.getX(i1) + w2 * map.getX(i2) + arcNormal.x * height;
        const cy = w0 * map.getY(i0) + w1 * map.getY(i1) + w2 * map.getY(i2) + arcNormal.y * height;
        const cz = w0 * map.getZ(i0) + w1 * map.getZ(i1) + w2 * map.getZ(i2) + arcNormal.z * height;
        positions[k].setXYZ(i, cx - side.x, cy - side.y, cz - side.z);
        positions[k].setXYZ(i + 1, cx + side.x, cy + side.y, cz + side.z);
      }
      for (let k = 0; k < 2; k++) {
        normals.setXYZ(vertex, arcNormal.x, arcNormal.y, arcNormal.z);
        fibres.setXYZ(vertex++, tone, density, t);
      }
      if (j) {
        triangles[index++] = i - 2; triangles[index++] = i; triangles[index++] = i - 1;
        triangles[index++] = i - 1; triangles[index++] = i; triangles[index++] = i + 1;
      }
    }
  }

  function plant(write: boolean) {
    const random = mulberry32(72138);
    for (let i = 0; i < indices.count; i += 3) {
      const ia = indices.getX(i), ib = indices.getX(i + 1), ic = indices.getX(i + 2);
      const y = (1 - uv.getY(ia)) * 1254;
      if (y < 328 || (y > 449 && y < 593) || pos.getZ(ia) < 0.006 || pos.getY(ia) > 0.036) continue;
      const x = uv.getX(ia) * 1254 - 635, d = Math.abs(x), s = Math.sign(x);
      const ridge = 434 - 32 * smooth(d, 106, 269) - 0.048 * Math.max(0, d - 231);
      const brow = smooth(d, 31, 82) * (1 - smooth(d, 238, 302))
        * (1 - smooth(Math.abs(y - ridge), 8.67, 25.8));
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
      const count = Math.floor(random() + area * density * (beard + brow * 1.763));
      for (let j = 0; j < count; j++) {
        const t = Math.sqrt(random());
        const wa = 1 - t, wb = t * random(), wc = t - wb;
        if (brow) {
          if (!write) { vertex += (steps + 1) * 2; index += steps * 6; continue; }
          const px = wa * uv.getX(ia) + wb * uv.getX(ib) + wc * uv.getX(ic);
          const py = wa * uv.getY(ia) + wb * uv.getY(ib) + wc * uv.getY(ic);
          arch(px * 1254, (1 - py) * 1254, brow);
          continue;
        }
        const lean = random(), strength = random(), length = random(), width = random(), shade = random();
        if (!write) { vertex += 3; index += 3; continue; }
        growth.set((lean - 0.5) * 0.648 + s * (0.29 - cheek * 0.37), -0.721, 0.09);
        growth.addScaledVector(normal, 0.35 + strength * 0.66 - growth.dot(normal));
        growth.setLength(0.00136 * (0.71 + length * 0.98));
        side.crossVectors(normal, growth).setLength(0.000168 * (0.76 + 0.49 * width));
        triangles[index++] = vertex;
        triangles[index++] = vertex + 1;
        triangles[index++] = vertex + 2;
        // Same barycentric coordinates on every expression target.
        for (let k = 0; k < maps.length; k++) {
          const map = maps[k];
          const px = wa * map.getX(ia) + wb * map.getX(ib) + wc * map.getX(ic);
          const py = wa * map.getY(ia) + wb * map.getY(ib) + wc * map.getY(ic);
          const pz = wa * map.getZ(ia) + wb * map.getZ(ib) + wc * map.getZ(ic);
          positions[k].setXYZ(vertex, px - side.x, py - side.y, pz - side.z);
          positions[k].setXYZ(vertex + 1, px + side.x, py + side.y, pz + side.z);
          positions[k].setXYZ(vertex + 2, px + growth.x, py + growth.y, pz + growth.z);
        }
        for (let q = 0; q < 3; q++) {
          normals.setXYZ(vertex, normal.x, normal.y, normal.z);
          fibres.setXYZ(vertex++, shade, brow, q === 2 ? 1 : 0);
        }
      }
    }
  }

  plant(true);
  const geo = new THREE.BufferGeometry();
  geo.setIndex(new THREE.BufferAttribute(triangles, 1));
  geo.setAttribute('position', positions[0]);
  geo.setAttribute('normal', normals);
  geo.setAttribute('filament', fibres);
  geo.morphAttributes.position = positions.slice(1);
  return geo;
}

export function createStubble(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, heat: THREE.Node<'float'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true, fog: false,
  }));
  const fibre = attribute('filament', 'vec3').clamp(0, 1);
  const view = cameraPosition.sub(positionWorld).normalize();
  const rim = dot(normalWorld, view).abs().oneMinus().clamp(0, 1);
  const daylight = dot(normalWorld, vec3(-0.74, 0.572, 0.373)).mul(0.451).add(0.51);
  const tip = fibre.z.mul(0.47).add(0.59);
  const scatter = rim.pow(3.2).mul(heat.mul(0.26).add(0.37)).mul(daylight.add(0.29)).add(daylight.mul(0.17));
  const amb = mix(vec3(0.009, 0.005, 0.004), vec3(0.091, 0.048, 0.027), fibre.x);
  // Only tips that face the opening can pick up the grazing sun.
  const shelter = smoothstep(-0.067, -0.11, positionLocal.y)
    .mul(smoothstep(0.129, 0.035, positionLocal.z)).mul(0.756).clamp(0, 1);
  const glint = scatter.mul(shelter.mul(-0.94).add(1)).mul(fibre.x.pow(4).mul(1.49).add(0.064)).mul(tip);
  mat.colorNode = amb.mul(fibre.y.mul(-0.454).add(1)).add(vec3(1, 0.68, 0.42).mul(glint));
  mat.opacityNode = rim.mul(0.193).add(0.584).sub(fibre.y.mul(-0.113)).mul(fibre.z.mul(-0.49).add(1)).mul(shelter.mul(-0.27).add(1));
  renews(mat, fibre.x.mul(0.32).add(0.19));
  const hairs = new THREE.Mesh(follicles(head.geometry), mat);
  hairs.morphTargetInfluences = head.morphTargetInfluences;
  trackExpression(fx, hairs, mat);
  hairs.frustumCulled = false;
  head.add(hairs);
  return hairs;
}
