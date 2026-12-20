import * as THREE from 'three/webgpu';
import {
  abs, attribute, cameraPosition, cross, dFdx, dFdy, dot, exp, length, mix, modelWorldMatrix, normalWorld, positionLocal, positionWorld,
  sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { fbm, n2 } from '../../../engine/noise';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { faceMap, effortMap, calmMap, tensionMap, shoutMap, profileMap, hairlineMap, crownMap } from './atlas';
import { SHOT_TIME } from './blocking';
import { createForeheadLight } from './groom';
import { scalpSurface } from './scalp';
import { addEyes } from './gaze';
import { createStubble } from './stubble';
import { createDiction, seamHeight, splitLips } from './diction';
import { trackExpression } from './poseHistory';

type F = THREE.Node<'float'>;

// Elliptical sections in the coordinate system of the neutral face study.
// The depth of each feature is in scene metres.
function skull() {
  const profile = [
    [-165, 1, 0.012, -0.02], [-100, 261, 0.077, -0.089], [24, 374, 0.101, -0.112],
    [185, 425, 0.113, -0.125], [353, 422, 0.118, -0.127], [468, 416, 0.113, -0.122],
    [616, 401, 0.116, -0.106], [748, 377, 0.11, -0.091], [866, 357, 0.107, -0.061],
    [971, 267, 0.106, -0.02], [1058, 193, 0.108, 0.022], [1117, 114, 0.102, 0.058],
    [1134, 75, 0.096, 0.069], [1144, 0.4, 0.081, 0.08],
  ];
  const head = new THREE.SphereGeometry(1, 166, 132);
  const lowerEdge = splitLips(head);
  head.deleteAttribute('normal');
  const pos = head.attributes.position;
  const jaw = pos.clone();
  const effort = pos.clone();
  const lips = pos.clone();
  const grimace = pos.clone();
  const lids = pos.clone();
  const cry = pos.clone();
  const purse = pos.clone();
  const st = head.attributes.uv;
  const side = new THREE.Float32BufferAttribute(new Float32Array(pos.count * 3), 3);
  const bell = (v: number) => Math.exp(-v * v);
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < pos.count; i++) {
    const y = 489.5 - pos.getY(i) * 654.5;
    let j = 0;
    while (j < profile.length - 2 && y > profile[j + 1][0]) j++;
    const a = profile[j], b = profile[j + 1];
    const prev = profile[Math.max(0, j - 1)], next = profile[Math.min(profile.length - 1, j + 2)];
    const t = (y - a[0]) / (b[0] - a[0]);
    const value = (k: number) => {
      const m = (b[k] - prev[k]) / (b[0] - prev[0]);
      const n = (next[k] - a[k]) / (next[0] - a[0]);
      return THREE.MathUtils.lerp(a[k], b[k], t * t * (3 - 2 * t))
        + (b[0] - a[0]) * t * (1 - t) * (m * (1 - t) - n * t);
    };
    const angle = st.getX(i) * 2 * Math.PI;
    const nx = -Math.cos(angle);
    const outward = Math.sin(angle);
    const x = nx * value(1);
    const d = Math.abs(x);
    const f = (mid: number, row: number, w: number, h: number) => bell((d - mid) / w) * bell((y - row) / h);
    // Bridge, paired tip cartilages, alar wings, columella and nostril.
    // The thin plane below the tip returns to the philtrum at an angle.
    const nose = 0.0163 * f(0, 603, 59, 161) + 0.0153 * f(11, 684, 62, 68)
      + 0.0103 * f(76, 694, 43, 42) + 0.0043 * f(0, 732, 39, 39)
      - 0.0036 * f(66, 717, 28, 17) - 0.00123 * f(109, 704, 23, 36);
    const brow = 0.011 * f(163, 459 - d * 0.19, 136, 49) - 0.0124 * f(176, 483, 98, 53)
      + 0.0056 * f(177, 474, 74, 29) + 0.0017 * f(36, 397, 15, 72);
    const cheek = 0.012 * f(263, 584, 126, 112) - 0.003 * f(223, 739, 68, 87)
      - 0.002 * f(86 + (y - 696) * 0.47, 787, 29, 95);
    const muzzle = 0.0048 * f(0, 790, 131, 76) + 0.0013 * f(31, 788, 19, 51)
      + 0.0047 * f(0, 934, 142, 92);
    const mouth = muzzle + 0.0061 * f(0, 858, 153, 63) + 0.0101 * f(0, 1053, 146, 73)
      + 0.0032 * f(34, 837, 83, 24) + 0.0046 * f(0, 907, 102, 27);
    const z = THREE.MathUtils.lerp(value(3), value(2), (1 + outward) / 2)
      + (nose + brow + cheek + mouth) * Math.max(0, outward);
    const front = Math.max(0, outward);
    const lipX = x - 6, radius = Math.abs(lipX);
    const s = 489.5 - Math.cos(92 / 132 * Math.PI) * 654.5;
    const contour = (seamHeight(x) - s) * bell((y - s) / 39) * (1 - smooth(radius, 130, 186)) * smooth(front, 0.4, 0.83);
    const px = x * 0.000222, py = (473 - y - contour) * 0.000204;
    pos.setXYZ(i, px, py, z);
    // At rest the two borders touch. Open about the masseter, then
    // close only the sides of the gap as he rounds the two vowels.
    const lower = i >= lowerEdge || y > s + 0.1;
    const aperture = (1 - smooth(radius, 17, 143)) * front;
    const mandible = smooth(y, s, 970) * (0.25 + 0.75 * front);
    const gap = lower ? -0.0136 * aperture : 0.0014 * aperture;
    const arc = gap * bell((y - s) / (lower ? 101 : 49));
    const chin = lower ? mandible * (1 - aperture * bell((y - s) / 101)) : 0;
    jaw.setXYZ(i, px, py + arc - 0.0124 * chin, z - chin * 0.0038);
    const roundOff = smooth(radius, 3, 54);
    purse.setXYZ(i, px, py - arc * roundOff, z + 0.0013 * aperture * bell((y - s) / 52));
    const furrow = f(113, 398, 130, 73) * front;
    const squint = f(220, 550, 108, 61) * front;
    const snarl = f(106, 795, 78, 72) * front;
    effort.setXYZ(i, px * (1 - furrow * 0.106),
      py - 0.0045 * furrow + 0.0037 * squint + 0.004 * snarl,
      z + 0.0036 * (furrow + squint) + 0.0027 * snarl);
    const round = f(0, 865, 201, 88) * front;
    lips.setXYZ(i, px * (1 - 0.376 * round), py + (s - y) * 0.000064 * round, z + 0.0076 * round);
    // The masseter presses out against the cheeks while the alar wings
    // and one corner of the upper lip lift. Keep the teeth on the maxilla.
    const jawMuscle = f(302, 820, 91, 128) * front;
    const lipCorner = f(117, 791, 59, 57) * front * (x > 0 ? 1 : 0.29);
    const flare = f(93, 686, 48, 69) * front;
    const furrows = f(105 + 0.48 * (y - 642), 734, 22, 107) * front;
    const clench = f(11, 850, 131, 41) * front;
    grimace.setXYZ(i, px * (1 + 0.046 * jawMuscle + 0.04 * flare),
      py + 0.0029 * lipCorner + 0.0035 * flare + 0.0017 * furrows,
      z - 0.0024 * clench + 0.0031 * jawMuscle - 0.0019 * furrows + 0.0018 * lipCorner);
    const fold = f(180, 458, 79, 24) * front;
    const relax = f(128, 394, 109, 67) * front;
    lids.setXYZ(i, px, py - fold * 0.006 + relax * 0.003,
      z + 0.002 * fold - 0.0016 * relax);
    // The mandible swings about the joint below the ears. Keep the nose
    // and maxilla stationary and lift the corners of the upper lip.
    const under = smooth(y, 817, 970);
    const roll = 0.091 * under * (0.32 + 0.68 * front);
    const jawArm = z + 0.011;
    const lipLift = f(61, 781, 117, 41) * front;
    const hingeY = py + 0.037;
    cry.setXYZ(i, px * (1 - 0.032 * under),
      hingeY * Math.cos(roll) - jawArm * Math.sin(roll) - 0.037 + lipLift * 0.0039,
      jawArm * Math.cos(roll) + hingeY * Math.sin(roll) - 0.011 + lipLift * 0.002);
    // Two perpendicular views on one continuous skull. The side view
    // owns the temple, beard and underside of the jaw. Keep it tied to
    // the undeformed mandible when the jaw morphs.
    const weightSide = 1 - smooth(outward, 0.178, 0.669);
    const row = Math.min(1131, Math.abs(y + contour));
    const cheekU = 839 - z * 5450;
    const underJaw = smooth(row, 727, 1095) * smooth(cheekU, 328, 611);
    const cheekV = row - 67 * underJaw - 55 * smooth(row, 1031, 1131);
    const temple = smooth(cheekV, 251, 381) * (1 - smooth(cheekV, 654, 739));
    // Suppress the ear in the planar study. The helix is a separate
    // surface with a shadow in the concha and light through the rim.
    const u = cheekU - Math.max(0, cheekU - 697) * 0.85 * temple;
    side.setXYZ(i, Math.min(1191, u) / 1254, 1 - cheekV / 1254, weightSide);
    st.setXY(i, (x + 635) / 1254, 1 - row / 1254);
  }
  head.setAttribute('profileUV', side);
  head.morphAttributes.position = [jaw, effort, lips, grimace, lids, cry, purse];
  head.morphAttributes.normal = head.morphAttributes.position.map((target) => {
    const shape = new THREE.BufferGeometry();
    shape.setAttribute('position', target);
    shape.setIndex(head.index);
    shape.computeVertexNormals();
    return shape.attributes.normal;
  });
  head.computeVertexNormals();
  head.computeBoundingSphere();
  return head;
}


function ears(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, fire: F) {
  const geo = new THREE.SphereGeometry(1, 64, 52);
  const p = geo.attributes.position, st = geo.attributes.uv;
  const join = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3);
  const { sample } = scalpSurface(head.geometry);
  const slope = new THREE.Euler(0.022, 1.024, -0.044);
  const pos = new THREE.Vector3(), skin = new THREE.Vector3();
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const outer = Math.hypot(x, y);
    const helix = Math.exp(-(((outer - 0.852) / 0.108) ** 2));
    const concha = Math.exp(-((x + 0.17) ** 2 + (y + 0.157) ** 2) / 0.129);
    const fold = Math.exp(-(((x + 0.17 * y + 0.89 * y * y - 0.477) / 0.163) ** 2) - 3.9 * y * y);
    const crus = Math.exp(-(((y + 0.37 * x - 0.217) / 0.116) ** 2) - ((x + 0.15) / 0.52) ** 2);
    const lobe = Math.exp(-((x + 0.12) ** 2 + (y + 0.76) ** 2) / 0.12);
    const tragus = Math.exp(-((x + 0.579) ** 2 + (y + 0.031) ** 2) / 0.042);
    const front = smooth(z, 0, 0.34);
    const raised = 3.76 * helix - 6.33 * concha + 2.8 * fold + 1.49 * crus + 3.71 * lobe + 3.46 * tragus;
    const across = x * (1 + y * 0.115) + 0.247 * y;
    const depth = z * 10.77 + front * raised + 2.9 * lobe + 2.2 * Math.max(0, -x);
    pos.set(21.3 * across, y * 33.65, depth).applyEuler(slope);
    pos.x += 89.4;
    pos.y -= 10.4;
    pos.z += 6.2;

    // Find the cheek directly underneath the tragus and lobe. Roll the
    // front edge down onto the actual temple, then feather the last few
    // millimetres. Preserve the thin, backlit edge of the outer helix.
    let a = 0.76, b = 2.31;
    for (let j = 0; j < 11; j++) {
      const t = (a + b) / 2;
      sample(t, pos.y, skin);
      if (skin.z < pos.z) b = t;
      else a = t;
    }
    const before = smooth(-across, 0.14, 0.85);
    const gap = pos.x - skin.x;
    const slopeIn = before * front * (1 - smooth(gap, 3.7, 9.4));
    pos.x -= slopeIn * 0.41 * Math.max(0, gap);
    const attachment = smooth(pos.x - skin.x, -0.092, 2.86 + 1.86 * before);
    p.setXYZ(i, pos.x * 0.001, pos.y * 0.001, pos.z * 0.001);
    st.setXY(i, (878 + across * 101) / 1254, 1 - (533 - y * 159) / 1254);
    join.setXYZ(i, attachment, helix * (1 - before), front);
  }
  geo.setAttribute('auricle', join);
  geo.computeVertexNormals();
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, transparent: true, depthWrite: true, alphaTest: 0.024,
  }));
  const detail = attribute('auricle', 'vec3');
  const r = dot(normalWorld, vec3(0.69, 0.54, 0.42)).mul(0.48).add(0.52);
  const edge = dot(normalWorld, cameraPosition.sub(positionWorld).normalize()).abs().oneMinus().clamp(0, 1);
  const backlit = edge.pow(2.6).mul(fire.mul(0.18).add(0.087)).mul(detail.y.mul(0.63).add(0.37));
  const hue = mix(vec3(0.329, 0.263, 0.24), vec3(0.739, 0.671, 0.608), detail.z);
  mat.colorNode = texture(profileMap, uv()).rgb.mul(hue)
    .mul(r.mul(0.639).add(0.32).add(fire.mul(0.137))).add(vec3(0.47, 0.089, 0.021).mul(backlit));
  mat.opacityNode = detail.x;
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(geo, mat);
    ear.scale.x = s;
    head.add(ear);
  }
}

export function sculptFace(fx: FxScope, fire: F, clock: F, energy: F, palms: THREE.Node<'vec3'>[]) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const head = new THREE.Mesh(skull(), mat);
  trackExpression(fx, head, mat);
  const diction = createDiction(fx, head, fire);
  const blink = uniform(0), calm = uniform(0), gaze = uniform(new THREE.Vector2());
  const drop = uniform(548), shininess = uniform(0);
  const px = vec2(uv().x, uv().y.oneMinus()).mul(1254);
  const clench = uniform(0), teeth = uniform(0), outcry = uniform(0), ignition = uniform(0);
  // Register each expression to the same eye sockets and lip line.
  const orbitOffset = smoothstep(288, 438, px.y).mul(smoothstep(746, 521, px.y));
  const chin = smoothstep(490, 899, px.y);
  const search = texture(tensionMap, uv().add(vec2(-0.006, orbitOffset.mul(0.0058)))).rgb;
  const shout = texture(shoutMap, uv().add(vec2(-0.0014, orbitOffset.mul(0.026).add(chin.mul(0.018))))).rgb;
  // Compress the lips on contact. Do not stretch the closed bite when
  // the masseter swells, and keep some occlusion inside the mouth.
  const bite = vec2(px.x.sub(636), px.y.sub(842));
  const mouth = smoothstep(271, 143, abs(bite.x)).mul(smoothstep(129, 51, abs(bite.y)));
  const clenched = uv().add(bite.mul(vec2(0.000039, -0.000282)).mul(mouth));
  const press = mix(search, texture(effortMap, clenched).rgb.mul(mouth.mul(-0.15).add(1)), teeth);
  const frontal = mix(mix(texture(faceMap, uv()).rgb, press, clench), shout, outcry);
  // Match the temple reference to the rest pose. Do not mix the
  // eyebrows of two studies or advect the roots when the actor winces.
  const profile = attribute('profileUV', 'vec3');
  const side = texture(profileMap, profile.xy).rgb.mul(vec3(0.807, 0.843, 0.863));
  const face = mix(frontal, side, profile.z);
  const x = positionLocal.x, y = positionLocal.y, z = positionLocal.z;
  const temple = smoothstep(0.063, 0.086, abs(x));
  const line = y.add(temple.mul(0.053));
  const growth = smoothstep(0.029, 0.059, line).mul(smoothstep(0.019, 0.058, z));
  const roots = texture(hairlineMap, vec2(x.mul(4.44).add(0.505), y.mul(4.91).add(0.203))).rgb;
  const sample = mix(face, roots.mul(vec3(0.847, 0.88, 0.923)), growth);
  const split = smoothstep(239, 962, px.x);
  const view = cameraPosition.sub(positionWorld).normalize();
  const edge = abs(dot(normalWorld, view)).oneMinus().clamp(0, 1);
  const key = vec3(0.74, 0.49, 0.46);
  const grazing = dot(normalWorld, key).mul(0.83).add(0.265).clamp(0, 1);
  const bounce = dot(normalWorld, vec3(-0.88, 0.26, 0.16)).max(0);
  const noise = n2(px.mul(0.167).add(fbm(px.mul(0.017)).mul(1.02)));
  // Perturb only the specular lobe. The soft, diffuse response comes
  // from below the epidermis and keeps the larger planes of the face.
  const dx = dFdx(positionWorld), dy = dFdy(positionWorld);
  const r1 = cross(dy, normalWorld), r2 = cross(normalWorld, dx);
  const det = dot(dx, r1);
  const pore = noise.add(sample.g.mul(1.14)).mul(0.000046);
  const grad = r1.mul(dFdx(pore)).add(r2.mul(dFdy(pore))).mul(det.sign());
  const coat = normalWorld.sub(grad.div(abs(det).max(0.000000012))).normalize();
  const shine = dot(coat, view.add(key).normalize()).clamp(0, 1);
  const sweat = smoothstep(0.18, 0.43, sample.r.sub(sample.b.mul(0.46)).add(noise.mul(0.1)));
  const wet = smoothstep(0.28, 0.63, noise.add(sample.b.mul(0.35)));
  const spec = shine.pow(58).mul(0.151).add(shine.pow(13).mul(0.036)).mul(sweat)
    .add(shine.pow(34).mul(wet).mul(0.139));
  const forehead = createForeheadLight(fx);
  const shadowUV = vec2(dot(positionLocal, uniform(forehead.across)), dot(positionLocal, uniform(forehead.up))).add(0.5);
  const transmission = texture(forehead.map, shadowUV).r.mul(-0.74).add(1);
  const sunset = vec3(0.984, 0.923, 0.833).mul(grazing).mul(fire.mul(0.44).add(0.697)).mul(transmission);
  // Light follows the moving bones in the palm. The nearer hand
  // throws a much tighter reflection across the film of perspiration.
  const keyFrom = (source: THREE.Node<'vec3'>) => {
    const ray = source.sub(positionWorld);
    const falloff = dot(ray, ray).mul(37.8).add(0.79).reciprocal();
    const l = ray.normalize();
    const facing = dot(normalWorld, l).mul(0.74).add(0.26).max(0);
    const highlight = dot(coat, view.add(l).normalize()).max(0);
    const flash = highlight.pow(22).mul(0.32).add(highlight.pow(74).mul(1.71));
    return vec2(facing, flash.mul(wet.mul(0.68).add(0.32))).mul(falloff);
  };
  const palm = keyFrom(palms[0]).add(keyFrom(palms[1])).mul(energy);
  const amber = vec3(1.43, 0.893, 0.464).mul(palm.x.mul(1.97));
  const radiant = vec3(1, 0.646, 0.37).mul(palm.y).mul(sweat);
  const ambient = vec3(0.39, 0.481, 0.573).mul(bounce.mul(0.72).add(0.39)).add(amber);
  const shadow = fbm(px.mul(0.0019).add(vec2(clock.mul(0.16), clock.mul(-0.34))));
  const ink = smoothstep(0.14, 0.89, shadow.add(px.y.mul(0.00035)).sub(fire.mul(1.7)));
  const interior = smoothstep(-0.019, 0.086, positionLocal.z);
  const fresnel = mix(vec3(0.079, 0.09, 0.129), vec3(1.426, 0.642, 0.23), split);
  const occlusion = smoothstep(-0.058, 0.005, positionLocal.y).mul(0.76).add(0.24);
  const rim = mix(fresnel, vec3(1.42, 0.666, 0.28), clench).mul(edge.pow(3.2))
    .mul(fire.mul(0.47).add(0.22)).mul(occlusion);
  // Match the brow and lids on the studio scan. The animated iris catches
  // a narrow line of sky before the energy fills the entire orbit.
  const extent = px.x.sub(637.5);
  const local = vec2(abs(extent).sub(178.5), px.y.sub(473));
  const iris = vec2(local.x.mul(extent.sign()), local.y).sub(gaze);
  const lid = length(vec2(local.x.mul(0.293), local.y.sub(5).add(local.x.mul(0.071))));
  const opening = smoothstep(21.3, 15.9, lid).mul(blink.oneMinus()).mul(teeth.mul(-0.52).add(1));
  const closed = texture(calmMap, uv()).rgb;
  const edgeLid = local.y.add(local.x.mul(0.07)).sub(blink.mul(67)).add(29);
  const cover = smoothstep(2, -8, edgeLid).mul(smoothstep(56, 38, lid)).mul(smoothstep(0, 0.21, blink));
  const crown = texture(crownMap, vec2(x.mul(-3.31).add(0.487),
    y.mul(3.21).add(0.474).add(z.mul(0.297)))).rgb;
  const rear = smoothstep(-0.027, -0.084, z).mul(smoothstep(-0.088, -0.061, y));
  const cap = smoothstep(0.113, 0.137, y.add(abs(x).mul(0.19))).mul(smoothstep(0.059, 0.011, z));
  const scalp = rear.max(cap);
  const rootLight = dot(normalWorld, vec3(0.46, 0.822, -0.319)).max(0);
  const occiput = crown.mul(vec3(0.46, 0.41, 0.378)).mul(rootLight.mul(0.73).add(0.43));
  const pupil = length(iris);
  const lens = smoothstep(32, 27, pupil);
  const orbit = iris.div(pupil.max(0.1));
  const thread = fbm(orbit.mul(24).add(pupil.mul(0.067)));
  const colour = mix(vec3(0.043, 0.061, 0.08), vec3(0.161, 0.232, 0.252), thread.mul(0.6).add(0.4));
  const irisColour = colour.mul(smoothstep(31, 21, pupil)).mul(smoothstep(11, 14, pupil));
  const reflect = length(iris.sub(vec2(-8.1, -3.4))).mul(-0.478).exp().mul(1.08);
  const wetline = exp(abs(iris.y.add(2).add(iris.x.mul(0.11))).mul(-0.92)).mul(lens);
  const film = vec3(1, 0.805, 0.47).mul(wetline.mul(0.137).add(reflect.mul(1.71)));
  const eyeball = mix(vec3(0.194, 0.166, 0.145), irisColour, lens).mul(local.y.mul(0.01).add(0.49));
  const outline = smoothstep(188, 128, abs(bite.x)).mul(smoothstep(83, 44, abs(bite.y.sub(28))));
  const blend = mix(sample, closed, calm.max(cover).max(outline.mul(diction.visible)).mul(profile.z.oneMinus()).mul(growth.oneMinus()));
  const luminance = dot(blend, vec3(0.228, 0.675, 0.097));
  const flesh = mix(blend, vec3(luminance), mouth.mul(0.088).add(0.126));
  const skin = mix(flesh, eyeball, opening.mul(0.64).mul(calm.oneMinus()).mul(profile.z.oneMinus()));
  // Film of perspiration in the hollows of the cheek. The moving drop
  // has a dark lower edge and a tight highlight facing the key light.
  const path = px.x.sub(901).sub(sin(px.y.mul(0.041)).mul(4)).sub(px.y.sub(545).mul(0.209));
  const bead = vec2(path, px.y.sub(drop).mul(0.77));
  const trail = exp(abs(path).mul(-0.423)).mul(smoothstep(534, 589, px.y)).mul(smoothstep(6, -6, bead.y));
  const wetSpot = smoothstep(7.8, 3.8, length(bead));
  const frost = exp(length(bead.sub(vec2(2.6, -2.95))).mul(-0.47)).mul(2.36).add(trail.mul(0.094));
  const glisten = vec3(1.19, 0.886, 0.51).mul(frost).mul(shininess);
  const soften = smoothstep(-0.58, 0.51, dot(normalWorld, key)).oneMinus().mul(sweat);
  const scatter = vec3(0.056, 0.016, 0.004).mul(soften).mul(smoothstep(0.04, 0.34, luminance));
  const base = skin.mul(ambient.add(sunset).add(vec3(0.179, 0.163, 0.16))).add(scatter)
    .mul(wetSpot.mul(shininess).mul(-0.39).add(1))
    .add(vec3(1.27, 0.84, 0.59).mul(spec).mul(transmission)).mul(ink.mul(-0.36).add(1))
    .mul(interior.mul(0.769).add(0.231)).add(rim).add(radiant).add(glisten.mul(profile.z.oneMinus())).add(film.mul(opening).mul(profile.z.oneMinus()));
  // Light from each cornea travels to the surrounding skin. The source
  // is fixed to the socket, not to the camera. The ridge of the nose
  // shields the far cheek. The lid passes more red light than the bone.
  const emitter = vec3(extent.sign().mul(0.03961).add(gaze.x.mul(0.000204)),
    gaze.y.mul(-0.000204).add(0.00083), 0.1056);
  const delta = emitter.sub(positionLocal);
  const lightDir = modelWorldMatrix.mul(vec4(delta, 0)).xyz.normalize();
  const incidence = dot(lightDir, normalWorld);
  const cosH = dot(coat, lightDir.add(view).normalize()).max(0);
  const radius = dot(delta, delta);
  const falloff = radius.mul(2740).add(1).reciprocal();
  const reflected = incidence.mul(0.89).add(0.403).max(0).mul(falloff).mul(falloff);
  const shineLid = cosH.pow(19).mul(1.43).add(cosH.pow(63).mul(3.91)).mul(falloff)
    .mul(wet.mul(0.827).add(0.173)).mul(smoothstep(-0.37, 0.28, incidence));

  // Trace the upper and lower margins of the actual lens, including the
  // slope at the inner corner and the meniscus across the lower lashes.
  const axis = local.x.add(2).div(70).clamp(-1, 1);
  const arc = axis.mul(axis).oneMinus().pow(0.764);
  const row = local.y.add(axis.mul(9.2)).sub(3);
  const bottom = row.sub(arc.mul(axis.mul(3.27).add(18.9)));
  const top = row.add(arc.mul(axis.mul(1.9).add(15.8)));
  const soft = smoothstep(97, 52, abs(local.x));
  const strand = sin(local.x.mul(1.7)).mul(sin(local.x.mul(0.531))).mul(0.36).add(0.67);
  const tear = exp(abs(bottom.sub(1.1)).mul(-0.92)).mul(strand).mul(soft);
  const blood = exp(abs(bottom.sub(3.68)).mul(-0.081)).add(exp(abs(top.add(3.2)).mul(-0.124)).mul(0.71)).mul(soft);
  const crease = exp(abs(bottom.sub(19)).mul(-0.143)).mul(soft);
  const pool = exp(length(vec2(iris.x.mul(0.63), bottom.sub(48).add(local.x.mul(0.159)))).mul(-0.024));
  const subsurface = vec3(0.407, 0.083, 0.024).mul(blood).add(vec3(0.074, 0.021, 0.008).mul(crease));
  const wash = vec3(1.37, 0.693, 0.293).mul(reflected.mul(2.94).add(pool.mul(1.097)));
  const bounceLight = wash.mul(skin.add(vec3(0.027, 0.02, 0.011))).add(subsurface);
  const moisture = vec3(1, 0.703, 0.414).mul(shineLid.add(tear.mul(1.86)).add(pool.mul(spec).mul(9.63)));
  const light = bounceLight.add(moisture);
  // A small residual core lives in the skin shader. At distance this
  // substitutes for the separate lenses, which leave the frame on the cut.
  const shape = smoothstep(54, 22, length(vec2(iris.x, iris.y.sub(5).mul(2.31))));
  const core = vec3(1.07, 0.671, 0.338).mul(shape.mul(2.31).add(exp(pupil.mul(-0.073)).mul(1.78)));
  const glow = fire.mul(fire.mul(0.76).add(0.24)).mul(clench.mul(-0.999).add(1)).add(ignition);
  const ignitionLight = light.add(core.mul(diction.visible.mul(-0.936).add(1)))
    .mul(glow).mul(interior).mul(blink.oneMinus()).mul(profile.z.oneMinus());
  mat.colorNode = mix(base.mul(clench.mul(-0.163).add(1)), occiput, scalp).add(ignitionLight);
  renews(mat, fire.mul(0.35).add(blink).add(0.18).min(1));
  head.position.y = 0.492;
  ears(fx, head, fire);
  const eyes = addEyes(fx, head, gaze, blink, glow, clench, clock);
  const stubble = createStubble(fx, head, fire);
  const smooth = THREE.MathUtils.smoothstep;
  return { head, forehead, expression(t: number, strain: number, lift: number) {
    const { PINCH, WEIGHT, RELEASE, PUSH } = SHOT_TIME;
    stubble.visible = t < SHOT_TIME.FIST || (t >= SHOT_TIME.EYES && t < SHOT_TIME.OPEN)
      || (t >= WEIGHT && t < RELEASE);
    clench.value = smooth(t, PINCH + 0.22, WEIGHT - 0.09);
    teeth.value = smooth(t, WEIGHT + 0.71, SHOT_TIME.FAIL - 0.17);
    outcry.value = smooth(t, RELEASE - 0.06, RELEASE + 0.17)
      * (1 - smooth(t, RELEASE + 0.87, PUSH - 0.76));
    ignition.value = smooth(t, RELEASE + 0.51, PUSH - 0.27) * 0.379;
    const blinkAt = t - SHOT_TIME.FIST;
    const open = smooth(blinkAt, -1.32, -1.086);
    const shut = smooth(t, SHOT_TIME.STREET + 0.27, SHOT_TIME.STREET + 0.99);
    calm.value = 1 - smooth(blinkAt, -1.61, -1.224);
    blink.value = 1 - open;
    eyes.visible = blink.value < 0.971 && stubble.visible;
    // A brief saccade towards the rim, then down to the slipping hand.
    // The eyes lead the jaw. Settle the gaze before he answers.
    const seek = smooth(t, SHOT_TIME.EYES - 0.03, SHOT_TIME.EYES + 0.277)
      * (1 - smooth(t, SHOT_TIME.EYES + 0.417, SHOT_TIME.EYES + 0.553));
    const hand = smooth(t, WEIGHT - 0.43, WEIGHT + 0.166) * (1 - smooth(t, SHOT_TIME.FAIL + 0.278, RELEASE));
    gaze.value.set(-5.4 + 8.3 * smooth(blinkAt, -1.07, -0.841) - 15.6 * hand + 0.78 * Math.sin(3.13 * t)
      + 4.7 * seek, 5.3 - 8.3 * smooth(blinkAt, -1.147, -0.27) - 3.8 * lift + 6.29 * hand - 4.7 * seek);
    drop.value = 548 + 221 * smooth(t, SHOT_TIME.STREET + 0.11, SHOT_TIME.FIST + 0.11)
      + 319 * smooth(t, SHOT_TIME.EYES - 0.21, SHOT_TIME.OPEN + 0.4);
    shininess.value = shut * (1 - smooth(t, SHOT_TIME.IGNITION, SHOT_TIME.OPEN));
    const beat = (centre: number, width: number) => Math.exp(-(((t - SHOT_TIME.IGNITION - centre) / width) ** 2));
    diction.update(t);
    const morph = head.morphTargetInfluences!;
    morph[1] = Math.exp(-(((blinkAt + 0.6) / 0.78) ** 2)) * 0.37 + strain * 0.84 + lift * 0.7 + beat(0.09, 0.52) * 0.35;
    morph[4] = blink.value;
    morph[3] = clench.value * (0.24 + 0.46 * teeth.value + 0.25 * strain + 0.04 * Math.sin(t * 34));
    morph[5] = outcry.value * (0.343 + 0.213 * lift + 0.054 * Math.sin(t * 14));
  } };
}
