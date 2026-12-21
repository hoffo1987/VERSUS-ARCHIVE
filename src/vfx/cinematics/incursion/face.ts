import * as THREE from 'three/webgpu';
import {
  abs, atan, attribute, cameraPosition, cross, dFdx, dFdy, dot, exp, float, hash, length, mix, modelWorldMatrix, normalWorld,
  positionGeometry, positionLocal, positionWorld,
  sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4, vertexStage,
} from 'three/tsl';
import { fbm, n2 } from '../../../engine/noise';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { faceMap, dictionMap, effortMap, calmMap, tensionMap, shoutMap, profileMap, hairlineMap, crownMap, throatMap, pores } from './atlas';
import { SHOT_TIME } from './blocking';
import { createForeheadLight } from './groom';
import { growthHeight, scalpSurface } from './scalp';
import { addTear } from './moisture';
import { addEyes } from './gaze';
import { createStubble } from './stubble';
import { createDiction } from './diction';
import { lipBoundary, neutralSkull } from './cranium';
import { trackExpression } from './poseHistory';
import { neckSkin } from './neck';

type F = THREE.Node<'float'>;

function ears(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, fire: F, openingShot: F) {
  const geo = new THREE.SphereGeometry(1, 76, 62);
  const p = geo.attributes.position, st = geo.attributes.uv;
  const join = new THREE.Float32BufferAttribute(new Float32Array(p.count * 3), 3);
  const { sample } = scalpSurface(head.geometry);
  const slope = new THREE.Euler(0.014, 0.937, -0.076);
  const pos = new THREE.Vector3(), skin = new THREE.Vector3();
  const smooth = THREE.MathUtils.smoothstep;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const outer = Math.hypot(x, y);
    const helix = smooth(y, -0.934, -0.417) * Math.exp(-(((outer - 0.852) / 0.108) ** 2));
    const concha = Math.exp(-((x + 0.17) ** 2 + (y + 0.157) ** 2) / 0.129);
    const fold = Math.exp(-(((x + 0.17 * y + 0.89 * y * y - 0.477) / 0.163) ** 2) - 3.9 * y * y);
    const crus = Math.exp(-(((y + 0.37 * x - 0.217) / 0.116) ** 2) - ((x + 0.15) / 0.52) ** 2);
    const lobe = Math.exp(-(((x + 0.043) / 0.624) ** 2) - ((y + 0.761) / 0.324) ** 2);
    // Flatten the rim where it turns into the free lobule. The notch
    // behind the tragus and the antihelix catch different directions of light.
    const notch = Math.exp(-(((x + 0.227) / 0.216) ** 2) - ((y + 0.426) / 0.139) ** 2);
    const branch = Math.exp(-(((x + y * 0.639 - 0.49) / 0.129) ** 2) - ((y - 0.314) / 0.271) ** 2);
    const tragus = Math.exp(-((x + 0.579) ** 2 + (y + 0.031) ** 2) / 0.042);
    const front = smooth(z, 0, 0.34);
    const raised = 3.48 * helix - 5.47 * concha + 2.31 * fold + 1.617 * crus + 4.164 * lobe
      + 4.1 * tragus + 1.754 * branch - 2.183 * notch;
    const across = x * (1 + y * 0.071 + 0.224 * lobe) + 0.189 * y + 0.134 * lobe;
    const depth = z * 11.63 + front * raised + 2.71 * lobe + 2.74 * Math.max(0, -x);
    pos.set(23.23 * across, y * 34.18 - lobe * 0.74, depth).applyEuler(slope);
    pos.x += 90.19;
    pos.y -= 9.84;
    pos.z += 3.53;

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
    st.setXY(i, (876 + (x + 0.128 * y) * 94) / 1254, 1 - (528 - y * 157) / 1254);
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
  const hue = mix(vec3(0.237, 0.278, 0.348), vec3(0.528, 0.709, 0.856), detail.z);
  const photo = texture(profileMap, uv()).rgb;
  const light = vec3(0.914, 0.394, 0.109).normalize();
  const cover = dot(normalWorld, light).mul(0.469).add(0.531);
  const scatter = detail.y.mul(0.41).add(0.57).mul(photo.r.mul(1.47).add(0.27)).mul(cover);
  const sheen = dot(normalWorld, cameraPosition.sub(positionWorld).normalize().add(light).normalize())
    .max(0).pow(31).mul(photo.r);
  const daylight = vec3(0.088, 0.056, 0.054).mul(scatter)
    .add(vec3(0.129, 0.112, 0.093).mul(sheen)).mul(openingShot);
  const toEye = cameraPosition.sub(positionWorld).normalize();
  const alongEar = dot(toEye, modelWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.normalize());
  const through = smoothstep(0.06, 0.807, alongEar).mul(detail.z.mul(0.527).add(0.418));
  const reflected = photo.mul(vec3(0.438, 0.397, 0.376)).add(vec3(0.043, 0.026, 0.019))
    .mul(photo.r.mul(1.171).add(0.364)).mul(through).mul(1.23).mul(openingShot);
  mat.colorNode = photo.mul(hue)
    .mul(r.mul(0.639).add(0.32).add(fire.mul(0.137)))
    .add(vec3(0.361, 0.111, 0.059).mul(backlit))
    .add(vec3(0.045, 0.043, 0.075).mul(r.pow(2)).mul(detail.z).mul(fire)).add(daylight)
    .mul(detail.z.mul(0.213).add(0.787)).mul(detail.y.mul(-0.181).add(1)).add(reflected)
    .add(photo.mul(vec3(0.291, 0.429, 0.407)).mul(through).mul(detail.z.oneMinus().mul(0.821).add(0.161)));
  mat.opacityNode = detail.x.pow(0.52);
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(geo, mat);
    ear.scale.x = s;
    // Write the helix into the depth buffer before the fine, transparent
    // strands. A curl behind the lobe must not darken the skin in front.
    ear.renderOrder = -2;
    head.add(ear);
  }
}

export function sculptFace(fx: FxScope, fire: F, clock: F, energy: F, palms: THREE.Node<'vec3'>[], canopy: THREE.Node<'vec4'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const head = new THREE.Mesh(neutralSkull.clone(), mat);
  // Both the short hairs and the skin follow the sculpt's longitude
  // table. Feather their shared edge along the changing height of the
  // sideburns instead of drawing a highlight over the whole scalp.
  const longitude: number[] = head.geometry.userData.longitude;
  const edgeY = Float32Array.from(longitude, u => 0.001 * growthHeight(((u + 0.25) % 1 - 0.5) * 2 * Math.PI));
  const heights = new Float32Array(head.geometry.attributes.position.count);
  for (let i = 0; i < heights.length; i++) heights[i] = edgeY[i % edgeY.length];
  head.geometry.setAttribute('growthY', new THREE.BufferAttribute(heights, 1));
  trackExpression(fx, head, mat);
  const diction = createDiction(fx, head, fire, lipBoundary(head.geometry));
  const blink = uniform(0), calm = uniform(0), gaze = uniform(new THREE.Vector2());
  const drop = uniform(548), shininess = uniform(0);
  const px = vec2(uv().x, uv().y.oneMinus()).mul(1254);
  const clench = uniform(0), teeth = uniform(0), outcry = uniform(0), ignition = uniform(0);
  // Register each expression to the same eye sockets and lip line.
  const orbitOffset = smoothstep(288, 438, px.y).mul(smoothstep(746, 521, px.y));
  const chin = smoothstep(490, 899, px.y);
  // Two diffusion radii. Light travels furthest under the red channel.
  // Keep the high frequencies in the outer specular layer.
  const dermis = (map: THREE.Texture, st: THREE.Node<'vec2'>) => {
    const surface = texture(map, st).rgb;
    const soft = texture(map, st).bias(float(2.243)).rgb;
    return mix(surface, soft, vec3(0.438, 0.327, 0.212));
  };
  const u = attribute('lipU', 'vec3'), v = attribute('lipV', 'vec3');
  const search = dermis(tensionMap, uv().add(vec2(u.x.sub(0.006), orbitOffset.mul(0.0058).add(v.x))));
  const shout = dermis(shoutMap, uv().add(vec2(u.z.sub(0.0014), orbitOffset.mul(0.026).add(chin.mul(0.018)).add(v.z))));
  // Keep the fold above the mouth in register with the changing nostril.
  // The actual lips have their own pigment, lining and dental arch.
  const bite = vec2(px.x.sub(636), px.y.sub(842));
  const mouth = smoothstep(271, 143, abs(bite.x)).mul(smoothstep(129, 51, abs(bite.y)));
  const clenched = uv().add(vec2(u.y, v.y));
  const press = mix(search, dermis(effortMap, clenched).mul(mouth.mul(-0.15).add(1)), teeth);
  const frontal = mix(mix(dermis(faceMap, uv()), press, clench), shout, outcry);
  // Match the temple reference to the rest pose. Do not mix the
  // eyebrows of two studies or advect the roots when the actor winces.
  const profile = attribute('profileUV', 'vec3');
  const side = dermis(profileMap, profile.xy).mul(vec3(0.807, 0.843, 0.863));
  const face = mix(frontal, side, profile.z);
  const x = positionLocal.x, y = positionLocal.y, z = positionLocal.z;
  const temple = smoothstep(0.063, 0.086, abs(x));
  const line = y.add(temple.mul(0.053));
  const growth = smoothstep(0.029, 0.059, line).mul(smoothstep(0.019, 0.058, z));
  // Match the projected hairline to the same receding curve as
  // the short roots. The displacement fades out above the brow.
  const hairHeight = attribute('growthY', 'float');
  const growthMask = smoothstep(0.029, 0.084, y).mul(smoothstep(0.053, 0.085, z));
  const recession = hairHeight.sub(0.072).max(0).mul(growthMask).mul(0.679);
  const roots = texture(hairlineMap, vec2(x.mul(4.44).add(0.505), y.sub(recession).mul(4.91).add(0.203))).rgb;
  // A third projection follows the underside of the jaw. Sample the
  // neutral positions to keep stubble fixed to the skin during speech.
  const neutral = positionGeometry;
  const underside = smoothstep(-0.078, -0.122, neutral.y)
    .mul(smoothstep(0.111, 0.08, neutral.z)).mul(smoothstep(-0.041, 0.017, neutral.z));
  const below = texture(throatMap, vec2(neutral.x.mul(4.44).add(0.501),
    neutral.z.mul(4.19).add(neutral.y.add(0.125).mul(1.37)).add(0.464))).rgb;
  const lower = mix(face, below.mul(vec3(0.97, 0.951, 0.964)), underside);
  const sample = mix(lower, roots.mul(vec3(0.847, 0.88, 0.923)), growth);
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
  // Unwrap a 67 mm patch on the neutral head so each pore follows
  // the same point on the skin through every expression.
  const roll = atan(neutral.x, neutral.z.add(0.00001)).mul(0.119);
  const reliefUV = vertexStage(vec2(roll.add(neutral.y.mul(0.186)), neutral.y.sub(roll.mul(0.157))).mul(14.98));
  const detail = texture(pores, reliefUV).rgb;
  const reliefBand = detail.g.sub(0.193).add(detail.r.sub(0.519).mul(0.38));
  const distance = length(dFdx(px)).max(length(dFdy(px)));
  const clarity = smoothstep(4.1, 0.39, distance);
  const grain = reliefBand.mul(clarity).clamp(-0.15, 0.267);
  const pore = noise.add(sample.g.mul(1.37)).mul(0.0000254).add(grain.mul(0.0000771));
  const grad = r1.mul(dFdx(pore)).add(r2.mul(dFdy(pore))).mul(det.sign());
  const coat = normalWorld.sub(grad.div(abs(det).max(0.00000000057))).normalize();
  const shine = dot(coat, view.add(key).normalize()).clamp(0, 1);
  const sweat = smoothstep(0.18, 0.43, sample.r.sub(sample.b.mul(0.46)).add(noise.mul(0.1)));
  const wet = smoothstep(0.28, 0.63, noise.add(sample.b.mul(0.35)).add(grain.mul(1.79)));
  const spec = shine.pow(58).mul(0.151).add(shine.pow(13).mul(0.036)).mul(sweat)
    .add(shine.pow(34).mul(wet).mul(0.139)).mul(0.951);
  const forehead = createForeheadLight(fx);
  // Evaluate the cast shadow in the animated forehead's coordinates.
  // Keep the eye light and wet lid out of the attenuated skin layer.
  const source = positionLocal.xy.add(uniform(forehead.slope).mul(float(0.112).sub(positionLocal.z)));
  const veilUV = source.add(vec2(0.096, 0.04)).div(vec2(0.192, 0.128));
  const contact = texture(forehead.veil, veilUV).r.mul(smoothstep(0.052, 0.098, positionLocal.z))
    .mul(smoothstep(0.093, 0.076, abs(source.x))).mul(smoothstep(-0.036, -0.02, source.y));
  const veil = contact.mul(0.568).oneMinus();
  const shadowUV = vec2(dot(positionLocal, uniform(forehead.across)), dot(positionLocal, uniform(forehead.up))).add(0.5);
  // The key's texels span 3.33 mm, larger than the triangles over
  // the brow. Interpolate this broad shadow from the vertex stage
  // and leave a fragment texture slot for the fine lip material.
  const keyShade = vertexStage(texture(forehead.map, shadowUV).level(float(0)).r)
    .setInterpolation('perspective', 'centroid');
  const transmission = keyShade.clamp(0, 1).mul(-0.74).add(1);
  const openingShot = smoothstep(SHOT_TIME.FIST + 0.35, SHOT_TIME.FIST, clock);
  const sunset = mix(vec3(0.931, 0.913, 0.912), vec3(0.681, 0.532, 0.379), openingShot)
    .mul(grazing).mul(fire.mul(0.426).add(0.668)).mul(transmission);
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
  const diffuseSky = mix(vec3(0.352, 0.517, 0.837), vec3(0.363, 0.354, 0.331), openingShot);
  const ambient = diffuseSky.mul(bounce.mul(0.68).add(0.447)).add(amber);
  const shadow = fbm(px.mul(0.0019).add(vec2(clock.mul(0.16), clock.mul(-0.34))));
  const ink = smoothstep(0.14, 0.89, shadow.add(px.y.mul(0.00035)).sub(fire.mul(1.7)));
  const interior = smoothstep(-0.019, 0.086, positionLocal.z).max(underside.mul(0.686));
  const fresnel = mix(vec3(0.079, 0.09, 0.129), vec3(1.426, 0.642, 0.23), split);
  const occlusion = smoothstep(-0.058, 0.005, positionLocal.y).mul(0.76).add(0.24).add(underside.mul(0.079));
  const rim = mix(fresnel, vec3(1.42, 0.666, 0.28), clench).mul(edge.pow(3.2))
    .mul(fire.mul(0.47).add(0.22)).mul(occlusion);
  // Match the brow and lids on the studio scan. The animated iris catches
  // a narrow line of sky before the energy fills the entire orbit.
  const extent = px.x.sub(637.5);
  const local = vec2(abs(extent).sub(178.5), px.y.sub(473));
  const iris = vec2(local.x.mul(extent.sign()), local.y).sub(gaze);
  const lid = length(vec2(local.x.mul(0.293), local.y.sub(5).add(local.x.mul(0.071))));
  const opening = smoothstep(21.3, 15.9, lid).mul(blink.oneMinus()).mul(teeth.mul(-0.52).add(1));
  const closed = dermis(calmMap, uv());
  const edgeLid = local.y.add(local.x.mul(0.07)).sub(blink.mul(67)).add(29);
  const cover = smoothstep(2, -8, edgeLid).mul(smoothstep(56, 38, lid)).mul(smoothstep(0, 0.21, blink));
  const crown = texture(crownMap, vec2(x.mul(-3.31).add(0.487),
    y.mul(3.21).add(0.474).add(z.mul(0.297)))).rgb;
  const rear = smoothstep(-0.027, -0.084, z).mul(smoothstep(-0.088, -0.061, y));
  const cap = smoothstep(0.113, 0.137, y.add(abs(x).mul(0.19))).mul(smoothstep(0.059, 0.011, z));
  const scalp = rear.max(cap);
  const rootLight = dot(normalWorld, vec3(0.46, 0.822, -0.319)).max(0);
  const occiput = crown.mul(vec3(0.294, 0.297, 0.318)).mul(rootLight.mul(0.67).add(0.298));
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
  // Use nearby lash-free skin behind the new lower fringe. The original
  // closed-eye texture takes over again as the upper lid comes down.
  const contour = local.x.div(70);
  const lashBand = local.y.add(contour.mul(9.2)).sub(contour.mul(3.28))
    .sub(contour.mul(contour).oneMinus().max(0).pow(0.764).mul(19)).sub(12.1);
  const clean = smoothstep(20.3, 10.1, abs(lashBand)).mul(smoothstep(1.141, 0.923, abs(contour)))
    .mul(clench.oneMinus()).mul(calm.oneMinus()).mul(blink.oneMinus()).mul(profile.z.oneMinus());
  const lidSkin = texture(faceMap, uv().sub(vec2(0, 0.025))).rgb.mul(vec3(1.026, 0.919, 0.943));
  const paint = attribute('vermilion', 'vec3');
  const colourLip = texture(dictionMap, paint.xy).rgb;
  const dyedLip = colourLip.mul(vec3(1.683, 1.375, 1.739)).add(vec3(0.038, 0.01, 0.013));
  const mouthSkin = mix(blend, dyedLip, paint.z.mul(0.683).mul(diction.visible.mul(0.682).add(0.318)));
  const epidermis = mix(mouthSkin, lidSkin, clean.mul(0.939));
  const luminance = dot(epidermis, vec3(0.228, 0.675, 0.097));
  const flesh = mix(epidermis, vec3(luminance), mouth.mul(0.219).add(0.126));
  const skin = mix(flesh.mul(grain.mul(1.667).add(1)), eyeball,
    opening.mul(0.64).mul(calm.oneMinus()).mul(profile.z.oneMinus()));
  // Film of perspiration in the hollows of the cheek. The moving drop
  // has a dark lower edge and a tight highlight facing the key light.
  const path = px.x.sub(901).sub(sin(px.y.mul(0.041)).mul(4)).sub(px.y.sub(545).mul(0.209));
  const bead = vec2(path, px.y.sub(drop).mul(0.77));
  const trail = exp(abs(path).mul(-0.423)).mul(smoothstep(534, 589, px.y)).mul(smoothstep(6, -6, bead.y));
  const wetSpot = smoothstep(7.8, 3.8, length(bead));
  const frost = exp(length(bead.sub(vec2(2.6, -2.95))).mul(-0.47)).mul(2.36).add(trail.mul(0.094));
  const glisten = vec3(1.19, 0.886, 0.51).mul(frost).mul(shininess).mul(openingShot.mul(-0.74).add(1));
  const soften = smoothstep(-0.58, 0.51, dot(normalWorld, key)).oneMinus().mul(sweat);
  const scatter = vec3(0.056, 0.016, 0.004).mul(soften).mul(smoothstep(0.04, 0.34, luminance));
  const floorLight = vec3(0.066, 0.051, 0.036).mul(underside)
    .mul(smoothstep(0.121, 0.084, z)).mul(smoothstep(0.001, 0.053, z));
  // Sweating starts at the brow. Anchor the menisci to the rest UVs.
  // Fade under the pixel footprint before they can scintillate in motion.
  const grid = px.div(21.3);
  const cell = dot(grid.floor(), vec2(1, 268)).add(19227).mul(4);
  const center = vec2(hash(cell.toUint()), hash(cell.add(1).toUint())).mul(0.59).add(0.205);
  const beadSize = hash(cell.add(2).toUint()).pow(2).mul(0.118).add(0.054);
  const rnd = hash(cell.add(3).toUint());
  const coord = grid.fract().sub(center).mul(vec2(1, 0.846)).div(beadSize);
  const width = length(dFdx(grid)).max(length(dFdy(grid))).div(beadSize);
  const band = smoothstep(0.013, 0.04, y).max(smoothstep(0.02, 0.061, abs(x)).mul(smoothstep(-0.008, -0.02, y)));
  const drops = smoothstep(0.814, 0.99, rnd).mul(band).mul(smoothstep(-0.089, -0.057, y))
    .mul(smoothstep(0.042, 0.078, z)).mul(smoothstep(2.42, 0.64, width));
  const beadEdge = length(coord);
  const micro = exp(length(coord.sub(vec2(view.x.mul(-0.31).add(0.22), -0.48))).mul(-3.763));
  const arcLight = exp(abs(beadEdge.sub(0.776)).mul(-9.4)).mul(smoothstep(0, 0.73, coord.y));
  const damp = vec3(1, 0.824, 0.649).mul(micro.mul(1.647).add(arcLight.mul(0.178))).mul(drops)
    .mul(grazing.add(0.381)).mul(transmission);
  // Candle-coloured transmission along the cheek and the side of the
  // nose. A moving, broken reflection comes from the finer surface layer.
  const back = vec3(-0.527, 0.192, -0.828);
  const low = dot(normalWorld, back).max(0);
  const sides = dot(coat, back.add(view).normalize()).max(0);
  const belowEye = smoothstep(0.066, -0.036, x).mul(smoothstep(0.011, 0.066, z));
  const boundary = low.mul(edge.pow(3.34)).mul(wet.mul(1.15).add(noise.mul(0.46)).add(0.576).max(0));
  const gleam = sides.pow(131).mul(0.918).add(sides.pow(30).mul(0.076)).mul(wet.add(0.18))
    .mul(smoothstep(0.226, 0.671, edge));
  const cheek = smoothstep(-0.018, -0.067, x);
  const tip = exp(length(vec2(y.add(0.041), x.add(0.013))).mul(-111));
  const ridge = cheek.mul(0.842).add(0.028).add(tip.mul(0.112));
  const sprout = positionGeometry.y.sub(hairHeight).add(noise.mul(0.0058));
  const shadeRoots = smoothstep(-0.013, 0.023, sprout).mul(smoothstep(-0.021, 0.028, z));
  const spill = shadeRoots.mul(-0.91).add(1).mul(transmission.mul(0.426).add(0.574));
  const warm = vec3(2.462, 1.101, 0.31).mul(boundary.add(gleam.mul(1.38))).mul(belowEye).mul(openingShot).mul(ridge).mul(spill);
  const haze = vec3(0.021, 0.014, 0.009).mul(openingShot).mul(interior);
  const base = skin.mul(ambient.add(sunset).add(vec3(0.173, 0.196, 0.238))).add(scatter)
    .mul(smoothstep(1.11, 0.6, beadEdge).mul(drops).mul(-0.384).add(1)).add(damp)
    .add(floorLight).mul(wetSpot.mul(shininess).mul(-0.39).add(1))
    .add(vec3(1.06, 0.838, 0.679).mul(spec).mul(transmission).mul(openingShot.mul(-0.356).add(1))).mul(ink.mul(-0.32).add(1))
    .mul(interior.mul(0.769).add(0.231)).add(rim).mul(shadeRoots.mul(-0.39).add(1)).add(radiant)
    .add(haze).add(warm).add(glisten.mul(profile.z.oneMinus())).add(film.mul(opening).mul(profile.z.oneMinus()));
  // Light from each cornea travels to the surrounding skin. The source
  // is fixed to the socket, not to the camera. The ridge of the nose
  // shields the far cheek. The lid passes more red light than the bone.
  const emitter = vec3(extent.sign().mul(0.03961).add(gaze.x.mul(0.000204)),
    gaze.y.mul(-0.000204).add(0.00083), 0.1082);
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
  const row = local.y.add(axis.mul(9.2)).sub(3).add(sin(px.x.mul(0.114)).mul(0.908));
  const bottom = row.sub(arc.mul(axis.mul(3.27).add(18.9)));
  const top = row.add(arc.mul(axis.mul(1.9).add(15.8)));
  const soft = smoothstep(73, 42, abs(local.x));
  const broken = n2(vec2(px.x.mul(0.417), clock.mul(0.31))).mul(0.68).add(0.55).clamp(0, 1);
  const strand = sin(px.x.mul(1.17)).mul(sin(px.x.mul(0.527))).mul(0.46).add(0.54);
  const tear = exp(abs(bottom.sub(2.06)).mul(-0.591)).mul(strand).mul(broken).mul(soft);
  const blood = exp(abs(bottom.sub(3.68)).mul(-0.081)).add(exp(abs(top.add(3.2)).mul(-0.124)).mul(0.71)).mul(soft);
  const crease = exp(abs(bottom.sub(19)).mul(-0.143)).mul(soft);
  const pool = exp(length(vec2(iris.x.mul(0.518), bottom.sub(61).add(local.x.mul(0.259)))).mul(-0.028));
  const subsurface = vec3(0.366, 0.061, 0.021).mul(blood).add(vec3(0.097, 0.019, 0.009).mul(crease));
  const wash = vec3(1.37, 0.693, 0.293).mul(reflected.mul(2.634).add(pool.mul(1.171)));
  const bounceLight = wash.mul(skin.add(vec3(0.027, 0.02, 0.011))).add(subsurface);
  const moisture = vec3(1, 0.703, 0.414).mul(shineLid.mul(0.72).add(tear.mul(1.137)).add(pool.mul(spec).mul(9.86)));
  const light = bounceLight.add(moisture);
  // A small residual core lives in the skin shader. At distance this
  // substitutes for the separate lenses, which leave the frame on the cut.
  const shape = smoothstep(54, 22, length(vec2(iris.x, iris.y.sub(5).mul(2.31))));
  const core = vec3(1.07, 0.671, 0.338).mul(shape.mul(2.31).add(exp(pupil.mul(-0.073)).mul(1.78)));
  const glow = fire.mul(fire.mul(0.76).add(0.24)).mul(clench.mul(-0.999).add(1)).add(ignition);
  const ignitionLight = light.add(core.mul(diction.visible.mul(-0.989).add(1)))
    .mul(glow).mul(interior).mul(blink.oneMinus()).mul(profile.z.oneMinus());
  const reply = smoothstep(SHOT_TIME.EYES - 0.53, SHOT_TIME.EYES, clock).mul(smoothstep(SHOT_TIME.OPEN + 0.368, SHOT_TIME.OPEN, clock));
  // In the pressure close-up he turns out of the street light.
  // The arc grazes the far cheek and the ridge of the nose, leaving
  // the near side in soft, cooler reflected light.
  const pressure = clench.mul(smoothstep(SHOT_TIME.RELEASE, SHOT_TIME.RELEASE - 0.07, clock));
  const sparkle = wet.mul(0.712).add(noise.mul(0.163)).add(0.319).max(0);
  const rimAngle = vec3(-0.548, 0.243, -0.799);
  const skim = dot(coat, view.add(rimAngle).normalize()).max(0).pow(121);
  const fireline = dot(normalWorld, rimAngle).max(0).mul(edge.pow(2.861)).mul(sparkle);
  const aperture = exp(length(vec2(abs(extent).sub(67).mul(0.021), local.y.sub(234).mul(0.031))).mul(-0.83));
  const hardLight = skim.mul(wet.mul(wet).mul(2.264).add(0.017)).add(fireline.mul(5.33))
    .add(gleam.mul(1.93)).add(boundary.mul(2.38)).mul(aperture.mul(-0.716).add(1));
  const reflectedGold = vec3(1.629, 0.811, 0.339).mul(hardLight).mul(pressure)
    .mul(belowEye).mul(interior).mul(ridge.add(0.12)).mul(spill);
  const daylight = mix(vec3(1), vec3(0.717, 0.678, 0.654), reply);
  const balance = daylight.mul(mix(vec3(1), vec3(0.566, 0.589, 0.598), pressure));
  // Soft return from the cape and the blue bank of clouds. Keep the
  // black level under the nose, inside the nostrils and between the lips.
  const forward = dot(normalWorld, vec3(0, 0.279, 0.957)).max(0);
  const relief = smoothstep(0.006, 0.068, luminance).mul(0.866).add(0.134);
  const silk = vec3(0.041, 0.031, 0.028).mul(forward.mul(0.329).add(0.694))
    .mul(relief).mul(pressure).mul(interior.mul(0.689).add(0.311));
  const fill = vec3(0.023, 0.016, 0.013).mul(reply).mul(interior).add(silk);
  const brim = tear.mul(interior).mul(profile.z.oneMinus()).mul(0.473);
  const sweatLight = damp.mul(0.926).add(vec3(0.834, 0.734, 0.617).mul(brim)).mul(pressure);
  const lift = smoothstep(SHOT_TIME.RELEASE, SHOT_TIME.PUSH - 0.62, clock);
  const reflectedSky = vec3(0.047, 0.037, 0.03).mul(relief).mul(interior).mul(lift)
    .mul(forward.mul(0.28).add(0.716)).add(vec3(1.317, 0.784, 0.459)
      .mul(lift).mul(fireline.mul(2.782).add(skim.mul(0.814))).mul(relief));
  // The dawn sky is broad. Its cooler return wraps past the temple and
  // along the bottom lip, while the nostrils and eye sockets stay deep.
  const turn = dot(normalWorld, vec3(-0.226, -0.309, 0.924)).mul(0.28).add(0.789).max(0);
  const dimple = smoothstep(0.014, 0.12, luminance).mul(0.743).add(0.257);
  const blush = skin.mul(vec3(0.16, 0.266, 0.379)).add(vec3(0.044, 0.035, 0.031))
    .mul(turn).mul(dimple).mul(interior.mul(0.907).add(0.093));
  const lips = vec3(0.068, 0.029, 0.027).mul(outline).mul(relief);
  const angle = smoothstep(0.012, 0.053, y).mul(0.28)
    .add(smoothstep(-0.032, -0.084, x).mul(0.327)).add(smoothstep(-0.055, -0.133, y).mul(0.577));
  // Light wraps around the cheek opposite the rising sun and through
  // the thin skin above the ear. Occlude the return at the hairline.
  const temporal = smoothstep(0.048, 0.084, x).mul(smoothstep(-0.027, 0.017, y))
    .mul(smoothstep(0.083, 0.039, y)).mul(smoothstep(-0.027, 0.041, z));
  const malar = smoothstep(-0.011, -0.052, x).mul(smoothstep(0.013, -0.031, y))
    .mul(smoothstep(-0.119, -0.069, y)).mul(smoothstep(0.041, 0.079, z));
  const wrap = vec3(0.173, 0.059, 0.031).mul(temporal.mul(1.21).add(malar.mul(0.683)))
    .mul(dimple.mul(0.561).add(0.43)).mul(spill);
  // A soft key from the open street grazes the jaw at three quarters.
  const sideGlow = dot(normalWorld, vec3(0.813, 0.329, 0.476)).mul(0.422).add(0.578);
  const sidewalk = smoothstep(-0.013, 0.039, x).mul(smoothstep(-0.013, 0.046, z))
    .mul(sideGlow).mul(dimple).mul(spill).mul(interior.mul(0.86).add(0.14));
  const skylight = vec3(0.063, 0.039, 0.032).mul(sidewalk);
  const overcast = blush.mul(vec3(0.379, 0.287, 0.253).add(vec3(angle)))
    .add(lips.mul(vec3(0.989, 0.842, 0.811))).add(wrap).add(skylight).mul(openingShot);
  // Light through the thin lower lid. A soft roll under the lashes,
  // then the redder and slightly darker fold against the cheek.
  const orbitLight = openingShot.add(reply.mul(glow.oneMinus().max(0))).mul(blink.oneMinus())
    .mul(interior).mul(profile.z.oneMinus());
  const bag = exp(abs(bottom.sub(16.6).add(noise.mul(2.84))).mul(-0.062))
    .mul(smoothstep(103, 53, abs(local.x))).mul(orbitLight);
  const lashGlow = vec3(0.097, 0.029, 0.023).mul(bag)
    .mul(grain.mul(1.02).add(1)).mul(top.add(7).mul(0.061).clamp(0, 1));
  const lowLight = vec3(0.056, 0.053, 0.062).mul(pool).mul(orbitLight)
    .mul(sparkle.mul(0.389).add(0.639)).mul(reply.mul(0.619).add(0.886));
  const wetLight = vec3(0.786, 0.689, 0.673).mul(orbitLight)
    .mul(tear.mul(0.921).add(bag.mul(smoothstep(0.278, 0.433, grain.add(noise.mul(0.29)))).mul(0.135)));
  const rollLight = lashGlow.add(lowLight).mul(0.613).add(wetLight.mul(1.235));
  const glossLip = smoothstep(0.113, 0.309, colourLip.r).mul(paint.z)
    .mul(coat.y.mul(0.529).add(0.67)).mul(sparkle.mul(0.438).add(0.616));
  const balm = vec3(0.159, 0.049, 0.061).mul(glossLip)
    .mul(openingShot.mul(0.633).add(reply.mul(0.32)).add(0.371)).mul(1.314);
  // Narrow, broken reflection on the wet lip when he bears down.
  const lipFilm = dot(coat, view.add(vec3(-0.27, 0.58, 0.674)).normalize()).max(0);
  const fleckLip = smoothstep(0.132, 0.417, colourLip.r.add(noise.mul(0.219)));
  const wetLip = vec3(1, 0.739, 0.466).mul(paint.z).mul(pressure).mul(0.136)
    .mul(lipFilm.pow(46).mul(0.731).add(0.471)).mul(fleckLip.mul(1.241).add(0.057));
  // A warm travelling streak lights the wet brow above the sockets.
  const strike = canopy.xyz.sub(positionWorld).normalize();
  const reflectionArc = dot(coat, view.add(strike).normalize()).clamp(0, 1);
  const glossArc = reflectionArc.pow(39).mul(0.482).add(reflectionArc.pow(126).mul(1.243));
  const angleArc = dot(normalWorld, strike).clamp(0, 1);
  const sheenArc = glossArc.mul(wet.mul(0.722).add(0.087))
    .add(angleArc.mul(edge.pow(3.188)).mul(sparkle.mul(2.314).add(0.218)));
  const bounceArc = skin.mul(angleArc.pow(2)).mul(0.521).add(vec3(1, 0.596, 0.268).mul(sheenArc));
  const hardEdge = reflectionArc.pow(62).mul(wet).mul(sweat).mul(0.524).add(skim.mul(sparkle));
  const sweatArc = vec3(1.177, 0.887, 0.648).mul(hardEdge).mul(1.166).mul(grain.mul(2.4).add(0.726));
  const returnArc = bounceArc.mul(0.914).add(sweatArc).mul(canopy.w).mul(interior).mul(relief);
  const complexion = base.mul(clench.mul(-0.163).add(1)).mul(balance)
    .add(fill).add(returnArc).add(reflectedGold).add(sweatLight).add(reflectedSky).add(overcast).add(rollLight).add(balm).add(wetLip);
  // Light from the open street and the sky falls into the stubble
  // under the nose. Keep this fill out of the lip seam and the nostrils.
  const moustache = smoothstep(716, 758, px.y).mul(smoothstep(862, 784, px.y))
    .mul(smoothstep(209, 98, abs(bite.x))).mul(paint.z.oneMinus());
  const jawline = smoothstep(883, 981, px.y).mul(smoothstep(1222, 1028, px.y));
  const browSoft = smoothstep(390, 451, px.y).mul(smoothstep(598, 473, px.y));
  const shadeFill = vec3(0.031, 0.0167, 0.01)
    .mul(moustache.mul(1.498).add(jawline.mul(0.781)).add(browSoft.mul(0.414)))
    .mul(openingShot).mul(interior).mul(relief.mul(0.603).add(0.397));
  // The thinner skin over the cartilages transmits more of the key.
  const nose = length(vec2(x.mul(34), y.add(0.042).mul(42))).mul(-1.296).exp()
    .mul(interior).mul(openingShot);
  const bridge = vec3(0.021, 0.0034, 0.0082).mul(nose).mul(relief);
  const bridgeShade = smoothstep(0.022, 0.005, abs(x)).mul(smoothstep(-0.062, -0.021, y))
    .mul(smoothstep(0.022, -0.017, y)).mul(openingShot).mul(interior);
  const grade = vec3(-0.042, -0.026, 0.013).mul(openingShot);
  const skyColour = vec3(0.0013, 0.0032, 0.0057).mul(openingShot).mul(interior);
  const surface = complexion.mul(grade.add(1).sub(bridgeShade.mul(0.091))).add(bridge).add(shadeFill).add(skyColour);
  // Light from the avenue under the cheekbone and a warm, narrow rim
  // on the nose and philtrum when looking across the bridge.
  const alongSkull = abs(dot(view, modelWorldMatrix.mul(vec4(1, 0, 0, 0)).xyz.normalize()));
  const profileView = smoothstep(0.39, 0.947, alongSkull).mul(openingShot);
  const hollow = smoothstep(0.054, -0.003, z).mul(smoothstep(-0.08, -0.029, z))
    .mul(smoothstep(0.096, 0.019, y)).mul(smoothstep(-0.149, -0.094, y));
  const returnGlow = vec3(0.105, 0.055, 0.031).mul(hollow).mul(0.596).mul(profileView.mul(0.63).add(0.37))
    .mul(dimple.mul(0.739).add(0.243)).mul(smoothstep(-0.127, 0.017, y).mul(-0.596).add(1.247));
  const turning = smoothstep(0.12, 0.148, z).mul(0.54).add(smoothstep(0.046, 0.109, z).mul(0.39));
  const pearl = vec3(0.892, 0.471, 0.273).mul(profileView).mul(turning)
    .mul(edge.pow(3.81)).mul(wet.mul(0.989).add(0.676)).mul(0.291);
  const scatterSoft = vec3(0.095, 0.071, 0.046).mul(profileView)
    .mul(interior).mul(relief).mul(0.219).mul(sideGlow);
  // The turning ala projects almost edge on in the frontal study. Pick
  // up its reflected colour from the sagittal projection as it turns.
  const latitude = px.y.sub(691).mul(0.917).add(691);
  const noseU = neutral.z.mul(-5390).add(875).max(101);
  const noseV = latitude.sub(smoothstep(0.132, 0.11, neutral.z).mul(4.79));
  const noseColour = texture(profileMap, vec2(noseU, noseV.negate().add(1254)).div(1254)).rgb;
  const alar = smoothstep(0.108, 0.126, neutral.z).mul(smoothstep(0.031, 0.018, abs(neutral.x)))
    .mul(smoothstep(609, 665, latitude)).mul(smoothstep(755, 718, latitude));
  const noseAngle = smoothstep(0.264, 0.89, alongSkull).mul(alar).mul(openingShot);
  const pigmentNose = noseColour.mul(vec3(1.073, 1.117, 1.295)).add(vec3(0.016, 0.01, 0.008));
  const nasal = mix(surface.add(returnGlow).add(scatterSoft), pigmentNose, noseAngle.mul(0.64));
  // Light rolls off below the jaw. Keep it attached to the local
  // muscle as the head lifts, fading through the short beard.
  const down = modelWorldMatrix.mul(vec4(0, -1, 0, 0)).xyz.normalize();
  const floor = smoothstep(0.046, 0.864, dot(normalWorld, down))
    .mul(smoothstep(-0.077, -0.123, y)).mul(smoothstep(0.119, 0.072, z));
  const contactFloor = floor.mul(0.552).mul(grain.mul(0.139).add(0.957)).clamp(0, 0.868);
  const neck = neckSkin(positionLocal, fire, clock);
  const skinSide = mix(nasal.add(pearl), neck.lit, neck.zone);
  const shelter = smoothstep(-0.027, -0.084, positionLocal.y)
    .mul(smoothstep(0.104, 0.057, positionLocal.z)).max(neck.zone);
  mat.colorNode = mix(neck.fill(skinSide.mul(contactFloor.oneMinus()), shelter).mul(veil), occiput, scalp).add(ignitionLight);
  renews(mat, fire.mul(0.35).add(blink).add(0.18).min(1));
  head.position.y = 0.492;
  ears(fx, head, fire, openingShot);
  const eyes = addEyes(fx, head, gaze, blink, glow, clench, clock, palms[0]);
  const meniscus = addTear(fx, head, glow);
  const stubble = createStubble(fx, head, fire);
  const smooth = THREE.MathUtils.smoothstep;
  return { head, forehead, expression(t: number, strain: number, lift: number) {
    const { PINCH, WEIGHT, RELEASE, PUSH } = SHOT_TIME;
    stubble.visible = t < SHOT_TIME.FIST || (t >= SHOT_TIME.EYES && t < SHOT_TIME.OPEN)
      || (t >= WEIGHT && t < PUSH);
    clench.value = smooth(t, PINCH + 0.22, WEIGHT - 0.09);
    teeth.value = smooth(t, WEIGHT + 0.71, SHOT_TIME.FAIL - 0.17);
    outcry.value = smooth(t, RELEASE - 0.06, RELEASE + 0.17)
      * (1 - smooth(t, RELEASE + 0.87, PUSH - 0.76));
    ignition.value = 0.109 * smooth(t, RELEASE + 0.51, PUSH - 0.27)
      + 0.372 * smooth(t, PUSH - 0.378, PUSH);
    const blinkAt = t - SHOT_TIME.FIST;
    const open = smooth(blinkAt, -1.32, -1.086);
    const shut = smooth(t, SHOT_TIME.STREET + 0.27, SHOT_TIME.STREET + 0.99);
    calm.value = 1 - smooth(blinkAt, -1.61, -1.224);
    // The upper lid recoils just before the answer. Close only part
    // of the aperture, leaving the glint on the lower lid in view.
    const recoil = Math.exp(-(((t - SHOT_TIME.EYES - 0.527) / 0.071) ** 2));
    const wince = Math.exp(-(((t - SHOT_TIME.FAIL - 0.396) / 0.11) ** 2));
    blink.value = 1 - open + 0.168 * recoil + 0.091 * wince;
    eyes.visible = blink.value < 0.971 && stubble.visible;
    // A brief saccade towards the rim, then down to the slipping hand.
    // The eyes lead the jaw. Settle the gaze before he answers.
    const seek = smooth(t, SHOT_TIME.EYES - 0.03, SHOT_TIME.EYES + 0.277)
      * (1 - smooth(t, SHOT_TIME.EYES + 0.417, SHOT_TIME.EYES + 0.553));
    const hand = smooth(t, WEIGHT - 0.43, WEIGHT + 0.166) * (1 - smooth(t, RELEASE - 0.324, RELEASE + 0.29));
    const flick = smooth(blinkAt, -0.719, -0.647) * (1 - smooth(blinkAt, -0.496, -0.428));
    // He notices the street to his left before his chin has caught up.
    // After the close-up the line of sight stays above the horizon even
    // while his eyelids recoil from the first reflected light.
    const street = smooth(blinkAt, -1.32, -0.91) * (1 - smooth(blinkAt, 0.21, 0.61));
    const sky = smooth(t, SHOT_TIME.IRIS, SHOT_TIME.EYES) * (1 - smooth(t, SHOT_TIME.IGNITION - 0.12, SHOT_TIME.OPEN));
    gaze.value.set(
      -5.4 + 1.82 * smooth(blinkAt, -1.07, -0.841) - 20.86 * hand + 0.78 * Math.sin(3.13 * t)
        - 3.17 * flick - 15.26 * street + 5.76 * seek + 6.43 * smooth(t, SHOT_TIME.FIST, SHOT_TIME.REVERSE) - 7.437 * sky,
      5.3 - 8.3 * smooth(blinkAt, -1.147, -0.27) - 3.8 * lift + 4.52 * hand - 1.94 * flick
        - 1.04 * street - 4.7 * seek + 2.58 * smooth(t, SHOT_TIME.EYES, SHOT_TIME.IGNITION) + (2.337 * seek - 1.239) * sky,
    );
    drop.value = 548 + 221 * smooth(t, SHOT_TIME.STREET + 0.11, SHOT_TIME.FIST + 0.11)
      + 319 * smooth(t, SHOT_TIME.EYES - 0.21, SHOT_TIME.OPEN + 0.4);
    shininess.value = shut * (1 - smooth(t, SHOT_TIME.IGNITION, SHOT_TIME.OPEN));
    const beat = (centre: number, width: number) => Math.exp(-(((t - SHOT_TIME.IGNITION - centre) / width) ** 2));
    const morph = head.morphTargetInfluences!;
    morph[1] = Math.exp(-(((blinkAt + 0.6) / 0.78) ** 2)) * 0.37 + strain * 0.691 + lift * 0.7 + beat(0.09, 0.52) * 0.35;
    morph[4] = blink.value;
    const focus = smooth(t, SHOT_TIME.IGNITION - 0.39, SHOT_TIME.IGNITION + 0.17)
      * (1 - smooth(t, SHOT_TIME.OPEN + 0.16, SHOT_TIME.REACH));
    const surprise = Math.exp(-(((blinkAt + 0.936) / 0.281) ** 2));
    const heave = Math.exp(-(((t - WEIGHT - 0.46) / 0.392) ** 2));
    morph[7] = open * (0.464 * surprise + 0.216 * (1 - smooth(blinkAt, -0.11, 0.39)) + 0.615 * seek + 0.227 * sky + focus * (0.912 + 0.073 * Math.sin(t * 13.42))
      - 0.217 * recoil + heave * 0.39 + 0.377 * clench.value * (1 - smooth(t, RELEASE, RELEASE + 0.084))
      - 0.157 * strain + 0.054 * Math.cos(5.42 * t));
    morph[3] = clench.value * (0.24 + 0.46 * teeth.value + 0.25 * strain + 0.307 * lift + 0.04 * Math.sin(t * 34));
    morph[5] = outcry.value * (0.343 + 0.213 * lift + 0.054 * Math.sin(t * 14));
    diction.update(t);
    meniscus(t);
  } };
}
