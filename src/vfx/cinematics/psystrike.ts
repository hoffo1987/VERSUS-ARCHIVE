import * as THREE from 'three/webgpu';
import {
  abs,
  atan,
  cos,
  dot,
  float,
  length,
  max,
  min,
  mix,
  mx_noise_float,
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

/**
 * PSICOBOTTA // MENTE PURA — Mewtwo (Pokémon). ~2.58 s (+0.45 s director prelude).
 *
 * Calm, absolute control. Mewtwo never touches anything: the table obeys.
 * 0.00  The vault sinks into violet dark; lavender motes and pebbles drift up off the travertine.
 *       Wide shot of the whole table.
 * 0.12  PSYCHIC GRIP — a silent wavefront rolls out from the pedestal: every slab it reaches ignites a
 *       blue-violet psychic outline, lifts off its well, drifts a hair towards the pedestal and slowly
 *       turns, its face leaning in towards the centre (the whole table pays attention). Slow lavender
 *       telekinetic waves cross the stone, the air ripples (screen-space distortion rings).
 * 0.55  SHADOW BALL — low, slightly dutched angle: above the pedestal a pinpoint swallows dark smoke and
 *       lavender sparks and swells into a black-violet sphere with purple veins, wrapped in two
 *       counter-twisting shells of black-violet aura; thin psychic tethers siphon energy from the
 *       floating slabs, violet arcs crackle round it, its heartbeat throbs through the room.
 * 1.28  It compresses — everything inhales — and…
 * 1.40  PSYSTRIKE. Hit-stop; the ball bursts into concentric psychic waves (towards the lens and across
 *       the whole table, rippling like a struck bell). As the wave passes each floating slab its
 *       outline flares and it drops back into its well with a soft glass clink.
 * 1.43  Out of the dissolving sphere Mewtwo's slab materialises and descends serenely, turning to face
 *       us inside a lavender aura, leaving fading psychic afterimages; a feather-soft landing, a sheen.
 */

type FU = THREE.UniformNode<'float', number>;
type CU = THREE.UniformNode<'color', THREE.Color>;
type V2U = THREE.UniformNode<'vec2', THREE.Vector2>;

/* palette — lavender, violet, psychic blue (Mewtwo's own #B39DDB / #4A148C at the heart of it) */
const LAV = '#C8B4FF';
const VIOLET = '#8A4DFF';
const DEEP = '#4A148C';
const BLUE = '#5C8DFF';
const INK = '#0B0512';
const HOT = '#F1EBFF';
const KEY_SOFT = '#EDE4FF';
const PEBBLES = ['#6F6A78', '#9C96A6', '#4E4A57'] as const;

/* beats (timeline seconds; the director adds its prelude before 0) */
const T_GRIP = 0.12;
const T_CHARGE = 0.55;
const T_SIPHON = 0.72;
/** Heartbeats of the charging sphere (each decays before the next beat / the compression). */
const BEATS = [0.82, 1.04] as const;
const T_COMPRESS = 1.28;
const T_STRIKE = 1.4;
/** First instant after the hit-stop (the master timeline crawls at 5 % during the freeze). */
const T_AFTER = 1.404;
const T_EMERGE = 1.43;
const T_CALM = 1.62;
const T_READ = 1.92;
const T_LAND = 2.28;
const T_SETTLE = 2.3;

/* the psychic grip: an invisible wavefront (quadratic ease-out) that takes hold of the table */
const GRIP_R = 9.5;
const GRIP_DUR = 0.66;
const gripArrival = (d: number): number => GRIP_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / GRIP_R)));
/* the psystrike wave across the table: same law, shared by the ring, the outlines and the drops */
const RING_R = 11;
const RING_DUR = 0.95;
const RING_EASE = 'power1.out';
const ringArrival = (d: number): number => RING_DUR * (1 - Math.sqrt(Math.max(0, 1 - d / RING_R)));

/** Shadow Ball: height above the slab's rest pose, core radius. */
const BALL_LIFT = 0.85;
const BALL_R = 0.36;

/* psychic outline plane around a slab face (slab-local units) */
const OUT_M = 0.24;
const OUT_R = 0.07;
const OUT_W = SLAB.W + OUT_M * 2;
const OUT_H = SLAB.H + OUT_M * 2;

/* camera — the closing pose looks down on the slab by > 15° (tilted-back glass mirrors the dark table) */
const WIDE: CameraPose = { position: [-1.7, 4.2, 9.5], target: [0.2, 0.8, -0.5], fov: 46 };
const WIDE_EMPTY: CameraPose = { position: [-1.0, 3.0, 6.9], target: [0.1, 1.4, -0.55], fov: 44 };
const CHARGE: CameraPose = { position: [1.0, 1.95, 5.2], target: [0, 1.97, -0.55], fov: 44 };
const BLAST: CameraPose = { position: [0, 5.4, 10.4], target: [0, 1.0, -0.4], fov: 48 };
const DESCEND: CameraPose = { position: [0, 2.85, 4.75], target: [0, 1.38, -0.55], fov: 36 };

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
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, pedestalTop, tableSlabs } = ctx;
    const rig = ctx.sm.rig;
    const strikeKey = character.vfx.sfxKey || 'mythic_void';
    const C = new THREE.Vector3(pedestalTop.x, 0.055, pedestalTop.z);
    const BALL = rest.position.clone().add(new THREE.Vector3(0, BALL_LIFT, 0));
    const padTop = new THREE.Vector3(pedestalTop.x, pedestalTop.y + 0.02, pedestalTop.z);
    const tmp = new THREE.Vector3();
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
      // the face (up) leans towards the pedestal, then the slab turns about the vertical
      axis.crossVectors(UP, toC).normalize();
      qLean.setFromAxisAngle(axis, 0.3);
      const side = p0.x < C.x ? 1 : -1;
      qTurn.setFromAxisAngle(UP, side * (0.4 + Math.random() * 0.14));
      qT.setFromEuler(r0).premultiply(qTurn).premultiply(qLean);
      eT.setFromQuaternion(qT, r0.order);
      const rT = new THREE.Vector3(nearAngle(r0.x, eT.x), nearAngle(r0.y, eT.y), nearAngle(r0.z, eT.z));
      const drift = 0.12;
      const pT = new THREE.Vector3(p0.x + toC.x * drift, p0.y + 0.34 + (d / 7) * 0.16, p0.z + toC.z * drift);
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

    // per-frame: energy flow, the aura shells twist against each other, the descent aura follows the slab
    fx.onUpdate((dt) => {
      flow.value += dt;
      auraIn.rotation.y += dt * 1.7;
      auraOut.rotation.y -= dt * 1.15;
      auraOut.rotation.x += dt * 0.35;
      if (slab.group.visible) slab.group.getWorldPosition(auraAt);
    });

    /* ═════ 0.00 — stillness: the vault sinks into violet dark ═════ */
    tl.call(() => {
      void fx.cameraTo(tableSlabs.length ? WIDE : WIDE_EMPTY, { duration: 0.85, ease: 'power2.out' });
      fx.ambience(0.07, 0.5);
      fx.key({ color: VIOLET, intensity: 0.32, angle: 0.16, duration: 0.5 });
      fx.post('vignette', 1.05, 0.5);
      fx.post('saturation', 0.85, 0.5);
      fx.edgeGlow(LAV, 0.28, 0.5);
      fx.pedestalGlow(VIOLET, 1.2, 0.4);
      fx.haze(VIOLET, 0.8, 1.6);
      fx.sfx('vfx_cosmic', { volume: 0.45, rate: 0.75 });
      // lavender motes floating up over the whole table
      fx.stream({
        rate: 60,
        duration: 2.2,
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
    }, [], 0);

    /* ═════ 0.12 — PSYCHIC GRIP ═════ */
    tl.fromTo(tableOutline.gripR, { value: 0 }, { value: GRIP_R, duration: GRIP_DUR, ease: 'power1.out', immediateRender: false }, T_GRIP);
    tl.to(tableOutline.amp, { value: 1, duration: 0.2, ease: 'power1.out' }, T_GRIP);
    tl.call(() => {
      fx.sfx('vfx_aura', { volume: 0.38, rate: 0.75 });
      fx.sfx('card_whoosh', { volume: 0.22, rate: 0.55, delay: 0.1 });
      fx.shock(padTop, { strength: 0.016, duration: 0.5, radius: 1.0 });
      // pebbles and grit rise off the stone, weightless
      fx.stream({
        rate: 24,
        duration: 1.25,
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
    // slow lavender telekinetic waves rolling across the table, each with a ripple in the air
    const waves = [
      { t: T_GRIP, col: LAV, shock: 0 },
      { t: 0.5, col: BLUE, shock: 0 },
      { t: 0.88, col: VIOLET, shock: 0.022 },
    ] as const;
    for (const w of waves) {
      tl.call(() => {
        fx.shockwave(C, { color: w.col, radius: 9, duration: 1.1, facing: 'y', intensity: 1.4, thickness: 0.03, ease: 'sine.out' });
        if (w.shock > 0) fx.shock(BALL, { strength: w.shock, duration: 0.5, radius: 1.0 });
      }, [], w.t);
    }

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
      tl.to(g.position, { y: pT.y + 0.07, duration: Math.max(0.05, td - tg - 0.6), ease: 'sine.inOut' }, tg + 0.6);
      tl.to(g.rotation, { x: rT.x, y: rT.y, z: rT.z, duration: td - tg, ease: 'sine.inOut' }, tg);
      // the psystrike wave lets go: drop back into the well, tiny bounce, clink
      tl.to(g.position, { x: p0.x, y: p0.y, z: p0.z, duration: 0.2, ease: 'power2.in' }, td);
      tl.to(g.rotation, { x: r0.x, y: r0.y, z: r0.z, duration: 0.22, ease: 'power2.inOut' }, td);
      tl.to(g.position, { y: p0.y + 0.03, duration: 0.07, ease: 'power1.out' }, td + 0.2);
      tl.to(g.position, { y: p0.y, duration: 0.08, ease: 'power1.in' }, td + 0.27);
      tl.call(() => {
        fx.sfx('mythic_glass', { volume: 0.12, rate: 1.9 + Math.random() * 0.45 });
        fx.sfx('card_place', { volume: 0.18, rate: 1.4 + Math.random() * 0.15 });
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

    /* ═════ 0.55 — SHADOW BALL ═════ */
    tl.call(() => {
      void fx.cameraTo(CHARGE, { duration: 0.6, ease: 'power3.inOut' });
      rig.dutch(-0.045, 0.6, 'sine.inOut');
      fx.key({ color: VIOLET, intensity: 0.85, angle: 0.2, duration: 0.5, aim: BALL });
      fx.pedestalGlow(DEEP, 2.2, 0.4);
      fx.light(BALL, { color: VIOLET, intensity: 14, attack: 0.6, duration: 0.5, distance: 7 });
      fx.sfx('mythic_charge', { volume: 0.7, rate: 0.85 });
      fx.sfx('vfx_shadow', { volume: 0.55, delay: 0.06 });
      // the pinpoint swallows lavender sparks and black-violet smoke
      fx.stream({
        rate: 170,
        duration: 0.72,
        count: 0,
        at: BALL,
        ring: { radius: [1.0, 1.8], axis: 'z' },
        velocity: { radial: [-3.2, -2.3], swirl: [0.8, 1.8] },
        life: [0.38, 0.52],
        size: [0.014, 0.03],
        color: [LAV, VIOLET, BLUE],
        shape: 'spark',
        stretch: 0.05,
        intensity: [2.4, 3.4],
      });
      fx.stream({
        rate: 48,
        duration: 0.72,
        count: 0,
        at: BALL,
        ring: { radius: [0.7, 1.2], axis: 'z' },
        velocity: { radial: [-1.9, -1.3], swirl: [1.2, 2.2] },
        life: [0.38, 0.55],
        size: [0.16, 0.3],
        endScale: 0.35,
        color: [INK, DEEP],
        drag: 0.3,
        shape: 'smoke',
        spin: [-3, 3],
        blend: 'alpha',
        intensity: 0.6,
      });
    }, [], T_CHARGE);
    tl.fromTo(ball.scale, { x: 1e-4, y: 1e-4, z: 1e-4 }, { x: 0.55, y: 0.55, z: 0.55, duration: 0.4, ease: 'power2.out', immediateRender: false }, T_CHARGE);
    tl.to(ball.scale, { x: 1, y: 1, z: 1, duration: T_COMPRESS - 0.95, ease: 'power1.in' }, 0.95);
    tl.to(ballMats.auraAmp, { value: 0.85, duration: 0.45, ease: 'power1.out' }, T_CHARGE + 0.05);

    // psychic tethers: the floating slabs feed the sphere
    byDistance.slice(0, 10).forEach((h, k) => {
      tl.call(() => {
        tmp.copy(h.g.position);
        tmp.y += 0.08;
        fx.beam(tmp, BALL, { color: k % 2 ? LAV : BLUE, width: 0.012, duration: 0.42, intensity: 2.4, attack: 0.08 });
        h.s.pulse(2, 0.45);
      }, [], T_SIPHON + k * 0.035);
    });

    // the heartbeat: the core throbs, the outlines answer, the room pulses violet
    for (const b of BEATS) {
      tl.to(ballMats.glow, { value: 2.6, duration: 0.05, ease: 'power2.out' }, b);
      tl.to(ballMats.glow, { value: 1.2, duration: 0.17, ease: 'power1.out' }, b + 0.05);
      tl.to(tableOutline.amp, { value: 1.5, duration: 0.06, ease: 'power2.out' }, b);
      tl.to(tableOutline.amp, { value: 1, duration: 0.16, ease: 'power1.out' }, b + 0.06);
      tl.call(() => {
        fx.edgeGlow(VIOLET, 0.48, 0.06);
        fx.light(BALL, { color: VIOLET, intensity: 18, duration: 0.3, distance: 7 });
        fx.shockwave(BALL, { color: VIOLET, radius: 1.1, duration: 0.32, facing: 'camera', intensity: 1.8, thickness: 0.08 });
        fx.pedestalKick(6, 0.6);
      }, [], b);
      tl.call(() => fx.post('edgeGlow', 0.22, 0.3), [], b + 0.08);
    }
    // violet arcs crackling round the sphere
    const ARCS = [0.82, 0.98, 1.12, 1.24] as const;
    ARCS.forEach((t, i) => {
      tl.call(() => {
        const sc = ball.scale.x;
        for (let j = 0; j < 2; j++) {
          const a = Math.random() * Math.PI * 2;
          const dir = new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.85, (Math.random() - 0.3) * 0.5).normalize();
          const from = BALL.clone().addScaledVector(dir, BALL_R * sc * 1.05);
          const to = BALL.clone().addScaledVector(dir, BALL_R * sc + 0.45 + Math.random() * 0.4);
          fx.bolt(from, to, { color: (i + j) % 2 ? LAV : VIOLET, width: 0.009, segments: 7, jitter: 0.16, branches: 1, duration: 0.18, intensity: 4 });
        }
      }, [], t);
    });

    /* ═════ 1.28 — compression: everything inhales ═════ */
    tl.to(ball.scale, { x: 0.7, y: 0.7, z: 0.7, duration: T_STRIKE - T_COMPRESS, ease: 'power3.in' }, T_COMPRESS);
    tl.to(ballMats.glow, { value: 3.4, duration: T_STRIKE - T_COMPRESS, ease: 'power2.in' }, T_COMPRESS);
    tl.to(ballMats.auraAmp, { value: 1.15, duration: T_STRIKE - T_COMPRESS, ease: 'power2.in' }, T_COMPRESS);
    tl.to(tableOutline.amp, { value: 1.8, duration: T_STRIKE - T_COMPRESS, ease: 'power2.in' }, T_COMPRESS);
    tl.call(() => {
      rig.push(0.08, 0.12, 'power2.in');
      fx.key({ intensity: 1.25, angle: 0.14, duration: 0.12 });
      fx.burst({
        count: 60,
        at: BALL,
        ring: { radius: [1.6, 2.4], axis: 'z' },
        velocity: { radial: [-9, -7] },
        life: [0.18, 0.24],
        size: [0.02, 0.04],
        color: [LAV, HOT],
        shape: 'spark',
        stretch: 0.07,
        intensity: 3.2,
      });
    }, [], T_COMPRESS);

    /* ═════ 1.40 — PSYSTRIKE ═════ */
    tl.call(() => {
      fx.sfx(strikeKey, { volume: 1 });
      fx.sfx('mythic_explosion', { volume: 0.32, rate: 1.3 });
      fx.hitStop(0.09, 0.05);
      fx.flash(LAV, 0.42, 0.32);
      fx.shake(0.5);
      fx.fov(9);
      fx.post('chroma', 0.014, 0.03);
      fx.shock(BALL, { strength: 0.065, duration: 0.75, radius: 1.45 });
      fx.edgeGlow(BLUE, 0.55, 0.05);
      fx.ambience(0.6, 0.05);
      fx.key({ color: LAV, intensity: 1.8, angle: 0.4, duration: 0.05 });
      fx.pedestalGlow(LAV, 5.5, 0.05);
      fx.pedestalKick(24, 1.6);
      fx.haze(LAV, 1.5, 1.2);
      fx.light(BALL, { color: LAV, intensity: 55, duration: 0.8, distance: 12 });
      fx.light(C, { color: BLUE, intensity: 30, duration: 1.0, distance: 16 });
      // concentric psychic waves towards the lens + the bubble bursting
      fx.shockwave(BALL, { facing: 'camera', color: LAV, radius: 2.6, duration: 0.5, intensity: 3.4, thickness: 0.06 });
      fx.shockwave(BALL, { facing: 'camera', color: BLUE, radius: 4.2, duration: 0.65, intensity: 2.6, thickness: 0.04, delay: 0.07 });
      fx.shockwave(BALL, { facing: 'camera', color: VIOLET, radius: 6.0, duration: 0.8, intensity: 2.0, thickness: 0.03, delay: 0.14 });
      fx.sphere(BALL, { mode: 'shell', radius: 2.2, color: LAV, intensity: 1.2, duration: 0.45 });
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
    // the sphere bursts (held by the freeze), then it is gone
    tl.to(ball.scale, { x: 1.7, y: 1.7, z: 1.7, duration: 0.06, ease: 'power2.out' }, T_STRIKE);
    tl.set(ballMats.glow, { value: 6 }, T_STRIKE);
    tl.to(ballMats.auraAmp, { value: 0, duration: 0.12, ease: 'power1.in' }, T_AFTER);
    tl.set(ball.scale, { x: 1e-4, y: 1e-4, z: 1e-4 }, T_STRIKE + 0.07);

    // after the freeze: blown back, the waves sweep the whole table
    tl.call(() => {
      void fx.cameraTo(BLAST, { duration: 0.5, ease: 'expo.out' });
      rig.push(0, 0.3);
      rig.dutch(0, 0.5);
    }, [], T_AFTER);
    tl.set(ring.inten, { value: 2.8 }, T_AFTER);
    tl.fromTo(ring.prog, { value: 0 }, { value: 1, duration: RING_DUR, ease: RING_EASE, immediateRender: false }, T_AFTER);
    tl.fromTo(tableOutline.releaseR, { value: -1 }, { value: RING_R, duration: RING_DUR, ease: RING_EASE, immediateRender: false }, T_AFTER);
    tl.set(echo.inten, { value: 1.4 }, T_AFTER + 0.12);
    tl.fromTo(echo.prog, { value: 0 }, { value: 0.85, duration: RING_DUR, ease: RING_EASE, immediateRender: false }, T_AFTER + 0.12);
    tl.to(ring.inten, { value: 0, duration: 0.25, ease: 'power1.in' }, T_AFTER + RING_DUR - 0.25);
    tl.to(echo.inten, { value: 0, duration: 0.25, ease: 'power1.in' }, T_AFTER + 0.12 + RING_DUR - 0.25);
    tl.to(tableOutline.amp, { value: 0, duration: 0.3, ease: 'power1.in' }, 2.05);

    /* ═════ 1.43 — the slab materialises and descends serenely ═════ */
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
    tl.to(heroOutline.amp, { value: 0, duration: 0.24, ease: 'power1.in' }, T_SETTLE);
    // feather-soft landing: the body sinks a hair into the cushion of psychic force
    tl.to(slab.body.position, { y: -0.03, duration: 0.14, ease: 'sine.out' }, T_LAND - 0.12);
    tl.call(() => {
      slab.pulse(3.4, 0.9);
      fx.sfx('vfx_aura', { volume: 0.3, rate: 1.15 });
      // a lavender aura breathing round the descending slab
      fx.stream({
        rate: 50,
        duration: 0.85,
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
    for (const t of [1.6, 1.76, 1.92]) {
      tl.call(() => {
        const gh = fx.ghost(slab, { color: LAV, portrait: 0.15, opacity: 0.45, intensity: 1.5, duration: 0.45 });
        fx.tween(gh.opacity, { value: 0, duration: 0.42, ease: 'power1.out' });
      }, [], t);
    }

    // the room settles into calm lavender
    tl.call(() => {
      fx.ambience(0.3, 0.6);
      fx.key({ color: LAV, intensity: 1.0, angle: 0.3, duration: 0.6 });
      fx.post('saturation', 0.95, 0.6);
      fx.post('chroma', 0, 0.45);
      fx.post('vignette', 0.95, 0.6);
      fx.edgeGlow(LAV, 0.14, 0.8);
    }, [], T_CALM);

    // the portrait read: down-looking frame, soft lavender-white key
    tl.call(() => {
      void fx.cameraTo(DESCEND, { duration: 0.6, ease: 'power2.inOut' });
      fx.key({ color: KEY_SOFT, intensity: 1.1, angle: 0.27, duration: 0.5, aim: rest.position });
      fx.ambience(0.4, 0.5);
      fx.post('saturation', 1.0, 0.5);
      fx.post('vignette', 0.85, 0.5);
      fx.pedestalGlow(LAV, 2.2, 0.5);
    }, [], T_READ);

    tl.call(() => {
      slab.sweep(0.6, 1.5);
      slab.pulse(3, 0.7);
      fx.sfx('rarity_rare', { volume: 0.3, rate: 0.82 });
      fx.shockwave(rest.position, { facing: 'camera', color: LAV, radius: 1.5, duration: 0.55, intensity: 1.3, thickness: 0.025 });
      fx.shockwave(padTop, { color: LAV, radius: 2.4, duration: 0.6, facing: 'y', intensity: 1.4, thickness: 0.04 });
    }, [], T_LAND - 0.04);

    settle(ctx, tl, T_SETTLE, 0.2);
    tl.to({}, { duration: 0.08 }, '>');
  },
};

export default psystrike;
