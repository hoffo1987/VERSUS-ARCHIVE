import * as THREE from 'three/webgpu';
import {
  abs,
  attribute,
  color,
  dot,
  exp,
  float,
  floor,
  frontFacing,
  hash,
  instanceIndex,
  length,
  mix,
  mx_noise_float,
  normalView,
  normalWorld,
  positionViewDirection,
  select,
  sin,
  smoothstep,
  step,
  uniform,
  uv,
  vec2,
  vec3,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, settle, mixHex } from '../choreo';
import { cutscene, orbit, SHOT, el, legacySlab } from '../cutscene';

/**
 * ─────────────────────────────────────────────────────────────────────────────
 *  FLASH GASTER — Sans (Undertale)                                    ~5.9 s
 * ─────────────────────────────────────────────────────────────────────────────
 *
 *  The grammar of this one is the boss fight's own: a sunny, sleepy corridor, a joke… then the lights go out,
 *  the pupils go out, ONE eye burns, your SOUL turns blue and hits the floor, the bones come up, the maws open
 *  and the room is erased in white. *click* — the lights come back on and he is just… there. Shrug.
 *
 *  I · PRESAGIO
 *  S1 0.00–1.00  «IL CORRIDOIO»  Low frontal camera trucking sideways like a side-scroller down a corridor
 *                (the Last Corridor of the Judgment Hall): slanted golden window shafts in the haze behind the
 *                empty pedestal, dust motes drifting in the light, two lazy footsteps in the silence.
 *                Caption: «È una bella giornata, là fuori.» (it's a beautiful day outside.)
 *
 *  II · MANIFESTAZIONE
 *  S2 1.00–2.22  «LE PUPILLE»  *click* — the sun is switched off. Frontal, low, pushing in: Sans grins in the
 *                dark, enormous, a spectral projection behind the pedestal (the portrait as a ghost of light).
 *                Caption: «Stai per passare un brutto momento.» — on «brutto» BOTH PUPILS GO OUT (empty black
 *                sockets, sound drop). Beat. Then his left eye ignites: cyan flame licking out of the socket,
 *                blue/yellow flicker, crash zoom on it; the eye darts left… right…
 *  S3 2.22–3.00  «GRAVITÀ BLU»  High three-quarter on the pedestal: a red pixel SOUL hangs where the slab will be.
 *                *ding* — it turns BLUE and is slammed into the pedestal (the blue-soul gravity attack); the whole
 *                table jumps and a wave of white bones punches up out of the basalt round the pedestal, rippling
 *                like his bone walls (clack-clack-clack). Fighting-game CUT-IN across the top: the grin, the left
 *                socket empty and the right one blazing (glows composited on the art) — «BRUTTO MOMENTO /
 *                1 ATK · 1 DEF».
 *  S4 3.00–3.86  «LE FAUCI»  Hard cut, wide and low: six bone-white emitters assemble out of shards in a ring in
 *                the air round the pedestal (an original faceted design: a split hexagonal maw with a visor slit),
 *                clack into place, all aim at the centre, their jaws hinge open on a glowing core, the slits blaze,
 *                energy sucked into the mouths… SPEED RAMP (0.3×) as they FIRE (sfxKey mythic_laser, stereo):
 *                six beams cross on the pedestal, white-out blink, hit-stop, every slab on the table flinches.
 *  S5 3.86–4.48  «CANCELLATO»  Hard cut to the high wide shot: the six beams draw a star across the whole table,
 *                rings throbbing along them, the white-hot knot on the pedestal; the maws spin out of existence,
 *                embers and blue-lit smoke… and the room drains to black.
 *
 *  III · HERO FRAME
 *  S6 4.46–5.93  *click* — lights on, locked-off frontal → mythic pose: the slab is simply there, as if it had
 *                never left. HERO FRAME + title at 4.50. The blue flame sputters out in the portrait's socket (so it
 *                WAS him), a lazy shrug, and where the flame died a yellow SAVE star twinkles. settle 5.75 → 5.93.
 *
 *  Source nods: the sunny Last Corridor and its golden windows · «it's a beautiful day outside» · «you're gonna
 *  have a bad time» · the pupils going out · the burning left eye with its blue/yellow flicker · the blue-soul
 *  gravity slam · the bone wave · the blaster volley (the signature, sfxKey) · the shortcut gag (he was there all
 *  along) · 1 ATK 1 DEF · the yellow SAVE star.
 *
 *  Sound (sparse, his theme plays underneath): footsteps · ui_click (sun off) · vfx_shadow · vfx_flame + charge
 *  whine (the eye) · rarity_rare «ding» · clash_hit (slam) · stat_tick clacks (bones) · card_whoosh (cut-in) ·
 *  vfx_mech clacks (maws) · mythic_charge · mythic_laser ×2 stereo · vfx_stealth · ui_click · mythic_star.
 */

type FU = THREE.UniformNode<'float', number>;

const BLUE = '#2F7BFF';
const CYAN = '#7FD6FF';
const ICE = '#DCEEFF';
const YELLOW = '#FFE45C';
const BEAM_CORE = '#9CCAFF';
const GOLD = '#FFC56A';
const GOLD_HOT = '#FFE2A8';
const SOUL_RED = '#FF1F2E';
const BONE = '#ECE8DE';
const NIGHT = '#06080E';
const SMOKE = mixHex('#3B4352', BLUE, 0.35);
const SMOKE_DEEP = mixHex('#262B34', BLUE, 0.25);

/* ── beats (timeline seconds; the director's 0.45 s prelude comes before 0) ───────────────────── */
const T_S2 = 1.0;
const T_PUPILS = 1.66;
const T_IGNITE = 1.9;
const T_LOOK_L = 2.02;
const T_LOOK_R = 2.1;
const T_S3 = 2.22;
const T_SOUL_BLUE = 2.32;
const T_SLAM = 2.46;
const T_CUTIN = 2.52;
const T_S4 = 3.0;
const T_OPEN = 3.4;
const T_FIRE = 3.72;
const BEAM_DUR = 0.6;
const T_S5 = T_FIRE + 0.14;
const T_GONE = T_FIRE + 0.46;
const T_AFTER = T_FIRE + BEAM_DUR - 0.1;
const T_DRAIN = 4.36;
const T_LIGHTS = 4.48;
const T_HERO = T_LIGHTS + 0.04;
const T_SHRUG = 4.92;
const T_STAR = 5.1;
const T_SETTLE = 5.75;

/* ── the portrait (640 × 768, cut-out on transparent): pupils and face, fractions from top-left ──── */
const IMG_PUPIL_L: readonly [number, number] = [0.375, 0.21]; // screen-left (his right eye)
const IMG_PUPIL_R: readonly [number, number] = [0.625, 0.21]; // screen-right: his LEFT eye, the one that burns
const FACE_FOCUS: readonly [number, number] = [0.5, 0.24];
/** The burning eye on the slab (slab-local, measured on the cut-out as fitted in the slab window). */
const EYE_L: readonly [number, number] = [0.11, 0.213];

/* ── the giant: spectral projection behind the pedestal ─────────────────────────────────────────── */
const GIANT_AT: [number, number, number] = [0, 3.0, -3.7];
const GIANT_H = 5.6;
const GIANT_W = GIANT_H * (640 / 768);
const gx = (fxImg: number) => (fxImg - 0.5) * GIANT_W;
const gy = (fyImg: number) => (0.5 - fyImg) * GIANT_H;

/* ── cameras ─────────────────────────────────────────────────────────────────────────────────────── */
// S1: a side-scroller's truck along the corridor, level, the golden windows behind the pedestal
const HALL_A: CameraPose = { position: [-3.4, 1.85, 6.0], target: [-2.6, 1.5, -4], fov: 42 };
const HALL_B: CameraPose = { position: [-1.1, 1.85, 6.0], target: [-0.3, 1.5, -4], fov: 42 };
/** the corridor's pillars (x), in silhouette against the golden windows behind the pedestal */
const HALL_PILLARS = [-6.4, -3.5, 3.5, 6.4];
const HALL_PILLAR_Z = -4.8;
// S2: up at the giant grin, pushing in; then a crash zoom on the burning eye
const GIANT_A = orbit({ target: [0, 4.4, GIANT_AT[2]], yaw: 0, pitch: -7, dist: 7.4, fov: 42 });
const GIANT_B = orbit({ target: [0, 4.45, GIANT_AT[2]], yaw: 0, pitch: -6, dist: 6.0, fov: 42 });
// (a lens zoom, same distance: the depth of field stays locked on the giant)
const EYE_ZOOM = orbit({ target: [gx(IMG_PUPIL_R[0]) * 0.75, GIANT_AT[1] + gy(IMG_PUPIL_R[1]) - 0.05, GIANT_AT[2]], yaw: 0, pitch: -6, dist: 6.0, fov: 21 });
// S3: high three-quarter over the pedestal (the soul, the slam, the bone ring)
const GRAV_A = orbit({ target: [0, 0.8, -0.55], yaw: 24, pitch: 32, dist: 6.4, fov: 40 });
const GRAV_B = orbit({ target: [0, 0.75, -0.55], yaw: 15, pitch: 29, dist: 5.6, fov: 40 });
// S4: wide, slowly orbiting just above the ring of maws — far enough back (and a touch above the ring plane) that
// the two front maws don't fill the lens from behind and the whole ring reads, the far jaws facing us
const MAW_A = orbit({ target: [0, 2.1, -0.55], yaw: -14, pitch: 12, dist: 10.0, fov: 42 });
const MAW_B = orbit({ target: [0, 2.0, -0.55], yaw: 4, pitch: 9, dist: 8.6, fov: 42 });
// S5: high wide, blown back
const WIDE: CameraPose = { position: [0, 5.6, 7.6], target: [0, 0.9, -0.55], fov: 44 };
const WIDE_BLOWN: CameraPose = { position: [0, 6.0, 8.3], target: [0, 0.85, -0.55], fov: 46 };
// S6: locked-off frontal (looks down >= 15°: the tilted glass mirrors the dark table, the skull stays readable)
const FINAL: CameraPose = { position: [0, 2.8, 4.5], target: [0, 1.6, -0.55], fov: 34 };

/* ── the bone wave: a ring just outside the pedestal's stepped foot (r 1.46), clear of the inlays ── */
const BONE_N = 28;
const BONE_R = 1.56;
const BONE_LEN = 0.9;
const BONE_HIDE = -0.14;
const BONE_RISE = 0.075;
const BONE_SINK = 0.07;
const BONE_SPAN = 0.56;

/* ── the maws ───────────────────────────────────────────────────────────────────────────────────── */
const MAW_N = 6;
const MAW_R = 3.25;
const MAW_ANG = [32, 90, 148, 212, 270, 328];
// the two front maws ride low, the side pair high: seen from the S4 camera the ring separates into tiers
const MAW_Y = [2.2, 3.35, 2.75, 2.95, 3.4, 2.25];
const MAW_SCALE = 1.08;
/** hinge of both jaws (local z, at the back of the maw) */
const MAW_HINGE = -0.46;
/** muzzle: local z of the mouth */
const MAW_MOUTH = 0.62;
const MAW_BORN_SPAN = 0.42;
const MAW_GONE_SPAN = 0.16;

/* ════════════════════════════════════════════════════════════════════════════════════════════════ */

function additive(fx: FxScope, side: THREE.Side = THREE.DoubleSide): THREE.MeshBasicNodeMaterial {
  return fx.track(
    new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side, blending: THREE.AdditiveBlending }),
  );
}

/* ── the eye: hot white pupil, cyan↔yellow iris, soft halo, flame tongue, optional anamorphic streak ── */
interface Eye {
  mesh: THREE.Mesh;
  inten: FU;
  yel: FU;
  streak: FU;
  aspect: FU;
  flame: FU;
  phase: FU;
  lean: FU;
}

function makeEye(fx: FxScope, parent?: THREE.Object3D): Eye {
  const inten = uniform(0);
  const yel = uniform(0);
  const streak = uniform(0);
  const aspect = uniform(1);
  const flame = uniform(0);
  const phase = uniform(0);
  const lean = uniform(0);
  const mat = additive(fx);
  const q = uv().sub(0.5).mul(2.0);
  const qx = q.x.mul(aspect);
  const r = length(vec2(qx, q.y));
  const core = smoothstep(0.1, 0.0, r);
  const iris = smoothstep(0.3, 0.06, r);
  const halo = smoothstep(1.0, 0.0, r).pow(3.0);
  const line = smoothstep(0.022, 0.0, abs(q.y)).mul(float(1).sub(abs(q.x)).max(0.0).pow(1.15)).mul(streak);
  const tint = mix(color(CYAN), color(YELLOW), yel);
  // the flame: a tongue licking up out of the socket, wobbling, its tip flickering, bending back against the
  // eye's motion; it collapses into the streak when the eye flares
  const tip = sin(phase.mul(0.83)).mul(0.12).add(0.8);
  const fh = q.y.max(0.0).div(tip).min(1.0);
  const wob = sin(q.y.mul(9.0).sub(phase))
    .mul(0.075)
    .add(sin(q.y.mul(17.0).sub(phase.mul(1.7))).mul(0.03))
    .mul(fh)
    .add(lean.mul(fh.mul(fh)));
  const halfW = float(1.0001).sub(fh).pow(0.85).mul(0.24).add(0.004);
  const fd = abs(qx.sub(wob));
  const tongue = smoothstep(halfW, halfW.mul(0.2), fd)
    .mul(smoothstep(-0.15, 0.05, q.y))
    .mul(flame)
    .mul(float(1).sub(streak).pow(2.0));
  const tongueHot = smoothstep(halfW.mul(0.55), float(0), fd).mul(float(1).sub(fh));
  mat.colorNode = vec3(1, 1, 1)
    .mul(core)
    .add(tint.mul(iris.mul(0.9).add(halo.mul(0.3))))
    .add(tint.mul(line).mul(0.8))
    .add(mix(tint, vec3(1, 1, 1), tongueHot.mul(0.6)).mul(tongue).mul(0.75))
    .mul(inten);
  mat.opacityNode = core.add(iris).add(halo).add(line).add(tongue).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 28;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh, parent);
  return { mesh, inten, yel, streak, aspect, flame, phase, lean };
}

/** What the choreography tweens; the per-frame driver adds the life (pulse, flicker, flame lean). */
interface EyeDrive {
  glow: number;
  size: number;
  flick: number;
  streak: number;
  dx: number;
  sq: number;
  flame: number;
}
const eyeDrive = (size: number): EyeDrive => ({ glow: 0, size, flick: 0, streak: 0, dx: 0, sq: 1, flame: 0 });

/** Per-frame life of an eye (no allocation). Returns false while it is off. */
function liveEye(eye: Eye, d: EyeDrive, st: { prevDx: number; lean: number }, dt: number, t: number): boolean {
  if (d.glow <= 0.0001) {
    eye.mesh.visible = false;
    st.prevDx = d.dx;
    st.lean = 0;
    return false;
  }
  eye.mesh.visible = true;
  if (dt > 1e-4) {
    const target = THREE.MathUtils.clamp((-(d.dx - st.prevDx) / dt) * 0.12, -0.45, 0.45);
    st.lean += (target - st.lean) * Math.min(1, dt * 16);
  }
  st.prevDx = d.dx;
  eye.lean.value = st.lean;
  eye.phase.value = t * 13.0;
  eye.flame.value = d.flame;
  const breathe = 1 + 0.18 * Math.sin(t * 9.0) + 0.07 * Math.sin(t * 23.0 + 1.3);
  // hard blue/yellow toggling, faster as `flick` rises (his eye mid-attack)
  const rate = 10 + d.flick * 34;
  const toggle = Math.sin(t * rate) > 0.25 - d.flick * 0.5 ? 1 : 0;
  eye.yel.value = d.flick > 0.02 ? toggle * Math.min(1, d.flick * 1.4) : 0;
  eye.inten.value = d.glow * breathe;
  eye.streak.value = d.streak;
  const s = d.size * (1 + 0.08 * Math.sin(t * 9.0));
  const stretch = 1 + d.streak * 9;
  eye.aspect.value = stretch;
  eye.mesh.scale.set(s * stretch * (1 + (1 - d.sq) * 0.7), s * d.sq, 1);
  return true;
}

/* ── pupil caps: soft black discs that put the giant's pupils OUT (normal blending over the additive ghost) ── */
function makePupilCap(fx: FxScope, parent: THREE.Object3D, amp: FU, x: number, y: number): THREE.Mesh {
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
  const r = length(uv().sub(0.5)).mul(2.0);
  mat.colorNode = color(NIGHT);
  mat.opacityNode = smoothstep(1.0, 0.62, r).mul(amp);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), mat);
  mesh.position.set(x, y, 0.01);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  fx.add(mesh, parent);
  return mesh;
}

/* ── golden window shafts of the corridor: one instanced draw of slanted light planes ───────────────── */
function makeShafts(fx: FxScope): { mesh: THREE.InstancedMesh; amp: FU } {
  const N = 7;
  const amp = uniform(0);
  const time = fx.vfx.simTime;
  const mat = additive(fx);
  const id = float(instanceIndex);
  const seed = hash(id.mul(3.7).add(0.9));
  const u = uv().x;
  const v = uv().y;
  const across = exp(u.sub(0.5).mul(2.0).pow(2.0).mul(-3.2));
  const along = smoothstep(0.0, 0.42, v).mul(smoothstep(1.0, 0.7, v));
  const dust = mx_noise_float(vec3(u.mul(3.0), v.mul(9.0).sub(time.mul(0.35)), seed.mul(17.0))).mul(0.35).add(0.75);
  mat.colorNode = mix(color(GOLD), color(GOLD_HOT), across.mul(0.6)).mul(seed.mul(0.6).add(0.7)).mul(1.15);
  mat.opacityNode = across.mul(along).mul(dust).mul(amp).mul(0.3).min(1.0);
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, N)));
  mesh.frustumCulled = false;
  mesh.renderOrder = -3;
  const m = new THREE.Matrix4();
  const p = new THREE.Vector3();
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, -0.42));
  const s = new THREE.Vector3();
  for (let i = 0; i < N; i++) {
    p.set(-8.6 + i * 2.75 + (i % 2) * 0.3, 3.6, -7.2 - (i % 3) * 0.6);
    s.set(1.15 + (i % 3) * 0.35, 12, 1);
    mesh.setMatrixAt(i, m.compose(p, q, s));
  }
  mesh.instanceMatrix.needsUpdate = true;
  return { mesh, amp };
}

/* ── the SOUL: a pixel heart (14-cell grid of the implicit heart curve) with a soft halo, red → blue ── */
function makeSoul(fx: FxScope): { mesh: THREE.Mesh; amp: FU; blue: FU } {
  const amp = uniform(0);
  const blue = uniform(0);
  const mat = additive(fx);
  const CELLS = 14;
  const cell = floor(uv().mul(CELLS)).add(0.5).div(CELLS);
  const x = cell.x.sub(0.5).mul(2.75);
  const y = cell.y.sub(0.5).mul(2.75).add(0.12);
  const a = x.mul(x).add(y.mul(y)).sub(1.0);
  const f = a.mul(a).mul(a).sub(x.mul(x).mul(y).mul(y).mul(y));
  const inside = step(f, 0.0);
  const q = uv().sub(0.5).mul(2.0);
  const halo = exp(length(q).mul(-3.4)).mul(0.55);
  const tint = mix(color(SOUL_RED), color(BLUE), blue);
  mat.colorNode = tint.mul(inside.mul(1.8).add(halo.mul(1.4))).add(vec3(1, 1, 1).mul(inside.mul(0.12)));
  mat.opacityNode = inside.add(halo).mul(amp).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.46, 0.46), mat);
  mesh.renderOrder = 27;
  mesh.frustumCulled = false;
  mesh.visible = false;
  fx.add(mesh);
  return { mesh, amp, blue };
}

/* ── the bones: one instanced draw of double-knobbed bones, top knob at local y = 0 ───────────────── */
interface Bone {
  x: number;
  z: number;
  q: THREE.Quaternion;
  h: number;
  s: number;
  up: number;
  down: number;
}

function makeBones(fx: FxScope): THREE.InstancedMesh {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.038, 0.042, BONE_LEN, 10, 1, true).translate(0, -BONE_LEN / 2, 0)];
  for (const y of [0, -BONE_LEN]) for (const x of [-0.044, 0.044]) parts.push(new THREE.SphereGeometry(0.058, 12, 8).translate(x, y, 0));
  const geo = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  // flat, unlit, opaque white: the pixel-art bone read (the basalt hides whatever is still buried)
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  mat.colorNode = color('#F4F8FF').mul(1.25);
  const mesh = fx.track(fx.add(new THREE.InstancedMesh(geo, mat, BONE_N)));
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  return mesh;
}

/** back.out with a punchy overshoot */
function backOut(p: number, c1 = 1.9): number {
  const u = p - 1;
  return 1 + (c1 + 1) * u * u * u + c1 * u * u;
}

/* ── the maws: an ORIGINAL faceted emitter — a tapered half-hex shell split into two jaws hinged at the back,
      a ridge plate and a visor slit on top, two swept fins, a few teeth. Bone-white, faceted, with a cool rim;
      the inside of the shell (back faces) is the glowing core. Two instanced draws (upper / lower jaw). ─── */
function prep(g: THREE.BufferGeometry, glow: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  n.computeVertexNormals();
  const count = n.getAttribute('position').count;
  n.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(count).fill(glow), 1));
  return n;
}

function mawGeometries(): { upper: THREE.BufferGeometry; lower: THREE.BufferGeometry } {
  const L = 1.1;
  // half prism along +z (muzzle narrower), upper half: theta ∈ [π/2, 3π/2] → y ≥ 0 after rotateX(π/2)
  const shellU = new THREE.CylinderGeometry(0.3, 0.46, L, 3, 1, false, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.82, 1);
  const shellD = new THREE.CylinderGeometry(0.27, 0.41, L * 0.94, 3, 1, false, -Math.PI / 2, Math.PI)
    .rotateX(Math.PI / 2)
    .scale(1, 0.58, 1)
    .translate(0, 0, 0.02);
  // a heavy hexagonal housing on the back of the upper jaw, a visor slit on its front face
  const housing = new THREE.CylinderGeometry(0.36, 0.44, 0.62, 6).rotateX(Math.PI / 2).scale(1, 0.62, 1).translate(0, 0.33, -0.27);
  const slit = new THREE.BoxGeometry(0.5, 0.045, 0.05).translate(0, 0.34, 0.05);
  // two flat rear vanes (brutalist plates) and a keel plate under the lower jaw
  const vanes = [-1, 1].map((sd) => new THREE.BoxGeometry(0.05, 0.34, 0.5).rotateZ(sd * 0.5).translate(sd * 0.4, 0.44, -0.44));
  const keel = new THREE.BoxGeometry(0.08, 0.12, 0.6).translate(0, -0.27, -0.14);
  const teethU: THREE.BufferGeometry[] = [];
  const teethD: THREE.BufferGeometry[] = [];
  for (const z of [0.1, 0.28, 0.44])
    for (const sd of [-1, 1]) {
      const w = 0.3 + (0.46 - 0.3) * (0.5 - z / L);
      teethU.push(new THREE.ConeGeometry(0.04, 0.13, 4).rotateX(Math.PI).translate(sd * w * 0.6, -0.045, z));
      teethD.push(new THREE.ConeGeometry(0.035, 0.1, 4).translate(sd * w * 0.55, 0.04, z));
    }
  const upper = mergeGeometries(
    [prep(shellU, 0), prep(housing, 0), prep(slit, 1), ...vanes.map((f) => prep(f, 0)), ...teethU.map((t) => prep(t, 0))],
    false,
  )!;
  const lower = mergeGeometries([prep(shellD, 0), prep(keel, 0), ...teethD.map((t) => prep(t, 0))], false)!;
  return { upper, lower };
}

function makeMaws(fx: FxScope): { upper: THREE.InstancedMesh; lower: THREE.InstancedMesh; charge: FU; lum: FU } {
  const charge = uniform(0);
  const lum = uniform(1);
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false, side: THREE.DoubleSide }));
  const glowA = attribute<'float'>('glow', 'float');
  const Ldir = vec3(-0.35, 0.85, 0.42).normalize();
  const ndl = dot(normalWorld, Ldir).max(0.0);
  const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.6);
  const bone = color(BONE).mul(ndl.mul(0.72).add(0.2)).mul(lum);
  const rim = color(CYAN).mul(fres.mul(charge.mul(2.2).add(0.55)));
  const slitC = mix(color(CYAN), color('#FFFFFF'), charge.mul(0.7)).mul(charge.mul(5.0).add(0.8));
  const front = mix(bone.add(rim), slitC, glowA);
  const core = mix(color('#0B1A36'), mix(color(CYAN), color('#FFFFFF'), charge.mul(0.5)).mul(charge.mul(4.0).add(0.4)), charge.min(1.0));
  mat.colorNode = select(frontFacing, front, core);
  const { upper: gu, lower: gl } = mawGeometries();
  const upper = fx.track(fx.add(new THREE.InstancedMesh(gu, mat, MAW_N)));
  const lower = fx.track(fx.add(new THREE.InstancedMesh(gl, mat, MAW_N)));
  for (const m of [upper, lower]) {
    m.frustumCulled = false;
    m.castShadow = false;
    m.receiveShadow = false;
    m.visible = false;
    m.renderOrder = 4;
  }
  return { upper, lower, charge, lum };
}

/* ════════════════════════════════════════════════════════════════════════════════════════════════ */

const gasterFlash: CinematicDef = {
  id: 'gaster-flash',
  title: 'FLASH GASTER',
  subtitle: 'Sans — heh. ti stai divertendo?',
  owner: 'sans',
  titleAt: T_HERO,
  fn: (ctx, tl) => {
    const { fx, slab, character, rest, pedestalTop, tableSlabs } = ctx;
    const c = cutscene(ctx, tl);
    const rig = ctx.sm.rig;
    const laserKey = character.vfx.sfxKey || 'mythic_laser';
    const C = rest.position.clone();
    const tmp = new THREE.Vector3();
    const tmp2 = new THREE.Vector3();

    /* ── build everything up-front (materials compile during the prelude) ─────────────────────────── */
    const shafts = makeShafts(fx);
    const soul = makeSoul(fx);
    const bones = makeBones(fx);
    const maws = makeMaws(fx);

    // the corridor's pillars: dark columns in silhouette against the golden windows, a warm rim on their edges;
    // they slide past the windows as the camera trucks (S1 only)
    const pillars = new THREE.Group();
    {
      const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
      const fres = float(1).sub(abs(dot(normalView, positionViewDirection))).pow(3.0);
      mat.colorNode = mix(color('#0C0A08'), color(GOLD), fres.mul(0.55));
      const geo = fx.track(new THREE.BoxGeometry(0.75, 10, 0.75));
      for (const x of HALL_PILLARS) {
        const m = new THREE.Mesh(geo, mat);
        m.position.set(x, 1.6, HALL_PILLAR_Z);
        m.frustumCulled = false;
        pillars.add(m);
      }
      pillars.visible = false;
      fx.add(pillars);
    }

    // the giant (built now, invisible): the portrait as a spectral ghost of light — the kit's cutout keeps it a
    // clean silhouette (no junk from the transparent area's RGB)
    const giant = c.apparition(T_S2 + 0.02, {
      look: 'spectral',
      colorA: '#86A9FF',
      colorB: CYAN,
      at: GIANT_AT,
      height: GIANT_H,
      from: 'center',
      in: 0.42,
      hold: T_S3 - T_S2 - 0.4,
      out: 0.05,
      rise: 0.18,
      scaleFrom: 0.93,
      intensity: 1.05,
      feather: 0.55,
    });
    // a soft black backing behind the ghost: the room behind it (the back-wall slit, the haze) goes to void
    {
      const mat = fx.track(new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide }));
      const e = length(uv().sub(0.5).mul(vec2(2.0, 2.0)));
      mat.colorNode = color(NIGHT);
      mat.opacityNode = smoothstep(1.0, 0.45, e).mul(giant.reveal.min(1.0)).mul(0.92);
      const back = new THREE.Mesh(new THREE.PlaneGeometry(GIANT_W * 1.25, GIANT_H * 1.1), mat);
      back.position.set(0, 0, -0.06);
      back.renderOrder = -4;
      back.frustumCulled = false;
      fx.add(back, giant.mesh);
    }
    const capAmp = uniform(0);
    makePupilCap(fx, giant.mesh, capAmp, gx(IMG_PUPIL_L[0]), gy(IMG_PUPIL_L[1]));
    makePupilCap(fx, giant.mesh, capAmp, gx(IMG_PUPIL_R[0]), gy(IMG_PUPIL_R[1]));
    const bigEye = makeEye(fx, giant.mesh);
    const bigDrive = eyeDrive(1.45);
    const bigSt = { prevDx: 0, lean: 0 };
    const BIG_X = gx(IMG_PUPIL_R[0]);
    const BIG_Y = gy(IMG_PUPIL_R[1]);

    // the eye on the slab at the end (camera-facing, pinned to the socket on slab.body)
    const eye = makeEye(fx);
    const drive = eyeDrive(0.16);
    const eyeSt = { prevDx: 0, lean: 0 };

    const eyeL = legacySlab(slab, EYE_L);
    const star = makeStar(fx, slab.body, eyeL);

    fx.onUpdate((dt, t) => {
      if (liveEye(bigEye, bigDrive, bigSt, dt, t)) bigEye.mesh.position.set(BIG_X + bigDrive.dx, BIG_Y, 0.03);
      if (liveEye(eye, drive, eyeSt, dt, t)) {
        eye.mesh.quaternion.copy(fx.camera.quaternion);
        slab.body.updateWorldMatrix(true, false);
        slab.body.localToWorld(eye.mesh.position.set(eyeL[0], eyeL[1], 0.1));
      }
    });

    /* the soul: hangs where the slab will be, bobbing; billboarded */
    const soulDrive = { y: C.y, bob: 1 };
    fx.onUpdate((_dt, t) => {
      if (!soul.mesh.visible) return;
      soul.mesh.quaternion.copy(fx.camera.quaternion);
      soul.mesh.position.set(C.x, soulDrive.y + Math.sin(t * 5.2) * 0.035 * soulDrive.bob, C.z + 0.1);
    });

    /* the bone wave, laid out once: angle 0 faces the camera (+z); the wave starts at the back and runs round
       both sides to the front; heights ripple like his bone walls; each bone turns its knobs to the S3 camera */
    const boneData: Bone[] = [];
    const camB = GRAV_A.position;
    const lean3 = new THREE.Euler(0, 0, 0, 'YXZ');
    for (let i = 0; i < BONE_N; i++) {
      const a = ((i + (Math.random() - 0.5) * 0.4) / BONE_N) * Math.PI * 2;
      const rr = BONE_R + (Math.random() - 0.5) * 0.06;
      const x = pedestalTop.x + Math.sin(a) * rr;
      const z = pedestalTop.z + Math.cos(a) * rr;
      const fromBack = Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) / Math.PI;
      lean3.set((Math.random() - 0.5) * 0.24, Math.atan2(camB[0] - x, camB[2] - z), (Math.random() - 0.5) * 0.24);
      boneData.push({
        x,
        z,
        q: new THREE.Quaternion().setFromEuler(lean3),
        h: 0.24 + 0.36 * (0.5 + 0.5 * Math.cos(a * 3 + 0.6)) + Math.random() * 0.05,
        s: 0.92 + Math.random() * 0.18,
        up: 0.015 + fromBack * 0.13,
        down: 0.4 + fromBack * 0.08,
      });
    }
    const boneDrive = { k: 0 };
    const bMat = new THREE.Matrix4();
    const bPos = new THREE.Vector3();
    const bScl = new THREE.Vector3();
    fx.onUpdate(() => {
      const k = boneDrive.k;
      if (k <= 0 || k >= 1) {
        bones.visible = false;
        return;
      }
      const lt = k * BONE_SPAN;
      for (let i = 0; i < BONE_N; i++) {
        const b = boneData[i]!;
        let y = BONE_HIDE;
        if (lt > b.up) {
          y = BONE_HIDE + (b.h - BONE_HIDE) * backOut(Math.min(1, (lt - b.up) / BONE_RISE));
          if (lt > b.down) {
            const d = Math.min(1, (lt - b.down) / BONE_SINK);
            y += (BONE_HIDE - y) * d * d;
          }
        }
        bPos.set(b.x, y, b.z);
        bScl.setScalar(b.s);
        bones.setMatrixAt(i, bMat.compose(bPos, b.q, bScl));
      }
      bones.instanceMatrix.needsUpdate = true;
      bones.visible = true;
    });

    /* the ring of maws, laid out once: each aims its muzzle (+z) at the slab's hover point */
    interface Maw {
      pos: THREE.Vector3;
      fwd: THREE.Vector3;
      q: THREE.Quaternion;
      mouth: THREE.Vector3;
      born: number;
      gone: number;
      spin: number;
    }
    const mawData: Maw[] = [];
    const aim = new THREE.Object3D();
    const bornOrder = [0, 3, 1, 4, 2, 5];
    for (let i = 0; i < MAW_N; i++) {
      const a = THREE.MathUtils.degToRad(MAW_ANG[i]!);
      const pos = new THREE.Vector3(C.x + Math.sin(a) * MAW_R, MAW_Y[i]!, C.z + Math.cos(a) * MAW_R);
      aim.position.copy(pos);
      aim.lookAt(C);
      const fwd = new THREE.Vector3().subVectors(C, pos).normalize();
      mawData.push({
        pos,
        fwd,
        q: aim.quaternion.clone(),
        mouth: pos.clone().addScaledVector(fwd, MAW_MOUTH * MAW_SCALE),
        born: (bornOrder.indexOf(i) / (MAW_N - 1)) * (MAW_BORN_SPAN - 0.2),
        gone: (i / (MAW_N - 1)) * (MAW_GONE_SPAN - 0.1),
        spin: (i % 2 ? 1 : -1) * (2.2 + i * 0.2),
      });
    }
    const mawDrive = { born: 0, open: 0, recoil: 0, gone: 0 };
    const mM = new THREE.Matrix4();
    const mJ = new THREE.Matrix4();
    const mR = new THREE.Matrix4();
    const mH = new THREE.Matrix4().makeTranslation(0, 0, MAW_HINGE);
    const mHi = new THREE.Matrix4().makeTranslation(0, 0, -MAW_HINGE);
    const mQ = new THREE.Quaternion();
    const mSpin = new THREE.Quaternion();
    const zAxis = new THREE.Vector3(0, 0, 1);
    const mP = new THREE.Vector3();
    const mS = new THREE.Vector3();
    fx.onUpdate((_dt, t) => {
      if (mawDrive.born <= 0 || mawDrive.gone >= 1) {
        maws.upper.visible = false;
        maws.lower.visible = false;
        return;
      }
      const lb = mawDrive.born * MAW_BORN_SPAN;
      const lg = mawDrive.gone * MAW_GONE_SPAN;
      for (let i = 0; i < MAW_N; i++) {
        const m = mawData[i]!;
        const pb = THREE.MathUtils.clamp((lb - m.born) / 0.2, 0, 1);
        const pg = THREE.MathUtils.clamp((lg - m.gone) / 0.1, 0, 1);
        const sc = MAW_SCALE * (pb > 0 ? backOut(pb, 2.2) : 0) * (1 - pg * pg) + 1e-4;
        // spin in (roll about the muzzle axis) while assembling, spin out while vanishing; a lazy hover
        const roll = m.spin * (1 - pb) * (1 - pb) + m.spin * 1.6 * pg * pg;
        mSpin.setFromAxisAngle(zAxis, roll);
        mQ.copy(m.q).multiply(mSpin);
        const hover = Math.sin(t * 2.4 + i * 1.3) * 0.04;
        mP.copy(m.pos).addScaledVector(m.fwd, -mawDrive.recoil * (0.7 + (i % 3) * 0.15));
        mP.y += hover;
        mS.setScalar(sc);
        mM.compose(mP, mQ, mS);
        const open = mawDrive.open * (0.92 + (i % 2) * 0.12);
        mJ.copy(mM).multiply(mH).multiply(mR.makeRotationX(-open * 0.42)).multiply(mHi);
        maws.upper.setMatrixAt(i, mJ);
        mJ.copy(mM).multiply(mH).multiply(mR.makeRotationX(open * 0.62)).multiply(mHi);
        maws.lower.setMatrixAt(i, mJ);
      }
      maws.upper.instanceMatrix.needsUpdate = true;
      maws.lower.instanceMatrix.needsUpdate = true;
      maws.upper.visible = true;
      maws.lower.visible = true;
    });

    /* ═════════ I · PRESAGIO ═══════════════════════════════════════════════════════════════════════ */
    c.begin();
    // S1 — the corridor: a sleepy golden afternoon, the camera trucking sideways like a side-scroller
    c.shot(0, HALL_A, { to: HALL_B, hold: T_S2, ease: 'sine.inOut' });
    tl.set(pillars, { visible: true }, 0);
    let motes: (() => void) | null = null;
    tl.call(() => {
      fx.ambience(0.16, 0.25);
      fx.key({ color: GOLD, intensity: 0.75, angle: 0.36, duration: 0.3 });
      fx.post('exposure', 0.92, 0.3);
      fx.post('saturation', 1.08, 0.3);
      fx.post('vignette', 0.95, 0.3);
      fx.haze(GOLD, 0.9, 0.5);
      fx.pedestalGlow(GOLD, 0.8, 0.3);
      fx.edgeGlow('#5A3A12', 0.18, 0.4);
      motes = fx.stream({
        rate: 70,
        duration: T_S2,
        count: 0,
        at: [-1.6, 2.1, -2.0],
        spread: [5.5, 1.8, 2.4],
        velocity: { dir: [0.4, 0.3, 0], cone: 1.2, speed: [0.04, 0.16] },
        life: [0.8, 1.2],
        size: [0.012, 0.024],
        endScale: 0.6,
        color: [GOLD_HOT, GOLD, '#FFF3DA'],
        gravity: -0.04,
        drag: 0.3,
        shape: 'dot',
        intensity: 1.7,
      });
      // two lazy footsteps in the silence
      fx.sfx('card_place', { volume: 0.16, rate: 1.75, pan: -0.25, delay: 0.3 });
      fx.sfx('card_place', { volume: 0.18, rate: 1.62, pan: -0.1, delay: 0.68 });
    }, [], 0);
    tl.fromTo(shafts.amp, { value: 0 }, { value: 1, duration: 0.45, ease: 'sine.out', immediateRender: false }, 0.02);
    c.caption(0.1, { speaker: 'Sans', line: 'È una bella giornata, là fuori.', original: "it's a beautiful day outside.", cps: 46, hold: 0.26 });

    /* ═════════ II · MANIFESTAZIONE ════════════════════════════════════════════════════════════════ */
    // S2 — *click*: the sun is switched off; the grin in the dark
    c.shot(T_S2, GIANT_A, { to: GIANT_B, hold: T_IGNITE - T_S2, ease: 'sine.out' });
    tl.set(shafts.amp, { value: 0 }, T_S2);
    tl.set(pillars, { visible: false }, T_S2);
    tl.call(() => {
      motes?.();
      rig.breathing = 0;
      rig.parallax = 0;
      fx.sfx('ui_click', { volume: 0.75, rate: 0.82 });
      fx.sfx('vfx_shadow', { volume: 0.3, rate: 0.7, delay: 0.06 });
      fx.ambience(0, 0);
      fx.key({ intensity: 0, duration: 0 });
      fx.pedestalGlow('#000000', 0, 0);
      fx.post('exposure', 0.8, 0, 'none');
      fx.post('saturation', 1, 0, 'none');
      fx.post('vignette', 1.1, 0, 'none');
      fx.post('grain', 0.08, 0, 'none');
      fx.edgeGlow('#000000', 0, 0);
      fx.haze('#0A1328', 0.3, 0.1);
    }, [], T_S2);
    c.caption(T_S2 + 0.24, { speaker: 'Sans', line: 'Stai per passare un brutto momento.', original: "you're gonna have a bad time.", cps: 44, hold: 0.42 });

    // on «brutto», the pupils go out (the ghost flickers, the sound drops)
    tl.set(capAmp, { value: 1 }, T_PUPILS);
    tl.fromTo(giant.glitch, { value: 0.45 }, { value: 0, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_PUPILS);
    tl.fromTo(giant.intensity, { value: 0.7 }, { value: 1.0, duration: 0.2, ease: 'power1.out', immediateRender: false }, T_PUPILS);
    tl.call(() => fx.sfx('vfx_glitch', { volume: 0.22, rate: 0.6, duration: 0.18 }), [], T_PUPILS);

    // …and his left eye ignites, crash zoom on it
    c.move(T_IGNITE, EYE_ZOOM, 0.32, 'expo.out');
    tl.call(() => {
      fx.sfx('vfx_flame', { volume: 0.4, rate: 1.55 });
      fx.sfx('rarity_rare', { volume: 0.35, rate: 1.22 });
      fx.sfx('mythic_charge', { volume: 0.45, rate: 1.08, offset: 0.45, duration: T_S3 - T_IGNITE, delay: 0.05 });
      bigEye.mesh.getWorldPosition(tmp);
      fx.burst({ count: 1, at: tmp, life: 0.14, size: 0.6, endScale: 0.3, color: ICE, shape: 'star', intensity: 3, spin: 2 });
      fx.burst({
        count: 16,
        delay: [0, 0.2],
        at: tmp,
        spread: 0.04,
        velocity: { dir: [-0.15, 1, 0], cone: 0.35, speed: [0.3, 0.7] },
        life: [0.2, 0.3],
        size: [0.03, 0.055],
        endScale: 0.2,
        color: [CYAN, BLUE],
        gravity: -0.3,
        drag: 1.2,
        shape: 'dot',
        intensity: 2.4,
      });
      fx.edgeGlow(BLUE, 0.26, 0.2);
    }, [], T_IGNITE);
    tl.fromTo(bigDrive, { glow: 0, size: 0.3 }, { glow: 3.0, size: 1.45, duration: 0.09, ease: 'power3.out', immediateRender: false }, T_IGNITE);
    tl.to(bigDrive, { glow: 2.4, duration: 0.2, ease: 'sine.inOut' }, T_IGNITE + 0.09);
    tl.fromTo(bigDrive, { flame: 0 }, { flame: 1, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_IGNITE + 0.03);
    // a glance to the left, a glance to the right: what is he looking at?
    tl.to(bigDrive, { dx: -0.09, duration: 0.05, ease: 'power3.out' }, T_LOOK_L);
    tl.to(bigDrive, { sq: 0.55, duration: 0.025, ease: 'power2.out' }, T_LOOK_L);
    tl.to(bigDrive, { sq: 1, duration: 0.07, ease: 'power2.out' }, T_LOOK_L + 0.025);
    tl.to(bigDrive, { dx: 0.09, duration: 0.06, ease: 'power3.inOut' }, T_LOOK_R);
    tl.to(bigDrive, { sq: 0.5, duration: 0.03, ease: 'power2.out' }, T_LOOK_R);
    tl.to(bigDrive, { sq: 1, duration: 0.07, ease: 'power2.out' }, T_LOOK_R + 0.03);
    // flare: faster flicker and a streak… cut
    tl.to(bigDrive, { flick: 1, streak: 0.6, glow: 2.8, duration: T_S3 - T_LOOK_R - 0.02, ease: 'power2.in' }, T_LOOK_R + 0.02);
    tl.set(bigDrive, { glow: 0, streak: 0, flick: 0, dx: 0, sq: 1, flame: 0 }, T_S3);
    tl.set(capAmp, { value: 0 }, T_S3);
    // hard cut: the ghost is simply gone (no dissolve flaring up on the last frames of the shot)
    tl.set(giant.mesh, { visible: false }, T_S3);

    // S3 — GRAVITÀ BLU: the soul hangs where the slab will be… *ding*, it turns blue and is slammed down
    c.shot(T_S3, GRAV_A, { to: GRAV_B, hold: T_S4 - T_S3, roll: 0.05, rollTo: -0.02 });
    tl.set(soul.mesh, { visible: true }, T_S3);
    tl.fromTo(soul.amp, { value: 0 }, { value: 1, duration: 0.06, immediateRender: false }, T_S3);
    tl.call(() => {
      fx.post('exposure', 0.95, 0, 'none');
      fx.ambience(0.05, 0);
      fx.key({ color: mixHex('#FFFFFF', BLUE, 0.3), intensity: 0.45, angle: 0.3, duration: 0 });
      fx.pedestalGlow(SOUL_RED, 1.2, 0.05);
      fx.light(C, { color: SOUL_RED, intensity: 6, distance: 4, duration: T_SLAM - T_S3 + 0.1, attack: 0.02 });
    }, [], T_S3);
    tl.set(soul.blue, { value: 1 }, T_SOUL_BLUE);
    tl.call(() => {
      fx.sfx('rarity_rare', { volume: 0.55, rate: 1.55, duration: 0.5 });
      fx.burst({ count: 1, at: C, life: 0.16, size: 0.22, endScale: 3.2, color: BLUE, shape: 'ring', intensity: 2.4 });
      fx.pedestalGlow(BLUE, 2.2, 0.03);
    }, [], T_SOUL_BLUE);
    tl.to(soulDrive, { bob: 0, duration: 0.05 }, T_SOUL_BLUE);
    tl.to(soulDrive, { y: C.y + 0.12, duration: 0.07, ease: 'power2.out' }, T_SOUL_BLUE + 0.04);
    tl.to(soulDrive, { y: pedestalTop.y + 0.2, duration: 0.07, ease: 'power4.in' }, T_SLAM - 0.07);
    c.tableQuake(T_SLAM, { height: 0.15, tilt: 0.12, duration: 0.5, stagger: 0.02 });
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 0.75, rate: 0.66 });
      fx.sfx('card_place', { volume: 0.5, rate: 0.6, delay: 0.01 });
      fx.shake(0.4);
      fx.hitStop(0.05, 0.06);
      tmp.copy(pedestalTop).setY(pedestalTop.y + 0.03);
      fx.shockwave(tmp, { color: BLUE, radius: 2.6, duration: 0.45, facing: 'y', intensity: 3, thickness: 0.06 });
      fx.shockwave(tmp, { color: ICE, radius: 1.3, duration: 0.25, facing: 'y', intensity: 2.6, thickness: 0.1 });
      fx.burst({
        count: 46,
        at: tmp,
        ring: { radius: [0.15, 0.35], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 1.3, speed: [1.2, 3.2] },
        life: [0.2, 0.4],
        size: [0.016, 0.034],
        color: [ICE, CYAN, BLUE],
        gravity: 7,
        drag: 1.6,
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.6,
      });
    }, [], T_SLAM);
    tl.to(soul.amp, { value: 0, duration: 0.22, ease: 'power2.in' }, T_SLAM + 0.3);
    tl.set(soul.mesh, { visible: false }, T_SLAM + 0.53);

    // …with his floor attack: the bone wave punches up out of the basalt round the pedestal, then sinks back
    tl.fromTo(boneDrive, { k: 0 }, { k: 1, duration: BONE_SPAN, ease: 'none', immediateRender: false }, T_SLAM + 0.02);
    tl.call(() => {
      tmp.set(pedestalTop.x, 0.05, pedestalTop.z);
      fx.burst({
        count: 44,
        at: tmp,
        ring: { radius: [BONE_R - 0.05, BONE_R + 0.05], axis: 'y' },
        delay: [0.015, 0.15],
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1.2, 2.8] },
        life: [0.18, 0.32],
        size: [0.016, 0.03],
        color: [ICE, '#FFFFFF'],
        gravity: 7,
        drag: 1.5,
        shape: 'spark',
        stretch: 0.05,
        intensity: 2.2,
      });
      for (let i = 0; i < 4; i++) fx.sfx('stat_tick', { volume: 0.5, rate: 0.7 + i * 0.07, pan: i % 2 ? 0.35 : -0.35, delay: 0.02 + i * 0.035 });
    }, [], T_SLAM + 0.02);
    tl.call(() => {
      for (let i = 0; i < 2; i++) fx.sfx('stat_tick', { volume: 0.32, rate: 0.62 - i * 0.05, delay: i * 0.04 });
    }, [], T_SLAM + 0.44);

    // the fighting-game cut-in across the top: the grin, one empty socket, one blazing eye
    const band = c.cutIn(T_CUTIN, {
      focus: FACE_FOCUS,
      zoom: 0.25,
      from: 'left',
      y: 0.27,
      height: 0.25,
      slant: 4,
      label: 'BRUTTO\nMOMENTO',
      sublabel: '1 ATK · 1 DEF',
      labelFont: 'display',
      colorA: '#0A1430',
      colorB: CYAN,
      in: 0.12,
      hold: 0.42,
      out: 0.1,
      seed: 7,
    });
    tl.call(() => fx.sfx('card_whoosh', { volume: 0.45, rate: 1.1 }), [], T_CUTIN);
    {
      const zoomPx = band.geom.imgW;
      const pL = band.toWindow(IMG_PUPIL_L[0], IMG_PUPIL_L[1]);
      const pR = band.toWindow(IMG_PUPIL_R[0], IMG_PUPIL_R[1]);
      const capW = zoomPx * 0.06;
      el(
        'div',
        {
          position: 'absolute',
          left: `${pL.x - capW / 2}px`,
          top: `${pL.y - capW / 2}px`,
          width: `${capW}px`,
          height: `${capW}px`,
          borderRadius: '50%',
          background: 'radial-gradient(circle at center, #000 0%, #000 55%, rgba(0,0,0,0) 72%)',
        },
        band.art,
      );
      const gW = zoomPx * 0.13;
      const glow = el(
        'div',
        {
          position: 'absolute',
          left: `${pR.x - gW / 2}px`,
          top: `${pR.y - gW / 2}px`,
          width: `${gW}px`,
          height: `${gW}px`,
          borderRadius: '50%',
          background: 'radial-gradient(circle at center, #FFFFFF 0%, #D8F4FF 14%, rgba(127,214,255,0.95) 30%, rgba(47,123,255,0.55) 52%, rgba(47,123,255,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      const yel = el(
        'div',
        {
          position: 'absolute',
          left: `${pR.x - gW / 2}px`,
          top: `${pR.y - gW / 2}px`,
          width: `${gW}px`,
          height: `${gW}px`,
          borderRadius: '50%',
          background: 'radial-gradient(circle at center, #FFFFFF 0%, #FFF6C8 14%, rgba(255,228,92,0.95) 30%, rgba(255,190,40,0.45) 52%, rgba(255,190,40,0) 72%)',
          mixBlendMode: 'screen',
          opacity: '0',
        },
        band.art,
      );
      const fW = zoomPx * 0.07;
      const fH = zoomPx * 0.16;
      const flame = el(
        'div',
        {
          position: 'absolute',
          left: `${pR.x - fW / 2}px`,
          top: `${pR.y - fH * 0.95}px`,
          width: `${fW}px`,
          height: `${fH}px`,
          borderRadius: '50% 50% 45% 45% / 70% 70% 30% 30%',
          background: 'linear-gradient(0deg, rgba(220,244,255,0.95) 0%, rgba(127,214,255,0.85) 35%, rgba(47,123,255,0.4) 75%, rgba(47,123,255,0) 100%)',
          filter: 'blur(1.5px)',
          mixBlendMode: 'screen',
          transformOrigin: '50% 95%',
          opacity: '0',
        },
        band.art,
      );
      const tOn = T_CUTIN + 0.1;
      tl.fromTo([glow, flame], { opacity: 0, scale: 0.3 }, { opacity: 1, scale: 1, duration: 0.07, ease: 'power3.out', immediateRender: false }, tOn);
      tl.to(flame, { scaleY: 1.3, skewX: 8, duration: 0.07, ease: 'sine.inOut', yoyo: true, repeat: 5 }, tOn + 0.07);
      // the blue/yellow flicker of the attacking eye
      for (let i = 0; i < 6; i++) tl.set(yel, { opacity: i % 2 ? 0 : 0.95 }, tOn + 0.08 + i * 0.06);
      tl.set(yel, { opacity: 0 }, tOn + 0.08 + 6 * 0.06);
    }

    // S4 — LE FAUCI: wide and low; the maws assemble in a ring in the air, aim, open, charge…
    c.shot(T_S4, MAW_A, { to: MAW_B, hold: T_S5 - T_S4 + 0.2, roll: -0.04, rollTo: 0.03, ease: 'sine.inOut' });
    tl.call(() => {
      fx.post('exposure', 0.9, 0, 'none');
      fx.ambience(0.04, 0);
      fx.key({ color: mixHex('#FFFFFF', BLUE, 0.4), intensity: 0.32, angle: 0.34, duration: 0 });
      fx.pedestalGlow(BLUE, 1.4, 0.05);
      fx.haze(BLUE, 0.4, 0.4);
    }, [], T_S4);
    tl.fromTo(mawDrive, { born: 0 }, { born: 1, duration: MAW_BORN_SPAN, ease: 'none', immediateRender: false }, T_S4 + 0.02);
    for (let i = 0; i < MAW_N; i++) {
      const m = mawData[i]!;
      const tb = T_S4 + 0.02 + m.born;
      tl.call(() => {
        // assembled out of a burst of bone shards
        fx.burst({
          count: 14,
          at: m.pos,
          spread: 0.5,
          velocity: { radial: [-3.2, -2.2] },
          life: [0.12, 0.18],
          size: [0.04, 0.08],
          endScale: 0.3,
          color: [BONE, '#C9C4B8', ICE],
          shape: 'shard',
          spin: [-10, 10],
          blend: 'alpha',
          intensity: 1.2,
        });
        fx.burst({ count: 1, at: m.pos, life: 0.16, size: 0.5, endScale: 2.2, color: CYAN, shape: 'ring', intensity: 1.6, delay: 0.12 });
      }, [], tb);
    }
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.32, rate: 1.25, pan: -0.4 });
      fx.sfx('vfx_mech', { volume: 0.3, rate: 1.05, pan: 0.45, delay: 0.1 });
      fx.sfx('vfx_mech', { volume: 0.32, rate: 0.9, pan: 0, delay: 0.2 });
    }, [], T_S4 + 0.05);
    // jaws hinge open on the glowing core, the slits blaze
    tl.to(mawDrive, { open: 1, duration: 0.16, ease: 'back.out(2.4)' }, T_OPEN);
    tl.to(maws.charge, { value: 1, duration: 0.3, ease: 'power2.in' }, T_OPEN);
    tl.call(() => {
      fx.sfx('vfx_mech', { volume: 0.4, rate: 0.7 });
      fx.sfx('mythic_charge', { volume: 0.55, rate: 1.15, offset: 0.3, duration: T_FIRE - T_OPEN });
      fx.light(C, { color: CYAN, intensity: 10, distance: 7, duration: 0.06, attack: T_FIRE - T_OPEN });
      // energy sucked into every mouth
      for (const m of mawData) {
        fx.burst({
          count: 18,
          at: m.mouth,
          ring: { radius: [0.42, 0.7], axis: 'y' },
          velocity: { radial: [-3.6, -2.6] },
          life: [0.12, 0.16],
          size: [0.016, 0.026],
          color: [ICE, '#FFFFFF', CYAN],
          shape: 'spark',
          stretch: 1.1,
          intensity: 2.6,
          delay: [0.04, 0.16],
        });
        fx.burst({ count: 1, at: m.mouth, life: T_FIRE - T_OPEN, size: 0.06, endScale: 4.2, color: '#FFFFFF', shape: 'dot', intensity: 2.4, delay: 0.04 });
      }
    }, [], T_OPEN);

    // …FIRE, in slow motion
    c.ramp(T_FIRE - 0.02, 0.3, { in: 0.03, hold: 0.22, out: 0.2 });
    c.flare(T_FIRE, C, { color: ICE, width: 10, height: 0.7, in: 0.03, out: 0.5, peak: 1 });
    tl.to(mawDrive, { recoil: 0.32, duration: 0.06, ease: 'power3.out' }, T_FIRE);
    tl.to(mawDrive, { recoil: 0.0, duration: 0.3, ease: 'power2.inOut' }, T_FIRE + 0.08);
    tl.call(() => {
      fx.sfx(laserKey, { volume: 1, pan: -0.55 });
      fx.sfx(laserKey, { volume: 0.85, pan: 0.55, rate: 0.94, delay: 0.035 });
      fx.sfx('mythic_explosion', { volume: 0.3, rate: 0.8, delay: 0.02 });
      fx.flash(ICE, 0.42, 0.12);
      fx.hitStop(0.08, 0.05);
      fx.shake(0.75);
      fx.fov(6);
      fx.haze(BLUE, 0.6, 0.5);
      fx.post('chroma', 0.006, 0.03);
      fx.post('exposure', 1, 0.05);
      fx.pedestalGlow(BLUE, 6, 0.03);
      fx.pedestalKick(30, 1.4);
      for (const m of mawData) {
        tmp.copy(C).addScaledVector(m.fwd, 3.3);
        fx.beam(m.mouth, tmp, { color: BLUE, width: 0.5, intensity: 1.05, duration: BEAM_DUR, attack: 0.05 });
        fx.beam(m.mouth, tmp, { color: BEAM_CORE, width: 0.22, intensity: 2.7, duration: BEAM_DUR - 0.03, attack: 0.035 });
        fx.burst({ count: 1, at: m.mouth, life: 0.2, size: 0.7, endScale: 1.6, color: ICE, shape: 'ring', intensity: 2.4 });
        // energy rings throbbing along each beam
        for (const k of [1.0, 2.1]) {
          tmp2.copy(m.mouth).addScaledVector(m.fwd, k);
          fx.shockwave(tmp2, { color: ICE, radius: 0.62, thickness: 0.09, duration: 0.24, intensity: 2.2, facing: m.fwd, delay: k * 0.05 });
        }
        // sparks spraying from the crossing along each beam
        fx.burst({
          count: 22,
          at: C,
          spread: 0.08,
          velocity: { dir: m.fwd, cone: 0.35, speed: [4, 10] },
          life: [0.18, 0.42],
          size: [0.025, 0.05],
          color: [ICE, CYAN, BLUE],
          drag: 2.2,
          gravity: 3,
          shape: 'spark',
          stretch: 0.07,
          hot: 1,
          intensity: 3.2,
        });
      }
      // the white-hot knot where they cross
      fx.sphere(C, { mode: 'energy', radius: 0.55, color: BEAM_CORE, intensity: 2.6, duration: BEAM_DUR, grow: 0.05 });
      fx.shockwave(C, { color: ICE, radius: 2.8, duration: 0.4, facing: 'camera', intensity: 2.2, thickness: 0.05 });
      tmp.copy(pedestalTop).setY(pedestalTop.y + 0.02);
      fx.shockwave(tmp, { color: BLUE, radius: 4.6, duration: 0.6, facing: 'y', intensity: 3 });
      fx.burst({
        count: 80,
        at: C,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 7] },
        life: [0.25, 0.6],
        size: [0.02, 0.045],
        color: [ICE, CYAN, YELLOW],
        drag: 2.5,
        gravity: 4,
        shape: 'spark',
        stretch: 0.06,
        hot: 0.9,
        intensity: 3,
      });
      // the beams are the only light in the room
      fx.light(C, { color: ICE, intensity: 34, duration: BEAM_DUR + 0.15, distance: 12 });
      fx.light([C.x - 2.4, 0.9, C.z + 1.6], { color: BLUE, intensity: 22, duration: BEAM_DUR + 0.05, distance: 7 });
      fx.light([C.x + 2.4, 0.9, C.z + 1.6], { color: BLUE, intensity: 22, duration: BEAM_DUR + 0.05, distance: 7 });
      // the whole table flinches
      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - C.x, p.z - C.z);
        fx.jolt(s.group, { height: 0.16 + Math.random() * 0.12, tilt: 0.22, duration: 0.5, delay: 0.02 + d * 0.012 });
      }
    }, [], T_FIRE);
    tl.to(maws.charge, { value: 0.5, duration: 0.3, ease: 'power1.out' }, T_FIRE + 0.1);

    // S5 — CANCELLATO: high and wide, the six beams draw a star over the table
    c.shot(T_S5, WIDE, { to: WIDE_BLOWN, hold: T_DRAIN - T_S5, ease: 'expo.out' });
    // the maws spin out of existence
    tl.fromTo(mawDrive, { gone: 0 }, { gone: 1, duration: MAW_GONE_SPAN, ease: 'none', immediateRender: false }, T_GONE);
    tl.call(() => {
      fx.sfx('vfx_stealth', { volume: 0.3, rate: 1.2 });
      for (const m of mawData)
        fx.burst({
          count: 6,
          at: m.pos,
          spread: 0.3,
          velocity: { radial: [0.8, 2.0] },
          life: [0.2, 0.32],
          size: [0.03, 0.06],
          endScale: 0.3,
          color: [BONE, ICE],
          shape: 'shard',
          spin: [-10, 10],
          blend: 'alpha',
          intensity: 1.1,
        });
    }, [], T_GONE);
    // beams collapse: embers and blue-lit smoke along them (none left where the slab will appear)
    tl.call(() => {
      fx.post('exposure', 0.4, 0.12);
      fx.post('chroma', 0, 0.3);
      fx.pedestalGlow(BLUE, 0.4, 0.3);
      for (const m of mawData)
        for (const k of [0.9, 1.9]) {
          tmp.copy(m.mouth).addScaledVector(m.fwd, k);
          fx.burst({
            count: 3,
            at: tmp,
            spread: 0.2,
            velocity: { dir: [0, 1, 0], cone: 1.0, speed: [0.3, 1.1] },
            life: [0.2, 0.28],
            size: [0.014, 0.026],
            color: [CYAN, BLUE, ICE],
            gravity: 2.5,
            drag: 1,
            shape: 'ember',
            intensity: 2.6,
          });
          fx.burst({
            count: 2,
            at: tmp,
            spread: 0.15,
            velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.2, 0.5] },
            life: [0.24, 0.29],
            size: [0.22, 0.36],
            endScale: 2.4,
            color: [SMOKE, SMOKE_DEEP],
            gravity: -0.3,
            drag: 1.4,
            shape: 'smoke',
            blend: 'alpha',
            intensity: 0.9,
          });
        }
    }, [], T_AFTER);
    // …and the room drains to black. Unseen, the camera cuts to the end shot.
    tl.call(() => {
      fx.post('exposure', 0.004, 0.08, 'power2.in');
      fx.pedestalGlow('#000000', 0, 0.08);
      fx.haze('#000000', 0, 0.1);
    }, [], T_DRAIN);
    tl.call(() => rig.snap(FINAL), [], T_LIGHTS - 0.034);

    /* ═════════ III · HERO FRAME ═══════════════════════════════════════════════════════════════════ */
    // S6 — *click*: the lights come back on and the slab is just… there.
    reveal(ctx, tl, T_LIGHTS);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 1 });
      fx.ambience(0.5, 0);
      fx.key({ color: mixHex('#FFE9CF', BLUE, 0.12), intensity: 0.5, angle: 0.3, duration: 0 });
      fx.post('exposure', 1, 0, 'none');
      fx.post('vignette', 0.85, 0, 'none');
      fx.post('saturation', 1.0, 0, 'none');
      fx.post('grain', 0, 0, 'none');
      fx.pedestalGlow(BLUE, 1.8, 0);
    }, [], T_LIGHTS);
    c.heroFrame(T_HERO, { color: '#E6B84C', freeze: 0.08, flareColor: ICE });
    // keep the white skull readable: the hero key cools back down after the snap
    tl.call(() => fx.key({ intensity: 0.75, duration: 0.5 }), [], T_HERO + 0.3);
    c.move(T_HERO + 0.25, SHOT.mythic(), T_SETTLE - T_HERO - 0.2, 'sine.inOut');

    // the blue flame sputters out in the portrait's socket (rides the body through the shrug)
    tl.set(drive, { glow: 1.6, size: 0.16, flick: 0, streak: 0, dx: 0, sq: 1, flame: 1 }, T_LIGHTS);
    tl.to(drive, { flame: 0, duration: 0.3, ease: 'power1.in' }, T_LIGHTS + 0.06);
    tl.to(drive, { glow: 0, duration: 0.3, ease: 'power2.in' }, T_STAR - 0.3);

    // the shrug
    const b = slab.body;
    tl.to(b.position, { y: 0.05, duration: 0.1, ease: 'power2.out' }, T_SHRUG);
    tl.to(b.rotation, { y: 0.06, duration: 0.1, ease: 'power2.out' }, T_SHRUG);
    tl.to(b.rotation, { z: 0.075, duration: 0.08, ease: 'sine.inOut' }, T_SHRUG);
    tl.to(b.rotation, { z: -0.065, duration: 0.1, ease: 'sine.inOut' }, '>');
    tl.to(b.rotation, { z: 0.035, duration: 0.08, ease: 'sine.inOut' }, '>');
    tl.to(b.rotation, { z: 0, y: 0, duration: 0.09, ease: 'sine.out' }, '>');
    tl.to(b.position, { y: 0, duration: 0.12, ease: 'power2.in' }, T_SHRUG + 0.24);

    // …and where the flame died, a yellow SAVE star twinkles (gone well before the settle)
    tl.call(() => {
      star.group.getWorldPosition(tmp);
      fx.sfx('mythic_star', { volume: 0.55, duration: 0.45 });
      fx.burst({ count: 1, at: tmp, life: 0.2, size: 0.24, endScale: 0.3, color: YELLOW, shape: 'dot', intensity: 1.8 });
      fx.burst({ count: 1, at: tmp, life: 0.18, size: 0.12, endScale: 2.4, color: YELLOW, shape: 'ring', intensity: 2.2 });
    }, [], T_STAR);
    tl.set(star.inten, { value: 5 }, T_STAR);
    tl.fromTo(star.mesh.scale, { x: 0.001, y: 0.001 }, { x: 0.62, y: 0.62, duration: 0.07, ease: 'power3.out', immediateRender: false }, T_STAR);
    tl.fromTo(star.mesh.rotation, { z: 0 }, { z: 0.8, duration: 0.22, ease: 'power1.out', immediateRender: false }, T_STAR);
    tl.to(star.mesh.scale, { x: 0.001, y: 0.001, duration: 0.13, ease: 'power2.in' }, T_STAR + 0.07);
    tl.to(star.inten, { value: 0, duration: 0.05, ease: 'none' }, T_STAR + 0.15);
    tl.call(() => fx.remove(star.group), [], T_STAR + 0.22);

    settle(ctx, tl, T_SETTLE, 0.18);
  },
};

/* ── the mocking twinkle: a crisp four-point star ─────────────────────────────────────────────── */
interface Star {
  group: THREE.Group;
  mesh: THREE.Mesh;
  inten: FU;
}

/** Parented to slab.body, in the plane of the glass, so it rides the shrug and stays in the socket. */
function makeStar(fx: FxScope, parent: THREE.Object3D, at: readonly [number, number]): Star {
  const inten = uniform(0);
  const mat = additive(fx);
  const q = uv().sub(0.5).mul(2.0);
  const ax = abs(q.x);
  const ay = abs(q.y);
  const r = length(q);
  const rays = smoothstep(0.05, 0.0, ay)
    .mul(float(1).sub(ax).max(0.0).pow(2.2))
    .max(smoothstep(0.05, 0.0, ax).mul(float(1).sub(ay).max(0.0).pow(2.2)));
  const core = smoothstep(0.2, 0.0, r);
  mat.colorNode = vec3(1, 1, 1).mul(core.mul(0.5)).add(color(YELLOW)).mul(inten);
  mat.opacityNode = rays.add(core).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 29;
  mesh.frustumCulled = false;
  mesh.scale.set(0.001, 0.001, 1);
  const group = new THREE.Group();
  group.position.set(at[0], at[1], 0.11);
  group.add(mesh);
  fx.add(group, parent);
  return { group, mesh, inten };
}

export default gasterFlash;
