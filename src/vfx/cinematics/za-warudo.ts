import * as THREE from 'three/webgpu';
import {
  uniform,
  float,
  vec3,
  uv,
  abs,
  dot,
  min,
  length,
  smoothstep,
  step,
  atan,
  fract,
  mix,
  color,
  texture,
  normalView,
  positionViewDirection,
  positionWorld,
} from 'three/tsl';
import type { CinematicDef } from '../types';
import type { FxScope } from '../VFXManager';
import type { Voice } from '../../engine/AudioManager';
import type { CameraPose } from '../../engine/CameraRig';
import { reveal, enterFrom, settle, rattle, mixHex } from '../choreo';

/**
 * ZA WARUDO // IL MONDO SI FERMA — Dio Brando.
 *
 * 0.00  Menace gathers: gold motes spiral into a throbbing core while "ゴゴゴ" glyphs rumble up
 *       beside the pedestal (offset-printed, manga ink).
 * 0.50  A bubble of other-time swells out of the core — gold leading edge, green wake, the world
 *       inside it tinted a sickly green-sepia — and sweeps past the lens: one negative frame.
 * 0.90  STOP. Click. Silence. Sparks, dust and pebbles hang in mid-air (particle clock at 0), even
 *       the camera's breathing dies. Only Dio moves: the lens drifts around the frozen scene while
 *       twelve throwing knives appear clockwise, one per hour mark of a hairline watch dial, all
 *       pointing at the core. A second hand ticks 12 · 1 · 2 in the silence.
 * 1.90  Click — time resumes: the bubble collapses back into the centre, colour floods in and every
 *       knife flies at once…
 * 2.02  THUNK. Gold flash, hit-stop, shockwaves: the knives ricochet away spinning and the slab bursts
 *       out of the impact, rattles from twelve hits and settles under a gold sweep.
 * ~2.56 s (+0.45 s director prelude).
 */

const GOLD_REF = '#F2D21B';
const GREEN_REF = '#2BAE66';
/** Multiply tint of the stopped world (sickly green-sepia). */
const TINT = '#A6B47C';
const INK = '#14100A';

/* timing (seconds, timeline-local) */
const T_BUBBLE = 0.5;
const T_STOP = 0.9;
const T_KNIVES = 0.98;
const TICKS = [1.15, 1.4, 1.65] as const;
const T_RESUME = 1.9;
const T_HIT = 2.02;

/* knife ring (slab-plane local units) */
const N_KNIVES = 12;
const R_TIP = 0.47;
const BLADE_L = 0.34;
const KNIFE_MID = 0.27;
const DIAL_R = 1.06;
const DIAL_HALF = 1.14;

type FU = THREE.UniformNode<'float', number>;

/* ── materials & meshes ─────────────────────────────────────────────────────────────────── */

const fresnelNode = (p: number) => float(1).sub(abs(dot(normalView, positionViewDirection))).pow(p);

/** Pure-fresnel additive shell (no flat floor, so the interior stays clean). */
function rimMaterial(fx: FxScope, col: string, intensity: number, power: number): { material: THREE.MeshBasicNodeMaterial; op: FU } {
  const op = uniform(1);
  const material = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      side: THREE.FrontSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    }),
  );
  material.colorNode = color(col).mul(intensity);
  material.opacityNode = fresnelNode(power).mul(op);
  return { material, op };
}

interface KnifeKit {
  blade: THREE.BufferGeometry;
  guard: THREE.BufferGeometry;
  grip: THREE.BufferGeometry;
  pommel: THREE.BufferGeometry;
  star: THREE.BufferGeometry;
  bladeMat: THREE.MeshStandardNodeMaterial;
  goldMat: THREE.MeshStandardNodeMaterial;
  gripMat: THREE.MeshStandardNodeMaterial;
  starMat: THREE.MeshBasicNodeMaterial;
  sweepPos: FU;
  sweepI: FU;
}

function makeKnifeKit(fx: FxScope, gold: string, goldHot: string): KnifeKit {
  // blade profile: tip at the origin, spine on top, belly curving up into the point; guard at +X
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  s.quadraticCurveTo(0.05, 0.027, 0.13, 0.03);
  s.lineTo(BLADE_L, 0.03);
  s.lineTo(BLADE_L, -0.024);
  s.lineTo(0.17, -0.024);
  s.quadraticCurveTo(0.06, -0.022, 0, 0);
  const blade = new THREE.ExtrudeGeometry(s, {
    depth: 0.006,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.0035,
    bevelSegments: 1,
    curveSegments: 8,
  });
  blade.translate(0, 0, -0.003);
  const guard = new THREE.BoxGeometry(0.018, 0.105, 0.03);
  guard.translate(BLADE_L + 0.009, 0, 0);
  const grip = new THREE.CylinderGeometry(0.016, 0.018, 0.15, 10);
  grip.rotateZ(Math.PI / 2);
  grip.translate(BLADE_L + 0.018 + 0.075, 0, 0);
  const pommel = new THREE.SphereGeometry(0.024, 12, 8);
  pommel.translate(BLADE_L + 0.018 + 0.15 + 0.012, 0, 0);
  const star = new THREE.PlaneGeometry(0.36, 0.36);

  const sweepPos = uniform(-9);
  const sweepI = uniform(0);
  const fres = fresnelNode(2.0);
  const bladeMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#CDD3DA', metalness: 1, roughness: 0.2 }));
  // a world-space glint band that can sweep across every blade at once
  const band = smoothstep(0.16, 0.0, abs(positionWorld.x.mul(0.6).add(positionWorld.y.mul(0.8)).sub(sweepPos)));
  bladeMat.emissiveNode = color('#E4EBF2').mul(fres.mul(0.75).add(0.11)).add(color(goldHot).mul(band.mul(sweepI)));

  const goldMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#C99E33', metalness: 1, roughness: 0.3 }));
  goldMat.emissiveNode = color(gold).mul(fres.mul(0.9).add(0.08));
  const gripMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: '#2A2019', metalness: 0.15, roughness: 0.55 }));
  gripMat.emissiveNode = color('#7A5A2A').mul(fres.mul(0.5));

  const starMat = fx.track(
    new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      fog: false,
    }),
  );
  {
    const q = uv().sub(0.5);
    const d = length(q);
    const cross = min(abs(q.x), abs(q.y));
    const rays = smoothstep(0.026, 0.0, cross).mul(smoothstep(0.5, 0.0, d));
    const diag = min(abs(q.x.add(q.y)), abs(q.x.sub(q.y))).mul(0.7071);
    const rays2 = smoothstep(0.018, 0.0, diag).mul(smoothstep(0.22, 0.0, d)).mul(0.55);
    const core = smoothstep(0.09, 0.0, d);
    starMat.colorNode = color(goldHot).mul(3.6);
    starMat.opacityNode = rays.add(rays2).add(core).min(1.0);
  }
  return { blade, guard, grip, pommel, star, bladeMat, goldMat, gripMat, starMat, sweepPos, sweepI };
}

interface Knife {
  /** Rotated to the knife's hour angle. */
  pivot: THREE.Group;
  /** Tip at its origin, +X towards the handle; flies along X. */
  body: THREE.Group;
  /** Pivot at the blade middle (ricochet tumble). */
  spin: THREE.Group;
  star: THREE.Mesh;
}

function makeKnife(kit: KnifeKit, hour: number): Knife {
  const pivot = new THREE.Group();
  pivot.rotation.z = Math.PI / 2 - hour * (Math.PI / 6) + (Math.random() - 0.5) * 0.04;
  const body = new THREE.Group();
  body.position.x = R_TIP;
  body.scale.setScalar(0.001);
  pivot.add(body);
  const spin = new THREE.Group();
  spin.position.x = KNIFE_MID;
  body.add(spin);
  const shape = new THREE.Group();
  shape.position.x = -KNIFE_MID;
  shape.rotation.x = (Math.random() - 0.5) * 0.6; // each blade catches the light a little differently
  spin.add(shape);
  const parts: [THREE.BufferGeometry, THREE.Material][] = [
    [kit.blade, kit.bladeMat],
    [kit.guard, kit.goldMat],
    [kit.grip, kit.gripMat],
    [kit.pommel, kit.goldMat],
  ];
  for (const [g, m] of parts) {
    const mesh = new THREE.Mesh(g, m);
    mesh.frustumCulled = false;
    shape.add(mesh);
  }
  const star = new THREE.Mesh(kit.star, kit.starMat);
  star.position.set(0.13, 0, 0.03);
  star.scale.setScalar(0.0001);
  star.renderOrder = 34;
  star.frustumCulled = false;
  body.add(star);
  return { pivot, body, spin, star };
}

/** "ゴ" drawn with paths (no font dependency): gold fill, ink outline, green offset-print shadow. */
function makeGoTexture(fx: FxScope, fill: string, offsetInk: string): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.lineJoin = 'miter';
  g.miterLimit = 3;
  g.lineCap = 'butt';
  const body = () => {
    // コ
    g.beginPath();
    g.moveTo(-62, -46);
    g.lineTo(38, -46);
    g.lineTo(38, 58);
    g.lineTo(-66, 58);
  };
  const ticks = () => {
    // ゛ (two separate strokes)
    g.beginPath();
    g.moveTo(48, -92);
    g.lineTo(58, -66);
    g.moveTo(84, -98);
    g.lineTo(94, -72);
  };
  const pass = (ink: string, wBody: number, wTicks: number) => {
    g.strokeStyle = ink;
    body();
    g.lineWidth = wBody;
    g.stroke();
    ticks();
    g.lineWidth = wTicks;
    g.stroke();
  };
  g.translate(S / 2 - 14, S / 2 + 6);
  g.transform(1, 0, -0.2, 1, 0, 0); // manga italic
  g.save();
  g.translate(9, 8);
  pass(offsetInk, 30, 20);
  g.restore();
  pass(INK, 36, 24);
  pass(fill, 21, 12);
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Hairline watch dial: ring + 60 minute ticks + 12 hour ticks (white on transparent). */
function makeDialTexture(fx: FxScope): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const R = S / 2;
  const k = R / DIAL_HALF;
  g.strokeStyle = '#ffffff';
  g.lineCap = 'butt';
  g.lineWidth = 2.4;
  g.beginPath();
  g.arc(R, R, DIAL_R * k, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 0.45;
  g.lineWidth = 1.2;
  g.beginPath();
  g.arc(R, R, (DIAL_R - 0.03) * k, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 1;
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2;
    const hour = i % 5 === 0;
    const r0 = DIAL_R * k;
    const r1 = (DIAL_R + (hour ? 0.065 : 0.028)) * k;
    g.lineWidth = hour ? 3.4 : 1.4;
    g.beginPath();
    g.moveTo(R + Math.sin(a) * r0, R - Math.cos(a) * r0);
    g.lineTo(R + Math.sin(a) * r1, R - Math.cos(a) * r1);
    g.stroke();
  }
  const tex = fx.track(new THREE.CanvasTexture(c));
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/* ── the cinematic ──────────────────────────────────────────────────────────────────────── */

const zaWarudo: CinematicDef = {
  id: 'za-warudo',
  title: 'IL MONDO SI FERMA',
  subtitle: 'Dio Brando — nel suo mondo il tempo tace',
  owner: 'dio-brando',
  lineFits: ['ainz-ooal-gown', 'neo'],
  fn: (ctx, tl) => {
    const { fx, vfx, slab, rest, colors, character, pedestalTop } = ctx;
    const rig = vfx.sm.rig;
    const gold = mixHex(GOLD_REF, colors.primary, 0.35);
    const goldHot = mixHex(gold, '#FFFFFF', 0.45);
    const green = mixHex(GREEN_REF, colors.secondary, 0.35);
    const greenHot = mixHex(green, '#FFFFFF', 0.35);
    const core = rest.position.clone();
    const discTop = pedestalTop.clone().setY(pedestalTop.y + 0.02);
    const voices: (Voice | null)[] = [];
    let frozen = false;
    fx.onDispose(() => {
      if (!frozen) return;
      frozen = false;
      vfx.timeScale = 1;
      rig.breathing = 1;
      rig.parallax = 1;
    });

    /* ── build everything up front (shaders compile during the prelude) ── */
    const ring = fx.add(new THREE.Group());
    ring.position.copy(rest.position);
    ring.rotation.copy(rest.rotation);

    // core: soft hot ball + fresnel shell; scale driven per-frame (throb freezes with time)
    const coreState = { s: 0, flare: 1 };
    const coreGroup = new THREE.Group();
    ring.add(coreGroup);
    const ballGeo = new THREE.SphereGeometry(1, 28, 18);
    const ballMat = fx.track(
      new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    const ballI = uniform(4.2);
    ballMat.colorNode = color(goldHot).mul(ballI);
    ballMat.opacityNode = abs(dot(normalView, positionViewDirection)).pow(1.6);
    const ball = new THREE.Mesh(ballGeo, ballMat);
    ball.scale.setScalar(0.14);
    ball.renderOrder = 26;
    const shellH = rimMaterial(fx, gold, 3, 2.2);
    shellH.material.depthTest = true;
    const shell = new THREE.Mesh(ballGeo, shellH.material);
    shell.scale.setScalar(0.27);
    shell.renderOrder = 26;
    // clockwork gyroscope around the core: spins with time, hangs dead still when time stops
    const gyroA = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.0075, 6, 72), fx.glowMaterial({ color: goldHot, intensity: 2.8 }).material);
    const gyroB = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.005, 6, 80), fx.glowMaterial({ color: green, intensity: 2.4 }).material);
    gyroA.rotation.set(1.1, 0.3, 0);
    gyroB.rotation.set(0.4, 1.2, 0.5);
    for (const m of [ball, shell, gyroA, gyroB]) m.frustumCulled = false;
    gyroA.renderOrder = gyroB.renderOrder = 26;
    coreGroup.add(ball, shell, gyroA, gyroB);
    coreGroup.scale.setScalar(0.0001);

    // knives
    const kit = makeKnifeKit(fx, gold, goldHot);
    const knives: Knife[] = [];
    for (let h = 0; h < N_KNIVES; h++) {
      const k = makeKnife(kit, h);
      ring.add(k.pivot);
      knives.push(k);
    }

    // watch dial + second hand (drawn untinted, over the stopped world)
    const dialTex = makeDialTexture(fx);
    const dialSweep = uniform(0);
    const dialOp = uniform(0);
    const dialMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: THREE.AdditiveBlending,
        fog: false,
      }),
    );
    {
      const q = uv().sub(0.5);
      const f = fract(atan(q.x, q.y).div(Math.PI * 2).add(1.0));
      const lead = smoothstep(0.08, 0.0, abs(f.sub(dialSweep))).mul(2.5).add(1.0);
      dialMat.colorNode = color(gold).mul(lead.mul(1.7));
      dialMat.opacityNode = texture(dialTex).a.mul(step(f, dialSweep)).mul(dialOp);
    }
    const dial = new THREE.Mesh(new THREE.PlaneGeometry(DIAL_HALF * 2, DIAL_HALF * 2), dialMat);
    dial.position.z = -0.03;
    dial.renderOrder = 33;
    dial.frustumCulled = false;
    ring.add(dial);

    const handH = fx.glowMaterial({ color: goldHot, intensity: 3.2, opacity: 0 });
    handH.material.depthTest = false;
    const handGeo = new THREE.PlaneGeometry(0.014, 0.98);
    handGeo.translate(0, 0.36, 0);
    const hand = new THREE.Mesh(handGeo, handH.material);
    hand.renderOrder = 34;
    hand.frustumCulled = false;
    const handPivot = new THREE.Group();
    handPivot.position.z = 0.04;
    handPivot.add(hand);
    ring.add(handPivot);

    // the bubble: multiply-tint interior (screen-space disc, full screen once the lens is inside),
    // gold leading rim, green wake
    const bubble = fx.add(new THREE.Group());
    bubble.position.copy(core);
    bubble.scale.setScalar(0.001);
    bubble.visible = false;
    const tint = uniform(1);
    const tintMat = fx.track(
      new THREE.MeshBasicNodeMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: THREE.BackSide,
        blending: THREE.MultiplyBlending,
        premultipliedAlpha: true,
        fog: false,
      }),
    );
    tintMat.colorNode = mix(vec3(1, 1, 1), color(TINT), tint);
    tintMat.opacityNode = float(1);
    const bubbleGeo = new THREE.SphereGeometry(1, 48, 32);
    const tintMesh = new THREE.Mesh(bubbleGeo, tintMat);
    tintMesh.renderOrder = 30;
    const rimH = rimMaterial(fx, goldHot, 3.2, 3.4);
    const rimMesh = new THREE.Mesh(bubbleGeo, rimH.material);
    rimMesh.renderOrder = 31;
    const wakeH = rimMaterial(fx, green, 1.8, 2.4);
    const wakeMesh = new THREE.Mesh(bubbleGeo, wakeH.material);
    wakeMesh.scale.setScalar(0.86);
    wakeMesh.renderOrder = 31;
    for (const m of [tintMesh, rimMesh, wakeMesh]) m.frustumCulled = false;
    bubble.add(tintMesh, wakeMesh, rimMesh);

    // ゴゴゴ — menace glyphs
    const goTex = makeGoTexture(fx, gold, green);
    interface Glyph {
      mesh: THREE.Mesh;
      op: FU;
      x: number;
      y: number;
      size: number;
      phase: number;
      pop: { v: number };
    }
    const glyphs: Glyph[] = [];
    const glyphSpots: [number, number, number][] = [
      [-1.72, 1.02, 0.58],
      [-1.95, 1.72, 0.5],
      [1.78, 1.28, 0.6],
      [2.02, 2.02, 0.46],
    ];
    for (const [gx, gy, size] of glyphSpots) {
      const op = uniform(0);
      const mat = fx.track(
        new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false }),
      );
      const px = texture(goTex);
      mat.colorNode = px.rgb.mul(1.6);
      mat.opacityNode = px.a.mul(op);
      const mesh = fx.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat));
      mesh.renderOrder = 29;
      mesh.frustumCulled = false;
      mesh.position.set(core.x + gx, gy, core.z + 0.25);
      mesh.rotation.set(-0.05, -gx * 0.08, 0);
      mesh.scale.setScalar(0.0001);
      glyphs.push({ mesh, op, x: core.x + gx, y: gy, size, phase: Math.random() * 10, pop: { v: 0 } });
    }

    // per-frame: core throb + glyph rumble, both driven by the (scaled) particle clock → they freeze too
    let acc = 0;
    fx.onUpdate((dt) => {
      acc += dt;
      const throb = 1 + Math.sin(acc * 21) * 0.07 + Math.sin(acc * 47) * 0.035;
      coreGroup.scale.setScalar(Math.max(0.0001, coreState.s * coreState.flare * throb));
      gyroA.rotation.x += dt * 6.5;
      gyroA.rotation.y += dt * 2.2;
      gyroB.rotation.y -= dt * 5.2;
      gyroB.rotation.z += dt * 1.7;
      for (let i = 0; i < glyphs.length; i++) {
        const g = glyphs[i]!;
        g.y += dt * 0.22;
        const j = 0.011;
        g.mesh.position.x = g.x + Math.sin(acc * 61 + g.phase) * j;
        g.mesh.position.y = g.y + Math.sin(acc * 53 + g.phase * 1.7) * j;
        g.mesh.scale.setScalar(Math.max(0.0001, g.size * g.pop.v * (1 + Math.sin(acc * 9 + g.phase) * 0.05)));
      }
    });

    /* ── 0.00 — menace gathers ── */
    tl.call(() => {
      voices.push(fx.sfx('mythic_charge', { volume: 0.42 }));
      fx.key({ color: gold, intensity: 1.0, angle: 0.17, duration: 0.4 });
      fx.pedestalGlow(gold, 2.4, 0.35);
      fx.ambience(0.12, 0.4);
      fx.light(core, { color: gold, intensity: 12, attack: 0.45, duration: 0.55, distance: 6 });
      fx.stream({
        rate: 170,
        duration: 0.5,
        count: 0,
        at: core,
        ring: { radius: [1.1, 2.0], axis: 'z' },
        velocity: { radial: [-3.6, -2.4], swirl: [0.7, 1.5] },
        life: [0.3, 0.42],
        size: [0.026, 0.055],
        color: [gold, goldHot, green],
        shape: 'spark',
        stretch: 0.08,
        intensity: 3.6,
      });
      fx.stream({
        rate: 40,
        duration: 0.5,
        count: 0,
        at: discTop,
        ring: { radius: [0.4, 0.85] },
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.6, 1.4] },
        life: [0.5, 0.8],
        size: [0.02, 0.05],
        color: [green, greenHot, gold],
        gravity: -1.2,
        shape: 'ember',
        intensity: 2.4,
      });
    }, [], 0);
    tl.to(coreState, { s: 1, duration: 0.45, ease: 'power2.out' }, 0.02);
    glyphs.forEach((g, i) => {
      const t = 0.06 + i * 0.09;
      tl.fromTo(g.pop, { v: 1.35 }, { v: 1, duration: 0.22, ease: 'power3.out', immediateRender: false }, t);
      tl.to(g.op, { value: 1, duration: 0.12, ease: 'power1.out' }, t);
    });
    // anticipation: the core sucks in before releasing the bubble
    tl.to(coreState, { flare: 0.62, duration: 0.08, ease: 'power2.in' }, 0.42);
    tl.call(() => {
      voices.push(fx.sfx('vfx_shadow', { volume: 0.95 })); // swells and cuts dead at the stop
    }, [], 0.42);

    /* ── 0.50 — the bubble swells and sweeps past the lens ── */
    tl.set(bubble, { visible: true }, T_BUBBLE);
    tl.fromTo(
      bubble.scale,
      { x: 0.05, y: 0.05, z: 0.05 },
      { x: 9.5, y: 9.5, z: 9.5, duration: 0.5, ease: 'power2.in', immediateRender: false },
      T_BUBBLE,
    );
    tl.to(coreState, { flare: 1.5, duration: 0.06, ease: 'power2.out' }, T_BUBBLE);
    tl.to(coreState, { flare: 1, duration: 0.3, ease: 'power2.inOut' }, T_BUBBLE + 0.06);
    tl.call(() => {
      fx.shockwave(core, { color: goldHot, radius: 2.6, duration: 0.45, facing: 'camera', intensity: 3, thickness: 0.05 });
      fx.fov(6);
      fx.shake(0.18);
      fx.haze(gold, 1.3, 1.4);
      fx.post('chroma', 0.006, 0.25);
      fx.key({ color: mixHex(gold, TINT, 0.5), intensity: 0.9, angle: 0.24, duration: 0.4 });
    }, [], T_BUBBLE);

    // debris thrown by the swell — it will hang mid-flight once time stops
    tl.call(() => {
      fx.burst({
        count: 110,
        at: core,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2.4, 6.2] },
        life: [0.75, 1.1],
        size: [0.04, 0.085],
        color: [gold, goldHot, '#FFF4E0'],
        drag: 2.2,
        gravity: 1.5,
        shape: 'spark',
        stretch: 0.3,
        hot: 0.7,
        intensity: 3.2,
      });
    }, [], 0.58);
    tl.call(() => {
      fx.burst({
        count: 26,
        at: discTop,
        spread: [0.6, 0.02, 0.6],
        velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1.6, 3.4] },
        life: [0.9, 1.2],
        size: [0.045, 0.1],
        color: ['#CFC7B8', '#8E877A', '#5C574F'],
        gravity: 6,
        drag: 0.6,
        shape: 'shard',
        spin: [-9, 9],
        blend: 'alpha',
        intensity: 0.95,
      });
    }, [], 0.66);
    tl.call(() => {
      // big soft motes near the lens: frozen bokeh that gives the stopped world depth
      fx.burst({
        count: 9,
        at: [core.x, core.y + 0.15, core.z + 3.0],
        spread: [2.1, 0.9, 0.55],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.03, 0.1] },
        life: [1.2, 1.5],
        size: [0.05, 0.11],
        endScale: 0.9,
        color: [goldHot, '#FFF1C8'],
        shape: 'dot',
        intensity: 0.55,
      });
      fx.burst({
        count: 110,
        at: core,
        spread: 2.3,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.45] },
        life: [0.9, 1.3],
        size: [0.01, 0.026],
        endScale: 0.8,
        color: [gold, goldHot, green],
        shape: 'dot',
        intensity: 2.6,
      });
    }, [], 0.7);

    // the lens is inside: one negative frame
    tl.call(() => fx.post('invert', 1, 0.025, 'none'), [], 0.86);
    tl.call(() => fx.post('invert', 0, 0.12, 'power2.out'), [], 0.91);

    /* ── 0.90 — STOP ── */
    tl.call(() => {
      for (const v of voices) v?.stop(0.02);
      voices.length = 0;
      fx.sfx(character.vfx.sfxKey || 'mythic_timestop', { volume: 1, pitchJitter: 0 }); // click … (click at +1.0 s)
      frozen = true;
      vfx.timeScale = 0;
      rig.breathing = 0;
      rig.parallax = 0;
      fx.shake(-1);
      fx.post('saturation', 0.55, 0.22);
      fx.post('exposure', 0.95, 0.2);
      fx.post('chroma', 0.0025, 0.2);
      fx.ambience(0.08, 0.15);
      fx.key({ color: '#A9B860', intensity: 0.55, angle: 0.26, duration: 0.2 });
      // the frozen core keeps its warm light on the knives, fading only at the very end
      fx.light(core, { color: goldHot, intensity: 7, duration: 1.0, ease: 'expo.in', distance: 5 });
      // only Dio moves: the lens drifts around the stopped scene
      const arc: CameraPose = { position: [core.x + 1.65, 1.86, core.z + 4.62], target: [core.x, 1.47, core.z], fov: 40 };
      void fx.cameraTo(arc, { duration: 1.0, ease: 'sine.inOut' });
    }, [], T_STOP);

    /* ── 0.98 — twelve knives, clockwise, one per hour ── */
    tl.call(() => fx.sfx('mythic_sword_draw', { volume: 0.3, rate: 1.2 }), [], T_KNIVES);
    knives.forEach((k, i) => {
      const t = T_KNIVES + i * 0.024;
      tl.fromTo(k.body.scale, { x: 0.001, y: 0.001, z: 0.001 }, { x: 1, y: 1, z: 1, duration: 0.09, ease: 'back.out(2)', immediateRender: false }, t);
      tl.fromTo(k.body.position, { x: R_TIP + 0.22 }, { x: R_TIP, duration: 0.14, ease: 'power3.out', immediateRender: false }, t);
      tl.fromTo(k.star.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 0.8, y: 0.8, z: 0.8, duration: 0.04, ease: 'power2.out', immediateRender: false }, t + 0.02);
      tl.to(k.star.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.1, ease: 'power2.in' }, t + 0.06);
    });
    tl.to(dialOp, { value: 1, duration: 0.12 }, 1.04);
    tl.to(dialSweep, { value: 1, duration: 0.34, ease: 'power2.out' }, 1.04);

    /* ── ticks: the second hand walks 12 · 1 · 2 ── */
    TICKS.forEach((t, i) => {
      tl.call(() => fx.sfx('stat_tick', { volume: 1.6, rate: 0.72, pitchJitter: 0 }), [], t);
      if (i === 0) tl.to(handH.opacity, { value: 1, duration: 0.03 }, t);
      tl.to(handPivot.rotation, { z: -i * (Math.PI / 6), duration: 0.08, ease: 'back.out(4)' }, t);
      const k = knives[i]!;
      tl.fromTo(k.star.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1.15, y: 1.15, z: 1.15, duration: 0.04, ease: 'power2.out', immediateRender: false }, t);
      tl.to(k.star.scale, { x: 0.0001, y: 0.0001, z: 0.0001, duration: 0.18, ease: 'power2.in' }, t + 0.05);
    });

    /* ── 1.90 — click: time resumes ── */
    tl.call(() => {
      fx.tween(vfx, {
        timeScale: 1,
        duration: 0.08,
        ease: 'power2.in',
        onComplete: () => {
          frozen = false;
        },
      });
      rig.breathing = 1;
      rig.parallax = 1;
      fx.sfx('card_whoosh', { volume: 0.85, rate: 1.1 });
      fx.post('exposure', 1.05, 0.12);
      void fx.cameraTo('mythic', { duration: 0.28, ease: 'expo.out' });
      fx.key({ color: gold, intensity: 1.6, angle: 0.24, duration: 0.12 });
    }, [], T_RESUME);
    tl.to(handPivot.rotation, { z: -3 * (Math.PI / 6), duration: 0.06, ease: 'back.out(4)' }, T_RESUME);
    tl.to(bubble.scale, { x: 0.001, y: 0.001, z: 0.001, duration: T_HIT - T_RESUME, ease: 'none' }, T_RESUME);
    tl.to(tint, { value: 0, duration: 0.06, ease: 'power1.out' }, T_RESUME);
    tl.call(() => fx.post('saturation', 1.2, 0.1), [], T_RESUME + 0.04);
    tl.set(bubble, { visible: false }, T_HIT);
    tl.to(dialOp, { value: 0, duration: 0.08 }, T_RESUME + 0.02);
    tl.to(handH.opacity, { value: 0, duration: 0.08 }, T_RESUME + 0.04);
    tl.fromTo(kit.sweepPos, { value: 0.4 }, { value: 2.9, duration: 0.12, ease: 'power1.in', immediateRender: false }, T_RESUME);
    tl.fromTo(kit.sweepI, { value: 3.2 }, { value: 0, duration: 0.12, ease: 'power1.in', immediateRender: false }, T_RESUME);
    knives.forEach((k) => {
      tl.to(k.body.position, { x: 0.04, duration: T_HIT - T_RESUME - 0.02, ease: 'power2.in' }, T_RESUME + 0.02);
    });
    glyphs.forEach((g) => {
      tl.to(g.pop, { v: 1.6, duration: 0.16, ease: 'power2.out' }, T_RESUME);
      tl.to(g.op, { value: 0, duration: 0.1, ease: 'power2.out' }, T_RESUME);
    });
    tl.to(coreState, { flare: 1.6, duration: T_HIT - T_RESUME, ease: 'power2.in' }, T_RESUME);

    /* ── 2.02 — THUNK ── */
    tl.call(() => {
      fx.sfx('clash_hit', { volume: 1 });
      fx.sfx('mythic_glass', { volume: 0.4, rate: 1.3 });
      coreState.s = 0;
      fx.flash(goldHot, 0.16, 0.12);
      fx.hitStop(0.07, 0.05);
      fx.shake(0.5);
      fx.fov(7);
      fx.light(core, { color: gold, intensity: 30, duration: 0.55, distance: 8 });
      fx.light(discTop, { color: green, intensity: 14, duration: 0.5 });
      fx.shockwave(core, { color: goldHot, radius: 3.4, duration: 0.5, facing: 'camera', intensity: 3.4, thickness: 0.06 });
      fx.shockwave(discTop, { color: green, radius: 3, duration: 0.6, facing: 'y', intensity: 3 });
      fx.pedestalKick(10, 1.0);
      fx.pedestalGlow(gold, 3, 0.1);
      fx.ambience(0.42, 0.25);
      fx.post('chroma', 0, 0.3);
      fx.burst({
        count: 80,
        at: core,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [3, 7.5] },
        life: [0.25, 0.55],
        size: [0.03, 0.065],
        color: [gold, goldHot, '#FFF4E0'],
        gravity: 5,
        drag: 2.4,
        shape: 'spark',
        stretch: 0.07,
        hot: 1,
        intensity: 3.4,
      });
      fx.burst({
        count: 36,
        at: core,
        spread: 0.15,
        velocity: { dir: [0, 0.4, 1], cone: 1.4, speed: [1.5, 4] },
        life: [0.45, 0.75],
        size: [0.03, 0.06],
        color: ['#E4EBF2', '#9AA3AE', '#C99E33'],
        gravity: 8,
        drag: 1,
        shape: 'shard',
        spin: [-14, 14],
        blend: 'alpha',
        intensity: 1,
      });
      fx.burst({
        count: 30,
        at: discTop,
        ring: { radius: [0.5, 1.0] },
        velocity: { dir: [0, 1, 0], cone: 0.4, speed: [1.2, 2.6] },
        life: [0.4, 0.7],
        size: [0.02, 0.045],
        color: [green, greenHot],
        gravity: -0.6,
        shape: 'ember',
        intensity: 2.6,
      });
      ctx.tableSlabs.forEach((s, i) => fx.jolt(s.group, { height: 0.07, tilt: 0.05, duration: 0.45, delay: 0.03 + (i % 4) * 0.02 }));
    }, [], T_HIT);

    // the knives ricochet off each other and tumble away
    knives.forEach((k) => {
      const dur = 0.42 + Math.random() * 0.1;
      tl.to(k.body.position, { x: 2.5 + Math.random() * 0.9, z: 0.25 + Math.random() * 0.45, duration: dur, ease: 'power2.out' }, T_HIT);
      tl.to(
        k.spin.rotation,
        { z: (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 5), y: (Math.random() - 0.5) * 3, duration: dur, ease: 'power1.out' },
        T_HIT,
      );
      tl.to(k.body.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.16, ease: 'power2.in' }, T_HIT + dur - 0.16);
    });

    // the slab bursts out of the impact
    reveal(ctx, tl, T_HIT);
    enterFrom(ctx, tl, T_HIT, { scale: 0.5, rot: [0, 0, -0.22], duration: 0.42, ease: 'back.out(2.2)' });
    rattle(ctx, tl, T_HIT + 0.04, 0.022, 0.2, 6);
    tl.call(() => {
      slab.sweep(0.5, 2);
      slab.pulse(3.2, 0.6);
    }, [], T_HIT + 0.12);
    tl.call(() => {
      fx.post('saturation', 1.08, 0.3);
      fx.post('exposure', 1, 0.3);
      fx.key({ color: mixHex(gold, '#FFE9CF', 0.5), intensity: 0.9, angle: 0.3, duration: 0.35 });
    }, [], T_HIT + 0.2);

    // the last tick: the slab clicks into place
    tl.call(() => fx.sfx('stat_tick', { volume: 1.3, rate: 0.9, pitchJitter: 0 }), [], 2.5);
    settle(ctx, tl, 2.38, 0.18);
  },
};

export default zaWarudo;
