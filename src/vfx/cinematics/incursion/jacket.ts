import * as THREE from 'three/webgpu';
import type { FxScope } from '../../VFXManager';

const { smoothstep: smooth, lerp } = THREE.MathUtils;
const bell = (v: number) => Math.exp(-v * v);
const sides = 128;

interface Arm {
  s: number;
  shoulder: THREE.Bone;
  elbow: THREE.Bone;
  hinge: THREE.Bone;
}

/**
 * Cut two compressed shapes per sleeve, one for lifting the arm, one
 * for drawing the hand into the ribs. The crease follows the inside of
 * the hinge. Keep the armhole and the leather cuff fixed in both cuts.
 */
function sleeveFolds(geo: THREE.BufferGeometry) {
  const rest = geo.attributes.position as THREE.BufferAttribute;
  const forms: THREE.BufferAttribute[] = [], normals: THREE.BufferAttribute[] = [];
  for (const side of [-1, 1]) for (const turn of [0.655, 2.372]) {
    const pos = rest.clone();
    for (let i = 0; i < pos.count; i++) {
      const l = side * rest.getX(i) - 0.223;
      if (l <= 0.054 || l >= 0.418) continue;
      const y = rest.getY(i), z = rest.getZ(i);
      const a = Math.atan2(z, y - 0.259);
      const inner = Math.cos(a - turn), bias = Math.sin(a - turn);
      const t = smooth(inner, -0.85, 0.97);
      const gather = smooth(l, 0.054, 0.119) * (1 - smooth(l, 0.39, 0.418));
      // Two darts running away from the seam, tapering out as the
      // cloth stretches across the biceps. Leave a broad smooth plane.
      const diagonal = l + 0.045 * Math.cos(a) + 0.011 * Math.cos(3 * a + l * 14) + 0.006 * side;
      const dart = 0.0069 * bell((diagonal - 0.104) / 0.011)
        - 0.0032 * bell((diagonal - 0.119) / 0.009)
        + 0.0037 * bell((diagonal - 0.137) / 0.015);
      // A family of short broken ridges that fan out from the elbow.
      // Their pitch differs on either side of the main compression fold.
      const arc = l + 0.029 * bias + 0.009 * Math.sin(3 * a + 8.7 * l + side * 0.87);
      const hook = l - 0.017 * bias - 0.009 * Math.cos(2 * a - 11 * l + side * 0.53);
      const tuck = 0.0061 * bell((arc - 0.235) / 0.013)
        - 0.0021 * bell((arc - 0.252) / 0.009)
        + 0.0046 * bell((arc - 0.271) / 0.012);
      const fold = 0.00514 * bell((hook - 0.305) / 0.0112)
        - 0.00193 * bell((hook - 0.321) / 0.0105)
        + 0.0065 * bell((hook - 0.34) / 0.015)
        + 0.0038 * bell((arc - 0.372) / 0.012);
      const bulge = 0.0048 * bell((l - 0.163) / 0.081);
      const r = gather * (dart * (0.36 + 0.61 * t) + bulge * t
        + tuck * (0.27 + 0.73 * t) + fold * (0.34 + 0.65 * t));
      pos.setY(i, y + Math.cos(a) * r);
      pos.setZ(i, z + Math.sin(a) * r);
    }
    const form = new THREE.BufferGeometry();
    form.setAttribute('position', pos);
    form.setIndex(geo.index);
    form.computeVertexNormals();
    forms.push(pos);
    normals.push(form.attributes.normal as THREE.BufferAttribute);
  }
  geo.morphAttributes.position = forms;
  geo.morphAttributes.normal = normals;
}

/** Sweep each sleeve out of a hole in the bodice. All three pieces share
 * vertices, rest coordinates, deformation and normals at the armhole. */
export function fitJacket(fx: FxScope, material: THREE.Material, body: THREE.BufferGeometry,
  trunk: THREE.Bone, arms: Arm[], dye: string, neck: THREE.Bone) {
  const pos = Array.from(body.attributes.position.array);
  const idx: number[] = [];
  const bottom = 47, top = 83, half = 17;
  const rows = pos.length / 3 / sides;
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < sides; i++) {
      const col = i % (sides / 2);
      if (j >= bottom && j < top && (col < half || col >= sides / 2 - half)) continue;
      const a = i + sides * j, b = (i + 1) % sides + sides * j;
      idx.push(a, a + sides, b + sides, b + sides, b, a);
    }
  }
  body.dispose();
  const joints = [trunk], inverses = [new THREE.Matrix4()];
  const profiles = [
    // Length from shoulder pivot, top and bottom of sleeve, front, back.
    [0.011, 0.357, 0.161, 0.112, 0.098],
    [0.039, 0.353, 0.168, 0.106, 0.098],
    [0.071, 0.342, 0.175, 0.094, 0.088],
    [0.099, 0.329, 0.183, 0.084, 0.078],
    [0.119, 0.324, 0.183, 0.081, 0.076],
    [0.155, 0.323, 0.18, 0.083, 0.077],
    [0.192, 0.325, 0.179, 0.083, 0.072],
    [0.234, 0.318, 0.188, 0.077, 0.069],
    [0.273, 0.313, 0.195, 0.065, 0.06],
    [0.301, 0.313, 0.203, 0.056, 0.057],
    [0.327, 0.316, 0.211, 0.054, 0.054],
    [0.349, 0.323, 0.205, 0.058, 0.056],
    [0.372, 0.322, 0.211, 0.059, 0.056],
    [0.394, 0.324, 0.212, 0.0585, 0.056],
    [0.406, 0.322, 0.214, 0.054, 0.055],
    [0.423, 0.316, 0.218, 0.051, 0.05],
    [0.437, 0.31, 0.225, 0.049, 0.045],
  ].map(([x, hi, lo, front, back]) => [hi, lo, front, back, x]);

  function section(k: number, t: number, d: number) {
    const a = profiles[Math.max(k - 1, 0)][d], b = profiles[k][d];
    const c = profiles[k + 1][d], e = profiles[Math.min(k + 2, profiles.length - 1)][d];
    return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - e + (3 * (b - c) + e - a) * t) * t * t);
  }
  for (const { s, shoulder, elbow } of arms) {
    const x0 = Math.abs(shoulder.position.x);
    joints.push(shoulder, elbow);
    const bind = new THREE.Matrix4().makeRotationZ(-s * Math.PI / 2).setPosition(shoulder.position);
    inverses.push(bind.clone().invert(), bind.multiply(new THREE.Matrix4().makeTranslation(0, elbow.position.y, 0)).invert());
    const centre = s < 0 ? sides / 2 : 0;
    const id = (i: number, j: number) => j * sides + (centre + i * s + sides) % sides;
    const hole: number[] = [];
    // Walk the perimeter from the upper back towards the chest.
    for (let i = -half; i < half; i++) hole.push(id(i, top));
    for (let j = top; j > bottom; j--) hole.push(id(half, j));
    for (let i = half; i > -half; i--) hole.push(id(i, bottom));
    for (let j = bottom; j < top; j++) hole.push(id(-half, j));
    const mid = (top + bottom) / 2;
    const edge = (i: number, j: number) => Math.atan2(i / half, (j - mid) / (top - mid));
    // Ease the square corners into the curved armscye, distributing the
    // change in edge length across the surrounding rows of the chest.
    for (let j = bottom - 7; j <= top + 7; j++) {
      for (let i = -half - 8; i <= half + 8; i++) {
        const d = Math.max(Math.abs(j - mid) - (top - mid), Math.abs(i) - half);
        if (d < 0 || d >= 7) continue;
        const k = id(i, j) * 3;
        const theta = edge(i, j), c = Math.cos(theta), sn = Math.sin(theta);
        const a = 0.89 * (1 - smooth(d, -1, 7));
        const w = 0.155 - 0.018 * c + 0.006 * c * c - 0.0043 * d;
        const y = 0.24 + (0.098 + 0.0042 * d) * c;
        const z = sn * (0.105 + 0.021 * Math.max(0, sn) + d * 0.0014);
        pos[k] = lerp(pos[k], w * s, a);
        pos[k + 1] = lerp(pos[k + 1], y, a);
        pos[k + 2] = lerp(pos[k + 2], z, a);
      }
    }
    const angles = hole.map((n) => edge(s * (((n % sides) - centre + sides * 1.5) % sides - sides / 2),
      Math.floor(n / sides)));
    let last = hole;
    const join = 16, density = 6;
    for (let step = 1; step <= join + density * (profiles.length - 1); step++) {
      const v = Math.min(1, step / join);
      const n = Math.max(0, step - join) / density;
      const k = Math.min(Math.floor(n), profiles.length - 2);
      const hi = section(k, n - k, 0), lo = section(k, n - k, 1);
      const front = section(k, n - k, 2), back = section(k, n - k, 3);
      const u = section(k, n - k, 4);
      const ring: number[] = [];
      for (let i = 0; i < hole.length; i++) {
        const root = hole[i] * 3;
        const a = angles[i], c = Math.cos(a), sn = Math.sin(a);
        const x = lerp(pos[root] * s, x0 + u, v);
        const l = x - x0;
        // Follow the two curved double seams on the sleeve down into
        // the turn of the elbow. Both halves share the same crown.
        const lat = 1 - Math.abs(a) / Math.PI;
        const seam = x - 0.183 - (0.154 + 0.039 * bell((lat - 0.716) / 0.326)) / 2.07;
        const hem = x - 0.183 - (0.683 + 0.163 * lat) / 2.07;
        const tuck = bell((seam - 0.024) / 0.039) * (0.54 - 0.38 * c);
        const axilla = bell((l - 0.039 + 0.024 * c) / 0.048) * smooth(-c, 0.1, 0.97);
        const elbowFold = bell((l - 0.289) / 0.047) * (0.5 + 0.35 * sn);
        const bias = Math.sin(l * 197 + c * 7.79 + 1.82 * Math.sin(a * 2.67 - l * 29));
        const press = Math.sin(l * 178 - c * 6.14 + 2.98 * sn);
        const fold = 0.0023 * tuck * Math.sin(seam * 356 + 0.79 * Math.cos(a * 6.7))
          + 0.00252 * axilla * Math.sin(seam * 237 + 3.1 * c + 0.96 * bias)
          + 0.00231 * elbowFold * (bias + 0.356 * press)
          - 0.0024 * bell(seam / 0.004) - 0.00152 * bell(hem / 0.00548)
          + 0.000816 * bell((Math.abs(hem) - 0.00691) / 0.00414);
        const flex = 0.0032 * bell((l - 0.176) / 0.065) * Math.sin(4 * a + l * 14)
          + 0.0031 * bell((l - 0.207) / 0.067) * Math.cos(3 * a - l * 11.6)
          + 0.0029 * bell((l - 0.361) / 0.039) * Math.cos(a * 5 + l * 13);
        // Oblique pleats where the arm compresses the side of the
        // coat. The directions diverge on either side of the deltoid.
        const dart = l + 0.049 * c + 0.014 * Math.cos(a * 3 + l * 14);
        const ridge = bell((dart - 0.114) / 0.053) * (0.73 + 0.25 * sn);
        const pucker = (Math.sin(dart * 179) + 0.47 * Math.sin(dart * 268 + 2.71 * c + 5.41 * l))
          * ridge * 0.00125 + 0.00168 * Math.sin(a * 7 + l * 47) * bell((l - 0.168) / 0.093)
          + 0.00116 * Math.cos(a * 3 - 176 * l + c * 4.12 + 0.715 * s) * bell((l - 0.37) / 0.023);
        const r = (fold + flex + pucker) * v + 0.005 * Math.sin(v * Math.PI);
        const y = lerp(pos[root + 1], lerp(lo, hi, 0.5 + 0.5 * c), v);
        const z = lerp(pos[root + 2], sn * (sn > 0 ? front : back), v);
        ring.push(pos.length / 3);
        pos.push(s * x, y + c * r, z + sn * r);
      }
      for (let i = 0; i < hole.length; i++) {
        const j = (i + 1) % hole.length;
        const a = last[i], b = last[j], d = ring[i], e = ring[j];
        if (s > 0) idx.push(a, b, e, e, d, a);
        else idx.push(a, d, e, e, b, a);
      }
      last = ring;
    }
  }
  // A sixth joint sits inside the skull just behind the ear canal.
  // The neckline stays with the sternum. Progressively attach the skin
  // above it to this joint. Turn the throat fully with the head before
  // reaching the lower jaw, preserving its volume in the opening turn.
  const atlas = joints.push(neck) - 1;
  inverses.push(new THREE.Matrix4().makeTranslation(0, -0.488, 0));
  for (const { elbow, hinge } of arms) {
    const forearm = joints.indexOf(elbow);
    joints.push(hinge);
    inverses.push(inverses[forearm].clone());
  }
  // Discard the unused armhole interiors and keep the original normal
  // interpolation through every welded seam, even when both elbows bend.
  const geo = new THREE.BufferGeometry();
  const remap = new Int32Array(pos.length / 3).fill(-1);
  const xyz: number[] = [], st: number[] = [], panel: number[] = [], rgb: number[] = [];
  const bones: number[] = [], weights: number[] = [];
  const colour = new THREE.Color(dye);
  for (let i = 0; i < idx.length; i++) {
    const j = idx[i];
    if (remap[j] === -1) {
      remap[j] = xyz.length / 3;
      const px = pos[3 * j], y = pos[3 * j + 1], z = pos[3 * j + 2];
      const x = Math.abs(px), s = px < 0 ? -1 : 1;
      xyz.push(px, y, z);
      const hole = smooth(y, 0.121, 0.191) * (1 - smooth(y, 0.351, 0.388));
      const raised = smooth(x, 0.13, 0.32) * Math.max(hole, smooth(x, 0.197, 0.251));
      const distal = smooth(x, 0.432, 0.624);
      const twist = lerp(0.146, 0.186, smooth(y, 0.17, 0.29));
      const sleeve = smooth(x, twist - 0.039, 0.326) * Math.max(hole, smooth(x, 0.174, 0.228));
      const throat = smooth(y, 0.346 + 0.118 * x, 0.43) * (1 - sleeve);
      // Neck and elbow masks have disjoint support, so each vertex
      // still needs no more than four weights for the live skeleton.
      const round = 0.49 * Math.sin(Math.PI * distal) ** 2;
      const arm = sleeve - round;
      bones.push(0, s < 0 ? 1 : 3, s < 0 ? 2 : 4, round > 0 ? atlas + (s < 0 ? 1 : 2) : atlas);
      weights.push(1 - sleeve - throat, arm * (1 - distal), arm * distal, throat + round);
      const seam = Math.max(0, x - 0.157);
      // Both pieces of the garment meet along the lateral seam. The rear
      // triceps panel sits slightly lower than the front biceps dart.
      const rear = smooth(-z, 0, 0.049);
      const u = 895 - 8 * rear + s * (x * 1932 - seam * (481 + 163 * smooth(x, 0.29, 0.47)));
      const v = 750 - y * 1610 - (64 + y * 90) * raised + (24 + (y - 0.253) * 339) * raised * rear;
      const chest = smooth(z, -0.024, 0.033) * (1 - raised);
      const shade = Math.max(smooth(z, -0.031, 0.044), 0.957 * rear) * smooth(y, -0.108, -0.064)
        * (1 - smooth(y, 0.319 + 0.39 * x, 0.358 + 0.39 * x));
      st.push(u / 1774, 1 - v / 887, shade);
      const shadow = bell((x - 0.229) / 0.054) * bell((y - 0.156) / 0.052);
      const hem = smooth(x, 0.593 + z * 0.107, 0.626 + z * 0.107);
      panel.push(chest, raised * s, 0, 1 - 0.261 * shadow - 0.73 * hem);
      rgb.push(colour.r, colour.g, colour.b);
    }
    idx[i] = remap[j];
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('cut', geo.attributes.position.clone());
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  geo.setAttribute('pattern', new THREE.Float32BufferAttribute(st, 3));
  geo.setAttribute('panel', new THREE.Float32BufferAttribute(panel, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  sleeveFolds(geo);
  const jacket = new THREE.SkinnedMesh(geo, material);
  jacket.bind(fx.track(new THREE.Skeleton(joints, inverses)), new THREE.Matrix4());
  jacket.frustumCulled = false;
  return jacket;
}
