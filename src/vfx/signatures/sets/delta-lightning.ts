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
  fly,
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
import { miniature, parts, strand } from './miniature';
import { drape } from '../../entrances/epic/cloth';
import { hand } from './hand';
import { webbedWing } from './webbedWing';
import { baseball } from './baseball';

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

/** Draw the asymmetrical yumi before the landing. The nock, string and
 * the three releases use the same draw distance, including the recoil. */
function ashinaVolley(s: Sig) {
  const grip = s.p(s.fit(-1.031, -0.83), 0.348, -0.337);
  const yumi = group(s, grip);
  faceCam(s, yumi, -0.484);
  const bamboo = parts(s, yumi);
  const bronze = '*#C19352', cord = '#883F28';
  const string = solidMat(s, '#DDC897', { metal: 0.12, emissive: '#F3DA8B', emissiveIntensity: 0.523 });
  const horn = solidMat(s, '#7C4928', { metal: 0.16, rough: 0.337, emissive: '#C4732B', emissiveIntensity: 0.437 });
  const sinew = solidMat(s, '#352423', { metal: 0.153, rough: 0.543, emissive: '#533737', emissiveIntensity: 0.473 });
  const draw = { distance: 0.105 };
  const nock = new THREE.Vector3();
  const bend = [-1, 1].map(d => {
    const form = strand(s, yumi, horn, 24), dark = strand(s, yumi, sinew, 24), thread = strand(s, yumi, string, 1);
    const binding = new THREE.Group();
    yumi.add(binding);
    bamboo.rod(bronze, [0, -0.031, 0], [0, 0.024, 0], 0.044, 0.039, binding);
    return () => {
      for (let k = 0; k <= 24; k++) {
        const f = k / 24;
        const x = 0.093 * Math.sin(2.236 * Math.PI * f) - 0.273 * f * f - 0.524 * draw.distance * f * f;
        const y = f * (d > 0 ? 1.074 : -0.572) * (1 - 0.245 * draw.distance * f);
        form.pts[k]!.set(x, y, 0);
        dark.pts[k]!.set(x - 0.024, y, -0.011);
      }
      form.bend(0.029);
      dark.bend(0.019);
      binding.position.copy(form.pts[24]!);
      thread.pts[0]!.copy(binding.position);
      thread.pts[1]!.set(-draw.distance - 0.14, 0.049, 0.004);
      thread.bend(0.006);
    };
  });
  const flex = () => {
    for (const update of bend) update();
    yumi.localToWorld(nock.set(-draw.distance - 0.14, 0.049, 0.004));
  };
  bamboo.rod('#3C2425', [0, -0.184, 0], [0, 0.112, 0], 0.051);
  for (let j = 0; j < 8; j++) bamboo.ring(j % 3 === 0 ? bronze : cord, [0, -0.177 + j * 0.041, 0], 0.053, 0.009).rotation.x = 1.516;
  popIn(s, yumi, 0.107, 0.219, s.fit(1.052, 0.842), 'power2.out');
  flex();
  s.tl.to(draw, { distance: 0.476, duration: 0.234, ease: 'sine.inOut', onUpdate: flex }, 0.286);
  for (let i = 0; i < 3; i++) {
    const release = 0.56 + i * 0.06;
    const a = group(s);
    const arrow = parts(s, a);
    const length = s.fit(0.91, 0.778);
    arrow.rod('#CDA064', [0, 0, 0], [0, length, 0], 0.014);
    arrow.rod('*#B8C6D3', [0, 0.124, 0], [0, -0.027, 0], 0.038, 0.001);
    for (const d of [-1, 1]) arrow.ball('#F0DBC1', [d * 0.021, length - 0.098, 0], [0.028, 0.133, 0.014]).rotation.z = -d * 0.124;
    const land = onDisc(s, 0.589 + i * 0.143, 0.281 - i * 0.224, 0.04);
    const origin = new THREE.Vector3();
    const tangent = new THREE.Vector3();
    const state = { f: 0 };
    a.visible = false;
    const align = () => {
      tangent.subVectors(nock, land).normalize();
      aimY(a, tangent, s.toCam);
      origin.copy(nock).addScaledVector(tangent, -length);
      a.position.copy(origin);
    };
    s.at(0.241 + 0.12 * i, () => { a.visible = true; });
    s.tl.to(draw, { distance: 0.064, duration: 0.038, ease: 'power1.in', onUpdate: flex }, release - 0.038);
    if (i < 2) s.tl.to(draw, { distance: 0.288, duration: 0.021, ease: 'sine.out', onUpdate: flex }, release);
    s.tl.to({}, { duration: release - 0.207, onUpdate: align }, 0.207);
    s.tl.to(state, { f: 1, duration: 0.12, ease: 'none', onUpdate() {
      a.position.lerpVectors(origin, land, state.f);
    } }, release);
    s.at(release + 0.12, () => {
      sparks(s, land, { color: ['#FFD9A0', '#FFFFFF'], count: 6, speed: [0.8, 2] });
      smoke(s, land, { count: 2, size: [0.06, 0.12], rise: [0.05, 0.2] });
    });
    s.tl.to(a.rotation, { z: '+=0.073', duration: 0.047, yoyo: true, repeat: 3, ease: 'sine.inOut' }, release + 0.12);
    s.drop(a, 1.319, 0.187);
  }
  s.tl.to(draw, { distance: 0.101, duration: 0.116, ease: 'elastic.out(1,0.42)', onUpdate: flex }, 0.682);
  s.drop(yumi, 0.692, 0.141);
}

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
    const relief = solidMat(s, '#FFDD83', { metal: 0.81, rough: 0.31, emissive: '#895B19' });
    for (const sign of [-1, 1]) {
      part(face, new THREE.TorusGeometry(0.085, 0.0045, 6, 32), relief, 0, sign * 0.009, 0).rotation.x = Math.PI / 2;
      part(face, new THREE.BoxGeometry(0.014, 0.007, 0.105), relief, 0, sign * 0.009, 0);
      part(face, new THREE.BoxGeometry(0.047, 0.007, 0.014), relief, 0, sign * 0.009, 0.052);
      part(face, new THREE.BoxGeometry(0.033, 0.007, 0.012), relief, -0.01, sign * 0.009, -0.043).rotation.y = 0.44;
    }
    popIn(s, coin, 0, 0.08, 1.65);
    moveTo(s, coin, s.p(0.82, 0.32, 0.3), 0, 0.26, 'power2.out');
    moveTo(s, coin, s.p(0.82, -0.12, 0.3), 0.26, 0.22, 'power2.in');
    s.tl.to(face.rotation, { z: s.ctx.sm.rig.calm ? Math.PI : TAU * 2, duration: 0.48, ease: 'sine.inOut' }, 0);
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
      s.fx.beam(muzzle, far, { color: OR, width: 0.11, duration: 0.36, intensity: 3.4, attack: 0.02 });
      s.fx.beam(muzzle, far, { color: '#FFF3DC', width: 0.027, duration: 0.3, intensity: 4, attack: 0.02 });
      s.fx.shockwave(muzzle, { color: '#FFD2A0', radius: 0.45, duration: 0.3, facing: s.right.clone(), intensity: 3, thickness: 0.12 });
      s.fx.shockwave(s.p(1.5, -0.08, 0.35), { color: OR, radius: 0.35, duration: 0.3, facing: s.right.clone(), intensity: 2, thickness: 0.1, delay: 0.04 });
      sparks(s, muzzle, { color: [OR, '#FFE3B0', '#FFFFFF'], count: 26, speed: [2.5, 6], dir: s.right, cone: 0.7, gravity: 3 });
      streaks(s, s.p(1.4, -0.1, 0.35), s.right, { color: [OR, '#FFFFFF'], count: 14, spread: [0.3, 0.05, 0.05] });
      s.fx.light(muzzle, { color: OR, intensity: 7, duration: 0.45, distance: 5 });
      s.fx.flash('#FFE6C8', 0.064, 0.14);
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
    baseball(s, ball, 0.121);
    popIn(s, ball, 0, 0.12, 1.72);
    s.tl.to(ball.rotation, { x: -TAU * 0.88, z: 0.6, duration: 0.47, ease: 'none' }, 0);
    // wind-up dip, then the throw up and over the slab
    moveTo(s, ball, s.p(-1.02, 0.3, 0.2), 0.1, 0.1, 'power2.out');
    const burstAt = s.p(-0.2, 1.25, -0.25);
    fly(s, ball, { from: s.p(-1.02, 0.3, 0.2), to: burstAt, t: 0.2, dur: 0.16, arc: 0.12, ease: 'power2.in', trail: { color: '#F2EEE6', width: 0.04, length: 8 } });
    // fly() hides delayed projectiles. This one must be visible during the wind-up.
    ball.visible = true;
    ball.position.copy(s.p(-0.9, 0.42, 0.25));
    s.at(0.36, () => {
      ball.visible = false;
      shards(s, burstAt, { color: ['#8C7F6E', '#A69882', '#5E5448'], count: 18, speed: [1, 2.4], dir: s.right, cone: 0.9, size: [0.04, 0.08] });
      smoke(s, burstAt, { count: 5, color: ['#9A8E7C', '#7A6F60'], size: [0.12, 0.24] });
      s.fx.shake(0.12);
    });
    s.drop(ball, 0.4, 0.04);
    // the rock rain hits the far side of the pedestal
    const makeRock = () => solidMat(s, '#7C7062', { metal: 0.05, rough: 0.95, emissive: '#1C1812', emissiveIntensity: 0.6 });
    for (let i = 0; i < 5; i++) {
      const r = prop(s, new THREE.DodecahedronGeometry(0.07 + s.rng() * 0.04, 0), makeRock());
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
      s.fx.bolt(s.p(-0.91, 3.2, -0.3), strike, { color: '#FFE07A', width: 0.024, jitter: 0.12, segments: 14, branches: 3, duration: 0.24, intensity: 3.8 });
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
    // The palms stack just above the brow, then push the charge away
    // together. The suspended blue arcs follow the leading fingertips.
    const pose = group(s, s.p(0, 1.107, 0.1));
    faceCam(s, pose);
    const kit = parts(s, pose);
    const orb = s.p(0.263, 1.184, 0.218);
    for (const d of [-1, 1]) {
      const arm = new THREE.Group();
      pose.add(arm);
      const palm = hand(s, arm, '#E49F68', '#FFD3A6');
      palm.root.scale.x = d;
      const shape = { grip: 0.896 };
      const bend = () => palm.pose(shape.grip, 0.188, 0.109 + shape.grip * 0.763);
      bend();
      arm.rotation.set(0.142, d * 1.246, 0.29 * d);
      arm.position.set(d * s.fit(1.032, 0.812), -0.982, 0);
      kit.rod('#EA9858', [0, -0.116, -0.01], [0, -0.58, -0.243], 0.093, 0.139, arm);
      kit.rod('#235998', [0, -0.166, -0.014], [0, -0.329, -0.105], 0.124, 0.142, arm);
      for (let j = 0; j < 3; j++) {
        const y = -0.182 - j * 0.052, z = -0.019 - j * 0.028;
        kit.rod('#17447E', [0, y, z], [0, y - 0.016, z - 0.008], 0.129 + j * 0.009, 0.13 + j * 0.009, arm);
      }
      kit.rod('#532574', [0, -0.511, -0.198], [0, -0.787, -0.366], 0.173, 0.22, arm);
      popIn(s, arm, 0.016 + 0.014 * d, 0.155, 1.144);
      s.tl.to(arm.position, { x: d * 0.115, y: -0.035 + d * 0.073, z: -0.275 + 0.037 * d, duration: 0.258, ease: 'power2.inOut' }, 0.091 + 0.017 * d);
      s.tl.to(arm.rotation, { x: 0.161, y: -d * 0.426, z: d * 1.067, duration: 0.246, ease: 'power1.inOut' }, 0.093);
      s.tl.to(shape, { grip: 0.219, duration: 0.13, ease: 'power2.out', onUpdate: bend }, 0.18);
      for (let j = 0; j < 3; j++) {
        const finger = palm.fingers[j]!.end;
        s.at(0.351 + 0.085 * j + 0.019 * d, () => {
          s.fx.bolt(finger.getWorldPosition(new THREE.Vector3()), orb, { color: '#8DD9FF', width: 0.012, jitter: 0.216, segments: 7, duration: 0.118, branches: 1 });
        });
      }
      s.tl.to(arm.position, { x: 0.118 + d * 0.058, y: 0.036 + d * 0.087, z: -0.035 + 0.047 * d, duration: 0.117, ease: 'power2.in' }, 0.503);
      s.tl.to(shape, { grip: 0.014, duration: 0.084, ease: 'power2.in', onUpdate: bend }, 0.521);
      s.tl.to(arm.position, { x: '-=0.11', y: '-=0.045', duration: 0.184, ease: 'elastic.out(1,0.44)' }, 0.624);
    }
    s.drop(pose, 0.865, 0.152);
    const rays = group(s, orb);
    faceCam(s, rays);
    const shell = parts(s, rays);
    for (let i = 0; i < 12; i++) {
      const t = TAU * i / 12;
      const root = new THREE.Group();
      rays.add(root);
      root.rotation.z = t;
      shell.rod(i % 2 ? '+#FFF99A' : '+#FC9F2A', [0, 0.165, 0], [0.063, 0.405 + 0.197 * Math.sin(i * 5), -0.066], 0.023, 0.001, root);
      popIn(s, root, 0.264 + 0.019 * i, 0.131);
    }
    s.tl.to(rays.rotation, { z: '+=1.633', duration: 0.407, ease: 'power2.in' }, 0.257);
    s.drop(rays, 0.607, 0.099);
    s.at(0.3, () => {
      s.fx.sphere(orb, { color: '#FFE97A', radius: 0.191, duration: 0.42, mode: 'energy', intensity: 4, grow: 0.22 });
      motes(s, orb, { color: [GOLD, '#FFFFFF'], count: 18, spread: 0.35, speed: [0.1, 0.4] });
    });
    lamp(s, 0.3, orb, GOLD, 5, 0.45);
    const T = 0.62;
    const far = s.p(3.6, 2.2, 0.2);
    s.at(T, () => {
      s.fx.beam(orb, far, { color: '#FFE45A', width: 0.201, duration: 0.361, intensity: 2.71, attack: 0.03 });
      s.fx.beam(orb, far, { color: '#FFFFFF', width: 0.05, duration: 0.3, intensity: 4.1, attack: 0.03 });
      s.fx.shockwave(orb, { color: '#FFF3B0', radius: 0.5, duration: 0.3, facing: 'camera', intensity: 3, thickness: 0.1 });
      glint(s, orb, { color: '#E9D5FF', size: 0.55 });
      s.fx.flash('#FFF4C8', 0.15, 0.22);
      s.fx.shake(0.2);
    });
    word(s, 'MASENKO-HA!', { t: T, at: s.p(-0.733, -0.971, 0.261), w: 1.0, fill: '#FFF6D0', stroke: '#5E2C8C', italic: true, skew: -0.15, hold: 0.42, halo: GOLD });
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
        const h = glowMat(s, i === 0 ? '#D9C2FF' : PUR, { intensity: 1.832 });
        const rib = part(rig, new THREE.TorusGeometry(r, 0.045 - i * 0.005, 6, 26, arc), h.material, -side * 0.12, y, 0);
        rib.rotation.z = side > 0 ? -arc / 2 - 0.3 : Math.PI - arc / 2 + 0.3;
        rib.scale.set(1, 0.55, 1);
        const fold = new THREE.Group();
        rig.add(fold);
        fold.position.set(0, y, -0.212);
        fold.add(rib);
        rib.position.y = 0;
        fold.rotation.y = side * 0.941;
        s.tl.to(fold.rotation, { y: -side * 0.845, duration: 0.262, ease: 'back.out(1.37)' }, 0.041 + i * 0.033);
        s.tl.to(fold.rotation, { y: -side * 0.286, duration: 0.226, ease: 'sine.inOut' }, 0.423 + i * 0.026);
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
    lamp(s, 0.05, s.p(0, 0.2, -0.1), PUR, 5.2, 0.8);
    s.drop(rig, 0.82, 0.22);
    // Kirin
    const T = 0.34;
    // Kirin comes down outside Susanoo. Keep both forks beyond the left shoulder,
    // and let the dragon's head lead, so the lightning doesn't swallow its silhouette.
    const x = s.fit(-1.049, -0.849);
    const hitP = onDisc(s, x, -0.17, 0.02);
    const top = s.p(x - 0.17, 2.71, -0.32);
    const crest = s.p(x, 0.873, 0.021);
    const beast = miniature(s, top);
    beast.carrier.scale.setScalar(s.fit(1.216, 0.986));
    const blue = '*#588FD5', ice = '+#B8DDFF';
    beast.ball('#525BAF', [0, 0.051, -0.076], [0.222, 0.204, 0.172]);
    beast.ball(blue, [0, -0.094, 0.036], [0.116, 0.197, 0.152]);
    const jaw = new THREE.Group();
    beast.pivot.add(jaw);
    jaw.position.set(0, -0.063, -0.048);
    beast.ball('#322356', [0, -0.139, 0.081], [0.096, 0.166, 0.061], jaw);
    beast.ball(blue, [0, -0.189, 0.018], [0.112, 0.154, 0.063], jaw);
    beast.rod(ice, [0, 0.082, 0.124], [0, 0.316, 0.099], 0.048, 0.022);
    beast.rod(ice, [0, 0.308, 0.099], [0, 0.567, -0.185], 0.023, 0);
    for (const d of [-1, 1]) {
      beast.ball('#171D58', [d * 0.091, 0.009, 0.104], [0.081, 0.044, 0.041]).rotation.z = d * 0.421;
      beast.ball('+#EDF9FF', [d * 0.094, 0.013, 0.141], [0.051, 0.019, 0.014]).rotation.z = d * 0.423;
      beast.ball('#2F2C6A', [d * 0.054, -0.231, 0.139], [0.029, 0.021, 0.031]);
      beast.rod(blue, [d * 0.015, 0.034, 0.139], [d * 0.236, 0.156, 0.082], 0.027, 0.069);
      beast.rod(ice, [d * 0.217, 0.148, 0.093], [d * 0.379, 0.398, -0.073], 0.044, 0);
      beast.rod(ice, [d * 0.078, -0.206, 0.108], [d * 0.098, -0.34, 0.129], 0.022, 0.002);
      beast.rod('*#B5D9FA', [d * 0.078, -0.241, 0.081], [d * 0.111, -0.179, 0.138], 0.014, 0.001, jaw);
      const whisker = strand(s, beast.pivot, glowMat(s, '#D7CBFF', { intensity: 1.94 }).material, 14);
      const swing = { t: 0 };
      const bend = () => {
        whisker.pts.forEach((v, j) => {
          const u = j / 14;
          v.set(d * (0.057 + 0.247 * Math.sin(u * 1.771) + u * 0.057 * Math.sin(swing.t + 8 * u)),
            -0.199 - 0.083 * Math.sin(u * 5.634) + u * u * 0.256, 0.131 - 0.236 * u);
        });
        whisker.bend(0.009);
      };
      bend();
      s.tl.to(swing, { t: -9.177, duration: 0.536, ease: 'sine.inOut', onUpdate: bend }, 0.124);
      for (let j = 0; j < 5; j++) {
        const tuft = new THREE.Group();
        beast.pivot.add(tuft);
        tuft.position.set(d * (0.207 - 0.018 * j), j * 0.057 - 0.108, -0.089);
        beast.rod(j % 2 ? '#8296E8' : blue, [0, 0, 0], [d * (0.198 - 0.027 * j), 0.125 + 0.105 * j, -0.14], 0.076, 0.001, tuft);
        beast.rod('+#8162FA', [0, 0, 0.067], [d * (0.198 - 0.027 * j), 0.125 + 0.105 * j, -0.14], 0.015, 0, tuft);
        s.tl.fromTo(tuft.rotation, { z: d * 0.663 }, { z: -d * 0.146, duration: 0.203, ease: 'back.out(1.8)' }, 0.129 + 0.021 * j);
        s.tl.to(tuft.rotation, { z: -d * 0.79, duration: 0.154, ease: 'power2.out' }, 0.431 + 0.01 * j);
      }
    }
    const charge = beast.print(drawKirin, [0, 0, -0.279], 1.09, 1.09);
    charge.material.opacity = 0.078;
    charge.material.blending = THREE.AdditiveBlending;
    beast.show(0.067, 0.541, 0.147);
    beast.pivot.rotation.set(0.224, -0.396, 0.424);
    s.tl.to(beast.carrier.position, { x: crest.x, y: crest.y, z: crest.z, duration: 0.187, ease: 'power2.out' }, 0.081);
    s.tl.to(beast.pivot.rotation, { z: -0.113, y: 0.23, x: -0.217, duration: 0.305, ease: 'sine.inOut' }, 0.114);
    s.tl.to(jaw.rotation, { x: 0.94, duration: 0.132, ease: 'power1.inOut' }, 0.205);
    s.tl.to(jaw.rotation, { x: -0.161, duration: 0.068 }, 0.361);
    s.tl.to(beast.carrier.position, { x: hitP.x, y: hitP.y + 0.366, z: hitP.z, duration: 0.166, ease: 'power2.in' }, 0.274);
    s.tl.to(beast.pivot.position, { y: 0.48, z: -0.343, duration: 0.213, ease: 'power2.out' }, 0.451);
    s.tl.to(beast.pivot.rotation, { z: -0.33, y: 0.583, x: -0.949, duration: 0.244, ease: 'sine.out' }, 0.44);
    s.at(0.237, () => {
      for (const d of [-1, 1]) s.fx.bolt(s.p(x + d * 0.351, 2.31, -0.237), crest, { color: '#81A2EF', width: 0.017, jitter: 0.113, branches: 2, segments: 14, duration: 0.142 });
    });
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
    const spots: readonly Pt[] = [
      [-0.837, 0.091], [0.841, 0.22], [-0.123, 0.728],
    ];
    const marks: THREE.Vector3[] = [];
    spots.forEach(([x, z], i) => {
      // The tip is the origin. Wobbling around it can't pull the steel
      // back out of the platform, and the seal hangs from the pommel.
      const land = onDisc(s, x, z, -0.024);
      const k = miniature(s, land);
      const knife = k.pivot;
      const steel = '*#98A4BF';
      k.cut(steel, [0, 0.185, 0], [[0, 0], [-0.066, 0.261], [0, 0.367], [0.066, 0.261]], 0.04);
      k.rod('*#ECEBF4', [0, 0.024, 0.02], [0, 0.334, 0.021], 0.002, 0.011);
      for (const d of [-1, 1]) {
        const hook = k.cut(steel, [d * 0.077, 0.226, 0],
          [[0, 0.321], [0.041, 0.261], [0.141, 0.129], [0.132, 0.262], [0.043, 0.346]], 0.032);
        hook.scale.x = d;
        k.rod('*#DAE6FC', [d * 0.031, 0.307, 0.026], [d * 0.139, 0.123, 0.018], 0.008, 0.001);
      }
      k.rod('#A78558', [0, 0.317, 0], [0, 0.573, 0], 0.044);
      for (let j = 0; j < 5; j++) k.rod('#28202B', [0, 0.326 + j * 0.049, 0], [0, 0.346 + j * 0.049, 0], 0.046);
      k.ring('*#4F5266', [0, 0.634, 0], 0.068, 0.014);
      const sigil = k.ring('+#FFE84C', [0, 0.634, 0], 0.067, 0.018);
      sigil.visible = false;
      const tag = drape(s.ctx, s.tl, i * 6, 105, 0.119, 0.352, drawSealTag, x > 0 ? 0.5 : -0.54, 0.73);
      tag.position.set(0, 0.573, 0.048);
      knife.add(tag);
      const t = i * 0.06;
      const tilt = x * -0.482;
      knife.rotation.z = tilt;
      marks.push(land.clone().addScaledVector(s.right, -Math.sin(tilt) * 0.634).addScaledVector(s.up, Math.cos(tilt) * 0.634));
      fly(s, k.carrier, { from: s.p(x * 1.6, 1.6, 1.2), to: land, t, dur: 0.1, ease: 'power3.in', trail: { color: '#E6ECF5', width: 0.031, length: 7 } });
      s.tl.fromTo(tag.rotation, { x: 2.757, y: 0.624 }, { x: -0.168, y: 0.057, duration: 0.207, ease: 'back.out(1.7)' }, t + 0.094);
      s.tl.to(knife.rotation, { z: tilt * 1.197, duration: 0.039, repeat: 1, yoyo: true }, t + 0.1);
      s.tl.set(sigil, { visible: true }, 0.3 + i * 0.09);
      s.tl.set(sigil, { visible: false }, 0.4 + i * 0.09);
      s.at(t + 0.1, () => {
        sparks(s, land, { color: ['#FFFFFF', '#CFD8E2'], count: 8, speed: [1, 2.5] });
        smoke(s, onDisc(s, x, z, 0.02), { count: 2, size: [0.06, 0.12], rise: [0.05, 0.2] });
      });
      s.drop(k.carrier, 0.914, 0.179);
    });
    // the Yellow Flash: blink to each marker
    const hops = [marks[0]!, marks[1]!, marks[2]!];
    hops.forEach((m, i) => {
      const t = 0.3 + i * 0.09;
      const at = m;
      s.at(t, () => {
        glint(s, at, { color: '#FFF6B8', size: 0.5, life: 0.22 });
        s.fx.sphere(at, { color: Y, radius: 0.16, duration: 0.16, mode: 'energy', intensity: 4, grow: 0.04 });
        streaks(s, at, [0, 1, 0], { color: [Y, '#FFFFFF'], count: 10, spread: [0.12, 0.05, 0.12], speed: [5, 9] });
        s.fx.light(at, { color: Y, intensity: 4.2, duration: 0.22, distance: 3.2 });
        if (i > 0) {
          const prev = hops[i - 1]!;
          s.fx.beam(prev, at, { color: '#FFF0A0', width: 0.018, duration: 0.09, intensity: 3.1, attack: 0.01 });
        }
      });
    });
    // Rasengan in the hand that lands
    const ras = s.p(s.fit(0.879, 0.753), 0.046, 0.411);
    const palm = miniature(s, ras);
    const grip = hand(s, palm.pivot, '#E0AE84', '#F6D0BA');
    grip.root.position.set(0.121, -0.28, -0.106);
    grip.root.rotation.set(0.215, -0.247, 0.937);
    grip.root.scale.setScalar(1.26);
    palm.rod('#263045', [0.236, -0.378, -0.123], [0.489, -0.681, -0.311], 0.14, 0.191);
    palm.rod('#ECDED1', [0.356, -0.521, -0.201], [0.619, -0.792, -0.375], 0.188, 0.221);
    const f = { u: 0 };
    grip.pose(0.519, 0.07, 0.661);
    s.tl.to(f, { u: 1, duration: 0.181, ease: 'power2.out', onUpdate: () => grip.pose(0.519 - 0.278 * f.u, 0.07 + f.u * 0.21, 0.661 - 0.283 * f.u) }, 0.525);
    s.tl.fromTo(palm.pivot.position, { x: 0.209, y: -0.497 }, { x: 0, y: 0, duration: 0.174, ease: 'power3.out' }, 0.426);
    palm.show(0.418, 0.874, 0.137);
    const orb = miniature(s, ras);
    for (let i = 0; i < 7; i++) {
      const streak = orb.part(new THREE.TorusGeometry(0.192 + 0.011 * i, 0.009, 6, 29, 4.65), i % 2 ? '*#4180D9' : '+#75CDFF', [0, 0, 0]);
      streak.rotation.set(i * 0.46, 0.554 + i * 0.821, i, 'YXZ');
      s.tl.to(streak.rotation, { z: i + (s.ctx.sm.rig.calm ? 3.141 : 17.362), y: i + 0.472, duration: 0.459, ease: 'power1.in' }, 0.491);
    }
    orb.show(0.502, 0.91, 0.212);
    s.at(0.56, () => {
      s.fx.sphere(ras, { color: '#4595EC', radius: 0.154, duration: 0.45, mode: 'energy', intensity: 1.81, grow: 0.06 });
      burst(s, { count: 20, at: ras, ring: { radius: [0.14, 0.2], axis: 'z' }, velocity: { swirl: [3, 5], speed: [0, 0.2] }, life: [0.2, 0.4], size: [0.015, 0.03], color: ['#BFE9FF', '#FFFFFF'], drag: 0.5, shape: 'spark', stretch: 0.04, intensity: [2.4, 3.4] });
      s.fx.light(ras, { color: '#8FD3FF', intensity: 4.7, duration: 0.45, distance: 3 });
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
    const constellation = emblem(s, drawStormDragon, { t: 0.036, w: s.fit(2.876, 2.118), px: 512, where: 'behind', blend: 'alpha',
      opacity: 0.186, hold: 0.344, pop: 0.124, ease: 'power3.out', drift: 1.147 });
    constellation.obj.position.copy(s.p(0, 0.286, -1.079));
    for (const d of [-1, 1]) {
      const m = miniature(s, s.p(d * 0.074, 0.617, -0.626));
      m.carrier.scale.set(d * s.fit(1.0, 0.748), s.fit(1.0, 0.899), 1);
      const wing = new THREE.Group();
      m.pivot.add(wing);
      wing.position.set(0.777, 0.322, -0.071);
      m.rod('*#504453', [0, -0.284, 0], [0.384, 0.199, -0.061], 0.126, 0.101);
      m.rod('*#352C4B', [0.378, 0.189, -0.061], [0.777, 0.322, -0.071], 0.106, 0.072);
      m.rod('*#C59936', [0.41, 0.262, 0.014], [0.781, 0.359, -0.019], 0.031, 0.022);
      m.rod('*#F0BF5C', [0, 0, 0], [0.136, 0.244, 0.039], 0.069, 0.001, wing);
      const web = webbedWing(s, wing, [[-0.541, -0.749, 0], [-0.154, -1.173, 0.064], [0.309, -0.991, 0.146],
        [0.708, -0.818, 0.151], [0.921, -0.331, 0.097], [0.766, 0.159, 0.063]], '*#785943', '#1C1B30', '+#CC8B36');
      m.show(0.013, 0.889, 0.191);
      m.pivot.rotation.set(0, 0.362, -0.732);
      s.tl.to(m.pivot.rotation, { z: 0.123, y: -0.02, duration: 0.249, ease: 'back.out(1.33)' }, 0.017);
      s.tl.to(web.pose, { spread: 1, duration: 0.244, ease: 'power2.out', onUpdate: web.update }, 0.067);
      s.tl.to(web.pose, { thrust: 0.839, spread: 0.711, duration: 0.159, yoyo: true, repeat: 1, ease: 'sine.inOut', onUpdate: web.update }, 0.319);
      s.tl.to(m.pivot.rotation, { z: -0.259, y: -0.249, duration: 0.158, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.291);
      s.tl.to(web.pose, { thrust: 0.302, spread: 0.063, duration: 0.309, ease: 'power2.in', onUpdate: web.update }, 0.727);
      s.tl.to(m.pivot.rotation, { z: -0.829, y: 1.113, duration: 0.356, ease: 'sine.inOut' }, 0.709);
    }
    const neck = miniature(s, s.p(0, 0.604, -0.647));
    for (let j = 0; j < 5; j++) {
      const y = j * 0.117;
      neck.ball('#30293F', [0, y, 0], [0.226 - j * 0.014, 0.138, 0.136]);
      neck.ball('*#B48C4C', [0, y + 0.015, 0.126], [0.161 - 0.009 * j, 0.069, 0.059]);
    }
    neck.show(0.045, 0.628, 0.187);
    s.tl.to(neck.pivot.position, { y: -0.57, duration: 0.201, ease: 'power2.inOut' }, 0.656);
    lamp(s, 0.22, s.p(0, 1.3, -0.3), G, 4.961, 0.6);
    // gold storm bolts raking down behind
    for (let i = 0; i < 5; i++) {
      const x = [-1.47, 1.36, -1.13, 0.93, -0.89][i]! + (s.rng() - 0.5) * 0.09;
      zap(s, 0.14 + i * 0.07, s.p(x * 1.08, 2.2, -0.78), onDisc(s, x * 0.92, -0.51 + s.rng() * 0.15, 0.02), { color: i % 2 ? G : '#FFE9B0', width: 0.013, jitter: 0.09, segments: 12, branches: 2, duration: 0.16, intensity: 3.1 });
    }
    s.at(0.3, () => s.fx.shake(0.16));
    word(s, 'KWAHAHAHA!', { t: 0.36, at: s.p(s.fit(1.051, 0.811), 0.851, 0.124), w: 0.927, fill: '#FFE7A8', stroke: '#2B2F45', italic: true, skew: -0.12, hold: 0.45, halo: G });
    sfx(s, 0, 'mythic_rumble', 0.35, 1.1);
    sfx(s, 0.14, 'mythic_thunder', 0.3, 1.3);
  },

  // Kishou Arima — the CCG's Reaper: his briefcase snaps open into Narukami, spitting forked blue lightning, then IXA
  // drives a wall of white spikes up through the pedestal.
  'kishou-arima': (s) => {
    const BL = '#6E9BFF';
    const x0 = s.fit(-0.997, -0.812);
    const bc = miniature(s, s.p(x0, -0.455, 0.216));
    bc.carrier.scale.setScalar(s.fit(1.134, 0.921));
    const alloy = '*#C9CDD3', black = '#272838';
    bc.box(black, [0, -0.021, 0], [0.519, 0.304, 0.17]);
    bc.box(alloy, [0, -0.158, 0], [0.559, 0.059, 0.213]);
    bc.rod(alloy, [-0.103, 0.001, 0.032], [0.103, 0.001, 0.032], 0.041);
    const prongs: THREE.Object3D[] = [];
    for (const d of [-1, 1]) {
      const door = new THREE.Group();
      bc.pivot.add(door);
      door.position.set(0.264 * d, -0.124, 0);
      bc.rod('*#B6C2CC', [0.186 * d, -0.112, 0.069], [0.269 * d, -0.127, 0.129], 0.032);
      bc.ring('*#505266', [0.264 * d, -0.124, 0.138], 0.034, 0.012);
      bc.box(alloy, [-0.128 * d, 0.137, 0.118], [0.259, 0.31, 0.041], door);
      bc.box('*#6C727E', [0, 0.133, 0.012], [0.023, 0.321, 0.222], door);
      for (let j = 0; j < 3; j++) bc.box('*#9098AE', [-0.134 * d, 0.034 + 0.048 * j, 0.143], [0.176, 0.009, 0.006], door);
      bc.box(black, [-0.206 * d, 0.328, 0.041], [0.028, 0.098, 0.038], door);
      bc.box(black, [-0.235 * d, 0.38, 0.048], [0.059, 0.029, 0.056], door);
      const latch = bc.box('*#575F74', [-0.107 * d, 0.279, 0.159], [0.061, 0.082, 0.024], door);
      bc.box('+#6E9BFF', [0, -0.004, 0.015], [0.047, 0.012, 0.009], latch);
      s.tl.to(latch.rotation, { x: 1.769, duration: 0.067, ease: 'power2.out' }, 0.06 + d * 0.019);
      s.tl.to(door.rotation, { z: -d * 1.489, y: -d * 0.604, duration: 0.156, ease: 'power3.out' }, 0.133);
      s.tl.to(door.rotation, { z: -d * 2.606, y: d * 0.49, duration: 0.146, ease: 'power2.out' }, 0.283);
      const blade = new THREE.Group();
      bc.pivot.add(blade);
      blade.position.set(d * 0.036, 0.143, 0.046);
      bc.rod('*#425170', [0, -0.109, 0], [0, 0.481, 0], 0.053, 0.041, blade);
      const fork = bc.cut('*#99BACC', [0.008 * d, 0.582, 0], [[0, 0], [-0.032, 0.141], [0.022, 0.418], [0.064, 0.103]], 0.029, blade);
      fork.scale.x = d;
      bc.rod('+#6F91FF', [0, 0.109, 0.046], [0, 0.776, 0.012], 0.013, 0.006, blade);
      const tip = new THREE.Group();
      tip.position.y = 0.789;
      blade.add(tip);
      prongs.push(tip);
      blade.scale.y = 0.006;
      s.tl.to(blade.scale, { y: 1, duration: 0.145, ease: 'back.out(1.39)' }, 0.153);
      s.tl.to(blade.rotation, { z: -0.23 * d, y: -d * 0.51, duration: 0.127 }, 0.211);
    }
    bc.rod('*#536175', [0, 0.024, 0], [0, 0.143, 0], 0.091);
    bc.ring('+#5178EC', [0, 0.051, 0.091], 0.062, 0.016);
    bc.show(0, 0.831, 0.119);
    s.tl.fromTo(bc.pivot.rotation, { z: 0.118, y: -0.705 }, { z: -0.042, y: 0.039, duration: 0.203 }, 0);
    s.tl.to(bc.pivot.position, { y: -0.123, duration: 0.061, repeat: 1, yoyo: true }, 0.34);
    const tips: readonly Pt[] = [[-1.621, 1.193], [0.942, 0.813], [-1.776, -0.249]];
    tips.forEach(([x, y], i) => {
      s.at(0.247 + i * 0.094, () => {
        const a = prongs[i % 2]!.getWorldPosition(new THREE.Vector3());
        const b = prongs[1 - i % 2]!.getWorldPosition(new THREE.Vector3());
        s.fx.bolt(a, b, { color: '#A6CBFF', width: 0.018, jitter: 0.061, segments: 8, duration: 0.108, intensity: 2.18 });
        s.fx.bolt(a, s.p(x, y, -0.216), { color: i === 1 ? '#82ADFF' : BL, width: 0.024, jitter: 0.141, segments: 15, branches: 3, duration: 0.145, intensity: 2.851 });
        glint(s, a, { color: '#DDE7FF', size: 0.296 });
        sparks(s, a, { color: [BL, '#FFFFFF'], count: 8, dir: s.up, cone: 1.22 });
        s.fx.light(a, { color: BL, intensity: 4.31, duration: 0.134, distance: 3 });
      });
    });
    // IXA: defensive spike wall
    const spike = solidMat(s, '#E8EEF8', { metal: 0.7, rough: 0.2, emissive: '#3F63C8', emissiveIntensity: 0.7 });
    for (let i = 0; i < 6; i++) {
      const x = 0.501 + i * s.fit(0.112, 0.089);
      const z = 0.55 - i * 0.06;
      const h = 0.772 + 0.872 * Math.sin(i * 0.469);
      const geo = new THREE.ConeGeometry(0.026 + h * 0.032, h, 5);
      geo.translate(0, h / 2, 0);
      const base = onDisc(s, x, z, -0.01);
      const m = prop(s, geo, spike, base);
      m.rotation.set(0.159 - i * 0.036, 0, 0.02 - i * 0.043);
      const edge = parts(s, m);
      edge.rod('*#1E294B', [-0.054, 0.077, 0.058], [0, 0.677 * h, 0.037], 0.019, 0.003);
      edge.rod('+#3586FF', [-0.014, 0.13, 0.092], [0, h, 0], 0.01, 0.002);
      edge.rod('*#AAAAC1', [0.018, 0.49 * h, 0.019], [0.138, 0.71 * h, 0.032], 0.041, 0.001);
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
    const pAt = s.p(s.fit(1.007, 0.781), 0.704, 0.248);
    const gauntlet = miniature(s, pAt);
    const palm = hand(s, gauntlet.pivot, '*#9E894F');
    palm.root.scale.setScalar(1.466);
    for (const [j, finger] of palm.fingers.entries()) {
      for (let k = 0; k < 3; k++) {
        const joint = finger.joints[k]!;
        const len = k === 0 ? 0.091 : k === 1 ? 0.065 : 0.045;
        gauntlet.box('*#DED3B8', [0, len / 2, -0.035], [0.061, len, 0.022], joint);
        gauntlet.ring('*#745630', [0, 0.009, 0], 0.037 - k * 0.003, 0.009, joint).rotation.x = 1.571;
      }
      gauntlet.rod('*#B8A881', [-0.071 + j * 0.049, -0.099, -0.041], [finger.base.position.x, 0.091, -0.044], 0.027, 0.031, palm.root);
    }
    gauntlet.ring('*#DEB95D', [0, 0, -0.104], 0.079, 0.014, palm.root);
    gauntlet.part(new THREE.OctahedronGeometry(0.074), '+#56B7FF', [0, 0, -0.108], palm.root);
    gauntlet.rod('*#152A55', [0, -0.239, 0], [0.066, -0.677, -0.093], 0.134, 0.204);
    for (let i = 0; i < 5; i++)
      gauntlet.ring(i === 2 ? '+#5786FD' : '*#C0A765', [0.011 * i, -0.265 - 0.071 * i, -0.012 * i], 0.149 + i * 0.012, 0.017).rotation.x = 1.711;
    gauntlet.pivot.rotation.set(0.272, 2.811, 0.061, 'ZYX');
    palm.pose([0.03, 0.851, 0.922, 0.909], 0.032, 0.842);
    const tip = palm.fingers[0]!.end;
    const aim = gauntlet.carrier.worldToLocal(tip.getWorldPosition(new THREE.Vector3())).negate();
    gauntlet.pivot.position.set(1.472, -1.121, -0.32);
    gauntlet.show(0.229, 0.881, 0.135);
    s.tl.fromTo(gauntlet.pivot.rotation, { z: -0.746, y: 1.803 }, { z: 0.061, y: 2.811, duration: 0.175, ease: 'power1.inOut' }, 0.277);
    s.tl.to(gauntlet.pivot.position, { x: aim.x, y: aim.y - 0.104, z: aim.z + 0.211, duration: 0.217, ease: 'power2.out' }, 0.236);
    s.tl.to(gauntlet.pivot.position, { x: aim.x, y: aim.y, z: aim.z, duration: 0.092, ease: 'power3.in' }, 0.468);
    const clench = { t: 0 };
    s.tl.to(clench, { t: 1, duration: 0.123, onUpdate: () => palm.pose([0.03 + clench.t * 0.852, 0.851, 0.922, 0.909], 0.032, 0.842) }, 0.591);
    s.tl.to(gauntlet.pivot.position, { y: -1.072, z: 0.503, duration: 0.131, ease: 'power2.out' }, 0.58);
    s.tl.to(gauntlet.pivot.rotation, { x: -0.411, y: 2.584, z: 0.181, duration: 0.184, ease: 'sine.inOut' }, 0.612);
    s.tl.to(gauntlet.pivot.position, { y: -0.392, z: 0.128, duration: 0.109, ease: 'power2.in' }, 0.711);
    s.at(0.82, () => {
      const punch = palm.fingers[1]!.joints[1]!.getWorldPosition(new THREE.Vector3());
      s.fx.shockwave(punch, { color: '#BED5FF', radius: 0.683, duration: 0.221, facing: 'camera', intensity: 1.961 });
      sparks(s, punch, { color: ['#C69E57', '#678AE7'], count: 16, speed: [1.341, 3.714], cone: 1.05 });
      s.fx.shake(0.137);
    });
    const mantra = miniature(s, s.p(0, 0.101, -0.511));
    mantra.ring('*#C29342', [0, 0, 0], 1.076, 0.022);
    for (let j = 0; j < 12; j++) {
      const anchor = new THREE.Group();
      mantra.pivot.add(anchor);
      anchor.rotation.z = j * TAU / 12;
      const seal = mantra.part(new THREE.OctahedronGeometry(0.063), '*#EFC975', [0, 1.073, 0], anchor);
      seal.scale.y = 1.611;
      const light = mantra.ball('+#5279E9', [0, 1.073, 0.069], [0.029, 0.03, 0.018], anchor);
      light.visible = false;
      s.tl.set(light, { visible: true }, 0.091 + j * 0.041);
      s.tl.to(seal.rotation, { y: Math.PI, duration: 0.199 }, 0.131 + j * 0.032);
      s.tl.to(anchor.rotation, { x: -0.697, duration: 0.192, ease: 'power2.out' }, 0.562);
    }
    mantra.show(0, 0.717, 0.162);
    s.tl.to(mantra.pivot.rotation, { z: 2.048, duration: 0.561, ease: 'power1.in' }, 0);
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
      w: 0.627,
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
      s.fx.light(pAt, { color: B, intensity: 7.19, duration: 0.339, distance: 4 });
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
    const cup = miniature(s, s.p(s.fit(1.026, 0.912), 0.319, 0.144));
    const metal = '*#EAC477';
    // Sweep each band perpendicular to the horn's centreline. The gilt
    // tip, chased lip and the foam travel together through the toast.
    const path = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.177, 0.291, 0),
      new THREE.Vector3(-0.024, -0.436, 0), new THREE.Vector3(0.367, -0.328, 0));
    const r = (u: number) => 0.169 * (1 - u) + 0.013;
    const tube = new THREE.TubeGeometry(path, 24, 1, 24, false);
    const pos = tube.getAttribute('position');
    const v = new THREE.Vector3();
    for (let i = 0; i <= 24; i++) {
      const u = i / 24;
      const p = path.getPointAt(u);
      for (let j = 0; j <= 24; j++) {
        const k = 25 * i + j;
        v.fromBufferAttribute(pos, k).sub(p).multiplyScalar(r(u)).add(p);
        pos.setXYZ(k, v.x, v.y, v.z);
      }
    }
    tube.computeVertexNormals();
    cup.part(tube, '#D2B580', [0, 0, 0]);
    for (const u of [0, 0.058, 0.331, 0.373, 0.733, 0.782, 0.869, 0.94]) {
      const collar = cup.ring(metal, path.getPointAt(u).toArray(), r(u) + 0.004, u === 0 ? 0.023 : 0.013);
      collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), path.getTangentAt(u));
    }
    for (const k of [-1, 0, 1]) {
      const line = Array.from({ length: 15 }, (_, j) => {
        const u = j / 14, tangent = path.getTangentAt(u);
        return path.getPointAt(u).addScaledVector(new THREE.Vector3(-tangent.y, tangent.x, 0), k * r(u) * 0.737)
          .addScaledVector(new THREE.Vector3(0, 0, 1), r(u) * (k ? 0.68 : 1));
      });
      cup.part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(line), 18, 0.007, 6), '*#AE7636', [0, 0, 0]);
    }
    cup.ball(metal, path.getPoint(1).toArray(), [0.039, 0.039, 0.039]);
    const mead = cup.ball('#9F5636', path.getPoint(0).toArray(), [0.181, 0.014, 0.181]);
    mead.rotation.z = 0.207;
    const froth = cup.ball('#F6E6BC', [-0.304, 0.28, 0.031], [0.047, 0.038, 0.086]);
    cup.pivot.rotation.set(0.28, 0, -0.29);
    cup.show(0, 0.492, 0.142);
    s.tl.to(cup.pivot.rotation, { z: 1.438, duration: 0.22, ease: 'power2.inOut' }, 0.118);
    s.tl.to(cup.pivot.rotation, { z: 0.164, duration: 0.21, ease: 'sine.inOut' }, 0.358);
    s.tl.to(cup.pivot.position, { y: 0.292, duration: 0.242, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.037);
    for (let i = 0; i < 3; i++) s.at(0.249 + i * 0.043, () => {
      const source = froth.getWorldPosition(new THREE.Vector3());
      flakes(s, source, { shape: 'dot', color: ['#FFF6E0', '#F0D79A'], count: 6, spread: 0.044, size: [0.017, 0.033],
        speed: [0.73, 1.26], dir: [-0.91, -0.145, 0.21], cone: 0.46, gravity: 5.3 });
    });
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
    // The same banded head that met Leviathan in the opening, returning
    // low across the near side of the pedestal before the upward throw.
    const hammer = miniature(s, onDisc(s, -0.95, 0.032, 0.546));
    const ham = hammer.carrier;
    hammer.box('*#606570', [0, 0, 0], [0.482, 0.314, 0.293]);
    for (const sign of [-1, 1]) {
      hammer.box('*#BE9147', [sign * 0.185, 0, 0], [0.049, 0.344, 0.333]);
      hammer.box('*#B5B7B1', [sign * 0.257, 0, 0], [0.045, 0.299, 0.278]);
      for (const k of [-1, 1]) {
        hammer.rod(metal, [0, 0.135 * k, 0.153], [sign * 0.143, 0, 0.153], 0.011);
        hammer.rod('*#B38F5D', [0, 0.071 * k, 0.153], [sign * 0.079, 0, 0.153], 0.008);
      }
    }
    const rune = hammer.part(new THREE.OctahedronGeometry(0.055), '+#5BC1FC', [0, 0, 0.171]);
    rune.scale.set(0.56, 1.276, 0.574);
    hammer.rod('#582C21', [0, -0.566, 0], [0, -0.149, 0], 0.043);
    for (let j = 0; j < 8; j++) hammer.rod(metal, [0, -0.56 + j * 0.05, 0], [0, -0.544 + j * 0.05, 0], 0.049);
    hammer.ring('*#C3924D', [0, -0.617, 0], 0.053, 0.015);
    const hR = s.right.clone().setY(0).normalize();
    const hF = s.toCam.clone().setY(0).normalize();
    const T0 = 0.213;
    const DUR = 0.57;
    const span = s.fit(1.062, 0.955);
    const flight = { u: 0 };
    hammer.show(T0, 0.978, 0.113);
    const calm = s.ctx.sm.rig.calm;
    s.tl.to(flight, { u: 1, duration: DUR, ease: 'sine.inOut', onUpdate: () => {
      const u = flight.u, a = Math.PI * 2 * u;
      ham.position.copy(s.disc).addScaledVector(hR, -span * Math.cos(a)).addScaledVector(hF, -0.876 * Math.sin(a));
      ham.position.y += 0.884 + 0.331 * Math.sin(a) + 0.078 * Math.cos(2 * a);
      hammer.pivot.rotation.set(0, Math.sin(a) * 0.692, 0.253 + u * (calm ? -0.67 : 4 * Math.PI), 'ZYX');
    } }, T0);
    trailFor(s, ham, T0, T0 + DUR, { color: CY, width: 0.068, length: 16, intensity: 1.72 });
    for (let i = 0; i < 5; i++) {
      s.at(T0 + 0.066 + i * 0.12, () => {
        const a = rune.getWorldPosition(new THREE.Vector3());
        s.fx.bolt(a, a.clone().setY(s.disc.y + 0.02), { color: i % 2 ? CY : '#FFFFFF', width: 0.011, jitter: 0.22, segments: 9, branches: 1, duration: 0.113, intensity: 5 });
        sparks(s, a.clone().setY(s.disc.y + 0.03), { color: [CY, '#FFFFFF'], count: 6, speed: [1, 2.4] });
      });
    }
    // recalled: up and out
    s.tl.to(ham.position, { y: '+=2.4', duration: 0.18, ease: 'power3.in' }, T0 + DUR);
    s.at(T0 + DUR, () => {
      s.fx.light(rune.getWorldPosition(new THREE.Vector3()), { color: CY, intensity: 5.2, duration: 0.311, distance: 5 });
      s.fx.shake(0.15);
    });
    sfx(s, T0, 'card_whoosh', 0.4, 0.8);
    sfx(s, T0 + 0.2, 'mythic_thunder', 0.3, 1.2);
  },

  // Ky Kiske — "Stun Edge!": a thrust of the Thunderseal looses a blade of lightning that skims off across the table,
  // then the Holy Order's cross gleams behind him.
  'ky-kiske': (s) => {
    const B = '#9FD0FF';
    const from = s.p(-0.62, -0.28, 0.287);
    const rig = group(s, s.p(0, 0, 0.287));
    faceCam(s, rig);
    const sword = new THREE.Group();
    rig.add(sword);
    const seal = parts(s, sword);
    const gold = '*#F2C46A', white = '*#D7E2EA', blue = '*#3754BF';
    seal.cut(white, [0, 0.684, 0], [[0, 1.384], [0.087, 1.171], [0.083, 0.268], [0.132, 0.142], [0.081, 0], [-0.081, 0], [-0.132, 0.142], [-0.083, 0.268], [-0.087, 1.171]], 0.043);
    seal.cut(blue, [0, 0.628, 0.029], [[0, 1.243], [0.05, 0.217], [0.103, 0.152], [0.019, 0.017], [-0.019, 0.017], [-0.103, 0.152], [-0.05, 0.217]], 0.012);
    const stream = seal.rod('+#82C5FF', [0, 0.161, 0.039], [0, 1.131, 0.039], 0.016, 0.004);
    seal.rod('#1A2C50', [0, -0.312, 0], [0, 0.023, 0], 0.048, 0.042);
    seal.ball(gold, [0, -0.339, 0], [0.067, 0.061, 0.052]);
    seal.ring(gold, [0, 0.076, 0.043], 0.101, 0.026);
    seal.part(new THREE.OctahedronGeometry(0.072), blue, [0, 0.083, 0.053]);
    for (const d of [-1, 1]) {
      const wing = new THREE.Group();
      sword.add(wing);
      wing.scale.x = d;
      seal.cut(gold, [0.181, 0.053, 0.028], [[0.021, 0.044], [0.143, 0.102], [0.344, 0.154], [0.255, 0.001], [0.179, 0.027], [0.093, -0.046]], 0.046, wing);
      seal.cut(white, [0.224, 0.117, 0.051], [[0.116, 0.08], [0.331, 0.187], [0.275, 0.092], [0.111, 0.049]], 0.018, wing);
    }
    sword.position.set(1.11, -0.147, 0);
    sword.rotation.z = 1.318;
    s.tl.to(sword.position, { x: 0.757, y: -0.28, duration: 0.061, ease: 'power2.in' }, 0);
    s.tl.to(sword.rotation, { z: Math.PI / 2, duration: 0.061, ease: 'power1.in' }, 0);
    s.tl.to(stream.scale, { x: 2.616, z: 2.616, duration: 0.075, repeat: 1, yoyo: true }, 0);
    s.tl.to(sword.position, { x: -0.827, y: -0.529, z: -0.437, duration: 0.31, ease: 'power2.inOut' }, 0.109);
    s.tl.to(sword.rotation, { z: 0.181, y: 0.322, duration: 0.287, ease: 'power1.inOut' }, 0.147);
    s.tl.to(sword.rotation, { z: -0.073, y: -0.291, duration: 0.325, ease: 'sine.inOut' }, 0.503);
    s.drop(rig, 0.813, 0.157);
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
    const relic = group(s, s.p(s.fit(1.02, 0.868), 0.271, -0.113));
    faceCam(s, relic);
    const cross = new THREE.Group();
    relic.add(cross);
    const order = parts(s, cross);
    order.cut(gold, [0, -0.134, 0], [[-0.113, 0.29], [0.113, 0.29], [0.049, 0.045], [0.273, 0.087], [0.273, -0.099], [0.044, -0.057], [0.102, -0.557], [-0.102, -0.557], [-0.044, -0.057], [-0.273, -0.099], [-0.273, 0.087], [-0.049, 0.045]], 0.079);
    order.ring('*#E4AF41', [0, 0, -0.047], 0.212, 0.014);
    order.box('+#FFE786', [0, -0.137, 0.047], [0.017, 0.781, 0.012]);
    order.box('+#FFE786', [0, 0, 0.047], [0.496, 0.019, 0.012]);
    order.part(new THREE.OctahedronGeometry(0.053), blue, [0, 0, 0.067]);
    popIn(s, cross, 0.271, 0.192, s.fit(1.427, 1.184), 'back.out(1.614)');
    cross.rotation.y = -1.516;
    s.tl.to(cross.rotation, { y: 0.423, duration: 0.277, ease: 'power2.out' }, 0.277);
    s.tl.to(cross.rotation, { y: -0.379, duration: 0.312, ease: 'sine.inOut' }, 0.546);
    s.drop(relic, 0.816, 0.181);
    lamp(s, 0.3, s.p(0.95, 0.45, 0.2), '#FFE066', 7, 0.6);
    sfx(s, 0.04, 'card_whoosh', 0.35, 1.5);
    sfx(s, 0.3, 'rarity_rare', 0.3, 1.2);
  },

  // Genichiro Ashina — a volley from his longbow thuds into the pedestal, then the Lightning of Tomoe: he catches the
  // sky's bolt on his blade under the red mitsudomoe and hurls it back down.
  'genichiro-ashina': {
    intro: ashinaVolley,
    main: (s) => {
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
      const blade = new THREE.Vector3();
      const stance = group(s, s.p(0, 0, -0.281));
      faceCam(s, stance);
      const katana = new THREE.Group();
      stance.add(katana);
      katana.position.set(-1.015, -0.315, 0);
      katana.rotation.z = 0.411;
      const steel = parts(s, katana);
      steel.cut('*#DAE6ED', [-0.037, 0.625, 0], [[0.04, 0], [0.026, 0.46], [-0.03, 1.128], [-0.112, 1.253], [-0.09, 1.074], [-0.051, 0.405], [-0.037, 0]], 0.028);
      steel.rod('*#B68B58', [0, -0.016, 0], [0, 0.012, 0], 0.138);
      steel.rod('#5E2726', [0, -0.343, 0], [0, 0, 0], 0.041);
      for (let j = 0; j < 6; j++) steel.ring('#C9AA83', [0, -0.064 - j * 0.047, 0], 0.039, 0.006).rotation.x = 1.312;
      steel.rod('*#D6A156', [0, -0.362, 0], [0, -0.303, 0], 0.046);
      const charge = new THREE.Group();
      katana.add(charge);
      steel.rod('+#FFCE42', [0.031, 0.073, 0.023], [-0.047, 1.135, 0.026], 0.016, 0.009, charge);
      for (let j = 0; j < 5; j++) {
        const a = 0.186 + 0.177 * j;
        const d = j % 2 ? -1 : 1;
        steel.rod('+#FFEAA3', [-0.02, a, 0.026], [d * 0.106, a + 0.096, 0.026], 0.003, 0.011, charge);
        steel.rod('+#FFEAA3', [d * 0.106, a + 0.096, 0.026], [-0.026, a + 0.186, 0.026], 0.01, 0.002, charge);
      }
      popIn(s, katana, 0.172, 0.162, 1, 'power2.out');
      popIn(s, charge, 0.319, 0.076);
      s.tl.to(katana.rotation, { z: -0.246, duration: 0.149, ease: 'power2.inOut' }, 0.181);
      s.tl.to(katana.position, { x: 0.204, y: 0.212, duration: 0.112, ease: 'power1.inOut' }, 0.419);
      s.tl.to(katana.rotation, { z: -2.596, y: -0.178, duration: 0.102, ease: 'power1.in' }, 0.417);
      s.tl.to(katana.rotation, { z: -2.413, y: -0.016, duration: 0.172, ease: 'elastic.out(1,0.434)' }, 0.52);
      s.tl.to(charge.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.126 }, 0.534);
      s.tl.to(katana.position, { x: 0.406, y: 0.072, duration: 0.234, ease: 'sine.inOut' }, 0.562);
      s.drop(stance, 0.794, 0.161);
      s.at(0.34, () => {
        katana.localToWorld(blade.set(-0.112, 1.253, 0.035));
        s.fx.bolt(s.p(-0.9, 3.4, 0), blade, { color: '#FFE08A', width: 0.023, jitter: 0.12, segments: 12, branches: 2, duration: 0.2, intensity: 3.9 });
        s.fx.slash(s.p(-0.82, 0.68, 0.2), { color: '#FFE9B0', angle: Math.PI / 2 - 0.2, length: 0.55, width: 0.03, duration: 0.24, intensity: 5 });
        glint(s, blade, { color: '#FFF2C0', size: 0.45 });
        s.fx.light(blade, { color: '#FFD27A', intensity: 5, duration: 0.3, distance: 4 });
      });
      const hit = onDisc(s, 0.78, -0.17, 0.02);
      s.at(0.52, () => {
        // The stepped leader in the entrance follows the edge of the glass into this impact.
        s.fx.shockwave(hit, { color: '#FFC94A', radius: 0.6, duration: 0.35, facing: 'y', intensity: 2.5, thickness: 0.12 });
        sparks(s, hit, { color: ['#FFE08A', '#FFFFFF'], count: 18, speed: [2, 4.5] });
        s.fx.light(hit, { color: '#FFC94A', intensity: 5.2, duration: 0.4, distance: 4 });
        s.fx.flash('#FFF0C8', 0.058, 0.17);
        s.fx.shake(0.18);
      });
      sfx(s, 0, 'card_whoosh', 0.3, 1.8);
      sfx(s, 0.52, 'mythic_thunder', 0.35, 1.1);
    },
  },

  // Jin Kazama — the Devil Gene's black tattoo burns up his arm, Heat Burst detonates in blue lightning around the slab,
  // and a Heat Smash lands with a red-and-blue crack.
  'jin-kazama': (s) => {
    const R = '#D32F2F';
    const B = '#4FC3F7';
    const tattoo: Draw = (c, w, h) => {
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
    };
    const x = s.fit(1.079, 0.941);
    const hit = new THREE.Vector3();
    const HB = 0.24;
    // The jab starts the blue burst. Each stud rides a separate knuckle.
    // The second arm winds up as the first retracts, then lands the smash.
    for (const sign of [-1, 1]) {
      const jab = sign < 0;
      const t = jab ? 0 : 0.228, impact = jab ? HB : 0.56;
      const start = s.p(sign * x, jab ? 0.14 : 0.63, -0.223);
      const fist = miniature(s, start);
      const glove = hand(s, fist.pivot, '#372A2E');
      const root = glove.root;
      root.scale.set(-sign * 1.423, 1.423, 1.423);
      root.rotation.set(0.214, sign * 2.657, -sign * 0.466, 'ZXY');
      fist.rod('#AD7051', [0, -0.722, 0], [0, -0.221, 0], 0.167, 0.102, root);
      fist.rod('#AF202D', [0, -0.308, 0], [0, -0.117, 0], 0.121, 0.132, root);
      for (let j = 0; j < 3; j++) {
        const y = -0.287 + j * 0.061;
        fist.rod('*#B8B8BE', [0, y, 0], [0, y + 0.013, 0], 0.137, 0.137, root);
      }
      // Conform the ink to the tapered forearm instead of floating a
      // rectangle in front of it. Only the marked arm carries the tattoo.
      if (jab) {
        const ink = fist.print(tattoo, [0, -0.481, 0], 0.252, 0.291, root);
        const mesh = new THREE.PlaneGeometry(0.252, 0.291, 14, 3);
        const pos = mesh.getAttribute('position');
        for (let i = 0; i < pos.count; i++) {
          const y = pos.getY(i), a = pos.getX(i) / 0.147;
          const radius = 0.102 + (0.259 - y) * 0.13 + 0.002;
          pos.setXYZ(i, -Math.sin(a) * radius, y, -Math.cos(a) * radius);
        }
        mesh.computeVertexNormals();
        ink.geometry.dispose();
        ink.geometry = s.fx.track(mesh);
      } else {
        for (let j = 0; j < 5; j++) {
          const y = -0.534 + j * 0.041;
          fist.rod(j % 2 ? '#8D1521' : '#3A3033', [0, y, 0], [0, y + 0.041, 0],
            0.113 + (-0.221 - y) * 0.13, 0.108 + (-0.221 - y) * 0.13, root);
        }
      }
      fist.rod('#23232F', [0, -0.752, 0], [0, -0.616, 0], 0.205, 0.168, root);
      fist.rod('*#B6BBC5', [0, -0.638, 0], [0, -0.611, 0], 0.181, 0.184, root);
      fist.ball('#A41824', [0, 0.021, -0.039], [0.163, 0.132, 0.055], root);
      const studs = glove.fingers.map(({ base }, i) => {
        fist.ball('#801925', [0, -0.011, -0.024], [0.041, 0.061, 0.047], base);
        fist.ball('*#D6C9B9', [0, 0.019, -0.064], [0.036, 0.034, 0.023], base);
        fist.ball('*#8E949A', [base.position.x, 0.027, -0.084], [0.029, 0.031, 0.023], root);
        const tip = fist.ball('*#C8C7CD', [0, 0.019, -0.08], [0.022, 0.024, 0.024], base);
        s.at(impact - 0.092 + i * 0.023, () => {
          const p = tip.getWorldPosition(new THREE.Vector3());
          s.fx.bolt(p, s.onSlab(sign * 0.494, 0.442 - i * 0.244, 0.081), { color: jab ? B : R, width: 0.012, jitter: 0.122, duration: 0.095, segments: 7, intensity: 3.17 });
        });
        return tip;
      });
      const curl = { n: 0.073 };
      fist.show(t, jab ? 0.651 : 0.877, 0.147);
      s.tl.to(curl, { n: 0.979, duration: impact - t - 0.081, onUpdate: () => glove.pose(curl.n, (1 - curl.n) * 0.222, curl.n) }, t);
      s.tl.to(root.rotation, { x: 1.257, y: sign * 3.028, z: sign * 0.431, duration: 0.128, ease: 'power2.in' }, impact - 0.128);
      const to = s.p(sign * x * 0.795, jab ? 0.242 : -0.384, s.fit(0.607, 0.411));
      s.tl.to(fist.carrier.position, { x: to.x, y: to.y, z: to.z, duration: 0.144, ease: 'power3.in' }, impact - 0.144);
      s.at(impact, () => {
        const at = studs[1]!.getWorldPosition(new THREE.Vector3());
        if (!jab) hit.copy(at);
        sparks(s, at, { color: [jab ? B : R, '#F5F5FF'], dir: s.toCam, cone: 1.52, count: 16 });
      });
      const rest = s.p(sign * x, jab ? -0.11 : 0.111, 0.014);
      s.tl.to(root.rotation, { x: 0.248, y: sign * 2.428, z: -sign * 0.512, duration: 0.281, ease: 'power3.out' }, impact + 0.049);
      s.tl.to(fist.carrier.position, { x: rest.x, y: rest.y, z: rest.z, duration: 0.26, ease: 'power2.out' }, impact + 0.046);
    }
    lamp(s, 0.02, s.p(-x, 0.15, 0.35), R, 4.27, 0.5);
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
    // A lilac panicle is drawn through the vortex, leaving the fruit
    // and falling petals in its wake.
    const sprig = group(s, at);
    faceCam(s, sprig);
    const botany = parts(s, sprig);
    const stem = '#425746';
    botany.rod(stem, [0, -0.643, 0.013], [0.049, 0.379, 0.026], 0.027, 0.005);
    for (let j = 0; j < 17; j++) {
      const floret = new THREE.Group();
      sprig.add(floret);
      const a = j * 2.396;
      const r = 0.173 * Math.sqrt(1 - j / 17);
      const y = -0.126 + 0.033 * j;
      floret.position.set(0.046 + Math.cos(a) * r, y, 0.046 + Math.sin(a) * r * 0.76);
      floret.rotation.set(0.311 * Math.sin(a), 0.574 * Math.cos(a), a);
      botany.rod(stem, [0.022, y - 0.093, 0], [floret.position.x, y, floret.position.z], 0.007, 0.005);
      for (let i = 0; i < 4; i++) {
        const angle = i * Math.PI / 2;
        const tint = ['#AA6BC1', '#E3BFF4', '#9150B9', '#D090D3'][j % 4]!;
        const petal = botany.ball(tint, [0.047 * Math.cos(angle), 0.047 * Math.sin(angle), 0.023], [0.057, 0.034, 0.023], floret);
        petal.rotation.z = angle;
      }
      botany.ball('#F6EDBF', [0, 0, 0.037], [0.021, 0.021, 0.021], floret);
      popIn(s, floret, 0.09 + j * 0.012, 0.139);
      s.tl.to(floret.position, { x: floret.position.x + Math.cos(a) * 0.482, y: y + 0.227 + 0.291 * Math.sin(a), z: 0.261, duration: 0.27, ease: 'power2.out' }, 0.513 + j * 0.004);
      s.tl.to(floret.rotation, { z: a + 3.218, duration: 0.323, ease: 'sine.inOut' }, 0.527);
    }
    for (const d of [-1, 1]) {
      botany.ball('#6B8956', [d * 0.139, -0.238, 0.018], [0.086, 0.222, 0.041]).rotation.z = -d * 1.177;
      const berry = new THREE.Group();
      sprig.add(berry);
      berry.position.set(d * 0.09, -0.402 + 0.042 * d, 0.087);
      botany.rod(stem, [-0.09 * d, 0.114, -0.076], [0, 0.059, 0], 0.009, 0.006, berry);
      botany.ball('#9BA950', [0, 0, 0], [0.094, 0.121, 0.091], berry);
      for (let i = 0; i < 3; i++) {
        const line = botany.ring('#C9C97B', [0, 0, 0], 0.092, 0.003, berry);
        line.scale.y = 1.312;
        line.rotation.y = Math.PI * i / 3;
      }
      botany.ball('#F5F5AD', [-0.037, 0.042, 0.077], [0.021, 0.031, 0.013], berry);
    }
    popIn(s, sprig, 0.065, 0.249, s.fit(1.13, 0.933), 'power2.out');
    s.tl.fromTo(sprig.rotation, { z: sprig.rotation.z + 1.673 }, { z: sprig.rotation.z - 0.291, duration: 0.427, ease: 'power2.out' }, 0.046);
    moveTo(s, sprig, s.p(s.fit(-1.143, -0.969), 0.084, 0.478), 0.096, 0.336, 'sine.out');
    s.drop(sprig, 0.649, 0.172);

    // Both velvet cords terminate at the same bail. The pendant twists
    // around its vertical axis as the decaying swing crosses centre.
    const pend = group(s, s.p(s.fit(1.031, 0.881), 1.048, 0.151));
    faceCam(s, pend);
    const neck = parts(s, pend);
    const velvet = solidMat(s, '#1A1021', { metal: 0.1, rough: 0.906, emissive: '#251135', emissiveIntensity: 0.558 });
    const cords = [-1, 1].map(() => strand(s, pend, velvet, 14));
    const star = new THREE.Group();
    pend.add(star);
    const silver = '*#E3D7E8';
    neck.ring(silver, [0, 0.281, 0], 0.044, 0.013, star);
    neck.cut(silver, [0, 0, 0], starShape(0.327, 0.142, 8), 0.056, star);
    neck.cut('*#20152D', [0, 0, 0.034], starShape(0.287, 0.117, 8), 0.036, star);
    neck.ring('*#955EB7', [0, 0, 0.059], 0.088, 0.012, star);
    const jewel = neck.part(new THREE.OctahedronGeometry(0.083), '*#E4D7F9', [0, 0, 0.071], star);
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * TAU;
      neck.rod('*#614699', [Math.cos(a) * 0.082, Math.sin(a) * 0.082, 0.053], [Math.cos(a) * 0.241, Math.sin(a) * 0.241, 0.053], 0.012, 0.003, star);
    }
    const swing = { t: 0 };
    const position = () => {
      const t = swing.t;
      const a = Math.exp(-3.882 * t) * 0.359 * Math.cos(13.357 * t);
      star.position.set(Math.sin(a) * 0.871, -Math.cos(a) * 0.871, 0.046);
      star.rotation.set(0.132, Math.cos(9.486 * t) * 1.317 * Math.exp(-1.942 * t), a, 'ZXY');
      for (let i = 0; i < cords.length; i++) {
        const cord = cords[i]!, d = i ? 1 : -1;
        for (let j = 0; j <= 14; j++) {
          const u = j / 14;
          cord.pts[j]!.set(d * 0.246 * (1 - u) + u * Math.sin(a) * 0.596, -u * Math.cos(a) * 0.596, u * 0.046 - 0.061 * Math.sin(Math.PI * u));
        }
        cord.bend(0.022);
      }
    };
    position();
    popIn(s, pend, 0.196, 0.218, s.fit(1.157, 0.972));
    s.tl.to(swing, { t: 0.852, duration: 0.852, ease: 'none', onUpdate: position }, 0.199);
    lamp(s, 0.26, s.p(0.92, 0.55, 0.5), '#E8E3D9', 4.7, 0.6);
    s.at(0.44, () => glint(s, jewel.getWorldPosition(new THREE.Vector3()), { color: '#FFFFFF', size: 0.347 }));
    s.drop(pend, 0.877, 0.148);
    sfx(s, 0, 'mythic_portal', 0.35, 1.2);
    sfx(s, 0.44, 'rarity_rare', 0.25, 1.4);
  },

  // Wasp — Janet shrinks to a glowing speck on buzzing wings, zig-zags round the slab and lands two "Wasp's Sting"
  // bio-electric blasts.
  wasp: (s) => {
    const Y = '#FFD23A';
    const bug = group(s);
    bug.quaternion.copy(s.fx.camera.quaternion);
    const flight = new THREE.Group();
    bug.add(flight);
    const suit = parts(s, flight);
    suit.ball('#181D26', [0, -0.003, 0], [0.062, 0.114, 0.051]);
    suit.ball('#F6C52F', [0, 0.044, 0.024], [0.078, 0.068, 0.042]);
    suit.ball('#2D2A2B', [0, 0.144, 0], [0.066, 0.071, 0.061]);
    suit.box('*#EDB739', [0, 0.152, 0.053], [0.01, 0.086, 0.009]);
    suit.ring('*#ECB943', [0, -0.04, 0], 0.059, 0.011).rotation.x = Math.PI / 2;
    const film = solidMat(s, '#B1DBEE', { opacity: 0.638, rough: 0.18, metal: 0.15, emissive: '#68A0CA', emissiveIntensity: 0.63 });
    const wing = shapeGeo([[0, 0], [0.15, 0.224], [0.294, 0.29], [0.319, 0.258],
      [0.291, 0.157], [0.132, 0.058]], 0.004);
    const wrists: THREE.Object3D[] = [];
    const calm = s.ctx.sm.rig.calm;
    for (const sign of [-1, 1]) {
      const pair = new THREE.Group();
      flight.add(pair);
      pair.position.set(sign * 0.044, 0.052, -0.031);
      pair.scale.x = sign;
      suit.part(wing, film, [0.159, 0.145, 0], pair);
      suit.rod('#F1E3B2', [0, 0, 0], [0.15, 0.224, 0], 0.008, 0.005, pair);
      suit.rod('#FFDA79', [0.15, 0.224, 0], [0.294, 0.29, 0], 0.005, 0.002, pair);
      suit.rod('#C5E4F9', [0, 0, 0], [0.281, 0.227, 0], 0.006, 0.003, pair);
      const rear = suit.part(wing, film, [0.144, 0.018, -0.014], pair);
      rear.rotation.z = -0.583;
      rear.scale.set(0.79, 0.556, 1);
      const beat = calm ? 0.27 : 1.061;
      s.tl.fromTo(pair.rotation, { y: sign * -beat, z: sign * 0.058 }, {
        y: sign * 0.544, z: sign * -0.365, duration: calm ? 0.115 : 0.053,
        ease: 'sine.inOut', repeat: calm ? 6 : 14, yoyo: true,
      }, 0);
      suit.ball('+#F9BC34', [0.028 * sign, 0.148, 0.052], [0.021, 0.024, 0.009]).rotation.z = -0.358 * sign;
      suit.rod('#292636', [0.043 * sign, 0.057, 0.011], [0.118 * sign, 0.002, 0.052], 0.028, 0.019);
      suit.rod('#B68A36', [0.118 * sign, 0.002, 0.052], [0.108 * sign, -0.091, 0.127], 0.026, 0.02);
      wrists.push(suit.ball('+#FFD639', [0.108 * sign, -0.103, 0.127], [0.024, 0.03, 0.023]));
      const knee = sign > 0 ? 0.112 : -0.065;
      suit.rod('#201D27', [0.027 * sign, -0.072, 0], [0.069 * sign, -0.185, knee], 0.034, 0.026);
      suit.rod('*#D69F34', [0.069 * sign, -0.185, knee], [0.069 * sign, -0.301, knee - 0.102], 0.026, 0.014);
    }
    const mobile = s.fx.camera.aspect < 0.761;
    const x = mobile ? 0.84 : 1.05;
    const pts = [s.p(-x, 0.668, 0.162), s.p(-x + 0.19, -0.077, 0.259), s.p(-x, -0.403, 0.213),
      s.p(-0.54, -0.236, -0.291), s.p(0.538, 0.684, -0.279), s.p(x, 0.663, 0.169), s.p(x - 0.07, 0.014, 0.166)];
    const D = 0.46;
    along(s, bug, pts, 0, D, 'sine.inOut');
    trailFor(s, bug, 0, D, { color: Y, width: 0.028, length: 10, intensity: 1.32 });
    const size = mobile ? 0.861 : 1.109;
    popIn(s, flight, 0, 0.087, size * 0.787, 'sine.out');
    s.tl.to(flight.scale, { x: 0.273, y: 0.273, z: 0.273, duration: 0.09, ease: 'sine.in' }, 0.125);
    s.tl.to(flight.scale, { x: size, y: size, z: size, duration: 0.181, ease: 'power1.out' }, 0.275);
    const lean = calm ? 0.19 : 1;
    s.tl.to(flight.rotation, { z: -lean * 1.128, duration: 0.194, ease: 'sine.inOut' }, 0.071);
    s.tl.to(flight.rotation, { z: lean * 0.271, duration: 0.177, ease: 'sine.inOut' }, 0.265);
    for (let i = 0; i < 2; i++) {
      const tgt = onDisc(s, 0.354 + i * 0.421, 0.458 - i * 0.226, 0.03);
      const t = D + i * 0.117;
      s.tl.to(flight.position, { y: 0.087, duration: 0.055, repeat: 1, yoyo: true, ease: 'power2.out' }, t);
      s.at(t, () => {
        const hand = wrists[i]!.getWorldPosition(new THREE.Vector3());
        s.fx.bolt(hand, tgt, { color: Y, width: 0.013, jitter: 0.124, segments: 8, branches: 1, duration: 0.105, intensity: 3.1 });
        sparks(s, tgt, { color: [Y, '#FFFFFF'], count: 10 });
        s.fx.light(tgt, { color: Y, intensity: 4, duration: 0.227, distance: 3 });
      });
    }
    s.drop(bug, 0.746, 0.162);
    sfx(s, 0, 'mythic_charge', 0.2, 2.2);
    sfx(s, D, 'vfx_lightning', 0.3, 1.6);
  },

  // Miles Morales — his spider emblem is sprayed beside the slab Brooklyn-style (red drips and all), then a Venom
  // Strike pops off the other side in yellow bio-electricity.
  'miles-morales': (s) => {
    const RED = '#E0141E';
    const x = s.fit(1.071, 0.928);
    const tagAt = s.p(-x, 0.254, -0.051);
    const studio = group(s, s.p(-x, -0.457, 0.215));
    faceCam(s, studio);
    const can = new THREE.Group();
    studio.add(can);
    const paint = parts(s, can);
    const black = '*#242232', silver = '*#A4B3BE';
    paint.rod(black, [0, -0.271, 0], [0, 0.161, 0], 0.134, 0.136);
    paint.rod(silver, [0, 0.16, 0], [0, 0.207, 0], 0.134, 0.071);
    for (const y of [-0.268, 0.152]) paint.ring(silver, [0, y, 0], 0.131, 0.012).rotation.x = 1.571;
    paint.rod('#CB1E2A', [0, 0.211, 0], [0, 0.284, 0], 0.061, 0.057);
    const jet = paint.ball('#F6D6C1', [0, 0.249, 0.053], [0.026, 0.021, 0.008]);
    paint.ring('#C22638', [0, -0.067, 0.115], 0.092, 0.014);
    paint.rod('#CB1E2A', [-0.092, -0.142, 0.141], [0.096, 0.056, 0.142], 0.018, 0.016);
    for (const sign of [-1, 1]) paint.ball('#F5F1E9', [0.04 * sign, -0.034, 0.139], [0.025, 0.046, 0.01]).rotation.z = -0.467 * sign;
    can.rotation.z = 0.413;
    popIn(s, studio, 0, 0.141, s.fit(1.175, 0.973));
    s.tl.to(can.rotation, { z: -0.568, duration: 0.117, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.056);
    s.tl.to(can.rotation, { z: 0.211, duration: 0.283, ease: 'sine.inOut' }, 0.291);
    for (let i = 0; i < 6; i++) {
      s.at(0.064 + i * 0.036, () => {
        const nozzle = jet.getWorldPosition(new THREE.Vector3());
        const direction = tagAt.clone().sub(nozzle).addScaledVector(s.right, Math.sin(1.53 * i) * 0.226).normalize();
        burst(s, { at: nozzle, count: 11, spread: 0.017, velocity: { dir: direction, cone: 0.258, speed: [2.4, 4.344] }, size: [0.013, 0.032], shape: 'dot', blend: 'alpha', color: [RED, '#FF3A36', '#C11814'], life: [0.104, 0.18], gravity: 0.622 });
        smoke(s, nozzle, { count: 2, color: ['#C02529', '#E7354B'], spread: 0.052, size: [0.079, 0.162], rise: [0.539, 1.823], opacity: [0.262, 0.419], life: [0.121, 0.192] });
      });
    }
    const paintRun = group(s, tagAt);
    faceCam(s, paintRun);
    const wet = parts(s, paintRun);
    for (let i = 0; i < 5; i++) {
      const flow = new THREE.Group();
      paintRun.add(flow);
      flow.position.set((i - 2) * 0.118, -0.048, 0.021);
      const h = [0.169, 0.389, 0.299, 0.468, 0.231][i]!;
      wet.rod(RED, [0, 0, 0], [0, -h, 0], 0.013, 0.007, flow);
      wet.ball(RED, [0, -h, 0], [0.022, 0.03, 0.019], flow);
      flow.scale.y = 0.001;
      s.tl.to(flow.scale, { y: 1, duration: 0.42, ease: 'power1.inOut' }, 0.142 + i * 0.041);
    }
    s.drop(paintRun, 0.724, 0.136);
    s.drop(studio, 0.61, 0.203);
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
    // The charge runs down the glove to the fingertips. It releases
    // only once the fingers have closed and the wrist reaches its stop.
    const hit = s.p(0.91, -0.369, 0.32);
    const reach = group(s, s.p(x, 0.537, 0.048));
    faceCam(s, reach);
    const glove = hand(s, reach, black, RED);
    const palm = parts(s, glove.root);
    palm.rod('#B82130', [0, -0.289, 0], [0, -0.169, 0], 0.124, 0.108);
    palm.rod(black, [0, -0.423, 0], [0, -0.266, 0], 0.141, 0.131);
    for (let i = 0; i < 4; i++) {
      const digit = glove.fingers[i]!;
      palm.rod(RED, [0, 0, 0], [0, 0.048, 0], 0.03, 0.023, digit.joints[2]!);
      palm.rod(RED, [0, -0.164, 0.069], [0.073 * (i - 1.5), 0.101, 0.047], 0.011, 0.005);
      s.at(0.214 + i * 0.027, () => {
        const finger = digit.end.getWorldPosition(new THREE.Vector3());
        s.fx.bolt(finger, finger.clone().addScaledVector(s.up, 0.334).addScaledVector(s.right, 0.169 * (i - 1.5)), { color: '#FFD454', width: 0.013, jitter: 0.31, segments: 7, duration: 0.126, intensity: 3.393 });
      });
    }
    glove.root.rotation.set(0.071, -0.861, -0.178);
    const close = { u: 0 };
    popIn(s, reach, 0.103, 0.156, s.fit(1.596, 1.263), 'power2.out');
    s.tl.to(close, { u: 1, duration: 0.101, ease: 'power1.in', onUpdate() {
      glove.pose(close.u, 0.237 - 0.217 * close.u, close.u * 0.949);
    } }, 0.246);
    s.tl.to(glove.root.rotation, { x: 1.059, y: -0.282, z: 0.272, duration: 0.119, ease: 'power2.in' }, 0.237);
    moveTo(s, reach, hit, 0.235, 0.125, 'power2.in');
    moveTo(s, reach, s.p(x, 0.015, 0.241), 0.38, 0.257, 'power2.out');
    s.tl.to(glove.root.rotation, { x: 0.517, y: 0.361, z: -0.301, duration: 0.307, ease: 'sine.out' }, 0.382);
    s.drop(reach, 0.753, 0.166);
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
    const x = s.fit(1.043, 0.921);
    const hands = [-1, 1].map((sign, i) => {
      const arm = miniature(s, s.p(sign * x, -0.346, -0.018));
      const palm = hand(s, arm.pivot, '#794C3A', '#EBD8BE');
      const root = palm.root;
      root.scale.set(1.415 * sign, 1.415, 1.415);
      root.rotation.set(0.081, sign * 0.478, -sign * 0.964, 'ZYX');
      arm.rod('#855443', [0, -0.466, 0], [0, -0.127, 0], 0.123, 0.092, root);
      arm.rod('*#B17D38', [0, -0.397, 0], [0, -0.204, 0], 0.146, 0.118, root);
      arm.part(new THREE.OctahedronGeometry(0.066), '#AF2438', [0, -0.313, 0.129], root);
      for (let j = 0; j < 3; j++) {
        const hoop = arm.ring('*#FFCE6D', [0, -0.201 - j * 0.098, 0], 0.136 + j * 0.011, 0.014, root);
        hoop.rotation.x = 1.473;
        s.tl.to(hoop.rotation, { x: 1.721, duration: 0.106 + j * 0.012, repeat: 5, yoyo: true, ease: 'sine.inOut' }, 0.182 + i * 0.04);
      }
      const cape = drape(s.ctx, s.tl, i * 4, 108, 0.659, 0.763, (c, w, h) => {
        c.fillStyle = '#202738';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#D6AF53';
        for (const x of [0, 0.913]) c.fillRect(x * w, 0, w * 0.087, h);
        c.fillStyle = '#DDE8FB';
        c.fillRect(0, h * 0.924, w, h * 0.042);
      }, sign * 0.971, 0.387);
      arm.pivot.add(cape);
      cape.position.set(0, -0.437, -0.153);
      s.tl.to(cape.rotation, { z: sign * 0.57, x: -0.492, duration: 0.211, repeat: 3, yoyo: true, ease: 'sine.inOut' }, 0.046);
      arm.show(0.049 * i, 0.873, 0.164);
      const spread = { n: 0.806 };
      palm.pose(0.806, 0.103, 0.712);
      s.tl.to(spread, { n: 0.103, duration: 0.129, ease: 'power2.out', onUpdate: () =>
        palm.pose([spread.n * 0.381, spread.n, spread.n + 0.058, spread.n + 0.069], 0.244, spread.n * 0.884) }, 0.085 + i * 0.067);
      s.tl.to(arm.pivot.position, { y: 0.773, duration: 0.223, ease: 'power2.out' }, 0.027 + i * 0.081);
      s.tl.to(root.rotation, { z: sign * 0.143, y: -sign * 0.577, duration: 0.28, ease: 'power1.inOut' }, 0.055 + i * 0.062);
      s.tl.to(root.rotation, { z: -sign * 0.502, y: -sign * 0.195, x: 0.494, duration: 0.261, ease: 'sine.inOut' }, 0.512);
      s.tl.to(arm.pivot.position, { y: 0.281, duration: 0.358, ease: 'sine.inOut' }, 0.541);
      const water = Array.from({ length: 11 }, (_, j) => arm.ball(j % 3 ? '*#78C0DB' : '#9CE3FF', [0, 0, 0], [0.023, 0.056, 0.024]));
      const f = { a: 0 };
      s.tl.to(f, { a: 1, duration: 0.698, ease: 'sine.inOut', onUpdate: () => {
        water.forEach((drop, j) => {
          const u = j / 11, turn = TAU * u + sign * (s.ctx.sm.rig.calm ? 1.051 : 8.613) * f.a;
          const radius = 0.303 + 0.046 * Math.sin(turn + u);
          drop.position.set(radius * Math.cos(turn), -0.438 + u * 0.714 + 0.791 * f.a, radius * Math.sin(turn));
          drop.rotation.z = sign * 0.74 * Math.sin(turn);
          drop.scale.y = 0.032 + f.a ** 3 * 0.099;
        });
      } }, 0.215);
      return palm;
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
        const palm = hands[i % 2]!;
        const finger = palm.fingers[i === 2 ? 1 : 0]!.end.getWorldPosition(new THREE.Vector3());
        const from = h.clone().setY(h.y + 3.125).addScaledVector(s.right, i === 1 ? 0.311 : -0.313);
        s.fx.bolt(from, finger, { color: '#A8D9FF', width: 0.019, jitter: 0.123, segments: 11, branches: 2, duration: 0.113, intensity: 2.67 });
        s.fx.bolt(finger, h, { color: i === 1 ? '#C3EEFF' : '#86B5FF', width: 0.019, jitter: 0.159, segments: 14, branches: 2, duration: 0.146, intensity: 2.624 });
        glint(s, finger, { color: W, size: 0.33, life: 0.121 });
        s.fx.shockwave(h, { color: W, radius: 0.5, duration: 0.3, facing: 'y', intensity: 2.5, thickness: 0.12 });
        sparks(s, h, { color: [W, '#FFFFFF'], count: 14 });
        s.fx.light(h, { color: '#8AB8FF', intensity: 6, duration: 0.29, distance: 3.4 });
        if (i === 2) {
          s.fx.flash('#A6CFFF', 0.06, 0.15);
          s.fx.shake(0.22);
        }
      });
    });
    s.at(0.534, () => {
      const a = hands[0]!.fingers[1]!.end.getWorldPosition(new THREE.Vector3());
      const b = hands[1]!.fingers[1]!.end.getWorldPosition(new THREE.Vector3());
      const top = s.p(0, 1.318, -0.491);
      for (const p of [a, b]) s.fx.bolt(p, top, { color: '#AFC2FD', width: 0.011, branches: 2, segments: 11, duration: 0.124, jitter: 0.084 });
      burst(s, { at: top, count: 21, size: [0.025, 0.045], shape: 'dot', color: [W, '#9BD7F8'], gravity: 3.238,
        velocity: { dir: s.up, speed: [1.046, 2.13], cone: 1.841 }, life: [0.212, 0.359] });
    });
    sfx(s, 0, 'card_whoosh', 0.3, 0.6);
    sfx(s, 0.24, 'mythic_thunder', 0.45, 1.0);
  },
};

export default SET;
