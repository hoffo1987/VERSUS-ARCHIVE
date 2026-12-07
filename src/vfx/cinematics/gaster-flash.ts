import * as THREE from 'three/webgpu';
import { float, vec2, vec3, uv, uniform, color, abs, length, smoothstep, mix, sin } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { CinematicDef } from '../types';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import { reveal, settle, slabPoint, mixHex } from '../choreo';

/**
 * FLASH GASTER — Sans (Undertale). "Stai per passare un brutto momento." ~2.62 s (+0.45 s prelude).
 *
 * 0.00  BLACKOUT. The mythic alarm has barely started and somebody pulls the plug: room, key light,
 *       pedestal and exposure drop to zero on the very same frame. Total darkness, silence (only the
 *       tail of the alarm rings out). Two frames later, unseen, the camera cuts right up to where his
 *       face will be.
 * 0.55  ...ding. One single cyan eye ignites in the void — his LEFT eye (screen right, as canon),
 *       exactly where the portrait's eye socket will be — and catches FIRE: a blue flame tongue licks
 *       up out of the socket, wobbling, tip flickering, shedding tiny wisps while the camera creeps in
 *       and a machine whine starts.
 * 0.69  It darts left (squash, the flame trailing behind)... then right. Nothing there. Or is there?
 * 0.88  The eye flickers blue/YELLOW faster and faster, the flame collapses into an anamorphic streak
 *       while, right at both edges of frame, white energy converges into two small hot points — the
 *       blaster mouths he was looking at. Then everything blinks out: ~50 ms of black and silence.
 * 1.05  Hard cut to a high wide shot: two huge beams (white core, blue edge) tear across the table
 *       from opposite off-screen sides and cross at the pedestal — stereo laser blast, white-out
 *       flash (< 0.1 s), hit-stop, shake, energy rings throbbing along the beams, a white-hot knot
 *       where they cross, every slab on the table flinching. And the floor attack comes with it: a
 *       ring of white bones punches up out of the basalt all around the pedestal, a wave sweeping
 *       from the back round both sides to the front, heights rippling like his bone walls (clack-clack).
 * 1.45  The bones sink back into the stone; the beams collapse: embers and blue-lit smoke where they
 *       were... and the room drains to black.
 * 1.74  *click* — the lights snap back on, on a hard cut to a locked-off frontal shot (the cut lands
 *       in the dark, before the click): the slab is just... there. The blue flame sputters out in the
 *       portrait's socket (so it WAS him). Beat.
 * 1.92  A casual tiny shrug (up, wiggle, down) — and where the flame died, a single yellow SAVE star
 *       twinkles. heh. It is gone by 2.28: the last ~0.35 s are the clean, still portrait.
 *
 * Darkness notes: everything during the blackout is pushed through EXPO_DARK, so eye/particle
 * intensities are written as "effective × GAIN" — and every such particle is dead before the
 * exposure comes back. Bloom is tightened and grain raised meanwhile so the eye's halo dithers
 * instead of posterising. Every hard cut sets its lights/exposure with zero-duration tweens (applied
 * synchronously) and moves the camera with rig.snap, so no frame of the wrong shot ever leaks.
 */

type FU = THREE.UniformNode<'float', number>;

const BLUE = '#2F7BFF';
const CYAN = '#7FD6FF';
const ICE = '#DCEEFF';
const YELLOW = '#FFE45C';
const BEAM_CORE = '#9CCAFF';
const SMOKE = mixHex('#3B4352', BLUE, 0.35);
const SMOKE_DEEP = mixHex('#262B34', BLUE, 0.25);

/* beats (timeline seconds, the director's 0.45 s prelude comes before 0) */
const T_BLACK = 0;
const T_CUT_IN = T_BLACK + 0.034; // two frames after the darkness has landed
const T_EYE = 0.55;
const T_LOOK_L = 0.69;
const T_LOOK_R = 0.79;
const T_FLARE = 0.88;
const T_BLINK = 0.98;
const T_FIRE = 1.05;
const BEAM_DUR = 0.46;
const T_FADE = T_FIRE + BEAM_DUR;
const T_AFTER = T_FADE - 0.1; // aftermath spawns while the beams fade
const T_LIGHTS = 1.74;
const T_DRAIN = T_LIGHTS - 0.12; // aftermath drains to black
const T_CUT_END = T_LIGHTS - 0.034; // unseen cut to the end shot
const T_SHRUG = 1.92;
const T_STAR = 2.08; // the flame is out by then: the star takes its place
const T_SETTLE = 2.42;

/** Exposure during the blackout: everything (eye included) is pushed through it. */
const EXPO_DARK = 0.03;
const GAIN = 1 / EXPO_DARK;
/** Pitch black: the frames around the unseen camera cuts (the lit room must not even glimmer). */
const EXPO_VOID = 0.004;
/** Every GAIN-boosted particle must be dead by then (exposure snaps back to 1 at T_FIRE). */
const DARK_END = T_FIRE - 0.04;

/* Sans's left eye on the portrait (slab-local, measured on the 640x768 cut-out). */
const EYE_L: readonly [number, number] = [0.11, 0.213];

/* blaster mouths: at the very edges of the eye shot (half cropped), a little above the eye line */
const CH_DX = 2.45;
const CH_Y = 1.92;
const CH_Z = -2.2;

/* camera — the dark shots never show anything but the eye; the end shot looks down >= 15° so the
   tilted glass mirrors the dark table and the white skull stays readable. */
const EYE_FAR: CameraPose = { position: [0.04, 1.86, 3.2], target: [0.1, 1.62, -0.48], fov: 38 };
const EYE_NEAR: CameraPose = { position: [0.08, 1.74, 2.35], target: [0.11, 1.63, -0.48], fov: 33 };
const WIDE: CameraPose = { position: [0, 5.0, 7.2], target: [0, 0.95, -0.55], fov: 40 };
const WIDE_BLOWN: CameraPose = { position: [0, 5.35, 7.9], target: [0, 0.9, -0.55], fov: 42 };
const FINAL: CameraPose = { position: [0, 2.88, 4.45], target: [0, 1.6, -0.55], fov: 34 };

/* the two beams: through the pedestal, descending gently towards the camera, mirrored */
const BEAM_LEN = 16;
const DIR_A = new THREE.Vector3(1, -0.2, 0.7).normalize();
const DIR_B = new THREE.Vector3(-1, -0.2, 0.7).normalize();

/* the bone wave: a ring just outside the pedestal's stepped foot (r 1.46), clear of the inlay panels (|x| 1.72) */
const BONE_N = 26;
const BONE_R = 1.56;
/** knob centre to knob centre — the lower end always stays buried in the basalt */
const BONE_LEN = 0.9;
/** top-knob height at which a bone is entirely below the table top */
const BONE_HIDE = -0.14;
const BONE_RISE = 0.075;
const BONE_SINK = 0.07;
/** bone-drive span from T_FIRE: every bone is back under the stone before the room drains */
const BONE_SPAN = 0.56;

/* ── the eye: hot white pupil, cyan↔yellow iris, soft halo, flame tongue, optional anamorphic streak ── */
interface Eye {
  mesh: THREE.Mesh;
  inten: FU;
  yel: FU;
  streak: FU;
  /** streak stretch (scale.x / scale.y without the dart squash) — keeps the pupil round in a streak */
  aspect: FU;
  /** 0..1 the blue flame licking up out of the socket */
  flame: FU;
  /** flame flicker phase (advanced per frame) */
  phase: FU;
  /** flame lean: the tongue trails the eye's motion */
  lean: FU;
}

function makeEye(fx: FxScope): Eye {
  const inten = uniform(0);
  const yel = uniform(0);
  const streak = uniform(0);
  const aspect = uniform(1);
  const flame = uniform(0);
  const phase = uniform(0);
  const lean = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
  const q = uv().sub(0.5).mul(2.0);
  const qx = q.x.mul(aspect);
  const r = length(vec2(qx, q.y));
  const core = smoothstep(0.1, 0.0, r);
  const iris = smoothstep(0.3, 0.06, r);
  const halo = smoothstep(1.0, 0.0, r).pow(3.0);
  const line = smoothstep(0.022, 0.0, abs(q.y)).mul(float(1).sub(abs(q.x)).max(0.0).pow(1.15)).mul(streak);
  const tint = mix(color(CYAN), color(YELLOW), yel);
  // the flame: a tongue licking up out of the socket (screen-up: the eye is a billboard), wobbling, its tip
  // flickering, bending back against the eye's motion; it collapses into the streak when the eye flares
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
  fx.add(mesh);
  return { mesh, inten, yel, streak, aspect, flame, phase, lean };
}

/* ── the bones: one instanced draw of classic double-knobbed bones, top knob at local y = 0 ─────── */
interface Bone {
  x: number;
  z: number;
  q: THREE.Quaternion;
  /** exposed height of the top knob centre above the table */
  h: number;
  s: number;
  /** rise / sink start, seconds into the bone drive */
  up: number;
  down: number;
}

function makeBones(fx: FxScope): THREE.InstancedMesh {
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.038, 0.042, BONE_LEN, 10, 1, true).translate(0, -BONE_LEN / 2, 0)];
  for (const y of [0, -BONE_LEN])
    for (const x of [-0.044, 0.044]) parts.push(new THREE.SphereGeometry(0.058, 12, 8).translate(x, y, 0));
  const geo = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  const tone = uniform(new THREE.Color('#F4F8FF'));
  const glow = uniform(1.25);
  // flat, unlit, opaque white: the pixel-art bone read (and the basalt hides whatever is still buried)
  const mat = fx.track(new THREE.MeshBasicNodeMaterial({ fog: false }));
  mat.colorNode = tone.mul(glow);
  const mesh = new THREE.InstancedMesh(geo, mat, BONE_N);
  mesh.frustumCulled = false;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.visible = false;
  fx.add(mesh);
  fx.track(mesh);
  return mesh;
}

/** back.out with a punchy overshoot — a bone snapping up out of the floor */
function boneOut(p: number): number {
  const c1 = 1.9;
  const u = p - 1;
  return 1 + (c1 + 1) * u * u * u + c1 * u * u;
}

/* ── the mocking twinkle: a crisp four-point star ──────────────────────────────────────── */
interface Star {
  group: THREE.Group;
  mesh: THREE.Mesh;
  inten: FU;
}

/** Parented to slab.body, in the plane of the glass, so it rides the shrug and stays in the socket. */
function makeStar(fx: FxScope, parent: THREE.Object3D): Star {
  const inten = uniform(0);
  const mat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      fog: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
    }),
  );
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
  group.position.set(EYE_L[0], EYE_L[1], 0.11);
  group.add(mesh);
  fx.add(group, parent);
  return { group, mesh, inten };
}

const gasterFlash: CinematicDef = {
  id: 'gaster-flash',
  title: 'FLASH GASTER',
  subtitle: 'Sans — heh. ti stai divertendo?',
  owner: 'sans',
  fn: (ctx, tl) => {
    const { fx, slab, character, rest, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const laserKey = character.vfx.sfxKey || 'mythic_laser';
    const C = rest.position.clone();
    // the eye socket in world space at the rest pose (the slab is still parked there, hidden)
    const eyePos = slabPoint(ctx, EYE_L[0], EYE_L[1], 0.1, new THREE.Vector3());
    const tmp = new THREE.Vector3();

    const eye = makeEye(fx);
    const star = makeStar(fx, slab.body);
    eye.mesh.position.copy(eyePos);

    /* eye driver: choreography tweens these, the per-frame hook adds the life (pulse, flicker, flame).
       `follow` pins the eye to the socket on slab.body (end shot, so it rides the shrug). */
    const drive = { glow: 0, size: 0.3, flick: 0, streak: 0, dx: 0, sq: 1, flame: 0, follow: 0 };
    let prevDx = 0;
    let lean = 0;
    fx.onUpdate((dt, t) => {
      if (drive.glow <= 0.0001) {
        eye.mesh.visible = false;
        prevDx = drive.dx;
        lean = 0;
        return;
      }
      eye.mesh.visible = true;
      eye.mesh.quaternion.copy(fx.camera.quaternion);
      if (drive.follow > 0.5) {
        slab.body.updateWorldMatrix(true, false);
        slab.body.localToWorld(eye.mesh.position.set(EYE_L[0], EYE_L[1], 0.1));
      } else eye.mesh.position.set(eyePos.x + drive.dx, eyePos.y, eyePos.z);
      // the flame bends back against the dart (velocity-driven, smoothed) and snaps upright again
      if (dt > 1e-4) {
        const target = THREE.MathUtils.clamp((-(drive.dx - prevDx) / dt) * 0.12, -0.45, 0.45);
        lean += (target - lean) * Math.min(1, dt * 16);
      }
      prevDx = drive.dx;
      eye.lean.value = lean;
      eye.phase.value = t * 13.0;
      eye.flame.value = drive.flame;
      const breathe = 1 + 0.18 * Math.sin(t * 9.0) + 0.07 * Math.sin(t * 23.0 + 1.3);
      // flicker: hard blue/yellow toggling, faster as `flick` rises (Sans's eye mid-attack)
      const rate = 10 + drive.flick * 34;
      const toggle = Math.sin(t * rate) > 0.25 - drive.flick * 0.5 ? 1 : 0;
      eye.yel.value = drive.flick > 0.02 ? toggle * Math.min(1, drive.flick * 1.4) : 0;
      eye.inten.value = drive.glow * breathe;
      eye.streak.value = drive.streak;
      const s = drive.size * (1 + 0.08 * Math.sin(t * 9.0));
      const stretch = 1 + drive.streak * 9;
      eye.aspect.value = stretch;
      // the dart squash flattens the whole eye (pupil included): it reads as a quick flick of the gaze
      eye.mesh.scale.set(s * stretch * (1 + (1 - drive.sq) * 0.7), s * drive.sq, 1);
    });

    /* the bone wave, laid out once: angle 0 faces the camera (+z); the wave starts at the back and runs
       round both sides to the front; heights ripple like his bone walls; each bone turns its double knobs
       to the wide shot so they read as BONES, with a little random lean */
    const bones = makeBones(fx);
    const boneData: Bone[] = [];
    const camW = WIDE_BLOWN.position;
    const lean3 = new THREE.Euler(0, 0, 0, 'YXZ');
    for (let i = 0; i < BONE_N; i++) {
      const a = ((i + (Math.random() - 0.5) * 0.4) / BONE_N) * Math.PI * 2;
      const rr = BONE_R + (Math.random() - 0.5) * 0.06;
      const x = pedestalTop.x + Math.sin(a) * rr;
      const z = pedestalTop.z + Math.cos(a) * rr;
      const fromBack = Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) / Math.PI; // 0 back … 1 front
      lean3.set((Math.random() - 0.5) * 0.24, Math.atan2(camW[0] - x, camW[2] - z), (Math.random() - 0.5) * 0.24);
      boneData.push({
        x,
        z,
        q: new THREE.Quaternion().setFromEuler(lean3),
        h: 0.2 + 0.32 * (0.5 + 0.5 * Math.cos(a * 3 + 0.6)) + Math.random() * 0.05,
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
          y = BONE_HIDE + (b.h - BONE_HIDE) * boneOut(Math.min(1, (lt - b.up) / BONE_RISE));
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

    /* ── BEAT 1 · blackout ─────────────────────────────────────────────────────── */
    // zero-duration tweens render synchronously: the whole room is dark on this very frame
    tl.call(() => {
      rig.breathing = 0;
      rig.parallax = 0;
      fx.ambience(0, 0);
      fx.key({ intensity: 0, duration: 0 });
      fx.pedestalGlow('#000000', 0, 0);
      fx.post('exposure', EXPO_VOID, 0, 'none');
      fx.post('vignette', 1, 0, 'none');
      // tighter bloom + a little more grain: dithers the eye's halo instead of posterising it
      fx.post('bloomStrength', 0.42, 0, 'none');
      fx.post('grain', 0.09, 0, 'none');
    }, [], T_BLACK);
    // ...and only once it is pitch black, the camera cuts in on where his face will be
    tl.call(() => {
      rig.snap(EYE_FAR);
      // the eye shot frames only the far wall: it can sit at the (eye-calibrated) dark exposure
      fx.post('exposure', EXPO_DARK, 0, 'none');
    }, [], T_CUT_IN);

    /* ── BEAT 2 · the eye ──────────────────────────────────────────────────────── */
    tl.call(() => {
      fx.sfx('rarity_rare', { volume: 0.4, rate: 1.22 });
      fx.sfx('mythic_charge', { volume: 0.55, rate: 1.08, offset: 0.45, duration: T_BLINK - T_EYE - 0.1, delay: 0.1 });
      void fx.cameraTo(EYE_NEAR, { duration: T_FIRE - T_EYE, ease: 'power1.inOut' });
      // ignition sparkle (gone before the first glance, so it never reads as a second light)
      fx.burst({ count: 1, at: eyePos, life: 0.13, size: 0.3, endScale: 0.3, color: ICE, shape: 'star', intensity: 2.6 * GAIN, spin: 2 });
      // eye-flame wisps drifting up (one burst with staggered births rather than a stream: same look,
      // a single particle upload) — all dead before the eye blinks out
      fx.burst({
        count: 13,
        delay: [0, 0.16],
        at: eyePos,
        spread: 0.02,
        velocity: { dir: [-0.15, 1, 0], cone: 0.35, speed: [0.16, 0.34] },
        life: [0.18, 0.26],
        size: [0.016, 0.03],
        endScale: 0.2,
        color: [CYAN, BLUE],
        gravity: -0.3,
        drag: 1.2,
        shape: 'dot',
        intensity: 2.2 * GAIN,
      });
    }, [], T_EYE);
    tl.fromTo(drive, { glow: 0, size: 0.08 }, { glow: 2.4 * GAIN, size: 0.3, duration: 0.09, ease: 'power3.out', immediateRender: false }, T_EYE);
    tl.to(drive, { glow: 1.9 * GAIN, duration: 0.2, ease: 'sine.inOut' }, T_EYE + 0.09);
    // ...and catches fire: the blue flame licks up out of the socket
    tl.fromTo(drive, { flame: 0 }, { flame: 1, duration: 0.14, ease: 'power2.out', immediateRender: false }, T_EYE + 0.03);

    // ...a glance to the left, a glance to the right (quick squashed darts): what is he looking at?
    tl.to(drive, { dx: -0.12, duration: 0.05, ease: 'power3.out' }, T_LOOK_L);
    tl.to(drive, { sq: 0.55, duration: 0.025, ease: 'power2.out' }, T_LOOK_L);
    tl.to(drive, { sq: 1, duration: 0.07, ease: 'power2.out' }, T_LOOK_L + 0.025);
    tl.to(drive, { dx: 0.12, duration: 0.06, ease: 'power3.inOut' }, T_LOOK_R);
    tl.to(drive, { sq: 0.5, duration: 0.03, ease: 'power2.out' }, T_LOOK_R);
    tl.to(drive, { sq: 1, duration: 0.07, ease: 'power2.out' }, T_LOOK_R + 0.03);
    tl.to(drive, { dx: 0, duration: 0.05, ease: 'power2.out' }, T_FLARE);

    // charge: faster flicker, brighter, a streak... then blink out
    tl.to(drive, { flick: 1, glow: 3.2 * GAIN, size: 0.36, duration: T_BLINK - T_FLARE, ease: 'power2.in' }, T_FLARE);
    tl.to(drive, { streak: 1, duration: T_BLINK - T_FLARE, ease: 'power2.in' }, T_FLARE);
    tl.set(drive, { glow: 0, streak: 0, flick: 0, dx: 0, sq: 1, flame: 0 }, T_BLINK);

    // ...THAT is what he was looking at: two blaster mouths charging, right at the edges of frame
    // (white, not eye-cyan: there is only ONE eye). Small hot points sold by converging streaks.
    tl.call(() => {
      for (const side of [-1, 1]) {
        tmp.set(eyePos.x + side * CH_DX, CH_Y, CH_Z);
        fx.burst({ count: 1, at: tmp, life: DARK_END - T_FLARE, size: 0.05, endScale: 3.4, color: '#FFFFFF', shape: 'dot', intensity: 2.0 * GAIN });
        // long thin streaks (length ≈ size × (1 + stretch × speed)) sucked into the hot point
        fx.burst({
          count: 22,
          at: tmp,
          ring: { radius: [0.42, 0.7], axis: 'z' },
          velocity: { radial: [-4.8, -3.8] },
          life: [0.11, 0.14],
          size: [0.014, 0.022],
          color: [ICE, '#FFFFFF', CYAN],
          shape: 'spark',
          stretch: 1.3,
          intensity: 2.0 * GAIN,
        });
        fx.burst({
          count: 16,
          delay: 0.045,
          at: tmp,
          ring: { radius: [0.36, 0.5], axis: 'z' },
          velocity: { radial: [-6.4, -5.2] },
          life: [0.07, 0.08],
          size: [0.014, 0.02],
          color: [ICE, '#FFFFFF'],
          shape: 'spark',
          stretch: 1.1,
          intensity: 2.0 * GAIN,
        });
      }
    }, [], T_FLARE);

    /* ── BEAT 3 · the beams ────────────────────────────────────────────────────── */
    tl.call(() => {
      // hard cut out of the black, exposure and camera on the same frame
      rig.snap(WIDE);
      void fx.cameraTo(WIDE_BLOWN, { duration: 0.6, ease: 'expo.out' });
      fx.post('exposure', 1, 0, 'none');
      fx.post('bloomStrength', 0.62, 0, 'none');
      fx.post('grain', 0.05, 0, 'none');

      fx.sfx(laserKey, { volume: 1, pan: -0.55 });
      fx.sfx(laserKey, { volume: 0.85, pan: 0.55, rate: 0.94, delay: 0.035 });
      fx.flash(ICE, 0.38, 0.1);
      fx.hitStop(0.08, 0.05);
      fx.shake(0.75);
      fx.fov(6);
      fx.haze(BLUE, 0.35, 0.7);
      fx.post('chroma', 0.006, 0.03);
      fx.pedestalGlow(BLUE, 6, 0.03);
      fx.pedestalKick(30, 1.4);

      for (const dir of [DIR_A, DIR_B]) {
        const from = C.clone().addScaledVector(dir, -BEAM_LEN);
        const to = C.clone().addScaledVector(dir, BEAM_LEN);
        fx.beam(from, to, { color: BLUE, width: 0.56, intensity: 1.05, duration: BEAM_DUR, attack: 0.05 });
        fx.beam(from, to, { color: BEAM_CORE, width: 0.26, intensity: 2.7, duration: BEAM_DUR - 0.03, attack: 0.035 });
        // energy rings throbbing outward along the beam
        for (let w = 0; w < 2; w++)
          for (const k of [1.5, 3.0, 4.6, -1.5, -3.0, -4.6]) {
            tmp.copy(C).addScaledVector(dir, k);
            fx.shockwave(tmp, {
              color: w === 0 ? ICE : CYAN,
              radius: 0.72,
              thickness: 0.09,
              duration: 0.24,
              intensity: 2.4,
              facing: dir,
              delay: w * 0.15 + Math.abs(k) * 0.018,
            });
          }
        // sparks spraying from the crossing along both directions of each beam
        for (const sgn of [1, -1] as const) {
          tmp.copy(dir).multiplyScalar(sgn);
          fx.burst({
            count: 30,
            at: C,
            spread: 0.08,
            velocity: { dir: tmp, cone: 0.35, speed: [4, 11] },
            life: [0.18, 0.45],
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
      }
      // the white-hot knot where they cross
      fx.sphere(C, { mode: 'energy', radius: 0.5, color: BEAM_CORE, intensity: 2.6, duration: BEAM_DUR, grow: 0.05 });
      fx.shockwave(C, { color: ICE, radius: 2.6, duration: 0.4, facing: 'camera', intensity: 2.2, thickness: 0.05 });
      tmp.copy(pedestalTop).setY(pedestalTop.y + 0.02);
      fx.shockwave(tmp, { color: BLUE, radius: 4.2, duration: 0.6, facing: 'y', intensity: 3 });
      fx.burst({
        count: 70,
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
      fx.light(C, { color: ICE, intensity: 32, duration: BEAM_DUR + 0.15, distance: 12 });
      for (const dir of [DIR_A, DIR_B]) {
        tmp.copy(C).addScaledVector(dir, 3.0);
        tmp.y = 0.9;
        fx.light(tmp, { color: BLUE, intensity: 26, duration: BEAM_DUR + 0.05, distance: 7 });
      }

      // the whole table flinches
      for (const s of tableSlabs) {
        const p = s.group.position;
        const d = Math.hypot(p.x - C.x, p.z - C.z);
        fx.jolt(s.group, { height: 0.16 + Math.random() * 0.12, tilt: 0.22, duration: 0.5, delay: 0.02 + d * 0.012 });
      }
    }, [], T_FIRE);

    // ...with his floor attack: the bone wave punches up out of the basalt round the pedestal (chips of
    // stone and bone dust where they break through, a dry clack-clack-clack), then sinks back under
    tl.fromTo(boneDrive, { k: 0 }, { k: 1, duration: BONE_SPAN, ease: 'none', immediateRender: false }, T_FIRE);
    tl.call(() => {
      tmp.set(pedestalTop.x, 0.05, pedestalTop.z);
      fx.burst({
        count: 40,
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
    }, [], T_FIRE);
    tl.call(() => {
      for (let i = 0; i < 2; i++) fx.sfx('stat_tick', { volume: 0.32, rate: 0.62 - i * 0.05, delay: i * 0.04 });
    }, [], T_FIRE + 0.42);

    // beams collapse: embers drop and blue-lit smoke lingers where they were (along the beams, so none
    // of it is left hanging where the slab will appear)
    tl.call(() => {
      fx.post('exposure', 0.36, 0.12);
      fx.post('chroma', 0, 0.3);
      fx.pedestalGlow(BLUE, 0.4, 0.3);
      fx.burst({
        count: 12,
        at: C,
        spread: 0.25,
        velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.6, 1.6] },
        life: [0.16, 0.24],
        size: [0.015, 0.03],
        color: [CYAN, BLUE, YELLOW],
        gravity: 3,
        drag: 1,
        shape: 'ember',
        intensity: 3,
      });
      for (const dir of [DIR_A, DIR_B])
        for (const k of [-4.2, -3.0, -1.9, 1.9, 3.0, 4.2]) {
          tmp.copy(C).addScaledVector(dir, k);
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
            count: 3,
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

    // ...and the room drains to black. Unseen, the camera cuts to the end shot.
    tl.call(() => {
      fx.post('exposure', EXPO_VOID, 0.06, 'power2.in');
      fx.pedestalGlow('#000000', 0, 0.06);
    }, [], T_DRAIN);
    tl.call(() => rig.snap(FINAL), [], T_CUT_END);

    /* ── BEAT 4 · *click* ──────────────────────────────────────────────────────── */
    reveal(ctx, tl, T_LIGHTS);
    tl.call(() => {
      fx.sfx('ui_click', { volume: 1 });
      fx.ambience(0.55, 0);
      fx.key({ color: mixHex('#FFE9CF', BLUE, 0.12), intensity: 0.5, angle: 0.3, duration: 0 });
      fx.post('exposure', 1, 0, 'none');
      fx.post('vignette', 0.85, 0, 'none');
      fx.post('saturation', 1.0, 0, 'none');
      fx.pedestalGlow(BLUE, 1.8, 0);
    }, [], T_LIGHTS);
    // the blue flame sputters out in the portrait's socket (pinned to the body, so it rides the shrug):
    // the tongue shrinks first, then the eye itself goes out — just as the star takes its place
    tl.set(drive, { glow: 1.6, size: 0.16, flick: 0, streak: 0, dx: 0, sq: 1, flame: 1, follow: 1 }, T_LIGHTS);
    tl.to(drive, { flame: 0, duration: 0.24, ease: 'power1.in' }, T_LIGHTS + 0.04);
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

    // ...and where the flame died, a single yellow SAVE star twinkles (it rides the body, so it stays in
    // the socket) — short and crisp: gone by T_STAR + 0.2 so the last ~0.35 s are the clean portrait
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
    // done twinkling: take it off the slab right away (it would otherwise ride along until dispose)
    tl.call(() => fx.remove(star.group), [], T_STAR + 0.22);

    settle(ctx, tl, T_SETTLE, 0.16);
    tl.to({}, { duration: 0.04 }, '>');
  },
};

export default gasterFlash;
