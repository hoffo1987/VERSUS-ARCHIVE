import * as THREE from 'three/webgpu';
import type { SfxKey } from '../../../config/sfxManifest';
import type { BoltOptions, TrailOptions } from '../../meshFx';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  prop,
  solidMat,
  glowMat,
  spriteMat,
  canvasTex,
  fly,
  orbit,
  popIn,
  sparks,
  smoke,
  shards,
  flakes,
  motes,
  streaks,
  glint,
  burst,
  sprite,
  emblem,
  word,
  glow,
  poly,
  text,
  radial,
  shapeGeo,
  starShape,
} from '../kit';

/**
 * Signatures — delta set "lightning" (2026-12-08 roster delta; see ../kit.ts for the contract).
 *
 * Same stage as ./lightning.ts: the archetype fires its `sig` label at 0.46 s, the slab has landed, two arcs are
 * crawling around its frame and the room lights come back ~0.12 s later. Every flourish frames the slab (sides,
 * above, behind, the pedestal top) and anything crossing the portrait does so in well under 0.15 s.
 */

/* ── shared helpers ─────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
const _r = new THREE.Vector3();
const _f = new THREE.Vector3();

type Pt = readonly [number, number];

/** One quiet extra one-shot from the manifest at `t`. */
function sfx(s: Sig, t: number, key: SfxKey, volume: number, rate = 1): void {
  s.at(t, () => {
    s.fx.sfx(key, { volume, rate });
  });
}

/** Pooled point light at `t`. */
function lamp(s: Sig, t: number, at: THREE.Vector3, color: THREE.ColorRepresentation, intensity: number, duration = 0.45, distance = 4): void {
  s.at(t, () => {
    s.fx.light(at, { color, intensity, duration, distance });
  });
}

/** Lightning arc between two fixed points at `t`. */
function zap(s: Sig, t: number, a: THREE.Vector3, b: THREE.Vector3, o: BoltOptions): void {
  s.at(t, () => {
    s.fx.bolt(a, b, o);
  });
}

/** Local +z toward the camera, rolled by `rz` in the screen plane. */
function faceCam(s: Sig, obj: THREE.Object3D, rz = 0): void {
  obj.quaternion.copy(s.fx.camera.quaternion);
  if (rz) obj.rotateZ(rz);
}

/** Point on the pedestal top: x along the camera's right, z toward the camera (both flattened), `lift` above it. */
function onDisc(s: Sig, x: number, z: number, lift = 0.01, out = new THREE.Vector3()): THREE.Vector3 {
  _r.copy(s.right).setY(0).normalize();
  _f.copy(s.toCam).setY(0).normalize();
  return out.copy(s.disc).addScaledVector(_r, x).addScaledVector(_f, z).setY(s.disc.y + lift);
}

/** Empty group in the FX root (tracked; children are disposed with it). */
function group(s: Sig, at?: THREE.Vector3): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  if (at) g.position.copy(at);
  return g;
}

/** Child mesh of a kit group. */
function part(parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.frustumCulled = false;
  parent.add(m);
  return m;
}

/** Tween a world position to `to` on the signature timeline. */
function moveTo(s: Sig, obj: THREE.Object3D, to: THREE.Vector3, t: number, dur: number, ease = 'power2.out'): void {
  s.tl.to(obj.position, { x: to.x, y: to.y, z: to.z, duration: dur, ease }, t);
}

/** Ribbon trail on `obj` between t0 and t1. */
function trailFor(s: Sig, obj: THREE.Object3D, t0: number, t1: number, o: TrailOptions): void {
  let stop: ((fade?: number) => void) | null = null;
  s.at(t0, () => {
    stop = s.fx.trail(obj, o);
  });
  s.at(t1, () => {
    stop?.(0.2);
  });
}

/** Orient `obj` so local +y runs along `dir` and its face turns toward `face`. */
function aimY(obj: THREE.Object3D, dir: THREE.Vector3, face: THREE.Vector3): void {
  const y = dir.clone().normalize();
  const x = new THREE.Vector3().crossVectors(y, face).normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

/** Move `obj` along a polyline at constant speed. */
function along(s: Sig, obj: THREE.Object3D, pts: readonly THREE.Vector3[], t: number, dur: number, ease = 'none'): void {
  const acc: number[] = [0];
  for (let i = 1; i < pts.length; i++) acc.push(acc[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!));
  const total = acc[acc.length - 1]! || 1;
  const st = { u: 0 };
  obj.position.copy(pts[0]!);
  s.tl.to(
    st,
    {
      u: 1,
      duration: dur,
      ease,
      onUpdate: () => {
        const d = st.u * total;
        let i = 1;
        while (i < acc.length - 1 && acc[i]! < d) i++;
        const seg = acc[i]! - acc[i - 1]!;
        obj.position.lerpVectors(pts[i - 1]!, pts[i]!, seg > 0 ? Math.min(1, (d - acc[i - 1]!) / seg) : 1);
      },
    },
    t,
  );
}

/** Stroked circle (canvas). */
function ring(c: CanvasRenderingContext2D, x: number, y: number, r: number, lw: number, color: string): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.lineWidth = lw;
  c.strokeStyle = color;
  c.stroke();
}

/** Polygon from unit coords (0..1) scaled to the canvas. */
function upoly(c: CanvasRenderingContext2D, w: number, h: number, pts: readonly Pt[], o: { fill?: string; stroke?: string; lineWidth?: number }): void {
  poly(
    c,
    pts.map(([x, y]) => [x * w, y * h] as const),
    o,
  );
}

/** A few short arcs crawling between random points of a box around `at` (screen plane), from t0 every `step`. */
function crackle(s: Sig, t0: number, n: number, step: number, x: number, y: number, r: number, color: string, z = 0.25): void {
  for (let i = 0; i < n; i++) {
    const a = s.rng() * TAU;
    const b = a + 1.2 + s.rng() * 2;
    zap(s, t0 + i * step, s.p(x + Math.cos(a) * r, y + Math.sin(a) * r, z), s.p(x + Math.cos(b) * r, y + Math.sin(b) * r, z), {
      color,
      width: 0.005,
      jitter: 0.3,
      segments: 6,
      branches: 0,
      duration: 0.08,
      intensity: 5,
    });
  }
}

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** A lightning beast's head diving down (Kirin), white for tinting. */
const drawKirin: Draw = (c, w, h) => {
  glow(c, '#FFFFFF', 18, () => {
    upoly(c, w, h, [
      [0.5, 0.98],
      [0.4, 0.78],
      [0.22, 0.74],
      [0.36, 0.62],
      [0.18, 0.44],
      [0.06, 0.08],
      [0.3, 0.3],
      [0.38, 0.16],
      [0.44, 0.0],
      [0.5, 0.22],
      [0.56, 0.0],
      [0.62, 0.16],
      [0.7, 0.3],
      [0.94, 0.08],
      [0.82, 0.44],
      [0.64, 0.62],
      [0.78, 0.74],
      [0.6, 0.78],
    ], { fill: '#FFFFFF' });
  });
  c.fillStyle = 'rgba(40,10,70,0.9)';
  c.beginPath();
  c.ellipse(w * 0.4, h * 0.48, w * 0.05, h * 0.025, 0.5, 0, TAU);
  c.ellipse(w * 0.6, h * 0.48, w * 0.05, h * 0.025, -0.5, 0, TAU);
  c.fill();
};

/** Veldora: the Storm Dragon's silhouette, wings spread (dark ink, gold rim). */
const drawStormDragon: Draw = (c, w, h) => {
  const ink = '#14151F';
  glow(c, '#E8B23A', 22, () => {
    // wings
    for (const side of [-1, 1]) {
      const X = (u: number) => 0.5 + side * u;
      upoly(c, w, h, [
        [X(0.06), 0.42],
        [X(0.2), 0.2],
        [X(0.36), 0.08],
        [X(0.48), 0.14],
        [X(0.42), 0.26],
        [X(0.47), 0.38],
        [X(0.36), 0.36],
        [X(0.38), 0.5],
        [X(0.27), 0.45],
        [X(0.26), 0.6],
        [X(0.16), 0.52],
        [X(0.08), 0.62],
      ], { fill: ink });
    }
    // body, neck, head with horns
    upoly(c, w, h, [
      [0.44, 0.9],
      [0.42, 0.55],
      [0.45, 0.36],
      [0.43, 0.22],
      [0.38, 0.12],
      [0.45, 0.15],
      [0.47, 0.06],
      [0.5, 0.12],
      [0.53, 0.06],
      [0.55, 0.15],
      [0.62, 0.12],
      [0.57, 0.22],
      [0.55, 0.36],
      [0.58, 0.55],
      [0.56, 0.9],
      [0.5, 0.98],
    ], { fill: ink });
  });
  // gold veins on the wing membranes
  c.strokeStyle = 'rgba(232,178,58,0.55)';
  c.lineWidth = w * 0.006;
  for (const side of [-1, 1]) {
    for (const [ex, ey] of [
      [0.36, 0.08],
      [0.38, 0.5],
      [0.26, 0.6],
    ] as const) {
      c.beginPath();
      c.moveTo(w * (0.5 + side * 0.06), h * 0.42);
      c.lineTo(w * (0.5 + side * ex), h * ey);
      c.stroke();
    }
  }
};

/** Asura's Wrath: a mantra wheel (gold, eight spokes, notched rim), white for tinting. */
const drawMantraWheel: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#FFD27A', 14, () => {
    ring(c, m, m, m * 0.92, w * 0.03, '#FFFFFF');
    ring(c, m, m, m * 0.78, w * 0.012, '#FFFFFF');
    ring(c, m, m, m * 0.18, w * 0.03, '#FFFFFF');
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = w * 0.018;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      c.beginPath();
      c.moveTo(m + Math.cos(a) * m * 0.18, m + Math.sin(a) * m * 0.18);
      c.lineTo(m + Math.cos(a) * m * 0.78, m + Math.sin(a) * m * 0.78);
      c.stroke();
    }
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      c.beginPath();
      c.arc(m + Math.cos(a) * m * 0.85, m + Math.sin(a) * m * 0.85, w * 0.012, 0, TAU);
      c.fillStyle = '#FFFFFF';
      c.fill();
    }
  });
};

/** Hiraishin seal tag: a paper strip with an ink formula. */
const drawSealTag: Draw = (c, w, h) => {
  c.fillStyle = '#F3EEDF';
  c.fillRect(w * 0.08, 0, w * 0.84, h);
  c.strokeStyle = '#1A1A1A';
  c.lineWidth = w * 0.05;
  c.beginPath();
  c.arc(w / 2, h * 0.22, w * 0.22, 0, TAU);
  c.stroke();
  text(c, '飛', { x: w / 2, y: h * 0.22, size: w * 0.3, font: 'cjk', fill: '#1A1A1A' });
  c.lineWidth = w * 0.06;
  for (let i = 0; i < 5; i++) {
    c.beginPath();
    c.moveTo(w * 0.3, h * (0.44 + i * 0.1));
    c.lineTo(w * (0.7 - (i % 2) * 0.12), h * (0.44 + i * 0.1));
    c.stroke();
  }
};

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Misaka Mikoto — the Railgun: an arcade token is flicked up beside the slab, crackles on the way down and is fired
  // off as an orange hyper-velocity beam that rips out of frame.
  'misaka-mikoto': (s) => {
    const OR = '#FF9A3C';
    const hand = s.p(0.82, -0.32, 0.3);
    const coin = group(s, hand);
    faceCam(s, coin);
    const face = part(coin, new THREE.CylinderGeometry(0.1, 0.1, 0.016, 28), solidMat(s, '#E8B54C', { metal: 0.95, rough: 0.22, emissive: '#5A3A08', emissiveIntensity: 0.7 }));
    face.rotation.x = Math.PI / 2;
    popIn(s, coin, 0, 0.08);
    moveTo(s, coin, s.p(0.82, 0.32, 0.3), 0, 0.26, 'power2.out');
    moveTo(s, coin, s.p(0.82, -0.12, 0.3), 0.26, 0.22, 'power2.in');
    s.tl.to(face.rotation, { z: TAU * 3.5, duration: 0.48, ease: 'none' }, 0);
    s.at(0.02, () => glint(s, hand, { color: '#FFE3B0', size: 0.25 }));
    // biri-biri: arcs gather around her hand while the coin falls
    crackle(s, 0.18, 6, 0.045, 0.82, -0.18, 0.22, '#9FD8FF', 0.3);
    lamp(s, 0.2, s.p(0.82, -0.15, 0.45), '#4DB8FF', 6, 0.35);
    // fire
    const T = 0.48;
    const muzzle = s.p(0.82, -0.12, 0.3);
    const far = s.p(4.2, 0.1, 0.4);
    s.at(T, () => {
      coin.visible = false;
      s.fx.beam(muzzle, far, { color: OR, width: 0.16, duration: 0.36, intensity: 5, attack: 0.02 });
      s.fx.beam(muzzle, far, { color: '#FFF3DC', width: 0.05, duration: 0.3, intensity: 6, attack: 0.02 });
      s.fx.shockwave(muzzle, { color: '#FFD2A0', radius: 0.45, duration: 0.3, facing: s.right.clone(), intensity: 3, thickness: 0.12 });
      s.fx.shockwave(s.p(1.5, -0.08, 0.35), { color: OR, radius: 0.35, duration: 0.3, facing: s.right.clone(), intensity: 2, thickness: 0.1, delay: 0.04 });
      sparks(s, muzzle, { color: [OR, '#FFE3B0', '#FFFFFF'], count: 26, speed: [2.5, 6], dir: s.right, cone: 0.7, gravity: 3 });
      streaks(s, s.p(1.4, -0.1, 0.35), s.right, { color: [OR, '#FFFFFF'], count: 14, spread: [0.3, 0.05, 0.05] });
      s.fx.light(muzzle, { color: OR, intensity: 16, duration: 0.45, distance: 5 });
      s.fx.flash('#FFE6C8', 0.14, 0.2);
      s.fx.shake(0.2);
      s.fx.hitStop(0.04);
    });
    s.drop(coin, T + 0.05, 0.05);
    sfx(s, 0, 'mythic_coin', 0.4, 1.5);
    sfx(s, T, 'mythic_laser', 0.45, 1.2);
  },

  // Zeke Yeager — the Beast Titan's pitch: a baseball pops into his hand, is hurled up and bursts into a rain of
  // crushed rock that hammers the far side of the pedestal... then a golden transformation bolt answers.
  'zeke-yeager': (s) => {
    const ball = group(s, s.p(-0.9, 0.42, 0.25));
    part(ball, new THREE.SphereGeometry(0.11, 20, 14), solidMat(s, '#F2EEE6', { metal: 0, rough: 0.6, emissive: '#3A3632', emissiveIntensity: 0.5 }));
    const seam = solidMat(s, '#C8282C', { metal: 0, rough: 0.6, emissive: '#5A0A0A', emissiveIntensity: 0.6 });
    for (const sgn of [-1, 1]) {
      const t = part(ball, new THREE.TorusGeometry(0.09, 0.008, 6, 24), seam, sgn * 0.045, 0, 0);
      t.rotation.y = Math.PI / 2 + sgn * 0.5;
    }
    popIn(s, ball, 0, 0.12);
    s.tl.to(ball.rotation, { x: -TAU * 1.5, z: 0.6, duration: 0.55, ease: 'none' }, 0);
    // wind-up dip, then the throw up and over the slab
    moveTo(s, ball, s.p(-1.02, 0.3, 0.2), 0.1, 0.1, 'power2.out');
    const burstAt = s.p(-0.2, 1.25, -0.25);
    fly(s, ball, { from: s.p(-1.02, 0.3, 0.2), to: burstAt, t: 0.2, dur: 0.16, arc: 0.12, ease: 'power2.in', trail: { color: '#F2EEE6', width: 0.04, length: 8 } });
    s.at(0.36, () => {
      ball.visible = false;
      shards(s, burstAt, { color: ['#8C7F6E', '#A69882', '#5E5448'], count: 18, speed: [1, 2.4], dir: s.right, cone: 0.9, size: [0.04, 0.08] });
      smoke(s, burstAt, { count: 5, color: ['#9A8E7C', '#7A6F60'], size: [0.12, 0.24] });
      s.fx.shake(0.12);
    });
    s.drop(ball, 0.4, 0.04);
    // the rock rain hits the far side of the pedestal
    const rock = solidMat(s, '#7C7062', { metal: 0.05, rough: 0.95, emissive: '#1C1812', emissiveIntensity: 0.6 });
    for (let i = 0; i < 5; i++) {
      const r = prop(s, new THREE.DodecahedronGeometry(0.07 + s.rng() * 0.04, 0), rock);
      const land = onDisc(s, 0.45 + s.rng() * 0.45, -0.2 + s.rng() * 0.6, 0.03);
      const t = 0.38 + i * 0.035;
      fly(s, r, { from: burstAt, to: land, t, dur: 0.16, arc: 0.1, ease: 'power2.in', spin: [9, 6, 4] });
      s.at(t + 0.16, () => {
        smoke(s, land, { count: 3, color: ['#9A8E7C', '#6E6457'], size: [0.08, 0.16], rise: [0.1, 0.4] });
        shards(s, land, { color: ['#8C7F6E', '#5E5448'], count: 5, speed: [0.8, 2], cone: 0.8, size: [0.02, 0.04] });
      });
      s.drop(r, t + 0.36, 0.12);
    }
    s.at(0.55, () => s.fx.shake(0.14));
    // transformation lightning
    const strike = onDisc(s, -0.82, -0.3, 0.02);
    s.at(0.62, () => {
      s.fx.bolt(s.p(-0.85, 3.2, -0.3), strike, { color: '#FFE07A', width: 0.03, jitter: 0.12, segments: 14, branches: 3, duration: 0.24, intensity: 6 });
      s.fx.shockwave(strike, { color: '#FFE9A8', radius: 0.6, duration: 0.35, facing: 'y', intensity: 2.5, thickness: 0.12 });
      sparks(s, strike, { color: ['#FFE07A', '#FFFFFF'], count: 16 });
      s.fx.light(strike, { color: '#FFD45A', intensity: 14, duration: 0.45, distance: 4 });
      s.fx.flash('#FFF0C8', 0.12, 0.2);
    });
    sfx(s, 0.2, 'card_whoosh', 0.4, 0.85);
    sfx(s, 0.62, 'mythic_thunder', 0.35, 1.25);
  },

  // Gohan — Super Saiyan 2 against Cell: the gold aura surges with its tell-tale blue sparks crawling over the frame,
  // then the Masenko charges over his head and is fired off in a yellow beam.
  gohan: (s) => {
    const GOLD = '#F4D03F';
    s.at(0, () => {
      s.fx.pillar(onDisc(s, 0, -0.56, 0), { color: GOLD, radius: 0.76, height: 2.32, duration: 0.69, intensity: 0.38, swirl: 1.4 });
      burst(s, { count: 28, at: onDisc(s, 0, 0, 0.05), ring: { radius: [0.55, 0.8] }, velocity: { dir: [0, 1, 0], cone: 0.2, speed: [1.5, 3] }, life: [0.35, 0.7], size: [0.02, 0.04], color: [GOLD, '#FFF6C8'], drag: 1, shape: 'spark', stretch: 0.08, intensity: [2.2, 3.2] });
      s.fx.light(s.p(0, -0.26, -0.36), { color: GOLD, intensity: 6.5, duration: 0.8, distance: 5 });
    });
    // SSJ2 bio-electric sparks hugging the frame
    const edges: readonly Pt[] = [
      [-0.56, 0.6],
      [0.56, 0.3],
      [-0.56, -0.25],
      [0.56, -0.6],
      [-0.3, 0.86],
      [0.3, -0.86],
      [0.56, 0.72],
      [-0.56, -0.7],
    ];
    edges.forEach(([x, y], i) => {
      zap(s, 0.04 + i * 0.05, s.p(x, y, 0.1), s.p(x + (s.rng() - 0.5) * 0.25, y + (s.rng() - 0.5) * 0.4, 0.15), { color: '#BFE6FF', width: 0.006, jitter: 0.35, segments: 6, branches: 1, duration: 0.07, intensity: 6 });
    });
    // Masenko
    const orb = s.p(0, 1.12, 0.15);
    s.at(0.3, () => {
      s.fx.sphere(orb, { color: '#FFE97A', radius: 0.16, duration: 0.42, mode: 'energy', intensity: 4, grow: 0.22 });
      motes(s, orb, { color: [GOLD, '#FFFFFF'], count: 18, spread: 0.35, speed: [0.1, 0.4] });
    });
    lamp(s, 0.3, orb, GOLD, 5, 0.45);
    const T = 0.62;
    const far = s.p(3.6, 2.2, 0.2);
    s.at(T, () => {
      s.fx.beam(orb, far, { color: '#FFE45A', width: 0.16, duration: 0.34, intensity: 3.1, attack: 0.03 });
      s.fx.beam(orb, far, { color: '#FFFFFF', width: 0.05, duration: 0.3, intensity: 4.1, attack: 0.03 });
      s.fx.shockwave(orb, { color: '#FFF3B0', radius: 0.5, duration: 0.3, facing: 'camera', intensity: 3, thickness: 0.1 });
      glint(s, orb, { color: '#E9D5FF', size: 0.55 });
      s.fx.flash('#FFF4C8', 0.15, 0.22);
      s.fx.shake(0.2);
    });
    word(s, 'MASENKO-HA!', { t: T, at: s.p(-0.98, 1.0, 0.2), w: 1.0, fill: '#FFF6D0', stroke: '#5E2C8C', italic: true, skew: -0.15, hold: 0.42, halo: GOLD });
    sfx(s, 0.3, 'mythic_charge', 0.32, 1.35);
    sfx(s, T, 'mythic_laser', 0.42, 1.0);
  },

  // Sasuke Uchiha — the purple Susanoo ribcage closes around the slab, then KIRIN: a lightning beast dives out of the
  // sky onto the pedestal beside him.
  'sasuke-uchiha': (s) => {
    const PUR = '#A97BFF';
    const rig = group(s, s.p(0, 0.05, -0.32));
    faceCam(s, rig);
    const ribs: THREE.Object3D[] = [];
    for (let i = 0; i < 4; i++) {
      const y = 0.62 - i * 0.36;
      const r = 1.0 - i * 0.06;
      for (const side of [-1, 1]) {
        const arc = 1.25;
        const h = glowMat(s, i === 0 ? '#D9C2FF' : PUR, { intensity: 3.4 });
        const rib = part(rig, new THREE.TorusGeometry(r, 0.045 - i * 0.005, 6, 26, arc), h.material, -side * 0.12, y, 0);
        rib.rotation.z = side > 0 ? -arc / 2 - 0.3 : Math.PI - arc / 2 + 0.3;
        rib.scale.set(1, 0.55, 1);
        ribs.push(rib);
      }
    }
    const spine = part(rig, new THREE.CylinderGeometry(0.035, 0.035, 1.35, 8), glowMat(s, PUR, { intensity: 2.4 }).material, 0, 0.1, -0.05);
    ribs.push(spine);
    ribs.forEach((r, i) => {
      const sc = r.scale.clone();
      r.scale.setScalar(0.001);
      s.tl.to(r.scale, { x: sc.x, y: sc.y, z: sc.z, duration: 0.16, ease: 'back.out(2)' }, 0.02 + (i >> 1) * 0.05);
    });
    s.at(0.05, () => motes(s, s.p(0, 0.1, -0.2), { color: [PUR, '#E6D8FF'], count: 22, spread: [0.8, 0.8, 0.2], shape: 'ember' }));
    lamp(s, 0.05, s.p(0, 0.2, -0.1), PUR, 8, 0.8);
    s.drop(rig, 0.82, 0.22);
    // Kirin
    const T = 0.34;
    // Kirin comes down outside Susanoo. Keep both forks beyond the left shoulder,
    // and let the dragon's head lead, so the lightning doesn't swallow its silhouette.
    const hitP = onDisc(s, -1.02, -0.17, 0.02);
    const top = s.p(-1.32, 2.71, -0.32);
    const head = sprite(s, { draw: drawKirin, w: 0.8, px: 256, at: top, blend: 'add', color: '#D7C4FF', opacity: 0 });
    s.tl.set(head.mat, { opacity: 1 }, T);
    s.tl.to(head.obj.position, { x: hitP.x, y: hitP.y + 0.35, z: hitP.z, duration: 0.21, ease: 'power1.in' }, T - 0.1);
    s.drop(head.obj, T + 0.15, 0.14);
    s.at(T + 0.1, () => {
      s.fx.bolt(top, hitP, { color: '#AD88FF', width: 0.028, jitter: 0.085, segments: 16, branches: 3, duration: 0.3, intensity: 3.1 });
      s.fx.bolt(s.p(-1.59, 2.7, -0.48), hitP, { color: '#78BCFF', width: 0.014, jitter: 0.12, segments: 12, branches: 1, duration: 0.24, intensity: 2.4 });
      s.fx.beam(top, hitP, { color: '#DAC2FF', width: 0.039, duration: 0.14, intensity: 1.8, attack: 0.01 });
      s.fx.shockwave(hitP, { color: '#CDB8FF', radius: 0.85, duration: 0.4, facing: 'y', intensity: 3, thickness: 0.1 });
      sparks(s, hitP, { color: ['#D2BEFF', '#FFFFFF', '#9FD8FF'], count: 26, speed: [2, 5] });
      smoke(s, hitP, { count: 5, color: ['#3A3050', '#2A2238'] });
      s.fx.crack(hitP, { color: PUR, radius: 0.3, duration: 0.7, intensity: 2 });
      s.fx.light(hitP, { color: '#B79BFF', intensity: 8, duration: 0.38, distance: 3.4 });
      s.fx.flash('#B199E9', 0.085, 0.17);
      s.fx.shake(0.24);
      s.fx.hitStop(0.04);
    });
    sfx(s, 0, 'mythic_charge', 0.3, 0.9);
    sfx(s, T + 0.1, 'mythic_thunder', 0.45, 1.1);
  },

  // Minato Namikaze — the Flying Thunder God: three marked kunai bite into the pedestal around the slab, the Yellow
  // Flash blinks from one to the next, and lands a Rasengan.
  'minato-namikaze': (s) => {
    const Y = '#FFE14A';
    const steel = solidMat(s, '#9AA3AE', { metal: 0.95, rough: 0.25, emissive: '#1A1E24', emissiveIntensity: 0.5 });
    const grip = solidMat(s, '#2A2A30', { metal: 0.2, rough: 0.7 });
    const tagMat = spriteMat(s, canvasTex(s, drawSealTag, 64, 3), { blend: 'alpha' });
    const spots: readonly Pt[] = [
      [-0.82, 0.1],
      [0.84, 0.2],
      [0.1, 0.72],
    ];
    const marks: THREE.Vector3[] = [];
    spots.forEach(([x, z], i) => {
      const k = group(s);
      k.scale.setScalar(1.7);
      // three-pronged kunai: grip, ring, centre blade and two swept prongs (pointing down along -y)
      part(k, new THREE.CylinderGeometry(0.014, 0.014, 0.16, 8), grip, 0, 0.12, 0);
      part(k, new THREE.TorusGeometry(0.03, 0.008, 6, 16), steel, 0, 0.22, 0);
      part(k, new THREE.ConeGeometry(0.03, 0.2, 4), steel, 0, -0.06, 0).rotation.y = Math.PI / 4;
      for (const sd of [-1, 1]) {
        const pr = part(k, new THREE.ConeGeometry(0.018, 0.14, 4), steel, sd * 0.05, -0.02, 0);
        pr.rotation.z = sd * 0.5;
      }
      const tag = part(k, new THREE.PlaneGeometry(0.06, 0.18), tagMat, 0.03, 0.12, 0.02);
      tag.rotation.z = -0.15;
      tag.renderOrder = 31;
      const land = onDisc(s, x, z, 0.2);
      marks.push(land);
      faceCam(s, k, (i - 1) * 0.3);
      const t = i * 0.06;
      fly(s, k, { from: s.p(x * 1.6, 1.6, 1.2), to: land, t, dur: 0.1, ease: 'power3.in', trail: { color: '#E6ECF5', width: 0.025, length: 6 } });
      s.at(t + 0.1, () => {
        sparks(s, land, { color: ['#FFFFFF', '#CFD8E2'], count: 8, speed: [1, 2.5] });
        smoke(s, onDisc(s, x, z, 0.02), { count: 2, size: [0.06, 0.12], rise: [0.05, 0.2] });
      });
      s.drop(k, 0.95, 0.15);
    });
    // the Yellow Flash: blink to each marker
    const hops = [marks[0]!, marks[1]!, marks[2]!];
    hops.forEach((m, i) => {
      const t = 0.3 + i * 0.09;
      const at = m.clone().setY(m.y + 0.2);
      s.at(t, () => {
        glint(s, at, { color: '#FFF6B8', size: 0.5, life: 0.22 });
        s.fx.sphere(at, { color: Y, radius: 0.16, duration: 0.16, mode: 'energy', intensity: 4, grow: 0.04 });
        streaks(s, at, [0, 1, 0], { color: [Y, '#FFFFFF'], count: 10, spread: [0.12, 0.05, 0.12], speed: [5, 9] });
        s.fx.light(at, { color: Y, intensity: 6.7, duration: 0.22, distance: 3.2 });
        if (i > 0) {
          const prev = hops[i - 1]!.clone().setY(hops[i - 1]!.y + 0.2);
          s.fx.beam(prev, at, { color: '#FFF0A0', width: 0.018, duration: 0.09, intensity: 3.1, attack: 0.01 });
        }
      });
    });
    // Rasengan in the hand that lands
    const ras = s.p(0.72, -0.62, 0.55);
    s.at(0.56, () => {
      s.fx.sphere(ras, { color: '#8FD3FF', radius: 0.14, duration: 0.45, mode: 'energy', intensity: 4, grow: 0.06 });
      burst(s, { count: 20, at: ras, ring: { radius: [0.14, 0.2], axis: 'z' }, velocity: { swirl: [3, 5], speed: [0, 0.2] }, life: [0.2, 0.4], size: [0.015, 0.03], color: ['#BFE9FF', '#FFFFFF'], drag: 0.5, shape: 'spark', stretch: 0.04, intensity: [2.4, 3.4] });
      s.fx.light(ras, { color: '#8FD3FF', intensity: 10, duration: 0.45, distance: 3 });
    });
    sfx(s, 0, 'card_whoosh', 0.35, 1.6);
    sfx(s, 0.3, 'ui_swap', 0.4, 1.3);
  },

  // Veldora Tempest — the Storm Dragon: a black-and-gold storm churns on the pedestal, his winged silhouette rears up
  // behind the slab with burning eyes, and the laugh: KWAHAHAHA!
  'veldora-tempest': (s) => {
    const G = '#E8B23A';
    s.at(0, () => {
      burst(s, { count: 16, at: onDisc(s, 0, -0.1, 0.1), ring: { radius: [0.6, 0.9] }, velocity: { swirl: [1.5, 2.5], speed: [0.1, 0.4] }, life: [0.8, 1.2], size: [0.22, 0.38], endScale: 1.8, color: ['#2B2F45', '#1E2030', '#3A3E58'], drag: 1, shape: 'smoke', blend: 'alpha', spin: [-1, 1], intensity: [0.35, 0.55] });
    });
    const dragon = emblem(s, drawStormDragon, { t: 0.04, w: 3.0, px: 512, where: 'behind', blend: 'alpha', hold: 0.6, pop: 0.22, ease: 'power3.out', drift: 1.08 });
    dragon.obj.position.copy(s.p(0, 0.45, -0.55));
    // the eyes ignite
    for (const sd of [-1, 1]) {
      s.at(0.22, () => glint(s, s.p(sd * 0.05, 1.38, -0.5), { color: '#FFD36A', size: 0.32, life: 0.45 }));
    }
    lamp(s, 0.22, s.p(0, 1.3, -0.3), G, 8, 0.6);
    // gold storm bolts raking down behind
    for (let i = 0; i < 5; i++) {
      const x = [-1.47, 1.36, -1.13, 0.93, -0.89][i]! + (s.rng() - 0.5) * 0.09;
      zap(s, 0.14 + i * 0.07, s.p(x * 1.08, 2.2, -0.78), onDisc(s, x * 0.92, -0.51 + s.rng() * 0.15, 0.02), { color: i % 2 ? G : '#FFE9B0', width: 0.013, jitter: 0.09, segments: 12, branches: 2, duration: 0.16, intensity: 3.1 });
    }
    s.at(0.3, () => s.fx.shake(0.16));
    word(s, 'KWAHAHAHA!', { t: 0.36, at: s.p(0.95, 0.95, 0.25), w: 1.05, fill: '#FFE7A8', stroke: '#2B2F45', italic: true, skew: -0.12, hold: 0.45, halo: G });
    sfx(s, 0, 'mythic_rumble', 0.35, 1.1);
    sfx(s, 0.14, 'mythic_thunder', 0.3, 1.3);
  },

  // Kishou Arima — the CCG's Reaper: his briefcase snaps open into Narukami, spitting forked blue lightning, then IXA
  // drives a wall of white spikes up through the pedestal.
  'kishou-arima': (s) => {
    const BL = '#6E9BFF';
    const caseAt = s.p(-0.9, -0.5, 0.3);
    const bc = group(s, caseAt);
    faceCam(s, bc, 0.08);
    bc.scale.setScalar(1.5);
    const shell = solidMat(s, '#C9CDD3', { metal: 0.9, rough: 0.3, emissive: '#22262C', emissiveIntensity: 0.4 });
    part(bc, new THREE.BoxGeometry(0.34, 0.22, 0.07), shell);
    part(bc, new THREE.TorusGeometry(0.045, 0.01, 6, 16, Math.PI), solidMat(s, '#1C1C20', { metal: 0.4, rough: 0.5 }), 0, 0.11, 0);
    const seam = part(bc, new THREE.PlaneGeometry(0.3, 0.01), glowMat(s, BL, { intensity: 3 }).material, 0, 0, 0.037);
    popIn(s, bc, 0, 0.12, 1.5);
    // latch, then it splits open with light
    s.tl.to(seam.scale, { y: 8, duration: 0.08, ease: 'power3.out' }, 0.14);
    const mouth = s.p(-0.9, -0.45, 0.38);
    const tips: readonly Pt[] = [
      [-2.4, 0.9],
      [-2.3, 0.1],
      [-2.0, 1.5],
    ];
    tips.forEach(([x, y], i) => {
      zap(s, 0.2 + i * 0.07, mouth, s.p(x, y, 0.3), { color: i === 1 ? '#BFD4FF' : BL, width: 0.016, jitter: 0.18, segments: 12, branches: 3, duration: 0.16, intensity: 6 });
    });
    s.at(0.2, () => {
      glint(s, mouth, { color: '#DDE7FF', size: 0.4 });
      sparks(s, mouth, { color: [BL, '#FFFFFF'], count: 16, dir: s.right.clone().negate(), cone: 0.8 });
      s.fx.light(mouth, { color: BL, intensity: 12, duration: 0.45, distance: 4 });
    });
    s.drop(bc, 0.62, 0.14);
    // IXA: defensive spike wall
    const spike = solidMat(s, '#E8EEF8', { metal: 0.7, rough: 0.2, emissive: '#3F63C8', emissiveIntensity: 0.7 });
    for (let i = 0; i < 6; i++) {
      const x = 0.28 + i * 0.13;
      const z = 0.55 - i * 0.06;
      const h = 0.35 + (i % 3) * 0.14 + s.rng() * 0.1;
      const geo = new THREE.ConeGeometry(0.035 + h * 0.04, h, 5);
      geo.translate(0, h / 2, 0);
      const base = onDisc(s, x, z, -0.01);
      const m = prop(s, geo, spike, base);
      m.rotation.set(0.2 - i * 0.03, 0, -0.25 + i * 0.04);
      m.scale.set(1, 0.001, 1);
      const t = 0.42 + i * 0.03;
      s.tl.to(m.scale, { y: 1, duration: 0.1, ease: 'back.out(2.4)' }, t);
      s.at(t, () => sparks(s, base, { color: ['#C8D8FF', '#FFFFFF'], count: 5, speed: [1, 2.5], cone: 0.7 }));
      s.tl.to(m.scale, { y: 0.001, duration: 0.15, ease: 'power2.in' }, 0.86 + i * 0.015);
      s.drop(m, 1.05, 0.06);
    }
    lamp(s, 0.45, onDisc(s, 0.6, 0.4, 0.4), '#9DB6FF', 8, 0.5);
    sfx(s, 0.14, 'ui_click', 0.4, 0.8);
    sfx(s, 0.42, 'vfx_slash', 0.35, 1.6);
  },

  // Touka Kirishima — her ukaku kagune flares off one shoulder like a crimson-violet flame wing and looses a volley
  // of crystallised shards.
  'touka-kirishima': (s) => {
    const wing = emblem(
      s,
      (c, w, h) => {
        const g = c.createLinearGradient(0, h, w, 0);
        g.addColorStop(0, 'rgba(198,40,40,0)');
        g.addColorStop(0.25, 'rgba(198,40,40,0.9)');
        g.addColorStop(0.65, 'rgba(140,80,200,0.95)');
        g.addColorStop(1, 'rgba(230,210,255,0.9)');
        glow(c, '#FF4A6A', 20, () => {
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(w * 0.08, h * 0.92);
          c.bezierCurveTo(w * 0.2, h * 0.5, w * 0.5, h * 0.2, w * 0.96, h * 0.04);
          for (let i = 0; i < 6; i++) {
            const u = i / 5;
            c.lineTo(w * (0.92 - u * 0.5), h * (0.2 + u * 0.55));
            c.lineTo(w * (0.8 - u * 0.5), h * (0.16 + u * 0.56));
          }
          c.closePath();
          c.fill();
        });
      },
      { t: 0, w: 1.4, px: 256, at: s.p(0.62, 0.42, -0.15), blend: 'add', hold: 0.42, pop: 0.12, ease: 'power3.out', drift: 1.1 },
    );
    s.tl.to(wing.mesh.rotation, { z: -0.12, duration: 0.07, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.1);
    lamp(s, 0.02, s.p(0.7, 0.4, 0.1), '#C62828', 8, 0.6);
    s.at(0.26, () => {
      const at = s.p(0.82, 0.48, 0.1);
      burst(s, { count: 18, at, spread: 0.12, velocity: { dir: s.right, cone: 0.35, speed: [6, 10] }, life: [0.18, 0.35], size: [0.05, 0.09], color: ['#FF4A5A', '#B58CFF', '#FFFFFF'], drag: 0.3, shape: 'shard', stretch: 0.12, spin: [-4, 4], intensity: [2.4, 3.4] });
      streaks(s, at, s.right, { color: ['#FF7A8A', '#FFFFFF'], count: 8, spread: [0.05, 0.25, 0.05] });
      s.fx.light(at, { color: '#FF4A6A', intensity: 10, duration: 0.3, distance: 4 });
    });
    sfx(s, 0.26, 'vfx_slash', 0.3, 1.8);
  },

  // Yasha — Asura's Wrath: a gold mantra wheel spins up behind the slab, three blue mirage-dashes cut around it, and
  // the BURST prompt closes in for the finishing blow.
  yasha: (s) => {
    const B = '#6E86FF';
    const wheel = emblem(s, drawMantraWheel, { t: 0, w: 2.0, px: 512, where: 'behind', blend: 'add', color: '#D9B45A', opacity: 0.9, hold: 0.62, spin: 1.6, pop: 0.2 });
    wheel.obj.position.copy(s.p(0, 0.1, -0.5));
    // mirage dashes
    const cuts: readonly (readonly [number, number, number])[] = [
      [-0.78, 0.45, 0.9],
      [0.8, -0.05, -0.8],
      [0.05, -0.92, 0.12],
    ];
    cuts.forEach(([x, y, a], i) => {
      const t = 0.12 + i * 0.1;
      const at = s.p(x, y, 0.3);
      s.at(t, () => {
        s.fx.slash(at, { color: i === 2 ? '#BFD0FF' : B, angle: a, length: 1.1, width: 0.06, duration: 0.14, intensity: 5 });
        streaks(s, at, s.p(x + Math.cos(a), y + Math.sin(a), 0.3).sub(at).normalize(), { color: [B, '#FFFFFF'], count: 8, spread: [0.1, 0.1, 0.05] });
        sparks(s, at, { color: ['#BFD0FF', '#FFFFFF'], count: 8 });
      });
    });
    lamp(s, 0.12, s.p(0.31, -0.2, -0.49), B, 6, 0.5);
    // BURST prompt: an outer timing ring closes on the button
    const pAt = s.p(0.98, 0.72, 0.25);
    const btn = sprite(s, {
      draw: (c, w) => {
        const m = w / 2;
        glow(c, '#9DB0FF', 14, () => {
          c.fillStyle = 'rgba(14,16,30,0.85)';
          c.beginPath();
          c.arc(m, m, m * 0.62, 0, TAU);
          c.fill();
          ring(c, m, m, m * 0.62, w * 0.03, '#FFFFFF');
        });
        text(c, 'BURST', { x: m, y: m, size: w * 0.15, font: 'display', fill: '#FFFFFF' });
      },
      w: 0.5,
      at: pAt,
      blend: 'alpha',
      opacity: 0,
    });
    const timer = sprite(s, { draw: (c, w) => ring(c, w / 2, w / 2, w * 0.46, w * 0.03, '#FFFFFF'), w: 1.2, at: pAt, blend: 'add', color: '#9DB0FF', opacity: 0 });
    popIn(s, btn.obj, 0.3, 0.12);
    s.tl.set([btn.mat, timer.mat], { opacity: 1 }, 0.3);
    s.tl.fromTo(timer.obj.scale, { x: 1, y: 1, z: 1 }, { x: 0.42, y: 0.42, z: 0.42, duration: 0.26, ease: 'power1.in', immediateRender: false }, 0.3);
    const T = 0.56;
    s.at(T, () => {
      s.fx.shockwave(pAt, { color: '#BFD0FF', radius: 0.55, duration: 0.3, facing: 'camera', intensity: 3, thickness: 0.12 });
      s.fx.shockwave(s.center, { color: B, radius: 1.5, duration: 0.45, facing: 'camera', intensity: 2, thickness: 0.06 });
      burst(s, { count: 24, at: pAt, spread: 0.05, velocity: { cone: Math.PI, speed: [2, 4.5] }, life: [0.2, 0.45], size: [0.02, 0.04], color: ['#BFD0FF', '#FFE3A0', '#FFFFFF'], drag: 2, shape: 'spark', stretch: 0.05, intensity: [2.4, 3.4] });
      s.fx.light(pAt, { color: B, intensity: 14, duration: 0.4, distance: 4 });
      s.fx.flash('#E6ECFF', 0.15, 0.2);
      s.fx.shake(0.22);
      s.fx.hitStop(0.04);
    });
    s.tl.to(btn.obj.scale, { x: 1.35, y: 1.35, z: 1.35, duration: 0.12, ease: 'power2.out' }, T);
    s.drop(btn.obj, T + 0.12, 0.14);
    s.drop(timer.obj, T, 0.04);
    sfx(s, 0.12, 'vfx_slash', 0.35, 1.5);
    sfx(s, T, 'clash_hit', 0.42, 1.15);
  },
  // Thor (God of War) — a swig from the mead horn, the Thurisaz rune flares on the pedestal and Mjölnir is thrown
  // around the slab in a crackling orbit before he calls it back.
  'thor-gow': (s) => {
    const CY = '#8FD8FF';
    // the mead horn, tipped back
    const horn = group(s, s.p(1.0, 0.42, 0.25));
    faceCam(s, horn, Math.PI - 0.55);
    part(horn, new THREE.ConeGeometry(0.085, 0.42, 16, 1, true), solidMat(s, '#D8C49A', { metal: 0.1, rough: 0.5, emissive: '#3A2E18', emissiveIntensity: 0.5 }));
    part(horn, new THREE.TorusGeometry(0.085, 0.014, 6, 20), solidMat(s, '#A68B5B', { metal: 0.9, rough: 0.3 }), 0, -0.2, 0).rotation.x = Math.PI / 2;
    popIn(s, horn, 0, 0.14);
    s.tl.to(horn.rotation, { z: horn.rotation.z + 0.7, duration: 0.18, ease: 'power2.inOut' }, 0.12);
    s.at(0.2, () => flakes(s, s.p(0.86, 0.6, 0.25), { shape: 'dot', color: ['#FFF6E0', '#F0D79A'], count: 12, spread: 0.06, size: [0.025, 0.05], speed: [0.6, 1.4], dir: [0, 1, 0], cone: 0.7, gravity: 3 }));
    s.drop(horn, 0.5, 0.15);
    // Thurisaz on the stone
    emblem(
      s,
      (c, w) => {
        const m = w / 2;
        glow(c, '#FF5A2A', 16, () => {
          ring(c, m, m, m * 0.92, w * 0.02, '#FFFFFF');
          ring(c, m, m, m * 0.76, w * 0.01, '#FFFFFF');
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = w * 0.035;
          c.beginPath();
          c.moveTo(m - w * 0.08, m - w * 0.26);
          c.lineTo(m - w * 0.08, m + w * 0.26);
          c.moveTo(m - w * 0.08, m - w * 0.14);
          c.lineTo(m + w * 0.1, m);
          c.lineTo(m - w * 0.08, m + w * 0.14);
          c.stroke();
          c.lineWidth = w * 0.012;
          for (let i = 0; i < 16; i++) {
            const a = (i / 16) * TAU;
            const cx = m + Math.cos(a) * m * 0.84;
            const cy = m + Math.sin(a) * m * 0.84;
            c.beginPath();
            c.moveTo(cx - w * 0.012, cy - w * 0.025);
            c.lineTo(cx - w * 0.012, cy + w * 0.025);
            c.lineTo(cx + w * 0.014, cy + (i % 2 ? -1 : 1) * w * 0.01);
            c.stroke();
          }
        });
      },
      { t: 0.14, at: onDisc(s, 0, 0.05, 0.012), where: 'floor', w: 1.8, px: 512, blend: 'add', color: '#FF7A4A', hold: 0.6, spin: -0.4, pop: 0.16 },
    );
    lamp(s, 0.14, onDisc(s, 0, 0.3, 0.3), '#FF6A3A', 8, 0.7);
    // Mjölnir: chunky head, short wrapped haft
    const ham = group(s);
    const iron = solidMat(s, '#5C6470', { metal: 0.9, rough: 0.35, emissive: '#10161E', emissiveIntensity: 0.5 });
    part(ham, new THREE.BoxGeometry(0.3, 0.16, 0.16), iron);
    part(ham, new THREE.BoxGeometry(0.32, 0.05, 0.17), solidMat(s, '#3A4048', { metal: 0.8, rough: 0.4 }));
    part(ham, new THREE.CylinderGeometry(0.025, 0.028, 0.26, 8), solidMat(s, '#4A2E1C', { metal: 0.1, rough: 0.8 }), 0, -0.2, 0);
    part(ham, new THREE.SphereGeometry(0.035, 10, 8), iron, 0, -0.34, 0);
    const hR = s.right.clone().setY(0).normalize();
    const hF = s.toCam.clone().setY(0).normalize();
    const T0 = 0.26;
    const DUR = 0.5;
    popIn(s, ham, T0, 0.06, 1.45);
    orbit(s, [ham], { t: T0, dur: DUR, radius: [1.15, 0.95], speed: 13, center: onDisc(s, 0, 0, 0.55), axisA: hR, axisB: hF, phase: Math.PI, face: true });
    trailFor(s, ham, T0, T0 + DUR, { color: CY, width: 0.1, length: 16, intensity: 2.2 });
    for (let i = 0; i < 5; i++) {
      s.at(T0 + 0.05 + i * 0.09, () => {
        const a = ham.position.clone();
        s.fx.bolt(a, a.clone().setY(s.disc.y + 0.02), { color: i % 2 ? CY : '#FFFFFF', width: 0.01, jitter: 0.25, segments: 7, branches: 1, duration: 0.1, intensity: 6 });
        sparks(s, a.clone().setY(s.disc.y + 0.03), { color: [CY, '#FFFFFF'], count: 6, speed: [1, 2.4] });
      });
    }
    // recalled: up and out
    s.tl.to(ham.position, { y: '+=2.4', duration: 0.18, ease: 'power3.in' }, T0 + DUR);
    s.drop(ham, T0 + DUR + 0.2, 0.05);
    s.at(T0 + DUR, () => {
      s.fx.light(onDisc(s, 0, 0.4, 0.6), { color: CY, intensity: 12, duration: 0.4, distance: 5 });
      s.fx.shake(0.15);
    });
    sfx(s, T0, 'card_whoosh', 0.4, 0.8);
    sfx(s, T0 + 0.2, 'mythic_thunder', 0.3, 1.2);
  },

  // Ky Kiske — "Stun Edge!": a thrust of the Thunderseal looses a blade of lightning that skims off across the table,
  // then the Holy Order's cross gleams behind him.
  'ky-kiske': (s) => {
    const B = '#9FD0FF';
    const from = s.p(-0.62, -0.28, 0.35);
    s.at(0, () => {
      s.fx.slash(s.p(-0.75, -0.28, 0.35), { color: '#E6F2FF', angle: 0, length: 0.7, width: 0.04, duration: 0.12, intensity: 5 });
      glint(s, from, { color: '#FFF6C0', size: 0.35 });
    });
    const edge = sprite(s, {
      draw: (c, w, h) => {
        glow(c, '#FFFFFF', 14, () => {
          upoly(c, w, h, [
            [0.02, 0.5],
            [0.3, 0.18],
            [0.42, 0.38],
            [0.7, 0.12],
            [0.98, 0.5],
            [0.7, 0.88],
            [0.42, 0.62],
            [0.3, 0.82],
          ], { fill: '#FFFFFF' });
        });
      },
      w: 0.6,
      aspect: 0.5,
      at: from,
      blend: 'add',
      color: B,
      opacity: 0,
    });
    s.tl.set(edge.mat, { opacity: 1 }, 0.06);
    moveTo(s, edge.obj, s.p(-3.4, -0.32, 0.4), 0.06, 0.3, 'power1.in');
    trailFor(s, edge.obj, 0.06, 0.36, { color: B, width: 0.12, length: 12, intensity: 2.4 });
    for (let i = 0; i < 4; i++) {
      s.at(0.08 + i * 0.05, () => {
        const a = edge.obj.position.clone();
        s.fx.bolt(a, a.clone().addScaledVector(s.up, (s.rng() - 0.5) * 0.5).addScaledVector(s.right, 0.25), { color: B, width: 0.006, jitter: 0.3, segments: 5, branches: 0, duration: 0.08, intensity: 5 });
      });
    }
    s.drop(edge.obj, 0.36, 0.05);
    lamp(s, 0.06, from, B, 10, 0.4);
    // the Holy Order cross
    const cross = emblem(
      s,
      (c, w, h) => {
        glow(c, '#FFE066', 18, () => {
          const t = w * 0.13;
          poly(c, [
            [w / 2 - t, h * 0.04],
            [w / 2 + t, h * 0.04],
            [w / 2 + t * 0.55, h * 0.3],
            [w * 0.82, h * 0.25],
            [w * 0.82, h * 0.39],
            [w / 2 + t * 0.55, h * 0.34],
            [w / 2 + t * 0.9, h * 0.96],
            [w / 2 - t * 0.9, h * 0.96],
            [w / 2 - t * 0.55, h * 0.34],
            [w * 0.18, h * 0.39],
            [w * 0.18, h * 0.25],
            [w / 2 - t * 0.55, h * 0.3],
          ], { fill: '#FFFFFF' });
        });
      },
      { t: 0.3, w: 0.62, aspect: 1.5, px: 256, blend: 'add', color: '#FFF2B0', opacity: 0.95, hold: 0.45, pop: 0.18, drift: 1.06 },
    );
    cross.obj.position.copy(s.p(0.98, 0.42, -0.05));
    lamp(s, 0.3, s.p(0.95, 0.45, 0.2), '#FFE066', 7, 0.6);
    sfx(s, 0.04, 'card_whoosh', 0.35, 1.5);
    sfx(s, 0.3, 'rarity_rare', 0.3, 1.2);
  },

  // Genichiro Ashina — a volley from his longbow thuds into the pedestal, then the Lightning of Tomoe: he catches the
  // sky's bolt on his blade under the red mitsudomoe and hurls it back down.
  'genichiro-ashina': (s) => {
    const shaft = solidMat(s, '#5A3E26', { metal: 0.05, rough: 0.8 });
    const tipM = solidMat(s, '#9AA0A8', { metal: 0.9, rough: 0.3 });
    const flet = solidMat(s, '#E8E2D6', { metal: 0, rough: 0.9 });
    for (let i = 0; i < 3; i++) {
      const a = group(s);
      a.scale.setScalar(1.7);
      part(a, new THREE.CylinderGeometry(0.008, 0.008, 0.5, 6), shaft, 0, 0.25, 0);
      part(a, new THREE.ConeGeometry(0.02, 0.07, 4), tipM, 0, -0.03, 0).rotation.x = Math.PI;
      for (const r of [0, Math.PI / 2]) {
        const f = part(a, new THREE.PlaneGeometry(0.05, 0.1), flet, 0, 0.45, 0);
        f.rotation.y = r;
      }
      const from = s.p(-2.4, 1.9, -0.3 + i * 0.1);
      const land = onDisc(s, 0.55 + i * 0.17, 0.25 - i * 0.22, 0.04);
      aimY(a, from.clone().sub(land), s.toCam);
      const t = i * 0.06;
      fly(s, a, { from, to: land, t, dur: 0.12, ease: 'none' });
      s.at(t + 0.12, () => {
        sparks(s, land, { color: ['#FFD9A0', '#FFFFFF'], count: 6, speed: [0.8, 2] });
        smoke(s, land, { count: 2, size: [0.06, 0.12], rise: [0.05, 0.2] });
      });
      s.tl.to(a.rotation, { z: '+=0.06', duration: 0.04, yoyo: true, repeat: 3, ease: 'sine.inOut' }, t + 0.12);
      s.drop(a, 0.95, 0.15);
    }
    // the mitsudomoe
    const tomoe = emblem(
      s,
      (c, w) => {
        const m = w / 2;
        glow(c, '#FF3A2A', 14, () => {
          for (let i = 0; i < 3; i++) {
            const a = (i * TAU) / 3;
            const hx = m + Math.cos(a) * m * 0.38;
            const hy = m + Math.sin(a) * m * 0.38;
            c.fillStyle = '#FFFFFF';
            c.beginPath();
            c.arc(hx, hy, m * 0.3, 0, TAU);
            c.fill();
            c.beginPath();
            c.arc(m, m, m * 0.86, a - 0.2, a + 1.7);
            c.arc(m, m, m * 0.62, a + 1.7, a + 0.6, true);
            c.closePath();
            c.fill();
          }
        });
      },
      { t: 0.28, w: 0.7, px: 256, blend: 'add', color: '#FF4A3A', opacity: 0.9, hold: 0.42, spin: 3, pop: 0.16 },
    );
    tomoe.obj.position.copy(s.p(-0.95, 1.25, -0.2));
    // catch and throw
    const blade = s.p(-0.82, 0.92, -0.26);
    s.at(0.34, () => {
      s.fx.bolt(s.p(-0.9, 3.4, 0), blade, { color: '#FFE08A', width: 0.025, jitter: 0.12, segments: 12, branches: 2, duration: 0.2, intensity: 6 });
      s.fx.slash(s.p(-0.82, 0.68, 0.2), { color: '#FFE9B0', angle: Math.PI / 2 - 0.2, length: 0.55, width: 0.03, duration: 0.24, intensity: 5 });
      glint(s, blade, { color: '#FFF2C0', size: 0.45 });
      s.fx.light(blade, { color: '#FFD27A', intensity: 10, duration: 0.3, distance: 4 });
    });
    const hit = onDisc(s, 0.78, -0.17, 0.02);
    s.at(0.52, () => {
      s.fx.bolt(blade, hit, { color: '#FFE08A', width: 0.024, jitter: 0.14, segments: 12, branches: 3, duration: 0.22, intensity: 4.1 });
      s.fx.shockwave(hit, { color: '#FFC94A', radius: 0.6, duration: 0.35, facing: 'y', intensity: 2.5, thickness: 0.12 });
      sparks(s, hit, { color: ['#FFE08A', '#FFFFFF'], count: 18, speed: [2, 4.5] });
      s.fx.light(hit, { color: '#FFC94A', intensity: 14, duration: 0.4, distance: 4 });
      s.fx.flash('#FFF0C8', 0.12, 0.2);
      s.fx.shake(0.18);
    });
    sfx(s, 0, 'card_whoosh', 0.3, 1.8);
    sfx(s, 0.52, 'mythic_thunder', 0.35, 1.1);
  },

  // Jin Kazama — the Devil Gene's black tattoo burns up his arm, Heat Burst detonates in blue lightning around the slab,
  // and a Heat Smash lands with a red-and-blue crack.
  'jin-kazama': (s) => {
    const R = '#D32F2F';
    const B = '#4FC3F7';
    const tat = emblem(
      s,
      (c, w, h) => {
        glow(c, '#FF2A2A', 16, () => {
          c.fillStyle = '#0C0C10';
          c.strokeStyle = '#0C0C10';
          c.lineCap = 'round';
          // tribal flames curling off a spine
          c.lineWidth = w * 0.11;
          c.beginPath();
          c.moveTo(w * 0.5, h * 0.95);
          c.bezierCurveTo(w * 0.42, h * 0.7, w * 0.6, h * 0.45, w * 0.5, h * 0.05);
          c.stroke();
          for (let i = 0; i < 5; i++) {
            const y = h * (0.82 - i * 0.16);
            const sd = i % 2 ? 1 : -1;
            c.beginPath();
            c.moveTo(w * 0.5, y + h * 0.04);
            c.quadraticCurveTo(w * (0.5 + sd * 0.5), y + h * 0.02, w * (0.5 + sd * 0.4), y - h * 0.16);
            c.quadraticCurveTo(w * (0.5 + sd * 0.22), y - h * 0.06, w * 0.5, y - h * 0.06);
            c.fill();
          }
        });
      },
      { t: 0, w: 0.75, aspect: 1.8, px: 256, at: s.p(-1.0, 0.15, 0.15), blend: 'alpha', hold: 0.5, pop: 0.14 },
    );
    s.tl.fromTo(tat.obj.position, { y: tat.obj.position.y - 0.15 }, { y: tat.obj.position.y, duration: 0.3, ease: 'power2.out', immediateRender: false }, 0);
    lamp(s, 0.02, s.p(-0.95, 0.15, 0.35), R, 7, 0.5);
    // Heat Burst
    const HB = 0.24;
    s.at(HB, () => {
      s.fx.sphere(s.center, { color: B, radius: 1.05, duration: 0.42, mode: 'shell', intensity: 1.45, grow: 0.16 });
      s.fx.shockwave(s.center, { color: '#BFEAFF', radius: 1.6, duration: 0.42, facing: 'camera', intensity: 2.6, thickness: 0.07 });
      s.fx.light(s.p(0.3, 0, -0.42), { color: B, intensity: 8, duration: 0.5, distance: 5 });
      s.fx.flash('#D8F2FF', 0.14, 0.2);
    });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + 0.2;
      zap(s, HB + i * 0.02, s.p(Math.cos(a) * 0.55, Math.sin(a) * 0.85, 0.1), s.p(Math.cos(a) * 1.15, Math.sin(a) * 1.35, 0.1), { color: i % 2 ? B : '#FFFFFF', width: 0.008, jitter: 0.3, segments: 6, branches: 1, duration: 0.12, intensity: 6 });
    }
    // Heat Smash
    const hit = s.p(0.88, -0.4, 0.32);
    s.at(0.56, () => {
      s.fx.slash(s.p(0.82, -0.55, 0.32), { color: R, angle: 1.0, length: 0.95, width: 0.08, duration: 0.16, intensity: 5, curve: 0.12 });
      burst(s, { count: 22, at: hit, spread: 0.03, velocity: { cone: Math.PI, speed: [2, 5] }, life: [0.12, 0.3], size: [0.02, 0.05], color: [B, R, '#FFFFFF'], gravity: 2, drag: 2, shape: 'shard', spin: [-10, 10], intensity: [2.6, 3.6] });
      s.fx.shockwave(hit, { color: '#FFB0A0', radius: 0.5, duration: 0.25, facing: 'camera', intensity: 3, thickness: 0.12 });
      glint(s, hit, { color: '#FFFFFF', size: 0.5 });
      s.fx.light(hit, { color: R, intensity: 9, duration: 0.35, distance: 4 });
      s.fx.shake(0.22);
      s.fx.hitStop(0.04);
    });
    sfx(s, HB, 'mythic_charge', 0.3, 1.4);
    sfx(s, 0.56, 'clash_hit', 0.42, 1.0);
  },

  // Yennefer of Vengerberg — a violet portal tears open beside the slab in a gust of lilac (and gooseberries), a bolt
  // of her lightning leaps from it, and the obsidian star on its velvet ribbon swings into the light.
  'yennefer-di-vengerberg': (s) => {
    const V = '#B06AFF';
    const at = s.p(-1.0, 0.05, 0.15);
    const portal = emblem(
      s,
      (c, w) => {
        const m = w / 2;
        radial(c, m, m, m * 0.6, [
          [0, 'rgba(10,0,20,0.95)'],
          [0.7, 'rgba(40,0,70,0.7)'],
          [1, 'rgba(40,0,70,0)'],
        ]);
        glow(c, '#C99BFF', 14, () => {
          c.strokeStyle = '#FFFFFF';
          for (let k = 0; k < 5; k++) {
            c.lineWidth = w * (0.02 - k * 0.002);
            c.beginPath();
            for (let i = 0; i <= 40; i++) {
              const u = i / 40;
              const a = (k / 5) * TAU + u * 4.2;
              const r = m * (0.92 - u * 0.62);
              if (i) c.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
              else c.moveTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
            }
            c.stroke();
          }
        });
      },
      { t: 0, at, w: 0.95, px: 256, blend: 'add', color: V, hold: 0.62, spin: -5, pop: 0.2, ease: 'power3.out' },
    );
    portal.obj.scale.y = 1.3;
    s.at(0.08, () => flakes(s, at, { shape: 'feather', color: ['#C8A2E8', '#E8D8F5', '#7A4AA8'], count: 18, spread: 0.2, size: [0.035, 0.06], speed: [0.6, 1.6], dir: s.right, cone: 0.9, gravity: 0.6 }));
    lamp(s, 0.04, at, V, 10, 0.7);
    s.at(0.22, () => {
      s.fx.bolt(at, onDisc(s, -0.55, 0.45, 0.02), { color: '#D7B8FF', width: 0.018, jitter: 0.2, segments: 10, branches: 2, duration: 0.18, intensity: 6 });
      sparks(s, onDisc(s, -0.55, 0.45, 0.03), { color: [V, '#FFFFFF'], count: 12 });
    });
    // the obsidian star
    const pend = group(s, s.p(0.92, 1.12, 0.2));
    faceCam(s, pend);
    part(pend, new THREE.BoxGeometry(0.012, 0.36, 0.004), solidMat(s, '#141018', { metal: 0.1, rough: 0.9 }), 0, -0.18, 0);
    const star = part(pend, shapeGeo(starShape(0.12, 0.05, 8), 0.025, 0.006), solidMat(s, '#1A1222', { metal: 0.6, rough: 0.12, emissive: '#7A44C8', emissiveIntensity: 1.1 }), 0, -0.4, 0);
    part(pend, new THREE.OctahedronGeometry(0.03, 0), solidMat(s, '#E8F0FF', { metal: 0.3, rough: 0.05, emissive: '#8090B0', emissiveIntensity: 0.8 }), 0, -0.4, 0.02);
    popIn(s, pend, 0.24, 0.16, 1.6);
    s.tl.fromTo(pend.rotation, { z: pend.rotation.z + 0.5 }, { z: pend.rotation.z, duration: 0.6, ease: 'elastic.out(1, 0.35)', immediateRender: false }, 0.24);
    s.tl.to(star.rotation, { y: TAU, duration: 0.6, ease: 'power2.out' }, 0.24);
    lamp(s, 0.26, s.p(0.92, 0.55, 0.5), '#E8E3D9', 7, 0.6);
    s.at(0.44, () => glint(s, s.p(0.92, 0.48, 0.3), { color: '#FFFFFF', size: 0.45 }));
    s.drop(pend, 0.9, 0.18);
    sfx(s, 0, 'mythic_portal', 0.35, 1.2);
    sfx(s, 0.44, 'rarity_rare', 0.25, 1.4);
  },

  // Wasp — Janet shrinks to a glowing speck on buzzing wings, zig-zags round the slab and lands two "Wasp's Sting"
  // bio-electric blasts.
  wasp: (s) => {
    const Y = '#FFD23A';
    const bug = group(s);
    s.billboard(bug);
    part(bug, new THREE.SphereGeometry(0.05, 10, 8), glowMat(s, '#FFF4C0', { intensity: 4 }).material);
    const wingMat = spriteMat(
      s,
      canvasTex(s, (c, w, h) => {
        c.fillStyle = 'rgba(220,240,255,0.85)';
        c.beginPath();
        c.ellipse(w * 0.3, h * 0.45, w * 0.26, h * 0.18, -0.5, 0, TAU);
        c.ellipse(w * 0.7, h * 0.45, w * 0.26, h * 0.18, 0.5, 0, TAU);
        c.fill();
      }, 128, 0.6),
      { blend: 'add', color: '#FFFFFF' },
    );
    const wings = part(bug, new THREE.PlaneGeometry(0.4, 0.24), wingMat, 0, 0.045, -0.01);
    s.tl.to(wings.scale, { y: 0.2, duration: 0.03, yoyo: true, repeat: 15, ease: 'none' }, 0);
    const pts = [s.p(-1.1, 0.9, 0.3), s.p(-0.7, 0.2, 0.35), s.p(-0.95, -0.4, 0.3), s.p(0.85, 0.7, 0.3), s.p(0.7, 0.0, 0.35), s.p(0.95, -0.35, 0.3)];
    const D = 0.46;
    along(s, bug, pts, 0, D, 'power1.inOut');
    trailFor(s, bug, 0, D, { color: Y, width: 0.035, length: 14, intensity: 2 });
    const last = pts[pts.length - 1]!;
    for (let i = 0; i < 2; i++) {
      const tgt = onDisc(s, 0.35 + i * 0.35, 0.45 - i * 0.25, 0.02);
      s.at(D + i * 0.1, () => {
        s.fx.bolt(last, tgt, { color: Y, width: 0.012, jitter: 0.18, segments: 8, branches: 1, duration: 0.12, intensity: 6 });
        sparks(s, tgt, { color: [Y, '#FFFFFF'], count: 10 });
        s.fx.light(tgt, { color: Y, intensity: 9, duration: 0.3, distance: 3 });
      });
    }
    s.drop(bug, D + 0.25, 0.12);
    sfx(s, 0, 'mythic_charge', 0.2, 2.2);
    sfx(s, D, 'vfx_lightning', 0.3, 1.6);
  },

  // Miles Morales — his spider emblem is sprayed beside the slab Brooklyn-style (red drips and all), then a Venom
  // Strike pops off the other side in yellow bio-electricity.
  'miles-morales': (s) => {
    const RED = '#E0141E';
    const tagAt = s.p(-1.0, 0.25, -0.05);
    for (let i = 0; i < 4; i++) {
      s.at(i * 0.05, () => smoke(s, s.p(-1.0 + (i - 1.5) * 0.12, 0.3 - i * 0.05, 0.05), { count: 3, color: ['#1A1A1A', '#B0141C'], size: [0.06, 0.12], rise: [0.05, 0.2], opacity: [0.25, 0.4] }));
    }
    emblem(
      s,
      (c, w, h) => {
        const m = w / 2;
        // red spray splatter with drips
        radial(c, m, h * 0.42, w * 0.46, [
          [0, 'rgba(224,20,30,0.85)'],
          [0.75, 'rgba(224,20,30,0.55)'],
          [1, 'rgba(224,20,30,0)'],
        ]);
        c.strokeStyle = 'rgba(200,16,24,0.9)';
        c.lineWidth = w * 0.025;
        for (const [x, l] of [[0.34, 0.3], [0.5, 0.42], [0.62, 0.22], [0.72, 0.34]] as const) {
          c.beginPath();
          c.moveTo(w * x, h * 0.6);
          c.lineTo(w * x, h * (0.6 + l * 0.6));
          c.stroke();
        }
        // the spider
        c.fillStyle = '#0B0B0C';
        c.beginPath();
        c.ellipse(m, h * 0.34, w * 0.05, h * 0.06, 0, 0, TAU);
        c.ellipse(m, h * 0.47, w * 0.075, h * 0.1, 0, 0, TAU);
        c.fill();
        c.strokeStyle = '#0B0B0C';
        c.lineWidth = w * 0.03;
        for (const sd of [-1, 1]) {
          for (let i = 0; i < 4; i++) {
            const y0 = h * (0.36 + i * 0.05);
            c.beginPath();
            c.moveTo(m, y0);
            c.lineTo(m + sd * w * 0.18, y0 + h * (i < 2 ? -0.1 + i * 0.05 : 0.02 + (i - 2) * 0.06));
            c.lineTo(m + sd * w * (0.26 - i * 0.02), y0 + h * (i < 2 ? -0.02 + i * 0.06 : 0.14 + (i - 2) * 0.08));
            c.stroke();
          }
        }
      },
      { t: 0.04, at: tagAt, w: 0.85, aspect: 1.1, px: 256, blend: 'alpha', hold: 0.6, pop: 0.14, ease: 'power2.out' },
    );
    lamp(s, 0.04, s.p(-0.95, 0.25, 0.25), RED, 6, 0.5);
    // Venom Strike
    const hit = s.p(0.9, -0.38, 0.32);
    s.at(0.36, () => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + s.rng();
        s.fx.bolt(hit, s.p(0.9 + Math.cos(a) * 0.45, -0.38 + Math.sin(a) * 0.45, 0.32), { color: i % 2 ? '#FFE14A' : '#BFF3FF', width: 0.01, jitter: 0.3, segments: 6, branches: 1, duration: 0.12, intensity: 6 });
      }
      s.fx.shockwave(hit, { color: '#FFE88A', radius: 0.6, duration: 0.3, facing: 'camera', intensity: 3, thickness: 0.1 });
      streaks(s, hit, s.right, { color: ['#FFE14A', '#FFFFFF'], count: 12, spread: [0.05, 0.25, 0.08] });
      glint(s, hit, { color: '#FFF6C0', size: 0.5 });
      s.fx.light(hit, { color: '#FFD23A', intensity: 14, duration: 0.4, distance: 4 });
      s.fx.shake(0.2);
    });
    sfx(s, 0, 'vfx_stealth', 0.3, 1.6);
    sfx(s, 0.36, 'mythic_punch', 0.4, 1.3);
  },

  // Starlight — she drinks the light in: sparks from every lamp around stream into her hands... and she gives it back
  // as a blinding white-gold blast.
  starlight: (s) => {
    const G = '#FFD54A';
    const hand = s.p(0.86, -0.18, 0.35);
    const srcs = [s.p(1.9, 1.2, -0.3), s.p(1.6, -0.9, 0.2), s.p(0.3, 1.5, -0.2), s.p(1.9, 0.3, 0.3), s.p(-0.4, 1.3, -0.3), s.p(1.4, 1.6, 0)];
    srcs.forEach((from, i) => {
      const o = prop(s, new THREE.SphereGeometry(0.03, 8, 6), glowMat(s, i % 2 ? '#FFFFFF' : G, { intensity: 4 }).material);
      const t = i * 0.025;
      fly(s, o, { from, to: hand, t, dur: 0.22, arc: 0.1, ease: 'power2.in', trail: { color: '#FFF1B0', width: 0.025, length: 8 } });
      s.drop(o, t + 0.22, 0.03);
    });
    s.at(0.08, () => s.fx.sphere(hand, { color: '#FFF4C8', radius: 0.12, duration: 0.3, mode: 'energy', intensity: 4, grow: 0.22 }));
    const T = 0.34;
    s.at(T, () => {
      s.fx.sphere(hand, { color: '#FFFFFF', radius: 0.21, duration: 0.27, mode: 'energy', intensity: 3.1, grow: 0.05 });
      s.fx.beam(hand, s.p(3.8, -0.1, 0.4), { color: '#FFF0B0', width: 0.15, duration: 0.27, intensity: 3.55, attack: 0.02 });
      glint(s, hand, { color: '#FFFFFF', size: 0.45, life: 0.31 });
      burst(s, { count: 22, at: hand, spread: 0.05, velocity: { cone: Math.PI, speed: [1.5, 3.5] }, life: [0.3, 0.6], size: [0.025, 0.045], color: [G, '#FFFFFF'], drag: 1.5, shape: 'star', intensity: [2.4, 3.4] });
      s.fx.light(hand, { color: '#FFF4D0', intensity: 6.3, duration: 0.39, distance: 2.8 });
      s.fx.flash('#FFF8E0', 0.032, 0.12);
      s.fx.shake(0.15);
    });
    sfx(s, 0, 'mythic_charge', 0.3, 1.5);
    sfx(s, T, 'mythic_laser', 0.35, 1.4);
  },

  // Storm — the weather answers: thunderheads boil over the slab, rain lashes down, a ring of wind tears round the
  // pedestal and she drops three bolts in a row.
  tempesta: (s) => {
    const W = '#DCE8FF';
    s.at(0, () => {
      burst(s, { count: 20, at: s.p(0, 1.45, -0.25), spread: [1.2, 0.12, 0.3], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.1, 0.35] }, life: [0.9, 1.2], size: [0.3, 0.5], endScale: 1.6, color: ['#3A4050', '#2A2F3C', '#505868'], drag: 1.5, shape: 'smoke', blend: 'alpha', spin: [-0.6, 0.6], intensity: [0.5, 0.7] });
    });
    // rain
    for (let i = 0; i < 4; i++) {
      s.at(0.1 + i * 0.1, () => {
        for (const sd of [-1, 1]) streaks(s, s.p(sd * 0.95, 0.5, 0.1), [0, -1, 0], { color: ['#AFC8FF', W], count: 8, spread: [0.35, 0.4, 0.3], speed: [7, 10], life: [0.1, 0.18] });
      });
    }
    // wind
    s.at(0.05, () => {
      burst(s, { count: 30, at: onDisc(s, 0, 0, 0.2), ring: { radius: [0.85, 1.05] }, velocity: { swirl: [4, 6], speed: [0.1, 0.4], dir: [0, 1, 0], cone: 0.3 }, life: [0.5, 0.8], size: [0.02, 0.035], color: [W, '#FFFFFF'], drag: 0.4, shape: 'spark', stretch: 0.09, intensity: [1.8, 2.6] });
    });
    // three strikes
    const hits = [onDisc(s, -1.02, 0, 0.02), onDisc(s, 1.04, -0.19, 0.02), onDisc(s, -0.78, -0.73, 0.02)];
    hits.forEach((h, i) => {
      const t = 0.24 + i * 0.11;
      s.at(t, () => {
        const from = h.clone().setY(h.y + 3.2).addScaledVector(s.right, i === 1 ? 0.43 : -0.39);
        s.fx.bolt(from, h, { color: i === 1 ? '#C3EEFF' : '#86B5FF', width: 0.022, jitter: 0.09, segments: 14, branches: 2, duration: 0.18, intensity: 3.1 });
        s.fx.shockwave(h, { color: W, radius: 0.5, duration: 0.3, facing: 'y', intensity: 2.5, thickness: 0.12 });
        sparks(s, h, { color: [W, '#FFFFFF'], count: 14 });
        s.fx.light(h, { color: '#8AB8FF', intensity: 6, duration: 0.29, distance: 3.4 });
        if (i === 2) {
          s.fx.flash('#A6CFFF', 0.06, 0.15);
          s.fx.shake(0.22);
        }
      });
    });
    sfx(s, 0, 'card_whoosh', 0.3, 0.6);
    sfx(s, 0.24, 'mythic_thunder', 0.45, 1.0);
  },
};

export default SET;
