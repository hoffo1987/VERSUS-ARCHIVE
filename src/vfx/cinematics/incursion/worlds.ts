import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, cos, dFdx, dFdy, dot, exp, floor, fract, hash, length, mix, normalView, normalWorld,
  positionViewDirection, positionWorld, sin, smoothstep, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { cells, fbm, n2 } from '../../../engine/noise';
import { cyclone, filaments, fronts, planetMap } from './atlas';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';

type F = THREE.Node<'float'>;
const radius = 4;

function sky(fx: FxScope, parent: THREE.Group, time: F, close: F) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, depthWrite: true }));
  const p = uv().sub(0.5).mul(vec2(52, 36));
  const storm = fbm(p.mul(0.23)).add(fbm(p.mul(1.05)).mul(0.42));
  const dust = fbm(p.mul(1.6).add(storm)).mul(0.31).add(fbm(p.mul(6)).mul(0.14));
  const band = abs(p.x.mul(0.55).sub(p.y.mul(0.3)).add(storm.mul(2)));
  const mist = exp(band.mul(-0.74)).mul(storm.add(dust).add(0.38).max(0).pow(1.7));
  const ink = mix(vec3(0.012, 0.056, 0.14), vec3(0.13, 0.047, 0.022), smoothstep(-3, 3, p.x.add(storm)));
  const stars = (freq: number, threshold: number) => {
    const grid = p.mul(freq);
    const cell = floor(grid);
    const seed = cell.x.mul(317).add(cell.y.mul(71)).add(100003);
    const r = hash(seed);
    const off = vec2(hash(seed.add(7)), hash(seed.add(11))).mul(0.76).add(0.12);
    const d = length(fract(grid).sub(off));
    const blink = sin(time.mul(2).add(seed)).mul(0.2).add(0.8);
    return smoothstep(threshold, 1, r).mul(blink).mul(exp(d.mul(-33)).mul(6).add(exp(d.mul(-12)).mul(0.5)));
  };
  // A rolling front of ionised gas expands away from the contact point
  // along each atmosphere. The horizon now clips the airborne branches,
  // leaving the narrowest part of the gap almost dark before the flash.
  const distance = abs(p.y);
  const axis = vec2(p.y.mul(0.118), time.mul(0.037));
  const gust = fbm(axis.mul(4.6)).add(fbm(axis.mul(16.2)).mul(0.26));
  const wake = p.x.add(distance.mul(distance).mul(0.023)).add(gust.mul(0.38));
  const streams = texture(filaments, vec2(axis.x.add(0.5).sub(time.mul(0.049)), wake.mul(0.63).add(0.49))).rgb;
  const race = sin(distance.mul(2.3).sub(time.mul(7.6)).add(gust)).mul(0.44).add(0.66);
  const layer = exp(abs(wake).mul(-3.76)).mul(smoothstep(8.7, 1.15, distance)).mul(race);
  const eclipse = vec3(0.008, 0.089, 0.224).mul(smoothstep(-1, -8, p.y))
    .add(streams.mul(layer).mul(1.24));
  mat.colorNode = vec3(0.003, 0.006, 0.009)
    .add(ink.mul(mist.mul(0.38).add(0.024)))
    .add(vec3(0.13, 0.16, 0.22).mul(stars(6, 0.925)))
    .add(vec3(0.34, 0.29, 0.22).mul(stars(2, 0.98))).add(eclipse.mul(close));
  const dome = new THREE.Mesh(new THREE.PlaneGeometry(52, 36), mat);
  dome.renderOrder = -1;
  dome.position.z = -5.35;
  parent.add(dome);
}

// At the orbital cut the two discharges become a single source. The field
// fans out towards the atmospheres and is clipped by both solid surfaces.
function prominences(fx: FxScope, parent: THREE.Group, clock: F, power: F) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const p = uv().sub(0.5).mul(2);
  const h = abs(p.x);
  const wind = fbm(vec2(p.y.mul(7), h.mul(6).sub(clock.mul(3.2))));
  const curl = fbm(p.mul(vec2(7, 18)).add(wind).sub(clock.mul(1.7)));
  const cone = h.pow(1.9).mul(0.56).add(0.02);
  const path = h.mul(6.6).sub(clock.mul(4.5)).add(wind);
  const strand = (offset: number) => {
    const line = cone.mul(sin(path.add(offset)).mul(0.7).add(curl.mul(0.34)).add(wind.mul(0.35)));
    const r = abs(p.y.sub(line));
    return exp(r.mul(-190)).add(exp(r.mul(-40)).mul(0.41));
  };
  const strands = strand(0).add(strand(2.094)).add(strand(4.189));
  const halo = exp(abs(p.y).div(cone).mul(-1.9)).mul(curl.add(0.72).max(0));
  const foot = exp(h.oneMinus().mul(-9)).mul(exp(abs(p.y).mul(-3.5)));
  const core = exp(abs(p.y).mul(-49)).mul(exp(h.mul(-3)));
  mat.colorNode = vec3(1.38, 0.39, 0.046).mul(halo.add(strands.mul(0.94)).add(foot.mul(1.58)))
    .add(vec3(1.9, 1.31, 0.62).mul(core.mul(2.74).add(strands.pow(2).mul(0.22))))
    .mul(power).mul(smoothstep(0.98, 0.57, abs(p.y)));
  renews(mat, power.min(1));
  const skin = texture(filaments, vec2(p.x.mul(0.6).add(clock.mul(0.144)), p.y.add(wind.mul(0.042)))).rgb;
  mat.colorNode = mat.colorNode.add(skin.mul(halo.add(0.03)).mul(foot.add(0.49)).mul(5.2)
    .mul(power).mul(smoothstep(0.99, 0.63, abs(p.y))));
  const field = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  field.position.z = 0.04;
  parent.add(field);
  return field;
}

// Sample a short column through a storm rather than reading a single
// colour on a sphere. View direction and distance to the grazing angle
// determine the offset between the low cloud deck and high cumulonimbus.
function column(st: THREE.Node<'vec2'>, facing: F, ice: boolean) {
  const scale = facing.mul(0.82).add(0.28);
  const tilt = vec2(ice ? 0.0019 : -0.0031, 0.0071).div(scale);
  const sample = (h: number) => texture(cyclone, st.add(tilt.mul(h))).r;
  const low = sample(0);
  const mid = sample(0.49), top = sample(0.94);
  const cover = mix(low, mid, smoothstep(0.13, 0.41, mid));
  const density = mix(cover, top, smoothstep(0.47, 0.83, top));
  const shade = texture(cyclone, st.add(tilt.mul(0.36)).add(vec2(-0.0058, 0.001))).r;
  const glow = texture(cyclone, st.sub(vec2(0.016, 0.001))).r;
  const shadow = shade.sub(low).mul(1.47).add(glow.sub(cover).mul(0.56));
  return { density, shadow, clouds: smoothstep(0.052, 0.546, density) };
}

/** Both the reflection and travelling shock fronts use the chord from the point
 * nearest the other world. The field expands with the actual separation. */
export function createWorlds(fx: FxScope, parent: THREE.Group) {
  const clock = uniform(0);
  const pressure = uniform(0);
  const wave = uniform(0);
  const close = uniform(0);
  sky(fx, parent, clock, close);
  const field = prominences(fx, parent, clock, pressure);
  const sphere = new THREE.SphereGeometry(radius, 192, 112);
  const pair = [-1, 1].map((side) => {
    const ice = side < 0;
    const air = vec3(0.064, 0.51, 0.86);
    const sun = ice ? vec3(0.61, 0.79, 1.07) : vec3(0.81, 0.86, 1.02);
    const sea = vec3(0.004, 0.043, 0.079);
    const land = vec3(0.038, 0.085, 0.066);
    const key = mix(vec3(-side * 0.68, 0.49, -0.56), vec3(-side * 0.15, -0.87, -0.49), close);
    const day = dot(normalWorld, key);
    const lit = smoothstep(-0.14, 0.64, day);
    const facing = abs(dot(normalView, positionViewDirection)).min(1);
    const rim = facing.oneMinus();
    const st = uv();
    const data = texture(planetMap, st);
    const h = data.r;
    const coast = smoothstep(0.484, 0.516, h);
    const grain = n2(st.mul(vec2(410, 205)));
    const rock = mix(land, vec3(0.31, 0.25, 0.17), smoothstep(0.57, 0.85, h));
    const icecap = smoothstep(0.375, 0.47, abs(st.y.sub(0.5)).add(h.mul(0.064)));
    const shelf = smoothstep(0.36, 0.48, h);
    const ocean = sea.add(vec3(0.005, 0.059, 0.067).mul(shelf));
    const albedo = mix(mix(ocean, rock, coast), vec3(0.79, 0.84, 0.95), icecap)
      .mul(grain.mul(0.14).add(1));
    // At low altitude the two eyes stay fixed on their respective worlds.
    // Sample a tangent patch rather than stretching one latitude across the shot.
    const vortex = normalWorld.yz.sub(vec2(ice ? -0.042 : 0.123, ice ? 0.289 : 0.381));
    const r = length(vortex);
    const twist = smoothstep(0.13, 0, r).mul(ice ? 2.43 : -0.62).add(clock.mul(side * 0.017));
    const spiral = vortex.mul(cos(twist)).add(vec2(vortex.y.negate(), vortex.x).mul(sin(twist)));
    const wind = mix(st.add(vec2(clock.mul(0.0016), 0)),
      spiral.mul(vec2(0.43, 0.86)).add(ice ? vec2(0.32, 0.619) : vec2(0.54, 0.402)), close);
    const wisps = fbm(wind.mul(vec2(216, 108))).add(n2(wind.mul(vec2(855, 428))).mul(0.37));
    const cloudUV = wind.add(wisps.mul(0.00075));
    // Let the upper fronts cross the Atlantic independently of the low
    // cloud field. Anchor each band over open water so the Eastern Seaboard
    // and European lights can be read through the gaps between storms.
    const windward = ice ? vec2(0.349, 0.653) : vec2(0.426, 0.694);
    const frontsUV = cloudUV.sub(windward).mul(ice ? 2.17 : 2.48)
      .add(ice ? vec2(0.748, 0.645) : vec2(0.186, 0.49));
    const east = smoothstep(0.475, 0.535, cloudUV.x).mul(smoothstep(0.848, 0.706, cloudUV.y));
    const cirrus = texture(fronts, frontsUV).r.pow(0.51).mul(ice ? 1 : east.mul(-0.88).add(1));
    const cotton = texture(planetMap, cloudUV).g;
    const cloud = mix(cirrus.mul(1.15).add(cotton.mul(0.18)).min(1), cotton, close);
    const turn = clock.mul(ice ? 0.064 : -0.071).add(r.mul(0.71));
    const swirled = vortex.mul(cos(turn)).add(vec2(vortex.y.negate(), vortex.x).mul(sin(turn)));
    const region = swirled.mul(ice ? vec2(2.31, 2.41) : vec2(-3.04, 2.63))
      .add(wisps.mul(0.0034)).add(0.5);
    const hurricane = column(region, facing, ice);
    const inside = smoothstep(ice ? 0.211 : 0.164, 0.076, r).mul(close).mul(ice ? 0.893 : 0.59);
    const shadow = mix(texture(fronts, frontsUV.add(vec2(side * 0.0029, 0.0046))).r.pow(0.52),
      texture(planetMap, cloudUV.add(vec2(side * 0.0011, 0.002))).g, close);
    const turbulent = cloudUV.mul(vec2(860, 430)).add(wisps.mul(0.35));
    const tufts = cells(turbulent.mul(0.49)).oneMinus();
    const detail = fbm(turbulent).add(n2(turbulent.mul(2.6)).mul(0.52));
    const broken = fbm(normalWorld.yz.mul(47).add(wisps.mul(0.24))).add(detail.mul(0.54));
    const bank = smoothstep(-0.2, 0.85, broken).mul(close).mul(0.48);
    const relief = cloud.mul(wisps.mul(0.24).add(detail.mul(0.34)).add(tufts.mul(0.35)).add(0.52)).add(bank);
    const humidity = mix(smoothstep(0.011, 0.82, cloud.mul(0.79).add(relief.mul(0.25))).mul(0.86),
      smoothstep(0.04, 0.95, relief), close);
    const cloudCover = mix(humidity, hurricane.clouds.mul(0.83).add(humidity.mul(0.13)), inside);
    const slope = dFdx(relief).mul(-side).add(dFdy(relief));
    const ridge = slope.mul(2.9).add(cloud.sub(shadow).mul(0.76)).clamp(-0.68, 0.82);
    const exposure = day.max(0).mul(0.93).add(lit.mul(0.24)).add(mix(0.119, 0.069, close));
    const horizon = smoothstep(0.26, -0.19, normalWorld.y);
    const sunlit = mix(sun, mix(vec3(0.89, 0.51, 0.34), vec3(0.47, 0.73, 1.12), horizon), close)
      .mul(mix(1, smoothstep(0.306, -0.124, normalWorld.y).mul(0.61).add(0.58), close));
    const gapLight = exp(abs(normalWorld.y.sub(0.038)).mul(-9)).mul(close);
    const ground = albedo.add(vec3(0.02, 0.048, 0.091).mul(close)).mul(shadow.mul(-0.66).add(1)).mul(sunlit)
      .mul(exposure.add(close.oneMinus().mul(0.12)));
    const tops = sunlit.mul(exposure.add(gapLight.mul(0.19)).add(close.oneMinus().mul(0.085))).mul(ridge.add(0.78));
    const district = n2(st.mul(vec2(2176, 1088)));
    const lamps = smoothstep(-0.31, 0.52, district).pow(2).mul(1.67).add(0.53);
    const lights = data.b.mul(lit.oneMinus()).mul(cloudCover.mul(-0.84).add(1));
    const reliefLight = hurricane.density.mul(0.81).sub(hurricane.shadow.mul(0.53)).add(0.235).clamp(0.14, 1.24);
    const vapour = reliefLight.mul(sunlit).mul(exposure.add(gapLight.mul(0.33)).add(0.085))
      .add(vec3(0.033, 0.062, 0.105).mul(hurricane.density));
    const surface = mix(ground, mix(tops, vapour, inside), cloudCover)
      .add(vec3(1.18, 0.79, 0.46).mul(lights.pow(1.16).mul(1.13)).mul(lamps).mul(close.mul(-0.986).add(1)));
    // Both meshes evaluate sunlight at the closest approach of the viewing
    // ray to the centre, so the sun glint crosses the limb without a jump.
    const eye = cameraPosition.sub(positionWorld).normalize();
    const projected = normalWorld.sub(eye.mul(dot(normalWorld, eye)));
    const limb = projected.div(length(projected).max(0.001));
    const grazing = dot(limb, key).add(0.27).clamp(0.05, 1);
    const dusk = exp(abs(limb.y.sub(0.587)).pow(2).mul(-75)).mul(close.oneMinus())
      .mul(smoothstep(0.22, 0.76, limb.x.mul(-side)));
    const amber = vec3(1.7, 0.8, 0.29);
    const blue = smoothstep(0.18, -0.3, limb.y);
    const skyLight = mix(air.mul(grazing), mix(amber.mul(0.19), air, blue).mul(blue.add(0.15)), close);
    const atmosphere = skyLight.mul(rim.pow(3).mul(0.56).add(rim.pow(16).mul(1.44)))
      .add(amber.mul(dusk.mul(rim.pow(4)).mul(2.9)));
    const chord = length(normalWorld.sub(vec3(-side, 0, 0))).mul(radius);
    const flash = exp(chord.mul(-1.85)).mul(pressure);
    const axis = normalWorld.yz;
    const weather = texture(filaments, axis.mul(vec2(1.48, 3.91)).add(vec2(clock.mul(0.028), -0.02))).rgb;
    const front = chord.sub(wave.mul(2.63)).add(grain.mul(0.023))
      .add(relief.mul(0.048)).add(hurricane.density.mul(0.078).mul(inside));
    const burn = exp(abs(front).mul(-11)).add(exp(abs(front.add(0.18)).mul(-29)).mul(0.38));
    const airglow = exp(abs(front).mul(-2.79)).mul(0.71).add(exp(abs(front.sub(0.41)).mul(-6)).mul(0.38));
    const gold = vec3(1, 0.52, 0.13);
    const lightning = sin(clock.mul(19).add(normalWorld.y.mul(19))).mul(0.5).add(0.5).pow(8);
    const plasma = exp(abs(relief.sub(0.38)).mul(-26)).add(relief.mul(0.23));
    const flare = plasma.mul(lightning).mul(gapLight).mul(0.66);
    const charged = weather.mul(airglow).mul(pressure.add(0.21)).mul(4.5).mul(close);
    const impact = gold.mul(burn.mul(pressure).mul(cloudCover.add(0.16)).mul(0.83)
      .add(flash.mul(cloudCover.add(0.09)).mul(1.12)).add(flare)).add(charged);
    const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
    const spec = dot(normalWorld, eye.add(key).normalize())
      .max(0).pow(72).mul(coast.oneMinus()).mul(cloudCover.oneMinus());
    mat.colorNode = surface.add(atmosphere).add(impact).add(sun.mul(spec).mul(0.48));
    const globe = new THREE.Mesh(sphere, mat);
    parent.add(globe);

    // The front intersections stay in front of the sky plane even when the
    // far limb passes behind it. Signed ray clearance masks the solid surface.
    const gas = fx.track(new THREE.MeshBasicNodeMaterial({
      fog: false, side: THREE.FrontSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    const scale = 1.115;
    const clearance = facing.pow(2).oneMinus().max(0).sqrt().mul(scale).sub(1);
    const altitude = clearance.max(0);
    const haze = exp(altitude.mul(-175)).mul(0.92).add(exp(altitude.mul(-49)).mul(0.27));
    gas.colorNode = skyLight.add(amber.mul(dusk.mul(1.9))).mul(haze)
      .mul(smoothstep(-0.002, 0, clearance)).mul(smoothstep(0.112, 0.076, altitude));
    const envelope = new THREE.Mesh(sphere, gas);
    envelope.scale.setScalar(scale);
    globe.add(envelope);
    globe.rotation.order = 'ZXY';
    globe.rotation.x = 0.34;
    globe.rotation.z = ice ? -0.32 : 0.18;
    return globe;
  });
  return (time: number, gap: number, energy: number, push: number, horizon: boolean) => {
    clock.value = time;
    pressure.value = energy;
    wave.value = push;
    close.value = Number(horizon);
    field.visible = horizon;
    field.scale.set(2 * gap + 0.102, 3.8, 1);
    const scale = horizon ? 3.8 : 1;
    for (const globe of pair) globe.scale.setScalar(scale);
    pair[0].position.x = -radius * scale - gap;
    pair[1].position.x = radius * scale + gap;
    pair[0].rotation.y = 0.047 + time * 0.021;
    pair[1].rotation.y = (horizon ? -2.1 : -2.012) - time * 0.025;
  };
}
