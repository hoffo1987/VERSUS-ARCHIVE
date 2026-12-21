import * as THREE from 'three/webgpu';
import {
  abs, attribute, dot, exp, float, mix, modelScale, normalView, normalWorld, positionViewDirection, positionWorld,
  smoothstep, texture, uv, vec2, vec3, vertexStage,
} from 'three/tsl';
import { n2 } from '../../../engine/noise';
import type { FxScope } from '../../VFXManager';
import { sash, weft } from './atlas';

const { smoothstep: smooth, lerp } = THREE.MathUtils;
const tau = Math.PI * 2;
const bell = (v: number) => Math.exp(-v * v);

type Knot = [x: number, y: number, z: number, u: number, v: number, metal: number, weight: number, side: number];

/** One bound garment. Roll the belt around the body, scoop the lower edge
 * beneath it, then bind the bias-cut folds to both moving thighs. */
export function dressWaist(fx: FxScope, trunk: THREE.Object3D, hips: THREE.Bone[], heat: THREE.Node<'float'>,
  palms: THREE.Node<'vec3'>[], knuckles: THREE.Node<'vec3'>[]) {
  const pos: number[] = [], st: number[] = [], trim: number[] = [], idx: number[] = [];
  const bones: number[] = [], weights: number[] = [];
  // The axis runs around a closed section. Adjacent columns share their
  // normals, including the seam at the back. The hem has a turned edge.
  function revolve(n: number, rows: number, point: (angle: number, v: number) => Knot, reverse = false) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < n; i++) {
        const [x, y, z, u, v, metal, lower, side] = point(tau * i / n, j / rows);
        const k = pos.length / 3, l = i + 1 === n ? k + 1 - n : k + 1;
        pos.push(x, y, z);
        st.push(u / 1254, 1 - v / 1254);
        trim.push(metal, v);
        bones.push(0, 1, 2, 0);
        weights.push(1 - lower, lower * (1 - side), lower * side, 0);
        if (!j) continue;
        if (reverse) idx.push(k, k - n, l, l, k - n, l - n);
        else idx.push(k - n, k, l, k - n, l, l - n);
      }
    }
  }

  // Legs: the medial panel narrows towards the hip, the vastus medialis
  // sits lower than the outer mass. Ease folds into the back of the knee.
  for (const s of [-1, 1]) {
    revolve(132, 144, (a, v) => {
      const px = Math.cos(a), pz = Math.sin(a);
      const h = 0.06 - 0.567 * v;
      const t = smooth(v, 0.39, 0.93);
      const top = 1 - smooth(v, 0, 0.237);
      const w = 0.089 - 0.028 * t - 0.02 * top - 0.016 * smooth(v, 0.947, 1);
      const knee = 0.029 * smooth(v, 0.53, 0.87);
      const depth = 0.094 - 0.021 * top + 0.008 * bell((v - 0.51) / 0.21) - 0.031 * t;
      const muscle = bell((px * s + 0.42) / 0.39) * bell((v - 0.756) / 0.127)
        + 0.77 * bell((px * s - 0.29) / 0.36) * bell((v - 0.49) / 0.28);
      const creases = Math.sin(121 * v + 3 * px + Math.sin(42 * v + pz)) * bell((v - 0.907) / 0.081);
      // Measure distance round the thigh. A planar projection compressed
      // the entire outside seam into the last few texels in the fist shot.
      const arc = Math.asin(px * s) / Math.PI;
      // Preserve the chart edges on the silhouette. Offsetting every
      // vertex by the full bias would push the outer thigh off the map.
      const bias = 0.063 * Math.sin(v * 6.777) + 0.103 * (1 - smooth(v, 0.061, 0.436))
        - 0.067 * (1 - smooth(v, 0.006, 0.181));
      const around = arc * (0.983 - 0.154 * t) + bias * (1 - 4 * arc * arc);
      const welt = bell((around - 0.313) / 0.013) + bell((around + 0.321) / 0.016);
      // Diagonal tension folds from the outer hip to the inside seam.
      const track = 0.207 - 0.164 * arc + 0.041 * Math.sin(8.7 * arc + 0.86 * s);
      const root = v - track;
      const crease = Math.sin(root * 84 + 0.489 * Math.sin(37 * v + 3.1 * px))
        + 0.42 * Math.sin(152 * root + 17 * arc) + 0.15 * Math.cos(52 * v - 23 * px);
      const gathering = crease * bell((root - 0.061) / 0.121) * (1 - smooth(v, 0.28, 0.48));
      const seam = 0.017 * welt + 0.046 * gathering * (0.91 - 0.457 * px * s);
      const x = w * px * (1 + 0.089 * muscle + 0.028 * creases + seam) + 0.072 * s;
      const z = knee + depth * pz * (1 + 0.077 * muscle + 0.051 * creases + seam);
      const u = 627 + around * 1222;
      const row = 28 + 1197 * v + 13 * Math.sin(arc * 6.1 + v * 5.2);
      return [x, h - 0.173, z, u, row, -1, smooth(v, 0, 0.295), (s + 1) / 2];
    }, true);
  }
  revolve(144, 54, (a, progress) => {
    const v = Math.min(1, progress * 54 / 48);
    // Turn the bottom six rows back over the lining. Along the outer
    // hip this edge must meet the thigh even when the leg swings forward.
    const turn = smooth(progress, 48 / 54, 1);
    const c = Math.cos(a), r = Math.sin(a), reach = Math.abs(c);
    const fall = (1 - reach ** 0.67) * (r > 0 ? 0.179 : 0.148);
    const y = lerp(-0.081, -0.159 - fall, v);
    const flank = 1 - smooth(reach, 0.55, 1);
    const pleat = (v + c * c * 0.53 + 0.043 * Math.sin(c * 5 + v)) * 27.1;
    const fold = Math.sin(pleat) + 0.41 * Math.cos(2.1 * pleat);
    const drape = (0.0043 * fold * smooth(v, 0.04, 0.23) * (1 - smooth(v, 0.53, 0.92)));
    const hem = 0.0026 * bell((v - 0.964) / 0.024) - 0.008 * smooth(v, 0.986, 1);
    const width = 0.149 + 0.017 * smooth(v, 0, 0.83) + drape + hem - 0.034 * turn;
    const gusset = 0.027 * smooth(v, 0.15, 0.74) * (1 - bell(c / 0.26));
    const depth = 0.097 + 0.022 * smooth(v, 0, 0.62) + drape + gusset + hem - 0.037 * turn
      - 0.023 * bell(c / 0.18) * smooth(v, 0.83, 1);
    const u = 627 + c * (388 + 35 * v);
    const bottom = 742 - 411 * reach ** 0.687;
    const row = lerp(251 + 16 * flank, bottom, v);
    const pull = smooth(v, 0.02, 0.94) * lerp(0.52, 0.99, flank);
    return [width * c, y + 0.009 * turn, Math.sign(r) * Math.abs(r) ** 0.71 * depth,
      u, row - 17 * turn, 0, pull, smooth(c, -0.21, 0.21)];
  }, true);

  revolve(144, 16, (a, v) => {
    const c = Math.cos(a), r = Math.sin(a);
    const seam = bell((v - 0.077) / 0.064) + bell((v - 0.92) / 0.064);
    const rolled = 0.0016 * seam - 0.003 * (bell(v / 0.05) + bell((1 - v) / 0.05));
    // The back closure meets at a leather seam, opposite the buckle.
    const band = r < 0 ? 0.56 + 0.42 * Math.abs(c) : c;
    return [c * (0.157 + v * 0.003 + rolled), -0.049 - 0.063 * v + c * c * 0.008,
      r * (0.112 + 0.003 * v + rolled), 627 + band * 407, lerp(138, 256, v) - c * c * 32, 1, 0, 0];
  }, true);
  // A convex medallion. The rim curls back and meets the harness, keeping
  // its thickness and the slide of the specular visible in profile.
  revolve(112, 42, (a, v) => {
    const c = Math.cos(a), r = Math.sin(a);
    const q = Math.max(0.001, v);
    const depth = 0.134 - 0.019 * q ** 2 + 0.002 * bell((q - 0.936) / 0.038)
      - 0.011 * smooth(q, 0.954, 1);
    return [c * q * 0.081, -0.081 + r * q * 0.045, depth,
      627 + c * q * 157, 205 - r * q * 90, 2, 0, 0];
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
  geo.setAttribute('trim', new THREE.Float32BufferAttribute(trim, 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const panel = attribute('trim', 'vec2');
  const brass = smoothstep(1, 2, panel.x);
  const gold = smoothstep(0, -1, panel.x);
  const twill = texture(weft, uv()).rgb;
  const surface = mix(texture(sash, uv()).rgb, twill.mul(vec3(0.809, 0.712, 1.046)), gold);
  const grain = n2(uv().mul(vec2(349, 517))).mul(0.19).add(0.96);
  const key = dot(normalWorld, vec3(-0.49, 0.71, 0.47)).max(0);
  const back = dot(normalWorld, vec3(0.81, 0.4, -0.41)).max(0);
  const edge = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const glint = dot(normalView, vec3(-0.14, 0.13, 0.981)).clamp(0, 1).pow(267);
  const thread = smoothstep(0.294, 0.741, surface.r).mul(brass);
  const shade = smoothstep(111, 489, panel.y).mul(gold.mul(0.39)).add(0.65);
  const light = vec3(1, 0.875, 0.73).mul(key.mul(0.79).add(0.289).add(heat.mul(0.24)))
    .add(vec3(0.25, 0.41, 0.72).mul(gold.oneMinus()).mul(0.39));
  // The palms travel past the hips before the lift. Estimate soft contact
  // occlusion in world units so that the shadow stays underneath the fist.
  const eclipse = (palm: THREE.Node<'vec3'>) => {
    const d = palm.sub(positionWorld).mul(vec3(26, 19, 17));
    const into = dot(d, normalWorld).mul(1.7).add(0.39).clamp(0, 1);
    return exp(dot(d, d).mul(-0.88)).mul(into);
  };
  // A low window casts a soft shadow from the wrist toward the
  // inside seam. Enlarge the penumbra as the fingers leave the cloth.
  const source = vec3(-0.716, 0.523, 0.462);
  let stop: THREE.Node<'float'> = float(0);
  for (const [i, joint] of knuckles.entries()) {
    const delta = joint.sub(positionWorld).div(modelScale.x);
    const depth = dot(delta, source);
    const miss = delta.sub(source.mul(depth));
    const radius = depth.max(0).mul(0.223).add(i === 0 ? 0.045 : 0.011);
    const gap = dot(miss, miss).div(radius.mul(radius));
    const opacity = exp(gap.mul(-1.16)).mul(smoothstep(-0.023, 0.033, depth))
      .mul(smoothstep(0.361, 0.209, depth)).mul(i === 0 ? 1.77 : 0.62);
    stop = stop.add(opacity);
  }
  const cover = vertexStage(stop);
  const cast = exp(cover.mul(-1.106)).mul(0.79).add(0.21);
  const ambient = eclipse(palms[0]).max(eclipse(palms[1])).mul(-0.738).add(1);
  // Across the bias the bouclé catches the thin skylight. Keep the
  // dark gaps in the weave and the travelling palm shadow intact.
  const strip = dot(normalWorld, vec3(-0.965, 0.185, 0.186)).clamp(0, 1);
  const warp = twill.r.mul(2.81).add(grain.mul(0.29)).clamp(0.11, 1.81);
  const bounce = vec3(0.92, 0.982, 1.27).mul(strip.pow(3).mul(0.521).add(0.114)).mul(warp);
  const nap = vec3(0.056, 0.049, 0.057).mul(strip.pow(7)).mul(grain).mul(gold.mul(-0.81).add(1));
  const fabric = surface.mul(light.add(bounce)).mul(grain).mul(shade).add(nap).mul(ambient).mul(cast);
  const metal = surface.mul(grain).mul(key.add(0.93)).add(vec3(1, 0.739, 0.411).mul(glint.mul(0.366)));
  const lightRim = edge.pow(4).mul(heat.mul(0.66).add(0.14)).add(back.pow(11).mul(0.53));
  mat.colorNode = mix(fabric, metal, brass).add(vec3(1, 0.511, 0.189).mul(lightRim))
    .add(vec3(1, 0.54, 0.123).mul(heat).mul(thread).mul(3.21));
  const midriff = new THREE.Bone();
  trunk.add(midriff);
  const skeleton = fx.track(new THREE.Skeleton([midriff, ...hips], [new THREE.Matrix4(),
    ...hips.map((leg) => new THREE.Matrix4().makeTranslation(leg.position).invert())]));
  const mesh = new THREE.SkinnedMesh(geo, mat);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.frustumCulled = false;
  return mesh;
}
