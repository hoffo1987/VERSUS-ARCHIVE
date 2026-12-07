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
import { reveal, enterFrom, settle, slabPoint, mixHex } from '../choreo';

/**
 * DOMINIO // VUOTO INFINITO — Gojo Satoru.
 *
 *  0.00  HOLLOW PURPLE — Lapse Blue (it pulls: motes are sucked into it) and Reversal Red (it pushes:
 *        sparks spit out of it) pop in on opposite sides and spiral together on ribbon trails while space
 *        bends inward…
 *  0.32  …and collide: a violet Hollow flare with a white-hot core, a micro freeze, purple light on the room.
 *  0.35  DOMAIN EXPANSION — an opaque black Event Horizon sphere opens out of the purple, girdled by a tilted
 *        3D relativistic Accretion Disk just outside the horizon and wrapped in a camera-facing lensed
 *        Photon Halo that hugs the sphere's silhouette; 72 instanced 3D radial "Infinite Information"
 *        warp filaments stream past the camera while every slab on the table drifts up in zero gravity.
 *  0.90  INFINITE INFORMATION (INVERSION) — reality inverts to stark white/cyan monochrome; a 3D
 *        geodesic icosahedral domain barrier crystallises around the void and rings like glass.
 *  1.32  DOMAIN COLLAPSE — inversion snaps back, the geodesic barrier shatters outward into glass
 *        shards, and the accretion rings implode into the singularity with the horizon.
 *  1.60  LANDING — the slab materialises out of the collapsed horizon as table slabs drop back into their
 *        wells; the vault's exposure and key light come back up on it.
 *  1.68  INFINITY — the domain's debris rushes the slab and never arrives: exponential drag makes each piece
 *        slow down forever on a rounded contour just outside the slab edge (Zeno, i.e. Mugen), and a micro
 *        ripple marks every point where it touched nothing.
 *  1.96  SIX EYES — azure glints flare *behind the blindfold*, exactly on Gojo's eyes in the portrait, with a
 *        light streak running across the cloth and a crystalline chime. Everything is gone by ~2.22 s.
 *  2.40  settle → 2.60 s.
 */

const CYAN = '#7FE3FF';
const DEEP_AZURE = '#1B6BFF';
const LAPSE_BLUE = '#3D7BFF';
const CRIMSON = '#FF3855';
const PURPLE = '#9A4DFF';
const PURPLE_HOT = '#F1E4FF';
const ICE = '#EAFBFF';

/** Timeline beats (s). */
const T_HOLLOW = 0.32;
const T_DOMAIN = 0.35;
const T_INVERT = 0.9;
const T_SNAP = 1.32;
const T_SHATTER = 1.37;
const T_LAND = 1.6;
const T_INFINITY = 1.68;
const T_EYES = 1.96;
const T_SETTLE = 2.4;

/**
 * Six Eyes, calibrated on public/assets/portraits/gojo-satoru.webp as fitted in the slab window: the blindfold
 * band spans x ≈ −0.15…+0.09 at y ≈ 0.13 (slab-local units), the eyes sit behind it at x ≈ −0.083 / +0.022.
 */
const EYE_L: readonly [number, number] = [-0.083, 0.132];
const EYE_R: readonly [number, number] = [0.022, 0.132];
const BLINDFOLD_MID: readonly [number, number] = [-0.031, 0.134];

/** Infinity: half extents of the invisible contour (slab 0.5 × 0.8 + a hair) and the drag that never lets go. */
const INF_HW = 0.62;
const INF_HH = 0.92;
const INF_DRAG = 9;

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
    let trailBlue: ((fade?: number) => void) | null = null;
    let trailRed: ((fade?: number) => void) | null = null;
    let chargeVoice: ReturnType<typeof fx.sfx> = null;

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

    // Hollow Purple: Lapse Blue + Reversal Red
    const orbAMat = fx.glowMaterial({ color: LAPSE_BLUE, intensity: 4.8, opacity: 0, fresnelPower: 1.4 });
    const orbBMat = fx.glowMaterial({ color: CRIMSON, intensity: 4.8, opacity: 0, fresnelPower: 1.4 });
    const orbGeo = new THREE.SphereGeometry(0.12, 20, 14);
    const orbA = fx.add(new THREE.Mesh(orbGeo, orbAMat.material));
    const orbB = fx.add(new THREE.Mesh(orbGeo, orbBMat.material));
    orbA.renderOrder = 25;
    orbB.renderOrder = 25;

    // Infinity contour lives in the slab's rest frame (so it hugs the slab however the rest pose is tilted)
    const restM = new THREE.Matrix4().compose(rest.position, new THREE.Quaternion().setFromEuler(rest.rotation), new THREE.Vector3(1, 1, 1));
    const stopP = new THREE.Vector3();
    const fromP = new THREE.Vector3();
    const dirV = new THREE.Vector3();

    const conv = { r: 0.85, a: 0 };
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

    // 0.00 — HOLLOW PURPLE: Blue pulls, Red pushes, both spiral inward on ribbon trails
    tl.set(orbAMat.opacity, { value: 1 }, 0);
    tl.set(orbBMat.opacity, { value: 1 }, 0);
    tl.fromTo([orbA.scale, orbB.scale], { x: 0.01, y: 0.01, z: 0.01 }, { x: 1, y: 1, z: 1, duration: 0.09, ease: 'back.out(2.2)' }, 0);
    tl.to(conv, { r: 0, a: Math.PI * 2.1, duration: T_HOLLOW, ease: 'power2.in' }, 0);
    tl.to(orbAMat.opacity, { value: 0, duration: 0.03 }, T_HOLLOW - 0.02);
    tl.to(orbBMat.opacity, { value: 0, duration: 0.03 }, T_HOLLOW - 0.02);

    tl.call(() => {
      fx.post('exposure', 0.52, 0.24);
      chargeVoice = fx.sfx('mythic_charge', { volume: 0.36, rate: 1.4 });
      trailBlue = fx.trail(orbA, { color: LAPSE_BLUE, width: 0.07, length: 16, intensity: 3.2 });
      trailRed = fx.trail(orbB, { color: CRIMSON, width: 0.07, length: 16, intensity: 3.2 });
      // the purple builds between them as they close in
      fx.light(core, { color: PURPLE, intensity: 12, duration: 0.3, attack: T_HOLLOW });
      // Lapse Blue: attraction — motes are sucked into the orb from a little ring around it
      fx.stream({
        rate: 230,
        duration: T_HOLLOW - 0.02,
        count: 0,
        at: orbA.position,
        ring: { radius: [0.2, 0.34], axis: 'z' },
        velocity: { radial: [-1.6, -1.0] },
        life: [0.15, 0.22],
        size: [0.012, 0.024],
        endScale: 0.2,
        color: [CYAN, LAPSE_BLUE, ICE],
        shape: 'dot',
        intensity: 2.6,
      });
      // Reversal Red: repulsion — sparks are spat out of the orb
      fx.stream({
        rate: 210,
        duration: T_HOLLOW - 0.02,
        count: 0,
        at: orbB.position,
        spread: 0.06,
        velocity: { radial: [1.4, 2.6] },
        life: [0.14, 0.22],
        size: [0.012, 0.026],
        endScale: 0.3,
        color: [CRIMSON, '#FF7A66', '#FFD0C8'],
        shape: 'spark',
        stretch: 0.035,
        drag: 2,
        intensity: 2.8,
      });
      // space bends inward towards the convergence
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

    // 0.32 — COLLISION: Imaginary Technique, Purple
    tl.call(() => {
      chargeVoice?.stop(0.06);
      trailBlue?.(0.1);
      trailRed?.(0.1);
      fx.sphere(core, { mode: 'energy', radius: 0.5, color: PURPLE, intensity: 5.5, duration: 0.36, grow: 0.07 });
      fx.sphere(core, { mode: 'energy', radius: 0.18, color: PURPLE_HOT, intensity: 7, duration: 0.2, grow: 0.04 });
      fx.light(core, { color: PURPLE, intensity: 30, duration: 0.42 });
      fx.flash(PURPLE, 0.3, 0.2);
      fx.shockwave(core, { color: PURPLE, radius: 1.5, duration: 0.3, facing: 'camera', intensity: 3, thickness: 0.06 });
      fx.burst({
        count: 36,
        at: core,
        spread: 0.05,
        velocity: { radial: [3.5, 6.5] },
        life: [0.16, 0.26],
        size: [0.02, 0.04],
        color: [PURPLE, '#D9B8FF', PURPLE_HOT],
        shape: 'spark',
        stretch: 0.05,
        drag: 3,
        intensity: 3.4,
      });
      fx.hitStop(0.04, 0.08);
    }, [], T_HOLLOW);

    // 0.35 — DOMAIN EXPANSION: Black Event Horizon + 3D Accretion Rings + Infinite Information Lattice
    tl.to(disk.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.55, ease: 'expo.out' }, T_DOMAIN);
    tl.to(disk.amp, { value: 0.95, duration: 0.22, ease: 'power2.out' }, T_DOMAIN);
    tl.to(halo.amp, { value: 0.6, duration: 0.26, ease: 'power2.out' }, T_DOMAIN + 0.02);
    tl.to(lattice.amp, { value: 0.88, duration: 0.35, ease: 'power2.out' }, T_DOMAIN + 0.03);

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

      // Zero-gravity stone/glass shards + orbiting stars inside the domain (sized so the last ones are gone
      // before the slab's final frames)
      floatStop = fx.stream({
        rate: 80,
        duration: 0.85,
        count: 0,
        at: core,
        spread: [2.7, 1.35, 1.25],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.26] },
        life: [0.75, 0.95],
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
        rate: 100,
        duration: 0.9,
        count: 0,
        at: core,
        ring: { radius: [0.95, 2.45], axis: 'z' },
        velocity: { swirl: [0.8, 1.9] },
        life: [0.5, 0.85],
        size: [0.015, 0.036],
        color: [CYAN, ICE, '#FFFFFF'],
        shape: 'dot',
        intensity: 2.6,
      });
    }, [], T_DOMAIN);

    // 0.90 — INVERSION: Infinite Information sensory overload + 3D geodesic barrier shell
    tl.to(geodesic.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'expo.out' }, T_INVERT);
    tl.to(geodesic.amp, { value: 0.9, duration: 0.08 }, T_INVERT);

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
    }, [], T_INVERT);

    // 1.32 — REALITY SNAPS BACK: Geodesic barrier shatters & accretion rings implode with the horizon
    // (the halo needs no tween: it follows the collapsing sphere's silhouette)
    tl.to(geodesic.mesh.scale, { x: 1.4, y: 1.4, z: 1.4, duration: 0.16, ease: 'expo.out' }, T_SHATTER);
    tl.to(geodesic.amp, { value: 0, duration: 0.14, ease: 'power2.in' }, T_SHATTER);
    tl.to(disk.mesh.scale, { x: 0.02, y: 0.02, z: 0.02, duration: 0.28, ease: 'expo.in' }, T_SNAP);
    tl.to(disk.amp, { value: 0, duration: 0.26, ease: 'power2.in' }, T_SNAP);
    tl.to(halo.amp, { value: 0, duration: 0.26, ease: 'power2.in' }, T_SNAP);
    tl.to(lattice.amp, { value: 0, duration: 0.24, ease: 'power2.in' }, T_SNAP);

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
    }, [], T_SHATTER);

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
    }, [], T_SNAP);

    // 1.60 — REVEAL & GRAVITY RETURN
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { scale: 0.35, rot: [0, Math.PI * 0.6, 0], duration: 0.55, ease: 'back.out(1.6)', rotEase: 'expo.out' });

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

      // the vault comes back up on the slab (the convergence dimmed it to half exposure)
      fx.post('exposure', 1, 0.45);
      fx.key({ color: mixHex('#FFE9CF', ICE, 0.5), intensity: 1.0, angle: 0.28, duration: 0.45 });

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
        duration: 0.75,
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
    }, [], T_LAND + 0.02);

    // 1.68 — INFINITY: the debris rushes the slab and never arrives. With drag k a piece launched at speed v
    // covers exactly v/k and keeps slowing forever (Zeno), so speed = distance·k parks every piece on a
    // rounded contour a hair outside the slab edge; a micro ripple marks where it touched nothing.
    tl.call(() => {
      const N = 30;
      for (let i = 0; i < N; i++) {
        const a = ((i + Math.random() * 0.6) / N) * Math.PI * 2;
        const cx = Math.cos(a);
        const cy = Math.sin(a);
        // superellipse (p = 4): a rounded rectangle around the slab
        const k = 1 / Math.pow(Math.pow(Math.abs(cx) / INF_HW, 4) + Math.pow(Math.abs(cy) / INF_HH, 4), 0.25);
        const z = 0.04 + Math.random() * 0.06;
        const reach = 1.1 + Math.random() * 1.0;
        stopP.set(cx * k, cy * k, z).applyMatrix4(restM);
        fromP.set(cx * (k + reach), cy * (k + reach), z + (Math.random() - 0.5) * 0.5).applyMatrix4(restM);
        dirV.subVectors(stopP, fromP);
        const speed = dirV.length() * INF_DRAG;
        const delay = Math.random() * 0.05;
        if (i % 3 === 0) {
          fx.burst({
            count: 1,
            at: fromP,
            velocity: { dir: dirV, cone: 0.004, speed },
            drag: INF_DRAG,
            life: [0.44, 0.5],
            size: [0.05, 0.08],
            endScale: 0.9,
            color: ['#A4B2C2', '#D6E4F0', '#5D6674'],
            shape: 'shard',
            spin: [-1.6, 1.6],
            blend: 'alpha',
            intensity: 1,
            delay,
          });
        } else {
          fx.burst({
            count: 1,
            at: fromP,
            velocity: { dir: dirV, cone: 0.004, speed },
            drag: INF_DRAG,
            life: [0.44, 0.5],
            size: [0.022, 0.034],
            endScale: 1,
            color: [ICE, CYAN, '#FFFFFF'],
            shape: 'spark',
            stretch: 0.35,
            intensity: 3.4,
            delay,
          });
        }
        fx.burst({ count: 1, at: stopP, life: 0.18, size: 0.06, endScale: 2.2, color: ICE, shape: 'ring', intensity: 1.3, delay: delay + 0.24 });
      }
    }, [], T_INFINITY);

    // 1.96 — SIX EYES: they blaze behind the blindfold, a streak of light runs across the cloth
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        slabPoint(ctx, x, y, 0.1, eyeP);
        fx.burst({ count: 1, at: eyeP, life: 0.24, size: 0.17, endScale: 0.2, color: ICE, shape: 'star', intensity: 5, spin: 2.2 });
        fx.burst({ count: 1, at: eyeP, life: 0.2, size: 0.07, endScale: 2.4, color: CYAN, shape: 'ring', intensity: 2.2 });
      }
      slabPoint(ctx, BLINDFOLD_MID[0], BLINDFOLD_MID[1], 0.11, eyeP);
      fx.slash(eyeP, { color: CYAN, angle: 0, length: 0.62, width: 0.012, duration: 0.22, intensity: 3, facing: 'camera' });
      fx.light(eyeP, { color: CYAN, intensity: 6, duration: 0.25, distance: 2.5 });
      fx.sfx('rarity_rare', { volume: 0.4, rate: 1.25 });
      ctx.slab.sweep(0.45, 1.6);
      ctx.slab.pulse(3.6, 0.7);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default domainVoid;
