import * as THREE from 'three/webgpu';
import { castingPart } from './casting';
import { boundDraw } from './drawBounds';
import { abs, attribute, color, exp, float, max, normalWorld, positionWorld, smoothstep } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { andoConcreteMaterial } from './materials';
import { VAULT } from './vault';

type Level = THREE.UniformNode<'float', number>;
const iron = '#2B2927', black = '#13151B', brass = '#A07C54', edge = '#EDC385', ivory = '#FFE0B4';
const ceiling = 18.21;
const beams = [-13.5, -7.8, -2, 3.8, 9.5, 15.3, 21.1, 26.9];

/** A thin horizontal volume can sit several units above the top of the frame.
 * The bounding sphere of a hall-wide draw would submit it at almost any angle. */
function overhead(group: THREE.Group, name: string, mesh: THREE.Mesh): void {
  mesh.name = name;
  mesh.matrixAutoUpdate = false;
  boundDraw(mesh);
  group.add(mesh);
}

function joined(parts: THREE.BufferGeometry[], material: THREE.Material): THREE.Mesh {
  const geo = mergeGeometries(parts)!;
  for (const piece of parts) piece.dispose();
  return new THREE.Mesh(geo, material);
}

/** A culling box as wide as the building can straddle the camera while entirely
 * above the lens. Project world up into camera space to find the steepest ray
 * of the rectangular frustum, including lens shift, tilt and roll. */
export class Roof extends THREE.Group {
  readonly ceiling = new THREE.Group();
  private readonly cameraUp = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();

  update(camera: THREE.PerspectiveCamera): void {
    // The portrait match cameras fly above the actual roof.
    this.visible = camera.position.y < 16.5;
    if (!this.visible) return;
    const axis = this.cameraUp.set(0, 1, 0).applyQuaternion(this.inverse.copy(camera.quaternion).invert());
    const p = camera.projectionMatrix.elements;
    const top = (Math.abs(axis.x) + axis.x * p[8]) / p[0] + (Math.abs(axis.y) + axis.y * p[9]) / p[5];
    this.ceiling.visible = top > axis.z;
  }
}

/** Transverse beams, deep edge coves, a gallery above each bank of drawers, and
 * the central suspension. All dimensions below are in world coordinates. */
export function roof(level: Level): Roof {
  const group = new Roof();
  group.name = 'upper-gallery';
  group.matrixAutoUpdate = false;
  group.add(group.ceiling);
  group.ceiling.matrixAutoUpdate = false;
  const stone: THREE.BufferGeometry[] = [];
  const top: THREE.BufferGeometry[] = [];
  const lower: THREE.BufferGeometry[] = [];
  const length = VAULT.entry - VAULT.back;
  const mid = (VAULT.entry + VAULT.back) * 0.5;
  const masonry = (w: number, h: number, d: number, x: number, y: number, z: number) =>
    stone.push(new THREE.BoxGeometry(w, h, d).translate(x, y, z));
  const finish = (g: THREE.BufferGeometry, x: number, y: number, z: number, hex: string, gain: number) => {
    (y < 14 ? lower : top).push(castingPart(g, hex, gain).translate(x, y, z));
  };
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: string, gain: number) =>
    finish(new THREE.BoxGeometry(w, h, d), x, y, z, hex, gain);

  masonry(51.5, 0.57, length + 0.21, 0, ceiling + 0.285, mid);
  for (const z of beams) masonry(51.16, 1.57, 1.5, 0, 17.435, z);
  for (const s of [-1, 1]) masonry(1.11, 0.88, length, s * 10.5, 17.782, mid);
  const p = positionWorld;
  const x = abs(p.x);
  const warm = color('#FFD096');
  const cool = color('#BBD1EF');
  const step = x.div(7.21);
  const axis = step.sub(step.round()).mul(7.21);
  const strip = exp(axis.div(2.06).pow2().negate());
  const face = abs(normalWorld.z);
  const cap = exp(abs(p.y.sub(17.69)).mul(-1.94));
  const light = strip.mul(2.17).add(0.52).mul(face.mul(0.86).add(0.28)).mul(cap);
  const concrete = andoConcreteMaterial('#68645C');
  concrete.name = 'roof:formwork';
  concrete.emissiveNode = (concrete.colorNode as THREE.Node<'vec3'>).mul(warm.mul(light).add(cool.mul(0.128))).mul(level);
  overhead(group.ceiling, 'crossbeams', joined(stone, concrete));

  // One steel strip is repeated across nine coffers. The gold line is set
  // behind the baffles, so the angle of the eye decides how much shows through.
  const rows = beams.length + 1;
  const columns = 140;
  const stock = new THREE.MeshStandardNodeMaterial({ metalness: 0.74, roughness: 0.46 });
  stock.name = 'roof:baffles';
  const pool = exp(x.sub(15.85).div(3.92).pow2().negate());
  const lip = smoothstep(17.61, 17.873, p.y);
  const glint = normalWorld.x.mul(0.35).add(0.61).mul(lip.mul(0.81).add(0.36));
  stock.colorNode = color('#493829');
  stock.emissiveNode = color('#876847').rgb.mul(warm.rgb).mul(pool.mul(1.26).add(0.34)).mul(glint).mul(level);
  const fins = new THREE.InstancedMesh(new THREE.BoxGeometry(0.064, 0.228, 1), stock, columns * rows);
  const pose = new THREE.Matrix4();
  for (let j = 0; j < rows; j++) {
    const start = j ? beams[j - 1]! + 0.75 : VAULT.back;
    const end = j < beams.length ? beams[j]! - 0.75 : VAULT.entry;
    const z = (start + end) / 2;
    const depth = end - start;
    for (let k = 0; k < columns; k++) {
      const px = (k + 0.5 - columns / 2) * 0.36;
      fins.setMatrixAt(j * columns + k, pose.makeScale(1, 1, depth).setPosition(px, 17.75, z));
    }
    for (const s of [-1, 1]) {
      box(0.111, 0.262, depth, s * 10.5, 17.276, z, iron, 0.44);
      box(0.034, 0.046, depth, s * 10.5, 17.137, z, brass, 0.46);
      for (const end of [-1, 1]) {
        const station = z + end * (depth * 0.5 - 0.93);
        box(7.37, 0.137, 0.68, s * 15.85, 17.989, station, black, 0.26);
        box(6.78, 0.058, 0.377, s * 15.85, 17.906, station, ivory, 2.98);
      }
    }
  }
  overhead(group.ceiling, 'baffles', fins);
  // A socket across the coffer at the centre, fixed at the actual cable.
  box(1.75, 0.27, 4.71, 0, 17.567, 0.9, iron, 0.43);
  for (const s of [-1, 1]) box(0.048, 0.097, 4.55, s * 0.728, 17.432, 0.9, brass, 0.41);
  for (const [radius, height, y, hex, gain] of [
    [0.71, 0.104, 17.375, black, 0.31], [0.656, 0.061, 17.297, brass, 0.88],
    [0.545, 0.134, 17.21, iron, 0.61], [0.283, 0.157, 17.101, brass, 0.73],
    [0.167, 0.126, 16.996, iron, 0.46],
  ] as const) {
    finish(new THREE.CylinderGeometry(radius, radius * 0.91, height, 40), 0, y, 0.4, hex, gain);
  }

  const metal = new THREE.MeshStandardNodeMaterial({ metalness: 0.79, roughness: 0.36 });
  metal.name = 'gallery:bronze';
  const alloy = attribute<'vec4'>('stock', 'vec4');
  const pitch = x.sub(5.6).div(3.68);
  const delta = pitch.sub(pitch.floor()).sub(0.5);
  const after = max(float(9.86).sub(p.y), 0);
  const wash = exp(delta.mul(4.09).pow2().negate()).mul(exp(after.mul(-0.74)));
  const fromRail = wash.mul(1.75).mul(smoothstep(10.03, 10.33, p.y).oneMinus());
  const bounce = normalWorld.y.mul(0.36).add(0.86);
  metal.colorNode = alloy.xyz;
  metal.emissiveNode = alloy.xyz.mul(alloy.w.add(fromRail)).mul(warm).mul(bounce).mul(level);
  overhead(group.ceiling, 'roof-lamps', joined(top, metal));

  // A five-bay return over each wall of cabinets. Its slots repeat the drawer
  // rhythm below. A continuous handrail laps over the five recessed luminaires.
  const z = VAULT.back + 2.183;
  for (const s of [-1, 1]) {
    const cx = s * 14.8;
    box(18.52, 0.384, 2.37, cx, 7.72, VAULT.back + 1.18, iron, 0.69);
    box(18.52, 0.071, 2.34, cx, 7.942, VAULT.back + 1.17, black, 0.39);
    box(18.51, 0.048, 0.081, cx, 7.605, z + 0.199, brass, 0.62);
    box(18.47, 0.088, 0.157, cx, 8.006, z, brass, 0.67);
    box(18.49, 0.129, 0.183, cx, 9.893, z, iron, 0.62);
    box(18.51, 0.054, 0.201, cx, 9.975, z, brass, 0.81);
    for (let i = 0; i <= 50; i++) {
      const px = s * (5.6 + i * 0.368);
      const post = i % 10 === 0;
      box(post ? 0.106 : 0.038, 1.809, post ? 0.128 : 0.057, px, 8.94, z, post ? brass : iron, 0.61);
      if (post) {
        box(0.163, 0.142, 0.166, px, 8.105, z, black, 0.61);
        box(0.122, 0.051, 0.152, px, 8.2, z, brass, 0.69);
        finish(new THREE.BoxGeometry(0.126, 0.147, 1.457).rotateX(-0.49), px, 7.085, z - 1.526, iron, 0.55);
        box(0.18, 0.223, 1.95, px, 7.443, z - 1.165, black, 0.32);
      }
    }
    for (let n = 0; n < 5; n++) {
      const px = s * (5.6 + (n + 0.5) * 3.68);
      box(1.492, 0.037, 0.153, px, 9.811, z, edge, 0.97);
      box(1.368, 0.024, 0.084, px, 9.786, z, ivory, 1.52);
      for (const mark of [-1, 1]) {
        finish(new THREE.BoxGeometry(0.041, 0.118, 0.03).rotateZ(-0.367), px + mark * 0.044, 7.773, z + 0.189, edge, 0.94);
      }
    }
    for (const x of [s * 5.6, s * 24]) {
      box(0.124, 0.09, 2.165, x, 9.927, z - 1.1, brass, 0.71);
      for (let i = 1; i < 6; i++) box(0.058, 1.91, 0.042, x, 8.946, z - 0.364 * i, iron, 0.51);
    }
  }
  overhead(group, 'balustrades', joined(lower, metal));
  return group;
}
