import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  attribute,
  abs,
  clamp,
  color,
  exp,
  hash,
  instanceIndex,
  length,
  max,
  mix,
  sin,
  smoothstep,
  step,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { Voice } from '../../engine/AudioManager';
import { reveal, settle, squash, rattle } from '../choreo';
import { cutscene, SHOT, orbit, el } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  DECRETO LATVERIANO — Doctor Doom (Fantastic Four)                    ~6.3 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  Regal and cold: emerald sorcery, gunmetal science, one warm accent (the eyes behind the iron mask).
 *  Doom never "arrives": his legion is already there, his runes write the law, the table kneels.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.10  «LA LEGIONE»  Wide, low, frontal, past the dark pedestal into the depths of the vault. Blackout.
 *                One by one, from the centre out, twenty-one pairs of crimson eye-slits ignite in the dark — three
 *                tiers of hooded iron masks: the DOOMBOT legion (instanced TSL masks: hood, face plate, brow, mouth
 *                grille, angry slits). Servo ticks. At 0.84 a distant green lightning flash lights the whole army
 *                for a blink, then only the eyes remain. The camera creeps in.
 *                Caption (third person, of course): «Inginocchiatevi davanti a Destino.» (Kneel before Doom!)
 *                SFX: mythic_rumble (low, until the freeze) · vfx_mech + stat_tick servos · far mythic_thunder.
 *  S2 1.10–1.92  «IL SIGILLO»  Hard cut, high crane over the pedestal, slowly orbiting: Doom's arcane sigil
 *                pen-traces itself on the disc (double ring, 24 ticks, hexagram), an emerald pillar with a gunmetal
 *                core erupts out of it, and twelve geometric runes (a tiny Doom mask among them) shoot out and
 *                write themselves into a CROWN above, a tilted armillary ring of gunmetal runes counter-rotating.
 *                SFX: mythic_portal (the sorcery) · vfx_aura (the pillar).
 *
 *  II · MANIFESTAZIONE
 *  S3 1.92–2.95  «TECNOMAGIA»  Reverse low angle from BEHIND the pedestal: the slab rises in the pillar with its
 *                back to us; arcane lightning (character sfxKey) crackles rune→pedestal, rune→rune and onto the
 *                slab's back, where it ignites a rune core out of which gunmetal circuit traces run octilinearly to
 *                via pads like armour plating: SORCERY powering SCIENCE — Doom's armour booting up.
 *  S4 2.95–3.66  «DESTINO»  Hard cut, very wide and low from the front: the slab is a dark silhouette in the pillar
 *                under the spinning crown; VICTOR VON DOOM HIMSELF towers in the haze off its left shoulder as one of
 *                his giant holographic broadcasts (emerald scan-line hologram apparition: the portrait's Doom raising
 *                the hammer of thunder, his own eyes burning red through it), the legion stepping back into the dark.
 *                Fighting-game CUT-IN on the iron mask, from the left, the eyes behind the slits glowing crimson
 *                (glows composited on the exact eyes of the art): «DESTINO». SFX: mythic_charge · clash_standoff.
 *  S5 3.66–4.55  «IL DECRETO»  Kneeling camera, looking up at the throne. 3.80 Doom commands — SILENCE: the rumble
 *                cuts, both rings stop dead (the mask rune lands front and centre), the vault goes black, Doom's
 *                eyes IGNITE behind the mask on the slab, every eye of the legion flares with him, and every rune
 *                throws a thin lock-on thread to the glass. SPEED RAMP (0.28): the runes wind back and fly in
 *                along their threads in slow motion… 3.99 DECREED — full speed again, hit-stop, the runes SLAM flat
 *                onto the glass and leave the royal SEAL OF LATVERIA (double ring, the crown over Doom's mask)
 *                burning over his face; the giant projection tears apart; shockwaves, gunmetal
 *                sparks, steel shards, emerald fissures across the pedestal, the pillar swallowed; camera punch-in.
 *                SFX: vfx_mech (the command) · card_whoosh (slow-mo) · mythic_thunder + clash_hit (the stamp).
 *
 *  III · HERO FRAME
 *  S6 4.55–5.10  «INCHINATEVI»  Hard cut, high and wide over the whole table: the payoff of the opening line —
 *                every card on the table pops up and tips towards the throne in a bow, the legion behind dips its
 *                masks with them. «INCHINATEVI.» wipes in, Roman-serif and cold. SFX: card_place (the bow).
 *  S7 5.10–6.28  Low hero angle rising to the mythic pose. Doom raises his head (the slab tilts back to rest):
 *                HERO FRAME + title at 5.16, and the light catches the iron mask — one cold four-point gleam on the
 *                brow with a metallic ting (rarity_rare). settle 6.08 → 6.28 (nothing over the portrait after 4.56).
 *
 *  Source nods: Doom speaks of himself in the third person · «Kneel before Doom!» and the whole table bowing to it ·
 *  the Doombot legion (which one is the real Doom?) · Doom's giant holographic broadcasts · technomagic, sorcery and
 *  science fused in one armour · the
 *  iron mask with burning eyes behind the slits · the royal seal and crown of Latveria · the portrait's Doom
 *  wielding the hammer of thunder (hence the lightning, his sfxKey).
 */

type FU = THREE.UniformNode<'float', number>;

/* ── palette (Doom: emerald + gunmetal, no neon) ─────────────────────────── */
const EMERALD = '#2E6B3A';
const JADE = '#46B868';
const KEY_GREEN = '#58C97F';
const MINT = '#D2FFE0';
const BOLT_GREEN = '#86F5AA';
const GUN = '#9AA4AE';
const STEEL = '#5A626A';
const STEEL_HI = '#DCE3E8';
/** Doom's eyes behind the mask: the one warm accent of the sequence (they read red in the portrait too). */
const EYE = '#FF3B2A';
const EYE_HOT = '#FFF0E4';

/* ── shots & beats (timeline seconds) ────────────────────────────────────── */
const S2 = 1.1;
const S3 = 1.92;
const S4 = 2.95;
const S5 = 3.66;
const S6 = 4.55;
const S7 = 5.1;
/** Doombot legion: first ignition, stagger, the lightning that reveals the whole army. */
const T_LEG = 0.05;
const LEG_STAG = 0.03;
const T_LEG_FLASH = 0.84;
const T_SIGIL = 1.12;
const T_PILLAR = 1.28;
const T_A0 = 1.34;
const STAG_A = 0.034;
const T_B0 = 1.54;
const STAG_B = 0.04;
const T_REVEAL = 1.94;
/** First bolt: the rings start to accelerate, the sfxKey plays. */
const T_BOLTS = 2.0;
/** The first bolt reaches the rune core on the slab's back: the circuit starts tracing. */
const T_CIRCUIT = 2.05;
const T_APP = 2.96;
const T_CUT = 3.1;
const T_SMOULDER = 3.3;
const T_FREEZE = 3.8;
const T_SLAM = 3.89;
const T_HIT = 3.99;
const T_SEAL_OFF = 4.38;
const T_BOW = 4.62;
const T_RAISE = 5.12;
const T_HERO = 5.16;
const T_GLEAM = 5.46;
const T_SETTLE = 6.08;
const T_END = 6.28;
/** Forward lean while the slab rises: Doom looks down on the kneeling viewer (and the glass stops mirroring the bright ceiling from the low cameras). */
const LEAN_FWD = 0.3;

/* ── geometry layout ─────────────────────────────────────────────────────── */
const NA = 12;
const NB = 10;
const RA = 0.98;
const RB = 1.32;
const GA = 0.29;
const GB = 0.23;
const LEAN = 0.24;
const HW_RUNE = 0.032;
const TWO_PI = Math.PI * 2;
/** Doombot mask quad (world units). */
const LEG_W = 1.3;
const LEG_H = 1.6;

/* ── camera ──────────────────────────────────────────────────────────────── */
const LEGION_A: CameraPose = { position: [0, 1.25, 6.5], target: [0, 2.35, -7], fov: 40 };
const LEGION_B: CameraPose = { position: [0, 1.4, 5.35], target: [0, 2.4, -7], fov: 38 };
const KNEEL_IN: CameraPose = { position: [0, 1.1, 4.05], target: [0, 1.74, -0.55], fov: 44 };
const KNEEL: CameraPose = { position: [0, 1.16, 3.8], target: [0, 1.74, -0.55], fov: 43 };
const LOCK: CameraPose = { position: [0, 1.2, 3.58], target: [0, 1.74, -0.55], fov: 42 };
const PUNCH: CameraPose = { position: [0, 2.1, 3.3], target: [0, 1.52, -0.55], fov: 40 };
const PUNCH_DRIFT: CameraPose = { position: [0, 2.22, 3.55], target: [0, 1.5, -0.55], fov: 41 };

/**
 * Doom's mask in his portrait (doctor-doom.webp, 640×768), mapped through the slab's cover-fit window into
 * slab-body space: the two eye slits (his head is tilted, hence EYE_TILT) and the brow of the iron mask where
 * the final gleam lands. Only used when Doom himself plays this.
 */
const EYES: readonly (readonly [number, number])[] = [
  [-0.066, -0.0415],
  [-0.02, -0.031],
];
const EYE_TILT = 0.22;
const MASK_BROW: readonly [number, number] = [-0.029, -0.005];
const FACE_FX_Z = 0.083;
/** The same mask in the image (fractions from top-left): the eyes and the point between them for the cut-in. */
const IMG_EYES: readonly (readonly [number, number])[] = [
  [276 / 640, 346 / 768],
  [306 / 640, 340 / 768],
];
const FACE_FOCUS: readonly [number, number] = [0.457, 0.452];
const CUT_ZOOM = 0.15;
const CUT_Y = 0.2;
const CUT_H = 0.22;

const AX_X = new THREE.Vector3(1, 0, 0);
const AX_Y = new THREE.Vector3(0, 1, 0);
const AX_Z = new THREE.Vector3(0, 0, 1);

/* ── tiny maths (allocation-free) ────────────────────────────────────────── */
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const easeOutBack = (t: number, s: number): number => (t <= 0 ? 0 : 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2);
const bump = (t: number): number => (t <= 0 || t >= 1 ? 0 : Math.sin(Math.PI * t));
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Ring spin: steady, then accelerating through the lightning beats, frozen dead at T_FREEZE. */
const spinA = (T: number): number => {
  const t = Math.min(T, T_FREEZE);
  const k = Math.max(0, t - T_BOLTS);
  return 0.55 * t + 0.62 * k * k;
};
const spinB = (T: number): number => {
  const t = Math.min(T, T_FREEZE);
  const k = Math.max(0, t - T_BOLTS);
  return -(0.8 * t + 0.85 * k * k);
};
/** Crown phase offset so the mask rune (index 0) faces the camera when the rings freeze. */
const PHI_A0 = TWO_PI - spinA(T_FREEZE);
const PHI_B0 = 0.4;

/* ── rune glyphs: flat line drawings in a unit box (y up) ────────────────── */
type P2 = readonly [number, number];
interface Stroke {
  pts: readonly P2[];
  closed?: boolean;
  /** Absolute trace start (timeline s); overrides strokeGeometry's seed/stagger for this stroke. */
  t?: number;
}
const line = (...pts: P2[]): Stroke => ({ pts });
const loop = (...pts: P2[]): Stroke => ({ pts, closed: true });
const circle = (r: number, n = 28, cx = 0, cy = 0): Stroke => ({
  pts: Array.from({ length: n }, (_, k): P2 => [cx + r * Math.sin((k / n) * TWO_PI), cy + r * Math.cos((k / n) * TWO_PI)]),
  closed: true,
});
const ticks = (n: number, r0: number, r1: number, phase = 0): Stroke[] =>
  Array.from({ length: n }, (_, k) => {
    const a = (k / n) * TWO_PI + phase;
    return line([r0 * Math.sin(a), r0 * Math.cos(a)], [r1 * Math.sin(a), r1 * Math.cos(a)]);
  });
const scaled = (strokes: readonly Stroke[], s: number, dx = 0, dy = 0): Stroke[] =>
  strokes.map((st) => ({ pts: st.pts.map((p): P2 => [p[0] * s + dx, p[1] * s + dy]), closed: st.closed }));

const MASK: Stroke[] = [
  loop([-0.3, 0.46], [0.3, 0.46], [0.37, 0.04], [0.2, -0.46], [-0.2, -0.46], [-0.37, 0.04]),
  line([-0.25, 0.13], [-0.07, 0.13]),
  line([0.07, 0.13], [0.25, 0.13]),
  line([0, 0.4], [0, 0.21]),
  line([-0.1, -0.12], [-0.1, -0.34]),
  line([0, -0.1], [0, -0.37]),
  line([0.1, -0.12], [0.1, -0.34]),
];
const TRI: Stroke[] = [loop([0, 0.5], [0.433, -0.25], [-0.433, -0.25]), line([0, 0.14], [0, -0.1])];
const CROSS_CIRCLE: Stroke[] = [circle(0.34), line([0, 0.5], [0, -0.5]), line([-0.5, 0], [0.5, 0])];
const TRIGRAM: Stroke[] = [
  line([-0.42, 0.32], [0.42, 0.32]),
  line([-0.42, 0], [-0.1, 0]),
  line([0.1, 0], [0.42, 0]),
  line([-0.42, -0.32], [0.42, -0.32]),
];
const DIAMOND: Stroke[] = [loop([0, 0.5], [0.32, 0], [0, -0.5], [-0.32, 0]), line([0, 0.22], [0, -0.22])];
const TRI_CIRCLE: Stroke[] = [loop([-0.45, 0.3], [0.45, 0.3], [0, -0.48]), circle(0.12, 16, 0, 0.05)];
const HOURGLASS: Stroke[] = [loop([-0.34, 0.44], [0.34, 0.44], [-0.34, -0.44], [0.34, -0.44])];
const CHEVRONS: Stroke[] = [line([-0.38, -0.02], [0, 0.42], [0.38, -0.02]), line([-0.38, -0.44], [0, 0], [0.38, -0.44])];
const SQUARE_X: Stroke[] = [loop([-0.34, 0.34], [0.34, 0.34], [0.34, -0.34], [-0.34, -0.34]), line([-0.34, 0.34], [0.34, -0.34])];
const SPEAR: Stroke[] = [line([0, -0.5], [0, 0.5]), line([-0.2, 0.26], [0, 0.5], [0.2, 0.26]), line([-0.26, -0.18], [0.26, -0.18])];
const CONCENTRIC: Stroke[] = [circle(0.42), circle(0.17, 18)];
const ZIGZAG: Stroke[] = [line([-0.24, 0.5], [0.16, 0.06], [-0.16, -0.06], [0.24, -0.5])];

const CROWN_GLYPHS = [MASK, TRI, CROSS_CIRCLE, TRIGRAM, DIAMOND, ZIGZAG, TRI_CIRCLE, HOURGLASS, SPEAR, CHEVRONS, SQUARE_X, CONCENTRIC];
const ORBIT_GLYPHS = [CONCENTRIC, CHEVRONS, TRI, SQUARE_X, ZIGZAG, CROSS_CIRCLE, DIAMOND, TRIGRAM, HOURGLASS, SPEAR];

/** Pedestal sigil (world units, flat in xy — laid down on the disc by the mesh rotation). */
const SIGIL: Stroke[] = [
  circle(0.98, 72),
  circle(0.87, 64),
  ...ticks(24, 0.885, 0.965),
  loop(...[0, 1, 2].map((k): P2 => [0.8 * Math.sin((k / 3) * TWO_PI), 0.8 * Math.cos((k / 3) * TWO_PI)])),
  loop(...[0, 1, 2].map((k): P2 => [0.8 * Math.sin((k / 3) * TWO_PI + Math.PI), 0.8 * Math.cos((k / 3) * TWO_PI + Math.PI)])),
  circle(0.3, 36),
];

/** The royal crown of Latveria (sits above the mask inside the seal's inner ring). */
const CROWN: Stroke[] = [loop([-0.1, 0.255], [0.1, 0.255], [0.1, 0.325], [0.05, 0.283], [0, 0.345], [-0.05, 0.283], [-0.1, 0.325])];

/** The royal seal stamped on the glass: double ring, 12 ticks, the crown of Latveria over Doom's mask. */
const SEAL: Stroke[] = [circle(0.445, 64), circle(0.39, 60), ...ticks(12, 0.398, 0.437, Math.PI / 12), ...CROWN, ...scaled(MASK, 0.5, 0, -0.03)];

/**
 * Technomagic circuit for the slab's back (slab-body units, flat in xy): a rune core (double ring, inverted
 * triangle, eye) with gunmetal traces running out of it octilinearly to via pads, mirrored left/right like armour
 * plating. Every stroke carries its own trace start (`t`, relative to T_CIRCUIT), so mirrored pairs draw together
 * and each pad lights as its trace arrives.
 */
const CIRCUIT_CY = 0.05;
const CIRCUIT_RUNS: readonly (readonly [number, readonly P2[], boolean])[] = [
  [0.05, [[0, CIRCUIT_CY + 0.135], [0, 0.56]], false],
  [0.05, [[0, CIRCUIT_CY - 0.135], [0, -0.58]], false],
  [0.08, [[0.135, CIRCUIT_CY], [0.24, CIRCUIT_CY], [0.34, CIRCUIT_CY + 0.1], [0.34, 0.58]], true],
  [0.11, [[0.095, CIRCUIT_CY + 0.095], [0.17, CIRCUIT_CY + 0.17], [0.17, 0.44], [0.24, 0.51], [0.24, 0.64]], true],
  [0.14, [[0.12, CIRCUIT_CY - 0.062], [0.24, CIRCUIT_CY - 0.182], [0.24, -0.4], [0.34, -0.5], [0.34, -0.6]], true],
  [0.17, [[0.07, CIRCUIT_CY - 0.115], [0.12, CIRCUIT_CY - 0.165], [0.12, -0.52]], true],
];
const CIRCUIT_PADS: P2[] = [];
const CIRCUIT: Stroke[] = (() => {
  const cy = CIRCUIT_CY;
  const t0 = T_CIRCUIT;
  const tri = [0, 1, 2].map((k): P2 => [0.085 * Math.sin((k / 3) * TWO_PI + Math.PI), cy + 0.085 * Math.cos((k / 3) * TWO_PI + Math.PI)]);
  const out: Stroke[] = [
    { ...circle(0.135, 40, 0, cy), t: t0 },
    { ...circle(0.09, 32, 0, cy), t: t0 + 0.01 },
    { pts: tri, closed: true, t: t0 + 0.03 },
    { ...circle(0.028, 14, 0, cy), t: t0 + 0.04 },
  ];
  for (const [t, pts, mirrored] of CIRCUIT_RUNS) {
    const sides = mirrored ? [1, -1] : [1];
    for (const sx of sides) {
      const run = pts.map((p): P2 => [p[0] * sx, p[1]]);
      const end = run[run.length - 1]!;
      out.push({ pts: run, t: t0 + t }, { ...circle(0.02, 12, end[0], end[1]), t: t0 + t + 0.13 });
      CIRCUIT_PADS.push(end);
    }
  }
  return out;
})();

/**
 * Mitred line-ribbon geometry for a set of strokes.
 * uv.x = position along the pen path (0..1: whole glyph in sequence, or per stroke when `parallel`),
 * uv.y = across the line (0..1). `seed` (per stroke when parallel) offsets the trace start.
 */
function strokeGeometry(strokes: readonly Stroke[], size: number, halfW: number, seed: number, parallel = false, stagger = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const seeds: number[] = [];
  const idx: number[] = [];
  const paths = strokes.map((s) => {
    const raw = s.pts.map((p) => new THREE.Vector2(p[0] * size, p[1] * size));
    return { pts: s.closed ? [...raw, raw[0]!.clone()] : raw, closed: !!s.closed };
  });
  const lens = paths.map((p) => {
    let L = 0;
    for (let k = 1; k < p.pts.length; k++) L += p.pts[k]!.distanceTo(p.pts[k - 1]!);
    return L;
  });
  const total = lens.reduce((a, b) => a + b, 0) || 1;
  const d1 = new THREE.Vector2();
  const d2 = new THREE.Vector2();
  const n1 = new THREE.Vector2();
  const n2 = new THREE.Vector2();
  const m = new THREE.Vector2();
  let acc = 0;
  paths.forEach((path, si) => {
    const { pts, closed } = path;
    const n = pts.length;
    const base = pos.length / 3;
    const sd = strokes[si]!.t ?? (parallel ? seed + si * stagger : seed);
    let along = 0;
    for (let k = 0; k < n; k++) {
      const p = pts[k]!;
      const prev = k > 0 ? pts[k - 1]! : closed ? pts[n - 2]! : null;
      const next = k < n - 1 ? pts[k + 1]! : closed ? pts[1]! : null;
      if (prev) d1.subVectors(p, prev).normalize();
      if (next) d2.subVectors(next, p).normalize();
      if (!prev) d1.copy(d2);
      if (!next) d2.copy(d1);
      n1.set(-d1.y, d1.x);
      n2.set(-d2.y, d2.x);
      m.addVectors(n1, n2);
      if (m.lengthSq() < 1e-8) m.copy(n1);
      m.normalize();
      const L = halfW / Math.max(0.32, m.dot(n1));
      let ex = 0;
      let ey = 0;
      if (!closed && k === 0) {
        ex = -d2.x * halfW * 0.6;
        ey = -d2.y * halfW * 0.6;
      }
      if (!closed && k === n - 1) {
        ex = d1.x * halfW * 0.6;
        ey = d1.y * halfW * 0.6;
      }
      if (k > 0) along += p.distanceTo(pts[k - 1]!);
      const a = parallel ? along / (lens[si] || 1) : (acc + along) / total;
      pos.push(p.x + ex + m.x * L, p.y + ey + m.y * L, 0, p.x + ex - m.x * L, p.y + ey - m.y * L, 0);
      uvs.push(a, 1, a, 0);
      seeds.push(sd, sd);
      if (k < n - 1) {
        const v = base + k * 2;
        idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
      }
    }
    acc += lens[si]!;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seeds, 1));
  geo.setIndex(idx);
  return geo;
}

interface RuneMat {
  mat: THREE.MeshBasicNodeMaterial;
  heat: FU;
  opacity: FU;
  intensity: FU;
}

/**
 * Engraved-light material: white-hot core, soft halo, pen-trace reveal with a hot tip
 * (trace progress = (clock - seed) / trace), flicker, and a `heat` push to white.
 */
function runeMaterial(fx: FxScope, clock: FU, o: { color: string; hot: string; intensity: number; trace: number; opacity?: number }): RuneMat {
  const col = uniform(new THREE.Color(o.color));
  const hotCol = uniform(new THREE.Color(o.hot));
  const intensity = uniform(o.intensity);
  const heat = uniform(0);
  const opacity = uniform(o.opacity ?? 1);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const seed = attribute<'float'>('seed', 'float');
  const along = uv().x;
  const across = abs(uv().y.sub(0.5)).mul(2.0);
  const raw = clamp(clock.sub(seed).div(o.trace), 0.0, 1.0);
  const head = raw.mul(1.04);
  const drawn = smoothstep(head, head.sub(0.015), along);
  const tip = smoothstep(0.1, 0.0, head.sub(along)).mul(drawn).mul(float(1).sub(raw.pow(6.0)));
  const core = smoothstep(0.5, 0.0, across);
  const halo = smoothstep(1.0, 0.0, across).pow(2.0).mul(0.5);
  const flick = mx_noise_float(vec3(seed.mul(41.0), clock.mul(13.0), along.mul(3.0))).mul(0.2).add(0.92);
  const hotMix = clamp(core.mul(0.45).add(tip.mul(1.6)).add(heat), 0.0, 1.0);
  mat.colorNode = mix(col, hotCol, hotMix).mul(intensity).mul(float(1).add(tip.mul(1.2)).add(heat.mul(0.6)));
  mat.opacityNode = core.add(halo).mul(drawn).mul(opacity).mul(flick).min(1.0);
  return { mat, heat, opacity, intensity };
}

interface FlareMat {
  mat: THREE.MeshBasicNodeMaterial;
  opacity: FU;
  intensity: FU;
}

/**
 * Point flare on a quad of half-size hx × hy (world units): hot core, soft halo, a horizontal
 * anamorphic streak and (cross > 0) a vertical one too — eye glints and the mask gleam.
 */
function flareMaterial(
  fx: FxScope,
  o: { color: string; hot: string; intensity: number; hx: number; hy: number; core: number; halo: number; streak: number; cross: number },
): FlareMat {
  const col = uniform(new THREE.Color(o.color));
  const hotCol = uniform(new THREE.Color(o.hot));
  const intensity = uniform(o.intensity);
  const opacity = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  const d = uv().sub(0.5).mul(vec2(o.hx * 2, o.hy * 2));
  const r = length(d);
  const core = smoothstep(o.core, 0.0, r);
  const halo = smoothstep(o.halo, 0.0, r).pow(2.0).mul(0.55);
  const sx = smoothstep(o.hx, 0.0, abs(d.x)).pow(2.0).mul(smoothstep(o.streak, 0.0, abs(d.y)));
  const sy = smoothstep(o.hy, 0.0, abs(d.y)).pow(2.0).mul(smoothstep(o.streak, 0.0, abs(d.x))).mul(o.cross);
  mat.colorNode = mix(col, hotCol, clamp(core.add(sx.add(sy).mul(0.45)), 0.0, 1.0)).mul(intensity);
  mat.opacityNode = core.add(halo).add(sx).add(sy).mul(opacity).min(1.0);
  return { mat, opacity, intensity };
}

interface Legion {
  mesh: THREE.InstancedMesh;
  /** global opacity 0..1 */
  amt: FU;
  /** eye brightness multiplier (1 = smouldering, 2+ = flaring) */
  eye: FU;
  /** lightning flash lighting the whole army 0..1 */
  lit: FU;
  /** world positions of the masks (centre-out order) */
  spots: THREE.Vector3[];
}

/**
 * THE DOOMBOT LEGION — 21 hooded iron masks standing in three tiers in the dark at the back of the vault, one
 * instanced quad each, drawn entirely in TSL: an oval hood with a top-lit emerald rim and a black opening, Doom's
 * face plate (wide cheekbones tapering to the chin, under-lit emerald, steel edge highlight), the brow ridge, the
 * forehead crest, the mouth grille, and the two angry eye-slits (white-hot core, crimson halo, anamorphic streak).
 * Each mask ignites at T_LEG + index·LEG_STAG (index = centre-out order): the eyes flare on like a servo waking
 * up, then smoulder with a slow per-unit breathing; `lit` reveals every silhouette for a lightning blink.
 */
function makeLegion(fx: FxScope, clock: FU): Legion {
  const amt = uniform(1);
  const eye = uniform(1);
  const lit = uniform(0);

  // three tiers, receding and rising like the ranks of an army; centre-out ignition order
  const spots: THREE.Vector3[] = [];
  const rows: readonly (readonly [number, number, number, number])[] = [
    // z, y, spacing, x offset
    [-6.6, 1.75, 2.15, 0],
    [-8.6, 2.95, 2.35, 1.17],
    [-10.6, 4.15, 2.6, 0],
  ];
  rows.forEach(([z, y, dx, off]) => {
    for (let k = -3; k <= 3; k++) {
      const x = k * dx + off;
      if (Math.abs(x) > 8.2) continue;
      spots.push(new THREE.Vector3(x, y + (Math.abs(k) % 2) * 0.12, z));
    }
  });
  spots.sort((a, b) => Math.abs(a.x) + (-a.z - 6.6) * 0.35 - (Math.abs(b.x) + (-b.z - 6.6) * 0.35));
  const N = spots.length;

  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide, blending: THREE.NormalBlending }),
  );
  const id = float(instanceIndex);
  const seed = hash(id.mul(7.31).add(0.37));
  const age = clock.sub(id.mul(LEG_STAG).add(T_LEG));
  const ign = clamp(age.div(0.05), 0.0, 1.0);
  const over = smoothstep(0.28, 0.0, age).mul(1.4).add(1.0);
  const breath = sin(clock.mul(2.6).add(seed.mul(6.28))).mul(0.12).add(0.9);
  const silOn = clamp(age.div(0.4), 0.0, 1.0);

  // mask space: x ∈ ±0.406, y ∈ ±0.5
  const p = uv().sub(0.5).mul(vec2(LEG_W / LEG_H, 1.0));
  const ax = abs(p.x);
  const y = p.y;
  // hood
  const hoodD = length(p.sub(vec2(0.0, -0.03)).div(vec2(0.35, 0.46)));
  const hood = smoothstep(1.0, 0.95, hoodD).mul(smoothstep(-0.5, -0.34, y));
  const hoodRim = smoothstep(0.07, 0.0, abs(hoodD.sub(0.965))).mul(smoothstep(-0.12, 0.36, y));
  const hole = smoothstep(1.0, 0.86, length(p.sub(vec2(0.0, -0.01)).div(vec2(0.215, 0.31))));
  // face plate: wide at the cheekbones (y = 0.05), narrowing to the brow and, more, to the chin
  const halfW = mix(float(0.165).sub(float(0.05).sub(y).mul(0.3)), float(0.165).sub(y.sub(0.05).mul(0.22)), step(0.05, y));
  const dx = ax.sub(halfW);
  const plate = smoothstep(0.006, -0.004, dx).mul(smoothstep(-0.262, -0.25, y)).mul(smoothstep(0.205, 0.193, y));
  const plateEdge = plate.mul(smoothstep(-0.02, -0.004, dx));
  const grille = smoothstep(0.006, 0.002, abs(ax.sub(0.024)))
    .add(smoothstep(0.006, 0.002, abs(ax.sub(0.068))))
    .mul(step(-0.215, y))
    .mul(step(y, -0.085));
  const brow = smoothstep(0.007, 0.0, abs(y.sub(0.125))).mul(step(ax, 0.155));
  const crest = smoothstep(0.005, 0.0, ax).mul(step(0.13, y)).mul(step(y, 0.2));
  // eye slits, angry: the inner ends lower
  const ex = ax.sub(0.074);
  const ey = y.sub(0.066).sub(ex.mul(0.32));
  const eyeCore = smoothstep(0.013, 0.004, abs(ey)).mul(smoothstep(0.058, 0.044, abs(ex)));
  const eyeHalo = exp(ex.mul(ex).mul(-260.0).add(ey.mul(ey).mul(-2600.0)));
  const streak = exp(abs(ey).mul(-110.0)).mul(smoothstep(0.34, 0.0, abs(ex))).mul(0.5);

  const under = smoothstep(0.22, -0.26, y);
  const plateCol = mix(color(GUN).mul(0.07), color(EMERALD).mul(0.5), under.mul(0.6))
    .add(color(STEEL_HI).mul(plateEdge.mul(0.32)))
    .add(color(STEEL_HI).mul(crest.mul(0.4)))
    .mul(float(1).sub(grille.mul(0.85)))
    .mul(float(1).sub(brow.mul(0.6)))
    .add(color(STEEL_HI).mul(plateEdge.add(crest).mul(lit.mul(1.2))))
    .add(color(GUN).mul(lit.mul(0.12)));
  const hoodCol = color('#0A1A0F')
    .mul(0.55)
    .add(color(JADE).mul(hoodRim.mul(lit.mul(2.2).add(0.55))))
    .add(color(EMERALD).mul(lit.mul(0.18)))
    .mul(float(1).sub(hole.mul(0.92)));
  const base = mix(hoodCol, plateCol, plate).mul(lit.mul(0.5).add(0.7));
  const eyeOn = ign.mul(over).mul(eye).mul(breath);
  const eyeE = eyeCore.mul(5.0).add(eyeHalo.mul(1.6)).add(streak);
  mat.colorNode = base.add(color(EYE).mul(eyeE.mul(eyeOn))).add(color(EYE_HOT).mul(eyeCore.mul(eyeOn).mul(1.8)));
  const sil = max(hood, plate).mul(silOn).mul(lit.mul(0.08).add(0.86));
  const glow = clamp(eyeCore.add(eyeHalo.mul(0.9)).add(streak), 0.0, 1.0).mul(ign);
  mat.opacityNode = max(sil, glow).mul(amt);

  const geo = new THREE.PlaneGeometry(LEG_W, LEG_H);
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, N)));
  mesh.frustumCulled = false;
  // behind the giant apparition (−2) and every effect: it lives in the back of the vault
  mesh.renderOrder = -3;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3(1, 1, 1);
  spots.forEach((sp, i) => {
    // each unit turns a touch towards the pedestal
    q.setFromAxisAngle(AX_Y, -sp.x * 0.025);
    m.compose(sp, q, s);
    mesh.setMatrixAt(i, m);
  });
  mesh.instanceMatrix.needsUpdate = true;
  return { mesh, amt, eye, lit, spots };
}

const latverianDecree: CinematicDef = {
  id: 'latverian-decree',
  title: 'DECRETO LATVERIANO',
  subtitle: 'Doctor Doom — Destino non chiede: decreta',
  owner: 'doctor-doom',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character } = ctx;
    const c = cutscene(ctx, tl);
    const g = slab.group;
    const ped = ctx.pedestalTop.clone();
    const CA = new THREE.Vector3(rest.position.x, rest.position.y + 0.66, rest.position.z);
    const CB = new THREE.Vector3(rest.position.x, rest.position.y + 0.06, rest.position.z);
    const AXIS_Y = 1.3;
    const Q_RING_B = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.22, 0, 0.4));
    const Q_FLAT = new THREE.Quaternion().setFromAxisAngle(AX_X, -Math.PI / 2);
    const Q_FLAT_B = Q_RING_B.clone().multiply(Q_FLAT);

    /* ── materials (built now: they compile during the prelude) ──────────── */
    const clock = uniform(0);
    const crownM = runeMaterial(fx, clock, { color: JADE, hot: MINT, intensity: 2.6, trace: 0.3 });
    const orbitM = runeMaterial(fx, clock, { color: GUN, hot: '#F1FFF5', intensity: 1.9, trace: 0.28 });
    const sigilM = runeMaterial(fx, clock, { color: JADE, hot: MINT, intensity: 2.1, trace: 0.5 });
    const sealM = runeMaterial(fx, clock, { color: JADE, hot: '#FFFFFF', intensity: 2.2, trace: 0.1, opacity: 0 });
    // science under the sorcery: gunmetal traces carrying emerald power
    const circuitM = runeMaterial(fx, clock, { color: GUN, hot: BOLT_GREEN, intensity: 2.1, trace: 0.2 });
    const isDoom = character.id === 'doctor-doom';
    const eyeM = flareMaterial(fx, { color: EYE, hot: EYE_HOT, intensity: 1.6, hx: 0.12, hy: 0.03, core: 0.009, halo: 0.032, streak: 0.0045, cross: 0 });
    const gleamM = flareMaterial(fx, { color: STEEL_HI, hot: '#FFFFFF', intensity: 2.6, hx: 0.21, hy: 0.21, core: 0.012, halo: 0.05, streak: 0.004, cross: 1 });
    const legion = makeLegion(fx, clock);

    /* ── runes ───────────────────────────────────────────────────────────── */
    const mkMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.scale.setScalar(1e-4);
      return fx.add(mesh);
    };
    const crown = CROWN_GLYPHS.map((s, i) => mkMesh(strokeGeometry(s, 1, HW_RUNE / GA, T_A0 + i * STAG_A + 0.06), crownM.mat, 25));
    const orbitRunes = ORBIT_GLYPHS.map((s, j) => mkMesh(strokeGeometry(s, 1, (HW_RUNE * 0.9) / GB, T_B0 + j * STAG_B + 0.05), orbitM.mat, 25));
    const runes = [...crown, ...orbitRunes];

    // the thin bands the runes stand on (they make each ring read as a crown / an orbit)
    const bandAR = RA - GA * 0.5 * Math.sin(LEAN);
    const bandBR = RB - GB * 0.5 - 0.035;
    const bandA = mkMesh(strokeGeometry([circle(bandAR, 96)], 1, 0.009, T_A0 + 0.12, true), crownM.mat, 24);
    const bandB = mkMesh(strokeGeometry([circle(bandBR, 96)], 1, 0.008, T_B0 + 0.12, true), orbitM.mat, 24);
    bandA.quaternion.copy(Q_FLAT);
    bandB.quaternion.copy(Q_FLAT_B);

    // pedestal sigil
    const sigil = mkMesh(strokeGeometry(SIGIL, 1, 0.017, T_SIGIL, true, 0.025), sigilM.mat, 17);
    sigil.position.set(ped.x, ped.y + 0.014, ped.z);
    sigil.scale.setScalar(1);

    // royal seal (rides on the slab, just above the glass)
    const seal = mkMesh(strokeGeometry(SEAL, 1, 0.019, T_HIT - 1, true), sealM.mat, 27);
    fx.add(seal, g);
    seal.position.set(0, 0.02, 0.078);
    seal.scale.setScalar(1);

    // technomagic circuit on the slab's back (seen from the reverse angle while the slab rises)
    const circuit = mkMesh(strokeGeometry(CIRCUIT, 1, 0.008, 0, true), circuitM.mat, 18);
    fx.add(circuit, slab.body);
    circuit.position.set(0, 0, -0.068);
    circuit.rotation.y = Math.PI;
    circuit.scale.setScalar(1);

    // Doom's eyes behind the iron mask + the final gleam on its brow (on the body: they follow squash/rattle)
    const maskFx: THREE.Mesh[] = [];
    const eyeGeo = new THREE.PlaneGeometry(0.24, 0.06);
    const eyes = isDoom
      ? EYES.map(([x, y]) => {
          const m = mkMesh(eyeGeo, eyeM.mat, 28);
          fx.add(m, slab.body);
          m.position.set(x, y, FACE_FX_Z);
          m.rotation.z = EYE_TILT;
          m.scale.setScalar(1);
          return m;
        })
      : [];
    const gleam = isDoom ? mkMesh(new THREE.PlaneGeometry(0.42, 0.42), gleamM.mat, 28) : null;
    if (gleam) {
      fx.add(gleam, slab.body);
      gleam.position.set(MASK_BROW[0], MASK_BROW[1], FACE_FX_Z + 0.001);
    }
    maskFx.push(...eyes);
    if (gleam) maskFx.push(gleam);
    if (!isDoom) eyeGeo.dispose();

    // lock-on threads (22 camera-facing quads, rebuilt per frame during the freeze)
    const NT = runes.length;
    const thrPos = new Float32Array(NT * 4 * 3);
    const thrUv = new Float32Array(NT * 4 * 2);
    const thrIdx: number[] = [];
    for (let i = 0; i < NT; i++) {
      thrUv.set([0, 0, 0, 1, 1, 0, 1, 1], i * 8);
      const a = i * 4;
      thrIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const thrGeo = new THREE.BufferGeometry();
    const thrAttr = new THREE.BufferAttribute(thrPos, 3);
    thrAttr.setUsage(THREE.DynamicDrawUsage);
    thrGeo.setAttribute('position', thrAttr);
    thrGeo.setAttribute('uv', new THREE.BufferAttribute(thrUv, 2));
    thrGeo.setIndex(thrIdx);
    const thrOpacity = uniform(0);
    const thrMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
    );
    {
      const across = abs(uv().y.sub(0.5)).mul(2.0);
      thrMat.colorNode = mix(vec3(0.45, 1.0, 0.62), vec3(1, 1, 1), smoothstep(0.6, 0.0, across)).mul(2.4);
      thrMat.opacityNode = smoothstep(1.0, 0.0, across).pow(1.5).mul(float(1).sub(uv().x.mul(0.45))).mul(thrOpacity);
    }
    const threads = new THREE.Mesh(thrGeo, thrMat);
    threads.frustumCulled = false;
    threads.renderOrder = 26;
    fx.add(threads);

    // where each rune lands on the slab face (slab-local): crown on the seal ring, orbit inside it
    const landA = Array.from({ length: NA }, (_, i) => new THREE.Vector3(Math.sin((i / NA) * TWO_PI) * 0.415, 0.02 + Math.cos((i / NA) * TWO_PI) * 0.415, 0.08));
    const landB = Array.from({ length: NB }, (_, j) => {
      const a = (j / NB) * TWO_PI + 0.3;
      return new THREE.Vector3(Math.sin(a) * 0.24, 0.02 + Math.cos(a) * 0.3, 0.08);
    });
    const land = [...landA, ...landB];

    /* ── per-frame driver (zero allocations) ─────────────────────────────── */
    const _p = new THREE.Vector3();
    const _l = new THREE.Vector3();
    const _tgt = new THREE.Vector3();
    const _end = new THREE.Vector3();
    const _dir = new THREE.Vector3();
    const _cam = new THREE.Vector3();
    const _side = new THREE.Vector3();
    const _qa = new THREE.Quaternion();
    const _qb = new THREE.Quaternion();
    const _qs = new THREE.Quaternion();
    const camPos = fx.camera.position;

    const slamK = (T: number): number => {
      if (T <= T_SLAM) return 0;
      const k = clamp01((T - T_SLAM) / (T_HIT - T_SLAM));
      return k * k * k;
    };
    const windup = (T: number, amt: number): number => (T <= T_FREEZE ? 1 : 1 + amt * easeOutCubic(clamp01((T - T_FREEZE) / (T_SLAM - T_FREEZE))));

    const place = (mesh: THREE.Mesh, size: number): void => {
      if (size <= 1e-4) {
        mesh.visible = false;
        mesh.scale.setScalar(1e-4);
        return;
      }
      mesh.visible = true;
      mesh.position.copy(_p);
      mesh.scale.setScalar(size);
    };

    const unHook = fx.onUpdate(() => {
      const T = tl.time();
      clock.value = T;
      const kk = slamK(T);
      const late = T >= T_HIT;
      if (kk > 0) {
        g.updateWorldMatrix(true, false);
        g.getWorldQuaternion(_qs);
      }

      // crown
      const angA = PHI_A0 + spinA(T);
      for (let i = 0; i < NA; i++) {
        const mesh = crown[i]!;
        const ti = T_A0 + i * STAG_A;
        const u = clamp01((T - ti) / 0.34);
        if (u <= 0 || late) {
          place(mesh, 0);
          continue;
        }
        const e = easeOutBack(u, 1.25);
        const ang = angA + (i / NA) * TWO_PI;
        const r = RA * e * windup(T, 0.1);
        const bob = T < T_FREEZE ? 0.022 * Math.sin(2.7 * T + i * 1.31) : 0;
        _p.set(CA.x + Math.sin(ang) * r, lerp(AXIS_Y, CA.y, e) + bob, CA.z + Math.cos(ang) * r);
        let size = GA * easeOutBack(clamp01((T - ti) / 0.2), 2.2) * (1 + 0.32 * bump((T - T_FREEZE) / 0.12));
        _qa.setFromAxisAngle(AX_Y, ang);
        _qb.setFromAxisAngle(AX_X, LEAN);
        mesh.quaternion.multiplyQuaternions(_qa, _qb);
        if (kk > 0) {
          _tgt.copy(land[i]!).applyMatrix4(g.matrixWorld);
          _p.lerp(_tgt, kk);
          size *= 1 - 0.55 * kk;
          mesh.quaternion.slerp(_qs, kk);
          _qb.setFromAxisAngle(AX_Z, kk * 2.2);
          mesh.quaternion.multiply(_qb);
        }
        place(mesh, size);
      }

      // tilted orbit
      const angB = PHI_B0 + spinB(T);
      for (let j = 0; j < NB; j++) {
        const mesh = orbitRunes[j]!;
        const tj = T_B0 + j * STAG_B;
        const u = clamp01((T - tj) / 0.24);
        if (u <= 0 || late) {
          place(mesh, 0);
          continue;
        }
        const ang = angB + (j / NB) * TWO_PI;
        const r = RB * (0.82 + 0.18 * easeOutCubic(clamp01((T - tj) / 0.3))) * windup(T, 0.08);
        _l.set(Math.sin(ang) * r, 0, Math.cos(ang) * r).applyQuaternion(Q_RING_B);
        _p.copy(CB).add(_l);
        let size = GB * easeOutBack(u, 2.0) * (1 + 0.3 * bump((T - T_FREEZE - 0.02) / 0.12));
        _qa.setFromAxisAngle(AX_Y, ang + Math.PI);
        _qb.setFromAxisAngle(AX_X, -Math.PI / 2);
        mesh.quaternion.multiplyQuaternions(Q_RING_B, _qa).multiply(_qb);
        if (kk > 0) {
          _tgt.copy(land[NA + j]!).applyMatrix4(g.matrixWorld);
          _p.lerp(_tgt, kk);
          size *= 1 - 0.5 * kk;
          mesh.quaternion.slerp(_qs, kk);
          _qb.setFromAxisAngle(AX_Z, -kk * 2.0);
          mesh.quaternion.multiply(_qb);
        }
        place(mesh, size);
      }

      // bands follow their rings (wind back, then get swallowed with the runes)
      if (late || T < T_A0 + 0.1) {
        bandA.visible = false;
        bandB.visible = false;
      } else {
        const wa = windup(T, 0.1) * (1 - kk);
        const wb = windup(T, 0.08) * (1 - kk);
        bandA.visible = wa > 1e-3;
        bandB.visible = wb > 1e-3 && T > T_B0 + 0.1;
        bandA.scale.setScalar(Math.max(1e-4, wa));
        bandB.scale.setScalar(Math.max(1e-4, wb));
        bandA.position.set(CA.x, CA.y - GA * 0.5 * Math.cos(LEAN) - 0.015, CA.z);
        bandB.position.copy(CB);
        if (kk > 0) {
          _tgt.set(0, 0.02, 0.08).applyMatrix4(g.matrixWorld);
          bandA.position.lerp(_tgt, kk);
          bandB.position.lerp(_tgt, kk);
        }
      }

      // pedestal sigil turns slowly
      _qb.setFromAxisAngle(AX_Z, 0.32 * T);
      sigil.quaternion.multiplyQuaternions(Q_FLAT, _qb);

      // lock-on threads
      const thrOn = T >= T_FREEZE && !late;
      threads.visible = thrOn;
      if (thrOn) {
        if (kk <= 0) g.updateWorldMatrix(true, false);
        const grow = easeOutCubic(clamp01((T - T_FREEZE - 0.015) / 0.06));
        for (let n = 0; n < NT; n++) {
          const from = runes[n]!.position;
          _tgt.copy(land[n]!).applyMatrix4(g.matrixWorld);
          _end.copy(from).lerp(_tgt, grow);
          _dir.subVectors(_end, from);
          _cam.subVectors(camPos, from);
          _side.crossVectors(_dir, _cam);
          const sl = _side.length();
          if (sl < 1e-6) _side.set(0, 0, 0);
          else _side.multiplyScalar(0.011 / sl);
          const o = n * 12;
          thrPos[o] = from.x + _side.x;
          thrPos[o + 1] = from.y + _side.y;
          thrPos[o + 2] = from.z + _side.z;
          thrPos[o + 3] = from.x - _side.x;
          thrPos[o + 4] = from.y - _side.y;
          thrPos[o + 5] = from.z - _side.z;
          thrPos[o + 6] = _end.x + _side.x * 0.45;
          thrPos[o + 7] = _end.y + _side.y * 0.45;
          thrPos[o + 8] = _end.z + _side.z * 0.45;
          thrPos[o + 9] = _end.x - _side.x * 0.45;
          thrPos[o + 10] = _end.y - _side.y * 0.45;
          thrPos[o + 11] = _end.z - _side.z * 0.45;
        }
        thrAttr.needsUpdate = true;
      }
    });

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    let rumble: Voice | null = null;
    c.begin();
    c.blackout(0, { ambience: 0.04, exposure: 0.7, key: 0.06, duration: 0.35 });
    tl.call(() => {
      fx.pedestalGlow(EMERALD, 0.5, 0.3);
      fx.post('saturation', 0.9, 0.4);
      rumble = fx.sfx('mythic_rumble', { volume: 0.5, rate: 0.85 });
    }, [], 0);

    // S1 — the legion: eyes in the dark beyond the table
    c.shot(0, LEGION_A, { to: LEGION_B, hold: S2 + 0.05, ease: 'sine.inOut', roll: -0.035, rollTo: 0.01 });
    c.caption(0.2, {
      speaker: 'Victor von Doom',
      line: 'Inginocchiatevi davanti a Destino.',
      original: 'Kneel before Doom!',
      cps: 30,
      hold: 0.95,
    });
    // servos waking up, in three clusters as the ranks ignite
    for (const [t, rate, vol] of [
      [T_LEG + 0.02, 0.62, 0.32],
      [T_LEG + 0.26, 0.7, 0.24],
      [T_LEG + 0.5, 0.78, 0.2],
    ] as const) {
      tl.call(() => {
        fx.sfx('vfx_mech', { volume: vol, rate });
        fx.sfx('stat_tick', { volume: 0.22, rate: 0.5 });
      }, [], t);
    }
    // a distant green lightning lights the whole army for a blink
    tl.call(() => {
      fx.sfx('mythic_thunder', { volume: 0.32, rate: 0.72 });
    }, [], T_LEG_FLASH);
    tl.fromTo(legion.lit, { value: 1 }, { value: 0.15, duration: 0.07, ease: 'power2.out', immediateRender: false }, T_LEG_FLASH);
    tl.to(legion.lit, { value: 0.7, duration: 0.03, ease: 'none' }, T_LEG_FLASH + 0.1);
    tl.to(legion.lit, { value: 0, duration: 0.34, ease: 'power2.out' }, T_LEG_FLASH + 0.13);

    // S2 — the sigil: high crane over the pedestal, slowly orbiting
    c.shot(S2, orbit({ target: [0, 1.0, -0.55], yaw: 24, pitch: 58, dist: 5.3, fov: 46 }), {
      to: orbit({ target: [0, 1.1, -0.55], yaw: -8, pitch: 50, dist: 4.5, fov: 46 }),
      hold: S3 - S2 + 0.05,
      roll: 0.04,
      rollTo: -0.02,
    });
    let pillarOuter: ReturnType<typeof fx.pillar> | null = null;
    let pillarCore: ReturnType<typeof fx.pillar> | null = null;
    let motes: (() => void) | null = null;
    let crownDust: (() => void) | null = null;

    tl.call(() => {
      fx.key({ color: KEY_GREEN, intensity: 1.35, angle: 0.17, duration: 0.35 });
      fx.ambience(0.06, 0.4);
      fx.pedestalGlow(JADE, 3, 0.35);
      fx.haze(EMERALD, 1.1, 2.0);
      fx.sfx('mythic_portal', { volume: 0.42, rate: 0.78 });
    }, [], S2);

    tl.call(() => {
      pillarOuter = fx.pillar(ped, { color: JADE, radius: 0.8, height: 5.0, duration: 3.4, intensity: 0.42, swirl: 1.3 });
      pillarCore = fx.pillar(ped, { color: GUN, radius: 0.26, height: 5.0, duration: 3.4, intensity: 0.32, swirl: -2.2 });
      fx.sfx('vfx_aura', { volume: 0.45, rate: 0.8 });
      fx.shockwave([ped.x, ped.y + 0.03, ped.z], { color: JADE, radius: 1.9, duration: 0.6, facing: 'y', intensity: 2.4, thickness: 0.06 });
      fx.burst({
        count: 40,
        at: [ped.x, ped.y + 0.05, ped.z],
        ring: { radius: [0.75, 0.9], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [1.5, 3.5] },
        life: [0.4, 0.8],
        size: [0.02, 0.045],
        color: [JADE, MINT],
        drag: 1.5,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.6,
        intensity: 2.6,
      });
      motes = fx.stream({
        rate: 55,
        duration: T_FREEZE - T_PILLAR,
        count: 0,
        at: [ped.x, ped.y + 0.1, ped.z],
        spread: [0.45, 0.05, 0.45],
        velocity: { dir: [0, 1, 0], cone: 0.15, speed: [1.2, 2.6] },
        life: [0.6, 1.1],
        size: [0.018, 0.04],
        color: [JADE, MINT, BOLT_GREEN],
        drag: 0.3,
        gravity: -0.5,
        shape: 'dot',
        intensity: 2.2,
      });
    }, [], T_PILLAR);

    // each rune lands with a small spark
    runes.forEach((mesh, n) => {
      const t = n < NA ? T_A0 + n * STAG_A + 0.3 : T_B0 + (n - NA) * STAG_B + 0.22;
      tl.call(() => {
        fx.burst({
          count: 6,
          at: mesh.position,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 1.6] },
          life: [0.2, 0.4],
          size: [0.015, 0.03],
          color: n < NA ? [MINT, JADE] : [STEEL_HI, GUN],
          drag: 2,
          shape: 'spark',
          stretch: 0.03,
          hot: 0.8,
          intensity: 2.4,
        });
      }, [], t);
    });

    tl.call(() => {
      crownDust = fx.stream({
        rate: 34,
        duration: T_FREEZE - T_A0 - 0.45,
        count: 0,
        at: [CA.x, CA.y - GA * 0.5, CA.z],
        ring: { radius: [RA * 0.95, RA * 1.02], axis: 'y' },
        velocity: { dir: [0, -1, 0], cone: 0.3, speed: [0.1, 0.35], swirl: [0.4, 0.9] },
        life: [0.4, 0.8],
        size: [0.012, 0.024],
        color: [JADE, MINT],
        drag: 0.5,
        shape: 'dot',
        intensity: 2,
      });
    }, [], T_A0 + 0.45);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — technomagic: reverse low angle, the slab rises with its back to us
    c.shot(S3, orbit({ yaw: 203, pitch: -9, dist: 3.5, fov: 44, target: [0, 1.25, -0.55] }), {
      to: orbit({ yaw: 166, pitch: -5, dist: 3.25, fov: 42, target: [0, 1.45, -0.55] }),
      hold: S4 - S3 + 0.05,
      roll: -0.05,
      rollTo: 0.03,
    });
    reveal(ctx, tl, T_REVEAL);
    tl.set(slab.dim, { value: 0.85 }, T_REVEAL - 0.001);
    tl.set(g.rotation, { x: rest.rotation.x + LEAN_FWD, y: rest.rotation.y, z: rest.rotation.z }, T_REVEAL - 0.001);
    tl.fromTo(
      g.position,
      { x: rest.position.x, y: rest.position.y - 0.95, z: rest.position.z },
      { x: rest.position.x, y: rest.position.y + 0.12, z: rest.position.z, duration: 1.0, ease: 'sine.inOut', immediateRender: false },
      T_REVEAL,
    );
    tl.fromTo(g.scale, { x: 0.8, y: 0.8, z: 0.8 }, { x: 1, y: 1, z: 1, duration: 1.0, ease: 'power2.out', immediateRender: false }, T_REVEAL);
    tl.call(() => {
      // backlight from the players' side: the rising slab's back catches an emerald rim
      fx.light([ped.x, 1.7, ped.z + 1.2], { color: JADE, intensity: 10, attack: 0.25, duration: 1.0, distance: 6 });
    }, [], T_REVEAL);
    // the circuit leaves with the reverse angle
    tl.to(circuitM.opacity, { value: 0, duration: 0.08, ease: 'power1.in' }, S4 - 0.08);
    tl.set(circuit, { visible: false }, S4);

    const pedRim = (from: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 => {
      _dir.set(from.x - ped.x, 0, from.z - ped.z);
      if (_dir.lengthSq() < 1e-6) _dir.set(0, 0, 1);
      _dir.normalize().multiplyScalar(0.7);
      return out.set(ped.x + _dir.x, ped.y + 0.02, ped.z + _dir.z);
    };
    const boltSparks = (at: THREE.Vector3, steel: boolean): void => {
      fx.burst({
        count: 10,
        at,
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: Math.PI * 0.8, speed: [1.5, 4] },
        life: [0.14, 0.3],
        size: [0.015, 0.03],
        color: steel ? [STEEL_HI, GUN] : [MINT, BOLT_GREEN],
        drag: 2,
        gravity: 5,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
    };
    /**
     * ground: rune → pedestal rim · chain/cross: rune → rune · back: rune → the circuit on the slab's back
     * (b = pad index, −1 = the rune core) · front: rune → the glass.
     */
    type BoltKind = 'ground' | 'chain' | 'back' | 'front' | 'cross';
    const BOLTS: readonly (readonly [number, BoltKind, number, number])[] = [
      [2.0, 'ground', 3, 0],
      [2.05, 'back', NA + 2, -1],
      [2.13, 'chain', 7, 10],
      [2.2, 'ground', 0, 0],
      [2.27, 'back', NA + 6, 2],
      [2.34, 'back', 5, 4],
      [2.41, 'ground', 9, 0],
      [2.48, 'chain', 1, 4],
      [2.55, 'back', NA + 4, 7],
      [2.62, 'ground', 11, 0],
      [2.69, 'cross', 6, NA + 1],
      [2.76, 'back', NA + 9, -1],
      [2.83, 'ground', 8, 0],
      [2.9, 'cross', 2, NA + 5],
      [3.02, 'ground', 4, 0],
      [3.16, 'front', 5, 0],
      [3.3, 'chain', NA + 3, NA + 7],
      [3.42, 'ground', 10, 0],
      [3.53, 'front', NA, 0],
      [3.63, 'cross', 3, NA + 2],
      [3.72, 'front', NA + 5, 0],
    ];
    BOLTS.forEach(([t, kind, a, b], n) => {
      tl.call(() => {
        g.updateWorldMatrix(true, false);
        const from = runes[a]!.position.clone();
        const to = new THREE.Vector3();
        if (kind === 'ground') pedRim(from, to);
        else if (kind === 'back') {
          // the bolts feed the circuit: the rune core, then the pads (the whole circuit flares)
          const hit = b < 0 ? ([0, CIRCUIT_CY] as const) : CIRCUIT_PADS[b]!;
          circuit.updateWorldMatrix(true, false);
          circuit.localToWorld(to.set(hit[0], hit[1], 0));
          fx.fromTo(circuitM.heat, { value: b < 0 ? 1 : 0.85 }, { value: 0, duration: 0.28, ease: 'power2.out' });
        } else if (kind === 'front') to.set(rand(-0.3, 0.3), rand(-0.5, 0.5), 0.07).applyMatrix4(g.matrixWorld);
        else to.copy(runes[b]!.position);
        const steel = a >= NA && kind !== 'back' && kind !== 'front';
        fx.bolt(from, to, {
          color: steel ? '#C9D2DA' : BOLT_GREEN,
          segments: kind === 'chain' ? 9 : 12,
          jitter: kind === 'chain' ? 0.16 : 0.12,
          branches: kind === 'ground' ? 2 : 1,
          duration: rand(0.18, 0.26),
          width: kind === 'ground' ? 0.02 : 0.016,
          intensity: 4.5,
        });
        boltSparks(to, steel);
        if (kind === 'ground') fx.light([to.x, to.y + 0.25, to.z + 0.3], { color: JADE, intensity: 8, duration: 0.14, distance: 4 });
        if (kind === 'ground') fx.pedestalGlow(MINT, 4.5, 0.04);
        else if (n % 3 === 0) fx.pedestalGlow(JADE, 3, 0.1);
      }, [], t);
    });
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_lightning', { volume: 1 });
      fx.haze(JADE, 0.9, 1.0);
    }, [], T_BOLTS);
    tl.call(() => fx.sfx(character.vfx.sfxKey || 'vfx_lightning', { volume: 0.5, rate: 1.12 }), [], 2.6);
    // tension: the steel orbit warms up as the spin climbs
    tl.to(orbitM.heat, { value: 0.22, duration: 0.8, ease: 'power1.in' }, 2.8);
    tl.to(crownM.heat, { value: 0.15, duration: 0.8, ease: 'power1.in' }, 2.8);

    // S4 — DESTINO: very wide and low from the front, the giant in the haze
    c.shot(S4, orbit({ target: [-0.85, 2.45, -1.6], yaw: 6, pitch: 3, dist: 9.6, fov: 44 }), {
      to: orbit({ target: [-0.75, 2.5, -1.6], yaw: 2, pitch: 2, dist: 8.5, fov: 44 }),
      hold: S5 - S4 + 0.05,
      roll: 0.035,
      rollTo: 0.0,
    });
    tl.to(slab.dim, { value: 0.72, duration: 0.45, ease: 'power1.inOut' }, S4);
    const giant = c.apparition(T_APP, {
      look: 'hologram',
      colorA: '#3FD27E',
      colorB: MINT,
      at: [-1.95, 3.1, -4.6],
      height: 7.6,
      from: 'down',
      in: 0.26,
      hold: T_HIT - T_APP - 0.26,
      out: 0.3,
      rise: 0.3,
      scaleFrom: 0.94,
      opacity: 1,
      intensity: 1.45,
    });
    // the giant's eyes burn through the poster (children of the camera-facing figure: they follow its scale)
    const giantEyeM = flareMaterial(fx, { color: EYE, hot: EYE_HOT, intensity: 2.2, hx: 0.45, hy: 0.11, core: 0.035, halo: 0.12, streak: 0.016, cross: 0 });
    const giantEyeGeo = new THREE.PlaneGeometry(0.9, 0.22);
    const giantEyes = IMG_EYES.map(([ix, iy]) => {
      const m = new THREE.Mesh(giantEyeGeo, giantEyeM.mat);
      m.frustumCulled = false;
      m.renderOrder = -1;
      m.position.set((ix - 0.5) * giant.width, (0.5 - iy) * giant.height, 0.02);
      m.rotation.z = EYE_TILT;
      return fx.add(m, giant.mesh);
    });
    tl.to(giantEyeM.opacity, { value: 0.55, duration: 0.2, ease: 'power1.out' }, T_APP + 0.28);
    tl.set(giantEyeM.opacity, { value: 1 }, T_FREEZE + 0.02);
    tl.fromTo(giantEyeM.intensity, { value: 6 }, { value: 3, duration: 0.16, ease: 'power2.out', immediateRender: false }, T_FREEZE + 0.02);
    tl.fromTo(giantEyes.map((m) => m.scale), { x: 2.2 }, { x: 1, duration: 0.14, ease: 'expo.out', immediateRender: false }, T_FREEZE + 0.02);
    tl.to(giantEyeM.opacity, { value: 0, duration: 0.18, ease: 'power2.in' }, T_HIT + 0.04);
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.38, rate: 0.72 });
      fx.light([-1.95, 3.3, -3.5], { color: JADE, intensity: 9, distance: 9, duration: 0.9, attack: 0.3 });
      fx.edgeGlow(EMERALD, 0.3, 0.4);
    }, [], T_APP);
    tl.to(legion.eye, { value: 0.6, duration: 0.25, ease: 'power1.out' }, T_APP);
    tl.to(legion.amt, { value: 0.45, duration: 0.25, ease: 'power1.out' }, T_APP);
    tl.to(legion.amt, { value: 1, duration: 0.05, ease: 'power2.out' }, T_FREEZE);

    // the fighting-game cut-in on the iron mask: the eyes burn behind the slits
    const band = c.cutIn(T_CUT, {
      focus: FACE_FOCUS,
      zoom: CUT_ZOOM,
      from: 'left',
      y: CUT_Y,
      height: CUT_H,
      slant: 4,
      label: 'DESTINO',
      sublabel: 'victor von doom · sovrano di latveria',
      labelFont: 'display',
      colorA: '#0A2414',
      colorB: GUN,
      in: 0.12,
      hold: 0.32,
      out: 0.12,
      seed: 7,
    });
    {
      const glows: HTMLDivElement[] = [];
      const { imgW, imgH } = band.geom;
      for (const [ix, iy] of IMG_EYES) {
        const pt = band.toWindow(ix, iy);
        const w = imgW * 0.06;
        const h = imgH * 0.026;
        glows.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${pt.x - w / 2}px`,
              top: `${pt.y - h / 2}px`,
              width: `${w}px`,
              height: `${h}px`,
              borderRadius: '50%',
              background: 'radial-gradient(ellipse at center, #FFF6EE 0%, #FF8A6E 22%, rgba(255,59,42,0.85) 46%, rgba(255,40,20,0) 72%)',
              mixBlendMode: 'screen',
              opacity: '0',
              transform: `rotate(${-EYE_TILT * 57.3 * 0.6}deg)`,
            },
            band.art,
          ),
        );
      }
      const mid = band.toWindow((IMG_EYES[0]![0] + IMG_EYES[1]![0]) / 2, (IMG_EYES[0]![1] + IMG_EYES[1]![1]) / 2);
      const streak = el(
        'div',
        {
          position: 'absolute',
          left: '-10%',
          width: '120%',
          top: `${mid.y - 1.5}px`,
          height: '3px',
          background: 'linear-gradient(90deg, rgba(255,59,42,0) 0%, #FF7A5E 38%, #FFF0E4 50%, #FF7A5E 62%, rgba(255,59,42,0) 100%)',
          mixBlendMode: 'screen',
          boxShadow: '0 0 12px #FF3B2A',
          opacity: '0',
        },
        band.art,
      );
      const tOn = T_CUT + 0.15;
      tl.fromTo(glows, { opacity: 0, scale: 0.4 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glows, { scale: 1.3, duration: 0.14, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.07);
      tl.fromTo(streak, { opacity: 0, scaleX: 0.1 }, { opacity: 1, scaleX: 1, duration: 0.09, ease: 'power3.out', immediateRender: false }, tOn + 0.02);
      tl.to(streak, { opacity: 0, duration: 0.2, ease: 'power1.in' }, tOn + 0.18);
    }
    tl.call(() => {
      fx.sfx('clash_standoff', { volume: 0.5, rate: 0.95 });
      fx.sfx('card_whoosh', { volume: 0.3, rate: 1.2 });
    }, [], T_CUT);

    /* ── the iron mask on the slab: eyes smoulder, ignite at the freeze ──── */
    if (eyes.length > 0) {
      tl.to(eyeM.opacity, { value: 0.32, duration: 0.18, ease: 'power1.out' }, T_SMOULDER);
      tl.set(eyeM.opacity, { value: 1 }, T_FREEZE + 0.02);
      tl.fromTo(eyeM.intensity, { value: 10 }, { value: 4.2, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_FREEZE + 0.02);
      tl.fromTo(eyes.map((m) => m.scale), { x: 2.4 }, { x: 1, duration: 0.12, ease: 'expo.out', immediateRender: false }, T_FREEZE + 0.02);
      tl.to(eyeM.intensity, { value: 5.5, duration: 0.1, ease: 'power2.in' }, T_SLAM);
      // they keep burning through the seal, then go out before Doom raises his head
      tl.to(eyeM.opacity, { value: 0, duration: 0.16, ease: 'power2.in' }, T_SEAL_OFF);
    }
    if (gleam) {
      // the light catches the iron mask as Doom raises his head
      tl.set(gleamM.opacity, { value: 1 }, T_GLEAM);
      tl.fromTo(gleam.scale, { x: 0.05, y: 0.05 }, { x: 1.15, y: 1.15, duration: 0.06, ease: 'power2.out', immediateRender: false }, T_GLEAM);
      tl.to(gleam.scale, { x: 0.02, y: 0.02, duration: 0.08, ease: 'power2.in' }, T_GLEAM + 0.06);
      tl.fromTo(gleam.rotation, { z: -0.3 }, { z: 0.5, duration: 0.14, ease: 'none', immediateRender: false }, T_GLEAM);
      tl.set(gleamM.opacity, { value: 0 }, T_GLEAM + 0.14);
      tl.call(() => fx.sfx('rarity_rare', { volume: 0.3, rate: 1.25 }), [], T_GLEAM);
    }
    fx.onDispose(() => {
      slab.dim.value = 0;
    });

    // S5 — the decree: kneeling camera looking up at the throne
    c.shot(S5, KNEEL_IN, { to: KNEEL, hold: T_FREEZE - S5, ease: 'power2.out' });

    /* ── the freeze: Doom commands ───────────────────────────────────────── */
    c.move(T_FREEZE, LOCK, 0.1, 'expo.out');
    tl.call(() => {
      rumble?.stop(0.06);
      motes?.();
      crownDust?.();
      fx.sfx('vfx_mech', { volume: 0.8, rate: 0.92 });
      fx.ambience(0, 0.07);
      fx.key({ intensity: 0.3, duration: 0.07 });
      fx.post('saturation', 0.55, 0.08);
      fx.post('exposure', 0.82, 0.08);
      fx.pedestalGlow(EMERALD, 1.2, 0.08);
    }, [], T_FREEZE);
    tl.to([crownM.heat, orbitM.heat], { value: 0.6, duration: 0.04, ease: 'none' }, T_FREEZE);
    tl.to(thrOpacity, { value: 1, duration: 0.05, ease: 'power2.out' }, T_FREEZE);
    // the whole legion answers its master
    tl.to(legion.eye, { value: 2.2, duration: 0.05, ease: 'power2.out' }, T_FREEZE + 0.02);
    tl.fromTo(giant.glitch, { value: 0.45 }, { value: 0, duration: 0.1, ease: 'power2.out', immediateRender: false }, T_FREEZE);
    rattle(ctx, tl, T_FREEZE + 0.01, 0.012, 0.08, 4);
    // …and time crawls while the runes fly in along their threads
    c.ramp(T_FREEZE + 0.04, 0.28, { in: 0.05, hold: 0.2, out: 0.1 });

    /* ── the slam ────────────────────────────────────────────────────────── */
    tl.to([crownM.heat, orbitM.heat], { value: 1, duration: 0.1, ease: 'power2.in' }, T_SLAM);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.6 });
      g.updateWorldMatrix(true, false);
      runes.forEach((mesh, n) => {
        const to = land[n]!.clone().applyMatrix4(g.matrixWorld);
        const dir = to.clone().sub(mesh.position);
        if (dir.lengthSq() < 1e-6) return;
        dir.normalize();
        fx.burst({
          count: 4,
          at: mesh.position,
          spread: 0.03,
          velocity: { dir, cone: 0.06, speed: [7, 12] },
          life: [0.07, 0.12],
          size: [0.022, 0.034],
          color: n < NA ? [MINT, BOLT_GREEN] : [STEEL_HI, '#FFFFFF'],
          drag: 0.5,
          shape: 'spark',
          stretch: 0.09,
          hot: 1,
          intensity: 3.4,
        });
      });
      if (pillarOuter) fx.tween(pillarOuter.object.scale, { x: 0.04, z: 0.04, duration: T_HIT - T_SLAM, ease: 'power3.in', overwrite: 'auto' });
      if (pillarCore) fx.tween(pillarCore.object.scale, { x: 0.15, z: 0.15, duration: T_HIT - T_SLAM, ease: 'power3.in', overwrite: 'auto' });
    }, [], T_SLAM);

    /* ── DECREED ─────────────────────────────────────────────────────────── */
    c.move(T_HIT, PUNCH, 0.12, 'expo.out');
    c.move(T_HIT + 0.14, PUNCH_DRIFT, S6 - T_HIT - 0.12, 'sine.out');
    tl.set(thrOpacity, { value: 0 }, T_HIT);
    tl.set(slab.dim, { value: 0 }, T_HIT);
    tl.set(sealM.opacity, { value: 1 }, T_HIT);
    tl.set(sealM.heat, { value: 1 }, T_HIT);
    tl.fromTo(seal.scale, { x: 1.4, y: 1.4, z: 1.4 }, { x: 1, y: 1, z: 1, duration: 0.09, ease: 'expo.out', immediateRender: false }, T_HIT);
    tl.fromTo(seal.rotation, { z: 0.35 }, { z: 0, duration: 0.12, ease: 'expo.out', immediateRender: false }, T_HIT);
    tl.to(sealM.heat, { value: 0, duration: 0.22, ease: 'power2.out' }, T_HIT + 0.03);
    tl.to(sealM.intensity, { value: 1.8, duration: 0.3, ease: 'power2.out' }, T_HIT + 0.05);
    // gone before the cut to the bow: nothing left over the portrait for the hero frame
    tl.to(sealM.opacity, { value: 0, duration: 0.18, ease: 'power1.in' }, T_SEAL_OFF);
    tl.set(sigilM.heat, { value: 0.6 }, T_HIT);
    tl.to(sigilM.heat, { value: 0, duration: 0.3 }, T_HIT + 0.04);
    tl.to(sigilM.opacity, { value: 0, duration: 0.5, ease: 'power2.in' }, T_HIT + 0.04);
    // the projection tears apart and is sucked into the slab
    tl.fromTo(giant.glitch, { value: 0.8 }, { value: 0.3, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_HIT);
    tl.fromTo(giant.warp, { value: 0.9 }, { value: 0.2, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_HIT);
    // the legion's eyes flare with the stamp, then cool to embers
    tl.set(legion.eye, { value: 3.2 }, T_HIT);
    tl.to(legion.eye, { value: 0.9, duration: 0.45, ease: 'power2.out' }, T_HIT + 0.03);

    tl.call(() => {
      const core = new THREE.Vector3(0, 0.02, 0.1).applyMatrix4(g.matrixWorld);
      pillarOuter?.dispose();
      pillarCore?.dispose();
      fx.sfx('mythic_thunder', { volume: 1 });
      fx.sfx('clash_hit', { volume: 0.75, rate: 0.85 });
      fx.flash(MINT, 0.3, 0.1);
      fx.hitStop(0.085, 0.05);
      fx.shake(0.5);
      fx.fov(6);
      fx.light([core.x, core.y + 0.3, core.z + 1.7], { color: JADE, intensity: 14, duration: 0.5 });
      fx.key({ color: JADE, intensity: 0.9, angle: 0.2, duration: 0.06 });
      fx.ambience(0.3, 0.1);
      fx.post('saturation', 1.12, 0.15);
      fx.post('exposure', 1, 0.1);
      fx.post('chroma', 0.005, 0.03);
      fx.pedestalGlow(MINT, 4, 0.05);
      fx.pedestalKick(10, 1.0);
      fx.shockwave(core, { color: JADE, radius: 2.4, duration: 0.4, facing: 'camera', intensity: 2, thickness: 0.045 });
      fx.shockwave([ped.x, ped.y + 0.03, ped.z], { color: STEEL_HI, radius: 3.6, duration: 0.7, facing: 'y', intensity: 2, thickness: 0.05 });
      fx.shock(core, { strength: 0.03, duration: 0.5, radius: 0.8 });
      fx.crack([ped.x, ped.y + 0.012, ped.z], { color: JADE, radius: 1.15, duration: 0.8, intensity: 3.2, scale: 3.6 });
      // gunmetal sparks
      fx.burst({
        count: 80,
        at: core,
        spread: 0.15,
        velocity: { dir: [0, 0.3, 1], cone: Math.PI * 0.75, speed: [3.5, 9] },
        life: [0.25, 0.6],
        size: [0.025, 0.055],
        color: [GUN, STEEL_HI, '#FFFFFF'],
        gravity: 7,
        drag: 2.2,
        shape: 'spark',
        stretch: 0.07,
        hot: 0.6,
        intensity: 3,
      });
      // steel shards
      fx.burst({
        count: 26,
        at: core,
        spread: 0.3,
        velocity: { dir: [0, 0.4, 1], cone: Math.PI * 0.7, speed: [1.5, 4.5] },
        life: [0.5, 0.85],
        size: [0.035, 0.08],
        color: [GUN, STEEL, '#7C858E'],
        gravity: 9,
        drag: 1,
        shape: 'shard',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 0.95,
      });
      // emerald embers drifting up
      fx.burst({
        count: 36,
        at: core,
        spread: [0.8, 0.9, 0.3],
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.3, 1.1] },
        life: [0.45, 0.72],
        size: [0.02, 0.045],
        endScale: 0.3,
        color: [JADE, MINT, BOLT_GREEN],
        gravity: -0.4,
        drag: 0.8,
        shape: 'ember',
        intensity: 2.4,
      });
      // pressure ring of dust at the pedestal foot
      fx.burst({
        count: 22,
        at: [ped.x, ped.y + 0.06, ped.z],
        ring: { radius: [0.6, 0.8], axis: 'y' },
        velocity: { radial: [1.4, 2.4], dir: [0, 1, 0], cone: 0.2, speed: [0.05, 0.2] },
        life: [0.5, 0.8],
        size: [0.25, 0.4],
        endScale: 1.6,
        color: ['#3A4440', '#555E5A'],
        drag: 2.5,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.4,
      });
      slab.pulse(2.8, 0.7);
    }, [], T_HIT);

    // the slab is pressed back into its seat by the stamp
    tl.to(g.position, { y: rest.position.y - 0.07, z: rest.position.z - 0.12, duration: 0.06, ease: 'power4.out' }, T_HIT);
    tl.to(g.position, { y: rest.position.y, z: rest.position.z, duration: 0.42, ease: 'elastic.out(1, 0.55)' }, T_HIT + 0.06);
    tl.to(g.rotation, { x: rest.rotation.x + LEAN_FWD * 0.35, duration: 0.06, ease: 'power4.out' }, T_HIT);
    tl.to(g.rotation, { x: rest.rotation.x + LEAN_FWD * 0.75, duration: 0.3, ease: 'back.out(2)' }, T_HIT + 0.06);
    squash(ctx, tl, T_HIT, 0.1, 0.34);
    tl.call(() => fx.post('chroma', 0, 0.3), [], T_HIT + 0.08);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — «Inchinatevi»: high and wide, the whole table bows to the throne
    c.shot(S6, orbit({ target: [0, 0.75, -1.3], yaw: 0, pitch: 25, dist: 11.2, fov: 44 }), {
      to: orbit({ target: [0, 0.8, -1.2], yaw: 0, pitch: 22, dist: 10.2, fov: 44 }),
      hold: S7 - S6 + 0.05,
      ease: 'sine.inOut',
    });
    c.lightsUp(S6, { ambience: 0.34, exposure: 0.95, key: 1.1, duration: 0.3 });
    tl.call(() => {
      fx.key({ color: '#D3E9DA', angle: 0.26, duration: 0.3 });
      fx.pedestalGlow(JADE, 2, 0.4);
      fx.post('saturation', 1.0, 0.3);
    }, [], S6);
    c.stamp(T_BOW - 0.05, {
      text: 'INCHINATEVI.',
      font: 'serif',
      size: 0.1,
      y: 0.24,
      color: '#E9F5EC',
      letterSpacing: '0.16em',
      enter: 'wipe',
      hold: 0.2,
      out: 0.1,
    });
    ctx.tableSlabs.forEach((s) => {
      const p0 = s.group.position.clone();
      const r0 = s.group.rotation.clone();
      const dir = p0.x < ped.x ? 1 : -1;
      const d = Math.max(0, Math.abs(p0.x - ped.x) - 2.3) * 0.025;
      const t0 = T_BOW + d;
      tl.to(s.group.position, { y: p0.y + 0.2, duration: 0.11, ease: 'back.out(2.2)' }, t0);
      tl.to(s.group.rotation, { y: r0.y + dir * 0.36, duration: 0.11, ease: 'back.out(2.2)' }, t0);
      tl.to(s.group.rotation, { y: r0.y + dir * 0.5, duration: 0.09, ease: 'sine.inOut' }, t0 + 0.13);
      tl.to(s.group.position, { y: p0.y, duration: 0.17, ease: 'power2.in' }, t0 + 0.25);
      tl.to(s.group.rotation, { y: r0.y, duration: 0.17, ease: 'power2.in' }, t0 + 0.25);
      tl.set(s.group.position, { x: p0.x, y: p0.y, z: p0.z }, t0 + 0.43);
      tl.set(s.group.rotation, { x: r0.x, y: r0.y, z: r0.z }, t0 + 0.43);
      fx.onDispose(() => {
        s.group.position.copy(p0);
        s.group.rotation.copy(r0);
      });
    });
    tl.call(() => fx.sfx('card_place', { volume: 0.45, rate: 0.82 }), [], T_BOW + 0.27);
    // the legion dips its masks with them, then its eyes go out
    tl.to(legion.mesh.position, { y: -0.4, duration: 0.14, ease: 'back.out(2)' }, T_BOW + 0.04);
    tl.to(legion.mesh.position, { y: 0, duration: 0.2, ease: 'power2.in' }, T_BOW + 0.3);
    tl.to(legion.amt, { value: 0, duration: 0.14, ease: 'power1.in' }, S7 - 0.15);
    tl.set(legion.mesh, { visible: false }, S7);

    // S7 — the hero: low angle rising to the mythic pose; Doom raises his head
    c.shot(S7, SHOT.hero({ dist: 3.8, pitch: -10, yaw: -9, fov: 46 }), {
      to: SHOT.hero({ dist: 3.45, pitch: -6, yaw: -3, fov: 44 }),
      hold: 0.34,
      roll: -0.05,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.move(S7 + 0.36, SHOT.mythic(), T_SETTLE - S7 - 0.3, 'power2.inOut');
    tl.to(g.rotation, { x: rest.rotation.x, duration: 0.38, ease: 'power2.inOut' }, T_RAISE);
    c.heroFrame(T_HERO);
    tl.call(() => slab.sweep(0.55, 1.6), [], T_HERO + 0.3);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.call(() => {
      unHook();
      for (const m of [...runes, bandA, bandB, sigil, seal, threads, circuit, ...maskFx, legion.mesh, ...giantEyes]) fx.remove(m);
    }, [], T_END - 0.05);
  },
};

export default latverianDecree;
