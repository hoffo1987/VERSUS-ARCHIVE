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
  mix,
  dot,
  cross,
  normalize,
  attribute,
  cameraPosition,
  normalView,
  normalWorld,
  positionViewDirection,
  texture,
  luminance,
  mx_noise_float,
  mx_worley_noise_vec2,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, enterFrom, settle, rattle, mixHex } from '../choreo';
import { cutscene, orbit, SHOT, el, portraitTexture } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  JIGEN-ZAN · ZETSU // TAGLIO DEL GIUDIZIO — Vergil (Devil May Cry)     ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  Grammar: a swordsman who never moves. Long, still, cold frames; the violence happens *between* the
 *  frames (you never see the blade move — only what it has already cut). Sound is sparse: rain hiss, two
 *  thunders, one draw, eight cuts, one *click*, then glass. Blue/ice on near-black, no warm light until the
 *  hero frame.
 *
 *  I · PRESAGIO — «la tempesta che si avvicina»
 *  S1 0.00–0.82  MACRO, low 3/4 from P2's side on YAMATO itself: a black-lacquered katana (in-engine prop:
 *                lacquer saya, gold mokkō tsuba, white/black diamond-wrapped tsuka) floats level over the
 *                pedestal in the iai position, edge up. The vault is black; RAIN falls through the key cone
 *                (the storm atop the Temen-ni-gru, DMC3), a distant thunder flickers the room. At 0.56 the
 *                invisible thumb pushes the tsuba — koiguchi wo kiru: three centimetres of steel slide out,
 *                a glint runs over the habaki, *tick*.
 *                Caption: «Potere… mi serve più potere.» (DMC3, "I need more power!").
 *                SFX: mythic_thunder (far, slowed) · card_whoosh hiss · ui_click + stat_tick (the koiguchi).
 *  S2 0.82–1.56  WIDE, low from the players' left, the whole vault in the storm: SUMMONED SWORDS tick into
 *                being one by one around Yamato and chase each other tip-to-hilt on a tilted ring (Spiral
 *                Swords). Behind the pedestal VERGIL looms in the haze, materialising from the top down — a
 *                giant dark silhouette, rim-lit in ice, against churning storm-cloud light (custom alpha-cut
 *                figure: the portrait is a cut-out, which the kit's apparition cannot mask). A second thunder
 *                lights the clouds behind him: black on white for two frames. SFX: vfx_frost, mythic_thunder.
 *
 *  II · MANIFESTAZIONE
 *  S3 1.56–2.32  LOW HERO, dutch, pushing in under the floating sword: the swords halt and lock onto eight
 *                points in space (Blistering formation). CUT-IN from the left (slant +7°): Vergil's eyes,
 *                «次元斬» — and the classic samurai beat, the reflection of the blade sliding across his eyes.
 *                2.16 THE DRAW — SPEED RAMP 0.2: the sfxKey swells, the hilt is suddenly a hand-span further
 *                out, a single rising cut tears across the whole frame. You never saw it move.
 *  S4 2.32–2.88  MEDIUM, frontal: the eight Judgment Cuts in two volleys (4+4, micro hit-stops), each
 *                heralded by a summoned sword darting into its point: hair-thin strokes rip a sphere of space
 *                at eight depths; every one leaves a rift (ice edges, deep-blue core) and sheds slivers of
 *                "cut space". The broken outline of the sphere of cut space.
 *  S5 2.88–3.56  PROFILE, lateral dolly — JUDGMENT CUT END: time STOPS. The rain freezes mid-air into
 *                hanging glass beads (the parallax shows rifts and drops at every depth), the slivers hang.
 *                Vergil's storm silhouette surfaces behind the fractures while Yamato slides home, slow,
 *                and space crazes like struck glass from the centre (絶 fades in, completing 次元斬・絶).
 *                SFX: vfx_shadow (the world inhales), card_whoosh slowed, clash_crack crackle.
 *  S6 3.56–3.94  MACRO, frontal on the koiguchi: the last two centimetres — slow, slow, then *CLICK* (3.80).
 *                0.14 s of near-black silence: only the rift hairlines and the crazed pane keep burning.
 *
 *  III · HERO FRAME
 *  S7 3.94–5.86  Hard cut, frontal, blown back: EVERYTHING SHATTERS at once — SPEED RAMP 0.3 on the blast:
 *                the crazed pane, the rifts, the slivers, the frozen rain all blow outward; one last long
 *                horizontal cut crosses the frame; Yamato is gone and the real slab snaps into its place.
 *                Colour floods back. HERO FRAME + title at 4.22, the camera eases to the mythic pose, the
 *                rain has stopped (the storm has passed). settle 5.62 → 5.84.
 *
 *  Source nods: Yamato and the iai of Judgment Cut (koiguchi push, the slow sheathe, the tsuba *click* that
 *  detonates everything) · Summoned Swords (Spiral → Blistering) · Judgment Cut End (time stops, the screen
 *  crazes like glass, 次元斬・絶) · DMC3's rain on the Temen-ni-gru / "the storm that is approaching" ·
 *  "I need more power!" · the blade's reflection across the eyes.
 */

type FU = THREE.UniformNode<'float', number>;

/* ── timeline beats (s) ─────────────────────────────────────────────────── */
const T_THUNDER_A = 0.22;
const T_KOIGUCHI = 0.56;
const T_S2 = 0.82;
const T_SUMMON = 0.88;
const T_THUNDER_B = 1.2;
const T_S3 = 1.56;
const T_CUTIN = 1.62;
const T_LOCK = 1.8;
const T_DRAW = 2.16;
const T_S4 = 2.32;
const T_FREEZE = 2.84;
const T_S5 = 2.88;
const SHEATHE = 2.98;
const T_S6 = 3.56;
const CLICK = 3.8;
const SHATTER = 3.94;
const T_HERO = 4.22;
const T_SETTLE = 5.62;

/** The eight cuts: offset from the slab rest centre, stroke direction (screen-plane radians), length, time. */
interface CutSpec {
  off: readonly [number, number, number];
  angle: number;
  len: number;
  t: number;
}
const CUT0 = 2.34;
const CUTS: readonly CutSpec[] = [
  { off: [-0.3, 0.42, 0.55], angle: 0.42, len: 4.4, t: CUT0 },
  { off: [0.55, -0.22, -0.75], angle: 2.23, len: 3.8, t: CUT0 + 0.05 },
  { off: [0.3, 0.5, 0.25], angle: -1.82, len: 3.4, t: CUT0 + 0.1 },
  { off: [-0.5, -0.42, -0.3], angle: 2.9, len: 4.8, t: CUT0 + 0.155 },
  { off: [0.62, 0.05, 0.9], angle: 0.82, len: 3.2, t: CUT0 + 0.26 },
  { off: [-0.62, 0.1, -1.05], angle: 1.76, len: 3.8, t: CUT0 + 0.31 },
  { off: [0.1, -0.6, 0.42], angle: -2.98, len: 4.4, t: CUT0 + 0.365 },
  { off: [-0.2, 0.72, -0.45], angle: -0.58, len: 4.0, t: CUT0 + 0.42 },
];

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

/* ── Yamato (world): the koiguchi (scabbard mouth), the draw distances ──── */
const YAMATO_POS: readonly [number, number, number] = [0.12, 1.36, -0.2];
const YAMATO_TILT_Z = 0.05;
const YAMATO_TILT_Y = -0.12;
/** Thumb push (koiguchi wo kiru) and the drawn length after the iai. */
const PUSH = 0.035;
const DRAWN = 0.55;

/** Rain volume. */
const RAIN_N = 760;
const RAIN_H = 6.2;

/** Centre height of the giant silhouette in the storm. */
const GIANT_Y = 3.15;

/**
 * Cut-in calibration on public/assets/portraits/vergil.webp (640 × 768, white background, Yamato held upright):
 * the eyes sit at (325, 285) and (367, 283) px — the midpoint (345, 285).
 */
const EYES_FOCUS: readonly [number, number] = [345 / 640, 285 / 768];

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
  mesh.renderOrder = -3; // before the apparition (-2): the giant stands in front of the dark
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


/*
 * ── the storm: GPU rain ──
 * One mesh of camera-facing streak quads, positioned entirely in the vertex stage from a per-drop seed and a
 * clock the cutscene drives (so the rain follows speed ramps — and stops dead when time stops). `motion` 1 is
 * falling streaks, 0 frozen beads; `blow` pushes every drop away from the centre (the shatter).
 */
interface Rain {
  mesh: THREE.Mesh;
  clock: FU;
  motion: FU;
  inten: FU;
  flash: FU;
  blow: FU;
}
function makeRain(fx: FxScope, centre: THREE.Vector3, tint: string): Rain {
  const clock = uniform(0);
  const motion = uniform(1);
  const inten = uniform(0);
  const flash = uniform(0);
  const blow = uniform(0);
  const n = RAIN_N;
  const seed = new Float32Array(n * 16);
  const corner = new Float32Array(n * 8);
  const pos = new Float32Array(n * 12);
  const index: number[] = [];
  const CORNERS = [-0.5, 0, 0.5, 0, 0.5, 1, -0.5, 1];
  for (let i = 0; i < n; i++) {
    // 40 % of the drops close around the pedestal (close-ups need density), the rest over the whole vault
    const near = i < n * 0.4;
    const x = near ? (Math.random() - 0.5) * 3.6 : (Math.random() - 0.5) * 12;
    const z = near ? -1.7 + Math.random() * 3.0 : -3.4 + Math.random() * 6.4;
    const ph = Math.random();
    const k = Math.random();
    for (let c = 0; c < 4; c++) {
      const v = i * 4 + c;
      seed.set([x, z, ph, k], v * 4);
      corner[v * 2] = CORNERS[c * 2]!;
      corner[v * 2 + 1] = CORNERS[c * 2 + 1]!;
      pos.set([x, 1, z], v * 3);
    }
    const b = i * 4;
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 4));
  geo.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  geo.setIndex(index);

  const cU = uniform(centre.clone());
  const s = attribute('seed', 'vec4');
  const cn = attribute('corner', 'vec2');
  const speed = s.w.mul(0.5).add(0.8).mul(7.2);
  const y = fract(s.z.sub(clock.mul(speed).div(RAIN_H))).mul(RAIN_H).add(0.02);
  const base = vec3(s.x, y, s.y);
  const d = base.sub(cU);
  const dist = length(d).max(0.05);
  const p = base.add(d.div(dist).mul(blow.mul(2.8).div(dist.add(0.45))));
  const len = mix(float(0.026), float(0.36), motion);
  const wid = mix(float(0.017), float(0.0085), motion);
  const right = normalize(cross(vec3(0, 1, 0), cameraPosition.sub(p)));
  const up = vec3(motion.mul(0.05), 1, 0);
  const mat = additiveMat(fx);
  mat.positionNode = p.add(right.mul(cn.x.mul(wid))).add(up.mul(cn.y.sub(0.5).mul(len)));
  const q = vec2(cn.x.mul(2.0), cn.y.mul(2.0).sub(1.0));
  const shape = smoothstep(1.0, 0.15, length(q));
  // a falling drop's head (bottom) is brighter than its tail
  const head = mix(float(1), float(1).sub(cn.y.mul(0.7)), motion);
  const cone = smoothstep(3.8, 0.3, length(vec2(s.x.sub(cU.x), s.y.sub(cU.z)))).mul(0.75).add(0.25);
  const bead = mix(float(2.2), float(1), motion);
  mat.colorNode = color(tint)
    .mul(shape.mul(head).mul(cone).mul(bead))
    .mul(s.w.mul(0.55).add(0.45))
    .mul(flash.mul(3.0).add(1.0))
    .mul(inten);
  mat.opacityNode = float(1);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 22;
  mesh.frustumCulled = false;
  return { mesh, clock, motion, inten, flash, blow };
}

/*
 * ── Vergil in the storm: the giant silhouette behind the pedestal ──
 * The kit's apparition ignores the portrait's alpha, and this portrait is a cut-out (transparent background
 * with compression garbage under it), so the figure is drawn here: alpha-cut, a deep-navy body whose light
 * (hair, face, the steel) reads in ice, and a rim of light along the silhouette — backlit by the storm. A
 * lightning `flash` blows it out to a white-hot outline for a frame. Normal blending: it is a dark figure that
 * stands in front of the vault, not a glow. It materialises from the top down with a burning ice edge.
 */
interface StormFigure {
  mesh: THREE.Mesh;
  reveal: FU;
  opacity: FU;
  flash: FU;
  detail: FU;
}
function makeStormFigure(fx: FxScope, tex: THREE.Texture, height: number, deep: string, ice: string): StormFigure {
  const img = tex.image as { width?: number; height?: number } | undefined;
  const aspect = img?.width && img?.height ? img.width / img.height : 0.83;
  const reveal = uniform(0);
  const opacity = uniform(1);
  const flash = uniform(0);
  const detail = uniform(1);
  const deepU = uniform(new THREE.Color(deep));
  const iceU = uniform(new THREE.Color(ice));
  const m = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const q = uv();
  const px = texture(tex, q);
  const a = smoothstep(0.35, 0.9, px.a);
  const dx = 0.0042;
  const dy = dx * aspect;
  const aMin = texture(tex, q.add(vec2(dx, 0)))
    .a.min(texture(tex, q.sub(vec2(dx, 0))).a)
    .min(texture(tex, q.add(vec2(0, dy))).a)
    .min(texture(tex, q.sub(vec2(0, dy))).a);
  const rim = a.mul(float(1).sub(aMin)).clamp(0, 1);
  const lum = luminance(px.rgb);
  const k = smoothstep(0.08, 0.62, lum).mul(detail.add(flash.mul(0.6))).min(1.0);
  const fill = mix(deepU.mul(0.42), iceU, k);
  // dissolve from the top down, roughened by noise, with a burning ice edge
  const n = mx_noise_float(vec3(q.x.mul(7.0), q.y.mul(9.0), 1.7)).mul(0.5).add(0.5);
  const field = float(1).sub(q.y).mul(0.72).add(n.mul(0.28));
  const dv = reveal.mul(1.24).sub(0.12).sub(field);
  const vis = smoothstep(0.0, 0.04, dv);
  const burn = smoothstep(0.03, 0.0, abs(dv.sub(0.015))).mul(step(reveal, 0.999)).mul(step(0.001, reveal));
  const foot = smoothstep(0.0, 0.24, q.y);
  m.colorNode = fill
    .mul(flash.mul(1.6).add(1.0))
    .add(iceU.mul(rim.mul(flash.mul(2.6).add(0.95))))
    .add(iceU.mul(burn.mul(1.6)));
  m.opacityNode = a.mul(vis).add(burn.mul(a)).clamp(0, 1).mul(foot).mul(opacity);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(height * aspect, height), m);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, reveal, opacity, flash, detail };
}

/*
 * ── the storm behind him: slow churning cloud-light, lit from inside by the lightning ──
 * An additive radial glow of drifting noise (deep blue), behind the giant silhouette; `flash` turns it into a
 * sheet of white-blue cloud for a frame, so Vergil stands out black-on-light like a figure against lightning.
 */
function makeStormGlow(fx: FxScope, blue: string, ice: string): { mesh: THREE.Mesh; inten: FU; flash: FU } {
  const inten = uniform(0);
  const flash = uniform(0);
  const blueU = uniform(new THREE.Color(blue));
  const iceU = uniform(new THREE.Color(ice));
  const mat = additiveMat(fx);
  const q = uv().sub(0.5).mul(vec2(2.0, 2.0));
  const r = length(q);
  const t = time.mul(0.12);
  const n1 = mx_noise_float(vec3(q.x.mul(2.2).add(t), q.y.mul(3.0), t.mul(0.7))).mul(0.5).add(0.5);
  const n2 = mx_noise_float(vec3(q.x.mul(5.5).sub(t.mul(1.6)), q.y.mul(7.0), 3.1)).mul(0.5).add(0.5);
  const cloud = n1.mul(0.7).add(n2.mul(0.3)).pow(1.6);
  const fall = smoothstep(0.98, 0.12, r);
  const body = cloud.mul(fall);
  mat.colorNode = blueU.mul(body.mul(0.55)).mul(inten).add(iceU.mul(body.mul(cloud).mul(flash.mul(1.6))));
  mat.opacityNode = float(1);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(13, 9), mat);
  mesh.renderOrder = -2.5;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { mesh, inten, flash };
}

/*
 * ── YAMATO: the katana, in-engine ──
 * Local frame: +x towards the hilt; the koiguchi (scabbard mouth) at x = 0. `hilt` (tsuba, habaki, tsuka,
 * kashira and the blade, which runs back inside the saya) slides along +x: hilt.position.x is the drawn length.
 * Fake-lit basic materials (a soft key from above, an ice rim, a lacquer highlight) so it reads in a black room.
 */
interface Yamato {
  group: THREE.Group;
  hilt: THREE.Group;
  /** overall light level, thunder/cut flash, glint position along the blade (0 habaki → 1 tip). */
  glow: FU;
  flash: FU;
  glint: FU;
}
function makeYamato(fx: FxScope, ice: string): Yamato {
  const glow = uniform(0.6);
  const flash = uniform(0);
  const glint = uniform(-1);
  const iceU = uniform(new THREE.Color(ice));
  const L = vec3(0.32, 0.88, 0.42).normalize();
  const lam = dot(normalWorld, L).max(0.0);
  const facing = abs(dot(normalView, positionViewDirection));
  const fres = float(1).sub(facing).pow(2.4);
  const light = glow.add(flash.mul(2.2));

  const lit = (base: string, rim: number, spec: number): THREE.MeshBasicNodeMaterial => {
    const m = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
    const hi = smoothstep(0.82, 0.99, normalWorld.y).mul(facing.pow(0.6)).mul(spec);
    m.colorNode = color(base)
      .mul(lam.mul(0.85).add(0.22))
      .mul(light)
      .add(iceU.mul(fres.mul(rim)).mul(light))
      .add(vec3(0.85, 0.92, 1.0).mul(hi).mul(light));
    return m;
  };

  const lacquer = lit('#0C0F17', 0.55, 0.9);
  const gold = lit('#A8813E', 0.35, 1.4);
  // the mokkō tsuba: antique gold, a raised rim and two engraved rings (cap uvs are the shape's own coordinates)
  const tsubaMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  {
    const r = length(uv().mul(vec2(1, 1 / 1.16)));
    const rings = smoothstep(0.0035, 0.0, abs(r.sub(0.044))).add(smoothstep(0.003, 0.0, abs(r.sub(0.031))).mul(0.7));
    const rimBand = smoothstep(0.052, 0.058, r);
    const base = mix(color('#5E4420'), color('#C29A52'), rimBand.mul(0.7).add(0.2)).mul(float(1).sub(rings.mul(0.6)));
    const hi = smoothstep(0.82, 0.99, normalWorld.y).mul(facing.pow(0.6));
    tsubaMat.colorNode = base
      .mul(lam.mul(0.85).add(0.3))
      .mul(light)
      .add(iceU.mul(fres.mul(0.4)).mul(light))
      .add(vec3(1.0, 0.92, 0.75).mul(hi).mul(light));
  }
  const silver = lit('#8E97A6', 0.5, 1.2);

  // tsuka: white silk ito wrapped in crossing bands over black, the diamonds between them
  const tsukaMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  {
    const tu = uv().x;
    const tv = uv().y;
    const s1 = abs(fract(tu.mul(4.0).add(tv.mul(9.0))).sub(0.5));
    const s2 = abs(fract(tu.mul(4.0).sub(tv.mul(9.0))).sub(0.5));
    const ito = smoothstep(0.25, 0.19, s1).max(smoothstep(0.25, 0.19, s2));
    const base = mix(color('#0D0E12'), color('#E4E1DA'), ito);
    tsukaMat.colorNode = base.mul(lam.mul(0.8).add(0.25)).mul(light).add(iceU.mul(fres.mul(0.35)).mul(light));
  }

  // blade: steel with a wavy hamon along the (upturned) edge, a hot edge line and a travelling glint
  const bladeMat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  {
    const bu = uv().x;
    const bv = uv().y;
    const hamon = smoothstep(0.58, 0.64, bv.add(sin(bu.mul(95.0)).mul(0.035)));
    const edgeLine = smoothstep(0.88, 0.99, bv);
    const along = float(1).sub(bu);
    const g = exp(abs(along.sub(glint)).mul(-34.0));
    const steel = mix(color('#3C4552'), color('#AEB9C8'), bv);
    bladeMat.colorNode = steel
      .mul(light.mul(0.75))
      .add(iceU.mul(hamon.mul(0.45)).mul(light))
      .add(vec3(1, 1, 1).mul(edgeLine.mul(0.8)).mul(light))
      .add(iceU.mul(g.mul(4.0)))
      .add(vec3(1, 1, 1).mul(g.mul(edgeLine.add(0.3)).mul(3.0)));
  }

  const group = new THREE.Group();
  group.position.set(YAMATO_POS[0], YAMATO_POS[1], YAMATO_POS[2]);
  group.rotation.set(0, YAMATO_TILT_Y, YAMATO_TILT_Z);
  const along = (g: THREE.BufferGeometry, x: number, sy = 1.28, sz = 0.85): THREE.BufferGeometry => {
    g.rotateZ(-Math.PI / 2);
    g.scale(1, sy, sz);
    g.translate(x, 0, 0);
    return g;
  };
  const add = (parent: THREE.Object3D, g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh => {
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    parent.add(mesh);
    return mesh;
  };
  // saya (scabbard): lacquer body, silver koiguchi ring and kojiri cap
  add(group, along(new THREE.CylinderGeometry(0.026, 0.023, 1.06, 18), -0.53), lacquer);
  add(group, along(new THREE.CylinderGeometry(0.0295, 0.0295, 0.028, 18), -0.014), silver);
  add(group, along(new THREE.CylinderGeometry(0.0245, 0.027, 0.05, 18), -1.075), silver);

  const hilt = new THREE.Group();
  group.add(hilt);
  // mokkō tsuba (four lobes), gold
  const shape = new THREE.Shape();
  const N = 56;
  for (let k = 0; k <= N; k++) {
    const th = (k / N) * Math.PI * 2;
    const r = 0.066 * (0.84 + 0.16 * Math.abs(Math.cos(2 * th)));
    const px = Math.cos(th) * r;
    const py = Math.sin(th) * r * 1.16;
    if (k === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  const tsubaGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false, curveSegments: 2 });
  tsubaGeo.rotateY(Math.PI / 2);
  add(hilt, tsubaGeo, tsubaMat);
  // habaki (blade collar), the blade running back into the saya, the tsuka and its kashira
  add(hilt, new THREE.BoxGeometry(0.036, 0.036, 0.013).translate(-0.018, 0.002, 0), gold);
  add(hilt, new THREE.BoxGeometry(0.95, 0.03, 0.005).translate(-0.511, 0.002, 0), bladeMat);
  add(hilt, along(new THREE.CylinderGeometry(0.02, 0.0185, 0.32, 18), 0.172, 1.22, 0.9), tsukaMat);
  add(hilt, along(new THREE.CylinderGeometry(0.021, 0.02, 0.022, 18), 0.343, 1.22, 0.9), gold);
  fx.add(group);
  return { group, hilt, glow, flash, glint };
}

const judgmentCut: CinematicDef = {
  id: 'judgment-cut',
  title: 'TAGLIO DEL GIUDIZIO',
  subtitle: 'Vergil — lo spazio si apre in otto. Clic.',
  owner: 'vergil',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors } = ctx;
    const c = cutscene(ctx, tl);
    const BLUE = colors.primaryHex; // #2A4BD7
    const ICE = colors.secondaryHex; // #9FE8FF
    const WHITE_ICE = mixHex(ICE, '#FFFFFF', 0.65);
    const DEEP = mixHex(BLUE, '#05070F', 0.45);
    const RAIN = mixHex(ICE, '#DCE6F2', 0.6);
    const C = rest.position.clone();

    /* ── build everything up-front (pipelines compile during the prelude) ── */
    const yam = makeYamato(fx, ICE);
    yam.group.updateMatrixWorld(true);
    const koiguchi = yam.group.localToWorld(new THREE.Vector3(0, 0, 0));
    /** world point of the hilt assembly (habaki at x ≈ −0.02), read at call time */
    const hiltPoint = (x: number, out: THREE.Vector3): THREE.Vector3 => {
      yam.group.updateMatrixWorld(true);
      return yam.hilt.localToWorld(out.set(x, 0, 0.012));
    };

    const rain = makeRain(fx, C, RAIN);
    fx.add(rain.mesh);

    const giant = makeStormFigure(fx, portraitTexture(slab), 5.4, '#0B1430', mixHex(ICE, '#FFFFFF', 0.25));
    giant.mesh.position.set(0.45, GIANT_Y, -3.3);
    fx.add(giant.mesh);
    const storm = makeStormGlow(fx, BLUE, mixHex(ICE, '#FFFFFF', 0.4));
    storm.mesh.position.set(0.45, GIANT_Y + 0.6, -3.55);
    fx.add(storm.mesh);
    const rainRate = { v: 1 };

    const glint = makeStreak(fx, ICE);
    glint.mesh.visible = false;
    fx.add(glint.mesh);

    const shell = makeShell(fx, BLUE);
    shell.mesh.position.copy(C);
    fx.add(shell.mesh);

    // behind the deepest rift, in front of the back wall and pillars (opaque things nearer win the depth test)
    const veil = makeVeil(fx);
    veil.mesh.position.set(0, 1.6, C.z - 3.2);
    fx.add(veil.mesh);

    const rifts = CUTS.map((cs, i) => {
      const r = makeRift(fx, cs.len, i * 3.7 + 1.3, BLUE, ICE);
      r.mesh.position.set(C.x + cs.off[0], C.y + cs.off[1], C.z + cs.off[2]);
      fx.add(r.mesh);
      return r;
    });

    const slivers = new Slivers(fx, CUTS.length * (FRAGS_PER_CUT + FRAGS_AT_SHATTER) + 8, BLUE, ICE);
    fx.add(slivers.mesh);

    // the Summoned Swords orbit Yamato; sword i heralds cut i (it darts to that rift's centre)
    const swordC = new THREE.Vector3(-0.15, C.y + 0.02, -0.24);
    const swords = new SummonedSwords(fx, swordC, rifts.map((r) => r.mesh.position), BLUE, ICE);
    fx.add(swords.mesh);

    const cracks = makeSpaceCracks(fx, WHITE_ICE);
    cracks.mesh.position.set(C.x, C.y + 0.04, C.z + 0.55);
    fx.add(cracks.mesh);

    const unHooks = fx.onUpdate((dt) => {
      rain.clock.value += dt * rainRate.v;
      slivers.update(dt);
      swords.update(dt);
      shell.mesh.quaternion.copy(fx.camera.quaternion);
      cracks.mesh.quaternion.copy(fx.camera.quaternion);
      giant.mesh.quaternion.copy(fx.camera.quaternion);
      storm.mesh.quaternion.copy(fx.camera.quaternion);
    });

    // scratch vectors (only used inside tl.call spawns)
    const dir = new THREE.Vector3();
    const perp = new THREE.Vector3();
    const fwd = new THREE.Vector3();
    const pt = new THREE.Vector3();
    const vel = new THREE.Vector3();

    /** Thunder somewhere above the vault: the room flickers white twice. */
    const thunder = (t: number, s: number, rate: number): void => {
      tl.call(() => {
        fx.sfx('mythic_thunder', { volume: 0.32 * s + 0.1, rate });
        fx.ambience(0.55 * s, 0.02);
        fx.post('exposure', 0.95, 0.02);
        fx.light([-2.6, 5.6, -4.2], { color: '#CFE4FF', intensity: 55 * s, distance: 24, duration: 0.3 });
        fx.haze('#9DB6D8', 0.7 * s, 0.6);
      }, [], t);
      tl.fromTo(rain.flash, { value: 1.2 * s }, { value: 0, duration: 0.3, ease: 'power2.out', immediateRender: false }, t);
      tl.fromTo(yam.flash, { value: 0.7 * s }, { value: 0, duration: 0.28, ease: 'power2.out', immediateRender: false }, t);
      tl.call(() => {
        fx.ambience(0.04, 0.05);
        fx.post('exposure', 0.7, 0.06);
      }, [], t + 0.05);
      tl.call(() => fx.ambience(0.32 * s, 0.015), [], t + 0.11);
      tl.call(() => {
        fx.ambience(0.05, 0.3);
        fx.post('exposure', 0.72, 0.3);
      }, [], t + 0.14);
    };

    /* ═════════ I · PRESAGIO ═════════════════════════════════════════════════════════════ */
    c.begin();
    c.blackout(0, { ambience: 0.05, exposure: 0.72, key: 0.18, duration: 0.3 });
    tl.call(() => {
      fx.post('saturation', 0.45, 0.4);
      fx.key({ color: DEEP, intensity: 0.35, angle: 0.3, duration: 0.4 });
      fx.pedestalGlow(BLUE, 0.9, 0.4);
      fx.haze(BLUE, 0.45, 1.6);
      fx.tween(veil.opacity, { value: 0.5, duration: 0.5, ease: 'power2.out' });
      fx.sfx('card_whoosh', { volume: 0.16, rate: 0.42 });
    }, [], 0);
    tl.fromTo(rain.inten, { value: 0 }, { value: 0.9, duration: 0.35, ease: 'power1.out', immediateRender: false }, 0);
    c.caption(0.16, { speaker: 'Vergil', line: 'Potere… mi serve più potere.', original: 'I need more power!', cps: 34, hold: 0.85 });

    // S1 — macro on Yamato in the rain
    const T1: [number, number, number] = [koiguchi.x + 0.06, koiguchi.y + 0.01, koiguchi.z];
    c.shot(0, orbit({ target: T1, yaw: 36, pitch: -6, dist: 1.3, fov: 34 }), {
      to: orbit({ target: T1, yaw: 27, pitch: -3, dist: 1.02, fov: 32 }),
      hold: T_S2,
      roll: 0.04,
      rollTo: 0.0,
    });
    thunder(T_THUNDER_A, 0.55, 0.72);
    // koiguchi wo kiru: the thumb pushes the tsuba, three centimetres of steel catch the light
    tl.to(yam.hilt.position, { x: PUSH, duration: 0.06, ease: 'power3.out' }, T_KOIGUCHI);
    tl.fromTo(yam.glint, { value: -0.02 }, { value: 0.09, duration: 0.22, ease: 'sine.inOut', immediateRender: false }, T_KOIGUCHI + 0.03);
    tl.set(yam.glint, { value: -1 }, T_KOIGUCHI + 0.26);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 0.55, rate: 0.62, pitchJitter: 0 });
      fx.sfx('stat_tick', { volume: 0.4, rate: 0.55 });
      hiltPoint(-0.03, pt);
      fx.burst({ count: 1, at: pt, life: 0.3, size: 0.12, endScale: 0.3, color: WHITE_ICE, shape: 'star', intensity: 3.2, spin: 2 });
    }, [], T_KOIGUCHI + 0.04);

    // S2 — wide: the swords are summoned, Vergil looms in the storm
    c.shot(T_S2, orbit({ target: [0.3, 2.95, -2.2], yaw: -25, pitch: -3, dist: 9.9, fov: 46 }), {
      to: orbit({ target: [0.3, 3.0, -2.2], yaw: -20, pitch: -4, dist: 9.1, fov: 46 }),
      hold: T_S3 - T_S2,
      roll: 0.03,
      rollTo: 0.0,
    });
    // Vergil looms behind the pedestal, materialising from the top down, drifting up a hair
    tl.set(giant.mesh, { visible: true }, T_S2 + 0.02);
    tl.fromTo(giant.reveal, { value: 0 }, { value: 1, duration: 0.5, ease: 'power2.out', immediateRender: false }, T_S2 + 0.02);
    tl.fromTo(giant.mesh.position, { y: GIANT_Y - 0.15 }, { y: GIANT_Y + 0.15, duration: T_S4 - T_S2, ease: 'sine.inOut', immediateRender: false }, T_S2);
    tl.set(giant.mesh, { visible: false }, T_S4);
    tl.set(storm.mesh, { visible: true }, T_S2);
    tl.fromTo(storm.inten, { value: 0 }, { value: 1, duration: 0.4, ease: 'power1.out', immediateRender: false }, T_S2);
    tl.set(storm.mesh, { visible: false }, T_S4);
    tl.fromTo(storm.flash, { value: 1 }, { value: 0, duration: 0.32, ease: 'power2.out', immediateRender: false }, T_THUNDER_B);
    tl.to(storm.flash, { value: 0.55, duration: 0.015 }, T_THUNDER_B + 0.11);
    tl.to(storm.flash, { value: 0, duration: 0.3, ease: 'power2.out' }, T_THUNDER_B + 0.13);
    // the second thunder: the giant blazes white along his outline against the storm
    tl.to(giant.flash, { value: 1, duration: 0.02 }, T_THUNDER_B);
    tl.to(giant.flash, { value: 0.05, duration: 0.3, ease: 'power2.out' }, T_THUNDER_B + 0.05);
    tl.to(giant.flash, { value: 0.6, duration: 0.015 }, T_THUNDER_B + 0.11);
    tl.to(giant.flash, { value: 0, duration: 0.3, ease: 'power2.out' }, T_THUNDER_B + 0.13);
    thunder(T_THUNDER_B, 1, 0.95);

    // Summoned Swords tick into being round the ring and chase each other
    tl.call(() => fx.sfx('vfx_frost', { volume: 0.7, rate: 1.22 }), [], T_SUMMON);
    tl.to(swords, { orbit: -0.3, duration: T_LOCK - T_SUMMON + 0.1, ease: 'power2.out' }, T_SUMMON);
    SWORD_SLOT.forEach((slot, i) => {
      const t = T_SUMMON + slot * 0.045;
      tl.to(swords.sw[i]!, { s: 1, duration: 0.16, ease: 'back.out(2.4)' }, t);
      tl.call(() => {
        swords.ringPoint(i, pt);
        fx.burst({ count: 1, at: pt, life: 0.22, size: 0.22, endScale: 0.3, color: WHITE_ICE, shape: 'star', intensity: 2.4, spin: 3 });
      }, [], t + 0.02);
    });

    /* ═════════ II · MANIFESTAZIONE ══════════════════════════════════════════════════════ */
    // S3 — low hero under the floating sword; the swords lock on, the eyes, the draw
    c.shot(T_S3, orbit({ target: [-0.1, 1.55, -0.25], yaw: -14, pitch: -12, dist: 2.75, fov: 46 }), {
      to: orbit({ target: [-0.05, 1.55, -0.25], yaw: -9, pitch: -9, dist: 2.3, fov: 45 }),
      hold: T_S4 - T_S3,
      roll: -0.08,
      rollTo: -0.03,
    });
    tl.call(() => {
      fx.tween(veil.opacity, { value: 0.72, duration: 0.3, overwrite: true });
      fx.key({ color: DEEP, intensity: 0.5, angle: 0.24, duration: 0.3 });
      fx.post('saturation', 0.32, 0.3);
    }, [], T_S3);
    tl.to(swords, { aim: 1, duration: 0.12, ease: 'power3.out' }, T_LOCK);
    tl.to(swords.inten, { value: 2.4, duration: 0.04, ease: 'power2.in' }, T_LOCK);
    tl.to(swords.inten, { value: 1.4, duration: 0.18, ease: 'power2.out' }, T_LOCK + 0.05);
    tl.call(() => fx.sfx('vfx_mech', { volume: 0.25, rate: 1.4 }), [], T_LOCK);

    const band = c.cutIn(T_CUTIN, {
      focus: EYES_FOCUS,
      zoom: 0.15,
      from: 'left',
      slant: 7,
      y: 0.28,
      height: 0.22,
      window: 0.42,
      label: '次元斬',
      labelFont: 'cjk',
      sublabel: 'jigen-zan · judgment cut',
      colorA: '#081127',
      colorB: ICE,
      in: 0.12,
      hold: 0.33,
      out: 0.1,
      seed: 8,
    });
    // the blade's reflection slides across his eyes (inside the art layer: it zooms with the portrait)
    {
      const ey = band.toWindow(EYES_FOCUS[0], EYES_FOCUS[1]).y;
      const hh = band.geom.height * 0.13;
      const sheen = el(
        'div',
        {
          position: 'absolute',
          left: '0',
          top: `${ey - hh / 2}px`,
          width: `${band.geom.width * 0.5}px`,
          height: `${hh}px`,
          background: 'linear-gradient(90deg, rgba(200,240,255,0) 0%, rgba(220,246,255,0.9) 45%, rgba(255,255,255,1) 50%, rgba(220,246,255,0.9) 55%, rgba(200,240,255,0) 100%)',
          mixBlendMode: 'screen',
          filter: 'blur(1px)',
          visibility: 'hidden',
        },
        band.art,
      );
      const w = band.geom.width;
      tl.set(sheen, { visibility: 'visible' }, T_CUTIN + 0.17);
      tl.fromTo(sheen, { x: -w * 0.55 }, { x: w * 1.05, duration: 0.2, ease: 'power2.inOut', immediateRender: false }, T_CUTIN + 0.17);
      tl.set(sheen, { visibility: 'hidden' }, T_CUTIN + 0.38);
    }
    tl.call(() => {
      fx.sfx('card_whoosh', { volume: 0.35, rate: 1.25 });
      fx.sfx('clash_standoff', { volume: 0.35, rate: 1.05 });
    }, [], T_CUTIN);
    tl.call(() => fx.sfx('stat_tick', { volume: 0.3, rate: 1.6 }), [], T_CUTIN + 0.24);

    // THE DRAW — you never see it move
    tl.call(() => fx.sfx(character.vfx.sfxKey || 'mythic_sword_draw', { volume: 1 }), [], T_DRAW - 0.14);
    c.ramp(T_DRAW - 0.02, 0.2, { in: 0.03, hold: 0.14, out: 0.14 });
    tl.to(yam.hilt.position, { x: DRAWN, duration: 0.035, ease: 'expo.out' }, T_DRAW);
    tl.fromTo(yam.glint, { value: 0.0 }, { value: 0.62, duration: 0.18, ease: 'power2.out', immediateRender: false }, T_DRAW + 0.02);
    tl.set(yam.glint, { value: -1 }, T_DRAW + 0.22);
    tl.call(() => {
      // the smear the blade left in the air, along its own length
      glint.mesh.visible = true;
      glint.mesh.position.set(koiguchi.x + DRAWN * 0.45, koiguchi.y + 0.03, koiguchi.z + 0.04);
      glint.mesh.quaternion.copy(fx.camera.quaternion);
      glint.mesh.scale.set(1.6, 0.09, 1);
      glint.inten.value = 4;
      fx.tween(glint.inten, { value: 0, duration: 0.22, ease: 'power2.out' });
      // one rising cut tears across the whole frame
      const at = new THREE.Vector3(0.1, C.y + 0.08, C.z + 0.75);
      fx.slash(at, { angle: 0.16, length: 9, width: 0.07, color: BLUE, intensity: 1.5, duration: 0.42 });
      fx.slash(at, { angle: 0.16, length: 8.6, width: 0.022, color: ICE, intensity: 2.6, duration: 0.34 });
      fx.sfx('vfx_slash', { volume: 0.7, rate: 0.95 });
      fx.flash(WHITE_ICE, 0.22, 0.12);
      fx.post('chroma', 0.014, 0.02, 'none');
      fx.post('saturation', 0.85, 0.06);
      fx.shake(0.3);
      fx.fov(3);
      fx.light([koiguchi.x + 0.3, koiguchi.y + 0.3, koiguchi.z + 0.6], { color: ICE, intensity: 14, duration: 0.2 });
      hiltPoint(-0.05, pt);
      fx.burst({ count: 1, at: pt, life: 0.24, size: 0.42, endScale: 0.2, color: WHITE_ICE, shape: 'star', intensity: 4, spin: 3 });
    }, [], T_DRAW);
    tl.call(() => fx.post('chroma', 0.003, 0.15), [], T_DRAW + 0.05);
    tl.to(yam.flash, { value: 0.6, duration: 0.02 }, T_DRAW);
    tl.to(yam.flash, { value: 0, duration: 0.25, ease: 'power2.out' }, T_DRAW + 0.03);

    // S4 — the eight cuts
    c.shot(T_S4, { position: [0, 1.66, 4.05], target: [0, 1.5, -0.45], fov: 40 }, {
      to: { position: [0.05, 1.64, 3.7], target: [0, 1.5, -0.45], fov: 40 },
      hold: T_S5 - T_S4,
    });
    // each sword darts into its point, gone the instant that point is cut
    CUTS.forEach((cs, i) => {
      tl.to(swords.sw[i]!, { f: 1, duration: SWORD_FLIGHT, ease: 'power2.in' }, cs.t - SWORD_FLIGHT);
      tl.set(swords.sw[i]!, { s: 0 }, cs.t);
    });

    const cutAt = (i: number) => {
      const cs = CUTS[i]!;
      const r = rifts[i]!;
      const m = r.mesh;
      m.quaternion.copy(fx.camera.quaternion);
      m.rotateZ(cs.angle);
      dir.set(1, 0, 0).applyQuaternion(m.quaternion);
      perp.set(0, 1, 0).applyQuaternion(m.quaternion);
      fwd.set(0, 0, 1).applyQuaternion(m.quaternion);
      const at = m.position;

      // the stroke itself: a hair-thin flick (blue bloom + ice hairline); the rift carries the colour
      fx.slash(at, { angle: cs.angle, length: cs.len * 1.12, width: 0.045, color: BLUE, intensity: 1.1, duration: 0.2 });
      fx.slash(at, { angle: cs.angle, length: cs.len * 1.06, width: 0.014, color: ICE, intensity: 1.9, duration: 0.16 });
      // the rift stays open behind it
      r.open.value = 0;
      r.inten.value = 2.0;
      fx.tween(r.open, { value: 1.06, duration: 0.09, ease: 'power3.out' });
      fx.tween(r.inten, { value: 0.72, duration: 0.4, ease: 'power2.out' });
      fx.tween(r.gap, { value: 0.15, duration: 0.9, ease: 'sine.out' });

      // sparks spat sideways out of the cut
      for (let k = 0; k < 4; k++) {
        const u = (k + 0.5) / 4 - 0.5;
        pt.copy(at).addScaledVector(dir, u * cs.len * 0.75);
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
        pt.copy(at).addScaledVector(dir, u * cs.len).addScaledVector(perp, side * 0.03);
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
        spread: [cs.len * 0.3, 0.3, 0.3],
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
    CUTS.forEach((cs, i) => {
      tl.call(() => cutAt(i), [], cs.t);
      tl.call(() => fx.post('chroma', 0.004, 0.12), [], cs.t + 0.04);
    });
    tl.call(() => {
      slivers.opacity.value = 1;
      // a faint rim marks the sphere of cut space (not an energy dome)
      fx.tween(shell.mesh.scale, { x: SHELL_R, y: SHELL_R, z: SHELL_R, duration: 0.35, ease: 'power2.out' });
      fx.tween(shell.inten, { value: 0.9, duration: 0.3, ease: 'power2.out' });
      fx.sfx('vfx_slash', { volume: 0.55, rate: 1.18, pan: -0.25 });
      fx.flash(ICE, 0.06, 0.08);
      fx.post('saturation', 0.9, 0.08);
    }, [], CUTS[0]!.t);
    tl.call(() => fx.hitStop(0.045, 0.06), [], CUTS[3]!.t + 0.02);
    tl.call(() => {
      fx.sfx('vfx_slash', { volume: 0.5, rate: 1.38, pan: 0.25 });
      fx.flash(ICE, 0.06, 0.08);
    }, [], CUTS[4]!.t);
    tl.call(() => fx.hitStop(0.05, 0.06), [], CUTS[7]!.t + 0.02);

    // JUDGMENT CUT END — time stops: the rain hangs in the air as glass beads, the slivers freeze
    tl.to(rainRate, { v: 0, duration: 0.1, ease: 'power2.out' }, T_FREEZE);
    tl.to(rain.motion, { value: 0, duration: 0.12, ease: 'power2.out' }, T_FREEZE);
    tl.call(() => {
      fx.tween(slivers, { speed: 0.04, duration: 0.25, ease: 'power2.out' });
      fx.post('saturation', 0.5, 0.3);
      fx.sfx('vfx_shadow', { volume: 0.5, rate: 0.75 });
    }, [], T_FREEZE - 0.02);

    // S5 — profile, lateral dolly: the frozen storm, the slow sheathe, space crazing
    c.shot(T_S5, orbit({ target: [0.05, 1.46, -0.35], yaw: 32, pitch: 5, dist: 3.9, fov: 38 }), {
      to: orbit({ target: [0.05, 1.46, -0.35], yaw: 20, pitch: 3, dist: 3.55, fov: 38 }),
      hold: T_S6 - T_S5,
      roll: 0.035,
      rollTo: 0.01,
    });
    // Vergil surfaces behind the fractures: the storm silhouette again (built up-front, so no mid-cutscene
    // shader compile), smaller and nearer, a spectral rim-lit figure resolving top-down behind the rifts
    tl.set(giant.mesh, { visible: true }, SHEATHE);
    tl.set(giant.mesh.position, { x: -1.5, y: 1.55, z: -2.2 }, SHEATHE);
    tl.set(giant.mesh.scale, { x: 0.5, y: 0.5, z: 0.5 }, SHEATHE);
    tl.set(giant.flash, { value: 0.35 }, SHEATHE);
    tl.fromTo(giant.opacity, { value: 0 }, { value: 0.62, duration: 0.3, ease: 'sine.out', immediateRender: false }, SHEATHE);
    tl.fromTo(giant.reveal, { value: 0 }, { value: 1, duration: 0.36, ease: 'power2.out', immediateRender: false }, SHEATHE);
    // gone at the cut to the koiguchi macro (from there he would only be stray outline fragments behind the tsuba)
    tl.set(giant.mesh, { visible: false }, T_S6);
    tl.call(() => {
      // overwrite: the cut-time tweens (real-time, outliving hit-stops) must not write back later
      for (const r of rifts) fx.tween(r.inten, { value: 0.5, duration: 0.25, overwrite: true });
      fx.sfx('card_whoosh', { volume: 0.3, rate: 0.5 });
    }, [], SHEATHE);
    // the blade slides home, slowly: light runs along it as it goes in
    tl.to(yam.hilt.position, { x: 0.075, duration: T_S6 - SHEATHE, ease: 'sine.inOut' }, SHEATHE);
    tl.fromTo(yam.glint, { value: 0.55 }, { value: 0.02, duration: T_S6 - SHEATHE, ease: 'sine.inOut', immediateRender: false }, SHEATHE);
    tl.set(yam.glint, { value: -1 }, T_S6 + 0.02);
    // space crazes like struck glass, a crackle in the stillness
    tl.set(cracks.inten, { value: 0.6 }, SHEATHE + 0.05);
    tl.fromTo(cracks.grow, { value: 0.04 }, { value: 0.24, duration: T_S6 - SHEATHE - 0.05, ease: 'sine.in', immediateRender: false }, SHEATHE + 0.05);
    tl.call(() => fx.sfx('clash_crack', { volume: 0.32, rate: 1.3 }), [], SHEATHE + 0.06);
    tl.call(() => fx.sfx('clash_crack', { volume: 0.24, rate: 1.55 }), [], SHEATHE + 0.34);
    c.stamp(SHEATHE + 0.04, { text: '絶', font: 'cjk', x: 0.79, y: 0.44, size: 0.3, color: ICE, hollow: true, enter: 'fade', hold: 0.28, out: 0.1, blend: 'screen' });

    // S6 — macro on the koiguchi: the last two centimetres… click
    const T6: [number, number, number] = [koiguchi.x + 0.03, koiguchi.y + 0.005, koiguchi.z];
    c.shot(T_S6, orbit({ target: T6, yaw: 6, pitch: 4, dist: 0.56, fov: 30 }), {
      to: orbit({ target: T6, yaw: 3, pitch: 3, dist: 0.47, fov: 30 }),
      hold: SHATTER - T_S6,
      ease: 'sine.out',
    });
    // the crazed pane moves in just behind the koiguchi (at the lens it would be a few giant bars)
    tl.call(() => {
      cracks.mesh.position.set(koiguchi.x, koiguchi.y, koiguchi.z - 0.2);
      cracks.mesh.scale.setScalar(0.2);
      cracks.inten.value = 0.9;
    }, [], T_S6);
    tl.to(yam.hilt.position, { x: 0, duration: CLICK - T_S6, ease: 'power3.in' }, T_S6);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 1, rate: 1.1, pitchJitter: 0 });
      fx.sfx('stat_tick', { volume: 0.5, rate: 0.7 });
      fx.fov(-1.6);
      fx.shake(0.06);
      pt.copy(koiguchi);
      pt.z += 0.03;
      fx.burst({ count: 1, at: pt, life: 0.16, size: 0.18, endScale: 0.2, color: WHITE_ICE, shape: 'star', intensity: 3.5, spin: 4 });
      fx.ambience(0, 0.06);
      fx.post('exposure', 0.5, 0.07);
      fx.post('saturation', 0.4, 0.07);
      fx.key({ intensity: 0.0, duration: 0.07 });
      fx.pedestalGlow(BLUE, 0.2, 0.07);
      fx.tween(yam.glow, { value: 0.18, duration: 0.08 });
      fx.tween(rain.inten, { value: 0.35, duration: 0.07 });
      fx.tween(shell.inten, { value: 0.15, duration: 0.07, overwrite: true });
      fx.tween(veil.opacity, { value: 0.86, duration: 0.07, overwrite: true });
      fx.tween(slivers.opacity, { value: 0.22, duration: 0.07, overwrite: true });
      for (const r of rifts) {
        fx.tween(r.inten, { value: 0.42, duration: 0.06, overwrite: true });
        fx.tween(r.flare, { value: 2.8, duration: SHATTER - CLICK, ease: 'power2.in', overwrite: true });
        fx.tween(r.gap, { value: 0.11, duration: SHATTER - CLICK, ease: 'power2.in', overwrite: true });
      }
    }, [], CLICK);
    // from the click the crazing races out across the whole frame
    tl.set(cracks.inten, { value: 1.1 }, CLICK + 0.015);
    tl.to(cracks.grow, { value: 0.82, duration: SHATTER - CLICK - 0.02, ease: 'expo.out' }, CLICK + 0.015);
    tl.call(() => fx.sfx('clash_crack', { volume: 0.5, rate: 1.15 }), [], CLICK + 0.02);

    /* ═════════ III · HERO FRAME ═════════════════════════════════════════════════════════ */
    // S7 — everything shatters at once, blown back, then the camera eases to the mythic pose
    const BLOWN: CameraPose = { position: [0, 1.84, 4.85], target: [0, 1.5, -0.55], fov: 44 };
    c.shot(SHATTER, { position: [0, 1.68, 3.7], target: [0, 1.5, -0.55], fov: 40 }, { to: BLOWN, hold: 0.42, ease: 'expo.out' });
    c.move(T_HERO + 0.14, SHOT.mythic(), T_SETTLE - T_HERO - 0.18, 'power2.inOut');
    c.ramp(SHATTER + 0.03, 0.3, { in: 0.03, hold: 0.2, out: 0.22 });
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 1 });
      fx.sfx('clash_hit', { volume: 0.45, rate: 0.7 });
      // under the flash the veil lifts at once: the vault's colour floods back
      fx.tween(veil.opacity, { value: 0, duration: 0.08, overwrite: true });
      fx.sfx('vfx_slash', { volume: 0.9, rate: 0.82 });
      fx.flash(WHITE_ICE, 0.2, 0.1);
      fx.shake(0.55);
      fx.fov(7);
      fx.hitStop(0.07, 0.05);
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

      // Yamato is gone — only a breath of ice motes along where it hung
      yam.group.visible = false;
      fx.burst({
        count: 34,
        at: [koiguchi.x - 0.45, koiguchi.y, koiguchi.z],
        spread: [0.6, 0.03, 0.03],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 1.4] },
        life: [0.3, 0.6],
        size: [0.014, 0.03],
        color: [ICE, WHITE_ICE],
        drag: 2,
        shape: 'dot',
        intensity: 2.6,
      });

      // rifts spike, blow open and collapse into flying slivers
      rifts.forEach((r, i) => {
        const cs = CUTS[i]!;
        r.inten.value = 2.6;
        r.flare.value = 1.4;
        fx.tween(r.gap, { value: 0.42, duration: 0.1, ease: 'power2.out', overwrite: true });
        fx.tween(r.inten, { value: 0, duration: 0.13, delay: 0.02, ease: 'power2.out', overwrite: true });
        dir.set(1, 0, 0).applyQuaternion(r.mesh.quaternion);
        perp.set(0, 1, 0).applyQuaternion(r.mesh.quaternion);
        for (let k = 0; k < FRAGS_AT_SHATTER; k++) {
          const side = k % 2 === 0 ? 1 : -1;
          pt.copy(r.mesh.position)
            .addScaledVector(dir, (Math.random() - 0.5) * cs.len * 0.8)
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
      cracks.mesh.position.set(C.x, C.y + 0.04, C.z + 0.55);
      cracks.mesh.scale.setScalar(1);
      cracks.inten.value = 1.4;
      fx.tween(cracks.grow, { value: 1.25, duration: 0.08, ease: 'expo.out', overwrite: true });
      fx.tween(cracks.mesh.scale, { x: 1.3, y: 1.3, duration: 0.2, ease: 'expo.out' });
      fx.tween(cracks.inten, { value: 0, duration: 0.11, ease: 'power2.out', overwrite: true });
      giant.mesh.visible = false;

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
        life: [0.5, 0.78],
        size: [0.05, 0.11],
        color: ['#AFC4E6', '#6C7FA8', '#DCE8F7'],
        gravity: 7,
        drag: 1.3,
        shape: 'shard',
        solid: 'glass',
        spin: [-10, 10],
        blend: 'alpha',
        intensity: 0.9,
      });
      for (const s of ctx.tableSlabs) fx.jolt(s.group, { height: 0.05 + Math.random() * 0.05, tilt: 0.05, duration: 0.5, delay: Math.random() * 0.08 });
    }, [], SHATTER);
    // the frozen rain is blown outward and the storm is over
    tl.set(rain.inten, { value: 1.1 }, SHATTER);
    tl.to(rain.blow, { value: 1, duration: 0.45, ease: 'expo.out' }, SHATTER);
    tl.to(rain.inten, { value: 0, duration: 0.5, ease: 'power2.in' }, SHATTER + 0.05);
    tl.call(() => {
      fx.post('chroma', 0, 0.4);
      for (const r of rifts) fx.remove(r.mesh);
    }, [], SHATTER + 0.2);
    tl.call(() => {
      fx.remove(shell.mesh);
      fx.remove(veil.mesh);
      fx.remove(cracks.mesh);
      fx.remove(swords.mesh);
      fx.remove(yam.group);
      fx.remove(glint.mesh);
      fx.remove(giant.mesh);
      fx.remove(storm.mesh);
    }, [], SHATTER + 0.3);
    tl.call(() => fx.remove(rain.mesh), [], SHATTER + 0.6);

    // the real slab snaps into the centre as the cuts collapse
    reveal(ctx, tl, SHATTER);
    enterFrom(ctx, tl, SHATTER, { offset: [0, 0, 0.3], rot: [0, 0, -0.05], scale: 1.1, duration: 0.42, ease: 'expo.out' });
    tl.fromTo(slab.body.position, { x: 0.16 }, { x: 0, duration: 0.3, ease: 'expo.out', immediateRender: false }, SHATTER);
    tl.call(() => slab.pulse(2.0, 0.6), [], SHATTER + 0.02);
    rattle(ctx, tl, SHATTER + 0.3, 0.012, 0.18, 5);

    // aftermath: a brief fall of ice dust, then the hero frame
    tl.call(() => {
      fx.burst({
        count: 40,
        at: [C.x, C.y + 1.1, C.z + 0.3],
        spread: [2.2, 0.5, 1],
        velocity: { dir: [0, -1, 0], cone: 0.4, speed: [0.15, 0.45] },
        life: [0.45, 0.68],
        size: [0.012, 0.026],
        color: [ICE, WHITE_ICE],
        gravity: 0.3,
        shape: 'dot',
        intensity: 2.2,
      });
    }, [], SHATTER + 0.18);
    c.heroFrame(T_HERO, { flareColor: '#E4F6FF' });
    tl.call(() => fx.sfx('rarity_epic', { volume: 0.3, rate: 1.15 }), [], T_HERO);
    tl.call(() => {
      unHooks();
      fx.remove(slivers.mesh);
    }, [], T_SETTLE);

    settle(ctx, tl, T_SETTLE, 0.22);
    tl.to({}, { duration: 0.05 }, '>');
  },
};

export default judgmentCut;
