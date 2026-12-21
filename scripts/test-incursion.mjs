#!/usr/bin/env node
/** Geometric and timing checks for Golden Void. No display or GPU required. */
import assert from 'node:assert/strict';
import * as THREE from 'three/webgpu';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
});
const load = name => server.ssrLoadModule('/src/vfx/cinematics/incursion/' + name + '.ts');

try {
  // Passing --full plays every fixed step through the last lift.
  const { hairGeometry } = await load('haircut');
  const { neutralSkull } = await load('cranium');
  const { guides, geometry } = hairGeometry();
  const face = new THREE.Mesh(neutralSkull, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const probe = new THREE.Raycaster();
  let shallowest = Infinity;
  for (const [i, guide] of guides.entries()) {
    const root = guide.path.getPointAt(0).multiplyScalar(0.001);
    probe.ray.direction.copy(root).normalize();
    const [hit] = probe.intersectObject(face, false);
    assert.ok(hit, 'No scalp at root ' + i);
    const depth = hit.distance - root.length();
    assert.ok(depth > 0, 'Unseated hair guide ' + i);
    shallowest = Math.min(shallowest, depth);
  }
  console.log(guides.length, 'roots inside the scalp, shallowest depth', (shallowest * 1000).toFixed(3), 'mm');
  // The dense cores sit inside the blended shells. The compressed
  // cross-sections use their own triangles and must never be blended twice.
  const [core, fringe, body] = geometry.groups;
  assert.ok(core.start === fringe.start && core.count > 0 && core.count < fringe.count);
  assert.ok(body.count > 0 && fringe.start + fringe.count === body.start);
  assert.equal(body.start + body.count, geometry.index.count);
  assert.deepEqual(geometry.groups.map(group => group.materialIndex), [0, 1, 2]);
  if (process.argv.includes('--full')) {
    const count = geometry.attributes.position.count;
    for (const [name, attr] of Object.entries(geometry.attributes)) {
      assert.equal(attr.count, count, name);
      assert.ok(attr.array.every(Number.isFinite), name + ' contains a nonfinite value');
    }
    assert.ok(geometry.index.array.every(i => i < count), 'Out-of-range hair index');
  }
  geometry.dispose();
  async function checkJaw() {
    // Check the throat shadow against the underside of the actual deformed
    // skull. Sample texel centres in the same 24 cm head-space window as the
    // shader. Rays are independent of the atlas rasterizer and interpolation.
    const { chinGap } = await load('neck');
    const { vec3 } = await import('three/tsl');
    let jaw;
    chinGap({ track(t) { jaw = t; return t; } }, vec3(0), vec3(0));
    const { data: depth, width: size, height } = jaw.image;
    assert.equal(size, height);
    assert.equal(jaw.minFilter, THREE.LinearFilter);
    assert.equal(jaw.magFilter, THREE.LinearFilter);
    const deviations = [];
    probe.ray.direction.set(0, 1, 0);
    for (const [open, clench, cry] of [[0, 0, 0], [0.52, 0, 0], [0.16, 0.41, 0], [0, 0.87, 0], [0, 0.68, 0.58]]) {
      const weights = face.morphTargetInfluences;
      weights[0] = open;
      weights[3] = clench;
      weights[5] = cry;
      for (let j = -18; j <= 44; j += 6) for (let i = -36; i <= 36; i += 9) {
        const col = i + size / 2, row = j + size / 2;
        const x = (i + 0.5) * 0.24 / size, z = (j + 0.5) * 0.24 / size + 0.018;
        if (Math.abs(x) > 0.079 - 0.33 * z) continue;
        probe.ray.origin.set(x, -0.22, z);
        const [hit] = probe.intersectObject(face, false);
        assert.ok(hit, 'Missing jaw above throat');
        const k = 4 * (row * size + col), base = depth[k];
        const estimate = base + (depth[k + 1] - base) * open
          + (depth[k + 2] - base) * clench + (depth[k + 3] - base) * cry;
        deviations.push(Math.abs(estimate * 174 / 255 + hit.point.y * 1000));
      }
    }
    deviations.sort((a, b) => a - b);
    const p95 = deviations[Math.floor(0.95 * deviations.length)];
    console.log(deviations.length, 'jaw samples, 95th percentile error', p95.toFixed(3), 'mm');
    assert.ok(p95 < 1, 'Shadow detached from jaw');
    jaw.dispose();
  }
  await checkJaw();
  face.material.dispose();
  // Capture exactly the seed sent by the live groom to the motion worker.
  const { makeGroomSolver, createForeheadLight } = await load('groom');
  const { createMotion } = await load('motion');
  const { SETTLE } = await load('kinematics');
  const { archHeight, counterKey, counterSun, SHOT_TIME } = await load('blocking');
  const { cadence } = await load('dynamics');
  const cleanups = [];
  const scope = {
    track(value) { cleanups.push(() => value.dispose()); return value; },
    onDispose(fn) { cleanups.push(fn); },
  };
  let hair, steps = 0;
  const skin = createForeheadLight(scope);
  const groom = makeGroomSolver(scope, guides, skin, (rig, display) => {
    hair = rig;
    return () => {
      steps++;
      display.set(rig.rest);
      return true;
    };
  });
  const head = new THREE.Object3D();
  // Packing the neutral pose must not consume an animation step. Both
  // velocity inputs and the depth map should match the first live upload.
  groom.prepare(head);
  assert.equal(steps, 0);
  assert.deepEqual(groom.map.image.data, groom.previous.image.data);
  const staged = groom.volume.image.data.slice();
  groom.update(SHOT_TIME.STREET, head, 0, 0, true);
  assert.equal(steps, 1);
  assert.deepEqual(groom.volume.image.data, staged);
  assert.ok(skin.map.image.data.some(x => x > 0), 'No shadow from the temples');
  assert.ok(skin.veil.image.data.some(x => x > 0), 'No shadow from the loose hair');
  const { data, width, height, depth } = groom.volume.image;
  const slice = width * height;
  const first = data.slice();
  assert.ok(first.some(x => x > 0 && x < 255), 'No partial transmission');
  assert.equal(data.length, slice * depth);
  // A beam entering the hair cannot gain light as it travels through it.
  for (let i = slice; i < data.length; i++) assert.ok(data[i] >= data[i - slice]);
  head.rotation.y = 0.63;
  groom.update(SHOT_TIME.STREET + 0.41, head, 0, 0, true);
  assert.ok(groom.project.elements.every(Number.isFinite));
  assert.ok(data.some((x, i) => x !== first[i]), 'Frozen optical depth');
  assert.deepEqual(groom.map.image.data, groom.previous.image.data);
  // The key moves with the visible sun in the reverse shot. Recover its
  // world direction from the depth row, including a change in head pose.
  const source = new THREE.Vector3(), key = new THREE.Vector3(), beam = new THREE.Vector3();
  let lastSun = Infinity;
  for (const phase of [0, 0.21, 0.5, 0.74, 0.99]) {
    const time = THREE.MathUtils.lerp(SHOT_TIME.REVERSE, SHOT_TIME.IRIS, phase);
    counterSun(time, source);
    assert.ok(source.y < lastSun, 'Sun is rising away from the approaching horizon');
    lastSun = source.y;
    source.y -= 0.2;
    counterKey(time, key);
    assert.ok(Math.abs(key.lengthSq() - 1) < 1e-8);
    assert.ok(key.distanceTo(source.normalize()) < 1e-8, 'Key has drifted off the sun');
    head.rotation.set(phase * 0.36 - 0.17, phase * 1.13 - 0.58, phase * 0.14);
    groom.update(time, head, 1, 0.018, true);
    const e = groom.project.elements;
    beam.set(-e[2], -e[6], -e[10]).transformDirection(head.matrixWorld);
    assert.ok(key.distanceTo(beam) < 1e-8, 'Reverse shot hair shadow points away from the star');
    assert.ok(data.some(x => x > 0 && x < 255), 'No transmission in reverse shot');
  }
  console.log(geometry.attributes.position.count, 'hair vertices, projected shadows, optical depth and sun alignment OK');

  // Height is relative to the real wrists, shared by the branches and
  // the light. Check both the momentary dip and the final recovery.
  const { RELEASE, PUSH } = SHOT_TIME;
  const peak = archHeight(RELEASE + 1.15), trough = archHeight(PUSH - 0.55);
  assert.equal(archHeight(RELEASE), 0);
  assert.ok(peak > trough && trough > 0 && archHeight(PUSH) > peak);
  for (let t = RELEASE; t < PUSH; t += 1 / 120) {
    assert.ok(Math.abs(archHeight(t + 1 / 120) - archHeight(t)) < 0.021, 'Discontinuous arc height');
  }

  // Exercise the real transport and the real fallback on either side of
  // a forced interruption. structuredClone also checks buffer ownership.
  const native = globalThis.Worker;
  const host = globalThis.self;
  let worker, blocked = false, transfers = 0;
  try {
    globalThis.self = {
      postMessage(batch, options) {
        const data = structuredClone(batch, options);
        assert.equal(batch.data.byteLength, 0);
        worker.onmessage({ data });
        transfers++;
      },
    };
    await load('motion.worker');
    const remote = class {
      constructor() { worker = this; }
      postMessage(payload, transfer = []) {
        assert.ok(!this.closed);
        const data = structuredClone(payload, { transfer });
        if (!blocked) self.onmessage({ data });
      }
      terminate() { this.closed = true; }
    };
    globalThis.Worker = undefined;
    const direct = createMotion(scope);
    globalThis.Worker = remote;
    const buffered = createMotion(scope);
    const cloth = { kind: 'cloth', width: 32, height: 26 };
    const tracks = [hair, cloth].map(rig => {
      const size = rig.rest?.length ?? 3 * (rig.width + 1) * (rig.height + 1);
      const a = new Float32Array(size), b = new Float32Array(size);
      return { rig, a, b, local: direct(rig, a), streamed: buffered(rig, b) };
    });
    const primed = transfers;
    assert.ok(primed > 0);
    const full = process.argv.includes('--full');
    const duration = full ? SHOT_TIME.PUSH - SETTLE : 1.77;
    const fps = 144;
    let frames = 0, hidden = 0;
    for (let i = 0; i < duration * fps; i++) {
      const t = SETTLE + i / fps;
      blocked = t >= (full ? SHOT_TIME.WEIGHT : SETTLE + 0.63);
      const visible = t >= SHOT_TIME.STREET
        && (t < SHOT_TIME.IRIS || t >= SHOT_TIME.EYES)
        && (t < SHOT_TIME.PINCH || t >= SHOT_TIME.WEIGHT);
      for (const { rig, a, b, local, streamed } of tracks) {
        // A hidden track integrates without publishing a pose. Its last
        // displayed sample legitimately differs between refresh rates.
        const last = b[0];
        streamed(t, visible);
        if (!visible) assert.equal(b[0], last);
        if (i % 6) continue;
        const previous = a[0];
        local(t, visible);
        if (!visible) {
          assert.equal(a[0], previous);
          hidden++;
          continue;
        }
        // Compare positions at matching times between 24 Hz and 144 Hz.
        let worst = 0;
        for (let k = 0; k < a.length; k++) worst = Math.max(worst, Math.abs(a[k] - b[k]));
        assert.ok(worst < (rig === hair ? 0.0001 : 0.000001), rig.kind + ' diverged at ' + t);
        frames++;
      }
    }
    assert.ok(transfers > primed);
    assert.ok(worker.closed);
    for (const { local, streamed, a, b, rig } of tracks) {
      const { dt } = cadence(rig.kind);
      assert.ok(streamed(SETTLE + dt, true));
      assert.ok(local(SETTLE + dt, true));
      assert.deepEqual(a, b);
    }
    console.log(frames, 'matching poses,', hidden, 'hidden poses, worker interruption and rewind OK');
  } finally {
    if (native === undefined) delete globalThis.Worker;
    else globalThis.Worker = native;
    if (host === undefined) delete globalThis.self;
    else globalThis.self = host;
    for (const release of cleanups) release();
  }
} finally {
  await server.close();
}
