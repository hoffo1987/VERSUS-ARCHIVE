import * as THREE from 'three/webgpu';
import { color, frontFacing, normalView, positionGeometry, positionViewDirection, reflect, select, smoothstep, texture, uniform, uv, vec2, vec3 } from 'three/tsl';
import { studio, type Finishes } from './finishes';
import { Assembly, rounded, slab } from './machining';
import { Glints, type Lamp, type Model, type ModelFrame } from './models';
import { CASTS } from './TitleLights';

/** An illustrated rule book. The two sides of the spread share a gutter and
 * the turning leaf curls through the depth of the window, pivoting on the same seam. */
const W = 0.565;
const H = 0.707;
const STRIPS = 24;
const arcLength = W / STRIPS;
// The paper rises steeply from the spine, rolls over the sewing and
// relaxes towards the fore edge. Use the same arc for every signature.
const slopes = Array.from({ length: STRIPS }, (_, i) => {
  const u = (i + 0.5) / STRIPS;
  return 1.19 * Math.exp(-3.8 * u) - 0.25 + 0.16 * u ** 8;
});
const curve = [new THREE.Vector2()];
for (const a of slopes) {
  const last = curve[curve.length - 1];
  curve.push(new THREE.Vector2(last.x + arcLength * Math.cos(a), last.y + arcLength * Math.sin(a)));
}

/** A continuous curved top and a set of thin volumes along the three cut edges. */
function signature(side: number, layer: number): THREE.BufferGeometry {
  const sheet = layer === 0;
  const g = sheet
    ? new THREE.PlaneGeometry(1, H, STRIPS, 1)
    : new THREE.BoxGeometry(1, H + 0.009 * layer, 0.029, STRIPS, 1, 1);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const u = 0.5 + side * p.getX(i);
    const pt = curve[Math.round(u * STRIPS)];
    p.setX(i, side * (pt.x + 0.006 * layer * u));
    p.setZ(i, pt.y * (1 - 0.22 * layer) + p.getZ(i) - (sheet ? 0 : layer * 0.028 - 0.011));
  }
  g.computeVertexNormals();
  return g;
}

/** Fold a silk bookmark over the deckled lower edge, splitting its tip into two tails. */
function bookmark(): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(1, 1, 8, 14);
  const pos = g.getAttribute('position');
  const st = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) {
    const u = st.getX(i) - 0.5;
    const t = 1 - st.getY(i);
    const over = THREE.MathUtils.smoothstep(t, 0.41, 1);
    const x = -0.159 + u * 0.125 - 0.024 * t;
    const d = -x * STRIPS / W;
    const height = THREE.MathUtils.lerp(curve[Math.floor(d)].y, curve[Math.ceil(d)].y, d % 1);
    pos.setXYZ(i, x, -0.218 - 0.281 * t + 0.056 * (1 - 2 * Math.abs(u)) * t ** 5,
      height + 0.016 + 0.008 * Math.cos(7 * u + 2 * t) - 0.14 * over);
  }
  g.computeVertexNormals();
  return g;
}

function page(f: Finishes, right: boolean, shade: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const paper = document.createElement('canvas');
  paper.width = 224;
  paper.height = 280;
  const g = paper.getContext('2d')!;
  const wash = g.createLinearGradient(0, 0, 224, 0);
  wash.addColorStop(0, right ? '#996133' : '#F6D492');
  wash.addColorStop(0.23, '#FFF1B9');
  wash.addColorStop(0.73, '#FFFAE3');
  wash.addColorStop(1, right ? '#FFD699' : '#AA6E44');
  g.fillStyle = wash;
  g.fillRect(0, 0, 224, 280);
  g.lineWidth = 5;
  g.strokeStyle = '#BD7B2A';
  g.strokeRect(13, 13, 198, 254);
  // Illuminated corners and a small rubric. Leave a broad unprinted field
  // between the rules and the ink so the mark survives minification.
  g.fillStyle = '#9F3018';
  for (const x of [15, 209]) for (const y of [15, 265]) {
    g.save();
    g.translate(x, y);
    g.rotate(Math.PI / 4);
    g.fillRect(-8, -8, 16, 16);
    g.restore();
  }
  if (right) {
    // A broad ink stroke instead of a font glyph, readable even on the smallest key.
    g.strokeStyle = '#0A4164';
    g.lineWidth = 33;
    g.lineCap = 'round';
    g.beginPath();
    g.moveTo(67, 103);
    g.bezierCurveTo(69, 35, 182, 38, 163, 106);
    g.bezierCurveTo(155, 136, 114, 131, 114, 170);
    g.stroke();
    g.fillStyle = '#E53D20';
    g.beginPath();
    g.arc(114, 218, 19, 0, 2 * Math.PI);
    g.fill();
  } else {
    g.fillStyle = '#A81224';
    g.beginPath();
    g.moveTo(32, 38);
    g.lineTo(117, 38);
    g.lineTo(117, 88);
    g.quadraticCurveTo(117, 117, 75, 135);
    g.quadraticCurveTo(32, 117, 32, 88);
    g.fill();
    g.fillStyle = '#FFDC72';
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const t = Math.PI * i / 5;
      const r = i % 2 ? 13 : 33;
      g.lineTo(75 + r * Math.sin(t), 83 - r * Math.cos(t));
    }
    g.fill();
    for (const [x, y, w, h] of [[130, 45, 54, 14], [130, 77, 54, 10], [130, 105, 38, 10],
      [34, 151, 148, 13], [34, 182, 152, 11], [34, 212, 119, 11]]) {
      g.fillStyle = y === 45 ? '#AC5020' : '#2F3543';
      g.fillRect(x, y, w, h);
    }
  }
  const map = new THREE.CanvasTexture(paper);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const mat = new THREE.MeshStandardNodeMaterial({
    map, color: '#A8A099', emissiveMap: map, emissive: '#F6F1DF', emissiveIntensity: 0.66,
    roughness: 0.85, side: THREE.DoubleSide,
  });
  // The foot of the prize casts a soft contact shadow across both halves of
  // the spread. Darken the ink and the illuminated paper together.
  const across = (right ? uv().x : uv().x.oneMinus()).mul(W);
  const distance = vec2(across, uv().y.sub(0.43).mul(H * 1.3)).length();
  const contact = smoothstep(0.08, 0.245, distance).oneMinus().mul(shade).oneMinus();
  const ink = texture(map).rgb.mul(contact);
  mat.colorNode = ink.mul(color(mat.color));
  mat.emissiveNode = ink.mul(color(mat.emissive)).mul(mat.emissiveIntensity);
  mat.lightsNode = f.inner;
  return studio(mat, 0.42);
}

/** The same high and low reflections run around the fluted bowl, lip and
 * handles. Narrow strip lights reflected by the metal keep the silhouette
 * of the engraving legible as the miniature rotates away from the lamp. */
function gold(f: Finishes): THREE.MeshPhysicalNodeMaterial {
  const m = new THREE.MeshPhysicalNodeMaterial({
    color: '#FFD77A', metalness: 0.91, roughness: 0.23, clearcoat: 0.26,
  });
  const ray = reflect(positionViewDirection.negate(), normalView);
  const strip = ray.x.add(ray.y.mul(0.23));
  const key = smoothstep(0.025, 0.21, strip.add(0.55).abs()).oneMinus();
  const rim = smoothstep(0.01, 0.12, strip.sub(0.81).abs()).oneMinus();
  const bright = smoothstep(-0.74, 0.63, ray.y).mul(0.6).add(smoothstep(0.32, 0.71, strip).mul(0.37));
  m.emissiveNode = vec3(0.087, 0.019, 0.002).add(vec3(0.94, 0.34, 0.018).mul(bright))
    .add(vec3(1.46, 0.91, 0.26).mul(key.add(rim)));
  m.lightsNode = f.inner;
  return studio(m, 0.85);
}

function prize(f: Finishes, gilt: THREE.Material, garnet: THREE.Material): THREE.Group {
  const cup = new THREE.Group();
  const parts = new Assembly();
  const lathe = (points: [number, number][], n = 36) => new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)), n,
  );
  // Lacquered, stepped plinth with a nameplate and a turned baluster stem.
  parts.add(lathe([[0, 0], [0.163, 0], [0.163, 0.018], [0.145, 0.025], [0.145, 0.071],
    [0.133, 0.087], [0, 0.087]], 8).rotateY(Math.PI / 8), f.graphite);
  for (const [radius, y] of [[0.164, 0.013], [0.143, 0.079]]) {
    parts.add(new THREE.CylinderGeometry(radius, radius, 0.015, 8).rotateY(Math.PI / 8), gilt, 0, y);
  }
  parts.add(slab(rounded(0.094, 0.031, 0.005), 0.01, 0.003), gilt, 0, 0.046, 0.139);
  parts.add(lathe([[0.116, 0.08], [0.12, 0.101], [0.079, 0.116], [0.04, 0.144], [0.032, 0.201],
    [0.058, 0.216], [0.058, 0.231], [0.045, 0.241], [0.078, 0.266], [0.081, 0.29]]), gilt);
  parts.add(new THREE.SphereGeometry(0.046, 14, 8).scale(1, 0.68, 1), garnet, 0, 0.176);

  // Hollow bowl with sixteen shallow repoussé flutes fading into the upper band.
  const bowl = lathe([[0.006, 0.258], [0.077, 0.265], [0.128, 0.283], [0.169, 0.316],
    [0.194, 0.36], [0.209, 0.425], [0.218, 0.517], [0.233, 0.565],
    [0.249, 0.583], [0.25, 0.603], [0.239, 0.61], [0.222, 0.602],
    [0.216, 0.579], [0.186, 0.476], [0.156, 0.375], [0.099, 0.322], [0, 0.306]], 96);
  const p = bowl.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    if (y >= 0.517 || Math.hypot(p.getX(i), p.getZ(i)) < 0.165) continue;
    const k = 1 + 0.042 * Math.sin(Math.atan2(p.getX(i), p.getZ(i)) * 16) * Math.sin((y - 0.26) * 12);
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  bowl.computeVertexNormals();
  parts.add(bowl, gilt);
  parts.add(new THREE.CylinderGeometry(0.241, 0.228, 0.036, 36, 1, true), garnet, 0, 0.547);
  for (const [r, h] of [[0.222, 0.523], [0.234, 0.57], [0.078, 0.263]]) {
    parts.add(new THREE.TorusGeometry(r, 0.011, 6, 32).rotateX(Math.PI / 2), gilt, 0, h);
  }
  // Scrolled handles return into the flutes below the medal.
  for (const s of [-1, 1]) {
    const scroll = new THREE.CatmullRomCurve3([
      [0.155, 0.31], [0.251, 0.337], [0.341, 0.414], [0.39, 0.546],
      [0.363, 0.598], [0.309, 0.593], [0.267, 0.548], [0.218, 0.537],
    ].map(([x, y]) => new THREE.Vector3(s * x, y, 0)));
    parts.add(new THREE.TubeGeometry(scroll, 28, 0.024, 10), gilt);
    parts.add(new THREE.SphereGeometry(0.033, 12, 8), gilt, s * 0.304, 0.586);
    parts.add(new THREE.SphereGeometry(0.037, 12, 8), gilt, s * 0.232, 0.541);
  }

  // Raised five-point star on a cabochon, set into the front of the bowl.
  const medal = (g: THREE.BufferGeometry, mat: THREE.Material) =>
    parts.add(g.rotateX(0.152), mat, 0, 0.421, 0.209);
  medal(new THREE.TorusGeometry(0.109, 0.015, 8, 28), gilt);
  medal(new THREE.SphereGeometry(0.112, 24, 12).scale(1, 1, 0.29), garnet);
  const star = new THREE.Shape();
  star.moveTo(0, 0.082);
  for (let i = 1; i < 10; i++) {
    const r = i % 2 ? 0.038 : 0.082;
    star.lineTo(r * Math.sin(i * Math.PI / 5), r * Math.cos(i * Math.PI / 5));
  }
  star.closePath();
  medal(new THREE.ExtrudeGeometry(star, { depth: 0.016, bevelThickness: 0.006, bevelSize: 0.005, bevelSegments: 2 }).translate(0, 0, 0.025), gilt);
  parts.into(cup, CASTS, 2);
  return cup;
}

/** Two gilded sprays spring from the gutter. Each leaf pivots around
 * its petiole, with the ones near the tip unfurling last. */
class Laurels extends THREE.Group {
  private readonly blades: THREE.InstancedMesh;
  private readonly buds: { origin: THREE.Vector3; angle: number; height: number; side: number; split: number }[] = [];
  private readonly pose = new THREE.Object3D();

  constructor(gilt: THREE.Material) {
    super();
    const stems = new Assembly();
    for (const side of [-1, 1]) {
      const stem = new THREE.CubicBezierCurve3(
        new THREE.Vector3(side * 0.102, 0.054, -0.02), new THREE.Vector3(side * 0.392, 0.146, -0.048),
        new THREE.Vector3(side * 0.544, 0.242, -0.086), new THREE.Vector3(side * 0.519, 0.46, -0.11),
      );
      stems.add(new THREE.TubeGeometry(stem, 18, 0.011, 6), gilt);
      for (let i = 0; i < 9; i++) {
        const height = 0.27 + 0.09 * i;
        const tangent = stem.getTangentAt(height);
        const angle = Math.atan2(-tangent.x, tangent.y);
        const split = i === 8 ? 0 : (i % 2 ? 0.72 : -0.7);
        this.buds.push({ origin: stem.getPointAt(height), angle, height, side, split });
      }
    }
    stems.into(this, false);

    // Taper both ends of a lenticular blade and fold its faces along a raised midrib.
    const leaf = new THREE.SphereGeometry(1, 8, 8);
    const p = leaf.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      p.setXYZ(i, x * 0.039 * (1 - 0.67 * y * y), (1 + y) * 0.081,
        0.015 * z + 0.023 * (1 - Math.abs(x) - y * y) + 0.012 * y);
    }
    leaf.computeVertexNormals();
    this.blades = new THREE.InstancedMesh(leaf, gilt, this.buds.length);
    this.blades.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.blades.frustumCulled = false;
    this.add(this.blades);
    this.visible = false;
  }

  open(age: number, pop: number, foot: THREE.Vector3): void {
    const growth = pop * THREE.MathUtils.smootherstep(age, 0.43, 0.82);
    this.visible = growth > 0.005;
    if (!this.visible) return;
    this.position.copy(foot);
    this.scale.set(growth, growth * (0.95 + 0.05 * Math.sin(age * 3.2)), growth);
    this.rotation.y = Math.sin(age * 2.8) * 0.11;
    const pose = this.pose;
    for (let i = 0; i < this.buds.length; i++) {
      const { origin, height, angle, side, split } = this.buds[i];
      const start = 0.41 + 0.293 * height + 0.026 * side;
      const t = THREE.MathUtils.smootherstep(age, start, start + 0.236);
      const bloom = t + 0.19 * Math.sin(Math.PI * t);
      const flutter = Math.sin(4.4 * age - 6 * height + 0.4 * side);
      pose.position.copy(origin);
      pose.rotation.set(0.13 * flutter, side * (0.32 * flutter + (1 - t) * 1.28),
        angle + side * (split * bloom + 0.061 * flutter), 'ZXY');
      pose.scale.setScalar(Math.max(0.001, bloom * (1.14 - 0.22 * height)));
      pose.updateMatrix();
      this.blades.setMatrixAt(i, pose.matrix);
    }
    this.blades.instanceMatrix.needsUpdate = true;
  }
}

export class ManualIcon implements Model {
  readonly group = new THREE.Group();
  readonly lamps: Lamp[] = [];
  private readonly book = new THREE.Group();
  private readonly leaves: THREE.Mesh<THREE.PlaneGeometry>[] = [];
  private readonly laurels: Laurels;
  private readonly flutter = uniform(new THREE.Vector2());
  private readonly glints: Glints;
  private readonly trophy: THREE.Group;
  private readonly sparkle: Glints;
  private readonly shade = uniform(0);
  private clock = 0;
  private progress = -1;
  private reading = false;

  constructor(f: Finishes) {
    this.group.add(this.book);
    const cover = studio(new THREE.MeshPhysicalNodeMaterial({
      color: '#088370', emissive: '#02514D', roughness: 0.37, clearcoat: 0.42, metalness: 0.25,
    }), 0.61);
    const leafEdge = new THREE.MeshStandardNodeMaterial({ color: '#FFE7AC', emissive: '#A97E4A', roughness: 0.79 });
    const foil = new THREE.MeshStandardNodeMaterial({ color: '#A15D18', emissive: '#64300B', metalness: 0.4 });
    const silk = new THREE.MeshStandardNodeMaterial({ color: '#DF0D24', emissive: '#9B0011', side: THREE.DoubleSide });
    const hem = smoothstep(0.032, 0.09, uv().x.sub(0.5).abs().sub(0.39).abs()).oneMinus();
    silk.emissiveNode = vec3(0.35, 0.001, 0.012).add(vec3(0.52, 0.29, 0.058).mul(hem));
    const loose = smoothstep(0.42, 1, uv().y.oneMinus());
    silk.positionNode = positionGeometry.add(vec3(this.flutter.x, this.flutter.y.mul(0.32), this.flutter.y).mul(loose));
    for (const m of [cover, leafEdge, foil, silk]) m.lightsNode = f.inner;
    const gilt = gold(f);
    const garnet = studio(new THREE.MeshPhysicalNodeMaterial({
      color: '#B20820', emissive: '#69001C', metalness: 0.23, roughness: 0.19, clearcoat: 0.52,
    }), 0.65);
    garnet.lightsNode = f.inner;
    const binding = new Assembly();
    const recto = page(f, true, this.shade);
    const verso = page(f, false, this.shade);
    for (const sign of [-1, 1]) {
      // Leather boards beneath a gilded fillet, with folded metal corner guards.
      binding.add(slab(rounded(0.674, 0.857, 0.051), 0.061, 0.024), cover, sign * 0.318, 0, -0.115);
      binding.add(slab(rounded(0.624, 0.79, 0.029), 0.022, 0.01), gilt, sign * 0.312, 0, -0.103);
      for (const dir of [-1, 1]) {
        binding.add(slab(rounded(0.112, 0.116, 0.027), 0.06, 0.011), gilt, 0.598 * sign, dir * 0.368, -0.096);
        binding.add(slab(rounded(0.052, 0.052, 0.007), 0.02, 0.008), garnet, 0.612 * sign, dir * 0.389, -0.087, Math.PI / 4);
      }
      for (let j = 1; j <= 4; j++) binding.add(signature(sign, j), j % 2 ? leafEdge : foil);
      binding.add(signature(sign, 0), sign > 0 ? recto : verso);
    }
    // A round, banded spine continues all the way around the binding.
    binding.add(new THREE.CylinderGeometry(0.071, 0.071, 0.85, 16), cover, 0, 0, -0.081);
    for (const y of [-0.411, -0.338, 0.338, 0.411]) {
      binding.add(new THREE.CylinderGeometry(0.076, 0.076, 0.028, 16), gilt, 0, y, -0.081);
    }
    this.book.add(new THREE.Mesh(bookmark(), silk));
    binding.into(this.book, CASTS, 2);
    // Both sides meet their resting page exactly, including the print along the fold.
    const print = select(frontFacing, texture(recto.map!), texture(verso.map!, vec2(uv().x.oneMinus(), uv().y))).rgb;
    const paper = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, side: THREE.DoubleSide });
    paper.colorNode = print.mul(color(recto.color));
    paper.emissiveNode = print.mul(color(recto.emissive)).mul(recto.emissiveIntensity);
    paper.lightsNode = f.inner;
    const ink = studio(paper, 0.42);
    for (let i = 0; i < 3; i++) {
      const leaf = new THREE.Mesh(new THREE.PlaneGeometry(W, H, STRIPS, 6), ink);
      leaf.layers.enable(CASTS);
      leaf.castShadow = true;
      leaf.frustumCulled = false;
      leaf.visible = false;
      this.book.add(leaf);
      this.leaves.push(leaf);
    }
    this.laurels = new Laurels(gilt);
    this.group.add(this.laurels);
    this.glints = new Glints(this.book, [[0.59, 0.349, -0.024], [-0.584, 0.351, -0.024], [-0.582, -0.359, -0.024]]);
    this.trophy = prize(f, gilt, garnet);
    this.trophy.visible = false;
    this.group.add(this.trophy);
    this.sparkle = new Glints(this.trophy, [[-0.232, 0.57, 0.095], [0.273, 0.538, 0.086], [0.102, 0.108, 0.13]]);
  }

  step({ dt, hot, awake, press, pop, age }: ModelFrame): void {
    this.clock += dt;
    if (hot > 0.18 && !this.reading && this.progress < 0) this.progress = 0;
    this.reading = hot > 0.18;
    // Finish turning the page before anything unfolds out of the gutter.
    this.progress += dt * (this.progress < 0 ? (0.41 + 0.28 * awake + 1.65 * hot) * (1 - pop) : 1.13 + 0.53 * hot + 3.8 * pop);
    if (this.progress >= 1) this.progress = -1.5;
    const unfold = pop * THREE.MathUtils.smootherstep(age, 0.13, 0.46);
    const riffle = pop * Math.sin(Math.PI * THREE.MathUtils.smoothstep(age, 0, 0.43));
    const settle = Math.max(0, age - 0.57);
    const rebound = unfold * Math.sin(17 * settle) * Math.exp(-5 * settle);
    this.flutter.value.set(0.046 * riffle + 0.031 * unfold * Math.sin(5.5 * age),
      0.096 * riffle - 0.072 * rebound + 0.021 * unfold * Math.sin(6.7 * age));
    this.book.position.set(0, 0.018 + 0.012 * Math.sin(this.clock * 2.4) - 0.032 * press - 0.259 * unfold - 0.035 * rebound, -0.635);
    this.book.rotation.set(-0.269 + 0.13 * hot - 0.796 * unfold - 0.068 * rebound,
      0.17 * Math.sin(1.33 * this.clock), -0.077 + 0.053 * hot + 0.094 * riffle - 0.056 * rebound);
    const lift = pop * THREE.MathUtils.smootherstep(age, 0.34, 0.658);
    this.shade.value = 0.76 * lift * lift;
    this.trophy.visible = lift > 0.002;
    if (this.trophy.visible) {
      const bounce = pop * Math.sin(Math.PI * THREE.MathUtils.smoothstep(age, 0.46, 0.82));
      this.trophy.position.set(0, -0.049, 0.062 * lift).applyQuaternion(this.book.quaternion).add(this.book.position);
      this.trophy.rotation.set(0.086 + 0.076 * rebound, (lift - 1) * Math.PI * 1.85 + 0.31 * Math.sin(3.2 * age),
        0.053 * bounce - 0.081 * rebound);
      this.trophy.scale.setScalar(lift * (1.055 + 0.096 * bounce));
      this.sparkle.step(age * 1.46, 0.85);
    }
    this.laurels.open(age, pop, this.trophy.position);
    this.glints.step(this.clock, hot);
    // A flick releases two more leaves before the prize rises from the gutter.
    for (let i = 0; i < this.leaves.length; i++) {
      const leaf = this.leaves[i];
      const t = i === 0 ? this.progress : (age - 0.056 * i) / 0.235;
      leaf.visible = dt > 0 && t > 0 && t < 1 && (i === 0 || pop > 0);
      if (leaf.visible) this.turn(leaf.geometry, t);
    }
  }

  private turn(leaf: THREE.PlaneGeometry, t: number): void {
    const pos = leaf.getAttribute('position');
    const uv = leaf.getAttribute('uv');
    // Integrate equal-length strips. The fore edge lags the spine, and the
    // top corner gets there ahead of the bottom corner as the page unrolls.
    let x = 0, z = 0;
    for (let i = 0; i < pos.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      if (u === 0) {
        x = 0;
        z = 0.01;
      } else {
        const rest = slopes[Math.round(u * STRIPS) - 1];
        const angle = rest + (Math.PI - 2 * rest) * THREE.MathUtils.smootherstep(t, u * 0.19, 0.76 + u * 0.19 - 0.08 * v);
        x += Math.cos(angle) * arcLength;
        z += Math.sin(angle) * arcLength;
      }
      pos.setXYZ(i, x, (v - 0.5) * H, z);
    }
    pos.needsUpdate = true;
    leaf.computeVertexNormals();
  }
}
