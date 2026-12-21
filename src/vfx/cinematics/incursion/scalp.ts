import * as THREE from 'three/webgpu';

const { clamp, lerp } = THREE.MathUtils;

/** Coordinates on the actual skull. The face is a sculpted sphere with
 * horizontal rings. Use its sections to find a longitude, then interpolate
 * on the two original triangles, including the relief of the temples.
 * Authored comb paths use millimetres. */
export function scalpSurface(skull: THREE.SphereGeometry) {
  const pos = skull.attributes.position;
  const { widthSegments: steps, heightSegments: rows } = skull.parameters;
  const pitch = steps + 1;
  // Recover the column from an angle, also on the refined facial grid.
  const longitude: number[] = skull.userData.longitude;
  function column(u: number) {
    let a = 0, b = steps;
    while (b - a > 1) {
      const i = (a + b) >> 1;
      if (longitude[i] <= u) a = i;
      else b = i;
    }
    return a + (u - longitude[a]) / (longitude[b] - longitude[a]);
  }
  const frontIndex = Math.round(column(0.25)), backIndex = Math.round(column(0.75));
  const rings = Array.from({ length: rows + 1 }, (_, j) => {
    const k = j * pitch;
    const front = 1000 * pos.getZ(k + frontIndex);
    const back = 1000 * pos.getZ(k + backIndex);
    return {
      y: pos.getY(k) * 1000,
      radius: 1000 * Math.abs(pos.getX(k)),
      depth: (front - back) / 2,
      centre: (front + back) / 2,
    };
  });

  // Locate the line between two rows without assuming a spherical head.
  function latitude(y: number) {
    let a = 0, b = rows;
    while (b - a > 1) {
      const i = (a + b) >> 1;
      if (rings[i].y > y) a = i;
      else b = i;
    }
    return a + clamp((rings[a].y - y) / (rings[a].y - rings[b].y), 0, 0.99999);
  }

  const q = new THREE.Vector3();
  function sample(angle: number, y: number, target: THREE.Vector3) {
    const u = column((1.25 + angle / (2 * Math.PI)) % 1);
    const v = latitude(y);
    const i = Math.floor(u), j = Math.floor(v), a = u - i, b = v - j;
    const k = j * pitch + i;
    // SphereGeometry's diagonal runs from the top left to the bottom right.
    target.fromBufferAttribute(pos, k).multiplyScalar(1 - Math.max(a, b))
      .addScaledVector(q.fromBufferAttribute(pos, a > b ? k + 1 : k + pitch), Math.abs(a - b))
      .addScaledVector(q.fromBufferAttribute(pos, k + pitch + 1), Math.min(a, b));
    return target.multiplyScalar(1000);
  }

  const p = new THREE.Vector3();
  function radial(direction: THREE.Vector3) {
    let near = 0, far = 166, x = 0, z = 0, y = 0;
    for (let i = 0; i < 13; i++) {
      const distance = (near + far) / 2;
      y = direction.y * distance;
      if (y >= rings[0].y) { far = distance; continue; }
      const row = latitude(y), j = Math.floor(row), a = rings[j], b = rings[j + 1];
      x = direction.x * distance / lerp(a.radius, b.radius, row - j);
      z = (direction.z * distance - lerp(a.centre, b.centre, row - j)) / lerp(a.depth, b.depth, row - j);
      if (x * x + z * z >= 1) far = distance;
      else near = distance;
    }
    return sample(Math.atan2(x, z), y, p);
  }

  // Embed the whole section at its origin, including the outermost flyaways.
  // Curve through the scalp over the first centimetre before allowing lift.
  const dir = new THREE.Vector3();
  function plant(points: THREE.Vector3[], radius: number) {
    const buried = 1.53 + 0.52 * radius;
    const root = radial(dir.copy(points[0]).normalize());
    points[0].copy(root).addScaledVector(dir, -buried);
    for (let i = 1; i < 3; i++) {
      const knot = points[i];
      const base = radial(dir.copy(knot).normalize());
      const gap = knot.distanceTo(base) * Math.sign(knot.dot(dir) - base.dot(dir));
      const height = i === 1 ? clamp(gap * 0.68, 2.4, 10.1) : clamp(gap, 4, 22.5);
      knot.copy(base).addScaledVector(dir, height);
    }
  }

  return { sample, plant };
}

// Longitude around the brow and height above the eye line in millimetres.
// The part is on his left. Neither sideburn has a straight edge.
const edge = [
  [-1.57, 14], [-1.41, -11], [-1.31, -15], [-1.21, 10], [-1.113, 29], [-1.03, 43],
  [-0.913, 52], [-0.83, 68], [-0.73, 76], [-0.58, 82], [-0.39, 84], [-0.263, 81],
  [-0.18, 76], [-0.091, 72], [0.07, 75], [0.29, 78], [0.44, 83], [0.58, 81], [0.76, 74], [0.883, 62],
  [0.97, 51], [1.01, 42], [1.121, 24], [1.24, 2], [1.33, -14], [1.46, 1], [1.57, 19],
];

export function growthHeight(theta: number) {
  const phi = Math.abs(theta);
  if (phi > 1.57) {
    const sweep = THREE.MathUtils.smoothstep(phi, 1.61, 2.45);
    return lerp(theta > 0 ? 19 : 14, -77 + 7 * Math.cos(theta * 9), sweep);
  }
  let j = 0;
  while (j < edge.length - 2 && theta > edge[j + 1][0]) j++;
  const [a, h] = edge[j], [b, k] = edge[j + 1];
  return lerp(h, k, (theta - a) / (b - a));
}
