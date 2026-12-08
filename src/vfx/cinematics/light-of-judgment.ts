import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  dot,
  max,
  length,
  atan,
  sin,
  fract,
  floor,
  mod,
  mix,
  smoothstep,
  step,
  texture,
  positionLocal,
  normalView,
  positionViewDirection,
  mx_noise_float,
  instancedBufferAttribute,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { BurstOptions } from '../particles';
import { SLAB, PEDESTAL } from '../../engine/layout';
import { reveal, settle, slabPoint, mixHex } from '../choreo';
import { cutscene, SHOT, type Apparition } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  LUCE DEL GIUDIZIO — Kefka Palazzo (Final Fantasy VI)                ~6.05 s
 *  (+0.45 s director prelude; real time ≈ +0.45 s for the hit-stops and the eruption's slow motion)
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Kefka's grammar is the jester's: a sermon on the end of the world told by a clown. Apocalypse beats and gags
 *  alternate without warning, the framing is never level for long, every big moment is answered by a laugh.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  LOW, LOOKING UP (crane up) · KEFKA'S TOWER. The vault goes black and violet. Behind the table the
 *                abyss coughs up junk: 120 chunks (rusted blocks, planks, girders, every seam glowing red / yellow /
 *                green / purple) spiral up in a three-strand braid and lock into a crooked, twisting tower — the
 *                junk-heap tower of the World of Ruin. Low clanks, sparks off the seams.
 *                Caption (Kefka's nihilist sermon): «Vita… sogni… speranza… Da dove vengono? E dove vanno?»
 *                SFX: mythic_rumble, vfx_mech, card_place clanks.
 *  S2 1.00–1.58  CLOSE, slightly below, dutch · THE EYE. On the tower's top an EYE opens: a 16-bit sprite stutter, a
 *                half-blink, then wide — bloodshot sclera, a swirling yellow→red iris, a goat-slit pupil, a starburst
 *                collar of jester spikes. The pupil darts madly around the vault, then stares into the lens and
 *                charges (motes sucked in, the pupil narrows to a needle). SFX: vfx_glitch, mythic_portal, mythic_charge.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.58–2.56  GOD'S-EYE, high and wide, rolling with each blast · LIGHT OF JUDGMENT. The signature spell of the
 *                god of magic, the one that burns towns off the world map: the eye fires a beam that scorches a
 *                burning line straight across the table, a wall of light rising behind its head; then faster and
 *                faster three more lines (yellow, green, purple) crisscross the table in a skewed hashtag around the
 *                pedestal. Cards in their slots hop as the fire runs under them. SFX: mythic_laser + vfx_flame ×4.
 *  S4 2.56–3.42  LOW WIDE from P2's corner, the walls of light in the foreground · GOD KEFKA. The eye is gone: in its
 *                place KEFKA HIMSELF towers over his tower — a spectral NEGATIVE of the portrait (the white page goes
 *                black, the ink burns as light), and three pairs of feathered wings of light unfurl behind him
 *                (the six-winged god of the final battle). Fighting-game CUT-IN on the face, the painted grin,
 *                «裁きの光» (sabaki no hikari). Caption: «Cose senza senso… Le distruggerò tutte!»
 *                SFX: mythic_wings, rarity_epic, card_whoosh.
 *  S5 3.42–4.22  LOW FRONTAL, blown back, dutch · THE ERUPTION. Inhale (room black, the walls sag, the god flares) →
 *                signature SFX: every wall blasts white-hot to full height and bursts into sparks and mocking
 *                confetti, hit-stop, SPEED RAMP 0.3× while every card on the table is flung into the air; the god
 *                shudders with laughter and tears apart (glitch), his wings burn to cinders, the tower giggles and
 *                rains back into the abyss. «HEE HEE HEE!» bounces at the lens, word by word, in wonky clown
 *                lettering. A jester-red panel wipes the stage.
 *
 *  III · HERO FRAME
 *  S6 4.22–6.05  LOW HERO → mythic pose · JACK-IN-THE-BOX. The punchline: the slab springs out of the pedestal on a
 *                striped red / yellow jester spring, spinning a full turn, squash & stretch, confetti cannons either
 *                side, the laugh bouncing around it; the spring snaps back, the slab takes a jester's bow — TA-DA:
 *                heroFrame + title at 4.80. The camera rises to the mythic pose; settle 5.80 → 6.00.
 *
 *  Source nods: Light of Judgment (裁きの光) burning lines across the land · Kefka's junk-heap tower · the laugh ·
 *  the «life, dreams, hope» sermon and «I'll destroy them all» · the six-winged God Kefka of the final battle ·
 *  the jester's red / yellow / green / purple motley · the 16-bit sprite stutter.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V3 = readonly [number, number, number];

/* ── palette (red / yellow come from the roster record) ──────────────────── */
const GREEN = '#3FBF4A';
const PURPLE = '#8E2BD9';
const HOT = '#FFF3D8';
const INK = '#1C0828';
const SCLERA = '#F4F0C6';
const VEIN = '#E0162E';
const PUPIL = '#16051F';
const JUNK = '#3B3631';
const SMOKE = '#2C1A33';
const SMOKE2 = '#4B2E40';
const KEY_VIOLET = '#9A5BFF';
const WHITE = '#FFFFFF';

/* ── camera (one pair of poses per shot: cut to A, drift to B) ────────────── */
/** S1 · low, looking up: the tower rises out of the dark beyond the table edge; the camera cranes up with it. */
const RISE_A: CameraPose = { position: [1.05, 0.8, 2.3], target: [0.1, 1.6, -6.2], fov: 50 };
const RISE_B: CameraPose = { position: [0.7, 0.62, 1.45], target: [0.15, 2.55, -6.3], fov: 48 };
/** S2 · close on the eye, a little below it. */
const EYE_A: CameraPose = { position: [1.25, 3.05, -1.7], target: [0.3, 3.78, -6.3], fov: 42 };
const EYE_B: CameraPose = { position: [0.95, 3.2, -2.35], target: [0.3, 3.8, -6.3], fov: 40 };
/** S3 · god's-eye view of the whole table, the eye high in frame. */
const JUDGE_A: CameraPose = { position: [0, 4.4, 7.6], target: [0, 1.2, -1.8], fov: 54 };
const JUDGE_B: CameraPose = { position: [0.35, 4.85, 7.05], target: [0, 1.05, -1.7], fov: 52 };
/** S4 · low and wide from P2's corner: the walls of light in front, the god over his tower behind. */
const GOD_A: CameraPose = { position: [3.4, 1.1, 4.0], target: [0.3, 4.05, -6.0], fov: 52 };
const GOD_B: CameraPose = { position: [2.8, 1.0, 3.3], target: [0.3, 4.3, -6.2], fov: 50 };
/** S5 · low over P1's row, looking across the pedestal at the god: the cards in front get flung up. */
const ERUPT_A: CameraPose = { position: [-5.3, 1.45, 3.5], target: [0.3, 2.3, -3.4], fov: 52 };
const ERUPT_B: CameraPose = { position: [-6.1, 1.75, 4.3], target: [0.3, 2.5, -3.4], fov: 56 };
/** S6 · low hero angle on the pedestal (then a move to the director's mythic pose). */
const HERO_A: CameraPose = SHOT.hero({ yaw: 9, pitch: -7, dist: 3.95, fov: 46 });
const HERO_B: CameraPose = SHOT.hero({ yaw: 4, pitch: -9, dist: 3.6, fov: 45 });

/* ── beats (timeline seconds; the director adds its prelude before 0) ──────── */
const T_S2 = 1.0;
const T_EYE = 1.06;
const T_CHARGE = 1.42;
const T_S3 = 1.58;
const T_S4 = 2.56;
const T_WINGS = 2.64;
const T_CAP2 = 2.66;
const T_CUTIN = 2.74;
const T_S5 = 3.42;
const T_ERUPT = 3.5;
const T_WIPE = 4.06;
const T_S6 = 4.22;
const T_POP = 4.3;
const T_DROP = 4.46;
const T_SPRING = 4.56;
const T_BOW = 4.62;
const T_HERO = 4.8;
const T_MYTHIC = 4.98;
const T_SETTLE = 5.8;
const END = 6.05;

/* ── God Kefka: the spectral negative + six wings of light ─────────────────── */
const APP_AT: V3 = [0.3, 4.55, -6.9];
const APP_H = 6.4;

/* ── the junk tower ──────────────────────────────────────────────────────── */
const TOWER_N = 120;
const TOWER_X = 0.1;
const TOWER_Z = -6.4;
const TOWER_Y0 = -3.4;
const TOWER_Y1 = 3.15;
/** Block, plank, girder, shard, cube, beam (unit proportions). */
const SHAPES: readonly V3[] = [
  [1, 0.8, 0.9],
  [1.7, 0.22, 0.62],
  [0.26, 1.6, 0.26],
  [0.8, 0.8, 0.14],
  [0.68, 0.68, 0.68],
  [1.2, 0.4, 0.4],
];

/* ── the eye ─────────────────────────────────────────────────────────────── */
const EYE: V3 = [0.3, 3.85, -6.3];
const EYE_SIZE = 3.6;
const EYE_HALF = EYE_SIZE / 2;
/** Almond half-width / half-height and iris radius, in plane units (q ∈ [-1, 1]). */
const EYE_AW = 0.6;
const EYE_AH = 0.3;
const EYE_IR = 0.25;
const HALO_N = 16;

/* ── the lines of judgment ───────────────────────────────────────────────── */
interface LineSpec {
  /** Direction of the line's normal in the table plane (degrees from +x towards +z). */
  normalDeg: number;
  /** Distance of the line from the pedestal centre. */
  offset: number;
  /** Rough sweep direction (x, z): the beam runs this way. */
  hint: readonly [number, number];
  pal: number;
  t0: number;
  dur: number;
  rate: number;
  dutch: number;
}
/** A skewed hashtag around the pedestal, drawn faster and faster. */
const LINE_SPECS: readonly LineSpec[] = [
  { normalDeg: 82, offset: 2.0, hint: [1, 0], pal: 0, t0: 1.66, dur: 0.28, rate: 0.95, dutch: 0.045 },
  { normalDeg: 12, offset: 1.75, hint: [0, -1], pal: 1, t0: 1.98, dur: 0.18, rate: 1.08, dutch: -0.05 },
  { normalDeg: 168, offset: 1.75, hint: [0, 1], pal: 2, t0: 2.2, dur: 0.12, rate: 1.2, dutch: 0.055 },
  { normalDeg: 265, offset: 1.85, hint: [-1, 0], pal: 3, t0: 2.35, dur: 0.1, rate: 1.32, dutch: -0.04 },
];
const LINE_Y = 0.056;
const SCORCH_W = 0.55;
const WALL_H = 4.0;
/** Wall height (fraction of WALL_H) while the lines are being drawn; the eruption takes it to 1. */
const WALL_RISE = 0.55;
const LX: readonly [number, number] = [-8.0, 8.0];
const LZ: readonly [number, number] = [-3.3, 2.8];
const BEAM_W = 0.16;

/* ── laughter ────────────────────────────────────────────────────────────── */
const ATLAS_W = 1024;
const ATLAS_H = 512;
const CELL_W = 512;
const CELL_H = 256;
const SPR_W = 1.1;
const LAUGH: readonly { text: string; fill: number; edge: number }[] = [
  { text: 'HEE', fill: 0, edge: 1 },
  { text: 'HEE', fill: 2, edge: 3 },
  { text: 'HEE!', fill: 1, edge: 0 },
];
const LETTER_ROT = [-0.17, 0.11, -0.07, 0.15] as const;
const LETTER_DY = [10, -12, 6, -4] as const;
const FONT = (px: number): string => `800 ${px}px Syne, Oswald, "Arial Black", Impact, sans-serif`;
/** Where «HEE HEE HEE!» first bounces in: between the lens and the eruption (shot 5). */
const LAUGH_WIDE: V3 = [-2.75, 2.35, 0.35];

/* ── shared temporaries (per-frame hooks never allocate) ─────────────────── */
const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const HIDDEN = new THREE.Matrix4().makeScale(1e-4, 1e-4, 1e-4).setPosition(0, -40, 0);
const UPV = new THREE.Vector3(0, 1, 0);

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const clamp01 = (v: number): number => clamp(v, 0, 1);
/** easeOutBack with a small overshoot (junk thunks into its slot). */
const backOut = (p: number): number => {
  const c1 = 1.4;
  const x = p - 1;
  return 1 + (c1 + 1) * x * x * x + c1 * x * x;
};

/* ═══════════════════════════════════════════════════════════════════════════
   The tower of junk: one instanced box, lit, every seam glowing a jester colour.
   ═══════════════════════════════════════════════════════════════════════════ */
interface Chunk {
  cx: number;
  cz: number;
  y: number;
  r: number;
  th: number;
  w: number;
  h: number;
  d: number;
  rx: number;
  ry: number;
  rz: number;
  sx: number;
  sy: number;
  sz: number;
  fx: number;
  fy: number;
  fz: number;
  drop: number;
  swirl: number;
  delay: number;
  fallK: number;
  fallDelay: number;
  out: number;
}

interface Tower {
  mesh: THREE.InstancedMesh;
  st: { build: number; collapse: number; laugh: number; twist: number };
  glow: FU;
  update(dt: number, t: number): void;
}

function makeTower(fx: FxScope, clock: FU, pal: readonly string[]): Tower {
  const chunks: Chunk[] = [];
  const info = new Float32Array(TOWER_N * 4);
  const c = new THREE.Color();
  const sym = (k: number): number => (Math.random() - 0.5) * k;
  for (let i = 0; i < TOWER_N; i++) {
    const hgt = Math.min(1, (i + Math.random() * 0.9) / TOWER_N);
    const strand = i % 3;
    const size = 0.58 - 0.32 * hgt;
    const shape = SHAPES[(i * 7 + strand) % SHAPES.length]!;
    const jit = 0.75 + Math.random() * 0.5;
    chunks.push({
      // a crooked spine that bends one way, then the other, and ends under the eye
      cx: TOWER_X + 0.55 * Math.sin(hgt * Math.PI * 1.15) * (1 - hgt) + (EYE[0] - TOWER_X) * hgt,
      cz: TOWER_Z + (EYE[2] - 0.12 - TOWER_Z) * hgt,
      y: TOWER_Y0 + hgt * (TOWER_Y1 - TOWER_Y0),
      r: 0.32 + 1.55 * Math.pow(1 - hgt, 1.35) + sym(0.3),
      th: hgt * 2.6 * Math.PI * 2 + (strand * Math.PI * 2) / 3 + sym(0.5),
      w: shape[0] * size * jit,
      h: shape[1] * size * jit,
      d: shape[2] * size * jit,
      rx: sym(Math.PI * 2),
      ry: sym(Math.PI * 2),
      rz: sym(Math.PI * 2),
      sx: sym(9),
      sy: sym(9),
      sz: sym(9),
      fx: sym(7),
      fy: sym(7),
      fz: sym(7),
      drop: 3.2 + Math.random() * 1.6,
      swirl: 2.2 + Math.random() * 1.4,
      delay: hgt * 0.56,
      fallK: 0.85 + Math.random() * 0.4,
      fallDelay: (1 - hgt) * 0.35,
      out: 0.8 + Math.random() * 1.6,
    });
    c.set(pal[(i * 3 + strand) % pal.length]!);
    info[i * 4] = c.r;
    info[i * 4 + 1] = c.g;
    info[i * 4 + 2] = c.b;
    info[i * 4 + 3] = Math.random();
  }

  const attr = new THREE.InstancedBufferAttribute(info, 4);
  const C = instancedBufferAttribute<'vec4'>(attr, 'vec4');
  const glow = uniform(0);
  const cJunk = uniform(new THREE.Color(JUNK));
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.78, metalness: 0.35 }));
  const seam = max(abs(uv().x.sub(0.5)), abs(uv().y.sub(0.5))).mul(2.0);
  const edge = smoothstep(0.8, 0.97, seam);
  const cr = mx_noise_float(positionLocal.mul(7.0).add(C.w.mul(19.0)));
  const crack = smoothstep(0.07, 0.0, abs(cr)).mul(0.7);
  const flick = sin(clock.mul(9.0).add(C.w.mul(40.0))).mul(0.2).add(0.8);
  mat.colorNode = cJunk.mul(C.w.mul(0.6).add(0.55));
  mat.emissiveNode = C.xyz.mul(edge.add(crack)).mul(flick).mul(glow);

  const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), mat, TOWER_N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  fx.add(mesh);

  const st = { build: 0, collapse: 0, laugh: 0, twist: 0 };
  const update = (dt: number, t: number): void => {
    st.twist += dt * (0.45 + st.laugh * 1.6);
    for (let i = 0; i < TOWER_N; i++) {
      const k = chunks[i]!;
      const p = clamp01((st.build - k.delay) / 0.42);
      const fall = Math.max(0, st.collapse * k.fallK * 1.35 - k.fallDelay);
      if (p <= 0 || fall > 1.15) {
        mesh.setMatrixAt(i, HIDDEN);
        continue;
      }
      const q = 1 - backOut(p);
      const jig = st.laugh * Math.sin(t * 37 + i * 1.93);
      const th = k.th + st.twist - q * k.swirl + jig * 0.04;
      const r = k.r + q * 2.6 + fall * k.out;
      _p.set(k.cx + Math.cos(th) * r, k.y - q * k.drop - fall * fall * 6.5 + jig * 0.05, k.cz + Math.sin(th) * r);
      _e.set(k.rx + q * k.sx + fall * k.fx, k.ry + q * k.sy + fall * k.fy, k.rz + q * k.sz + fall * k.fz);
      _q.setFromEuler(_e);
      _s.set(k.w, k.h, k.d);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(i, _m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  update(0, 0);
  return { mesh, st, glow, update };
}

/* ═══════════════════════════════════════════════════════════════════════════
   The eye in the sky: almond lids, bloodshot sclera, swirling iris, slit pupil,
   a starburst collar of jester spikes. Billboarded every frame.
   ═══════════════════════════════════════════════════════════════════════════ */
interface Eye {
  mesh: THREE.Mesh;
  open: FU;
  lookX: FU;
  lookY: FU;
  pupilW: FU;
  inten: FU;
  halo: FU;
  flare: FU;
  fade: FU;
}

function makeEye(fx: FxScope, clock: FU, pal: readonly string[]): Eye {
  const open = uniform(0);
  const lookX = uniform(0);
  const lookY = uniform(0);
  const pupilW = uniform(0.085);
  const inten = uniform(1.5);
  const halo = uniform(0);
  const flare = uniform(0);
  const fade = uniform(0);
  const cSclera = uniform(new THREE.Color(SCLERA));
  const cVein = uniform(new THREE.Color(VEIN));
  const cIrisIn = uniform(new THREE.Color(pal[1]!));
  const cIrisOut = uniform(new THREE.Color(pal[0]!));
  const cPupil = uniform(new THREE.Color(PUPIL));
  const cRim = uniform(new THREE.Color(pal[3]!));
  const cHot = uniform(new THREE.Color(HOT));
  const cH = [0, 1, 2, 3].map((i) => uniform(new THREE.Color(pal[i]!)));

  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );
  const q = uv().sub(0.5).mul(2.0);
  // lids: a crooked almond (the lower lid a little flatter)
  const xn = q.x.div(EYE_AW);
  const prof = float(1).sub(xn.mul(xn)).max(0.0).pow(0.7);
  const yy = q.y.sub(q.x.mul(0.07));
  const lidU = prof.mul(EYE_AH).mul(open);
  const lidL = prof.mul(EYE_AH * 0.8).mul(open);
  const inside = smoothstep(lidU, lidU.sub(0.022), yy).mul(smoothstep(lidL.negate(), lidL.negate().add(0.022), yy));
  const inX = step(abs(xn), 1.0);
  // the lid line glows (a closed eye is a single burning slit)
  const rim = smoothstep(0.032, 0.0, abs(yy.sub(lidU)))
    .add(smoothstep(0.026, 0.0, abs(yy.add(lidL))).mul(0.65))
    .mul(inX)
    .mul(prof.pow(0.3));
  // bloodshot sclera
  const er = length(q.div(vec2(EYE_AW, EYE_AH)));
  const vn = mx_noise_float(vec3(q.mul(6.0), 3.1));
  const vein = smoothstep(0.05, 0.0, abs(vn)).mul(smoothstep(0.3, 0.95, er));
  // swirling iris + goat-slit pupil, following the prey
  const d = q.sub(vec2(lookX, lookY));
  const ir = length(d);
  const irisM = smoothstep(EYE_IR, EYE_IR - 0.016, ir);
  const ang = atan(d.y, d.x);
  const swirl = sin(ang.mul(9.0).add(ir.mul(36.0)).sub(clock.mul(7.0))).mul(0.5).add(0.5);
  const irisBase = mix(cIrisIn, cIrisOut, smoothstep(0.03, EYE_IR, ir));
  const limbus = smoothstep(EYE_IR - 0.07, EYE_IR, ir);
  const irisCol = irisBase.mul(float(1).sub(swirl.mul(0.42))).mul(float(1).sub(limbus.mul(0.6)));
  const pd = length(vec2(d.x.div(pupilW), d.y.div(0.2)));
  const pupil = smoothstep(1.0, 0.8, pd);
  const glint = smoothstep(0.034, 0.0, length(d.sub(vec2(-0.075, 0.085))));
  const flareM = smoothstep(0.32, 0.0, ir).pow(1.6).mul(flare);
  const scl = mix(cSclera, cVein, vein.mul(0.85));
  const eyeCol = mix(mix(scl, irisCol, irisM), cPupil, pupil.mul(irisM)).add(cHot.mul(glint.mul(irisM).mul(1.4).add(flareM.mul(2.6))));
  // the jester collar: 16 spikes in red / yellow / green / purple, slowly turning
  const a01 = fract(atan(q.y, q.x).div(Math.PI * 2).add(clock.mul(0.06)));
  const segF = a01.mul(HALO_N);
  const seg = floor(segF);
  const tri = float(1).sub(abs(fract(segF).sub(0.5)).mul(2.0));
  const tip = float(1.13).add(tri.pow(1.7).mul(0.6).mul(halo));
  const spikes = smoothstep(1.09, 1.14, er).mul(smoothstep(tip, tip.sub(0.06), er)).mul(step(0.002, halo));
  const ring = smoothstep(0.03, 0.0, abs(er.sub(1.1))).mul(halo);
  const edgeFade = smoothstep(1.0, 0.9, length(q));
  const kq = mod(seg, 4.0);
  const haloCol = mix(mix(cH[0]!, cH[1]!, step(0.5, kq)), mix(cH[2]!, cH[3]!, step(2.5, kq)), step(1.5, kq));
  const haloM = spikes.add(ring.mul(0.7)).mul(edgeFade);
  mat.colorNode = eyeCol.mul(inside).add(cRim.mul(rim.mul(1.6))).add(haloCol.mul(haloM)).mul(inten);
  mat.opacityNode = inside.add(rim).add(haloM).min(1.0).mul(fade);

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(EYE_SIZE, EYE_SIZE), mat);
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, open, lookX, lookY, pupilW, inten, halo, flare, fade };
}

/* ═══════════════════════════════════════════════════════════════════════════
   The beam: one open cylinder re-aimed every frame from the pupil to the scorch head.
   ═══════════════════════════════════════════════════════════════════════════ */
interface Beam {
  mesh: THREE.Mesh;
  col: CU;
  len: FU;
}

function makeBeam(fx: FxScope, clock: FU): Beam {
  const col = uniform(new THREE.Color(HOT));
  const cWhite = uniform(new THREE.Color(WHITE));
  const inten = uniform(3.2);
  const len = uniform(10);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const f = abs(dot(normalView, positionViewDirection));
  const flick = mx_noise_float(vec3(uv().x.mul(6.0), uv().y.mul(len).sub(clock.mul(24.0)), 0.4)).mul(0.3).add(0.85);
  const sheath = f.pow(1.3);
  const core = f.pow(6.0);
  mat.colorNode = col.mul(sheath).add(cWhite.mul(core.mul(1.5))).mul(inten);
  mat.opacityNode = sheath.mul(flick).min(1.0);
  const geo = new THREE.CylinderGeometry(1, 1, 1, 20, 1, true);
  geo.translate(0, 0.5, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  mesh.scale.set(1e-4, 1e-4, 1e-4);
  fx.add(mesh);
  return { mesh, col, len };
}

/* ═══════════════════════════════════════════════════════════════════════════
   Lines of judgment: burning scorch strips on the table + walls of light standing on them.
   One instanced mesh each; per-line state lives in instanced attributes.
   ═══════════════════════════════════════════════════════════════════════════ */
interface Line {
  from: THREE.Vector3;
  to: THREE.Vector3;
  mid: THREE.Vector3;
  ux: number;
  uz: number;
  len: number;
  color: string;
  t0: number;
  dur: number;
  rate: number;
  dutch: number;
}

interface LineState {
  reveal: number;
  heat: number;
  rise: number;
  wall: number;
}

interface LineField {
  lines: Line[];
  st: LineState[];
  scorch: THREE.InstancedMesh;
  walls: THREE.InstancedMesh;
  update(): void;
}

/** A line tangent-ish to a circle around the pedestal, clipped to the table top. */
function buildLine(spec: LineSpec, color: string): Line {
  const a = (spec.normalDeg * Math.PI) / 180;
  const nx = Math.cos(a);
  const nz = Math.sin(a);
  const px = PEDESTAL.x + nx * spec.offset;
  const pz = PEDESTAL.z + nz * spec.offset;
  let ux = -nz;
  let uz = nx;
  if (ux * spec.hint[0] + uz * spec.hint[1] < 0) {
    ux = -ux;
    uz = -uz;
  }
  let s0 = -Infinity;
  let s1 = Infinity;
  const clip = (p: number, dd: number, lo: number, hi: number): void => {
    if (Math.abs(dd) < 1e-6) return;
    const a1 = (lo - p) / dd;
    const a2 = (hi - p) / dd;
    s0 = Math.max(s0, Math.min(a1, a2));
    s1 = Math.min(s1, Math.max(a1, a2));
  };
  clip(px, ux, LX[0], LX[1]);
  clip(pz, uz, LZ[0], LZ[1]);
  const from = new THREE.Vector3(px + ux * s0, LINE_Y, pz + uz * s0);
  const to = new THREE.Vector3(px + ux * s1, LINE_Y, pz + uz * s1);
  return {
    from,
    to,
    mid: from.clone().add(to).multiplyScalar(0.5),
    ux,
    uz,
    len: from.distanceTo(to),
    color,
    t0: spec.t0,
    dur: spec.dur,
    rate: spec.rate,
    dutch: spec.dutch,
  };
}

function makeLines(fx: FxScope, clock: FU, pal: readonly string[]): LineField {
  const lines = LINE_SPECS.map((s) => buildLine(s, pal[s.pal]!));
  const n = lines.length;
  const st: LineState[] = lines.map(() => ({ reveal: 0, heat: 0, rise: 0, wall: 0 }));
  const dyn = new Float32Array(n * 4);
  const stat = new Float32Array(n * 4);
  const c = new THREE.Color();
  lines.forEach((l, i) => {
    c.set(l.color);
    stat[i * 4] = c.r;
    stat[i * 4 + 1] = c.g;
    stat[i * 4 + 2] = c.b;
    stat[i * 4 + 3] = l.len;
  });
  // one attribute object per material (both read the same arrays)
  const dynS = new THREE.InstancedBufferAttribute(dyn, 4);
  const dynW = new THREE.InstancedBufferAttribute(dyn, 4);
  dynS.setUsage(THREE.DynamicDrawUsage);
  dynW.setUsage(THREE.DynamicDrawUsage);
  const S = instancedBufferAttribute<'vec4'>(dynS, 'vec4');
  const SB = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(stat, 4), 'vec4');
  const W = instancedBufferAttribute<'vec4'>(dynW, 'vec4');
  const WB = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(stat, 4), 'vec4');
  const cHotS = uniform(new THREE.Color(HOT));
  const cHotW = uniform(new THREE.Color(HOT));
  const sInten = uniform(1.4);
  const wInten = uniform(1.5);
  const additive = (): THREE.MeshBasicNodeMaterial =>
    fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );

  /* scorch: a white-hot core in a burning fringe of the line's colour, embers, a hotter head */
  const scorchMat = additive();
  {
    const u = uv().x;
    const v = uv().y;
    const revealN = S.x;
    const heat = S.y;
    const lenN = SB.w;
    const across = abs(v.sub(0.5)).mul(2.0);
    const behind = smoothstep(revealN.add(0.001), revealN.sub(0.004), u);
    const ago = revealN.sub(u).mul(lenN).max(0.0);
    const front = smoothstep(0.9, 0.0, ago).mul(behind);
    const nz = mx_noise_float(vec3(u.mul(lenN).mul(2.2), v.mul(3.0), clock.mul(3.0).add(lenN)));
    const core = smoothstep(nz.mul(0.07).add(0.2), 0.0, across);
    const glowN = smoothstep(1.0, 0.0, across).pow(2.2).mul(nz.mul(0.35).add(0.65));
    const emb = smoothstep(0.4, 0.75, mx_noise_float(vec3(u.mul(lenN).mul(7.0), v.mul(5.0), clock.mul(5.0)))).mul(smoothstep(0.95, 0.3, across));
    const ends = smoothstep(0.0, 0.01, u).mul(smoothstep(1.0, 0.99, u));
    scorchMat.colorNode = SB.xyz.mul(glowN.add(emb.mul(0.9))).add(cHotS.mul(core.add(front.mul(0.9)))).mul(heat).mul(sInten);
    scorchMat.opacityNode = core.add(glowN.mul(0.85)).add(emb).add(front.mul(0.6)).mul(behind).mul(ends).mul(heat.min(1.0)).min(1.0);
  }

  /* wall of light: rises behind the beam's head, streaks climbing, a bright crest and a hot foot */
  const wallMat = additive();
  {
    const u = uv().x;
    const hgt = uv().y;
    const revealN = W.x;
    const rise = W.z;
    const wall = W.w;
    const lenN = WB.w;
    const behind = smoothstep(revealN.add(0.001), revealN.sub(0.004), u);
    const ago = revealN.sub(u).mul(lenN).max(0.0);
    const ramp = smoothstep(0.0, 1.3, ago);
    const top = rise.mul(ramp.mul(0.85).add(0.15));
    const live = step(0.002, top);
    const below = smoothstep(top, top.sub(0.12), hgt);
    const crest = smoothstep(0.035, 0.0, abs(hgt.sub(top)));
    const n1 = mx_noise_float(vec3(u.mul(lenN).mul(1.6), hgt.mul(3.6).sub(clock.mul(5.5)), lenN.mul(0.37)));
    const n2 = mx_noise_float(vec3(u.mul(lenN).mul(4.8), hgt.mul(8.0).sub(clock.mul(9.0)), 4.1));
    const streak = smoothstep(-0.15, 0.75, n1.mul(0.7).add(n2.mul(0.4)));
    const base = smoothstep(0.22, 0.0, hgt);
    const fadeUp = float(1).sub(hgt.div(top.max(0.001))).max(0.0).pow(0.55);
    const front = smoothstep(0.8, 0.0, ago).mul(behind);
    const ends = smoothstep(0.0, 0.012, u).mul(smoothstep(1.0, 0.988, u));
    const body = below.mul(streak.mul(0.7).add(0.3)).mul(fadeUp.mul(0.8).add(0.2));
    const alpha = body.add(crest.mul(0.9)).add(base.mul(0.6)).mul(live).mul(behind).mul(ends);
    wallMat.colorNode = WB.xyz.mul(body.add(crest.mul(0.5))).add(cHotW.mul(base.mul(0.8).add(crest).add(front.mul(0.7)))).mul(wall).mul(wInten);
    wallMat.opacityNode = alpha.mul(wall.min(1.0)).min(1.0);
  }

  const scorchGeo = new THREE.PlaneGeometry(1, 1);
  scorchGeo.rotateX(-Math.PI / 2);
  const wallGeo = new THREE.PlaneGeometry(1, 1);
  wallGeo.translate(0, 0.5, 0);
  const scorch = new THREE.InstancedMesh(scorchGeo, scorchMat, n);
  const walls = new THREE.InstancedMesh(wallGeo, wallMat, n);
  lines.forEach((l, i) => {
    _q.setFromAxisAngle(UPV, Math.atan2(-l.uz, l.ux));
    _s.set(l.len, 1, SCORCH_W);
    _m.compose(l.mid, _q, _s);
    scorch.setMatrixAt(i, _m);
    _p.set(l.mid.x, LINE_Y - 0.01, l.mid.z);
    _s.set(l.len, WALL_H, 1);
    _m.compose(_p, _q, _s);
    walls.setMatrixAt(i, _m);
  });
  scorch.instanceMatrix.needsUpdate = true;
  walls.instanceMatrix.needsUpdate = true;
  scorch.renderOrder = 16;
  walls.renderOrder = 22;
  scorch.frustumCulled = false;
  walls.frustumCulled = false;
  fx.add(scorch);
  fx.add(walls);

  const update = (): void => {
    for (let i = 0; i < n; i++) {
      const s = st[i]!;
      dyn[i * 4] = s.reveal;
      dyn[i * 4 + 1] = s.heat;
      dyn[i * 4 + 2] = s.rise;
      dyn[i * 4 + 3] = s.wall;
    }
    dynS.needsUpdate = true;
    dynW.needsUpdate = true;
  };
  return { lines, st, scorch, walls, update };
}

/* ═══════════════════════════════════════════════════════════════════════════
   «HEE HEE HEE!»: wonky clown lettering in a 2×2 atlas, three word sprites in a billboard rig.
   ═══════════════════════════════════════════════════════════════════════════ */
interface Laugh {
  rig: THREE.Group;
  words: THREE.Mesh[];
}

function drawLaughAtlas(canvas: HTMLCanvasElement, pal: readonly string[]): void {
  const g = canvas.getContext('2d');
  if (!g) return;
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, ATLAS_W, ATLAS_H);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  LAUGH.forEach((w, i) => {
    const cx0 = (i % 2) * CELL_W;
    const cy0 = Math.floor(i / 2) * CELL_H;
    const letters = [...w.text];
    let size = 170;
    g.font = FONT(size);
    let widths = letters.map((ch) => g.measureText(ch).width);
    let total = widths.reduce((s, x) => s + x, 0) + size * 0.02 * (letters.length - 1);
    const maxW = CELL_W * 0.78;
    if (total > maxW) {
      size = Math.floor((size * maxW) / total);
      g.font = FONT(size);
      widths = letters.map((ch) => g.measureText(ch).width);
      total = widths.reduce((s, x) => s + x, 0) + size * 0.02 * (letters.length - 1);
    }
    const gap = size * 0.02;
    const fill = pal[w.fill]!;
    const edge = pal[w.edge]!;
    const cy = cy0 + CELL_H / 2 + size * 0.04;
    let x = cx0 + CELL_W / 2 - total / 2;
    letters.forEach((ch, j) => {
      const wj = widths[j]!;
      g.save();
      g.translate(x + wj / 2, cy + LETTER_DY[j % 4]!);
      g.rotate(LETTER_ROT[j % 4]!);
      // jester double keyline: a fat outer stroke in the partner colour, then ink, then the face
      g.strokeStyle = edge;
      g.lineWidth = size * 0.36;
      g.strokeText(ch, 0, 0);
      g.strokeStyle = INK;
      g.lineWidth = size * 0.2;
      g.strokeText(ch, 0, 0);
      const grad = g.createLinearGradient(0, -size * 0.45, 0, size * 0.45);
      grad.addColorStop(0, mixHex(fill, WHITE, 0.42));
      grad.addColorStop(0.55, fill);
      grad.addColorStop(1, mixHex(fill, INK, 0.3));
      g.fillStyle = grad;
      g.fillText(ch, 0, 0);
      g.restore();
      x += wj + gap;
    });
  });
}

function makeLaugh(fx: FxScope, pal: readonly string[]): Laugh {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  drawLaughAtlas(canvas, pal);
  const tex = fx.track(new THREE.CanvasTexture(canvas));
  tex.colorSpace = THREE.SRGBColorSpace;
  if (typeof document !== 'undefined' && document.fonts && !document.fonts.check(FONT(120), 'HEE!')) {
    void document.fonts
      .load(FONT(120), 'HEE!')
      .then(() => {
        if (fx.isDisposed) return;
        drawLaughAtlas(canvas, pal);
        tex.needsUpdate = true;
      })
      .catch(() => undefined);
  }
  const inten = uniform(1.18);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.NormalBlending,
    }),
  );
  const sample = texture(tex, uv());
  mat.colorNode = sample.rgb.mul(inten);
  mat.opacityNode = sample.a;

  const rig = fx.add(new THREE.Group());
  const words = LAUGH.map((_w, i) => {
    const geo = new THREE.PlaneGeometry(SPR_W, (SPR_W * CELL_H) / CELL_W);
    const uvA = geo.attributes.uv as THREE.BufferAttribute;
    const u0 = (i % 2) * 0.5;
    const v0 = 1 - (Math.floor(i / 2) + 1) * 0.5;
    for (let k = 0; k < uvA.count; k++) uvA.setXY(k, u0 + uvA.getX(k) * 0.5, v0 + uvA.getY(k) * 0.5);
    const m = new THREE.Mesh(geo, mat);
    m.renderOrder = 40;
    m.frustumCulled = false;
    m.scale.set(1e-4, 1e-4, 1);
    rig.add(m);
    return m;
  });
  return { rig, words };
}

/* ═══════════════════════════════════════════════════════════════════════════
   The jack-in-the-box spring: a red / yellow striped coil from the pedestal to the slab.
   ═══════════════════════════════════════════════════════════════════════════ */
class SpringCoil extends THREE.Curve<THREE.Vector3> {
  private readonly radius: number;
  private readonly turns: number;

  constructor(radius: number, turns: number) {
    super();
    this.radius = radius;
    this.turns = turns;
  }

  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const a = t * this.turns * Math.PI * 2;
    return target.set(Math.cos(a) * this.radius, t, Math.sin(a) * this.radius);
  }
}

function makeSpring(fx: FxScope, red: string, yellow: string): THREE.Mesh {
  const geo = new THREE.TubeGeometry(new SpringCoil(0.17, 6.5), 220, 0.024, 6, false);
  const cA = uniform(new THREE.Color(red));
  const cB = uniform(new THREE.Color(yellow));
  const glow = uniform(0.55);
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.38, metalness: 0.45 }));
  const stripe = step(0.5, fract(uv().x.mul(26.0)));
  const paint = mix(cA, cB, stripe);
  mat.colorNode = paint;
  mat.emissiveNode = paint.mul(glow);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.scale.set(1, 1e-4, 1);
  fx.add(mesh);
  return mesh;
}

/* ═══════════════════════════════════════════════════════════════════════════
   Six wings of light (three pairs of feathered fans) unfurling behind the giant figure.
   One instanced quad per feather, laid out every frame in the camera plane around the figure's back.
   ═══════════════════════════════════════════════════════════════════════════ */
interface WingPair {
  /** Root, in figure-plane units from the figure's centre (x outwards, y up). */
  root: readonly [number, number];
  /** Open fan: angle of the lowest and highest feather (degrees from horizontal-outwards, + up). */
  a: readonly [number, number];
  len: readonly [number, number];
  n: number;
  delay: number;
  tip: string;
}
const WING_PAIRS: readonly WingPair[] = [
  { root: [0.85, 1.55], a: [26, 86], len: [2.6, 4.3], n: 9, delay: 0, tip: '#FFE7A6' },
  { root: [0.95, 1.1], a: [-6, 40], len: [2.0, 3.3], n: 8, delay: 0.08, tip: '#FF5FCF' },
  { root: [0.9, 0.62], a: [-58, -12], len: [1.4, 2.4], n: 7, delay: 0.16, tip: '#8E3BFF' },
];
/** Folded: every feather hangs down along the body. */
const WING_FOLD = (-100 * Math.PI) / 180;
/** Horizontal offset of the wing roots from the figure's centre (the painted body sits a little right). */
const WING_DX = 0.12;

interface Feather {
  side: number;
  rx: number;
  ry: number;
  angle: number;
  len: number;
  w: number;
  delay: number;
  phase: number;
}

interface Wings {
  mesh: THREE.InstancedMesh;
  st: { open: number; flap: number };
  glow: FU;
  burn: FU;
  update(t: number, center: THREE.Vector3, scale: number, right: THREE.Vector3, up: THREE.Vector3, fwd: THREE.Vector3, cq: THREE.Quaternion): void;
}

function makeWings(fx: FxScope, clock: FU): Wings {
  const feathers: Feather[] = [];
  for (const [pi, wp] of WING_PAIRS.entries()) {
    for (const side of [1, -1]) {
      for (let k = 0; k < wp.n; k++) {
        const f = k / Math.max(1, wp.n - 1);
        const len = wp.len[0] + (wp.len[1] - wp.len[0]) * f;
        feathers.push({
          side,
          rx: wp.root[0],
          ry: wp.root[1],
          angle: ((wp.a[0] + (wp.a[1] - wp.a[0]) * f) * Math.PI) / 180,
          len,
          w: 0.36 * Math.sqrt(len),
          delay: wp.delay + k * 0.018 + (side < 0 ? 0.01 : 0),
          phase: pi * 1.3 + k * 0.45,
        });
      }
    }
  }
  const N = feathers.length;
  const info = new Float32Array(N * 4);
  const col = new THREE.Color();
  let i0 = 0;
  for (const wp of WING_PAIRS) {
    col.set(wp.tip);
    for (let j = 0; j < wp.n * 2; j++, i0++) {
      info[i0 * 4] = col.r;
      info[i0 * 4 + 1] = col.g;
      info[i0 * 4 + 2] = col.b;
      info[i0 * 4 + 3] = Math.random();
    }
  }
  const C = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(info, 4), 'vec4');
  const glow = uniform(0);
  const burn = uniform(0);
  const cRoot = uniform(new THREE.Color(HOT));
  const cEmber = uniform(new THREE.Color('#FFB040'));
  const cWhite = uniform(new THREE.Color(WHITE));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  {
    const u = uv().x;
    const v = uv().y;
    const ax = abs(u.sub(0.5)).mul(2.0);
    // a pointed vane, a little frayed (barb notches), the rachis down the middle
    const fray = sin(v.mul(57.0).add(C.w.mul(30.0))).mul(0.06).add(0.94);
    const wv = sin(v.mul(Math.PI)).max(0.0).pow(0.55).mul(float(1).sub(v.mul(0.32))).mul(fray);
    const vane = smoothstep(wv, wv.sub(0.1), ax);
    const rachis = smoothstep(0.07, 0.0, ax).mul(smoothstep(1.0, 0.55, v));
    const barb = sin(v.mul(74.0).sub(ax.mul(26.0)).add(clock.mul(2.0))).mul(0.5).add(0.5);
    const rim = smoothstep(wv.sub(0.22), wv.sub(0.04), ax).mul(vane);
    // the feather burns away from a noisy front (per-feather seed staggers it)
    const n = mx_noise_float(vec3(u.mul(4.0), v.mul(7.0), C.w.mul(13.0))).mul(0.5).add(0.5);
    const front = burn.mul(1.4).sub(C.w.mul(0.3));
    const alive = smoothstep(front, front.add(0.05), n);
    const cinder = smoothstep(0.07, 0.0, abs(n.sub(front))).mul(step(0.001, burn)).mul(vane);
    const grad = mix(cRoot, C.xyz, smoothstep(0.05, 0.75, v));
    const body = grad.mul(barb.mul(0.45).add(0.55)).mul(rim.mul(1.3).add(1.0));
    mat.colorNode = body
      .mul(alive)
      .add(cWhite.mul(rachis.mul(alive).mul(0.9)))
      .add(cEmber.mul(cinder.mul(3.0)))
      .mul(glow);
    mat.opacityNode = vane
      .mul(barb.mul(0.3).add(0.5))
      .add(rachis.mul(0.5))
      .mul(alive)
      .add(cinder)
      .mul(smoothstep(0.0, 0.06, v))
      .min(1.0)
      .mul(glow.min(1.0));
  }
  const geo = new THREE.PlaneGeometry(1, 1);
  geo.translate(0, 0.5, 0);
  const mesh = new THREE.InstancedMesh(geo, mat, N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.renderOrder = -3;
  for (let i = 0; i < N; i++) mesh.setMatrixAt(i, HIDDEN);
  fx.add(mesh);

  const st = { open: 0, flap: 0 };
  const zAxis = new THREE.Vector3(0, 0, 1);
  const qz = new THREE.Quaternion();
  const update: Wings['update'] = (t, center, scale, right, up, fwd, cq) => {
    for (let i = 0; i < N; i++) {
      const f = feathers[i]!;
      const p = clamp01((st.open - f.delay) / 0.55);
      if (p <= 0) {
        mesh.setMatrixAt(i, HIDDEN);
        continue;
      }
      const e = backOut(p);
      let a = WING_FOLD + (f.angle - WING_FOLD) * e + Math.sin(t * 2.7 + f.phase) * 0.05 * st.flap;
      if (f.side < 0) a = Math.PI - a;
      _p.copy(center)
        .addScaledVector(right, (WING_DX + f.side * f.rx) * scale)
        .addScaledVector(up, f.ry * scale)
        .addScaledVector(fwd, 0.35);
      qz.setFromAxisAngle(zAxis, a - Math.PI / 2);
      _q.copy(cq).multiply(qz);
      _s.set(f.w * scale * (0.5 + 0.5 * e), f.len * scale * (0.22 + 0.78 * e), 1);
      _m.compose(_p, _q, _s);
      mesh.setMatrixAt(i, _m);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, st, glow, burn, update };
}

/* ═══════════════════════════════════════════════════════════════════════════ */

const lightOfJudgment: CinematicDef = {
  id: 'light-of-judgment',
  title: 'LUCE DEL GIUDIZIO',
  subtitle: 'Kefka Palazzo — Vita... Sogni... Speranza... Spazzatura!',
  owner: 'kefka-palazzo',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, pedestalTop, tableSlabs, rest } = ctx;
    const c = cutscene(ctx, tl);
    const rig = ctx.sm.rig;
    const RED = ctx.colors.primaryHex;
    const YEL = ctx.colors.secondaryHex;
    const PAL = [RED, YEL, GREEN, PURPLE] as const;
    const sigKey = character.vfx.sfxKey || 'mythic_explosion';
    const clock = fx.vfx.simTime;
    const P = rest.position;
    const R = rest.rotation;
    const g = slab.group;
    const b = slab.body;

    /* ── build everything up-front (materials compile during the prelude) ── */
    const tower = makeTower(fx, clock, PAL);
    const eye = makeEye(fx, clock, PAL);
    const beam = makeBeam(fx, clock);
    const field = makeLines(fx, clock, PAL);
    const laugh = makeLaugh(fx, PAL);
    const spring = makeSpring(fx, RED, YEL);
    const wings = makeWings(fx, clock);
    // God Kefka: the portrait as an engraving in violet ink on a rose-white halo (the white page becomes his sun)
    const god: Apparition = c.apparition(T_S4, {
      look: 'duotone',
      at: APP_AT,
      height: APP_H,
      colorA: '#3A0A55',
      colorB: '#FFD3F0',
      from: 'center',
      in: 0.42,
      hold: 0.66,
      out: 0.36,
      rise: 0.5,
      scaleFrom: 0.86,
      intensity: 1.0,
      feather: 1,
    });
    const eyeV = new THREE.Vector3(...EYE);
    const eyeFront = new THREE.Vector3(EYE[0], EYE[1], EYE[2] + 0.35);
    eye.mesh.position.copy(eyeV);

    /* ── live state read by the per-frame hook ─────────────────────────── */
    const beamSt = { line: -1, on: 0 };
    const eyeSt = { glitch: 0 };
    const godSt = { laugh: 0 };
    const springSt = { on: 0, retract: 0 };
    const aim = new THREE.Vector3(0, 0, 1.5);
    const impact = new THREE.Vector3();
    const laughAnchor = new THREE.Vector3(...LAUGH_WIDE);
    const springBase = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.004, pedestalTop.z);
    const tmp = new THREE.Vector3();
    let impactLight: THREE.PointLight | null = null;

    const sparkCols = field.lines.map((l) => [l.color, HOT, YEL]);
    const emberCols = field.lines.map((l) => [l.color, YEL]);
    const sparkOpts: BurstOptions = {
      count: 1,
      at: impact,
      spread: 0.06,
      velocity: { dir: [0, 1, 0], cone: 1.0, speed: [2, 6] },
      life: [0.2, 0.45],
      size: [0.022, 0.045],
      color: [RED, HOT],
      gravity: 7,
      drag: 2,
      shape: 'spark',
      stretch: 0.05,
      hot: 0.9,
      intensity: 3,
    };
    const emberOpts: BurstOptions = {
      count: 1,
      at: impact,
      spread: 0.12,
      velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.4, 1.4] },
      life: [0.4, 0.8],
      size: [0.02, 0.04],
      color: [RED, YEL],
      gravity: -1.2,
      drag: 1.2,
      shape: 'ember',
      intensity: 2.4,
    };
    const smokeOpts: BurstOptions = {
      count: 1,
      at: impact,
      spread: 0.1,
      velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
      life: [0.5, 0.9],
      size: [0.16, 0.3],
      endScale: 2.4,
      color: [SMOKE, SMOKE2],
      gravity: -0.6,
      drag: 1.5,
      shape: 'smoke',
      blend: 'alpha',
      intensity: 0.5,
    };

    /* ── per-frame: tower, eye (billboard + gaze), beam, lines, god + wings, laugh rig, spring ── */
    const _right = new THREE.Vector3();
    const _up = new THREE.Vector3();
    const _fwd = new THREE.Vector3();
    const _dir = new THREE.Vector3();
    const _o = new THREE.Vector3();
    let accSpark = 0;
    let accEmber = 0;
    let accSmoke = 0;
    fx.onUpdate((dt, t) => {
      const cq = fx.camera.quaternion;
      _right.set(1, 0, 0).applyQuaternion(cq);
      _up.set(0, 1, 0).applyQuaternion(cq);
      _fwd.set(0, 0, -1).applyQuaternion(cq);
      tower.update(dt, t);

      // the beam's head rides the line being scorched; the eye watches it
      const firing = beamSt.line >= 0 && beamSt.on > 0.002;
      if (firing) {
        const ln = field.lines[beamSt.line]!;
        impact.lerpVectors(ln.from, ln.to, field.st[beamSt.line]!.reveal);
        aim.copy(impact);
      }
      eye.mesh.quaternion.copy(cq);
      eye.mesh.position.copy(eyeV);
      if (eyeSt.glitch > 0.001) {
        // 16-bit sprite flicker: the eye teleports a few pixels at random
        eye.mesh.position.x += (Math.random() - 0.5) * 0.5 * eyeSt.glitch;
        eye.mesh.position.y += (Math.random() - 0.5) * 0.3 * eyeSt.glitch;
      }
      _dir.subVectors(aim, eyeV).normalize();
      const kL = 1 - Math.exp(-dt * 24);
      eye.lookX.value += (clamp(_dir.dot(_right) * 0.55, -0.34, 0.34) - eye.lookX.value) * kL;
      eye.lookY.value += (clamp(_dir.dot(_up) * 0.55, -0.08, 0.06) - eye.lookY.value) * kL;

      if (firing) {
        _o.copy(eyeV)
          .addScaledVector(_right, eye.lookX.value * EYE_HALF)
          .addScaledVector(_up, eye.lookY.value * EYE_HALF)
          .addScaledVector(_fwd, -0.08);
        _dir.subVectors(impact, _o);
        const len = Math.max(_dir.length(), 1e-4);
        _dir.divideScalar(len);
        beam.mesh.position.copy(_o);
        beam.mesh.quaternion.setFromUnitVectors(UPV, _dir);
        const w = BEAM_W * beamSt.on * (0.85 + 0.15 * Math.sin(t * 71));
        beam.mesh.scale.set(w, len, w);
        beam.len.value = len * 1.5;
        if (impactLight) impactLight.position.set(impact.x, 0.45, impact.z);
        accSpark += dt * 120;
        accEmber += dt * 36;
        accSmoke += dt * 20;
        let k = Math.floor(accSpark);
        if (k > 0) {
          accSpark -= k;
          sparkOpts.count = k;
          fx.burst(sparkOpts);
        }
        k = Math.floor(accEmber);
        if (k > 0) {
          accEmber -= k;
          emberOpts.count = k;
          fx.burst(emberOpts);
        }
        k = Math.floor(accSmoke);
        if (k > 0) {
          accSmoke -= k;
          smokeOpts.count = k;
          fx.burst(smokeOpts);
        }
      } else {
        beam.mesh.scale.set(1e-4, 1e-4, 1e-4);
      }
      field.update();

      // the god giggles (x only: the kit's rise tween owns y) and his wings follow his back
      god.mesh.position.x = APP_AT[0] + Math.sin(t * 43) * 0.09 * godSt.laugh;
      if (wings.st.open > 0) wings.update(t, god.mesh.position, god.mesh.scale.x, _right, _up, _fwd, cq);

      laugh.rig.position.copy(laughAnchor);
      laugh.rig.quaternion.copy(cq);

      if (springSt.on > 0) {
        const top = g.position.y - (SLAB.H / 2) * g.scale.y;
        spring.position.set(g.position.x, springBase.y, g.position.z);
        spring.scale.set(1, Math.max(1e-4, (top - springBase.y) * (1 - springSt.retract)), 1);
        spring.rotation.y = g.rotation.y * 0.6;
      } else {
        spring.scale.set(1, 1e-4, 1);
      }
    });

    /* ── jolt planner: never two overlapping jolts on one table slab ───── */
    const joltFree = tableSlabs.map(() => -1);
    const planJolt = (i: number, t: number, height: number, tilt: number, duration: number): boolean => {
      if (joltFree[i]! > t) return false;
      joltFree[i] = t + duration + 0.03;
      const s = tableSlabs[i]!;
      tl.call(() => fx.jolt(s.group, { height, tilt, duration }), [], t);
      return true;
    };
    const segDist = (x: number, z: number, l: Line): { along: number; dist: number } => {
      const rx = x - l.from.x;
      const rz = z - l.from.z;
      return { along: (rx * l.ux + rz * l.uz) / l.len, dist: Math.abs(rx * l.uz - rz * l.ux) };
    };
    const dart = (t: number, x: number, y: number, z: number, d = 0.05): void => {
      tl.to(aim, { x, y, z, duration: d, ease: 'expo.out' }, t);
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.07, exposure: 0.8, key: 0.2, duration: 0.35 });
    c.caption(0.16, {
      speaker: 'Kefka Palazzo',
      line: 'Vita… sogni… speranza… Da dove vengono? E dove vanno?',
      original: 'Life… dreams… hope…',
      cps: 40,
      hold: 0.72,
    });

    // S1 — KEFKA'S TOWER: the abyss coughs up junk; the camera cranes up with it
    c.shot(0, RISE_A, { to: RISE_B, hold: T_S2 + 0.05, ease: 'sine.inOut', roll: 0.04, rollTo: -0.02 });
    tl.call(() => {
      fx.key({ color: KEY_VIOLET, intensity: 0.4, angle: 0.24, duration: 0.35, aim: [0.3, 1.6, -6.0] });
      fx.pedestalGlow(PURPLE, 1.1, 0.3);
      fx.edgeGlow(PURPLE, 0.28, 0.4);
      fx.haze(PURPLE, 0.9, 1.5);
      fx.light([0.2, -0.4, -5.4], { color: PURPLE, intensity: 34, distance: 11, attack: 0.3, duration: 1.1 });
      fx.sfx('mythic_rumble', { volume: 0.75, rate: 0.8 });
      fx.sfx('vfx_mech', { volume: 0.4, rate: 0.7, delay: 0.16 });
      fx.shake(0.12);
    }, [], 0);
    tl.fromTo(tower.st, { build: 0.12 }, { build: 1, duration: 0.82, ease: 'power1.out', immediateRender: false }, 0);
    tl.fromTo(tower.glow, { value: 0.4 }, { value: 1.2, duration: 0.5, ease: 'power1.out', immediateRender: false }, 0);
    // embers and grit spat up by the abyss behind the table while the junk climbs
    tl.call(() => {
      fx.stream({
        rate: 70,
        duration: 0.95,
        count: 0,
        at: [TOWER_X, -0.1, TOWER_Z + 0.6],
        spread: [1.8, 0.2, 0.9],
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.6, 3.6] },
        life: [0.6, 1.0],
        size: [0.025, 0.05],
        color: [PURPLE, RED, YEL, HOT],
        gravity: -0.4,
        drag: 0.6,
        shape: 'ember',
        intensity: 2.4,
      });
    }, [], 0.02);
    // junk thunks into place: low clanks, sparks off the seams
    [0.3, 0.5, 0.68].forEach((t, i) =>
      tl.call(() => {
        fx.sfx('card_place', { volume: 0.32, rate: 0.6 + i * 0.12 });
        fx.burst({
          count: 16,
          at: [TOWER_X + (Math.random() - 0.5) * 1.4, -0.2 + i * 1.1, TOWER_Z + 0.7],
          spread: 0.4,
          velocity: { dir: [0, 1, 0.4], cone: 1.2, speed: [1.5, 4] },
          life: [0.25, 0.5],
          size: [0.02, 0.04],
          color: [PAL[i]!, HOT],
          gravity: 6,
          drag: 1.5,
          shape: 'spark',
          stretch: 0.04,
          hot: 0.8,
          intensity: 2.6,
        });
        fx.shake(0.06);
      }, [], t),
    );

    // S2 — THE EYE: a 16-bit stutter, a half-blink, then wide open; it darts about, stares into the lens, charges
    c.shot(T_S2, EYE_A, { to: EYE_B, hold: T_S3 - T_S2, ease: 'sine.out', roll: -0.07, rollTo: -0.03 });
    tl.set(eye.fade, { value: 1 }, T_EYE - 0.02);
    tl.fromTo(eyeSt, { glitch: 1 }, { glitch: 0, duration: 0.16, ease: 'steps(5)', immediateRender: false }, T_EYE);
    tl.fromTo(eye.open, { value: 0 }, { value: 0.32, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_EYE);
    tl.to(eye.open, { value: 0.06, duration: 0.04, ease: 'power2.in' }, T_EYE + 0.06);
    tl.to(eye.open, { value: 1, duration: 0.14, ease: 'back.out(2.4)' }, T_EYE + 0.12);
    tl.to(eye.halo, { value: 1, duration: 0.26, ease: 'back.out(2)' }, T_EYE + 0.12);
    tl.call(() => {
      fx.sfx('vfx_glitch', { volume: 0.55, rate: 0.92 });
      fx.post('chroma', 0.012, 0.04);
      fx.light(eyeV, { color: PURPLE, intensity: 16, distance: 8, duration: 0.25 });
    }, [], T_EYE);
    tl.call(() => {
      fx.sfx('mythic_portal', { volume: 0.5, rate: 1.22 });
      fx.post('chroma', 0.0025, 0.3);
      fx.post('saturation', 1.28, 0.4);
      fx.flash(YEL, 0.1, 0.22);
      fx.light(eyeV, { color: YEL, intensity: 18, distance: 10, duration: 0.6 });
      fx.shockwave(eyeFront, { facing: 'camera', radius: 2.4, color: YEL, duration: 0.45, intensity: 1.5, thickness: 0.05 });
      fx.burst({
        count: 26,
        at: eyeV,
        ring: { radius: [0.9, 1.3], axis: 'z' },
        velocity: { radial: [1.5, 3.5], speed: [0, 0.2] },
        life: [0.3, 0.6],
        size: [0.03, 0.06],
        color: PAL,
        shape: 'star',
        spin: [-6, 6],
        drag: 2,
        intensity: 2.4,
      });
      fx.edgeGlow(YEL, 0.32, 0.25);
    }, [], T_EYE + 0.12);
    // the pupil darts madly around the vault… then stares straight into the lens
    dart(T_EYE + 0.2, -7, 0, 1.5);
    dart(T_EYE + 0.26, 6.5, 0.5, -2);
    dart(T_EYE + 0.31, -3, 4.5, 2);
    dart(T_EYE + 0.36, EYE_B.position[0], EYE_B.position[1], EYE_B.position[2], 0.04);
    // charge: motes sucked into the pupil, which narrows to a needle
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.55, rate: 1.28 });
      fx.burst({
        count: 46,
        at: eyeV,
        ring: { radius: [1.5, 2.2], axis: 'z' },
        velocity: { radial: [-5.2, -3.6], speed: [0, 0.1] },
        life: [0.32, 0.42],
        size: [0.025, 0.05],
        color: PAL,
        shape: 'spark',
        stretch: 0.05,
        drag: 0.4,
        hot: 0.6,
        intensity: 3,
      });
      fx.haze(YEL, 0.5, 0.6);
      rig.push(0.05, 0.14, 'power2.in');
    }, [], T_CHARGE);
    tl.to(eye.flare, { value: 0.55, duration: 0.12, ease: 'power2.in' }, T_CHARGE);
    tl.to(eye.pupilW, { value: 0.034, duration: 0.1, ease: 'power3.out' }, T_CHARGE + 0.04);
    tl.to(eye.inten, { value: 2.0, duration: 0.12 }, T_CHARGE);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════ */
    // S3 — LIGHT OF JUDGMENT: four burning lines, four walls of light, faster and faster
    c.shot(T_S3, JUDGE_A, { to: JUDGE_B, hold: T_S4 - T_S3, ease: 'sine.inOut' });
    tl.call(() => {
      rig.push(0, 0.05);
      fx.key({ color: mixHex(KEY_VIOLET, HOT, 0.3), intensity: 0.5, angle: 0.4, duration: 0.3, aim: [0, 0, -0.2] });
      fx.ambience(0.1, 0.3);
    }, [], T_S3);
    field.lines.forEach((L, i) => {
      const st = field.st[i]!;
      dart(L.t0 - 0.045, L.from.x, L.from.y, L.from.z, 0.04);
      tl.call(() => {
        beamSt.line = i;
        beam.col.value.set(L.color);
        sparkOpts.color = sparkCols[i]!;
        emberOpts.color = emberCols[i]!;
        impactLight = fx.light(L.from, { color: L.color, intensity: 34, distance: 7.5, duration: L.dur + 0.14, ease: 'power1.in' });
        fx.sfx('mythic_laser', { volume: 0.68, rate: L.rate, pan: clamp(L.from.x / 8, -0.8, 0.8) });
        fx.sfx('vfx_flame', { volume: 0.4, rate: 1 + i * 0.08, delay: 0.03 });
        fx.flash(L.color, 0.1, 0.14);
        fx.shake(0.2 + i * 0.03);
        fx.fov(1.4);
        fx.key({ color: mixHex(L.color, HOT, 0.35), intensity: 0.85, duration: 0.05 });
        fx.pedestalGlow(L.color, 2.4, 0.05);
        fx.haze(L.color, 0.55, 0.5);
        rig.dutch(L.dutch, 0.14, 'power2.out');
        fx.shockwave([L.from.x, LINE_Y + 0.01, L.from.z], { color: L.color, radius: 1.3, duration: 0.35, facing: 'y', intensity: 2.2, thickness: 0.08 });
        tower.glow.value = 2.2;
      }, [], L.t0);
      tl.to(tower.glow, { value: 1.2, duration: 0.2, ease: 'power1.out' }, L.t0 + 0.02);
      tl.fromTo(beamSt, { on: 0 }, { on: 1, duration: 0.035, ease: 'power2.out', immediateRender: false }, L.t0);
      tl.set(st, { heat: 1, wall: 1 }, L.t0);
      tl.fromTo(st, { reveal: 0 }, { reveal: 1, duration: L.dur, ease: 'none', immediateRender: false }, L.t0);
      tl.fromTo(st, { rise: 0 }, { rise: WALL_RISE, duration: 0.2, ease: 'power2.out', immediateRender: false }, L.t0 + 0.03);
      tl.to(beamSt, { on: 0, duration: 0.03, ease: 'power1.in' }, L.t0 + L.dur - 0.01);
      tl.call(() => {
        impactLight = null;
        if (i === 0 || i === 3) fx.sfx('mythic_thunder', { volume: 0.28, rate: 1.15 + i * 0.1 });
        fx.shockwave([L.to.x, LINE_Y + 0.01, L.to.z], { color: L.color, radius: 1.6, duration: 0.4, facing: 'y', intensity: 2, thickness: 0.06 });
        fx.burst({
          count: 28,
          at: L.to,
          spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: 1.1, speed: [2.5, 6] },
          life: [0.25, 0.55],
          size: [0.025, 0.05],
          color: [L.color, HOT],
          gravity: 6,
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          hot: 0.8,
          intensity: 3,
        });
      }, [], L.t0 + L.dur + 0.02);
      // the fire runs under the cards in their slots: each one it crosses hops
      tableSlabs.forEach((s, si) => {
        const { along, dist } = segDist(s.group.position.x, s.group.position.z, L);
        if (along <= 0 || along >= 1 || dist > 0.7) return;
        const t = L.t0 + L.dur * along;
        if (!planJolt(si, t, 0.2, 0.14, 0.4)) return;
        tl.call(() => {
          const p = s.group.position;
          fx.burst({
            count: 12,
            at: [p.x, p.y + 0.08, p.z],
            spread: [0.35, 0.02, 0.5],
            velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1.5, 3.5] },
            life: [0.25, 0.45],
            size: [0.02, 0.04],
            color: [L.color, HOT],
            gravity: 6,
            drag: 2,
            shape: 'spark',
            stretch: 0.04,
            intensity: 2.6,
          });
        }, [], t);
      });
    });

    // S4 — GOD KEFKA: the eye is gone, Kefka himself towers over his tower, six wings of light unfurl
    c.shot(T_S4, GOD_A, { to: GOD_B, hold: T_S5 - T_S4, ease: 'sine.inOut', roll: 0.08, rollTo: 0.03 });
    tl.set(eye.fade, { value: 0 }, T_S4);
    tl.set(eye.mesh, { visible: false }, T_S4);
    tl.set(beam.mesh, { visible: false }, T_S4);
    tl.call(() => {
      rig.dutch(0.08, 0.001);
      fx.ambience(0.06, 0.2);
      fx.key({ color: '#C77DFF', intensity: 0.35, angle: 0.3, duration: 0.2 });
      fx.haze('#B44BFF', 0.7, 1.2);
      fx.edgeGlow('#B44BFF', 0.3, 0.3);
      fx.post('saturation', 1.18, 0.3);
      fx.light([APP_AT[0], APP_AT[1] - 1.4, APP_AT[2] + 1.6], { color: '#C77DFF', intensity: 30, distance: 12, attack: 0.25, duration: 1.0 });
      fx.sfx('rarity_epic', { volume: 0.5, rate: 0.82 });
      fx.burst({
        count: 60,
        at: [APP_AT[0], APP_AT[1] - 0.6, APP_AT[2] + 0.4],
        spread: [2.2, 2.8, 0.4],
        velocity: { dir: [0, 1, 0], cone: 1.4, speed: [0.3, 1.1] },
        life: [0.7, 1.1],
        size: [0.04, 0.08],
        color: ['#B44BFF', YEL, HOT],
        shape: 'dot',
        drag: 0.8,
        intensity: 2.4,
      });
    }, [], T_S4);
    tl.fromTo(wings.st, { open: 0 }, { open: 1.4, duration: 0.62, ease: 'power2.out', immediateRender: false }, T_WINGS);
    tl.fromTo(wings.glow, { value: 0 }, { value: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_WINGS);
    tl.fromTo(wings.st, { flap: 0 }, { flap: 1, duration: 0.4, immediateRender: false }, T_WINGS + 0.3);
    tl.call(() => {
      fx.sfx('mythic_wings', { volume: 0.8, rate: 0.92 });
      fx.flash('#E9C8FF', 0.12, 0.25);
      fx.shockwave([APP_AT[0], APP_AT[1] + 0.9, APP_AT[2] + 0.6], { facing: 'camera', radius: 5.5, color: '#E9C8FF', duration: 0.6, intensity: 1.3, thickness: 0.03 });
      fx.shake(0.18);
    }, [], T_WINGS + 0.04);
    c.flare(T_WINGS + 0.06, [APP_AT[0] + WING_DX, APP_AT[1] + 1.4, APP_AT[2] + 0.8], { color: '#F2D8FF', width: 12, height: 0.7, in: 0.06, out: 0.7, peak: 0.8 });
    // the fighting-game cut-in on the painted grin
    c.cutIn(T_CUTIN, {
      focus: [0.368, 0.116],
      zoom: 0.16,
      from: 'left',
      y: 0.765,
      height: 0.24,
      slant: 8,
      window: 0.3,
      windowX: 0.36,
      label: '裁きの光',
      labelFont: 'cjk',
      sublabel: 'sabaki no hikari · luce del giudizio',
      colorA: '#3A0F4F',
      colorB: YEL,
      in: 0.12,
      hold: 0.44,
      out: 0.1,
      seed: 7,
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.5, rate: 1.15 }), [], T_CUTIN);
    c.caption(T_CAP2, {
      speaker: 'Kefka Palazzo',
      line: 'Cose senza senso… Le distruggerò tutte!',
      original: 'I’ll destroy them all!',
      cps: 44,
      hold: 0.55,
    });
    tl.to(god.warp, { value: 0.2, duration: 0.3 }, T_S4);
    // the walls of light sink into their scorch lines and smoulder while the god appears (they come back at S5)
    for (const st of field.st) {
      tl.set(st, { rise: 0.3, wall: 0.7 }, T_S4);
      tl.to(st, { rise: 0.14, wall: 0.5, duration: 0.14, ease: 'power2.out' }, T_S4);
    }

    // S5 — THE ERUPTION: inhale…
    c.shot(T_S5, ERUPT_A, { to: ERUPT_B, hold: T_S6 - T_S5, ease: 'expo.out', roll: -0.07, rollTo: 0.035 });
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.4, rate: 1.65 });
      fx.ambience(0.04, 0.06);
      fx.key({ intensity: 0.2, duration: 0.06 });
      rig.push(0.1, 0.08, 'power2.in');
    }, [], T_S5);
    tl.to(god.intensity, { value: 1.8, duration: 0.08, ease: 'power2.in' }, T_S5);
    tl.to(wings.glow, { value: 1.6, duration: 0.08, ease: 'power2.in' }, T_S5);
    for (const st of field.st) tl.to(st, { wall: 0.4, rise: 0.08, duration: 0.07, ease: 'power2.in' }, T_S5);

    // …ERUPTION (signature)
    tl.call(() => {
      fx.sfx(sigKey, { volume: 1 });
      fx.sfx('mythic_thunder', { volume: 0.45, rate: 0.85, delay: 0.02 });
      fx.hitStop(0.1, 0.05);
      // short and light: the flash tween is frozen by the hit-stop and then slowed by the 0.3× ramp
      fx.flash(HOT, 0.14, 0.09);
      fx.post('chroma', 0.022, 0.02);
      fx.shake(0.9);
      fx.fov(8);
      rig.push(0, 0.25, 'expo.out');
      fx.ambience(0.35, 0.04);
      fx.key({ color: HOT, intensity: 1.1, angle: 0.55, duration: 0.04 });
      fx.haze(RED, 0.4, 0.8);
      fx.edgeGlow(GREEN, 0.5, 0.06);
      fx.pedestalGlow(YEL, 5, 0.05);
      fx.pedestalKick(32, 1.6);
      fx.shockwave([pedestalTop.x, 0.08, pedestalTop.z], { color: YEL, radius: 10, duration: 0.85, facing: 'y', intensity: 2.6, thickness: 0.035 });
      fx.shock(pedestalTop, { strength: 0.035, duration: 0.6, radius: 0.95 });
      for (const L of field.lines) {
        fx.light(L.mid, { color: L.color, intensity: 42, distance: 10, duration: 0.65 });
        for (let k = 0; k < 5; k++) {
          tmp.lerpVectors(L.from, L.to, (k + 0.5) / 5);
          // white-hot sparks off the foot of the wall…
          fx.burst({
            count: 18,
            at: tmp,
            spread: [0.5, 0.05, 0.5],
            velocity: { dir: [0, 1, 0], cone: 0.7, speed: [3, 8] },
            life: [0.3, 0.6],
            size: [0.025, 0.05],
            color: [L.color, HOT],
            gravity: 5,
            drag: 1.6,
            shape: 'spark',
            stretch: 0.06,
            hot: 1,
            intensity: 3.2,
          });
          // …and the wall itself bursts into mocking confetti
          fx.burst({
            count: 14,
            at: [tmp.x, 1.4 + Math.random() * 0.8, tmp.z],
            spread: [0.6, 0.5, 0.3],
            velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1.5, 3.5] },
            life: [0.8, 1.2],
            size: [0.05, 0.09],
            color: PAL,
            gravity: 2.6,
            drag: 1.6,
            shape: 'square',
            blend: 'alpha',
            spin: [-10, 10],
            intensity: [1.0, 1.35],
          });
        }
      }
      // the god's wings burn to cinders that drift up
      fx.burst({
        count: 90,
        at: [APP_AT[0], APP_AT[1] + 1.0, APP_AT[2] + 0.5],
        spread: [4.0, 2.4, 0.4],
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.6, 2.2] },
        life: [0.6, 1.1],
        size: [0.03, 0.07],
        color: ['#FFB040', '#FF5FCF', HOT],
        gravity: -0.8,
        drag: 1.1,
        shape: 'ember',
        intensity: 2.6,
      });
    }, [], T_ERUPT);
    tl.call(() => fx.post('chroma', 0.003, 0.45), [], T_ERUPT + 0.03);
    c.ramp(T_ERUPT + 0.03, 0.3, { in: 0.05, hold: 0.28, out: 0.22 });
    for (const st of field.st) {
      // peak kept below 1: the S5 lens looks through the front wall, a hotter one turns the whole frame cream
      tl.to(st, { rise: 1, wall: 0.72, heat: 1.3, duration: 0.06, ease: 'power3.out' }, T_ERUPT);
      tl.to(st, { rise: 0, wall: 0, duration: 0.22, ease: 'power2.in' }, T_ERUPT + 0.08);
      tl.to(st, { heat: 0, duration: 0.55, ease: 'power1.in' }, T_ERUPT + 0.08);
    }
    // every card on the table is flung up (in the order the blast reaches it) — in slow motion
    tableSlabs.forEach((s, si) => {
      const p = s.group.position;
      let dmin = Infinity;
      for (const L of field.lines) dmin = Math.min(dmin, segDist(p.x, p.z, L).dist);
      const t = T_ERUPT + 0.015 + Math.min(dmin, 4) * 0.025;
      const h = 0.42 + Math.random() * 0.2;
      if (!planJolt(si, t, h, 0.5, 0.6)) {
        const free = joltFree[si]!;
        if (free < T_ERUPT + 0.3) planJolt(si, free, h * 0.8, 0.4, 0.5);
      }
    });
    // the god shudders with laughter, tears apart, his wings burn away
    tl.fromTo(godSt, { laugh: 0 }, { laugh: 1, duration: 0.05, immediateRender: false }, T_ERUPT + 0.02);
    tl.to(god.intensity, { value: 1.25, duration: 0.15 }, T_ERUPT + 0.02);
    tl.to(god.glitch, { value: 0.7, duration: 0.06 }, T_ERUPT + 0.04);
    tl.to(god.warp, { value: 0.9, duration: 0.1 }, T_ERUPT + 0.02);
    tl.fromTo(wings.burn, { value: 0 }, { value: 1, duration: 0.45, ease: 'power1.in', immediateRender: false }, T_ERUPT + 0.02);
    tl.to(wings.st, { flap: 4, duration: 0.1 }, T_ERUPT + 0.02);
    // the tower giggles too… then rains back into the abyss, top first
    tl.fromTo(tower.st, { laugh: 0 }, { laugh: 1, duration: 0.05, immediateRender: false }, T_ERUPT + 0.02);
    tl.fromTo(tower.st, { collapse: 0 }, { collapse: 1, duration: 0.64, ease: 'power2.in', immediateRender: false }, T_ERUPT + 0.06);
    tl.to(tower.glow, { value: 0, duration: 0.5, ease: 'power1.in' }, T_ERUPT + 0.15);

    /* ── «HEE HEE HEE!» ────────────────────────────────────────────────── */
    const laughWord = (k: number, t0: number, x: number, y: number, s: number, lean: number, hops: number, tOut: number): void => {
      const m = laugh.words[k]!;
      tl.set(m.position, { x, y: y - 0.25 * s, z: 0 }, t0);
      tl.to(m.position, { y, duration: 0.12, ease: 'back.out(3)' }, t0);
      tl.fromTo(m.scale, { x: 1e-4, y: 1e-4 }, { x: s, y: s, duration: 0.11, ease: 'back.out(3)', immediateRender: false }, t0);
      tl.fromTo(m.rotation, { z: -lean * 4 }, { z: lean, duration: 0.24, ease: 'elastic.out(1.2, 0.35)', immediateRender: false }, t0);
      for (let h = 0; h < hops; h++) {
        const th = t0 + 0.13 + h * 0.13;
        tl.to(m.position, { y: y + 0.2 * s, duration: 0.055, ease: 'power2.out' }, th);
        tl.to(m.position, { y, duration: 0.055, ease: 'power2.in' }, th + 0.055);
        if (th + 0.19 <= tOut) {
          tl.to(m.scale, { x: s * 1.16, y: s * 0.82, duration: 0.03, ease: 'power1.out' }, th + 0.11);
          tl.to(m.scale, { x: s, y: s, duration: 0.05, ease: 'power1.out' }, th + 0.14);
        }
      }
      tl.to(m.scale, { x: 1e-4, y: 1e-4, duration: 0.07, ease: 'back.in(2.5)' }, tOut);
    };
    // at the lens, over the eruption
    laughWord(0, T_ERUPT + 0.08, -1.6, 0.18, 1.3, 0.12, 1, T_WIPE - 0.04);
    laughWord(1, T_ERUPT + 0.14, 0, 0.32, 1.3, -0.1, 1, T_WIPE - 0.03);
    laughWord(2, T_ERUPT + 0.2, 1.6, 0.12, 1.35, 0.14, 1, T_WIPE - 0.02);
    [0.08, 0.14, 0.2].forEach((d, i) => tl.call(() => fx.sfx('vfx_halftone', { volume: 0.5, rate: 1.3 + i * 0.15 }), [], T_ERUPT + d));

    // the jester-red curtain wipes the stage (the cut hides under it)
    c.wipe(T_WIPE, { color: RED, dir: 'right', duration: 0.16, hold: 0.04, slant: 14 });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.45, rate: 0.9 }), [], T_WIPE);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════ */
    // S6 — JACK-IN-THE-BOX
    c.shot(T_S6, HERO_A, { to: HERO_B, hold: T_MYTHIC - T_S6, ease: 'sine.out', roll: -0.05, rollTo: 0 });
    c.lightsUp(T_S6, { ambience: 0.4, exposure: 0.95, key: 1.1, duration: 0.2 });
    tl.call(() => {
      rig.push(0, 0.001);
      fx.key({ color: mixHex(HOT, YEL, 0.22), angle: 0.3, duration: 0.2, aim: P });
      fx.post('saturation', 1.12, 0.3);
      fx.post('vignette', 0.95, 0.3);
      fx.post('chroma', 0, 0.2);
      fx.edgeGlow(RED, 0.2, 0.3);
      laughAnchor.copy(P);
    }, [], T_S6);

    reveal(ctx, tl, T_POP);
    tl.set(springSt, { on: 1, retract: 0 }, T_POP);
    tl.call(() => {
      fx.sfx('ui_reroll', { volume: 0.75, rate: 1.25 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 1.3, delay: 0.03 });
      fx.sfx('mythic_star', { volume: 0.35, rate: 1.2, delay: 0.08 });
      fx.pedestalGlow(RED, 4, 0.04);
      fx.pedestalKick(20, 1.2);
      fx.light([P.x, P.y, P.z + 0.8], { color: YEL, intensity: 24, distance: 7, duration: 0.6 });
      fx.shockwave([pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z], { color: RED, radius: 2.2, duration: 0.45, facing: 'y', intensity: 2.2, thickness: 0.06 });
      slab.pulse(4.2, 0.9);
      slab.sweep(0.6, 2);
      // confetti cannons either side of the pedestal (aimed up, out and away from the lens)
      for (const sd of [-1, 1]) {
        fx.burst({
          count: 60,
          at: [pedestalTop.x + sd * 0.9, pedestalTop.y + 0.1, pedestalTop.z - 0.1],
          spread: 0.08,
          velocity: { dir: [sd * 0.55, 1, -0.25], cone: 0.42, speed: [3, 5.5] },
          life: [0.8, 1.25],
          size: [0.045, 0.085],
          color: PAL,
          gravity: 3.2,
          drag: 1.7,
          shape: 'square',
          blend: 'alpha',
          spin: [-11, 11],
          intensity: [1.0, 1.35],
        });
      }
      fx.burst({
        count: 24,
        at: [pedestalTop.x, pedestalTop.y + 0.08, pedestalTop.z],
        ring: { radius: [0.3, 0.6] },
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1.5, 3.5] },
        life: [0.4, 0.8],
        size: [0.05, 0.1],
        color: PAL,
        shape: 'star',
        spin: [-5, 5],
        gravity: 1.2,
        drag: 1.5,
        intensity: 2.2,
      });
    }, [], T_POP);

    // boing: out of the box, spinning a full turn, stretch → squash → wobble
    tl.fromTo(g.position, { x: P.x, y: pedestalTop.y + 0.12, z: P.z }, { x: P.x, y: P.y + 0.4, z: P.z, duration: 0.16, ease: 'power3.out', immediateRender: false }, T_POP);
    tl.to(g.position, { y: P.y, duration: 0.3, ease: 'elastic.out(1.05, 0.4)' }, T_DROP);
    tl.fromTo(g.scale, { x: 0.16, y: 0.16, z: 0.16 }, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'back.out(2.2)', immediateRender: false }, T_POP);
    tl.fromTo(
      g.rotation,
      { x: R.x + 0.3, y: R.y - Math.PI * 2, z: R.z + 0.22 },
      { x: R.x, y: R.y, z: R.z, duration: 0.3, ease: 'power2.out', immediateRender: false },
      T_POP,
    );
    tl.fromTo(b.scale, { x: 0.8, y: 1.3, z: 1 }, { x: 1.12, y: 0.86, z: 1, duration: 0.15, ease: 'power2.out', immediateRender: false }, T_POP + 0.02);
    tl.to(b.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'elastic.out(1.2, 0.35)' }, T_POP + 0.17);

    // the laugh follows Kefka, bouncing around the slab
    laughWord(0, T_POP + 0.08, -1.08, 0.5, 0.66, 0.12, 1, T_HERO - 0.08);
    laughWord(1, T_POP + 0.14, 1.12, 0.14, 0.66, -0.12, 1, T_HERO - 0.05);
    laughWord(2, T_POP + 0.2, -1.0, -0.46, 0.7, 0.1, 1, T_HERO - 0.02);
    [0.08, 0.14, 0.2].forEach((d, i) => tl.call(() => fx.sfx('vfx_halftone', { volume: 0.42, rate: 1.55 + i * 0.17 }), [], T_POP + d));

    // the spring snaps back into the pedestal
    tl.to(springSt, { retract: 1, duration: 0.08, ease: 'back.in(2)' }, T_SPRING);
    tl.call(() => fx.sfx('ui_swap', { volume: 0.4, rate: 1.6 }), [], T_SPRING);
    tl.set(springSt, { on: 0 }, T_SPRING + 0.09);

    // a jester's bow… TA-DA: the hero frame
    tl.to(b.rotation, { x: 0.28, z: -0.09, duration: 0.08, ease: 'power2.out' }, T_BOW);
    tl.to(b.position, { y: -0.05, duration: 0.08, ease: 'power2.out' }, T_BOW);
    tl.to(b.rotation, { x: 0, z: 0, duration: 0.16, ease: 'back.out(2.2)' }, T_HERO - 0.08);
    tl.to(b.position, { y: 0, duration: 0.16, ease: 'power2.out' }, T_HERO - 0.08);
    c.heroFrame(T_HERO, { color: '#E6B84C' });
    tl.call(() => {
      slabPoint(ctx, 0.4, 0.7, 0.1, tmp);
      fx.burst({ count: 1, at: tmp, life: 0.36, size: 0.24, endScale: 0.3, color: YEL, shape: 'star', intensity: 2.6, spin: 4 });
      fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.12, endScale: 2.0, color: HOT, shape: 'ring', intensity: 2 });
      fx.sfx('rarity_rare', { volume: 0.45, rate: 1.3 });
    }, [], T_HERO + 0.02);
    c.move(T_MYTHIC, SHOT.mythic(), T_SETTLE - T_MYTHIC + 0.1, 'power2.inOut');

    /* ── housekeeping: nothing lingers over the final read ─────────────── */
    tl.set(field.walls, { visible: false }, T_ERUPT + 0.45);
    tl.set(tower.mesh, { visible: false }, T_S6);
    tl.set(wings.mesh, { visible: false }, T_S6);
    tl.set(field.scorch, { visible: false }, T_S6);
    tl.set(spring, { visible: false }, T_SPRING + 0.1);
    tl.set(laugh.rig, { visible: false }, T_HERO + 0.05);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.01 }, END - 0.01);
  },
};

export default lightOfJudgment;
