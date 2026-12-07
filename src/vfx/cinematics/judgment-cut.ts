import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec3,
  uv,
  uniform,
  color,
  abs,
  sin,
  exp,
  atan,
  fract,
  smoothstep,
  time,
  hash,
  instanceIndex,
  vertexStage,
  step,
  length,
  mx_noise_float,
  mx_worley_noise_vec2,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, mixHex } from '../choreo';

/**
 * TAGLIO DEL GIUDIZIO — Vergil (Devil May Cry). ~2.55 s (+0.45 s director prelude).
 *
 * 0.00  Iai stance. The vault drains to near-monochrome and sinks behind a shadow veil, a
 *       faint blue mist pools around the pedestal and the camera creeps in. A single thin
 *       horizontal glint flickers at slab height — light running along an undrawn blade.
 *       Around it, one by one, EIGHT Summoned Swords tick into being on a tilted ring and
 *       chase each other tip-to-hilt (Spiral Swords), slowing to a halt as the draw nears.
 * 0.42  The draw: the sword-draw SFX swells, the swords snap round and lock onto eight points
 *       in space (Blistering formation), the glint flares and stretches, then vanishes.
 * 0.53  Each sword darts into its point and is gone the instant that point is cut.
 * 0.60  EIGHT cuts in two volleys (4 + 4, 50 ms apart, a micro hit-stop between them): hair-thin
 *       strokes rip a sphere of space around the pedestal at eight angles and depths (some in
 *       front of the slab position, some behind). Each leaves a persistent rift — two ice edges
 *       around a deep-blue core — and sheds slivers of "cut space" (skewed shards lit on their
 *       cut edge) that peel away from it. Chroma spikes, cold flashes, the broken outline of
 *       the sphere of cut space.
 * 1.05  The fractured space hangs; the camera dollies sideways so the parallax shows the
 *       rifts really live at different depths. Time slows to a crawl.
 * 1.14  The sheathe: Vergil's silhouette (ghost) surfaces in the fractures while a blade-glint
 *       slides slowly shut… click (tsuba). 0.12 s of near-black silence: everything dims, only
 *       the rift edges keep burning as hairlines — and from the click, space itself crazes
 *       like struck glass (Judgment Cut End): a web of hairline fractures races out from the
 *       centre across the whole frame with a faint crackle.
 * 1.56  Everything shatters at once: the crazed pane and the rifts blow open, every sliver bursts
 *       outward and falls, flash, shake, blow-back; one last long horizontal cut crosses the
 *       whole frame as the real slab snaps into place in the centre. The room's colour floods back.
 * 1.85  Aftermath: a brief fall of ice dust, a cold glint over the glass; from ~2.2 s nothing
 *       but the slab, settling at rest.
 */

type FU = THREE.UniformNode<'float', number>;

/** Pre-shatter frames. */
const CREEP: CameraPose = { position: [0, 1.64, 3.95], target: [0, 1.5, -0.55], fov: 40 };
/** Sideways dolly during the held beat (parallax on the rifts). */
const HOLD: CameraPose = { position: [0.62, 1.72, 4.05], target: [0.02, 1.5, -0.55], fov: 39 };
/** Blown back by the shatter. */
const BLOWN: CameraPose = { position: [0, 1.84, 4.85], target: [0, 1.5, -0.55], fov: 44 };

/** The eight cuts: offset from the slab rest centre, stroke direction (screen-plane radians), length, time. */
interface CutSpec {
  off: readonly [number, number, number];
  angle: number;
  len: number;
  t: number;
}
const CUTS: readonly CutSpec[] = [
  { off: [-0.3, 0.42, 0.55], angle: 0.42, len: 4.4, t: 0.6 },
  { off: [0.55, -0.22, -0.75], angle: 2.23, len: 3.8, t: 0.65 },
  { off: [0.3, 0.5, 0.25], angle: -1.82, len: 3.4, t: 0.7 },
  { off: [-0.5, -0.42, -0.3], angle: 2.9, len: 4.8, t: 0.755 },
  { off: [0.62, 0.05, 0.9], angle: 0.82, len: 3.2, t: 0.86 },
  { off: [-0.62, 0.1, -1.05], angle: 1.76, len: 3.8, t: 0.91 },
  { off: [0.1, -0.6, 0.42], angle: -2.98, len: 4.4, t: 0.965 },
  { off: [-0.2, 0.72, -0.45], angle: -0.58, len: 4.0, t: 1.02 },
];

const SHEATHE = 1.14;
const CLICK = 1.44;
const SHATTER = 1.56;
const FRAGS_PER_CUT = 7;
const FRAGS_AT_SHATTER = 6;
const SHELL_R = 1.62;

/** Summoned Swords: one per cut. Ring slot of the sword that heralds cut i (consecutive cuts come from opposite sides). */
const SWORD_SLOT = [0, 4, 2, 6, 1, 5, 3, 7] as const;
const RING_R = 1.1;
/** Ring tilt: its "up" axis leans back so the orbit shows depth from the low frontal camera. */
const RING_TILT = 1.01;
const SWORD_SCALE = 0.85;
/** Each sword's dart into its cut point (it lands exactly on the cut). */
const SWORD_FLIGHT = 0.07;
/** The crazed pane of space (Judgment Cut End), world units. */
const CRACK_W = 7.2;
const CRACK_H = 4.2;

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

/* ── a tapered blade-glint line (iai glint, sheathe) ─────────────────────── */
function makeStreak(fx: FxScope, tint: string): { mesh: THREE.Mesh; inten: FU } {
  const inten = uniform(0);
  const mat = additiveMat(fx);
  const u = uv().x;
  const prof = sin(u.mul(Math.PI)).max(0.0).pow(0.8);
  const across = abs(uv().y.sub(0.5)).mul(2.0).div(prof.max(0.02));
  const core = smoothstep(0.3, 0.0, across);
  const glow = exp(across.mul(-3.5)).mul(0.45);
  mat.colorNode = color(tint)
    .mul(glow.add(core))
    .add(vec3(1, 1, 1).mul(core.pow(2.0)).mul(0.7))
    .mul(inten);
  mat.opacityNode = core.add(glow).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 26;
  mesh.frustumCulled = false;
  return { mesh, inten };
}

/*
 * ── the silhouette of the sphere of cut space: a hairline rim on a camera-facing disc ──
 * (A fresnel sphere renders as a filled blue dome in this pipeline, so the rim is drawn
 * explicitly; billboarded every frame, it reads exactly like a sphere's outline.)
 */
function makeShell(fx: FxScope, tint: string): { mesh: THREE.Mesh; inten: FU } {
  const inten = uniform(0);
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(2.0);
  const r = length(q);
  const ring = smoothstep(0.022, 0.0, abs(r.sub(0.96)));
  // broken into arcs: the outline of a sphere of space that has itself been cut
  const gate = smoothstep(-0.05, 0.35, mx_noise_float(vec3(q.mul(2.4), time.mul(0.45))));
  const inner = smoothstep(0.7, 0.96, r).pow(4.0).mul(step(r, 0.96)).mul(0.08);
  mat.colorNode = color(tint).mul(ring.mul(gate).add(inner)).mul(inten);
  mat.opacityNode = float(1);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.renderOrder = 23;
  mesh.frustumCulled = false;
  mesh.scale.setScalar(0.0001);
  return { mesh, inten };
}

/* ── a shadow veil behind the action: the vault (and its back-wall light slit) sinks into the dark ── */
function makeVeil(fx: FxScope): { mesh: THREE.Mesh; opacity: FU } {
  const opacity = uniform(0);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false }));
  const r = length(uv().sub(0.5)).mul(2.0);
  mat.colorNode = vec3(0, 0, 0);
  // soft falloff so the veil's own edge never shows
  mat.opacityNode = opacity.mul(smoothstep(1.0, 0.6, r));
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(34, 18), mat);
  mesh.renderOrder = 1;
  mesh.frustumCulled = false;
  return { mesh, opacity };
}

/*
 * ── Judgment Cut End: space crazes like struck glass ──
 * A camera-facing pane: a shard network (worley cell edges, densest at the impact point) plus radial
 * fault lines, revealed by a front racing outwards from the centre (`grow` 0..1), its leading edge hotter.
 */
function makeSpaceCracks(fx: FxScope, tint: string): { mesh: THREE.Mesh; grow: FU; inten: FU } {
  const grow = uniform(0);
  const inten = uniform(0);
  const tintU = uniform(new THREE.Color(tint));
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(vec2(CRACK_W, CRACK_H));
  const r = length(p);
  const w = mx_worley_noise_vec2(p.mul(1.7));
  const cells = smoothstep(0.035, 0.0, w.y.sub(w.x)).mul(smoothstep(3.4, 0.25, r));
  // exactly 11 fault lines per turn (θ·11/2π), so the fract() pattern closes at θ = ±π without a seam
  const wob = mx_noise_float(p.mul(1.3)).mul(0.22);
  const rays = smoothstep(0.018, 0.0, abs(fract(atan(p.y, p.x).mul(11 / (Math.PI * 2)).add(wob)).sub(0.5)).mul(r.max(0.2)));
  const lines = cells.max(rays.mul(0.9));
  const reach = grow.mul(3.8);
  const front = smoothstep(reach, reach.sub(0.4), r);
  const lead = smoothstep(0.32, 0.0, abs(r.sub(reach))).mul(0.9);
  // the pane's own edges never show
  const fade = smoothstep(CRACK_W / 2, CRACK_W / 2 - 0.9, abs(p.x)).mul(smoothstep(CRACK_H / 2, CRACK_H / 2 - 0.6, abs(p.y)));
  mat.colorNode = tintU.mul(lines.mul(front.add(lead)).mul(fade)).mul(inten);
  mat.opacityNode = float(1);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(CRACK_W, CRACK_H), mat);
  mesh.renderOrder = 27;
  mesh.frustumCulled = false;
  return { mesh, grow, inten };
}

/*
 * ── a Summoned Sword: broad spectral blade, crossguard, grip, pommel (flat, +x = tip) ──
 * uv.x runs hilt → tip; uv.y is 1 on the sword's axis/ridge and 0 on its outline, so the
 * shader draws a bright edge and fuller on a translucent blue body.
 */
function swordGeometry(): THREE.BufferGeometry {
  const X0 = -0.32;
  const X1 = 0.5;
  const pos: number[] = [];
  const uvs: number[] = [];
  const tri = (...v: number[]): void => {
    for (let k = 0; k < 9; k += 3) {
      pos.push(v[k]!, v[k + 1]!, 0);
      uvs.push((v[k]! - X0) / (X1 - X0), v[k + 2]!);
    }
  };
  for (const s of [1, -1]) {
    // blade (ridge → edge), tapering to the tip at (0.5, 0)
    tri(-0.1, 0, 1, -0.1, 0.034 * s, 0, 0.34, 0.027 * s, 0);
    tri(-0.1, 0, 1, 0.34, 0.027 * s, 0, 0.34, 0, 1);
    tri(0.34, 0, 1, 0.34, 0.027 * s, 0, X1, 0, 0);
    // crossguard
    tri(-0.135, 0, 1, -0.135, 0.095 * s, 0, -0.1, 0.095 * s, 0);
    tri(-0.135, 0, 1, -0.1, 0.095 * s, 0, -0.1, 0, 1);
    // grip
    tri(-0.29, 0, 0.6, -0.29, 0.016 * s, 0.3, -0.135, 0.016 * s, 0.3);
    tri(-0.29, 0, 0.6, -0.135, 0.016 * s, 0.3, -0.135, 0, 0.6);
    // pommel
    tri(-0.3, 0, 1, X0, 0, 0, -0.3, 0.024 * s, 0);
    tri(-0.3, 0, 1, -0.3, 0.024 * s, 0, -0.28, 0, 0);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  return geo;
}

/**
 * Vergil's Summoned Swords, instanced. They orbit a tilted ring tip-to-hilt (`orbit`), turn to lock
 * onto their cut points (`aim` 0..1) and dart in (`sw[i].f` 0..1). Each blade is axially billboarded
 * (spins about its own length to show its flat to the lens) and stretches with speed mid-flight.
 */
class SummonedSwords {
  readonly mesh: THREE.InstancedMesh;
  readonly inten = uniform(1.3);
  orbit = 0.9;
  aim = 0;
  /** Per sword: s = scale (0 hidden), f = flight progress to its target. */
  readonly sw = Array.from({ length: SWORD_SLOT.length }, () => ({ s: 0, f: 0 }));
  private clock = 0;
  private readonly camera: THREE.Camera;
  private readonly c: THREE.Vector3;
  private readonly targets: readonly THREE.Vector3[];
  private readonly e1 = new THREE.Vector3(1, 0, 0);
  private readonly e2 = new THREE.Vector3(0, Math.sin(RING_TILT), -Math.cos(RING_TILT));
  private readonly ring = new THREE.Vector3();
  private readonly tan = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly x = new THREE.Vector3();
  private readonly y = new THREE.Vector3();
  private readonly z = new THREE.Vector3();
  private readonly cam = new THREE.Vector3();
  private readonly sc = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(fx: FxScope, centre: THREE.Vector3, targets: readonly THREE.Vector3[], blue: string, ice: string) {
    this.camera = fx.camera;
    this.c = centre;
    this.targets = targets;
    const blueU = uniform(new THREE.Color(blue));
    const iceU = uniform(new THREE.Color(ice));
    const mat = additiveMat(fx);
    const u = uv().x;
    const v = uv().y;
    const seed = vertexStage(hash(float(instanceIndex).mul(4.3).add(2.0)));
    const rim = smoothstep(0.22, 0.0, v);
    const ridge = smoothstep(0.72, 1.0, v);
    const tip = smoothstep(0.8, 1.0, u);
    const buzz = mx_noise_float(vec3(u.mul(5.0), time.mul(9.0), seed.mul(10.0))).mul(0.25).add(0.9);
    mat.colorNode = blueU
      .mul(rim.mul(0.5).add(0.3))
      .add(iceU.mul(ridge.mul(1.3).add(rim.mul(0.9)).add(tip.mul(0.8))))
      .mul(this.inten)
      .mul(buzz);
    mat.opacityNode = float(1);
    this.mesh = new THREE.InstancedMesh(swordGeometry(), mat, SWORD_SLOT.length);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < SWORD_SLOT.length; i++) this.mesh.setMatrixAt(i, this.zero);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 26;
  }

  /** Current ring position of sword i (allocation-free). */
  ringPoint(i: number, out: THREE.Vector3): THREE.Vector3 {
    const th = this.orbit + SWORD_SLOT[i]! * ((Math.PI * 2) / SWORD_SLOT.length);
    return out
      .copy(this.c)
      .addScaledVector(this.e1, Math.cos(th) * RING_R)
      .addScaledVector(this.e2, Math.sin(th) * RING_R);
  }

  update(dt: number): void {
    this.clock += dt;
    this.cam.setFromMatrixPosition(this.camera.matrixWorld);
    for (let i = 0; i < SWORD_SLOT.length; i++) {
      const st = this.sw[i]!;
      if (st.s <= 0.001) {
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      const th = this.orbit + SWORD_SLOT[i]! * ((Math.PI * 2) / SWORD_SLOT.length);
      this.ringPoint(i, this.ring);
      this.ring.y += Math.sin(this.clock * 3.2 + i * 1.7) * 0.02;
      const tg = this.targets[i]!;
      // tangential (chasing round the ring) → locked onto its cut point
      this.tan.copy(this.e1).multiplyScalar(Math.sin(th)).addScaledVector(this.e2, -Math.cos(th));
      this.x.subVectors(tg, this.ring).normalize().multiplyScalar(this.aim).addScaledVector(this.tan, 1 - this.aim);
      if (this.x.lengthSq() < 1e-4) this.x.subVectors(tg, this.ring);
      this.x.normalize();
      this.p.copy(this.ring).lerp(tg, st.f);
      // axial billboard: spin about the blade so its flat faces the camera
      this.z.subVectors(this.cam, this.p).normalize();
      this.y.crossVectors(this.z, this.x);
      if (this.y.lengthSq() < 1e-6) this.y.set(0, 1, 0);
      this.y.normalize();
      this.z.crossVectors(this.x, this.y);
      this.m.makeBasis(this.x, this.y, this.z);
      this.q.setFromRotationMatrix(this.m);
      const k = Math.sin(Math.PI * st.f);
      const s = st.s * SWORD_SCALE;
      this.sc.set(s * (1 + k * 1.4), s * (1 - k * 0.3), s);
      this.m.compose(this.p, this.q, this.sc);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/* ── a persistent rift in space: two ice edges around a deep-blue core ───── */
interface Rift {
  mesh: THREE.Mesh;
  /** Draw-on progress along the stroke (0..1.06). */
  open: FU;
  /** Half-width of the blue core (fraction of the quad half-width). */
  gap: FU;
  inten: FU;
  /** Extra gain on the ice edges only (the held silence keeps just the hairlines burning). */
  flare: FU;
}
function makeRift(fx: FxScope, len: number, seedValue: number, blue: string, ice: string): Rift {
  const open = uniform(0);
  const gap = uniform(0.1);
  const inten = uniform(0);
  const flare = uniform(1);
  // a uniform (not a baked constant) so the eight rifts share one shader program
  const seed = uniform(seedValue);
  const mat = additiveMat(fx);
  const u = uv().x;
  const prof = sin(u.mul(Math.PI)).max(0.0).pow(0.55);
  const across = abs(uv().y.sub(0.5)).mul(2.0).div(prof.max(0.02));
  const edge = smoothstep(0.075, 0.0, abs(across.sub(gap)));
  const core = smoothstep(gap, gap.mul(0.3), across);
  const halo = exp(across.mul(-5.0));
  const draw = smoothstep(open, open.sub(0.06), u);
  const buzz = mx_noise_float(vec3(u.mul(11.0), time.mul(22.0), seed)).mul(0.3).add(0.88);
  mat.colorNode = color(ice)
    .mul(edge.mul(flare).mul(1.5))
    .add(color(blue).mul(core.mul(0.9).add(halo.mul(0.4))))
    .mul(inten)
    .mul(buzz);
  mat.opacityNode = draw;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.36), mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  return { mesh, open, gap, inten, flare };
}

/* ── slivers of cut space: instanced skewed shards, lit along their cut edge ── */
class Slivers {
  readonly mesh: THREE.InstancedMesh;
  readonly opacity = uniform(0);
  /** Local time scale (the held beat freezes them). */
  speed = 1;
  gravity = 0;
  drag = 0.6;
  private clock = 0;
  private readonly n: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly dims: Float32Array;
  private readonly shear: Float32Array;
  private readonly birth: Float32Array;
  private readonly ang: Float32Array;
  private readonly spin: Float32Array;
  private readonly axis: THREE.Vector3[];
  private readonly base: THREE.Quaternion[];
  private readonly m = new THREE.Matrix4();
  private readonly L = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly qa = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private readonly zero = new THREE.Matrix4().makeScale(0, 0, 0);
  private cursor = 0;

  constructor(fx: FxScope, n: number, blue: string, ice: string) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.vel = new Float32Array(n * 3);
    this.dims = new Float32Array(n * 2);
    this.shear = new Float32Array(n);
    this.birth = new Float32Array(n).fill(1e9);
    this.ang = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.axis = Array.from({ length: n }, () => new THREE.Vector3(0, 1, 0));
    this.base = Array.from({ length: n }, () => new THREE.Quaternion());

    // An irregular shard: the straight cut edge sits on y = -0.5 (uv.y = 0); the far edge is
    // shorter and off-centre. Per-instance shear, flip and aspect turn it into trapezoids,
    // parallelograms and near-triangles.
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.24, 0.5, 0, -0.16, 0.5, 0], 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.74, 1, 0.34, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);

    const mat = additiveMat(fx);
    const fu = uv();
    const id = float(instanceIndex);
    const hv = vertexStage(hash(id.mul(3.1).add(7.0)));
    const hs = vertexStage(hash(id.mul(5.7).add(1.0)));
    const y = fu.y;
    // light lives on the cut side and bleeds away from it; the slanted sides and far edge are
    // only a whisper (uv-space distances to the shard's own edges, see the geometry above)
    const edge = smoothstep(0.13, 0.0, y);
    const dl = fu.x.sub(y.mul(0.34));
    const dr = float(1).sub(y.mul(0.26)).sub(fu.x);
    const side = smoothstep(0.07, 0.0, dl.min(dr)).mul(float(1).sub(y.mul(0.6))).mul(0.5);
    const far = smoothstep(0.9, 1.0, y).mul(0.3);
    const fill = float(1).sub(y).pow(1.3).mul(0.5).add(0.14);
    const sheen = smoothstep(0.04, 0.0, abs(fu.x.sub(y.mul(0.45)).sub(hs.mul(0.6).add(0.1))))
      .mul(float(1).sub(y))
      .mul(0.5);
    const bright = hv.mul(0.9).add(0.4);
    // the weights live in the colour; alpha stays 1 (pure additive)
    mat.colorNode = color(ice)
      .mul(edge.mul(2.8).add(side).add(far).add(sheen).add(0.05))
      .add(color(blue).mul(fill))
      .mul(bright)
      .mul(this.opacity);
    mat.opacityNode = float(1);
    this.mesh = new THREE.InstancedMesh(geo, mat, n);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < n; i++) this.mesh.setMatrixAt(i, this.zero);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 24;
  }

  /**
   * Spawn one sliver (allocation-free; call from tl.call). `h` is signed: negative flips the
   * shard so its lit cut edge faces the rift on either side.
   */
  spawn(
    at: THREE.Vector3,
    vel: THREE.Vector3,
    w: number,
    h: number,
    shear: number,
    baseQ: THREE.Quaternion,
    spin: number,
    delay: number,
  ): void {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.n;
    this.pos[i * 3] = at.x;
    this.pos[i * 3 + 1] = at.y;
    this.pos[i * 3 + 2] = at.z;
    this.vel[i * 3] = vel.x;
    this.vel[i * 3 + 1] = vel.y;
    this.vel[i * 3 + 2] = vel.z;
    this.dims[i * 2] = w;
    this.dims[i * 2 + 1] = h;
    this.shear[i] = shear;
    this.birth[i] = this.clock + delay;
    this.ang[i] = 0;
    this.spin[i] = spin;
    this.axis[i]!.set(Math.random() - 0.5, Math.random() - 0.5, (Math.random() - 0.5) * 0.4).normalize();
    this.base[i]!.copy(baseQ);
  }

  /** Blow every live sliver away from `c`. */
  explode(c: THREE.Vector3, speed: readonly [number, number], spinBoost: number): void {
    for (let i = 0; i < this.n; i++) {
      if (this.birth[i]! > this.clock + 0.5) continue;
      this.birth[i] = Math.min(this.birth[i]!, this.clock);
      const dx = this.pos[i * 3]! - c.x;
      const dy = this.pos[i * 3 + 1]! - c.y;
      const dz = this.pos[i * 3 + 2]! - c.z;
      const l = Math.hypot(dx, dy, dz) || 1;
      const sp = speed[0] + Math.random() * (speed[1] - speed[0]);
      this.vel[i * 3] = this.vel[i * 3]! + (dx / l) * sp;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1]! + (dy / l) * sp + 0.8;
      this.vel[i * 3 + 2] = this.vel[i * 3 + 2]! + (dz / l) * sp;
      this.spin[i] = this.spin[i]! * spinBoost + (Math.random() - 0.5) * 8;
    }
  }

  update(dtRaw: number): void {
    const dt = dtRaw * this.speed;
    this.clock += dt;
    const damp = Math.exp(-this.drag * dt);
    for (let i = 0; i < this.n; i++) {
      const age = this.clock - this.birth[i]!;
      if (age < 0) {
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      const o = i * 3;
      this.vel[o + 1] = this.vel[o + 1]! - this.gravity * dt;
      this.vel[o] = this.vel[o]! * damp;
      this.vel[o + 1] = this.vel[o + 1]! * damp;
      this.vel[o + 2] = this.vel[o + 2]! * damp;
      this.pos[o] = this.pos[o]! + this.vel[o]! * dt;
      this.pos[o + 1] = this.pos[o + 1]! + this.vel[o + 1]! * dt;
      this.pos[o + 2] = this.pos[o + 2]! + this.vel[o + 2]! * dt;
      this.ang[i] = this.ang[i]! + this.spin[i]! * dt;
      const grow = Math.min(1, age / 0.14);
      const g = grow * grow * (3 - 2 * grow);
      this.qa.setFromAxisAngle(this.axis[i]!, this.ang[i]!);
      this.q.copy(this.base[i]!).multiply(this.qa);
      this.p.set(this.pos[o]!, this.pos[o + 1]!, this.pos[o + 2]!);
      this.m.compose(this.p, this.q, this.one);
      // local scale + shear (x leans with y): M = T·R·(shear·scale)
      const w = this.dims[i * 2]! * g;
      const h = this.dims[i * 2 + 1]! * g;
      this.L.set(w, this.shear[i]! * h, 0, 0, 0, h, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
      this.m.multiply(this.L);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const judgmentCut: CinematicDef = {
  id: 'judgment-cut',
  title: 'TAGLIO DEL GIUDIZIO',
  subtitle: 'Vergil — lo spazio si apre in otto. Clic.',
  owner: 'vergil',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors } = ctx;
    const BLUE = colors.primaryHex; // #2A4BD7
    const ICE = colors.secondaryHex; // #9FE8FF
    const WHITE_ICE = mixHex(ICE, '#FFFFFF', 0.65);
    const DEEP = mixHex(BLUE, '#05070F', 0.45);
    const MIST = mixHex(BLUE, ICE, 0.25);
    const C = rest.position.clone();

    /* ── build everything up-front (pipelines compile during the prelude) ── */
    const glint = makeStreak(fx, ICE);
    glint.mesh.position.set(0, C.y - 0.06, C.z + 0.32);
    glint.mesh.scale.set(1.5, 0.11, 1);
    fx.add(glint.mesh);

    const shell = makeShell(fx, BLUE);
    shell.mesh.position.copy(C);
    fx.add(shell.mesh);

    // behind the deepest rift, in front of the back wall and pillars (opaque things nearer win the depth test)
    const veil = makeVeil(fx);
    veil.mesh.position.set(0, 1.6, C.z - 3.2);
    fx.add(veil.mesh);

    const rifts = CUTS.map((c, i) => {
      const r = makeRift(fx, c.len, i * 3.7 + 1.3, BLUE, ICE);
      r.mesh.position.set(C.x + c.off[0], C.y + c.off[1], C.z + c.off[2]);
      fx.add(r.mesh);
      return r;
    });

    const slivers = new Slivers(fx, CUTS.length * (FRAGS_PER_CUT + FRAGS_AT_SHATTER) + 8, BLUE, ICE);
    fx.add(slivers.mesh);

    // sword i heralds cut i: it darts to that rift's centre
    const swordC = C.clone();
    swordC.y += 0.08;
    const swords = new SummonedSwords(fx, swordC, rifts.map((r) => r.mesh.position), BLUE, ICE);
    fx.add(swords.mesh);

    const cracks = makeSpaceCracks(fx, WHITE_ICE);
    cracks.mesh.position.set(C.x, C.y + 0.04, C.z + 0.55);
    fx.add(cracks.mesh);

    const unHooks = fx.onUpdate((dt) => {
      slivers.update(dt);
      swords.update(dt);
      shell.mesh.quaternion.copy(fx.camera.quaternion);
      cracks.mesh.quaternion.copy(fx.camera.quaternion);
    });

    // scratch vectors (only used inside tl.call spawns)
    const dir = new THREE.Vector3();
    const perp = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    const pt = new THREE.Vector3();
    const vel = new THREE.Vector3();
    let ghost: ReturnType<typeof fx.ghost> | null = null;
    let stopMist: (() => void) | null = null;

    /* ── 0.00 iai stance: the vault drains ─────────────────────────────── */
    tl.call(() => {
      fx.post('saturation', 0.3, 0.45);
      fx.post('exposure', 0.82, 0.45);
      fx.ambience(0.06, 0.5);
      // the key cone all but vanishes; the veil below sinks the back wall (and its vertical
      // light slit, which would cross the glint) into the dark
      fx.key({ color: DEEP, intensity: 0.1, angle: 0.26, duration: 0.45 });
      fx.pedestalGlow(BLUE, 1.1, 0.5);
      fx.haze(BLUE, 0.55, 1.6);
      fx.tween(veil.opacity, { value: 0.72, duration: 0.5, ease: 'power2.out' });
      void fx.cameraTo(CREEP, { duration: 1.3, ease: 'power3.out' });
      const mist = {
        at: [C.x, 0.5, C.z + 0.35] as const,
        spread: [2.6, 0.25, 1.2] as const,
        velocity: { dir: [1, 0.12, 0] as const, cone: 0.5, speed: [0.08, 0.22] as const },
        life: [1.3, 1.9] as const,
        size: [0.8, 1.6] as const,
        endScale: 1.4,
        color: [BLUE, MIST],
        shape: 'smoke' as const,
        intensity: [0.5, 0.8] as const,
      };
      fx.burst({ ...mist, count: 16, delay: [0, 0.2] });
      stopMist = fx.stream({ ...mist, rate: 22, duration: 1.4, count: 0 });
    }, [], 0);

    // the glint flickers — light catching an undrawn blade
    const flick: readonly (readonly [number, number])[] = [
      [0.1, 1.4],
      [0.15, 0.25],
      [0.24, 2.2],
      [0.27, 0.4],
      [0.31, 1.6],
      [0.36, 0.5],
      [0.44, 1.1],
    ];
    for (const [t, v] of flick) tl.set(glint.inten, { value: v }, t);
    tl.call(() => {
      fx.burst({ count: 1, at: [0.52, C.y - 0.06, C.z + 0.33], life: 0.3, size: 0.32, endScale: 0.3, color: WHITE_ICE, shape: 'star', intensity: 3.5, spin: 2 });
    }, [], 0.24);

    /* ── Summoned Swords: tick into being round the ring, chase each other, slow to a halt ── */
    tl.call(() => fx.sfx('vfx_frost', { volume: 0.75, rate: 1.22 }), [], 0.04);
    tl.to(swords, { orbit: -0.3, duration: 0.54, ease: 'power2.out' }, 0);
    SWORD_SLOT.forEach((slot, i) => {
      const t = 0.04 + slot * 0.03;
      tl.to(swords.sw[i]!, { s: 1, duration: 0.16, ease: 'back.out(2.4)' }, t);
      tl.call(() => {
        swords.ringPoint(i, pt);
        fx.burst({ count: 1, at: pt, life: 0.2, size: 0.2, endScale: 0.3, color: WHITE_ICE, shape: 'star', intensity: 2.4, spin: 3 });
      }, [], t + 0.02);
    });

    /* ── 0.42 the draw ─────────────────────────────────────────────────── */
    tl.call(() => fx.sfx(character.vfx.sfxKey || 'mythic_sword_draw', { volume: 1 }), [], 0.42);
    // the swords swing round and lock onto their eight points in space (a cold pulse runs through them)
    tl.to(swords, { aim: 1, duration: 0.1, ease: 'power3.out' }, 0.44);
    tl.to(swords.inten, { value: 2.6, duration: 0.04, ease: 'power2.in' }, 0.47);
    tl.to(swords.inten, { value: 1.5, duration: 0.12, ease: 'power2.out' }, 0.51);
    // …and each darts in, gone the instant its point is cut
    CUTS.forEach((c, i) => {
      tl.to(swords.sw[i]!, { f: 1, duration: SWORD_FLIGHT, ease: 'power2.in' }, c.t - SWORD_FLIGHT);
      tl.set(swords.sw[i]!, { s: 0 }, c.t);
    });
    tl.to(glint.inten, { value: 5, duration: 0.08, ease: 'power2.in' }, 0.48);
    tl.to(glint.mesh.scale, { x: 4.2, y: 0.07, duration: 0.1, ease: 'expo.out' }, 0.54);
    tl.call(() => {
      // short: with the cut lights below, never more than 2 pool lights at once
      fx.light([0, C.y + 0.3, C.z + 0.6], { color: ICE, intensity: 6, duration: 0.12 });
      fx.post('chroma', 0.012, 0.03, 'none');
      fx.burst({ count: 1, at: [0, C.y - 0.06, C.z + 0.33], life: 0.22, size: 0.6, endScale: 0.2, color: WHITE_ICE, shape: 'star', intensity: 4, spin: 3 });
    }, [], 0.54);
    tl.to(glint.inten, { value: 0, duration: 0.06, ease: 'power2.out' }, 0.6);

    /* ── 0.60 – 1.02 eight cuts ─────────────────────────────────────────── */
    const cutAt = (i: number) => {
      const c = CUTS[i]!;
      const r = rifts[i]!;
      const m = r.mesh;
      m.quaternion.copy(fx.camera.quaternion);
      m.rotateZ(c.angle);
      dir.set(1, 0, 0).applyQuaternion(m.quaternion);
      perp.set(0, 1, 0).applyQuaternion(m.quaternion);
      fwd.set(0, 0, 1).applyQuaternion(m.quaternion);
      const at = m.position;

      // the stroke itself: a hair-thin flick (blue bloom + ice hairline); the rift carries the colour
      fx.slash(at, { angle: c.angle, length: c.len * 1.12, width: 0.045, color: BLUE, intensity: 1.1, duration: 0.2 });
      fx.slash(at, { angle: c.angle, length: c.len * 1.06, width: 0.014, color: ICE, intensity: 1.9, duration: 0.16 });
      // the rift stays open behind it
      r.open.value = 0;
      r.inten.value = 2.0;
      fx.tween(r.open, { value: 1.06, duration: 0.09, ease: 'power3.out' });
      fx.tween(r.inten, { value: 0.72, duration: 0.4, ease: 'power2.out' });
      fx.tween(r.gap, { value: 0.15, duration: 0.9, ease: 'sine.out' });

      // sparks spat sideways out of the cut
      for (let k = 0; k < 4; k++) {
        const u = (k + 0.5) / 4 - 0.5;
        pt.copy(at).addScaledVector(dir, u * c.len * 0.75);
        const side = k % 2 === 0 ? 1 : -1;
        fx.burst({
          count: 6,
          at: pt,
          spread: 0.04,
          velocity: { dir: [perp.x * side + dir.x * 0.4, perp.y * side + dir.y * 0.4, perp.z * side + dir.z * 0.4], cone: 0.45, speed: [1.5, 4.5] },
          life: [0.16, 0.36],
          size: [0.02, 0.04],
          color: [ICE, WHITE_ICE, BLUE],
          drag: 3.2,
          gravity: 1.5,
          shape: 'spark',
          stretch: 0.06,
          hot: 1,
          intensity: 3,
          delay: [0, 0.05],
        });
      }
      // slivers of space peel away from the rift, lit edge facing the cut
      for (let k = 0; k < FRAGS_PER_CUT; k++) {
        const u = 0.12 + Math.random() * 0.76 - 0.5;
        const side = Math.random() < 0.5 ? 1 : -1;
        pt.copy(at).addScaledVector(dir, u * c.len).addScaledVector(perp, side * 0.03);
        const sp = 0.16 + Math.random() * 0.32;
        vel
          .copy(perp)
          .multiplyScalar(side * sp)
          .addScaledVector(dir, (Math.random() - 0.5) * 0.25)
          .addScaledVector(fwd, (Math.random() - 0.5) * 0.3);
        const w = (0.16 + Math.random() * 0.26) * (Math.random() < 0.5 ? -1 : 1);
        const h = Math.abs(w) * (0.28 + Math.random() * 0.32) * side;
        const shear = (Math.random() - 0.5) * 1.6;
        slivers.spawn(pt, vel, w, h, shear, m.quaternion, (Math.random() - 0.5) * 2.4, 0.03 + Math.random() * 0.3);
      }
      fx.burst({
        count: 10,
        at,
        spread: [c.len * 0.3, 0.3, 0.3],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.3] },
        life: [0.7, 1.2],
        size: [0.018, 0.035],
        color: [ICE, WHITE_ICE],
        shape: 'square',
        spin: [-3, 3],
        intensity: 2.2,
      });

      // room reaction
      fx.post('chroma', 0.016, 0.02, 'none');
      fx.shake(0.1 + (i % 4 === 3 ? 0.12 : 0));
      fx.fov(i % 2 === 0 ? 1.4 : -1.1);
      if (i % 2 === 0) fx.light(at, { color: ICE, intensity: 12, duration: 0.16 });
    };
    CUTS.forEach((c, i) => {
      tl.call(() => cutAt(i), [], c.t);
      tl.call(() => fx.post('chroma', 0.004, 0.12), [], c.t + 0.04);
    });
    tl.call(() => {
      slivers.opacity.value = 1;
      // a faint rim marks the sphere of cut space (not an energy dome)
      fx.tween(shell.mesh.scale, { x: SHELL_R, y: SHELL_R, z: SHELL_R, duration: 0.35, ease: 'power2.out' });
      fx.tween(shell.inten, { value: 0.9, duration: 0.3, ease: 'power2.out' });
      fx.sfx('vfx_slash', { volume: 0.55, rate: 1.18, pan: -0.25 });
      fx.flash(ICE, 0.1, 0.08);
      fx.post('saturation', 0.9, 0.08);
    }, [], CUTS[0]!.t);
    tl.call(() => fx.hitStop(0.045, 0.06), [], CUTS[3]!.t + 0.02);
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 0.5, rate: 1.38, pan: 0.25 });
      fx.flash(ICE, 0.1, 0.08);
    }, [], CUTS[4]!.t);
    tl.call(() => fx.hitStop(0.05, 0.06), [], CUTS[7]!.t + 0.02);

    /* ── 1.05 the fractured space hangs ─────────────────────────────────── */
    tl.call(() => {
      void fx.cameraTo(HOLD, { duration: 0.55, ease: 'sine.inOut' });
      fx.tween(slivers, { speed: 0.07, duration: 0.3, ease: 'power2.out' });
      fx.post('saturation', 0.6, 0.4);
      stopMist?.();
    }, [], 1.06);

    /* ── 1.14 the sheathe ──────────────────────────────────────────────── */
    tl.call(() => {
      ghost = fx.ghost(slab, { color: BLUE, opacity: 0, intensity: 2.0, portrait: 0.9 });
      fx.tween(ghost.opacity, { value: 0.6, duration: 0.3, ease: 'sine.out' });
      // overwrite: the cut-time tweens (real-time, outliving hit-stops) must not write back later
      for (const r of rifts) fx.tween(r.inten, { value: 0.5, duration: 0.25, overwrite: true });
      glint.mesh.position.set(0, C.y - 0.06, C.z + 0.32);
      glint.mesh.scale.set(1.5, 0.09, 1);
    }, [], SHEATHE);
    tl.to(glint.inten, { value: 1.6, duration: 0.06 }, SHEATHE);
    // blade slides home: slow, then fast — shrinks to its left end
    tl.to(glint.mesh.scale, { x: 0.001, duration: CLICK - SHEATHE, ease: 'power3.in' }, SHEATHE);
    tl.to(glint.mesh.position, { x: -0.75, duration: CLICK - SHEATHE, ease: 'power3.in' }, SHEATHE);
    tl.set(glint.inten, { value: 0 }, CLICK);

    /* ── 1.44 click · held silence (only the rift hairlines keep burning) ── */
    tl.call(() => {
      fx.sfx('ui_click', { volume: 1, rate: 1.1, pitchJitter: 0 });
      fx.fov(-1.6);
      fx.burst({ count: 1, at: [-0.75, C.y - 0.06, C.z + 0.34], life: 0.16, size: 0.26, endScale: 0.2, color: WHITE_ICE, shape: 'star', intensity: 3.5, spin: 4 });
      fx.ambience(0, 0.06);
      fx.post('exposure', 0.5, 0.07);
      fx.post('saturation', 0.4, 0.07);
      fx.key({ intensity: 0.0, duration: 0.07 });
      fx.pedestalGlow(BLUE, 0.2, 0.07);
      fx.tween(shell.inten, { value: 0.15, duration: 0.07, overwrite: true });
      fx.tween(veil.opacity, { value: 0.86, duration: 0.07, overwrite: true });
      fx.tween(slivers.opacity, { value: 0.22, duration: 0.07, overwrite: true });
      if (ghost) fx.tween(ghost.opacity, { value: 0.0, duration: 0.08, overwrite: true });
      for (const r of rifts) {
        fx.tween(r.inten, { value: 0.42, duration: 0.06, overwrite: true });
        fx.tween(r.flare, { value: 2.8, duration: SHATTER - CLICK, ease: 'power2.in', overwrite: true });
        fx.tween(r.gap, { value: 0.11, duration: SHATTER - CLICK, ease: 'power2.in', overwrite: true });
      }
    }, [], CLICK);
    // Judgment Cut End: from the click, space crazes outward like struck glass — a crackle in the silence
    tl.set(cracks.inten, { value: 1.5 }, CLICK + 0.015);
    tl.to(cracks.grow, { value: 0.5, duration: 0.05, ease: 'expo.out' }, CLICK + 0.015);
    tl.to(cracks.grow, { value: 0.82, duration: SHATTER - CLICK - 0.065, ease: 'sine.in' }, CLICK + 0.065);
    tl.call(() => fx.sfx('clash_crack', { volume: 0.5, rate: 1.15 }), [], CLICK + 0.02);

    /* ── 1.56 SHATTER ──────────────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 1 });
      // under the flash the veil lifts at once: the vault's colour floods back
      fx.tween(veil.opacity, { value: 0, duration: 0.08, overwrite: true });
      fx.sfx('vfx_slash', { volume: 0.9, rate: 0.82 });
      fx.flash(WHITE_ICE, 0.3, 0.11);
      fx.shake(0.55);
      fx.fov(7);
      fx.hitStop(0.07, 0.05);
      void fx.cameraTo(BLOWN, { duration: 0.42, ease: 'expo.out' });
      fx.post('saturation', 1.14, 0.22);
      fx.post('exposure', 1.0, 0.15);
      fx.post('chroma', 0.014, 0.02, 'none');
      fx.ambience(0.5, 0.45);
      fx.key({ color: mixHex(ICE, '#FFE9CF', 0.55), intensity: 1.0, angle: 0.3, duration: 0.25 });
      fx.pedestalGlow(ICE, 3, 0.2);
      fx.haze(ICE, 1.3, 1.4);
      fx.light([C.x, C.y + 0.2, C.z + 1.7], { color: ICE, intensity: 9, duration: 0.32 });
      fx.light([C.x, C.y + 0.4, C.z - 1.3], { color: BLUE, intensity: 22, duration: 0.8 });
      // a thin pressure ring skims the table instead of a camera-facing bubble
      fx.shockwave(ctx.pedestalTop, { color: ICE, radius: 3.6, duration: 0.38, facing: 'y', intensity: 2, thickness: 0.02 });

      // the last cut: one long horizontal line across the whole frame
      const lc = new THREE.Vector3(0, C.y - 0.12, C.z + 0.5);
      fx.slash(lc, { angle: 0, length: 11, width: 0.085, color: BLUE, intensity: 1.6, duration: 0.5 });
      fx.slash(lc, { angle: 0, length: 10.5, width: 0.026, color: ICE, intensity: 2.6, duration: 0.42 });

      // rifts spike, blow open and collapse into flying slivers
      rifts.forEach((r, i) => {
        const c = CUTS[i]!;
        r.inten.value = 2.6;
        r.flare.value = 1.4;
        fx.tween(r.gap, { value: 0.42, duration: 0.1, ease: 'power2.out', overwrite: true });
        fx.tween(r.inten, { value: 0, duration: 0.13, delay: 0.02, ease: 'power2.out', overwrite: true });
        dir.set(1, 0, 0).applyQuaternion(r.mesh.quaternion);
        perp.set(0, 1, 0).applyQuaternion(r.mesh.quaternion);
        for (let k = 0; k < FRAGS_AT_SHATTER; k++) {
          const side = k % 2 === 0 ? 1 : -1;
          pt.copy(r.mesh.position)
            .addScaledVector(dir, (Math.random() - 0.5) * c.len * 0.8)
            .addScaledVector(perp, side * 0.02);
          vel.set(0, 0, 0);
          const w = (0.18 + Math.random() * 0.3) * (Math.random() < 0.5 ? -1 : 1);
          const h = Math.abs(w) * (0.3 + Math.random() * 0.35) * side;
          slivers.spawn(pt, vel, w, h, (Math.random() - 0.5) * 2, r.mesh.quaternion, (Math.random() - 0.5) * 6, 0);
        }
      });
      slivers.speed = 1;
      slivers.gravity = 5;
      slivers.drag = 1.1;
      slivers.explode(C, [3.2, 8], 4);
      slivers.opacity.value = 1;
      fx.tween(slivers.opacity, { value: 0, duration: 0.4, delay: 0.24, ease: 'power2.in', overwrite: true });

      // the rim of cut space breaks outward and is gone
      fx.tween(shell.mesh.scale, { x: 3.2, y: 3.2, z: 3.2, duration: 0.22, ease: 'expo.out', overwrite: true });
      shell.inten.value = 1.4;
      fx.tween(shell.inten, { value: 0, duration: 0.16, ease: 'power2.out', overwrite: true });
      // the crazed pane flares, bursts towards the lens and falls away with the slivers
      cracks.inten.value = 3.2;
      fx.tween(cracks.grow, { value: 1.25, duration: 0.08, ease: 'expo.out', overwrite: true });
      fx.tween(cracks.mesh.scale, { x: 1.3, y: 1.3, duration: 0.2, ease: 'expo.out' });
      fx.tween(cracks.inten, { value: 0, duration: 0.16, ease: 'power2.out', overwrite: true });
      ghost?.dispose();
      ghost = null;

      fx.burst({
        count: 110,
        at: C,
        spread: 1.5,
        velocity: { radial: [2.5, 7.5] },
        life: [0.35, 0.75],
        size: [0.03, 0.08],
        color: [ICE, WHITE_ICE, BLUE],
        drag: 2.4,
        gravity: 3,
        shape: 'square',
        spin: [-14, 14],
        intensity: [2.2, 3.2],
      });
      fx.burst({
        count: 60,
        at: C,
        spread: 0.5,
        velocity: { radial: [5, 11] },
        life: [0.18, 0.4],
        size: [0.02, 0.05],
        color: [WHITE_ICE, ICE],
        drag: 3,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.2,
      });
      fx.burst({
        count: 26,
        at: C,
        spread: [1.6, 0.9, 0.6],
        velocity: { radial: [1.5, 4] },
        // gone by ~2.35 s: the closing frames belong to the slab
        life: [0.5, 0.78],
        size: [0.05, 0.11],
        color: ['#AFC4E6', '#6C7FA8', '#DCE8F7'],
        gravity: 7,
        drag: 1.3,
        shape: 'shard',
        spin: [-10, 10],
        blend: 'alpha',
        intensity: 0.9,
      });
      for (const s of ctx.tableSlabs) fx.jolt(s.group, { height: 0.05 + Math.random() * 0.05, tilt: 0.05, duration: 0.5, delay: Math.random() * 0.08 });
    }, [], SHATTER);
    tl.call(() => {
      fx.post('chroma', 0, 0.4);
      for (const r of rifts) fx.remove(r.mesh);
    }, [], SHATTER + 0.2);
    tl.call(() => {
      fx.remove(shell.mesh);
      fx.remove(veil.mesh);
      fx.remove(cracks.mesh);
      fx.remove(swords.mesh);
    }, [], SHATTER + 0.3);

    // the real slab snaps into the centre as the cuts collapse
    reveal(ctx, tl, SHATTER);
    enterFrom(ctx, tl, SHATTER, { offset: [0, 0, 0.3], rot: [0, 0, -0.05], scale: 1.1, duration: 0.42, ease: 'expo.out' });
    tl.fromTo(slab.body.position, { x: 0.16 }, { x: 0, duration: 0.3, ease: 'expo.out', immediateRender: false }, SHATTER);
    tl.call(() => slab.pulse(2.0, 0.6), [], SHATTER + 0.02);
    rattle(ctx, tl, SHATTER + 0.3, 0.012, 0.18, 5);

    /* ── aftermath ─────────────────────────────────────────────────────── */
    tl.call(() => {
      fx.burst({
        count: 40,
        at: [C.x, C.y + 1.1, C.z + 0.3],
        spread: [2.2, 0.5, 1],
        velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.15, 0.45] },
        // a brief fall that has melted away before the final frames (≤ ~2.42 s)
        life: [0.45, 0.68],
        size: [0.012, 0.026],
        color: [ICE, WHITE_ICE],
        gravity: 0.3,
        shape: 'dot',
        intensity: 2.2,
      });
    }, [], SHATTER + 0.18);
    tl.call(() => {
      void fx.cameraTo('mythic', { duration: 0.55, ease: 'power2.inOut' });
      slab.sweep(0.5, 1.6);
    }, [], 1.84);
    tl.call(() => {
      unHooks();
      fx.remove(slivers.mesh);
      fx.remove(glint.mesh);
    }, [], 2.3);

    settle(ctx, tl, 2.3, 0.2);
    tl.to({}, { duration: 0.05 }, '>');
  },
};

export default judgmentCut;
