import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, dot, exp, length, mix, normalWorld, positionLocal, positionWorld,
  smoothstep, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { fbm, n2 } from '../../../engine/noise';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { SHOT_TIME } from './blocking';
import { irisMap, planetMap, corneaMap } from './atlas';

// A separate macro lens. Dimensions here are in thousandths of the eye
// study's pixels, magnified 31x relative to the figure to clear the near clip.
const W = 1774, H = 887, CX = 888, CY = 416;
const R = 501;
const smooth = THREE.MathUtils.smoothstep;
const lerp = THREE.MathUtils.lerp;
const bell = (v: number) => Math.exp(-v * v);

const margins = [
  [-900, 450, 450], [310, 439, 439], [444, 434, 434], [493, 427, 427],
  [534, 410, 418], [561, 395, 444], [614, 373, 479], [681, 354, 508],
  [758, 342, 528], [836, 335, 540], [914, 335, 540], [985, 342, 531],
  [1058, 356, 517], [1117, 379, 505], [1171, 396, 500], [1218, 421, 499],
  [1250, 445, 474], [1286, 467, 467], [1360, 489, 489], [2600, 462, 462],
];

function margin(x: number, lower: boolean) {
  let i = 0;
  while (i < margins.length - 2 && x > margins[i + 1][0]) i++;
  const a = margins[i], b = margins[i + 1];
  const p = margins[Math.max(0, i - 1)], n = margins[Math.min(margins.length - 1, i + 2)];
  const j = lower ? 2 : 1;
  const t = (x - a[0]) / (b[0] - a[0]);
  const m = (b[j] - p[j]) / (b[0] - p[0]);
  const k = (n[j] - a[j]) / (n[0] - a[0]);
  return lerp(a[j], b[j], smooth(t, 0, 1)) + (b[0] - a[0]) * t * (1 - t) * (m * (1 - t) - k * t);
}

function surface(x: number, y: number) {
  const d2 = (x - CX) ** 2 + (CY - y) ** 2;
  const eye = Math.sqrt(Math.max(0, R * R - d2)) - R;
  const valley = -94 - 66 * bell((x - 479) / 167) + 52 * bell((x - 1372) / 208);
  const blend = Math.max(0, 1 - Math.abs(eye - valley) / 58);
  return Math.max(eye, valley) + 14.5 * blend * blend;
}

function lid(x: number, y: number, lower: boolean, blink: number, out: THREE.Vector3) {
  const a = margin(x, lower), b = margin(x, !lower);
  const gap = Math.abs(b - a);
  const dist = Math.abs(a - y);
  // Upper lid slides over the cornea. Its crease barely moves beneath the
  // brow while the leading edge and the lashes travel together.
  const row = y + (b - a) * blink * (lower ? 0.19 : 0.81) * bell(dist / (lower ? 126 : 148));
  const across = smooth(x, 390, 590) * (1 - smooth(x, 1190, 1470));
  const roll = 11 * bell((dist - 10) / 16) - 6 * bell((dist - 38) / 15);
  const cheek = 39 * bell((x - 766) / 415) * bell((row - 716) / 138);
  const brow = 101 * bell((x - 858) / 553) * bell((row - 192 - 0.17 * (x - CX)) / 112);
  const orbit = 7 + gap * 0.016 + (roll + 0.45 * cheek + brow) * across * smooth(dist, 0, 52);
  const depth = surface(x, row) + orbit + 7 * bell(dist / 26) + 47 * bell((x - 1606) / 219);
  return out.set((x - CX) * 0.001, (CY - row) * 0.001, depth * 0.001);
}

function geometry(points: number[], blink: number[], st: number[], triangles: number[]) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
  geo.setIndex(triangles);
  geo.computeVertexNormals();
  const closed = new THREE.BufferGeometry();
  closed.setIndex(geo.index);
  closed.setAttribute('position', new THREE.Float32BufferAttribute(blink, 3));
  closed.computeVertexNormals();
  geo.morphAttributes.position = [closed.attributes.position];
  geo.morphAttributes.normal = [closed.attributes.normal];
  return geo;
}

function lids() {
  const xyz: number[] = [], closed: number[] = [], st: number[] = [], indices: number[] = [];
  const pos = new THREE.Vector3();
  const nx = 204, ny = 44;
  for (const lower of [false, true]) {
    for (let j = 0; j <= ny; j++) {
      const t = j / ny;
      for (let i = 0; i <= nx; i++) {
        const a = (i / nx - 0.5) * 2;
        const x = CX + a * (676 + 812 * a ** 4);
        const y = margin(x, lower) + (lower ? 1 : -1) * (t * 113 + 854 * t ** 2);
        const k = xyz.length / 3;
        lid(x, y, lower, 0, pos).toArray(xyz, xyz.length);
        lid(x, y, lower, 1, pos).toArray(closed, closed.length);
        st.push(x / W, 1 - y / H);
        if (!i || !j) continue;
        const l = k - nx - 1;
        if (lower) indices.push(k - 1, k, l, k - 1, l, l - 1);
        else indices.push(l - 1, l, k, l - 1, k, k - 1);
      }
    }
  }
  return geometry(xyz, closed, st, indices);
}

// The tear duct lies in front of the sphere near the nose. Bridge its
// recess with a patch under the eyelid margins. Its base stays in place
// as the lids close, while a thin wet edge rides on the lower lid.
function canthus() {
  const pos: number[] = [], st: number[] = [], indices: number[] = [];
  const nx = 41, ny = 24;
  for (let j = 0; j <= ny; j++) {
    for (let i = 0; i <= nx; i++) {
      const t = i / nx, h = j / ny;
      const x = lerp(1093, 1294, t);
      const y = lerp(margin(x, false) - 9, margin(x, true) + 7, h);
      const z = surface(x, y) + 1.65 + 6.09 * bell((x - 1235) / 43) * bell((h - 0.6) / 0.44);
      const k = pos.length / 3;
      pos.push((x - CX) * 0.001, (CY - y) * 0.001, z * 0.001);
      st.push((x + 13 * t) / W, 1 - y / H);
      if (!i || !j) continue;
      const l = k - nx - 1;
      indices.push(k - 1, k, l, k - 1, l, l - 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function tearLine() {
  const pos: number[] = [], closed: number[] = [], st: number[] = [], indices: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i <= 146; i++) {
    const u = i / 146;
    const x = 533 + 702 * u, y = margin(x, true);
    for (let j = 0; j <= 4; j++) {
      const v = j / 4, k = pos.length / 3;
      for (const blink of [0, 1]) {
        const points = blink ? closed : pos;
        lid(x, y, true, blink, p);
        p.y += 0.0048 * v - 0.001;
        p.z += 0.0007 + 0.00168 * Math.sin(v * Math.PI) - 0.001 * v;
        p.toArray(points, points.length);
      }
      st.push(u, v);
      if (!i || !j) continue;
      indices.push(k - 6, k - 1, k, k - 6, k, k - 5);
    }
  }
  return geometry(pos, closed, st, indices);
}

function eyelashes() {
  const rand = mulberry32(391);
  const xyz: number[] = [], closed: number[] = [], st: number[] = [], indices: number[] = [];
  const pos = new THREE.Vector3(), curl = new THREE.Vector3();
  for (const lower of [false, true]) {
    const count = lower ? 27 : 159;
    for (let i = 0; i < count; i++) {
      const t = (i + rand()) / count;
      const x = 482 + 732 * t;
      const h = (lower ? 49 : 62) * (0.32 + 0.68 * Math.sin((1 - t ** 1.65) * Math.PI * 0.71))
        * (rand() * 0.88 + 0.6);
      const y = margin(x, lower) + (lower ? 1 : -1) * (lower ? 21 + rand() * 16 : 1 + rand() * 9);
      const tilt = 1.02 * (t - 0.77) + rand() * 0.69 - 0.39;
      const shade = rand();
      for (let j = 0; j <= 7; j++) {
        const u = j / 7, k = xyz.length / 3;
        const r = (1 - 0.96 * u ** 1.3) * (0.52 + shade) * (lower ? 0.476 : 0.839);
        for (const s of [-1, 1]) {
          for (const blink of [0, 1]) {
            const target = blink ? closed : xyz;
            curl.set(u * h * (tilt + 0.34 - u * 0.43) + s * r, (lower ? -1 : 1) * h * u * (1.16 * u - 0.305 - blink * 0.69),
              0.2 + (1.22 * u - u * u * 0.24) * h).multiplyScalar(0.001);
            lid(x, y, lower, blink, pos).add(curl).toArray(target, target.length);
          }
          st.push(shade, u);
        }
        if (j) indices.push(k - 2, k, k + 1, k - 2, k + 1, k - 1);
      }
    }
  }
  return geometry(xyz, closed, st, indices);
}

export function createEye(fx: FxScope, parent: THREE.Group) {
  const time = uniform(0);
  const focus = uniform(0);
  const wake = uniform(0);
  const glance = uniform(new THREE.Vector2());
  const key = vec3(-0.74, 0.49, 0.46);
  const view = cameraPosition.sub(positionWorld).normalize();
  const n = normalWorld;
  const sun = vec3(1, 0.59, 0.29);
  const half = view.add(key).normalize();

  const skin = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const detail = texture(irisMap, uv()).rgb;
  const px = vec2(uv().x, uv().y.oneMinus()).mul(vec2(W, H));
  const crease = fbm(px.mul(0.13));
  const pores = n2(px.mul(0.32));
  const glitter = smoothstep(0.28, 0.61, detail.g.add(crease.mul(0.17)));
  const sheen = dot(n, half).add(pores.mul(0.052)).clamp(0, 1);
  const soft = dot(n, key).add(0.17).clamp(0, 1);
  const edge = exp(abs(px.x.sub(866)).mul(-0.0035));
  const roll = exp(abs(px.y.sub(470)).mul(-0.009)).mul(edge);
  const spec = sheen.pow(19).mul(0.32).add(sheen.pow(103).mul(1.44));
  const bounce = vec3(0.18, 0.211, 0.241).add(vec3(0.86, 0.64, 0.41).mul(soft.mul(0.84)));
  const subsurface = sun.mul(roll.mul(wake).mul(detail.r).mul(0.71));
  const meniscus = smoothstep(0.57, 0.94, detail.r).mul(smoothstep(0.2, 0.45, detail.g))
    .mul(smoothstep(0.01, 0.38, soft).mul(0.6).add(0.54));
  const moisture = sun.mul(spec.add(0.187)).mul(glitter.mul(glitter)).mul(1.92)
    .add(vec3(2.9, 2.44, 1.95).mul(meniscus.pow(3)));
  skin.colorNode = detail.mul(bounce).add(moisture).add(subsurface)
    .add(vec3(0.011, 0.02, 0.032).mul(smoothstep(0.78, 0.28, n.x)));
  const skinMesh = new THREE.Mesh(lids(), skin);

  const duct = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, transparent: true, depthWrite: false }));
  duct.opacityNode = smoothstep(1095, 1207, px.x);
  const wet = smoothstep(0.23, 0.7, detail.g).pow(2);
  duct.colorNode = detail.mul(vec3(0.55, 0.384, 0.33)).add(vec3(0.053, 0.014, 0.008))
    .add(vec3(1.71, 1.13, 0.71).mul(wet));
  const corner = new THREE.Mesh(canthus(), duct);
  corner.renderOrder = -1;

  const tears = fx.track(new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  }));
  const gloss = dot(n, half).max(0).pow(32);
  const gleam = exp(abs(uv().x.sub(0.412).add(view.x.mul(0.394))).mul(-8.1));
  const filament = exp(abs(uv().y.sub(0.58)).mul(-11)).mul(gleam.mul(0.73).add(0.082));
  const spots = smoothstep(0.258, 0.543, n2(uv().mul(vec2(161, 1.72))));
  const taper = smoothstep(0, 0.26, uv().x).mul(smoothstep(1, 0.792, uv().x));
  tears.colorNode = vec3(1.64, 1.17, 0.84).mul(filament.mul(spots.mul(2.36).add(0.861)).add(gloss.mul(0.44))).mul(taper);
  const waterline = new THREE.Mesh(tearLine(), tears);

  const lash = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, side: THREE.DoubleSide, transparent: true, forceSinglePass: true, depthWrite: true,
  }));
  lash.opacityNode = smoothstep(1, 0.58, uv().y).mul(uv().x.mul(0.39).add(0.41));
  lash.colorNode = vec3(0.016, 0.008, 0.005).add(sun.mul(uv().x.pow(11)).mul(uv().y.pow(2)).mul(0.81));
  const lashes = new THREE.Mesh(eyelashes(), lash);

  // The lens is a physical sphere. Its moving normal controls both the
  // reflected sky and the iris offset under the bulge of the cornea.
  const cornea = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const q = positionLocal.xy.mul(1000);
  const eye = q.sub(glance).add(view.xy.mul(51));
  const d = length(eye);
  const r = d.div(164);
  const axis = eye.div(d.max(0.001));
  const pupil = focus.mul(-0.14).add(0.354);
  const ring = r.sub(pupil).div(pupil.oneMinus()).max(0);
  const fibres = ring.mul(0.79).add(0.21).mul(164);
  const irisUV = vec2(axis.x, abs(axis.y).negate()).mul(fibres)
    .add(vec2(888, H - 383)).div(vec2(W, H));
  // The same collarette and pupil as in both sockets of the portrait.
  // Keep the colour of the macro study in the outer limbal ring.
  const disc = texture(corneaMap, axis.mul(ring.mul(0.709).add(0.291).mul(0.493)).add(0.5)).rgb;
  const scan = mix(texture(irisMap, irisUV).rgb, disc.mul(vec3(0.87, 0.963, 1.06)),
    smoothstep(1, 0.845, r).mul(0.74));
  const outer = smoothstep(0.905, 1.045, r);
  const threads = fbm(axis.mul(91).add(r.mul(4.5)));
  const inner = smoothstep(pupil.sub(0.018), pupil.add(0.061), r.add(threads.mul(0.013)));
  const gold = exp(ring.mul(-4.2)).mul(threads.add(0.62)).mul(1.52);
  const iris = scan.mul(vec3(1.17, 1.59, 1.83)).mul(threads.mul(0.27).add(1))
    .add(sun.mul(gold).mul(wake.mul(0.251).add(0.065))).mul(inner);
  const whiteUV = q.add(vec2(CX, H - CY)).div(vec2(W, H));
  const white = texture(irisMap, whiteUV).rgb;
  // Continue the sclera beneath the travelling limbus.
  const sclera = mix(vec3(0.37, 0.293, 0.263), white,
    smoothstep(144, 186, length(q.sub(vec2(0, 33)))));
  const occlusion = smoothstep(106, -45, q.y).mul(0.56).add(0.41);
  const base = mix(iris, sclera, outer).mul(mix(vec3(0.36, 0.41, 0.52), vec3(1.09, 0.87, 0.72), soft))
    .mul(occlusion).mul(smoothstep(432, 208, abs(q.x)).mul(0.55).add(0.39));
  const reflected = n.mul(dot(n, view).mul(2)).sub(view);
  const sky = reflected.xy.add(vec2(0, focus.mul(-0.052).add(0.042)));
  const horizon = sky.y.add(sky.x.mul(sky.x).mul(0.243)).add(sky.x.mul(0.064));
  const stretch = vec2(sky.x.mul(0.099), horizon.abs().add(0.019).sqrt().mul(0.177));
  const earth = texture(planetMap, stretch.add(vec2(time.mul(0.004).add(0.28), 0.642)));
  const night = vec3(0.003, 0.027, 0.055).add(vec3(0.4, 0.55, 0.74).mul(earth.g.pow(1.47)))
    .add(vec3(1.48, 0.68, 0.17).mul(earth.b));
  const arc = exp(abs(horizon).mul(-113)).mul(2.16).add(exp(abs(horizon).mul(-15)).mul(0.41));
  const near = exp(abs(sky.x.add(0.327)).mul(-5.3));
  const flare = length(vec2(sky.x.add(0.327), horizon));
  const ray = exp(flare.mul(-113)).mul(9.2).add(exp(flare.mul(-17)).mul(0.92));
  const light = night.mul(smoothstep(-0.015, 0.041, horizon)).mul(0.39)
    .mul(smoothstep(0.121, 0.42, r).mul(0.77).add(0.23))
    .add(vec3(0.91, 0.56, 0.219).mul(arc.mul(near.add(0.19))))
    .add(vec3(1.74, 1.05, 0.44).mul(ray))
    .add(vec3(2.5, 1.48, 0.56).mul(exp(abs(horizon).mul(-346)).mul(near)));
  const solar = exp(ring.mul(-5.3)).mul(inner).mul(wake.pow(3)).mul(threads.add(1.47));
  cornea.colorNode = base.add(light.mul(exp(r.pow(4).mul(-0.75))).mul(0.71))
    .add(sun.mul(solar).mul(0.164));
  renews(cornea, focus.mul(0.7).add(0.25));
  const eyeball = new THREE.Mesh(new THREE.SphereGeometry(R * 0.001, 136, 88), cornea);
  eyeball.position.z = -R * 0.001;
  parent.add(eyeball, corner, skinMesh, waterline, lashes);

  return (t: number) => {
    const elapsed = t - SHOT_TIME.IRIS;
    time.value = elapsed;
    focus.value = smooth(elapsed, 0.28, 1.29);
    wake.value = smooth(elapsed, 1.05, 1.9);
    const saccade = smooth(elapsed, 0.31, 0.42) - 0.18 * smooth(elapsed, 0.42, 0.51);
    glance.value.set(25 - 33 * saccade + Math.sin(elapsed * 6.1), 3 + 34 * saccade);
    const blink = 0.39 * (1 - smooth(elapsed, 0, 0.48)) + 0.106 * smooth(elapsed, 1, 1.79);
    waterline.morphTargetInfluences![0] = blink;
    skinMesh.morphTargetInfluences![0] = lashes.morphTargetInfluences![0] = blink;
  };
}
