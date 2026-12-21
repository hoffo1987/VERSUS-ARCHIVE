import * as THREE from 'three/webgpu';
import {
  abs, cos, exp, float, fract, hash, instanceIndex, length, mix,
  positionLocal, sin, smoothstep, uniform, uv, vec2, vec3, vertexStage,
} from 'three/tsl';
import { fbm, n1 } from '../../../engine/noise';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { createFlux, type Emitter } from './flux';
import { SHOT_TIME } from './blocking';

type F = THREE.Node<'float'>;

function luminous(fx: FxScope) {
  return fx.track(new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  }));
}

/** A roiling photosphere with a thin edge and long radial streamers.
 * Noise along a unit vector avoids a visible polar seam on the solar limb. */
function corona(fx: FxScope, time: F, power: F, arc: F, core: F) {
  const mat = luminous(fx);
  const p = uv().sub(0.5).mul(2);
  const r = length(p).max(0.0001);
  const axis = p.div(r);
  const swirl = fbm(p.mul(5).add(vec2(time.mul(0.26), time.mul(-0.49))));
  const flame = fbm(axis.mul(4.5).sub(r.mul(7)).add(time.mul(1.7)).add(swirl.mul(0.9)));
  const fine = fbm(axis.mul(17).add(r.mul(16)).sub(time.mul(2.4)).add(flame));
  const turbulence = swirl.mul(0.46).add(flame.mul(0.4)).add(fine.mul(0.21));
  const rays = n1(axis.mul(76).add(time.mul(0.26))).mul(0.27).add(flame).add(0.35).max(0).pow(2);
  const rim = r.sub(0.377).add(turbulence.mul(0.064));
  const fringe = abs(rim).mul(-17).exp().mul(turbulence.add(0.6).max(0));
  const thread = abs(rim).mul(-168).exp().mul(1.8);
  const filament = abs(rim.add(fine.mul(0.036)).add(0.042)).mul(-246).exp();
  const streams = rays.mul(exp(r.mul(-3.3))).mul(1.38);
  const inner = exp(r.mul(-5.3)).mul(1.45).add(exp(r.mul(-18)).mul(4));
  const hot = thread.add(filament).mul(arc).add(inner.mul(core));
  const amber = fringe.mul(arc).mul(2.8).add(streams).add(inner.mul(0.55));
  const fade = smoothstep(0.98, 0.47, r);
  mat.colorNode = vec3(1.65, 0.48, 0.042).mul(amber).add(vec3(1.9, 1.33, 0.46).mul(hot))
    .mul(fade).mul(power);
  renews(mat, power.min(1));
  return new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
}

/** Sparks cross the gap at different depths and accelerate when the hold breaks.
 * Positions and streak lengths are evaluated once per vertex in one draw. */
function sparks(fx: FxScope, time: F, power: F, push: F, portrait: F) {
  const mat = luminous(fx);
  const seed = float(instanceIndex);
  const a = hash(seed).mul(6.283185);
  const z = hash(seed.add(341)).mul(1.9).sub(1.02).sub(portrait.mul(0.98));
  const speed = hash(seed.add(98));
  const phase = fract(hash(seed.add(510)).add(time.mul(speed.mul(0.62).add(0.24))));
  const distance = phase.mul(phase).mul(2.9).add(0.22).add(push.mul(3));
  const angle = a.add(phase.mul(0.38)).add(sin(time.mul(2).add(a)).mul(0.095));
  const dir = vec2(cos(angle), sin(angle));
  const size = speed.mul(0.009).add(0.003);
  const streak = positionLocal.x.mul(size).mul(phase.mul(4).add(0.8).add(push.mul(18)));
  const offset = vec2(dir.y.negate(), dir.x).mul(positionLocal.y.mul(size));
  mat.positionNode = vec3(dir.mul(distance.add(streak)).add(offset), z);
  const fade = vertexStage(sin(phase.mul(Math.PI)).mul(speed.mul(2).add(0.5)));
  mat.colorNode = mix(vec3(1.8, 0.37, 0.045), vec3(3.9, 2.8, 1.1), vertexStage(speed)).mul(power).mul(fade);
  mat.opacityNode = smoothstep(0.5, 0, length(uv().sub(0.5)));
  renews(mat, float(1));
  const cloud = fx.track(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, 960));
  cloud.frustumCulled = false;
  cloud.renderOrder = 8;
  return cloud;
}

/** The same low sun as the street view, now almost screened by his hair.
 * A finite disc behind the actor lets the moving wisps interrupt its edge. */
function sunlight(fx: FxScope, gain: F) {
  const mat = luminous(fx);
  const p = uv().sub(0.5).mul(2);
  const radius = length(p);
  const end = smoothstep(0.994, 0.67, radius);
  const disc = smoothstep(0.061, 0.043, radius);
  const haze = exp(radius.mul(-7.281)).mul(1.05).add(exp(radius.mul(-2.87)).mul(0.129));
  const streak = exp(abs(p.y).mul(-94)).mul(exp(abs(p.x).mul(-4.84)));
  const air = vec3(2.431, 0.816, 0.131).mul(haze.add(streak.mul(0.662)));
  mat.colorNode = air.add(vec3(11.9, 8.212, 4.391).mul(disc)).mul(gain).mul(end);
  renews(mat, gain);
  const sphere = fx.track(new THREE.Mesh(new THREE.PlaneGeometry(1.173, 1.173), mat));
  sphere.position.set(-0.093, 0.137, -1.69);
  sphere.renderOrder = -2;
  return sphere;
}

export function createSun(fx: FxScope, parent: THREE.Group) {
  const time = uniform(0);
  const power = uniform(0);
  const pressure = uniform(0);
  const sweep = uniform(0);
  const shine = uniform(0);
  const burst = uniform(0);
  const heart = corona(fx, time, power, float(0.8), shine);
  heart.renderOrder = -1;
  const portrait = uniform(0), rim = uniform(0);
  const disc = sunlight(fx, rim);
  const dust = sparks(fx, time, burst, sweep, portrait);
  const left = corona(fx, time, pressure, float(0.2), float(1));
  const right = new THREE.Mesh(left.geometry, left.material);
  const flares = [left, right];
  const flux = createFlux(fx, parent, time);
  parent.add(heart, left, right, dust, disc);
  return (t: number, heat: number, load: number, limbs: Emitter[] | null, push: number, lit = true, insert = false) => {
    const horizon = limbs === null;
    time.value = t;
    sweep.value = push;
    rim.value = THREE.MathUtils.smoothstep(t, SHOT_TIME.FAIL + 0.564, SHOT_TIME.FAIL + 1.186)
      * (1 - THREE.MathUtils.smoothstep(t, SHOT_TIME.RELEASE - 0.063, SHOT_TIME.RELEASE));
    disc.visible = rim.value > 0;
    power.value = horizon ? (insert ? 0.14 : lit ? 0.83 : 0) : 0.003 + heat * 0.038 + load * 0.061;
    portrait.value = THREE.MathUtils.smoothstep(t, SHOT_TIME.PINCH, SHOT_TIME.WEIGHT)
      * (1 - THREE.MathUtils.smoothstep(t, SHOT_TIME.RELEASE - 0.1, SHOT_TIME.RELEASE + 0.57));
    if (!horizon) power.value *= 1 - 0.642 * portrait.value;
    const gaze = THREE.MathUtils.smoothstep(t, SHOT_TIME.IRIS, SHOT_TIME.EYES)
      * (1 - THREE.MathUtils.smoothstep(t, SHOT_TIME.OPEN - 0.16, SHOT_TIME.OPEN + 0.74));
    portrait.value = Math.max(portrait.value, gaze);
    pressure.value = flux(t, limbs, flares, load, push);
    shine.value = horizon ? 1.84 : 0.06;
    burst.value = horizon ? (lit ? 0.17 : 0) : (heat + load) * (0.32 - 0.276 * portrait.value);
    dust.visible = burst.value > 0;
    heart.visible = power.value > 0;
    const swell = THREE.MathUtils.smoothstep(t, SHOT_TIME.CONTACT, SHOT_TIME.RELEASE);
    if (horizon) heart.position.set(0, 0, -0.5);
    else heart.position.set(0.08 - swell * 0.52 + push * 0.29, 0.22 + swell * 0.64 + push * 0.54, -2.35);
    const r = horizon ? 0.28 + 0.33 * push : 1.23 + heat * 0.56 + load * 0.71 - swell * 0.69;
    heart.scale.setScalar(r);
    heart.rotation.z = t * 0.13;
  };
}
