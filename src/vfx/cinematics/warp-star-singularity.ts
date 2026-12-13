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
import { cutscene, SHOT, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  SINGOLARITÀ STELLARE — Kirby (Kirby series)                        ~6.5 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.35 s for the hit-stops and the slow-motion on the tomato)
 *
 *  The joke of Kirby is the shape of the whole thing: the cutest thing in the universe arrives on a star,
 *  says «poyo», smells food… and then swallows the room like a black hole. Cute → cosmic → cute.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.95  SKY, looking up into the dark vault · STAR KO IN REVERSE. A Smash-Bros "Star KO" twinkle
 *                *pings* far up in the dark (here it's Kirby coming BACK): out of it the Warp Star swoops in
 *                with the slab riding it, growing from a speck, a pastel rainbow ribbon (pink / butter / sky)
 *                and a wake of tumbling stars, and banks out of frame left. Caption (untranslatable, so it
 *                comes with a translator's note): «Poyo!  [trad.: «Ho ancora fame.»]» (ぽよ！).
 *                SFX: mythic_star (the signature) on the twinkle, card_whoosh on the fly-by.
 *  S2 0.95–2.42  MEDIUM, front, drifting in · THE WARP STAR LANDS. Hard cut: the star comes back in on a
 *                big arc from the left (Kirby's Adventure / the anime's Warp Star ride) and BOING ×3 on the
 *                pedestal — squash & stretch with the contact pinned to the travertine, a hit-stop and a happy
 *                360° twirl on the first hop, pink ground rings, the whole table hops. On the third boop the
 *                slab tilts its head like Kirby and «POYO!» pops out with a comic fan of three stars. The
 *                slab hops off; the Warp Star zips away up-left… *ping*: Star KO (the gag, again).
 *
 *  II · MANIFESTAZIONE
 *  S3 2.42–3.27  WIDE, low, from the players' side · HE SMELLS FOOD. The lights die to a pink dusk. KIRBY
 *                HIMSELF looms enormous in the haze behind the pedestal (duotone apparition, plum shadows /
 *                pastel-pink light, masked on the portrait's alpha so he reads as a clean round silhouette),
 *                mouth already open. A MAXIM TOMATO (glossy red, white "M", green calyx) pops up on the table
 *                behind the pedestal with a pickup *bling*; the slab turns to look at it. Fighting-game
 *                CUT-IN low across the frame (the giant stays visible above it) on his face — the eyes and
 *                the open mouth, two hungry star glints in his eyes, Dream Land sky behind —
 *                «IPERNOVA · super-risucchio» (Kirby: Triple Deluxe's Hypernova inhale).
 *  S4 3.27–4.22  LOW HERO ANGLE, dutch, pushing in under the giant · THE INHALE (Kirby's signature move, done
 *                right): a custom GPU funnel of 950 air-streaks and little stars is sucked off the table into
 *                his mouth, a pastel galaxy whirl spins in the mouth itself, manga inhale lines close in,
 *                travertine dust and pastel streaks drag across the table, every slab on the table creeps
 *                toward the pedestal, the room light itself is swallowed, the slab is tugged up, rattling.
 *                The tomato resists (wiggle), is ripped off the table and hoovered up the funnel — SPEED RAMP
 *                0.3× as it flies past the slab — and vanishes into the mouth: «GULP!», cheeks puffed.
 *  S5 4.22–4.86  MEDIUM, front, the giant behind · STAR SPIT. A beat of trembling stillness on the puffed
 *                giant… then he spits the swallowed power out as a STAR (Kirby's oldest attack: inhale,
 *                spit it back as a star bullet): the star corkscrews down from his mouth with a rainbow trail
 *                and slams behind the slab — POP! (4.64) Glowing star silhouette bursting outward, a shower of
 *                stars and five big spit-stars, pink rings, the whole table jumps, the giant bursts away. The
 *                POP plays in this medium framing so the silhouette reads; the cut lands on its after-shock.
 *
 *  III · HERO FRAME
 *  S6 4.86–6.46  LOW HERO → mythic pose. Hard cut: the freed slab drops into its hover with a soft
 *                bob, HERO FRAME + title at 4.90 (warm narrow key, flare on the plaque, butter ring), a halo of
 *                tiny stars drifting off. Then the KIRBY DANCE — sway left, sway right, pose — with three
 *                chirps and a star on each beat (5.52), two corner twinkles, settle 6.26 → 6.46.
 *
 *  Source nods: the Warp Star ride + rainbow trail · Smash Bros "Star KO" twinkle · «Poyo!» · the head tilt ·
 *  the Maxim Tomato pickup · the Inhale / Hypernova · cheeks puffed after swallowing · the Star Spit ·
 *  the Kirby victory dance.
 *
 *  Sound (the character's theme plays underneath — sparse on purpose): mythic_star twinkle · card_whoosh fly-by ·
 *  vfx_halftone boings ×3 + chirp · card_whoosh exit + mythic_coin ping · vfx_cosmic (the giant) · mythic_coin
 *  bling · mythic_charge + whoosh (cut-in) · mythic_portal + vfx_stealth (inhale) · card_place gulp ·
 *  card_whoosh spit · vfx_halftone + mythic_star + mythic_explosion (POP) · ui_hover chirps (dance).
 */

// Palette (Kirby): pink / rose come from the roster, the rest is bespoke pastel.
const STAR_IN = '#FFE9A6';
const STAR_OUT = '#F4B53F';
const BUTTER = '#FFD25E';
const SKY = '#A9DCFF';
const MILK = '#FFF8FB';
const PLUM = '#3B0F2E';
/** Warm travertine dust: light enough to read against the dark basalt. */
const DUST = ['#CFC7B8', '#E8DCCB', '#B8AD9C'] as const;

const STAR_R = 0.92;
const STAR_r = 0.5;
/** Star centre in slab-local space while it is being ridden. */
const RIDE_Y = -0.92;
const RIDE_Z = -0.22;
/** Slab-local distance from the slab centre down to the star's bottom tips (incl. bevel), × cos(tilt). */
const FOOT = (-RIDE_Y + STAR_R * 0.809 + 0.06) * 0.993;
/** Slight 3/4 yaw while riding (reads more 3D, keeps the glass off the environment's light panel). */
const YAW = 0.16;
/** World y where the star tips touch the pedestal drum. */
const CONTACT_Y = 0.33;

/* ── the giant: portrait 640×768, mouth opening centred at (0.422, 0.536) of the image ── */
const GIANT_H = 5.6;
const GIANT_W = (GIANT_H * 640) / 768;
const GIANT_AT: readonly [number, number, number] = [1.9, 3.65, -3.6];
const MOUTH = new THREE.Vector3(GIANT_AT[0] + (0.422 - 0.5) * GIANT_W, GIANT_AT[1] + (0.5 - 0.536) * GIANT_H, GIANT_AT[2] + 0.05);
/** Where the spit star slams in: behind the slab, past the drum's back edge. */
const POP_AT = new THREE.Vector3(0.05, 1.52, -1.6);
/** Burst centre of the POP, between the star and the slab (towards the camera). */
const POP_FRONT = new THREE.Vector3(0.05, 1.52, -0.9);
/** Star-KO pings. */
const TWINKLE_IN = new THREE.Vector3(2.7, 6.0, -4.4);
const STAR_EXIT = new THREE.Vector3(-3.6, 5.0, -3.2);
/** The Maxim Tomato sits on the table, P2's side of the pedestal. */
const TOM_SCALE = 1.5;
const TOM_AT = new THREE.Vector3(1.45, 0.27, -1.6);
const TOM_CTRL = new THREE.Vector3(2.5, 2.3, -1.3);

/* ── shots ── */
const SKY_A: CameraPose = { position: [0.7, 1.3, 2.9], target: [-0.5, 3.9, -1.3], fov: 54 };
const SKY_B: CameraPose = { position: [0.45, 1.36, 2.72], target: [-0.85, 3.72, -1.1], fov: 52 };
const RIDE_A: CameraPose = { position: [-0.6, 2.55, 5.7], target: [-1.0, 2.0, -0.55], fov: 47 };
const RIDE_B: CameraPose = { position: [0.1, 2.45, 5.1], target: [0, 1.72, -0.55], fov: 43 };
const WIDE_A: CameraPose = { position: [-1.3, 1.7, 6.6], target: [0.5, 2.72, -2.4], fov: 53 };
const WIDE_B: CameraPose = { position: [-1.1, 1.76, 6.15], target: [0.5, 2.75, -2.4], fov: 52 };
const INH_A: CameraPose = { position: [0.35, 1.45, 3.4], target: [1.0, 2.75, -2.0], fov: 52 };
const INH_B: CameraPose = { position: [0.45, 1.5, 3.0], target: [1.0, 2.8, -2.0], fov: 49 };
const SPIT_A: CameraPose = { position: [-0.35, 2.0, 4.4], target: [0.6, 2.2, -1.4], fov: 48 };
const SPIT_B: CameraPose = { position: [-0.3, 1.98, 4.15], target: [0.6, 2.17, -1.4], fov: 47 };
/** Slightly above the stock mythic pose: the settled slab reads glare-free, the pedestal stays in shot. */
const CAM_END: CameraPose = { position: [0, 2.75, 4.9], target: [0, 1.38, -0.55], fov: 40 };

/* ── timeline (s) ── */
const T_TW = 0.1;
const T_FLY = 0.34;
const T_S2 = 0.95;
const T_S3 = 2.42;
const T_GIANT = 2.44;
const T_TOM = 2.56;
const T_CUT = 2.8;
/** S3 runs until the cut-in has fully left the frame: the inhale shot opens clean, never under the band. */
const T_S4 = 3.27;
const T_TOM_FLY = 3.46;
const T_RAMP = 3.62;
const T_GULP = 4.08;
const T_S5 = 4.22;
const T_SPIT = 4.38;
const T_POP = 4.64;
const T_S6 = 4.86;
const T_HERO = 4.9;
const T_DANCE = 5.52;
const T_SETTLE = 6.26;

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

const mkAttr = (arr: Float32Array) => instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(arr, 4), 'vec4');

/**
 * Mouth whirl: N motes riding three spiral arms into the eye (analytic in TSL: the radius shrinks and the angular
 * speed grows as they fall in), plus a matching pastel "galaxy" disc whose glowing arms follow the same curves.
 * Everything lives in `root`'s local XY plane (aim its +z at the camera) and swirls counter-clockwise.
 */
const ARMS = 3;
const ARM_R = 2.6;
function makeWhirl(fx: FxScope, palette: readonly string[], disc: { outer: string; mid: string; inner: string }, n: number) {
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
    C[o] = (Math.random() - 0.5) * 0.12;
    C[o + 1] = Math.random() < 0.22 ? 1 : 0;
    C[o + 2] = Math.random();
  }
  const a = mkAttr(A);
  const b = mkAttr(B);
  const d = mkAttr(C);
  const vt = uniform(0);
  const amount = uniform(0);
  const rScale = uniform(1.5);
  const turns = uniform(0.36);
  const inten = uniform(2.0);
  const discInten = uniform(0.75);

  const TAU = 6.28318;
  const twist = (pp: THREE.Node<'float'>) => pp.add(pp.mul(pp).mul(1.3)).mul(turns.mul(TAU)).add(vt.mul(0.55));

  // ── motes
  const p = fract(a.z.add(vt.mul(a.w)));
  const inv = float(1).sub(p);
  const r = a.x.mul(rScale).mul(inv.pow(1.35)).add(0.02);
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

  const mat = fx.track(new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  const isStar = d.y;
  const size = b.w.mul(float(1.25).sub(p.mul(0.75))).mul(rScale.mul(0.6).add(0.4));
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
  mat.colorNode = b.xyz.mul(inten).mul(p.mul(1.2).add(0.7));
  mat.opacityNode = mask.mul(fade).mul(amount);
  const sprite = new THREE.Sprite(mat);
  // Sprites share one global quad: give ours a private copy so fx.add/remove can dispose it safely.
  sprite.geometry = fx.track(sprite.geometry.clone());
  sprite.count = n;
  sprite.frustumCulled = false;
  sprite.renderOrder = 22;
  sprite.position.z = 0.25;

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
  const discMesh = new THREE.Mesh(new THREE.CircleGeometry(ARM_R * 1.7, 96), dMat);
  discMesh.renderOrder = 3;
  discMesh.frustumCulled = false;

  const root = new THREE.Group();
  root.name = 'warp-whirl';
  root.add(discMesh, sprite);
  return { root, vt, amount, rScale, turns, inten, discInten };
}

/**
 * The INHALE funnel: N air-streaks (and a few tumbling pastel stars) spread over the table in front of the giant,
 * each sucked along an accelerating, swirling path into `mouth` (analytic in TSL, nothing on the CPU). The streaks
 * stretch as they speed up; `collapse` pulls every start point into the mouth (the final gulp).
 */
function makeFunnel(fx: FxScope, palette: readonly string[], n: number) {
  const A = new Float32Array(n * 4); // start xyz, phase
  const B = new Float32Array(n * 4); // rgb, size
  const C = new Float32Array(n * 4); // rate, swirl, seed, isStar
  const c = new THREE.Color();
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    const sx = Math.random() * 2 - 1;
    A[o] = 0.3 + sx * 3.6;
    A[o + 1] = 0.08 + Math.pow(Math.random(), 1.6) * 2.5;
    A[o + 2] = -2.1 + Math.random() * 3.7;
    A[o + 3] = Math.random();
    c.set(palette[(Math.random() * palette.length) | 0]!);
    B[o] = c.r;
    B[o + 1] = c.g;
    B[o + 2] = c.b;
    B[o + 3] = 0.014 + Math.random() * 0.026;
    C[o] = 0.55 + Math.random() * 0.45;
    C[o + 1] = Math.random() < 0.85 ? 1 : -1;
    C[o + 2] = Math.random();
    C[o + 3] = Math.random() < 0.16 ? 1 : 0;
  }
  const a = mkAttr(A);
  const b = mkAttr(B);
  const d = mkAttr(C);
  const vt = uniform(0);
  const amount = uniform(0);
  const collapse = uniform(0);
  const inten = uniform(2.3);
  const mouth = uniform(new THREE.Vector3());

  const p = fract(a.w.add(vt.mul(d.x)));
  const e = p.pow(2.2);
  const S = mix(a.xyz, mouth, collapse);
  const base = mix(S, mouth, e);
  const ang = d.z.mul(6.283).add(e.mul(d.y).mul(6.5));
  const rad = float(1).sub(e).mul(e).mul(1.3).mul(float(1).sub(collapse));
  const pos = base.add(vec3(cos(ang).mul(rad), sin(ang).mul(rad).mul(0.55), sin(ang).mul(rad).mul(0.35)));
  const travel = mouth.sub(S);
  const vView = modelViewMatrix.mul(vec4(travel, float(0))).xy;
  const isStar = d.w;
  const mat = fx.track(new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
  mat.positionNode = pos;
  mat.rotationNode = mix(atan(vView.y, vView.x), d.z.mul(6.28).add(vt.mul(5.0)), isStar);
  const size = b.w.mul(float(0.7).add(e.mul(0.6))).mul(float(1).sub(smoothstep(0.88, 1.0, p).mul(0.8)));
  mat.scaleNode = vec2(size.mul(mix(e.mul(10.0).add(2.6), float(3.2), isStar)), size.mul(mix(float(1), float(3.2), isStar)));
  const q = uv().sub(0.5);
  const dl = length(q);
  const dotM = smoothstep(0.5, 0.0, dl).pow(1.4);
  const cross = min(abs(q.x), abs(q.y));
  const starM = smoothstep(0.07, 0.0, cross).mul(smoothstep(0.5, 0.0, dl)).add(smoothstep(0.15, 0.0, dl)).min(1.0);
  const fade = smoothstep(0.0, 0.1, p).mul(float(1).sub(smoothstep(0.86, 1.0, p)));
  mat.colorNode = b.xyz.mul(inten).mul(e.add(0.6));
  mat.opacityNode = mix(dotM, starM, isStar).mul(fade).mul(amount);
  const sprite = new THREE.Sprite(mat);
  sprite.geometry = fx.track(sprite.geometry.clone());
  sprite.count = n;
  sprite.frustumCulled = false;
  sprite.renderOrder = 21;
  sprite.name = 'inhale-funnel';
  return { sprite, vt, amount, collapse, inten, mouth };
}

/**
 * Maxim Tomato: a glossy toy tomato (slightly squat sphere) with the white "M" drawn analytically on its front (+z)
 * as four stroke segments, a cartoon glint, a pink fresnel rim and a cupped green star calyx. Self-lit enough to
 * read in the darkened vault. `root` handles position / roll / scale.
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

/** Quadratic Bézier a → c → b at u, into `out`. */
function bezier(a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, u: number, out: THREE.Vector3): THREE.Vector3 {
  const k = 1 - u;
  return out.set(
    k * k * a.x + 2 * k * u * c.x + u * u * b.x,
    k * k * a.y + 2 * k * u * c.y + u * u * b.y,
    k * k * a.z + 2 * k * u * c.z + u * u * b.z,
  );
}

const warpStarSingularity: CinematicDef = {
  id: 'warp-star-singularity',
  title: 'SINGOLARITÀ STELLARE',
  subtitle: 'Kirby — rosa, rotondo, inarrestabile',
  owner: 'kirby',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors } = ctx;
    const c = cutscene(ctx, tl);
    const rig = ctx.sm.rig;
    const g = slab.group;
    const PINK = colors.primaryHex;
    const ROSE = colors.secondaryHex;
    const PASTEL = [PINK, BUTTER, SKY, MILK] as const;
    const starKey = character.vfx.sfxKey || 'mythic_star';
    const RY = rest.position.y;
    const RZ = rest.position.z;
    const RX = rest.rotation.x;
    const landY = (sy: number) => CONTACT_Y + FOOT * sy;
    const wp = new THREE.Vector3();

    /* ── the Warp Star ─────────────────────────────────────────────────────── */
    const geo = starGeometry(STAR_R, STAR_r);
    const sweepU = uniform(-2.0);
    const glowU = uniform(0.0);
    const bodyGlow = uniform(0.14);
    const starMat = fx.track(new THREE.MeshPhysicalNodeMaterial({ roughness: 0.42, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.14 }));
    const rl = length(positionLocal.xy).div(STAR_R);
    const base = mix(color(STAR_IN), color(STAR_OUT), smoothstep(0.15, 1.05, rl));
    const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.2);
    const band = smoothstep(0.12, 0.0, abs(positionLocal.x.mul(0.75).add(positionLocal.y.mul(0.66)).sub(sweepU)));
    starMat.colorNode = base;
    starMat.emissiveNode = base
      .mul(bodyGlow)
      .add(color(PINK).mul(fres.mul(0.55).add(glowU)))
      .add(vec3(1, 0.97, 0.92).mul(band.mul(0.9)));
    const starMesh = new THREE.Mesh(geo, starMat);
    starMesh.castShadow = true;
    starMesh.renderOrder = 4;
    starMesh.frustumCulled = false;
    // pink rim glow: pure fresnel (no face floor) so the star body stays butter-yellow
    const haloI = uniform(1.5);
    const haloMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    haloMat.colorNode = color(PINK).mul(haloI);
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
    // Parked under the table (frustum culling off) so its pipelines — incl. the shadow-depth variant — compile
    // during the director's prelude; re-parented to the slab when the ride starts.
    starRoot.position.set(0, -20, 0);
    fx.add(starRoot);
    const parkStar = () => {
      fx.root.attach(starRoot);
      starRoot.position.set(0, -20, 0);
      starRoot.scale.setScalar(1);
    };

    /* ── POP silhouette: a glowing copy of the star that bursts outward (pre-warmed off-stage) ── */
    const ghostOp = uniform(0);
    const ghostMat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }));
    const gFace = abs(dot(normalView, positionViewDirection));
    // an outline, not a fill: the bevel rim glows pink→milk, the flat face stays clear (no white-out)
    ghostMat.colorNode = mix(color(PINK), color(MILK), gFace.pow(2.0)).mul(2.2);
    ghostMat.opacityNode = ghostOp.mul(float(1).sub(gFace).pow(1.3));
    const ghost = new THREE.Mesh(starGeometry(STAR_R, STAR_r), ghostMat);
    ghost.frustumCulled = false;
    ghost.renderOrder = 25;
    ghost.position.set(0, -20, 0);
    fx.add(ghost);

    /* ── the inhale: mouth whirl + funnel (parked, amount 0: their pipelines compile in the prelude) ── */
    const whirl = makeWhirl(fx, [PINK, PINK, BUTTER, SKY, MILK], { outer: SKY, mid: PINK, inner: BUTTER }, 640);
    whirl.root.position.set(0, -20, 0);
    fx.add(whirl.root);
    const funnel = makeFunnel(fx, [MILK, MILK, MILK, PINK, BUTTER, SKY], 950);
    funnel.mouth.value.copy(MOUTH);
    funnel.sprite.position.set(0, -20, 0);
    fx.add(funnel.sprite);
    const inhale = { speed: 0.5, on: false };
    fx.onUpdate((dt) => {
      if (!inhale.on) return;
      whirl.vt.value += dt * inhale.speed;
      funnel.vt.value += dt * inhale.speed * 0.9;
    });

    /* ── the snack ── */
    const tomato = fx.add(makeTomato(fx, PINK));
    tomato.position.copy(TOM_AT);
    const tom = { pop: 0, u: 0, wig: 0, on: false };
    fx.onUpdate((_dt, t) => {
      if (!tom.on) return;
      const u = tom.u;
      bezier(TOM_AT, TOM_CTRL, MOUTH, u, tomato.position);
      tomato.scale.setScalar(Math.max(0.001, TOM_SCALE * tom.pop * (1 - 0.85 * Math.pow(Math.max(0, u - 0.55) / 0.45, 1.4))));
      // it wiggles while it resists the inhale, then tumbles in
      tomato.rotation.set(-u * 5.5, u * 3.0, Math.sin(t * 38) * 0.26 * tom.wig + u * 4.2);
    });

    /* ── the rainbow trails follow anchors that copy the star's world pose while "live" ── */
    const anchors = { fly: fx.add(new THREE.Object3D()), ride: fx.add(new THREE.Object3D()), spit: fx.add(new THREE.Object3D()) };
    const live = { fly: false, ride: false, spit: false };
    const syncTo = (o: THREE.Object3D) => {
      starRoot.updateWorldMatrix(true, false);
      starRoot.matrixWorld.decompose(o.position, o.quaternion, o.scale);
    };
    // registered before every trail, so the anchors are synced before the ribbons sample them
    fx.onUpdate(() => {
      if (live.fly) syncTo(anchors.fly);
      if (live.ride) syncTo(anchors.ride);
      if (live.spit) syncTo(anchors.spit);
    });
    const rainbow = (anchor: THREE.Object3D, width: number, length: number) => [
      fx.trail(anchor, { color: PINK, width, length, intensity: 1.8, offset: [-0.2, 0.22, 0] }),
      fx.trail(anchor, { color: BUTTER, width, length, intensity: 1.6, offset: [-0.2, 0, 0] }),
      fx.trail(anchor, { color: SKY, width, length, intensity: 1.6, offset: [-0.2, -0.22, 0] }),
    ];

    /* ── placed slabs creep toward the pedestal during the inhale ── */
    const creep = ctx.tableSlabs.map((s) => ({ s, p0: s.group.position.clone(), r0: s.group.rotation.clone() }));
    fx.onDispose(() => {
      for (const k of creep) {
        k.s.group.position.copy(k.p0);
        k.s.group.rotation.copy(k.r0);
      }
    });

    /* ── the giant (the kit's `cutout` masks it on the portrait's alpha: a clean round silhouette, no card) ── */
    const giant = c.apparition(T_GIANT, {
      look: 'duotone',
      colorA: PLUM,
      colorB: '#FFD1E6',
      at: GIANT_AT,
      height: GIANT_H,
      facing: 'z',
      from: 'up',
      feather: 0.15,
      intensity: 1.0,
      in: 0.5,
      hold: T_POP - T_GIANT - 0.5,
      out: 0.05,
      opacity: 0.94,
    });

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
    const ping = (at: THREE.Vector3, size: number) => {
      fx.burst({ count: 1, at, life: 0.32, size, endScale: 0.1, color: MILK, shape: 'star', intensity: 4, spin: 2 });
      fx.burst({ count: 1, at, life: 0.28, size: size * 0.55, endScale: 2.2, color: PINK, shape: 'ring', intensity: 3 });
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
    // the Warp Star's wake: tumbling pastel stars shed from its tail, a bigger milk twinkle every 4th puff
    let wakeN = 0;
    const wake = () => {
      starRoot.getWorldPosition(wp);
      wp.x -= 0.42 * starRoot.parent!.scale.x;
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

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.08, exposure: 0.78, key: 0.3, duration: 0.3 });
    tl.call(() => {
      fx.key({ color: '#FFD9E9', angle: 0.26, duration: 0.3 });
      fx.post('saturation', 1.08, 0.4);
      fx.pedestalGlow(PINK, 0.8, 0.3);
    }, [], 0);

    /* S1 · the sky: a Star-KO twinkle… in reverse */
    c.shot(0, SKY_A, { to: SKY_B, hold: T_S2, ease: 'sine.inOut', roll: 0.05, rollTo: -0.02 });
    tl.call(() => {
      ping(TWINKLE_IN, 0.75);
      fx.sfx(starKey, { volume: 0.75 });
    }, [], T_TW);
    c.caption(0.28, { speaker: 'Kirby', line: 'Poyo!   [trad.: «Ho ancora fame.»]', original: 'ぽよ！', hold: 1.0, cps: 40 });

    const flyTrails: ((fade?: number) => void)[] = [];
    reveal(ctx, tl, T_FLY);
    tl.call(() => {
      g.add(starRoot); // the pre-warmed star rides under the slab from here
      starRoot.position.set(0, RIDE_Y, RIDE_Z);
      g.position.copy(TWINKLE_IN);
      g.scale.setScalar(0.3);
      g.rotation.set(0.15, 0.7, 0.5);
      syncTo(anchors.fly);
      live.fly = true;
      flyTrails.push(...rainbow(anchors.fly, 0.1, 26));
      fx.sfx('card_whoosh', { volume: 0.5, rate: 1.15, delay: 0.12 });
    }, [], T_FLY);
    const FLY = T_S2 - T_FLY;
    tl.fromTo(g.position, { x: TWINKLE_IN.x }, { x: -3.3, duration: FLY, ease: 'sine.in', immediateRender: false }, T_FLY);
    tl.fromTo(g.position, { y: TWINKLE_IN.y }, { y: 3.65, duration: FLY, ease: 'sine.out', immediateRender: false }, T_FLY);
    tl.fromTo(g.position, { z: TWINKLE_IN.z }, { z: 0.15, duration: FLY, ease: 'power1.in', immediateRender: false }, T_FLY);
    tl.fromTo(g.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1, y: 1, z: 1, duration: FLY, ease: 'power1.in', immediateRender: false }, T_FLY);
    tl.fromTo(g.rotation, { x: 0.15, y: 0.7, z: 0.5 }, { x: 0.35, y: -0.3, z: -0.2, duration: FLY, ease: 'sine.inOut', immediateRender: false }, T_FLY);
    for (let t = T_FLY + 0.05; t < T_S2 - 0.04; t += 0.045) tl.call(wake, [], t);

    /* S2 · the Warp Star comes back in on a big arc and BOING ×3 */
    c.shot(T_S2, RIDE_A, { to: RIDE_B, hold: T_S3 - T_S2 + 0.05, ease: 'sine.inOut' });
    const T0 = T_S2;
    const C1 = T0 + 0.5;
    const rideTrails: ((fade?: number) => void)[] = [];
    tl.call(() => {
      live.fly = false;
      for (const s of flyTrails) s(0.05);
      // teleport for the new shot, then start fresh ribbons from there (no streak across the cut)
      g.position.set(-5.6, 2.05, -1.7);
      g.scale.setScalar(1);
      g.rotation.set(RX, 0.5, 0.42);
      syncTo(anchors.ride);
      live.ride = true;
      rideTrails.push(...rainbow(anchors.ride, 0.11, 34));
      fx.key({ color: '#FFD9E9', intensity: 0.8, angle: 0.32, duration: 0.3 });
      fx.ambience(0.3, 0.4);
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.95 });
    }, [], T0);
    tl.fromTo(g.position, { x: -5.6 }, { x: rest.position.x, duration: C1 - T0, ease: 'power1.out', immediateRender: false }, T0);
    tl.fromTo(g.position, { z: -1.7 }, { z: RZ, duration: C1 - T0, ease: 'sine.out', immediateRender: false }, T0);
    tl.fromTo(g.position, { y: 2.05 }, { y: 2.72, duration: 0.23, ease: 'power1.out', immediateRender: false }, T0);
    tl.to(g.position, { y: landY(1.08), duration: C1 - T0 - 0.23, ease: 'power2.in' }, T0 + 0.23);
    tl.fromTo(g.rotation, { x: RX, y: 0.5, z: 0.42 }, { x: RX, y: YAW, z: -0.22, duration: 0.36, ease: 'sine.inOut', immediateRender: false }, T0);
    tl.to(g.rotation, { z: 0, duration: C1 - T0 - 0.36, ease: 'power2.out' }, T0 + 0.36);
    tl.fromTo(g.scale, { x: 1, y: 1, z: 1 }, { x: 0.93, y: 1.08, z: 0.93, duration: C1 - T0 - 0.23, ease: 'power2.in', immediateRender: false }, T0 + 0.23);
    tl.fromTo(sweepU, { value: -1.4 }, { value: 1.4, duration: 0.4, ease: 'power1.inOut', immediateRender: false }, T0 + 0.07);
    for (let t = T0 + 0.04; t < C1; t += 0.034) tl.call(wake, [], t);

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
      live.ride = false;
      for (const s of rideTrails) s(0.24);
      bounceFx(1);
      fx.hitStop(0.05, 0.1);
      fx.sfx('vfx_halftone', { volume: 1, rate: 0.9 });
      for (const k of creep) {
        const dist = Math.abs(k.p0.x);
        fx.jolt(k.s.group, { height: 0.06 + Math.random() * 0.05, tilt: 0.07, duration: 0.42, delay: 0.015 + dist * 0.012 });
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
    c.stamp(C3 + 0.03, { text: 'POYO!', x: 0.71, y: 0.3, size: 0.13, rotate: -9, color: '#FFE9A6', font: 'syne', enter: 'pop', hold: 0.1, out: 0.08 });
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

    // the slab hops off; the Warp Star zips away up-left… *ping* (Star KO)
    const T_OFF = C3 + 0.13;
    tl.call(() => {
      fx.root.attach(starRoot); // keeps its world pose
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.45 });
    }, [], T_OFF);
    tl.to(starRoot.position, { x: STAR_EXIT.x, y: STAR_EXIT.y, z: STAR_EXIT.z, duration: 0.3, ease: 'power2.in' }, T_OFF + 0.001);
    tl.to(starRoot.scale, { x: 0.35, y: 0.35, z: 0.35, duration: 0.3, ease: 'power1.in' }, T_OFF + 0.001);
    tl.to(spinner.rotation, { z: Math.PI * 3, duration: 0.3, ease: 'power1.in' }, T_OFF);
    for (const t of [T_OFF + 0.06, T_OFF + 0.14, T_OFF + 0.22]) tl.call(() => sparkle(2, 0.15), [], t);
    tl.to(g.position, { y: landY(1) + 0.16, duration: 0.09, ease: 'power2.out' }, T_OFF);
    tl.to(g.position, { y: RY, duration: 0.3, ease: 'back.out(1.5)' }, T_OFF + 0.09);
    tl.to(g.rotation, { x: RX, y: 0, z: 0, duration: 0.3, ease: 'power2.out' }, T_OFF + 0.05);
    tl.call(() => {
      ping(STAR_EXIT, 0.6);
      fx.sfx('mythic_coin', { volume: 0.28, rate: 1.6 });
      parkStar();
      spinner.rotation.z = 0;
    }, [], T_OFF + 0.31);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* S3 · wide: the lights die, Kirby himself looms in the haze, a Maxim Tomato pops up */
    c.shot(T_S3, WIDE_A, { to: WIDE_B, hold: T_S4 - T_S3, ease: 'sine.out' });
    c.blackout(T_S3, { ambience: 0.06, exposure: 0.8, key: 0.45, duration: 0.25 });
    tl.call(() => {
      fx.key({ color: '#FFC7DE', angle: 0.3, duration: 0.25 });
      fx.haze(PINK, 0.55, 1.2);
      fx.edgeGlow(PINK, 0.22, 0.3);
      fx.sfx('vfx_cosmic', { volume: 0.5, rate: 0.9 });
      fx.light([MOUTH.x, MOUTH.y + 0.4, MOUTH.z + 1.6], { color: PINK, intensity: 10, attack: 0.4, duration: 1.0 });
    }, [], T_S3);
    // the tomato pops up on the table with a pickup bling, and the slab turns to look at it
    tl.call(() => {
      tom.on = true;
      fx.burst({ count: 1, at: TOM_AT, life: 0.3, size: 0.6, endScale: 1.8, color: MILK, shape: 'ring', intensity: 2.4 });
      fx.burst({
        count: 9,
        at: TOM_AT,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.8, 1.8] },
        life: [0.35, 0.6],
        size: [0.07, 0.14],
        color: [MILK, BUTTER, PINK],
        drag: 2.2,
        shape: 'star',
        spin: [-5, 5],
        intensity: [2.4, 3.2],
      });
      fx.sfx('mythic_coin', { volume: 0.34, rate: 1.3 });
    }, [], T_TOM);
    tl.fromTo(tom, { pop: 0 }, { pop: 1, duration: 0.18, ease: 'back.out(3)', immediateRender: false }, T_TOM);
    tl.to(g.rotation, { y: 0.34, x: RX + 0.06, duration: 0.18, ease: 'back.out(2)' }, T_TOM + 0.12);
    tl.to(slab.body.rotation, { z: -0.07, duration: 0.12, ease: 'power2.out' }, T_TOM + 0.18);

    // the cut-in: his face, eyes wide, mouth open — hungry star glints in his eyes, Dream Land sky behind
    const cut = c.cutIn(T_CUT, {
      focus: [0.385, 0.44],
      zoom: 0.42,
      from: 'left',
      y: 0.69,
      height: 0.27,
      slant: 7,
      label: 'IPERNOVA',
      sublabel: 'super-risucchio',
      labelFont: 'syne',
      colorA: ROSE,
      colorB: BUTTER,
      in: 0.12,
      hold: 0.24,
      out: 0.1,
      seed: 11,
    });
    cut.window.style.background = 'radial-gradient(circle at 42% 44%, #FFF6CF 0%, #FFC4DE 46%, #8FCBFF 100%)';
    {
      const sz = cut.geom.height * 0.2;
      for (const [ix, iy, delay] of [
        [0.27, 0.352, 0],
        [0.452, 0.302, 0.05],
      ] as const) {
        const p = cut.toWindow(ix, iy);
        const s = el(
          'div',
          {
            position: 'absolute',
            left: `${p.x - sz / 2}px`,
            top: `${p.y - sz / 2}px`,
            width: `${sz}px`,
            height: `${sz}px`,
            background: '#FFFFFF',
            clipPath: 'polygon(50% 0, 60% 40%, 100% 50%, 60% 60%, 50% 100%, 40% 60%, 0 50%, 40% 40%)',
            opacity: '0',
          },
          cut.art,
        );
        tl.fromTo(s, { opacity: 0, scale: 0.2, rotation: 0 }, { opacity: 1, scale: 1, rotation: 45, duration: 0.14, ease: 'back.out(3)', immediateRender: false }, T_CUT + 0.15 + delay);
        tl.to(s, { opacity: 0, scale: 0.5, rotation: 90, duration: 0.14, ease: 'power1.in' }, T_CUT + 0.3 + delay);
      }
    }
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.42, rate: 1.15 });
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.3 });
    }, [], T_CUT);

    /* S4 · the INHALE: low under the giant, pushing in */
    c.shot(T_S4, INH_A, { to: INH_B, hold: T_S5 - T_S4 + 0.1, ease: 'sine.in', roll: -0.08, rollTo: -0.025 });
    tl.call(() => {
      rig.breathing = 0.2;
      whirl.root.position.copy(MOUTH);
      whirl.root.lookAt(INH_B.position[0], INH_B.position[1], INH_B.position[2]);
      funnel.sprite.position.set(0, 0, 0);
      inhale.on = true;
      fx.sfx('mythic_portal', { volume: 0.85 });
      fx.sfx('vfx_stealth', { volume: 0.45, rate: 0.7 });
      fx.sfx('mythic_rumble', { volume: 0.3, rate: 1.2 });
      fx.ambience(0.03, 0.6);
      fx.post('saturation', 1.18, 0.4);
      fx.light([MOUTH.x, MOUTH.y - 0.3, MOUTH.z + 1.2], { color: PINK, intensity: 16, attack: 0.3, duration: 0.95 });
    }, [], T_S4);
    // everything loose in the hall goes the same way, whoever threw it
    tl.call(() => {
      const breath = fx.well(MOUTH, { radius: 6, pull: 0, swirl: 0.5 });
      fx.tween(breath, { pull: 26, duration: T_GULP - T_S4, ease: 'power2.in', onComplete: () => breath.release() });
    }, [], T_S4);
    tl.fromTo(whirl.amount, { value: 0 }, { value: 1, duration: 0.25, ease: 'power2.out', immediateRender: false }, T_S4);
    tl.fromTo(whirl.rScale, { value: 0.7 }, { value: 0.36, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_S4);
    tl.fromTo(funnel.amount, { value: 0 }, { value: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_S4);
    tl.fromTo(inhale, { speed: 0.6 }, { speed: 2.0, duration: T_GULP - T_S4, ease: 'power2.in', immediateRender: false }, T_S4);
    tl.to(whirl.turns, { value: 0.6, duration: T_GULP - T_S4, ease: 'power1.in' }, T_S4);
    c.focusLines(T_S4 + 0.04, { color: MILK, inner: 0.4, density: 0.9, opacity: 0.3, in: 0.1, hold: 0.62, out: 0.14 });

    // travertine dust and pastel streaks dragged across the table toward the pedestal
    for (const t of [T_S4 + 0.04, T_S4 + 0.24, T_S4 + 0.46]) {
      tl.call(() => {
        fx.burst({
          count: 28,
          at: [0, 0.08, RZ],
          ring: { radius: [1.5, 3.6] },
          velocity: { radial: [-3.4, -2.4], swirl: [1.2, 2.2], dir: [0, 1, 0], cone: 0.2, speed: [0.4, 1.0] },
          life: [0.55, 0.8],
          size: [0.12, 0.22],
          endScale: 0.45,
          color: DUST,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.85,
        });
        fx.burst({
          count: 14,
          at: [0, 0.06, RZ],
          ring: { radius: [1.6, 3.4] },
          velocity: { radial: [-3.2, -2.2], swirl: [0.8, 1.6], dir: [0, 1, 0], cone: 0.3, speed: [0.6, 1.4] },
          life: [0.5, 0.75],
          size: [0.03, 0.06],
          color: DUST,
          gravity: -0.6,
          shape: 'shard',
          spin: [-10, 10],
          blend: 'alpha',
          intensity: 1.1,
        });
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
      }, [], t);
    }
    // placed slabs creep toward the pedestal (restored exactly at the pop / on dispose)
    for (const k of creep) {
      const sx = Math.sign(k.p0.x) || 1;
      tl.to(k.s.group.position, { x: k.p0.x - sx * 0.22, duration: T_POP - 0.06 - (T_S4 + 0.08), ease: 'power2.in' }, T_S4 + 0.08);
      tl.to(k.s.group.rotation, { z: k.r0.z + sx * 0.07, duration: T_POP - 0.06 - (T_S4 + 0.08), ease: 'power2.in' }, T_S4 + 0.08);
    }
    // the slab is tugged up toward the mouth, rattling
    tl.to(g.position, { y: RY + 0.14, duration: 0.5, ease: 'power2.inOut' }, T_S4 + 0.05);
    tl.to(g.rotation, { x: RX - 0.08, y: 0.18, duration: 0.4, ease: 'power2.inOut' }, T_S4 + 0.05);
    tl.to(slab.body.rotation, { z: 0, duration: 0.2, ease: 'power2.out' }, T_S4);
    rattle(ctx, tl, T_S4 + 0.3, 0.014, 0.5, 12);

    // the tomato resists (wiggle), is ripped off the table and hoovered up the funnel into the mouth
    tl.fromTo(tom, { wig: 0 }, { wig: 1, duration: 0.08, immediateRender: false }, T_S4 + 0.04);
    tl.fromTo(tom, { u: 0 }, { u: 1, duration: T_GULP - T_TOM_FLY, ease: 'power2.in', immediateRender: false }, T_TOM_FLY);
    tl.to(tom, { wig: 0, duration: 0.2 }, T_TOM_FLY + 0.1);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 0.75 }), [], T_TOM_FLY);
    c.ramp(T_RAMP, 0.3, { in: 0.06, hold: 0.26, out: 0.22 });
    // two small gulps puff the cheeks; the third swallows the tomato
    tl.to(giant.mesh.scale, { x: 1.035, y: 0.995, duration: 0.1, ease: 'back.out(3)' }, T_S4 + 0.28);
    tl.to(giant.mesh.scale, { x: 1.06, y: 0.99, duration: 0.1, ease: 'back.out(3)' }, T_S4 + 0.5);
    tl.call(() => {
      tom.on = false;
      tomato.visible = false;
      fx.sfx('card_place', { volume: 0.55, rate: 0.6 });
      fx.sfx('vfx_halftone', { volume: 0.5, rate: 0.62 });
      fx.burst({ count: 1, at: MOUTH, life: 0.25, size: 0.9, endScale: 0.2, color: MILK, shape: 'ring', intensity: 2.4 });
      fx.shake(0.18);
    }, [], T_GULP);
    tl.to(giant.mesh.scale, { x: 1.13, y: 0.965, duration: 0.14, ease: 'back.out(2.5)' }, T_GULP);
    c.stamp(T_GULP + 0.01, { text: 'GULP!', x: 0.74, y: 0.24, size: 0.12, rotate: 7, color: MILK, font: 'display', enter: 'slam', hold: 0.16, out: 0.1 });
    // final gulp: the whirl and the funnel collapse into the mouth
    tl.to(whirl.rScale, { value: 0.04, duration: 0.18, ease: 'power3.in' }, T_GULP - 0.1);
    tl.to(funnel.collapse, { value: 1, duration: 0.2, ease: 'power3.in' }, T_GULP - 0.12);
    tl.to(funnel.amount, { value: 0, duration: 0.08 }, T_GULP + 0.06);
    tl.to(whirl.amount, { value: 0, duration: 0.08 }, T_GULP + 0.06);
    tl.call(() => {
      inhale.on = false;
      fx.remove(whirl.root);
      fx.remove(funnel.sprite);
      fx.remove(tomato);
    }, [], T_GULP + 0.16);

    /* S5 · star spit: a beat of trembling stillness, then he spits the power back as a star */
    c.shot(T_S5, SPIT_A, { to: SPIT_B, hold: T_S6 - T_S5, ease: 'sine.in' });
    tl.call(() => {
      fx.ambience(0.1, 0.2);
      fx.key({ color: '#FFD3E6', intensity: 0.7, duration: 0.2 });
    }, [], T_S5);
    tl.to(giant.mesh.position, { x: GIANT_AT[0] + 0.035, duration: 0.02, ease: 'none', yoyo: true, repeat: 5 }, T_S5 + 0.02);
    rattle(ctx, tl, T_S5, 0.01, 0.14, 6);
    const spit = { u: 0 };
    const spitTrails: ((fade?: number) => void)[] = [];
    tl.call(() => {
      starRoot.position.copy(MOUTH);
      starRoot.scale.setScalar(0.3);
      spinner.rotation.z = 0;
      glowU.value = 0.3;
      bodyGlow.value = 0.42;
      haloI.value = 2.4;
      syncTo(anchors.spit);
      live.spit = true;
      spitTrails.push(...rainbow(anchors.spit, 0.13, 22));
      fx.sfx('card_whoosh', { volume: 0.55, rate: 0.8 });
      fx.sfx('vfx_halftone', { volume: 0.45, rate: 1.35 });
      fx.burst({
        count: 24,
        at: MOUTH,
        spread: 0.15,
        velocity: { dir: [-0.4, -0.6, 1], cone: 0.7, speed: [1.5, 3.5] },
        life: [0.3, 0.55],
        size: [0.06, 0.13],
        color: PASTEL,
        drag: 2,
        shape: 'star',
        spin: [-6, 6],
        intensity: [2.2, 3.2],
      });
    }, [], T_SPIT);
    tl.to(giant.mesh.scale, { x: 0.93, y: 1.05, duration: 0.07, ease: 'power3.out' }, T_SPIT);
    tl.to(giant.mesh.scale, { x: 1, y: 1, duration: 0.18, ease: 'elastic.out(1.2, 0.4)' }, T_SPIT + 0.07);
    const spitCtrl = new THREE.Vector3(1.1, 3.9, -2.3);
    tl.fromTo(
      spit,
      { u: 0 },
      {
        u: 1,
        duration: T_POP - T_SPIT,
        ease: 'power1.in',
        immediateRender: false,
        onUpdate: () => {
          bezier(MOUTH, spitCtrl, POP_AT, spit.u, starRoot.position);
          starRoot.scale.setScalar(0.3 + 1.2 * spit.u);
        },
      },
      T_SPIT,
    );
    tl.fromTo(spinner.rotation, { z: 0 }, { z: Math.PI * 4, duration: T_POP - T_SPIT, ease: 'power1.in', immediateRender: false }, T_SPIT);

    /* POP! */
    tl.call(() => {
      const cpos = POP_AT;
      const rotZ = spinner.rotation.z;
      live.spit = false;
      for (const s of spitTrails) s(0.15);
      // the star bursts outward as a glowing silhouette: visible from the very first frame of the pop
      spinner.updateWorldMatrix(true, false);
      spinner.matrixWorld.decompose(ghost.position, ghost.quaternion, ghost.scale);
      ghostOp.value = 1;
      fx.tween(ghost.scale, { x: ghost.scale.x * 1.9, y: ghost.scale.y * 1.9, z: ghost.scale.z * 1.1, duration: 0.3, ease: 'expo.out' });
      fx.tween(ghostOp, { value: 0, duration: 0.26, ease: 'power1.in', onComplete: () => fx.remove(ghost) });
      fx.remove(starRoot);
      for (const k of creep) {
        k.s.group.position.copy(k.p0);
        k.s.group.rotation.copy(k.r0);
      }
      fx.sfx('vfx_halftone', { volume: 1, rate: 0.72 });
      fx.sfx(starKey, { volume: 0.9, rate: 1.1 });
      fx.sfx('mythic_explosion', { volume: 0.35, rate: 1.3 });
      fx.flash('#FFE3F1', 0.16, 0.12);
      fx.shockwave(cpos, { color: PINK, radius: 3.4, duration: 0.5, facing: 'camera', intensity: 3, thickness: 0.07 });
      fx.shockwave(cpos, { color: BUTTER, radius: 2.4, duration: 0.45, facing: 'camera', intensity: 2.6, thickness: 0.05, delay: 0.05 });
      fx.shockwave([0, CONTACT_Y + 0.01, RZ], { color: PINK, radius: 3.2, duration: 0.55, facing: 'y', intensity: 2.6, thickness: 0.1 });
      fx.burst({
        count: 130,
        at: POP_FRONT,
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
        at: POP_FRONT,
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
          at: [cpos.x + Math.cos(a) * 1.45, cpos.y + Math.sin(a) * 1.35, cpos.z + 0.35],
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
      fx.light(cpos, { color: PINK, intensity: 24, duration: 0.5 });
      fx.shake(0.32);
      fx.fov(7);
      fx.haze(PINK, 0.5, 1.0);
      fx.pedestalKick(10, 1.0);
      fx.pedestalGlow(PINK, 4, 0.08);
      fx.post('saturation', 1.05, 0.4);
      for (const k of creep) {
        const dist = Math.abs(k.p0.x);
        fx.jolt(k.s.group, { height: 0.12 + Math.random() * 0.08, tilt: 0.1, duration: 0.5, delay: 0.01 + dist * 0.014 });
      }
    }, [], T_POP);
    // the giant bursts (gone under the flash, before the cut)
    tl.to(giant.mesh.scale, { x: 1.12, y: 1.12, duration: 0.05, ease: 'power2.out' }, T_POP);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */
    c.shot(T_S6, SHOT.hero({ yaw: 7, pitch: -9, dist: 3.7, fov: 46 }), { to: CAM_END, hold: T_SETTLE - T_S6 + 0.15, ease: 'power2.inOut' });
    c.lightsUp(T_S6, { ambience: 0.35, exposure: 0.92, key: 0.95, duration: 0.25 });
    tl.call(() => {
      rig.breathing = 0.3;
      fx.key({ color: '#FFE2EE', duration: 0.25 });
      fx.edgeGlow(PINK, 0.08, 0.4);
    }, [], T_S6);
    // the freed slab drops into its hover with a soft bob
    tl.to(g.position, { y: RY, duration: 0.32, ease: 'back.out(2.2)' }, T_POP + 0.03);
    tl.to(g.rotation, { x: RX, y: 0, z: 0, duration: 0.32, ease: 'back.out(1.6)' }, T_POP + 0.03);
    squash(ctx, tl, T_POP + 0.1, 0.09, 0.32);
    c.heroFrame(T_HERO, { color: BUTTER, flareColor: '#FFD9EA' });
    // a softer white-out than the kit's default: the POP already flashed, the frame must stay readable
    tl.call(() => fx.flash('#FFEFF5', 0.1, 0.28), [], T_HERO + 0.001);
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
    }, [], T_HERO + 0.06);

    // the KIRBY DANCE: sway left, sway right, pose — a chirp and a star on each beat
    const beats = [
      { t: T_DANCE, z: 0.1, x: -0.38 },
      { t: T_DANCE + 0.17, z: -0.1, x: 0.38 },
      { t: T_DANCE + 0.34, z: 0.06, x: 0 },
    ] as const;
    for (const [i, bt] of beats.entries()) {
      tl.to(g.rotation, { z: bt.z, duration: 0.1, ease: 'power2.out' }, bt.t);
      tl.to(slab.body.scale, { x: 1.04, y: 0.95, duration: 0.05, ease: 'power2.out' }, bt.t);
      tl.to(slab.body.scale, { x: 1, y: 1, duration: 0.1, ease: 'back.out(2)' }, bt.t + 0.05);
      tl.call(() => {
        fx.sfx('ui_hover', { volume: 0.32, rate: 1.25 + i * 0.18 });
        const at = slabPoint(ctx, bt.x === 0 ? 0 : bt.x * 1.25, bt.x === 0 ? 1.0 : 0.72, 0.1, new THREE.Vector3());
        fx.burst({ count: 1, at, velocity: { dir: [bt.x, 1, 0], cone: 0.1, speed: 0.6 }, life: 0.4, size: bt.x === 0 ? 0.26 : 0.18, endScale: 0.2, color: [PINK, BUTTER, SKY][i]!, drag: 2, shape: 'star', spin: 4, intensity: 3 });
      }, [], bt.t);
    }
    tl.to(g.rotation, { z: 0, duration: 0.22, ease: 'back.out(2)' }, T_DANCE + 0.46);
    tl.call(() => {
      for (const [x, y] of [
        [-0.5, 0.8],
        [0.5, -0.8],
      ] as const) {
        fx.burst({ count: 1, at: slabPoint(ctx, x, y, 0.1, new THREE.Vector3()), life: 0.36, size: 0.32, endScale: 0.15, color: MILK, shape: 'star', intensity: 3.2, spin: 2 });
      }
    }, [], T_DANCE + 0.55);

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default warpStarSingularity;
