import * as THREE from 'three/webgpu';
import {
  attribute, dot, mix, normalView, normalWorld, texture, uniform, uv, vec3,
} from 'three/tsl';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { dictionMap, effortMap } from './atlas';
import { SHOT_TIME } from './blocking';
import { trackExpression } from './poseHistory';

const { smoothstep: smooth } = THREE.MathUtils;
const bell = (x: number) => Math.exp(-x * x);

// Keep the maxillary arch rigid. Only the bottom incisors move with
// the jaw. The tongue and oral vault sit further back. Their
// relief and shading remain visible through the changing lip aperture.
function oralCavity() {
  const pos: number[] = [], fold: number[] = [], tongue: number[] = [];
  const enamelUV: number[] = [];
  const maps: number[] = [], occlusion: number[] = [], triangles: number[] = [];
  function panel(w: number, h: number, sample: (x: number, y: number) => void) {
    for (let j = 0; j <= h; j++) for (let i = 0; i <= w; i++) {
      const k = pos.length / 3;
      sample(i * 2 / w - 1, j / h);
      if (i * j) triangles.push(k - w - 2, k - w - 1, k, k, k - 1, k - w - 2);
    }
  }
  function point(x: number, y: number, z: number, u: number, v: number,
    enamel: number, shade: number, jaw: number, lift: number, tx = 0, ty = 0) {
    pos.push(x * 0.001, y * 0.001, z * 0.001);
    fold.push(0.001 * x, 0.001 * (y - jaw * 13.6), 0.001 * (z - jaw * 3.06));
    tongue.push(0.001 * x, 0.001 * (y + lift * 6.1), 0.001 * (z + lift * 1.64));
    maps.push(u / 1024, 1 - v / 1536);
    occlusion.push(enamel, shade);
    enamelUV.push(tx / 1254, 1 - ty / 1254);
  }
  // Tongue blade, seen briefly at the alveolar stops.
  panel(52, 23, (s, t) => {
    const y = -101 + 15.46 * t - s * s * 3.89 - 0.317 * bell(s * 9.1);
    const z = 105.16 - 4.41 * (t - 0.81) ** 2 - 14 * s * s - 0.38 * bell(s * 17);
    const ao = 0.31 + 0.56 * bell((t - 0.894) / 0.202);
    point(s * 22, y, z, 480 + 102 * s, 881 + 22 * s - 32 * t, 0, ao, 0.107, 0.437 + 0.482 * t);
  });
  // Rounded gum above the incisors. The reverse angle looks up into
  // this narrow band at the very end of the last vowel.
  panel(78, 8, (s, t) => {
    const x = 30 * s;
    const scallop = Math.cos((x - 0.5) * 0.781);
    const y = -76.17 + t * 10.37 - 0.922 * scallop;
    const z = 107.34 - 0.0169 * x * x + 1.28 * bell((t - 0.427) / 0.297) - 0.229 * scallop;
    point(x, y, z, 481 + s * 84, 849 + 18 * s - t * 14, -1,
      (1 - 0.65 * s * s) * (1 - 0.87 * t), 0, 0);
  });
  for (const side of [-1, 1]) for (const upper of [true, false]) {
    const widths = upper ? [9.56, 7.83, 7.62, 7.31] : [6.64, 6.33, 7.05, 7.42];
    // Inner incisal edge, width and crown height on the clench study.
    // The lower incisors are appreciably narrower, with different
    // translucency. Avoid repeating one tooth along both arches.
    const crowns = upper ? side < 0
      ? [[648, 845, 45, 37], [600, 839, 29, 32], [569, 834, 23, 24], [548, 835, 13, 19]]
      : [[653, 845, 41, 41], [697, 838, 28, 38], [731, 829, 23, 43], [758, 833, 17, 39]]
      : side < 0
        ? [[648, 850, 26, 34], [617, 845, 24, 40], [586, 844, 25, 38], [551, 843, 22, 32]]
        : [[652, 850, 26, 34], [681, 845, 26, 37], [714, 844, 23, 33], [744, 839, 22, 31]];
    // Sample a different patch of enamel from the lower panel for every
    // crown. UV coordinates stop before the dark interdental contact.
    const studies = upper ? side < 0
      ? [[509, 1346, 65, 36], [425, 1337, 42, 34], [371, 1328, 37, 19], [351, 1334, 22, 23]]
      : [[520, 1348, 65, 37], [602, 1339, 51, 49], [669, 1333, 37, 48], [683, 1328, 32, 54]]
      : side < 0
        ? [[510, 1358, 47, 42], [450, 1359, 41, 28], [390, 1352, 28, 27], [349, 1353, 21, 18]]
        : [[522, 1363, 38, 34], [575, 1357, 41, 36], [625, 1351, 45, 28], [682, 1347, 31, 24]];
    // Offset the midlines. Each crown has two differently rounded corners,
    // a narrow neck and a slight tilt in the arch. Roll the cutting edge
    // under before the tooth reaches its neighbour.
    const cuts = upper ? side < 0 ? [0.117, 0.778, 0.93, 1.44] : [-0.087, 0.647, 1.08, 1.49]
      : side < 0 ? [-0.103, 0.17, 0.07, 0.55] : [0.093, -0.048, 0.12, 0.67];
    const direction = upper ? 1 : -1;
    let x0 = 0.019;
    widths.forEach((width, i) => {
      const [tx, ty, tw, th] = crowns[i], [u0, v0, du, dv] = studies[i];
      const edgeY = (upper ? -82.51 : -80.47) + cuts[i];
      const turn = Math.cos(2.31 * i + side * (upper ? -0.372 : 1.162));
      const twist = (upper ? 0.22 : 0.35) * Math.sin(i * 3.78 - side);
      const canine = i === 2;
      panel(29, 24, (s, t) => {
        const height = upper ? t : 1 - t;
        const lip = bell(height / 0.137);
        const outer = s * side;
        const edge = s ** 4;
        const gap = 0.036 * lip + 0.017 * height * height;
        const offset = 0.5 + outer * (0.499 - gap) + twist * (height - 0.27) * (1 - edge) * 0.16;
        const r = x0 + width * offset;
        const x = side * r + (upper ? 0.52 : 0.046);
        const cusp = canine ? 0.949 * (0.104 - s * s) : 0.081 * Math.sin(s * 5.341 + turn);
        // Mesial corners meet their neighbours sooner than the distal
        // corners. Let each edge curl back under at a different radius.
        const softness = (upper ? 1.11 : 0.918) + 0.127 * turn;
        const bevel = (softness + 0.346 * outer) * edge + 0.246 * s * s - cusp;
        const y = edgeY + direction * ((upper ? 11.53 : 9.94) * height + (1 - smooth(height, 0, 0.457)) * bevel + outer * (0.16 + twist));
        // Slight vertical lobes break the reflection across a convex crown.
        const lobes = 0.0441 * Math.cos(7.43 * s + turn - height * 2.71) * (1 - edge);
        const face = (1 - s * s) * (0.329 + 0.092 * turn) * bell((height - 0.31) / 0.289);
        const z = (upper ? 109.79 : 107.08) - 0.0144 * r * r - 0.591 * s * s - 0.589 * edge
          - 0.678 * Math.exp(-height * 13.1) - 1.142 * height * height + turn * s * 0.319 + 0.111 * turn
          + (canine ? 0.326 * (1 - s * s) : 0) + face + lobes;
        const contact = 1 - 0.133 * edge - 0.095 * s * s - 0.242 * bell(height / 0.066);
        const shade = (1 - 0.669 * height) * contact * (upper ? 1 : 0.882)
          * (1 - smooth(r, 10.1, 31.7) * 0.891);
        point(x, y, z, u0 + side * du * offset, v0 - direction * dv * height, 1, shade, upper ? 0 : 1, 0,
          tx + side * tw * offset, ty + th * height * (upper ? -1 : 1));
      });
      x0 += width;
    });
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(maps, 2));
  geometry.setAttribute('crownUV', new THREE.Float32BufferAttribute(enamelUV, 2));
  geometry.setAttribute('enamel', new THREE.Float32BufferAttribute(occlusion, 2));
  geometry.morphAttributes.position = [fold, tongue].map(array => new THREE.Float32BufferAttribute(array, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  return geometry;
}

// Seal the mouth from the inside. Copy the very same lip coordinates
// for every shape, then roll them away from the opening towards a
// common soft palate. This holds even when viewed under the incisors.
function lining(source: THREE.BufferGeometry, ring: number[]) {
  const count = ring.length, rows = 9;
  const index: number[] = [];
  const roll = new THREE.BufferAttribute(new Float32Array(((rows + 1) * count + 1) * 2), 2);
  const maps = [source.attributes.position, ...source.morphAttributes.position!];
  const layers = maps.map(() => new THREE.BufferAttribute(new Float32Array(((rows + 1) * count + 1) * 3), 3));
  const p = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    const angle = 2 * Math.PI * i / count - Math.PI;
    const c = Math.cos(angle), s = Math.sin(angle);
    q.set(0.0284 * c + 0.00072, -0.083 + 0.016 * s, 0.0779 + 0.0039 * c * c);
    for (let j = 0; j <= rows; j++) {
      const t = (j / rows) ** 1.53;
      const k = i + count * j;
      const next = (i + 1) % count + count * j;
      // The mucosa rounds the edge of the lip before it returns to
      // the cheek. The dark cavity remains behind the articulators.
      const round = bell((t - 0.071) / 0.036) * smooth(t, 0, 0.042);
      for (let m = 0; m < layers.length; m++) {
        p.fromBufferAttribute(maps[m], ring[i]).lerp(q, t);
        layers[m].setXYZ(k, p.x, p.y - s * (0.000372 * round), p.z);
      }
      roll.setXY(k, t, Math.abs(s));
      if (j < rows) index.push(k, next, k + count, next, next + count, k + count);
      else index.push(k, next, (rows + 1) * count);
    }
  }
  for (const layer of layers) layer.setXYZ((rows + 1) * count, 0, -0.082, 0.066);
  roll.setXY((rows + 1) * count, 1, 0);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', layers[0]);
  geo.morphAttributes.position = layers.slice(1);
  geo.setAttribute('lipDepth', roll);
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

// Pixel landmarks on the inner lip in each of the three effort studies.
// The two rows meet at the corners. The upper and lower boundaries are
// independent UV islands, leaving all the painted teeth outside the mesh.
const lipStudies = [
  { left: 490, right: 800, dx: -0.006, dy: 0,
    top: [843, 832, 827, 820, 818, 818, 817, 811, 809, 812, 826, 840],
    bottom: [843, 858, 864, 870, 871, 871, 870, 869, 867, 864, 853, 840] },
  { left: 463, right: 818, dx: 0, dy: 0,
    top: [868, 842, 817, 803, 798, 799, 799, 789, 773, 759, 757, 804],
    bottom: [868, 889, 895, 894, 893, 893, 893, 891, 892, 890, 873, 804] },
  { left: 479, right: 811, dx: -0.0014, dy: -0.018,
    top: [846, 810, 779, 767, 764, 765, 764, 762, 753, 745, 751, 798],
    bottom: [846, 891, 903, 905, 906, 907, 907, 906, 904, 898, 884, 798] },
];

function fitLips(source: THREE.BufferGeometry, ring: number[]) {
  const st = source.attributes.uv;
  // Register each bank to the edge of the opening in the breath study.
  // The seam has two vertices per longitude, with independent UVs.
  const vermilion = new THREE.BufferAttribute(new Float32Array(st.count * 3), 3);
  const wetTop = [329, 323, 312, 313, 317, 321, 317, 316, 323, 334, 341, 348];
  const wetBottom = [329, 332, 341, 357, 369, 375, 374, 371, 364, 356, 351, 348];
  const n = ring.length / 2;
  const left = st.getX(ring[0]), right = st.getX(ring[n]);
  const u = new THREE.BufferAttribute(new Float32Array(st.count * 3), 3);
  const v = new THREE.BufferAttribute(new Float32Array(st.count * 3), 3);
  const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
  for (let i = 0; i < st.count; i++) {
    const x = st.getX(i), y = (1 - st.getY(i)) * 1254;
    if (source.attributes.position.getZ(i) < 0.045 || y < 600 || y > 1084) continue;
    const t = clamp((x - left) / (right - left), 0, 1);
    const span = 1 - smooth(Math.abs(x - lerp(left, right, t)) * 1254, 0, 97);
    // The vertical remap can still reach the cheek beyond the horizontal
    // span. Allow it to taper independently to avoid a fold at the corners.
    const column = Math.min(n - 1, Math.floor(t * n));
    const seam = (1 - lerp(st.getY(ring[column]), st.getY(ring[column + 1]), t * n - column)) * 1254;
    const lower = i >= ring[1] || y > seam + 1.53;
    const line = lower ? wetBottom : wetTop;
    const f = t * (line.length - 1), knot = Math.min(line.length - 2, Math.floor(f));
    const boundary = lerp(line[knot], line[knot + 1], f - knot);
    const from = Math.abs(y - seam);
    const height = boundary + (lower ? 1 : -1) * (7.5 + from * (lower ? 1.37 : 1.28));
    const mid = 1 - Math.abs(2 * t - 1);
    const cover = smooth(mid, 0.008, 0.239) * (1 - smooth(from, 19, lower ? 53 : 49));
    vermilion.setXYZ(i, lerp(284, 769, t) / 1024, 1 - height / 1536, cover);
    for (let k = 0; k < lipStudies.length; k++) {
      const study = lipStudies[k], curve = lower ? study.bottom : study.top;
      // Remap width first. Sample the vertical displacement at the new
      // abscissa to avoid folding the cheek where the lifted lip ends.
      const distance = Math.abs(y - seam);
      const width = 1 - smooth(distance, 0, k === 0 || lower ? 127 : 238);
      const dx = lerp(study.left, study.right, t) / 1254 - lerp(left, right, t) - study.dx;
      const du = dx * span * width;
      const shifted = 1254 * (x + du + study.dx);
      const r = clamp((shifted - study.left) / (study.right - study.left), 0, 1);
      const s = r * (curve.length - 1), a = Math.min(curve.length - 2, Math.floor(s));
      const target = lerp(curve[a], curve[a + 1], s - a);
      const dy = target - seam - study.dy * 1254;
      const side = 1 - smooth(Math.abs(shifted - lerp(study.left, study.right, r)), 0, 69);
      const influence = width * side;
      u.setComponent(i, k, du);
      v.setComponent(i, k, -dy * influence / 1254);
    }
  }
  source.setAttribute('vermilion', vermilion);
  source.setAttribute('lipU', u);
  source.setAttribute('lipV', v);
}

// Separate the tongue contacts in "tut-ti" and anticipate the lip
// rounding in "due". The lower incisors track the same opening as the chin.
export function createDiction(fx: FxScope, head: THREE.Mesh, fire: THREE.Node<'float'>, ring: number[]) {
  fitLips(head.geometry, ring);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const anatomy = attribute('enamel', 'vec2');
  const gum = anatomy.x.negate().clamp(0, 1);
  const detail = anatomy.clamp(0, 1);
  const studio = texture(dictionMap, uv()).rgb;
  const light = uniform(0), gritLight = uniform(0), release = uniform(0);
  const crown = texture(effortMap, attribute('crownUV', 'vec2')).rgb;
  const day = dot(normalWorld, vec3(0.71, 0.53, 0.45)).mul(0.53).add(0.51);
  const reflection = dot(normalView, vec3(-0.25, 0.32, 0.913)).clamp(0, 1).pow(38);
  const scatter = mix(vec3(0.956, 0.631, 0.591), vec3(0.984, 1.169, 1.416), detail.x);
  const gleam = vec3(0.065, 0.071, 0.069).mul(reflection).mul(detail.x.mul(0.71).add(0.29));
  // Light through the lip slit only skims the incisal edges. Most of
  // the enamel remains in shadow, especially under the raised upper lip.
  const hue = studio.mul(scatter).mul(day.mul(0.461).add(0.434)).add(gleam);
  const wrap = dot(normalWorld, vec3(-0.818, 0.239, 0.52)).mul(0.419).add(0.691);
  const wet = dot(normalView, vec3(-0.384, 0.271, 0.883)).clamp(0, 1).pow(118);
  // Thin film of saliva. The cool sky is only visible very near the
  // specular direction. The warmer diffuse colour comes from the dentine.
  const catchlight = dot(normalView, vec3(0.184, 0.333, 0.925)).clamp(0, 1).pow(168);
  const frost = mix(crown, vec3(dot(crown, vec3(0.314, 0.601, 0.085))), 0.098);
  const hard = frost.mul(vec3(0.852, 0.812, 0.768)).mul(wrap)
    .add(vec3(0.186, 0.172, 0.147).mul(wet)).add(vec3(0.307, 0.321, 0.398).mul(catchlight));
  const glint = catchlight.mul(0.28).add(wet.mul(0.158)).add(reflection.mul(0.047));
  const polish = studio.mul(vec3(1.083, 1.073, 1.071)).mul(wrap.mul(0.79).add(0.246))
    .add(vec3(0.883, 0.73, 0.571).mul(glint));
  const warm = mix(hard, polish, 0.161).mul(vec3(1.038, 1.07, 1.093));
  const shell = mix(hue.mul(vec3(1.472, 4.142, 5.244)).add(vec3(0.0061, 0.0051, 0.0045)),
    hue.mul(vec3(1.038, 1.157, 1.376)).mul(1.25), detail.x);
  // A pair of narrow sky highlights run along the damp enamel.
  const glimmer = studio.g.sub(0.187).max(0).mul(1.99).add(crown.g.sub(0.306).max(0).mul(1.13));
  const prism = vec3(0.71, 0.766, 0.839).mul(glimmer).mul(detail.x);
  // A thin meniscus picks up two high windows and a much broader
  // reflection from the light at his left. Keep the gaps dark.
  const small = dot(normalView, vec3(-0.1092, 0.1445, 0.9835)).clamp(0, 1).pow(415);
  const slit = dot(normalView, vec3(0.32, 0.093, 0.943)).clamp(0, 1).pow(637);
  const bounce = dot(normalWorld, vec3(-0.608, 0.356, 0.71)).clamp(0, 1).pow(102);
  const film = vec3(0.979, 0.849, 0.764).mul(small.add(slit.mul(0.614)).add(bounce.mul(0.764)))
    .mul(detail.x).mul(0.65).mul(gritLight.mul(0.861).add(0.139));
  const incisor = mix(warm, polish.mul(vec3(0.939, 0.868, 0.793)), 0.161);
  const colour = mix(shell, incisor, gritLight.mul(detail.x)).add(prism).add(film);
  const ambient = mix(detail.y, detail.y.max(0).pow(0.607), gritLight);
  const tissue = vec3(0.129, 0.032, 0.023).mul(day.mul(0.59).add(0.41));
  // Light reaches the tongue blade at the release of the final vowel.
  // Keep the gaps between the incisors dark while he catches his breath.
  const exposed = detail.x.oneMinus().mul(gum.oneMinus()).mul(release);
  const blade = vec3(0.02256, 0.02322, 0.02224)
    .add(studio.g.sub(0.037).max(0).mul(vec3(2.212, 2.146, 2.229)))
    .mul(exposed);
  mat.colorNode = mix(colour, tissue, gum).add(blade).mul(ambient).mul(light)
    .mul(fire.mul(0.073).add(0.873));
  renews(mat, fire.mul(0.32).add(0.41));
  const mouth = new THREE.Mesh(oralCavity(), mat);
  trackExpression(fx, mouth, mat);
  head.add(mouth);
  mouth.frustumCulled = false;
  const liningMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
  // With MSAA the pixel centre can be outside a triangle that covers
  // just one sample. Extrapolating past the edge of a nearly closed
  // mouth turns exponential absorption into a bright point of light.
  const depth = attribute('lipDepth', 'vec2').clamp(0, 1);
  const soft = depth.x.mul(-23.7).exp().mul(depth.y.mul(0.487).add(0.513));
  const facing = dot(normalView, vec3(-0.2, 0.3, 0.932)).abs().min(1);
  const sheen = facing.pow(9).mul(soft);
  const roll = depth.y.mul(0.671).add(0.329).mul(depth.x.mul(-6.34).exp());
  const cheek = depth.y.oneMinus().pow(1.74).mul(depth.x.mul(-3.78).exp());
  const penumbra = facing.pow(2.4).mul(depth.x.mul(-7.23).exp());
  liningMat.colorNode = vec3(0.005, 0.0012, 0.0013).mul(depth.x.mul(-3.74).exp())
    .add(vec3(0.064, 0.013, 0.012).mul(soft)).add(vec3(0.027, 0.009, 0.006).mul(sheen))
    .add(vec3(0.089, 0.024, 0.016).mul(roll))
    .add(vec3(0.093, 0.03, 0.022).mul(cheek))
    .add(vec3(0.115, 0.056, 0.046).mul(penumbra));
  const inside = new THREE.Mesh(lining(head.geometry, ring), liningMat);
  inside.morphTargetInfluences = head.morphTargetInfluences;
  inside.frustumCulled = false;
  trackExpression(fx, inside, liningMat);
  head.add(inside);
  const { FIST, STREET, EYES, IGNITION, OPEN, WEIGHT, FAIL, PUSH } = SHOT_TIME;
  const visible = uniform(0);
  return { visible, update(time: number) {
    const active = time < FIST || (time >= EYES && time < OPEN);
    const resist = time >= WEIGHT && time < PUSH;
    const pose = head.morphTargetInfluences!;
    visible.value = Number(active);
    mouth.visible = inside.visible = active || resist;
    const pulse = (centre: number, span: number) => bell((time - IGNITION - centre) / span);
    const tongue = pulse(-0.629, 0.074) + pulse(-0.336, 0.084) + pulse(0.037, 0.077);
    const round = 0.873 * pulse(-0.501, 0.113) + 0.968 * pulse(0.165, 0.119);
    const line = smooth(time, IGNITION - 1.01, IGNITION - 0.63) * (1 - smooth(time, IGNITION + 0.57, IGNITION + 0.92));
    const speech = 0.14 + 0.106 * tongue + 0.126 * round + 0.199 * pulse(-0.166, 0.123)
      + 0.697 * pulse(0.427, 0.167);
    const inhale = smooth(time, STREET + 0.66, FIST - 0.863) * (0.258 + 0.168 * bell((time - FIST + 0.626) / 0.43));
    // Catch a quick breath, bite down, then drive the lower jaw open.
    // The lower teeth sit behind the upper ones on contact. They follow
    // both the small breathing motion and the larger mandibular rotation.
    const gasp = bell((time - WEIGHT - 0.31) / 0.489);
    const grit = smooth(time, WEIGHT + 0.444, FAIL - 0.078);
    const bite = 0.173 + 0.13 * gasp - 0.077 * grit + 0.011 * Math.sin(time * 16.3);
    const jaw = resist ? bite : active ? THREE.MathUtils.lerp(inhale, speech, line) : 0;
    const opened = jaw + pose[5] * 0.819;
    gritLight.value = Number(resist);
    release.value = pulse(0.393, 0.193);
    light.value = resist ? 0.536 + 0.448 * pose[3] + 0.764 * pose[5]
      : (0.456 + 0.701 * jaw) * (1 - 0.967 * round);
    mouth.morphTargetInfluences![0] = opened;
    mouth.morphTargetInfluences![1] = tongue + 0.978 * pulse(0.381, 0.214);
    pose[0] = jaw;
    pose[2] = round;
    pose[6] = round * jaw;
  } };
}
