import * as THREE from 'three/webgpu';
import {
  abs, attribute, exp, float, mix, positionLocal, sin, smoothstep, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { fbm } from '../../../engine/noise';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { filaments } from './atlas';
import { SHOT_TIME } from './blocking';

const { CONTACT, PINCH, WEIGHT, FAIL, RELEASE, PUSH } = SHOT_TIME;
const { smoothstep: smooth } = THREE.MathUtils;
type F = THREE.Node<'float'>;
type Point = THREE.Vector3;
export interface Emitter {
  palm: THREE.Vector3;
  tips: { joint: THREE.Bone; length: number }[];
}

function additive(fx: FxScope) {
  return fx.track(new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, forceSinglePass: true, transparent: true,
    depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  }));
}

/** A curved shell bridging the two palms. Both edges begin on the hands.
 * The first two wavefronts disperse at the apex. A third, stronger pulse
 * joins them, then lifts the entire shell, just before the cut to orbit. */
function canopy(fx: FxScope, parent: THREE.Group, time: F) {
  const mat = additive(fx);
  const a = uniform(new THREE.Vector3()), b = uniform(new THREE.Vector3());
  const height = uniform(0), spread = uniform(0), energy = uniform(0), eruption = uniform(0);
  const u = uv().x, v = uv().y.sub(0.5).mul(2);
  const arch = sin(u.mul(Math.PI)).max(0);
  const wide = v.mul(arch.pow(0.64));
  const turbulence = sin(u.mul(13).sub(time.mul(2.1)).add(v.mul(6))).mul(0.059).mul(arch);
  const side = u.mul(2).sub(1);
  const ceiling = arch.mul(height).add(wide.mul(0.61)).add(turbulence);
  const reach = side.mul(arch).mul(wide.add(0.63)).mul(0.74);
  const depth = arch.mul(-0.74).add(wide.mul(0.76)).sub(turbulence);
  mat.positionNode = mix(a, b, u).add(vec3(reach, ceiling, depth));
  const p = vec2(u, v.mul(0.5).add(0.5));
  const tear = fbm(p.mul(vec2(7.5, 5)).add(vec2(time.mul(0.43), 0)));
  const curl = fbm(p.mul(14).sub(vec2(time.mul(0.76), time.mul(0.17))).add(tear.mul(0.58)));
  const fibre = texture(filaments, p.mul(vec2(1.13, 1.26)).add(vec2(tear.mul(0.038), time.mul(-0.073)))).rgb;
  const wisps = texture(filaments, p.mul(vec2(2.61, 2.45)).add(vec2(time.mul(-0.081), curl.mul(0.09)))).rgb;
  const phase = arch.sub(tear.mul(0.48)).add(v.mul(0.057));
  const swell = smoothstep(0.32, -0.084, phase.sub(spread));
  const wave = exp(abs(phase.sub(spread)).mul(-11)).mul(2.1);
  const caustic = abs(v.sub(curl.mul(0.36)).sub(tear.mul(0.48)));
  const hot = fibre.mul(3.21).add(wisps.mul(1.27)).mul(tear.add(1.13));
  const air = vec3(1.49, 0.581, 0.143).mul(exp(caustic.mul(-7.4))).mul(0.37).mul(curl.add(0.69).max(0));
  const ray = vec3(1.95, 1.51, 0.82).mul(exp(caustic.mul(-72))).mul(curl.add(0.53).max(0));
  const fade = smoothstep(1, 0.36, abs(v)).mul(smoothstep(0, 0.057, arch));
  mat.colorNode = hot.add(air).add(ray).mul(swell.add(wave))
    .mul(fade).mul(energy).mul(vec3(1, 1.05, 1.18)).add(air.mul(eruption).mul(fade));
  renews(mat, energy.min(1));
  const band = new THREE.Mesh(new THREE.PlaneGeometry(1, 1, 88, 24), mat);
  band.frustumCulled = false;
  parent.add(band);
  return (t: number, left: Point, right: Point, power: number, lift: number) => {
    const crown = smooth(t, RELEASE, RELEASE + 1.04);
    const burst = smooth(t, PUSH - 0.56, PUSH - 0.03);
    const surge = smooth(t, CONTACT, PINCH);
    const press = smooth(t, WEIGHT - 0.37, FAIL) * (1 - smooth(t, FAIL, RELEASE));
    a.value.copy(left);
    b.value.copy(right);
    height.value = 0.66 + 0.19 * surge - 0.556 * crown + 0.716 * burst;
    energy.value = power * (0.204 + 0.091 * lift + 0.104 * crown) * (1 - 0.93 * press);
    spread.value = 0.19 + 0.34 * surge + 0.79 * crown + 0.27 * burst;
    eruption.value = 1.4 * burst;
    band.visible = power > 0;
  };
}

/** A volume of flared, twisted streamers. The throat of each plume is
 * fixed to the charge in the palm. Sinuous filaments run up each flank. */
function prominences(fx: FxScope, parent: THREE.Group, time: F) {
  const mat = additive(fx);
  const pressure = uniform(0);
  const s = uv().y.clamp(0, 1), w = uv().x.mul(2).sub(1);
  const gust = s.mul(9).sub(time.mul(4.5));
  const opening = s.pow(0.72).mul(1.42).add(0.001);
  const wide = opening.mul(w);
  const curl = sin(gust).mul(0.36).add(sin(gust.mul(1.75).add(1.3)).mul(0.13));
  mat.positionNode = vec3(wide.add(opening.mul(curl).mul(0.47)),
    s.mul(3.24).sub(abs(wide).mul(0.19)), wide.mul(curl).sub(s.mul(0.62)));
  const q = vec2(s.mul(1.34).sub(time.mul(0.29)), w.mul(0.57));
  const n = fbm(q.mul(vec2(2, 4))).mul(0.69);
  const p = texture(filaments, q.add(vec2(n.mul(0.044), n.mul(0.19)))).rgb;
  const f = texture(filaments, q.mul(vec2(2.1, 1.47)).add(vec2(time.mul(0.31), s))).rgb;
  const bend = n.mul(0.79).add(curl.mul(0.33));
  const d = abs(w.sub(bend));
  const limb = smoothstep(1, 0.32, abs(w));
  const sheaf = exp(d.mul(-48)).mul(1.94).add(exp(abs(w.add(bend)).mul(-29)));
  const mist = exp(d.mul(-3.9)).mul(n.add(0.68).max(0)).mul(0.969);
  const glint = vec3(1.74, 1.24, 0.57).mul(sheaf).mul(smoothstep(0.54, 0.018, s));
  const flux = p.mul(4.11).add(f.mul(1.92)).add(vec3(1.15, 0.448, 0.117).mul(mist));
  mat.colorNode = flux.add(glint).mul(pressure).mul(smoothstep(1, 0.08, s))
    .mul(smoothstep(0, 0.013, s)).mul(limb);
  renews(mat, pressure.min(1));
  const mesh = new THREE.PlaneGeometry(1, 1, 11, 64);
  const streams = [-1, 1].map(() => {
    const sheet = new THREE.Mesh(mesh, mat);
    sheet.frustumCulled = false;
    parent.add(sheet);
    return sheet;
  });
  return (t: number, left: Point, right: Point, power: number, lift: number, portrait: number) => {
    const roll = smooth(t, RELEASE, PUSH - 1.09);
    pressure.value = power * (0.877 - 0.27 * roll + 0.029 * Math.sin(t * 21)) * (1 - 0.937 * portrait);
    for (let i = 0; i < streams.length; i++) {
      const flow = streams[i];
      flow.position.copy(i ? right : left);
      flow.rotation.z = (i ? -1 : 1) * (0.59 + 0.162 * roll + 0.057 * Math.sin(t * 6 + i));
      flow.rotation.y = Math.sin(t * 3.74 + i) * 0.3;
      flow.scale.set(i ? 1 : -1, power * (0.96 + 0.39 * lift), 1);
      flow.visible = power > 0;
    }
  };
}

const SEGMENTS = 128, PATHS = 42;

// Midpoint displacement at seven scales. Interpolate two independent
// profiles so small kinks travel with a streamer rather than boiling
// randomly every frame. Endpoints remain locked to the same phalanx.
function arcDetail(random: () => number) {
  const data = new Float32Array(SEGMENTS + 1);
  let spread = 0.493;
  for (let step = SEGMENTS; step >= 2; step /= 2) {
    for (let i = 0; i < SEGMENTS; i += step) {
      data[i + step / 2] = 0.5 * (data[i] + data[i + step]) + (random() - 0.5) * spread;
    }
    spread *= 0.653;
  }
  return data;
}

function discharge(fx: FxScope, parent: THREE.Group, clock: F) {
  const count = PATHS * (SEGMENTS + 1) * 2;
  const pos = new THREE.BufferAttribute(new Float32Array(count * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const st = new Float32Array(count * 2), life = new Float32Array(count * 3);
  const random = mulberry32(8612);
  const detail = mulberry32(1971);
  const taper = Float32Array.from({ length: SEGMENTS + 1 }, (_, j) => Math.sin(j * Math.PI / SEGMENTS));
  const seeds = Array.from({ length: PATHS }, (_, i) => ({
    side: i & 1, digit: Math.floor(i / 2) % 5, captured: i < 20,
    phase: random() * Math.PI * 2, speed: 6 + random() * 4.7, chaos: random(),
    bend: (random() - 0.5) * 0.071,
    width: (0.0013 + random() * 0.0023) * (i < 10 ? 1.33 : 1),
    a: arcDetail(detail), b: arcDetail(detail), c: arcDetail(detail), d: arcDetail(detail),
  }));
  const index: number[] = [];
  for (let i = 0; i < PATHS; i++) {
    for (let j = 0; j <= SEGMENTS; j++) {
      const k = (i * (SEGMENTS + 1) + j) * 2;
      for (let c = 0; c < 2; c++) {
        const a = k + c;
        st[2 * a] = j / SEGMENTS;
        st[2 * a + 1] = 2 * c - 1;
        life[3 * a] = seeds[i].phase;
        life[3 * a + 1] = seeds[i].speed;
        life[3 * a + 2] = seeds[i].captured ? 0 : 1;
      }
      if (j) index.push(k - 2, k, k - 1, k - 1, k, k + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', pos);
  geo.setAttribute('uv', new THREE.BufferAttribute(st, 2));
  geo.setAttribute('path', new THREE.BufferAttribute(life, 3));
  geo.setIndex(index);
  const mat = additive(fx);
  const power = uniform(0);
  const layer = attribute('path', 'vec3');
  const advance = uv().x, across = abs(uv().y);
  const pulse = clock.mul(layer.y).add(layer.x).sub(advance.mul(9));
  const fleck = sin(pulse).mul(0.39).add(sin(pulse.mul(0.63)).mul(0.24)).add(0.48);
  const bead = sin(pulse.mul(0.88).sub(advance.mul(9))).mul(0.5).add(0.5).pow(23);
  const stroke = exp(across.mul(-14.8)).mul(2.61);
  const haze = exp(across.mul(-3.6)).mul(0.68);
  const width = smoothstep(0.98, 0.56, across);
  const colour = vec3(1.09, 0.394, 0.075).mul(haze).add(vec3(1.63, 1.31, 0.68).mul(stroke));
  mat.colorNode = colour.mul(fleck.max(0.084).add(bead.mul(0.42))).mul(width).mul(power)
    .mul(mix(1, smoothstep(1, 0.32, advance), layer.z));
  renews(mat, float(1));
  const tendrils = new THREE.Mesh(geo, mat);
  tendrils.frustumCulled = false;
  tendrils.renderOrder = 7;
  parent.add(tendrils);
  const points = Array.from({ length: SEGMENTS + 1 }, () => new THREE.Vector3());
  const tips = Array.from({ length: 10 }, () => new THREE.Vector3());
  const endpoint = new THREE.Vector3(), offset = new THREE.Vector3();
  const camera = new THREE.Vector3(), tangent = new THREE.Vector3(), toEye = new THREE.Vector3();
  return (t: number, sources: Point[], limbs: Emitter[] | null, level: number, lift: number, close: number) => {
    tendrils.visible = !!limbs && level > 0;
    if (!limbs || !tendrils.visible) return;
    camera.copy(fx.camera.position);
    parent.worldToLocal(camera);
    for (let s = 0; s < 2; s++) {
      const digits = limbs[s].tips;
      for (let i = 0; i < 5; i++) {
        const tip = tips[i + 5 * s].set(0, digits[i].length, -0.003);
        digits[i].joint.localToWorld(tip);
        parent.worldToLocal(tip);
      }
    }
    const charge = 0.81 + 0.19 * Math.cos(t * 21);
    power.value = level * (0.58 + 0.39 * charge + close * 0.239);
    for (let i = 0; i < PATHS; i++) {
      const { phase, speed, side, digit, chaos, captured, width, bend, a, b, c, d } = seeds[i];
      const root = sources[side];
      const angle = phase + 0.34 * Math.sin(speed * t);
      const pulse = phase - speed * t;
      const radius = (0.34 + 1.05 * chaos) * (1 - 0.706 * close);
      if (captured) endpoint.copy(tips[digit + 5 * side]);
      else endpoint.copy(root).add(offset.set(
        radius * (Math.cos(angle) * (1 - 0.43 * close) + (side ? 1 : -1) * (0.071 + 0.54 * close)),
        radius * (0.66 + 0.83 * Math.sin(angle) + lift * 0.28),
        radius * (-0.48 + 0.26 * Math.cos(phase * 2.67))));
      const amplitude = captured ? 0.0077 + 0.0058 * chaos : 0.126 * radius;
      const ripple = 0.5 + 0.5 * Math.sin(pulse * 1.714);
      const S = Math.sin(pulse), C = Math.cos(pulse);
      for (let j = 0; j <= SEGMENTS; j++) {
        const u = j / SEGMENTS;
        const p = points[j].lerpVectors(root, endpoint, u);
        const wave = pulse + u * (7.5 + 6 * chaos);
        const noise = amplitude * taper[j];
        const sharp = (0.13 + 0.87 * taper[j]) * amplitude;
        const swirl = C * c[j] - S * d[j];
        p.x += noise * (0.62 * Math.sin(wave) + 0.14 * Math.cos(wave * 2.71))
          + sharp * ((a[j] + (b[j] - a[j]) * ripple) * 1.46 + 0.49 * swirl);
        p.y += noise * (0.4 * Math.cos(wave) + 0.13 * Math.sin(wave * 3.18)) + bend * taper[j]
          + sharp * (swirl * 1.23 + b[j] * 0.37);
        p.z += noise * (0.42 * Math.cos(wave * 1.6) + 0.61) + sharp * (S * c[j] + C * d[j]);
      }
      for (let j = 0; j <= SEGMENTS; j++) {
        const k = (i * (SEGMENTS + 1) + j) * 2;
        const p = points[j];
        tangent.subVectors(points[Math.min(j + 1, SEGMENTS)], points[Math.max(j - 1, 0)]);
        toEye.subVectors(camera, p);
        offset.crossVectors(tangent, toEye).setLength(width * (captured ? 0.979 : 1.612 - 1.141 * close)
          * (1 + 0.43 * Math.sin(pulse + j * 0.39)) * (1 - 0.41 * j / SEGMENTS));
        pos.setXYZ(k, p.x - offset.x, p.y - offset.y, p.z - offset.z);
        pos.setXYZ(k + 1, p.x + offset.x, p.y + offset.y, p.z + offset.z);
      }
    }
    pos.needsUpdate = true;
  };
}

/** Every fork keeps the same anchor coordinates as its parent. A change
 * of wrist pose or pressure moves the whole tree, including its joints.
 * The travelling front only reaches the far hand after the second effort. */
function bridge(fx: FxScope, parent: THREE.Group, clock: F) {
  type Knot = [u: number, x: number, y: number, z: number];
  const pos: number[] = [], stream: number[] = [], strip: number[] = [], index: number[] = [];
  const random = mulberry32(210217);
  const bipolar = () => random() * 2 - 1;
  function branch(points: Knot[], width: number, strength: number, fork: number) {
    const phase = random() * 6.283;
    let last = 0;
    for (let i = 0; i < points.length; i++) {
      const [u, x, y, z] = points[i];
      const a = points[Math.max(0, i - 1)], b = points[Math.min(i + 1, points.length - 1)];
      const dx = (b[0] - a[0]) * 1.4 + b[1] - a[1], dy = b[2] - a[2];
      const w = width * (0.546 + 0.785 * random()) / Math.max(0.001, Math.hypot(dx, dy));
      const k = pos.length / 3;
      const t = i / (points.length - 1);
      const touch = strength * (fork ? 1 - t ** 3 : 1);
      for (const sign of [-1, 1]) {
        pos.push(x, y, z);
        stream.push(u, phase, touch, sign);
        strip.push(-dy * w * sign, dx * w * sign);
      }
      if (i) index.push(last, k, k + 1, last, k + 1, last + 1);
      last = k;
    }
  }

  // Subdivide in 3D at decreasing scales. The last few deviations should
  // be less than the diameter of the hot core at a normal viewing distance.
  function trace(a: Knot, b: Knot, gain: number, n: number, loose: number) {
    const line: Knot[] = [a];
    function split(start: Knot, end: Knot, size: number, depth: number) {
      if (!depth) {
        line.push(end);
        return;
      }
      const m = (start[0] + end[0]) * 0.5;
      const arc = Math.sin(m * Math.PI) - (Math.sin(start[0] * Math.PI) + Math.sin(end[0] * Math.PI)) / 2;
      const mid: Knot = [m, (start[1] + end[1]) * 0.5 + bipolar() * size * 0.46,
        (start[2] + end[2]) * 0.5 + bipolar() * size + gain * arc,
        (start[3] + end[3]) * 0.5 - 0.48 * arc + bipolar() * size * 0.59];
      split(start, mid, size * 0.548, depth - 1);
      split(mid, end, size * 0.548, depth - 1);
    }
    split(a, b, loose, n);
    return line;
  }
  for (let i = 0; i < 7; i++) {
    const h = 0.048 + i * 0.089;
    const line = trace([0, 0, 0, 0], [1, 0, 0, 0], h, 8, 0.137);
    const strength = i === 1 || i === 4 ? 1.41 : 0.52 + random() * 0.51;
    branch(line, 0.0058 + 0.0021 * random(), strength, 0);
    for (let j = 0; j < 11; j++) {
      const anchor = line[Math.floor((0.08 + 0.84 * random()) * (line.length - 1))];
      const [u, x, y, z] = anchor;
      const direction = j & 1 ? 1 : -1;
      const tip: Knot = [THREE.MathUtils.clamp(u + direction * (0.074 + 0.182 * random()), 0, 1),
        x + direction * 0.183 * random(), y + bipolar() * 0.13 + 0.055, z - random() * 0.061];
      const filament = trace(anchor, tip, 0.036, 6, 0.059);
      branch(filament, 0.0058, 0.51 + random() * 0.45, 1);
      const node = filament[8 + Math.floor(39 * random())];
      const end: Knot = [node[0] + 0.071 * direction, node[1] + 0.035 * bipolar(),
        node[2] + 0.114 * bipolar(), node[3] + 0.072 * bipolar()];
      branch(trace(node, end, 0.012, 4, 0.025), 0.0044, 0.33 + random() * 0.39, 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('channel', new THREE.Float32BufferAttribute(stream, 4));
  geo.setAttribute('ribbon', new THREE.Float32BufferAttribute(strip, 2));
  geo.setIndex(index);
  const mat = additive(fx);
  const a = uniform(new THREE.Vector3()), b = uniform(new THREE.Vector3());
  const power = uniform(0), distance = uniform(0), height = uniform(0);
  const flow = attribute('channel', 'vec4'), ribbon = attribute('ribbon', 'vec2');
  const u = flow.x, reach = u.min(u.oneMinus()).mul(2);
  const bend = sin(u.mul(Math.PI)).max(0);
  const wave = clock.mul(4.81).sub(u.mul(11)).add(positionLocal.y.mul(7));
  const vort = sin(wave).mul(0.032).add(sin(wave.mul(2.45).sub(positionLocal.z.mul(13))).mul(0.016));
  const ruffle = sin(u.mul(49).add(clock.mul(8.7)).add(positionLocal.x.mul(41))).mul(0.012);
  const turn = vec3(vort.add(u.sub(0.5).mul(0.51)), height.add(vort).add(ruffle), vort.mul(2.9)).mul(bend);
  mat.positionNode = mix(a, b, u).add(positionLocal).add(turn).add(vec3(ribbon, 0));
  const phase = flow.y.sub(clock.mul(12.4)).add(reach.mul(27));
  const pulse = sin(phase).mul(0.371).add(sin(phase.mul(0.58)).mul(0.187)).add(0.559)
    .add(sin(phase.mul(5.83)).mul(0.125)).max(0.06);
  const d = abs(flow.w);
  const core = vec3(2.75, 2.27, 1.44).mul(exp(d.mul(-11.74))).mul(2.4);
  const halo = vec3(1.71, 0.622, 0.114).mul(exp(d.mul(-4.3))).mul(0.77);
  const intensity = smoothstep(-0.02, 0.081, distance.sub(reach))
    .mul(pulse).mul(power).mul(flow.z).mul(smoothstep(1, 0.59, d));
  mat.colorNode = core.add(halo).mul(intensity);
  renews(mat, float(1));
  const arcs = new THREE.Mesh(geo, mat);
  arcs.frustumCulled = false;
  arcs.renderOrder = 8;
  parent.add(arcs);
  return (t: number, left: Point, right: Point, energy: number) => {
    const launch = smooth(t, RELEASE, RELEASE + 1.13);
    const surge = smooth(t, PUSH - 0.51, PUSH - 0.03);
    const latch = smooth(t, CONTACT, PINCH - 0.12) * (1 - smooth(t, PINCH, WEIGHT));
    const hold = 0.43 * latch + 0.93 * launch;
    a.value.copy(left);
    b.value.copy(right);
    height.value = 0.318 * latch + 0.073 * launch + 0.593 * surge;
    power.value = energy * hold * (1 + 0.98 * surge);
    distance.value = 0.373 * latch + 1.13 * launch;
    arcs.visible = power.value > 0;
  };
}

export function createFlux(fx: FxScope, parent: THREE.Group, clock: F) {
  const sources = [new THREE.Vector3(), new THREE.Vector3()];
  const crown = canopy(fx, parent, clock);
  const link = bridge(fx, parent, clock);
  const fields = prominences(fx, parent, clock);
  const arcs = discharge(fx, parent, clock);
  return (time: number, limbs: Emitter[] | null, flares: THREE.Mesh[], level: number, lift: number) => {
    const intimate = smooth(time, PINCH, WEIGHT) * (1 - smooth(time, RELEASE - 0.41, RELEASE + 0.14));
    const charge = limbs ? smooth(time, CONTACT - 1.16, CONTACT + 0.02) * 0.39 + 0.61 * level : 0;
    for (let i = 0; i < 2; i++) {
      const flare = flares[i], source = sources[i];
      flare.visible = charge > 0;
      if (!limbs || !flare.visible) continue;
      parent.worldToLocal(source.copy(limbs[i].palm));
      flare.position.copy(source);
      flare.scale.setScalar((0.116 - 0.049 * intimate) * charge);
      flare.rotation.z = time * (i ? -0.77 : 0.77);
    }
    const power = limbs ? level : 0;
    crown(time, sources[0], sources[1], power, lift);
    link(time, sources[0], sources[1], power);
    fields(time, sources[0], sources[1], power, lift, intimate);
    arcs(time, sources, limbs, charge, lift, intimate);
    return charge * (0.482 - 0.087 * intimate + 0.044 * Math.cos(24 * time));
  };
}
