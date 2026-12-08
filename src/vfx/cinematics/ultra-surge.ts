import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  color,
  abs,
  dot,
  max,
  clamp,
  floor,
  fract,
  length,
  hash,
  mix,
  sin,
  smoothstep,
  step,
  texture,
  luminance,
  normalView,
  normalWorld,
  positionViewDirection,
  positionWorld,
  positionLocal,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { SLAB, PEDESTAL, SLOT_WELL, slotCenter } from '../../engine/layout';
import type { Slab } from '../../engine/SlabFactory';
import { reveal, enterFrom, settle, slabPoint, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el, overlayRoot, BAR, OVERLAY_FONTS } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  SOGLIA ULTRA — Son Goku (Dragon Ball)                    ~6.1 s of timeline
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Goku's grammar is ESCALATION: every shot is one power level higher than the last, the vault keeps breaking,
 *  and the loudest thing in the cutscene (the Kamehameha) is followed by the quietest (Ultra Instinct).
 *
 *  I · PRESAGIO
 *  S1 0.00–0.95  «TERREMOTO»  Low, almost on the basalt, from P1's corner, a slow push-in. The vault dies to one
 *                thin silver pin-spot. The table starts to shake: chunks of stone tear out of it round the pedestal
 *                (dust, gold fissures) and FLOAT UP, tumbling past the lens; pebbles rise, sparks crawl up the
 *                drum, the slabs on the table chatter. Somebody is powering up. SFX: mythic_rumble, stone cracks.
 *  S2 0.95–1.64  «SCOUTER»  Hard cut to a POV through a SCOUTER (green glass lens over the left of the frame,
 *                scanlines, target brackets locking on the glowing pedestal). The power level races
 *                00120 → 05250 → 08001: the readout flips to «PIÙ DI 8000!» and Vegeta's line is typed in the
 *                bar — «È più di ottomila!!» (8000以上だ…!!, the Italian dub's famous number). The scouter
 *                glitches, cracks… and EXPLODES (glass shards fly off the screen). SFX: beep, ticks, alarm, glass.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.64–2.76  «SUPER SAIYAN»  Wide low frontal. Goku himself towers in the haze behind the pedestal (custom
 *                alpha-aware giant: the real spiky silhouette, ink duotone) shaking with the scream, manga focus
 *                lines. 2.02: his black hair IGNITES GOLD from the roots out — Super Saiyan — a gold flame aura
 *                licks up his silhouette, lightning crackles, a gold plasma column erupts out of the pedestal and
 *                the slab rises inside it, every slab on the table jumps. SPEED RAMP on the ignition. Cut-in on
 *                the eyes in gold duotone (the black hair turns gold in the band too): «SUPER SAIYAN».
 *                SFX: vfx_aura, mythic_thunder, vfx_impact.
 *  S4 2.76–3.64  «KA… ME… HA… ME…»  Medium 3/4 from P1's side. The column calms; the slab turns away and draws
 *                back; a cyan ki orb is cupped at its hip and swells on four beats, each syllable popped in kana
 *                (か め は め) and typed in the caption (the signature sfx: mythic_charge). Inhale: the key light
 *                dies and the orb compresses to a white-hot pearl, the only light in the vault.
 *  S5 3.64–4.30  «HA!!!»  Hard cut to a low front-right three-quarter: the hands thrust, the KAMEHAMEHA fires
 *                straight at the players' side — custom TSL beam (white core, cyan shell, helix, racing streaks)
 *                with a boiling bulbous head that rushes past the lens in SLOW MOTION; 波ーッ!! slammed across the
 *                frame, the slab recoils, the table quakes, dust ripped off the travertine under the beam.
 *
 *  III · HERO FRAME
 *  S6 4.30–6.10  «ULTRA ISTINTO»  Silence. Hard cut to the low hero angle: the slab hangs in a calm SILVER flame
 *                aura (Ultra Instinct — 身勝手の極意 in vertical kanji), silver motes drift up, the stones still
 *                hanging in the air. 4.84: it touches down — HERO FRAME + title; gravity comes back and the rocks
 *                drop and crumble on the table. The camera rises to the mythic pose, settle 5.90 → 6.10.
 *
 *  Source nods: powering up makes the ground tear and rocks float · the scouter («più di 8000!», and scouters
 *  exploding) · the Super Saiyan transformation (black → gold hair, gold aura, lightning) · the Kamehameha chant
 *  and beam (cupped at the hip, かめはめ波) · Ultra Instinct's silver aura and 身勝手の極意 · the orange gi.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

/* palette */
const SILVER = '#E6ECFF';
const WHITE = '#FFFFFF';
const GOLD = '#FFC24A';
const GOLD_PALE = '#FFDFA0';
const SSJ_GOLD = '#FFB81C';
const SSJ_PALE = '#FFF3B5';
const FISSURE = '#FFD08A';
const ROCK_A = '#6E6357';
const ROCK_B = '#5B5D61';
const ROCK_C = '#7E7366';
const ROCK_DARK = '#3F3A35';
const DUST = '#9A9083';
const DUST_DARK = '#6B645B';
const KAME = '#6FC8FF';
const KAME_DEEP = '#1F78FF';
const KAME_CORE = '#E8F8FF';
const UI_SILVER = '#E2E9FF';
const UI_TIP = '#AFC4FF';
const SCOUTER = '#8DFFB0';

/* ── beats (timeline seconds; the director adds a 0.45 s prelude before 0) ────────────────── */
const T_S2 = 0.95;
const T_OVER = 1.36;
const T_GLITCH = 1.46;
const T_SHATTER = 1.62;
const T_S3 = 1.64;
const T_SSJ = 2.02;
const T_CUT = 2.24;
const T_S4 = 2.76;
const T_KA = [2.86, 3.04, 3.2, 3.36] as const;
const T_INHALE = 3.5;
const T_S5 = 3.64;
const T_HA = 3.68;
const T_BEAM_END = 4.18;
const T_S6 = 4.3;
const T_HERO = 4.84;
const T_SETTLE = 5.9;

/* ── camera ───────────────────────────────────────────────────────────────────────────────── */
/** S1: low over the basalt from P1's front corner, the stones rising between us and the pedestal. */
const QUAKE_A: CameraPose = { position: [-2.55, 0.42, 2.6], target: [0.1, 0.78, PEDESTAL.z], fov: 46 };
const QUAKE_B: CameraPose = { position: [-2.0, 0.46, 2.05], target: [0.1, 0.95, PEDESTAL.z], fov: 44 };
/** S2: from P2's front corner (the scouter wearer), the pedestal seen through the lens on the left. */
const SCOUT_A: CameraPose = { position: [3.1, 1.55, 3.4], target: [0.9, 1.15, -0.4], fov: 40 };
const SCOUT_B: CameraPose = { position: [2.85, 1.5, 3.05], target: [0.85, 1.15, -0.4], fov: 38 };
/** S3: wide, low, frontal: the giant in the haze, the pedestal, the stones in the foreground. */
const GIANT_A: CameraPose = { position: [0.9, 0.95, 6.6], target: [-0.45, 2.75, -1.6], fov: 52 };
const GIANT_B: CameraPose = { position: [0.75, 0.85, 5.9], target: [-0.4, 2.65, -1.6], fov: 54 };
/** S4: medium three-quarter from P1's side, slightly low (the orb at the hip reads against the dark). */
const KAME_A: CameraPose = orbit({ yaw: -52, pitch: -3, dist: 3.2, fov: 40, target: [-0.18, 1.2, -0.45] });
const KAME_B: CameraPose = orbit({ yaw: -46, pitch: -5, dist: 2.7, fov: 40, target: [-0.18, 1.15, -0.45] });
/** S5: low front-right three-quarter: the beam fires towards the players and rushes past the lens on the left. */
const HA_A: CameraPose = { position: [2.1, 1.0, 3.25], target: [-0.35, 1.25, -0.2], fov: 50 };
const HA_B: CameraPose = { position: [2.4, 0.95, 3.75], target: [-0.45, 1.3, -0.2], fov: 54 };

const PED_X = PEDESTAL.x;
const PED_Z = PEDESTAL.z;
const COL_H = 9.2;
/** Stylised gravity for the falling rocks (units/s²). */
const G = 26;

/* the giant (S3): behind the pedestal, a step to P1's side so the column never covers his face */
const GIANT_AT = new THREE.Vector3(-1.55, 3.6, -3.4);
const GIANT_H = 6.1;

/* Goku's portrait (640 × 768), fractions from the top-left: between the eyes, the grin */
const EYES_FOCUS: readonly [number, number] = [0.478, 0.345];

/* the Kamehameha: cupped at the hip (slab-local), drawn back, thrust in front of the chest */
const ORB_HIP_L = [-0.46, -0.36, 0.3] as const;
const ORB_BACK_L = [-0.6, -0.42, 0.16] as const;
const ORB_FIRE_L = [0.0, -0.18, 0.46] as const;
/** Beam direction: at the players' side, rising a hair. */
const BEAM_DIR = new THREE.Vector3(0, 0.05, 1).normalize();
const BEAM_LEN = 15;

const DIRS8: readonly (readonly [number, number])[] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.71, 0.71],
  [-0.71, 0.71],
  [0.71, -0.71],
  [-0.71, -0.71],
];

function additive(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }));
}

/* ── plasma column: silver-white core, gold fresnel edges, streaky noise racing upward ───────── */
interface Column {
  mesh: THREE.Mesh;
  env: FU;
  inten: FU;
  rise: FU;
  breathe: FU;
}

function makeColumn(
  fx: FxScope,
  o: {
    radius: number;
    core: string;
    coreTop: string;
    edge: string;
    accent: string;
    edgeBoost: number;
    swirl: number;
    speed: number;
    intensity: number;
    hot: number;
    centre: number;
    order: number;
  },
): Column {
  const env = uniform(0);
  const inten = uniform(o.intensity);
  const rise = uniform(0);
  const breathe = uniform(0);
  const time = fx.vfx.simTime;
  const mat = additive(fx, THREE.FrontSide);
  const u = uv().x;
  const v = uv().y;
  const f = abs(dot(normalView, positionViewDirection));
  const rim = float(1).sub(f);
  const n1 = mx_noise_float(vec3(u.mul(8.0).add(time.mul(o.swirl)), v.mul(COL_H * 0.9).sub(time.mul(o.speed)), 0.0)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(u.mul(21.0).sub(time.mul(o.swirl * 1.6)), v.mul(COL_H * 2.2).sub(time.mul(o.speed * 1.7)), 4.2))
    .mul(0.5)
    .add(0.5);
  const streaks = smoothstep(0.55, 0.95, n1).mul(0.95).add(smoothstep(0.45, 1.0, n2).mul(0.35));
  const body = mix(color(o.core), color(o.coreTop), smoothstep(0.03, 0.3, v));
  const edge = mix(color(o.edge), color(o.accent), smoothstep(0.62, 0.95, n2).mul(0.7)).mul(o.edgeBoost);
  const tint = mix(body, edge, smoothstep(0.1, 0.6, rim));
  const hot = f.pow(6.0).mul(o.hot);
  mat.colorNode = tint
    .mul(inten)
    .mul(streaks.mul(0.75).add(0.25).add(breathe.mul(0.6)))
    .add(vec3(1, 1, 1).mul(hot).mul(inten.mul(0.45)));
  const heightFade = float(1).sub(v).pow(0.7).mul(0.85).add(0.15);
  const base = smoothstep(0.04, 0.0, v).mul(0.4);
  const front = smoothstep(rise, rise.sub(0.06), v);
  const shell = f.pow(1.2).mul(o.centre).mul(streaks.mul(0.85).add(0.15)).add(rim.pow(1.8).mul(0.95).mul(streaks.mul(0.45).add(0.55)));
  mat.opacityNode = shell.mul(heightFade).add(base).mul(front).mul(env).min(1.0);
  const geo = new THREE.CylinderGeometry(o.radius, o.radius * 1.12, COL_H, 64, 1, true);
  geo.translate(0, COL_H / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = o.order;
  mesh.frustumCulled = false;
  mesh.position.set(PED_X, PEDESTAL.discTopY, PED_Z);
  mesh.scale.set(0.35, 1, 0.35);
  fx.add(mesh);
  return { mesh, env, inten, rise, breathe };
}

/* ── ascending flashes: vertical streaks racing up a cylinder, fired in pulses ───────────────── */
interface Streaks {
  mesh: THREE.Mesh;
  env: FU;
  burst: FU;
  seed: FU;
}

function makeStreaks(fx: FxScope, radius: number, accent: string): Streaks {
  const env = uniform(0);
  const burst = uniform(0);
  const seed = uniform(1);
  const mat = additive(fx);
  const LINES = 46;
  const uu = uv().x.mul(LINES);
  const v = uv().y;
  const cell = floor(uu);
  const h1 = hash(cell.add(seed));
  const h2 = hash(cell.add(seed.add(17.0)));
  const h3 = hash(cell.add(seed.add(43.0)));
  const exists = step(0.42, h1);
  const halfW = h2.mul(0.16).add(0.07);
  const line = smoothstep(halfW, halfW.mul(0.2), abs(fract(uu).sub(0.5)));
  const head = burst.mul(0.9).sub(h3.mul(0.28));
  const len = h2.mul(0.05).add(0.035);
  const along = smoothstep(head.sub(len), head, v).mul(step(v, head));
  const tint = mix(color(GOLD), color(accent), smoothstep(0.55, 0.95, h3).mul(0.85));
  mat.colorNode = tint.mul(4.0).add(vec3(1, 1, 1).mul(line.pow(4.0)).mul(0.9));
  mat.opacityNode = line.mul(along).mul(exists).mul(env).min(1.0);
  const geo = new THREE.CylinderGeometry(radius, radius, COL_H, 64, 1, true);
  geo.translate(0, COL_H / 2, 0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  mesh.position.set(PED_X, PEDESTAL.discTopY, PED_Z);
  fx.add(mesh);
  return { mesh, env, burst, seed };
}

/* ── rocks torn out of the table: faceted, grain-shaded, rim-lit by the column ───────────────── */
interface Rock {
  outer: THREE.Group;
  inner: THREE.Mesh;
  axis: THREE.Vector3;
  spin: number;
  w: number;
  ph: number;
  k: number;
  r: number;
  x: number;
  z: number;
  d: number;
  restY: number;
  startY: number;
  h: number;
  ts: number;
  col: string;
}

/** a: angle around the pedestal (deg, 90 = towards the camera), d: distance, h: hover height, r: size. */
const ROCK_LAYOUT: readonly { a: number; d: number; h: number; r: number }[] = [
  { a: -8, d: 1.8, h: 1.0, r: 0.15 },
  { a: 18, d: 2.35, h: 0.55, r: 0.2 },
  { a: 42, d: 1.7, h: 0.42, r: 0.1 },
  { a: 138, d: 1.75, h: 0.48, r: 0.11 },
  { a: 162, d: 2.3, h: 0.85, r: 0.19 },
  { a: 188, d: 1.6, h: 1.55, r: 0.12 },
  { a: 210, d: 2.1, h: 1.2, r: 0.16 },
  { a: 234, d: 1.55, h: 1.9, r: 0.09 },
  { a: 250, d: 2.25, h: 1.4, r: 0.14 },
  { a: 292, d: 1.65, h: 2.05, r: 0.1 },
  { a: 318, d: 2.05, h: 1.6, r: 0.13 },
  { a: 342, d: 2.5, h: 0.8, r: 0.17 },
  { a: -28, d: 1.4, h: 0.72, r: 0.08 },
  { a: 40, d: 2.9, h: 0.62, r: 0.24 },
  { a: 121, d: 2.6, h: 0.9, r: 0.22 },
  { a: 100, d: 3.3, h: 0.3, r: 0.12 },
  { a: 200, d: 2.9, h: 1.75, r: 0.11 },
  { a: 112, d: 3.2, h: 0.75, r: 0.13 },
];

/** Keep the rocks out of the slot wells (all 14) and away from any slab on the table. */
function placeRock(angle: number, dist: number, r: number, tableSlabs: readonly Slab[]): { x: number; z: number; d: number } {
  const ca = Math.cos(angle);
  const sa = Math.sin(angle);
  const hw = SLOT_WELL.W / 2 + r * 0.9;
  const hh = SLOT_WELL.H / 2 + r * 0.9;
  const p = new THREE.Vector3();
  const blocked = (x: number, z: number): boolean => {
    for (let pl = 0; pl < 2; pl++)
      for (let i = 0; i < 7; i++) {
        slotCenter(pl as 0 | 1, i, p);
        if (Math.abs(x - p.x) < hw && Math.abs(z - p.z) < hh) return true;
      }
    for (const s of tableSlabs) {
      const q = s.group.position;
      if (Math.abs(x - q.x) < hw && Math.abs(z - q.z) < hh) return true;
    }
    return false;
  };
  let d = dist;
  while (d > PEDESTAL.baseR + 0.12 + r && blocked(PED_X + ca * d, PED_Z + sa * d)) d -= 0.05;
  return { x: PED_X + ca * d, z: PED_Z + sa * d, d };
}

function rockGeometry(r: number, kind: number): THREE.BufferGeometry {
  const g = kind === 0 ? new THREE.DodecahedronGeometry(1, 0) : new THREE.IcosahedronGeometry(1, kind === 1 ? 0 : 1);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const jit = new Map<string, number>();
  const sx = 0.85 + Math.random() * 0.35;
  const sy = 0.62 + Math.random() * 0.28;
  const sz = 0.85 + Math.random() * 0.3;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const key = `${Math.round(x * 1000)},${Math.round(y * 1000)},${Math.round(z * 1000)}`;
    let s = jit.get(key);
    if (s === undefined) {
      s = 0.72 + Math.random() * 0.45;
      jit.set(key, s);
    }
    pos.setXYZ(i, x * s * sx * r, y * s * sy * r, z * s * sz * r);
  }
  g.computeVertexNormals();
  return g;
}

function rockMaterial(fx: FxScope, base: string, glow: FU, glowCol: CU): THREE.MeshStandardNodeMaterial {
  const m = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.94, metalness: 0 }));
  const grain = mx_noise_float(positionLocal.mul(16.0)).mul(0.5).add(0.5);
  m.colorNode = color(base).mul(grain.mul(0.45).add(0.7));
  const toAxis = vec3(PED_X, positionWorld.y, PED_Z).sub(positionWorld).normalize();
  const lit = max(dot(normalWorld, toAxis), 0.0);
  m.emissiveNode = glowCol.mul(lit.pow(1.6)).mul(glow).add(color(base).mul(0.05));
  return m;
}

/* ── THE SUPER SAIYAN GIANT ─────────────────────────────────────────────────────────────────────
   Goku's portrait as a towering figure in the haze, read through its ALPHA (the real spiky silhouette, not an
   oval). Ink-duotone body with the gi's orange kept underneath. `ssj` 0 → 1 ignites the hair: a gold front
   spreads from the forehead out to the tips of the spikes with a white-hot burning edge. The hair is found
   in-shader: dark pixels inside the silhouette whose neighbourhood is dark too (the pupils and the line art of
   the face sit in bright skin and stay black), in the upper half of the image. A second, additive, larger quad
   draws the Super Saiyan aura: flame tongues fed by the silhouette sampled below each pixel (so they lick UP),
   boiling fbm, vertical light spikes. ───────────────────────────────────────────────────────────────────── */
interface Giant {
  body: THREE.Mesh;
  aura: THREE.Mesh;
  reveal: FU;
  opacity: FU;
  ssj: FU;
  flame: FU;
  tremor: FU;
  glow: FU;
  width: number;
}

function makeSaiyanGiant(fx: FxScope, tex: THREE.Texture): Giant {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const aspect = img?.width && img?.height ? img.width / img.height : 0.83;
  const width = GIANT_H * aspect;
  const reveal = uniform(0);
  const opacity = uniform(0.95);
  const ssj = uniform(0);
  const flame = uniform(0);
  const tremor = uniform(0);
  const glow = uniform(0);
  const t = fx.vfx.simTime;

  // power-up tremor: the whole figure shivers ~30 times a second
  const jt = floor(t.mul(30.0));
  const jit = vec2(hash(jt).sub(0.5).mul(0.016), hash(jt.add(7.3)).sub(0.5).mul(0.01)).mul(tremor);

  /* body */
  const bodyMat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const q = uv().add(jit);
  const px = texture(tex, q);
  const a = px.a;
  const lum = luminance(px.rgb);
  const R = 0.022;
  const tapL = (dx: number, dy: number) => luminance(texture(tex, q.add(vec2(dx * R, dy * R))).rgb);
  const blur = DIRS8.map(([dx, dy]) => tapL(dx, dy))
    .reduce((acc, n) => acc.add(n), float(0))
    .mul(1 / 8);
  const region = smoothstep(0.5, 0.6, q.y);
  const hair = a.mul(smoothstep(0.24, 0.1, blur)).mul(region);
  // ignition front: from the forehead out to the tips
  const d = length(q.sub(vec2(0.48, 0.64)).mul(vec2(1.0, 0.9)));
  const on = step(0.001, ssj);
  const front = ssj.mul(0.52).add(0.04);
  const gold = hair.mul(smoothstep(front, front.sub(0.05), d)).mul(on);
  const burn = hair.mul(smoothstep(0.05, 0.0, abs(d.sub(front)))).mul(on).mul(step(ssj, 0.995));
  const flick = mx_noise_float(vec3(q.x.mul(14.0), q.y.mul(9.0).sub(t.mul(3.0)), 1.3)).mul(0.25).add(0.95);
  const hairCol = mix(color(SSJ_GOLD), color(SSJ_PALE), smoothstep(0.04, 0.55, lum)).mul(flick.mul(1.55));
  // ink duotone over the real colours (the orange gi still reads, dimmed into the haze)
  const duo = mix(color('#070A1C'), color('#FFD9A8'), smoothstep(0.06, 0.92, lum));
  const graded = px.rgb.pow(vec3(1.15, 1.15, 1.15)).mul(vec3(1.05, 0.88, 0.74));
  const tone = mix(graded, duo, 0.45).mul(0.82).add(color(SSJ_GOLD).mul(glow.mul(0.22)));
  // dissolve, rising from the bottom with a gold burning edge
  const n = mx_noise_float(vec3(q.x.mul(6.0), q.y.mul(8.0), 2.3)).mul(0.5).add(0.5);
  const field = q.y.mul(0.7).add(n.mul(0.3));
  const dv = reveal.mul(1.3).sub(0.15).sub(field);
  const vis = smoothstep(0.0, 0.04, dv);
  const dEdge = smoothstep(0.06, 0.0, abs(dv.sub(0.02))).mul(step(reveal, 0.999)).mul(step(0.001, reveal));
  const foot = smoothstep(0.0, 0.2, q.y);
  bodyMat.colorNode = mix(tone, hairCol, gold).add(color(WHITE).mul(burn.mul(4.0))).add(color(SSJ_GOLD).mul(dEdge.mul(3.0)));
  bodyMat.opacityNode = clamp(a.mul(vis).add(a.mul(dEdge)), 0.0, 1.0).mul(foot).mul(opacity);
  const body = new THREE.Mesh(new THREE.PlaneGeometry(width, GIANT_H), bodyMat);
  body.renderOrder = -2;
  body.frustumCulled = false;
  body.visible = false;
  body.position.copy(GIANT_AT);
  fx.add(body);

  /* aura */
  const S = 1.34;
  const auraMat = additive(fx);
  const au = uv().sub(0.5).mul(S).add(0.5).add(jit);
  const alphaAt = (dx: number, dy: number) => {
    const p = au.add(vec2(dx, dy));
    return texture(tex, p).a.mul(step(0.0, p.x)).mul(step(p.x, 1.0)).mul(step(0.0, p.y)).mul(step(p.y, 1.0));
  };
  const a0 = alphaAt(0, 0);
  const feed = alphaAt(0, -0.025)
    .mul(0.24)
    .add(alphaAt(0, -0.06).mul(0.21))
    .add(alphaAt(0, -0.1).mul(0.17))
    .add(alphaAt(0, -0.15).mul(0.12))
    .add(alphaAt(0.035, -0.035).mul(0.11))
    .add(alphaAt(-0.035, -0.035).mul(0.11))
    .add(alphaAt(0.05, 0.0).mul(0.08))
    .add(alphaAt(-0.05, 0.0).mul(0.08));
  const nA = mx_noise_float(vec3(au.x.mul(7.0), au.y.mul(3.2).sub(t.mul(2.6)), t.mul(0.4))).mul(0.5).add(0.5);
  const nB = mx_noise_float(vec3(au.x.mul(17.0), au.y.mul(7.0).sub(t.mul(5.0)), 3.1)).mul(0.5).add(0.5);
  const nf = nA.mul(0.7).add(nB.mul(0.3));
  const fv = feed.mul(nf.mul(0.9).add(0.45));
  const tongue = smoothstep(0.3, 0.62, fv);
  const spikes = smoothstep(0.72, 1.0, mx_noise_float(vec3(au.x.mul(30.0), au.y.mul(1.3).sub(t.mul(4.2)), 7.7)).mul(0.5).add(0.5)).mul(feed);
  const afoot = smoothstep(0.1, 0.28, au.y);
  auraMat.colorNode = mix(color('#FF8A00'), color(SSJ_PALE), smoothstep(0.55, 1.0, fv))
    .mul(1.45)
    .add(color(SSJ_PALE).mul(spikes.mul(1.1)));
  const outside = smoothstep(0.5, 0.05, a0);
  auraMat.opacityNode = tongue
    .mul(0.8)
    .add(spikes.mul(0.5))
    .mul(outside)
    .mul(afoot)
    .mul(flame)
    .mul(reveal)
    .min(1.0);
  const aura = new THREE.Mesh(new THREE.PlaneGeometry(width * S, GIANT_H * S), auraMat);
  aura.renderOrder = -1;
  aura.frustumCulled = false;
  aura.visible = false;
  aura.position.copy(GIANT_AT).add(new THREE.Vector3(0, 0, 0.05));
  fx.add(aura);
  return { body, aura, reveal, opacity, ssj, flame, tremor, glow, width };
}

/* ── THE KAMEHAMEHA ──────────────────────────────────────────────────────────────────────────────
   A tube along local +z (0 at the hands, 1 at the tip, scaled to the live length): white-hot core, cyan
   fresnel shell, a double helix wound round it and noise streaks racing forward in world units. The tip is a
   boiling bulbous head (fresnel sphere + turbulent shell) with a camera-facing glow card. ───────────────── */
interface KameBeam {
  group: THREE.Group;
  tube: THREE.Mesh;
  head: THREE.Group;
  card: THREE.Mesh;
  env: FU;
  len: FU;
}

function makeKameBeam(fx: FxScope): KameBeam {
  const env = uniform(0);
  const len = uniform(1);
  const t = fx.vfx.simTime;
  const TAU = Math.PI * 2;

  const tubeMat = additive(fx, THREE.FrontSide);
  const f = abs(dot(normalView, positionViewDirection));
  const u = uv().x;
  const along = uv().y.mul(len);
  const n1 = mx_noise_float(vec3(u.mul(10.0), along.mul(1.4).sub(t.mul(22.0)), 0.0)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(u.mul(23.0).add(t.mul(3.0)), along.mul(3.0).sub(t.mul(38.0)), 3.3)).mul(0.5).add(0.5);
  const helix = smoothstep(0.8, 1.0, sin(u.mul(TAU * 2).add(along.mul(2.2)).sub(t.mul(28.0))).mul(0.5).add(0.5));
  const hot = f.pow(6.0);
  tubeMat.colorNode = mix(color(KAME_DEEP).mul(1.4), color(KAME).mul(2.6), f.pow(0.8))
    .mul(n1.mul(0.5).add(0.65))
    .add(color(WHITE).mul(hot.mul(3.2)))
    .add(color(KAME_CORE).mul(helix.mul(1.6)));
  tubeMat.opacityNode = f
    .pow(0.9)
    .mul(0.85)
    .add(helix.mul(0.45))
    .add(n2.mul(f).mul(0.3))
    .mul(env)
    .min(1.0);
  const tg = new THREE.CylinderGeometry(1, 0.55, 1, 48, 1, true);
  tg.translate(0, 0.5, 0);
  tg.rotateX(Math.PI / 2);
  const tube = new THREE.Mesh(tg, tubeMat);
  tube.renderOrder = 28;
  tube.frustumCulled = false;
  tube.scale.set(0.001, 0.001, 0.01);

  const headMat = additive(fx, THREE.FrontSide);
  const hf = abs(dot(normalView, positionViewDirection));
  const boil = mx_noise_float(positionLocal.mul(3.4).add(vec3(t.mul(1.7), t.mul(-2.6), t.mul(4.2)))).mul(0.5).add(0.5);
  const veins = smoothstep(0.08, 0.0, abs(boil.sub(0.5)));
  headMat.colorNode = mix(color(KAME_DEEP).mul(1.6), color(KAME).mul(2.4), hf.pow(0.9))
    .add(color(WHITE).mul(hf.pow(5.0).mul(2.2)))
    .add(color(KAME_CORE).mul(veins.mul(1.6)));
  headMat.opacityNode = hf.pow(0.6).mul(boil.mul(0.4).add(0.7)).add(veins.mul(0.4)).mul(env).min(1.0);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 24), headMat);
  ball.renderOrder = 29;
  ball.frustumCulled = false;

  const cardMat = additive(fx);
  const cq = uv().sub(0.5).mul(2.0);
  const cr = length(cq);
  const glowR = smoothstep(1.0, 0.0, cr).pow(2.6);
  const rays = smoothstep(0.6, 1.0, mx_noise_float(vec3(cq.div(max(cr, 0.001)).mul(2.8), t.mul(6.0))).mul(0.5).add(0.5)).mul(smoothstep(1.0, 0.2, cr));
  cardMat.colorNode = mix(color(KAME), color(KAME_CORE), glowR).mul(2.2);
  cardMat.opacityNode = glowR.mul(0.5).add(rays.mul(0.35)).mul(env).min(1.0);
  const card = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), cardMat);
  card.renderOrder = 27;
  card.frustumCulled = false;
  card.scale.setScalar(2.6);

  const head = new THREE.Group();
  head.add(card, ball);
  head.scale.setScalar(0.001);
  const group = new THREE.Group();
  group.add(tube, head);
  group.visible = false;
  fx.add(group);
  return { group, tube, head, card, env, len };
}

/* ── Ultra Instinct aura: calm silver flame tongues licking up from the slab outline ─────────── */
interface Aura {
  mesh: THREE.Mesh;
  opacity: FU;
  lick: FU;
}

function makeUltraAura(fx: FxScope, intensity: number): Aura {
  const opacity = uniform(0);
  const lick = uniform(1);
  const inten = uniform(intensity);
  const time = fx.vfx.simTime;
  const cCore = uniform(new THREE.Color(UI_SILVER));
  const cTip = uniform(new THREE.Color(UI_TIP));
  const mat = additive(fx);
  const PW = SLAB.W + 0.8;
  const PH = SLAB.H + 1.0;
  const p = uv().sub(0.5).mul(vec2(PW, PH));
  const shimmer = mx_noise_float(vec3(p.y.mul(7.0).sub(time.mul(6.0)), p.x.mul(3.0), 1.7)).mul(0.012);
  const sd = max(abs(p.x).sub(SLAB.W / 2 + 0.012), abs(p.y).sub(SLAB.H / 2 + 0.012)).add(shimmer);
  const outside = step(0.0, sd);
  const line = smoothstep(0.02, 0.0, abs(sd));
  const field = mx_noise_float(vec3(p.x.mul(6.5), p.y.mul(2.4).sub(time.mul(2.8)), 0.0))
    .mul(0.35)
    .add(0.5)
    .add(mx_noise_float(vec3(p.x.mul(14.0), p.y.mul(5.0).sub(time.mul(4.4)), 5.3)).mul(0.15));
  const reach = mix(float(0.06), float(0.44), smoothstep(-0.2, SLAB.H / 2, p.y)).mul(lick);
  const k = clamp(sd.div(reach), 0.0, 1.0);
  const tongue = smoothstep(k.mul(0.8), k.mul(0.8).add(0.18), field).mul(float(1).sub(k)).mul(outside);
  mat.colorNode = mix(cCore, cTip, k).mul(inten).add(vec3(1, 1, 1).mul(line.mul(0.8)));
  mat.opacityNode = line.add(tongue.mul(0.7)).mul(opacity).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(PW, PH), mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, opacity, lick };
}

/* ── the ki orb: white core, cyan fresnel shell, electric veins + a camera-facing glow card ─── */
interface KiOrb {
  group: THREE.Group;
  halo: THREE.Mesh;
  env: FU;
  heat: FU;
}

function makeKiOrb(fx: FxScope, at: THREE.Vector3): KiOrb {
  const env = uniform(0);
  const heat = uniform(0);
  const time = fx.vfx.simTime;
  const ballMat = additive(fx, THREE.FrontSide);
  const f = abs(dot(normalView, positionViewDirection));
  const rim = float(1).sub(f);
  const n = mx_noise_float(positionLocal.mul(3.2).add(vec3(time.mul(2.1), time.mul(-3.4), time.mul(1.3))));
  const veins = smoothstep(0.09, 0.0, abs(n));
  const coreAmt = f.pow(mix(float(3.0), float(1.1), heat));
  ballMat.colorNode = mix(color(KAME).mul(2.2), color(KAME_CORE).mul(3.2), coreAmt).add(color(KAME_CORE).mul(veins.mul(2.5)));
  ballMat.opacityNode = rim.pow(1.4).mul(0.85).add(coreAmt.mul(0.9)).add(veins.mul(0.5)).mul(env).min(1.0);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), ballMat);
  ball.renderOrder = 28;
  ball.frustumCulled = false;

  const haloMat = additive(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const dir = q.div(max(r, 0.001));
  const glowR = smoothstep(1.0, 0.0, r).pow(3.0);
  const rays = smoothstep(0.62, 1.0, mx_noise_float(vec3(dir.mul(2.6), time.mul(5.0))).mul(0.5).add(0.5)).mul(smoothstep(1.0, 0.15, r));
  haloMat.colorNode = mix(color(KAME), color(KAME_CORE), glowR.mul(heat.mul(0.6).add(0.3))).mul(2.0);
  haloMat.opacityNode = glowR.mul(0.75).add(rays.mul(0.5)).mul(env).min(1.0);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
  halo.scale.setScalar(5.2);
  halo.renderOrder = 27;
  halo.frustumCulled = false;

  const group = new THREE.Group();
  group.add(halo, ball);
  group.position.copy(at);
  group.scale.setScalar(0.0001);
  fx.add(group);
  return { group, halo, env, heat };
}

/* ── THE SCOUTER (S2, DOM): the POV through a Saiyan scouter's green glass ────────────────────────
   A slanted lens over the left of the frame (scanlines, 1 px outline), a target reticle that locks on the
   pedestal, the five-digit power level and its alarm line; glitch, cracks and a shatter into glass shards.
   Built hidden; every change is a tween on the cutscene timeline (skip, ramps and the lab stepping follow). */
interface Scouter {
  wrap: HTMLDivElement;
  lens: HTMLDivElement;
  num: HTMLDivElement;
  alarm: HTMLDivElement;
  reticle: HTMLDivElement;
  cracks: SVGSVGElement;
  shards: HTMLDivElement[];
  shardDirs: { x: number; y: number; r: number }[];
}

const SVGNS = 'http://www.w3.org/2000/svg';
const LENS_CLIP = 'polygon(0% 0%, 100% 8%, 100% 92%, 0% 100%)';
const LENS_BG = 'linear-gradient(100deg, rgba(70,255,150,0.30) 0%, rgba(40,215,120,0.22) 55%, rgba(20,170,95,0.16) 100%)';
/** impact point of the crack (in % of the lens box) */
const CRACK_AT = [58, 46] as const;

function makeScouter(fx: FxScope): Scouter {
  const root = overlayRoot(fx);
  const top = BAR * 100 + 2.5;
  const h = 100 - BAR * 200 - 5;
  const wrap = el('div', { position: 'absolute', inset: '0', visibility: 'hidden' }, root);
  const box = { position: 'absolute', left: '2.5vw', top: `${top}vh`, width: '47vw', height: `${h}vh` };
  const lens = el('div', { ...box, clipPath: LENS_CLIP, background: LENS_BG, overflow: 'hidden' }, wrap);
  // scanlines + a slow sweep band
  el('div', { position: 'absolute', inset: '0', background: 'repeating-linear-gradient(0deg, rgba(0,30,10,0.22) 0 1px, transparent 1px 3px)' }, lens);
  const sweep = el(
    'div',
    { position: 'absolute', left: '0', right: '0', top: '-20%', height: '18%', background: 'linear-gradient(180deg, transparent, rgba(170,255,200,0.18), transparent)' },
    lens,
  );
  fx.tween(sweep, { top: '110%', duration: 0.9, ease: 'none', repeat: -1 });
  // range ticks along the left edge
  for (let i = 0; i < 9; i++)
    el('div', { position: 'absolute', left: '3%', top: `${12 + i * 9.5}%`, width: i % 2 ? '2.2%' : '4%', height: '1px', background: SCOUTER, opacity: '0.7' }, lens);
  // readout
  const read = el('div', { position: 'absolute', left: '10%', top: '11%', textAlign: 'left', fontFamily: OVERLAY_FONTS.mono }, lens);
  const lab = el('div', { fontSize: 'clamp(8px, 1.45vh, 14px)', letterSpacing: '0.24em', color: '#C8FFD6', opacity: '0.9' }, read);
  lab.textContent = 'LIVELLO DI POTENZA';
  const num = el(
    'div',
    {
      fontSize: `${h * 0.17}vh`,
      fontWeight: '700',
      lineHeight: '1',
      color: '#FF6A2A',
      letterSpacing: '0.04em',
      textShadow: '0 0 14px rgba(255,90,30,0.75)',
      marginTop: '0.25em',
    },
    read,
  );
  num.textContent = '00000';
  const alarm = el(
    'div',
    { fontSize: `${h * 0.065}vh`, fontWeight: '800', color: '#FFE15A', letterSpacing: '0.06em', marginTop: '0.3em', opacity: '0', textShadow: '0 0 10px rgba(255,200,40,0.8)' },
    read,
  );
  alarm.textContent = 'PIÙ DI 8000!';
  const sub = el('div', { fontSize: 'clamp(7px, 1.2vh, 12px)', letterSpacing: '0.2em', color: '#9CFFB8', opacity: '0.75', marginTop: '0.8em' }, read);
  sub.textContent = 'BERSAGLIO // PIEDISTALLO 00';

  // outline (follows the clip shape) + cracks
  const svg = document.createElementNS(SVGNS, 'svg');
  svg.setAttribute('viewBox', '0 0 100 100');
  svg.setAttribute('preserveAspectRatio', 'none');
  Object.assign(svg.style, { ...box, overflow: 'visible' });
  const outline = document.createElementNS(SVGNS, 'polygon');
  outline.setAttribute('points', '0.2,0.3 99.8,8.1 99.8,91.9 0.2,99.7');
  outline.setAttribute('fill', 'none');
  outline.setAttribute('stroke', SCOUTER);
  outline.setAttribute('stroke-width', '2');
  outline.setAttribute('vector-effect', 'non-scaling-stroke');
  svg.appendChild(outline);
  wrap.appendChild(svg);

  const cracks = document.createElementNS(SVGNS, 'svg');
  cracks.setAttribute('viewBox', '0 0 100 100');
  cracks.setAttribute('preserveAspectRatio', 'none');
  Object.assign(cracks.style, { ...box, opacity: '0' });
  let s = 7;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + r() * 0.5;
    let x = CRACK_AT[0];
    let y = CRACK_AT[1];
    const pts = [`${x},${y}`];
    const steps = 3 + Math.floor(r() * 3);
    for (let k = 0; k < steps; k++) {
      const len = 7 + r() * 14;
      const aa = a + (r() - 0.5) * 0.7;
      x += Math.cos(aa) * len;
      y += Math.sin(aa) * len * 1.6;
      pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const pl = document.createElementNS(SVGNS, 'polyline');
    pl.setAttribute('points', pts.join(' '));
    pl.setAttribute('fill', 'none');
    pl.setAttribute('stroke', '#EFFFF3');
    pl.setAttribute('stroke-width', i % 3 ? '1' : '2');
    pl.setAttribute('vector-effect', 'non-scaling-stroke');
    cracks.appendChild(pl);
  }
  wrap.appendChild(cracks);

  // target reticle (positioned on the pedestal when the shot starts)
  const reticle = el('div', { position: 'absolute', left: '0', top: '0', width: '16vh', height: '16vh', opacity: '0' }, wrap);
  const rs = document.createElementNS(SVGNS, 'svg');
  rs.setAttribute('viewBox', '-50 -50 100 100');
  Object.assign(rs.style, { width: '100%', height: '100%', overflow: 'visible' });
  const ring = document.createElementNS(SVGNS, 'circle');
  ring.setAttribute('r', '34');
  ring.setAttribute('fill', 'none');
  ring.setAttribute('stroke', SCOUTER);
  ring.setAttribute('stroke-width', '1.5');
  ring.setAttribute('stroke-dasharray', '10 6');
  rs.appendChild(ring);
  for (let i = 0; i < 3; i++) {
    const tri = document.createElementNS(SVGNS, 'polygon');
    tri.setAttribute('points', '0,-36 -6,-48 6,-48');
    tri.setAttribute('fill', '#FF6A2A');
    tri.setAttribute('transform', `rotate(${i * 120})`);
    rs.appendChild(tri);
  }
  reticle.appendChild(rs);
  gsap.set(reticle, { xPercent: -50, yPercent: -50 });

  // glass shards: triangles of the lens fanning out of the impact point
  const corners: [number, number][] = [
    [0, 0],
    [35, 2.8],
    [70, 5.6],
    [100, 8],
    [100, 50],
    [100, 92],
    [60, 95.2],
    [25, 98],
    [0, 100],
    [0, 50],
  ];
  const shards: HTMLDivElement[] = [];
  const shardDirs: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < corners.length; i++) {
    const p = corners[i]!;
    const q2 = corners[(i + 1) % corners.length]!;
    const sh = el(
      'div',
      { ...box, background: LENS_BG, clipPath: `polygon(${CRACK_AT[0]}% ${CRACK_AT[1]}%, ${p[0]}% ${p[1]}%, ${q2[0]}% ${q2[1]}%)`, visibility: 'hidden' },
      wrap,
    );
    el('div', { position: 'absolute', inset: '0', background: 'rgba(210,255,225,0.25)' }, sh);
    shards.push(sh);
    const cx = (CRACK_AT[0] + p[0] + q2[0]) / 3 - CRACK_AT[0];
    const cy = (CRACK_AT[1] + p[1] + q2[1]) / 3 - CRACK_AT[1];
    const l = Math.hypot(cx, cy) || 1;
    shardDirs.push({ x: (cx / l) * (30 + r() * 25), y: (cy / l) * (30 + r() * 25), r: (r() - 0.5) * 90 });
  }
  return { wrap, lens, num, alarm, reticle, cracks, shards, shardDirs };
}

const _fwd = new THREE.Vector3();
const _proj = new THREE.Vector3();

const ultraSurge: CinematicDef = {
  id: 'ultra-surge',
  title: 'SOGLIA ULTRA',
  subtitle: 'Goku — Ka… me… ha… me… HA!!',
  owner: 'goku',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, colors, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);
    const ORANGE = colors.primaryHex;
    const BLUE = mixHex(colors.secondaryHex, '#FFFFFF', 0.18);
    const top = pedestalTop.clone().setY(pedestalTop.y + 0.004);
    const core = ctx.rest.position.clone();
    const tmp = new THREE.Vector3();

    /* ── build everything up-front (invisible) so the pipelines compile during the prelude ───── */
    const column = makeColumn(fx, {
      radius: 0.84,
      core: '#FFE7A8',
      coreTop: '#FFC861',
      edge: GOLD,
      accent: ORANGE,
      edgeBoost: 1.9,
      swirl: 1.3,
      speed: 5.5,
      intensity: 0.9,
      hot: 0.25,
      centre: 0.14,
      order: 23,
    });
    const inner = makeColumn(fx, {
      radius: 0.15,
      core: WHITE,
      coreTop: SSJ_PALE,
      edge: GOLD_PALE,
      accent: GOLD_PALE,
      edgeBoost: 1,
      swirl: -2.2,
      speed: 9,
      intensity: 1.7,
      hot: 1.0,
      centre: 0.25,
      order: 24,
    });
    const streaks = makeStreaks(fx, 1.05, ORANGE);
    const giant = makeSaiyanGiant(fx, c.portrait.texture);
    const beam = makeKameBeam(fx);
    const scouter = makeScouter(fx);
    const auraFx = makeUltraAura(fx, 2.4);

    // the ki orb's stations, in the slab's rest frame (the slab is at rest while the cutscene is built)
    const orbHip = slabPoint(ctx, ORB_HIP_L[0], ORB_HIP_L[1], ORB_HIP_L[2], new THREE.Vector3());
    const orbBack = slabPoint(ctx, ORB_BACK_L[0], ORB_BACK_L[1], ORB_BACK_L[2], new THREE.Vector3());
    const orbFire = slabPoint(ctx, ORB_FIRE_L[0], ORB_FIRE_L[1], ORB_FIRE_L[2], new THREE.Vector3());
    const orb = makeKiOrb(fx, orbHip);
    beam.group.position.copy(orbFire);
    beam.group.lookAt(tmp.copy(orbFire).add(BEAM_DIR));

    // rocks start brown-grey with a faint warm rim; they catch real gold light at the Super Saiyan eruption
    const glow = uniform(0.25);
    const glowCol = uniform(new THREE.Color(GOLD_PALE));
    const goldLin = new THREE.Color(GOLD);
    const rockMats = [ROCK_A, ROCK_B, ROCK_C].map((col) => rockMaterial(fx, col, glow, glowCol));
    const rocks: Rock[] = ROCK_LAYOUT.map((l, i) => {
      const a = (l.a * Math.PI) / 180;
      const { x, z, d } = placeRock(a, l.d, l.r, tableSlabs);
      const surface = Math.abs(x) > 1.72 ? 0.045 : 0;
      const ci = i % 3;
      const mesh = new THREE.Mesh(rockGeometry(l.r, i % 3 === 2 ? 2 : i % 2), rockMats[ci]!);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.rotation.set(Math.random() * 6.28, Math.random() * 6.28, Math.random() * 6.28);
      const outer = new THREE.Group();
      outer.add(mesh);
      const startY = surface - l.r * 1.25;
      outer.position.set(x, startY, z);
      fx.add(outer);
      return {
        outer,
        inner: mesh,
        axis: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(),
        spin: (0.6 + Math.random() * 1.2) * (Math.random() < 0.5 ? -1 : 1),
        w: 2.2 + Math.random() * 1.6,
        ph: Math.random() * 6.28,
        k: 0.08 + Math.random() * 0.1,
        r: l.r,
        x,
        z,
        d,
        restY: surface + l.r * 0.5,
        startY,
        h: l.h,
        ts: 0.04 + i * 0.03 + Math.random() * 0.05,
        col: [ROCK_A, ROCK_B, ROCK_C][ci]!,
      };
    });

    /* per-frame: rock bob/spin, billboards, aura follows the slab, beam head (zero allocations) */
    const lift = { v: 0 };
    const bob = { v: 1 };
    const spinBoost = { v: 0 };
    const auraS = { s: 1.02 };
    const beamLen = { L: 0.01, r: 0.001, h: 0 };
    let auraOn = false;
    let clock = 0;
    const cam = fx.camera;
    fx.onUpdate((dt) => {
      clock += dt;
      for (let i = 0; i < rocks.length; i++) {
        const rk = rocks[i]!;
        rk.inner.position.y = Math.sin(clock * rk.w + rk.ph) * 0.035 * bob.v + lift.v * rk.k;
        rk.inner.rotateOnAxis(rk.axis, rk.spin * dt * (bob.v * 0.85 + 0.15) * (1 + spinBoost.v * 2.5));
      }
      orb.halo.quaternion.copy(cam.quaternion);
      giant.body.quaternion.copy(cam.quaternion);
      giant.aura.quaternion.copy(cam.quaternion);
      // the beam: tube length / radius, head at the tip, its glow card facing the lens
      beam.len.value = beamLen.L;
      beam.tube.scale.set(beamLen.r, beamLen.r, beamLen.L);
      beam.head.position.set(0, 0, beamLen.L);
      beam.head.scale.setScalar(Math.max(0.001, Math.min(0.78, 0.2 + beamLen.L * 0.07) * beamLen.h));
      beam.card.quaternion.copy(beam.group.quaternion).invert().multiply(cam.quaternion);
      if (auraOn) {
        slab.group.updateWorldMatrix(true, false);
        const m = auraFx.mesh;
        slab.group.matrixWorld.decompose(m.position, m.quaternion, m.scale);
        _fwd.set(0, 0, 1).applyQuaternion(m.quaternion);
        m.position.addScaledVector(_fwd, SLAB.D / 2 + 0.014);
        m.scale.multiplyScalar(auraS.s);
      }
    });

    /* ═════════ I · PRESAGIO ═══════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.07, exposure: 0.8, key: 0.3, duration: 0.45 });

    /* S1 · the ground tears and the stones float up */
    c.shot(0, QUAKE_A, { to: QUAKE_B, hold: T_S2, ease: 'sine.inOut', roll: 0.04, rollTo: -0.02 });
    tl.call(() => {
      rig.breathing = 0.3;
      fx.sfx('mythic_rumble', { volume: 0.75 });
      fx.key({ color: '#D8E1FF', intensity: 0.3, angle: 0.22, duration: 0.45 });
      fx.pedestalGlow(SILVER, 2.2, 0.4);
      fx.shake(0.22);
      fx.light([PED_X, 1.5, PED_Z + 1.4], { color: SILVER, intensity: 7, attack: 0.5, duration: 0.4, distance: 8 });
      fx.stream({
        rate: 180,
        duration: 1.5,
        count: 0,
        at: [PED_X, 0.05, PED_Z],
        ring: { radius: [0.9, 1.8] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.7, 1.7] },
        life: [0.55, 0.95],
        size: [0.04, 0.072],
        endScale: 0.55,
        color: [SILVER, WHITE, '#CBD6FF', GOLD_PALE],
        gravity: -2.6,
        drag: 0.6,
        shape: 'spark',
        stretch: 0.26,
        hot: 0.6,
        intensity: 4,
      });
      fx.stream({
        rate: 100,
        duration: 1.5,
        count: 0,
        at: [PED_X, 0.2, PED_Z],
        ring: { radius: [0.93, 0.97] },
        spread: [0.02, 0.09, 0.02],
        velocity: { dir: [0, 1, 0], cone: 0.15, speed: [0.35, 0.9] },
        life: [0.4, 0.7],
        size: [0.03, 0.05],
        endScale: 0.5,
        color: [WHITE, SILVER],
        gravity: -1.8,
        shape: 'spark',
        stretch: 0.22,
        intensity: 3.8,
      });
      // pebbles lifting with the rocks
      fx.stream({
        rate: 46,
        duration: 1.3,
        count: 0,
        at: [PED_X, 0.05, PED_Z],
        ring: { radius: [1.3, 2.8] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.25, 0.7] },
        life: [1.5, 2.0],
        size: [0.025, 0.06],
        endScale: 0.8,
        color: [ROCK_A, ROCK_B, ROCK_C, ROCK_DARK],
        gravity: -0.45,
        drag: 0.9,
        shape: 'shard',
        spin: [-5, 5],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 18,
        at: [PED_X, 0.08, PED_Z],
        ring: { radius: [1.32, 1.6] },
        velocity: { radial: [0.3, 0.9], dir: [0, 1, 0], cone: 0.5, speed: [0.05, 0.25] },
        life: [0.8, 1.2],
        size: [0.22, 0.42],
        endScale: 2.0,
        color: [DUST, DUST_DARK],
        drag: 1.8,
        gravity: -0.1,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.38,
      });
    }, [], 0);
    for (const [t, s] of [
      [0.2, 0.16],
      [0.42, 0.18],
      [0.66, 0.2],
      [0.86, 0.22],
    ] as const)
      tl.call(() => fx.shake(s), [], t);
    tl.call(() => fx.pedestalKick(10, 1.0), [], 0.3);
    tl.call(() => fx.sfx('vfx_impact', { volume: 0.22, rate: 0.62 }), [], 0.12);
    tl.call(() => fx.sfx('clash_crack', { volume: 0.18, rate: 0.7 }), [], 0.5);
    // the pin-spot stutters with the tremor (power surging through the vault's circuits)
    for (const [t, k] of [
      [0.18, 0.12],
      [0.22, 0.36],
      [0.38, 0.16],
      [0.41, 0.42],
      [0.62, 0.2],
      [0.65, 0.38],
    ] as const)
      tl.call(() => fx.key({ intensity: k, duration: 0.03 }), [], t);
    // the table slabs chatter
    tableSlabs.forEach((s, i) => {
      tl.call(() => fx.jolt(s.group, { height: 0.022, tilt: 0.035, duration: 0.3 }), [], 0.08 + ((i * 0.37) % 1) * 0.6);
    });
    // rocks tear out of the table, then float up and tumble
    for (const rk of rocks) {
      tl.call(() => {
        fx.burst({
          count: 6,
          at: [rk.x, rk.restY, rk.z],
          spread: [rk.r, 0.02, rk.r],
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.6, 1.8] },
          life: [0.4, 0.7],
          size: [0.02, 0.05],
          color: [rk.col, ROCK_DARK],
          gravity: 6,
          drag: 1,
          shape: 'shard',
          spin: [-9, 9],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: 3,
          at: [rk.x, rk.restY + 0.02, rk.z],
          spread: [rk.r * 0.8, 0.02, rk.r * 0.8],
          velocity: { dir: [0, 1, 0], cone: 1.3, speed: [0.15, 0.5] },
          life: [0.6, 1.0],
          size: [rk.r * 1.6, rk.r * 2.8],
          endScale: 1.8,
          color: [DUST, DUST_DARK],
          drag: 2,
          gravity: -0.15,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.45,
        });
        if (rk.r >= 0.12 && rk.d < 2.2)
          fx.crack([rk.x, rk.restY - rk.r * 0.5 + 0.004, rk.z], { radius: rk.r * 1.8, color: FISSURE, intensity: 0.6, duration: 0.9, scale: 3.5 });
      }, [], rk.ts);
      tl.fromTo(rk.outer.position, { y: rk.startY }, { y: rk.restY + rk.r * 0.9, duration: 0.14, ease: 'power2.out', immediateRender: false }, rk.ts);
      tl.to(rk.outer.position, { y: rk.restY + rk.h * 0.65, duration: 0.5, ease: 'power2.out' }, rk.ts + 0.14);
      tl.to(rk.outer.position, { y: rk.restY + rk.h, duration: 1.2, ease: 'sine.inOut' }, rk.ts + 0.64);
    }

    /* S2 · the scouter */
    c.shot(T_S2, SCOUT_A, { to: SCOUT_B, hold: T_S3 - T_S2, ease: 'sine.out' });
    tl.set(scouter.wrap, { visibility: 'visible' }, T_S2);
    tl.fromTo(scouter.wrap, { opacity: 0 }, { opacity: 1, duration: 0.06, ease: 'none', immediateRender: false }, T_S2);
    tl.call(() => {
      fx.sfx('ui_hover', { volume: 0.55, rate: 1.35 });
      fx.sfx('ui_click', { volume: 0.3, rate: 1.5, delay: 0.05 });
      fx.pedestalGlow(GOLD, 3.2, 0.5);
      fx.key({ color: '#FFE6B8', intensity: 0.55, angle: 0.24, duration: 0.4 });
      fx.light([PED_X, 1.2, PED_Z + 0.8], { color: GOLD, intensity: 9, attack: 0.4, duration: 0.5, distance: 6 });
    }, [], T_S2);
    // the reticle locks on the pedestal (projected with the live camera once the cut has landed)
    tl.call(() => {
      cam.updateMatrixWorld();
      _proj.set(PED_X, 1.05, PED_Z).project(cam);
      scouter.reticle.style.left = `${((_proj.x + 1) / 2) * 100}vw`;
      scouter.reticle.style.top = `${((1 - _proj.y) / 2) * 100}vh`;
    }, [], T_S2 + 0.03);
    tl.fromTo(scouter.reticle, { opacity: 0, scale: 2.4, rotation: -60 }, { opacity: 1, scale: 1, rotation: 0, duration: 0.3, ease: 'power3.out', immediateRender: false }, T_S2 + 0.04);
    tl.to(scouter.reticle, { rotation: 120, duration: 0.5, ease: 'none' }, T_S2 + 0.34);
    // the count: 00120 … 05250 … 08001
    const level = { n: 0 };
    const pad = (v: number) => String(Math.max(0, Math.min(99999, Math.floor(v)))).padStart(5, '0');
    const showLevel = () => (scouter.num.textContent = pad(level.n));
    tl.fromTo(level, { n: 0 }, { n: 1220, duration: 0.18, ease: 'power1.out', immediateRender: false, onUpdate: showLevel }, T_S2 + 0.04);
    tl.to(level, { n: 5250, duration: 0.1, ease: 'power2.in', onUpdate: showLevel }, T_S2 + 0.24);
    tl.to(level, { n: 8001, duration: 0.07, ease: 'power2.in', onUpdate: showLevel }, T_OVER - 0.07);
    for (let k = 0; k < 6; k++) tl.call(() => fx.sfx('stat_tick', { volume: 0.22, rate: 1.3 + k * 0.08 }), [], T_S2 + 0.05 + k * 0.06);
    // «PIÙ DI 8000!»
    tl.call(() => {
      fx.sfx('ui_denied', { volume: 0.45, rate: 1.2 });
      fx.flash(GOLD_PALE, 0.12, 0.15);
      fx.pedestalKick(14, 0.8);
      fx.shake(0.3);
      fx.key({ intensity: 1.1, duration: 0.05 });
      fx.burst({
        count: 60,
        at: top,
        spread: [0.6, 0.05, 0.6],
        velocity: { dir: [0, 1, 0], cone: 0.12, speed: [4, 9] },
        life: [0.3, 0.6],
        size: [0.025, 0.05],
        color: [WHITE, GOLD, GOLD_PALE],
        drag: 1.2,
        gravity: -2,
        shape: 'spark',
        stretch: 0.12,
        hot: 1,
        intensity: 3.5,
      });
    }, [], T_OVER);
    tl.fromTo(scouter.alarm, { opacity: 0, scale: 1.6 }, { opacity: 1, scale: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_OVER);
    tl.set(scouter.reticle, { opacity: 0.35 }, T_OVER + 0.05);
    tl.set(scouter.reticle, { opacity: 1 }, T_OVER + 0.09);
    c.caption(T_S2 + 0.05, { speaker: 'Vegeta', line: 'È più di ottomila!!', original: '8000以上だ…!!', cps: 38, hold: 0.14 });
    // overload: random digits, the lens jitters red, cracks… and it explodes
    const scramble = { n: 0 };
    tl.fromTo(
      scramble,
      { n: 0 },
      {
        n: 1,
        duration: T_SHATTER - T_GLITCH,
        ease: 'none',
        immediateRender: false,
        onUpdate: () => {
          scouter.num.textContent = pad(Math.random() * 99999);
        },
      },
      T_GLITCH,
    );
    tl.call(() => fx.sfx('vfx_glitch', { volume: 0.42, rate: 1.1 }), [], T_GLITCH);
    tl.set(scouter.lens, { filter: 'hue-rotate(-110deg) saturate(1.6)' }, T_GLITCH);
    tl.set(scouter.lens, { filter: 'none' }, T_GLITCH + 0.05);
    tl.set(scouter.lens, { filter: 'hue-rotate(-110deg) saturate(1.6)' }, T_GLITCH + 0.09);
    for (let k = 0; k < 6; k++) tl.set(scouter.wrap, { x: k % 2 ? -7 : 7, y: k % 2 ? 3 : -3 }, T_GLITCH + k * 0.024);
    tl.set(scouter.wrap, { x: 0, y: 0 }, T_SHATTER);
    tl.set(scouter.cracks, { opacity: 1 }, T_GLITCH + 0.07);
    tl.call(() => fx.sfx('clash_crack', { volume: 0.4, rate: 1.25 }), [], T_GLITCH + 0.07);
    // BOOM: the lens bursts into shards that fly off the screen
    tl.set([scouter.lens, scouter.cracks, scouter.num.parentElement!, scouter.reticle], { visibility: 'hidden' }, T_SHATTER);
    tl.set(scouter.wrap.querySelector('svg')!, { visibility: 'hidden' }, T_SHATTER);
    scouter.shards.forEach((sh, i) => {
      const d = scouter.shardDirs[i]!;
      tl.set(sh, { visibility: 'visible' }, T_SHATTER);
      tl.fromTo(
        sh,
        { x: 0, y: 0, rotation: 0, opacity: 1 },
        { x: `${d.x}vw`, y: `${d.y}vh`, rotation: d.r, opacity: 0, duration: 0.34, ease: 'power2.out', immediateRender: false },
        T_SHATTER,
      );
    });
    tl.set(scouter.wrap, { visibility: 'hidden' }, T_SHATTER + 0.36);
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.55, rate: 1.05 });
      fx.flash('#E9FFF0', 0.3, 0.12);
      fx.shake(0.45);
    }, [], T_SHATTER);

    /* ═════════ II · MANIFESTAZIONE ════════════════════════════════════════════════════════ */

    /* S3 · the giant in the haze: the scream, then Super Saiyan */
    c.shot(T_S3, GIANT_A, { to: GIANT_B, hold: T_S4 - T_S3, ease: 'sine.inOut', roll: -0.05, rollTo: 0.03 });
    tl.call(() => {
      rig.breathing = 0.4;
      fx.ambience(0.05, 0.1);
      fx.post('exposure', 0.85, 0.15);
      fx.key({ color: '#FFE3B0', intensity: 0.5, angle: 0.24, duration: 0.15 });
      fx.edgeGlow(GOLD, 0.18, 0.3);
      fx.sfx('vfx_aura', { volume: 0.7, rate: 0.85 });
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 1.15 });
    }, [], T_S3);
    tl.set([giant.body, giant.aura], { visible: true }, T_S3);
    tl.fromTo(giant.reveal, { value: 0 }, { value: 1, duration: 0.34, ease: 'power2.out', immediateRender: false }, T_S3);
    tl.fromTo(giant.body.scale, { x: 0.94, y: 0.94 }, { x: 1, y: 1, duration: 1.0, ease: 'power2.out', immediateRender: false }, T_S3);
    tl.fromTo(giant.tremor, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_S3 + 0.1);
    tl.fromTo(giant.flame, { value: 0 }, { value: 0.35, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_S3 + 0.08);
    c.focusLines(T_S3 + 0.06, { color: '#FFE7B0', inner: 0.4, opacity: 0.5, in: 0.08, hold: 0.62, out: 0.2 });
    // the scream builds: shivers and small gold crackles round the head
    const head = new THREE.Vector3(GIANT_AT.x - 0.08, GIANT_AT.y + GIANT_H * 0.2, GIANT_AT.z + 0.1);
    for (const t of [T_S3 + 0.12, T_S3 + 0.24, T_SSJ - 0.06]) tl.call(() => fx.shake(0.18), [], t);

    // ── SUPER SAIYAN ──
    tl.fromTo(giant.ssj, { value: 0 }, { value: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_SSJ);
    tl.to(giant.flame, { value: 1.15, duration: 0.1, ease: 'power2.out' }, T_SSJ);
    tl.to(giant.glow, { value: 0.5, duration: 0.08 }, T_SSJ);
    tl.to(giant.glow, { value: 0.15, duration: 0.5 }, T_SSJ + 0.1);
    tl.to(giant.tremor, { value: 0.35, duration: 0.3 }, T_SSJ + 0.05);
    c.ramp(T_SSJ + 0.02, 0.35, { in: 0.05, hold: 0.2, out: 0.25 });
    tl.call(() => {
      fx.sfx('mythic_thunder', { volume: 0.5, rate: 1.15 });
      fx.sfx('vfx_impact', { volume: 0.85, rate: 0.8 });
      fx.flash('#FFF2C8', 0.22, 0.14);
      fx.hitStop(0.06, 0.05);
      fx.shake(0.6);
      fx.fov(7);
      fx.post('exposure', 0.92, 0.2);
      fx.ambience(0.08, 0.12);
      fx.haze(GOLD, 0.16, 0.8);
      fx.key({ color: '#FFF1D8', intensity: 1.25, angle: 0.34, duration: 0.08 });
      fx.pedestalGlow(GOLD, 5, 0.1);
      fx.pedestalKick(18, 1.4);
      fx.light([PED_X, 1.3, PED_Z + 0.3], { color: '#FFE0A8', intensity: 18, duration: 0.9, distance: 7, ease: 'power2.in' });
      fx.light(head, { color: SSJ_GOLD, intensity: 30, duration: 0.7, distance: 9 });
      fx.crack(top, { radius: 1.2, color: GOLD, intensity: 2.2, duration: 1.4, scale: 3.6 });
      fx.shockwave([PED_X, 0.31, PED_Z], { color: GOLD, radius: 5.2, duration: 0.6, thickness: 0.05, intensity: 2.5 });
      fx.shockwave([PED_X, 0.02, PED_Z], { color: SSJ_PALE, radius: 7, duration: 0.8, thickness: 0.04, intensity: 2.2 });
      // Super Saiyan lightning round the giant's head and shoulders
      for (let k = 0; k < 4; k++) {
        const a0 = Math.PI * (0.15 + k * 0.24);
        const r0 = 1.2 + Math.random() * 0.4;
        tmp.set(head.x + Math.cos(a0) * r0, head.y + Math.sin(a0) * r0 * 0.9 - 0.4, head.z + 0.2);
        fx.bolt(tmp, [tmp.x + (Math.random() - 0.5) * 1.2, tmp.y - 0.6 - Math.random() * 0.6, tmp.z], {
          color: k % 2 ? SSJ_PALE : BLUE,
          segments: 9,
          jitter: 0.22,
          branches: 1,
          duration: 0.28,
          width: 0.03,
          intensity: 5,
        });
      }
      fx.burst({
        count: 90,
        at: top,
        ring: { radius: [0.7, 0.9] },
        velocity: { radial: [3, 7], dir: [0, 1, 0], cone: 0.4, speed: [0.5, 2] },
        life: [0.3, 0.6],
        size: [0.03, 0.06],
        color: [SSJ_PALE, GOLD, WHITE],
        drag: 2.5,
        gravity: 4,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.9,
        intensity: 3,
      });
      fx.burst({
        count: 80,
        at: top,
        spread: [0.6, 0.05, 0.6],
        velocity: { dir: [0, 1, 0], cone: 0.1, speed: [6, 13] },
        life: [0.35, 0.7],
        size: [0.025, 0.05],
        color: [WHITE, SSJ_PALE, GOLD],
        drag: 1.2,
        gravity: -2,
        shape: 'spark',
        stretch: 0.12,
        hot: 1,
        intensity: 3.5,
      });
      fx.burst({
        count: 34,
        at: [PED_X, 0.15, PED_Z],
        ring: { radius: [1.0, 1.4] },
        velocity: { radial: [2, 4.5], dir: [0, 1, 0], cone: 0.6, speed: [1.5, 3.5] },
        life: [0.5, 0.9],
        size: [0.03, 0.07],
        color: [ROCK_A, ROCK_B, ROCK_DARK],
        gravity: 7,
        drag: 1,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 1,
      });
      fx.burst({
        count: 26,
        at: [PED_X, 0.08, PED_Z],
        ring: { radius: [1.3, 1.6] },
        velocity: { radial: [1.5, 3.5] },
        life: [0.6, 1.0],
        size: [0.3, 0.6],
        endScale: 2.2,
        color: [DUST, DUST_DARK],
        drag: 2.5,
        gravity: -0.1,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.42,
      });
      // embers spiralling round the column while it burns
      fx.stream({
        rate: 48,
        duration: T_S5 - T_SSJ,
        count: 0,
        at: [PED_X, 1.2, PED_Z],
        ring: { radius: [1.05, 1.45] },
        spread: [0.02, 0.9, 0.02],
        velocity: { swirl: [1.2, 2.2], dir: [0, 1, 0], cone: 0.2, speed: [0.4, 0.9] },
        life: [0.5, 0.9],
        size: [0.016, 0.03],
        color: [GOLD, ORANGE, GOLD_PALE],
        shape: 'ember',
        intensity: 2.6,
      });
    }, [], T_SSJ);
    c.tableQuake(T_SSJ + 0.02, { height: 0.16, tilt: 0.1, duration: 0.55, stagger: 0.012 });
    // the gold column erupts out of the pedestal
    tl.to(column.env, { value: 1, duration: 0.04 }, T_SSJ);
    tl.to(inner.env, { value: 1, duration: 0.04 }, T_SSJ);
    tl.to(column.rise, { value: 1.15, duration: 0.22, ease: 'expo.out' }, T_SSJ);
    tl.to(inner.rise, { value: 1.15, duration: 0.16, ease: 'expo.out' }, T_SSJ);
    tl.to(column.mesh.scale, { x: 1, z: 1, duration: 0.18, ease: 'back.out(2)' }, T_SSJ);
    tl.to(inner.mesh.scale, { x: 1, z: 1, duration: 0.14, ease: 'back.out(2)' }, T_SSJ);
    tl.set(streaks.env, { value: 1 }, T_SSJ);
    tl.set(streaks.seed, { value: 2.3 }, T_SSJ);
    tl.fromTo(streaks.burst, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_SSJ);
    tl.set(streaks.seed, { value: 9.1 }, T_SSJ + 0.4);
    tl.fromTo(streaks.burst, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_SSJ + 0.4);
    tl.to(glow, { value: 0.85, duration: 0.1 }, T_SSJ);
    tl.to(glowCol.value, { r: goldLin.r, g: goldLin.g, b: goldLin.b, duration: 0.25 }, T_SSJ);
    tl.to(lift, { v: 1.3, duration: 0.1, ease: 'power2.out' }, T_SSJ);
    tl.to(lift, { v: 0, duration: 0.45, ease: 'sine.inOut' }, T_SSJ + 0.1);
    tl.to(spinBoost, { v: 1, duration: 0.1 }, T_SSJ);
    tl.to(spinBoost, { v: 0.3, duration: 0.5 }, T_SSJ + 0.1);
    for (const rk of rocks)
      tl.to(rk.outer.position, { x: PED_X + (rk.x - PED_X) * 1.08, z: PED_Z + (rk.z - PED_Z) * 1.08, duration: 0.6, ease: 'power2.out' }, T_SSJ);
    // the slab rises out of the pedestal inside the column
    reveal(ctx, tl, T_SSJ);
    enterFrom(ctx, tl, T_SSJ, { offset: [0, -0.95, 0], rot: [0.2, 0, 0], scale: 0.9, duration: 0.55, ease: 'power2.out' });
    tl.call(() => slab.pulse(2.2, 0.7), [], T_SSJ + 0.1);
    // the cut-in: Goku's eyes, the black hair turned gold by the duotone
    const ssjCut = c.cutIn(T_CUT, {
      focus: EYES_FOCUS,
      zoom: 0.15,
      from: 'right',
      y: 0.36,
      height: 0.25,
      slant: -7,
      look: 'color',
      colorA: '#3A2200',
      colorB: SSJ_GOLD,
      label: 'SUPER\nSAIYAN',
      sublabel: 'スーパーサイヤ人',
      labelFont: 'display',
      labelColor: '#FFF6D6',
      in: 0.1,
      hold: 0.3,
      out: 0.1,
      seed: 5,
    });
    // the black hair round the face turns gold in the band (lighten: skin and eye whites stay, only the dark
    // hair outside the face oval takes the gold)
    el(
      'div',
      {
        position: 'absolute',
        inset: '0',
        background: `radial-gradient(ellipse 27% 62% at 50% 62%, rgba(255,194,26,0) 72%, ${SSJ_GOLD} 100%)`,
        mixBlendMode: 'lighten',
      },
      ssjCut.window,
    );
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.25 });
      fx.sfx('vfx_lightning', { volume: 0.3, rate: 1.3 });
    }, [], T_CUT);
    // the giant burns away as the cut-in leaves
    tl.to(giant.reveal, { value: 0, duration: 0.3, ease: 'power2.in' }, T_S4 - 0.3);
    tl.set([giant.body, giant.aura], { visible: false }, T_S4 + 0.02);

    /* S4 · ka… me… ha… me… */
    c.shot(T_S4, KAME_A, { to: KAME_B, hold: T_S5 - T_S4, ease: 'sine.inOut', roll: 0.05, rollTo: 0.0 });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_charge', { volume: 1 });
      fx.edgeGlow(KAME_DEEP, 0.14, 0.4);
      fx.key({ color: '#FFE8C4', intensity: 0.75, angle: 0.26, duration: 0.3 });
      fx.post('exposure', 0.9, 0.3);
    }, [], T_S4);
    // the column calms to a veil: the energy is being gathered in the hands
    tl.to(column.env, { value: 0.32, duration: 0.3, ease: 'sine.inOut' }, T_S4);
    tl.to(inner.env, { value: 0.15, duration: 0.3, ease: 'sine.inOut' }, T_S4);
    tl.to(spinBoost, { v: 0, duration: 0.4 }, T_S4);
    // the slab turns towards the hip and draws back
    tl.to(slab.body.rotation, { x: -0.07, y: -0.24, duration: T_INHALE - T_S4, ease: 'sine.inOut' }, T_S4);
    tl.to(slab.body.position, { x: 0.06, z: -0.12, duration: T_INHALE - T_S4, ease: 'sine.inOut' }, T_S4);
    // typed in step with the four beats (one syllable every ~0.17 s) and gone before the cut to HA!!
    c.caption(T_KA[0] - 0.04, { speaker: 'Goku', line: 'Ka… me… ha… me…', original: 'か…め…は…め…', cps: 24, hold: 0.04 });
    tl.to(orb.env, { value: 1, duration: 0.06 }, T_KA[0]);
    tl.to(orb.group.position, { x: orbBack.x, y: orbBack.y, z: orbBack.z, duration: T_INHALE - T_KA[0], ease: 'sine.inOut' }, T_KA[0]);
    const KANA = ['か', 'め', 'は', 'め'] as const;
    T_KA.forEach((t, i) => {
      const s = 0.08 + i * 0.045;
      tl.to(orb.group.scale, { x: s, y: s, z: s, duration: 0.09, ease: 'back.out(3)' }, t);
      c.stamp(t, {
        text: KANA[i]!,
        font: 'cjk',
        x: 0.56 + i * 0.1,
        y: 0.3 + (i % 2) * 0.06,
        size: 0.12 + i * 0.018,
        color: i === 3 ? '#E8F8FF' : '#BFE9FF',
        enter: 'pop',
        hold: T_INHALE - t - 0.1,
        out: 0.12,
      });
      tl.call(() => {
        tmp.copy(orb.group.position);
        fx.sfx('card_whoosh', { volume: 0.16 + i * 0.04, rate: 1.5 - i * 0.1 });
        fx.burst({
          count: 14 + i * 4,
          at: tmp,
          ring: { radius: [0.3, 0.5], axis: 'z' },
          velocity: { radial: [-2.6, -1.8] },
          life: [0.13, 0.18],
          size: [0.014, 0.026],
          color: [KAME, KAME_CORE, WHITE],
          shape: 'spark',
          stretch: 0.04,
          intensity: 3.2,
        });
        fx.light(tmp, { color: KAME, intensity: 4 + i * 2.5, duration: 0.2, distance: 4 });
      }, [], t);
    });
    // inhale: the vault's energy is sucked into the hands, the key dies, the orb compresses to a white pearl
    tl.call(() => {
      tmp.copy(orb.group.position);
      fx.sfx('vfx_shadow', { volume: 0.32, rate: 1.4 });
      fx.burst({
        count: 90,
        at: tmp,
        ring: { radius: [1.3, 1.9], axis: 'z' },
        spread: [0.05, 0.05, 0.25],
        velocity: { radial: [-5.6, -4.4] },
        life: [0.26, 0.32],
        size: [0.018, 0.036],
        color: [SILVER, WHITE, KAME, GOLD_PALE],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_KA[3] + 0.04);
    tl.call(() => {
      fx.key({ intensity: 0.1, duration: 0.1 });
      fx.post('exposure', 0.8, 0.1);
      fx.fov(-3);
      fx.light(orbBack, { color: KAME, intensity: 10, attack: 0.08, duration: 0.1, distance: 5 });
    }, [], T_INHALE);
    tl.to(column.env, { value: 0, duration: 0.12 }, T_INHALE);
    tl.to(inner.env, { value: 0, duration: 0.1 }, T_INHALE);
    tl.set(streaks.env, { value: 0 }, T_INHALE);
    tl.to(orb.group.scale, { x: 0.13, y: 0.13, z: 0.13, duration: 0.09, ease: 'power3.in' }, T_INHALE);
    tl.to(orb.heat, { value: 1, duration: 0.09 }, T_INHALE);

    /* S5 · HA!!! */
    c.shot(T_S5, HA_A, { to: HA_B, hold: T_S6 - T_S5, ease: 'expo.out', roll: -0.06, rollTo: -0.02 });
    tl.call(() => {
      fx.ambience(0.05, 0.05);
      fx.key({ intensity: 0.12, duration: 0.05 });
    }, [], T_S5);
    // the hands thrust the pearl in front of the chest…
    tl.to(orb.group.position, { x: orbFire.x, y: orbFire.y, z: orbFire.z, duration: T_HA - T_S5, ease: 'power3.in' }, T_S5);
    tl.to(slab.body.rotation, { x: 0.06, y: 0.02, duration: 0.06, ease: 'power4.out' }, T_HA - 0.04);
    tl.to(slab.body.position, { x: 0, z: 0.1, duration: 0.06, ease: 'power4.out' }, T_HA - 0.04);
    // …and HA!!!
    tl.to(orb.group.scale, { x: 0.3, y: 0.3, z: 0.3, duration: 0.05, ease: 'power2.out' }, T_HA);
    tl.to(orb.env, { value: 0, duration: 0.1 }, T_HA + 0.03);
    tl.call(() => fx.remove(orb.group), [], T_HA + 0.14);
    tl.set(beam.group, { visible: true }, T_HA);
    tl.set(beam.env, { value: 1 }, T_HA);
    tl.fromTo(beamLen, { L: 0.05, r: 0.05 }, { r: 0.5, duration: 0.07, ease: 'power3.out', immediateRender: false }, T_HA);
    tl.to(beamLen, { L: BEAM_LEN, duration: T_BEAM_END - T_HA - 0.06, ease: 'power1.in' }, T_HA);
    tl.fromTo(beamLen, { h: 0 }, { h: 1, duration: 0.1, ease: 'back.out(2)', immediateRender: false }, T_HA);
    tl.to(beamLen, { r: 0.62, duration: 0.25, ease: 'sine.inOut' }, T_HA + 0.07);
    tl.to(beam.env, { value: 0, duration: 0.12, ease: 'power2.in' }, T_BEAM_END);
    tl.set(beam.group, { visible: false }, T_BEAM_END + 0.12);
    c.ramp(T_HA + 0.05, 0.25, { in: 0.05, hold: 0.3, out: 0.3 });
    c.stamp(T_HA + 0.02, {
      text: '波ーッ!!',
      font: 'cjk',
      x: 0.71,
      y: 0.74,
      size: 0.2,
      rotate: -7,
      color: '#EAFBFF',
      enter: 'slam',
      hold: 0.3,
      out: 0.12,
    });
    c.caption(T_HA + 0.04, { speaker: 'Goku', line: 'HA!!!', original: '波ーッ!!', cps: 0, hold: 0.3 });
    tl.call(() => {
      fx.sfx('mythic_laser', { volume: 0.85, rate: 0.72 });
      fx.sfx('mythic_explosion', { volume: 0.45, rate: 1.1 });
      fx.flash('#DFF6FF', 0.32, 0.12);
      fx.hitStop(0.05, 0.05);
      fx.shake(0.75);
      fx.fov(9);
      fx.post('chroma', 0.012, 0.03);
      fx.edgeGlow(KAME, 0.4, 0.1);
      fx.haze(KAME, 0.6, 0.9);
      fx.ambience(0.22, 0.05);
      fx.pedestalGlow(KAME, 5, 0.05);
      fx.light(orbFire, { color: KAME, intensity: 40, duration: 0.8, distance: 12 });
      tmp.copy(orbFire).addScaledVector(BEAM_DIR, 3.5);
      fx.light(tmp, { color: KAME_CORE, intensity: 30, duration: 0.7, distance: 9 });
      fx.sphere(orbFire, { mode: 'shell', radius: 0.9, duration: 0.22, color: KAME, intensity: 0.8 });
      fx.shockwave(orbFire, { color: KAME_CORE, radius: 2.6, duration: 0.4, thickness: 0.05, facing: 'camera', intensity: 2.4 });
      slab.pulse(3, 0.5);
      // spray of cyan sparks back off the hands
      fx.burst({
        count: 70,
        at: orbFire,
        spread: 0.08,
        velocity: { dir: [0, 0.2, -1], cone: 1.1, speed: [3, 8] },
        life: [0.2, 0.45],
        size: [0.02, 0.04],
        color: [KAME, KAME_CORE, WHITE],
        drag: 2,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.9,
        intensity: 3.2,
      });
    }, [], T_HA);
    tl.call(() => fx.post('chroma', 0, 0.4), [], T_HA + 0.12);
    c.tableQuake(T_HA + 0.04, { height: 0.12, tilt: 0.08, duration: 0.5, stagger: 0.02 });
    tl.to(spinBoost, { v: 1.2, duration: 0.1 }, T_HA);
    tl.to(lift, { v: 0.9, duration: 0.1, ease: 'power2.out' }, T_HA);
    tl.to(lift, { v: 0, duration: 0.5, ease: 'sine.inOut' }, T_HA + 0.1);
    // dust ripped off the travertine under the beam, front by front
    for (let k = 0; k < 4; k++) {
      const z = orbFire.z + 0.8 + k * 0.8;
      tl.call(() => {
        fx.burst({
          count: 12,
          at: [orbFire.x, 0.06, z],
          spread: [0.5, 0.02, 0.3],
          velocity: { dir: [0, 1, 0.6], cone: 0.7, speed: [0.6, 1.8] },
          life: [0.5, 0.8],
          size: [0.25, 0.5],
          endScale: 2.2,
          color: [DUST, DUST_DARK],
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.45,
        });
      }, [], T_HA + 0.03 + k * 0.05);
    }
    // the recoil: the beam shoves the slab back, then it rights itself
    tl.to(slab.body.position, { z: -0.14, duration: 0.08, ease: 'power3.out' }, T_HA + 0.02);
    tl.to(slab.body.rotation, { x: -0.06, y: 0, duration: 0.08, ease: 'power3.out' }, T_HA + 0.02);
    tl.to(slab.body.position, { x: 0, y: 0, z: 0, duration: 0.42, ease: 'power2.inOut' }, T_HA + 0.2);
    tl.to(slab.body.rotation, { x: 0, y: 0, z: 0, duration: 0.42, ease: 'power2.inOut' }, T_HA + 0.2);
    tl.call(() => {
      fx.remove(column.mesh);
      fx.remove(inner.mesh);
      fx.remove(streaks.mesh);
    }, [], T_HA + 0.2);

    /* ═════════ III · HERO FRAME ═══════════════════════════════════════════════════════════ */

    /* S6 · Ultra Instinct: silence, silver */
    c.shot(T_S6, SHOT.hero({ yaw: -10, pitch: -12, dist: 3.5, fov: 44 }), { to: SHOT.mythic(), hold: T_SETTLE - T_S6 + 0.15, ease: 'sine.inOut' });
    tl.call(() => fx.remove(beam.group), [], T_S6);
    tl.call(() => {
      rig.breathing = 0.25;
      fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.7 });
      fx.sfx('vfx_frost', { volume: 0.18, rate: 1.4 });
      fx.post('exposure', 0.95, 0.3);
      fx.post('saturation', 0.92, 0.3);
      fx.edgeGlow(SILVER, 0.1, 0.4);
      fx.ambience(0.16, 0.3);
      fx.key({ color: '#E6ECFF', intensity: 1.0, angle: 0.24, duration: 0.25 });
      fx.pedestalGlow(SILVER, 2.2, 0.3);
      fx.haze(SILVER, 0.12, 0.6);
      auraFx.mesh.visible = true;
      auraOn = true;
      // heat-haze motes drifting up round the silhouette (spawned behind the slab plane)
      fx.stream({
        rate: 50,
        duration: T_HERO + 0.4 - T_S6,
        count: 0,
        at: [core.x, core.y, core.z - 0.12],
        ring: { radius: [0.62, 0.98], axis: 'z' },
        velocity: { dir: [0, 1, 0], cone: 0.15, speed: [0.25, 0.6] },
        life: [0.4, 0.7],
        size: [0.012, 0.022],
        endScale: 0.4,
        color: [UI_SILVER, WHITE, UI_TIP],
        drag: 0.5,
        gravity: -0.4,
        shape: 'spark',
        stretch: 0.12,
        intensity: 2.2,
      });
    }, [], T_S6);
    // the stones hang perfectly still (the calm of Ultra Instinct)…
    tl.to(bob, { v: 0, duration: 0.3, ease: 'power2.out' }, T_S6);
    tl.to(spinBoost, { v: 0, duration: 0.2 }, T_S6);
    // …the slab hovers a hair above its rest pose and floats down
    tl.fromTo(
      slab.group.position,
      { y: core.y + 0.12 },
      { y: core.y, duration: T_HERO - T_S6, ease: 'sine.inOut', immediateRender: false },
      T_S6,
    );
    tl.to(auraFx.opacity, { value: 0.65, duration: 0.25, ease: 'power2.out' }, T_S6);
    tl.fromTo(auraFx.lick, { value: 0.4 }, { value: 1, duration: 0.4, ease: 'sine.out', immediateRender: false }, T_S6);
    const vert = c.stamp(T_S6 + 0.12, {
      text: '身勝手の極意',
      font: 'cjk',
      x: 0.84,
      y: 0.5,
      size: 0.07,
      color: '#DCE4FF',
      enter: 'fade',
      hold: 0.75,
      out: 0.25,
    });
    vert.innerHTML = Array.from('身勝手の極意').join('<br>');
    vert.style.lineHeight = '1.08';
    vert.style.textShadow = '0 0 18px rgba(175,196,255,0.7)';

    // HERO FRAME: it touches down, the aura flares once and gravity comes back
    c.heroFrame(T_HERO, { color: GOLD_PALE, flareColor: '#EAF0FF', freeze: 0.08 });
    tl.call(() => {
      fx.sfx('mythic_star', { volume: 0.45, rate: 0.9 });
      fx.sfx('card_place', { volume: 0.4, rate: 0.85 });
      fx.beam([PED_X, core.y + SLAB.H / 2 + 0.04, PED_Z], [PED_X, COL_H, PED_Z], { color: SILVER, width: 0.14, duration: 0.26, attack: 0.02, intensity: 3.5 });
      // a soft silver kick from the front (heroFrame already floods the slab with its warm key + flash: a light
      // inside the slab and a big ambience bump washed the whole frame out for a few frames)
      tmp.set(core.x, core.y + 0.2, core.z + 1.6);
      fx.light(tmp, { color: SILVER, intensity: 5, duration: 0.4, distance: 5 });
      fx.shake(0.25);
      fx.ambience(0.2, 0.5);
      // embers drifting down behind the slab
      fx.burst({
        count: 32,
        at: [PED_X, 2.7, PED_Z - 0.45],
        spread: [1.6, 0.6, 0.25],
        velocity: { dir: [0, -1, 0], cone: 0.6, speed: [0.1, 0.4] },
        life: [0.8, 1.3],
        size: [0.015, 0.03],
        color: [GOLD, ORANGE, SILVER, BLUE],
        gravity: 1.2,
        drag: 1.5,
        shape: 'ember',
        intensity: 2.6,
      });
    }, [], T_HERO);
    tl.to(auraFx.opacity, { value: 0.72, duration: 0.05 }, T_HERO);
    tl.to(auraFx.lick, { value: 1.3, duration: 0.08, ease: 'power2.out' }, T_HERO);
    tl.to(auraS, { s: 1.1, duration: 0.4, ease: 'power2.out' }, T_HERO);
    tl.to(auraFx.opacity, { value: 0, duration: 0.45, ease: 'power2.out' }, T_HERO + 0.06);
    tl.call(() => {
      auraOn = false;
      fx.remove(auraFx.mesh);
    }, [], T_HERO + 0.55);
    tl.to(glow, { value: 0.25, duration: 0.3 }, T_HERO);

    // the rocks drop and crumble on the table
    let landed = false;
    for (const rk of rocks) {
      const tDrop = T_HERO + 0.04 + Math.random() * 0.08;
      const fall = Math.sqrt((2 * (rk.h + rk.r * 0.4)) / G);
      tl.to(rk.outer.position, { y: rk.restY, duration: fall, ease: 'power2.in' }, tDrop);
      tl.call(() => {
        fx.remove(rk.outer);
        if (!landed) {
          landed = true;
          fx.sfx('vfx_impact', { volume: 0.3, rate: 1.3 });
        }
        fx.burst({
          count: 12,
          at: [rk.x, rk.restY, rk.z],
          spread: rk.r * 0.6,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.8, 2.2] },
          life: [0.4, 0.7],
          size: [rk.r * 0.25, rk.r * 0.5],
          color: [rk.col, ROCK_DARK],
          gravity: 9,
          drag: 1,
          shape: 'shard',
          spin: [-10, 10],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: 4,
          at: [rk.x, rk.restY, rk.z],
          spread: rk.r * 0.5,
          velocity: { dir: [0, 1, 0], cone: 1.4, speed: [0.3, 0.8] },
          life: [0.5, 0.9],
          size: [rk.r * 1.6, rk.r * 3],
          endScale: 2,
          color: [DUST, DUST_DARK],
          gravity: -0.2,
          drag: 2,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.5,
        });
      }, [], tDrop + fall);
    }

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default ultraSurge;
