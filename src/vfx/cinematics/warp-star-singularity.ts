import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  vec4,
  uv,
  uniform,
  color,
  fract,
  cos,
  sin,
  atan,
  abs,
  dot,
  min,
  mix,
  length,
  clamp,
  smoothstep,
  instancedBufferAttribute,
  modelViewMatrix,
  normalView,
  positionViewDirection,
  positionLocal,
} from 'three/tsl';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { CinematicDef } from '../types';
import { reveal, settle, squash, rattle, slabPoint } from '../choreo';

/**
 * SINGOLARITÀ STELLARE — Kirby. 2.55 s timeline (+0.45 s director prelude, + ~0.12 s of hit-stops).
 *
 *  0.00  A twinkle pings in the upper-left "sky" of the vault; the room warms to a soft pink.
 *  0.05  BEAT 1 — the slab arrives riding a chubby Warp Star (custom extruded star with rounded tips:
 *        butter-yellow candy body, pure-fresnel pink rim, a candy glint) on a big arc from the upper
 *        left, trailing a pastel rainbow ribbon (pink / butter / baby-blue) and a WAKE of tumbling pastel
 *        stars shed from the star's tail (with a bigger milk twinkle every few frames), while the camera
 *        eases in to follow.
 *  0.55  BOING ×3 — star + slab bounce on the pedestal with squash & stretch (the contact point stays
 *        pinned to the travertine), the rainbow streak lands into the contact point, hit-stop + a happy
 *        360° twirl on the first hop, star sparkles and pink ground rings at every contact, the whole
 *        table hops on the first hit, jelly wobble on the third.
 *  1.11  "POYO!" — on the third boop the slab tilts its head like Kirby, three little pastel stars pop
 *        out of its top corner in a comic fan, and the pop chirps a fourth higher than the two boings.
 *  1.21  BEAT 2 — the star slips out from under the slab and swells behind it (past the drum's back
 *        edge) as a spinning halo, turning the same way as the gravitational vortex it opens: a custom
 *        GPU spiral (1100 motes riding three arms + a matching pastel "galaxy" disc) is INHALED toward
 *        the slab, with inhale speed-lines, travertine dust and pastel streaks dragged across the table,
 *        the placed slabs creeping toward the pedestal and the room light itself being swallowed, while
 *        the star puffs up its cheeks in three gulps and the camera creeps in. A MAXIM TOMATO (glossy red,
 *        white "M", green calyx) pops up at the vortex rim with a pickup bling, wiggles as it resists,
 *        then gets hoovered down the spiral and vanishes behind the slab — straight into the last gulp.
 *  1.78  Final gulp: the whole disc collapses into the star, which snaps to a stop point-up... a beat of
 *        trembling stillness, frozen on the swollen star...
 *  2.02  BEAT 3 — POP! The star bursts outward as a glowing silhouette and a shower of star particles plus
 *        five big "spit stars" along its arms, pastel rings, the table hops again; the freed slab drops
 *        into its hover with a soft bob, a glass glint and two corner twinkles. Cute, but powerful.
 */

// Palette (Kirby): pink / rose come from the roster, the rest is bespoke pastel.
const STAR_IN = '#FFE9A6';
const STAR_OUT = '#F4B53F';
const BUTTER = '#FFD25E';
const SKY = '#A9DCFF';
const MILK = '#FFF8FB';
/** Warm travertine dust: light enough to read against the dark basalt. */
const DUST = ['#CFC7B8', '#E8DCCB', '#B8AD9C'] as const;

const STAR_R = 0.92;
const STAR_r = 0.5;
/** Star centre in slab-local space while it is being ridden. */
const RIDE_Y = -0.92;
const RIDE_Z = -0.22;
/** Slab-local distance from the slab centre down to the star's bottom tips (incl. bevel), × cos(tilt). */
const FOOT = (-RIDE_Y + STAR_R * 0.809 + 0.06) * 0.993;
/**
 * Slight 3/4 yaw while riding: reads more 3D and keeps the slab's mirror-like glass from catching
 * the environment's light panel dead-on while it is lifted above its rest height.
 */
const YAW = 0.16;
/** World y where the star tips touch the pedestal drum. */
const CONTACT_Y = 0.33;

/** Slab pose offsets during the vortex (beat 2). */
const V_LIFT = 0.12;
const V_TILT = 0.07;
const V_YAW = 0.14;
/**
 * Star centre in slab-local space during the vortex: ~1.2 behind the slab, i.e. behind the drum's back
 * edge, so its tips never cut into the travertine (x cancels the slab's yaw to keep it centred).
 */
const HALO: readonly [number, number, number] = [0.17, 0.04, -1.2];
/** Vortex planes along the root's (camera-facing) z axis: motes between slab and star, disc behind the star. */
const MOTE_Z = 0.76;
const DISC_Z = -0.7;

const CAM_RIDE: CameraPose = { position: [0.1, 2.65, 5.4], target: [-0.2, 2.06, -0.55], fov: 46 };
const CAM_VORTEX: CameraPose = { position: [0, 2.25, 4.9], target: [0, 1.6, -0.55], fov: 43 };
const CAM_PUSH: CameraPose = { position: [0, 2.2, 4.4], target: [0, 1.58, -0.55], fov: 41 };
/** Slightly above the stock mythic pose: the settled slab reads glare-free, the pedestal stays in shot. */
const CAM_END: CameraPose = { position: [0, 2.75, 4.9], target: [0, 1.38, -0.55], fov: 40 };

/** Chubby five-point star with rounded tips, extruded and bevelled like a candy toy. */
function starGeometry(R: number, r: number): THREE.ExtrudeGeometry {
  const V: THREE.Vector2[] = [];
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 === 0 ? R : r;
    V.push(new THREE.Vector2(Math.cos(a) * rad, Math.sin(a) * rad));
  }
  const k = (i: number) => (i % 2 === 0 ? 0.3 : 0.16);
  const A = (i: number) => V[i]!.clone().lerp(V[(i + 9) % 10]!, k(i));
  const B = (i: number) => V[i]!.clone().lerp(V[(i + 1) % 10]!, k(i));
  const s = new THREE.Shape();
  const a0 = A(0);
  s.moveTo(a0.x, a0.y);
  for (let i = 0; i < 10; i++) {
    const v = V[i]!;
    const b = B(i);
    s.quadraticCurveTo(v.x, v.y, b.x, b.y);
    const na = A((i + 1) % 10);
    s.lineTo(na.x, na.y);
  }
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: 0.14,
    bevelEnabled: true,
    bevelThickness: 0.075,
    bevelSize: 0.06,
    bevelSegments: 4,
    curveSegments: 8,
  });
  geo.translate(0, 0, -0.07);
  return geo;
}

/**
 * GPU spiral inhale: N motes riding three spiral arms toward the eye (analytic in TSL: the radius
 * shrinks and the angular speed grows as they fall in), plus a matching pastel "galaxy" disc whose
 * glowing arms follow exactly the same curves. Everything lives in `root`'s local XY plane and swirls
 * counter-clockwise around +z (the same way the star spins).
 */
const ARMS = 3;
const ARM_R = 2.6;
function makeVortex(fx: FxScope, palette: readonly string[], disc: { outer: string; mid: string; inner: string }, n: number) {
  const A = new Float32Array(n * 4); // r0, a0, phase, rate
  const B = new Float32Array(n * 4); // rgb, size
  const C = new Float32Array(n * 4); // zOff, isStar, seed, -
  const c = new THREE.Color();
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.6;
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const onArm = Math.random() < 0.72;
    A[o] = onArm ? ARM_R + Math.random() * 0.35 : 0.9 + Math.random() * 2.1;
    A[o + 1] = onArm ? (((Math.random() * ARMS) | 0) * Math.PI * 2) / ARMS + gauss() * 0.34 : Math.random() * Math.PI * 2;
    A[o + 2] = Math.random();
    A[o + 3] = 0.7 + Math.random() * 0.35;
    c.set(palette[(Math.random() * palette.length) | 0]!);
    B[o] = c.r;
    B[o + 1] = c.g;
    B[o + 2] = c.b;
    B[o + 3] = 0.018 + Math.random() * 0.035;
    // a few motes swirl in front of the slab (depth layering); they dive back as they fall in
    const front = Math.random() < 0.07;
    C[o] = front ? 0.8 + Math.random() * 0.3 : (Math.random() - 0.5) * 0.12;
    C[o + 1] = Math.random() < 0.22 ? 1 : 0;
    C[o + 2] = Math.random();
  }
  const mk = (arr: Float32Array) => instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(arr, 4), 'vec4');
  const a = mk(A);
  const b = mk(B);
  const d = mk(C);
  const vt = uniform(0);
  const amount = uniform(0);
  const rScale = uniform(1.5);
  const turns = uniform(0.36);
  const inten = uniform(2.0);
  const discInten = uniform(1.1);

  const TAU = 6.28318;
  /** arm twist accumulated after falling a fraction `pp` of the way in */
  const twist = (pp: THREE.Node<'float'>) => pp.add(pp.mul(pp).mul(1.3)).mul(turns.mul(TAU)).add(vt.mul(0.55));

  // ── motes
  const p = fract(a.z.add(vt.mul(a.w)));
  const inv = float(1).sub(p);
  const r = a.x.mul(rScale).mul(inv.pow(1.35)).add(0.03);
  const th = a.y.add(twist(p));
  const ct = cos(th);
  const st = sin(th);
  const pos = vec3(ct.mul(r), st.mul(r), d.x.mul(float(1).sub(p.mul(0.6))));
  const dr = a.x.mul(rScale).mul(inv.pow(0.35)).mul(-1.35);
  const dth = float(1).add(p.mul(2.6)).mul(turns.mul(TAU));
  const vx = ct.mul(dr).sub(st.mul(r).mul(dth));
  const vy = st.mul(dr).add(ct.mul(r).mul(dth));
  const vView = modelViewMatrix.mul(vec4(vx, vy, float(0), float(0))).xy;
  const streakRot = atan(vView.y, vView.x);
  const spinRot = d.z.mul(6.28).add(vt.mul(4.0));

  const mat = fx.track(
    new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  const isStar = d.y;
  const size = b.w.mul(float(1.25).sub(p.mul(0.75)));
  mat.positionNode = pos;
  mat.rotationNode = mix(streakRot, spinRot, isStar);
  mat.scaleNode = vec2(size.mul(mix(float(4.4), float(2.6), isStar)), size.mul(mix(float(1), float(2.6), isStar)));
  const q = uv().sub(0.5);
  const dl = length(q);
  const dotM = smoothstep(0.5, 0.0, dl).pow(1.5);
  const cross = min(abs(q.x), abs(q.y));
  const starM = smoothstep(0.07, 0.0, cross).mul(smoothstep(0.5, 0.0, dl)).add(smoothstep(0.15, 0.0, dl)).min(1.0);
  const mask = mix(dotM, starM, isStar);
  const fade = smoothstep(0.0, 0.12, p).mul(float(1).sub(smoothstep(0.84, 1.0, p)));
  // front motes fade before they reach the slab face and vanish when the vortex collapses (no blob on the portrait)
  const isFront = smoothstep(0.3, 0.4, d.x);
  const frontFade = mix(float(1), smoothstep(0.2, 0.65, rScale).mul(smoothstep(0.35, 0.85, r)), isFront);
  mat.colorNode = b.xyz.mul(inten).mul(p.mul(1.2).add(0.7));
  mat.opacityNode = mask.mul(fade).mul(frontFade).mul(amount);
  const sprite = new THREE.Sprite(mat);
  // Sprites share one global quad: give ours a private copy so fx.add/remove can dispose it safely.
  sprite.geometry = fx.track(sprite.geometry.clone());
  sprite.count = n;
  sprite.frustumCulled = false;
  sprite.renderOrder = 22;
  sprite.position.z = MOTE_Z;

  // ── galaxy disc (same arm curves, inverted from the radius)
  const dMat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  const P = positionLocal.xy;
  const rn = length(P).div(rScale.mul(ARM_R + 0.18));
  const pd = float(1).sub(rn.max(0.0001).pow(1 / 1.35)).max(0.0);
  const phi = atan(P.y, P.x).sub(twist(pd));
  const arm = cos(phi.mul(ARMS)).mul(0.5).add(0.5);
  const armCore = arm.pow(6.0);
  const armSoft = arm.pow(1.6).mul(0.22);
  const radial = smoothstep(1.0, 0.6, rn).mul(smoothstep(0.02, 0.2, rn));
  const tint = mix(mix(color(disc.outer), color(disc.mid), smoothstep(0.0, 0.45, pd)), color(disc.inner), smoothstep(0.5, 0.95, pd));
  dMat.colorNode = tint.mul(discInten).mul(pd.mul(0.9).add(0.5));
  dMat.opacityNode = armCore.add(armSoft).mul(radial).mul(amount).mul(0.55);
  const discMesh = new THREE.Mesh(new THREE.CircleGeometry(ARM_R * 1.7, 128), dMat);
  discMesh.position.z = DISC_Z;
  discMesh.renderOrder = 3;
  discMesh.frustumCulled = false;

  const root = new THREE.Group();
  root.name = 'warp-vortex';
  root.add(discMesh, sprite);
  return { root, vt, amount, rScale, turns, inten, discInten };
}

/**
 * Maxim Tomato: a glossy toy tomato (slightly squat sphere) with the white "M" drawn analytically on its
 * front (+z) as four stroke segments, a cartoon glint, a pink fresnel rim and a cupped green star calyx.
 * Self-lit enough to read in the darkened vault. `root` handles position / roll / scale.
 */
const TOM_R = 0.17;
function makeTomato(fx: FxScope, rimHex: string) {
  const red = uniform(new THREE.Color('#E8232E'));
  const milk = uniform(new THREE.Color(MILK));
  const rim = uniform(new THREE.Color(rimHex));
  const green = uniform(new THREE.Color('#46C24F'));

  const geo = new THREE.SphereGeometry(TOM_R, 32, 22);
  geo.scale(1, 0.86, 1);
  const tp = positionLocal.xy.div(TOM_R);
  const seg = (ax: number, ay: number, bx: number, by: number) => {
    const bax = bx - ax;
    const bay = by - ay;
    const pa = tp.sub(vec2(ax, ay));
    const h = clamp(dot(pa, vec2(bax, bay)).div(bax * bax + bay * bay), 0, 1);
    return length(pa.sub(vec2(bax, bay).mul(h)));
  };
  const mDist = min(min(seg(-0.42, -0.3, -0.42, 0.34), seg(-0.42, 0.34, 0, -0.04)), min(seg(0, -0.04, 0.42, 0.34), seg(0.42, 0.34, 0.42, -0.3)));
  const front = smoothstep(0.05, 0.4, positionLocal.z.div(TOM_R));
  const mMask = smoothstep(0.1, 0.065, mDist).mul(front);
  const glint = smoothstep(0.26, 0.0, length(tp.sub(vec2(-0.4, 0.46)))).mul(front);
  const nv = abs(dot(normalView, positionViewDirection));
  const mat = fx.track(new THREE.MeshPhysicalNodeMaterial({ roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 }));
  mat.colorNode = mix(red, milk, mMask);
  mat.emissiveNode = red
    .mul(nv.mul(0.42).add(0.2))
    .add(milk.mul(mMask.mul(1.05).add(glint.mul(0.9))))
    .add(rim.mul(float(1).sub(nv).pow(2.5).mul(0.55)));
  const ball = new THREE.Mesh(geo, mat);

  // cupped five-point calyx + stem (unlit cartoon green)
  const leafMat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide }));
  leafMat.colorNode = green;
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 === 0 ? 0.1 : 0.036;
    if (i === 0) shape.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else shape.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const leafGeo = new THREE.ShapeGeometry(shape);
  leafGeo.rotateX(-Math.PI / 2);
  const lp = leafGeo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < lp.count; i++) {
    const d2 = lp.getX(i) ** 2 + lp.getZ(i) ** 2;
    lp.setY(i, TOM_R * 0.86 - 0.004 - d2 * 2.6); // tips droop over the shoulders
  }
  const leaf = new THREE.Mesh(leafGeo, leafMat);
  const stemGeo = new THREE.CylinderGeometry(0.012, 0.016, 0.06, 6);
  stemGeo.translate(0, TOM_R * 0.86 + 0.022, 0);
  const stem = new THREE.Mesh(stemGeo, leafMat);

  const body = new THREE.Group();
  body.rotation.x = 0.32; // show the calyx to the camera, the "M" still faces it
  body.add(ball, leaf, stem);
  for (const m of [ball, leaf, stem]) {
    m.frustumCulled = false;
    m.renderOrder = 6;
  }
  const root = new THREE.Group();
  root.name = 'maxim-tomato';
  root.add(body);
  root.scale.setScalar(0.001);
  return root;
}

const warpStarSingularity: CinematicDef = {
  id: 'warp-star-singularity',
  title: 'SINGOLARITÀ STELLARE',
  subtitle: 'Kirby — rosa, rotondo, inarrestabile',
  owner: 'kirby',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors } = ctx;
    const g = slab.group;
    const PINK = colors.primaryHex;
    const ROSE = colors.secondaryHex;
    const PASTEL = [PINK, BUTTER, SKY, MILK] as const;
    const RY = rest.position.y;
    const RZ = rest.position.z;
    const RX = rest.rotation.x;
    const landY = (sy: number) => CONTACT_Y + FOOT * sy;

    /* ── where the star halo / vortex eye sits during beat 2 (world space, from the slab's beat-2 pose) */
    const haloW = new THREE.Vector3(...HALO).applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(rest.position.x, RY + V_LIFT, RZ),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(RX + V_TILT, V_YAW, 0)),
        new THREE.Vector3(1, 1, 1),
      ),
    );
    // the vortex faces the push-in camera, so its disc, motes and the star stay concentric on screen
    const vTilt = -Math.atan2(CAM_PUSH.position[1] - haloW.y, CAM_PUSH.position[2] - haloW.z);
    const moteW = new THREE.Vector3(0, -Math.sin(vTilt), Math.cos(vTilt)).multiplyScalar(MOTE_Z).add(haloW);

    /* ── the Warp Star ─────────────────────────────────────────────────────── */
    const geo = starGeometry(STAR_R, STAR_r);
    const sweepU = uniform(-2.0);
    const glowU = uniform(0.0);
    const starMat = fx.track(
      new THREE.MeshPhysicalNodeMaterial({ roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.14 }),
    );
    const rl = length(positionLocal.xy).div(STAR_R);
    const base = mix(color(STAR_IN), color(STAR_OUT), smoothstep(0.15, 1.05, rl));
    const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
    const band = smoothstep(0.12, 0.0, abs(positionLocal.x.mul(0.75).add(positionLocal.y.mul(0.66)).sub(sweepU)));
    starMat.colorNode = base;
    starMat.emissiveNode = base
      .mul(0.1)
      .add(color(PINK).mul(fres.mul(0.55).add(glowU)))
      .add(vec3(1, 0.97, 0.92).mul(band.mul(0.9)));
    const starMesh = new THREE.Mesh(geo, starMat);
    starMesh.castShadow = true;
    starMesh.renderOrder = 4;
    starMesh.frustumCulled = false;
    // pink rim glow: pure fresnel (no face floor) so the star body stays butter-yellow
    const halo = { intensity: uniform(1.5) };
    const haloMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    haloMat.colorNode = color(PINK).mul(halo.intensity);
    haloMat.opacityNode = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.6).mul(0.85);
    const haloMesh = new THREE.Mesh(geo, haloMat);
    haloMesh.scale.setScalar(1.07);
    haloMesh.renderOrder = 24;
    haloMesh.frustumCulled = false;
    const spinner = new THREE.Group();
    spinner.add(starMesh, haloMesh);
    const starRoot = new THREE.Group();
    starRoot.name = 'warp-star';
    starRoot.add(spinner);
    // Parked under the table (frustum culling off) so its pipelines — incl. the shadow-depth variant —
    // compile during the director's prelude; it is re-parented to the slab when the ride starts.
    starRoot.position.set(0, -20, 0);
    fx.add(starRoot);

    /* ── POP silhouette: a glowing copy of the star that bursts outward (also pre-warmed off-stage) ── */
    const ghostOp = uniform(0);
    const ghostMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
    );
    const gFace = abs(dot(normalView, positionViewDirection));
    // an outline, not a fill: the bevel rim glows pink→milk, the flat face stays clear (no white-out)
    ghostMat.colorNode = mix(color(PINK), color(MILK), gFace.pow(2.0)).mul(2.8);
    ghostMat.opacityNode = ghostOp.mul(float(1).sub(gFace).pow(1.3));
    const ghost = new THREE.Mesh(starGeometry(STAR_R, STAR_r), ghostMat);
    ghost.frustumCulled = false;
    ghost.renderOrder = 25;
    ghost.position.set(0, -20, 0);
    fx.add(ghost);

    /* ── the vortex (parked off-stage until beat 2) ───────────────────────── */
    const vortex = makeVortex(fx, [PINK, PINK, BUTTER, SKY, MILK], { outer: SKY, mid: PINK, inner: BUTTER }, 1100);
    const vState = { speed: 0.5, on: false };
    let unVortex: (() => void) | null = null;
    vortex.root.position.set(0, -20, 0);
    fx.add(vortex.root); // added now (invisible, amount 0) so its pipelines compile during the prelude

    /* ── the snack: a Maxim Tomato riding the vortex plane (child of the vortex, pre-warmed with it) ── */
    const tomato = fx.add(makeTomato(fx, PINK), vortex.root);
    const tom = { u: 0, pop: 0 };
    const TOM_A0 = -0.36; // lower right of the vortex rim, over P2's side of the table
    const TOM_R0 = 2.25;
    let unTom: (() => void) | null = null;
    /** Spiral in like the motes (counter-clockwise, tightening), staying between slab and star in depth. */
    const placeTomato = (t: number) => {
      const u = tom.u;
      const r = TOM_R0 * Math.pow(1 - u, 1.25) + 0.05;
      const th = TOM_A0 + (u + u * u * 1.3) * 0.5 * Math.PI * 2;
      tomato.position.set(Math.cos(th) * r, Math.sin(th) * r, 0.95 - 0.55 * u);
      tomato.scale.setScalar(Math.max(0.001, tom.pop * (1 - 0.7 * u * u)));
      // it wiggles while it resists the inhale, then tumbles in
      tomato.rotation.z = (th - TOM_A0) * 0.8 + Math.sin(t * 38) * 0.22 * (1 - u) ** 3;
    };

    /* ── the rainbow trails follow an anchor that copies the star's world pose until the first landing,
     *    then freezes there: the streak lands into the contact point instead of orbiting the twirl ── */
    const trailAnchor = fx.add(new THREE.Object3D());
    let unAnchor: (() => void) | null = null;

    /* ── placed slabs creep toward the pedestal during the inhale ─────────── */
    const creep = ctx.tableSlabs.map((s) => ({ s, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const c of creep) {
        c.s.group.position.copy(c.p0);
        c.s.group.rotation.copy(c.r0);
      }
    });

    const wp = new THREE.Vector3();
    const sparkle = (count: number, spread: number) => {
      starRoot.getWorldPosition(wp);
      fx.burst({
        count,
        at: wp,
        spread,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.9] },
        life: [0.45, 0.9],
        size: [0.08, 0.17],
        endScale: 0.2,
        color: PASTEL,
        gravity: 1.6,
        drag: 1.2,
        shape: 'star',
        spin: [-4, 4],
        intensity: [2, 3.2],
      });
    };

    const bounceFx = (s: number) => {
      const ground = new THREE.Vector3(0, CONTACT_Y + 0.01, RZ);
      for (const sx of [-1, 1]) {
        fx.burst({
          count: Math.round(5 + 14 * s),
          at: [sx * 0.56, CONTACT_Y + 0.05, RZ - 0.15],
          spread: 0.06,
          velocity: { dir: [sx * 0.55, 1, 0.25], cone: 0.75, speed: [0.8 + 1.6 * s, 1.4 + 3.4 * s] },
          life: [0.45, 0.8],
          size: [0.05, 0.13],
          endScale: 0.25,
          color: PASTEL,
          gravity: 5,
          drag: 1.3,
          shape: 'star',
          spin: [-7, 7],
          intensity: [2.2, 3.2],
        });
      }
      fx.burst({
        count: Math.round(4 + 10 * s),
        at: ground,
        ring: { radius: [0.5, 0.8] },
        velocity: { radial: [0.6, 1.6 * s + 0.6], dir: [0, 1, 0], cone: 0.4, speed: [0.1, 0.4] },
        life: [0.5, 0.9],
        size: [0.08, 0.16],
        endScale: 1.8,
        color: DUST,
        drag: 2.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.45,
      });
      fx.shockwave(ground, { color: PINK, radius: 0.9 + 1.2 * s, duration: 0.42, facing: 'y', intensity: 2 + s, thickness: 0.14 });
      fx.light([0, 0.5, RZ + 0.1], { color: PINK, intensity: 4 + 7 * s, duration: 0.32 });
      fx.shake(0.16 * s);
      fx.pedestalGlow(PINK, 1.2 + 1.8 * s, 0.1);
    };

    /* 0.00 — twinkle in the sky, warm-pink room, camera eases in to follow the arc */
    tl.call(() => {
      fx.burst({ count: 1, at: [-2.6, 2.55, -1.4], life: 0.3, size: 0.6, endScale: 0.1, color: MILK, shape: 'star', intensity: 4, spin: 2 });
      fx.burst({ count: 1, at: [-2.6, 2.55, -1.4], life: 0.26, size: 0.34, endScale: 0.2, color: PINK, shape: 'ring', intensity: 3 });
      fx.ambience(0.3, 0.5);
      fx.key({ color: '#FFD9E9', intensity: 0.8, angle: 0.32, duration: 0.4 });
      void fx.cameraTo(CAM_RIDE, { duration: 0.5, ease: 'power2.out' });
    }, [], 0);

    /* ── BEAT 1: the ride ─────────────────────────────────────────────────── */
    const T0 = 0.05;
    const C1 = 0.55;
    const stopTrails: ((fade?: number) => void)[] = [];
    reveal(ctx, tl, T0);
    tl.call(() => {
      g.add(starRoot); // re-parent the pre-warmed star under the slab: it rides along from here
      starRoot.position.set(0, RIDE_Y, RIDE_Z);
      fx.sfx(character.vfx.sfxKey || 'mythic_star', { volume: 1 });
      // registered before the trails' own hooks, so the anchor is synced before they sample it
      unAnchor = fx.onUpdate(() => {
        starRoot.updateWorldMatrix(true, false);
        starRoot.matrixWorld.decompose(trailAnchor.position, trailAnchor.quaternion, trailAnchor.scale);
      });
      stopTrails.push(
        fx.trail(trailAnchor, { color: PINK, width: 0.11, length: 34, intensity: 1.8, offset: [-0.2, 0.22, 0] }),
        fx.trail(trailAnchor, { color: BUTTER, width: 0.11, length: 34, intensity: 1.6, offset: [-0.2, 0, 0] }),
        fx.trail(trailAnchor, { color: SKY, width: 0.11, length: 34, intensity: 1.6, offset: [-0.2, -0.22, 0] }),
      );
    }, [], T0);
    tl.fromTo(g.position, { x: -5.6 }, { x: rest.position.x, duration: C1 - T0, ease: 'power1.out', immediateRender: false }, T0);
    tl.fromTo(g.position, { z: -1.7 }, { z: RZ, duration: C1 - T0, ease: 'sine.out', immediateRender: false }, T0);
    tl.fromTo(g.position, { y: 2.05 }, { y: 2.72, duration: 0.23, ease: 'power1.out', immediateRender: false }, T0);
    tl.to(g.position, { y: landY(1.08), duration: C1 - T0 - 0.23, ease: 'power2.in' }, T0 + 0.23);
    tl.fromTo(g.rotation, { y: 0.5, z: 0.42 }, { y: YAW, z: -0.22, duration: 0.36, ease: 'sine.inOut', immediateRender: false }, T0);
    tl.to(g.rotation, { z: 0, duration: C1 - T0 - 0.36, ease: 'power2.out' }, T0 + 0.36);
    tl.to(g.scale, { x: 0.93, y: 1.08, z: 0.93, duration: C1 - T0 - 0.23, ease: 'power2.in' }, T0 + 0.23);
    tl.fromTo(sweepU, { value: -1.4 }, { value: 1.4, duration: 0.4, ease: 'power1.inOut', immediateRender: false }, 0.12);
    // the Warp Star's wake: tumbling pastel stars shed from its tail, a bigger milk twinkle every 4th puff
    let wakeN = 0;
    const wake = () => {
      starRoot.getWorldPosition(wp);
      wp.x -= 0.42;
      fx.burst({
        count: 3,
        at: wp,
        spread: 0.2,
        velocity: { dir: [-1, 0.32, -0.2], cone: 0.6, speed: [0.4, 1.4] },
        life: [0.45, 0.85],
        size: [0.07, 0.16],
        endScale: 0.15,
        color: PASTEL,
        gravity: 0.7,
        drag: 1.5,
        shape: 'star',
        spin: [-6, 6],
        intensity: [2, 3.2],
      });
      if (++wakeN % 4 === 0)
        fx.burst({ count: 1, at: wp, velocity: { dir: [-1, 0.5, 0], cone: 0.3, speed: 0.5 }, life: 0.5, size: 0.3, endScale: 0.1, color: MILK, drag: 1, shape: 'star', spin: 3, intensity: 3.4 });
    };
    for (let t = 0.09; t < C1; t += 0.034) tl.call(wake, [], t);

    /* squash with the contact point pinned to the pedestal */
    const squashAt = (t: number, sy: number, sx: number, dur: number) => {
      tl.to(g.scale, { x: sx, y: sy, z: sx, duration: dur, ease: 'power2.out' }, t);
      tl.to(g.position, { y: landY(sy), duration: dur, ease: 'power2.out' }, t);
    };
    const hop = (t: number, lift: number, up: number, down: number, stretch: number) => {
      tl.to(g.scale, { x: 1 - stretch * 0.7, y: 1 + stretch, z: 1 - stretch * 0.7, duration: up * 0.45, ease: 'power2.out' }, t);
      tl.to(g.scale, { x: 1, y: 1, z: 1, duration: up * 0.55, ease: 'sine.out' }, t + up * 0.45);
      tl.to(g.position, { y: landY(1) + lift, duration: up, ease: 'power2.out' }, t);
      tl.to(g.position, { y: landY(1), duration: down, ease: 'power2.in' }, t + up);
    };

    // contact 1 — big BOING, the whole table hops; the rainbow streak lands into the contact point
    squashAt(C1, 0.72, 1.24, 0.05);
    tl.call(() => {
      unAnchor?.();
      unAnchor = null;
      for (const s of stopTrails) s(0.24);
      bounceFx(1);
      fx.hitStop(0.05, 0.1);
      fx.sfx('vfx_halftone', { volume: 1, rate: 0.9 });
      for (const c of creep) {
        const dist = Math.abs(c.p0.x);
        fx.jolt(c.s.group, { height: 0.06 + Math.random() * 0.05, tilt: 0.07, duration: 0.42, delay: 0.015 + dist * 0.012 });
      }
      for (let i = 0; i < 3; i++) sparkle(1, 0.1);
    }, [], C1);
    const H1 = C1 + 0.05;
    hop(H1, 0.42, 0.14, 0.15, 0.1);
    tl.fromTo(g.rotation, { y: YAW - Math.PI * 2 }, { y: YAW, duration: 0.29, ease: 'power1.inOut', immediateRender: false }, H1);
    // contact 2
    const C2 = H1 + 0.29;
    squashAt(C2, 0.84, 1.13, 0.04);
    tl.call(() => {
      bounceFx(0.55);
      fx.sfx('vfx_halftone', { volume: 0.7, rate: 1.22 });
    }, [], C2);
    const H2 = C2 + 0.04;
    hop(H2, 0.2, 0.08, 0.08, 0.05);
    // contact 3 — tiny boop + jelly wobble
    const C3 = H2 + 0.16;
    squashAt(C3, 0.92, 1.06, 0.035);
    tl.call(() => bounceFx(0.25), [], C3);
    tl.to(g.scale, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'elastic.out(1.3, 0.3)' }, C3 + 0.035);
    tl.to(g.position, { y: landY(1), duration: 0.2, ease: 'elastic.out(1.3, 0.3)' }, C3 + 0.035);
    // "POYO!" — Kirby's head tilt + a comic fan of three pastel stars; the chirp completes the boing-boing triad
    tl.to(slab.body.rotation, { z: 0.12, duration: 0.09, ease: 'power2.out' }, C3 + 0.03);
    tl.to(slab.body.rotation, { z: 0, duration: 0.26, ease: 'back.out(2.4)' }, C3 + 0.12);
    tl.call(() => {
      fx.sfx('vfx_halftone', { volume: 0.55, rate: 1.55 });
      const top = slabPoint(ctx, 0.34, 0.96, 0.12, new THREE.Vector3());
      const fan = [PINK, BUTTER, SKY] as const;
      for (let i = 0; i < 3; i++) {
        const a = 0.5 + i * 0.44;
        fx.burst({
          count: 1,
          at: top,
          velocity: { dir: [Math.cos(a), Math.sin(a), 0.1], cone: 0.05, speed: 1.6 },
          life: 0.34,
          size: 0.15,
          endScale: 0.2,
          color: fan[i]!,
          drag: 3.2,
          shape: 'star',
          spin: 4,
          intensity: 3,
        });
      }
      fx.burst({ count: 1, at: top, life: 0.22, size: 0.28, endScale: 1.5, color: MILK, shape: 'ring', intensity: 2.2 });
    }, [], C3 + 0.02);

    /* ── BEAT 2: the star slips out, swells behind the slab and inhales ───── */
    const S0 = C3 + 0.12; // ≈1.24
    const V0 = S0 + 0.06;
    const POP = 2.02;
    const SPIN_END = POP - 0.12;
    const TURN = Math.PI * 4; // counter-clockwise like the vortex, and it ends point-up
    tl.to(starRoot.position, { x: HALO[0], y: HALO[1], z: HALO[2], duration: 0.36, ease: 'back.out(1.4)' }, S0);
    tl.to(starRoot.scale, { x: 1.56, y: 1.56, z: 1.4, duration: 0.26, ease: 'back.out(1.8)' }, S0);
    tl.to(g.position, { y: RY + V_LIFT, duration: 0.3, ease: 'power2.inOut' }, C3 + 0.24);
    // a hair of forward tilt + yaw while the vortex tugs at it (also keeps the glass glare-free)
    tl.to(g.rotation, { x: RX + V_TILT, y: V_YAW, duration: 0.3, ease: 'power2.inOut' }, C3 + 0.24);
    tl.to(spinner.rotation, { z: TURN, duration: SPIN_END - S0, ease: 'power2.in' }, S0);
    // ...and it snaps to a stop with a little recoil wobble
    tl.fromTo(spinner.rotation, { z: TURN + 0.22 }, { z: TURN, duration: 0.12, ease: 'elastic.out(1.2, 0.35)', immediateRender: false }, SPIN_END);
    tl.to(glowU, { value: 0.24, duration: POP - S0, ease: 'power2.in' }, S0);
    tl.to(halo.intensity, { value: 2.6, duration: POP - S0, ease: 'power2.in' }, S0);
    tl.call(() => {
      void fx.cameraTo(CAM_VORTEX, { duration: 0.42, ease: 'power2.inOut' });
      fx.sfx('mythic_portal', { volume: 0.85 });
      fx.key({ color: '#FFCFE3', intensity: 0.5, duration: 0.5 });
      fx.ambience(0.08, 0.6);
      fx.post('saturation', 1.2, 0.5);
    }, [], S0);

    tl.call(() => {
      vortex.root.position.copy(haloW);
      vortex.root.rotation.set(vTilt, 0, 0);
      vState.on = true;
      unVortex = fx.onUpdate((dt) => {
        if (vState.on) vortex.vt.value += dt * vState.speed;
      });
      fx.light([haloW.x, haloW.y + 0.1, haloW.z - 0.45], { color: PINK, intensity: 18, attack: 0.5, duration: 0.6 });
      placeTomato(0);
      unTom = fx.onUpdate((_dt, t) => placeTomato(t));
    }, [], V0);

    // the Maxim Tomato pops up at the rim (pickup bling), resists for a beat, then gets hoovered in
    tl.to(tom, { pop: 1, duration: 0.16, ease: 'back.out(3)' }, V0 + 0.02);
    tl.call(() => {
      vortex.root.updateWorldMatrix(true, false);
      wp.set(Math.cos(TOM_A0) * (TOM_R0 + 0.05), Math.sin(TOM_A0) * (TOM_R0 + 0.05), 0.95).applyMatrix4(vortex.root.matrixWorld);
      fx.burst({ count: 1, at: wp, life: 0.26, size: 0.42, endScale: 1.6, color: MILK, shape: 'ring', intensity: 2.4 });
      fx.burst({
        count: 7,
        at: wp,
        spread: 0.08,
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: [0.6, 1.5] },
        life: [0.3, 0.5],
        size: [0.05, 0.1],
        color: [MILK, BUTTER, PINK],
        drag: 2.4,
        shape: 'star',
        spin: [-5, 5],
        intensity: [2.4, 3.2],
      });
      fx.sfx('mythic_coin', { volume: 0.3, rate: 1.35 });
    }, [], V0 + 0.03);
    const GULP = POP - 0.17;
    tl.to(tom, { u: 1, duration: GULP - (V0 + 0.16), ease: 'power2.in' }, V0 + 0.16);
    tl.call(() => {
      unTom?.();
      unTom = null;
      fx.remove(tomato);
    }, [], GULP);
    tl.to(vortex.amount, { value: 1, duration: 0.3, ease: 'power2.out' }, V0);
    tl.to(vortex.rScale, { value: 1, duration: 0.45, ease: 'power2.out' }, V0);
    tl.to(vState, { speed: 1.9, duration: POP - V0 - 0.1, ease: 'power2.in' }, V0);
    tl.to(vortex.turns, { value: 0.56, duration: POP - V0, ease: 'power1.in' }, V0);

    // inhale speed-lines + travertine dust and pastel streaks dragged across the table toward the pedestal
    for (let t = V0 + 0.05; t < POP - 0.1; t += 0.07) {
      tl.call(() => {
        fx.burst({
          count: 14,
          at: moteW,
          ring: { radius: [2.3, 3.4], axis: 'z' },
          velocity: { radial: [-7.5, -5.5] },
          life: [0.2, 0.28],
          size: [0.025, 0.045],
          color: [MILK, PINK, BUTTER],
          shape: 'spark',
          stretch: 0.07,
          intensity: 2.4,
        });
      }, [], t);
    }
    for (const t of [V0 + 0.04, V0 + 0.22, V0 + 0.4]) {
      tl.call(() => {
        fx.burst({
          count: 30,
          at: [0, 0.08, RZ],
          ring: { radius: [1.5, 3.6] },
          velocity: { radial: [-3.4, -2.4], swirl: [1.2, 2.2], dir: [0, 1, 0], cone: 0.2, speed: [0.2, 0.6] },
          life: [0.55, 0.8],
          size: [0.12, 0.22],
          endScale: 0.45,
          color: DUST,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.85,
        });
        fx.burst({
          count: 16,
          at: [0, 0.06, RZ],
          ring: { radius: [1.6, 3.4] },
          velocity: { radial: [-3.2, -2.2], swirl: [0.8, 1.6], dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.9] },
          life: [0.5, 0.75],
          size: [0.03, 0.06],
          color: DUST,
          gravity: -0.4,
          shape: 'shard',
          spin: [-10, 10],
          blend: 'alpha',
          intensity: 1.1,
        });
        // additive pastel streaks skimming the basalt toward the pedestal
        fx.burst({
          count: 12,
          at: [0, 0.035, RZ],
          ring: { radius: [1.8, 3.6] },
          velocity: { radial: [-5.6, -4.0], swirl: [0.6, 1.3] },
          life: [0.28, 0.42],
          size: [0.022, 0.038],
          color: [MILK, PINK, BUTTER, SKY],
          drag: 0.6,
          shape: 'spark',
          stretch: 0.09,
          intensity: 2.3,
        });
        fx.burst({
          count: 22,
          at: [0, 0.1, RZ],
          ring: { radius: [1.3, 3.0] },
          velocity: { radial: [-2.6, -1.8], dir: [0, 1, 0], cone: 0.1, speed: [1.2, 2.2] },
          life: [0.5, 0.75],
          size: [0.025, 0.05],
          color: PASTEL,
          shape: 'dot',
          intensity: 2.2,
        });
      }, [], t);
    }
    // placed slabs creep toward the pedestal (restored exactly at the pop / on dispose)
    for (const c of creep) {
      const sx = Math.sign(c.p0.x) || 1;
      tl.to(c.s.group.position, { x: c.p0.x - sx * 0.2, duration: POP - 0.06 - (V0 + 0.1), ease: 'power2.in' }, V0 + 0.1);
      tl.to(c.s.group.rotation, { z: c.r0.z + sx * 0.06, duration: POP - 0.06 - (V0 + 0.1), ease: 'power2.in' }, V0 + 0.1);
    }

    // three gulps: the star puffs its cheeks (wider than tall); the last one swallows the tomato
    tl.to(starRoot.scale, { x: 1.68, y: 1.6, z: 1.45, duration: 0.12, ease: 'back.out(3)' }, V0 + 0.23);
    tl.to(starRoot.scale, { x: 1.78, y: 1.66, z: 1.5, duration: 0.12, ease: 'back.out(3)' }, V0 + 0.39);
    tl.to(starRoot.scale, { x: 1.94, y: 1.74, z: 1.52, duration: 0.14, ease: 'back.out(2.5)' }, GULP);
    tl.call(() => {
      fx.tween(sweepU, { value: 1.6, duration: 0.25, ease: 'power1.inOut', startAt: { value: -1.6 } });
      void fx.cameraTo(CAM_PUSH, { duration: 0.5, ease: 'sine.in' });
    }, [], V0 + 0.3);
    rattle(ctx, tl, V0 + 0.32, 0.012, 0.34, 10);
    // final gulp: the whole disc collapses into the star, then a beat of trembling stillness
    tl.to(vortex.rScale, { value: 0.05, duration: 0.2, ease: 'power3.in' }, POP - 0.24);
    tl.to(starRoot.position, { x: '+=0.03', duration: 0.02, ease: 'none', yoyo: true, repeat: 3 }, POP - 0.1);
    // freeze-frame on the swollen star, right before it bursts
    tl.call(() => fx.hitStop(0.09, 0.05), [], POP - 0.05);

    /* ── BEAT 3: POP! ─────────────────────────────────────────────────────── */
    tl.call(() => {
      starRoot.getWorldPosition(wp);
      const c = wp.clone();
      const rotZ = spinner.rotation.z;
      // the star bursts outward as a glowing silhouette: visible from the very first frame of the pop
      spinner.updateWorldMatrix(true, false);
      spinner.matrixWorld.decompose(ghost.position, ghost.quaternion, ghost.scale);
      ghostOp.value = 1;
      fx.tween(ghost.scale, { x: ghost.scale.x * 1.9, y: ghost.scale.y * 1.9, z: ghost.scale.z * 1.1, duration: 0.3, ease: 'expo.out' });
      fx.tween(ghostOp, { value: 0, duration: 0.26, ease: 'power1.in', onComplete: () => fx.remove(ghost) });
      fx.remove(starRoot);
      vState.on = false;
      unVortex?.();
      fx.remove(vortex.root);
      for (const k of creep) {
        k.s.group.position.copy(k.p0);
        k.s.group.rotation.copy(k.r0);
      }
      fx.sfx('vfx_halftone', { volume: 1, rate: 0.72 });
      fx.sfx(character.vfx.sfxKey || 'mythic_star', { volume: 0.55, rate: 1.18 });
      fx.flash('#FFE3F1', 0.14, 0.12);
      fx.shockwave(c, { color: PINK, radius: 3.4, duration: 0.5, facing: 'camera', intensity: 3, thickness: 0.07 });
      fx.shockwave(c, { color: BUTTER, radius: 2.4, duration: 0.45, facing: 'camera', intensity: 2.6, thickness: 0.05, delay: 0.05 });
      fx.shockwave([0, CONTACT_Y + 0.01, RZ], { color: PINK, radius: 3.2, duration: 0.55, facing: 'y', intensity: 2.6, thickness: 0.1 });
      fx.burst({
        count: 130,
        at: moteW,
        ring: { radius: [0.35, 1.15], axis: 'z' },
        velocity: { radial: [2.6, 6.8], dir: [0, 0, 1], cone: 0.6, speed: [0.2, 1.2] },
        life: [0.6, 1.1],
        size: [0.09, 0.22],
        endScale: 0.25,
        color: PASTEL,
        gravity: 2.6,
        drag: 1.7,
        shape: 'star',
        spin: [-6, 6],
        intensity: [2.2, 3.2],
      });
      fx.burst({
        count: 70,
        at: moteW,
        spread: 0.2,
        velocity: { radial: [5, 11] },
        life: [0.25, 0.5],
        size: [0.02, 0.04],
        color: [MILK, PINK, ROSE],
        drag: 3,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.6,
        intensity: 3,
      });
      // five big "spit stars" fly out from the star's arm tips
      for (let i = 0; i < 5; i++) {
        const a = Math.PI / 2 + rotZ + (i * Math.PI * 2) / 5;
        fx.burst({
          count: 1,
          at: [c.x + Math.cos(a) * 1.45, c.y + Math.sin(a) * 1.35, c.z + 0.35],
          velocity: { dir: [Math.cos(a), Math.sin(a), 0.12], cone: 0.04, speed: 5.5 },
          life: 0.85,
          size: 0.5,
          endScale: 0.3,
          color: i % 2 ? BUTTER : PINK,
          drag: 1.7,
          gravity: 1.8,
          shape: 'star',
          spin: 5,
          intensity: 3.2,
        });
      }
      fx.light(c, { color: PINK, intensity: 24, duration: 0.5 });
      fx.shake(0.32);
      fx.fov(7);
      fx.haze(PINK, 0.5, 1.0);
      fx.pedestalKick(10, 1.0);
      fx.pedestalGlow(PINK, 4, 0.08);
      fx.ambience(0.35, 0.3);
      fx.key({ color: '#FFE2EE', intensity: 0.95, duration: 0.25 });
      fx.post('saturation', 1.05, 0.4);
      for (const k of creep) {
        const dist = Math.abs(k.p0.x);
        fx.jolt(k.s.group, { height: 0.09 + Math.random() * 0.06, tilt: 0.09, duration: 0.45, delay: 0.01 + dist * 0.014 });
      }
      void fx.cameraTo(CAM_END, { duration: 0.6, ease: 'power3.out' });
    }, [], POP);

    // the freed slab drops into its hover with a soft bob
    tl.to(g.position, { y: RY, duration: 0.32, ease: 'back.out(2.2)' }, POP + 0.03);
    tl.to(g.rotation, { x: RX, y: 0, duration: 0.32, ease: 'back.out(1.6)' }, POP + 0.03);
    squash(ctx, tl, POP + 0.1, 0.09, 0.32);
    tl.call(() => slab.sweep(0.42, 1.3), [], POP + 0.06);
    tl.call(() => {
      slab.pulse(1.8, 0.5);
      // a halo of tiny stars spawned OUTSIDE the slab silhouette and drifting away: the portrait stays clean
      fx.burst({
        count: 26,
        at: [0, RY + 0.1, RZ + 0.1],
        ring: { radius: [1.02, 1.7], axis: 'z' },
        velocity: { radial: [0.2, 0.55], dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.25] },
        life: [0.6, 1.0],
        size: [0.04, 0.09],
        color: PASTEL,
        gravity: 0.5,
        drag: 1,
        shape: 'star',
        spin: [-3, 3],
        intensity: [1.8, 2.6],
      });
    }, [], POP + 0.14);
    tl.call(() => {
      for (const [x, y] of [
        [-0.5, 0.8],
        [0.5, -0.8],
      ] as const) {
        fx.burst({ count: 1, at: slabPoint(ctx, x, y, 0.1, new THREE.Vector3()), life: 0.36, size: 0.32, endScale: 0.15, color: MILK, shape: 'star', intensity: 3.2, spin: 2 });
      }
    }, [], POP + 0.24);

    settle(ctx, tl, POP + 0.36, 0.17);
  },
};

export default warpStarSingularity;
