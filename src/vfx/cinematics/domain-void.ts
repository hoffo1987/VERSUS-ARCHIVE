import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  color,
  cos,
  dot,
  exp,
  float,
  fract,
  fwidth,
  hash,
  instanceIndex,
  length,
  log,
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
import { reveal, enterFrom, settle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';
import { DEVICE } from '../../engine/device';
import { mistVolume } from '../volume';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  RYŌIKI TENKAI // MURYŌKŪSHO — Satoru Gojo (Jujutsu Kaisen)          ~6.1 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.98  «AO»  Medium shot from P2's side, looking across at P1's row. The vault goes dark. Out of
 *                nothing, a tiny azure singularity — Cursed Technique Lapse: BLUE — opens beside the pedestal
 *                and inhales: motes spiral into it from the dark, the slabs of P1's row slide and tilt
 *                towards it. 蒼 in brush kanji. Caption starts typing the line from the Toji fight:
 *                «Nei cieli e in terra, io solo sono il venerato.»  (天上天下唯我独尊).
 *                SFX: vfx_shadow (inhale), low mythic_charge.
 *  S2 0.98–1.72  «AKA»  Reverse angle from P1's side: Cursed Technique Reversal: RED flares on the other side
 *                and exhales — a shockwave, sparks spat outward, P2's slabs shoved away. 赫. SFX: vfx_flame up.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.72–2.42  «MURASAKI»  Frontal medium, slight dutch, pushing in: Blue and Red leave ribbon trails and
 *                spiral into each other in front of the pedestal; SPEED RAMP (0.2) the instant they touch,
 *                then Hollow Technique: PURPLE — violet flash, white-hot core, every slab on the table jumps,
 *                茈 slammed across the screen. SFX: card_whoosh → mythic_explosion.
 *  S4 2.42–3.32  «RYŌIKI TENKAI»  Hard cut on the flash to a wide, low establishing shot: the purple core
 *                caves in to a black seed; GOJO HIMSELF materialises, enormous, in the haze behind the
 *                pedestal (duotone apparition, navy shadows / ice-white light). Fighting-game CUT-IN on the
 *                portrait's own hand sign — index and middle finger crossed, the Taishakuten seal of the
 *                Unlimited Void — «領域展開». Caption: «Espansione del dominio. Vuoto Infinito.»
 *  S5 3.32–4.28  «MURYŌKŪSHO»  Low hero angle, dutch, pushing in under the giant: the void explodes open
 *                (sfxKey mythic_void) — black event horizon, relativistic accretion disk, lensed photon halo,
 *                72 instanced warp filaments of "infinite information", every table slab drifting up in zero
 *                gravity, manga focus lines. CUT-IN on the face: the SIX EYES blaze azure *through* the
 *                blindfold (glows composited on the exact eyes of the art) «無量空処»; then reality INVERTS
 *                white/cyan and a geodesic glass barrier crystallises around the void.
 *
 *  III · HERO FRAME
 *  S6 4.28–6.08  Hard cut to the low hero angle: the barrier shatters into glass, the horizon implodes and the
 *                slab materialises out of it; gravity returns (slabs drop into their wells). INFINITY: the
 *                debris rushes the slab and never arrives (exponential drag parks every piece on a contour a
 *                hair outside the slab — Zeno's Mugen). HERO FRAME + title at 4.95; the camera rises to the
 *                mythic pose; the Six Eyes glint behind the blindfold on the slab with a crystalline chime.
 *                settle 5.86 → 6.08.
 *
 *  Source nods: Blue (attraction) / Red (repulsion) / Hollow Purple with their kanji 蒼 赫 茈 · the Unlimited
 *  Void hand seal (the portrait's own crossed fingers) · «領域展開 無量空処» · the Six Eyes behind the blindfold ·
 *  Infinity (nothing ever touches him) · «天上天下唯我独尊» · the domain's flood of infinite information.
 */

const CYAN = '#7FE3FF';
const DEEP_AZURE = '#1B6BFF';
const LAPSE_BLUE = '#3D7BFF';
const CRIMSON = '#FF3855';
const PURPLE = '#9A4DFF';
const PURPLE_HOT = '#F1E4FF';
const ICE = '#EAFBFF';

/** Timeline beats (s). */
const T_AO = 0.1;
const T_AKA = 0.98;
const T_CONVERGE = 1.72;
const T_HOLLOW = 2.3;
const T_TENKAI = 2.42;
const T_DOMAIN = 3.32;
const T_EYES_CUT = 3.6;
const T_INVERT = 3.86;
const T_HERO_CUT = 4.28;
const T_SHATTER = 4.3;
const T_SNAP = 4.3;
const T_LAND = 4.58;
const T_INFINITY = 4.66;
const T_HERO = 4.95;
const T_EYES = 5.3;
const T_SETTLE = 5.86;

/**
 * Six Eyes, calibrated on public/assets/portraits/gojo-satoru.webp as fitted in the slab window: the blindfold
 * band spans x ≈ −0.15…+0.09 at y ≈ 0.13 (slab-local units), the eyes sit behind it at x ≈ −0.083 / +0.022.
 */
const EYE_L: readonly [number, number] = [-0.083, 0.132];
const EYE_R: readonly [number, number] = [0.022, 0.132];
const BLINDFOLD_MID: readonly [number, number] = [-0.031, 0.134];

/** The same, in the portrait image (fractions from top-left, 640 × 768): eyes behind the cloth, the hand seal. */
const IMG_EYE_L: readonly [number, number] = [262 / 640, 233 / 768];
const IMG_EYE_R: readonly [number, number] = [336 / 640, 228 / 768];
const FACE_FOCUS: readonly [number, number] = [0.468, 0.312];
const HAND_FOCUS: readonly [number, number] = [0.125, 0.37];

/** Infinity: half extents of the invisible contour (slab 0.5 × 0.8 + a hair) and the drag that never lets go. */
const INF_HW = 0.62;
const INF_HH = 0.92;
const INF_DRAG = 9;

/** World radius of the event-horizon sphere. */
const HORIZON_R = 1.62;
/** Radius of the geodesic barrier. */
const SHELL_R = 2.25;
/** Blue / Red start this far either side of the slab's hover point. */
const ORB_SPAN = 1.3;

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
 * Cursed-energy orb billboard (Blue / Red). Log-polar spiral arms that wind INWARD for Lapse Blue (sign +1, the
 * pull) and flare OUTWARD as ragged turbulent tongues for Reversal Red (sign −1, the push), around a white-hot
 * core and a thin bright event ring. One program for both (colour and sign are uniforms).
 */
function makeOrb(fx: FxScope, hex: string, sign: number, size: number): { mesh: THREE.Mesh; amp: FU } {
  const amp = uniform(0);
  const col = uniform(new THREE.Color(hex));
  const sgn = uniform(sign);
  const t = fx.vfx.simTime;
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q).max(1e-4);
  const ang = atan(q.y, q.x);
  // spiral arms (3 per turn: seamless at ±π), flowing in (+) or out (−)
  const phase = ang.mul(3.0).add(log(r).mul(sgn.mul(5.0))).add(t.mul(sgn.mul(9.0)));
  const arms = sin(phase).mul(0.5).add(0.5).pow(2.5);
  // turbulence sampled on a circle in noise space (periodic in the angle)
  const turb = mx_noise_float(vec3(cos(ang).mul(2.6), sin(ang).mul(2.6), r.mul(4.5).add(t.mul(sgn).mul(3.2)))).mul(0.5).add(0.5);
  const tongues = smoothstep(0.42, 0.9, turb).mul(smoothstep(1.0, 0.3, r)).mul(float(1).sub(sgn).mul(0.5)); // red only
  const body = smoothstep(1.0, 0.12, r);
  const core = smoothstep(0.3, 0.02, r);
  const ring = smoothstep(0.06, 0.0, abs(r.sub(0.34))).mul(0.9);
  const halo = exp(r.mul(-3.2)).mul(0.55);
  const white = vec3(1, 1, 1);
  const mat = additiveMat(fx);
  mat.colorNode = mix(col.mul(2.6), white.mul(3.2), core.add(ring.mul(0.45)).min(1.0)).add(col.mul(tongues.mul(2.0)));
  mat.opacityNode = core
    .add(ring)
    .add(arms.mul(body).mul(turb.mul(0.8).add(0.4)))
    .add(halo.mul(body))
    .add(tongues)
    .mul(amp)
    .min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat));
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, amp };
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
  const q = uv().sub(0.5).mul(outerU.mul(2.0));
  const r = length(q);
  const ang = atan(q.y, q.x);
  const normR = r.sub(innerU).div(outerU.sub(innerU)).clamp(0, 1);
  const spiral = ang.mul(3.0).add(float(1.0).sub(normR).pow(1.4).mul(gainU)).sub(flow.mul(5.2));
  const arms = mx_noise_float(vec3(sin(spiral).mul(2.2), normR.mul(6.0).sub(flow.mul(1.8)), 1.4)).mul(0.5).add(0.5);
  const fa = ang.sub(flow.mul(0.8));
  const fine = mx_noise_float(vec3(cos(fa).mul(8.0), sin(fa).mul(8.0), normR.mul(12.0))).mul(0.35).add(0.75);
  const photonRim = smoothstep(0.14, 0.0, abs(normR.sub(0.08))).mul(1.6);
  const body = smoothstep(0.0, 0.08, normR).mul(float(1.0).sub(normR).pow(1.5)).mul(arms.mul(0.8).add(0.3)).mul(fine);
  const doppler = sin(ang.add(0.6)).mul(0.28).add(0.86);
  mat.colorNode = mix(color(DEEP_AZURE), color(CYAN), normR.mul(0.5).add(arms.mul(0.5)))
    .add(vec3(1.0, 0.99, 1.0).mul(photonRim))
    .mul(doppler)
    .mul(2.4);
  mat.opacityNode = body.add(photonRim.mul(0.85)).mul(amp).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.RingGeometry(innerR, outerR, 128, 4), mat), parent);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  return { mesh, amp };
}

/**
 * 72 instanced 3D radial "Infinite Information" warp streaks surrounding the domain centre. `orient()` turns
 * every streak's face to the camera of the moment (call it on the shot that shows them: no edge-on slivers).
 */
function makeWarpLattice(fx: FxScope, center: THREE.Vector3, flow: FU): { mesh: THREE.InstancedMesh; amp: FU; orient: () => void } {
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
  const camPos = new THREE.Vector3();

  const orient = () => {
    camPos.setFromMatrixPosition(fx.camera.matrixWorld);
    for (let i = 0; i < N; i++) {
      // golden-spiral distribution around a flattened sphere, avoiding dead-centre occlusion
      const u = (i + 0.5) / N;
      const phi = i * 2.39996;
      const y = (u * 2 - 1) * 0.78;
      const rHoriz = Math.sqrt(Math.max(0.08, 1 - y * y));
      dir.set(Math.cos(phi) * rHoriz, y * 0.72, Math.sin(phi) * rHoriz * 0.65).normalize();
      const dist = 2.05 + (i % 5) * 0.42;
      p.copy(center).addScaledVector(dir, dist);
      q.setFromUnitVectors(up, dir);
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
  };
  orient();
  return { mesh, amp, orient };
}

/**
 * 3D geodesic icosahedral domain barrier: flat crystal facets whose edges are drawn in the facet shader
 * (barycentric distance, constant ~1.5 px width, antialiased) and brighten towards the silhouette.
 * Returns the unit directions of its vertices for the shatter.
 */
function makeGeodesicShell(fx: FxScope, center: THREE.Vector3): { mesh: THREE.Mesh; amp: FU; verts: THREE.Vector3[] } {
  const amp = uniform(0);
  const geo = new THREE.IcosahedronGeometry(SHELL_R, 1);
  geo.computeVertexNormals();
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
  title: 'RYŌIKI TENKAI // MURYŌKŪSHO',
  subtitle: "Gojo Satoru — l'infinito ti guarda",
  owner: 'gojo-satoru',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character } = ctx;
    const c = cutscene(ctx, tl);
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

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const flow = uniform(0);
    const disk = makeAccretionRing(fx, flow, HORIZON_R * 1.08, HORIZON_R * 1.64, 11.0);
    disk.mesh.position.copy(core);
    disk.mesh.rotation.set(Math.PI * 0.41, 0.14, -0.18);
    disk.mesh.scale.setScalar(0.01);
    // the domain itself (computers): a vortex of violet-azure mist round the horizon, in the disk's plane, whose
    // rays stop on the black sphere (its inner edge follows the horizon's live radius)
    const MIST_R = HORIZON_R * 2.05;
    const domainMist = DEVICE.handheld ? null : mistVolume(fx, { deep: '#170A36', bright: '#8FD3FF' });
    if (domainMist) {
      domainMist.obj.position.copy(core);
      domainMist.obj.quaternion.setFromEuler(disk.mesh.rotation).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI / 2));
      domainMist.obj.scale.setScalar(0.001);
      domainMist.glow.value = 1.25;
      fx.onUpdate(() => {
        const outer = domainMist.obj.scale.x * 0.5;
        domainMist.inner.value = voidSphere && outer > 0.01 ? Math.min(0.9, voidSphere.object.scale.x / outer) : 0.3;
      });
    }

    // lensed photon halo hugging the horizon's silhouette (rescaled every frame from the sphere's live radius)
    const haloPivot = fx.add(new THREE.Group());
    haloPivot.position.copy(core);
    haloPivot.scale.setScalar(0.0001);
    const halo = makeAccretionRing(fx, flow, 0.97, 1.55, -8.5, haloPivot);

    const lattice = makeWarpLattice(fx, core, flow);
    const geodesic = makeGeodesicShell(fx, core);

    // Blue (pull) and Red (push): billboards + a tiny solid anchor for the ribbon trails
    const blue = makeOrb(fx, LAPSE_BLUE, 1, 1.25);
    const red = makeOrb(fx, CRIMSON, -1, 1.25);
    const anchorA = fx.add(new THREE.Object3D());
    const anchorB = fx.add(new THREE.Object3D());

    // where the orbs are born (left / right of the hover point, a step towards the players)
    const B0 = new THREE.Vector3(core.x - ORB_SPAN, core.y + 0.05, core.z + 0.3);
    const R0 = new THREE.Vector3(core.x + ORB_SPAN, core.y + 0.05, core.z + 0.3);
    const B0a: [number, number, number] = [B0.x, B0.y, B0.z];
    const R0a: [number, number, number] = [R0.x, R0.y, R0.z];

    // Infinity contour lives in the slab's rest frame (so it hugs the slab however the rest pose is tilted)
    const restM = new THREE.Matrix4().compose(rest.position, new THREE.Quaternion().setFromEuler(rest.rotation), new THREE.Vector3(1, 1, 1));
    const stopP = new THREE.Vector3();
    const fromP = new THREE.Vector3();
    const dirV = new THREE.Vector3();

    // the orbs' dance: angle around the core (π = Blue on the left) and radius
    const conv = { r: ORB_SPAN, a: Math.PI, lift: 0.05 };
    const camPos = new THREE.Vector3();
    const cam = fx.camera;
    fx.onUpdate((dt) => {
      flow.value += dt;
      disk.mesh.rotation.z -= dt * 0.85;
      halo.mesh.rotation.z += dt * 0.55;
      geodesic.mesh.rotation.y += dt * 0.35;
      geodesic.mesh.rotation.x -= dt * 0.18;
      const ca = Math.cos(conv.a) * conv.r;
      const sa = Math.sin(conv.a) * conv.r * 0.42;
      anchorA.position.set(core.x + ca, core.y + conv.lift + sa, core.z + 0.3);
      anchorB.position.set(core.x - ca, core.y + conv.lift - sa, core.z + 0.3);
      blue.mesh.position.copy(anchorA.position);
      red.mesh.position.copy(anchorB.position);
      blue.mesh.quaternion.copy(cam.quaternion);
      red.mesh.quaternion.copy(cam.quaternion);
      // perspective silhouette of a sphere of radius R seen from distance d: R·d / √(d² − R²)
      const R = voidSphere ? voidSphere.object.scale.x : 0;
      camPos.setFromMatrixPosition(cam.matrixWorld);
      const d = Math.max(R * 1.05, camPos.distanceTo(core));
      haloPivot.scale.setScalar(R > 0.001 ? (R * d) / Math.sqrt(d * d - R * R) : 0.0001);
      haloPivot.lookAt(camPos);
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.66, key: 0.12, duration: 0.4 });
    c.caption(0.22, {
      speaker: 'Satoru Gojo',
      line: 'Nei cieli e in terra, io solo sono il venerato.',
      original: '天上天下唯我独尊',
      cps: 40,
      hold: 0.75,
    });

    // S1 — AO: from P2's side across at P1's row, the Blue opens in the dark and inhales
    c.shot(0, orbit({ target: B0a, yaw: 52, pitch: 7, dist: 3.0, fov: 40 }), {
      to: orbit({ target: B0a, yaw: 44, pitch: 5, dist: 2.35, fov: 38 }),
      hold: 0.98,
      roll: 0.05,
      rollTo: 0.02,
    });
    tl.set(blue.mesh, { visible: true }, T_AO);
    tl.fromTo(blue.mesh.scale, { x: 0.05, y: 0.05, z: 0.05 }, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'expo.out', immediateRender: false }, T_AO);
    tl.fromTo(blue.amp, { value: 0 }, { value: 1, duration: 0.18, ease: 'power2.out', immediateRender: false }, T_AO);
    c.stamp(T_AO + 0.24, { text: '蒼', font: 'cjk', x: 0.27, y: 0.36, size: 0.24, color: '#A8DCFF', enter: 'pop', hold: 0.46, out: 0.16 });
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.6, rate: 0.82 });
      chargeVoice = fx.sfx('mythic_charge', { volume: 0.28, rate: 0.72 });
      fx.light(B0, { color: LAPSE_BLUE, intensity: 14, distance: 6, duration: 0.95, attack: 0.15 });
      fx.shock(B0, { strength: 0.022, duration: 0.6, radius: 0.5 });
      fx.edgeGlow(DEEP_AZURE, 0.32, 0.4);
      // inhale: motes from all around spiral into the singularity
      fx.stream({
        rate: 260,
        duration: 0.8,
        count: 0,
        at: B0,
        ring: { radius: [0.45, 1.25], axis: 'z' },
        velocity: { radial: [-2.6, -1.4], swirl: [1.2, 2.4] },
        life: [0.28, 0.42],
        size: [0.012, 0.028],
        endScale: 0.2,
        color: [CYAN, LAPSE_BLUE, ICE],
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.8,
      });
      fx.stream({
        rate: 40,
        duration: 0.7,
        count: 0,
        at: B0,
        spread: [1.6, 1.0, 1.0],
        velocity: { radial: [-1.4, -0.8] },
        life: [0.5, 0.7],
        size: [0.03, 0.07],
        endScale: 0.3,
        color: ['#7C8794', '#5D6674', '#A4B2C2'],
        shape: 'shard',
        spin: [-6, 6],
        blend: 'alpha',
        intensity: 0.9,
      });
    }, [], T_AO);
    // P1's slabs are dragged towards the Blue (and fall back when the Red answers)
    for (const a of adrift) {
      if (a.p0.x > 0) continue;
      const toward = Math.sign(B0.x - a.p0.x) || 1;
      const k = 1 / Math.max(1, Math.abs(B0.x - a.p0.x) * 0.45);
      tl.to(a.g.position, { x: a.p0.x + toward * 0.16 * k, y: a.p0.y + 0.07 * k, duration: 0.6, ease: 'sine.out' }, T_AO + 0.12);
      tl.to(a.g.rotation, { y: a.r0.y + toward * 0.16 * k, duration: 0.6, ease: 'sine.out' }, T_AO + 0.12);
      tl.to(a.g.position, { x: a.p0.x, y: a.p0.y, duration: 0.4, ease: 'bounce.out' }, T_AKA + 0.04);
      tl.to(a.g.rotation, { y: a.r0.y, duration: 0.3, ease: 'power2.out' }, T_AKA + 0.04);
    }

    // S2 — AKA: reverse angle from P1's side, the Red flares and exhales
    c.shot(T_AKA, orbit({ target: R0a, yaw: -50, pitch: 9, dist: 2.9, fov: 40 }), {
      to: orbit({ target: R0a, yaw: -42, pitch: 6, dist: 2.4, fov: 38 }),
      hold: T_CONVERGE - T_AKA,
      roll: -0.06,
      rollTo: -0.02,
    });
    tl.set(red.mesh, { visible: true }, T_AKA + 0.04);
    tl.fromTo(red.mesh.scale, { x: 0.05, y: 0.05, z: 0.05 }, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'back.out(2.6)', immediateRender: false }, T_AKA + 0.04);
    tl.fromTo(red.amp, { value: 0 }, { value: 1, duration: 0.08, ease: 'power2.out', immediateRender: false }, T_AKA + 0.04);
    c.stamp(T_AKA + 0.2, { text: '赫', font: 'cjk', x: 0.73, y: 0.36, size: 0.24, color: '#FF6A7C', enter: 'slam', hold: 0.36, out: 0.14 });
    tl.call(() => {
      chargeVoice?.stop(0.1);
      fx.sfx('vfx_flame', { volume: 0.5, rate: 1.3 });
      fx.sfx('clash_hit', { volume: 0.3, rate: 0.7, delay: 0.02 });
      fx.light(R0, { color: CRIMSON, intensity: 20, distance: 6, duration: 0.7 });
      fx.edgeGlow(CRIMSON, 0.36, 0.12);
      fx.shockwave(R0, { color: CRIMSON, radius: 2.2, duration: 0.42, facing: 'camera', intensity: 3, thickness: 0.06 });
      fx.shock(R0, { strength: 0.03, duration: 0.5, radius: 0.7 });
      fx.shake(0.18);
      fx.burst({
        count: 70,
        at: R0,
        spread: 0.08,
        velocity: { radial: [3.5, 7.5] },
        life: [0.22, 0.42],
        size: [0.016, 0.034],
        endScale: 0.3,
        color: [CRIMSON, '#FF7A66', '#FFD0C8'],
        shape: 'spark',
        stretch: 0.05,
        drag: 2.6,
        intensity: 3.2,
      });
      // a steady exhale while it hangs there
      fx.stream({
        rate: 160,
        duration: T_HOLLOW - T_AKA - 0.1,
        count: 0,
        at: anchorB.position,
        spread: 0.06,
        velocity: { radial: [1.4, 2.8] },
        life: [0.14, 0.24],
        size: [0.012, 0.026],
        endScale: 0.3,
        color: [CRIMSON, '#FF7A66', '#FFD0C8'],
        shape: 'spark',
        stretch: 0.035,
        drag: 2,
        intensity: 2.8,
      });
      // P2's row is shoved away from it
      for (const a of adrift) {
        if (a.p0.x < 0) continue;
        const away = Math.sign(a.p0.x - R0.x) || 1;
        const k = 1 / Math.max(1, Math.abs(a.p0.x - R0.x) * 0.4);
        fx.jolt(a.g, { height: 0.16 * k + 0.04, tilt: 0.2 * k, duration: 0.55, delay: Math.abs(a.p0.x - R0.x) * 0.03 });
        void away;
      }
    }, [], T_AKA + 0.04);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — MURASAKI: Blue and Red spiral into each other in front of the pedestal
    const core3: [number, number, number] = [core.x, core.y + 0.05, core.z + 0.3];
    c.shot(T_CONVERGE, orbit({ target: core3, yaw: 0, pitch: 4, dist: 4.7, fov: 40 }), {
      to: orbit({ target: core3, yaw: 6, pitch: 2, dist: 3.5, fov: 40 }),
      hold: T_HOLLOW - T_CONVERGE + 0.12,
      roll: 0.07,
      rollTo: -0.03,
      ease: 'power1.in',
    });
    tl.to(conv, { r: 0, a: Math.PI * 3.2, duration: T_HOLLOW - T_CONVERGE, ease: 'power2.in' }, T_CONVERGE);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.55, rate: 0.7 });
      trailBlue = fx.trail(anchorA, { color: LAPSE_BLUE, width: 0.09, length: 18, intensity: 3.2 });
      trailRed = fx.trail(anchorB, { color: CRIMSON, width: 0.09, length: 18, intensity: 3.2 });
      fx.light(core, { color: PURPLE, intensity: 14, duration: 0.3, attack: T_HOLLOW - T_CONVERGE });
      const bend = fx.well(core, { radius: 3.2, pull: 0, swirl: 0.7 });
      fx.tween(bend, { pull: 18, duration: T_HOLLOW - T_CONVERGE, ease: 'power2.in', onComplete: () => bend.release() });
      // space bends inward towards the convergence
      fx.burst({
        count: 80,
        at: core3,
        ring: { radius: [1.4, 2.4], axis: 'z' },
        velocity: { radial: [-3.4, -2.2], swirl: [1.2, 2.2] },
        life: [0.42, 0.58],
        size: [0.02, 0.042],
        color: [CYAN, ICE, '#D9B8FF'],
        shape: 'spark',
        stretch: 0.06,
        intensity: 3.2,
        delay: [0, 0.1],
      });
    }, [], T_CONVERGE);
    // the instant they touch: everything slows to a crawl…
    c.ramp(T_HOLLOW - 0.1, 0.2, { in: 0.05, hold: 0.22, out: 0.1 });
    tl.to([blue.amp, red.amp], { value: 0, duration: 0.03 }, T_HOLLOW - 0.01);

    // …and HOLLOW TECHNIQUE: PURPLE
    c.stamp(T_HOLLOW + 0.01, { text: '茈', font: 'cjk', x: 0.5, y: 0.47, size: 0.5, color: '#D7B8FF', enter: 'slam', hold: 0.1, out: 0.08, blend: 'screen' });
    c.flare(T_HOLLOW, core3, { color: '#C9A2FF', width: 9, in: 0.04, out: 0.5, peak: 1 });
    c.tableQuake(T_HOLLOW + 0.03, { height: 0.18, tilt: 0.14, duration: 0.55, stagger: 0.02 });
    tl.call(() => {
      trailBlue?.(0.1);
      trailRed?.(0.1);
      blue.mesh.visible = false;
      red.mesh.visible = false;
      fx.sfx('mythic_explosion', { volume: 0.55, rate: 1.2 });
      fx.sphere(core3, { mode: 'energy', radius: 0.62, color: PURPLE, intensity: 5.5, duration: 0.42, grow: 0.07 });
      fx.sphere(core3, { mode: 'energy', radius: 0.22, color: PURPLE_HOT, intensity: 7, duration: 0.26, grow: 0.04 });
      fx.light(core, { color: PURPLE, intensity: 34, duration: 0.5 });
      fx.flash(PURPLE, 0.38, 0.24);
      fx.edgeGlow(PURPLE, 0.55, 0.08);
      fx.shockwave(core3, { color: PURPLE, radius: 2.4, duration: 0.36, facing: 'camera', intensity: 3.2, thickness: 0.06 });
      fx.shake(0.34);
      fx.burst({
        count: 60,
        at: core3,
        spread: 0.05,
        velocity: { radial: [4, 8] },
        life: [0.18, 0.32],
        size: [0.02, 0.045],
        color: [PURPLE, '#D9B8FF', PURPLE_HOT],
        shape: 'spark',
        stretch: 0.05,
        drag: 3,
        intensity: 3.4,
      });
      fx.hitStop(0.05, 0.08);
    }, [], T_HOLLOW);

    // S4 — RYŌIKI TENKAI: wide and low; the purple caves into a black seed, Gojo towers in the haze
    c.shot(T_TENKAI, orbit({ target: [0, 2.35, -1.4], yaw: -6, pitch: 4, dist: 10.2, fov: 44 }), {
      to: orbit({ target: [0, 2.45, -1.4], yaw: 2, pitch: 3, dist: 8.6, fov: 44 }),
      hold: T_DOMAIN - T_TENKAI,
      roll: -0.03,
      rollTo: 0.01,
    });
    const app = c.apparition(T_TENKAI + 0.02, {
      look: 'duotone',
      colorA: '#16306A',
      colorB: '#DDF3FF',
      at: [0, 3.55, -3.9],
      height: 5.8,
      from: 'up',
      in: 0.6,
      hold: 0.95,
      out: 0.4,
      rise: 0.35,
      scaleFrom: 0.92,
      intensity: 1.05,
    });
    // the domain warps the figure when it opens, and the inversion turns it into its own negative
    tl.to(app.warp, { value: 0.8, duration: 0.15, ease: 'power2.out' }, T_DOMAIN);
    tl.to(app.warp, { value: 0.15, duration: 0.4, ease: 'power2.in' }, T_DOMAIN + 0.15);
    tl.to(app.glitch, { value: 0.5, duration: 0.05 }, T_INVERT);
    tl.to(app.glitch, { value: 0, duration: 0.2 }, T_INVERT + 0.1);
    tl.call(() => {
      fx.haze(PURPLE, 1.2, 1.0);
      fx.post('exposure', 0.62, 0.3);
      fx.edgeGlow('#2A1656', 0.3, 0.4);
      voidSphere = fx.sphere(core, { mode: 'void', radius: 0.42, color: PURPLE, intensity: 2.2, duration: 1, grow: 0.55, hold: true });
      fx.light([0, 3.2, -3.2], { color: ICE, intensity: 10, distance: 9, duration: 0.9, attack: 0.4 });
      fx.burst({
        count: 40,
        at: core,
        ring: { radius: [0.9, 1.5], axis: 'z' },
        velocity: { radial: [-2.2, -1.4], swirl: [1, 2] },
        life: [0.45, 0.6],
        size: [0.018, 0.036],
        color: [PURPLE, '#D9B8FF'],
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.8,
      });
    }, [], T_TENKAI);
    // the fighting-game cut-in on the portrait's own hand seal
    c.cutIn(T_TENKAI + 0.08, {
      focus: HAND_FOCUS,
      zoom: 0.32,
      from: 'left',
      y: 0.7,
      height: 0.25,
      window: 0.22,
      windowX: 0.3,
      label: '領域展開',
      labelFont: 'cjk',
      sublabel: 'ryōiki tenkai · espansione del dominio',
      colorA: '#24104A',
      colorB: '#C9A2FF',
      in: 0.12,
      hold: 0.47,
      out: 0.12,
      seed: 5,
    });
    tl.call(() => fx.sfx('mythic_snap', { volume: 0.5, rate: 1.1 }), [], T_TENKAI + 0.16);
    c.caption(T_TENKAI + 0.24, {
      speaker: 'Satoru Gojo',
      line: 'Espansione del dominio. Vuoto Infinito.',
      original: '領域展開「無量空処」',
      cps: 42,
      hold: 0.95,
    });

    // S5 — MURYŌKŪSHO: low under the giant, the void explodes open
    c.shot(T_DOMAIN, orbit({ target: [0, 1.9, -0.55], yaw: -8, pitch: -10, dist: 5.6, fov: 50 }), {
      to: orbit({ target: [0, 1.95, -0.55], yaw: 4, pitch: -8, dist: 4.7, fov: 48 }),
      hold: T_HERO_CUT - T_DOMAIN,
      roll: -0.09,
      rollTo: 0.04,
    });
    tl.to(disk.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.55, ease: 'expo.out' }, T_DOMAIN);
    tl.to(disk.amp, { value: 0.95, duration: 0.22, ease: 'power2.out' }, T_DOMAIN);
    if (domainMist) {
      tl.to(domainMist.obj.scale, { x: MIST_R * 2, y: MIST_R * 2, z: MIST_R * 2, duration: 0.6, ease: 'expo.out' }, T_DOMAIN);
      tl.to(domainMist.amp, { value: 0.9, duration: 0.3, ease: 'power2.out' }, T_DOMAIN);
      // the horizon implodes and takes its mist with it
      tl.to(domainMist.obj.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.28, ease: 'expo.in' }, T_SHATTER);
      tl.to(domainMist.amp, { value: 0, duration: 0.26, ease: 'power2.in' }, T_SHATTER);
      tl.call(() => fx.remove(domainMist.obj), [], T_LAND);
    }
    tl.to(halo.amp, { value: 0.6, duration: 0.26, ease: 'power2.out' }, T_DOMAIN + 0.02);
    tl.to(lattice.amp, { value: 0.88, duration: 0.35, ease: 'power2.out' }, T_DOMAIN + 0.03);
    c.focusLines(T_DOMAIN + 0.02, { color: ICE, inner: 0.36, density: 1.1, opacity: 0.5, in: 0.06, hold: 0.42, out: 0.2 });
    c.flare(T_DOMAIN, [core.x, core.y, core.z + 0.4], { color: CYAN, width: 10, in: 0.04, out: 0.6, peak: 0.9 });
    tl.call(() => {
      lattice.orient();
      fx.sfx(character.vfx.sfxKey || 'mythic_void', { volume: 1 });
      if (voidSphere) fx.tween(voidSphere.object.scale, { x: HORIZON_R, y: HORIZON_R, z: HORIZON_R, duration: 0.5, ease: 'expo.out' });
      fx.shockwave(core, { color: CYAN, radius: 3.8, duration: 0.68, facing: 'camera', intensity: 3.2, thickness: 0.05 });
      fx.fov(7.5);
      fx.shake(0.36);
      fx.haze(CYAN, 0.9, 0.9);
      fx.post('chroma', 0.009, 0.2);
      fx.shock(core, { strength: 0.04, duration: 0.88, radius: 1.15 });
      fx.edgeGlow(CYAN, 0.58, 0.3);
      fx.light(core, { color: CYAN, intensity: 22, distance: 10, duration: 0.8 });

      // gravity lets go of the table slabs
      for (const a of adrift) {
        const lift = 0.24 + Math.random() * 0.28;
        const delay = Math.random() * 0.14;
        fx.tween(a.g.position, { y: a.p0.y + lift, duration: 0.95, delay, ease: 'sine.out' });
        fx.tween(a.g.rotation, {
          x: a.r0.x + (Math.random() - 0.5) * 0.34,
          z: a.r0.z + (Math.random() - 0.5) * 0.3,
          duration: 0.95,
          delay,
          ease: 'sine.out',
        });
      }
      // beams of infinite information converging onto the horizon
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2 + 0.24;
        const from: [number, number, number] = [core.x + Math.cos(a) * 4.8, core.y + Math.sin(a) * 2.6, core.z - 0.4];
        fx.beam(from, core, { color: i % 2 ? CYAN : ICE, width: 0.024, duration: 0.5, intensity: 3.2, delay: 0.08 + i * 0.05, attack: 0.07 });
      }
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
        rate: 110,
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

    // the Six Eyes: cut-in on the face, azure light blazing through the blindfold
    const eyesBand = c.cutIn(T_EYES_CUT, {
      focus: FACE_FOCUS,
      zoom: 0.21,
      from: 'right',
      y: 0.3,
      height: 0.24,
      window: 0.4,
      windowX: 0.64,
      label: '無量空処',
      labelFont: 'cjk',
      sublabel: 'muryōkūsho · vuoto infinito',
      colorA: '#071A3C',
      colorB: CYAN,
      in: 0.12,
      hold: 0.44,
      out: 0.12,
      seed: 11,
    });
    {
      // glows composited on the exact eyes of the art (inside the portrait layer, so they follow its zoom)
      const art = Array.from(eyesBand.querySelectorAll<HTMLDivElement>('div')).find((d) => d.style.backgroundImage.includes(c.portrait.url));
      if (art) {
        const vh = window.innerHeight;
        const vw = window.innerWidth;
        const bandPx = 0.24 * vh;
        const winPx = 0.4 * vw;
        const imgH = bandPx / 0.21;
        const imgW = imgH * (c.portrait.w / Math.max(1, c.portrait.h));
        const glows: HTMLDivElement[] = [];
        for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
          const x = winPx / 2 + (ex - FACE_FOCUS[0]) * imgW;
          const y = bandPx / 2 + (ey - FACE_FOCUS[1]) * imgH;
          const w = imgW * 0.075;
          const h = imgH * 0.03;
          glows.push(
            el(
              'div',
              {
                position: 'absolute',
                left: `${x - w / 2}px`,
                top: `${y - h / 2}px`,
                width: `${w}px`,
                height: `${h}px`,
                borderRadius: '50%',
                background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #BFF3FF 22%, rgba(56,182,255,0.85) 48%, rgba(27,107,255,0) 72%)',
                mixBlendMode: 'screen',
                opacity: '0',
              },
              art,
            ),
          );
        }
        const yMid = bandPx / 2 + ((IMG_EYE_L[1] + IMG_EYE_R[1]) / 2 - FACE_FOCUS[1]) * imgH;
        const streak = el(
          'div',
          {
            position: 'absolute',
            left: '-10%',
            width: '120%',
            top: `${yMid - 1.5}px`,
            height: '3px',
            background: 'linear-gradient(90deg, rgba(127,227,255,0) 0%, #BFF3FF 35%, #FFFFFF 50%, #BFF3FF 65%, rgba(127,227,255,0) 100%)',
            mixBlendMode: 'screen',
            boxShadow: '0 0 12px #7FE3FF',
            opacity: '0',
          },
          art,
        );
        const tOn = T_EYES_CUT + 0.16;
        tl.fromTo(glows, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, tOn);
        tl.to(glows, { scale: 1.25, duration: 0.3, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.08);
        tl.fromTo(streak, { opacity: 0, scaleX: 0.1 }, { opacity: 1, scaleX: 1, duration: 0.1, ease: 'power3.out', immediateRender: false }, tOn + 0.02);
        tl.to(streak, { opacity: 0, duration: 0.25, ease: 'power1.in' }, tOn + 0.22);
      }
    }
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.45, rate: 1.3 }), [], T_EYES_CUT + 0.16);

    // INVERSION: the flood of infinite information, the geodesic barrier crystallises
    tl.to(geodesic.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.26, ease: 'expo.out' }, T_INVERT);
    tl.to(geodesic.amp, { value: 0.9, duration: 0.08 }, T_INVERT);
    tl.call(() => {
      // the flood of information strobes reality to its negative and back (blinks, never a white screen)
      const post = fx.vfx.rm.post;
      fx.post('saturation', 0.14, 0.05);
      fx.timeline()
        .to(post.invert, { value: 0.85, duration: 0.02, ease: 'none' }, 0)
        .to(post.invert, { value: 0, duration: 0.02, ease: 'none' }, 0.07)
        .to(post.invert, { value: 0.7, duration: 0.02, ease: 'none' }, 0.12)
        .to(post.invert, { value: 0, duration: 0.04, ease: 'power2.out' }, 0.17)
        .to(post.saturation, { value: 0.9, duration: 0.15 }, 0.25);
      fx.flash(ICE, 0.35, 0.2);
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
      fx.sphere(core, { mode: 'shell', radius: 2.7, color: ICE, intensity: 2.1, duration: 0.5 });
      fx.sfx('mythic_glass', { volume: 0.4, rate: 1.28 });
      fx.shock(core, { strength: 0.05, duration: 0.42, radius: 1.3 });
      fx.shockwave(core, { color: ICE, radius: 5.6, duration: 0.42, facing: 'camera', intensity: 2.4, thickness: 0.02 });
    }, [], T_INVERT);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — low hero angle, rising to the mythic pose
    c.shot(T_HERO_CUT, SHOT.hero({ dist: 4.1, pitch: -9, yaw: -10, fov: 46 }), {
      to: SHOT.hero({ dist: 3.5, pitch: -6, yaw: -3, fov: 44 }),
      hold: T_HERO - T_HERO_CUT + 0.05,
      roll: -0.06,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.12, SHOT.mythic(), T_SETTLE - T_HERO - 0.08, 'power2.inOut');

    // the barrier breaks into glass and the rings implode with the horizon
    tl.to(geodesic.mesh.scale, { x: 1.38, y: 1.38, z: 1.38, duration: 0.16, ease: 'expo.out' }, T_SHATTER);
    tl.to(geodesic.amp, { value: 0, duration: 0.14, ease: 'power2.in' }, T_SHATTER);
    tl.to(disk.mesh.scale, { x: 0.02, y: 0.02, z: 0.02, duration: 0.28, ease: 'expo.in' }, T_SNAP);
    tl.to(disk.amp, { value: 0, duration: 0.26, ease: 'power2.in' }, T_SNAP);
    tl.to(halo.amp, { value: 0, duration: 0.26, ease: 'power2.in' }, T_SNAP);
    tl.to(lattice.amp, { value: 0, duration: 0.24, ease: 'power2.in' }, T_SNAP);

    const vtx = new THREE.Vector3();
    const toCam = new THREE.Vector3();
    tl.call(() => {
      const radius = SHELL_R * geodesic.mesh.scale.x;
      camPos.setFromMatrixPosition(cam.matrixWorld);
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
          solid: 'glass',
          spin: [-14, 14],
          blend: 'alpha',
          intensity: 1.5,
        });
        fx.burst({ count: 1, at, life: 0.28, size: 0.18, endScale: 0.25, color: ICE, shape: 'star', intensity: 3.4, spin: 2 });
      }
      fx.sfx('mythic_glass', { volume: 0.34, rate: 0.92 });
      fx.post('invert', 0, 0.1, 'power2.out');
      fx.post('saturation', 1.15, 0.2);
      fx.post('edgeGlow', 0, 0.3);
      if (voidSphere) {
        const vs = voidSphere;
        fx.tween(vs.object.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.28, ease: 'expo.in', onComplete: () => vs.dispose() });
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
    }, [], T_SHATTER);

    // the slab materialises out of the collapsed horizon; gravity returns
    reveal(ctx, tl, T_LAND);
    enterFrom(ctx, tl, T_LAND, { scale: 0.35, rot: [0, Math.PI * 0.6, 0], duration: 0.55, ease: 'back.out(1.6)', rotEase: 'expo.out' });
    c.lightsUp(T_LAND, { ambience: 0.32, exposure: 1, key: 1.1, duration: 0.45 });
    tl.call(() => {
      floatStop?.();
      orbitStop?.();
      fx.remove(blue.mesh);
      fx.remove(red.mesh);
      fx.remove(disk.mesh);
      fx.remove(haloPivot);
      fx.remove(lattice.mesh);
      lattice.mesh.dispose();
      fx.remove(geodesic.mesh);
      voidSphere = null;

      fx.key({ color: mixHex('#FFE9CF', ICE, 0.5), angle: 0.28, duration: 0.45 });
      fx.sfx('clash_hit', { volume: 0.4, rate: 0.85 });
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: CYAN, radius: 3.2, duration: 0.6, facing: 'y', intensity: 3.6 });
      fx.light(core, { color: CYAN, intensity: 22, duration: 0.5 });
      fx.flash(CYAN, 0.14, 0.25);
      fx.shake(0.34);
      fx.hitStop(0.06, 0.05);
      fx.post('chroma', 0, 0.4);
      fx.shock(core, { strength: 0.032, duration: 0.5, radius: 0.85 });
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.03), {
        color: ICE,
        radius: 6.6,
        duration: 0.75,
        facing: 'y',
        intensity: 1.3,
        thickness: 0.022,
        delay: 0.06,
      });
      for (const a of adrift) {
        const delay = Math.random() * 0.1;
        fx.tween(a.g.position, { x: a.p0.x, y: a.p0.y, z: a.p0.z, duration: 0.42, delay, ease: 'bounce.out' });
        fx.tween(a.g.rotation, { x: a.r0.x, y: a.r0.y, z: a.r0.z, duration: 0.42, delay, ease: 'power2.out' });
      }
    }, [], T_LAND + 0.02);

    // INFINITY: with drag k a piece launched at speed v covers exactly v/k and keeps slowing forever (Zeno),
    // so speed = distance·k parks every piece on a rounded contour a hair outside the slab edge.
    tl.call(() => {
      const N = 30;
      for (let i = 0; i < N; i++) {
        const a = ((i + Math.random() * 0.6) / N) * Math.PI * 2;
        const cx = Math.cos(a);
        const cy = Math.sin(a);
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
            life: [0.5, 0.56],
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
            life: [0.5, 0.56],
            size: [0.022, 0.034],
            endScale: 1,
            color: [ICE, CYAN, '#FFFFFF'],
            shape: 'spark',
            stretch: 0.35,
            intensity: 3.4,
            delay,
          });
        }
        fx.burst({ count: 1, at: stopP, life: 0.2, size: 0.06, endScale: 2.2, color: ICE, shape: 'ring', intensity: 1.3, delay: delay + 0.26 });
      }
    }, [], T_INFINITY);

    // hero frame: the anamorphic streak runs under the slab, on the pedestal, so the portrait stays readable
    c.heroFrame(T_HERO, { flare: false });
    c.flare(T_HERO, [rest.position.x, ctx.pedestalTop.y + 0.32, rest.position.z + 0.35], { color: '#FFE2B0', width: 8, in: 0.05, out: 0.9, peak: 1 });

    // SIX EYES: they blaze behind the blindfold on the slab, a streak of light runs across the cloth
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of [EYE_L, EYE_R]) {
        portraitPoint(ctx, x, y, 0.1, eyeP);
        fx.burst({ count: 1, at: eyeP, life: 0.26, size: 0.17, endScale: 0.2, color: ICE, shape: 'star', intensity: 5, spin: 2.2 });
        fx.burst({ count: 1, at: eyeP, life: 0.22, size: 0.07, endScale: 2.4, color: CYAN, shape: 'ring', intensity: 2.2 });
      }
      portraitPoint(ctx, BLINDFOLD_MID[0], BLINDFOLD_MID[1], 0.11, eyeP);
      fx.slash(eyeP, { color: CYAN, angle: 0, length: 0.62, width: 0.012, duration: 0.24, intensity: 3, facing: 'camera' });
      fx.light(eyeP, { color: CYAN, intensity: 6, duration: 0.28, distance: 2.5 });
      fx.sfx('rarity_rare', { volume: 0.4, rate: 1.25 });
      ctx.slab.sweep(0.45, 1.6);
      ctx.slab.pulse(3.6, 0.7);
    }, [], T_EYES);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default domainVoid;
