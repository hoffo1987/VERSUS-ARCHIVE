import * as THREE from 'three/webgpu';

// Geometry only. This module is independent of the photographic maps
// so the worker can start on the hair while material maps are loading.
const bell = (v: number) => Math.exp(-v * v);

// Keep the coarse rings under the hair and triple the sampling rate over
// the central face. The shared seams remain at their original coordinates.
// Retain the source longitudes so the comb can locate the new triangles.
function refine(total: number, from: number, to: number) {
  const fine = (i: number) => i + 2 * THREE.MathUtils.clamp(i - from, 0, to - from);
  const steps = fine(total);
  const values = Array.from({ length: steps + 1 }, (_, i) =>
    (i - 2 / 3 * THREE.MathUtils.clamp(i - from, 0, fine(to) - from)) / total);
  return { fine, steps, values };
}
const columns = refine(166, 27, 55);
const rings = refine(132, 74, 103);
const lipRow = rings.fine(92);
const firstLip = columns.fine(31) + 1, lastLip = columns.fine(53) - 1;

// Unzip one short arc of the sphere. The lip corners still share vertices
// with both cheeks. The two free edges meet exactly in the closed poses.
function splitLips(head: THREE.SphereGeometry) {
  const pitch = head.parameters.widthSegments + 1;
  const row = lipRow * pitch, first = row + firstLip, last = row + lastLip;
  const original = head.attributes.position.count;
  for (const key of ['position', 'uv']) {
    const src = head.getAttribute(key);
    const n = src.itemSize;
    const out = new Float32Array((original + last - first + 1) * n);
    out.set(src.array);
    out.set(src.array.slice(first * n, (last + 1) * n), original * n);
    head.setAttribute(key, new THREE.BufferAttribute(out, n));
  }
  const index = head.index!.array;
  for (let i = 0; i < index.length; i += 3) {
    if (Math.max(index[i], index[i + 1], index[i + 2]) < row + pitch) continue;
    for (let j = i; j < i + 3; j++) if (index[j] >= first && index[j] <= last) {
      index[j] = original + index[j] - first;
    }
  }
  return original;
}

// Follow the opening counterclockwise, including the shared corner
// vertices. The inner cheek liner uses this ring in every expression.
export function lipBoundary(skull: THREE.SphereGeometry) {
  const count = lastLip - firstLip + 1;
  const top = lipRow * (skull.parameters.widthSegments + 1) + firstLip;
  const lower = skull.attributes.position.count - count;
  return [
    top - 1, ...Array.from({ length: count }, (_, i) => lower + i),
    top + count, ...Array.from({ length: count }, (_, i) => top + count - 1 - i),
  ];
}

// Pixel coordinates in the 1254 px closed-mouth study, from left to right.
// Two shallow peaks turn up at the base of the philtrum.
function seamHeight(x: number) {
  return 871 - 4.1 * bell((Math.abs(x - 7) - 57) / 33) + 2.1 * bell((x + 124) / 28);
}

// Elliptical sections in the coordinate system of the neutral face study.
// The depth of each feature is in scene metres.
function skull() {
  const profile = [
    [-165, 1, 0.012, -0.02], [-100, 261, 0.077, -0.089], [24, 374, 0.101, -0.112],
    [185, 425, 0.113, -0.125], [353, 422, 0.118, -0.127], [468, 416, 0.113, -0.122],
    [616, 399, 0.116, -0.106], [748, 379, 0.11, -0.091], [828, 356, 0.107, -0.071],
    [877, 337, 0.107, -0.055], [916, 307, 0.106, -0.043], [971, 269, 0.106, -0.02], [1058, 193, 0.108, 0.022], [1117, 114, 0.102, 0.058],
    [1134, 75, 0.096, 0.069], [1144, 0.4, 0.081, 0.08],
  ];
  const head = new THREE.SphereGeometry(1, columns.steps, rings.steps);
  head.userData.longitude = columns.values;
  const lowerEdge = splitLips(head);
  const pitch = columns.steps + 1;
  const mouthRow = lipRow * pitch + firstLip;
  const heights = rings.values.map(v => 489.5 - Math.cos(v * Math.PI) * 654.5);
  const s = heights[lipRow];
  head.deleteAttribute('normal');
  const pos = head.attributes.position;
  const jaw = pos.clone();
  const effort = pos.clone();
  const lips = pos.clone();
  const grimace = pos.clone();
  const lids = pos.clone();
  const cry = pos.clone();
  const purse = pos.clone();
  const inhale = pos.clone();
  const st = head.attributes.uv;
  const side = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < pos.count; i++) {
    const index = i < lowerEdge ? i : mouthRow + i - lowerEdge;
    const y = heights[Math.floor(index / pitch)];
    let j = 0;
    while (j < profile.length - 2 && y > profile[j + 1][0]) j++;
    const a = profile[j], b = profile[j + 1];
    const prev = profile[Math.max(0, j - 1)], next = profile[Math.min(profile.length - 1, j + 2)];
    const t = (y - a[0]) / (b[0] - a[0]);
    const value = (k: number) => {
      const m = (b[k] - prev[k]) / (b[0] - prev[0]);
      const n = (next[k] - a[k]) / (next[0] - a[0]);
      return THREE.MathUtils.lerp(a[k], b[k], t * t * (3 - 2 * t))
        + (b[0] - a[0]) * t * (1 - t) * (m * (1 - t) - n * t);
    };
    const angle = columns.values[index % pitch] * 2 * Math.PI;
    const nx = -Math.cos(angle);
    const outward = Math.sin(angle);
    const x = nx * value(1);
    const d = Math.abs(x);
    const f = (mid: number, row: number, w: number, h: number) => bell((d - mid) / w) * bell((y - row) / h);
    // Bridge, paired tip cartilages, alar wings, columella and nostril.
    // The thin plane below the tip returns to the philtrum at an angle.
    const nose = 0.0155 * f(0, 599, 56, 159) + 0.0145 * f(10, 663, 67, 63)
      + 0.00431 * f(14, 688, 54, 39) + 0.0143 * f(77, 687, 42, 43)
      + 0.00531 * f(0, 709, 36, 31) - 0.00799 * f(57, 716, 32, 18)
      - 0.00217 * f(106, 697, 20, 33) - 0.0031 * f(54, 676, 21, 33);
    // The lower orbital rim supports the globe out to its outer corner.
    const socket = 0.00351 * f(195, 496, 68, 41) - 0.00079 * f(179, 446, 67, 25)
      + 0.00063 * f(206, 475, 47, 34);
    const brow = 0.011 * f(163, 459 - d * 0.19, 136, 49) - 0.0124 * f(176, 483, 98, 53)
      + 0.0056 * f(177, 474, 74, 29) + 0.0017 * f(36, 397, 15, 72);
    const cheek = 0.012 * f(263, 584, 126, 112) - 0.003 * f(223, 739, 68, 87)
      - 0.00143 * f(86 + (y - 696) * 0.47, 787, 37, 95);
    const muzzle = 0.0071 * f(0, 787, 126, 67) + 0.0016 * f(12, 791, 54, 31)
      + 0.0013 * f(31, 788, 19, 51)
      + 0.0047 * f(0, 934, 142, 92);
    const mouth = muzzle + 0.0061 * f(0, 858, 153, 63) + 0.0101 * f(0, 1053, 146, 73)
      + 0.00387 * f(34, 837, 83, 24) + 0.00567 * f(0, 905, 104, 27);
    const z = THREE.MathUtils.lerp(value(3), value(2), (1 + outward) / 2)
      + (nose + socket + brow + cheek + mouth) * Math.max(0, outward);
    const front = Math.max(0, outward);
    const lipX = x - 6, radius = Math.abs(lipX);
    const contour = (seamHeight(x) - s) * bell((y - s) / 39) * (1 - smooth(radius, 130, 186)) * smooth(front, 0.4, 0.83);
    // A soft floor between the chin and the throat. Two shallow
    // digastric ridges lead back towards the angles of the jaw.
    const underChin = smooth(y, 916, 1094) * (1 - smooth(z, 0.027, 0.097));
    const belly = bell((d - 72 - (0.063 - z) * 1057) / 57);
    const floor = underChin * (0.0084 + 0.0024 * belly) * (1 - 0.6 * smooth(d, 185, 347));
    const wing = 0.00213 * f(89, 689, 39, 43) * front;
    // The lip corners sit below the central seam in repose. Follow the
    // curvature of the muzzle without bending the philtrum or chin.
    const corners = bell((radius - 137) / 77) * bell((y - s) / 74) * front;
    const px = x * 0.000222 + wing * Math.sign(x);
    const py = (473 - y - contour) * 0.000204 - floor - 0.00206 * corners;
    pos.setXYZ(i, px, py, z);
    // At rest the two borders touch. Open about the masseter, then
    // close only the sides of the gap as he rounds the two vowels.
    const lower = i >= lowerEdge || y > s + 0.1;
    const aperture = (1 - smooth(radius, 18, 139)) * front;
    const mandible = smooth(y, s, 970) * (0.25 + 0.75 * front);
    const gap = (lower ? -0.01143 : 0.00445) * aperture;
    const arc = gap * bell((y - s) / (lower ? 101 : 49));
    const chin = lower ? mandible * (1 - aperture * bell((y - s) / 101)) : 0;
    jaw.setXYZ(i, px, py + arc - 0.0124 * chin, z - chin * 0.0038);
    const roundOff = smooth(radius, 3, 54);
    purse.setXYZ(i, px, py - arc * roundOff, z + 0.0013 * aperture * bell((y - s) / 52));
    const furrow = f(113, 398, 130, 73) * front;
    const squint = f(220, 550, 108, 61) * front;
    const snarl = f(106, 795, 78, 72) * front;
    effort.setXYZ(i, px * (1 - furrow * 0.106),
      py - 0.0045 * furrow + 0.0037 * squint + 0.004 * snarl,
      z + 0.0036 * (furrow + squint) + 0.0027 * snarl);
    const round = f(0, 865, 201, 88) * front;
    lips.setXYZ(i, px * (1 - 0.376 * round), py + (s - y) * 0.000064 * round, z + 0.0076 * round);
    // The masseter presses out against the cheeks while the alar wings
    // and one corner of the upper lip lift. Keep the teeth on the maxilla.
    // A tense masseter broadens the jaw near the hinge. Carry this
    // volume around the flank of the mandible, past the front projection.
    const jawMuscle = f(331, 808, 89, 107) * smooth(outward, -0.48, 0.42);
    const lipCorner = f(117, 791, 59, 57) * front * (x > 0 ? 1 : 0.29);
    const flare = f(93, 686, 48, 69) * front;
    const furrows = f(105 + 0.48 * (y - 642), 734, 26, 107) * front;
    const bag = f(201, 519 - 0.112 * (d - 186), 91, 31) * front;
    const cushion = f(159, 460 - 0.103 * (d - 176), 109, 32) * front;
    const pouch = f(196, 550 - 0.112 * (d - 186), 92, 12) * front;
    const clench = f(11, 850, 131, 41) * front;
    // Retract each lip independently over the stationary upper arch.
    // The sneer lifts the nearer canine before exposing the incisors.
    // The commissures stay welded to the cheeks even at maximum load.
    // Give the slit a vertical tangent where each free edge ends.
    // The column parameter is shared by the lip edges and inner lining.
    const across = (index % pitch - firstLip + 1) * 2 / (lastLip - firstLip + 2) - 1;
    // The lip corners catch on the contracting cheek. Keep the wide
    // opening over the incisors while drawing the ends together.
    const tuck = 0.323 * bell((across + 0.884) / 0.218) + 0.197 * bell((across - 0.908) / 0.152);
    const curl = Math.sqrt(Math.max(0, 1 - across ** 4)) * (1 - tuck) * front;
    const cheekLift = 0.0023 * lipCorner + 0.0035 * flare + 0.0017 * furrows;
    const snare = bell((lipX - 93) / 51);
    const asymmetry = 0.00176 * snare - 0.00128 * bell((lipX + 104) / 51);
    const corner = bell((radius - 141) / 27);
    const lipTilt = (asymmetry - 0.00106 * corner) * bell((y - s) / 87) * front + 0.0012 * corners;
    const retract = lower ? -0.00624 - 0.00027 * snare : 0.00538 + 0.00143 * snare;
    const exposed = curl * bell((y - s) / (lower ? 83 : 89));
    const retreat = (0.00146 * exposed + 0.00121 * corner) * bell((y - s) / 23);
    const stretch = bell((y - s) / 77) * front * (1 - smooth(radius, 102, 213));
    grimace.setXYZ(i, px * (1 + 0.061 * jawMuscle + 0.04 * flare + 0.021 * stretch),
      py + cheekLift + lipTilt + exposed * retract + 0.00117 * bag - 0.00092 * cushion,
      z - 0.00181 * clench - retreat + 0.0031 * jawMuscle - 0.00128 * furrows + 0.0018 * lipCorner
        + 0.00127 * bag - 0.00052 * pouch + 0.00067 * cushion);
    const fold = f(180, 458, 79, 24) * front;
    const relax = f(128, 394, 109, 67) * front;
    lids.setXYZ(i, px, py - fold * 0.006 + relax * 0.003,
      z + 0.002 * fold - 0.0016 * relax);
    // The face registers the effort before the body moves. Open the
    // upper lid farther than the lower, with a smaller pull on the brow.
    // The same impulse lifts the alar wings, leaving the teeth still.
    const palpebra = f(179, 455 - 0.097 * (d - 179), 75, 24) * front;
    const lowerLid = f(181, 499 - 0.091 * (d - 179), 85, 23) * front;
    const nasal = f(95, 704, 46, 43) * front;
    inhale.setXYZ(i, px * (1 + nasal * 0.076),
      py + 0.0024 * palpebra - 0.00094 * lowerLid + 0.00184 * relax + nasal * 0.00084,
      z - 0.00084 * palpebra + 0.00125 * lowerLid + 0.00113 * nasal);
    // The mandible swings about the joint below the ears. Keep the nose
    // and maxilla stationary and lift the corners of the upper lip.
    const hinge = smooth(y, 817, 970);
    const under = lower ? hinge + (1 - hinge) * aperture : hinge * (1 - aperture);
    const roll = 0.091 * under * (0.32 + 0.68 * front);
    const jawArm = z + 0.011;
    const lipLift = f(61, 781, 117, 41) * front;
    const hingeY = py + 0.037;
    cry.setXYZ(i, px * (1 - 0.032 * under),
      hingeY * Math.cos(roll) - jawArm * Math.sin(roll) - 0.037 + lipLift * 0.0039,
      jawArm * Math.cos(roll) + hingeY * Math.sin(roll) - 0.011 + lipLift * 0.002);
    // Two perpendicular views on one continuous skull. The side view
    // owns the temple, beard and underside of the jaw. Keep it tied to
    // the undeformed mandible when the jaw morphs.
    const weightSide = 1 - smooth(outward, 0.178, 0.669);
    const row = Math.min(1131, Math.abs(y + contour));
    const cheekU = 839 - z * 5450;
    const underJaw = smooth(row, 727, 1095) * smooth(cheekU, 328, 611);
    const cheekV = row - 67 * underJaw - 55 * smooth(row, 1031, 1131);
    const temple = smooth(cheekV, 251, 381) * (1 - smooth(cheekV, 711, 813));
    // Suppress the ear in the planar study. The helix is a separate
    // surface with a shadow in the concha and light through the rim.
    const u = cheekU - Math.max(0, cheekU - 697) * 0.85 * temple;
    side.setXYZ(i, Math.min(1191, u) / 1254, 1 - cheekV / 1254, weightSide);
    st.setXY(i, (x + 635) / 1254, 1 - row / 1254);
  }
  head.setAttribute('profileUV', side);
  head.morphAttributes.position = [jaw, effort, lips, grimace, lids, cry, purse, inhale];
  head.morphAttributes.normal = head.morphAttributes.position.map((target) => {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', target);
    shape.setIndex(head.index);
    shape.computeVertexNormals();
    return shape.attributes.normal;
  });
  head.computeVertexNormals();
  head.computeBoundingSphere();
  return head;
}

// Each draw receives a private copy, including all expression targets.
export const neutralSkull = skull();

// Coordinates in the front portrait. Locate the triangle at the sample
// height, accounting for the changing width of adjacent skull rings.
export function skinPoint(skull: THREE.SphereGeometry, x: number, y: number) {
  const pitch = skull.parameters.widthSegments + 1;
  const st = skull.attributes.uv;
  const { lerp } = THREE.MathUtils;
  let row = 0, last = skull.parameters.heightSegments;
  const v = 1 - y / 1254;
  while (last - row > 1) {
    const mid = (row + last) >> 1;
    if (st.getY(mid * pitch) > v) row = mid;
    else last = mid;
  }
  const top = row * pitch;
  const u = x / 1254;
  const h = (st.getY(top) - v) / (st.getY(top) - st.getY(top + pitch));
  let a = top + 1;
  const end = top + columns.fine(83) - 1;
  while (a < end && lerp(st.getX(a + 1), st.getX(a + 1 + pitch), h) < u) a++;
  const b = a + pitch;
  const k = lerp(st.getX(a), st.getX(b + 1), h);
  const right = u > k;
  const w = right ? (u - k) / (st.getX(a + 1) - st.getX(a)) : (k - u) / (st.getX(b + 1) - st.getX(b));
  return { i0: a, i1: b + 1, i2: right ? a + 1 : b, w0: right ? 1 - h - w : 1 - h, w1: right ? h : h - w, w2: w };
}
