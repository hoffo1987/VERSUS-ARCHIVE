import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, dot, length, mix, normalView, normalWorld,
  positionViewDirection, positionWorld, sin, smoothstep, texture, uniform, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { twill, bracer, bootMap, tailoring, collarMap } from './atlas';
import { fbm } from '../../../engine/noise';
import { createCape } from './cape';
import { sculptFace } from './face';
import { fitJacket } from './jacket';
import { makeReach } from './reach';
import { createHand } from './hand';
import { dressWaist } from './waist';
import { makeYoke } from './yoke';
import { createHair } from './hair';
import { SHOT_TIME, type Performance } from './blocking';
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
      p.setZ(i, z - nape * (0.004 * band - 0.002 * bell(x / 0.013)));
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
    const throat = 0.008 * bell(x / 0.017) * bell((y - 0.392) / 0.021);
    const ripples = Math.sin(268 * y + x * 50 + 0.5 * Math.sin(x * 66))
      * (0.0016 * bell((y + 0.032) / 0.028) + 0.0014 * bell((x - 0.145) / 0.032) * bell((y - 0.082) / 0.095));
    p.setZ(i, z + (chest + abs + ribs + tendon + throat + clavicle + ripples - groove) * THREE.MathUtils.smoothstep(z, 0, 0.058));
  }
  geo.computeVertexNormals();
  return geo;
}

function gauntlet() {
  const shape = loft([
    [0.048, 0.052, 0.057], [0.051, 0.066, 0.069], [0.057, 0.067, 0.071],
    [0.061, 0.064, 0.068], [0.076, 0.065, 0.069], [0.094, 0.065, 0.071, 0.002],
    [0.118, 0.061, 0.069, 0.002], [0.152, 0.056, 0.061], [0.188, 0.047, 0.051],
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
    const t = (y - 0.048) / 0.219;
    const a = Math.atan2(x, z);
    const turn = Math.abs(a) / Math.PI;
    const ratio = THREE.MathUtils.clamp(a / Math.PI, -0.5, 0.5);
    const roll = Math.cos(3 * a + 8.57 * y) + 0.33 * Math.sin(6 * a - 7.23 * y);
    const muscle = bell((t - 0.31) / 0.273) * Math.sin(a - 0.7);
    const w = 1 + 0.031 * roll + 0.061 * muscle + 0.033 * Math.cos(y * 318 + a * 2) * bell((t - 0.84) / 0.094);
    const fold = 0.006 * Math.sin(a - 0.31) * t ** 3 + 0.011 * Math.cos(a) * (1 - t) ** 2;
    const dart = 1 + 0.042 * bell((turn - 0.34 + 0.33 * t) / 0.025);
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

function costume(fx: FxScope, heat: F, strength: F, palms: THREE.Node<'vec3'>[]) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const rim = abs(dot(normalView, positionViewDirection)).oneMinus().clamp(0, 1);
  const cloth = attribute('color', 'vec3');
  const panel = attribute('panel', 'vec4');
  const base = attribute('cut', 'vec3');
  const leather = panel.z.negate().clamp(0, 1), metal = panel.z.max(0);
  const pattern = attribute('pattern', 'vec3');
  const tailored = texture(tailoring, pattern.xy).rgb;
  const boot = texture(bootMap, pattern.xy).rgb;
  const shoe = smoothstep(1, 2, pattern.z.negate());
  const suede = mix(texture(bracer, pattern.xy).rgb, boot.mul(vec3(0.693, 0.798, 0.993)), shoe);
  const covered = pattern.z.negate().clamp(0, 1);
  const x = abs(base.x), y = base.y;
  const q = base.xy.add(base.z.mul(vec2(0.74, 0.52)));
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
  const printed = pattern.z.max(0).mul(skin.oneMinus());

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
  const thread = texture(twill, base.xy.mul(3.83).add(base.z.mul(vec2(1.21, 0.79))).add(nap.mul(0.002))).r;
  const weave = mix(1, thread.mul(1.72).add(0.365), metal.max(leather).max(skin).oneMinus());
  const neckline = vec2(base.x.mul(1.63).add(0.501), y.sub(0.296).mul(2.14).add(0.604));
  const pores = texture(collarMap, neckline).rgb;
  const lining = mix(cloth, suede.mul(vec3(1.29, 1.24, 1.33)), covered);
  const dyed = mix(lining, tailored.mul(vec3(0.947, 1.02, 1.38)).add(vec3(0.002, 0.004, 0.011)), printed);
  // Sample the uninterrupted central skin of the neckline on the back
  // and sides. Suppress the fabric grain and metal glints on living skin.
  const sideSkin = texture(collarMap, vec2(base.x.mul(0.83).add(base.z.mul(0.37)).add(0.49),
    y.sub(0.31).mul(1.16).add(0.719))).rgb;
  const dyedNeck = mix(pores.mul(vec3(1.16, 1.12, 1.09)), sideSkin.mul(vec3(1.023, 0.954, 0.932)), nape)
    .mul(fleck.mul(0.11).add(1));
  const tint = mix(dyed, dyedNeck, skin);
  const direct = key.mul(0.59).add(silk.mul(0.48)).add(0.248).add(heat.mul(0.249));
  const bounce = vec3(0.38, 0.49, 0.83).mul(normalWorld.y.negate().max(0).mul(0.38)).add(vec3(0, 0.012, 0.034));
  const diffuse = tint.mul(vec3(1, 0.89, 0.79).mul(direct).add(bounce))
    .mul(mix(grain.mul(weave), 1, printed.mul(0.61).max(skin))).mul(seam.mul(skin.oneMinus()).mul(-0.73).add(1));
  const polished = spec.pow(68).add(back.pow(22)).mul(grain);
  const cuffs = smoothstep(0.0026, 0.00068, abs(y.sub(0.244)).min(abs(y.sub(0.206))).min(abs(y.sub(0.058))));
  const pin = cuffs.mul(covered).mul(shoe.oneMinus());
  const etched = suede.r.sub(suede.b).mul(4.4).clamp(0, 1).mul(covered).max(pin);
  const brass = vec3(1, 0.66, 0.35).mul(polished.mul(1.43).add(0.024).add(pin.mul(key.mul(0.42).add(0.134)))).mul(metal.max(etched));
  // The rolled edges pick up long reflections from the bright windows
  // across the street. Let the leather and tooling break up the strip.
  const cuff = covered.mul(shoe.oneMinus());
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
  const palm = scatter(palms[0]).add(scatter(palms[1])).mul(grain).mul(strength).mul(vec3(1.34, 0.847, 0.53));
  mat.colorNode = diffuse.add(palm).add(brass).add(hide).add(cuffLight).add(sheen).add(vec3(1, 0.55, 0.19).mul(glint).mul(skin.oneMinus()))
    .add(vec3(0.023, 0.042, 0.073).mul(normalWorld.x.negate().max(0).pow(5)))
    .mul(mix(1, neckShadow, panel.x.max(nape))).mul(panel.w).mul(ambient)
    .mul(shoe.mul(-0.278).add(1));
  return mat;
}

export function createFigure(fx: FxScope, parent: THREE.Group) {
  const fire = uniform(0);
  const clock = uniform(0);
  const energy = uniform(0);
  const palms = [-1, 1].map(() => uniform(new THREE.Vector3()));
  const suit = costume(fx, fire, energy, palms);
  const figure = new THREE.Group();
  parent.add(figure);
  const { head, expression, forehead } = sculptFace(fx, fire, clock, energy, palms);
  const hair = createHair(fx, head, forehead);
  const cape = createCape(fx, figure);
  const cord = (points: [number, number, number][], radius = 0.003) =>
    new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z))), 24, radius, 6);
  const chest = new THREE.Bone();
  chest.add(makeYoke(fx, fire));
  figure.add(chest, head);
  const limbs = [-1, 1].map((s, i) => {
    const shoulder = new THREE.Bone();
    shoulder.position.set(s * 0.223, 0.267, 0);
    const elbow = new THREE.Bone();
    elbow.add(segment(suit, [[gauntlet(), navy]]));
    elbow.position.y = 0.305;
    const { hand, poseHand, tips } = createHand(fx, s, fire);
    hand.position.y = 0.25;
    elbow.add(hand);
    shoulder.add(elbow);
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
    shin.geometry.translate(0, 0.46, -0.022);
    shin.position.set(0, -0.46, 0.022);
    leg.add(shin);
    leg.position.set(s * 0.072, -0.173, 0);
    figure.add(shoulder, leg);
    const reach = makeReach(s, shoulder, elbow, hand);
    return { s, shoulder, elbow, hand, poseHand, leg, shin, foot, reach, tips, palm: palms[i].value };
  });

  const neck = new THREE.Bone();
  neck.position.z = -0.037;
  neck.scale.setScalar(1 / 0.916);
  head.add(neck);
  figure.add(fitJacket(fx, suit, torso(), chest, limbs, gold, neck));
  figure.add(dressWaist(fx, chest, limbs.map(({ leg }) => leg), fire, palms));

  // The wrist, elbow and shoulder share a reach angle so that extension
  // never pushes the discharges away from their respective palms.
  return (time: number, pose: Performance) => {
    const { float, brace, lift, strain, shake, heat, wind, rise, spread, offer, fail, effort, look, tilt } = pose;
    const { PINCH, WEIGHT, FAIL, RELEASE, OPEN, REACH, CONTACT } = SHOT_TIME;
    const { gather, climb, catchFall } = pose;
    const close = THREE.MathUtils.smoothstep(time, PINCH, WEIGHT - 0.1) * (1 - THREE.MathUtils.smoothstep(time, FAIL, RELEASE + 0.3));
    clock.value = time;
    fire.value = heat;
    energy.value = pose.load * (0.71 - 0.19 * strain + 0.31 * lift + 0.059 * Math.sin(time * 21));
    const breath = Math.sin(time * 2.5) * 0.5 + 0.5;
    figure.position.y = rise;
    // Keep his weight over the opposite hip as the upper body sweeps
    // under the working hand. Drift stops when the second arm takes hold.
    const sway = Math.sin(Math.PI * THREE.MathUtils.smoothstep(time, OPEN - 0.07, CONTACT - 0.04));
    figure.position.x = -0.127 * sway + 0.037 * catchFall;
    figure.rotation.y = Math.sin(time * 1.53) * 0.077 * float + (1 - float) * 0.058 + 0.263 * offer + 0.126 * fail - 0.136 * sway + 0.116 * catchFall;
    figure.rotation.z = Math.sin(time * 2.38) * 0.035 * float + 0.048 * strain + 0.082 * fail - 0.086 * offer + 0.081 * gather - 0.062 * catchFall;
    figure.rotation.x = -0.07 * offer + 0.102 * fail - 0.106 * lift + 0.061 * gather - 0.078 * climb + 0.109 * catchFall;
    chest.scale.set(1 + 0.021 * strain + 0.014 * breath, 1 + 0.035 * lift - 0.04 * strain + 0.012 * breath,
      1 + 0.054 * brace + 0.031 * breath);
    head.position.y = 0.486 + 0.007 * breath - 0.017 * strain + 0.012 * lift - 0.014 * catchFall;
    head.rotation.x = 0.25 - 0.123 * look - 0.257 * tilt + shake * 0.026 + lift * 0.054 + strain * 0.208
      - brace * 0.153 + 0.019 * Math.sin(time * 1.73);
    head.rotation.y = -0.21 + 0.36 * look - 0.14 * float + Math.sin(time * 1.74) * 0.041
      - offer * 0.244 - 0.128 * fail - 0.953 * close + 0.284 * lift + 0.176 * sway - 0.185 * catchFall;
    head.scale.setScalar(0.916);
    head.rotation.z = Math.sin(time * 1.98) * 0.027 - 0.067 * strain + 0.314 * close + 0.105 * lift;
    // Pivot below the ear. The chin must clear the collar as he bows.
    head.position.x = 0.024 * Math.sin(head.rotation.y);
    head.position.z = 0.01 + 0.024 * Math.cos(head.rotation.y) + 0.061 * Math.sin(head.rotation.x);
    expression(time, strain, lift);
    hair(time, heat, wind, lift, strain);
    const dangle = 1 - THREE.MathUtils.smoothstep(time, SHOT_TIME.REVERSE, SHOT_TIME.EYES);
    for (const { s, shoulder, elbow, hand, poseHand, leg, shin, foot, reach, palm } of limbs) {
      const first = s < 0 ? offer : 0;
      const rest = Math.PI - 0.138 - 0.313 * effort - 0.736 * float - 0.037 * breath;
      // Draw the forearm in as the digits close, ending just clear of
      // the outer thigh panel. The opposite arm settles behind the hip.
      const cock = effort * (1 - float);
      shoulder.position.z = (s > 0 ? -0.131 : -0.019) * cock;
      shoulder.rotation.set(-0.116 + 0.34 * float + (s < 0 ? 0.194 : 0.097) * cock, 0, -s * rest);
      elbow.rotation.set((1 - float) * (0.373 + effort * (s < 0 ? 0.326 : -0.163)), 0,
        s * (-0.15 - (s < 0 ? 1.061 : 0.47) * effort + float * 1.54), 'ZXY');
      hand.rotation.set(-0.096 + 0.23 * float - 0.14 * effort * (1 - float),
        -s * (0.67 - 0.16 * float) + (s < 0 ? 0.181 * cock : 0), s * (0.26 - 0.31 * float), 'ZXY');
      reach(time, pose);
      const grip = (0.26 + 0.74 * effort) * (1 - spread) * (1 - first) + strain * 0.24
        + (s < 0 ? (0.284 + 0.036 * Math.sin(time * 7.3)) * close : 0) + (0.43 - s * 0.025) * lift;
      hand.localToWorld(palm.set(0, 0.071, -0.042));
      poseHand(time, grip, pose.load * (1 - 0.32 * strain), first + spread);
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
    cape(time, heat, wind, lift, strain, parent.visible, limbs);
    return limbs;
  };
}
