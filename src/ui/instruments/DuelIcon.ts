import * as THREE from 'three/webgpu';
import { attribute, vec3 } from 'three/tsl';
import { studio, type Finishes } from './finishes';
import { Assembly, rounded, slab } from './machining';
import type { Lamp, Model, ModelFrame } from './models';
import { CASTS } from './TitleLights';

const { smoothstep, smootherstep, lerp } = THREE.MathUtils;
const TAU = Math.PI * 2;
const HIT = 0.335;
const CLASH = 0.765;
const ROUND = 2.44;
const RED = '#FB210D';
const BLUE = '#084AFF';

// Cross sections from wrist to knuckles. The back rises well before the curled fingers,
// while the thumb cups the palm and rolls towards the glass (+Z).
type Cut = [x: number, bottom: number, top: number, radius: number, z?: number];
const FIST: Cut[] = [
  [-0.290, -0.110, 0.127, 0.108], [-0.253, -0.128, 0.149, 0.134],
  [-0.235, -0.129, 0.150, 0.139], [-0.210, -0.122, 0.174, 0.150],
  [-0.172, -0.119, 0.209, 0.165], [-0.129, -0.129, 0.251, 0.185],
  [-0.079, -0.151, 0.281, 0.205], [-0.023, -0.180, 0.298, 0.224],
  [ 0.034, -0.205, 0.303, 0.240], [ 0.092, -0.212, 0.299, 0.252],
  [ 0.135, -0.206, 0.286, 0.252], [ 0.177, -0.214, 0.271, 0.244],
  [ 0.216, -0.217, 0.248, 0.224], [ 0.252, -0.199, 0.221, 0.196],
  [ 0.283, -0.159, 0.176, 0.157],
  [ 0.309, -0.099, 0.111, 0.102], [ 0.320, -0.051, 0.060, 0.053],
  [ 0.324, -0.003, 0.009, 0.006],
];
const THUMB: Cut[] = [
  [-0.245, -0.130, -0.087, 0.029, 0.054], [-0.226, -0.172, -0.071, 0.054, 0.076],
  [-0.192, -0.212, -0.054, 0.074, 0.099], [-0.148, -0.248, -0.037, 0.091, 0.121],
  [-0.090, -0.284, -0.022, 0.106, 0.141], [-0.030, -0.300, -0.023, 0.116, 0.158],
  [ 0.019, -0.298, -0.038, 0.115, 0.174], [ 0.062, -0.283, -0.064, 0.101, 0.187],
  [ 0.095, -0.256, -0.101, 0.078, 0.197], [ 0.114, -0.218, -0.137, 0.045, 0.198],
  [ 0.121, -0.185, -0.169, 0.009, 0.195],
];

/** A closed padded shell. Squarer sections at the wrist keep the strap flat against the label. */
function pad(cuts: Cut[], exponent: number, sides = 24): THREE.BufferGeometry {
  const positions: number[] = [];
  const openness: number[] = [];
  const indices: number[] = [];
  const bend = (x: number) => Math.sign(x) * Math.pow(Math.abs(x), exponent);
  const shell = cuts === FIST;
  const angles = Array.from({ length: sides }, (_, j) => TAU * j / sides);
  // Extra sections just across the welt keep a rolled lip on either side of the recess.
  if (shell) angles.splice(4, 1, 0.68, 0.735, 0.79, 0.845, 0.9);
  sides = angles.length;
  cuts.forEach(([x, lo, hi, r, z = 0], i) => {
    for (let j = 0; j < sides; j++) {
      let a = angles[j];
      let radius = 1;
      let shade = 1;
      if (shell) {
        const across = Math.abs(a - 0.79);
        const end = 1 - smoothstep(x, 0.11, 0.274);
        const trough = (1 - smoothstep(across, 0, 0.056)) * end;
        const lip = (1 - smoothstep(across, 0.055, 0.11)) * end;
        a += (0.18 - 0.39 * smoothstep(x, -0.24, 0.24)) * (1 - smoothstep(across, 0.11, 0.72));
        // The extra leather gathers into short, tapered folds above the binding.
        const fold = (1 - smoothstep(x, -0.238, -0.106)) * Math.max(0, Math.cos(8 * a + 9 * x)) ** 2;
        radius += 0.018 * lip - 0.071 * trough - 0.081 * fold;
        shade -= 0.57 * trough + 0.33 * fold;
      }
      const y = lerp(lo, hi, 0.5 + 0.5 * radius * bend(Math.cos(a)));
      const depth = radius * bend(Math.sin(a));
      positions.push(x, y, z + r * depth);
      // The tucked-in palm is shielded from the key even when the cabinet's lamp is elsewhere.
      const palm = shell ? smoothstep(-y, 0.005, 0.145) * smoothstep(depth, 0, 0.7) : 0;
      openness.push(shade * (0.81 + 0.19 * Math.cos(a)) * (1 - 0.68 * palm));
      if (i > 0) {
        const k = (i - 1) * sides;
        const l = k + j;
        const h = k + (j + 1) % sides;
        indices.push(l, h, l + sides, h, h + sides, l + sides);
      }
    }
  });
  const last = (cuts.length - 1) * sides;
  for (let i = 1; i < sides - 1; i++) indices.push(0, i + 1, i, last, last + i, last + i + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('ao', new THREE.Float32BufferAttribute(openness, 1));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function leather(f: Finishes, hex: string): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    clearcoat: 0.38, clearcoatRoughness: 0.26,
  });
  const c = new THREE.Color(hex);
  const openness = attribute<'float'>('ao', 'float').clamp(0, 1);
  const pigment = vec3(c.r, c.g, c.b).mul(openness);
  m.colorNode = pigment;
  m.emissiveNode = pigment.mul(0.34);
  // The stretched crown is burnished. The gathered wrist and palm hold a much wider reflection.
  m.roughnessNode = openness.mul(-0.2).add(0.47);
  m.aoNode = openness;
  m.lightsNode = f.inner;
  m.name = 'duel-glove';
  return studio(m, 0.74);
}

// The piping, thread, binding and appliqué share a single draw per hand.
function trim(f: Finishes): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.51 });
  m.emissiveNode = attribute<'vec3'>('color', 'vec3').mul(0.43);
  m.lightsNode = f.inner;
  m.name = 'duel-trim';
  return studio(m, 0.55);
}

function glove(skin: THREE.Material, binding: THREE.Material) {
  let parts = new Assembly();
  const ivory = new THREE.Color('#FFF6E5');
  const welt = new THREE.Color('#1A1125');
  const gold = new THREE.Color('#FFBD3A').multiplyScalar(1.48);
  const sew = (g: THREE.BufferGeometry, dye: THREE.Color, x = 0, y = 0, z = 0) => {
    const colors = new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3);
    const ao = g.getAttribute('ao');
    for (let i = 0; i < colors.count; i++) {
      const light = ao ? ao.getX(i) : 1;
      colors.setXYZ(i, dye.r * light, dye.g * light, dye.b * light);
    }
    parts.add(g.setAttribute('color', colors), binding, x, y, z);
  };
  parts.add(pad(FIST, 0.89, 32), skin);
  parts.add(pad(THUMB, 0.93), skin);

  // Piping along the thumb gusset and a row of individual stitches on the curved seam.
  const seam = new THREE.CatmullRomCurve3([
    [-0.242, -0.083, 0.104], [-0.212, -0.069, 0.128], [-0.148, -0.048, 0.164],
    [-0.090, -0.035, 0.191], [-0.030, -0.039, 0.216], [0.019, -0.056, 0.236],
    [0.062, -0.081, 0.244], [0.095, -0.112, 0.242], [0.116, -0.155, 0.230],
    [0.123, -0.192, 0.181], [0.117, -0.207, 0.094],
  ].map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  sew(new THREE.TubeGeometry(seam, 24, 0.011, 7), welt);
  for (let i = 0; i < 8; i++) {
    const t = 0.062 + i * 0.093;
    const a = seam.getPointAt(t);
    const b = seam.getPointAt(t + 0.056);
    a.y -= 0.004;
    b.y += 0.004;
    sew(new THREE.TubeGeometry(new THREE.LineCurve3(a, b), 1, 0.0061, 5), ivory, 0, 0.002, 0.011);
  }

  const palm = new THREE.Group();
  parts.into(palm, CASTS);
  parts = new Assembly();

  // A padded ivory cuff, narrowed at the wrist, with a folded hem around the dark lining.
  sew(pad([
    [-0.435, -0.152, 0.152, 0.132], [-0.423, -0.170, 0.170, 0.155],
    [-0.398, -0.176, 0.176, 0.164], [-0.343, -0.175, 0.175, 0.166],
    [-0.287, -0.165, 0.165, 0.157], [-0.265, -0.155, 0.155, 0.146],
    [-0.250, -0.139, 0.139, 0.129],
  ], 0.55), ivory);
  parts.add(pad([
    [-0.442, -0.123, 0.123, 0.110], [-0.455, -0.132, 0.132, 0.121],
    [-0.458, -0.162, 0.162, 0.151], [-0.449, -0.176, 0.176, 0.166],
    [-0.432, -0.178, 0.178, 0.167], [-0.423, -0.164, 0.164, 0.151],
  ], 0.59), skin);
  sew(pad([
    [-0.445, -0.129, 0.129, 0.117], [-0.437, -0.126, 0.126, 0.114],
  ], 0.59), welt);
  sew(pad([
    [-0.269, -0.153, 0.153, 0.146], [-0.263, -0.166, 0.166, 0.157],
    [-0.249, -0.166, 0.166, 0.157], [-0.242, -0.147, 0.147, 0.136],
  ], 0.61), welt);

  // A raised gold V in the patch. Its wide arms survive the smaller in-cabinet projection.
  sew(slab(rounded(0.122, 0.195, 0.025), 0.037, 0.010, { segs: 3 }), welt, -0.345, 0, 0.175);
  const v = new THREE.Shape();
  v.moveTo(0.04, -0.069);
  v.lineTo(0.04, -0.034);
  v.lineTo(-0.015, 0);
  v.lineTo(0.04, 0.034);
  v.lineTo(0.04, 0.069);
  v.lineTo(-0.042, 0.017);
  v.lineTo(-0.042, -0.017);
  v.closePath();
  sew(new THREE.ExtrudeGeometry(v, { depth: 0.009, bevelSize: 0.003, bevelThickness: 0.003, bevelSegments: 1 }), gold, -0.345, 0, 0.174);
  const strap = new THREE.Group();
  parts.into(strap, CASTS);
  const wrist = new THREE.Group();
  wrist.add(strap);
  wrist.position.x = -0.247;
  strap.position.x = 0.247;
  const hand = new THREE.Group();
  hand.add(palm, wrist);
  return Object.assign(hand, { palm, wrist });
}

/** A hot white centre cut into an uneven orange star, with gold splinters flying free. */
function burst(): THREE.Mesh {
  const pos: number[] = [];
  const rgb: number[] = [];
  const radii = [0.23, 0.38, 0.19, 0.27, 0.34, 0.19, 0.4, 0.23, 0.33];
  for (const [k, z, r, g, b] of [[1, 0, 3, 0.53, 0.03], [0.74, 0.004, 5, 3.9, 1.6]]) {
    const point = (i: number) => {
      const a = i * Math.PI / radii.length + 0.12;
      const d = (i % 2 ? 0.1 : radii[(i / 2) % radii.length]!) * k;
      return [Math.cos(a) * d, Math.sin(a) * d, z];
    };
    for (let i = 0; i < radii.length * 2; i++) {
      pos.push(0, 0, z, ...point(i), ...point(i + 1));
      rgb.push(r, g, b, r, g, b, r, g, b);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(rgb, 3));
  return new THREE.Mesh(geo, new THREE.MeshBasicNodeMaterial({ vertexColors: true, fog: false }));
}

/** A pair of tapered speed strokes. The long one curls from behind the cuff over the knuckles. */
function sweep(hex: string) {
  const positions: number[] = [];
  const colors: number[] = [];
  const triangles: number[] = [];
  const dye = new THREE.Color(hex).multiplyScalar(3.2);
  for (const [radius, start, span, width] of [[0.347, -0.96, 2.49, 0.031], [0.399, -0.54, 1.5, 0.013]]) {
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const a = start + span * u;
      const k = positions.length / 3;
      const half = width * Math.sin(Math.PI * u) * (0.32 + u);
      for (const r of [radius - half, radius + half]) {
        positions.push(r * Math.cos(a), r * Math.sin(a), -0.14 + 0.34 * u);
      }
      colors.push(dye.r, dye.g, dye.b, 3.3, 2.8, 2.1);
      if (i) triangles.push(k - 2, k - 1, k, k, k - 1, k + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setIndex(triangles);
  const m = new THREE.MeshBasicNodeMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  m.forceSinglePass = true;
  return new THREE.Mesh(g, m);
}

function pulse(t: number, start: number, peak: number, end: number): number {
  return smootherstep(t, start, peak) * (1 - smootherstep(t, peak, end));
}

// Two broken arcs continue to expand as the white flash contracts.
function shockwave() {
  const positions: number[] = [];
  const index: number[] = [];
  for (const start of [0.18, 1.46, 3.32, 4.6]) {
    for (let j = 0; j <= 18; j++) {
      const t = j / 18;
      const a = start + (start % Math.PI < 1 ? 1.2 : 1.61) * t;
      const r = 1 - 0.083 * Math.sin(Math.PI * t);
      const x = Math.cos(a), y = Math.sin(a);
      const k = positions.length / 3;
      if (j) index.push(k - 2, k, k - 1, k - 1, k, k + 1);
      positions.push(x, y, 0, r * x, r * y, 0);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  const m = new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(3, 1.85, 0.55), transparent: true, depthWrite: false, fog: false });
  return new THREE.Mesh(g, m);
}

export class DuelIcon implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[];
  private readonly pair: ReturnType<typeof glove>[];
  private readonly trails = [sweep(RED), sweep(BLUE)];
  private readonly star = burst();
  private readonly ring = shockwave();
  private readonly sparks = new THREE.InstancedMesh(
    new THREE.OctahedronGeometry(1), new THREE.MeshBasicNodeMaterial({ color: new THREE.Color(3, 1.65, 0.38), fog: false }), 12,
  );
  private readonly splinter = new THREE.Object3D();
  private readonly restScale = new THREE.Vector3();
  private time = -0.62;
  private clock = 0;
  private focused = false;

  constructor(f: Finishes, lamps: [THREE.PointLight, THREE.PointLight]) {
    const binding = trim(f);
    this.pair = [RED, BLUE].map((color) => glove(leather(f, color), binding));
    this.lamps = lamps.map((light, i) => {
      light.color.set(i ? '#BEDCFF' : '#FFD2AB');
      return { light, at: new THREE.Vector3(i ? 0.28 : -0.28, 0.48, -0.012), power: 0.1 };
    });
    this.star.position.set(0, 0.124, -0.072);
    this.sparks.frustumCulled = false;
    this.group.add(...this.pair, ...this.trails, this.star, this.ring, this.sparks);
    this.step({ dt: 0, hot: 0, awake: 0, press: 0, look: null, pop: 0, age: 0 });
  }

  step({ dt, hot, awake, press, pop, age }: ModelFrame): void {
    const focused = hot > 0.08 || press > 0.1;
    if (focused && !this.focused && this.time < 0) this.time = 0;
    this.focused = focused;
    this.clock += dt;
    this.time += dt * (this.time < 0 ? 0.8 + awake * 0.45 + hot * 1.8 : 1 + hot * 0.2);
    if (this.time > 0.92) this.time -= 2.85;

    // The wrists cock back first. The pads compress against one another, then overshoot on their return.
    const t = dt > 0 ? this.time : -1;
    const strike = smootherstep(t, 0.21, HIT);
    const wind = smootherstep(t, 0, 0.21) * (1 - strike);
    const contact = strike * (1 - smootherstep(t, HIT + 0.055, 0.59));
    const recoil = smootherstep(t, 0.42, 0.59) * (1 - smootherstep(t, 0.59, 0.92));
    const squash = smoothstep(t, HIT - 0.015, HIT + 0.025) * (1 - smoothstep(t, HIT + 0.025, HIT + 0.093));
    const distance = 0.341 + 0.069 * wind - 0.033 * contact + 0.046 * recoil - 0.013 * squash;
    const angle = 0.97 + 0.28 * wind - 0.11 * contact + 0.21 * recoil;
    const lift = 0.05 - 0.04 * wind + 0.016 * contact - 0.026 * recoil;
    const since = t - HIT;
    const flash = since < 0 ? 0 : Math.exp(-since * 18);
    for (let i = 0; i < this.pair.length; i++) {
      const s = i ? 1 : -1;
      const hand = this.pair[i]!;
      const bob = dt > 0 ? Math.sin(this.clock * 3.6 + s) * (1 - contact) : 0;
      hand.wrist.rotation.set(0, 0, 0);
      hand.palm.scale.setScalar(1);
      hand.palm.position.x = 0;
      hand.position.set(s * distance, lift + 0.018 * bob, -0.39 + 0.038 * contact - 0.045 * press);
      hand.scale.set(-s * (1 - 0.096 * squash), 1 + 0.04 * squash, 1 + 0.055 * squash);
      hand.rotation.set(0.04 * bob, 0, -s * (angle + 0.022 * bob));
      this.lamps[i]!.power = 0.11 + 0.055 * awake + 0.072 * hot + 0.42 * flash;
    }
    // Keep the cabinet animation running underneath, so an exit can blend back at any point in the bout.
    const beat = age % ROUND;
    if (pop > 0) this.combination(beat, pop, press, Math.floor(age / ROUND) % 2);
    else for (const trail of this.trails) trail.visible = false;
    const hit = beat - CLASH;
    if (pop > 0 && hit >= 0 && hit < 0.43) this.impact(hit, false, pop, pop);
    else this.impact(since, dt === 0, 1 - pop, 0);
  }

  private combination(beat: number, pop: number, press: number, lead: number): void {
    // Alternate the lead every round. A short feint draws the other glove forward for a longer hook.
    const first = pulse(beat, 0.055, 0.218, 0.4);
    const answer = pulse(beat, 0.258, 0.435, 0.602);
    const hit = beat - CLASH;
    const crush = pulse(hit, -0.018, 0.049, 0.164);
    const glow = hit < 0 ? 0 : Math.exp(-16 * hit);
    for (let i = 0; i < this.pair.length; i++) {
      const hand = this.pair[i]!;
      const s = i ? 1 : -1;
      const leading = i === lead;
      const jab = leading ? first : answer;
      const guard = leading ? answer : first;
      const load = pulse(beat, leading ? 0.452 : 0.51, leading ? 0.604 : 0.64, CLASH);
      const clash = smootherstep(beat, leading ? 0.596 : 0.636, CLASH)
        * (1 - smootherstep(hit, 0.082, 0.24));
      const kick = pulse(hit, 0.099, leading ? 0.238 : 0.29, leading ? 0.544 : 0.68);
      const back = Math.max(load, kick, 0.86 * guard);
      const settle = Math.max(0, hit - (leading ? 0.22 : 0.27));
      const spring = Math.sin(settle * 19) * Math.exp(-settle * 4.8);
      const bounce = (1 - Math.max(back, jab, clash)) * Math.sin(TAU * beat * 2 / ROUND);
      const offset = 0.328 - (leading ? 0.094 : 0.126) * jab + 0.065 * back - 0.027 * clash - 0.042 * crush;
      const lift = 0.062 + (leading ? 0.063 : 0.043) * jab - 0.037 * back
        - 0.027 * clash + s * 0.036 * bounce + 0.049 * spring;
      const depth = -0.315 + 0.217 * jab - 0.126 * back + 0.114 * clash + s * 0.045 * bounce - 0.05 * press;
      const roll = 1.03 + 0.234 * back - 0.215 * clash + (leading ? 0.193 : -0.22) * jab
        + s * 0.07 * bounce + 0.185 * spring;
      hand.position.set(lerp(hand.position.x, s * offset, pop), lerp(hand.position.y, lift, pop), lerp(hand.position.z, depth, pop));
      hand.rotation.set(
        lerp(hand.rotation.x, 0.35 * jab - 0.11 * back + 0.09 * bounce + 0.18 * spring, pop),
        s * (0.32 * jab - 0.156 * guard) * pop,
        lerp(hand.rotation.z, -s * roll, pop),
      );
      hand.scale.lerp(this.restScale.set(-s, 1, 1), pop);
      // Anchor the foam at the seam. The crown flattens and bulges while the cuff stays rigid.
      const rebound = pulse(hit, 0.105, 0.194, 0.34);
      const squeeze = (0.214 * crush - 0.083 * rebound - 0.054 * jab + 0.038 * load) * pop;
      hand.palm.scale.set(1 - squeeze, 1 + 0.295 * squeeze, 1 + 0.794 * squeeze);
      hand.palm.position.x = -0.247 * squeeze;
      const snap = pulse(hit, 0.021, 0.099, 0.255);
      hand.wrist.rotation.set(0, pop * (0.28 * jab - 0.17 * kick),
        pop * (0.24 * jab - 0.17 * back + 0.30 * clash - 0.25 * snap - 0.23 * spring));
      const lamp = this.lamps[i]!;
      lamp.power = lerp(lamp.power, 0.17 + 0.08 * jab + 0.58 * glow, pop);

      const arc = this.trails[i]!;
      const strength = jab + 0.75 * clash;
      arc.visible = strength * pop > 0.01;
      if (!arc.visible) continue;
      arc.material.opacity = pop * strength;
      arc.scale.set(s * Math.min(1, (0.75 - offset) / 0.415), 0.86, 1);
      arc.position.set(s * offset, lift, depth);
      arc.rotation.z = s * (-0.63 + 1.28 * strength);
    }
  }

  private impact(age: number, calm: boolean, weight: number, pop: number): void {
    this.ring.visible = pop > 0 && age >= 0.029 && age < 0.334;
    if (this.ring.visible) {
      const progress = (age - 0.029) / 0.305;
      const radius = 0.114 + 0.485 * (1 - (1 - progress) ** 3);
      this.ring.position.set(0, 0.066, 0.179);
      this.ring.scale.set(radius, 0.651 * radius, 1);
      this.ring.rotation.set(0, 0, 0.13 * progress);
      this.ring.material.opacity = pop * 0.89 * (1 - smoothstep(progress, 0.15, 1));
    }
    this.star.visible = calm || (weight > 0 && age >= 0 && age < 0.23);
    this.sparks.visible = !calm && weight > 0 && age >= 0 && age < 0.43;
    if (this.star.visible) {
      const size = calm ? 0.39 : lerp(0.7, 1, smoothstep(age, 0, 0.044)) * (1 - smootherstep(age, 0.046, 0.23));
      this.star.position.set(0, 0.124 - 0.044 * pop, -0.072 + 0.224 * pop);
      const flare = size * weight * (1 + 0.13 * pop);
      this.star.scale.set(flare * (1 + pop * 0.13), flare * (1 - pop * 0.14), flare);
      this.star.rotation.z = calm ? 0 : age * (1.3 + 2.2 * pop);
    }
    if (!this.sparks.visible) return;
    const k = age / 0.43;
    const p = this.splinter;
    for (let i = 0; i < this.sparks.count; i++) {
      const a = (i + 0.26 + 0.13 * Math.sin(i * 7)) * TAU / this.sparks.count;
      const d = 0.07 + (0.32 + 0.23 * (i % 3) / 2) * (1 - (1 - k) ** 3);
      p.position.set(
        d * Math.cos(a),
        0.124 - 0.044 * pop + (d * Math.sin(a) - 0.23 * k * k) * (1 - 0.36 * pop),
        -0.08 + pop * (0.22 + 0.073 * k * Math.sin(i)),
      );
      p.rotation.z = a - 0.65 * k * k * Math.cos(a);
      p.scale.set(0.085, 0.022, 0.012).multiplyScalar((1 - k) * weight);
      p.updateMatrix();
      this.sparks.setMatrixAt(i, p.matrix);
    }
    this.sparks.instanceMatrix.needsUpdate = true;
  }
}
