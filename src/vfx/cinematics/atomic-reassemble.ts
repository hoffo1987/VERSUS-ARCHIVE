import * as THREE from 'three/webgpu';
import {
  float,
  vec2,
  vec4,
  uv,
  uniform,
  color,
  abs,
  atan,
  cos,
  sin,
  cross,
  dot,
  fract,
  length,
  min,
  mix,
  smoothstep,
  step,
  time,
  instancedBufferAttribute,
  modelViewMatrix,
  normalView,
  positionViewDirection,
} from 'three/tsl';
import { SLAB } from '../../engine/layout';
import type { CameraPose } from '../../engine/CameraRig';
import type { FxScope } from '../VFXManager';
import type { CinematicDef } from '../types';
import { reveal, enterFrom, settle, mixHex } from '../choreo';

/**
 * RICOMPOSIZIONE ATOMICA — Dr. Manhattan. 2.70 s timeline (+0.45 s director prelude, +~0.1 s hit-stop).
 * Cold, serene, mathematical: nothing is hit, everything is *placed*.
 *
 *  0.00  BEAT 1 — the vault goes almost black. One blue-white point of light (the nucleus) breathes at
 *        the slab's centre; a twinkle, a few motes drift into it. The charge hum starts building.
 *  0.30  BEAT 2 — three electrons are born on the nucleus' rim and DRAW their own orbits like compass
 *        pens: three ellipses inclined at 60° to each other (the atom symbol, in real 3D), with ribbon
 *        trails and a sparkle wake. The camera arcs slowly around the atom to reveal its depth.
 *  0.55  Five brushed-brass watch wheels (Jon Osterman was a watchmaker) float in the dark around the
 *        atom. They are ONE movement: every wheel snaps forward on the same escapement beat, 6 beats/s
 *        (21 600 A/h, a real watch cadence), and each beat is a soft audible tick… tock — time made
 *        visible and audible under the hum.
 *  0.70  A swarm of ~780 GPU motes fills the orbits; the orbits accelerate, tighten and precess, the
 *        three companion electrons join, the gears are pulled toward the nucleus.
 *  1.50  Slivers of Mars glass (his crystal palace: clear, ice-blue, a ruddy Martian glint here and
 *        there) converge from the dark with the spark ring — the material he will build with.
 *  1.54  A held breath: hit-stop — the implosion sparks and glass hang in the air.
 *  1.56  BEAT 3 — collapse. Orbits shrink to zero, electrons spiral in with their trails, the motes and
 *        the gears converge; meanwhile a blueprint of the slab is traced in light, edge by edge.
 *  1.80  The slab materialises inside its blueprint (scale-up from 0.2 behind a glowing ghost), with a
 *        calm cold flash, a thin camera-facing ring, a ground ring on the pedestal and a slow exhale of
 *        motes. The camera eases back to a symmetric, frontal frame.
 *  1.84  A lone straggler atom drifts lazily at the lower right…
 *  1.90  …while the hydrogen symbol is drawn by compass around the slab: centre dot, then two concentric
 *        rings — but its electron is missing. The straggler notices, hesitates, then ZIPS into the empty
 *        slot on the outer ring (2.24) — click. Ogni atomo al suo posto.
 *  2.28  He chose that symbol himself and etched it on his own forehead: the glyph contracts onto the
 *        slab's brow (the name plaque), lands with the watch's last tick and sinks in with one glint.
 *  2.38  The slab settles at rest; the final 0.3 s hold it crisp, clean and readable.
 */

const BLUE_FALLBACK = '#3FA9F5';
const ICE_FALLBACK = '#E6F6FF';
const DEEP = '#1E63C8';
const WHITE_HOT = '#F6FBFF';
const BRASS = '#A68B5B';
/** Ruddy glint of Martian light caught in the glass of the palace — a rare fleck, never a theme. */
const MARS = '#E89A7C';

const TAU = Math.PI * 2;
/** Orbit plane tilt out of the view plane (≈ 68°) → projected ellipse ratio ≈ 0.38. */
const TILT = 1.18;
const MOTES_PER_ORBIT = 260;
const R_START = 1.62;
const R_MID = 1.16;
/** Escapement beats per second: 6 = 21 600 alternations/h, the cadence of a classic mechanical watch. */
const TICK_RATE = 6;
/** Timeline time of beat 0 (the wheels tick in unison on every integer beat after it). */
const BEAT_T0 = 0.45;
const BEATS = 8;
/** Brow of the slab (the name plaque, slab-local y), where the glyph is etched at the end. */
const BROW_Y = 0.6;
const BROW_SCALE = 0.12;

/** Hydrogen symbol (camera-facing plane, world units). */
const SYM_SIZE = 3.2;
const SYM_R1 = 1.06;
const SYM_R2 = 1.3;
/** Electron slot on the outer ring, clockwise from 12 o'clock (fraction of a turn). */
const SYM_SLOT = 0.125;
const SLOT_LOCAL = new THREE.Vector3(Math.sin(SYM_SLOT * TAU) * SYM_R2, Math.cos(SYM_SLOT * TAU) * SYM_R2, 0);

const CAM_NUCLEUS: CameraPose = { position: [-0.55, 1.62, 4.1], target: [0, 1.45, -0.55], fov: 44 };
const CAM_ORBIT: CameraPose = { position: [0.85, 1.95, 3.75], target: [0, 1.45, -0.55], fov: 41 };
const CAM_END: CameraPose = { position: [0, 1.85, 4.6], target: [0, 1.44, -0.55], fov: 42 };

interface OrbitAxes {
  u: THREE.Vector3;
  v: THREE.Vector3;
  n: THREE.Vector3;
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

/** Watch wheel: toothed rim, hub hole and four crossing windows, extruded with a soft bevel. */
function gearGeometry(r: number, teeth: number, depth: number): THREE.ExtrudeGeometry {
  const s = new THREE.Shape();
  const ri = r * 0.84;
  const step0 = TAU / teeth;
  for (let i = 0; i < teeth; i++) {
    const a0 = i * step0;
    const pts: [number, number][] = [
      [a0, ri],
      [a0 + step0 * 0.16, r],
      [a0 + step0 * 0.5, r],
      [a0 + step0 * 0.66, ri],
    ];
    for (let j = 0; j < pts.length; j++) {
      const [a, rad] = pts[j]!;
      const x = Math.cos(a) * rad;
      const y = Math.sin(a) * rad;
      if (i === 0 && j === 0) s.moveTo(x, y);
      else s.lineTo(x, y);
    }
  }
  s.closePath();
  const hub = new THREE.Path();
  hub.absarc(0, 0, r * 0.13, 0, TAU, true);
  s.holes.push(hub);
  const rIn = r * 0.27;
  const rOut = r * 0.7;
  for (let k = 0; k < 4; k++) {
    const b0 = (k / 4) * TAU + 0.2;
    const b1 = ((k + 1) / 4) * TAU - 0.2;
    const w = new THREE.Path();
    w.absarc(0, 0, rOut, b0, b1, false);
    w.lineTo(Math.cos(b1) * rIn, Math.sin(b1) * rIn);
    w.absarc(0, 0, rIn, b1, b0, true);
    w.closePath();
    s.holes.push(w);
  }
  const geo = new THREE.ExtrudeGeometry(s, {
    depth,
    bevelEnabled: true,
    bevelThickness: depth * 0.3,
    bevelSize: r * 0.025,
    bevelSegments: 1,
    curveSegments: 10,
  });
  geo.translate(0, 0, -depth / 2);
  return geo;
}

/**
 * GPU electron swarm: every mote rides one of the three orbits analytically (TSL), so the whole
 * cloud spins, tightens and collapses from a handful of uniforms. Streaks align with the velocity.
 */
function makeSwarm(fx: FxScope, axes: readonly OrbitAxes[], palette: readonly string[]) {
  const n = axes.length * MOTES_PER_ORBIT;
  const A = new Float32Array(n * 4); // U.xyz, theta0
  const B = new Float32Array(n * 4); // V.xyz, speed multiplier
  const Cc = new Float32Array(n * 4); // rgb, size
  const D = new Float32Array(n * 4); // radial jitter, normal jitter, seed, isStar
  const c = new THREE.Color();
  const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
  for (let k = 0; k < axes.length; k++) {
    const ax = axes[k]!;
    for (let j = 0; j < MOTES_PER_ORBIT; j++) {
      const o = (k * MOTES_PER_ORBIT + j) * 4;
      A[o] = ax.u.x;
      A[o + 1] = ax.u.y;
      A[o + 2] = ax.u.z;
      A[o + 3] = Math.random() * TAU;
      B[o] = ax.v.x;
      B[o + 1] = ax.v.y;
      B[o + 2] = ax.v.z;
      B[o + 3] = 0.9 + Math.random() * 0.2;
      c.set(palette[(Math.random() * palette.length) | 0]!);
      Cc[o] = c.r;
      Cc[o + 1] = c.g;
      Cc[o + 2] = c.b;
      Cc[o + 3] = 0.011 + Math.random() * Math.random() * 0.03;
      D[o] = gauss() * 0.075;
      D[o + 1] = gauss() * 0.06;
      D[o + 2] = Math.random();
      D[o + 3] = Math.random() < 0.07 ? 1 : 0;
    }
  }
  const mk = (arr: Float32Array) => instancedBufferAttribute<'vec4'>(new THREE.InstancedBufferAttribute(arr, 4), 'vec4');
  const a = mk(A);
  const b = mk(B);
  const cc = mk(Cc);
  const d = mk(D);
  const uR = uniform(R_START);
  const uPhase = uniform(0);
  const uOmega = uniform(0);
  const uAmount = uniform(0);
  const uInt = uniform(2.3);

  const U = a.xyz;
  const V = b.xyz;
  const N = cross(U, V);
  const th = a.w.add(uPhase.mul(b.w));
  const ct = cos(th);
  const st = sin(th);
  const rad = uR.mul(d.x.add(1.0));
  const pos = U.mul(ct).add(V.mul(st)).mul(rad).add(N.mul(d.y.mul(uR)));
  const vel = V.mul(ct).sub(U.mul(st)).mul(rad.mul(uOmega).mul(b.w));
  const vView = modelViewMatrix.mul(vec4(vel, 0.0)).xy;
  const speed = length(vView);
  const isStar = d.w;
  const size = cc.w;
  const stretch = min(speed.mul(0.055), float(3.2)).add(1.0);

  const mat = fx.track(
    new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending }),
  );
  mat.positionNode = pos;
  mat.rotationNode = mix(atan(vView.y, vView.x), time.mul(2.0).add(d.z.mul(6.28)), isStar);
  mat.scaleNode = vec2(size.mul(mix(stretch, float(3.4), isStar)), size.mul(mix(float(1.0), float(3.4), isStar)));
  const q = uv().sub(0.5);
  const dl = length(q);
  const dotM = smoothstep(0.5, 0.0, dl).pow(1.6);
  const starM = smoothstep(0.06, 0.0, min(abs(q.x), abs(q.y)))
    .mul(smoothstep(0.5, 0.0, dl))
    .add(smoothstep(0.14, 0.0, dl))
    .min(1.0);
  const twinkle = sin(time.mul(9.0).add(d.z.mul(40.0))).mul(0.3).add(0.8);
  mat.colorNode = cc.xyz.mul(uInt);
  mat.opacityNode = mix(dotM, starM, isStar).mul(twinkle).mul(uAmount);
  const sprite = new THREE.Sprite(mat);
  // Sprites share one global quad: use a private copy so fx.add/remove can dispose it safely.
  sprite.geometry = fx.track(sprite.geometry.clone());
  sprite.count = n;
  sprite.frustumCulled = false;
  sprite.renderOrder = 22;
  return { sprite, uR, uPhase, uOmega, uAmount, uInt };
}

/** The hydrogen glyph: centre dot, two concentric rings drawn by compass, one electron slot. */
function makeSymbol(fx: FxScope, blue: string, ice: string) {
  const uP1 = uniform(0);
  const uP2 = uniform(0);
  const uDot = uniform(0.0001);
  const uDotA = uniform(1);
  const uE = uniform(0);
  const uA = uniform(0);
  const uInt = uniform(2.6);
  const mat = additiveMat(fx);
  const p = uv().sub(0.5).mul(SYM_SIZE);
  const r = length(p);
  const an = fract(float(0.25).sub(atan(p.y, p.x).div(TAU)));
  const ring = (R: number, w: number, prog: THREE.UniformNode<'float', number>) => {
    const dr = abs(r.sub(R));
    const drawn = step(an, prog);
    const line = smoothstep(w, 0.0, dr).add(smoothstep(w * 7, 0.0, dr).mul(0.16));
    const head = smoothstep(0.035, 0.0, prog.sub(an)).mul(step(prog, 0.999)).mul(smoothstep(w * 3, 0.0, dr));
    return { line: line.mul(drawn), head: head.mul(drawn) };
  };
  const r1 = ring(SYM_R1, 0.011, uP1);
  const r2 = ring(SYM_R2, 0.015, uP2);
  const dotM = smoothstep(uDot, uDot.mul(0.5), r).add(smoothstep(uDot.mul(3.0), 0.0, r).mul(0.25)).mul(uDotA);
  const eDist = length(p.sub(vec2(SLOT_LOCAL.x, SLOT_LOCAL.y)));
  const eM = smoothstep(0.062, 0.035, eDist).add(smoothstep(0.2, 0.0, eDist).mul(0.3)).mul(uE);
  const hot = r1.head.add(r2.head).add(dotM).add(eM).min(1.0);
  mat.colorNode = mix(color(blue), color(ice), hot).mul(uInt);
  mat.opacityNode = r1.line.add(r2.line).add(hot).mul(uA).min(1.0);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SYM_SIZE, SYM_SIZE), mat);
  mesh.renderOrder = 25;
  mesh.frustumCulled = false;
  return { mesh, uP1, uP2, uDot, uDotA, uE, uA, uInt };
}

const atomicReassemble: CinematicDef = {
  id: 'atomic-reassemble',
  title: 'RICOMPOSIZIONE ATOMICA',
  subtitle: 'Dr. Manhattan — ogni atomo al suo posto',
  owner: 'dr-manhattan',
  fn: (ctx, tl) => {
    const { fx, slab, rest, character, colors } = ctx;
    const BLUE = colors.primaryHex || BLUE_FALLBACK;
    const ICE = colors.secondaryHex || ICE_FALLBACK;
    const C = rest.position.clone();
    const lightHi = C.clone().add(new THREE.Vector3(0, 0.45, 0.7));
    /** The slab's brow (name plaque) at rest, just proud of the glass: where the glyph is etched. */
    const BROW = new THREE.Vector3(0, BROW_Y, SLAB.D / 2 + 0.07).applyEuler(rest.rotation).add(C);

    /* ── orbit frames: major axes at 0° / 60° / 120°, planes tilted out of view ─────────── */
    const axes: OrbitAxes[] = [0, 1, 2].map((k) => {
      const phi = (k * Math.PI) / 3;
      const u = new THREE.Vector3(Math.cos(phi), Math.sin(phi), 0);
      const v = new THREE.Vector3(-Math.sin(phi), Math.cos(phi), 0).multiplyScalar(Math.cos(TILT)).add(new THREE.Vector3(0, 0, Math.sin(TILT)));
      const n = new THREE.Vector3().crossVectors(u, v);
      return { u, v, n };
    });

    /* ── the atom (everything rides one precessing root) ─────────────────────────────── */
    const atom = new THREE.Group();
    atom.name = 'manhattan-atom';
    atom.position.copy(C);
    atom.rotation.y = 0.1;
    fx.add(atom); // added now (invisible) so every pipeline compiles during the prelude

    const swarm = makeSwarm(fx, axes, [BLUE, BLUE, ICE, DEEP, WHITE_HOT]);
    atom.add(swarm.sprite);

    // orbit lines: thin tori whose arc is revealed behind each pen
    const torusGeo = new THREE.TorusGeometry(1, 0.0062, 6, 200);
    const uOrbAlpha = uniform(0);
    const orbitDraw = axes.map(() => uniform(0));
    const tori = axes.map((ax, k) => {
      const m = additiveMat(fx);
      const ux = uv().x;
      const uD = orbitDraw[k]!;
      const drawn = step(ux, uD);
      const head = smoothstep(0.06, 0.0, uD.sub(ux)).mul(drawn);
      m.colorNode = mix(color(BLUE).mul(2.2), color(ICE).mul(4.0), head);
      m.opacityNode = drawn.mul(uOrbAlpha.add(head.mul(0.9))).min(1.0);
      const mesh = new THREE.Mesh(torusGeo, m);
      mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(ax.u, ax.v, ax.n));
      mesh.scale.setScalar(R_START);
      mesh.renderOrder = 21;
      mesh.frustumCulled = false;
      atom.add(mesh);
      return mesh;
    });

    // electrons: white-hot core + blue fresnel shell (3 pens + 3 companions at θ+π)
    const eGeo = new THREE.SphereGeometry(1, 16, 12);
    const eCore = fx.glowMaterial({ color: WHITE_HOT, intensity: 4.2 });
    const eShell = fx.glowMaterial({ color: BLUE, intensity: 2.6, fresnelPower: 1.4, opacity: 0.9 });
    const makeElectron = (core: number, shell: number) => {
      const g = new THREE.Group();
      const a = new THREE.Mesh(eGeo, eCore.material);
      a.scale.setScalar(core);
      a.renderOrder = 24;
      const b = new THREE.Mesh(eGeo, eShell.material);
      b.scale.setScalar(shell);
      b.renderOrder = 24;
      g.add(a, b);
      g.scale.setScalar(0.0001);
      return g;
    };
    const electrons = [0, 1, 2, 3, 4, 5].map((i) => {
      const e = makeElectron(i < 3 ? 0.034 : 0.026, i < 3 ? 0.075 : 0.058);
      atom.add(e);
      return e;
    });
    const eOn = [false, false, false, false, false, false];
    const trails: ((fade?: number) => void)[] = [];

    /* ── nucleus: a breathing point of blue-white light ──────────────────────────────── */
    const nucleus = new THREE.Group();
    nucleus.position.copy(C);
    fx.add(nucleus);
    const nCore = new THREE.Mesh(eGeo, fx.glowMaterial({ color: WHITE_HOT, intensity: 6 }).material);
    nCore.renderOrder = 24;
    const haloMat = additiveMat(fx);
    const uHalo = uniform(1.4);
    const hr = length(uv().sub(0.5)).mul(2.0);
    haloMat.colorNode = mix(color(BLUE), color(ICE), smoothstep(0.35, 0.0, hr)).mul(uHalo);
    haloMat.opacityNode = smoothstep(1.0, 0.0, hr).pow(2.4);
    const halo = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), haloMat);
    halo.renderOrder = 19;
    nucleus.add(nCore, halo);
    const nuc = { core: 0.0001, halo: 0.0001 };
    nCore.scale.setScalar(0.0001);
    halo.scale.setScalar(0.0001);

    /* ── watch wheels (brushed brass, blue rim light) ─────────────────────────────────── */
    const gearRoot = new THREE.Group();
    gearRoot.position.copy(C);
    fx.add(gearRoot);
    const uGearRim = uniform(1.3);
    const gearMat = fx.track(new THREE.MeshStandardNodeMaterial({ color: BRASS, metalness: 1, roughness: 0.3 }));
    gearMat.emissiveNode = color(BLUE).mul(float(1).sub(abs(dot(normalView, positionViewDirection))).pow(2.0).mul(uGearRim));
    const GEARS = [
      { p: [-2.25, 0.66, -0.5], r: 0.27, teeth: 20, dir: 1, rot: [0.5, 0.55, 0] },
      { p: [-1.82, -0.42, 0.08], r: 0.15, teeth: 12, dir: -1, rot: [-0.35, 0.7, 0.2] },
      { p: [2.12, 0.8, -0.35], r: 0.21, teeth: 16, dir: -1, rot: [0.45, -0.6, 0] },
      { p: [2.36, -0.36, -0.7], r: 0.12, teeth: 10, dir: 1, rot: [-0.5, -0.4, 0.3] },
      { p: [1.6, -0.98, 0.32], r: 0.09, teeth: 9, dir: -1, rot: [0.7, -0.3, 0] },
    ] as const;
    const gears = GEARS.map((g, i) => {
      const pivot = new THREE.Group();
      pivot.position.set(g.p[0], g.p[1], g.p[2]);
      pivot.rotation.set(g.rot[0], g.rot[1], g.rot[2]);
      pivot.scale.setScalar(0.0001);
      const mesh = new THREE.Mesh(gearGeometry(g.r, g.teeth, Math.max(0.022, g.r * 0.12)), gearMat);
      mesh.renderOrder = 5;
      pivot.add(mesh);
      gearRoot.add(pivot);
      return { pivot, mesh, teeth: g.teeth, dir: g.dir, phase: i * 0.37, angle: 0, home: new THREE.Vector3(g.p[0], g.p[1], g.p[2]) };
    });
    const gst = { spin: 0, beat: 0 };

    /* ── slab blueprint: front + back outline traced in light, edge by edge ─────────── */
    const bp = new THREE.Group();
    bp.position.copy(C);
    bp.rotation.copy(rest.rotation);
    fx.add(bp);
    const bpGlow = fx.glowMaterial({ color: ICE, intensity: 3.2, opacity: 0 });
    const TH = 0.013;
    const edgeGeo = new THREE.BoxGeometry(1, TH, TH);
    edgeGeo.translate(0.5, 0, 0);
    const W2 = SLAB.W / 2 + 0.014;
    const H2 = SLAB.H / 2 + 0.014;
    const Z2 = SLAB.D / 2 + 0.012;
    const corners: [number, number][] = [
      [-W2, -H2],
      [W2, -H2],
      [W2, H2],
      [-W2, H2],
    ];
    const edges: { mesh: THREE.Mesh; len: number; order: number }[] = [];
    for (const z of [Z2, -Z2]) {
      for (let i = 0; i < 4; i++) {
        const back = z < 0;
        const a = corners[back ? (4 - i) % 4 : i]!;
        const b = corners[back ? (3 - i + 4) % 4 : (i + 1) % 4]!;
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const mesh = new THREE.Mesh(edgeGeo, bpGlow.material);
        mesh.position.set(a[0], a[1], z);
        mesh.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]);
        mesh.scale.set(0.0001, 1, 1);
        mesh.renderOrder = 25;
        bp.add(mesh);
        edges.push({ mesh, len, order: i });
      }
    }
    for (const [x, y] of corners) {
      const mesh = new THREE.Mesh(edgeGeo, bpGlow.material);
      mesh.position.set(x, y, -Z2);
      mesh.rotation.y = -Math.PI / 2;
      mesh.scale.set(0.0001, 1, 1);
      mesh.renderOrder = 25;
      bp.add(mesh);
      edges.push({ mesh, len: Z2 * 2, order: 4 });
    }
    bp.updateMatrixWorld(true);
    const cornerWorld = corners.map(([x, y]) => bp.localToWorld(new THREE.Vector3(x, y, Z2)));

    /* ── hydrogen symbol + the straggler atom ─────────────────────────────────────────── */
    const sym = makeSymbol(fx, BLUE, ICE);
    sym.mesh.position.copy(C).add(new THREE.Vector3(0, 0, 0.3));
    fx.add(sym.mesh);
    const strag = makeElectron(0.04, 0.09);
    const S0 = C.clone().add(new THREE.Vector3(2.0, -0.66, 0.36));
    const D0 = C.clone().add(new THREE.Vector3(1.66, -0.42, 0.4));
    const K0 = C.clone().add(new THREE.Vector3(1.95, 0.5, 0.42));
    strag.position.copy(S0);
    fx.add(strag);
    const sg = { u: 0, z: 0, on: false };
    let stopStrag: ((fade?: number) => void) | null = null;

    /* ── per-frame driver (allocation-free) ───────────────────────────────────────────── */
    const st = { R: R_START, omega: 0, prec: 0.32 };
    const phases = [0, 0, 0];
    const penOn = [false, false, false];
    let motePhase = 0;
    let clock = 0;
    const vA = new THREE.Vector3();
    const vSlot = new THREE.Vector3();
    const place = (obj: THREE.Object3D, ax: OrbitAxes, th: number, R: number) => {
      const c = Math.cos(th) * R;
      const s = Math.sin(th) * R;
      obj.position.set(ax.u.x * c + ax.v.x * s, ax.u.y * c + ax.v.y * s, ax.u.z * c + ax.v.z * s);
    };
    fx.onUpdate((dt) => {
      clock += dt;
      const camQ = fx.camera.quaternion;
      // atom
      atom.rotation.z += dt * st.prec;
      motePhase += dt * st.omega;
      swarm.uPhase.value = motePhase;
      swarm.uOmega.value = st.omega;
      swarm.uR.value = st.R;
      const R = Math.max(st.R, 0.0001);
      for (let k = 0; k < 3; k++) {
        if (penOn[k]) phases[k] = phases[k]! + dt * st.omega;
        const th = phases[k]!;
        orbitDraw[k]!.value = th >= TAU ? 1.2 : th / TAU;
        tori[k]!.scale.setScalar(R);
        place(electrons[k]!, axes[k]!, th, R);
        place(electrons[k + 3]!, axes[k]!, th + Math.PI, R);
      }
      // nucleus breathes (core and halo in counter-phase)
      const breath = Math.sin(clock * 7.2) * 0.12;
      nCore.scale.setScalar(nuc.core * (1 + breath));
      halo.scale.setScalar(nuc.halo * (1 - breath * 0.6));
      halo.quaternion.copy(camQ);
      // watch wheels: one movement — every wheel snaps on the same timeline-driven escapement beat
      const kk = Math.floor(gst.beat);
      const f = gst.beat - kk;
      const e = f < 0.3 ? 1 - Math.pow(1 - f / 0.3, 3) : 1;
      for (let i = 0; i < gears.length; i++) {
        const g = gears[i]!;
        g.angle += g.dir * gst.spin * dt;
        g.mesh.rotation.z = g.dir * (TAU / g.teeth) * (kk + e) + g.angle;
        g.mesh.position.y = Math.sin(clock * 1.4 + g.phase * 3) * 0.03;
      }
      // hydrogen symbol faces the lens; the straggler drifts, then zips into its slot
      sym.mesh.quaternion.copy(camQ);
      if (sg.on) {
        vA.lerpVectors(S0, D0, sg.u);
        vA.y += Math.sin(clock * 5.2) * 0.022;
        if (sg.z > 0) {
          sym.mesh.updateWorldMatrix(true, false);
          vSlot.copy(SLOT_LOCAL).applyMatrix4(sym.mesh.matrixWorld);
          const z = sg.z;
          const iz = 1 - z;
          strag.position.set(
            iz * iz * vA.x + 2 * iz * z * K0.x + z * z * vSlot.x,
            iz * iz * vA.y + 2 * iz * z * K0.y + z * z * vSlot.y,
            iz * iz * vA.z + 2 * iz * z * K0.z + z * z * vSlot.z,
          );
        } else strag.position.copy(vA);
      }
    });

    const wp = new THREE.Vector3();
    const wake = () => {
      for (let i = 0; i < electrons.length; i++) {
        if (!eOn[i]) continue;
        electrons[i]!.getWorldPosition(wp);
        fx.burst({
          count: i < 3 ? 3 : 2,
          at: wp,
          spread: 0.025,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.04, 0.22] },
          life: [0.3, 0.65],
          size: [0.012, 0.028],
          endScale: 0.2,
          color: [BLUE, ICE, WHITE_HOT],
          drag: 2,
          shape: 'dot',
          intensity: [2.2, 3.2],
        });
      }
    };

    /* ═════ BEAT 1 — darkness, one point of light ═════════════════════════════════════ */
    tl.call(() => {
      fx.ambience(0.05, 0.45);
      fx.post('exposure', 0.8, 0.45);
      fx.post('saturation', 0.9, 0.45);
      fx.key({ color: mixHex(BLUE, ICE, 0.3), intensity: 0.14, angle: 0.16, duration: 0.45 });
      fx.pedestalGlow(DEEP, 0.7, 0.4);
      void fx.cameraTo(CAM_NUCLEUS, { duration: 0.85, ease: 'power2.inOut' });
      fx.light(lightHi, { color: BLUE, intensity: 3.2, attack: 0.4, duration: 1.45, ease: 'power1.in', distance: 6 });
    }, [], 0);
    tl.to(nuc, { core: 0.05, halo: 0.95, duration: 0.32, ease: 'power2.out' }, 0);
    tl.call(() => fx.sfx(character.vfx.sfxKey || 'mythic_charge', { volume: 1 }), [], 0.05);
    tl.call(() => {
      fx.burst({ count: 1, at: C.clone().setZ(C.z + 0.06), life: 0.55, size: 0.5, endScale: 0.15, color: ICE, shape: 'star', spin: 1.2, intensity: 3.5 });
      fx.burst({
        count: 32,
        at: C,
        ring: { radius: [0.7, 1.25], axis: 'z' },
        velocity: { radial: [-2.6, -1.8] },
        life: [0.32, 0.48],
        size: [0.01, 0.022],
        color: [BLUE, ICE],
        shape: 'spark',
        stretch: 0.04,
        intensity: 2.6,
      });
    }, [], 0.07);

    /* ═════ BEAT 2 — the pens draw the atom ═══════════════════════════════════════════ */
    tl.to(uOrbAlpha, { value: 0.3, duration: 0.2 }, 0.28);
    tl.set(st, { omega: 8.5 }, 0.29);
    tl.to(st, { omega: 17, duration: 1.25, ease: 'power1.in' }, 0.3);
    tl.to(st, { R: R_MID, duration: 1.24, ease: 'sine.inOut' }, 0.3);
    const PEN_T = [0.3, 0.37, 0.44];
    PEN_T.forEach((t0, k) => {
      tl.fromTo(electrons[k]!.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'back.out(2.4)', immediateRender: false }, t0);
      tl.call(() => {
        penOn[k] = true;
        eOn[k] = true;
        trails.push(fx.trail(electrons[k]!, { color: BLUE, width: 0.034, length: 16, intensity: 2.8 }));
        electrons[k]!.getWorldPosition(wp);
        fx.burst({
          count: 10,
          at: wp,
          spread: 0.02,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.4, 1.4] },
          life: [0.2, 0.4],
          size: [0.012, 0.025],
          color: [ICE, WHITE_HOT],
          drag: 3,
          shape: 'spark',
          stretch: 0.04,
          intensity: 3,
        });
      }, [], t0);
    });
    const COMP_T = [0.98, 1.04, 1.1];
    COMP_T.forEach((t0, k) => {
      tl.fromTo(electrons[k + 3]!.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(2.4)', immediateRender: false }, t0);
      tl.call(() => {
        eOn[k + 3] = true;
        trails.push(fx.trail(electrons[k + 3]!, { color: BLUE, width: 0.026, length: 12, intensity: 2.4 }));
      }, [], t0);
    });
    for (let t = 0.34; t < 1.74; t += 0.04) tl.call(wake, [], t);

    // the swarm fills the drawn orbits
    tl.to(swarm.uAmount, { value: 1, duration: 0.45, ease: 'power1.out' }, 0.7);
    tl.call(() => void fx.cameraTo(CAM_ORBIT, { duration: 0.95, ease: 'sine.inOut' }), [], 0.8);

    // watch wheels drift in and tick
    gears.forEach((g, i) => {
      const t0 = 0.55 + i * 0.06;
      tl.fromTo(g.pivot.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.42, ease: 'back.out(1.5)', immediateRender: false }, t0);
      tl.fromTo(
        g.pivot.position,
        { x: g.home.x * 1.22, y: g.home.y * 1.22, z: g.home.z },
        { x: g.home.x, y: g.home.y, z: g.home.z, duration: 0.85, ease: 'sine.out', immediateRender: false },
        t0,
      );
    });
    // the escapement: a linear beat clock shared by the wheels and the ear (tick… tock, never a jitter)
    tl.fromTo(gst, { beat: 0 }, { beat: BEATS, duration: BEATS / TICK_RATE, ease: 'none', immediateRender: false }, BEAT_T0);
    for (let k = 1; k <= 6; k++) {
      const tock = k % 2 === 0;
      tl.call(() => fx.sfx('stat_tick', { volume: tock ? 0.26 : 0.32, rate: tock ? 1.18 : 1.48, pitchJitter: 0 }), [], BEAT_T0 + k / TICK_RATE);
    }

    /* ═════ BEAT 3 — the collapse ════════════════════════════════════════════════════ */
    tl.call(() => {
      fx.light(lightHi, { color: ICE, intensity: 7, attack: 0.3, duration: 0.8, distance: 6 });
      fx.burst({
        count: 60,
        at: C,
        ring: { radius: [1.5, 2.1], axis: 'z' },
        velocity: { radial: [-6, -5] },
        life: [0.26, 0.36],
        size: [0.016, 0.034],
        color: [BLUE, ICE, WHITE_HOT],
        shape: 'spark',
        stretch: 0.05,
        intensity: 3,
      });
      // Mars glass: tumbling crystal slivers drawn in from farther out, a beat behind the sparks
      fx.burst({
        count: 34,
        at: C,
        ring: { radius: [1.9, 2.5], axis: 'z' },
        spread: [0, 0, 0.35],
        velocity: { radial: [-6.8, -5.6], swirl: [0.6, 1.2] },
        life: [0.33, 0.4],
        size: [0.035, 0.07],
        endScale: 0.35,
        color: [ICE, ICE, WHITE_HOT, BLUE, MARS],
        shape: 'shard',
        spin: [-7, 7],
        intensity: [1.8, 2.8],
      });
    }, [], 1.5);
    gears.forEach((g, i) => {
      const t0 = 1.44 + i * 0.012;
      tl.to(g.pivot.position, { x: 0, y: 0, z: 0, duration: 0.33, ease: 'power3.in' }, t0);
      tl.to(g.pivot.scale, { x: 0.05, y: 0.05, z: 0.05, duration: 0.33, ease: 'power2.in' }, t0);
    });
    tl.to(gst, { spin: 16, duration: 0.33, ease: 'power2.in' }, 1.44);
    tl.call(() => {
      fx.hitStop(0.12, 0.08);
      fx.post('saturation', 0.75, 0.15);
    }, [], 1.54);
    // the lens breathes in with the implosion (and out again with the flash)
    tl.call(() => fx.fov(-3.2), [], 1.6);
    tl.to(st, { R: 0.0001, duration: 0.23, ease: 'power2.in' }, 1.56);
    tl.to(st, { omega: 38, prec: 3.2, duration: 0.22, ease: 'power2.in' }, 1.56);
    tl.to(swarm.uInt, { value: 3.4, duration: 0.14 }, 1.56);
    tl.to(swarm.uAmount, { value: 0, duration: 0.1, ease: 'power1.in' }, 1.69);
    tl.to(uOrbAlpha, { value: 0, duration: 0.12 }, 1.66);
    tl.to(nuc, { core: 0.12, halo: 1.9, duration: 0.22, ease: 'power2.in' }, 1.56);
    tl.to(uHalo, { value: 2.6, duration: 0.22, ease: 'power2.in' }, 1.56);

    // blueprint: a pen of light traces the slab's outline while the atom implodes
    tl.set(bpGlow.opacity, { value: 1 }, 1.58);
    for (const e of edges) {
      tl.to(e.mesh.scale, { x: e.len, duration: e.order < 4 ? 0.06 : 0.04, ease: 'none' }, 1.58 + e.order * 0.045);
    }
    cornerWorld.forEach((cw, i) => {
      tl.call(() => fx.burst({ count: 1, at: cw, life: 0.22, size: 0.14, endScale: 0.2, color: WHITE_HOT, shape: 'star', intensity: 3 }), [], 1.58 + i * 0.045);
    });
    tl.call(() => void fx.cameraTo(CAM_END, { duration: 0.85, ease: 'power2.inOut' }), [], 1.7);

    /* ═════ materialisation ══════════════════════════════════════════════════════════ */
    tl.call(() => {
      for (const stop of trails) stop(0.1);
      for (const e of electrons) e.visible = false;
      for (const g of gears) g.pivot.visible = false;
      nuc.core = 0.0001;
      nuc.halo = 0.0001;
      const gh = fx.ghost(slab, { color: ICE, opacity: 0, intensity: 2.0, portrait: 0.8, duration: 0.85 });
      fx.tween(gh.opacity, { value: 0.8, duration: 0.05, ease: 'power1.out' });
      fx.tween(gh.opacity, { value: 0, duration: 0.45, delay: 0.08, ease: 'power2.out' });
      fx.tween(gh.object.scale, { x: 1.06, y: 1.06, z: 1.06, duration: 0.7, ease: 'power1.out' });
    }, [], 1.79);
    reveal(ctx, tl, 1.8);
    enterFrom(ctx, tl, 1.8, { scale: 0.2, rot: [0, -0.28, 0], duration: 0.55, ease: 'expo.out' });
    tl.call(() => {
      fx.sfx('mythic_glass', { volume: 0.32, rate: 1.35 });
      fx.flash(ICE, 0.18, 0.22);
      fx.fov(2.2);
      fx.post('bloomStrength', 0.74, 0.06);
      fx.post('exposure', 1.0, 0.45);
      fx.post('saturation', 1.0, 0.5);
      fx.ambience(0.42, 0.7);
      fx.key({ color: mixHex(ICE, BLUE, 0.25), intensity: 0.85, angle: 0.24, duration: 0.45 });
      fx.pedestalGlow(BLUE, 3.4, 0.12);
      fx.haze(BLUE, 0.3, 1.0);
      fx.shockwave(C, { color: ICE, radius: 2.3, duration: 0.7, facing: 'camera', intensity: 1.0, thickness: 0.03, ease: 'power3.out' });
      fx.shockwave(ctx.pedestalTop.clone().setY(ctx.pedestalTop.y + 0.02), { color: BLUE, radius: 2.3, duration: 0.85, facing: 'y', intensity: 1.8, thickness: 0.05 });
      fx.burst({
        count: 110,
        at: C,
        spread: 0.12,
        velocity: { radial: [0.9, 2.8] },
        life: [0.7, 1.15],
        size: [0.012, 0.03],
        endScale: 0.3,
        color: [BLUE, ICE, WHITE_HOT],
        drag: 2.4,
        shape: 'dot',
        intensity: [2.2, 3.2],
      });
      fx.burst({ count: 9, at: C, spread: 0.7, life: [0.35, 0.6], size: [0.12, 0.24], endScale: 0.1, color: [ICE, WHITE_HOT], shape: 'star', spin: [-1.5, 1.5], intensity: 3 });
    }, [], 1.8);
    tl.to(bpGlow.opacity, { value: 0, duration: 0.24, ease: 'power1.in' }, 2.0);
    tl.call(() => {
      fx.post('bloomStrength', 0.62, 0.4);
      fx.pedestalGlow(BLUE, 1.6, 0.6);
    }, [], 2.0);
    tl.call(() => slab.pulse(3.4, 0.9), [], 1.95);
    tl.call(() => slab.sweep(0.5, 1.5), [], 1.98);

    /* ═════ the hydrogen symbol … and the straggler ══════════════════════════════════ */
    tl.to(sym.uA, { value: 1, duration: 0.08 }, 1.9);
    tl.to(sym.uDot, { value: 0.075, duration: 0.18, ease: 'back.out(3)' }, 1.9);
    tl.to(sym.uP1, { value: 1, duration: 0.22, ease: 'power2.inOut' }, 1.93);
    tl.to(sym.uP2, { value: 1, duration: 0.24, ease: 'power2.inOut' }, 1.96);
    tl.call(() => fx.sfx('synergy_link', { volume: 0.5, rate: 0.9 }), [], 1.94);
    tl.to(sym.uDotA, { value: 0, duration: 0.14 }, 2.08);

    tl.call(() => {
      sg.on = true;
      stopStrag = fx.trail(strag, { color: BLUE, width: 0.03, length: 14, intensity: 2.8 });
    }, [], 1.84);
    tl.fromTo(strag.scale, { x: 0.0001, y: 0.0001, z: 0.0001 }, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, 1.84);
    tl.to(sg, { u: 1, duration: 0.28, ease: 'sine.inOut' }, 1.84);
    // it notices the empty slot: a tiny double-take…
    tl.to(strag.scale, { x: 1.6, y: 1.6, z: 1.6, duration: 0.045, ease: 'power2.out', yoyo: true, repeat: 1 }, 2.03);
    // …and zips home
    tl.to(sg, { z: 1, duration: 0.12, ease: 'power2.in' }, 2.12);
    tl.call(() => {
      sg.on = false;
      strag.visible = false;
      stopStrag?.(0.1);
      sym.mesh.updateWorldMatrix(true, false);
      const at = SLOT_LOCAL.clone().applyMatrix4(sym.mesh.matrixWorld);
      fx.sfx('ui_click', { volume: 0.75 });
      fx.light(at, { color: ICE, intensity: 4.5, duration: 0.22, distance: 4 });
      fx.shockwave(at, { color: ICE, radius: 0.3, duration: 0.24, facing: 'camera', intensity: 3, thickness: 0.12 });
      fx.burst({
        count: 14,
        at,
        spread: 0.02,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.5, 1.6] },
        life: [0.16, 0.28],
        size: [0.01, 0.022],
        color: [ICE, WHITE_HOT],
        drag: 3,
        shape: 'spark',
        stretch: 0.04,
        intensity: 3,
      });
    }, [], 2.24);
    tl.fromTo(sym.uE, { value: 2.2 }, { value: 1, duration: 0.14, ease: 'power2.out', immediateRender: false }, 2.24);

    /* ═════ the self-chosen mark: the glyph is etched onto the slab's brow ═════════════ */
    // Shrinking the glyph thins its lines below a pixel: the intensity climbs to keep it a crisp spark.
    tl.to(sym.mesh.position, { x: BROW.x, y: BROW.y, z: BROW.z, duration: 0.12, ease: 'power3.in' }, 2.28);
    tl.to(sym.mesh.scale, { x: BROW_SCALE, y: BROW_SCALE, z: BROW_SCALE, duration: 0.12, ease: 'power3.in' }, 2.28);
    tl.to(sym.uInt, { value: 4.4, duration: 0.12, ease: 'power2.in' }, 2.28);
    tl.to(sym.uA, { value: 0, duration: 0.06, ease: 'power1.in' }, 2.38);
    tl.call(() => {
      // the watch's last beat: one low tock as the mark lands
      fx.sfx('stat_tick', { volume: 0.5, rate: 0.82, pitchJitter: 0 });
      fx.burst({ count: 1, at: BROW, life: 0.18, size: 0.2, endScale: 0.1, color: WHITE_HOT, shape: 'star', spin: 2.4, intensity: 3 });
      fx.burst({
        count: 8,
        at: BROW,
        ring: { radius: 0.05, axis: 'z' },
        velocity: { radial: [0.5, 1.1] },
        life: [0.12, 0.2],
        size: [0.008, 0.016],
        color: [ICE, BLUE],
        drag: 4,
        shape: 'spark',
        stretch: 0.03,
        intensity: 2.6,
      });
      slab.pulse(2.1, 0.3);
    }, [], 2.39);

    settle(ctx, tl, 2.38, 0.2);
    tl.to({}, { duration: 0.12 }, '>');
  },
};

export default atomicReassemble;
