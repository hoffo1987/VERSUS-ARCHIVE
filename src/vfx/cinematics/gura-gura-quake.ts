import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  atan,
  clamp,
  cos,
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
  mod,
  smoothstep,
  step,
  texture,
  attribute,
  instanceIndex,
  instancedBufferAttribute,
  vertexStage,
  normalView,
  positionViewDirection,
  positionGeometry,
  positionWorld,
  mx_noise_float,
  mx_worley_noise_vec2,
  sin,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { TABLE } from '../../engine/layout';
import { reveal, enterFrom, settle, squash, rattle, mixHex } from '../choreo';
import { cutscene, orbit } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  GURA GURA // MAREMOTO — Barbabianca, Edward Newgate (One Piece)       ~6.1 s
 * ─────────────────────────────────────────────────────────────────────────────
 * Grammar: the old giant is MASS and the SEA. Slow, heavy build; long lenses and low angles; the camera rolls
 * like the deck of the Moby Dick every time he hits; two punches that escalate (the air cracks… then breaks);
 * the hero frame is his flag. No manga focus lines here: the world itself tilts instead.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.15  DETAIL, high-angle, long lens · THE SAKAZUKI. A red-lacquer sake dish sits on the basalt
 *                in the dark, the Whitebeard crescent painted in gold at the bottom, under the sake. *Thump* —
 *                concentric ripples cross the sake and the gold mark wobbles through them (Jurassic-Park water
 *                glass); *thump*, the dish hops; *THUMP*, a crown of sake leaps out. Something enormous walks.
 *                Caption (his last words at Marineford, the line that started a new era):
 *                «Il One Piece… esiste!»  (ワンピースは実在する!!).          SFX: mythic_rumble ×3 (low), clink.
 *  S2 1.15–2.05  LOW FRONT, TILT-UP · THE GIANT. From the dish on the table the camera tilts up the vault: the
 *                old man RISES OUT OF THE SEA behind the pedestal, enormous — custom apparition: the portrait with
 *                its sky keyed out, sea-navy shadows / bone highlights, moonlit gold rim on his silhouette, a
 *                foaming waterline climbing his body; the crescent moustache blazes white. In front of the empty
 *                pedestal the QUAKE BUBBLE swells (the white crackling sphere around his fist), every slab on the
 *                table trembles towards it.                                  SFX: sea wind, mythic_charge.
 *
 *  II · MANIFESTAZIONE
 *  S3 2.05–2.76  FRONTAL MEDIUM, pushing in · GURA GURA. Fighting-game cut-in (low band, from the left): his
 *                face, the moustache and the grin — «GURA GURA». PUNCH #1: he punches the AIR and the air breaks
 *                like glass — a spiderweb fracture blooms on an invisible pane over the pedestal; the giant lurches
 *                forward with the blow; hit-stop, flash. Then «the sea tilts»: the camera rolls like a deck.
 *  S4 2.76–3.55  HIGH CRANE over the table, rolling · KAISHIN (seaquake). A ring of churning foam over sea-blue
 *                water bursts out from under the pedestal and rolls across the whole table, every slab rocking
 *                on its edge and heaved up as the crest passes — SPEED RAMP 0.4 on the crest.
 *  S5 3.55–4.28  LOW 3/4, crash-in · PUNCH #2. The air-glass creaks, a second bubble buzzes in the centre of the
 *                fracture… the pane SHATTERS: 96 glass shards blow at the lens (SPEED RAMP 0.3, the glass hangs
 *                in the air), the slab punches through from behind, the whole table kicks — 「ドン!!」 (Oda's own
 *                sound effect for an entrance).
 *  S6 4.28–4.80  LOW FRONT, looking up · MURAKUMOGIRI. A pale sun rises behind the slab as the giant sinks back
 *                into the haze; the bisento's ink silhouette, rim-lit gold, sweeps a 230° arc across it, trailing a
 *                white crescent; the slab sways in its wind.
 *
 *  III · HERO FRAME
 *  S7 4.80–6.10  FRONT, high → near the mythic pose · THE FLAG. The white crescent moustache of his Jolly Roger is
 *                brushed behind the slab, horn to horn; HERO FRAME + title at 4.90. Then his laugh is the quake
 *                itself — GU-RA-RA-RA: four staccato tremors, the table hops in rhythm, 「グラララ!」. Warm light
 *                returns, settle by 6.08.
 *
 *  Source nods: the Gura Gura no Mi cracking the air like glass · the quake bubble around the fist · tilting the
 *  sea at Marineford (the rolling deck) · the kaishin tsunami · the bisento Murakumogiri · the crescent-moustache
 *  Jolly Roger · the sakazuki of father and sons · «Gurararara!» · «ワンピースは実在する!!» · Oda's 「ドン!!」.
 *  (Real time ≈ +0.7 s for the hit-stops and the two speed ramps.)
 */

type FU = THREE.UniformNode<'float', number>;

/* palette: bone white, pale gold, sea blue, lacquer red */
const BONE = '#E8E2D0';
const GOLD = '#C9A33A';
const PALE_GOLD = '#F1D98A';
const WHITE_HOT = '#FFF7EA';
const SEA = '#2F79B5';
const SEA_PALE = '#A9CBE6';
const SEA_DEEP = '#0F3352';
const ABYSS = '#061522';
const FOAM = '#F4F2EC';
const SPRAY = '#DCEAF4';
const INK = '#06080B';
const WARM_KEY = '#FFF0DA';
const LACQUER = '#7A0E12';
const SAKE = '#F4E9D8';

/* camera */
const SAKE_A: CameraPose = { position: [1.48, 0.74, 3.02], target: [0.55, 0.1, 1.82], fov: 30 };
const SAKE_B: CameraPose = { position: [1.27, 0.64, 2.8], target: [0.57, 0.1, 1.83], fov: 27 };
const RISE_A: CameraPose = { position: [1.25, 0.62, 4.25], target: [0.35, 0.45, 0.6], fov: 50 };
const RISE_B: CameraPose = { position: [1.0, 0.7, 4.3], target: [-0.05, 3.7, -3.2], fov: 56 };
const FRONT_A: CameraPose = { position: [0.35, 1.2, 4.9], target: [0, 1.62, -0.45], fov: 52 };
const FRONT_B: CameraPose = { position: [0.2, 1.12, 4.05], target: [0, 2.2, -0.45], fov: 54 };
const CRANE_A: CameraPose = { position: [0.7, 8.0, 4.3], target: [0, -0.2, -0.4], fov: 52 };
const CRANE_B: CameraPose = { position: [-0.45, 7.6, 3.9], target: [0, -0.2, -0.45], fov: 52 };
const LOW_A = orbit({ yaw: -18, pitch: -5, dist: 4.9, target: [0, 1.75, -0.45], fov: 48 });
const LOW_B = orbit({ yaw: -14, pitch: -3, dist: 3.4, target: [0, 1.6, -0.45], fov: 46 });
const SWEEP_A: CameraPose = { position: [0, 1.45, 5.9], target: [0, 1.95, -1.4], fov: 48 };
const SWEEP_B: CameraPose = { position: [0, 1.6, 5.5], target: [0, 1.85, -1.3], fov: 47 };
const HERO_A: CameraPose = { position: [0, 2.55, 5.9], target: [0, 1.55, -0.7], fov: 40 };
const HERO_B: CameraPose = { position: [0, 2.0, 4.6], target: [0, 1.5, -0.55], fov: 43 };

/* beats (timeline seconds; the director adds its 0.45 s prelude before 0) */
const T_THUMPS = [0.24, 0.6, 0.93] as const;
const T_S2 = 1.15;
const T_RISE = 1.17;
const T_BUBBLE = 1.5;
const T_S3 = 2.05;
const T_CUTIN = 1.84;
const T_P1 = 2.42;
const T_TILT = 2.46;
const T_WAVE = 2.74;
const T_S4 = 2.76;
const T_RAMP1 = 2.84;
const T_S5 = 3.55;
const T_CREAK = 3.57;
const T_CHARGE2 = 3.68;
const T_P2 = 3.86;
const T_RAMP2 = 3.9;
const T_GIANT_OUT = 4.2;
const T_S6 = 4.28;
const T_SWEEP = 4.36;
const SWEEP_DUR = 0.36;
const T_S7 = 4.8;
const T_EMBLEM = 4.82;
const T_HERO = 4.9;
const T_LAUGH = [5.2, 5.27, 5.34, 5.41] as const;
const T_WARM = 5.52;
const T_DECK_END = 5.62;
const T_SETTLE = 5.88;
const T_END = 6.1;

/* the sea-quake ring: radius law shared by the mesh, the spray and the slab heaves */
const WAVE_R0 = 1.25;
const WAVE_R1 = 10.5;
const WAVE_DUR = 0.95;
/** Seconds after T_WAVE for the (quadratic ease-out) crest to reach distance d from the pedestal. */
const waveArrival = (d: number): number =>
  d <= WAVE_R0 ? 0 : WAVE_DUR * (1 - Math.sqrt(Math.max(0, 1 - (d - WAVE_R0) / (WAVE_R1 - WAVE_R0))));
const SPRAY_RADII = [2.0, 3.0, 4.1, 5.3, 6.6, 8.0] as const;

/** Deck roll of the table slabs (radians, opposite to the camera roll so they slosh harder than the table). */
const ROLL_A = 0.15;
/** Half width of a lying slab: rocking onto its edge lifts it by HALF_W·|sin roll|. */
const HALF_W = 0.5;

const PANE = 3.8;
const SPOKES = 15;
const TAU = Math.PI * 2;
/** Bisento: shaft from the butt to the collar (pivot-local x), blade beyond it. */
const BUTT = -0.85;
const COLLAR = 1.4;
const SWEEP_FROM = -0.45;
const SWEEP_TO = Math.PI + 0.45;

/** The sake dish on the table, in front of the pedestal (base on the table top). */
const CUP_AT = [0.58, 0.0, 1.82] as const;
const CUP_LIQUID_Y = 0.1;
const CUP_LIQUID_R = 0.272;
/** The giant: centre and height of the figure in the haze behind the pedestal. */
const GIANT_AT = [0.0, 1.1, -4.7] as const;
const GIANT_H = 8.4;
/** Cut-in focus on the portrait: between the eyes, over the crescent moustache (calibrated on whitebeard.webp). */
const FACE_FOCUS = [0.492, 0.078] as const;

const Z_AXIS = new THREE.Vector3(0, 0, 1);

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

/* ── the quake bubble: a white crackling sphere of pressure around the fist ─────────────── */
interface Bubble {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeBubble(fx: FxScope, clock: FU): Bubble {
  const inten = uniform(0);
  const white = uniform(new THREE.Color(WHITE_HOT));
  const sea = uniform(new THREE.Color(SEA_PALE));
  const mat = additiveMat(fx);
  const p = positionGeometry;
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(1.8);
  const w = mx_worley_noise_vec2(p.mul(3.2).add(vec3(0, 0, clock.mul(0.7))));
  const cracks = smoothstep(0.09, 0.0, w.y.sub(w.x));
  const shimmer = mx_noise_float(p.mul(5.0).add(vec3(clock.mul(3.0), 0, 0))).mul(0.25).add(0.75);
  mat.colorNode = mix(sea, white, fres.add(cracks).min(1.0)).mul(inten).mul(shimmer);
  mat.opacityNode = fres.mul(0.75).add(cracks.mul(0.9)).add(0.05).min(1.0);
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 40, 28), mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  mesh.scale.setScalar(0.001);
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the air-glass: a spiderweb fracture on an invisible vertical pane ──────────────────────
   Spokes run along sector centres (constant width in pane units, jagged by noise, each of its own
   length); rings are straight chords between neighbouring spokes, staggered per cell, some missing
   (grow2 fills more of them in). A crushed-powder Worley core and a hot warm-white impact point.  */
interface AirCrack {
  mesh: THREE.Mesh;
  grow: FU;
  grow2: FU;
  inten: FU;
  core: FU;
  sheen: FU;
}

function makeAirCrack(fx: FxScope, size: number): AirCrack {
  const grow = uniform(0);
  const grow2 = uniform(0);
  const inten = uniform(0);
  const core = uniform(0);
  const sheen = uniform(-2);
  const white = uniform(new THREE.Color(WHITE_HOT));
  const gold = uniform(new THREE.Color(PALE_GOLD));
  const sea = uniform(new THREE.Color(SEA_PALE));
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p).max(1e-4);
  const a = atan(p.y, p.x).add(Math.PI);
  const wob = mx_noise_float(p.mul(2.4)).mul(0.2);
  const sc = a.mul(SPOKES / TAU).add(wob);
  // spokes
  const sector = mod(floor(sc.add(1.0)), SPOKES);
  const s = fract(sc).sub(0.5);
  const rayLen = hash(sector.add(3.0)).mul(0.5).add(0.48);
  const rayW = hash(sector.add(17.0)).mul(0.006).add(0.007);
  const rayDist = abs(s).mul(r).mul(TAU / SPOKES);
  const rayReach = rayLen.mul(grow);
  const rayOn = smoothstep(rayReach, rayReach.sub(0.12), r);
  const rays = smoothstep(rayW, 0.0, rayDist).mul(rayOn);
  const rayHalo = smoothstep(rayW.mul(7.0), 0.0, rayDist).mul(rayOn).mul(0.3);
  // rings: chords between the spokes of one cell
  const sc2 = sc.add(0.5);
  const cell = mod(floor(sc2), SPOKES);
  const s2 = fract(sc2).sub(0.5);
  const chord = r.mul(cos(s2.mul(TAU / SPOKES))).div(Math.cos(Math.PI / SPOKES));
  const ringK = 6.5;
  const rc = chord.mul(ringK).add(hash(cell.add(41.0)).mul(0.9));
  const ringIdx = floor(rc);
  const present = step(mix(float(0.6), float(0.2), grow2), hash(cell.mul(7.31).add(ringIdx.mul(1.93))));
  const ringDist = abs(fract(rc).sub(0.5)).div(ringK);
  const ringReach = grow.mul(0.86);
  const ringOn = smoothstep(ringReach, ringReach.sub(0.1), r).mul(step(0.12, r));
  const rings = smoothstep(0.0075, 0.0, ringDist).mul(present).mul(ringOn);
  // the impact point
  const wv = mx_worley_noise_vec2(p.mul(16.0));
  const powder = smoothstep(0.07, 0.0, wv.y.sub(wv.x)).mul(smoothstep(0.34, 0.08, r)).mul(step(0.001, grow));
  const hot = smoothstep(0.2, 0.0, r).mul(core);
  // the pane itself: a faint glass sheet with a sweeping glint
  const sheet = smoothstep(grow, grow.sub(0.25), r).mul(0.05);
  const glint = smoothstep(0.1, 0.0, abs(p.x.mul(0.62).add(p.y.mul(0.78)).sub(sheen))).mul(sheet).mul(5.0);
  const lines = max(rays, rings);
  const fade = smoothstep(1.0, 0.78, r);
  mat.colorNode = white
    .mul(lines.mul(1.7).add(powder.mul(0.9)).add(hot.mul(2.4)).add(glint))
    .add(gold.mul(rayHalo.add(hot.mul(0.6))))
    .add(sea.mul(sheet))
    .mul(inten);
  mat.opacityNode = lines.add(rayHalo).add(powder).add(hot).add(sheet).add(glint).mul(fade).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.renderOrder = 24;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, grow, grow2, inten, core, sheen };
}

/* ── the shattered pane: instanced glass triangles, lit along their edges, glinting as they tumble ── */
class GlassShards {
  readonly mesh: THREE.InstancedMesh;
  readonly opacity = uniform(0);
  gravity = 7.5;
  drag = 0.35;
  private readonly n: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly axis: Float32Array;
  private readonly ang: Float32Array;
  private readonly spin: Float32Array;
  private readonly sx: Float32Array;
  private readonly sy: Float32Array;
  private readonly phase: Float32Array;
  private readonly roll0: Float32Array;
  private readonly glint: Float32Array;
  private readonly glintAttr: THREE.InstancedBufferAttribute;
  private live = false;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly qa = new THREE.Quaternion();
  private readonly qb = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly ax = new THREE.Vector3();

  constructor(fx: FxScope, n: number) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.axis = new Float32Array(n * 3);
    this.ang = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.sx = new Float32Array(n);
    this.sy = new Float32Array(n);
    this.phase = new Float32Array(n);
    this.roll0 = new Float32Array(n);
    this.glint = new Float32Array(n);
    this.glintAttr = new THREE.InstancedBufferAttribute(this.glint, 1);
    this.glintAttr.setUsage(THREE.DynamicDrawUsage);

    // one irregular triangle; barycentrics give the distance to its own edges
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.42, 0, 0.52, -0.3, 0, -0.08, 0.58, 0], 3));
    geo.setAttribute('bary', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3));

    const white = uniform(new THREE.Color(WHITE_HOT));
    const sea = uniform(new THREE.Color(SEA_PALE));
    const mat = additiveMat(fx);
    const b = attribute<'vec3'>('bary', 'vec3');
    const e = min(min(b.x, b.y), b.z);
    const edge = smoothstep(0.1, 0.0, e);
    const hv = vertexStage(hash(float(instanceIndex).mul(2.7).add(5.0)));
    const gl = vertexStage(instancedBufferAttribute<'float'>(this.glintAttr, 'float'));
    mat.colorNode = white
      .mul(edge.mul(1.7).add(gl.mul(1.1)).add(0.04))
      .add(sea.mul(0.16))
      .mul(hv.mul(0.6).add(0.6))
      .mul(this.opacity);
    mat.opacityNode = float(1);
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, zero);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 25;
    fx.add(this.mesh);
  }

  /** Break the pane centred on `c` (vertical plane facing +z) into flying shards. Allocation-free. */
  shatter(c: THREE.Vector3, radius: number): void {
    this.live = true;
    for (let i = 0; i < this.n; i++) {
      const o = i * 3;
      const u = Math.sqrt(Math.random());
      const a = Math.random() * TAU;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const rr = u * radius;
      this.pos[o] = c.x + ca * rr;
      this.pos[o + 1] = c.y + sa * rr;
      this.pos[o + 2] = c.z + (Math.random() - 0.5) * 0.04;
      // pieces near the impact point fly fastest
      const out = 0.8 + Math.random() * 2.2 * (1.2 - u);
      this.vel[o] = ca * out;
      this.vel[o + 1] = sa * out + 0.4 + Math.random() * 1.1;
      this.vel[o + 2] = 0.8 + Math.random() * 2.8;
      this.ax.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      this.axis[o] = this.ax.x;
      this.axis[o + 1] = this.ax.y;
      this.axis[o + 2] = this.ax.z;
      this.ang[i] = 0;
      this.spin[i] = (Math.random() < 0.5 ? -1 : 1) * (4 + Math.random() * 10);
      const sz = (0.1 + u * 0.24) * (0.7 + Math.random() * 0.6);
      this.sx[i] = sz * (0.7 + Math.random() * 0.6);
      this.sy[i] = sz * (0.7 + Math.random() * 0.6);
      this.phase[i] = Math.random() * TAU;
      this.roll0[i] = Math.random() * TAU;
    }
  }

  update(dt: number): void {
    if (!this.live) return;
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      const o = i * 3;
      const vx = this.vel[o]! * damp;
      const vy = (this.vel[o + 1]! - this.gravity * dt) * damp;
      const vz = this.vel[o + 2]! * damp;
      this.vel[o] = vx;
      this.vel[o + 1] = vy;
      this.vel[o + 2] = vz;
      const px = this.pos[o]! + vx * dt;
      const py = this.pos[o + 1]! + vy * dt;
      const pz = this.pos[o + 2]! + vz * dt;
      this.pos[o] = px;
      this.pos[o + 1] = py;
      this.pos[o + 2] = pz;
      const ang = this.ang[i]! + this.spin[i]! * dt;
      this.ang[i] = ang;
      this.ax.set(this.axis[o]!, this.axis[o + 1]!, this.axis[o + 2]!);
      this.qa.setFromAxisAngle(this.ax, ang);
      this.qb.setFromAxisAngle(Z_AXIS, this.roll0[i]!);
      this.q.copy(this.qa).multiply(this.qb);
      this.p.set(px, py, pz);
      this.s.set(this.sx[i]!, this.sy[i]!, 1);
      this.m.compose(this.p, this.q, this.s);
      this.mesh.setMatrixAt(i, this.m);
      this.glint[i] = Math.pow(Math.abs(Math.cos(ang + this.phase[i]!)), 10);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.glintAttr.needsUpdate = true;
  }
}

/* ── the sea-quake: a displaced ring of churning foam over sea-blue water, clipped to the table ── */
interface FoamRing {
  mesh: THREE.Mesh;
  front: FU;
  amp: FU;
  alive: FU;
}

function makeFoamRing(fx: FxScope, clock: FU, rMax: number): FoamRing {
  const front = uniform(WAVE_R0);
  const amp = uniform(0);
  const alive = uniform(0);
  const foamC = uniform(new THREE.Color(FOAM));
  const seaC = uniform(new THREE.Color(SEA));
  const deepC = uniform(new THREE.Color(SEA_DEEP));
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const pg = positionGeometry;
  const r = length(pg.xy);
  const d = r.sub(front);
  const n1 = mx_noise_float(vec3(pg.x.mul(1.7), pg.y.mul(1.7), clock.mul(1.4)));
  const n2 = mx_noise_float(vec3(pg.x.mul(5.3), pg.y.mul(5.3), clock.mul(2.6)));
  // crest: gentle back, steep front; a trailing swell behind it; boiling churn on top
  const crest = smoothstep(-1.15, -0.06, d).mul(smoothstep(0.14, -0.04, d));
  const swell = sin(d.mul(4.6)).mul(0.22).mul(smoothstep(-2.8, -1.0, d)).mul(smoothstep(-0.5, -1.0, d));
  const h = crest.mul(n1.mul(0.22).add(1.0)).add(swell).mul(amp);
  // ring geometry lies in local XY; the mesh is rotated flat, so local z is world up
  mat.positionNode = pg.add(vec3(0, 0, h));
  const band = smoothstep(-0.62, -0.12, d).mul(smoothstep(0.1, -0.02, d)).mul(n2.mul(0.3).add(0.8));
  const lace = smoothstep(0.18, 0.5, n1.mul(0.65).add(n2.mul(0.35))).mul(smoothstep(-2.1, -0.5, d)).mul(step(d, 0.0));
  const water = smoothstep(-2.4, -0.3, d).mul(step(d, 0.04)).mul(0.5);
  const foam = max(band, lace.mul(0.75)).min(1.0);
  const body = mix(deepC, seaC, smoothstep(-2.4, -0.4, d));
  mat.colorNode = mix(body, foamC.mul(1.25), foam);
  const wp = positionWorld;
  const onTable = step(abs(wp.x), TABLE.maxX - 0.15)
    .mul(step(TABLE.minZ + 0.15, wp.z))
    .mul(step(wp.z, TABLE.chamferZ - 0.05));
  const inner = smoothstep(1.2, 1.45, r);
  mat.opacityNode = max(water, foam.mul(0.95)).mul(onTable).mul(inner).mul(alive).min(1.0);
  const mesh = new THREE.Mesh(new THREE.RingGeometry(0.9, rMax, 192, 120), mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.renderOrder = 16;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, front, amp, alive };
}

/* ── a pale sun behind the slab: the backlight that turns the bisento into a silhouette ──── */
interface Sun {
  mesh: THREE.Mesh;
  inten: FU;
}

function makeSun(fx: FxScope, size: number): Sun {
  const inten = uniform(0);
  const white = uniform(new THREE.Color(WHITE_HOT));
  const gold = uniform(new THREE.Color(PALE_GOLD));
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const disc = smoothstep(0.6, 0.57, r);
  const glow = float(1).sub(r).max(0.0).pow(2.4).mul(0.5);
  const rim = smoothstep(0.035, 0.0, abs(r.sub(0.6))).mul(0.8);
  const grain = mx_noise_float(p.mul(3.5)).mul(0.12).add(0.88);
  mat.colorNode = mix(gold, white, disc.mul(0.7)).mul(inten);
  mat.opacityNode = disc.mul(0.55).mul(grain).add(glow).add(rim).mul(step(r, 1.0)).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.renderOrder = 19;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, inten };
}

/* ── the white crescent moustache of the Jolly Roger, brushed from its centre to both horns ── */
interface Crescent {
  mesh: THREE.Mesh;
  draw: FU;
  inten: FU;
}

function makeCrescent(fx: FxScope, w: number, h: number): Crescent {
  const draw = uniform(0);
  const inten = uniform(0);
  const white = uniform(new THREE.Color(WHITE_HOT));
  const gold = uniform(new THREE.Color(GOLD));
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(vec2(w, h));
  // inside circle A, outside circle B (B sits higher): a smile-shaped crescent, horns at (±1.75, 0.84)
  const dA = length(q.sub(vec2(0, 0.95))).sub(1.75);
  const dB = length(q.sub(vec2(0, 1.45))).sub(1.85);
  const sdf = max(dA, dB.negate());
  const ang = abs(atan(q.x, q.y.sub(0.95).negate()));
  const reach = draw.mul(1.62);
  const drawn = smoothstep(reach, reach.sub(0.08), ang);
  const head = smoothstep(0.12, 0.0, abs(ang.sub(reach))).mul(step(0.01, draw)).mul(step(draw, 0.99));
  const brush = mx_noise_float(vec2(ang.mul(9.0), sdf.mul(28.0))).mul(0.25).add(0.8);
  const fill = smoothstep(0.015, -0.02, sdf);
  const halo = smoothstep(0.32, 0.0, sdf.max(0.0)).mul(0.45);
  mat.colorNode = white
    .mul(fill.mul(brush).add(head.mul(fill).mul(1.5)))
    .add(gold.mul(halo.add(fill.mul(0.25))))
    .mul(inten);
  mat.opacityNode = fill.add(halo).mul(drawn.max(head.mul(fill))).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.renderOrder = 20;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, draw, inten };
}

/* ── the cross behind the skull of his Jolly Roger, brushed out from its centre along both bars ── */
interface Cross {
  mesh: THREE.Mesh;
  draw: FU;
  inten: FU;
}

function makeCross(fx: FxScope, size: number, cy: number): Cross {
  const draw = uniform(0);
  const inten = uniform(0);
  const gold = uniform(new THREE.Color(PALE_GOLD));
  const white = uniform(new THREE.Color(WHITE_HOT));
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(size);
  const reach = draw.mul(size * 0.46);
  // straight bars flaring a touch at the ends (a ship's cross), brushed out to `reach`
  const vA = abs(q.y.sub(cy));
  const vX = abs(q.x);
  const hA = abs(q.x);
  const hX = abs(q.y.sub(cy));
  const vW = smoothstep(size * 0.3, size * 0.44, vA).mul(0.07).add(0.11);
  const hW = smoothstep(size * 0.3, size * 0.44, hA).mul(0.07).add(0.11);
  const vBody = smoothstep(vW.add(0.02), vW.sub(0.02), vX).mul(smoothstep(reach, reach.sub(0.06), vA));
  const hBody = smoothstep(hW.add(0.02), hW.sub(0.02), hX).mul(smoothstep(reach, reach.sub(0.06), hA));
  const vEdge = smoothstep(0.05, 0.0, abs(vX.sub(vW))).mul(step(vA, reach));
  const hEdge = smoothstep(0.05, 0.0, abs(hX.sub(hW))).mul(step(hA, reach));
  const fill = max(vBody, hBody);
  const edge = max(vEdge.mul(float(1).sub(hBody)), hEdge.mul(float(1).sub(vBody)));
  const grain = mx_noise_float(q.mul(9.0)).mul(0.2).add(0.8);
  mat.colorNode = gold.mul(fill.mul(0.55).mul(grain)).add(white.mul(edge.mul(0.9))).mul(inten);
  mat.opacityNode = clamp(fill.mul(0.6).add(edge), 0, 1);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.renderOrder = 19;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, draw, inten };
}

/* ── Murakumogiri: the bisento, an ink silhouette with an additive gold rim behind it ─────── */
interface Bisento {
  pivot: THREE.Group;
  tip: THREE.Object3D;
  mid: THREE.Object3D;
  ink: FU;
  rim: FU;
}

function makeBisento(fx: FxScope): Bisento {
  const ink = uniform(0);
  const rim = uniform(0);
  const inkCol = uniform(new THREE.Color(INK));
  const rimCol = uniform(new THREE.Color(PALE_GOLD));
  const inkMat = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  inkMat.colorNode = inkCol;
  inkMat.opacityNode = ink;
  const rimMat = additiveMat(fx);
  rimMat.colorNode = rimCol.mul(rim);
  rimMat.opacityNode = float(1);

  const pivot = fx.add(new THREE.Group());
  const len = COLLAR - BUTT;
  const shaft = new THREE.BoxGeometry(len, 0.06, 0.03).translate((BUTT + COLLAR) / 2, 0, 0);
  const shaftRim = new THREE.BoxGeometry(len + 0.05, 0.11, 0.02).translate((BUTT + COLLAR) / 2, 0, -0.01);
  const collar = new THREE.BoxGeometry(0.09, 0.17, 0.04).translate(COLLAR, 0, 0);
  // the glaive blade: spine curving up to the tip, a deep belly on the leading (+y) cutting edge
  const shape = new THREE.Shape();
  shape.moveTo(0, -0.075);
  shape.lineTo(0.12, -0.085);
  shape.quadraticCurveTo(0.62, -0.1, 0.98, 0.16);
  shape.quadraticCurveTo(0.62, 0.27, 0.14, 0.21);
  shape.lineTo(0, 0.075);
  shape.closePath();
  const blade = new THREE.ShapeGeometry(shape, 14).translate(COLLAR, 0, 0);
  const bladeRim = new THREE.ShapeGeometry(shape, 14)
    .translate(-0.48, -0.06, 0)
    .scale(1.1, 1.38, 1)
    .translate(0.48 + COLLAR, 0.06, -0.01);
  const part = (g: THREE.BufferGeometry, m: THREE.Material, order: number): void => {
    const mesh = new THREE.Mesh(g, m);
    mesh.renderOrder = order;
    mesh.frustumCulled = false;
    pivot.add(mesh);
  };
  part(shaftRim, rimMat, 21);
  part(bladeRim, rimMat, 21);
  part(shaft, inkMat, 22);
  part(collar, inkMat, 22);
  part(blade, inkMat, 22);
  const tip = new THREE.Object3D();
  tip.position.set(COLLAR + 0.98, 0.16, 0);
  const mid = new THREE.Object3D();
  mid.position.set(COLLAR + 0.45, 0.2, 0);
  pivot.add(tip, mid);
  return { pivot, tip, mid, ink, rim };
}

/** A slab on the table riding the quake: its exact original pose and its own roll / heave. */
interface Rider {
  g: THREE.Object3D;
  p0: THREE.Vector3;
  r0: THREE.Euler;
  q0: THREE.Quaternion;
  d: number;
  s: { roll: number; heave: number };
}


/* ── the sakazuki: a red-lacquer sake dish, the crescent of the crew painted in gold under the sake ─────
   Three ring waves (age / amplitude uniforms driven by the timeline) ripple the surface: the gold mark is
   refracted through them, and their slopes catch the lamp.                                             */
interface Sakazuki {
  group: THREE.Group;
  waves: { age: FU; amp: FU }[];
  shine: FU;
}

function makeSakazuki(fx: FxScope): Sakazuki {
  const group = fx.add(new THREE.Group());
  const prof = [
    [0, 0.0],
    [0.122, 0.0],
    [0.13, 0.006],
    [0.129, 0.028],
    [0.118, 0.036],
    [0.16, 0.046],
    [0.24, 0.068],
    [0.31, 0.096],
    [0.341, 0.112],
    [0.346, 0.119],
    [0.338, 0.121],
    [0.3, 0.107],
    [0.22, 0.089],
    [0.12, 0.079],
    [0.0, 0.076],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  const lacquer = fx.track(
    new THREE.MeshPhysicalNodeMaterial({ color: LACQUER, roughness: 0.2, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06 }),
  );
  lacquer.emissiveNode = vec3(0.07, 0.006, 0.008);
  const body = new THREE.Mesh(new THREE.LatheGeometry(prof, 72), lacquer);
  const gold = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#D9B25E', metalness: 1, roughness: 0.26 }));
  gold.emissiveNode = vec3(0.09, 0.06, 0.02);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.343, 0.0065, 8, 96), gold);
  rim.rotation.x = -Math.PI / 2;
  rim.position.y = 0.119;
  const foot = new THREE.Mesh(new THREE.TorusGeometry(0.127, 0.004, 6, 64), gold);
  foot.rotation.x = -Math.PI / 2;
  foot.position.y = 0.02;

  // the sake
  const waves = [0, 1, 2].map(() => ({ age: uniform(0), amp: uniform(0) }));
  const shine = uniform(1);
  const liq = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  const p = uv().sub(0.5).mul(2.0);
  const r = length(p);
  const ring = (w: { age: FU; amp: FU }) => {
    const d = r.sub(w.age.mul(1.7));
    const env = exp(d.mul(d).mul(-30.0)).mul(w.amp);
    return { h: sin(d.mul(42.0)).mul(env), s: cos(d.mul(42.0)).mul(env) };
  };
  const w0 = ring(waves[0]!);
  const w1 = ring(waves[1]!);
  const w2 = ring(waves[2]!);
  const h = w0.h.add(w1.h).add(w2.h);
  const slope = w0.s.add(w1.s).add(w2.s);
  // refraction: the painted crescent wobbles as the rings pass
  const q = p.mul(float(1).add(slope.mul(0.09))).mul(3.1);
  const dA = length(q.sub(vec2(0, 0.95))).sub(1.75);
  const dB = length(q.sub(vec2(0, 1.45))).sub(1.85);
  const sdf = max(dA, dB.negate());
  const mark = smoothstep(0.05, -0.04, sdf);
  const lacq = mix(vec3(0.17, 0.018, 0.02), vec3(0.3, 0.04, 0.04), smoothstep(0.2, 1.0, r));
  const goldC = vec3(0.86, 0.66, 0.3);
  // the lamp, reflected (distorted by the slope) + bright crests where the slope faces it
  const lamp = smoothstep(0.12, 0.0, length(p.add(vec2(slope.mul(0.25), slope.mul(0.12))).sub(vec2(0.28, 0.36))));
  const crest = max(slope, 0.0).pow(2.0).mul(2.6).add(max(h, 0.0).mul(0.6));
  const fres = smoothstep(0.75, 1.0, r).mul(0.22);
  const sheen = vec3(1.0, 0.93, 0.82);
  liq.colorNode = lacq
    .add(goldC.mul(mark).mul(0.72))
    .add(sheen.mul(crest.add(lamp.mul(1.6)).add(fres)).mul(shine));
  const liquid = new THREE.Mesh(new THREE.CircleGeometry(CUP_LIQUID_R, 64), liq);
  liquid.rotation.x = -Math.PI / 2;
  liquid.position.y = CUP_LIQUID_Y;
  for (const m of [body, rim, foot, liquid]) {
    m.frustumCulled = false;
    group.add(m);
  }
  group.position.set(CUP_AT[0], CUP_AT[1], CUP_AT[2]);
  group.rotation.y = -0.35;
  return { group, waves, shine };
}

/* ── THE GIANT: Whitebeard rising out of the sea behind the pedestal ──────────────────────────────────
   A custom apparition for this portrait (whose background is a blue sky over the Moby Dick's mast): the sky
   and the clouds touching it are keyed out, the figure is toned sea-navy → bone, its silhouette catches a
   moonlit gold rim (from the key's own edge), the crescent moustache blazes, and a foaming waterline climbs
   the body as `rise` goes 0 → 1. Cylindrical billboard: it stays upright in the world, so it tilts with
   the deck when the camera rolls.                                                                       */
interface Giant {
  mesh: THREE.Mesh;
  rise: FU;
  opacity: FU;
  warp: FU;
  rim: FU;
  flash: FU;
}

function makeGiant(fx: FxScope, tex: THREE.Texture, clock: FU, height: number): Giant {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const aspect = img?.width && img?.height ? img.width / img.height : 0.833;
  const width = height * aspect;
  const rise = uniform(0);
  const opacity = uniform(1);
  const warp = uniform(0);
  const rimAmt = uniform(1);
  const flash = uniform(0);
  const shadowC = uniform(new THREE.Color(ABYSS));
  const lightC = uniform(new THREE.Color(BONE));
  const rimC = uniform(new THREE.Color(PALE_GOLD));
  const foamC = uniform(new THREE.Color(FOAM));
  const seaC = uniform(new THREE.Color(SEA));
  const m = fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }),
  );
  const q = uv();
  const ripple = vec2(sin(q.y.mul(26.0).add(clock.mul(7.0))).mul(0.01), sin(q.x.mul(19.0).sub(clock.mul(5.0))).mul(0.006)).mul(warp);
  const s = q.add(ripple);
  const px = texture(tex, s);
  const skyOf = (c: typeof px) =>
    smoothstep(0.02, 0.12, c.b.sub(c.r))
      .mul(smoothstep(0.28, 0.42, luminance(c.rgb)))
      .mul(smoothstep(0.16, 0.28, max(c.r, max(c.g, c.b)).sub(min(c.r, min(c.g, c.b)))));
  const o = 0.009;
  const n1 = texture(tex, s.add(vec2(o, 0)));
  const n2 = texture(tex, s.sub(vec2(o, 0)));
  const n3 = texture(tex, s.add(vec2(0, o * 0.83)));
  const n4 = texture(tex, s.sub(vec2(0, o * 0.83)));
  const sky0 = skyOf(px);
  const skyN = max(max(skyOf(n1), skyOf(n2)), max(skyOf(n3), skyOf(n4)));
  const lum = luminance(px.rgb);
  const sat = max(px.r, max(px.g, px.b)).sub(min(px.r, min(px.g, px.b)));
  const pale = smoothstep(0.7, 0.86, lum).mul(smoothstep(0.15, 0.05, sat));
  // clouds: pale pixels that touch the sky (the moustache is framed by the mast and the face: it stays)
  const bg = max(sky0, pale.mul(skyN));
  const edge = clamp(skyN.sub(bg), 0, 1);
  const side = smoothstep(0.5, 0.33, abs(q.x.sub(0.5)));
  const top = smoothstep(1.0, 0.968, q.y);
  const foot = smoothstep(0.02, 0.3, q.y);
  const frame = side.mul(top).mul(foot);
  const figure = float(1).sub(bg).mul(frame);
  // the sea line climbing the body
  const sea = sin(q.x.mul(15.0).add(clock.mul(2.6))).mul(0.011).add(mx_noise_float(vec3(q.x.mul(6.0), clock.mul(0.9), 1.7)).mul(0.03));
  const line = rise.mul(1.32).sub(0.16).add(sea);
  const below = smoothstep(line.add(0.012), line.sub(0.02), q.y);
  const foamLine = smoothstep(0.045, 0.0, abs(q.y.sub(line)))
    .mul(step(0.001, rise))
    .mul(step(rise, 0.995))
    .mul(mx_noise_float(vec3(q.x.mul(22.0), q.y.mul(30.0), clock.mul(2.0))).mul(0.4).add(0.75));
  // three tones: abyss shadows, sea-blue mid-tones, bone highlights; the white of the moustache blazes
  const k = smoothstep(0.08, 0.9, lum);
  const white = pale.mul(float(1).sub(skyN));
  const mid = mix(shadowC.mul(0.3), seaC.mul(0.62), smoothstep(0.0, 0.5, k));
  const tone = mix(mid, lightC, smoothstep(0.42, 1.0, k)).add(lightC.mul(white).mul(0.7));
  m.colorNode = tone
    .add(rimC.mul(edge).mul(rimAmt).mul(1.5))
    .add(foamC.mul(foamLine).mul(1.1))
    .add(vec3(1, 0.97, 0.9).mul(flash).mul(figure));
  m.opacityNode = clamp(
    figure.mul(below).add(edge.mul(frame).mul(below).mul(rimAmt).mul(0.6)).add(foamLine.mul(frame).mul(float(1).sub(sky0.mul(0.85))).mul(0.85)),
    0,
    1,
  ).mul(opacity);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height), m);
  mesh.name = 'whitebeard-giant';
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  fx.add(mesh);
  return { mesh, rise, opacity, warp, rim: rimAmt, flash };
}

const guraGuraQuake: CinematicDef = {
  id: 'gura-gura-quake',
  title: 'GURA GURA // MAREMOTO',
  subtitle: 'Barbabianca — Gurararara! Un pugno, e il mondo si incrina.',
  owner: 'whitebeard',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const c = cutscene(ctx, tl);
    const quakeKey = character.vfx.sfxKey || 'mythic_rumble';
    const clock = uniform(0);
    const tmp = new THREE.Vector3();
    /** Centre of the air-glass: just in front of where the slab will hover. */
    const cc = rest.position.clone().add(new THREE.Vector3(0, 0.1, 0.14));
    /** The emblem plane behind the slab, the sun just behind it, the bisento pivot just in front of it. */
    const emb = new THREE.Vector3(rest.position.x, rest.position.y - 0.07, rest.position.z - 1.55);
    const sunAt = emb.clone().add(new THREE.Vector3(0, 0.3, -0.08));
    const pivotAt = sunAt.clone().add(new THREE.Vector3(0, -0.05, 0.26));
    const cupTop = new THREE.Vector3(CUP_AT[0], CUP_AT[1] + CUP_LIQUID_Y + 0.01, CUP_AT[2]);

    /* ── build everything up front (kept in the scene at zero intensity so pipelines compile now) ── */
    const cup = makeSakazuki(fx);
    const giant = makeGiant(fx, c.portrait.texture, clock, GIANT_H);
    giant.mesh.position.set(GIANT_AT[0], GIANT_AT[1], GIANT_AT[2]);
    const bubble = makeBubble(fx, clock);
    bubble.mesh.position.copy(cc);
    const pane = makeAirCrack(fx, PANE);
    pane.mesh.position.copy(cc);
    const shards = new GlassShards(fx, 96);
    const foam = makeFoamRing(fx, clock, WAVE_R1 + 0.4);
    foam.mesh.position.set(pedestalTop.x, 0.015, pedestalTop.z);
    const sun = makeSun(fx, 6.2);
    sun.mesh.position.copy(sunAt);
    const crescent = makeCrescent(fx, 4.2, 2.6);
    crescent.mesh.position.copy(emb);
    const cross = makeCross(fx, 3.6, 0.0);
    cross.mesh.position.copy(emb).add(new THREE.Vector3(0, 0.36, -0.04));
    const bis = makeBisento(fx);
    bis.pivot.position.copy(pivotAt);
    bis.pivot.rotation.z = SWEEP_FROM;
    bis.pivot.scale.setScalar(1.2);

    const bub = { s: 0.001, buzz: 0 };
    const cam = fx.camera;
    const gBase = { z: GIANT_AT[2], s: 1 };
    const unAnim = fx.onUpdate((dt) => {
      clock.value += dt;
      const t = clock.value;
      const j = 1 + (Math.sin(t * 97) * 0.045 + Math.sin(t * 61 + 1.3) * 0.03) * bub.buzz;
      bubble.mesh.scale.setScalar(Math.max(0.001, bub.s * j));
      bubble.mesh.rotation.y += dt * 1.6;
      shards.update(dt);
      // the giant: upright, turned towards the camera around the vertical axis only
      const g = giant.mesh;
      g.position.z = gBase.z;
      g.scale.setScalar(gBase.s);
      g.rotation.set(0, Math.atan2(cam.position.x - g.position.x, cam.position.z - g.position.z), 0);
    });

    /* ── the table slabs ride the quake (exact poses restored at the end and on skip) ── */
    const riders: Rider[] = tableSlabs.map((s) => {
      const g = s.group;
      return {
        g,
        p0: g.position.clone(),
        r0: g.rotation.clone(),
        q0: g.quaternion.clone(),
        d: Math.hypot(g.position.x - pedestalTop.x, g.position.z - pedestalTop.z),
        s: { roll: 0, heave: 0 },
      };
    });
    const restoreRiders = (): void => {
      for (const r of riders) {
        r.g.position.copy(r.p0);
        r.g.rotation.copy(r.r0);
      }
    };
    fx.onDispose(restoreRiders);
    const deck = { kick: 0, laugh: 0, buzz: 0, pull: 0 };
    const qRoll = new THREE.Quaternion();
    let unRide: (() => void) | null = null;
    if (riders.length > 0)
      unRide = fx.onUpdate(() => {
        const t = clock.value;
        for (let i = 0; i < riders.length; i++) {
          const r = riders[i]!;
          const roll = r.s.roll;
          qRoll.setFromAxisAngle(Z_AXIS, roll);
          r.g.quaternion.copy(r.q0).premultiply(qRoll);
          const tremble = Math.sin(t * 83 + i * 1.7) * 0.012 * deck.buzz;
          // drawn a hair towards the pedestal while the bubble breathes in
          const pull = -Math.sign(r.p0.x - pedestalTop.x) * deck.pull * 0.06;
          r.g.position.set(
            r.p0.x + pull,
            r.p0.y + HALF_W * Math.abs(Math.sin(roll)) + r.s.heave + deck.kick + deck.laugh + tremble,
            r.p0.z,
          );
        }
      });

    const spray = (radius: number): void => {
      const n = Math.round(5 + radius * 1.4);
      const a0 = Math.random() * TAU;
      for (let i = 0; i < n; i++) {
        const a = a0 + (i / n) * TAU + (Math.random() - 0.5) * 0.3;
        const x = pedestalTop.x + Math.cos(a) * radius;
        const z = pedestalTop.z + Math.sin(a) * radius;
        if (Math.abs(x) > TABLE.maxX - 0.3 || z < TABLE.minZ + 0.3 || z > TABLE.chamferZ - 0.1) continue;
        const dir = [Math.cos(a), 0.9, Math.sin(a)] as const;
        fx.burst({
          count: 2,
          at: [x, 0.3, z],
          spread: [0.2, 0.08, 0.2],
          velocity: { dir, cone: 0.35, speed: [1.2, 2.4] },
          life: [0.45, 0.75],
          size: [0.16, 0.32],
          endScale: 2.1,
          color: [FOAM, FOAM, SEA_PALE],
          drag: 2.4,
          gravity: 0.8,
          shape: 'smoke',
          blend: 'alpha',
          intensity: 0.7,
        });
        fx.burst({
          count: 3,
          at: [x, 0.32, z],
          spread: [0.15, 0.05, 0.15],
          velocity: { dir, cone: 0.45, speed: [2.2, 4.4] },
          life: [0.4, 0.7],
          size: [0.03, 0.055],
          color: [SPRAY, FOAM],
          drag: 0.8,
          gravity: 9,
          shape: 'dot',
          stretch: 0.03,
          blend: 'alpha',
          intensity: 0.9,
        });
      }
    };

    const splash = (r: Rider): void => {
      const p = r.p0;
      fx.burst({
        count: 14,
        at: [p.x, 0.16, p.z],
        spread: [0.45, 0.04, 0.7],
        velocity: { dir: [0, 1, 0], cone: 0.55, speed: [2.2, 4.6] },
        life: [0.45, 0.8],
        size: [0.03, 0.06],
        color: [SPRAY, FOAM],
        drag: 0.7,
        gravity: 9.5,
        shape: 'dot',
        stretch: 0.03,
        blend: 'alpha',
        intensity: 0.95,
      });
      fx.burst({
        count: 5,
        at: [p.x, 0.2, p.z],
        ring: { radius: [0.5, 0.8] },
        velocity: { radial: [0.6, 1.4], dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.8] },
        life: [0.5, 0.8],
        size: [0.2, 0.36],
        endScale: 2,
        color: [FOAM, SEA_PALE],
        drag: 2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.6,
      });
    };

    /* ════ ACT I · PRESAGIO ═══════════════════════════════════════════════════════════════════ */

    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.74, key: 0.18, duration: 0.35 });
    tl.call(() => {
      rig.breathing = 0.15;
      fx.key({ color: SEA_PALE, angle: 0.2, duration: 0.3 });
      fx.pedestalGlow(SEA_DEEP, 0.8, 0.3);
      fx.post('saturation', 0.82, 0.4);
      fx.edgeGlow(SEA_DEEP, 0.22, 0.4);
      // a low warm lamp over the dish, nothing else lit
      fx.light([CUP_AT[0] + 0.25, 0.85, CUP_AT[2] + 0.45], { color: '#FFE2BE', intensity: 2.4, attack: 0.25, duration: 2.0, distance: 2.2, ease: 'expo.in' });
    }, [], 0);

    /* S1 · the sakazuki: something enormous is walking */
    c.shot(0, SAKE_A, { to: SAKE_B, hold: T_S2, ease: 'sine.inOut' });
    // typed 0.22–0.92, held, gone by ~1.80: the band is clear before the cut-in slides in at 1.84
    c.caption(0.22, {
      speaker: 'Edward Newgate',
      line: 'Il One Piece… esiste!',
      original: 'ワンピースは実在する!!',
      cps: 30,
      hold: 0.66,
    });
    const THUMP_AMP = [0.35, 0.6, 1.0] as const;
    T_THUMPS.forEach((t, i) => {
      const w = cup.waves[i]!;
      const a = THUMP_AMP[i]!;
      tl.fromTo(w.age, { value: 0 }, { value: 1.4, duration: 1.4, ease: 'none', immediateRender: false }, t);
      tl.fromTo(w.amp, { value: a }, { value: 0, duration: 1.2, ease: 'power1.out', immediateRender: false }, t);
      // the dish hops on the basalt
      tl.to(cup.group.position, { y: CUP_AT[1] + 0.012 + 0.02 * a, duration: 0.05, ease: 'power2.out' }, t);
      tl.to(cup.group.position, { y: CUP_AT[1], duration: 0.12, ease: 'bounce.out' }, t + 0.05);
      tl.to(cup.group.rotation, { z: (i % 2 ? -1 : 1) * 0.03 * a, duration: 0.05, ease: 'power2.out' }, t);
      tl.to(cup.group.rotation, { z: 0, duration: 0.18, ease: 'elastic.out(1, 0.45)' }, t + 0.05);
      tl.call(() => {
        fx.sfx('mythic_rumble', { volume: 0.26 + a * 0.3, rate: 0.55 + i * 0.04 });
        if (i > 0) fx.sfx('stat_tick', { volume: 0.1 + a * 0.08, rate: 0.5 + i * 0.05 });
        fx.shake(0.05 + a * 0.1);
        fx.haze(SEA, 0.25 + a * 0.3, 0.7);
        fx.pedestalKick(4 + a * 6, 0.5);
      }, [], t);
    });
    tl.to(deck, { buzz: 0.6, duration: 0.05 }, T_THUMPS[2]);
    tl.to(deck, { buzz: 0, duration: 0.25 }, T_THUMPS[2] + 0.05);
    // the third step throws a crown of sake out of the dish
    tl.call(() => {
      fx.burst({
        count: 26,
        at: cupTop,
        ring: { radius: [0.03, 0.09] },
        velocity: { radial: [0.2, 0.6], dir: [0, 1, 0], cone: 0.3, speed: [1.1, 2.0] },
        life: [0.45, 0.7],
        size: [0.01, 0.022],
        color: [SAKE, '#FFF6E6'],
        gravity: 9,
        drag: 0.4,
        shape: 'dot',
        stretch: 0.02,
        blend: 'alpha',
        intensity: 1.3,
      });
    }, [], T_THUMPS[2] + 0.02);

    /* S2 · the giant rises out of the sea; the quake bubble swells in front of the empty pedestal */
    c.shot(T_S2, RISE_A, { to: RISE_B, hold: T_S3 - T_S2, ease: 'power2.inOut' });
    c.blackout(T_S2, { ambience: 0.08, exposure: 0.8, key: 0.35, duration: 0.25 });
    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.4, rate: 0.55 });
      fx.sfx('card_whoosh', { volume: 0.25, rate: 0.5, delay: 0.1 });
      fx.haze(SEA, 0.8, 1.4);
      fx.edgeGlow(SEA, 0.3, 0.5);
      fx.key({ color: SEA_PALE, intensity: 0.45, duration: 0.4 });
      // sea mist rolling at the foot of the giant
      fx.burst({
        count: 14,
        at: [GIANT_AT[0], 0.6, GIANT_AT[2] + 0.6],
        spread: [3.2, 0.3, 0.4],
        velocity: { dir: [0, 1, 0.2], cone: 0.5, speed: [0.3, 0.8] },
        life: [0.9, 1.3],
        size: [0.8, 1.5],
        endScale: 1.8,
        color: [SEA_PALE, FOAM, '#5D7E99'],
        drag: 1.4,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.3,
      });
    }, [], T_S2);
    tl.set(giant.opacity, { value: 0.95 }, T_RISE);
    tl.fromTo(giant.rise, { value: 0 }, { value: 1, duration: 0.9, ease: 'power2.out', immediateRender: false }, T_RISE);
    tl.fromTo(giant.rim, { value: 0.3 }, { value: 1, duration: 0.9, ease: 'power1.in', immediateRender: false }, T_RISE);
    tl.call(() => {
      fx.light([GIANT_AT[0], 4.2, GIANT_AT[2] + 1.2], { color: SEA_PALE, intensity: 10, attack: 0.5, duration: 1.6, distance: 9, ease: 'power1.in' });
    }, [], T_RISE + 0.1);
    // the quake bubble: a white crackling sphere of pressure, the air drawn into it
    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.5, rate: 0.7 });
      fx.light(cc, { color: SEA_PALE, intensity: 12, attack: 0.8, duration: 0.15, distance: 6 });
      fx.stream({
        rate: 90,
        duration: 0.8,
        count: 0,
        at: cc,
        ring: { radius: [1.1, 1.9], axis: 'z' },
        velocity: { radial: [-3.6, -2.2] },
        life: [0.36, 0.46],
        size: [0.016, 0.036],
        color: [WHITE_HOT, SEA_PALE, PALE_GOLD],
        drag: 0.5,
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.2,
      });
    }, [], T_BUBBLE);
    tl.to(bub, { s: 0.46, duration: T_P1 - T_BUBBLE - 0.05, ease: 'power2.in' }, T_BUBBLE);
    tl.to(bub, { buzz: 1, duration: 0.6, ease: 'none' }, T_BUBBLE);
    tl.to(deck, { buzz: 1, duration: 0.7, ease: 'power1.in' }, T_BUBBLE + 0.1);
    tl.to(deck, { pull: 1, duration: T_P1 - T_BUBBLE, ease: 'power2.in' }, T_BUBBLE);
    tl.fromTo(bubble.inten, { value: 0 }, { value: 2.4, duration: 0.7, ease: 'power1.in', immediateRender: false }, T_BUBBLE);
    tl.set(cup.group, { visible: false }, T_S3);
    tl.set(cup.shine, { value: 0 }, T_S3);

    /* ════ ACT II · MANIFESTAZIONE ═══════════════════════════════════════════════════════════ */

    /* S3 · GURA GURA — the face in the cut-in, then he punches the air */
    c.shot(T_S3, FRONT_A, { to: FRONT_B, hold: T_S4 - T_S3, ease: 'power1.inOut' });
    tl.call(() => fx.key({ color: WHITE_HOT, intensity: 0.5, angle: 0.22, duration: 0.2 }), [], T_S3);
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.45, rate: 0.78 });
      fx.sfx('clash_standoff', { volume: 0.35, rate: 0.8 });
    }, [], T_CUTIN);
    c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.125,
      from: 'left',
      y: 0.755,
      height: 0.22,
      slant: 5,
      window: 0.36,
      windowX: 0.36,
      label: 'GURA\nGURA',
      sublabel: 'gura gura no mi · frutto tremor-tremor',
      labelFont: 'display',
      colorA: SEA_DEEP,
      colorB: BONE,
      in: 0.13,
      hold: 0.32,
      out: 0.12,
      seed: 11,
    });
    // the moustache flashes white as he grins
    tl.to(giant.flash, { value: 0.25, duration: 0.08 }, T_CUTIN + 0.1);
    tl.to(giant.flash, { value: 0, duration: 0.3 }, T_CUTIN + 0.18);

    // PUNCH #1 — the air cracks like glass; the giant throws his weight into it
    tl.to(bub, { s: 0.26, duration: 0.05, ease: 'power3.in' }, T_P1 - 0.05);
    tl.to(gBase, { z: GIANT_AT[2] - 0.5, s: 0.97, duration: 0.12, ease: 'power2.out' }, T_P1 - 0.14);
    tl.to(gBase, { z: GIANT_AT[2] + 1.1, s: 1.07, duration: 0.05, ease: 'power4.out' }, T_P1 - 0.02);
    tl.to(gBase, { z: GIANT_AT[2], s: 1, duration: 0.6, ease: 'power2.inOut' }, T_P1 + 0.12);
    tl.call(() => {
      fx.sfx('mythic_punch', { volume: 0.9, rate: 0.82 });
      fx.sfx('mythic_glass', { volume: 0.85, rate: 0.86 });
      fx.sfx(quakeKey, { volume: 1 });
      fx.hitStop(0.09, 0.05);
      fx.flash(WHITE_HOT, 0.04, 0.14);
      fx.shock(cc, { strength: 0.045, radius: 0.95, duration: 0.6 });
      fx.shake(0.6);
      fx.fov(-4);
      fx.post('chroma', 0.014, 0.02);
      fx.light(cc, { color: WHITE_HOT, intensity: 16, duration: 0.6, distance: 11 });
      fx.key({ color: WHITE_HOT, intensity: 0.9, angle: 0.3, duration: 0.04 });
      fx.ambience(0.2, 0.04);
      fx.pedestalKick(30, 1.6);
      fx.haze(SEA_PALE, 0.1, 0.6);
      fx.shockwave(cc, { color: BONE, radius: 2.6, duration: 0.5, facing: 'z', intensity: 1.2, thickness: 0.05 });
      // splinters of air flung out along the pane, sparks at the lens
      fx.burst({
        count: 36,
        at: cc,
        ring: { radius: [0.05, 0.25], axis: 'z' },
        velocity: { radial: [3, 7], dir: [0, 0, 1], cone: 0.9, speed: [0.5, 1.5] },
        life: [0.25, 0.55],
        size: [0.03, 0.07],
        color: [WHITE_HOT, SEA_PALE],
        drag: 2.2,
        gravity: 2,
        shape: 'shard',
        solid: 'glass',
        spin: [-12, 12],
        intensity: 2.6,
      });
      fx.burst({
        count: 30,
        at: cc,
        spread: 0.05,
        velocity: { dir: [0, 0, 1], cone: Math.PI * 0.6, speed: [3, 8] },
        life: [0.15, 0.35],
        size: [0.02, 0.045],
        color: [WHITE_HOT, PALE_GOLD],
        drag: 2,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.2,
      });
    }, [], T_P1);
    c.flare(T_P1, cc, { color: '#E9F3FF', width: 9, height: 0.7, in: 0.03, out: 0.55, peak: 0.6 });
    tl.set(bub, { buzz: 0 }, T_P1);
    tl.set(deck, { buzz: 0, pull: 0 }, T_P1);
    // the bubble pops into the crack on the frame of impact (a tween here would hang through the hit-stop)
    tl.set(bub, { s: 0.001 }, T_P1 + 0.002);
    tl.set(bubble.inten, { value: 0 }, T_P1 + 0.002);
    tl.to(giant.flash, { value: 0.06, duration: 0.02 }, T_P1);
    tl.to(giant.flash, { value: 0, duration: 0.4, ease: 'power2.out' }, T_P1 + 0.03);
    tl.to(giant.warp, { value: 0.8, duration: 0.05 }, T_P1);
    tl.to(giant.warp, { value: 0.15, duration: 0.8, ease: 'power2.out' }, T_P1 + 0.06);
    // the web races outwards from the impact point
    tl.set(pane.inten, { value: 1.3 }, T_P1);
    tl.set(pane.core, { value: 0.7 }, T_P1);
    tl.fromTo(pane.grow, { value: 0.04 }, { value: 0.82, duration: 0.14, ease: 'expo.out', immediateRender: false }, T_P1);
    tl.to(pane.inten, { value: 1.0, duration: 0.3, ease: 'power2.out' }, T_P1 + 0.06);
    tl.to(pane.core, { value: 0.55, duration: 0.4, ease: 'power2.out' }, T_P1 + 0.06);
    tl.fromTo(pane.sheen, { value: -1.6 }, { value: 1.6, duration: 0.5, ease: 'power1.inOut', immediateRender: false }, T_P1 + 0.2);
    tl.call(() => {
      fx.post('chroma', 0, 0.35);
      fx.ambience(0.16, 0.4);
      fx.key({ color: SEA_PALE, intensity: 0.75, angle: 0.24, duration: 0.4 });
    }, [], T_P1 + 0.04);

    // «the sea tilts»: the world rolls like a ship's deck, the key lamp swings like a lantern
    tl.call(() => {
      rig.dutch(0.17, 0.26, 'power2.out');
      fx.key({ aim: [-2.4, 0, -0.4] });
      fx.sfx('vfx_stealth', { volume: 0.4, rate: 0.5 });
    }, [], T_TILT);
    tl.call(() => {
      rig.dutch(-0.12, 0.34, 'sine.inOut');
      fx.key({ aim: [2.0, 0, -0.7] });
    }, [], T_TILT + 0.28);
    tl.call(() => {
      rig.dutch(0.07, 0.3, 'sine.inOut');
      fx.key({ aim: [-0.8, 0.2, -0.5] });
    }, [], T_TILT + 0.64);
    tl.call(() => {
      rig.dutch(-0.03, 0.26, 'sine.inOut');
      fx.key({ aim: pedestalTop });
    }, [], T_TILT + 0.96);
    for (const r of riders) {
      const lag = r.d * 0.022;
      tl.to(r.s, { roll: -ROLL_A, duration: 0.26, ease: 'power2.out' }, T_TILT + lag);
      tl.to(r.s, { roll: ROLL_A * 0.75, duration: 0.34, ease: 'sine.inOut' }, T_TILT + 0.28 + lag);
      tl.to(r.s, { roll: -ROLL_A * 0.4, duration: 0.3, ease: 'sine.inOut' }, T_TILT + 0.64 + lag);
      tl.to(r.s, { roll: 0, duration: 0.26, ease: 'power2.out' }, T_TILT + 0.96 + lag);
    }

    /* S4 · KAISHIN — the foam ring rolls across the whole table (high crane, the deck rolling under it) */
    c.shot(T_S4, CRANE_A, { to: CRANE_B, hold: T_S5 - T_S4, ease: 'sine.out' });
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.55 });
      fx.sfx(quakeKey, { volume: 0.5, rate: 0.72, delay: 0.05 });
      fx.light([pedestalTop.x, 0.45, pedestalTop.z + 0.4], { color: SEA, intensity: 26, duration: 0.9, distance: 12 });
      fx.shockwave([pedestalTop.x, 0.05, pedestalTop.z], {
        color: SEA_PALE,
        radius: 5.5,
        duration: 0.8,
        facing: 'y',
        intensity: 1.4,
        thickness: 0.03,
      });
      // the sea bursts out from under the pedestal
      fx.burst({
        count: 30,
        at: [pedestalTop.x, 0.12, pedestalTop.z],
        ring: { radius: [1.3, 1.45] },
        velocity: { radial: [1.5, 3], dir: [0, 1, 0], cone: 0.4, speed: [1.2, 2.6] },
        life: [0.5, 0.85],
        size: [0.18, 0.36],
        endScale: 2.2,
        color: [FOAM, FOAM, SEA_PALE],
        drag: 2.2,
        gravity: 1.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.75,
      });
    }, [], T_WAVE);
    tl.to(pane.inten, { value: 0.3, duration: 0.1 }, T_S4);
    tl.set(foam.alive, { value: 1 }, T_WAVE);
    tl.fromTo(foam.front, { value: WAVE_R0 }, { value: WAVE_R1, duration: WAVE_DUR, ease: 'power1.out', immediateRender: false }, T_WAVE);
    tl.fromTo(foam.amp, { value: 0 }, { value: 0.5, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_WAVE);
    tl.to(foam.amp, { value: 0.16, duration: WAVE_DUR - 0.12, ease: 'power1.in' }, T_WAVE + 0.12);
    tl.to(foam.alive, { value: 0, duration: 0.32, ease: 'power1.in' }, T_WAVE + WAVE_DUR - 0.2);
    for (const radius of SPRAY_RADII) tl.call(() => spray(radius), [], T_WAVE + waveArrival(radius));
    for (const r of riders) {
      const a = T_WAVE + waveArrival(r.d);
      tl.to(r.s, { heave: 0.28, duration: 0.11, ease: 'power2.out' }, a);
      tl.to(r.s, { heave: 0, duration: 0.42, ease: 'bounce.out' }, a + 0.11);
      tl.call(() => splash(r), [], a);
    }
    riders
      .map((r) => T_WAVE + waveArrival(r.d))
      .sort((x, y) => x - y)
      .slice(0, 3)
      .forEach((t, i) => tl.call(() => fx.sfx('card_place', { volume: 0.42 - i * 0.08, rate: 0.82 + i * 0.1 }), [], t));
    // slow motion on the crest as it runs under the first slabs
    c.ramp(T_RAMP1, 0.4, { in: 0.08, hold: 0.32, out: 0.25 });

    /* S5 · PUNCH #2 — the pane shatters and the slab breaks through it */
    c.shot(T_S5, LOW_A, { to: LOW_B, hold: T_P2 - T_S5, ease: 'power2.in', roll: -0.05, rollTo: 0.02 });
    tl.call(() => {
      fx.sfx('clash_crack', { volume: 0.55, rate: 0.78 });
      fx.light(cc, { color: WHITE_HOT, intensity: 18, duration: 0.3, distance: 7 });
      fx.burst({
        count: 10,
        at: cc,
        spread: [0.7, 0.7, 0.02],
        velocity: { dir: [0, -1, 0.3], cone: 0.4, speed: [0.3, 0.9] },
        life: [0.5, 0.9],
        size: [0.015, 0.03],
        color: [WHITE_HOT, SEA_PALE],
        gravity: 3,
        shape: 'shard',
        spin: [-8, 8],
        intensity: 2,
      });
    }, [], T_CREAK);
    tl.fromTo(pane.grow2, { value: 0 }, { value: 1, duration: 0.24, ease: 'power3.out', immediateRender: false }, T_CREAK);
    tl.to(pane.grow, { value: 0.97, duration: 0.24, ease: 'power3.out' }, T_CREAK);
    tl.to(pane.inten, { value: 2.0, duration: 0.04 }, T_CREAK);
    tl.to(pane.inten, { value: 1.4, duration: 0.12 }, T_CREAK + 0.04);

    tl.call(() => {
      fx.sfx('mythic_charge', { volume: 0.45, rate: 1.15 });
      fx.key({ color: WHITE_HOT, intensity: 0.65, angle: 0.15, duration: 0.14 });
      fx.ambience(0.08, 0.14);
      fx.burst({
        count: 30,
        at: cc,
        ring: { radius: [0.9, 1.4], axis: 'z' },
        velocity: { radial: [-5, -3.5] },
        life: [0.18, 0.24],
        size: [0.016, 0.034],
        color: [WHITE_HOT, PALE_GOLD],
        drag: 0.5,
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.4,
      });
    }, [], T_CHARGE2);
    tl.to(bub, { s: 0.3, duration: 0.14, ease: 'power2.in' }, T_CHARGE2);
    tl.to(bub, { buzz: 1.4, duration: 0.14, ease: 'none' }, T_CHARGE2);
    tl.to(deck, { buzz: 1.3, duration: 0.16, ease: 'power1.in' }, T_CHARGE2);
    tl.to(bubble.inten, { value: 2.6, duration: 0.14, ease: 'power1.in' }, T_CHARGE2);
    tl.to(pane.inten, { value: 2.2, duration: 0.17, ease: 'power2.in' }, T_CHARGE2);
    tl.to(gBase, { z: GIANT_AT[2] - 0.6, s: 0.96, duration: 0.16, ease: 'power2.out' }, T_P2 - 0.18);
    tl.to(gBase, { z: GIANT_AT[2] + 1.3, s: 1.09, duration: 0.05, ease: 'power4.out' }, T_P2 - 0.02);
    tl.to(gBase, { z: GIANT_AT[2] + 0.4, s: 1.03, duration: 0.4, ease: 'power2.out' }, T_P2 + 0.06);

    tl.to(bub, { s: 0.2, duration: 0.04, ease: 'power3.in' }, T_P2 - 0.04);
    tl.call(() => {
      fx.sfx('mythic_punch', { volume: 1 });
      fx.sfx('mythic_glass', { volume: 1, rate: 1.04 });
      fx.sfx('mythic_explosion', { volume: 0.45, rate: 0.78 });
      fx.sfx(quakeKey, { volume: 0.7, rate: 0.84, delay: 0.04 });
      fx.hitStop(0.11, 0.04);
      fx.flash(WHITE_HOT, 0.05, 0.16);
      fx.shock(cc, { strength: 0.035, radius: 1.1, duration: 0.6 });
      fx.shake(0.9);
      fx.fov(-5);
      fx.post('chroma', 0.009, 0.02);
      fx.post('saturation', 1.05, 0.3);
      fx.light(cc, { color: WHITE_HOT, intensity: 20, duration: 0.7, distance: 13 });
      fx.light([pedestalTop.x, 0.6, pedestalTop.z + 0.6], { color: PALE_GOLD, intensity: 24, duration: 1.0, distance: 14 });
      fx.ambience(0.2, 0.04);
      fx.key({ color: mixHex(WHITE_HOT, PALE_GOLD, 0.35), intensity: 1.25, angle: 0.34, duration: 0.05 });
      fx.pedestalGlow(PALE_GOLD, 4, 0.04);
      fx.pedestalKick(45, 2);
      fx.haze(PALE_GOLD, 0.1, 0.7);
      rig.kick(0, -0.05, -0.12);
      fx.shockwave(cc, { color: WHITE_HOT, radius: 3.4, duration: 0.55, facing: 'z', intensity: 1.3, thickness: 0.04 });
      fx.shockwave([pedestalTop.x, 0.04, pedestalTop.z], {
        color: SEA_PALE,
        radius: 6.5,
        duration: 0.85,
        facing: 'y',
        intensity: 1.6,
        thickness: 0.03,
      });
      shards.shatter(cc, PANE * 0.42);
      // glass powder and sparks
      fx.burst({
        count: 70,
        at: cc,
        spread: [0.9, 0.9, 0.05],
        velocity: { dir: [0, 0.2, 1], cone: 1.0, speed: [1.5, 5] },
        life: [0.4, 0.9],
        size: [0.015, 0.04],
        color: [WHITE_HOT, SEA_PALE, BONE],
        drag: 1.4,
        gravity: 5,
        shape: 'shard',
        solid: 'glass',
        spin: [-14, 14],
        intensity: 2.4,
      });
      fx.burst({
        count: 50,
        at: cc,
        spread: 0.08,
        velocity: { dir: [0, 0, 1], cone: Math.PI * 0.55, speed: [4, 10] },
        life: [0.14, 0.34],
        size: [0.02, 0.045],
        color: [WHITE_HOT, PALE_GOLD],
        drag: 1.8,
        shape: 'spark',
        stretch: 0.08,
        hot: 1,
        intensity: 3.4,
      });
      slab.pulse(2.2, 0.6);
      slab.sweep(0.4, 2.2);
    }, [], T_P2);
    tl.set(bub, { buzz: 0 }, T_P2);
    tl.set(deck, { buzz: 0 }, T_P2);
    tl.set(bub, { s: 0.001 }, T_P2 + 0.002);
    tl.set(bubble.inten, { value: 0 }, T_P2 + 0.002);
    tl.set(pane.inten, { value: 0 }, T_P2);
    tl.set(pane.core, { value: 0 }, T_P2);
    tl.set(shards.opacity, { value: 0.85 }, T_P2);
    tl.to(shards.opacity, { value: 0.75, duration: 0.4 }, T_P2 + 0.05);
    tl.to(shards.opacity, { value: 0, duration: 0.3, ease: 'power1.in' }, T_S6 - 0.05);
    tl.to(giant.flash, { value: 0.08, duration: 0.02 }, T_P2);
    tl.to(giant.flash, { value: 0, duration: 0.45, ease: 'power2.out' }, T_P2 + 0.03);
    tl.to(giant.warp, { value: 1, duration: 0.05 }, T_P2);
    // the whole table kicks
    tl.to(deck, { kick: 0.18, duration: 0.07, ease: 'power2.out' }, T_P2 + 0.002);
    tl.to(deck, { kick: 0, duration: 0.34, ease: 'bounce.out' }, T_P2 + 0.072);
    // crash in through the falling glass
    c.move(T_P2 + 0.02, orbit({ yaw: -10, pitch: 1, dist: 2.75, target: [0, 1.5, -0.5], fov: 44 }), 0.3, 'expo.out');
    tl.call(() => {
      fx.post('chroma', 0, 0.4);
      fx.ambience(0.24, 0.5);
    }, [], T_P2 + 0.06);
    c.ramp(T_RAMP2, 0.3, { in: 0.05, hold: 0.24, out: 0.3 });
    c.stamp(T_P2 + 0.03, { text: 'ドン!!', font: 'cjk', x: 0.8, y: 0.34, size: 0.22, rotate: -9, color: '#E0262E', enter: 'slam', hold: 0.27, out: 0.12 });
    // the slab punches through the pane from behind
    reveal(ctx, tl, T_P2);
    enterFrom(ctx, tl, T_P2, { offset: [0, -0.05, -1.1], rot: [0.32, 0, 0.06], scale: 0.82, duration: 0.34, ease: 'expo.out' });
    squash(ctx, tl, T_P2 + 0.05, 0.08, 0.3);
    rattle(ctx, tl, T_P2 + 0.36, 0.022, 0.24, 6);

    /* S6 · MURAKUMOGIRI — the giant sinks into the haze, a pale sun rises, the bisento sweeps across it */
    tl.to(giant.rise, { value: 0.25, duration: 0.3, ease: 'power2.in' }, T_GIANT_OUT);
    tl.to(giant.opacity, { value: 0, duration: 0.3, ease: 'power1.in' }, T_GIANT_OUT + 0.05);
    tl.set(giant.mesh, { visible: false }, T_GIANT_OUT + 0.36);
    c.shot(T_S6, SWEEP_A, { to: SWEEP_B, hold: T_S7 - T_S6, ease: 'sine.inOut', roll: 0.04, rollTo: -0.02 });
    tl.call(() => {
      fx.ambience(0.14, 0.3);
      fx.key({ color: mixHex(BONE, PALE_GOLD, 0.3), intensity: 1.0, angle: 0.26, duration: 0.3, aim: pedestalTop });
      fx.edgeGlow(PALE_GOLD, 0.14, 0.4);
      fx.light(sunAt, { color: PALE_GOLD, intensity: 16, attack: 0.18, duration: 0.6, distance: 8 });
    }, [], T_S6);
    tl.fromTo(sun.inten, { value: 0 }, { value: 0.75, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_S6);
    tl.to(sun.inten, { value: 0, duration: 0.16, ease: 'power1.in' }, T_S7);
    tl.fromTo(bis.ink, { value: 0 }, { value: 0.94, duration: 0.05, immediateRender: false }, T_SWEEP);
    tl.fromTo(bis.rim, { value: 0 }, { value: 2.6, duration: 0.05, immediateRender: false }, T_SWEEP);
    tl.fromTo(
      bis.pivot.rotation,
      { z: SWEEP_FROM },
      { z: SWEEP_TO, duration: SWEEP_DUR, ease: 'power2.inOut', immediateRender: false },
      T_SWEEP,
    );
    tl.to(bis.ink, { value: 0, duration: 0.12, ease: 'power1.in' }, T_SWEEP + SWEEP_DUR - 0.04);
    tl.to(bis.rim, { value: 0, duration: 0.12, ease: 'power1.in' }, T_SWEEP + SWEEP_DUR - 0.04);
    let stopTip: ((fade?: number) => void) | null = null;
    let stopMid: ((fade?: number) => void) | null = null;
    tl.call(() => {
      stopTip = fx.trail(bis.tip, { color: WHITE_HOT, width: 0.26, length: 26, intensity: 2.8 });
      stopMid = fx.trail(bis.mid, { color: PALE_GOLD, width: 0.14, length: 20, intensity: 1.8 });
      fx.sfx('mythic_sword_draw', { volume: 0.8, rate: 0.82 });
      fx.sfx('card_whoosh', { volume: 0.65, rate: 0.62, delay: 0.08 });
    }, [], T_SWEEP);
    // the top of the swing: the wind tears white motes off the blade
    tl.call(() => {
      bis.tip.getWorldPosition(tmp);
      fx.burst({
        count: 24,
        at: tmp,
        spread: 0.2,
        velocity: { dir: [-1, -0.2, 0.3], cone: 0.6, speed: [1.5, 3.5] },
        life: [0.3, 0.6],
        size: [0.015, 0.035],
        color: [WHITE_HOT, PALE_GOLD],
        drag: 2,
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.4,
      });
      fx.shake(0.15);
    }, [], T_SWEEP + SWEEP_DUR * 0.5);
    tl.call(() => {
      stopTip?.(0.25);
      stopMid?.(0.2);
    }, [], T_SWEEP + SWEEP_DUR);
    // the slab sways in the bisento's wind
    tl.to(slab.body.rotation, { y: 0.11, z: -0.035, duration: 0.16, ease: 'power2.out' }, T_SWEEP + 0.12);
    tl.to(slab.body.rotation, { y: 0, z: 0, duration: 0.42, ease: 'elastic.out(1, 0.5)' }, T_SWEEP + 0.28);

    /* ════ ACT III · HERO FRAME ══════════════════════════════════════════════════════════════ */

    /* S7 · the flag: the crescent is brushed behind the slab, the hero frame, then the laugh */
    c.shot(T_S7, HERO_A, { to: HERO_B, hold: T_SETTLE - T_S7 + 0.15, ease: 'power2.inOut', roll: 0, rollTo: 0 });
    c.lightsUp(T_S7, { ambience: 0.3, exposure: 0.92, key: 1.0, duration: 0.2 });
    tl.call(() => {
      fx.sfx('rarity_epic', { volume: 0.5, rate: 0.8 });
      fx.light(emb, { color: PALE_GOLD, intensity: 10, attack: 0.1, duration: 0.6, distance: 8 });
      fx.pedestalGlow(GOLD, 3.2, 0.3);
    }, [], T_EMBLEM);
    tl.set(crescent.inten, { value: 1.8 }, T_EMBLEM);
    tl.fromTo(crescent.draw, { value: 0 }, { value: 1, duration: 0.26, ease: 'power2.out', immediateRender: false }, T_EMBLEM);
    tl.to(crescent.inten, { value: 1.3, duration: 0.1, ease: 'power1.out' }, T_EMBLEM + 0.26);
    tl.to(crescent.inten, { value: 0, duration: 0.34, ease: 'power1.in' }, T_WARM + 0.02);
    tl.set(cross.inten, { value: 1.6 }, T_EMBLEM + 0.08);
    tl.fromTo(cross.draw, { value: 0 }, { value: 1, duration: 0.3, ease: 'power2.out', immediateRender: false }, T_EMBLEM + 0.08);
    tl.to(cross.inten, { value: 0.85, duration: 0.2, ease: 'power1.out' }, T_EMBLEM + 0.38);
    tl.to(cross.inten, { value: 0, duration: 0.34, ease: 'power1.in' }, T_WARM);
    tl.call(() => {
      for (const sx of [-1, 1] as const) {
        tmp.set(emb.x + sx * 1.7, emb.y + 0.8, emb.z + 0.05);
        fx.burst({
          count: 10,
          at: tmp,
          spread: 0.12,
          velocity: { dir: [sx * 0.3, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
          life: [0.6, 1.0],
          size: [0.018, 0.034],
          color: [PALE_GOLD, WHITE_HOT],
          gravity: -0.4,
          drag: 0.8,
          shape: 'ember',
          intensity: 2.2,
        });
      }
    }, [], T_EMBLEM + 0.26);
    c.heroFrame(T_HERO, { color: '#E6B84C', flareColor: '#FFE7B8' });
    // the kit's hero flash (0.22) is held by its freeze and, over the gold flag, milks out the slab: soften it
    // (same timeline position, queued after the heroFrame call, so it overrides the kit's value)
    tl.call(() => fx.flash('#FFF4E0', 0.08, 0.3), [], T_HERO);

    // GU-RA-RA-RA: four staccato tremors, the table hops in rhythm
    c.stamp(T_LAUGH[0] - 0.02, { text: 'グララララ!', font: 'cjk', x: 0.8, y: 0.6, size: 0.085, rotate: 7, color: PALE_GOLD, enter: 'pop', hold: 0.42, out: 0.16 });
    T_LAUGH.forEach((t, i) => {
      tl.call(() => {
        fx.shake(0.1);
        fx.pedestalKick(7, 0.35);
        fx.sfx('card_place', { volume: 0.22, rate: 0.7 + i * 0.06 });
      }, [], t);
      tl.to(deck, { laugh: 0.05, duration: 0.03, ease: 'power2.out' }, t);
      tl.to(deck, { laugh: 0, duration: 0.04, ease: 'power2.in' }, t + 0.03);
      tl.to(slab.body.position, { y: 0.018, duration: 0.03, ease: 'power2.out' }, t);
      tl.to(slab.body.position, { y: 0, duration: 0.04, ease: 'power2.in' }, t + 0.03);
    });

    /* calm sea: warm light, settle */
    tl.call(() => {
      fx.ambience(0.42, 0.35);
      fx.key({ color: WARM_KEY, intensity: 1.15, angle: 0.28, duration: 0.35 });
      fx.edgeGlow(PALE_GOLD, 0, 0.4);
      fx.post('saturation', 1.0, 0.35);
      fx.pedestalGlow(GOLD, 2.2, 0.4);
    }, [], T_WARM);
    tl.call(() => {
      unRide?.();
      unRide = null;
      restoreRiders();
    }, [], T_DECK_END);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.call(() => {
      unAnim();
      for (const m of [cup.group, giant.mesh, bubble.mesh, pane.mesh, shards.mesh, foam.mesh, sun.mesh, crescent.mesh, cross.mesh, bis.pivot])
        fx.remove(m);
    }, [], T_END - 0.01);
    tl.to({}, { duration: 0.01 }, T_END - 0.01);
  },
};

export default guraGuraQuake;
