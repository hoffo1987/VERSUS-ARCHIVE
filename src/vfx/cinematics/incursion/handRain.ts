import * as THREE from 'three/webgpu';
import { attribute, cameraPosition, dot, mix, normalWorld, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { mulberry32 } from '../../../game/pool';
import { trackExpression } from './poseHistory';
import type { FxScope } from '../../VFXManager';

// A few larger drops sit proud of the skin. Bind each to one vertex,
// copying its weights and the same squeeze morph so a knuckle can carry
// a bead across the light without sliding the highlight across the nail.
export function beads(fx: FxScope, hand: THREE.SkinnedMesh, emitter: THREE.Node<'vec3'>, force: THREE.Node<'float'>, side: number) {
  const shape = new THREE.SphereGeometry(1, 10, 7);
  const surface = hand.geometry;
  const { position, normal, pads, skinIndex, skinWeight } = surface.attributes;
  const flex = surface.morphAttributes.position![0];
  const random = mulberry32(side < 0 ? 139048 : 33682);
  const sites: THREE.Vector3[] = [];
  const n = new THREE.Vector3(), p = new THREE.Vector3(), q = new THREE.Vector3(), v = new THREE.Vector3();
  const pos: number[] = [], clenched: number[] = [], norm: number[] = [];
  const weight: number[] = [], joint: number[] = [], indices: number[] = [];
  for (let k = 0; k < 1741 && sites.length < 148; k++) {
    const i = Math.floor(random() * position.count);
    p.fromBufferAttribute(position, i);
    if (p.y < 0.036 || pads.getY(i) < 0.664 || pads.getZ(i) > 0.42) continue;
    if (sites.some(site => site.distanceToSquared(p) < 0.000018)) continue;
    n.fromBufferAttribute(normal, i);
    if (n.lengthSq() < 0.93) continue;
    q.fromBufferAttribute(flex, i);
    sites.push(p.clone());
    const r = 0.00024 + 0.000655 * random() ** 2.4;
    const start = pos.length / 3;
    for (let t = 0; t < shape.attributes.position.count; t++) {
      v.fromBufferAttribute(shape.attributes.position, t);
      const h = n.dot(v);
      v.addScaledVector(n, 0.098 - h * 0.267).multiplyScalar(r);
      pos.push(p.x + v.x, p.y + v.y, p.z + v.z);
      clenched.push(q.x + v.x, q.y + v.y, q.z + v.z);
      v.fromBufferAttribute(shape.attributes.normal, t).addScaledVector(n, 0.36 * h).normalize();
      norm.push(v.x, v.y, v.z);
      for (let b = 0; b < 4; b++) {
        joint.push(skinIndex.getComponent(i, b));
        weight.push(skinWeight.getComponent(i, b));
      }
    }
    for (const index of shape.index!.array) indices.push(index + start);
  }
  shape.dispose();
  // Fine, tapered hairs on the backs of the hands. Each ribbon follows
  // a metacarpal, from the sculpted surface towards the knuckles.
  const down = new Array<number>(pos.length / 3).fill(0);
  const tangent = new THREE.Vector3(), cross = new THREE.Vector3();
  const along = new THREE.Vector3(), axis = new THREE.Vector3();
  const curl = new THREE.Vector3(), base = new THREE.Vector3();
  const populated = new Set<number>();
  for (let k = 0; k < 7401 && populated.size < 367; k++) {
    const i = Math.floor(random() * position.count);
    p.fromBufferAttribute(position, i);
    if (p.y < -0.003 || p.y > 0.091 || pads.getX(i) < 0.516 || pads.getY(i) < 0.659) continue;
    if (populated.has(i) || random() < p.y * 7.3) continue;
    n.fromBufferAttribute(normal, i);
    if (n.lengthSq() < 0.91 || n.z < -0.094) continue;
    q.fromBufferAttribute(flex, i);
    populated.add(i);
    tangent.set(p.x * 6.1 + (random() - 0.5) * 0.99, 1, (random() - 0.5) * 0.76)
      .projectOnPlane(n).normalize();
    cross.crossVectors(n, tangent).normalize();
    axis.copy(cross).applyAxisAngle(tangent, (random() - 0.5) * 2.92);
    const length = (0.00176 + random() ** 1.31 * 0.00344) * (1.29 - p.y * 6.21);
    const width = 0.000079 + 0.000058 * random();
    const arc = 0.23 + random() * 0.627, sway = (random() - 0.5) * 0.73;
    const colour = 0.277 + 0.693 * random();
    for (let j = 0; j <= 4; j++) {
      const t = j / 4;
      const top = pos.length / 3;
      curl.copy(tangent).multiplyScalar(t * length)
        .addScaledVector(n, arc * (t - t * t * 0.846) * length - 0.000022)
        .addScaledVector(cross, sway * t * t * length);
      along.copy(n).addScaledVector(tangent, (t * 1.692 - 1) * arc).normalize();
      for (const sign of [-1, 1]) {
        base.copy(curl).addScaledVector(axis, sign * width * (1 - 0.873 * t));
        pos.push(p.x + base.x, p.y + base.y, p.z + base.z);
        clenched.push(q.x + base.x, q.y + base.y, q.z + base.z);
        norm.push(along.x, along.y, along.z);
        down.push(colour * (0.721 + 0.264 * t));
        for (let b = 0; b < 4; b++) {
          joint.push(skinIndex.getComponent(i, b));
          weight.push(skinWeight.getComponent(i, b));
        }
      }
      if (!j) continue;
      indices.push(top - 2, top, top + 1, top + 1, top - 1, top - 2,
        top + 1, top, top - 2, top - 2, top - 1, top + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('down', new THREE.Float32BufferAttribute(down, 1));
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joint, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
  geo.setIndex(indices);
  geo.morphAttributes.position = [new THREE.Float32BufferAttribute(clenched, 3)];
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const view = cameraPosition.sub(positionWorld).normalize();
  const rim = dot(normalWorld, view).abs().oneMinus().clamp(0, 1);
  const sun = dot(normalWorld, view.add(vec3(-0.615, 0.531, -0.583)).normalize()).clamp(0, 1);
  const beam = emitter.sub(positionWorld);
  const spec = dot(normalWorld, view.add(beam.normalize()).normalize()).clamp(0, 1).pow(21);
  const sky = dot(normalWorld, view.add(vec3(0.583, 0.432, 0.629)).normalize()).clamp(0, 1).pow(53);
  const pulse = force.div(dot(beam, beam).mul(1527).add(0.713));
  const glint = sun.pow(27).mul(8.39).add(spec.mul(pulse).mul(9.34)).add(rim.pow(4).mul(0.179));
  const warm = vec3(1, 0.535, 0.193).mul(glint);
  const fibre = attribute('down', 'float');
  const strand = smoothstep(0.001, 0.083, fibre);
  const rimLight = dot(normalWorld, vec3(-0.981, 0.172, -0.092)).clamp(0, 1);
  const gold = vec3(1, 0.376, 0.068).mul(rimLight.pow(5)).mul(rim.pow(1.34).add(0.164)).mul(8.91);
  const nap = vec3(0.063, 0.024, 0.011).add(gold).add(vec3(0.697, 0.816, 1).mul(sky).mul(2.32));
  const drops = warm.add(vec3(0.628, 0.746, 1.032).mul(sky)).add(vec3(0.116, 0.061, 0.039));
  const wet = glint.add(sky).mul(0.673).add(rim.mul(0.423)).add(0.183).mul(1.04).min(1);
  mat.colorNode = mix(drops, nap, strand);
  mat.opacityNode = mix(wet, fibre.mul(rim.mul(0.895).add(0.428)).min(1), strand);
  const film = new THREE.SkinnedMesh(geo, mat);
  film.bind(hand.skeleton, hand.bindMatrix);
  film.morphTargetInfluences = hand.morphTargetInfluences;
  film.frustumCulled = false;
  trackExpression(fx, film, mat);
  hand.add(film);
  return film;
}
