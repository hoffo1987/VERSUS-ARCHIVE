import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  clamp,
  dot,
  exp,
  float,
  floor,
  fract,
  instancedBufferAttribute,
  length,
  luminance,
  max,
  min,
  mix,
  mx_noise_float,
  normalGeometry,
  normalView,
  positionLocal,
  sin,
  smoothstep,
  sqrt,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, mixHex } from '../choreo';
import { cutscene, orbit, SHOT } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  WEIRDMAGEDDON — Bill Cipher (Gravity Falls)                         ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.95  «MINDSCAPE»  Low over P2's row, creeping in. The vault drains to GREY and time stops, exactly
 *                like the Mindscape of "Dreamscaperers": dust motes hang frozen in the air. In the dark around the
 *                pedestal, one after another, EYE-BATS (the winged eyeballs of Weirdmageddon) flap awake and open
 *                their lids — every single eye stares at the lens. An end-credits cryptogram wipes in at the top:
 *                «YROO RH DZGXSRMT» (Atbash for BILL IS WATCHING).
 *                SFX: mythic_timestop (slowed: the freeze), vfx_shadow breath, dry ui_hover blinks.
 *  S2 0.95–1.85  «L'OCCHIO»  Hard cut: worm's-eye under the pedestal. BILL HIMSELF corkscrews up out of the
 *                pedestal in full 3D — yellow brick triangle, floating top hat, bow tie, noodle arms and legs, a
 *                glory of rays — still grey in the grey world, his single eye shut. The EYE SNAPS OPEN: one frame
 *                of negative with a stutter, and the colour floods back into the world with him. The slit pupil
 *                darts to P1, to P2 (a pink zap hits the table each time). The eye-bats start to orbit him.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.85–2.85  «WEIRDMAGEDDON»  Hard cut to a wide, high shot of the whole vault. SPEED RAMP as the air above
 *                the table CRACKS: the rift of Weirdmageddon tears open (TSL: zig-zag tear, a shattered-sky crack
 *                network, a psychedelic magenta / yellow / teal checker-swirl dimension inside). Out of it looms
 *                GIANT BILL — the portrait keyed to its triangle, hat and noodle limbs (custom shader: yellow / ink
 *                chroma key + triangle mask + a pink neon rim), torn by glitch bands. The CIPHER WHEEL burns itself
 *                into the table around the pedestal with the ten zodiac signs (pine tree, shooting star, question
 *                mark, ice bag, llama, spectacles, stitched heart, six-fingered hand, Stan's crescent, Gideon's
 *                pentagram-eye), gold mini-pyramids join the orbit, pink pixels fizz up, every slab on the table
 *                floats off its slot. SFX: mythic_rumble + mythic_void, vfx_mech + synergy_link (the wheel).
 *  S4 2.85–3.50  «AFFARE FATTO?»  Medium three-quarter from P1's side: Bill reaches his hand straight at the lens
 *                and it bursts into BLUE FIRE — the deal handshake. Cut-in in Bill-yellow on the portrait's eye:
 *                «AFFARE FATTO?». SFX: vfx_flame (blue), card_whoosh.
 *  S5 3.50–4.04  «ROSSO»  Low hero angle, dutch, pushing in: Bill loses his temper — the ANGRY RED FORM: he swells,
 *                turns red, the eye narrows to a slit, the vault goes blood red, red manga focus lines, a red
 *                duotone cut-in on the eye. SPEED RAMP on the wind-up: he raises his hand… and SNAPS HIS FINGERS
 *                (mythic_snap + sfxKey mythic_glass, hit-stop): he folds edge-on into a point, the eye-bats, the
 *                pyramids and the wheel are sucked in, the rift slams shut, one frame of negative.
 *
 *  III · HERO FRAME
 *  S6 4.04–6.00  Hard cut on the snap to the low hero angle: the slab spins out of the vanishing point under a
 *                yellow / black hazard strobe, the table slabs clatter back into their slots. HERO FRAME + title at
 *                4.42, the camera rises to the mythic pose while the caption types Bill's sign-off:
 *                «Ricordate: la realtà è un'illusione. Comprate oro! Ciao!». One little pyramid missed the memo:
 *                parked by the slab's corner it looks left, right… and pops with a chime. settle 5.72 → 5.92.
 *
 *  Source nods: the Mindscape (grey world, frozen time) · eye-bats · the rift and the weirdness of Weirdmageddon ·
 *  the Cipher Wheel / zodiac (10 signs) · the deal handshake in blue fire · the angry red form · the finger snap ·
 *  the end-credits cryptograms (Atbash) · «Reality is an illusion, the universe is a hologram, buy gold, bye!» ·
 *  the top hat, bow tie and brick triangle.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V2U = THREE.UniformNode<'vec2', THREE.Vector2>;

/* ── palette ─────────────────────────────────────────────────────────────── */
const BILL = '#FFD834';
const YELLOW = '#FBC02D';
const BRICK = '#C98E0A';
const GOLD = '#F2B728';
const GOLD_HOT = '#FFE36A';
const INK = '#121012';
const CREAM = '#FFF6DC';
const PINK = '#FF3FA4';
const MAGENTA = '#D41B8C';
const TEAL = '#21D4C2';
const VIOLET = '#3A0F55';
const RED = '#FF2A1F';
const RED_DEEP = '#7A0608';
const BLUE_FIRE = '#3D8BFF';
const BLUE_HOT = '#BFE3FF';
const HOT = '#FFF8E6';
const SKIN = '#24102C';

/* ── beats (timeline seconds; the director adds its 0.45 s prelude before 0) ── */
const T_S2 = 0.95;
const T_RISE = 0.98;
const T_OPEN = 1.42;
const T_LOOK_L = 1.6;
const T_LOOK_R = 1.71;
const T_S3 = 1.85;
const T_RIFT = 1.9;
const T_GIANT = 2.08;
const T_WHEEL = 2.06;
const T_S4 = 2.85;
const T_FIRE = 2.98;
const T_S5 = 3.5;
const T_WIND = 3.86;
const T_SNAP = 4.02;
const T_S6 = 4.04;
const T_ROOM = 4.22;
const T_HERO = 4.42;
const T_PEEK = 4.95;
const T_POP = 5.15;
const T_SETTLE = 5.72;
const END = 6.0;

/** Yellow/black hazard strobe after the snap: [time, slab visible, flash strength]. */
const STROBE: readonly (readonly [number, boolean, number])[] = [
  [T_S6, true, 0.18],
  [T_S6 + 0.04, false, 0],
  [T_S6 + 0.075, true, 0.22],
  [T_S6 + 0.105, false, 0],
  [T_S6 + 0.14, true, 0.12],
];

/* ── Bill geometry (local units; the whole figure is scaled by BILL_S) ───── */
const SIDE = 1.5;
const TRI_H = (SIDE * Math.sqrt(3)) / 2;
const IN_R = SIDE / (2 * Math.sqrt(3));
const DEPTH = 0.16;
const BEVEL = 0.035;
const FRONT_Z = DEPTH / 2 + BEVEL;
const BILL_S = 0.84;
/** Bill floats this far above the slab's rest centre. */
const SIG_LIFT = 0.22;
const EYE_Y = 0.29;

/* ── glyph wheel ─────────────────────────────────────────────────────────── */
const WHEEL_R = 2.35;
const WHEEL_Y = 0.07;
const TAU = Math.PI * 2;

/* ── swarm ───────────────────────────────────────────────────────────────── */
const N_EYE = 11;
const N_PYR = 10;
const POP = 0.2;

/* ── rift & giant ────────────────────────────────────────────────────────── */
const RIFT_AT = new THREE.Vector3(0, 3.85, -3.9);
const GIANT_AT = new THREE.Vector3(0, 4.4, -3.55);
const GIANT_H = 5.4;

/**
 * Bill in public/assets/portraits/bill-cipher.webp (640 × 768, fractions from top-left): the eye at (410, 372) px,
 * the triangle apex / bottom-left / bottom-right corners, and the crop that holds the whole figure (hat to feet).
 */
const IMG_EYE: readonly [number, number] = [0.641, 0.485];
const TRI_A: readonly [number, number] = [0.706, 0.292];
const TRI_B: readonly [number, number] = [0.378, 0.703];
const TRI_C: readonly [number, number] = [0.92, 0.752];
const CROP = { u0: 0.33, u1: 1.0, top: 0.035, bottom: 0.885 };

const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);

/* ── tiny maths (allocation-free) ────────────────────────────────────────── */
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutBack = (t: number, s: number): number => 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2;
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

function additiveMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
}

/* ══════════════════════════════════════════════════════════════════════════
   BILL — brick triangle, eye with lashes, top hat, bow tie, noodle limbs
   ══════════════════════════════════════════════════════════════════════════ */
interface Limb {
  /** shoulder / hip pivot (rotation.y swings it towards the lens, rotation.z = absolute angle of the upper part) */
  root: THREE.Group;
  /** elbow / knee pivot (rotation.z relative to the upper part) */
  joint: THREE.Group;
  /** hand / foot */
  end: THREE.Object3D;
}

interface Bill {
  root: THREE.Group;
  bob: THREE.Group;
  glow: FU;
  anger: FU;
  lid: FU;
  look: V2U;
  slit: FU;
  charge: FU;
  iris: CU;
  rays: FU;
  spin: FU;
  rayCol: CU;
  rim: CU;
  armL: Limb;
  armR: Limb;
  legL: Limb;
  legR: Limb;
  hat: THREE.Group;
}

/** Ink material (hat, bow tie, limbs): flat black with a coloured fresnel rim so it reads in the dark. */
function inkMaterial(fx: FxScope, rim: CU): THREE.MeshBasicNodeMaterial {
  const m = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const fres = float(1).sub(abs(normalView.z)).pow(2.2);
  const top = dot(normalView, vec3(0.2, 0.8, 0.55)).max(0.0).pow(6.0).mul(0.35);
  m.colorNode = vec3(0.07, 0.062, 0.07).add(rim.mul(fres.mul(0.85).add(top)));
  return m;
}

function limbMesh(len: number, radius: number, mat: THREE.Material): THREE.Mesh {
  const g = new THREE.CylinderGeometry(radius, radius, len, 7, 1);
  g.rotateZ(-Math.PI / 2);
  g.translate(len / 2, 0, 0);
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  return m;
}

function makeLimb(mat: THREE.Material, at: readonly [number, number], l1: number, l2: number, endMesh: THREE.Mesh): Limb {
  const root = new THREE.Group();
  root.position.set(at[0], at[1], 0);
  root.add(limbMesh(l1, 0.024, mat));
  const joint = new THREE.Group();
  joint.position.set(l1, 0, 0);
  root.add(joint);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 6), mat);
  knob.frustumCulled = false;
  joint.add(knob);
  joint.add(limbMesh(l2, 0.022, mat));
  endMesh.position.set(l2, 0, 0);
  joint.add(endMesh);
  return { root, joint, end: endMesh };
}

/** Pose a limb: absolute angle of the upper part, absolute angle of the lower part (radians, in the figure's plane). */
function pose(l: Limb, upper: number, lower: number, yaw = 0): void {
  l.root.rotation.set(0, yaw, upper);
  l.joint.rotation.z = lower - upper;
}

function makeBill(fx: FxScope): Bill {
  const root = fx.add(new THREE.Group());
  const bob = new THREE.Group();
  root.add(bob);

  /* body: Bill yellow, three rows of bricks at the bottom, an ink outline; turns red when angry */
  const glow = uniform(0);
  const anger = uniform(0);
  const uBill = uniform(new THREE.Color(BILL));
  const uBrick = uniform(new THREE.Color(BRICK));
  const uRed = uniform(new THREE.Color(RED));
  const uRedDeep = uniform(new THREE.Color(RED_DEEP));
  const uInk = uniform(new THREE.Color(INK));
  const bodyMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  {
    const p = positionLocal.xy;
    const d = max(max(p.y.negate(), dot(p, vec2(0.866, 0.5))), dot(p, vec2(-0.866, 0.5))).div(IN_R);
    const outline = smoothstep(0.915, 0.94, d);
    // bricks: rows from the base up to y ≈ −0.17, staggered joints
    const yb = p.y.add(TRI_H / 3);
    const rowH = 0.088;
    const row = floor(yb.div(rowH));
    const fy = fract(yb.div(rowH));
    const inBricks = step(yb, rowH * 3.0);
    const hLine = smoothstep(0.1, 0.0, min(fy, float(1).sub(fy))).mul(step(0.5, row));
    const fxs = fract(p.x.div(0.23).add(row.mul(0.5)));
    const vLine = smoothstep(0.06, 0.0, min(fxs, float(1).sub(fxs)));
    const brick = max(hLine, vLine).mul(inBricks).mul(0.85);
    const shade = dot(normalView, vec3(0.25, 0.55, 0.8)).mul(0.25).add(0.85);
    const skin = mix(uBill, uRed, anger);
    const mortar = mix(uBrick, uRedDeep, anger);
    const albedo = mix(mix(skin, mortar, brick), uInk, outline);
    const lit = float(1).sub(outline);
    bodyMat.colorNode = albedo.mul(shade).add(skin.mul(glow.mul(lit)));
  }
  const shape = new THREE.Shape();
  shape.moveTo(0, (TRI_H * 2) / 3);
  shape.lineTo(-SIDE / 2, -TRI_H / 3);
  shape.lineTo(SIDE / 2, -TRI_H / 3);
  shape.closePath();
  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: DEPTH,
    bevelEnabled: true,
    bevelThickness: BEVEL,
    bevelSize: BEVEL,
    bevelSegments: 2,
    curveSegments: 1,
    steps: 1,
  });
  bodyGeo.translate(0, 0, -DEPTH / 2);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.frustumCulled = false;
  bob.add(body);

  /* the eye: lemon-shaped lids with three lashes above and below, a slit pupil that wanders, a wet glint */
  const lid = uniform(0);
  const look = uniform(new THREE.Vector2(0, 0));
  const slit = uniform(1);
  const charge = uniform(0);
  const iris = uniform(new THREE.Color(GOLD_HOT));
  const uCream = uniform(new THREE.Color(CREAM));
  const uWhite = uniform(new THREE.Color(HOT));
  const eyeMat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide }));
  {
    const q = uv().sub(0.5).mul(2.5);
    const x2 = q.x.mul(q.x);
    const prof = float(1).sub(x2).max(0.0);
    const hh = lid.mul(0.7).mul(prof.pow(0.85));
    const ay = abs(q.y);
    const inside = smoothstep(0.025, -0.025, ay.sub(hh)).mul(step(x2, 1.0));
    const rimW = prof.mul(0.08).add(0.03);
    const rim = smoothstep(rimW, rimW.mul(0.35), abs(ay.sub(hh))).mul(smoothstep(1.06, 0.9, abs(q.x)));
    // lashes: short strokes leaving the lid line, fanning outwards (|y| grows with |x|)
    const segs = [-0.5, 0, 0.5].map((lx) => {
      const e = lid.mul(0.7).mul(Math.pow(Math.max(0, 1 - lx * lx), 0.85));
      const ax = q.x.sub(lx);
      const t0 = ay.sub(e).sub(0.04);
      const along = clamp(t0.div(0.26), 0, 1);
      const dx = abs(ax.sub(along.mul(lx * 0.35)));
      return smoothstep(0.045, 0.022, dx).mul(step(0.0, t0)).mul(step(t0, 0.26));
    });
    const lash = max(max(segs[0]!, segs[1]!), segs[2]!);
    const pq = q.sub(look);
    const px = pq.x.div(slit.mul(0.12));
    const py = pq.y.div(0.52);
    const pr = px.mul(px).add(py.mul(py));
    const pupil = smoothstep(1.0, 0.8, pr).mul(inside);
    const irisM = smoothstep(2.9, 2.2, pr).mul(inside);
    const gl = smoothstep(0.08, 0.04, length(pq.sub(vec2(-0.12, 0.2)))).mul(inside);
    const c1 = mix(uCream, iris, irisM.mul(0.7));
    const c2 = mix(c1, uInk, pupil);
    const c3 = mix(c2, uInk, max(rim, lash));
    const boost = float(1).add(charge.mul(float(1).sub(pupil)).mul(float(1).sub(rim)).mul(2.2));
    eyeMat.colorNode = c3.mul(boost).add(uWhite.mul(gl.mul(1.6)));
    eyeMat.opacityNode = max(max(inside, rim), lash).min(1.0);
  }
  const eye = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.64), eyeMat);
  eye.position.set(0, EYE_Y, FRONT_Z + 0.006);
  eye.renderOrder = 23;
  eye.frustumCulled = false;
  bob.add(eye);

  /* radiant glory behind him */
  const rays = uniform(0);
  const spin = uniform(0);
  const rayCol = uniform(new THREE.Color(YELLOW));
  const rayMat = additiveMat(fx);
  {
    const q = uv().sub(0.5).mul(2.0);
    const r = length(q);
    const a = atan(q.y, q.x);
    const big = smoothstep(0.35, 0.95, sin(a.mul(9.0).add(spin)).mul(0.5).add(0.5));
    const fine = smoothstep(0.62, 1.0, sin(a.mul(23.0).sub(spin.mul(1.7))).mul(0.5).add(0.5)).mul(0.4);
    const fall = float(1).sub(r).max(0.0);
    const core = smoothstep(0.55, 0.0, r).mul(0.5);
    rayMat.colorNode = rayCol.mul(rays);
    rayMat.opacityNode = big.add(fine).mul(fall.mul(fall)).add(core.mul(fall)).min(1.0);
  }
  const glory = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 4.4), rayMat);
  glory.position.set(0, 0.1, -0.24);
  glory.renderOrder = 20;
  glory.frustumCulled = false;
  bob.add(glory);

  /* ink parts: hat, bow tie, arms, legs */
  const rim = uniform(new THREE.Color(GOLD_HOT));
  const ink = inkMaterial(fx, rim);
  const hat = new THREE.Group();
  hat.position.set(0.02, (TRI_H * 2) / 3 + 0.075, 0);
  hat.rotation.z = -0.07;
  const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.235, 0.235, 0.035, 28), ink);
  const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.11, 0.56, 22), ink);
  crown.position.y = 0.295;
  for (const m of [brim, crown]) {
    m.frustumCulled = false;
    hat.add(m);
  }
  bob.add(hat);

  const bowShape = new THREE.Shape();
  bowShape.moveTo(0, 0);
  bowShape.lineTo(-0.17, 0.085);
  bowShape.lineTo(-0.17, -0.085);
  bowShape.closePath();
  bowShape.moveTo(0, 0);
  bowShape.lineTo(0.17, -0.085);
  bowShape.lineTo(0.17, 0.085);
  bowShape.closePath();
  const bow = new THREE.Mesh(new THREE.ShapeGeometry(bowShape), ink);
  bow.position.set(0, -0.1, FRONT_Z + 0.004);
  bow.frustumCulled = false;
  bob.add(bow);
  const knot = new THREE.Mesh(new THREE.CircleGeometry(0.035, 10), ink);
  knot.position.set(0, -0.1, FRONT_Z + 0.006);
  bob.add(knot);

  const hand = () => {
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.058, 12, 8), ink);
    m.scale.set(1.15, 1, 0.75);
    m.frustumCulled = false;
    return m;
  };
  const foot = () => {
    const g = new THREE.CapsuleGeometry(0.03, 0.12, 3, 6);
    g.rotateZ(-Math.PI / 2);
    g.translate(0.06, 0, 0);
    const m = new THREE.Mesh(g, ink);
    m.frustumCulled = false;
    return m;
  };
  const yS = -0.06;
  const xS = (SIDE / 2) * ((TRI_H * 2) / 3 - yS) / TRI_H - 0.01;
  const armL = makeLimb(ink, [-xS, yS], 0.36, 0.33, hand());
  const armR = makeLimb(ink, [xS, yS], 0.32, 0.34, hand());
  const legL = makeLimb(ink, [-0.21, -TRI_H / 3 + 0.01], 0.3, 0.3, foot());
  const legR = makeLimb(ink, [0.21, -TRI_H / 3 + 0.01], 0.3, 0.3, foot());
  for (const l of [armL, armR, legL, legR]) bob.add(l.root);
  // the portrait's pose: one hand on the hip, the other raised, legs in a V
  pose(armL, Math.PI - 0.12, Math.PI * 1.5 + 0.45);
  pose(armR, -0.12, Math.PI / 2 - 0.1);
  pose(legL, -Math.PI / 2 - 0.32, -Math.PI / 2 + 0.22);
  pose(legR, -Math.PI / 2 + 0.3, -Math.PI / 2 - 0.2);
  legL.end.rotation.z = Math.PI + 0.9 - (-Math.PI / 2 + 0.22);
  legR.end.rotation.z = -0.9 - (-Math.PI / 2 - 0.2);

  return { root, bob, glow, anger, lid, look, slit, charge, iris, rays, spin, rayCol, rim, armL, armR, legL, legR, hat };
}

/* ══════════════════════════════════════════════════════════════════════════
   The Cipher Wheel: the ten zodiac signs burnt into a ring on the table
   ══════════════════════════════════════════════════════════════════════════ */
function drawSign(g: CanvasRenderingContext2D, k: number, u: number): void {
  const P = (x: number, y: number): [number, number] => [x * u, y * u];
  const dot = (x: number, y: number, r: number): void => {
    g.beginPath();
    g.arc(...P(x, y), r * u, 0, TAU);
    g.fill();
  };
  const poly = (pts: readonly (readonly [number, number])[], close = true): void => {
    g.moveTo(...P(pts[0]![0], pts[0]![1]));
    for (let i = 1; i < pts.length; i++) g.lineTo(...P(pts[i]![0], pts[i]![1]));
    if (close) g.closePath();
  };
  g.beginPath();
  switch (k) {
    case 0: // pine tree (Dipper)
      poly([[0, -0.78], [0.32, -0.3], [0.14, -0.3], [0.48, 0.18], [0.22, 0.18], [0.58, 0.6], [-0.58, 0.6], [-0.22, 0.18], [-0.48, 0.18], [-0.14, -0.3], [-0.32, -0.3]]);
      g.moveTo(...P(0, 0.6));
      g.lineTo(...P(0, 0.82));
      break;
    case 1: {
      // shooting star (Mabel)
      for (let i = 0; i <= 10; i++) {
        const a = -Math.PI / 2 + (i * Math.PI) / 5;
        const r = i % 2 === 0 ? 0.42 : 0.17;
        const x = 0.22 + Math.cos(a) * r;
        const y = -0.2 + Math.sin(a) * r;
        if (i === 0) g.moveTo(...P(x, y));
        else g.lineTo(...P(x, y));
      }
      for (const o of [-0.16, 0, 0.16]) {
        g.moveTo(...P(-0.08 + o * 0.6, 0.06 + o));
        g.lineTo(...P(-0.7 + o * 0.6, 0.62 + o));
      }
      break;
    }
    case 2: // question mark (Soos)
      g.arc(0, -0.28 * u, 0.3 * u, Math.PI * 1.05, Math.PI * 2.35);
      g.lineTo(...P(0, 0.3));
      g.stroke();
      dot(0, 0.6, 0.09);
      return;
    case 3: // ice bag (Wendy)
      g.moveTo(...P(-0.12, -0.5));
      g.quadraticCurveTo(...P(-0.62, 0.0), ...P(-0.45, 0.48));
      g.quadraticCurveTo(...P(0, 0.72), ...P(0.45, 0.48));
      g.quadraticCurveTo(...P(0.62, 0.0), ...P(0.12, -0.5));
      g.moveTo(...P(-0.22, -0.66));
      g.lineTo(...P(0.22, -0.48));
      g.moveTo(...P(0.22, -0.66));
      g.lineTo(...P(-0.22, -0.48));
      g.rect(...P(-0.18, 0.0), 0.3 * u, 0.3 * u);
      break;
    case 4: // llama (Pacifica)
      poly([[-0.42, 0.05], [0.18, 0.05], [0.24, -0.62], [0.38, -0.62], [0.36, -0.48], [0.28, 0.32], [-0.42, 0.32]]);
      for (const x of [-0.36, -0.18, 0.06, 0.22]) {
        g.moveTo(...P(x, 0.32));
        g.lineTo(...P(x, 0.7));
      }
      g.moveTo(...P(0.27, -0.62));
      g.lineTo(...P(0.25, -0.78));
      break;
    case 5: // spectacles (McGucket)
      g.arc(-0.33 * u, 0, 0.24 * u, 0, TAU);
      g.moveTo(0.57 * u, 0);
      g.arc(0.33 * u, 0, 0.24 * u, 0, TAU);
      g.moveTo(...P(-0.09, -0.04));
      g.quadraticCurveTo(...P(0, -0.14), ...P(0.09, -0.04));
      g.moveTo(...P(-0.57, -0.02));
      g.lineTo(...P(-0.75, -0.18));
      g.moveTo(...P(0.57, -0.02));
      g.lineTo(...P(0.75, -0.18));
      break;
    case 6: // stitched heart (Robbie)
      g.moveTo(...P(0, 0.62));
      g.bezierCurveTo(...P(-0.8, 0.05), ...P(-0.45, -0.68), ...P(0, -0.28));
      g.bezierCurveTo(...P(0.45, -0.68), ...P(0.8, 0.05), ...P(0, 0.62));
      g.moveTo(...P(0, -0.28));
      poly([[0, -0.28], [-0.1, -0.12], [0.1, 0.04], [-0.1, 0.2], [0.1, 0.36], [0, 0.5]], false);
      break;
    case 7: {
      // six-fingered hand (Ford)
      g.arc(0, 0.32 * u, 0.3 * u, 0, TAU);
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI / 2 + (i - 2.5) * 0.3;
        g.moveTo(...P(Math.cos(a) * 0.3, 0.32 + Math.sin(a) * 0.3));
        g.lineTo(...P(Math.cos(a) * 0.78, 0.32 + Math.sin(a) * 0.78));
      }
      break;
    }
    case 8: // Stan's crescent
      g.arc(0, 0, 0.56 * u, Math.PI * 0.3, Math.PI * 1.7);
      g.arc(0.24 * u, 0, 0.42 * u, Math.PI * 1.58, Math.PI * 0.42, true);
      g.closePath();
      break;
    default: {
      // Gideon's pentagram with an eye
      for (let i = 0; i <= 5; i++) {
        const a = -Math.PI / 2 + ((i * 2) % 5) * (TAU / 5);
        if (i === 0) g.moveTo(...P(Math.cos(a) * 0.7, Math.sin(a) * 0.7));
        else g.lineTo(...P(Math.cos(a) * 0.7, Math.sin(a) * 0.7));
      }
      g.stroke();
      g.beginPath();
      g.moveTo(...P(-0.2, 0.02));
      g.quadraticCurveTo(...P(0, -0.14), ...P(0.2, 0.02));
      g.quadraticCurveTo(...P(0, 0.18), ...P(-0.2, 0.02));
      g.stroke();
      dot(0, 0.02, 0.06);
      return;
    }
  }
  g.stroke();
}

/** Red channel = ring linework (Bill yellow), green channel = the signs (weirdness pink). */
function drawWheel(g: CanvasRenderingContext2D, S: number): void {
  const c = S / 2;
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  g.lineCap = 'round';
  g.lineJoin = 'round';
  g.strokeStyle = 'rgb(255,0,0)';
  g.lineWidth = S * 0.0065;
  for (const r of [0.985, 0.952, 0.64, 0.608]) {
    g.beginPath();
    g.arc(c, c, r * c, 0, TAU);
    g.stroke();
  }
  g.lineWidth = S * 0.005;
  for (let k = 0; k < 10; k++) {
    const a = ((k + 0.5) / 10) * TAU;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * 0.64 * c, c + Math.sin(a) * 0.64 * c);
    g.lineTo(c + Math.cos(a) * 0.952 * c, c + Math.sin(a) * 0.952 * c);
    g.stroke();
  }
  g.lineWidth = S * 0.003;
  for (let k = 0; k < 60; k++) {
    const a = (k / 60) * TAU;
    const r0 = k % 6 === 0 ? 0.952 : 0.966;
    g.beginPath();
    g.moveTo(c + Math.cos(a) * r0 * c, c + Math.sin(a) * r0 * c);
    g.lineTo(c + Math.cos(a) * 0.985 * c, c + Math.sin(a) * 0.985 * c);
    g.stroke();
  }
  g.strokeStyle = 'rgb(0,255,0)';
  g.fillStyle = 'rgb(0,255,0)';
  g.lineWidth = S * 0.0105;
  const u = 0.105 * c;
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * TAU;
    g.save();
    g.translate(c + Math.cos(a) * 0.796 * c, c + Math.sin(a) * 0.796 * c);
    g.rotate(a + Math.PI / 2);
    drawSign(g, k, u);
    g.restore();
  }
}

interface Wheel {
  mesh: THREE.Mesh;
  inten: FU;
  sweep: FU;
  head: FU;
  pulse: FU;
}

function makeWheel(fx: FxScope): Wheel {
  const S = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d');
  if (g) drawWheel(g, S);
  const tex = fx.track(new THREE.CanvasTexture(canvas));
  tex.anisotropy = 4;
  const inten = uniform(0);
  const sweep = uniform(0);
  const head = uniform(0);
  const pulse = uniform(1);
  const uYel = uniform(new THREE.Color(YELLOW));
  const uPink = uniform(new THREE.Color(PINK));
  const uWhite = uniform(new THREE.Color(HOT));
  const time = fx.vfx.simTime;
  const mat = additiveMat(fx);
  const tx = texture(tex, uv());
  const q = uv().sub(0.5).mul(2.0);
  const a01 = atan(q.y, q.x).div(TAU).add(0.5);
  const shown = smoothstep(sweep, sweep.sub(0.015), a01);
  const front = smoothstep(0.07, 0.0, sweep.sub(a01)).mul(shown).mul(head);
  const flick = sin(time.mul(21.0).add(a01.mul(62.83))).mul(0.25).add(0.8);
  const inkV = tx.r.add(tx.g);
  mat.colorNode = uYel
    .mul(tx.r)
    .add(uPink.mul(tx.g.mul(flick).mul(pulse)))
    .mul(shown)
    .add(uWhite.mul(front.mul(inkV).mul(1.4)))
    .mul(inten);
  mat.opacityNode = inkV.min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(WHEEL_R * 2, WHEEL_R * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten, sweep, head, pulse };
}

/* ══════════════════════════════════════════════════════════════════════════
   The rift of Weirdmageddon: a zig-zag tear in the air, a cracked sky around
   it and a psychedelic dimension inside
   ══════════════════════════════════════════════════════════════════════════ */
interface Rift {
  mesh: THREE.Mesh;
  open: FU;
  crack: FU;
  inten: FU;
}

function makeRift(fx: FxScope): Rift {
  const W = 9.4;
  const H = 7.8;
  const open = uniform(0);
  const crack = uniform(0);
  const inten = uniform(0);
  const time = fx.vfx.simTime;
  const uViolet = uniform(new THREE.Color(VIOLET));
  const uMag = uniform(new THREE.Color(MAGENTA));
  const uYel = uniform(new THREE.Color(BILL));
  const uTeal = uniform(new THREE.Color(TEAL));
  const uPink = uniform(new THREE.Color(PINK));
  const uHot = uniform(new THREE.Color(HOT));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const q = uv().sub(0.5).mul(vec2(W, H));
  const yN = q.y.div(H * 0.47);
  const env = float(1).sub(yN.mul(yN)).max(0.0).pow(0.62);
  // zig-zag centre line + a jagged half-width
  const zig = abs(fract(q.y.mul(0.62).add(0.3)).sub(0.5)).sub(0.25).mul(1.15).add(mx_noise_float(vec3(q.y.mul(2.7), 1.7, 0.0)).mul(0.16));
  const jag = mx_noise_float(vec3(q.y.mul(8.0), 4.1, 0.0)).mul(0.13);
  const hw = open.mul(env.mul(2.7).add(jag));
  const dx = abs(q.x.sub(zig)).sub(hw);
  const on = step(0.002, open);
  const inside = smoothstep(0.03, -0.03, dx).mul(on);
  const edge = smoothstep(0.2, 0.0, abs(dx)).mul(on).mul(env.add(0.15).min(1.0));
  // cracked sky around the tear: thin ridges of a noise field, only near the tear
  const n = mx_noise_float(vec3(q.x.mul(1.25), q.y.mul(1.25), 3.3));
  const n2 = mx_noise_float(vec3(q.x.mul(3.1), q.y.mul(3.1), 8.1));
  const ridge = max(smoothstep(0.035, 0.0, abs(n)), smoothstep(0.03, 0.0, abs(n2)).mul(0.6));
  const near = smoothstep(2.6, 0.3, abs(q.x.sub(zig)).sub(hw)).mul(env);
  const cr = ridge.mul(near).mul(crack).mul(float(1).sub(inside));
  // inside: swirling bands, a warped checkerboard, a hot core
  const cq = q.sub(vec2(zig.mul(0.5), 0));
  const r = length(cq);
  const a = atan(cq.y, cq.x);
  const s1 = sin(a.mul(5.0).add(r.mul(2.4)).sub(time.mul(3.2))).mul(0.5).add(0.5);
  const s2 = sin(r.mul(6.5).sub(time.mul(4.5)).add(a.mul(2.0))).mul(0.5).add(0.5);
  const s3 = sin(a.mul(7.0).sub(time.mul(2.1)).add(r.mul(3.3))).mul(0.5).add(0.5);
  const ckx = step(0.5, fract(cq.x.mul(1.1).add(sin(cq.y.mul(1.6).add(time.mul(1.7))).mul(0.35))));
  const cky = step(0.5, fract(cq.y.mul(1.1).add(sin(cq.x.mul(1.3).sub(time.mul(1.3))).mul(0.3))));
  const checker = abs(ckx.sub(cky));
  const c0 = mix(uViolet, uMag, s1);
  const c1 = mix(c0, uYel, smoothstep(0.62, 1.0, s2).mul(0.75));
  const c2 = mix(c1, uTeal, smoothstep(0.78, 1.0, s3).mul(0.6));
  const inner = c2.mul(checker.mul(0.4).add(0.72)).add(uHot.mul(exp(r.mul(-1.3)).mul(0.9)));
  mat.colorNode = inner
    .mul(inside.mul(1.35))
    .add(mix(uYel, uHot, smoothstep(0.08, 0.0, abs(dx))).mul(edge.mul(2.6)))
    .add(uPink.mul(cr.mul(2.2)))
    .mul(inten);
  mat.opacityNode = clamp(inside.add(edge.mul(0.9)).add(cr), 0, 1).mul(inten.min(1.0));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  mesh.position.copy(RIFT_AT);
  fx.add(mesh);
  return { mesh, open, crack, inten };
}

/* ══════════════════════════════════════════════════════════════════════════
   GIANT BILL: the portrait keyed to its figure (yellow / ink chroma key and a
   triangle mask), with a pink neon rim, a burning dissolve and glitch tears
   ══════════════════════════════════════════════════════════════════════════ */
interface Giant {
  mesh: THREE.Mesh;
  reveal: FU;
  glitch: FU;
  heat: FU;
}

function makeGiant(fx: FxScope, tex: THREE.Texture): Giant {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const iw = img?.width ?? 640;
  const ih = img?.height ?? 768;
  const cw = (CROP.u1 - CROP.u0) * iw;
  const ch = (CROP.bottom - CROP.top) * ih;
  const H = GIANT_H;
  const W = (H * cw) / ch;
  const geo = new THREE.PlaneGeometry(W, H);
  // remap the plane's uv onto the crop (texture uv: v = 1 is the top of the image)
  const uvA = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uvA.count; i++) {
    uvA.setXY(i, lerp(CROP.u0, CROP.u1, uvA.getX(i)), lerp(1 - CROP.bottom, 1 - CROP.top, uvA.getY(i)));
  }
  uvA.needsUpdate = true;

  const revealU = uniform(0);
  const glitch = uniform(0);
  const heat = uniform(0);
  const time = fx.vfx.simTime;
  const uPink = uniform(new THREE.Color(PINK));
  const uYel = uniform(new THREE.Color(GOLD_HOT));
  const uRed = uniform(new THREE.Color(RED));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const s0 = uv();
  const band = floor(s0.y.mul(34.0)).add(floor(time.mul(15.0)).mul(5.31));
  const h1 = fract(sin(band.mul(78.233)).mul(43758.55));
  const tear = step(0.66, h1).mul(h1.sub(0.5)).mul(glitch).mul(0.09);
  const s = s0.add(vec2(tear, 0));

  // triangle mask (image space, y from the top), each edge as a signed distance
  const P = vec2(s.x, float(1).sub(s.y));
  const cx = (TRI_A[0] + TRI_B[0] + TRI_C[0]) / 3;
  const cy = (TRI_A[1] + TRI_B[1] + TRI_C[1]) / 3;
  const edgeFn = (a: readonly [number, number], b: readonly [number, number]) => {
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const len = Math.hypot(ex, ey);
    const sgn = Math.sign(ex * (cy - a[1]) - ey * (cx - a[0])) || 1;
    return P.y.sub(a[1]).mul((ex * sgn) / len).sub(P.x.sub(a[0]).mul((ey * sgn) / len));
  };
  const inTri = smoothstep(-0.004, 0.006, min(min(edgeFn(TRI_A, TRI_B), edgeFn(TRI_B, TRI_C)), edgeFn(TRI_C, TRI_A)));
  const keyAt = (p: typeof s) => {
    const c = texture(tex, p);
    const yel = smoothstep(0.16, 0.36, c.r.add(c.g).mul(0.5).sub(c.b));
    const blk = smoothstep(0.12, 0.05, luminance(c.rgb));
    return max(yel, blk);
  };
  const px = texture(tex, s);
  const k = max(keyAt(s), inTri);
  const o = 0.011;
  const kd = max(
    max(keyAt(s.add(vec2(o, 0))), keyAt(s.sub(vec2(o, 0)))),
    max(keyAt(s.add(vec2(0, o * 0.85))), keyAt(s.sub(vec2(0, o * 0.85)))),
  );
  const rimK = clamp(kd.sub(k), 0, 1);

  // dissolve from the triangle's centre outwards, with a burning pink edge
  const ctr = vec2(cx, 1 - cy);
  const nz = mx_noise_float(vec3(s.x.mul(9.0), s.y.mul(9.0), 2.1)).mul(0.5).add(0.5);
  const field = length(s.sub(ctr)).mul(1.5).mul(0.7).add(nz.mul(0.3));
  const dv = revealU.mul(1.3).sub(0.12).sub(field);
  const vis = smoothstep(0.0, 0.03, dv);
  const burn = smoothstep(0.06, 0.0, abs(dv.sub(0.015))).mul(step(revealU, 0.999)).mul(step(0.001, revealU));
  const foot = smoothstep(0.0, 0.08, s0.y.sub(1 - CROP.bottom));

  const rimCol = mix(uPink, uRed, heat);
  const body = mix(px.rgb.mul(1.3), uRed.mul(luminance(px.rgb).mul(1.6)), heat.mul(0.85));
  mat.colorNode = body.mul(k).add(rimCol.mul(rimK.mul(2.4))).add(mix(uPink, uYel, nz).mul(burn.mul(3.0)));
  mat.opacityNode = clamp(k.add(rimK.mul(0.9)), 0, 1).mul(vis).add(burn.mul(0.9)).min(1.0).mul(foot);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  // the crop's centre is not the triangle's: shift so the triangle sits on x = 0
  const triU = (cx - CROP.u0) / (CROP.u1 - CROP.u0);
  mesh.position.set(GIANT_AT.x - (triU - 0.5) * W, GIANT_AT.y, GIANT_AT.z);
  fx.add(mesh);
  return { mesh, reveal: revealU, glitch, heat };
}

/* ══════════════════════════════════════════════════════════════════════════
   Swarm: eye-bats (eyeballs with lids and flapping bat wings) and gold pyramids
   ══════════════════════════════════════════════════════════════════════════ */
interface OrbitParams {
  rad: number;
  h: number;
  ph: number;
  w: number;
  size: number;
  at: number;
  bob: number;
  spin: number;
  tilt: number;
  /** scattered hover point in the Mindscape (S1) */
  sx: number;
  sy: number;
  sz: number;
  /** when the lid opens (s, S1 driver) */
  open: number;
  flap: number;
}

function orbitParams(n: number, size: [number, number]): OrbitParams[] {
  const out: OrbitParams[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + rand(-0.3, 0.3);
    const r = rand(1.5, 3.1);
    out.push({
      rad: rand(1.35, 2.25),
      h: rand(0.75, 2.6),
      ph: (i / n) * TAU + rand(-0.25, 0.25),
      w: rand(0.8, 1.5) * (i % 3 === 2 ? -1 : 1),
      size: rand(size[0], size[1]),
      at: rand(0, 0.32),
      bob: rand(0, TAU),
      spin: rand(1.5, 3.5) * (i % 2 ? 1 : -1),
      tilt: rand(-0.6, 0.6),
      sx: Math.cos(a) * r,
      sy: rand(0.9, 2.7),
      sz: -0.55 + Math.sin(a) * r * 0.75,
      open: 0.12 + (i / n) * 0.55 + rand(-0.04, 0.04),
      flap: rand(15, 21),
    });
  }
  return out;
}

function makeEyeballMat(fx: FxScope, lid: THREE.InstancedBufferAttribute): THREE.MeshBasicNodeMaterial {
  const uCream = uniform(new THREE.Color(CREAM));
  const uIris = uniform(new THREE.Color(PINK));
  const uInk = uniform(new THREE.Color(INK));
  const uRim = uniform(new THREE.Color(MAGENTA));
  const uSkin = uniform(new THREE.Color(SKIN));
  const uWhite = uniform(new THREE.Color(HOT));
  const open = instancedBufferAttribute<'float'>(lid, 'float');
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  // the sphere's own normal (normalLocal is already instance-transformed: the iris would face world +z, not the lens)
  const n = normalGeometry;
  const irisM = smoothstep(0.7, 0.74, n.z);
  const limbus = smoothstep(0.68, 0.71, n.z).sub(smoothstep(0.72, 0.76, n.z)).max(0.0);
  const pupil = smoothstep(0.88, 0.9, n.z);
  const shade = dot(normalView, vec3(0.3, 0.55, 0.78)).mul(0.45).add(0.6).max(0.2);
  const fres = float(1).sub(abs(normalView.z)).pow(2.5);
  const glint = smoothstep(0.965, 0.99, dot(normalView, vec3(-0.3, 0.4, 0.866)));
  // lids: the visible slit of the eye widens with `open` (front hemisphere only)
  const lidH = open.mul(0.98);
  const seen = smoothstep(lidH, lidH.sub(0.07), abs(n.y)).mul(smoothstep(-0.1, 0.15, n.z)).mul(step(0.01, open));
  const lidLine = smoothstep(0.06, 0.0, abs(abs(n.y).sub(lidH))).mul(step(0.0, n.z)).mul(step(0.01, open));
  const c1 = mix(uCream.mul(shade), uIris.mul(shade.mul(1.4)), irisM);
  const c2 = mix(c1, uInk, max(pupil, limbus.mul(0.8)));
  const eyeC = c2.add(uWhite.mul(glint.mul(1.5)));
  const skinC = uSkin.mul(shade).add(uRim.mul(fres.mul(1.1)));
  mat.colorNode = mix(mix(skinC, eyeC, seen), uInk, lidLine.mul(0.8));
  return mat;
}

function makeWingMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  const uSkin = uniform(new THREE.Color('#1A0C20'));
  const uEdge = uniform(new THREE.Color(MAGENTA));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const u = uv().x;
  const v = uv().y;
  const top = float(0.94).sub(u.mul(0.32));
  const bot = float(0.1).add(u.mul(0.64)).add(sqrt(abs(sin(u.mul(Math.PI * 3)))).mul(0.2));
  const m1 = top.sub(v);
  const m2 = v.sub(bot);
  const mask = smoothstep(-0.015, 0.02, m1).mul(smoothstep(-0.015, 0.02, m2));
  const edge = float(1).sub(smoothstep(0.0, 0.07, min(m1, m2)));
  const bone = smoothstep(0.03, 0.0, abs(fract(u.mul(3.0).add(0.02)).sub(0.02))).mul(0.6);
  mat.colorNode = uEdge.mul(edge.mul(1.7).add(bone.mul(0.5))).add(uSkin);
  mat.opacityNode = mask;
  return mat;
}

function makePyramidMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  const uGold = uniform(new THREE.Color(GOLD));
  const uRim = uniform(new THREE.Color(PINK));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const shade = dot(normalView, vec3(0.25, 0.7, 0.67)).mul(0.5).add(0.5);
  const fres = float(1).sub(abs(normalView.z)).pow(2.0);
  mat.colorNode = uGold.mul(shade.mul(1.3).add(0.25)).add(uRim.mul(fres.mul(0.8)));
  return mat;
}

function pyramidGeometry(): THREE.BufferGeometry {
  const base = new THREE.ConeGeometry(1, 1.5, 3, 1);
  const geo = base.toNonIndexed();
  base.dispose();
  geo.computeVertexNormals();
  return geo;
}

/* ══════════════════════════════════════════════════════════════════════════ */

const weirdmageddon: CinematicDef = {
  id: 'weirdmageddon',
  title: 'WEIRDMAGEDDON',
  subtitle: "Bill Cipher — Ologrammi ovunque. Fidatevi solo dell'oro. Ciao!",
  owner: 'bill-cipher',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, rest } = ctx;
    const c = cutscene(ctx, tl);
    const post = ctx.vfx.rm.post;
    const sigKey = character.vfx.sfxKey || 'mythic_glass';
    const SIG = rest.position.clone().add(new THREE.Vector3(0, SIG_LIFT, 0));
    const base = new THREE.Vector3(pedestalTop.x, WHEEL_Y, pedestalTop.z);
    const tmp = new THREE.Vector3();

    // slabs on the table, with the exact pose they must return to
    const adrift = ctx.tableSlabs.map((s) => ({ g: s.group, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const a of adrift) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
    });

    /* ── build (everything parked at zero scale / intensity: programs compile during the prelude) ── */
    const bill = makeBill(fx);
    bill.root.position.set(SIG.x, pedestalTop.y + 0.05, SIG.z);
    bill.root.scale.setScalar(1e-4);
    const bobAmt = { v: 0 };
    fx.onUpdate((_dt, t) => {
      const b = bobAmt.v;
      bill.bob.position.y = Math.sin(t * 2.4) * 0.035 * b;
      bill.bob.rotation.z = Math.sin(t * 1.6) * 0.05 * b;
      // dangling legs
      bill.legL.root.rotation.z = -Math.PI / 2 - 0.32 + Math.sin(t * 5.1) * 0.12 * b;
      bill.legR.root.rotation.z = -Math.PI / 2 + 0.3 + Math.sin(t * 5.1 + 1.9) * 0.12 * b;
    });

    const rift = makeRift(fx);
    const giant = makeGiant(fx, c.portrait.texture);
    const wheel = makeWheel(fx);
    wheel.mesh.position.copy(base);

    const lidAttr = new THREE.InstancedBufferAttribute(new Float32Array(N_EYE), 1);
    const eyeMat = makeEyeballMat(fx, lidAttr);
    const pyrMat = makePyramidMat(fx);
    const wingMat = makeWingMat(fx);
    const eyes = fx.track(fx.add(new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), eyeMat, N_EYE)));
    const pyrs = fx.track(fx.add(new THREE.InstancedMesh(pyramidGeometry(), pyrMat, N_PYR)));
    const wingGeo = new THREE.PlaneGeometry(2.3, 1.35);
    wingGeo.translate(1.15, 0, 0);
    const wings = fx.track(fx.add(new THREE.InstancedMesh(wingGeo, wingMat, N_EYE * 2)));
    for (const m of [eyes, pyrs, wings]) {
      m.frustumCulled = false;
      for (let i = 0; i < m.count; i++) m.setMatrixAt(i, ZERO_M);
      m.instanceMatrix.needsUpdate = true;
    }
    wings.renderOrder = 22;
    const EYE_P = orbitParams(N_EYE, [0.09, 0.14]);
    const PYR_P = orbitParams(N_PYR, [0.06, 0.11]);

    // the straggler: one little pyramid that misses the snap
    const straggler = fx.add(new THREE.Mesh(pyramidGeometry(), pyrMat));
    straggler.frustumCulled = false;
    straggler.position.copy(SIG);
    straggler.scale.setScalar(1e-4);
    const peekAt = new THREE.Vector3(0.7, 0.74, 0.16).applyEuler(rest.rotation).add(rest.position);

    /* swarm driver (timeline-driven: skippable and slowed by hit-stop like everything else)
       eyes.t   — Mindscape clock: eye-bats appear and open their lids at their own `open` time
       orb.blend — 0 = scattered hover points, 1 = in orbit around Bill
       orb.pt   — pyramids' clock (they pop in with the rift) · orb.gather — sucked into the snap */
    const eyesT = { t: 0 };
    const orb = { blend: 0, pt: 0, gather: 0, speed: 0.5, eyeScale: 1 };
    let orbAng = 0;
    let done = false;
    let clock = 0;
    const dummy = new THREE.Object3D();
    const camPos = new THREE.Vector3();
    const lookT = new THREE.Vector3();
    const mEye = new THREE.Matrix4();
    const mT = new THREE.Matrix4();
    const mR = new THREE.Matrix4();
    const mS = new THREE.Matrix4();
    const mW = new THREE.Matrix4();
    const lids = lidAttr.array as Float32Array;
    fx.onUpdate((dt) => {
      if (done || eyesT.t <= 0) return;
      if (orb.gather >= 1) {
        for (let i = 0; i < N_EYE; i++) eyes.setMatrixAt(i, ZERO_M);
        for (let i = 0; i < N_PYR; i++) pyrs.setMatrixAt(i, ZERO_M);
        for (let i = 0; i < N_EYE * 2; i++) wings.setMatrixAt(i, ZERO_M);
        eyes.instanceMatrix.needsUpdate = true;
        pyrs.instanceMatrix.needsUpdate = true;
        wings.instanceMatrix.needsUpdate = true;
        done = true;
        return;
      }
      clock += dt;
      orbAng += dt * orb.speed;
      fx.camera.getWorldPosition(camPos);
      const ge = orb.gather * orb.gather;
      const bl = orb.blend * orb.blend * (3 - 2 * orb.blend);
      // eye-bats
      for (let i = 0; i < N_EYE; i++) {
        const o = EYE_P[i]!;
        const k = clamp01((eyesT.t - (o.open - 0.14)) / POP);
        const s = o.size * orb.eyeScale * (k > 0 ? easeOutBack(k, 2.0) : 0) * (1 - ge);
        lids[i] = clamp01((eyesT.t - o.open) / 0.1);
        if (s <= 1e-4) {
          eyes.setMatrixAt(i, ZERO_M);
          wings.setMatrixAt(i * 2, ZERO_M);
          wings.setMatrixAt(i * 2 + 1, ZERO_M);
          continue;
        }
        const a = o.ph + orbAng * o.w;
        const hx = base.x + o.sx + Math.sin(clock * 1.3 + o.bob) * 0.08;
        const hy = o.sy + Math.sin(clock * 2.1 + o.bob) * 0.1;
        const hz = o.sz + Math.cos(clock * 1.1 + o.bob) * 0.06;
        const ox = base.x + Math.cos(a) * o.rad;
        const oy = o.h + Math.sin(orbAng * 1.7 + o.bob) * 0.12;
        const oz = base.z + Math.sin(a) * o.rad;
        const px = lerp(hx, ox, bl);
        const pz = lerp(hz, oz, bl);
        // a bat crossing in front of Bill swoops over his hat instead of covering his eye
        const fz = clamp01((pz - SIG.z - 0.3) / 0.5) * clamp01(1 - Math.abs(px - SIG.x) / 1.0);
        const py = lerp(hy, oy, bl) + fz * fz * (3 - 2 * fz) * 1.15;
        dummy.position.set(lerp(px, SIG.x, ge), lerp(py, SIG.y, ge), lerp(pz, SIG.z, ge));
        // every eye stares at the lens, with a little nervous saccade
        lookT.set(
          camPos.x + Math.sin(i * 1.7 + clock * 2.1) * 0.4,
          camPos.y + Math.cos(i * 2.3 + clock * 1.6) * 0.3,
          camPos.z,
        );
        dummy.lookAt(lookT);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        eyes.setMatrixAt(i, dummy.matrix);
        // bat wings: shoulder offset, flap about the eye's forward axis, mirrored for the left wing
        mEye.copy(dummy.matrix);
        const flap = Math.sin(clock * o.flap + o.bob) * 0.75 + 0.15;
        for (let w = 0; w < 2; w++) {
          const side = w === 0 ? 1 : -1;
          mT.makeTranslation(side * 0.55, 0.18, -0.35);
          mR.makeRotationZ(side * flap);
          mS.makeScale(side, 1, 1);
          mW.multiplyMatrices(mEye, mT).multiply(mR).multiply(mS);
          wings.setMatrixAt(i * 2 + w, mW);
        }
      }
      // gold pyramids (they arrive with the rift)
      for (let i = 0; i < N_PYR; i++) {
        const o = PYR_P[i]!;
        const k = clamp01((orb.pt - o.at) / POP);
        const s = o.size * (k > 0 ? easeOutBack(k, 2.2) : 0) * (1 - ge);
        if (s <= 1e-4) {
          pyrs.setMatrixAt(i, ZERO_M);
          continue;
        }
        const a = o.ph + orbAng * o.w;
        const y = o.h + Math.sin(orbAng * 1.7 + o.bob) * 0.12;
        dummy.position.set(
          lerp(base.x + Math.cos(a) * o.rad, SIG.x, ge),
          lerp(y, SIG.y, ge),
          lerp(base.z + Math.sin(a) * o.rad, SIG.z, ge),
        );
        dummy.rotation.set(o.tilt + orbAng * o.spin * 0.4, orbAng * o.spin, Math.sin(orbAng + o.bob) * 0.45);
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        pyrs.setMatrixAt(i, dummy.matrix);
      }
      lidAttr.needsUpdate = true;
      eyes.instanceMatrix.needsUpdate = true;
      pyrs.instanceMatrix.needsUpdate = true;
      wings.instanceMatrix.needsUpdate = true;
    });

    /* weirdness wobble: live chromatic aberration while the room is "wrong" */
    const weird = { v: 0 };
    fx.onUpdate((_dt, t) => {
      if (weird.v <= 0) return;
      post.chroma.value = weird.v * (0.0045 + 0.0035 * Math.sin(t * 19.0) + 0.002 * Math.sin(t * 47.0));
    });

    // the deal hand's world position (the blue fire follows it)
    const handW = new THREE.Vector3();
    fx.onUpdate(() => {
      bill.armL.end.getWorldPosition(handW);
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.06, exposure: 0.7, key: 0.1, duration: 0.35 });

    // S1 — MINDSCAPE: low over P2's row, creeping in; the world goes grey, time stops, the eye-bats wake
    c.shot(0, orbit({ target: [0, 1.55, -0.7], yaw: 50, pitch: 7, dist: 6.4, fov: 40 }), {
      to: orbit({ target: [0, 1.6, -0.7], yaw: 44, pitch: 5, dist: 5.2, fov: 38 }),
      hold: T_S2 + 0.05,
      roll: 0.05,
      rollTo: 0.02,
    });
    tl.call(() => {
      fx.post('saturation', 0.05, 0.3);
      fx.post('vignette', 1.15, 0.4);
      fx.haze('#8A8A8A', 0.6, 0.6);
      fx.sfx('mythic_timestop', { volume: 0.5, rate: 0.62 });
      fx.sfx('vfx_shadow', { volume: 0.35, rate: 0.7, delay: 0.05 });
      // frozen dust, hanging in the air
      fx.burst({
        count: 90,
        at: [base.x, 1.6, base.z + 0.4],
        spread: [4.2, 1.3, 2.4],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.0, 0.03] },
        life: [1.1, 1.4],
        size: [0.012, 0.03],
        color: ['#CFCFCF', '#9A9A9A', '#FFFFFF'],
        drag: 4,
        shape: 'dot',
        intensity: [0.7, 1.2],
      });
    }, [], 0);
    tl.fromTo(eyesT, { t: 1e-4 }, { t: T_S2, duration: T_S2, ease: 'none', immediateRender: false }, 0);
    tl.set(eyesT, { t: 5 }, T_S2);
    for (const o of EYE_P.slice(0, 5)) tl.call(() => fx.sfx('ui_hover', { volume: 0.32, rate: rand(0.45, 0.6) }), [], o.open);
    c.stamp(0.3, {
      text: 'YROO RH DZGXSRMT',
      font: 'mono',
      x: 0.5,
      y: 0.2,
      size: 0.042,
      color: '#E9E3D6',
      enter: 'wipe',
      hold: 0.48,
      out: 0.14,
      letterSpacing: '0.42em',
    });
    tl.call(() => fx.sfx('stat_tick', { volume: 0.25, rate: 0.6 }), [], 0.3);
    tl.call(() => fx.pedestalGlow(YELLOW, 1.6, 0.4), [], 0.6);

    // S2 — L'OCCHIO: worm's eye under the pedestal, Bill corkscrews up in the grey, then the eye snaps open
    c.shot(T_S2, orbit({ target: [0, 1.85, -0.55], yaw: -12, pitch: -15, dist: 3.9, fov: 50 }), {
      to: orbit({ target: [0, 1.95, -0.55], yaw: -6, pitch: -12, dist: 3.1, fov: 48 }),
      hold: T_S3 - T_S2,
      roll: -0.07,
      rollTo: 0.03,
    });
    tl.call(() => {
      fx.post('saturation', 0.28, 0.3);
      fx.key({ color: YELLOW, intensity: 0.9, angle: 0.28, duration: 0.25 });
      fx.pedestalGlow(YELLOW, 4.2, 0.2);
      fx.pedestalKick(18, 1.4);
      fx.light([pedestalTop.x, pedestalTop.y + 0.7, pedestalTop.z + 0.6], { color: YELLOW, intensity: 16, attack: 0.25, duration: 0.7, distance: 7 });
      fx.sfx('mythic_portal', { volume: 0.5, rate: 1.15 });
      fx.sfx('vfx_glitch', { volume: 0.35, rate: 0.8 });
      tmp.copy(pedestalTop).setY(pedestalTop.y + 0.06);
      fx.burst({
        count: 34,
        at: tmp,
        ring: { radius: [0.3, 0.9] },
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.2, 3.2], swirl: [1.5, 3] },
        life: [0.4, 0.8],
        size: [0.025, 0.05],
        color: [YELLOW, GOLD_HOT, HOT],
        gravity: -0.5,
        drag: 1.6,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
    }, [], T_RISE);
    tl.fromTo(bill.root.position, { y: pedestalTop.y + 0.05 }, { y: SIG.y, duration: 0.5, ease: 'power3.out', immediateRender: false }, T_RISE);
    tl.fromTo(bill.root.scale, { x: 0.15, y: 0.15, z: 0.15 }, { x: BILL_S, y: BILL_S, z: BILL_S, duration: 0.46, ease: 'back.out(1.6)', immediateRender: false }, T_RISE);
    tl.fromTo(bill.root.rotation, { y: -Math.PI * 4 }, { y: 0, duration: 0.52, ease: 'power3.out', immediateRender: false }, T_RISE);
    tl.fromTo(bill.rays, { value: 0 }, { value: 1.3, duration: 0.45, ease: 'power2.out', immediateRender: false }, T_RISE + 0.06);
    tl.fromTo(bill.glow, { value: 0 }, { value: 0.3, duration: 0.45, ease: 'power2.out', immediateRender: false }, T_RISE);
    tl.fromTo(bill.spin, { value: 0 }, { value: 14, duration: T_SNAP - T_RISE, ease: 'power1.in', immediateRender: false }, T_RISE);
    tl.to(bobAmt, { v: 1, duration: 0.3, ease: 'power1.out' }, T_RISE + 0.45);
    // the eye-bats leave their posts and start to circle him
    tl.fromTo(orb, { blend: 0 }, { blend: 1, duration: 0.9, ease: 'none', immediateRender: false }, T_RISE + 0.2);

    // the eye SNAPS open: negative stutter, the colour floods back with him
    tl.to(bill.lid, { value: 1, duration: 0.08, ease: 'back.out(3)' }, T_OPEN);
    tl.call(() => {
      fx.post('invert', 1, 0.02, 'none');
      fx.post('saturation', 1.35, 0.05);
      fx.sfx('mythic_timestop', { volume: 0.5, rate: 1.4 });
      fx.sfx('rarity_epic', { volume: 0.3, rate: 1.2 });
      fx.shock(SIG, { strength: 0.03, duration: 0.5, radius: 0.9 });
      fx.light(tmp.copy(SIG).setZ(SIG.z + 0.7), { color: GOLD_HOT, intensity: 26, duration: 0.5, distance: 8 });
      fx.haze(YELLOW, 0.5, 0.6);
      fx.fov(3);
      fx.shake(0.18);
      fx.burst({ count: 1, at: tmp.copy(SIG).setY(SIG.y + EYE_Y * BILL_S).setZ(SIG.z + 0.15), life: 0.3, size: 0.9, endScale: 2.4, color: GOLD_HOT, shape: 'ring', intensity: 2.2 });
    }, [], T_OPEN);
    // keep the stutter short: the negative of the grey Mindscape is an almost white screen
    tl.call(() => fx.post('invert', 0, 0.001, 'none'), [], T_OPEN + 0.04);
    tl.call(() => fx.post('invert', 1, 0.001, 'none'), [], T_OPEN + 0.07);
    tl.call(() => {
      fx.post('invert', 0, 0.035, 'power1.out');
      fx.post('saturation', 1.12, 0.3);
    }, [], T_OPEN + 0.1);

    // the pupil darts to P1, then to P2 — a pink zap hits the table each time
    const zap = (t: number, side: number): void => {
      tl.call(() => {
        const a = side < 0 ? Math.PI + rand(-0.3, 0.3) : rand(-0.3, 0.3);
        const to: [number, number, number] = [base.x + Math.cos(a) * 1.9, WHEEL_Y + 0.02, base.z + Math.sin(a) * 1.9];
        tmp.copy(SIG).setY(SIG.y + EYE_Y * BILL_S).setZ(SIG.z + 0.12);
        fx.bolt(tmp, to, { color: PINK, duration: 0.2, intensity: 3, branches: 2, jitter: 0.22 });
        fx.light(to, { color: PINK, intensity: 10, duration: 0.25, distance: 4 });
        fx.burst({
          count: 14,
          at: to,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1, 3] },
          life: [0.2, 0.4],
          size: [0.02, 0.04],
          color: [PINK, HOT],
          gravity: 4,
          drag: 2,
          shape: 'spark',
          stretch: 0.04,
          intensity: 2.6,
        });
        fx.sfx('vfx_lightning', { volume: 0.3, rate: 1.4 });
      }, [], t);
    };
    tl.to(bill.look.value, { x: -0.36, y: -0.04, duration: 0.05, ease: 'power3.out' }, T_LOOK_L);
    zap(T_LOOK_L + 0.03, -1);
    tl.to(bill.look.value, { x: 0.36, y: -0.04, duration: 0.06, ease: 'power3.out' }, T_LOOK_R);
    zap(T_LOOK_R + 0.03, 1);
    tl.to(bill.look.value, { x: 0, y: 0, duration: 0.07, ease: 'power3.out' }, T_S3 - 0.04);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — WEIRDMAGEDDON: wide and high, the air cracks open, giant Bill looms out of the rift
    c.shot(T_S3, orbit({ target: [0, 3.2, -1.7], yaw: 7, pitch: 6, dist: 11.0, fov: 50 }), {
      to: orbit({ target: [0, 3.3, -1.7], yaw: 2, pitch: 4, dist: 9.6, fov: 50 }),
      hold: T_S4 - T_S3,
      roll: 0.04,
      rollTo: -0.02,
    });
    c.ramp(T_RIFT, 0.3, { in: 0.05, hold: 0.24, out: 0.22 });
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 1.1 });
      fx.sfx('mythic_void', { volume: 0.42, rate: 1.4 });
      fx.sfx('vfx_glitch', { volume: 0.45, rate: 1.1 });
      fx.key({ color: MAGENTA, intensity: 0.95, angle: 0.32, duration: 0.25 });
      fx.edgeGlow(MAGENTA, 0.4, 0.3);
      fx.haze(PINK, 1.0, 0.9);
      fx.pedestalGlow(MAGENTA, 3.4, 0.3);
      fx.ambience(0.1, 0.3);
      fx.shake(0.3);
      fx.flash(HOT, 0.25, 0.15);
      fx.light([RIFT_AT.x, RIFT_AT.y, RIFT_AT.z + 1.2], { color: MAGENTA, intensity: 30, attack: 0.15, duration: 1.0, distance: 12 });
    }, [], T_RIFT);
    tl.set(rift.inten, { value: 1 }, T_RIFT);
    tl.fromTo(rift.crack, { value: 0 }, { value: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, T_RIFT);
    tl.fromTo(rift.open, { value: 0 }, { value: 0.08, duration: 0.06, ease: 'power3.out', immediateRender: false }, T_RIFT);
    tl.to(rift.open, { value: 1, duration: 0.4, ease: 'expo.out' }, T_RIFT + 0.08);
    tl.to(weird, { v: 0.45, duration: 0.25, ease: 'power2.out' }, T_RIFT);

    tl.fromTo(giant.reveal, { value: 0 }, { value: 1, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_GIANT);
    tl.fromTo(giant.mesh.scale, { x: 0.86, y: 0.86 }, { x: 1, y: 1, duration: 0.9, ease: 'power2.out', immediateRender: false }, T_GIANT);
    tl.fromTo(giant.mesh.position, { y: GIANT_AT.y - 0.35 }, { y: GIANT_AT.y + 0.1, duration: 1.2, ease: 'sine.out', immediateRender: false }, T_GIANT);
    tl.fromTo(giant.glitch, { value: 1 }, { value: 0.15, duration: 0.35, ease: 'power2.out', immediateRender: false }, T_GIANT);
    tl.to(giant.glitch, { value: 0.9, duration: 0.04 }, T_GIANT + 0.55);
    tl.to(giant.glitch, { value: 0.1, duration: 0.12 }, T_GIANT + 0.6);
    tl.call(() => fx.sfx('vfx_glitch', { volume: 0.3, rate: 0.7 }), [], T_GIANT + 0.55);

    // the Cipher Wheel burns itself onto the table
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.5, rate: 1.25 });
      fx.sfx('synergy_link', { volume: 0.4, rate: 0.7, delay: 0.1 });
      fx.burst({
        count: 44,
        at: base,
        ring: { radius: [1.5, 2.3] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.8, 2.4] },
        life: [0.35, 0.7],
        size: [0.02, 0.045],
        color: [YELLOW, PINK, HOT],
        gravity: 1.2,
        drag: 1.4,
        shape: 'spark',
        stretch: 0.04,
        hot: 0.6,
        intensity: [2, 3],
        delay: [0, 0.3],
      });
      // weirdness: pink pixels fizz up all over the vault
      fx.stream({
        rate: 70,
        duration: T_SNAP - T_WHEEL,
        count: 0,
        at: [base.x, 1.5, base.z],
        spread: [3.4, 1.3, 1.8],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.2, 0.9] },
        life: [0.3, 0.6],
        size: [0.035, 0.075],
        color: [PINK, MAGENTA, YELLOW, TEAL],
        gravity: -0.4,
        drag: 0.6,
        shape: 'square',
        spin: [-4, 4],
        intensity: [1.4, 2.4],
      });
      // gravity forgets itself: every slab on the table floats off its slot
      for (const a of adrift) {
        const lift = rand(0.22, 0.46);
        const delay = rand(0, 0.15);
        fx.tween(a.g.position, { y: a.p0.y + lift, duration: 0.9, delay, ease: 'sine.out' });
        fx.tween(a.g.rotation, { x: a.r0.x + rand(-0.3, 0.3), z: a.r0.z + rand(-0.35, 0.35), duration: 0.9, delay, ease: 'sine.out' });
      }
    }, [], T_WHEEL);
    tl.fromTo(wheel.inten, { value: 0 }, { value: 2.2, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_WHEEL);
    tl.set(wheel.head, { value: 1 }, T_WHEEL);
    tl.fromTo(wheel.sweep, { value: 0 }, { value: 1.02, duration: 0.36, ease: 'power2.inOut', immediateRender: false }, T_WHEEL);
    tl.to(wheel.head, { value: 0, duration: 0.15, ease: 'power1.in' }, T_WHEEL + 0.32);
    tl.fromTo(wheel.mesh.scale, { x: 0.7, y: 0.7 }, { x: 1, y: 1, duration: 0.4, ease: 'back.out(1.8)', immediateRender: false }, T_WHEEL);
    tl.fromTo(wheel.mesh.rotation, { z: 0 }, { z: Math.PI * 2.3, duration: T_SNAP - T_WHEEL, ease: 'power2.in', immediateRender: false }, T_WHEEL);
    tl.fromTo(orb, { pt: 1e-4 }, { pt: 3, duration: 3, ease: 'none', immediateRender: false }, T_RIFT + 0.05);
    tl.to(orb, { speed: 1.4, duration: 0.3, ease: 'power1.out' }, T_RIFT);
    tl.call(() => fx.shock(SIG, { strength: 0.014, duration: 0.6, radius: 0.8 }), [], T_WHEEL + 0.3);

    // the giant dissolves out, the rift hangs open behind
    tl.to(giant.reveal, { value: 0, duration: 0.18, ease: 'power2.in' }, T_S4 - 0.2);
    tl.set(giant.mesh, { visible: false }, T_S4);
    tl.to(rift.open, { value: 0.82, duration: 0.6, ease: 'sine.inOut' }, T_S4);
    tl.set(rift.inten, { value: 0.4 }, T_S4);
    tl.set(weird, { v: 0.35 }, T_S4);

    // S4 — AFFARE FATTO?: three-quarter from P1's side, the hand reaches for the lens and burns blue
    c.shot(T_S4, orbit({ target: [-0.42, 1.9, -0.25], yaw: -22, pitch: 4, dist: 2.9, fov: 40 }), {
      to: orbit({ target: [-0.46, 1.9, -0.2], yaw: -16, pitch: 2, dist: 2.4, fov: 38 }),
      hold: T_S5 - T_S4,
      roll: -0.05,
      rollTo: -0.02,
    });
    tl.call(() => {
      fx.key({ color: mixHex(YELLOW, '#FFE9CF', 0.4), intensity: 1.1, angle: 0.3, duration: 0.2 });
      fx.haze(VIOLET, 0.5, 0.3);
      fx.ambience(0.06, 0.2);
      fx.edgeGlow(MAGENTA, 0.15, 0.2);
      fx.sfx('card_whoosh', { volume: 0.35, rate: 0.9 });
    }, [], T_S4);
    // the arm swings towards the camera and straightens: the deal is on the table
    tl.to(bill.armL.root.rotation, { y: 0.8, z: Math.PI + 0.12, duration: 0.18, ease: 'back.out(1.6)' }, T_S4 + 0.04);
    tl.to(bill.armL.end.scale, { x: 1.7, y: 1.5, z: 1.1, duration: 0.15, ease: 'back.out(2)' }, T_S4 + 0.06);
    tl.to(bill.armL.end.scale, { x: 1.15, y: 1, z: 0.75, duration: 0.12 }, T_S5);
    tl.set(orb, { eyeScale: 0.62 }, T_S4);
    tl.set(orb, { eyeScale: 0.85 }, T_S5);
    tl.to(bill.rays, { value: 0.55, duration: 0.15 }, T_S4);
    tl.to(bill.armL.joint.rotation, { z: -0.75, duration: 0.18, ease: 'back.out(1.6)' }, T_S4 + 0.04);
    tl.to(bill.root.rotation, { y: -0.12, duration: 0.25, ease: 'power2.out' }, T_S4 + 0.02);
    tl.to(bill.look.value, { x: -0.22, y: 0.0, duration: 0.08, ease: 'power2.out' }, T_S4 + 0.05);
    let fireStop: (() => void) | null = null;
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.6, rate: 1.2 });
      fx.light(handW, { color: BLUE_FIRE, intensity: 22, attack: 0.06, duration: 0.6, distance: 4 });
      fx.burst({
        count: 30,
        at: handW,
        spread: 0.04,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.6, 2.2] },
        life: [0.2, 0.45],
        size: [0.03, 0.07],
        color: [BLUE_FIRE, BLUE_HOT, HOT],
        gravity: -2,
        drag: 2.2,
        shape: 'ember',
        intensity: [2.4, 3.4],
      });
      fireStop = fx.stream({
        rate: 190,
        duration: T_S5 + 0.4 - T_FIRE,
        count: 0,
        at: handW,
        spread: 0.06,
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.7, 1.5] },
        life: [0.24, 0.4],
        size: [0.13, 0.22],
        endScale: 0.1,
        color: [BLUE_FIRE, '#2D5BFF', '#6FB0FF'],
        gravity: -4,
        drag: 1.5,
        shape: 'smoke',
        intensity: [1.6, 2.4],
      });
      const sparks = fx.stream({
        rate: 90,
        duration: T_S5 + 0.4 - T_FIRE,
        count: 0,
        at: handW,
        spread: 0.04,
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.8, 2.0] },
        life: [0.18, 0.32],
        size: [0.025, 0.05],
        color: [BLUE_HOT, HOT, BLUE_FIRE],
        gravity: -3,
        drag: 1.2,
        shape: 'ember',
        intensity: [2.6, 3.6],
      });
      const core = fireStop;
      fireStop = () => {
        core();
        sparks();
      };
    }, [], T_FIRE);
    tl.to(bill.rim.value, { r: 0.45, g: 0.7, b: 1.0, duration: 0.1 }, T_FIRE);
    c.cutIn(T_FIRE + 0.15, {
      focus: IMG_EYE,
      zoom: 0.17,
      from: 'right',
      y: 0.27,
      height: 0.23,
      slant: 7,
      window: 0.3,
      look: 'color',
      colorA: BILL,
      colorB: INK,
      label: 'AFFARE FATTO?',
      labelFont: 'syne',
      labelColor: INK,
      sublabel: 'una stretta di mano · fiamma blu',
      in: 0.1,
      hold: 0.24,
      out: 0.08,
      seed: 3,
    });

    // S5 — ROSSO: low, dutch, pushing in; Bill loses his temper, turns red, snaps his fingers
    c.shot(T_S5, orbit({ target: [0, 1.85, -0.55], yaw: 12, pitch: -13, dist: 3.6, fov: 46 }), {
      to: orbit({ target: [0, 1.9, -0.55], yaw: 6, pitch: -9, dist: 2.75, fov: 44 }),
      hold: T_SNAP - T_S5,
      roll: -0.11,
      rollTo: -0.04,
      ease: 'power1.in',
    });
    tl.call(() => {
      fireStop?.();
      fx.sfx('mythic_charge', { volume: 0.6, rate: 1.2 });
      fx.sfx('clash_standoff', { volume: 0.32, rate: 0.85 });
      fx.key({ color: RED, intensity: 1.6, angle: 0.24, duration: 0.12 });
      fx.edgeGlow(RED, 0.5, 0.15);
      fx.haze(RED, 1.2, 0.4);
      fx.pedestalGlow(RED, 5, 0.15);
      fx.ambience(0.05, 0.15);
      fx.post('saturation', 1.25, 0.15);
      fx.shake(0.22);
      fx.light(tmp.copy(SIG).setZ(SIG.z + 0.8), { color: RED, intensity: 24, attack: 0.2, duration: 0.5, distance: 8 });
      for (const a of adrift) fx.tween(a.g.rotation, { y: a.r0.y + rand(-0.12, 0.12), duration: 0.08, yoyo: true, repeat: 3 });
    }, [], T_S5);
    tl.to(bill.anger, { value: 1, duration: 0.14, ease: 'power2.out' }, T_S5);
    tl.to(bill.iris.value, { r: 1, g: 0.18, b: 0.12, duration: 0.14 }, T_S5);
    tl.to(bill.rayCol.value, { r: 1, g: 0.16, b: 0.1, duration: 0.14 }, T_S5);
    tl.to(bill.rim.value, { r: 1, g: 0.25, b: 0.15, duration: 0.14 }, T_S5);
    tl.to(giant.heat, { value: 1, duration: 0.14 }, T_S5);
    tl.to(bill.root.scale, { x: BILL_S * 1.32, y: BILL_S * 1.32, z: BILL_S * 1.32, duration: 0.3, ease: 'back.out(2)' }, T_S5);
    tl.to(bill.root.rotation, { y: 0, duration: 0.15, ease: 'power2.out' }, T_S5);
    tl.to(bill.root.position, { y: SIG.y + 0.1, duration: 0.3, ease: 'power2.out' }, T_S5);
    tl.to(bill.rays, { value: 2.5, duration: 0.25 }, T_S5);
    tl.to(bill.glow, { value: 0.85, duration: 0.25 }, T_S5);
    tl.to(bill.charge, { value: 1.3, duration: 0.25 }, T_S5);
    tl.to(bill.slit, { value: 0.32, duration: 0.15 }, T_S5);
    tl.to(bill.look.value, { x: 0, y: 0, duration: 0.06 }, T_S5);
    tl.to(orb, { speed: 3.4, duration: 0.3, ease: 'power2.in' }, T_S5);
    tl.to(weird, { v: 0.8, duration: 0.25, ease: 'power2.in' }, T_S5);
    tl.to(rift.inten, { value: 0.55, duration: 0.15 }, T_S5);
    tl.to(rift.open, { value: 1.05, duration: 0.25, ease: 'power2.out' }, T_S5);
    // the deal arm drops back, the other hand rises for the snap
    tl.to(bill.armL.root.rotation, { y: 0, z: Math.PI - 0.12, duration: 0.14, ease: 'power2.out' }, T_S5);
    tl.to(bill.armL.joint.rotation, { z: Math.PI * 1.5 + 0.45 - (Math.PI - 0.12), duration: 0.14, ease: 'power2.out' }, T_S5);
    tl.to(bill.armR.root.rotation, { z: 0.55, duration: 0.18, ease: 'power2.out' }, T_S5 + 0.1);
    tl.to(bill.armR.joint.rotation, { z: 1.2, duration: 0.18, ease: 'power2.out' }, T_S5 + 0.1);
    c.focusLines(T_S5 + 0.03, { color: '#FF3B2E', inner: 0.4, density: 1.15, opacity: 0.55, in: 0.05, hold: 0.42, out: 0.08 });
    c.cutIn(T_S5 + 0.12, {
      focus: IMG_EYE,
      zoom: 0.115,
      from: 'left',
      y: 0.63,
      height: 0.19,
      slant: -9,
      window: 0.62,
      look: 'duotone',
      colorA: '#2A0000',
      colorB: '#FF3B30',
      in: 0.07,
      hold: 0.18,
      out: 0.07,
      seed: 9,
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.3, rate: 1.3 }), [], T_S5 + 0.12);

    // wind-up: everything holds its breath, he leans back and squints…
    c.ramp(T_WIND, 0.28, { in: 0.04, hold: 0.1, out: 0.1 });
    tl.set(orb, { speed: 0.12 }, T_WIND);
    tl.to(bill.root.rotation, { x: -0.24, duration: 0.07, ease: 'power2.out' }, T_WIND);
    tl.to(bill.lid, { value: 0.4, duration: 0.05, ease: 'power2.out' }, T_WIND);
    tl.to(bill.armR.end.rotation, { z: 0.6, duration: 0.08, ease: 'power2.out' }, T_WIND);
    tl.call(() => {
      fx.ambience(0.0, 0.04);
      fx.post('saturation', 0.7, 0.06);
      fx.sfx('card_whoosh', { volume: 0.28, rate: 0.7 });
    }, [], T_WIND);

    // SNAP
    tl.to(bill.armR.end.rotation, { z: -0.7, duration: 0.03, ease: 'power3.in' }, T_SNAP - 0.03);
    tl.set(weird, { v: 0 }, T_SNAP);
    tl.call(() => fx.sfx('mythic_snap', { volume: 1 }), [], T_SNAP - 0.015);
    tl.call(() => {
      fx.sfx(sigKey, { volume: 1 });
      fx.sfx('vfx_impact', { volume: 0.4, rate: 1.35 });
      fx.hitStop(0.07, 0.05);
      bill.armR.end.getWorldPosition(tmp);
      fx.burst({ count: 1, at: tmp, life: 0.22, size: 0.35, endScale: 0.2, color: HOT, shape: 'star', intensity: 4, spin: 3 });
      // one frame of negative, then a yellow flash (real time, not slowed by the hit-stop)
      fx.post('invert', 1, 0.001, 'none');
      fx.post('saturation', 0, 0.001, 'none');
      const rt = fx.timeline();
      rt.call(() => {
        fx.post('invert', 0, 0.001, 'none');
        fx.post('saturation', 1.15, 0.25);
        // kept light: the hazard strobe right after stacks its own yellow flashes on top
        fx.flash(GOLD_HOT, 0.16, 0.14);
      }, [], 0.045);
      fx.edgeGlow(YELLOW, 0, 0.2);
      fx.haze(YELLOW, 0.4, 0.4);
      fx.shake(0.6);
      fx.fov(7);
      fx.shock(SIG, { strength: 0.045, duration: 0.55, radius: 1.1 });
      fx.ambience(0.0, 0.01);
      fx.key({ intensity: 0.15, duration: 0.02 });
      fx.pedestalKick(30, 1.6);
      fx.shockwave(SIG, { color: YELLOW, radius: 3.2, duration: 0.42, facing: 'camera', intensity: 3.2, thickness: 0.05 });
      fx.shockwave(SIG, { color: PINK, radius: 4.6, duration: 0.55, facing: 'camera', intensity: 1.8, thickness: 0.03, delay: 0.05 });
      fx.shockwave(base, { color: YELLOW, radius: 3.4, duration: 0.5, facing: 'y', intensity: 2.2, thickness: 0.04 });
      fx.light(SIG, { color: GOLD_HOT, intensity: 45, duration: 0.5, distance: 10 });
      fx.burst({
        count: 46,
        at: SIG,
        spread: 0.06,
        velocity: { dir: [0, 0, 1], cone: Math.PI, speed: [3, 8] },
        life: [0.25, 0.55],
        size: [0.03, 0.065],
        color: [YELLOW, GOLD_HOT, HOT],
        drag: 2.4,
        gravity: 2,
        shape: 'shard',
        spin: [-8, 8],
        intensity: [2.4, 3.4],
      });
      fx.burst({
        count: 30,
        at: SIG,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 4.5] },
        life: [0.3, 0.6],
        size: [0.035, 0.07],
        color: [PINK, MAGENTA],
        drag: 2.2,
        shape: 'square',
        spin: [-6, 6],
        intensity: [1.8, 2.6],
      });
      // the table snaps back: everything clatters into its slot
      for (const a of adrift) {
        const d = Math.hypot(a.p0.x - base.x, a.p0.z - base.z);
        const delay = d * 0.02;
        fx.tween(a.g.position, { x: a.p0.x, y: a.p0.y, z: a.p0.z, duration: 0.36, delay, ease: 'bounce.out' });
        fx.tween(a.g.rotation, { x: a.r0.x, y: a.r0.y, z: a.r0.z, duration: 0.3, delay, ease: 'power2.out' });
      }
      fx.sfx('card_place', { volume: 0.35, rate: 1.1, delay: 0.12 });
    }, [], T_SNAP);
    // chroma kick lives on the timeline only (an fx.post here would kill the fade-out below)
    tl.set(post.chroma, { value: 0.02 }, T_SNAP);
    tl.to(post.chroma, { value: 0, duration: 0.3, ease: 'power2.out' }, T_SNAP + 0.02);
    // Bill folds edge-on and collapses into a point; the rift slams shut
    tl.to(bill.root.rotation, { y: Math.PI / 2, x: 0.1, duration: 0.05, ease: 'power2.in' }, T_SNAP - 0.04);
    tl.to(bill.root.scale, { x: 1e-4, y: 1e-4, z: 1e-4, duration: 0.07, ease: 'power3.in' }, T_SNAP);
    tl.set(bill.rays, { value: 0 }, T_SNAP);
    tl.set(bill.charge, { value: 0 }, T_SNAP);
    tl.to(rift.open, { value: 0, duration: 0.1, ease: 'power3.in' }, T_SNAP);
    tl.to(rift.crack, { value: 0, duration: 0.12, ease: 'power2.in' }, T_SNAP);
    tl.set(rift.inten, { value: 0 }, T_SNAP + 0.13);
    tl.set(giant.reveal, { value: 0 }, T_SNAP);
    // the swarm and the wheel are sucked into the vanishing point
    tl.set(orb, { speed: 7 }, T_SNAP);
    tl.fromTo(orb, { gather: 0 }, { gather: 1, duration: 0.14, ease: 'power2.in', immediateRender: false }, T_SNAP);
    tl.to(wheel.mesh.scale, { x: 0.02, y: 0.02, duration: 0.16, ease: 'power3.in' }, T_SNAP);
    tl.to(wheel.mesh.rotation, { z: Math.PI * 2.3 + 1.4, duration: 0.16, ease: 'power2.out' }, T_SNAP);
    tl.to(wheel.inten, { value: 0, duration: 0.16, ease: 'power2.in' }, T_SNAP);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — low hero angle; the slab spins out of the vanishing point under a hazard strobe
    c.shot(T_S6, SHOT.hero({ dist: 3.9, pitch: -8, yaw: 9, fov: 46 }), {
      to: SHOT.hero({ dist: 3.45, pitch: -6, yaw: 3, fov: 44 }),
      hold: T_HERO - T_S6 + 0.12,
      roll: 0.06,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    reveal(ctx, tl, T_S6);
    enterFrom(ctx, tl, T_S6, { offset: [0, 0.22, 0.1], rot: [0, -Math.PI * 2, 0], scale: 0.35, duration: 0.4, ease: 'expo.out' });
    for (const [t, on, flash] of STROBE) {
      tl.set(slab.group, { visible: on }, t);
      tl.call(() => {
        if (on) {
          fx.flash(YELLOW, flash, 0.06);
          fx.ambience(0.45, 0.01);
          fx.key({ color: YELLOW, intensity: 1.5, duration: 0.01 });
          slab.pulse(3.6, 0.2);
        } else {
          fx.ambience(0.0, 0.01);
          fx.key({ intensity: 0.05, duration: 0.01 });
        }
      }, [], t);
    }
    tl.call(() => fx.sfx('vfx_glitch', { volume: 0.4, rate: 1.6 }), [], T_S6 + 0.01);
    // the room returns, warm and gold
    tl.call(() => {
      fx.ambience(0.34, 0.35);
      fx.key({ color: mixHex(YELLOW, '#FFE9CF', 0.6), intensity: 1.1, angle: 0.3, duration: 0.3 });
      fx.post('vignette', 0.95, 0.4);
      fx.post('saturation', 1.05, 0.4);
      fx.pedestalGlow(YELLOW, 2.6, 0.3);
      fx.haze(YELLOW, 0.15, 0.6);
      tmp.copy(rest.position);
      fx.burst({
        count: 18,
        at: tmp,
        spread: [0.6, 0.85, 0.1],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.2, 0.7] },
        life: [0.5, 0.9],
        size: [0.03, 0.055],
        color: [YELLOW, GOLD_HOT],
        gravity: -0.2,
        drag: 1.2,
        shape: 'shard',
        spin: [-3, 3],
        intensity: [1.2, 2],
      });
    }, [], T_ROOM);

    c.heroFrame(T_HERO, { color: GOLD_HOT });
    c.caption(T_S6 + 0.2, {
      speaker: 'Bill Cipher',
      line: "Ricordate: la realtà è un'illusione. Comprate oro! Ciao!",
      original: 'Reality is an illusion, the universe is a hologram, buy gold! Bye!',
      cps: 56,
      hold: 0.42,
    });

    // the straggler: one little pyramid missed the snap — it peeks left, right… and pops
    tl.fromTo(straggler.position, { x: SIG.x, y: SIG.y, z: SIG.z }, { x: peekAt.x, y: peekAt.y, z: peekAt.z, duration: 0.22, ease: 'back.out(2)', immediateRender: false }, T_SNAP + 0.04);
    tl.fromTo(straggler.scale, { x: 1e-4, y: 1e-4, z: 1e-4 }, { x: 0.1, y: 0.1, z: 0.1, duration: 0.12, ease: 'back.out(2.5)', immediateRender: false }, T_SNAP + 0.04);
    tl.fromTo(straggler.rotation, { y: 0, z: 0 }, { y: Math.PI * 3, duration: 0.24, ease: 'power2.out', immediateRender: false }, T_SNAP + 0.04);
    tl.to(straggler.rotation, { z: 0.45, duration: 0.06, ease: 'power2.out' }, T_PEEK);
    tl.to(straggler.rotation, { z: -0.45, duration: 0.08, ease: 'power2.inOut' }, T_PEEK + 0.09);
    tl.to(straggler.rotation, { z: 0, duration: 0.05, ease: 'power2.in' }, T_PEEK + 0.17);
    tl.to(straggler.scale, { x: 0.13, y: 0.07, z: 0.13, duration: 0.03, ease: 'power2.out' }, T_POP - 0.03);
    tl.to(straggler.scale, { x: 1e-4, y: 1e-4, z: 1e-4, duration: 0.05, ease: 'power2.in' }, T_POP);
    tl.call(() => {
      fx.burst({ count: 1, at: peekAt, life: 0.3, size: 0.26, endScale: 0.3, color: GOLD_HOT, shape: 'star', intensity: 2.4, spin: 4 });
      fx.burst({
        count: 10,
        at: peekAt,
        spread: 0.02,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.6] },
        life: [0.2, 0.4],
        size: [0.015, 0.03],
        color: [YELLOW, PINK],
        drag: 2,
        shape: 'star',
        intensity: 2.2,
      });
      fx.sfx('rarity_rare', { volume: 0.35, rate: 1.8 });
    }, [], T_POP);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: Math.max(0.001, END - (T_SETTLE + 0.2)) }, '>');
  },
};

export default weirdmageddon;
