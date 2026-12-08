import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  vec4,
  uv,
  uniform,
  color,
  abs,
  atan,
  clamp,
  cos,
  sin,
  cross,
  dot,
  exp,
  floor,
  fract,
  length,
  luminance,
  max,
  min,
  mix,
  mx_noise_float,
  pow,
  smoothstep,
  step,
  texture,
  instancedBufferAttribute,
  modelViewMatrix,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import { SLAB } from '../../engine/layout';
import type { FxScope } from '../VFXManager';
import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, overlayRoot, el, BAR, OVERLAY_FONTS } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  RICOMPOSIZIONE ATOMICA — Dr. Manhattan (Watchmen)                   ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  Chapter IV of Watchmen ("Watchmaker") in six seconds: the watch, the accident, the atom, the man put back
 *  together molecule by molecule. Cold, serene, mathematical — nothing is hit, everything is *placed*. The
 *  grammar is clockwork: every cut lands on the escapement's beat, and the one slow-motion is the instant he
 *  is whole again.
 *
 *  I · PRESAGIO
 *  S1 0.00–0.92  MACRO, side, warm brass · «L'OROLOGIAIO». Pitch dark; an open watch movement floats where the
 *                slab will be — five meshed brass wheels and a balance wheel, a blue jewel breathing on the
 *                arbor. Every wheel snaps one tooth on each beat of a real 21 600 A/h escapement: tick… tock.
 *                Caption: «Un corpo vivo e uno morto hanno le stesse particelle.» On the fourth beat the balance
 *                stops dead — and the movement springs apart into an exploded diagram (Jon's father throwing
 *                the watch parts out of the window: the day his son stopped being a watchmaker).
 *
 *  S2 0.92–1.90  WIDE, frontal, slow push · «CAMPO INTRINSECO». Gila Flats, 1959 (dossier readout, top-left).
 *                Jon Osterman — the poster figure, printed like a sepia photograph from 1959 — towers behind
 *                the pedestal, the watch parts hanging in front of him. The Intrinsic Field switches on: a
 *                white scan plane sweeps down and tears him apart, row by row, into dust that streams into the
 *                jewel (mythic_laser + glitch; the character's charge hum starts under it).
 *
 *  II · MANIFESTAZIONE
 *  S3 1.90–2.86  MEDIUM, slow arc, slight dutch · «L'ATOMO». The dust becomes an atom: three electrons draw
 *                their own orbits like compass pens (the atom symbol in real 3D, 60° apart), ~780 GPU motes
 *                fill them, the exploded watch wheels turn slowly in orbit around it.
 *  S4 2.86–3.96  LOW WIDE, looking up · «RICOMPOSIZIONE». The comic's famous reassembly: behind the atom the
 *                giant body rebuilds itself in stages, straight out of the poster art — first a crimson
 *                circulatory system (the art's own ink lines), then a skeleton of glittering atoms, then the
 *                blue skin. The DOOMSDAY CLOCK of the poster rises behind his head, mint face, black hands,
 *                one minute per beat: 11:58… 11:59… MIDNIGHT — and he IGNITES (speed ramp 0.3). The table's
 *                slabs float up in his field. CUT-IN on the poster's big face: the white, pupil-less eyes and
 *                the hydrogen mark, «DR. MANHATTAN — il superuomo esiste, ed è americano» (Prof. Glass).
 *  S5 3.96–4.56  FRONTAL MEDIUM · «COLLASSO». The giant is inhaled into the nucleus, clock and all; the orbits
 *                implode with slivers of Mars glass (his crystal palace), a hit-stop, a pen of light traces
 *                the slab's blueprint and the slab materialises inside it; the floating slabs drop home.
 *
 *  III · HERO FRAME
 *  S6 4.56–6.00  LOW HERO → mythic pose. heroFrame + title (4.62). Coda gag: the hydrogen symbol is drawn by
 *                compass around the slab, but its electron is missing; a lone straggler atom notices, does a
 *                double-take and ZIPS into its slot — click. Ogni atomo al suo posto. The glyph shrinks onto the
 *                slab's brow (he chose that mark himself) with the watch's last tock. settle 5.66 → 5.88.
 *
 *  Source nods: the watchmaker's escapement and the thrown-away watch parts · Gila Flats 1959 and the
 *  Intrinsic Field Subtractor · the staged reassembly (circulatory system → skeleton → muscles → the blue man) ·
 *  the Doomsday Clock at midnight · the white eyes and self-chosen hydrogen mark · Mars glass · «A live body and
 *  a dead body contain the same number of particles» · «The superman exists and he's American».
 *
 *  Sound (sparse — his theme plays under it): stat_tick escapement · vfx_mech (spring release) · mythic_laser +
 *  vfx_glitch (the field) · mythic_charge (sfxKey, builds to the ignition) · stat_tick minutes · vfx_aura +
 *  low tock (midnight) · card_whoosh (cut-in) · vfx_shadow (inhale) · mythic_glass (materialise) ·
 *  synergy_link (symbol) · ui_click (the straggler) · final tock.
 */

type FU = THREE.UniformNode<'float', number>;

const BLUE_FALLBACK = '#3FA9F5';
const ICE_FALLBACK = '#E6F6FF';
const DEEP = '#1E63C8';
const NAVY = '#0A1E46';
const WHITE_HOT = '#F6FBFF';
const BRASS = '#C9A66B';
const BRASS_GLINT = '#FFD9A0';
/** Ruddy glint of Martian light caught in the glass of the palace — a rare fleck, never a theme. */
const MARS = '#E89A7C';
const CRIMSON = '#E2364A';
const SEPIA_LO = '#1E130B';
const SEPIA_HI = '#F2DDBA';
/** The Doomsday Clock of the Watchmen covers: pale mint face, black hands. */
const CLOCK_MINT = '#BFE3C8';
const CLOCK_INK = '#101412';

const TAU = Math.PI * 2;

/* ── timeline beats (s) ─────────────────────────────────────────────────────── */
const T_S2 = 0.92;
const T_FIELD = 1.2;
const T_TEAR_END = 1.76;
const T_S3 = 1.9;
const T_S4 = 2.86;
const T_IGNITE = 3.3;
const T_S5 = 3.96;
const T_INHALE = 3.98;
const T_FORM = 4.36;
const T_S6 = 4.56;
const T_HERO = 4.62;
const T_ZIP = 5.06;
const T_BROW = 5.1;
const T_SETTLE = 5.66;

/* ── the watch ──────────────────────────────────────────────────────────────── */
/** Escapement beats per second: 6 = 21 600 alternations/h, the cadence of a classic mechanical watch. */
const TICK_RATE = 6;
const BEAT_T0 = 0.08;
const BEATS = 4;
const T_EXPLODE = 0.78;

/* ── the atom ───────────────────────────────────────────────────────────────── */
/** Orbit plane tilt out of the view plane (≈ 68°) → projected ellipse ratio ≈ 0.38. */
const TILT = 1.18;
const MOTES_PER_ORBIT = 260;
const R_START = 1.62;
const R_MID = 1.16;

/* ── the giant: a sub-rectangle of the poster (fractions of the 640 × 768 image, from the top-left) ─────── */
const IMG_X0 = 0.19;
const IMG_X1 = 0.79;
const IMG_Y0 = 0.24;
const IMG_Y1 = 1.0;
const FIG_H = 4.6;
const FIG_ASPECT = ((IMG_X1 - IMG_X0) * 640) / ((IMG_Y1 - IMG_Y0) * 768);
const FIG_W = FIG_H * FIG_ASPECT;
const FIG = new THREE.Vector3(0, 2.5, -3.7);
/** Figure-local points (world units from the figure's centre), calibrated on the poster: eyes, clock. */
const FIG_EYES: readonly [number, number][] = [
  [-0.09, 2.0],
  [0.09, 2.0],
];
const FIG_CLOCK_Y = 2.77;
const FIG_CLOCK_R = 0.95;

/* ── the cut-in: the poster's big face (eyes at 513 / 568 px, y 388 px; the hydrogen mark at 540, 347) ── */
const FACE_FOCUS: readonly [number, number] = [0.844, 0.47];
const IMG_EYE_L: readonly [number, number] = [513 / 640, 388 / 768];
const IMG_EYE_R: readonly [number, number] = [568 / 640, 388 / 768];

/* ── hydrogen symbol + the slab's brow ─────────────────────────────────────── */
const BROW_Y = 0.6;
const BROW_SCALE = 0.12;
const SYM_SIZE = 3.2;
const SYM_R1 = 1.06;
const SYM_R2 = 1.3;
/** Electron slot on the outer ring, clockwise from 12 o'clock (fraction of a turn). */
const SYM_SLOT = 0.125;
const SLOT_LOCAL = new THREE.Vector3(Math.sin(SYM_SLOT * TAU) * SYM_R2, Math.cos(SYM_SLOT * TAU) * SYM_R2, 0);

interface OrbitAxes {
  u: THREE.Vector3;
  v: THREE.Vector3;
  n: THREE.Vector3;
}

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

function alphaMat(fx: FxScope): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
    }),
  );
}

/** Watch wheel: toothed rim, hub hole and four crossing windows, extruded with a soft bevel. */
function gearGeometry(r: number, teeth: number, depth: number): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const ri = r * 0.84;
  const step0 = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step0;
    const pts: [number, number][] = [
      [a0, ri],
      [a0 + step0 * 0.16, r],
      [a0 + step0 * 0.5, r],
      [a0 + step0 * 0.66, ri],
    ];
    for (let j = 0; j < pts.length; j++) {
      const [a, rad] = pts[j]!;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      if (i === 0 && j === 0) s.moveTo(x, y);
      else s.lineTo(x, y);
    }
  }
  s.closePath();
  const hub = new THREE.Path();
  hub.absarc(0, 0, r * 0.13, 0, TAU, true);
  s.holes.push(hub);
  const rIn = r * 0.27;
  const rOut = r * 0.7;
  for (let k = 0; k < 4; k++) {
    const b0 = (k / 4) * TAU + 0.2;
    const b1 = ((k + 1) / 4) * TAU - 0.2;
    const w = new THREE.Path();
    w.absarc(0, 0, rOut, b0, b1, false);
    w.lineTo(Math.cos(b1) * rIn, Math.sin(b1) * rIn);
    w.absarc(0, 0, rIn, b1, b0, true);
    w.closePath();
    s.holes.push(w);
  }
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.3,
    bevelSize: r * 0.025,
    bevelSegments: 1,
    curveSegments: 10,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/** Balance wheel: a rim, a crossbar and a hairspring spiral (all thin brass tubes), the heart of the watch. */
function balanceGroup(mat: THREE.Material, r: number): THREE.Group {
  const g = new THREE.Group();
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, r * 0.07, 6, 48), mat);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(r * 2, r * 0.09, r * 0.07), mat);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 90; i++) {
    const a = (i / 90) * TAU * 3.2;
    const rr = r * (0.12 + (i / 90) * 0.62);
    pts.push(new THREE.Vector3(Math.cos(a) * rr, Math.sin(a) * rr, r * 0.12));
  }
  const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 160, r * 0.018, 4, false), mat);
  g.add(rim, bar, spring);
  return g;
}

/**
 * GPU electron swarm: every mote rides one of the three orbits analytically (TSL), so the whole
 * cloud spins, tightens and collapses from a handful of uniforms. Streaks align with the velocity.
 */
function makeSwarm(fx: FxScope, axes: readonly OrbitAxes[], palette: readonly string[]) {
  const n = axes.length * MOTES_PER_ORBIT;
  const A = new Float32Array(n * 4); // U.xyz, theta0
  const B = new Float32Array(n * 4); // V.xyz, speed multiplier
  const Cc = new Float32Array(n * 4); // rgb, size
  const D = new Float32Array(n * 4); // radial jitter, normal jitter, seed, isStar
  const c = new THREE.Color();
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  for (let k = 0; k < axes.length; k++) {
    const ax = axes[k]!;
    for (let j = 0; j < MOTES_PER_ORBIT; j++) {
      const o = (k * MOTES_PER_ORBIT + j) * 4;
      A[o] = ax.u.x;
      A[o + 1] = ax.u.y;
      A[o + 2] = ax.u.z;
      A[o + 3] = Math.random() * TAU;
      B[o] = ax.v.x;
      B[o + 1] = ax.v.y;
      B[o + 2] = ax.v.z;
      B[o + 3] = 0.9 + Math.random() * 0.2;
      c.set(palette[(Math.random() * palette.length) | 0]!);
      Cc[o] = c.r;
      Cc[o + 1] = c.g;
      Cc[o + 2] = c.b;
      Cc[o + 3] = 0.011 + Math.random() * Math.random() * 0.03;
      D[o] = gauss() * 0.075;
      D[o + 1] = gauss() * 0.06;
      D[o + 2] = Math.random();
      D[o + 3] = Math.random() < 0.07 ? 1 : 0;
    }
  }
  const mk = (arr: Float32Array) => instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(arr, 4), 'vec4');
  const a = mk(A);
  const b = mk(B);
  const cc = mk(Cc);
  const d = mk(D);
  const uR = uniform(R_START);
  const uPhase = uniform(0);
  const uOmega = uniform(0);
  const uAmount = uniform(0);
  const uInt = uniform(2.3);
  const time = fx.vfx.simTime;

  const U = a.xyz;
  const V = b.xyz;
  const N = cross(U, V);
  const th = a.w.add(uPhase.mul(b.w));
  const ct = cos(th);
  const st = sin(th);
  const rad = uR.mul(d.x.add(1.0));
  const pos = U.mul(ct).add(V.mul(st)).mul(rad).add(N.mul(d.y.mul(uR)));
  const vel = V.mul(ct).sub(U.mul(st)).mul(rad.mul(uOmega).mul(b.w));
  const vView = modelViewMatrix.mul(vec4(vel, 0.0)).xy;
  const speed = length(vView);
  const isStar = d.w;
  const size = cc.w;
  const stretch = min(speed.mul(0.055), float(3.2)).add(1.0);

  const mat = fx.track(
    new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  mat.positionNode = pos;
  mat.rotationNode = mix(atan(vView.y, vView.x), time.mul(2.0).add(d.z.mul(6.28)), isStar);
  mat.scaleNode = vec2(size.mul(mix(stretch, float(3.4), isStar)), size.mul(mix(float(1.0), float(3.4), isStar)));
  const q = uv().sub(0.5);
  const dl = length(q);
  const dotM = smoothstep(0.5, 0.0, dl).pow(1.6);
  const starM = smoothstep(0.06, 0.0, min(abs(q.x), abs(q.y)))
    .mul(smoothstep(0.5, 0.0, dl))
    .add(smoothstep(0.14, 0.0, dl))
    .min(1.0);
  const twinkle = sin(time.mul(9.0).add(d.z.mul(40.0))).mul(0.3).add(0.8);
  mat.colorNode = cc.xyz.mul(uInt);
  mat.opacityNode = mix(dotM, starM, isStar).mul(twinkle).mul(uAmount);
  const sprite = new THREE.Sprite(mat);
  // Sprites share one global quad: use a private copy so fx.add/remove can dispose it safely.
  sprite.geometry = fx.track(sprite.geometry.clone());
  sprite.count = n;
  sprite.frustumCulled = false;
  sprite.renderOrder = 22;
  return { sprite, uR, uPhase, uOmega, uAmount, uInt };
}

/** The hydrogen glyph: centre dot, two concentric rings drawn by compass, one electron slot. */
function makeSymbol(fx: FxScope, blue: string, ice: string) {
  const uP1 = uniform(0);
  const uP2 = uniform(0);
  const uDot = uniform(0.0001);
  const uDotA = uniform(1);
  const uE = uniform(0);
  const uA = uniform(0);
  const uInt = uniform(2.6);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(SYM_SIZE);
  const r = length(p);
  const an = fract(float(0.25).sub(atan(p.y, p.x).div(TAU)));
  const ring = (R: number, w: number, prog: FU) => {
    const dr = abs(r.sub(R));
    const drawn = step(an, prog);
    const line = smoothstep(w, 0.0, dr).add(smoothstep(w * 7, 0.0, dr).mul(0.16));
    const head = smoothstep(0.035, 0.0, prog.sub(an)).mul(step(prog, 0.999)).mul(smoothstep(w * 3, 0.0, dr));
    return { line: line.mul(drawn), head: head.mul(drawn) };
  };
  const r1 = ring(SYM_R1, 0.011, uP1);
  const r2 = ring(SYM_R2, 0.015, uP2);
  const dotM = smoothstep(uDot, uDot.mul(0.5), r).add(smoothstep(uDot.mul(3.0), 0.0, r).mul(0.25)).mul(uDotA);
  const eDist = length(p.sub(vec2(SLOT_LOCAL.x, SLOT_LOCAL.y)));
  const eM = smoothstep(0.062, 0.035, eDist).add(smoothstep(0.2, 0.0, eDist).mul(0.3)).mul(uE);
  const hot = r1.head.add(r2.head).add(dotM).add(eM).min(1.0);
  mat.colorNode = mix(color(blue), color(ice), hot).mul(uInt);
  mat.opacityNode = r1.line.add(r2.line).add(hot).mul(uA).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SYM_SIZE, SYM_SIZE), mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  return { mesh, uP1, uP2, uDot, uDotA, uE, uA, uInt };
}

/**
 * THE GIANT — the poster's standing figure, isolated from the art by a chroma key on his blue skin (blue
 * dominant, green above red: the green panel, the mint clock, the pink Mars spires and the purple sky all fall
 * away), so he stands alone in the dark of the vault. One program, every stage driven by uniforms:
 *  - human  Jon Osterman before the accident, printed like a sepia photograph from 1959 (with grain);
 *  - tear   the Intrinsic Field rips him apart row by row from the top, a white-hot edge on the front;
 *  - veins  the circulatory system: the art's own ink strokes (dark lines inside the body) light up crimson,
 *           rising from the feet;
 *  - atoms  a lattice of glittering atoms fills the body (the skeleton, the flesh being placed);
 *  - skin   the blue man, igniting outward from the heart, ink lines kept, highlights burning ice-white.
 */
function makeGiant(fx: FxScope, tex: THREE.Texture, blue: string, ice: string) {
  const u = {
    fig: uniform(0),
    human: uniform(1),
    tear: uniform(0),
    jit: uniform(0),
    veins: uniform(0),
    atoms: uniform(0),
    skin: uniform(0),
    glow: uniform(1),
    opacity: uniform(1),
  };
  const time = fx.vfx.simTime;
  const q = uv();
  // field interference: rows of the image jump sideways while the field is on
  const row = floor(q.y.mul(70.0)).add(floor(time.mul(24.0)).mul(13.7));
  const hj = fract(sin(row.mul(78.233)).mul(43758.55));
  const jx = step(0.68, hj).mul(hj.sub(0.5)).mul(u.jit).mul(0.06);
  const qx = q.x.add(jx);
  const img = vec2(mix(float(IMG_X0), float(IMG_X1), qx), mix(float(1 - IMG_Y1), float(1 - IMG_Y0), q.y));

  const keyOf = (p: THREE.Node<'vec2'>) => {
    const s = texture(tex, p);
    const k = s.b.sub(max(s.r, s.g)).div(max(s.b, 0.02));
    return smoothstep(0.52, 0.72, k).mul(smoothstep(0.03, 0.075, s.b)).mul(smoothstep(-0.008, 0.02, s.g.sub(s.r)));
  };
  const px = texture(tex, img);
  const m0 = keyOf(img);
  const o = 0.0055;
  const region = max(
    max(keyOf(img.add(vec2(o, 0))), keyOf(img.sub(vec2(o, 0)))),
    max(keyOf(img.add(vec2(0, o * 0.83))), keyOf(img.sub(vec2(0, o * 0.83)))),
  ).max(m0);
  // keep the big face of the poster's right panel out, fade the frame edges
  const imgTop = float(1).sub(img.y);
  const ex = length(vec2(img.x.sub(0.86).div(0.13), imgTop.sub(0.5).div(0.21)));
  const skull = float(1).sub(smoothstep(0.7, 0.72, img.x).mul(smoothstep(0.57, 0.53, imgTop)));
  // the big face's jaw/neck edge and the blue watch rings at the poster's foot leak through the key as a
  // sliver beside his raised hand: cut everything right of x≈0.725 (0.775 only where his fingertips reach,
  // 0.68 below his hands)
  const fingers = smoothstep(0.585, 0.6, imgTop).mul(smoothstep(0.715, 0.7, imgTop));
  const xLim = mix(mix(float(0.725), float(0.775), fingers), float(0.68), smoothstep(0.72, 0.74, imgTop));
  const side = smoothstep(xLim.add(0.006), xLim.sub(0.006), img.x);
  const frame = smoothstep(0.95, 1.1, ex)
    .mul(skull)
    .mul(side)
    .mul(smoothstep(0.0, 0.05, q.x))
    .mul(smoothstep(1.0, 0.95, q.x))
    .mul(smoothstep(0.0, 0.06, q.y));
  const body = region.mul(frame);
  const ink = body.mul(float(1).sub(m0));
  const lum = luminance(px.rgb);
  const n = mx_noise_float(vec3(q.x.mul(7.0), q.y.mul(9.0), 1.7)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(q.x.mul(21.0), q.y.mul(25.0), 4.3)).mul(0.5).add(0.5);

  // 1959: the man (appears in blotches, torn from the top by the field)
  const app = smoothstep(0.0, 0.06, u.fig.mul(1.25).sub(n));
  const dv = float(1.06).sub(u.tear.mul(1.14)).sub(q.y).add(n2.sub(0.5).mul(0.07));
  const kept = smoothstep(0.0, 0.012, dv);
  const tearEdge = smoothstep(0.04, 0.0, abs(dv.sub(0.006))).mul(step(0.001, u.tear)).mul(step(u.tear, 0.999));
  const grain = fract(sin(dot(floor(q.mul(vec2(220.0, 330.0))), vec2(12.9898, 78.233)).add(floor(time.mul(18.0)).mul(3.1))).mul(43758.55));
  const sepia = mix(color(SEPIA_LO), color(SEPIA_HI), smoothstep(0.02, 0.62, pow(lum, 0.55))).mul(grain.mul(0.25).add(0.85)).mul(1.1);
  const wH = body.mul(app).mul(kept).mul(u.human);
  const wTear = body.max(ink).mul(tearEdge).mul(app).mul(u.human).mul(1.6);

  // the blue man igniting from the heart outwards
  const heart = length(q.sub(vec2(0.5, 0.7)).mul(vec2(1.0, 1.35)));
  const sf = u.skin.mul(1.35).sub(heart.mul(0.95)).sub(n.mul(0.32));
  const sv = smoothstep(0.0, 0.07, sf);
  const skinEdge = smoothstep(0.06, 0.0, abs(sf.sub(0.03))).mul(step(0.001, u.skin)).mul(step(u.skin, 0.999));
  const tone = mix(color(NAVY).mul(0.7), color(blue).mul(1.55), smoothstep(0.015, 0.3, pow(lum, 0.75)))
    .add(color(ice).mul(pow(lum, 2.2).mul(1.6)))
    .mul(u.glow);
  const wS = body.mul(sv);
  const wSE = body.mul(skinEdge).mul(1.4);

  // circulatory system: the art's ink lines in crimson, rising from the feet
  const vf = u.veins.mul(1.22).sub(q.y).sub(n.mul(0.16));
  const vv = smoothstep(0.0, 0.035, vf).mul(float(1).sub(sv.mul(0.88)));
  const vHead = smoothstep(0.05, 0.0, abs(vf.sub(0.015))).mul(step(0.001, u.veins)).mul(step(u.veins, 0.999));
  const wV = ink.mul(vv).mul(1.2);
  const wVH = body.mul(vHead).mul(0.55);

  // the atom lattice
  const cp = img.mul(vec2(150.0, 180.0));
  const cell = floor(cp);
  const hc = fract(sin(dot(cell, vec2(127.1, 311.7))).mul(43758.5453));
  const dotm = smoothstep(0.44, 0.1, length(fract(cp).sub(0.5))).mul(step(hc, 0.62));
  const tw = sin(time.mul(11.0).add(hc.mul(40.0))).mul(0.35).add(0.75);
  const af = u.atoms.mul(1.3).sub(n2.mul(0.3));
  const av = smoothstep(0.0, 0.08, af.sub(n.mul(0.25))).mul(float(1).sub(sv.mul(0.92)));
  const wA = body.mul(dotm).mul(av).mul(tw);

  const cH = sepia;
  const cT = color(WHITE_HOT).mul(3.2);
  const cV = color(CRIMSON).mul(2.6);
  const cVH = color(ice).mul(2.6);
  const cA = mix(color(blue).mul(2.0), color(ice).mul(2.8), hc);
  const cSE = color(ice).mul(3.4);
  const sum = wH.add(wTear).add(wS).add(wSE).add(wV).add(wVH).add(wA);
  const col = cH
    .mul(wH)
    .add(cT.mul(wTear))
    .add(tone.mul(wS))
    .add(cSE.mul(wSE))
    .add(cV.mul(wV))
    .add(cVH.mul(wVH))
    .add(cA.mul(wA))
    .div(max(sum, 0.001));

  const mat = alphaMat(fx);
  mat.colorNode = col;
  mat.opacityNode = clamp(sum, 0, 1).mul(u.opacity);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(FIG_W, FIG_H), mat);
  mesh.name = 'manhattan-giant';
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  return { mesh, ...u };
}

/** Soft blue aura behind the giant (additive ellipse). */
function makeAura(fx: FxScope, blue: string) {
  const amount = uniform(0);
  const m = additiveMat(fx);
  const p = uv().sub(0.5).mul(vec2(2.0, 2.0));
  const e = length(p.mul(vec2(1.0, 0.8)));
  m.colorNode = mix(color(blue), color(WHITE_HOT), exp(e.mul(-6.0)).mul(0.6)).mul(1.2);
  m.opacityNode = exp(e.mul(e).mul(-3.2)).mul(amount).mul(0.55);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(FIG_W * 2.0, FIG_H * 1.15), m);
  mesh.renderOrder = -4;
  mesh.frustumCulled = false;
  return { mesh, amount };
}

/**
 * The Doomsday Clock, as on the poster behind his head: a pale mint face with a thin dark rim, faint minute
 * marks and two black arrow hands. Drawn on by a clockwise sweep from 12 (`draw`), hands in radians clockwise.
 */
function makeClock(fx: FxScope) {
  const uDraw = uniform(0);
  const uA = uniform(0);
  const uMin = uniform((57 / 60) * TAU);
  const uHr = uniform(((11 + 57 / 60) / 12) * TAU);
  const m = alphaMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = fract(atan(p.x, p.y).div(TAU));
  const drawn = smoothstep(0.0, 0.01, uDraw.mul(1.02).sub(ang));
  const face = smoothstep(0.935, 0.92, r);
  const rim = smoothstep(0.022, 0.006, abs(r.sub(0.925)));
  const dM = abs(fract(ang.mul(60.0).add(0.5)).sub(0.5)).div(60.0).mul(TAU).mul(r);
  const ticks = smoothstep(0.009, 0.003, dM).mul(step(0.82, r)).mul(step(r, 0.88)).mul(0.5);
  const dH = abs(fract(ang.mul(12.0).add(0.5)).sub(0.5)).div(12.0).mul(TAU).mul(r);
  const hours = smoothstep(0.02, 0.01, dH).mul(step(0.76, r)).mul(step(r, 0.88));
  const hand = (theta: FU, len: number, w: number) => {
    const dir = vec2(sin(theta), cos(theta));
    const t = clamp(dot(p, dir), -0.06, len);
    const dist = length(p.sub(dir.mul(t)));
    const taper = float(w).mul(float(1).sub(t.div(len).mul(0.75)));
    return smoothstep(taper, taper.mul(0.45), dist);
  };
  const hm = hand(uMin, 0.84, 0.05);
  const hh = hand(uHr, 0.55, 0.06);
  const hub = smoothstep(0.055, 0.035, r);
  const inkM = max(max(hm, hh), max(rim, max(ticks.add(hours), hub))).min(1.0);
  const shade = float(1).sub(r.mul(r).mul(0.18));
  m.colorNode = mix(color(CLOCK_MINT).mul(0.92).mul(shade), color(CLOCK_INK), inkM);
  m.opacityNode = max(face, rim).mul(drawn).mul(uA).mul(0.94);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(FIG_CLOCK_R * 2, FIG_CLOCK_R * 2), m);
  mesh.renderOrder = -3;
  mesh.frustumCulled = false;
  return { mesh, uDraw, uA, uMin, uHr };
}

/** The Intrinsic Field's scan plane: a thin white-hot bar with a soft bloom skirt. */
function makeScanBar(fx: FxScope, ice: string) {
  const amount = uniform(0);
  const m = additiveMat(fx);
  const p = uv().sub(0.5);
  const core = exp(abs(p.y).mul(-60.0));
  const skirt = exp(abs(p.y).mul(-9.0)).mul(0.35);
  const ends = smoothstep(0.5, 0.36, abs(p.x));
  m.colorNode = mix(color(ice), color(WHITE_HOT), core).mul(3.0);
  m.opacityNode = core.add(skirt).mul(ends).mul(amount).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(FIG_W * 1.5, 0.5), m);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  return { mesh, amount };
}

/** Dossier readout typed under the top letterbox bar (left-aligned mono, a hairline rule in `accent`). */
function dossier(
  fx: FxScope,
  tl: gsap.core.Timeline,
  t: number,
  lines: readonly { text: string; color?: string; at?: number }[],
  hold: number,
  accent: string,
): void {
  const root = overlayRoot(fx);
  const box = el(
    'div',
    {
      position: 'absolute',
      left: '4.2vw',
      top: `${(BAR + 0.04) * 100}vh`,
      fontFamily: OVERLAY_FONTS.mono,
      fontSize: 'clamp(9px, 1.1vw, 14px)',
      letterSpacing: '0.24em',
      lineHeight: '1.75',
      textTransform: 'uppercase',
      color: '#F2EDE4',
      borderLeft: `1px solid ${accent}`,
      paddingLeft: '0.9em',
      opacity: '0',
      textShadow: '0 0 12px rgba(0,0,0,0.8)',
    },
    root,
  );
  tl.to(box, { opacity: 1, duration: 0.08, ease: 'power1.out' }, t);
  for (const ln of lines) {
    const e = el('div', { color: ln.color ?? '#F2EDE4', minHeight: '1.75em' }, box);
    e.textContent = '';
    const prog = { n: 0 };
    tl.fromTo(
      prog,
      { n: 0 },
      {
        n: ln.text.length,
        duration: ln.text.length / 70,
        ease: 'none',
        immediateRender: false,
        onUpdate: () => {
          e.textContent = ln.text.slice(0, Math.round(prog.n));
        },
      },
      t + (ln.at ?? 0),
    );
  }
  tl.to(box, { opacity: 0, duration: 0.14, ease: 'power1.in' }, t + hold);
}

const atomicReassemble: CinematicDef = {
  id: 'atomic-reassemble',
  title: 'RICOMPOSIZIONE ATOMICA',
  subtitle: 'Dr. Manhattan — ogni atomo al suo posto',
  owner: 'dr-manhattan',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors } = ctx;
    const c = cutscene(ctx, tl);
    const BLUE = colors.primaryHex || BLUE_FALLBACK;
    const ICE = colors.secondaryHex || ICE_FALLBACK;
    const C = rest.position.clone();
    /** The slab's brow (name plaque) at rest, just proud of the glass: where the glyph is etched. */
    const BROW = new THREE.Vector3(0, BROW_Y, SLAB.D / 2 + 0.07).applyEuler(rest.rotation).add(C);
    const camQ = fx.camera.quaternion;

    /* ═════ BUILD (everything up-front: materials compile during the prelude) ═════════ */

    /* ── orbit frames: major axes at 0° / 60° / 120°, planes tilted out of view ─────── */
    const axes: OrbitAxes[] = [0, 1, 2].map((k) => {
      const phi = (k * Math.PI) / 3;
      const u = new THREE.Vector3(Math.cos(phi), Math.sin(phi), 0);
      const v = new THREE.Vector3(-Math.sin(phi), Math.cos(phi), 0).multiplyScalar(Math.cos(TILT)).add(new THREE.Vector3(0, 0, Math.sin(TILT)));
      const n = new THREE.Vector3().crossVectors(u, v);
      return { u, v, n };
    });

    /* ── the atom (everything rides one precessing root) ─────────────────────────────── */
    const atom = new THREE.Group();
    atom.name = 'manhattan-atom';
    atom.position.copy(C);
    atom.rotation.y = 0.1;
    fx.add(atom);
    const swarm = makeSwarm(fx, axes, [BLUE, BLUE, ICE, DEEP, WHITE_HOT]);
    atom.add(swarm.sprite);

    // orbit lines: thin tori whose arc is revealed behind each pen
    const torusGeo = new THREE.TorusGeometry(1, 0.0062, 6, 200);
    const uOrbAlpha = uniform(0);
    const orbitDraw = axes.map(() => uniform(0));
    const tori = axes.map((ax, k) => {
      const m = additiveMat(fx);
      const ux = uv().x;
      const uD = orbitDraw[k]!;
      const drawn = step(ux, uD);
      const head = smoothstep(0.06, 0.0, uD.sub(ux)).mul(drawn);
      m.colorNode = mix(color(BLUE).mul(2.2), color(ICE).mul(4.0), head);
      m.opacityNode = drawn.mul(uOrbAlpha.add(head.mul(0.9))).min(1.0);
      const mesh = new THREE.Mesh(torusGeo, m);
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax.u, ax.v, ax.n));
      mesh.scale.setScalar(R_START);
      mesh.renderOrder = 21;
      mesh.frustumCulled = false;
      atom.add(mesh);
      return mesh;
    });

    // electrons: white-hot core + blue fresnel shell (3 pens + 3 companions at θ+π)
    const eGeo = new THREE.SphereGeometry(1, 16, 12);
    const eCore = fx.glowMaterial({ color: WHITE_HOT, intensity: 4.2 });
    const eShell = fx.glowMaterial({ color: BLUE, intensity: 2.6, fresnelPower: 1.4, opacity: 0.9 });
    const makeElectron = (core: number, shell: number) => {
      const g = new THREE.Group();
      const a = new THREE.Mesh(eGeo, eCore.material);
      a.scale.setScalar(core);
      a.renderOrder = 24;
      const b = new THREE.Mesh(eGeo, eShell.material);
      b.scale.setScalar(shell);
      b.renderOrder = 24;
      g.add(a, b);
      g.scale.setScalar(0.0001);
      return g;
    };
    const electrons = [0, 1, 2, 3, 4, 5].map((i) => {
      const e = makeElectron(i < 3 ? 0.034 : 0.026, i < 3 ? 0.075 : 0.058);
      atom.add(e);
      return e;
    });
    const eOn = [false, false, false, false, false, false];
    const trails: ((fade?: number) => void)[] = [];

    /* ── nucleus: the watch's blue jewel, then the atom's heart ─────────────────────── */
    const nucleus = new THREE.Group();
    nucleus.position.copy(C).add(new THREE.Vector3(0, 0, 0.06));
    fx.add(nucleus);
    const nCore = new THREE.Mesh(eGeo, fx.glowMaterial({ color: WHITE_HOT, intensity: 6 }).material);
    nCore.renderOrder = 24;
    const haloMat = additiveMat(fx);
    const uHalo = uniform(1.4);
    const hr = length(uv().sub(0.5)).mul(2.0);
    haloMat.colorNode = mix(color(BLUE), color(ICE), smoothstep(0.35, 0.0, hr)).mul(uHalo);
    haloMat.opacityNode = smoothstep(1.0, 0.0, hr).pow(2.4);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
    halo.renderOrder = 19;
    nucleus.add(nCore, halo);
    const nuc = { core: 0.0001, halo: 0.0001 };
    nCore.scale.setScalar(0.0001);
    halo.scale.setScalar(0.0001);

    /* ── the watch movement (brushed brass, blue rim light) → its exploded diagram ───── */
    const gearRoot = new THREE.Group();
    gearRoot.position.copy(C);
    gearRoot.scale.setScalar(0.0001);
    fx.add(gearRoot);
    const uGearRim = uniform(0);
    const gearMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: BRASS, metalness: 0.72, roughness: 0.34 }));
    gearMat.emissiveNode = color(BLUE).mul(float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0).mul(uGearRim));
    // compact (meshed) layout in the movement's plane → the exploded positions around the atom
    const PARTS = [
      { m: [0, 0, 0], p: [-2.25, 0.66, -0.5], r: 0.27, teeth: 20, dir: 1, rot: [0.5, 0.55, 0] },
      { m: [0.33, 0.21, 0.035], p: [-1.82, -0.42, 0.08], r: 0.15, teeth: 12, dir: -1, rot: [-0.35, 0.7, 0.2] },
      { m: [-0.4, 0.2, 0.035], p: [2.12, 0.8, -0.35], r: 0.21, teeth: 16, dir: -1, rot: [0.45, -0.6, 0] },
      { m: [0.53, 0.34, 0], p: [2.36, -0.36, -0.7], r: 0.12, teeth: 10, dir: 1, rot: [-0.5, -0.4, 0.3] },
      { m: [-0.45, -0.065, 0], p: [1.6, -0.98, 0.32], r: 0.09, teeth: 9, dir: 1, rot: [0.7, -0.3, 0] },
    ] as const;
    const gears = PARTS.map((g, i) => {
      const pivot = new THREE.Group();
      pivot.position.set(g.m[0], g.m[1], g.m[2]);
      const mesh = new THREE.Mesh(gearGeometry(g.r, g.teeth, Math.max(0.022, g.r * 0.12)), gearMat);
      mesh.renderOrder = 5;
      pivot.add(mesh);
      gearRoot.add(pivot);
      return {
        pivot,
        mesh,
        teeth: g.teeth,
        dir: g.dir,
        phase: i * 0.37,
        angle: 0,
        compact: new THREE.Vector3(g.m[0], g.m[1], g.m[2]),
        home: new THREE.Vector3(g.p[0], g.p[1], g.p[2]),
        rot: g.rot,
      };
    });
    const balancePivot = new THREE.Group();
    balancePivot.position.set(0.12, -0.42, 0.035);
    const balance = balanceGroup(gearMat, 0.14);
    balancePivot.add(balance);
    gearRoot.add(balancePivot);
    const BAL_HOME = new THREE.Vector3(-1.05, -0.95, 0.45);
    const gst = { spin: 0, beat: 0, bob: 0 };

    /* ── the giant + the Doomsday Clock + the field's scan bar (one camera-facing root) ── */
    const tex = c.portrait.texture;
    const giantRoot = new THREE.Group();
    giantRoot.position.copy(FIG);
    giantRoot.scale.setScalar(0.0001);
    fx.add(giantRoot);
    const giant = makeGiant(fx, tex, BLUE, ICE);
    const aura = makeAura(fx, BLUE);
    aura.mesh.position.set(0, 0.35, -0.08);
    const clock = makeClock(fx);
    clock.mesh.position.set(-0.01, FIG_CLOCK_Y, -0.05);
    const scan = makeScanBar(fx, ICE);
    giantRoot.add(aura.mesh, clock.mesh, giant.mesh, scan.mesh);
    const giantEyes = FIG_EYES.map(([x, y]) => new THREE.Vector3(x, y, 0.05));

    /* ── slab blueprint: front + back outline traced in light, edge by edge ─────────── */
    const bp = new THREE.Group();
    bp.position.copy(C);
    bp.rotation.copy(rest.rotation);
    fx.add(bp);
    const bpGlow = fx.glowMaterial({ color: ICE, intensity: 3.2, opacity: 0 });
    const TH = 0.013;
    const edgeGeo = new THREE.BoxGeometry(1, TH, TH);
    edgeGeo.translate(0.5, 0, 0);
    const W2 = SLAB.W / 2 + 0.014;
    const H2 = SLAB.H / 2 + 0.014;
    const Z2 = SLAB.D / 2 + 0.012;
    const corners: [number, number][] = [
      [-W2, -H2],
      [W2, -H2],
      [W2, H2],
      [-W2, H2],
    ];
    const edges: { mesh: THREE.Mesh; len: number; order: number }[] = [];
    for (const z of [Z2, -Z2]) {
      for (let i = 0; i < 4; i++) {
        const back = z < 0;
        const a = corners[back ? (4 - i) % 4 : i]!;
        const b = corners[back ? (3 - i + 4) % 4 : (i + 1) % 4]!;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const mesh = new THREE.Mesh(edgeGeo, bpGlow.material);
        mesh.position.set(a[0], a[1], z);
        mesh.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]);
        mesh.scale.set(0.0001, 1, 1);
        mesh.renderOrder = 25;
        bp.add(mesh);
        edges.push({ mesh, len, order: i });
      }
    }
    for (const [x, y] of corners) {
      const mesh = new THREE.Mesh(edgeGeo, bpGlow.material);
      mesh.position.set(x, y, -Z2);
      mesh.rotation.y = -Math.PI / 2;
      mesh.scale.set(0.0001, 1, 1);
      mesh.renderOrder = 25;
      bp.add(mesh);
      edges.push({ mesh, len: Z2 * 2, order: 4 });
    }
    bp.updateMatrixWorld(true);
    const cornerWorld = corners.map(([x, y]) => bp.localToWorld(new THREE.Vector3(x, y, Z2)));

    /* ── hydrogen symbol + the straggler atom ─────────────────────────────────────────── */
    const sym = makeSymbol(fx, BLUE, ICE);
    sym.mesh.position.copy(C).add(new THREE.Vector3(0, 0, 0.3));
    fx.add(sym.mesh);
    const strag = makeElectron(0.04, 0.09);
    const S0 = C.clone().add(new THREE.Vector3(2.0, -0.66, 0.36));
    const D0 = C.clone().add(new THREE.Vector3(1.66, -0.42, 0.4));
    const K0 = C.clone().add(new THREE.Vector3(1.95, 0.5, 0.42));
    strag.position.copy(S0);
    fx.add(strag);
    const sg = { u: 0, z: 0, on: false };
    let stopStrag: ((fade?: number) => void) | null = null;

    /* ── the table's slabs (they float in his field, then drop home) ──────────────────── */
    const adrift = ctx.tableSlabs.map((s) => ({
      g: s.group,
      p0: s.group.position.clone(),
      r0: s.group.rotation.clone(),
      lift: 0.22 + Math.random() * 0.22,
      rx: (Math.random() - 0.5) * 0.22,
      rz: (Math.random() - 0.5) * 0.22,
      ry: (Math.random() - 0.5) * 0.3,
    }));
    fx.onDispose(() => {
      for (const a of adrift) {
        a.g.position.copy(a.p0);
        a.g.rotation.copy(a.r0);
      }
    });

    /* ── per-frame driver (allocation-free) ───────────────────────────────────────────── */
    const st = { R: R_START, omega: 0, prec: 0.32 };
    const phases = [0, 0, 0];
    const penOn = [false, false, false];
    let motePhase = 0;
    let clock_t = 0;
    const vA = new THREE.Vector3();
    const vSlot = new THREE.Vector3();
    const place = (obj: THREE.Object3D, ax: OrbitAxes, th: number, R: number) => {
      const cc = Math.cos(th) * R;
      const ss = Math.sin(th) * R;
      obj.position.set(ax.u.x * cc + ax.v.x * ss, ax.u.y * cc + ax.v.y * ss, ax.u.z * cc + ax.v.z * ss);
    };
    fx.onUpdate((dt) => {
      clock_t += dt;
      // atom
      atom.rotation.z += dt * st.prec;
      motePhase += dt * st.omega;
      swarm.uPhase.value = motePhase;
      swarm.uOmega.value = st.omega;
      swarm.uR.value = st.R;
      const R = Math.max(st.R, 0.0001);
      for (let k = 0; k < 3; k++) {
        if (penOn[k]) phases[k] = phases[k]! + dt * st.omega;
        const th = phases[k]!;
        orbitDraw[k]!.value = th >= TAU ? 1.2 : th / TAU;
        tori[k]!.scale.setScalar(R);
        place(electrons[k]!, axes[k]!, th, R);
        place(electrons[k + 3]!, axes[k]!, th + Math.PI, R);
      }
      // nucleus breathes (core and halo in counter-phase)
      const breath = Math.sin(clock_t * 7.2) * 0.12;
      nCore.scale.setScalar(nuc.core * (1 + breath));
      halo.scale.setScalar(nuc.halo * (1 - breath * 0.6));
      halo.quaternion.copy(camQ);
      // the watch: one movement — every wheel snaps one tooth on the same timeline-driven escapement beat
      const kk = Math.floor(gst.beat);
      const f = gst.beat - kk;
      const e = f < 0.3 ? 1 - Math.pow(1 - f / 0.3, 3) : 1;
      for (let i = 0; i < gears.length; i++) {
        const g = gears[i]!;
        g.angle += g.dir * gst.spin * dt;
        g.mesh.rotation.z = g.dir * (TAU / g.teeth) * (kk + e) + g.angle;
        g.mesh.position.y = Math.sin(clock_t * 1.4 + g.phase * 3) * 0.03 * gst.bob;
      }
      balance.rotation.z = Math.sin(gst.beat * Math.PI) * 1.1 + gst.spin * clock_t * 0.3;
      // the giant faces the lens; the scan bar rides the field's front
      giantRoot.quaternion.copy(camQ);
      const front = 1.06 - giant.tear.value * 1.14 + 0.006;
      scan.mesh.position.y = (Math.min(1, Math.max(0, front)) - 0.5) * FIG_H;
      // hydrogen symbol faces the lens; the straggler drifts, then zips into its slot
      sym.mesh.quaternion.copy(camQ);
      if (sg.on) {
        vA.lerpVectors(S0, D0, sg.u);
        vA.y += Math.sin(clock_t * 5.2) * 0.022;
        if (sg.z > 0) {
          sym.mesh.updateWorldMatrix(true, false);
          vSlot.copy(SLOT_LOCAL).applyMatrix4(sym.mesh.matrixWorld);
          const z = sg.z;
          const iz = 1 - z;
          strag.position.set(
            iz * iz * vA.x + 2 * iz * z * K0.x + z * z * vSlot.x,
            iz * iz * vA.y + 2 * iz * z * K0.y + z * z * vSlot.y,
            iz * iz * vA.z + 2 * iz * z * K0.z + z * z * vSlot.z,
          );
        } else strag.position.copy(vA);
      }
    });

    const wp = new THREE.Vector3();
    const wake = () => {
      for (let i = 0; i < electrons.length; i++) {
        if (!eOn[i]) continue;
        electrons[i]!.getWorldPosition(wp);
        fx.burst({
          count: i < 3 ? 3 : 2,
          at: wp,
          spread: 0.025,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.04, 0.22] },
          life: [0.3, 0.65],
          size: [0.012, 0.028],
          endScale: 0.2,
          color: [BLUE, ICE, WHITE_HOT],
          drag: 2,
          shape: 'dot',
          intensity: [2.2, 3.2],
        });
      }
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.74, key: 0.14, duration: 0.25 });
    c.caption(0.2, {
      speaker: 'Dr. Manhattan',
      line: 'Un corpo vivo e uno morto hanno le stesse particelle.',
      original: 'A live body and a dead body contain the same number of particles.',
      cps: 44,
      hold: 0.85,
    });

    // S1 — MACRO on the movement: the wheels' meshing point, warm brass, the jewel breathing in the depth
    const macroT: [number, number, number] = [C.x + 0.1, C.y - 0.02, C.z + 0.04];
    c.shot(0, orbit({ target: macroT, yaw: 32, pitch: 12, dist: 1.5, fov: 32 }), {
      to: orbit({ target: macroT, yaw: 18, pitch: 7, dist: 1.22, fov: 32 }),
      hold: T_S2,
      roll: -0.06,
      rollTo: -0.02,
    });
    tl.set(gearRoot.scale, { x: 1, y: 1, z: 1 }, 0);
    tl.call(() => {
      fx.post('saturation', 0.92, 0.3);
      fx.pedestalGlow(DEEP, 0.5, 0.3);
      fx.key({ color: mixHex(BLUE, ICE, 0.3), intensity: 0.12, angle: 0.16, duration: 0.25 });
      fx.light([C.x + 0.55, C.y + 0.6, C.z + 0.75], { color: BRASS_GLINT, intensity: 16, attack: 0.1, duration: 1.05, distance: 3.2 });
      fx.light([C.x - 0.6, C.y + 0.3, C.z + 0.6], { color: BRASS_GLINT, intensity: 6, attack: 0.15, duration: 1.0, distance: 2.6 });
    }, [], 0);
    tl.to(nuc, { core: 0.02, halo: 0.17, duration: 0.25, ease: 'power2.out' }, 0.04);
    // the escapement: a linear beat clock shared by the wheels and the ear (tick… tock, never a jitter)
    tl.fromTo(gst, { beat: 0 }, { beat: BEATS, duration: BEATS / TICK_RATE, ease: 'none', immediateRender: false }, BEAT_T0);
    for (let k = 1; k <= BEATS; k++) {
      const tock = k % 2 === 0;
      tl.call(() => fx.sfx('stat_tick', { volume: tock ? 0.34 : 0.4, rate: tock ? 1.16 : 1.46, pitchJitter: 0 }), [], BEAT_T0 + k / TICK_RATE);
    }
    // the balance stops dead… and the movement springs apart into its exploded diagram
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.5, rate: 0.78 });
      fx.sfx('card_whoosh', { volume: 0.28, rate: 0.62, delay: 0.03 });
      fx.burst({
        count: 18,
        at: [C.x + 0.2, C.y + 0.12, C.z + 0.08],
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 2.2] },
        life: [0.2, 0.4],
        size: [0.006, 0.014],
        color: [BRASS_GLINT, WHITE_HOT],
        drag: 2.5,
        shape: 'spark',
        stretch: 0.03,
        intensity: 2.6,
      });
    }, [], T_EXPLODE);
    gears.forEach((g, i) => {
      tl.to(g.pivot.position, { x: g.home.x, y: g.home.y, z: g.home.z, duration: 1.15, ease: 'expo.out' }, T_EXPLODE + i * 0.012);
      tl.to(g.pivot.rotation, { x: g.rot[0], y: g.rot[1], z: g.rot[2] + (i % 2 ? 1.2 : -1.2), duration: 1.15, ease: 'expo.out' }, T_EXPLODE + i * 0.012);
    });
    tl.to(balancePivot.position, { x: BAL_HOME.x, y: BAL_HOME.y, z: BAL_HOME.z, duration: 1.15, ease: 'expo.out' }, T_EXPLODE);
    tl.to(balancePivot.rotation, { x: 0.8, y: -0.5, z: 0.6, duration: 1.15, ease: 'expo.out' }, T_EXPLODE);
    tl.set(gst, { bob: 1 }, T_EXPLODE);
    tl.to(uGearRim, { value: 1.1, duration: 0.4 }, T_EXPLODE);

    // S2 — WIDE: Gila Flats, 1959. Jon in sepia; the Intrinsic Field tears him apart
    c.shot(T_S2, orbit({ target: [0, 2.55, -2.4], yaw: -4, pitch: 4, dist: 7.6, fov: 44 }), {
      to: orbit({ target: [0, 2.6, -2.4], yaw: 2, pitch: 3, dist: 6.7, fov: 44 }),
      hold: T_S3 - T_S2,
    });
    tl.set(giantRoot.scale, { x: 1, y: 1, z: 1 }, T_S2);
    tl.fromTo(giant.fig, { value: 0 }, { value: 1, duration: 0.24, ease: 'power2.out', immediateRender: false }, T_S2);
    dossier(
      fx,
      tl,
      T_S2 + 0.04,
      [
        { text: 'Gila Flats · Arizona · 1959' },
        { text: 'Camera del campo intrinseco', color: ICE, at: 0.2 },
        { text: 'Soggetto: J. Osterman', at: 0.4 },
      ],
      0.9,
      ICE,
    );
    tl.call(() => {
      fx.ambience(0.07, 0.3);
      fx.light([0, 3.4, -2.6], { color: SEPIA_HI, intensity: 3, attack: 0.2, duration: 0.5, distance: 7 });
    }, [], T_S2);
    // the character's charge hum: from the field switching on to the ignition
    tl.call(() => fx.sfx(character.vfx.sfxKey || 'mythic_charge', { volume: 0.95 }), [], 1.0);
    // the field switches on
    tl.fromTo(scan.amount, { value: 0 }, { value: 1, duration: 0.06, immediateRender: false }, T_FIELD);
    tl.fromTo(giant.tear, { value: 0 }, { value: 1, duration: T_TEAR_END - T_FIELD, ease: 'power1.inOut', immediateRender: false }, T_FIELD);
    tl.fromTo(giant.jit, { value: 0 }, { value: 0.7, duration: 0.1, immediateRender: false }, T_FIELD);
    tl.to(scan.amount, { value: 0, duration: 0.08 }, T_TEAR_END - 0.04);
    tl.call(() => {
      fx.sfx('mythic_laser', { volume: 0.42, rate: 0.55 });
      fx.sfx('vfx_glitch', { volume: 0.34, rate: 0.85, delay: 0.04 });
      fx.flash(ICE, 0.07, 0.2);
      fx.shake(0.1);
      fx.edgeGlow(ICE, 0.22, 0.2);
      fx.light([0, 4.6, -3.2], { color: ICE, intensity: 3.5, attack: 0.05, duration: T_TEAR_END - T_FIELD + 0.1, distance: 6 });
    }, [], T_FIELD);
    // Jon's dust streams into the jewel, row after row along the field's front
    const dustP = new THREE.Vector3();
    const dustDir = new THREE.Vector3();
    const nucP = C.clone().add(new THREE.Vector3(0, 0, 0.06));
    for (let t = T_FIELD + 0.02; t < T_TEAR_END; t += 0.035) {
      tl.call(() => {
        const frontQ = Math.min(1, Math.max(0, 1.06 - giant.tear.value * 1.14));
        const span = frontQ > 0.86 ? 0.12 : frontQ > 0.55 ? 0.7 : 0.32;
        for (let j = 0; j < 4; j++) {
          dustP.set(FIG.x + (Math.random() - 0.5) * FIG_W * span, FIG.y + (frontQ - 0.5) * FIG_H, FIG.z + 0.1);
          dustDir.subVectors(nucP, dustP).normalize();
          const dist = dustP.distanceTo(nucP);
          fx.burst({
            count: 9,
            at: dustP,
            spread: [0.18, 0.04, 0.05],
            velocity: { dir: dustDir, cone: 0.16, speed: [dist / 0.9, dist / 0.62] },
            life: [0.55, 0.85],
            size: [0.01, 0.026],
            endScale: 0.25,
            color: [SEPIA_HI, ICE, BLUE, WHITE_HOT],
            drag: 0.25,
            shape: Math.random() < 0.4 ? 'spark' : 'dot',
            stretch: 0.03,
            intensity: [2.0, 3.0],
          });
        }
      }, [], t);
    }
    tl.to(nuc, { core: 0.05, halo: 0.95, duration: 0.6, ease: 'power1.in' }, T_FIELD + 0.2);
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.28, rate: 1.2 });
      fx.burst({ count: 1, at: nucP, life: 0.45, size: 0.5, endScale: 0.15, color: ICE, shape: 'star', spin: 1.2, intensity: 3.5 });
    }, [], T_TEAR_END - 0.05);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — the atom: three electrons draw their orbits, the swarm fills them, the wheels turn in orbit
    c.shot(T_S3, orbit({ yaw: -16, pitch: 5, dist: 4.3, fov: 44 }), {
      to: orbit({ yaw: 12, pitch: 9, dist: 3.75, fov: 43 }),
      hold: T_S4 - T_S3,
      roll: 0.05,
      rollTo: -0.02,
    });
    tl.set(giantRoot.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, T_S3);
    tl.set(giant.jit, { value: 0 }, T_S3);
    tl.call(() => {
      fx.post('exposure', 0.8, 0.3);
      fx.light([C.x, C.y + 0.45, C.z + 0.7], { color: BLUE, intensity: 3.6, attack: 0.3, duration: 2.0, ease: 'power1.in', distance: 6 });
      fx.burst({
        count: 40,
        at: C,
        ring: { radius: [0.9, 1.4], axis: 'z' },
        velocity: { radial: [-2.8, -2.0] },
        life: [0.32, 0.48],
        size: [0.01, 0.022],
        color: [BLUE, ICE],
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.6,
      });
    }, [], T_S3);
    tl.to(gst, { spin: 0.55, duration: 0.6, ease: 'power1.out' }, T_S3);
    tl.to(uOrbAlpha, { value: 0.3, duration: 0.2 }, T_S3);
    tl.set(st, { omega: 8.5 }, T_S3);
    tl.to(st, { omega: 17, duration: T_INHALE - T_S3, ease: 'power1.in' }, T_S3);
    tl.to(st, { R: R_MID, duration: T_INHALE - T_S3, ease: 'sine.inOut' }, T_S3);
    const PEN_T = [T_S3 + 0.04, T_S3 + 0.1, T_S3 + 0.16];
    PEN_T.forEach((t0, k) => {
      tl.fromTo(electrons[k]!.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'back.out(2.4)', immediateRender: false }, t0);
      tl.call(() => {
        penOn[k] = true;
        eOn[k] = true;
        trails.push(fx.trail(electrons[k]!, { color: BLUE, width: 0.034, length: 16, intensity: 2.8 }));
        electrons[k]!.getWorldPosition(wp);
        fx.sfx('stat_tick', { volume: 0.22, rate: 1.7 + k * 0.12, pitchJitter: 0 });
        fx.burst({
          count: 10,
          at: wp,
          spread: 0.02,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.4, 1.4] },
          life: [0.2, 0.4],
          size: [0.012, 0.025],
          color: [ICE, WHITE_HOT],
          drag: 3,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
      }, [], t0);
    });
    const COMP_T = [T_S3 + 0.5, T_S3 + 0.56, T_S3 + 0.62];
    COMP_T.forEach((t0, k) => {
      tl.fromTo(electrons[k + 3]!.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(2.4)', immediateRender: false }, t0);
      tl.call(() => {
        eOn[k + 3] = true;
        trails.push(fx.trail(electrons[k + 3]!, { color: BLUE, width: 0.026, length: 12, intensity: 2.4 }));
      }, [], t0);
    });
    for (let t = T_S3 + 0.06; t < T_FORM - 0.12; t += 0.045) tl.call(wake, [], t);
    tl.to(swarm.uAmount, { value: 1, duration: 0.45, ease: 'power1.out' }, T_S3 + 0.22);

    // S4 — LOW WIDE: the reassembly behind the atom, the Doomsday Clock, MIDNIGHT, ignition
    c.shot(T_S4, orbit({ target: [0, 3.3, -2.8], yaw: -10, pitch: -11, dist: 7.8, fov: 52 }), {
      to: orbit({ target: [0, 3.4, -2.8], yaw: 3, pitch: -8, dist: 6.9, fov: 51 }),
      hold: T_S5 - T_S4,
      roll: -0.05,
      rollTo: 0.02,
    });
    tl.set(giant.human, { value: 0 }, T_S4);
    tl.set(giant.tear, { value: 0 }, T_S4);
    tl.set(giantRoot.scale, { x: 1, y: 1, z: 1 }, T_S4);
    tl.fromTo(giant.veins, { value: 0 }, { value: 1, duration: 0.36, ease: 'power1.out', immediateRender: false }, T_S4);
    tl.fromTo(giant.atoms, { value: 0 }, { value: 1, duration: 0.34, ease: 'power1.inOut', immediateRender: false }, T_S4 + 0.18);
    tl.fromTo(clock.uA, { value: 0 }, { value: 1, duration: 0.08, immediateRender: false }, T_S4 + 0.06);
    tl.fromTo(clock.uDraw, { value: 0 }, { value: 1, duration: 0.26, ease: 'power2.inOut', immediateRender: false }, T_S4 + 0.06);
    dossier(
      fx,
      tl,
      T_S4 + 0.04,
      [
        { text: '01 · Sistema circolatorio', color: '#FF8A94' },
        { text: '02 · Scheletro · muscoli', color: ICE, at: 0.2 },
        { text: '03 · Epidermide', color: BLUE, at: 0.42 },
      ],
      0.62,
      BLUE,
    );
    tl.call(() => {
      fx.ambience(0.05, 0.2);
      fx.post('exposure', 0.78, 0.2);
      // atoms rise from the floor into the body
      fx.stream({
        rate: 150,
        duration: 0.42,
        count: 0,
        at: [FIG.x, FIG.y - 0.6, FIG.z + 0.2],
        spread: [1.0, 1.7, 0.2],
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.4, 1.2] },
        life: [0.4, 0.7],
        size: [0.016, 0.034],
        endScale: 0.2,
        color: [BLUE, ICE, '#FF8A94'],
        shape: 'dot',
        intensity: [2.0, 3.0],
      });
    }, [], T_S4);
    // the minute hand, one minute per beat: 11:58 … 11:59 … midnight
    const MIN = (m: number) => (m / 60) * TAU;
    const HR = (h: number) => (h / 12) * TAU;
    [
      { t: T_S4 + 0.3, m: 58, rate: 1.05 },
      { t: T_S4 + 0.3 + 0.22, m: 59, rate: 0.92 },
    ].forEach(({ t, m, rate }) => {
      tl.to(clock.uMin, { value: MIN(m), duration: 0.09, ease: 'back.out(3)' }, t);
      tl.to(clock.uHr, { value: HR(11 + m / 60), duration: 0.09, ease: 'back.out(3)' }, t);
      tl.call(() => fx.sfx('stat_tick', { volume: 0.5, rate, pitchJitter: 0 }), [], t);
    });
    tl.to(clock.uMin, { value: TAU, duration: 0.1, ease: 'back.out(3)' }, T_IGNITE);
    tl.to(clock.uHr, { value: TAU, duration: 0.1, ease: 'back.out(3)' }, T_IGNITE);

    // MIDNIGHT — he ignites
    tl.fromTo(giant.skin, { value: 0 }, { value: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_IGNITE);
    tl.fromTo(giant.glow, { value: 1 }, { value: 1.35, duration: 0.06, ease: 'power2.out', immediateRender: false }, T_IGNITE);
    tl.to(giant.glow, { value: 1.0, duration: 0.5, ease: 'power2.out' }, T_IGNITE + 0.08);
    tl.fromTo(aura.amount, { value: 0 }, { value: 1, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_IGNITE);
    tl.to(aura.amount, { value: 0.45, duration: 0.5 }, T_IGNITE + 0.14);
    c.ramp(T_IGNITE + 0.01, 0.3, { in: 0.05, hold: 0.3, out: 0.22 });
    const eyeW = new THREE.Vector3();
    tl.call(() => {
      fx.sfx('vfx_aura', { volume: 0.62, rate: 0.9 });
      fx.sfx('stat_tick', { volume: 0.7, rate: 0.6, pitchJitter: 0 });
      fx.sfx('mythic_glass', { volume: 0.2, rate: 0.7, delay: 0.05 });
      fx.flash(ICE, 0.08, 0.25);
      fx.edgeGlow(BLUE, 0.45, 0.12);
      fx.post('exposure', 0.95, 0.15);
      fx.fov(3.5);
      fx.shake(0.16);
      giantRoot.updateMatrixWorld(true);
      const chest = giantRoot.localToWorld(eyeW.set(0, 0.9, 0.1)).clone();
      fx.light(chest, { color: BLUE, intensity: 7, distance: 8, duration: 0.9 });
      fx.shock(chest, { strength: 0.02, duration: 0.6, radius: 0.8 });
      fx.burst({
        count: 140,
        at: chest,
        spread: [0.9, 1.6, 0.2],
        velocity: { radial: [0.6, 2.4] },
        life: [0.5, 0.9],
        size: [0.014, 0.034],
        endScale: 0.25,
        color: [BLUE, ICE, WHITE_HOT],
        drag: 1.8,
        shape: 'dot',
        intensity: [2.2, 3.2],
      });
      for (const e of giantEyes) {
        giantRoot.localToWorld(eyeW.copy(e));
        fx.burst({ count: 1, at: eyeW, life: 0.5, size: 0.42, endScale: 0.25, color: WHITE_HOT, shape: 'star', spin: 1.6, intensity: 4.5 });
      }
    }, [], T_IGNITE);
    for (const a of adrift) {
      const delay = Math.min(0.25, a.p0.length() * 0.025);
      tl.to(a.g.position, { y: a.p0.y + a.lift, duration: 0.55, ease: 'sine.out' }, T_IGNITE + delay);
      tl.to(a.g.rotation, { x: a.r0.x + a.rx, y: a.r0.y + a.ry, z: a.r0.z + a.rz, duration: 0.7, ease: 'sine.out' }, T_IGNITE + delay);
      tl.to(a.g.position, { y: a.p0.y, duration: 0.34, ease: 'bounce.out' }, T_FORM + 0.02 + delay * 0.4);
      tl.to(a.g.rotation, { x: a.r0.x, y: a.r0.y, z: a.r0.z, duration: 0.3, ease: 'power2.out' }, T_FORM + 0.02 + delay * 0.4);
    }
    // the fighting-game cut-in: the poster's big face, white pupil-less eyes and the hydrogen mark
    const band = c.cutIn(T_IGNITE + 0.05, {
      focus: FACE_FOCUS,
      zoom: 0.15,
      from: 'left',
      y: 0.735,
      height: 0.22,
      slant: 4,
      window: 0.27,
      label: 'DR. MANHATTAN',
      sublabel: '«il superuomo esiste, ed è americano»',
      labelFont: 'syne',
      colorA: '#0B2A5C',
      colorB: '#7CC8FF',
      in: 0.1,
      hold: 0.36,
      out: 0.12,
      seed: 11,
    });
    for (const [ix, iy] of [IMG_EYE_L, IMG_EYE_R]) {
      const p = band.toWindow(ix, iy);
      const g = el(
        'div',
        {
          position: 'absolute',
          left: `${p.x}px`,
          top: `${p.y}px`,
          width: '64px',
          height: '26px',
          marginLeft: '-32px',
          marginTop: '-13px',
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.95) 0%, rgba(190,235,255,0.65) 30%, rgba(63,169,245,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      tl.fromTo(g, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_IGNITE + 0.17);
      tl.to(g, { opacity: 0.55, duration: 0.35, ease: 'power1.inOut' }, T_IGNITE + 0.32);
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.38, rate: 1.2 }), [], T_IGNITE + 0.05);

    // S5 — FRONTAL: the giant is inhaled into the nucleus; the atom implodes; the slab forms
    c.shot(T_S5, orbit({ target: [0, 1.75, -0.55], yaw: 0, pitch: 3, dist: 5.8, fov: 44 }), {
      to: orbit({ target: [0, 1.6, -0.55], yaw: 0, pitch: 4, dist: 4.7, fov: 43 }),
      hold: T_S6 - T_S5,
      ease: 'power2.in',
    });
    tl.to(giantRoot.position, { x: C.x, y: C.y, z: C.z - 0.1, duration: 0.3, ease: 'power3.in' }, T_INHALE);
    tl.to(giantRoot.scale, { x: 0.02, y: 0.02, z: 0.02, duration: 0.3, ease: 'power3.in' }, T_INHALE);
    tl.to(giant.glow, { value: 2.4, duration: 0.3, ease: 'power2.in' }, T_INHALE);
    tl.set(giantRoot.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, T_INHALE + 0.31);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 1.15 });
      fx.post('saturation', 0.8, 0.2);
      fx.burst({
        count: 90,
        at: [FIG.x, FIG.y, FIG.z + 0.3],
        spread: [1.2, 1.9, 0.2],
        velocity: { radial: [-3.4, -2.2] },
        life: [0.3, 0.42],
        size: [0.012, 0.03],
        color: [BLUE, ICE, WHITE_HOT],
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.8,
      });
    }, [], T_INHALE);
    tl.call(() => {
      fx.light([C.x, C.y + 0.45, C.z + 0.7], { color: ICE, intensity: 7, attack: 0.25, duration: 0.7, distance: 6 });
      fx.burst({
        count: 60,
        at: C,
        ring: { radius: [1.5, 2.1], axis: 'z' },
        velocity: { radial: [-6, -5] },
        life: [0.26, 0.36],
        size: [0.016, 0.034],
        color: [BLUE, ICE, WHITE_HOT],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      // Mars glass: tumbling crystal slivers drawn in from farther out, a beat behind the sparks
      fx.burst({
        count: 34,
        at: C,
        ring: { radius: [1.9, 2.5], axis: 'z' },
        spread: [0, 0, 0.35],
        velocity: { radial: [-6.8, -5.6], swirl: [0.6, 1.2] },
        life: [0.33, 0.4],
        size: [0.035, 0.07],
        endScale: 0.35,
        color: [ICE, ICE, WHITE_HOT, BLUE, MARS],
        shape: 'shard',
        spin: [-7, 7],
        intensity: [1.8, 2.8],
      });
    }, [], T_FORM - 0.3);
    gears.forEach((g, i) => {
      const t0 = T_FORM - 0.34 + i * 0.012;
      tl.to(g.pivot.position, { x: 0, y: 0, z: 0, duration: 0.3, ease: 'power3.in' }, t0);
      tl.to(g.pivot.scale, { x: 0.05, y: 0.05, z: 0.05, duration: 0.3, ease: 'power2.in' }, t0);
    });
    tl.to(balancePivot.position, { x: 0, y: 0, z: 0, duration: 0.3, ease: 'power3.in' }, T_FORM - 0.34);
    tl.to(balancePivot.scale, { x: 0.05, y: 0.05, z: 0.05, duration: 0.3, ease: 'power2.in' }, T_FORM - 0.34);
    tl.to(gst, { spin: 16, duration: 0.3, ease: 'power2.in' }, T_FORM - 0.34);
    tl.call(() => fx.hitStop(0.1, 0.08), [], T_FORM - 0.07);
    tl.call(() => fx.fov(-3.2), [], T_FORM - 0.2);
    tl.to(st, { R: 0.0001, duration: 0.24, ease: 'power2.in' }, T_FORM - 0.26);
    tl.to(st, { omega: 38, prec: 3.2, duration: 0.22, ease: 'power2.in' }, T_FORM - 0.26);
    tl.to(swarm.uInt, { value: 3.4, duration: 0.14 }, T_FORM - 0.26);
    tl.to(swarm.uAmount, { value: 0, duration: 0.1, ease: 'power1.in' }, T_FORM - 0.12);
    tl.to(uOrbAlpha, { value: 0, duration: 0.12 }, T_FORM - 0.16);
    tl.to(nuc, { core: 0.12, halo: 1.9, duration: 0.24, ease: 'power2.in' }, T_FORM - 0.26);
    tl.to(uHalo, { value: 2.6, duration: 0.24, ease: 'power2.in' }, T_FORM - 0.26);
    // blueprint: a pen of light traces the slab's outline while the atom implodes
    const T_BP = T_FORM - 0.22;
    tl.set(bpGlow.opacity, { value: 1 }, T_BP);
    for (const e of edges) tl.to(e.mesh.scale, { x: e.len, duration: e.order < 4 ? 0.06 : 0.04, ease: 'none' }, T_BP + e.order * 0.045);
    cornerWorld.forEach((cw, i) => {
      tl.call(() => fx.burst({ count: 1, at: cw, life: 0.22, size: 0.14, endScale: 0.2, color: WHITE_HOT, shape: 'star', intensity: 3 }), [], T_BP + i * 0.045);
    });

    // materialisation
    tl.call(() => {
      for (const stop of trails) stop(0.1);
      for (const e of electrons) e.visible = false;
      gearRoot.visible = false;
      nuc.core = 0.0001;
      nuc.halo = 0.0001;
      const gh = fx.ghost(slab, { color: ICE, opacity: 0, intensity: 1.6, portrait: 0.8, duration: 0.7 });
      fx.tween(gh.opacity, { value: 0.8, duration: 0.05, ease: 'power1.out' });
      fx.tween(gh.opacity, { value: 0, duration: 0.3, delay: 0.06, ease: 'power2.out' });
      fx.tween(gh.object.scale, { x: 1.06, y: 1.06, z: 1.06, duration: 0.7, ease: 'power1.out' });
    }, [], T_FORM - 0.01);
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { scale: 0.2, rot: [0, -0.28, 0], duration: 0.5, ease: 'expo.out' });
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.34, rate: 1.35 });
      fx.sfx('clash_hit', { volume: 0.22, rate: 0.6 });
      fx.flash(ICE, 0.1, 0.2);
      fx.fov(2.2);
      fx.post('bloomStrength', 0.64, 0.06);
      fx.post('exposure', 1.0, 0.4);
      fx.post('saturation', 1.0, 0.45);
      fx.ambience(0.42, 0.6);
      fx.key({ color: mixHex(ICE, BLUE, 0.25), intensity: 0.85, angle: 0.24, duration: 0.4 });
      fx.pedestalGlow(BLUE, 3.4, 0.12);
      fx.shockwave(C, { color: ICE, radius: 2.3, duration: 0.7, facing: 'camera', intensity: 1.0, thickness: 0.03, ease: 'power3.out' });
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: BLUE, radius: 2.3, duration: 0.85, facing: 'y', intensity: 1.8, thickness: 0.05 });
      fx.burst({
        count: 110,
        at: C,
        spread: 0.12,
        velocity: { radial: [0.9, 2.8] },
        life: [0.7, 1.1],
        size: [0.012, 0.03],
        endScale: 0.3,
        color: [BLUE, ICE, WHITE_HOT],
        drag: 2.4,
        shape: 'dot',
        intensity: [2.2, 3.2],
      });
      fx.burst({ count: 9, at: C, spread: 0.7, life: [0.35, 0.6], size: [0.12, 0.24], endScale: 0.1, color: [ICE, WHITE_HOT], shape: 'star', spin: [-1.5, 1.5], intensity: 3 });
    }, [], T_FORM);
    tl.to(bpGlow.opacity, { value: 0, duration: 0.24, ease: 'power1.in' }, T_FORM + 0.2);
    tl.call(() => slab.pulse(3.4, 0.9), [], T_FORM + 0.12);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    c.shot(T_S6, SHOT.hero({ yaw: 9, pitch: -8, dist: 3.8, fov: 46 }), { to: SHOT.mythic(), hold: T_SETTLE - T_S6 + 0.2, ease: 'sine.inOut' });
    c.heroFrame(T_HERO, { color: '#9FD8FF', flareColor: '#E2F4FF' });
    tl.call(() => {
      fx.post('bloomStrength', 0.66, 0.5);
      fx.pedestalGlow(BLUE, 1.6, 0.6);
    }, [], T_HERO + 0.2);

    // the hydrogen symbol … and the straggler
    const T_SYM = T_HERO + 0.1;
    tl.to(sym.uA, { value: 1, duration: 0.08 }, T_SYM);
    tl.to(sym.uDot, { value: 0.075, duration: 0.18, ease: 'back.out(3)' }, T_SYM);
    tl.to(sym.uP1, { value: 1, duration: 0.22, ease: 'power2.inOut' }, T_SYM + 0.03);
    tl.to(sym.uP2, { value: 1, duration: 0.24, ease: 'power2.inOut' }, T_SYM + 0.06);
    tl.call(() => fx.sfx('synergy_link', { volume: 0.5, rate: 0.9 }), [], T_SYM + 0.04);
    tl.to(sym.uDotA, { value: 0, duration: 0.14 }, T_SYM + 0.18);
    tl.call(() => {
      sg.on = true;
      stopStrag = fx.trail(strag, { color: BLUE, width: 0.03, length: 14, intensity: 2.8 });
    }, [], T_HERO + 0.04);
    tl.fromTo(strag.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_HERO + 0.04);
    tl.to(sg, { u: 1, duration: 0.28, ease: 'sine.inOut' }, T_HERO + 0.04);
    // it notices the empty slot: a tiny double-take…
    tl.to(strag.scale, { x: 1.6, y: 1.6, z: 1.6, duration: 0.045, ease: 'power2.out', yoyo: true, repeat: 1 }, T_ZIP - 0.2);
    // …and zips home
    tl.to(sg, { z: 1, duration: 0.12, ease: 'power2.in' }, T_ZIP - 0.12);
    tl.call(() => {
      sg.on = false;
      strag.visible = false;
      stopStrag?.(0.1);
      sym.mesh.updateWorldMatrix(true, false);
      const at = SLOT_LOCAL.clone().applyMatrix4(sym.mesh.matrixWorld);
      fx.sfx('ui_click', { volume: 0.75 });
      fx.light(at, { color: ICE, intensity: 4.5, duration: 0.22, distance: 4 });
      fx.shockwave(at, { color: ICE, radius: 0.3, duration: 0.24, facing: 'camera', intensity: 3, thickness: 0.12 });
      fx.burst({
        count: 14,
        at,
        spread: 0.02,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 1.6] },
        life: [0.16, 0.28],
        size: [0.01, 0.022],
        color: [ICE, WHITE_HOT],
        drag: 3,
        shape: 'spark',
        stretch: 0.04,
        intensity: 3,
      });
    }, [], T_ZIP);
    tl.fromTo(sym.uE, { value: 2.2 }, { value: 1, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_ZIP);

    // the self-chosen mark: the glyph is etched onto the slab's brow
    // Shrinking the glyph thins its lines below a pixel: the intensity climbs to keep it a crisp spark.
    tl.to(sym.mesh.position, { x: BROW.x, y: BROW.y, z: BROW.z, duration: 0.12, ease: 'power3.in' }, T_BROW);
    tl.to(sym.mesh.scale, { x: BROW_SCALE, y: BROW_SCALE, z: BROW_SCALE, duration: 0.12, ease: 'power3.in' }, T_BROW);
    tl.to(sym.uInt, { value: 4.4, duration: 0.12, ease: 'power2.in' }, T_BROW);
    tl.to(sym.uA, { value: 0, duration: 0.06, ease: 'power1.in' }, T_BROW + 0.1);
    tl.call(() => {
      // the watch's last beat: one low tock as the mark lands
      fx.sfx('stat_tick', { volume: 0.5, rate: 0.82, pitchJitter: 0 });
      fx.burst({ count: 1, at: BROW, life: 0.18, size: 0.2, endScale: 0.1, color: WHITE_HOT, shape: 'star', spin: 2.4, intensity: 3 });
      fx.burst({
        count: 8,
        at: BROW,
        ring: { radius: 0.05, axis: 'z' },
        velocity: { radial: [0.5, 1.1] },
        life: [0.12, 0.2],
        size: [0.008, 0.016],
        color: [ICE, BLUE],
        drag: 4,
        shape: 'spark',
        stretch: 0.03,
        intensity: 2.6,
      });
      slab.pulse(2.1, 0.3);
    }, [], T_BROW + 0.11);

    settle(ctx, tl, T_SETTLE, 0.22);
    tl.to({}, { duration: 0.12 }, '>');
  },
};

export default atomicReassemble;
