import * as THREE from 'three/webgpu';
import {
  attribute, cameraPosition, dot, exp, mix, modelWorldMatrix, normalWorld, positionLocal, positionPrevious, positionWorld, uniform, uv, vec3, vec4,
} from 'three/tsl';
import { renews } from '../../../engine/Temporal';
import type { FxScope } from '../../VFXManager';
import { SHOT_TIME } from './blocking';
import { skinPoint } from './cranium';

const { smoothstep: smooth } = THREE.MathUtils;
type F = THREE.Node<'float'>;

// A narrow meniscus leaves the lower lid. Follow the moving triangles of
// the cheek, keeping the trail attached as the brighter bead runs ahead.
export function addTear(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>, light: F) {
  const beads = runoff(fx, head);
  const N = 145, width = 13;
  const centres = Array.from({ length: N }, () => new THREE.Vector3());
  const normals = centres.map(() => new THREE.Vector3());
  const coords: number[] = [], index: number[] = [];
  const anchors = centres.map((_, i) => {
    const t = i / (N - 1);
    const x = 826 + 53 * smooth(t, 0.027, 0.813) + 2.71 * Math.sin(t * 15.7) - 0.81 * Math.sin(t * 43);
    for (let j = 0; j < width; j++) {
      const k = i * width + j;
      coords.push(j / (width - 1), t);
      if (i && j) index.push(k - width - 1, k - 1, k, k - width - 1, k, k - width);
    }
    return skinPoint(head.geometry, x, 493.4 + t * 246);
  });
  // A second trail on the sunward cheek. Both cuts use the same
  // geometry, but each point is seated on its own triangle.
  const rain = centres.map((_, i) => {
    const t = i / (N - 1);
    const x = 418 - 48 * smooth(t, 0.081, 0.717) - t * 9 + Math.sin(t * 19.16) * 2.71 + Math.sin(t * 63);
    return skinPoint(head.geometry, x, 494 + t * 311);
  });
  const vectors = () => new THREE.BufferAttribute(new Float32Array(N * width * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const position = vectors(), previous = vectors();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', position);
  geo.setAttribute('lastFilm', previous);
  geo.setAttribute('normal', vectors());
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(coords, 2));
  geo.setIndex(index);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const setup = mat.setupPosition.bind(mat);
  mat.setupPosition = (builder) => {
    if ((builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) {
      positionPrevious.assign(attribute('lastFilm', 'vec3'));
    }
    return setup(builder);
  };
  const strength = uniform(0);
  const view = cameraPosition.sub(positionWorld).normalize();
  const edge = dot(view, normalWorld).abs().oneMinus().clamp(0, 1);
  const sun = dot(normalWorld, view.add(vec3(0.69, 0.38, 0.42)).normalize()).max(0);
  const dome = dot(normalWorld, view.add(vec3(-0.88, 0.427, 0.51)).normalize()).max(0);
  const flash = sun.pow(82).mul(2.13).add(dome.pow(36).mul(0.823));
  const near = positionLocal.y.abs().mul(-34).exp();
  const caustic = light.mul(near).mul(sun.pow(31).mul(1.96).add(dome.pow(8).mul(0.74)));
  // A second reflection of the near cornea reaches the drop along
  // the wet channel at grazing incidence as the cheek rolls away.
  const eye = vec3(0.0396, -0.0007, 0.111).sub(positionLocal);
  const towardEye = modelWorldMatrix.mul(vec4(eye, 0)).xyz.normalize();
  const reflected = dot(normalWorld, towardEye.add(view).normalize()).abs().min(1);
  const trace = exp(uv().y.mul(-1.83)).mul(reflected.pow(11).mul(4.28).add(edge.pow(2.5).mul(1.96)));
  const spec = flash.add(caustic).add(trace.mul(light));
  const sky = mix(vec3(0.109, 0.056, 0.04), vec3(0.537, 0.372, 0.27), sun.pow(13));
  const refract = mix(sky, vec3(0.035, 0.017, 0.01), edge.mul(0.78));
  mat.colorNode = refract.add(vec3(1.62, 1.18, 0.734).mul(spec));
  mat.opacityNode = edge.mul(0.258).add(spec.mul(0.618)).add(0.21).min(1)
    .mul(uv().x.mul(uv().x.oneMinus()).mul(21).min(1)).mul(strength);
  renews(mat, light.mul(0.27).add(0.52));
  const film = new THREE.Mesh(geo, mat);
  film.visible = false;
  film.frustumCulled = false;
  head.add(film);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const cross = new THREE.Vector3(), normal = new THREE.Vector3(), p = new THREE.Vector3();

  let drawn = 0;
  return (time: number) => {
    beads(time);
    const { EYES, OPEN, IGNITION, FAIL, RELEASE } = SHOT_TIME;
    const storm = time > FAIL - 0.04 && time < RELEASE;
    const init = !film.visible;
    film.visible = storm || (time >= EYES && time < OPEN);
    if (!film.visible) return;
    if (!init) previous.array.set(position.array);
    strength.value = storm ? smooth(time, FAIL, FAIL + 0.61) * 0.877
      : 0.49 + 0.485 * smooth(time, EYES, IGNITION + 0.23);
    // Gather on the lip of the lid, stall at the first crease, then
    // accelerate down the steeper face of the zygomatic arch.
    const tip = storm
      ? 0.066 + 0.245 * smooth(time, FAIL - 0.03, FAIL + 0.674) + 0.662 * smooth(time, FAIL + 0.54, RELEASE + 0.179)
      : 0.028 + 0.121 * smooth(time, EYES - 0.284, EYES + 0.657)
        + 0.234 * smooth(time, EYES + 0.612, IGNITION + 0.345)
        + 0.578 * smooth(time, IGNITION + 0.13, OPEN + 0.084);
    const end = Math.min(N, 3 + Math.ceil((tip + 0.034) * (N - 1)));
    for (let i = 0; i < end; i++) {
      const { i0, i1, i2, w0, w1, w2 } = storm ? rain[i] : anchors[i];
      head.getVertexPosition(i0, a);
      head.getVertexPosition(i1, b);
      head.getVertexPosition(i2, c);
      centres[i].copy(a).multiplyScalar(w0).addScaledVector(b, w1).addScaledVector(c, w2);
      normals[i].crossVectors(b.sub(a), c.sub(a)).normalize();
      if (normals[i].z < 0) normals[i].negate();
    }
    for (let i = 0; i < end; i++) {
      const t = i / (N - 1);
      const above = Math.max(0, i - 1), below = Math.min(end - 1, i + 1);
      normal.copy(normals[i]).multiplyScalar(2).add(normals[above]).add(normals[below]).normalize();
      cross.crossVectors(normal, a.subVectors(centres[below], centres[above])).normalize();
      const d = (t - tip) / 0.031;
      const lump = Math.sqrt(Math.max(0, 1 - d * d));
      const stream = (0.563 + 0.144 * Math.sin(t * 46) + 0.081 * Math.cos(t * 97)) * (1 - smooth(d, -0.8, 0.24));
      const half = 0.001 * (stream + (storm ? 1.287 : 0.981) * lump);
      const rise = 0.001 * (0.62 * stream + (storm ? 1.18 : 0.838) * lump);
      for (let j = 0; j < width; j++) {
        const angle = Math.PI * (j / (width - 1) - 0.5);
        p.copy(centres[i]).addScaledVector(cross, half * Math.sin(angle))
          .addScaledVector(normal, rise * Math.cos(angle) - 0.000022);
        position.setXYZ(i * width + j, p.x, p.y, p.z);
      }
    }
    // New rows did not exist in the last frame. Do not send motion
    // vectors back to the head joint from which they were allocated.
    const first = init ? 0 : drawn * width * 3;
    if (first < end * width * 3) previous.array.set(position.array.subarray(first, end * width * 3), first);
    drawn = end;
    position.needsUpdate = previous.needsUpdate = true;
    geo.setDrawRange(0, (end - 1) * (width - 1) * 6);
    geo.computeVertexNormals();
  };
}

/** A hanging film necks down over the jaw, then breaks off. Capture the
 * last point of contact in world space so the drop stops following the
 * face once it is airborne. The scale of the miniature stage and the
 * time stretch of this cut are both included in the free fall. */
function runoff(fx: FxScope, head: THREE.Mesh<THREE.SphereGeometry>) {
  const shape = new THREE.SphereGeometry(1, 24, 21);
  const p = shape.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const neck = smooth(y, 0.17, 0.943);
    const width = 1 - 0.66 * neck;
    p.setXYZ(i, p.getX(i) * width, y + 1.36 * neck, p.getZ(i) * width);
  }
  shape.computeVertexNormals();
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const view = cameraPosition.sub(positionWorld).normalize();
  const facing = dot(view, normalWorld).clamp(0, 1);
  const fresnel = facing.oneMinus().pow(3.19);
  const sky = dot(normalWorld, view.add(vec3(0.52, 0.18, 0.74)).normalize()).max(0);
  const sun = dot(normalWorld, view.add(vec3(-0.74, 0.42, -0.57)).normalize()).max(0);
  const lens = dot(normalWorld, view.add(vec3(0.52, -0.78, -0.261)).normalize()).max(0);
  const caustic = sky.pow(42).mul(1.16).add(lens.pow(18).mul(1.68));
  const spec = vec3(1.173, 0.752, 0.384).mul(sun.pow(23).mul(4.66));
  const tint = mix(vec3(0.007, 0.009, 0.016), vec3(0.164, 0.143, 0.135), fresnel);
  const amber = vec3(0.246, 0.13, 0.065).mul(fresnel.mul(-0.719).add(0.843));
  const film = mix(tint, amber, 0.793);
  mat.colorNode = film.add(spec.mul(fresnel.mul(0.29).add(0.746)))
    .add(vec3(0.577, 0.616, 0.628).mul(caustic));
  mat.opacityNode = fresnel.mul(0.467).add(caustic.mul(0.906)).add(spec.r).add(0.537).min(1);
  renews(mat, fresnel.mul(0.25).add(0.75));
  const droplets = [
    [347, 919, 0.00192, 1.219, 0.131],
    [964, 782, 0.00142, 1.054, -0.093],
    [379, 965, 0.00094, 1.411, -0.081],
  ].map(([x, y, radius, release, drift]) => {
    const bead = new THREE.Mesh(shape, mat);
    bead.visible = false;
    bead.frustumCulled = false;
    head.add(bead);
    return { bead, anchor: skinPoint(head.geometry, x, y), radius, release, drift, airborne: false,
      origin: new THREE.Vector3() };
  });
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const normal = new THREE.Vector3(), down = new THREE.Vector3(), turn = new THREE.Quaternion();
  const size = new THREE.Vector3(), gravity = new THREE.Vector3(0, -1, 0);
  const inverse = new THREE.Matrix4();
  return (time: number) => {
    const t = time - SHOT_TIME.FAIL;
    if (t <= 0.419 || time >= SHOT_TIME.RELEASE) {
      for (const drop of droplets) drop.bead.visible = drop.airborne = false;
      return;
    }
    head.updateWorldMatrix(true, false);
    head.matrixWorld.decompose(a, turn, size);
    inverse.copy(head.matrixWorld).invert();
    turn.invert();
    down.copy(gravity).applyQuaternion(turn);
    for (const drop of droplets) {
      const { bead, anchor, origin, release, drift, radius } = drop;
      const dt = t - release;
      const grow = smooth(dt, -0.618, -0.092);
      bead.visible = grow > 0;
      if (!bead.visible) continue;
      const neck = 0.431 + 0.564 * smooth(dt, -0.383, 0) - 0.493 * smooth(dt, 0, 0.097);
      bead.quaternion.copy(turn);
      bead.scale.setScalar(radius * grow);
      bead.scale.y *= neck;
      if (!drop.airborne || dt < 0) {
        const { i0, i1, i2, w0, w1, w2 } = anchor;
        head.getVertexPosition(i0, a);
        head.getVertexPosition(i1, b);
        head.getVertexPosition(i2, c);
        origin.copy(a).multiplyScalar(w0).addScaledVector(b, w1).addScaledVector(c, w2);
        normal.crossVectors(b.sub(a), c.sub(a)).normalize();
        if (normal.z < 0) normal.negate();
        origin.addScaledVector(normal, radius * grow * 0.62)
          .addScaledVector(down, neck * radius * grow * 1.79).applyMatrix4(head.matrixWorld);
        drop.airborne = dt >= 0;
      }
      const age = Math.max(0, dt);
      const elapsed = age * 0.37;
      bead.position.copy(origin);
      bead.position.x += size.x * (drift * elapsed - 0.86 * elapsed * elapsed);
      bead.position.y -= size.y * (0.069 * elapsed + 4.905 * elapsed * elapsed);
      bead.position.z += size.z * (0.084 * elapsed);
      bead.position.applyMatrix4(inverse);
    }
  };
}
