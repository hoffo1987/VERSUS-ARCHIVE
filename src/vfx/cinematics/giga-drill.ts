import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  color,
  abs,
  dot,
  normalize,
  mix,
  smoothstep,
  fract,
  step,
  length,
  atan,
  floor,
  hash,
  cos,
  sin,
  log,
  exp,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { Voice } from '../../engine/AudioManager';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, squash } from '../choreo';

/**
 * GIGA TRIVELLA — Simon the Digger (Tengen Toppa Gurren Lagann). ~2.67 s (+0.45 s prelude).
 *
 * 0.00  The Core Drill. Simon's bronze necklace-drill (with its little loop, like the bow of a key)
 *       pops into being above the dark pedestal while the camera leans in. Above it, Kamina's pointed
 *       red shades fade in like his spirit watching over the key. Two emerald helix streaks rise from
 *       the pedestal ring and coil tighter and tighter onto the drill: spiral power charging the key.
 * 0.16  Kira: a double white glint sweeps across the shades' lenses (a tiny chime, a star twinkle).
 * 0.32  Kamina's will pours into the key: the shades collapse in a red streak onto the Core Drill's loop…
 * 0.34  …the Core Drill plunges tip-first into the pedestal and TURNS 90° like an ignition key: click,
 *       micro hit-stop, the Core Drill flares emerald, the brass ring kicks, the disc cracks open.
 * 0.52  GIGA DRILL. A heavy fluted steel drill (procedural 3-flute screw geometry, dark gunmetal with
 *       faked key/under light, emerald spiral energy pulsing up its channels, red-hot cutting edges,
 *       a tip that heats from dull red to orange) punches out of the pedestal and grinds upward through
 *       the key-light cone. The camera sinks to a low heroic angle; the stone around the bore glows
 *       red-hot; red-orange sparks spray out of the bore hole and the tip, emerald streaks peel off the
 *       spinning flutes along the spiral; the shake builds and the drill whine climbs in pitch.
 * 1.02  The heavens: as the camera tilts up, a spiral galaxy turns above the apex (placed so that, from
 *       the low camera, the tip climbs straight into its core); it spins faster and its core heats up
 *       as the drill closes in.
 * 1.60  Pierce the heavens: an anamorphic glint stretches across the red-hot tip right on the galaxy's
 *       core, a corona of sparks, the room dims for a breath (the drill keeps screaming through it)…
 * 1.66  …and the drill bursts at the top: green-white flash, a spiral-armed shockwave, steel shards,
 *       the galaxy is punched open from its core and blown apart in a shower of stars, the whole table
 *       jumps. The slab is revealed inside the blast riding the updraft upward, spinning down like a
 *       drill bit, wrapped by a last emerald coil; the camera is blown back, then cranes up so the glass
 *       reflects the dark floor and the portrait reads cleanly.
 * 2.30  "…poi il soffitto": the drill went through the ceiling too. Crumbs rain at the sides and a
 *       chunk of travertine drops dead centre and bonks the top of the slab — tic — then hops off
 *       behind it, out of sight. Settle: the last ~0.35 s belong to the portrait alone.
 */

/* ── palette (character: #E0301E red / #3DDC84 emerald) ─────────────────── */
const EMERALD = '#3DDC84';
const EMERALD_HOT = '#B6FFD2';
const GREEN_WHITE = '#E9FFF1';
const RED = '#E0301E';
const ORANGE = '#FF6A24';
const SPARK_HOT = '#FFC07A';
const FLARE_CORE = '#FFE6BC';
const STEEL_DARK = '#060708';
const STEEL_LIT = '#525C62';
const STEEL_RIM = '#9FB4C2';
const EMBER_ORANGE = '#FF8A2A';
const DEEP_ORANGE = '#FF4A12';
/**
 * Hot grinding sparks: orange-dominant, modest HDR intensity (the neutral tone mapper bleaches
 * very bright saturated orange to peach), barely any white-hot core.
 */
const SPARK_COLS = [ORANGE, DEEP_ORANGE, EMBER_ORANGE, EMBER_ORANGE, SPARK_HOT] as const;
const COLLAR_STEEL = '#2B2822';
const BRONZE = '#3A2410';
const BRONZE_LIT = '#F0C46E';
const BRASS = '#A68B5B';
const TRAVERTINE = '#CFC7B8';
const BASALT = '#3A3B3F';
const KEY_SPIRAL = '#7FE6A6';
const KEY_WARM = '#F1EBD9';

/* ── geometry constants (1 unit ≈ 10 cm) ────────────────────────────────── */
const AX = 0;
const AZ = -0.55;
const PED_Y = 0.3;
const DRILL_R = 0.62;
const DRILL_H = 3.0;
const FLUTES = 3;
const TWIST = 4.5;
const THREAD_AMP = 0.22;
const COLLAR = 0.075;
const CORE_R = 0.22;
const CORE_H = 0.82;
/** Core Drill root (collar end, the drill hangs tip-down) while it hovers. */
const CORE_HOVER_Y = 1.62;
/** Bore-ring mesh: inner (drill) radius as a fraction of its half-size. */
const BORE_INNER = 0.55;
/** Kamina's shades: a crest hovering over the Core Drill (full width ≈ 1.16 × SHADES_S). */
const SHADES_Y = 1.97;
const SHADES_Z = AZ - 0.12;
const SHADES_S = 0.6;
/**
 * The heavens: a spiral galaxy behind and above the apex. From the LOW camera the ray through the tip
 * at the peak (y ≈ 2.9, z = AZ) meets this point 1.2 units further back: the drill bores into its core.
 */
const GALAXY_POS: [number, number, number] = [AX, 3.4, AZ - 1.2];
const GALAXY_R = 1.5;

/* ── beats ──────────────────────────────────────────────────────────────── */
const T_GLINT = 0.16;
const T_CHARGE = 0.27;
const T_KEY = 0.34;
/** The key turns in the lock: hit-stop, the Core Drill flares with Kamina's will. */
const T_TURN = T_KEY + 0.1;
const T_HEAVENS = 1.02;
const T_ERUPT = 0.52;
const T_ERUPT_END = T_ERUPT + 0.2;
const T_PEAK = 1.6;
const T_BURST = 1.66;
const T_BONK = 2.3;

const DRILL_START_Y = PED_Y - DRILL_H - 0.06; // tip hidden just under the disc
const DRILL_ERUPT_Y = -1.5; // tip at ~1.5 after the eruption
const DRILL_END_Y = -0.1; // tip at ~2.9 at the peak
const TIP_END_Y = DRILL_END_Y + DRILL_H;

/** Lean in on the pedestal so the key insertion reads. */
const KEYCAM: CameraPose = { position: [0, 1.5, 3.35], target: [0, 0.92, AZ], fov: 40 };
/** Low heroic angle while the drill rises: bore ring and apex both well inside the frame. */
const LOW: CameraPose = { position: [0, 0.78, 4.55], target: [0, 1.85, AZ], fov: 50 };
/**
 * Blown back (and up) by the burst. Already pitched down ~0.2 rad: a level camera would see the
 * bright ceiling mirrored in the slab glass while the slab spins in.
 */
const BLAST: CameraPose = { position: [0, 2.95, 5.3], target: [0, 1.75, AZ], fov: 46 };
/**
 * Crane up for the landing: looking down on the slab so its glass reflects the dark floor of the
 * environment instead of the bright ceiling (the portrait stays readable in the last beat).
 */
const CRANE: CameraPose = { position: [0, 3.8, 5.55], target: [0, 1.38, AZ], fov: 37 };

type FU = THREE.UniformNode<'float', number>;

/* ── helpers ────────────────────────────────────────────────────────────── */

function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** Drill silhouette radius (without thread) at height fraction v. */
function drillRadius(v: number, R: number): number {
  if (v < COLLAR) return R * (1.0 + 0.06 * smooth01(v / (COLLAR * 0.35)));
  const s = (v - COLLAR) / (1 - COLLAR);
  return R * Math.pow(Math.max(0, 1 - s), 0.88);
}

/**
 * Fluted screw-drill. Vertices are laid out along the thread (helix-aligned columns), so each
 * flute is a clean sawtooth slope and the cutting face between flutes is a crisp radial wall.
 * Each flute ramps OUT towards its wall, so the cutting faces lead the spin (+angle) and, on the
 * silhouette, every ridge bites upwards (narrow below, sharp lip above): a drill boring up, not a
 * stack of drooping tiers.
 * uv.x = thread coordinate (0 crest → 1 valley) on slopes, 2 (root) → 3 (outer edge) on the
 * cutting walls; uv.y = height.
 */
function drillGeometry(R: number, H: number, twist: number, perFlute: number, hs: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const thread = (g: number) => Math.pow(1 - g, 1.6);
  const mask = (v: number) => smooth01((v - COLLAR - 0.004) / 0.05);
  const cols = FLUTES * (perFlute + 1);
  for (let i = 0; i <= hs; i++) {
    const v = i / hs;
    const base = drillRadius(v, R);
    const m = mask(v);
    for (let f = 0; f < FLUTES; f++) {
      for (let k = 0; k <= perFlute; k++) {
        const g = k / perFlute;
        const a = ((f + g - v * twist) / FLUTES) * Math.PI * 2;
        const r = base * (1 + THREAD_AMP * thread(1 - g) * m);
        pos.push(Math.cos(a) * r, v * H, -Math.sin(a) * r);
        uvs.push(1 - g, v);
      }
    }
  }
  for (let i = 0; i < hs; i++) {
    for (let f = 0; f < FLUTES; f++) {
      for (let k = 0; k < perFlute; k++) {
        const a = i * cols + f * (perFlute + 1) + k;
        const c = a + cols;
        idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
  }
  // cutting walls (own vertices so the edge stays sharp)
  const w0 = pos.length / 3;
  for (let i = 0; i <= hs; i++) {
    const v = i / hs;
    const base = drillRadius(v, R);
    const m = mask(v);
    for (let f = 0; f < FLUTES; f++) {
      const a = ((f + 1 - v * twist) / FLUTES) * Math.PI * 2;
      const rq = base;
      const rp = base * (1 + THREAD_AMP * m);
      pos.push(Math.cos(a) * rq, v * H, -Math.sin(a) * rq, Math.cos(a) * rp, v * H, -Math.sin(a) * rp);
      uvs.push(2, v, 3, v);
    }
  }
  for (let i = 0; i < hs; i++) {
    for (let f = 0; f < FLUTES; f++) {
      const q = w0 + i * FLUTES * 2 + f * 2;
      const q1 = q + FLUTES * 2;
      idx.push(q, q1, q + 1, q + 1, q1, q1 + 1); // faces the spin direction
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

interface DrillMat {
  mat: THREE.MeshBasicNodeMaterial;
  /** Spiral-energy glow in the channels. */
  charge: FU;
  /** Friction heat (tip + cutting edges). */
  heat: FU;
  /** Upward flow phase of the energy pulses (advanced per frame). */
  flow: FU;
  /** Faked warm under-light from the red-hot bore (matches the orange pool light). */
  under: FU;
}

interface DrillLook {
  dark: string;
  lit: string;
  collar: string;
  /** Broad specular sheen on the lit facets. */
  sheen: number;
  /** Thin highlight along the thread crest. */
  crest: number;
  /** Emerald key light catching the upward-facing thread tops. */
  keyTint: number;
  /** Red-hot rim on the cutting walls. */
  rim: number;
  /** Cool fresnel rim that separates the dark metal from the dark room. */
  fresnel: number;
}

/**
 * Opaque unlit metal with faked lighting (neutral key, emerald key-light tint from above, orange
 * bore light from below), thread banding, emerald energy pulsing up the channels, red-hot cutting
 * edges and a tip that heats from dull red to orange. Kept dark on purpose: only the energy, the heat
 * and thin edge highlights may glow.
 */
function drillMaterial(fx: FxScope, look: DrillLook): DrillMat {
  const charge = uniform(0);
  const heat = uniform(0);
  const flow = uniform(0);
  const under = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.FrontSide }));
  const gRaw = uv().x;
  const v = uv().y;
  const wall = step(1.5, gRaw);
  const slope = float(1).sub(wall);
  const g = gRaw.min(1.0);
  const across = gRaw.sub(2.0).clamp(0.0, 1.0).mul(wall);
  const threadMask = smoothstep(COLLAR, COLLAR + 0.05, v);
  const lambert = dot(normalView, normalize(vec3(-0.5, 0.55, 0.65))).mul(0.5).add(0.5);
  const band = float(1).sub(g).pow(1.3).mul(0.85).add(0.15);
  const crest = smoothstep(0.06, 0.0, g).mul(threadMask).mul(slope);
  const sheen = lambert.pow(14.0).mul(band).mul(look.sheen);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(3.0);
  const steel = mix(color(look.dark), color(look.lit), lambert.pow(1.8).mul(band))
    .add(vec3(1, 1, 1).mul(crest.mul(lambert.pow(2.0)).mul(look.crest).add(sheen)))
    .add(color(KEY_SPIRAL).mul(normalView.y.max(0.0).pow(4.0).mul(look.keyTint)))
    .add(color(STEEL_RIM).mul(fres.mul(look.fresnel)))
    .add(
      color(ORANGE).mul(
        dot(normalView, normalize(vec3(0.0, -0.55, 0.85)))
          .max(0.0)
          .pow(2.0)
          .mul(float(1).sub(v).pow(2.2))
          .mul(under)
          .mul(0.42),
      ),
    );
  const collarMask = float(1).sub(step(COLLAR, v));
  const metal = mix(steel, color(look.collar).mul(lambert.mul(0.9).add(0.2)).add(vec3(1, 1, 1).mul(sheen.mul(0.5))), collarMask);
  // the emerald channel: the bottom of each valley + the root of the cutting wall
  const channel = smoothstep(0.84, 0.98, g).mul(slope).add(smoothstep(0.5, 0.0, across).mul(wall)).mul(threadMask);
  const pulse = fract(v.mul(3.4).sub(flow)).pow(6.0);
  const energy = channel.mul(pulse.mul(2.6).add(0.1)).mul(charge);
  const collarLine = smoothstep(0.01, 0.0, abs(v.sub(COLLAR))).mul(charge);
  // friction heat: creeps down from the tip; the cutting edges glow first
  const tipHeat = smoothstep(0.45, 1.0, v).mul(heat);
  const rimLine = smoothstep(0.72, 1.0, across).mul(threadMask);
  const rimHeat = smoothstep(0.1, 1.0, v).mul(heat);
  const rim = mix(color(RED), color(SPARK_HOT), rimHeat.pow(2.0).min(1.0)).mul(rimLine.mul(rimHeat.mul(1.7).add(0.28)).mul(look.rim));
  const heatCol = mix(color(RED), color(SPARK_HOT), tipHeat.pow(2.2).min(1.0));
  mat.colorNode = metal
    .mul(float(1).sub(channel.mul(0.75)))
    .mul(float(1).sub(tipHeat.mul(0.4).min(0.6)))
    .add(mix(color(EMERALD), color(EMERALD_HOT), pulse.pow(3.0).mul(0.6)).mul(energy.mul(1.55).add(collarLine.mul(2.2))))
    .add(heatCol.mul(tipHeat.pow(1.6).mul(crest.mul(1.2).add(0.32)).mul(2.1)))
    .add(rim);
  return { mat, charge, heat, flow, under };
}

/** Flat faked-lit material (bronze loop of the Core Drill, the travertine chunk). */
function litMaterial(fx: FxScope, dark: string, lit: string, sheen: number): THREE.MeshBasicNodeMaterial {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const lambert = dot(normalView, normalize(vec3(-0.45, 0.7, 0.6))).mul(0.5).add(0.5);
  mat.colorNode = mix(color(dark), color(lit), lambert.pow(1.6)).add(vec3(1, 1, 1).mul(lambert.pow(10.0).mul(sheen)));
  return mat;
}

/** A helix (angle decreasing with height: same handedness as the drill thread). Local space. */
class Helix extends THREE.Curve<THREE.Vector3> {
  private readonly phase: number;
  private readonly turns: number;
  private readonly y0: number;
  private readonly y1: number;
  private readonly radiusAt: (t: number) => number;

  constructor(phase: number, turns: number, y0: number, y1: number, radiusAt: (t: number) => number) {
    super();
    this.phase = phase;
    this.turns = turns;
    this.y0 = y0;
    this.y1 = y1;
    this.radiusAt = radiusAt;
  }

  override getPoint(t: number, target = new THREE.Vector3()): THREE.Vector3 {
    const a = this.phase - t * this.turns * Math.PI * 2;
    const r = this.radiusAt(t);
    return target.set(Math.cos(a) * r, this.y0 + t * (this.y1 - this.y0), -Math.sin(a) * r);
  }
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

/**
 * Draw-on helix streak: a bright head running up the coil with a fading tail. Built ahead of time
 * (head < 0 → invisible) so its pipeline compiles during the prelude, not on a signature beat.
 */
function helixStreak(fx: FxScope, at: THREE.Vector3, curve: Helix, width: number, head: FU, tail: number, intensity: number): THREE.Mesh {
  const mat = additiveMat(fx);
  const along = uv().x;
  const vis = smoothstep(head.sub(tail), head, along).mul(step(along, head));
  mat.colorNode = color(EMERALD).mul(intensity).add(vec3(1, 1, 1).mul(vis.pow(10.0)).mul(intensity));
  mat.opacityNode = vis.pow(1.5);
  const mesh = fx.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 260, width, 5, false), mat));
  mesh.position.copy(at);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  return mesh;
}

interface Prebuilt {
  mesh: THREE.Mesh;
  gain: FU;
  prog: FU;
}

/** Camera-facing shockwave with three spiral arms behind the expanding front (gain 0 = hidden). */
function spiralWave(fx: FxScope, radius: number, intensity: number): Prebuilt {
  const prog = uniform(0);
  const gain = uniform(0);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x);
  const arms = fract(ang.mul(3 / (Math.PI * 2)).add(r.mul(1.7)).sub(prog.mul(0.9)));
  const armLine = smoothstep(0.16, 0.0, abs(arms.sub(0.5)));
  const inside = smoothstep(prog, prog.sub(0.1), r);
  const innerFade = smoothstep(0.15, 0.75, r.div(prog.max(0.001)));
  const front = smoothstep(0.045, 0.0, abs(r.sub(prog)));
  const life = float(1).sub(prog).pow(1.1);
  mat.colorNode = mix(color(EMERALD), color(GREEN_WHITE), front.mul(0.7)).mul(intensity);
  mat.opacityNode = armLine.mul(inside).mul(innerFade).add(front.mul(0.9)).mul(life).mul(step(r, 1.0)).mul(gain).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat));
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  return { mesh, gain, prog };
}

/** Horizontal anamorphic glint: hot core, thin red-orange streak (gain 0 = hidden). */
function anamorphicFlare(fx: FxScope, len: number, intensity: number): Prebuilt {
  const gain = uniform(0);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const ax = abs(p.x);
  const ay = abs(p.y);
  const along = float(1).sub(ax).max(0.0);
  const thin = float(1).sub(ay).max(0.0).pow(12.0);
  const core = float(1).sub(length(vec2(p.x.mul(len / 0.32), p.y.mul(1.15)))).max(0.0).pow(2.0);
  mat.colorNode = mix(color(RED), color(FLARE_CORE), along.pow(3.0).max(core)).mul(intensity);
  mat.opacityNode = thin.mul(along.pow(1.6)).add(core.mul(0.9)).mul(gain).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(len, 0.34), mat));
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  return { mesh, gain, prog: gain };
}

/** Red-hot stone around the bore hole: lies on the disc, scaled per frame to the drill section. */
function boreRing(fx: FxScope): Prebuilt {
  const gain = uniform(0);
  const mat = additiveMat(fx);
  const r = length(uv().sub(0.5).mul(2.0));
  const edge = smoothstep(BORE_INNER - 0.04, BORE_INNER + 0.02, r);
  const fall = float(1).sub(r.sub(BORE_INNER).div(1 - BORE_INNER).clamp(0.0, 1.0)).pow(2.4);
  const glow = edge.mul(fall);
  mat.colorNode = mix(color(RED), color(SPARK_HOT), fall.pow(3.0)).mul(2.6);
  mat.opacityNode = glow.mul(gain).min(1.0);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(AX, PED_Y + 0.014, AZ);
  mesh.scale.setScalar(0.001);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  return { mesh, gain, prog: gain };
}

/**
 * Anime spin streaks: short comet arcs racing around the drill on random thread rows, so even a
 * held frame reads as a drill at full RPM. `prog` is the spin phase in revolutions (gain 0 = hidden).
 */
function spinStreaks(fx: FxScope): Prebuilt {
  const gain = uniform(0);
  const phase = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }),
  );
  const u = uv().x;
  const v = uv().y;
  const rowF = v.mul(24.0);
  const row = floor(rowF);
  const seed = hash(row.add(11.0));
  const seed2 = hash(row.mul(3.7).add(5.0));
  const line = smoothstep(0.26, 0.0, abs(fract(rowF).sub(0.5)));
  // the surface moves towards +u while the drill spins: head leads, tail fades behind it
  const ph = fract(u.sub(phase.mul(seed.mul(0.45).add(0.8))).add(seed2));
  const arc = smoothstep(0.0, 0.42, ph).pow(1.6).mul(smoothstep(0.45, 0.415, ph));
  const rowOn = step(0.3, seed);
  const facing = abs(dot(normalView, positionViewDirection));
  mat.colorNode = mix(color(STEEL_RIM), color(FLARE_CORE), v.pow(2.0)).mul(2.2);
  mat.opacityNode = line.mul(arc).mul(rowOn).mul(facing.pow(0.6)).mul(smoothstep(0.02, 0.1, v)).mul(smoothstep(1.0, 0.88, v)).mul(gain);
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 48; i++) {
    const v = COLLAR + (1 - COLLAR) * (i / 48);
    pts.push(new THREE.Vector2(drillRadius(v, DRILL_R) * (1 + THREAD_AMP) * 1.05 + 0.02, v * DRILL_H));
  }
  const mesh = new THREE.Mesh(new THREE.LatheGeometry(pts, 72), mat); // parented to the drill root by the caller
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  return { mesh, gain, prog: phase };
}

/** Flat expanding ring (same look as fx.shockwave), prebuilt so the burst compiles nothing. */
function ringWave(fx: FxScope, col: string, radius: number, thickness: number, intensity: number): Prebuilt {
  const prog = uniform(0);
  const gain = uniform(0);
  const mat = additiveMat(fx);
  const r = length(uv().sub(0.5)).mul(2.0);
  const band = smoothstep(thickness, 0.0, abs(r.sub(prog)));
  const trail = smoothstep(prog.sub(0.4), prog, r).mul(step(r, prog)).mul(0.22);
  mat.colorNode = color(col).mul(intensity);
  mat.opacityNode = band.add(trail).mul(float(1).sub(prog).pow(1.3)).mul(step(r, 1.0)).mul(gain);
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat));
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  return { mesh, gain, prog };
}

/** Soft energy core for the burst (gain 0 = hidden). */
function energyCore(fx: FxScope): Prebuilt {
  const gain = uniform(0);
  const mat = additiveMat(fx);
  const facing = abs(dot(normalView, positionViewDirection));
  mat.colorNode = mix(color(EMERALD), color(GREEN_WHITE), facing.pow(2.0)).mul(3.4);
  mat.opacityNode = facing.pow(1.4).mul(gain);
  const mesh = fx.add(new THREE.Mesh(new THREE.SphereGeometry(0.6, 28, 18), mat));
  mesh.scale.setScalar(0.001);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  return { mesh, gain, prog: gain };
}

/**
 * One lens of Kamina's shades (sign 1 = right, −1 = left): the inner edge sits low by the bridge, the
 * top edge sweeps out and up into a sharp point, the lower edge curves back under it.
 */
function lensOutline(sign: 1 | -1): THREE.Vector2[] {
  const s = new THREE.Shape();
  s.moveTo(0.06 * sign, 0.05);
  s.quadraticCurveTo(0.32 * sign, 0.07, 0.58 * sign, 0.21);
  s.quadraticCurveTo(0.5 * sign, 0.02, 0.36 * sign, -0.1);
  s.quadraticCurveTo(0.16 * sign, -0.17, 0.08 * sign, -0.07);
  s.quadraticCurveTo(0.045 * sign, -0.01, 0.06 * sign, 0.05);
  const pts = s.getPoints(10);
  const a = pts[0];
  const b = pts[pts.length - 1];
  if (a && b && a.distanceTo(b) < 1e-6) pts.pop();
  return pts;
}

/** Polygon pushed outwards by `d` along its vertex normals (keeps the lens tip sharp). */
function offsetOutline(pts: readonly THREE.Vector2[], d: number): THREE.Vector2[] {
  const n = pts.length;
  let area = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % n]!;
    area += a.x * b.y - b.x * a.y;
  }
  const sgn = area > 0 ? 1 : -1; // CCW: the outward normal of edge direction (x, y) is (y, −x)
  return pts.map((p, i) => {
    const prev = pts[(i - 1 + n) % n]!;
    const next = pts[(i + 1) % n]!;
    const tx = next.x - prev.x;
    const ty = next.y - prev.y;
    const l = Math.hypot(tx, ty) || 1;
    return new THREE.Vector2(p.x + (ty / l) * d * sgn, p.y - (tx / l) * d * sgn);
  });
}

/**
 * Kamina's pointed shades (the Dai-Gurren crest): tinted lenses + a brighter frame and bridge. Both
 * meshes share one material; ShapeGeometry's uv is the shape coordinate, and the frame's uv.x is shifted
 * by +10 so the shader can tell it from the lenses. `glint` sweeps the kira bars (gain 0 = hidden).
 */
function kaminaShades(fx: FxScope): { root: THREE.Group; gain: FU; glint: FU } {
  const gain = uniform(0);
  const glint = uniform(-0.8);
  const mat = additiveMat(fx);
  const raw = uv();
  const isFrame = step(5.0, raw.x);
  const x = raw.x.sub(isFrame.mul(10.0));
  const y = raw.y;
  const grad = smoothstep(-0.16, 0.2, y);
  const lensCol = mix(color(RED), color(ORANGE), grad).mul(0.85);
  const frameCol = mix(color(DEEP_ORANGE), color(SPARK_HOT), grad).mul(1.9);
  // kira: two slanted white bars swept across both lenses
  const d = x.add(y.mul(0.9)).sub(glint);
  const bars = smoothstep(0.05, 0.0, abs(d)).add(smoothstep(0.022, 0.0, abs(d.sub(0.11))).mul(0.7));
  mat.colorNode = mix(lensCol, frameCol, isFrame).add(vec3(1, 1, 1).mul(bars.mul(2.6)));
  mat.opacityNode = mix(float(0.5), float(0.95), isFrame).add(bars.mul(0.5)).mul(gain).min(1.0);

  const lenses: THREE.Shape[] = [];
  const frames: THREE.Shape[] = [];
  for (const sign of [1, -1] as const) {
    const pts = lensOutline(sign);
    lenses.push(new THREE.Shape(pts));
    const frame = new THREE.Shape(offsetOutline(pts, 0.028));
    frame.holes.push(new THREE.Path(pts));
    frames.push(frame);
  }
  const bridge = new THREE.Shape();
  bridge.moveTo(-0.04, 0.03);
  bridge.quadraticCurveTo(0, 0.06, 0.04, 0.03);
  bridge.lineTo(0.04, 0.065);
  bridge.quadraticCurveTo(0, 0.095, -0.04, 0.065);
  bridge.lineTo(-0.04, 0.03);
  frames.push(bridge);
  const frameGeo = new THREE.ShapeGeometry(frames, 4);
  const fuv = frameGeo.getAttribute('uv');
  for (let i = 0; i < fuv.count; i++) fuv.setX(i, fuv.getX(i) + 10);

  const root = fx.add(new THREE.Group());
  for (const geo of [new THREE.ShapeGeometry(lenses, 4), frameGeo]) {
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 24;
    root.add(m);
  }
  return { root, gain, glint };
}

interface Galaxy {
  mesh: THREE.Mesh;
  gain: FU;
  /** Rotation phase (advanced per frame). */
  spin: FU;
  /** Core brightness. */
  core: FU;
  /** Radius of the hole the drill punches through the core (< 0 = intact). */
  hole: FU;
}

/**
 * The heavens of Tengen Toppa: a spiral galaxy (two logarithmic arms trailing a clockwise spin, a warm
 * core, star specks riding the rotation), punched open from the centre by `hole` (gain 0 = hidden).
 */
function spiralGalaxy(fx: FxScope, radius: number): Galaxy {
  const gain = uniform(0);
  const spin = uniform(0);
  const core = uniform(1);
  const hole = uniform(-0.3);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ang = atan(p.y, p.x);
  const arm = cos(ang.mul(2.0).sub(log(r.max(0.02)).mul(4.2)).add(spin)).mul(0.5).add(0.5);
  const disc = smoothstep(1.0, 0.2, r);
  const arms = arm.pow(5.0).mul(disc).mul(smoothstep(0.05, 0.28, r));
  const bulge = exp(r.mul(-9.0));
  // star specks, sampled in the galaxy's own (rotating) frame
  const a2 = ang.add(spin.mul(0.5));
  const q = vec2(cos(a2), sin(a2)).mul(r.mul(26.0));
  const cell = floor(q);
  const h = hash(cell.x.add(cell.y.mul(57.0)).add(300.0));
  const speck = smoothstep(0.3, 0.0, length(fract(q).sub(0.5)));
  const stars = step(0.88, h).mul(speck).mul(arm.mul(0.8).add(0.2)).mul(disc);
  const intact = smoothstep(hole, hole.add(0.14), r);
  const rim = smoothstep(0.07, 0.0, abs(r.sub(hole))).mul(step(0.0, hole)).mul(float(1).sub(hole).max(0.0));
  mat.colorNode = color(EMERALD)
    .mul(arms.mul(1.25).add(disc.pow(2.0).mul(0.12)))
    .add(color(GREEN_WHITE).mul(arms.pow(2.0).mul(0.7).add(stars.mul(1.6))))
    .add(color(FLARE_CORE).mul(bulge.mul(core).mul(1.5)))
    .mul(intact)
    .add(color(GREEN_WHITE).mul(rim.mul(2.2)));
  mat.opacityNode = gain.mul(step(r, 1.0));
  const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(radius * 2, radius * 2), mat));
  mesh.renderOrder = 21;
  mesh.frustumCulled = false;
  return { mesh, gain, spin, core, hole };
}

/* ── the cinematic ──────────────────────────────────────────────────────── */

const gigaDrill: CinematicDef = {
  id: 'giga-drill',
  title: 'GIGA TRIVELLA',
  subtitle: 'Simon — buca il cielo, poi il soffitto',
  owner: 'simon-the-digger',
  fn: (ctx, tl) => {
    const { fx, rest, character, slab } = ctx;
    const ped = ctx.pedestalTop.clone();
    const axisBase = new THREE.Vector3(AX, 0, AZ);
    const sigKey = character.vfx.sfxKey || 'mythic_drill';

    /* ── build everything up front (pipelines compile during the prelude) ── */

    // Core Drill (the necklace key) + its loop, like the bow of a key
    const coreRoot = fx.add(new THREE.Group());
    const coreSpinner = new THREE.Group();
    coreRoot.add(coreSpinner);
    const coreMat = drillMaterial(fx, { dark: BRONZE, lit: BRONZE_LIT, collar: BRASS, sheen: 0.45, crest: 0.5, keyTint: 0, rim: 0, fresnel: 0 });
    coreMat.charge.value = 0.8;
    const coreMesh = new THREE.Mesh(drillGeometry(CORE_R, CORE_H, 1.6, 14, 24), coreMat.mat);
    coreMesh.frustumCulled = false;
    coreSpinner.add(coreMesh);
    const loop = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.02, 8, 28), litMaterial(fx, BRONZE, BRONZE_LIT, 0.5));
    loop.position.y = -0.1; // beyond the collar (the root is flipped tip-down)
    loop.frustumCulled = false;
    coreSpinner.add(loop);
    coreRoot.rotation.x = Math.PI; // tip down, like a key
    coreRoot.position.set(AX, CORE_HOVER_Y, AZ + 0.05);
    coreRoot.scale.setScalar(0.001);

    // Giga Drill: parked under the disc (occluded), charge 0, halo 0
    const drillRoot = fx.add(new THREE.Group());
    const spinner = new THREE.Group();
    drillRoot.add(spinner);
    drillRoot.position.set(AX, DRILL_START_Y, AZ);
    const dm = drillMaterial(fx, { dark: STEEL_DARK, lit: STEEL_LIT, collar: COLLAR_STEEL, sheen: 0.26, crest: 0.3, keyTint: 0, rim: 1, fresnel: 0.14 });
    const body = new THREE.Mesh(drillGeometry(DRILL_R, DRILL_H, TWIST, 36, 96), dm.mat);
    body.frustumCulled = false;
    spinner.add(body);
    const shell = fx.glowMaterial({ color: EMERALD, intensity: 1.1, opacity: 0, fresnelPower: 3.4, side: THREE.FrontSide });
    const shellH = DRILL_H * (1 - COLLAR);
    const shellGeo = new THREE.ConeGeometry(DRILL_R * 1.2, shellH, 48, 1, true);
    shellGeo.translate(0, DRILL_H * COLLAR + shellH / 2, 0);
    const shellMesh = new THREE.Mesh(shellGeo, shell.material);
    shellMesh.frustumCulled = false;
    shellMesh.renderOrder = 23;
    spinner.add(shellMesh);
    const streaks = spinStreaks(fx);
    drillRoot.add(streaks.mesh);

    // helix streaks: beat 1 (rising onto the Core Drill) and the final coil around the slab
    const helixHead = uniform(-0.05);
    const coilHead = uniform(-0.05);
    const HELIX_DUR = 0.33;
    const HELIX_TOP = CORE_HOVER_Y - 0.36;
    const helixRad = (t: number) => 1.05 * Math.pow(1 - t, 1.25) + CORE_R * 1.3 * t;
    const helixCurves: Helix[] = [];
    for (const phase of [0, Math.PI]) {
      const curve = new Helix(phase, 1.85, PED_Y + 0.04, HELIX_TOP, helixRad);
      helixCurves.push(curve);
      helixStreak(fx, axisBase, curve, 0.017, helixHead, 0.42, 3);
    }
    const coilRad = (t: number) => 0.98 - t * 0.28;
    for (const phase of [Math.PI * 0.5, Math.PI * 1.5]) helixStreak(fx, axisBase, new Helix(phase, 1.7, 0.45, 2.75, coilRad), 0.014, coilHead, 0.5, 2.8);

    const wave = spiralWave(fx, 4.0, 3.2);
    const flare = anamorphicFlare(fx, 4.6, 3.4);
    const bore = boreRing(fx);
    const ball = energyCore(fx);
    const tipRing = ringWave(fx, EMERALD, 3.0, 0.05, 3);
    const groundRing = ringWave(fx, ORANGE, 3.0, 0.08, 3);

    // the travertine chunk that falls from the pierced ceiling (parked tiny, out of frame)
    const pebbleMat = litMaterial(fx, '#7E776A', '#EFE8DA', 0.15);
    const pebble = fx.add(new THREE.Mesh(new THREE.IcosahedronGeometry(0.095, 0), pebbleMat));
    pebble.frustumCulled = false;
    const PEBBLE_X = 0.16;
    const topY = rest.position.y + 0.8 * Math.cos(rest.rotation.x);
    const topZ = rest.position.z + 0.8 * Math.sin(rest.rotation.x);
    pebble.position.set(PEBBLE_X, 4.3, topZ);
    pebble.scale.setScalar(0.001);

    // Kamina's shades: his spirit over the key (fades in from slightly above, a touch small)
    const shades = kaminaShades(fx);
    shades.root.position.set(AX, SHADES_Y + 0.08, SHADES_Z);
    shades.root.rotation.x = 0.1; // faces the camera, which looks up at it from below
    shades.root.scale.setScalar(SHADES_S * 0.82);

    // the heavens the drill will pierce: tilted, rolled, parked invisible (gain 0)
    const galaxy = spiralGalaxy(fx, GALAXY_R);
    galaxy.mesh.position.set(...GALAXY_POS);
    galaxy.mesh.rotation.set(-0.55, 0, 0.3, 'ZXY'); // tilt the disc, then roll it in screen space
    galaxy.mesh.scale.setScalar(0.7);

    /* ── per-frame: spin + energy flow + bore ring + light tracking (allocation-free) ── */
    const spin = { v: 0 };
    const flowRate = { v: 0 };
    const galSpin = { v: 0.8 };
    let tipLight: THREE.PointLight | null = null;
    let boreLive = false;
    let lastT = -1;
    fx.onUpdate((dt, t) => {
      // the drill keeps screaming through hit-stops: spin on real time
      const real = lastT >= 0 && t > lastT ? Math.min(0.05, t - lastT) : dt;
      lastT = t;
      spinner.rotation.y += real * spin.v;
      dm.flow.value += real * flowRate.v;
      streaks.prog.value += (real * spin.v) / (Math.PI * 2);
      coreMat.flow.value += dt * 3;
      galaxy.spin.value += real * galSpin.v;
      if (tipLight) tipLight.position.set(AX, drillRoot.position.y + DRILL_H * 0.8, AZ + 0.6);
      if (boreLive) {
        const vHole = (PED_Y - drillRoot.position.y) / DRILL_H;
        const r = vHole > 0 && vHole < 1 ? drillRadius(vHole, DRILL_R) * 1.12 : 0;
        bore.mesh.scale.setScalar(Math.max(0.001, r / BORE_INNER));
      }
    });

    /* ═════ BEAT 1 — the Core Drill & the emerald helix ═════ */
    tl.call(() => void fx.cameraTo(KEYCAM, { duration: 0.5, ease: 'power2.out' }), [], 0);
    tl.to(coreRoot.scale, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'back.out(2.4)' }, 0);
    // a few decelerating turns that land with the loop facing the camera
    tl.fromTo(coreSpinner.rotation, { y: -Math.PI * 5 }, { y: 0, duration: T_KEY, ease: 'power1.out', immediateRender: false }, 0);
    tl.call(() => {
      fx.burst({
        count: 18,
        at: [AX, CORE_HOVER_Y - CORE_H * 0.5, AZ + 0.05],
        ring: { radius: 0.12, axis: 'z' },
        velocity: { radial: [1.2, 2.2] },
        life: [0.18, 0.3],
        size: [0.025, 0.045],
        color: [EMERALD_HOT, BRONZE_LIT],
        drag: 3,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      fx.pedestalGlow(EMERALD, 2.2, 0.3);
      // sparkles shed behind the running heads
      for (const curve of helixCurves) {
        for (let i = 0; i < 26; i++) {
          const s = i / 25;
          const p = curve.getPoint(s).add(axisBase);
          fx.burst({
            count: 2,
            at: p,
            spread: 0.04,
            velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.05, 0.3] },
            life: [0.25, 0.45],
            size: [0.025, 0.05],
            endScale: 0.3,
            color: [EMERALD, EMERALD_HOT],
            shape: 'dot',
            intensity: 3,
            delay: HELIX_DUR * Math.sqrt(s / 1.45),
          });
        }
      }
    }, [], 0);
    tl.fromTo(helixHead, { value: 0 }, { value: 1.45, duration: HELIX_DUR, ease: 'power2.in', immediateRender: false }, 0);

    /* ═════ Kamina's shades: watch, glint, pour into the key ═════ */
    tl.to(shades.gain, { value: 1, duration: 0.12, ease: 'power2.out' }, 0.02);
    tl.to(shades.root.scale, { x: SHADES_S, y: SHADES_S, z: SHADES_S, duration: 0.2, ease: 'back.out(2)' }, 0.02);
    tl.to(shades.root.position, { y: SHADES_Y, duration: 0.24, ease: 'power2.out' }, 0.02);
    // kira!
    tl.fromTo(shades.glint, { value: -0.8 }, { value: 1.0, duration: 0.15, ease: 'power1.inOut', immediateRender: false }, T_GLINT);
    tl.call(() => {
      fx.sfx('rarity_rare', { volume: 0.3, rate: 1.5 });
      fx.burst({
        count: 1,
        at: [AX + 0.56 * SHADES_S, SHADES_Y + 0.2 * SHADES_S, SHADES_Z + 0.04],
        life: 0.24,
        size: 0.26,
        endScale: 0.3,
        color: FLARE_CORE,
        shape: 'star',
        intensity: 3,
      });
    }, [], T_GLINT + 0.1);
    // Kamina's will pours into the Core Drill: the shades collapse in a red streak onto its loop
    tl.call(() => {
      fx.burst({
        count: 16,
        at: [AX, SHADES_Y - 0.02, SHADES_Z + 0.04],
        spread: [0.2, 0.04, 0.02],
        velocity: { dir: [0, -1, 0], cone: 0.22, speed: [2.5, 4] },
        life: [0.12, 0.2],
        size: [0.025, 0.045],
        color: [RED, DEEP_ORANGE, ORANGE],
        drag: 1,
        shape: 'spark',
        stretch: 0.06,
        intensity: 2.6,
      });
    }, [], 0.33);
    tl.to(shades.root.position, { y: PED_Y + CORE_H - 0.02, z: AZ + 0.05, duration: T_TURN - 0.32, ease: 'power3.in' }, 0.32);
    tl.to(shades.root.scale, { x: 0.04, y: 0.04, z: 0.04, duration: T_TURN - 0.32, ease: 'power3.in' }, 0.32);
    tl.to(shades.gain, { value: 0, duration: 0.05, ease: 'power1.in' }, T_TURN - 0.04);
    tl.set(shades.root, { visible: false }, T_TURN + 0.02);
    // the coil closes on the key: spiral power charges it
    tl.call(() => {
      fx.burst({
        count: 26,
        at: [AX, HELIX_TOP, AZ + 0.05],
        ring: { radius: CORE_R * 1.3 },
        velocity: { radial: [0.8, 1.8], swirl: [2, 4], dir: [0, 1, 0], speed: [0.2, 0.6] },
        life: [0.2, 0.35],
        size: [0.03, 0.05],
        color: [EMERALD, EMERALD_HOT, GREEN_WHITE],
        drag: 2.5,
        shape: 'spark',
        stretch: 0.05,
        intensity: 3.2,
      });
    }, [], T_CHARGE);
    tl.fromTo(coreMat.charge, { value: 0.8 }, { value: 2.6, duration: 0.05, ease: 'power2.out', immediateRender: false }, T_CHARGE);
    tl.to(coreMat.charge, { value: 1.2, duration: 0.1, ease: 'power2.out' }, T_CHARGE + 0.05);
    // hover, then the Core Drill plunges tip first
    tl.to(coreRoot.position, { y: CORE_HOVER_Y - 0.07, duration: T_CHARGE, ease: 'sine.inOut' }, 0);
    tl.to(coreRoot.position, { y: PED_Y + CORE_H + 0.002, duration: T_KEY - T_CHARGE, ease: 'power3.in' }, T_CHARGE);

    /* ═════ the key: insert + turn ═════ */
    tl.to(coreRoot.position, { y: PED_Y + CORE_H - 0.12, duration: 0.04, ease: 'power2.out' }, T_KEY);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.85, rate: 1.1 });
      fx.shockwave(ped.clone().setY(PED_Y + 0.012), { color: EMERALD, radius: 1.5, duration: 0.35, facing: 'y', intensity: 3, thickness: 0.05 });
      fx.light([AX, 0.6, AZ + 0.5], { color: EMERALD, intensity: 12, duration: 0.32 });
      fx.burst({
        count: 24,
        at: [AX, PED_Y + 0.02, AZ],
        spread: 0.04,
        velocity: { dir: [0, 1, 0], cone: 1.3, speed: [1.2, 3] },
        life: [0.15, 0.3],
        size: [0.025, 0.045],
        color: [SPARK_HOT, EMERALD_HOT],
        gravity: 6,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 3,
      });
    }, [], T_KEY);
    tl.to(coreSpinner.rotation, { y: Math.PI / 2, duration: 0.13, ease: 'back.out(2.6)' }, T_KEY + 0.03);
    tl.call(() => {
      fx.hitStop(0.06, 0.05);
      fx.pedestalGlow(EMERALD, 4.5, 0.08);
      fx.pedestalKick(24, 1.1);
      fx.key({ color: KEY_SPIRAL, intensity: 0.9, angle: 0.24, duration: 0.18 });
      fx.crack(ped.clone().setY(PED_Y + 0.008), { color: '#4DFF9A', radius: 1.1, duration: 1.3, scale: 3.4, intensity: 3.2 });
      fx.shake(0.12);
      fx.burst({
        count: 12,
        at: [AX, PED_Y + CORE_H - 0.05, AZ + 0.06],
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: 1.4, speed: [0.8, 2] },
        life: [0.12, 0.24],
        size: [0.02, 0.035],
        color: [SPARK_HOT, BRONZE_LIT],
        gravity: 5,
        shape: 'spark',
        stretch: 0.04,
        hot: 1,
        intensity: 3,
      });
    }, [], T_TURN);
    // …and the Core Drill flares with it
    tl.to(coreMat.charge, { value: 3.4, duration: 0.03, ease: 'power2.out' }, T_TURN);
    tl.to(coreMat.charge, { value: 1.6, duration: 0.14, ease: 'power2.in' }, T_TURN + 0.03);
    // the key sinks into the lock
    tl.to(coreRoot.position, { y: PED_Y - 0.08, duration: 0.09, ease: 'power3.in' }, T_KEY + 0.16);
    tl.set(coreRoot, { visible: false }, T_KEY + 0.25);

    /* ═════ BEAT 2 — GIGA DRILL erupts and grinds upward ═════ */
    const RISE = T_PEAK - T_ERUPT;
    tl.fromTo(drillRoot.position, { y: DRILL_START_Y }, { y: DRILL_ERUPT_Y, duration: T_ERUPT_END - T_ERUPT, ease: 'power3.out', immediateRender: false }, T_ERUPT);
    tl.to(drillRoot.position, { y: DRILL_END_Y, duration: T_PEAK - T_ERUPT_END, ease: 'power1.in' }, T_ERUPT_END);
    tl.fromTo(spin, { v: 26 }, { v: 13, duration: T_ERUPT_END - T_ERUPT, ease: 'power2.out', immediateRender: false }, T_ERUPT);
    tl.to(spin, { v: 27, duration: T_PEAK - T_ERUPT_END, ease: 'power1.in' }, T_ERUPT_END);
    tl.fromTo(flowRate, { v: 2.5 }, { v: 7, duration: RISE, ease: 'power1.in', immediateRender: false }, T_ERUPT);
    tl.fromTo(dm.charge, { value: 0.6 }, { value: 1.25, duration: RISE, ease: 'power1.in', immediateRender: false }, T_ERUPT);
    tl.fromTo(dm.heat, { value: 0.1 }, { value: 1.25, duration: RISE, ease: 'power1.in', immediateRender: false }, T_ERUPT);
    tl.fromTo(dm.under, { value: 0 }, { value: 1, duration: 0.06, ease: 'power2.out', immediateRender: false }, T_ERUPT);
    tl.to(dm.under, { value: 0.35, duration: 0.4, ease: 'power1.in' }, T_PEAK - 0.4);
    tl.fromTo(bore.gain, { value: 0 }, { value: 1, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_ERUPT);
    tl.to(shell.opacity, { value: 0.14, duration: 0.5, ease: 'power2.out' }, T_ERUPT);
    tl.fromTo(streaks.gain, { value: 0.4 }, { value: 1.1, duration: RISE, ease: 'power1.in', immediateRender: false }, T_ERUPT);

    const drillVoices: Voice[] = [];
    const drillSfx = (o: { volume: number; rate: number; offset?: number }) => {
      const v = fx.sfx(sigKey, o);
      if (v) drillVoices.push(v);
    };

    tl.call(() => {
      boreLive = true;
      drillSfx({ volume: 1, rate: 0.92 });
      void fx.cameraTo(LOW, { duration: 1.15, ease: 'power2.inOut' });
      fx.key({ color: KEY_SPIRAL, intensity: 1.1, angle: 0.22, duration: 0.25 });
      fx.post('saturation', 1.08, 0.3);
      fx.post('chroma', 0.003, 0.12);
      fx.shake(0.32);
      fx.fov(5);
      // warm under-light from the red-hot bore: instant, so it owns its pool slot
      fx.light([AX, 0.9, AZ + 1.25], { color: ORANGE, intensity: 7, duration: 1.12, ease: 'power1.in' });
      fx.shockwave(ped.clone().setY(PED_Y + 0.015), { color: ORANGE, radius: 2.2, duration: 0.4, facing: 'y', intensity: 2.4, thickness: 0.06 });
      fx.burst({
        count: 44,
        at: [AX, PED_Y + 0.05, AZ],
        ring: { radius: [0.2, 0.55] },
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [2, 5.5], radial: [1, 3], swirl: [1.5, 4] },
        life: [0.35, 0.7],
        size: [0.04, 0.1],
        color: [TRAVERTINE, BASALT, '#8E8576'],
        gravity: 9,
        drag: 0.8,
        shape: 'shard',
        spin: [-10, 10],
        blend: 'alpha',
        intensity: 1,
      });
      fx.burst({
        count: 90,
        at: [AX, PED_Y + 0.05, AZ],
        ring: { radius: 0.3 },
        velocity: { dir: [0, 1, 0], cone: 0.75, speed: [3.5, 8], radial: [2, 5], swirl: [2.5, 6] },
        life: [0.3, 0.65],
        size: [0.03, 0.06],
        color: SPARK_COLS,
        gravity: 8,
        drag: 0.8,
        shape: 'spark',
        stretch: 0.2,
        hot: 0.12,
        intensity: 2.1,
      });
    }, [], T_ERUPT);
    tl.call(() => fx.pedestalGlow(EMERALD, 1.4, 0.45), [], T_ERUPT + 0.22);
    // the emerald tip light joins a beat later (never competes with the bore light for a slot)
    tl.call(() => {
      tipLight = fx.light([AX, 1.2, AZ + 0.6], { color: EMERALD, intensity: 8, attack: 0.9, duration: 0.5 });
    }, [], T_ERUPT + 0.05);
    // the whine climbs: same drill, higher RPM (re-triggers skip the clip's attack)
    tl.call(() => drillSfx({ volume: 0.7, rate: 1.12, offset: 0.28 }), [], 0.96);
    tl.call(() => drillSfx({ volume: 0.62, rate: 1.32, offset: 0.3 }), [], 1.3);

    // grinding: bore-hole sparks, flute flings, tip spray, rising shake
    const flingAt = new THREE.Vector3();
    const flingDir = new THREE.Vector3();
    const GRIND_STEP = 0.05;
    for (let t = T_ERUPT + 0.04; t < T_PEAK; t += GRIND_STEP) {
      const k = (t - T_ERUPT) / RISE;
      tl.call(() => {
        const baseY = drillRoot.position.y;
        // bore hole: where the cone crosses the disc
        const vHole = (PED_Y - baseY) / DRILL_H;
        if (vHole > 0 && vHole < 1) {
          const rHole = drillRadius(vHole, DRILL_R) * 1.15;
          fx.burst({
            count: 30 + Math.round(k * 30),
            at: [AX, PED_Y + 0.03, AZ],
            ring: { radius: rHole },
            velocity: { dir: [0, 1, 0], cone: 0.65, speed: [3.5, 8], radial: [2, 5.5], swirl: [3, 7] },
            life: [0.3, 0.6],
            size: [0.028, 0.055],
            color: SPARK_COLS,
            gravity: 9,
            drag: 0.7,
            shape: 'spark',
            stretch: 0.2,
            hot: 0.12,
            intensity: 2.1,
          });
        }
        // emerald streaks peel off the cutting edges, tangent to the spin, on the camera side
        for (let h = 0; h < 2; h++) {
          const v = 0.16 + Math.random() * 0.66;
          const y = baseY + v * DRILL_H;
          if (y < PED_Y + 0.15) continue;
          const r = drillRadius(v, DRILL_R) * (1 + THREAD_AMP);
          for (let f = 0; f < FLUTES; f++) {
            const a = ((f + 1 - v * TWIST) / FLUTES) * Math.PI * 2 + spinner.rotation.y;
            const cx = Math.cos(a);
            const sz = -Math.sin(a);
            if (sz < -0.2) continue; // edge on the far side of the drill
            flingAt.set(AX + cx * r, y, AZ + sz * r);
            // spin tangent (+angle) is (−sin a, −cos a) in xz; add some outward and upward throw
            flingDir.set(-Math.sin(a) + cx * 0.55, 0.3, -Math.cos(a) + sz * 0.55).normalize();
            fx.burst({
              count: 3 + Math.round(k * 3),
              at: flingAt,
              spread: 0.03,
              velocity: { dir: flingDir, cone: 0.2, speed: [2.5, 5.5] },
              life: [0.22, 0.42],
              size: [0.035, 0.07],
              color: [EMERALD, EMERALD_HOT, GREEN_WHITE],
              gravity: 2,
              drag: 2.4,
              shape: 'spark',
              stretch: 0.09,
              intensity: 3.2,
            });
          }
        }
        // the tip cuts through the light: a spinning spray of hot sparks
        fx.burst({
          count: 8 + Math.round(k * 14),
          at: [AX, baseY + DRILL_H - 0.3, AZ],
          ring: { radius: 0.09 },
          spread: [0.02, 0.2, 0.02],
          velocity: { dir: [0, 1, 0], cone: 1.0, speed: [2.5, 6.5], radial: [1.5, 4], swirl: [3, 7] },
          life: [0.25, 0.5],
          size: [0.028, 0.05],
          color: SPARK_COLS,
          gravity: 6,
          drag: 0.9,
          shape: 'spark',
          stretch: 0.2,
          hot: 0.12,
          intensity: 2.1,
        });
        fx.shake(0.012 + k * 0.05);
      }, [], t);
    }
    // stone grit from the bore
    for (let t = T_ERUPT + 0.14; t < T_PEAK - 0.2; t += 0.15) {
      tl.call(() => {
        fx.burst({
          count: 8,
          at: [AX, PED_Y + 0.05, AZ],
          ring: { radius: [0.3, 0.65] },
          velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1.5, 3.5], radial: [0.8, 2] },
          life: [0.4, 0.7],
          size: [0.03, 0.065],
          color: [TRAVERTINE, BASALT],
          gravity: 9,
          shape: 'shard',
          spin: [-12, 12],
          blend: 'alpha',
          intensity: 1,
        });
      }, [], t);
    }
    // the shaft of light tightens around the bore
    tl.call(() => fx.key({ color: KEY_SPIRAL, intensity: 1.35, angle: 0.19, duration: 0.45 }), [], 1.1);

    /* ═════ the heavens: a spiral galaxy turns above the apex as the camera tilts up ═════ */
    tl.to(galaxy.gain, { value: 1, duration: 0.42, ease: 'power1.in' }, T_HEAVENS);
    tl.to(galaxy.mesh.scale, { x: 1, y: 1, z: 1, duration: 0.6, ease: 'power2.out' }, T_HEAVENS);
    // it winds up and its core heats as the drill closes in
    tl.fromTo(galSpin, { v: 0.8 }, { v: 5.5, duration: T_PEAK - T_HEAVENS, ease: 'power2.in', immediateRender: false }, T_HEAVENS);
    tl.to(galaxy.core, { value: 2.2, duration: 0.3, ease: 'power1.in' }, T_PEAK - 0.3);
    tl.to(galaxy.core, { value: 3.4, duration: 0.03, ease: 'power2.out' }, T_PEAK);

    /* ═════ the peak: anamorphic glint, the room inhales, hit-stop ═════ */
    // the tip breaks through just before the hold, so the frozen frame shows an open umbrella of streaks
    tl.call(() => {
      fx.burst({
        count: 70,
        at: [AX, drillRoot.position.y + DRILL_H - 0.06, AZ],
        ring: { radius: 0.05 },
        velocity: { dir: [0, 1, 0], cone: 1.15, speed: [3.5, 7.5], swirl: [1.5, 3.5] },
        life: [0.3, 0.55],
        size: [0.026, 0.045],
        color: SPARK_COLS,
        gravity: 14,
        drag: 0.5,
        shape: 'spark',
        stretch: 0.2,
        hot: 0.15,
        intensity: 2.1,
      });
    }, [], T_PEAK - 0.1);
    tl.call(() => {
      tipLight = null;
      // real-time glint (not slowed by the hit-stop that follows)
      flare.mesh.position.set(AX, TIP_END_Y - 0.02, AZ + 0.3);
      flare.mesh.quaternion.copy(fx.camera.quaternion);
      flare.mesh.scale.set(0.3, 1, 1);
      const g = fx.timeline();
      g.to(flare.gain, { value: 1, duration: 0.04, ease: 'power2.out' }, 0);
      g.to(flare.mesh.scale, { x: 1.15, duration: 0.3, ease: 'power3.out' }, 0);
      g.to(flare.gain, { value: 0, duration: 0.2, ease: 'power2.in' }, 0.12);
      fx.post('exposure', 0.82, 0.06);
    }, [], T_PEAK);
    tl.call(() => fx.hitStop(0.08, 0.06), [], T_PEAK + 0.03);

    /* ═════ BEAT 3 — burst at the top ═════ */
    tl.call(() => {
      const tip = new THREE.Vector3(AX, TIP_END_Y - 0.15, AZ);
      for (const v of drillVoices) v.stop(0.06);
      drillVoices.length = 0;
      boreLive = false;
      fx.remove(drillRoot);
      spin.v = 0;
      fx.tween(bore.gain, { value: 0, duration: 0.6, ease: 'power2.out' });
      fx.sfx('mythic_explosion', { volume: 0.85 });
      fx.flash(GREEN_WHITE, 0.7, 0.11);
      fx.post('exposure', 1, 0.15);
      fx.post('chroma', 0.006, 0.05);
      fx.post('saturation', 1.12, 0.2);
      fx.ambience(0.3, 0.4);
      fx.haze(EMERALD, 0.5, 0.8);
      fx.key({ color: GREEN_WHITE, intensity: 1.3, angle: 0.32, duration: 0.2 });
      fx.shake(0.6);
      fx.fov(9);
      void fx.cameraTo(BLAST, { duration: 0.3, ease: 'power3.out' });
      // behind/above the slab's arrival point: lights the room, never glares on the glass
      fx.light([AX, 3.1, AZ - 0.6], { color: EMERALD_HOT, intensity: 36, duration: 0.45, distance: 12 });
      // energy core
      ball.mesh.position.copy(tip);
      ball.mesh.scale.setScalar(0.3);
      ball.gain.value = 1;
      fx.tween(ball.mesh.scale, { x: 1.1, y: 1.1, z: 1.1, duration: 0.26, ease: 'power2.out' });
      fx.tween(ball.gain, { value: 0, duration: 0.26, ease: 'power2.in', onComplete: () => fx.remove(ball.mesh) });
      // spiral-armed shockwave
      wave.mesh.position.copy(tip);
      wave.mesh.quaternion.copy(fx.camera.quaternion);
      wave.gain.value = 1;
      fx.tween(wave.prog, { value: 1, duration: 0.45, ease: 'power2.out', onComplete: () => fx.remove(wave.mesh) });
      tipRing.mesh.position.copy(tip);
      groundRing.mesh.position.set(AX, PED_Y + 0.02, AZ);
      tipRing.gain.value = 1;
      groundRing.gain.value = 1;
      fx.tween(tipRing.prog, { value: 1, duration: 0.5, ease: 'power2.out', onComplete: () => fx.remove(tipRing.mesh) });
      fx.tween(groundRing.prog, { value: 1, duration: 0.55, ease: 'power2.out', onComplete: () => fx.remove(groundRing.mesh) });
      // the heavens are pierced: the galaxy is punched open from its core and blown apart
      galSpin.v = 9;
      fx.tween(galaxy.hole, { value: 1.15, duration: 0.42, ease: 'power2.out' });
      fx.tween(galaxy.mesh.scale, { x: 1.4, y: 1.4, z: 1.4, duration: 0.45, ease: 'power2.out' });
      fx.tween(galaxy.gain, { value: 0, duration: 0.45, ease: 'power1.in', onComplete: () => fx.remove(galaxy.mesh) });
      fx.burst({
        count: 26,
        at: GALAXY_POS,
        spread: [1.1, 0.45, 0.3],
        velocity: { radial: [0.6, 1.8], swirl: [1, 2.5] },
        life: [0.3, 0.5],
        size: [0.05, 0.1],
        endScale: 0.2,
        color: [GREEN_WHITE, FLARE_CORE, EMERALD_HOT],
        drag: 1.5,
        shape: 'star',
        intensity: 2.6,
      });
      // tip blast: emerald sparks thrown on a spiral, red-orange hot sparks
      fx.burst({
        count: 150,
        at: tip,
        spread: 0.2,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [4, 11], swirl: [2, 6] },
        life: [0.3, 0.7],
        size: [0.035, 0.08],
        color: [EMERALD, EMERALD_HOT, GREEN_WHITE],
        gravity: 4,
        drag: 2.4,
        shape: 'spark',
        stretch: 0.08,
        hot: 0.6,
        intensity: 3.4,
      });
      fx.burst({
        count: 110,
        at: tip,
        spread: 0.25,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [3, 9] },
        life: [0.35, 0.8],
        size: [0.03, 0.06],
        color: SPARK_COLS,
        gravity: 8,
        drag: 1.2,
        shape: 'spark',
        stretch: 0.14,
        hot: 0.5,
        intensity: 2.1,
      });
      fx.burst({ count: 8, at: tip, spread: 0.9, life: [0.2, 0.35], size: [0.18, 0.34], endScale: 1.6, color: [EMERALD_HOT, GREEN_WHITE], shape: 'dot', intensity: 2.2 });
      // the drill body shatters into steel shards along its height
      for (let i = 0; i < 4; i++) {
        const v = 0.15 + i * 0.22;
        const at = new THREE.Vector3(AX, DRILL_END_Y + v * DRILL_H, AZ);
        const r = drillRadius(v, DRILL_R);
        fx.burst({
          count: 16,
          at,
          ring: { radius: [r * 0.5, r] },
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [1, 3], radial: [2.5, 6], swirl: [1, 3] },
          life: [0.5, 0.9],
          size: [0.06, 0.15],
          color: ['#6E7775', '#3F4645', '#A9B3B0'],
          gravity: 9,
          drag: 0.9,
          shape: 'shard',
          spin: [-14, 14],
          blend: 'alpha',
          intensity: 1,
        });
        fx.burst({
          count: 10,
          at,
          ring: { radius: [r * 0.5, r] },
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [1, 3], radial: [2, 5] },
          life: [0.3, 0.6],
          size: [0.04, 0.08],
          color: [EMERALD, EMERALD_HOT, ORANGE],
          gravity: 6,
          drag: 1.4,
          shape: 'shard',
          spin: [-14, 14],
          intensity: 2.6,
        });
      }
      // the whole table jumps
      for (const ts of ctx.tableSlabs)
        fx.jolt(ts.group, { height: 0.2, tilt: 0.12, duration: 0.6, delay: 0.03 + Math.abs(ts.group.position.x) * 0.012 });
    }, [], T_BURST);

    // the slab rides the updraft up out of the blast, spinning down like a drill bit.
    // It is switched on at t=0 but parked at scale 0.001 inside the pedestal body (invisible, yet in the
    // view and shadow frusta), so its glass, portrait and shadow pipelines compile at the start of the
    // cinematic instead of on the burst frame.
    tl.set(slab.group.position, { y: PED_Y - 0.18 }, 0);
    tl.set(slab.group.scale, { x: 0.001, y: 0.001, z: 0.001 }, 0);
    reveal(ctx, tl, 0);
    enterFrom(ctx, tl, T_BURST, {
      offset: [0, -0.95, 0.1],
      rot: [0.2, -Math.PI * 2, 0],
      scale: 0.5,
      duration: 0.6,
      ease: 'back.out(1.6)',
      rotEase: 'expo.out',
    });
    // last emerald coil around the rising slab + embers
    tl.call(() => {
      fx.burst({
        count: 26,
        at: [AX, 1.3, AZ],
        spread: [1.8, 1.0, 0.8],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.2, 0.7] },
        life: [0.55, 0.85],
        size: [0.02, 0.04],
        color: [EMERALD, ORANGE, SPARK_HOT],
        gravity: -0.6,
        drag: 0.8,
        shape: 'ember',
        intensity: 2.6,
      });
    }, [], T_BURST + 0.04);
    tl.fromTo(coilHead, { value: 0 }, { value: 1.5, duration: 0.42, ease: 'power2.out', immediateRender: false }, T_BURST + 0.04);
    tl.call(() => fx.post('chroma', 0, 0.3), [], T_BURST + 0.2);
    tl.call(() => void fx.cameraTo(CRANE, { duration: 0.55, ease: 'power2.out' }), [], T_BURST + 0.18);
    tl.call(() => fx.key({ color: KEY_WARM, intensity: 0.75, angle: 0.3, duration: 0.5 }), [], T_BURST + 0.36);
    // glass glint once the crane move has mostly landed (keeps the portrait readable mid-move)
    tl.call(() => {
      slab.sweep(0.5, 1.2);
      slab.pulse(2.4, 0.6);
    }, [], T_BURST + 0.56);

    /* ═════ coda — "…poi il soffitto" ═════ */
    // ceiling crumbs (left / right of the slab, never across the portrait)
    tl.call(() => {
      for (const sx of [-1.75, 1.75])
        fx.burst({
          count: 9,
          at: [AX + sx, 4.0, AZ - 0.5],
          spread: [0.7, 0.2, 0.6],
          velocity: { dir: [0, -1, 0], cone: 0.2, speed: [0.5, 1.5] },
          life: [0.7, 0.9],
          size: [0.03, 0.07],
          endScale: 1,
          color: [TRAVERTINE, '#A9A193', '#8A8377'],
          gravity: 9,
          shape: 'shard',
          spin: [-8, 8],
          blend: 'alpha',
          intensity: 1,
        });
    }, [], T_BURST + 0.1);
    // one chunk drops dead centre and bonks the slab
    tl.set(pebble.scale, { x: 1.05, y: 0.82, z: 1.1 }, T_BURST + 0.02);
    tl.fromTo(
      pebble.position,
      { x: PEBBLE_X, y: 4.3, z: topZ },
      { x: PEBBLE_X, y: topY + 0.075, z: topZ, duration: T_BONK - T_BURST - 0.02, ease: 'power2.in', immediateRender: false },
      T_BURST + 0.02,
    );
    tl.fromTo(pebble.rotation, { x: 0, z: 0 }, { x: 5, z: 3, duration: T_BONK - T_BURST, ease: 'none', immediateRender: false }, T_BURST);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.9, rate: 1.35 });
      const hit: [number, number, number] = [PEBBLE_X, topY + 0.02, topZ + 0.03];
      // tiny bright contact spark…
      fx.burst({ count: 1, at: hit, life: 0.1, size: 0.22, endScale: 1.4, color: FLARE_CORE, shape: 'dot', intensity: 2.6 });
      fx.burst({
        count: 10,
        at: hit,
        spread: 0.02,
        velocity: { dir: [0, 1, 0], cone: 1.3, speed: [1.2, 2.6] },
        life: [0.12, 0.24],
        size: [0.025, 0.04],
        color: [SPARK_HOT, FLARE_CORE],
        gravity: 7,
        drag: 2,
        shape: 'spark',
        stretch: 0.05,
        hot: 1,
        intensity: 3,
      });
      // …and a small puff of travertine dust that lifts up and back, off the nameplate
      fx.burst({
        count: 8,
        at: hit,
        spread: 0.03,
        velocity: { dir: [0, 0.857, -0.514], cone: 0.7, speed: [0.4, 0.9] },
        life: [0.28, 0.42],
        size: [0.05, 0.09],
        endScale: 1.8,
        color: [TRAVERTINE, '#B5AD9E'],
        gravity: -0.6,
        drag: 2.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.7,
      });
      // hop off the slab and drop BEHIND it (inside its silhouette): the slab hides it, nothing pops
      const hop = fx.timeline();
      hop.to(pebble.position, { x: PEBBLE_X + 0.16, z: topZ - 0.45, duration: 0.28, ease: 'none' }, 0);
      hop.to(pebble.position, { y: topY + 0.2, duration: 0.1, ease: 'power2.out' }, 0);
      hop.to(pebble.position, { y: topY - 0.7, duration: 0.18, ease: 'power2.in' }, 0.1);
      hop.to(pebble.rotation, { x: '+=4', z: '-=3', duration: 0.28, ease: 'none' }, 0);
      hop.set(pebble, { visible: false }, 0.28);
    }, [], T_BONK);
    rattle(ctx, tl, T_BONK, 0.012, 0.12, 4);
    squash(ctx, tl, T_BONK, 0.045, 0.2);
    settle(ctx, tl, T_BONK + 0.2, 0.13);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default gigaDrill;
