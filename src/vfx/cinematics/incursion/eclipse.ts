import * as THREE from 'three/webgpu';
import {
  abs, attribute, cos, exp, float, fwidth, hash, instanceIndex, length, mix,
  positionLocal, sin, smoothstep, uniform, uv, vec2, vec3, vertexStage,
} from 'three/tsl';
import { fbm, n1 } from '../../../engine/noise';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { SHOT_TIME } from './blocking';

type F = THREE.Node<'float'>;
const impact = SHOT_TIME.LAND - SHOT_TIME.RETURN;

function emission(fx: FxScope) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending,
  }));
  renews(mat, float(1));
  return mat;
}

// The planets' joining point becomes the rim of the eclipse. A thin hot
// edge and outward streamers stay behind the card, leaving the print dark.
function limb(fx: FxScope, time: F) {
  const mat = emission(fx);
  const p = uv().sub(0.5).mul(4);
  const r = length(p).max(0.0001);
  const axis = p.div(r);
  const spin = time.mul(0.387);
  const slow = fbm(p.mul(4.7).add(vec2(time.negate(), spin)));
  const flow = fbm(axis.mul(8.7).add(r.mul(12)).sub(time.mul(2.42)).add(slow));
  const fine = fbm(axis.mul(32).sub(r.mul(24)).add(time.mul(3.2)).add(flow));
  const noise = slow.mul(0.42).add(flow.mul(0.59)).add(fine.mul(0.29));
  const current = axis.x.mul(0.47).add(axis.y.mul(0.39)).add(0.58);
  const flare = sin(axis.y.mul(8.4).add(axis.x.mul(3.3)).sub(time.mul(4.9))).pow2().mul(0.37);
  const sunlit = current.add(noise.mul(0.88)).add(flare).clamp(0.18, 1.74);
  const d = r.sub(1).add(noise.mul(0.0058));
  const width = fwidth(r).max(0.0031);
  const plasma = d.add(noise.mul(0.162));
  const outer = smoothstep(-0.02, 0.073, d);
  const hot = exp(abs(d).div(width).mul(-1.22)).mul(3.55);
  const shimmer = exp(abs(d).mul(-63)).mul(sunlit).mul(1.47);
  const ember = exp(abs(plasma).mul(-16)).mul(noise.add(0.47).max(0)).mul(2.78);
  const rays = n1(axis.mul(93).add(spin)).mul(0.44).add(flow).add(0.37).max(0).pow(2);
  const winds = rays.mul(exp(abs(d).mul(-6.3)));
  const surface = ember.add(winds).mul(outer).mul(sunlit).mul(1.67);
  const decay = smoothstep(2.17, 1.03, time);
  const contact = exp(time.sub(impact).pow2().mul(-148));
  const flash = exp(time.mul(-8.2)).mul(exp(r.mul(-3.78))).mul(7.84);
  const tint = vec3(1.7, 0.32, 0.045).mul(surface.add(shimmer))
    .add(vec3(2.38, 1.19, 0.39).mul(hot.mul(sunlit.add(0.147)).add(flash)));
  mat.colorNode = tint.mul(decay).mul(contact.mul(0.58).add(0.61)).mul(smoothstep(1.96, 1.47, r));
  const disk = new THREE.Mesh(new THREE.PlaneGeometry(4, 4), mat);
  disk.renderOrder = 2;
  return disk;
}

// Paired ribbons diverge at the apex but share footpoints. A packet of
// light races along the 3D curve, then the magnetic loop falls silent.
function loops(fx: FxScope, time: F) {
  const pos: number[] = [], st: number[] = [], lane: number[] = [], idx: number[] = [];
  const count = 57;
  for (let k = 0; k < 18; k++) {
    const seed = Math.sin(k * 13.72 + 0.58);
    const start = k < 10 ? 2.43 + 0.51 * seed : -0.378 + 0.891 * seed;
    const spread = 0.239 + 0.434 * (0.5 + 0.5 * Math.sin(k * 8.67));
    const height = 0.117 + 0.328 * (0.5 + 0.5 * Math.sin(k * 8.61 - 1.26));
    const tilt = 0.24 * Math.sin(k * 3.48 + 1.74);
    const width = 0.00431 + 0.00156 * (0.5 + 0.5 * Math.cos(k * 17.4));
    for (let branch = 0; branch < 2; branch++) {
      for (let i = 0; i <= count; i++) {
        const u = i / count, span = Math.sin(Math.PI * u);
        const a = start + spread * u + tilt * span + branch * 0.024 * span;
        const r = 0.99 + (height + branch * 0.037) * span ** 0.72;
        const z = tilt * span + 0.077 * Math.sin(u * Math.PI * 2) * seed;
        const id = pos.length / 3;
        for (const w of [-1, 1]) {
          const x = r + w * width;
          pos.push(Math.cos(a) * x, Math.sin(a) * x, z);
          st.push(u, w);
          lane.push(seed, 1 - branch * 0.72, k / 18);
        }
        if (i) idx.push(id - 2, id - 1, id, id, id - 1, id + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(st, 2));
  geo.setAttribute('lane', new THREE.Float32BufferAttribute(lane, 3));
  geo.setIndex(idx);
  const mat = emission(fx);
  mat.side = THREE.DoubleSide;
  mat.forceSinglePass = true;
  const u = uv().x, guide = attribute('lane', 'vec3');
  const phase = time.mul(0.859).sub(guide.x.mul(0.27)).sub(guide.z.mul(0.49));
  const glow = exp(abs(u.sub(phase)).mul(-56)).mul(5.2);
  const tail = exp(abs(u.sub(phase)).mul(-6.2));
  const edge = smoothstep(1, 0.12, abs(uv().y));
  const power = edge.mul(guide.y).mul(smoothstep(0, 0.26, time)).mul(smoothstep(1.96, 1.31, time));
  mat.colorNode = vec3(2.62, 1.165, 0.324).mul(tail.add(0.143))
    .add(vec3(3.94, 2.73, 1.16).mul(glow)).mul(power);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  return mesh;
}

// Ballistic embers: launch tangentially from the moving rim, retain some
// spin, and fall out of the magnetic field under gravity. Keep depth so
// the slab can occlude trajectories which pass behind it.
function embers(fx: FxScope, time: F) {
  const mat = emission(fx);
  const seed = float(instanceIndex);
  const angle = hash(seed).mul(2 * Math.PI);
  const speed = hash(seed.add(734));
  const size = hash(seed.add(117));
  const birth = hash(seed.add(231)).mul(1.11);
  const age = time.sub(birth).max(0);
  const dt = age.mul(speed.mul(0.35).add(0.89));
  const f = float(1).sub(exp(dt.mul(-1.94)));
  const turn = angle.add(f.mul(speed.mul(1.04).add(0.39)));
  const radial = vec2(cos(turn), sin(turn));
  const normal = vec2(radial.y.negate(), radial.x);
  const radius = f.mul(size.mul(1.5).add(0.36)).add(1);
  const velocity = normal.mul(speed.add(0.89)).add(radial).sub(vec2(0, dt.mul(3))).normalize();
  const width = size.mul(0.0093).add(0.0048);
  const tail = velocity.mul(positionLocal.x.mul(width).mul(speed.mul(3).add(1)));
  const cross = vec2(velocity.y.negate(), velocity.x).mul(positionLocal.y.mul(width));
  const xy = radial.mul(radius).sub(vec2(0, dt.pow2().mul(1.19))).add(cross).add(tail);
  const z = f.mul(hash(seed.add(343)).mul(1.45).sub(0.66));
  mat.positionNode = vec3(xy, z);
  const power = vertexStage(smoothstep(0, 0.063, age).mul(smoothstep(1.12, 0.41, dt)).mul(size.mul(2.07).add(0.74)));
  mat.colorNode = mix(vec3(2.5, 0.431, 0.098), vec3(5, 2.71, 0.84), vertexStage(speed)).mul(power);
  mat.opacityNode = smoothstep(0.5, 0.08, length(uv().sub(0.5)));
  const points = fx.track(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, 483));
  points.renderOrder = 4;
  points.frustumCulled = false;
  return points;
}

function ripples(fx: FxScope, time: F) {
  const mat = emission(fx);
  mat.side = THREE.DoubleSide;
  mat.forceSinglePass = true;
  const p = uv().sub(0.5).mul(12);
  const r = length(p);
  const age = time.sub(impact).max(0);
  const width = fwidth(r).mul(0.59).max(0.006);
  const source = age.mul(1.08).add(1).reciprocal().oneMinus();
  const current = source.mul(9.4).add(0.47);
  const phase = n1(p.mul(1.91).add(age.mul(1.93))).mul(0.39).add(0.77);
  const line = (d: F) => {
    const x = abs(r.sub(d));
    const sharp = exp(x.div(width).mul(-1.57));
    return sharp.add(exp(x.mul(-16)).mul(0.127)).mul(phase);
  };
  const amber = line(current.mul(0.77)).add(line(current.mul(0.56)).mul(0.64));
  const blue = line(current).add(line(current.mul(0.91)).mul(0.43));
  const shine = smoothstep(0, 0.079, age).mul(smoothstep(1.73, 0.41, age)).mul(smoothstep(6, 5.69, r));
  mat.colorNode = vec3(2.15, 1.08, 0.335).mul(amber).add(vec3(0.365, 1.42, 2.31).mul(blue)).mul(shine);
  const disk = new THREE.Mesh(new THREE.PlaneGeometry(12, 12), mat);
  disk.rotation.x = -Math.PI / 2;
  disk.renderOrder = 5;
  return disk;
}

/** All four draws exist before the first shot, including on the lab path.
 * No first-use particle simulation, fluid dispatch or new ring on impact. */
export function createEclipse(fx: FxScope) {
  const time = uniform(0);
  const set = fx.add(new THREE.Group());
  set.name = 'incursion-eclipse';
  set.visible = false;
  const halo = new THREE.Group();
  halo.add(limb(fx, time), loops(fx, time), embers(fx, time));
  const waves = ripples(fx, time);
  set.add(halo, waves);
  return { set, halo, waves, time };
}
