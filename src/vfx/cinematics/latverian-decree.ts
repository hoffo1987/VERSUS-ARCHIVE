import * as THREE from 'three/webgpu';
import { float, vec2, vec3, uv, uniform, attribute, abs, clamp, length, mix, smoothstep, mx_noise_float } from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { Voice } from '../../engine/AudioManager';
import { reveal, settle, squash, rattle } from '../choreo';

/**
 * DECRETO LATVERIANO — Doctor Doom (Marvel). ~2.5 s (+0.45 s director prelude).
 * Regal and cold: emerald sorcery, gunmetal science. "Inchinati."
 *
 * 0.00  The throne room. The camera cranes down to a low, kneeling angle. The key light turns
 *       emerald and narrows; an arcane sigil (double ring, 24 ticks, hexagram) traces itself on
 *       the pedestal while an emerald pillar with a steel-grey core rises out of it.
 * 0.10  The crown. Twelve geometric rune glyphs (triangles, crossed circles, trigrams, a tiny
 *       Doom mask…) shoot out of the pillar and pen-trace themselves into a rotating crown above
 *       the slab, standing on a thin band of light. A second, tilted ring of ten gunmetal runes
 *       assembles around the slab and counter-rotates like an armillary.
 * 0.55  The slab rises inside the pillar as a dark silhouette, its back to us, leaning forward
 *       to look down on the kneeling viewer (this also keeps the glass from mirroring the bright
 *       ceiling at such a low camera angle).
 * 0.62  Arcane green-white lightning crackles rune→pedestal, rune→rune and rune→slab while
 *       both rings spin up.
 * 0.69  TECHNOMAGIC: the first rune→slab bolt strikes the slab's back and ignites a rune core
 *       (sorcery) out of which gunmetal circuit traces (science) run octilinearly to via pads,
 *       mirrored like armour plating — Doom's armour powering up; the next bolt lands on a pad
 *       and the whole circuit flares. At ~1.05 the slab slowly turns to face the camera (the circuit fades
 *       away with its back) and, as it comes round in the dark, two embers smoulder behind the
 *       iron mask of the portrait.
 * 1.58  Doom commands — silence. The rumble cuts, the rings stop dead (the mask rune lands
 *       front and centre), the room goes black, Doom's eyes IGNITE behind the mask (two crimson
 *       points with a hard anamorphic streak, tilted with his head) while every rune flares and
 *       throws a thin lock-on thread to a point on the slab's face; the camera crash-zooms a hair.
 * 1.67  The runes wind back… and SLAM into the slab along their threads, flattening onto the
 *       glass as they land.
 * 1.77  DECREED: hit-stop, short green flash, shockwaves, gunmetal sparks and steel shards,
 *       emerald fissures across the pedestal, the pillar is swallowed — and the runes leave the
 *       royal seal of Latveria stamped on the glass (double ring, the crown above Doom's mask,
 *       landing right over his face; his eyes keep burning through it). The stamp knocks the slab
 *       back and down; the camera punches in from above.
 * 1.83  "Inchinati." Every card already on the table pops up and bows towards the throne.
 * 1.93  The seal cools from white-hot to emerald and is gone by 2.13; the eyes go out; Doom
 *       raises his head (the slab tilts back to rest) and at 2.00 the light catches the iron
 *       mask: one cold four-point gleam on the brow with a metallic ting. Camera eases to a high
 *       throne frame; settle at 2.30 → 2.50 with the portrait clean (nothing over it after 2.15).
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

/* ── beats (timeline seconds) ────────────────────────────────────────────── */
const T_PILLAR = 0.04;
const T_A0 = 0.1;
const STAG_A = 0.034;
const T_B0 = 0.3;
const STAG_B = 0.04;
const T_REVEAL = 0.55;
const T_TURN = 1.02;
const T_FREEZE = 1.58;
const T_SLAM = 1.67;
const T_HIT = 1.77;
const T_BOW = 1.83;
const T_CALM = 1.95;
const T_GLEAM = T_CALM + 0.05;
const T_SETTLE = 2.3;
const T_END = 2.5;
/** The circuit on the slab's back fades out as the slab turns away from it. */
const T_CIRCUIT_OFF = T_TURN + 0.2;
/** Forward lean while the slab rises: Doom looks down on the kneeling viewer (and the glass stops mirroring the bright ceiling from this low camera). */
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

const CRANE: CameraPose = { position: [0, 1.45, 4.05], target: [0, 1.7, -0.55], fov: 44 };
const KNEEL: CameraPose = { position: [0, 1.16, 3.8], target: [0, 1.74, -0.55], fov: 43 };
const LOCK: CameraPose = { position: [0, 1.2, 3.58], target: [0, 1.74, -0.55], fov: 42 };
const PUNCH: CameraPose = { position: [0, 2.1, 3.3], target: [0, 1.52, -0.55], fov: 40 };
const THRONE: CameraPose = { position: [0, 2.25, 4.45], target: [0, 1.5, -0.55], fov: 41 };

/**
 * Doom's mask in his portrait (doctor-doom.webp, 640×768), mapped through the slab's cover-fit
 * window into slab-body space: the two eye slits (his head is tilted, hence EYE_TILT) and the
 * brow of the iron mask where the final gleam lands. Only used when Doom himself plays this.
 */
const EYES: readonly (readonly [number, number])[] = [
  [-0.066, -0.0415],
  [-0.02, -0.031],
];
const EYE_TILT = 0.22;
const MASK_BROW: readonly [number, number] = [-0.029, -0.005];
const FACE_FX_Z = 0.083;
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

/** Ring spin: steady, then accelerating through the lightning beat, frozen dead at T_FREEZE. */
const spinA = (T: number): number => {
  const t = Math.min(T, T_FREEZE);
  const k = Math.max(0, t - 0.6);
  return 0.55 * t + 1.05 * k * k;
};
const spinB = (T: number): number => {
  const t = Math.min(T, T_FREEZE);
  const k = Math.max(0, t - 0.6);
  return -(0.8 * t + 1.4 * k * k);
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
 * Technomagic circuit for the slab's back (slab-body units, flat in xy): a rune core (double ring,
 * inverted triangle, eye) with gunmetal traces running out of it octilinearly to via pads, mirrored
 * left/right like armour plating. Every stroke carries its own trace start (`t`), so mirrored pairs
 * draw together and each pad lights as its trace arrives.
 */
const CIRCUIT_CY = 0.05;
const CIRCUIT_RUNS: readonly (readonly [number, readonly P2[], boolean])[] = [
  [0.74, [[0, CIRCUIT_CY + 0.135], [0, 0.56]], false],
  [0.74, [[0, CIRCUIT_CY - 0.135], [0, -0.58]], false],
  [0.77, [[0.135, CIRCUIT_CY], [0.24, CIRCUIT_CY], [0.34, CIRCUIT_CY + 0.1], [0.34, 0.58]], true],
  [0.8, [[0.095, CIRCUIT_CY + 0.095], [0.17, CIRCUIT_CY + 0.17], [0.17, 0.44], [0.24, 0.51], [0.24, 0.64]], true],
  [0.83, [[0.12, CIRCUIT_CY - 0.062], [0.24, CIRCUIT_CY - 0.182], [0.24, -0.4], [0.34, -0.5], [0.34, -0.6]], true],
  [0.86, [[0.07, CIRCUIT_CY - 0.115], [0.12, CIRCUIT_CY - 0.165], [0.12, -0.52]], true],
];
const CIRCUIT_PADS: P2[] = [];
const CIRCUIT: Stroke[] = (() => {
  const cy = CIRCUIT_CY;
  const tri = [0, 1, 2].map((k): P2 => [0.085 * Math.sin((k / 3) * TWO_PI + Math.PI), cy + 0.085 * Math.cos((k / 3) * TWO_PI + Math.PI)]);
  const out: Stroke[] = [
    { ...circle(0.135, 40, 0, cy), t: 0.69 },
    { ...circle(0.09, 32, 0, cy), t: 0.7 },
    { pts: tri, closed: true, t: 0.72 },
    { ...circle(0.028, 14, 0, cy), t: 0.73 },
  ];
  for (const [t, pts, mirrored] of CIRCUIT_RUNS) {
    const sides = mirrored ? [1, -1] : [1];
    for (const sx of sides) {
      const run = pts.map((p): P2 => [p[0] * sx, p[1]]);
      const end = run[run.length - 1]!;
      out.push({ pts: run, t }, { ...circle(0.02, 12, end[0], end[1]), t: t + 0.13 });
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

const latverianDecree: CinematicDef = {
  id: 'latverian-decree',
  title: 'DECRETO LATVERIANO',
  subtitle: 'Doctor Doom — Destino non chiede: decreta',
  owner: 'doctor-doom',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character } = ctx;
    const g = slab.group;
    const ped = ctx.pedestalTop.clone();
    const CA = new THREE.Vector3(rest.position.x, rest.position.y + 0.66, rest.position.z);
    const CB = new THREE.Vector3(rest.position.x, rest.position.y + 0.06, rest.position.z);
    const AXIS_Y = 1.3;
    const Q_RING_B = new THREE.Quaternion().setFromEuler(new THREE.Euler(1.22, 0, 0.4));
    const Q_FLAT = new THREE.Quaternion().setFromAxisAngle(AX_X, -Math.PI / 2);
    const Q_FLAT_B = Q_RING_B.clone().multiply(Q_FLAT);

    /* ── materials ───────────────────────────────────────────────────────── */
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

    /* ── runes ───────────────────────────────────────────────────────────── */
    const mkMesh = (geo: THREE.BufferGeometry, mat: THREE.Material, order: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.frustumCulled = false;
      mesh.renderOrder = order;
      mesh.scale.setScalar(1e-4);
      return fx.add(mesh);
    };
    const crown = CROWN_GLYPHS.map((s, i) => mkMesh(strokeGeometry(s, 1, HW_RUNE / GA, T_A0 + i * STAG_A + 0.06), crownM.mat, 25));
    const orbit = ORBIT_GLYPHS.map((s, j) => mkMesh(strokeGeometry(s, 1, (HW_RUNE * 0.9) / GB, T_B0 + j * STAG_B + 0.05), orbitM.mat, 25));
    const runes = [...crown, ...orbit];

    // the thin bands the runes stand on (they make each ring read as a crown / an orbit)
    const bandAR = RA - GA * 0.5 * Math.sin(LEAN);
    const bandBR = RB - GB * 0.5 - 0.035;
    const bandA = mkMesh(strokeGeometry([circle(bandAR, 96)], 1, 0.009, 0.22, true), crownM.mat, 24);
    const bandB = mkMesh(strokeGeometry([circle(bandBR, 96)], 1, 0.008, 0.42, true), orbitM.mat, 24);
    bandA.quaternion.copy(Q_FLAT);
    bandB.quaternion.copy(Q_FLAT_B);

    // pedestal sigil
    const sigil = mkMesh(strokeGeometry(SIGIL, 1, 0.017, 0.0, true, 0.025), sigilM.mat, 17);
    sigil.position.set(ped.x, ped.y + 0.014, ped.z);
    sigil.scale.setScalar(1);

    // royal seal (rides on the slab, just above the glass)
    const seal = mkMesh(strokeGeometry(SEAL, 1, 0.019, T_HIT - 1, true), sealM.mat, 27);
    fx.add(seal, g);
    seal.position.set(0, 0.02, 0.078);
    seal.scale.setScalar(1);

    // technomagic circuit on the slab's back (faces the camera while the slab rises)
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
        const mesh = orbit[j]!;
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
      if (late || T < 0.2) {
        bandA.visible = false;
        bandB.visible = false;
      } else {
        const wa = windup(T, 0.1) * (1 - kk);
        const wb = windup(T, 0.08) * (1 - kk);
        bandA.visible = wa > 1e-3;
        bandB.visible = wb > 1e-3;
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

    /* ── beat 1: the throne room, the pillar, the crown ──────────────────── */
    let rumble: Voice | null = null;
    let pillarOuter: ReturnType<typeof fx.pillar> | null = null;
    let pillarCore: ReturnType<typeof fx.pillar> | null = null;
    let motes: (() => void) | null = null;
    let crownDust: (() => void) | null = null;

    tl.call(() => {
      void fx.cameraTo(CRANE, { duration: 1.05, ease: 'power2.inOut' });
      fx.key({ color: KEY_GREEN, intensity: 1.35, angle: 0.17, duration: 0.45 });
      fx.ambience(0.06, 0.5);
      fx.pedestalGlow(JADE, 3, 0.35);
      fx.haze(EMERALD, 1.1, 2.0);
      fx.post('saturation', 0.92, 0.4);
      rumble = fx.sfx('mythic_rumble', { volume: 0.7 });
    }, [], 0);

    tl.call(() => {
      pillarOuter = fx.pillar(ped, { color: JADE, radius: 0.8, height: 6.5, duration: 2.6, intensity: 0.42, swirl: 1.3 });
      pillarCore = fx.pillar(ped, { color: GUN, radius: 0.26, height: 6.5, duration: 2.6, intensity: 0.32, swirl: -2.2 });
      // backlight: the rising slab reads as a silhouette against an emerald glow
      fx.light([ped.x, 1.7, ped.z - 1.0], { color: JADE, intensity: 12, attack: 0.3, duration: 1.2, distance: 6 });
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
        duration: 1.5,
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
        duration: T_FREEZE - 0.55,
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
    }, [], 0.55);

    /* ── beat 2: the slab rises; arcane lightning ────────────────────────── */
    reveal(ctx, tl, T_REVEAL);
    tl.set(slab.dim, { value: 0.9 }, T_REVEAL - 0.001);
    tl.set(g.rotation, { x: rest.rotation.x + LEAN_FWD, y: rest.rotation.y + Math.PI, z: rest.rotation.z }, T_REVEAL - 0.001);
    tl.fromTo(
      g.position,
      { x: rest.position.x, y: rest.position.y - 0.95, z: rest.position.z },
      { x: rest.position.x, y: rest.position.y + 0.12, z: rest.position.z, duration: 1.0, ease: 'sine.inOut', immediateRender: false },
      T_REVEAL,
    );
    tl.fromTo(g.scale, { x: 0.8, y: 0.8, z: 0.8 }, { x: 1, y: 1, z: 1, duration: 1.0, ease: 'power2.out', immediateRender: false }, T_REVEAL);
    tl.to(g.rotation, { y: rest.rotation.y, duration: 0.5, ease: 'power3.inOut' }, T_TURN);
    tl.to(slab.dim, { value: 0.72, duration: 0.45, ease: 'power1.inOut' }, T_TURN);
    // the circuit goes dark as the back turns away
    tl.to(circuitM.opacity, { value: 0, duration: 0.2, ease: 'power1.in' }, T_CIRCUIT_OFF);
    tl.set(circuit, { visible: false }, T_CIRCUIT_OFF + 0.21);

    /* ── the iron mask: eyes smoulder as he turns, ignite at the freeze ──── */
    if (eyes.length > 0) {
      tl.to(eyeM.opacity, { value: 0.32, duration: 0.18, ease: 'power1.out' }, 1.34);
      tl.set(eyeM.opacity, { value: 1 }, T_FREEZE + 0.02);
      tl.fromTo(eyeM.intensity, { value: 7 }, { value: 3, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_FREEZE + 0.02);
      tl.fromTo(eyes.map((m) => m.scale), { x: 2.4 }, { x: 1, duration: 0.12, ease: 'expo.out', immediateRender: false }, T_FREEZE + 0.02);
      tl.to(eyeM.intensity, { value: 4.6, duration: 0.1, ease: 'power2.in' }, T_SLAM);
      // they keep burning through the seal, then go out before Doom raises his head
      tl.to(eyeM.opacity, { value: 0, duration: 0.16, ease: 'power2.in' }, T_BOW + 0.03);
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

    tl.call(() => {
      void fx.cameraTo(KNEEL, { duration: 0.55, ease: 'sine.inOut' });
    }, [], 1.05);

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
    type BoltKind = 'ground' | 'chain' | 'slab' | 'cross';
    const BOLTS: readonly (readonly [number, BoltKind, number, number])[] = [
      [0.62, 'ground', 3, 0],
      [0.69, 'slab', NA + 2, 0],
      [0.77, 'chain', 7, 10],
      [0.84, 'ground', 0, 0],
      [0.92, 'chain', NA + 6, NA + 8],
      [0.99, 'slab', 5, 0],
      [1.06, 'ground', 9, 0],
      [1.12, 'chain', 1, 4],
      [1.19, 'slab', NA + 4, 0],
      [1.25, 'ground', 11, 0],
      [1.31, 'cross', 6, NA + 1],
      [1.37, 'slab', NA + 9, 0],
      [1.43, 'ground', 8, 0],
      [1.49, 'cross', 2, NA + 5],
      [1.54, 'slab', NA, 0],
    ];
    BOLTS.forEach(([t, kind, a, b], n) => {
      tl.call(() => {
        g.updateWorldMatrix(true, false);
        const from = runes[a]!.position.clone();
        const to = new THREE.Vector3();
        const onBack = kind === 'slab' && t < T_CIRCUIT_OFF;
        if (kind === 'ground') pedRim(from, to);
        else if (onBack) {
          // while the back faces us the bolts feed the circuit: first the rune core, then a pad
          const hit = t < 0.8 ? ([0, CIRCUIT_CY] as const) : CIRCUIT_PADS[4]!;
          circuit.updateWorldMatrix(true, false);
          circuit.localToWorld(to.set(hit[0], hit[1], 0));
          fx.fromTo(circuitM.heat, { value: t < 0.8 ? 1 : 0.85 }, { value: 0, duration: 0.28, ease: 'power2.out' });
        } else if (kind === 'slab') to.set(rand(-0.3, 0.3), rand(-0.5, 0.5), 0.07).applyMatrix4(g.matrixWorld);
        else to.copy(runes[b]!.position);
        const steel = a >= NA && kind !== 'slab';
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
    }, [], 0.62);
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'vfx_lightning', { volume: 0.55, rate: 1.12 });
    }, [], 1.2);
    // tension: the steel orbit warms up as the spin climbs
    tl.to(orbitM.heat, { value: 0.22, duration: 0.5, ease: 'power1.in' }, 1.05);
    tl.to(crownM.heat, { value: 0.15, duration: 0.5, ease: 'power1.in' }, 1.05);

    /* ── the freeze: Doom commands ───────────────────────────────────────── */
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
      void fx.cameraTo(LOCK, { duration: 0.1, ease: 'expo.out' });
    }, [], T_FREEZE);
    tl.to([crownM.heat, orbitM.heat], { value: 0.6, duration: 0.04, ease: 'none' }, T_FREEZE);
    tl.to(thrOpacity, { value: 1, duration: 0.05, ease: 'power2.out' }, T_FREEZE);
    rattle(ctx, tl, T_FREEZE + 0.01, 0.012, 0.08, 4);

    /* ── the slam ────────────────────────────────────────────────────────── */
    tl.to([crownM.heat, orbitM.heat], { value: 1, duration: 0.1, ease: 'power2.in' }, T_SLAM);
    tl.call(() => {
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
    tl.set(thrOpacity, { value: 0 }, T_HIT);
    tl.set(slab.dim, { value: 0 }, T_HIT);
    tl.set(sealM.opacity, { value: 1 }, T_HIT);
    tl.set(sealM.heat, { value: 1 }, T_HIT);
    tl.fromTo(seal.scale, { x: 1.4, y: 1.4, z: 1.4 }, { x: 1, y: 1, z: 1, duration: 0.09, ease: 'expo.out', immediateRender: false }, T_HIT);
    tl.fromTo(seal.rotation, { z: 0.35 }, { z: 0, duration: 0.12, ease: 'expo.out', immediateRender: false }, T_HIT);
    tl.to(sealM.heat, { value: 0, duration: 0.22, ease: 'power2.out' }, T_HIT + 0.03);
    tl.to(sealM.intensity, { value: 1.8, duration: 0.3, ease: 'power2.out' }, T_HIT + 0.05);
    // gone by 2.13: nothing left over the portrait for the final ~0.35 s
    tl.to(sealM.opacity, { value: 0, duration: 0.2, ease: 'power1.in' }, T_CALM - 0.02);
    tl.set(sigilM.heat, { value: 0.6 }, T_HIT);
    tl.to(sigilM.heat, { value: 0, duration: 0.3 }, T_HIT + 0.04);
    tl.to(sigilM.opacity, { value: 0, duration: 0.5, ease: 'power2.in' }, T_HIT + 0.04);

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
      void fx.cameraTo(PUNCH, { duration: 0.12, ease: 'expo.out' });
      fx.shockwave(core, { color: JADE, radius: 2.4, duration: 0.4, facing: 'camera', intensity: 2, thickness: 0.045 });
      fx.shockwave([ped.x, ped.y + 0.03, ped.z], { color: STEEL_HI, radius: 3.6, duration: 0.7, facing: 'y', intensity: 2, thickness: 0.05 });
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
    // Doom raises his head once the decree is sealed
    tl.to(g.rotation, { x: rest.rotation.x, duration: 0.38, ease: 'power2.inOut' }, T_CALM);
    squash(ctx, tl, T_HIT, 0.1, 0.34);
    tl.call(() => fx.post('chroma', 0, 0.3), [], T_HIT + 0.08);

    /* ── "Inchinati": the cards on the table bow to the throne ───────────── */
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

    /* ── calm: the decree is sealed ──────────────────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(THRONE, { duration: 0.55, ease: 'power2.inOut' });
      fx.key({ color: '#D3E9DA', intensity: 1.15, angle: 0.26, duration: 0.5 });
      fx.ambience(0.35, 0.5);
      fx.pedestalGlow(JADE, 2, 0.5);
      slab.sweep(0.55, 1.6);
    }, [], T_CALM);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.call(() => {
      unHook();
      for (const m of [...runes, bandA, bandB, sigil, seal, threads, circuit, ...maskFx]) fx.remove(m);
    }, [], T_END - 0.05);
  },
};

export default latverianDecree;
