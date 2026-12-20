import * as THREE from 'three/webgpu';
import {
  abs, cameraPosition, dot, exp, length, mix, normalWorld, positionWorld, sin, smoothstep, texture, uniform, uv, vec2, vec3,
} from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { fbm, n2 } from '../../../engine/noise';
import type { FxScope } from '../../VFXManager';
import { SHOT_TIME } from './blocking';
import { district, fronts, planetMap } from './atlas';

/**
 * Reverse angle, looking along +Z towards the companion world. The vanishing
 * point of the distant borough is 82% down the survey. Bring the two end
 * blocks forward in road perspective, with a separate floor for the tarmac.
 */
function borough() {
  const geo = new THREE.PlaneGeometry(1, 1, 104, 60);
  const position = geo.attributes.position;
  const st = geo.attributes.uv;
  for (let i = 0; i < position.count; i++) {
    const x = 0.502 - st.getX(i), y = st.getY(i) - 0.178;
    const advance = Math.max(0, Math.abs(x) - 0.24);
    const depth = 14.2 / (1 + advance * 3.76);
    position.setXYZ(i, x * depth * 1.65, 0.035 + y * depth * 0.825, depth - 2.24);
  }
  geo.computeVertexNormals();
  return geo;
}

export function createCountershot(fx: FxScope, city: THREE.Group) {
  const set = new THREE.Group();
  city.add(set);
  const time = uniform(0);
  const phase = uniform(0);
  const sky = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const faded = texture(district, uv()).rgb;
  const sunPath = uv().sub(vec2(0.35, 0.496));
  const shafts = exp(abs(sunPath.x.add(sunPath.y.mul(0.32))).mul(-8)).mul(smoothstep(0.17, 0.55, uv().y));
  const pulse = sin(time.mul(11)).mul(0.12).add(0.86);
  const glow = smoothstep(0.24, 0.67, faded.r.sub(faded.b.mul(0.82))).mul(pulse);
  sky.colorNode = faded.mul(vec3(1.05, 1.11, 1.25)).mul(1.38)
    .add(vec3(2.2, 0.71, 0.17).mul(glow))
    .add(vec3(0.82, 0.41, 0.15).mul(shafts).mul(faded.g.add(0.066)));
  set.add(new THREE.Mesh(borough(), sky));

  // Treat the lower limb like a very distant spherical window. The city
  // lights move with the planet whereas the atmosphere faces the observer.
  const rock = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const dir = positionWorld.sub(cameraPosition).normalize();
  const incidence = dot(dir.negate(), normalWorld).clamp(0, 1);
  const data = texture(planetMap, uv());
  const cloudUV = uv().add(vec2(time.mul(0.00094), 0));
  const weather = texture(planetMap, cloudUV).g;
  const wisps = fbm(cloudUV.mul(vec2(186, 93)));
  const dust = n2(cloudUV.mul(vec2(724, 362)));
  const nightUV = normalWorld.xz.mul(vec2(0.173, 0.159)).add(vec2(phase.mul(-0.013).add(0.267), 0.648));
  const high = texture(fronts, nightUV.sub(vec2(0.254, 0.62)).mul(4.21)
    .add(vec2(0.602, 0.71)).add(wisps.mul(0.0071))).r.pow(0.55);
  const deck = weather.mul(0.41).add(high.mul(1.09))
    .mul(wisps.mul(0.45).add(dust.mul(0.29)).add(0.94)).clamp(0, 1);
  const gas = incidence.oneMinus();
  const dawn = exp(abs(dir.x.sub(0.285)).mul(-3.9));
  const day = smoothstep(-0.15, 0.7, normalWorld.x.add(gas.mul(0.23)));
  const ice = vec3(0.095, 0.32, 0.59);
  const fire = vec3(1, 0.47, 0.116);
  const diffuse = mix(vec3(0.004, 0.017, 0.047), vec3(0.041, 0.067, 0.086), smoothstep(0.48, 0.63, data.r))
    .mul(day.add(0.26));
  // Resolve a smaller patch of the North American seaboard at low altitude.
  const lights = texture(planetMap, nightUV).b;
  const blocks = n2(nightUV.mul(vec2(2870, 1574))).add(0.54).max(0);
  const network = lights.mul(lights.mul(0.58).add(0.27)).mul(blocks.mul(1.38))
    .mul(deck.mul(-0.8).add(1));
  const cloud = mix(vec3(0.22, 0.36, 0.56), vec3(0.94, 0.68, 0.43), dawn)
    .mul(day.mul(0.68).add(dawn.mul(0.56)).add(0.61));
  const rim = mix(ice, fire.mul(2.75), dawn);
  rock.colorNode = mix(diffuse, cloud, deck)
    .add(vec3(1.32, 0.63, 0.24).mul(network).mul(2.6))
    .add(rim.mul(gas.pow(3).mul(0.47).add(gas.pow(15).mul(2.76))))
    .add(fire.mul(dawn.pow(2)).mul(gas.mul(0.24)));
  const globe = new THREE.Mesh(new THREE.SphereGeometry(9.39, 176, 112), rock);
  const alignment = new THREE.Quaternion().setFromUnitVectors(
    new THREE.Vector3(0.787, 0.617, 0).normalize(), new THREE.Vector3(0, -0.961, 0.276).normalize(),
  );
  set.add(globe);

  const air = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  const clearance = incidence.pow(2).oneMinus().max(0).sqrt().mul(1.12).sub(1);
  const alt = clearance.max(0);
  air.colorNode = rim.mul(exp(alt.mul(-183)).mul(1.56).add(exp(alt.mul(-25)).mul(0.33)))
    .mul(smoothstep(-0.002, 0, clearance)).mul(smoothstep(0.12, 0.068, alt));
  const atmosphere = new THREE.Mesh(globe.geometry, air);
  atmosphere.scale.setScalar(1.12);
  globe.add(atmosphere);

  // The grazing sun is in front of both the clouds and the illuminated limb.
  const star = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
  }));
  const xy = uv().sub(0.5).mul(vec2(9.8, 6.2));
  const radius = length(xy).max(0.0001);
  const axis = xy.div(radius);
  const beam = exp(abs(xy.y.add(xy.x.mul(0.098))).mul(-109)).mul(exp(abs(xy.x).mul(-1.3)));
  const halo = exp(radius.mul(-1.68));
  const rays = smoothstep(0.02, 0.71, fbm(axis.mul(28).add(phase.mul(0.13))));
  star.colorNode = vec3(1, 0.54, 0.198).mul(halo.mul(halo.mul(1.42).add(rays.mul(1.39)).add(0.22)))
    .add(vec3(1, 0.74, 0.46).mul(beam.mul(1.83).add(exp(radius.mul(-19)).mul(12.7))));
  const light = new THREE.Mesh(new THREE.PlaneGeometry(9.8, 6.2), star);
  light.renderOrder = 3;
  set.add(light);

  // Cinders peel off the broken ledges and lift past the shoulders at
  // different depths. Never place one in the sightline to the head.
  const rand = mulberry32(0x75852);
  const cinders = Array.from({ length: 205 }, (_, i) => ({
    side: i % 2 ? 1 : -1,
    x: 0.63 + rand() * 2.74,
    y: -2.13 + rand() * 3.01,
    z: 0.36 + rand() * 6.35,
    phase: rand() * 6,
    speed: 0.38 + rand() * 0.62,
    size: 0.003 + rand() ** 3 * 0.048,
  }));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  mat.colorNode = vec3(0.023, 0.029, 0.042)
    .add(vec3(0.75, 0.38, 0.12).mul(dot(normalWorld, vec3(0.36, 0.48, 0.8)).max(0).pow(4)));
  const ash = fx.track(new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), mat, cinders.length));
  ash.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  ash.frustumCulled = false;
  set.add(ash);
  const at = new THREE.Object3D();
  return (t: number) => {
    const { REVERSE, IRIS } = SHOT_TIME;
    set.visible = t >= REVERSE && t < IRIS;
    if (!set.visible) return;
    const u = THREE.MathUtils.smoothstep(t, REVERSE - 0.35, IRIS + 0.68);
    phase.value = u;
    time.value = t;
    globe.quaternion.copy(alignment);
    globe.rotateY(1.36 - u * 0.061);
    globe.position.set(0.36, 11.54 - 0.65 * u, 4.12);
    light.position.set(2.15, 2.28 - 0.56 * u, 4.84);
    for (let i = 0; i < cinders.length; i++) {
      const c = cinders[i];
      const age = (t - REVERSE) * c.speed;
      at.position.set(c.side * (c.x + Math.cos(c.phase + age * 1.3) * 0.31), c.y + age, c.z - age * 0.55);
      at.rotation.set(c.phase + age, c.phase - age * 2, age * 2.7);
      at.scale.set(c.size, c.size * (i % 3 ? 0.46 : 0.93), c.size * 0.55);
      at.updateMatrix();
      ash.setMatrixAt(i, at.matrix);
    }
    ash.instanceMatrix.needsUpdate = true;
  };
}
