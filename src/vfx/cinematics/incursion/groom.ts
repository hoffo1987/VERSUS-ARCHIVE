import * as THREE from 'three/webgpu';
import { mulberry32 } from '../../../game/pool';
import { GUIDE_POINTS, type Strand } from './locks';
import type { Motion } from './motion';
import { counterKey, SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

const { smoothstep: smooth, clamp } = THREE.MathUtils;
const { FIST, WEIGHT, RELEASE } = SHOT_TIME;
const COUNT = GUIDE_POINTS;
// Two interior Hermite samples per physical link.
const STEPS = 3;
export const GUIDE_WIDTH = (COUNT - 1) * STEPS + 1;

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

export interface Guide extends Strand {
  path: THREE.CatmullRomCurve3;
}

// Integrate a moving segment over the texels of a soft shadow. The
// deposited energy is proportional to projected length and hair width.
function shadowLayer(fx: FxScope, width: number, height: number) {
  const bytes = new Uint8Array(width * height);
  const map = fx.track(new THREE.DataTexture(bytes, width, height, THREE.RedFormat));
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;

  function stroke(x: number, y: number, dx: number, dy: number, blur: number, power: number) {
    const inv = 1 / (blur * blur);
    const len = Math.sqrt(dx * dx + dy * dy);
    const steps = Math.max(1, Math.ceil(len / (blur * 0.73)));
    const amount = Math.min(0.48, power * len / steps * inv);
    for (let j = 0; j < steps; j++) {
      const u = x + dx * (j + 0.5) / steps, v = y + dy * (j + 0.5) / steps;
      const x1 = Math.min(width - 1, Math.floor(u + blur)), y1 = Math.min(height - 1, Math.floor(v + blur));
      for (let iy = Math.max(0, Math.ceil(v - blur)); iy <= y1; iy++) {
        const row = iy * width;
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
  return { map, bytes, stroke };
}

// The front key sees the whole groom. A second, finer patch follows
// the strands which have separated above the forehead. Use the actual
// animated skin position for the receiving surface in both projections.
export function createForeheadLight(fx: FxScope) {
  const size = 96;
  const key = shadowLayer(fx, size, size);
  const fine = shadowLayer(fx, 192, 128);
  const slope = new THREE.Vector2();
  const axis = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3();
  function write(guides: Guide[], now: Float32Array, inverse: THREE.Matrix4) {
    key.bytes.fill(0);
    fine.bytes.fill(0);
    // The skylight above the avenue is broad. Blend its direction with
    // the local normal so the grazing shadow softens through a head turn.
    axis.set(-0.49, 0.62, 0.612).transformDirection(inverse);
    slope.set(axis.x, axis.y).multiplyScalar(1 / Math.max(1.1, 1.24 + axis.z));
    axis.set(0.74, 0.49, 0.46).transformDirection(inverse);
    across.set(axis.z, 0, -axis.x).normalize();
    up.crossVectors(axis, across);
    const scale = size / 320;
    for (let r = 0; r < guides.length; r++) {
      let x = 0, y = 0;
      const radius = guides[r].radius;
      for (let i = 0; i < COUNT; i++) {
        const k = (r * COUNT + i) * 4;
        const a = now[k], b = now[k + 1], c = now[k + 2];
        const d = a * axis.x + b * axis.y + c * axis.z;
        const oldX = x, oldY = y;
        x = (a * across.x + c * across.z) * scale + size / 2 - 0.5;
        y = (a * up.x + b * up.y + c * up.z) * scale + size / 2 - 0.5;
        if (!i) continue;
        const reach = radius * (1 - 0.84 * smooth(i, 12, COUNT - 1));
        if (d > 21 && x >= -5 && x <= size + 5 && y >= -5 && y <= size + 5) {
          const blur = 1.07 + (reach * 0.81 + Math.max(0, d - 103) * 0.063) * scale;
          key.stroke(x, y, oldX - x, oldY - y, blur, (reach * scale * 1.3 + 0.054) * smooth(d, 21, 97));
        }
        if (radius >= 2 || c < 73 || b < -56 || b > 119 || Math.abs(a) > 102) continue;
        const u = a + (112 - c) * slope.x + 95.5, v = b + (112 - c) * slope.y + 39.5;
        const dz = c - now[k - 2];
        const gap = Math.max(0, c - 117 + 0.0058 * a * a + 0.003 * (b - 21) ** 2);
        fine.stroke(u, v, now[k - 4] - a + dz * slope.x, now[k - 3] - b + dz * slope.y,
          1.73 + 0.146 * gap, reach * 0.794 * smooth(c, 73, 101));
      }
    }
    across.multiplyScalar(1 / 0.32);
    up.multiplyScalar(1 / 0.32);
    key.map.needsUpdate = true;
    fine.map.needsUpdate = true;
  }
  return { map: key.map, across, up, veil: fine.map, slope, write };
}

export type ForeheadLight = ReturnType<typeof createForeheadLight>;

// The depth slices are in the frame of the key. Each guide deposits its
// projected area. Integrating towards the skull gives the optical depth
// *at a strand*, even when the wind splits it far from its parent guide.
const W = 52, H = 42, D = 24;
const CELL = 15, SLICE = 29; // millimetres
function selfShadow(field: Uint8Array, project: THREE.Matrix4, guides: Guide[],
  rest: Float32Array, now: Float32Array, forehead: ForeheadLight) {
  const slice = W * H;
  const grid = new Float32Array(slice * D);
  const weight = new Float32Array(rest.length / 4);
  const axis = new THREE.Vector3(), across = new THREE.Vector3(), up = new THREE.Vector3();
  const inverse = new THREE.Matrix4();
  for (let k = 0; k < now.length; k += 4) {
    const r = Math.floor(k / (COUNT * 4));
    const tip = (k / 4) % COUNT / (COUNT - 1);
    weight[k / 4] = guides[r].radius * rest[k + 3] * (1 - 0.88 * smooth(tip, 0.48, 1)) / (CELL * CELL);
  }
  return (head: THREE.Object3D, reverse: number, heat: number, time: number) => {
    head.updateWorldMatrix(true, false);
    inverse.copy(head.matrixWorld).invert();
    if (reverse < 0.1) forehead.write(guides, now, inverse);
    if (time < FIST) axis.set(-0.108, 0.154, -0.982).transformDirection(inverse);
    else if (time >= WEIGHT && time < RELEASE) axis.set(0.103, 0.171, -0.979).transformDirection(inverse);
    else if (reverse > 0) counterKey(time, axis).transformDirection(inverse);
    else axis.set(-0.74, 0.34 + 0.61 * heat, -0.61).transformDirection(inverse);
    across.set(axis.z, 0, -axis.x).normalize();
    up.crossVectors(axis, across);
    const sx = 1000 / (CELL * W), sy = 1000 / (CELL * H), sz = -1000 / (SLICE * D);
    project.set(
      across.x * sx, 0, across.z * sx, 0.5 + 0.5 / W,
      up.x * sy, up.y * sy, up.z * sy, 0.5 + 0.5 / H,
      axis.x * sz, axis.y * sz, axis.z * sz, 0.5 - 0.32 / D,
      0, 0, 0, 1,
    );
    grid.fill(0);
    for (let k = 0; k < now.length; k += 4) {
      const a = now[k], b = now[k + 1], c = now[k + 2];
      const x = clamp((across.x * a + across.z * c) / CELL + W / 2, 0, W - 1.01);
      const y = clamp((up.x * a + up.y * b + up.z * c) / CELL + H / 2, 0, H - 1.01);
      const z = clamp(D / 2 - (axis.x * a + axis.y * b + axis.z * c) / SLICE, 0, D - 1.01);
      const i = Math.floor(x), j = Math.floor(y), p = Math.floor(z);
      const h = x - i, v = y - j, f = z - p;
      const offset = i + W * j + slice * p;
      for (let plane = 0; plane <= 1; plane++) {
        const n = offset + plane * slice;
        const opacity = weight[k / 4] * (plane ? f : 1 - f);
        grid[n] += opacity * (1 - v) * (1 - h);
        grid[n + 1] += opacity * (1 - v) * h;
        grid[n + W] += opacity * v * (1 - h);
        grid[n + W + 1] += opacity * v * h;
      }
    }
    // Quantise only after integration. The R8 volume covers twelve
    // optical depths and is sampled with trilinear filtering on the GPU.
    for (let i = slice; i < grid.length; i++) grid[i] += grid[i - slice];
    for (let i = 0; i < grid.length; i++) field[i] = Math.min(255, 0.5 + (255 / 12) * grid[i]);
  };
}

// Each column in a row is one point on a guide. The GPU interpolates the
// displacement of its neighbours along the lock. A second map stores the
// last rendered pose, independent of how many physics steps were needed.
export function makeGroomSolver(fx: FxScope, guides: Guide[], forehead: ForeheadLight, motion: Motion) {
  const size = COUNT * guides.length * 4;
  const rest = new Float32Array(size);
  const point = new THREE.Vector3();
  const source = new Float32Array(GUIDE_WIDTH * guides.length * 4);
  for (let r = 0; r < guides.length; r++) {
    for (let i = 0; i < GUIDE_WIDTH; i++) {
      guides[r].path.getPointAt(i / (GUIDE_WIDTH - 1), point);
      point.multiplyScalar(0.001).toArray(source, (r * GUIDE_WIDTH + i) * 4);
    }
  }
  const filtered = new Float32Array(size);
  const packed = () => {
    const data = new Uint16Array(GUIDE_WIDTH * guides.length * 4);
    const map = fx.track(new THREE.DataTexture(data, GUIDE_WIDTH, guides.length, THREE.RGBAFormat, THREE.HalfFloatType));
    map.minFilter = map.magFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return { data, map };
  };
  const frame = packed(), last = packed();
  for (let r = 0; r < guides.length; r++) {
    for (let i = 0; i < COUNT; i++) {
      const k = (r * COUNT + i) * 4;
      guides[r].path.getPointAt(i / (COUNT - 1), point);
      point.toArray(rest, k);
      if (i) {
        rest[k + 3] = Math.hypot(rest[k] - rest[k - 4], rest[k + 1] - rest[k - 3], rest[k + 2] - rest[k - 2]);
      }
    }
  }
  const display = new Float32Array(size);
  const field = new Uint8Array(W * H * D);
  const volume = fx.track(new THREE.Data3DTexture(field, W, H, D));
  volume.format = THREE.RedFormat;
  volume.minFilter = volume.magFilter = THREE.LinearFilter;
  volume.needsUpdate = true;
  const project = new THREE.Matrix4();
  const shade = selfShadow(field, project, guides, rest, display, forehead);
  const properties = guides.map(({ phase, give, radius }) => ({ phase, give, radius }));
  const advance = motion({ kind: 'hair', rest, guides: properties }, display);
  let displayed = false;
  function update(time: number, head: THREE.Object3D, reverse: number, heat: number, visible: boolean) {
    const reset = advance(time, visible);
    const first = reset || !displayed;
    displayed = visible;
    if (!visible) {
      head.updateWorldMatrix(true, false);
      return true;
    }
    pack(head, reverse, heat, time, first);
    return first;
  }
  function pack(head: THREE.Object3D, reverse: number, heat: number, time: number, first: boolean) {
    if (!first) last.data.set(frame.data);
    // Ease contact before transport. Pin both the root and the last
    // sample so the hair can slide without pulling its endpoint inward.
    shade(head, reverse, heat, time);
    volume.needsUpdate = true;
    for (let i = 0; i < size; i += 4) {
      const j = (i / 4) % COUNT;
      const weight = j < 2 || j >= COUNT - 1 ? 0 : 0.202;
      for (let c = i; c < i + 3; c++) {
        filtered[c] = (weight ? display[c] + (display[c + 4] + display[c - 4] - 2 * display[c]) * weight : display[c]) * 0.001;
      }
    }
    // Interpolate on the CPU once per guide instead of fetching four
    // texels per vertex for the current and previous pose on the GPU.
    let out = 0;
    for (let i = 0; i < size; i += 4) {
      const j = (i / 4) % COUNT;
      const end = j === COUNT - 1;
      for (let c = i; c < i + 3; c++) {
        const a = filtered[c];
        const dest = out + c - i;
        frame.data[dest] = THREE.DataUtils.toHalfFloat(a - source[dest]);
        if (end) continue;
        const b = filtered[c + 4];
        const m = j ? (b - filtered[c - 4]) * 0.5 : b - a;
        const n = j < COUNT - 2 ? (filtered[c + 8] - a) * 0.5 : b - a;
        frame.data[dest + 4] = THREE.DataUtils.toHalfFloat((20 * a + 7 * b + 4 * m - 2 * n) / 27 - source[dest + 4]);
        frame.data[dest + 8] = THREE.DataUtils.toHalfFloat((7 * a + 20 * b + 2 * m - 4 * n) / 27 - source[dest + 8]);
      }
      out += end ? 4 : 4 * STEPS;
    }
    if (first) last.data.set(frame.data);
    frame.map.needsUpdate = last.map.needsUpdate = true;
  }
  // Fill the two pose maps and the shadow volume once during staging.
  // Advancing here would consume the worker queue before it can reply.
  function prepare(head: THREE.Object3D) {
    display.set(rest);
    pack(head, 0, 0, SHOT_TIME.STREET, true);
  }
  return { map: frame.map, previous: last.map, volume, project, prepare, update };
}
