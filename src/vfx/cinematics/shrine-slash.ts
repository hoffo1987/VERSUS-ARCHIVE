import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  color,
  abs,
  min,
  max,
  dot,
  exp,
  sin,
  length,
  fract,
  smoothstep,
  step,
  mix,
  texture,
  time,
  hash,
  screenCoordinate,
  mx_noise_float,
  instancedBufferAttribute,
  normalWorld,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { Voice } from '../../engine/AudioManager';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, slabPoint, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el, OVERLAY_FONTS, portraitPoint } from '../cutscene';
import { SLAB, PEDESTAL } from '../../engine/layout';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  RYŌIKI TENKAI // FUKUMA MIZUSHI — Ryomen Sukuna (Jujutsu Kaisen)      ~6.3 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.7 s for the frozen silence, the hit-stops and the speed ramp)
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  «IL DITO»  Macro, low over the pedestal disc, slight dutch, creeping in. The vault is black but
 *                for one cold cone. On the disc lies ONE OF THE TWENTY FINGERS: a withered, mummified finger
 *                (procedural lathe, knuckle creases, black nail, cursed veins that throb red) bound by a paper
 *                ofuda sealed 「封印」. The seal catches fire (TSL burn front with an ember edge) — the finger
 *                twitches — and crumbles from the nail back into red ash: the cursed energy pours upward.
 *                SFX: low mythic_rumble, a small vfx_flame (the seal), vfx_shadow (the crumble).
 *  S2 1.00–1.86  «QUATTRO OCCHI»  Frontal medium at slab height, pushing in. Out of the rising red smoke, where
 *                the slab will be, TWO PAIRS of red eyes open (the vessel's second set of eyes under the first).
 *                Caption: «Conosci il tuo posto, sciocco.» (身の程を弁えろ 痴れ者が). One red glint runs across the
 *                dark — the blade you never see (mythic_sword_draw). Fighting-game CUT-IN on the true form's face
 *                (the bone mask and its little red eyes, the grin) «領域展開» — fukuma mizushi; the eyes of the
 *                art flare red inside the band.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.86–2.70  «FUKUMA MIZUSHI»  Hard cut to a wide, low frontal shot: the MALEVOLENT SHRINE rises from behind
 *                the table (upturned roofs, horns, the fanged maw, heaps of skulls and bones, trophies on the
 *                eaves, blood light burning through every socket) and SUKUNA HIMSELF looms over its roof — a
 *                giant woodcut (ink apparition: black line art on a blood moon). The slabs on the table shiver.
 *                SFX: mythic_portal (low) + rumble, clash_standoff.
 *  S4 2.70–3.76  «DOMINIO SENZA BARRIERA»  The domain cuts EVERYTHING in its range, continuously:
 *                S4a 2.70–3.22 low over P1's row: near-invisible cuts rain on the slabs (they jump as they are
 *                      sliced), the air flickers with hairlines, the basalt is scarred.
 *                S4b 3.22–3.76 top-down crane, slowly turning: the cuts accelerate and the table is carved into
 *                      a lattice of glowing scars (instanced CUT FIELD: every cut leaves an after-image that
 *                      fades from bone-white to ember red), the pedestal disc is cut too. Rumble builds.
 *
 *  III · TAGLIO & HERO FRAME
 *  S5 3.76–4.40  «解 · 捌»  STOP. Hard cut to a close frontal shot, every sound cut, time frozen (the sparks hang
 *                in the air), the image drained. A faint hairline X is already there. Silent CUT-IN on the
 *                second mouth of the true form (the belly grin, with the art's own white slash) «解».
 *                Then DISMANTLE (bone) and CLEAVE (blood): two colossal crossing strokes, hit-stop, the shrine
 *                and the giant are sliced into four wedges and the slab is carved out of the crossing in a burst
 *                of bone dust. SPEED RAMP 0.3× as the wedges drift apart, the camera blown back.
 *  S6 4.40–4.98  «■開 — FUGA»  Low three-quarter from below: fire gathers over the slab into a bow with an arrow
 *                nocked at the sliced temple's roof, «■開» slammed in; the arrow is loosed, a white-hot streak,
 *                and the roof detonates — fire dome and column, the burn front eats the wedges, skulls and all.
 *  S7 4.98–6.30  Hard cut to the low hero angle: the slab backlit by the burning domain, HERO FRAME + title at
 *                5.04, embers drifting; the camera rises to the mythic pose; the four eyes flash once on the slab
 *                and a dry «tac» — the blade is sheathed. settle 6.02 → 6.24.
 *
 *  Source nods: Sukuna's fingers, the cursed objects sealed by talismans (the series' first image) · the vessel's
 *  second pair of eyes · «Know your place, fool» · Domain Expansion: Malevolent Shrine (the skull-heaped temple, a
 *  domain WITHOUT a barrier that slices everything in range) · Dismantle 解 / Cleave 捌 · Fuga «■開», the flame
 *  arrow · the Heian true form (bone mask, four eyes, the mouth on the belly).
 */

type FU = THREE.UniformNode<'float', number>;

const BLOOD_REF = '#C1121F';
const BONE = '#F2E8DC';
const ASH = '#BDB2A2';
const DEEP = '#2A0206';
const HAZE = '#4A0710';
const HOT = '#FF6A52';
/** Fuga's flame: hotter and yellower than the domain's blood, so the arrow reads as fire, not a cut. */
const FLAME = '#FF7A1F';
const FLAME_HOT = '#FFC266';
const CHAR = '#2A140C';

/* ── timeline anchors (seconds, from the end of the director prelude) ── */
// S1 · the finger
const T_IGNITE = 0.3;
const T_TWITCH = 0.52;
const T_CRUMBLE = 0.68;
// S2 · four eyes
const T_S2 = 1.0;
const T_EYES = 1.06;
const T_GLINT = 1.44;
const T_CUTIN_FACE = 1.5;
// S3 · the shrine
const T_S3 = 1.86;
// S4 · the flurry
const T_S4A = 2.7;
const T_S4B = 3.22;
const FLURRY_START = 2.74;
const FLURRY_END = 3.72;
// S5 · stop, dismantle, cleave
const STOP = 3.76;
const T_CUTIN_BELLY = 3.8;
const CUT1 = 4.14;
const CUT2 = 4.19;
// S6 · fuga
const T_S6 = 4.4;
const OPEN = 4.44;
const LOOSE = 4.62;
const FLIGHT = 0.13;
const FUGA = LOOSE + FLIGHT;
// S7 · hero
const T_S7 = 4.98;
const T_HERO = 5.04;
const T_EYES_END = 5.5;
const SETTLE = 6.02;

/* ── camera ── */
/** S2: the slab's height, frontal, in the dark. */
const EYES_A = orbit({ yaw: 0, pitch: 1, dist: 3.15, fov: 36 });
const EYES_B = orbit({ yaw: 0, pitch: 2, dist: 2.1, fov: 34 });
/** S3: wide and low, the shrine rising behind the pedestal, the giant over its roof. */
const WIDE_A = orbit({ target: [0, 4.5, -3.0], yaw: -4, pitch: -11, dist: 7.9, fov: 56 });
const WIDE_B = orbit({ target: [0, 4.6, -3.0], yaw: 2, pitch: -10, dist: 7.0, fov: 56 });
/** S4a: low over P1's row. */
const OVER_A = SHOT.overTable(-1, { dist: 6.3, pitch: 10, yaw: -60 });
const OVER_B = SHOT.overTable(-1, { dist: 5.4, pitch: 8, yaw: -52 });
/** S4b: top-down crane, turning. */
const CRANE_A = SHOT.crane({ yaw: 24, pitch: 79, dist: 6.9, fov: 48 });
const CRANE_B = SHOT.crane({ yaw: -6, pitch: 75, dist: 5.7, fov: 48 });
/** S5: the held breath (lined up with the shrine's maw). */
const CREEP_A: CameraPose = { position: [0, 1.62, 3.62], target: [0, 1.45, -0.55], fov: 40 };
const CREEP_B: CameraPose = { position: [0, 1.6, 3.42], target: [0, 1.45, -0.55], fov: 39 };
/** Blown back by the dismantle. */
const BLOWN: CameraPose = { position: [0, 1.9, 5.0], target: [0, 1.5, -0.55], fov: 45 };
/** S6: low three-quarter, the slab in front, the shrine's roof above in the back. */
const FUGA_A = orbit({ target: [0, 2.0, -1.0], yaw: -17, pitch: -6, dist: 4.5, fov: 50 });
const FUGA_B = orbit({ target: [0, 2.1, -1.0], yaw: -12, pitch: -5, dist: 4.1, fov: 50 });
/** S7: low hero angle. */
const HERO_A = SHOT.hero({ yaw: 9, pitch: -8, dist: 3.9, fov: 46 });

/* ── the dismantle X (screen-plane angles, crossing at the slab centre) ── */
const XA = 0.6;
const XB = -0.6;

/* ── Malevolent Shrine backdrop ──
   Designed in "slab-plane units": world units at the slab's depth, relative to the slab centre
   (the slab spans x ±0.5, y ±0.8). The plane sits far behind the table and is scaled so that,
   seen from the mythic camera, the design lines up with the slab (the maw frames it). */
const SH_Z = -7;
const MYTHIC_CAM = { y: 1.75, z: 4.4 };
const SLAB_C = { y: PEDESTAL.slabY, z: PEDESTAL.z };
const SH_S = (MYTHIC_CAM.z - SH_Z) / (MYTHIC_CAM.z - SLAB_C.z);
const SH_YC = MYTHIC_CAM.y + (SLAB_C.y - MYTHIC_CAM.y) * SH_S;
const DX0 = -3.7;
const DX1 = 3.7;
const DY0 = -2.0;
const DY1 = 2.35;
/** Design height of the lattice windows: where the Fuga arrow strikes and the burn front starts. */
const ROOF_Y = 1.39;

/* ── portrait calibration (public/assets/portraits/sukuna.webp, 640 × 768, fractions from top-left) ── */
/** Between the eyes: the bone mask on the left, the open eye on the right. */
const FACE_FOCUS: readonly [number, number] = [0.47, 0.36];
/** The little red eyes in the bone mask and the open eye. */
const IMG_EYES: readonly (readonly [number, number, number])[] = [
  [0.367, 0.322, 0.03],
  [0.392, 0.38, 0.026],
  [0.558, 0.361, 0.034],
];
/** The second mouth on the belly, with the art's own white slash through it. */
const BELLY_FOCUS: readonly [number, number] = [0.515, 0.884];
/** Slab-local eyes (two pairs): the open eye + the mask's eyes, as fitted in the slab window. */
const SLAB_EYES: readonly (readonly [number, number, number, number])[] = [
  [-0.097, 0.061, 0.2, 0],
  [0.044, 0.04, 0.2, 0],
  [-0.088, -0.035, 0.13, 0.06],
  [0.04, -0.05, 0.13, 0.06],
];

/* ── deterministic choreography RNG (curated layout; particles stay random) ── */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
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

/** Orientation of a camera pose (to lay screen-plane strokes before the rig has moved the camera). */
function poseQuaternion(p: CameraPose, out = new THREE.Quaternion()): THREE.Quaternion {
  const m = new THREE.Matrix4().lookAt(new THREE.Vector3(...p.position), new THREE.Vector3(...p.target), new THREE.Vector3(0, 1, 0));
  return out.setFromRotationMatrix(m);
}

/* ── a tapered glowing hairline (the telegraphed X) ── */
interface Line {
  mesh: THREE.Mesh;
  op: FU;
  inten: FU;
}
function makeLine(fx: FxScope, len: number, width: number, tint: string, intensity: number): Line {
  const op = uniform(0);
  const inten = uniform(intensity);
  const col = uniform(new THREE.Color(tint));
  const mat = additiveMat(fx);
  const u = uv().x;
  const across = abs(uv().y.sub(0.5)).mul(2.0);
  const taper = sin(u.mul(Math.PI)).max(0.0).pow(0.6);
  const core = smoothstep(taper.mul(0.42), 0.0, across);
  const halo = smoothstep(taper, 0.0, across).mul(0.35);
  mat.colorNode = col.mul(inten).add(vec3(1.0, 0.93, 0.88).mul(core).mul(inten.mul(0.3)));
  mat.opacityNode = core.add(halo).mul(op).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, width * 3), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 22;
  fx.add(mesh);
  return { mesh, op, inten };
}

/* ═════════ THE FINGER — one of the twenty, sealed by an ofuda ═════════════════════════════════ */

const FING_L = 0.46;
/** Radius along the finger (s = 0 torn base → 1 tip): two knuckle bulges, a rounded tip. */
function fingerRadius(s: number): number {
  let r = 0.034 - 0.01 * s;
  r += 0.0065 * Math.exp(-(((s - 0.36) / 0.05) ** 2));
  r += 0.0055 * Math.exp(-(((s - 0.68) / 0.045) ** 2));
  r += 0.004 * Math.exp(-((s / 0.035) ** 2));
  if (s > 0.86) r *= Math.sqrt(Math.max(0, 1 - ((s - 0.86) / 0.14) ** 2));
  return r;
}
/** Dead-finger curl (radians accumulated along the length, bending at the two knuckles). */
function fingerBend(s: number): number {
  const sig = (x: number): number => 1 / (1 + Math.exp(-x));
  return 0.3 * sig((s - 0.36) / 0.025) + 0.4 * sig((s - 0.68) / 0.025);
}

interface Finger {
  /** World placement. */
  group: THREE.Group;
  /** Inner pivot (local), for the twitch. */
  pivot: THREE.Group;
  /** Crumble front, 0 = intact → 1.05 = gone (from the nail back). */
  ash: FU;
  /** Seal burn front, 0 = intact → 1.15 = gone. */
  burn: FU;
  /** Cursed veins glow. */
  veins: FU;
  /** World points: the seal, the tip, the middle. */
  sealAt: THREE.Vector3;
  tipAt: THREE.Vector3;
  midAt: THREE.Vector3;
}

function ofudaTexture(fx: FxScope): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.fillStyle = '#E4D6B6';
  g.fillRect(0, 0, 512, 192);
  // paper fibres and age stains
  const r = mulberry32(0x0fda);
  for (let i = 0; i < 260; i++) {
    g.globalAlpha = 0.05 + r() * 0.1;
    g.fillStyle = r() < 0.5 ? '#B9A57E' : '#FFF6E0';
    g.fillRect(r() * 512, r() * 192, 6 + r() * 40, 0.6 + r() * 1.2);
  }
  for (let i = 0; i < 6; i++) {
    g.globalAlpha = 0.08 + r() * 0.08;
    g.fillStyle = '#8C6A3A';
    g.beginPath();
    g.ellipse(r() * 512, r() * 192, 14 + r() * 40, 8 + r() * 20, r() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
  // vermilion border rules
  g.fillStyle = '#9E1218';
  g.fillRect(0, 10, 512, 7);
  g.fillRect(0, 175, 512, 7);
  g.fillRect(0, 24, 512, 2);
  g.fillRect(0, 166, 512, 2);
  // the seal: 封印 in ink, a red stamp square, brush strokes
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `900 92px ${OVERLAY_FONTS.cjk}`;
  const glyphs = ['封', '印', '呪', '封'];
  glyphs.forEach((ch, i) => {
    const x = 64 + i * 128;
    g.fillStyle = i === 2 ? '#9E1218' : '#17100D';
    g.fillText(ch, x, 98);
  });
  g.strokeStyle = '#17100D';
  g.lineWidth = 3;
  for (let i = 0; i < 4; i++) {
    const x = 128 * i + 118;
    g.beginPath();
    g.moveTo(x, 40);
    g.bezierCurveTo(x + 8, 80, x - 6, 120, x + 4, 156);
    g.stroke();
  }
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function makeFinger(fx: FxScope, blood: string, at: THREE.Vector3, heading: number): Finger {
  const simTime = fx.vfx.simTime;
  const ash = uniform(0);
  const burn = uniform(0);
  const veins = uniform(0.25);
  const bloodU = uniform(new THREE.Color(blood));
  const hotU = uniform(new THREE.Color(HOT));
  const emberU = uniform(new THREE.Color(FLAME_HOT));

  // centreline of the curled finger (local: grows along +y, curls towards +z)
  const K = 240;
  const cy = new Float32Array(K + 1);
  const cz = new Float32Array(K + 1);
  {
    let y = 0;
    let z = 0;
    for (let i = 0; i <= K; i++) {
      cy[i] = y;
      cz[i] = z;
      const th = fingerBend(i / K);
      y += (Math.cos(th) * FING_L) / K;
      z += (Math.sin(th) * FING_L) / K;
    }
  }
  const centre = (s: number, out: THREE.Vector3): THREE.Vector3 => {
    const i = Math.round(THREE.MathUtils.clamp(s, 0, 1) * K);
    return out.set(0, cy[i]!, cz[i]!);
  };
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0)];
  const NP = 48;
  for (let j = 0; j <= NP; j++) {
    const s = j / NP;
    pts.push(new THREE.Vector2(j === NP ? 0 : fingerRadius(s), s * FING_L));
  }
  const geo = new THREE.LatheGeometry(pts, 22);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const s = THREE.MathUtils.clamp(y / FING_L, 0, 1);
    const k = Math.round(s * K);
    const th = fingerBend(s);
    pos.setXYZ(i, x, cy[k]! - z * Math.sin(th), cz[k]! + z * Math.cos(th));
  }
  geo.computeVertexNormals();

  // withered skin, knuckle creases, a black nail, cursed veins; crumbles from the nail back with an ember edge.
  // Self-lit (authored key from above-front + cold rim): it must read in a blacked-out vault, whatever the rig does.
  const fm = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.FrontSide, alphaTest: 0.5, fog: false }));
  {
    const s = uv().y;
    const a = uv().x;
    const nA = mx_noise_float(vec3(a.mul(7.0), s.mul(26.0), 1.3));
    const nB = mx_noise_float(vec3(a.mul(23.0), s.mul(95.0), 4.1));
    const knuckle = smoothstep(0.075, 0.0, abs(s.sub(0.36))).add(smoothstep(0.06, 0.0, abs(s.sub(0.68))));
    const crease = smoothstep(0.6, 1.0, sin(s.mul(330.0).add(nA.mul(2.5))).mul(0.5).add(0.5)).mul(knuckle);
    const nail = smoothstep(0.14, 0.1, abs(a.sub(0.5))).mul(smoothstep(0.79, 0.83, s));
    const skin = mix(color('#2C2019'), color('#76593F'), nA.mul(0.5).add(0.5))
      .mul(float(1).sub(crease.mul(0.75)))
      .mul(nB.mul(0.16).add(0.9));
    const albedo = mix(skin, color('#140E0C'), nail);
    const n = normalWorld;
    const diff = max(dot(n, vec3(0.3, 0.86, 0.42)), 0.0);
    const fill = max(dot(n, vec3(-0.6, 0.2, 0.77)), 0.0);
    const facing = abs(dot(normalView, positionViewDirection));
    const rim = float(1).sub(facing).pow(2.6);
    // the nail catches a hard specular glint
    const spec = diff.pow(14.0).mul(nail).mul(1.6);
    const lit = albedo.mul(diff.mul(1.25).add(fill.mul(0.22)).add(0.08)).add(color('#D8C8B4').mul(rim.mul(0.32))).add(vec3(spec));
    const vein = smoothstep(0.03, 0.0, abs(mx_noise_float(vec3(a.mul(5.0), s.mul(11.0), simTime.mul(0.25))))).mul(float(1).sub(nail));
    const pulse = sin(simTime.mul(8.5)).mul(0.5).add(0.5);
    const key = float(1).sub(s).mul(0.6).add(nB.mul(0.5).add(0.5).mul(0.4));
    const alive = smoothstep(ash, ash.add(0.025), key);
    const edge = smoothstep(0.09, 0.0, key.sub(ash)).mul(step(0.001, ash));
    fm.colorNode = lit.add(bloodU.mul(vein).mul(veins).mul(pulse.mul(0.8).add(0.45))).add(hotU.mul(edge).mul(6.0));
    fm.opacityNode = alive;
  }
  const finger = new THREE.Mesh(geo, fm);
  finger.castShadow = false;
  finger.receiveShadow = false;

  // the ofuda band wrapped around the middle phalanx; it burns from one side round the finger
  const S_BAND = 0.52;
  const rb = fingerRadius(S_BAND) + 0.0045;
  const bandGeo = new THREE.CylinderGeometry(rb, rb, 0.15, 40, 1, true);
  const bm = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, alphaTest: 0.5, fog: false }));
  {
    const tex = ofudaTexture(fx);
    const u = uv().x;
    const v = uv().y;
    const n = mx_noise_float(vec3(u.mul(14.0), v.mul(9.0), 2.2)).mul(0.5).add(0.5);
    const around = abs(fract(u.add(0.25)).sub(0.5)).mul(2.0);
    const key = length(vec2(around, v.sub(0.5).mul(0.55))).mul(0.72).add(n.mul(0.28));
    const alive = smoothstep(burn, burn.add(0.03), key);
    const charred = smoothstep(burn.add(0.16), burn.add(0.02), key).mul(step(0.001, burn));
    const edge = smoothstep(0.06, 0.0, key.sub(burn)).mul(step(0.001, burn));
    const shade = abs(dot(normalWorld, vec3(0.3, 0.86, 0.42))).mul(0.9).add(0.18);
    bm.colorNode = texture(tex, uv())
      .rgb.mul(shade)
      .mul(float(1).sub(charred.mul(0.85)))
      .add(emberU.mul(edge).mul(7.0))
      .add(bloodU.mul(charred).mul(0.6));
    bm.opacityNode = alive;
  }
  const band = new THREE.Mesh(bandGeo, bm);
  const bandC = centre(S_BAND, new THREE.Vector3());
  band.position.copy(bandC);
  band.rotation.x = fingerBend(S_BAND);

  const pivot = new THREE.Group();
  pivot.add(finger, band);
  // lying on its side on the disc, the nail turned to the camera and a little up, the tip towards +x
  const D = new THREE.Vector3(Math.cos(heading), 0, -Math.sin(heading));
  const P = new THREE.Vector3(Math.sin(heading), 0, Math.cos(heading));
  const tilt = 0.32;
  const Z = P.clone().multiplyScalar(-Math.cos(tilt)).add(new THREE.Vector3(0, -Math.sin(tilt), 0)).normalize();
  const X = new THREE.Vector3().crossVectors(D, Z).normalize();
  const group = new THREE.Group();
  group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, D, Z));
  const mid = centre(0.5, new THREE.Vector3()).applyQuaternion(group.quaternion);
  group.position.copy(at).sub(mid);
  group.add(pivot);
  // visible from the build: it already lies on the disc while the vault wakes (and its program compiles in the prelude)
  fx.add(group);
  group.updateMatrixWorld(true);
  const sealAt = bandC.clone().applyMatrix4(group.matrixWorld);
  const tipAt = centre(0.97, new THREE.Vector3()).applyMatrix4(group.matrixWorld);
  const midAt = centre(0.5, new THREE.Vector3()).applyMatrix4(group.matrixWorld);
  return { group, pivot, ash, burn, veins, sealAt, tipAt, midAt };
}

/* ═════════ THE CUT FIELD — the after-images of a domain that cuts everything ═════════════════ */

interface FlurryCut {
  t: number;
  /** 0..1 progress through the flurry. */
  p: number;
  at: THREE.Vector3;
  angle: number;
  len: number;
  width: number;
  /** Lying on the table (a scar) or in the air (a hairline in space). */
  flat: boolean;
  bone: boolean;
  dur: number;
  /** After-image life (s). */
  life: number;
}

interface CutField {
  mesh: THREE.InstancedMesh;
  /** The field's clock: timeline seconds (driven on the timeline so it freezes with the STOP). */
  clock: FU;
  /** Everything still glowing flares (the X lands). */
  boost: FU;
  /** Air hairlines turn to face a camera position (call at each shot cut). */
  orient(cam: THREE.Vector3): void;
}

/**
 * One instanced draw for every cut of the flurry: each instance is a tapered hairline that draws itself on in
 * 45 ms at its birth time, flashes white-hot, then lingers — air cuts for a breath, table scars for a second, cooling
 * from bone-white to ember red. Per-instance data (birth, life, tint, kind) in one vec4 attribute; the field reads a
 * single clock uniform, so there is no allocation and no material creation during the flurry.
 */
function makeCutField(fx: FxScope, cuts: readonly FlurryCut[], blood: string): CutField {
  const N = cuts.length;
  const data = new Float32Array(N * 4);
  cuts.forEach((c, i) => {
    data[i * 4] = c.t + c.dur * 0.3;
    data[i * 4 + 1] = c.life;
    data[i * 4 + 2] = c.bone ? 1 : 0;
    data[i * 4 + 3] = c.flat ? 1 : 0;
  });
  const inst = instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(data, 4), 'vec4');
  const clock = uniform(-10);
  const boost = uniform(0);
  const bloodU = uniform(new THREE.Color(blood));
  const boneU = uniform(new THREE.Color(BONE));
  const emberU = uniform(new THREE.Color('#7A0A10'));
  const mat = additiveMat(fx);
  const age = clock.sub(inst.x);
  const life = inst.y;
  const born = step(0.0, age);
  const k = age.div(life).clamp(0.0, 1.0);
  const u = uv().x;
  const across = abs(uv().y.sub(0.5)).mul(2.0);
  // draws itself on from u = 0 to 1 in 45 ms
  const head = age.div(0.045);
  const drawn = smoothstep(head, head.sub(0.12), u);
  const taper = sin(u.mul(Math.PI)).max(0.0).pow(0.6);
  const core = smoothstep(taper.mul(0.4), 0.0, across);
  const halo = smoothstep(taper, 0.0, across).mul(0.32);
  const flash = exp(age.max(0.0).mul(-16.0)); // clamped: a parked clock must never overflow to Inf (Inf × 0 alpha = NaN, which bloom smears over the frame)
  const fade = float(1).sub(k).pow(1.6);
  // tint: bone or blood; scars cool to a deep ember as they age
  const tint = mix(bloodU, boneU, inst.z);
  const cooled = mix(tint, emberU, k.mul(inst.w).mul(0.85));
  const glow = float(1.7).add(flash.mul(3.5)).add(boost.mul(3.0));
  mat.colorNode = cooled.mul(glow).add(vec3(1.0, 0.95, 0.9).mul(core).mul(flash.add(boost).mul(2.4)));
  mat.opacityNode = core.add(halo).mul(born).mul(drawn).mul(fade).mul(step(k, 0.999)).min(1.0);
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, N)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 21;

  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const qz = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const flatQ = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
  const Z = new THREE.Vector3(0, 0, 1);
  const UP = new THREE.Vector3(0, 1, 0);
  const look = new THREE.Matrix4();
  const orient = (cam: THREE.Vector3): void => {
    cuts.forEach((c, i) => {
      if (c.flat) q.copy(flatQ);
      else q.setFromRotationMatrix(look.lookAt(cam, c.at, UP));
      q.multiply(qz.setFromAxisAngle(Z, c.angle));
      s.set(c.len * 0.85, c.width * 3, 1);
      m.compose(c.at, q, s);
      mesh.setMatrixAt(i, m);
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  return { mesh, clock, boost, orient };
}

/* ── shrine silhouette (white on transparent, design units → canvas) ── */
function shrineTexture(fx: FxScope): THREE.CanvasTexture {
  // 2048 px: the plane is magnified behind the slab, and the skulls' sockets must stay crisp
  const cw = 2048;
  const ch = Math.round((cw * (DY1 - DY0)) / (DX1 - DX0));
  const c = document.createElement('canvas');
  c.width = cw;
  c.height = ch;
  const g = c.getContext('2d')!;
  const X = (x: number): number => ((x - DX0) / (DX1 - DX0)) * cw;
  const Y = (y: number): number => ((DY1 - y) / (DY1 - DY0)) * ch;
  const rect = (x0: number, y0: number, x1: number, y1: number): void => {
    g.fillRect(X(x0), Y(y1), X(x1) - X(x0), Y(y0) - Y(y1));
  };
  /** Path from [x, y] points; a 4-tuple [cx, cy, x, y] is a quadratic curve. */
  const shape = (pts: readonly (readonly number[])[]): void => {
    g.beginPath();
    pts.forEach((p, i) => {
      if (p.length === 4) g.quadraticCurveTo(X(p[0]!), Y(p[1]!), X(p[2]!), Y(p[3]!));
      else if (i === 0) g.moveTo(X(p[0]!), Y(p[1]!));
      else g.lineTo(X(p[0]!), Y(p[1]!));
    });
    g.closePath();
    g.fill();
  };
  const mirror = (pts: readonly (readonly number[])[]): (readonly number[])[] =>
    pts.map((p) => (p.length === 4 ? [-p[0]!, p[1]!, -p[2]!, p[3]!] : [-p[0]!, p[1]!]));
  const k = cw / (DX1 - DX0);
  /** A skull (r = cranium radius, design units); sockets, nose and tooth gaps are punched through, so the glow burns in them. */
  const skull = (x: number, y: number, r: number, tilt: number): void => {
    const s = r * k;
    g.save();
    g.translate(X(x), Y(y));
    g.rotate(tilt);
    g.beginPath();
    g.ellipse(0, -s * 0.12, s, s * 0.88, 0, 0, Math.PI * 2);
    g.fill();
    g.fillRect(-s * 0.52, s * 0.4, s * 1.04, s * 0.58);
    g.globalCompositeOperation = 'destination-out';
    for (const ex of [-1, 1]) {
      g.beginPath();
      g.ellipse(ex * s * 0.37, s * 0.08, s * 0.25, s * 0.29, ex * 0.35, 0, Math.PI * 2);
      g.fill();
    }
    g.beginPath();
    g.moveTo(0, s * 0.38);
    g.lineTo(-s * 0.1, s * 0.62);
    g.lineTo(s * 0.1, s * 0.62);
    g.closePath();
    g.fill();
    for (const tx of [-0.26, 0, 0.26]) g.fillRect((tx - 0.035) * s, s * 0.76, s * 0.07, s * 0.24);
    g.restore();
  };
  const bone = (x: number, y: number, len: number, w: number, ang: number): void => {
    const L = len * k;
    const W = w * k;
    g.save();
    g.translate(X(x), Y(y));
    g.rotate(ang);
    g.fillRect(-L / 2, -W / 2, L, W);
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) {
        g.beginPath();
        g.arc((sx * L) / 2, sy * W * 0.55, W * 0.72, 0, Math.PI * 2);
        g.fill();
      }
    g.restore();
  };

  g.fillStyle = '#FFFFFF';
  // stone base + plinth (mostly hidden behind the table)
  rect(-2.4, DY0, 2.4, -1.15);
  rect(-2.0, -1.16, 2.0, -0.98);
  // lower jaw + upward teeth
  rect(-0.92, -1.0, 0.92, -0.9);
  for (let i = 0; i < 7; i++) {
    const x0 = -0.72 + i * (1.44 / 7);
    const w = 1.44 / 7;
    const len = i === 1 || i === 5 ? 0.24 : i % 2 ? 0.13 : 0.17;
    shape([
      [x0 + 0.01, -0.91],
      [x0 + w - 0.01, -0.91],
      [x0 + w / 2, -0.91 + len],
    ]);
  }
  // pillars
  for (const cx of [-1.45, -0.8, 0.8, 1.45]) rect(cx - 0.075, -1.0, cx + 0.075, 0.9);
  // head beam + fangs hanging into the maw
  rect(-1.78, 0.84, 1.78, 0.96);
  for (let i = 0; i < 7; i++) {
    const x0 = -0.72 + i * (1.44 / 7);
    const w = 1.44 / 7;
    const len = i === 1 || i === 5 ? 0.32 : i % 2 ? 0.17 : 0.22;
    shape([
      [x0 + 0.008, 0.86],
      [x0 + w - 0.008, 0.86],
      [x0 + w / 2, 0.86 - len],
    ]);
  }
  // lower roof with upturned eaves
  shape([
    [-2.4, 1.2],
    [-2.1, 0.92, -1.8, 0.95],
    [1.8, 0.95],
    [2.1, 0.92, 2.4, 1.2],
    [1.7, 1.12, 1.2, 1.34],
    [-1.2, 1.34],
    [-1.7, 1.12, -2.4, 1.2],
  ]);
  // middle wall
  rect(-1.0, 1.3, 1.0, 1.48);
  // upper roof
  shape([
    [-1.7, 1.68],
    [-1.45, 1.45, -1.2, 1.46],
    [1.2, 1.46],
    [1.45, 1.45, 1.7, 1.68],
    [1.15, 1.66, 0.8, 1.8],
    [-0.8, 1.8],
    [-1.15, 1.66, -1.7, 1.68],
  ]);
  // ridge, horns, finial
  rect(-0.88, 1.78, 0.88, 1.85);
  const horn = [
    [0.76, 1.8],
    [1.12, 1.82, 1.2, 2.06],
    [1.02, 1.9, 0.8, 1.87],
  ] as const;
  shape(horn);
  shape(mirror(horn));
  rect(-0.022, 1.84, 0.022, 1.98);
  shape([
    [0, 2.04],
    [0.05, 1.98],
    [0, 1.92],
    [-0.05, 1.98],
  ]);
  // the shrine stands on its victims: two heaps of skulls and bones banked against the base
  // (rows below y ≈ -0.75 hide behind the table; the upper ones flank the slab), trophies on the eaves
  const rng = mulberry32(0x5ca1);
  const J = (a: number): number => (rng() * 2 - 1) * a;
  const rows = [
    [-1.04, 0.98, 2.5, 0.13],
    [-0.86, 1.06, 2.36, 0.122],
    [-0.69, 1.16, 2.22, 0.116],
    [-0.53, 1.28, 2.06, 0.11],
    [-0.38, 1.42, 1.9, 0.102],
    [-0.24, 1.56, 1.76, 0.094],
  ] as const;
  for (const sg of [-1, 1]) {
    for (const [bx, by, bl, ba] of [
      [2.32, -0.58, 0.46, 0.95],
      [1.22, -0.44, 0.38, -0.7],
      [2.0, -0.3, 0.32, 2.0],
      [1.7, -0.78, 0.5, 0.25],
    ] as const)
      bone(sg * bx, by, bl, 0.035, sg * ba);
    for (const [y, x0, x1, r] of rows) {
      const n = Math.max(1, Math.round((x1 - x0) / (r * 1.85)));
      for (let i = 0; i < n; i++) {
        const x = x0 + ((i + 0.5) * (x1 - x0)) / n + J(0.03);
        skull(sg * x, y + J(0.025), r * (0.92 + 0.14 * rng()), sg * J(0.35));
      }
    }
    rect(sg * 2.13 - 0.008, 0.8, sg * 2.13 + 0.008, 1.04);
    skull(sg * 2.13, 0.72, 0.085, sg * 0.12);
    rect(sg * 1.62 - 0.007, 0.74, sg * 1.62 + 0.007, 0.86);
    skull(sg * 1.62, 0.665, 0.072, -sg * 0.1);
  }
  // lattice windows: holes the red glow shines through
  g.globalCompositeOperation = 'destination-out';
  for (const cx of [-0.55, 0, 0.55]) rect(cx - 0.13, 1.355, cx + 0.13, 1.425);
  g.globalCompositeOperation = 'source-over';

  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

interface ShrinePiece {
  mesh: THREE.Mesh;
  /** Direction (plane units) this wedge flies when the X lands. */
  dir: THREE.Vector2;
  spin: number;
}
interface Shrine {
  op: FU;
  glow: FU;
  edge: FU;
  /** Fuga's burn front: 0 = intact, ≥ 1.1 = consumed (spreads from the roof hit). */
  burn: FU;
  /** 0 = blood glow, 1 = the backlight turns to flame. */
  fire: FU;
  pieces: ShrinePiece[];
  base: THREE.Vector3;
}

/** Four complementary wedges (split by the dismantle X) that together show the whole shrine. */
function makeShrine(fx: FxScope, blood: string): Shrine {
  const tex = shrineTexture(fx);
  const op = uniform(0);
  const glow = uniform(0);
  const edge = uniform(0);
  const deep = uniform(new THREE.Color(DEEP));
  const red = uniform(new THREE.Color(blood));
  const hot = uniform(new THREE.Color(HOT));
  const burn = uniform(0);
  const fire = uniform(0);
  const flame = uniform(new THREE.Color(FLAME));
  const ember = uniform(new THREE.Color(FLAME_HOT));
  const nA =new THREE.Vector2(-Math.sin(XA), Math.cos(XA));
  const nB = new THREE.Vector2(-Math.sin(XB), Math.cos(XB));
  const w = (DX1 - DX0) * SH_S;
  const h = (DY1 - DY0) * SH_S;
  const base = new THREE.Vector3(0, SH_YC + SH_S * ((DY0 + DY1) / 2), SH_Z);
  const pieces: ShrinePiece[] = [];
  for (const [a, b] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const) {
    const sA = uniform(a);
    const sB = uniform(b);
    const mat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    );
    // design-space coordinates of this fragment
    const p = uv().sub(0.5).mul(vec2(DX1 - DX0, DY1 - DY0)).add(vec2(0, (DY0 + DY1) / 2));
    const dA = dot(p, vec2(nA.x, nA.y));
    const dB = dot(p, vec2(nB.x, nB.y));
    const mask = step(0.0, dA.mul(sA)).mul(step(0.0, dB.mul(sB)));
    const sil = texture(tex, uv()).a;
    // burning backlight: radial falloff, slow churning noise, rising vertical streaks
    const q = p.sub(vec2(0, 0.3)).mul(vec2(0.74, 1.0));
    const g = float(1).sub(smoothstep(0.0, 2.9, length(q))).pow(2.0);
    const churn = mx_noise_float(vec3(p.x.mul(1.5), p.y.mul(0.9).sub(time.mul(0.7)), time.mul(0.35))).mul(0.5).add(0.5);
    const streak = mx_noise_float(vec3(p.x.mul(6.5), p.y.mul(0.35).sub(time.mul(0.9)), 1.7)).mul(0.5).add(0.5);
    const field = g.mul(churn.mul(0.75).add(0.45)).mul(streak.mul(0.5).add(0.75));
    const line = smoothstep(0.022, 0.0, min(abs(dA), abs(dB))).mul(edge);
    // per-pixel dither so the deep-red gradient never bands in low-precision targets
    const dither = hash(screenCoordinate.x.add(screenCoordinate.y.mul(1973.0))).sub(0.5).mul(0.24).add(1.0);
    // Fuga: a ragged burn front spreads from the arrow's hit on the roof and eats silhouette and glow alike
    const bn = mx_noise_float(vec3(p.x.mul(2.3), p.y.mul(2.3).sub(time.mul(0.8)), 3.1)).mul(0.5).add(0.5);
    const burnKey = length(p.sub(vec2(0, ROOF_Y))).div(4.2).mul(0.62).add(bn.mul(0.38));
    const alive = smoothstep(burn, burn.add(0.05), burnKey);
    const front = smoothstep(0.06, 0.0, abs(burnKey.sub(burn.add(0.025)))).mul(burn.mul(25.0).min(1.0));
    const redF = mix(red, flame, fire);
    const glowCol = mix(deep, redF, g.pow(0.6)).mul(field).mul(glow).add(hot.mul(g.pow(5.0)).mul(glow).mul(0.35)).mul(dither);
    const body = max(field.mul(0.95).min(1.0), sil);
    mat.colorNode = mix(glowCol.add(redF.mul(line).mul(1.5)), hot.mul(line).mul(4.0), sil).add(ember.mul(front).mul(5.0));
    mat.opacityNode = body.add(line.mul(0.4)).min(1.0).mul(alive).add(front.mul(body.max(0.4))).min(1.0).mul(op).mul(mask);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    mesh.position.copy(base);
    mesh.frustumCulled = false;
    mesh.renderOrder = -2;
    fx.add(mesh);
    const dir = new THREE.Vector2(nA.x * a + nB.x * b, nA.y * a + nB.y * b).normalize();
    pieces.push({ mesh, dir, spin: (a * b > 0 ? 1 : -1) * 0.06 * (dir.y > 0 ? 1 : -1) });
  }
  return { op, glow, edge, burn, fire, pieces, base };
}

/* ── the flurry ── */
function buildCuts(): FlurryCut[] {
  const rng = mulberry32(0x5c0a7a);
  const R = (a: number, b: number): number => a + (b - a) * rng();
  const cuts: FlurryCut[] = [];
  const push = (t: number, p: number, idx: number): void => {
    const crane = t >= T_S4B;
    // over P1's row the cuts are mostly in the air; seen from above, mostly on the stone
    const flat = crane ? idx % 4 !== 3 : idx % 3 === 1;
    const bone = rng() < 0.22;
    const at = new THREE.Vector3();
    let len: number;
    if (flat) {
      const x = crane ? R(-3.0, 3.0) * (1 - 0.25 * p) : R(-4.2, 1.0);
      const z = crane ? R(-2.4, 1.5) * (1 - 0.2 * p) : R(-2.3, 1.4);
      if (Math.hypot(x - PEDESTAL.x, z - PEDESTAL.z) < PEDESTAL.baseR + 0.15) {
        at.set(PEDESTAL.x + R(-0.6, 0.6), PEDESTAL.discTopY + 0.016, PEDESTAL.z + R(-0.5, 0.5));
        len = R(1.0, 1.5);
      } else {
        at.set(x, 0.066, z);
        len = R(1.6, 3.2);
      }
    } else {
      const rf = 1 - 0.35 * p;
      at.set(crane ? R(-2.4, 2.4) * rf : R(-3.6, 1.2), SLAB_C.y + R(-0.9, 1.1) * rf, SLAB_C.z + R(-1.1, 1.0) * rf);
      len = R(1.4, 3.0);
    }
    cuts.push({
      t,
      p,
      at,
      angle: R(0, Math.PI),
      len,
      width: flat ? R(0.022, 0.034) : R(0.014, 0.028),
      dur: R(0.09, 0.12),
      flat,
      bone,
      life: flat ? R(1.0, 1.45) : R(0.28, 0.42),
    });
  };
  const N = 34;
  for (let k = 0; k < N; k++) {
    const p = k / (N - 1);
    // concave time map → intervals shrink: the rhythm accelerates
    const t = FLURRY_START + (FLURRY_END - FLURRY_START) * Math.pow(p, 0.66) + R(-0.004, 0.004);
    push(t, p, k);
    if (p > 0.4 && k % 2 === 0) push(t + R(0.008, 0.02), p, k + 1);
  }
  cuts.sort((a, b) => a.t - b.t);
  return cuts;
}

/** Cut indices that get a sound (a handful of voices, not one per cut). */
const VOICED: Record<number, { key: string; volume: number; rate: number }> = {
  0: { key: 'vfx_slash', volume: 0.55, rate: 1.12 },
  7: { key: 'card_whoosh', volume: 0.45, rate: 1.35 },
  14: { key: 'vfx_slash', volume: 0.55, rate: 1.26 },
  22: { key: 'vfx_slash', volume: 0.6, rate: 1.42 },
  30: { key: 'vfx_slash', volume: 0.64, rate: 1.6 },
  36: { key: 'card_whoosh', volume: 0.4, rate: 1.6 },
};

const shrineSlash: CinematicDef = {
  id: 'shrine-slash',
  title: 'TEMPIO DEI TAGLI',
  subtitle: 'Sukuna — tagli che non vedi arrivare',
  owner: 'sukuna',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, vfx, slab, rest, colors, character, pedestalTop } = ctx;
    const c = cutscene(ctx, tl);
    const blood = mixHex(BLOOD_REF, colors.primary, 0.3);
    const bloodDark = mixHex(blood, '#000000', 0.45);
    const center = rest.position.clone();
    const front = center.clone().setZ(center.z + 0.35);
    const voices: (Voice | null)[] = [];
    let stopHaze: (() => void) | null = null;
    let stopAsh: (() => void) | null = null;
    let stopRise: (() => void) | null = null;
    let frozen = false;
    fx.onDispose(() => {
      if (frozen) vfx.timeScale = 1;
    });

    /* ── build (everything invisible now, so the programs compile during the prelude) ── */
    const fingerAt = new THREE.Vector3(pedestalTop.x + 0.02, pedestalTop.y + 0.045, pedestalTop.z + 0.12);
    const finger = makeFinger(fx, blood, fingerAt, 0.32);
    const shrine = makeShrine(fx, blood);
    const hairA = makeLine(fx, 6.6, 0.006, BONE, 1.4);
    const hairB = makeLine(fx, 6.6, 0.006, blood, 2.0);
    const cuts = buildCuts();
    const field = makeCutField(fx, cuts, blood);
    const camPos = new THREE.Vector3();
    field.orient(camPos.set(...OVER_A.position));
    // Fuga's dome and column, parked under the floor (still rendered) so their programs compile now
    const park = new THREE.Vector3(0, -50, 0);
    fx.sphere(park, { mode: 'energy', intensity: 0, delay: 30 });
    fx.pillar(park, { intensity: 0, delay: 30 });
    /** The roof wedge: Fuga's target. */
    const roof = shrine.pieces.reduce((a, b) => (b.dir.y > a.dir.y ? b : a));
    /** Invisible carrier of the arrow's head, sparks and trail. */
    const arrow = new THREE.Object3D();
    const fugaHit = new THREE.Vector3();
    let stopTrail: ((fade?: number) => void) | null = null;
    let stopHead: (() => void) | null = null;
    let stopSparks: (() => void) | null = null;
    const qCreep = poseQuaternion(CREEP_B);
    const tmp = new THREE.Vector3();

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.03, exposure: 0.78, key: 0.9, duration: 0.25 });

    // S1 — THE FINGER: macro over the pedestal disc, one cold cone of light
    const F: [number, number, number] = [finger.midAt.x, finger.midAt.y, finger.midAt.z];
    c.shot(0, orbit({ target: F, yaw: 30, pitch: 34, dist: 1.0, fov: 30 }), {
      to: orbit({ target: F, yaw: 20, pitch: 27, dist: 0.78, fov: 29 }),
      hold: T_S2,
      roll: -0.06,
      rollTo: -0.02,
    });
    tl.call(() => {
      fx.key({ color: '#CFC2B0', intensity: 0.16, angle: 0.07, duration: 0.2 });
      fx.post('saturation', 0.8, 0.2);
      fx.post('exposure', 0.62, 0.25);
      fx.post('vignette', 1.3, 0.25);
      fx.pedestalGlow(bloodDark, 0.3, 0.3);
      voices.push(fx.sfx('mythic_rumble', { volume: 0.32, rate: 0.9 }));
      fx.light([fingerAt.x + 0.25, fingerAt.y + 0.5, fingerAt.z + 0.45], { color: '#FFE3C4', intensity: 0.8, distance: 2.2, duration: 1.0, attack: 0.25 });
    }, [], 0);
    // the seal catches: an ember front runs round the paper
    tl.fromTo(finger.burn, { value: 0 }, { value: 1.15, duration: 0.42, ease: 'power1.in', immediateRender: false }, T_IGNITE);
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.32, rate: 1.5 });
      fx.light(finger.sealAt, { color: FLAME, intensity: 1.4, distance: 1.2, duration: 0.5, attack: 0.08 });
      fx.stream({
        rate: 70,
        duration: 0.42,
        count: 0,
        at: finger.sealAt,
        spread: 0.04,
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.15, 0.5] },
        life: [0.3, 0.55],
        size: [0.008, 0.016],
        color: [FLAME_HOT, FLAME, '#FFE0A8'],
        gravity: -0.6,
        drag: 1.2,
        shape: 'ember',
        intensity: [2, 3],
      });
      fx.stream({
        rate: 18,
        duration: 0.4,
        count: 0,
        at: finger.sealAt,
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.08, 0.2] },
        life: [0.5, 0.8],
        size: [0.04, 0.08],
        endScale: 2.2,
        color: ['#3A2E28', '#5A4A40'],
        gravity: -0.2,
        shape: 'smoke',
        spin: [-0.6, 0.6],
        blend: 'alpha',
        intensity: [0.35, 0.5],
      });
    }, [], T_IGNITE);
    // the veins wake up and the finger twitches
    tl.to(finger.veins, { value: 1.8, duration: 0.3, ease: 'power2.in' }, T_IGNITE + 0.1);
    tl.to(finger.pivot.rotation, { x: 0.1, y: 0.05, duration: 0.05, ease: 'power3.out' }, T_TWITCH);
    tl.to(finger.pivot.rotation, { x: -0.03, y: -0.02, duration: 0.07, ease: 'power2.inOut' }, T_TWITCH + 0.05);
    tl.to(finger.pivot.rotation, { x: 0.06, y: 0.0, duration: 0.05, ease: 'power2.out' }, T_TWITCH + 0.12);
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 0.25, rate: 0.6 });
      fx.burst({ count: 10, at: finger.midAt, spread: 0.06, velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.2, 0.6] }, life: [0.25, 0.4], size: [0.006, 0.012], color: [ASH, '#6E5E52'], gravity: 3, shape: 'shard', spin: [-8, 8], blend: 'alpha', intensity: 0.8 });
    }, [], T_TWITCH);
    // …and crumbles from the nail back into red ash: the cursed energy pours upward
    tl.fromTo(finger.ash, { value: 0 }, { value: 1.06, duration: 0.34, ease: 'power1.in', immediateRender: false }, T_CRUMBLE);
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.6, rate: 0.85 });
      fx.pedestalGlow(blood, 0.7, 0.25);
      fx.light([finger.midAt.x, finger.midAt.y + 0.25, finger.midAt.z + 0.1], { color: blood, intensity: 1.8, distance: 1.6, duration: 0.7, attack: 0.15 });
      fx.burst({
        count: 60,
        at: finger.midAt,
        spread: [0.2, 0.03, 0.06],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 1.1] },
        life: [0.5, 0.9],
        size: [0.008, 0.02],
        color: [blood, '#FF4A3A', bloodDark],
        gravity: -0.8,
        drag: 0.8,
        shape: 'ember',
        intensity: [1.8, 3],
        delay: [0, 0.3],
      });
      fx.burst({
        count: 26,
        at: finger.midAt,
        spread: [0.2, 0.02, 0.05],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.05, 0.25] },
        life: [0.35, 0.6],
        size: [0.006, 0.014],
        color: ['#4A3C34', ASH],
        gravity: 1.2,
        shape: 'square',
        spin: [-6, 6],
        blend: 'alpha',
        intensity: 0.8,
        delay: [0, 0.3],
      });
      // the red smoke climbs out of the disc into where the slab will be
      stopRise = fx.stream({
        rate: 26,
        count: 0,
        at: [pedestalTop.x, pedestalTop.y + 0.1, pedestalTop.z + 0.1],
        spread: [0.35, 0.05, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.7, 1.2] },
        life: [0.9, 1.3],
        size: [0.25, 0.5],
        endScale: 2.2,
        color: [HAZE, bloodDark, DEEP],
        gravity: -0.1,
        drag: 0.4,
        shape: 'smoke',
        spin: [-0.5, 0.5],
        intensity: [0.35, 0.55],
      });
    }, [], T_CRUMBLE);
    tl.set(finger.group, { visible: false }, T_S2 + 0.02);

    // S2 — FOUR EYES open in the rising smoke, where the slab will be
    c.shot(T_S2, EYES_A, { to: EYES_B, hold: T_S3 - T_S2 + 0.05, ease: 'power1.in' });
    tl.call(() => {
      fx.ambience(0.02, 0.1);
      fx.key({ color: blood, intensity: 0.0, angle: 0.17, duration: 0.12 });
      fx.post('exposure', 0.7, 0.15);
      fx.post('saturation', 0.95, 0.2);
      fx.haze(blood, 0.32, 1.6);
    }, [], T_S2);
    c.caption(T_S2 + 0.08, {
      speaker: 'Ryomen Sukuna',
      line: 'Conosci il tuo posto, sciocco.',
      original: '身の程を弁えろ、痴れ者が',
      cps: 36,
      hold: 0.85,
    });
    tl.call(() => {
      voices.push(fx.sfx('clash_standoff', { volume: 0.42, rate: 0.85 }));
      const p = new THREE.Vector3();
      for (const [x, y, s, d] of SLAB_EYES) {
        portraitPoint(ctx, x, y, 0.1, p);
        fx.burst({ count: 1, at: p, life: 0.62, size: s, endScale: 0.55, color: blood, shape: 'star', intensity: 4.5, spin: 0.5, delay: d });
        fx.burst({ count: 1, at: p, life: 0.68, size: s * 1.9, endScale: 0.7, color: blood, shape: 'dot', intensity: 1.3, delay: d });
      }
      slabPoint(ctx, -0.03, 0.01, 0.2, p);
      fx.light(p, { color: blood, intensity: 3, distance: 2.5, duration: 0.6, attack: 0.1 });
    }, [], T_EYES);
    // a single red glint: the blade you never see
    tl.call(() => {
      stopRise?.();
      voices.push(fx.sfx('mythic_sword_draw', { volume: 0.7, rate: 1.05 }));
      fx.slash(front, { angle: 0.05, length: 5.8, width: 0.016, duration: 0.4, intensity: 3.6, color: blood });
      fx.burst({ count: 1, at: front, life: 0.32, size: 0.55, endScale: 0.2, color: [BONE], shape: 'star', intensity: 4, spin: 2 });
      fx.light(front, { color: blood, intensity: 9, duration: 0.3, distance: 6 });
    }, [], T_GLINT);
    // fighting-game cut-in on the true form's face: the bone mask and its little red eyes, the grin
    const faceBand = c.cutIn(T_CUTIN_FACE, {
      focus: FACE_FOCUS,
      zoom: 0.19,
      from: 'right',
      y: 0.33,
      height: 0.25,
      slant: -7,
      window: 0.42,
      label: '領域展開',
      labelFont: 'cjk',
      sublabel: 'ryōiki tenkai · fukuma mizushi',
      colorA: '#2A0306',
      colorB: '#C8202A',
      in: 0.11,
      hold: 0.3,
      out: 0.11,
      seed: 17,
    });
    {
      // the eyes of the art flare red inside the band (children of the art layer: they follow its zoom)
      for (const [ex, ey, r] of IMG_EYES) {
        const pxy = faceBand.toWindow(ex, ey);
        const w = r * faceBand.geom.imgH;
        const g = el(
          'div',
          {
            position: 'absolute',
            left: `${pxy.x - w}px`,
            top: `${pxy.y - w}px`,
            width: `${w * 2}px`,
            height: `${w * 2}px`,
            borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(255,240,230,0.95) 0%, rgba(255,40,40,0.9) 22%, rgba(200,10,20,0.45) 48%, rgba(120,0,0,0) 72%)',
            mixBlendMode: 'screen',
            opacity: '0',
          },
          faceBand.art,
        );
        tl.fromTo(g, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, T_CUTIN_FACE + 0.12);
        tl.to(g, { opacity: 0.55, duration: 0.2, ease: 'power1.in' }, T_CUTIN_FACE + 0.22);
      }
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.2 });
      voices.push(fx.sfx('mythic_charge', { volume: 0.3, rate: 0.7 }));
    }, [], T_CUTIN_FACE);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════════ */
    // S3 — FUKUMA MIZUSHI: wide and low, the shrine rises behind the table, Sukuna over its roof
    c.shot(T_S3, WIDE_A, { to: WIDE_B, hold: T_S4A - T_S3 + 0.05, roll: 0.035, rollTo: 0.0, ease: 'sine.out' });
    for (const pc of shrine.pieces)
      tl.fromTo(pc.mesh.position, { y: shrine.base.y - 6.5 }, { y: shrine.base.y, duration: 0.62, ease: 'power3.out', immediateRender: false }, T_S3);
    tl.fromTo(shrine.op, { value: 0 }, { value: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_S3);
    tl.fromTo(shrine.glow, { value: 0.2 }, { value: 1.9, duration: 0.6, ease: 'power2.in', immediateRender: false }, T_S3);
    const giant = c.apparition(T_S3 + 0.12, {
      look: 'duotone',
      colorA: '#0A0002',
      colorB: mixHex(blood, '#FF3A2A', 0.25),
      at: [0, 5.6, -7.7],
      height: 12,
      feather: 0.5,
      facing: 'z',
      from: 'down',
      in: 0.5,
      hold: 1.57,
      out: 0.3,
      rise: 0.3,
      scaleFrom: 0.94,
      opacity: 1,
      intensity: 1.3,
      renderOrder: -3,
    });
    tl.call(() => {
      fx.ambience(0.02, 0.2);
      fx.post('exposure', 0.68, 0.2);
      fx.post('vignette', 1.2, 0.3);
      fx.key({ color: blood, intensity: 0.0, angle: 0.17, duration: 0.25 });
      fx.pedestalGlow(blood, 2.4, 0.25);
      fx.haze(blood, 0.55, 2.4);
      fx.edgeGlow(bloodDark, 0.3, 0.4);
      voices.push(fx.sfx('mythic_portal', { volume: 0.55, rate: 0.72 }));
      voices.push(fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.8 }));
      fx.shake(0.12);
      stopHaze = fx.stream({
        rate: 16,
        count: 0,
        at: [0, 0.5, -0.9],
        spread: [3.6, 0.5, 1.8],
        velocity: { dir: [1, 0, 0], cone: Math.PI, speed: [0.05, 0.2] },
        life: [1.2, 1.8],
        size: [1.0, 2.0],
        endScale: 1.5,
        color: [HAZE, DEEP, bloodDark],
        gravity: -0.05,
        shape: 'smoke',
        spin: [-0.4, 0.4],
        intensity: [0.25, 0.45],
      });
      stopAsh = fx.stream({
        rate: 30,
        count: 0,
        at: [0, 0.7, -0.9],
        spread: [3.4, 1.0, 1.8],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.1, 0.35] },
        life: [1.0, 1.6],
        size: [0.025, 0.05],
        color: [blood, bloodDark, '#FF4A3A'],
        gravity: -0.35,
        drag: 0.6,
        shape: 'ember',
        intensity: [1.2, 2.2],
      });
    }, [], T_S3);
    // the shrine lands: the table slabs shiver
    c.tableQuake(T_S3 + 0.5, { height: 0.06, tilt: 0.08, duration: 0.4, stagger: 0.015 });
    tl.call(() => fx.shake(0.18), [], T_S3 + 0.5);

    // S4 — DOMAIN WITHOUT A BARRIER: S4a low over P1's row…
    c.shot(T_S4A, OVER_A, { to: OVER_B, hold: T_S4B - T_S4A, roll: -0.05, rollTo: -0.08, ease: 'power1.in' });
    // …S4b top-down crane, turning, as the table is carved
    c.shot(T_S4B, CRANE_A, { to: CRANE_B, hold: STOP - T_S4B + 0.02, roll: 0.0, rollTo: 0.12, ease: 'power1.in' });
    tl.call(() => field.orient(camPos.set(...CRANE_A.position)), [], T_S4B);
    // the field's clock: real flurry time, then (almost) frozen in the STOP, then a fast fade after the X
    tl.fromTo(field.clock, { value: T_S4A - 0.05 }, { value: STOP, duration: STOP - T_S4A + 0.05, ease: 'none', immediateRender: false }, T_S4A - 0.05);
    tl.to(field.clock, { value: STOP + 0.012, duration: CUT1 - STOP, ease: 'none' }, STOP);
    tl.to(field.clock, { value: STOP + 1.6, duration: 0.55, ease: 'power1.in' }, CUT1);
    tl.set(field.mesh, { visible: false }, CUT1 + 0.6);
    tl.call(() => fx.haze(blood, 0.45, 1.6), [], T_S4A + 0.2);

    const fire = (cut: FlurryCut, i: number): void => {
      const col = cut.bone ? BONE : blood;
      fx.slash(cut.at, {
        angle: cut.angle,
        length: cut.len,
        width: cut.width,
        duration: cut.dur,
        intensity: cut.bone ? 2.6 : 3.4,
        color: col,
        facing: cut.flat ? 'y' : 'camera',
        curve: cut.flat ? 0 : i % 2 ? 0.03 : -0.03,
      });
      fx.burst({
        count: 7,
        at: cut.at,
        spread: 0.22,
        velocity: { dir: [0, 1, 0], cone: cut.flat ? 0.9 : Math.PI, speed: [1.5, 4.2] },
        life: [0.1, 0.24],
        size: [0.015, 0.03],
        color: [blood, '#FF8A78', BONE],
        drag: 4,
        gravity: 4,
        shape: 'spark',
        stretch: 0.045,
        hot: 1,
        intensity: 3,
        delay: [cut.dur * 0.2, cut.dur * 0.45],
      });
      if (cut.flat)
        fx.burst({
          count: 4,
          at: cut.at,
          spread: 0.2,
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1.2, 2.6] },
          life: [0.4, 0.7],
          size: [0.03, 0.06],
          color: [ASH, '#5B5650', BONE],
          gravity: 9,
          shape: 'shard',
          spin: [-12, 12],
          blend: 'alpha',
          intensity: 0.9,
        });
      if (i % 3 === 0) fx.light(cut.at, { color: col, intensity: 5 + 7 * cut.p, duration: 0.1, distance: 4 });
      if (i % 4 === 0) fx.post('chroma', 0.008 + 0.01 * cut.p, 0.02);
      fx.shake(0.03 + 0.045 * cut.p);
      const base = 1.8 + 0.9 * cut.p;
      shrine.glow.value = base + 0.7;
      fx.tween(shrine.glow, { value: base, duration: 0.14, ease: 'power2.out', overwrite: true });
      const v = VOICED[i];
      if (v) voices.push(fx.sfx(v.key, { volume: v.volume, rate: v.rate, pan: THREE.MathUtils.clamp(cut.at.x / 3, -0.8, 0.8) }));
    };
    cuts.forEach((cut, i) => {
      tl.call(() => fire(cut, i), [], cut.t);
      if (i % 4 === 0) tl.call(() => fx.post('chroma', 0.002, 0.1), [], cut.t + 0.04);
    });

    // slabs on the table get cut and jump: two in P1's row (S4a), three seen from above (S4b)
    const byDist = [...ctx.tableSlabs].sort(
      (a, b) =>
        Math.hypot(a.group.position.x, a.group.position.z - PEDESTAL.z) - Math.hypot(b.group.position.x, b.group.position.z - PEDESTAL.z),
    );
    // S4a looks ACROSS the table from above P1's row: P1's own slabs sit under the lens, out of frame. The two slabs
    // that get cut on camera are the ones the shot actually sees (projected through both ends of the move), so the
    // beat reads whatever the board holds; P1's nearest slabs are only the fallback.
    const seen = (() => {
      const cam = new THREE.PerspectiveCamera(OVER_A.fov, fx.camera.aspect || 16 / 9, 0.1, 100);
      const ndc = new THREE.Vector3();
      const inView = (pose: CameraPose, p: THREE.Vector3): boolean => {
        cam.fov = pose.fov;
        cam.position.set(...pose.position);
        cam.lookAt(...pose.target);
        cam.updateProjectionMatrix();
        cam.updateMatrixWorld(true);
        ndc.set(p.x, p.y + 0.1, p.z).project(cam);
        // inside the letterboxed picture, clear of the edges
        return ndc.z < 1 && Math.abs(ndc.x) < 0.8 && ndc.y > -0.62 && ndc.y < 0.7;
      };
      return byDist.filter((s) => inView(OVER_A, s.group.position) && inView(OVER_B, s.group.position));
    })();
    const p1 = [...seen, ...byDist.filter((s) => s.group.position.x < 0 && !seen.includes(s))].slice(0, 2);
    const rest3 = byDist.filter((s) => !p1.includes(s)).slice(0, 3);
    const slabCuts: [typeof byDist[number], number][] = [
      ...p1.map((s, i): [typeof byDist[number], number] => [s, [2.86, 3.08][i]!]),
      ...rest3.map((s, i): [typeof byDist[number], number] => [s, [3.34, 3.5, 3.62][i]!]),
    ];
    slabCuts.forEach(([ts, t], i) => {
      tl.call(() => {
        const p = ts.group.position;
        const at = new THREE.Vector3(p.x, p.y + SLAB.D / 2 + 0.015, p.z);
        const angle = (i % 2 ? 1 : -1) * (0.45 + 0.5 * Math.random());
        fx.slash(at, { angle, length: 2.0, width: 0.034, duration: 0.11, intensity: 3.8, color: i === 2 ? BONE : blood, facing: 'y' });
        fx.jolt(ts.group, { height: 0.16, tilt: 0.18, duration: 0.5, delay: 0.03 });
        fx.burst({
          count: 14,
          at,
          spread: 0.3,
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1.8, 4.5] },
          life: [0.15, 0.3],
          size: [0.018, 0.034],
          color: [blood, '#FF8A78', BONE],
          drag: 3.5,
          gravity: 5,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
          delay: 0.03,
        });
        fx.burst({
          count: 6,
          at,
          spread: 0.3,
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1.4, 2.8] },
          life: [0.45, 0.7],
          size: [0.03, 0.055],
          color: [BONE, ASH],
          gravity: 9,
          shape: 'shard',
          spin: [-12, 12],
          blend: 'alpha',
          intensity: 0.9,
        });
        fx.sfx('clash_crack', { volume: 0.22, rate: 1.3 + 0.1 * i, pan: THREE.MathUtils.clamp(p.x / 6, -0.8, 0.8) });
      }, [], t);
    });

    /* ═════════ III · TAGLIO & HERO FRAME ═════════════════════════════════════════════════════ */
    // S5 — STOP. Silence. The cut has already happened.
    c.shot(STOP, CREEP_A, { to: CREEP_B, hold: CUT1 - STOP, ease: 'sine.out', roll: 0, rollTo: 0 });
    tl.call(() => {
      for (const v of voices) v?.stop(0.03);
      stopHaze?.();
      stopAsh?.();
      fx.shake(-1); // kill the accumulated rumble: dead still
      frozen = true;
      vfx.timeScale = 0.03;
      fx.post('exposure', 0.34, 0.05);
      fx.post('chroma', 0, 0.05);
      fx.post('saturation', 0.3, 0.06);
      fx.key({ intensity: 0.04, duration: 0.05 });
      fx.tween(shrine.glow, { value: 0.6, duration: 0.06, overwrite: true });
      fx.tween(shrine.edge, { value: 0.45, duration: 0.15, ease: 'power1.in' });
      for (const [hl, a] of [
        [hairA, XA],
        [hairB, XB],
      ] as const) {
        hl.mesh.position.copy(front);
        hl.mesh.quaternion.copy(qCreep);
        hl.mesh.rotateZ(a);
        fx.tween(hl.op, { value: 0.6, duration: 0.14, ease: 'power1.in' });
      }
    }, [], STOP);
    tl.to(giant.intensity, { value: 0.35, duration: 0.06 }, STOP);
    // the second mouth grins — a silent cut-in, the art's own white slash through the teeth
    c.cutIn(T_CUTIN_BELLY, {
      focus: BELLY_FOCUS,
      zoom: 0.2,
      from: 'left',
      y: 0.67,
      height: 0.23,
      slant: 7,
      window: 0.4,
      look: 'mono',
      label: '解',
      labelFont: 'cjk',
      sublabel: 'kai · smantella',
      colorA: '#0B0B0C',
      colorB: blood,
      labelColor: BONE,
      in: 0.09,
      hold: 0.16,
      out: 0.08,
      seed: 23,
    });

    // DISMANTLE (first stroke)
    const right = new THREE.Vector3();
    const up = new THREE.Vector3();
    const sparksAlong = (angle: number, tint: string): void => {
      right.set(1, 0, 0).applyQuaternion(fx.camera.quaternion);
      up.set(0, 1, 0).applyQuaternion(fx.camera.quaternion);
      const ca = Math.cos(angle);
      const sa = Math.sin(angle);
      for (let s = -2.4; s <= 2.41; s += 0.6) {
        const at = front.clone().addScaledVector(right, ca * s).addScaledVector(up, sa * s);
        fx.burst({
          count: 6,
          at,
          spread: 0.08,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 5] },
          life: [0.15, 0.35],
          size: [0.02, 0.04],
          color: [tint, BONE, '#FFF4E0'],
          drag: 3,
          gravity: 4,
          shape: 'spark',
          stretch: 0.06,
          hot: 1,
          intensity: 3.2,
        });
        fx.burst({
          count: 2,
          at,
          spread: 0.1,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.6] },
          life: [0.4, 0.58],
          size: [0.1, 0.2],
          endScale: 2,
          color: [BONE, '#E4D8C6'],
          drag: 2,
          gravity: -0.1,
          shape: 'smoke',
          spin: [-0.8, 0.8],
          blend: 'alpha',
          intensity: [0.3, 0.45],
        });
      }
    };
    tl.call(() => {
      frozen = false;
      vfx.timeScale = 1;
      fx.sfx(character.vfx.sfxKey || 'vfx_slash', { volume: 1, rate: 0.84 });
      fx.sfx('clash_hit', { volume: 0.8 });
      fx.slash(front, { angle: XA, length: 7.6, width: 0.085, duration: 0.3, intensity: 3.6, color: BONE, curve: 0.04 });
      hairA.inten.value = 5;
      hairA.op.value = 1;
      fx.tween(hairA.op, { value: 0, duration: 0.3, ease: 'power2.in' });
      field.boost.value = 1;
      fx.tween(field.boost, { value: 0, duration: 0.4, ease: 'power2.out' });
      fx.post('exposure', 0.5, 0.04);
      fx.post('chroma', 0.022, 0.02);
      fx.hitStop(0.08, 0.05);
      fx.shake(0.5);
      fx.fov(6);
      fx.light(front.clone().add(new THREE.Vector3(0, 0.55, 0.45)), { color: BONE, intensity: 9, duration: 0.3 });
      sparksAlong(XA, BONE);
    }, [], CUT1);
    tl.to(giant.glitch, { value: 0.85, duration: 0.03 }, CUT1);
    tl.to(giant.intensity, { value: 1.3, duration: 0.03 }, CUT1);

    reveal(ctx, tl, CUT1 + 0.01);
    enterFrom(ctx, tl, CUT1 + 0.01, { offset: [0, 0, 0.3], rot: [0, 0, 0.12], scale: 1.12, duration: 0.42, ease: 'expo.out' });

    // CLEAVE — the crossing stroke: the domain (and the giant) is dismantled
    tl.call(() => {
      fx.slash(front, { angle: XB, length: 7.6, width: 0.08, duration: 0.3, intensity: 3.8, color: blood, curve: -0.04 });
      hairB.inten.value = 5;
      hairB.op.value = 1;
      fx.tween(hairB.op, { value: 0, duration: 0.3, ease: 'power2.in' });
      fx.sfx('vfx_slash', { volume: 0.85, rate: 0.95 });
      fx.flash(blood, 0.14, 0.12);
      fx.post('exposure', 0.95, 0.08);
      fx.post('saturation', 1.12, 0.16);
      fx.hitStop(0.05, 0.08);
      fx.shake(0.35);
      fx.light(center.clone().setZ(center.z - 0.7), { color: blood, intensity: 26, duration: 0.55 });
      fx.shockwave(front, { color: blood, radius: 2.3, duration: 0.38, facing: 'camera', intensity: 1.6, thickness: 0.03 });
      fx.shockwave(pedestalTop.clone().setY(pedestalTop.y + 0.02), { color: BONE, radius: 3.0, duration: 0.55, facing: 'y', intensity: 1.6 });
      fx.pedestalKick(10, 1.0);
      fx.pedestalGlow(blood, 3.5, 0.1);
      fx.sfx('mythic_glass', { volume: 0.45, rate: 0.92 });
      sparksAlong(XB, blood);

      // the shrine falls apart along the X — and hangs there in four smouldering wedges, waiting for Fuga
      shrine.edge.value = 3.2;
      fx.tween(shrine.edge, { value: 0, duration: 0.45, ease: 'power2.in' });
      shrine.glow.value = 2.2;
      fx.tween(shrine.glow, { value: 0.75, duration: 0.3, ease: 'power2.out', overwrite: true });
      for (const pc of shrine.pieces) {
        const d = 0.5 * SH_S;
        fx.tween(pc.mesh.position, {
          x: shrine.base.x + pc.dir.x * d,
          y: shrine.base.y + pc.dir.y * d - 0.12 * SH_S,
          duration: 0.85,
          ease: 'power3.out',
        });
        fx.tween(pc.mesh.rotation, { z: pc.spin, duration: 0.85, ease: 'power2.out' });
      }

      // bone-white dust: the slab is carved out of the domain, its edges smoke
      const edgeAt = new THREE.Vector3();
      for (const [ex, ey, sx, sy, dx, dy] of [
        [-0.5, 0, 0.04, 0.78, -1, 0],
        [0.5, 0, 0.04, 0.78, 1, 0],
        [0, 0.8, 0.48, 0.04, 0, 1],
        [0, -0.8, 0.48, 0.04, 0, -1],
      ] as const) {
        slabPoint(ctx, ex, ey, 0.04, edgeAt);
        fx.burst({
          count: ey === 0 ? 14 : 9,
          at: edgeAt,
          spread: [sx, sy, 0.05],
          velocity: { dir: [dx, dy * 0.8 + 0.2, 0.15], cone: 0.55, speed: [0.5, 1.5] },
          life: [0.48, 0.62],
          size: [0.14, 0.3],
          endScale: 2.4,
          color: [BONE, '#E4D8C6', ASH],
          drag: 2.2,
          gravity: -0.12,
          shape: 'smoke',
          spin: [-0.6, 0.6],
          blend: 'alpha',
          intensity: [0.42, 0.62],
        });
      }
      fx.burst({
        count: 24,
        at: center,
        spread: [0.5, 0.8, 0.08],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 3.5] },
        life: [0.45, 0.62],
        size: [0.025, 0.06],
        color: [BONE, ASH, '#D9CDBB'],
        drag: 1,
        gravity: 8,
        shape: 'shard',
        spin: [-14, 14],
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 70,
        at: center,
        spread: 1.0,
        velocity: { radial: [0.3, 1.4] },
        life: [0.45, 0.6],
        size: [0.01, 0.022],
        color: [BONE, '#FFF4E0'],
        drag: 1.4,
        gravity: 0.3,
        shape: 'dot',
        intensity: 2.2,
      });
      fx.haze(BONE, 0.7, 0.5);
      fx.ambience(0.1, 0.2);
      fx.key({ color: BONE, intensity: 0.8, angle: 0.26, duration: 0.25 });
    }, [], CUT2);
    tl.call(() => fx.post('chroma', 0, 0.35), [], CUT2 + 0.06);
    // the giant is torn along the cut and burns out
    tl.to(giant.warp, { value: 0.7, duration: 0.05 }, CUT2);
    // slow motion while the wedges drift apart; the camera is blown back
    c.ramp(CUT2 + 0.02, 0.3, { in: 0.04, hold: 0.2, out: 0.12 });
    c.move(CUT2 + 0.01, BLOWN, 0.2, 'power3.out');
    tl.call(() => {
      fx.post('exposure', 1, 0.4);
      fx.ambience(0.35, 0.5);
    }, [], CUT2 + 0.18);

    // S6 — ■開 FUGA: fire gathers over the slab into a bow, the arrow nocked at the sliced roof
    c.shot(T_S6, FUGA_A, { to: FUGA_B, hold: T_S7 - T_S6, roll: -0.04, rollTo: 0.02, ease: 'sine.out' });
    const nock = center.clone().add(new THREE.Vector3(0, SLAB.H / 2 + 0.36, 0.2));
    c.stamp(OPEN + 0.04, { text: '■開', font: 'cjk', x: 0.22, y: 0.42, size: 0.2, color: FLAME_HOT, enter: 'slam', hold: 0.22, out: 0.12 }); // gone by the S7 cut (4.98)
    tl.call(() => {
      const p = new THREE.Vector3();
      for (const [x, y] of [
        [-0.097, 0.061],
        [0.044, 0.04],
      ] as const) {
        portraitPoint(ctx, x, y, 0.1, p);
        fx.burst({ count: 1, at: p, life: 0.34, size: 0.26, endScale: 0.2, color: blood, shape: 'star', intensity: 5, spin: 1.2 });
      }
      slab.pulse(2.4, 0.6);
      fx.sfx('vfx_flame', { volume: 0.75, rate: 1.12 });
      fx.burst({
        count: 30,
        at: nock,
        ring: { radius: [0.5, 0.75], axis: 'z' },
        velocity: { radial: [-2.6, -1.9] },
        life: [0.2, 0.27],
        size: [0.03, 0.06],
        color: [FLAME, FLAME_HOT, blood],
        shape: 'ember',
        intensity: [2, 3.2],
      });
      // the bow (convex toward the target) and the arrow drawn upward through it
      fx.slash(nock, { angle: 0, length: 1.25, width: 0.05, duration: 0.3, intensity: 3.4, color: FLAME, curve: 0.2 });
      fx.slash(nock.clone().setY(nock.y - 0.05), { angle: Math.PI / 2, length: 0.95, width: 0.055, duration: 0.24, intensity: 4.4, color: FLAME_HOT, delay: 0.05 });
      fx.light(nock, { color: FLAME, intensity: 11, attack: 0.1, duration: 0.3, distance: 5 });
      fx.pedestalGlow(FLAME, 2.6, 0.12);
    }, [], OPEN);

    // the arrow is loosed into the sliced temple
    tl.call(() => {
      fugaHit.set(roof.mesh.position.x, roof.mesh.position.y + (ROOF_Y - (DY0 + DY1) / 2) * SH_S + 0.2, SH_Z);
      arrow.position.copy(nock).setY(nock.y + 0.3);
      stopTrail = fx.trail(arrow, { color: FLAME, width: 0.09, length: 12, intensity: 4.5 });
      stopHead = fx.stream({ rate: 150, count: 0, at: arrow.position, life: 0.06, size: [0.16, 0.24], color: [FLAME_HOT, '#FFF1D6'], shape: 'dot', intensity: 4 });
      stopSparks = fx.stream({
        rate: 160,
        count: 0,
        at: arrow.position,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.9] },
        life: [0.18, 0.34],
        size: [0.02, 0.045],
        color: [FLAME, FLAME_HOT, blood],
        gravity: -0.8,
        drag: 1.5,
        shape: 'ember',
        intensity: [2, 3],
      });
      fx.tween(arrow.position, { x: fugaHit.x, y: fugaHit.y, z: fugaHit.z, duration: FLIGHT, ease: 'power2.in' });
      fx.sfx('card_whoosh', { volume: 0.6, rate: 0.82 });
      fx.burst({
        count: 12,
        at: nock,
        spread: 0.08,
        velocity: { dir: [0, -1, 0.3], cone: 0.9, speed: [1, 2.6] },
        life: [0.14, 0.26],
        size: [0.018, 0.035],
        color: [FLAME_HOT, FLAME],
        drag: 3,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 3,
      });
      fx.shake(0.1);
    }, [], LOOSE);

    // it detonates in the roof: the domain burns away
    tl.call(() => {
      stopHead?.();
      stopSparks?.();
      stopTrail?.(0.16);
      fx.sfx('mythic_explosion', { volume: 0.9, rate: 0.92 });
      fx.sfx('vfx_flame', { volume: 0.7, rate: 0.78 });
      fx.sphere(fugaHit, { mode: 'energy', color: FLAME, radius: 2.6, duration: 0.3, intensity: 3, grow: 0.08 });
      fx.pillar([0, SH_YC - 0.95 * SH_S, SH_Z + 0.3], { color: FLAME, radius: 2.4, height: 12, duration: 0.24, intensity: 2.4, swirl: 1.4 });
      fx.shockwave(fugaHit, { color: FLAME_HOT, radius: 7, duration: 0.42, facing: 'camera', intensity: 1.5, thickness: 0.05 });
      fx.burst({
        count: 80,
        at: fugaHit,
        spread: 0.6,
        velocity: { radial: [2.5, 7] },
        life: [0.4, 0.75],
        size: [0.05, 0.12],
        color: [FLAME, FLAME_HOT, '#FF4A1A'],
        gravity: -1.2,
        drag: 1.6,
        shape: 'ember',
        intensity: [2, 3.5],
      });
      fx.burst({
        count: 9,
        at: fugaHit,
        spread: [2.2, 1.6, 0.4],
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.4, 1.2] },
        life: [0.5, 0.75],
        size: [1.4, 2.4],
        endScale: 1.6,
        color: [CHAR, '#4A2416', '#1A0C08'],
        gravity: -0.4,
        drag: 1,
        shape: 'smoke',
        spin: [-0.5, 0.5],
        blend: 'alpha',
        intensity: [0.5, 0.7],
      });
      // orange backlight rims the slab and the table
      fx.light(new THREE.Vector3(0, 2.7, -3.4), { color: FLAME, intensity: 34, duration: 0.5, distance: 12 });
      fx.flash(FLAME, 0.12, 0.22);
      fx.post('exposure', 1.12, 0.04);
      fx.haze(FLAME, 0.5, 0.45); // short: the hero shot must open clean, not milky
      fx.shake(0.28);
      fx.fov(4);
      fx.pedestalGlow(FLAME, 3, 0.08);
      // the burn front eats the four wedges from the hit outward, skulls and all
      fx.tween(shrine.fire, { value: 1, duration: 0.06 });
      shrine.glow.value = 3.2;
      fx.tween(shrine.glow, { value: 0, duration: 0.5, ease: 'power2.out', overwrite: true });
      fx.tween(shrine.burn, { value: 1.1, duration: 0.4, ease: 'power1.out' });
      fx.tween(shrine.op, { value: 0, duration: 0.2, delay: 0.26, ease: 'power1.in' });
    }, [], FUGA);
    tl.call(() => fx.post('exposure', 1, 0.3), [], FUGA + 0.06);
    rattle(ctx, tl, FUGA, 0.016, 0.18, 6);
    tl.call(() => slab.sweep(0.45, 2.0), [], FUGA + 0.06);

    // S7 — HERO: low angle, the slab backlit by the burning domain, then up to the mythic pose
    c.shot(T_S7, HERO_A, { to: SHOT.hero({ yaw: 5, pitch: -7, dist: 3.7, fov: 46 }), hold: 0.16 });
    c.move(T_S7 + 0.16, SHOT.mythic(), SETTLE - T_S7 - 0.12, 'power2.inOut');
    tl.call(() => {
      fx.light(new THREE.Vector3(0.6, 2.2, -2.4), { color: FLAME, intensity: 16, duration: 0.9, distance: 9 });
      fx.stream({
        rate: 40,
        duration: 0.9,
        count: 0,
        at: [0, 1.6, -2.2],
        spread: [2.6, 1.4, 0.6],
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.2, 0.6] },
        life: [0.6, 1.0],
        size: [0.02, 0.045],
        color: [FLAME, FLAME_HOT, blood],
        gravity: -0.5,
        drag: 0.8,
        shape: 'ember',
        intensity: [1.6, 2.6],
      });
    }, [], T_S7);
    c.lightsUp(T_HERO, { ambience: 0.4, exposure: 1, key: 1.1, duration: 0.35 });
    c.heroFrame(T_HERO, { flareColor: '#FFD2B4' });

    // the four eyes flash once on the slab, and the blade is sheathed: tac.
    tl.call(() => {
      const p = new THREE.Vector3();
      for (const [x, y, s, d] of SLAB_EYES) {
        portraitPoint(ctx, x, y, 0.1, p);
        fx.burst({ count: 1, at: p, life: 0.3, size: s * 0.9, endScale: 0.2, color: blood, shape: 'star', intensity: 5, spin: 1.6, delay: d * 0.5 });
      }
      slabPoint(ctx, 0, 0.82, 0.08, tmp);
      fx.slash(tmp, { angle: 0, length: 1.3, width: 0.01, duration: 0.22, intensity: 3, color: blood, facing: 'camera' });
      fx.sfx('ui_click', { volume: 0.45, rate: 0.62 });
      fx.sfx('mythic_sword_draw', { volume: 0.22, rate: 1.5, offset: 0.1, duration: 0.25 });
      slab.pulse(2.2, 0.5);
    }, [], T_EYES_END);

    settle(ctx, tl, SETTLE, 0.22);
    tl.to({}, { duration: 0.05 }, '>');
  },
};

export default shrineSlash;
