import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dot, mix, normalView, normalWorld, positionViewDirection, positionWorld,
  smoothstep, texture, uv, vec2, vec3,
} from 'three/tsl';
import { SHOT_TIME } from './blocking';
import { n2 } from '../../../engine/noise';
import type { FxScope } from '../../VFXManager';
import { DEVICE } from '../../../engine/device';
import { mulberry32 } from '../../../game/pool';
import { brocade, collarMap, claspMap, velvet, twill } from './atlas';

type Point = [x: number, y: number, z: number, u: number, v: number, metal: number, trim?: number, light?: number,
  wrap?: number, height?: number, back?: number];
const { lerp, smoothstep: smooth } = THREE.MathUtils;
const tau = Math.PI * 2;
const bell = (v: number) => Math.exp(-v * v);

function edge(q: number) {
  // Notches in the brass edging of the stand in the collar study.
  const path = [[0, 529], [44, 436], [99, 390], [231, 294], [273, 202],
    [324, 171], [367, 134], [392, 94], [410, 55]];
  let j = 0;
  while (j + 2 < path.length && q > path[j + 1][0]) j++;
  const [a, u] = path[j], [b, v] = path[j + 1];
  return lerp(u, v, (q - a) / (b - a));
}


/** A small fringe of raised pile along the selvage. Sample the finished
 * shoulder surfaces by area so the density holds as the folds narrow.
 * Only the longest threads extend beyond the silhouette. */
function pileFringe(fx: FxScope, source: THREE.BufferGeometry, heat: THREE.Node<'float'>) {
  const pos = source.getAttribute('position'), norm = source.getAttribute('normal');
  const cloth = source.getAttribute('bound'), faces = source.index!;
  const random = mulberry32(20419);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const p = new THREE.Vector3(), n = new THREE.Vector3(), v = new THREE.Vector3();
  const along = new THREE.Vector3(), side = new THREE.Vector3();
  const xyz: number[] = [], normals: number[] = [], fur: number[] = [];
  const density = DEVICE.handheld ? 99700 : 366200;
  for (let i = 0; i < faces.count; i += 3) {
    const ia = faces.getX(i), ib = faces.getX(i + 1), ic = faces.getX(i + 2);
    if (cloth.getX(ia) >= 0 || norm.getY(ia) < -0.317) continue;
    a.fromBufferAttribute(pos, ia);
    b.fromBufferAttribute(pos, ib).sub(a);
    c.fromBufferAttribute(pos, ic).sub(a);
    const count = Math.floor(random() + 0.5 * n.crossVectors(b, c).length() * density);
    for (let j = 0; j < count; j++) {
      const t = Math.sqrt(random()), s = random() * t;
      n.fromBufferAttribute(norm, ia).multiplyScalar(1 - t)
        .addScaledVector(v.fromBufferAttribute(norm, ib), s)
        .addScaledVector(v.fromBufferAttribute(norm, ic), t - s).normalize();
      p.copy(a).addScaledVector(b, s).addScaledVector(c, t - s);
      along.set(random() - 0.5, 0.154 + random() * 0.49, random() * 1.327 - 0.47);
      along.addScaledVector(n, 0.56 - 0.66 * along.dot(n));
      const fly = random() ** 10;
      side.crossVectors(n, along).setLength(0.000059 + 0.000069 * random());
      along.setLength(0.000413 + 0.00121 * fly + 0.00049 * random());
      const tint = (0.28 + 0.72 * random()) * (1 + 0.631 * fly);
      for (let k = 0; k < 3; k++) {
        v.copy(p).addScaledVector(side, k === 2 ? 0 : k * 2 - 1).addScaledVector(along, k === 2 ? 1 : -0.166);
        xyz.push(v.x, v.y, v.z);
        normals.push(n.x, n.y, n.z);
        fur.push(tint, k === 2 ? 1 : 0);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('tuft', new THREE.Float32BufferAttribute(fur, 2));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true, fog: false,
  }));
  const detail = attribute('tuft', 'vec2');
  const key = dot(normalWorld, vec3(-0.77, 0.569, 0.271)).abs();
  const edge = dot(normalView, positionViewDirection).abs().oneMinus().clamp(0, 1);
  const turn = key.mul(0.741).add(0.268).mul(edge.pow(2.9)).mul(detail.x).mul(heat.add(0.58));
  mat.colorNode = vec3(0.019, 0.029, 0.061).mul(detail.x).add(vec3(1.34, 0.786, 0.464).mul(turn));
  mat.opacityNode = detail.y.mul(-0.297).add(0.619).mul(detail.x);
  return new THREE.Mesh(geo, mat);
}

export function makeYoke(fx: FxScope, heat: THREE.Node<'float'>, clock: THREE.Node<'float'>, arc: THREE.Node<'vec4'>) {
  const pos: number[] = [], st: number[] = [], finish: number[] = [], roll: number[] = [], idx: number[] = [];
  function shell(cols: number, rows: number, sample: (a: number, v: number) => Point, flip = false) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i < cols; i++) {
        const [x, y, z, p, q, metal, trim = 0, light = 1, u = 0, v = 0, back = 0] = sample(tau * i / cols, j / rows);
        const k = pos.length / 3, n = i + 1 === cols ? k + 1 - cols : k + 1;
        pos.push(x, y, z);
        st.push(p / 1774, 1 - q / 887);
        finish.push(metal, trim, light);
        roll.push(u, v, back);
        if (!j) continue;
        if (flip) idx.push(k, k - cols, n, n, k - cols, n - cols);
        else idx.push(k - cols, k, n, k - cols, n, n - cols);
      }
    }
  }

  // A shaped navy placket, gently proud of the chest at its point. Turn
  // the top edge back inside, keeping the metal bound to the moving cloth.
  shell(216, 64, (a, v) => {
    const c = Math.cos(a), r = Math.sin(a), t = Math.abs(c);
    const front = smooth(r, 0.035, 0.557);
    const top = 0.419 - front * (0.093 - 0.086 * t ** 1.04 + 0.009 * bell((t - 0.51) / 0.13));
    const base = 0.344 - front * (0.079 - 0.069 * t ** 0.92);
    const h = Math.min(1, v / 0.937), turn = smooth(v, 0.931, 1);
    const x = c * (lerp(0.167, 0.093, h ** 0.73) - 0.011 * turn);
    const y = lerp(base, top, h) - 0.012 * turn;
    const breast = 0.139 + 0.004 * bell((t - 0.42) / 0.28);
    const neck = 0.076 + 0.032 * front * bell(c / 0.52);
    const raised = 0.0022 * bell((v - 0.92) / 0.024) - 0.0016 * bell((v - 0.78) / 0.039);
    const depth = lerp(breast, neck, h ** 0.66) + raised - 0.004 * turn + 0.0032 * bell(v / 0.052) - 0.024 * (1 - smooth(v, 0, 0.028));
    // Centre back seam and the crease underneath the braided edge.
    const wrap = Math.atan2(c, -r) / Math.PI;
    const fall = 1 - smooth(r, 0.016, 0.174);
    const relief = (0.00086 * bell(wrap / 0.012) - 0.00032 * bell((Math.abs(wrap) - 0.015) / 0.006)
      - 0.00056 * bell((v - 0.859) / 0.016)) * fall;
    const z = Math.sign(r) * Math.abs(r) ** (0.68 + h * 0.26) * (depth + relief);
    const u = c * lerp(543, 401, h);
    const start = 798 - 322 * t ** 0.82;
    const tip = edge(t * 401) + 10;
    const row = lerp(start, tip, h) + 31 * turn;
    // Unroll the rear panel independently of the chevron in front.
    // The narrow stand has a smaller circumference than the lower edge.
    const s = 0.5 + wrap * lerp(0.911, 0.649, h);
    const piping = 0.097 * bell((v - 0.92) / 0.036) * fall;
    const contact = bell((Math.abs(x) - 0.141) / 0.039) * bell((y - 0.332) / 0.026);
    return [x, y, z, 892 + u, row, 0, piping, 1 - 0.61 * contact,
      s, 0.004 + h * 0.992 - 0.107 * turn, fall];
  });

  // Several gathers drawn into the same clasp, from the pinned back row
  // of the cape to the front of the clavicle. Ridges taper near the pin.
  for (const side of [-1, 1]) {
    shell(148, 79, (a, v) => {
      const c = Math.cos(a), r = Math.sin(a);
      const top = smooth(r, 0, 0.51);
      const pinch = smooth(v, 0.373, 0.984);
      const cap = Math.sqrt(Math.max(0.0001, 1 - Math.max(0, 1 - v / 0.172) ** 2));
      const phase = c * 11.6 + v * 2.17 + 1.17 * Math.sin(c * 4.1 + v * 3.47 + side);
      const crest = Math.sin(phase) - 0.27 * Math.cos(phase * 2.07);
      const cord = bell((c - 0.857 - 0.046 * Math.sin(7 * v)) / 0.045) * top;
      const fold = top * (1 - 0.716 * pinch) * (crest * 0.0083 + 0.0051 * Math.cos(phase * 0.414));
      const roll = smooth(v, 0.067, 0.44);
      const x = side * (0.149 + roll * 0.019 + cap * c * lerp(0.066 + 0.031 * roll, 0.024, pinch)
        - 0.022 * pinch);
      const sag = 0.025 * c * cap * (1 - pinch) * (1.22 - 0.59 * v);
      const y = lerp(0.326, 0.332, v) + 0.0159 * Math.sin(2.94 * v) - sag
        + cap * (r * lerp(0.034, 0.018, pinch) + fold * (0.734 + 0.266 * pinch)) + 0.0022 * cord;
      const z = lerp(-0.093, 0.098, v) + fold * v - 0.0022 * pinch;
      const inward = 0.5 + 0.5 * c;
      const px = 899 + side * (471 + 393 * inward);
      const light = (0.69 + 0.38 * top + fold * 17) * (1 - 0.84 * smooth(v, 0.823, 1));
      return [x, y, z, px, 97 + 104 * v + 6 * crest, -1, cord, light, 0.521 + c * 0.453, v];
    }, side > 0);
    // A beaten brass stud. The rolled edge and four longer facets
    // are geometry, so the specular breaks up as the shoulder turns.
    shell(176, 76, (a, v) => {
      const c = Math.cos(a), r = Math.sin(a);
      const returnEdge = smooth(v, 0.948, 1);
      const radius = Math.max(0.0007, v - 0.129 * returnEdge);
      const x = side * 0.146 + radius * c * 0.0216;
      const y = 0.335 + radius * r * 0.0189;
      const lip = bell((v - 0.921) / 0.025);
      const groove = bell((v - 0.872) / 0.021) + 0.57 * bell((v - 0.181) / 0.013);
      const star = (0.5 + 0.5 * Math.cos(12 * a)) ** 6 * (1 - smooth(v, 0.267, 0.619 + 0.23 * Math.cos(4 * a)));
      const relief = (0.00037 * star + 0.000492 * (0.5 + 0.5 * Math.cos(4 * a)) ** 57 * (1 - v)) * smooth(v, 0.147, 0.203);
      const die = bell((v - 0.963) / 0.024) * (0.000073 * Math.sin(a * 78) - 0.000312);
      const z = 0.1041 - side * radius * c * 0.0049 + 0.0024 * (1 - v ** 2) + 0.00091 * lip
        - 0.00033 * groove + relief + die - 0.0068 * smooth(v, 0.923, 1);
      const map = Math.min(0.485, 0.506 * v);
      return [x, y, z, 337 + c * radius * 59, 344 - r * radius * 33, 1, 0.274 * lip,
        (1 - 0.307 * groove) * (1 - 0.587 * returnEdge), 0.494 + c * map, 0.504 + r * map];
    });
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
  geo.setAttribute('bound', new THREE.Float32BufferAttribute(finish, 3));
  geo.setAttribute('selvedge', new THREE.Float32BufferAttribute(roll, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
  const lining = attribute('selvedge', 'vec3');
  const jacquard = texture(brocade, lining.xy).rgb.mul(vec3(1.19, 1.17, 1.143));
  const photo = mix(texture(collarMap, uv()).rgb, jacquard, lining.z);
  const trim = attribute('bound', 'vec3');
  const type = trim.x;
  const pile = texture(velvet, vec2(abs(uv().x.sub(0.5)).mul(1.47).add(0.19), uv().y.mul(4.09))).rgb;
  const fabric = mix(photo, photo.mul(0.22).add(pile.mul(vec3(1.82, 1.94, 1.49))), type.negate().max(0));
  const worn = texture(claspMap, lining.xy).rgb.mul(vec3(0.914, 0.937, 0.931));
  const flecks = texture(twill, lining.xy.mul(vec2(1.33, 1.072))).r;
  const yarns = n2(lining.xy.mul(vec2(736, 607))).add(flecks.mul(0.48));
  const napLight = yarns.mul(0.642).add(0.853).mul(flecks.mul(1.73).add(0.612)).clamp(0.173, 1.62);
  const gatheredCloth = fabric.mul(mix(1, napLight, type.negate().max(0)));
  const detail = mix(mix(gatheredCloth, worn, type.max(0)), vec3(0.54, 0.31, 0.111), trim.y);
  const brass = smoothstep(0.049, 0.196, detail.r.sub(detail.b)).max(type.max(0));
  const grain = n2(uv().mul(vec2(993, 711))).mul(0.241).add(0.976);
  const nap = grain.mul(mix(1, flecks.mul(0.79).add(0.694), type.negate().max(0)));
  const key = dot(normalWorld, vec3(0.53, 0.73, 0.49)).clamp(0, 1);
  const sunset = dot(normalWorld, vec3(-0.71, 0.47, 0.51)).clamp(0, 1);
  const edgeLight = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const incidence = dot(normalView, vec3(-0.37, 0.127, 0.917)).clamp(0, 1);
  const sheen = edgeLight.pow(4).mul(key.add(0.14)).mul(heat.mul(0.57).add(0.41));
  const soften = type.max(0).mul(0.97);
  const relief = mix(1, worn.g.mul(3.43).add(yarns.mul(0.298)).add(0.464).clamp(0.233, 1.53), soften);
  const window = incidence.pow(86).mul(1.43).add(sunset.pow(33).mul(1.137)).add(key.pow(61).mul(0.779));
  const bevel = dot(normalView, vec3(0.81, 0.406, 0.425)).max(0).pow(36).mul(soften);
  const flash = window.add(bevel.mul(0.873)).mul(relief);
  const polished = flash.mul(mix(1, worn.r.mul(1.51).add(0.292), type.max(0)));
  const room = mix(vec3(0.39, 0.51, 0.76), vec3(1.19, 0.99, 0.825), key);
  const diffuse = detail.mul(room.add(sunset.mul(0.64))).mul(heat.mul(0.26).add(0.84));
  // Backlight skims the velvet gathered over the shoulder. The roll
  // catches a much wider lobe than its foil-wrapped cord.
  const scene = smoothstep(SHOT_TIME.FIST + 0.35, SHOT_TIME.FIST, clock);
  const weight = smoothstep(SHOT_TIME.WEIGHT - 0.51, SHOT_TIME.WEIGHT, clock)
    .mul(smoothstep(SHOT_TIME.RELEASE + 0.591, SHOT_TIME.RELEASE, clock));
  const gathered = scene.add(weight.mul(0.653)).mul(type.negate().max(0));
  const low = dot(normalWorld, vec3(-0.49, 0.59, -0.641)).max(0);
  const tufts = n2(uv().mul(vec2(1241, 980))).add(nap.mul(3.21)).sub(2.341);
  const velvetRim = low.mul(edgeLight.pow(6.94)).mul(tufts.max(0)).mul(napLight);
  const yarn = vec3(3.261, 1.648, 0.783).mul(velvetRim).mul(gathered);
  const dusk = mix(vec3(1), vec3(0.644, 0.61, 0.517), gathered);
  const velvetPile = type.negate().max(0);
  const scallop = mix(1, napLight.mul(napLight).mul(0.398).add(0.042), velvetPile);
  const beam = arc.xyz.sub(positionWorld).normalize();
  const foil = dot(normalWorld, beam.add(cameraPosition.sub(positionWorld).normalize()).normalize()).max(0);
  const rolledRim = dot(normalWorld, beam).max(0).mul(edgeLight.pow(6.41)).mul(1.364).mul(scallop).mul(0.516);
  const spec = brass.mul(foil.pow(27).mul(0.834).add(foil.pow(176).mul(2.614))).mul(velvetPile.oneMinus());
  const crest = dot(normalWorld, beam).max(0).pow(2).mul(0.116).mul(velvetPile).mul(napLight);
  const backlit = vec3(1.93, 1.173, 0.681).mul(spec.add(rolledRim).add(crest)).mul(grain).mul(arc.w).mul(1.294);
  mat.colorNode = diffuse.mul(dusk).add(backlit).add(vec3(1, 0.556, 0.219).mul(sheen.add(polished.mul(brass))))
    .add(vec3(0.018, 0.031, 0.066).mul(sunset.pow(4)).mul(brass.oneMinus())).mul(nap).mul(trim.z).add(yarn)
    .add(vec3(0.024, 0.034, 0.061).mul(key).mul(flecks).mul(type.negate().max(0)));
  const yoke = new THREE.Mesh(geo, mat);
  yoke.add(pileFringe(fx, geo, heat));
  return yoke;
}
