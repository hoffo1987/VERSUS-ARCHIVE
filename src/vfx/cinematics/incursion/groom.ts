import * as THREE from 'three/webgpu';
import { mulberry32 } from '../../../game/pool';
import { SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

const { smoothstep: smooth, clamp } = THREE.MathUtils;
const { REVERSE, IRIS, EYES, OPEN, CONTACT, RELEASE } = SHOT_TIME;
export const GUIDE_POINTS = 23;
const COUNT = GUIDE_POINTS;
const DT = 1 / 90;

/** Bake four combed patches of fibres once. Filtering the density, tint
 * and longitudinal shift together lets even a subpixel wisp catch light. */
function fibreAtlas() {
  const size = 256, height = 512, width = size * 4;
  const data = new Uint8Array(width * height * 4);
  const rand = mulberry32(99711);
  const tau = 2 * Math.PI;
  for (let h = 0; h < 4; h++) {
    for (let fibre = 0; fibre < 193; fibre++) {
      const centre = 0.048 + 0.904 * (rand() * 0.59 + rand() * 0.24 + rand() * 0.17);
      const tone = 0.186 + 0.74 * rand() ** 1.65;
      const frequency = 6 + rand() * 9, phase = rand() * tau;
      const strength = 0.9 + rand() * 3.7, tilt = rand() - 0.5;
      const offset = (rand() - 0.5) * 0.42;
      const last = 0.49 + 0.46 * rand();
      const depth = 0.53 + 0.47 * rand();
      for (let i = 0; i < height; i++) {
        const s = i / height;
        const bend = Math.sin(s * frequency + phase);
        const x = (centre + s * offset * (1 - 0.83 * s)) * size
          + (strength + 5.3 * s) * bend + 1.24 * Math.sin(s * 37 + phase);
        const colour = tone * (1 + 0.21 * Math.sin(s * 19 + phase));
        const reflection = clamp(0.5 + tilt * 0.7 + 0.21 * bend, 0, 1);
        const weight = depth * (1 - 0.98 * smooth(s, last, 1));
        const diameter = 1.07 + 1.33 * (fibre % 5 === 0 ? 1 : 0);
        for (let p = Math.ceil(x - diameter); p <= x + diameter; p++) {
          if (p < 1 || p >= size - 1) continue;
          const opacity = weight * Math.max(0, 1 - Math.abs(p - x) / diameter);
          const k = (h * size + p + width * i) * 4;
          const alpha = opacity + (1 - opacity) * data[k + 3] / 255;
          if (!opacity) continue;
          const a = opacity / alpha;
          data[k] += a * (255 * Math.min(1, colour) - data[k]);
          data[k + 1] += a * (255 * reflection - data[k + 1]);
          data[k + 2] += a * (255 * depth - data[k + 2]);
          data[k + 3] = 255 * alpha;
        }
      }
    }
  }
  const map = new THREE.DataTexture(data, width, height);
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.magFilter = THREE.LinearFilter;
  map.anisotropy = 4;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

export const fibres = fibreAtlas();

export interface Guide {
  path: THREE.CatmullRomCurve3;
  phase: number;
  give: number;
  radius: number;
}

// The front key also sees the groom. Project the live guides onto a
// 32 cm light-space patch centred at the head joint. The skull is convex,
// so only locks in the half-space facing the key can cast onto the face.
// Accumulate fractional cover instead of sampling a binary depth edge.
export function createForeheadLight(fx: FxScope) {
  const size = 96;
  const bytes = new Uint8Array(size * size);
  const map = fx.track(new THREE.DataTexture(bytes, size, size, THREE.RedFormat));
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  const axis = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3();
  function write(guides: Guide[], now: Float32Array, inverse: THREE.Matrix4) {
    bytes.fill(0);
    axis.set(0.74, 0.49, 0.46).transformDirection(inverse);
    across.set(axis.z, 0, -axis.x).normalize();
    up.crossVectors(axis, across);
    const scale = size / 320;
    for (let r = 0; r < guides.length; r++) {
      let x = 0, y = 0;
      for (let i = 0; i < COUNT; i++) {
        const k = (r * COUNT + i) * 4;
        const a = now[k], b = now[k + 1], c = now[k + 2];
        const d = a * axis.x + b * axis.y + c * axis.z;
        const oldX = x, oldY = y;
        x = (a * across.x + c * across.z) * scale + size / 2 - 0.5;
        y = (a * up.x + b * up.y + c * up.z) * scale + size / 2 - 0.5;
        if (!i || d <= 21 || x < -5 || x > size + 5 || y < -5 || y > size + 5) continue;
        const reach = guides[r].radius * (1 - 0.84 * smooth(i, 12, COUNT - 1));
        const blur = 1.07 + (reach * 0.81 + Math.max(0, d - 103) * 0.063) * scale;
        const inv = 1 / (blur * blur);
        const dx = oldX - x, dy = oldY - y;
        const len = Math.sqrt(dx * dx + dy * dy);
        const steps = Math.max(1, Math.ceil(len / (blur * 0.73)));
        const amount = Math.min(0.48, (reach * scale * 1.3 + 0.054) * len / steps * inv) * smooth(d, 21, 97);
        for (let j = 0; j < steps; j++) {
          const u = x + dx * (j + 0.5) / steps, v = y + dy * (j + 0.5) / steps;
          const x1 = Math.min(size - 1, Math.floor(u + blur)), y1 = Math.min(size - 1, Math.floor(v + blur));
          for (let iy = Math.max(0, Math.ceil(v - blur)); iy <= y1; iy++) {
            const row = iy * size;
            const fall = 1 - (iy - v) * (iy - v) * inv;
            for (let ix = Math.max(0, Math.ceil(u - blur)); ix <= x1; ix++) {
              const w = fall - (ix - u) * (ix - u) * inv;
              if (w <= 0) continue;
              const p = row + ix;
              bytes[p] += (255 - bytes[p]) * w * w * amount;
            }
          }
        }
      }
    }
    // Transform points from local metres to normalised texture coordinates.
    across.multiplyScalar(1 / 0.32);
    up.multiplyScalar(1 / 0.32);
    map.needsUpdate = true;
  }
  return { map, across, up, write };
}

export type ForeheadLight = ReturnType<typeof createForeheadLight>;

/**
 * Deep opacity in the frame of the key light. Each sample represents the
 * projected area of its lock. Accumulate that area in depth slices and
 * integrate towards the scalp, so moving curls cast soft shadows onto
 * neighbouring strands. The fourth channel of the existing motion map
 * carries the transmittance. There is no extra geometry or render pass.
 */
function selfShadow(guides: Guide[], rest: Float32Array, now: Float32Array, forehead: ForeheadLight) {
  const W = 52, H = 42, D = 24, slice = W * H;
  const grid = new Float32Array(slice * D);
  const moment = new Float32Array(rest.length);
  const axis = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  for (let k = 0; k < now.length; k += 4) {
    const r = Math.floor(k / (COUNT * 4));
    const tip = (k / 4) % COUNT / (COUNT - 1);
    moment[k + 3] = guides[r].radius * rest[k + 3] * (1 - 0.88 * smooth(tip, 0.48, 1)) / (15 * 15);
  }
  // The interpolation weights are used for both depositing and reading.
  return (head: THREE.Object3D, reverse: number, heat: number, data: Uint16Array) => {
    head.updateWorldMatrix(true, false);
    inverse.copy(head.matrixWorld).invert();
    if (reverse < 0.1) forehead.write(guides, now, inverse);
    axis.set(-0.74 + reverse * 1.43, 0.34 + 0.61 * heat, -0.61 + reverse * 1.26).transformDirection(inverse);
    across.set(axis.z, 0, -axis.x).normalize();
    up.crossVectors(axis, across);
    grid.fill(0);
    for (let k = 0; k < now.length; k += 4) {
      const a = now[k], b = now[k + 1], c = now[k + 2];
      const x = clamp((across.x * a + across.z * c) / 15 + W / 2, 0, W - 1.01);
      const y = clamp((up.x * a + up.y * b + up.z * c) / 15 + H / 2, 0, H - 1.01);
      const z = clamp(D / 2 - (axis.x * a + axis.y * b + axis.z * c) / 29, 0, D - 1.01);
      const i = Math.floor(x), j = Math.floor(y), p = Math.floor(z);
      const h = x - i, v = y - j, f = z - p;
      const offset = i + W * j + slice * p;
      moment[k] = x; moment[k + 1] = y; moment[k + 2] = z;
      for (let plane = 0; plane <= 1; plane++) {
        const n = offset + plane * slice;
        const opacity = moment[k + 3] * (plane ? f : 1 - f);
        grid[n] += opacity * (1 - v) * (1 - h);
        grid[n + 1] += opacity * (1 - v) * h;
        grid[n + W] += opacity * v * (1 - h);
        grid[n + W + 1] += opacity * v * h;
      }
    }
    for (let i = slice; i < grid.length; i++) grid[i] += grid[i - slice];
    for (let k = 0; k < now.length; k += 4) {
      const x = moment[k], y = moment[k + 1], z = Math.max(0, moment[k + 2] - 0.87);
      const i = Math.floor(x), j = Math.floor(y), p = Math.floor(z);
      const h = x - i, v = y - j, f = z - p;
      const offset = i + W * j + slice * p;
      let opticalDepth = 0;
      for (let plane = 0; plane <= 1; plane++) {
        const n = offset + plane * slice;
        opticalDepth += ((grid[n] * (1 - h) + grid[n + 1] * h) * (1 - v)
          + (grid[n + W] * (1 - h) + grid[n + W + 1] * h) * v) * (plane ? f : 1 - f);
      }
      data[k + 3] = THREE.DataUtils.toHalfFloat(Math.exp(-0.48 * opticalDepth));
    }
  };
}

// Each column in a row is one point on a guide. The GPU interpolates the
// displacement of its neighbours along the lock. A second map stores the
// last rendered pose, independent of how many physics steps were needed.
export function makeGroomSolver(fx: FxScope, guides: Guide[], forehead: ForeheadLight) {
  const size = COUNT * guides.length * 4;
  const rest = new Float32Array(size), now = new Float32Array(size), prev = new Float32Array(size);
  const point = new THREE.Vector3();
  const packed = () => {
    const data = new Uint16Array(size);
    const map = fx.track(new THREE.DataTexture(data, COUNT, guides.length, THREE.RGBAFormat, THREE.HalfFloatType));
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return { data, map };
  };
  const frame = packed(), last = packed();
  for (let r = 0; r < guides.length; r++) {
    for (let i = 0; i < COUNT; i++) {
      const k = (r * COUNT + i) * 4;
      guides[r].path.getPoint(i / (COUNT - 1), point);
      point.toArray(rest, k);
      if (i) {
        rest[k + 3] = Math.hypot(rest[k] - rest[k - 4], rest[k + 1] - rest[k - 3], rest[k + 2] - rest[k - 2]);
      }
    }
  }
  now.set(rest);
  prev.set(rest);
  const shade = selfShadow(guides, rest, now, forehead);
  let clock = 0, yaw = 0, swivel = 0;
  function step(t: number, wind: number, lift: number, strain: number) {
    // At the cut from the pavement the camera faces back down the
    // avenue. The same crosswind is also applied to the cloak.
    const reverse = smooth(t, REVERSE - 0.81, REVERSE + 0.52) * (1 - smooth(t, IRIS, EYES - 0.12));
    const gust = 0.38 + 0.74 * wind + 0.19 * lift + 0.36 * reverse + 0.11 * smooth(t, OPEN, CONTACT) + 0.32 * strain;
    const across = (2 * reverse - 1) * (0.83 + 0.154 * Math.sin(t * 3.14) - 0.14 * Math.cos(t * 5.41));
    const surge = 0.36 * Math.exp(-(((t - CONTACT - 0.15) / 0.289) ** 2))
      + 0.65 * Math.exp(-(((t - RELEASE - 0.371) / 0.59) ** 2));
    for (let r = 0; r < guides.length; r++) {
      const { phase, give } = guides[r];
      const start = r * 4 * COUNT;
      const pressure = give * (gust + surge);
      const gustPhase = 5.05 * t - phase;
      const wide = 0.82 + 0.15 * Math.cos(gustPhase * 0.62);
      for (let i = 2; i < COUNT; i++) {
        const k = start + i * 4;
        const u = i / (COUNT - 1);
        const fixed = 1 - smooth(u, 0.23, 0.835);
        const tail = pressure * (1 - fixed) * (0.36 + 0.64 * u);
        const x = now[k], y = now[k + 1], z = now[k + 2];
        const wave = Math.sin(gustPhase - u * 11.6) + 0.46 * Math.cos(9.3 * t + phase - u * 18);
        const lee = smooth(rest[k] * across, -112, 90);
        const swing = 0.029 * fixed + 0.011;
        const strength = tail * swing;
        const vx = (x - prev[k]) * 0.873;
        const vy = (y - prev[k + 1]) * 0.873;
        const vz = (z - prev[k + 2]) * 0.873;
        // The leeward side flows outwards. The windward side streams
        // behind the ears, clear of the cheekbones even on a head turn.
        now[k] = x + vx + (rest[k] - x) * swing
          + strength * (across * (73 + 128 * lee) * wide + 27 * wave - swivel * z);
        now[k + 1] = y + vy + (rest[k + 1] - y) * swing
          + strength * (31 + 34 * lee + 28 * surge + 36 * wave + 2 * strain);
        now[k + 2] = z + vz + (rest[k + 2] - z) * swing
          + strength * (-16 - 83 * (1 - lee) - 16 * wave + swivel * x);
        prev[k] = x;
        prev[k + 1] = y;
        prev[k + 2] = z;
      }
      // Distance constraints, one pinned end. Reproject any point which
      // entered the head onto the ellipsoid before continuing down the curl.
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 2; i < COUNT; i++) {
          const k = start + i * 4;
          const dx = now[k] - now[k - 4], dy = now[k + 1] - now[k - 3], dz = now[k + 2] - now[k - 2];
          const error = 1 - rest[k + 3] / Math.max(0.1, Math.sqrt(dx * dx + dy * dy + dz * dz));
          const back = pass === 2 || i === 2 ? 0 : 0.41;
          now[k - 4] += dx * error * back;
          now[k - 3] += dy * error * back;
          now[k - 2] += dz * error * back;
          now[k] -= dx * error * (1 - back);
          now[k + 1] -= dy * error * (1 - back);
          now[k + 2] -= dz * error * (1 - back);
          const a = now[k] / 100, b = now[k + 1] / 137, c = now[k + 2] / 128;
          const distance = a * a + b * b + c * c;
          if (distance < 1 && distance > 0.1 && i > 4) {
            const ratio = 1 / Math.sqrt(distance);
            now[k] *= ratio;
            now[k + 1] *= ratio;
            now[k + 2] *= ratio;
          }
        }
      }
    }
  }
  function update(time: number, head: THREE.Object3D, wind: number, lift: number, strain: number, reverse: number, heat: number) {
    const turn = head.rotation.y;
    const first = !clock;
    if (first) { clock = time; yaw = turn; }
    const dt = clamp(time - clock, DT, 0.2);
    swivel = clamp((turn - yaw) * 0.092 / dt, -0.78, 0.78);
    yaw = turn;
    last.data.set(frame.data);
    clock = Math.max(clock, time - 0.21);
    while (clock + DT <= time) {
      clock += DT;
      step(clock, wind, lift, strain);
    }
    // Smooth only the displacement. A hard contact against the ellipsoid
    // must not introduce a corner in the authored curves behind the ear.
    for (let i = 0; i < size; i += 4) {
      const j = (i / 4) % COUNT;
      for (let c = 0; c < 3; c++) {
        const k = i + c;
        const d = now[k] - rest[k];
        const filtered = j > 1 && j < COUNT - 2 ? d * 0.375
          + (now[k - 4] - rest[k - 4] + now[k + 4] - rest[k + 4]) * 0.25
          + (now[k - 8] - rest[k - 8] + now[k + 8] - rest[k + 8]) * 0.0625 : d;
        frame.data[k] = THREE.DataUtils.toHalfFloat(filtered * 0.001);
      }
    }
    shade(head, reverse, heat, frame.data);
    if (first) last.data.set(frame.data);
    frame.map.needsUpdate = last.map.needsUpdate = true;
  }
  return { map: frame.map, previous: last.map, update };
}
