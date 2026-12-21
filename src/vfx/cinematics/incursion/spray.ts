import * as THREE from 'three/webgpu';
import {
  abs, cos, dot, exp, float, fract, hash, instanceIndex, length, mix,
  positionLocal, sin, smoothstep, uniform, uv, vec2, vec3, vertexStage,
} from 'three/tsl';
import { DEVICE } from '../../../engine/device';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { SHOT_TIME } from './blocking';

type F = THREE.Node<'float'>;

// Backlit grit close enough to cross the focal plane. Stretch the point
// spread along each trajectory, so spray first lifts then blows sideways.
function spray(fx: FxScope, time: F, rear: F, flash: F, amount: F) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    forceSinglePass: true, blending: THREE.AdditiveBlending,
  }));
  const i = float(instanceIndex);
  const a = hash(i.add(7));
  const b = hash(i.add(139));
  const seed = hash(i.add(913));
  const size = hash(i.add(347)).pow(3.1);
  const speed = hash(i.add(891));
  const across = hash(i.add(621));
  const age = fract(time.mul(speed.mul(0.39).add(0.17)).add(seed));
  const y = age.mul(3.9).sub(2.12).add(flash.mul(0.56));
  const swing = time.mul(2.47).add(b.mul(50)).add(age.mul(5.4));
  const air = cos(swing).mul(0.04);
  const sign = mix(-1, 1, smoothstep(0.494, 0.506, a));
  const forward = a.sub(0.5).mul(6.6).add(air).sub(age.mul(0.48)).add(sign.mul(flash).mul(0.43));
  const lateral = a.sub(0.58).mul(5.71).add(age.mul(1.37)).add(air.mul(1.74));
  const x = mix(forward, lateral, rear);
  const z = mix(b.mul(5.33).sub(4.11), b.mul(5.7).sub(1.04), rear)
    .add(sin(swing).mul(0.113));
  const centre = vec3(x, y, z);
  const dir = vec2(rear.mul(0.63).sub(0.31).add(air).add(sign.mul(flash).mul(0.38)), 1).normalize();
  const thickness = size.mul(0.0058).add(0.0038);
  const width = vec2(dir.y, dir.x.negate()).mul(positionLocal.x.mul(thickness));
  const tail = dir.mul(positionLocal.y.mul(thickness).mul(speed.mul(1.94).add(1).add(flash.mul(2.3))));
  mat.positionNode = centre.add(vec3(tail.add(width), 0));

  const sunX = mix(0.47, 0.87, rear);
  const ray = exp(abs(x.sub(sunX).sub(y.mul(0.294))).mul(-0.88));
  const blink = cos(time.mul(speed.mul(7.13).add(4.7)).add(across.mul(131))).abs().pow(11);
  const fade = sin(age.mul(Math.PI)).pow2();
  const peak = ray.mul(blink.mul(2.9).add(0.48)).add(flash.mul(0.76)).add(0.096);
  const veil = smoothstep(0.144, 0.56, length(vec2(x, y.sub(0.28))));
  const fill = fade.mul(peak).mul(size.mul(0.83).add(0.82)).mul(amount).mul(veil);
  const colour = mix(vec3(0.39, 0.68, 0.97), vec3(2.23, 1.18, 0.36),
    ray.add(across.mul(0.43)).clamp(0, 1));
  mat.colorNode = vertexStage(colour.mul(fill));
  mat.opacityNode = smoothstep(0.5, 0.041, length(uv().sub(0.5)));
  renews(mat, float(1));
  const dust = fx.track(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, 1252));
  dust.frustumCulled = false;
  dust.renderOrder = 6;
  return dust;
}

// A few chips of broken glass tumble independently about two axes. The
// rotating surface alternately reflects the cool sky and the low sun.
function glass(fx: FxScope, time: F, rear: F, flash: F, amount: F) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    -0.51, 0.39, 0, 0.32, 0.47, 0, 0.47, 0.04, 0, -0.24, -0.691, 0,
  ], 3));
  geo.setIndex([0, 1, 2, 0, 2, 3]);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, forceSinglePass: true,
  }));
  const i = float(instanceIndex);
  const a = hash(i.add(227)), b = hash(i.add(483)), d = hash(i.add(861));
  const spin = hash(i.add(321));
  const phase = fract(time.mul(d.mul(0.39).add(0.211)).add(hash(i.add(1413))));
  const angle = time.mul(0.818).add(spin.mul(13)).add(phase.mul(6.3));
  const centre = mix(-1, 1, smoothstep(0.499, 0.501, a));
  const x = centre.mul(a.sub(0.49).abs().mul(4.41).add(0.46).add(cos(angle).mul(0.19)).add(flash.mul(0.46)));
  const y = phase.mul(4.61).sub(2.16).add(flash.mul(0.58)).add(sin(angle).mul(0.07));
  const z = mix(-1, 1, rear).mul(b.mul(4.05).sub(0.66)).add(sin(angle).mul(0.27));
  const yaw = angle.add(d.mul(15)).add(time.mul(b.mul(2.8)));
  const pitch = angle.mul(1.69).add(time.mul(0.78)).sub(b.mul(6.27));
  const cy = cos(yaw), sy = sin(yaw), cx = cos(pitch), sx = sin(pitch);
  const right = vec3(cy, 0, sy);
  const up = vec3(sy.mul(sx).negate(), cx, cy.mul(sx));
  const normal = vec3(sy.mul(cx).negate(), sx.negate(), cy.mul(cx));
  const width = hash(i.add(161)).pow(3.71).mul(0.048).add(0.013);
  const face = right.mul(positionLocal.x.mul(spin.mul(0.61).add(0.29))).add(up.mul(positionLocal.y));
  mat.positionNode = vec3(x, y, z).add(face.mul(width));
  const light = vec3(mix(-0.49, 0.388, rear), 0.61, rear.mul(1.42).sub(0.71)).normalize();
  const brightness = abs(dot(normal, light));
  const mirror = brightness.pow(12.6);
  const glint = brightness.pow(54).mul(2.41);
  const skylight = vec3(0.089, 0.127, 0.193).mul(normal.y.add(0.74).max(0));
  const solar = vec3(1.89, 0.92, 0.303).mul(glint.add(mirror.mul(0.21))).mul(flash.add(0.89));
  mat.colorNode = vertexStage(solar.add(skylight));
  mat.opacityNode = vertexStage(sin(phase.mul(Math.PI)).pow2().mul(amount)
    .mul(mirror.mul(0.79).add(0.58)).min(1));
  renews(mat, float(1));
  const chips = fx.track(new THREE.InstancedMesh(geo, mat, 142));
  chips.frustumCulled = false;
  chips.renderOrder = 5;
  return chips;
}

/** Water sheared off the rising spray. As the grip slips, the fine
 * droplets lose their lift before the heavier dust does. Their trails
 * follow the instantaneous velocity, with the brightest bead at the tip. */
function rain(fx: FxScope, time: F) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
    forceSinglePass: true, blending: THREE.AdditiveBlending,
  }));
  const i = float(instanceIndex);
  const a = hash(i.add(711)), depth = hash(i.add(173)), size = hash(i.add(981)).pow(2.4);
  const scale = hash(i.add(327));
  const sweep = hash(i.add(59));
  const t = time.sub(SHOT_TIME.FAIL);
  const fall = smoothstep(-0.88, 0.61, t);
  const rate = scale.mul(0.984).add(0.533);
  const phase = fract(hash(i.add(2147)).add(t.mul(rate)));
  const drift = a.mul(1.34).sub(0.741);
  const eddy = t.mul(2.17).add(sweep.mul(7.51));
  const x = drift.sub(phase.mul(fall.mul(-0.263).add(0.153))).add(sin(eddy).mul(0.026));
  const y = phase.mul(-1.058).add(0.593);
  const z = depth.mul(-1.691).sub(0.022);
  const streak = rate.mul(size.mul(0.0216).add(0.0076)).mul(fall.mul(0.73).add(0.377));
  const tail = positionLocal.y.mul(streak);
  const width = positionLocal.x.mul(size.mul(0.000813).add(0.000411));
  const tilt = cos(eddy).mul(-0.058).div(rate).add(0.145).sub(fall.mul(0.249));
  mat.positionNode = vec3(x.add(width).add(tilt.mul(tail)), y.add(tail), z);
  const ray = exp(abs(x.add(0.111).sub(y.mul(0.413))).mul(-3.71));
  const edge = cos(eddy.mul(4.137).add(y.mul(13))).abs().pow(21);
  const blink = edge.mul(2.81).add(0.369);
  const colour = mix(vec3(0.394, 0.626, 0.943), vec3(1.313, 0.849, 0.394), ray);
  const fade = sin(phase.mul(Math.PI)).pow2().mul(size.mul(0.78).add(0.29));
  const wet = smoothstep(-0.493, 0.648, t).mul(smoothstep(1.46, 1.33, t));
  mat.colorNode = vertexStage(colour.mul(blink).mul(fade).mul(wet).mul(0.698));
  const thin = smoothstep(0.5, 0.06, abs(uv().x.sub(0.5)));
  const tip = exp(abs(uv().y.sub(0.117)).mul(-11)).mul(1.32);
  mat.opacityNode = thin.mul(smoothstep(0.997, 0.042, uv().y)).mul(tip.add(0.436));
  renews(mat, float(1));
  const drops = fx.track(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, DEVICE.handheld ? 719 : 2131));
  drops.frustumCulled = false;
  drops.renderOrder = 5;
  return drops;
}

export function createSpray(fx: FxScope, parent: THREE.Group) {
  const time = uniform(0), rear = uniform(0), flash = uniform(0), amount = uniform(0);
  const mist = spray(fx, time, rear, flash, amount);
  const shards = glass(fx, time, rear, flash, amount);
  const drops = rain(fx, time);
  parent.add(mist, shards, drops);
  const { STREET, FIST, BOOTS, RISE, REVERSE, IRIS, EYES, OPEN, CONTACT, PINCH, RELEASE, PUSH } = SHOT_TIME;
  const smooth = THREE.MathUtils.smoothstep;
  return (t: number) => {
    const back = t >= REVERSE && t < IRIS;
    const takeOff = smooth(t, BOOTS, RISE + 0.87);
    const pulse = Math.exp(-(((t - CONTACT - 0.28) / 0.47) ** 2));
    const wave = smooth(t, RELEASE, PUSH - 0.61);
    const ignition = smooth(t, EYES + 1.03, OPEN + 0.19);
    const quiet = smooth(t, STREET, FIST) * (1 - smooth(t, FIST, BOOTS));
    time.value = t;
    rear.value = back ? 1 : 0;
    flash.value = pulse + wave;
    amount.value = back ? 1.27 : quiet * 0.37 + takeOff * 0.28 + 0.36 * ignition + 0.73 * pulse + 0.77 * wave;
    const slipping = smooth(t, SHOT_TIME.FAIL - 0.76, SHOT_TIME.FAIL + 0.5) * (1 - smooth(t, RELEASE - 0.226, RELEASE));
    amount.value *= 1 - 0.69 * slipping;
    drops.visible = t >= SHOT_TIME.FAIL - 0.493 && t < RELEASE;
    mist.visible = amount.value > 0;
    shards.visible = back || (t > OPEN && (t < PINCH || t >= RELEASE));
  };
}
