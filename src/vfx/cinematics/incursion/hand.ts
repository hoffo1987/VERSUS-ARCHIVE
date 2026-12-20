import * as THREE from 'three/webgpu';
import {
  abs, attribute, dot, mix, normalView, normalWorld, positionViewDirection,
  smoothstep, texture, uniform, vec3,
} from 'three/tsl';
import { hands } from './atlas';
import { n2 } from '../../../engine/noise';
import type { FxScope } from '../../VFXManager';

const { smoothstep: smooth, lerp } = THREE.MathUtils;
const bell = (v: number) => Math.exp(-v * v);

// The three joints are specified in millimetres. The finger pads and the
// backs have different projections but meet continuously along the edges.
// Local +Y is along the fingers. Local +Z points away from the palm.
const phalanges = [
  // MCP position, length, radius, splay, proximal and distal joints, map x and tip
  [-32.2, 79, 91, 11.6, 0.225, 0.455, 0.733, 229, 69],
  [-10.3, 82, 99, 11.6, 0.046, 0.454, 0.741, 339, 8],
  [11.4, 78, 93, 10.9, -0.162, 0.466, 0.74, 438, 55],
  [31.3, 70, 77, 9.6, -0.377, 0.466, 0.727, 535, 190],
  [-22, 23, 88, 14.1, 0.99, 0.413, 0.709, 89, 400],
];

export function createHand(fx: FxScope, side: number, heat: THREE.Node<'float'>) {
  const pos: number[] = [], maps: number[] = [], relief: number[] = [], indices: number[] = [];
  const joints: number[] = [], weights: number[] = [];
  const mirror = -side;
  const wrist = new THREE.Bone();
  const bones = [wrist];
  function ring(n: number, first: boolean, generate: (c: number, d: number) => void) {
    for (let i = 0; i < n; i++) {
      const a = i * 2 * Math.PI / n;
      const p = pos.length / 3, q = i === n - 1 ? p - n + 1 : p + 1;
      generate(Math.cos(a), Math.sin(a));
      if (!first) indices.push(p - n, p, q, q, q - n, p - n);
    }
  }
  function vertex(x: number, y: number, z: number, u: number, v: number, d: number, ao: number,
    nail: number, a: number, b: number, w: number) {
    pos.push(x * mirror * 0.001, y * 0.001, z * 0.001);
    maps.push(u / 1254, 1 - v / 1254, 1 - (u + 6) / 1254, 1 - v / 1254);
    relief.push(smooth(d, -0.45, 0.45), ao, nail, y / 180);
    joints.push(a, b, 0, 0);
    weights.push(1 - w, w, 0, 0);
  }

  // Match twelve edges on each side of each metacarpal to the first
  // phalanx. Shared points on both surfaces form moving interdigital webs.
  const sides = 24;
  const half = sides / 2;
  const cols = 4 * half;
  const widths = [-43.3, -21.25, 0.53, 21.43, 40.7];
  const knuckles = [73.9, 76, 76.4, 71.4, 64.7];
  // Two auxiliary joints carry the skin from the palm into the sleeve.
  // The distal crease receives half the bend, the hidden end stays coaxial
  // with the ulna even when he turns his palm straight towards the lens.
  const hingeIndex = phalanges.length * 3 + 1;
  const palmRows = 41;
  // Cut the saddle from the palm itself, spanning the thenar pad and the
  // radial edge. Follow its perimeter from the upper back of the hand.
  const webStart = cols - 4, crease = 17, span = 18;
  const web: number[] = [];
  const edge = (i: number, j: number) => webStart + i + (crease + j) * 2 * cols;
  for (let i = 0; i < span; i++) web.push(edge(0, span - i));
  for (let i = 0; i < span; i++) web.push(edge(i, 0));
  for (let i = 0; i < span; i++) web.push(edge(span, i));
  for (let i = 0; i < span; i++) web.push(edge(span - i, span));
  for (let row = 0; row <= palmRows; row++) {
    const t = row / palmRows;
    for (let i = 0; i < cols * 2; i++) {
      const col = Math.abs(i - cols);
      const n = Math.min(3, Math.floor(col / half));
      const q = col / half - n;
      const base = lerp(knuckles[n], knuckles[n + 1], q);
      const ridge = Math.sin(q * Math.PI) ** 3;
      const h = lerp(-27, base + 2.4 * ridge, t);
      const broad = smooth(h, 0, 49);
      const x0 = lerp(widths[n], widths[n + 1], q);
      const heel = bell((h - 22) / 17) * (x0 < 0 ? 0.045 : 0.061);
      const x = x0 * (0.762 + 0.296 * broad + heel - 0.058 * smooth(h, 54, 74) + 0.046 * smooth(-h, 4, 23));
      const k = pos.length / 3, next = i < 2 * cols - 1 ? k + 1 : k - 2 * cols + 1;
      const d = (i <= cols ? 1 : -1) * Math.pow(Math.sin(Math.PI * col / cols), 0.59 - 0.17 * broad);
      const tendon = (0.5 - 0.5 * Math.cos(Math.PI * 2 * x / (15.5 + broad * 6.25))) ** 3;
      const knuckle = bell((h - 76) / 11);
      const mound = 10.1 * bell((x + 21) / 18) * bell((h - 31) / 27);
      const pad = 3.1 * bell((x - 27) / 11) * bell((h - 45) / 27);
      const g = 26.4 - broad * 9.7 - 2.9 * smooth(h, 55, 87) - 0.7 * bell((h - 5) / 2.2)
        + 4.7 * smooth(-h, 3, 21);
      const z = d * (g + (d > 0 ? 1.94 * tendon * broad + (3.4 * ridge + 1.1) * knuckle
        : pad + mound - 2.4 * bell(x / 16) * broad)) - 0.0014 * x * x;
      const u = 377 + x * 4.56;
      const ao = 0.437 + 0.563 * smooth(h, -4, 25) + 0.061 * knuckle;
      const cap = h < 3, bend = h < 29;
      const a = cap ? hingeIndex + 1 : bend ? hingeIndex : 0;
      const webbing = smooth(-x, 24, 43) * smooth(h, 19, 38) * (1 - smooth(h, 37, 76));
      const b = cap ? hingeIndex : bend ? 0 : webbing > 0 ? 13 : 1 + 3 * n;
      const w = cap ? smooth(h, -17, 3) : bend ? smooth(h, 3, 29)
        : webbing > 0 ? 0.42 * webbing : 0.18 * knuckle * ridge;
      vertex(x, h, z, u, 944 - 5.06 * h, d, ao, 0, a, b, w);
      const saddle = i >= webStart && i < webStart + span && row > crease && row <= crease + span;
      if (row && !saddle) indices.push(k - 2 * cols, k, next, next, next - 2 * cols, k - 2 * cols);
    }
  }
  const seam = (offset: number) => 2 * cols * palmRows + offset % (cols * 2);
  let neighbour = 0;
  function stitch(index: number, root: number) {
    for (let i = 0; i < sides; i++) {
      const front = i < half;
      const a = seam((front ? cols - (index + 1) * half : cols + (index - 1) * half) + i);
      const b = seam((front ? cols - (index + 1) * half : cols + (index - 1) * half) + i + 1);
      const f = root + i, g = root + (i + 1) % sides;
      indices.push(a, f, g, g, b, a);
    }
    if (index) {
      const top = seam(cols - index * half), bottom = seam(cols + index * half);
      indices.push(top, root + half, neighbour, bottom, neighbour, root + half);
    }
    neighbour = root;
  }
  const digits = phalanges.map(([cx, cy, l, r, splay, p, q, centre, top], index) => {
    const thumb = index === 4;
    const start = bones.length;
    const mcp = new THREE.Bone(), pip = new THREE.Bone(), dip = new THREE.Bone();
    wrist.add(mcp);
    mcp.add(pip);
    pip.add(dip);
    bones.push(mcp, pip, dip);
    const cz = thumb ? -10 : 3.8 - 0.0027 * cx * cx;
    mcp.position.set(mirror * cx * 0.001, cy * 0.001, cz * 0.001);
    pip.position.y = p * l * 0.001;
    dip.position.y = (q - p) * l * 0.001;
    const h0 = 944 - 5.06 * cy;
    const radius = (t: number) => 1.07 - 0.329 * t
      + 0.107 * bell((t - p) / 0.086) + 0.063 * bell((t - q) / 0.055)
      - 0.042 * bell((t - p - 0.01) / 0.011) - 0.05 * bell((t - q) / 0.012);
    const root = pos.length / 3;
    if (!thumb) stitch(index, root);
    // Bind the opposable thumb in abduction. Building this part with all
    // five fingers parallel would invert the normals around the saddle.
    if (thumb) mcp.rotation.set(-0.299, mirror * -0.78, mirror * 0.965, 'ZXY');
    for (let row = 0; row <= 43; row++) {
      const t = thumb ? 0.389 + 0.611 * row / 43 : 0.047 + 0.953 * row / 43;
      const end = Math.max(0, (t - 0.878) / 0.122);
      const base = 1 - smooth(t, 0.012, 0.31);
      const w = r * radius(t) * Math.sqrt(Math.max(0.00001, 1 - end * end))
        * (1 + (thumb ? 0.19 : -0.07) * base);
      const n = smooth(t, 0.807, 0.866) * (1 - smooth(t, 0.968, 0.998));
      const j = t < 0.18 ? 0 : t < (p + q) / 2 ? 1 : 2;
      const transition = j === 0 ? smooth(t, -0.05, 0.143)
        : j === 1 ? smooth(t, p - 0.119, p + 0.116) : smooth(t, q - 0.085, q + 0.089);
      ring(thumb ? web.length : sides, !row, (c, d) => {
        const nail = n * smooth(d, 0.57, 0.752);
        const pad = d < 0 ? (1.83 * bell((t - 0.89) / 0.087)
          + 0.73 * bell((t - 0.29) / 0.09) + 0.95 * bell((t - 0.59) / 0.11)) : 0;
        const x = cx + c * w;
        const z = cz + d * (w * (1.03 + 0.034 * Math.sin(t * 21) + 0.21 * base) + pad) + nail * 0.42;
        const u = centre + c * w * (thumb ? 2.67 : 3.38) - (thumb ? 18 : index * 1.6) * t
          + (thumb ? 94 * (1 - smooth(t, 0.23, 0.57)) : 0);
        const v = lerp(thumb ? 863 : h0, top + (thumb ? 22 : 14), t);
        const crease = bell((t - p) / 0.023) + 0.71 * bell((t - q) / 0.017);
        const contact = 1 - 0.18 * (1 - smooth(t, 0.085, 0.31)) - 0.19 * c * c
          - 0.21 * crease * (1 - smooth(d, -0.78, -0.34));
        vertex(x, cy + t * l, z, u, v, d, contact, nail, j ? start + j - 1 : 0, start + j, transition);
      });
    }
    const ringLength = thumb ? web.length : sides;
    const end = pos.length / 3;
    for (let j = 1; j < ringLength - 1; j++) {
      indices.push(end - ringLength, end - ringLength + j + 1, end - ringLength + j);
    }
    if (thumb) {
      const centre = mcp.position, tmp = new THREE.Vector3();
      for (let i = root; i < end; i++) {
        tmp.fromArray(pos, i * 3).sub(centre).applyQuaternion(mcp.quaternion).add(centre).toArray(pos, i * 3);
      }
      let last = web;
      const rows = 9;
      for (let row = 1; row <= rows; row++) {
        const next: number[] = [];
        const t = row / rows, arch = Math.sin(t * Math.PI);
        for (let j = 0; j < web.length; j++) {
          const a = web[j], b = root + j;
          if (row === rows) { next.push(b); continue; }
          const angle = j * Math.PI * 2 / web.length;
          const pad = Math.cos(angle + 0.638), rim = Math.sin(angle + 0.638);
          const anchor = joints[4 * a + 1] === start ? weights[4 * a + 1] : 0;
          const joint = lerp(anchor, 1, smooth(t, -0.114, 0.981));
          next.push(pos.length / 3);
          for (let d = 0; d < 3; d++) {
            const offset = d === 0 ? -mirror * 0.0018 : d === 1 ? pad * 0.001 : rim * 0.0036;
            pos.push(lerp(pos[a * 3 + d], pos[b * 3 + d], t) + arch * offset);
          }
          for (let d = 0; d < 4; d++) {
            const k = a * 4 + d, m = b * 4 + d;
            maps.push(lerp(maps[k], maps[m], t));
            relief.push(lerp(relief[k], relief[m], t));
          }
          joints.push(0, start, 0, 0);
          weights.push(1 - joint, joint, 0, 0);
        }
        for (let j = 0; j < web.length; j++) {
          const k = (j + 1) % web.length;
          indices.push(last[j], next[j], next[k], next[k], last[k], last[j]);
        }
        last = next;
      }
    }
    return { mcp, pip, dip, thumb, splay, tip: (1 - q) * l * 0.001 };
  });
  for (let i = 1; i < 2 * cols - 1; i++) indices.push(0, i, i + 1);
  const forearm = new THREE.Bone(), hinge = new THREE.Bone();
  wrist.add(hinge, forearm);
  bones.push(hinge, forearm);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('palmUV', new THREE.Float32BufferAttribute(maps, 4));
  geo.setAttribute('pads', new THREE.Float32BufferAttribute(relief, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  if (mirror < 0) {
    for (let i = 0; i < indices.length; i += 3) {
      const t = indices[i];
      indices[i] = indices[i + 1];
      indices[i + 1] = t;
    }
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();

  const material = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const pressure = uniform(0);
  const reliefMap = attribute('pads', 'vec4'), map = attribute('palmUV', 'vec4');
  const dorsal = reliefMap.x, nail = reliefMap.z;
  const flesh = mix(texture(hands, map.zw).rgb, texture(hands, map.xy).rgb, dorsal);
  const nailBed = vec3(0.451, 0.215, 0.167).add(flesh.mul(0.14));
  const hue = mix(vec3(0.354, 0.146, 0.079), flesh, smoothstep(0.025, 0.117, flesh.r.sub(flesh.b)));
  const paler = mix(hue, vec3(dot(hue, vec3(0.251, 0.661, 0.088))), 0.111);
  const albedo = mix(paler, nailBed, nail.mul(0.43));
  const key = dot(normalWorld, vec3(-0.49, 0.84, 0.23)).mul(0.5).add(0.5);
  const fill = dot(normalWorld, vec3(0.58, 0.39, 0.71)).max(0);
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const spec = dot(normalView, vec3(-0.43, 0.66, 0.614)).clamp(0, 1);
  // Backscatter peaks between the pads and recedes at the nail bed.
  const padLight = smoothstep(0.29, 0.78, reliefMap.w);
  const light = smoothstep(0.08, 0.44, reliefMap.w).mul(pressure).mul(padLight.mul(-0.49).add(1));
  const heatMap = dorsal.oneMinus().mul(0.86).add(0.09).add(rim.pow(2).mul(0.59));
  const transmitted = vec3(1, 0.211, 0.063).mul(light.mul(heatMap).mul(0.247));
  const cold = vec3(0.41, 0.55, 0.92).mul(normalWorld.y.negate().max(0).mul(0.28));
  const skin = albedo.mul(vec3(0.974, 0.943, 0.996).mul(key.pow(2).mul(0.936).add(fill.mul(0.19)).add(0.133))
    .add(cold).add(light.mul(heatMap).mul(0.98))).mul(reliefMap.y);
  const pores = n2(map.xy.mul(367));
  const sheen = smoothstep(-0.21, 0.56, pores).pow(2).mul(0.412).add(0.097);
  const highlights = spec.pow(18).mul(albedo.r).mul(0.86).add(spec.pow(53).mul(nail).mul(0.62))
    .add(sheen.mul(dorsal).mul(key.pow(6)).mul(reliefMap.y));
  material.colorNode = skin.add(transmitted).add(vec3(1, 0.74, 0.47).mul(highlights))
    .add(vec3(1, 0.48, 0.19).mul(key.mul(0.41).add(heat.mul(0.67))).mul(rim.pow(4)));
  const hand = new THREE.SkinnedMesh(geo, material);
  hand.add(wrist);
  hand.updateMatrixWorld(true);
  hand.bind(fx.track(new THREE.Skeleton(bones)), new THREE.Matrix4());
  hand.frustumCulled = false;

  function poseHand(time: number, grip: number, force: number, spread: number) {
    forearm.quaternion.copy(hand.quaternion).invert();
    hinge.quaternion.identity().slerp(forearm.quaternion, 0.5);
    pressure.value = force;
    for (let i = 0; i < digits.length; i++) {
      const { mcp, pip, dip, thumb, splay } = digits[i];
      // The pinky begins the squeeze, the stronger fingers follow and the
      // thumb closes last across the first two proximal phalanges.
      const offset = thumb ? -0.145 : (i - 1) * 0.057;
      // The first two fingers sustain the contact as the others fold in.
      const support = side < 0 && !thumb ? (i < 2 ? 0.073 : -0.018) * force * spread : 0;
      const curl = smooth(grip - support, -offset, 1 - offset);
      const tremor = (0.008 + 0.023 * force) * Math.sin(time * (12.2 + i * 0.72) + i * 3);
      if (thumb) {
        const opposition = smooth(grip, 0.13, 0.91);
        mcp.rotation.set(-0.23 - 0.62 * opposition, mirror * (-0.71 - 0.41 * opposition),
          mirror * (splay - 0.94 * opposition + 0.16 * force + tremor), 'ZXY');
        pip.rotation.x = -0.085 - 0.59 * opposition;
        dip.rotation.x = -0.131 - 0.54 * curl;
      } else {
        const fan = lerp(splay * (0.54 + 0.97 * spread), (i - 1.65) * 0.023, curl);
        mcp.rotation.set(0.089 * spread - i * 0.052 - 1.197 * curl + tremor, 0, mirror * fan, 'ZXY');
        pip.rotation.x = -0.092 - i * 0.056 - 1.624 * curl + 1.6 * tremor;
        dip.rotation.x = -0.042 - 1.14 * curl - 0.4 * tremor;
      }
    }
  }
  const tips = digits.map(({ dip, tip }) => ({ joint: dip, length: tip }));
  return { hand, poseHand, tips };
}
