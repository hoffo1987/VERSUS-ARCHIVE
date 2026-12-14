import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  color,
  cos,
  dot,
  float,
  fract,
  length,
  luminance,
  max,
  mix,
  mx_noise_float,
  normalView,
  positionViewDirection,
  sin,
  smoothstep,
  step,
  texture,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { Slab } from '../../engine/SlabFactory';
import type { FxScope } from '../VFXManager';
import { SLAB } from '../../engine/layout';
import { reveal, enterFrom, settle, rattle, mixHex } from '../choreo';
import { cutscene, dollyIn, orbit, SHOT, type Apparition, legacySlab, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  SCHIOCCO DELL'INFINITO — Thanos (Marvel)                    ~6.1 s timeline
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.35 s for the slow-motion before the snap and the hit-stop)
 *
 *  The grammar: an inventory, then a verdict. Thanos does not fight — he COLLECTS, then he snaps. The cut
 *  is slow and ceremonial (long, steady shots, no focus lines, no shouting), the only violence is the
 *  silence before the click and the dust after it.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.05  CRANE, straight down on the empty pedestal, slowly turning and descending. The vault sinks
 *                into Thanos purple. The six Infinity Stones ignite one by one around the pedestal — a clock
 *                of pops seen from above, a perfect hexagon — each a faceted self-lit gem with its own
 *                coloured ribbon trail; gauntlet-gold motes spiral up. The orbit tightens and accelerates.
 *                Caption (Infinity War): «Temilo. Fuggi. Il destino arriva comunque.»
 *                SFX: vfx_cosmic, six soft rising ticks.
 *  S2 1.05–1.95  FRONTAL, LOW, pushing in · THE GAUNTLET. A gold rail draws the plate outline of the Infinity
 *                Gauntlet in mid-air (wrist → thumb → the four knuckles → outer edge) and the stones break
 *                orbit and *click* into its sockets in the order Thanos took them — Power (Xandar), Space,
 *                Reality, Soul, Time… a held beat… and the Mind Stone, last and biggest, into the back of
 *                the hand: a heavy mechanical lock, five arcs surge from it to the other stones.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.95–2.88  WIDE, LOW, from the players' side · THE MAD TITAN. The room dies; Thanos himself coalesces
 *                out of the cosmic haze behind the pedestal — a towering duotone poster (violet-black
 *                shadows, gauntlet-gold light: the helmet and armour burn gold) — the completed Gauntlet
 *                glowing small in front of him like a weapon on display. The table trembles. Fighting-game
 *                cut-in on the helmeted face and the purple chin, «TITANO FOLLE».
 *                Caption (Endgame): «Io sono inevitabile.»  SFX: clash_standoff, mythic_rumble.
 *  S4 2.88–3.36  EXTREME CLOSE on the Gauntlet, dutch · THE SNAP. Dead silence: the room lights die, the stones
 *                quiver and burn brighter, gold sparks are sucked into the hand. SPEED RAMP 0.28× as the six
 *                stones leave their sockets and streak into the raised fist of the (still hidden) portrait…
 *            3.34  SNAP (sfxKey mythic_snap). A white-gold flash, a hit-stop that freezes a six-coloured star
 *                of rays on the fist, the slab materialising in gold light with a gold afterimage.
 *  S5 3.36–4.66  BLOWN BACK to the table (continuous move) · PERFECTLY BALANCED. A gold ring sweeps the table:
 *                every other slab — perfectly balanced — fades to a grey husk behind a burning ember front
 *                and blows away as dust («Mr. Stark… non mi sento tanto bene»); the survivors flinch. In the
 *                back, the giant Thanos disintegrates too: his poster crumbles into ~1600 instanced flakes
 *                that keep their colour, flare ember-orange and drift away on the wind — the iconic snap
 *                dust, done in-engine. Then the balance is restored: a gold ring contracts into the pedestal
 *                and every husk it crosses is swept clean. (Empty table: a medium hero shot where the left
 *                half of Thanos's own slab turns to ash and comes back.)
 *
 *  III · HERO FRAME
 *  S6 4.66–6.14  LOW HERO ANGLE rising to the mythic pose. heroFrame + title at 4.74; ash still drifts in the
 *                dark behind the slab; the six stones glint one after another on the portrait's raised fist.
 *                settle 5.94 → 6.14.
 *
 *  Source nods: the six Infinity Stones in their colours and in the order Thanos collected them, the Mind
 *  Stone last · the Gauntlet assembling, socket by socket · «Dread it. Run from it. Destiny arrives all the
 *  same.» · «I am inevitable.» · the Mad Titan · the Snap · the dust of the Decimation, half of everything,
 *  «perfectly balanced, as all things should be» · and, of course, the balance coming back.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;

/* palette */
const PURPLE = '#7B4FA2';
const PURPLE_LIGHT = '#A274D6';
const VOID_VIOLET = '#1C0B33';
const GOLD = '#F2C230';
const GOLD_HOT = '#FFE7A6';
const GOLD_DEEP = '#C8902A';
const SNAP_WHITE = '#FFF2D2';
const EMBER = '#FFA640';
const ASH = '#4F4741';
const ASH_FLAKE = '#5E544B';
const DUST = ['#3A322B', '#4E433A', '#2C2621', '#6B5E52', '#A8977F', '#C2B39D'] as const;
const SMOKE = ['#8A7D70', '#6A5F55', '#A39686'] as const;
/** the hero's ash is seen against the dark vault: lighter flakes */
const HERO_DUST = ['#6B5E52', '#8A7D70', '#A8977F', '#C2B39D', '#4E433A'] as const;

/* the six stones, thumb → pinky (left → right, like the portrait's fist): orbit slot (around the
   ring), size, the order Thanos took them in, their socket on the mid-air Gauntlet and the knuckle
   they end up glinting on (slab-local coords of Thanos's raised fist). */
interface StoneDef {
  color: string;
  slot: number;
  size: number;
  /** Infinity War order: Power (Xandar), Space, Reality, Soul, Time — the Mind Stone last. */
  take: number;
  /** Gauntlet socket (x right, y up, before HAND scaling) around the centre of the formation. */
  hand: readonly [number, number];
  knuckle: readonly [number, number];
}
const STONES: readonly StoneDef[] = [
  { color: '#FF8A1F', slot: 0, size: 1, take: 3, hand: [-0.48, -0.15], knuckle: [0.13, 0.275] }, // soul — thumb
  { color: '#FF2E2E', slot: 2, size: 1, take: 2, hand: [-0.22, 0.16], knuckle: [0.175, 0.342] }, // reality — index
  { color: '#2F7BFF', slot: 1, size: 1, take: 1, hand: [0.02, 0.23], knuckle: [0.215, 0.352] }, // space — middle
  { color: '#FFD21F', slot: 4, size: 1.3, take: 5, hand: [0.13, -0.1], knuckle: [0.205, 0.27] }, // mind — back of the hand
  { color: '#A346FF', slot: 5, size: 1, take: 0, hand: [0.26, 0.21], knuckle: [0.255, 0.34] }, // power — ring
  { color: '#2BE06C', slot: 3, size: 1, take: 4, hand: [0.48, 0.12], knuckle: [0.29, 0.318] }, // time — pinky
];
const MIND_TAKE = 5;
/** Thanos's raised fist on the portrait (slab-local). */
const FIST = [0.21, 0.3] as const;

/* Thanos's portrait (public/assets/portraits/thanos.webp, 640 × 768): the helmeted face — eyes at ≈ (300, 140) px,
   helmet crest at y ≈ 70, the purple chin at y ≈ 235 — framed whole for the cut-in. */
const FACE_FOCUS = [0.468, 0.196] as const;

/* the mid-air Gauntlet: scale of the formation, how much its sides curve back around the slab, and
   the plate outline the gold rail draws (wrist → thumb → the four knuckles → outer edge → open cuff) */
const HAND = 1.18;
const HAND_WRAP = 0.14;
const RAIL_OUTLINE: readonly (readonly [number, number])[] = [
  [-0.12, -0.44],
  [-0.38, -0.32],
  [-0.48, -0.15],
  [-0.38, 0.04],
  [-0.22, 0.16],
  [0.02, 0.23],
  [0.26, 0.21],
  [0.48, 0.12],
  [0.55, -0.1],
  [0.46, -0.34],
  [0.22, -0.46],
];

/* ── beats (timeline seconds; the director's prelude comes before 0) ─────────────────────────── */
const T_S2 = 1.05;
const T_S3 = 1.95;
const T_S4 = 2.88;
const T_IGNITE = 0.06;
const IGNITE_STEP = 0.075;
const T_LINE = 1.12;
const LINE_STEP = 0.075;
const LINE_DUR = 0.17;
/** the beat of held breath before the Mind Stone, the last one, goes in */
const MIND_GAP = 0.08;
/** Start of a stone's flight into its socket. */
const lineT = (take: number): number => T_LINE + take * LINE_STEP + (take === MIND_TAKE ? MIND_GAP : 0);
const T_APPARITION = 1.98;
const T_CUTIN = 2.36;
const T_LINE2 = 2.56;
const T_PAUSE = 2.9;
const T_RAMP = 3.08;
const T_CONVERGE = 3.16;
const T_SNAP = 3.34;
const HIT_STOP = 0.1;
/**
 * First timeline instant that is safely past the hit-stop: the snap tick itself can overshoot
 * T_SNAP by up to a frame (~0.017 s) before the 3 % time-scale applies, so anything closer to
 * T_SNAP would fire in the same tick, under the freeze.
 */
const T_AFTER = T_SNAP + 0.02;
const T_RING = T_SNAP + 0.1;
/** Close-up hold on the materialising slab before the camera is blown back. */
const T_BLOWN = T_SNAP + 0.14;
const BLOWN_DUR = 0.5;
/** S5b: hard cut from the decimation (giant + table) to the table seen from above: the husks, then the balance. */
const T_S5B = 4.0;
const CRUMBLE = 0.34;
const DUST_STEPS = 6;
const T_RESTORE = T_SNAP + 0.72;
const RESTORE = 0.24;
const T_S6 = 4.66;
const T_HERO = 4.74;
/* the glints finish early enough that the last ~0.3 s show a clean slab */
const T_GLINT = 5.06;
const GLINT_STEP = 0.034;
const T_SETTLE = 5.94;

/* the giant: fades in over APP_IN, holds until the snap, then crumbles to dust over APP_OUT */
const APP_IN = 0.55;
const APP_OUT = 0.85;
const APP_HOLD = T_SNAP + 0.02 - T_APPARITION - APP_IN;
const T_APP_OUT = T_APPARITION + APP_IN + APP_HOLD;
// low enough that the helmet crest and the raised fist keep their headroom under the top bar (S3, S5)
const APP_AT = [0.1, 2.95, -4.0] as const;
const APP_H = 6.6;
const FLAKES_N = 1600;
/** seconds a flake lives once it has broken off */
const FLAKE_LIFE = 1.05;

/* the table-wide ring: expansion law shared by the ring mesh, the jolts and the crumbles */
const RING_R = 11;
const RING_DUR = 0.66;
/** Seconds for the (power2.out) ring of radius RING_R to reach distance d. */
const ringArrival = (d: number): number => RING_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / RING_R)));
/* …and the balancing ring that contracts back into the pedestal (power1.in: r = R0 − (R0 − R1)·x²) */
const BACK_R0 = 8.6;
const BACK_R1 = 0.6;
const BACK_DUR = 0.32;
const backArrival = (d: number): number => BACK_DUR * Math.sqrt(Math.min(1, Math.max(0, (BACK_R0 - d) / (BACK_R0 - BACK_R1))));

/* empty-table variant: Thanos's own slab is halved */
const HERO_RING_R = 3.6;
const HERO_BACK_R0 = 3.4;
const HERO_BACK_R1 = 0.7;
const HERO_BACK_DUR = 0.28;
const T_HERO_CRUMBLE = T_BLOWN + 0.1;
const HERO_CRUMBLE = 0.36;
const HERO_STEPS = 6;
const T_HERO_RESTORE = T_RESTORE + HERO_BACK_DUR * 0.86;
const HERO_WIND = [-1, 0.38, 0.22] as const;

/* camera */
/** Empty table: a medium hero shot from the left-front, room on the left for the ash to blow into. */
const HERO_MED: CameraPose = { position: [-0.95, 2.2, 4.55], target: [-0.5, 1.28, -0.55], fov: 40 };

const TAU = Math.PI * 2;
const ORBIT_TILT = 0.36;
const COS_T = Math.cos(ORBIT_TILT);
const SIN_T = Math.sin(ORBIT_TILT);

interface Stone {
  def: StoneDef;
  group: THREE.Group;
  core: THREE.Mesh;
  halo: THREE.Mesh;
  socket: THREE.Mesh;
  inten: FU;
  arcPos: THREE.Vector3;
  phase: number;
  spinX: number;
  spinY: number;
  /** ignition scale (tweened) */
  s: number;
  /** orbit → line-up arc blend (tweened) */
  k: number;
}

/** Uniforms of one ash husk (all husks share one shader program: no per-husk constants). */
interface Husk {
  front: FU;
  fade: FU;
  edgeInt: FU;
  edgeCol: CU;
  seed: FU;
  /** 1: the front runs right → left in uv (left half of the table), 0: left → right. */
  flip: FU;
  /** ash opacity multiplier (victims sit on a dimmed slab; the hero's ash must cover a lit one) */
  ashK: FU;
}

interface Victim extends Husk {
  slab: Slab;
  d0: number;
  tc: number;
  tr: number;
  dist: number;
  x: number;
  z: number;
  /** -1 left half of the table, +1 right half: the front runs from the inner edge outwards. */
  side: number;
  mesh: THREE.Mesh | null;
}

const makeHuskUniforms = (side: number, ashK: number): Husk => ({
  front: uniform(-0.35) as FU,
  fade: uniform(0) as FU,
  edgeInt: uniform(3) as FU,
  edgeCol: uniform(new THREE.Color(EMBER)) as CU,
  seed: uniform(Math.random() * 40) as FU,
  flip: uniform(side < 0 ? 1 : 0) as FU,
  ashK: uniform(ashK) as FU,
});

/** A faceted, self-lit gem with a soft camera-facing halo. */
function makeStone(def: StoneDef, i: number, socket: THREE.Mesh): { stone: Stone; mats: THREE.Material[] } {
  const col = uniform(new THREE.Color(def.color));
  const inten = uniform(3.2) as FU;
  const coreMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending });
  const f = abs(dot(normalView, positionViewDirection));
  coreMat.colorNode = col.mul(inten).mul(f.mul(0.8).add(0.35)).add(vec3(1, 1, 1).mul(f.pow(9.0)).mul(inten.mul(0.6)));
  const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.062, 0), coreMat);
  core.renderOrder = 23;
  core.frustumCulled = false;
  const haloMat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  haloMat.colorNode = col.mul(inten.mul(0.5));
  haloMat.opacityNode = smoothstep(0.5, 0.0, length(uv().sub(0.5))).pow(2.2).mul(0.85);
  const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
  halo.scale.setScalar(0.32);
  halo.renderOrder = 22;
  halo.frustumCulled = false;
  const group = new THREE.Group();
  group.add(halo, core);
  group.scale.setScalar(1e-4);
  group.visible = false;
  return {
    stone: {
      def,
      group,
      core,
      halo,
      socket,
      inten,
      arcPos: new THREE.Vector3(),
      phase: (def.slot / 6) * TAU,
      spinX: 1.6 + i * 0.37,
      spinY: 2.4 - i * 0.21,
      s: 0,
      k: 0,
    },
    mats: [coreMat, haloMat],
  };
}

/** Ash husk + burning front laid over a slab face (alpha blended, HDR edge). One program for all. */
function makeHusk(h: Husk): { mesh: THREE.Mesh; mat: THREE.Material } {
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const u = uv();
  // across = 0 on the edge the front starts from, 1 on the opposite edge
  const across = mix(u.x, float(1).sub(u.x), h.flip);
  const rag = mx_noise_float(vec3(u.x.mul(4.0), u.y.mul(7.0), h.seed))
    .mul(0.2)
    .add(mx_noise_float(vec3(u.x.mul(17.0), u.y.mul(23.0), h.seed.add(5.0))).mul(0.06));
  const d = across.add(rag).sub(h.front);
  const edge = smoothstep(0.075, 0.0, abs(d));
  const behind = smoothstep(0.015, -0.05, d);
  const speck = mx_noise_float(vec3(u.x.mul(46.0), u.y.mul(70.0), h.seed.add(11.0))).mul(0.5).add(0.5);
  const ash = behind.mul(speck.mul(0.35).add(0.55)).mul(h.ashK).min(1.0);
  mat.colorNode = mix(color(ASH), h.edgeCol.mul(h.edgeInt), edge);
  mat.opacityNode = max(ash, edge.mul(0.95)).mul(h.fade);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SLAB.W, SLAB.H), mat);
  mesh.position.set(0, 0, SLAB.D / 2 + 0.02);
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/** A flat gold ring of constant world width whose radius is driven by `radius` (contracting sweep). */
function makeBackRing(r0: number, radius: FU, opacity: FU): { mesh: THREE.Mesh; mat: THREE.Material } {
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const size = r0 * 2 + 0.6;
  const r = length(uv().sub(0.5)).mul(size);
  const band = smoothstep(0.16, 0.0, abs(r.sub(radius)));
  const wake = smoothstep(radius.add(0.9), radius, r).mul(smoothstep(radius.sub(0.05), radius.add(0.05), r)).mul(0.25);
  mat.colorNode = color(GOLD_HOT).mul(2.6);
  mat.opacityNode = band.add(wake).mul(opacity);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/** The gold rail of the line-up: a thin tube that draws itself on (uv.x runs along it). */
function makeRail(points: THREE.Vector3[], draw: FU, opacity: FU, inten: FU): { mesh: THREE.Mesh; mat: THREE.Material } {
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 90, 0.0065, 6, false);
  const mat = new THREE.MeshBasicNodeMaterial({
    transparent: true,
    depthWrite: false,
    fog: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
  });
  const x = uv().x;
  const drawn = smoothstep(draw, draw.sub(0.035), x);
  const head = smoothstep(0.05, 0.0, abs(x.sub(draw)));
  const ends = smoothstep(0.0, 0.08, x).mul(smoothstep(1.0, 0.92, x));
  mat.colorNode = color(GOLD_HOT).mul(inten.add(head.mul(3.0)));
  mat.opacityNode = max(drawn.mul(0.8), head).mul(ends).mul(opacity);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  return { mesh, mat };
}

/* ── THE TITAN'S GRADE ──────────────────────────────────────────────────────────────────────────
   The kit's duotone thresholds linear luminance, and this portrait is a dark painting (linear luma:
   face ≈ 0.23, armour-blue body ≈ 0.09): it would come out as a black hole with a gold rim. So the
   giant is regraded here, in a display-gamma tritone — void-violet shadows, Thanos-purple mids,
   gauntlet-gold lights — with 30 % of the painting's own colour folded back in (the gold helmet
   stays gold, the chin stays purple: he must be recognisable at a glance). Shared by the giant and
   by every dust flake he crumbles into.                                                           */
const TRI_SH = '#0E0620';
const TRI_MID = '#5A2E92';
const TRI_HI = '#FFD27A';

type V3N = THREE.Node<'vec3'>;
type F1N = THREE.Node<'float'>;

function titanGrade(rgb: V3N, negative: FU, inten: FU) {
  const src = rgb.max(0.0).pow(vec3(0.4545, 0.4545, 0.4545));
  const disp = mix(src, vec3(1, 1, 1).sub(src), negative);
  const g = luminance(disp);
  const k = smoothstep(0.1, 0.88, g);
  const lo = mix(color(TRI_SH), color(TRI_MID), smoothstep(0.0, 0.52, k));
  const tri = mix(lo, color(TRI_HI), smoothstep(0.48, 1.0, k));
  return mix(tri, disp.mul(1.1), 0.3).mul(inten);
}

/**
 * Dissolve field of the giant at image point (u, v) (uv: v up). `crumble` 0: the kit's 'noise' blotches
 * (he coalesces out of the cosmos, everywhere at once); 1: the Decimation — he turns to dust from the raised
 * fist (upper right) down to the lower left, the front frayed by the same noise.
 */
function dissolveField(u: F1N, v: F1N, crumble: FU) {
  const n1 = mx_noise_float(vec3(u.mul(6.0), v.mul(8.0), 2.3)).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(u.mul(19.0), v.mul(23.0), 7.1)).mul(0.5).add(0.5);
  const noise = n1.mul(0.75).add(n2.mul(0.25));
  const lin = u.sub(0.5).mul(0.45).add(v.sub(0.5).mul(0.89)).add(0.5);
  return mix(noise, lin.mul(0.66).add(noise.mul(0.34)), crumble);
}

/**
 * Regrade the kit's apparition (duotone program) with the titan tritone and give it its own dissolve
 * (see dissolveField), keeping the kit's frame (oval feather, foot fade), timing and uniforms. The burning
 * edge of the dissolve is a thin ember line (embers, not electricity: this is ash). Returns the `crumble`
 * switch (flip it to 1 while he is fully materialised).
 */
function regradeGiant(app: Apparition, tex: THREE.Texture): FU {
  const crumble = uniform(0) as FU;
  const m = app.mesh.material as THREE.MeshBasicNodeMaterial;
  const q = uv();
  const px = texture(tex, q);
  const field = dissolveField(q.x, q.y, crumble);
  const dv = app.reveal.mul(1.24).sub(0.12).sub(field);
  const vis = smoothstep(0.0, 0.035, dv);
  const on = step(app.reveal, 0.999).mul(step(0.001, app.reveal));
  const edge = smoothstep(0.05, 0.0, abs(dv.sub(0.015))).mul(on);
  const e = length(q.sub(0.5).mul(1.95));
  const frame = smoothstep(1.0, 0.5, e).mul(smoothstep(0.0, 0.2, q.y));
  const edgeCol = mix(app.colorB, color(EMBER), crumble);
  m.colorNode = titanGrade(px.rgb, app.negative, app.intensity).add(edgeCol.mul(edge).mul(app.intensity.mul(mix(float(3.2), float(2.2), crumble))));
  m.opacityNode = vis.mul(frame).add(edge.mul(frame)).clamp(0.0, 1.0).mul(app.opacity);
  m.needsUpdate = true;
  return crumble;
}

/* ── THE DUST OF THE SNAP: the giant crumbles into instanced flakes ──────────────────────────────
   One merged quad soup (FLAKES_N quads, 4 vertices each) sampled over the visible frame of the
   apparition. Each flake carries its point of the portrait (u, v), a seed and a size; the shader
   recomputes the apparition's own 'noise' dissolve field at that point and solves the moment the
   apparition's power2.in dissolve front uncovers it, so a flake breaks off EXACTLY where (and when)
   the giant's poster burns away under it. It keeps the poster's duotone colour, flares ember-orange
   as it detaches, tumbles, cools to ash and drifts off on the wind. Everything runs on one uniform
   clock (timeline-driven: it follows the hit-stop), zero CPU work per frame.                        */
interface AshSwarm {
  mesh: THREE.Mesh;
  /** 0 at the start of the apparition's dissolve, 1 at its end (keep going to let the last flakes fly). */
  clock: FU;
}

function makeAshSwarm(fx: FxScope, app: Apparition, tex: THREE.Texture, crumble: FU): AshSwarm {
  const clock = uniform(0) as FU;
  const W = app.width;
  const H = app.height;
  const corners = [
    [-0.5, -0.5],
    [0.5, -0.5],
    [0.5, 0.5],
    [-0.5, 0.5],
  ] as const;
  const pos = new Float32Array(FLAKES_N * 4 * 3);
  const corner = new Float32Array(FLAKES_N * 4 * 2);
  const flake = new Float32Array(FLAKES_N * 4 * 4);
  const index = new Uint16Array(FLAKES_N * 6);
  let n = 0;
  let guard = 0;
  while (n < FLAKES_N && guard++ < FLAKES_N * 20) {
    const u = Math.random();
    const v = Math.random();
    // inside the apparition's oval feather and above its foot fade (where it actually shows)
    if (Math.hypot((u - 0.5) * 1.95, (v - 0.5) * 1.95) > 0.9 || v < 0.13) continue;
    const seed = Math.random();
    const size = 0.045 + Math.random() * Math.random() * 0.1;
    for (let k = 0; k < 4; k++) {
      const vi = n * 4 + k;
      pos[vi * 3] = (u - 0.5) * W;
      pos[vi * 3 + 1] = (v - 0.5) * H;
      corner[vi * 2] = corners[k]![0];
      corner[vi * 2 + 1] = corners[k]![1];
      flake[vi * 4] = u;
      flake[vi * 4 + 1] = v;
      flake[vi * 4 + 2] = seed;
      flake[vi * 4 + 3] = size;
    }
    const b = n * 4;
    index.set([b, b + 1, b + 2, b, b + 2, b + 3], n * 6);
    n++;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('corner', new THREE.BufferAttribute(corner, 2));
  geo.setAttribute('flake', new THREE.BufferAttribute(flake, 4));
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);

  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const fl = attribute('flake', 'vec4');
  const cn = attribute('corner', 'vec2');
  const fu = fl.x;
  const fv = fl.y;
  const seed = fl.z;
  // the apparition's 'noise' dissolve field at this point
  const field = dissolveField(fu, fv, crumble);
  // reveal(x) = 1 − x² (power2.in to 0), front = reveal·1.24 − 0.12 → the flake is uncovered at x = √(1 − (field + 0.12)/1.24)
  const xd = float(1).sub(field.add(0.12).div(1.24)).clamp(0.0, 1.0).sqrt();
  const age = clock.sub(xd).mul(APP_OUT);
  const live = step(0.0, age);
  const a = age.max(0.0);
  const s1 = seed.mul(TAU);
  const sp = fract(seed.mul(7.13));
  // the wind of the Decimation: off to the left, rising, towards the players
  const speed = sp.mul(1.5).add(1.4);
  const drift = vec3(-1.0, 0.42, 0.34).mul(a.mul(speed).add(a.mul(a).mul(1.6)));
  const swirl = vec3(sin(a.mul(5.0).add(s1)).mul(0.28), cos(a.mul(4.3).add(s1.mul(1.7))).mul(0.22), sin(a.mul(3.1).add(s1)).mul(0.18)).mul(
    a.min(1.0),
  );
  const base = vec3(fu.sub(0.5).mul(W), fv.sub(0.5).mul(H), 0.04);
  const ang = s1.add(a.mul(sp.sub(0.5).mul(16.0)));
  const tumble = cos(a.mul(fract(seed.mul(3.7)).mul(9.0).add(3.0)).add(s1.mul(3.0))).mul(0.65).add(0.35);
  const shrink = float(1).sub(smoothstep(0.3, FLAKE_LIFE, a).mul(0.55));
  const qx = cn.x.mul(tumble);
  const qy = cn.y;
  const rot = vec2(qx.mul(cos(ang)).sub(qy.mul(sin(ang))), qx.mul(sin(ang)).add(qy.mul(cos(ang))));
  const quad = vec3(rot.x, rot.y, 0).mul(fl.w.mul(shrink).mul(live));
  mat.positionNode = base.add(drift).add(swirl).add(quad);

  // the poster's colour at that point → a brief ember flare → cooling ash
  const px = texture(tex, vec2(fu, fv));
  const tone = titanGrade(px.rgb, app.negative, app.intensity);
  const hot = smoothstep(0.2, 0.0, a);
  const cool = smoothstep(0.12, 0.8, a);
  mat.colorNode = mix(mix(tone, color(ASH_FLAKE), cool.mul(0.65)), color(EMBER).mul(2.4), hot.mul(0.5));
  const soft = smoothstep(0.5, 0.32, max(abs(cn.x), abs(cn.y)));
  mat.opacityNode = live.mul(smoothstep(FLAKE_LIFE, FLAKE_LIFE * 0.4, a)).mul(soft.mul(0.25).add(0.75)).mul(app.opacity).mul(0.95);

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'thanos-snap-dust';
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, clock };
}

const infinitySnap: CinematicDef = {
  id: 'infinity-snap',
  title: "SCHIOCCO DELL'INFINITO",
  subtitle: 'Thanos — perfettamente bilanciato, come ogni cosa dovrebbe essere',
  owner: 'thanos',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, rest, character, pedestalTop } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);

    /* key points */
    const restM = new THREE.Matrix4().compose(rest.position, new THREE.Quaternion().setFromEuler(rest.rotation), new THREE.Vector3(1, 1, 1));
    const fist = legacySlab(ctx.slab, FIST);
    const F = new THREE.Vector3(fist[0], fist[1], 0.09).applyMatrix4(restM);
    const C = new THREE.Vector3(pedestalTop.x, 1.1, pedestalTop.z);
    /** centre of the line-up arc, in front of the slab */
    const A = new THREE.Vector3(0.03, F.y - 0.08, rest.position.z + 0.62);
    const AV = [A.x, A.y, A.z] as const;
    // the snap light hangs well in front of the glass: a pool light a few cm from the clear-coated
    // face overflows the half-float scene buffer (Inf → NaN bloom → black frame)
    const FL = new THREE.Vector3(F.x, F.y, F.z + 1.1);
    const ringAt = [pedestalTop.x, 0.135, pedestalTop.z] as const;
    const camQ = fx.camera.quaternion;
    const tmp = new THREE.Vector3();
    const handPoint = (hx: number, hy: number, out: THREE.Vector3): THREE.Vector3 =>
      out.set(A.x + hx * HAND, A.y + hy * HAND, A.z - HAND_WRAP * hx * hx * 4);

    /* ── shots ─────────────────────────────────────────────────────────────────────────── */
    const S1_A = orbit({ target: [0, 0.95, -0.55], yaw: -48, pitch: 77, dist: 5.4, fov: 44 });
    const S1_B = orbit({ target: [0, 1.05, -0.55], yaw: -8, pitch: 64, dist: 4.5, fov: 42 });
    const S2_A = orbit({ target: AV, yaw: -16, pitch: -9, dist: 3.5, fov: 40 });
    const S2_B = orbit({ target: [A.x, A.y + 0.04, A.z], yaw: -5, pitch: -5, dist: 2.55, fov: 38 });
    const S3_A = orbit({ target: [0, 2.85, -1.9], yaw: 10, pitch: -3, dist: 8.4, fov: 50 });
    const S3_B = orbit({ target: [0, 3.05, -1.9], yaw: 3, pitch: -2, dist: 7.8, fov: 50 });
    const S4_A = orbit({ target: [A.x + 0.08, A.y, A.z - 0.25], yaw: 27, pitch: -8, dist: 2.35, fov: 36 });
    const S4_B = orbit({ target: [A.x + 0.1, A.y + 0.04, A.z - 0.32], yaw: 16, pitch: -5, dist: 1.95, fov: 34 });
    const S5_A = orbit({ target: [0, 2.25, -1.6], yaw: -7, pitch: 6, dist: 9.4, fov: 52 });
    const S5_B = orbit({ target: [0, 2.3, -1.6], yaw: -11, pitch: 7, dist: 9.9, fov: 52 });
    const S6_A = SHOT.hero({ yaw: 9, pitch: -9, dist: 3.9, fov: 44 });

    /* ── the six stones, their gold sockets and the gauntlet rail ───── */
    const socketGlow = fx.glowMaterial({ color: GOLD, intensity: 2.2, opacity: 0 });
    const socketGeo = new THREE.TorusGeometry(0.088, 0.0075, 6, 40);
    const stones: Stone[] = [];
    STONES.forEach((def, i) => {
      const socket = new THREE.Mesh(i === 0 ? socketGeo : socketGeo.clone(), socketGlow.material);
      socket.renderOrder = 22;
      socket.frustumCulled = false;
      const { stone, mats } = makeStone(def, i, socket);
      for (const m of mats) fx.track(m);
      handPoint(def.hand[0], def.hand[1], stone.arcPos);
      socket.position.copy(stone.arcPos);
      socket.lookAt(S2_B.position[0], S2_B.position[1], S2_B.position[2]);
      socket.scale.setScalar(1e-3);
      fx.add(stone.group);
      fx.add(socket);
      stones.push(stone);
    });
    const railDraw = uniform(0) as FU;
    const railOpacity = uniform(1) as FU;
    const railInten = uniform(2.2) as FU;
    const railPts: THREE.Vector3[] = [];
    for (const [hx, hy] of RAIL_OUTLINE) railPts.push(handPoint(hx, hy, new THREE.Vector3()));
    const mind = stones.find((st) => st.def.take === MIND_TAKE)!;
    const orb = { angle: 0, radius: 1.55, quiver: 0, converge: 0, glow: 1 };
    const stoneUpdate = (dt: number, t: number): void => {
      for (let i = 0; i < stones.length; i++) {
        const st = stones[i]!;
        const a = orb.angle + st.phase;
        const cx = Math.cos(a) * orb.radius;
        const cz = Math.sin(a) * orb.radius;
        const bob = Math.sin(t * 2.6 + st.phase * 2.0) * 0.05;
        let x = C.x + cx;
        let y = C.y + bob * COS_T - cz * SIN_T;
        let z = C.z + bob * SIN_T + cz * COS_T;
        const k = st.k;
        x += (st.arcPos.x - x) * k;
        y += (st.arcPos.y - y) * k;
        z += (st.arcPos.z - z) * k;
        const q = orb.quiver;
        if (q > 0) {
          x += Math.sin(t * 71 + st.phase * 13) * q;
          y += Math.sin(t * 83 + st.phase * 7) * q;
        }
        const c2 = orb.converge;
        x += (F.x - x) * c2;
        y += (F.y - y) * c2;
        z += (F.z - z) * c2;
        st.group.position.set(x, y, z);
        st.group.scale.setScalar(Math.max(1e-4, st.s * st.def.size * (1 - c2 * 0.55)));
        st.core.rotation.x += dt * st.spinX;
        st.core.rotation.y += dt * st.spinY;
        st.halo.quaternion.copy(camQ);
        st.inten.value = 3.2 * orb.glow;
      }
    };
    let unhook: (() => void) | null = null;
    const trailStops: ((fade?: number) => void)[] = [];
    /** each stone's ignition trail, stopped as it clicks into its socket */
    const ignTrail = new Map<Stone, (fade?: number) => void>();

    /* ── table slabs: every other one (sorted across the table) is snapped ── */
    const placed = ctx.tableSlabs.map((s) => ({ s, p: s.group.getWorldPosition(new THREE.Vector3()) }));
    placed.sort((a, b) => a.p.x - b.p.x || a.p.z - b.p.z);
    // ceil(n / 2) victims: a lone slab on the table is always snapped
    const parity = placed.length % 2 === 1 || Math.random() < 0.5 ? 0 : 1;
    const victims: Victim[] = [];
    const survivors: { s: Slab; t: number }[] = [];
    placed.forEach(({ s, p }, i) => {
      const dist = Math.hypot(p.x - ringAt[0], p.z - ringAt[2]);
      const t = T_RING + ringArrival(dist);
      if (i % 2 === parity) {
        const side = p.x < 0 ? -1 : 1;
        victims.push({ ...makeHuskUniforms(side, 1), slab: s, d0: s.dim.value, tc: t, tr: 0, dist, x: p.x, z: p.z, side, mesh: null });
      } else survivors.push({ s, t });
    });
    const tableMode = victims.length > 0;
    // the balance is restored from the outside in
    for (const v of victims) v.tr = Math.max(T_RESTORE + backArrival(v.dist), v.tc + CRUMBLE + 0.04);
    fx.onDispose(() => {
      for (const v of victims) v.slab.dim.value = v.d0;
    });
    // empty table: Thanos's own slab is the one halved (left half, front from the left edge inwards)
    const hero: Husk | null = tableMode ? null : makeHuskUniforms(1, 1.35);
    let heroMesh: THREE.Mesh | null = null;
    // per-victim dust budget: a late-draft table (7 victims) must stay inside the alpha pool
    const dustK = Math.min(1, 4 / Math.max(1, victims.length));
    const FLAKES = Math.max(4, Math.round(14 * dustK));

    /**
     * Blow-back framing around the victims (with room on their outer side for the dust): wide for a
     * spread table, medium-wide and panned towards them for 1–2 close ones. The hero is pulled into
     * the shot only when that still fits a medium-wide frame — the crumble must read big.
     */
    const framing = (): CameraPose => {
      let vMin = Infinity;
      let vMax = -Infinity;
      let maxZ = -1;
      let sumZ = 0;
      for (const v of victims) {
        sumZ += v.z;
        vMin = Math.min(vMin, v.x - (v.side < 0 ? 1.7 : 0.8));
        vMax = Math.max(vMax, v.x + (v.side > 0 ? 1.7 : 0.8));
        maxZ = Math.max(maxZ, v.z);
      }
      const MAX_W = 7.8;
      const minX = Math.min(vMin, Math.max(-0.75, vMax - MAX_W));
      const maxX = Math.max(vMax, Math.min(0.75, vMin + MAX_W));
      const cx = (minX + maxX) / 2;
      const halfW = Math.max(2.6, (maxX - minX) / 2 + 0.55);
      const aspect = Math.max(1, fx.camera.aspect);
      let fov = 44;
      let d = halfW / (Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect);
      if (d > 9) {
        fov = 50;
        d = halfW / (Math.tan(THREE.MathUtils.degToRad(fov / 2)) * aspect);
      }
      d = Math.max(5.6, Math.min(10.5, d));
      // closer shots come in lower, so the crumbling slab (not the empty slots) fills the frame
      const ex = d < 7.5 ? 0.31 : 0.43;
      const ez = Math.sqrt(1 - ex * ex);
      const ty = 0.5;
      // medium shots aim at the victims' row; wide ones at the middle of the table
      const tz = d < 7.5 ? sumZ / victims.length - 0.05 : maxZ > 0 ? -0.3 : -0.95;
      return { position: [cx * 0.85, ty + ex * d, tz + ez * d], target: [cx, ty, tz], fov };
    };

    /* dust blows outwards, away from the pedestal: left half to the left, right half to the right */
    const WIND_L = [-1, 0.45, -0.2] as const;
    const WIND_R = [1, 0.45, -0.2] as const;

    /* the balancing ring (built in the dark at t = 0, shrunk to nothing until it is needed) */
    const backR0 = tableMode ? BACK_R0 : HERO_BACK_R0;
    const backRadius = uniform(backR0) as FU;
    const backOpacity = uniform(0) as FU;
    let backRing: THREE.Mesh | null = null;
    let railMesh: THREE.Mesh | null = null;

    /* ── the Mad Titan: the giant poster in the haze, and the dust it crumbles into ── */
    const giant = c.apparition(T_APPARITION, {
      look: 'duotone',
      colorA: VOID_VIOLET,
      colorB: GOLD_HOT,
      at: APP_AT,
      height: APP_H,
      facing: 'z',
      from: 'noise',
      feather: 1,
      in: APP_IN,
      hold: APP_HOLD,
      out: APP_OUT,
      scaleFrom: 0.94,
      opacity: 0.96,
      intensity: 1.0,
    });
    const crumble = regradeGiant(giant, c.portrait.texture);
    // drawn (fully dissolved: nothing on screen) from the first frame, so its new program compiles in the prelude
    giant.mesh.visible = true;
    const swarm = makeAshSwarm(fx, giant, c.portrait.texture, crumble);
    // he is whole from APP_IN until the snap: switch to the Decimation dissolve in between
    tl.set(crumble, { value: 1 }, T_APPARITION + APP_IN + 0.1);
    swarm.mesh.position.copy(giant.mesh.position);
    // the swarm rides the apparition's grow-in (scale) so the flakes start exactly on the poster
    fx.onUpdate(() => {
      swarm.mesh.position.copy(giant.mesh.position);
      swarm.mesh.scale.set(giant.mesh.scale.x, giant.mesh.scale.y, 1);
    });

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.08, exposure: 0.8, key: 0.45, duration: 0.35 });

    /* S1 · six stones wake around the empty pedestal, seen from straight above */
    c.shot(0, S1_A, { to: S1_B, hold: T_S2 + 0.05, ease: 'sine.inOut', roll: 0.0 });
    c.caption(0.16, {
      speaker: 'Thanos',
      line: 'Temilo. Fuggi. Il destino arriva comunque.',
      original: 'Dread it. Run from it. Destiny arrives all the same.',
      cps: 44,
      hold: 0.85,
    });
    tl.call(() => {
      for (const st of stones) st.group.visible = true;
      unhook = fx.onUpdate(stoneUpdate);
      stoneUpdate(0, 0);
      // every late mesh is built now (invisible) so its pipeline compiles in the dark — the husks
      // share one program (seed/side are uniforms)
      for (const v of victims) {
        const { mesh, mat } = makeHusk(v);
        fx.track(mat);
        v.mesh = fx.add(mesh, v.slab.group);
      }
      if (hero) {
        const { mesh, mat } = makeHusk(hero);
        fx.track(mat);
        heroMesh = fx.add(mesh, ctx.slab.body);
      }
      const ring = makeBackRing(backR0, backRadius, backOpacity);
      fx.track(ring.mat);
      ring.mesh.position.set(ringAt[0], ringAt[1] + 0.01, ringAt[2]);
      ring.mesh.scale.setScalar(1e-3);
      backRing = fx.add(ring.mesh);
      const rail = makeRail(railPts, railDraw, railOpacity, railInten);
      fx.track(rail.mat);
      railMesh = fx.add(rail.mesh);

      // the snap's star rays are blade meshes: compile their program now, invisibly
      fx.slash(C, { length: 0.001, width: 0.001, duration: 0.1, intensity: 0 });
      // …and so are the Gauntlet's surge arcs (additive at intensity 0: nothing on screen)
      fx.bolt(C, tmp.set(C.x, C.y + 0.01, C.z), { segments: 4, branches: 1, width: 0.001, duration: 0.1, intensity: 0 });

      rig.breathing = 0.2;
      fx.sfx('vfx_cosmic', { volume: 0.5 });
      fx.key({ color: PURPLE, intensity: 0.5, angle: 0.26, duration: 0.35 });
      fx.haze(PURPLE, 1.1, 1.6);
      fx.pedestalGlow(PURPLE, 1.4, 0.4);
      fx.light([C.x, C.y + 0.7, C.z - 0.3], { color: PURPLE_LIGHT, intensity: 7, attack: 0.35, duration: 1.1, distance: 6 });
      // gauntlet-gold motes spiralling up around the pedestal
      fx.stream({
        rate: 170,
        duration: 1.05,
        count: 0,
        at: [C.x, C.y - 0.15, C.z],
        ring: { radius: [0.5, 1.9], axis: 'y' },
        spread: [0.05, 0.35, 0.05],
        velocity: { swirl: [-1.9, -0.8], dir: [0, 1, 0], cone: 0.3, speed: [0.1, 0.4] },
        life: [0.55, 1.0],
        // the ember mask is a soft dot: it needs real size (and no shrink) to read as a mote
        size: [0.075, 0.13],
        endScale: 0.8,
        color: [GOLD, GOLD_HOT, GOLD_DEEP],
        shape: 'ember',
        intensity: [3, 3.8],
      });
    }, [], 0);

    // ignition: a clock of pops around the ring
    const byslot = [...stones].sort((a, b) => a.def.slot - b.def.slot);
    byslot.forEach((st, n) => {
      const ti = T_IGNITE + n * IGNITE_STEP;
      tl.to(st, { s: 1, duration: 0.24, ease: 'back.out(3)' }, ti);
      tl.call(() => {
        const at = st.group.position.clone();
        fx.sfx('stat_tick', { volume: 0.2, rate: 1.25 + n * 0.09 });
        fx.burst({
          count: 14,
          at,
          spread: 0.02,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.8] },
          life: [0.2, 0.42],
          size: [0.016, 0.03],
          color: [st.def.color, '#FFFFFF'],
          shape: 'spark',
          stretch: 0.04,
          drag: 3,
          hot: 0.6,
          intensity: 3,
        });
        fx.burst({
          count: 7,
          at,
          spread: 0.03,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.0, 2.2] },
          life: [0.25, 0.45],
          size: [0.02, 0.035],
          color: [GOLD, GOLD_HOT],
          shape: 'spark',
          stretch: 0.05,
          drag: 3.5,
          intensity: 3.2,
        });
        fx.shockwave(at, { color: st.def.color, radius: 0.42, duration: 0.3, facing: 'camera', thickness: 0.12, intensity: 3 });
        ignTrail.set(st, fx.trail(st.group, { color: st.def.color, width: 0.045, length: 14, intensity: 2.4 }));
      }, [], ti);
    });

    // the orbit tightens and accelerates, all the way to the line-up
    tl.fromTo(orb, { angle: 0 }, { angle: 9.2, duration: T_LINE + 0.4, ease: 'power1.in', immediateRender: false }, 0);
    tl.to(orb, { radius: 1.12, duration: T_LINE, ease: 'power1.in' }, 0);

    // sparks shed by the whirling stones
    for (let t = 0.2; t < T_LINE + 0.1; t += 0.07)
      tl.call(() => {
        for (const st of stones)
          fx.burst({
            count: 2,
            at: st.group.position,
            spread: 0.03,
            velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.2, 0.7] },
            life: [0.3, 0.55],
            size: [0.012, 0.024],
            color: [st.def.color, GOLD],
            gravity: -0.3,
            shape: 'dot',
            intensity: 2.6,
          });
      }, [], t);

    /* S2 · the Gauntlet assembles: the stones click in, in the order Thanos took them */
    c.shot(T_S2, S2_A, { to: S2_B, hold: T_S3 - T_S2, ease: 'power1.inOut', roll: -0.05, rollTo: 0.02 });
    tl.call(() => {
      fx.key({ color: PURPLE, intensity: 0.45, angle: 0.24, duration: 0.3 });
      fx.light([A.x, A.y + 0.5, A.z + 1.0], { color: PURPLE_LIGHT, intensity: 3.5, attack: 0.3, duration: 0.95, distance: 4 });
    }, [], T_S2);
    const mindClick = lineT(MIND_TAKE) + LINE_DUR * 0.55;
    tl.to(socketGlow.opacity, { value: 1, duration: 0.12 }, T_LINE - 0.04);
    tl.fromTo(railDraw, { value: 0 }, { value: 1.06, duration: mindClick - T_LINE + 0.06, ease: 'none', immediateRender: false }, T_LINE - 0.04);
    for (const st of stones) {
      const take = st.def.take;
      const isMind = take === MIND_TAKE;
      const t0 = lineT(take);
      const sz = st.def.size;
      tl.to(st, { k: 1, duration: LINE_DUR, ease: isMind ? 'back.out(2.2)' : 'back.out(1.6)' }, t0);
      tl.fromTo(
        st.socket.scale,
        { x: 1e-3, y: 1e-3, z: 1e-3 },
        { x: sz, y: sz, z: sz, duration: 0.2, ease: isMind ? 'back.out(4)' : 'back.out(3)', immediateRender: false },
        t0 + LINE_DUR * 0.45,
      );
      tl.call(() => {
        ignTrail.get(st)?.(0.12);
        ignTrail.delete(st);
        fx.sfx('stat_tick', { volume: isMind ? 0.7 : 0.55, rate: isMind ? 0.8 : 1 + take * 0.08 });
        fx.burst({
          count: isMind ? 18 : 10,
          at: st.arcPos,
          spread: 0.02,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: isMind ? [0.9, 2.2] : [0.6, 1.6] },
          life: [0.15, 0.32],
          size: [0.014, 0.026],
          color: [GOLD_HOT, st.def.color],
          shape: 'spark',
          stretch: 0.03,
          drag: 4,
          intensity: 3,
        });
      }, [], t0 + LINE_DUR * 0.55);
    }

    /* the Mind Stone locks in: the completed Gauntlet surges */
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.6, rate: 0.85 });
      fx.sfx('vfx_lightning', { volume: 0.3, rate: 1.25, delay: 0.02 });
      fx.light(mind.arcPos, { color: mind.def.color, intensity: 9, duration: 0.24, distance: 4 });
      fx.shockwave(mind.arcPos, { color: GOLD_HOT, radius: 0.6, duration: 0.24, facing: 'camera', thickness: 0.1, intensity: 2.6 });
      fx.pedestalKick(5, 0.6);
      // five arcs jump from the back of the hand to the other stones, each in the stone's colour
      for (const st of stones) {
        if (st === mind) continue;
        fx.bolt(mind.arcPos, st.arcPos, {
          color: st.def.color,
          width: 0.01,
          segments: 8,
          jitter: 0.07,
          branches: 0,
          duration: 0.2,
          intensity: 4.5,
          delay: Math.random() * 0.03,
        });
      }
    }, [], mindClick);
    tl.fromTo(railInten, { value: 7 }, { value: 2.6, duration: 0.3, ease: 'power2.out', immediateRender: false }, mindClick);
    // whatever trail is left has done its job: the assembled Gauntlet reads clean
    tl.call(() => {
      for (const stop of ignTrail.values()) stop(0.2);
      ignTrail.clear();
    }, [], mindClick + 0.05);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* S3 · the Mad Titan towers in the haze behind the pedestal, the Gauntlet on display before him */
    c.shot(T_S3, S3_A, { to: S3_B, hold: T_S4 - T_S3, ease: 'sine.inOut', roll: 0.03, rollTo: -0.01 });
    c.blackout(T_S3, { ambience: 0.04, exposure: 0.78, key: 0.3, duration: 0.25 });
    tl.call(() => {
      fx.haze(PURPLE, 1.4, 1.2);
      fx.edgeGlow(PURPLE, 0.3, 0.3);
      fx.pedestalGlow(GOLD, 1.6, 0.3);
      fx.sfx('clash_standoff', { volume: 0.5, rate: 0.85 });
      fx.sfx('mythic_rumble', { volume: 0.4, duration: 1.2 });
      // the cosmos behind him lights up
      fx.light([APP_AT[0], APP_AT[1] - 0.5, APP_AT[2] + 1.6], { color: PURPLE_LIGHT, intensity: 10, attack: 0.4, duration: 1.1, distance: 9 });
    }, [], T_S3);
    tl.to(railInten, { value: 3.4, duration: 0.3 }, T_S3);
    tl.to(orb, { glow: 1.35, duration: 0.3 }, T_S3);
    c.tableQuake(T_S3 + 0.32, { height: 0.06, tilt: 0.05, duration: 0.5, stagger: 0.03 });
    // the fighting-game cut-in on the face under the helmet
    c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.21,
      from: 'right',
      y: 0.69,
      height: 0.24,
      slant: -5,
      // one line, window pushed right: a stacked label (2 × 0.42 band + the sublabel) overflows the band's rules
      windowX: 0.6,
      label: 'TITANO FOLLE',
      sublabel: 'the mad titan',
      labelFont: 'display',
      colorA: '#2A1446',
      colorB: GOLD,
      in: 0.13,
      hold: 0.46,
      out: 0.13,
      seed: 6,
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.35, rate: 0.8 }), [], T_CUTIN);
    c.caption(T_LINE2, { speaker: 'Thanos', line: 'Io sono inevitabile.', original: 'I am inevitable.', cps: 30, hold: 0.5 });

    /* S4 · the pause before the snap */
    c.shot(T_S4, S4_A, { to: S4_B, hold: T_SNAP - T_S4 + 0.1, ease: 'power1.in', roll: 0.11, rollTo: 0.05 });
    tl.call(() => {
      fx.ambience(0.02, 0.12);
      fx.key({ intensity: 0.12, duration: 0.12 });
      fx.post('exposure', 0.8, 0.14);
      fx.light(A, { color: GOLD, intensity: 14, attack: 0.25, duration: 0.2 });
      fx.sfx('mythic_charge', { volume: 0.3, rate: 0.75 });
      fx.burst({
        count: 46,
        at: A,
        ring: { radius: [0.9, 1.5], axis: 'z' },
        velocity: { radial: [-5, -3.5] },
        life: [0.26, 0.32],
        size: [0.014, 0.03],
        color: [GOLD, GOLD_HOT],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
    }, [], T_PAUSE);
    tl.to(orb, { quiver: 0.01, duration: 0.2, ease: 'power1.in' }, T_PAUSE);
    tl.to(orb, { glow: 1.5, duration: 0.25, ease: 'power2.in' }, T_PAUSE);
    tl.to(railInten, { value: 3.2, duration: 0.2, ease: 'power2.in' }, T_PAUSE);
    tl.to(socketGlow.intensity, { value: 3.0, duration: 0.2, ease: 'power2.in' }, T_PAUSE);
    // slow motion: the six stones leave the hand and streak into the portrait's fist…
    c.ramp(T_RAMP, 0.28, { in: 0.08, hold: 0.34, out: 0.06 });
    tl.call(() => {
      for (const st of stones) trailStops.push(fx.trail(st.group, { color: st.def.color, width: 0.05, length: 10, intensity: 3 }));
    }, [], T_CONVERGE);
    tl.to(orb, { converge: 1, duration: T_SNAP - T_CONVERGE, ease: 'power3.in' }, T_CONVERGE);
    // the empty gauntlet collapses as the stones leave it
    tl.to(railOpacity, { value: 0, duration: 0.08, ease: 'power1.in' }, T_CONVERGE + 0.02);
    for (const st of stones) tl.to(st.socket.scale, { x: 1e-3, y: 1e-3, z: 1e-3, duration: 0.07, ease: 'power2.in' }, T_CONVERGE + 0.02);

    /* SNAP */
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_snap', { volume: 1 });
      fx.sfx('mythic_rumble', { volume: 0.5, delay: 0.05, duration: 1.4 });
      // short and soft enough that the frozen frame below is actually seen
      fx.flash(SNAP_WHITE, 0.16, 0.07);
      fx.hitStop(HIT_STOP, 0.03);
      fx.shake(0.5);
      fx.fov(6);
      fx.post('exposure', 0.9, 0.2);
      fx.post('saturation', 1.12, 0.25);
      fx.post('chroma', 0.007, 0.04);
      orb.glow = 2.4;
      fx.light(FL, { color: GOLD_HOT, intensity: 7.5, duration: 0.6 });
      fx.key({ color: GOLD, intensity: 0.65, angle: 0.3, duration: 0.06 });
      fx.pedestalGlow(GOLD, 2.2, 0.08);
      fx.pedestalKick(12, 1.2);
      // (camera-facing rings at this range would fill the frame: kept tight and thin)
      fx.shockwave(F, { color: GOLD, radius: 1.3, duration: 0.36, facing: 'camera', thickness: 0.035, intensity: 1.6 });
      fx.shockwave(F, { color: SNAP_WHITE, radius: 2.0, duration: 0.5, facing: 'camera', thickness: 0.02, intensity: 1.0, delay: 0.03 });
      // a six-coloured star: every stone fires its colour along its own spoke. The sparks are laid
      // out along the spokes and pre-aged (negative delay), so the hit-stop freezes a readable star
      // around the fist instead of a fading-in clump; they fly out when time resumes.
      const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ);
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
      STONES.forEach((def, i) => {
        const a = (i / 6) * TAU + Math.PI / 6;
        const dir = right.clone().multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
        // the rays are real-time meshes: they draw themselves while the hit-stop holds the frame
        const len = def.size > 1 ? 1.5 : 1.25;
        fx.slash(tmp.copy(F).addScaledVector(dir, len * 0.5 + 0.04), { color: def.color, angle: a, length: len, width: 0.04, duration: 0.24, intensity: 2.8 });
        for (let j = 0; j < 4; j++) {
          const r = 0.1 + j * 0.15;
          fx.burst({
            count: 3,
            at: tmp.copy(F).addScaledVector(dir, r),
            spread: 0.012 + r * 0.03,
            velocity: { dir, cone: 0.05, speed: [2 + r * 7, 3 + r * 9] },
            life: [0.3, 0.5],
            size: [0.022, 0.04],
            color: [def.color, def.color, '#FFFFFF'],
            drag: 2.6,
            shape: 'spark',
            stretch: 0.08,
            hot: 0.5,
            intensity: 3,
            delay: -0.03,
          });
        }
      });
      fx.burst({
        count: 30,
        at: F,
        spread: 0.06,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 5.5] },
        life: [0.3, 0.6],
        size: [0.018, 0.035],
        color: [GOLD, GOLD_HOT, SNAP_WHITE],
        drag: 2.4,
        gravity: 2,
        shape: 'spark',
        stretch: 0.05,
        hot: 0.5,
        intensity: 2.4,
      });
    }, [], T_SNAP);
    c.flare(T_SNAP, F, { color: GOLD_HOT, width: 8, height: 0.36, in: 0.03, out: 0.45, peak: 0.65 });
    tl.call(() => {
      fx.tween(giant.intensity, { value: 0.72, duration: 0.3 });
      fx.haze(GOLD, 0.6, 0.9);
      fx.ambience(0.36, 0.6);
    }, [], T_AFTER);

    // the slab materialises in gold light
    reveal(ctx, tl, T_SNAP);
    enterFrom(ctx, tl, T_SNAP, { scale: 0.84, offset: [0, -0.05, -0.12], rot: [0.06, 0, 0], duration: 0.55, ease: 'expo.out' });
    rattle(ctx, tl, T_SNAP + 0.006, 0.022, 0.24, 7);

    /* time resumes: the stones are spent, a gold afterimage blows off the slab */
    tl.call(() => {
      for (const st of stones) st.group.visible = false;
      unhook?.();
      unhook = null;
      for (const stop of trailStops) stop(0.1);
      trailStops.length = 0;
      if (railMesh) fx.remove(railMesh);
      railMesh = null;
      for (const st of stones) fx.remove(st.socket);
      ctx.slab.sweep(0.55, 1.25);
      // gold afterimage: a bare rim silhouette blown outwards off the materialising slab
      const g = fx.ghost(ctx.slab, { color: GOLD, opacity: 0.5, intensity: 1.4, portrait: 0 });
      fx.tween(g.object.scale, { x: 1.55, y: 1.55, z: 1.55, duration: 0.3, ease: 'power2.out' });
      fx.tween(g.opacity, { value: 0, duration: 0.3, ease: 'power1.in', onComplete: () => g.dispose() });
    }, [], T_AFTER);

    /* S5 · blown back: perfectly balanced */
    // S5a · the decimation: wide and frontal, the giant whole, the ring sweeping the table in front of him
    if (tableMode) {
      c.move(T_BLOWN, S5_A, BLOWN_DUR, 'expo.inOut');
      c.move(T_BLOWN + BLOWN_DUR, S5_B, T_S5B - T_BLOWN - BLOWN_DUR, 'sine.out');
      // S5b · perfectly balanced: from above, every other slab a grey husk… then the balance comes back
      const top = framing();
      c.shot(T_S5B, top, { to: dollyIn(top, 0.05), hold: T_S6 - T_S5B, ease: 'sine.inOut' });
    } else c.move(T_BLOWN, HERO_MED, BLOWN_DUR, 'power2.inOut');
    c.roll(T_BLOWN, 0, 0.4, 'power2.inOut');
    tl.call(() => {
      fx.post('chroma', 0, 0.3);
      const r = tableMode ? RING_R : HERO_RING_R;
      const d = tableMode ? RING_DUR : RING_DUR * 0.8;
      fx.shockwave(ringAt, { color: GOLD, radius: r, duration: d, facing: 'y', thickness: 0.03, intensity: 3.4, ease: 'power2.out' });
      fx.shockwave(ringAt, { color: PURPLE_LIGHT, radius: r * 0.7, duration: d * 1.4, facing: 'y', thickness: 0.07, intensity: 0.9 });
    }, [], T_RING);
    tl.call(() => {
      fx.key({ intensity: 1.15, duration: 0.5 });
      fx.haze(PURPLE, 1.3, 1.3);
    }, [], T_AFTER + 0.3);

    // the giant crumbles to dust with the rest of the universe
    tl.fromTo(swarm.clock, { value: 0 }, { value: 2.2, duration: APP_OUT * 2.2, ease: 'none', immediateRender: false }, T_APP_OUT);
    tl.call(() => fx.sfx('vfx_stealth', { volume: 0.45, rate: 0.7 }), [], T_APP_OUT + 0.25);
    tl.call(() => fx.remove(swarm.mesh), [], T_APP_OUT + APP_OUT * 2.2);

    // survivors flinch as the ring passes
    for (const { s, t } of survivors) tl.call(() => fx.jolt(s.group, { height: 0.1, tilt: 0.08, duration: 0.45 }), [], t);

    /* ── victims: grey husk behind an ember front, dust blown sideways ── */
    const dustStep = (v: Victim, j: number): void => {
      const lx = -v.side * (0.5 - (j + 0.5) / DUST_STEPS);
      const wind = v.side < 0 ? WIND_L : WIND_R;
      v.slab.group.updateWorldMatrix(true, false);
      for (const ly of [-0.52, 0, 0.52]) {
        tmp.set(lx, ly, SLAB.D / 2 + 0.03).applyMatrix4(v.slab.group.matrixWorld);
        fx.burst({
          count: FLAKES,
          at: tmp,
          spread: 0.2,
          velocity: { dir: wind, cone: 0.5, speed: [0.9, 2.6] },
          life: [0.8, 1.3],
          size: [0.09, 0.18],
          endScale: 0.35,
          color: DUST,
          gravity: -0.25,
          drag: 0.8,
          shape: 'square',
          spin: [-7, 7],
          blend: 'alpha',
          intensity: [0.8, 0.95],
        });
        fx.burst({
          count: 1,
          at: tmp,
          spread: 0.12,
          velocity: { dir: wind, cone: 0.45, speed: [0.5, 1.1] },
          life: [0.9, 1.4],
          size: [0.5, 0.8],
          endScale: 2,
          color: SMOKE,
          gravity: -0.15,
          drag: 0.6,
          shape: 'smoke',
          spin: [-1, 1],
          blend: 'alpha',
          intensity: [0.42, 0.55],
        });
      }
      fx.burst({
        count: 2,
        at: tmp,
        spread: 0.3,
        velocity: { dir: wind, cone: 0.7, speed: [0.3, 0.9] },
        life: [0.4, 0.7],
        size: [0.04, 0.06],
        color: [EMBER, GOLD],
        gravity: -0.6,
        shape: 'ember',
        hot: 0.5,
        intensity: 2.6,
      });
    };
    const restoreFx = (v: Victim): void => {
      v.slab.group.updateWorldMatrix(true, false);
      for (const ly of [-0.52, 0, 0.52]) {
        tmp.set(0, ly, SLAB.D / 2 + 0.03).applyMatrix4(v.slab.group.matrixWorld);
        fx.burst({
          count: Math.max(5, Math.round(10 * dustK)),
          at: tmp,
          ring: { radius: [0.5, 1.0], axis: 'y' },
          spread: 0.08,
          velocity: { radial: [-2.4, -1.8] },
          life: [0.32, 0.42],
          size: [0.08, 0.14],
          endScale: 0.2,
          color: DUST,
          shape: 'square',
          spin: [-6, 6],
          blend: 'alpha',
          intensity: 0.9,
        });
        fx.burst({
          count: 5,
          at: tmp,
          ring: { radius: [0.5, 1.0], axis: 'y' },
          velocity: { radial: [-2.4, -1.8] },
          life: [0.32, 0.42],
          size: [0.03, 0.05],
          color: [GOLD, GOLD_HOT],
          shape: 'dot',
          intensity: 2.8,
        });
      }
    };
    for (const v of victims) {
      tl.set(v.fade, { value: 1 }, v.tc);
      tl.fromTo(v.front, { value: -0.35 }, { value: 1.4, duration: CRUMBLE, ease: 'power1.inOut', immediateRender: false }, v.tc);
      tl.to(v.slab.dim, { value: 1, duration: CRUMBLE * 0.9, ease: 'power1.in' }, v.tc);
      for (let j = 0; j < DUST_STEPS; j++) tl.call(() => dustStep(v, j), [], v.tc + ((j + 0.5) / DUST_STEPS) * CRUMBLE * 0.92);
      // …and back, perfectly balanced
      tl.call(() => {
        v.edgeCol.value.set(GOLD_HOT);
        restoreFx(v);
      }, [], v.tr);
      tl.to(v.edgeInt, { value: 2.8, duration: 0.05 }, v.tr);
      tl.to(v.front, { value: -0.35, duration: RESTORE, ease: 'power2.inOut' }, v.tr);
      tl.to(v.slab.dim, { value: v.d0, duration: RESTORE, ease: 'power2.out' }, v.tr);
      tl.to(v.fade, { value: 0, duration: 0.08 }, v.tr + RESTORE);
      tl.call(() => {
        v.slab.group.updateWorldMatrix(true, false);
        tmp.set(0, 0, SLAB.D / 2 + 0.1).applyMatrix4(v.slab.group.matrixWorld);
        fx.burst({ count: 1, at: tmp, life: 0.35, size: 0.42, endScale: 0.1, color: GOLD_HOT, shape: 'star', intensity: 3, spin: 2 });
      }, [], v.tr + RESTORE * 0.8);
      // the husk stops drawing as soon as it is gone (not 1.6 s later with the scope)
      tl.call(() => {
        if (v.mesh) fx.remove(v.mesh);
        v.mesh = null;
      }, [], v.tr + RESTORE + 0.1);
    }
    if (victims.length) {
      const first = Math.min(...victims.map((v) => v.tc));
      tl.call(() => fx.sfx('vfx_stealth', { volume: 0.7 }), [], first + 0.02);
      tl.call(() => fx.sfx('vfx_stealth', { volume: 0.5, rate: 0.86 }), [], first + 0.22);
    }

    /* ── empty table: the left half of Thanos's own slab turns to dust ── */
    if (hero) {
      const body = ctx.slab.body;
      const heroDust = (j: number): void => {
        const lx = -0.5 + ((j + 0.5) / HERO_STEPS) * 0.5;
        body.updateWorldMatrix(true, false);
        for (const ly of [-0.6, -0.2, 0.2, 0.6]) {
          tmp.set(lx, ly, SLAB.D / 2 + 0.03).applyMatrix4(body.matrixWorld);
          fx.burst({
            count: 9,
            at: tmp,
            spread: [0.06, 0.16, 0.03],
            velocity: { dir: HERO_WIND, cone: 0.45, speed: [0.7, 2.1] },
            life: [0.8, 1.25],
            size: [0.045, 0.1],
            endScale: 0.3,
            color: HERO_DUST,
            gravity: -0.22,
            drag: 0.75,
            shape: 'square',
            spin: [-7, 7],
            blend: 'alpha',
            intensity: [0.82, 0.96],
          });
          if (Math.abs(ly) < 0.3)
            fx.burst({
              count: 1,
              at: tmp,
              spread: 0.08,
              velocity: { dir: HERO_WIND, cone: 0.4, speed: [0.4, 0.9] },
              life: [0.9, 1.3],
              size: [0.32, 0.5],
              endScale: 2,
              color: SMOKE,
              gravity: -0.12,
              drag: 0.6,
              shape: 'smoke',
              spin: [-1, 1],
              blend: 'alpha',
              intensity: [0.4, 0.5],
            });
        }
        fx.burst({
          count: 3,
          at: tmp,
          spread: [0.05, 0.5, 0.03],
          velocity: { dir: HERO_WIND, cone: 0.6, speed: [0.3, 0.9] },
          life: [0.4, 0.7],
          size: [0.025, 0.045],
          color: [EMBER, GOLD],
          gravity: -0.6,
          shape: 'ember',
          hot: 0.5,
          intensity: 2.6,
        });
      };
      tl.set(hero.fade, { value: 1 }, T_HERO_CRUMBLE);
      // the front stops on the centre line: half of it, perfectly balanced
      tl.fromTo(hero.front, { value: -0.35 }, { value: 0.5, duration: HERO_CRUMBLE, ease: 'power1.out', immediateRender: false }, T_HERO_CRUMBLE);
      for (let j = 0; j < HERO_STEPS; j++)
        tl.call(() => heroDust(j), [], T_HERO_CRUMBLE + Math.pow((j + 0.5) / HERO_STEPS, 1.4) * HERO_CRUMBLE * 0.9);
      tl.call(() => fx.sfx('vfx_stealth', { volume: 0.7 }), [], T_HERO_CRUMBLE + 0.02);
      tl.call(() => fx.sfx('vfx_stealth', { volume: 0.5, rate: 0.86 }), [], T_HERO_CRUMBLE + 0.22);
      // the dividing line smoulders while it waits
      tl.to(hero.edgeInt, { value: 4.2, duration: 0.11, ease: 'sine.inOut', yoyo: true, repeat: 1 }, T_HERO_CRUMBLE + HERO_CRUMBLE);
      // …and back
      tl.call(() => {
        hero.edgeCol.value.set(GOLD_HOT);
        body.updateWorldMatrix(true, false);
        tmp.set(-0.25, 0, SLAB.D / 2 + 0.05).applyMatrix4(body.matrixWorld);
        fx.burst({
          count: 34,
          at: tmp,
          ring: { radius: [0.6, 1.1], axis: 'z' },
          spread: [0.04, 0.35, 0.04],
          velocity: { radial: [-2.9, -2.2] },
          life: [0.3, 0.38],
          size: [0.05, 0.09],
          endScale: 0.2,
          color: HERO_DUST,
          shape: 'square',
          spin: [-6, 6],
          blend: 'alpha',
          intensity: 0.9,
        });
        fx.burst({
          count: 16,
          at: tmp,
          ring: { radius: [0.6, 1.1], axis: 'z' },
          spread: [0.04, 0.35, 0.04],
          velocity: { radial: [-2.9, -2.2] },
          life: [0.3, 0.38],
          size: [0.025, 0.045],
          color: [GOLD, GOLD_HOT],
          shape: 'dot',
          intensity: 2.8,
        });
      }, [], T_HERO_RESTORE);
      tl.to(hero.edgeInt, { value: 3, duration: 0.05 }, T_HERO_RESTORE);
      tl.to(hero.front, { value: -0.35, duration: RESTORE, ease: 'power2.inOut' }, T_HERO_RESTORE);
      tl.to(hero.fade, { value: 0, duration: 0.08 }, T_HERO_RESTORE + RESTORE);
      tl.call(() => {
        body.updateWorldMatrix(true, false);
        tmp.set(-0.25, 0.05, SLAB.D / 2 + 0.1).applyMatrix4(body.matrixWorld);
        fx.burst({ count: 1, at: tmp, life: 0.28, size: 0.4, endScale: 0.1, color: GOLD_HOT, shape: 'star', intensity: 3, spin: 2 });
      }, [], T_HERO_RESTORE + RESTORE * 0.8);
      tl.call(() => {
        if (heroMesh) fx.remove(heroMesh);
        heroMesh = null;
      }, [], T_HERO_RESTORE + RESTORE + 0.1);
    }

    /* balance: a gold ring contracts back into the pedestal */
    const backDur = tableMode ? BACK_DUR : HERO_BACK_DUR;
    tl.call(() => {
      backRing?.scale.setScalar(1);
      fx.sfx('synergy_link', { volume: 0.6 });
      fx.haze(GOLD, 0.7, 0.9);
    }, [], T_RESTORE);
    tl.to(backOpacity, { value: 1, duration: 0.08, ease: 'power1.out' }, T_RESTORE);
    tl.to(backRadius, { value: tableMode ? BACK_R1 : HERO_BACK_R1, duration: backDur, ease: 'power1.in' }, T_RESTORE);
    tl.to(backOpacity, { value: 0, duration: 0.1, ease: 'power1.in' }, T_RESTORE + backDur - 0.06);
    tl.call(() => {
      if (backRing) fx.remove(backRing);
      backRing = null;
    }, [], T_RESTORE + backDur + 0.05);
    tl.call(() => {
      fx.pedestalKick(6, 0.8);
      fx.burst({
        count: 36,
        at: [ringAt[0], 0.32, ringAt[2]],
        ring: { radius: [0.7, 0.9], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.8, 2.2] },
        life: [0.3, 0.45],
        size: [0.015, 0.03],
        color: [GOLD, GOLD_HOT],
        shape: 'spark',
        stretch: 0.04,
        drag: 2,
        intensity: 2.6,
      });
    }, [], T_RESTORE + backDur - 0.02);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */

    /* S6 · low on the hero, rising to the mythic pose; the stones glint on the fist */
    c.shot(T_S6, S6_A, { to: SHOT.mythic(), hold: T_SETTLE - T_S6 + 0.15, ease: 'power2.inOut', roll: -0.06, rollTo: 0 });
    c.lightsUp(T_S6, { ambience: 0.4, exposure: 0.9, key: 0.95, duration: 0.25 });
    tl.call(() => {
      rig.breathing = 0.25;
      fx.key({ color: mixHex(GOLD, '#FFE9CF', 0.5), intensity: 1.05, angle: 0.3, duration: 0.3 });
      fx.pedestalGlow(GOLD, 2.2, 0.3);
      fx.haze(PURPLE, 0.35, 0.8);
      fx.edgeGlow(PURPLE, 0.12, 0.4);
    }, [], T_S6);
    // the kit flare (8 × 0.6 world units, peak 0.85) fills this close framing edge to edge: a slimmer streak instead
    c.heroFrame(T_HERO, { color: GOLD, freeze: 0.07, flare: false });
    c.flare(T_HERO, [ctx.rest.position.x, ctx.rest.position.y + 0.86, ctx.rest.position.z + 0.12], {
      color: '#FFE2B0',
      width: 3.2,
      height: 0.16,
      in: 0.04,
      out: 0.5,
      peak: 0.5,
    });
    // the hero frame, a notch softer: the hall is already lit, the full flash + edge pool would wash it out
    tl.call(() => {
      fx.flash('#FFF4E0', 0.07, 0.25);
      fx.edgeGlow(GOLD, 0.32, 0.06);
      fx.post('bloomStrength', 0.72, 0.1);
      fx.key({ intensity: 1.3, duration: 0.2 });
    }, [], T_HERO);
    tl.call(() => fx.edgeGlow(GOLD, 0.14, 0.6), [], T_HERO + 0.12);
    STONES.forEach((def, i) =>
      tl.call(() => {
        const p = portraitPoint(ctx, def.knuckle[0], def.knuckle[1], 0.09, tmp);
        // an opaque gem keeps the hue readable on the gold gauntlet, an additive star makes it glint
        // short-lived on purpose: by the last ~0.3 s the portrait is clean again
        fx.burst({ count: 1, at: p, life: 0.42, size: 0.1 * def.size, endScale: 0.6, color: def.color, shape: 'dot', blend: 'alpha', intensity: 1 });
        fx.burst({ count: 1, at: p, life: 0.34, size: 0.3 * def.size, endScale: 0.1, color: def.color, shape: 'star', intensity: 5, hot: 0.2, spin: 2.4 });
        fx.burst({ count: 1, at: p, life: 0.26, size: 0.12, endScale: 2.2, color: def.color, shape: 'ring', intensity: 4 });
        fx.burst({
          count: 3,
          at: p,
          spread: 0.01,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 0.7] },
          life: [0.2, 0.32],
          size: [0.018, 0.03],
          color: [def.color, '#FFFFFF'],
          drag: 3,
          shape: 'dot',
          intensity: 3,
        });
        fx.sfx('stat_tick', { volume: 0.22, rate: 1.5 + i * 0.07 });
      }, [], T_GLINT + i * GLINT_STEP),
    );
    tl.call(() => {
      ctx.slab.pulse(2.4, 0.5);
      fx.sfx('mythic_star', { volume: 0.3, rate: 0.9 });
    }, [], T_GLINT + STONES.length * GLINT_STEP);

    settle(ctx, tl, T_SETTLE, 0.2);
  },
};

export default infinitySnap;
