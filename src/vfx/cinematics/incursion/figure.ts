import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, dot, length, mix, normalView, normalWorld,
  positionLocal, positionViewDirection, positionWorld, sin, smoothstep, texture, uniform, vec2, vec3, vec4,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { twill, bracer, bootMap, tailoring, throatMap, backMap, sleeveMap } from './atlas';
import { fbm } from '../../../engine/noise';
import { createMotion } from './motion';
import type { Reflect } from './puddles';
import { createCape } from './cape';
import { sculptFace } from './face';
import { fitJacket } from './jacket';
import { trackExpression } from './poseHistory';
import { chinGap, neckSkin } from './neck';
import { posture } from './kinematics';
import { makeReach } from './reach';
import { createHand } from './hand';
import { dressWaist } from './waist';
import { makeYoke } from './yoke';
import { createHair } from './hair';
import { archHeight, counterKey, SHOT_TIME, type Performance } from './blocking';
import type { FxScope } from '../../VFXManager';

type F = THREE.Node<'float'>;
type Section = [height: number, width: number, depth: number, shift?: number];
type Part = THREE.BufferGeometry;
const gold = '#C1904D';
const navy = '#17203A';
const black = '#090B1D';

// Shape-preserving Hermite sections keep the arms round through the changes
// of slope at the deltoid and the wrist, without overshooting a narrow cuff.
function loft(sections: Section[], angles = 24, steps = 3) {
  const slope = (i: number, axis: 1 | 2 | 3) => {
    const p = sections[i - 1], q = sections[i], r = sections[i + 1];
    if (!p || !r) return 0;
    const a = ((q[axis] ?? 0) - (p[axis] ?? 0)) / (q[0] - p[0]);
    const b = ((r[axis] ?? 0) - (q[axis] ?? 0)) / (r[0] - q[0]);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  };
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= (sections.length - 1) * steps; i++) {
    const k = Math.min(sections.length - 2, Math.floor(i / steps));
    const a = sections[k], b = sections[k + 1];
    const t = i / steps - k, dy = b[0] - a[0];
    const curve = (axis: 1 | 2 | 3) => THREE.MathUtils.lerp(a[axis] ?? 0, b[axis] ?? 0, t * t * (3 - 2 * t))
      + dy * t * (1 - t) * (slope(k, axis) * (1 - t) - slope(k + 1, axis) * t);
    const y = a[0] + dy * t, w = curve(1), d = curve(2), z = curve(3);
    for (let j = 0; j < angles; j++) {
      const a = 2 * Math.PI * j / angles;
      pos.push(w * Math.cos(a), y, z + d * Math.sin(a));
      const n = i * angles + j;
      const m = i * angles + (j + 1) % angles;
      if (i > 0) idx.push(n - angles, n, m, m, m - angles, n - angles);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// One continuous surface from hips to throat. The lower edge of each pectoral
// is sharper than the upper, and the rib cage tightens into the obliques.
function torso() {
  const sections: Section[] = [
    [-0.147, 0.111, 0.071], [-0.109, 0.142, 0.096],
    [-0.09, 0.145, 0.096], [-0.035, 0.146, 0.095], [0.069, 0.173, 0.107],
    [0.164, 0.212, 0.122], [0.246, 0.223, 0.122], [0.302, 0.213, 0.102],
    [0.327, 0.172, 0.086], [0.362, 0.085, 0.072], [0.389, 0.071, 0.066],
    [0.408, 0.068, 0.064, -0.004], [0.433, 0.066, 0.065, -0.003],
    [0.459, 0.064, 0.063, -0.001], [0.479, 0.059, 0.058, 0],
    [0.492, 0.053, 0.052, 0],
  ];
  const geo = loft(sections, 128, 10);
  const p = geo.attributes.position;
  const bell = (v: number) => Math.exp(-v * v);
  for (let i = 0; i < p.count; i++) {
    const x = Math.abs(p.getX(i)), y = p.getY(i), z = p.getZ(i);
    if (z <= 0) {
      // Two extensors at the nape, separated by the spinal groove.
      const band = bell((x - 0.034 + (y - 0.4) * 0.088) / 0.016);
      const nape = bell((y - 0.408) / 0.057) * THREE.MathUtils.smoothstep(-z, 0, 0.038);
      // The medial edges of the scapulae break the light above the
      // broad latissimus. A few millimetres of material gather below it.
      const blade = bell((x - 0.088 - (y - 0.19) * 0.19) / 0.051) * bell((y - 0.234) / 0.067);
      const spine = bell(x / 0.021) * bell((y - 0.176) / 0.147);
      const lat = bell((x - 0.118 - (y - 0.11) * 0.34) / 0.043) * bell((y - 0.117) / 0.124);
      const crease = Math.sin(121 * y - 66 * x + 0.36 * Math.sin(62 * x));
      const waist = bell((y - 0.021 - 0.31 * x) / 0.078) * bell((x - 0.103) / 0.07);
      const back = 0.0113 * blade - 0.0061 * spine + 0.0076 * lat + 0.0029 * crease * waist;
      p.setZ(i, z - nape * (0.004 * band - 0.002 * bell(x / 0.013)) - back * THREE.MathUtils.smoothstep(-z, 0, 0.059));
      continue;
    }
    const pec = y - 0.222 - 1.9 * (x - 0.082) ** 2;
    const chest = 0.036 * bell((x - 0.103) / 0.118) * bell(pec / (pec < 0 ? 0.059 : 0.096))
      - 0.004 * bell((pec + 0.053) / 0.011) * bell((x - 0.109) / 0.072);
    const clavicle = 0.006 * bell((y - 0.301 - x * 0.14) / 0.013) * bell((x - 0.105) / 0.076);
    const ribs = 0.012 * bell((x - 0.126 - y * 0.21) / 0.045) * bell((y - 0.081) / 0.11)
      * (1 + 0.43 * Math.cos(109 * y - 63 * x));
    const core = bell((x - 0.045) / 0.043) * bell((y - 0.068) / 0.138);
    const abs = core * (0.012 + 0.0039 * Math.cos((y + x * 0.19) * 86));
    const groove = 0.0043 * bell(x / 0.012) * bell((y - 0.137) / 0.179);
    const tendon = 0.01 * bell((x - 0.016 - (y - 0.331) * 0.373) / 0.011) * bell((y - 0.392) / 0.066);
    // The pair of muscles behind the angles of the jaw turn with the
    // head and broaden the neck slightly below the lobes of the ears.
    const mastoid = 0.0066 * bell((y - 0.405) / 0.026) * bell((z - 0.026) / 0.038);
    p.setX(i, p.getX(i) * (1 + mastoid * 13.42));
    const larynx = 0.0093 * bell(x / 0.014) * bell((y - 0.387) / 0.019);
    const strap = 0.0032 * bell((x - 0.014 + (y - 0.388) * 0.04) / 0.0042) * bell((y - 0.391) / 0.054);
    const throat = larynx + strap + 0.0049 * bell(x / 0.031) * bell((y - 0.411) / 0.029);
    const ripples = Math.sin(268 * y + x * 50 + 0.5 * Math.sin(x * 66))
      * (0.0016 * bell((y + 0.032) / 0.028) + 0.0014 * bell((x - 0.145) / 0.032) * bell((y - 0.082) / 0.095));
    p.setZ(i, z + (mastoid + chest + abs + ribs + tendon + throat + clavicle + ripples - groove) * THREE.MathUtils.smoothstep(z, 0, 0.058));
  }
  geo.computeVertexNormals();
  return geo;
}

function gauntlet() {
  const shape = loft([
    [0.094, 0.044, 0.046], [0.096, 0.064, 0.065], [0.101, 0.066, 0.068],
    [0.104, 0.064, 0.067], [0.111, 0.063, 0.065], [0.126, 0.062, 0.064, 0.002],
    [0.143, 0.059, 0.062, 0.002], [0.164, 0.053, 0.056], [0.188, 0.046, 0.051],
    [0.21, 0.042, 0.046], [0.218, 0.043, 0.047], [0.222, 0.044, 0.048],
    [0.228, 0.042, 0.046], [0.235, 0.041, 0.045], [0.24, 0.042, 0.046],
    [0.246, 0.04, 0.044], [0.254, 0.039, 0.042], [0.261, 0.042, 0.044],
    [0.265, 0.041, 0.043], [0.266, 0.036, 0.038], [0.264, 0.033, 0.035],
    [0.258, 0.032, 0.033], [0.249, 0.03, 0.03], [0.244, 0.0001, 0.0001],
  ], 80, 5);
  const p = shape.attributes.position;
  const pattern = new Float32Array(p.count * 3);
  const bell = (v: number) => Math.exp(-v * v);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const t = (y - 0.094) / 0.173;
    const a = Math.atan2(x, z);
    const turn = Math.abs(a) / Math.PI;
    const ratio = THREE.MathUtils.clamp(a / Math.PI, -0.5, 0.5);
    const roll = Math.cos(3 * a + 8.57 * y) + 0.33 * Math.sin(6 * a - 7.23 * y);
    const muscle = bell((t - 0.31) / 0.273) * Math.sin(a - 0.7);
    const w = 1 + 0.031 * roll + 0.061 * muscle + 0.033 * Math.cos(y * 318 + a * 2) * bell((t - 0.84) / 0.094);
    const fold = 0.006 * Math.sin(a - 0.31) * t ** 3 + 0.007 * Math.cos(a) * (1 - t) ** 2;
    const dart = 1 + 0.029 * bell((turn - 0.34 + 0.33 * t) / 0.018)
      + 0.021 * bell((t - 0.949) / 0.033) - 0.014 * bell((t - 0.927) / 0.013);
    p.setXYZ(i, x * w * dart, y + fold - 0.017 * t, z * w * dart);
    pattern[3 * i] = 0.5 + ratio * 0.97;
    pattern[3 * i + 1] = i >= p.count - 5 * 5 * 80 ? 0.38 + 0.31 * (1 - t) : Math.max(0, 1 - t);
    pattern[3 * i + 2] = -1 + 0.52 * THREE.MathUtils.smoothstep(turn, 0.41, 0.56);
  }
  shape.setAttribute('cutout', new THREE.BufferAttribute(pattern, 3));
  shape.computeVertexNormals();
  return shape;
}

/** Bake the tailoring into vertex colours. Only the joints need individual draws. */
function segment(material: THREE.Material, pieces: [Part, string][]) {
  const geo = mergeGeometries(pieces.map(([shape, tint]) => {
    const dye = new THREE.Color(tint);
    const p = shape.attributes.position;
    const rgb = new Float32Array(p.count * 3);
    const panel = new Float32Array(p.count * 4);
    const pattern = new Float32Array(p.count * 3);
    const smooth = THREE.MathUtils.smoothstep;
    const leather = tint === navy || tint === black;
    const metal = tint !== gold && !leather;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      dye.toArray(rgb, i * 3);
      panel[4 * i + 2] = leather ? -1 : metal ? 1 : 0;
      if (leather) {
        if (y < -0.37) {
          // Unroll the instep across the toe. Continue along the raised
          // front edge of the sole instead of stretching one row over it.
          const instep = smooth(-y, 0.836, 0.927);
          const tread = smooth(-y, 0.985, 1.014);
          const row = 10 + Math.max(0, -y - 0.519) * 1674
            + instep * smooth(z, -0.029, 0.169) * 292 + tread * 70;
          const toe = instep * smooth(z, -0.014, 0.133);
          const width = 2830 + 500 * smooth(-y, 0.623, 0.85) - 340 * toe;
          pattern[i * 3] = (617 + x * width - 12 * toe) / 1254;
          pattern[i * 3 + 1] = 1 - row / 1254;
          pattern[i * 3 + 2] = -2;
        } else {
          const turn = Math.atan2(x, z) / Math.PI;
          pattern[i * 3] = 0.5 + THREE.MathUtils.clamp(turn, -0.48, 0.48);
          pattern[i * 3 + 1] = 0.16 + 0.71 * smooth(y, -0.11, 0.407);
          pattern[i * 3 + 2] = -0.35;
        }
      }
      panel[4 * i + 3] = 1;
      if (leather && y > 0.17) {
        const inner = 1 - smooth(Math.hypot(x, z), 0.03, 0.043);
        panel[4 * i + 3] = 1 - 0.952 * inner;
      } else if (tint === gold && y < -0.371) {
        // Continue the woven, creased fabric below the articulated thigh.
        // Bend the seams around the patella before they disappear inside the boot.
        const row = smooth(y, -0.544, -0.397);
        pattern[3 * i] = 0.203 + (row - 0.5) * 0.078 + 0.39 * x;
        pattern[3 * i + 1] = 0.72 + x * 1.36 - z * 0.27;
        pattern[3 * i + 2] = 1;
        panel[4 * i + 3] = 0.73 + 0.19 * row;
      }
    }
    shape.deleteAttribute('uv');
    // Keep the weave attached to the rest coordinates.
    shape.setAttribute('pattern', shape.getAttribute('cutout') ?? new THREE.BufferAttribute(pattern, 3));
    shape.deleteAttribute('cutout');
    shape.setAttribute('cut', p.clone());
    shape.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    shape.setAttribute('panel', new THREE.BufferAttribute(panel, 4));
    return shape;
  }));
  for (const [part] of pieces) part.dispose();
  return new THREE.Mesh(geo, material);
}

function costume(fx: FxScope, heat: F, strength: F, palms: THREE.Node<'vec3'>[],
  headSpace: THREE.Node<'mat4'>, jaw: THREE.Node<'vec3'>, shadow: THREE.DataTexture, counter: F, clock: F, sun: THREE.Node<'vec3'>,
  breath: THREE.Node<'vec3'>, arc: THREE.Node<'vec4'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const cloth = attribute('color', 'vec3');
  const panel = attribute('panel', 'vec4');
  const base = attribute('cut', 'vec3');
  const leather = panel.z.negate().clamp(0, 1), metal = panel.z.max(0);
  const pattern = attribute('pattern', 'vec3');
  const rear = smoothstep(-0.002, -0.034, base.z);
  const bodice = mix(texture(tailoring, pattern.xy).rgb, texture(backMap, vec2(pattern.x.oneMinus(), pattern.y)).rgb, rear);
  const boot = texture(bootMap, pattern.xy).rgb;
  const shoe = smoothstep(1, 2, pattern.z.negate());
  const suede = mix(texture(bracer, pattern.xy).rgb, boot.mul(vec3(0.693, 0.798, 0.993)), shoe);
  const covered = pattern.z.negate().clamp(0, 1);
  const x = abs(base.x), y = base.y;
  // Unwrap each tapered sleeve from its top seam. A mirrored latitude
  // lets the gold fabric and the two darts continue around the triceps.
  const arm = abs(panel.y).mul(smoothstep(0.15, 0.239, x));
  const across = atan(abs(base.z).add(0.0001), y.sub(0.258)).div(Math.PI).oneMinus();
  const bias = vec2(x.sub(0.183).mul(2.07), across);
  const yarn = texture(sleeveMap, bias).rgb.mul(vec3(0.821, 0.872, 1.022));
  const tailored = mix(bodice, yarn, arm);
  const q = mix(base.xy.add(base.z.mul(vec2(0.74, 0.52))), bias.mul(vec2(0.483, 0.263)), arm);
  const nap = fbm(q.mul(116)).mul(0.41).add(fbm(q.mul(37)).mul(0.28));
  const fleck = fbm(q.mul(vec2(371, 249)));
  const grain = fleck.mul(0.37).add(nap.mul(0.53)).add(1).clamp(0.57, 1.53);
  const nape = smoothstep(0.373, 0.395, y).mul(smoothstep(0.106, 0.083, x));
  const skin = smoothstep(0.308, 0.321, y.sub(x.mul(0.52))).mul(panel.x).max(nape);
  const fabric = panel.x.mul(skin.oneMinus());
  // The rolled lower lip of the collar and both clasps shield the
  // upper breast from the sky, even when the head tilts right back.
  const placket = y.sub(x.mul(0.427)).sub(0.259);
  const lip = smoothstep(-0.02, 0.005, placket).mul(smoothstep(0.177, 0.142, x)).mul(fabric);
  const catchShadow = smoothstep(0.049, 0.019, length(vec2(x.sub(0.146), y.sub(0.33))));
  const ambient = lip.mul(-0.78).add(1).mul(catchShadow.mul(-0.6).add(1));
  // Dust catches in the creases and on the surface of the sleeves.
  const biasWear = fbm(bias.mul(vec2(7.23, 3.717)).add(fleck.mul(0.138)));
  const grime = smoothstep(-0.174, -0.584, biasWear.add(nap.mul(0.64)).add(fleck.mul(0.08)));
  const napLight = vec3(0.873, 0.914, 0.996).mul(biasWear.mul(0.198).add(0.876))
    .mul(grime.mul(-0.479).add(1));
  const printed = pattern.z.max(0).max(arm).mul(skin.oneMinus());

  // A pair of welt seams on the plastron, the fanned insets over the ribs
  // and a diagonal dart that follows the biceps into the elbow.
  const curve = y.add(0.043).max(0);
  const yoke = x.sub(curve.mul(curve).mul(0.96).add(0.062));
  const fan = y.sub(0.155).add(x.sub(0.18).mul(x.sub(0.18)).mul(9.5));
  const channels = abs(fan).min(abs(fan.add(0.056))).min(abs(fan.add(0.114)));
  const side = mix(0.1, channels, smoothstep(0, 0.013, yoke));
  const dist = abs(yoke).min(abs(yoke.sub(0.013))).min(side).min(x);
  const xArm = base.x.mul(panel.y);
  const cap = abs(xArm.add(y.mul(0.49)).sub(0.431));
  const dart = abs(y.sub(xArm.mul(0.071)).sub(0.223));
  const sleeve = cap.min(abs(cap.sub(0.014))).min(dart.mul(0.5));
  const line = mix(mix(0.1, dist, fabric), sleeve, abs(panel.y)).add(printed.mul(0.009));
  const seam = smoothstep(0.005, 0.0007, line);
  const wire = smoothstep(0.0019, 0.0001, abs(line.sub(0.0035)));
  const stitches = smoothstep(0.0018, 0, abs(line.sub(0.0071)))
    .mul(smoothstep(-0.3, 0.45, sin(y.add(x.mul(0.37)).mul(694))));

  const key = dot(normalWorld, vec3(-0.51, 0.73, 0.45)).max(0);
  const back = dot(normalWorld, vec3(0.84, 0.51, -0.21)).max(0);
  const spec = dot(normalView, vec3(-0.47, 0.6, 0.648)).max(0);
  const silk = normalWorld.y.abs().pow(5).mul(0.3).add(spec.pow(22).mul(0.78))
    .add(back.pow(14).mul(1.34)).mul(grain);
  const neckShadow = smoothstep(0.039, 0.148, length(vec2(x, y.sub(0.442)))).mul(0.66).add(0.34);
  const warp = mix(base.xy.mul(3.83).add(base.z.mul(vec2(1.21, 0.79))), bias.mul(vec2(1.85, 0.895)), arm);
  const thread = texture(twill, warp.add(nap.mul(0.002))).r;
  const weave = mix(1, thread.mul(1.72).add(0.365), metal.max(leather).max(skin).oneMinus());
  // The shirt stays anchored to the sternum. The throat stretches
  // between the clavicles and the moving hyoid below the mandible.
  const neckline = vec2(base.x.mul(4.51).add(base.z.min(0).mul(0.51)).add(0.502),
    mix(y.sub(0.386).mul(6.48).add(0.472), y.sub(0.423).mul(3.724).add(0.281), rear));
  const pores = texture(throatMap, neckline).rgb;
  const lining = mix(cloth, suede.mul(vec3(1.29, 1.24, 1.33)), covered);
  const dyed = mix(lining, tailored.mul(vec3(0.947, 1.02, 1.38)).add(vec3(0.002, 0.004, 0.011)), printed);
  // Evaluate the chin shadow in the animated head frame. It follows
  // the speaker's turn and shortens when he raises his face to the sky.
  const place = headSpace.mul(vec4(positionWorld, 1)).xyz;
  const opening = jaw.x.add(jaw.z);
  const height = place.x.mul(place.x).mul(7.31).sub(0.134)
    .add(smoothstep(0.075, 0, place.z).mul(0.024)).sub(opening.mul(0.012));
  const gap = chinGap(fx, place, jaw);
  const under = smoothstep(-0.022, 0.031, place.z).mul(smoothstep(-0.069, -0.105, place.y));
  const spacing = mix(height.sub(place.y), gap, under);
  const shade = smoothstep(0.004, 0.065, spacing).mul(0.76).add(0.24);
  const cavity = smoothstep(0.032, -0.005, gap).mul(under).mul(0.599);
  const shadeContact = vec3(0.938, 1, 1.04).mul(cavity).oneMinus().max(0.18);
  const throat = mix(vec3(0.659, 0.701, 0.812), vec3(0.782, 0.901, 1.084), smoothstep(-0.01, 0.059, base.z));
  // The head casts a short shadow over the nape. At the back of
  // the neck the downward-facing skin still sees the warm street.
  const exposed = smoothstep(-0.027, -0.084, place.y.add(fleck.mul(0.006))).mul(rear);
  const ceiling = dot(normalWorld, vec3(-0.74, 0.25, -0.626)).max(0);
  const reflectedNeck = vec3(0.963, 0.866, 0.839).add(vec3(0.79, 0.561, 0.388).mul(ceiling.pow(3)));
  const dye = throat.mul(shade);
  // Return from the avenue is already irradiance. It must not be
  // attenuated a second time by the shadow cast by the jaw above.
  const street = smoothstep(-0.059, -0.139, place.y).mul(rear.oneMinus())
    .mul(shade.mul(0.419).add(0.697));
  const returnLight = reflectedNeck.mul(exposed).mul(1.128)
    .add(vec3(0.354, 0.338, 0.297).mul(street).mul(heat.mul(-0.884).add(1)))
    .mul(pores.mul(vec3(0.686, 0.79, 0.904)).add(vec3(0.124, 0.148, 0.137)))
    .mul(skin).mul(fleck.mul(0.273).add(1));
  // A damp band remains under the collar as the hair lifts. Its fine
  // highlights follow the neck in bind coordinates, the broader return
  // turns with the extensor muscles. Reuse the grain of the skin layer.
  const beaded = smoothstep(0.332, 0.657, fleck.add(nap.mul(0.21)));
  const skim = smoothstep(0.004, 0.064, place.x.add(fleck.mul(0.006))).mul(exposed)
    .mul(skin).mul(smoothstep(-0.027, -0.07, place.z));
  const sweat = vec3(0.946, 0.719, 0.558).mul(skim).mul(rim.mul(1.37).add(0.171))
    .mul(beaded.mul(1.174).add(fleck.mul(0.077)).add(0.114));
  const upperNeck = smoothstep(-0.019, -0.123, place.y).mul(smoothstep(0.32, 0.396, y));
  const sideNeck = smoothstep(0.018, 0.068, x).mul(smoothstep(-0.081, -0.023, base.z));
  const ground = pores.mul(vec3(0.438, 0.528, 0.683)).add(vec3(0.072, 0.041, 0.026));
  const skylight = ground.mul(upperNeck).mul(sideNeck.mul(0.77).add(0.23))
    .mul(skin).mul(0.791).mul(heat.mul(-0.941).add(1)).mul(fleck.mul(0.438).add(1));
  const dyedNeck = pores.mul(dye).mul(fleck.mul(0.154).add(1));
  const tint = mix(dyed, dyedNeck, skin);
  const occlusion = texture(shadow, positionLocal.xy.add(vec2(0.5, 0.218)).mul(vec2(1, 4 / 3))).r;
  const underCape = occlusion.mul(0.688).mul(counter).mul(printed).mul(rear);
  const cool = dot(normalWorld, vec3(-0.413, 0.617, -0.673)).max(0).pow(2);
  const relief = dot(normalWorld, vec3(0.723, 0.673, 0.153)).max(0);
  const reflection = vec3(0.92, 0.457, 0.176).mul(relief.pow(4)).mul(0.412)
    .add(vec3(0.197, 0.332, 0.639).mul(cool).mul(0.424))
    .mul(tint.add(vec3(0.043, 0.046, 0.062))).mul(counter).mul(rear).mul(printed);
  const direct = key.mul(0.59).add(silk.mul(0.48)).add(0.248).add(heat.mul(0.249));
  const bounce = vec3(0.38, 0.49, 0.83).mul(normalWorld.y.negate().max(0).mul(0.38)).add(vec3(0, 0.012, 0.034));
  const diffuse = tint.mul(mix(vec3(1), napLight, arm)).mul(vec3(1, 0.89, 0.79).mul(direct).add(bounce))
    .mul(mix(grain.mul(weave), 1, printed.mul(0.61).max(skin))).mul(seam.mul(skin.oneMinus()).mul(-0.73).add(1));
  const polished = spec.pow(68).add(back.pow(22)).mul(grain);
  const cuff = covered.mul(shoe.oneMinus());
  // A run of shallow punched holes and waxed thread follows the binding.
  const rollEdge = pattern.y.min(pattern.y.oneMinus());
  const binding = smoothstep(0.068, 0.039, rollEdge);
  const channel = smoothstep(0.008, 0.0016, abs(rollEdge.sub(0.064)));
  const threadEdge = smoothstep(0.0039, 0.0013, abs(rollEdge.sub(0.064)));
  const floss = sin(pattern.x.mul(219.91).add(rollEdge.mul(86)));
  const stitch = threadEdge.mul(smoothstep(-0.36, 0.31, floss)).mul(cuff);
  const nick = suede.r.mul(1.617).add(fleck.mul(0.415)).add(0.454).clamp(0.093, 1.31);
  const pin = binding.mul(cuff).mul(nick).mul(0.531);
  const etched = suede.r.sub(suede.b).mul(4.4).clamp(0, 1).mul(covered).max(pin);
  const brass = vec3(1, 0.66, 0.35).mul(polished.mul(1.43).add(0.024).add(pin.mul(key.mul(0.42).add(0.134)))).mul(metal.max(etched));
  // The rolled edges pick up long reflections from the bright windows
  // across the street. Let the leather and tooling break up the strip.
  const window = dot(normalWorld, vec3(-0.74, 0.49, -0.459)).clamp(0, 1);
  const shine = dot(normalWorld, cameraPosition.sub(positionWorld).normalize()
    .add(vec3(0.176, 0.908, 0.38)).normalize()).clamp(0, 1);
  const tooling = suede.r.mul(6.31).add(fleck.mul(0.29)).add(0.566).clamp(0.186, 1.67);
  const cuffLight = vec3(0.647, 0.699, 0.804).mul(shine.pow(19).mul(0.128).add(key.mul(0.038)))
    .add(vec3(1, 0.614, 0.263).mul(window.pow(11).mul(0.296).add(shine.pow(83).mul(0.319))
      .add(etched.mul(0.292).mul(key.add(0.344))))).mul(tooling).mul(cuff);
  const scratches = smoothstep(0.4, 0.68, fbm(q.mul(vec2(483, 22)))).mul(fleck.add(0.43).max(0));
  const wear = smoothstep(-0.74, -0.95, y).max(covered);
  const leatherRim = vec3(0.83, 0.41, 0.155).mul(rim.pow(5).mul(0.26).add(back.pow(5).mul(0.17)))
    .mul(wear).mul(fleck.mul(0.51).add(0.79));
  const hide = vec3(0.24, 0.24, 0.31).mul(polished.mul(0.39).add(key.mul(0.093)).add(scratches.mul(0.23)))
    .add(vec3(0.016, 0.021, 0.034).mul(grain).mul(wear)).add(leatherRim)
    .mul(leather).mul(mix(1, suede.r.mul(6.7).add(0.25), covered));
  const sheen = vec3(0.54, 0.28, 0.16).mul(skin).mul(polished.mul(0.25).add(0.042));
  const glint = wire.add(stitches.mul(0.38)).mul(key.add(back).mul(0.54).add(0.096))
    .add(rim.pow(4.5).mul(heat.mul(0.52).add(0.14)).mul(key.mul(0.48).add(back.mul(0.44)).add(0.42))).mul(grain);
  // Light arrives from the same world-space points that emit the arcs.
  // The grazing term lights the nap and the polished edges of each cuff.
  const scatter = (source: THREE.Node<'vec3'>) => {
    const travel = source.sub(positionWorld);
    const falloff = dot(travel, travel).mul(122).add(0.54).reciprocal();
    const ray = travel.normalize();
    const incidence = dot(normalWorld, ray).mul(0.72).add(0.28).max(0);
    const half = ray.add(cameraPosition.sub(positionWorld).normalize()).normalize();
    const reflection = dot(normalWorld, half).max(0).pow(24);
    const glitter = reflection.mul(etched.mul(0.89).add(0.268)).add(rim.pow(4).mul(0.29));
    return tint.mul(incidence.mul(3.21)).add(vec3(1, 0.81, 0.493).mul(glitter)).mul(falloff);
  };
  const roll = normalWorld.z.mul(0.281).add(normalWorld.y.mul(0.56)).add(back.mul(0.71)).clamp(0, 1);
  const stroke = vec3(1, 0.738, 0.371).mul(spec.pow(14).mul(0.147).add(roll.pow(9).mul(0.26)))
    .mul(fleck.mul(0.261).add(0.748)).mul(arm).mul(weave).mul(heat);
  const palm = scatter(palms[0]).add(scatter(palms[1])).mul(grain).mul(strength).mul(vec3(1.34, 0.847, 0.53));
  const hemisphere = dot(normalWorld, sun).mul(0.777).add(0.223).clamp(0, 1);
  const goldDust = vec3(1.21, 0.816, 0.453).mul(counter).mul(1.377)
    .mul(tint.mul(2.84).add(vec3(0.14, 0.12, 0.086))).mul(weave).mul(printed)
    .mul(arm.mul(0.623).add(0.377)).mul(hemisphere.pow(2.93).add(hemisphere.mul(0.396)).add(0.072))
    .mul(rim.pow(3.21).mul(2.21).add(0.777));
  const velvetRim = vec3(1.541, 1.062, 0.562).mul(hemisphere.pow(0.827)).mul(arm)
    .mul(rim.pow(2.62)).mul(printed).mul(counter).mul(1.43)
    .mul(thread.mul(0.741).add(0.387));
  const cut = smoothstep(SHOT_TIME.BOOTS + 0.43, SHOT_TIME.BOOTS + 0.03, clock).mul(cuff);
  const graze = window.pow(4).mul(1.13).add(rim.pow(4).mul(0.36));
  const bead = vec3(1, 0.646, 0.289).mul(stitch).mul(key.mul(0.673).add(0.41)).mul(0.817);
  const patina = smoothstep(-0.57, 0.559, fleck.add(nap.mul(0.42)));
  const spill = vec3(1.72, 0.568, 0.126).mul(graze).mul(patina.mul(0.91).add(0.181)).mul(1.505);
  const shineLine = vec3(0.84, 0.91, 1).mul(shine.pow(43).add(shine.pow(215).mul(2.13)))
    .mul(patina.pow(2).add(0.039)).mul(0.294);
  const glaze = vec3(1, 0.57, 0.23).mul(etched).mul(nick).mul(shine.pow(4).add(0.223)).mul(1.589);
  const worn = vec3(0.726, 0.77, 0.86).mul(fleck.mul(0.376).add(nap.mul(0.191)).add(0.687))
    .mul(channel.mul(-0.784).add(1)).mul(binding.mul(-0.313).add(1));
  const stormRay = arc.xyz.sub(positionWorld);
  const skyRay = stormRay.normalize();
  const skyHalf = skyRay.add(cameraPosition.sub(positionWorld).normalize()).normalize();
  const arcAngle = dot(normalWorld, skyRay).max(0);
  const facingArc = dot(normalWorld, skyHalf).max(0);
  const reflectionArc = facingArc.pow(27).mul(grain).mul(0.39).add(facingArc.pow(123));
  const lint = fleck.mul(0.711).add(nap.mul(0.73)).add(0.612).clamp(0, 1.53);
  const falloffArc = arc.w.div(dot(stormRay, stormRay).mul(8.336).add(0.913));
  const threads = mix(thread.mul(1.751).add(0.161), tooling, cuff);
  const arcFront = tint.mul(arcAngle.pow(2.73)).mul(vec3(2.43, 1.577, 0.979)).mul(1.169);
  const arcRim = rim.pow(3.49).mul(arcAngle).mul(3.271).mul(threads);
  const arcSpec = vec3(1.77, 1.039, 0.479).mul(arcRim.add(reflectionArc.mul(threads).mul(1.54)));
  const flare = arcFront.mul(1.261).add(arcSpec.mul(1.203)).mul(falloffArc)
    .mul(lint).mul(printed.add(cuff).add(skin.mul(0.154)).clamp(0, 1));
  const clothLight = diffuse.add(returnLight).add(sweat.mul(0.396)).add(stroke).add(reflection)
    .add(palm).add(flare).add(goldDust).add(velvetRim).add(brass).add(hide).add(cuffLight).add(sheen).add(vec3(1, 0.55, 0.19).mul(glint).mul(skin.oneMinus()))
    .add(vec3(0.023, 0.042, 0.073).mul(normalWorld.x.negate().max(0).pow(5)))
    .mul(mix(1, mix(neckShadow, 0.781, skin), panel.x.max(nape))).mul(panel.w).mul(ambient)
    .mul(shoe.mul(-0.278).add(1)).mul(underCape.oneMinus()).add(skylight)
    .mul(mix(vec3(1), worn, cut)).add(spill.add(bead).add(shineLine).add(glaze).mul(cut));
  const neck = neckSkin(place, heat, clock);
  // Locate the standing collar in the moving chest frame. Its top
  // follows the V cut on the front and runs level around the nape.
  const pt = positionLocal.div(breath);
  const turn = abs(pt.x).div(length(pt.xz).max(0.006)).clamp(0, 1);
  const front = smoothstep(0.003, 0.049, pt.z);
  const notch = abs(turn.sub(0.51)).div(0.13).pow(2).negate().exp().mul(0.009);
  const rise = front.mul(turn.pow(1.04).mul(0.086).sub(notch).sub(0.093)).add(0.419);
  const radius = front.mul(turn.div(0.52).pow(2).negate().exp()).mul(0.032).add(0.076);
  const border = vec2(turn.mul(0.093), radius.mul(turn.pow(2).oneMinus().max(0).pow(0.47)));
  const gapR = length(border).sub(length(pt.xz)).sub(0.004);
  const clearance = length(vec2(gapR, pt.y.sub(rise).max(0)));
  const wall = smoothstep(0.048, 0.001, clearance);
  const warm = vec3(0.034, 0.017, 0.009).mul(wall).mul(skin).mul(0.407).mul(heat.add(0.365));
  const fabricShadow = wall.mul(-0.397).add(1);
  const jawShadow = mix(vec3(1), shadeContact.mul(fabricShadow), skin);
  const lit = mix(clothLight, neck.lit, neck.zone.mul(skin)).mul(jawShadow);
  mat.colorNode = neck.fill(lit.add(warm), skin);
  return mat;
}

export function createFigure(fx: FxScope, parent: THREE.Group, reflect: Reflect) {
  const fire = uniform(0);
  const clock = uniform(0);
  const energy = uniform(0);
  const palms = [-1, 1].map(() => uniform(new THREE.Vector3()));
  const headSpace = uniform(new THREE.Matrix4()), jaw = uniform(new THREE.Vector3());
  const counter = uniform(0);
  const sun = uniform(new THREE.Vector3(0.39, 0.47, 0.79));
  const shadow = fx.track(new THREE.DataTexture(new Uint8Array(64 * 48), 64, 48, THREE.RedFormat));
  shadow.minFilter = shadow.magFilter = THREE.LinearFilter;
  shadow.needsUpdate = true;
  const chest = new THREE.Bone();
  const arc = uniform(new THREE.Vector4(0, 0, 0, 0));
  const suit = costume(fx, fire, energy, palms, headSpace, jaw, shadow, counter, clock, sun, uniform(chest.scale), arc);
  const figure = new THREE.Group();
  parent.add(figure);
  const { head, expression, forehead } = sculptFace(fx, fire, clock, energy, palms, arc);
  const motion = createMotion(fx);
  const cape = createCape(fx, figure, shadow, motion, reflect, sun);
  const cord = (points: [number, number, number][], radius = 0.003) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), 24, radius, 6);
  chest.add(makeYoke(fx, fire, clock, arc));
  figure.add(chest, head);
  const limbs = [-1, 1].map((s, i) => {
    const shoulder = new THREE.Bone();
    const elbow = new THREE.Bone();
    elbow.add(segment(suit, [[gauntlet(), navy]]));
    const { hand, poseHand, tips, gaps, knuckles } = createHand(fx, s, fire);
    elbow.add(hand);
    const hinge = new THREE.Bone();
    shoulder.add(elbow, hinge);
    const leg = new THREE.Bone();
    // The top of the boot rises on each side of the knee. Leather bunches
    // just above the instep and carries the seam into the moulded toe.
    const boot = loft([[-0.915, 0.037, 0.053, -0.053], [-0.847, 0.042, 0.051, -0.056],
      [-0.79, 0.045, 0.05, -0.056], [-0.628, 0.069, 0.072, -0.056],
      [-0.56, 0.071, 0.08, -0.03], [-0.512, 0.066, 0.074, 0.016], [-0.49, 0.061, 0.064, 0.024]], 48, 15);
    const hide = boot.attributes.position;
    const welt: THREE.Vector3[] = [];
    for (let i = 0; i < hide.count; i++) {
      const x = hide.getX(i), y = hide.getY(i), z = hide.getZ(i);
      const up = THREE.MathUtils.smoothstep(y, -0.586, -0.49);
      const crease = Math.exp(-(((y + 0.812) / 0.071) ** 2));
      const r = 1 + crease * (0.067 * Math.sin(187 * y + x * 43) + 0.038 * Math.cos(259 * y - 64 * x));
      const ridge = up * (Math.abs(x) * 0.68 - 0.045);
      hide.setXYZ(i, x * r, y + ridge, (z + 0.054) * r - 0.054);
      if (i >= hide.count - 48) welt.push(new THREE.Vector3(x, y + ridge, z));
    }
    boot.computeVertexNormals();
    const shin = segment(suit, [
      [loft([[-0.543, 0.059, 0.054], [-0.498, 0.064, 0.071, 0.026], [-0.452, 0.061, 0.065, 0.041],
        [-0.423, 0.058, 0.052, 0.039], [-0.396, 0.041, 0.038, 0.023]]), gold],
      [boot, navy],
      [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(welt, true), 72, 0.0028, 6, true), '#D39A55'],
      [cord([[0, -0.538, 0.088], [s * 0.046, -0.578, 0.022], [s * 0.039, -0.646, 0.004],
        [s * 0.016, -0.753, 0.001]], 0.002), '#9D713D'],
      [cord([[0, -0.538, 0.088], [-s * 0.046, -0.578, 0.022], [-s * 0.039, -0.646, 0.004],
        [-s * 0.016, -0.753, 0.001]], 0.002), '#9D713D'],
      [loft([[-0.866, 0.042, 0.056, -0.056], [-0.859, 0.043, 0.056, -0.056]]), black],
      [loft([[-0.861, 0.043, 0.056, -0.056], [-0.858, 0.043, 0.056, -0.056]]), '#A97E4A'],
    ]);
    // A flat sole on contact, a separate ankle pivot on lift-off. Broaden
    // the front of the last, then draw the leather over the ball of the foot.
    const shoe: [Part, string][] = [];
    for (const [tint, sections] of [
      [black, [[-1.0111, 0.0001, 0.0001, 0.025], [-1.011, 0.052, 0.134, 0.025], [-1.005, 0.055, 0.141, 0.026],
        [-0.992, 0.055, 0.141, 0.026], [-0.988, 0.053, 0.139, 0.026]]],
      [navy, [[-0.993, 0.052, 0.139, 0.026], [-0.981, 0.054, 0.139, 0.025],
        [-0.964, 0.052, 0.132, 0.021], [-0.952, 0.049, 0.113, 0.004],
        [-0.925, 0.045, 0.076, -0.026], [-0.89, 0.042, 0.057, -0.048], [-0.85, 0.036, 0.044, -0.054]]],
    ] as [string, Section[]][]) {
      const piece = loft(sections, 64, 5);
      const points = piece.attributes.position;
      const seam: THREE.Vector3[] = [];
      for (let i = 0; i < points.count; i++) {
        const x = points.getX(i), y = points.getY(i), z = points.getZ(i);
        const toe = THREE.MathUtils.smoothstep(z, 0.02, 0.165);
        const width = x * (0.88 + 0.53 * toe + 0.12 * THREE.MathUtils.smoothstep(z, -0.087, 0.033));
        const grooves = tint === black ? Math.cos(x * 412 + z * 313) : 0;
        const base = y + 0.007 * toe ** 3 + 0.0029 * Math.max(0, grooves) ** 4
          * THREE.MathUtils.smoothstep(-y, 1.003, 1.011);
        points.setXYZ(i, width, base, z);
        if (i >= (tint === black ? 960 : 640) && i < (tint === black ? 1024 : 704)) seam.push(new THREE.Vector3(width, base, z));
      }
      piece.computeVertexNormals();
      shoe.push([piece, tint], [new THREE.TubeGeometry(new THREE.CatmullRomCurve3(seam, true), 80,
        tint === black ? 0.0014 : 0.001, 6, true), tint === black ? '#836040' : black]);
    }
    for (const side of [-1, 1]) {
      shoe.push([cord([[side * 0.039, -0.87, -0.038], [side * 0.044, -0.924, -0.014],
        [side * 0.049, -0.968, 0.074], [side * 0.046, -0.99, 0.117]], 0.0023), black]);
    }
    const foot = segment(suit, shoe);
    foot.geometry.translate(0, 0.883, 0.054);
    foot.position.set(0, -0.423, -0.076);
    shin.add(foot);
    reflect(foot);
    reflect(shin);
    shin.geometry.translate(0, 0.46, -0.022);
    shin.position.set(0, -0.46, 0.022);
    leg.add(shin);
    leg.position.set(s * 0.072, -0.173, 0);
    figure.add(shoulder, leg);
    const reach = makeReach(s, shoulder, elbow, hand);
    return { s, shoulder, elbow, hinge, hand, poseHand, leg, shin, foot, reach, tips, gaps, knuckles, palm: palms[i].value };
  });

  const neck = new THREE.Bone();
  neck.position.z = -0.037;
  neck.scale.setScalar(1 / 0.916);
  head.add(neck);
  const textile = fx.track(suit.clone());
  const jacket = fitJacket(fx, textile, torso(), chest, limbs, gold, neck);
  trackExpression(fx, jacket, textile);
  const direction = new THREE.Vector3();
  figure.add(jacket);
  const hair = createHair(fx, head, forehead, jacket, motion, sun, arc);
  figure.add(dressWaist(fx, chest, limbs.map(({ leg }) => leg), fire, palms, limbs[0].knuckles));

  // The wrist, elbow and shoulder share a reach angle so that extension
  // never pushes the discharges away from their respective palms.
  return (time: number, pose: Performance) => {
    const { float, lift, strain, heat, wind, spread, offer, effort } = pose;
    const { PINCH, WEIGHT, OPEN, REACH, CONTACT } = SHOT_TIME;
    const close = posture(time, pose, figure, chest, head);
    clock.value = time;
    fire.value = heat;
    counter.value = time >= SHOT_TIME.REVERSE && time < SHOT_TIME.IRIS ? 1 : 0;
    if (counter.value) counterKey(time, sun.value);
    else sun.value.set(0.39, 0.47, 0.79);
    energy.value = pose.load * (0.71 - 0.19 * strain + 0.31 * lift + 0.059 * Math.sin(time * 21));
    expression(time, strain, lift);
    hair(time, heat, wind, parent.visible);
    headSpace.value.copy(head.matrixWorld).invert();
    const expressionWeights = head.morphTargetInfluences!;
    jaw.value.set(expressionWeights[0], expressionWeights[3], expressionWeights[5]);
    const dangle = 1 - THREE.MathUtils.smoothstep(time, SHOT_TIME.REVERSE, SHOT_TIME.EYES);
    for (const { s, elbow, hinge, hand, poseHand, leg, shin, foot, reach, palm } of limbs) {
      const first = s < 0 ? offer : 0;
      reach(time, pose);
      // The tip of the ulna rounds the outside of the bent arm. Follow
      // the bisector of the hinge, pulling a little cloth over the bone.
      hinge.quaternion.identity().slerp(elbow.quaternion, 0.5);
      hinge.position.set(0, -0.015, 0).applyQuaternion(elbow.quaternion);
      hinge.position.y += elbow.position.y + 0.015;
      // Resolve the forearm in the cut of this sleeve, before the
      // shoulder transform. The left arm is mirrored in bind space.
      direction.set(0, 1, 0).applyQuaternion(elbow.quaternion);
      const pinch = Math.sqrt(1 - THREE.MathUtils.smoothstep(direction.y, 0.111, 1));
      const plane = THREE.MathUtils.smoothstep(Math.atan2(direction.z, -s * direction.x), 0.655, 2.372);
      const start = s < 0 ? 0 : 2;
      jacket.morphTargetInfluences![start] = (1 - plane) * pinch;
      jacket.morphTargetInfluences![start + 1] = plane * pinch;
      const grip = (0.26 + 0.74 * effort) * (1 - spread) * (1 - first) + strain * 0.24
        + (s < 0 ? (0.284 + 0.036 * Math.sin(time * 7.3)) * close : 0) + (0.387 - s * 0.037) * lift;
      hand.localToWorld(palm.set(0, 0.071, -0.042));
      poseHand(time, grip, pose.load * (1 - 0.32 * strain), first + spread, counter.value, s < 0 ? close : 0);
      // Tuck the leading knee, drag the trailing foot. Their recovery lags
      // the chest recoil to keep the body suspended between impulses.
      const recoil = Math.exp(-(((time - CONTACT - 0.54 + 0.069 * s) / 0.33) ** 2));
      const tuck = Math.sin(Math.PI * THREE.MathUtils.smoothstep(time, OPEN + 0.13, CONTACT + 0.57));
      const stretch = THREE.MathUtils.smoothstep(time, REACH, CONTACT - 0.15)
        * (1 - THREE.MathUtils.smoothstep(time, PINCH, WEIGHT));
      leg.rotation.z = s * (0.048 + float * (0.062 - dangle * 0.124 + (0.047 - dangle * 0.035) * Math.sin(time * 1.52 + s)))
        + float * 0.047 * Math.cos(time * 1.08) + s * (0.089 * tuck + 0.037 * stretch) + 0.112 * recoil;
      const bend = float * ((s < 0 ? 0.13 : 0.49) + 0.1 * Math.sin(time * 2.02 + s)) + strain * 0.373;
      const stride = (s > 0 ? 0.389 : -0.216) * tuck + (s > 0 ? 0.156 : -0.117) * stretch;
      leg.rotation.x = -bend + 0.104 * lift - stride + (s < 0 ? 0.085 : -0.164) * recoil;
      shin.rotation.x = bend * 1.38 + lift * 0.22 + 0.364 * tuck + 0.253 * recoil + 0.114 * stretch;
      shin.rotation.y = s * (0.19 + float * (0.08 - 0.22 * dangle) + strain * 0.09);
      foot.position.y = -0.423 - 0.006 * (1 - float);
      foot.rotation.x = float * (0.52 + 0.28 * dangle + 0.08 * Math.cos(2.1 * time + s) + lift * 0.14 + 0.118 * recoil - 0.192 * tuck);
    }
    const age = time - SHOT_TIME.RELEASE;
    if (age >= 0) {
      // The point passes above the actual wrists. Put the offset through
      // the same transform as the discharge, then add the world midpoint.
      const left = palms[0].value, right = palms[1].value;
      const weight = 0.508 + 0.148 * Math.sin(age * 5.79);
      const source = arc.value.set(0, archHeight(time) + 0.196, -0.463, 0).applyMatrix4(parent.matrixWorld);
      source.x += THREE.MathUtils.lerp(left.x, right.x, weight);
      source.y += THREE.MathUtils.lerp(left.y, right.y, weight);
      source.z += THREE.MathUtils.lerp(left.z, right.z, weight);
      const hit = Math.exp(-(((age - 1.119) / 0.169) ** 2));
      const crest = Math.exp(-(((age - 2.118) / 0.214) ** 2));
      source.w = THREE.MathUtils.smoothstep(age, 0.01, 0.56) * (0.643 + 0.112 * Math.cos(age * 18.1) + 0.613 * hit + 1.114 * crest);
    } else arc.value.w = 0;
    cape(time, heat, parent.visible, limbs);
    return limbs;
  };
}
