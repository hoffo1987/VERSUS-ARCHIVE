import * as THREE from 'three/webgpu';
import { SHOT_TIME, type Performance } from './blocking';
import { posture } from './kinematics';
import { makeReach } from './reach';

// The pattern is a sector, gathered at the collar. All lengths are in metres.
export const LENGTH = 1.59;
export const FLARE = 4.12;
export const span = (v: number) => 0.55 + FLARE * v;
export const CLOTH_HZ = 120;
const DT = 1 / CLOTH_HZ;

export function cut(W: number, H: number, height = 0, p = new Float32Array(3 * (W + 1) * (H + 1))) {
  const ROW = 3 * (W + 1);
  for (let j = 0; j <= H; j++) {
    const v = j / H;
    for (let i = 0; i <= W; i++) {
      const k = j * ROW + 3 * i, u = 2 * i / W - 1;
      p[k] = u * (0.22 + v * 0.377);
      p[k + 1] = Math.max(-1.84 - height, 0.37 - 0.048 * u * u - (1.55 - 0.09 * u * u) * v);
      // The seam has to clear the deltoid even when the arm swings
      // all the way behind the shoulder. Ease in the first two pleats.
      const band = 1 - THREE.MathUtils.smoothstep(v, 0, 0.087);
      const shoulder = 0.032 * u * u - band * (0.017 + 0.024 * u * u);
      p[k + 2] = -0.138 + shoulder - v * 0.29 + Math.cos(i * Math.PI / 2) * (0.013 - 0.0071 * band + 0.16 * v);
    }
  }
  return p;
}

/** Warp, weft, both biases and softer two-hop bending constraints. */
function weave(W: number, H: number) {
  const ROW = (W + 1) * 3;
  const links: number[] = [];
  function link(a: number, b: number, length: number, stiffness: number) {
    // The top row is sewn into the shoulder yoke, so has zero inverse mass.
    const movable = a >= ROW ? stiffness * 0.5 : 0;
    links.push(a, b, length, movable, stiffness - movable);
  }
  const dy = LENGTH / H;
  for (let j = 1; j <= H; j++) {
    const dx = span(j / H) / W;
    const bias = Math.hypot(dy, span((j - 0.5) / H) / W);
    for (let i = 0; i <= W; i++) {
      const k = j * ROW + i * 3;
      link(k - ROW, k, dy, 1);
      // Slightly different crease memory at each gather. Let the folds
      // widen, narrow and wander across the bias on the way to the hem.
      const grain = 0.74 * Math.cos(i * 0.817 + j * 0.204) + 0.26 * Math.sin(i * 1.634 - j * 0.371);
      if (j > 1) link(k - 2 * ROW, k, dy * 2, 0.31 * (1 - 0.17 * grain));
      if (i > 1) link(k - 6, k, dx * (1.69 + 0.253 * grain), 0.098 * (1 - 0.29 * j / H));
      if (!i) continue;
      link(k - 3, k, dx, 0.93);
      link(k - ROW - 3, k, bias, 0.49);
      link(k - ROW, k - 3, bias, 0.49);
    }
  }
  return new Float32Array(links);
}

export type Limb = { shoulder: THREE.Bone; elbow: THREE.Bone; hand: THREE.Object3D };

// Work in the actor's frame. Sweep a sphere of changing radius between
// two joints. At a given (x,y) the squared remaining depth is a parabola
// in the sweep parameter. Its minimum back surface can be solved directly,
// including the case of a bracer pointing almost straight at the camera.
function sleeve() {
  let x = 0, y = 0, z = 0, dx = 0, dy = 0, dz = 0, r = 0, dr = 0;
  let left = 0, right = 0, top = 0, bottom = 0, back = 0, span2 = 0, tilt = 0;
  // Extend the back of the tapered capsule along its tangent. An edge
  // blowing past the silhouette can then roll onto the sleeve without
  // jumping the whole diameter in a single substep.
  const slope = 1.71, diagonal = Math.hypot(1, slope);
  let length2 = 0, gradient = 0, factor = 0;
  function fit(a: THREE.Vector3, b: THREE.Vector3, start: number, end: number) {
    x = a.x; y = a.y; z = a.z;
    dx = b.x - x; dy = b.y - y; dz = b.z - z;
    r = start; dr = end - start;
    left = Math.min(x - r, b.x - end); right = Math.max(x + r, b.x + end);
    bottom = Math.min(y - r, b.y - end); top = Math.max(y + r, b.y + end);
    back = Math.min(z - r, b.z - end);
    length2 = dx * dx + dy * dy;
    span2 = length2 - dr * dr;
    gradient = (dz - dr * diagonal) / slope;
    const discriminant = length2 - gradient * gradient;
    factor = discriminant > 1e-10 ? gradient / Math.sqrt(discriminant) : Infinity;
    tilt = span2 > 1e-8 ? dz / Math.sqrt(span2 + dz * dz) : 0;
  }
  function limit(px: number, py: number, pz: number) {
    if (pz < back) return pz;
    const reach = (pz - back) / slope;
    if (px < left - reach || px > right + reach || py < bottom - reach || py > top + reach) return pz;
    const u = px - x, v = py - y;
    const w = u * dx + v * dy, d = u * dy - v * dx;
    const ext = factor === Infinity ? (gradient < 0 ? 1 : 0)
      : Math.max(0, Math.min(1, (w - factor * Math.abs(d)) / length2));
    const a = u - ext * dx, h = v - ext * dy, radial = Math.sqrt(a * a + h * h);
    const radius = r + ext * dr;
    if (radial * diagonal >= radius * slope) {
      return Math.min(pz, z + ext * dz + radial * slope - radius * diagonal);
    }
    const c = r * r - u * u - v * v, b = u * dx + v * dy + r * dr;
    if (span2 < 1e-8) {
      const end = c + 2 * b - span2;
      if (c > 0) pz = Math.min(pz, z - Math.sqrt(c));
      if (end > 0) pz = Math.min(pz, z + dz - Math.sqrt(end));
      return pz;
    }
    const apex = b / span2, h2 = c + apex * b;
    if (h2 <= 0) return pz;
    const t = Math.max(0, Math.min(1, apex - tilt * Math.sqrt(h2 / span2)));
    const square = c + t * (2 * b - t * span2);
    return square > 0 ? Math.min(pz, z + t * dz - Math.sqrt(square)) : pz;
  }
  return { fit, limit };
}

export function armContacts() {
  const arms = [sleeve(), sleeve(), sleeve(), sleeve()];
  const hinge = new THREE.Vector3(), wrist = new THREE.Vector3();
  function pose(limbs: Limb[]) {
    for (let i = 0; i < limbs.length; i++) {
      const { shoulder, elbow, hand } = limbs[i];
      hinge.copy(elbow.position).applyQuaternion(shoulder.quaternion).add(shoulder.position);
      wrist.copy(hand.position).applyQuaternion(elbow.quaternion).applyQuaternion(shoulder.quaternion).add(hinge);
      arms[i * 2].fit(shoulder.position, hinge, 0.109, 0.074);
      arms[i * 2 + 1].fit(hinge, wrist, 0.079, 0.058);
    }
  }
  function limit(x: number, y: number, z: number) {
    if (z < -0.51) return z;
    const k = x < 0 ? 0 : 2;
    return arms[k].limit(x, y, arms[k + 1].limit(x, y, z));
  }
  return { pose, limit };
}

export type SleeveContact = ReturnType<typeof armContacts>;

// A stiff thread is allowed to buckle. Only limit its maximum length.
function limitWarp(ROW: number, p: Float32Array, k: number, limit: number, contact?: SleeveContact) {
  const x = p[k] - p[k - ROW], y = p[k + 1] - p[k + 1 - ROW], z = p[k + 2] - p[k + 2 - ROW];
  const d2 = x * x + y * y + z * z;
  if (d2 <= limit * limit) return;
  const s = limit / Math.sqrt(d2) - 1;
  p[k] += x * s;
  p[k + 1] += y * s;
  const depth = p[k + 2] + z * s;
  p[k + 2] = contact ? contact.limit(p[k], p[k + 1], depth) : depth;
}

// Weft goes taut where a rolling front catches the elbow. Alternate
// direction to avoid pulling the pattern sideways from under the pins.
function settleWeave(W: number, H: number, p: Float32Array, contact: SleeveContact) {
  const ROW = (W + 1) * 3;
  for (let j = 1; j <= H; j++) {
    const length = span(j / H) / W;
    for (let pass = 0; pass < 4; pass++) {
      let excess = 0;
      for (let i = 1; i <= W; i++) {
        const a = j * ROW + (pass & 1 ? W - i : i - 1) * 3, b = a + 3;
        const x = p[a] - p[b], y = p[a + 1] - p[b + 1], z = p[a + 2] - p[b + 2];
        const d2 = x * x + y * y + z * z;
        if (d2 < length * length) continue;
        excess = Math.max(excess, d2);
        const s = 0.584 * (1 - length / Math.sqrt(d2));
        p[a] -= s * x; p[a + 1] -= s * y; p[a + 2] -= s * z;
        p[b] += s * x; p[b + 1] += s * y; p[b + 2] += s * z;
        p[a + 2] = contact.limit(p[a], p[a + 1], p[a + 2]);
        p[b + 2] = contact.limit(p[b], p[b + 1], p[b + 2]);
      }
      if (excess < 1.032 * length * length) break;
    }
    for (let k = j * ROW; k < (j + 1) * ROW; k += 3) limitWarp(ROW, p, k, 1.037 * LENGTH / H, contact);
  }
}

/** Contact between distant pleats. A particle only has to check its own
 * cell and the nearest cell on each axis (diameter <= cell width). The
 * moving edge can roll over itself without gluing adjacent threads. */
function selfContact(W: number, H: number) {
  const count = (W + 1) * (H + 1);
  const cell = new Int16Array(64 ** 3);
  const next = new Int16Array(count);
  const filled = new Uint32Array(count);
  const row = new Uint8Array(count), col = new Uint8Array(count);
  const radius = new Float64Array(count);
  for (let k = 0; k < count; k++) {
    row[k] = Math.floor(k / (W + 1));
    col[k] = k % (W + 1);
    const v = row[k] / H;
    radius[k] = (0.021 + 0.038 * v) * (32 / W);
  }
  return (p: Float32Array, turning: boolean) => {
    const size = 0.238 * (32 / W);
    // The hem has longer segments than the gathered neckline. Use the
    // smallest exclusion distance near the pins to retain the pleats.
    let used = 0;
    for (let i = W + 1; i < count; i++) {
      const k = i * 3;
      const x = p[k] / size, y = p[k + 1] / size, z = p[k + 2] / size;
      const ax = Math.floor(x), ay = Math.floor(y), az = Math.floor(z);
      const key = (ax & 63) + ((ay & 63) << 6) + ((az & 63) << 12);
      const dx = ((ax + (x - ax > 0.5 ? 1 : -1)) & 63) - (ax & 63);
      const dy = (((ay + (y - ay > 0.5 ? 1 : -1)) & 63) - (ay & 63)) << 6;
      const dz = (((az + (z - az > 0.5 ? 1 : -1)) & 63) - (az & 63)) << 12;
      // All of the sites already in the hash lie on this course or a
      // shorter one. Skip adjacent cells beyond the maximum reach.
      const limit = 2 * radius[i] / size;
      const cut = (Math.abs(x - ax - 0.5) < 0.5 - limit ? 1 : 0)
        | (Math.abs(y - ay - 0.5) < 0.5 - limit ? 2 : 0)
        | (Math.abs(z - az - 0.5) < 0.5 - limit ? 4 : 0);
      for (let m = 0; m < 8; m++) {
        if (m & cut) continue;
        const bucket = key + (m & 1 ? dx : 0) + (m & 2 ? dy : 0) + (m & 4 ? dz : 0);
        for (let j = cell[bucket]; j; j = next[j]) {
          if (row[i] - row[j] < 3 && Math.abs(col[i] - col[j]) < (turning || row[i] < 5 ? 2 : 3)) continue;
          const b = j * 3;
          const rx = p[k] - p[b], ry = p[k + 1] - p[b + 1], rz = p[k + 2] - p[b + 2];
          const d2 = rx * rx + ry * ry + rz * rz;
          const thickness = radius[i] + radius[j];
          if (d2 >= thickness * thickness || d2 < 1e-12) continue;
          const d = 0.51 * (thickness / Math.sqrt(d2) - 1);
          p[k] += rx * d; p[k + 1] += ry * d; p[k + 2] += rz * d;
          p[b] -= rx * d; p[b + 1] -= ry * d; p[b + 2] -= rz * d;
        }
      }
      next[i] = cell[key];
      if (!next[i]) filled[used++] = key;
      cell[key] = i;
    }
    for (let i = 0; i < used; i++) cell[filled[i]] = 0;
  };
}

export function simulateCloth(W: number, H: number) {
  const ROW = (W + 1) * 3;
  const contact = armContacts();
  const actor = new THREE.Group();
  const arms = [-1, 1].map(s => {
    const shoulder = new THREE.Bone(), elbow = new THREE.Bone(), hand = new THREE.Object3D();
    return { shoulder, elbow, hand, reach: makeReach(s, shoulder, elbow, hand) };
  });
  const links = weave(W, H);
  const separate = selfContact(W, H);
  const p = new Float32Array(ROW * (H + 1));
  const old = new Float32Array(p.length);
  const frame = new THREE.Matrix4(), delta = new THREE.Matrix4();

  // Express both ends of the Verlet velocity in the new shoulder frame.
  // Only the pinned edge moves rigidly with the actor.
  function changeFrame(points: Float32Array) {
    const m = delta.elements;
    for (let k = ROW; k < p.length; k += 3) {
      const x = points[k], y = points[k + 1], z = points[k + 2];
      points[k] = m[0] * x + m[4] * y + m[8] * z + m[12];
      points[k + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      points[k + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
    }
  }

  function step(t: number, wind: number, lift: number, strain: number) {
    const release = THREE.MathUtils.smoothstep(lift, 0, 0.53);
    const surge = THREE.MathUtils.smoothstep(lift, 0.56, 1);
    const open = Math.max(THREE.MathUtils.smoothstep(wind, 0.71, 0.97), 0.62 * strain, release);
    const arms = THREE.MathUtils.smoothstep(t, SHOT_TIME.OPEN - 0.65, SHOT_TIME.REACH - 0.88);
    const sag = arms * (1 - release);
    const gust = Math.sin(t * 3.6) * 0.16 + 1;
    const sweep = THREE.MathUtils.smoothstep(t, SHOT_TIME.REVERSE - 0.37, SHOT_TIME.REVERSE + 0.96)
      * (1 - THREE.MathUtils.smoothstep(t, SHOT_TIME.IRIS - 0.23, SHOT_TIME.EYES));
    const kick = Math.exp(-(((t - SHOT_TIME.RISE - 0.691) / 0.618) ** 2));
    // The returning blast reaches his right shoulder first. For a beat
    // it takes the whole train to screen left. The air reflected by the
    // opposite buildings only fills the far pleats on the last extension.
    const dt = t - SHOT_TIME.RELEASE;
    const wake = t - SHOT_TIME.REVERSE - 0.092;
    const curlOver = THREE.MathUtils.smoothstep(wake, 1.36, 1.91);
    const jet = THREE.MathUtils.smoothstep(dt, -0.24, 0.59) * (1 - 0.89 * THREE.MathUtils.smoothstep(dt, 1.73, 2.790));
    const retreat = THREE.MathUtils.smoothstep(dt, 1.869, 2.581);
    const rollBack = Math.exp(-(((t - SHOT_TIME.REVERSE - 2.19) / 0.664) ** 2));
    const crosswind = 2.87 * kick - 8.49 * sweep + rollBack * 2.93 + 5.244 * jet;
    const gustFront = t - SHOT_TIME.CONTACT;
    // The rebound now passes under the windward half of the cloth.
    // Hold the leeward side in the wake until both wrists accelerate.
    const crest = Math.exp(-(((dt - 1.786) / 0.398) ** 2));
    const shade = THREE.MathUtils.smoothstep(dt, 0.856, 1.768);
    const floor = actor.matrix.elements;
    for (let j = 1; j <= H; j++) {
      const v = j / H;
      const sail = THREE.MathUtils.smoothstep(v, 0.031, 0.411);
      const rollOff = 4.24 * Math.exp(-(((dt - 2.052 - v * 0.47) / 0.23) ** 2));
      const returnWave = Math.exp(-(((dt - 1.471 - v * 0.403) / 0.268) ** 2));
      const shock = 3.32 * Math.exp(-(((gustFront - v * 0.41) / 0.197) ** 2));
      for (let i = 0; i <= W; i++) {
        const k = j * ROW + i * 3, u = i * 2 / W - 1;
        const x = p[k], y = p[k + 1], z = p[k + 2];
        const vx = (x - old[k]) / DT, vy = (y - old[k + 1]) / DT, vz = (z - old[k + 2]) / DT;
        const a = i ? k - 3 : k, b = i === W ? k : k + 3;
        const dx = p[b] - p[a], dy = p[b + 1] - p[a + 1], dz = p[b + 2] - p[a + 2];
        const ex = x - p[k - ROW], ey = y - p[k - ROW + 1], ez = z - p[k - ROW + 2];
        const nx = dy * ez - dz * ey, ny = dz * ex - dx * ez, nz = dx * ey - dy * ex;
        // A crosswind from the right gives way to a divergent updraft.
        // Pressure goes as relative normal speed squared, drag along the weave is weaker.
        const wave = Math.sin(8.7 * v + 5.3 * u - 5.1 * t) + 0.57 * Math.sin(13 * u + 6 * v - 7 * t);
        // The middle hangs behind the legs. A slower travelling gust lifts
        // the edges independently as the pressure builds for the release.
        const curl = Math.sin(6.7 * u - 3.9 * t + 5.2 * v) + 0.68 * Math.sin(9 * v - 4.7 * t - 3.6 * u);
        const edge = u * u;
        // Alternating bands of pressure travel from the clasps to the hem.
        // Air rolls under the free edge while the inner pleats fall away.
        const roll = (arms * (0.32 + 0.68 * release) + 0.284 * kick + 0.259 * sweep) * (0.32 + 0.68 * v)
          * Math.sin(14.1 * u + 5.2 * v - 4.7 * t + Math.sin(5.3 * u + t * 1.9) * 0.74);
        const eddy = Math.sin(t * 4.493 - v * 11.84 - 6.46 * u + 0.81 * curl);
        const ripple = 0.97 * (sweep + kick + 1.36 * release + 0.72 * arms)
          * Math.sin(22.13 * v - t * 9.376 + 4.07 * u + 1.32 * eddy)
          * Math.sin(5.43 * u - 2.19 * v - 2.81 * t);
        const trail = 0.5 + 0.5 * u;
        const upwash = jet * (-0.18 - 2.86 * u + 1.72 * curl) + retreat * (1.76 * eddy - 1.53 * u);
        const liftEdge = edge * (3.17 * eddy - 1.9 * u * Math.cos(t * 4.8 + v * 2.67));
        // A gust travelling down the fabric reaches the outer gather
        // later than the windward one. As the wave clears the shoulders,
        // recirculation behind the hem turns it back on itself.
        let sideWind = 0, upWind = 0, lee = 0;
        if (sweep > 0) {
          const rear = THREE.MathUtils.smoothstep(u, 0.26, 0.93);
          const near = THREE.MathUtils.smoothstep(-u, -0.02, 0.88);
          const travel = wake - 0.31 * u - 0.62 * v;
          const toss = Math.exp(-(((travel - 1.53) / 0.46) ** 2));
          const lap = Math.sin(travel * 7.3 + 0.46 + 2.19 * u);
          const turn = Math.exp(-(((wake - (1.21 - 0.21 * u) - 0.35 * v) / 0.41) ** 2));
          const curlEdge = curlOver * rear;
          const billow = Math.exp(-(((wake - 2.17 + u * 0.178 - v * 0.111) / 0.361) ** 2));
          const shoulder = Math.exp(-(((u - 0.36) / 0.64) ** 2));
          const brake = Math.max(0, -z - 0.79);
          sideWind = -sweep * (3.37 * near * turn + 2.589 * curlEdge + 0.626 * rear
            - billow * (2.18 - 3.13 * shoulder) - brake * 13.8);
          upWind = sweep * sail * (3.256 * lap + 1.241 * toss - 1.241 * near * turn + 0.225 * curlEdge
            + billow * (3.21 * shoulder - 1.17 * rear + 2.27 * near) - brake * 8.82);
          lee = sweep * sail * (1.608 * lap - 0.514 * rear - 2.074 * toss + 21 * brake + 4.65 * billow * shoulder);
        }
        const rx = sideWind - 4.1 * wind * (1 - open) * gust - crosswind
          + u * (1.5 + open * 6.8 - 1.98 * sag + 3.92 * edge * release + shock * 0.43 - 3.36 * jet)
          + trail * rollOff + wind * wave - 0.83 * eddy * open + 0.92 * ripple - vx - crest * 0.67;
        const ry = upWind + 0.65 * wind + open * (0.33 + 0.63 * v) + wave * (wind + open * 1.53)
          - sag * (2.54 - 0.88 * edge) + release * (6.43 * edge + 1.36 + liftEdge) + curl * arms * (2.91 + edge * 2.17)
          + kick * (0.73 - u + 2.17 * curl + eddy * 1.62) * v
          + sweep * (2.63 + 2.52 * u + curl * 2.84 + wave + eddy * 1.76) + shock * edge + 3.13 * ripple + upwash * (0.46 + 0.54 * v) - vy;
        const rz = lee - 0.48 - wind * 1.45 - open * 2.43 + wave * wind * 0.87
          + kick * (wave * 1.31 + v * curl * 2.29)
          + release * (5.16 * edge - liftEdge * 1.38 + 1.01 - 1.69 * trail) + arms * curl * 2.08 - shock - 3.83 * ripple - vz;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-15);
        const speed = (nx * rx + ny * ry + nz * rz) * inv;
        const pressure = 0.41 * speed * Math.min(Math.abs(speed), 11) * inv;
        old[k] = x; old[k + 1] = y; old[k + 2] = z;
        p[k] += DT * (0.995 * vx + DT * (1.86 * rx + pressure * nx));
        // A pocket of still air below the arms damps the rising centre panel.
        const pocket = surge * ((0.094 - v * (1.32 - edge * 0.96 + 0.534 * u) + 0.155 * eddy - y) * 33 - vy * 4.1)
          - sweep * (Math.max(0, y - 0.215 + v * 0.41) * 24 + vy * 1.55)
          - sweep * (16 * Math.max(0, y - 0.19 + v * (0.25 - u * 0.15)) + 1.71 * vy)
          + crest * 8.641 * (1 - 0.74 * u) * v - shade * 9.75 * trail * (0.326 + 0.674 * v)
          + returnWave * (21.32 + 13.858 * curl) * (1 - trail) * (1.043 - 0.61 * v)
          - rollBack * (6.28 - 4.93 * v - 4.32 * u + 2.03 * wave);
        p[k + 1] += DT * (0.995 * vy + DT * (1.86 * ry + pressure * ny - 9.81 + roll * (49 + crest * 17.42) + pocket - jet * (27 * Math.max(0, y - 0.018) + 2.194 * vy)));
        // The last pressure wave curls the outside corners back towards camera.
        p[k + 2] += DT * (0.995 * vz + DT * (1.86 * rz + pressure * nz + surge * edge * 5 - roll * (25 + crest * 14.23) + upwash * (eddy - 0.97)));
      }
    }
    for (let pass = 0; pass < 5; pass++) {
      if (pass === 2 || pass === 4) separate(p, jet > 0.18);
      for (let n = 0; n < links.length; n += 5) {
        const k = pass % 2 ? links.length - n - 5 : n;
        const a = links[k], b = links[k + 1];
        const x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2];
        const r = 1 - links[k + 2] / Math.sqrt(x * x + y * y + z * z + 1e-15);
        const s = links[k + 3] * r, d = links[k + 4] * r;
        p[a] += x * s; p[a + 1] += y * s; p[a + 2] += z * s;
        p[b] -= x * d; p[b + 1] -= y * d; p[b + 2] -= z * d;
      }
      for (let k = ROW; k < p.length; k += 3) {
        // A pleat can turn back on itself below the shoulder but the
        // narrow seam is stitched in order along the gathered edge.
        if (k < 3 * ROW && k % ROW) {
          const slack = 0.003 - (p[k] - p[k - 3]);
          if (slack > 0) {
            const correction = 0.39 * slack;
            p[k] += correction;
            p[k - 3] -= correction;
          }
        }
        // Limit twist where the cloth leaves the facing. Adjacent
        // crosswise threads should not fold back across a single
        // lengthwise stitch at the top.
        if (k >= 3 * ROW && k < 4 * ROW && k % ROW && pass === 4) {
          const a = k - ROW;
          const dx = p[a] - p[a - 3], dy = p[a + 1] - p[a - 2], dz = p[a + 2] - p[a - 1];
          const along = dx * (p[k] - p[k - 3]) + dy * (p[k + 1] - p[k - 2]) + dz * (p[k + 2] - p[k - 1]);
          const squared = dx * dx + dy * dy + dz * dz;
          const limit = -0.17 * squared;
          if (along < limit) {
            const amount = 0.411 * (limit - along) / Math.max(squared, 1e-8);
            p[k] += dx * amount; p[k + 1] += dy * amount; p[k + 2] += dz * amount;
            p[k - 3] -= dx * amount; p[k - 2] -= dy * amount; p[k - 1] -= dz * amount;
          }
        }
        // The first two courses fall away from the heavy shoulder facing.
        // Leave the rest free to catch the crosswind.
        if (k < 3 * ROW) {
          const v = k < 2 * ROW ? 1 : 2;
          const i = k - v * ROW;
          const keep = v === 1 ? 0.083 : 0.017;
          p[k] += keep * (p[i] * (1 + 0.451 * v / H) - p[k]);
          p[k + 1] = Math.min(p[k + 1], p[i + 1] + v * 0.019);
          p[k + 2] = Math.min(p[k + 2], p[i + 2] - v * 0.023);
        }
        // A long-range tether only engages when a strip has pulled completely
        // straight. This limits extension without stiffening the loose folds.
        const anchor = k % ROW;
        const ax = p[k] - p[anchor], ay = p[k + 1] - p[anchor + 1], az = p[k + 2] - p[anchor + 2];
        const reach = (k - anchor) * (LENGTH * 1.012 / (ROW * H));
        const d2 = ax * ax + ay * ay + az * az;
        if (d2 > reach * reach) {
          const correction = reach / Math.sqrt(d2) - 1;
          p[k] += ax * correction; p[k + 1] += ay * correction; p[k + 2] += az * correction;
        }
        if (pass === 4 && t <= SHOT_TIME.RELEASE) limitWarp(ROW, p, k, 1.04 * LENGTH / H);
        const x = Math.abs(p[k]), y = p[k + 1];
        // Rear surface of the fitted jacket, deltoids and bent legs.
        if (x < 0.4) {
          const dx = x - 0.222, dy = y - 0.267;
          const shoulder = 0.012 - dx * dx - dy * dy;
          const back = 0.021 - x * x * 0.36;
          const leg = x - 0.095 + y * 0.103;
          const rear = y > -0.21 ? Math.max(back, shoulder) : 0.016 - leg * leg;
          if (rear > 0) p[k + 2] = Math.min(p[k + 2], -Math.sqrt(rear) - Math.max(0, -y - 0.55) * 0.28);
        }
        if (pass >= 2) p[k + 2] = contact.limit(p[k], y, p[k + 2]);
        const above = floor[1] * p[k] + floor[5] * y + floor[9] * p[k + 2] + floor[13] + 1.84;
        if (above < 0) p[k + 1] -= above / floor[5];
      }
    }
    if (t > SHOT_TIME.RELEASE) settleWeave(W, H, p, contact);
  }

  function integrate(t: number, pose: Performance, reset: boolean) {
    posture(t, pose, actor);
    actor.updateMatrix();
    if (reset) {
      cut(W, H, actor.position.y, p);
      old.set(p);
      frame.copy(actor.matrix);
      return;
    }
    for (const arm of arms) arm.reach(t, pose);
    contact.pose(arms);
    delta.copy(actor.matrix).invert().multiply(frame);
    changeFrame(p);
    changeFrame(old);
    frame.copy(actor.matrix);
    step(t, pose.wind, pose.lift, pose.strain);
  }
  return { current: p, previous: old, integrate };
}
