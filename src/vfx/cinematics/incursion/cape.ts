import * as THREE from 'three/webgpu';
import {
  Fn, abs, attribute, dot, exp, faceDirection, float, fract, fwidth, mix, normalView, normalWorld, positionLocal, positionPrevious,
  positionViewDirection, sin, smoothstep, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { fbm, n2 } from '../../../engine/noise';
import { DEVICE } from '../../../engine/device';
import { twill, velvet } from './atlas';
import { SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

// The pattern is a sector, gathered at the collar. All lengths are in metres.
const W = DEVICE.handheld ? 24 : 32, H = DEVICE.handheld ? 20 : 26;
const ROW = (W + 1) * 3;
const LENGTH = 1.59;
const DT = 1 / 120;
const FLARE = 4.12;
const span = (v: number) => 0.55 + FLARE * v;

/** Warp, weft, both biases and softer two-hop bending constraints. */
function weave() {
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
      if (j > 1) link(k - 2 * ROW, k, dy * 2, 0.29);
      if (i > 1) link(k - 6, k, dx * 1.69, 0.05);
      if (!i) continue;
      link(k - 3, k, dx, 0.93);
      link(k - ROW - 3, k, bias, 0.49);
      link(k - ROW, k - 3, bias, 0.49);
    }
  }
  return new Float32Array(links);
}

function cloth(fx: FxScope) {
  const heat = uniform(0), light = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
  // The temporal pass needs last frame's drape as well as the actor's old transform.
  const build = Fn as unknown as (fn: (b: { needsPreviousData(): boolean }) =>
    THREE.Node<'vec3'>) => () => THREE.Node<'vec3'>;
  mat.positionNode = build((builder) => {
    if (builder.needsPreviousData()) positionPrevious.assign(attribute('lastDrape', 'vec3'));
    return positionLocal;
  })();

  const u = uv().x, v = uv().y.oneMinus();
  const lateral = u.min(u.oneMinus()).mul(v.mul(FLARE).add(0.55));
  const hem = v.oneMinus().mul(LENGTH);
  const dist = lateral.min(hem);
  const aa = fwidth(dist).mul(0.65).max(0.0007);
  const selvedge = smoothstep(aa.negate().add(0.021), aa.add(0.021), dist).oneMinus();
  const bar = smoothstep(0, aa.add(0.003), abs(dist.sub(0.028))).oneMinus();
  const band = selvedge.mul(0.94).add(bar.mul(0.82));
  const stitch = smoothstep(0, aa.add(0.003), abs(dist.sub(0.034))).oneMinus()
    .mul(smoothstep(-0.2, 0.38, sin(u.add(v.mul(0.68)).mul(1318))));
  const nap = fbm(uv().mul(vec2(73, 91))).mul(0.27).add(0.92);
  const fibre = n2(uv().mul(vec2(580, 112))).mul(0.31).add(n2(uv().mul(vec2(108, 618))).mul(0.18));
  const twine = texture(twill, vec2(u.mul(7.6), v.mul(3.21))).r;
  // Two cuts of the same cloth. Reverse the nap in alternate repeats to
  // keep the jacquard continuous. Let the chevrons turn around the hem.
  const roll = abs(fract(u.mul(2.46)).sub(0.5)).mul(1.678).add(0.145);
  const jacquard = texture(velvet, vec2(roll, v.mul(3.41))).bias(float(-0.541)).rgb;
  const along = mix(v.mul(8.13), u.mul(23.86), smoothstep(-0.001, 0.001, lateral.sub(hem)));
  const filigree = texture(velvet, vec2(dist.mul(5.18).clamp(0, 0.112), along)).rgb;
  const pile = jacquard.b.mul(27.5).clamp(0.22, 1.94);
  const grain = nap.add(fibre).mul(twine.mul(0.63).add(0.769));
  const fold = attribute('fold', 'vec2');
  const direct = fold.y.mul(0.72).add(0.28);
  const trapped = fold.x.mul(faceDirection).clamp(0, 1);
  const occlusion = trapped.mul(-0.53).add(1).mul(direct.mul(0.397).add(0.603)).mul(smoothstep(0, 0.44, v).mul(0.33).add(0.67));
  const n = normalWorld;
  const fresnel = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const sky = dot(n, vec3(-0.49, 0.73, 0.47)).max(0);
  const silk = abs(dot(n, vec3(0.69, 0.69, -0.21))).min(1).pow(6);
  const sunset = dot(n, vec3(0.39, 0.74, -0.54)).max(0);
  const reflected = sky.pow(2).add(silk.mul(0.67)).add(fresnel.pow(3).mul(0.39)).mul(direct.mul(0.76).add(0.24));
  const soft = vec3(0.028, 0.041, 0.064).mul(jacquard.b.mul(19).add(0.52));
  const wool = vec3(0.005, 0.009, 0.017).add(jacquard.mul(vec3(1.89, 1.87, 1.26))).add(soft.mul(reflected).mul(1.93));
  const copper = vec3(0.68, 0.383, 0.197).mul(fresnel.pow(5)).mul(silk.mul(0.62).add(0.117))
    .mul(pile).mul(heat.add(light).mul(0.624).add(0.24));
  // Warm light comes through the thinner cloth by the selvedge. Use the
  // normal on either face so that a rolled hem can catch it from underneath.
  const facingSun = abs(dot(n, vec3(0.18, 0.41, -0.89)));
  const thread = grain.mul(grain);
  const sunEdge = exp(dist.mul(-9.7)).mul(light).mul(v.pow(3));
  const through = facingSun.pow(2).mul(exp(dist.mul(-15))).mul(thread).mul(heat.add(0.47))
    .add(sunEdge.mul(facingSun.pow(3)).mul(thread).mul(3.52));
  const rim = fresnel.pow(3).mul(sunset.mul(0.82).add(0.073)).mul(heat.add(0.44));
  const backlight = abs(dot(n, vec3(0.39, 0.47, 0.79))).min(1);
  const scatter = backlight.pow(3).mul(fresnel.pow(2)).mul(light).mul(0.83);
  const glint = mix(sunset, backlight, light).pow(9).mul(pile).mul(1.74);
  const gold = filigree.mul(vec3(1.64, 1.54, 1.37)).add(vec3(0.076, 0.034, 0.013));
  const braid = mix(vec3(0.432, 0.232, 0.079), gold, selvedge).mul(band.add(stitch.mul(0.72)))
    .mul(sky.mul(0.47).add(sunset).add(0.415).add(glint)).mul(heat.add(0.79));
  const sheen = fresnel.pow(4).mul(pile).mul(light);
  const crest = vec3(0.74, 0.445, 0.239).mul(sheen).mul(normalWorld.y.abs().mul(0.41).add(0.235));
  const key = copper.add(crest).add(vec3(1, 0.632, 0.366).mul(rim.add(scatter)).mul(pile.mul(0.28).add(0.721)))
    .add(vec3(0.27, 0.104, 0.035).mul(through)).add(braid);
  mat.colorNode = wool.add(key.mul(direct)).mul(grain).mul(occlusion).mul(light.mul(0.47).add(1));
  return { mat, heat, light };
}

/**
 * Project the moving pleats into the light's frame. Each surface sample
 * covers four texels with a sloping depth footprint, so neighbouring crests
 * can shadow the lining without a second scene pass. Units are metres.
 */
function drapeLight(count: number) {
  const size = DEVICE.handheld ? 64 : 88;
  const density = (size - 3) / 4.1;
  const depth = new Float32Array(size * size);
  const projected = new Float32Array(3 * count);
  const sun = new THREE.Vector3(), right = new THREE.Vector3(), up = new THREE.Vector3();
  const rotation = new THREE.Quaternion();
  const smooth = THREE.MathUtils.smoothstep;
  function covered(k: number, z: number) {
    return smooth(depth[k] - z, 0.029, 0.147);
  }
  return (parent: THREE.Group, p: THREE.BufferAttribute['array'], folds: THREE.BufferAttribute, back: boolean) => {
    if (back) sun.set(0.39, 0.47, 0.79);
    else sun.set(0.41, 0.74, -0.54);
    sun.normalize().applyQuaternion(rotation.copy(parent.quaternion).invert());
    right.set(sun.z, 0, -sun.x).normalize();
    up.crossVectors(sun, right);
    depth.fill(-4);
    for (let k = 0; k < p.length; k += 3) {
      const x = p[k], y = p[k + 1] + 0.19, z = p[k + 2] + 0.11;
      const s = (right.x * x + right.z * z) * density + size * 0.5;
      const t = (up.x * x + up.y * y + up.z * z) * density + size * 0.5;
      const d = sun.x * x + sun.y * y + sun.z * z;
      projected[k] = s; projected[k + 1] = t; projected[k + 2] = d;
      const a = Math.floor(s), b = Math.floor(t), j = a + b * size;
      const mixX = (2 * (s - a) - 1) * 0.041, mixY = (2 * (t - b) - 1) * 0.041;
      const base = d - 0.041 - (mixX + mixY) * 0.5;
      depth[j] = Math.max(depth[j], base);
      depth[j + 1] = Math.max(depth[j + 1], base + mixX);
      depth[j + size] = Math.max(depth[j + size], base + mixY);
      depth[j + size + 1] = Math.max(depth[j + size + 1], base + mixX + mixY);
    }
    for (let k = 0; k < p.length; k += 3) {
      const s = projected[k], t = projected[k + 1], d = projected[k + 2];
      const a = Math.floor(s), b = Math.floor(t), j = a + b * size;
      const u = s - a, v = t - b;
      const top = covered(j, d) * (1 - u) + covered(j + 1, d) * u;
      const bottom = covered(j + size, d) * (1 - u) + covered(j + size + 1, d) * u;
      let visibility = 1 - top * (1 - v) - bottom * v;
      // In the reverse angle the actor casts his own shadow on the train.
      if (back && p[k + 2] < 0 && sun.z > 0.02) {
        const shift = -p[k + 2] / sun.z;
        const x = p[k] + shift * sun.x, y = p[k + 1] + shift * sun.y;
        const head = smooth(x * x + (y - 0.45) ** 2, 0.003, 0.038);
        const torso = smooth(Math.abs(x), 0.124, 0.263) + smooth(y, 0.262, 0.391);
        visibility *= 0.15 + 0.85 * Math.min(head, torso);
      }
      folds.setY(k / 3, visibility);
    }
  };
}

type Limb = { shoulder: THREE.Bone; elbow: THREE.Bone; hand: THREE.Object3D };

// Work in the actor's frame. Sweep a sphere of changing radius between
// two joints. At a given (x,y) the squared remaining depth is a parabola
// in the sweep parameter. Its minimum back surface can be solved directly,
// including the case of a bracer pointing almost straight at the camera.
function sleeve() {
  let x = 0, y = 0, z = 0, dx = 0, dy = 0, dz = 0, r = 0, dr = 0;
  let left = 0, right = 0, top = 0, bottom = 0, back = 0, span2 = 0, tilt = 0;
  function fit(a: THREE.Vector3, b: THREE.Vector3, start: number, end: number) {
    x = a.x; y = a.y; z = a.z;
    dx = b.x - x; dy = b.y - y; dz = b.z - z;
    r = start; dr = end - start;
    left = Math.min(x - r, b.x - end); right = Math.max(x + r, b.x + end);
    bottom = Math.min(y - r, b.y - end); top = Math.max(y + r, b.y + end);
    back = Math.min(z - r, b.z - end);
    span2 = dx * dx + dy * dy - dr * dr;
    tilt = span2 > 1e-8 ? dz / Math.sqrt(span2 + dz * dz) : 0;
  }
  function limit(px: number, py: number, pz: number) {
    if (pz < back || px < left || px > right || py < bottom || py > top) return pz;
    const u = px - x, v = py - y;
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

function armContacts() {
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
    if (y < -0.5 || Math.abs(x) > 0.89 || z < -0.51) return z;
    const k = x < 0 ? 0 : 2;
    return arms[k].limit(x, y, arms[k + 1].limit(x, y, z));
  }
  return { pose, limit };
}

/** Interpolate the simulation mesh at half cells with a separable cubic filter. */
function surface(parent: THREE.Group, mat: THREE.Material, contact: ReturnType<typeof armContacts>) {
  const geo = new THREE.PlaneGeometry(1, 1, W * 2, H * 2);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const norm = geo.attributes.normal as THREE.BufferAttribute;
  const last = pos.clone();
  const shadows = drapeLight(pos.count);
  const crease = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('fold', crease);
  geo.setAttribute('lastDrape', last);
  for (const attr of [pos, norm, last]) attr.setUsage(THREE.DynamicDrawUsage);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  parent.add(mesh);
  const row = (2 * W + 1) * 3;
  const out = pos.array;
  return (p: Float32Array, reset: boolean, t = 0, lift = 0) => {
    last.array.set(out);
    for (let j = 0; j <= H; j++) {
      for (let i = 0; i < ROW; i++) {
        const k = j * ROW + i;
        const m = 2 * j * row + i + 3 * Math.floor(i / 3);
        out[m] = p[k];
        if (i < ROW - 3) out[m + 3] = (9 * (p[k] + p[k + 3]) - p[i < 3 ? k : k - 3]
          - p[i >= ROW - 6 ? k + 3 : k + 6]) / 16;
      }
    }
    for (let j = 0; j < H; j++) {
      const a = 2 * j * row;
      const prev = Math.max(0, a - 2 * row), next = Math.min(2 * H * row, a + 4 * row);
      for (let i = 0; i < row; i++) {
        out[a + row + i] = (9 * (out[a + i] + out[a + 2 * row + i]) - out[prev + i] - out[next + i]) / 16;
      }
    }
    // Resolve the smaller pleats between simulation strips, drawing in the
    // projected width to leave room for their arcs. Keep the centre back clear.
    const gust = THREE.MathUtils.smoothstep(t, SHOT_TIME.REVERSE - 0.5, SHOT_TIME.REVERSE + 0.79)
      * (1 - THREE.MathUtils.smoothstep(t, SHOT_TIME.IRIS, SHOT_TIME.EYES));
    const across = THREE.MathUtils.smoothstep(t, SHOT_TIME.OPEN - 0.4, SHOT_TIME.OPEN + 0.45);
    const liftOff = Math.exp(-(((t - SHOT_TIME.RISE - 1.143) / 1.064) ** 2));
    const billow = Math.max(0.87 * liftOff, 0.91 * gust, 0.34 * across, THREE.MathUtils.smoothstep(lift, 0.06, 0.87));
    if (billow > 0) {
      for (let j = 1; j <= 2 * H; j++) {
        const v = j / (2 * H);
        const wave = v * 9.8 - t * 5.28;
        for (let i = 0; i <= 2 * W; i++) {
          const k = j * row + i * 3, u = i / W - 1;
          const amp = billow * v * THREE.MathUtils.smoothstep(Math.abs(out[k]), 0.24, 0.53);
          const fold = Math.sin(21.3 * u + 0.81 * Math.sin(wave + u * 2.8) + v * 2.6);
          const roll = Math.sin(wave * 1.47 - u * 7.62 + 0.84 * fold) * v * v;
          out[k] -= amp * (u * 0.21 + 0.051 * Math.sin(wave + u * 6.8));
          out[k + 1] += amp * (0.124 * Math.sin(wave + 2.3 * u) + 0.091 * fold + 0.071 * roll);
          out[k + 2] -= amp * (0.091 * fold + 0.076 * Math.cos(wave - u * 2.9) + 0.063 * roll);
        }
      }
      // Relax only overstretched fibres on the display mesh. Do not feed this
      // small-scale shading motion back into the fixed-step simulation.
      for (let pass = 0; pass < 6; pass++) {
        for (let j = 1; j <= 2 * H; j++) {
          const dx = span(j / (2 * H)) / (2 * W);
          for (let i = 0; i <= 2 * W; i++) {
            const k = j * row + i * 3;
            if (i && pass < 5) relax(k, k - 3, dx);
            // Settle contact and the length constraints together.
            if (pass > 1) out[k + 2] = contact.limit(out[k], out[k + 1], out[k + 2]);
            relax(k, k - row, LENGTH / (2 * H), pass === 5);
          }
        }
      }
    }
    // The overlapping knife pleats run into a tightly gathered band.
    // These few millimetres of material stay stitched even under tension.
    for (let j = 0; j < H * 0.49; j++) {
      const v = j / (2 * H), fade = 1 - THREE.MathUtils.smoothstep(v, 0.017, 0.242);
      for (let i = 0; i <= 2 * W; i++) {
        const k = j * row + i * 3, u = i / W - 1;
        const ridge = Math.sin(61 * u + 2.14 * Math.sin(10.47 * u) + v * 7.12);
        out[k + 2] -= fade * (0.0051 * ridge + 0.0026);
        out[k + 1] += fade * 0.0039 * ridge;
      }
    }
    // The cubic surface adds small folds between the physical rows.
    // Re-check the lining on the final mesh so a fold cannot cut the sleeve.
    for (let k = row; k < out.length; k += 3) out[k + 2] = contact.limit(out[k], out[k + 1], out[k + 2]);
    if (reset) last.array.set(out);
    // Centred tangents avoid a diagonal shading bias on the ridges of the folds.
    for (let k = 0; k < out.length; k += 3) {
      const l = k % row ? k - 3 : k, r = k % row < row - 3 ? k + 3 : k;
      const a = k < row ? k : k - row, b = k >= out.length - row ? k : k + row;
      const x = out[r] - out[l], y = out[r + 1] - out[l + 1], z = out[r + 2] - out[l + 2];
      const u = out[a] - out[b], v = out[a + 1] - out[b + 1], w = out[a + 2] - out[b + 2];
      const nx = y * w - z * v, ny = z * u - x * w, nz = x * v - y * u;
      const scale = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-18);
      norm.setXYZ(k / 3, nx * scale, ny * scale, nz * scale);
      // The signed second difference gives the valley on each side of the
      // material. Attenuate the ambient light between neighbouring crests.
      const bend = (out[r] + out[l] + out[a] + out[b] - 4 * out[k]) * nx
        + (out[r + 1] + out[l + 1] + out[a + 1] + out[b + 1] - 4 * out[k + 1]) * ny
        + (out[r + 2] + out[l + 2] + out[a + 2] + out[b + 2] - 4 * out[k + 2]) * nz;
      crease.setX(k / 3, bend * scale * 31);
    }
    shadows(parent, out, crease, t >= SHOT_TIME.REVERSE && t < SHOT_TIME.IRIS);
    crease.needsUpdate = pos.needsUpdate = norm.needsUpdate = last.needsUpdate = true;
  };
  function relax(k: number, b: number, length: number, pin = false) {
    const x = out[b] - out[k], y = out[b + 1] - out[k + 1], z = out[b + 2] - out[k + 2];
    const d = x * x + y * y + z * z;
    if (d <= length * length) return;
    const s = (pin || b < row ? 1 : 0.5) * (1 - length / Math.sqrt(d));
    out[k] += s * x; out[k + 1] += s * y; out[k + 2] += s * z;
    if (pin || b < row) return;
    out[b] -= s * x; out[b + 1] -= s * y; out[b + 2] -= s * z;
  }
}

/** Contact between distant pleats. A particle only has to check its own
 * cell and the nearest cell on each axis (diameter <= cell width). The
 * moving edge can roll over itself without gluing adjacent threads. */
function selfContact() {
  const count = (W + 1) * (H + 1);
  const cell = new Int16Array(64 ** 3);
  const next = new Int16Array(count);
  const filled = new Uint32Array(count);
  const row = new Uint8Array(count), col = new Uint8Array(count);
  for (let k = 0; k < count; k++) {
    row[k] = Math.floor(k / (W + 1));
    col[k] = k % (W + 1);
  }
  return (p: Float32Array) => {
    const size = 0.112;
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
      for (let m = 0; m < 8; m++) {
        const bucket = key + (m & 1 ? dx : 0) + (m & 2 ? dy : 0) + (m & 4 ? dz : 0);
        for (let j = cell[bucket]; j; j = next[j]) {
          if (row[i] - row[j] < 3 && Math.abs(col[i] - col[j]) < 3) continue;
          const b = j * 3;
          const rx = p[k] - p[b], ry = p[k + 1] - p[b + 1], rz = p[k + 2] - p[b + 2];
          const d2 = rx * rx + ry * ry + rz * rz;
          const thickness = 0.016 + 0.039 * (row[i] + row[j]) / (2 * H);
          if (d2 >= thickness * thickness || d2 < 1e-12) continue;
          const d = 0.361 * (thickness / Math.sqrt(d2) - 1);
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

export function createCape(fx: FxScope, parent: THREE.Group) {
  const { mat, heat, light } = cloth(fx);
  const contact = armContacts();
  const draw = surface(parent, mat, contact);
  const links = weave();
  const separate = selfContact();
  const p = new Float32Array(ROW * (H + 1));
  const old = new Float32Array(p.length);
  const frame = new THREE.Matrix4(), delta = new THREE.Matrix4();

  function reset() {
    for (let j = 0; j <= H; j++) {
      const v = j / H;
      for (let i = 0; i <= W; i++) {
        const k = j * ROW + 3 * i, u = 2 * i / W - 1;
        p[k] = u * (0.22 + v * 0.377);
        p[k + 1] = Math.max(-1.84 - parent.position.y, 0.37 - 0.048 * u * u - (1.55 - 0.09 * u * u) * v);
        p[k + 2] = -0.138 + 0.032 * u * u - v * 0.29 + Math.cos(i * Math.PI / 2) * (0.013 + 0.16 * v);
      }
    }
    old.set(p);
    frame.copy(parent.matrix);
  }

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
    const jet = THREE.MathUtils.smoothstep(dt, -0.24, 0.59) * (1 - 0.89 * THREE.MathUtils.smoothstep(dt, 1.18, 2.32));
    const retreat = THREE.MathUtils.smoothstep(dt, 1.259, 1.971);
    const crosswind = 2.87 * kick - 8.86 * sweep + 5.03 * jet;
    const gustFront = t - SHOT_TIME.CONTACT;
    const floor = parent.matrix.elements;
    for (let j = 1; j <= H; j++) {
      const v = j / H;
      const rollOff = 4.25 * Math.exp(-(((dt - 1.52 - v * 0.47) / 0.23) ** 2));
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
        const roll = (arms * (0.32 + 0.68 * release) + 0.284 * kick + 0.28 * sweep) * (0.32 + 0.68 * v)
          * Math.sin(14.1 * u + 5.2 * v - 4.7 * t + Math.sin(5.3 * u + t * 1.9) * 0.74);
        const eddy = Math.sin(t * 4.493 - v * 11.84 - 6.46 * u + 0.81 * curl);
        const trail = 0.5 + 0.5 * u;
        const upwash = jet * (-0.18 - 2.75 * u + 1.72 * curl) + retreat * (1.76 * eddy - 1.53 * u);
        const liftEdge = edge * (3.17 * eddy - 1.9 * u * Math.cos(t * 4.8 + v * 2.67));
        const rx = -4.1 * wind * (1 - open) * gust - crosswind + u * (1.5 + open * 6.8 - 1.98 * sag + 3.92 * edge * release + shock * 0.43 - 3.36 * jet) + trail * rollOff + wind * wave - 0.83 * eddy * open - vx;
        const ry = 0.65 * wind + open * (0.33 + 0.63 * v) + wave * (wind + open * 1.53)
          - sag * (2.54 - 0.88 * edge) + release * (6.43 * edge + 1.36 + liftEdge) + curl * arms * (2.91 + edge * 2.17)
          + kick * (0.73 - u + 2.17 * curl + eddy * 1.62) * v
          + sweep * (2.63 + 2.52 * u + curl * 2.84 + wave + eddy * 1.76) + shock * edge + upwash * (0.46 + 0.54 * v) - vy;
        const rz = -0.48 - wind * 1.45 - open * 2.43 + wave * wind * 0.87
          + kick * (wave * 1.31 + v * curl * 2.29)
          + release * (5.16 * edge - liftEdge * 1.38 + 1.01 - 1.69 * trail) + arms * curl * 2.08 - shock - vz;
        const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + 1e-15);
        const speed = (nx * rx + ny * ry + nz * rz) * inv;
        const pressure = 0.41 * speed * Math.min(Math.abs(speed), 11) * inv;
        old[k] = x; old[k + 1] = y; old[k + 2] = z;
        p[k] += DT * (0.995 * vx + DT * (1.86 * rx + pressure * nx));
        // A pocket of still air below the arms damps the rising centre panel.
        const pocket = surge * ((0.094 - v * (1.32 - edge * 0.96 + 0.22 * u) + 0.155 * eddy - y) * 33 - vy * 4.1)
          - sweep * (Math.max(0, y - 0.215 + v * 0.41) * 24 + vy * 1.55);
        p[k + 1] += DT * (0.995 * vy + DT * (1.86 * ry + pressure * ny - 9.81 + roll * 49 + pocket - jet * (28 * Math.max(0, y - 0.018) + 2.194 * vy)));
        // The last pressure wave curls the outside corners back towards camera.
        p[k + 2] += DT * (0.995 * vz + DT * (1.86 * rz + pressure * nz + surge * edge * 5 - roll * 25 + upwash * (eddy - 0.97)));
      }
    }
    for (let pass = 0; pass < 5; pass++) {
      if (pass === 3) separate(p);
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
        // Take any remaining slack out of the warp starting at the shoulders.
        if (pass === 4) {
          const dx = p[k] - p[k - ROW], dy = p[k + 1] - p[k + 1 - ROW], dz = p[k + 2] - p[k + 2 - ROW];
          const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (len > 1.04 * LENGTH / H) {
            const s = 1.04 * LENGTH / H / len - 1;
            p[k] += dx * s; p[k + 1] += dy * s; p[k + 2] += dz * s;
          }
        }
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
  }

  let last = -1, remainder = 0, displayed = false;
  reset();
  draw(p, true);
  return (time: number, fire: number, wind: number, lift: number, strain: number, visible: boolean, limbs: Limb[]) => {
    contact.pose(limbs);
    parent.updateMatrix();
    heat.value = fire;
    light.value = THREE.MathUtils.smoothstep(time, SHOT_TIME.BOOTS - 0.48, SHOT_TIME.RISE + 0.48)
      * (1 - THREE.MathUtils.smoothstep(time, SHOT_TIME.IRIS, SHOT_TIME.EYES))
      + 0.86 * THREE.MathUtils.smoothstep(time, SHOT_TIME.RELEASE - 0.17, SHOT_TIME.RELEASE + 0.92);
    const start = last < 0 || time < last || time - last > 0.25;
    if (start) {
      reset();
      remainder = 0;
    } else {
      delta.copy(parent.matrix).invert().multiply(frame);
      changeFrame(p);
      changeFrame(old);
      frame.copy(parent.matrix);
      remainder += time - last;
    }
    while (remainder >= DT - 1e-9) {
      remainder -= DT;
      step(time - remainder, wind, lift, strain);
    }
    // Continue the fixed simulation through cutaways. Rebuild the display
    // mesh and reset motion vectors only when it is back in the frame.
    if (visible) draw(p, start || !displayed, time, lift);
    displayed = visible;
    last = time;
  };
}
