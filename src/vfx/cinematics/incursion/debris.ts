import * as THREE from 'three/webgpu';
import { dot, normalLocal, normalView, positionGeometry, positionLocal, positionViewDirection, uniform, vec3, vertexStage } from 'three/tsl';
import { DEVICE } from '../../../engine/device';
import { fbm } from '../../../engine/noise';
import { mulberry32 } from '../../../game/pool';
import { SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

/** Split off two faces of a rough stone. The same corner always gets the same displacement. */
function splinter(detail = 1): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, detail);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = 0.94 + 0.149 * Math.sin(31 * x + 23 * y + 15 * z) + 0.11 * Math.cos(37 * y - 9 * z);
    p.setXYZ(i, x * r, Math.min(y * r, 0.45 + 0.29 * x), Math.max(z * r, -0.5 + 0.24 * y));
  }
  geo.computeVertexNormals();
  return geo;
}

// As the street fractures, each slab sheds finer aggregate. Store an
// intercept, velocity and spin. The intercept is the instant a family
// crosses the rising pressure front, not the instant it leaves the ground.
function ejecta(fx: FxScope, parent: THREE.Group, mat: THREE.Material) {
  const rand = mulberry32(0xece432);
  const bipolar = () => rand() * 2 - 1;
  function seed(i: number) {
    const side = i & 1 ? 1 : -1;
    const near = i % 7 < 2;
    const z = near ? 0.21 + 0.64 * rand() : 0.11 - rand() * 2.08;
    const t = 0.31 + rand() * 2.61;
    // The expanding column catches the finer pieces first. Outer jets
    // are faster, and drift apart in depth on either side of the lens.
    const distance = 0.654 + 0.558 * rand();
    return {
      t, side, z,
      x: side * distance * (1 - 0.65 * z) - z * 0.15,
      y: 0.483 - z * 0.574 + 0.24 * bipolar(),
      dx: side * (0.18 + 0.28 * rand()), dy: 0.76 + 0.68 * rand(), dz: 0.37 * bipolar() + 0.122,
    };
  }
  function breakOff(p: ReturnType<typeof seed>, chip: boolean) {
    const spread = chip ? 1 - 0.33 * p.z : 0;
    const radius = (chip ? 0.0015 + rand() ** 3.4 * 0.009 : 0.011 + rand() ** 2.7 * 0.048) * (1 - p.z * 0.38);
    const velocity = p.dy + rand() * spread * 0.55;
    const y = p.y + bipolar() * 0.235 * spread;
    const t = p.t + spread * 0.278 * bipolar();
    return {
      t, y, side: p.side, dy: velocity, start: t - (1.85 + y) / velocity,
      x: p.x + 0.14 * spread * bipolar(), z: p.z + 0.21 * spread * bipolar(),
      dx: p.dx + spread * bipolar() * 0.25, dz: p.dz + spread * 0.14 * bipolar(),
      phase: rand() * 6.283, spin: bipolar() * (chip ? 11.4 : 5.37),
      axis: new THREE.Vector3(bipolar(), bipolar(), bipolar()).normalize(),
      size: new THREE.Vector3(radius, radius * (0.37 + rand() * 0.64), radius * (0.19 + 0.63 * rand())),
    };
  }
  const sources = Array.from({ length: DEVICE.handheld ? 84 : 117 }, (_, i) => seed(i));
  const slabs = sources.map(p => breakOff(p, false));
  const chips = Array.from({ length: DEVICE.handheld ? 741 : 2328 }, (_, i) =>
    breakOff(i % 3 ? sources[i % sources.length] : seed(i), true));
  const at = new THREE.Vector3(), q = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();

  function batch(geometry: THREE.BufferGeometry, parts: typeof slabs) {
    const mesh = fx.track(new THREE.InstancedMesh(geometry, mat, parts.length));
    // Keep indices fixed even on launch. Previous instance transforms
    // are used for both motion blur and temporal reconstruction.
    parts.sort((a, b) => a.start - b.start);
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    parent.add(mesh);
    return (time: number, thrust: number) => {
      mesh.visible = time >= 0;
      if (!mesh.visible) return;
      let i = 0;
      for (const p of parts) {
        if (time < p.start) break;
        const t = time - p.t;
        const drift = Math.max(0, t) ** 2 * 0.146 + thrust;
        const wind = 0.071 * Math.sin(t * 3.42 + p.phase);
        const x = p.x + p.dx * t + p.side * (drift * 0.66 + wind);
        const y = p.y + p.dy * t + drift + wind * 0.27;
        const z = p.z + p.dz * t + wind;
        at.set(x, y, z);
        q.setFromAxisAngle(p.axis, p.phase + p.spin * (t + 0.37 * drift));
        mesh.setMatrixAt(i++, matrix.compose(at, q, p.size));
      }
      mesh.count = i;
      mesh.instanceMatrix.needsUpdate = true;
    };
  }
  const stones = batch(splinter(3), slabs);
  const grit = batch(new THREE.OctahedronGeometry(1), chips);
  return (time: number) => {
    const thrust = Math.max(0, time - SHOT_TIME.PUSH + 0.56) ** 2 * 1.76;
    stones(time - SHOT_TIME.RELEASE, thrust);
    grit(time - SHOT_TIME.RELEASE, thrust);
  };
}

/** Two rising helices. Chips peel off the same stone at slightly different speeds.
 * The caller supplies the height of the street below the actor as the third parameter. */
export function createDebris(fx: FxScope, parent: THREE.Group): (time: number, push: number, gap: number) => void {
  const rand = mulberry32(0x31a70);
  const pieces = Array.from({ length: 40 * 5 }, (_, i) => {
    const family = Math.floor(i / 5), chip = i % 5;
    const near = family < 10;
    const radius = (chip ? 0.005 + rand() ** 2 * 0.019 : 0.024 + rand() ** 1.4 * 0.06) * (near ? 0.31 : 1);
    const wake = ((family * 23) % 40) / 40;
    return {
      side: family % 2 ? 1 : -1,
      near,
      phase: family * 2.4 - chip * 0.13 + (rand() - 0.5) * 0.35,
      orbit: 0.31 + rand() * 0.29,
      depth: -0.84 + Math.sin(family * 0.79) * 0.64,
      delay: wake ** 2 * (near ? 0.44 : 1.78) + chip * 0.029,
      speed: 1.32 + Math.sin(family * 3.87) * 0.41 + rand() * 0.35,
      drift: 2.66 + 0.57 * Math.cos(family) + rand() * 0.28,
      spin: (rand() - 0.5) * (chip ? 5 : 2.3),
      axis: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
      size: new THREE.Vector3(1, 0.52 + rand() * 0.58, 0.38 + rand() * 0.54).multiplyScalar(radius),
    };
  });

  // The sunset grazes the fractured faces, leaving the near sides in silhouette.
  const sun = uniform(0), light = uniform(0);
  const n = vertexStage(normalLocal.normalize());
  const solar = dot(n, vec3(0, 0.76, -1.78).sub(positionLocal).normalize()).max(0);
  const edge = dot(normalView, positionViewDirection).abs().oneMinus().max(0).pow(3.2);
  const uv = positionGeometry.xy.add(positionGeometry.z);
  const pits = fbm(uv.mul(11.62)).mul(0.417);
  const grain = fbm(uv.mul(3)).mul(0.83).add(0.713).add(pits);
  const fill = dot(n, vec3(-0.5, 0.79, 0.32)).max(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const mist = positionLocal.z.negate().mul(0.129).add(0.19).clamp(0.072, 0.43).mul(light);
  const scatter = vec3(0.421, 0.258, 0.122).mul(mist);
  mat.colorNode = vec3(0.015, 0.014, 0.019).add(vec3(0.045, 0.052, 0.079).mul(fill)).add(scatter.mul(0.328))
    .add(vec3(0.86, 0.452, 0.16).mul(solar).mul(edge.mul(2.1).add(0.336)).mul(sun)).mul(grain)
    .add(scatter.mul(0.67));

  const fly = ejecta(fx, parent, mat);
  const rocks = fx.track(new THREE.InstancedMesh(splinter(), mat, pieces.length));
  rocks.frustumCulled = false;
  rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  parent.add(rocks);
  const at = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const matrix = new THREE.Matrix4();
  const smooth = THREE.MathUtils.smoothstep;
  let groundedAt = NaN;

  const update = (time: number, push: number, floorDepth: number) => {
    const { RISE, PINCH, RELEASE, PUSH } = SHOT_TIME;
    light.value = smooth(time, RELEASE + 0.08, RELEASE + 1.5);
    sun.value = 0.61 + smooth(time, RISE - 0.4, RISE + 4.4) * 0.48 + push * 0.67;
    if (time <= RISE - 0.38 && groundedAt === floorDepth) return;
    groundedAt = time <= RISE - 0.38 ? floorDepth : NaN;
    const spread = smooth(time, RISE + 0.85, RISE + 4.47);
    const pulse = smooth(time, PINCH, RELEASE);
    for (let i = 0; i < pieces.length; i++) {
      const p = pieces[i]!;
      const age = Math.max(0, time - RISE + (p.near ? 0.38 : 0) - p.delay);
      const flight = age * (1 - Math.exp(-4 * age));
      const release = smooth(time, RELEASE + p.delay * 0.22, PUSH - 0.4) * (0.53 + 0.47 * push);
      const turn = flight * p.drift * (p.side > 0 ? 0.39 : 0.33) + 0.37 * Math.sin(flight * 1.4) + pulse * 1.3;
      const angle = p.phase + p.side * turn;
      const rise = smooth(age, 0, 4.7);
      // Hover in a bounded band, with different vertical and orbital periods.
      const height = 1.65 + 0.66 * Math.cos(p.phase * 0.79) + 0.31 * Math.sin(angle * 1.56 + flight * 0.63);
      const axis = 2.02 - 0.42 * rise + p.side * Math.sin(flight) * 0.08;
      let x = axis + p.orbit * Math.cos(angle);
      let y = height * rise;
      let z = p.depth + Math.sin(angle) * p.orbit * 1.54;
      if (p.near) {
        // The small aggregate at the boots rises ahead of the larger fragments.
        // Draw it clear of the legs while it is still below the knees.
        const toe = 0.228 + p.orbit * 0.35 + Math.cos(angle) * 0.11;
        const hover = (0.13 + p.speed * 0.057 + Math.sin(angle) * 0.074) * smooth(age, 0, 1.43);
        const depth = 0.043 + p.depth * 0.19 + Math.sin(angle) * 0.127;
        x = toe + (x - toe) * spread;
        y = hover + (y - hover) * spread;
        z = depth + (z - depth) * spread;
      }
      const kick = release * release * (1.92 + p.speed * 1.95);
      at.set(p.side * (x + kick), -floorDepth + p.size.y * 0.75 + y + kick * 0.38, z + kick * Math.sin(p.phase) * 0.41);
      q.setFromAxisAngle(p.axis, p.phase + p.spin * (flight * 0.57 + release * 1.35));
      rocks.setMatrixAt(i, matrix.compose(at, q, p.size));
    }
    fly(time);
    rocks.instanceMatrix.needsUpdate = true;
  };
  update(0, 0, 1.85);
  return update;
}
