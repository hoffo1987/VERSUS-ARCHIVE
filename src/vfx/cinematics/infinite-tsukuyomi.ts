import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  attribute,
  clamp,
  cos,
  dot,
  float,
  fract,
  length,
  max,
  mix,
  mx_noise_float,
  mx_worley_noise_float,
  normalView,
  positionLocal,
  positionViewDirection,
  positionWorld,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { Slab } from '../../engine/SlabFactory';
import type { CameraPose } from '../../engine/CameraRig';
import { reveal, settle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  MUGEN TSUKUYOMI — Kaguya Ōtsutsuki (Naruto Shippūden)                ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Kaguya does not "attack": she is the world's landlord coming home. The grammar is regal and cold — slow
 *  vertical moves, symmetric frames, whispers instead of shouts — broken by three violent reality cuts.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.92  LOW WIDE, frontal, table height · MOONRISE. The vault goes to night. A huge pale full moon (TSL:
 *                maria, craters, limb darkening, a lavender corona) rises from behind the table horizon between
 *                the pillars, pale motes drifting up towards it; the camera tilts up with it. The whisper of her
 *                awakening on the subtitles — «Hagoromo… Hamura…» (ハゴロモ…ハムラ…), the names of her sons, as she
 *                mistakes Naruto and Sasuke for them. SFX: vfx_cosmic low, mythic_rumble far away.
 *  S2 0.92–1.68  LONG LENS on the moon, filling the frame · THE EYE. The most famous image of the arc: the
 *                Rinne-Sharingan blooms across the moon's face — rings drawing outward, nine tomoe sliding in and
 *                turning — a red ring rolls off the disc and the whole vault is bathed in blood light. 無限月読 in
 *                vertical brush kanji. SFX: mythic_void + a deep rarity_epic shimmer.
 *
 *  II · MANIFESTAZIONE
 *  S3a 1.68–2.22 WIDE, high, symmetric · SHINJU. The eye's light falls on the world: the Rinne-Sharingan is
 *                projected on the table as a red ripple (TSL decal) and KAGUYA herself materialises, enormous,
 *                behind the table — a bone-white duotone poster blooming out of its centre, the eye in the sky
 *                right above the eye on her brow (the moon crowns her). SFX: mythic_rumble, a low whoosh.
 *  S3b 2.22–2.72 3/4 HIGH on the pedestal · THE COCOONS. The God-Tree's pale roots burst along the table edges,
 *                coil the pedestal and BIND EVERY CARD ON THE TABLE (the Infinite Tsukuyomi's cocoons: everyone
 *                caught in the dream), stitched down into their wells. Fighting-game CUT-IN across the
 *                top of the frame: her face, the forehead Rinne-Sharingan ignites red, the Byakugan glint pale —
 *                «輪廻写輪眼». SFX: mythic_charge + rarity_rare (the eye).
 *  S4 2.72–3.50  THREE HARD CUTS · AMENOMINAKA (signature, sfxKey mythic_portal). Kaguya shifts the dimension
 *                three times; every shift is a hard cut to a new angle, a space ripple, a dutch snap, her giant
 *                figure tearing: LAVA (over P1's row: magma fissures, embers, the bound cards straining) → ICE
 *                (over P2's row: frost fissures, falling shards) → DESERT (high crane: a sand gust sweeps the table).
 *  S5 3.50–4.24  LOW, looking up, red moon behind · YOMOTSU HIRASAKA. Back under the red moon: a black-violet
 *                portal tears open above the pedestal, a moonlight column falls on it and the slab steps OUT of the
 *                void (depth-correct), trailing lavender sleeves and white hair. SPEED RAMP (0.3×) on the
 *                ALL-KILLING ASH BONES: a crown of white bone spikes erupts around the pedestal in a wave.
 *
 *  III · HERO FRAME
 *  S6 4.24–5.86  LOW HERO → mythic pose. She touches down, the moon a halo behind the slab; HERO FRAME + title
 *                at 4.44. The moon's eye closes and the moon sets; bones crumble to ash from the tips (glowing
 *                crumble front), the roots release the cards and withdraw into the basalt, the grade drains to a
 *                calm lavender-white… and as the moon's eye closes, hers opens: a red glint on the Rinne-Sharingan
 *                of her forehead. settle 5.66 → 5.86. (Real time ≈ +0.45 s: the ramp on the bones.)
 *
 *  Source nods: the Infinite Tsukuyomi (Rinne-Sharingan reflected on the full moon) · the Shinju's roots wrapping
 *  every living being in the dream · «Hagoromo… Hamura…» · the third eye + Byakugan · Amenominaka (lava / ice /
 *  desert dimensions) · Yomotsu Hirasaka portals · All-Killing Ash Bones · the floating Rabbit Goddess in white.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type FN = THREE.Node<'float'>;
type V3 = readonly [number, number, number];

/* palette */
const RED = '#C80F27';
const RED_HOT = '#FF4A3E';
const INK = '#150206';
const MOON_SHADE = '#8E88AC';
const IVORY = '#F5F2EA';
const BONE = '#EEE8DC';
const BARK = '#E8E3D9';
const VOID = '#06030B';
/** Multiply grade of the Tsukuyomi night (red). */
const BLOOD_GRADE = '#FF7A8A';
const KEY_RED = '#FF2F42';
const ASH = '#8D8994';
const ASH_LIGHT = '#CCC6D2';

/* ── timing (timeline seconds) ─────────────────────────────────────────────────────────────────── */
const T_S2 = 0.92;
const T_EYE = 1.04;
const T_S3 = 1.68;
const T_ROOTS = 1.7;
const T_APP = 1.7;
const T_S3B = 2.22;
const T_CUTIN = 2.26;
const T_SHIFTS = [2.72, 2.98, 3.24] as const;
const T_RETURN = 3.5;
const T_EMERGE = 3.58;
const T_BONES = 3.68;
const T_PORTAL_CLOSE = 4.02;
const T_S6 = 4.24;
const T_LAND = 4.38;
const T_HERO = 4.44;
const T_EYE_CLOSE = 4.54;
const T_FADE = 4.6;
const T_GLINT = 5.02;
const T_SETTLE = 5.66;

/* ── the moon (world units) ────────────────────────────────────────────────────────────────────── */
const MOON_R = 3.6;
const MOON_Z = -14;
const MOON_Y0 = -6;
const MOON_Y1 = 3.9;
/** S3: the moon hangs high, right above Kaguya's head (her brow eye under the eye in the sky). */
const MOON_Y_CROWN = 7.0;
/** S5: behind the portal. S6: a halo behind the landed slab (x follows the low hero camera). */
const MOON_Y_PORTAL = 4.5;
const MOON_HALO: V3 = [1.3, 3.9, MOON_Z];
/** Rinne-Sharingan, in disc units (0 = centre, 1 = limb). */
const EYE_R = 0.9;
const PUPIL_R = 0.075;
const RINGS = [0.25, 0.47, 0.69, 0.88] as const;
const TOMOE_RINGS = [0.25, 0.47, 0.69] as const;

/* ── the eye projected on the table ───────────────────────────────────────────────────────────── */
/** World radius of the projected Rinne-Sharingan (disc unit 1). */
const GROUND_EYE = 6.2;
/** Half size of the decal plane (covers the table). */
const GROUND_HALF = 8.8;

/* the portal she steps out of: above the rest pose, a hair behind it */
const PORTAL_DY = 1.3;
const PORTAL_R = 1.25;
const PORTAL_Z = -0.2;
const SLAB_BEHIND = -0.38;

/* her forehead eye on the portrait (slab-local face coordinates) */
const EYE3 = [-0.014, 0.214] as const;
/**
 * The same marks in public/assets/portraits/kaguya-otsutsuki.webp (fractions from top-left, 640 × 768): the
 * Rinne-Sharingan on her brow, the two Byakugan eyes, and the cut-in framing (brow eye + both eyes).
 */
const IMG_BROW: readonly [number, number] = [0.492, 0.205];
const IMG_EYE_L: readonly [number, number] = [0.365, 0.372];
const IMG_EYE_R: readonly [number, number] = [0.615, 0.367];
const FACE_FOCUS: readonly [number, number] = [0.49, 0.29];
const FACE_ZOOM = 0.3;

/* ── camera ───────────────────────────────────────────────────────────────────────────────────── */
const MOONRISE_A: CameraPose = { position: [0, 0.72, 7.6], target: [0, 2.1, -3.0], fov: 48 };
const MOONRISE_B: CameraPose = { position: [0, 0.8, 7.0], target: [0, 3.25, -3.0], fov: 46 };
const MOON_A: CameraPose = { position: [0.45, 1.4, 6.4], target: [0, MOON_Y1 - 0.1, MOON_Z], fov: 27 };
const MOON_B: CameraPose = { position: [0.3, 1.5, 5.6], target: [0, MOON_Y1, MOON_Z], fov: 22.5 };
const WIDE_A: CameraPose = { position: [0, 3.6, 11.0], target: [0, 2.4, -3.0], fov: 50 };
const WIDE_B: CameraPose = { position: [0, 3.5, 10.2], target: [0, 2.45, -3.0], fov: 49 };
const SHIFT_TARGET: V3 = [0, 0.95, -0.6];

const TAU = Math.PI * 2;

const fresnel = (p: number): FN => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(p);

/**
 * The Rinne-Sharingan's ink (pupil, four concentric rings, nine tomoe — three per inner ring, staggered by a sixth
 * of a turn), in disc units. Rings and tomoe only appear inside the opening radius `eyeR`.
 */
function rinneInk(r: FN, ang: FN, eyeR: FN, spin: FN, w = 1): FN {
  let ink: FN = smoothstep(PUPIL_R, PUPIL_R - 0.025, r);
  for (const R of RINGS) ink = max(ink, smoothstep(0.014 * w, 0.0, abs(r.sub(R))).mul(step(R, eyeR.sub(0.01))));
  const sector = TAU / 3;
  TOMOE_RINGS.forEach((R, k) => {
    const headR = 0.046 + k * 0.007;
    const tailL = headR * 3.4;
    const a = ang.sub(spin).sub((k * Math.PI) / 3);
    const local = fract(a.div(sector)).sub(0.5).mul(sector);
    const s = local.mul(R);
    const dr = r.sub(R);
    const head = smoothstep(headR, headR * 0.65, length(vec2(s, dr)));
    // the comma's tail trails behind the head, thinning and curling outwards
    const back = s.negate();
    const t = clamp(back.div(tailL), 0.0, 1.0);
    const wd = float(1).sub(t).mul(headR * 0.85).add(0.003);
    const curl = dr.sub(t.mul(t).mul(headR * 1.1));
    const tail = smoothstep(wd, wd.mul(0.5), abs(curl)).mul(step(0.0, back)).mul(step(back, tailL));
    const shown = smoothstep(R, R + 0.1, eyeR);
    ink = max(ink, max(head, tail).mul(shown));
  });
  return ink;
}

/* ── the moon: surface + Rinne-Sharingan, billboarded (local +z always faces the lens) ───────────── */

interface Moon {
  sky: THREE.Group;
  op: FU;
  inten: FU;
  bloom: FU;
  spin: FU;
  glow: FU;
  haloCol: CU;
  haloInten: FU;
}

function makeMoon(fx: FxScope, white: string): Moon {
  const op = uniform(0);
  const inten = uniform(1);
  const bloom = uniform(0);
  const spin = uniform(0);
  const glow = uniform(1);
  const cWhite = uniform(new THREE.Color(white));
  const cShade = uniform(new THREE.Color(MOON_SHADE));
  const cRed = uniform(new THREE.Color(RED));
  const cHot = uniform(new THREE.Color(RED_HOT));
  const cInk = uniform(new THREE.Color(INK));

  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: true, fog: false }));
  const p = positionLocal;
  const d = p.xy;
  const r = length(d);
  const limb = clamp(p.z, 0.0, 1.0).pow(0.45);
  // surface: maria, craters (dark bowl + bright rim), fine regolith grain
  const mare = smoothstep(-0.05, 0.5, mx_noise_float(p.mul(1.6).add(vec3(2.3, 0.7, 5.1))));
  const cell = mx_worley_noise_float(p.mul(5.5));
  const bowl = smoothstep(0.24, 0.06, cell);
  const craterRim = smoothstep(0.05, 0.0, abs(cell.sub(0.27)));
  const grain = mx_noise_float(p.mul(22.0)).mul(0.06);
  const shadeMix = clamp(mare.mul(0.5).add(bowl.mul(0.28)).sub(craterRim.mul(0.18)).add(grain), 0.0, 1.0);
  const surface = mix(cWhite, cShade, shadeMix).mul(limb.mul(0.62).add(0.38));

  // the eye opens from the centre
  const eyeR = bloom.mul(EYE_R);
  const opened = smoothstep(0.0, 0.04, bloom);
  const inEye = smoothstep(eyeR, eyeR.sub(0.02), r).mul(opened);
  const iris = mix(cHot, cRed, smoothstep(0.05, EYE_R, r)).mul(glow.mul(1.6));
  const ink = rinneInk(r, atan(d.y, d.x), eyeR, spin);
  const edge = smoothstep(0.035, 0.0, abs(r.sub(eyeR))).mul(opened);
  const eyeCol = mix(iris, cInk, clamp(ink, 0.0, 1.0)).mul(limb.mul(0.35).add(0.65));
  mat.colorNode = mix(surface, eyeCol, inEye).add(cHot.mul(edge.mul(glow).mul(1.4))).mul(inten);
  mat.opacityNode = op;

  const body = new THREE.Mesh(new THREE.SphereGeometry(1, 64, 48), mat);
  body.scale.setScalar(MOON_R);
  body.renderOrder = 3;
  body.frustumCulled = false;

  // corona: soft additive halo behind the disc (the moon covers its centre)
  const haloCol = uniform(new THREE.Color(white));
  const haloInten = uniform(0.55);
  const hmat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  const hr = length(uv().sub(0.5).mul(2.0));
  hmat.colorNode = haloCol.mul(haloInten).mul(inten);
  hmat.opacityNode = clamp(float(1).sub(hr), 0.0, 1.0).pow(2.4).mul(op);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), hmat);
  halo.scale.setScalar(MOON_R * 2 * 2.4);
  halo.position.z = -MOON_R * 0.3;
  halo.renderOrder = 2;
  halo.frustumCulled = false;

  const sky = fx.add(new THREE.Group());
  sky.add(halo, body);
  sky.position.set(0, MOON_Y0, MOON_Z);
  return { sky, op, inten, bloom, spin, glow, haloCol, haloInten };
}

/* ── the eye's light on the world: the Rinne-Sharingan projected on the table as a red ripple ─────── */

interface GroundEye {
  mesh: THREE.Mesh;
  amt: FU;
  open: FU;
  spin: FU;
  time: FU;
}

function makeGroundEye(fx: FxScope, ped: THREE.Vector3): GroundEye {
  const amt = uniform(0);
  const open = uniform(0);
  const spin = uniform(0);
  const time = uniform(0);
  const cHot = uniform(new THREE.Color(RED_HOT));
  const cRed = uniform(new THREE.Color(RED));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  mat.polygonOffset = true;
  mat.polygonOffsetFactor = -2;
  mat.polygonOffsetUnits = -2;
  const d = uv().sub(0.5).mul((2 * GROUND_HALF) / GROUND_EYE);
  const r = length(d);
  const eyeR = open.mul(EYE_R);
  const ink = rinneInk(r, atan(d.y, d.x), eyeR, spin, 1.6);
  const inside = smoothstep(eyeR, eyeR.sub(0.04), r);
  // the opening front, and soft ripples running outward from the pedestal inside it
  const front = smoothstep(0.05, 0.0, abs(r.sub(eyeR))).mul(step(0.001, open));
  const ripple = smoothstep(0.82, 1.0, fract(r.mul(5.0).sub(time.mul(1.4)))).mul(0.35);
  // only on the table top (not in the air past its edges), never on the pedestal
  const wx = abs(positionWorld.x);
  const wz = positionWorld.z;
  const onTable = step(wx, 8.45).mul(step(wz, 2.9)).mul(step(-3.45, wz));
  const clear = smoothstep(0.22, 0.3, r);
  const k = ink.mul(1.25).add(ripple).mul(inside).add(front.mul(1.6)).add(inside.mul(0.06));
  mat.colorNode = mix(cRed, cHot, clamp(ink.add(front), 0.0, 1.0)).mul(2.2);
  mat.opacityNode = clamp(k, 0.0, 1.0).mul(onTable).mul(clear).mul(amt);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(GROUND_HALF * 2, GROUND_HALF * 2), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(ped.x, 0.052, ped.z);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, amt, open, spin, time };
}

/* ── room grade: a multiply sphere around the lens (drawn last, tints everything) ───────────────── */

interface Grade {
  mesh: THREE.Mesh;
  col: CU;
  amt: FU;
}

function makeGrade(fx: FxScope): Grade {
  const col = uniform(new THREE.Color('#FFFFFF'));
  const amt = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.BackSide,
      blending: THREE.MultiplyBlending,
      premultipliedAlpha: true,
      fog: false,
    }),
  );
  mat.colorNode = mix(vec3(1, 1, 1), col, amt);
  mat.opacityNode = float(1);
  const mesh = fx.add(new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), mat));
  mesh.renderOrder = 40;
  mesh.frustumCulled = false;
  return { mesh, col, amt };
}

/* ── God-Tree roots: tubes that grow along their length (one program, per-root timing in attributes) ── */

interface RootSpec {
  curve: THREE.CatmullRomCurve3;
  radius: number;
  start: number;
  dur: number;
  /** a binding root (wraps a card on the table) */
  bind?: boolean;
}

interface Roots {
  growT: FU;
  wither: FU;
  specs: RootSpec[];
}

function rootGeometry(spec: RootSpec): THREE.TubeGeometry {
  const segs = Math.max(24, Math.round(spec.curve.getLength() * 9));
  const radial = 7;
  const geo = new THREE.TubeGeometry(spec.curve, segs, spec.radius, radial, false);
  const n = geo.getAttribute('position').count;
  const center = new Float32Array(n * 3);
  const timing = new Float32Array(n * 2);
  const p = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    spec.curve.getPointAt(i / segs, p);
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      if (k >= n) break;
      center[k * 3] = p.x;
      center[k * 3 + 1] = p.y;
      center[k * 3 + 2] = p.z;
      timing[k * 2] = spec.start;
      timing[k * 2 + 1] = spec.dur;
    }
  }
  geo.setAttribute('center', new THREE.BufferAttribute(center, 3));
  geo.setAttribute('timing', new THREE.BufferAttribute(timing, 2));
  return geo;
}

/**
 * Root paths: along the front, back and side edges of the table (the front/back ones coiling the pedestal base),
 * plus one binding root per card on the table — a helix that dives in and out of the basalt around the slab,
 * stitching it down (the Infinite Tsukuyomi's cocoons). Bindings grow in a wave from the pedestal outwards.
 */
function rootSpecs(ped: THREE.Vector3, cards: readonly Slab[]): RootSpec[] {
  const coil = (pts: [number, number, number][], dir: number): void => {
    const last = pts[pts.length - 1]!;
    const a0 = Math.atan2(last[2] - ped.z, last[0] - ped.x);
    for (let k = 1; k <= 3; k++) {
      const a = a0 + dir * k * 0.32;
      const R = 1.44 - k * 0.02;
      pts.push([ped.x + Math.cos(a) * R, 0.05 + k * 0.055, ped.z + Math.sin(a) * R]);
    }
  };
  const out: RootSpec[] = [];
  const mk = (pts: [number, number, number][], radius: number, start: number, dur: number, bind = false): void => {
    out.push({ curve: new THREE.CatmullRomCurve3(pts.map((q) => new THREE.Vector3(q[0], q[1], q[2])), false, 'centripetal'), radius, start, dur, bind });
  };
  for (const s of [-1, 1]) {
    const front: [number, number, number][] = [
      [s * 9.3, -0.6, 3.0],
      [s * 8.7, -0.04, 2.98],
      [s * 8.0, 0.07, 2.76],
      [s * 6.8, 0.05, 2.7],
      [s * 5.5, 0.1, 2.62],
      [s * 4.2, 0.05, 2.7],
      [s * 2.95, 0.09, 2.56],
      [s * 2.0, 0.06, 2.2],
      [s * 1.45, 0.07, 1.45],
    ];
    coil(front, s);
    mk(front, 0.075, 0.0, 0.62);
    const back: [number, number, number][] = [
      [s * 9.3, -0.6, -3.7],
      [s * 8.75, -0.03, -3.48],
      [s * 7.6, 0.08, -3.3],
      [s * 6.3, 0.05, -3.38],
      [s * 5.0, 0.1, -3.22],
      [s * 3.7, 0.05, -3.3],
      [s * 2.5, 0.08, -3.05],
      [s * 1.5, 0.06, -2.45],
    ];
    coil(back, -s);
    mk(back, 0.07, 0.07, 0.66);
    mk(
      [
        [s * 8.95, -0.5, 2.4],
        [s * 8.4, 0.05, 2.2],
        [s * 8.32, 0.07, 1.0],
        [s * 8.36, 0.05, -0.4],
        [s * 8.3, 0.07, -1.8],
        [s * 8.42, 0.05, -2.9],
      ],
      0.04,
      0.16,
      0.5,
    );
  }
  // the cards on the table: each bound by a root that stitches it down (lying slabs: 1.0 wide in x, 1.6 long in z)
  cards.forEach((card, i) => {
    const c = card.group.position;
    const pts: [number, number, number][] = [];
    const N = 30;
    const turns = 2.3;
    const th0 = -Math.PI / 2 + (i % 3) * 0.7;
    const dirZ = i % 2 ? 1 : -1;
    for (let k = 0; k <= N; k++) {
      const f = k / N;
      const th = th0 + f * turns * TAU;
      pts.push([c.x + Math.cos(th) * 0.64, 0.05 + Math.sin(th) * 0.21, c.z + dirZ * (1.02 - f * 2.04)]);
    }
    const dist = Math.hypot(c.x - ped.x, c.z - ped.z);
    mk(pts, 0.036, Math.min(0.42, 0.12 + dist * 0.035), 0.5, true);
  });
  return out;
}

function makeRoots(fx: FxScope, ped: THREE.Vector3, tipHex: string, cards: readonly Slab[]): Roots {
  const growT = uniform(0);
  const wither = uniform(0);
  const glow = uniform(0.24);
  const bark = uniform(new THREE.Color(BARK));
  const tipCol = uniform(new THREE.Color(tipHex));
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0 }));
  mat.alphaTest = 0.5;
  const center = attribute<'vec3'>('center', 'vec3');
  const timing = attribute<'vec2'>('timing', 'vec2');
  const u = uv().x;
  const g0 = clamp(growT.sub(timing.x).div(timing.y), 0.0, 1.0);
  const g = float(1).sub(float(1).sub(g0).pow(2.0));
  // the growth front; withering pulls it back towards where it came from
  const front = g.mul(1.03).mul(float(1).sub(wither)).sub(0.002);
  const bodyK = smoothstep(front, front.sub(0.1), u);
  const taper = float(1).sub(u.mul(0.65));
  mat.positionNode = mix(center, positionLocal, bodyK.mul(taper).max(0.05));
  mat.opacityNode = step(u, front);
  const grain = mx_noise_float(positionWorld.mul(vec3(2.5, 14.0, 2.5))).mul(0.1).add(0.92);
  mat.colorNode = bark.mul(grain);
  const tip = smoothstep(0.08, 0.0, abs(u.sub(front))).mul(step(0.001, g0));
  mat.emissiveNode = bark.mul(glow.mul(fresnel(2.0).mul(0.7).add(0.3))).add(tipCol.mul(tip.mul(3.0)));

  const specs = rootSpecs(ped, cards);
  const group = fx.add(new THREE.Group());
  for (const spec of specs) {
    const mesh = new THREE.Mesh(rootGeometry(spec), mat);
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    group.add(mesh);
  }
  return { growT, wither, specs };
}

/* ── All-Killing Ash Bones: lathe spikes, curved outwards, crumbling from the tips (alpha-tested) ── */

interface Bone {
  mesh: THREE.Mesh;
  h: number;
  w: number;
  delay: number;
  base: THREE.Vector3;
  tipDir: THREE.Vector3;
}

interface Bones {
  ash: FU;
  list: Bone[];
}

function boneGeometry(): THREE.LatheGeometry {
  const prof: readonly (readonly [number, number])[] = [
    [0.115, -0.08],
    [0.11, 0.0],
    [0.088, 0.07],
    [0.1, 0.13],
    [0.072, 0.22],
    [0.056, 0.38],
    [0.064, 0.5],
    [0.05, 0.62],
    [0.036, 0.78],
    [0.018, 0.92],
    [0.002, 1.0],
  ];
  const geo = new THREE.LatheGeometry(
    prof.map(([x, y]) => new THREE.Vector2(x, y)),
    9,
  );
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const y = Math.max(0, pos.getY(i));
    pos.setX(i, pos.getX(i) + 0.14 * y * y);
  }
  geo.computeVertexNormals();
  return geo;
}

function makeBones(fx: FxScope, ped: THREE.Vector3, emberHex: string): Bones {
  const ash = uniform(-0.05);
  const rim = uniform(0.4);
  const boneCol = uniform(new THREE.Color(BONE));
  const emberCol = uniform(new THREE.Color(emberHex));
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.5, metalness: 0 }));
  mat.alphaTest = 0.5;
  const n = mx_noise_float(positionWorld.mul(7.0)).mul(0.5).add(0.5);
  // tips crumble first
  const keep = n.mul(0.7).add(float(1).sub(positionLocal.y).mul(0.3));
  mat.opacityNode = step(ash, keep);
  mat.colorNode = boneCol.mul(mx_noise_float(positionLocal.mul(vec3(30, 4, 30))).mul(0.06).add(0.94));
  const crumble = smoothstep(0.08, 0.0, keep.sub(ash)).mul(step(0.0, ash));
  mat.emissiveNode = boneCol.mul(fresnel(2.2).mul(rim)).add(emberCol.mul(crumble.mul(4.0)));

  const geo = fx.track(boneGeometry());
  const group = fx.add(new THREE.Group());
  const list: Bone[] = [];
  const N = 14;
  const qYaw = new THREE.Quaternion();
  const qTilt = new THREE.Quaternion();
  const Y = new THREE.Vector3(0, 1, 0);
  const Z = new THREE.Vector3(0, 0, 1);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * TAU + 0.12 + (Math.random() - 0.5) * 0.22;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const rad = 1.48 + Math.random() * 0.32;
    // short ones in front of the slab (never across the portrait), tall ones behind and at the sides
    const h = sa > 0.45 ? 0.5 + Math.random() * 0.18 : (1.0 + Math.random() * 0.45) * (1 - Math.max(0, sa) * 0.25);
    const w = 0.85 + Math.random() * 0.35;
    const tilt = 0.22 + Math.random() * 0.22 + Math.max(0, sa) * 0.15;
    const mesh = new THREE.Mesh(geo, mat);
    mesh.userData.sharedGeometry = true;
    mesh.position.set(ped.x + ca * rad, 0, ped.z + sa * rad);
    qYaw.setFromAxisAngle(Y, -a);
    qTilt.setFromAxisAngle(Z, -tilt);
    mesh.quaternion.copy(qYaw).multiply(qTilt);
    mesh.scale.set(0.3, 0.001, 0.3);
    mesh.visible = false;
    mesh.frustumCulled = false;
    group.add(mesh);
    const tipDir = new THREE.Vector3(0, 1, 0).applyQuaternion(mesh.quaternion);
    // eruption wave: starts behind the pedestal and runs round both sides to the front
    const fromBack = Math.abs(Math.atan2(Math.sin(a + Math.PI / 2), Math.cos(a + Math.PI / 2)));
    list.push({ mesh, h, w, delay: (fromBack / Math.PI) * 0.16, base: mesh.position.clone(), tipDir });
  }
  return { ash, list };
}

/* ── Yomotsu Hirasaka: a black-violet void disc with a swirling lavender rim ────────────────────── */

interface Portal {
  mesh: THREE.Mesh;
  open: FU;
  spin: FU;
}

function makePortal(fx: FxScope, rimHex: string, deepHex: string): Portal {
  const open = uniform(0);
  const spin = uniform(0);
  const inten = uniform(2.6);
  const cRim = uniform(new THREE.Color(rimHex));
  const cVoid = uniform(new THREE.Color(VOID));
  const cDeep = uniform(new THREE.Color(deepHex));
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const ang = atan(q.y, q.x).add(spin);
  const swirl = mx_noise_float(vec3(cos(ang).mul(1.8), sin(ang).mul(1.8), r.mul(5.0).sub(spin.mul(1.5)))).mul(0.5).add(0.5);
  const inner = smoothstep(open, open.sub(0.05), r);
  const rimMask = clamp(smoothstep(0.1, 0.0, abs(r.sub(open))).mul(swirl.mul(0.6).add(0.55)).mul(step(0.01, open)), 0.0, 1.0);
  const voidCol = mix(cVoid, cDeep, swirl.mul(smoothstep(0.0, open.add(0.01), r)).mul(0.35));
  mat.colorNode = mix(voidCol, cRim.mul(inten), rimMask);
  mat.opacityNode = clamp(max(inner.mul(0.97), rimMask), 0.0, 1.0);
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(1, 64), mat);
  mesh.scale.set(PORTAL_R, PORTAL_R, 1);
  mesh.renderOrder = 19;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, open, spin };
}

/**
 * The back wall's central light fissure (x = 0, z ≈ −17) runs right through the rising moon in the frontal shots and
 * makes it read as an ornament hung on a string: a strip of wall-coloured concrete masks it while the moon is up.
 */
function makeFissureMask(fx: FxScope): THREE.Mesh {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#4A4743', roughness: 0.96, metalness: 0 }));
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(0.5, 26), mat));
  mesh.position.set(0, 10, -16.72);
  mesh.visible = false;
  return mesh;
}

/* ── the cutscene ─────────────────────────────────────────────────────────────────────────────── */

const infiniteTsukuyomi: CinematicDef = {
  id: 'infinite-tsukuyomi',
  title: 'TSUKUYOMI INFINITO',
  subtitle: 'Kaguya Ōtsutsuki — Sognate pure: il chakra torna a sua madre.',
  owner: 'kaguya-otsutsuki',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, rest, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const rig = ctx.sm.rig;
    const sigKey = character.vfx.sfxKey || 'mythic_portal';
    const moonWhite = ctx.colors.primaryHex;
    const violet = ctx.colors.secondaryHex;
    const lav = mixHex(violet, '#FFFFFF', 0.38);
    const calmKey = mixHex(moonWhite, '#FFF4E8', 0.35);
    const tmp = new THREE.Vector3();
    const ped = pedestalTop;
    const pedTop: V3 = [ped.x, ped.y + 0.02, ped.z];
    const tableC: V3 = [ped.x, 0.015, ped.z];

    /* ── build everything up-front (materials compile during the prelude) ───────────────── */
    const moon = makeMoon(fx, moonWhite);
    const groundEye = makeGroundEye(fx, ped);
    const grade = makeGrade(fx);
    const roots = makeRoots(fx, ped, lav, tableSlabs);
    const bones = makeBones(fx, ped, lav);
    const portal = makePortal(fx, lav, violet);
    const fissureMask = makeFissureMask(fx);
    const portalPos = new THREE.Vector3(rest.position.x, rest.position.y + PORTAL_DY, rest.position.z + PORTAL_Z);
    portal.mesh.position.copy(portalPos);
    const ripple: V3 = [portalPos.x, portalPos.y, portalPos.z];

    // billboard the moon, keep the grade sphere around the lens, run the ground ripple (no allocation)
    fx.onUpdate((dt) => {
      const cam = fx.camera;
      moon.sky.quaternion.copy(cam.quaternion);
      grade.mesh.position.copy(cam.position);
      groundEye.time.value += dt;
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    tl.set(fissureMask, { visible: true }, 0);
    tl.set(fissureMask, { visible: false }, T_S3B);
    c.blackout(0, { ambience: 0.06, exposure: 0.78, key: 0.3, duration: 0.4 });

    // S1 — MOONRISE: low and wide, the camera tilts up with the rising moon
    c.shot(0, MOONRISE_A, { to: MOONRISE_B, hold: T_S2, ease: 'sine.inOut' });
    tl.call(() => {
      rig.breathing = 0.2;
      fx.key({ color: mixHex(moonWhite, violet, 0.25), intensity: 0.3, angle: 0.36, duration: 0.4 });
      fx.pedestalGlow(violet, 0.9, 0.4);
      fx.edgeGlow(lav, 0.16, 0.5);
      fx.post('saturation', 0.9, 0.4);
      fx.sfx('vfx_cosmic', { volume: 0.55, rate: 0.72 });
      fx.sfx('mythic_rumble', { volume: 0.26, rate: 0.6 });
      // pale motes drifting up off the table towards the moon
      fx.stream({
        rate: 46,
        duration: 1.6,
        count: 0,
        at: [ped.x, 0.2, ped.z - 0.2],
        spread: [6.5, 0.1, 2.6],
        velocity: { dir: [0, 1, -0.2], cone: 0.3, speed: [0.3, 0.8] },
        life: [1.0, 1.6],
        size: [0.014, 0.028],
        color: [IVORY, lav],
        gravity: -0.25,
        drag: 0.5,
        shape: 'dot',
        intensity: [1.2, 2.0],
      });
    }, [], 0);
    tl.fromTo(moon.sky.position, { y: MOON_Y0 }, { y: MOON_Y1, duration: 0.95, ease: 'power2.out', immediateRender: false }, 0);
    tl.fromTo(moon.op, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.out', immediateRender: false }, 0.02);
    // her waking whisper: the names of her sons
    c.caption(0.3, { speaker: 'Kaguya Ōtsutsuki', line: 'Hagoromo… Hamura…', original: 'ハゴロモ…ハムラ…', cps: 20, hold: 0.75 });

    // S2 — THE EYE: long lens on the moon, the Rinne-Sharingan blooms across it
    c.shot(T_S2, MOON_A, { to: MOON_B, hold: T_S3 - T_S2 + 0.05, ease: 'sine.out', roll: 0.035, rollTo: -0.015 });
    tl.call(() => {
      fx.sfx('mythic_void', { volume: 0.7, rate: 0.9 });
      fx.sfx('rarity_epic', { volume: 0.3, rate: 0.6, delay: 0.05 });
      fx.shockwave(moon.sky.position, { facing: 'camera', radius: 10, color: RED_HOT, thickness: 0.025, intensity: 1.6, duration: 0.7 });
      fx.key({ color: KEY_RED, intensity: 0.95, angle: 0.44, duration: 0.3 });
      fx.ambience(0.1, 0.3);
      fx.edgeGlow(RED, 0.42, 0.3);
      fx.haze(RED, 1.1, 1.0);
      fx.pedestalGlow(RED, 2.4, 0.3);
      fx.post('saturation', 1.1, 0.4);
      fx.light([0, 3.5, -4.5], { color: RED, intensity: 60, distance: 22, attack: 0.3, duration: 1.4, ease: 'power1.in' });
      fx.flash(RED, 0.12, 0.4);
    }, [], T_EYE);
    tl.fromTo(moon.bloom, { value: 0 }, { value: 1, duration: 0.42, ease: 'power2.out', immediateRender: false }, T_EYE);
    tl.fromTo(moon.glow, { value: 2.4 }, { value: 1, duration: 0.6, ease: 'power2.out', immediateRender: false }, T_EYE);
    tl.fromTo(moon.spin, { value: -0.8 }, { value: 4.2, duration: T_EYE_CLOSE + 0.3 - T_EYE, ease: 'power1.out', immediateRender: false }, T_EYE);
    tl.call(() => moon.haloCol.value.set(RED_HOT), [], T_EYE);
    tl.fromTo(moon.haloInten, { value: 0.55 }, { value: 1.1, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_EYE);
    tl.call(() => grade.col.value.set(BLOOD_GRADE), [], T_EYE);
    tl.fromTo(grade.amt, { value: 0 }, { value: 0.55, duration: 0.35, ease: 'power2.out', immediateRender: false }, T_EYE);
    {
      // 無限月読, vertical brush kanji down the right of the frame
      const k = c.stamp(T_EYE + 0.1, { text: '無\n限\n月\n読', font: 'cjk', x: 0.875, y: 0.5, size: 0.095, color: '#FF5E52', enter: 'fade', hold: 0.26, out: 0.12 });
      k.style.whiteSpace = 'pre';
      k.style.lineHeight = '1.08';
      k.style.textShadow = '0 0 22px rgba(200,15,39,0.75)';
    }

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3a — SHINJU: wide and symmetric; the moon crowns the frame, Kaguya towers beneath it, the eye on the table
    c.shot(T_S3, WIDE_A, { to: WIDE_B, hold: T_S3B - T_S3 + 0.04, ease: 'sine.inOut' });
    // S3b — 3/4 high on the pedestal: the roots coil it and stitch the cards down; the cut-in crosses the top
    c.shot(T_S3B, orbit({ target: [1.1, 0.3, 0.1], yaw: 36, pitch: 30, dist: 4.8, fov: 42 }), {
      to: orbit({ target: [1.0, 0.3, 0.0], yaw: 27, pitch: 27, dist: 4.3, fov: 42 }),
      hold: T_SHIFTS[0] - T_S3B + 0.04,
      ease: 'sine.inOut',
      roll: 0.05,
      rollTo: 0.02,
    });
    tl.set(moon.sky.position, { x: 0, y: MOON_Y_CROWN, z: MOON_Z }, T_S3);
    const app = c.apparition(T_APP, {
      look: 'duotone',
      colorA: '#16040C',
      colorB: '#ECE5F5',
      at: [0, 1.27, -3.9],
      height: 6.6,
      from: 'center',
      in: 0.42,
      hold: 0.72,
      out: 0.4,
      rise: 0.3,
      scaleFrom: 0.94,
      intensity: 0.84,
      renderOrder: 4,
    });
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.42, rate: 0.95 });
      fx.sfx('card_whoosh', { volume: 0.25, rate: 0.6 });
      fx.light([0, 2.8, -3.2], { color: IVORY, intensity: 9, distance: 8, attack: 0.3, duration: 0.9 });
    }, [], T_S3);
    // the eye's light falls on the table: the Rinne-Sharingan ripples out from the pedestal
    tl.set(groundEye.mesh, { visible: true }, T_S3);
    tl.set(groundEye.mesh, { visible: false }, T_SHIFTS[0] + 0.2);
    tl.fromTo(groundEye.amt, { value: 0 }, { value: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_S3);
    tl.fromTo(groundEye.open, { value: 0 }, { value: 1, duration: 0.7, ease: 'power2.out', immediateRender: false }, T_S3);
    tl.fromTo(groundEye.spin, { value: 0 }, { value: 1.6, duration: T_RETURN - T_S3, ease: 'none', immediateRender: false }, T_S3);
    tl.to(groundEye.amt, { value: 0, duration: 0.18, ease: 'power1.in' }, T_SHIFTS[0] - 0.02);

    // the God-Tree's roots: along the edges, round the pedestal, and over every card on the table
    tl.fromTo(roots.growT, { value: 0 }, { value: 1, duration: 1.0, ease: 'none', immediateRender: false }, T_ROOTS);
    for (const spec of roots.specs) {
      const marks = spec.bind ? [0.35, 0.8] : [0.2, 0.45, 0.7, 0.95];
      for (const f of marks) {
        const t = T_ROOTS + spec.start + spec.dur * (1 - Math.sqrt(1 - f));
        const at = spec.curve.getPointAt(Math.min(1, f * 1.03));
        if (at.y < -0.1) continue;
        tl.call(() => {
          fx.burst({
            count: spec.bind ? 3 : 4,
            at,
            spread: 0.04,
            velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.6, 1.6] },
            life: [0.3, 0.55],
            size: [0.02, 0.04],
            color: [BARK, IVORY],
            gravity: 4,
            drag: 1.5,
            shape: 'shard',
            spin: [-6, 6],
            blend: 'alpha',
            intensity: 0.9,
          });
          if (!spec.bind)
            fx.burst({
              count: 2,
              at,
              spread: 0.06,
              velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.1, 0.35] },
              life: [0.5, 0.8],
              size: [0.12, 0.22],
              endScale: 2,
              color: [ASH, ASH_LIGHT],
              drag: 2,
              shape: 'smoke',
              blend: 'alpha',
              intensity: 0.35,
            });
        }, [], t);
      }
    }
    // CUT-IN: her face — the brow eye ignites red, the Byakugan glint pale
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: FACE_ZOOM,
      from: 'right',
      y: 0.3,
      height: 0.23,
      slant: 4,
      look: 'color',
      colorA: '#1C0409',
      colorB: RED_HOT,
      label: '輪廻写輪眼',
      labelFont: 'cjk',
      // trailing no-break spaces keep the right-aligned sublabel clear of the slanted portrait window
      sublabel: 'il terzo occhio\u00A0\u00A0\u00A0',
      in: 0.1,
      hold: 0.3,
      out: 0.1,
      seed: 7,
    });
    {
      const imgW = band.geom.imgW;
      const glow = (at: readonly [number, number], w: number, h: number, bg: string): HTMLDivElement => {
        const p = band.toWindow(at[0], at[1]);
        return el(
          'div',
          {
            position: 'absolute',
            left: `${p.x - w / 2}px`,
            top: `${p.y - h / 2}px`,
            width: `${w}px`,
            height: `${h}px`,
            borderRadius: '50%',
            background: bg,
            mixBlendMode: 'screen',
            opacity: '0',
          },
          band.art,
        );
      };
      const brow = glow(IMG_BROW, imgW * 0.11, imgW * 0.13, 'radial-gradient(ellipse at center, #FFE2DA 0%, #FF4A3E 30%, rgba(200,15,39,0.7) 55%, rgba(200,15,39,0) 75%)');
      const eyes = [IMG_EYE_L, IMG_EYE_R].map((e) =>
        glow(e, imgW * 0.1, imgW * 0.045, 'radial-gradient(ellipse at center, #FFFFFF 0%, #EDE6FF 30%, rgba(186,160,240,0.6) 55%, rgba(186,160,240,0) 75%)'),
      );
      const tOn = T_CUTIN + 0.12;
      tl.fromTo(brow, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(brow, { scale: 1.3, duration: 0.16, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.08);
      tl.fromTo(eyes, { opacity: 0, scaleX: 0.2 }, { opacity: 0.9, scaleX: 1, duration: 0.1, ease: 'power3.out', immediateRender: false }, tOn + 0.06);
      tl.to(eyes, { opacity: 0, duration: 0.18, ease: 'power1.in' }, tOn + 0.2);
    }
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.32, rate: 0.78 });
      fx.sfx('card_whoosh', { volume: 0.3, rate: 1.1 });
    }, [], T_CUTIN);
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.4, rate: 0.7 }), [], T_CUTIN + 0.15);

    // S4 — AMENOMINAKA: three dimension shifts, three hard cuts
    interface Dimension {
      from: CameraPose;
      to: CameraPose;
      roll: number;
      grade: string;
      amount: number;
      key: string;
      glow: string;
      fov: number;
      extra: () => void;
    }
    // each world is wiped by the next hard cut: its fissures must not survive into the next dimension
    let worldCrack: { dispose(): void } | null = null;
    const dims: readonly Dimension[] = [
      {
        // LAVA — over P1's row
        from: orbit({ target: SHIFT_TARGET, yaw: -60, pitch: 13, dist: 7.6, fov: 38 }),
        to: orbit({ target: SHIFT_TARGET, yaw: -54, pitch: 11, dist: 6.9, fov: 38 }),
        roll: 0.06,
        grade: '#FFB255',
        amount: 0.86,
        key: '#FF7A1E',
        glow: '#FF6A14',
        fov: 3,
        extra: () => {
          fx.sfx(sigKey, { volume: 1 });
          fx.sfx('vfx_flame', { volume: 0.5, rate: 1.1 });
          fx.haze('#FF5A14', 1.2, 0.2);
          worldCrack = fx.crack(tableC, { color: '#FF6A1F', radius: 4.2, duration: 0.5, intensity: 5, scale: 2.6 });
          fx.burst({
            count: 130,
            at: [0, 0.1, -0.2],
            spread: [7.5, 0.05, 2.8],
            velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1.5, 4] },
            life: [0.24, 0.4],
            size: [0.02, 0.045],
            color: ['#FF6A1F', '#FFB347', '#FF3A10'],
            gravity: -1.5,
            drag: 1.2,
            shape: 'ember',
            hot: 0.6,
            intensity: [2.5, 4],
          });
          // reality lurches: the bound cards strain against their roots
          for (const s of tableSlabs) {
            const p = s.group.position;
            const dist = Math.hypot(p.x - ped.x, p.z - ped.z);
            fx.jolt(s.group, { height: 0.07 + Math.random() * 0.05, tilt: 0.1, duration: 0.34, delay: dist * 0.012 });
          }
        },
      },
      {
        // ICE — over P2's row
        from: orbit({ target: SHIFT_TARGET, yaw: 62, pitch: 18, dist: 7.4, fov: 38 }),
        to: orbit({ target: SHIFT_TARGET, yaw: 56, pitch: 16, dist: 6.8, fov: 38 }),
        roll: -0.06,
        grade: '#86C8FF',
        amount: 0.8,
        key: '#BDE6FF',
        glow: '#8FD4FF',
        fov: -2.5,
        extra: () => {
          fx.sfx('vfx_frost', { volume: 0.9 });
          fx.sfx('card_whoosh', { volume: 0.3, rate: 1.35 });
          worldCrack = fx.crack(tableC, { color: '#BFE6FF', radius: 3.0, duration: 0.4, intensity: 2.4, scale: 4.2 });
          fx.shockwave(tableC, { facing: 'y', radius: 4.6, color: '#CFEFFF', thickness: 0.03, intensity: 2, duration: 0.4 });
          fx.burst({
            count: 70,
            at: [0, 4.5, -0.5],
            spread: [6, 0.8, 2.5],
            velocity: { dir: [0, -1, 0], cone: 0.3, speed: [2, 5] },
            life: [0.24, 0.36],
            size: [0.03, 0.06],
            color: ['#DFF4FF', '#9FD8FF', '#FFFFFF'],
            gravity: 6,
            drag: 0.6,
            shape: 'shard',
            solid: 'glass',
            spin: [-8, 8],
            intensity: [2, 3],
          });
        },
      },
      {
        // DESERT — high crane, the gust sweeps the whole table
        from: orbit({ target: [0, 0.4, -0.5], yaw: -14, pitch: 44, dist: 9.6, fov: 44 }),
        to: orbit({ target: [0, 0.4, -0.5], yaw: -6, pitch: 47, dist: 8.9, fov: 44 }),
        roll: 0.035,
        grade: '#F2DCA6',
        amount: 0.82,
        key: '#FFE0A0',
        glow: '#D9B060',
        fov: 2.5,
        extra: () => {
          fx.sfx('vfx_stealth', { volume: 0.55, rate: 0.8 });
          fx.sfx('card_whoosh', { volume: 0.3, rate: 1.15 });
          fx.burst({
            count: 90,
            at: [-4.5, 0.4, -0.5],
            spread: [3, 0.4, 3],
            velocity: { dir: [1, 0.05, 0], cone: 0.25, speed: [7, 12] },
            life: [0.4, 0.7],
            size: [0.4, 0.75],
            endScale: 2.2,
            color: ['#C9A15A', '#B08848', '#E0C080'],
            drag: 1.5,
            shape: 'smoke',
            blend: 'alpha',
            intensity: 0.55,
          });
          fx.burst({
            count: 60,
            at: [-5, 0.25, -0.5],
            spread: [3, 0.25, 3],
            velocity: { dir: [1, 0.08, 0], cone: 0.2, speed: [9, 15] },
            life: [0.25, 0.5],
            size: [0.015, 0.03],
            color: ['#E8CC8A', '#C9A15A'],
            drag: 1,
            gravity: 1.5,
            shape: 'dot',
            stretch: 0.05,
            blend: 'alpha',
            intensity: 0.9,
          });
        },
      },
    ];
    dims.forEach((d, i) => {
      const t = T_SHIFTS[i]!;
      const next = i < dims.length - 1 ? T_SHIFTS[i + 1]! : T_RETURN;
      c.shot(t, d.from, { to: d.to, hold: next - t + 0.02, ease: 'power2.out', roll: d.roll, rollTo: d.roll * 0.4 });
      tl.call(() => {
        worldCrack?.dispose();
        worldCrack = null;
        grade.col.value.set(d.grade);
        grade.amt.value = d.amount;
        fx.key({ color: d.key, intensity: 1.15, angle: 0.5, duration: 0.03 });
        fx.edgeGlow(d.glow, 0.45, 0.04);
        fx.flash(d.glow, 0.18, 0.16);
        fx.haze(d.glow, 0.9, 0.35);
        fx.pedestalGlow(d.glow, 4, 0.04);
        fx.light([0, 1.2, 0.4], { color: d.glow, intensity: 38, distance: 16, duration: 0.3 });
        // the space ripple: refraction ring + a thin ring where the portal will open
        fx.shock(ripple, { strength: 0.045, radius: 1.05, duration: 0.42 });
        fx.shockwave(ripple, { facing: 'camera', radius: 3.8, color: d.glow, thickness: 0.035, intensity: 1.8, duration: 0.36 });
        fx.fov(d.fov);
        fx.shake(0.18);
        d.extra();
      }, [], t);
      // her giant figure tears with every shift of reality
      tl.to(app.glitch, { value: 0.7, duration: 0.02 }, t);
      tl.to(app.glitch, { value: 0.06, duration: 0.18, ease: 'power2.out' }, t + 0.05);
    });

    // S5 — YOMOTSU HIRASAKA: back under the red moon; the portal opens and she steps out
    const RETURN_A = orbit({ target: [0, 2.3, -0.6], yaw: 12, pitch: -16, dist: 4.6, fov: 50 });
    const RETURN_B = orbit({ target: [0, 2.0, -0.6], yaw: 5, pitch: -11, dist: 4.0, fov: 48 });
    c.shot(T_RETURN, RETURN_A, {
      to: RETURN_B,
      hold: T_S6 - T_RETURN + 0.05,
      ease: 'sine.inOut',
      roll: -0.06,
      rollTo: -0.02,
    });
    tl.set(moon.sky.position, { x: 0, y: MOON_Y_PORTAL, z: MOON_Z }, T_RETURN);
    tl.call(() => {
      worldCrack?.dispose();
      worldCrack = null;
      grade.col.value.set(BLOOD_GRADE);
      grade.amt.value = 0.45;
      fx.flash(lav, 0.2, 0.25);
      fx.key({ color: mixHex(lav, '#FFFFFF', 0.4), intensity: 1.0, angle: 0.26, duration: 0.25 });
      fx.edgeGlow(violet, 0.3, 0.2);
      fx.pedestalGlow(lav, 3, 0.2);
      fx.haze(RED, 0.8, 0.8);
      fx.shock(ripple, { strength: 0.03, radius: 0.8, duration: 0.4 });
      fx.sfx('mythic_portal', { volume: 0.5, rate: 0.78 });
      portal.mesh.visible = true;
      // face the lens of this shot (the rig applies the cut on the next frame)
      portal.mesh.lookAt(RETURN_B.position[0], RETURN_B.position[1], RETURN_B.position[2]);
      fx.light(ripple, { color: lav, intensity: 18, distance: 7, attack: 0.08, duration: 0.6 });
    }, [], T_RETURN);
    tl.fromTo(portal.open, { value: 0 }, { value: 0.86, duration: 0.16, ease: 'expo.out', immediateRender: false }, T_RETURN);
    tl.fromTo(portal.spin, { value: 0 }, { value: 4, duration: T_PORTAL_CLOSE + 0.2 - T_RETURN, ease: 'none', immediateRender: false }, T_RETURN);
    tl.to(portal.open, { value: 0, duration: 0.18, ease: 'power2.in' }, T_PORTAL_CLOSE);
    tl.set(portal.mesh, { visible: false }, T_PORTAL_CLOSE + 0.2);

    // the slab waits inside the void, then steps forward through it and glides down
    tl.set(slab.group.position, { x: rest.position.x, y: portalPos.y, z: rest.position.z + SLAB_BEHIND }, T_RETURN);
    tl.set(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z }, T_RETURN);
    reveal(ctx, tl, T_RETURN + 0.07);
    tl.to(slab.group.position, { y: portalPos.y - 0.3, z: rest.position.z + 0.3, duration: 0.28, ease: 'power2.out' }, T_EMERGE);
    tl.to(slab.group.position, { y: rest.position.y, z: rest.position.z, duration: T_LAND - T_EMERGE - 0.28, ease: 'sine.inOut' }, '>');
    tl.to(slab.group.rotation, { x: rest.rotation.x - 0.1, y: rest.rotation.y + 0.18, z: rest.rotation.z + 0.03, duration: 0.32, ease: 'sine.out' }, T_EMERGE);
    tl.to(slab.group.rotation, { x: rest.rotation.x, y: rest.rotation.y, z: rest.rotation.z, duration: T_LAND - T_EMERGE - 0.32, ease: 'sine.inOut' }, '>');
    tl.to(slab.body.rotation, { z: -0.04, duration: 0.34, ease: 'sine.inOut' }, T_EMERGE);
    tl.to(slab.body.rotation, { z: 0, duration: 0.34, ease: 'sine.inOut' }, '>');

    let stopTrails: ((fade?: number) => void)[] = [];
    tl.call(() => {
      slab.pulse(3, 0.8);
      fx.sfx('card_whoosh', { volume: 0.35, rate: 0.7 });
      fx.pillar(pedTop, { color: mixHex(moonWhite, lav, 0.35), radius: 0.5, height: 6.5, duration: 0.95, intensity: 0.45, swirl: 0.3 });
      // pale feathers of light drifting out of the portal
      fx.burst({
        count: 20,
        at: ripple,
        spread: 0.5,
        velocity: { dir: [0, 0.3, 1], cone: 1.2, speed: [0.4, 1.4] },
        life: [1.0, 1.5],
        size: [0.05, 0.09],
        color: [IVORY, '#DCD3F2'],
        gravity: 0.5,
        drag: 1.6,
        shape: 'feather',
        spin: [-3, 3],
        blend: 'alpha',
        intensity: [0.7, 0.95],
      });
    }, [], T_EMERGE);
    tl.call(() => {
      // lavender sleeves from the bottom corners, white hair streamers from the top ones
      stopTrails = [
        fx.trail(slab.group, { color: lav, width: 0.07, length: 28, intensity: 1.6, offset: [-0.46, -0.74, 0] }),
        fx.trail(slab.group, { color: lav, width: 0.07, length: 28, intensity: 1.6, offset: [0.46, -0.74, 0] }),
        fx.trail(slab.group, { color: IVORY, width: 0.11, length: 34, intensity: 0.8, offset: [-0.4, 0.76, -0.03] }),
        fx.trail(slab.group, { color: IVORY, width: 0.11, length: 34, intensity: 0.8, offset: [0.4, 0.76, -0.03] }),
      ];
    }, [], T_EMERGE + 0.08);
    tl.call(() => {
      for (const stop of stopTrails) stop(0.32);
    }, [], T_LAND - 0.06);

    // ALL-KILLING ASH BONES — in slow motion
    c.ramp(T_BONES - 0.02, 0.3, { in: 0.05, hold: 0.3, out: 0.22 });
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.55, rate: 0.75 });
      fx.sfx('vfx_impact', { volume: 0.45, rate: 1.2 });
      fx.shockwave(tableC, { facing: 'y', radius: 2.8, color: BONE, thickness: 0.04, intensity: 1.5, duration: 0.45 });
      fx.light([ped.x, 0.8, ped.z + 1.2], { color: IVORY, intensity: 20, distance: 8, duration: 0.4 });
      fx.shake(0.22);
    }, [], T_BONES);
    for (const b of bones.list) {
      const t = T_BONES + b.delay;
      tl.set(b.mesh, { visible: true }, t);
      tl.fromTo(b.mesh.scale, { x: 0.3, y: 0.001, z: 0.3 }, { x: b.w, y: b.h, z: b.w, duration: 0.2, ease: 'back.out(2.2)', immediateRender: false }, t);
      tl.call(() => {
        fx.burst({
          count: 6,
          at: b.base,
          spread: 0.08,
          velocity: { dir: b.tipDir, cone: 0.9, speed: [1.2, 3] },
          life: [0.3, 0.6],
          size: [0.02, 0.045],
          color: [BONE, IVORY],
          gravity: 6,
          drag: 1.2,
          shape: 'shard',
          spin: [-8, 8],
          blend: 'alpha',
          intensity: 0.95,
        });
        fx.burst({
          count: 3,
          at: b.base,
          spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.3, 0.8] },
          life: [0.5, 0.8],
          size: [0.14, 0.26],
          endScale: 2.2,
          color: [ASH, ASH_LIGHT],
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.4,
        });
      }, [], t);
    }

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — low hero angle, the pale moon a halo behind the slab, rising to the mythic pose
    c.shot(T_S6, SHOT.hero({ yaw: -8, pitch: -8, dist: 3.9, fov: 46 }), {
      to: SHOT.hero({ yaw: -3, pitch: -6, dist: 3.6, fov: 44 }),
      hold: T_HERO - T_S6 + 0.12,
      ease: 'power2.out',
      roll: -0.04,
      rollTo: 0,
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.1, 'power2.inOut');
    c.lightsUp(T_S6, { ambience: 0.2, exposure: 0.95, key: 1.0, duration: 0.3 });
    tl.call(() => {
      fx.haze(lav, 0.7, 0.8);
      fx.edgeGlow(lav, 0.18, 0.3);
      moon.haloCol.value.set(moonWhite);
    }, [], T_S6);
    // the moon slips behind her as a halo, dimmed so the portrait stays the brightest thing in frame
    tl.set(moon.sky.position, { x: MOON_HALO[0], y: MOON_HALO[1], z: MOON_HALO[2] }, T_S6);
    tl.to(moon.inten, { value: 0.68, duration: 0.4, ease: 'power1.out' }, T_S6);
    tl.to(moon.sky.position, { x: 0, duration: T_SETTLE - T_HERO - 0.1, ease: 'power2.inOut' }, T_HERO + 0.14);
    tl.to(grade.amt, { value: 0, duration: 0.45, ease: 'power1.inOut' }, T_S6);

    // she touches down
    tl.to(slab.body.position, { y: -0.035, duration: 0.1, ease: 'power2.out' }, T_LAND - 0.02);
    tl.to(slab.body.position, { y: 0, duration: 0.12, ease: 'sine.out' }, '>');
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.45, rate: 0.92 });
      fx.shockwave(pedTop, { color: lav, radius: 2.0, facing: 'y', intensity: 1.3, thickness: 0.04, duration: 0.55 });
      fx.burst({
        count: 18,
        at: pedTop,
        ring: { radius: [0.5, 0.9] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.9], swirl: [0.3, 0.8] },
        life: [0.6, 1.0],
        size: [0.012, 0.026],
        color: [lav, IVORY],
        gravity: -0.4,
        drag: 0.9,
        shape: 'dot',
        intensity: [1.4, 2.2],
      });
    }, [], T_LAND);

    c.heroFrame(T_HERO, { flareColor: '#F1EAFF' });
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.3, rate: 0.82 }), [], T_HERO);

    // the moon closes its eye and sets; bones to ash, roots release the cards and withdraw
    tl.to(moon.bloom, { value: 0, duration: 0.32, ease: 'power2.in' }, T_EYE_CLOSE);
    tl.to(moon.haloInten, { value: 0.4, duration: 0.3, ease: 'power1.in' }, T_EYE_CLOSE);
    tl.to(moon.sky.position, { y: MOON_HALO[1] - 2.4, duration: 0.6, ease: 'power2.in' }, T_FADE + 0.04);
    tl.to(moon.op, { value: 0, duration: 0.55, ease: 'power1.in' }, T_FADE + 0.04);
    // (it writes depth: even unseen it would cut the shaft of light behind it)
    tl.set(moon.sky, { visible: false }, T_FADE + 0.64);
    tl.to(roots.wither, { value: 1, duration: 0.45, ease: 'power2.in' }, T_FADE);
    tl.to(bones.ash, { value: 1.05, duration: 0.45, ease: 'power1.in' }, T_FADE);
    for (const [dt, upper] of [
      [0.04, true],
      [0.2, false],
    ] as const) {
      tl.call(() => {
        for (const b of bones.list) {
          tmp.copy(b.base).addScaledVector(b.tipDir, b.h * (upper ? 0.75 : 0.35));
          fx.burst({
            count: 3,
            at: tmp,
            spread: 0.12,
            velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.3, 0.9], swirl: [0.4, 1.0] },
            life: [0.6, 1.0],
            size: [0.12, 0.24],
            endScale: 2.4,
            color: [ASH, ASH_LIGHT],
            gravity: -0.4,
            drag: 1.5,
            shape: 'smoke',
            blend: 'alpha',
            intensity: 0.5,
          });
          fx.burst({
            count: 4,
            at: tmp,
            spread: 0.15,
            velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.4, 1.2] },
            life: [0.5, 0.9],
            size: [0.012, 0.024],
            color: [lav, IVORY],
            gravity: -1,
            drag: 1,
            shape: 'ember',
            intensity: [1.6, 2.4],
          });
        }
      }, [], T_FADE + dt);
    }
    tl.call(() => fx.sfx('vfx_stealth', { volume: 0.3, rate: 1.35 }), [], T_FADE + 0.04);

    // calm, readable light for the portrait
    tl.call(() => {
      fx.key({ color: calmKey, intensity: 1.05, angle: 0.26, duration: 0.35 });
      fx.ambience(0.22, 0.4);
      fx.edgeGlow(lav, 0.1, 0.4);
      fx.pedestalGlow(lav, 2, 0.4);
      fx.post('saturation', 1.0, 0.4);
      fx.post('vignette', 0.85, 0.4);
    }, [], T_FADE + 0.2);

    // …as the moon's eye closes, hers opens
    tl.call(() => {
      portraitPoint(ctx, EYE3[0], EYE3[1], 0.1, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.36, size: 0.2, endScale: 0.25, color: RED_HOT, shape: 'star', intensity: 2.6, spin: 2.5 });
      fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.07, endScale: 4.0, color: RED, shape: 'ring', intensity: 2.2 });
      fx.light(tmp, { color: RED_HOT, intensity: 6, distance: 3, duration: 0.3 });
      fx.sfx('rarity_rare', { volume: 0.38, rate: 0.72 });
    }, [], T_GLINT);

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default infiniteTsukuyomi;
