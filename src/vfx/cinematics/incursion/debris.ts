import * as THREE from 'three/webgpu';
import { dot, normalLocal, normalView, positionGeometry, positionLocal, positionViewDirection, uniform, vec3, vertexStage } from 'three/tsl';
import { fbm } from '../../../engine/noise';
import { mulberry32 } from '../../../game/pool';
import { SHOT_TIME } from './blocking';
import type { FxScope } from '../../VFXManager';

/** Split off two faces of a rough stone. The same corner always gets the same displacement. */
function splinter(): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const p = geo.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = 0.94 + 0.22 * Math.sin(31 * x + 23 * y + 15 * z) + 0.12 * Math.cos(37 * y - 9 * z);
    p.setXYZ(i, x * r, Math.min(y * r, 0.45 + 0.29 * x), Math.max(z * r, -0.5 + 0.24 * y));
  }
  geo.computeVertexNormals();
  return geo;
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

  // A second population of small spalls comes off the pavement in the
  // pressure wave. Bring some of them close to the lens, outside the
  // sightline to the face. The distant mass has already left the frame.
  const spalls = Array.from({ length: 164 }, (_, i) => {
    const size = 0.0017 + rand() ** 3.26 * (i % 5 ? 0.0083 : 0.023);
    return {
      side: i & 1 ? 1 : -1,
      delay: rand() * 1.99, ratio: rand(), speed: 0.41 + rand() * 0.98, x: rand(),
      phase: rand() * 6.283, depth: -1.73 + rand() * 2.71, spin: (rand() - 0.5) * 11.6,
      axis: new THREE.Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
      size: new THREE.Vector3(size, size * (0.32 + rand() * 0.62), size * (0.11 + 0.71 * rand())),
    };
  });

  // The sunset grazes the fractured faces, leaving the near sides in silhouette.
  const sun = uniform(0);
  const n = vertexStage(normalLocal.normalize());
  const solar = dot(n, vec3(0, 0.76, -1.78).sub(positionLocal).normalize()).max(0);
  const edge = dot(normalView, positionViewDirection).abs().oneMinus().max(0).pow(3.2);
  const grain = fbm(positionGeometry.xy.add(positionGeometry.z).mul(3)).mul(0.64).add(0.9);
  const fill = dot(n, vec3(-0.5, 0.79, 0.32)).max(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  mat.colorNode = vec3(0.015, 0.014, 0.019).add(vec3(0.045, 0.052, 0.079).mul(fill))
    .add(vec3(1, 0.52, 0.17).mul(solar).mul(edge.mul(2.1).add(0.45)).mul(sun)).mul(grain);

  const rocks = fx.track(new THREE.InstancedMesh(splinter(), mat, pieces.length + spalls.length));
  rocks.frustumCulled = false;
  rocks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  parent.add(rocks);
  const at = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const scaleVector = new THREE.Vector3();
  const matrix = new THREE.Matrix4();
  const smooth = THREE.MathUtils.smoothstep;
  let groundedAt = NaN;

  const update = (time: number, push: number, floorDepth: number) => {
    const { RISE, PINCH, RELEASE, PUSH } = SHOT_TIME;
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
    const launch = time - RELEASE;
    rocks.count = pieces.length;
    if (launch > 0) {
      const wind = smooth(launch, 0.34, 1.68);
      for (const p of spalls) {
        const age = launch - p.delay;
        if (age <= 0) continue;
        const height = age * p.speed + 0.21 * age * age;
        const turn = age * p.speed * 1.26 + p.phase;
        const x = 0.66 + p.x * 0.82 - 0.21 * Math.sin(turn) + wind * 0.134 * Math.sin(2.61 * turn);
        const z = p.depth - 0.28 * Math.sin(turn + 0.6) + 0.4 * age * (p.ratio - 0.37);
        at.set(p.side * x * (1 - 0.25 * z), p.ratio * 0.784 - 0.78 + height, z);
        q.setFromAxisAngle(p.axis, turn + p.spin * age);
        const scale = smooth(age, 0, 0.227);
        matrix.compose(at, q, p.size);
        matrix.scale(scaleVector.setScalar(scale));
        rocks.setMatrixAt(rocks.count++, matrix);
      }
    }
    rocks.instanceMatrix.needsUpdate = true;
  };
  update(0, 0, 1.85);
  return update;
}
