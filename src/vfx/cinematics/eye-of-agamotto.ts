import * as THREE from 'three/webgpu';
import {
  uniform,
  float,
  vec2,
  vec3,
  uv,
  attribute,
  abs,
  min,
  max,
  mix,
  clamp,
  length,
  smoothstep,
  step,
  atan,
  fract,
  floor,
  log,
  cos,
  sin,
  hash,
  texture,
  positionLocal,
  faceDirection,
  mx_noise_float,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { Voice } from '../../engine/AudioManager';
import { SLAB } from '../../engine/layout';
import { reveal, settle, squash, rattle, mixHex } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  L'OCCHIO DI AGAMOTTO — Doctor Strange (Marvel)                     ~6.0 s
 * ─────────────────────────────────────────────────────────────────────────────
 *  (+0.45 s director prelude; real time ≈ +0.4 s for the slow-motion of the shatter and the hit-stops)
 *  Mystic orange (sling ring, Seraphim), Time-Stone green (the Eye), Mirror-Dimension deep blue.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.02  «SLING RING»  The vault goes dark. Tight on the empty air above the pedestal, slightly from P1's
 *                side; the camera PULLS BACK as the spell grows. A brass SLING RING (the double finger-ring of the
 *                Masters of the Mystic Arts) circles in the void and draws a spiral of spitting orange sparks from
 *                the centre outwards, closes the crackling rim, then zips into the middle: the portal SNAPS open
 *                (sfxKey mythic_portal) onto the Mirror Dimension — a log-polar kaleidoscope tunnel of folded city
 *                windows. Caption, the famous loop line: «Dormammu, sono venuto a trattare.»
 *                SFX: vfx_flame crackle, card_whoosh, mythic_portal.
 *  S2 1.02–1.86  «MIRROR DIMENSION»  Hard cut, dead-centre on the portal, the lens dives through it (the iris grows
 *                past the frame) while the world FOLDS like the city in the film: eight mirrored copies of the
 *                Monolith Table (basalt, travertine, brass seams, lit windows) hinge up into a spinning
 *                kaleidoscope tunnel, the camera rolling against the spin. Crystal glints race along the walls.
 *                At 1.76 the mirror world slams shut on its axis… SFX: vfx_mech low, vfx_cosmic, clash_hit.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.86–2.60  «ASTRAL»  …and SHATTERS (mythic_glass): hard cut on the flash to a low three-quarter angle from P2's
 *                side; SPEED RAMP 0.3× — the slab is revealed as 48 glass shards (portrait pieces, obsidian frame,
 *                kintsugi veins) flung outward in slow motion, the table slabs jolt. Strange's ASTRAL FORM leaves the
 *                body: his portrait steps out of the shattering slab and swells, huge and pale (duotone, astral
 *                ice-blue on deep teal, oval-feathered so the Sanctum window behind him becomes a halo) in the haze
 *                over P1's side. The EYE OF AGAMOTTO opens behind the debris: green Time-Stone
 *                mandala, an eye-shaped lens, three runic rings spiralling up the slab's axis. Particle time
 *                freezes (mythic_timestop).
 *  S4 2.60–3.36  «VISHANTI!»  Close on the mandala through the hanging shards; the clock pointer ticks forward twice
 *                (stat_tick, deep). Fighting-game CUT-IN on Strange's own face from the portrait, his eyes lit
 *                Time-Stone green (glows on the exact eyes of the art), «VISHANTI!» — the comics' incantation.
 *  S5 3.36–4.10  «LOOP»  Hard cut, the camera swinging BACKWARDS around the pedestal: REWIND. Rings, mandala and pointer
 *                reverse and accelerate, ticks faster and faster, every shard retraces its flight exactly, unspinning,
 *                trailing green streaks — centre pieces first, frame last. The astral form tears (rewind glitch).
 *                The bargain loop gag: a LOOP counter races up (001 → ∞) and the caption keeps repeating
 *                «E a trattare. E a trattare. E a trattare…». The astral body rushes back into the slab.
 *
 *  III · HERO FRAME
 *  S6 4.10–6.00  FUSED: hard cut to the low hero angle — green flash, the shard seams heal outward and flash kintsugi
 *                gold, the rings release as a ripple, the Eye blinks shut. Two orange SERAPHIM SHIELDS are drawn
 *                either side and spin up; the SEAL OF THE VISHANTI (the Sanctum Sanctorum's round window, the very
 *                one behind him in the portrait) blooms behind the slab. HERO FRAME + title at 4.36; the camera
 *                rises to the mythic pose; one last green tick in his eyes. The shields fold edge-on and pop away.
 *                settle 5.78 → 6.00.
 *
 *  Source nods: the sling ring & spark portal · the folding Mirror Dimension · the Eye of Agamotto / Time Stone and
 *  its rewind (the apple and the library in the film) · «Dormammu, I've come to bargain» and the endless loop ·
 *  astral projection · Seraphim shields · the Seal of the Vishanti window of 177A Bleecker Street · «By the Vishanti!».
 */

type FN = THREE.Node<'float'>;
type V3N = THREE.Node<'vec3'>;

/* ── palette ─────────────────────────────────────────────────────────────── */
const ORANGE_REF = '#FF7A1A';
const ORANGE_HOT = '#FFD49A';
const SPARK = '#FFB04A';
const GREEN = '#2EE06F';
const GREEN_HOT = '#C8FFD9';
const GREEN_DEEP = '#0F7A3A';
const BLUE_REF = '#1565C0';
const BLUE_DEEP = '#06122E';
const BLUE_GLINT = '#9CC4FF';
const ASTRAL = '#E2F6FF';
const ASTRAL_INK = '#0B2A3A';
const BASALT = '#121318';
const BRASS = '#A68B5B';
const RING_BRASS = '#D9B46A';
const TRAVERTINE = '#CFC7B8';
const OBSIDIAN = '#0E0E13';
const GOLD = '#E6B84C';
const GLASS = '#DCE8FF';

/* ── beats (timeline seconds) ────────────────────────────────────────────── */
const T_DRAW = 0.16;
const T_SPIRAL = 0.6;
const T_PORTAL = 0.8;
const T_S2 = 1.02;
const T_FOLD = 1.06;
const T_CRASH = 1.76;
const T_SHATTER = 1.86;
const T_APP = 1.94;
const T_EYE = 2.08;
const T_HANG = 2.34;
const T_S4 = 2.6;
const TICK_A = 2.78;
const TICK_B = 3.0;
const T_REWIND = 3.36;
const T_FUSE = 4.1;
const T_SHIELD = 4.18;
const T_HERO = 4.36;
const T_MOVE = 4.56;
const T_WINK = 4.98;
const T_FOLDAWAY = 5.42;
const T_SETTLE = 5.78;
const T_END = 6.0;
const REWIND_TICKS = [3.4, 3.55, 3.68, 3.79, 3.88, 3.95, 4.0, 4.04] as const;
const LOOP_COUNT = ['002', '003', '007', '019', '064', '312', '9.999', '∞'] as const;

/* ── geometry layout ─────────────────────────────────────────────────────── */
const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
/** Sling-ring portal radius (slab-plane units). */
const RIM_R = 1.04;
const RIM_OUT = RIM_R + 0.18;
const SPIRAL_R0 = 0.08;
const TURNS = 1.6;
const A0 = -HALF_PI;
const A_END = A0 + TURNS * TAU;
/** Mirror-world panels. */
const PANEL_N = 8;
const PW = 1.1;
const PH = 2.9;
/** Shards: jittered grid, each quad split in two triangles. */
const COLS = 4;
const ROWS = 6;
const SHARD_TH = 0.045;
/** Portrait window of the slab face (slabParts.WINDOW: 0.88 × 1.03 centred at y −0.085), in slab uv. */
const WIN_U0 = 0.06;
const WIN_V0 = (-0.085 - 1.03 / 2 + SLAB.H / 2) / SLAB.H;
const WIN_SU = 0.88 / SLAB.W;
const WIN_SV = 1.03 / SLAB.H;
/** Time Stone rings (relative to the slab centre). */
const RING_Y = [-0.52, 0.06, 0.62] as const;
const RING_R = [0.9, 1.02, 0.86] as const;
const RING_H = [0.085, 0.11, 0.08] as const;
const RING_TILT = [
  [0.16, 0.08],
  [-0.1, -0.06],
  [0.12, -0.14],
] as const;
const RING_SPIN = [1.8, -2.4, 1.4] as const;
const RING_DELAY = [0, 0.06, 0.12] as const;
/** Eye mandala half size (world), shields, Vishanti seal. */
const FACE = 1.32;
const SHIELD = 0.66;
const SHIELD_X = 1.34;
const SEAL = 1.62;

/**
 * Portrait calibration (public/assets/portraits/doctor-strange.webp, 640 × 768): eyes at (299, 360) and (340, 359),
 * between the eyes (320, 360). On the slab face (cover-fit window, ×1.08 inset) the eyes land at x ≈ −0.031 / +0.034,
 * y ≈ −0.059 (slab-local units).
 */
const IMG_FOCUS: readonly [number, number] = [0.5, 0.47];
const IMG_EYE_L: readonly [number, number] = [299 / 640, 360 / 768];
const IMG_EYE_R: readonly [number, number] = [340 / 640, 359 / 768];
const SLAB_EYE_L: readonly [number, number] = [-0.031, -0.059];
const SLAB_EYE_R: readonly [number, number] = [0.034, -0.06];

/* ── tiny maths (allocation-free) ────────────────────────────────────────── */
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOutCubic = (t: number): number => 1 - (1 - t) ** 3;
const easeInOutCubic = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeOutBack = (t: number, s: number): number => (t <= 0 ? 0 : 1 + (s + 1) * (t - 1) ** 3 + s * (t - 1) ** 2);
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

/** Colour as a uniform (re-tintable), typed as a vec3 node for mixing. */
const col = (hex: string): V3N => uniform(new THREE.Color(hex)) as unknown as V3N;

/** Spiral of the sling ring (slab-plane local), parameter s ∈ [0, 1]. */
function spiralPoint(s: number, out: THREE.Vector2): THREE.Vector2 {
  const a = A0 + s * TURNS * TAU;
  const r = SPIRAL_R0 + (RIM_R - SPIRAL_R0) * s ** 0.85;
  return out.set(Math.cos(a) * r, Math.sin(a) * r);
}

/** Flat ribbon along a polyline (xy plane). uv.x = parameter along (0..1), uv.y = across. */
function ribbonGeometry(pts: readonly THREE.Vector2[], halfW: (s: number) => number): THREE.BufferGeometry {
  const n = pts.length;
  const pos = new Float32Array(n * 6);
  const uvs = new Float32Array(n * 4);
  const idx: number[] = [];
  const t = new THREE.Vector2();
  for (let k = 0; k < n; k++) {
    const a = pts[Math.max(0, k - 1)]!;
    const b = pts[Math.min(n - 1, k + 1)]!;
    t.subVectors(b, a).normalize();
    const s = k / (n - 1);
    const w = halfW(s);
    const p = pts[k]!;
    pos.set([p.x - t.y * w, p.y + t.x * w, 0, p.x + t.y * w, p.y - t.x * w, 0], k * 6);
    uvs.set([s, 1, s, 0], k * 4);
    if (k < n - 1) {
      const v = k * 2;
      idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  return geo;
}

/**
 * Stroke-built mystic script (Devanagari-like: a continuous headline with bars, stems and a
 * diagonal per glyph). x = continuous cell coordinate along the band, y = 0..1 across it.
 */
function glyphs(x: FN, y: FN, salt: FN): FN {
  const cell = floor(x);
  const f = fract(x);
  const W = 0.1;
  const on = (k: number): FN => step(0.5, hash(cell.mul(7.31).add(salt).add(k * 1.97)));
  const bar = (d: FN): FN => smoothstep(W, W * 0.35, abs(d));
  const inX = smoothstep(0.1, 0.16, f).mul(smoothstep(0.9, 0.84, f));
  const inY = step(0.0, y).mul(step(y, 1.0));
  const below = step(y, 0.9);
  const headline = bar(y.sub(0.9)).mul(0.9);
  const h1 = on(1).mul(bar(y.sub(0.12))).mul(inX);
  const h2 = on(2).mul(bar(y.sub(0.5))).mul(inX).mul(step(0.5, f).add(on(6)).min(1.0));
  const vL = on(3).mul(bar(f.sub(0.22).mul(1.4))).mul(below);
  const vM = on(4).mul(bar(f.sub(0.5).mul(1.4))).mul(below).mul(step(0.3, y));
  const vR = on(5).mul(bar(f.sub(0.78).mul(1.4))).mul(below);
  const dg = on(7).mul(bar(f.sub(0.2).div(0.6).sub(y.mul(0.9)).mul(0.6))).mul(inX).mul(below);
  return headline.add(h1).add(h2).add(vL).add(vM).add(vR).add(dg).min(1.0).mul(inY);
}

function additive(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

interface Shard {
  mesh: THREE.Mesh;
  home: THREE.Vector3;
  homeWorld: THREE.Vector3;
  dir: THREE.Vector3;
  dist: number;
  axis: THREE.Vector3;
  spin: number;
  delay: number;
}

/** Glass prism for one triangular shard, centred on its centroid. `bary` drives the glowing edges (sides = all edge). */
function shardGeometry(a: THREE.Vector2, b: THREE.Vector2, c: THREE.Vector2, centroid: THREE.Vector2): THREE.BufferGeometry {
  const P = [a, b, c];
  const pos: number[] = [];
  const uvs: number[] = [];
  const bary: number[] = [];
  const zF = SHARD_TH / 2;
  const slabUv = (p: THREE.Vector2): [number, number] => [p.x / SLAB.W + 0.5, p.y / SLAB.H + 0.5];
  const push = (p: THREE.Vector2, z: number, br: readonly [number, number, number]): void => {
    pos.push(p.x - centroid.x, p.y - centroid.y, z);
    uvs.push(...slabUv(p));
    bary.push(br[0], br[1], br[2]);
  };
  const B: readonly (readonly [number, number, number])[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ];
  // keep the front face counter-clockwise
  const ccw = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) > 0;
  const order = ccw ? [0, 1, 2] : [0, 2, 1];
  for (const k of order) push(P[k]!, zF, B[k]!);
  for (const k of [order[0]!, order[2]!, order[1]!]) push(P[k]!, -zF, B[k]!);
  const Z: readonly [number, number, number] = [0, 0, 0];
  for (let e = 0; e < 3; e++) {
    const p = P[order[e]!]!;
    const q = P[order[(e + 1) % 3]!]!;
    push(p, zF, Z);
    push(p, -zF, Z);
    push(q, zF, Z);
    push(q, zF, Z);
    push(p, -zF, Z);
    push(q, -zF, Z);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute('bary', new THREE.Float32BufferAttribute(bary, 3));
  return geo;
}

const eyeOfAgamotto: CinematicDef = {
  id: 'eye-of-agamotto',
  title: "L'OCCHIO DI AGAMOTTO",
  subtitle: 'Doctor Strange — Dormammu, sono venuto a trattare.',
  owner: 'doctor-strange',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, vfx, slab, rest, colors, character } = ctx;
    const c = cutscene(ctx, tl);
    const g = slab.group;
    const C = rest.position.clone();
    const ped = ctx.pedestalTop.clone();

    const ORANGE = mixHex(ORANGE_REF, colors.primary, 0.25);
    const BLUE = mixHex(BLUE_REF, colors.secondary, 0.25);
    const ORANGE_KEY = mixHex(ORANGE, '#FFE9CF', 0.45);
    const BLUE_KEY = mixHex(BLUE, '#BFD4FF', 0.4);
    const GREEN_KEY = mixHex(GREEN, '#E8FFF0', 0.3);

    /* shared uniforms */
    const clock = uniform(0);
    const uOrange = col(ORANGE);
    const uOrangeHot = col(ORANGE_HOT);
    const uGreen = col(GREEN);
    const uGreenHot = col(GREEN_HOT);
    const uBlue = col(BLUE);
    const uBlueDeep = col(BLUE_DEEP);
    const uGlint = col(BLUE_GLINT);
    const uBasalt = col(BASALT);
    const uBrass = col(BRASS);
    const uTrav = col(TRAVERTINE);
    const uObsidian = col(OBSIDIAN);
    const uGold = col(GOLD);

    // frozen particle time while the Eye holds the moment (restored on skip)
    let frozen = false;
    fx.onDispose(() => {
      if (frozen) vfx.timeScale = 1;
      frozen = false;
    });

    /* ════════════════════════════════════════════════════════════════════
       1 · SLING RING — brass ring prop + spiral + crackling rim + portal iris (slab plane)
       ════════════════════════════════════════════════════════════════════ */
    const portal = fx.add(new THREE.Group());
    portal.position.copy(C);
    portal.rotation.copy(rest.rotation);

    // the spiral drawn by the circling hand
    const spHead = uniform(0);
    const spOp = uniform(1);
    const spiralMat = additive(fx);
    {
      const along = uv().x;
      const across = abs(uv().y.sub(0.5)).mul(2.0);
      const drawn = smoothstep(spHead, spHead.sub(0.012), along);
      const tail = smoothstep(spHead.sub(0.55), spHead.sub(0.04), along);
      const tip = smoothstep(0.07, 0.0, spHead.sub(along)).mul(drawn);
      const core = smoothstep(0.55, 0.0, across);
      const halo = smoothstep(1.0, 0.0, across).pow(2.0).mul(0.45);
      const sparkle = mx_noise_float(vec3(along.mul(70.0), clock.mul(26.0), across.mul(2.0))).mul(0.45).add(0.8);
      spiralMat.colorNode = mix(uOrange, uOrangeHot, core.mul(0.45).add(tip)).mul(float(3.0).add(tip.mul(4.0)));
      spiralMat.opacityNode = core.add(halo).mul(drawn).mul(tail.mul(0.85).add(0.15)).mul(sparkle).mul(spOp).min(1.0);
    }
    const spiralPts: THREE.Vector2[] = [];
    for (let k = 0; k <= 160; k++) spiralPts.push(spiralPoint(k / 160, new THREE.Vector2()));
    const spiral = new THREE.Mesh(
      ribbonGeometry(spiralPts, (s) => 0.012 + 0.02 * s),
      spiralMat,
    );
    spiral.position.z = 0.02;
    spiral.renderOrder = 32;
    spiral.frustumCulled = false;

    // the rim: a ring of spitting sparks, traced from the spiral's end angle, flowing around
    const rimTrace = uniform(0);
    const rimOp = uniform(1);
    const rimI = uniform(3.2);
    const rimMat = additive(fx);
    {
      const q = uv().sub(0.5).mul(2 * RIM_OUT);
      const r = length(q);
      const a = atan(q.y, q.x);
      const f = fract(a.sub(A_END).div(TAU).add(8.0));
      const drawn = smoothstep(rimTrace, rimTrace.sub(0.006), f).max(step(0.999, rimTrace));
      const head = smoothstep(0.09, 0.0, rimTrace.sub(f)).mul(drawn).mul(float(1).sub(step(0.999, rimTrace)));
      const flow = a.sub(clock.mul(5.0));
      const n1 = mx_noise_float(vec3(cos(flow).mul(7.0), sin(flow).mul(7.0), r.mul(9.0).sub(clock.mul(3.0))));
      const n2 = mx_noise_float(vec3(cos(flow).mul(26.0), sin(flow).mul(26.0), clock.mul(11.0)));
      const grain = smoothstep(0.15, 0.75, n2.mul(0.5).add(0.5));
      const d = abs(r.sub(RIM_R));
      const band = smoothstep(n1.mul(0.02).add(0.05), 0.0, d);
      const core = smoothstep(0.013, 0.0, d);
      const fuzz = smoothstep(0.17, 0.0, d).mul(grain).mul(0.55);
      rimMat.colorNode = mix(uOrange, uOrangeHot, core.add(head).min(1.0)).mul(rimI).mul(float(1).add(head.mul(2.0)));
      rimMat.opacityNode = band.mul(grain.mul(0.5).add(0.6)).add(core).add(fuzz).mul(drawn).mul(rimOp).min(1.0);
    }
    const rim = new THREE.Mesh(new THREE.RingGeometry(RIM_R - 0.18, RIM_OUT, 180, 1), rimMat);
    rim.position.z = 0.01;
    rim.renderOrder = 31;
    rim.frustumCulled = false;

    // the iris onto the Mirror Dimension: log-polar kaleidoscope tunnel of lit windows
    const open = uniform(0);
    const pOp = uniform(0.94);
    const discMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
    );
    {
      const SEG = 8;
      const q = uv().sub(0.5).mul(2.0);
      const r = length(q);
      const a = atan(q.y, q.x);
      const inside = smoothstep(open, open.sub(0.04), r);
      const af = abs(fract(a.mul(SEG / TAU).add(8.0)).sub(0.5)).mul(TAU / SEG);
      const depth = log(r.max(0.02)).negate();
      const row = depth.mul(5.1).sub(clock.mul(3.4));
      const colX = af.mul((SEG / Math.PI) * 2.4);
      const rowF = fract(row);
      const colF = fract(colX);
      const win = step(0.2, colF).mul(step(colF, 0.8)).mul(step(0.24, rowF)).mul(step(rowF, 0.76));
      const lit = step(0.64, hash(floor(row).mul(7.0).add(floor(colX).mul(13.0))));
      const mirrorSeam = smoothstep(0.014, 0.0, abs(af.sub(Math.PI / SEG))).add(smoothstep(0.014, 0.0, af));
      const vanish = smoothstep(2.0, 3.9, depth);
      const irisEdge = smoothstep(0.06, 0.0, abs(r.sub(open)));
      const base = mix(uBlueDeep, uBlue, smoothstep(0.0, 3.4, depth).mul(0.55));
      const windows = mix(uBlue.mul(0.55), uOrange.mul(1.7), lit).mul(win);
      discMat.colorNode = base
        .mul(0.6)
        .add(windows)
        .add(uGlint.mul(vanish.mul(2.2)))
        .add(uOrange.mul(mirrorSeam.mul(0.9)))
        .add(uOrangeHot.mul(irisEdge.mul(3.0)));
      discMat.opacityNode = inside.mul(pOp).add(irisEdge.mul(pOp)).min(1.0);
    }
    const disc = new THREE.Mesh(new THREE.CircleGeometry(RIM_R, 96), discMat);
    disc.renderOrder = 30;
    disc.frustumCulled = false;

    // the SLING RING itself: two linked brass finger loops, glowing hot orange at the rim while it draws
    const slingGlow = uniform(0.12);
    const slingMat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 1, roughness: 0.26, fog: false }));
    {
      const n = mx_noise_float(vec3(positionLocal.mul(60.0)));
      slingMat.colorNode = col(RING_BRASS).mul(n.mul(0.12).add(0.92));
      slingMat.emissiveNode = mix(uOrange, uOrangeHot, float(0.3)).mul(slingGlow);
    }
    const sling = new THREE.Group();
    const loopGeo = new THREE.TorusGeometry(0.052, 0.012, 10, 40);
    for (const sx of [-1, 1]) {
      const loop = new THREE.Mesh(loopGeo, slingMat);
      loop.position.x = sx * 0.05;
      loop.frustumCulled = false;
      loop.renderOrder = 33;
      sling.add(loop);
    }
    sling.scale.setScalar(2.3);
    sling.position.z = 0.07;
    sling.visible = false;
    portal.add(disc, rim, spiral, sling);

    /* ════════════════════════════════════════════════════════════════════
       2 · MIRROR DIMENSION — eight mirrored copies of the table fold into a kaleidoscope
       ════════════════════════════════════════════════════════════════════ */
    const panelOp = uniform(0);
    const panelGlow = uniform(1);
    const panelMat = fx.track(
      new THREE.MeshStandardNodeMaterial({
        metalness: 0.9,
        roughness: 0.17,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        fog: false,
      }),
    );
    {
      const pu = uv();
      const tint = attribute<'float'>('tint', 'float');
      const grid = pu.mul(vec2(3.0, 7.0));
      const id = floor(grid);
      const cc = fract(grid);
      const cellEdge = min(min(cc.x, float(1).sub(cc.x)), min(cc.y, float(1).sub(cc.y)));
      const seam = smoothstep(0.045, 0.012, cellEdge);
      const inlay = smoothstep(0.1, 0.13, cellEdge);
      const lit = step(0.8, hash(id.x.add(id.y.mul(7.0)).add(tint.mul(31.0))));
      const e = min(min(pu.x, float(1).sub(pu.x)), min(pu.y, float(1).sub(pu.y)));
      const edge = smoothstep(0.035, 0.0, e);
      const sheen = smoothstep(0.07, 0.0, abs(fract(pu.x.mul(0.7).add(pu.y.mul(1.1)).sub(clock.mul(0.9))).sub(0.5)));
      const edgeCol = mix(uOrange, uBlue, tint);
      panelMat.colorNode = uBasalt;
      panelMat.emissiveNode = uTrav
        .mul(inlay.mul(0.07))
        .add(uBrass.mul(seam.mul(0.9)))
        .add(uOrange.mul(lit.mul(inlay).mul(0.9)))
        .add(edgeCol.mul(edge.mul(3.2)))
        .add(uGlint.mul(sheen.mul(0.55)))
        .mul(panelGlow);
      panelMat.opacityNode = panelOp.mul(edge.mul(0.1).add(0.9));
    }
    const panelGeo = [0, 1].map((t) => {
      const geo = new THREE.PlaneGeometry(PW, PH, 1, 1);
      geo.setAttribute('tint', new THREE.Float32BufferAttribute([t, t, t, t], 1));
      return geo;
    });
    const kaleido = fx.add(new THREE.Group());
    kaleido.position.copy(C);
    kaleido.scale.setScalar(1e-4);
    const panels: THREE.Mesh[] = [];
    for (let i = 0; i < PANEL_N; i++) {
      const pivot = new THREE.Group();
      pivot.rotation.z = (i / PANEL_N) * TAU;
      const mesh = new THREE.Mesh(panelGeo[i % 2]!, panelMat);
      if (i % 2 === 1) mesh.scale.x = -1; // kaleidoscope: every other copy is mirrored
      mesh.renderOrder = 28;
      mesh.frustumCulled = false;
      pivot.add(mesh);
      kaleido.add(pivot);
      panels.push(mesh);
    }

    /* ════════════════════════════════════════════════════════════════════
       3 · SHARDS — the slab in 48 glass pieces (portrait, obsidian frame, kintsugi veins)
       ════════════════════════════════════════════════════════════════════ */
    const shardGlow = uniform(0);
    const shardEdgeI = uniform(1.4);
    const edgeHeat = uniform(0);
    const shardMat = fx.track(new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide, fog: false }));
    {
      const bary = attribute<'vec3'>('bary', 'vec3');
      const edge = smoothstep(0.075, 0.0, min(min(bary.x, bary.y), bary.z));
      const su = uv();
      const winUv = su.sub(vec2(WIN_U0, WIN_V0)).div(vec2(WIN_SU, WIN_SV));
      const inWin = step(0.0, winUv.x).mul(step(winUv.x, 1.0)).mul(step(0.0, winUv.y)).mul(step(winUv.y, 1.0));
      const pTex = slab.portraitNode.value as THREE.Texture;
      // same framing as the slab's own window (×1.08 inset + cover-fit), so the fused slab doesn't jump
      const pix = texture(pTex, winUv.sub(0.5).div(1.08).add(0.5).mul(slab.portraitRepeat).add(slab.portraitOffset));
      const vein = smoothstep(0.035, 0.0, abs(mx_noise_float(vec3(su.mul(vec2(5.0, 8.0)), 2.7))));
      const frame = uObsidian.add(uGold.mul(vein.mul(0.9)));
      const base = mix(frame, pix.rgb, inWin);
      shardMat.colorNode = base
        .mul(float(1).sub(shardGlow.mul(0.3)))
        .add(uGreen.mul(shardGlow.mul(0.35)))
        .add(mix(uGreen, uGreenHot, edgeHeat).mul(edge.mul(shardEdgeI)));
    }
    // jittered grid → triangles
    const gv: THREE.Vector2[] = [];
    for (let y = 0; y <= ROWS; y++) {
      for (let x = 0; x <= COLS; x++) {
        const bx = x === 0 || x === COLS;
        const by = y === 0 || y === ROWS;
        const jx = bx ? 0 : rand(-0.32, 0.32) / COLS;
        const jy = by ? 0 : rand(-0.32, 0.32) / ROWS;
        gv.push(new THREE.Vector2((x / COLS - 0.5 + jx) * SLAB.W, (y / ROWS - 0.5 + jy) * SLAB.H));
      }
    }
    const vid = (x: number, y: number): number => y * (COLS + 1) + x;
    const tris: [number, number, number][] = [];
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const a = vid(x, y);
        const b = vid(x + 1, y);
        const cc = vid(x + 1, y + 1);
        const d = vid(x, y + 1);
        if (Math.random() < 0.5) tris.push([a, b, cc], [a, cc, d]);
        else tris.push([a, b, d], [b, cc, d]);
      }
    }
    const shardRoot = fx.add(new THREE.Group());
    shardRoot.position.copy(C);
    shardRoot.rotation.copy(rest.rotation);
    shardRoot.updateMatrixWorld(true);
    const shardZ = SLAB.D / 2 - SHARD_TH / 2 + 0.004;
    const shards: Shard[] = tris.map(([ia, ib, ic]) => {
      const a = gv[ia]!;
      const b = gv[ib]!;
      const cc = gv[ic]!;
      const centroid = new THREE.Vector2().add(a).add(b).add(cc).multiplyScalar(1 / 3);
      const mesh = new THREE.Mesh(shardGeometry(a, b, cc, centroid), shardMat);
      mesh.frustumCulled = false;
      mesh.renderOrder = 19;
      const home = new THREE.Vector3(centroid.x, centroid.y, shardZ);
      mesh.position.copy(home);
      shardRoot.add(mesh);
      const rad = Math.hypot(centroid.x / (SLAB.W / 2), centroid.y / (SLAB.H / 2)) / Math.SQRT2;
      const dir = new THREE.Vector3(centroid.x * 1.6 + rand(-0.3, 0.3), centroid.y * 1.1 + rand(-0.25, 0.35), rand(0.25, 0.85)).normalize();
      return {
        mesh,
        home,
        homeWorld: home.clone().applyMatrix4(shardRoot.matrixWorld),
        dir,
        dist: rand(0.7, 1.3) * (0.75 + 0.7 * rad),
        axis: new THREE.Vector3(rand(-1, 1), rand(-1, 1), rand(-1, 1)).normalize(),
        spin: rand(2.5, 6) * (Math.random() < 0.5 ? -1 : 1),
        // the rewind locks the centre first and the frame last
        delay: 0.2 * clamp01(rad),
      };
    });
    shardRoot.scale.setScalar(1e-4);
    /** Flight parameter of a shard at time T: 0 = home, 1 = furthest. Forward burst, hang, exact rewind. */
    const shardU = (sh: Shard, T: number): number => {
      if (T <= T_SHATTER) return 0;
      if (T < T_HANG) return 0.86 * (1 - (1 - (T - T_SHATTER) / (T_HANG - T_SHATTER)) ** 4);
      const tr = T_REWIND + sh.delay;
      if (T < tr) return 0.86 + 0.14 * Math.sin(((T - T_HANG) / (tr - T_HANG)) * HALF_PI);
      return 1 - clamp01((T - tr) / (T_FUSE - tr)) ** 2.3;
    };

    // healing seams on the real slab (interior edges of the shard mesh), flashing kintsugi gold
    const healR = uniform(0);
    const seamOp = uniform(0);
    const seamMat = additive(fx, THREE.FrontSide);
    {
      const rr = length(positionLocal.xy.div(vec2(SLAB.W / 2, SLAB.H / 2))).mul(1 / Math.SQRT2);
      const healed = smoothstep(healR.sub(0.12), healR, rr);
      const flash = smoothstep(healR.add(0.18), healR, rr);
      seamMat.colorNode = mix(uGreenHot, uGold, flash).mul(float(2.6).add(flash.mul(1.6)));
      seamMat.opacityNode = healed.mul(seamOp);
    }
    const seamGeo = ((): THREE.BufferGeometry => {
      const count = new Map<string, number>();
      for (const t of tris) {
        for (let e = 0; e < 3; e++) {
          const p = t[e]!;
          const q = t[(e + 1) % 3]!;
          const key = p < q ? `${p}-${q}` : `${q}-${p}`;
          count.set(key, (count.get(key) ?? 0) + 1);
        }
      }
      const pos: number[] = [];
      const z = SLAB.D / 2 + 0.012;
      const hw = 0.0065;
      for (const [key, n] of count) {
        if (n < 2) continue;
        const [ps, qs] = key.split('-');
        const p = gv[Number(ps)]!;
        const q = gv[Number(qs)]!;
        const dx = q.x - p.x;
        const dy = q.y - p.y;
        const L = Math.hypot(dx, dy) || 1;
        const nx = (-dy / L) * hw;
        const ny = (dx / L) * hw;
        pos.push(p.x + nx, p.y + ny, z, p.x - nx, p.y - ny, z, q.x + nx, q.y + ny, z);
        pos.push(q.x + nx, q.y + ny, z, p.x - nx, p.y - ny, z, q.x - nx, q.y - ny, z);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      return geo;
    })();
    const seams = new THREE.Mesh(seamGeo, seamMat);
    seams.renderOrder = 27;
    seams.frustumCulled = false;
    fx.add(seams, slab.body);

    /* ════════════════════════════════════════════════════════════════════
       4 · TIME STONE — runic rings wrapping the slab's axis, eye mandala, clock pointer
       ════════════════════════════════════════════════════════════════════ */
    const ringOp = uniform(0);
    const ringHeat = uniform(0);
    const ringMat = additive(fx);
    {
      const seed = attribute<'float'>('seed', 'float');
      const u = uv().x;
      const v = uv().y;
      const wrap = clamp(clock.sub(T_EYE).sub(seed).div(0.3), 0.0, 1.0).mul(1.02);
      const drawn = smoothstep(wrap, wrap.sub(0.012), u);
      const head = smoothstep(0.06, 0.0, wrap.sub(u)).mul(drawn).mul(float(1).sub(step(1.0, wrap)));
      const edges = smoothstep(0.1, 0.03, v).add(smoothstep(0.9, 0.97, v));
      const script = glyphs(u.mul(90.0), v.sub(0.2).div(0.6), seed.mul(31.0));
      const ticks = smoothstep(0.18, 0.04, abs(fract(u.mul(180.0)).sub(0.5))).mul(step(v, 0.16).add(step(0.84, v))).mul(0.5);
      const face = mix(float(0.38), float(1.0), faceDirection.mul(0.5).add(0.5));
      ringMat.colorNode = mix(uGreen, uGreenHot, head.add(ringHeat).min(1.0)).mul(float(2.4).add(head.mul(3.0)).add(ringHeat.mul(2.0)));
      ringMat.opacityNode = edges.add(script.mul(0.9)).add(ticks).mul(drawn).mul(ringOp).mul(face).min(1.0);
    }
    const ringPivots: THREE.Group[] = [];
    const ringMeshes: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.CylinderGeometry(1, 1, 1, 128, 1, true);
      const n = (geo.attributes.position as THREE.BufferAttribute).count;
      geo.setAttribute('seed', new THREE.Float32BufferAttribute(new Array<number>(n).fill(RING_DELAY[i]!), 1));
      const mesh = new THREE.Mesh(geo, ringMat);
      mesh.renderOrder = 26;
      mesh.frustumCulled = false;
      const pivot = fx.add(new THREE.Group());
      pivot.rotation.set(RING_TILT[i]![0], 0, RING_TILT[i]![1]);
      pivot.scale.setScalar(1e-4);
      pivot.add(mesh);
      ringPivots.push(pivot);
      ringMeshes.push(mesh);
    }
    const release = { v: 0 };

    // the eye mandala behind the slab
    const faceDraw = uniform(0);
    const faceOp = uniform(1);
    const faceMat = additive(fx);
    {
      const q = uv().sub(0.5).mul(2.0);
      const r = length(q);
      const a01 = fract(atan(q.y, q.x).div(TAU).add(1.0));
      const L = (rad: number, w: number): FN => smoothstep(w, w * 0.3, abs(r.sub(rad)));
      const rings = L(0.97, 0.012).add(L(0.93, 0.008)).add(L(0.705, 0.01)).add(L(0.5, 0.008).mul(0.8)).add(L(0.31, 0.008).mul(0.6));
      const band = glyphs(a01.mul(48.0), r.sub(0.745).div(0.15), float(7.0)).mul(0.9);
      const ticks = smoothstep(0.12, 0.03, abs(fract(a01.mul(60.0)).sub(0.5))).mul(step(0.905, r)).mul(step(r, 0.928));
      const s1 = max(abs(q.x), abs(q.y));
      const qd = vec2(q.x.add(q.y), q.x.sub(q.y)).mul(0.7071);
      const s2 = max(abs(qd.x), abs(qd.y));
      const star = smoothstep(0.012, 0.004, abs(s1.sub(0.47))).add(smoothstep(0.012, 0.004, abs(s2.sub(0.47)))).mul(step(0.32, r));
      const drawn = smoothstep(faceDraw, faceDraw.sub(0.025), r);
      const front = smoothstep(0.07, 0.0, abs(r.sub(faceDraw))).mul(step(faceDraw, 1.04));
      faceMat.colorNode = mix(uGreen, uGreenHot, front.add(0.12)).mul(float(2.1).add(front.mul(3.0)));
      faceMat.opacityNode = rings.add(band).add(ticks.mul(0.7)).add(star.mul(0.75)).mul(drawn).add(front.mul(0.35)).mul(faceOp).min(1.0);
    }
    const faceRoot = fx.add(new THREE.Group());
    faceRoot.position.set(C.x, C.y + 0.02, C.z - 0.42);
    faceRoot.rotation.x = rest.rotation.x;
    const faceMesh = new THREE.Mesh(new THREE.PlaneGeometry(FACE * 2, FACE * 2), faceMat);
    faceMesh.renderOrder = 18;
    faceMesh.frustumCulled = false;

    // the Eye of Agamotto: a vesica lens that opens and blinks shut (upright, not spinning)
    const eyeH = uniform(0);
    const eyeOp = uniform(1);
    const eyeMat = additive(fx);
    {
      const W = 1.6;
      const q = uv().sub(0.5).mul(2.0);
      const hh = max(eyeH, 0.004);
      const R = hh.mul(hh).add((W * W) / 4).div(hh.mul(2.0));
      const dTop = length(q.sub(vec2(0.0, hh.sub(R)))).sub(R);
      const dBot = length(q.sub(vec2(0.0, R.sub(hh)))).sub(R);
      const d = max(dTop, dBot);
      const inside = smoothstep(0.02, -0.02, d);
      const outline = smoothstep(0.035, 0.008, abs(d)).mul(step(0.006, eyeH));
      const rq = length(q);
      const irisR = min(hh.mul(0.8), 0.36);
      const iris = smoothstep(0.014, 0.0, abs(rq.sub(irisR))).add(smoothstep(irisR, 0.0, rq).mul(0.5)).mul(inside);
      const pupil = smoothstep(irisR.mul(0.32), irisR.mul(0.2), rq).mul(inside);
      eyeMat.colorNode = mix(uGreen, uGreenHot, outline.mul(0.5).add(pupil)).mul(3.0);
      eyeMat.opacityNode = outline.add(iris).add(inside.mul(0.16)).add(pupil).mul(eyeOp).min(1.0);
    }
    const eye = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), eyeMat);
    eye.position.z = 0.012;
    eye.renderOrder = 18;
    eye.frustumCulled = false;

    // the clock pointer (ticks forward twice, then rewinds)
    const handH = fx.glowMaterial({ color: GREEN_HOT, intensity: 3.2, opacity: 0 });
    const handGeo = new THREE.PlaneGeometry(0.028, 0.68);
    handGeo.translate(0, 0.45 + 0.34, 0);
    const hand = new THREE.Mesh(handGeo, handH.material);
    hand.renderOrder = 19;
    hand.frustumCulled = false;
    const handPivot = new THREE.Group();
    handPivot.position.z = 0.02;
    handPivot.add(hand);
    faceRoot.add(faceMesh, eye, handPivot);
    faceRoot.scale.setScalar(1e-4);

    /* ════════════════════════════════════════════════════════════════════
       5 · SERAPHIM SHIELDS — orange spell circles beside the slab
       ════════════════════════════════════════════════════════════════════ */
    const shDraw = uniform(0);
    const shOp = uniform(1);
    const shI = uniform(2.6);
    const innerAng = uniform(0);
    const shieldMat = additive(fx);
    {
      const q = uv().sub(0.5).mul(2.0);
      const r = length(q);
      const a = atan(q.y, q.x);
      const a01 = fract(a.div(TAU).add(1.25));
      const L = (rad: number, w: number): FN => smoothstep(w, w * 0.3, abs(r.sub(rad)));
      const rings = L(0.96, 0.016).add(L(0.9, 0.01)).add(L(0.64, 0.012)).add(L(0.6, 0.006)).add(L(0.22, 0.01));
      const band = glyphs(a01.mul(32.0), r.sub(0.665).div(0.21), float(11.0));
      const ticks = smoothstep(0.14, 0.04, abs(fract(a01.mul(24.0)).sub(0.5))).mul(step(0.905, r)).mul(step(r, 0.955));
      const ca = cos(innerAng);
      const sa = sin(innerAng);
      const qi = vec2(q.x.mul(ca).sub(q.y.mul(sa)), q.x.mul(sa).add(q.y.mul(ca)));
      const s1 = max(abs(qi.x), abs(qi.y));
      const qd = vec2(qi.x.add(qi.y), qi.x.sub(qi.y)).mul(0.7071);
      const s2 = max(abs(qd.x), abs(qd.y));
      const star = smoothstep(0.016, 0.005, abs(s1.sub(0.4))).add(smoothstep(0.016, 0.005, abs(s2.sub(0.4))));
      const crackle = mx_noise_float(vec3(cos(a).mul(9.0), sin(a).mul(9.0), clock.mul(10.0))).mul(0.35).add(1.0);
      const outer = rings.add(band).add(ticks.mul(0.7)).mul(step(a01, shDraw));
      const inner = star.mul(smoothstep(0.45, 0.85, shDraw));
      const fill = smoothstep(1.0, 0.15, r).mul(0.07);
      shieldMat.colorNode = mix(uOrange, uOrangeHot, float(0.22)).mul(shI).mul(crackle);
      shieldMat.opacityNode = outer.add(inner).add(fill).mul(shOp).min(1.0);
    }
    const shieldGeo = new THREE.PlaneGeometry(SHIELD * 2, SHIELD * 2);
    const shields = [-1, 1].map((side) => {
      const mesh = fx.add(new THREE.Mesh(shieldGeo, shieldMat));
      mesh.position.set(C.x + side * SHIELD_X, C.y + 0.02, C.z + 0.3);
      mesh.rotation.set(rest.rotation.x, -side * 0.36, 0);
      mesh.scale.setScalar(1e-4);
      mesh.renderOrder = 29;
      mesh.frustumCulled = false;
      return mesh;
    });

    /* ════════════════════════════════════════════════════════════════════
       6 · SEAL OF THE VISHANTI — the Sanctum Sanctorum's round window, blooming behind the slab
       ════════════════════════════════════════════════════════════════════ */
    const sealDraw = uniform(0);
    const sealOp = uniform(0);
    const sealSpin = uniform(0);
    const sealMat = additive(fx);
    {
      const q0 = uv().sub(0.5).mul(2.0);
      const cs = cos(sealSpin);
      const sn = sin(sealSpin);
      const q = vec2(q0.x.mul(cs).sub(q0.y.mul(sn)), q0.x.mul(sn).add(q0.y.mul(cs)));
      const r = length(q0);
      const a = atan(q.y, q.x);
      const a01 = fract(a.div(TAU).add(1.0));
      const L = (rad: number, w: number): FN => smoothstep(w, w * 0.3, abs(r.sub(rad)));
      const inWin = step(0.43, r).mul(step(r, 0.93));
      const rings = L(0.975, 0.014).add(L(0.935, 0.007)).add(L(0.43, 0.012)).add(L(0.395, 0.006)).add(L(0.15, 0.01).mul(0.8));
      // four sweeping spokes: the angle bends with the radius (the window's swirl)
      const sw = fract(a.add(r.mul(2.1)).mul(4 / TAU).add(8.0));
      const spokes = smoothstep(0.02, 0.006, abs(sw.sub(0.5)).mul(r.mul(TAU / 4))).mul(inWin);
      // three great arcs crossing the window (the triple wave of the Vishanti)
      let arcs: FN = float(0);
      for (let k = 0; k < 3; k++) {
        const th = HALF_PI + (k * TAU) / 3;
        const ck = vec2(Math.cos(th) * 0.4, Math.sin(th) * 0.4);
        arcs = arcs.add(smoothstep(0.016, 0.005, abs(length(q.sub(ck)).sub(0.62))));
      }
      arcs = arcs.mul(step(r, 0.935)).min(1.0);
      const ticks = smoothstep(0.14, 0.04, abs(fract(a01.mul(72.0)).sub(0.5))).mul(step(0.94, r)).mul(step(r, 0.968));
      const core = smoothstep(0.15, 0.0, r).mul(0.5);
      const drawn = smoothstep(sealDraw, sealDraw.sub(0.03), r);
      const front = smoothstep(0.06, 0.0, abs(r.sub(sealDraw))).mul(step(sealDraw, 1.02));
      sealMat.colorNode = mix(uOrange, uOrangeHot, front.add(0.3).min(1.0)).mul(float(1.7).add(front.mul(2.2)));
      sealMat.opacityNode = rings
        .add(spokes.mul(0.85))
        .add(arcs.mul(0.7))
        .add(ticks.mul(0.6))
        .add(core)
        .mul(drawn)
        .add(front.mul(0.3))
        .mul(sealOp)
        .min(1.0);
    }
    const seal = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(SEAL * 2, SEAL * 2), sealMat));
    seal.position.set(C.x, C.y + 0.06, C.z - 0.72);
    seal.rotation.x = rest.rotation.x;
    seal.renderOrder = 17;
    seal.frustumCulled = false;
    seal.scale.setScalar(1e-4);

    /* ════════════════════════════════════════════════════════════════════
       per-frame driver (zero allocations): everything is a function of the timeline clock
       ════════════════════════════════════════════════════════════════════ */
    const _q = new THREE.Quaternion();
    const _v2 = new THREE.Vector2();
    let slingLive = true;
    let panelsLive = true;
    let shardsLive = true;
    let ringsLive = true;
    let faceLive = true;
    let shieldsLive = true;
    let sealLive = true;

    const handAngle = (T: number): number => {
      let a = -(Math.PI / 6) * (easeOutBack(clamp01((T - TICK_A) / 0.07), 3) + easeOutBack(clamp01((T - TICK_B) / 0.07), 3));
      if (T > T_REWIND) {
        const k = clamp01((T - T_REWIND) / (T_FUSE - T_REWIND));
        a += TAU * 2.6 * k * k;
      }
      return a;
    };

    fx.onUpdate(() => {
      const T = tl.time();
      clock.value = T;

      if (slingLive) {
        // the ring rides the tip of the spiral, then runs once around the rim, spinning on itself
        if (spHead.value < 1) spiralPoint(Math.max(0, spHead.value), _v2);
        else {
          const ang = A_END + rimTrace.value * TAU;
          _v2.set(Math.cos(ang) * RIM_R, Math.sin(ang) * RIM_R);
        }
        sling.position.set(_v2.x, _v2.y, 0.07);
        sling.rotation.set(0.42 * Math.sin(T * 5.0), 0.36 * Math.cos(T * 4.1), T * 7.5);
      }

      if (panelsLive) {
        if (T < T_FOLD) kaleido.scale.setScalar(1e-4);
        else {
          kaleido.scale.setScalar(1);
          const k = clamp01((T - T_FOLD) / 0.42);
          const fe = easeInOutCubic(k);
          const cr = clamp01((T - T_CRASH) / (T_SHATTER - T_CRASH));
          const cc = cr * cr;
          const r = lerp(2.9, 1.32, easeOutCubic(k)) * (1 - 0.9 * cc);
          kaleido.rotation.z = -(T - T_FOLD) * 1.25 - cc * 1.4;
          for (let i = 0; i < PANEL_N; i++) {
            const p = panels[i]!;
            p.rotation.x = HALF_PI * fe + 0.16 * Math.sin(T * 7.5 + i * 1.9) * k * (1 - cr) + cc * 0.3;
            p.position.set(0, r, lerp(0, 0.85, fe));
          }
        }
      }

      if (shardsLive) {
        if (T < T_SHATTER) shardRoot.scale.setScalar(1e-4);
        else {
          shardRoot.scale.setScalar(1);
          for (let i = 0; i < shards.length; i++) {
            const sh = shards[i]!;
            const u = shardU(sh, T);
            sh.mesh.position.copy(sh.home).addScaledVector(sh.dir, sh.dist * u);
            sh.mesh.position.y -= 0.22 * u * u;
            _q.setFromAxisAngle(sh.axis, sh.spin * u);
            sh.mesh.quaternion.copy(_q);
          }
        }
      }

      if (ringsLive && T >= T_EYE) {
        const rel = release.v;
        for (let i = 0; i < 3; i++) {
          const pivot = ringPivots[i]!;
          const mesh = ringMeshes[i]!;
          pivot.scale.setScalar(1);
          const k = clamp01((T - T_EYE - RING_DELAY[i]!) / 0.34);
          pivot.position.set(C.x, lerp(ped.y + 0.06, C.y + RING_Y[i]!, easeOutCubic(k)), C.z);
          const rad = RING_R[i]! * lerp(0.62, 1, easeOutBack(k, 1.6)) * (1 + 0.7 * rel);
          mesh.scale.set(rad, RING_H[i]! * (1 - 0.75 * rel), rad);
          let ang = RING_SPIN[i]! * Math.max(0, Math.min(T, T_REWIND) - T_EYE);
          if (T > T_REWIND) {
            const kk = Math.min(T, T_FUSE + 0.3) - T_REWIND;
            ang -= Math.sign(RING_SPIN[i]!) * 12 * kk * kk;
          }
          mesh.rotation.y = ang;
        }
      }

      if (faceLive && T >= T_EYE) {
        if (faceRoot.scale.x < 0.01) faceRoot.scale.setScalar(1);
        let a = -0.45 * Math.max(0, Math.min(T, T_REWIND) - T_EYE);
        if (T > T_REWIND) {
          const kk = Math.min(T, T_FUSE + 0.2) - T_REWIND;
          a += 4.2 * kk * kk;
        }
        faceMesh.rotation.z = a;
        handPivot.rotation.z = handAngle(T);
      }

      if (shieldsLive && T >= T_SHIELD) {
        const s = T - T_SHIELD;
        const s2 = Math.min(s, 0.3);
        const ang = 1.5 * s + 9 * s2 * s2 + (s > 0.3 ? 5.4 * (s - 0.3) : 0);
        shields[0]!.rotation.z = ang;
        shields[1]!.rotation.z = -ang;
        innerAng.value = -ang * 1.7;
      }

      if (sealLive && T >= T_HERO) sealSpin.value = -(T - T_HERO) * 0.35;
    });

    /* ════════════════════════════════════════════════════════════════════
       timeline
       ════════════════════════════════════════════════════════════════════ */
    let crackle: Voice | null = null;

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.06, exposure: 0.72, key: 0.12, duration: 0.35 });
    c.caption(0.2, {
      speaker: 'Doctor Strange',
      line: 'Dormammu, sono venuto a trattare.',
      original: "Dormammu, I've come to bargain.",
      cps: 36,
      hold: 0.75,
    });

    // S1 — SLING RING: tight on the empty air, pulling back as the spell grows
    c.shot(0, orbit({ yaw: -24, pitch: 2, dist: 2.15, fov: 34 }), {
      to: orbit({ yaw: -13, pitch: 3, dist: 3.75, fov: 40 }),
      hold: T_S2,
      ease: 'power2.inOut',
      roll: 0.05,
      rollTo: 0.0,
    });
    tl.set(sling, { visible: true }, T_DRAW - 0.06);
    tl.fromTo(sling.scale, { x: 0.01, y: 0.01, z: 0.01 }, { x: 2.3, y: 2.3, z: 2.3, duration: 0.12, ease: 'back.out(2)', immediateRender: false }, T_DRAW - 0.06);
    tl.call(() => {
      fx.key({ color: ORANGE_KEY, intensity: 0.5, angle: 0.2, duration: 0.35 });
      fx.pedestalGlow(ORANGE, 1.4, 0.3);
      fx.light(C, { color: ORANGE, intensity: 9, attack: 0.5, duration: 0.8, distance: 6 });
      crackle = fx.sfx('vfx_flame', { volume: 0.45, rate: 1.3 });
      fx.sfx('ui_hover', { volume: 0.5, rate: 0.7 });
    }, [], T_DRAW - 0.06);
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.32, rate: 1.4 }), [], T_DRAW + 0.12);
    tl.fromTo(spHead, { value: 0 }, { value: 1.03, duration: T_SPIRAL - T_DRAW, ease: 'power1.in', immediateRender: false }, T_DRAW);
    tl.fromTo(rimTrace, { value: 0 }, { value: 1, duration: T_PORTAL - 0.04 - T_SPIRAL, ease: 'none', immediateRender: false }, T_SPIRAL);
    tl.to(slingGlow, { value: 0.9, duration: T_PORTAL - T_DRAW, ease: 'power1.in' }, T_DRAW);
    // the ring zips into the middle as the portal snaps
    tl.call(() => {
      slingLive = false;
    }, [], T_PORTAL - 0.04);
    tl.to(sling.position, { x: 0, y: 0, duration: 0.06, ease: 'power2.in' }, T_PORTAL - 0.04);
    tl.to(sling.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.07, ease: 'power2.in' }, T_PORTAL - 0.03);
    tl.set(sling, { visible: false }, T_PORTAL + 0.05);

    // sparks spit off the moving tip (world positions resolved now, while the portal sits at scale 1)
    portal.updateMatrixWorld(true);
    const v2a = new THREE.Vector2();
    const v2b = new THREE.Vector2();
    const sparkAt = (t: number, local: THREE.Vector2, tangent: THREE.Vector2, count: number): void => {
      const at = new THREE.Vector3(local.x, local.y, 0.02).applyMatrix4(portal.matrixWorld);
      const dir = new THREE.Vector3(tangent.x, tangent.y, 0).transformDirection(portal.matrixWorld);
      tl.call(() => {
        fx.burst({
          count,
          at,
          spread: 0.02,
          velocity: { dir, cone: 0.6, speed: [1.2, 3.2] },
          life: [0.22, 0.45],
          size: [0.018, 0.034],
          color: [SPARK, ORANGE_HOT, ORANGE],
          gravity: 5.5,
          drag: 1.4,
          shape: 'spark',
          stretch: 0.05,
          hot: 0.9,
          intensity: 3.2,
        });
      }, [], t);
    };
    const SPIRAL_D = T_SPIRAL - T_DRAW;
    for (let j = 1; j <= 15; j++) {
      const tt = (j / 15) * SPIRAL_D;
      // power1.in ease of spHead
      const s = Math.min(1, 1.03 * (tt / SPIRAL_D) ** 2);
      spiralPoint(s, v2a);
      spiralPoint(Math.min(1, s + 0.01), v2b);
      sparkAt(T_DRAW + tt, v2a.clone(), v2b.clone().sub(v2a).normalize(), 6);
    }
    for (let t = T_SPIRAL + 0.025; t < T_PORTAL - 0.04; t += 0.025) {
      const ang = A_END + ((t - T_SPIRAL) / (T_PORTAL - 0.04 - T_SPIRAL)) * TAU;
      sparkAt(t, new THREE.Vector2(Math.cos(ang) * RIM_R, Math.sin(ang) * RIM_R), new THREE.Vector2(-Math.sin(ang), Math.cos(ang)), 8);
    }
    // the closed rim rains sparks
    tl.call(() => {
      fx.stream({
        rate: 220,
        duration: T_S2 + 0.25 - (T_PORTAL - 0.06),
        count: 0,
        at: C,
        ring: { radius: [RIM_R * 0.97, RIM_R * 1.03], axis: 'z' },
        velocity: { swirl: [1.6, 3.2], dir: [0, 1, 0], cone: 0.5, speed: [0.1, 0.5] },
        life: [0.3, 0.6],
        size: [0.016, 0.032],
        color: [SPARK, ORANGE_HOT, ORANGE],
        gravity: 6,
        drag: 0.9,
        shape: 'spark',
        stretch: 0.045,
        hot: 0.85,
        intensity: 3,
      });
    }, [], T_PORTAL - 0.06);

    // the portal snaps open (signature)
    tl.call(() => {
      fx.sfx(character.vfx.sfxKey || 'mythic_portal', { volume: 1 });
      fx.flash(ORANGE, 0.14, 0.22);
      fx.shake(0.16);
      fx.fov(4);
      fx.light(C, { color: ORANGE, intensity: 20, duration: 0.55, distance: 7 });
      fx.shockwave(C, { color: ORANGE_HOT, radius: 2.2, duration: 0.45, facing: 'camera', intensity: 2.6, thickness: 0.05 });
      fx.pedestalKick(8, 1.0);
      fx.pedestalGlow(ORANGE_HOT, 3.0, 0.08);
      fx.key({ color: ORANGE_KEY, intensity: 0.8, duration: 0.2 });
    }, [], T_PORTAL);
    tl.to(open, { value: 1, duration: 0.14, ease: 'back.out(1.6)' }, T_PORTAL);
    tl.to(spOp, { value: 0, duration: 0.18, ease: 'power1.in' }, T_PORTAL);
    tl.to(rimI, { value: 4.4, duration: 0.05 }, T_PORTAL);
    tl.to(rimI, { value: 3.2, duration: 0.2 }, T_PORTAL + 0.05);
    c.flare(T_PORTAL, [C.x, C.y, C.z + 0.2], { color: '#FFC07A', width: 7, height: 0.5, in: 0.04, out: 0.45, peak: 0.8 });

    // S2 — MIRROR DIMENSION: dead centre on the portal, the lens dives through, the world folds
    c.shot(T_S2, orbit({ yaw: 0, pitch: 1, dist: 4.4, fov: 44 }), {
      to: orbit({ yaw: 0, pitch: 0, dist: 3.0, fov: 56 }),
      hold: T_SHATTER - T_S2,
      ease: 'power2.inOut',
      roll: -0.06,
      rollTo: 0.42,
    });
    tl.call(() => {
      fx.key({ color: BLUE_KEY, intensity: 0.6, angle: 0.3, duration: 0.4 });
      fx.ambience(0.05, 0.4);
      fx.haze(BLUE, 1.2, 1.4);
      fx.post('chroma', 0.004, 0.3);
      fx.post('saturation', 1.1, 0.4);
      fx.edgeGlow(BLUE, 0.3, 0.35);
      fx.pedestalGlow(BLUE, 2.2, 0.3);
      fx.sfx('vfx_mech', { volume: 0.55, rate: 0.62 });
      fx.sfx('vfx_cosmic', { volume: 0.5, rate: 0.9 });
      fx.light([C.x, C.y + 0.4, C.z + 1.4], { color: BLUE, intensity: 12, attack: 0.25, duration: 0.7, distance: 6 });
    }, [], T_S2);
    tl.to(portal.scale, { x: 3.6, y: 3.6, z: 1, duration: 0.44, ease: 'power2.in' }, T_S2 + 0.02);
    tl.to(pOp, { value: 0, duration: 0.18, ease: 'power1.in' }, T_S2 + 0.18);
    tl.to(rimOp, { value: 0, duration: 0.22, ease: 'power1.in' }, T_S2 + 0.2);
    tl.call(() => crackle?.stop(0.2), [], T_S2 + 0.2);
    tl.call(() => {
      fx.remove(portal);
    }, [], T_S2 + 0.46);
    tl.to(panelOp, { value: 0.92, duration: 0.2, ease: 'power1.out' }, T_FOLD);

    // crystalline glints running along the mirror walls
    [T_FOLD + 0.26, T_FOLD + 0.44, T_FOLD + 0.6].forEach((t, i) => {
      tl.call(() => {
        fx.burst({
          count: 24,
          at: [C.x, C.y, C.z + 0.9],
          ring: { radius: [1.0, 1.35], axis: 'z' },
          spread: [0.05, 0.05, 1.1],
          velocity: { swirl: [-1.2, -0.4], dir: [0, 0, 1], cone: 0.2, speed: [0.2, 0.6] },
          life: [0.25, 0.45],
          size: [0.04, 0.08],
          color: [BLUE_GLINT, '#FFFFFF', ORANGE_HOT],
          shape: 'star',
          spin: [-4, 4],
          intensity: 2.6,
        });
        if (i === 1) fx.sfx('rarity_rare', { volume: 0.28, rate: 0.8 });
      }, [], t);
    });

    // the mirror world slams shut
    tl.to(panelGlow, { value: 2.6, duration: T_SHATTER - T_CRASH, ease: 'power2.in' }, T_CRASH);
    tl.call(() => fx.sfx('clash_hit', { volume: 0.6, rate: 0.8 }), [], T_CRASH + 0.04);

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — ASTRAL: SHATTER, hard cut on the flash to a low three-quarter from P2's side, slow motion
    c.shot(T_SHATTER, orbit({ target: [C.x - 0.5, C.y + 0.8, C.z], yaw: 22, pitch: -12, dist: 4.8, fov: 52 }), {
      to: orbit({ target: [C.x - 0.6, C.y + 0.9, C.z], yaw: 16, pitch: -10, dist: 4.4, fov: 52 }),
      hold: T_S4 - T_SHATTER,
      ease: 'power1.out',
      roll: -0.07,
      rollTo: -0.02,
    });
    c.ramp(T_SHATTER + 0.02, 0.3, { in: 0.05, hold: 0.42, out: 0.28 });
    tl.call(() => {
      panelsLive = false;
      fx.remove(kaleido);
      fx.sfx('mythic_glass', { volume: 1 });
      fx.sfx('clash_crack', { volume: 0.7 });
      fx.flash(GLASS, 0.3, 0.18);
      fx.hitStop(0.06, 0.05);
      fx.shake(0.4);
      fx.fov(6);
      fx.shock(C, { strength: 0.035, duration: 0.55, radius: 0.9 });
      fx.post('chroma', 0, 0.3);
      fx.post('saturation', 0.82, 0.25);
      fx.edgeGlow(GLASS, 0.18, 0.2);
      fx.key({ color: '#D8E6F2', intensity: 0.6, angle: 0.26, duration: 0.15 });
      fx.ambience(0.06, 0.2);
      fx.light(C, { color: GLASS, intensity: 22, duration: 0.45, distance: 7 });
      fx.shockwave(C, { color: GLASS, radius: 2.8, duration: 0.45, facing: 'camera', intensity: 2.4, thickness: 0.04 });
      fx.burst({
        count: 60,
        at: C,
        spread: [0.45, 0.75, 0.1],
        velocity: { dir: [0, 0.2, 1], cone: 1.3, speed: [1.5, 4.5] },
        life: [0.5, 0.9],
        size: [0.03, 0.07],
        color: ['#E9F1FF', '#B9CCE6', '#8EA2BC'],
        gravity: 4,
        drag: 1.2,
        shape: 'shard',
        solid: 'glass',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 0.9,
      });
      fx.burst({
        count: 70,
        at: C,
        spread: 0.3,
        velocity: { dir: [0, 0.3, 1], cone: Math.PI * 0.8, speed: [2.5, 7] },
        life: [0.25, 0.55],
        size: [0.02, 0.045],
        color: [GLASS, BLUE_GLINT, '#FFFFFF'],
        gravity: 3,
        drag: 2.4,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.8,
        intensity: 3,
      });
      fx.burst({
        count: 24,
        at: C,
        spread: [0.9, 1.0, 0.4],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.5] },
        life: [0.6, 1.0],
        size: [0.05, 0.1],
        color: ['#FFFFFF', BLUE_GLINT],
        shape: 'star',
        spin: [-3, 3],
        intensity: 2.2,
      });
    }, [], T_SHATTER);
    c.tableQuake(T_SHATTER + 0.02, { height: 0.09, tilt: 0.07, duration: 0.5, stagger: 0.018 });

    // the ASTRAL FORM leaves the body: Strange, huge and translucent, rising in the haze behind the pedestal
    const astral = c.apparition(T_APP, {
      look: 'duotone',
      colorA: ASTRAL_INK,
      colorB: ASTRAL,
      at: [-3.4, 2.9, -2.8],
      height: 6.2,
      from: 'center',
      in: 0.5,
      hold: T_FUSE - 0.24 - (T_APP + 0.5),
      out: 0.22,
      intensity: 1.75,
      opacity: 0.92,
      feather: 1,
    });
    // it steps OUT of the shattering body: born small at the slab, swelling to its place over P1's side
    tl.fromTo(
      astral.mesh.position,
      { x: C.x - 0.5, y: C.y + 0.5, z: C.z - 0.5 },
      { x: -3.4, y: 3.0, z: -2.8, duration: 0.7, ease: 'power3.out', immediateRender: false },
      T_APP,
    );
    tl.to(astral.mesh.position, { y: 3.15, duration: 0.9, ease: 'sine.inOut' }, T_APP + 0.7);
    tl.fromTo(astral.mesh.scale, { x: 0.3, y: 0.3 }, { x: 1, y: 1, duration: 0.7, ease: 'power3.out', immediateRender: false }, T_APP);
    // a soft, ice-blue burn while it materialises, full brightness once it stands there (no white blow-out in the
    // slow-mo). The dim value must be SET at T_APP: a fromTo starting later would leave the whole reveal at 1.75.
    const astralB = astral.colorB.value as THREE.Color;
    const astralBurn = new THREE.Color('#5FB8E8');
    const astralFull = new THREE.Color(ASTRAL);
    tl.set(astral.intensity, { value: 0.6 }, T_APP);
    tl.set(astralB, { r: astralBurn.r, g: astralBurn.g, b: astralBurn.b }, T_APP);
    tl.to(astral.intensity, { value: 1.75, duration: 0.24, ease: 'power1.inOut' }, T_APP + 0.2);
    tl.to(astralB, { r: astralFull.r, g: astralFull.g, b: astralFull.b, duration: 0.24, ease: 'power1.inOut' }, T_APP + 0.2);
    tl.to(astral.warp, { value: 0.45, duration: 0.2, ease: 'power2.out' }, T_EYE);
    tl.to(astral.warp, { value: 0.08, duration: 0.5, ease: 'power2.in' }, T_EYE + 0.2);
    tl.call(() => fx.sfx('vfx_stealth', { volume: 0.4, rate: 0.7 }), [], T_APP + 0.04);

    // the Eye of Agamotto opens; time freezes
    tl.call(() => {
      fx.sfx('mythic_timestop', { volume: 0.6, rate: 0.95 });
      fx.key({ color: GREEN_KEY, intensity: 1.0, angle: 0.24, duration: 0.3 });
      fx.edgeGlow(GREEN, 0.18, 0.3);
      fx.haze(GREEN_DEEP, 0.45, 1.6);
      fx.pedestalGlow(GREEN, 2.6, 0.3);
      fx.post('saturation', 0.8, 0.3);
      fx.light(faceRoot.position, { color: GREEN, intensity: 14, attack: 0.25, duration: 1.2, distance: 7 });
      frozen = true;
      fx.tween(vfx, { timeScale: 0.2, duration: 0.18, ease: 'power2.out' });
      fx.burst({
        count: 70,
        at: faceRoot.position,
        ring: { radius: [0.9, 1.8], axis: 'z' },
        velocity: { swirl: [-0.6, -0.2], dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.25] },
        life: [1.2, 1.8],
        size: [0.014, 0.03],
        color: [GREEN, GREEN_HOT, GREEN_DEEP],
        shape: 'dot',
        intensity: 2.4,
      });
      fx.shockwave(faceRoot.position, { color: GREEN, radius: 2.4, duration: 0.5, facing: 'camera', intensity: 1.8, thickness: 0.03 });
    }, [], T_EYE);
    tl.fromTo(faceDraw, { value: 0 }, { value: 1.08, duration: 0.36, ease: 'power2.out', immediateRender: false }, T_EYE);
    tl.to(eyeH, { value: 0.5, duration: 0.24, ease: 'back.out(1.4)' }, T_EYE + 0.06);
    tl.to(ringOp, { value: 1, duration: 0.12 }, T_EYE);
    tl.to(handH.opacity, { value: 1, duration: 0.1 }, T_EYE + 0.06);
    tl.to(shardGlow, { value: 0.6, duration: 0.25, ease: 'power1.out' }, T_EYE);
    tl.to(shardEdgeI, { value: 2.2, duration: 0.25 }, T_EYE);

    // S4 — VISHANTI!: close on the mandala through the hanging shards; the pointer ticks; the cut-in
    c.shot(T_S4, orbit({ target: [C.x, C.y + 0.34, C.z - 0.42], yaw: -7, pitch: 3, dist: 4.7, fov: 38 }), {
      to: orbit({ target: [C.x, C.y + 0.32, C.z - 0.42], yaw: -3, pitch: 2, dist: 4.2, fov: 38 }),
      hold: T_REWIND - T_S4,
      ease: 'sine.inOut',
      roll: 0.03,
      rollTo: 0.0,
    });
    [TICK_A, TICK_B].forEach((t) => {
      tl.call(() => {
        fx.sfx('stat_tick', { volume: 1.5, rate: 0.62, pitchJitter: 0 });
        fx.light(faceRoot.position, { color: GREEN_HOT, intensity: 6, duration: 0.18, distance: 4 });
        fx.pedestalKick(3, 0.3);
      }, [], t);
    });
    const band = c.cutIn(T_S4 + 0.04, {
      focus: IMG_FOCUS,
      zoom: 0.15,
      from: 'left',
      y: 0.33,
      height: 0.24,
      slant: 5,
      window: 0.4,
      windowX: 0.36,
      label: 'VISHANTI!',
      labelSide: 'right',
      labelFont: 'display',
      sublabel: "per l'occhio onniveggente",
      colorA: '#05301B',
      colorB: GREEN,
      look: 'color',
      in: 0.12,
      hold: 0.5,
      out: 0.12,
      seed: 7,
    });
    {
      // his eyes catch the Time Stone's light: glows composited on the exact eyes of the art (they follow its zoom)
      const glows: HTMLDivElement[] = [];
      const gw = band.geom.imgW * 0.05;
      const gh = band.geom.imgH * 0.024;
      for (const [ex, ey] of [IMG_EYE_L, IMG_EYE_R]) {
        const p = band.toWindow(ex, ey);
        glows.push(
          el(
            'div',
            {
              position: 'absolute',
              left: `${p.x - gw / 2}px`,
              top: `${p.y - gh / 2}px`,
              width: `${gw}px`,
              height: `${gh}px`,
              borderRadius: '50%',
              background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #C8FFD9 24%, rgba(46,224,111,0.85) 50%, rgba(15,122,58,0) 74%)',
              mixBlendMode: 'screen',
              opacity: '0',
            },
            band.art,
          ),
        );
      }
      const tOn = T_S4 + 0.04 + 0.16;
      tl.fromTo(glows, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glows, { scale: 1.3, duration: 0.2, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.08);
      tl.call(() => fx.sfx('rarity_epic', { volume: 0.45, rate: 1.2 }), [], tOn);
    }
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.4, rate: 1.1 }), [], T_S4 + 0.04);

    // S5 — LOOP: the camera swings backwards round the pedestal while everything rewinds
    c.shot(T_REWIND, orbit({ target: [C.x, C.y + 0.1, C.z], yaw: -36, pitch: 8, dist: 3.9, fov: 42 }), {
      to: orbit({ target: [C.x, C.y + 0.05, C.z], yaw: -6, pitch: 4, dist: 4.5, fov: 42 }),
      hold: T_FUSE - T_REWIND,
      ease: 'power1.in',
      roll: 0.08,
      rollTo: -0.05,
    });
    tl.call(() => {
      if (frozen) {
        fx.tween(vfx, {
          timeScale: 1,
          duration: 0.1,
          ease: 'power2.in',
          onComplete: () => {
            frozen = false;
          },
        });
      }
      fx.sfx('vfx_glitch', { volume: 0.42, rate: 0.72 });
      fx.sfx('card_whoosh', { volume: 0.55, rate: 0.6 });
      fx.post('chroma', 0.005, 0.12);
      fx.post('saturation', 0.72, 0.2);
      fx.key({ color: GREEN_KEY, intensity: 1.3, angle: 0.22, duration: 0.3 });
      fx.flash(GREEN, 0.12, 0.15);
    }, [], T_REWIND);
    tl.to(shardEdgeI, { value: 3.4, duration: 0.3, ease: 'power1.in' }, T_REWIND);
    tl.to(edgeHeat, { value: 1, duration: T_FUSE - T_REWIND, ease: 'power2.in' }, T_REWIND);
    // the astral body tears like a rewinding tape
    tl.to(astral.glitch, { value: 0.7, duration: 0.04 }, T_REWIND);
    tl.to(astral.glitch, { value: 0.12, duration: 0.25 }, T_REWIND + 0.06);
    tl.to(astral.negative, { value: 0.6, duration: 0.03 }, T_REWIND);
    tl.to(astral.negative, { value: 0, duration: 0.18 }, T_REWIND + 0.05);
    tl.to(astral.glitch, { value: 0.5, duration: 0.1 }, T_FUSE - 0.3);
    // …and rushes back into the slab
    tl.to(astral.mesh.position, { x: C.x, y: C.y + 0.1, z: C.z + 0.2, duration: 0.26, ease: 'power3.in' }, T_FUSE - 0.26);
    tl.to(astral.mesh.scale, { x: 0.18, y: 0.18, duration: 0.26, ease: 'power3.in' }, T_FUSE - 0.26);

    // the bargain loop: the counter races up, the line keeps repeating
    const counter = c.stamp(T_REWIND + 0.02, {
      text: 'LOOP 001',
      font: 'mono',
      x: 0.84,
      y: 0.205,
      size: 0.048,
      color: GREEN_HOT,
      enter: 'fade',
      hold: T_FUSE - T_REWIND - 0.24,
      out: 0.1,
      letterSpacing: '0.12em',
    });
    REWIND_TICKS.forEach((t, i) => {
      tl.call(() => {
        fx.sfx('stat_tick', { volume: 1.3, rate: 0.75 + i * 0.09, pitchJitter: 0 });
        counter.textContent = `LOOP ${LOOP_COUNT[i]!}`;
      }, [], t);
    });
    tl.call(() => {
      counter.textContent = 'LOOP 001';
    }, [], T_REWIND + 0.01);
    c.caption(T_REWIND + 0.04, {
      speaker: 'Doctor Strange',
      line: 'E a trattare. E a trattare. E a trattare…',
      original: "I've come to bargain. I've come to bargain…",
      cps: 72,
      hold: 0.28,
    });

    // time energy converging and every shard trailing a green streak home
    [3.44, 3.58, 3.72, 3.86].forEach((t) => {
      tl.call(() => {
        fx.burst({
          count: 40,
          at: C,
          ring: { radius: [1.5, 2.3], axis: 'z' },
          velocity: { radial: [-5, -3.5], swirl: [0.8, 1.6] },
          life: [0.28, 0.38],
          size: [0.02, 0.04],
          color: [GREEN, GREEN_HOT],
          shape: 'spark',
          stretch: 0.08,
          hot: 0.6,
          intensity: 3,
        });
        const p = new THREE.Vector3();
        const d = new THREE.Vector3();
        for (const sh of shards) {
          if (Math.random() < 0.45) continue;
          sh.mesh.getWorldPosition(p);
          d.subVectors(sh.homeWorld, p);
          if (d.lengthSq() < 1e-4) continue;
          fx.burst({
            count: 2,
            at: p,
            spread: 0.03,
            velocity: { dir: d.normalize(), cone: 0.08, speed: [2.5, 4.5] },
            life: [0.1, 0.16],
            size: [0.022, 0.034],
            color: [GREEN, GREEN_HOT],
            drag: 1.5,
            shape: 'spark',
            stretch: 0.1,
            hot: 0.7,
            intensity: 3,
          });
        }
      }, [], t);
    });
    tl.to(eyeH, { value: 0, duration: 0.07, ease: 'power3.in' }, T_FUSE - 0.05);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S6 — FUSED: hard cut to the low hero angle, then up to the mythic pose
    c.shot(T_FUSE, SHOT.hero({ yaw: 9, pitch: -12, dist: 3.7, fov: 46 }), {
      to: SHOT.hero({ yaw: 4, pitch: -9, dist: 3.95, fov: 45 }),
      hold: T_MOVE - T_FUSE,
      ease: 'power2.out',
      roll: -0.05,
      rollTo: 0,
    });
    c.move(T_MOVE, SHOT.mythic(), T_SETTLE - T_MOVE + 0.1, 'power2.inOut');
    c.lightsUp(T_FUSE, { ambience: 0.3, exposure: 0.95, key: 1.0, duration: 0.3 });
    tl.call(() => {
      shardsLive = false;
      fx.remove(shardRoot);
      fx.sfx('synergy_link', { volume: 1, rate: 0.92 });
      fx.sfx('vfx_impact', { volume: 0.5, rate: 1.2 });
      fx.flash(GREEN_HOT, 0.2, 0.2);
      fx.hitStop(0.05, 0.06);
      fx.shake(0.32);
      fx.fov(4);
      fx.light([C.x, C.y + 0.2, C.z + 1.2], { color: GREEN, intensity: 22, duration: 0.5, distance: 7 });
      fx.shockwave(C, { color: GREEN_HOT, radius: 2.6, duration: 0.45, facing: 'camera', intensity: 2.6, thickness: 0.05 });
      fx.shockwave([ped.x, ped.y + 0.02, ped.z], { color: GREEN, radius: 3.2, duration: 0.6, facing: 'y', intensity: 2.2 });
      fx.pedestalKick(10, 1.0);
      fx.pedestalGlow(GREEN_HOT, 3.4, 0.06);
      fx.post('chroma', 0, 0.2);
      fx.post('saturation', 1.06, 0.2);
      fx.edgeGlow(GREEN, 0.12, 0.3);
      fx.burst({
        count: 70,
        at: C,
        spread: [0.45, 0.75, 0.05],
        velocity: { dir: [0, 0.2, 1], cone: Math.PI * 0.75, speed: [2, 5.5] },
        life: [0.25, 0.5],
        size: [0.02, 0.045],
        color: [GREEN, GREEN_HOT, '#FFFFFF'],
        gravity: 3,
        drag: 2.2,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.9,
        intensity: 3,
      });
      fx.burst({
        count: 22,
        at: C,
        spread: [0.5, 0.8, 0.05],
        velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.3, 1.0] },
        life: [0.6, 1.0],
        size: [0.02, 0.04],
        color: [GOLD, '#FFE7A8'],
        gravity: -0.3,
        drag: 0.8,
        shape: 'ember',
        intensity: 2.4,
      });
      slab.pulse(3.2, 0.7);
    }, [], T_FUSE);
    reveal(ctx, tl, T_FUSE);
    squash(ctx, tl, T_FUSE + 0.005, 0.07, 0.3);
    rattle(ctx, tl, T_FUSE + 0.01, 0.014, 0.14, 5);
    tl.set(seamOp, { value: 1 }, T_FUSE);
    tl.fromTo(healR, { value: 0 }, { value: 1.25, duration: 0.34, ease: 'power2.out', immediateRender: false }, T_FUSE);
    tl.to(seamOp, { value: 0, duration: 0.16, ease: 'power1.in' }, T_FUSE + 0.26);
    // the rings release as a ripple, the mandala folds like an eyelid
    tl.set(ringHeat, { value: 1 }, T_FUSE);
    tl.to(release, { v: 1, duration: 0.26, ease: 'power2.out' }, T_FUSE);
    tl.to(ringOp, { value: 0, duration: 0.26, ease: 'power1.in' }, T_FUSE);
    tl.to(faceRoot.scale, { y: 0.02, duration: 0.14, ease: 'power3.in' }, T_FUSE + 0.02);
    tl.to(faceOp, { value: 0, duration: 0.14, ease: 'power1.in' }, T_FUSE + 0.06);
    tl.to(handH.opacity, { value: 0, duration: 0.08 }, T_FUSE);
    tl.call(() => {
      faceLive = false;
      ringsLive = false;
      fx.remove(faceRoot);
      for (const p of ringPivots) fx.remove(p);
    }, [], T_FUSE + 0.3);
    tl.call(() => fx.remove(seams), [], T_FUSE + 0.44);

    // the Seraphim shields spin up
    tl.call(() => {
      fx.sfx('vfx_aura', { volume: 0.75 });
      fx.sfx('vfx_flame', { volume: 0.32, rate: 1.55 });
      fx.key({ color: ORANGE_KEY, intensity: 1.2, angle: 0.27, duration: 0.3 });
      fx.pedestalGlow(ORANGE, 2.4, 0.3);
      fx.edgeGlow(ORANGE, 0.14, 0.3);
      for (const s of shields) {
        fx.shockwave(s.position, { color: ORANGE_HOT, radius: 1.1, duration: 0.35, facing: 'camera', intensity: 2.2, thickness: 0.05 });
      }
      fx.light([C.x, C.y, C.z + 0.9], { color: ORANGE, intensity: 12, attack: 0.12, duration: 0.7, distance: 5 });
      shields.forEach((s, i) => {
        fx.stream({
          rate: 80,
          duration: T_FOLDAWAY - T_SHIELD - 0.05,
          count: 0,
          at: s.position,
          ring: { radius: [SHIELD * 0.92, SHIELD * 0.98], axis: 'z' },
          velocity: { swirl: i === 0 ? [1.4, 2.6] : [-2.6, -1.4], dir: [0, 1, 0], cone: 0.5, speed: [0.1, 0.4] },
          life: [0.25, 0.5],
          size: [0.014, 0.028],
          color: [SPARK, ORANGE_HOT, ORANGE],
          gravity: 6,
          drag: 0.9,
          shape: 'spark',
          stretch: 0.04,
          hot: 0.8,
          intensity: 2.8,
        });
      });
    }, [], T_SHIELD);
    shields.forEach((s, i) => {
      const t = T_SHIELD + i * 0.05;
      tl.fromTo(s.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1, y: 1, z: 1, duration: 0.24, ease: 'back.out(1.8)', immediateRender: false }, t);
    });
    tl.fromTo(shDraw, { value: 0 }, { value: 1, duration: 0.24, ease: 'power2.out', immediateRender: false }, T_SHIELD);
    // the slab leans back on guard between the shields
    tl.to(g.position, { y: rest.position.y + 0.04, z: rest.position.z - 0.06, duration: 0.26, ease: 'power2.out' }, T_SHIELD);
    tl.to(g.rotation, { x: rest.rotation.x + 0.05, duration: 0.26, ease: 'power2.out' }, T_SHIELD);

    // HERO FRAME: the Seal of the Vishanti blooms behind the slab
    c.heroFrame(T_HERO, { color: GOLD, flareColor: '#FFD9A8' });
    tl.set(seal.scale, { x: 1, y: 1, z: 1 }, T_HERO);
    tl.set(sealOp, { value: 0.85 }, T_HERO);
    tl.fromTo(sealDraw, { value: 0 }, { value: 1.04, duration: 0.42, ease: 'power3.out', immediateRender: false }, T_HERO);
    tl.to(sealOp, { value: 0.5, duration: 0.5, ease: 'power1.inOut' }, T_HERO + 0.5);
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.5, rate: 0.9 }), [], T_HERO);

    // a last green tick in his eyes (the Eye still watches)
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      fx.sfx('stat_tick', { volume: 1.1, rate: 0.6, pitchJitter: 0 });
      for (const [x, y] of [SLAB_EYE_L, SLAB_EYE_R]) {
        portraitPoint(ctx, x, y, 0.09, eyeP);
        fx.burst({ count: 1, at: eyeP, life: 0.3, size: 0.12, endScale: 0.2, color: GREEN_HOT, shape: 'star', intensity: 4.5, spin: 2.2 });
        fx.burst({ count: 1, at: eyeP, life: 0.24, size: 0.05, endScale: 2.2, color: GREEN, shape: 'ring', intensity: 2 });
      }
    }, [], T_WINK);

    // the shields and the seal fold away
    tl.call(() => {
      fx.sfx('ui_swap', { volume: 0.7, rate: 0.85 });
      fx.key({ color: mixHex('#FFE9CF', ORANGE, 0.2), intensity: 1.1, angle: 0.3, duration: 0.35 });
    }, [], T_FOLDAWAY);
    shields.forEach((s, i) => {
      const t = T_FOLDAWAY + i * 0.04;
      tl.to(s.scale, { y: 0.03, duration: 0.12, ease: 'power3.in' }, t);
      tl.to(s.scale, { x: 0.001, z: 0.001, duration: 0.07, ease: 'power2.in' }, t + 0.12);
      tl.call(() => {
        fx.burst({
          count: 18,
          at: s.position,
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1, 2.6] },
          life: [0.2, 0.4],
          size: [0.016, 0.032],
          color: [SPARK, ORANGE_HOT],
          gravity: 4,
          drag: 1.5,
          shape: 'spark',
          stretch: 0.04,
          hot: 0.9,
          intensity: 3,
        });
      }, [], t + 0.18);
    });
    tl.to(shI, { value: 4, duration: 0.12, ease: 'power2.in' }, T_FOLDAWAY);
    tl.to(sealOp, { value: 0, duration: 0.3, ease: 'power1.in' }, T_FOLDAWAY);
    tl.call(() => {
      shieldsLive = false;
      sealLive = false;
      for (const s of shields) fx.remove(s);
      fx.remove(seal);
    }, [], T_FOLDAWAY + 0.32);

    settle(ctx, tl, T_SETTLE, T_END - T_SETTLE);
  },
};

export default eyeOfAgamotto;
