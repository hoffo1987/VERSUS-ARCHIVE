import * as THREE from 'three/webgpu';
import { mulberry32 } from '../../../game/pool';
import { DEVICE } from '../../../engine/device';
import { neutralSkull } from './cranium';
import { scalpSurface } from './scalp';
import { GUIDE_WIDTH, type Guide } from './groom';
import { weaveHair, type FibreStrip, type HairPlan, type PackedHair } from './hairGeometry';

type Point = [number, number, number];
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
  // Plan the strips before allocating any vertex arrays. Writing directly
  // into the final buffers avoids growing and then duplicating millions
  // of JS numbers when the entrance starts.
  let vertexCount = 0, indexCount = 0, solidCount = 0;
  const strips: FibreStrip[] = [];
  const guides: Guide[] = [];

  // A dense core, smaller overlapping ribbons, then separate hairs released
  // from that same guide. Each family shares phase and initial direction.
  function lock(radius: number, release: number, ...guide: Point[]) {
    const path = guide.map(([x, y, z]) => new THREE.Vector3(x, y, z));
    plant(path, radius);
    const curve = new THREE.CatmullRomCurve3(path);
    // The part on the back of the head opens up in the rising
    // wind. Split the main length further there while it is in focus.
    const crown = !DEVICE.handheld && radius > 5.3 && guide[0][1] > 56
      && guide.some(([, y, z]) => z < -147 && y > 3);
    const strandCount = radius < 2 ? DEVICE.handheld ? 2 : 6 : DEVICE.handheld ? 9 : 21;
    const steps = (guide.length - 1) * (DEVICE.handheld ? 6 : 10);
    const phase = random() * tau;
    const undercoat = guide[0][2] < 0;
    const rate = 0.8 + random() * 0.4;
    const row = guides.push({ path: curve, phase, give: release * rate, radius }) - 1;
    for (let k = 0; k < strandCount; k++) {
      const free = k >= (DEVICE.handheld ? 5 : 10) || radius < 2;
      const halfWidth = free ? (0.057 + random() ** 2 * 0.061) * (radius < 2 ? 0.79 : 1)
        : k === 0 ? radius * 0.392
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
      const tone = (undercoat ? 0.73 : 0.92) * (0.529 + 0.783 * random());
      // The centre splits into uneven, twisting locks before the ends
      // catch the wind. Keep their inertia and planted guide in common,
      // but never let a single flat strip cross the whole silhouette.
      const central = k === 0 ? 4 : k === 1 ? 3 : 1;
      const split = k === 0 ? 10 : k === 1 ? 6 : k < 5 ? 2 : 1;
      const groups = free ? 1 : crown ? split : DEVICE.handheld ? Math.min(central, 2) : central;
      for (let l = 0; l < groups; l++) {
        const offset = (l * 2 + 1) / groups - 1;
        const tint = (seed + l * 0.61803398875) % 1;
        const stripWidth = groups === 1 ? halfWidth : halfWidth * (1.01 + 0.31 * tint) / groups;
        const opaqueEnd = 0.406 + 0.153 * tint - 0.058 * k;
        const start = vertexCount;
        const opaqueFrom = Math.floor((0.208 + 0.084 * tint) * steps);
        const opaqueTo = free || k > 1 ? opaqueFrom : Math.floor(opaqueEnd * steps);
        vertexCount += (steps + 1) * 2;
        indexCount += steps * 6;
        solidCount += (opaqueTo - opaqueFrom) * 6;
        strips.push({ row, steps, phase, k, free, offset, tint, halfWidth, stripWidth, length, azimuth, radius,
          curl, spread, loosen, flow, roll, drag, tone, seed, groups, start, opaqueFrom, opaqueTo });
      }
    }
  }

  // A single, off-centre roll over the brow, combed towards the wind.
  for (let i = 0; i < 7; i++) {
    const x = 41 - i * 13;
    const h = 145 - i + jitter(7);
    // Sweep each handful diagonally across its neighbour. The centre
    // of the wave crests first, then slopes down towards the temples.
    const roll = Math.sin(i * 2.92 + 1.013);
    const slope = Math.cos(i * 1.813);
    lock(9 + 1.7 * roll, 0.91, [x, 62 + slope * 4, 84],
      [x - 6 - 4 * roll, 81 + jitter(3) + 3 * slope, 112 - i * 2.13],
      [x - 27 - 8 * roll, 102 + slope * 9, 112 - i * 3 - slope * 6],
      [x - 59 + 8 * slope, h - 21 + 9 * roll, 78 - i * 4],
      [x - 75 + 7 * roll, h - 16 + 4 * slope, 32],
      [-105 + jitter(10), 98, 8 - i * 8], [-128 + jitter(10), 64, -21 - i * 8],
      [-120, 17, -63], [-146 + jitter(13), -26, -76], [-132, -102, -83], [-151, -136, -112]);
  }
  // The cut ascends at the nape. Medium layers follow that arch,
  // leaving the ends of the longer waves on either side of the neck.
  for (let i = -5; i <= 5; i++) {
    const x = i * 15, offset = 0.006 * x * x;
    const arch = 1 - smooth(Math.abs(x - 9), 23, 71);
    const wave = Math.sin(i * 2.612);
    lock(13.9 + wave * 1.71, 0.6, [x * 0.72, 93 - offset, -16], [x, 141 - offset, -29],
      [x - 19, 122 - offset, -83], [x * 1.34, 86 - offset, -124],
      [x * 1.47 + jitter(10), 16 + 16 * arch, -142 + offset],
      [x * 1.35 - 13, -38 + 29 * arch, -146 + offset],
      [x * 1.64 + jitter(9), -103 + 47 * arch, -123 + offset - arch * 13],
      [x * 1.62 + 11 * wave, -178 + jitter(19) + 82 * arch, -112 - 7 * wave]);
  }
  // Overlapping banks at the temples. The first locks are brushed back,
  // leaving the ends of the eyebrows and the cheekbones clear.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 9; i++) {
      const edge = 93 + (s > 0 ? 3.09 : 4.6) * i;
      const z = 75 - 15 * i;
      const bend = jitter(16), fall = jitter(31);
      const tuck = s > 0 ? 52 * (1 - smooth(i, 2, 5)) : 13;
      const x = (n: number) => s * (edge + n * (s > 0 ? 0.79 : 1));
      const begin = s > 0 ? 30 + i * 4 : -42 - i * 3;
      lock(10 + random() * 4, 0.83,
        [begin, 56, 68 - i * 6], [begin + 18 * s, 81 + i * 3, 93 - i * 9],
        [x(-13), 95 + jitter(10), z], [x(12 + bend), 65 + jitter(12), z - 11],
        [x(7 - bend * 0.4), 17 + 0.207 * tuck, z - 26 - 0.629 * tuck], [x(27 + bend), -21 + jitter(14), z - 22 - tuck],
        [x(11), -67 + fall * 0.6, z - 51 - tuck], [x(21 + bend), -107 + fall, z - 68 - 0.73 * tuck],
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
    const lift = Math.sin(i * 2.318 + 1.14);
    const sweep = Math.cos(1.71 * i + 0.418);
    const turn = Math.cos(4.812 * i + 0.219);
    lock(0.51 + 0.171 * lift, 0.26 + 0.054 * lift, [x, 62 + turn * 6, z - 10],
      [x - 6 + sweep * 7, 78 + jitter(4) + turn * 5, z + 4],
      [x - 19 + 10 * sweep, 91 + jitter(5) + lift * 9, z + 6],
      [x - 45 - 11 * lift, 110 + 18 * lift + jitter(7), z - 2 + 11 * turn],
      [x - 66 - 13 * lift + sweep * 9, 123 + 12 * lift + 7 * sweep + jitter(10), z - 29 - 13 * turn],
      [x - 64 - turn * 13, 118 + 12 * lift + jitter(12), z - 51 - 6 * turn],
      [x - 81 - 17 * turn, 113 + 11 * lift + 9 * sweep, z - 73 - 9 * sweep]);
  }
  lock(1.5, 0.18, [33, 76, 87], [25, 91, 112], [18, 71, 123], [0, 39, 130],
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
    const bank = Math.sin(2.42 * i + 1.16);
    const side = Math.cos(1.82 * i);
    lock(7.54 + 1.31 * side, 0.43, [x, 65 + bank * 4, 77],
      [x - 4 + bank * 6, 86 + 3 * side, 107 - 1.6 * i],
      [x - 29 - 9 * side, 113 + 11 * bank, 91 - 9 * bank + 13 * side],
      [x - 52 + bank * 5, h - 12 + side * 8, 52 - bank * 9],
      [x - 56 - 8 * bank, h - 1, 5], [x - 71, h - 16, -39],
      [x - 105, 88, -61], [x - 111, 35, -94], [x - 126, -29, -85]);
  }
  for (let i = 0; i < 10; i++) {
    const x = i * 14 - 68;
    const w = jitter(27);
    const z = x * x * 0.004;
    const cut = 1 - smooth(Math.abs(x - 11), 12, 72);
    lock(3.2 + random() * 4.5, 1.05, [x, 78, -69], [x + w, 51, -119 + z], [x - 19, 9, -145 + z],
      [x + 12, -38 + 7 * cut, -157 + z], [x + 31 + w, -64 + 14 * cut, -159 + z],
      [x + 16, -104 + 24 * cut, -153 + z], [x - 14, -123 + 35 * cut, -151 + z],
      [x, -163 + jitter(19) + 51 * cut, -129]);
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
  // Behind the ears the windward side slips behind the collar. The lee
  // side lifts into longer curls that trail the turn of the head.
  for (const s of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const root = 72 - 13 * i;
      const drift = jitter(19);
      const z = -24 - i * 14;
      const side = (x: number) => s * (x - 3 * i - (s > 0 ? 13 - i * 0.94 : 0));
      const wave = s > 0 ? Math.sin(i * 2.71 + 0.53) : 0;
      const curl = s > 0 ? Math.cos(i * 1.663 + 0.068) : 0;
      const sweep = s > 0 ? 1 : 0;
      lock(4.2 + random() * 4.1, s > 0 ? 0.94 + 0.196 * wave : 1.26,
        [s * 72, root, z], [side(115), root + 17, z - 11],
        [side(134), root + 6, z - 43], [side(126 + 3 * sweep), root - 31 + drift, z - 72],
        [side(163 - 19 * sweep + 10 * wave), root - 56 + 8 * curl, z - 84],
        [side(181 - 21 * sweep + 9 * curl), root - 44 + drift * (1 - 0.55 * sweep) - 25 * sweep, z - 109 + 9 * wave],
        [side(169 - 16 * sweep + 13 * wave), root - 82 + drift - 24 * sweep, z - 137],
        [side(177 - 36 * sweep + 12 * curl), root - 129 - wave * 12, z - 129],
        [side(208 - 44 * sweep + curl * 13), root - 157 + drift, z - 151 + 14 * wave],
        [side(183 - 16 * sweep + 15 * wave), root - 185 - 16 * curl, z - 169],
        [side(173 - 23 * sweep), root - 176 + drift - sweep * 26, z - 158]);
    }
  }
  // Lay short curls across the nape, all the way to the edge of the
  // collar. Each channel has a distinct arc, phase and length. Stagger
  // the crests so a horizontal ridge never crosses the entire occiput.
  for (let i = 0; i < 17; i++) {
    const f = (i - 8) / 8;
    const h = 63 + jitter(34);
    const fall = 141 + jitter(19) + 24 * f * f;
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
      // The first curls pass over the upper helix and turn behind the
      // ear, then roll forwards again underneath it as they fall.
      const behind = sign > 0 ? 32 * (1 - smooth(w, 0, 0.411)) : 0;
      const drift = 11 + 42 * w;
      const sweep = jitter(16);
      lock(3.21 + random() * 2.67, 0.48 + 0.64 * w,
        [sign * 73, 82 - w * 53, z], [x(101), 65 - w * 41, z + 4],
        [x(116), 36 + w * 4, z - 21 - 0.54 * behind], [x(113 + sweep), -6, z - 38 - behind],
        [x(141 + 0.46 * sweep - 0.52 * behind), -51, z - 41 - 0.79 * behind],
        [x(119 + drift - 0.57 * behind), -75 + fall, z - 65 + 0.27 * behind],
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
      lock(1.37, 0.496, [x(74), y, z], [x(87), y + 6, z - 1], [x(95), y + 3, z - 12],
        [x(106), y - 7, z - 36], [x(104), y - 54, z - 43 + f], [x(89), y - 86 + f, z - 9],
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
    const speed = 0.31 + 0.43 * (i % 3) / 2;
    const cut = 0.0061 * r * r;
    const arch = 1 - smooth(Math.abs(r - 8), 27, 85);
    const fall = jitter(32) * (1 - 0.627 * arch);
    lock(7.13 + random() * 4.2, speed, [r * 0.68, 96 - 0.7 * cut, -84],
      [r * 0.76 + a, 87 - cut, -116], [r + v, 61 - 0.52 * cut, -141 + 0.68 * cut],
      [r + 9 + a, 33 + v, -149 + cut], [r - 7 + v, 3 + a + 0.51 * fall + 11 * arch, -162 + 1.07 * cut],
      [r + a - 13, -17 + v + 18 * arch, -163 + cut], [r + v, -45 + v + 26 * arch, -155 + cut],
      [r + 22 + a, -73 - a + 0.33 * fall + 36 * arch, -171 + cut],
      [r + 36 - v, -91 + fall + 45 * arch, -182 + cut + 9 * arch],
      [r + 32 + v, -130 + fall + 57 * arch, -191 + 0.56 * cut + 29 * arch],
      [r + 5 + a, -141 + fall + 64 * arch, -203 + 0.47 * cut + 59 * arch],
      [r - 7 + a, -171 + fall + 81 * arch, -221 + 0.33 * cut + 78 * arch]);
  }
  // Lay a few short curves across the lightly feathered temples. These
  // are more tightly combed than the escaping strands below the ears.
  for (const sign of [-1, 1]) {
    const x = (n: number) => sign * n;
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const h = 79 - t * 38 + jitter(4), z = 84 - 32 * t;
      const w = 115 + jitter(7);
      lock(5.3 + random() * 2.98, 0.21 + t * 0.217,
        [x(58 + t * 18), h - 4, z], [x(69 + t * 16), h + 8, z + 4],
        [x(90 + t * 8), h + 23 + jitter(4), z - 10],
        [x(w - 8), h + 17 + jitter(5), z - 26],
        [x(w), h - 7 + jitter(4), z - 43],
        [x(108 + jitter(5)), h - 21, z - 61],
        [x(119 + jitter(4)), h - 46 - jitter(9), z - 83],
        [x(121 + jitter(6)), h - 62, z - 108]);
    }
  }

  // A damp curl has more mass than the escaping wisps. It lies forward
  // of the brow, then opens out into the same flow as the longer waves.
  lock(3.43, 0.271, [26, 71, 94], [28, 89, 106], [21, 70, 116], [21, 54, 121],
    [5, 37, 127], [-12, 31, 130], [-34, 20, 125], [-61, 15, 113],
    [-83, 12, 102], [-108, 24, 98], [-131, 18, 87], [-142, 1, 84]);
  lock(2.07, 0.182, [49, 62, 94], [62, 76, 101], [75, 58, 97], [68, 34, 101],
    [67, 16, 102], [73, -4, 97], [70, -21, 94], [66, -33, 99]);
  // The smallest locks at the part catch the last of the direct sun.
  // Change their curvature, drag and tip height independently.
  for (let i = 0; i < 6; i++) {
    const x = -48 - 4.2 * i;
    const h = 79 - 10.74 * i;
    const z = 84 - i * 7.3;
    const wave = jitter(21);
    lock(2.81 + random() * 2.76 + (i % 3 ? 0 : 1.67), 0.293 + 0.409 * random(),
      [x, h, z], [x - 14, h + 18, z + 4], [x - 36, h + 11 + wave, z + 7],
      [x - 49, h - 15 + wave, z + 1], [x - 41, h - 35 - i, z + 3],
      [x - 56 + jitter(4), h - 63 + wave, z + 11], [x - 83, h - 48 + wave, z + 19],
      [x - 101, h - 34 + 0.55 * wave, z + i + 13],
      [x - 127 + jitter(9), h - 48 + wave, z + 5], [x - 146 + wave, h - 77 + 1.482 * wave, z + 9 - i * 4],
      [x - 167 + jitter(13) + 1.54 * wave, h - 84 + wave * 1.68 + 21 * Math.sin(i * 3.59), z + 15 - i * 6]);
  }

  // Swept waves behind the ear. Oppose the long range
  // motion of the stiffer centre curl with a pair of softer whips.
  for (const sign of [-1, 1]) {
    const x = (n: number) => sign * n;
    lock(4.12, 0.449, [x(73), 36, -39], [x(94), 39, -48], [x(101), 24, -77],
      [x(117), 8, -103], [x(126), 12, -136], [x(124), 33, -161], [x(113), 44, -192],
      [x(105), 37, -226], [x(111), 16, -259], [x(123), 26, -284]);
    lock(3.77, 0.613, [x(77), 29, -26], [x(94), 34, -42], [x(101), 29, -68],
      [x(112), -3, -95], [x(121), -14, -116], [x(114), -12, -142],
      [x(118), 4, -177], [x(141), 4, -202], [x(145), -12, -224], [x(137), -24, -234]);
    lock(2.17, 0.73, [x(69), 19, -48], [x(84), 26, -72], [x(85), 10, -95], [x(106), -16, -114],
      [x(106), -25, -136], [x(97), -16, -163], [x(96), -19, -185], [x(121), -41, -202],
      [x(134), -47, -214], [x(138), -39, -231], [x(137), -28, -250], [x(136), -33, -258]);
  }

  // Sweaty clumps break loose at the right temple. The lower strands
  // cling to the sideburn, then part below the tragus in different curls.
  lock(3.21, 0.057, [63, 58, 76], [67, 64, 83], [78, 42, 87],
    [75, 25, 97], [78, 12, 93], [87, -7, 77], [86, -21, 74],
    [81, -36, 82], [83, -51, 79], [88, -60, 67]);
  lock(1.47, 0.041, [70, 53, 61], [79, 63, 66], [87, 47, 73],
    [82, 26, 82], [82, 10, 87], [94, -15, 71], [89, -37, 69],
    [92, -46, 65], [94, -63, 69], [91, -77, 58]);
  lock(2.13, 0.117, [77, 43, 48], [83, 61, 58], [91, 47, 59],
    [86, 28, 73], [91, 16, 68], [101, 2, 54], [96, -8, 53],
    [96, -27, 47], [90, -35, 56], [92, -63, 55]);
  // One thin lock and its neighbours separate above the eyebrow.
  lock(2.42, 0.059, [31, 82, 88], [31, 81, 102], [25, 62, 116],
    [21, 44, 120], [15, 32, 128], [4, 27, 133], [-12, 21, 136],
    [-24, 11, 138], [-41, 5, 135]);
  lock(1.38, 0.097, [28, 75, 84], [30, 78, 105], [28, 54, 118],
    [23, 40, 122], [15, 31, 126], [6, 25, 137], [-6, 16, 136], [-21, 2, 136]);
  lock(1.16, 0.14, [57, 71, 74], [64, 81, 91], [66, 54, 104],
    [63, 34, 108], [62, 22, 106], [66, 9, 107], [73, -6, 103]);

  // Looser filaments slip out of the three heavier waves. Stagger
  // both the radius of the turn and the point where it leaves the knot.
  for (let i = 0; i < 6; i++) {
    const z = 64 - 9 * i, h = 63 - 8.1 * i, d = jitter(12);
    const y = h - 54 + d;
    lock([2.68, 0.96, 3.13, 1.21, 2.67, 1.66][i], 0.247 + 0.073 * i,
      [-72, h, z], [-83, h + 6, z + 19], [-93, h - 11, z + 25],
      [-98 - i, h - 38, z + 19], [-126 + d, y, z + 14],
      [-135, y + 32, z + 4], [-160, y + 39, z - d], [-181, y + 23 + d, z - 11],
      [-197 - d, y - 25, z + 2], [-210 + d, y - 42 - d, z + 23],
      [-240 + d, y - 51, z + 18], [-257 + 3 * d, y - 37 + d, z + 47]);
  }
  lock(3.21, 0.344, [-63, 46, 57], [-84, 55, 66], [-87, 30, 77],
    [-106, 3, 78], [-133, -6, 74], [-152, 1, 60], [-188, -6, 68], [-211, -27, 86],
    [-220, -48, 71], [-237, -60, 53], [-261, -54, 51], [-282, -34, 41]);
  lock(1.66, 0.459, [-68, 52, 48], [-82, 59, 71], [-98, 12, 72],
    [-116, -10, 87], [-147, -5, 95], [-169, -19, 102],
    [-155, -46, 98], [-181, -77, 89], [-213, -61, 91], [-244, -57, 72], [-266, -73, 78]);

  // A whorl above the occiput. The outer locks turn in the same
  // direction first, before dropping into different waves. Keep a
  // darker hollow in the middle where the two sides separate.
  function wave(count: number, radius: number, drag: number, ...knots: Point[]) {
    for (let i = 0; i < count; i++) {
      const along = i / (count - 1) - 0.5;
      const phase = random() * tau;
      const toss = jitter(14);
      const points: Point[] = knots.map(([x, y, z], j) => {
        const f = j / (knots.length - 1);
        const turn = f * 7.72 + phase;
        // Slide adjacent lengths through the turn at different rates.
        // Leave the roots in the part and the bends well away from
        // their neighbours before the elastic tips catch the air.
        const bend = Math.sin(Math.PI * f) * smooth(radius, 8.3, 10.1);
        const slip = Math.cos(phase + 8.15 * f);
        const crest = Math.sin(phase * 2.71 + f * 3.94);
        return [
          x + along * (19 + 10 * f) + (3.6 + 8.7 * f) * Math.sin(turn) + 10.5 * crest * bend,
          y - along * (4 + 8.6 * Math.cos(f * 9.5)) + f * toss + 3.2 * Math.cos(turn) + 9.8 * slip * bend,
          z + along * 6.7 * Math.sin(9 * f) + 3.4 * Math.cos(turn * 0.76) + 10.6 * bend * Math.sin(phase - f * 8.41),
        ];
      });
      lock(radius + jitter(1.43), drag * (1 + jitter(0.17)), ...points);
    }
  }
  // A low wave folds under the roll behind the ear. The higher
  // bank comes over it diagonally and obscures part of the curl.
  wave(3, 10.1, 0.318, [44, 104, -29], [60, 109, -55], [72, 108, -74],
    [88, 98, -92], [101, 82, -102], [104, 51, -116], [93, 26, -136],
    [78, 4, -152], [73, -23, -156], [84, -56, -156], [99, -86, -143],
    [94, -111, -123], [73, -137, -114]);
  wave(3, 11.6, 0.281, [18, 88, -63], [35, 101, -81], [57, 108, -94],
    [84, 99, -111], [90, 77, -131], [82, 50, -148], [69, 28, -162],
    [63, 1, -177], [75, -19, -181], [97, -39, -172], [101, -67, -154],
    [88, -89, -137], [65, -105, -126]);
  // One lifted S over the occiput. Two opposing turns make a pocket
  // under the crest, then release the ends in different directions.
  wave(4, 11.24, 0.335, [-9, 94, -61], [6, 113, -73], [30, 133, -89],
    [52, 136, -108], [66, 127, -132], [57, 109, -154], [33, 95, -176],
    [6, 82, -192], [-11, 61, -204], [-13, 36, -204], [-1, 11, -195],
    [21, -6, -182], [41, -21, -163], [44, -43, -145], [30, -62, -136]);
  wave(3, 10.04, 0.395, [42, 94, -19], [49, 121, -43], [39, 139, -71],
    [20, 141, -103], [-11, 127, -125], [-19, 103, -147], [-11, 76, -166],
    [19, 59, -175], [24, 30, -174], [15, 7, -171], [-8, -9, -165],
    [-26, -32, -161], [-28, -60, -145], [-17, -88, -139]);
  // The last sweep comes over the top and opens into the wind.
  wave(4, 10.1, 0.519, [51, 104, -11], [52, 124, -38], [43, 139, -65],
    [17, 143, -87], [-6, 138, -111], [-36, 119, -119], [-54, 95, -133],
    [-54, 67, -141], [-40, 35, -164], [-43, 10, -175], [-64, -9, -167],
    [-79, -41, -144], [-78, -74, -122], [-58, -101, -119], [-50, -113, -134]);
  // A low, darker roll fills the part on the return turn. Let the tips
  // separate above the collar without opening the whole wave at its root.
  wave(3, 10.83, 0.293, [15, 99, -42], [31, 114, -61], [46, 128, -84],
    [46, 130, -103], [33, 118, -130], [16, 96, -154], [11, 72, -171],
    [26, 47, -171], [47, 21, -173], [46, -3, -176], [32, -25, -179],
    [10, -48, -159], [11, -71, -143], [29, -85, -133]);
  wave(2, 7.6, 0.366, [-11, 73, -89], [-3, 91, -103], [7, 85, -135],
    [3, 61, -156], [-22, 38, -178], [-25, 16, -184], [-14, 1, -191],
    [12, -16, -184], [21, -41, -171], [13, -65, -161], [-6, -78, -146],
    [-17, -88, -122], [-15, -113, -113]);
  wave(2, 5.2, 0.452, [37, 91, -76], [51, 101, -85], [77, 95, -97],
    [82, 71, -126], [75, 38, -150], [78, 19, -168], [93, 1, -151],
    [92, -26, -143], [68, -46, -151], [45, -62, -159], [44, -80, -153],
    [55, -92, -139], [56, -109, -118], [41, -121, -116]);

  // A broken cascade below the ear. Wet inner curls fall towards the
  // neck. Loose ends on the outside wrap back into the larger wave.
  lock(3.43, 0.532, [59, 49, -32], [89, 49, -54], [119, 43, -61],
    [139, 27, -68], [144, 6, -84], [137, -18, -103], [143, -43, -121],
    [158, -59, -117], [169, -82, -119], [161, -108, -137], [146, -124, -155],
    [149, -148, -162], [157, -158, -152]);
  lock(3.91, 0.474, [69, 26, -48], [95, 23, -66], [117, 18, -77],
    [128, -1, -92], [117, -32, -98], [125, -55, -107], [141, -61, -127],
    [139, -89, -126], [122, -114, -118], [124, -144, -121], [136, -164, -106],
    [132, -176, -94], [121, -188, -89]);
  lock(1.34, 0.497, [64, 45, -49], [96, 46, -69], [128, 28, -81],
    [144, -4, -93], [147, -31, -113], [164, -48, -111], [177, -66, -121],
    [174, -83, -132], [166, -91, -148], [154, -111, -148]);
  lock(1.93, 0.326, [74, 14, -33], [93, 11, -56], [117, -8, -71],
    [126, -29, -85], [115, -50, -94], [119, -81, -99], [128, -99, -106],
    [126, -117, -112], [112, -134, -117], [109, -146, -123]);
  // Three damp ringlets at the back. Unlike the new growth on the
  // neck these are long enough to slide independently over the collar.
  lock(2.84, 0.123, [38, 42, -69], [51, 12, -117], [66, -17, -121],
    [63, -32, -132], [48, -42, -132], [36, -53, -129], [31, -71, -134],
    [38, -88, -131], [57, -92, -120], [67, -83, -111], [64, -73, -108]);
  lock(1.34, 0.184, [56, 23, -66], [71, 2, -109], [69, -21, -126],
    [54, -36, -131], [41, -56, -125], [41, -81, -127], [57, -85, -117],
    [67, -83, -111], [71, -93, -106], [64, -109, -99]);
  lock(2.37, 0.136, [-8, 41, -78], [-3, 14, -123], [4, -8, -127],
    [1, -22, -144], [-4, -41, -142], [6, -63, -139], [17, -80, -131],
    [27, -81, -132], [30, -69, -133], [19, -64, -126], [11, -78, -117],
    [14, -96, -116], [29, -105, -112]);
  lock(1.44, 0.164, [9, 29, -77], [28, 8, -117], [41, -15, -131],
    [36, -35, -143], [21, -54, -142], [20, -74, -137], [28, -87, -134],
    [26, -98, -125], [16, -106, -113], [12, -120, -119]);
  lock(2.47, 0.073, [-18, 19, -91], [-18, -2, -116], [-12, -17, -133],
    [-17, -42, -149], [-12, -59, -156], [-6, -71, -150], [-5, -81, -148],
    [-11, -92, -145], [-15, -108, -137], [-8, -116, -121]);
  lock(1.73, 0.136, [-33, 2, -82], [-31, -21, -119], [-39, -33, -137],
    [-39, -49, -140], [-28, -58, -133], [-19, -67, -123], [-21, -78, -113],
    [-32, -83, -116], [-36, -94, -119]);
  // Three different lengths roll over the temple. The lower wave
  // passes behind the ear while the top one curls back towards the part.
  lock(9.37, 0.289, [48, 111, 65], [87, 110, 44], [104, 93, 12], [132, 70, 5],
    [142, 49, 8], [147, 42, -13], [151, 46, -47], [156, 31, -72],
    [154, 4, -71], [147, -16, -60], [143, -40, -74], [138, -54, -96],
    [128, -75, -106], [113, -95, -86]);
  lock(9.43, 0.297, [41, 106, 50], [73, 119, 35], [88, 111, 4],
    [119, 87, -4], [134, 74, 3], [152, 64, -8], [158, 53, -31],
    [148, 29, -59], [154, 7, -78], [152, -13, -95], [138, -32, -113],
    [122, -56, -119], [129, -72, -140], [143, -79, -152]);
  lock(8.47, 0.306, [44, 122, 26], [60, 132, -12], [94, 120, -59],
    [122, 98, -48], [145, 83, -35], [149, 74, -12], [143, 49, -19],
    [150, 27, -34], [164, 15, -51], [160, -7, -65], [143, -26, -76],
    [144, -41, -105], [119, -60, -117]);
  lock(5.41, 0.167, [93, 39, -8], [94, 30, -33], [104, 1, -39],
    [108, -26, -21], [112, -45, -19], [116, -64, -31], [108, -82, -34],
    [97, -94, -21]);
  lock(4.27, 0.327, [68, 34, -47], [83, 34, -71], [98, 8, -78],
    [114, -15, -56], [131, -32, -54], [126, -59, -64], [106, -75, -72],
    [98, -108, -52], [107, -138, -62], [116, -161, -74]);
  lock(6.7, 0.26, [84, 19, -31], [91, 24, -46], [99, 14, -43],
    [123, 6, -32], [137, -12, -45], [139, -23, -66], [125, -57, -61],
    [116, -70, -45], [121, -94, -48], [133, -111, -68], [128, -122, -88],
    [110, -144, -91], [98, -162, -82]);
  // A damp curl at the parting, then two fine locks at different depths.
  // Leave the ends of the longer fibres free to clear the left temple.
  lock(1.34, 0.074, [40, 71, 94], [40, 83, 108], [40, 75, 119],
    [43, 68, 122], [52, 63, 120], [59, 64, 116], [58, 68, 115], [53, 73, 113], [47, 77, 111]);
  lock(0.65, 0.133, [22, 75, 96], [19, 84, 112], [14, 63, 122],
    [3, 43, 125], [-17, 26, 126], [-49, 24, 132], [-79, 10, 124], [-89, -4, 122]);
  lock(0.79, 0.207, [27, 73, 99], [17, 80, 107], [8, 62, 124], [-1, 53, 134],
    [-21, 33, 138], [-46, 12, 144], [-66, 5, 147], [-91, 8, 137], [-120, -1, 120]);
  // The wisps at the crown run over the crest in different directions.
  // Some turn back on themselves while longer lengths slip off the ridge.
  lock(0.57, 0.343, [3, 79, 52], [-22, 123, 61], [-36, 146, 97], [-39, 166, 71],
    [-30, 173, 47], [-19, 153, 43], [-7, 126, 28]);
  lock(0.73, 0.263, [24, 102, 57], [28, 131, 43], [18, 155, 44],
    [4, 168, 42], [-22, 159, 32], [-40, 141, 23], [-69, 131, 8]);
  lock(0.83, 0.318, [18, 102, 59], [22, 125, 73], [34, 138, 53],
    [48, 147, 31], [63, 151, 6], [69, 141, -17], [68, 127, -37]);
  lock(0.89, 0.351, [-7, 87, 67], [-29, 121, 71], [-51, 142, 83],
    [-64, 152, 64], [-72, 158, 41], [-87, 146, 13], [-114, 139, -2]);
  lock(0.77, 0.536, [-28, 86, 62], [-47, 106, 71], [-73, 115, 77],
    [-107, 125, 91], [-139, 131, 86], [-155, 127, 64], [-161, 98, 36]);
  lock(0.84, 0.627, [-33, 75, 69], [-46, 107, 85], [-69, 117, 88],
    [-93, 122, 91], [-118, 101, 81], [-145, 90, 65], [-174, 108, 61]);
  lock(0.95, 0.508, [32, 96, 38], [49, 119, 49], [68, 123, 53],
    [94, 135, 57], [114, 130, 23], [123, 105, -9], [136, 88, -12]);
  lock(1.11, 0.367, [53, 78, 53], [72, 95, 55], [86, 117, 61],
    [103, 128, 45], [123, 114, 26], [131, 99, 16], [141, 103, 10]);
  // Crossing hairs catch light from the avenue on the far side of the
  // face. Vary their tension as well as their height above the skin.
  lock(0.83, 0.199, [29, 72, 96], [22, 81, 115], [13, 64, 132], [-4, 52, 141],
    [-22, 28, 144], [-48, 22, 144], [-78, 20, 143], [-100, 33, 132], [-136, 27, 107]);
  lock(0.71, 0.226, [22, 75, 99], [21, 85, 114], [19, 62, 126], [6, 40, 130],
    [-19, 21, 136], [-34, 8, 147], [-48, -12, 144], [-82, -26, 139], [-98, -19, 125]);
  lock(0.84, 0.187, [56, 53, 72], [61, 68, 96], [60, 53, 107], [59, 23, 103],
    [73, -2, 94], [84, -23, 79], [76, -41, 66]);
  lock(0.52, 0.38, [36, 82, 66], [56, 101, 82], [82, 93, 82],
    [90, 83, 77], [111, 79, 58], [127, 93, 32], [133, 87, 5], [137, 65, -12]);
  // Fine ends pulled sideways by the updraft. Start them between the
  // larger waves so their roots stay out of the silhouette.
  for (let i = 0; i < 10; i++) {
    const n = Math.sin(i * 3.78), t = Math.cos(i * 2.384);
    const y = 89 + t * 21 - i * 5;
    const z = 51 + n * 38 - i * 5;
    lock(0.55 + 0.193 * n, 0.471 + 0.31 * (1 - t), [-56, 69 + y * 0.21, z * 0.72],
      [-87, 85 + y * 0.27, z * 0.9], [-112, y + 26 * n, z + 14],
      [-125 - 11 * t, y + 19 * n - 7, z + 18 * t],
      [-144 + 15 * n, y + 19 * t - 13, z - 8], [-161, y + 13 * t - 2, z + 9 * n],
      [-182, y + 13 * t - 9 * n, z + 11], [-188, y + 7 * t - 12 * n, z - 18],
      [-189 + 18 * n, y + 11 * t - 16, z - 31]);
  }

  // Below the helix, the shorter ringlets cling to the back of the ear.
  // The ends stay under the flying lengths as the head rises.
  wave(3, 5.57, 0.117, [65, 29, -34], [82, 11, -48], [92, -11, -54],
    [85, -38, -52], [87, -57, -42], [97, -79, -33], [94, -98, -29],
    [79, -114, -41], [81, -127, -52], [96, -136, -55], [105, -146, -43]);
  wave(2, 5.09, 0.126, [56, 32, -51], [66, 17, -84], [91, -6, -85],
    [102, -28, -74], [91, -55, -76], [80, -71, -66], [87, -91, -54],
    [102, -101, -42], [110, -118, -57], [108, -137, -69], [90, -148, -72]);
  lock(3.43, 0.146, [76, 11, -39], [92, -7, -34], [97, -31, -24],
    [89, -49, -12], [94, -70, -18], [111, -88, -25], [106, -113, -32],
    [97, -125, -17], [93, -122, -10]);
  lock(1.67, 0.117, [79, 14, -29], [96, -27, -33], [98, -43, -13],
    [84, -56, -11], [88, -75, -16], [102, -84, -11], [107, -103, -14],
    [99, -117, -22], [83, -128, -29]);
  // The longer broken hairs are outside the main contour of the wave.
  for (let i = 0; i < 10; i++) {
    const t = i / 9;
    const c = Math.sin(i * 3.8211), z = 41 - 124 * t, y = 93 - 152 * t;
    const a = 125 + 19 * t + jitter(15);
    lock(0.56 + 0.192 * c, 0.441 + 0.181 * c, [74, 64 - 28 * t, z * 0.9],
      [93, 73 - 78 * t, z + 16 * c], [a, y + jitter(17), z + 6],
      [a + 11, y + 9 * c, z - 24], [a + 19 + 21 * c, y - 22, z - 18],
      [a + 14 + 19 * c, y - 42, z - 42], [a + 17 * c, y - 53, z - 59],
      [a + 9 * c, y - 82, z - 57], [a - 18, y - 92, z - 47]);
  }

  const outerBank = guides.length;
  // Lift a swathe of damp waves over the parting. A few come forward,
  // then change direction towards the pinna and turn under the long hair.
  wave(3, 7.1, 0.317, [41, 79, 67], [43, 107, 76], [50, 124, 76],
    [61, 127, 55], [72, 115, 36], [76, 108, 12], [74, 122, -22],
    [72, 115, -49], [79, 93, -71], [93, 91, -94], [110, 75, -123],
    [101, 51, -128], [112, 33, -134], [129, 25, -127]);
  wave(2, 6.6, 0.272, [49, 72, 63], [55, 91, 77], [59, 113, 79],
    [71, 108, 46], [87, 94, 31], [93, 71, 27], [104, 60, 12],
    [109, 66, -13], [106, 68, -34], [101, 54, -59],
    [113, 24, -77], [122, 22, -109], [104, 9, -128]);
  lock(7.21, 0.226, [63, 58, 60], [77, 64, 71], [72, 87, 80],
    [79, 94, 57], [97, 87, 31], [98, 73, 21], [107, 58, -1],
    [109, 59, -23], [104, 71, -47], [97, 70, -68], [102, 47, -91],
    [119, 26, -98], [124, 1, -115]);
  lock(4.51, 0.191, [77, 41, 45], [83, 60, 58], [91, 60, 49],
    [101, 51, 43], [108, 51, 25], [111, 58, 3], [118, 52, -23],
    [111, 23, -35], [108, 8, -58], [119, 13, -81], [131, -1, -104]);
  lock(5.78, 0.184, [77, 24, 39], [90, 34, 52], [97, 42, 44],
    [110, 39, 26], [116, 35, 11], [117, 41, -11], [109, 47, -31],
    [107, 37, -54], [114, 14, -61], [126, 4, -82], [128, -15, -94]);
  lock(3.43, 0.163, [80, 16, 29], [91, 22, 38], [104, 31, 33],
    [109, 36, 16], [113, 33, -13], [116, 17, -25], [111, -3, -43],
    [116, -6, -62], [121, -17, -91]);
  // One strand winds back down across the sideburn. The others escape
  // above the part rather than leaving a seam along its upper edge.
  lock(0.58, 0.061, [56, 68, 61], [65, 77, 78], [77, 60, 81],
    [74, 43, 87], [79, 28, 91], [89, 11, 77], [98, 1, 71],
    [96, -8, 62], [91, -25, 67], [89, -34, 75]);
  lock(0.62, 0.051, [81, 31, 35], [87, 33, 54], [92, 23, 58],
    [98, 8, 55], [97, -1, 49], [104, -13, 51], [101, -23, 57],
    [99, -34, 58], [106, -45, 50]);
  for (let i = 0; i < 13; i++) {
    const a = i * 2.517, h = Math.sin(a), r = Math.sin(a * 1.627);
    const x = 33 + i * 2.23 - 6 * r, z = 48 + r * 21 - i * 3;
    const crest = 137 - 2.76 * i + h * 9;
    lock(0.71 + h * 0.264, 0.269 + r * 0.18, [x, 92 - i * 1.7, z],
      [x + 13, 116 - i * 2.1, z + 19], [x + r * 11 + 24, crest, z + 26 + h * 11],
      [x + 7 * h + 27, crest + 5.3, z + 22 * r], [x + 14 + 17 * h, crest - 10 * r, z - 11],
      [x + 26, crest - 9 * r, z - 35], [x + 34 - 6 * h, crest - 17, z - 61 - 11 * r],
      [x + 49, 95 - i * 4 + h * 12, z - 74], [x + 46 + 17 * h, 99 - i * 6 + r * 16, z - 93],
      [x + 33, 72 - i * 5 + 13 * h, z - 117], [x + 54 + r * 17, 64 - i * 6, z - 124]);
  }

  // Lay the outer wave beyond the short hairs that support it. Keep
  // both the buried root and the wet curls by the cheek in contact.
  const out = new THREE.Vector3();
  for (let i = outerBank; i < guides.length; i++) {
    const { path, radius } = guides[i];
    const start = path.points[0];
    if (radius < 2 && start.z > 26 && start.y < 76) continue;
    const loft = radius < 2 ? 19.2 + jitter(6.3) : 14.76 + jitter(3.43);
    for (let k = 1; k < path.points.length; k++) {
      const p = path.points[k], u = k / (path.points.length - 1);
      const pressure = smooth(k, 0, 3) * (1 - smooth(u, 0.483, 0.93));
      const height = 0.84 + 0.16 * Math.sin(14.98 * u + i * 1.94);
      out.set(p.x * 1.28, p.y - 27, p.z).normalize();
      p.addScaledVector(out, loft * pressure * height);
    }
  }

  // A soft layer under the crown. Each sweep crosses the part at
  // a different height so that a turn does not open a window through
  // several locks in succession.
  wave(3, 7.61, 0.236, [48, 88, -61], [33, 99, -86], [19, 97, -106],
    [17, 91, -124], [30, 78, -146], [49, 69, -156], [57, 55, -167],
    [52, 33, -180], [37, 13, -187], [17, 1, -178], [10, -13, -171],
    [15, -33, -155], [33, -48, -130]);
  wave(3, 8.19, 0.311, [-8, 77, -78], [-16, 93, -106], [-6, 102, -124],
    [18, 102, -136], [36, 90, -145], [30, 70, -162], [12, 49, -168],
    [7, 29, -166], [17, -2, -174], [32, -18, -184], [33, -39, -177],
    [21, -54, -159], [4, -62, -146]);
  // The wisps that escape a wave start underneath the neighbouring
  // crest. Their longer tails may cross the standing wave twice.
  for (let i = 0; i < 10; i++) {
    const n = i / 9;
    const w = 17 * n - 9;
    const cant = jitter(17), lean = jitter(24);
    lock(0.99 + random() * 0.84, 0.285 + jitter(0.113),
      [3 + w, 101, -65], [8 + w, 125, -79], [34 + w, 135 + jitter(9), -91],
      [56 + w, 143 + cant * 0.42, -113], [71 + w, 131 + cant * 0.59, -138],
      [64 + w, 114 + cant, -163], [44 + w, 104 + cant, -187],
      [22 + w, 91 + cant, -203], [9 + w + lean * 0.44, 75 + cant, -211],
      [8 + lean, 48 + cant, -215], [19 + lean, 19 + cant, -202],
      [27 + lean, -7 + cant, -188], [44 + lean, -23 + cant, -164]);
  }
  for (let i = 0; i < 9; i++) {
    const n = i / 8;
    const tilt = jitter(12.9);
    const x = 56.9 + 14 * n, z = -169 - 23 * n, y = 52 + tilt;
    const lift = jitter(24);
    lock(1.09 + 0.68 * n, 0.191 + 0.118 * n, [x, 77, -58], [x + 23, 86, -73],
      [x + 41, 96 + tilt, -94], [x + 56, 95 + tilt, -110],
      [x + 59 - 11 * n, y + 22, -125], [x + 50 - 21 * n, y + 8, -143],
      [x + 21 - 16 * n, y - 10, z + 15], [x - 3 - 10 * n, y - 28, z - 7],
      [x - 23, y - 44, z - 3], [x - 29 + lift * 0.26, y - 60, z + 6],
      [x - 23 + lift, y - 86, z + 9], [x - 11 + lift, y - 106, z + 14]);
  }

  // A pair of narrower, heavier locks. One catches the key and
  // folds into the underside of the other behind the left shoulder.
  for (let i = 0; i < 6; i++) {
    const n = i / 5;
    const dx = jitter(8.13), high = jitter(7.86);
    const x = 74 + dx, y = 126 + high;
    lock(i < 2 ? 4.43 + 0.391 * i : 1.48 - 0.099 * n, 0.262 + jitter(0.078),
      [19 + dx, 111, -54], [44 + dx, 114, -84], [x, y - 10, -101],
      [x + 8, y - 21, -126], [x + 12, y - 43, -155], [x, y - 61, -187],
      [x - 25, y - 70, -213], [x - 53, y - 72, -234], [x - 71, y - 83, -242],
      [x - 79, y - 107, -241], [x - 69, y - 128, -227], [x - 49, y - 143, -201],
      [x - 39, y - 157, -174], [x - 19, y - 174 + jitter(8), -154]);
  }
  for (let i = 0; i < 6; i++) {
    const n = i / 5;
    const x = 45 + jitter(5.1), y = 124 + jitter(3.2);
    lock(i < 2 ? 4.137 : 1.27 + 0.49 * n, 0.229 + jitter(0.036), [11, 99, -57],
      [30, 114, -84], [x + 8, y + 2, -111], [x + 19, y + 4, -144],
      [x + 15, y - 2, -168], [x - 11, y - 17, -184], [x - 29, y - 31, -191],
      [x - 38, y - 49, -196], [x - 31, y - 66, -203], [x - 5, y - 83, -186],
      [x + 9, y - 92, -171], [x + 19, y - 116, -145]);
  }
  // A shorter curl peels away from the heavy bank over the nape.
  for (let i = 0; i < 6; i++) {
    const x = 77 + jitter(6.3), y = 115 + jitter(8.7);
    lock(i < 2 ? 4.197 : 1.18 + random() * 0.411, 0.243 + jitter(0.063),
      [x - 21, 84, -62], [x + 9, y - 4, -93], [x + 18, y - 16, -124],
      [x + 19, y - 36, -154], [x + 18, y - 55, -183], [x, y - 72, -204],
      [x - 9, y - 89, -211], [x - 10, y - 109, -213], [x + 7, y - 127, -207],
      [x + 26, y - 142, -193], [x + 32, y - 159, -174], [x + 21, y - 179, -144]);
  }

  // The ridge bends into the light, then breaks into individual curls
  // over the temple. Return the short side towards the ear.
  wave(3, 5.26, 0.242, [21, 64, 89], [13, 83, 106], [3, 99, 119],
    [-17, 107, 124], [-42, 101, 114], [-65, 92, 113], [-77, 95, 98],
    [-81, 113, 77], [-95, 123, 58], [-119, 111, 32], [-149, 108, 24]);
  wave(2, 4.93, 0.237, [13, 71, 84], [4, 88, 104], [-13, 116, 115],
    [-32, 136, 88], [-54, 133, 87], [-77, 128, 79], [-91, 137, 64],
    [-91, 140, 39], [-112, 132, 27], [-146, 117, 41]);
  lock(4.01, 0.137, [33, 75, 93], [26, 88, 107], [27, 109, 113],
    [40, 125, 100], [48, 129, 83], [49, 140, 63], [31, 150, 51],
    [6, 148, 42], [-16, 136, 35]);
  wave(2, 4.72, 0.227, [40, 65, 85], [42, 85, 106], [57, 96, 111],
    [77, 90, 103], [87, 81, 92], [99, 82, 71], [103, 94, 58],
    [114, 94, 46], [127, 79, 25], [128, 47, 31], [121, 21, 7]);
  lock(1.46, 0.147, [12, 73, 87], [6, 80, 112], [-19, 97, 117],
    [-51, 100, 103], [-75, 83, 93], [-83, 51, 105], [-89, 39, 101],
    [-106, 34, 96], [-121, 44, 80]);
  lock(0.927, 0.315, [18, 75, 86], [19, 81, 104], [12, 97, 115],
    [6, 117, 119], [-12, 124, 125], [-52, 126, 112], [-69, 138, 108],
    [-88, 150, 118], [-103, 144, 126], [-115, 123, 117], [-122, 102, 99]);
  lock(0.746, 0.211, [35, 83, 68], [31, 89, 108], [42, 92, 114],
    [60, 101, 109], [76, 110, 97], [93, 110, 81], [110, 95, 76],
    [117, 75, 65], [121, 65, 49], [118, 59, 31]);

  const paths = guides.map(g => g.path.points.map(p => p.toArray()));
  const plan: HairPlan = { paths, strips, vertexCount, indexCount, solidCount, samplesPerPath: GUIDE_WIDTH };
  return { plan, guides };
}

// Bake the large immutable vertex arrays off the main thread while the
// entrance is being fetched. Workers are optional on the WebGL fallback.
async function prepareStrips(plan: HairPlan): Promise<PackedHair> {
  if (typeof Worker !== 'undefined') {
    const data = await new Promise<PackedHair | undefined>((resolve) => {
      let worker: Worker | undefined;
      const timer = setTimeout(finish, 8000);
      function finish(result?: PackedHair) {
        clearTimeout(timer);
        worker?.terminate();
        resolve(result);
      }
      try {
        worker = new Worker(new URL('./hair.worker.ts', import.meta.url), { type: 'module' });
        worker.onerror = (error) => { error.preventDefault(); finish(); };
        worker.onmessageerror = () => finish();
        worker.onmessage = ({ data }: MessageEvent<PackedHair>) => finish(data);
        worker.postMessage(plan);
      } catch {
        finish();
      }
    });
    if (data) return data;
  }
  return weaveHair(plan);
}

const { guides, plan } = groom(neutralSkull);
let firstFit: PackedHair | undefined = await prepareStrips(plan);
let reusable: WeakRef<PackedHair> | undefined;
const fittings = new WeakMap<THREE.BufferGeometry, PackedHair>();

// Each performance owns its BufferAttributes, solver and GPU resources.
// Keep only a weak reference to the template once it has been mounted.
export function hairGeometry() {
  const packed = firstFit ?? reusable?.deref() ?? weaveHair(plan);
  firstFit = undefined;
  if (typeof WeakRef !== 'undefined') reusable = new WeakRef(packed);
  const geometry = new THREE.BufferGeometry();
  fittings.set(geometry, packed);
  for (const [name, a] of Object.entries(packed.attrs)) {
    geometry.setAttribute(name, new THREE.BufferAttribute(a.array, a.size));
  }
  const { triangles, solidCount, volumeCount } = packed;
  geometry.setIndex(new THREE.BufferAttribute(triangles, 1));
  geometry.addGroup(0, solidCount, 0);
  // Continue the translucent layer over the whole strip. The first
  // pass only occludes its dense centre. The two edges can then fade
  // without a visible square cut at either end of the opaque section.
  geometry.addGroup(0, triangles.length - volumeCount, 1);
  geometry.addGroup(triangles.length - volumeCount, volumeCount, 2);
  return { geometry, guides };
}
