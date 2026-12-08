import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  color,
  abs,
  length,
  atan,
  sin,
  fract,
  floor,
  smoothstep,
  step,
  dot,
  exp,
  max,
  mix,
  clamp,
  luminance,
  texture,
  instancedBufferAttribute,
  attribute,
  positionWorld,
  positionLocal,
  normalView,
  positionViewDirection,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { SLAB, panelBounds } from '../../engine/layout';
import { reveal, enterFrom, settle, mixHex, slabPoint } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitTexture } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  GATE OF BABYLON // PORTA DEL TESORO — Gilgamesh (Fate)                ~6.03 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  I · PRESAGIO
 *  S1 0.00–0.80  «BAB-ILU»  Close, low three-quarter shot on the dark pedestal, slow push. The vault goes black;
 *                one narrow pale-gold key light. Out of the dark a small golden KEY (the King's Law Key, crimson gem
 *                in the bow) materialises in a glint and gold motes, hovers, turning… plunges tip-first into the
 *                centre of the disc (servo clunk, sparks), then turns a quarter: a heavy lock CLUNK and gold rings
 *                race across the disc. 0.70 UNLOCK (sfxKey mythic_portal): a thread of gold shoots up out of the
 *                keyhole, the key melts into light. Caption starts typing the Fate/Zero street-lamp line:
 *                «Chi ti ha dato il permesso di guardarmi?» (Who gave you permission to look upon me?).
 *  S2 0.80–1.55  «IL RE»  Hard cut to a worm's-eye shot from the players' side looking UP into the dark above the
 *                table: the thread of gold rips the King's own gate open (the largest ripple) and above it, high
 *                in the haze, GILGAMESH HIMSELF materialises out of golden spirit-particles, head first, the way a
 *                Servant takes form — the art's own silhouette (alpha), burnished gold, rim-lit; his red eyes
 *                ignite with a metallic chime (1.30). Around him, one by one, eight golden ripples open in the
 *                dark, each with a blade poking out at the mongrels below. Slow crane up, dutch settling.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.55–2.40  «王の財宝»  Hard cut to the grand frontal low-wide: the WHOLE wall of gates blooms in a cascade
 *                between the table and the King (each ripple a disturbed pool of liquid gold), swords, spears and
 *                greatswords slide out tip-first, all aimed at the table. CUT-IN on the art's red eyes and sneer
 *                (王の財宝 · GATE OF BABYLON), crimson glints composited on the exact eyes. Caption 2:
 *                «Impara a stare al tuo posto, bastardo.» (身の程を弁えろ、雑種). The volley starts: one after
 *                another, accelerating, each blade twitches back and is FIRED (2.08…).
 *  S4 2.40–3.10  «LA RAFFICA»  Hard cut low from P1's front corner across the table: the hail of steel rains
 *                around the pedestal — streaks, gold ripples on the stone, sparks, chips, dust, embers — the nearest
 *                slabs hop. «フハハハハ!» (the King's laugh) pops in a corner. A high gate opens above the throne
 *                (2.62); a GREAT blade slides out of it, slowly, insolently…
 *  S4b 3.10–3.62 «LA GRANDE LAMA»  Cut on its twitch to a low angle in front of the impact point, looking up its
 *                line of fall: launch 3.20 into a SPEED RAMP (0.25) with gold focus lines — the giant blade drops
 *                at the lens in slow motion beside the throne — impact, hit-stop, crimson-gold fissures, molten
 *                gold, every slab on the table jumps, the whole wall of gates shivers.
 *  S5 3.62–4.58  «ENUMA ELISH»  Hard cut to a low frontal worship angle with a dutch: the lesser gates fold shut,
 *                outermost first — ENKIDU: four Chains of Heaven lance out of the King's gate and bite the stone
 *                around the dais (a taut twang). The King's gate winds into the crimson spiral and EA, the Sword of
 *                Rupture, is drawn out of it hilt first along a diagonal (clipped by the liquid surface), swings
 *                upright; its three black drums counter-rotate, red glyph-lines igniting; a crimson wind spirals in
 *                (mythic_drill). The camera tilts up with it. Caption 3: «Muori, e inchinati! Enuma Elish!»
 *                (死して拝せよ！). 4.20 ENUMA ELISH: crash pull-back as a triple crimson/gold spiral rupture tears
 *                straight up from Ea's tip into the dark — flare, flash, shock, the table shudders, エヌマ・エリシュ.
 *
 *  III · HERO FRAME
 *  S6 4.58–6.03  Hard cut to the low hero angle: Ea returns to the treasury in a burst of gold motes, the rupture
 *                dies out, the chains reel back, the crown of blades BOWS to its king and sinks into the stone
 *                through gold ripples while the giant blade stands at his right hand to the last. The slab
 *                descends out of the King's gate in a gold ghost; the gate is dismissed with a snap of the fingers;
 *                touchdown 5.00: gold and crimson rings, embers at the flanks. HERO FRAME + title at 5.02; the red
 *                eyes glint once on the slab (the chime of his first look); the camera rises to the presentation
 *                pose by 'mythic'. settle 5.80 → 6.00.
 *
 *  Source nods: the Gate of Babylon (golden ripples, Noble Phantasms fired as projectiles, the sky full of gates
 *  behind the King) · Bab-ilu, the key of the treasury · Servant materialisation in golden particles · the
 *  Fate/Zero street-lamp line «Who gave you permission to look upon me?» · «雑種» (mongrel) · his laugh ·
 *  Enkidu, the Chains of Heaven · Ea, the Sword of Rupture with three counter-rotating drums, and
 *  «死して拝せよ！エヌマ・エリシュ» tearing heaven and earth apart · the dismissive finger snap.
 */

type V3 = readonly [number, number, number];
type Kind = 'sword' | 'spear' | 'great';
type FU = THREE.UniformNode<'float', number>;

/* ── timeline beats (s) ─────────────────────────────────────────────────── */
const T_KEY_IN = 0.06;
const T_KEY_PLUNGE = 0.36;
const T_KEY_HIT = 0.44;
const T_KEY_TURN = 0.54;
const T_UNLOCK = 0.7;
const T_S2 = 0.8;
const T_KING = 0.84;
const T_EYES = 1.3;
const T_S3 = 1.55;
const T_CUTIN = 1.7;
const T_S4 = 2.4;
const T_S4B = 3.1;
const T_RAMP = 3.18;
const T_S5 = 3.62;
const T_CHAIN = 3.66;
const CHAIN_FLIGHT = 0.09;
const T_EA = 3.8;
const T_EA_RAISE = 4.0;
const T_ENUMA = 4.2;
const T_S6 = 4.58;
const T_UNCHAIN = 4.6;
const T_DESCEND = 4.58;
const T_LAND = 5.0;
const T_HERO = 5.02;
const T_CLEAR = 5.12;
const T_SETTLE = 5.8;
/** The lesser gates fold shut as the King reaches for Ea. */
const T_FOLD = 3.63;

/* ── camera ─────────────────────────────────────────────────────────────── */
/** S1: close three-quarter on the pedestal, the key drops into frame. */
const KEY_A: CameraPose = orbit({ target: [0, 0.82, -0.55], yaw: -26, pitch: 11, dist: 2.55, fov: 36 });
const KEY_B: CameraPose = orbit({ target: [0, 0.74, -0.55], yaw: -17, pitch: 9, dist: 2.05, fov: 35 });
/** S2: worm's eye from the players' side, up into the dark where the King stands. */
const KING_A: CameraPose = { position: [0.3, 0.82, 2.55], target: [0, 5.55, -4.6], fov: 55 };
const KING_B: CameraPose = { position: [0.05, 1.0, 2.2], target: [0, 5.75, -4.6], fov: 54 };
/** S3: grand frontal low-wide: the table, the wall of gates and the King above it. */
const GATES_A: CameraPose = { position: [0, 1.6, 6.5], target: [0, 2.95, -1.5], fov: 55 };
const GATES_B: CameraPose = { position: [0, 1.7, 5.9], target: [0, 2.9, -1.5], fov: 54 };
/** S4: low over P1's row, across the table at the hail of steel (the high gate top right). */
const HAIL_A: CameraPose = { position: [-3.4, 1.2, 3.2], target: [0.5, 1.55, -1.6], fov: 50 };
const HAIL_B: CameraPose = { position: [-2.9, 1.08, 2.7], target: [0.6, 1.7, -1.7], fov: 48 };
/** S4b: low in front of the impact point, looking up the great blade's line of fall (the pedestal to the left). */
const BLADE_A: CameraPose = { position: [0.75, 0.55, 3.05], target: [1.85, 1.62, -1.85], fov: 54 };
const BLADE_B: CameraPose = { position: [0.6, 0.5, 2.8], target: [1.8, 1.5, -1.8], fov: 52 };
/** S5: low frontal worship angle on the King's gate, then tilting up with Ea. */
const EA_A: CameraPose = { position: [0.35, 1.25, 4.9], target: [0, 1.72, -1.0], fov: 48 };
const EA_B: CameraPose = { position: [0.15, 1.15, 4.0], target: [0, 2.95, -0.8], fov: 50 };
/** ENUMA ELISH: a fast pull back and tilt up, to see the rupture tear heaven open. */
const ENUMA_WIDE: CameraPose = { position: [0, 1.0, 6.6], target: [0, 4.4, -0.8], fov: 56 };
/** S6: the low hero angle, then the presentation pose (a touch above 'mythic': the glass mirrors the dark floor). */
const HERO_A: CameraPose = SHOT.hero({ yaw: 7, pitch: -9, dist: 3.95, fov: 46 });
const HERO_B: CameraPose = SHOT.hero({ yaw: 2, pitch: -5, dist: 3.8, fov: 45, target: [0, 1.52, -0.55] });
const PRESENT: CameraPose = { position: [0, 2.05, 4.5], target: [0, 1.5, -0.55], fov: 43 };

/* ── the King on high (S2–S3) ───────────────────────────────────────────── */
const KING_AT: V3 = [0, 5.5, -4.6];
const KING_H = 4.6;
/** The art's eyes, fractions of gilgamesh.webp (640 × 768) from top-left. */
const IMG_EYE_L: readonly [number, number] = [283 / 640, 143 / 768];
const IMG_EYE_R: readonly [number, number] = [348 / 640, 135 / 768];
/** Cut-in focus: between the eyes, a hair low so the sneer stays in the band. */
const FACE_FOCUS: readonly [number, number] = [0.495, 0.19];
/** The same eyes on the slab face (slab-local units, through the window's cover-fit of the 640 × 768 art). */
const SLAB_EYES: readonly (readonly [number, number])[] = [
  [-0.055, 0.262],
  [0.042, 0.273],
];

/* ── gates (offsets from the slab rest centre (0, 1.42, -0.55)) ─────────── */
const C = 0; // the King's own gate (Ea, then the slab, come out of it) — the largest
const T = 1; // the high gate of the great blade
const FAN0 = 12; // first of the fan of gates opening around the King in S2 (aimed, never fired)
const GATES: readonly { off: V3; r: number; open: number }[] = [
  { off: [0, 0.88, -0.95], r: 0.6, open: 0.8 },
  { off: [2.2, 2.6, -2.4], r: 0.5, open: 2.62 },
  { off: [-1.5, 0.66, -1.07], r: 0.44, open: 1.58 },
  { off: [1.42, 0.74, -1.15], r: 0.4, open: 1.6 },
  { off: [-2.65, 1.2, -1.5], r: 0.47, open: 1.625 },
  { off: [3.0, 0.08, -0.9], r: 0.36, open: 1.645 },
  { off: [-1.3, 1.43, -1.75], r: 0.34, open: 1.67 },
  { off: [1.2, 1.48, -1.8], r: 0.42, open: 1.69 },
  { off: [-3.75, 0.56, -1.25], r: 0.4, open: 1.715 },
  { off: [4.15, 0.93, -1.5], r: 0.46, open: 1.735 },
  { off: [-3.35, 1.78, -2.15], r: 0.32, open: 1.76 },
  { off: [3.55, 1.63, -2.05], r: 0.3, open: 1.78 },
  // the fan behind the King
  { off: [-2.4, 3.5, -2.45], r: 0.42, open: 1.0 },
  { off: [2.1, 3.85, -2.55], r: 0.42, open: 1.06 },
  { off: [-2.7, 4.6, -2.95], r: 0.38, open: 1.12 },
  { off: [2.75, 4.75, -2.95], r: 0.38, open: 1.18 },
  { off: [-3.8, 2.9, -2.05], r: 0.4, open: 1.24 },
  { off: [4.3, 3.3, -2.35], r: 0.4, open: 1.3 },
  { off: [-4.5, 4.05, -2.55], r: 0.36, open: 1.36 },
  { off: [3.9, 5.0, -3.05], r: 0.34, open: 1.42 },
];
/** Where the fan's blades point (x, z offsets from the pedestal centre) and what they are. */
const FAN: readonly { kind: Kind; aim: readonly [number, number] }[] = [
  { kind: 'sword', aim: [-1.2, 0.5] },
  { kind: 'spear', aim: [1.3, 0.4] },
  { kind: 'great', aim: [-0.8, -1.0] },
  { kind: 'sword', aim: [0.9, -1.1] },
  { kind: 'spear', aim: [-2.0, -0.3] },
  { kind: 'sword', aim: [2.1, -0.2] },
  { kind: 'great', aim: [-2.3, 0.8] },
  { kind: 'spear', aim: [1.8, 0.9] },
];

/** The volley: gate, weapon, impact point (x, z offsets from the pedestal centre), launch time. */
const VOLLEY: readonly { gate: number; kind: Kind; hit: readonly [number, number]; launch: number; scale?: number }[] = [
  { gate: 2, kind: 'sword', hit: [-1.55, -0.7], launch: 2.08 },
  { gate: 3, kind: 'spear', hit: [1.6, -0.45], launch: 2.15 },
  { gate: 4, kind: 'great', hit: [-1.9, 0.25], launch: 2.22 },
  { gate: 5, kind: 'sword', hit: [1.8, -0.05], launch: 2.29 },
  { gate: 6, kind: 'spear', hit: [-0.9, -1.75], launch: 2.35 },
  { gate: 7, kind: 'sword', hit: [0.6, -1.8], launch: 2.41 },
  { gate: 8, kind: 'spear', hit: [-2.25, 0.62], launch: 2.47 },
  { gate: 9, kind: 'great', hit: [2.2, 0.6], launch: 2.52 },
  { gate: 10, kind: 'sword', hit: [-1.45, -1.5], launch: 2.57 },
  { gate: 11, kind: 'sword', hit: [1.2, -1.05], launch: 2.62 },
  { gate: 2, kind: 'spear', hit: [-1.75, -0.18], launch: 2.72 },
  { gate: 3, kind: 'great', hit: [-0.3, -1.95], launch: 2.8 },
  { gate: T, kind: 'great', hit: [1.75, -0.6], launch: 3.2, scale: 2.0 },
];
const BIG = VOLLEY.length - 1;

/**
 * Enkidu, the Chains of Heaven: anchor on the King's gate (world x/y offset from its centre, inside
 * its rim) → stake in the stone (x/z offset from the pedestal centre).
 */
const CHAINS: readonly { a: readonly [number, number]; stake: readonly [number, number] }[] = [
  { a: [-0.4, -0.26], stake: [-1.38, 0.7] },
  { a: [0.4, -0.26], stake: [1.4, 0.66] },
  { a: [-0.38, 0.28], stake: [-1.22, -0.95] },
  { a: [0.38, 0.28], stake: [1.45, -0.85] },
];
/** Link pitch, links per chain, spearhead length. */
const LINK = 0.082;
const MAXL = 36;
const HEAD_LEN = 0.24;

/** Ea: scale, where its hilt sits once raised (offset from gate C), the rupture's height. */
const EA_SCALE = 1.25;
const EA_LEN = 1.62;
const EA_UP: V3 = [0, -0.35, 1.3];
/** Direction Ea is drawn out of the gate (hilt first): towards the camera, down and to the right. */
const EA_DRAW: V3 = [0.5, -0.3, 1];
const RUPTURE_H = 8.5;

/**
 * Height of the visible table surface at (x, z): the bevelled basalt top sits at ~0.03-0.037,
 * the travertine panels and the centre plaque are raised above it. Ground-level effects must sit
 * on top of it or the depth test swallows them.
 */
function surfaceY(x: number, z: number): number {
  if (Math.abs(x) <= 1.36 && Math.abs(z - 1.95) <= 0.53) return 0.045;
  for (const p of [0, 1] as const) {
    const b = panelBounds(p);
    if (x >= b.x0 && x <= b.x1 && z >= b.z0 && z <= b.z1) return 0.054;
  }
  return 0.037;
}

/* ── scratch (module level, allocation-free per-frame code) ─────────────── */
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _v = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _s = new THREE.Vector3();
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _cd = new THREE.Vector3();
const _ct = new THREE.Vector3();
const _cs = new THREE.Vector3();
const _cf = new THREE.Vector3();
const _cp = new THREE.Vector3();
const _qc = new THREE.Quaternion();
const Q_QUARTER = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, Math.PI / 2);
const ONE = new THREE.Vector3(1, 1, 1);
const TINY = new THREE.Vector3(1e-5, 1e-5, 1e-5);

/* ── geometry helpers (tip at the origin, weapon along +Y) ──────────────── */
function facet(g: THREE.BufferGeometry, partId: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  n.deleteAttribute('uv');
  n.deleteAttribute('normal');
  n.computeVertexNormals();
  n.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n.attributes.position!.count).fill(partId), 1));
  return n;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let count = 0;
  for (const p of parts) count += p.attributes.position!.count;
  const pos = new Float32Array(count * 3);
  const nor = new Float32Array(count * 3);
  const prt = new Float32Array(count);
  let o = 0;
  for (const p of parts) {
    const c = p.attributes.position!.count;
    pos.set(p.attributes.position!.array as Float32Array, o * 3);
    nor.set(p.attributes.normal!.array as Float32Array, o * 3);
    prt.set(p.attributes.part!.array as Float32Array, o);
    o += c;
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('part', new THREE.BufferAttribute(prt, 1));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

/** Cylinder/cone segment centred at y; flatZ < 1 squashes a 4-sided one into a blade diamond. */
function cyl(rTop: number, rBottom: number, h: number, seg: number, y: number, flatZ: number, partId: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1, true);
  g.scale(1, 1, flatZ);
  g.translate(0, y, 0);
  return facet(g, partId);
}

function box(w: number, h: number, d: number, x: number, y: number, partId: number, rotZ = 0): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotZ) g.rotateZ(rotZ);
  g.translate(x, y, 0);
  return facet(g, partId);
}

function oct(r: number, x: number, y: number, partId: number, sy = 1): THREE.BufferGeometry {
  const g = new THREE.OctahedronGeometry(r, 0);
  g.scale(1, sy, 1);
  g.translate(x, y, 0);
  return facet(g, partId);
}

/** part ids: 0 blade (gold-steel), 1 gold fittings, 2 crimson (fullers, grips, gems). */
function weaponGeometry(kind: Kind): THREE.BufferGeometry {
  if (kind === 'sword')
    return merge([
      cyl(0.062, 0.0, 0.27, 4, 0.135, 0.26, 0),
      cyl(0.057, 0.062, 0.86, 4, 0.7, 0.26, 0),
      box(0.016, 0.76, 0.042, 0, 0.68, 2),
      box(0.36, 0.05, 0.075, 0, 1.155, 1),
      oct(0.042, -0.19, 1.155, 1),
      oct(0.042, 0.19, 1.155, 1),
      cyl(0.022, 0.024, 0.22, 8, 1.29, 1, 2),
      oct(0.05, 0, 1.45, 1, 1.2),
    ]);
  if (kind === 'spear')
    return merge([
      cyl(0.078, 0.0, 0.32, 4, 0.16, 0.34, 0),
      cyl(0.022, 0.078, 0.16, 4, 0.4, 0.34, 0),
      cyl(0.034, 0.03, 0.06, 8, 0.5, 1, 1),
      cyl(0.027, 0.027, 0.035, 8, 0.56, 1, 2),
      cyl(0.018, 0.018, 1.25, 6, 1.2, 1, 1),
      cyl(0.024, 0.024, 0.16, 8, 1.3, 1, 2),
      cyl(0.0, 0.026, 0.1, 6, 1.87, 1, 1),
    ]);
  return merge([
    cyl(0.095, 0.0, 0.3, 4, 0.15, 0.22, 0),
    cyl(0.087, 0.095, 1.06, 4, 0.83, 0.22, 0),
    box(0.022, 0.94, 0.05, 0, 0.8, 2),
    box(0.52, 0.065, 0.085, 0, 1.395, 1),
    box(0.2, 0.05, 0.07, -0.31, 1.45, 1, -0.6),
    box(0.2, 0.05, 0.07, 0.31, 1.45, 1, 0.6),
    oct(0.058, 0, 1.395, 2, 1.3),
    cyl(0.028, 0.03, 0.28, 8, 1.57, 1, 2),
    oct(0.062, 0, 1.77, 1, 1.25),
  ]);
}

/** The key of the treasury: tip (bit end) at the origin, bow on top, bow plane facing +Z. */
function keyGeometry(): THREE.BufferGeometry {
  const bow = new THREE.TorusGeometry(0.12, 0.026, 6, 28);
  bow.translate(0, 0.68, 0);
  const collar = new THREE.TorusGeometry(0.036, 0.013, 6, 16);
  collar.rotateX(Math.PI / 2);
  collar.translate(0, 0.53, 0);
  return merge([
    cyl(0.022, 0.022, 0.52, 8, 0.26, 1, 1),
    box(0.12, 0.05, 0.03, 0.06, 0.06, 1),
    box(0.085, 0.04, 0.03, 0.045, 0.16, 1),
    facet(collar, 1),
    facet(bow, 1),
    oct(0.05, 0, 0.68, 2, 1.3),
  ]);
}

/** Three crossed quads along +Y (0..1): an additive motion streak behind a flying blade. */
function streakGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const w = 0.085;
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    const cx = Math.cos(a) * w;
    const cz = Math.sin(a) * w;
    // two triangles: (-w,0) (w,0) (w,1) / (-w,0) (w,1) (-w,1)
    pos.push(-cx, 0, -cz, cx, 0, cz, cx, 1, cz, -cx, 0, -cz, cx, 1, cz, -cx, 1, -cz);
    uvs.push(0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return g;
}

/* ── materials ──────────────────────────────────────────────────────────── */

/**
 * One lit gold-steel material for every weapon (and the key). Per-object values come from
 * `userData` through object-level uniforms:
 *   userData.clip = (n.xyz, d)  — fragments behind the gate plane (n·p < d) are discarded,
 *   userData.fx   = (heat, emerge, glow, 0).
 */
function weaponMaterial(fx: FxScope, gold: string, crimson: string, hot: string): THREE.MeshStandardNodeMaterial {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.25 }));
  const uClip = uniform(new THREE.Vector4(0, 1, 0, -100)).onObjectUpdate(
    (frame) => frame.object?.userData.clip as THREE.Vector4 | undefined,
  );
  const uFx = uniform(new THREE.Vector4(0, 0, 1, 0)).onObjectUpdate((frame) => frame.object?.userData.fx as THREE.Vector4 | undefined);
  const part = attribute<'float'>('part', 'float');
  const isBlade = step(part, 0.5);
  const isGold = step(0.5, part).mul(step(part, 1.5));
  const isCrim = step(1.5, part);
  const G = color(gold);
  const R = color(crimson);
  const H = color(hot);
  mat.colorNode = color('#D6C38C').mul(isBlade).add(color('#D6A140').mul(isGold)).add(color('#7C0E14').mul(isCrim));
  mat.metalnessNode = isBlade.add(isGold).add(isCrim.mul(0.35));
  mat.roughnessNode = isBlade.mul(0.16).add(isGold.mul(0.3)).add(isCrim.mul(0.45));
  const heat = uFx.x;
  const emerge = uFx.y;
  const glow = uFx.z;
  const pd = dot(positionWorld, uClip.xyz).sub(uClip.w);
  const ring = smoothstep(0.1, 0.0, pd).mul(emerge);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const tipHot = smoothstep(0.55, 0.0, positionLocal.y);
  mat.emissiveNode = G.mul(fres.mul(glow.mul(0.9).add(heat.mul(2.2))))
    .add(G.mul(glow.mul(0.1)))
    .add(R.mul(isCrim.mul(glow.mul(1.1).add(heat.mul(1.4)))))
    .add(H.mul(tipHot.mul(heat).mul(2.6)))
    .add(H.mul(ring.mul(5.0)));
  mat.maskNode = pd.greaterThan(0.0);
  return mat;
}

function streakMaterial(fx: FxScope, gold: string, hot: string): THREE.MeshBasicNodeMaterial {
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const v = uv().y;
  const across = abs(uv().x.sub(0.5)).mul(2.0);
  const core = float(1).sub(across).pow(5.0);
  mat.colorNode = color(gold).mul(1.8).add(color(hot).mul(core.mul(2.4)));
  mat.opacityNode = float(1).sub(v).pow(1.5).mul(float(1).sub(across).pow(1.6)).mul(0.9);
  return mat;
}

/* ── the gates: one camera-facing instanced field ───────────────────────── */
interface GateState {
  /** world radius */
  s: number;
  /** intensity */
  i: number;
  /** rim flare */
  f: number;
  /** opening ripple: 0 → 1 a hot ring races from the centre to the rim (0 and 1 = invisible) */
  rip: number;
  /** liquid warp of the surface and rim (0 = calm) */
  warp: number;
  /** Ea: the crimson spiral of Enuma Elish winding inside the gate (0 = plain gold) */
  ea: number;
}

class GateField {
  readonly mesh: THREE.InstancedMesh;
  readonly st: GateState[];
  readonly pos: THREE.Vector3[];
  private readonly arr: Float32Array;
  private readonly arr2: Float32Array;
  private readonly attr: THREE.InstancedBufferAttribute;
  private readonly attr2: THREE.InstancedBufferAttribute;

  constructor(fx: FxScope, centres: THREE.Vector3[], gold: string, crimson: string, hot: string) {
    const time = fx.vfx.simTime;
    const n = centres.length;
    this.pos = centres;
    this.st = centres.map(() => ({ s: 0, i: 1.3, f: 0, rip: 0, warp: 0, ea: 0 }));
    this.arr = new Float32Array(n * 4);
    this.arr2 = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      this.arr[i * 4 + 1] = Math.random();
      this.arr[i * 4 + 3] = i % 2 === 0 ? 1 : -1;
    }
    this.attr = new THREE.InstancedBufferAttribute(this.arr, 4);
    this.attr.setUsage(THREE.DynamicDrawUsage);
    this.attr2 = new THREE.InstancedBufferAttribute(this.arr2, 4);
    this.attr2.setUsage(THREE.DynamicDrawUsage);
    const A = instancedBufferAttribute<'vec4'>(this.attr, 'vec4');
    const B = instancedBufferAttribute<'vec4'>(this.attr2, 'vec4');
    const mat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        fog: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
      }),
    );
    const p = uv().sub(0.5).mul(2.0);
    const r0 = length(p);
    const ang = atan(p.y, p.x);
    // the surface is liquid: a calm wobble, violently warped while the gate tears open
    const warpAmt = B.y.mul(0.15).add(0.045);
    const wob = mx_noise_float(vec3(p.mul(2.6), time.mul(0.7).add(A.y.mul(13.0)))).mul(warpAmt);
    const r = r0.add(wob);
    const rim = smoothstep(0.05, 0.0, abs(r.sub(0.88)));
    const rimHalo = smoothstep(0.24, 0.0, abs(r.sub(0.88))).mul(0.34);
    const ring2 = smoothstep(0.03, 0.0, abs(r.sub(0.72))).mul(0.42);
    const band = smoothstep(0.745, 0.765, r).mul(smoothstep(0.86, 0.84, r));
    const tick = step(0.6, fract(ang.mul(28.0 / (Math.PI * 2)).add(time.mul(0.35).mul(A.w)).add(A.y)));
    const dial = band.mul(tick);
    // liquid gold rather than a bullseye: noise-warped ripples with a slow swirl
    const liq = mx_noise_float(vec3(p.mul(3.4), time.mul(1.2).add(A.y.mul(7.0)))).mul(B.y.mul(0.12).add(0.08));
    const swirl = sin(ang.mul(3.0).add(time.mul(1.3)).add(A.y.mul(9.0))).mul(0.035);
    const freq = A.y.mul(12.0).add(24.0);
    const wave = sin(r.add(liq).add(swirl).mul(freq).sub(time.mul(9.0)).add(A.y.mul(40.0))).mul(0.5).add(0.5);
    const inner = smoothstep(0.72, 0.1, r);
    const ripple = wave.pow(2.5).mul(inner).mul(smoothstep(0.0, 0.22, r));
    const trough = float(1).sub(wave).mul(inner).mul(0.55);
    const core = smoothstep(0.3, 0.0, r);
    const fill = smoothstep(0.9, 0.82, r).mul(0.06);
    const openRing = smoothstep(0.1, 0.0, abs(r.sub(B.x.mul(0.92))))
      .mul(float(1).sub(B.x))
      .mul(step(0.001, B.x));
    const G = color(gold);
    const H = color(hot);
    const CR = color(crimson);
    // Ea: the King's own gate winds into the crimson spiral of Enuma Elish — three counter-rotating
    // drums of red glyph-lines, spiral arms flowing inwards and a dark eye that swallows the gold (B.z)
    const ea = B.z;
    const TAU = Math.PI * 2;
    const eaArms = sin(ang.mul(3.0).sub(r.mul(13.0)).sub(time.mul(15.0)))
      .mul(0.5)
      .add(0.5)
      .pow(3.0)
      .mul(smoothstep(0.84, 0.32, r))
      .mul(smoothstep(0.03, 0.16, r));
    const drum = (r0d: number, r1d: number, n: number, speed: number) =>
      smoothstep(r0d, r0d + 0.02, r)
        .mul(smoothstep(r1d, r1d - 0.02, r))
        .mul(step(0.64, fract(ang.mul(n / TAU).add(time.mul(speed)))));
    const eaDrums = drum(0.16, 0.33, 7, 1.3).add(drum(0.39, 0.55, 11, -1.7)).add(drum(0.6, 0.72, 15, 2.1));
    const eaSeams = smoothstep(0.012, 0.0, abs(r.sub(0.36))).add(smoothstep(0.012, 0.0, abs(r.sub(0.575))));
    const eaDim = float(1).sub(ea.mul(smoothstep(0.84, 0.3, r)).mul(0.78));
    const liquid = G.mul(ripple.mul(0.9).add(ring2).add(fill))
      .add(CR.mul(trough.mul(0.8).add(dial.mul(1.2))))
      .add(H.mul(core.pow(2.0).mul(0.35).add(ripple.mul(core).mul(0.35))));
    const eaGlow = CR.mul(eaArms.mul(2.4).add(eaDrums.mul(1.9)).add(eaSeams.mul(1.5)))
      .add(H.mul(eaArms.mul(smoothstep(0.5, 0.12, r)).mul(0.35)))
      .mul(ea);
    const emission = liquid
      .mul(eaDim)
      .add(G.mul(rimHalo))
      .add(H.mul(rim.mul(1.3).add(openRing.mul(2.6))))
      .add(H.mul(rim.add(rimHalo).mul(A.z)))
      .add(eaGlow);
    mat.colorNode = emission.mul(A.x);
    mat.opacityNode = smoothstep(1.0, 0.93, r0);
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(2, 2), mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 22;
  }

  update(cam: THREE.Camera): void {
    for (let i = 0; i < this.pos.length; i++) {
      const st = this.st[i]!;
      const s = Math.max(st.s, 0.0001);
      _s.set(s, s, s);
      _m.compose(this.pos[i]!, cam.quaternion, _s);
      this.mesh.setMatrixAt(i, _m);
      this.arr[i * 4] = st.i;
      this.arr[i * 4 + 2] = st.f;
      this.arr2[i * 4] = st.rip;
      this.arr2[i * 4 + 1] = st.warp;
      this.arr2[i * 4 + 2] = st.ea;
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.attr.needsUpdate = true;
    this.attr2.needsUpdate = true;
  }
}

/* ── a weapon of the treasury ───────────────────────────────────────────── */
class Weapon {
  readonly mesh: THREE.Mesh;
  readonly streak: THREE.Mesh;
  /** Gate centre and flight direction (unit). */
  readonly P: THREE.Vector3;
  readonly d: THREE.Vector3;
  readonly ground: THREE.Vector3;
  /** Height of the visible table surface at the impact point. */
  readonly surf: number;
  readonly tipRest = new THREE.Vector3();
  readonly base = new THREE.Quaternion();
  readonly bowAxis = new THREE.Vector3(1, 0, 0);
  readonly clip = new THREE.Vector4();
  /** heat, emerge, glow, — */
  readonly fxv = new THREE.Vector4(0, 0, 0.9, 0);
  readonly st = { u: 0, q: 0, bow: 0, sink: 0, flying: 0 };
  readonly len: number;
  readonly scale: number;
  readonly uEnd: number;
  private phase = Math.random() * 6;

  constructor(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    streakGeo: THREE.BufferGeometry,
    streakMat: THREE.Material,
    P: THREE.Vector3,
    ground: THREE.Vector3,
    scale: number,
    embed: number,
    camApprox: THREE.Vector3,
    centre: THREE.Vector3,
    twist: number,
  ) {
    this.P = P;
    this.ground = ground;
    this.surf = surfaceY(ground.x, ground.z);
    this.scale = scale;
    this.len = (geo.boundingBox?.max.y ?? 1.5) * scale;
    this.d = new THREE.Vector3().subVectors(ground, P);
    const dist = this.d.length();
    this.d.normalize();
    this.uEnd = dist + embed;
    this.tipRest.copy(P).addScaledVector(this.d, this.uEnd);
    // basis: weapon +Y points back along the flight (hilt up), blade face towards the camera
    const yAx = this.d.clone().negate();
    const zAx = camApprox.clone().sub(P);
    zAx.addScaledVector(yAx, -zAx.dot(yAx)).normalize();
    const xAx = new THREE.Vector3().crossVectors(yAx, zAx);
    this.base.setFromRotationMatrix(new THREE.Matrix4().makeBasis(xAx, yAx, zAx));
    this.base.multiply(new THREE.Quaternion().setFromAxisAngle(Y_AXIS, twist));
    // bow: rotate the hilt towards the pedestal
    const toC = new THREE.Vector3(centre.x - ground.x, 0, centre.z - ground.z).normalize();
    this.bowAxis.crossVectors(yAx, toC);
    if (this.bowAxis.lengthSq() < 1e-6) this.bowAxis.set(1, 0, 0);
    this.bowAxis.normalize();
    this.clip.set(this.d.x, this.d.y, this.d.z, this.d.dot(P));

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.scale.setScalar(scale);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.visible = false;
    this.mesh.userData.clip = this.clip;
    this.mesh.userData.fx = this.fxv;
    this.streak = new THREE.Mesh(streakGeo, streakMat);
    this.streak.frustumCulled = false;
    this.streak.renderOrder = 24;
    this.streak.visible = false;
    this.mesh.add(this.streak);
    this.mesh.position.copy(P);
    this.mesh.quaternion.copy(this.base);
  }

  /** Per-frame (allocation-free). */
  update(dt: number): void {
    if (!this.mesh.visible) return;
    const st = this.st;
    this.phase += dt * 52;
    _qa.setFromAxisAngle(Z_AXIS, st.q * Math.sin(this.phase));
    _qb.setFromAxisAngle(this.bowAxis, st.bow);
    this.mesh.quaternion.copy(_qb).multiply(this.base).multiply(_qa);
    if (st.sink > 0) {
      _v.set(0, -1, 0).applyQuaternion(this.mesh.quaternion);
      this.mesh.position.copy(this.tipRest).addScaledVector(_v, st.sink);
    } else {
      this.mesh.position.copy(this.P).addScaledVector(this.d, st.u);
    }
    const fly = st.flying > 0.01;
    this.streak.visible = fly;
    if (fly) this.streak.scale.set(1, Math.max(0.01, Math.min(st.u, 2.4)) / this.scale, 1);
  }
}

/* ── Enkidu: the Chains of Heaven ───────────────────────────────────────── */
class Chains {
  readonly links: THREE.InstancedMesh;
  readonly heads: THREE.InstancedMesh;
  /** heat, emerge, glow, — (weapon material) */
  readonly fxv = new THREE.Vector4(1, 0, 1.1, 0);
  /** ext: 0 → 1 the spearheads fly from the gate to the stakes (and back); amp: taut twang; whip: lash on release. */
  readonly st = { ext: 0, amp: 0, whip: 0 };
  private readonly A: readonly THREE.Vector3[];
  private readonly B: readonly THREE.Vector3[];
  private phase = 0;

  constructor(mat: THREE.Material, anchors: readonly THREE.Vector3[], stakes: readonly THREE.Vector3[]) {
    this.A = anchors;
    this.B = stakes;
    const link = new THREE.TorusGeometry(0.03, 0.0095, 5, 12);
    link.scale(1, 1.55, 1);
    this.links = new THREE.InstancedMesh(facet(link, 1), mat, anchors.length * MAXL);
    // spearhead: tip at the origin, body along +Y (back up the chain)
    this.heads = new THREE.InstancedMesh(oct(0.052, 0, HEAD_LEN / 2, 1, HEAD_LEN / 2 / 0.052), mat, anchors.length);
    const clip = new THREE.Vector4(0, 1, 0, -100);
    for (const m of [this.links, this.heads]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.frustumCulled = false;
      m.visible = false;
      m.userData.clip = clip;
      m.userData.fx = this.fxv;
    }
  }

  /** Per-frame (allocation-free): links hang back from the flying head, so the chain pours out of the gate. */
  update(dt: number, cam: THREE.Camera): void {
    const st = this.st;
    const on = st.ext > 0.002;
    this.links.visible = on;
    this.heads.visible = on;
    if (!on) return;
    this.phase += dt * 44;
    _cf.set(0, 0, -1).applyQuaternion(cam.quaternion);
    for (let c = 0; c < this.A.length; c++) {
      const A = this.A[c]!;
      _cd.subVectors(this.B[c]!, A);
      const full = _cd.length();
      _cd.divideScalar(full);
      const len = full * st.ext;
      const ph = this.phase + c * 1.9;
      _cs.crossVectors(_cd, _cf).normalize();
      _ct.copy(A).addScaledVector(_cd, len);
      _cp.copy(_ct).addScaledVector(_cs, st.whip * Math.sin(6 - ph * 0.5));
      _qc.setFromUnitVectors(Y_AXIS, _v.copy(_cd).negate());
      _m.compose(_cp, _qc, ONE);
      this.heads.setMatrixAt(c, _m);
      _qa.setFromUnitVectors(Y_AXIS, _cd);
      _qb.copy(_qa).multiply(Q_QUARTER);
      for (let k = 0; k < MAXL; k++) {
        const d = HEAD_LEN + 0.03 + k * LINK;
        const idx = c * MAXL + k;
        if (d > len) {
          _m.compose(A, _qa, TINY);
          this.links.setMatrixAt(idx, _m);
          continue;
        }
        const f = (len - d) / len; // 0 at the gate, 1 at the head
        const off = st.amp * Math.sin(Math.PI * f) * Math.sin(ph) + st.whip * f * Math.sin(f * 6 - ph * 0.5);
        _cp.copy(_ct).addScaledVector(_cd, -d).addScaledVector(_cs, off);
        _m.compose(_cp, k % 2 === 0 ? _qa : _qb, ONE);
        this.links.setMatrixAt(idx, _m);
      }
    }
    this.links.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
  }
}

/* ── the King on high: the art's own silhouette, materialising in gold ──── */
interface King {
  readonly mesh: THREE.Mesh;
  /** 0 → 1: he takes form head first out of golden spirit-particles (and dissolves back the same way). */
  readonly reveal: FU;
  readonly opacity: FU;
  /** The red eyes ignite (0..1+). */
  readonly eyes: FU;
  /** Gold rim light around the silhouette. */
  readonly rim: FU;
  readonly width: number;
  readonly height: number;
}

/**
 * A Servant materialising: the portrait's alpha is the figure (no box, no oval), toned into burnished gold over
 * crimson-black shadows with the art's colour bleeding through, a gold rim light traced from the alpha, a burning
 * edge of glittering motes while it forms, and the crimson eyes as hot points with a short anamorphic streak.
 */
function makeKing(fx: FxScope, tex: THREE.Texture, gold: string, crimson: string, hot: string, at: V3, height: number): King {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const aspect = img?.width && img?.height ? img.width / img.height : 640 / 768;
  const width = height * aspect;
  const reveal = uniform(0);
  const opacity = uniform(1);
  const eyes = uniform(0);
  const rim = uniform(0.8);
  const time = fx.vfx.simTime;

  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const q = uv();
  // image coordinates (x from the left, y from the top) + a faint heat shimmer of the haze
  const I0 = vec2(q.x, float(1).sub(q.y));
  const shimmer = vec2(sin(I0.y.mul(46.0).add(time.mul(5.0))).mul(0.0022), float(0));
  const Q = q.add(shimmer);
  const I = vec2(Q.x, float(1).sub(Q.y));
  const s = texture(tex, Q);
  const a = s.a;
  const o = 0.0075;
  const oy = o * aspect;
  const aN = max(
    max(texture(tex, Q.add(vec2(o, 0))).a, texture(tex, Q.sub(vec2(o, 0))).a),
    max(texture(tex, Q.add(vec2(0, oy))).a, texture(tex, Q.sub(vec2(0, oy))).a),
  );
  const halo = clamp(aN.sub(a), 0, 1);

  // burnished gold: crimson-black shadows → gold → white-hot highlights, the art's own colour bleeding through
  const lum = luminance(s.rgb);
  const k = smoothstep(0.06, 0.82, lum);
  const G = color(gold);
  const H = color(hot);
  const R = color(crimson);
  const tone = mix(mix(color('#160604'), G.mul(1.15), k), s.rgb.mul(1.05), 0.3).add(H.mul(smoothstep(0.82, 1.0, lum).mul(0.55)));

  // the eyes: hot cores, crimson glow, a short horizontal streak
  const px2 = vec2(aspect, 1);
  const eye = (E: readonly [number, number]) => {
    const d = I.sub(vec2(E[0], E[1])).mul(px2);
    const dd = dot(d, d);
    return vec3(
      exp(dd.mul(-9000.0)), // glow
      exp(dd.mul(-60000.0)), // core
      exp(abs(d.y).mul(-420.0)).mul(exp(abs(d.x).mul(-16.0))), // streak
    );
  };
  const eL = eye(IMG_EYE_L);
  const eR = eye(IMG_EYE_R);
  const eg = eL.x.add(eR.x);
  const ec = eL.y.add(eR.y);
  const es = max(eL.z, eR.z);
  const eyeCol = R.mul(1.6).mul(eg.mul(3.0)).add(H.mul(ec.mul(4.0))).add(R.mul(es.mul(2.2))).mul(eyes);
  const eyeA = clamp(eg.add(es.mul(0.8)), 0, 1).mul(eyes);

  // materialisation: head first, a noisy front with a burning edge of glittering gold motes
  const n = mx_noise_float(vec3(I.x.mul(9.0), I.y.mul(11.0), 3.1)).mul(0.5).add(0.5);
  const field = I.y.mul(0.72).add(n.mul(0.28));
  const front = reveal.mul(1.36).sub(0.2);
  const dv = front.sub(field);
  const vis = smoothstep(0.0, 0.03, dv);
  const live = step(0.001, reveal).mul(step(reveal, 0.999));
  const edge = smoothstep(0.05, 0.0, abs(dv.sub(0.015))).mul(live);
  const cell = floor(I.mul(vec2(150, 180)));
  const glit = step(0.86, fract(sin(cell.x.mul(12.9898).add(cell.y.mul(78.233)).add(floor(time.mul(14.0)).mul(3.1))).mul(43758.55)));
  const spark = smoothstep(0.14, 0.0, abs(dv.sub(0.05))).mul(glit).mul(live);
  const foot = smoothstep(1.0, 0.8, I.y);

  mat.colorNode = tone
    .add(H.mul(halo.mul(rim).mul(1.6)))
    .add(H.mul(edge.mul(2.6).add(spark.mul(3.2))))
    .add(eyeCol);
  mat.opacityNode = clamp(a.mul(vis).add(halo.mul(rim).mul(0.6).mul(vis)).add(edge.mul(a)).add(spark.mul(aN).mul(0.9)).add(eyeA), 0, 1)
    .mul(foot)
    .mul(opacity);

  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), mat);
  mesh.name = 'gilgamesh-king';
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.position.set(at[0], at[1], at[2]);
  fx.add(mesh);
  const cam = fx.camera;
  mesh.quaternion.copy(cam.quaternion);
  fx.onUpdate(() => {
    if (mesh.visible) mesh.quaternion.copy(cam.quaternion);
  });
  return { mesh, reveal, opacity, eyes, rim, width, height };
}

/* ── Ea, the Sword of Rupture ───────────────────────────────────────────── */
/** Smooth-shaded part (keeps the generator's normals) tagged with a part id. */
function smooth(g: THREE.BufferGeometry, partId: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  n.deleteAttribute('uv');
  n.setAttribute('part', new THREE.BufferAttribute(new Float32Array(n.attributes.position!.count).fill(partId), 1));
  return n;
}

/**
 * Hilt at the origin, blade along +Y. part ids: 0 gold, 1 crimson grip, 2/3/4 the three drums, 5 the point.
 */
function eaGeometry(): THREE.BufferGeometry {
  const drum = (rTop: number, rBot: number, h: number, y: number, id: number) => {
    const g = new THREE.CylinderGeometry(rTop, rBot, h, 28, 1, false);
    g.translate(0, y, 0);
    return smooth(g, id);
  };
  const seam = (r: number, y: number) => {
    const g = new THREE.TorusGeometry(r, 0.012, 6, 28);
    g.rotateX(Math.PI / 2);
    g.translate(0, y, 0);
    return smooth(g, 0);
  };
  const tip = new THREE.ConeGeometry(0.062, 0.24, 28, 1, false);
  tip.translate(0, 1.5, 0);
  return merge([
    oct(0.06, 0, 0.0, 0, 1.2),
    cyl(0.03, 0.034, 0.26, 8, 0.16, 1, 1),
    box(0.36, 0.06, 0.13, 0, 0.31, 0),
    box(0.16, 0.05, 0.1, -0.2, 0.36, 0, -0.7),
    box(0.16, 0.05, 0.1, 0.2, 0.36, 0, 0.7),
    oct(0.05, 0, 0.31, 1, 1.4),
    drum(0.094, 0.1, 0.36, 0.53, 2),
    seam(0.096, 0.715),
    drum(0.08, 0.088, 0.34, 0.89, 3),
    seam(0.084, 1.065),
    drum(0.064, 0.074, 0.3, 1.23, 4),
    seam(0.068, 1.385),
    smooth(tip, 5),
  ]);
}

/**
 * Ea's material: black drums etched with crimson glyph-lines that counter-rotate drum by drum (the spin lives in
 * the shader — one mesh), gold fittings, a crimson grip. `clip` (object userData) cuts it at the gate's surface
 * while it is drawn out of the treasury.
 */
function eaMaterial(fx: FxScope, gold: string, crimson: string, hot: string, spin: FU, charge: FU): THREE.MeshStandardNodeMaterial {
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.3 }));
  const uClip = uniform(new THREE.Vector4(0, 1, 0, -100)).onObjectUpdate((frame) => frame.object?.userData.clip as THREE.Vector4 | undefined);
  const part = attribute<'float'>('part', 'float');
  const isGold = step(part, 0.5);
  const isGrip = step(0.5, part).mul(step(part, 1.5));
  const isDrum = step(1.5, part);
  mat.colorNode = color('#D6A140').mul(isGold).add(color('#5A0A0E').mul(isGrip)).add(color('#17100F').mul(isDrum));
  mat.metalnessNode = isGold.add(isGrip.mul(0.3)).add(isDrum.mul(0.85));
  mat.roughnessNode = isGold.mul(0.3).add(isGrip.mul(0.5)).add(isDrum.mul(0.3));
  // drum 2 →, drum 3 ←, drum 4 → faster, the point with it
  const spd = isDrum.mul(float(1).sub(step(2.5, part).mul(step(part, 3.5)).mul(2.3))).mul(float(1).add(step(3.5, part).mul(0.6)));
  const ang = atan(positionLocal.x, positionLocal.z).div(Math.PI * 2).add(0.5);
  const rot = fract(ang.add(spin.mul(spd)));
  const U = rot.mul(9.0);
  const V = positionLocal.y.mul(17.0);
  const cu = floor(U);
  const cv = floor(V);
  const h1 = fract(sin(cu.mul(12.9898).add(cv.mul(78.233)).add(part.mul(37.7))).mul(43758.55));
  const h2 = fract(sin(cu.mul(39.346).add(cv.mul(11.135)).add(part.mul(5.3))).mul(24634.63));
  const fu = fract(U);
  const fv = fract(V);
  const dash = smoothstep(0.2, 0.09, abs(fv.sub(0.5))).mul(smoothstep(0.04, 0.16, fu)).mul(smoothstep(0.96, 0.78, fu)).mul(step(0.42, h1));
  const tick = smoothstep(0.07, 0.02, abs(fu.sub(0.5))).mul(step(0.8, h2));
  const glyph = max(dash, tick).mul(isDrum);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0);
  const R = color(crimson).mul(1.5);
  mat.emissiveNode = R.mul(glyph.mul(charge).mul(3.2))
    .add(color(hot).mul(glyph.mul(charge.mul(charge)).mul(0.7)))
    .add(color(crimson).mul(fres.mul(isDrum).mul(charge).mul(0.7)))
    .add(color(gold).mul(isGold.mul(0.12).add(fres.mul(isGold).mul(0.5))));
  mat.maskNode = dot(positionWorld, uClip.xyz).sub(uClip.w).greaterThan(0.0);
  return mat;
}

/* ── Enuma Elish: the spiral rupture ────────────────────────────────────── */
interface Rupture {
  readonly group: THREE.Group;
  readonly amp: FU;
  /** 0 → 1: the head of the rupture tearing upwards. */
  readonly grow: FU;
}

function ruptureLayer(fx: FxScope, rTop: number, rBot: number, c1: string, c2: string, arms: number, twist: number, speed: number, amp: FU, grow: FU): THREE.Mesh {
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const time = fx.vfx.simTime;
  const q = uv();
  const v = q.y;
  const TAU = Math.PI * 2;
  const sp = sin(q.x.mul(arms).add(v.mul(twist)).sub(time.mul(speed)).mul(TAU)).mul(0.5).add(0.5);
  const spiral = sp.pow(4.0);
  const n = mx_noise_float(vec3(q.x.mul(9.0), v.mul(14.0).sub(time.mul(5.0)), 1.7)).mul(0.5).add(0.5);
  const body = smoothstep(grow, grow.sub(0.05), v);
  const head = smoothstep(0.07, 0.0, abs(v.sub(grow))).mul(step(grow, 0.995));
  const fade = smoothstep(1.0, 0.62, v).mul(smoothstep(0.0, 0.035, v));
  const A = color(c1);
  const B = color(c2);
  mat.colorNode = A.mul(spiral.mul(2.6).add(n.mul(0.45))).add(B.mul(spiral.pow(3.0).mul(1.6).add(head.mul(2.2))));
  mat.opacityNode = clamp(spiral.mul(0.85).add(n.mul(0.2)).mul(body).add(head.mul(0.9)), 0, 1).mul(fade).mul(amp);
  const g = new THREE.CylinderGeometry(rTop, rBot, 1, 40, 1, true);
  g.translate(0, 0.5, 0);
  const m = new THREE.Mesh(g, mat);
  m.frustumCulled = false;
  m.renderOrder = 23;
  return m;
}

function makeRupture(fx: FxScope, crimson: string, gold: string, hot: string): Rupture {
  const amp = uniform(0);
  const grow = uniform(0);
  const group = new THREE.Group();
  group.add(
    ruptureLayer(fx, 1.5, 0.18, crimson, mixHex(crimson, '#FF5A3A', 0.5), 3, 4.5, 2.6, amp, grow),
    ruptureLayer(fx, 0.9, 0.12, mixHex(crimson, gold, 0.25), hot, 2, -6.5, -3.4, amp, grow),
    ruptureLayer(fx, 0.28, 0.06, gold, hot, 1, 9, 5, amp, grow),
  );
  group.scale.set(1, RUPTURE_H, 1);
  group.visible = false;
  return { group, amp, grow };
}


/* ── the cinematic ──────────────────────────────────────────────────────── */
const gateOfBabylon: CinematicDef = {
  id: 'gate-of-babylon',
  title: 'PORTA DEL TESORO',
  subtitle: 'Gilgamesh — mille armi, un solo re',
  owner: 'gilgamesh',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors } = ctx;
    const c = cutscene(ctx, tl);
    const GOLD = colors.primaryHex;
    const CRIMSON = colors.secondaryHex;
    const HOT = mixHex(GOLD, '#FFFFFF', 0.62);
    const PALE = mixHex(GOLD, '#FFF4E0', 0.4);
    const WARM_KEY = mixHex(GOLD, '#FFE9CF', 0.35);
    const RED_HOT = mixHex(CRIMSON, '#FF5A3A', 0.45);
    const EMBERS = [CRIMSON, RED_HOT, mixHex(CRIMSON, GOLD, 0.35)];
    const BLOOD = [CRIMSON, mixHex(CRIMSON, '#FF2A1A', 0.3)];
    /** Stone chips: travertine, worn basalt and brass — light enough to read against the table. */
    const CHIPS = ['#8A8275', '#CFC7B8', '#A68B5B', '#6A655E'];
    const DUST = ['#7A6E60', '#9A8B76'];
    const SIG = character.vfx.sfxKey || 'mythic_portal';
    const R = rest.position;
    const ped = ctx.pedestalTop;
    const centre = new THREE.Vector3(ped.x, 0, ped.z);

    /* ── build: the King on high ────────────────────────────────────── */
    const king = makeKing(fx, portraitTexture(slab), GOLD, CRIMSON, HOT, KING_AT, KING_H);

    /* ── build: gates ───────────────────────────────────────────────── */
    const gatePos = GATES.map((g) => new THREE.Vector3(R.x + g.off[0], R.y + g.off[1], R.z + g.off[2]));
    const gates = new GateField(fx, gatePos, GOLD, CRIMSON, HOT);
    fx.add(gates.mesh);
    gates.update(fx.camera);
    const gC = gatePos[C]!;

    /* ── build: weapons ─────────────────────────────────────────────── */
    const wMat = weaponMaterial(fx, GOLD, CRIMSON, HOT);
    const sGeo = streakGeometry();
    const sMat = streakMaterial(fx, GOLD, HOT);
    const geos: Record<Kind, THREE.BufferGeometry> = {
      sword: weaponGeometry('sword'),
      spear: weaponGeometry('spear'),
      great: weaponGeometry('great'),
    };
    const armoury = fx.add(new THREE.Group());
    const camApprox = new THREE.Vector3(-1.2, 2.0, 5.0);
    const weapons = VOLLEY.map((v, i) => {
      const ground = new THREE.Vector3(ped.x + v.hit[0], 0, ped.z + v.hit[1]);
      const big = i === BIG;
      const w = new Weapon(
        geos[v.kind],
        wMat,
        sGeo,
        sMat,
        gatePos[v.gate]!,
        ground,
        v.scale ?? 1,
        big ? 0.25 : 0.22,
        camApprox,
        centre,
        big ? 0.05 : (Math.random() - 0.5) * 0.7,
      );
      armoury.add(w.mesh);
      return w;
    });
    // the fan around the King: aimed at the table, never fired (they go back into the treasury at the end)
    const fan = FAN.map((f, k) => {
      const ground = new THREE.Vector3(ped.x + f.aim[0], 0, ped.z + f.aim[1]);
      const w = new Weapon(geos[f.kind], wMat, sGeo, sMat, gatePos[FAN0 + k]!, ground, 1, 0.2, camApprox, centre, (Math.random() - 0.5) * 0.8);
      armoury.add(w.mesh);
      return w;
    });

    /* ── build: the key ─────────────────────────────────────────────── */
    // a touch under life size, so the bow and its crimson gem stay in the close shot while it hovers
    const KEY_S = 0.8;
    const key = new THREE.Mesh(keyGeometry(), wMat);
    key.userData.clip = new THREE.Vector4(0, 1, 0, -100);
    key.userData.fx = new THREE.Vector4(0.6, 0, 1.2, 0);
    key.scale.setScalar(0.001);
    key.frustumCulled = false;
    key.position.set(ped.x, ped.y + 0.62, ped.z);
    fx.add(key);

    /* ── build: Enkidu, the Chains of Heaven ────────────────────────── */
    const chainA = CHAINS.map((ch) => new THREE.Vector3(gC.x + ch.a[0], gC.y + ch.a[1], gC.z + 0.03));
    const chainB = CHAINS.map((ch) => {
      const x = ped.x + ch.stake[0];
      const z = ped.z + ch.stake[1];
      return new THREE.Vector3(x, surfaceY(x, z) - 0.05, z);
    });
    const chains = new Chains(wMat, chainA, chainB);
    armoury.add(chains.links, chains.heads);

    /* ── build: Ea and the rupture ──────────────────────────────────── */
    const eaSpin = uniform(0);
    const eaCharge = uniform(0);
    const ea = new THREE.Mesh(eaGeometry(), eaMaterial(fx, GOLD, CRIMSON, HOT, eaSpin, eaCharge));
    ea.frustumCulled = false;
    ea.userData.clip = new THREE.Vector4(0, 0, 1, gC.z + 0.02);
    ea.scale.setScalar(EA_SCALE);
    const eaPivot = new THREE.Group();
    eaPivot.add(ea);
    // drawn out of the gate along a diagonal (so the draw reads from the front), blade still inside the treasury
    const eaOut = new THREE.Vector3(...EA_DRAW).normalize();
    eaPivot.position.copy(gC);
    eaPivot.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), eaOut.clone().negate());
    const eaDrawn = gC.clone().addScaledVector(eaOut, EA_LEN * EA_SCALE + 0.08);
    const eaRot0 = { x: eaPivot.rotation.x, y: eaPivot.rotation.y, z: eaPivot.rotation.z };
    eaPivot.visible = false;
    armoury.add(eaPivot);
    const eaState = { rate: 0 };
    const eaTip = new THREE.Vector3(gC.x + EA_UP[0], gC.y + EA_UP[1] + EA_LEN * EA_SCALE, gC.z + EA_UP[2]);
    const rupture = makeRupture(fx, CRIMSON, GOLD, HOT);
    rupture.group.position.copy(eaTip).y -= 0.08;
    armoury.add(rupture.group);

    /* ── per-frame: gates face the camera, weapons fly, Ea spins, the gold ghost follows the slab ── */
    let ghost: ReturnType<FxScope['ghost']> | null = null;
    const gN = new THREE.Vector3();
    const unUpdate = fx.onUpdate((dt) => {
      gates.update(fx.camera);
      for (const w of weapons) w.update(dt);
      for (const w of fan) w.update(dt);
      chains.update(dt, fx.camera);
      eaSpin.value += dt * eaState.rate;
      if (ghost) {
        const m = ghost.object;
        slab.group.updateWorldMatrix(true, false);
        slab.group.matrixWorld.decompose(m.position, m.quaternion, m.scale);
        gN.set(0, 0, 1).applyQuaternion(m.quaternion);
        m.position.addScaledVector(gN, (SLAB.D / 2 + 0.012) * m.scale.z);
      }
    });

    /* ── jolt planner (never overlap two jolts on one table slab) ───── */
    const joltFree = ctx.tableSlabs.map(() => -1);
    const joltNearest = (t: number, at: THREE.Vector3): void => {
      let best = -1;
      let bestD = 4.2;
      ctx.tableSlabs.forEach((s, i) => {
        const dd = s.group.position.distanceTo(at);
        if (dd < bestD && joltFree[i]! <= t) {
          best = i;
          bestD = dd;
        }
      });
      if (best < 0) return;
      joltFree[best] = t + 0.42;
      const s = ctx.tableSlabs[best]!;
      tl.call(() => fx.jolt(s.group, { height: 0.03 + Math.random() * 0.02, tilt: 0.04, duration: 0.32 }), [], t);
    };

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.7, key: 0.2, duration: 0.35 });
    c.caption(0.2, {
      speaker: 'Gilgamesh',
      line: 'Chi ti ha dato il permesso di guardarmi?',
      original: 'Who gave you permission to look upon me?',
      cps: 44,
      hold: 0.55,
    });

    /* S1 · Bab-ilu: the key of the treasury */
    c.shot(0, KEY_A, { to: KEY_B, hold: T_S2, ease: 'sine.inOut', roll: -0.04, rollTo: -0.015 });
    tl.call(() => {
      fx.key({ color: PALE, intensity: 0.55, angle: 0.14, duration: 0.25 });
      fx.pedestalGlow(GOLD, 0.35, 0.3);
      fx.sfx('rarity_rare', { volume: 0.32, rate: 0.72 });
      fx.burst({ count: 1, at: [ped.x, ped.y + 1.0, ped.z + 0.05], life: 0.3, size: 0.55, endScale: 0.2, color: HOT, shape: 'star', intensity: 4, spin: 3 });
      fx.burst({
        count: 26,
        at: [ped.x, ped.y + 1.0, ped.z],
        spread: 0.22,
        velocity: { dir: [0, -1, 0], cone: 0.9, speed: [0.2, 0.7] },
        life: [0.4, 0.7],
        size: [0.012, 0.024],
        color: [HOT, GOLD],
        shape: 'dot',
        intensity: 3,
      });
    }, [], T_KEY_IN);
    tl.to(key.scale, { x: KEY_S, y: KEY_S, z: KEY_S, duration: 0.12, ease: 'back.out(2)' }, T_KEY_IN);
    tl.fromTo(key.position, { y: ped.y + 0.55 }, { y: ped.y + 0.34, duration: T_KEY_PLUNGE - T_KEY_IN, ease: 'sine.inOut', immediateRender: false }, T_KEY_IN);
    // it turns slowly in the air, showing the crimson gem, then squares up over the keyhole
    tl.fromTo(key.rotation, { y: -1.1 }, { y: 0, duration: T_KEY_PLUNGE - T_KEY_IN, ease: 'power1.out', immediateRender: false }, T_KEY_IN);
    tl.to(key.position, { y: ped.y - 0.15, duration: T_KEY_HIT - T_KEY_PLUNGE, ease: 'power3.in' }, T_KEY_PLUNGE);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.6, rate: 0.9 });
      fx.burst({
        count: 22,
        at: [ped.x, ped.y + 0.02, ped.z],
        ring: { radius: [0.04, 0.09], axis: 'y' },
        velocity: { radial: [1.2, 2.6], dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
        life: [0.2, 0.4],
        size: [0.015, 0.03],
        color: [HOT, GOLD],
        drag: 3,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      fx.shockwave([ped.x, ped.y + 0.012, ped.z], { color: GOLD, radius: 0.6, duration: 0.3, facing: 'y', intensity: 2.6, thickness: 0.14 });
      fx.light([ped.x, ped.y + 0.35, ped.z + 0.4], { color: GOLD, intensity: 5, duration: 0.25 });
    }, [], T_KEY_HIT);
    // the quarter turn: the lock gives
    tl.to(key.rotation, { y: Math.PI / 2, duration: 0.11, ease: 'back.out(2.4)' }, T_KEY_TURN);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.55, rate: 0.55 });
      fx.sfx('vfx_mech', { volume: 0.4, rate: 1.3, delay: 0.03 });
      fx.pedestalGlow(GOLD, 2.2, 0.08);
      fx.shockwave([ped.x, ped.y + 0.012, ped.z], { color: GOLD, radius: 1.25, duration: 0.4, facing: 'y', intensity: 2.6, thickness: 0.05 });
      fx.shockwave([ped.x, ped.y + 0.014, ped.z], { color: HOT, radius: 0.85, duration: 0.32, facing: 'y', intensity: 2.4, thickness: 0.04, delay: 0.05 });
      fx.burst({
        count: 30,
        at: [ped.x, ped.y + 0.02, ped.z],
        ring: { radius: [0.1, 0.16], axis: 'y' },
        velocity: { radial: [2.2, 3.4] },
        life: [0.22, 0.34],
        size: [0.012, 0.022],
        color: [HOT, GOLD],
        drag: 2,
        shape: 'dot',
        intensity: 3,
      });
      fx.shake(0.06);
    }, [], T_KEY_TURN + 0.05);

    // UNLOCK: a thread of gold rips upward out of the keyhole, the key melts into light
    tl.call(() => {
      fx.sfx(SIG, { volume: 1 });
      fx.pedestalKick(16, 1.4);
      fx.pedestalGlow(GOLD, 4, 0.12);
      fx.light([ped.x, ped.y + 0.5, ped.z + 0.3], { color: GOLD, intensity: 14, duration: 0.35 });
      fx.flash(GOLD, 0.07, 0.1);
      fx.shake(0.12);
      fx.beam([ped.x, ped.y + 0.1, ped.z], gC, { color: GOLD, width: 0.05, duration: 0.42, intensity: 4.5, attack: 0.04 });
      fx.burst({
        count: 34,
        at: [ped.x, ped.y + 0.5, ped.z],
        spread: 0.16,
        velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.2, 3.6] },
        life: [0.3, 0.6],
        size: [0.015, 0.035],
        color: [HOT, GOLD],
        drag: 2,
        shape: 'spark',
        stretch: 0.04,
        intensity: 3,
      });
      fx.post('saturation', 1.08, 0.35);
    }, [], T_UNLOCK);
    tl.to(key.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.1, ease: 'power2.in' }, T_UNLOCK + 0.02);
    tl.call(() => fx.remove(key), [], T_UNLOCK + 0.14);

    /* S2 · the King, on high */
    c.shot(T_S2, KING_A, { to: KING_B, hold: T_S3 - T_S2 + 0.05, ease: 'sine.out', roll: 0.05, rollTo: 0.01 });
    tl.call(() => {
      fx.haze(GOLD, 0.55, 1.0);
      fx.key({ intensity: 0.15, duration: 0.2 });
      fx.sfx('vfx_aura', { volume: 0.5, rate: 0.78 });
      fx.light([KING_AT[0], KING_AT[1] - 1.2, KING_AT[2] + 1.6], { color: GOLD, intensity: 10, attack: 0.3, duration: 0.9, distance: 9 });
      // golden spirit-particles condensing into the King
      fx.stream({
        rate: 240,
        duration: 0.5,
        count: 0,
        at: [KING_AT[0], KING_AT[1] + 0.4, KING_AT[2] + 0.2],
        spread: [1.5, 2.0, 0.25],
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.1, 0.4] },
        life: [0.4, 0.75],
        size: [0.02, 0.045],
        color: [HOT, GOLD, PALE],
        drag: 1.2,
        shape: 'dot',
        intensity: 2.6,
      });
    }, [], T_KING);
    tl.set(king.mesh, { visible: true }, T_KING);
    tl.fromTo(king.reveal, { value: 0 }, { value: 1, duration: 0.62, ease: 'power2.out', immediateRender: false }, T_KING);
    tl.fromTo(king.mesh.position, { y: KING_AT[1] - 0.25 }, { y: KING_AT[1] + 0.12, duration: 1.6, ease: 'sine.out', immediateRender: false }, T_KING);
    // the red eyes ignite
    tl.to(king.eyes, { value: 1.25, duration: 0.07, ease: 'power2.out' }, T_EYES);
    tl.to(king.eyes, { value: 0.55, duration: 0.35, ease: 'power2.inOut' }, T_EYES + 0.1);
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.26, rate: 1.55 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.6 });
    }, [], T_EYES);

    // the room's gold: light from the gates spills on the table in short re-triggered swells
    const roomGlow: readonly [number, number, number][] = [
      [T_S3 + 0.03, 13, 0.18],
      [2.1, 9, 0.06],
      [2.55, 9, 0.06],
    ];
    for (const [t, peak, attack] of roomGlow)
      tl.call(() => fx.light([R.x, R.y + 1.5, R.z - 1.3], { color: GOLD, intensity: peak, attack, duration: 0.45, distance: 12, ease: 'sine.in' }), [], t);

    // gates bloom: each one tears open like a disturbed pool of liquid gold
    GATES.forEach((g, i) => {
      const st = gates.st[i]!;
      const at = gatePos[i]!;
      const major = i === C || i === T;
      tl.call(() => {
        fx.burst({
          count: major ? 36 : 16,
          at,
          ring: { radius: g.r * 0.5, axis: 'z' },
          velocity: { radial: [1.4, 3.2] },
          life: [0.25, 0.45],
          size: [0.015, 0.032],
          color: [HOT, GOLD],
          drag: 3,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
        if (major) fx.shockwave(at, { color: GOLD, radius: g.r * (i === C ? 2.6 : 3.2), duration: 0.45, facing: 'camera', intensity: 2.8, thickness: 0.06 });
        if (i === T) {
          fx.sfx(SIG, { volume: 0.5, rate: 0.78 });
          fx.haze(GOLD, 0.3, 1);
        }
      }, [], g.open);
      tl.fromTo(st, { s: 0, i: 3.2, f: 1.4 }, { s: g.r, duration: major ? 0.32 : 0.26, ease: 'back.out(2.2)', immediateRender: false }, g.open);
      tl.to(st, { i: 1.3, f: 0, duration: 0.4, ease: 'power2.out' }, g.open + 0.05);
      tl.fromTo(st, { rip: 0.02, warp: 1 }, { rip: 1, warp: 0, duration: major ? 0.55 : 0.42, ease: 'power2.out', immediateRender: false }, g.open);
    });
    tl.call(() => fx.sfx(SIG, { volume: 0.35, rate: 1.15 }), [], GATES[FAN0]!.open);

    // the fan's blades poke out at the mongrels below, and stay aimed
    fan.forEach((w, k) => {
      const tE = GATES[FAN0 + k]!.open + 0.07;
      tl.set(w.mesh, { visible: true }, tE);
      tl.set(w.fxv, { y: 1, z: 0.85 }, tE);
      tl.fromTo(w.st, { u: 0 }, { u: w.len * 0.42, duration: 0.3, ease: 'power2.out', immediateRender: false }, tE);
    });

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* S3 · 王の財宝 — the whole wall of gates */
    c.shot(T_S3, GATES_A, { to: GATES_B, hold: T_S4 - T_S3 + 0.05, ease: 'sine.inOut', roll: 0.035, rollTo: -0.01 });
    tl.call(() => {
      fx.sfx(SIG, { volume: 0.6, rate: 0.9 });
      fx.sfx('mythic_sword_draw', { volume: 0.5, rate: 1.05, delay: 0.12 });
      fx.haze(GOLD, 0.4, 1.0);
    }, [], T_S3 + 0.02);
    tl.to(king.eyes, { value: 0.2, duration: 0.4 }, T_S3 + 0.3);
    tl.to(king.opacity, { value: 0.82, duration: 0.3 }, T_S3);
    tl.to(king.reveal, { value: 0, duration: 0.4, ease: 'power2.in' }, 2.06);
    tl.set(king.mesh, { visible: false }, 2.48);

    // fighting-game cut-in: the King's red eyes and sneer
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.135,
      from: 'right',
      y: 0.31,
      height: 0.23,
      slant: -5,
      label: '王の財宝',
      labelFont: 'cjk',
      sublabel: 'gate of babylon · porta del tesoro',
      colorA: '#1A0605',
      colorB: GOLD,
      in: 0.11,
      hold: 0.46,
      out: 0.12,
      seed: 7,
    });
    {
      const glows = [IMG_EYE_L, IMG_EYE_R].map(([ex, ey]) => {
        const p = band.toWindow(ex, ey);
        const w = band.geom.imgW * 0.055;
        const h = band.geom.imgH * 0.022;
        return el(
          'div',
          {
            position: 'absolute',
            left: `${p.x - w / 2}px`,
            top: `${p.y - h / 2}px`,
            width: `${w}px`,
            height: `${h}px`,
            borderRadius: '50%',
            background: `radial-gradient(ellipse at center, #FFF4E0 0%, #FF8A6A 20%, ${CRIMSON}D0 48%, ${CRIMSON}00 74%)`,
            mixBlendMode: 'screen',
            opacity: '0',
          },
          band.art,
        );
      });
      tl.to(glows, { opacity: 1, duration: 0.06, ease: 'power2.out' }, T_CUTIN + 0.16);
      tl.to(glows, { opacity: 0.55, duration: 0.3, ease: 'power1.inOut' }, T_CUTIN + 0.26);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.4, rate: 1.3 });
      fx.sfx('mythic_charge', { volume: 0.32, rate: 1.15 });
    }, [], T_CUTIN);
    c.caption(2.02, {
      speaker: 'Gilgamesh',
      line: 'Impara a stare al tuo posto, bastardo.',
      original: '身の程を弁えろ、雑種',
      cps: 46,
      hold: 0.6,
    });

    /* S4 · the hail of steel */
    c.shot(T_S4, HAIL_A, { to: HAIL_B, hold: T_S4B - T_S4 + 0.1, ease: 'sine.inOut', roll: -0.04, rollTo: 0.02 });
    // S4b · the great blade: cut on its twitch, it falls at the lens in slow motion
    c.shot(T_S4B, BLADE_A, { to: BLADE_B, hold: T_S5 - T_S4B + 0.1, ease: 'sine.out', roll: 0.07, rollTo: 0.03 });
    c.focusLines(T_RAMP + 0.02, { color: '#FFE2A0', inner: 0.4, density: 0.9, opacity: 0.4, in: 0.04, hold: 0.2, out: 0.1 });
    c.stamp(2.5, { text: 'フハハハハ!', font: 'cjk', x: 0.78, y: 0.25, size: 0.075, rotate: -7, color: '#F4D27A', enter: 'pop', hold: 0.38, out: 0.14 });

    let reloads = 0;
    VOLLEY.forEach((v, i) => {
      const w = weapons[i]!;
      const big = i === BIG;
      const gate = GATES[v.gate]!;
      const firstOfGate = VOLLEY.findIndex((o) => o.gate === v.gate) === i;
      const tE = big ? 2.72 : firstOfGate ? gate.open + 0.06 : v.launch - 0.27 - 0.02 * reloads++;
      const twitch = big ? 0.1 : 0.06;
      const eDur = Math.min(big ? 0.42 : 0.28, v.launch - twitch - 0.012 - tE);
      const uPoised = w.len * 0.5;
      const flight = THREE.MathUtils.clamp((w.uEnd - uPoised) / 24, 0.085, 0.15);
      const tHit = v.launch + flight;
      const gst = gates.st[v.gate]!;
      const tip = new THREE.Vector3().copy(w.P).addScaledVector(w.d, uPoised);

      // emerge, tip first, with a hot collar where the metal crosses the gate
      tl.set(w.mesh, { visible: true }, tE);
      tl.set(w.fxv, { y: 1, z: big ? 1.1 : 0.9 }, tE);
      tl.fromTo(w.st, { u: 0 }, { u: uPoised, duration: eDur, ease: big ? 'sine.out' : 'power2.out', immediateRender: false }, tE);
      tl.call(() => {
        fx.burst({ count: 1, at: tip, life: big ? 0.34 : 0.22, size: big ? 0.7 : 0.34, endScale: 0.1, color: HOT, shape: 'star', intensity: 4, spin: 3 });
        if (big) fx.sfx('mythic_sword_draw', { volume: 0.55, rate: 0.82 });
      }, [], tE + eDur * 0.75);
      // twitch back, then fire
      tl.to(w.st, { u: uPoised - (big ? 0.16 : 0.06), duration: twitch, ease: 'power1.out' }, v.launch - twitch);
      tl.set(w.st, { flying: 1 }, v.launch);
      tl.to(w.st, { u: w.uEnd, duration: flight, ease: 'power2.in' }, v.launch);
      tl.to(gst, { f: big ? 2 : 1.2, duration: 0.03 }, v.launch);
      tl.to(gst, { f: 0, duration: 0.25, ease: 'power2.out' }, v.launch + 0.03);
      tl.fromTo(gst, { rip: 0.12, warp: big ? 1 : 0.6 }, { rip: 1, warp: 0, duration: 0.32, ease: 'power2.out', immediateRender: false }, v.launch);
      tl.call(() => {
        fx.burst({
          count: big ? 30 : 12,
          at: w.P,
          ring: { radius: gate.r * 0.6, axis: 'z' },
          velocity: { radial: [0.8, 2.2] },
          life: [0.2, 0.35],
          size: [0.012, 0.026],
          color: [HOT, GOLD],
          drag: 3,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
        if (big) fx.sfx('card_whoosh', { volume: 0.5, rate: 0.7 });
      }, [], v.launch);

      // impact
      tl.set(w.st, { flying: 0 }, tHit);
      tl.set(w.fxv, { x: big ? 0.5 : 1, y: 0 }, tHit);
      tl.to(w.fxv, { x: 0, duration: big ? 0.6 : 0.5, ease: 'power2.out' }, tHit + 0.02);
      tl.set(w.st, { q: big ? 0.05 : 0.08 }, tHit);
      tl.to(w.st, { q: 0, duration: big ? 0.7 : 0.5, ease: 'power2.out' }, tHit + 0.01);
      tl.call(() => {
        const g = w.ground;
        const sy = w.surf;
        const y0 = sy + 0.03;
        const bx = w.d.x * 0.7;
        const bz = w.d.z * 0.7;
        const sp = big ? 1 : 0;
        // sparks thrown back off the stone
        fx.burst({
          count: big ? 150 : 34,
          at: [g.x, y0, g.z],
          spread: 0.05,
          velocity: { dir: [bx, -w.d.y, bz], cone: big ? 1.1 : 0.85, speed: big ? [4, 11] : [2.4, 6.4] },
          life: [0.25, big ? 0.8 : 0.55],
          size: [0.03, 0.06],
          color: [HOT, GOLD, '#FFFFFF'],
          gravity: 6,
          drag: 1.6,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3.2,
        });
        fx.burst({ count: 1, at: [g.x, sy + 0.1, g.z], life: big ? 0.24 : 0.16, size: big ? 1.3 : 0.55, endScale: 0.3, color: HOT, shape: 'star', intensity: 4, spin: 2 });
        // a camera-facing flare ring, so the hit reads from afar
        fx.burst({ count: 1, at: [g.x, sy + 0.2, g.z], life: big ? 0.26 : 0.17, size: big ? 0.7 : 0.36, endScale: 4, color: GOLD, shape: 'ring', intensity: 2.6 });
        // the gold ripple on the stone
        fx.shockwave([g.x, sy + 0.006, g.z], {
          color: GOLD,
          radius: big ? 2.7 : 0.95,
          duration: big ? 0.6 : 0.36,
          facing: 'y',
          intensity: big ? 3.4 : 2.8,
          thickness: big ? 0.08 : 0.15,
        });
        // glowing chips (read on dark basalt) + stone chips (read on travertine)
        fx.burst({
          count: big ? 16 : 6,
          at: [g.x, y0, g.z],
          spread: 0.06,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: big ? [2.4, 6] : [1.6, 3.6] },
          life: [0.35, 0.7],
          size: [0.025, 0.05],
          color: [HOT, GOLD],
          gravity: 9,
          drag: 0.8,
          shape: 'shard',
          spin: [-16, 16],
          hot: 0.6,
          intensity: 2.4,
        });
        fx.burst({
          count: big ? 30 : 9,
          at: [g.x, y0, g.z],
          spread: 0.08,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: big ? [2, 5.5] : [1.2, 3.2] },
          life: [0.45, 0.85],
          size: [0.03, 0.075],
          color: CHIPS,
          gravity: 9,
          drag: 1,
          shape: 'shard',
          spin: [-14, 14],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: big ? 10 : 3,
          at: [g.x, sy + 0.06, g.z],
          spread: 0.12 + sp * 0.3,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.3, 0.9] },
          life: [0.6, 1.0],
          size: big ? [0.4, 0.7] : [0.24, 0.42],
          endScale: 2.4,
          color: DUST,
          gravity: -0.4,
          drag: 2.5,
          shape: 'smoke',
          spin: [-1, 1],
          blend: 'alpha',
          intensity: 0.5,
        });
        fx.burst({
          count: big ? 24 : 6,
          at: [g.x, sy + 0.06, g.z],
          spread: 0.1 + sp * 0.4,
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.6, 1.8] },
          life: [0.5, 1.0],
          size: [0.02, 0.038],
          color: EMBERS,
          gravity: -0.8,
          drag: 1.5,
          shape: 'ember',
          intensity: 2.6,
        });
        if (big) {
          fx.crack([g.x, sy + 0.006, g.z], { color: mixHex(CRIMSON, GOLD, 0.35), radius: 1.3, duration: 1.0, intensity: 4.5, scale: 2.6 });
          fx.shockwave([g.x, 0.9, g.z], { color: CRIMSON, radius: 2.1, duration: 0.45, facing: 'camera', intensity: 2.4, thickness: 0.05 });
          fx.shockwave([g.x, 0.5, g.z + 0.4], { color: GOLD, radius: 3.2, duration: 0.38, facing: 'camera', intensity: 2.6, thickness: 0.035 });
          // a fountain of molten gold thrown towards the throne
          fx.burst({
            count: 46,
            at: [g.x, sy + 0.25, g.z],
            spread: [0.3, 0.1, 0.1],
            velocity: { dir: [-0.35, 1, 0.3], cone: 0.42, speed: [5, 10] },
            life: [0.35, 0.7],
            size: [0.03, 0.06],
            color: [HOT, GOLD, '#FFFFFF'],
            gravity: 10,
            drag: 1.2,
            shape: 'spark',
            stretch: 0.07,
            hot: 1,
            intensity: 3.4,
          });
          fx.light([g.x - 0.3, 0.7, g.z + 0.6], { color: GOLD, intensity: 24, duration: 0.4 });
          fx.flash(PALE, 0.12, 0.08);
          fx.shake(0.5);
          fx.fov(5);
          fx.hitStop(0.08, 0.05);
          fx.haze(GOLD, 0.3, 1.0);
          fx.pedestalKick(10, 1);
          fx.post('chroma', 0.003, 0.03, 'none');
          fx.sfx('mythic_explosion', { volume: 0.85 });
          fx.sfx('clash_crack', { volume: 0.4, rate: 0.8, delay: 0.05 });
          // the crown shivers with the shock
          for (let k = 0; k < BIG; k++) {
            const o = weapons[k]!;
            o.st.q = Math.max(o.st.q, 0.045);
            fx.tween(o.st, { q: 0, duration: 0.55, ease: 'power2.out', delay: 0.02 });
          }
        } else {
          fx.shake(0.055);
          fx.fov(0.5);
          if (i % 3 === 0) fx.light([g.x, 0.5, g.z + 0.3], { color: GOLD, intensity: 10, duration: 0.18 });
        }
      }, [], tHit);
      if (big) {
        tl.call(() => fx.post('chroma', 0, 0.15), [], tHit + 0.05);
        // …and so does the whole wall of gates
        gates.st.forEach((gs, k) => {
          if (k === T) return;
          tl.to(gs, { f: 1.1, warp: 0.8, duration: 0.04 }, tHit + 0.01 + k * 0.006);
          tl.to(gs, { f: 0, warp: 0, duration: 0.35, ease: 'power2.out' }, tHit + 0.05 + k * 0.006);
        });
        ctx.tableSlabs.forEach((s, k) => {
          if (joltFree[k]! > tHit) return;
          joltFree[k] = tHit + 0.7;
          const dd = s.group.position.distanceTo(w.ground);
          tl.call(() => fx.jolt(s.group, { height: 0.1 + Math.random() * 0.05, tilt: 0.08, duration: 0.5, delay: dd * 0.025 }), [], tHit);
        });
      } else joltNearest(tHit, w.ground);
    });
    // a couple of voices for the hail of steel
    tl.call(() => fx.sfx('vfx_impact', { volume: 0.6, rate: 1.05 }), [], 2.2);
    tl.call(() => fx.sfx('vfx_impact', { volume: 0.5, rate: 1.22, pan: -0.25 }), [], 2.48);
    tl.call(() => fx.sfx('vfx_impact', { volume: 0.5, rate: 0.95, pan: 0.2 }), [], 2.72);
    // the great blade drops in slow motion
    c.ramp(T_RAMP, 0.25, { in: 0.05, hold: 0.42, out: 0.3 });

    /* S5 · Enkidu, Ea, ENUMA ELISH */
    const cst = gates.st[C]!;
    c.shot(T_S5, EA_A, { to: EA_A, hold: 0.2, roll: -0.06, rollTo: -0.05 });
    c.move(3.9, EA_B, 0.42, 'power2.inOut');
    c.roll(3.9, 0.025, 0.45, 'sine.inOut');
    c.caption(3.68, {
      speaker: 'Gilgamesh',
      line: 'Muori, e inchinati! Enuma Elish!',
      original: '死して拝せよ！『エヌマ・エリシュ』！',
      cps: 48,
      hold: 0.36,
    });
    tl.call(() => {
      fx.ambience(0.04, 0.3);
      fx.key({ color: mixHex(CRIMSON, GOLD, 0.4), intensity: 0.5, angle: 0.24, duration: 0.3 });
      fx.edgeGlow(CRIMSON, 0.2, 0.3);
    }, [], T_S5);

    // the lesser gates fold shut, outermost first, as the King reaches for Ea (the fan's blades slide back in just before)
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 0.62 }), [], T_FOLD);
    const closeOrder = [19, 18, 16, 17, 14, 15, 12, 13, T, 10, 9, 8, 11, 4, 5, 6, 7, 2, 3];
    closeOrder.forEach((gi, n) => {
      const st = gates.st[gi]!;
      const tc = T_FOLD + n * 0.012;
      const g = GATES[gi]!;
      if (gi >= FAN0) {
        const w = fan[gi - FAN0]!;
        tl.to(w.st, { u: 0, duration: 0.1, ease: 'power2.in' }, tc - 0.06);
      }
      tl.to(st, { f: 0.8, i: 1.8, warp: 0.6, duration: 0.05 }, tc);
      tl.to(st, { s: 0, duration: 0.14, ease: 'power2.in' }, tc + 0.03);
      tl.call(() => {
        fx.burst({
          count: 12,
          at: gatePos[gi]!,
          ring: { radius: g.r, axis: 'z' },
          velocity: { radial: [-3, -2] },
          life: [0.16, 0.24],
          size: [0.012, 0.024],
          color: [HOT, GOLD],
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
      }, [], tc + 0.03);
      tl.call(() => {
        fx.burst({ count: 1, at: gatePos[gi]!, life: 0.14, size: 0.26, endScale: 0.1, color: HOT, shape: 'star', intensity: 3.2, spin: 4 });
      }, [], tc + 0.17);
    });
    // ENKIDU: the Chains of Heaven stake out the King's dais
    const tBite = T_CHAIN + CHAIN_FLIGHT;
    tl.set(chains.fxv, { x: 1, z: 1.1 }, T_CHAIN);
    tl.fromTo(chains.st, { ext: 0 }, { ext: 1, duration: CHAIN_FLIGHT, ease: 'power1.in', immediateRender: false }, T_CHAIN);
    tl.fromTo(cst, { rip: 0.1, warp: 0.7 }, { rip: 1, warp: 0, duration: 0.11, ease: 'power2.out', immediateRender: false }, T_CHAIN);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.5, rate: 1.35 });
      for (const a of chainA) fx.burst({ count: 1, at: a, life: 0.16, size: 0.3, endScale: 0.1, color: HOT, shape: 'star', intensity: 3.6, spin: 4 });
    }, [], T_CHAIN);
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.42, rate: 1.3 });
      fx.shake(0.1);
      fx.light([ped.x, 0.5, ped.z + 0.4], { color: GOLD, intensity: 9, duration: 0.25 });
      for (const b of chainB) {
        const sy = surfaceY(b.x, b.z);
        fx.shockwave([b.x, sy + 0.006, b.z], { color: GOLD, radius: 0.6, duration: 0.32, facing: 'y', intensity: 2.8, thickness: 0.14 });
        fx.burst({
          count: 16,
          at: [b.x, sy + 0.03, b.z],
          spread: 0.04,
          velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1.6, 4] },
          life: [0.2, 0.4],
          size: [0.02, 0.04],
          color: [HOT, GOLD],
          gravity: 6,
          drag: 1.8,
          shape: 'spark',
          stretch: 0.05,
          hot: 1,
          intensity: 3,
        });
        fx.burst({
          count: 5,
          at: [b.x, sy + 0.03, b.z],
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1, 2.6] },
          life: [0.35, 0.6],
          size: [0.025, 0.05],
          color: CHIPS,
          gravity: 9,
          drag: 1,
          shape: 'shard',
          spin: [-14, 14],
          blend: 'alpha',
          intensity: 1,
        });
      }
    }, [], tBite);
    tl.set(chains.st, { amp: 0.07 }, tBite);
    tl.to(chains.st, { amp: 0, duration: 0.4, ease: 'power2.out' }, tBite + 0.01);
    tl.to(chains.fxv, { x: 0.12, duration: 0.3, ease: 'power2.out' }, tBite);

    // EA: the King's gate winds into the crimson spiral and the Sword of Rupture is drawn out of it, hilt first
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.6 });
      fx.sfx('mythic_drill', { volume: 0.45, rate: 0.7 });
      fx.post('exposure', 0.74, 0.4);
      fx.shockwave(gC, { color: CRIMSON, radius: 2.4, duration: 0.45, facing: 'camera', intensity: 2.4, thickness: 0.05 });
      fx.light(gC, { color: CRIMSON, intensity: 12, attack: 0.15, duration: 0.6, distance: 9 });
      // the crimson wind of Enuma Elish is drawn into the eye
      fx.stream({
        rate: 160,
        duration: 0.6,
        count: 0,
        at: gC,
        ring: { radius: [0.85, 1.3], axis: 'z' },
        velocity: { radial: [-2.4, -1.5], swirl: [2.6, 4] },
        life: [0.26, 0.4],
        size: [0.014, 0.03],
        color: [CRIMSON, RED_HOT, GOLD],
        drag: 1.4,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_EA);
    tl.to(cst, { s: 0.95, i: 1.5, f: 0.9, duration: 0.28, ease: 'back.out(1.4)' }, T_EA);
    tl.fromTo(cst, { ea: 0 }, { ea: 1, duration: 0.22, ease: 'power2.out', immediateRender: false }, T_EA);
    tl.fromTo(cst, { rip: 0.02, warp: 0.8 }, { rip: 1, warp: 0, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_EA);
    tl.to(cst, { f: 0.2, duration: 0.4, ease: 'power2.out' }, T_EA + 0.3);
    tl.set(eaPivot, { visible: true }, T_EA + 0.02);
    tl.fromTo(eaPivot.rotation, eaRot0, { ...eaRot0, duration: 0.001, immediateRender: false }, T_EA + 0.02);
    tl.to(eaPivot.position, { x: eaDrawn.x, y: eaDrawn.y, z: eaDrawn.z, duration: T_EA_RAISE - T_EA - 0.02, ease: 'power2.out' }, T_EA + 0.02);
    tl.call(() => {
      (ea.userData.clip as THREE.Vector4).set(0, 1, 0, -100);
      fx.sfx('mythic_sword_draw', { volume: 0.6, rate: 0.7 });
      fx.burst({ count: 1, at: [gC.x, gC.y, gC.z + 0.3], life: 0.2, size: 0.6, endScale: 0.2, color: HOT, shape: 'star', intensity: 4, spin: 3 });
    }, [], T_EA_RAISE);
    tl.to(eaPivot.position, { x: gC.x + EA_UP[0], y: gC.y + EA_UP[1], z: gC.z + EA_UP[2], duration: 0.16, ease: 'power2.out' }, T_EA_RAISE);
    tl.to(eaPivot.rotation, { x: 0, y: 0, z: 0, duration: 0.17, ease: 'back.out(1.5)' }, T_EA_RAISE);
    // the three drums spin up, the glyph-lines ignite
    tl.fromTo(eaState, { rate: 0 }, { rate: 2.6, duration: 0.36, ease: 'power2.in', immediateRender: false }, T_EA + 0.05);
    tl.fromTo(eaCharge, { value: 0 }, { value: 1.4, duration: 0.36, ease: 'power2.in', immediateRender: false }, T_EA + 0.05);
    tl.call(() => {
      fx.stream({
        rate: 140,
        duration: 0.5,
        count: 0,
        at: [eaTip.x, eaTip.y - 0.6, eaTip.z],
        ring: { radius: [0.5, 0.8], axis: 'y' },
        velocity: { radial: [-1.2, -0.6], swirl: [4, 6], dir: [0, 1, 0], speed: [0.8, 1.8] },
        life: [0.25, 0.4],
        size: [0.014, 0.028],
        color: [CRIMSON, RED_HOT, '#FFFFFF'],
        drag: 1,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      fx.key({ color: CRIMSON, intensity: 0.7, angle: 0.3, duration: 0.25 });
      fx.haze(CRIMSON, 0.6, 0.8);
    }, [], T_EA_RAISE + 0.05);

    // ENUMA ELISH — the rupture tears heaven open
    c.stamp(T_ENUMA + 0.02, { text: 'エヌマ・エリシュ', font: 'cjk', x: 0.27, y: 0.38, size: 0.085, rotate: -6, color: '#FF6A5A', enter: 'slam', hold: 0.2, out: 0.1 });
    c.flare(T_ENUMA, eaTip, { color: '#FFB08A', width: 9, height: 0.7, in: 0.04, out: 0.45, peak: 0.9 });
    tl.set(rupture.group, { visible: true }, T_ENUMA);
    tl.fromTo(rupture.amp, { value: 0 }, { value: 1, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_ENUMA);
    tl.fromTo(rupture.grow, { value: 0.02 }, { value: 1, duration: 0.2, ease: 'power3.out', immediateRender: false }, T_ENUMA);
    tl.call(() => {
      fx.sfx('mythic_laser', { volume: 0.55, rate: 0.68 });
      fx.sfx('mythic_rumble', { volume: 0.6 });
      fx.flash(mixHex(CRIMSON, '#FFE0D0', 0.5), 0.2, 0.14);
      fx.shake(0.32);
      fx.fov(3);
      fx.shock(eaTip, { strength: 0.04, duration: 0.4, radius: 1.2 });
      fx.shockwave(eaTip, { color: CRIMSON, radius: 2.6, duration: 0.4, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.shockwave([eaTip.x, eaTip.y + 1.2, eaTip.z], { color: GOLD, radius: 1.8, duration: 0.32, facing: 'y', intensity: 2.6, thickness: 0.05, delay: 0.04 });
      fx.light([eaTip.x, eaTip.y + 0.5, eaTip.z + 0.4], { color: RED_HOT, intensity: 26, duration: 0.45, distance: 10 });
      fx.burst({
        count: 90,
        at: eaTip,
        ring: { radius: [0.1, 0.3], axis: 'y' },
        velocity: { radial: [3, 7], dir: [0, 1, 0], cone: 0.4, speed: [1, 4] },
        life: [0.25, 0.5],
        size: [0.02, 0.045],
        color: [CRIMSON, RED_HOT, GOLD, '#FFFFFF'],
        drag: 2,
        shape: 'spark',
        stretch: 0.06,
        intensity: 3.4,
      });
      // the crimson storm climbing the rupture
      fx.stream({
        rate: 220,
        duration: 0.35,
        count: 0,
        at: [eaTip.x, eaTip.y + 0.4, eaTip.z],
        ring: { radius: [0.15, 0.5], axis: 'y' },
        velocity: { radial: [0.4, 1.2], swirl: [5, 8], dir: [0, 1, 0], speed: [4, 8] },
        life: [0.3, 0.55],
        size: [0.02, 0.04],
        color: [CRIMSON, RED_HOT, GOLD],
        drag: 0.6,
        shape: 'spark',
        stretch: 0.06,
        intensity: 3.2,
      });
      for (const s of ctx.tableSlabs) {
        const dd = s.group.position.distanceTo(ped);
        fx.jolt(s.group, { height: 0.06, tilt: 0.05, duration: 0.4, delay: dd * 0.02 });
      }
    }, [], T_ENUMA);
    // crash pull-back: the rupture tears heaven open above the King's gate
    c.move(T_ENUMA + 0.01, ENUMA_WIDE, 0.3, 'expo.out');
    c.roll(T_ENUMA + 0.01, -0.03, 0.3, 'power2.out');
    tl.to(rupture.amp, { value: 0.55, duration: 0.2, ease: 'power1.out' }, T_ENUMA + 0.08);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */
    c.shot(T_S6, HERO_A, { to: HERO_B, hold: T_HERO - T_S6 + 0.1, ease: 'power2.out', roll: 0.05, rollTo: 0 });
    c.move(T_HERO + 0.15, PRESENT, T_SETTLE - T_HERO - 0.12, 'power2.inOut');
    tl.call(() => {
      fx.edgeGlow(GOLD, 0.05, 0.3);
      fx.ambience(0.12, 0.3);
      fx.key({ color: PALE, intensity: 0.9, angle: 0.24, duration: 0.3 });
      fx.post('exposure', 0.78, 0.3);
    }, [], T_S6);
    // the rupture dies out, Ea goes back to the treasury in a burst of gold
    tl.to(rupture.amp, { value: 0, duration: 0.28, ease: 'power2.in' }, T_S6);
    tl.set(rupture.group, { visible: false }, T_S6 + 0.3);
    tl.to(eaState, { rate: 0, duration: 0.15 }, T_S6);
    tl.to(eaCharge, { value: 0, duration: 0.15 }, T_S6);
    tl.call(() => {
      fx.burst({
        count: 60,
        at: [eaTip.x, eaTip.y - (EA_LEN * EA_SCALE) / 2, eaTip.z],
        spread: [0.08, 0.7, 0.08],
        velocity: { dir: [0, 1, 0], cone: 1.5, speed: [0.3, 1.2] },
        life: [0.35, 0.6],
        size: [0.018, 0.036],
        color: [HOT, GOLD, PALE],
        drag: 1.5,
        shape: 'dot',
        intensity: 3,
      });
    }, [], T_S6);
    tl.to(ea.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.12, ease: 'power2.in' }, T_S6);
    tl.set(eaPivot, { visible: false }, T_S6 + 0.13);

    // the chains tear out of the stone and reel back into the King's gate
    tl.call(() => {
      fx.sfx('ui_swap', { volume: 0.4, rate: 0.82 });
      for (const b of chainB) {
        const sy = surfaceY(b.x, b.z);
        fx.burst({
          count: 8,
          at: [b.x, sy + 0.03, b.z],
          spread: 0.04,
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1, 2.4] },
          life: [0.18, 0.32],
          size: [0.016, 0.03],
          color: [HOT, GOLD],
          drag: 2,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
        fx.burst({
          count: 2,
          at: [b.x, sy + 0.05, b.z],
          spread: 0.06,
          velocity: { dir: [0, 1, 0], cone: 1, speed: [0.2, 0.6] },
          life: [0.45, 0.7],
          size: [0.18, 0.3],
          endScale: 2,
          color: DUST,
          gravity: -0.4,
          drag: 2.5,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.45,
        });
      }
    }, [], T_UNCHAIN);
    tl.set(chains.fxv, { x: 0.7 }, T_UNCHAIN);
    tl.fromTo(chains.st, { whip: 0.16 }, { whip: 0, duration: 0.12, ease: 'power1.out', immediateRender: false }, T_UNCHAIN);
    tl.to(chains.st, { ext: 0, duration: 0.11, ease: 'power2.in' }, T_UNCHAIN + 0.01);
    // the King's gate calms back to gold to deliver him
    tl.to(cst, { ea: 0, duration: 0.2, ease: 'power2.out' }, T_S6);

    // the King descends out of his gate
    reveal(ctx, tl, T_DESCEND);
    enterFrom(ctx, tl, T_DESCEND, {
      offset: [GATES[C]!.off[0], GATES[C]!.off[1], GATES[C]!.off[2]],
      rot: [0.28, 0, 0],
      scale: 0.66,
      duration: T_LAND - T_DESCEND,
      ease: 'power2.inOut',
    });
    tl.call(() => {
      ghost = fx.ghost(slab, { color: mixHex(GOLD, HOT, 0.25), opacity: 0.95, intensity: 1.9, portrait: 0.9 });
      fx.tween(ghost.opacity, { value: 0, duration: 0.4, delay: 0.02, ease: 'power1.in' });
      fx.stream({
        rate: 110,
        duration: 0.4,
        count: 0,
        at: gC,
        spread: [0.9, 0.25, 0.4],
        velocity: { dir: [0, -1, 0], cone: 0.35, speed: [0.4, 1.1] },
        life: [0.45, 0.68],
        size: [0.012, 0.028],
        color: [HOT, GOLD, PALE],
        gravity: 1.2,
        drag: 0.6,
        shape: 'star',
        spin: [-3, 3],
        intensity: 3,
      });
    }, [], T_DESCEND);

    // the crown bows to its king…
    weapons.forEach((w, k) => {
      const tb = 4.62 + (k === BIG ? 0.1 : k * 0.011);
      tl.to(w.st, { bow: k === BIG ? 0.12 : 0.3, duration: 0.14, ease: 'power2.out' }, tb);
    });
    // …and the treasury takes its weapons back
    const sinkOrder = [6, 7, 2, 9, 0, 1, 10, 3, 8, 11, 4, 5];
    sinkOrder.forEach((k, n) => {
      const w = weapons[k]!;
      const ts = 4.66 + n * 0.013;
      tl.call(() => {
        const g = w.ground;
        const y0 = w.surf + 0.03;
        fx.burst({
          count: 20,
          at: [g.x, y0, g.z],
          ring: { radius: [0.06, 0.12], axis: 'y' },
          velocity: { radial: [1.2, 2.4] },
          life: [0.25, 0.45],
          size: [0.016, 0.03],
          color: [HOT, GOLD],
          drag: 3.5,
          shape: 'dot',
          intensity: 3,
        });
        fx.burst({
          count: 5,
          at: [g.x, y0 + 0.02, g.z],
          spread: 0.12,
          velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.4, 1.2] },
          life: [0.5, 0.9],
          size: [0.016, 0.03],
          color: EMBERS,
          gravity: -1,
          drag: 1.2,
          shape: 'ember',
          intensity: 2.6,
        });
      }, [], ts);
      tl.set(w.fxv, { x: 0.8 }, ts);
      tl.to(w.st, { sink: w.len + 0.35, duration: 0.2, ease: 'power2.in' }, ts);
    });
    {
      // the giant blade stands at the King's right hand until he has nearly landed
      const w = weapons[BIG]!;
      const ts = 4.8;
      tl.call(() => {
        fx.shockwave([w.ground.x, w.surf + 0.006, w.ground.z], { color: GOLD, radius: 1.3, duration: 0.4, facing: 'y', intensity: 2.8, thickness: 0.1 });
        fx.burst({
          count: 14,
          at: [w.ground.x, w.surf + 0.05, w.ground.z],
          spread: 0.2,
          velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.5, 1.4] },
          life: [0.5, 0.9],
          size: [0.02, 0.036],
          color: BLOOD,
          gravity: -1,
          drag: 1.2,
          shape: 'ember',
          intensity: 2.4,
        });
      }, [], ts);
      tl.set(w.fxv, { x: 0.6 }, ts);
      tl.to(w.st, { sink: w.len + 0.45, duration: 0.24, ease: 'power2.in' }, ts);
    }

    // the King's gate closes behind him — dismissed with a snap of the fingers
    tl.to(cst, { s: 0, i: 2.2, warp: 0.5, duration: 0.17, ease: 'power3.in' }, 4.76);
    tl.call(() => {
      fx.burst({
        count: 26,
        at: gC,
        ring: { radius: 0.95, axis: 'z' },
        velocity: { radial: [-4.4, -3] },
        life: [0.18, 0.26],
        size: [0.014, 0.028],
        color: [HOT, GOLD],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], 4.76);
    tl.call(() => fx.sfx('mythic_snap', { volume: 0.5, rate: 0.95 }), [], 4.92);

    // touchdown
    tl.call(() => {
      fx.key({ color: WARM_KEY, intensity: 0.5, angle: 0.22, duration: 0.3 });
      fx.post('bloomStrength', 0.48, 0.35);
    }, [], T_LAND - 0.18);
    tl.call(() => {
      fx.sfx('card_place', { volume: 0.55, rate: 0.9 });
      fx.sfx('round_win', { volume: 0.3, rate: 0.85 });
      fx.shockwave([ped.x, ped.y + 0.015, ped.z], { color: GOLD, radius: 2.3, duration: 0.55, facing: 'y', intensity: 3, thickness: 0.07 });
      fx.shockwave([ped.x, ped.y + 0.02, ped.z], { color: CRIMSON, radius: 1.7, duration: 0.5, facing: 'y', intensity: 3.2, thickness: 0.06, delay: 0.06 });
      fx.light([R.x, 0.45, R.z - 1.1], { color: GOLD, intensity: 8, duration: 0.35 });
      fx.shake(0.1);
      fx.pedestalGlow(GOLD, 3.5, 0.15);
      fx.ambience(0.3, 0.4);
      fx.post('exposure', 0.9, 0.3);
      fx.post('chroma', 0, 0.2);
      fx.edgeGlow(GOLD, 0, 0.3);
      slab.pulse(1.6, 0.3);
      ghost?.dispose();
      ghost = null;
      // crimson embers rise at the King's flanks only, drifting outwards: the portrait stays clear
      for (const sx of [-1, 1] as const)
        fx.stream({
          rate: 62,
          duration: 0.3,
          count: 0,
          at: [ped.x + sx * 0.98, ped.y + 0.05, ped.z - 0.12],
          spread: [0.24, 0.02, 0.36],
          velocity: { dir: [sx * 0.3, 1, 0], cone: 0.3, speed: [0.5, 1.3] },
          life: [0.55, 0.95],
          size: [0.03, 0.055],
          color: BLOOD,
          gravity: -1.1,
          drag: 1.1,
          shape: 'ember',
          intensity: 3,
        });
    }, [], T_LAND);
    c.heroFrame(T_HERO, { color: GOLD });
    // the kit's hero flash (0.22) turns this all-gold frame into a cream veil for ~0.2 s, right as the title lands:
    // re-trigger it softer just after, so the pop stays but the slab and the plate read through it
    tl.call(() => fx.flash('#FFF4E0', 0.1, 0.26), [], T_HERO + 0.001);
    // …and the King's red eyes glint once on the slab, with the chime of his first look
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      for (const [x, y] of SLAB_EYES) {
        slabPoint(ctx, x, y, 0.1, eyeP);
        fx.burst({ count: 1, at: eyeP, life: 0.3, size: 0.13, endScale: 0.2, color: '#FFD2C0', shape: 'star', intensity: 4.5, spin: 2.4 });
        fx.burst({ count: 1, at: eyeP, life: 0.24, size: 0.05, endScale: 2.2, color: RED_HOT, shape: 'ring', intensity: 2 });
      }
      fx.sfx('mythic_glass', { volume: 0.2, rate: 1.6 });
    }, [], T_HERO + 0.34);
    tl.call(() => {
      unUpdate();
      fx.remove(armoury);
      fx.remove(gates.mesh);
      fx.remove(king.mesh);
    }, [], T_CLEAR);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.03 }, '>');
  },
};

export default gateOfBabylon;
