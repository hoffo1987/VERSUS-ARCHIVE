import * as THREE from 'three/webgpu';

// Only numbers cross the worker boundary. No scene, material, texture or
// bone belongs to a hair template, so independent draws can share its data.
export interface FibreStrip {
  radius: number; row: number; steps: number; phase: number; k: number; free: boolean;
  offset: number; tint: number; halfWidth: number; stripWidth: number; length: number;
  azimuth: number; curl: number; spread: number; loosen: number; flow: number;
  roll: number; drag: number; tone: number; seed: number; groups: number;
  start: number; opaqueFrom: number; opaqueTo: number;
}

export interface HairPlan {
  paths: [number, number, number][][];
  strips: FibreStrip[];
  vertexCount: number;
  indexCount: number;
  solidCount: number;
  samplesPerPath: number;
}

export interface PackedHair {
  attrs: Record<string, { array: Float32Array; size: number }>;
  triangles: Uint32Array;
  solidCount: number;
  volumeCount: number;
}

const smooth = THREE.MathUtils.smoothstep;

// The depth-writing translucent layer must start inside a lock. A nearly
// invisible flyaway drawn first would otherwise cut away all the colours
// behind it. Order the rest segments in shallow shells once in the worker.
// A small forward bias also favours the three close views of the temples.
// Keep adjacent segments together for vertex cache locality.
function orderFibreShells(xyz: THREE.BufferAttribute, sources: Uint32Array, start: number, write: (index: number, first: number) => void) {
  const shells = 96;
  const counts = new Uint32Array(shells);
  const quads = sources.length;
  const bands = new Uint8Array(quads);
  for (let j = 0; j < quads; j++) {
    const i = sources[j];
    const x = xyz.getX(i), y = xyz.getY(i) - 0.012, z = xyz.getZ(i) + 0.089;
    const d = Math.sqrt(0.23 * x * x + 0.172 * y * y + z * z) + 0.13 * z;
    const shell = Math.min(shells - 1, Math.floor(d * 120));
    bands[j] = shell;
    counts[shell] += 6;
  }
  let offset = start;
  for (let i = 0; i < shells; i++) {
    const n = counts[i];
    counts[i] = offset;
    offset += n;
  }
  for (let i = 0; i < quads; i++) {
    const bucket = bands[i];
    write(counts[bucket], sources[i]);
    counts[bucket] += 6;
  }
}

export function weaveHair(plan: HairPlan): PackedHair {
  const { paths, strips, vertexCount, indexCount, solidCount, samplesPerPath } = plan;
  const curves = paths.map(path => {
    const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
    // The solver and the worker share the same arc-length samples.
    // Deflecting an unrelated rest curve creates kinks at tight turns.
    const count = samplesPerPath - 1;
    const points = curve.getSpacedPoints(count);
    return {
      points, length: curve.getLength(),
      pointAt(u: number, out: THREE.Vector3) {
        const a = u * count, j = Math.min(count - 1, Math.floor(a));
        return out.lerpVectors(points[j], points[j + 1], a - j);
      },
    };
  });
  const point = new THREE.Vector3(), axis = new THREE.Vector3(), binormal = new THREE.Vector3();
  const direction = new THREE.Vector3(), previous = new THREE.Vector3(), vertex = new THREE.Vector3();
  const samples = Array.from({ length: 1 + Math.max(...strips.map(strip => strip.steps)) }, () => new THREE.Vector3());
  // Give the larger waves a compressed, oval core under the loose
  // strands. Follow one member of the central bank so that the root,
  // curl and release of the lock share a single moving guide.
  const sides = (strip: FibreStrip) => strip.k === 0 && strip.offset > 0 && strip.offset < 2 / strip.groups
    && strip.radius > 4.1 && strip.groups > 1 && paths[strip.row][0][2] < 19
    && paths[strip.row].some(p => p[2] < -64) ? strip.groups === 2 ? 6 : 10 : 0;
  let volumeCount = 0, vertices = vertexCount;
  for (const strip of strips) {
    const n = sides(strip);
    if (!n) continue;
    const rings = Math.floor(strip.steps * 0.449);
    volumeCount += rings * n * 6;
    vertices += (rings + 1) * (n + 1);
  }
  let end = indexCount, interior = vertexCount;
  const attribute = (size: number) => new THREE.BufferAttribute(new Float32Array(vertices * size), size);
  const xyz = attribute(3), st = attribute(2), tangent = attribute(4);
  const offsets = attribute(3), locks = attribute(4), guideUV = attribute(2);
  const triangles = new Uint32Array(indexCount + volumeCount);
  const fringe = new Uint32Array((indexCount - solidCount) / 6);
  let nextSolid = 0, nextFringe = 0;
  function quad(k: number, a: number) {
    triangles[k] = a;
    triangles[k + 1] = a + 2;
    triangles[k + 2] = triangles[k + 3] = a + 1;
    triangles[k + 4] = a + 2;
    triangles[k + 5] = a + 3;
  }

  for (const strip of strips) {
    const { radius, row, steps, phase, k, free, offset, tint, halfWidth, stripWidth, length: reach, azimuth,
      curl, spread, loosen, flow, roll, drag, tone, seed, groups, start, opaqueFrom, opaqueTo } = strip;
    const curve = curves[row];
    const slices = sides(strip), endStep = Math.floor(steps * 0.449) * 2;
    // Leave the bottom third of each heavy lock cohesive. The outer
    // hairs still separate, but the darker body stays under the glints.
    const nape = smooth(-curve.points[0].z, 21, 86);
    // Moisture holds the hair in loose bundles before the fine tips
    // separate. Vary this with the bank, not independently per strand.
    const damp = 0.32 + 0.68 * (0.5 + 0.5 * Math.cos(phase * 2.13));
    // The ribbons stay together at the follicle. Let the individual
    // turns of the same wet lock run out at different lengths. Both the
    // rest curve and the motion map must use the same shortened arc.
    const length = groups > 1 ? reach * (1 - 0.102 * tint * (0.91 - 0.39 * damp)) : reach;
    const temple = smooth(Math.abs(curve.points[0].x), 22, 67);
    const loose = smooth(curve.length * reach, 172, 311) * (1 - smooth(curve.points[0].z, 47, 87));
    const drift = loose * (0.27 + temple * 0.841) * (1 - 0.36 * damp) * (1 - 0.31 * nape);
    const crosswind = drift * (free ? 0.71 : groups > 1 ? 0.31 : 0.43);
    const travel = (seed + offset * 0.413) * 5.17 + flow;
    const frequency = 6.43 + tint * 7.2;
    const fine = radius < 2;
    const layers = smooth(groups, 4, 9);
    const arc = curve.length * length;
    // Water draws the shorter forehead strands into a single visible
    // thread. Retain the fine tapered end as it curls back into the wave.
    const coil = fine ? smooth(curve.points[0].z, 74, 98) * (1 - smooth(curve.length, 99, 144)) : 0;
    const lift = smooth(curve.points[0].y, 32, 99) * (1 - smooth(curve.points[0].z, 74, 106));
    const slip = free ? (0.37 + 0.63 * seed) * (fine ? 6.79 : 5.6) * (0.21 + 0.79 * lift)
      * smooth(arc, 109, 260) : 0;
    const swell = (fine ? 0.293 : 0.563) * smooth(arc, 128, 284) * (1 - 0.67 * damp);
    const rhythm = arc * 0.079 * (0.53 + 0.68 * tint);
    const crest = fine ? smooth(curve.points[Math.floor(samplesPerPath * 0.444)].y, 91, 128) : 0;
    const feather = crest * Math.min(20.1, arc * 0.119) * (0.39 + 0.61 * seed);
    // Fine hairs can leave the shell of the clump, catch in a neighbouring
    // wave and rejoin it. Keep the low-frequency sweep on the same guide,
    // taper its radius near the ear, and give the ends a finer ripple.
    const sheltered = 1 - smooth(curve.points[0].z, 15, 82);
    const fluff = free && !fine ? smooth(seed, 0.173, 0.937) * sheltered * smooth(arc, 160, 317)
      * Math.min(18.9, radius * 2.31, arc * 0.033) * (1 - 0.317 * damp) : 0;
    const turn = 4.83 + 1.94 * tint;
    const driftPhase = azimuth + roll * 1.919;
    // The thin strands over the forehead part just after the roots,
    // where moisture no longer holds the hairs in a single bundle.
    const lightTip = smooth(curve.points[0].y, 17, 88);
    const residual = smooth(curve.points[0].x, -44, 27);
    const pinch = lightTip * (0.47 + 0.52 * residual);
    const fineLift = free && !fine ? pinch * smooth(arc, 109, 228) * Math.min(6.7, 1.48 * radius)
      * (0.447 + seed * 1.096) * (1 - 0.43 * damp) : 0;
    const brow = fine ? smooth(curve.points[0].z, 81, 105) * smooth(arc, 110, 179) : 0;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const p = curve.pointAt(u * length, samples[i]);
      const angle = azimuth + u * curl;
      const width = spread * (0.112 + (0.671 - 0.139 * nape - 0.268 * damp) * smooth(u, 0, 0.39));
      const stray = 0.454 * loosen * (1 - 0.44 * nape) * (1 - damp * (free ? 0.36 : 0.63)) * smooth(u, 0.34, 1);
      p.x += width * Math.cos(angle) + stray * Math.sin(11 * u + flow);
      p.y += width * Math.sin(angle) + stray * Math.cos(9 * u + roll);
      p.z += width * Math.sin(angle * 1.7) + stray * Math.sin(11 * u);
      // Separate a few fine hairs from the bundle at its inflections.
      // Ramp this in beyond the roots to preserve the planted hairline.
      const distance = crosswind * smooth(u, 0.236, 0.954) * (3.17 + 3.71 * seed);
      const wing = u * frequency + travel;
      p.x += distance * Math.sin(wing);
      p.y += distance * Math.cos(wing * 0.963 + roll);
      p.z += distance * Math.sin(wing * 1.17 + tint);
      // Separate neighbouring flyaways above the wave. Wet roots move
      // together, then individual hairs slip sideways in the breeze.
      const rise = slip * smooth(u, 0.104, 0.814);
      const ripple = swell * smooth(u, 0.064, 0.423);
      const cycle = rhythm * u + travel;
      p.x += rise * Math.sin(wing * 0.34) + ripple * Math.sin(cycle);
      p.y += rise * Math.cos(wing * 0.358 + roll) + ripple * Math.cos(cycle + roll);
      p.z += rise * Math.sin(wing * 0.400 + seed) + ripple * Math.cos(cycle * 0.913);
      if (fineLift) {
        const part = fineLift * smooth(u, 0.069, 0.331) * (1 - 0.49 * smooth(u, 0.371, 0.781));
        const split = (0.027 + 0.016 * tint) * arc * u + flow * 2.691;
        const carry = part * (0.683 + Math.sin(split) * 0.419);
        p.x += carry * Math.cos(0.467 * split + roll);
        p.y += part * (0.36 + 0.63 * Math.sin(0.53 * split + tint));
        p.z += carry * Math.cos(0.678 * split + seed * 5.471);
      }
      if (fluff) {
        const part = fluff * smooth(u, 0.087, 0.689);
        const swing = driftPhase + turn * u;
        const ripple = swing * 2.14 + curl;
        const surge = 0.728 + 0.272 * Math.cos(swing * 0.641);
        p.x += part * (Math.cos(swing) * surge + 0.092 * Math.cos(ripple));
        p.y += part * (Math.sin(swing * 0.817 + flow) * 0.716 + 0.086 * Math.sin(ripple * 0.816));
        p.z += part * (Math.sin(swing * 0.946) * surge + 0.103 * Math.cos(ripple * 1.113));
      }
      if (brow) {
        const part = brow * smooth(u, 0.131, 0.797);
        p.x += part * Math.cos(driftPhase + 5.73 * u) * 2.26;
        p.y += part * Math.sin(driftPhase + 7.79 * u) * 5.86;
        p.z += part * Math.sin(driftPhase + 4.34 * u) * 2.09;
      }
      if (feather) {
        const part = feather * smooth(u, 0.081, 0.873);
        const angle = driftPhase + (1.3 + curl * 0.68) * u;
        p.x += part * Math.cos(angle);
        p.y += part * Math.sin(angle * 0.72 + tint);
        p.z += part * Math.sin(angle * 0.83 + roll);
      }
      if (groups > 1) {
        const open = smooth(u, 0.041, 0.278) * halfWidth;
        const wave = u * (10.4 + 8.7 * tint) + phase;
        const part = angle + roll + layers * (0.32 * offset + 0.36 * tint) + 0.29 * Math.sin(wave);
        const scatter = offset * (1.11 + 0.417 * Math.cos(wave * 0.73) + drift * smooth(u, 0.28, 0.79) * 0.583) + 0.14 * Math.sin(wave * 1.37);
        p.x += layers * open * 0.607 * Math.cos(wave * 0.88 + 3.14 * tint);
        p.y += layers * open * 0.63 * Math.sin(wave * 1.07 + 8.29 * tint);
        p.z += layers * open * 0.791 * Math.cos(wave * 0.974 + 7.3 * tint);
        p.x += open * (scatter * Math.cos(part) + 0.219 * Math.sin(1.71 * wave));
        p.y += open * (scatter * Math.sin(part) + 0.246 * Math.cos(wave + roll));
        p.z += open * (offset * Math.sin(part + wave * 0.63) + 0.28 * Math.sin(wave + tint * 4.93));
      }
    }
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      point.copy(samples[i]);
      direction.subVectors(samples[Math.min(i + 1, steps)], samples[Math.max(i - 1, 0)]).normalize();
      // Keep the frame continuous even when a curl turns towards the lens.
      // Parallel transport along each curve. Rebuilding the normal
      // from the view axis at every sample makes a Z-facing lock flip.
      if (i) axis.copy(previous).addScaledVector(direction, -previous.dot(direction));
      if (!i || axis.lengthSq() < 0.0001) {
        axis.set(-direction.y, direction.x, 0);
        if (axis.lengthSq() < 0.006) axis.set(1, 0, 0).addScaledVector(direction, -direction.x);
        if (i && previous.dot(axis) < 0) axis.negate();
      }
      axis.normalize();
      previous.copy(axis);
      binormal.crossVectors(direction, axis).normalize();
      const invStep = Math.min(345, 2000 * (samplesPerPath - 1) * length / steps
        / Math.max(0.1, samples[Math.min(i + 1, steps)].distanceTo(samples[Math.max(i - 1, 0)])));
      const angle = roll + offset * 0.467 + (free ? 0.24 : 0.446) * Math.sin(9 * u + azimuth);
      const taper = (0.274 + 0.726 * smooth(u, 0, 0.215)) * (1 - smooth(u, free ? 0.79 : 0.49 + 0.124 * nape, 1));
      const narrow = k < 2 && !free ? 1 - (0.69 - 0.437 * nape) * smooth(u, 0.208, 0.63) : 1;
      const size = stripWidth * (1 + coil * (k ? 0.538 : 2.103)) * (0.02 + taper) * narrow * (free ? 1 : 1 - 0.213 * pinch) * (1 + 0.14 * Math.sin(14 * u + phase));
      for (let sign = -1; sign <= 1; sign += 2) {
        vertex.copy(point).addScaledVector(axis, sign * size * Math.cos(angle))
          .addScaledVector(binormal, sign * size * Math.sin(angle));
        const id = start + i * 2 + (sign > 0 ? 1 : 0);
        xyz.setXYZ(id, vertex.x * 0.001, vertex.y * 0.001, vertex.z * 0.001);
        tangent.setXYZW(id, direction.x, direction.y, direction.z, invStep);
        offsets.setXYZ(id, (vertex.x - point.x) * 0.001, (vertex.y - point.y) * 0.001, (vertex.z - point.z) * 0.001);
        st.setXY(id, u, sign);
        guideUV.setXY(id, (0.5 + (samplesPerPath - 1) * u * length) / samplesPerPath, (row + 0.5) / paths.length);
        locks.setXYZW(id, flow + offset * 0.44, drag, tone * (1 + offset * 0.137), free ? seed + 2 : k < 2 ? tint : seed + 1);
      }
      // The dense centre tapers before the last transparent fibres.
      if (slices && i <= endStep && !(i & 1)) {
        const rise = smooth(u, 0, 0.205);
        const fall = 1 - smooth(i / endStep, 0.49, 1);
        const back = smooth(-point.z, 7, 94);
        const braid = 0.823 + 0.17 * Math.cos(roll + u * (12.7 + seed * 11.08));
        const width = radius * 0.396 * (0.002 + 0.815 * rise * fall * back * braid);
        const inset = Math.min(3.21, 0.293 * radius) * rise * back;
        const twist = roll + 0.47 * Math.sin(azimuth + 9 * u) + u * curl * 0.395;
        const a = Math.cos(twist), b = Math.sin(twist);
        for (let j = 0; j <= slices; j++) {
          const arc = 2 * Math.PI * j / slices;
          const ridge = 1 + 0.106 * Math.sin(arc * 3 + u * 10 + phase) + 0.081 * Math.sin(arc * 5 - 8 * u + roll);
          const x = width * ridge * Math.cos(arc);
          const y = width * ridge * Math.sin(arc) * (0.571 + 0.097 * Math.cos(phase - 12 * u));
          vertex.copy(point);
          vertex.z += inset;
          vertex.addScaledVector(axis, a * x - b * y).addScaledVector(binormal, b * x + a * y);
          const id = interior++;
          xyz.setXYZ(id, vertex.x * 0.001, vertex.y * 0.001, vertex.z * 0.001);
          tangent.setXYZW(id, direction.x, direction.y, direction.z, invStep);
          offsets.setXYZ(id, (vertex.x - point.x) * 0.001, (vertex.y - point.y) * 0.001, (vertex.z - point.z - inset) * 0.001);
          st.setXY(id, u, j / slices);
          guideUV.setXY(id, (0.5 + (samplesPerPath - 1) * u * length) / samplesPerPath, (row + 0.5) / paths.length);
          locks.setXYZW(id, flow + offset * 0.44, drag, tone, tint);
          if (!i || !j) continue;
          const lower = id - slices - 1;
          triangles[end++] = lower - 1;
          triangles[end++] = lower;
          triangles[end++] = id;
          triangles[end++] = lower - 1;
          triangles[end++] = id;
          triangles[end++] = id - 1;
        }
      }
      if (!i) continue;
      const a = start + (i - 1) * 2;
      if (i > opaqueFrom && i <= opaqueTo) {
        quad(nextSolid, a);
        nextSolid += 6;
      } else {
        fringe[nextFringe++] = a;
      }
    }
  }
  orderFibreShells(xyz, fringe, solidCount, quad);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', xyz);
  geo.setIndex(new THREE.BufferAttribute(triangles, 1));
  geo.computeVertexNormals();
  const pack = (a: THREE.BufferAttribute) => ({ array: a.array as Float32Array, size: a.itemSize });
  const attrs = {
    lattice: pack(guideUV), position: pack(xyz), uv: pack(st), offset: pack(offsets),
    hairTangent: pack(tangent), lock: pack(locks), normal: pack(geo.getAttribute('normal') as THREE.BufferAttribute),
  };
  return { attrs, triangles, solidCount, volumeCount };
}
