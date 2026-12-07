import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  color,
  cos,
  dot,
  float,
  fract,
  fwidth,
  hash,
  instanceIndex,
  length,
  min,
  mix,
  mx_noise_float,
  normalView,
  positionViewDirection,
  sin,
  smoothstep,
  uniform,
  uv,
  vec3,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, slabPoint } from '../choreo';

/**
 * DOMINIO // VUOTO INFINITO — Gojo Satoru.
 *
 *  0.00  CONVERGENCE — Azure ("Blue") and Crimson ("Red") pinpoints spiral together above the pedestal
 *        and collapse into a blinding white-cyan singularity; space bends inward.
 *  0.25  DOMAIN EXPANSION — an opaque black Event Horizon sphere opens, girdled by a tilted 3D
 *        relativistic Accretion Disk just outside the horizon and wrapped in a camera-facing lensed
 *        Photon Halo that hugs the sphere's silhouette; 72 instanced 3D radial "Infinite Information"
 *        warp filaments stream past the camera while every slab on the table drifts up in zero gravity.
 *  0.80  INFINITE INFORMATION (INVERSION) — reality inverts to stark white/cyan monochrome; a 3D
 *        geodesic icosahedral domain barrier crystallises around the void and rings like glass.
 *  1.22  DOMAIN COLLAPSE — inversion snaps back, the geodesic barrier shatters outward into glass
 *        shards, and the accretion rings implode into the singularity with the horizon.
 *  1.50  LANDING & SIX EYES — the slab materialises out of the collapsed horizon as table slabs drop
 *        back into their wells; twin crystalline Six-Eyes azure iris glints ignite (~2.50 s).
 */

const CYAN = '#7FE3FF';
const DEEP_AZURE = '#1B6BFF';
const CRIMSON = '#FF3855';
const ICE = '#EAFBFF';

/** World radius of the event-horizon sphere (fx.sphere 'void'). */
const HORIZON_R = 1.62;
/** Radius of the geodesic barrier. */
const SHELL_R = 2.25;

type FU = THREE.UniformNode<'float', number>;

function additiveMat(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/**
 * Relativistic accretion ring (annulus geometry in its own units: nothing is shaded in the hole or the
 * corners). Radii and spiral are uniforms, so the disk and the halo share one program.
 */
function makeAccretionRing(
  fx: FxScope,
  flow: FU,
  innerR: number,
  outerR: number,
  spiralGain: number,
  parent?: THREE.Object3D,
): { mesh: THREE.Mesh; amp: FU } {
  const amp = uniform(0);
  const innerU = uniform(innerR);
  const outerU = uniform(outerR);
  const gainU = uniform(spiralGain);
  const mat = additiveMat(fx);
  // RingGeometry UVs are planar over the outer radius → q is in the ring's own units
  const q = uv().sub(0.5).mul(outerU.mul(2.0));
  const r = length(q);
  const ang = atan(q.y, q.x);
  const normR = r.sub(innerU).div(outerU.sub(innerU)).clamp(0, 1);
  // Spiral relativistic plasma arms winding into the event horizon (integer arm count: seamless at ±π)
  const spiral = ang.mul(3.0).add(float(1.0).sub(normR).pow(1.4).mul(gainU)).sub(flow.mul(5.2));
  const arms = mx_noise_float(vec3(sin(spiral).mul(2.2), normR.mul(6.0).sub(flow.mul(1.8)), 1.4)).mul(0.5).add(0.5);
  // Fine turbulence sampled on a circle in noise space (periodic in the angle, no seam at ±π)
  const fa = ang.sub(flow.mul(0.8));
  const fine = mx_noise_float(vec3(cos(fa).mul(8.0), sin(fa).mul(8.0), normR.mul(12.0))).mul(0.35).add(0.75);
  // Bright photon ring right at the inner boundary + Doppler beaming asymmetry
  const photonRim = smoothstep(0.14, 0.0, abs(normR.sub(0.08))).mul(1.6);
  const body = smoothstep(0.0, 0.08, normR).mul(float(1.0).sub(normR).pow(1.5)).mul(arms.mul(0.8).add(0.3)).mul(fine);
  const doppler = sin(ang.add(0.6)).mul(0.28).add(0.86);

  const col = mix(color(DEEP_AZURE), color(CYAN), normR.mul(0.5).add(arms.mul(0.5)))
    .add(vec3(1.0, 0.99, 1.0).mul(photonRim))
    .mul(doppler)
    .mul(2.4);
  mat.colorNode = col;
  mat.opacityNode = body.add(photonRim.mul(0.85)).mul(amp).min(1.0);

  const mesh = fx.add(new THREE.Mesh(new THREE.RingGeometry(innerR, outerR, 128, 4), mat), parent);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  return { mesh, amp };
}

/** 72 instanced 3D radial "Infinite Information" warp streaks surrounding the domain centre. */
function makeWarpLattice(fx: FxScope, center: THREE.Vector3, flow: FU): { mesh: THREE.InstancedMesh; amp: FU } {
  const N = 72;
  const amp = uniform(0);
  const geo = new THREE.PlaneGeometry(0.026, 1.55);
  const mat = additiveMat(fx);
  const id = float(instanceIndex);
  const seed = hash(id.mul(5.3).add(1.7));
  const v = uv().y;
  const pulse = fract(v.sub(flow.mul(seed.mul(1.6).add(1.4))).add(seed));
  const packet = smoothstep(0.55, 0.98, pulse).mul(smoothstep(1.0, 0.94, pulse));
  const taper = smoothstep(0.0, 0.18, v).mul(smoothstep(1.0, 0.15, v));
  const across = smoothstep(0.5, 0.0, abs(uv().x.sub(0.5)));
  mat.colorNode = mix(color(CYAN), color('#FFFFFF'), packet).mul(packet.mul(2.4).add(0.75)).mul(2.2);
  mat.opacityNode = taper.mul(across).mul(amp).min(1.0);

  // InstancedMesh.dispose() releases the instance buffer: tracked so a skipped cinematic frees it too
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, N)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 22;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qa = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const dir = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  const toCam = new THREE.Vector3();
  const crs = new THREE.Vector3();
  const camPos = new THREE.Vector3().setFromMatrixPosition(fx.camera.matrixWorld);

  for (let i = 0; i < N; i++) {
    // Golden-spiral distribution around a flattened sphere avoiding dead-centre occlusion
    const u = (i + 0.5) / N;
    const phi = i * 2.39996;
    const y = (u * 2 - 1) * 0.78;
    const rHoriz = Math.sqrt(Math.max(0.08, 1 - y * y));
    dir.set(Math.cos(phi) * rHoriz, y * 0.72, Math.sin(phi) * rHoriz * 0.65).normalize();
    const dist = 2.05 + (i % 5) * 0.42;
    p.copy(center).addScaledVector(dir, dist);
    q.setFromUnitVectors(up, dir);
    // Spin each streak about its own axis so its face turns to the camera (no edge-on slivers)
    nrm.set(0, 0, 1).applyQuaternion(q);
    toCam.subVectors(camPos, p);
    toCam.addScaledVector(dir, -toCam.dot(dir));
    if (toCam.lengthSq() > 1e-8) {
      toCam.normalize();
      crs.crossVectors(nrm, toCam);
      q.premultiply(qa.setFromAxisAngle(dir, Math.atan2(crs.dot(dir), nrm.dot(toCam))));
    }
    s.set(0.8 + (i % 3) * 0.35, 0.75 + (i % 4) * 0.32, 1);
    m.compose(p, q, s);
    mesh.setMatrixAt(i, m);
  }
  mesh.instanceMatrix.needsUpdate = true;
  return { mesh, amp };
}

/**
 * 3D geodesic icosahedral domain barrier: flat crystal facets whose edges are drawn in the facet shader
 * (barycentric distance, constant ~1.5 px width, antialiased) and brighten towards the silhouette, like
 * glass catching grazing light — one draw instead of facets + a 1 px debug wireframe.
 * Returns the unit directions of its vertices for the shatter.
 */
function makeGeodesicShell(fx: FxScope, center: THREE.Vector3): { mesh: THREE.Mesh; amp: FU; verts: THREE.Vector3[] } {
  const amp = uniform(0);
  const geo = new THREE.IcosahedronGeometry(SHELL_R, 1); // non-indexed: 3 consecutive vertices per facet
  geo.computeVertexNormals(); // flat facet normals
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const bary = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) bary[i * 3 + (i % 3)] = 1;
  geo.setAttribute('bary', new THREE.BufferAttribute(bary, 3));

  const b = attribute<'vec3'>('bary', 'vec3');
  const e = min(min(b.x, b.y), b.z);
  const px = fwidth(e).max(1e-5);
  const edgeLine = smoothstep(px.mul(1.6), px.mul(0.5), e);
  const edgeGlow = smoothstep(px.mul(5.0), 0.0, e).mul(0.22);
  const facing = abs(dot(normalView, positionViewDirection));
  const rim = float(1.0).sub(facing).pow(2.6);
  const edges = edgeLine.add(edgeGlow).mul(rim.mul(0.9).add(0.22));

  const mat = additiveMat(fx, THREE.FrontSide);
  mat.colorNode = color(ICE).mul(1.6).add(color(CYAN).mul(rim.mul(2.2)));
  mat.opacityNode = rim.mul(0.55).add(0.05).add(edges.mul(0.7)).mul(amp).min(1.0);

  const mesh = fx.add(new THREE.Mesh(geo, mat));
  mesh.position.copy(center);
  mesh.scale.setScalar(0.01);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;

  // unique vertex directions (12 icosahedron corners + 30 edge midpoints) for the shard burst
  const verts: THREE.Vector3[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.round(pos.getX(i) * 100)},${Math.round(pos.getY(i) * 100)},${Math.round(pos.getZ(i) * 100)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    verts.push(new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize());
  }
  return { mesh, amp, verts };
}

const domainVoid: CinematicDef = {
  id: 'domain-void',
  title: 'DOMINIO // VUOTO INFINITO',
  subtitle: "Gojo Satoru — l'infinito ti guarda",
  owner: 'gojo-satoru',
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const core = rest.position.clone();
    let voidSphere: ReturnType<typeof fx.sphere> | null = null;
    let floatStop: (() => void) | null = null;
    let orbitStop: (() => void) | null = null;

    // Slabs on the table, with the exact pose they must return to
    const adrift = ctx.tableSlabs.map((s) => ({ g: s.group, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const a of adrift) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
    });

    const flow = uniform(0);
    // Build bespoke 3D domain structures up-front so pipelines compile cleanly during the prelude.
    // Disk: world radii just outside the horizon (1.62), so its inner photon ring is never swallowed.
    const disk = makeAccretionRing(fx, flow, HORIZON_R * 1.08, HORIZON_R * 1.64, 11.0);
    disk.mesh.position.copy(core);
    disk.mesh.rotation.set(Math.PI * 0.41, 0.14, -0.18);
    disk.mesh.scale.setScalar(0.01);

    // Halo: lensed photon ring around the horizon's silhouette. It lives in "silhouette units" (1 = the
    // sphere's apparent radius in the plane through its centre) on a pivot that faces the camera and is
    // rescaled every frame from the sphere's live radius, so it hugs the edge while the void grows and dies.
    const haloPivot = fx.add(new THREE.Group());
    haloPivot.position.copy(core);
    haloPivot.scale.setScalar(0.0001);
    const halo = makeAccretionRing(fx, flow, 0.97, 1.55, -8.5, haloPivot);

    const lattice = makeWarpLattice(fx, core, flow);
    const geodesic = makeGeodesicShell(fx, core);

    // Twin convergence orbs for the opening mudra beat: Blue & Red for Gojo (Hollow Purple); any other
    // character sharing this domain converges its own two colours instead.
    const lore = character.id === 'gojo-satoru';
    const orbAMat = fx.glowMaterial({ color: lore ? DEEP_AZURE : ctx.colors.primaryHex, intensity: 4.5, opacity: 0, fresnelPower: 1.4 });
    const orbBMat = fx.glowMaterial({ color: lore ? CRIMSON : ctx.colors.secondaryHex, intensity: 4.5, opacity: 0, fresnelPower: 1.4 });
    const orbGeo = new THREE.SphereGeometry(0.11, 20, 14);
    const orbA = fx.add(new THREE.Mesh(orbGeo, orbAMat.material));
    const orbB = fx.add(new THREE.Mesh(orbGeo, orbBMat.material));
    orbA.renderOrder = 25;
    orbB.renderOrder = 25;

    const conv = { r: 0.72, a: 0 };
    const camPos = new THREE.Vector3();
    fx.onUpdate((dt) => {
      flow.value += dt;
      disk.mesh.rotation.z -= dt * 0.85;
      halo.mesh.rotation.z += dt * 0.55;
      geodesic.mesh.rotation.y += dt * 0.35;
      geodesic.mesh.rotation.x -= dt * 0.18;
      orbA.position.set(core.x + Math.cos(conv.a) * conv.r, core.y + Math.sin(conv.a) * conv.r * 0.45, core.z + 0.25);
      orbB.position.set(core.x - Math.cos(conv.a) * conv.r, core.y - Math.sin(conv.a) * conv.r * 0.45, core.z + 0.25);
      // perspective silhouette of a sphere of radius R seen from distance d: R·d / √(d² − R²)
      const R = voidSphere ? voidSphere.object.scale.x : 0;
      camPos.setFromMatrixPosition(fx.camera.matrixWorld);
      const d = Math.max(R * 1.05, camPos.distanceTo(core));
      haloPivot.scale.setScalar(R > 0.001 ? (R * d) / Math.sqrt(d * d - R * R) : 0.0001);
      haloPivot.lookAt(camPos);
    });

    // 0.00 — CONVERGENCE: Blue & Red spiral inward into a white-cyan singularity
    tl.set(orbAMat.opacity, { value: 1 }, 0);
    tl.set(orbBMat.opacity, { value: 1 }, 0);
    tl.to(conv, { r: 0, a: Math.PI * 1.65, duration: 0.24, ease: 'power3.in' }, 0);
    tl.to(orbAMat.opacity, { value: 0, duration: 0.04 }, 0.22);
    tl.to(orbBMat.opacity, { value: 0, duration: 0.04 }, 0.22);

    tl.call(() => {
      fx.post('exposure', 0.52, 0.24);
      fx.sphere(core, { mode: 'energy', radius: 0.1, color: ICE, intensity: 6.5, duration: 0.42, grow: 0.12 });
      fx.light(core, { color: CYAN, intensity: 18, duration: 0.48, attack: 0.14 });
      fx.burst({
        count: 64,
        at: core,
        ring: { radius: [1.4, 2.2], axis: 'z' },
        velocity: { radial: [-2.8, -1.8], swirl: [1.2, 2.2] },
        life: [0.32, 0.48],
        size: [0.02, 0.042],
        color: [CYAN, ICE, DEEP_AZURE],
        shape: 'spark',
        stretch: 0.06,
        intensity: 3.2,
      });
    }, [], 0);

    // 0.25 — DOMAIN EXPANSION: Black Event Horizon + 3D Accretion Rings + Infinite Information Lattice
    tl.to(disk.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.55, ease: 'expo.out' }, 0.25);
    tl.to(disk.amp, { value: 0.95, duration: 0.22, ease: 'power2.out' }, 0.25);
    tl.to(halo.amp, { value: 0.6, duration: 0.26, ease: 'power2.out' }, 0.27);
    tl.to(lattice.amp, { value: 0.88, duration: 0.35, ease: 'power2.out' }, 0.28);

    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_void', { volume: 1 });
      voidSphere = fx.sphere(core, { mode: 'void', radius: HORIZON_R, color: CYAN, intensity: 2.4, duration: 1.2, grow: 0.52, hold: true });
      fx.shockwave(core, { color: CYAN, radius: 3.4, duration: 0.68, facing: 'camera', intensity: 3.2, thickness: 0.05 });
      fx.fov(7.5);
      fx.shake(0.32);
      fx.haze(CYAN, 1.45, 1.6);
      fx.post('chroma', 0.009, 0.2);
      fx.shock(core, { strength: 0.036, duration: 0.88, radius: 1.15 });
      fx.edgeGlow(CYAN, 0.58, 0.48);

      // Gravity lets go of the table slabs
      for (const a of adrift) {
        const lift = 0.22 + Math.random() * 0.26;
        const delay = Math.random() * 0.14;
        fx.tween(a.g.position, { y: a.p0.y + lift, duration: 0.95, delay, ease: 'sine.out' });
        fx.tween(a.g.rotation, {
          x: a.r0.x + (Math.random() - 0.5) * 0.32,
          z: a.r0.z + (Math.random() - 0.5) * 0.28,
          duration: 0.95,
          delay,
          ease: 'sine.out',
        });
      }

      // Beams of infinite information converging onto the horizon
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.24;
        const from: [number, number, number] = [core.x + Math.cos(a) * 4.8, core.y + Math.sin(a) * 2.6, core.z - 0.4];
        fx.beam(from, core, { color: i % 2 ? CYAN : ICE, width: 0.024, duration: 0.5, intensity: 3.2, delay: 0.08 + i * 0.055, attack: 0.07 });
      }

      // Zero-gravity stone/glass shards + orbiting stars inside the domain
      floatStop = fx.stream({
        rate: 72,
        duration: 1.15,
        count: 0,
        at: core,
        spread: [2.7, 1.35, 1.25],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.26] },
        life: [1.0, 1.55],
        size: [0.04, 0.11],
        endScale: 0.82,
        color: ['#A4B2C2', '#5D6674', '#D6E4F0'],
        gravity: -0.15,
        drag: 0.4,
        shape: 'shard',
        spin: [-2.8, 2.8],
        blend: 'alpha',
        intensity: 0.95,
      });
      orbitStop = fx.stream({
        rate: 95,
        duration: 1.05,
        count: 0,
        at: core,
        ring: { radius: [0.95, 2.45], axis: 'z' },
        velocity: { swirl: [0.8, 1.9] },
        life: [0.6, 1.1],
        size: [0.015, 0.036],
        color: [CYAN, ICE, '#FFFFFF'],
        shape: 'dot',
        intensity: 2.6,
      });
    }, [], 0.25);

    // 0.80 — INVERSION: Infinite Information sensory overload + 3D geodesic barrier shell
    tl.to(geodesic.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'expo.out' }, 0.8);
    tl.to(geodesic.amp, { value: 0.9, duration: 0.08 }, 0.8);

    tl.call(() => {
      fx.post('invert', 1, 0.06, 'none');
      fx.post('saturation', 0.14, 0.06);
      fx.flash(ICE, 0.5, 0.24);
      fx.burst({
        count: 260,
        at: core,
        spread: 2.5,
        life: [0.45, 0.7],
        size: [0.014, 0.032],
        endScale: 1,
        color: ['#FFFFFF', CYAN],
        shape: 'star',
        intensity: 4.2,
      });
      fx.sphere(core, { mode: 'shell', radius: 2.7, color: ICE, intensity: 2.1, duration: 0.58 });
      fx.sfx('mythic_glass', { volume: 0.4, rate: 1.28 });
      fx.shock(core, { strength: 0.05, duration: 0.42, radius: 1.3 });
      fx.shockwave(core, { color: ICE, radius: 5.6, duration: 0.45, facing: 'camera', intensity: 2.4, thickness: 0.02 });
    }, [], 0.8);

    // 1.22 — REALITY SNAPS BACK: Geodesic barrier shatters & accretion rings implode with the horizon
    // (the halo needs no tween: it follows the collapsing sphere's silhouette)
    tl.to(geodesic.mesh.scale, { x: 1.4, y: 1.4, z: 1.4, duration: 0.16, ease: 'expo.out' }, 1.27);
    tl.to(geodesic.amp, { value: 0, duration: 0.14, ease: 'power2.in' }, 1.27);
    tl.to(disk.mesh.scale, { x: 0.02, y: 0.02, z: 0.02, duration: 0.28, ease: 'expo.in' }, 1.22);
    tl.to(disk.amp, { value: 0, duration: 0.26, ease: 'power2.in' }, 1.22);
    tl.to(halo.amp, { value: 0, duration: 0.26, ease: 'power2.in' }, 1.22);
    tl.to(lattice.amp, { value: 0, duration: 0.24, ease: 'power2.in' }, 1.22);

    // the barrier breaks into glass a beat after the snap-back (mid-inversion everything is mid-grey):
    // shards fly off every visible vertex of the (rotating) icosahedron, aimed across the frame rather
    // than into the lens, and each break point flashes once
    const vtx = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    tl.call(() => {
      const radius = SHELL_R * geodesic.mesh.scale.x;
      camPos.setFromMatrixPosition(fx.camera.matrixWorld);
      toCam.subVectors(camPos, core).normalize();
      for (const v of geodesic.verts) {
        vtx.copy(v).applyQuaternion(geodesic.mesh.quaternion);
        const facing = vtx.dot(toCam);
        if (facing < -0.25) continue; // far side: hidden behind the horizon
        const at: [number, number, number] = [core.x + vtx.x * radius, core.y + vtx.y * radius, core.z + vtx.z * radius];
        vtx.addScaledVector(toCam, -Math.max(0, facing) * 0.8);
        fx.burst({
          count: 3,
          at,
          spread: 0.1,
          velocity: { dir: [vtx.x, vtx.y, vtx.z], cone: 0.5, speed: [1.6, 3.8] },
          life: [0.5, 0.85],
          size: [0.07, 0.15],
          endScale: 0.6,
          color: [ICE, CYAN, '#BFD4E6'],
          gravity: 2.5,
          drag: 1.2,
          shape: 'shard',
          spin: [-14, 14],
          blend: 'alpha',
          intensity: 1.5,
        });
        fx.burst({ count: 1, at, life: 0.28, size: 0.18, endScale: 0.25, color: ICE, shape: 'star', intensity: 3.4, spin: 2 });
      }
      fx.sfx('mythic_glass', { volume: 0.32, rate: 0.92 });
    }, [], 1.27);

    tl.call(() => {
      fx.post('invert', 0, 0.12, 'power2.out');
      fx.post('saturation', 1.15, 0.2);
      fx.post('edgeGlow', 0, 0.3);
      if (voidSphere) {
        fx.tween(voidSphere.object.scale, {
          x: 0.001,
          y: 0.001,
          z: 0.001,
          duration: 0.28,
          ease: 'expo.in',
          onComplete: () => voidSphere?.dispose(),
        });
      }
      fx.burst({
        count: 96,
        at: core,
        ring: { radius: [1.6, 2.6], axis: 'z' },
        velocity: { radial: [-7.5, -5.0] },
        life: [0.24, 0.35],
        size: [0.03, 0.06],
        color: [CYAN, ICE, '#FFFFFF'],
        shape: 'spark',
        stretch: 0.07,
        intensity: 3.6,
      });
    }, [], 1.22);

    // 1.50 — REVEAL & GRAVITY RETURN
    reveal(ctx, tl, 1.5);
    enterFrom(ctx, tl, 1.5, { scale: 0.35, rot: [0, Math.PI * 0.6, 0], duration: 0.55, ease: 'back.out(1.6)', rotEase: 'expo.out' });

    tl.call(() => {
      floatStop?.();
      orbitStop?.();
      fx.remove(orbA);
      fx.remove(orbB);
      fx.remove(disk.mesh);
      fx.remove(haloPivot);
      fx.remove(lattice.mesh);
      lattice.mesh.dispose();
      fx.remove(geodesic.mesh);

      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: CYAN, radius: 3.2, duration: 0.6, facing: 'y', intensity: 3.6 });
      fx.light(core, { color: CYAN, intensity: 34, duration: 0.6 });
      fx.flash(CYAN, 0.26, 0.3);
      fx.shake(0.36);
      fx.hitStop(0.06, 0.05);
      fx.post('chroma', 0, 0.4);
      fx.shock(core, { strength: 0.032, duration: 0.5, radius: 0.85 });
      fx.pillar(ctx.pedestalTop, { color: CYAN, radius: 0.52, height: 6.2, duration: 0.55, intensity: 2.3, swirl: 2.2 });
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.03), {
        color: ICE,
        radius: 6.6,
        duration: 0.95,
        facing: 'y',
        intensity: 1.3,
        thickness: 0.022,
        delay: 0.06,
      });

      // Gravity returns: everything adrift drops back into its slot
      for (const a of adrift) {
        const delay = Math.random() * 0.1;
        fx.tween(a.g.position, { y: a.p0.y, duration: 0.42, delay, ease: 'bounce.out' });
        fx.tween(a.g.rotation, { x: a.r0.x, z: a.r0.z, duration: 0.42, delay, ease: 'power2.out' });
      }
      fx.burst({
        count: 44,
        at: core,
        spread: [1.6, 0.8, 0.8],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.5, 1.6] },
        life: [0.55, 0.88],
        size: [0.04, 0.09],
        color: ['#9AA8B8', '#5D6674', CYAN],
        gravity: 9,
        shape: 'shard',
        spin: [-8, 8],
        blend: 'alpha',
      });
    }, [], 1.52);

    // 1.95 — SIX EYES CRYSTALLINE IGNITION
    tl.call(() => {
      const eyeL = slabPoint(ctx, -0.13, 0.28, 0.1, new THREE.Vector3());
      const eyeR = slabPoint(ctx, 0.13, 0.28, 0.1, new THREE.Vector3());
      for (const e of [eyeL, eyeR]) {
        fx.burst({ count: 1, at: e, life: 0.44, size: 0.44, endScale: 0.18, color: CYAN, shape: 'star', intensity: 5.5, spin: 1.6 });
        fx.shockwave(e, { color: ICE, radius: 0.26, duration: 0.34, facing: 'camera', intensity: 3.2, thickness: 0.1 });
      }
      ctx.slab.sweep(0.55, 1.8);
      ctx.slab.pulse(4, 0.8);
    }, [], 1.95);

    settle(ctx, tl, 2.3, 0.2);
  },
};

export default domainVoid;
