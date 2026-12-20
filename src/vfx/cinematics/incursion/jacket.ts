import * as THREE from 'three/webgpu';
import type { FxScope } from '../../VFXManager';

const { smoothstep: smooth, lerp } = THREE.MathUtils;
const bell = (v: number) => Math.exp(-v * v);
const sides = 128;

interface Arm {
  s: number;
  shoulder: THREE.Bone;
  elbow: THREE.Bone;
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
    [0.099, 0.329, 0.181, 0.081, 0.078],
    [0.119, 0.326, 0.18, 0.081, 0.077],
    [0.155, 0.332, 0.174, 0.089, 0.078],
    [0.192, 0.332, 0.177, 0.088, 0.075],
    [0.234, 0.323, 0.188, 0.074, 0.069],
    [0.273, 0.311, 0.201, 0.061, 0.058],
    [0.301, 0.309, 0.209, 0.053, 0.053],
    [0.327, 0.316, 0.211, 0.054, 0.054],
    [0.355, 0.322, 0.209, 0.058, 0.058],
    [0.381, 0.322, 0.211, 0.055, 0.055],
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
        const seam = l - 0.044 + 0.024 * c;
        const tuck = bell((seam - 0.022) / 0.039) * (0.56 - 0.4 * c);
        const axilla = bell((seam - 0.003) / 0.048) * smooth(-c, 0.1, 0.97);
        const elbowFold = bell((l - 0.289) / 0.036) * (0.5 + 0.35 * sn);
        const fold = 0.0026 * tuck * Math.sin(seam * 356 + 0.79 * Math.cos(a * 6.7))
          + 0.0044 * axilla * Math.sin(seam * 262 + 2.7 * c)
          + 0.0033 * elbowFold * Math.sin(l * 415 + c * 6) - 0.0026 * bell(seam / 0.004);
        const flex = 0.0042 * bell((l - 0.185) / 0.065) * Math.sin(4 * a + l * 14);
        const r = (fold + flex) * v + 0.005 * Math.sin(v * Math.PI);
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
  // above it to this joint so the back of the neck follows the occiput.
  const atlas = joints.push(neck) - 1;
  inverses.push(new THREE.Matrix4().makeTranslation(0, -0.488, 0));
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
      const distal = smooth(x, 0.468, 0.588);
      const twist = lerp(0.146, 0.186, smooth(y, 0.17, 0.29));
      const sleeve = smooth(x, twist - 0.039, 0.326) * Math.max(hole, smooth(x, 0.174, 0.228));
      const throat = smooth(y, 0.354 + 0.118 * x, 0.487) * (1 - sleeve);
      bones.push(0, s < 0 ? 1 : 3, s < 0 ? 2 : 4, atlas);
      weights.push(1 - sleeve - throat, sleeve * (1 - distal), sleeve * distal, throat);
      const seam = Math.max(0, x - 0.157);
      const u = 895 + s * (x * 1932 - seam * (481 + 163 * smooth(x, 0.29, 0.47)));
      const v = 750 - y * 1610 - (64 + y * 90) * raised;
      const chest = smooth(z, -0.024, 0.033) * (1 - raised);
      const shade = smooth(z, -0.031, 0.044) * smooth(y, -0.108, -0.064)
        * (1 - smooth(y, 0.319 + 0.39 * x, 0.358 + 0.39 * x));
      st.push(u / 1774, 1 - v / 887, shade);
      const shadow = bell((x - 0.229) / 0.054) * bell((y - 0.156) / 0.052);
      panel.push(chest, raised * s, 0, 1 - 0.261 * shadow);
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
  const jacket = new THREE.SkinnedMesh(geo, material);
  jacket.bind(fx.track(new THREE.Skeleton(joints, inverses)), new THREE.Matrix4());
  jacket.frustumCulled = false;
  return jacket;
}
