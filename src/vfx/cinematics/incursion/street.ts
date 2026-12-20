import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  abs, cameraPosition, dot, exp, float, fwidth, mix, modelWorldMatrixInverse, normalLocal, normalView,
  positionLocal, positionViewDirection, sin, smoothstep, texture, uniform, uv, vec2, vec3, vec4, vertexStage,
} from 'three/tsl';
import { cells, fbm, n2 } from '../../../engine/noise';
import { mulberry32 } from '../../../game/pool';
import { SHOT_TIME } from './blocking';
import { tarmac } from './atlas';
import type { FxScope } from '../../VFXManager';

const GROUND = -1.85;
type F = THREE.Node<'float'>;

/** Project the fixed contact shadows and cracks into the most visible twelve metres.
 * The asphalt grain, paint wear and reflected light stay in scene units. */
function damage() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d')!;
  c.fillStyle = '#aaa';
  c.fillRect(0, 0, 1024, 1024);
  c.scale(1024 / 12, 1024 / 12);
  c.translate(6, 8);
  const rand = mulberry32(2750);

  // Midpoint displacement at successively smaller scales, with short tributaries.
  function crack(x: number, z: number, dx: number, dz: number, width: number, forks: number) {
    const path = new Path2D();
    path.moveTo(x, z);
    function split(a: number, b: number, u: number, v: number, level: number) {
      if (level === 0) {
        path.lineTo(a + u, b + v);
        return;
      }
      const deflect = (rand() - 0.5) * 0.43;
      const x1 = u * 0.5 + v * deflect;
      const z1 = v * 0.5 - u * deflect;
      split(a, b, x1, z1, level - 1);
      split(a + x1, b + z1, u - x1, v - z1, level - 1);
      if (forks && level === 3 && rand() < 0.68) {
        const side = rand() > 0.5 ? 1 : -1;
        crack(a + x1, b + z1, u - v * side, v + u * side, width * 0.56, forks - 1);
      }
    }
    split(x, z, dx, dz, 6);
    c.lineJoin = 'round';
    c.strokeStyle = '#eee';
    c.lineWidth = width + 0.018;
    c.stroke(path);
    c.strokeStyle = '#151515';
    c.lineWidth = width;
    c.stroke(path);
  }
  crack(-3.4, -0.65, 4.9, 1.49, 0.047, 2);
  crack(3.55, -1.35, -4.85, 0.82, 0.055, 2);
  crack(-2.2, -4.1, 5.4, 2.4, 0.033, 2);
  crack(-2.7, 1.9, 1.18, -4.25, 0.029, 1);

  // Recessed inspection cover, 64 cm across, including rim and drainage slots.
  c.save();
  c.translate(1.37, -0.42);
  c.rotate(0.28);
  for (const [radius, grey] of [[0.35, '#333'], [0.33, '#ddd'], [0.32, '#333'], [0.3, '#666']] as const) {
    c.beginPath();
    c.arc(0, 0, radius, 0, Math.PI * 2);
    c.fillStyle = grey;
    c.fill();
  }
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.055;
    const h = Math.sqrt(0.26 ** 2 - x * x);
    c.fillStyle = '#aaa';
    c.fillRect(x, -h, 0.031, h * 2);
    c.fillStyle = '#202020';
    c.fillRect(x, -h, 0.023, h * 2 - 0.012);
  }
  c.restore();
  function shade(x: number, z: number, w: number, d: number, yaw: number, h: number) {
    if (w < 0.024 || z < -7.3 || z > 3.3 || Math.abs(x) > 5.5) return;
    // The light sits between the piles. Its penumbra widens away from the contact.
    for (let i = 3; i >= 0; i--) {
      const reach = i * h * 0.16;
      const r = 0.48 + i * 0.095;
      c.fillStyle = i === 0 ? 'rgba(0,0,0,0.66)' : 'rgba(0,0,0,0.18)';
      c.beginPath();
      c.ellipse(x + x * reach, z + z * reach, w * r, d * r, -yaw, 0, Math.PI * 2);
      c.fill();
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.flipY = false;
  map.anisotropy = 4;
  return { map, shade };
}

function asphalt(fx: FxScope, map: THREE.Texture, heat: F, wave: THREE.Node<'vec4'>) {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const p = positionLocal.xz;
  const grain = n2(p.mul(47));
  const dust = fbm(p.mul(6.7));
  const stain = fbm(p.mul(1.36));
  const grit = cells(p.mul(28));
  const shade = texture(map, p.add(vec2(6, 8)).div(12)).r.mul(1.5);
  const gravel = texture(tarmac, p.mul(0.61).add(vec2(0.51, 0.41))).bias(float(-0.67)).rgb;
  const rough = grain.mul(0.29).add(dust.mul(0.29)).add(stain.mul(0.37)).add(grit.mul(0.34))
    .add(gravel.g.mul(7.31)).add(0.31).max(0.14);
  const road = vec3(0.026, 0.034, 0.043).mul(rough);

  // Two 11 cm painted lines. The edge filter expands at the vanishing point.
  const line = abs(abs(p.x.add(0.22)).sub(0.116)).add(dust.mul(0.013));
  const aa = fwidth(p.x).max(0.003);
  const edge = smoothstep(aa.negate().add(0.055), aa.add(0.055), line).oneMinus();
  const chip = smoothstep(-0.41, 0.185, dust.add(grain.mul(0.68)).add(stain.mul(0.54)).sub(gravel.g.mul(0.69)));
  const paint = mix(road, vec3(0.247, 0.141, 0.036).mul(rough), edge.mul(chip));
  const toe = vec2(abs(p.x.sub(p.y.mul(0.057))).sub(0.121).sub(p.y.mul(0.18)), p.y.sub(0.034));
  const contact = toe.mul(vec2(11.9, 5.3)).div(wave.z.mul(1.76).add(1));
  const shadow = exp(dot(contact, contact).pow(2).negate()).mul(wave.z.mul(0.755).sub(0.996)).add(1);
  const shore = p.mul(vec2(1.18, 1.65)).length().add(stain.mul(0.22)).add(dust.mul(0.05));
  const puddle = smoothstep(0.51, 0.79, shore).oneMinus();
  // Two capillary wave packets interfere at take-off. The later pressure
  // front is a single broader disturbance centred below the airborne figure.
  const packet = (centre: F) => {
    const r = p.sub(vec2(centre, 0.06)).length();
    const phase = r.sub(wave.x).add(grain.mul(0.0026));
    const envelope = exp(abs(phase).mul(-13));
    return sin(phase.mul(133)).mul(envelope);
  };
  const offset = wave.w.oneMinus().mul(0.11);
  const slope = packet(offset).add(packet(offset.negate())).mul(wave.y);
  const crest = slope.max(0).pow(2).mul(1.72);
  const wake = sin(p.length().mul(86).sub(wave.x.mul(84)).add(stain.mul(1.04).add(dust.mul(0.41))))
    .mul(exp(abs(p.length().sub(wave.x.mul(0.79))).mul(-6.3))).mul(wave.y);

  // The low sun reflects along a line from the moving eye to the horizon.
  // Small lateral ripples break the reflection into narrow horizontal streaks.
  const eye = modelWorldMatrixInverse.mul(vec4(cameraPosition, 1)).xyz;
  const t = eye.z.sub(p.y).div(eye.z.add(12));
  const ripple = n2(p.mul(vec2(5.1, 64))).add(fbm(p.mul(vec2(2.4, 17))).mul(0.52));
  const wet = smoothstep(-0.2, 0.06, stain.add(dust.mul(0.48)).sub(grit.mul(0.36)).add(0.15)).max(puddle);
  const normal = ripple.mul(0.32).add(gravel.g.sub(0.066).mul(1.51)).add(grain.mul(0.21)).add(dust.mul(0.12))
    .mul(puddle.mul(-0.79).add(1)).add(slope.mul(0.35)).add(wake.mul(0.126));
  const reflected = p.x.sub(eye.x).sub(t.mul(eye.x.negate().add(2.14))).add(normal);
  const glint = exp(reflected.mul(reflected).mul(-38)).mul(ripple.add(0.55).max(0).pow(2));
  const ray = exp(reflected.abs().mul(-3.1)).mul(wet.add(0.17));
  const pool = exp(abs(p.y.add(0.47)).pow(2).mul(-0.085));
  const flecks = smoothstep(0.074, 0.21, gravel.g).mul(wet).mul(ripple.add(0.35).max(0));
  const spec = ray.mul(0.72).add(glint.mul(wet).mul(6.34)).add(flecks.mul(ray.add(0.071)).mul(4.93)).mul(pool);
  const sky = mix(vec3(0.028, 0.062, 0.092), vec3(0.39, 0.19, 0.094), exp(abs(p.x).mul(-1.3)));
  // Mirror the ankles below the plane along the view ray; the reflected
  // toes pull away from the contact shadows as the feet rise.
  const ratio = eye.z.sub(0.06).div(eye.z.sub(p.y).max(0.02));
  const reflectedX = p.x.sub(eye.x).mul(ratio).add(eye.x).add(normal.mul(0.064));
  const height = ratio.sub(1).mul(eye.y.sub(GROUND)).sub(wave.z.mul(0.29));
  const boot = smoothstep(0.025, 0.065, abs(abs(reflectedX).sub(0.11))).oneMinus()
    .mul(smoothstep(-0.038, 0.013, height)).mul(smoothstep(0.05, 0.39, height).oneMinus()).mul(puddle);
  const water = sky.mul(wet).mul(ripple.mul(0.23).add(0.59)).mul(slope.mul(0.53).add(1).max(0.07));
  const delta = vec2(abs(p.x).sub(0.86), p.y);
  const spill = exp(dot(delta, delta).mul(-0.78)).mul(rough).mul(0.26);
  const streak = delta.mul(vec2(3.9, 0.33)).add(normal.mul(1.6));
  const gleam = exp(dot(streak, streak).negate()).mul(wet).mul(0.55);
  const gold = vec3(1, 0.53, 0.195).mul(spill.add(gleam).mul(heat).add(spec.mul(heat.mul(0.66).add(0.34))));
  const wetPaint = mix(paint, road, puddle.mul(0.78));
  const pebbles = gravel.g.mul(6.31).add(0.49).clamp(0.22, 1.86);
  const surface = wetPaint.add(water.mul(0.73)).add(gold).mul(boot.mul(-0.87).add(1))
    .mul(mix(pebbles, 1, puddle.mul(0.934)))
    .add(vec3(1.3, 0.8, 0.36).mul(crest.add(wake.max(0).pow(2).mul(0.98)))).mul(shadow).mul(shade);
  const distance = smoothstep(1.2, 9.1, p.y.negate().add(stain.mul(0.62)));
  const air = vec3(0.083, 0.086, 0.11).add(vec3(0.76, 0.29, 0.068)
    .mul(heat.add(0.24)).mul(exp(abs(p.x).mul(-0.47))).mul(stain.mul(0.29).add(0.94)));
  mat.colorNode = mix(surface, air, distance);
  const plane = new THREE.PlaneGeometry(28, 29).rotateX(-Math.PI / 2).translate(0, GROUND, 0.5);
  return new THREE.Mesh(plane, mat);
}

/** A capillary sheet follows each sole for an instant. Its lobed rim
 * ruptures into the independent ballistic drops below. */
function meniscus(fx: FxScope, parent: THREE.Group) {
  const N = 228, H = 9;
  const geometry = new THREE.PlaneGeometry(1, 1, N, H);
  const pos = geometry.attributes.position as THREE.BufferAttribute;
  pos.setUsage(THREE.DynamicDrawUsage);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({
    fog: false, side: THREE.DoubleSide, transparent: true, depthWrite: false, forceSinglePass: true,
  }));
  const strength = uniform(0);
  const rim = dot(normalView, positionViewDirection).abs().oneMinus().clamp(0, 1);
  const caustic = abs(dot(normalView, vec3(0.39, 0.63, 0.669))).pow(17);
  const film = n2(uv().mul(vec2(141, 9.2))).mul(0.68).add(0.64);
  const outline = smoothstep(0.74, 0.985, uv().y);
  const bronze = vec3(1.16, 0.79, 0.477);
  mat.colorNode = vec3(0.069, 0.045, 0.03)
    .add(bronze.mul(rim.pow(3).mul(1.56).add(caustic.mul(2.16)).add(outline.mul(1.69))).mul(film));
  mat.opacityNode = rim.mul(0.49).add(outline.mul(0.71)).add(film.mul(0.57))
    .mul(smoothstep(0, 0.29, uv().y)).mul(strength).min(1);
  const arcs = [-1, 1].map(s => {
    const sheet = new THREE.Mesh(s > 0 ? geometry : geometry.clone(), mat);
    sheet.position.set(0.126 * s, GROUND, 0.029);
    sheet.rotation.y = 0.057 + s * 0.18;
    sheet.frustumCulled = false;
    sheet.scale.x = s;
    parent.add(sheet);
    return sheet;
  });
  const smooth = THREE.MathUtils.smoothstep;
  return (age: number) => {
    const active = age > -0.02 && age < 1.05;
    for (const sheet of arcs) sheet.visible = active;
    if (!active) return;
    strength.value = smooth(age, -0.01, 0.25) * (1 - smooth(age, 0.56, 1.05));
    for (const sheet of arcs) {
      const s = sheet.scale.x;
      const stamp = age + 0.046 * s;
      const t = smooth(stamp, 0.02, 0.97);
      const lift = smooth(stamp, 0.033, 0.49) * (1 - smooth(stamp, 0.49, 0.927));
      const vertices = sheet.geometry.attributes.position;
      for (let i = 0; i <= N; i++) {
        const a = i * 2 * Math.PI / N;
        const p = Math.sin(a), q = Math.cos(a);
        const curl = Math.cos(a * 11 + s * 1.047 + 3 * t) + 0.73 * Math.sin(24 * a - 2.64 * t);
        const peak = Math.pow(Math.max(0, Math.sin(17 * a + curl * 1.24 + t * 1.44)), 4);
        const cavity = Math.sin(a * 3 + s * 2.3) - Math.sin(5 * a + s * 0.281 + t);
        const splash = lift * Math.max(0, 0.01 + 0.012 * curl + 0.046 * peak + 0.014 * cavity);
        for (let j = 0; j <= H; j++) {
          const v = 1 - j / H;
          const start = (0.023 - 0.018 * v) * (1 - v);
          const r = 0.017 * curl * t + start + t * (0.108 + v * v * 0.025);
          vertices.setXYZ(j * (N + 1) + i, p * (0.061 + r), 0.0007 + v * (0.004 + splash), q * (0.139 + r));
        }
      }
      vertices.needsUpdate = true;
      sheet.geometry.computeVertexNormals();
    }
  };
}

/** Short ballistic sprays from the soles. A single opaque instance batch
 * catches the backlight while the drops are airborne. */
function spray(fx: FxScope, parent: THREE.Group) {
  const rand = mulberry32(348);
  const drops = Array.from({ length: 642 }, (_, i) => {
    const angle = rand() * Math.PI * 2;
    const speed = 0.16 + rand() * 0.74;
    return {
      side: i % 2 ? 1 : -1,
      delay: rand() ** 1.4 * 0.405,
      dx: Math.cos(angle), dz: Math.sin(angle), speed,
      up: 0.52 + rand() * 1.18,
      radius: 0.00071 + rand() ** 2 * 0.00251,
    };
  });
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const edge = dot(normalView, positionViewDirection).abs().oneMinus().max(0);
  const catchLight = dot(normalView, vec3(0.38, 0.84, 0.38)).max(0).pow(4);
  mat.colorNode = vec3(0.072, 0.054, 0.043).add(vec3(5.1, 3.21, 1.57).mul(catchLight.add(edge.pow(2))));
  const mist = fx.track(new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1), mat, drops.length));
  mist.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mist.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, GROUND + 0.08, 0.06), 0.57);
  mist.count = 0;
  parent.add(mist);
  const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion();
  const up = new THREE.Vector3(0, 1, 0), velocity = new THREE.Vector3(), position = new THREE.Vector3(), scale = new THREE.Vector3();
  return (age: number, shock: boolean) => {
    mist.visible = age >= 0 && age < 0.84;
    if (!mist.visible) return;
    mist.boundingSphere!.radius = shock ? 1.55 : 0.703;
    mist.count = drops.length;
    let active = 0;
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i]!;
      const t = age - d.delay;
      const h = t * (d.up - 4.905 * t);
      if (h <= 0) {
        // Keep stable instance slots for the temporal pass.
        matrix.makeScale(0.0001, 0.0001, 0.0001).setPosition(0, GROUND - 0.1, 0);
      } else {
        active++;
        const speed = d.speed * (shock ? 3.2 : 1);
        const r = speed * t;
        const size = d.radius * (shock ? 1.45 : 1);
        position.set(d.side * 0.11 + d.dx * (0.057 + r), GROUND + h, 0.06 + d.dz * (0.093 + r));
        velocity.set(d.dx * speed, d.up - 9.81 * t, d.dz * speed);
        scale.set(size, size * (1 + velocity.length() * 0.98), size);
        rotation.setFromUnitVectors(up, velocity.normalize());
        matrix.compose(position, rotation, scale);
      }
      mist.setMatrixAt(i, matrix);
    }
    mist.visible = active > 0;
    if (mist.visible) mist.instanceMatrix.needsUpdate = true;
  };
}

/** Broken I sections and reinforcing bars. A single merged draw for all the steel. */
function steel(fx: FxScope, parent: THREE.Group, heat: F) {
  const parts: THREE.BufferGeometry[] = [];
  const rand = mulberry32(703);
  for (const [x, z, span, slope, yaw] of [
    [-3.02, -0.75, 2.15, -0.28, 0.69], [3.38, -1.42, 2.86, 0.23, -0.57],
    [2.77, -4.06, 1.65, -0.21, 0.16], [-4.47, -2.52, 2.2, 0.31, -0.78],
  ]) {
    const side = Math.sign(x);
    for (const lip of [-1, 0, 1]) {
      const plate = new THREE.BoxGeometry(span, lip ? 0.022 : 0.19, lip ? 0.16 : 0.014);
      plate.translate(0, lip * 0.1, 0).rotateX(0.35 * side).rotateZ(slope).rotateY(yaw);
      parts.push(plate.translate(x, GROUND + 0.36, z));
    }
    for (let i = 0; i < 6; i++) {
      const bx = x + (rand() - 0.5) * 0.8;
      const bz = z + (rand() - 0.5) * 0.55;
      const h = GROUND + 0.56 + rand() * 0.42;
      const bend = (rand() - 0.54) * 0.53;
      const arc = new THREE.CatmullRomCurve3([
        new THREE.Vector3(bx, GROUND, bz),
        new THREE.Vector3(bx + bend, h - 0.16, bz + 0.07),
        new THREE.Vector3(bx + bend * 1.5, h, bz + 0.22),
        new THREE.Vector3(bx + bend - side * 0.23, h - rand() * 0.23, bz + 0.28),
      ]);
      parts.push(new THREE.TubeGeometry(arc, 10, 0.009, 5, false));
    }
    // Thin remnants of wire ties, arcing out from the web of each girder.
    for (let i = 0; i < 3; i++) {
      const start = x - side * (0.25 + 0.15 * i);
      const h = GROUND + 0.58 + rand() * 0.28;
      const arc = new THREE.CatmullRomCurve3([
        new THREE.Vector3(start, GROUND + 0.13, z),
        new THREE.Vector3(start + side * 0.06, h, z + 0.08),
        new THREE.Vector3(start - side * 0.16, h - 0.11, z + 0.32),
        new THREE.Vector3(start - side * 0.38, h - 0.24, z + 0.35),
      ]);
      parts.push(new THREE.TubeGeometry(arc, 13, 0.0065, 5, false));
    }
  }
  const metal = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const n = normalView;
  const rim = dot(n, positionViewDirection).abs().oneMinus().max(0).pow(4);
  const uv = positionLocal.xy.add(positionLocal.z);
  const rust = fbm(uv.mul(8));
  const wear = n2(uv.mul(61)).add(rust).mul(0.74).add(0.67).max(0.08);
  const spec = dot(n, vec3(-0.49, 0.76, 0.43)).max(0).pow(27).mul(wear);
  const edges = dot(n, vec3(0.24, 0.88, -0.41)).max(0).mul(rim).mul(1.77);
  metal.colorNode = mix(vec3(0.011, 0.014, 0.021), vec3(0.116, 0.047, 0.025), smoothstep(0, 0.46, rust))
    .add(vec3(0.86, 0.49, 0.245).mul(rim.mul(0.19).add(edges).add(spec)).mul(heat.add(0.23)));
  parent.add(new THREE.Mesh(mergeGeometries(parts), metal));
  for (const part of parts) part.dispose();
}

/** Street, water displaced at lift-off, and the later pressure front. */
export function createStreet(fx: FxScope, parent: THREE.Group): (time: number, heat: number) => void {
  const glow = uniform(0);
  const wave = uniform(new THREE.Vector4(0, 0, 0, 0));
  const { map, shade } = damage();
  fx.track(map);
  parent.add(asphalt(fx, map, glow, wave));
  const splash = spray(fx, parent);
  const sheet = meniscus(fx, parent);
  steel(fx, parent, glow);

  const rand = mulberry32(1536);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const n = vertexStage(normalLocal.normalize());
  const p = positionLocal;
  const sun = vec3(0, -0.5, 0).sub(p);
  const key = dot(n, vec3(-0.37, 0.64, -0.67)).max(0);
  const bounce = dot(n, sun.normalize()).max(0).mul(glow).div(dot(sun, sun).mul(0.21).add(1));
  const q = p.xz.add(vec2(p.y.mul(0.64), p.y.mul(-0.87)));
  const grit = n2(q.mul(41)).mul(0.58).add(fbm(q.mul(9)).mul(0.48)).add(1).max(0.1);
  const shadow = texture(map, p.xz.add(vec2(6, 8)).div(12)).r.mul(1.5).clamp(0.24, 1);
  const occlusion = mix(shadow, 1, smoothstep(GROUND + 0.09, GROUND + 0.32, p.y));
  const rim = dot(normalView, positionViewDirection).abs().oneMinus().max(0).pow(4);
  const edge = dot(n, vec3(0, 0.56, -1.78).sub(p).normalize()).max(0).mul(rim);
  const glints = smoothstep(1.16, 1.58, grit).mul(key.pow(3)).mul(0.58);
  mat.colorNode = vec3(0.024, 0.026, 0.032).add(vec3(0.15, 0.167, 0.19).mul(key))
    .add(vec3(0.79, 0.56, 0.34).mul(bounce))
    .add(vec3(1.39, 0.8, 0.44).mul(edge.mul(1.61).add(glints)).mul(glow)).mul(grit).mul(occlusion);

  function broken(detail: number) {
    const geo = new THREE.IcosahedronGeometry(0.56, detail);
    const attr = geo.getAttribute('position');
    for (let i = 0; i < attr.count; i++) {
      const x = attr.getX(i), y = attr.getY(i), z = attr.getZ(i);
      const r = 0.96 + 0.27 * Math.sin(31 * x + 19 * y + 8 * z) + 0.14 * Math.cos(41 * z - 7 * y);
      attr.setXYZ(i, x * r, Math.min(y * r, 0.41 + 0.3 * x), z * r);
    }
    geo.computeVertexNormals();
    return geo;
  }
  // A chipped outer corner and narrow bevels catch the side light on the kerb.
  const section = new THREE.Shape();
  section.moveTo(-0.45, -0.46);
  section.lineTo(0.45, -0.46);
  section.lineTo(0.45, 0.21);
  section.lineTo(0.36, 0.25);
  section.lineTo(0.24, 0.46);
  section.lineTo(-0.38, 0.46);
  section.lineTo(-0.45, 0.34);
  section.closePath();
  const concrete = new THREE.ExtrudeGeometry(section, {
    depth: 0.936, bevelThickness: 0.032, bevelSize: 0.04, bevelSegments: 1,
  }).translate(0, 0, -0.468);
  const blocks = fx.track(new THREE.InstancedMesh(concrete, mat, 390));
  const rubble = fx.track(new THREE.InstancedMesh(broken(1), mat, 136));
  const chips = fx.track(new THREE.InstancedMesh(broken(0), mat, 840));
  blocks.count = chips.count = rubble.count = 0;
  parent.add(blocks, chips, rubble);
  const transform = new THREE.Object3D();
  const dye = new THREE.Color();
  function place(mesh: THREE.InstancedMesh, x: number, z: number, w: number, h: number, d: number, yaw: number, tilt: number,
    lift = 0, tint = 0xa8a6a4, cast = true) {
    transform.position.set(x, GROUND + h * 0.36 + lift, z);
    transform.rotation.set((rand() - 0.5) * tilt, yaw, (rand() - 0.5) * tilt);
    transform.scale.set(w, h, d);
    transform.updateMatrix();
    mesh.setMatrixAt(mesh.count, transform.matrix);
    mesh.setColorAt(mesh.count++, dye.setHex(tint).multiplyScalar(rand() * 0.79 + 0.48));
    if (cast) shade(x, z, w, d, yaw, h);
  }

  for (const side of [-1, 1]) {
    for (let i = 0; i < 21; i++) {
      const z = i * 0.88 - 13.45;
      const shift = Math.abs(z) < 1.7 ? rand() * 0.31 : 0;
      place(blocks, side * (3.47 - shift), z, 0.25, 0.19, 0.853, shift, shift * 1.7);
      for (let j = 0; j < 5; j++) {
        place(blocks, side * (4.11 + j * 1.05), z, 1.036, 0.16, 0.865, 0, 0.028, 0, 0x757580, false);
      }
    }
    // A broad pavement-side fall with a lower skirt of spalled concrete and brick.
    for (const [cx, cz] of [[2.98, side < 0 ? -0.26 : 0.14], [4.23, -1.96], [3.45, -4.65], [5.63, -3.2]]) {
      for (let i = 0; i < 17; i++) {
        const x = cx + (rand() - 0.5) * 1.85;
        const z = cz + (rand() - 0.5) * 2.46;
        const h = Math.max(0, 1 - Math.hypot(x - cx, (z - cz) * 0.75));
        const w = 0.27 + h * 0.6 + rand() * 0.39;
        place(rubble, side * x, z, w, w * (0.49 + rand() * 0.45), w * 0.91, rand() * 3, 1.45, x > 3.6 ? 0.12 : 0);
      }
      for (let i = 0; i < 17; i++) {
        const x = cx + (rand() - 0.5) * 2.16;
        const z = cz + (rand() - 0.5) * 2.68;
        const lift = x > 3.6 ? 0.13 : 0;
        place(blocks, x * side, z, 0.18 + rand() * 0.1, 0.091, 0.13, rand() * 3, 1.6, lift, rand() < 0.77 ? 0xac6146 : 0x626264);
      }
    }
    for (let i = 0; i < 420; i++) {
      const z = 1.35 - rand() ** 1.6 * 7.5;
      const x = 0.62 + rand() * 3.67;
      const w = 0.014 + rand() ** 2 * (x > 2 ? 0.29 : 0.095);
      const glass = i % 9 === 0;
      place(chips, side * x, z, w, glass ? 0.008 : w * 0.71, w * (0.61 + rand()), rand() * 6,
        glass ? 0.18 : 1.16, x > 3.6 ? 0.13 : 0, glass ? 0xb1ecff : 0xa09d9a);
    }
  }
  return (time, heat) => {
    glow.value = heat * (1 + 0.042 * Math.sin(time * 17) + 0.021 * Math.cos(time * 27));
    const shock = time >= SHOT_TIME.RELEASE;
    const age = time - (shock ? SHOT_TIME.RELEASE : SHOT_TIME.RISE - 0.03);
    const strength = THREE.MathUtils.smoothstep(age, 0, 0.085) * Math.exp(-Math.max(0, age) * (shock ? 1.72 : 0.79));
    wave.value.set(Math.max(0, age) * (shock ? 3.8 : 0.328) + 0.068, strength,
      THREE.MathUtils.smoothstep(time, SHOT_TIME.RISE, SHOT_TIME.REVERSE - 0.21), shock ? 1 : 0);
    // Stretch the real ballistic trajectories over the slow dolly. The
    // second sheet leaves the ground a fraction after the soles release.
    sheet(shock ? -1 : age);
    splash(shock ? age : (age - 0.293) * 0.41, shock);
  };
}
