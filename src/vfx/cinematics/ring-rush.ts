import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  dot,
  length,
  max,
  smoothstep,
  step,
  atan,
  fract,
  mix,
  sin,
  texture,
  positionWorld,
  mx_noise_float,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { BurstOptions } from '../particles';
import { reveal, settle, slabPoint, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot, BAR, OVERLAY_FONTS } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  CORSA AGLI ANELLI — Sonic the Hedgehog                         ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  A whole Sonic "act" played on the Monolith Table: ring line → spin dash → loop-de-loop → spring → TITLE
 *  SCREEN → homing attack through the special-stage ring → end-of-act signpost → Super Sonic.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.72  LOW, ALONG THE FRONT LANE · THE RING LINE. The vault goes dark. A dashed racing line draws itself
 *                down the travertine lane and a trail of gold rings pops in one after another, receding towards a
 *                vertical LOOP in front of the pedestal (every ring a tiny shimmer). A Mania-style HUD fades in,
 *                top left: TIME 0'00"00 · RINGS 0. Nobody is here yet.
 *  S2 0.72–1.42  EXTREME CLOSE-UP, TABLE HEIGHT · SPIN DASH. Pop! — a blue spin-ball at the start of the lane. It
 *                revs three times (each rev a JUMP CUT closer, rev whine climbing, travertine dust blasted backwards,
 *                quills smearing into a circular saw). Fighting-game CUT-IN (mirrored so he faces where he's going):
 *                the eyes and the cocky grin, a tooth *ting*, «GOTTA GO FAST».
 *
 *  II · MANIFESTAZIONE
 *  S3 1.42–2.27  WIDE 3/4 COURSE SHOT · THE RUN. Release: shockwave, whoosh — he tears down the lane, the racing
 *                line lights up behind him, placed slabs hop as he blows past, every ring pops with a "ching" one
 *                semitone higher (alternating L/R like the Mega Drive), the HUD counts RINGS and the stopwatch runs.
 *                LOOP-DE-LOOP with a SPEED RAMP (0.3×) upside down at the top. Caption: «Sei troppo lento!».
 *  S4 2.27–2.87  LOW BY THE RED SPRING · BOING. He hops off the loop onto the spring: squash… BOING — he rockets
 *                straight up through two more rings and out of the top of frame, the camera tilting after him.
 *                A blue Sonic 2 title-card panel WIPES the screen.
 *  S5 2.87–3.66  WIDE, FRONTAL, LOW · THE TITLE SCREEN. In the haze behind the pedestal the Sonic 1 title emblem
 *                slams in: sunburst, white-and-gold wings, a Green Hill disc (checkerboard ground, palm-less hills,
 *                clouds) ringed in gold, and the blue SONIC banner — and Sonic himself RISES out of it, full colour,
 *                head over the ring, exactly like the title screen; *ting* on the grin. The giant special-stage ring
 *                spins over the pedestal in the foreground. Then he curls into a ball, in place.
 *  S6 3.66–4.28  LOW 3/4 · HOMING ATTACK. A homing reticle closes on the giant ring and LOCKS (Adventure-era
 *                click). He hops out of the emblem and dashes: at top speed he breaks the sound barrier — SONIC BOOM
 *                (the character's own thunder SFX), a white vapour cone around the ball, shock ring, SPEED RAMP
 *                (0.22×) with the ring in his path, manga focus lines — and he goes THROUGH the giant ring: warp.
 *
 *  III · HERO FRAME
 *  S7 4.28–5.86  LOW HERO ANGLE → mythic pose · GOAL. Blue burst, the table quakes, the emblem and the ring
 *                collapse into gold sparkles, and the slab comes out of the ball SPINNING LIKE THE END-OF-ACT
 *                SIGNPOST (a decelerating clatter, one tick per half turn) while the seven CHAOS EMERALDS whirl
 *                around it. It lands face-front — HERO FRAME in gold: the emeralds flash, Super Sonic flare of
 *                golden embers, title card at 4.92. The emeralds wink out one by one, a last cocky glint. Settle.
 *
 *  Source nods: rings + the ring "ching" (pitch stacking, L/R ping-pong) · Spin Dash rev (Sonic 2) · loop-de-loop ·
 *  the red spring · Sonic 1 title screen emblem (Sonic rising out of the winged ring over the banner) · Green Hill
 *  checkerboard · Sonic 2 title-card wipe · Mania HUD (TIME / RINGS) · homing attack reticle (Sonic Adventure) ·
 *  the sonic boom vapour cone · giant special-stage ring · end-of-act signpost spin · the seven Chaos Emeralds →
 *  Super Sonic · «You're too slow!» (Sonic CD / Adventure 2) · «Gotta go fast» (Sonic X).
 *
 *  Sound: card_whoosh · rarity_rare shimmer (ring pops) · mythic_charge + ui_reroll revs · card_whoosh release ·
 *  mythic_coin ×13 (rising) · card_place + vfx_halftone (spring) · rarity_epic + mythic_star (title) · ui_swap (curl) ·
 *  stat_tick + ui_click (lock) · mythic_thunder (sfxKey: the sonic boom) · mythic_portal (warp) · vfx_impact ·
 *  stat_tick clatter (signpost) · vfx_aura (Super) · mythic_coin glint.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

const TAU = Math.PI * 2;

/* ── palette (blue / gold come from the roster, the rest is Sonic-specific) ── */
const SKY = '#4FA8FF';
const HOT = '#FFF6DA';
const RING_GOLD = '#FFC21A';
const SPRING_RED = '#E5242B';
const STEEL = '#A9B0BA';
const STEEL_DARK = '#4A5058';
const DUST = ['#CFC7B8', '#E8DCCB', '#B8AD9C'] as const;
const HUD_YELLOW = '#FFE23A';
/** The seven Chaos Emeralds. */
const GEM_COLS = ['#22D660', '#2F7BFF', '#E8333A', '#FFD23F', '#3FE6F2', '#B24DFF', '#EEF2F6'] as const;

/* ── spin-ball ── */
const BALL_R = 0.3;
/** Ball centre while rolling on the table (front lane runs on the travertine inlay). */
const Y0 = 0.34;
const N_TEETH = 6;
/** Visual spin cap (rev/s): beyond it the quills smear instead of strobing. */
const MAX_REV = 3.0;
const DISC_R = BALL_R * 1.95;
const AURA_R = BALL_R * 3.2;
const RB = BALL_R / DISC_R;
const QUILL_L = 0.44;
const LIGHT = new THREE.Vector3(-0.35, 0.62, 0.7).normalize();
const HALF = LIGHT.clone().add(new THREE.Vector3(0, 0, 1)).normalize();

/* ── course clock τ (seconds after the spin-dash release) ── */
const DA = 0.36; // front-lane run
const DB = 0.46; // loop-de-loop
const DC = 0.15; // hop onto the spring
const DH = 0.08; // spring squash
const DU = 0.34; // launch straight up, out of frame
const TA = DA;
const TB = TA + DB;
const TC = TB + DC;
const TH = TC + DH;
const TU = TH + DU;
/** The racing line ends where the hop leaves the table. */
const TRACK_END = TB + DC * 0.2;

/* ── front lane (cubic bézier) ── */
const A0 = new THREE.Vector3(-4.9, Y0, 2.35);
const A1 = new THREE.Vector3(-3.1, Y0, 2.4);
const A2 = new THREE.Vector3(-2.6, Y0, 1.6);
const A3 = new THREE.Vector3(-0.25, Y0, 1.6);
/* ── loop: θ(s) = 2πs + K·sin 2πs (slower over the top), with a small corkscrew drift ── */
const LOOP_R = 1.2;
const LOOP_K = 0.12;
const LOOP_DX = 0.5;
const LOOP_DZ = -0.3;
const E = new THREE.Vector3(A3.x + LOOP_DX, Y0, A3.z + LOOP_DZ);
/* ── spring ── */
const SPRING_AT = new THREE.Vector3(1.95, 0.045, 1.45);
const BASE_H = 0.07;
const COIL_H = 0.2;
const CAP_H = 0.08;
const SP = new THREE.Vector3(SPRING_AT.x, SPRING_AT.y + BASE_H + COIL_H + CAP_H + BALL_R, SPRING_AT.z);
const SQ = 0.14;
const C1 = new THREE.Vector3(1.25, Y0, 1.3);
const C2 = new THREE.Vector3(1.6, 1.15, 1.45);
/** Top of the launch (far out of frame). */
const UP_Y = 9.5;
const UP_DZ = -0.35;
/** Floor height of the racing line (contact line under the ball). */
const TRACK_Y = 0.055;
const NS = 180;

/** Launch progress s (0..1) at which the ball reaches height y (launch law: y = SP.y + (UP_Y − SP.y)(1 − (1 − s)²)). */
const launchS = (y: number): number => 1 - Math.sqrt(1 - (y - SP.y) / (UP_Y - SP.y));

/** Ring pick-ups along the course (course clock). */
const RING_TAUS = [
  0.06, 0.12, 0.18, 0.24, 0.3,
  TA + DB / 6, TA + (2 * DB) / 6, TA + (3 * DB) / 6, TA + (4 * DB) / 6, TA + (5 * DB) / 6,
  TB + DC * 0.62,
  TH + DU * launchS(1.6), TH + DU * launchS(2.75),
] as const;
const RING_SPIN = 7;
const GIANT_R = 1.12;

/* ── the title-screen emblem (behind the pedestal, in the haze) ── */
const EMB = new THREE.Vector3(0, 3.75, -3.9);
const DISC_RAD = 1.45;
const PORT_H = 3.55;
const PORT_Y = 0.6;
/** Below this local height the risen portrait is hidden (behind the banner ribbon). */
const PORT_FLOOR = -0.72;
/** Sonic's grin in the portrait (image fractions, from top-left) and his eyes. */
const IMG_GRIN = [0.445, 0.342] as const;
const FACE_FOCUS = [0.425, 0.295] as const;

/* ── timeline ── */
const T_S2 = 0.72;
const T_BALL = 0.74;
const REVS = [0.86, 1.02, 1.18] as const;
const T_CUTIN = 1.04;
const T_REL = 1.42;
const T_CAPTION = 1.56;
const T_RAMP_LOOP = T_REL + TA + DB * 0.5 - 0.07;
const T_S4 = T_REL + TB + 0.03;
const T_SPRING = T_REL + TC;
const T_LAUNCH = T_REL + TH;
const T_GONE = T_REL + TU;
const T_WIPE = 2.73;
const WIPE_D = 0.14;
const T_S5 = T_WIPE + WIPE_D;
const T_EMB = T_S5 + 0.02;
const T_RISE = T_S5 + 0.12;
const T_TING = 3.34;
const T_CURL = 3.54;
const T_S6 = 3.66;
const T_LOCK = 3.86;
const T_DIVE = 3.84;
const DIVE_D = 0.44;
const T_UNC = T_DIVE + DIVE_D;
const T_BOOM = T_DIVE + DIVE_D * 0.55;
const T_GEMS = T_UNC + 0.05;
const SPIN_D = 0.64;
const T_HERO = T_UNC + SPIN_D;
const T_WINK = 5.2;
const T_GLINT = 5.38;
const T_SETTLE = 5.62;

/* ── emerald halo ── */
const ORB_R = 1.24;
const ORB_TILT = 0.3;

/* ── camera ── */
const LANE_A: CameraPose = { position: [-6.6, 2.0, 4.7], target: [-1.6, 0.62, 1.75], fov: 38 };
const LANE_B: CameraPose = { position: [-6.0, 1.8, 4.45], target: [-1.3, 0.66, 1.7], fov: 37 };
const COURSE: CameraPose = { position: [-2.4, 4.4, 8.8], target: [-0.4, 0.95, 0.4], fov: 46 };
const TRACK: CameraPose = { position: [-0.6, 4.2, 8.6], target: [0.2, 1.05, 0.2], fov: 44 };
const SPRING_CAM: CameraPose = { position: [3.4, 0.6, 3.6], target: [1.6, 0.84, 1.35], fov: 50 };
const SPRING_UP: CameraPose = { position: [3.5, 0.55, 3.7], target: [1.8, 1.5, 1.3], fov: 54 };

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);

function bez(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3, s: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - s;
  const b0 = u * u * u;
  const b1 = 3 * u * u * s;
  const b2 = 3 * u * s * s;
  const b3 = s * s * s;
  return out.set(
    b0 * a.x + b1 * b.x + b2 * c.x + b3 * d.x,
    b0 * a.y + b1 * b.y + b2 * c.y + b3 * d.y,
    b0 * a.z + b1 * b.z + b2 * c.z + b3 * d.z,
  );
}

/** Spring compression at course time τ (negative = extended): squash under the ball, then a damped twang. */
function springC(t: number): number {
  if (t < TC) return 0;
  if (t <= TH) return SQ * Math.sin((Math.PI * (t - TC)) / DH);
  const u = t - TH;
  return -0.11 * Math.exp(-u * 7) * Math.sin(u * 26);
}

const fresnel = (p: number) => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(p);

/* ── the spin-ball: opaque core (view-space shading, quill swirl rotating in screen space) + a camera-facing
   circular-saw of swept-back quills + an additive speed aura. Spin lives in uniforms, never in the mesh. ── */
interface Ball {
  group: THREE.Group;
  bill: THREE.Group;
  phase: FU;
  blur: FU;
  flash: FU;
  aura: FU;
}

function makeBall(fx: FxScope, c: { blue: string; navy: string; lite: string }): Ball {
  const phase = uniform(0);
  const blur = uniform(0);
  const rim = uniform(1.3);
  const flash = uniform(0);
  const aura = uniform(0);
  const uBlue: CU = uniform(new THREE.Color(c.blue));
  const uNavy: CU = uniform(new THREE.Color(c.navy));
  const uLite: CU = uniform(new THREE.Color(c.lite));
  const uSky: CU = uniform(new THREE.Color(SKY));

  const coreMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const nV = normalView;
  const lamb = dot(nV, vec3(LIGHT.x, LIGHT.y, LIGHT.z)).max(0.0);
  const spec = dot(nV, vec3(HALF.x, HALF.y, HALF.z)).max(0.0).pow(26.0);
  const ca = fract(atan(nV.y, nV.x).mul(N_TEETH / TAU).add(phase));
  const cLead = float(1).sub(ca);
  const band = mix(cLead.pow(1.6), float(0.55), blur.mul(0.7));
  const edge = smoothstep(0.1, 0.8, float(1).sub(nV.z));
  const stripes = mix(float(1), band.mul(0.6).add(0.52), edge);
  coreMat.colorNode = mix(uNavy, uBlue, lamb.mul(0.78).add(0.22))
    .mul(stripes)
    .add(uLite.mul(fresnel(2.4).mul(rim)))
    .add(vec3(1, 1, 1).mul(spec.mul(0.85).add(flash)));
  const core = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 40, 28), coreMat);
  core.frustumCulled = false;

  const discMat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const da = fract(atan(q.y, q.x).mul(N_TEETH / TAU).add(phase));
  const dLead = float(1).sub(da);
  const rmax = dLead.pow(1.7).mul(QUILL_L).add(RB);
  const w = blur.mul(0.07).add(0.014);
  const quill = smoothstep(rmax.add(w), rmax.sub(w), r);
  const tail = mix(float(1), dLead.pow(0.6), blur.mul(0.75));
  const tip = smoothstep(w.mul(2.6), 0.0, abs(r.sub(rmax))).mul(dLead.pow(0.5));
  const tone = smoothstep(RB, RB + QUILL_L, r);
  discMat.colorNode = mix(uBlue, uNavy, tone.mul(0.55))
    .add(uLite.mul(tip.mul(1.5)))
    .add(vec3(1, 1, 1).mul(flash));
  discMat.opacityNode = quill.mul(tail).min(1.0);
  const disc = new THREE.Mesh(new THREE.PlaneGeometry(DISC_R * 2, DISC_R * 2), discMat);
  disc.position.z = -0.05;
  disc.renderOrder = 22;
  disc.frustumCulled = false;

  const auraMat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const qa = uv().sub(0.5).mul(2.0);
  const ra = length(qa);
  const RA = BALL_R / AURA_R;
  const halo = smoothstep(1.0, RA, ra).pow(2.2);
  const shell = smoothstep(0.1, 0.0, abs(ra.sub(RA * 1.18)));
  auraMat.colorNode = uSky.mul(aura);
  auraMat.opacityNode = halo.mul(0.4).add(shell.mul(0.55)).min(1.0);
  const auraMesh = new THREE.Mesh(new THREE.PlaneGeometry(AURA_R * 2, AURA_R * 2), auraMat);
  auraMesh.position.z = -0.09;
  auraMesh.renderOrder = 21;
  auraMesh.frustumCulled = false;

  const bill = new THREE.Group();
  bill.add(auraMesh, disc);
  const group = new THREE.Group();
  group.add(core, bill);
  fx.add(group);
  return { group, bill, phase, blur, flash, aura };
}

/* ── gold rings (small ones, the giant special-stage ring and the emblem's ring share one lit material) ── */
function ringMaterial(fx: FxScope): THREE.MeshStandardNodeMaterial {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.22 }));
  const gold: CU = uniform(new THREE.Color(RING_GOLD));
  const glow = uniform(1).onObjectUpdate((frame) => frame.object?.userData.glow as number | undefined);
  mat.colorNode = gold;
  mat.emissiveNode = gold.mul(fresnel(2.0).mul(0.9).add(0.32)).mul(glow);
  return mat;
}

/* ── lit props (Chaos Emeralds, spring parts): one faceted material, colour / finish / glow per object ── */
interface PropMat {
  material: THREE.MeshStandardNodeMaterial;
  goldFlash: FU;
}

function propMaterial(fx: FxScope, gold: string): PropMat {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ flatShading: true }));
  const col = uniform(new THREE.Color('#FFFFFF')).onObjectUpdate((frame) => frame.object?.userData.col as THREE.Color | undefined);
  const emis = uniform(0).onObjectUpdate((frame) => frame.object?.userData.emis as number | undefined);
  const metal = uniform(0).onObjectUpdate((frame) => frame.object?.userData.metal as number | undefined);
  const rough = uniform(0.3).onObjectUpdate((frame) => frame.object?.userData.rough as number | undefined);
  const goldShare = uniform(0).onObjectUpdate((frame) => frame.object?.userData.gold as number | undefined);
  const goldCol: CU = uniform(new THREE.Color(gold));
  const goldFlash = uniform(0);
  const f = fresnel(1.8);
  mat.colorNode = col;
  mat.metalnessNode = metal;
  mat.roughnessNode = rough;
  mat.emissiveNode = col
    .mul(f.mul(1.3).add(0.45))
    .mul(emis)
    .add(goldCol.mul(goldFlash.mul(goldShare)).mul(f.mul(2.2).add(0.7)));
  return { material: mat, goldFlash };
}

function propData(col: string, emis: number, metal: number, rough: number, gold: number): Record<string, unknown> {
  return { col: new THREE.Color(col), emis, metal, rough, gold };
}

/** Brilliant-ish cut gem: table, crown, girdle, pavilion (8 facets around, flat shaded). */
function gemGeometry(): THREE.LatheGeometry {
  const pts = [
    new THREE.Vector2(0.0, -0.18),
    new THREE.Vector2(0.15, -0.01),
    new THREE.Vector2(0.15, 0.02),
    new THREE.Vector2(0.09, 0.09),
    new THREE.Vector2(0.0, 0.09),
  ];
  return new THREE.LatheGeometry(pts, 8);
}

function coilGeometry(): THREE.TubeGeometry {
  const pts: THREE.Vector3[] = [];
  const turns = 4.5;
  const n = 96;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = t * turns * TAU;
    pts.push(new THREE.Vector3(Math.cos(a) * 0.17, t * COIL_H, Math.sin(a) * 0.17));
  }
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 200, 0.022, 6, false);
}

/* ── racing line: a tube along the contact line; dashed preview drawn in, lit behind the ball ── */
interface Track {
  mesh: THREE.Mesh;
  head: FU;
  draw: FU;
  preview: FU;
  inten: FU;
}

function makeTrack(fx: FxScope, curve: THREE.Curve<THREE.Vector3>, lite: string): Track {
  const head = uniform(0);
  const draw = uniform(0);
  const preview = uniform(0);
  const inten = uniform(0);
  const col: CU = uniform(new THREE.Color(lite));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const u = uv().x;
  const behind = step(u, head);
  const lit = smoothstep(head.sub(0.3), head, u).pow(2.0).mul(behind);
  const hot = smoothstep(head.sub(0.025), head, u).mul(behind);
  const dash = step(0.45, fract(u.mul(70.0))).mul(step(u, draw)).mul(preview);
  mat.colorNode = col.mul(1.7).add(vec3(1, 1, 1).mul(hot.mul(2.2)));
  mat.opacityNode = lit.add(hot).mul(inten).add(dash.mul(0.4)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 420, 0.026, 6, false), mat);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, head, draw, preview, inten };
}

/* ── SONIC BOOM: the vapour cone (Prandtl–Glauert) wrapped around the ball when it breaks the sound barrier.
   An open cone, apex at the ball, mouth trailing behind; condensation streaks race backwards along it. ── */
interface VapourCone {
  mesh: THREE.Mesh;
  amt: FU;
}

function makeVapourCone(fx: FxScope, tint: string): VapourCone {
  const amt = uniform(0);
  const col: CU = uniform(new THREE.Color(tint));
  const time = fx.vfx.simTime;
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const v = uv().y; // 0 = mouth (behind), 1 = apex (at the ball)
  const a = uv().x;
  const rim = fresnel(1.4);
  const streak = mx_noise_float(vec3(a.mul(26.0), v.mul(3.0).add(time.mul(9.0)), 1.7)).mul(0.5).add(0.5);
  const ringsN = sin(v.mul(46.0).add(time.mul(40.0))).mul(0.5).add(0.5).pow(3.0);
  const along = smoothstep(0.0, 0.55, v).mul(smoothstep(1.0, 0.86, v));
  const body = rim.mul(0.9).add(0.5).mul(streak.mul(0.6).add(0.4)).add(ringsN.mul(0.55));
  mat.colorNode = mix(col, vec3(1, 1, 1), rim.mul(0.5).add(0.25)).mul(amt.mul(3.2));
  mat.opacityNode = body.mul(along).mul(amt).min(1.0);
  const geo = new THREE.CylinderGeometry(0.22, 1.05, 2.3, 48, 1, true);
  geo.translate(0, -1.15, 0); // apex ring at the origin, mouth 2.3 behind
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, amt };
}

/* ── homing-attack reticle: a camera-facing target that spins and closes in, then locks (white flash) ── */
interface Reticle {
  mesh: THREE.Mesh;
  amt: FU;
  rad: FU;
  rot: FU;
  lock: FU;
}

function makeReticle(fx: FxScope): Reticle {
  const amt = uniform(0);
  const rad = uniform(0.9);
  const rot = uniform(0);
  const lock = uniform(0);
  const red: CU = uniform(new THREE.Color('#FF3A2E'));
  const yel: CU = uniform(new THREE.Color(HUD_YELLOW));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const ang = atan(q.y, q.x).add(rot);
  const circle = smoothstep(0.022, 0.0, abs(r.sub(rad)));
  const inner = smoothstep(0.012, 0.0, abs(r.sub(rad.mul(0.62)))).mul(step(0.5, fract(ang.mul(12.0 / TAU))));
  // four triangular ticks outside the circle, pointing in
  const sec = fract(ang.mul(4.0 / TAU).add(0.5)).sub(0.5).abs();
  const d = r.sub(rad);
  const inBand = step(0.05, d).mul(step(d, 0.3));
  const halfW = float(0.3).sub(d).mul(0.55);
  const tick = inBand.mul(step(sec.mul(r).mul(TAU / 4), halfW));
  const tint = mix(red, yel, tick).add(vec3(1, 1, 1).mul(lock));
  mat.colorNode = tint.mul(amt.mul(2.4));
  mat.opacityNode = circle.add(inner.mul(0.8)).add(tick).mul(amt).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), mat);
  mesh.renderOrder = 31;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, amt, rad, rot, lock };
}

/* ── the Sonic 1 title emblem: canvases (≤ 1024 px) drawn once at build ── */
function canvasTex(fx: FxScope, w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const g = cv.getContext('2d');
  if (g) draw(g);
  const t = fx.track(new THREE.CanvasTexture(cv));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function drawWings(g: CanvasRenderingContext2D): void {
  const W = 1024;
  const H = 512;
  g.clearRect(0, 0, W, H);
  g.lineJoin = 'round';
  for (const s of [-1, 1]) {
    g.save();
    g.translate(W / 2 + s * 96, 300);
    g.scale(s, 1);
    for (let i = 0; i < 6; i++) {
      const a = -0.7 + i * 0.22;
      const L = 400 - Math.abs(i - 1.5) * 34;
      g.save();
      g.rotate(a);
      const grad = g.createLinearGradient(0, 0, L, 0);
      grad.addColorStop(0, '#FFFFFF');
      grad.addColorStop(0.75, '#F5F1E6');
      grad.addColorStop(1, '#FFE7A0');
      g.beginPath();
      g.moveTo(0, -30);
      g.quadraticCurveTo(L * 0.55, -54, L, -6);
      g.quadraticCurveTo(L * 0.62, 34, 0, 30);
      g.closePath();
      g.fillStyle = grad;
      g.fill();
      g.lineWidth = 9;
      g.strokeStyle = '#D9A21E';
      g.stroke();
      // a quill line down the feather
      g.beginPath();
      g.moveTo(20, 0);
      g.quadraticCurveTo(L * 0.5, -14, L * 0.92, -6);
      g.lineWidth = 4;
      g.strokeStyle = 'rgba(217,162,30,0.7)';
      g.stroke();
      g.restore();
    }
    g.restore();
  }
}

/** Green Hill in a disc: blue sky, clouds, a sea line, green hills, the brown checkerboard ground. */
function drawGreenHill(g: CanvasRenderingContext2D): void {
  const S = 512;
  const sky = g.createLinearGradient(0, 0, 0, 300);
  sky.addColorStop(0, '#1A4FE0');
  sky.addColorStop(1, '#8CCBFF');
  g.fillStyle = sky;
  g.fillRect(0, 0, S, S);
  g.fillStyle = 'rgba(255,255,255,0.95)';
  for (const [x, y, r] of [
    [110, 150, 34], [150, 140, 42], [195, 152, 30], [330, 110, 28], [365, 100, 38], [405, 112, 26], [260, 205, 22], [292, 200, 30],
  ] as const) {
    g.beginPath();
    g.arc(x, y, r, 0, TAU);
    g.fill();
  }
  // distant mountains
  g.fillStyle = '#4D7FD6';
  g.beginPath();
  g.moveTo(0, 300);
  for (let x = 0; x <= S; x += 32) g.lineTo(x, 262 + ((x * 37) % 41) - (x % 64 === 0 ? 22 : 0));
  g.lineTo(S, 300);
  g.closePath();
  g.fill();
  // sea with glints
  g.fillStyle = '#2F6EEA';
  g.fillRect(0, 296, S, 44);
  g.fillStyle = 'rgba(255,255,255,0.8)';
  for (let i = 0; i < 14; i++) g.fillRect((i * 83) % S, 304 + ((i * 29) % 30), 22 + (i % 3) * 10, 3);
  // hills
  for (const [cx, cy, rx, ry, c] of [
    [90, 400, 170, 80, '#2E9E44'],
    [420, 395, 190, 90, '#2E9E44'],
    [250, 420, 200, 70, '#3CC24E'],
  ] as const) {
    g.fillStyle = c;
    g.beginPath();
    g.ellipse(cx, cy, rx, ry, 0, Math.PI, TAU);
    g.fill();
  }
  // checkerboard ground with a grass lip
  const top = 400;
  const cell = 32;
  for (let y = top; y < S; y += cell)
    for (let x = 0; x < S; x += cell) {
      g.fillStyle = ((x + y) / cell) % 2 === 0 ? '#C8742A' : '#7E3E12';
      g.fillRect(x, y, cell, cell);
    }
  g.fillStyle = '#42C952';
  g.fillRect(0, top - 10, S, 16);
  g.fillStyle = '#2A8C3A';
  for (let x = 0; x < S; x += 16) g.fillRect(x, top + 4, 8, 6);
}

function drawBanner(g: CanvasRenderingContext2D, big: string, small: string): void {
  const W = 1024;
  g.clearRect(0, 0, W, 320);
  g.lineJoin = 'round';
  // tails (folded back, darker)
  g.fillStyle = '#0E2A86';
  for (const s of [-1, 1]) {
    const x0 = W / 2 + s * 400;
    g.beginPath();
    g.moveTo(x0, 64);
    g.lineTo(x0 + s * 98, 64);
    g.lineTo(x0 + s * 62, 120);
    g.lineTo(x0 + s * 98, 176);
    g.lineTo(x0, 176);
    g.closePath();
    g.fill();
  }
  // main ribbon
  const rib = g.createLinearGradient(0, 40, 0, 190);
  rib.addColorStop(0, '#3A72FF');
  rib.addColorStop(0.5, '#2457E8');
  rib.addColorStop(1, '#16389E');
  g.fillStyle = rib;
  g.beginPath();
  g.moveTo(130, 40);
  g.lineTo(W - 130, 40);
  g.quadraticCurveTo(W - 96, 115, W - 130, 190);
  g.lineTo(130, 190);
  g.quadraticCurveTo(96, 115, 130, 40);
  g.closePath();
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.9)';
  g.fillRect(140, 50, W - 280, 4);
  g.fillRect(140, 176, W - 280, 4);
  // the name
  const fam = OVERLAY_FONTS.display;
  g.font = `italic 800 128px ${fam}`;
  const tw = g.measureText(big).width;
  const k = Math.min(1, 700 / Math.max(1, tw));
  g.save();
  g.translate(W / 2, 118);
  g.scale(k, 1);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 18;
  g.strokeStyle = '#0A1A55';
  g.strokeText(big, 0, 4);
  const fill = g.createLinearGradient(0, -60, 0, 60);
  fill.addColorStop(0, '#FFFFFF');
  fill.addColorStop(1, '#D6E3FF');
  g.fillStyle = fill;
  g.fillText(big, 0, 4);
  g.restore();
  // the small yellow band
  if (small) {
    g.fillStyle = '#C9970F';
    g.beginPath();
    g.moveTo(318, 206);
    g.lineTo(W - 318, 206);
    g.lineTo(W - 298, 238);
    g.lineTo(W - 318, 270);
    g.lineTo(318, 270);
    g.lineTo(298, 238);
    g.closePath();
    g.fill();
    g.fillStyle = '#FFD23F';
    g.fillRect(326, 212, W - 652, 52);
    g.font = `800 40px ${fam}`;
    const sw = g.measureText(small).width;
    const ks = Math.min(1, (W - 700) / Math.max(1, sw));
    g.save();
    g.translate(W / 2, 239);
    g.scale(ks, 1);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#0A1A55';
    g.fillText(small, 0, 2);
    g.restore();
  }
}

interface Emblem {
  group: THREE.Group;
  wings: THREE.Mesh;
  portrait: THREE.Mesh;
  portOp: FU;
  burstAmt: FU;
}

function makeEmblem(fx: FxScope, portraitTex: THREE.Texture, aspect: number, ringMat: THREE.Material, big: string, small: string): Emblem {
  const group = new THREE.Group();
  group.position.copy(EMB);
  const basic = (map: THREE.Texture): THREE.MeshBasicNodeMaterial =>
    fx.track(new THREE.MeshBasicNodeMaterial({ map, transparent: true, depthWrite: false, fog: false }));

  // sunburst (additive rays turning slowly)
  const burstAmt = uniform(0);
  const time = fx.vfx.simTime;
  const bm = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const rays = smoothstep(0.25, 0.0, fract(atan(q.y, q.x).mul(18.0 / TAU).add(time.mul(0.12))).sub(0.5).abs()).mul(0.7).add(0.3);
  const fall = smoothstep(1.0, 0.25, r).mul(smoothstep(0.08, 0.3, r));
  bm.colorNode = mix(vec3(1.0, 0.78, 0.28), vec3(1.0, 0.95, 0.82), smoothstep(0.7, 0.2, r)).mul(burstAmt.mul(0.42));
  bm.opacityNode = rays.mul(fall).mul(burstAmt).min(1.0);
  const burst = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), bm);
  burst.position.set(0, 0.2, -0.4);
  burst.renderOrder = -7;

  const wings = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 3.2), basic(canvasTex(fx, 1024, 512, drawWings)));
  wings.position.set(0, 0.2, -0.28);
  wings.renderOrder = -6;

  const disc = new THREE.Mesh(new THREE.CircleGeometry(DISC_RAD, 64), basic(canvasTex(fx, 512, 512, drawGreenHill)));
  disc.position.set(0, 0, -0.16);
  disc.renderOrder = -5;

  const torus = new THREE.Mesh(new THREE.TorusGeometry(DISC_RAD, 0.09, 14, 96), ringMat);
  torus.position.set(0, 0, -0.1);
  torus.userData.glow = 2.2;

  // Sonic in full colour, with a white sticker outline (dilated alpha), clipped under the banner
  const portOp = uniform(1);
  const floorY = uniform(EMB.y + PORT_FLOOR);
  const pm = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const pu = uv();
  const px = texture(portraitTex, pu);
  const o = 0.009;
  let dil = texture(portraitTex, pu.add(vec2(o, 0))).a;
  for (const [dx, dy] of [
    [-o, 0], [0, o], [0, -o], [o * 0.7, o * 0.7], [-o * 0.7, o * 0.7], [o * 0.7, -o * 0.7], [-o * 0.7, -o * 0.7],
  ] as const)
    dil = max(dil, texture(portraitTex, pu.add(vec2(dx, dy))).a);
  const clip = step(floorY, positionWorld.y);
  pm.colorNode = mix(vec3(1, 1, 1), px.rgb.mul(1.08), px.a);
  pm.opacityNode = max(px.a, dil).mul(clip).mul(portOp);
  const portrait = new THREE.Mesh(new THREE.PlaneGeometry(PORT_H * aspect, PORT_H), pm);
  portrait.position.set(0.05, -2.7, 0.02);
  portrait.renderOrder = -4;

  const banner = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 1.22), basic(canvasTex(fx, 1024, 320, (g) => drawBanner(g, big, small))));
  banner.position.set(0, -0.95, 0.12);
  banner.renderOrder = -3;

  for (const m of [burst, wings, disc, torus, portrait, banner]) m.frustumCulled = false;
  group.add(burst, wings, disc, torus, portrait, banner);
  group.scale.setScalar(0.0001);
  fx.add(group);
  return { group, wings, portrait, portOp, burstAmt };
}

const ringRush: CinematicDef = {
  id: 'ring-rush',
  title: 'CORSA AGLI ANELLI',
  subtitle: 'Sonic the Hedgehog — Sei troppo lento!',
  owner: 'sonic',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, colors, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const cam = fx.camera;
    const c = cutscene(ctx, tl);
    const R = rest.position.clone();
    const BLUE = colors.primaryHex;
    const GOLD = colors.secondaryHex;
    const LITE = mixHex(BLUE, '#FFFFFF', 0.5);
    const NAVY = mixHex(BLUE, '#020718', 0.66);
    const WARM_BLUE = mixHex('#FFE9CF', BLUE, 0.28);
    const sigKey = character.vfx.sfxKey || 'mythic_thunder';
    const shortName = (character.short ?? character.name).toUpperCase();
    const restName = character.name.toUpperCase().replace(shortName, '').trim();

    /* the homing attack: a hop out of the emblem, then a dash down through the giant ring onto R */
    const B0 = new THREE.Vector3(EMB.x + 0.05, EMB.y + 0.45, EMB.z + 0.5);
    const B1 = new THREE.Vector3(EMB.x + 1.0, EMB.y + 1.45, EMB.z + 1.3);
    const B2 = new THREE.Vector3(R.x, R.y + 1.1, R.z - 1.6);
    const arrive = new THREE.Vector3().subVectors(R, B2).normalize();
    const RING_TILT = Math.asin(clamp01(-arrive.y));

    const pathAt = (Tin: number, out: THREE.Vector3): THREE.Vector3 => {
      const T = Tin < 0 ? 0 : Tin > TU ? TU : Tin;
      if (T <= TA) return bez(A0, A1, A2, A3, T / DA, out);
      if (T <= TB) {
        const s = (T - TA) / DB;
        const th = TAU * s + LOOP_K * Math.sin(TAU * s);
        return out.set(A3.x + LOOP_R * Math.sin(th) + LOOP_DX * s, Y0 + LOOP_R * (1 - Math.cos(th)), A3.z + LOOP_DZ * s);
      }
      if (T <= TC) return bez(E, C1, C2, SP, (T - TB) / DC, out);
      if (T <= TH) return out.set(SP.x, SP.y - SQ * Math.sin((Math.PI * (T - TC)) / DH), SP.z);
      const s = (T - TH) / DU;
      const k = 1 - (1 - s) * (1 - s);
      return out.set(SP.x, SP.y + (UP_Y - SP.y) * k, SP.z + UP_DZ * s);
    };

    /** Contact line under the ball: on the floor, or on the outer rim of the loop. */
    const contactAt = (T: number, out: THREE.Vector3): THREE.Vector3 => {
      pathAt(T, out);
      if (T > TA && T < TB) {
        const s = (T - TA) / DB;
        const cx = A3.x + LOOP_DX * s;
        const cy = Y0 + LOOP_R;
        const k = (LOOP_R + Y0 - TRACK_Y) / LOOP_R;
        out.set(cx + (out.x - cx) * k, cy + (out.y - cy) * k, out.z);
      } else out.y = TRACK_Y;
      return out;
    };

    /* ── build: racing line (+ arc-length lookup for its lit head) ── */
    const trackPts: THREE.Vector3[] = [];
    const cum = new Float32Array(NS);
    for (let i = 0; i < NS; i++) {
      const p = contactAt((TRACK_END * i) / (NS - 1), new THREE.Vector3());
      cum[i] = i === 0 ? 0 : cum[i - 1]! + p.distanceTo(trackPts[i - 1]!);
      trackPts.push(p);
    }
    const trackLen = Math.max(1e-4, cum[NS - 1]!);
    const headAt = (T: number): number => {
      const f = clamp01(T / TRACK_END) * (NS - 1);
      const i = Math.min(NS - 2, Math.floor(f));
      return (cum[i]! + (cum[i + 1]! - cum[i]!) * (f - i)) / trackLen;
    };
    const track = makeTrack(fx, new THREE.CatmullRomCurve3(trackPts), LITE);

    /* ── build: rings ── */
    const ringMat = ringMaterial(fx);
    const ringGeo = new THREE.TorusGeometry(0.24, 0.05, 12, 40);
    const ringRoot = fx.add(new THREE.Group());
    const rings: THREE.Mesh[] = [];
    for (let i = 0; i < RING_TAUS.length; i++) {
      const m = new THREE.Mesh(ringGeo, ringMat);
      pathAt(RING_TAUS[i]!, m.position);
      m.rotation.y = i * 0.45;
      m.scale.setScalar(0.0001);
      m.userData.glow = 1;
      m.frustumCulled = false;
      ringRoot.add(m);
      rings.push(m);
    }
    const giantPivot = fx.add(new THREE.Group());
    giantPivot.position.copy(R);
    giantPivot.rotation.x = RING_TILT;
    const giant = new THREE.Mesh(new THREE.TorusGeometry(GIANT_R, 0.1, 16, 72), ringMat);
    giant.userData.glow = 1;
    giant.scale.setScalar(0.0001);
    giant.frustumCulled = false;
    giantPivot.add(giant);

    /* ── build: spring + emeralds (one faceted prop material) ── */
    const props = propMaterial(fx, GOLD);
    const spring = fx.add(new THREE.Group());
    spring.position.copy(SPRING_AT);
    spring.scale.setScalar(0.0001);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.3, BASE_H, 28), props.material);
    base.position.y = BASE_H / 2;
    base.userData = propData(STEEL_DARK, 0.06, 0.9, 0.4, 0);
    const coil = new THREE.Mesh(coilGeometry(), props.material);
    coil.position.y = BASE_H;
    coil.userData = propData(STEEL, 0.1, 1, 0.28, 0);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, CAP_H, 28), props.material);
    cap.position.y = BASE_H + COIL_H + CAP_H / 2;
    cap.userData = propData(SPRING_RED, 0.35, 0.3, 0.35, 0);
    for (const m of [base, coil, cap]) m.frustumCulled = false;
    spring.add(base, coil, cap);

    const gemGeo = gemGeometry();
    const gemRoot = fx.add(new THREE.Group());
    const gems: THREE.Mesh[] = GEM_COLS.map((col, i) => {
      const m = new THREE.Mesh(gemGeo, props.material);
      m.userData = propData(col, 1.1, 0.15, 0.1, 1);
      m.position.copy(R);
      m.rotation.set(0, i * 0.9, 0.28);
      m.scale.setScalar(0.0001);
      m.frustumCulled = false;
      gemRoot.add(m);
      return m;
    });

    /* ── build: the ball, the vapour cone, the reticle, the title emblem ── */
    const ball = makeBall(fx, { blue: BLUE, navy: NAVY, lite: LITE });
    ball.group.position.copy(A0);
    ball.group.scale.setScalar(0.0001);
    const cone = makeVapourCone(fx, '#8CC8FF');
    cone.mesh.position.copy(B0);
    const reticle = makeReticle(fx);
    reticle.mesh.position.set(R.x, R.y, R.z + 0.15);
    const aspect = c.portrait.w / Math.max(1, c.portrait.h);
    const emblem = makeEmblem(fx, c.portrait.texture, aspect, ringMat, shortName, restName);

    /* ── the Mania-style HUD (DOM, top-left inside the frame) ── */
    const root = overlayRoot(fx);
    const hud = el(
      'div',
      {
        position: 'absolute',
        left: '4.2vw',
        top: `${(BAR + 0.04) * 100}vh`,
        fontFamily: OVERLAY_FONTS.archivo,
        fontStyle: 'italic',
        fontWeight: '900',
        fontSize: 'clamp(12px, 3.1vh, 34px)',
        lineHeight: '1.12',
        letterSpacing: '0.05em',
        opacity: '0',
        textShadow: '2px 2px 0 #0D2A8A, 0 0 10px rgba(0,0,0,0.55)',
      },
      root,
    );
    const hudRow = (label: string, value: string): HTMLDivElement => {
      const row = el('div', { whiteSpace: 'nowrap' }, hud);
      const l = el('span', { color: HUD_YELLOW, display: 'inline-block', width: '4.2em' }, row);
      l.textContent = label;
      const v = el('span', { color: '#FFFFFF', display: 'inline-block', transformOrigin: '0% 60%' }, row);
      v.textContent = value;
      return v;
    };
    const timeEl = hudRow('TIME', `0'00"00`);
    const ringsEl = hudRow('RINGS', '0');

    /* ── per-frame state (zero allocation in the hooks) ── */
    const prog = { T: 0 };
    const dive = { s: 0 };
    const rev = { k: 0 };
    const orb = { a: 0, r: 0 };
    const clockT = { t: 0 };
    const P = new THREE.Vector3();
    const lastP = new THREE.Vector3().copy(A0);
    const S = new THREE.Vector3();
    const dirV = new THREE.Vector3();
    const UP = new THREE.Vector3(0, 1, 0);
    const keyAim = new THREE.Vector3();
    const sparkAt = new THREE.Vector3();
    const dustAt = new THREE.Vector3();
    const gemAt = new THREE.Vector3();
    const tmp = new THREE.Vector3();
    const cosT = Math.cos(ORB_TILT);
    const sinT = Math.sin(ORB_TILT);
    let lastT = 0;
    let lastS = 0;
    let phase = 0;
    let clock = 0;
    /** 0 off · 1 spin dash at A0 · 2 course · 3 hovering in the emblem · 4 homing dash */
    let mode = 0;
    let orbLive = false;
    let followLight: THREE.PointLight | null = null;

    const sparkleO: BurstOptions = {
      count: 1,
      at: sparkAt,
      spread: 0.16,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.5] },
      life: [0.2, 0.42],
      size: [0.02, 0.05],
      color: [SKY, HOT, LITE],
      shape: 'dot',
      intensity: 3,
    };
    const streakO: BurstOptions = {
      count: 1,
      at: sparkAt,
      spread: 0.14,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 1.6] },
      life: [0.14, 0.3],
      size: [0.02, 0.04],
      color: [SKY, '#FFFFFF', BLUE],
      shape: 'spark',
      stretch: 0.05,
      drag: 2,
      intensity: 3.2,
    };
    const dustO: BurstOptions = {
      count: 1,
      at: dustAt,
      spread: [0.12, 0.02, 0.12],
      velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.3, 1.0] },
      life: [0.4, 0.75],
      size: [0.18, 0.34],
      endScale: 2.2,
      color: DUST,
      gravity: -0.3,
      drag: 2.4,
      shape: 'smoke',
      blend: 'alpha',
      spin: [-1, 1],
      intensity: [0.2, 0.34],
    };
    const gemO: BurstOptions = {
      count: 1,
      at: gemAt,
      spread: 0.05,
      velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.3] },
      life: [0.18, 0.34],
      size: [0.02, 0.04],
      color: GEM_COLS[0],
      shape: 'dot',
      intensity: 3,
    };

    /** Sparkles / streaks (and dust on the floor) along the segment the ball just covered; spins the quills. */
    const emitAlong = (dT: number, onFloor: boolean): void => {
      const d = lastP.distanceTo(P);
      const speed = d / dT;
      phase += dT * Math.min(speed / (TAU * BALL_R), MAX_REV) * N_TEETH;
      ball.blur.value = clamp01(speed / 18) * 0.95;
      ball.aura.value = 0.6 + clamp01(speed / 20) * 1.2;
      const K = Math.min(8, Math.max(1, Math.ceil(d / 0.32)));
      for (let k = 1; k <= K; k++) {
        S.lerpVectors(lastP, P, k / K);
        sparkAt.copy(S);
        fx.burst(sparkleO);
        if (k & 1) fx.burst(streakO);
        else if (onFloor && S.y < Y0 + 0.2) {
          dustAt.set(S.x, 0.08, S.z);
          fx.burst(dustO);
        }
      }
    };

    /** The course driver (tween onUpdate on the course clock — slowed by ramps / hit-stop, killed on skip). */
    const applyCourse = (): void => {
      const T = prog.T;
      pathAt(T, P);
      const dT = T - lastT;
      if (dT > 1e-5) emitAlong(dT, T < TC);
      ball.phase.value = phase;
      ball.group.position.copy(P);
      if (T > TC && T <= TH) {
        const q = 0.22 * Math.sin((Math.PI * (T - TC)) / DH);
        ball.group.scale.set(1 + q * 0.55, 1 - q, 1 + q * 0.55);
      } else if (T > TH) {
        // stretched by the launch
        const q = 0.18 * Math.exp(-(T - TH) * 9);
        ball.group.scale.set(1 - q * 0.5, 1 + q, 1 - q * 0.5);
      } else ball.group.scale.set(1, 1, 1);
      const sc = springC(T);
      coil.scale.y = (COIL_H - sc) / COIL_H;
      cap.position.y = BASE_H + COIL_H - sc + CAP_H / 2;
      track.head.value = T >= TRACK_END ? 1 : headAt(T);
      if (followLight) followLight.position.set(P.x, P.y + 0.45, P.z + 0.35);
      if (T < TH) {
        keyAim.set(P.x, Math.max(0.2, P.y - 0.3), P.z);
        ctx.sm.key.aimAt(keyAim);
      }
      lastP.copy(P);
      lastT = T;
    };

    /** The homing dash (hop, then a straight rush through the giant ring onto R); the vapour cone rides it. */
    const applyDive = (): void => {
      const s = dive.s;
      bez(B0, B1, B2, R, s, P);
      const dS = s - lastS;
      if (dS > 1e-5) {
        emitAlong(dS * DIVE_D, false);
        dirV.subVectors(P, lastP);
        if (dirV.lengthSq() > 1e-8) {
          dirV.normalize();
          cone.mesh.quaternion.setFromUnitVectors(UP, dirV);
        }
      }
      ball.phase.value = phase;
      ball.group.position.copy(P);
      cone.mesh.position.copy(P).addScaledVector(dirV, 0.22);
      if (followLight) followLight.position.set(P.x, P.y + 0.45, P.z + 0.35);
      lastP.copy(P);
      lastS = s;
    };

    fx.onUpdate((dt) => {
      for (let i = 0; i < rings.length; i++) rings[i]!.rotation.y += dt * RING_SPIN;
      if (mode !== 0) ball.bill.quaternion.copy(cam.quaternion);
      if (mode === 1 || mode === 3) {
        // revving in place (spin dash at the lane start / curled up in the emblem, waiting)
        clock += dt;
        phase += dt * rev.k * MAX_REV * N_TEETH;
        ball.phase.value = phase;
        ball.blur.value = rev.k * 0.85;
        ball.aura.value = 0.35 + rev.k * 1.3;
        const at = mode === 1 ? A0 : B0;
        ball.group.position.set(at.x + Math.sin(clock * 97) * 0.018 * rev.k, at.y, at.z + Math.sin(clock * 71) * 0.012 * rev.k);
      }
      reticle.mesh.quaternion.copy(cam.quaternion);
      if (orbLive) {
        for (let i = 0; i < gems.length; i++) {
          const g = gems[i]!;
          const psi = orb.a + (i * TAU) / gems.length;
          const cx = Math.cos(psi) * orb.r;
          const cy = Math.sin(psi) * orb.r;
          g.position.set(R.x + cx, R.y + cy * cosT, R.z + cy * sinT + 0.05);
          g.rotation.y += dt * 5;
          if (g.scale.x > 0.3) {
            gemAt.copy(g.position);
            gemO.color = GEM_COLS[i]!;
            fx.burst(gemO);
          }
        }
      }
    });

    fx.onDispose(() => {
      ctx.sm.key.resetAim();
      slab.portraitGlow.value = 1;
    });

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.1, exposure: 0.8, key: 0.5, duration: 0.3 });

    /* S1 · the ring line */
    c.shot(0, LANE_A, { to: LANE_B, hold: T_S2, ease: 'sine.inOut' });
    tl.call(
      () => {
        rig.breathing = 0.2;
        fx.post('saturation', 1.08, 0.3);
        fx.edgeGlow(RING_GOLD, 0.14, 0.3);
        fx.key({ color: WARM_BLUE, intensity: 0.6, angle: 0.55, duration: 0.3, aim: [-2.6, 0.2, 1.9] });
        fx.pedestalGlow(BLUE, 1.6, 0.3);
        fx.sfx('card_whoosh', { volume: 0.18, rate: 0.6 });
      },
      [],
      0,
    );
    tl.fromTo(track.draw, { value: 0 }, { value: 1, duration: 0.5, ease: 'power1.inOut', immediateRender: false }, 0.06);
    tl.set(track.preview, { value: 1 }, 0.06);
    rings.forEach((r, i) => {
      const t = 0.08 + i * 0.036;
      tl.to(r.scale, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'back.out(2.4)' }, t);
      tl.fromTo(r.userData, { glow: 4 }, { glow: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, t);
      tl.call(
        () => {
          fx.burst({ count: 2, at: r.position, spread: 0.06, life: [0.2, 0.3], size: [0.08, 0.12], endScale: 0.3, color: [RING_GOLD, HOT], shape: 'star', spin: [-3, 3], intensity: 2.6 });
          if (i < 6 && i % 2 === 0) fx.sfx('rarity_rare', { volume: 0.12, rate: 1.5 + i * 0.06, pitchJitter: 0, duration: 0.3 });
        },
        [],
        t + 0.05,
      );
    });
    tl.to(spring.scale, { x: 1, y: 1, z: 1, duration: 0.34, ease: 'elastic.out(1, 0.5)' }, 0.4);
    // the giant ring: the finish line, spinning above the pedestal
    tl.to(giant.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'back.out(1.6)' }, 0.5);
    tl.fromTo(giant.rotation, { y: 0 }, { y: 10 * Math.PI, duration: T_LOCK - 0.5, ease: 'none', immediateRender: false }, 0.5);
    tl.to(giant.rotation, { y: 11 * Math.PI, duration: T_UNC - 0.06 - T_LOCK, ease: 'power2.out' }, T_LOCK);
    // the HUD
    tl.to(hud, { opacity: 1, duration: 0.18, ease: 'power1.out' }, 0.14);

    /* S2 · spin dash — three revs, three jump cuts closer */
    const DASH = (dist: number, yaw: number, fov: number) => orbit({ target: [A0.x + 0.15, 0.48, A0.z], yaw, pitch: 6, dist, fov });
    c.shot(T_S2, DASH(2.35, 16, 38), { to: DASH(2.2, 18, 38), hold: REVS[0] - T_S2 });
    c.shot(REVS[0], DASH(1.75, 24, 38), { to: DASH(1.65, 26, 38), hold: REVS[1] - REVS[0], roll: -0.03, rollTo: -0.04 });
    c.shot(REVS[1], DASH(1.3, 32, 40), { to: DASH(1.2, 34, 40), hold: REVS[2] - REVS[1], roll: -0.07, rollTo: -0.08 });
    c.shot(REVS[2], DASH(1.0, 40, 44), { to: DASH(0.92, 42, 46), hold: T_REL - REVS[2], roll: -0.1, rollTo: -0.12 });
    tl.call(
      () => {
        mode = 1;
        fx.sfx('vfx_halftone', { volume: 0.35, rate: 1.6 });
        fx.burst({ count: 1, at: A0, life: 0.25, size: 0.5, endScale: 2.4, color: SKY, shape: 'ring', intensity: 2.6 });
        fx.burst({
          count: 14,
          at: A0,
          spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1, 2.5] },
          life: [0.2, 0.4],
          size: [0.025, 0.05],
          color: [SKY, HOT, LITE],
          shape: 'spark',
          stretch: 0.04,
          drag: 3,
          intensity: 3,
        });
        fx.light([A0.x + 0.3, A0.y + 0.6, A0.z + 0.6], { color: SKY, intensity: 9, duration: 0.6, distance: 4 });
        fx.key({ color: mixHex(WARM_BLUE, SKY, 0.3), intensity: 1.0, angle: 0.3, duration: 0.15, aim: [A0.x, 0.2, A0.z] });
      },
      [],
      T_BALL,
    );
    tl.to(ball.group.scale, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'back.out(2.6)' }, T_BALL);
    REVS.forEach((t, i) => {
      const k = (i + 1) / REVS.length;
      tl.to(rev, { k: 0.45 + 0.55 * k, duration: 0.05, ease: 'power2.out' }, t);
      tl.to(rev, { k: 0.3 + 0.5 * k, duration: 0.11, ease: 'power1.in' }, t + 0.05);
      tl.call(
        () => {
          fx.sfx('mythic_charge', { volume: 0.32 + 0.1 * i, rate: 1.55 + i * 0.28, duration: 0.2 });
          fx.sfx('ui_reroll', { volume: 0.28, rate: 1.5 + i * 0.15 });
          fx.burst({
            count: 6 + i * 3,
            at: [A0.x - 0.2, 0.09, A0.z],
            spread: [0.08, 0.02, 0.1],
            velocity: { dir: [-1, 0.45, 0.1], cone: 0.45, speed: [1.5 + k * 1.5, 3 + 3 * k] },
            life: [0.35, 0.65],
            size: [0.15, 0.3],
            endScale: 2.2,
            color: DUST,
            gravity: -0.2,
            drag: 2.4,
            shape: 'smoke',
            blend: 'alpha',
            intensity: [0.22, 0.36],
          });
          fx.burst({
            count: 6 + i * 4,
            at: [A0.x - 0.15, 0.08, A0.z],
            spread: 0.05,
            velocity: { dir: [-1, 0.6, 0], cone: 0.5, speed: [2, 5] },
            life: [0.15, 0.3],
            size: [0.02, 0.04],
            color: [SKY, HOT],
            gravity: 6,
            drag: 2,
            shape: 'spark',
            stretch: 0.05,
            hot: 0.8,
            intensity: 3,
          });
          fx.burst({ count: 1, at: A0, life: 0.18, size: 0.5 + 0.2 * i, endScale: 2.0, color: SKY, shape: 'ring', intensity: 2 });
          fx.shake(0.05 + 0.03 * i);
        },
        [],
        t,
      );
    });
    tl.to(rev, { k: 1, duration: T_REL - REVS[2] - 0.08, ease: 'power2.in' }, REVS[2] + 0.12);

    // the super-art cut-in: eyes + grin (mirrored so he faces where he's going), a tooth *ting*
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.2,
      from: 'left',
      y: 0.38,
      height: 0.27,
      window: 0.4,
      windowX: 0.34,
      labelSide: 'right',
      label: 'GOTTA\nGO FAST',
      sublabel: 'spin dash · carica',
      labelFont: 'display',
      colorA: '#0E2E9C',
      colorB: HUD_YELLOW,
      in: 0.12,
      hold: 0.3,
      out: 0.12,
      seed: 6,
    });
    {
      const win = band.window;
      const art = band.art;
      const flip = el('div', { position: 'absolute', inset: '0', transform: 'scaleX(-1)' });
      win.insertBefore(flip, art);
      flip.appendChild(art);
      const g = band.toWindow(IMG_GRIN[0], IMG_GRIN[1]);
      const sz = band.geom.height * 0.5;
      const star = el(
        'div',
        {
          position: 'absolute',
          left: `${g.x - sz / 2}px`,
          top: `${g.y - sz / 2}px`,
          width: `${sz}px`,
          height: `${sz}px`,
          background:
            'radial-gradient(circle, #FFFFFF 0%, rgba(255,255,255,0.9) 7%, rgba(255,246,218,0) 22%),' +
            'linear-gradient(90deg, rgba(255,255,255,0) 0%, #FFFFFF 50%, rgba(255,255,255,0) 100%) center / 100% 6% no-repeat,' +
            'linear-gradient(0deg, rgba(255,255,255,0) 0%, #FFFFFF 50%, rgba(255,255,255,0) 100%) center / 6% 100% no-repeat',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        art,
      );
      const tOn = T_CUTIN + 0.2;
      tl.fromTo(star, { opacity: 0, scale: 0.2, rotation: -30 }, { opacity: 1, scale: 1, rotation: 0, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(star, { opacity: 0, scale: 0.4, rotation: 25, duration: 0.14, ease: 'power2.in' }, tOn + 0.1);
      tl.call(() => void fx.sfx('mythic_coin', { volume: 0.3, rate: 2.4, pitchJitter: 0, duration: 0.25 }), [], tOn);
    }
    tl.call(() => void fx.sfx('card_whoosh', { volume: 0.36, rate: 1.35 }), [], T_CUTIN);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* S3 · release, front lane, loop-de-loop */
    c.shot(T_REL, COURSE, { to: TRACK, hold: T_S4 - T_REL + 0.1, roll: -0.035, rollTo: 0.02 });
    let stopTrail: ((fade?: number) => void) | null = null;
    let stopCore: ((fade?: number) => void) | null = null;
    tl.call(
      () => {
        mode = 2;
        lastP.copy(A0);
        lastT = 0;
        rig.breathing = 0.35;
        fx.sfx('card_whoosh', { volume: 0.85, rate: 1.2 });
        fx.sfx('ui_reroll', { volume: 0.4, rate: 1.35 });
        fx.ambience(0.42, 0.2);
        fx.post('exposure', 0.95, 0.2);
        fx.post('vignette', 0.7, 0.3);
        fx.key({ color: WARM_BLUE, intensity: 0.9, angle: 0.5, duration: 0.2 });
        fx.shockwave(A0, { color: SKY, radius: 1.3, duration: 0.3, facing: 'camera', intensity: 2.2, thickness: 0.07 });
        fx.burst({
          count: 16,
          at: [A0.x, 0.1, A0.z],
          ring: { radius: [0.2, 0.4] },
          velocity: { radial: [1.5, 3.5], dir: [0, 1, 0], cone: 0.4, speed: [0.2, 0.6] },
          life: [0.45, 0.8],
          size: [0.2, 0.38],
          endScale: 2.3,
          color: DUST,
          gravity: -0.2,
          drag: 2.5,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.22, 0.38],
        });
        fx.shake(0.16);
        fx.fov(3);
        followLight = fx.light(A0, { color: SKY, intensity: 9, duration: TU + 0.1, ease: 'power1.in', distance: 5 });
        stopTrail = fx.trail(ball.group, { color: SKY, width: 0.26, length: 12, intensity: 2.4 });
        stopCore = fx.trail(ball.group, { color: '#FFFFFF', width: 0.07, length: 8, intensity: 2.2 });
      },
      [],
      T_REL,
    );
    tl.set(track.inten, { value: 1.3 }, T_REL);
    tl.to(prog, { T: TU, duration: TU, ease: 'none', onUpdate: applyCourse }, T_REL);
    tl.fromTo(
      clockT,
      { t: 0 },
      {
        t: TU,
        duration: TU,
        ease: 'none',
        immediateRender: false,
        onUpdate: () => {
          const cs = Math.round(clockT.t * 100);
          const ss = Math.floor(cs / 100);
          timeEl.textContent = `0'${ss < 10 ? '0' : ''}${ss}"${String(cs % 100).padStart(2, '0')}`;
        },
      },
      T_REL,
    );
    c.caption(T_CAPTION, { speaker: 'Sonic', line: 'Sei troppo lento!', original: "You're too slow!", cps: 30, hold: 0.85 });

    // every ring: four-point sparkle + a "ching" one semitone higher, alternating left / right; the HUD counts
    RING_TAUS.forEach((tau, i) => {
      tl.call(
        () => {
          const r = rings[i]!;
          r.visible = false;
          const p = r.position;
          fx.burst({
            count: 4,
            at: p,
            spread: 0.04,
            velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.8, 1.6] },
            life: [0.22, 0.32],
            size: [0.09, 0.14],
            endScale: 0.3,
            color: [RING_GOLD, HOT],
            shape: 'star',
            drag: 4,
            spin: [-3, 3],
            intensity: 3.2,
          });
          fx.burst({ count: 1, at: p, life: 0.2, size: 0.3, endScale: 2.2, color: GOLD, shape: 'ring', intensity: 2.4 });
          fx.burst({
            count: 6,
            at: p,
            spread: 0.1,
            velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 3] },
            life: [0.15, 0.3],
            size: [0.02, 0.035],
            color: [GOLD, HOT],
            shape: 'spark',
            stretch: 0.03,
            drag: 3,
            intensity: 3,
          });
          fx.sfx('mythic_coin', { volume: 0.4, rate: 1.32 * Math.pow(2, i / 12), pitchJitter: 0, pan: i % 2 ? 0.45 : -0.45, duration: 0.24 });
          ringsEl.textContent = String(i + 1);
        },
        [],
        T_REL + tau,
      );
      tl.fromTo(ringsEl, { scale: 1.45 }, { scale: 1, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_REL + tau);
    });

    // placed slabs hop as he blows past (closest approach along the ground part of the course)
    const PASS_R = 1.5;
    tableSlabs.forEach((s) => {
      const sp = s.group.position;
      let best = Infinity;
      let bestT = 0;
      for (let k = 0; k <= 120; k++) {
        const t = (TC * k) / 120;
        pathAt(t, S);
        const d = Math.hypot(S.x - sp.x, (S.y - sp.y) * 0.6, S.z - sp.z);
        if (d < best) {
          best = d;
          bestT = t;
        }
      }
      if (best < PASS_R) {
        const f = 1 - best / PASS_R;
        tl.call(() => fx.jolt(s.group, { height: 0.03 + 0.11 * f, tilt: 0.04 + 0.08 * f, duration: 0.3 }), [], T_REL + bestT);
      }
    });

    // loop-de-loop: camera leans in, slow motion upside down at the top, doppler
    tl.call(() => rig.push(0.08, 0.3), [], T_REL + TA - 0.05);
    c.ramp(T_RAMP_LOOP, 0.3, { in: 0.05, hold: 0.13, out: 0.12 });
    tl.call(() => void fx.sfx('card_whoosh', { volume: 0.42, rate: 0.85 }), [], T_REL + TA + DB * 0.4);
    tl.call(() => rig.push(0, 0.35), [], T_REL + TB);
    tl.to(track.inten, { value: 0, duration: 0.35, ease: 'power1.in' }, T_REL + TRACK_END + 0.2);
    tl.to(track.preview, { value: 0, duration: 0.3, ease: 'power1.in' }, T_REL + TRACK_END + 0.1);

    /* S4 · the spring: squash… BOING, straight up and out of frame */
    c.shot(T_S4, SPRING_CAM, { to: SPRING_CAM, hold: T_LAUNCH - T_S4, roll: 0.04, rollTo: 0.04 });
    tl.call(
      () => {
        fx.sfx('card_place', { volume: 0.32, rate: 1.5 });
        fx.burst({
          count: 10,
          at: [SPRING_AT.x, 0.1, SPRING_AT.z],
          ring: { radius: [0.25, 0.4] },
          velocity: { radial: [1, 2.2], dir: [0, 1, 0], cone: 0.4, speed: [0.1, 0.4] },
          life: [0.4, 0.7],
          size: [0.15, 0.28],
          endScale: 2.2,
          color: DUST,
          drag: 2.4,
          shape: 'smoke',
          blend: 'alpha',
          intensity: [0.22, 0.34],
        });
      },
      [],
      T_SPRING,
    );
    tl.to(cap.userData, { emis: 2.6, duration: 0.04, ease: 'power2.out' }, T_SPRING + 0.02);
    tl.to(cap.userData, { emis: 0.35, duration: 0.45, ease: 'power2.out' }, T_LAUNCH + 0.02);
    tl.call(
      () => {
        fx.sfx('vfx_halftone', { volume: 0.75, rate: 0.7 });
        fx.sfx('card_whoosh', { volume: 0.5, rate: 1.4 });
        fx.shockwave([SPRING_AT.x, SPRING_AT.y + 0.03, SPRING_AT.z], { color: SPRING_RED, radius: 1.1, duration: 0.35, facing: 'y', intensity: 2.2, thickness: 0.08 });
        fx.burst({
          count: 18,
          at: SP,
          spread: 0.12,
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [3, 7] },
          life: [0.2, 0.4],
          size: [0.025, 0.05],
          color: [GOLD, HOT, SPRING_RED],
          gravity: 6,
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          hot: 0.8,
          intensity: 3,
        });
        fx.light([SP.x, SP.y + 0.3, SP.z + 0.4], { color: SPRING_RED, intensity: 10, duration: 0.35, distance: 4 });
        fx.shake(0.18);
        fx.fov(4);
        rig.dutch(0, 0.3);
      },
      [],
      T_LAUNCH,
    );
    c.move(T_LAUNCH + 0.02, SPRING_UP, 0.36, 'power2.out');
    tl.call(
      () => {
        stopTrail?.(0.12);
        stopCore?.(0.1);
        mode = 0;
        ball.group.visible = false;
      },
      [],
      T_GONE,
    );

    // Sonic 2 title-card wipe: blue panel, cut underneath
    c.wipe(T_WIPE, { color: '#1D4FD8', dir: 'right', duration: WIPE_D, hold: 0.05, slant: 14 });
    tl.call(() => void fx.sfx('ui_swap', { volume: 0.45, rate: 1.2 }), [], T_WIPE);
    tl.set(hud, { opacity: 0 }, T_S5);
    tl.to(spring.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.05 }, T_S5);

    /* S5 · THE TITLE SCREEN: the emblem slams in, Sonic rises out of it */
    c.shot(T_S5, { position: [-0.35, 4.15, 5.6], target: [0, 3.72, -3.0], fov: 44 }, {
      to: { position: [0.25, 4.05, 4.7], target: [0, 3.86, -3.0], fov: 44 },
      hold: T_S6 - T_S5,
    });
    tl.call(
      () => {
        rig.breathing = 0.3;
        fx.ambience(0.16, 0.1);
        fx.post('exposure', 0.9, 0.1);
        fx.post('vignette', 0.95, 0.1);
        fx.key({ color: WARM_BLUE, intensity: 0.9, angle: 0.34, duration: 0.1 });
        ctx.sm.key.aimAt(pedestalTop);
        fx.edgeGlow(GOLD, 0.12, 0.2);
        fx.haze(GOLD, 0.3, 0.8);
      },
      [],
      T_S5,
    );
    tl.fromTo(emblem.group.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'back.out(1.7)', immediateRender: false }, T_EMB);
    tl.fromTo(emblem.group.rotation, { y: 1.1 }, { y: 0, duration: 0.42, ease: 'elastic.out(1, 0.55)', immediateRender: false }, T_EMB);
    tl.fromTo(emblem.wings.scale, { x: 0.05 }, { x: 1, duration: 0.3, ease: 'back.out(2)', immediateRender: false }, T_EMB + 0.06);
    tl.fromTo(emblem.burstAmt, { value: 0 }, { value: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_EMB);
    tl.call(
      () => {
        fx.sfx('rarity_epic', { volume: 0.5, rate: 1.1 });
        fx.sfx('card_whoosh', { volume: 0.4, rate: 0.9 });
        fx.flash(HOT, 0.1, 0.2);
        tmp.set(EMB.x, EMB.y, EMB.z + 0.3);
        fx.shockwave(tmp, { color: GOLD, radius: 3.8, duration: 0.5, facing: 'camera', intensity: 1.8, thickness: 0.04 });
        fx.light([EMB.x, EMB.y, EMB.z + 1.6], { color: '#FFE6B0', intensity: 14, duration: 1.0, distance: 8 });
      },
      [],
      T_EMB,
    );
    // he rises out of the emblem, over the ring — the title screen pose
    tl.to(emblem.portrait.position, { y: PORT_Y, duration: 0.36, ease: 'back.out(1.5)' }, T_RISE);
    tl.call(() => void fx.sfx('mythic_star', { volume: 0.38, rate: 1.2 }), [], T_RISE + 0.04);
    tl.call(
      () => {
        // the grin glints
        const lx = 0.05 + (IMG_GRIN[0] - 0.5) * PORT_H * aspect;
        const ly = PORT_Y + (0.5 - IMG_GRIN[1]) * PORT_H;
        tmp.set(EMB.x + lx, EMB.y + ly, EMB.z + 0.12);
        fx.burst({ count: 1, at: tmp, life: 0.36, size: 0.55, endScale: 0.2, color: HOT, shape: 'star', intensity: 4.2, spin: 2 });
        fx.burst({ count: 1, at: tmp, life: 0.2, size: 0.2, endScale: 2.4, color: GOLD, shape: 'ring', intensity: 2 });
        fx.sfx('mythic_coin', { volume: 0.32, rate: 2.6, pitchJitter: 0, duration: 0.3 });
      },
      [],
      T_TING,
    );
    // …then curls up into a ball, in place
    tl.to(emblem.portrait.scale, { x: 0.12, y: 0.12, duration: 0.12, ease: 'power3.in' }, T_CURL);
    tl.to(emblem.portrait.rotation, { z: -2.2 * Math.PI, duration: 0.12, ease: 'power2.in' }, T_CURL);
    tl.to(emblem.portOp, { value: 0, duration: 0.05 }, T_CURL + 0.09);
    tl.call(
      () => {
        mode = 3;
        rev.k = 1;
        ball.group.visible = true;
        ball.group.position.copy(B0);
        ball.group.scale.setScalar(0.2);
        fx.sfx('ui_swap', { volume: 0.4, rate: 1.5 });
        fx.burst({ count: 1, at: B0, life: 0.22, size: 0.6, endScale: 2.2, color: SKY, shape: 'ring', intensity: 2.6 });
      },
      [],
      T_CURL + 0.1,
    );
    tl.to(ball.group.scale, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(2.4)' }, T_CURL + 0.1);

    /* S6 · HOMING ATTACK: lock-on, hop, dash, SONIC BOOM, through the giant ring */
    c.shot(T_S6, orbit({ target: [0, 2.75, -1.9], yaw: 34, pitch: -4, dist: 7.2, fov: 52 }), {
      to: orbit({ target: [0, 2.55, -1.6], yaw: 26, pitch: -5, dist: 6.3, fov: 52 }),
      hold: T_UNC - T_S6,
      roll: -0.08,
      rollTo: -0.03,
      ease: 'power1.in',
    });
    tl.call(
      () => {
        fx.ambience(0.22, 0.15);
        fx.key({ color: mixHex(WARM_BLUE, RING_GOLD, 0.3), intensity: 1.0, angle: 0.36, duration: 0.2 });
      },
      [],
      T_S6,
    );
    tl.fromTo(reticle.amt, { value: 0 }, { value: 1, duration: 0.06, ease: 'none', immediateRender: false }, T_S6 + 0.02);
    tl.fromTo(reticle.rad, { value: 0.95 }, { value: 0.42, duration: T_LOCK - T_S6 - 0.02, ease: 'power3.in', immediateRender: false }, T_S6 + 0.02);
    tl.fromTo(reticle.rot, { value: 0 }, { value: Math.PI * 1.5, duration: T_LOCK - T_S6 - 0.02, ease: 'power2.out', immediateRender: false }, T_S6 + 0.02);
    tl.fromTo(reticle.lock, { value: 0 }, { value: 1.4, duration: 0.03, immediateRender: false }, T_LOCK);
    tl.to(reticle.lock, { value: 0, duration: 0.16, ease: 'power2.out' }, T_LOCK + 0.03);
    tl.to(reticle.rad, { value: 0.5, duration: 0.06, ease: 'power2.out' }, T_LOCK);
    tl.to(reticle.amt, { value: 0, duration: 0.08, ease: 'power1.in' }, T_UNC - 0.08);
    tl.call(() => void fx.sfx('stat_tick', { volume: 0.35, rate: 1.6 }), [], T_S6 + 0.06);
    tl.call(
      () => {
        fx.sfx('ui_click', { volume: 0.6, rate: 1.25 });
        fx.sfx('stat_tick', { volume: 0.5, rate: 2.0 });
      },
      [],
      T_LOCK,
    );

    // the dash
    tl.call(
      () => {
        mode = 4;
        lastP.copy(B0);
        lastS = 0;
        dirV.set(0, 1, 0);
        fx.sfx('card_whoosh', { volume: 0.7, rate: 1.3 });
        followLight = fx.light(B0, { color: SKY, intensity: 10, duration: DIVE_D + 0.05, distance: 6 });
        stopTrail = fx.trail(ball.group, { color: SKY, width: 0.3, length: 14, intensity: 2.6 });
        stopCore = fx.trail(ball.group, { color: '#FFFFFF', width: 0.08, length: 9, intensity: 2.4 });
      },
      [],
      T_DIVE,
    );
    tl.to(dive, { s: 1, duration: DIVE_D, ease: 'none', onUpdate: applyDive }, T_DIVE);
    // SONIC BOOM — the sound barrier breaks: vapour cone, shock ring, the signature thunder, slow motion
    tl.call(
      () => {
        fx.sfx(sigKey, { volume: 0.85 });
        fx.sfx('clash_hit', { volume: 0.35, rate: 1.4 });
        fx.shockwave(ball.group.position, { color: '#E8F3FF', radius: 1.8, duration: 0.35, facing: 'camera', intensity: 2.6, thickness: 0.05 });
        fx.shock(ball.group.position, { strength: 0.035, duration: 0.45, radius: 0.6 });
        fx.flash('#DCEBFF', 0.14, 0.18);
        fx.shake(0.3);
        fx.fov(5);
        fx.edgeGlow(SKY, 0.35, 0.06);
        fx.ambience(0.1, 0.06);
        fx.post('exposure', 0.78, 0.06);
        fx.haze(SKY, 0.25, 0.4);
      },
      [],
      T_BOOM,
    );
    tl.fromTo(cone.amt, { value: 0 }, { value: 1, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_BOOM);
    tl.to(emblem.burstAmt, { value: 0.2, duration: 0.06 }, T_BOOM);
    tl.fromTo(cone.mesh.scale, { x: 0.5, y: 0.6, z: 0.5 }, { x: 1, y: 1.1, z: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_BOOM);
    tl.to(cone.amt, { value: 0, duration: 0.1, ease: 'power1.in' }, T_UNC - 0.08);
    c.ramp(T_BOOM + 0.01, 0.22, { in: 0.04, hold: 0.12, out: 0.1 });
    c.focusLines(T_BOOM + 0.02, { color: '#E9F3FF', inner: 0.4, density: 1.1, opacity: 0.5, in: 0.05, hold: 0.18, out: 0.08 });
    // the giant ring heats up as the ball lines up with it: warp
    tl.to(giant.userData, { glow: 3.5, duration: 0.2, ease: 'power2.in' }, T_UNC - 0.22);
    tl.to(giant.userData, { glow: 4.5, duration: 0.03 }, T_UNC - 0.02);
    tl.call(() => void fx.sfx('mythic_portal', { volume: 0.5, rate: 1.3 }), [], T_UNC - 0.14);
    tl.to(ball.flash, { value: 1.6, duration: 0.06, ease: 'power2.in' }, T_UNC - 0.06);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */

    /* S7 · GOAL: the uncurl, the signpost spin, the emeralds, Super */
    c.shot(T_UNC, SHOT.hero({ dist: 3.9, pitch: -8, yaw: -14, fov: 46 }), {
      to: SHOT.hero({ dist: 3.45, pitch: -6, yaw: -5, fov: 44 }),
      hold: SPIN_D + 0.1,
      roll: 0.06,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE + 0.12 - T_HERO - 0.14, 'power2.inOut');
    c.tableQuake(T_UNC + 0.02, { height: 0.16, tilt: 0.12, duration: 0.45, stagger: 0.03 });
    tl.call(
      () => {
        mode = 0;
        ball.group.visible = false;
        followLight = null;
        stopTrail?.(0.15);
        stopCore?.(0.12);
        fx.sfx('vfx_impact', { volume: 0.5, rate: 1.2 });
        fx.sfx('rarity_rare', { volume: 0.3, rate: 0.9 });
        fx.hitStop(0.08, 0.04);
        fx.shake(0.45);
        fx.fov(5);
        fx.flash(LITE, 0.07, 0.14);
        fx.shock(R, { strength: 0.03, duration: 0.5, radius: 0.75 });
        fx.light([R.x, R.y, R.z + 0.8], { color: SKY, intensity: 16, duration: 0.45, distance: 8 });
        fx.ambience(0.45, 0.04);
        fx.post('exposure', 0.9, 0.1);
        fx.key({ color: LITE, intensity: 1.5, angle: 0.4, duration: 0.05 });
        fx.edgeGlow(BLUE, 0.32, 0.05);
        fx.pedestalGlow(SKY, 5.5, 0.04);
        fx.pedestalKick(30, 1.6);
        fx.shockwave(R, { color: SKY, radius: 3.0, duration: 0.5, facing: 'camera', intensity: 3, thickness: 0.06 });
        fx.shockwave(R, { color: GOLD, radius: 2.3, duration: 0.42, facing: 'camera', intensity: 2.2, thickness: 0.05, delay: 0.05 });
        fx.shockwave([R.x, pedestalTop.y + 0.02, R.z], { color: BLUE, radius: 3.6, duration: 0.6, facing: 'y', intensity: 2.4 });
        const toCam = new THREE.Vector3().subVectors(cam.position, R).normalize();
        // quill shards spat out by the uncurl
        fx.burst({
          count: 34,
          at: R,
          spread: 0.12,
          velocity: { dir: toCam, cone: Math.PI * 0.5, speed: [4, 9] },
          life: [0.3, 0.55],
          size: [0.06, 0.12],
          color: [BLUE, LITE, NAVY],
          gravity: 2,
          drag: 3,
          shape: 'shard',
          spin: [-10, 10],
          intensity: 2.6,
        });
        fx.burst({
          count: 50,
          at: R,
          spread: 0.1,
          velocity: { dir: toCam, cone: Math.PI * 0.6, speed: [5, 12] },
          life: [0.18, 0.4],
          size: [0.02, 0.045],
          color: [SKY, '#FFFFFF', LITE],
          drag: 2.2,
          gravity: 3,
          shape: 'spark',
          stretch: 0.07,
          hot: 1,
          intensity: 3.4,
        });
        // the giant ring collapses into gold sparkles
        for (let k = 0; k < 22; k++) {
          const a = (k / 22) * TAU;
          const lx = Math.cos(a) * GIANT_R;
          const ly = Math.sin(a) * GIANT_R;
          fx.burst({
            count: 2,
            at: [R.x + lx, R.y + ly * Math.cos(RING_TILT), R.z + ly * Math.sin(RING_TILT)],
            spread: 0.05,
            velocity: { radial: [0.8, 1.8], dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 0.9] },
            life: [0.25, 0.45],
            size: [0.06, 0.11],
            endScale: 0.3,
            color: [RING_GOLD, HOT, GOLD],
            drag: 3,
            shape: 'star',
            spin: [-4, 4],
            intensity: 3,
          });
        }
        // the emblem bursts into gold sparkles too
        fx.burst({
          count: 70,
          at: [EMB.x, EMB.y + 0.2, EMB.z + 0.2],
          spread: [2.4, 1.4, 0.3],
          velocity: { dir: [0, 1, 0.3], cone: Math.PI, speed: [0.3, 1.4] },
          life: [0.4, 0.8],
          size: [0.04, 0.09],
          color: [RING_GOLD, HOT, '#FFFFFF'],
          drag: 2,
          gravity: 1,
          shape: 'star',
          spin: [-3, 3],
          intensity: 2.6,
        });
        slab.pulse(4, 0.8);
        slab.sweep(0.5, 2);
        fx.tween(slab.portraitGlow, { value: 1.3, duration: 0.15 });
      },
      [],
      T_UNC,
    );
    tl.call(() => void fx.sfx('card_whoosh', { volume: 0.32, rate: 1.6 }), [], T_UNC + 0.06);
    tl.to(giant.scale, { x: 0.0001, y: 1.25, duration: 0.14, ease: 'power3.in' }, T_UNC + 0.02);
    tl.set(giant, { visible: false }, T_UNC + 0.17);
    tl.to(emblem.group.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.18, ease: 'back.in(1.6)' }, T_UNC + 0.03);
    tl.to(emblem.burstAmt, { value: 0, duration: 0.12 }, T_UNC);
    tl.set(emblem.group, { visible: false }, T_UNC + 0.22);
    tl.call(
      () => {
        fx.ambience(0.34, 0.5);
        fx.key({ color: WARM_BLUE, intensity: 1.05, angle: 0.3, duration: 0.5 });
        fx.edgeGlow(BLUE, 0.16, 0.5);
        fx.pedestalGlow(BLUE, 3, 0.5);
      },
      [],
      T_UNC + 0.15,
    );

    // the slab comes out of the ball and spins like the end-of-act signpost, one clack per half turn
    reveal(ctx, tl, T_UNC);
    const SPIN_A = 6 * Math.PI;
    tl.fromTo(slab.body.scale, { x: 0.22, y: 0.22, z: 0.22 }, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'back.out(2.2)', immediateRender: false }, T_UNC);
    tl.fromTo(slab.body.rotation, { x: 0.25, y: -SPIN_A, z: 0 }, { x: 0, y: 0, z: 0, duration: SPIN_D, ease: 'power3.out', immediateRender: false }, T_UNC);
    tl.fromTo(slab.body.position, { y: 0.35, z: 0.2 }, { y: 0, z: 0, duration: SPIN_D, ease: 'back.out(1.8)', immediateRender: false }, T_UNC);
    for (let k = 5; k >= 1; k--) {
      const t = SPIN_D * (1 - Math.cbrt((k * Math.PI) / SPIN_A));
      tl.call(() => void fx.sfx('stat_tick', { volume: 0.28 + (5 - k) * 0.05, rate: 1.1 + k * 0.08, pitchJitter: 0 }), [], T_UNC + t);
    }

    // the seven Chaos Emeralds whirl around it…
    tl.call(
      () => {
        orbLive = true;
        fx.sfx('mythic_star', { volume: 0.42, rate: 1.15 });
      },
      [],
      T_GEMS,
    );
    tl.fromTo(orb, { r: 0 }, { r: ORB_R, duration: 0.26, ease: 'back.out(1.7)', immediateRender: false }, T_GEMS);
    tl.fromTo(orb, { a: -1.2 }, { a: 3.4, duration: T_HERO - T_GEMS + 0.2, ease: 'power2.out', immediateRender: false }, T_GEMS);
    gems.forEach((g, i) => tl.to(g.scale, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'back.out(2)' }, T_GEMS + i * 0.015));

    // …HERO FRAME: it lands face-front — the emeralds flash gold, Super Sonic
    c.heroFrame(T_HERO, { color: GOLD });
    tl.call(
      () => {
        fx.sfx('vfx_aura', { volume: 0.6, rate: 1.25 });
        fx.sfx('card_place', { volume: 0.4, rate: 1.1 });
        fx.shockwave(R, { color: GOLD, radius: 2.4, duration: 0.45, facing: 'camera', intensity: 2.2, thickness: 0.05 });
        fx.light([R.x, R.y, R.z + 0.9], { color: GOLD, intensity: 10, duration: 0.5, distance: 7 });
        fx.pedestalGlow(GOLD, 4.5, 0.05);
        slab.pulse(3.6, 0.7);
        for (const g of gems)
          fx.burst({ count: 3, at: g.position, spread: 0.05, velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 1.2] }, life: [0.2, 0.32], size: [0.08, 0.13], endScale: 0.3, color: [GOLD, HOT], shape: 'star', drag: 3, spin: [-3, 3], intensity: 3.2 });
        // the Super aura: golden embers licking up around the slab
        fx.burst({
          count: 70,
          at: [R.x, R.y - 0.4, R.z + 0.05],
          spread: [0.6, 0.5, 0.15],
          velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.8, 2.2] },
          life: [0.35, 0.7],
          size: [0.02, 0.05],
          color: [GOLD, HOT, RING_GOLD],
          gravity: -0.8,
          drag: 1.4,
          shape: 'ember',
          intensity: 3,
        });
      },
      [],
      T_HERO,
    );
    tl.fromTo(props.goldFlash, { value: 0 }, { value: 1.4, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_HERO);
    tl.to(props.goldFlash, { value: 0.5, duration: 0.14, ease: 'power1.out' }, T_HERO + 0.05);
    tl.call(() => fx.pedestalGlow(GOLD, 2.6, 0.35), [], T_HERO + 0.14);
    // they wink out one by one, a ripple of twinkles around the halo
    gems.forEach((g, i) => {
      const t = T_WINK + i * 0.014;
      tl.to(g.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.09, ease: 'back.in(2)' }, t);
      tl.call(
        () => {
          fx.burst({ count: 1, at: g.position, life: 0.26, size: 0.26, endScale: 0.2, color: GEM_COLS[i]!, shape: 'star', intensity: 3.6, spin: 3 });
          fx.burst({ count: 3, at: g.position, spread: 0.04, velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.4, 1] }, life: [0.15, 0.28], size: [0.03, 0.05], color: [GEM_COLS[i]!, HOT], shape: 'dot', drag: 3, intensity: 3 });
        },
        [],
        t + 0.08,
      );
    });
    tl.call(
      () => {
        orbLive = false;
        gemRoot.visible = false;
      },
      [],
      T_WINK + 0.22,
    );

    // a last cocky glint
    tl.call(
      () => {
        const at = slabPoint(ctx, 0.36, 0.66, 0.1, new THREE.Vector3());
        fx.burst({ count: 1, at, life: 0.4, size: 0.42, endScale: 0.2, color: HOT, shape: 'star', intensity: 4.4, spin: 2 });
        fx.burst({ count: 1, at, life: 0.22, size: 0.16, endScale: 2, color: GOLD, shape: 'ring', intensity: 2 });
        fx.sfx('mythic_coin', { volume: 0.3, rate: 2.6, pitchJitter: 0, duration: 0.3 });
      },
      [],
      T_GLINT,
    );
    tl.to(slab.portraitGlow, { value: 1, duration: 0.3, ease: 'power1.out' }, T_GLINT - 0.1);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default ringRush;
