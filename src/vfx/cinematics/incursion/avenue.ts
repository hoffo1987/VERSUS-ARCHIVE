import * as THREE from 'three/webgpu';
import {
  abs, attribute, dot, exp, length, mix, normalWorld, positionLocal, sin, smoothstep,
  texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fbm } from '../../../engine/noise';
import { distantPaving, eclipseAt } from './horizon';
import { createSkyline, throughDust } from './skyline';
import { createFallout } from './fallout';
import { west } from './atlas';
import { SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

/** Project the west elevation from a point on the axis of the street.
 * Breakpoints in the survey are corners of the buildings. Depth changes
 * at the line of parked cars and falls away to the distant spires. */
function streetscape() {
  const fronts = [
    [-900, 0.295], [0, 0.316], [186, 0.358], [461, 0.409], [482, 0.546], [606, 0.582],
    [630, 0.654], [710, 0.688], [740, 0.783], [812, 0.806], [855, 0.888], [907, 0.962],
    [948, 1], [1104, 1], [1160, 0.892], [1229, 0.817], [1311, 0.741],
    [1335, 0.65], [1434, 0.594], [1462, 0.458], [1600, 0.413], [1774, 0.349], [2680, 0.31],
  ];
  const smooth = THREE.MathUtils.smoothstep;
  const lerp = THREE.MathUtils.lerp;
  const geo = new THREE.PlaneGeometry(1, 1, 272, 64);
  const pts = geo.attributes.position, st = geo.attributes.uv;
  for (let i = 0; i < pts.count; i++) {
    const x = st.getX(i) * 3580 - 900, y = 887 - st.getY(i) * 1374;
    let j = 0;
    while (j < fronts.length - 2 && x > fronts[j + 1][0]) j++;
    const [a, u] = fronts[j], [b, v] = fronts[j + 1];
    const front = lerp(u, v, (x - a) / (b - a));
    const road = 1 - 0.73 * smooth(y, 681, 896);
    const tower = smooth(x, 537, 722) * (1 - smooth(x, 1235, 1491));
    const roof = 1 - smooth(y, 230, 499);
    const steps = 0.012 * Math.sin(x * 0.14) * (1 - tower);
    const depth = Math.min(lerp(front, 1, tower * roof) + steps, road);
    // The projected curb has to disappear *under* the physical street.
    // The near edge used to curl back into view at ankle height.
    const elevation = (603 - y) * 0.0198 * depth - 1.91 * smooth(y, 708, 868);
    pts.setXYZ(i, (x - 978) * 0.0198 * depth, elevation, 3.05 - 15.9 * depth);
    const wrap = (t: number, span: number) => t < 0 ? Math.min(-t, span * 0.22) : t > span ? Math.max(span * 0.78, span * 2 - t) : t;
    st.setXY(i, wrap(x, 1774) / 1774, 1 - wrap(y, 887) / 887);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createAvenue(fx: FxScope, parent: THREE.Group, street: THREE.Group, lamp: THREE.Vector4) {
  const heat = uniform(0);
  const clock = uniform(0);
  const focus = uniform(0);
  const eclipse = uniform(0);
  const storm = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
  const here = positionLocal;
  const px = vec2(uv().x.mul(1774), uv().y.oneMinus().mul(887));
  const p = px.sub(vec2(1066, 638)).mul(0.0198);
  const stone = texture(west, uv()).rgb;
  const wind = p.mul(vec2(0.24, 0.37)).add(vec2(clock.mul(0.084), clock.mul(-0.109)));
  const low = fbm(wind);
  const rolls = fbm(wind.mul(2.7).add(low)).add(fbm(wind.mul(9).sub(low)).mul(0.34));
  const cloud = low.add(rolls.mul(0.49));
  const sky = smoothstep(0.043, 0.31, stone.r).mul(smoothstep(670, 482, px.y));
  const ring = exp(length(p.mul(vec2(0.64, 0.49))).negate());
  const sun = exp(length(p).mul(-3.1)).add(smoothstep(0.147, 0.087, length(p)).mul(5.2));
  const dusk = vec3(1.48, 0.616, 0.237).mul(ring.mul(heat.mul(0.78).add(0.68)).add(sun.mul(2.18)));
  const air = sky.mul(rolls.mul(0.61).add(0.69).max(0.13)).mul(heat.mul(1.48).add(0.17));
  const reflection = exp(length(here.xy.mul(vec2(0.238, 0.167))).negate()).mul(heat);
  // As the gap closes, the buildings lose their direct sun. The remaining
  // light in the close-up comes from the spark in his palm.
  const penumbra = mix(vec3(1), vec3(0.16, 0.24, 0.43), eclipse);
  const horizon = stone.mul(vec3(1.16, 1.18, 1.29)).mul(cloud.mul(0.14).add(1.1))
    .add(vec3(0.677, 0.456, 0.308).mul(air)).add(dusk.mul(eclipse.mul(-0.997).add(1)))
    .add(vec3(0.53, 0.218, 0.061).mul(reflection).mul(rolls.mul(0.67).add(0.75)));
  const fire = smoothstep(0.062, 0.217, stone.r.sub(stone.b))
    .mul(smoothstep(6, 0.8, abs(here.y))).mul(smoothstep(1.36, 4.3, abs(here.x)));
  const flicker = sin(clock.mul(5.1).add(here.y.mul(1.776))).mul(0.26).add(0.82);
  const dolly = smoothstep(SHOT_TIME.FIST + 0.35, SHOT_TIME.FIST, clock);
  const filter = mix(vec3(1), vec3(0.164, 0.196, 0.216), dolly.mul(ring.mul(1.15).min(1)));
  const facade = horizon.mul(penumbra).mul(filter).add(vec3(1, 0.263, 0.085).mul(fire).mul(focus).mul(flicker).mul(0.361));
  const lane = smoothstep(4.29, 2.98, abs(here.x));
  const haze = smoothstep(-0.921, -1.834, here.y.add(rolls.mul(0.094))).mul(lane);
  // The passing planet takes the last direct light off the skyline
  // as the eyes ignite. Keep a little blue reflected sky in the ash.
  const reply = smoothstep(SHOT_TIME.EYES - 0.21, SHOT_TIME.EYES, clock)
    .mul(smoothstep(SHOT_TIME.OPEN + 0.42, SHOT_TIME.OPEN, clock));
  const window = mix(vec3(1), vec3(0.203, 0.327, 0.675), reply);
  const airLight = vec3(0.017, 0.036, 0.066).mul(reply).mul(rolls.mul(0.416).add(0.721).max(0));
  const pressure = smoothstep(SHOT_TIME.WEIGHT - 0.186, SHOT_TIME.WEIGHT, clock)
    .mul(smoothstep(SHOT_TIME.RELEASE, SHOT_TIME.RELEASE - 0.046, clock));
  const cold = smoothstep(SHOT_TIME.FAIL - 0.34, SHOT_TIME.RELEASE, clock);
  const end = mix(vec3(0.349, 0.368, 0.391), vec3(0.196, 0.318, 0.642), cold);
  const mist = mix(vec3(0.068, 0.051, 0.037), vec3(0.033, 0.064, 0.093), cold)
    .mul(pressure).mul(rolls.mul(0.463).add(0.711).max(0.108));
  const avenue = mix(facade, distantPaving(here.xz, heat, eclipse), haze)
    .mul(window).add(airLight).mul(mix(vec3(1), end, pressure)).add(mist);
  storm.colorNode = throughDust(avenue, clock);
  const city = createSkyline(fx, parent, clock);
  street.add(new THREE.Mesh(streetscape(), storm));
  // Broken street hardware, with a hood over each lens of the hanging signal.
  const hardware: THREE.BufferGeometry[] = [];
  function add(shape: THREE.BufferGeometry, tint = '#293043') {
    shape.deleteAttribute('uv');
    const data = new Float32Array(shape.attributes.position.count * 3);
    const color = new THREE.Color(tint);
    for (let i = 0; i < data.length; i += 3) color.toArray(data, i);
    shape.setAttribute('color', new THREE.BufferAttribute(data, 3));
    hardware.push(shape);
  }
  function cable(radius: number, points: number[][]) {
    const curve = new THREE.CatmullRomCurve3(points.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    add(new THREE.TubeGeometry(curve, 26, radius, 6, false));
  }
  cable(0.072, [[-3.54, -2, -1.7], [-3.34, -0.5, -1.71], [-2.76, 0.96, -1.63], [-1.77, 1.07, -1.72]]);
  cable(0.016, [[-4.8, 3, -1.72], [-2.8, 0.92, -1.85], [-2.34, 0.83, -1.76], [-1.77, 1.07, -1.7]]);
  cable(0.011, [[-1.77, 1.07, -1.7], [-1.74, 0.97, -1.69], [-1.87, 0.76, -1.74]]);
  cable(0.073, [[3.46, -2, -2.72], [3.36, -0.6, -2.69], [2.78, 0.66, -2.52], [2.39, 1.4, -2.44]]);
  cable(0.013, [[2.3, 1.57, -2.38], [2.68, 0.63, -2.34], [3.64, 0.21, -2.45], [5.4, 1, -3]]);
  const posts = hardware.splice(0);
  const tilt = -0.37;
  const signal = (part: THREE.BufferGeometry) => part.rotateZ(tilt).translate(-1.9, 0.28, -1.72);
  add(signal(new THREE.BoxGeometry(0.412, 1.05, 0.146)), '#AD6514');
  add(signal(new THREE.BoxGeometry(0.36, 1, 0.169)), '#161522');
  for (let i = -1; i < 2; i++) {
    add(signal(new THREE.CylinderGeometry(0.146, 0.146, 0.13, 16, 1, true, -Math.PI * 0.5, Math.PI)
      .rotateX(Math.PI / 2).translate(0, i * 0.306, 0.15)));
    add(signal(new THREE.SphereGeometry(1, 20, 12).scale(0.121, 0.121, 0.034).translate(0, i * 0.306, 0.088)),
      i === 1 ? '#FE2811' : i === 0 ? '#5E3915' : '#0D4A43');
  }
  const pole = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
  const paint = attribute('color', 'vec3');
  const red = smoothstep(0.82, 0.95, paint.r);
  const bounce = dot(normalWorld, vec3(-0.83, 0.28, -0.38)).abs().pow(5);
  const wear = fbm(here.xy.mul(31)).mul(0.33).add(0.76);
  const led = sin(here.x.mul(430)).mul(sin(here.y.mul(420))).mul(0.47).add(0.61);
  const blackout = smoothstep(SHOT_TIME.CONTACT + 0.2, SHOT_TIME.CONTACT, clock);
  const current = smoothstep(0.04, 0.72, sin(clock.mul(24))).mul(heat.oneMinus());
  pole.colorNode = paint.mul(heat.mul(0.16).add(0.08).add(red.mul(led).mul(current.mul(1.69).add(1.47)).mul(blackout)))
    .add(vec3(0.98, 0.46, 0.17).mul(bounce.mul(heat.mul(0.38).add(0.05)))).mul(wear);
  const signalRig = new THREE.Mesh(mergeGeometries(hardware), pole);
  signalRig.geometry.translate(1.77, -0.826, 1.72);
  signalRig.position.set(-2.24, 0.826, -1.72);
  const lens = new THREE.Vector3();
  const poles = new THREE.Mesh(mergeGeometries(posts), pole);
  poles.position.x = -0.47;
  street.add(poles, signalRig);
  for (const piece of [...hardware, ...posts]) piece.dispose();
  // Crossed banks of airborne ash. Their parallax separates the actor from
  // the buildings, and their bases hide the transition into the distance.
  const smoke = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const sheet = uv().sub(0.5).mul(vec2(18, 8));
  const billow = fbm(sheet.mul(0.53).sub(vec2(clock.mul(0.14), clock.mul(0.43))));
  const curl = fbm(sheet.mul(1.4).add(billow).sub(vec2(0, clock.mul(0.72))));
  const particles = fbm(sheet.mul(4.1).add(curl).sub(clock.mul(0.4)));
  const banks = billow.mul(0.61).add(curl.mul(0.39)).add(particles.mul(0.14));
  const mask = smoothstep(3.8, -0.5, sheet.y.add(banks.mul(2.1)));
  const spill = exp(length(sheet.mul(vec2(0.51, 0.38))).mul(-1.06));
  const lowMist = smoothstep(0.25, -0.76, sheet.y);
  const opening = exp(length(sheet.sub(vec2(0.63, -0.12))).mul(-2.39));
  const ground = smoothstep(-0.77, -0.212, sheet.y.add(particles.mul(0.047)));
  smoke.opacityNode = mask.mul(banks.mul(0.46).add(0.384)).add(lowMist.mul(0.24)).clamp(0, 0.96)
    .mul(opening.mul(-0.74).add(1)).mul(ground);
  const ash = mix(vec3(0.009, 0.016, 0.033), vec3(0.074, 0.109, 0.15), banks.add(0.42).max(0))
    .add(vec3(0.836, 0.421, 0.148).mul(heat.add(lowMist.mul(0.17))).mul(spill).mul(banks.add(1.2)))
    .add(vec3(0.71, 0.358, 0.132).mul(opening.pow(2))).mul(penumbra).mul(window).add(vec3(0.013, 0.024, 0.046).mul(reply));
  const rainCloud = mix(vec3(0.141, 0.099, 0.066), vec3(0.047, 0.117, 0.169), cold);
  smoke.colorNode = mix(ash, rainCloud.mul(banks.mul(0.724).add(0.946).max(0.149)), pressure.mul(0.818));
  const smokeBank = new THREE.Mesh(new THREE.PlaneGeometry(18, 8), smoke);
  smokeBank.position.set(0, -1.08, -3.2);
  smokeBank.renderOrder = -3;
  street.add(smokeBank);
  const fallout = createFallout(fx, parent);
  return (t: number, power: number, wide: boolean) => {
    fallout(t);
    eclipse.value = eclipseAt(t);
    heat.value = power;
    focus.value = wide ? 1 : 0;
    const impact = Math.max(0, t - SHOT_TIME.CONTACT);
    const overpressure = Math.max(0, t - SHOT_TIME.RELEASE);
    street.visible = !city(t);
    street.position.y = -7.3 * overpressure ** 3;
    signalRig.rotation.z = Math.cos(3.54 * t) * 0.038
      - Math.sin(4.37 * impact) * 0.41 * Math.exp(-0.49 * impact)
      - Math.sin(5.83 * overpressure) * 0.33 * Math.exp(-0.72 * overpressure);
    signalRig.rotation.y = Math.sin(t * 3.17) * 0.129 + Math.sin(impact * 5.18) * 0.18;
    lens.set(-0.13 - 0.306 * Math.sin(tilt), -0.546 + 0.306 * Math.cos(tilt), 0.088)
      .applyQuaternion(signalRig.quaternion).add(signalRig.position);
    const flash = THREE.MathUtils.smoothstep(Math.sin(t * 24), 0.04, 0.72) * (1 - power);
    lamp.set(lens.x, lens.y, lens.z, (0.51 + 0.72 * flash) * (1 - THREE.MathUtils.smoothstep(impact, 0, 0.2)));
    clock.value = t;
  };
}
