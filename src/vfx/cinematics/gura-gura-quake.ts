import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  abs,
  atan,
  cos,
  sin,
  dot,
  floor,
  fract,
  hash,
  length,
  max,
  min,
  mix,
  mod,
  smoothstep,
  step,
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
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { TABLE } from '../../engine/layout';
import { reveal, enterFrom, settle, squash, rattle, mixHex } from '../choreo';

/**
 * GURA GURA // MAREMOTO — Barbabianca (One Piece), the Tremor-Tremor Fruit. ~2.62 s (+0.45 s director prelude).
 *
 * 0.00  BONACCIA. The vault sinks into a sea-dark hush; a low, grazing "deck" shot across the table. In front of the
 *       pedestal a quake bubble swells — the white, crackling sphere that wraps Whitebeard's fist — buzzing, while
 *       the air (and every slab on the table) is drawn towards it.
 * 0.40  PUGNO #1 — he punches the AIR, and the air breaks like a pane of glass: a huge spiderweb fracture
 *       (spokes + staggered chords, warm-white crushed core) blooms on an invisible vertical pane above the
 *       pedestal. Hit-stop, flash, refraction ring, the quake's own rumble.
 * 0.44  IL MARE SI INCLINA — the world tilts: the camera rolls like a ship's deck (+, −, +, level), the key lamp
 *       swings like a lantern, every slab on the table rocks onto its edge with a lag that travels outwards.
 * 0.52  MAREMOTO — a ring of churning white foam over sea-blue water bursts out from under the pedestal and rolls
 *       across the whole table (a real displaced crest), throwing spray; each slab is heaved up as it passes.
 * 0.95  The air-glass creaks: the web keeps spreading, more rings snap in.
 * 1.12  A second bubble buzzes in the very centre of the fracture…
 * 1.28  PUGNO #2 — the pane SHATTERS: 84 glass shards blow at the lens and rain down glinting, and the slab
 *       punches through from behind; crash-in camera, the whole table kicks.
 * 1.50  MURAKUMOGIRI — a pale sun rises behind the slab and the bisento's silhouette (ink-black, rim-lit gold)
 *       sweeps a 230° arc across it, trailing a white crescent; the slab sways in its wind.
 * 1.88  The Jolly Roger homage: the white crescent moustache is brushed from its centre out to both horns,
 *       framing the slab, haloed in pale gold.
 * 1.98  GU-RA-RA-RA — four staccato micro-tremors (his laugh is the quake's own onomatopoeia): the table hops.
 * 2.22  Warm light returns, the emblem and the sun fade behind the portrait. Settle by 2.60.
 * (Real time runs ~0.2 s longer than the timeline because of the two hit-stops.)
 */

type FU = THREE.UniformNode<'float', number>;

/* palette: bone white, pale gold, sea blue */
const BONE = '#E8E2D0';
const GOLD = '#C9A33A';
const PALE_GOLD = '#F1D98A';
const WHITE_HOT = '#FFF7EA';
const SEA = '#2F79B5';
const SEA_PALE = '#A9CBE6';
const SEA_DEEP = '#0F3352';
const FOAM = '#F4F2EC';
const SPRAY = '#DCEAF4';
const INK = '#06080B';
const WARM_KEY = '#FFF0DA';

/* camera — the final pose looks down on the slab by > 15° so the tilted glass mirrors the dark table */
const DECK: CameraPose = { position: [2.5, 1.3, 6.5], target: [-0.25, 1.1, -0.6], fov: 46 };
const SHATTER: CameraPose = { position: [0.15, 2.65, 3.75], target: [0, 1.42, -0.55], fov: 40 };
const SWEEP: CameraPose = { position: [0, 2.35, 6.4], target: [0, 1.7, -1.2], fov: 47 };
const FINAL: CameraPose = { position: [0, 3.0, 5.05], target: [0, 1.4, -0.7], fov: 38 };

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_P1 = 0.4;
const T_TILT = 0.44;
const T_WAVE = 0.52;
const T_CREAK = 0.95;
const T_CHARGE2 = 1.12;
const T_P2 = 1.28;
const T_SWEEP = 1.5;
const SWEEP_DUR = 0.36;
const T_EMBLEM = 1.88;
const T_LAUGH = [1.98, 2.05, 2.12, 2.19] as const;
const T_WARM = 2.22;
const T_DECK_END = 2.34;
const T_SETTLE = 2.42;
const T_END = 2.62;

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

const guraGuraQuake: CinematicDef = {
  id: 'gura-gura-quake',
  title: 'GURA GURA // MAREMOTO',
  subtitle: 'Barbabianca — Gurararara! Un pugno, e il mondo si incrina.',
  owner: 'whitebeard',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const quakeKey = character.vfx.sfxKey || 'mythic_rumble';
    const clock = uniform(0);
    const tmp = new THREE.Vector3();
    /** Centre of the air-glass: just in front of where the slab will hover. */
    const cc = rest.position.clone().add(new THREE.Vector3(0, 0.1, 0.14));
    /** The emblem plane behind the slab, the sun just behind it, the bisento pivot just in front of it. */
    const emb = new THREE.Vector3(rest.position.x, rest.position.y - 0.07, rest.position.z - 1.55);
    const sunAt = emb.clone().add(new THREE.Vector3(0, 0.3, -0.08));
    const pivotAt = sunAt.clone().add(new THREE.Vector3(0, -0.05, 0.26));

    /* ── build everything up front (kept in the scene at zero intensity so pipelines compile now) ── */
    const bubble = makeBubble(fx, clock);
    bubble.mesh.position.copy(cc);
    const pane = makeAirCrack(fx, PANE);
    pane.mesh.position.copy(cc);
    const shards = new GlassShards(fx, 84);
    const foam = makeFoamRing(fx, clock, WAVE_R1 + 0.4);
    foam.mesh.position.set(pedestalTop.x, 0.015, pedestalTop.z);
    const sun = makeSun(fx, 6.2);
    sun.mesh.position.copy(sunAt);
    const crescent = makeCrescent(fx, 4.2, 2.6);
    crescent.mesh.position.copy(emb);
    const bis = makeBisento(fx);
    bis.pivot.position.copy(pivotAt);
    bis.pivot.rotation.z = SWEEP_FROM;

    const bub = { s: 0.001, buzz: 0 };
    const unAnim = fx.onUpdate((dt) => {
      clock.value += dt;
      const c = clock.value;
      const j = 1 + (Math.sin(c * 97) * 0.045 + Math.sin(c * 61 + 1.3) * 0.03) * bub.buzz;
      bubble.mesh.scale.setScalar(Math.max(0.001, bub.s * j));
      bubble.mesh.rotation.y += dt * 1.6;
      shards.update(dt);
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
    const deck = { kick: 0, laugh: 0, buzz: 0 };
    const qRoll = new THREE.Quaternion();
    let unRide: (() => void) | null = null;
    if (riders.length > 0)
      unRide = fx.onUpdate(() => {
        const c = clock.value;
        for (let i = 0; i < riders.length; i++) {
          const r = riders[i]!;
          const roll = r.s.roll;
          qRoll.setFromAxisAngle(Z_AXIS, roll);
          r.g.quaternion.copy(r.q0).premultiply(qRoll);
          const tremble = Math.sin(c * 83 + i * 1.7) * 0.012 * deck.buzz;
          r.g.position.set(
            r.p0.x,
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

    /* ── BEAT 1 · bonaccia: the bubble swells ─────────────────────────────── */

    tl.call(() => {
      void fx.cameraTo(DECK, { duration: 0.55, ease: 'power2.inOut' });
      fx.ambience(0.1, 0.35);
      fx.key({ color: SEA_PALE, intensity: 0.5, angle: 0.2, duration: 0.35 });
      fx.pedestalGlow(SEA, 2.2, 0.35);
      fx.edgeGlow(SEA, 0.28, 0.4);
      fx.post('saturation', 0.78, 0.4);
      fx.haze(SEA, 0.55, 1.2);
      fx.sfx('mythic_charge', { volume: 0.55, rate: 0.72 });
      fx.light(cc, { color: SEA_PALE, intensity: 14, attack: 0.36, duration: 0.15, distance: 6 });
      // the air is drawn into the fist
      fx.burst({
        count: 46,
        at: cc,
        ring: { radius: [1.1, 1.8], axis: 'z' },
        velocity: { radial: [-4.2, -2.6] },
        life: [0.32, 0.4],
        size: [0.018, 0.04],
        color: [WHITE_HOT, SEA_PALE, PALE_GOLD],
        drag: 0.6,
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.2,
        delay: [0, 0.12],
      });
    }, [], 0);
    tl.call(() => fx.shake(0.12), [], 0.22);
    tl.to(bub, { s: 0.42, duration: 0.32, ease: 'power2.in' }, 0.02);
    tl.to(bub, { buzz: 1, duration: 0.3, ease: 'none' }, 0.02);
    tl.to(deck, { buzz: 1, duration: 0.33, ease: 'power1.in' }, 0.05);
    tl.fromTo(bubble.inten, { value: 0 }, { value: 2.4, duration: 0.3, ease: 'power1.in', immediateRender: false }, 0.04);

    /* ── BEAT 2 · first punch: the air cracks ─────────────────────────────── */

    tl.to(bub, { s: 0.26, duration: 0.05, ease: 'power3.in' }, T_P1 - 0.05);
    tl.call(() => {
      fx.sfx('mythic_punch', { volume: 0.9, rate: 0.82 });
      fx.sfx('mythic_glass', { volume: 0.85, rate: 0.86 });
      fx.sfx(quakeKey, { volume: 1 });
      fx.hitStop(0.09, 0.05);
      fx.flash(WHITE_HOT, 0.5, 0.26);
      fx.shock(cc, { strength: 0.045, radius: 0.95, duration: 0.6 });
      fx.shake(0.6);
      fx.fov(-4);
      fx.post('chroma', 0.014, 0.02);
      fx.light(cc, { color: WHITE_HOT, intensity: 55, duration: 0.65, distance: 11 });
      fx.key({ color: WHITE_HOT, intensity: 1.5, angle: 0.3, duration: 0.04 });
      fx.ambience(0.34, 0.04);
      fx.pedestalKick(30, 1.6);
      fx.haze(BONE, 1.0, 0.9);
      fx.sphere(cc, { mode: 'shell', radius: 1.5, duration: 0.32, color: WHITE_HOT, intensity: 0.8 });
      fx.shockwave(cc, { color: BONE, radius: 2.6, duration: 0.5, facing: 'z', intensity: 3, thickness: 0.05 });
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
    tl.set(bub, { buzz: 0 }, T_P1);
    tl.set(deck, { buzz: 0 }, T_P1);
    tl.to(bub, { s: 0.001, duration: 0.06, ease: 'power2.in' }, T_P1 + 0.002);
    tl.to(bubble.inten, { value: 0, duration: 0.06 }, T_P1 + 0.002);
    // the web races outwards from the impact point
    tl.set(pane.inten, { value: 2.6 }, T_P1);
    tl.set(pane.core, { value: 1.6 }, T_P1);
    tl.fromTo(pane.grow, { value: 0.04 }, { value: 0.82, duration: 0.14, ease: 'expo.out', immediateRender: false }, T_P1);
    tl.to(pane.inten, { value: 1.35, duration: 0.3, ease: 'power2.out' }, T_P1 + 0.06);
    tl.to(pane.core, { value: 0.75, duration: 0.4, ease: 'power2.out' }, T_P1 + 0.06);
    tl.fromTo(pane.sheen, { value: -1.6 }, { value: 1.6, duration: 0.5, ease: 'power1.inOut', immediateRender: false }, 0.62);
    tl.call(() => {
      fx.post('chroma', 0, 0.35);
      fx.ambience(0.16, 0.4);
      fx.key({ color: SEA_PALE, intensity: 0.75, angle: 0.24, duration: 0.4 });
    }, [], T_P1 + 0.04);

    /* ── BEAT 3 · the world tilts like a ship's deck ───────────────────────── */

    tl.call(() => {
      rig.dutch(0.17, 0.26, 'power2.out');
      fx.key({ aim: [-2.4, 0, -0.4] });
    }, [], T_TILT);
    tl.call(() => {
      rig.dutch(-0.11, 0.3, 'sine.inOut');
      fx.key({ aim: [2.0, 0, -0.7] });
    }, [], T_TILT + 0.28);
    tl.call(() => {
      rig.dutch(0.05, 0.22, 'sine.inOut');
      fx.key({ aim: [-0.8, 0.2, -0.5] });
    }, [], T_TILT + 0.58);
    tl.call(() => {
      rig.dutch(0, 0.2, 'power2.out');
      fx.key({ aim: pedestalTop });
    }, [], T_TILT + 0.8);
    for (const r of riders) {
      const lag = r.d * 0.022;
      tl.to(r.s, { roll: -ROLL_A, duration: 0.26, ease: 'power2.out' }, T_TILT + lag);
      tl.to(r.s, { roll: ROLL_A * 0.7, duration: 0.3, ease: 'sine.inOut' }, T_TILT + 0.28 + lag);
      tl.to(r.s, { roll: -ROLL_A * 0.35, duration: 0.22, ease: 'sine.inOut' }, T_TILT + 0.58 + lag);
      tl.to(r.s, { roll: 0, duration: 0.2, ease: 'power2.out' }, T_TILT + 0.8 + lag);
    }

    /* ── BEAT 4 · maremoto: the foam ring rolls across the table ──────────── */

    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.55, rate: 0.62 });
      fx.sfx('card_whoosh', { volume: 0.5, rate: 0.55, delay: 0.05 });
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
        count: 26,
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
    tl.set(foam.alive, { value: 1 }, T_WAVE);
    tl.fromTo(foam.front, { value: WAVE_R0 }, { value: WAVE_R1, duration: WAVE_DUR, ease: 'power1.out', immediateRender: false }, T_WAVE);
    tl.fromTo(foam.amp, { value: 0 }, { value: 0.46, duration: 0.12, ease: 'power2.out', immediateRender: false }, T_WAVE);
    tl.to(foam.amp, { value: 0.16, duration: WAVE_DUR - 0.12, ease: 'power1.in' }, T_WAVE + 0.12);
    tl.to(foam.alive, { value: 0, duration: 0.32, ease: 'power1.in' }, T_WAVE + WAVE_DUR - 0.2);
    for (const radius of SPRAY_RADII) tl.call(() => spray(radius), [], T_WAVE + waveArrival(radius));
    // each slab is heaved as the crest passes under it
    for (const r of riders) {
      const a = T_WAVE + waveArrival(r.d);
      tl.to(r.s, { heave: 0.26, duration: 0.11, ease: 'power2.out' }, a);
      tl.to(r.s, { heave: 0, duration: 0.42, ease: 'bounce.out' }, a + 0.11);
      tl.call(() => splash(r), [], a);
    }
    riders
      .map((r) => T_WAVE + waveArrival(r.d))
      .sort((x, y) => x - y)
      .slice(0, 3)
      .forEach((t, i) => tl.call(() => fx.sfx('card_place', { volume: 0.42 - i * 0.08, rate: 0.82 + i * 0.1 }), [], t));

    /* ── BEAT 5 · the air-glass creaks, a second bubble buzzes ────────────── */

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
    tl.to(bub, { s: 0.3, duration: 0.12, ease: 'power2.in' }, T_CHARGE2);
    tl.to(bub, { buzz: 1.4, duration: 0.12, ease: 'none' }, T_CHARGE2);
    tl.to(deck, { buzz: 1.3, duration: 0.14, ease: 'power1.in' }, T_CHARGE2);
    tl.to(bubble.inten, { value: 2.6, duration: 0.12, ease: 'power1.in' }, T_CHARGE2);
    tl.to(pane.inten, { value: 2.2, duration: 0.15, ease: 'power2.in' }, T_CHARGE2);

    /* ── BEAT 6 · second punch: the pane shatters, the slab breaks through ── */

    tl.to(bub, { s: 0.2, duration: 0.04, ease: 'power3.in' }, T_P2 - 0.04);
    tl.call(() => {
      fx.sfx('mythic_punch', { volume: 1 });
      fx.sfx('mythic_glass', { volume: 1, rate: 1.04 });
      fx.sfx('mythic_explosion', { volume: 0.45, rate: 0.78 });
      fx.sfx(quakeKey, { volume: 0.6, rate: 0.84, delay: 0.04 });
      fx.hitStop(0.11, 0.04);
      fx.flash(WHITE_HOT, 0.75, 0.32);
      fx.shock(cc, { strength: 0.06, radius: 1.1, duration: 0.65 });
      fx.shake(0.9);
      fx.fov(-5);
      fx.post('chroma', 0.018, 0.02);
      fx.post('saturation', 1.05, 0.3);
      fx.light(cc, { color: WHITE_HOT, intensity: 85, duration: 0.8, distance: 13 });
      fx.light([pedestalTop.x, 0.6, pedestalTop.z + 0.6], { color: PALE_GOLD, intensity: 40, duration: 1.0, distance: 14 });
      fx.ambience(0.62, 0.04);
      fx.key({ color: mixHex(WHITE_HOT, PALE_GOLD, 0.35), intensity: 1.8, angle: 0.34, duration: 0.05 });
      fx.pedestalGlow(PALE_GOLD, 6, 0.04);
      fx.pedestalKick(45, 2);
      fx.haze(PALE_GOLD, 1.3, 1.0);
      rig.kick(0, -0.05, -0.12);
      fx.sphere(cc, { mode: 'shell', radius: 2.4, duration: 0.36, color: BONE, intensity: 0.7 });
      fx.shockwave(cc, { color: WHITE_HOT, radius: 3.4, duration: 0.55, facing: 'z', intensity: 3.4, thickness: 0.04 });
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
      slab.pulse(4, 0.6);
      slab.sweep(0.4, 2.2);
    }, [], T_P2);
    tl.set(bub, { buzz: 0 }, T_P2);
    tl.set(deck, { buzz: 0 }, T_P2);
    tl.to(bub, { s: 0.001, duration: 0.04 }, T_P2 + 0.002);
    tl.to(bubble.inten, { value: 0, duration: 0.04 }, T_P2 + 0.002);
    tl.set(pane.inten, { value: 0 }, T_P2);
    tl.set(pane.core, { value: 0 }, T_P2);
    tl.set(shards.opacity, { value: 1.6 }, T_P2);
    tl.to(shards.opacity, { value: 0.9, duration: 0.4 }, T_P2 + 0.05);
    tl.to(shards.opacity, { value: 0, duration: 0.35, ease: 'power1.in' }, 1.85);
    // the whole table kicks
    tl.to(deck, { kick: 0.16, duration: 0.07, ease: 'power2.out' }, T_P2 + 0.002);
    tl.to(deck, { kick: 0, duration: 0.34, ease: 'bounce.out' }, T_P2 + 0.072);
    // crash in through the falling glass
    tl.call(() => void fx.cameraTo(SHATTER, { duration: 0.24, ease: 'expo.out' }), [], T_P2 + 0.003);
    tl.call(() => {
      fx.post('chroma', 0, 0.4);
      fx.ambience(0.24, 0.5);
    }, [], T_P2 + 0.06);
    // the slab punches through the pane from behind
    reveal(ctx, tl, T_P2);
    enterFrom(ctx, tl, T_P2, { offset: [0, -0.05, -1.1], rot: [0.32, 0, 0.06], scale: 0.82, duration: 0.34, ease: 'expo.out' });
    squash(ctx, tl, T_P2 + 0.05, 0.08, 0.3);
    rattle(ctx, tl, T_P2 + 0.36, 0.022, 0.24, 6);

    /* ── BEAT 7 · Murakumogiri: the bisento sweeps across a pale sun ──────── */

    tl.call(() => {
      void fx.cameraTo(SWEEP, { duration: 0.42, ease: 'power2.inOut' });
      fx.ambience(0.14, 0.3);
      fx.key({ color: mixHex(BONE, PALE_GOLD, 0.3), intensity: 1.0, angle: 0.26, duration: 0.3 });
      fx.edgeGlow(PALE_GOLD, 0.22, 0.4);
      fx.light(sunAt, { color: PALE_GOLD, intensity: 16, attack: 0.18, duration: 0.6, distance: 8 });
    }, [], T_SWEEP - 0.08);
    tl.fromTo(sun.inten, { value: 0 }, { value: 1.5, duration: 0.2, ease: 'power2.out', immediateRender: false }, T_SWEEP - 0.08);
    tl.to(sun.inten, { value: 0.75, duration: 0.3, ease: 'power1.inOut' }, T_EMBLEM);
    tl.to(sun.inten, { value: 0, duration: 0.34, ease: 'power1.in' }, T_WARM);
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

    /* ── BEAT 8 · the crescent emblem, then the laugh ─────────────────────── */

    tl.call(() => {
      void fx.cameraTo(FINAL, { duration: 0.7, ease: 'power2.inOut' });
      fx.sfx('rarity_epic', { volume: 0.5, rate: 0.8 });
      fx.light(emb, { color: PALE_GOLD, intensity: 18, attack: 0.1, duration: 0.6, distance: 8 });
      fx.pedestalGlow(GOLD, 3.2, 0.3);
    }, [], T_EMBLEM);
    tl.set(crescent.inten, { value: 2.3 }, T_EMBLEM);
    tl.fromTo(crescent.draw, { value: 0 }, { value: 1, duration: 0.24, ease: 'power2.out', immediateRender: false }, T_EMBLEM);
    tl.to(crescent.inten, { value: 1.3, duration: 0.1, ease: 'power1.out' }, T_EMBLEM + 0.24);
    tl.to(crescent.inten, { value: 0, duration: 0.34, ease: 'power1.in' }, T_WARM + 0.02);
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
    }, [], T_EMBLEM + 0.24);

    // GU-RA-RA-RA: four staccato tremors, the table hops in rhythm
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

    /* ── BEAT 9 · calm sea: warm light, settle ────────────────────────────── */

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

    settle(ctx, tl, T_SETTLE, 0.18);
    tl.call(() => {
      unAnim();
      for (const m of [bubble.mesh, pane.mesh, shards.mesh, foam.mesh, sun.mesh, crescent.mesh, bis.pivot]) fx.remove(m);
    }, [], T_END - 0.01);
    tl.to({}, { duration: 0.01 }, T_END - 0.01);
  },
};

export default guraGuraQuake;
