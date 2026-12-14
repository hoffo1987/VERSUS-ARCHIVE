import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  cos,
  dot,
  float,
  floor,
  fract,
  frontFacing,
  hash,
  length,
  max,
  min,
  mix,
  mx_noise_float,
  mx_worley_noise_vec2,
  normalView,
  positionLocal,
  positionViewDirection,
  positionWorld,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { CameraPose } from '../../engine/CameraRig';
import { SLAB } from '../../engine/layout';
import { reveal, enterFrom, settle } from '../choreo';
import { cutscene, SHOT, orbit, el, portraitPoint } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  PSICOBOTTA // MENTE PURA — Mewtwo (Pokémon)                         ~6.1 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Mewtwo is born, not summoned: the cutscene opens on the first shot of «Mewtwo Strikes Back» — a clone floating
 *  in a lab incubation tank — and ends with the strongest Pokémon refusing to be caught and never moving a finger.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.12  «PROVETTA»  Low ¾ push-in on a glass INCUBATION TANK standing on the pedestal (brushed steel caps,
 *                teal lab LEDs, cables rising into the dark). Inside, in luminous teal fluid shot through with rising
 *                bubbles, Mewtwo floats asleep (spectral apparition rippling under the fluid). Two slow heartbeats
 *                thud through the vault; the figure and the fluid pulse with them. The opening line of the film
 *                types in: «Dove sono…? Chi sono…?» (ここはどこだ…私は誰だ…). SFX: low cosmic hum, rumble, two thuds.
 *  S2 1.12–1.86  «RISVEGLIO»  Hard cut, extreme close on the head behind the glass: THE EYE OPENS — a psychic blue
 *                glint in the tank, cut-in on the portrait's own eye glowing blue (specimen tag «Nº150»). The fluid
 *                turns from lab teal to psychic violet and boils; the glass CRACKS from the inside (voronoi fissures
 *                growing over the cylinder, TSL), red alarm strobes. SFX: whoosh, chime, glass creak.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.86–2.72  «IL LABORATORIO ESPLODE»  Hard cut, wide from P1's side: the tank BURSTS — 150 instanced 3D glass
 *                shards (lit, env-reflecting), a splash of fluid, steam — SPEED RAMP ×0.22 so the glass hangs in the
 *                air. A psychic wavefront rolls over the table: every slab it reaches ignites a blue psychic outline
 *                and LEVITATES. MEWTWO towers in the haze behind the pedestal (giant spectral projection, violet
 *                light with a psychic-blue burn edge). SFX: mythic_glass, explosion, aura.
 *  S4 2.72–3.56  «LA POKÉ BALL»  Hard cut to a trainer's POV, low over the players' edge of the table: a Poké Ball
 *                is hurled at the giant… and STOPS DEAD in mid-air, wrapped in blue telekinesis. It wobbles once,
 *                twice, three times — tick, tick, tick, the capture wobble of the games — then bursts open and the
 *                halves are flung away: the Pokémon broke free (no Master Ball, no deal). SFX: whoosh, time-stop,
 *                3 ticks, clash.
 *  S5 3.56–4.20  «PALLA OMBRA»  Hard cut, low and dutched under the giant: a SHADOW BALL condenses in the giant's
 *                outstretched palm (the portrait's own open hand): black-violet core with veins, twisting smoky aura,
 *                the floating slabs feed it through psychic tethers, violet arcs, two heartbeats. Cut-in on the face,
 *                «PSICOBOTTA — サイコブレイク». It compresses… and the giant hurls it at the pedestal.
 *  S6 4.20–4.62  «PSICOBOTTA»  The signature move (sfxKey mythic_void): hit-stop, concentric psychic waves; hard cut to
 *                a high wide as the wave sweeps the whole table like a struck bell — each slab's outline flares
 *                and it drops back into its well with a glass clink. The giant dissolves into the blast.
 *
 *  III · HERO FRAME
 *  S7 4.62–6.08  Low hero angle: out of the dissolving sphere Mewtwo's slab materialises and descends serenely,
 *                turning to face us inside a lavender aura, leaving psychic afterimages; feather-soft landing →
 *                HERO FRAME + title at 5.0, camera rising to the mythic pose; the eye on the slab flashes psychic
 *                blue one last time. settle 5.86 → 6.08.
 *
 *  Source nods: the incubation tank of the film's opening and the lab exploding · «ここはどこだ…私は誰だ…» · the
 *  eyes glowing blue when he uses his power · telekinesis outlines on everything he holds · Nº150 · the Poké Ball
 *  stopped in mid-air and the 3-wobble capture breaking free (catch him without a Master Ball? no) · Shadow Ball
 *  charged in the open palm · Psystrike (サイコブレイク), his signature move.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V2U = THREE.UniformNode<'vec2', THREE.Vector2>;

/* palette — lavender, violet, psychic blue (Mewtwo's own #B39DDB / #4A148C at the heart of it), lab teal */
const LAV = '#C8B4FF';
const VIOLET = '#8A4DFF';
const DEEP = '#4A148C';
const BLUE = '#5C8DFF';
const PSY_BLUE = '#6FB8FF';
const INK = '#0B0512';
const HOT = '#F1EBFF';
const KEY_SOFT = '#EDE4FF';
const LAB_TEAL = '#3FD9B4';
const LAB_TEAL_DEEP = '#0C3B36';
const ALARM = '#FF2E2E';
const PEBBLES = ['#6F6A78', '#9C96A6', '#4E4A57'] as const;
const TAU = Math.PI * 2;

/* ── beats (timeline seconds; the director adds its 0.45 s prelude before 0) ── */
const T_HEART = [0.48, 0.8] as const;
const T_S2 = 1.12;
const T_EYE_CUT = 1.18;
const T_EYE = 1.3;
const T_CRACK = 1.44;
const T_ALARM = [1.46, 1.62, 1.76] as const;
const T_S3 = 1.86;
const T_SHATTER = 1.88;
const T_GRIP = 1.94;
const T_GIANT = 1.98;
const T_S4 = 2.72;
const T_THROW = 2.74;
const T_STOP = 2.94;
const T_WOBBLE = [3.04, 3.17, 3.3] as const;
const T_BREAK = 3.44;
const T_S5 = 3.56;
const T_PSY_CUT = 3.62;
const T_SIPHON = 3.7;
const BEATS = [3.78, 3.95] as const;
const T_COMPRESS = 4.02;
const T_HURL = 4.1;
const T_STRIKE = 4.2;
/** First instant after the hit-stop (the master timeline crawls at 5 % during the freeze). */
const T_AFTER = 4.204;
const T_EMERGE = 4.23;
const T_S7 = 4.62;
const T_LAND = 5.0;
const T_HERO = 5.0;
const T_EYE_GLINT = 5.36;
const T_SETTLE = 5.86;

/* the psychic grip: an invisible wavefront (quadratic ease-out) that takes hold of the table */
const GRIP_R = 9.5;
const GRIP_DUR = 0.66;
const gripArrival = (d: number): number => GRIP_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / GRIP_R)));
/* the psystrike wave across the table: same law, shared by the ring, the outlines and the drops */
const RING_R = 11;
const RING_DUR = 0.95;
const RING_EASE = 'power1.out';
const ringArrival = (d: number): number => RING_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / RING_R)));

/** Shadow Ball: height of the strike point above the slab's rest pose, core radius. */
const BALL_LIFT = 0.85;
const BALL_R = 0.36;

/* psychic outline plane around a slab face (slab-local units) */
const OUT_M = 0.24;
const OUT_R = 0.07;
const OUT_W = SLAB.W + OUT_M * 2;
const OUT_H = SLAB.H + OUT_M * 2;

/* the incubation tank on the pedestal */
const TANK_R = 0.6;
const TANK_H = 2.1;
const TANK_Y0 = 0.42; // glass bottom (on the steel base cap)
const TANK_CY = TANK_Y0 + TANK_H / 2;
/** Where the glass starts to crack (tank-local height, on the side facing the players). */
const CRACK_Y = 0.02;
/** The sleeping clone inside (apparition centre / height). */
const CLONE_H = 1.55;

/** Portrait calibration (public/assets/portraits/mewtwo.webp, 640 × 768, fractions from top-left). */
const IMG_EYE: readonly [number, number] = [385 / 640, 140 / 768];
const IMG_FACE_ARM: readonly [number, number] = [0.5, 0.25];
/** The open palm of the outstretched hand (where Shadow Ball forms). */
const IMG_PALM: readonly [number, number] = [0.335, 0.29];
/** The same eye on the slab face (cover-fit window: 0.88 × 1.03 at y −0.085, crop biased to the top). */
const SLAB_EYE: readonly [number, number] = [0.095, 0.27];

/* the giant projection behind the pedestal (flat, facing the players) */
const GIANT_AT: readonly [number, number, number] = [0.35, 3.1, -3.9];
const GIANT_H = 5.2;

/* the Poké Ball: trainer's throw, mid-air stop */
const PB_R = 0.2;
const PB_FROM = new THREE.Vector3(1.75, 0.8, 5.4);
const PB_STOP = new THREE.Vector3(0.48, 1.86, 2.25);

/* ── camera ─────────────────────────────────────────────────────────────── */
const TANK_A: CameraPose = orbit({ target: [0, 1.32, -0.55], yaw: 32, pitch: -5, dist: 3.7, fov: 36 });
const TANK_B: CameraPose = orbit({ target: [0, 1.46, -0.55], yaw: 17, pitch: 0, dist: 2.95, fov: 36 });
const EYE_A: CameraPose = orbit({ target: [0.08, 1.9, -0.55], yaw: 7, pitch: 3, dist: 1.62, fov: 30 });
const EYE_B: CameraPose = orbit({ target: [0.1, 1.9, -0.55], yaw: 3, pitch: 2, dist: 1.34, fov: 30 });
const BURST_A: CameraPose = orbit({ target: [0.1, 2.5, -1.6], yaw: -20, pitch: 10, dist: 10.8, fov: 50 });
const BURST_B: CameraPose = orbit({ target: [0.1, 2.6, -1.6], yaw: -14, pitch: 9, dist: 10.0, fov: 50 });
const TRAINER_A: CameraPose = { position: [1.4, 1.05, 4.75], target: [0.05, 2.95, -1.6], fov: 44 };
const TRAINER_B: CameraPose = { position: [1.22, 1.12, 4.35], target: [0.1, 3.0, -1.6], fov: 44 };
const UNDER_A: CameraPose = { position: [1.65, 0.72, 3.0], target: [-0.3, 3.65, -2.6], fov: 50 };
const UNDER_B: CameraPose = { position: [1.3, 0.8, 2.6], target: [-0.32, 3.7, -2.6], fov: 50 };
const BLAST_A: CameraPose = { position: [0, 5.2, 9.8], target: [0, 1.0, -0.45], fov: 48 };
const BLAST_B: CameraPose = { position: [0, 5.9, 10.9], target: [0, 1.0, -0.45], fov: 48 };

const UP = new THREE.Vector3(0, 1, 0);

interface Palette {
  lav: CU;
  violet: CU;
  deep: CU;
  blue: CU;
  ink: CU;
  hot: CU;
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

/* ── psychic outline: a rounded-rect rim hugging the slab edge, wisps flowing outwards ─────────
   Gated in world space by two radii around the pedestal: lit inside `gripR` (the grip wavefront),
   switched off behind `releaseR` (the psystrike wave) with a flare right at that front. One program
   for every outline: the table slabs share one material, the hero's aura is a second instance.     */
interface PsyOutline {
  material: THREE.MeshBasicNodeMaterial;
  amp: FU;
  gripR: FU;
  releaseR: FU;
}

function makeOutline(fx: FxScope, pal: Palette, flow: FU, center: V2U): PsyOutline {
  const amp = uniform(0);
  const gripR = uniform(0);
  const releaseR = uniform(-10);
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(vec2(OUT_W, OUT_H));
  const dx = abs(q.x).sub(SLAB.W / 2 - OUT_R);
  const dy = abs(q.y).sub(SLAB.H / 2 - OUT_R);
  const sd = length(vec2(max(dx, 0.0), max(dy, 0.0))).add(min(max(dx, dy), 0.0)).sub(OUT_R);
  // wisps sampled on a circle in noise space (periodic in the angle: no seam), streaming outwards
  const ang = atan(q.y, q.x);
  const n = mx_noise_float(vec3(cos(ang).mul(2.6), sin(ang).mul(2.6), sd.mul(7.0).sub(flow.mul(2.4)))).mul(0.5).add(0.5);
  const line = smoothstep(0.028, 0.0, abs(sd.sub(0.018)));
  const halo = float(1).sub(sd.max(0.0).div(OUT_M)).max(0.0).pow(2.4).mul(smoothstep(-0.02, 0.025, sd));
  const wisps = smoothstep(0.32, 0.85, n);
  const d = length(vec2(positionWorld.x, positionWorld.z).sub(center));
  const held = smoothstep(gripR, gripR.sub(0.9), d);
  const front = smoothstep(0.75, 0.0, abs(d.sub(releaseR)));
  const kept = smoothstep(releaseR.sub(0.55), releaseR, d);
  const gate = held.mul(kept.add(front.mul(1.8)));
  mat.colorNode = mix(pal.blue, pal.violet, n)
    .mul(2.2)
    .add(pal.hot.mul(line.mul(1.8)))
    .add(pal.lav.mul(front.mul(2.5)));
  mat.opacityNode = line.mul(0.95).add(halo.mul(wisps.mul(0.75).add(0.2))).mul(gate).mul(amp).min(1.0);
  return { material: mat, amp, gripR, releaseR };
}

/* ── Shadow Ball: an opaque black-violet core with purple veins + a twisting smoky aura ─────── */
interface BallMats {
  core: THREE.MeshBasicNodeMaterial;
  aura: THREE.MeshBasicNodeMaterial;
  glow: FU;
  auraAmp: FU;
}

function makeBallMaterials(fx: FxScope, pal: Palette, flow: FU): BallMats {
  const glow = uniform(1);
  const auraAmp = uniform(0);
  const facing = abs(dot(normalView, positionViewDirection));
  const fres = float(1).sub(facing);

  const core = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const veinN = mx_noise_float(positionLocal.mul(3.2).add(vec3(flow.mul(0.8), flow.mul(-0.55), flow.mul(0.3))));
  const veins = smoothstep(0.14, 0.0, abs(veinN)).mul(facing.pow(0.6));
  core.colorNode = mix(pal.ink, pal.deep.mul(1.6), fres.pow(1.6))
    .add(pal.violet.mul(veins.mul(glow).mul(0.9)))
    .add(pal.lav.mul(fres.pow(5.0).mul(glow).mul(2.2)));

  // aura: noise in a frame twisted around the vertical axis (twist grows with height and time)
  const aura = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.FrontSide }),
  );
  const p = positionLocal;
  const tw = p.y.mul(3.4).add(flow.mul(2.2));
  const c = cos(tw);
  const s = sin(tw);
  const tq = vec3(p.x.mul(c).sub(p.z.mul(s)), p.y.mul(1.4), p.x.mul(s).add(p.z.mul(c)));
  const n1 = mx_noise_float(tq.mul(2.4).add(vec3(0.0, flow.mul(-1.3), 0.0)));
  const n2 = mx_noise_float(tq.mul(5.2).add(vec3(flow.mul(0.9), 0.0, 0.0)));
  const tendril = smoothstep(0.02, 0.5, n1.mul(0.7).add(n2.mul(0.3)));
  aura.colorNode = mix(pal.ink, pal.violet.mul(2.4), tendril.mul(fres.pow(1.2))).add(pal.lav.mul(fres.pow(4.0).mul(tendril).mul(3.0)));
  aura.opacityNode = tendril
    .mul(0.7)
    .add(fres.pow(2.5).mul(0.35))
    .mul(fres.mul(0.7).add(0.3))
    .mul(auraAmp)
    .min(1.0);
  return { core, aura, glow, auraAmp };
}

/* ── the psystrike wave on the table: a crisp front with a rippling bell-like wake ──────────── */
interface PsyRing {
  mesh: THREE.Mesh;
  prog: FU;
  inten: FU;
}

function makePsyRing(fx: FxScope, pal: Palette, flow: FU, radius: number): PsyRing {
  const prog = uniform(0);
  const inten = uniform(0);
  const mat = additiveMat(fx);
  const r = length(uv().sub(0.5)).mul(2.0);
  const d = r.sub(prog);
  const front = smoothstep(0.0055, 0.0, abs(d));
  const halo = smoothstep(0.028, 0.0, abs(d)).mul(0.5);
  const rip = sin(d.mul(Math.PI * 2 * 24).add(flow.mul(9.0)))
    .mul(0.5)
    .add(0.5)
    .pow(3.0)
    .mul(smoothstep(-0.15, 0.0, d))
    .mul(step(d, 0.0))
    .mul(0.42);
  const life = float(1).sub(prog).pow(0.8).mul(smoothstep(0.0, 0.03, prog));
  mat.colorNode = mix(pal.blue, pal.lav, front.add(halo).min(1.0))
    .add(pal.hot.mul(front.mul(0.7)))
    .mul(inten);
  mat.opacityNode = front.add(halo).add(rip).mul(life).mul(step(r, 1.0)).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  return { mesh, prog, inten };
}

/* ── THE INCUBATION TANK ──────────────────────────────────────────────────────────────────────
   Steel caps + teal LED rims + cables; inside a fluid column (dark volume behind, additive glow, rising
   bubble columns and caustic bands in front); outside a glass cylinder with view-dependent vertical
   highlights and a voronoi crack network that grows from the point the clone's power hits.           */
interface Tank {
  group: THREE.Group;
  fluidAmp: FU;
  fluidCol: CU;
  boil: FU;
  crackR: FU;
  crackHeat: FU;
  ledAmp: FU;
  rise: FU;
}

function makeTank(fx: FxScope, flow: FU): Tank {
  const fluidAmp = uniform(1);
  const fluidCol = uniform(new THREE.Color(LAB_TEAL));
  const boil = uniform(1);
  const crackR = uniform(0);
  const crackHeat = uniform(0);
  const ledAmp = uniform(1);
  const rise = uniform(0);
  const group = fx.add(new THREE.Group());
  group.visible = false;

  /* fluid — back faces: the dark liquid body (alpha) */
  const back = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.BackSide }));
  const vB = uv().y;
  back.colorNode = mix(vec3(0.004, 0.02, 0.02), fluidCol.mul(0.22), smoothstep(0.0, 1.0, vB).mul(0.6).add(0.25));
  back.opacityNode = float(0.72).mul(fluidAmp);
  const fluidGeo = new THREE.CylinderGeometry(TANK_R - 0.015, TANK_R - 0.015, TANK_H, 64, 1, true);
  const fluidBack = fx.add(new THREE.Mesh(fluidGeo, back), group);
  fluidBack.renderOrder = 14;

  /* fluid — front faces: glow, bubbles, caustics (additive) */
  const front = additiveMat(fx, THREE.FrontSide);
  const u = uv().x;
  const v = uv().y;
  const facing = abs(dot(normalView, positionViewDirection));
  const fres = float(1).sub(facing);
  const COLS = 34;
  const ROWS = 11;
  const col = floor(u.mul(COLS));
  const sp = hash(col.mul(1.73).add(0.31)).mul(0.6).add(0.55);
  const gy = v.mul(ROWS).sub(rise.mul(sp));
  const row = floor(gy);
  const h = hash(col.mul(13.1).add(row.mul(7.7)).add(2.0));
  const show = step(0.5, h);
  const cell = vec2(fract(u.mul(COLS)).sub(0.5).mul((TAU * TANK_R) / COLS), fract(gy).sub(0.5).mul(TANK_H / ROWS));
  const wob = sin(rise.mul(3.0).add(h.mul(40.0))).mul(0.012);
  const bd = length(cell.add(vec2(wob, 0.0)));
  const br = hash(col.mul(3.3).add(row.mul(1.9))).mul(0.017).add(0.008);
  const bubble = smoothstep(0.006, 0.0, abs(bd.sub(br))).add(smoothstep(br.mul(0.45), 0.0, length(cell.add(vec2(br.mul(0.35), br.mul(-0.35))))).mul(0.8));
  const bubbles = bubble.mul(show).mul(facing.pow(0.7)).mul(smoothstep(0.98, 0.9, v));
  const caustic = sin(v.mul(38.0).add(mx_noise_float(vec3(u.mul(9.0), v.mul(3.0), flow.mul(0.6))).mul(4.0)).add(flow.mul(2.2)))
    .mul(0.5)
    .add(0.5)
    .pow(6.0)
    .mul(0.35);
  const surface = smoothstep(0.92, 0.985, v).mul(smoothstep(1.0, 0.985, v));
  const glowF = fres.pow(1.6).mul(1.1).add(0.12).add(caustic.mul(facing)).add(surface.mul(1.4));
  front.colorNode = fluidCol.mul(glowF.mul(1.6)).add(vec3(0.85, 1.0, 0.97).mul(bubbles.mul(2.2)));
  front.opacityNode = glowF.mul(0.55).add(bubbles).mul(fluidAmp).min(1.0);
  const fluidFront = fx.add(new THREE.Mesh(fluidGeo, front), group);
  fluidFront.renderOrder = 18;

  /* glass — highlights + crack network (additive) */
  const glass = additiveMat(fx, THREE.FrontSide);
  const nx = normalView.x;
  const streakA = smoothstep(0.07, 0.0, abs(nx.add(0.6)));
  const streakB = smoothstep(0.035, 0.0, abs(nx.sub(0.76))).mul(0.6);
  const rim = fres.pow(3.0).mul(0.55);
  const p = positionLocal;
  const ang = atan(p.x, p.z);
  const s = ang.mul(TANK_R);
  const vy = p.y.sub(CRACK_Y);
  const dC = length(vec2(s, vy));
  const w = mx_worley_noise_vec2(vec2(s, p.y).mul(7.5));
  const cells = smoothstep(0.035, 0.0, w.y.sub(w.x));
  const wf = mx_worley_noise_vec2(vec2(s, p.y).mul(17.0).add(3.1));
  const fine = smoothstep(0.022, 0.0, wf.y.sub(wf.x)).mul(0.35);
  const rays = smoothstep(0.016, 0.0, abs(fract(atan(vy, s).mul(9.0 / TAU).add(mx_noise_float(vec3(s.mul(3.0), p.y.mul(3.0), 1.3)).mul(0.2))).sub(0.5)).mul(dC));
  const crackLines = max(max(cells, fine), rays.mul(0.9)).mul(smoothstep(crackR, crackR.sub(0.14), dC)).mul(step(0.001, crackR));
  const starCore = smoothstep(0.05, 0.0, dC).mul(step(0.001, crackR)).mul(0.35);
  glass.colorNode = vec3(0.9, 1.0, 1.0)
    .mul(streakA.add(streakB).mul(0.7))
    .add(fluidCol.mul(rim))
    .add(vec3(0.62, 0.8, 1.0).mul(crackLines.add(starCore).mul(crackHeat.mul(1.1).add(0.4))));
  glass.opacityNode = streakA.add(streakB).mul(0.45).add(rim).add(crackLines.mul(0.75)).add(starCore).min(1.0);
  const glassMesh = fx.add(new THREE.Mesh(new THREE.CylinderGeometry(TANK_R + 0.02, TANK_R + 0.02, TANK_H, 72, 1, true), glass), group);
  glassMesh.renderOrder = 19;

  /* steel caps, teal LED rims, cables */
  const steel = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#4B5057', metalness: 0.92, roughness: 0.34 }));
  const capGeo = new THREE.CylinderGeometry(TANK_R + 0.1, TANK_R + 0.14, 0.13, 64);
  const base = fx.add(new THREE.Mesh(capGeo, steel), group);
  base.position.y = TANK_Y0 - 0.065 - TANK_CY;
  const lid = fx.add(new THREE.Mesh(new THREE.CylinderGeometry(TANK_R + 0.14, TANK_R + 0.1, 0.15, 64), steel), group);
  lid.position.y = TANK_H / 2 + 0.075;
  const dome = fx.add(new THREE.Mesh(new THREE.CylinderGeometry(0.22, TANK_R + 0.02, 0.16, 48), steel), group);
  dome.position.y = TANK_H / 2 + 0.23;
  const led = additiveMat(fx);
  const ledU = uv().x;
  led.colorNode = fluidCol.mul(sin(ledU.mul(TAU * 12.0).sub(flow.mul(5.0))).mul(0.25).add(1.6)).mul(ledAmp);
  led.opacityNode = ledAmp.min(1.0);
  const ledGeo = new THREE.TorusGeometry(TANK_R + 0.105, 0.012, 6, 96);
  for (const y of [TANK_Y0 - TANK_CY + 0.005, TANK_H / 2 + 0.005]) {
    const ring = fx.add(new THREE.Mesh(ledGeo, led), group);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    ring.renderOrder = 20;
  }
  const cable = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#16181C', metalness: 0.3, roughness: 0.6 }));
  const cableGeo = new THREE.CylinderGeometry(0.035, 0.035, 4.2, 10);
  for (const [x, z, tilt] of [
    [0.16, 0.02, 0.06],
    [-0.12, 0.1, -0.08],
    [0.0, -0.16, 0.02],
  ] as const) {
    const cb = fx.add(new THREE.Mesh(cableGeo, cable), group);
    cb.position.set(x, TANK_H / 2 + 2.3, z);
    cb.rotation.z = tilt;
  }
  for (const m of [fluidBack, fluidFront, glassMesh]) m.frustumCulled = false;
  return { group, fluidAmp, fluidCol, boil, crackR, crackHeat, ledAmp, rise };
}

/* ── 150 instanced glass shards of the tank: CPU-integrated (no allocations), lit & env-reflecting ── */
interface Shards {
  mesh: THREE.InstancedMesh;
  /** Starts the burst (ages are integrated from the scaled frame dt, so they hang in the speed ramp). */
  start(): void;
  update(dt: number): void;
}

function makeShards(fx: FxScope, center: THREE.Vector3, N: number): Shards {
  const tri = new THREE.BufferGeometry();
  tri.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.42, 0, 0.55, -0.3, 0, -0.08, 0.6, 0], 3));
  tri.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
  const mat = fx.track(
    new THREE.MeshStandardNodeMaterial({
      color: '#CFF5EE',
      metalness: 0.75,
      roughness: 0.05,
      transparent: true,
      opacity: 0.72,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const glint = abs(dot(normalView, positionViewDirection));
  mat.emissiveNode = vec3(0.25, 0.85, 0.75).mul(float(1).sub(glint).pow(2.0).mul(1.6).add(0.08));
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(tri, mat, N)));
  mesh.frustumCulled = false;
  mesh.renderOrder = 21;
  mesh.visible = false;

  const o = new Float32Array(N * 3);
  const vel = new Float32Array(N * 3);
  const axis = new Float32Array(N * 3);
  const spin = new Float32Array(N);
  const sx = new Float32Array(N);
  const sy = new Float32Array(N);
  const a0 = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const a = Math.random() * TAU;
    const y = TANK_Y0 + 0.05 + Math.random() * (TANK_H - 0.1);
    const r = TANK_R + 0.02;
    o[i * 3] = center.x + Math.sin(a) * r;
    o[i * 3 + 1] = y;
    o[i * 3 + 2] = center.z + Math.cos(a) * r;
    // the front (towards the players) blows out harder: the clone's power hit it from inside
    const front = 0.6 + 0.4 * Math.max(0, Math.cos(a));
    const sp = (2.4 + Math.random() * 4.2) * front;
    vel[i * 3] = Math.sin(a) * sp;
    vel[i * 3 + 1] = 0.6 + Math.random() * 2.6 - (y - TANK_CY) * 0.3;
    vel[i * 3 + 2] = Math.cos(a) * sp;
    const ax = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
    axis[i * 3] = ax.x;
    axis[i * 3 + 1] = ax.y;
    axis[i * 3 + 2] = ax.z;
    spin[i] = (4 + Math.random() * 12) * (Math.random() < 0.5 ? -1 : 1);
    const k = 0.07 + Math.pow(Math.random(), 2) * 0.22;
    sx[i] = k * (0.7 + Math.random() * 0.6);
    sy[i] = k * (0.7 + Math.random() * 0.8);
    a0[i] = Math.random() * TAU;
  }
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const ax = new THREE.Vector3();
  const DRAG = 1.1;
  const G = 5.2;
  let age = -1;
  const update = (dt: number): void => {
    if (age < 0) return;
    age += dt;
    const dk = (1 - Math.exp(-DRAG * age)) / DRAG;
    for (let i = 0; i < N; i++) {
      p.set(o[i * 3]! + vel[i * 3]! * dk, o[i * 3 + 1]! + vel[i * 3 + 1]! * dk - 0.5 * G * age * age, o[i * 3 + 2]! + vel[i * 3 + 2]! * dk);
      const grounded = p.y < 0.03;
      if (grounded) p.y = 0.03;
      ax.set(axis[i * 3]!, axis[i * 3 + 1]!, axis[i * 3 + 2]!);
      q.setFromAxisAngle(ax, a0[i]! + spin[i]! * (grounded ? Math.min(age, 0.5) : age));
      s.set(sx[i]!, sy[i]!, 1);
      m4.compose(p, q, s);
      mesh.setMatrixAt(i, m4);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };
  return {
    mesh,
    start: () => {
      age = 0;
      mesh.visible = true;
      update(0);
    },
    update,
  };
}

/* ── the Poké Ball: two lit hemispheres (red / black band / white, dark inside), the button, and a
   blue telekinesis shell (fresnel + streaming wisps) that grips it in mid-air ───────────────────── */
interface PokeBall {
  group: THREE.Group;
  top: THREE.Group;
  bottom: THREE.Group;
  gripAmp: FU;
}

function makePokeBall(fx: FxScope, flow: FU): PokeBall {
  const group = fx.add(new THREE.Group());
  group.visible = false;
  const top = fx.add(new THREE.Group(), group);
  const bottom = fx.add(new THREE.Group(), group);
  const mat = fx.track(new THREE.MeshStandardNodeMaterial({ metalness: 0.08, roughness: 0.26, side: THREE.DoubleSide }));
  const y = positionLocal.y.div(PB_R);
  const band = smoothstep(0.075, 0.06, abs(y));
  const shell = mix(mix(vec3(0.93, 0.93, 0.92), vec3(0.86, 0.06, 0.08), step(0.0, y)), vec3(0.02, 0.02, 0.025), band);
  mat.colorNode = mix(vec3(0.05, 0.05, 0.06), shell, float(frontFacing));
  mat.emissiveNode = shell.mul(0.22).mul(float(frontFacing));
  const topGeo = new THREE.SphereGeometry(PB_R, 40, 16, 0, TAU, 0, Math.PI / 2);
  const botGeo = new THREE.SphereGeometry(PB_R, 40, 16, 0, TAU, Math.PI / 2, Math.PI / 2);
  fx.add(new THREE.Mesh(topGeo, mat), top);
  fx.add(new THREE.Mesh(botGeo, mat), bottom);
  const white = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#F4F4F2', metalness: 0.05, roughness: 0.2, emissive: '#3A3A3A' }));
  const black = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#060606', metalness: 0.1, roughness: 0.4 }));
  const ring = fx.add(new THREE.Mesh(new THREE.CylinderGeometry(PB_R * 0.36, PB_R * 0.36, PB_R * 0.14, 28), black), bottom);
  ring.rotation.x = Math.PI / 2;
  ring.position.z = PB_R * 0.95;
  const btn = fx.add(new THREE.Mesh(new THREE.CylinderGeometry(PB_R * 0.24, PB_R * 0.24, PB_R * 0.16, 28), white), bottom);
  btn.rotation.x = Math.PI / 2;
  btn.position.z = PB_R * 1.0;

  const gripAmp = uniform(0);
  const gm = additiveMat(fx, THREE.FrontSide);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection)));
  const pl = positionLocal.normalize();
  const wisp = smoothstep(0.1, 0.75, mx_noise_float(pl.mul(3.2).add(vec3(0.0, flow.mul(-1.8), flow.mul(0.6)))).mul(0.5).add(0.5));
  gm.colorNode = mix(vec3(0.3, 0.5, 1.0), vec3(0.7, 0.8, 1.0), fres.pow(5.0)).mul(1.9);
  gm.opacityNode = fres.pow(2.2).mul(wisp.mul(0.7).add(0.35)).mul(gripAmp).min(1.0);
  const grip = fx.add(new THREE.Mesh(new THREE.SphereGeometry(PB_R * 1.42, 32, 20), gm), group);
  grip.renderOrder = 23;
  for (const g of [group]) g.traverse((m) => (m.frustumCulled = false));
  return { group, top, bottom, gripAmp };
}

/** Euler `target` component nearest to `from` (no long way round when tweening components). */
function nearAngle(from: number, target: number): number {
  let t = target;
  while (t - from > Math.PI) t -= Math.PI * 2;
  while (t - from < -Math.PI) t += Math.PI * 2;
  return t;
}

const psystrike: CinematicDef = {
  id: 'psystrike',
  title: 'PSICOBOTTA // MENTE PURA',
  subtitle: 'Mewtwo — Non mi serve muovere un dito.',
  owner: 'mewtwo',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const strikeKey = character.vfx.sfxKey || 'mythic_void';
    const C = new THREE.Vector3(pedestalTop.x, 0.055, pedestalTop.z);
    const BALL = rest.position.clone().add(new THREE.Vector3(0, BALL_LIFT, 0));
    const padTop = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z);
    const TANK_C = new THREE.Vector3(pedestalTop.x, TANK_CY, pedestalTop.z);
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();
    const auraAt = new THREE.Vector3().copy(BALL);

    const pal: Palette = {
      lav: uniform(new THREE.Color(LAV)),
      violet: uniform(new THREE.Color(VIOLET)),
      deep: uniform(new THREE.Color(DEEP)),
      blue: uniform(new THREE.Color(BLUE)),
      ink: uniform(new THREE.Color(INK)),
      hot: uniform(new THREE.Color(HOT)),
    };
    const flow = uniform(0);
    const center = uniform(new THREE.Vector2(C.x, C.z));

    /* ── everything is built now, invisible, so the programs compile during the prelude ── */
    const tank = makeTank(fx, flow);
    tank.group.position.copy(TANK_C);
    const shards = makeShards(fx, TANK_C, 150);
    const pb = makePokeBall(fx, flow);

    const outlineGeo = new THREE.PlaneGeometry(OUT_W, OUT_H);
    const tableOutline = makeOutline(fx, pal, flow, center);
    const heroOutline = makeOutline(fx, pal, flow, center);
    heroOutline.gripR.value = 100;
    const heroRim = fx.add(new THREE.Mesh(outlineGeo, heroOutline.material), slab.body);
    heroRim.position.z = SLAB.D / 2 + 0.012;
    heroRim.renderOrder = 21;
    heroRim.frustumCulled = false;

    const ballMats = makeBallMaterials(fx, pal, flow);
    const ball = fx.add(new THREE.Group());
    ball.position.copy(BALL);
    ball.scale.setScalar(1e-4);
    const sphereGeo = new THREE.SphereGeometry(1, 48, 32);
    const core = fx.add(new THREE.Mesh(sphereGeo, ballMats.core), ball);
    core.scale.setScalar(BALL_R);
    core.renderOrder = 18;
    const auraIn = fx.add(new THREE.Mesh(sphereGeo, ballMats.aura), ball);
    auraIn.scale.setScalar(BALL_R * 1.24);
    auraIn.renderOrder = 22;
    const auraOut = fx.add(new THREE.Mesh(sphereGeo, ballMats.aura), ball);
    auraOut.scale.setScalar(BALL_R * 1.55);
    auraOut.rotation.set(0.5, 0, 0.3);
    auraOut.renderOrder = 23;
    for (const m of [core, auraIn, auraOut]) m.frustumCulled = false;

    const ring = makePsyRing(fx, pal, flow, RING_R);
    const echo = makePsyRing(fx, pal, flow, RING_R);
    ring.mesh.position.copy(C);
    echo.mesh.position.copy(C);

    /* the sleeping clone in the tank, and the giant in the haze (both built now, invisible) */
    const clone = c.apparition(0.05, {
      look: 'spectral',
      at: [TANK_C.x, 1.47, TANK_C.z],
      height: CLONE_H,
      colorA: LAB_TEAL,
      colorB: PSY_BLUE,
      from: 'center',
      feather: 0.25,
      intensity: 0.62,
      opacity: 0.9,
      renderOrder: 16,
      in: 0.7,
      hold: T_SHATTER - 0.75,
      out: 0.08,
    });
    clone.warp.value = 0.42;
    const giant = c.apparition(T_GIANT, {
      look: 'spectral',
      facing: 'z',
      at: GIANT_AT,
      height: GIANT_H,
      colorA: '#9A7BFF',
      colorB: PSY_BLUE,
      from: 'down',
      feather: 0.4,
      intensity: 0.6,
      opacity: 0.9,
      in: 0.5,
      hold: T_STRIKE - T_GIANT - 0.5 + 0.04,
      out: 0.32,
      rise: 0.3,
      scaleFrom: 0.9,
    });
    const palmLocal = new THREE.Vector3((IMG_PALM[0] - 0.5) * giant.width, (0.5 - IMG_PALM[1]) * giant.height, 0.3);
    const palm = new THREE.Vector3();
    let inPalm = false;
    const palmNow = (out: THREE.Vector3): THREE.Vector3 => {
      giant.mesh.updateWorldMatrix(true, false);
      return giant.mesh.localToWorld(out.copy(palmLocal));
    };

    /* ── the table slabs: grip, lean in, turn, drop — every transform restored exactly ── */
    const toC = new THREE.Vector3();
    const axis = new THREE.Vector3();
    const qLean = new THREE.Quaternion();
    const qTurn = new THREE.Quaternion();
    const qT = new THREE.Quaternion();
    const eT = new THREE.Euler();
    const held = tableSlabs.map((s) => {
      const g = s.group;
      const p0 = g.position.clone();
      const r0 = g.rotation.clone();
      const d = Math.hypot(p0.x - C.x, p0.z - C.z);
      toC.set(C.x - p0.x, 0, C.z - p0.z);
      if (toC.lengthSq() < 1e-6) toC.set(0, 0, -1);
      toC.normalize();
      axis.crossVectors(UP, toC).normalize();
      qLean.setFromAxisAngle(axis, 0.3);
      const side = p0.x < C.x ? 1 : -1;
      qTurn.setFromAxisAngle(UP, side * (0.4 + Math.random() * 0.14));
      qT.setFromEuler(r0).premultiply(qTurn).premultiply(qLean);
      eT.setFromQuaternion(qT, r0.order);
      const rT = new THREE.Vector3(nearAngle(r0.x, eT.x), nearAngle(r0.y, eT.y), nearAngle(r0.z, eT.z));
      const drift = 0.12;
      const pT = new THREE.Vector3(p0.x + toC.x * drift, p0.y + 0.38 + (d / 7) * 0.2, p0.z + toC.z * drift);
      const rim = fx.add(new THREE.Mesh(outlineGeo, tableOutline.material), g);
      rim.position.z = SLAB.D / 2 + 0.012;
      rim.renderOrder = 21;
      rim.frustumCulled = false;
      return { s, g, p0, r0, rT, pT, d, tg: T_GRIP + gripArrival(d), td: T_AFTER + ringArrival(d) };
    });
    fx.onDispose(() => {
      for (const h of held) {
        h.g.position.copy(h.p0);
        h.g.rotation.copy(h.r0);
      }
    });
    const byDistance = [...held].sort((a, b) => a.d - b.d);

    // per-frame (scaled dt: everything hangs in the speed ramp): flows, bubbles, aura shells, shards, palm
    fx.onUpdate((dt) => {
      flow.value += dt;
      tank.rise.value += dt * tank.boil.value;
      auraIn.rotation.y += dt * 1.7;
      auraOut.rotation.y -= dt * 1.15;
      auraOut.rotation.x += dt * 0.35;
      shards.update(dt);
      if (inPalm) ball.position.copy(palmNow(palm));
      if (slab.group.visible) slab.group.getWorldPosition(auraAt);
    });

    /* ═════════ I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.035, exposure: 0.78, key: 0.5, duration: 0.3 });

    /* S1 · the incubation tank */
    c.shot(0, TANK_A, { to: TANK_B, hold: T_S2, ease: 'sine.inOut', roll: 0.03, rollTo: 0.0 });
    tl.set(tank.group, { visible: true }, 0);
    tl.fromTo(tank.fluidAmp, { value: 0.25 }, { value: 1, duration: 0.5, ease: 'power2.out', immediateRender: false }, 0);
    tl.call(() => {
      fx.key({ color: LAB_TEAL, intensity: 0.75, angle: 0.15, duration: 0.3, aim: TANK_C });
      fx.pedestalGlow(LAB_TEAL, 0.9, 0.3);
      fx.post('saturation', 0.9, 0.4);
      fx.edgeGlow(LAB_TEAL_DEEP, 0.25, 0.5);
      fx.haze(LAB_TEAL, 0.35, 1.4);
      fx.light([TANK_C.x, TANK_C.y + 0.2, TANK_C.z + 0.25], { color: LAB_TEAL, intensity: 7, attack: 0.4, duration: 1.75, distance: 5.5 });
      fx.sfx('vfx_cosmic', { volume: 0.32, rate: 0.6 });
      fx.sfx('mythic_rumble', { volume: 0.16, rate: 0.7 });
      // a few stray bubbles escaping up the column (the shader carries the dense ones)
      fx.stream({
        rate: 26,
        duration: 1.8,
        count: 0,
        at: [TANK_C.x, TANK_Y0 + 0.2, TANK_C.z],
        spread: [0.38, 0.1, 0.38],
        velocity: { dir: [0, 1, 0], cone: 0.12, speed: [0.5, 1.0] },
        life: [1.2, 1.9],
        size: [0.012, 0.024],
        endScale: 1.1,
        color: ['#CFFFF2', LAB_TEAL],
        drag: 0.2,
        shape: 'dot',
        intensity: [1.2, 1.8],
      });
    }, [], 0);
    c.caption(0.16, {
      speaker: 'Mewtwo',
      line: 'Dove sono…? Chi sono…?',
      original: 'ここはどこだ…私は誰だ…',
      cps: 24,
      hold: 0.75,
    });
    // two slow heartbeats: the clone, the fluid and the LEDs pulse with them
    for (const t of T_HEART) {
      tl.to(clone.intensity, { value: 1.05, duration: 0.06, ease: 'power2.out' }, t);
      tl.to(clone.intensity, { value: 0.62, duration: 0.24, ease: 'power1.out' }, t + 0.06);
      tl.to(clone.mesh.scale, { x: 1.03, y: 1.03, duration: 0.06, ease: 'power2.out' }, t);
      tl.to(clone.mesh.scale, { x: 1, y: 1, duration: 0.26, ease: 'power1.out' }, t + 0.06);
      tl.to(tank.ledAmp, { value: 1.8, duration: 0.05 }, t);
      tl.to(tank.ledAmp, { value: 1, duration: 0.25 }, t + 0.05);
      tl.call(() => {
        fx.sfx('card_place', { volume: 0.32, rate: 0.48 });
        fx.shock(TANK_C, { strength: 0.008, duration: 0.45, radius: 0.7 });
        fx.pedestalKick(3, 0.5);
      }, [], t);
    }

    /* S2 · the eye opens */
    c.shot(T_S2, EYE_A, { to: EYE_B, hold: T_S3 - T_S2, ease: 'sine.out' });
    const eyeCut = c.cutIn(T_EYE_CUT, {
      focus: IMG_EYE,
      zoom: 0.115,
      from: 'left',
      y: 0.69,
      height: 0.2,
      slant: 4,
      label: 'Nº150',
      labelFont: 'mono',
      sublabel: 'ミュウツー · clone genetico',
      colorA: '#0A0F1C',
      colorB: PSY_BLUE,
      in: 0.11,
      hold: 0.42,
      out: 0.12,
      seed: 15,
    });
    {
      // the portrait's own eye flares psychic blue inside the cut-in (in the art layer: follows its zoom)
      const e = eyeCut.toWindow(IMG_EYE[0], IMG_EYE[1]);
      const gw = eyeCut.geom.imgW * 0.06;
      const gh = eyeCut.geom.imgH * 0.03;
      const glow = el(
        'div',
        {
          position: 'absolute',
          left: `${e.x - gw / 2}px`,
          top: `${e.y - gh / 2}px`,
          width: `${gw}px`,
          height: `${gh}px`,
          borderRadius: '50%',
          background: 'radial-gradient(ellipse at center, #FFFFFF 0%, #CFE6FF 20%, rgba(92,160,255,0.9) 45%, rgba(60,90,255,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        eyeCut.art,
      );
      const streak = el(
        'div',
        {
          position: 'absolute',
          left: `${e.x - eyeCut.geom.width * 0.5}px`,
          width: `${eyeCut.geom.width}px`,
          top: `${e.y - 1.5}px`,
          height: '3px',
          background: 'linear-gradient(90deg, rgba(111,184,255,0) 0%, #CFE6FF 40%, #FFFFFF 50%, #CFE6FF 60%, rgba(111,184,255,0) 100%)',
          mixBlendMode: 'screen',
          boxShadow: '0 0 12px #6FB8FF',
          opacity: '0',
        },
        eyeCut.art,
      );
      const tOn = T_EYE_CUT + 0.14;
      tl.fromTo(glow, { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(glow, { scale: 1.3, duration: 0.2, ease: 'sine.inOut', yoyo: true, repeat: 1 }, tOn + 0.07);
      tl.fromTo(streak, { opacity: 0, scaleX: 0.1 }, { opacity: 1, scaleX: 1, duration: 0.08, ease: 'power3.out', immediateRender: false }, tOn + 0.02);
      tl.to(streak, { opacity: 0, duration: 0.22, ease: 'power1.in' }, tOn + 0.18);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.32, rate: 1.2 });
      fx.sfx('rarity_rare', { volume: 0.38, rate: 0.72, delay: 0.12 });
    }, [], T_EYE_CUT);
    // the eye opens in the tank: a psychic glint on the clone, the fluid turns violet and boils
    tl.call(() => {
      const cam = fx.camera;
      tmp.set((IMG_EYE[0] - 0.5) * clone.width, (0.5 - IMG_EYE[1]) * clone.height, 0.05).applyQuaternion(cam.quaternion);
      tmp.add(clone.mesh.position);
      fx.burst({ count: 1, at: tmp, life: 0.34, size: 0.24, endScale: 0.25, color: '#DDEBFF', shape: 'star', intensity: 4.5, spin: 2.4 });
      fx.burst({ count: 1, at: tmp, life: 0.3, size: 0.08, endScale: 3, color: PSY_BLUE, shape: 'ring', intensity: 2.2 });
      fx.slash(tmp, { color: PSY_BLUE, angle: 0, length: 0.7, width: 0.012, duration: 0.26, intensity: 3, facing: 'camera' });
      fx.light(tmp, { color: PSY_BLUE, intensity: 8, duration: 0.5, distance: 3 });
      fx.key({ color: PSY_BLUE, intensity: 0.9, duration: 0.2 });
      fx.edgeGlow(BLUE, 0.35, 0.15);
    }, [], T_EYE);
    tl.to(clone.intensity, { value: 0.8, duration: 0.12, ease: 'power2.out' }, T_EYE);
    tl.to(clone.colorA.value, { r: 0.55, g: 0.48, b: 1.0, duration: 0.4, ease: 'power1.inOut' }, T_EYE);
    tl.to(clone.warp, { value: 0.85, duration: 0.4, ease: 'power1.in' }, T_EYE);
    const violet = new THREE.Color(VIOLET);
    tl.to(tank.fluidCol.value, { r: violet.r, g: violet.g, b: violet.b, duration: 0.45, ease: 'power1.inOut' }, T_EYE);
    tl.to(tank.boil, { value: 4.5, duration: 0.45, ease: 'power2.in' }, T_EYE);
    // the glass cracks from the inside, in jolts
    const CRACK_STEPS = [
      [T_CRACK, 0.28],
      [T_CRACK + 0.14, 0.6],
      [T_CRACK + 0.28, 0.98],
      [T_CRACK + 0.38, 1.45],
    ] as const;
    CRACK_STEPS.forEach(([t, r], i) => {
      tl.to(tank.crackR, { value: r, duration: 0.05, ease: 'power3.out' }, t);
      tl.fromTo(tank.crackHeat, { value: 1 }, { value: 0.1, duration: 0.12, ease: 'power1.out', immediateRender: false }, t);
      tl.call(() => {
        fx.sfx('mythic_glass', { volume: 0.16 + i * 0.05, rate: 0.55 + i * 0.08, duration: 0.25 });
        tmp.set(TANK_C.x, TANK_C.y + CRACK_Y, TANK_C.z + TANK_R + 0.05);
        fx.burst({
          count: 4 + i * 2,
          at: tmp,
          spread: 0.06,
          velocity: { dir: [0, 0, 1], cone: 1.1, speed: [0.6, 1.8] },
          life: [0.2, 0.4],
          size: [0.012, 0.025],
          color: ['#E6FBFF', PSY_BLUE],
          gravity: 3,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
        fx.shake(0.06 + i * 0.03);
      }, [], t);
    });
    // red alarm strobes across the vault
    for (const t of T_ALARM) {
      tl.call(() => {
        fx.edgeGlow(ALARM, 0.38, 0.03);
        fx.ambience(0.13, 0.03);
      }, [], t);
      tl.call(() => {
        fx.post('edgeGlow', 0.08, 0.1);
        fx.ambience(0.035, 0.08);
      }, [], t + 0.07);
    }

    /* ═════════ II · MANIFESTAZIONE ════════════════════════════════════════════════════════════ */
    /* S3 · the lab explodes */
    c.shot(T_S3, BURST_A, { to: BURST_B, hold: T_S4 - T_S3, ease: 'sine.out', roll: -0.05, rollTo: -0.01 });
    c.ramp(T_SHATTER + 0.02, 0.22, { in: 0.05, hold: 0.36, out: 0.3 });
    tl.set(tank.group, { visible: false }, T_SHATTER);
    tl.call(() => {
      shards.start();
      fx.sfx('mythic_glass', { volume: 0.9, rate: 0.9 });
      fx.sfx('mythic_explosion', { volume: 0.34, rate: 0.75 });
      fx.flash('#DDF6FF', 0.2, 0.22);
      fx.shake(0.45);
      fx.fov(5);
      fx.hitStop(0.04, 0.08);
      fx.ambience(0.12, 0.3);
      fx.key({ color: VIOLET, intensity: 0.8, angle: 0.22, duration: 0.3, aim: BALL });
      fx.pedestalGlow(VIOLET, 2.4, 0.2);
      fx.haze(VIOLET, 1.1, 1.6);
      fx.edgeGlow(VIOLET, 0.3, 0.4);
      fx.post('saturation', 0.95, 0.4);
      fx.shock(TANK_C, { strength: 0.04, duration: 0.6, radius: 1.2 });
      fx.light(TANK_C, { color: PSY_BLUE, intensity: 30, duration: 0.9, distance: 10 });
      fx.sphere(TANK_C, { mode: 'shell', radius: 1.7, color: PSY_BLUE, intensity: 0.7, duration: 0.45 });
      fx.shockwave(TANK_C, { facing: 'camera', color: LAV, radius: 3.4, duration: 0.55, intensity: 2.6, thickness: 0.05 });
      fx.shockwave(padTop, { color: PSY_BLUE, radius: 3.6, duration: 0.7, facing: 'y', intensity: 2.2, thickness: 0.04 });
      // the fluid splashes out of the column, the steam rises
      fx.burst({
        count: 160,
        at: [TANK_C.x, TANK_CY, TANK_C.z],
        spread: [0.5, 0.95, 0.5],
        velocity: { radial: [1.5, 4.5], dir: [0, 1, 0], cone: 1.2, speed: [0.3, 1.8] },
        life: [0.5, 0.9],
        size: [0.02, 0.05],
        color: [LAB_TEAL, '#BFFCEB', VIOLET],
        gravity: 6,
        drag: 0.8,
        shape: 'dot',
        intensity: [1.6, 2.6],
      });
      fx.burst({
        count: 22,
        at: [TANK_C.x, 0.9, TANK_C.z],
        spread: [0.6, 0.6, 0.6],
        velocity: { radial: [0.4, 1.4], dir: [0, 1, 0], cone: 0.8, speed: [0.3, 0.9] },
        life: [0.9, 1.4],
        size: [0.35, 0.7],
        endScale: 2.4,
        color: ['#2D3D46', '#3B2F55'],
        drag: 1.6,
        shape: 'smoke',
        spin: [-1.5, 1.5],
        blend: 'alpha',
        intensity: 0.45,
      });
      fx.burst({
        count: 40,
        at: TANK_C,
        spread: 0.5,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [3, 7] },
        life: [0.25, 0.45],
        size: [0.015, 0.03],
        color: ['#FFFFFF', PSY_BLUE],
        shape: 'spark',
        stretch: 0.05,
        drag: 2,
        intensity: 3.2,
      });
      // lavender motes and pebbles float up over the whole table: the room is in his grip now
      fx.stream({
        rate: 55,
        duration: 2.4,
        count: 0,
        at: [C.x, 0.5, C.z + 0.2],
        spread: [7, 0.6, 2.6],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.1, 0.35] },
        life: [1.0, 1.6],
        size: [0.018, 0.04],
        endScale: 0.6,
        color: [LAV, BLUE, VIOLET],
        gravity: -0.25,
        drag: 1.5,
        shape: 'dot',
        intensity: [1.6, 2.6],
      });
    }, [], T_SHATTER);
    tl.set(clone.mesh, { visible: false }, T_SHATTER + 0.02);

    /* the psychic grip takes the table */
    tl.fromTo(tableOutline.gripR, { value: 0 }, { value: GRIP_R, duration: GRIP_DUR, ease: 'power1.out', immediateRender: false }, T_GRIP);
    tl.to(tableOutline.amp, { value: 1, duration: 0.2, ease: 'power1.out' }, T_GRIP);
    tl.call(() => {
      fx.sfx('vfx_aura', { volume: 0.4, rate: 0.72 });
      fx.sfx('card_whoosh', { volume: 0.22, rate: 0.55, delay: 0.1 });
      fx.shockwave(C, { color: LAV, radius: 9, duration: 1.1, facing: 'y', intensity: 1.4, thickness: 0.03, ease: 'sine.out' });
      fx.stream({
        rate: 24,
        duration: 1.3,
        count: 0,
        at: [C.x, 0.08, C.z + 0.2],
        spread: [6.6, 0.02, 2.5],
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.7] },
        life: [1.1, 1.6],
        size: [0.03, 0.07],
        endScale: 0.8,
        color: PEBBLES,
        gravity: -0.1,
        drag: 1.2,
        shape: 'shard',
        spin: [-2, 2],
        blend: 'alpha',
        intensity: 0.9,
      });
    }, [], T_GRIP);
    tl.call(() => fx.shockwave(C, { color: BLUE, radius: 9, duration: 1.1, facing: 'y', intensity: 1.2, thickness: 0.03, ease: 'sine.out' }), [], 2.5);

    for (const h of held) {
      const { g, s, p0, r0, rT, pT, tg, td } = h;
      tl.call(() => {
        s.pulse(2.2, 0.9);
        fx.burst({
          count: 12,
          at: [p0.x, 0.1, p0.z],
          ring: { radius: [0.7, 0.95] },
          velocity: { swirl: [0.6, 1.2], dir: [0, 1, 0], cone: 0.3, speed: [0.2, 0.5] },
          life: [0.5, 0.8],
          size: [0.018, 0.035],
          color: [LAV, BLUE],
          drag: 1,
          shape: 'dot',
          intensity: 2.4,
        });
        fx.shockwave([p0.x, 0.08, p0.z], { color: LAV, radius: 1.25, duration: 0.5, facing: 'y', intensity: 1.6, thickness: 0.06 });
      }, [], tg);
      // lift (and a hair towards the pedestal), hover, slow turn with the face leaning in
      tl.to(g.position, { x: pT.x, y: pT.y, z: pT.z, duration: 0.6, ease: 'sine.out' }, tg);
      tl.to(g.position, { y: pT.y + 0.09, duration: Math.max(0.05, td - tg - 0.6), ease: 'sine.inOut' }, tg + 0.6);
      tl.to(g.rotation, { x: rT.x, y: rT.y, z: rT.z, duration: td - tg, ease: 'sine.inOut' }, tg);
      // the psystrike wave lets go: drop back into the well, tiny bounce, clink
      tl.to(g.position, { x: p0.x, y: p0.y, z: p0.z, duration: 0.2, ease: 'power2.in' }, td);
      tl.to(g.rotation, { x: r0.x, y: r0.y, z: r0.z, duration: 0.22, ease: 'power2.inOut' }, td);
      tl.to(g.position, { y: p0.y + 0.03, duration: 0.07, ease: 'power1.out' }, td + 0.2);
      tl.to(g.position, { y: p0.y, duration: 0.08, ease: 'power1.in' }, td + 0.27);
      tl.call(() => {
        fx.sfx('mythic_glass', { volume: 0.1, rate: 1.9 + Math.random() * 0.45 });
        fx.sfx('card_place', { volume: 0.15, rate: 1.4 + Math.random() * 0.15 });
        s.pulse(1.8, 0.5);
        fx.burst({
          count: 8,
          at: [p0.x, 0.07, p0.z],
          ring: { radius: [0.55, 0.8] },
          velocity: { radial: [0.4, 1.0], dir: [0, 1, 0], cone: 0.5, speed: [0.1, 0.3] },
          life: [0.35, 0.6],
          size: [0.02, 0.04],
          color: [LAV, BLUE],
          drag: 1.5,
          shape: 'dot',
          intensity: 2,
        });
      }, [], td + 0.2);
    }

    /* the giant: a psychic projection towering in the haze */
    tl.call(() => {
      fx.light([GIANT_AT[0], GIANT_AT[1], GIANT_AT[2] + 1.2], { color: VIOLET, intensity: 12, attack: 0.4, duration: 2.0, distance: 9 });
      fx.sfx('vfx_cosmic', { volume: 0.35, rate: 0.85 });
    }, [], T_GIANT);
    tl.fromTo(giant.glitch, { value: 0.35 }, { value: 0, duration: 0.35, ease: 'power1.out', immediateRender: false }, T_GIANT);

    /* S4 · the Poké Ball */
    c.shot(T_S4, TRAINER_A, { to: TRAINER_B, hold: T_S5 - T_S4, ease: 'sine.inOut', roll: 0.025, rollTo: 0.0 });
    tl.call(() => {
      shards.mesh.visible = false;
      fx.ambience(0.1, 0.2);
      fx.key({ intensity: 0.35, duration: 0.1 });
      fx.light([PB_STOP.x + 0.4, PB_STOP.y + 0.5, PB_STOP.z + 0.9], { color: '#F4F0FF', intensity: 6, duration: 0.85, distance: 4 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 1.25 });
    }, [], T_S4);
    tl.set(pb.group, { visible: true }, T_THROW);
    {
      const fly = { k: 0 };
      const ctrl = new THREE.Vector3((PB_FROM.x + PB_STOP.x) / 2, Math.max(PB_FROM.y, PB_STOP.y) + 0.5, (PB_FROM.z + PB_STOP.z) / 2);
      const faceY = Math.atan2(TRAINER_B.position[0] - PB_STOP.x, TRAINER_B.position[2] - PB_STOP.z);
      const place = (): void => {
        const k = fly.k;
        const a = (1 - k) * (1 - k);
        const b = 2 * (1 - k) * k;
        const cc = k * k;
        pb.group.position.set(
          a * PB_FROM.x + b * ctrl.x + cc * PB_STOP.x,
          a * PB_FROM.y + b * ctrl.y + cc * PB_STOP.y,
          a * PB_FROM.z + b * ctrl.z + cc * PB_STOP.z,
        );
      };
      tl.fromTo(fly, { k: 0 }, { k: 1, duration: T_STOP - T_THROW, ease: 'power1.out', immediateRender: false, onUpdate: place }, T_THROW);
      tl.fromTo(pb.group.rotation, { x: 7.5, y: faceY + 0.6, z: 0 }, { x: -0.18, y: faceY, z: 0, duration: T_STOP - T_THROW, ease: 'power2.out', immediateRender: false }, T_THROW);
    }
    // STOP — dead in mid-air, gripped by telekinesis
    tl.call(() => {
      fx.sfx('mythic_timestop', { volume: 0.4, rate: 1.35 });
      fx.sfx('vfx_aura', { volume: 0.25, rate: 1.3 });
      fx.shock(PB_STOP, { strength: 0.03, duration: 0.45, radius: 0.6 });
      fx.shockwave(PB_STOP, { facing: 'camera', color: PSY_BLUE, radius: 0.9, duration: 0.35, intensity: 2.4, thickness: 0.06 });
      fx.edgeGlow(PSY_BLUE, 0.3, 0.06);
      fx.burst({
        count: 30,
        at: PB_STOP,
        ring: { radius: [0.35, 0.55], axis: 'z' },
        velocity: { radial: [-1.4, -0.8], swirl: [1, 2] },
        life: [0.3, 0.5],
        size: [0.012, 0.025],
        color: [PSY_BLUE, LAV],
        shape: 'spark',
        stretch: 0.03,
        intensity: 3,
      });
    }, [], T_STOP);
    tl.fromTo(pb.gripAmp, { value: 0 }, { value: 1.25, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_STOP);
    tl.to(pb.gripAmp, { value: 0.9, duration: 0.2, ease: 'power1.out' }, T_STOP + 0.05);
    // the capture wobble — tick, tick, tick… (and it is HIM holding the ball)
    T_WOBBLE.forEach((t, i) => {
      const dir = i % 2 ? -1 : 1;
      tl.to(pb.group.rotation, { z: dir * 0.42, duration: 0.045, ease: 'power2.out' }, t);
      tl.to(pb.group.rotation, { z: 0, duration: 0.07, ease: 'power2.in' }, t + 0.045);
      tl.to(pb.gripAmp, { value: 1.15 + i * 0.15, duration: 0.04 }, t);
      tl.to(pb.gripAmp, { value: 1, duration: 0.08 }, t + 0.04);
      tl.call(() => fx.sfx('stat_tick', { volume: 0.55, rate: 0.75 }), [], t + 0.045);
    });
    tl.to(pb.group.scale, { x: 1.06, y: 0.9, z: 1.06, duration: T_BREAK - 3.36, ease: 'power2.in' }, 3.36);
    // BREAK — the Pokémon broke free: the halves are flung away
    tl.set(pb.group.scale, { x: 1, y: 1, z: 1 }, T_BREAK);
    tl.to(pb.top.position, { x: -0.7, y: 1.1, z: -0.3, duration: 0.24, ease: 'power2.out' }, T_BREAK);
    tl.to(pb.top.rotation, { x: -2.4, z: 1.2, duration: 0.24, ease: 'power1.out' }, T_BREAK);
    tl.to(pb.bottom.position, { x: 0.9, y: -0.8, z: 0.2, duration: 0.24, ease: 'power2.out' }, T_BREAK);
    tl.to(pb.bottom.rotation, { x: 2.0, z: -1.4, duration: 0.24, ease: 'power1.out' }, T_BREAK);
    tl.to(pb.gripAmp, { value: 0, duration: 0.1 }, T_BREAK);
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.55, rate: 1.15 });
      fx.sfx('mythic_snap', { volume: 0.3, rate: 1.2 });
      fx.shake(0.3);
      fx.light(PB_STOP, { color: '#FFFFFF', intensity: 7, duration: 0.3, distance: 4 });
      fx.shockwave(PB_STOP, { facing: 'camera', color: PSY_BLUE, radius: 0.85, duration: 0.3, intensity: 1.6, thickness: 0.04 });
      fx.burst({
        count: 50,
        at: PB_STOP,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2.5, 6] },
        life: [0.2, 0.4],
        size: [0.01, 0.022],
        color: ['#FFFFFF', '#FF4A4A', PSY_BLUE],
        drag: 2.2,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3.4,
      });
      fx.burst({ count: 6, at: PB_STOP, spread: 0.3, life: [0.2, 0.32], size: [0.025, 0.045], color: ['#FFFFFF', LAV], shape: 'star', spin: [-4, 4], intensity: 2.2 });
    }, [], T_BREAK);
    tl.set(pb.group, { visible: false }, T_S5);

    /* S5 · Shadow Ball in the giant's open palm */
    c.shot(T_S5, UNDER_A, { to: UNDER_B, hold: T_STRIKE - T_S5, ease: 'sine.inOut', roll: -0.1, rollTo: -0.05 });
    tl.call(() => {
      inPalm = true;
      ball.position.copy(palmNow(palm));
      fx.key({ color: VIOLET, intensity: 0.5, angle: 0.2, duration: 0.4, aim: BALL });
      fx.pedestalGlow(DEEP, 2.2, 0.4);
      fx.light(palm, { color: VIOLET, intensity: 16, attack: 0.4, duration: 0.6, distance: 8 });
      fx.sfx('mythic_charge', { volume: 0.7, rate: 0.85 });
      fx.sfx('vfx_shadow', { volume: 0.55, delay: 0.06 });
      // the pinpoint swallows lavender sparks and black-violet smoke
      fx.stream({
        rate: 170,
        duration: 0.5,
        count: 0,
        at: palm,
        ring: { radius: [1.0, 1.8], axis: 'z' },
        velocity: { radial: [-3.2, -2.3], swirl: [0.8, 1.8] },
        life: [0.38, 0.52],
        size: [0.016, 0.034],
        color: [LAV, VIOLET, BLUE],
        shape: 'spark',
        stretch: 0.05,
        intensity: [2.4, 3.4],
      });
      fx.stream({
        rate: 48,
        duration: 0.5,
        count: 0,
        at: palm,
        ring: { radius: [0.7, 1.2], axis: 'z' },
        velocity: { radial: [-1.9, -1.3], swirl: [1.2, 2.2] },
        life: [0.38, 0.55],
        size: [0.18, 0.34],
        endScale: 0.35,
        color: [INK, DEEP],
        drag: 0.3,
        shape: 'smoke',
        spin: [-3, 3],
        blend: 'alpha',
        intensity: 0.6,
      });
    }, [], T_S5);
    tl.fromTo(ball.scale, { x: 1e-4, y: 1e-4, z: 1e-4 }, { x: 0.7, y: 0.7, z: 0.7, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_S5);
    tl.to(ball.scale, { x: 1.25, y: 1.25, z: 1.25, duration: T_COMPRESS - T_S5 - 0.3, ease: 'power1.in' }, T_S5 + 0.3);
    tl.to(ballMats.auraAmp, { value: 0.9, duration: 0.35, ease: 'power1.out' }, T_S5 + 0.04);
    c.cutIn(T_PSY_CUT, {
      focus: IMG_FACE_ARM,
      zoom: 0.4,
      from: 'right',
      y: 0.71,
      height: 0.23,
      slant: 8,
      look: 'duotone',
      label: 'PSICOBOTTA',
      labelFont: 'display',
      sublabel: 'サイコブレイク · psystrike',
      colorA: '#1A0B33',
      colorB: LAV,
      in: 0.11,
      hold: 0.36,
      out: 0.11,
      seed: 8,
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.38, rate: 1.05 }), [], T_PSY_CUT);

    // psychic tethers: the floating slabs feed the sphere
    byDistance.slice(0, 10).forEach((h, k) => {
      tl.call(() => {
        tmp.copy(h.g.position);
        tmp.y += 0.08;
        fx.beam(tmp, palmNow(tmp2), { color: k % 2 ? LAV : BLUE, width: 0.014, duration: 0.36, intensity: 2.4, attack: 0.08 });
        h.s.pulse(2, 0.45);
      }, [], T_SIPHON + k * 0.025);
    });
    // the heartbeat: the core throbs, the outlines answer, the room pulses violet
    for (const b of BEATS) {
      tl.to(ballMats.glow, { value: 2.6, duration: 0.05, ease: 'power2.out' }, b);
      tl.to(ballMats.glow, { value: 1.2, duration: 0.14, ease: 'power1.out' }, b + 0.05);
      tl.to(tableOutline.amp, { value: 1.5, duration: 0.06, ease: 'power2.out' }, b);
      tl.to(tableOutline.amp, { value: 1, duration: 0.14, ease: 'power1.out' }, b + 0.06);
      tl.call(() => {
        fx.edgeGlow(VIOLET, 0.48, 0.06);
        fx.shockwave(palmNow(tmp), { color: VIOLET, radius: 1.5, duration: 0.3, facing: 'camera', intensity: 1.8, thickness: 0.08 });
        fx.pedestalKick(6, 0.6);
        fx.sfx('card_place', { volume: 0.22, rate: 0.55 });
      }, [], b);
      tl.call(() => fx.post('edgeGlow', 0.22, 0.25), [], b + 0.08);
    }
    // violet arcs crackling round the sphere
    const ARCS = [3.8, 3.9, 3.98, 4.06] as const;
    ARCS.forEach((t, i) => {
      tl.call(() => {
        const sc = ball.scale.x;
        const bp = ball.position;
        for (let j = 0; j < 2; j++) {
          const a = Math.random() * TAU;
          tmp.set(Math.cos(a), Math.sin(a) * 0.85, (Math.random() - 0.3) * 0.5).normalize();
          const from = tmp2.copy(bp).addScaledVector(tmp, BALL_R * sc * 1.05).clone();
          const to = tmp2.copy(bp).addScaledVector(tmp, BALL_R * sc + 0.5 + Math.random() * 0.45).clone();
          fx.bolt(from, to, { color: (i + j) % 2 ? LAV : VIOLET, width: 0.011, segments: 7, jitter: 0.16, branches: 1, duration: 0.16, intensity: 4 });
        }
      }, [], t);
    });

    // compression: everything inhales… and the giant hurls it at the pedestal
    tl.to(ball.scale, { x: 0.8, y: 0.8, z: 0.8, duration: T_HURL - T_COMPRESS, ease: 'power3.in' }, T_COMPRESS);
    tl.to(ballMats.glow, { value: 3.4, duration: T_STRIKE - T_COMPRESS, ease: 'power2.in' }, T_COMPRESS);
    tl.to(ballMats.auraAmp, { value: 1.15, duration: T_STRIKE - T_COMPRESS, ease: 'power2.in' }, T_COMPRESS);
    tl.to(tableOutline.amp, { value: 1.8, duration: T_STRIKE - T_COMPRESS, ease: 'power2.in' }, T_COMPRESS);
    tl.call(() => {
      fx.key({ intensity: 1.25, angle: 0.14, duration: 0.12 });
      fx.burst({
        count: 60,
        at: ball.position,
        ring: { radius: [1.6, 2.4], axis: 'z' },
        velocity: { radial: [-9, -7] },
        life: [0.16, 0.22],
        size: [0.02, 0.04],
        color: [LAV, HOT],
        shape: 'spark',
        stretch: 0.07,
        intensity: 3.2,
      });
    }, [], T_COMPRESS);
    let stopTrail: ((fade?: number) => void) | null = null;
    tl.call(() => {
      inPalm = false;
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.75 });
      stopTrail = fx.trail(ball, { color: VIOLET, width: 0.34, length: 12, intensity: 2.4 });
    }, [], T_HURL);
    tl.call(() => stopTrail?.(0.2), [], T_STRIKE);
    tl.to(ball.position, { x: BALL.x, y: BALL.y, z: BALL.z, duration: T_STRIKE - T_HURL, ease: 'power2.in' }, T_HURL + 0.001);
    tl.to(ball.scale, { x: 1, y: 1, z: 1, duration: T_STRIKE - T_HURL, ease: 'power2.in' }, T_HURL + 0.001);

    /* ═════ PSYSTRIKE ═════ */
    tl.call(() => {
      fx.sfx(strikeKey, { volume: 1 });
      fx.sfx('mythic_explosion', { volume: 0.32, rate: 1.3 });
      fx.hitStop(0.09, 0.05);
      fx.flash(LAV, 0.12, 0.24);
      fx.shake(0.5);
      fx.fov(9);
      fx.post('chroma', 0.014, 0.03);
      fx.shock(BALL, { strength: 0.065, duration: 0.75, radius: 1.45 });
      fx.edgeGlow(BLUE, 0.55, 0.05);
      fx.ambience(0.3, 0.05);
      fx.key({ color: LAV, intensity: 1.8, angle: 0.4, duration: 0.05 });
      fx.pedestalGlow(LAV, 5.5, 0.05);
      fx.pedestalKick(24, 1.6);
      fx.haze(LAV, 0.7, 0.9);
      fx.light(BALL, { color: LAV, intensity: 38, duration: 0.8, distance: 12 });
      fx.light(C, { color: BLUE, intensity: 30, duration: 1.0, distance: 16 });
      fx.shockwave(BALL, { facing: 'camera', color: LAV, radius: 2.2, duration: 0.45, intensity: 2.4, thickness: 0.05 });
      fx.shockwave(BALL, { facing: 'camera', color: BLUE, radius: 4.2, duration: 0.65, intensity: 2.6, thickness: 0.04, delay: 0.07 });
      fx.shockwave(BALL, { facing: 'camera', color: VIOLET, radius: 6.0, duration: 0.8, intensity: 2.0, thickness: 0.03, delay: 0.14 });
      fx.sphere(BALL, { mode: 'shell', radius: 1.6, color: LAV, intensity: 0.8, duration: 0.4 });
      fx.shockwave(padTop, { color: LAV, radius: 3.4, duration: 0.6, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.burst({
        count: 120,
        at: BALL,
        spread: 0.25,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [4, 10] },
        life: [0.25, 0.55],
        size: [0.02, 0.045],
        color: [LAV, HOT, BLUE],
        drag: 2.2,
        shape: 'spark',
        stretch: 0.07,
        hot: 0.8,
        intensity: 3.2,
      });
      fx.burst({ count: 5, at: BALL, life: [0.4, 0.55], size: [0.6, 1.2], endScale: 4, color: [LAV, BLUE], shape: 'ring', intensity: 1.6 });
      fx.burst({
        count: 26,
        at: BALL,
        spread: 0.3,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 3.5] },
        life: [0.5, 0.9],
        size: [0.25, 0.45],
        endScale: 2,
        color: [INK, DEEP],
        drag: 3,
        shape: 'smoke',
        spin: [-2, 2],
        blend: 'alpha',
        intensity: 0.55,
      });
      fx.burst({
        count: 36,
        at: BALL,
        spread: 1.6,
        life: [0.35, 0.6],
        size: [0.02, 0.04],
        endScale: 0.5,
        color: [LAV, HOT],
        shape: 'star',
        spin: [-3, 3],
        intensity: 3,
      });
    }, [], T_STRIKE);
    c.flare(T_STRIKE, [BALL.x, BALL.y, BALL.z + 0.4], { color: LAV, width: 10, in: 0.04, out: 0.5, peak: 0.6 });
    // the sphere bursts (held by the freeze), then it is gone; the projection dissolves into the blast
    tl.to(ball.scale, { x: 1.7, y: 1.7, z: 1.7, duration: 0.06, ease: 'power2.out' }, T_STRIKE);
    tl.set(ballMats.glow, { value: 6 }, T_STRIKE);
    tl.to(ballMats.auraAmp, { value: 0, duration: 0.12, ease: 'power1.in' }, T_AFTER);
    tl.set(ball.scale, { x: 1e-4, y: 1e-4, z: 1e-4 }, T_STRIKE + 0.07);
    tl.to(giant.glitch, { value: 0.7, duration: 0.05 }, T_STRIKE);
    tl.to(giant.warp, { value: 1, duration: 0.2 }, T_STRIKE);

    /* S6 · high wide: the wave sweeps the whole table */
    c.shot(T_AFTER, BLAST_A, { to: BLAST_B, hold: T_S7 - T_AFTER, ease: 'expo.out' });
    tl.set(ring.inten, { value: 2.8 }, T_AFTER);
    tl.fromTo(ring.prog, { value: 0 }, { value: 1, duration: RING_DUR, ease: RING_EASE, immediateRender: false }, T_AFTER);
    tl.fromTo(tableOutline.releaseR, { value: -1 }, { value: RING_R, duration: RING_DUR, ease: RING_EASE, immediateRender: false }, T_AFTER);
    tl.set(echo.inten, { value: 1.4 }, T_AFTER + 0.12);
    tl.fromTo(echo.prog, { value: 0 }, { value: 0.85, duration: RING_DUR, ease: RING_EASE, immediateRender: false }, T_AFTER + 0.12);
    tl.to(ring.inten, { value: 0, duration: 0.25, ease: 'power1.in' }, T_AFTER + RING_DUR - 0.25);
    tl.to(echo.inten, { value: 0, duration: 0.25, ease: 'power1.in' }, T_AFTER + 0.12 + RING_DUR - 0.25);
    tl.to(tableOutline.amp, { value: 0, duration: 0.3, ease: 'power1.in' }, T_AFTER + 0.75);

    /* ═════════ III · HERO FRAME ═══════════════════════════════════════════════════════════════ */
    // the slab materialises out of the burst and descends serenely
    reveal(ctx, tl, T_EMERGE);
    enterFrom(ctx, tl, T_EMERGE, {
      offset: [0, BALL_LIFT, 0],
      rot: [0.18, 0.95, -0.06],
      duration: T_LAND - T_EMERGE,
      ease: 'sine.inOut',
      rotEase: 'power2.out',
    });
    tl.fromTo(slab.group.scale, { x: 0.42, y: 0.42, z: 0.42 }, { x: 1, y: 1, z: 1, duration: 0.36, ease: 'back.out(1.4)', immediateRender: false }, T_EMERGE);
    tl.set(heroOutline.amp, { value: 2.2 }, T_EMERGE);
    tl.to(heroOutline.amp, { value: 0.7, duration: 0.5, ease: 'power2.out' }, T_EMERGE + 0.05);
    tl.to(heroOutline.amp, { value: 0, duration: 0.25, ease: 'power1.in' }, T_LAND - 0.2);
    tl.to(slab.body.position, { y: -0.03, duration: 0.14, ease: 'sine.out' }, T_LAND - 0.12);
    tl.call(() => {
      slab.pulse(3.4, 0.9);
      fx.sfx('vfx_aura', { volume: 0.3, rate: 1.15 });
      fx.stream({
        rate: 50,
        duration: 0.8,
        count: 0,
        at: auraAt,
        spread: [0.5, 0.75, 0.05],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.15, 0.45] },
        life: [0.45, 0.8],
        size: [0.018, 0.04],
        endScale: 0.5,
        color: [LAV, BLUE, HOT],
        gravity: -0.3,
        drag: 1.2,
        shape: 'dot',
        intensity: [1.8, 2.8],
      });
    }, [], T_EMERGE);
    // fading psychic afterimages left behind on the way down
    for (const t of [4.42, 4.6, 4.78]) {
      tl.call(() => {
        const gh = fx.ghost(slab, { color: LAV, portrait: 0.15, opacity: 0.45, intensity: 1.5, duration: 0.45 });
        fx.tween(gh.opacity, { value: 0, duration: 0.42, ease: 'power1.out' });
      }, [], t);
    }
    tl.call(() => {
      fx.ambience(0.24, 0.6);
      fx.key({ color: LAV, intensity: 1.0, angle: 0.3, duration: 0.6, aim: rest.position });
      fx.post('saturation', 0.95, 0.6);
      fx.post('chroma', 0, 0.45);
      fx.post('vignette', 0.95, 0.6);
      fx.edgeGlow(LAV, 0.14, 0.8);
    }, [], 4.45);

    /* S7 · low hero angle, rising to the mythic pose */
    c.shot(T_S7, SHOT.hero({ yaw: 14, dist: 4.0, pitch: -7, fov: 46 }), {
      // framed so the whole slab (grade plate included) clears the bottom band under the title
      to: SHOT.hero({ yaw: 4, dist: 3.85, pitch: -4, fov: 44, target: [0, 1.56, -0.55] }),
      hold: T_HERO - T_S7 + 0.1,
      roll: 0.06,
      rollTo: 0,
      ease: 'power2.out',
    });
    c.lightsUp(T_S7, { ambience: 0.3, exposure: 0.92, key: 1.1, duration: 0.3 });
    c.move(T_HERO + 0.12, SHOT.mythic(), T_SETTLE - T_HERO - 0.08, 'power2.inOut');
    tl.call(() => {
      fx.key({ color: KEY_SOFT, intensity: 1.1, angle: 0.27, duration: 0.4, aim: rest.position });
      fx.post('saturation', 1.0, 0.4);
      fx.post('vignette', 0.85, 0.4);
      fx.pedestalGlow(LAV, 2.2, 0.4);
    }, [], T_S7);
    tl.call(() => fx.sfx('rarity_rare', { volume: 0.3, rate: 0.82 }), [], T_LAND - 0.04);
    c.heroFrame(T_HERO, { color: '#E6B84C', flare: false });
    c.flare(T_HERO, [rest.position.x, pedestalTop.y + 0.3, rest.position.z + 0.35], { color: '#E9DEFF', width: 8, in: 0.05, out: 0.9, peak: 0.75 });

    // the eye on the slab flashes psychic blue one last time
    const eyeP = new THREE.Vector3();
    tl.call(() => {
      portraitPoint(ctx, SLAB_EYE[0], SLAB_EYE[1], 0.1, eyeP);
      fx.burst({ count: 1, at: eyeP, life: 0.3, size: 0.2, endScale: 0.2, color: '#DDEBFF', shape: 'star', intensity: 5, spin: 2.2 });
      fx.burst({ count: 1, at: eyeP, life: 0.24, size: 0.07, endScale: 2.6, color: PSY_BLUE, shape: 'ring', intensity: 2.2 });
      fx.slash(eyeP, { color: PSY_BLUE, angle: 0, length: 0.55, width: 0.01, duration: 0.24, intensity: 3, facing: 'camera' });
      fx.light(eyeP, { color: PSY_BLUE, intensity: 6, duration: 0.3, distance: 2.5 });
      fx.sfx('rarity_rare', { volume: 0.3, rate: 1.45 });
    }, [], T_EYE_GLINT);

    settle(ctx, tl, T_SETTLE, 0.22);
  },
};

export default psystrike;
