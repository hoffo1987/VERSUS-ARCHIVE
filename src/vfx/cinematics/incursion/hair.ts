import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, cameraPosition, cameraProjectionMatrix, cos, cross, dot, exp, float, fract, length, mix,
  modelWorldMatrix, modelWorldMatrixInverse, positionGeometry, positionLocal, positionPrevious, positionWorld,
  screenSize, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4, vertexStage,
} from 'three/tsl';
import { DEVICE } from '../../../engine/device';
import { n2 } from '../../../engine/noise';
import { SHOT_TIME } from './blocking';
import { scalpSurface } from './scalp';
import { addHairline } from './hairline';
import { addUndercoat } from './undercoat';
import { lockMap } from './atlas';
import { fibres, GUIDE_POINTS, makeGroomSolver, type ForeheadLight, type Guide } from './groom';
import { mulberry32 } from '../../../game/pool';
import type { FxScope } from '../../VFXManager';

type Point = [number, number, number];
type Motion = THREE.Node<'vec4'>;
type V3 = THREE.Node<'vec3'>;
const tau = 2 * Math.PI;
const smooth = THREE.MathUtils.smoothstep;

/**
 * Guides in millimetres, relative to the head joint. Start inside the skull.
 * The part sits right of centre and sweeps back across the crown. The temples
 * turn away from the face before the locks break into smaller curls.
 */
function groom(skull: THREE.SphereGeometry) {
  const { plant } = scalpSurface(skull);
  const random = mulberry32(74933);
  const jitter = (amount: number) => (2 * random() - 1) * amount;
  const xyz: number[] = [], st: number[] = [], tangent: number[] = [];
  const offsets: number[] = [];
  const locks: number[] = [], indices: number[] = [], fringe: number[] = [];
  const point = new THREE.Vector3(), axis = new THREE.Vector3(), binormal = new THREE.Vector3();
  const direction = new THREE.Vector3(), previous = new THREE.Vector3(), vertex = new THREE.Vector3();
  const guides: Guide[] = [], guideUV: number[] = [];
  const samples = Array.from({ length: 121 }, () => new THREE.Vector3());

  // A dense core, smaller overlapping ribbons, then separate hairs released
  // from that same guide. Each family shares phase and initial direction.
  function lock(radius: number, release: number, ...guide: Point[]) {
    const path = guide.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    plant(path, radius);
    const curve = new THREE.CatmullRomCurve3(path);
    const strandCount = radius < 2 ? DEVICE.handheld ? 2 : 6 : DEVICE.handheld ? 9 : 21;
    const steps = (guide.length - 1) * (DEVICE.handheld ? 6 : 10);
    const phase = random() * tau;
    const undercoat = guide[0][2] < 0;
    const rate = 0.8 + random() * 0.4;
    const row = guides.push({ path: curve, phase, give: release * rate, radius }) - 1;
    for (let k = 0; k < strandCount; k++) {
      const free = k >= (DEVICE.handheld ? 5 : 10) || radius < 2;
      const halfWidth = free ? 0.097 + random() ** 3 * 0.094 : k === 0 ? radius * 0.392
        : k === 1 ? radius * 0.246 : radius * (0.033 + 0.077 * random());
      const length = k ? 0.77 + 0.23 * random() : 1;
      const seed = random();
      const roll = jitter(0.74);
      const azimuth = k * 2.4 + phase;
      const spread = k ? radius * (free ? 0.71 + random() * 1.48 : 0.336 + random() * 1.08) : 0;
      const curl = 2.1 + random() * 4.1;
      const loosen = k ? jitter(radius < 2 ? 3 : free ? 11 : 5.2) : 0;
      const flow = phase + jitter(free ? 0.65 : 0.18);
      const drag = release * rate * (free ? 1 + random() * 0.42 : 1);
      const tone = (undercoat ? 0.73 : 0.92) * (0.62 + 0.67 * random());
      // The centre splits into uneven, twisting locks before the ends
      // catch the wind. Keep their inertia and planted guide in common,
      // but never let a single flat strip cross the whole silhouette.
      const groups = free || k > 1 ? 1 : DEVICE.handheld ? 2 : k ? 3 : 4;
      for (let l = 0; l < groups; l++) {
        const offset = (l * 2 + 1) / groups - 1;
        const tint = (seed + l * 0.61803398875) % 1;
        const stripWidth = groups === 1 ? halfWidth : halfWidth * (1.01 + 0.31 * tint) / groups;
        const opaqueEnd = 0.406 + 0.153 * tint - 0.058 * k;
        const start = xyz.length / 3;
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          const p = curve.getPoint(u * length, samples[i]);
          const angle = azimuth + u * curl;
          const width = spread * (0.161 + 0.839 * smooth(u, 0, 0.39));
          const stray = loosen * smooth(u, 0.22, 1);
          p.x += width * Math.cos(angle) + stray * Math.sin(17 * u + flow);
          p.y += width * Math.sin(angle) + stray * Math.cos(13 * u + roll);
          p.z += width * Math.sin(angle * 1.7) + stray * Math.sin(11 * u);
          if (groups > 1) {
            const open = smooth(u, 0.041, 0.278) * halfWidth;
            const wave = u * (10.4 + 8.7 * tint) + phase;
            const part = angle + roll + 0.29 * Math.sin(wave);
            const scatter = offset * (1.11 + 0.417 * Math.cos(wave * 0.73)) + 0.14 * Math.sin(wave * 1.37);
            p.x += open * (scatter * Math.cos(part) + 0.219 * Math.sin(1.71 * wave));
            p.y += open * (scatter * Math.sin(part) + 0.246 * Math.cos(wave + roll));
            p.z += open * (offset * Math.sin(part + wave * 0.63) + 0.28 * Math.sin(wave + tint * 4.93));
          }
        }
        for (let i = 0; i <= steps; i++) {
          const u = i / steps;
          point.copy(samples[i]);
          direction.subVectors(samples[Math.min(i + 1, steps)], samples[Math.max(i - 1, 0)]).normalize();
          // Keep the frame continuous even when a curl turns towards the lens.
          // Parallel transport along each curve. Rebuilding the normal
          // from the view axis at every sample makes a Z-facing lock flip.
          if (i) axis.copy(previous).addScaledVector(direction, -previous.dot(direction));
          if (!i || axis.lengthSq() < 0.0001) {
            axis.set(-direction.y, direction.x, 0);
            if (axis.lengthSq() < 0.006) axis.set(1, 0, 0).addScaledVector(direction, -direction.x);
            if (i && previous.dot(axis) < 0) axis.negate();
          }
          axis.normalize();
          previous.copy(axis);
          binormal.crossVectors(direction, axis).normalize();
          const invStep = Math.min(115, 2000 * (GUIDE_POINTS - 1) * length / steps
            / Math.max(0.1, samples[Math.min(i + 1, steps)].distanceTo(samples[Math.max(i - 1, 0)])));
          const angle = roll + offset * 0.467 + (free ? 0.24 : 0.446) * Math.sin(9 * u + azimuth);
          const taper = (0.274 + 0.726 * smooth(u, 0, 0.215)) * (1 - smooth(u, free ? 0.79 : 0.49, 1));
          const narrow = k < 2 && !free ? 1 - 0.71 * smooth(u, 0.208, 0.63) : 1;
          const size = stripWidth * (0.02 + taper) * narrow * (1 + 0.14 * Math.sin(14 * u + phase));
          for (const sign of [-1, 1]) {
            vertex.copy(point).addScaledVector(axis, sign * size * Math.cos(angle))
              .addScaledVector(binormal, sign * size * Math.sin(angle));
            xyz.push(vertex.x * 0.001, vertex.y * 0.001, vertex.z * 0.001);
            tangent.push(direction.x, direction.y, direction.z, invStep);
            offsets.push((vertex.x - point.x) * 0.001, (vertex.y - point.y) * 0.001, (vertex.z - point.z) * 0.001);
            st.push(u, sign);
            guideUV.push((0.5 + (GUIDE_POINTS - 1) * u * length) / GUIDE_POINTS, row + 0.5);
            locks.push(flow + offset * 0.44, drag, tone * (1 + offset * 0.137), free ? seed + 2 : k < 2 ? tint : seed + 1);
          }
          const a = start + i * 2;
          // Fine strands and roots fade over the skin. The remaining lengths
          // are solid depth occluders, including on the far side of the head.
          const target = free || k > 1 || u <= 0.208 + 0.084 * tint || u > opaqueEnd ? fringe : indices;
          if (i) target.push(a - 2, a, a - 1, a - 1, a, a + 1);
        }
      }
    }
  }

  // A single, off-centre roll over the brow, combed towards the wind.
  for (let i = 0; i < 7; i++) {
    const x = 41 - i * 13;
    const h = 145 - i + jitter(7);
    lock(10, 0.91, [x, 63, 84], [x - 4, 82 + jitter(3), 107 - i * 1.8],
      [x - 17, 107, 101 - i * 3], [x - 39, h - 9, 71 - i * 3], [x - 61, h - 12, 25],
      [-105 + jitter(10), 98, 8 - i * 8], [-128 + jitter(10), 64, -21 - i * 8],
      [-120, 17, -63], [-146 + jitter(13), -26, -76], [-132, -102, -83], [-151, -136, -112]);
  }
  // Fill the rear silhouette, with long, weighted hair at the nape.
  for (let i = -5; i <= 5; i++) {
    const x = i * 15, offset = 0.006 * x * x;
    lock(15, 0.6, [x * 0.72, 93 - offset, -16], [x, 141 - offset, -29],
      [x - 19, 122 - offset, -83], [x * 1.34, 86 - offset, -124],
      [x * 1.47 + jitter(10), 16, -142 + offset], [x * 1.35 - 13, -38, -146 + offset],
      [x * 1.64 + jitter(9), -103, -123 + offset], [x * 1.62, -178 + jitter(19), -112]);
  }
  // Overlapping banks at the temples. The first locks are brushed back,
  // leaving the ends of the eyebrows and the cheekbones clear.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const edge = 93 + 4.6 * i;
      const z = 75 - 15 * i;
      const bend = jitter(16), fall = jitter(31);
      const x = (n: number) => s * (edge + n);
      const begin = s > 0 ? 30 + i * 4 : -42 - i * 3;
      lock(10 + random() * 4, 0.83,
        [begin, 56, 68 - i * 6], [begin + 18 * s, 81 + i * 3, 93 - i * 9],
        [x(-13), 95 + jitter(10), z], [x(12 + bend), 65 + jitter(12), z - 11],
        [x(7 - bend * 0.4), 15, z - 26], [x(27 + bend), -21 + jitter(14), z - 22],
        [x(11), -67 + fall * 0.6, z - 51], [x(21 + bend), -107 + fall, z - 68],
        [x(-8 + bend), -141 + fall, z - 73], [x(12), -155 + fall, z - 94]);
    }
    // Fine, irregular S curls on the silhouette. Use fewer on the lee side.
    for (let i = 0; i < (s < 0 ? 8 : 5); i++) {
      const y = 105 - i * 19;
      const z = 51 - i * 13 + jitter(17);
      const out = 126 + jitter(12);
      lock(1.03, 1.05, [65 * s, y - 11, z], [110 * s, y, z + 11], [out * s, y + 21, z],
        [(out + 33) * s, y + 15, z - 6], [(out + 31) * s, y - 16, z - 25],
        [(out + 11) * s, y - 33, z - 34], [(out + 9) * s, y - 62, z - 56],
        [(out + 43) * s, y - 73, z - 68]);
    }
  }
  // More exposed strands break the compact front into separate lengths.
  lock(3.2, 0.67, [-21, 64, 105], [-48, 89, 112], [-82, 62, 93], [-80, 31, 98],
    [-105, 10, 78], [-137, 13, 61], [-150, -13, 26], [-119, -45, 28]);
  lock(1.2, 0.39, [30, 65, 106], [45, 77, 116], [76, 51, 96], [90, 23, 86],
    [109, 12, 94], [125, -17, 81], [114, -33, 73]);
  lock(1.6, 0.65, [24, 76, 96], [19, 116, 101], [-17, 151, 75], [-55, 153, 43],
    [-95, 140, 51], [-124, 151, 33], [-139, 143, 4]);
  // The mapped brow already has a natural hairline at y ≈ 74 mm. Blend
  // into it with fine overlapping growth, then break it with a loose curl.
  for (let i = 0; i < 13; i++) {
    const x = 35 - i * 7;
    const z = 113 - x * x * 0.007;
    lock(0.82, 0.26, [x, 66, z - 10], [x - 4, 80 + jitter(4), z],
      [x - 12, 96 + jitter(5), z + 5], [x - 29, 119 + jitter(7), z - 7],
      [x - 49, 129 + jitter(10), z - 32], [x - 71, 117 + jitter(12), z - 65]);
  }
  lock(1.5, 0.18, [36, 76, 87], [28, 91, 112], [10, 71, 123], [-11, 39, 130],
    [-39, 20, 118], [-64, 21, 104], [-78, 4, 103], [-73, -22, 111]);
  lock(1.22, 0.21, [-49, 74, 88], [-65, 73, 102], [-67, 45, 114], [-58, 25, 117],
    [-78, 8, 102], [-85, -15, 98], [-73, -34, 102]);

  // The short side of the part runs back towards the crown. Lay a second
  // row along its ridge so the profile stays covered on the downward glance.
  for (let i = 0; i < 7; i++) {
    const x = 26 + i * 6;
    const h = 141 - 0.0045 * x * x;
    lock(10, 0.31, [x, 65, 45], [x, 93, 79 - 4 * i], [x - 3, h - 9, 64 - 4 * i],
      [x - 13, h + jitter(4), 29], [x - 17, h - 7, -21], [x, h - 28, -87],
      [x + 31, 49, -106], [x + 34, 19, -113]);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 5; i++) {
      const e = side * (76 + i * 6);
      lock(0.82, 0.58, [e * 0.72, 72, 57], [e, 83 + jitter(12), 80],
        [e + 10 * side, 46, 69 + jitter(10)], [e + 2 * side, 8, 64],
        [e + 25 * side, -41, 45], [e + 10 * side, -79, 10], [e + 14 * side, -104, -2]);
    }
  }

  // Overlap the two banks above the receding hairline. This is most
  // visible on a low-angle light as the head pitches all the way forward.
  for (let i = 0; i < 6; i++) {
    const x = 4 + 8.5 * i;
    const h = 146 + jitter(4);
    lock(7.7, 0.43, [x, 65, 77], [x + 1, 84, 105 - 1.6 * i], [x - 11, 124, 77],
      [x - 33, h, 43], [x - 51, h + 1, 3], [x - 71, h - 16, -39],
      [x - 105, 88, -61], [x - 111, 35, -94], [x - 126, -29, -85]);
  }
  for (let i = 0; i < 10; i++) {
    const x = i * 14 - 68;
    const w = jitter(27);
    const z = x * x * 0.004;
    lock(3.2 + random() * 4.5, 1.05, [x, 78, -69], [x + w, 51, -119 + z], [x - 19, 9, -145 + z],
      [x + 12, -38, -157 + z], [x + 31 + w, -64, -159 + z],
      [x + 16, -104, -153 + z], [x - 14, -123, -151 + z], [x, -163 + jitter(19), -129]);
  }
  // A staggered intermediate layer joins the longer crown sweep to the
  // lower waves. These locks start behind the ear, so the crosswind never
  // drags a length from one side of the hairline through the other.
  for (let i = 0; i < 10; i++) {
    const z = i * 14 - 84;
    const h = 16 + jitter(28);
    lock(6.6 + random() * 4.3, 0.63 + 0.31 * random(),
      [-66, h + 57, z], [-88, h + 46, z + 6], [-106, h + 21, z + 15],
      [-134 + jitter(15), h, z + 4], [-123, h - 24, z - 11],
      [-156 + jitter(14), h - 46, z + 3], [-148 + jitter(16), h - 83, z - 26],
      [-183, h - 109, z - 14], [-174, h - 144, z - 51]);
  }
  // Longer lengths from behind the ears. They turn in the slipstream and
  // trail the crown when he looks over his shoulder. The windward bank
  // folds against the nape, the opposite side opens into separate curls.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const root = 72 - 13 * i;
      const drift = jitter(19);
      const z = -24 - i * 14;
      const side = (x: number) => s * (x - 3 * i);
      lock(4.2 + random() * 4.1, 1.26,
        [s * 72, root, z], [side(115), root + 17, z - 11],
        [side(134), root + 6, z - 43], [side(126), root - 31 + drift, z - 72],
        [side(163), root - 56, z - 84], [side(181), root - 44 + drift, z - 109],
        [side(169), root - 82 + drift, z - 137], [side(177), root - 129, z - 129],
        [side(208), root - 157 + drift, z - 151], [side(183), root - 185, z - 169],
        [side(173), root - 176 + drift, z - 158]);
    }
  }
  // Lay short curls across the nape, all the way to the edge of the
  // collar. Each channel has a distinct arc, phase and length. Stagger
  // the crests so a horizontal ridge never crosses the entire occiput.
  for (let i = 0; i < 17; i++) {
    const f = (i - 8) / 8;
    const h = 63 + jitter(34);
    const fall = 184 + jitter(39) - 16 * f * f;
    const angle = 2.71 * i + jitter(1.7);
    const wave = 6.31 + random() * 5.3;
    const reach = 9 + random() * 12;
    const path: Point[] = [];
    for (let j = 0; j <= 10; j++) {
      const t = j / 10;
      const a = angle + wave * t;
      const x = f * (62 + 20 * t) + 22 * Math.sin(t * 3.5 + 2.2 * f)
        + reach * Math.sin(a) * (0.32 + t);
      const y = h - (fall + h - 54) * t + 6.7 * Math.cos(a * 1.53);
      const z = -93 - 45 * smooth(t, 0, 0.23) - 12 * Math.sin(a + 0.43)
        + 0.0043 * x * x + 23 * t;
      path.push([x, y, z]);
    }
    lock(6.7 + 4.9 * random(), 0.193 + 0.32 * random(), ...path);
  }

  // Intermediate diagonals carry the crown into the waves behind each
  // ear. The shorter right bank folds towards the neck under pressure.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const u = i / 6;
      const h = 93 - u * 91 + jitter(11);
      const x = (n: number) => sign * (n + 11 * u);
      const drift = jitter(17);
      const z = -45 - 39 * u;
      lock(6.4 + random() * 4.6, 0.22 + 0.38 * random(),
        [x(58), h, z], [x(80), h + 4, z - 11],
        [x(88), h - 16, z - 23], [x(94 + drift * 0.72), h - 36, z - 41],
        [x(84), h - 67, z - 64 + drift], [x(99 + drift), h - 91, z - 53],
        [x(109), h - 106, z - 32 + drift], [x(92), h - 139, z - 37],
        [x(84 + drift), h - 151 + drift, z - 65], [x(115), h - 182, z - 57]);
    }
  }
  // A low layer grows behind the temples and runs to the shoulder.
  // Vary the cut and turn of each lock. The inner curls stay heavy, the
  // free ends on the leeward side can stream well past the silhouette.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < (sign > 0 ? 7 : 9); i++) {
      const w = i / 8;
      const x = (n: number) => sign * (n + 16 * Math.sin(i * 3.25 + 0.73));
      const z = 29 - 91 * w, fall = jitter(29);
      const drift = 11 + 42 * w;
      const sweep = jitter(16);
      lock(3.21 + random() * 2.67, 0.48 + 0.64 * w,
        [sign * 73, 82 - w * 53, z], [x(101), 65 - w * 41, z + 4],
        [x(117), 32, z - 11], [x(115 + sweep), -8, z - 28],
        [x(141 + 0.46 * sweep), -51, z - 41],
        [x(119 + drift), -75 + fall, z - 65],
        [x(94 + drift), -112, z - 73], [x(115 + drift), -157 + fall, z - 94],
        [x(148 + drift), -171 + fall, z - 88],
        [x(152 + drift - sweep), -213 + fall, z - 72],
        [x(121 + drift), -233 + fall, z - 89], [x(111 + drift), -219 + fall, z - 116]);
    }
  }
  // A low over-ear layer joins the sideburns to the long loose locks.
  // Each lock takes a different route over the ear, with a shorter fall
  // on the windward side. The roots stay embedded during the turn.
  for (const sign of [-1, 1]) {
    const x = (n: number) => sign * n;
    for (let i = 0; i < 8; i++) {
      const w = i / 7, h = 30 + 46 * w, z = 45 - 28 * w;
      const r = jitter(8);
      lock(5.8 + random() * 3.6, 0.27 + 0.23 * w, [x(80), h, z], [x(90), h + 4, z - 7],
        [x(98 + r), h - 4, z - 20], [x(109), h + 8, z - 46],
        [x(106 + r), h + 5, z - 77], [x(94 - r), h - 24, z - 102],
        [x(102), h - 52, z - 109 + r], [x(125 + r), h - 72, z - 111],
        [x(126 + jitter(14)), h - 81 + jitter(17), z - 92], [x(108), h - 133, z - 93]);
    }
    for (let i = 0; i < 6; i++) {
      const y = 41 + jitter(24), z = 57 - 9 * i;
      const f = jitter(21);
      lock(1.37, 0.496, [x(74), y, z], [x(87), y + 6, z - 1], [x(94), y - 11, z - 1],
        [x(106), y - 24, z - 9], [x(104), y - 67, z - 20 + f], [x(89), y - 86 + f, z - 9],
        [x(98 + f), y - 112, z - 21]);
    }
  }
  // A staggered fan from behind the crown tucks into the nape before
  // its tips catch the crosswind. Between the two banks the lowest curls
  // follow the collar and hide the line where the longer locks divide.
  for (let i = 0; i < 13; i++) {
    const s = i / 6 - 1;
    const r = 91 * s, a = jitter(8);
    const v = 12 * Math.sin(s * 5 + a);
    const speed = 0.41 + 0.58 * (i % 3) / 2;
    const cut = 0.0061 * r * r;
    const fall = jitter(18);
    lock(4.3 + random() * 4.1, speed, [r * 0.68, 96 - 0.7 * cut, -84],
      [r * 0.76 + a, 87 - cut, -116], [r + v, 61 - 0.52 * cut, -141 + 0.68 * cut],
      [r + 9 + a, 33 + v, -151 + cut], [r - 7, 6 + a, -162 + 1.07 * cut],
      [r + a - 13, -12 + v, -163 + cut], [r + v, -43 + v, -148 + cut],
      [r + 22 + a, -74 - a, -165 + cut], [r + 36 - v, -78 + fall, -189 + cut],
      [r + 32 + v, -119 + fall, -202 + 0.56 * cut], [r + 5 + a, -128 + fall, -216 + 0.47 * cut],
      [r - 7 + a, -153 + fall, -226 + 0.33 * cut]);
  }
  const geometry = new THREE.BufferGeometry();
  for (let i = 1; i < guideUV.length; i += 2) guideUV[i] /= guides.length;
  geometry.setAttribute('lattice', new THREE.Float32BufferAttribute(guideUV, 2));
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
  geometry.setAttribute('offset', new THREE.Float32BufferAttribute(offsets, 3));
  geometry.setAttribute('hairTangent', new THREE.Float32BufferAttribute(tangent, 4));
  geometry.setAttribute('lock', new THREE.Float32BufferAttribute(locks, 4));
  geometry.setIndex(indices.concat(fringe));
  geometry.addGroup(0, indices.length, 0);
  geometry.addGroup(indices.length, fringe.length, 1);
  geometry.computeVertexNormals();
  return { geometry, guides };
}

/** Wind follows the length of the lock. The portion still against the scalp
 * is pinned. Longer lengths stretch down the back, then swing to his left. */
export function createHair(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, forehead: ForeheadLight) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, fog: false, alphaTest: 0.349,
  }));
  const motion = uniform(new THREE.Vector4());
  const last = uniform(new THREE.Vector4());
  const heat = uniform(0);
  const s = uv().x;
  const lock = attribute('lock', 'vec4');
  const seed = fract(lock.w);
  const fineHair = smoothstep(1.71, 2, lock.w);
  const strand = attribute('hairTangent', 'vec4');
  const { geometry, guides } = groom(head.geometry);
  const solver = makeGroomSolver(fx, guides, forehead);
  const control = attribute('lattice', 'vec2');
  const free = smoothstep(0.23, 0.99, s).mul(lock.y);
  // Transport the original cross-section on the deformed tangent. Without
  // this turn, a strand hanging vertically collapses to a triangle when it
  // swings through ninety degrees. Use the same frame on both edges.
  const side = attribute('offset', 'vec3');
  // A true subpixel fibre vanishes intermittently as the lens orbits. A
  // camera-facing strip covers the nearest samples and attenuates opacity
  // by the ratio of physical to projected width, including at the tip.
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const toEye = eye.sub(positionGeometry.sub(side));
  const scale = cameraProjectionMatrix.mul(vec4(0, 1, 0, 0)).y.mul(screenSize.y);
  const radius = length(side);
  const footprint = length(toEye).mul(2.41).div(scale);
  const thickness = footprint.max(radius);
  const coverage = vertexStage(radius.div(thickness.max(0.000001)));
  const spread = vec2(0.5 / GUIDE_POINTS, 0);
  const localDirection = (table: THREE.DataTexture) => {
    const a = texture(table, control.sub(spread)).level(float(0)).xyz;
    const b = texture(table, control.add(spread)).level(float(0)).xyz;
    return strand.xyz.add(b.sub(a).mul(strand.w)).normalize();
  };
  const bend = localDirection(solver.map);
  const flow = (state: Motion, table: THREE.DataTexture, direction: V3) => {
    const phase = s.mul(13).sub(state.x.mul(5.1)).add(lock.x);
    const curl = sin(phase).add(sin(phase.mul(1.84).add(seed)).mul(0.4));
    const flutter = state.y.mul(0.0061).add(0.00217).mul(free).mul(fineHair.mul(0.83).add(0.24));
    const deflection = texture(table, control).level(float(0)).xyz;
    const k = cross(strand.xyz, direction);
    const delta = cross(k, side);
    const turn = delta.add(cross(k, delta).div(dot(strand.xyz, direction).add(1).max(0.09)));
    const across = cross(toEye, direction);
    const faceEye = across.div(length(across).max(0.0001)).mul(thickness.mul(uv().y)).sub(side);
    return deflection.add(mix(turn, faceEye, smoothstep(1.977, 2, lock.w)))
      .add(vec3(curl, cos(phase), sin(phase.mul(0.78))).mul(flutter));
  };
  // Supply the previous deformation to the velocity buffer, including the
  // movement relative to the head. This also keeps thin flyaways in focus.
  const deform = Fn as unknown as (fn: (builder: { needsPreviousData(): boolean }) => V3) => () => V3;
  mat.positionNode = deform((builder) => {
    if (builder.needsPreviousData()) positionPrevious.assign(positionLocal.add(flow(last, solver.previous, localDirection(solver.previous))));
    return positionLocal.add(flow(motion, solver.map, bend));
  })();

  // Multiple fibre scales sampled along each ribbon. Mip filtering keeps
  // the threads stable when they fall below a pixel in the wide shot.
  const v = uv().y;
  const parting = sin(s.mul(15.7).add(seed.mul(7.21)).add(v.mul(4.7))).mul(0.047);
  const line = v.add(s.mul(13).add(lock.x).sin().mul(0.049)).add(sin(s.mul(21).add(seed.mul(6))).mul(0.039))
    .add(parting);
  const lane = seed.mul(4).floor();
  const comb = texture(fibres, vec2(line.mul(0.472).add(0.5).clamp(0, 1).add(lane).mul(0.25), s)).bias(float(-0.88));
  // Vary the strip of fibres assigned to each lock. The fine strands
  // have their own coverage, so only broad ribbons use the optical map.
  const part = seed.mul(0.318).add(0.341);
  const strip = line.mul(seed.mul(0.047).add(0.126)).add(part);
  const grain = texture(lockMap, vec2(strip, s.mul(0.86).oneMinus())).bias(float(-0.74));
  const streak = grain.r.mul(2.28).add(0.371).clamp(0.31, 1.86);
  const bundle = n2(vec2(line.mul(4).add(lock.x), s.mul(2.8)));
  const fibre = mix(comb.r.mul(1.37).add(grain.r.mul(1.33)).sub(0.802), bundle.mul(0.79), fineHair);
  // On MSAA the fragment centre may be outside a sub-pixel triangle.
  // Never extrapolate the high powers in the edge lobe or the blend
  // weight beyond the two sides of the physical strand.
  const edge = abs(v).min(1);
  const middle = smoothstep(1, 1.01, lock.w).mul(fineHair.oneMinus());
  const density = smoothstep(0.98, 0.449, edge).mul(0.77).add(0.23);
  const body = edge.pow(3).oneMinus().mul(0.29).add(comb.a.mul(0.889)).add(bundle.mul(0.14)).mul(density);
  mat.opacityNode = body.mul(streak.mul(0.52).add(0.61));
  const scatter = fibre.mul(1.24).add(0.875).max(0.238).mul(lock.z).mul(bundle.mul(0.49).add(0.91));
  const roots = smoothstep(0.031, 0.286, s).mul(0.56).add(0.44);
  const height = positionLocal.y;
  const split = smoothstep(-0.095, 0.064, positionLocal.x);
  const reverse = motion.z;
  const open = smoothstep(0.075, 0.157, abs(positionLocal.x).add(height.max(0).mul(0.48)))
    .max(smoothstep(0.098, 0.153, height))
    .max(smoothstep(-0.109, -0.164, positionLocal.z).mul(reverse).mul(0.496));
  const light = mix(vec3(0.24, 0.34, 0.53), vec3(1.38, 0.61, 0.22), split);
  const rim = mix(light, vec3(1.57, 0.74, 0.292), heat.max(reverse));

  // Anisotropic reflection from the fibre tangent, with separate cuticle
  // and scattered lobes. Back-illumination peaks at the free tips.
  const tangent = vertexStage(modelWorldMatrix.mul(vec4(bend, 0)).xyz.normalize());
  const view = cameraPosition.sub(positionWorld).normalize();
  const half = view.add(vec3(0.81, 0.57, -0.22)).normalize();
  const angle = dot(tangent, half).add(bundle.mul(0.137)).add(comb.g.sub(0.5).mul(0.41))
    .add(seed.sub(0.5).mul(0.16)).add(parting.mul(1.13));
  const gloss = exp(angle.mul(angle).mul(-66));
  const reflected = exp(angle.add(0.19).mul(angle.add(0.19)).mul(-11));
  const diffuse = vec3(0.079, 0.039, 0.019).mul(reflected.add(0.87)).mul(heat.mul(0.31).add(1));
  const halo = open.mul(heat.mul(0.47).add(reverse.mul(0.34)).add(0.24))
    .mul(fineHair.mul(0.482).add(reflected.mul(0.18)).add(edge.pow(4).mul(0.36)).add(0.047));
  const sheen = gloss.mul(0.213).add(reflected.mul(0.052)).mul(open.add(0.36));
  const sunward = positionLocal.x.mul(reverse.mul(2).sub(1));
  const sunset = smoothstep(0.098, 0.193, sunward).mul(smoothstep(-0.186, 0.067, height));
  const reflection = dot(tangent, view.add(vec3(-0.69, 0.43, -0.42)).normalize());
  const glint = exp(reflection.mul(reflection).mul(-30));
  const transmission = vec3(1.42, 0.702, 0.305).mul(sunset)
    .mul(glint.mul(0.32).add(fineHair.mul(0.644)).add(edge.pow(6).mul(0.106)).add(0.041));
  // Forward scatter at the feathered edges. A warm floor behind the
  // ear keeps individual fibres legible against a sunlit background.
  const dawn = open.mul(smoothstep(0.28, 0.79, s)).mul(sunward.mul(3).add(0.52).clamp(0, 1));
  const bleed = vec3(0.268, 0.117, 0.039).mul(dawn).mul(fineHair.add(0.75)).mul(edge.add(0.45));
  // A secondary, narrower lobe travels across fibres within the lock.
  // Leave the spaces between the lit threads dark in the counterlight.
  const skew = angle.add(comb.b.sub(0.682).mul(0.68)).sub(0.062);
  const lobe = exp(skew.mul(skew).mul(-133)).mul(smoothstep(0.29, 0.76, comb.r));
  const shine = vec3(1.232, 0.858, 0.463).mul(lobe).mul(open.mul(0.56).add(0.14))
    .mul(fineHair.mul(-0.51).add(1)).mul(heat.mul(0.65).add(0.74));
  const plume = comb.a.mul(0.57).add(0.583).mul(comb.r.mul(1.04).add(0.68));
  const lightPath = vertexStage(texture(solver.map, control).level(float(0)).w);
  const tinted = vec3(0.438, 0.413, 0.363).add(vec3(0.636, 0.643, 0.623).mul(lightPath));
  const shafts = transmission.mul(1.027).add(rim.mul(halo.mul(0.81).add(sheen)));
  // Soft daylight reflected by the blue planet on the camera side of
  // the head. This lobe catches the waves below the crown in silhouette.
  const roll = exp(dot(tangent, view.add(vec3(-0.49, 0.79, 0.46)).normalize()).abs().pow(2).mul(-8.1));
  const daylight = vec3(0.226, 0.156, 0.109).mul(roll).mul(reverse).mul(roots)
    .mul(comb.r.add(0.212)).mul(smoothstep(-0.155, 0.091, height));
  mat.colorNode = diffuse.add(shafts).mul(scatter.mul(roots)).mul(mix(plume.mul(streak.mul(0.58).add(0.544)), 1, fineHair))
    .add(shine).add(bleed.mul(0.726)).add(daylight).mul(tinted).mul(reverse.mul(0.372).add(1));

  // Subpixel flyaways use continuous coverage instead of a binary cutout.
  // The root fades from the photographed hairline to an opaque length, so
  // intersection with the round forehead cannot leave a row of dark wedges.
  // Keep the surviving tips on the same focus plane as their roots.
  // Below the coverage threshold, leave the background depth untouched.
  const thin = fx.track(new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, fog: false, transparent: true, alphaTest: 0.027, depthWrite: true, forceSinglePass: true,
  }));
  thin.positionNode = mat.positionNode;
  thin.colorNode = mat.colorNode.clamp(0, 3.8);
  const contact = smoothstep(0.046, 0.236, s.add(fibre.mul(0.078)));
  const strandAlpha = edge.mul(edge).oneMinus().mul(seed.mul(0.38).add(0.43))
    .mul(smoothstep(0.02, 0.23, s)).mul(smoothstep(1, 0.77, s));
  const taper = smoothstep(0.997, 0.51, s).mul(0.79).add(0.21);
  const clump = mix(smoothstep(0.195, 0.937, body), comb.a.mul(0.987).mul(density), middle)
    .mul(taper).mul(grain.a).mul(streak.mul(0.28).add(0.69));
  thin.opacityNode = mix(clump.mul(contact), strandAlpha.mul(1.27).mul(coverage.clamp(0, 1).pow(0.727)), fineHair).clamp(0, 1);
  const hair = new THREE.Mesh(geometry, [mat, thin]);
  hair.frustumCulled = false;
  head.add(hair);
  addUndercoat(fx, head, heat);
  const rootsMesh = addHairline(fx, head, heat);

  return (time: number, fire: number, wind: number, lift: number, strain: number) => {
    last.value.copy(motion.value);
    const reverse = smooth(time, SHOT_TIME.REVERSE - 0.75, SHOT_TIME.REVERSE + 0.42)
      * (1 - smooth(time, SHOT_TIME.IRIS, SHOT_TIME.EYES));
    solver.update(time, head, wind, lift, strain, reverse, fire);
    motion.value.set(time, wind, reverse, head.rotation.x);
    if (!last.value.x) last.value.copy(motion.value);
    heat.value = fire;
    rootsMesh.visible = time < SHOT_TIME.FIST || (time >= SHOT_TIME.EYES && time < SHOT_TIME.OPEN + 0.62)
      || (time >= SHOT_TIME.WEIGHT && time < SHOT_TIME.PUSH);
  };
}
