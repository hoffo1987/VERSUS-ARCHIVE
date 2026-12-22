import * as THREE from 'three/webgpu';
import gsap from 'gsap';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  attribute,
  clamp,
  cos,
  sin,
  dot,
  exp,
  floor,
  fract,
  hash,
  length,
  luminance,
  max,
  min,
  mix,
  smoothstep,
  step,
  texture,
  time,
  mx_noise_float,
  mx_worley_noise_vec2,
  normalView,
  positionLocal,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { Knob } from '../shared';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, slabPoint, mixHex } from '../choreo';
import { cutscene, SHOT, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  HŌSHA NETSUSEN // RESPIRO ATOMICO — Godzilla (Godzilla)              ~6.1 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  The grammar of a kaiju film is SCALE: the monster is only ever measured against something small. So the vault
 *  turns into a tokusatsu set — a 1:1000 Tokyo at night rises out of the basalt on P1's side, Tokyo Tower floodlit
 *  orange at its corner — and Godzilla walks in on it.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.10  STREET LEVEL, among the miniatures, looking down an avenue of skyscrapers to TOKYO TOWER. The
 *                buildings pop up out of the table like a model set (vfx_mech), their windows flick on, the tower
 *                lights up in its night-time orange. Silence. Then THOOM (0.50) — a footstep off stage: the whole
 *                city hops, windows stutter, the tower sways, dust sifts down through the key cone, every slab on
 *                the table jumps. THOOM (0.88), closer: grit rains, the lamp dies for a frame, dutch.
 *                Caption from the 2014 film: «Lasciamoli combattere.» (Let them fight.)
 *  S2 1.10–2.02  WIDE, LOW, from beyond the players' edge looking up · THE KING OF THE MONSTERS. Out of the haze
 *                behind the pedestal he towers over the vault — a giant duotone apparition (navy suit, atomic-blue
 *                sky), facing left, towards the city. The windows of Tokyo go out (the 1954 blackout). 1.46: THE
 *                ROAR — «ギャオオオオン!» slams in, manga focus lines, the figure ripples with the shock, the table
 *                quakes. SFX: low thunder + rumble + a pitched-down breathy roar.
 *
 *  II · MANIFESTAZIONE
 *  S3 2.02–2.92  BEHIND THE TABLE, down the length of the spine (tail in the foreground, neck far away), the
 *                skyline in silhouette on the left. The black dorsal plates surface out of the dark against a
 *                backlit blue mist, then IGNITE tail → neck — the signature tell before the breath — each plate
 *                catching with a crackle, arcs jumping between them, the camera panning with the charge front.
 *                CUT-IN (2.34), duotone, on the 1984 portrait's face: the mouth fills with atomic light, the eye
 *                glints — «放射熱線» hōsha netsusen.
 *  S4 2.92–3.60  KAIJU POV, over the monster's shoulder: the miniature Tokyo far below, the tower glowing, the neck
 *                plates blazing at the bottom of frame. The mouth fills with light, the room drops out (the inhale),
 *                and THE BREATH fires (3.12, the character's SFX) from under the lens straight into Tokyo Tower:
 *                SPEED RAMP 0.25× on contact — the lattice goes white-hot (metal groan), snaps at the main deck and
 *                the top half topples (3.22) before our eyes.
 *  S5 3.60–4.32  WIDE, LOW, in front of the skyline · THE CITY BURNS. Behind the miniature towers the spine blazes
 *                and the head looms in silhouette (the portrait keyed into a backlit cut-out, jaw glowing), the beam
 *                pouring out of its mouth. The beam drops to the street and SWEEPS along the skyline towards the
 *                pedestal: block after block of skyscrapers collapses white-hot into the table, two blasts erupt,
 *                the slabs of P1's back row jolt off their rest, a scorched trail glows behind the beam.
 *
 *  III · HERO FRAME
 *  S6 4.32–6.10  LOW HERO ANGLE → mythic pose. The beam climbs the pedestal and focuses on the rest point; the slab
 *                MATERIALISES inside the white-hot core (two outlines collapse onto it). The beam cuts; heroFrame in
 *                atomic ice-blue + title at 4.50. The plates go dark neck → tail and the back sinks into the dark,
 *                the ruins of Tokyo sink back into the basalt, the scorch smoulders; residual charge sparks from the
 *                case. settle 5.86 → 6.08.
 *
 *  Source nods: the tokusatsu miniature city and the Tokyo Tower ritual (lattice in international orange / white,
 *  toppled at the deck) · the footsteps before the monster is seen and the 1954 Tokyo blackout · the roar
 *  «ギャオオオオン» · the dorsal plates lighting up tail → neck before the breath · 放射熱線 (hōsha netsusen, the
 *  atomic heat ray: blue-white, spiralling) · Godzilla 1984's face in the cut-in and his silhouette over the skyline
 *  · «Let them fight.» (2014).
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

/* palette — atomic blue, white-hot, char (Godzilla's own blue is the accent: ctx.colors.secondaryHex) */
const ATOMIC = '#2F8CFF';
const ICE = '#BFE6FF';
const WHITE_HOT = '#EAF7FF';
const DEEP = '#123A7A';
const MIST = '#24548F';
const KEY_COLD = '#9CC8FF';
const WARM = '#FFE9CF';
/** Dorsal plates and hump: dark charcoal (Godzilla's slate, burnt darker). */
const PLATE = '#1A1E23';
const CHAR = '#0B0C0E';
const DUST = ['#5E574D', '#746B5E'] as const;
const DUST_LIT = ['#B8AE9C', '#8F8676'] as const;
const DUST_SMOKE = ['#4A443C', '#3A352F'] as const;
const GRIT = ['#5A5650', '#3C3A36'] as const;
const DEBRIS = ['#CFC7B8', '#8E8778', '#2A2B30', '#16171A'] as const;
const CONCRETE = ['#6A6C70', '#4A4C52', '#8C8A84'] as const;
const SMOKE = ['#4C5A6C', '#3A4554', '#5E6E82'] as const;
/** Tokyo Tower: international orange and white, floodlit at night. */
const TOWER_ORANGE = '#E2531F';
const TOWER_WHITE = '#E8E2D6';
const TOWER_FLOOD = '#FF8A3D';

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_CITY = 0.0;
const T_STEP1 = 0.5;
const T_STEP2 = 0.88;
const T_KING = 1.1;
const T_ROAR = 1.46;
const T_SPINE = 2.02;
const T_RISE = 1.98;
const RISE_DUR = 0.4;
const T_IGNITE = 2.2;
const IGNITE_DUR = 0.46;
const IGNITE_EASE = 'power1.in';
const IGN_MAX = 1.18;
const T_CUTIN = 2.34;
const T_MOUTH = 2.62;
const T_POV = 2.92;
const T_INHALE = 3.05;
const T_BREATH = 3.12;
const T_HIT = 3.17;
const T_TOPPLE = 3.22;
const TOPPLE_DUR = 0.32;
const T_DROP = 3.44;
const T_WIDE = 3.6;
const T_SWEEP = 3.62;
const SWEEP_DUR = 0.56;
const SWEEP_EASE = 'power1.inOut';
const T_LIFT = T_SWEEP + SWEEP_DUR;
const LIFT_DUR = 0.11;
const T_HERO_CUT = 4.32;
const T_FORM = 4.36;
const T_CUT = 4.43;
const T_HERO = 4.5;
const T_DRAIN = 4.47;
const DRAIN_DUR = 0.34;
const T_SINK = 4.52;
const SINK_DUR = 0.45;
const T_RUINS = 4.8;
const T_ARC1 = 4.64;
const T_ARC2 = 4.76;
const T_SETTLE = 5.86;

/* the kaiju: a dark hump along SPINE_Z behind the table, three rows of dorsal plates on it */
const SPINE_Z = -6.3;
const HUMP = { x: 1.2, y: -1.1, rx: 9.0, ry: 1.7, rz: 1.9 } as const;
const TAIL_X = 7.0;
const NECK_X = -4.4;
/** Everything sits this far below its pose until it rises (hidden under the floor). */
const DROP = 4.6;
/** Central row heights, tail → neck (the biggest plates just behind the pedestal). */
const CENTRAL_H = [0.8, 1.15, 1.6, 2.05, 2.45, 2.75, 2.6, 2.1, 1.45] as const;
const PLATE_GLOW = 1.25;
/** Where the breath comes from: the head, out in the dark beyond the neck. */
const MOUTH = new THREE.Vector3(-6.8, 2.3, -5.6);

/* Tokyo Tower: on the back-left corner of the table, in the middle of the skyline */
const TOWER = new THREE.Vector3(-6.6, 0, -2.85);
const TOWER_H = 2.35;
const TOWER_LEVELS = 10;
/** The lattice breaks just above the main deck (level 5 of 10). */
const SPLIT_K = 5;
/** Where the beam first strikes the tower (a little below the break). */
const TOWER_HIT = new THREE.Vector3(TOWER.x, TOWER_H * 0.44, TOWER.z + 0.12);

/* the beam and its scorched trail: a cubic Bézier along the skyline (behind P1's back row) into the pedestal */
const BEAM_W = 0.42;
const TRAIL_Y = 0.052;
const TRAIL_W = 0.66;
const TRAIL_N = 121;
const P0 = new THREE.Vector3(-6.55, TRAIL_Y, -2.45);
const C1 = new THREE.Vector3(-5.1, TRAIL_Y, -3.35);
const C2 = new THREE.Vector3(-3.0, TRAIL_Y, -3.25);
const P3 = new THREE.Vector3(-1.32, TRAIL_Y, -1.25);

/* the miniature city: buildings rise from y = BASE_Y (just under the table top) */
const BASE_Y = -0.06;

/* cut-in: calibrated on public/assets/portraits/godzilla.webp (640 × 768, Godzilla 1984 facing left) */
const IMG_EYE: readonly [number, number] = [190 / 640, 75 / 768];
const IMG_MOUTH: readonly [number, number] = [136 / 640, 162 / 768];
/** Between the eye (0.30, 0.10) and the open jaws (0.21, 0.21), nudged right so the snout, not the sky, fills the window. */
const FACE_FOCUS: readonly [number, number] = [0.3, 0.15];

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

function bezierAt(t: number, out: THREE.Vector3): THREE.Vector3 {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return out.set(a * P0.x + b * C1.x + c * C2.x + d * P3.x, TRAIL_Y, a * P0.z + b * C1.z + c * C2.z + d * P3.z);
}

/** Progress p (0..1) at which a monotonic ease reaches `y`. */
function invEase(ease: (p: number) => number, y: number): number {
  let lo = 0;
  let hi = 1;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    if (ease(m) < y) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** Deterministic RNG (the city is the same every time: the director can frame it). */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

/* ── the miniature city: ONE merged mesh of boxes, risen / lit / collapsed in the shader ──────────────
   aF = (face width, face height, roof flag, building seed) · aB = (path param where the beam destroys it or −1,
   rise stagger, quake amplitude, 0). Windows are a hashed grid on the side faces; `lights` is the share lit. */

interface Building {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  /** Path parameter of the beam's pass (−1: survives). */
  u: number;
}

/** Slot wells of both players, half extents (x, z) around their centres — buildings keep clear of them. */
function slotWells(): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (const s of [-1, 1]) {
    for (const x of [6.73, 5.31, 3.89, 2.47]) out.push({ x: s * x, z: -1.22 });
    for (const x of [6.02, 4.6, 3.18]) out.push({ x: s * x, z: 1.12 });
  }
  return out;
}

function citySpecs(path: readonly THREE.Vector3[]): Building[] {
  const r = rng(1954);
  const wells = slotWells();
  const out: Building[] = [];
  const free = (x: number, z: number, w: number, d: number): boolean => {
    if (Math.abs(x) + w / 2 > 8.45 || z - d / 2 < -3.52 || z + d / 2 > 2.86) return false;
    for (const s of wells) if (Math.abs(x - s.x) < 0.6 + w / 2 && Math.abs(z - s.z) < 0.9 + d / 2) return false;
    if (Math.hypot(x, z + 0.55) < 1.62 + Math.max(w, d) / 2) return false;
    if (Math.abs(x - TOWER.x) < 0.52 + w / 2 && Math.abs(z - TOWER.z) < 0.52 + d / 2) return false;
    for (const b of out) if (Math.abs(x - b.x) < (w + b.w) / 2 + 0.03 && Math.abs(z - b.z) < (d + b.d) / 2 + 0.03) return false;
    return true;
  };
  const push = (x: number, z: number, w: number, d: number, h: number): void => {
    if (free(x, z, w, d)) out.push({ x, z, w, d, h, u: -1 });
  };
  // the skyline: two rows behind each player's back row (taller downtown on P1's side, around the beam's path)
  for (let x = -8.25; x <= 8.3; x += 0.33) {
    if (Math.abs(x) < 1.75) continue;
    for (const z0 of [-3.24, -2.66]) {
      if (r() < 0.1) continue;
      const w = 0.2 + r() * 0.11;
      const d = 0.2 + r() * 0.14;
      const p1 = x < 0;
      const downtown = p1 ? Math.exp(-(((x + 3.6) / 1.6) ** 2)) : 0;
      const h = p1 ? 0.28 + r() ** 1.6 * 0.75 + downtown * (0.25 + r() * 0.45) : 0.18 + r() ** 1.8 * 0.5;
      push(x + (r() - 0.5) * 0.06, z0 + (r() - 0.5) * 0.08, w, d, z0 > -3 ? h * 0.78 : h);
    }
  }
  // low blocks between P1's rows and along its front edge
  for (let x = -7.6; x <= -1.9; x += 0.3) {
    if (r() < 0.25) continue;
    push(x + (r() - 0.5) * 0.05, -0.05 + (r() - 0.5) * 0.06, 0.16 + r() * 0.08, 0.18 + r() * 0.12, 0.1 + r() * 0.22);
  }
  for (let x = -7.6; x <= -1.9; x += 0.31) {
    if (r() < 0.2) continue;
    push(x + (r() - 0.5) * 0.05, 2.45 + (r() - 0.5) * 0.3, 0.18 + r() * 0.1, 0.18 + r() * 0.12, 0.1 + r() * 0.26);
  }
  // who is in the beam's way
  for (const b of out) {
    if (b.x > -1) continue;
    let best = Infinity;
    let bu = 0;
    for (let k = 0; k < path.length; k++) {
      const q = path[k]!;
      const dd = Math.hypot(q.x - b.x, q.z - b.z);
      if (dd < best) {
        best = dd;
        bu = k / (path.length - 1);
      }
    }
    if (best < 0.5) b.u = bu;
  }
  return out;
}

interface City {
  mesh: THREE.Mesh;
  specs: Building[];
  /** 0 = flat under the table top, 1 = standing (lowering it sinks the city with the same stagger). */
  rise: FU;
  /** Share of windows lit (0..1). */
  lights: FU;
  /** Window brightness multiplier (footstep stutter). */
  flick: FU;
  /** Vertical hop of the whole city (footsteps). */
  quake: FU;
}

function makeCity(fx: FxScope, path: readonly THREE.Vector3[], burn: FU, cBlue: CU, cHot: CU): City {
  const specs = citySpecs(path);
  const parts: THREE.BufferGeometry[] = [];
  specs.forEach((b, i) => {
    const full = b.h - BASE_Y;
    const box = new THREE.BoxGeometry(b.w, full, b.d);
    box.translate(b.x, BASE_Y + full / 2, b.z);
    const nrm = box.attributes.normal as THREE.BufferAttribute;
    const n = nrm.count;
    const aF = new Float32Array(n * 4);
    const aB = new Float32Array(n * 4);
    const stagger = Math.min(1, (Math.abs(b.x) - 1.7) / 6.8) * 0.7 + ((i * 0.618) % 1) * 0.3;
    for (let v = 0; v < n; v++) {
      const roof = Math.abs(nrm.getY(v)) > 0.5 ? 1 : 0;
      const faceW = Math.abs(nrm.getX(v)) > 0.5 ? b.d : b.w;
      aF.set([faceW, b.h, roof, i + 1], v * 4);
      aB.set([b.u, stagger, 0.6 + ((i * 0.37) % 1) * 0.8, 0], v * 4);
    }
    box.setAttribute('aF', new THREE.BufferAttribute(aF, 4));
    box.setAttribute('aB', new THREE.BufferAttribute(aB, 4));
    parts.push(box);
  });
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!geo) throw new Error('atomic-breath: could not merge the city');

  const rise = uniform(0);
  const lights = uniform(0);
  const flick = uniform(1);
  const quake = uniform(0);
  const cConcA = uniform(new THREE.Color('#2A2D33'));
  const cConcB = uniform(new THREE.Color('#3B3E45'));
  const cRoof = uniform(new THREE.Color('#17181B'));
  const cWarm = uniform(new THREE.Color('#FFD39A'));
  const cCool = uniform(new THREE.Color('#CFE2FF'));
  const cChar = uniform(new THREE.Color(CHAR));
  const aF = attribute<'vec4'>('aF', 'vec4');
  const aB = attribute<'vec4'>('aB', 'vec4');

  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.82, metalness: 0.08 }));
  // rise (staggered from the pedestal outwards, cubic ease per building) · collapse when the beam passes
  const p = clamp(rise.mul(1.6).sub(aB.y.mul(0.6)), 0.0, 1.0);
  const e = float(1).sub(float(1).sub(p).pow(3.0));
  const target = step(0.0, aB.x);
  const col = clamp(burn.sub(aB.x).mul(7.0), 0.0, 1.0).mul(target);
  const y = positionLocal.y.sub(BASE_Y).mul(e).mul(float(1).sub(col.mul(0.93))).add(BASE_Y).add(quake.mul(0.045).mul(aB.z).mul(float(1).sub(col)));
  mat.positionNode = vec3(positionLocal.x, y, positionLocal.z);

  const seed = aF.w;
  const roof = aF.z;
  const tone = hash(seed.mul(7.0));
  const base = mix(cConcA, cConcB, tone).mul(mx_noise_float(positionLocal.mul(23.0)).mul(0.15).add(0.9));
  mat.colorNode = mix(mix(base, cRoof, roof), cChar, col);

  // windows: a grid on the side faces, a hashed share lit (warm offices, a few cold screens)
  const cols = max(floor(aF.x.div(0.046)), 2.0);
  const rows = max(floor(aF.y.div(0.056)), 1.0);
  const cell = vec2(uv().x.mul(cols), uv().y.mul(rows));
  const id = floor(cell);
  const f = fract(cell);
  const win = step(0.22, f.x).mul(step(f.x, 0.78)).mul(step(0.3, f.y)).mul(step(f.y, 0.8));
  const r1 = hash(id.x.mul(17.0).add(id.y.mul(131.0)).add(seed.mul(1013.0)));
  const r2 = hash(id.x.mul(7.0).add(id.y.mul(19.0)).add(seed.mul(373.0)).add(5.0));
  const lit = step(r1, lights.mul(0.62));
  const wcol = mix(cWarm, cCool, step(0.8, r2));
  const windows = wcol.mul(win.mul(lit).mul(float(1).sub(roof)).mul(flick).mul(float(1).sub(col)).mul(r2.mul(0.8).add(1.1)));
  // white-hot as it collapses, glowing embers in the ruins
  const melt = col.mul(float(1).sub(col)).mul(4.0);
  const ember = step(0.999, col).mul(mx_noise_float(positionLocal.mul(31.0).add(vec3(0.0, time.mul(1.5), 0.0))).mul(0.5).add(0.5)).mul(0.6);
  mat.emissiveNode = windows.mul(2.1).add(mix(cBlue, cHot, melt).mul(melt.mul(3.2).add(ember)));

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  fx.add(mesh);
  return { mesh, specs, rise, lights, flick, quake };
}

/* ── Tokyo Tower: a real lattice (legs, X bracing, rings, two decks, antenna, warning lamp), two pieces ──── */

interface Tower {
  root: THREE.Group;
  lower: THREE.Mesh;
  pivot: THREE.Group;
  /** World-space tip of the antenna, child of the pivot (for the landing). */
  tip: THREE.Object3D;
  /** Night floodlights 0..1. */
  flood: FU;
  /** White-hot 0..1. */
  heat: FU;
  /** Lower part slumping into a stub 0..1. */
  melt: FU;
  splitY: number;
}

function towerHalfWidth(yf: number): number {
  return 0.035 + 0.38 * Math.pow(Math.max(0, 1 - yf), 2.7);
}

function towerBand(yf: number): THREE.Color {
  if (yf > 0.42) return new THREE.Color(Math.floor((yf - 0.42) / 0.058) % 2 === 0 ? TOWER_ORANGE : TOWER_WHITE);
  return new THREE.Color(yf > 0.17 && yf < 0.23 ? TOWER_WHITE : TOWER_ORANGE);
}

function paint(g: THREE.BufferGeometry, c: THREE.Color, info: readonly [number, number, number, number]): THREE.BufferGeometry {
  const n = (g.attributes.position as THREE.BufferAttribute).count;
  const col = new Float32Array(n * 3);
  const inf = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    col.set([c.r, c.g, c.b], i * 3);
    inf.set(info, i * 4);
  }
  g.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  g.setAttribute('aT', new THREE.BufferAttribute(inf, 4));
  return g;
}

function strut(a: THREE.Vector3, b: THREE.Vector3, t: number, c: THREE.Color, yf: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const g = new THREE.BoxGeometry(t, len, t);
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize());
  g.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5), q, new THREE.Vector3(1, 1, 1)));
  return paint(g, c, [yf, 0, 0, 0]);
}

function block(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number, c: THREE.Color, info: readonly [number, number, number, number]): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(sx, sy, sz);
  g.translate(cx, cy, cz);
  return paint(g, c, info);
}

function makeTower(fx: FxScope, cHot: CU): Tower {
  const H = TOWER_H;
  const N = TOWER_LEVELS;
  const lowerParts: THREE.BufferGeometry[] = [];
  const upperParts: THREE.BufferGeometry[] = [];
  const splitY = (H * SPLIT_K) / N;
  const corner = (k: number, sx: number, sz: number): THREE.Vector3 => {
    const w = towerHalfWidth(k / N);
    return new THREE.Vector3(sx * w, (H * k) / N, sz * w);
  };
  const CORNERS: readonly (readonly [number, number])[] = [
    [1, 1],
    [-1, 1],
    [-1, -1],
    [1, -1],
  ];
  for (let k = 0; k < N; k++) {
    const dest = k < SPLIT_K ? lowerParts : upperParts;
    const yf = (k + 0.5) / N;
    const c = towerBand(yf);
    for (let i = 0; i < 4; i++) {
      const [ax, az] = CORNERS[i]!;
      const [bx, bz] = CORNERS[(i + 1) % 4]!;
      // leg
      dest.push(strut(corner(k, ax, az), corner(k + 1, ax, az), 0.055 - 0.032 * yf, c, yf));
      if (k < 8) {
        // X bracing on the face
        dest.push(strut(corner(k, ax, az), corner(k + 1, bx, bz), 0.02, c, yf));
        dest.push(strut(corner(k, bx, bz), corner(k + 1, ax, az), 0.02, c, yf));
      }
      // ring at the top of the level (the split level's ring stays with the lower piece)
      if (k < N - 1) (k + 1 <= SPLIT_K ? lowerParts : upperParts).push(strut(corner(k + 1, ax, az), corner(k + 1, bx, bz), 0.024, towerBand((k + 1) / N), (k + 1) / N));
    }
  }
  const dark = new THREE.Color('#2A2C30');
  // main deck (the two-storey observatory) and top deck, lit windows
  const wMain = towerHalfWidth(0.4) * 2 * 1.45;
  lowerParts.push(block(0, H * 0.4, 0, wMain, 0.12, wMain, dark, [0.4, 0, 1, 0]));
  const wTop = towerHalfWidth(0.7) * 2 * 2.1;
  upperParts.push(block(0, H * 0.7, 0, wTop, 0.075, wTop, dark, [0.7, 0, 1, 0]));
  // antenna in bands, and the aircraft warning lamp
  for (let i = 0; i < 4; i++) {
    const y0 = H + i * 0.11;
    upperParts.push(block(0, y0 + 0.055, 0, 0.034 - i * 0.005, 0.11, 0.034 - i * 0.005, new THREE.Color(i % 2 ? TOWER_WHITE : TOWER_ORANGE), [1, 0, 0, 0]));
  }
  upperParts.push(block(0, H + 0.465, 0, 0.05, 0.05, 0.05, new THREE.Color('#FF2A1A'), [1, 1, 0, 0]));
  // concrete footings under the legs
  for (const [sx, sz] of CORNERS) {
    const w = towerHalfWidth(0);
    lowerParts.push(block(sx * w, 0.02, sz * w, 0.11, 0.08, 0.11, new THREE.Color('#3A3B3E'), [0, 0, 0, 0]));
  }

  const lowerGeo = mergeGeometries(lowerParts, false);
  const upperGeo = mergeGeometries(upperParts, false);
  for (const p of [...lowerParts, ...upperParts]) p.dispose();
  if (!lowerGeo || !upperGeo) throw new Error('atomic-breath: could not merge Tokyo Tower');
  // the top piece hinges on the front edge of the break (it falls towards the players, away from the breath)
  const hinge = new THREE.Vector3(0, splitY, towerHalfWidth(SPLIT_K / N));
  upperGeo.translate(-hinge.x, -hinge.y, -hinge.z);

  const flood = uniform(0);
  const heat = uniform(0);
  const cFlood = uniform(new THREE.Color(TOWER_FLOOD));
  const cWin = uniform(new THREE.Color('#FFE2B0'));
  const cLamp = uniform(new THREE.Color('#FF2A1A'));
  const aCol = attribute<'vec3'>('aCol', 'vec3');
  const aT = attribute<'vec4'>('aT', 'vec4');

  const build = (melt: FU | null): THREE.MeshStandardNodeMaterial => {
    const m = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.55, metalness: 0.35 }));
    if (melt) {
      // the lower lattice slumps into a glowing stub (more at the top than at the feet)
      const k = melt.mul(aT.x.mul(1.6).add(0.2)).min(0.92);
      m.positionNode = vec3(positionLocal.x.mul(float(1).add(melt.mul(0.25))), positionLocal.y.mul(float(1).sub(k)), positionLocal.z.mul(float(1).add(melt.mul(0.25))));
    }
    m.colorNode = mix(aCol, vec3(0.05, 0.05, 0.06), heat.mul(0.6));
    const deckWin = aT.z.mul(step(0.5, fract(positionLocal.x.mul(22.0).add(positionLocal.z.mul(22.0))))).mul(flood);
    const blink = step(0.45, fract(time.mul(1.4)));
    const glow = aCol.mul(cFlood).mul(flood.mul(1.15).mul(aT.x.mul(0.5).add(0.6)));
    const hot = cHot.mul(heat.mul(heat).mul(2.6)).mul(mx_noise_float(positionLocal.mul(9.0).add(vec3(0.0, time.mul(3.0), 0.0))).mul(0.3).add(0.85));
    m.emissiveNode = glow.add(cWin.mul(deckWin).mul(1.6)).add(cLamp.mul(aT.y).mul(blink.mul(5.0).add(0.4))).add(hot);
    return m;
  };
  const melt = uniform(0);
  const lower = new THREE.Mesh(lowerGeo, build(melt));
  const upper = new THREE.Mesh(upperGeo, build(null));
  lower.frustumCulled = false;
  upper.frustumCulled = false;
  const pivot = new THREE.Group();
  pivot.position.copy(hinge);
  pivot.add(upper);
  const tip = new THREE.Object3D();
  tip.position.set(-hinge.x, H + 0.46 - hinge.y, -hinge.z);
  pivot.add(tip);
  const root = new THREE.Group();
  root.position.copy(TOWER);
  root.rotation.y = 0.32;
  root.add(lower, pivot);
  root.scale.set(1, 1e-3, 1);
  fx.add(root);
  return { root, lower, pivot, tip, flood, heat, melt, splitY };
}

/* ── Godzilla's head in silhouette for the wide shot: the portrait's own head, luminance-keyed (the dark suit
   against the bright sky), mirrored to face the city, backlit by the atomic glow along its edge and lit from
   inside the jaws. A billboard turned towards the wide shot's camera, the mouth exactly on MOUTH. ───────── */

interface Head {
  mesh: THREE.Mesh;
  opacity: FU;
  glow: FU;
}

/** Head + neck crop of the portrait (fractions of the image from the top-left). */
const HEAD_CROP = { u0: 0.1, u1: 0.62, v0: 0.0, v1: 0.36 } as const;

function makeHead(fx: FxScope, tex: THREE.Texture, facing: THREE.Vector3, cBlue: CU, cHot: CU): Head {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const iw = img?.width ?? 640;
  const ih = img?.height ?? 768;
  const { u0, u1, v0, v1 } = HEAD_CROP;
  const H = 2.8;
  const W = (H * ((u1 - u0) * iw)) / ((v1 - v0) * ih);
  // mouth in plane uv (mirrored: the snout points to +x, towards the city)
  const mu = (u1 - IMG_MOUTH[0]) / (u1 - u0);
  const mv = 1 - (IMG_MOUTH[1] - v0) / (v1 - v0);
  const opacity = uniform(0);
  const glow = uniform(0);
  const cBody = uniform(new THREE.Color('#05070A'));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.NormalBlending }),
  );
  const q = uv();
  const ix = float(u1).sub(q.x.mul(u1 - u0));
  const iy = float(v0).add(float(1).sub(q.y).mul(v1 - v0));
  const tap = (dx: number, dy: number) => luminance(texture(tex, vec2(ix.add(dx), float(1).sub(iy).add(dy))).rgb);
  const l0 = tap(0, 0);
  const l1 = tap(0.006, 0);
  const l2 = tap(-0.006, 0);
  const l3 = tap(0, 0.006);
  const l4 = tap(0, -0.006);
  // dark wins (fills the white scale highlights inside the body); the spread of the taps is the silhouette's edge
  const lMin = min(min(min(l0, l1), min(l2, l3)), l4);
  const lMax = max(max(max(l0, l1), max(l2, l3)), l4);
  const sil = smoothstep(0.6, 0.42, lMin);
  // rim only where the body meets open sky (not along every white scale)
  const rim = sil.mul(smoothstep(0.72, 0.86, lMax)).mul(smoothstep(0.2, 0.38, lMin).oneMinus().mul(0.5).add(0.5));
  // the neck and the back melt into the dark
  const fade = smoothstep(0.0, 0.38, q.y).mul(smoothstep(0.0, 0.3, q.x));
  // light pouring out of the jaws
  const d = length(q.sub(vec2(mu, mv)).mul(vec2(W / H, 1.0)));
  const jaw = exp(d.mul(-7.0)).mul(glow);
  const lit = clamp(jaw.mul(2.2).add(rim.mul(glow.mul(0.6).add(0.5))), 0.0, 1.0);
  mat.colorNode = mix(cBody, cBlue.mul(2.2), lit).add(cHot.mul(jaw.mul(jaw).mul(2.5)));
  mat.opacityNode = clamp(sil.add(rim).mul(fade), 0.0, 1.0).mul(opacity);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, H), mat);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.position.copy(MOUTH);
  mesh.lookAt(facing);
  // put the mouth (plane-local) exactly on MOUTH
  const local = new THREE.Vector3((mu - 0.5) * W, (mv - 0.5) * H, 0).applyQuaternion(mesh.quaternion);
  mesh.position.sub(local);
  fx.add(mesh);
  // the atomic glow lights the haze behind the head, so the black silhouette reads against it
  const back = additiveMat(fx);
  const r = length(uv().sub(vec2(0.5, 0.5)).mul(vec2(1.0, 1.25)));
  const cMist = uniform(new THREE.Color(MIST));
  back.colorNode = mix(cBlue, cMist, smoothstep(0.0, 0.45, r)).mul(glow.mul(1.7));
  back.opacityNode = smoothstep(0.5, 0.05, r).mul(mx_noise_float(vec3(uv().mul(4.0), time.mul(0.4))).mul(0.25).add(0.8)).mul(opacity);
  const backMesh = new THREE.Mesh(new THREE.PlaneGeometry(W * 1.9, H * 1.6), back);
  backMesh.renderOrder = 3;
  backMesh.frustumCulled = false;
  mesh.add(backMesh);
  backMesh.position.set(0, 0, -1.2);
  backMesh.quaternion.identity();
  return { mesh, opacity, glow };
}

/* ── the kaiju: hump + dorsal plates, ONE merged mesh, risen and ignited in the shader ─────────────
   Per-vertex aInfo = (ignition order 0 tail → 1 neck, rise stagger, height on the plate 0 → 1,
   flag: -1 hump · 0 plate face · 1 plate edge wall). */

function humpY(x: number, dz: number): number {
  const k = 1 - ((x - HUMP.x) / HUMP.rx) ** 2 - (dz / HUMP.rz) ** 2;
  return HUMP.y + HUMP.ry * Math.sqrt(Math.max(0, k));
}

const riseStagger = (x: number): number => Math.min(1, Math.abs(x - HUMP.x) / 8);

interface PlateSpec {
  x: number;
  z: number;
  base: number;
  h: number;
  tilt: number;
  lean: number;
  order: number;
  central: boolean;
}

function plateSpecs(): PlateSpec[] {
  const out: PlateSpec[] = [];
  const n = CENTRAL_H.length;
  const xAt = (i: number): number => TAIL_X + ((NECK_X - TAIL_X) * i) / (n - 1);
  const orderAt = (x: number): number => Math.min(1, Math.max(0, (TAIL_X - x) / (TAIL_X - NECK_X)));
  for (let i = 0; i < n; i++) {
    const x = xAt(i);
    out.push({ x, z: SPINE_Z, base: humpY(x, 0) - 0.24, h: CENTRAL_H[i]!, tilt: 0, lean: 0.12 + Math.random() * 0.08, order: i / (n - 1), central: true });
  }
  for (let i = 0; i < n - 1; i++) {
    const hc = (CENTRAL_H[i]! + CENTRAL_H[i + 1]!) / 2;
    for (const side of [1, -1] as const) {
      const x = xAt(i + 0.5) + (Math.random() - 0.5) * 0.35;
      const dz = 0.55 * side;
      out.push({
        x,
        z: SPINE_Z + dz,
        base: humpY(x, dz) - 0.2,
        h: hc * (side > 0 ? 0.52 : 0.62),
        tilt: 0.24 * side,
        lean: 0.1 + Math.random() * 0.1,
        order: orderAt(x),
        central: false,
      });
    }
  }
  return out;
}

/** Right half of a unit plate (base y 0 → apex y 1): maple-leaf lobes and notches. */
const OUTLINE: readonly (readonly [number, number])[] = [
  [0.42, 0.0],
  [0.5, 0.1],
  [0.4, 0.17],
  [0.56, 0.31],
  [0.34, 0.36],
  [0.48, 0.53],
  [0.26, 0.57],
  [0.34, 0.72],
  [0.15, 0.75],
  [0.18, 0.88],
  [0.06, 0.89],
];

function plateShape(lean: number): THREE.Shape {
  const jit = (): number => (Math.random() - 0.5) * 0.035;
  const right = OUTLINE.map(([x, y], i): [number, number] => [x + (i ? jit() : 0), y + (i ? jit() : 0)]);
  const left = OUTLINE.map(([x, y], i): [number, number] => [-x + (i ? jit() : 0), y + (i ? jit() : 0)]).reverse();
  const pts: [number, number][] = [...right, [0, 1], ...left];
  // serrated edges: a small outward tooth in the middle of every edge (not along the buried base)
  const teeth: [number, number][] = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    teeth.push(a);
    if (i === pts.length - 1) break;
    const b = pts[i + 1]!;
    const mx = (a[0] + b[0]) / 2;
    const my = (a[1] + b[1]) / 2;
    let nx = b[1] - a[1];
    let ny = -(b[0] - a[0]);
    const nl = Math.hypot(nx, ny) || 1;
    nx /= nl;
    ny /= nl;
    if (nx * mx + ny * (my - 0.45) < 0) {
      nx = -nx;
      ny = -ny;
    }
    const amp = 0.02 + Math.random() * 0.02;
    teeth.push([mx + nx * amp, my + ny * amp]);
  }
  const shape = new THREE.Shape();
  teeth.forEach(([x, y], i) => {
    // the tip sweeps back towards the tail (+x), like the real thing
    const lx = x + lean * y * y;
    if (i === 0) shape.moveTo(lx, y);
    else shape.lineTo(lx, y);
  });
  shape.closePath();
  return shape;
}

function plateGeometry(s: PlateSpec): THREE.BufferGeometry {
  const geo = new THREE.ExtrudeGeometry(plateShape(s.lean), {
    depth: 1,
    steps: 1,
    bevelEnabled: true,
    bevelThickness: 0.16,
    bevelSize: 0.016,
    bevelSegments: 1,
    curveSegments: 1,
  });
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const lids = geo.groups[0];
  const lidEnd = lids ? lids.start + lids.count : 0;
  const info = new Float32Array(pos.count * 4);
  const rs = riseStagger(s.x);
  for (let i = 0; i < pos.count; i++) {
    info[i * 4] = s.order;
    info[i * 4 + 1] = rs;
    info[i * 4 + 2] = Math.min(1, Math.max(0, pos.getY(i)));
    info[i * 4 + 3] = i >= lidEnd ? 1 : 0;
  }
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  geo.clearGroups();
  geo.translate(0, 0, -0.5);
  geo.scale(s.h * 0.72, s.h, 0.1 + s.h * 0.035);
  if (s.tilt) geo.rotateX(s.tilt);
  geo.translate(s.x, s.base, s.z);
  return geo;
}

function humpGeometry(): THREE.BufferGeometry {
  const sphere = new THREE.SphereGeometry(1, 72, 24);
  const geo = sphere.toNonIndexed();
  sphere.dispose();
  geo.scale(HUMP.rx, HUMP.ry, HUMP.rz);
  geo.translate(HUMP.x, HUMP.y, SPINE_Z);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const info = new Float32Array(pos.count * 4);
  for (let i = 0; i < pos.count; i++) {
    info[i * 4] = 0.5;
    info[i * 4 + 1] = riseStagger(pos.getX(i));
    info[i * 4 + 2] = 0;
    info[i * 4 + 3] = -1;
  }
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  return geo;
}

interface Kaiju {
  mesh: THREE.Mesh;
  /** 0 = sunk out of sight, 1 = fully surfaced. */
  rise: FU;
  /** Ignition front along the spine (0 tail → 1 neck; > 1.17 all lit; lowering it drains the plates neck-first). */
  ignite: FU;
  /** Extra all-over glow while the breath charges. */
  blaze: FU;
  /** Push towards white-hot. */
  heat: FU;
  /** Central-row plate tips (world, surfaced), tail → neck. */
  tips: THREE.Vector3[];
  heights: number[];
}

function makeKaiju(fx: FxScope, cBlue: CU, cHot: CU): Kaiju {
  const specs = plateSpecs();
  const parts = specs.map(plateGeometry);
  parts.push(humpGeometry());
  const geo = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!geo) throw new Error('atomic-breath: could not merge the dorsal plates');

  const rise = uniform(0);
  const ignite = uniform(0);
  const blaze = uniform(0);
  const heat = uniform(0);
  const cPlate = uniform(new THREE.Color(PLATE));
  const info = attribute<'vec4'>('aInfo', 'vec4');
  const order = info.x;
  const flag = info.w;
  const hgt = info.z;

  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0.05 }));
  // staggered surfacing (the middle of the back first), cubic ease-out per vertex
  const p = clamp(rise.mul(1.5).sub(info.y.mul(0.5)), 0.0, 1.0);
  const e = float(1).sub(float(1).sub(p).pow(3.0));
  mat.positionNode = positionLocal.sub(vec3(0.0, float(1).sub(e).mul(DROP), 0.0));
  mat.colorNode = cPlate.mul(mx_noise_float(positionLocal.mul(7.0)).mul(0.22).add(0.85));

  const isPlate = step(0.0, flag);
  const edge = flag.max(0.0);
  const charge = clamp(ignite.sub(order).mul(6.0), 0.0, 1.0);
  // a flare as each plate catches (and a sputter as it dies)
  const pop = charge.mul(float(1).sub(charge)).mul(4.0);
  const n = mx_noise_float(vec3(positionLocal.x.mul(2.4), positionLocal.y.mul(2.4).sub(time.mul(5.5)), positionLocal.z.mul(2.4).add(order.mul(9.0))));
  const veins = smoothstep(0.14, 0.0, abs(n));
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const grad = hgt.pow(1.4).mul(0.8).add(0.2);
  const flick = mx_noise_float(vec3(time.mul(17.0), order.mul(23.0), 0.5)).mul(0.3).add(0.9);
  const lvl = charge.add(pop.mul(0.9)).mul(flick).add(blaze.mul(grad).mul(0.5));
  const body = grad.mul(0.2).add(edge.mul(1.8)).add(veins.mul(hgt.add(0.3)).mul(0.9)).add(fres.mul(0.35));
  const hot = clamp(heat.mul(grad).mul(0.45).add(pop.mul(0.5)).add(edge.mul(heat).mul(0.45)), 0.0, 1.0);
  mat.emissiveNode = mix(cBlue, cHot, hot).mul(lvl).mul(body).mul(isPlate).mul(PLATE_GLOW);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  fx.add(mesh);

  const central = specs.filter((s) => s.central);
  const tips = central.map((s) => new THREE.Vector3(s.x + s.lean * s.h * 0.72, s.base + s.h * 0.97, s.z));
  return { mesh, rise, ignite, blaze, heat, tips, heights: central.map((s) => s.h) };
}

/* ── backlit mist far behind the kaiju: the plates rise as black silhouettes against it ───────── */
interface Mist {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeMist(fx: FxScope): Mist {
  const inten = uniform(0);
  const col = uniform(new THREE.Color(MIST));
  const mat = additiveMat(fx);
  const u = uv().x;
  const v = uv().y;
  const n1 = mx_noise_float(vec3(u.mul(5.0).add(time.mul(0.05)), v.mul(2.5).sub(time.mul(0.12)), 0.3)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(u.mul(13.0).sub(time.mul(0.1)), v.mul(6.0), 2.7)).mul(0.5).add(0.5);
  const band = smoothstep(0.24, 0.42, v).mul(smoothstep(0.86, 0.5, v));
  const side = smoothstep(0.0, 0.25, u).mul(smoothstep(1.0, 0.78, u));
  mat.colorNode = col.mul(inten);
  mat.opacityNode = band.mul(side).mul(n1.mul(0.75).add(n2.mul(0.35))).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(22, 12), mat);
  mesh.position.set(2.5, 2.0, -10.5);
  mesh.renderOrder = 2;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the atomic breath: turbulent sheath + white spiralling core + counter-rotating helix ─────── */
interface Beam {
  group: THREE.Group;
  sheath: THREE.Mesh;
  core: THREE.Mesh;
  helix: THREE.Mesh;
  lenU: FU;
  sheathI: FU;
  coreI: FU;
  helixI: FU;
}

function makeBeam(fx: FxScope, cBlue: CU, cHot: CU): Beam {
  const lenU = uniform(8);
  const sheathI = uniform(0);
  const coreI = uniform(0);
  const helixI = uniform(0);
  const geo = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true);
  geo.translate(0, 0.5, 0);
  // the angle is sampled on a circle in noise space: no seam at u = 0/1
  const a = uv().x.mul(TAU);
  const ring = vec2(cos(a), sin(a));
  const along = uv().y.mul(lenU);
  const f = abs(dot(normalView, positionViewDirection));

  const sheathMat = additiveMat(fx, THREE.FrontSide);
  const t1 = mx_noise_float(vec3(ring.mul(1.4), along.mul(0.8).sub(time.mul(14.0)))).mul(0.5).add(0.5);
  const t2 = mx_noise_float(vec3(ring.mul(2.8).add(7.0), along.mul(2.1).sub(time.mul(26.0)))).mul(0.5).add(0.5);
  const turb = t1.mul(0.65).add(t2.mul(0.35));
  sheathMat.colorNode = cBlue.mul(sheathI).mul(turb.mul(0.7).add(0.55)).add(cHot.mul(f.pow(5.0)).mul(sheathI.mul(0.45)));
  sheathMat.opacityNode = f.pow(1.5).mul(turb.mul(0.8).add(0.3)).min(1.0);

  const coreMat = additiveMat(fx, THREE.FrontSide);
  const spiral = sin(a.mul(3.0).add(along.mul(2.6)).sub(time.mul(46.0))).mul(0.5).add(0.5);
  const strand = smoothstep(0.55, 0.95, spiral);
  const spine = f.pow(2.2);
  coreMat.colorNode = mix(cBlue, cHot, spine.mul(0.7).add(strand.mul(0.5)).min(1.0)).mul(coreI);
  coreMat.opacityNode = spine.mul(0.85).add(strand.mul(f.pow(0.6)).mul(0.6)).min(1.0);

  const helixMat = additiveMat(fx, THREE.DoubleSide);
  const hel = sin(a.mul(2.0).sub(along.mul(1.5)).add(time.mul(30.0))).mul(0.5).add(0.5);
  const band = smoothstep(0.82, 0.97, hel);
  const hn = mx_noise_float(vec3(ring.mul(1.1), along.mul(1.3).sub(time.mul(18.0)))).mul(0.4).add(0.8);
  helixMat.colorNode = cBlue.mul(helixI).add(cHot.mul(band).mul(helixI.mul(0.4)));
  helixMat.opacityNode = band.mul(hn).mul(f.pow(0.4)).mul(0.9).min(1.0);

  const mk = (m: THREE.Material, order: number): THREE.Mesh => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    mesh.scale.set(1e-4, 1, 1e-4);
    return mesh;
  };
  const sheath = mk(sheathMat, 25);
  const core = mk(coreMat, 26);
  const helix = mk(helixMat, 24);
  const group = new THREE.Group();
  group.add(sheath, core, helix);
  group.position.copy(MOUTH);
  fx.add(group);
  return { group, sheath, core, helix, lenU, sheathI, coreI, helixI };
}

/* ── plasma splash where the beam meets the stone (flat, rides the hit point) ───────────────── */
interface Splash {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeSplash(fx: FxScope, cBlue: CU, cHot: CU): Splash {
  const inten = uniform(0);
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const core = smoothstep(0.32, 0.0, r);
  const halo = smoothstep(1.0, 0.05, r).pow(2.2);
  const rip = sin(r.mul(24.0).sub(time.mul(36.0))).mul(0.5).add(0.5);
  const n = mx_noise_float(vec3(q.mul(3.0), time.mul(4.0))).mul(0.3).add(0.85);
  mat.colorNode = mix(cBlue, cHot, core).mul(inten);
  mat.opacityNode = core.add(halo.mul(rip.mul(0.45).add(0.35)).mul(n)).mul(step(r, 1.0)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.8, 2.8), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.copy(P0);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the scorched trail: charred stone (normal blend) with a white-hot → blue smouldering core ── */
interface Trail {
  mesh: THREE.Mesh;
  /** Path parameter scorched so far (same law as the beam's hit point). */
  burn: FU;
  cool: FU;
  charAmt: FU;
}

function makeTrail(fx: FxScope, path: readonly THREE.Vector3[], cBlue: CU, cHot: CU): Trail {
  const n = path.length;
  const pos = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);
  const idx: number[] = [];
  const tan = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const p = path[i]!;
    tan.subVectors(path[Math.min(n - 1, i + 1)]!, path[Math.max(0, i - 1)]!).normalize();
    const half = (TRAIL_W / 2) * (0.85 + (0.3 * i) / (n - 1));
    const sx = -tan.z * half;
    const sz = tan.x * half;
    pos.set([p.x + sx, TRAIL_Y, p.z + sz, p.x - sx, TRAIL_Y, p.z - sz], i * 6);
    const u = i / (n - 1);
    uvs.set([u, 0, u, 1], i * 4);
    if (i < n - 1) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);

  const burn = uniform(0);
  const cool = uniform(0);
  const charAmt = uniform(1);
  const cChar = uniform(new THREE.Color(CHAR));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.NormalBlending }),
  );
  const u = uv().x;
  const v = uv().y;
  const across = abs(v.sub(0.5)).mul(2.0);
  const rag = mx_noise_float(vec3(u.mul(34.0), 0.5, 1.3)).mul(0.2).add(mx_noise_float(vec3(u.mul(97.0), 2.0, 4.1)).mul(0.08));
  const edge = rag.add(0.8);
  const charMask = smoothstep(edge, edge.sub(0.25), across);
  const coreW = rag.mul(0.6).add(0.3);
  const coreMask = smoothstep(coreW, coreW.mul(0.2), across);
  const w = mx_worley_noise_vec2(vec2(u.mul(70.0), v.mul(3.2)));
  const cracks = smoothstep(0.09, 0.0, w.y.sub(w.x)).mul(charMask);
  const age = burn.sub(u);
  const shown = smoothstep(-0.002, 0.004, age);
  const fresh = clamp(float(1).sub(age.mul(4.5)), 0.0, 1.0).pow(2.0);
  const heat = fresh.mul(0.85).add(0.3).mul(float(1).sub(cool));
  const flick = mx_noise_float(vec3(u.mul(20.0), time.mul(6.0), 0.0)).mul(0.25).add(0.85);
  const glow = coreMask.add(cracks.mul(0.65)).mul(heat).mul(flick);
  const hotCol = mix(cBlue, cHot, fresh.mul(coreMask)).mul(3.0);
  mat.colorNode = mix(cChar, hotCol, glow.min(1.0));
  mat.opacityNode = max(charMask.mul(0.88).mul(charAmt), glow).mul(shown).min(1.0);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 17;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, burn, cool, charAmt };
}

/* ── glowing orbs (mouth, impact dome, focus core): additive spheres scaled from the hook ─────── */
interface Orb {
  mesh: THREE.Mesh;
  inten: Knob;
}

function makeOrb(fx: FxScope, col: string, fresnelPower: number): Orb {
  const h = fx.glowMaterial({ color: col, intensity: 0, fresnelPower, side: THREE.FrontSide });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 20), h.material);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  mesh.scale.setScalar(1e-4);
  fx.add(mesh);
  return { mesh, inten: h.intensity };
}


const atomicBreath: CinematicDef = {
  id: 'atomic-breath',
  title: 'RESPIRO ATOMICO',
  subtitle: 'Godzilla — Tokyo era solo il riscaldamento.',
  owner: 'godzilla',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, rest, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);
    const breathKey = character.vfx.sfxKey || 'mythic_explosion';
    const ACCENT = ctx.colors.secondaryHex;
    const C = rest.position.clone();
    /*
     * Table slabs get jolted by overlapping events (the tower top crashing down, then the sweep). FxScope.jolt
     * snapshots the transform at call time, so a jolt started mid-jolt would "restore" a lifted pose. Every jolt
     * here first snaps the slab back to its true rest (captured now, before anything moves) and a final restore
     * runs before settle.
     */
    const tableBase = tableSlabs.map((s) => ({ g: s.group, p: s.group.position.clone(), r: s.group.rotation.clone() }));
    const restoreSlab = (g: THREE.Object3D): void => {
      for (const b of tableBase) {
        if (b.g !== g) continue;
        g.position.copy(b.p);
        g.rotation.copy(b.r);
      }
    };
    const joltSlab = (g: THREE.Object3D, o: Parameters<FxScope['jolt']>[1]): void => {
      restoreSlab(g);
      fx.jolt(g, o);
    };
    const disc = pedestalTop.clone();
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();

    const cBlue = uniform(new THREE.Color(ATOMIC));
    const cHot = uniform(new THREE.Color(WHITE_HOT));

    const path: THREE.Vector3[] = [];
    for (let i = 0; i < TRAIL_N; i++) path.push(bezierAt(i / (TRAIL_N - 1), new THREE.Vector3()));

    /* ── build everything up-front (materials compile during the prelude) ─────────────── */
    const kaiju = makeKaiju(fx, cBlue, cHot);
    const mist = makeMist(fx);
    const trail = makeTrail(fx, path, cBlue, cHot);
    const city = makeCity(fx, path, trail.burn, cBlue, cHot);
    const tower = makeTower(fx, cHot);
    const head = makeHead(fx, c.portrait.texture, new THREE.Vector3(-0.7, 1.0, 3.05), cBlue, cHot);
    const beam = makeBeam(fx, cBlue, cHot);
    const splash = makeSplash(fx, cBlue, cHot);
    const mouthCore = makeOrb(fx, WHITE_HOT, 0);
    const mouthHalo = makeOrb(fx, ATOMIC, 1.4);
    const dome = makeOrb(fx, ICE, 1.1);
    const focusCore = makeOrb(fx, WHITE_HOT, 0);
    const focusHalo = makeOrb(fx, ACCENT, 1.6);
    mouthCore.mesh.position.copy(MOUTH);
    mouthHalo.mesh.position.copy(MOUTH);
    focusCore.mesh.position.copy(C);
    focusHalo.mesh.position.copy(C);
    const tips = kaiju.tips;

    /* per-frame driver: the timeline tweens these numbers, the hook turns them into meshes and lights */
    const drive = { mouth: 0, reach: 0, w: 0, s: 0, aim: 0, lift: 0, splash: 0, dome: 0, focus: 0 };
    const hit = bezierAt(0, new THREE.Vector3());
    const end = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const front = tips[0]!.clone();
    let beamLight: THREE.PointLight | null = null;
    let frontLight: THREE.PointLight | null = null;
    const frontAt = (k: number, out: THREE.Vector3): void => {
      const f = Math.min(1, Math.max(0, k)) * (tips.length - 1);
      const i = Math.min(tips.length - 2, Math.floor(f));
      out.lerpVectors(tips[i]!, tips[i + 1]!, f - i);
    };

    fx.onUpdate((_dt, t) => {
      bezierAt(drive.s, hit);
      if (drive.aim < 1) hit.lerpVectors(TOWER_HIT, hit, drive.aim);
      if (drive.lift > 0) hit.lerp(C, drive.lift);
      // the beam: from the mouth to the (travelling) hit point, a little into the target
      end.copy(MOUTH).lerp(hit, drive.reach);
      dir.subVectors(end, MOUTH);
      let len = dir.length();
      if (len > 1e-3) {
        dir.divideScalar(len);
        beam.group.quaternion.setFromUnitVectors(UP, dir);
      } else len = 1e-3;
      if (drive.reach >= 1) len += 0.15;
      const w = Math.max(1e-4, drive.w * (1 + 0.07 * Math.sin(t * 71) + 0.05 * Math.sin(t * 43 + 1.7)));
      beam.sheath.scale.set(w, len, w);
      beam.core.scale.set(w * 0.4, len, w * 0.4);
      beam.helix.scale.set(w * 1.32, len, w * 1.32);
      beam.lenU.value = len;
      // the mouth fills with light
      const m = drive.mouth * (1 + 0.12 * Math.sin(t * 38));
      mouthCore.mesh.scale.setScalar(Math.max(1e-4, 0.15 * m));
      mouthHalo.mesh.scale.setScalar(Math.max(1e-4, 0.34 * m));
      // the foot of the beam
      splash.mesh.position.set(hit.x, TRAIL_Y + 0.012, hit.z);
      splash.inten.value = 4 * drive.splash * (0.85 + 0.15 * Math.sin(t * 53));
      dome.mesh.position.copy(hit);
      dome.mesh.scale.setScalar(Math.max(1e-4, (0.25 + 0.13 * drive.aim) * drive.dome * (1 + 0.15 * Math.sin(t * 61))));
      const fc = drive.focus * (1 + 0.1 * Math.sin(t * 47));
      focusCore.mesh.scale.setScalar(Math.max(1e-4, 0.3 * fc));
      focusHalo.mesh.scale.setScalar(Math.max(1e-4, 0.62 * fc));
      if (beamLight) beamLight.position.set(hit.x, hit.y + 0.7, hit.z + 0.3);
      // the ignition front rides up the spine
      frontAt(kaiju.ignite.value - 0.06, front);
      if (frontLight) frontLight.position.set(front.x, front.y + 0.3, front.z + 1.4);
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.035, exposure: 0.74, key: 0.14, duration: 0.3 });
    tl.call(() => {
      rig.breathing = 0;
      rig.parallax = 0;
      fx.key({ color: KEY_COLD, angle: 0.15, duration: 0.3 });
      fx.pedestalGlow(DEEP, 0.4, 0.3);
      fx.post('saturation', 0.85, 0.3);
      fx.edgeGlow(DEEP, 0.06, 0.3);
    }, [], 0);

    // S1 — street level among the miniatures, down the avenue to Tokyo Tower
    c.shot(0, { position: [-2.55, 0.44, -1.5], target: [-6.6, 1.2, -2.95], fov: 42 }, {
      to: { position: [-3.05, 0.5, -1.62], target: [-6.6, 1.28, -2.95], fov: 41 },
      hold: T_KING,
      roll: 0.02,
      rollTo: 0,
    });
    // the model city pops up out of the basalt, windows flick on, the tower lights up last
    tl.to(city.rise, { value: 1, duration: 0.5, ease: 'power2.out' }, T_CITY);
    tl.to(tower.root.scale, { y: 1, duration: 0.5, ease: 'back.out(1.3)' }, T_CITY + 0.04);
    tl.fromTo(city.lights, { value: 0 }, { value: 1, duration: 0.3, ease: 'power1.in', immediateRender: false }, T_CITY + 0.14);
    tl.fromTo(tower.flood, { value: 0 }, { value: 1, duration: 0.06, ease: 'none', immediateRender: false }, T_CITY + 0.3);
    tl.to(tower.flood, { value: 0.35, duration: 0.03, ease: 'none' }, T_CITY + 0.36);
    tl.to(tower.flood, { value: 1, duration: 0.05, ease: 'none' }, T_CITY + 0.4);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.34, rate: 0.72 });
      fx.sfx('card_whoosh', { volume: 0.22, rate: 0.6 });
      fx.burst({
        count: 26,
        at: [-4.8, 0.06, -2.9],
        spread: [3.4, 0.03, 0.5],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.2, 0.6] },
        life: [0.5, 0.8],
        size: [0.12, 0.24],
        endScale: 2.2,
        color: DUST_SMOKE,
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.28,
      });
    }, [], T_CITY + 0.02);
    tl.call(() => fx.sfx('stat_tick', { volume: 0.14, rate: 1.5 }), [], T_CITY + 0.2);
    tl.call(() => fx.sfx('stat_tick', { volume: 0.12, rate: 1.25 }), [], T_CITY + 0.31);
    tl.call(() => fx.sfx('ui_click', { volume: 0.16, rate: 0.8 }), [], T_CITY + 0.3);

    c.caption(0.34, {
      speaker: 'Dr. Ishirō Serizawa',
      line: 'Lasciamoli combattere.',
      original: 'Let them fight.',
      cps: 34,
      hold: 1.0,
    });

    const ceilingDust = (k: number): void => {
      fx.burst({
        count: Math.round(70 * k),
        at: [-2.5, 6.8, -1.6],
        spread: [7.5, 0.4, 2.4],
        velocity: { dir: [0, -1, 0], cone: 0.2, speed: [0.1, 0.6] },
        life: [1.3, 1.8],
        size: [0.012, 0.028],
        color: DUST,
        gravity: 3,
        drag: 0.5,
        shape: 'dot',
        blend: 'alpha',
        intensity: 0.65,
        delay: [0.05, 0.25],
      });
      // through the key cone and over the avenue: these catch the light
      fx.burst({
        count: Math.round(46 * k),
        at: [-4.2, 3.4, -2.2],
        spread: [2.2, 1.6, 0.9],
        velocity: { dir: [0, -1, 0], cone: 0.25, speed: [0.1, 0.5] },
        life: [1.0, 1.4],
        size: [0.01, 0.022],
        color: DUST_LIT,
        gravity: 2.6,
        drag: 0.6,
        shape: 'dot',
        blend: 'alpha',
        intensity: 0.85,
        delay: [0.02, 0.2],
      });
      // sheets of dust pouring off the ceiling beam
      fx.burst({
        count: Math.round(14 * k),
        at: [-1, 6.6, -2.0],
        spread: [6.0, 0.2, 0.25],
        velocity: { dir: [0, -1, 0], cone: 0.08, speed: [0.5, 1.1] },
        life: [1.2, 1.6],
        size: [0.22, 0.45],
        endScale: 2.6,
        color: DUST_SMOKE,
        gravity: 1,
        drag: 0.9,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.22,
        delay: [0, 0.2],
      });
    };

    const footstep = (big: boolean): void => {
      fx.sfx('mythic_punch', { volume: 1, rate: big ? 0.36 : 0.42 });
      fx.sfx('mythic_rumble', { volume: big ? 0.75 : 0.55, rate: big ? 0.7 : 0.82, duration: big ? 1.1 : 0.8 });
      fx.shake(big ? 0.55 : 0.38);
      rig.kick(0, big ? -0.08 : -0.05, 0);
      fx.fov(big ? -2 : -1.2);
      fx.shock([-8, 0.4, -6], { strength: big ? 0.02 : 0.012, duration: 0.55, radius: 1.1 });
      fx.pedestalKick(big ? 10 : 6, 0.8);
      // the lamp stutters, every window flickers, the whole city hops (and lands with a bounce)
      fx.key({ intensity: 0.03, duration: 0.02 });
      fx.fromTo(city.flick, { value: 0.15 }, { value: 1, duration: big ? 0.32 : 0.22, ease: 'steps(4)' });
      fx.fromTo(city.quake, { value: big ? 1 : 0.6 }, { value: 0, duration: 0.42, ease: 'bounce.out' });
      fx.fromTo(tower.flood, { value: 0.4 }, { value: 1, duration: 0.2, ease: 'steps(3)' });
      fx.jolt(tower.root, { height: big ? 0.05 : 0.03, tilt: big ? 0.07 : 0.04, duration: 0.55 });
      // every slab hops, a wave from the left (the foot came down off stage left); the hops never overlap
      for (const s of tableSlabs) {
        const delay = ((s.group.position.x + 8.6) / 17.2) * 0.035;
        joltSlab(s.group, { height: big ? 0.13 : 0.07, tilt: big ? 0.09 : 0.05, duration: big ? 0.46 : 0.4, delay });
      }
      ceilingDust(big ? 1 : 0.55);
      // dust kicked up from the streets
      fx.burst({
        count: big ? 22 : 12,
        at: [-4.8, 0.05, -2.95],
        spread: [3.4, 0.02, 0.5],
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.15, 0.5] },
        life: [0.6, 0.9],
        size: [0.1, 0.2],
        endScale: 2.2,
        color: DUST_SMOKE,
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.3,
        delay: 0.04,
      });
      if (!big) return;
      rig.dutch(-0.035, 0.3);
      fx.haze('#3A3530', 0.5, 0.9);
      for (let i = 0; i < 3; i++) fx.sfx('card_place', { volume: 0.22, rate: 0.8 + i * 0.12, delay: 0.04 + i * 0.05 });
      // concrete grit off the ceiling
      fx.burst({
        count: 18,
        at: [-3.5, 4.5, -2.2],
        spread: [3.5, 0.3, 1.2],
        velocity: { dir: [0, -1, 0], cone: 0.3, speed: [0.5, 1.5] },
        life: [0.7, 0.9],
        size: [0.025, 0.05],
        color: GRIT,
        gravity: 9.5,
        drag: 0.1,
        shape: 'shard',
        spin: [4, 9],
        blend: 'alpha',
        intensity: 0.95,
        delay: [0.03, 0.2],
      });
    };
    tl.call(() => footstep(false), [], T_STEP1);
    tl.call(() => fx.key({ intensity: 0.14, duration: 0.15 }), [], T_STEP1 + 0.07);
    tl.call(() => footstep(true), [], T_STEP2);
    tl.call(() => fx.key({ intensity: 0.16, duration: 0.18 }), [], T_STEP2 + 0.08);

    // S2 — THE KING OF THE MONSTERS: wide and low from beyond the players' edge, looking up into the haze
    c.shot(T_KING, { position: [1.5, 0.78, 8.6], target: [-0.5, 3.15, -4.6], fov: 52 }, {
      to: { position: [1.05, 0.86, 7.7], target: [-0.6, 3.5, -4.6], fov: 50 },
      hold: T_SPINE - T_KING,
      roll: -0.035,
      rollTo: 0.015,
    });
    const king = c.apparition(T_KING, {
      look: 'duotone',
      colorA: '#07152E',
      colorB: '#78BFFF',
      at: [-0.75, 4.3, -5.8],
      height: 9.1,
      from: 'up',
      in: 0.5,
      hold: 0.32,
      out: 0.1,
      rise: 0.5,
      scaleFrom: 0.94,
      intensity: 0.95,
      feather: 1,
    });
    tl.call(() => {
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 0.58 });
      fx.haze(DEEP, 0.8, 1.2);
      fx.light([-0.7, 3.6, -4.2], { color: '#5EA8FF', intensity: 9, distance: 9, duration: 0.9, attack: 0.4 });
      fx.edgeGlow(DEEP, 0.18, 0.4);
    }, [], T_KING);
    // the 1954 blackout: Tokyo's windows go out as he appears (the floodlit tower stays: the target)
    tl.to(city.lights, { value: 0.32, duration: 0.4, ease: 'steps(6)' }, T_KING + 0.12);

    // THE ROAR
    c.stamp(T_ROAR, { text: 'ギャオオオン!', font: 'cjk', x: 0.75, y: 0.52, size: 0.105, rotate: -8, color: '#D8EEFF', enter: 'slam', hold: 0.34, out: 0.14 });
    c.focusLines(T_ROAR, { color: '#BFE0FF', inner: 0.34, density: 1.1, opacity: 0.45, in: 0.05, hold: 0.36, out: 0.14 });
    c.tableQuake(T_ROAR + 0.02, { height: 0.08, tilt: 0.06, duration: 0.45, stagger: 0.015 });
    tl.to(king.warp, { value: 0.85, duration: 0.06, ease: 'power2.out' }, T_ROAR);
    tl.to(king.warp, { value: 0.1, duration: 0.4, ease: 'power2.in' }, T_ROAR + 0.08);
    tl.call(() => {
      fx.sfx('mythic_thunder', { volume: 0.7, rate: 0.55 });
      fx.sfx('vfx_flame', { volume: 0.55, rate: 0.42 });
      fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.6, duration: 1.0 });
      fx.shake(0.42);
      fx.fov(3);
      fx.shock([-2, 7.0, -5.9], { strength: 0.028, duration: 0.6, radius: 1.2 });
      fx.haze('#5E9BE0', 1.1, 0.9);
      fx.fromTo(city.quake, { value: 0.5 }, { value: 0, duration: 0.35, ease: 'bounce.out' });
      fx.fromTo(city.flick, { value: 0.3 }, { value: 1, duration: 0.3, ease: 'steps(4)' });
    }, [], T_ROAR);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — down the length of the spine, behind the table: the back surfaces and ignites tail → neck
    c.shot(T_SPINE, { position: [9.7, 1.45, -3.3], target: [3.4, 1.75, -6.4], fov: 50 }, {
      to: { position: [9.1, 1.75, -3.2], target: [-3.6, 2.3, -6.1], fov: 47 },
      hold: T_POV - T_SPINE,
      ease: 'power1.inOut',
      roll: 0.05,
      rollTo: 0.0,
    });
    tl.to(kaiju.rise, { value: 1, duration: RISE_DUR, ease: 'power2.out' }, T_RISE);
    tl.to(mist.inten, { value: 0.6, duration: 0.4, ease: 'power2.out' }, T_RISE);
    tl.call(() => {
      fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.56, offset: 0.15, duration: 0.8 });
      fx.haze(DEEP, 0.55, 1.0);
      fx.key({ intensity: 0.08, duration: 0.2 });
    }, [], T_SPINE);
    // rubble sliding off the plates as they break the surface
    tl.call(() => {
      tips.forEach((tip, i) => {
        const h = kaiju.heights[i]!;
        fx.burst({
          count: 4 + Math.round(h * 3),
          at: [tip.x, tip.y - h * 0.45, tip.z + 0.1],
          spread: [h * 0.3, h * 0.4, 0.08],
          velocity: { dir: [0, -1, 0], cone: 0.5, speed: [0.2, 1.0] },
          life: [0.5, 0.8],
          size: [0.03, 0.07],
          color: GRIT,
          gravity: 8,
          drag: 0.2,
          shape: 'shard',
          spin: [3, 8],
          blend: 'alpha',
          intensity: 0.9,
        });
      });
    }, [], T_RISE + 0.22);

    let stopFront: (() => void) | null = null;
    let stopBack: (() => void) | null = null;
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.9, rate: 0.9, duration: T_BREATH - T_IGNITE + 0.05 });
      frontLight = fx.light(front, { color: ATOMIC, intensity: 14, attack: 0.12, duration: IGNITE_DUR + 0.25, ease: 'power2.in', distance: 9 });
      fx.key({ color: ATOMIC, intensity: 0.3, angle: 0.18, duration: 0.5 });
      fx.pedestalGlow(ATOMIC, 1.2, 0.5);
      fx.edgeGlow(ATOMIC, 0.2, 0.5);
      fx.haze(ATOMIC, 0.6, 0.9);
      stopFront = fx.stream({
        count: 0,
        rate: 110,
        at: front,
        spread: [0.35, 0.6, 0.1],
        velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.6, 2.2] },
        life: [0.12, 0.3],
        size: [0.015, 0.03],
        color: [WHITE_HOT, ACCENT],
        gravity: 1,
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 3,
      });
    }, [], T_IGNITE);
    tl.to(kaiju.ignite, { value: IGN_MAX, duration: IGNITE_DUR, ease: IGNITE_EASE }, T_IGNITE);
    tl.to(mist.inten, { value: 0.9, duration: IGNITE_DUR, ease: 'power1.in' }, T_IGNITE);
    tl.call(() => {
      stopFront?.();
      stopFront = null;
    }, [], T_IGNITE + IGNITE_DUR + 0.05);
    tl.call(() => {
      frontLight = null;
    }, [], T_IGNITE + IGNITE_DUR + 0.38);

    // each central plate catches with a crackle; arcs jump between neighbours
    const igniteEase = gsap.parseEase(IGNITE_EASE);
    tips.forEach((tip, i) => {
      const at = T_IGNITE + invEase(igniteEase, Math.min(1, (i / (tips.length - 1) + 0.1) / IGN_MAX)) * IGNITE_DUR;
      const h = kaiju.heights[i]!;
      tl.call(() => {
        fx.burst({
          count: 10 + i * 2,
          at: tip,
          spread: [0.1 * h, 0.15 * h, 0.05],
          velocity: { dir: [0, 1, 0], cone: 1.4, speed: [1, 3.5] },
          life: [0.15, 0.35],
          size: [0.02, 0.04],
          color: [WHITE_HOT, ACCENT, ATOMIC],
          gravity: 2,
          drag: 2,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
        fx.burst({ count: 1, at: tip, life: 0.2, size: 0.35 + h * 0.15, endScale: 1.8, color: ACCENT, shape: 'ring', intensity: 1.8 });
        if (i > 0 && i % 2 === 0) {
          fx.bolt(tips[i - 1]!, tip, { color: ICE, segments: 8, jitter: 0.16, branches: 1, duration: 0.16, width: 0.014, intensity: 5 });
        }
        if (i % 3 === 1) fx.sfx('vfx_lightning', { volume: 0.22, rate: 1.3 + i * 0.03 });
        fx.shake(0.05);
      }, [], at);
    });

    // CUT-IN: the 1984 face, mono; the mouth fills with atomic light, the eye glints
    const face = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.17,
      from: 'left',
      y: 0.31,
      height: 0.27,
      slant: 5,
      window: 0.34,
      windowX: 0.33,
      look: 'duotone',
      label: '放射熱線',
      labelFont: 'cjk',
      sublabel: 'hōsha netsusen · raggio termico atomico',
      colorA: '#061430',
      colorB: '#BFE6FF',
      in: 0.1,
      hold: 0.38,
      out: 0.1,
      seed: 19,
    });
    {
      // the glows sit above the duotone layers (they keep their own colour) in a layer that zooms like the art
      const g = face.geom;
      const m = face.toWindow(IMG_MOUTH[0], IMG_MOUTH[1]);
      const e = face.toWindow(IMG_EYE[0], IMG_EYE[1]);
      const layer = el('div', { position: 'absolute', inset: '0', transformOrigin: '50% 50%' }, face.window);
      tl.fromTo(layer, { scale: 1.22 }, { scale: 1.04, duration: 0.48, ease: 'power2.out', immediateRender: false }, T_CUTIN);
      const mw = g.imgW * 0.2;
      const mh = g.imgH * 0.06;
      const spill = el(
        'div',
        {
          position: 'absolute',
          left: `${m.x - mw * 1.5}px`,
          top: `${m.y - mh * 2}px`,
          width: `${mw * 3}px`,
          height: `${mh * 4}px`,
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, rgba(47,140,255,0.85) 0%, rgba(30,90,220,0.5) 38%, rgba(20,60,180,0) 70%)',
          opacity: '0',
        },
        layer,
      );
      const glow = el(
        'div',
        {
          position: 'absolute',
          left: `${m.x - mw / 2}px`,
          top: `${m.y - mh / 2}px`,
          width: `${mw}px`,
          height: `${mh}px`,
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #E4F6FF 20%, #4FC3F7 46%, rgba(47,140,255,0.6) 62%, rgba(47,140,255,0) 76%)',
          boxShadow: '0 0 18px rgba(79,195,247,0.8)',
          opacity: '0',
        },
        layer,
      );
      const ew = g.imgW * 0.055;
      const eye = el(
        'div',
        {
          position: 'absolute',
          left: `${e.x - ew / 2}px`,
          top: `${e.y - ew / 2}px`,
          width: `${ew}px`,
          height: `${ew}px`,
          borderRadius: '50%',
          background: 'radial-gradient(circle at center, #FFFFFF 0%, #BFF0FF 25%, rgba(79,195,247,0.8) 45%, rgba(47,140,255,0) 70%)',
          opacity: '0',
        },
        layer,
      );
      gsap.set(glow, { rotation: 16 });
      gsap.set(spill, { rotation: 16 });
      const tOn = T_CUTIN + 0.06;
      tl.fromTo(spill, { opacity: 0.35, scale: 0.7 }, { opacity: 1, scale: 1.25, duration: 0.38, ease: 'power1.in', immediateRender: false }, tOn);
      tl.fromTo(glow, { opacity: 0.6, scaleX: 0.45, scaleY: 0.6 }, { opacity: 1, scaleX: 1.2, scaleY: 1.4, duration: 0.36, ease: 'power1.in', immediateRender: false }, tOn);
      tl.fromTo(eye, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1.3, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn + 0.14);
      tl.to(eye, { opacity: 0.45, scale: 0.9, duration: 0.2, ease: 'power1.out' }, tOn + 0.22);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 0.8 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.7, delay: 0.14 });
    }, [], T_CUTIN);

    // the mouth fills with light (out in the dark beyond the neck)
    const CHARGE = T_BREATH - T_MOUTH;
    tl.to(drive, { mouth: 1, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.to(mouthCore.inten, { value: 6, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.to(mouthHalo.inten, { value: 2.4, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.to(kaiju.blaze, { value: 1, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.to(kaiju.heat, { value: 0.7, duration: CHARGE, ease: 'power2.in' }, T_MOUTH);
    tl.call(() => {
      fx.light(MOUTH, { color: ATOMIC, intensity: 22, attack: CHARGE, duration: 0.5, distance: 8 });
      stopBack = fx.stream({
        count: 0,
        rate: 70,
        at: [1.0, 1.7, SPINE_Z],
        spread: [5.6, 1.1, 0.3],
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.5, 2] },
        life: [0.1, 0.25],
        size: [0.015, 0.03],
        color: [WHITE_HOT, ACCENT],
        gravity: 1,
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 3,
      });
    }, [], T_MOUTH);

    // S4 — KAIJU POV: over the monster's shoulder, the miniature Tokyo far below
    c.shot(T_POV, { position: [-4.0, 2.7, -8.3], target: [-6.3, 0.35, -2.7], fov: 54 }, {
      to: { position: [-4.15, 2.6, -8.0], target: [-6.35, 0.35, -2.7], fov: 52 },
      hold: T_WIDE - T_POV,
      roll: -0.06,
      rollTo: -0.02,
    });
    tl.call(() => {
      fx.sfx('vfx_aura', { volume: 0.45, rate: 0.62, duration: 0.3 });
      // energy sucked into the mouth
      fx.burst({
        count: 80,
        at: MOUTH,
        spread: 1.4,
        velocity: { radial: [-5.0, -3.2] },
        life: [0.24, 0.32],
        size: [0.02, 0.04],
        color: [ACCENT, WHITE_HOT, ATOMIC],
        shape: 'spark',
        stretch: 0.05,
        hot: 0.8,
        intensity: 3,
        delay: [0, 0.08],
      });
    }, [], T_POV + 0.02);
    // the inhale: the room drops out for a beat
    tl.call(() => {
      fx.key({ intensity: 0.05, duration: 0.05 });
      fx.ambience(0.015, 0.05);
      fx.post('exposure', 0.6, 0.06);
      rig.push(0.08, 0.08, 'power2.in');
      fx.fromTo(city.flick, { value: 0.5 }, { value: 0.8, duration: 0.07, ease: 'none' });
    }, [], T_INHALE);

    // THE BREATH: from under the lens straight into Tokyo Tower
    c.ramp(T_HIT - 0.01, 0.25, { in: 0.04, hold: 0.2, out: 0.14 });
    tl.call(() => {
      rig.push(0, 0.05);
      fx.sfx(breathKey, { volume: 1 });
      fx.sfx('mythic_laser', { volume: 0.85, rate: 0.72, duration: T_CUT - T_BREATH + 0.1 });
      fx.flash(ICE, 0.28, 0.2);
      fx.shake(0.6);
      fx.fov(5);
      fx.hitStop(0.05, 0.1);
      fx.post('chroma', 0.014, 0.03);
      fx.post('exposure', 0.9, 0.12);
      fx.post('saturation', 0.95, 0.2);
      fx.ambience(0.16, 0.1);
      fx.key({ color: ICE, intensity: 1.2, angle: 0.4, duration: 0.08 });
      fx.haze(ATOMIC, 1.4, 1.1);
      fx.edgeGlow(ATOMIC, 0.4, 0.08);
      beamLight = fx.light(TOWER_HIT, { color: ATOMIC, intensity: 40, attack: 0.06, duration: T_CUT - T_BREATH + 0.05, ease: 'power4.in', distance: 11 });
      dir.subVectors(TOWER_HIT, MOUTH).normalize();
      fx.burst({
        count: 40,
        at: MOUTH,
        spread: 0.2,
        velocity: { dir, cone: 0.45, speed: [6, 12] },
        life: [0.2, 0.4],
        size: [0.02, 0.045],
        color: [WHITE_HOT, ACCENT],
        drag: 1.5,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.5,
      });
    }, [], T_BREATH);
    tl.call(() => fx.post('chroma', 0.003, 0.4), [], T_BREATH + 0.06);
    tl.to(drive, { mouth: 1.35, duration: 0.08, ease: 'power2.out' }, T_BREATH);
    tl.to(drive, { reach: 1, duration: T_HIT - T_BREATH, ease: 'power2.in' }, T_BREATH);
    // thin from the POV (it starts right under the lens), full width once we see it from the side
    tl.fromTo(drive, { w: 0.03 }, { w: BEAM_W * 0.5, duration: 0.09, ease: 'expo.out', immediateRender: false }, T_BREATH);
    tl.set(drive, { w: BEAM_W }, T_WIDE);
    tl.to(drive, { w: BEAM_W * 1.12, duration: T_LIFT - T_WIDE, ease: 'sine.inOut' }, T_WIDE + 0.01);
    tl.set(beam.sheathI, { value: 2.2 }, T_BREATH);
    tl.set(beam.coreI, { value: 5 }, T_BREATH);
    tl.set(beam.helixI, { value: 2.6 }, T_BREATH);
    tl.to(mist.inten, { value: 1.15, duration: 0.1 }, T_BREATH);
    tl.to(kaiju.heat, { value: 1, duration: 0.08 }, T_BREATH);

    // contact: the lattice goes white-hot, groans, snaps at the deck and the top half topples
    let stopSparks: (() => void) | null = null;
    let stopChips: (() => void) | null = null;
    let stopSmoke: (() => void) | null = null;
    tl.to(drive, { dome: 1, duration: 0.06 }, T_HIT);
    tl.to(dome.inten, { value: 3.2, duration: 0.06 }, T_HIT);
    tl.to(tower.heat, { value: 1, duration: 0.16, ease: 'power2.out' }, T_HIT);
    tl.to(tower.flood, { value: 0, duration: 0.12 }, T_HIT + 0.04);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.55, rate: 0.42 });
      fx.sfx('clash_crack', { volume: 0.45, rate: 0.62, delay: 0.06 });
      fx.shock(TOWER_HIT, { strength: 0.03, duration: 0.5, radius: 0.8 });
      fx.shockwave(TOWER_HIT, { color: ACCENT, radius: 1.6, duration: 0.4, facing: 'camera', intensity: 2.6, thickness: 0.06 });
      fx.burst({
        count: 60,
        at: TOWER_HIT,
        spread: 0.15,
        velocity: { dir: [0, 0.4, 1], cone: 1.3, speed: [2, 6] },
        life: [0.3, 0.6],
        size: [0.02, 0.045],
        color: [WHITE_HOT, '#FFB070', ACCENT],
        gravity: 6,
        drag: 1.4,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.4,
      });
      stopSparks = fx.stream({
        count: 0,
        rate: 220,
        at: hit,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [3, 8] },
        life: [0.25, 0.55],
        size: [0.025, 0.05],
        color: [WHITE_HOT, ACCENT, ATOMIC],
        gravity: 7,
        drag: 1.6,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.2,
      });
    }, [], T_HIT);
    tl.to(tower.pivot.rotation, { x: 1.5, duration: TOPPLE_DUR, ease: 'power2.in' }, T_TOPPLE);
    tl.to(tower.pivot.position, { y: 0.16, duration: TOPPLE_DUR, ease: 'power1.in' }, T_TOPPLE);
    tl.to(tower.melt, { value: 1, duration: TOPPLE_DUR, ease: 'power1.in' }, T_TOPPLE);
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.35, rate: 0.5 });
      fx.burst({
        count: 18,
        at: [TOWER.x, tower.splitY, TOWER.z],
        spread: 0.15,
        velocity: { dir: [0, 1, 0.6], cone: 1.0, speed: [1.5, 3.5] },
        life: [0.5, 0.8],
        size: [0.025, 0.05],
        color: [TOWER_ORANGE, '#FFFFFF', '#6A6C70'],
        gravity: 8,
        drag: 0.4,
        shape: 'shard',
        solid: 'metal',
        spin: [4, 12],
        blend: 'alpha',
        intensity: 1.1,
      });
    }, [], T_TOPPLE);
    // the beam drops from the deck to the street at the tower's feet
    tl.to(drive, { aim: 1, duration: T_WIDE - T_DROP, ease: 'power2.inOut' }, T_DROP);
    tl.to(drive, { splash: 1, duration: 0.08 }, T_WIDE - 0.06);
    tl.set(trail.burn, { value: 0.004 }, T_WIDE);

    // S5 — wide, high three-quarter: the city burns
    c.shot(T_WIDE, { position: [-1.2, 0.95, 3.0], target: [-4.7, 1.0, -3.4], fov: 50 }, {
      to: { position: [-0.2, 1.1, 3.1], target: [-2.2, 1.0, -2.0], fov: 48 },
      hold: T_HERO_CUT - T_WIDE,
      roll: 0.04,
      rollTo: 0.0,
      ease: 'power1.inOut',
    });
    // Godzilla's head in silhouette over the skyline, the beam pouring out of its jaws
    tl.set(head.mesh, { visible: true }, T_WIDE);
    tl.set(head.opacity, { value: 1 }, T_WIDE);
    tl.set(head.glow, { value: 1.2 }, T_WIDE);
    tl.to(head.glow, { value: 0.8, duration: T_HERO_CUT - T_WIDE, ease: 'sine.inOut' }, T_WIDE + 0.02);
    tl.set(head.mesh, { visible: false }, T_HERO_CUT);
    // the top of the tower crashes down
    tl.call(() => {
      tower.tip.getWorldPosition(tmp);
      tmp.y = 0.1;
      fx.sfx('card_place', { volume: 0.55, rate: 0.62 });
      fx.sfx('clash_hit', { volume: 0.3, rate: 0.7 });
      fx.shake(0.22);
      fx.burst({
        count: 14,
        at: tmp,
        spread: [0.6, 0.05, 0.4],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.3, 0.9] },
        life: [0.6, 0.9],
        size: [0.15, 0.3],
        endScale: 2.2,
        color: DUST_SMOKE,
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.4,
      });
      fx.burst({
        count: 24,
        at: tmp,
        spread: [0.5, 0.05, 0.3],
        velocity: { dir: [0, 1, 0], cone: 1.0, speed: [1.5, 3.5] },
        life: [0.3, 0.6],
        size: [0.02, 0.04],
        color: [WHITE_HOT, '#FFB070'],
        gravity: 7,
        drag: 1.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
      // …onto P1's nearest slab, which jumps
      let best: (typeof tableSlabs)[number] | null = null;
      let bd = 1.6;
      for (const s of tableSlabs) {
        const d = Math.hypot(s.group.position.x - tmp.x, s.group.position.z - tmp.z);
        if (d < bd) {
          bd = d;
          best = s;
        }
      }
      if (best) joltSlab(best.group, { height: 0.22, tilt: 0.25, duration: 0.55 });
    }, [], T_TOPPLE + TOPPLE_DUR);

    // the beam lands on the street and sweeps along the skyline towards the pedestal
    tl.call(() => {
      stopSparks?.();
      fx.shockwave([P0.x, TRAIL_Y + 0.02, P0.z], { color: ACCENT, radius: 2.4, duration: 0.5, facing: 'y', intensity: 2.6, thickness: 0.07 });
      fx.shake(0.32);
      fx.burst({
        count: 30,
        at: P0,
        spread: [0.3, 0.05, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [3, 7] },
        life: [0.5, 0.9],
        size: [0.03, 0.07],
        color: DEBRIS,
        gravity: 9,
        drag: 0.6,
        shape: 'shard',
        spin: [3, 9],
        blend: 'alpha',
        intensity: 1,
      });
      stopSparks = fx.stream({
        count: 0,
        rate: 260,
        at: hit,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [3, 8] },
        life: [0.25, 0.6],
        size: [0.025, 0.05],
        color: [WHITE_HOT, ACCENT, ATOMIC],
        gravity: 7,
        drag: 1.6,
        shape: 'spark',
        stretch: 0.06,
        hot: 1,
        intensity: 3.2,
      });
      stopChips = fx.stream({
        count: 0,
        rate: 50,
        at: hit,
        spread: [0.25, 0.02, 0.25],
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [2, 5] },
        life: [0.4, 0.7],
        size: [0.025, 0.055],
        color: DEBRIS,
        gravity: 9,
        drag: 0.5,
        shape: 'shard',
        spin: [3, 9],
        blend: 'alpha',
        intensity: 1,
      });
      stopSmoke = fx.stream({
        count: 0,
        rate: 36,
        at: hit,
        spread: [0.3, 0.05, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.6, 1.4] },
        life: [0.7, 1.1],
        size: [0.25, 0.45],
        endScale: 2.6,
        color: SMOKE,
        gravity: -0.5,
        drag: 1.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.45,
      });
    }, [], T_WIDE);
    tl.to(drive, { s: 1, duration: SWEEP_DUR, ease: SWEEP_EASE }, T_SWEEP);
    tl.to(trail.burn, { value: 1, duration: SWEEP_DUR, ease: SWEEP_EASE }, T_SWEEP);

    const sweepEase = gsap.parseEase(SWEEP_EASE);
    const sweepTime = (u: number): number => T_SWEEP + invEase(sweepEase, u) * SWEEP_DUR;
    // every skyscraper in the way collapses white-hot (debris + sparks; every third one a fireball)
    city.specs.forEach((b, i) => {
      if (b.u < 0) return;
      tl.call(() => {
        fx.burst({
          count: 5 + Math.round(b.h * 6),
          at: [b.x, b.h * 0.6, b.z],
          spread: [b.w * 0.5, b.h * 0.3, b.d * 0.5],
          velocity: { dir: [0, 1, 0.4], cone: 1.2, speed: [1, 3.5] },
          life: [0.5, 0.8],
          size: [0.02, 0.05],
          color: CONCRETE,
          gravity: 9,
          drag: 0.5,
          shape: 'shard',
          spin: [3, 10],
          blend: 'alpha',
          intensity: 1,
        });
        if (i % 3 === 0) {
          fx.burst({
            count: 6,
            at: [b.x, b.h * 0.5, b.z],
            spread: 0.12,
            velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.8, 1.8] },
            life: [0.35, 0.6],
            size: [0.18, 0.32],
            endScale: 1.8,
            color: [ATOMIC, ACCENT, '#FFB070'],
            gravity: -1,
            drag: 2,
            shape: 'smoke',
            intensity: 1.5,
          });
        }
      }, [], sweepTime(b.u));
    });
    // P1's back row is blown off its rest as the beam passes
    for (const s of tableSlabs) {
      const p = s.group.position;
      let best = Infinity;
      let bu = 0;
      for (let k = 0; k < path.length; k++) {
        const q = path[k]!;
        const d = Math.hypot(q.x - p.x, q.z - p.z);
        if (d < best) {
          best = d;
          bu = k / (path.length - 1);
        }
      }
      if (best > 2.1) continue;
      const k = 1 - best / 2.1;
      tl.call(() => {
        joltSlab(s.group, { height: 0.08 + 0.22 * k, tilt: 0.06 + 0.18 * k, duration: 0.5 });
        fx.burst({
          count: 8 + Math.round(k * 12),
          at: [p.x, 0.14, p.z],
          spread: [0.45, 0.05, 0.7],
          velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.5, 4] },
          life: [0.2, 0.45],
          size: [0.02, 0.04],
          color: [WHITE_HOT, ACCENT],
          gravity: 6,
          drag: 1.5,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
        fx.sfx('card_place', { volume: 0.22 + 0.2 * k, rate: 0.85 + Math.random() * 0.2 });
      }, [], sweepTime(bu));
    }
    // two blasts erupt along the way
    [0.36, 0.7].forEach((u, i) => {
      tl.call(() => {
        bezierAt(u, tmp);
        fx.shockwave([tmp.x, TRAIL_Y + 0.02, tmp.z], { color: ACCENT, radius: 1.8, duration: 0.42, facing: 'y', intensity: 2.2, thickness: 0.08 });
        fx.burst({
          count: 26,
          at: tmp,
          spread: [0.25, 0.05, 0.25],
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [3, 7] },
          life: [0.5, 0.9],
          size: [0.03, 0.07],
          color: DEBRIS,
          gravity: 9,
          drag: 0.6,
          shape: 'shard',
          spin: [3, 9],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: 10,
          at: tmp,
          spread: 0.2,
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [1, 2.5] },
          life: [0.35, 0.6],
          size: [0.25, 0.45],
          endScale: 1.8,
          color: [ATOMIC, ACCENT],
          gravity: -1,
          drag: 2,
          shape: 'smoke',
          intensity: 1.6,
        });
        fx.sfx('mythic_explosion', { volume: 0.32, rate: 1.2 + i * 0.1 });
        fx.shake(0.22);
      }, [], sweepTime(u));
    });

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // the beam climbs the pedestal and focuses on the rest point
    tl.to(drive, { lift: 1, duration: LIFT_DUR, ease: 'power2.inOut' }, T_LIFT);
    tl.to(drive, { splash: 0, duration: LIFT_DUR, ease: 'power1.in' }, T_LIFT);
    tl.to(drive, { w: BEAM_W * 0.55, duration: LIFT_DUR, ease: 'power2.inOut' }, T_LIFT);
    tl.to(drive, { focus: 1, duration: 0.1, ease: 'expo.out' }, T_LIFT + 0.05);
    tl.to(focusCore.inten, { value: 4, duration: 0.1 }, T_LIFT + 0.05);
    tl.to(focusHalo.inten, { value: 1.5, duration: 0.1 }, T_LIFT + 0.05);
    tl.call(() => {
      stopSparks?.();
      stopChips?.();
      stopSmoke?.();
      fx.pedestalGlow(ICE, 7, 0.08);
      fx.pedestalKick(30, 1.6);
      fx.burst({
        count: 30,
        at: disc,
        ring: { radius: [0.6, 1.1] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1.5, 3.5], swirl: [0.5, 1.5] },
        life: [0.3, 0.6],
        size: [0.02, 0.04],
        color: [WHITE_HOT, ACCENT],
        gravity: 2,
        drag: 1.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    }, [], T_LIFT);

    // S6 — low hero angle (the beam comes in from the dark, upper left)
    tl.call(() => {
      fx.post('exposure', 0.78, 0.05);
      fx.ambience(0.06, 0.05);
    }, [], T_HERO_CUT);
    c.shot(T_HERO_CUT, SHOT.hero({ yaw: -15, pitch: -9, dist: 3.9, fov: 46 }), {
      to: SHOT.hero({ yaw: -7, pitch: -6, dist: 3.55, fov: 45 }),
      hold: T_HERO - T_HERO_CUT + 0.12,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(T_HERO + 0.12, SHOT.mythic(), T_SETTLE - T_HERO - 0.08, 'power2.inOut');

    // two glowing outlines collapse onto the slab as it forms (taken while it is still at rest, unscaled)
    tl.call(() => {
      for (const [s0, d, op] of [
        [2.2, 0.16, 0.9],
        [1.6, 0.11, 0.7],
      ] as const) {
        const g = fx.ghost(slab, { color: ACCENT, opacity: op, intensity: 2.6, portrait: 0, duration: d + 0.02 });
        g.object.scale.multiplyScalar(s0);
        fx.tween(g.object.scale, { x: 1, y: 1, z: 1, duration: d, ease: 'power2.in' });
      }
      fx.sfx('mythic_charge', { volume: 0.4, rate: 1.4, offset: 0.3, duration: 0.25 });
    }, [], T_FORM - 0.002);
    reveal(ctx, tl, T_FORM);
    enterFrom(ctx, tl, T_FORM, { scale: 0.3, rot: [0, -0.4, 0], duration: 0.3, ease: 'back.out(1.5)' });
    rattle(ctx, tl, T_FORM + 0.02, 0.022, 0.14, 6);

    // the beam cuts: afterglow, embers, the plates go dark and the kaiju sinks
    tl.call(() => {
      stopBack?.();
      stopBack = null;
      fx.sfx('rarity_epic', { volume: 0.45, rate: 0.82 });
      fx.sfx('mythic_punch', { volume: 0.35, rate: 0.6 });
      fx.shake(0.3);
      tmp.copy(disc).setY(disc.y + 0.02);
      fx.shockwave(tmp, { color: ACCENT, radius: 2.8, duration: 0.55, facing: 'y', intensity: 2.4, thickness: 0.06 });
      fx.light([C.x, C.y + 0.3, C.z + 0.8], { color: ACCENT, intensity: 12, duration: 0.6, distance: 7 });
      slab.pulse(4.2, 0.8);
      const g = fx.ghost(slab, { color: ACCENT, opacity: 0.8, intensity: 2.4, portrait: 0, duration: 0.5 });
      fx.tween(g.object.scale, { x: 1.14, y: 1.1, z: 1, duration: 0.45, ease: 'power2.out' });
      fx.tween(g.opacity, { value: 0, duration: 0.45, ease: 'power2.in' });
      // radioactive embers drift up from the slab…
      fx.burst({
        count: 40,
        at: C,
        spread: [0.55, 0.85, 0.1],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9], swirl: [0.2, 0.6] },
        life: [0.9, 1.4],
        size: [0.015, 0.035],
        color: [ACCENT, ATOMIC, WHITE_HOT],
        gravity: -0.4,
        drag: 0.9,
        shape: 'ember',
        hot: 0.6,
        intensity: 2.6,
      });
      // …and all along the scorched trail
      for (let k = 6; k < path.length; k += 12) {
        const q = path[k]!;
        fx.burst({
          count: 4,
          at: [q.x, TRAIL_Y + 0.04, q.z],
          spread: [0.2, 0.02, 0.2],
          velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.3, 0.8] },
          life: [0.8, 1.3],
          size: [0.015, 0.03],
          color: [ACCENT, ATOMIC],
          gravity: -0.35,
          drag: 0.8,
          shape: 'ember',
          hot: 0.5,
          intensity: 2.4,
          delay: [0, 0.35],
        });
        fx.burst({
          count: 2,
          at: [q.x, TRAIL_Y + 0.05, q.z],
          spread: [0.2, 0.02, 0.2],
          velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.6] },
          life: [0.8, 1.2],
          size: [0.2, 0.35],
          endScale: 2.4,
          color: SMOKE,
          gravity: -0.4,
          drag: 1,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.3,
          delay: [0, 0.25],
        });
      }
    }, [], T_CUT);
    tl.to(drive, { w: 0, duration: 0.07, ease: 'power2.in' }, T_CUT);
    tl.to([beam.sheathI, beam.coreI, beam.helixI], { value: 0, duration: 0.08 }, T_CUT);
    tl.to(drive, { focus: 0, duration: 0.06, ease: 'power2.in' }, T_CUT);
    tl.to(drive, { dome: 0, duration: 0.08 }, T_CUT);
    tl.to(drive, { mouth: 0, duration: 0.2, ease: 'power2.in' }, T_CUT);
    tl.to(trail.cool, { value: 0.6, duration: 0.5, ease: 'power1.out' }, T_CUT);
    tl.call(() => {
      beamLight = null;
    }, [], T_CUT + 0.12);

    // HERO FRAME — atomic ice-blue, the streak under the slab on the pedestal
    c.heroFrame(T_HERO, { color: '#3A8DFF', flare: false });
    c.flare(T_HERO, [rest.position.x, pedestalTop.y + 0.34, rest.position.z + 0.35], { color: '#CFEFFF', width: 8, in: 0.05, out: 0.9, peak: 0.9 });
    c.lightsUp(T_HERO + 0.12, { ambience: 0.3, exposure: 0.98, key: 1.1, duration: 0.5 });
    tl.call(() => {
      fx.key({ color: mixHex(WARM, ICE, 0.55), angle: 0.27, duration: 0.45 });
      fx.post('saturation', 1.05, 0.4);
      fx.post('vignette', 0.9, 0.4);
      fx.post('chroma', 0, 0.3);
      fx.edgeGlow(ACCENT, 0.12, 0.4);
      fx.pedestalGlow(ACCENT, 2.2, 0.4);
    }, [], T_HERO + 0.06);

    // the plates drain from the neck back to the tail, sputtering as they die; the back sinks into the dark
    tl.to(kaiju.ignite, { value: -0.2, duration: DRAIN_DUR, ease: 'power1.in' }, T_DRAIN);
    tl.to([kaiju.blaze, kaiju.heat], { value: 0, duration: 0.2, ease: 'power1.out' }, T_CUT);
    tl.to(mist.inten, { value: 0, duration: 0.3, ease: 'power1.out' }, T_CUT);
    tl.to(kaiju.rise, { value: 0, duration: SINK_DUR, ease: 'power2.in' }, T_SINK);
    // (sunk, its back still shows over the table's far edge from the camera the match is played from)
    tl.set(kaiju.mesh, { visible: false }, T_SINK + SINK_DUR);

    // the ruins of Tokyo sink back into the basalt
    tl.to(city.rise, { value: 0, duration: 0.6, ease: 'power2.in' }, T_RUINS);
    tl.to(city.lights, { value: 0, duration: 0.3 }, T_RUINS);
    tl.to(tower.root.position, { y: -3.0, duration: 0.55, ease: 'power2.in' }, T_RUINS);
    tl.to(tower.heat, { value: 0, duration: 0.5 }, T_RUINS);
    tl.call(() => fx.sfx('mythic_rumble', { volume: 0.25, rate: 0.9, duration: 0.6 }), [], T_RUINS);

    // residual charge: two last sparks leap from the case to the pedestal
    [
      [T_ARC1, 0.47, -0.74],
      [T_ARC2, -0.47, -0.7],
    ].forEach(([t, sx, sy]) => {
      tl.call(() => {
        slabPoint(ctx, sx!, sy!, 0, tmp);
        tmp2.set(disc.x + sx! * 1.6, disc.y + 0.02, disc.z + 0.45);
        fx.bolt(tmp, tmp2, { color: ACCENT, segments: 7, jitter: 0.16, branches: 0, duration: 0.14, width: 0.009, intensity: 4 });
        fx.sfx('vfx_lightning', { volume: 0.14, rate: 1.7 });
        fx.burst({
          count: 6,
          at: tmp2,
          spread: 0.03,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.8, 2] },
          life: [0.15, 0.3],
          size: [0.015, 0.03],
          color: [WHITE_HOT, ACCENT],
          gravity: 4,
          drag: 2,
          shape: 'spark',
          stretch: 0.04,
          hot: 1,
          intensity: 3,
        });
      }, [], t!);
    });

    // the scorch keeps smouldering after the cut, then cools to bare stone (the scope lives 1.6 s more)
    tl.call(() => {
      fx.tween(trail.cool, { value: 1, duration: 0.8, ease: 'power1.in' });
      fx.tween(trail.charAmt, { value: 0, duration: 1.1, ease: 'power2.in' });
    }, [], T_SETTLE - 0.4);

    tl.call(() => {
      for (const b of tableBase) restoreSlab(b.g);
    }, [], T_SETTLE);
    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default atomicBreath;
