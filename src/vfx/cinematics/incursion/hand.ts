import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cross, dFdx, dFdy, dot, float, fwidth, length, mix, modelScale, normalView, normalWorld,
  positionViewDirection, positionWorld, sin, smoothstep, texture, uniform, vec2, vec3, vertexStage,
} from 'three/tsl';
import { DEVICE } from '../../../engine/device';
import { beads } from './handRain';
import { SHOT_TIME } from './blocking';
import { hands, palmMap } from './atlas';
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
  [31.3, 72.9, 77, 9.6, -0.377, 0.466, 0.727, 535, 190],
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
    plate: number, a: number, b: number, w: number, strain: number, tip: number, groove: number, tx: number, ty: number) {
    pos.push(x * mirror * 0.001, y * 0.001, z * 0.001);
    maps.push(u / 1254, 1 - v / 1254, tx / 1254, 1 - ty / 1254);
    relief.push(smooth(d, -0.45, 0.45), ao, plate, y / 180);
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
  // A line of short bones approximates a circular wrist bend. The radius
  // and ulna can turn inside the cuff. Feeding their full axial rotation
  // into this short strip of skin would pinch it to a point on pronation.
  const hingeIndex = phalanges.length * 3 + 1;
  const segments = 10, bend = 36;
  const hinge = (i: number) => i <= 0 ? 0 : hingeIndex + Math.min(i, segments) - 1;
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
      // The transverse palmar creases cross the cup at different
      // inclinations. Let the raised thenar pad break their path.
      const ridgeA = bell((h - 58.2 + x * 0.241) / 1.94);
      const ridgeB = bell((h - 39.9 + x * 0.531 + x * x * 0.0026) / 2.21);
      const arch = bell((x - 3.2 + (h - 21) ** 2 * 0.018) / 1.933);
      const lines = (ridgeA + ridgeB * 0.75 + arch * 1.19) * (1 - smooth(h, 49, 74)) * broad;
      const z = d * (g + (d > 0 ? 1.94 * tendon * broad + (3.4 * ridge + 1.1) * knuckle
        : pad + mound - 2.4 * bell(x / 16) * broad - 0.81 * lines)) - 0.0014 * x * x;
      const u = 377 + x * 4.56;
      const ao = 0.437 + 0.563 * smooth(h, -4, 25) + 0.061 * knuckle;
      const webbing = smooth(-x, 24, 43) * smooth(h, 19, 38) * (1 - smooth(h, 37, 76));
      const along = Math.max(0, (bend - h) / (2 * bend)) * segments;
      const joint = Math.floor(along);
      const distal = along === 0;
      const a = hinge(joint), b = distal ? 1 + 3 * n : hinge(joint + 1);
      const flex = smooth(h - phalanges[n][1], -22, 7) * smooth(-d, 0.076, 0.771);
      const w = distal ? lerp(0.18 * knuckle * ridge, 0.43 * flex, smooth(-d, 0.076, 0.771)) : along - joint;
      const strain = Math.max(0, d) * Math.max(knuckle * ridge, 0.48 * broad * tendon);
      // The negative half of the mask samples the palm. The positive
      // half, on the back of the distal phalanges, samples the nails.
      const print = smooth(-d, 0.18, 0.61) * smooth(h, -11, 12) * (1 - smooth(h, 58, 72));
      const printX = 399 - x * 7.61 - (h - 24) * 0.549;
      vertex(x, h, z, u, 944 - 5.06 * h, d, ao, -print, a, b, w, strain, 0, lines * print,
        printX, 1007 - 11.46 * h);
      if (webbing > 0) {
        const f = webbing * 0.42;
        joints[4 * k + 2] = 13;
        weights[4 * k] *= 1 - f;
        weights[4 * k + 1] *= 1 - f;
        weights[4 * k + 2] = f;
      }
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
    // Concentrate the extra samples at the distal joint and cuticle.
    const knuckleRows = thumb ? 25 : 34, plateRows = 31;
    for (let row = 0; row <= knuckleRows + plateRows; row++) {
      const t = row <= knuckleRows ? lerp(thumb ? 0.389 : 0.074, 0.769, row / knuckleRows)
        : lerp(0.769, 1, (row - knuckleRows) / plateRows);
      const end = Math.max(0, (t - 0.903) / 0.097);
      const base = 1 - smooth(t, 0.012, 0.31);
      const w = r * radius(t) * Math.sqrt(Math.max(0.00001, 1 - end * end))
        * (1 + (thumb ? 0.19 : -0.07) * base);
      const distal = smooth(t, 0.68, 0.811);
      const bedLength = 0.077 + (index === 0 ? 0.002 : thumb ? 0.004 : 0);
      ring(thumb ? web.length : sides, !row, (c, d) => {
        // Flatten the bed and round the corners of the nail. Bunch
        // samples around the plate without changing the inter-finger web.
        const turn = Math.atan2(d, c) + 0.226 * distal * Math.sin(2 * Math.atan2(d, c));
        c = Math.cos(turn);
        d = Math.sin(turn);
        const nx = c / (0.734 + 0.009 * index);
        const ny = (t - 0.887 + 0.003 * nx * nx) / bedLength;
        const edge = (nx ** 4 + ny ** 4) ** 0.25;
        const taper = 1 - smooth(t, 0.966, 1);
        const border = smooth(d, 0.36, 0.58) * taper;
        const nail = (1 - smooth(edge, 0.916, 1.078)) * border;
        const tip = nail * smooth(ny + 0.157 * nx * nx, 0.724, 0.953);
        const cuticle = bell((edge - 1.076) / 0.097) * border;
        const fold = bell((edge - 1.242) / 0.136) * border;
        const pad = d < 0 ? taper * (1.83 * bell((t - 0.89) / 0.087)
          + 0.73 * bell((t - 0.29) / 0.09) + 0.95 * bell((t - 0.59) / 0.11)) : 0;
        const inner = smooth(-d, 0.072, 0.967);
        const j = t < 0.21 ? 0 : t < p + 0.162 ? 1 : 2;
        const g = j === 0 ? t : j === 1 ? t - p : t - q;
        const span = j === 0 ? 0.158 : j === 1 ? 0.164 : 0.102;
        const linear = THREE.MathUtils.clamp(0.5 + 0.5 * g / span, 0, 1);
        const free = smooth(g, -span * 0.717, span * 0.717);
        const transition = lerp(free, linear, inner);
        const bone = bell((t - p) / 0.181);
        const squeeze = (1 - smooth(t, 0.171, 0.358)) * (thumb ? 0.017 : 0.126) + 0.11 * bone;
        const x = cx + c * w * (1 - squeeze);

        const crush = 1 - inner * (0.214 * bone + 0.16 * bell((t - q) / 0.089) + 0.17 * bell(t / 0.172));
        const round = d * crush * (w * (1.03 + 0.034 * Math.sin(t * 21) + 0.21 * base) + pad);
        const plate = r * (0.759 - 0.143 * nx ** 2 - 0.039 * ny - 0.043 * ny ** 2);
        const z = cz + lerp(round, plate, 0.86 * nail) + tip * 0.31 - 0.38 * cuticle + 0.276 * fold;
        const u = centre + c * w * (thumb ? 2.67 : 3.38) - (thumb ? 18 : index * 1.6) * t
          + (thumb ? 94 * (1 - smooth(t, 0.23, 0.57)) : 0);
        const v = lerp(thumb ? 863 : h0, top + (thumb ? 22 : 14), t);
        const crease = bell((t - p) / 0.023) + 0.71 * bell((t - q) / 0.017);
        const contact = 1 - 0.18 * (1 - smooth(t, 0.085, 0.31)) - 0.19 * c * c
          - 0.21 * crease * (1 - smooth(d, -0.78, -0.34));
        const tight = Math.max(0, d) * (0.66 * base + 0.93 * bell((t - p) / 0.124) + 0.61 * bell((t - q) / 0.088));
        const tx = 1054 + 128 * nx;
        const ty = 211 + (d > 0.096 && index % 2 ? 624 : 0) - 128 * ny * (1 - 0.288 * nx * nx);
        vertex(x, cy + t * l, z, u, v, d, contact - 0.39 * cuticle, nail, j ? start + j - 1 : 0, start + j, transition,
          tight, tip, crease * (d < 0 ? 1 : 0.266), tx, ty);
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
          const joint = smooth(t, -0.084, 0.992);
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
          // Keep the wrist bend on the palm side of the thenar web.
          const k = 4 * a;
          joints.push(joints[k], joints[k + 1], joints[k + 2], start);
          weights.push(weights[k] * (1 - joint), weights[k + 1] * (1 - joint), weights[k + 2] * (1 - joint), joint);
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
  const curve = Array.from({ length: segments }, () => new THREE.Bone());
  wrist.add(...curve);
  bones.push(...curve);
  const axis = new THREE.Vector3(), forearm = new THREE.Vector3(), across = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const inverse = new THREE.Quaternion();
  function flexWrist(hand: THREE.SkinnedMesh) {
    // Match tangents on the palm and forearm sides. Centring all the
    // rotations on a single pivot would collapse the inside of the bend.
    forearm.copy(up).applyQuaternion(inverse.copy(hand.quaternion).invert());
    axis.crossVectors(up, forearm);
    const angle = Math.atan2(axis.length(), forearm.y);
    axis.normalize();
    across.crossVectors(axis, up);
    const half = bend * 0.001;
    const radius = half / Math.tan(Math.max(angle, 1e-6) * 0.5);
    for (let i = 0; i < curve.length; i++) {
      const t = (i + 1) / segments;
      const bone = curve[i], a = t * angle;
      bone.quaternion.setFromAxisAngle(axis, a);
      const h = half * (1 - 2 * t);
      if (angle < 1e-6) bone.position.set(0, 0, 0);
      else bone.position.copy(up).multiplyScalar(half - radius * Math.sin(a) - h * Math.cos(a))
        .addScaledVector(across, radius * (Math.cos(a) - 1) - h * Math.sin(a));
    }
  }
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
  const pressure = uniform(0), reverse = uniform(0), catchLight = uniform(0);
  const squeeze = uniform(0);
  const emitter = uniform(new THREE.Vector3());
  const flexion = attribute('flexion', 'vec3');
  // Short-range occlusion from the actual moving knuckles. A finger
  // sees the gap close on its neighbour before it rests on the palm.
  const links = digits.flatMap(({ pip, dip, tip }) => [
    { centre: uniform(new THREE.Vector3()), bone: pip, length: dip.position.y * 0.18 },
    { centre: uniform(new THREE.Vector3()), bone: dip, length: tip * 0.38 },
  ]);
  // Each spark hangs in a gap between adjacent digits. Its fourth
  // component carries the same instantaneous pulse to the skin shader.
  const spaces = side < 0 ? [[0, 1], [1, 2], [2, 3]] : [];
  const arcs = spaces.map(([a, b]) => ({ a, b, point: uniform(new THREE.Vector4(0, 0, 0, 0)) }));
  const gaps = arcs.map(({ a, b, point }) => ({ a, b, source: point.value }));
  const towardPalm = new THREE.Vector3(), bridge = new THREE.Vector3();
  // The palm is lit from inside the grasp. Project every bent joint
  // onto the segment from the skin to the spark and the counter-light.
  const source = emitter.sub(positionWorld).div(modelScale.x);
  const reach2 = dot(source, source).max(0.000001);
  const keyRay = vec3(-0.615, 0.531, -0.583);
  let stop: THREE.Node<'float'> = float(0), blocked: THREE.Node<'float'> = float(0);
  let cover: THREE.Node<'float'> = float(0);
  for (const [i, { centre }] of links.entries()) {
    const ray = centre.sub(positionWorld);
    const near = dot(ray, ray).mul(18300).add(0.53).reciprocal();
    const front = dot(normalWorld, ray.normalize()).mul(0.84).add(0.16).max(0);
    cover = cover.add(front.mul(near));
    const joint = ray.div(modelScale.x);
    const half = phalanges[Math.floor(i / 2)][3] * (i % 2 ? 0.000793 : 0.000954);
    const r2 = half * half;
    const t = dot(joint, source).div(reach2).clamp(0, 1);
    const miss = joint.sub(source.mul(t));
    const falloff = smoothstep(0.003, 0.012, t.mul(reach2.sqrt()));
    stop = stop.add(smoothstep(r2 * 1.49, r2 * 0.41, dot(miss, miss)).mul(falloff));
    const z = dot(joint, keyRay);
    const missKey = joint.sub(keyRay.mul(z));
    blocked = blocked.add(smoothstep(r2 * 1.98, r2 * 0.214, dot(missKey, missKey))
      .mul(smoothstep(0.002, 0.011, z)));
  }
  let flash: THREE.Node<'float'> = float(0);
  for (const { point } of arcs) {
    const travel = point.xyz.sub(positionWorld).div(modelScale.x);
    const square = dot(travel, travel).max(0.0000001);
    const cosine = dot(normalWorld, travel).div(square.sqrt()).clamp(-1, 1);
    const wrap = cosine.mul(0.74).add(0.36).max(0);
    flash = flash.add(wrap.mul(point.w).div(square.mul(7135).add(0.352)));
  }
  const caustic = side < 0 ? vertexStage(flash) : float(0);
  const cavity = vertexStage(cover.mul(0.77).add(1).reciprocal());
  const escape = vertexStage(stop.mul(-2.07).exp());
  const daylight = vertexStage(blocked.mul(-1.85).exp());
  const reliefMap = attribute('pads', 'vec4'), map = attribute('palmUV', 'vec4');
  const dorsal = reliefMap.x, nail = smoothstep(0.267, 0.749, reliefMap.z);
  const palm = reliefMap.z.negate().max(0);
  const skinUV = vec2(map.x.add(6 / 1254).oneMinus(), map.y);
  const backSkin = texture(hands, map.xy).bias(float(0.637)).rgb;
  const baseSkin = mix(texture(hands, skinUV).rgb, backSkin, dorsal);
  const print = texture(palmMap, map.zw).rgb;
  const flesh = mix(baseSkin, print.mul(vec3(0.927, 0.927, 0.961)), palm);
  const nailBed = print.mul(vec3(0.854, 0.923, 1.073)).add(vec3(0.099, 0.096, 0.084).mul(flexion.y));
  const hue = mix(vec3(0.354, 0.146, 0.079), flesh, smoothstep(0.025, 0.117, flesh.r.sub(flesh.b)));
  const paler = mix(hue, vec3(dot(hue, vec3(0.251, 0.661, 0.088))), 0.111);
  const stretch = squeeze.mul(flexion.x);
  const blanched = mix(paler, vec3(0.425, 0.214, 0.141), stretch.mul(0.123));
  // Pad ridges follow the distal phalanx around the side of the
  // fingertip. Rotate the loops a little as they run toward the nail.
  const padX = map.z.mul(1254).sub(1054).div(128);
  const padY = map.w.oneMinus().mul(1254).sub(211).div(128);
  const offset = padX.add(sin(padY.mul(2.94)).mul(0.086)).sub(0.173);
  const radius = length(vec2(offset, padY.mul(0.778).add(padX.mul(0.138))));
  const angle = radius.mul(82.36).add(padX.mul(6.217)).add(n2(skinUV.mul(132)).mul(0.533));
  const grooves = smoothstep(4.63, 1.86, fwidth(angle)).mul(dorsal.oneMinus())
    .mul(smoothstep(1.37, 0.836, radius)).mul(smoothstep(0.47, 0.597, reliefMap.w));
  const ridge = sin(angle).mul(grooves);
  const albedo = mix(blanched, nailBed, nail.mul(0.937)).mul(ridge.mul(0.201).add(1));
  const key = dot(normalWorld, vec3(-0.49, 0.84, 0.23)).mul(0.5).add(0.5);
  const fill = dot(normalWorld, vec3(0.58, 0.39, 0.71)).max(0);
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const pores = n2(map.xy.mul(381));
  const tiny = n2(skinUV.mul(937));
  const film = pores.mul(0.57).add(tiny.mul(0.29)).mul(palm.mul(-0.81).add(1))
    .add(flesh.r.mul(1.69)).mul(0.000023).mul(nail.mul(-0.88).add(1));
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
    .add(sheen.mul(dorsal).mul(key.pow(6)).mul(reliefMap.y).mul(0.197))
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
  const street = skin.mul(vec3(0.94, 0.974, 1.034)).mul(flexion.z.mul(-0.154).add(1)).add(amber).add(edgeLight)
    .add(vec3(1, 0.84, 0.559).mul(highlights)).mul(cavity).add(radiance).add(transmitted)
    .add(subsurface.mul(reliefMap.y).mul(cavity).mul(0.65))
    .add(vec3(1, 0.48, 0.19).mul(key.mul(0.278).add(heat.mul(0.56))).mul(rim.pow(4)));
  // In the countershot the same hand is silhouetted against the other
  // sky. Warm light comes through the webbing and the thin edge of each
  // finger. A softer blue reflection traces the dorsal tendons.
  const dawn = dot(coat, vec3(0.583, 0.628, 0.516)).max(0);
  const scatter = rim.pow(1.61).mul(dawn.mul(0.884).add(0.174)).mul(albedo.r.mul(1.283).add(0.662));
  const blue = dot(coat, vec3(-0.67, 0.489, -0.558)).max(0);
  const shadow = street.mul(vec3(0.289, 0.244, 0.282)).add(vec3(0.086, 0.123, 0.24).mul(blue.pow(4)).mul(sheen.add(0.413)))
    .add(vec3(1.484, 0.48, 0.091).mul(scatter.mul(0.91).add(dawn.pow(6))));
  // Recesses between the bent fingers stay almost unlit. Only skin
  // facing the spark and thin webs transmit the contact light.
  const inside = dot(dir, normalWorld).mul(0.61).add(0.39).clamp(0, 1);
  const reliefLight = dot(coat, dir).max(0).mul(sheen.add(0.51));
  const beam = inside.mul(reliefLight.add(0.14)).mul(albedo.r.mul(1.919).add(0.214)).mul(distance);
  const membrane = grazing.mul(rim.pow(1.54)).mul(padLight.mul(0.77).add(0.52));
  const coarse = sheen.mul(0.614).add(tiny.mul(0.078)).add(0.413);
  const rough = mix(coarse, flesh.g.mul(0.88).add(0.381), palm);
  const textureLight = albedo.r.mul(1.653).add(0.061).mul(rough);
  const leak = membrane.mul(1.143).add(beam.mul(0.513).mul(textureLight)).mul(cavity.mul(0.69).add(0.31));
  const wrap = vec3(1.8, 0.618, 0.146).mul(leak).add(radiance.mul(0.924).mul(rough));
  // The pulse reaches each distal pad through the skin. A narrow
  // reflection turns across the nail in the opposite direction.
  const pad = padLight.mul(cavity.mul(0.71).add(0.29));
  const lip = dot(coat, vec3(0.252, 0.923, -0.293)).max(0);
  const gold = lip.pow(6.7).mul(sheen.add(0.071)).mul(0.679).add(lip.mul(rim.pow(2.36)).mul(0.984));
  const gleam = rim.pow(4.76).mul(0.496).add(gold).mul(pad).mul(reliefMap.y)
    .mul(grazing.add(inside.mul(0.49)).add(0.239)).mul(sheen.add(0.42));
  const flood = vec3(1.918, 0.888, 0.298).mul(gleam).add(vec3(0.103, 0.029, 0.013)
    .mul(pad.mul(0.68).add(0.29)).mul(dorsal.oneMinus().mul(0.63).add(0.37)));
  const stopped = street.mul(vec3(0.419, 0.318, 0.266)).mul(cavity.mul(0.321).add(0.679))
    .add(wrap).add(flood).add(amber.mul(1.17)).add(nailBed.mul(nail).mul(0.158))
    .add(vec3(1, 0.801, 0.517).mul(nail).mul(spec.pow(116)).mul(0.439));
  // The rough palm and the damp nail plate see the same point of
  // light. The glow transmitted through the pad is much broader.
  const direct = escape.mul(0.896).add(0.104);
  const glaze = dot(coat, view.add(keyRay).normalize()).clamp(0, 1);
  const chalk = dot(coat, view.add(vec3(0.344, 0.543, 0.812)).normalize()).clamp(0, 1);
  const drop = smoothstep(0.413, 0.686, tiny.add(pores.mul(0.716))).mul(albedo.r.mul(1.19).add(0.439));
  const wet = dot(coat, keyRay).mul(0.654).add(0.375).max(0);
  const strip = wet.pow(3.21).mul(rim.pow(1.94)).mul(sheen.add(0.531));
  const shine = glaze.pow(51).mul(sheen.add(0.169)).add(strip.mul(1.73));
  const flare = vec3(2.07, 0.884, 0.289).mul(shine.mul(1.624).add(drop.mul(wet.pow(2)).mul(1.816)))
    .mul(daylight).mul(0.86).mul(nail.mul(-0.74).add(1));
  const plate = vec3(0.722, 0.609, 0.526).mul(nail)
    .mul(chalk.pow(143).mul(0.479).add(glaze.pow(36).mul(daylight).mul(0.697)));
  const back = dot(dir, normalWorld).negate().clamp(0, 1);
  const redness = back.add(rim.mul(0.784)).pow(2).mul(distance)
    .mul(smoothstep(0.45, 0.739, reliefMap.w)).mul(nail.mul(-0.76).add(1));
  const diffuse = vec3(1.58, 0.237, 0.039).mul(redness).mul(pressure).mul(0.623)
    .mul(cavity.mul(0.619).add(0.344)).mul(direct.mul(0.439).add(0.561));
  const shadowTone = vec3(0.689, 0.572, 0.561).mul(escape.mul(0.434).add(0.383));
  const reflectedSun = wrap.mul(direct).mul(vec3(0.904, 0.884, 0.932))
    .mul(flexion.z.mul(-0.414).add(1)).mul(0.668);
  const grit = vec3(1.724, 0.814, 0.337).mul(drop).mul(inside.pow(2)).mul(distance)
    .mul(pressure).mul(direct).mul(1.29);
  const sparkLight = vec3(1.72, 0.436, 0.049).mul(caustic).mul(cavity.mul(0.633).add(0.417))
    .mul(sheen.mul(0.817).add(0.577)).mul(0.478);
  // Transmission through the pad below the white edge of the nail.
  // Glancing wet areas keep their cooler pinpoints around the spark.
  const padTip = smoothstep(0.724, 0.921, reliefMap.w).mul(nail.mul(-0.88).add(1));
  const padHeat = dot(coat, dir).max(0).pow(2.94).mul(sheen.add(0.46)).mul(padTip);
  const ruby = vec3(2.04, 0.237, 0.016).mul(padHeat).mul(cavity.mul(0.79).add(0.244)).mul(1.13);
  const pearl = vec3(1.81, 1.289, 0.698).mul(drop).mul(grazing.add(wet).mul(0.61).add(0.21))
    .mul(pad.mul(0.89).add(0.23)).mul(0.295);
  const undertone = vec3(0.991, 0.943, 0.928).mul(pad.mul(-0.37).add(1)).mul(0.955);
  const lit = stopped.mul(shadowTone).add(reflectedSun).mul(undertone).add(flare.mul(0.914))
    .add(grit.mul(0.396)).add(plate.mul(0.86)).add(diffuse).add(sparkLight).add(ruby).add(pearl);
  // In the street, the high cool reflection rolls across the flexors
  // as the hand closes. Its roughness is higher than that of the nails.
  const smoothCoat = mix(normalWorld, coat, 0.343).normalize();
  const overcast = dot(smoothCoat, vec3(0.129, 0.739, 0.661)).clamp(0, 1);
  const pane = dot(smoothCoat, view.add(vec3(0.39, 0.71, 0.591)).normalize()).clamp(0, 1);
  const haze = vec3(0.383, 0.571, 0.886).mul(overcast.pow(4)).mul(sheen.add(0.42))
    .mul(flexion.x.mul(0.67).add(0.364)).mul(cavity).mul(0.331);
  const rain = vec3(0.713, 0.831, 1).mul(pane.pow(53).add(overcast.pow(25).mul(0.64)))
    .mul(sheen.mul(0.96).add(0.214)).mul(cavity).mul(0.427);
  const contact = smoothstep(0.41, 0.694, reliefMap.w).mul(squeeze).mul(0.691).min(0.9);
  const sideRim = dot(smoothCoat, vec3(-0.963, 0.22, -0.149)).max(0);
  const goldEdge = vec3(3.171, 1.035, 0.15).mul(sideRim.pow(8).mul(0.518).add(sky.pow(2)))
    .mul(rim.pow(1.83)).mul(sheen.add(0.481)).mul(cavity).mul(1.018);
  const top = dot(smoothCoat, view.add(vec3(0.583, 0.794, 0.116)).normalize()).max(0);
  const high = vec3(0.769, 0.877, 1).mul(top.pow(86).mul(1.53).add(pane.pow(116)))
    .mul(sheen.mul(0.53).add(0.147)).mul(cavity).mul(0.919);
  const copper = street.mul(vec3(0.769, 0.82, 0.923)).mul(dorsal.mul(0.22).add(0.787));
  const onStreet = copper.add(haze.mul(0.794)).add(rain.mul(0.844)).add(goldEdge).add(high)
    .mul(contact.oneMinus());
  const grounded = mix(onStreet, street, pressure);
  const exposed = side < 0 ? mix(grounded, lit, catchLight) : grounded;
  material.colorNode = mix(exposed, shadow, reverse);
  const hand = new THREE.SkinnedMesh(geo, material);
  trackExpression(fx, hand, material);
  hand.add(wrist);
  hand.updateMatrixWorld(true);
  hand.bind(fx.track(new THREE.Skeleton(bones)), new THREE.Matrix4());
  hand.frustumCulled = false;
  const dew = DEVICE.handheld ? undefined : beads(fx, hand, emitter, pressure, side);
  const core = uniform(new THREE.Vector3());
  const pipBend = [1.816, 1.624, 1.624, 1.437];

  function poseHand(time: number, grip: number, force: number, spread: number, backlight: number, catchLoad = 0) {
    reverse.value = backlight;
    if (dew) dew.visible = (time >= SHOT_TIME.FIST && time < SHOT_TIME.BOOTS)
      || (side < 0 && time >= SHOT_TIME.WEIGHT && time < SHOT_TIME.RELEASE);
    flexWrist(hand);
    pressure.value = force;
    catchLight.value = catchLoad;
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
      // Oppose the thumb across the palm, then let the outer digits
      // slip individually. Recover the contact first with the index.
      const escape = bell((time - 26.421 - i * 0.051) / 0.288);
      const recover = bell((time - 27.17 - i * 0.037) / 0.176);
      const draw = catchLoad * ((i < 2 ? -0.028 : 0.091) + 0.112 * escape - 0.031 * recover);
      const curl = smooth(grip - support - draw, -offset, 1 - offset);
      const tremor = (0.008 + 0.023 * force) * (1 - 0.71 * squeeze.value)
        * Math.sin(time * (12.2 + i * 0.72) + i * 3);
      if (thumb) {
        // Sweep out of the way of the index before crossing over the
        // second phalanx. The distal pad settles last against the fist.
        const closing = 1 - smooth(spread, 0.04, 0.83);
        const tuck = grip - catchLoad * (0.127 + escape * 0.071);
        const opposition = lerp(smooth(tuck, 0.13, 0.91), smooth(grip, 0.266, 0.853), closing);
        const sweep = closing * bell((grip - 0.571) / 0.262);
        mcp.rotation.set(-0.23 - 0.091 * catchLoad - (0.62 + 0.225 * closing) * opposition - 0.449 * sweep,
          mirror * (-0.71 - (0.41 + 0.204 * closing) * opposition - 0.034 * sweep),
          mirror * (splay - (0.94 - 0.64 * closing) * opposition + 0.378 * sweep + 0.16 * force + tremor + 0.118 * catchLoad), 'ZXY');
        pip.rotation.x = -0.085 - (0.59 - 0.083 * closing) * opposition + 0.331 * sweep - 0.072 * catchLoad;
        dip.rotation.x = -0.131 - (0.54 + 0.149 * closing) * curl + 0.048 * catchLoad;
      } else {
        // Stop the index just short of the ball of the opposed thumb.
        const cushion = i === 0 ? smooth(curl, 0.63, 0.943) : 0;
        const reaching = backlight * spread;
        const trace = reaching * bell((time - 13.127 - 0.069 * i) / 0.553);
        const fan = lerp(splay * (0.54 + 0.97 * spread + reaching * 0.388 + 0.329 * catchLoad),
          (i - 1.65) * (0.023 - 0.037 * catchLoad), curl);
        mcp.rotation.set(0.089 * spread - i * (0.052 + reaching * 0.013) - 1.197 * curl + 0.151 * cushion + tremor + trace * 0.112, 0, mirror * fan, 'ZXY');
        pip.rotation.x = -0.092 - i * 0.056 - pipBend[i] * curl + 0.087 * cushion + 1.6 * tremor - reaching * (0.052 + 0.022 * i) + 0.117 * trace;
        dip.rotation.x = -0.042 - 1.14 * curl - 0.4 * tremor;
      }
    }
    hand.updateWorldMatrix(false, true);
    core.value.set(0, 0.045, 0.001).applyMatrix4(hand.matrixWorld);
    for (const link of links) link.centre.value.set(0, link.length, 0).applyMatrix4(link.bone.matrixWorld);
    // The second wave reaches the ring finger as the grip gives way.
    const pulseTime = time - SHOT_TIME.WEIGHT;
    for (const [i, { a, b, source }] of gaps.entries()) {
      if (catchLoad <= 0) { source.w = 0; continue; }
      const phase = i * 1.65 + pulseTime * (8.59 - 0.41 * i);
      const u = 0.476 + 0.201 * Math.sin(phase);
      bridge.lerpVectors(links[2 * a + 1].centre.value, links[2 * b + 1].centre.value, u);
      towardPalm.setFromMatrixColumn(hand.matrixWorld, 2).multiplyScalar(-0.0038 - 0.0033 * Math.cos(phase * 0.73));
      const reach = 0.047 + 0.028 * Math.cos(phase * 1.317);
      bridge.lerp(emitter.value, reach).add(towardPalm);
      const shift = 2 - i;
      const first = bell((pulseTime - 0.122 - shift * 0.104) / 0.115);
      const second = bell((pulseTime - 0.821 - (2 - shift) * 0.079) / 0.096);
      const after = bell((pulseTime - 1.342 + 0.122 * i) / 0.134);
      const amp = 0.111 + 0.061 * Math.cos(phase * 1.53) + 0.725 * first + 0.968 * second + 0.561 * after;
      source.set(bridge.x, bridge.y, bridge.z, amp * catchLoad);
    }
  }
  const tips = digits.map(({ dip, tip }) => ({ joint: dip, length: tip }));
  return { hand, poseHand, tips, gaps, knuckles: [core, ...links.map(link => link.centre)] };
}
