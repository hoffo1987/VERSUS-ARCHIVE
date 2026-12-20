import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cross, dFdx, dFdy, dot, float, mix, normalView, normalWorld,
  positionViewDirection, positionWorld, smoothstep, texture, uniform, vec3, vertexStage,
} from 'three/tsl';
import { hands } from './atlas';
import { trackExpression } from './poseHistory';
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
  const tendons: number[] = [];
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
    nail: number, a: number, b: number, w: number, strain: number, tip = 0, groove = 0) {
    pos.push(x * mirror * 0.001, y * 0.001, z * 0.001);
    maps.push(u / 1254, 1 - v / 1254, 1 - (u + 6) / 1254, 1 - v / 1254);
    relief.push(smooth(d, -0.45, 0.45), ao, nail, y / 180);
    tendons.push(strain, tip, groove);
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
      const strain = Math.max(0, d) * Math.max(knuckle * ridge, 0.48 * broad * tendon);
      vertex(x, h, z, u, 944 - 5.06 * h, d, ao, 0, a, b, w, strain);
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
        const tip = nail * smooth(t, 0.936 - 0.047 * c * c, 0.969 - 0.046 * c * c);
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
        const tight = Math.max(0, d) * (0.66 * base + 0.93 * bell((t - p) / 0.124) + 0.61 * bell((t - q) / 0.088));
        vertex(x, cy + t * l, z, u, v, d, contact, nail, j ? start + j - 1 : 0, start + j, transition,
          tight, tip, crease * (d < 0 ? 1 : 0.266));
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
            tendons.push(lerp(tendons[a * 3 + d], tendons[b * 3 + d], t));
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
  geo.setAttribute('flexion', new THREE.Float32BufferAttribute(tendons, 3));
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
  // Stretch the surface over the MCP joints and raise the extensor tendons
  // as the grip tightens. Calculate the same relief on both sides of the web.
  const clenched = geo.attributes.position.clone();
  const v = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < clenched.count; i++) {
    n.fromBufferAttribute(geo.attributes.normal, i);
    v.fromBufferAttribute(clenched, i).addScaledVector(n, 0.00127 * tendons[3 * i] - 0.00052 * tendons[3 * i + 2]);
    clenched.setXYZ(i, v.x, v.y, v.z);
  }
  const reliefGeo = new THREE.BufferGeometry();
  reliefGeo.setIndex(geo.index);
  reliefGeo.setAttribute('position', clenched);
  reliefGeo.computeVertexNormals();
  geo.morphAttributes.position = [clenched];
  geo.morphAttributes.normal = [reliefGeo.attributes.normal];

  const material = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const pressure = uniform(0);
  const squeeze = uniform(0);
  const emitter = uniform(new THREE.Vector3());
  const flexion = attribute('flexion', 'vec3');
  // Short-range occlusion from the actual moving knuckles. A finger
  // sees the gap close on its neighbour before it rests on the palm.
  const links = digits.flatMap(({ pip, dip, tip }) => [
    { centre: uniform(new THREE.Vector3()), bone: pip, length: dip.position.y * 0.18 },
    { centre: uniform(new THREE.Vector3()), bone: dip, length: tip * 0.38 },
  ]);
  let cover: THREE.Node<'float'> = float(0);
  for (const { centre } of links) {
    const ray = centre.sub(positionWorld);
    const near = dot(ray, ray).mul(18300).add(0.53).reciprocal();
    const front = dot(normalWorld, ray.normalize()).mul(0.84).add(0.16).max(0);
    cover = cover.add(front.mul(near));
  }
  const cavity = vertexStage(cover.mul(0.77).add(1).reciprocal());
  const reliefMap = attribute('pads', 'vec4'), map = attribute('palmUV', 'vec4');
  const dorsal = reliefMap.x, nail = reliefMap.z;
  const flesh = mix(texture(hands, map.zw).rgb, texture(hands, map.xy).rgb, dorsal);
  const nailBed = vec3(0.441, 0.221, 0.193).add(flesh.mul(0.13)).add(vec3(0.201, 0.217, 0.178).mul(flexion.y));
  const hue = mix(vec3(0.354, 0.146, 0.079), flesh, smoothstep(0.025, 0.117, flesh.r.sub(flesh.b)));
  const paler = mix(hue, vec3(dot(hue, vec3(0.251, 0.661, 0.088))), 0.111);
  const stretch = squeeze.mul(flexion.x);
  const blanched = mix(paler, vec3(0.425, 0.214, 0.141), stretch.mul(0.123));
  const albedo = mix(blanched, nailBed, nail.mul(0.49));
  const key = dot(normalWorld, vec3(-0.49, 0.84, 0.23)).mul(0.5).add(0.5);
  const fill = dot(normalWorld, vec3(0.58, 0.39, 0.71)).max(0);
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const pores = n2(map.xy.mul(381));
  const tiny = n2(map.zw.mul(937));
  const film = pores.mul(0.65).add(tiny.mul(0.38)).add(flesh.r.mul(1.63)).mul(0.000024).mul(nail.mul(-0.79).add(1));
  const dx = dFdx(positionWorld), dy = dFdy(positionWorld);
  const r1 = cross(dy, normalWorld), r2 = cross(normalWorld, dx);
  const det = dot(dx, r1);
  const grad = r1.mul(dFdx(film)).add(r2.mul(dFdy(film))).mul(det.sign());
  const coat = normalWorld.sub(grad.div(abs(det).max(0.000000006))).normalize();
  const view = cameraPosition.sub(positionWorld).normalize();
  const spec = dot(coat, view.add(vec3(-0.44, 0.7, 0.467)).normalize()).clamp(0, 1);
  // Backscatter peaks between the pads and recedes at the nail bed.
  const padLight = smoothstep(0.29, 0.78, reliefMap.w);
  const light = smoothstep(0.08, 0.44, reliefMap.w).mul(pressure).mul(padLight.mul(-0.49).add(1));
  const heatMap = dorsal.oneMinus().mul(0.86).add(0.09).add(rim.pow(2).mul(0.59));
  const transmitted = vec3(1, 0.211, 0.063).mul(light.mul(heatMap).mul(0.247));
  const cold = vec3(0.41, 0.55, 0.92).mul(normalWorld.y.negate().max(0).mul(0.28));
  const skin = albedo.mul(vec3(0.974, 0.943, 0.996).mul(key.pow(2).mul(0.936).add(fill.mul(0.19)).add(0.133))
    .add(cold).add(light.mul(heatMap).mul(0.98))).mul(reliefMap.y);
  const sheen = smoothstep(-0.24, 0.54, pores.add(tiny.mul(0.47))).pow(2).mul(0.43).add(0.054);
  const highlights = spec.pow(38).mul(albedo.r).mul(0.154).add(spec.pow(77).mul(nail).mul(0.52))
    .add(sheen.mul(dorsal).mul(key.pow(6)).mul(reliefMap.y).mul(0.94))
    .add(spec.pow(88).mul(sheen).mul(stretch.mul(0.17).add(0.26)));
  const solar = emitter.sub(positionWorld);
  const dir = solar.normalize();
  const distance = dot(solar, solar).mul(2840).add(0.673).reciprocal();
  const reflected = dot(coat, view.add(dir).normalize()).max(0).pow(46).mul(sheen.add(nail.mul(0.439)).add(0.151));
  const absorbed = dot(dir, normalWorld).mul(0.713).add(0.287).max(0).mul(albedo.r);
  const radiance = vec3(1, 0.452, 0.168).mul(reflected.mul(1.94).add(absorbed.mul(0.789))).mul(pressure).mul(distance);
  // A low strip of warm daylight grazes the ulnar edge. Between
  // knuckles the transmitted light is broader and slightly redder.
  const rimDir = vec3(-0.397, 0.132, -0.908);
  const grazing = dot(normalWorld, rimDir).clamp(0, 1);
  const sunset = dot(coat, rimDir).clamp(0, 1).pow(4.7);
  const bead = dot(coat, view.add(rimDir).normalize()).clamp(0, 1).pow(48);
  const amber = vec3(1.0, 0.481, 0.168).mul(sunset.mul(1.08).add(bead.mul(0.779))).mul(sheen.add(0.34))
    .add(vec3(0.297, 0.074, 0.029).mul(grazing.pow(2.4)).mul(cavity));
  const sky = dot(normalWorld, vec3(-0.75, -0.08, -0.65)).clamp(0, 1);
  const edgeLight = vec3(1.61, 0.668, 0.147).mul(sky.pow(4)).mul(rim.pow(1.8))
    .mul(squeeze).mul(sheen.add(0.69)).mul(cavity);
  const subsurface = mix(vec3(0.004, 0.006, 0.011), vec3(0.033, 0.012, 0.006), key);
  material.colorNode = skin.mul(vec3(0.94, 0.974, 1.034)).mul(flexion.z.mul(-0.154).add(1)).add(amber).add(edgeLight)
    .add(vec3(1, 0.84, 0.559).mul(highlights)).mul(cavity).add(radiance).add(transmitted)
    .add(subsurface.mul(reliefMap.y).mul(cavity).mul(0.65))
    .add(vec3(1, 0.48, 0.19).mul(key.mul(0.278).add(heat.mul(0.56))).mul(rim.pow(4)));
  const hand = new THREE.SkinnedMesh(geo, material);
  trackExpression(fx, hand, material);
  hand.add(wrist);
  hand.updateMatrixWorld(true);
  hand.bind(fx.track(new THREE.Skeleton(bones)), new THREE.Matrix4());
  hand.frustumCulled = false;
  const pipBend = [1.816, 1.624, 1.624, 1.437];

  function poseHand(time: number, grip: number, force: number, spread: number) {
    forearm.quaternion.copy(hand.quaternion).invert();
    hinge.quaternion.identity().slerp(forearm.quaternion, 0.5);
    pressure.value = force;
    squeeze.value = smooth(grip, 0.24, 0.943);
    hand.morphTargetInfluences![0] = squeeze.value;
    emitter.value.set(0, 0.071, -0.042).applyMatrix4(hand.matrixWorld);
    for (let i = 0; i < digits.length; i++) {
      const { mcp, pip, dip, thumb, splay } = digits[i];
      // The pinky begins the squeeze, the stronger fingers follow and the
      // thumb closes last across the first two proximal phalanges.
      const offset = thumb ? -0.145 : (i - 1) * 0.057;
      // The first two fingers sustain the contact as the others fold in.
      const support = side < 0 && !thumb ? (i < 2 ? 0.073 : -0.018) * force * spread : 0;
      const curl = smooth(grip - support, -offset, 1 - offset);
      const tremor = (0.008 + 0.023 * force) * (1 - 0.71 * squeeze.value)
        * Math.sin(time * (12.2 + i * 0.72) + i * 3);
      if (thumb) {
        // Sweep out of the way of the index before crossing over the
        // second phalanx. The distal pad settles last against the fist.
        const closing = 1 - smooth(spread, 0.04, 0.83);
        const opposition = lerp(smooth(grip, 0.13, 0.91), smooth(grip, 0.266, 0.853), closing);
        const sweep = closing * bell((grip - 0.571) / 0.262);
        mcp.rotation.set(-0.23 - (0.62 + 0.112 * closing) * opposition - 0.449 * sweep,
          mirror * (-0.71 - (0.41 + 0.144 * closing) * opposition - 0.034 * sweep),
          mirror * (splay - (0.94 - 0.11 * closing) * opposition + 0.378 * sweep + 0.16 * force + tremor), 'ZXY');
        pip.rotation.x = -0.085 - (0.59 - 0.083 * closing) * opposition + 0.331 * sweep;
        dip.rotation.x = -0.131 - (0.54 + 0.149 * closing) * curl;
      } else {
        const fan = lerp(splay * (0.54 + 0.97 * spread), (i - 1.65) * 0.023, curl);
        mcp.rotation.set(0.089 * spread - i * 0.052 - 1.197 * curl + tremor, 0, mirror * fan, 'ZXY');
        pip.rotation.x = -0.092 - i * 0.056 - pipBend[i] * curl + 1.6 * tremor;
        dip.rotation.x = -0.042 - 1.14 * curl - 0.4 * tremor;
      }
    }
    hand.updateWorldMatrix(false, true);
    for (const link of links) link.centre.value.set(0, link.length, 0).applyMatrix4(link.bone.matrixWorld);
  }
  const tips = digits.map(({ dip, tip }) => ({ joint: dip, length: tip }));
  return { hand, poseHand, tips };
}
