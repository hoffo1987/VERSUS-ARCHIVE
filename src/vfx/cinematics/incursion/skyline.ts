import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, exp, length, mix, positionWorld, sin, smoothstep, texture, uv, vec2, vec3,
} from 'three/tsl';
import { fbm } from '../../../engine/noise';
import { skyline } from './atlas';
import { SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

type F = THREE.Node<'float'>;
const { RELEASE, PUSH } = SHOT_TIME;
const { smoothstep: smooth, lerp } = THREE.MathUtils;
const transit = 0.756;

/** The camera goes through the same patch of dust on the way out of
 * the avenue and on emerging above the rooftops. Evaluate extinction
 * from the view ray so the two sets meet even at the edge of a wide lens. */
export function throughDust(background: THREE.Node<'vec3'>, time: F) {
  const age = time.sub(RELEASE);
  const ray = positionWorld.sub(cameraPosition).normalize();
  const cell = ray.xy.mul(vec2(6.14, 8.19)).sub(vec2(age.mul(-1.16), age.mul(3.63)));
  const density = fbm(cell).mul(0.58).add(fbm(cell.mul(2.94)).mul(0.38));
  const edge = age.sub(density.mul(0.14));
  const cover = smoothstep(0.311, transit - 0.016, edge.max(age.sub(0.016)))
    .mul(smoothstep(1.622, transit + 0.016, edge.min(age.add(0.016))));
  const crest = exp(abs(ray.y.sub(0.394)).mul(-3.563));
  const veil = vec3(0.068, 0.066, 0.076).add(vec3(0.244, 0.141, 0.068)
    .mul(crest).mul(density.mul(1.42).add(0.726).max(0.061)));
  return mix(background, veil, cover);
}

// Cylindrical survey of the skyline. Most of the samples are concentrated
// around the avenue axis. The side wings cover the rest of the camera orbit.
function towers() {
  const shape = new THREE.PlaneGeometry(1, 1, 358, 131);
  const p = shape.attributes.position, st = shape.attributes.uv;
  // Left and right edges, roof elevation, depth of the near faces.
  const spires = [
    [0, 79, 493, 21], [112, 221, 603, 26], [235, 324, 420, 32],
    [186, 267, 622, 17], [325, 418, 676, 29], [365, 443, 551, 43],
    [492, 630, 531, 42], [509, 802, 761, 17], [696, 746, 561, 58],
    [791, 919, 659, 21], [955, 1045, 632, 33], [1220, 1314, 639, 27],
    [1335, 1446, 726, 19], [1466, 1517, 620, 54], [1553, 1606, 558, 45],
    [1622, 1665, 492, 48], [1589, 1672, 682, 24], [1694, 1756, 659, 32],
    [1834, 1912, 557, 18],
  ];
  for (let i = 0; i < p.count; i++) {
    const u = st.getX(i) - 0.5, v = 0.5 - st.getY(i);
    const east = u * 1.257 + u ** 7 * 124;
    const south = v * 1.32 + v ** 7 * 96;
    const azimuth = 0.071 + east * 1.081;
    const slope = 0.031 - (south - 0.121) * 0.52;
    const px = (1 - Math.abs(((east + 2.5) % 2) - 1)) * 1942;
    const py = (south + 0.5) * 809;
    let r = 132 - 52 * smooth(py, 485, 690) - 37 * smooth(py, 687, 878);
    for (const [a, b, y, d] of spires) {
      if (px < a - 21 || px > b + 21 || py < y - 53) continue;
      const front = smooth(px, a - 13, a + 9) * (1 - smooth(px, b - 9, b + 13));
      r = lerp(r, Math.min(r, d), front * smooth(py, y - 53, y + 11));
    }
    const distance = r / Math.max(0.713, Math.cos(east * 0.716));
    p.setXYZ(i, -0.132 + distance * Math.sin(azimuth), 0.352 + slope * distance,
      1.795 - distance * Math.cos(azimuth));
    st.setXY(i, 0.5 + east, 0.5 - south);
  }
  shape.computeVertexNormals();
  return shape;
}

export function createSkyline(fx: FxScope, parent: THREE.Group, clock: F) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
  const time = clock.sub(RELEASE);
  const q = uv();
  // Continue the industrial district around the ends of the skyline.
  // Change sector below the smoke plumes so the skyline cannot reflect
  // back onto itself during the final, wider swing of the camera.
  const sides = smoothstep(0.478, 0.526, abs(q.x.sub(0.5)));
  const roofs = texture(skyline, vec2(q.x.sub(0.417), q.y.add(0.008))).rgb;
  const city = mix(texture(skyline, q).rgb, roofs, sides);
  const light = smoothstep(0.008, 0.243, city.r.sub(city.b));
  const cloud = smoothstep(0.333, 0.526, q.y);
  const p = q.mul(vec2(19.42, 8.09));
  const wind = p.add(vec2(time.mul(0.243), time.mul(-0.334)));
  const low = fbm(wind);
  const high = fbm(wind.mul(3.29).add(low)).mul(0.618).add(fbm(wind.mul(11.84)).mul(0.237));
  const plume = low.add(high.mul(0.635));
  const sparks = sin(time.mul(19).add(p.x.mul(49)).sub(high.mul(13))).mul(0.373).add(0.686);
  const ember = light.mul(smoothstep(0.584, 0.285, q.y)).mul(sparks).mul(city.r);
  const riverMist = smoothstep(0.336, 0.24, q.y).mul(plume.mul(0.571).add(0.462).max(0));
  const blocks = city.mul(vec3(0.657, 0.767, 0.877)).mul(1.186)
    .add(vec3(1.698, 0.489, 0.076).mul(ember)).add(vec3(0.051, 0.066, 0.083).mul(riverMist));
  // Amber light travels outwards from the opening. The cooler lower
  // layers of the storm reflect from the stone on the unlit side.
  const wave = time.mul(0.397).sub(0.315);
  const radius = length(q.sub(vec2(0.49, 0.716)).mul(vec2(1.52, 0.773)));
  const line = exp(abs(radius.sub(wave).add(high.mul(0.124))).mul(-18.34));
  const lit = light.mul(0.736).add(0.127).mul(cloud);
  const sunset = city.mul(vec3(0.766, 0.774, 0.833)).mul(plume.mul(0.246).add(0.694).max(0.146));
  const sky = sunset.add(vec3(0.583, 0.248, 0.071).mul(line).mul(lit));
  const overcast = vec3(0.039, 0.044, 0.06).mul(plume.mul(0.461).add(0.683).max(0.112));
  const lintel = vec3(0.062, 0.063, 0.068).mul(exp(abs(q.y.sub(0.376)).mul(-11.1)));
  const grade = mix(blocks, sky, cloud).add(overcast).add(lintel)
    .mul(mix(vec3(0.874, 0.91, 0.968), vec3(0.927, 0.899, 0.84), cloud));
  const gate = smoothstep(-0.174, 0.247, q.y).mul(smoothstep(1.344, 0.982, q.y));
  const tail = mix(vec3(0.008, 0.013, 0.024), vec3(0.038, 0.041, 0.057), cloud);
  // Backlight the underside of the squall in a shallow arc. Wet roofs
  // reflect the approach of the two sources before the front overtakes them.
  const west = abs(q.x.sub(0.49));
  const underside = q.y.add(west.mul(west).mul(1.39)).sub(plume.mul(0.117));
  const cell = smoothstep(0.39, 0.664, underside);
  const passage = smoothstep(0.72, 1.64, time);
  const blue = mix(vec3(0.378, 0.674, 0.987), vec3(0.844, 0.823, 0.889), cell);
  const dark = mix(vec3(1), blue, passage.mul(0.961));
  const veil = city.b.add(city.g.mul(0.231)).max(0).pow(1.32);
  const rain = vec3(0.16, 0.263, 0.341).mul(veil).mul(cell.oneMinus());
  const bar = exp(abs(underside.sub(0.569)).mul(-11.39)).mul(light);
  const flash = time.sub(west.mul(0.36)).sub(2.012);
  const flare = exp(flash.mul(flash).mul(-49)).add(exp(abs(flash.sub(0.332)).mul(-18)));
  const amber = vec3(1.084, 0.476, 0.167).mul(bar).mul(0.421).mul(flare);
  const glitter = vec3(0.427, 0.355, 0.26).mul(light).mul(city.r).mul(flare).mul(cloud.oneMinus());
  const storm = grade.mul(dark).add(rain).add(amber).add(glitter);
  const air = mix(tail.mul(plume.mul(0.643).add(0.78)), storm, gate);
  mat.colorNode = throughDust(air, clock);
  const vista = new THREE.Mesh(towers(), mat);
  parent.add(vista);
  return (time: number) => {
    vista.visible = time >= RELEASE + transit && time < PUSH;
    return vista.visible;
  };
}
