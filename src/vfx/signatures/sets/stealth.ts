import * as THREE from 'three/webgpu';
import {
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
  embers,
  emblem,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  motes,
  ngonPts,
  path,
  poly,
  popIn,
  prop,
  radial,
  shapeGeo,
  shards,
  smoke,
  solidMat,
  sparks,
  sprite,
  spriteMat,
  starPts,
  streaks,
  text,
  word,
} from '../kit';
import { miniature, parts, strand } from './miniature';
import { BENDS, instrument } from '../../entrances/instruments';
import { hand as makeHand } from './hand';

/**
 * Signatures — set "stealth" (see ../kit.ts for the contract).
 *
 * The stealth entrance ("Shunshin") already owns a smoke poof, three kunai streaks and a corner glint at
 * sig + 0.22 s. These flourishes stay precise around it: one object, one gesture, one sound per beat —
 * the thief's calling card, the assassin's blade, the hunter's sight.
 */

const TAU = Math.PI * 2;
type Tuple = [number, number, number];
type Pt = [number, number];
interface TrailOpt {
  color: THREE.ColorRepresentation;
  width?: number;
  length?: number;
  intensity?: number;
}

/* ── shared helpers ─────────────────────────────────────────────────────── */

/** Screen-aligned frame at the slab's rest centre: local x right, y up, z toward the camera (≈ s.p space). */
function frame(s: Sig): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(s.center);
  g.quaternion.copy(s.fx.camera.quaternion);
  g.updateMatrixWorld(true);
  return g;
}

/** World point → frame-local tuple. */
function local(F: THREE.Object3D, w: THREE.Vector3): Tuple {
  const v = F.worldToLocal(w.clone());
  return [v.x, v.y, v.z];
}

/** Frame-local point → world. */
function world(F: THREE.Object3D, x: number, y: number, z: number): THREE.Vector3 {
  return F.localToWorld(new THREE.Vector3(x, y, z));
}

/** Current world position of a local point on a (moving) object. */
function worldOf(obj: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Vector3 {
  obj.updateWorldMatrix(true, false);
  return obj.localToWorld(new THREE.Vector3(x, y, z));
}

function flat(v: THREE.Vector3, fallback: THREE.Vector3): THREE.Vector3 {
  const f = new THREE.Vector3(v.x, 0, v.z);
  return f.lengthSq() < 1e-6 ? f.copy(fallback) : f.normalize();
}

/** World point on the pedestal disc: x along the camera's right, z toward the camera (both horizontal). */
function floorAt(s: Sig, x: number, z: number, lift = 0.02): THREE.Vector3 {
  const r = flat(s.right, new THREE.Vector3(1, 0, 0));
  const f = flat(s.toCam, new THREE.Vector3(0, 0, 1));
  return s.disc.clone().addScaledVector(r, x).addScaledVector(f, z).setY(s.disc.y + lift);
}

/** Turn a world-space object so its local +z faces the camera horizontally. */
function yawToCam(s: Sig, obj: THREE.Object3D): void {
  obj.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
}

/** Plane mapped to the [u0, u1] × [v0, v1] window of its texture (atlas cells, split halves). */
function cellPlane(w: number, h: number, u0: number, u1: number, v0 = 0, v1 = 1): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
  uv.needsUpdate = true;
  return g;
}

/** Move `obj` along a smooth curve through `pts` (world or parent space), optionally leaving a ribbon trail. */
function along(s: Sig, obj: THREE.Object3D, pts: THREE.Vector3[], o: { t?: number; dur?: number; ease?: string; trail?: TrailOpt } = {}): void {
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  const t = o.t ?? 0;
  const dur = o.dur ?? 0.5;
  const st = { u: 0 };
  curve.getPoint(0, obj.position);
  let stop: ((fade?: number) => void) | null = null;
  const tr = o.trail;
  if (tr) s.at(t, () => void (stop = s.fx.trail(obj, { color: tr.color, width: tr.width ?? 0.04, length: tr.length ?? 16, intensity: tr.intensity ?? 1.4 })));
  s.tl.to(st, { u: 1, duration: dur, ease: o.ease ?? 'none', onUpdate: () => void curve.getPoint(st.u, obj.position) }, t);
  s.at(t + dur, () => stop?.(0.25));
}

/** Symmetric outline from its right half (first and last points on the axis). */
function mirror(half: readonly Pt[]): Pt[] {
  const left = half.slice(1, -1).reverse().map(([x, y]): Pt => [-x, y]);
  return [...half, ...left];
}

/** Canvas-style outline (y down) → world shape points (y up), scaled. */
function toWorldPts(pts: readonly Pt[], sc: number): Pt[] {
  return pts.map(([x, y]): Pt => [x * sc, -y * sc]);
}

/** Unit outline → canvas px around (cx, cy). */
function toCanvas(pts: readonly Pt[], cx: number, cy: number, sc: number): Pt[] {
  return pts.map(([x, y]): Pt => [cx + x * sc, cy + y * sc]);
}

function ellipse(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, rot = 0): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, TAU);
  c.fillStyle = fill;
  c.fill();
}

/** Gently curved single-edged blade along +x from the origin (not re-centred: the origin is the hilt). */
function bladeGeo(len: number, w: number, curve: number, depth = 0.01): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  const n = 10;
  const cy = (x: number) => curve * (x / len) ** 2;
  shape.moveTo(0, -w / 2);
  for (let i = 1; i <= n; i++) {
    const x = (i / n) * len;
    shape.lineTo(x, cy(x) - (w / 2) * (1 - (0.3 * i) / n));
  }
  shape.lineTo(len + w * 1.2, cy(len) + w * 0.25);
  for (let i = n; i >= 0; i--) {
    const x = (i / n) * len;
    shape.lineTo(x, cy(x) + w / 2);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 2 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Crescent outline (world units), horns pointing right. */
function crescent(r: number): Pt[] {
  const pts: Pt[] = [];
  for (let i = 0; i <= 14; i++) {
    const a = 0.32 * Math.PI + (i / 14) * 1.36 * Math.PI;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  for (let i = 0; i <= 12; i++) {
    const a = 1.56 * Math.PI - (i / 12) * 1.12 * Math.PI;
    pts.push([0.38 * r + Math.cos(a) * 0.78 * r, Math.sin(a) * 0.78 * r]);
  }
  return pts;
}

/* ── outlines ───────────────────────────────────────────────────────────── */

const HEART = 'M0 -6 C -4 -14 -17 -10 -16 -1 C -15 7 -5 11 0 16 C 5 11 15 7 16 -1 C 17 -10 4 -14 0 -6 Z';

/** Bat silhouette, unit wingspan (canvas orientation, y down). */
const BAT: readonly Pt[] = mirror([
  [0, -0.06],
  [0.045, -0.17],
  [0.075, -0.05],
  [0.2, -0.12],
  [0.36, -0.14],
  [0.5, -0.02],
  [0.42, 0.0],
  [0.38, 0.1],
  [0.3, 0.05],
  [0.24, 0.14],
  [0.16, 0.08],
  [0.08, 0.2],
  [0, 0.28],
]);

/** Soaring eagle, unit wingspan (canvas orientation, y down). */
const EAGLE: readonly Pt[] = mirror([
  [0, -0.2],
  [0.03, -0.17],
  [0.035, -0.1],
  [0.1, -0.08],
  [0.2, -0.13],
  [0.32, -0.15],
  [0.44, -0.2],
  [0.5, -0.16],
  [0.42, -0.1],
  [0.49, -0.07],
  [0.38, -0.03],
  [0.45, 0.01],
  [0.32, 0.0],
  [0.2, 0.02],
  [0.08, 0.04],
  [0.06, 0.12],
  [0.09, 0.2],
  [0, 0.17],
]);

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── anime ── */

  // Waku waku! — sparkly letters pop over her head while three peanuts (her favourite snack) hop out and bounce on the pedestal.
  'anya-forger': (s) => {
    word(s, 'WAKU WAKU!', { t: 0.02, w: 1.46, where: 'above', fill: '#FFF4FA', stroke: '#AD306A', skew: -0.14, hold: 0.42, halo: '#FF9ECF' });
    s.at(0.04, () => {
      burst(s, {
        count: 12,
        at: s.p(0, 1.15, 0.12),
        spread: [0.75, 0.2, 0.05],
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.3, 1.1] },
        life: [0.35, 0.6],
        size: [0.05, 0.09],
        endScale: 0.2,
        color: ['#FFFFFF', s.c.primary, '#FFE36E'],
        shape: 'star',
        spin: [-4, 4],
        intensity: [2, 3],
      });
      s.fx.sfx('mythic_star', { volume: 0.22, rate: 1.7 });
    });
    const F = frame(s);
    const shell = solidMat(s, '#C99A5E', { metal: 0.05, rough: 0.85 });
    const geo = new THREE.CapsuleGeometry(0.042, 0.075, 4, 10);
    const spots: Pt[] = [
      [-0.72, 0.3],
      [0.7, 0.34],
      [0.16, 0.58],
    ];
    spots.forEach(([x, z], i) => {
      const nut = prop(s, geo, shell, undefined, F);
      nut.rotation.set(0.4, 0, 0.7 * (i - 1));
      const t = 0.05 + i * 0.07;
      fly(s, nut, { from: [0.15 * (i - 1), -0.62, -0.12], to: local(F, floorAt(s, x, z, 0.06)), t, dur: 0.34, arc: 0.3, ease: 'none', spin: [7, 2, i % 2 ? -9 : 9] });
      s.tl.to(nut.position, { y: '+=0.07', duration: 0.07, ease: 'power1.out', yoyo: true, repeat: 1 }, t + 0.34);
    });
    s.at(0.42, () => s.fx.sfx('ui_click', { volume: 0.3, rate: 1.6 }));
    s.drop(F, 0.72, 0.15);
  },

  // Shield wall, hidden blade: a painted Viking round shield swings in at his side, then a seax darts out from behind its rim.
  askeladd: (s) => {
    const F = frame(s);
    const shield = s.fx.add(new THREE.Group(), F);
    const iron = solidMat(s, '#5C6166', { metal: 0.9, rough: 0.35 });
    const board = prop(s, new THREE.CylinderGeometry(0.44, 0.44, 0.045, 36), solidMat(s, '#6E4B33', { metal: 0.05, rough: 0.85 }), undefined, shield);
    board.rotation.x = Math.PI / 2;
    const paint = solidMat(s, s.c.secondary, { metal: 0.1, rough: 0.7 });
    for (const a of [0.55, -0.55]) prop(s, new THREE.BoxGeometry(0.1, 0.86, 0.05), paint, undefined, shield).rotation.z = a;
    prop(s, new THREE.TorusGeometry(0.44, 0.024, 8, 40), iron, undefined, shield);
    prop(s, new THREE.SphereGeometry(0.1, 16, 8, 0, TAU, 0, Math.PI / 2), iron, [0, 0, 0.022], shield).rotation.x = Math.PI / 2;
    shield.position.set(-1.75, -0.32, -0.45);
    shield.rotation.set(0, -1.3, 0.25);
    s.tl.to(shield.position, { x: -0.8, y: -0.2, z: -0.22, duration: 0.24, ease: 'power3.out' }, 0);
    s.tl.to(shield.rotation, { y: 0.35, z: -0.06, duration: 0.32, ease: 'back.out(1.6)' }, 0);
    s.at(0.18, () => s.fx.sfx('card_place', { volume: 0.4, rate: 0.72 }));

    // beat 2 — the seax, out from behind the rim
    const seax = s.fx.add(new THREE.Group(), F);
    const steel = solidMat(s, '#DCE0E5', { metal: 0.95, rough: 0.16 });
    prop(s, shapeGeo([[0, -0.034], [0.34, -0.034], [0.46, 0.002], [0.4, 0.03], [0, 0.03]], 0.012), steel, [0.23, 0, 0], seax);
    prop(s, new THREE.BoxGeometry(0.15, 0.045, 0.034), solidMat(s, '#3B2A1E', { metal: 0.1, rough: 0.8 }), [-0.075, 0, 0], seax);
    seax.rotation.z = -0.17;
    const end: Tuple = [0.84, -0.52, 0.1];
    fly(s, seax, {
      from: [-0.72, -0.24, -0.32],
      to: end,
      t: 0.32,
      dur: 0.12,
      ease: 'power2.out',
      trail: { color: '#E8ECF0', width: 0.03, length: 10, intensity: 1.4 },
      onArrive: () => {
        const tip = worldOf(seax, 0.46, 0, 0);
        glint(s, tip, { size: 0.3 });
        sparks(s, tip, { count: 8, dir: s.right, cone: 0.6, speed: [1.5, 3.5] });
        s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.35 });
      },
    });
    s.tl.to(seax.position, { x: end[0] + 0.05, duration: 0.18, ease: 'power2.out' }, 0.44);
    s.drop(F, 0.95, 0.2);
  },

  // Love is war: a crimson heart thumps once behind her, then cracks into two halves that slide apart like rival generals — «お可愛いこと».
  'kaguya-shinomiya': (s) => {
    const F = frame(s);
    const tex = canvasTex(
      s,
      (c, w, h) => {
        const sc = w / 38;
        const cy = h / 2 - 1.5 * sc;
        glow(c, '#FF4D6D', 16, () => path(c, HEART, { x: w / 2, y: cy, scale: sc, fill: s.c.primary, stroke: s.c.secondary, lineWidth: 6 }));
        const top = cy - 6 * sc;
        const bot = cy + 15 * sc;
        c.beginPath();
        for (let i = 0; i <= 6; i++) {
          const x = w / 2 + (i === 0 || i === 6 ? 0 : i % 2 ? 9 : -9);
          const y = top + ((bot - top) * i) / 6;
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.strokeStyle = '#1A0006';
        c.lineWidth = 7;
        c.stroke();
        c.strokeStyle = '#FFE3EA';
        c.lineWidth = 2;
        c.stroke();
      },
      256,
      0.92,
    );
    const mat = spriteMat(s, tex, { blend: 'alpha', opacity: 0 });
    const W = 1.55;
    const H = W * 0.92;
    const heart = s.fx.add(new THREE.Group(), F);
    heart.position.set(0, 0.2, -0.42);
    const L = prop(s, cellPlane(W / 2, H, 0, 0.5), mat, [-W / 4, 0, 0], heart);
    const R = prop(s, cellPlane(W / 2, H, 0.5, 1), mat, [W / 4, 0, 0], heart);
    s.tl.to(mat, { opacity: 0.95, duration: 0.08 }, 0);
    s.tl.fromTo(heart.scale, { x: 0.8, y: 0.8, z: 1 }, { x: 1.08, y: 1.08, z: 1, duration: 0.12, ease: 'power2.out', immediateRender: true }, 0);
    s.tl.to(heart.scale, { x: 1, y: 1, duration: 0.14, ease: 'power2.inOut' }, 0.12);
    s.at(0.02, () => s.fx.sfx('stat_tick', { volume: 0.5, rate: 0.5 }));
    s.at(0.3, () => {
      s.fx.sfx('mythic_glass', { volume: 0.25, rate: 1.5 });
      shards(s, world(F, 0, 0.1, -0.3), { color: [s.c.primary, '#FF8FA6'], count: 10, speed: [0.8, 2] });
    });
    for (const [m, sx] of [
      [L, -1],
      [R, 1],
    ] as const) {
      // wide enough that the jagged inner edges clear the slab's sides and the gap reads
      s.tl.to(m.position, { x: (sx * W) / 4 + sx * 0.7, y: -0.1, duration: 0.42, ease: 'power2.out' }, 0.3);
      s.tl.to(m.rotation, { z: -sx * 0.4, duration: 0.42, ease: 'power2.out' }, 0.3);
    }
    word(s, 'お可愛いこと', { t: 0.34, w: 1.25, where: 'above', font: 'cjk', fill: '#FFFFFF', stroke: s.c.primary, hold: 0.42, halo: '#FF4D6D' });
    s.drop(F, 0.9, 0.22);
  },

  // Steal! — a grabbing swipe flashes at his side and the loot pops out: a flying KonoSuba cabbage that bounces on the pedestal.
  'kazuma-satou': (s) => {
    word(s, 'STEAL!', { t: 0, w: 1.0, where: 'above', fill: s.c.secondary, stroke: '#173D19', skew: -0.18, hold: 0.4 });
    s.at(0.02, () => {
      s.fx.slash(s.p(0.8, -0.05, 0.02), { color: s.c.secondary, angle: 2.2, length: 0.8, width: 0.06, duration: 0.16, intensity: 3, facing: 'camera', curve: 0.4 });
      s.fx.sfx('ui_reroll', { volume: 0.4, rate: 1.35 });
    });
    const F = frame(s);
    const cab = s.fx.add(new THREE.Group(), F);
    cab.scale.setScalar(1.3);
    prop(s, new THREE.SphereGeometry(0.14, 14, 10), solidMat(s, '#DDEFB0', { metal: 0, rough: 0.75 }), undefined, cab);
    // flared outer leaves (dark green against the pale heart) so it reads as a cabbage, not a ball
    const leaf = solidMat(s, '#3D6E22', { metal: 0, rough: 0.7 });
    for (let i = 0; i < 6; i++) {
      const r = 0.165 + (i % 3) * 0.008;
      // narrower than a sixth and opening below the crown: the pale heart shows on top and between leaves
      const lf = prop(s, new THREE.SphereGeometry(r, 10, 8, (i * TAU) / 6 - 0.5, 1.05, 0.85 + (i % 2) * 0.15, 1.6), leaf, undefined, cab);
      lf.scale.setScalar(1.12 + s.rng() * 0.08);
      lf.rotation.set((s.rng() - 0.5) * 0.3, (s.rng() - 0.5) * 0.3, (s.rng() - 0.5) * 0.3);
    }
    // tumble so it lands crown-up, tipped toward the camera
    const cabSpin: [number, number, number] = [5, 8, 3];
    cab.rotation.set(0.45 - cabSpin[0] * 0.4, 0.3 - cabSpin[1] * 0.4, 0.15 - cabSpin[2] * 0.4);
    fly(s, cab, {
      from: [0.45, -0.1, -0.2],
      to: local(F, floorAt(s, 0.82, 0.25, 0.19)),
      t: 0.08,
      dur: 0.4,
      arc: 0.45,
      ease: 'none',
      spin: cabSpin,
      onArrive: () => {
        const at = worldOf(cab);
        flakes(s, at, { color: ['#4F8A2E', '#6FA83E', '#C8E38E'], count: 12, shape: 'feather', speed: [0.8, 1.8], spread: 0.1, size: [0.06, 0.1] });
        motes(s, at, { color: [s.c.secondary, '#FFF3C4'], count: 10, spread: 0.25, shape: 'star' });
        s.fx.sfx('card_place', { volume: 0.3, rate: 1.6 });
      },
    });
    s.tl.to(cab.position, { y: '+=0.12', duration: 0.1, ease: 'power1.out', yoyo: true, repeat: 1 }, 0.48);
    s.drop(F, 0.88, 0.15);
  },

  // «Nake, Benihime»: his fan snaps open in bucket-hat stripes, Benihime looses a crimson arc behind him and the Blood Mist Shield blooms in hexagons.
  'kisuke-urahara': (s) => {
    const F = frame(s);
    const fan = s.fx.add(new THREE.Group(), F);
    fan.position.set(s.fit(-1.069, -0.89), -0.41, 0.05);
    const N = 7;
    const step = (Math.PI * 0.8) / N;
    const cream = solidMat(s, s.c.secondary, { metal: 0, rough: 0.9 });
    const green = solidMat(s, s.c.primary, { metal: 0, rough: 0.9 });
    const wedge = new THREE.RingGeometry(0.1, 0.5, 3, 1, -step / 2, step);
    const closed = Math.PI / 2 + ((N - 1) / 2) * step;
    const armature = parts(s, fan);
    armature.ball('*#D6A852', [0, 0, 0.042], [0.041, 0.041, 0.017]);
    armature.rod('*#B89356', [0, -0.07, 0], [0, 0.118, 0], 0.022);
    for (let i = 0; i < N; i++) {
      const spoke = new THREE.Group();
      fan.add(spoke);
      spoke.position.z = i * 0.002;
      spoke.rotation.z = closed;
      prop(s, wedge, i % 2 ? green : cream, undefined, spoke);
      const rib = (angle: number) => armature.rod('*#98744C', [0, 0, 0.006],
        [0.507 * Math.cos(angle), 0.507 * Math.sin(angle), 0.006], 0.009, 0.004, spoke);
      rib(-step / 2);
      if (i === 0) rib(step / 2);
      armature.rod('#783D2E', [0.447, 0.447 * Math.sin(-step / 2), 0.008], [0.447, 0.447 * Math.sin(step / 2), 0.008],
        0.005, 0.005, spoke);
      const z = Math.PI / 2 + ((N - 1) / 2 - i) * step;
      s.tl.to(spoke.rotation, { z, duration: 0.17, ease: 'power3.out' }, 0.02 + i * 0.012);
      s.tl.to(spoke.rotation, { z: Math.PI / 2, duration: 0.205, ease: 'power2.in' }, 0.721 - i * 0.009);
    }
    popIn(s, fan, 0, 0.12, s.fit(1.279, 0.957), 'power2.out');
    s.tl.to(fan.rotation, { z: -0.413, y: 0.441, duration: 0.147, ease: 'power3.in' }, 0.143);
    s.tl.to(fan.rotation, { z: 0.139, y: -0.127, duration: 0.253 }, 0.291);
    s.tl.to(fan.position, { y: 0.129, duration: 0.302, ease: 'power2.out' }, 0.031);
    s.at(0.03, () => s.fx.sfx('ui_click', { volume: 0.5, rate: 0.85 }));

    // beat 2 — Benihime sings
    word(s, '啼け、紅姫', { t: 0.2, w: 1.35, where: 'above', font: 'cjk', fill: '#FFE6EA', stroke: '#7A0E20', halo: '#D81E3A', hold: 0.5 });
    s.at(0.3, () => {
      s.fx.slash(s.p(0.15, 0, -0.4), { color: '#E0203E', angle: -0.62, length: 2.9, width: 0.13, duration: 0.32, intensity: 4.5, facing: 'camera', curve: 0.35 });
      const dir = new THREE.Vector3().addScaledVector(s.right, 0.8).addScaledVector(s.up, -0.6);
      streaks(s, s.p(0.15, 0, -0.3), dir, { color: ['#FF6A7E', '#FFFFFF'], count: 12, spread: 0.4 });
      s.fx.light(s.p(0.2, 0.1, 0.3), { color: '#FF2A44', intensity: 7.352, duration: 0.41, distance: 4 });
      s.fx.shake(0.12);
      s.fx.sfx('mythic_sword_draw', { volume: 0.45, rate: 1.05 });
    });

    // The hexes fold out from a centre boss into a curved red screen.
    const shield = new THREE.Group();
    F.add(shield);
    shield.position.set(s.fit(1.081, 0.912), 0.065, 0.031);
    const pane = solidMat(s, '#B61136', { rough: 0.107, emissive: '#990B25', emissiveIntensity: 0.682, opacity: 0.65 });
    const section = parts(s, shield);
    const hex = s.fx.track(new THREE.CylinderGeometry(0.224, 0.224, 0.036, 6));
    hex.rotateX(Math.PI / 2);
    hex.rotateZ(Math.PI / 6);
    for (let i = 0; i < 7; i++) {
      const a = i * Math.PI / 3 + Math.PI / 6;
      const tile = new THREE.Group();
      shield.add(tile);
      section.part(hex, pane, [0, 0, 0], tile);
      for (let j = 0; j < 6; j++) {
        const angle = j * Math.PI / 3, next = angle + Math.PI / 3;
        section.rod('+#EC3154', [0.217 * Math.cos(angle), 0.217 * Math.sin(angle), 0.022],
          [0.217 * Math.cos(next), 0.217 * Math.sin(next), 0.022], 0.009, 0.009, tile);
      }
      const t = 0.369 + i * 0.034;
      popIn(s, tile, t, 0.129, s.fit(1, 0.79));
      if (i) {
        const d = s.fit(0.397, 0.315);
        s.tl.to(tile.position, { x: d * Math.cos(a), y: d * Math.sin(a), z: -0.07, duration: 0.166, ease: 'power2.out' }, t);
        s.tl.to(tile.rotation, { y: 0.32 * Math.cos(a), x: -0.32 * Math.sin(a), duration: 0.136 }, t);
      }
    }
    s.tl.to(shield.rotation, { y: -0.469, z: 0.705, duration: 0.454 }, 0.51);
    emblem(
      s,
      (c, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        const r = w * 0.11;
        glow(c, '#FF2A44', 18, () => {
          poly(c, ngonPts(cx, cy, w * 0.44, 6, 0), { stroke: '#FF8A9A', lineWidth: 7 });
          poly(c, ngonPts(cx, cy, r, 6, 0), { stroke: '#E0203E', lineWidth: 4 });
          for (let i = 0; i < 6; i++) {
            const a = Math.PI / 6 + (i * TAU) / 6;
            poly(c, ngonPts(cx + Math.cos(a) * r * Math.sqrt(3), cy + Math.sin(a) * r * Math.sqrt(3), r, 6, 0), { stroke: '#E0203E', lineWidth: 4 });
          }
        });
      },
      { t: 0.46, w: 2.0, where: 'behind', blend: 'add', hold: 0.3, drift: 1.12, pop: 0.16, ease: 'power3.out' },
    );
    s.at(0.48, () => smoke(s, s.p(0, -0.2, -0.35), { color: ['#5A0E18', '#8A1A2A'], count: 8, spread: 0.6, size: [0.3, 0.5], opacity: [0.18, 0.28] }));
    s.drop(F, 1.0, 0.22);
  },

  // A thrown sugar cube rolls to a stop on the last one. The berry lands tip-first.
  'l-lawliet': (s) => {
    const tower = s.fx.add(new THREE.Group());
    tower.position.copy(floorAt(s, 0.88, 0.12, 0));
    yawToCam(s, tower);
    const m = parts(s, tower);
    const side = 0.178;
    const r = side / 2 - 0.009;
    const cube = shapeGeo([[-r, -r], [r, -r], [r, r], [-r, r]], 2 * r, 0.0085);
    for (let i = 0; i < 5; i++) {
      const t = 0.02 + i * 0.065;
      const x = [0, -0.02, 0.005, -0.005, 0.024][i]!;
      const y = (i + 0.5) * side;
      const block = m.part(cube, i % 2 ? '#E1D9CE' : '#FFF8EA', [x, y, (s.rng() - 0.5) * 0.021]);
      const twist = (s.rng() - 0.5) * 0.91;
      block.rotation.y = twist;
      block.visible = false;
      s.tl.set(block, { visible: true }, t);
      s.tl.fromTo(block.position, { x: x + 0.08, y: y + 0.48 }, { x, y, duration: 0.1, ease: 'power1.in', immediateRender: false }, t);
      s.tl.fromTo(block.rotation, { z: -0.64, y: twist - 0.32 }, { z: 0, y: twist, duration: 0.1, ease: 'sine.in', immediateRender: false }, t);
      s.at(t + 0.1, () => burst(s, {
        count: 6, at: worldOf(block, 0, -r, 0), spread: 0.07,
        velocity: { dir: [0, 1, 0], cone: 1.24, speed: [0.48, 1.15] },
        life: [0.19, 0.38], size: [0.013, 0.031], color: ['#C6DAEC', '#FFFBEF'],
        shape: 'square', gravity: 5.2, spin: [-8, 8], intensity: [0.8, 1.25],
      }));
    }
    const berry = new THREE.Group();
    tower.add(berry);
    // Fuller shoulders, pointed base. The seeds follow the same profile.
    const flesh = new THREE.SphereGeometry(1, 18, 12);
    const p = flesh.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      const width = 0.094 * (1 + 0.47 * y);
      p.setXYZ(i, width * p.getX(i), 0.118 * y, width * p.getZ(i));
    }
    flesh.computeVertexNormals();
    m.part(flesh, '#EB1838', [0, 0, 0], berry);
    for (let i = 0; i < 12; i++) {
      const y = -0.56 + 0.44 * Math.floor(i / 4);
      const a = -1.08 + (i % 4) * 0.64 + (i % 8 < 4 ? 0.17 : 0);
      const w = 0.094 * (1 + 0.47 * y) * Math.sqrt(1 - y * y);
      m.ball('#FFE095', [w * Math.sin(a), 0.118 * y, w * Math.cos(a)], [0.005, 0.011, 0.005], berry);
    }
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      m.ball(i % 2 ? '#76B53F' : '#3F8939', [0.053 * Math.sin(a), 0.099, 0.053 * Math.cos(a)], [0.026, 0.014, 0.064], berry)
        .rotation.set(0.39, a, 0, 'YXZ');
    }
    m.rod('#5E9534', [0, 0.105, 0], [0.024, 0.164, 0], 0.014, 0.01, berry);
    const top = side * 5 + 0.111;
    fly(s, berry, { t: 0.32, dur: 0.18, from: [0.41, top + 0.42, 0], to: [0.024, top, 0], arc: 0.09, ease: 'none' });
    s.tl.fromTo(berry.rotation, { z: -1.23 }, { z: 0.22, duration: 0.19, ease: 'power1.out', immediateRender: false }, 0.32);
    s.at(0.5, () => {
      glint(s, worldOf(berry, -0.043, 0.054, 0.089), { size: 0.185, life: 0.13 });
      s.fx.sfx('ui_click', { volume: 0.38, rate: 1.3 });
    });
    s.tl.to(tower.rotation, { z: 0.076, duration: 0.09, ease: 'sine.out' }, 0.5);
    s.tl.to(tower.rotation, { z: 0, duration: 0.25, ease: 'back.out(2.6)' }, 0.59);
    s.drop(tower, 0.85, 0.17);
  },

  // The title card: «LUPIN III» types itself out above him, letter by stamped letter, white on a black band, underlined in jacket red.
  'lupin-iii': (s) => {
    const F = frame(s);
    const glyphs = 'LUPINIII';
    const n = glyphs.length;
    const tex = canvasTex(
      s,
      (c, w, h) => {
        const cw = w / n;
        for (let i = 0; i < n; i++) text(c, glyphs.charAt(i), { x: cw * (i + 0.5), y: h * 0.54, size: h * 0.84, font: 'serif', weight: 700, fill: '#FFFFFF' });
      },
      512,
      1 / n,
    );
    const Y = 1.16;
    // the band draws after the room's additive light shafts (renderOrder ≥ 30), else they wash it out
    const bandMat = spriteMat(s, null, { blend: 'alpha', color: '#08080A', opacity: 0 });
    const band = prop(s, new THREE.PlaneGeometry(1.95, 0.4), bandMat, [0, Y - 0.01, 0.02], F);
    band.renderOrder = 31;
    s.tl.to(bandMat, { opacity: 0.88, duration: 0.06 }, 0);
    const mat = spriteMat(s, tex, { blend: 'alpha' });
    const size = 0.25;
    const step = 0.19;
    const gap = 0.14;
    const x0 = -(step * (n - 1) + gap) / 2;
    for (let i = 0; i < n; i++) {
      const m = prop(s, cellPlane(size, size, i / n, (i + 1) / n), mat, [x0 + i * step + (i >= 5 ? gap : 0), Y, 0.04], F);
      m.renderOrder = 32;
      m.visible = false;
      const t = 0.05 + i * 0.055;
      s.tl.set(m, { visible: true }, t);
      s.tl.fromTo(m.scale, { x: 1.7, y: 1.7, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.06, ease: 'power2.out', immediateRender: false }, t);
    }
    const line = prop(s, new THREE.PlaneGeometry(1.66, 0.022), spriteMat(s, null, { blend: 'alpha', color: s.c.primary }), [0, Y - 0.155, 0.04], F);
    line.renderOrder = 32;
    line.scale.x = 0.001;
    s.tl.to(line.scale, { x: 1, duration: 0.14, ease: 'power3.out' }, 0.5);
    s.at(0.05, () => s.fx.sfx('stat_tick', { volume: 0.55, rate: 0.7 }));
    s.at(0.5, () => s.fx.sfx('ui_click', { volume: 0.55, rate: 0.75 }));
    s.drop(F, 0.95, 0.2);
  },

  // «Bang.» — a muzzle pop at his side, three brass casings tinkling onto the pedestal and a lazy curl of gunsmoke.
  'spike-spiegel': (s) => {
    const F = frame(s);
    const muzzle = world(F, 0.8, 0.16, 0.1);
    glint(s, muzzle, { color: '#FFE7A8', size: 0.44, life: 0.14 });
    sparks(s, muzzle, { count: 10, dir: s.right, cone: 0.35, speed: [3, 6], color: ['#FFE7A8', s.c.secondary], gravity: 2 });
    s.fx.light(muzzle, { color: '#FFC870', intensity: 10, duration: 0.18, distance: 3 });
    s.fx.sfx('clash_hit', { volume: 0.32, rate: 1.7 });
    const brass = solidMat(s, '#D2A548', { metal: 0.95, rough: 0.28 });
    const cg = new THREE.CylinderGeometry(0.03, 0.03, 0.1, 12);
    for (let i = 0; i < 3; i++) {
      const c = prop(s, cg, brass, undefined, F);
      const to = local(F, floorAt(s, 0.48 + i * 0.17, 0.32 + (i % 2) * 0.14, 0.032));
      fly(s, c, { from: [0.66, 0.12, 0.04], to, t: 0.03 + i * 0.075, dur: 0.38, arc: 0.32, ease: 'none', spin: [14, 4, 11] });
    }
    s.at(0.44, () => s.fx.sfx('mythic_coin', { volume: 0.2, rate: 2.3 }));
    s.at(0.06, () => {
      s.fx.stream({
        count: 1,
        rate: 26,
        duration: 0.55,
        at: muzzle,
        spread: 0.02,
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.25, 0.45], swirl: [0.6, 1.2] },
        life: [0.7, 1.0],
        size: [0.11, 0.17],
        endScale: 3,
        color: ['#DAD6CF', '#B3AEA6'],
        gravity: -0.4,
        drag: 1.2,
        shape: 'smoke',
        blend: 'alpha',
        spin: [-2, 2],
        intensity: [0.58, 0.72],
      });
    });
    word(s, 'Bang.', { t: 0.11, w: 0.86, at: s.p(1.01, 0.58, 0.05), font: 'serif', italic: true, weight: 600, fill: '#FFF3D7', stroke: '#3B2823', hold: 0.5 });
    s.drop(F, 0.86, 0.15);
  },

  // Inverted Spear of Heaven: a long chain whips out of nowhere around the slab and the hooked blade spikes the pedestal — «天逆鉾».
  'toji-fushiguro': (s) => {
    const F = frame(s);
    const hit = floorAt(s, s.fit(0.797, 0.722), 0.145, 0.009);
    const stop = F.worldToLocal(hit.clone());
    const reach = s.fit(1.292, 0.924);
    const path = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.787, -1.419, -0.643), new THREE.Vector3(-reach, -0.189, -0.408),
      new THREE.Vector3(-reach * 0.766, 0.789, -0.235), new THREE.Vector3(0, 1.221, -0.236),
      new THREE.Vector3(reach * 0.901, 0.768, -0.18), new THREE.Vector3(reach, 0.244, -0.104),
      stop.clone().add(new THREE.Vector3(0.148, 0.448, -0.057)), stop,
    ]);
    const length = path.getLength();
    const spear = s.fx.add(new THREE.Group(), F);
    const m = parts(s, spear);
    // Keep the broken side prong, brass eye and black wrap of the drawn weapon.
    const tip = s.fx.add(new THREE.Group(), spear);
    tip.position.x = 0.636;
    m.cut('*#BAD5DB', [0.318, 0.048, 0],
      [[0, 0.062], [0.37, 0.071], [0.443, 0.166], [0.442, 0.073], [0.636, 0.073], [0.471, -0.039], [0, -0.07]], 0.038);
    m.rod('*#F7FAFF', [0.014, -0.059, 0.022], [0.478, -0.026, 0.022], 0.015, 0.009);
    m.rod('+#B6DBE9', [0.478, -0.026, 0.022], [0.627, 0.071, 0.022], 0.007, 0.003);
    m.rod('*#637889', [0.024, 0.013, 0.021], [0.47, 0.024, 0.021], 0.008, 0.006);
    m.rod('*#D6A75F', [0, -0.112, 0], [0, 0.112, 0], 0.029);
    m.rod('#201D22', [-0.256, 0, 0], [0, 0, 0], 0.043);
    for (let i = 0; i < 5; i++) {
      const x = -0.25 + i * 0.047;
      m.rod('*#A67945', [x, 0, 0], [x + 0.022, 0, 0], 0.045);
    }
    m.ring('*#D7AE7B', [-0.287, 0, 0], 0.041, 0.013);
    // The local pivot is the point of contact. Swing around it on impact,
    // keeping the point planted while the handle and links recoil.
    tip.position.y = 0.073;
    const steel = solidMat(s, '#B1C1CD', { metal: 0.834, rough: 0.268, emissive: '#758AA0', emissiveIntensity: 0.634 });
    const loop = new THREE.TorusGeometry(0.04, 0.012, 6, 14);
    const links = Array.from({ length: 28 }, (_, i) => {
      const l = prop(s, loop, steel, undefined, F);
      l.scale.x = 1.572;
      l.visible = false;
      l.rotation.order = 'ZYX';
      l.rotation.x = i % 2 ? 1.208 : 0.106;
      return l;
    });
    const flight = { u: 0, kick: 0, slack: 0 };
    const fwd = new THREE.Vector3(1, 0, 0), aim = new THREE.Vector3(), knot = new THREE.Vector3();
    const tangent = new THREE.Vector3(), offset = new THREE.Vector3();
    const update = () => {
      const u = flight.u;
      path.getTangentAt(u, aim);
      spear.quaternion.setFromUnitVectors(fwd, aim);
      spear.rotateZ(flight.kick);
      path.getPointAt(u, spear.position).sub(offset.copy(tip.position).applyQuaternion(spear.quaternion));
      knot.set(-0.282, 0, 0).applyQuaternion(spear.quaternion).add(spear.position);
      for (let i = 0; i < links.length; i++) {
        const l = links[i]!;
        const f = u - (1.021 + i * 0.099) / length;
        l.visible = f > 0;
        if (f <= 0) continue;
        // Use the tangent instead of chasing a point closer than one link,
        // which folds the chain back on itself when its arc goes slack.
        path.getTangentAt(f, tangent).negate();
        const sway = flight.slack * Math.min(1, (i + 1) / 8);
        tangent.y -= sway * (0.328 + 0.02 * i);
        tangent.x += 0.339 * sway * Math.cos(i * 0.421 - flight.slack * 2.691);
        tangent.normalize();
        l.position.copy(knot).addScaledVector(tangent, 0.0495);
        l.rotation.z = Math.atan2(tangent.y, tangent.x);
        l.rotation.y = -Math.asin(THREE.MathUtils.clamp(tangent.z, -1, 1));
        knot.addScaledVector(tangent, 0.099);
      }
    };
    update();
    popIn(s, F, 0, 0.075, 1, 'power1.out');
    s.tl.to(flight, { u: 0.728, duration: 0.311, ease: 'power1.out', onUpdate: update }, 0);
    s.tl.to(flight, { u: 1, duration: 0.159, ease: 'power2.in', onUpdate: update }, 0.311);
    s.tl.to(flight, { kick: 0.196, slack: 0.326, duration: 0.084, ease: 'power2.out', onUpdate: update }, 0.47);
    s.tl.to(flight, { kick: -0.052, slack: 1, duration: 0.412, ease: 'elastic.out(1.05,0.5)', onUpdate: update }, 0.554);
    let release: ((fade?: number) => void) | undefined;
    s.at(0.036, () => {
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.85 });
      release = s.fx.trail(tip, { color: '#CDF9FA', width: 0.057, intensity: 1.535, length: 9 });
    });
    s.at(0.312, () => glint(s, worldOf(tip), { color: '#EBFCFF', size: 0.287 }));
    s.at(0.47, () => {
      release?.(0.134);
      sparks(s, hit, { count: 18, color: ['#FFFFFF', '#C9D3DA'], speed: [2, 4.5] });
      s.fx.crack(hit.clone().setY(s.disc.y + 0.012), { color: '#AFC2CC', radius: 0.55, duration: 0.6, intensity: 2.2, scale: 4 });
      s.fx.light(hit, { color: '#DDE8F0', intensity: 10, duration: 0.3, distance: 3 });
      s.fx.hitStop(0.04, 0.05);
      s.fx.shake(0.18);
      s.fx.sfx('clash_hit', { volume: 0.45, rate: 0.85 });
    });
    word(s, '天逆鉾', { t: 0.5, w: 1.1, where: 'above', font: 'cjk', fill: '#E6ECEF', stroke: '#0E1114', halo: '#8FA3B0', hold: 0.42 });
    s.drop(F, 1.0, 0.2);
  },

  /* ── games ── */

  // Contract complete: his nape barcode is scanned by a red laser line above him, then a «SILENT ASSASSIN» rating stamps down beside the slab.
  'agent-47': (s) => {
    const F = frame(s);
    const Y = 1.14;
    const bag = miniature(s, s.p(s.fit(-1.155, -0.934), -0.315, 0.097));
    const metal = '*#BFCCD6';
    const black = '#201E25';
    const lid = new THREE.Group();
    bag.pivot.add(lid);
    lid.position.set(0, 0.223, 0.081);
    bag.box(black, [0, 0, 0], [0.801, 0.481, 0.114]);
    bag.box('#353740', [0, 0, 0.059], [0.721, 0.42, 0.016]);
    bag.box(black, [0, -0.223, 0.031], [0.801, 0.48, 0.083], lid);
    bag.box('#313238', [0, -0.217, -0.016], [0.731, 0.413, 0.016], lid);
    for (const sign of [-1, 1]) {
      const x = sign * 0.385;
      bag.box(metal, [x, 0, 0.052], [0.027, 0.479, 0.025]);
      bag.box(metal, [0, sign * 0.224, 0.055], [0.778, 0.026, 0.021]);
      bag.rod(metal, [sign * 0.165, 0.224, 0.079], [sign * 0.291, 0.224, 0.079], 0.031);
      bag.box(metal, [sign * 0.112, -0.271, 0], [0.035, 0.091, 0.036]);
      bag.box(metal, [x, -0.221, 0.072], [0.026, 0.479, 0.025], lid);
      const latch = bag.box(metal, [sign * 0.26, -0.446, 0.076], [0.069, 0.083, 0.022], lid);
      s.tl.to(latch.rotation, { x: 1.356, duration: 0.061 }, 0.251 + sign * 0.014);
    }
    bag.box(black, [0, -0.33, 0], [0.272, 0.048, 0.052]);
    bag.print((c, w, h) => {
      c.fillStyle = '#E6DDC5';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#25252E';
      for (let j = 0; j < 5; j++) c.fillRect(w * 0.07, h * (0.157 + j * 0.173), w * (j === 3 ? 0.31 : 0.471), 0.058 * h);
      text(c, '47', { x: w * 0.75, y: h / 2, size: h * 0.604, weight: 900, font: 'display', fill: '#B6282B' });
    }, [0, -0.221, -0.032], 0.561, 0.283, lid).rotation.x = Math.PI;
    bag.box(metal, [0, 0.083, 0.104], [0.517, 0.105, 0.052]);
    bag.box('*#626478', [-0.079, 0.024, 0.104], [0.322, 0.034, 0.049]);
    bag.box('#171721', [-0.201, -0.051, 0.1], [0.123, 0.246, 0.067]).rotation.z = -0.287;
    bag.ring(metal, [-0.077, -0.023, 0.118], 0.062, 0.015);
    bag.rod('*#B5B3AF', [0.088, -0.131, 0.113], [0.304, -0.131, 0.113], 0.03);
    bag.box('#721C26', [-0.188, 0.088, 0.132], [0.103, 0.031, 0.009]);
    bag.carrier.scale.setScalar(s.fit(1.165, 0.889));
    bag.pivot.rotation.set(0.328, 0.552, 0.391);
    bag.show(0.037, 0.929, 0.186);
    s.tl.to(bag.pivot.rotation, { x: -0.162, y: 0.038, z: -0.142, duration: 0.361, ease: 'power1.inOut' }, 0.122);
    s.tl.to(lid.rotation, { x: -2.662, duration: 0.186, ease: 'back.out(1.38)' }, 0.305);
    s.tl.to(lid.rotation, { x: 0, duration: 0.154, ease: 'power2.in' }, 0.727);
    s.at(0.881, () => glint(s, lid.getWorldPosition(new THREE.Vector3()), { size: 0.186, color: '#FFD4BA' }));
    const code = sprite(s, {
      draw: (c, w, h) => {
        c.fillStyle = '#ECE7DE';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#111111';
        let x = w * 0.08;
        while (x < w * 0.9) {
          const bw = 2 + Math.floor(s.rng() * 4) * 2;
          c.fillRect(x, h * 0.1, bw, h * 0.6);
          x += bw + 2 + Math.floor(s.rng() * 3) * 2;
        }
        text(c, '640509-040147', { x: w / 2, y: h * 0.84, size: h * 0.2, font: 'mono', weight: 500, fill: '#111111' });
      },
      w: 1.0,
      aspect: 0.3,
      px: 256,
      at: world(F, 0, Y, 0.02),
      blend: 'alpha',
      opacity: 0,
    });
    s.tl.to(code.mat, { opacity: 0.95, duration: 0.08 }, 0);
    const scanH = glowMat(s, '#FF2A1A', { intensity: 3, opacity: 0 });
    const scan = prop(s, new THREE.PlaneGeometry(0.022, 0.38), scanH.material, [-0.55, Y, 0.06], F);
    s.tl.to(scanH.opacity, { value: 1, duration: 0.04 }, 0.06);
    s.tl.to(scan.position, { x: 0.55, duration: 0.26, ease: 'none' }, 0.06);
    s.tl.to(scanH.opacity, { value: 0, duration: 0.06 }, 0.3);
    s.at(0.06, () => s.fx.sfx('stat_tick', { volume: 0.5, rate: 0.6 }));
    s.at(0.3, () => glint(s, world(F, 0.55, Y, 0.06), { color: '#FF6A5A', size: 0.24 }));
    s.drop(code.obj, 0.85, 0.2);
    s.drop(F, 0.4, 0.05);

    // beat 2 — the rating stamp
    const stamp = sprite(s, {
      draw: (c, w, h) => {
        const red = '#F0524D';
        c.fillStyle = 'rgba(25,10,14,0.84)';
        c.fillRect(10, 10, w - 20, h - 20);
        glow(c, '#B51D16', 3, () => {
          c.strokeStyle = red;
          c.lineWidth = 8;
          c.strokeRect(10, 10, w - 20, h - 20);
          c.lineWidth = 3;
          c.strokeRect(22, 22, w - 44, h - 44);
          text(c, 'SILENT', { x: w / 2, y: h * 0.33, size: h * 0.35, font: 'display', weight: 800, fill: '#FFCEBB' });
          text(c, 'ASSASSIN', { x: w / 2, y: h * 0.68, size: h * 0.35, font: 'display', weight: 800, fill: red });
        });
        // worn ink
        c.globalCompositeOperation = 'destination-out';
        for (let i = 0; i < 70; i++) {
          c.fillStyle = `rgba(0,0,0,${0.3 + s.rng() * 0.5})`;
          c.fillRect(s.rng() * w, s.rng() * h, 1 + s.rng() * 4, 1 + s.rng() * 3);
        }
        c.globalCompositeOperation = 'source-over';
      },
      w: s.fit(1.17, 0.838),
      aspect: 0.52,
      px: 512,
      at: s.p(s.fit(1.19, 0.907), -0.15, 0.1),
      blend: 'alpha',
      opacity: 0,
    });
    stamp.mesh.rotation.z = -0.16;
    s.tl.set(stamp.mat, { opacity: 0.95 }, 0.38);
    s.tl.fromTo(stamp.obj.scale, { x: s.fit(1.72, 1.118), y: s.fit(1.72, 1.118), z: s.fit(1.72, 1.118) }, { x: 1, y: 1, z: 1, duration: 0.08, ease: 'power3.in', immediateRender: false }, 0.38);
    s.at(0.46, () => {
      s.fx.sfx('card_place', { volume: 0.45, rate: 1.25 });
      smoke(s, s.p(1.04, -0.25, 0.05), { color: ['#6A645C', '#4E4A44'], count: 5, size: [0.12, 0.2], rise: [0.1, 0.3], opacity: [0.15, 0.25] });
      s.fx.shake(0.06);
    });
    s.drop(stamp.obj, 1.0, 0.2);
  },

  // Seven minutes: he dodges in two amber afterimages, his sunglasses tumble onto the pedestal and cat-slit eyes burn in the dark behind him.
  'albert-wesker': (s) => {
    const amber = '#FFB21E';
    [-1, 1].forEach((sx, i) => {
      const t = i * 0.07;
      const g = s.fx.ghost(s.ctx.slab, { color: amber, opacity: 0, intensity: 1.5, portrait: 0.5, duration: 0.45 });
      const p = g.object.position;
      const to = p.clone().addScaledVector(s.right, sx * 0.95).addScaledVector(s.toCam, -0.25);
      s.tl.set(g.opacity, { value: 0.55 }, t);
      s.tl.to(p, { x: to.x, y: to.y, z: to.z, duration: 0.13, ease: 'power3.out' }, t);
      s.tl.to(g.opacity, { value: 0, duration: 0.2, ease: 'power1.in' }, t + 0.1);
      s.at(t, () => streaks(s, s.p(sx * 0.6, 0, -0.1), s.right.clone().multiplyScalar(sx), { color: [amber, '#FFFFFF'], count: 10, spread: [0.1, 0.6, 0.1] }));
    });
    s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.5 });

    // beat 2 — the shades fall
    const F = frame(s);
    const shades = s.fx.add(new THREE.Group(), F);
    const m = parts(s, shades);
    const lensMat = solidMat(s, '#0B0B12', { metal: 0.531, rough: 0.144 });
    const rim: Pt[] = [[-0.155, 0.069], [0.147, 0.089], [0.139, -0.024], [0.097, -0.078], [-0.102, -0.07], [-0.153, -0.005]];
    const lens = shapeGeo(rim, 0.022, 0.006);
    for (const sign of [-1, 1]) {
      const cup = s.fx.add(new THREE.Group(), shades);
      cup.position.x = sign * 0.173;
      cup.rotation.y = 0.289 * sign;
      cup.scale.x = -sign;
      prop(s, lens, lensMat, undefined, cup);
      const hinge = s.fx.add(new THREE.Group(), cup);
      hinge.position.set(-0.15, 0.056, 0);
      m.rod('*#504C4A', [-0.162, 0.063, 0], [0.142, 0.084, 0], 0.017, 0.011, cup);
      m.box('*#C3A869', [-0.127, 0.051, 0.019], [0.049, 0.016, 0.012], cup);
      m.rod('#1C1B22', [0, 0, 0], [-0.017, -0.009, -0.303], 0.026, 0.015, hinge);
      m.rod('#19191D', [-0.017, -0.009, -0.299], [0.005, -0.073, -0.391], 0.015, 0.013, hinge);
      m.ball('*#B8ACA3', [0, 0, 0.012], [0.013, 0.017, 0.012], hinge);
      s.tl.to(hinge.rotation, { y: -1.013, duration: 0.309, ease: 'power2.in' }, 0.331);
      s.tl.to(hinge.rotation, { y: -0.364, duration: 0.168, ease: 'back.out(1.62)' }, 0.641);
      // A streak of the clock light sweeps across each lens.
      const streak = m.rod('+#FFC257', [-0.039, -0.042, 0.02], [0.034, 0.054, 0.02], 0.012, 0.002, cup);
      s.tl.fromTo(streak.position, { x: -0.092 }, { x: 0.093, duration: 0.152, ease: 'power1.inOut',
        immediateRender: false }, 0.633 + sign * 0.033);
      streak.visible = false;
      s.tl.set(streak, { visible: true }, 0.633 + sign * 0.033);
      s.tl.set(streak, { visible: false }, 0.785 + sign * 0.033);
    }
    m.rod('*#696667', [-0.065, 0.052, 0.047], [0.065, 0.052, 0.047], 0.019);
    shades.scale.setScalar(s.fit(1.473, 1.153));
    const spin: Tuple = [-9.79, 3.43, -1.94];
    const rest: Tuple = [-0.383, 0.198, 0.077];
    shades.rotation.set(rest[0] - spin[0] * 0.42, rest[1] - spin[1] * 0.42, rest[2] - spin[2] * 0.42);
    fly(s, shades, {
      from: [-0.268, 0.647, 0.332],
      to: local(F, floorAt(s, s.fit(-0.761, -0.685), 0.313, 0.14)),
      t: 0.22,
      dur: 0.42,
      arc: 0.259,
      ease: 'power1.in',
      spin,
      onArrive: () => {
        const at = worldOf(shades);
        glint(s, at, { size: 0.28, color: '#FFF1C8' });
        shards(s, at, { color: ['#FFFFFF', '#9AA0A8'], count: 6, speed: [0.6, 1.6], size: [0.015, 0.03] });
        s.fx.sfx('mythic_glass', { volume: 0.22, rate: 1.7 });
      },
    });

    s.tl.to(shades.position, { y: '+=0.081', duration: 0.078, ease: 'power1.out', yoyo: true, repeat: 1 }, 0.64);
    s.tl.to(shades.rotation, { x: -0.582, y: 0.236, z: -0.023, duration: 0.186, ease: 'elastic.out(1.1,0.61)' }, 0.64);
    // beat 3 — the eyes in the dark
    const eyes = sprite(s, {
      draw: (c, w, h) => {
        for (const [ex, rot] of [
          [0.15, 0.18],
          [0.85, -0.18],
        ] as const) {
          const x = w * ex;
          const y = h * 0.5;
          glow(c, '#FF6A00', 22, () => ellipse(c, x, y, w * 0.11, h * 0.2, '#FFB21E', rot));
          radial(c, x, y, w * 0.1, [
            [0, '#FFF3B0'],
            [0.5, '#FFB21E'],
            [1, 'rgba(255,90,0,0)'],
          ]);
          for (let i = 0; i < 31; i++) {
            const a = i * TAU / 31;
            c.beginPath();
            c.strokeStyle = i % 2 ? '#DD4D06' : '#FCF695';
            c.lineWidth = 1.6;
            c.moveTo(x + Math.cos(a) * h * 0.084, y + Math.sin(a) * h * 0.084);
            c.lineTo(x + Math.cos(a) * h * 0.181, y + Math.sin(a) * h * 0.181);
            c.stroke();
          }
          ellipse(c, x, y, w * 0.014, h * 0.17, '#120400');
          ellipse(c, x - h * 0.076, y - h * 0.069, h * 0.029, h * 0.029, '#FFF3D2');
        }
      },
      w: s.fit(2.567, 2.221),
      aspect: 0.26,
      px: 512,
      at: s.p(0, 0.5, -0.5),
      blend: 'alpha',
      opacity: 0,
    });
    s.tl.set(eyes.mat, { opacity: 1 }, 0.42);
    s.tl.fromTo(eyes.obj.scale, { y: 0.05 }, { y: 1, duration: 0.09, ease: 'power2.out', immediateRender: false }, 0.42);
    s.at(0.42, () => s.fx.light(s.p(0, 0.5, -0.3), { color: '#FF7A00', intensity: 8, duration: 0.6, attack: 0.05, distance: 3.5 }));
    s.tl.to(eyes.obj.scale, { y: 0.524, duration: 0.163, ease: 'sine.inOut' }, 0.717);
    s.drop(eyes.obj, 1.0, 0.25);
    s.drop(F, 1.0, 0.2);
  },

  // Hidden blade: a steel blade springs from his bracer with a «shink», then an eagle sweeps behind him shedding white feathers.
  'ezio-auditore': (s) => {
    const F = frame(s);
    const arm = s.fx.add(new THREE.Group(), F);
    arm.rotation.set(0.315, -0.116, s.fit(0.922, 1.278));
    arm.scale.setScalar(s.fit(2.797, 2.317));
    prop(s, new THREE.BoxGeometry(0.24, 0.09, 0.075), solidMat(s, '#5A3A26', { metal: 0.1, rough: 0.8 }), undefined, arm);
    prop(s, new THREE.BoxGeometry(0.045, 0.095, 0.08), solidMat(s, s.c.secondary, { metal: 0.2, rough: 0.6 }), [0.05, 0, 0], arm);
    const m = parts(s, arm);
    m.rod('#683720', [-0.167, 0, 0], [0.109, 0, 0], 0.106, 0.079);
    for (const x of [-0.153, -0.09, 0.061]) {
      m.rod('#35252C', [x - 0.018, 0, 0], [x + 0.018, 0, 0], 0.107 - x * 0.108);
      m.ring('*#D4A55B', [x + 0.016, 0, 0], 0.104 - x * 0.108, 0.005).rotation.y = Math.PI / 2;
    }
    m.cut('*#A3A6B1', [-0.016, 0, 0.101], [[-0.155, 0.083], [0.05, 0.069], [0.12, 0], [0.05, -0.069], [-0.155, -0.083], [-0.126, 0]], 0.018);
    for (const y of [-0.039, 0.039]) {
      m.rod('*#CC9B4C', [-0.127, y, 0.118], [0.119, y, 0.118], 0.011);
      m.ball('*#D4B989', [-0.116, y, 0.129], [0.009, 0.009, 0.006]);
    }
    m.print((c, w, h) => poly(c, toCanvas(EAGLE, w / 2, h / 2, w * 0.96), { fill: '#AE1924' }),
      [-0.046, 0, 0.126], 0.111, 0.059).rotation.z = -Math.PI / 2;
    m.box('*#473C43', [0.107, 0, 0.139], [0.059, 0.108, 0.041]);
    m.box('*#E2C183', [0.131, 0, 0.146], [0.011, 0.111, 0.04]);
    const slide = s.fx.add(new THREE.Group(), arm);
    slide.position.set(0.119, 0, 0.144);
    m.rod('*#393D53', [0, 0, 0.009], [0.295, 0, 0.009], 0.006, 0.001, slide);
    slide.scale.x = 0.001;
    prop(s, shapeGeo([[0, -0.039], [0.227, -0.027], [0.34, 0], [0.227, 0.027], [0, 0.039]], 0.008), solidMat(s, '#E4E8EC', { metal: 0.85, rough: 0.12, emissive: '#7A828C', emissiveIntensity: 0.6 }), [0.17, 0, 0], slide);
    s.tl.fromTo(arm.position, { x: s.fit(1.419, 0.998), y: -0.35, z: 0.05 }, { x: s.fit(1.023, 0.878), y: -0.451, z: 0.08, duration: 0.12, ease: 'power3.out', immediateRender: true }, 0);
    s.tl.to(slide.scale, { x: 1, duration: 0.067, ease: 'power4.out' }, 0.14);
    s.tl.to(arm.rotation, { z: 1.614, x: -0.11, y: 0.358, duration: 0.303, ease: 'back.out(1.361)' }, 0.143);
    s.tl.to(slide.scale, { x: 0.001, duration: 0.101, ease: 'power2.in' }, 0.694);
    s.tl.to(arm.position, { y: -0.81, duration: 0.203, ease: 'power2.in' }, 0.75);
    s.at(0.14, () => s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.6 }));
    s.at(0.2, () => {
      const tip = worldOf(slide, 0.34, 0, 0);
      glint(s, tip, { size: 0.3 });
      sparks(s, tip, { count: 6, speed: [1, 2.5] });
    });

    // A foreshortened glide across the arch. The wrists lag the shoulders
    // and the outer feathers fan as the bird flares above the title.
    const from = s.p(s.fit(-1.912, -1.216), 0.901, -0.46);
    const eagle = miniature(s, from);
    const ivory = '#F9F3DF';
    eagle.ball('#DDDBD3', [0, -0.019, 0], [0.097, 0.085, 0.265]);
    eagle.ball(ivory, [0, 0.039, 0.21], [0.077, 0.079, 0.142]);
    eagle.rod('#CA8830', [0, 0.029, 0.297], [0, 0, 0.398], 0.053, 0.009);
    for (let j = -2; j < 3; j++) {
      const quill = eagle.ball('#E4DDD3', [0.031 * j, -0.021, -0.269], [0.041, 0.017, 0.144 - Math.abs(j) * 0.017]);
      quill.rotation.y = -0.172 * j;
    }
    for (const d of [-1, 1]) {
      eagle.ball('#12192C', [d * 0.051, 0.063, 0.292], [0.011, 0.014, 0.013]);
      const shoulder = new THREE.Group();
      eagle.pivot.add(shoulder);
      shoulder.scale.x = d;
      const wrist = new THREE.Group();
      wrist.position.set(0.293, 0, 0.064);
      shoulder.add(wrist);
      eagle.ball(ivory, [0.173, 0.006, -0.012], [0.204, 0.041, 0.126], shoulder);
      for (let i = 0; i < 5; i++) {
        const f = eagle.ball('#D8D6D1', [0.079 + i * 0.051, -0.009, -0.093 + i * 0.009], [0.042, 0.013, 0.131], shoulder);
        f.rotation.y = -0.258;
      }
      eagle.ball(ivory, [0.089, 0, -0.047], [0.169, 0.025, 0.098], wrist);
      for (let i = 0; i < 7; i++) {
        const f = eagle.ball(i < 4 ? '#F3EFE3' : '#C7C4BA', [0.207 - i * 0.023, -0.005 * i, 0.038 - i * 0.039],
          [0.206 - Math.abs(i - 2) * 0.013, 0.012, 0.039], wrist);
        f.rotation.y = 0.157 * i - 0.094;
      }
      shoulder.rotation.z = d * 0.927;
      wrist.rotation.z = -0.644;
      s.tl.to(shoulder.rotation, { z: d * -0.361, duration: 0.19, ease: 'sine.inOut' }, 0.218);
      s.tl.to(wrist.rotation, { z: 0.471, duration: 0.16, ease: 'sine.inOut' }, 0.298);
      s.tl.to(shoulder.rotation, { z: d * 0.316, duration: 0.285, ease: 'sine.inOut' }, 0.406);
      s.tl.to(wrist.rotation, { z: -0.237, duration: 0.228, ease: 'sine.inOut' }, 0.514);
      s.tl.to(shoulder.rotation, { z: d * -0.46, duration: 0.161, ease: 'sine.inOut' }, 0.687);
    }
    eagle.pivot.rotation.set(0.2, 1.072, -0.365);
    eagle.show(0.159, 0.792, 0.132);
    fly(s, eagle.carrier, { from, to: s.p(s.fit(1.984, 1.298), 0.876, -0.351), t: 0.16, dur: 0.762, arc: 0.342, ease: 'none' });
    s.tl.to(eagle.pivot.rotation, { x: 0.148, y: 0.293, z: 0.076, duration: 0.36, ease: 'sine.out' }, 0.162);
    s.tl.to(eagle.pivot.rotation, { x: -0.26, y: 1.584, z: 0.271, duration: 0.374, ease: 'sine.inOut' }, 0.528);
    s.at(0.22, () => s.fx.sfx('mythic_wings', { volume: 0.3, rate: 1.25 }));
    s.at(0.45, () =>
      flakes(s, s.p(-0.1, 0.85, -0.4), { color: ['#FFFFFF', '#E6E1D6'], count: 12, shape: 'feather', dir: [0, -1, 0], cone: 1.0, speed: [0.3, 0.9], gravity: 0.8, size: [0.05, 0.09] }),
    );
    s.drop(F, 0.9, 0.2);
  },

  // Master of Unlocking: a padlock pops up beside her and springs open with a click.
  'jill-valentine': (s) => {
    const F = frame(s);
    const lock = s.fx.add(new THREE.Group(), F);
    lock.position.set(0.9, -0.42, 0.1);
    lock.rotation.y = -0.35;
    const m = parts(s, lock);
    const metal = '*#EABA5D';
    m.cut(metal, [0, 0, 0], [[-0.123, 0.083], [-0.105, 0.099], [0.105, 0.099], [0.123, 0.083],
      [0.123, -0.083], [0.105, -0.099], [-0.105, -0.099], [-0.123, -0.083]], 0.08);
    for (const sign of [-1, 1]) {
      m.box('#75411B', [0, sign * 0.071, 0.043], [0.245, 0.006, 0.004]);
      for (const side of [-1, 1]) m.ball('*#FFE8A7', [side * 0.093, sign * 0.049, 0.044], [0.012, 0.012, 0.007]);
    }
    const shackle = new THREE.Group();
    lock.add(shackle);
    shackle.position.set(-0.07, 0.095, 0);
    const steel = '*#D7E2EE';
    m.part(new THREE.TorusGeometry(0.07, 0.016, 8, 20, Math.PI), steel, [0.07, 0.06, 0], shackle);
    m.rod(steel, [0, -0.084, 0], [0, 0.06, 0], 0.016, 0.016, shackle);
    m.rod(steel, [0.14, 0, 0], [0.14, 0.06, 0], 0.016, 0.016, shackle);
    // Rotate the plug and pick together. The long leg stays captive in the body.
    const plug = new THREE.Group();
    lock.add(plug);
    m.rod('#3D3027', [0, 0, 0.043], [0, 0, 0.052], 0.054, 0.054, plug);
    m.ring('*#FFE6A5', [0, 0, 0.053], 0.05, 0.005, plug);
    m.box('#ECCA83', [0, 0, 0.053], [0.013, 0.065, 0.005], plug);
    const pick = new THREE.Group();
    plug.add(pick);
    m.rod(steel, [0, 0, 0.05], [0, 0, 0.15], 0.008, 0.009, pick);
    m.rod(steel, [0, 0, 0.15], [-0.073, -0.069, 0.18], 0.009, 0.009, pick);
    m.rod('#214B81', [-0.073, -0.069, 0.18], [-0.162, -0.154, 0.2], 0.014, 0.02, pick);
    m.ring('*#A6D8F4', [-0.154, -0.147, 0.203], 0.018, 0.005, pick);
    pick.visible = false;
    s.tl.set(pick, { visible: true }, 0.037);
    s.tl.fromTo(pick.position, { x: -0.223, y: -0.22, z: 0.07 }, { x: 0, y: 0, z: 0, ease: 'power1.in', duration: 0.111, immediateRender: false }, 0.037);
    s.tl.to(plug.rotation, { z: 1.27, duration: 0.103, ease: 'back.out(1)' }, 0.149);
    s.tl.to(pick.position, { x: 0.114, y: -0.106, z: 0.075, duration: 0.17, ease: 'power1.in' }, 0.35);
    s.tl.to(pick.scale, { x: 0, y: 0, z: 0, duration: 0.122, ease: 'power2.in' }, 0.44);
    popIn(s, lock, 0, 0.135, 1.74);
    s.tl.to(shackle.position, { y: 0.152, duration: 0.066, ease: 'power3.out' }, 0.24);
    s.tl.to(shackle.rotation, { y: -2.43, duration: 0.22, ease: 'back.out(1.16)' }, 0.286);
    s.tl.to(lock.rotation, { y: 0.27, z: 0.14, duration: 0.29, ease: 'sine.inOut' }, 0.242);
    s.at(0.24, () => {
      s.fx.sfx('ui_click', { volume: 0.55, rate: 1.15 });
      glint(s, worldOf(lock, 0, 0, 0.05), { size: 0.26, color: '#FFF3D0' });
      sparks(s, worldOf(lock, 0.07, 0.1, 0), { count: 8, speed: [1, 2.6], color: ['#FFFFFF', s.c.secondary] });
    });
    word(s, 'MASTER OF UNLOCKING', { t: 0.28, w: 2.12, where: 'above', font: 'display', fill: '#D5F2FF', stroke: '#082441', aspect: 0.19, hold: 0.45 });
    s.drop(F, 0.92, 0.18);
  },

  // The Guiding Wind: two golden gusts curl around him, carrying pampas fluff and leaves toward the next objective.
  'jin-sakai': (s) => {
    const gold = s.c.secondary;
    const play = instrument(s.ctx, 'bamboo');
    const t0 = 0.042;
    s.at(t0, () => play(0, 0.34, -0.293));
    // A shakuhachi, with the wider root end below the lowest finger hole.
    const flute = miniature(s, s.p(-s.fit(1.165, 0.926), 0.071, 0.15));
    flute.rod('#B57A36', [0, -0.549, 0], [0, 0.698, 0], 0.08, 0.057);
    flute.rod('#93612B', [0, -0.644, 0], [0, -0.539, 0], 0.102, 0.08);
    for (const y of [-0.62, -0.556, -0.482, -0.329, -0.09, 0.196, 0.487]) {
      const r = 0.072 - y * 0.018 + (y < -0.59 ? 0.014 : 0);
      flute.ring('#604120', [0, y, 0], r, 0.009).rotation.x = Math.PI / 2;
      flute.ring('#F2C674', [0, y + 0.012, 0], r, 0.007).rotation.x = Math.PI / 2;
    }
    for (const y of [-0.368, -0.189, -0.023, 0.114]) {
      const z = 0.068 - 0.019 * y;
      flute.ring('#D3A760', [0, y, z], 0.034, 0.006);
      flute.ball('#2C190E', [0, y, z], [0.032, 0.032, 0.007]);
    }
    flute.ball('#402612', [0, 0.341, -0.063], [0.032, 0.032, 0.007]);
    flute.rod('#8D201B', [0, 0.645, 0], [0, 0.701, 0], 0.061, 0.061);
    flute.rod('#25171B', [0, 0.702, 0], [0, 0.707, 0], 0.047);
    flute.cut('#361E1C', [0, 0.674, 0.061], [[-0.037, 0.032], [0.037, 0.032], [0, -0.025]], 0.008);
    flute.pivot.rotation.set(0.221, -1.162, -1.327);
    flute.show(0, 0.839, 0.181);
    s.tl.to(flute.pivot.rotation, { z: -0.188, y: 0.33, x: -0.191, duration: 0.349, ease: 'power2.out' }, 0.031);
    s.tl.to(flute.pivot.rotation, { z: 0.267, y: -0.517, x: 0.128, duration: 0.528, ease: 'sine.inOut' }, t0 + BENDS[1]);

    // Each plume bends on its own stem. The gust reaches the far side
    // of the disc a moment later, first bending the stalk, then the seed head.
    const grass = miniature(s, s.disc);
    const seed = s.fx.track(new THREE.SphereGeometry(1, 7, 5));
    const stem = solidMat(s, '#C0A758', { rough: 0.81, emissive: '#715123', emissiveIntensity: 0.52 });
    const cream = solidMat(s, '#FFEDD4', { rough: 0.94, emissive: '#F1CB8F', emissiveIntensity: 0.549 });
    const brush = new THREE.Object3D();
    grass.show(0, 0.89, 0.177);
    const clock = { u: 0 };
    const stalks = Array.from({ length: 10 }, (_, j) => {
      const d = j < 5 ? -1 : 1;
      const i = j % 5;
      const stalk = new THREE.Group();
      grass.pivot.add(stalk);
      const base = floorAt(s, d * (0.672 + 0.073 * i), 0.193 - 0.142 * i, 0.003);
      stalk.position.copy(grass.carrier.worldToLocal(base));
      stalk.position.x *= s.fit(1, 0.92);
      const curve = strand(s, stalk, stem, 10);
      const plume = new THREE.InstancedMesh(seed, cream, 23);
      plume.frustumCulled = false;
      stalk.add(plume);
      for (let k = 0; k < plume.count; k++) {
        const f = k / plume.count;
        const a = k * 2.4 + j;
        brush.position.set(Math.sin(a) * 0.036 * (1 - f), 0.264 * f, Math.cos(a) * 0.044 * (1 - f));
        brush.scale.set(0.011 * (1 - f * 0.42), 0.093 - f * 0.039, 0.014);
        brush.rotation.set(0.32 * Math.cos(a), 0, -Math.sin(a) * (1 - f) * 0.444);
        brush.updateMatrix();
        plume.setMatrixAt(k, brush.matrix);
      }
      const height = (0.476 + i * 0.156 + (j % 2) * 0.152) * (d === -1 ? 0.518 : 1);
      const lean = d * (0.08 + i * 0.026);
      return () => {
        const t = clock.u - (j * 0.024);
        const wave = 0.284 * Math.sin(9.436 * t) + 0.103 * Math.sin(20.64 * t);
        const angle = lean + (d === -1 ? 0.603 : 0.908) * wave;
        for (const [k, pt] of curve.pts.entries()) {
          const u = k / 10;
          const bend = angle * u;
          pt.set(height * u * Math.sin(bend), height * u * Math.cos(bend), 0.033 * u * Math.sin(11 * t));
        }
        curve.bend(0.009);
        plume.position.copy(curve.pts[10]!);
        plume.rotation.z = -(angle + 0.317 * Math.sin(9.436 * t - 0.617));
      };
    });
    const bend = () => { for (const move of stalks) move(); };
    bend();
    s.tl.to(clock, { u: 0.201, duration: t0 + BENDS[0], ease: 'sine.out', onUpdate: bend }, 0);
    s.tl.to(clock, { u: 0.441, duration: BENDS[1] - BENDS[0], ease: 'sine.in', onUpdate: bend }, t0 + BENDS[0]);
    s.tl.to(clock, { u: 1.037, duration: 0.652, ease: 'power1.out', onUpdate: bend }, t0 + BENDS[1]);
    for (let k = 0; k < 2; k++) {
      const tip = s.fx.add(new THREE.Group());
      const o = k * 0.16;
      along(s, tip, [s.p(-1.8, -0.85 + o, 0.3), s.p(-0.8, -0.55 + o, 0.35), s.p(-0.3, 0.95 - o * 0.6, -0.35), s.p(0.7, 0.8 - o, -0.3), s.p(1.9, 0.15 + o, 0.1)], {
        t: k * 0.09,
        dur: 0.6,
        ease: 'sine.inOut',
        trail: { color: gold, width: 0.03, length: 22, intensity: 1.3 },
      });
      s.drop(tip, 0.9, 0.05);
    }
    s.at(0.04, () => {
      flakes(s, s.p(-0.9, -0.45, 0.3), { color: [gold, '#F4E3B5', s.c.primary], count: 12, shape: 'feather', dir: s.right, cone: 0.6, speed: [1.6, 3], gravity: 0.3, size: [0.03, 0.06], life: [0.7, 1.1] });
      motes(s, s.center, { color: [gold, '#FFF1C8'], count: 18, spread: [1.1, 0.8, 0.3], speed: [0.2, 0.6] });
      s.fx.sfx('card_whoosh', { volume: 0.38, rate: 0.7 });
    });
    s.at(0.34, () =>
      flakes(s, s.p(0.4, 0.85, -0.3), { color: [gold, '#F4E3B5'], count: 10, shape: 'feather', dir: s.right, cone: 0.7, speed: [1.2, 2.4], gravity: 0.4, size: [0.03, 0.05], life: [0.6, 1.0] }),
    );
  },

  // A thrown brick: it arcs over the pedestal and smashes into chips and dust — stirring a drift of cordyceps spores.
  'joel-miller': (s) => {
    const brick = s.fx.add(new THREE.Group());
    yawToCam(s, brick);
    const m = parts(s, brick);
    const land = floorAt(s, 0.79, 0.24, 0.093);
    // One jagged seam, shared by both halves. The fired clay has four through-holes.
    const fault: Pt[] = [[-0.007, -0.084], [0.026, -0.026], [-0.031, 0.004], [0.012, 0.062], [-0.006, 0.084]];
    const pieces = [-1, 1].map(side => {
      const wall = side * 0.257;
      const shape = new THREE.Shape();
      shape.moveTo(wall, -0.084);
      for (const [x, y] of fault) shape.lineTo(x, y);
      shape.lineTo(wall, 0.084);
      shape.closePath();
      for (const x of [0.071, 0.184]) {
        const hole = new THREE.Path();
        hole.absarc(side * x, 0, 0.038, 0, TAU, side < 0);
        shape.holes.push(hole);
      }
      const geometry = new THREE.ExtrudeGeometry(shape, { depth: 0.208, bevelSize: 0.004, bevelThickness: 0.005, bevelSegments: 1, curveSegments: 6 });
      geometry.translate(-side * 0.129, 0, -0.104);
      const h = m.part(geometry, '#BB5336', [side * 0.129, 0, 0]);
      // Chipped mortar adhering to the top edge.
      m.box('#D5A27F', [0, 0.083, 0.014], [0.155, 0.017, 0.157], h).rotation.y = side * 0.18;
      m.box('#7E3726', [side * 0.042, -0.066, 0.109], [0.113, 0.014, 0.006], h);
      return h;
    });
    fly(s, brick, {
      from: s.p(-1.9, 0.25, 0.12), to: land, t: 0, dur: 0.4, arc: 0.83, ease: 'none',
      spin: [TAU / 0.4, 0, -TAU / 0.4],
      onArrive: () => {
        burst(s, {
          count: 22,
          at: land,
          spread: 0.08,
          velocity: { dir: [0, 1, 0], cone: Math.PI * 0.6, speed: [1, 2.8] },
          life: [0.5, 0.9],
          size: [0.05, 0.1],
          color: ['#8A3B28', '#B5654A', '#5E2A1E'],
          gravity: 7,
          drag: 0.8,
          shape: 'shard',
          blend: 'alpha',
          spin: [-12, 12],
          intensity: [0.9, 1],
        });
        smoke(s, land, { color: ['#6E5A48', '#5A4838'], count: 7, size: [0.16, 0.3], rise: [0.15, 0.4], opacity: [0.45, 0.65] });
        // cordyceps spores drifting up from the dust
        burst(s, {
          count: 18,
          at: land,
          spread: 0.35,
          velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.3], swirl: [0.2, 0.9] },
          life: [0.9, 1.3],
          size: [0.04, 0.07],
          color: ['#C9D86A', s.c.secondary, '#E8E2B0'],
          gravity: -0.12,
          drag: 1.2,
          shape: 'dot',
          blend: 'add',
          intensity: [1.6, 2.6],
        });
        s.fx.sfx('card_place', { volume: 0.5, rate: 0.7 });
        s.fx.shake(0.08);
      },
    });
    pieces.forEach((piece, i) => {
      const side = i ? 1 : -1;
      const dt = i ? 0.188 : 0.129;
      s.tl.to(piece.position, { x: side * 0.257, z: i ? -0.13 : 0.16, duration: dt + 0.1, ease: 'power1.out' }, 0.4);
      s.tl.to(piece.rotation, { y: side * 0.76, duration: dt + 0.08, ease: 'power1.out' }, 0.4);
      s.tl.to(piece.position, { y: i ? 0.134 : 0.075, duration: dt / 2, ease: 'power1.out' }, 0.4);
      s.tl.to(piece.position, { y: 0, duration: dt / 2, ease: 'power1.in' }, 0.4 + dt / 2);
      s.tl.to(piece.rotation, { z: side * 0.46, duration: dt / 2, ease: 'sine.inOut', repeat: 1, yoyo: true }, 0.4);
    });
    s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.0 });
    s.drop(brick, 0.849, 0.186);
  },

  // Akimbo: twin pistols bark left-right-left-right from both sides of the slab with tracers, then a golden relic rises in teal light.
  'lara-croft': (s) => {
    const guns = [-1, 1].map((side) => {
      const pistol = miniature(s, s.p(side * s.fit(0.873, 0.781), -0.136, 0.14));
      const steel = '*#C0D3DC';
      const dark = '*#242E37';
      const rail = new THREE.Group();
      pistol.pivot.add(rail);
      pistol.carrier.scale.setScalar(s.fit(1.115, 0.883));
      pistol.carrier.scale.x *= side;
      pistol.box(dark, [0.064, 0.022, 0], [0.52, 0.084, 0.123]);
      pistol.box(steel, [0.097, 0.119, 0], [0.567, 0.128, 0.129], rail);
      pistol.box('*#6E8991', [0.109, 0.089, 0.067], [0.504, 0.02, 0.009], rail);
      pistol.box('#18202D', [0.31, 0.194, 0], [0.052, 0.035, 0.023], rail);
      pistol.rod(dark, [0.217, 0.12, 0], [0.403, 0.12, 0], 0.045);
      for (let j = 0; j < 5; j++) pistol.box('*#667379', [-0.14 + 0.023 * j, 0.119, 0.068], [0.012, 0.073, 0.008], rail).rotation.z = 0.22;
      pistol.box('#503424', [-0.158, -0.124, 0], [0.131, 0.337, 0.102]).rotation.z = -0.314;
      for (const y of [-0.207, -0.047]) pistol.ball(steel, [-0.116 + y * 0.316, y, 0.056], [0.014, 0.014, 0.008]);
      pistol.box(dark, [-0.204, -0.277, 0], [0.168, 0.038, 0.12]).rotation.z = -0.314;
      pistol.ring(steel, [0.018, -0.038, 0], 0.086, 0.014).scale.y = 0.831;
      const muzzle = pistol.ring('*#3A4555', [0.407, 0.12, 0], 0.038, 0.009);
      muzzle.rotation.y = Math.PI / 2;
      pistol.pivot.rotation.set(0.131, -0.258, 0.112);
      pistol.show(0, 0.468, 0.06);
      s.tl.to(pistol.pivot.rotation, { z: 1.409, y: -0.748, duration: 0.234, ease: 'power2.in' }, 0.324);
      s.tl.to(pistol.pivot.position, { y: 0.392, duration: 0.232, ease: 'power1.in' }, 0.351);
      return { pistol, rail, muzzle };
    });
    for (let i = 0; i < 4; i++) {
      const sx = i % 2 ? 1 : -1;
      const { pistol, rail, muzzle } = guns[i % 2]!;
      const t = 0.046 + i * 0.075;
      s.tl.to(rail.position, { x: -0.127, duration: 0.044, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
      s.tl.to(pistol.pivot.rotation, { z: 0.352, duration: 0.059, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
      s.at(t, () => {
        const m = worldOf(muzzle);
        const x = sx * s.fit(1.259, 1.075);
        const y = 0.009, z = 0.131;
        glint(s, m, { color: '#FFD98A', size: 0.3, life: 0.1 });
        s.fx.beam(m, s.p(x + sx * 3.2, y + 0.35 + i * 0.05, z - 0.8), { color: '#FFD27A', width: 0.012, duration: 0.09, intensity: 3, attack: 0.01 });
        sparks(s, m, { count: 6, dir: s.right.clone().multiplyScalar(sx), cone: 0.4, speed: [2.5, 5], color: ['#FFE7A8', '#FFB347'], gravity: 1 });
        burst(s, {
          count: 1,
          at: worldOf(rail, -0.058, 0.177, 0),
          velocity: { dir: [-sx * 0.4, 1, 0.3], cone: 0.4, speed: [1.4, 2] },
          life: 0.45,
          size: 0.022,
          color: '#D2A548',
          gravity: 6,
          shape: 'square',
          spin: [-12, 12],
          intensity: 1.6,
        });
        if (i < 2) s.fx.light(m, { color: '#FFC870', intensity: 3.502, duration: 0.162, distance: 2.5 });
      });
    }
    s.at(0.046, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 2.0 }));
    s.at(0.196, () => s.fx.sfx('clash_hit', { volume: 0.28, rate: 2.15 }));

    // beat 2 — the relic
    const relic = prop(s, new THREE.ConeGeometry(0.157, 0.33, 4), solidMat(s, '#E0B54A', { metal: 0.86, rough: 0.32, emissive: '#895B0E', emissiveIntensity: 0.6 }));
    prop(s, new THREE.TorusGeometry(0.123, 0.012, 6, 4), solidMat(s, '#EEC270', { metal: 0.75, rough: 0.32 }), [0, -0.064, 0], relic).rotation.x = Math.PI / 2;
    prop(s, new THREE.OctahedronGeometry(0.039), solidMat(s, '#68DFD5', { metal: 0.3, emissive: '#1D7E88' }), [0, 0.166, 0], relic);
    const gold = parts(s, relic);
    const gem = gold.ball('+#25A38F', [0, -0.187, 0], [0.088, 0.103, 0.088]);
    for (let j = 0; j < 4; j++) {
      const carrier = new THREE.Group();
      carrier.rotation.y = j * Math.PI / 2;
      relic.add(carrier);
      const leaf = new THREE.Group();
      leaf.position.set(0, -0.151, 0.11);
      carrier.add(leaf);
      gold.cut('*#C6862F', [0, -0.083, 0], [[-0.096, 0], [0.096, 0], [0, -0.167]], 0.023, leaf);
      gold.box('#0D5753', [0, -0.06, 0.016], [0.044, 0.044, 0.018], leaf).rotation.z = Math.PI / 4;
      for (let i = 0; i < 3; i++) gold.box('#914226', [0, -0.119 + i * 0.044, 0.105 - i * 0.014], [0.124 - i * 0.032, 0.013, 0.013], carrier);
      leaf.rotation.x = 0.593;
      s.tl.to(leaf.rotation, { x: -1.019, duration: 0.219, ease: 'back.out(1.761)' }, 0.522 + 0.021 * j);
    }
    relic.scale.setScalar(s.fit(1.817, 1.49));
    s.tl.to(gem.position, { y: -0.313, duration: 0.236, ease: 'power2.out' }, 0.567);
    const base = floorAt(s, -0.844, 0.321, 0.191);
    relic.position.copy(base);
    relic.visible = false;
    s.tl.set(relic, { visible: true }, 0.36);
    s.tl.fromTo(relic.position, { y: base.y - 0.14 }, { y: base.y + 0.602, duration: 0.4, ease: 'power2.out', immediateRender: false }, 0.36);
    s.tl.to(relic.rotation, { y: s.ctx.sm.rig.calm ? 0.75 : 5, duration: 0.7, ease: 'power1.out' }, 0.36);
    s.at(0.36, () => {
      s.fx.shockwave(floorAt(s, -0.82, 0.3, 0.015), { color: s.c.secondary, radius: 0.6, duration: 0.4, facing: 'y', intensity: 2 });
      motes(s, base, { color: [s.c.secondary, '#B2FFF4'], count: 16, spread: 0.2, speed: [0.3, 0.8], gravity: -0.6 });
      s.fx.light(base, { color: s.c.secondary, intensity: 2.7, duration: 0.52, attack: 0.1, distance: 2.1 });
    });
    s.at(0.72, () => glint(s, worldOf(relic, 0, 0.12, 0), { color: '#FFF1C8', size: 0.3 }));
    s.drop(relic, 1.0, 0.2);
  },

  // «Niente rancore!»: a pit yawns open on the pedestal right where you were standing, pebbles tumble in, and he cheerfully apologises.
  patches: (s) => {
    const at = floorAt(s, 0.42, 0.3, 0.03);
    const pit = sprite(s, {
      draw: (c, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        const rim: Pt[] = [];
        const hole: Pt[] = [];
        for (let i = 0; i < 18; i++) {
          const a = (i / 18) * TAU;
          const r1 = w * (0.38 + s.rng() * 0.12);
          const r2 = w * (0.32 + s.rng() * 0.05);
          rim.push([cx + Math.cos(a) * r1, cy + Math.sin(a) * r1]);
          hole.push([cx + Math.cos(a) * r2, cy + Math.sin(a) * r2]);
        }
        poly(c, rim, { fill: '#3A2C1E', stroke: '#6B5236', lineWidth: 4 });
        poly(c, hole, { fill: '#050403' });
        radial(c, cx, cy, w * 0.3, [
          [0, 'rgba(0,0,0,1)'],
          [1, 'rgba(0,0,0,0)'],
        ]);
      },
      w: 0.7,
      at,
      floor: true,
      blend: 'alpha',
      opacity: 0.96,
    });
    pit.obj.scale.setScalar(0.01);
    s.tl.to(pit.obj.scale, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(1.8)' }, 0);
    s.fx.sfx('mythic_rumble', { volume: 0.2, rate: 1.5 });
    s.at(0.12, () =>
      burst(s, {
        count: 14,
        at,
        ring: { radius: [0.24, 0.32] },
        velocity: { radial: [-0.9, -0.4], dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.8] },
        life: [0.5, 0.8],
        size: [0.05, 0.09],
        color: ['#B59A72', '#8C7356', '#C9B48E'],
        gravity: 6,
        drag: 0.5,
        shape: 'shard',
        blend: 'alpha',
        spin: [-10, 10],
        intensity: [0.9, 1],
      }),
    );
    s.at(0.16, () => s.fx.sfx('card_whoosh', { volume: 0.28, rate: 0.55 }));
    word(s, 'Niente rancore!', { t: 0.2, w: 1.73, where: 'above', font: 'serif', italic: true, fill: '#FFDEA1', stroke: '#3B2A14', hold: 0.5 });
    s.drop(pit.obj, 0.95, 0.25);
  },

  // Perilous attack: a red «危» flashes, Kusabimaru swings up into guard and deflects three blows in orange sparks — then «回生», resurrection.
  sekiro: (s) => {
    word(s, '危', { t: 0, w: 0.55, aspect: 1, at: s.p(0, 1.12, 0.1), font: 'cjk', fill: '#E3241B', stroke: '#2A0505', halo: '#FF2A1A', hold: 0.14 });
    const F = frame(s);
    const kat = s.fx.add(new THREE.Group(), F);
    const scale = s.fit(1.528, 1.323);
    kat.position.set(s.fit(0.934, 0.794), -0.421, 0.154);
    kat.scale.set(scale, -scale, scale);
    const metal = solidMat(s, '#B1BAC4', { metal: 0.84, rough: 0.22, emissive: '#6A7587', emissiveIntensity: 0.6 });
    prop(s, bladeGeo(0.82, 0.053, 0.063, 0.018), metal, [0.02, 0, 0], kat);
    const edge = solidMat(s, '#F5F1E9', { metal: 0.46, rough: 0.13, emissive: '#E4DDD6', emissiveIntensity: 0.86 });
    prop(s, bladeGeo(0.849, 0.013, 0.064, 0.006), edge, [0.024, -0.017, 0.011], kat);
    const hilt = parts(s, kat);
    hilt.rod('#44342C', [-0.256, 0, 0], [0.021, 0, 0], 0.022, 0.026);
    for (let i = 0; i < 7; i++) {
      const x = -0.035 - 0.03 * i;
      for (const sign of [-1, 1])
        hilt.rod('#C19273', [x - 0.014, -0.021 * sign, 0.018], [x + 0.012, 0.021 * sign, 0.016], 0.006, 0.005);
    }
    hilt.rod('*#B68D56', [-0.271, 0, 0], [-0.236, 0, 0], 0.029, 0.027);
    hilt.rod('*#DDAD64', [0, 0, 0], [0.052, 0, 0], 0.035, 0.031);
    hilt.rod('*#463936', [-0.009, 0, 0], [0.014, 0, 0], 0.076);
    hilt.ring('*#D69A4C', [0.008, 0, 0], 0.075, 0.006).rotation.y = Math.PI / 2;
    kat.rotation.z = s.ctx.sm.rig.calm ? 1.313 : -0.644;
    kat.visible = false;
    const GUARD = 1.732;
    s.tl.set(kat, { visible: true }, 0.1);
    s.tl.to(kat.rotation, { z: GUARD, duration: 0.12, ease: 'power3.out' }, 0.1);
    [0.218, 0.373, 0.526].forEach((t, i) => {
      // Place the opposing tip on the curved cutting edge in the same frame.
      // Its own pivot lets the attacker bounce away from the contact.
      const d = [0.651, 0.393, 0.527][i]!;
      const bend = 0.064 * ((d - 0.024) / 0.849) ** 2 - 0.017;
      const edgeX = kat.position.x + (Math.cos(GUARD) * d + Math.sin(GUARD) * bend) * scale;
      const edgeY = kat.position.y + (Math.sin(GUARD) * d - Math.cos(GUARD) * bend) * scale;
      const pivot = new THREE.Group();
      F.add(pivot);
      const foe = parts(s, pivot);
      foe.cut('*#42373F', [0.403, 0, 0], [[0, 0], [0.137, 0.069], [0.809, 0.084], [0.809, -0.028], [0.131, -0.047]], 0.041);
      foe.rod('*#F59A70', [0, 0, 0.02], [0.8, -0.033, 0.023], 0.003, 0.019);
      foe.rod('*#E1B279', [0.779, -0.117, 0], [0.778, 0.15, 0], 0.026, 0.037);
      foe.rod('#46131C', [0.779, 0, 0], [1.046, 0, 0], 0.047);
      const a = [0.717, -0.553, 1.174][i]!;
      pivot.rotation.z = a + 0.25;
      pivot.position.set(edgeX + 0.411, edgeY + Math.sin(a) * 0.726, 0.164);
      popIn(s, pivot, t - 0.101, 0.081, s.fit(1.07, 0.844));
      s.tl.to(pivot.position, { x: edgeX, y: edgeY, duration: 0.104, ease: 'power2.in' }, t - 0.104);
      s.tl.to(pivot.rotation, { z: a, duration: 0.104, ease: 'power2.in' }, t - 0.104);
      s.tl.to(pivot.position, { x: edgeX + 0.509, y: edgeY + Math.sin(a) * 0.625, duration: 0.13, ease: 'power2.out' }, t);
      s.tl.to(pivot.rotation, { z: a - 0.657, duration: 0.166, ease: 'power2.out' }, t);
      s.drop(pivot, t + 0.032, 0.097);
      s.at(t, () => {
        const p = worldOf(kat, d, bend, 0.014);
        const dir = s.right.clone().negate().add(s.up);
        sparks(s, p, { count: 22, color: ['#FFF0C0', '#FF9A2A', '#FF5A1A'], speed: [3, 7], dir, cone: 1.1, gravity: 4 });
        glint(s, p, { color: '#FFD08A', size: 0.36, life: 0.18 });
        s.fx.light(p, { color: '#FF9A3A', intensity: 9, duration: 0.18, distance: 3 });
        s.fx.hitStop(0.035, 0.06);
        s.fx.shake(0.1);
      });
      s.tl.to(kat.rotation, { z: GUARD - 0.14, duration: 0.035, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
    });
    s.at(0.218, () => s.fx.sfx('clash_hit', { volume: 0.5, rate: 1.25 }));
    s.at(0.526, () => s.fx.sfx('clash_hit', { volume: 0.45, rate: 1.45 }));
    // On resurrection the sword slides into its lacquered saya and the
    // fallen cherry petals climb from the disc against gravity.
    const saya = new THREE.Group();
    F.add(saya);
    const sheath = parts(s, saya);
    prop(s, bladeGeo(0.87, 0.084, 0.063, 0.059), solidMat(s, '#411E20', { metal: 0.415, emissive: '#390D10' }), [0, 0, 0], saya);
    sheath.rod('*#D1A261', [0, 0, 0], [0.045, 0, 0], 0.058);
    sheath.rod('*#D1A261', [0.847, 0.062, 0], [0.905, 0.066, 0], 0.045, 0.039);
    for (let i = 0; i < 6; i++)
      sheath.rod(i === 5 ? '*#D7A661' : '#A94729', [0.063 + i * 0.03, 0, 0], [0.084 + i * 0.03, 0, 0], 0.051);
    saya.scale.copy(kat.scale);
    saya.rotation.z = GUARD;
    saya.position.copy(kat.position).add(new THREE.Vector3(Math.cos(GUARD), Math.sin(GUARD), 0).multiplyScalar(0.803 * scale));
    saya.visible = false;
    s.tl.set(saya, { visible: true }, 0.609);
    s.tl.to(saya.position, { x: kat.position.x + Math.cos(GUARD) * 0.067, y: kat.position.y + Math.sin(GUARD) * 0.067, z: 0.16, duration: 0.253, ease: 'power2.in' }, 0.609);
    const bloom = parts(s, F);
    for (let i = 0; i < 20; i++) {
      const side = i % 2 ? 1 : -1;
      const flower = bloom.ball(i % 3 ? '#F3A199' : '#FFD1BC', [side * (0.462 + s.rng() * 0.692), -0.929, s.rng() * 0.236], [0.023, 0.056, 0.008]);
      flower.visible = false;
      const at = 0.543 + 0.213 * s.rng();
      s.tl.set(flower, { visible: true }, at);
      s.tl.to(flower.position, { y: 0.311 + 1.067 * s.rng(), x: side * (0.51 + 0.779 * s.rng()), duration: 0.51, ease: 'power1.out' }, at);
      s.tl.to(flower.rotation, { z: side * 4.2, x: 7.3, duration: 0.54, ease: 'sine.inOut' }, at);
    }
    word(s, '回生', { t: 0.626, w: 0.85, where: 'above', font: 'cjk', fill: '#F3E6CF', stroke: '#7A120E', halo: '#E0201A', hold: 0.4 });
    s.at(0.56, () => embers(s, s.p(0, -0.82, 0.1), { color: ['#FF4A2A', s.c.primary, '#FFC08A'], count: 18, spread: 0.45, rise: [0.6, 1.6] }));
    s.drop(F, 0.998, 0.2);
  },

  // Calling card: a blue card with a raccoon mask flicks in out of the dark and sticks upright beside him.
  'sly-cooper': (s) => {
    const F = frame(s);
    const tex = canvasTex(
      s,
      (c, w, h) => {
        c.fillStyle = s.c.primary;
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#C8D3DC';
        c.lineWidth = 8;
        c.strokeRect(12, 12, w - 24, h - 24);
        const cx = w / 2;
        const cy = h * 0.46;
        const fur = '#B0BEC5';
        poly(c, [[cx - w * 0.3, cy - w * 0.04], [cx - w * 0.26, cy - w * 0.32], [cx - w * 0.08, cy - w * 0.16]], { fill: fur });
        poly(c, [[cx + w * 0.3, cy - w * 0.04], [cx + w * 0.26, cy - w * 0.32], [cx + w * 0.08, cy - w * 0.16]], { fill: fur });
        ellipse(c, cx, cy + w * 0.02, w * 0.33, w * 0.22, fur);
        ellipse(c, cx, cy + w * 0.16, w * 0.12, w * 0.08, '#ECEFF1');
        ellipse(c, cx, cy + w * 0.12, w * 0.035, w * 0.025, '#111111');
        // the bandit mask
        path(c, 'M-30 -4 C -18 -14 -8 -8 0 -4 C 8 -8 18 -14 30 -4 C 27 6 16 10 0 4 C -16 10 -27 6 -30 -4 Z', { x: cx, y: cy - w * 0.02, scale: w / 80, fill: '#111317' });
        ellipse(c, cx - w * 0.2, cy - w * 0.04, w * 0.045, w * 0.03, '#FFFFFF');
        ellipse(c, cx + w * 0.2, cy - w * 0.04, w * 0.045, w * 0.03, '#FFFFFF');
      },
      256,
      1.4,
    );
    const card = prop(s, new THREE.PlaneGeometry(0.34, 0.476), spriteMat(s, tex, { blend: 'alpha' }), undefined, F);
    const dur = 0.3;
    const spinY = 24;
    card.rotation.set(0, 0.32 - spinY * dur, -0.12);
    fly(s, card, {
      from: [-1.9, 0.85, -0.45],
      to: [0.88, -0.4, 0.14],
      t: 0,
      dur,
      arc: 0.12,
      ease: 'power2.out',
      spin: [0, spinY, 0],
      trail: { color: '#9FB4FF', width: 0.025, length: 10, intensity: 1 },
      onArrive: () => {
        s.fx.sfx('ui_click', { volume: 0.5, rate: 1.2 });
        sparks(s, worldOf(card, 0, -0.24, 0), { count: 8, speed: [1, 2.4], color: ['#FFFFFF', '#9FB4FF'] });
      },
    });
    s.tl.to(card.rotation, { z: -0.04, duration: 0.05, ease: 'sine.inOut', yoyo: true, repeat: 3 }, dur);
    s.at(0.5, () => glint(s, worldOf(card, 0.15, 0.22, 0.01), { size: 0.26 }));
    s.fx.sfx('card_whoosh', { volume: 0.32, rate: 1.7 });
    s.drop(F, 0.92, 0.2);
  },

  // «!»: a cardboard box sneaks in along the pedestal and freezes — a red exclamation mark pops over it and the box jumps.
  'solid-snake': (s) => {
    const base = floorAt(s, -0.837, 0.204, 0.003);
    const B = s.fx.add(new THREE.Group());
    B.position.copy(base);
    yawToCam(s, B);
    B.rotation.y += 0.25;
    B.scale.setScalar(s.fit(1.539, 1.262));
    // The box is lifted from inside. Its boots shuffle independently and the
    // flaps recoil just after the guard notices movement.
    const box = new THREE.Group();
    B.add(box);
    const m = parts(s, box);
    const tan = '#C79F62';
    for (const d of [-1, 1]) {
      const shoe = new THREE.Group();
      B.add(shoe);
      shoe.position.set(d * 0.108, 0.043, 0.062);
      m.ball('#263334', [0, 0, 0], [0.07, 0.049, 0.139], shoe);
      m.rod('#585E3A', [0, 0, -0.027], [0, 0.188, -0.027], 0.081, 0.067, shoe);
      const start = d < 0 ? 0.043 : 0;
      s.tl.to(shoe.position, { x: d * 0.108 + 0.049, y: 0.079, z: 0.024, duration: 0.076, yoyo: true, repeat: 3 }, start);
      s.tl.to(shoe.position, { z: 0.022, duration: 0.081 }, 0.285);
      const flap = m.box(tan, [d * 0.217, 0.156, 0], [0.02, 0.295, 0.341]);
      flap.rotation.z = d * 0.073;
      s.tl.to(flap.rotation, { z: d * 0.591, duration: 0.089, repeat: 1, yoyo: true }, 0.369);
      s.tl.to(flap.position, { x: 0.295 * d, duration: 0.089, repeat: 1, yoyo: true }, 0.369);
      const eye = m.ball('#F6F0DD', [d * 0.041, 0.191, 0.179], [0.027, 0.012, 0.004]);
      const pupil = m.ball('#1E2128', [d * 0.041, 0.187, 0.183], [0.011, 0.011, 0.004]);
      s.tl.to([eye.scale, pupil.scale], { y: 0.0001, duration: 0.039, repeat: 1, yoyo: true }, 0.324);
      s.tl.to(pupil.position, { x: d * 0.041 + 0.012, y: 0.195, duration: 0.049 }, 0.396);
    }
    m.box('#211C1A', [0, 0.19, 0.173], [0.226, 0.055, 0.01]);
    m.box('#CDAE7A', [0.137, 0.159, 0.174], [0.033, 0.284, 0.007]);
    m.print((c, w, h) => {
      c.fillStyle = '#E5D4AE';
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#402E26';
      for (let j = 0; j < 19; j++) c.fillRect(w * (0.047 + j * 0.036), h * 0.135, w * (j % 4 === 1 ? 0.028 : 0.014), h * 0.494);
      c.fillRect(w * 0.046, h * 0.731, w * 0.586, h * 0.139);
      text(c, '↑', { x: w * 0.843, y: h * 0.399, size: h, fill: '#402E26', weight: 900 });
    }, [-0.08, 0.079, 0.176], 0.211, 0.086);
    m.box('#6E4A2C', [0, 0.305, 0], [0.449, 0.009, 0.004]);
    box.position.y = 0.08;
    s.tl.to(box.position, { y: 0.009, duration: 0.06, ease: 'power2.in' }, 0.263);
    s.tl.to(box.position, { y: 0.169, duration: 0.104, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.383);
    s.tl.to(box.rotation, { y: -0.529, duration: 0.157, ease: 'back.out(1.4)' }, 0.392);
    prop(s, new THREE.BoxGeometry(0.44, 0.3, 0.34), solidMat(s, '#A9844F', { metal: 0, rough: 0.95 }), [0, 0.15, 0], box);
    prop(s, new THREE.BoxGeometry(0.46, 0.012, 0.07), solidMat(s, '#D9C49A', { metal: 0, rough: 0.6 }), [0, 0.305, 0], box);

    const from = base.clone().addScaledVector(flat(s.right, new THREE.Vector3(1, 0, 0)), s.fit(-0.787, -0.285));
    s.tl.fromTo(B.position, { x: from.x, z: from.z }, { x: base.x, z: base.z, duration: 0.28, ease: 'power2.out', immediateRender: true }, 0);
    s.tl.fromTo(B.rotation, { z: -0.06 }, { z: 0.06, duration: 0.07, ease: 'sine.inOut', yoyo: true, repeat: 3, immediateRender: true }, 0);
    s.tl.to(B.rotation, { z: 0, duration: 0.05 }, 0.3);
    s.fx.sfx('card_draw', { volume: 0.25, rate: 1.3 });
    emblem(
      s,
      (c, w, h) => glow(c, '#FF2A1A', 14, () => text(c, '!', { x: w / 2, y: h / 2, size: h * 0.9, font: 'display', weight: 700, fill: '#E3261C', stroke: '#FFFFFF', lineWidth: 10 })),
      { t: 0.36, w: 0.66, aspect: 1.3, at: base.clone().setY(base.y + 1.236), blend: 'alpha', hold: 0.42, pop: 0.1, ease: 'back.out(3)' },
    );
    s.at(0.36, () => s.fx.sfx('rarity_rare', { volume: 0.45, rate: 1.5 }));
    s.tl.to(B.position, { y: base.y + 0.114, duration: 0.08, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.38);
    s.drop(B, 0.95, 0.18);
  },

  /* ── comics & cult ── */

  // The Bat-Signal flares on the dark behind him, a batarang loops the slab and flies home, and a flurry of bats bursts out of the shadows.
  batman: (s) => {
    const sigAt = s.p(0, 1.18, -0.7); // high enough that the bat cut-out clears the slab's top edge
    emblem(
      s,
      (c, w, h) => {
        radial(c, w / 2, h / 2, w * 0.5, [
          [0, '#FFF6CC'],
          [0.7, '#FFD54A'],
          [0.86, 'rgba(255,204,0,0.9)'],
          [1, 'rgba(255,204,0,0)'],
        ]);
        c.globalCompositeOperation = 'destination-out';
        poly(c, toCanvas(BAT, w / 2, h / 2 - w * 0.03, w * 0.78), { fill: '#000000' });
        c.globalCompositeOperation = 'source-over';
      },
      { t: 0.106, w: 1.6, at: sigAt, blend: 'add', color: '#FFE48A', opacity: 0.9, hold: 0.62, pop: 0.22, ease: 'power3.out' },
    );
    const x = s.fit(1.09, 0.857);
    const spot = miniature(s, floorAt(s, -x, -0.261, 0.279));
    spot.box('*#232938', [0, -0.234, 0], [0.512, 0.091, 0.339]);
    for (const sign of [-1, 1]) {
      spot.rod('*#BEB9A5', [sign * 0.225, -0.216, 0], [sign * 0.225, 0.015, 0], 0.026);
      spot.rod('*#485366', [sign * 0.154, 0, 0], [sign * 0.277, 0, 0], 0.057);
    }
    const lamp = new THREE.Group();
    spot.pivot.add(lamp);
    const housing = parts(s, lamp);
    housing.rod('*#374257', [0, -0.164, 0], [0, 0.12, 0], 0.163, 0.188);
    for (let i = 0; i < 5; i++)
      housing.ring(i === 4 ? '*#FFDB84' : '*#737B80', [0, -0.108 + i * 0.061, 0], 0.176 + i * 0.004, 0.01).rotation.x = 1.571;
    const lens = housing.rod('+#FFE9A1', [0, 0.131, 0], [0, 0.144, 0], 0.18);
    spot.show(0, 0.824, 0.147);
    const direction = sigAt.clone().sub(spot.carrier.position).normalize().applyQuaternion(spot.carrier.quaternion.clone().invert());
    const aimed = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction);
    const low = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), 0.976);
    const swing = { t: 0 };
    lamp.quaternion.copy(low);
    s.tl.to(swing, { t: 1, duration: 0.149, ease: 'power1.inOut', onUpdate: () => { lamp.quaternion.slerpQuaternions(low, aimed, swing.t); } }, 0.023);
    s.at(0.168, () => {
      const beam = lens.getWorldPosition(new THREE.Vector3());
      s.fx.beam(beam, sigAt.clone().addScaledVector(s.up, -0.189).addScaledVector(s.toCam, -0.136), { color: '#FFE38A', width: 0.141, duration: 0.729, intensity: 0.507, attack: 0.093 });
      glint(s, beam, { color: '#FFDC77', size: 0.209 });
    });
    s.fx.light(sigAt, { color: '#FFD54A', intensity: 7, duration: 0.9, attack: 0.15, distance: 4 });

    // The batarang has a dark spine between two exposed steel edges.
    const bat = miniature(s, s.p(x, 0.043, 0.243));
    bat.part(shapeGeo(toWorldPts(BAT, 0.874), 0.041, 0.007), '*#DDE5EE', [0, 0, 0]);
    bat.part(shapeGeo(toWorldPts(BAT, 0.774), 0.066, 0.009), '*#263147', [0, -0.003, 0]);
    bat.ring('*#D8B85A', [0, 0.021, 0.041], 0.036, 0.009);
    for (const sign of [-1, 1])
      bat.rod('*#D1D8DE', [0.066 * sign, 0.035, 0.041], [0.304 * sign, 0.129, 0.038], 0.008, 0.002);
    const catchAt = s.p(x, -0.111, 0.207);
    along(s, bat.carrier, [
      s.p(x + 0.149, -0.173, 0.145), s.p(x, 0.514, -0.006), s.p(0.201, 0.453, -0.456),
      s.p(-x, 0.113, 0.068), s.p(-x, 0.796, -0.139), s.p(0.232, 0.992, -0.458),
      s.p(x, 0.731, 0.09), catchAt,
    ], { t: 0.086, dur: 0.677, ease: 'sine.inOut', trail: { color: '#FFD64D', width: 0.029, length: 14, intensity: 1.232 } });
    bat.show(0.021, 0.934, 0.133);
    s.tl.to(bat.pivot.rotation, { z: (s.ctx.sm.rig.calm ? 0 : TAU * 2) + 0.402, duration: 0.679, ease: 'sine.inOut' }, 0.087);
    s.tl.fromTo(bat.pivot.rotation, { x: 1.186 }, { x: -0.349, duration: 0.414, repeat: 1, yoyo: true, ease: 'power2.out' }, 0.036);
    s.at(0.16, () => s.fx.sfx('card_whoosh', { volume: 0.38, rate: 1.3 }));
    const fist = miniature(s, catchAt.clone().addScaledVector(s.up, -0.102).addScaledVector(s.toCam, -0.104));
    const arm = makeHand(s, fist.pivot, '*#364052', '#171924');
    arm.root.scale.setScalar(1.264);
    arm.root.rotation.set(0.132, -0.352, 0.412);
    fist.rod('*#222637', [0, -0.482, 0], [0, -0.186, 0], 0.126, 0.115, arm.root);
    for (let i = 0; i < 3; i++)
      fist.rod('*#637084', [0.089, -0.23 - 0.084 * i, 0], [0.245, -0.326 - 0.092 * i, 0], 0.048, 0.002, arm.root);
    fist.show(0.584, 0.961, 0.146);
    const clench = { p: 0 };
    s.tl.to(clench, { p: 1, duration: 0.115, ease: 'power3.in', onUpdate: () => {
      arm.pose(0.059 + clench.p * 0.777, 0.158 - 0.136 * clench.p, 0.832 * clench.p);
    } }, 0.663);
    s.at(0.772, () => glint(s, catchAt, { color: '#FFDD85', size: 0.297 }));
    s.at(0.451, () => s.fx.sfx('mythic_wings', { volume: 0.3, rate: 1.6 }));
    // A staggered flock with folding wrists. The wings pass behind the glass
    // on the upstroke and emerge on opposite sides of the searchlight.
    const pinion = shapeGeo([[0, 0], [0.043, 0.097], [0.169, 0.149], [0.126, 0.041], [0.124, -0.011], [0.07, 0.021], [0.053, -0.053], [0.009, -0.081]], 0.011);
    for (let i = 0; i < 9; i++) {
      const side = i % 2 ? 1 : -1;
      const t = 0.369 + i * 0.033;
      const from = s.p(0.201 * side, 0.218 + 0.141 * (i % 3), -0.458);
      const flier = miniature(s, from);
      flier.ball('#191524', [0, 0.007, 0], [0.036, 0.073, 0.047]);
      for (const sign of [-1, 1]) {
        flier.rod('#17141F', [sign * 0.017, 0.052, 0], [sign * 0.031, 0.119, 0], 0.022, 0.001);
        const elbow = new THREE.Group();
        elbow.scale.x = sign;
        flier.pivot.add(elbow);
        flier.part(pinion, '#242034', [0.09, 0.038, 0], elbow);
        s.tl.fromTo(elbow.rotation, { y: sign * -0.771, z: sign * 0.42 }, { y: sign * 0.838, z: -sign * 0.996, duration: 0.069 + i * 0.004, yoyo: true, repeat: 4, ease: 'sine.inOut' }, t);
      }
      flier.pivot.rotation.z = side * (-0.483 + 0.082 * i);
      popIn(s, flier.pivot, t, 0.091, 0.657 + i * 0.093);
      along(s, flier.carrier, [from, s.p(side * 0.726, 0.421 + i * 0.068, -0.153), s.p(side * (0.945 + 0.151 * (i % 4)), 0.619 + 0.143 * (i % 5), 0.159), s.p(side * (1.824 - 0.129 * i), 1.264 + 0.236 * (i % 4), 0.47)], { t, dur: 0.444, ease: 'power1.out' });
      s.drop(flier.carrier, t + 0.335, 0.147);
    }
  },

  // Kinetic release: a violet vibranium lattice drinks in energy behind him and dumps it in one purple shockwave — then «Wakanda forever», arms crossed.
  'black-panther': (s) => {
    const violet = '#9B6BFF';
    emblem(
      s,
      (c, w, h) => {
        const r = w * 0.065;
        glow(c, violet, 8, () => {
          for (let row = -6; row <= 6; row++) {
            for (let col = -5; col <= 5; col++) {
              const x = w / 2 + col * r * 1.5;
              const y = h / 2 + (row + (col & 1 ? 0.5 : 0)) * r * Math.sqrt(3);
              poly(c, ngonPts(x, y, r * 0.92, 6, 0), { stroke: '#C9B2FF', lineWidth: 2.5 });
            }
          }
        });
        c.globalCompositeOperation = 'destination-in';
        radial(c, w / 2, h / 2, w * 0.5, [
          [0, 'rgba(0,0,0,1)'],
          [0.55, 'rgba(0,0,0,0.85)'],
          [1, 'rgba(0,0,0,0)'],
        ]);
        c.globalCompositeOperation = 'source-over';
      },
      { t: 0, w: 2.1, where: 'behind', blend: 'add', color: violet, hold: 0.2, drift: 1.1, pop: 0.16, ease: 'power2.out' },
    );
    burst(s, {
      count: 26,
      at: s.center,
      ring: { radius: [0.95, 1.25], axis: 'z' },
      velocity: { radial: [-3, -2.2] },
      life: [0.22, 0.3],
      size: [0.018, 0.03],
      color: [violet, '#E6DBFF'],
      shape: 'spark',
      stretch: 0.06,
      drag: 0.4,
      intensity: [2, 3],
    });
    s.fx.sfx('mythic_charge', { volume: 0.32, rate: 1.5 });
    s.at(0.24, () => {
      s.fx.shockwave(s.p(0, 0, -0.15), { color: violet, radius: 2.3, duration: 0.45, facing: 'camera', intensity: 3, thickness: 0.06 });
      s.fx.shock(s.center, { strength: 0.022, duration: 0.4, radius: 0.5 });
      sparks(s, s.center, { count: 26, color: [violet, '#FFFFFF'], speed: [3, 7], gravity: 1 });
      s.fx.light(s.p(0, -0.44, -0.4), { color: violet, intensity: 8, duration: 0.34, distance: 3 });
      s.fx.shake(0.2);
      s.fx.sfx('mythic_punch', { volume: 0.35, rate: 1.25 });
    });

    // The purple charge runs down the gauntlets. Retract the claws before
    // either arm crosses the other, leaving the face and callout unobstructed.
    for (const d of [-1, 1]) {
      const m = miniature(s, s.p(d * s.fit(1.039, 0.914), -0.309, 0.16));
      m.carrier.scale.setScalar(s.fit(1.28, 1.159));
      const arm = makeHand(s, m.pivot, '#1F1E34');
      const g = arm.root;
      g.rotation.set(0.074, d * 2.826, d * -0.214, 'ZXY');
      g.scale.x = d;
      const silver = '*#C5CCDF';
      const purple = '+#935CFC';
      m.rod('#12101F', [0, -0.717, 0], [0, -0.146, 0], 0.136, 0.097, g);
      for (let j = 0; j < 5; j++) {
        const y = -0.194 - 0.112 * j;
        const r = 0.098 + j * 0.007;
        m.rod(j % 2 ? '#37344C' : '#212336', [0, y - 0.067, 0], [0, y + 0.047, 0], r + 0.016, r, g);
        for (const sign of [-1, 1]) {
          const wire = m.rod(j < 2 ? silver : purple, [sign * r, y + 0.052, -0.059], [0, y - 0.047, -r - 0.021], 0.009, 0.014, g);
          wire.scale.y = 0.001;
          s.tl.to(wire.scale, { y: 1, duration: 0.074 }, 0.139 + j * 0.038);
        }
      }
      for (const [j, f] of arm.fingers.entries()) {
        const x = f.base.position.x;
        m.rod(silver, [x * 0.512, -0.098, -0.057], [x, 0.089, -0.044], 0.008, 0.016, g);
        m.ball(purple, [0, 0, -0.039], [0.017, 0.026, 0.012], f.base);
        const claw = new THREE.Group();
        f.end.add(claw);
        m.rod(silver, [0, 0.004, -0.014], [0, 0.08, 0.001], 0.031, 0.018, claw);
        m.rod(silver, [0, 0.08, 0.001], [0, 0.143, 0.036], 0.019, 0.001, claw);
        s.tl.to(claw.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.079 }, 0.151 + j * 0.013);
      }
      const close = { u: 0.036 };
      arm.pose(close.u, 0.208);
      s.tl.to(close, { u: 0.99, duration: 0.174, ease: 'power2.in', onUpdate: () => arm.pose(close.u, (1 - close.u) * 0.208, close.u) }, 0.198);
      m.show(0.021, 0.816, 0.159);
      const target = s.p(-d * 0.213, -0.614 + d * 0.019, 0.401 + d * 0.187);
      s.tl.to(m.carrier.position, { x: target.x, y: target.y, z: target.z, duration: 0.212, ease: 'power2.inOut' }, 0.287);
      s.tl.to(g.rotation, { z: 0.948 * d, x: -0.128, y: d * 3.437, duration: 0.29, ease: 'back.out(1.331)' }, 0.234);
      s.tl.to(m.pivot.position, { y: 0.075, duration: 0.185, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.485);
    }
    s.at(0.495, () => {
      const cross = s.p(0, -0.75, 0.663);
      glint(s, cross, { color: '#A989F4', size: 0.344 });
      sparks(s, cross, { count: 10, speed: [1, 2.36], color: [violet, '#E2D9FF'] });
    });
    word(s, 'WAKANDA FOREVER', { t: 0.5, w: 1.86, at: s.p(0, 1.28, 0.08), fill: '#EDE4FF', stroke: '#2A1650', aspect: 0.2, hold: 0.4 });
  },

  // Whip crack: a silver lash snakes over the slab and snaps at its side, and the stolen diamond flips back into her hand.
  catwoman: (s) => {
    const tip = s.fx.add(new THREE.Group());
    const crackAt = s.p(1.25, 0.12, 0.12);
    along(s, tip, [s.p(-0.75, -0.6, 0.25), s.p(-1.1, 0.35, 0.05), s.p(-0.2, 1.0, -0.3), s.p(0.75, 0.8, -0.1), crackAt], {
      t: 0,
      dur: 0.24,
      ease: 'power2.in',
      trail: { color: '#D8D8E0', width: 0.02, length: 22, intensity: 1.1 },
    });
    s.drop(tip, 0.6, 0.05);
    s.at(0.24, () => {
      sparks(s, crackAt, { count: 14, color: ['#FFFFFF', '#CFCFD6'], speed: [2.5, 5], gravity: 3 });
      s.fx.shockwave(crackAt, { color: '#EDEDF2', radius: 0.42, duration: 0.2, facing: 'camera', intensity: 2.5, thickness: 0.12 });
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 2.2 });
    });
    const gem = prop(s, new THREE.OctahedronGeometry(0.085, 0), solidMat(s, '#EAF4FF', { metal: 0.3, rough: 0.04, emissive: '#8FB8FF', emissiveIntensity: 0.5 }));
    gem.scale.set(1, 1.35, 1);
    fly(s, gem, {
      from: crackAt,
      to: s.p(-0.82, -0.5, 0.18),
      t: 0.26,
      dur: 0.34,
      arc: 0.95,
      ease: 'power1.inOut',
      spin: [0, 14, 0],
      trail: { color: '#BFD9FF', width: 0.02, length: 10, intensity: 1 },
      onArrive: () => {
        glint(s, gem.position, { color: '#DDEBFF', size: 0.32 });
        motes(s, gem.position, { color: ['#FFFFFF', '#BFD9FF'], count: 10, spread: 0.12, shape: 'star' });
        s.fx.sfx('mythic_coin', { volume: 0.2, rate: 1.8 });
      },
    });
    s.drop(gem, 0.88, 0.15);
  },

  // Radar sense: a double heartbeat, red sonar rings pulse out from him and his outline burns like the «world on fire».
  daredevil: (s) => {
    for (let i = 0; i < 3; i++) {
      s.at(i * 0.15, () => s.fx.shockwave(s.p(0, 0.1, -0.3), { color: '#E0301E', radius: 2.4, duration: 0.55, facing: 'camera', intensity: 2.2, thickness: 0.035 }));
    }
    s.fx.sfx('stat_tick', { volume: 0.5, rate: 0.5 });
    s.at(0.15, () => s.fx.sfx('stat_tick', { volume: 0.42, rate: 0.55 }));
    const g = s.fx.ghost(s.ctx.slab, { color: '#FF3A22', opacity: 0.85, intensity: 2, portrait: 0, duration: 0.55 });
    const sc = g.object.scale;
    s.tl.to(sc, { x: sc.x * 1.14, y: sc.y * 1.14, z: sc.z * 1.14, duration: 0.5, ease: 'power2.out' }, 0);
    s.tl.to(g.opacity, { value: 0, duration: 0.45, ease: 'power1.in' }, 0.08);
    embers(s, s.p(0, -0.3, 0), { color: ['#FF3A22', '#9E1B1B', '#FF8A5A'], count: 22, spread: 0.7, rise: [0.3, 1.1] });
    s.fx.light(s.p(0, 0, 0.5), { color: '#FF2A1A', intensity: 6, duration: 0.5, attack: 0.05, distance: 4 });
  },

  // The compass that doesn't point north: it pops up beside him, the needle spins wildly, then swings round to what he wants most — himself.
  'jack-sparrow': (s) => {
    const F = frame(s);
    const C = s.fx.add(new THREE.Group(), F);
    C.position.set(0.95, -0.5, 0.12);
    C.rotation.set(-0.35, -0.3, 0);
    prop(s, new THREE.CylinderGeometry(0.2, 0.2, 0.045, 32), solidMat(s, '#B08A3E', { metal: 0.9, rough: 0.35 }), [0, 0, -0.02], C).rotation.x = Math.PI / 2;
    const face = canvasTex(s, (c, w) => {
      const cx = w / 2;
      const cy = w / 2;
      const R = w * 0.48;
      radial(c, cx, cy, R, [
        [0, '#F3E7C8'],
        [0.85, '#E2D0A6'],
        [1, '#B89A62'],
      ]);
      c.strokeStyle = '#5D4037';
      c.lineWidth = 4;
      c.beginPath();
      c.arc(cx, cy, R * 0.92, 0, TAU);
      c.stroke();
      for (let i = 0; i < 32; i++) {
        const a = (i / 32) * TAU;
        const r0 = R * (i % 4 ? 0.84 : 0.78);
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        c.lineTo(cx + Math.cos(a) * R * 0.9, cy + Math.sin(a) * R * 0.9);
        c.lineWidth = i % 4 ? 1.5 : 3;
        c.stroke();
      }
      poly(c, starPts(cx, cy, R * 0.55, R * 0.11, 4), { fill: '#6D4C41' });
      poly(c, starPts(cx, cy, R * 0.36, R * 0.07, 4, -Math.PI / 4), { fill: '#A1887F' });
      for (const [l, a] of [
        ['N', -Math.PI / 2],
        ['E', 0],
        ['S', Math.PI / 2],
        ['W', Math.PI],
      ] as const) {
        text(c, l, { x: cx + Math.cos(a) * R * 0.68, y: cy + Math.sin(a) * R * 0.68, size: R * 0.16, font: 'serif', weight: 700, fill: '#3E2723' });
      }
    });
    prop(s, new THREE.CircleGeometry(0.17, 32), spriteMat(s, face, { blend: 'alpha' }), [0, 0, 0.004], C);
    const needle = s.fx.add(new THREE.Group(), C);
    needle.position.z = 0.012;
    prop(s, shapeGeo([[0, 0.14], [0.026, 0], [-0.026, 0]], 0.006), solidMat(s, '#C62828', { metal: 0.4, rough: 0.4 }), [0, 0.07, 0], needle);
    prop(s, shapeGeo([[0, -0.14], [0.026, 0], [-0.026, 0]], 0.006), solidMat(s, '#1E1A17', { metal: 0.4, rough: 0.4 }), [0, -0.07, 0], needle);
    popIn(s, C, 0, 0.16);
    s.tl.to(needle.rotation, { z: 11, duration: 0.3, ease: 'power1.in' }, 0.08);
    s.tl.to(needle.rotation, { z: 5.9, duration: 0.18, ease: 'power2.out' }, 0.38);
    s.tl.to(needle.rotation, { z: TAU + 1.2, duration: 0.34, ease: 'elastic.out(1, 0.35)' }, 0.56);
    s.at(0.08, () => s.fx.sfx('ui_reroll', { volume: 0.35, rate: 1.4 }));
    s.at(0.64, () => {
      s.fx.sfx('ui_click', { volume: 0.4, rate: 0.9 });
      glint(s, worldOf(C, 0.12, 0.12, 0.03), { color: '#FFE7A0', size: 0.26 });
    });
    s.drop(F, 1.0, 0.2);
  },

  // Hellblazer: the snap of a lighter, and a ritual sigil burns itself into the pedestal in orange fire.
  'john-constantine': (s) => {
    const F = frame(s);
    const lighter = new THREE.Group();
    lighter.position.set(s.fit(0.91, 0.807), -0.36, 0.16);
    lighter.rotation.y = s.fit(-0.29, -0.49);
    F.add(lighter);
    const m = parts(s, lighter);
    // The hinge pin runs through five knuckles. Only the cap swings out.
    m.cut('*#E6AB54', [0, -0.041, 0], [[-0.155, 0.15], [0.155, 0.15], [0.155, -0.13],
      [0.139, -0.15], [-0.139, -0.15], [-0.155, -0.13]], 0.114);
    m.box('#78411D', [0, -0.051, 0.062], [0.265, 0.24, 0.004]);
    m.box('*#EDBE65', [0, -0.051, 0.066], [0.247, 0.224, 0.004]);
    m.ring('#5E311B', [0, -0.04, 0.071], 0.078, 0.007);
    m.box('#461F0D', [0, -0.049, 0.073], [0.024, 0.193, 0.004]);
    m.box('#461F0D', [0, -0.012, 0.073], [0.112, 0.021, 0.004]);
    const lid = new THREE.Group();
    lighter.add(lid);
    lid.position.set(0.16, 0.111, 0);
    for (let i = 0; i < 5; i++) m.rod(i % 2 ? '*#995F27' : '*#FFE5A6', [0.16, 0.111, -0.06 + i * 0.024],
      [0.16, 0.111, -0.039 + i * 0.024], 0.015);
    m.cut('*#ECBB6E', [-0.16, 0.096, 0], [[-0.155, -0.094], [0.155, -0.094], [0.155, 0.071],
      [0.132, 0.094], [-0.132, 0.094], [-0.155, 0.071]], 0.114, lid);
    m.box('#522A16', [-0.16, 0, 0], [0.295, 0.005, 0.105], lid);
    m.box('*#FFDE90', [-0.16, 0.026, 0.058], [0.308, 0.009, 0.012], lid);
    const wheel = new THREE.Group();
    lighter.add(wheel);
    wheel.position.set(-0.085, 0.194, 0);
    m.rod('*#64574E', [0, 0, -0.034], [0, 0, 0.034], 0.051, 0.051, wheel);
    for (let i = 0; i < 5; i++) m.box('*#C3A78A', [0, 0, 0], [0.112, 0.009, 0.075], wheel).rotation.z = i * Math.PI / 5;
    m.box('*#C6B297', [-0.085, 0.164, 0.042], [0.079, 0.11, 0.012]);
    m.ball('#422E1D', [-0.085, 0.194, 0.047], [0.015, 0.015, 0.007]);
    m.box('*#E4DDCA', [0.031, 0.181, 0], [0.128, 0.142, 0.09]);
    for (let i = 0; i < 8; i++) m.ball('#39221C', [0.031 + ((i % 3) - 1 + (i >= 6 ? 0.5 : 0)) * 0.042,
      0.14 + Math.floor(i / 3) * 0.045, 0.045], [0.014, 0.014, 0.004]);
    m.rod('#402A1F', [0.028, 0.23, 0], [0.028, 0.261, 0], 0.013);
    popIn(s, lighter, 0, 0.105, 1, 'power2.out');
    s.tl.to(lid.rotation, { z: -2.49, duration: 0.105, ease: 'back.out(1.05)' }, 0.03);
    s.tl.to(wheel.rotation, { z: 2.75, duration: 0.066, ease: 'power1.in' }, 0.084);
    const flame = new THREE.Group();
    lighter.add(flame);
    flame.position.set(0.028, 0.255, 0);
    const wick = new THREE.Vector3();
    // An amber envelope and a shorter blue foot share the wick as their pivot.
    const outer = new THREE.LatheGeometry([[0, 0], [0.048, 0.034], [0.056, 0.089],
      [0.041, 0.16], [0.015, 0.245], [0, 0.31]].map(([x, y]) => new THREE.Vector2(x, y)), 14);
    m.part(outer, '+#FF7F18', [0, 0, 0], flame);
    m.ball('+#FFEC92', [0, 0.085, 0.032], [0.032, 0.088, 0.029], flame);
    m.ball('+#83BAF5', [0, 0.026, 0.046], [0.027, 0.031, 0.009], flame);
    popIn(s, flame, 0.15, 0.082);
    const wave = { t: 0 };
    s.tl.to(wave, { t: 1, duration: 0.51, ease: 'none', onUpdate: () => {
      flame.rotation.z = Math.sin(wave.t * 25) * 0.14 + Math.cos(wave.t * 13) * 0.07;
      flame.scale.y = 0.93 + 0.1 * Math.sin(wave.t * 22);
    } }, 0.233);
    s.at(0.15, () => {
      wick.copy(worldOf(flame));
      sparks(s, wick, { count: 8, color: ['#FFE2A0', '#FF9A3A'], speed: [1, 2.4], gravity: 2 });
      s.fx.stream({
        count: 1, rate: 21, duration: 0.39, at: wick, spread: 0.01,
        velocity: { dir: [0, 1, 0], cone: 0.24, speed: [0.62, 1.05] },
        life: [0.21, 0.35], size: [0.025, 0.051], endScale: 0.2, color: ['#FFF0C0', '#FF9A3A'],
        gravity: -1.5, drag: 1, shape: 'ember', hot: 0.8, intensity: [1.4, 2],
      });
      s.fx.light(wick, { color: '#FF9A3A', intensity: 1.46, duration: 0.64, attack: 0.044, distance: 2.5 });
    });
    s.tl.to(flame.scale, { x: 0, y: 0, z: 0, duration: 0.051, ease: 'power2.in' }, 0.75);
    s.tl.to(lid.rotation, { z: 0, duration: 0.086, ease: 'power1.in' }, 0.727);
    s.at(0.813, () => s.fx.sfx('ui_click', { volume: 0.36, rate: 0.85 }));
    s.drop(F, 0.836, 0.156);
    // the sigil's linework; stroke widths grow by `extra` px (the scorch underlay is drawn wider)
    const sigil = (c: CanvasRenderingContext2D, w: number, h: number, extra: number): void => {
      const cx = w / 2;
      const cy = h / 2;
      const R = w * 0.46;
      c.lineWidth = 5 + extra;
      c.beginPath();
      c.arc(cx, cy, R, 0, TAU);
      c.stroke();
      c.lineWidth = 2.5 + extra;
      c.beginPath();
      c.arc(cx, cy, R * 0.86, 0, TAU);
      c.stroke();
      c.beginPath();
      c.arc(cx, cy, R * 0.28, 0, TAU);
      c.stroke();
      // heptagram {7/3}
      c.lineWidth = 3 + extra;
      c.beginPath();
      for (let i = 0; i <= 7; i++) {
        const a = -Math.PI / 2 + (((i * 3) % 7) * TAU) / 7;
        const x = cx + Math.cos(a) * R * 0.82;
        const y = cy + Math.sin(a) * R * 0.82;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
      // rune marks between the rings
      c.lineWidth = 2.5 + extra;
      for (let i = 0; i < 21; i++) {
        const a = (i / 21) * TAU;
        c.save();
        c.translate(cx + Math.cos(a) * R * 0.93, cy + Math.sin(a) * R * 0.93);
        c.rotate(a + Math.PI / 2);
        c.beginPath();
        c.moveTo(0, -9);
        c.lineTo(0, 9);
        const k = i % 3;
        if (k === 0) {
          c.moveTo(0, -9);
          c.lineTo(7, -2);
        } else if (k === 1) {
          c.moveTo(-6, -3);
          c.lineTo(6, 3);
        } else {
          c.moveTo(0, 0);
          c.lineTo(-7, 7);
        }
        c.stroke();
        c.restore();
      }
    };
    const sigAt = s.disc.clone().setY(s.disc.y + 0.012);
    // burnt-in scorch under the fire lines: gives them contrast on the bright travertine
    const scorch = sprite(s, {
      draw: (c, w, h) => {
        c.strokeStyle = 'rgba(40,10,0,0.62)';
        sigil(c, w, h, 5);
      },
      w: 2.0,
      px: 512,
      at: sigAt,
      floor: true,
      blend: 'alpha',
      opacity: 0,
    });
    const sig = sprite(s, {
      draw: (c, w, h) =>
        glow(c, '#FF6A1A', 12, () => {
          c.strokeStyle = '#FFD6A0';
          sigil(c, w, h, 0);
        }),
      w: 2.0,
      px: 512,
      at: sigAt.clone().setY(s.disc.y + 0.014),
      floor: true,
      blend: 'add',
      color: '#FFB060',
      opacity: 0,
      renderOrder: 31,
    });
    for (const l of [scorch, sig]) {
      s.tl.to(l.mat, { opacity: 1, duration: 0.18 }, 0.155);
      s.tl.fromTo(l.obj.scale, { x: 0.55, y: 0.55, z: 0.55 }, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'power3.out', immediateRender: true }, 0.1);
      s.tl.to(l.mesh.rotation, { z: 0.7, duration: 1.0, ease: 'none' }, 0.1);
    }
    s.at(0.174, () => {
      s.fx.sfx('vfx_flame', { volume: 0.25, rate: 1.25 });
      burst(s, {
        count: 26,
        at: s.disc.clone().setY(s.disc.y + 0.04),
        ring: { radius: [0.84, 0.94] },
        velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.4, 1.2] },
        life: [0.5, 0.9],
        size: [0.02, 0.04],
        color: ['#FFD08A', '#FF7A2A', s.c.secondary],
        gravity: -0.5,
        drag: 1,
        shape: 'ember',
        hot: 0.6,
        intensity: [1.8, 2.8],
      });
      s.fx.light(s.disc.clone().setY(s.disc.y + 0.4), { color: '#FF7A2A', intensity: 1.8, duration: 0.7, attack: 0.15, distance: 3 });
    });
    s.drop(scorch.obj, 0.92, 0.3);
    s.drop(sig.obj, 0.92, 0.3);
  },

  // «With a pencil»: a pencil spins in and spikes the pedestal beside him, then a gold Continental coin is flipped and rings on the stone.
  'john-wick': (s) => {
    const F = frame(s);
    const pencil = s.fx.add(new THREE.Group(), F);
    prop(s, new THREE.CylinderGeometry(0.022, 0.022, 0.34, 6), solidMat(s, '#F2C230', { metal: 0.05, rough: 0.55 }), undefined, pencil);
    prop(s, new THREE.CylinderGeometry(0.023, 0.023, 0.03, 12), solidMat(s, '#BFC4C9', { metal: 0.9, rough: 0.3 }), [0, 0.185, 0], pencil);
    prop(s, new THREE.CylinderGeometry(0.021, 0.021, 0.035, 12), solidMat(s, '#E58A9A', { metal: 0, rough: 0.8 }), [0, 0.217, 0], pencil);
    prop(s, new THREE.ConeGeometry(0.022, 0.07, 6), solidMat(s, '#E3C08A', { metal: 0, rough: 0.8 }), [0, -0.205, 0], pencil).rotation.x = Math.PI;
    prop(s, new THREE.ConeGeometry(0.008, 0.026, 6), solidMat(s, '#2A2A2A', { metal: 0.5, rough: 0.4 }), [0, -0.235, 0], pencil).rotation.x = Math.PI;
    const th = 0.112;
    const k = s.fit(3.094, 2.682);
    pencil.scale.setScalar(k);
    const detail = parts(s, pencil);
    detail.box('#915929', [-0.015, 0, 0.015], [0.002, 0.336, 0.002]);
    for (const y of [0.174, 0.183, 0.193]) detail.ring('*#78695B', [0, y, 0], 0.023, 0.002).rotation.x = Math.PI / 2;
    const spin = s.ctx.sm.rig.calm ? 1.916 : 28.27;
    const L = k * 0.248;
    const dur = 0.3;
    const hit = local(F, floorAt(s, 0.923, 0.117, 0.007));
    pencil.rotation.z = th + spin * dur;
    fly(s, pencil, {
      from: [s.fit(-1.741, -0.812), 0.632, -0.204],
      to: [hit[0] - L * Math.sin(th), hit[1] + L * Math.cos(th), hit[2]],
      t: 0,
      dur,
      arc: 0.15,
      ease: 'power1.in',
      spin: [0, 0, -spin],
      onArrive: () => {
        const tip = worldOf(pencil, 0, -0.248, 0);
        shards(s, tip, { color: ['#E3C08A', '#9C7A4A'], count: 8, speed: [0.8, 2], size: [0.015, 0.03] });
        sparks(s, tip, { count: 6, speed: [1, 2.5] });
        s.fx.sfx('card_place', { volume: 0.4, rate: 1.7 });
        s.fx.shake(0.06);
      },
    });
    const vibration = { t: 0 };
    s.tl.to(vibration, { t: 0.394, duration: 0.394, ease: 'none', onUpdate: () => {
      const z = th + 0.159 * Math.sin(72 * vibration.t) * Math.exp(-10.4 * vibration.t);
      pencil.rotation.z = z;
      pencil.position.set(hit[0] - L * Math.sin(z), hit[1] + L * Math.cos(z), hit[2]);
    } }, dur);

    // beat 2 — the Continental coin
    const coin = prop(s, new THREE.CylinderGeometry(0.1, 0.1, 0.014, 28), solidMat(s, '#D9B24C', { metal: 0.6, rough: 0.25, emissive: '#B8861C', emissiveIntensity: 0.8 }), undefined, F);
    const mint = parts(s, coin);
    const metal = '*#F2C465';
    const amber = '*#8A4F24';
    for (const d of [-1, 1]) {
      mint.ring(metal, [0, 0.0075 * d, 0], 0.093, 0.006).rotation.x = Math.PI / 2;
      mint.ring(amber, [0, 0.0075 * d, 0], 0.064, 0.003).rotation.x = Math.PI / 2;
      const engraving = mint.print((c, w, h) => {
        c.fillStyle = '#CD9436';
        c.beginPath();
        c.arc(w / 2, h / 2, w * 0.47, 0, TAU);
        c.fill();
        c.translate(w / 2, h / 2);
        const motto = d === 1 ? 'ENS CAUSA SUI  ·  ' : 'EX UNITAE VIRES  ·  ';
        for (const ch of motto.repeat(2)) {
          text(c, ch, { x: 0, y: -h * 0.399, size: w * 0.096, font: 'display', weight: 900, fill: '#482319' });
          c.rotate(Math.PI / motto.length);
        }
        c.strokeStyle = '#663916';
        c.lineWidth = 3;
        c.beginPath();
        c.arc(0, 0, w * 0.336, 0, TAU);
        c.stroke();
        if (d === 1) {
          poly(c, starPts(0, 0, w * 0.287, w * 0.215, 15), { fill: '#7D441B' });
          poly(c, [[-51, -34], [-31, -27], [0, -36], [31, -27], [51, -34], [39, 3], [14, 43], [0, 52], [-14, 43], [-39, 3]], { fill: '#FFE278' });
          for (const side of [-1, 1]) poly(c, [[side * 32, -14], [side * 11, -9], [side * 7, 14]], { fill: '#44281C' });
          poly(c, [[-12, 16], [12, 16], [0, 31]], { fill: '#593317' });
        } else {
          c.lineWidth = 9;
          c.beginPath();
          c.moveTo(0, 54); c.lineTo(0, -52);
          c.moveTo(-52, -19); c.lineTo(52, -19);
          c.moveTo(-39, -19); c.lineTo(-53, 12); c.lineTo(-25, 12); c.closePath();
          c.moveTo(39, -19); c.lineTo(25, 12); c.lineTo(53, 12); c.closePath();
          c.stroke();
        }
      }, [0, 0.009 * d, 0], 0.187, 0.187);
      engraving.rotation.x = -d * Math.PI / 2;
    }
    coin.scale.setScalar(s.fit(2.669, 2.134));
    const rest = F.quaternion.clone().invert();
    const turns = s.ctx.sm.rig.calm ? 0 : TAU;
    coin.quaternion.copy(rest);
    const flip = { t: 0 };
    s.tl.to(flip, { t: 1, duration: 0.46, ease: 'none', onUpdate: () => {
      const f = flip.t;
      const angle = turns * (2 * f - 1) + 1.39 * Math.sin(f * Math.PI);
      coin.quaternion.copy(rest);
      coin.rotateX(angle);
      coin.rotateY(0.379 * Math.sin(f * TAU));
    } }, 0.4);
    const spot = local(F, floorAt(s, -0.824, 0.357, 0.032));
    fly(s, coin, {
      from: spot,
      to: spot,
      t: 0.4,
      dur: 0.46,
      arc: 1.065,
      ease: 'none',

      onArrive: () => {
        glint(s, worldOf(coin), { color: '#FFE7A0', size: 0.3 });
        s.fx.sfx('mythic_coin', { volume: 0.35, rate: 1.05 });
      },
    });
    s.tl.to(coin.position, { y: spot[1] + 0.083, duration: 0.067, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.86);
    s.drop(F, 1.003, 0.157);
  },

  // Phase shift: three green intangible echoes drift back through the stone and the air ripples — then he levitates his beloved Chocos cookie and it vanishes in a crunch.
  'martian-manhunter': (s) => {
    const green = '#43D97B';
    const offs: Tuple[] = [
      [-s.fit(0.967, 0.689), 0.14, -0.55],
      [s.fit(0.967, 0.689), -0.13, -0.55],
      [0, 0.1, -0.85],
    ];
    offs.forEach(([x, y, z], i) => {
      const t = i * 0.07;
      const g = s.fx.ghost(s.ctx.slab, { color: green, opacity: 0, intensity: 1.5, portrait: 0.63, duration: 0.62 });
      const p = g.object.position;
      const to = p.clone().addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z);
      s.tl.set(g.opacity, { value: 0.66 }, t);
      s.tl.to(p, { x: to.x, y: to.y, z: to.z, duration: 0.42, ease: 'power2.out' }, t);
      s.tl.to(g.opacity, { value: 0, duration: 0.3, ease: 'power1.in' }, t + 0.2);
    });
    s.fx.shock(s.center, { strength: 0.016, duration: 0.5, radius: 0.5 });
    s.fx.light(s.p(0, 0, 0.4), { color: green, intensity: 6, duration: 0.5, distance: 4 });
    s.fx.sfx('mythic_portal', { volume: 0.25, rate: 1.4 });
    motes(s, s.center, { color: [green, '#BFF5D2'], count: 18, spread: [0.6, 0.9, 0.2], speed: [0.1, 0.4] });

    // The top biscuit unscrews over his palm. Each bite changes all
    // three silhouettes, preserving the cream stripe at the broken edge.
    const m = miniature(s, s.p(-s.fit(0.984, 0.806), -0.721, 0.259));
    const arm = makeHand(s, m.pivot, '#348F4F', '#72BE73');
    arm.root.rotation.set(0.919, -0.368, 0.966);
    arm.root.scale.setScalar(1.239);
    m.rod('#1665A7', [0.127, -0.164, -0.117], [0.35, -0.346, -0.256], 0.17, 0.217);
    m.rod('*#B7253C', [0.09, -0.136, -0.081], [0.155, -0.19, -0.132], 0.179, 0.183);
    const pose = { grip: 0.958 };
    const reach = () => arm.pose([pose.grip, pose.grip + 0.02, pose.grip + 0.109, pose.grip + 0.188], 0.135, pose.grip);
    reach();
    m.show(0.069, 0.84, 0.184);
    s.tl.to(pose, { grip: 0.021, duration: 0.22, ease: 'power2.out', onUpdate: reach }, 0.151);
    s.tl.to(pose, { grip: 0.71, duration: 0.137, ease: 'power2.in', onUpdate: reach }, 0.696);
    const ck = new THREE.Group();
    m.pivot.add(ck);
    ck.position.set(-0.02, 0.202, 0.001);
    const radius = s.fit(0.355, 0.302);
    const scallop = (i: number, bite: number) => {
      const a = i * TAU / 120;
      return radius * (1 + 0.022 * Math.cos(30 * a) - (bite === 2 ? 0.779 : bite * 0.339) * Math.max(0, Math.cos(a - 0.47)) ** 4 * (0.929 + 0.071 * Math.cos(a * 24)));
    };
    for (let layer = -1; layer <= 1; layer++) {
      const biscuit = new THREE.Group();
      ck.add(biscuit);
      const cream = layer === 0;
      biscuit.position.y = layer * 0.067;
      if (layer === 1) {
        s.tl.to(biscuit.position, { y: 0.259, duration: 0.161, ease: 'power2.out' }, 0.27);
        s.tl.to(biscuit.rotation, { y: -2.111, duration: 0.282, ease: 'power2.inOut' }, 0.273);
        s.tl.to(biscuit.position, { y: 0.067, duration: 0.1, ease: 'power1.in' }, 0.453);
      }
      for (let bite = 0; bite < 3; bite++) {
        const path = new THREE.Shape();
        for (let i = 0; i <= 120; i++) {
          const a = i * TAU / 120 + (layer === 1 ? 2.111 : 0);
          const r = scallop(i, bite) * (cream ? 0.921 : 1);
          if (!i) path.moveTo(r * Math.cos(a), r * Math.sin(a));
          else path.lineTo(r * Math.cos(a), r * Math.sin(a));
        }
        const cookie = m.part(new THREE.ExtrudeGeometry(path, { depth: 0.061, bevelEnabled: false }),
          cream ? '#FFF3D5' : '#45261F', [0, -0.031, 0], biscuit);
        cookie.rotation.x = -Math.PI / 2;
        cookie.visible = !bite;
        if (bite) s.tl.set(cookie, { visible: true }, bite === 1 ? 0.631 : 0.753);
        if (bite < 2) s.tl.set(cookie, { visible: false }, bite === 0 ? 0.631 : 0.753);
      }
      if (layer !== 1) continue;
      for (let i = 0; i < 20; i++) {
        const a = i * TAU / 20 + 2.111;
        const bump = m.ball('#89563B', [Math.cos(a) * radius * 0.834, 0.029, -Math.sin(a) * radius * 0.834], [0.027, 0.014, 0.037], biscuit);
        bump.rotation.y = a;
        if (scallop(i * 6, 2) < radius * 0.902) s.tl.set(bump, { visible: false }, scallop(i * 6, 1) < radius * 0.902 ? 0.631 : 0.753);
      }
      const stamp = m.ring('#9F6641', [0, 0.033, 0], radius * 0.579, 0.012, biscuit);
      stamp.rotation.x = Math.PI / 2;
      const mark = m.print((c, w, h) => {
        c.fillStyle = '#E5A672';
        c.font = '900 55px Georgia';
        c.textAlign = 'center';
        c.fillText('CHOCOS', w / 2, h * 0.742, w * 0.98);
      }, [0, 0.038, 0], radius * 1.047, radius * 0.329, biscuit);
      mark.rotation.order = 'YXZ';
      mark.rotation.set(-Math.PI / 2, 2.111, 0);
      s.tl.set([stamp, mark], { visible: false }, 0.753);
    }
    const field = m.ring('+#7EFFB8', [0, 0.264, 0], radius * 1.129, 0.009);
    field.rotation.x = Math.PI / 2 - 0.266;
    popIn(s, field, 0.165, 0.147);
    popIn(s, ck, 0.176, 0.187);
    s.tl.to(ck.position, { y: 0.818, duration: 0.313, ease: 'power2.out' }, 0.184);
    s.tl.to(ck.position, { x: 0.117, y: 1.011, duration: 0.202, ease: 'sine.inOut' }, 0.446);
    s.tl.fromTo(ck.rotation, { x: 0.037, z: 0.19 }, { x: 1.371, z: -0.215, duration: 0.388, ease: 'sine.inOut' }, 0.204);
    for (const [j, t] of [0.631, 0.753, 0.866].entries()) {
      s.tl.to(ck.position, { x: 0.028 - j * 0.057, y: 0.88 - j * 0.044, duration: 0.049, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
      s.at(t, () => {
        burst(s, { count: 12, at: worldOf(ck, j === 2 ? 0 : 0.122, 0.067, -0.053), spread: 0.093,
          velocity: { dir: [-0.75, 0.28, 0], cone: 1.69, speed: [0.63, 2.057] },
          life: [0.38, 0.66], size: [0.022, 0.053], color: ['#6F4227', '#301713', '#FFE7C9'],
          gravity: 6, drag: 1, shape: 'square', blend: 'alpha', spin: [-14, 14], intensity: [0.9, 1] });
      });
    }
    s.tl.to(ck.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.048, ease: 'power2.in' }, 0.82);
  },

  // Crescent darts: three silver crescents spin in out of the night and bite into the pedestal around him, each catching the moonlight.
  'moon-knight': (s) => {
    const F = frame(s);
    const geo = shapeGeo(crescent(0.09), 0.012);
    const mat = solidMat(s, '#E8ECF2', { metal: 1, rough: 0.14, emissive: '#9FB6FF', emissiveIntensity: 0.25 });
    const spots: Pt[] = [
      [-0.72, 0.34],
      [0.02, 0.64],
      [0.74, 0.3],
    ];
    const starts: Tuple[] = [
      [-1.9, 1.1, 0.15],
      [-1.9, 0.2, 0.25],
      [1.9, 1.2, 0.15],
    ];
    spots.forEach(([x, z], i) => {
      const d = prop(s, geo, mat, undefined, F);
      const dur = 0.24;
      const spin = i === 2 ? 34 : -34;
      d.rotation.z = -0.6 + i * 0.5 - spin * dur;
      fly(s, d, {
        from: starts[i]!,
        to: local(F, floorAt(s, x, z, 0.06)),
        t: i * 0.06,
        dur,
        arc: 0.06,
        ease: 'power1.in',
        spin: [0, 0, spin],
        trail: { color: '#CFDBFF', width: 0.022, length: 8, intensity: 1 },
        onArrive: () => {
          const at = worldOf(d);
          sparks(s, at, { count: 6, color: ['#FFFFFF', '#CFDBFF'], speed: [1, 2.6] });
          glint(s, at, { color: '#E6EEFF', size: 0.26 });
          if (i === 0) s.fx.sfx('mythic_coin', { volume: 0.22, rate: 2.4 });
        },
      });
    });
    s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.8 });
    s.fx.light(s.p(0, 0.6, 0.6), { color: '#C8D6FF', intensity: 5, duration: 0.7, attack: 0.1, distance: 4 });
    s.drop(F, 0.9, 0.18);
  },

  // Trick arrow: a purple-fletched arrow whips in and spikes the pedestal beside him — a beat later its head detonates in a violet starburst.
  hawkeye: (s) => {
    const F = frame(s);
    const arrow = new THREE.Group();
    F.add(arrow);
    const m = parts(s, arrow);
    // Keep the tip as pivot so neither impact wobble nor recoil lifts it off the stone.
    const hitW = floorAt(s, -0.78, 0.258, 0.014);
    const hit = local(F, hitW);
    const from: Tuple = [-1.97, 1.33, hit[2]];
    const ang = Math.atan2(hit[1] - from[1], hit[0] - from[0]);
    arrow.rotation.z = ang;
    m.rod('*#7F6DA0', [-0.955, 0, 0], [-0.096, 0, 0], 0.013);
    m.rod('#EDC3FF', [-0.966, 0, 0], [-0.897, 0, 0], 0.021);
    m.rod('*#AC78E4', [-0.18, 0, 0], [-0.072, 0, 0], 0.052);
    m.rod('*#F0E8FF', [-0.072, 0, 0], [0, 0, 0], 0.052, 0.003);
    for (const x of [-0.865, -0.663, -0.28, -0.22, -0.106])
      m.rod('+#B679EE', [x - 0.011, 0, 0], [x + 0.011, 0, 0], x > -0.18 ? 0.053 : 0.02);
    for (let i = 0; i < 4; i++) {
      const collar = new THREE.Group();
      arrow.add(collar);
      collar.rotation.x = i * Math.PI / 2 + 0.27;
      m.cut('#A063D5', [-0.79, 0.048, 0], [[0, 0], [0.229, 0], [0.144, 0.064], [-0.029, 0.074]], 0.009, collar);
      m.rod('*#D8C6EA', [-0.89, 0.085, 0], [-0.73, 0.075, 0], 0.006, 0.004, collar);
      const fin = new THREE.Group();
      collar.add(fin);
      fin.position.set(-0.141, 0.043, 0);
      m.cut('*#C597F4', [-0.07, 0, 0], [[0, 0], [-0.13, 0.025], [-0.155, 0], [-0.064, -0.013]], 0.014, fin);
      m.ball('+#BE74FF', [-0.139, 0.011, 0], [0.023, 0.014, 0.013], fin);
      s.tl.to(fin.rotation, { z: -1.26, duration: 0.081, ease: 'back.out(1.38)' }, 0.206);
    }
    fly(s, arrow, {
      from, to: hit, t: 0, dur: 0.16, ease: 'none',
      trail: { color: '#C9A2FF', width: 0.038, length: 8, intensity: 1.5 },
      onArrive: () => {
        shards(s, hitW, { color: ['#CFC7B8', '#8E877C'], count: 8, speed: [0.8, 2] });
        s.fx.shake(0.05);
      },
    });
    s.tl.to(arrow.rotation, { z: ang + 0.065, duration: 0.03, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0.16);
    s.tl.to(arrow.scale, { x: 0.7, duration: 0.108, ease: 'power3.in' }, 0.286);
    s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.9 });
    s.at(0.394, () => {
      const at = worldOf(arrow, -0.116, 0, 0);
      burst(s, {
        count: 14,
        at,
        spread: 0.05,
        velocity: { radial: [1.2, 2.6] },
        life: [0.3, 0.5],
        size: [0.05, 0.09],
        endScale: 0.3,
        color: [s.c.primary, '#D9B8FF', '#FFFFFF'],
        shape: 'star',
        drag: 2,
        spin: [-6, 6],
        intensity: [2.4, 3.4],
      });
      sparks(s, at, { count: 18, color: ['#D9B8FF', '#FFFFFF'], speed: [2.5, 5.5], gravity: 3 });
      s.fx.shockwave(at, { color: '#B07CFF', radius: 0.8, duration: 0.3, facing: 'camera', intensity: 2.6, thickness: 0.08 });
      s.fx.light(at, { color: '#B07CFF', intensity: 10, duration: 0.3, distance: 3 });
      s.fx.sfx('mythic_explosion', { volume: 0.22, rate: 1.6 });
    });
    s.drop(F, 0.415, 0.156);
  },

  // The hunter's sight: the air ripples as the cloak drops, three red laser dots crawl into a triangle on him — then the shoulder cannon fires a plasma bolt into the pedestal.
  predator: (s) => {
    s.fx.shock(s.center, { strength: 0.02, duration: 0.45, radius: 0.55 });
    s.fx.sfx('stat_tick', { volume: 0.5, rate: 0.45 });
    const F = frame(s);
    // The reticle follows actual points on the glass as the card turns.
    // Once the three spots lock, the shoulder mount pivots to the disc.
    const hitW = floorAt(s, -0.72, 0.32, 0.05);
    const socket = new THREE.Group();
    F.add(socket);
    socket.position.set(s.fit(1.096, 0.88), 0.829, -0.163);
    const m = parts(s, socket);
    const k = s.fit(1.093, 0.876);
    const steel = '*#8B949E';
    const black = '*#303A46';
    const head = new THREE.Group();
    socket.add(head);
    m.ball('*#3E454C', [0, -0.123, 0], [0.147, 0.184, 0.159]);
    m.rod(black, [0.165, -0.476, 0.041], [0, -0.131, 0], 0.118, 0.089);
    m.rod(steel, [0.063, -0.419, 0.133], [-0.047, -0.138, 0.09], 0.036);
    m.box(black, [0, 0, -0.052], [0.327, 0.323, 0.493], head);
    m.rod(steel, [0, 0, -0.205], [0, 0, 0.296], 0.228, 0.171, head);
    m.rod(black, [0, 0, 0.271], [0, 0, 0.374], 0.172, 0.141, head);
    m.ring('*#CBB589', [0, 0, 0.37], 0.124, 0.021, head);
    m.ring('+#7CFFFF', [0, 0, 0.378], 0.097, 0.01, head);
    for (let j = 0; j < 5; j++) m.ring(black, [0, 0, 0.051 * j], 0.202 - j * 0.005, 0.019, head);
    for (const d of [-1, 1]) {
      m.box('*#635950', [0.154 * d, 0.116, -0.056], [0.109, 0.131, 0.379], head);
      m.box('+#7EE85E', [0.188 * d, 0.168, -0.083], [0.044, 0.032, 0.197], head);
    }
    const sight = m.ball('+#FF2422', [0, 0.176, 0.206], [0.048, 0.042, 0.049], head);
    const zAxis = new THREE.Vector3(0, 0, 1);
    const aim = new THREE.Quaternion().setFromUnitVectors(zAxis, new THREE.Vector3(-0.931, -0.413, 0.34).normalize());
    const direction = new THREE.Vector3(...local(F, hitW)).sub(socket.position).normalize();
    const fire = new THREE.Quaternion().setFromUnitVectors(zAxis, direction);
    head.quaternion.copy(aim);
    const origin = socket.position.clone().addScaledVector(direction, 0.385 * k);
    const swivel = { f: 0 };
    popIn(s, socket, 0, 0.185, k);
    s.tl.to(swivel, { f: 1, duration: 0.116, ease: 'sine.inOut', onUpdate: () => head.quaternion.slerpQuaternions(aim, fire, swivel.f) }, 0.318);
    s.tl.to(socket.position, { x: socket.position.x + 0.087, y: 0.947, duration: 0.081, yoyo: true, repeat: 1 }, 0.441);
    const tri = [[0, 0.438], [-0.093, 0.278], [0.093, 0.278]] as const;
    const starts = [[0.35, 0.05], [-0.38, 0.62], [0.3, 0.68]] as const;
    const dotH = glowMat(s, '#FF1A1A', { intensity: 3.282 });
    const laser = glowMat(s, '#F2262B', { intensity: 2.101, opacity: 0 });
    const dotGeo = new THREE.SphereGeometry(0.026, 10, 8);
    const beam = new THREE.CylinderGeometry(0.0043, 0.0043, 1, 5);
    const spots = tri.map((target, i) => {
      const dot = prop(s, dotGeo, dotH.material, undefined, F);
      const ray = prop(s, beam, laser.material, undefined, F);
      const pos = { x: starts[i]![0] as number, y: starts[i]![1] as number };
      s.tl.to(pos, { x: target[0], y: target[1], duration: 0.201, ease: 'power2.inOut' }, 0.018 + i * 0.028);
      return { dot, ray, pos };
    });
    const yAxis = new THREE.Vector3(0, 1, 0);
    const delta = new THREE.Vector3();
    const start = new THREE.Vector3();
    const track = () => {
      F.worldToLocal(sight.getWorldPosition(start));
      for (const { dot, ray, pos } of spots) {
        F.worldToLocal(s.onSlab(pos.x, pos.y, 0.113, dot.position));
        ray.position.lerpVectors(start, dot.position, 0.5);
        ray.scale.y = delta.subVectors(dot.position, start).length();
        ray.quaternion.setFromUnitVectors(yAxis, delta.normalize());
      }
    };
    track();
    const stop = s.fx.onUpdate(track);
    s.at(0.43, stop);
    s.tl.to(laser.opacity, { value: 0.67, duration: 0.058 }, 0.181);
    s.tl.to(laser.opacity, { value: 0, duration: 0.049 }, 0.317);
    s.tl.to(dotH.opacity, { value: 0, duration: 0.08 }, 0.341);

    const boltH = glowMat(s, '#7FE8FF', { intensity: 4 });
    const bolt = prop(s, new THREE.SphereGeometry(0.073, 14, 10), boltH.material, undefined, F);
    fly(s, bolt, {
      from: origin,
      to: local(F, hitW),
      t: 0.44,
      dur: 0.12,
      ease: 'none',
      trail: { color: '#7FE8FF', width: 0.05, length: 10, intensity: 2 },
      onArrive: () => {
        sparks(s, hitW, { count: 22, color: ['#E6FBFF', '#7FE8FF'], speed: [2.5, 6], gravity: 4 });
        s.fx.shockwave(hitW, { color: '#6FE0FF', radius: 0.9, duration: 0.35, facing: 'y', intensity: 2.6 });
        s.fx.light(hitW, { color: '#6FE0FF', intensity: 14, duration: 0.35, distance: 3.5 });
        smoke(s, hitW, { color: ['#4A5A60', '#6A777C'], count: 6, size: [0.15, 0.3] });
        s.fx.shake(0.16);
      },
    });
    s.tl.set(bolt, { visible: false }, 0.57);
    s.at(0.44, () => s.fx.sfx('mythic_laser', { volume: 0.28, rate: 1.5 }));
    s.drop(F, 0.7, 0.05);
  },

  // The tail: a segmented black tail rears up behind it and strikes the pedestal like a scorpion — and its acid blood hisses into the stone.
  xenomorph: (s) => {
    const F = frame(s);
    const chitin = solidMat(s, '#2F3F4A', { metal: 0.778, rough: 0.239, emissive: '#1C3C45', emissiveIntensity: 0.824 });
    // Four folded valves react to the acid, opening from a shared seam.
    const pod = miniature(s, floorAt(s, -0.864, 0.129, 0.036));
    yawToCam(s, pod.carrier);
    pod.carrier.scale.setScalar(s.fit(1.056, 0.868));
    const skin = '*#615746';
    pod.ball('#463E38', [0, 0.245, 0], [0.281, 0.3, 0.283]);
    pod.ball('#A49658', [0, 0.481, 0], [0.169, 0.143, 0.168]);
    const seed = pod.ball('+#A1C533', [0, 0.502, 0], [0.02, 0.02, 0.02]);
    s.tl.to(seed.scale, { x: 0.129, y: 0.137, z: 0.134, duration: 0.242, ease: 'power1.in' }, 0.454);
    s.tl.to(seed.position, { y: 0.622, duration: 0.196 }, 0.474);
    pod.show(0.073, 0.969, 0.287);
    const profile = [[0.282, 0], [0.272, 0.089], [0.241, 0.217], [0.188, 0.322], [0.117, 0.378], [0, 0.402]] as const;
    const geo = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 8, -Math.PI * 0.248, Math.PI * 0.496);
    geo.translate(0, 0, -0.282);
    for (let j = 0; j < 4; j++) {
      const collar = new THREE.Group();
      collar.rotation.y = Math.PI * (j * 0.5 + 0.195);
      pod.pivot.add(collar);
      const flap = new THREE.Group();
      flap.position.set(0, 0.316, 0.282);
      collar.add(flap);
      const skinMesh = pod.part(geo, skin, [0, 0, 0], flap);
      skinMesh.material.side = THREE.DoubleSide;
      for (let i = 1; i < profile.length; i++) {
        const [r, y] = profile[i]!, [pr, py] = profile[i - 1]!;
        for (const sign of [-1, 1]) pod.rod('*#938656', [sign * pr * 0.708, py, pr * 0.708 - 0.282], [sign * r * 0.708, y, r * 0.708 - 0.282], 0.012, 0.015, flap);
      }
      pod.rod('#776843', [0, -0.011, 0.326], [0, 0.319, 0.249], 0.042, 0.031, collar);
      s.tl.to(flap.rotation, { x: 0.839 + (j % 2) * 0.306, duration: 0.271, ease: 'back.out(1.491)' }, 0.424 + j * 0.029);
    }
    const segGeo = new THREE.SphereGeometry(1, 10, 8);
    const N = 19;
    const segs: THREE.Mesh[] = [];
    const bones = parts(s, F);
    const vertebrae = Array.from({ length: N }, (_, j) => {
      const spine = new THREE.Group();
      F.add(spine);
      bones.ring('*#71939A', [0, 0, 0], 0.084, 0.017, spine).rotation.y = Math.PI / 2;
      if (j % 2 === 0) bones.rod('*#41606E', [0, -0.061, 0], [-0.052, -0.195, 0], 0.049, 0.001, spine);
      bones.ball('*#3E515B', [0, 0, 0.076], [0.044, 0.073, 0.034], spine);
      return spine;
    });
    for (let i = 0; i < N; i++) segs.push(prop(s, segGeo, chitin, undefined, F));
    const tip = prop(s, shapeGeo([[0, 0], [0.07, 0.05], [0.2, 0], [0.07, -0.05]], 0.012), solidMat(s, '#2A2F33', { metal: 0.8, rough: 0.2 }), undefined, F);
    // quadratic Bézier base → control → tip, re-laid out every frame
    tip.scale.set(1.21, 1.631, 1.451);
    bones.rod('*#B1BEC6', [-0.095, 0.006, 0.013], [0.091, 0, 0.013], 0.016, 0.004, tip);
    const P0 = { x: 0.32, y: -0.72, z: -0.38 };
    const C = { x: 0.7, y: -0.62, z: -0.38 };
    const T = { x: 0.62, y: -0.7, z: -0.38 };
    const layout = (): void => {
      for (let i = 0; i <= N; i++) {
        const u = (i + 1) / (N + 1);
        const a = (1 - u) * (1 - u);
        const b = 2 * (1 - u) * u;
        const c2 = u * u;
        const x = a * P0.x + b * C.x + c2 * T.x;
        const y = a * P0.y + b * C.y + c2 * T.y;
        const z = a * P0.z + b * C.z + c2 * T.z;
        const tx = 2 * (1 - u) * (C.x - P0.x) + 2 * u * (T.x - C.x);
        const ty = 2 * (1 - u) * (C.y - P0.y) + 2 * u * (T.y - C.y);
        const ang = Math.atan2(ty, tx);
        if (i < N) {
          const m = segs[i]!;
          const r = 0.101 - 0.055 * u;
          const ridge = vertebrae[i]!;
          ridge.position.set(x, y, z);
          ridge.rotation.z = ang;
          ridge.scale.setScalar(r / 0.081);
          m.position.set(x, y, z);
          m.rotation.z = ang;
          m.scale.set(r * 2.3, r, r); // stretched along the tangent so the segments overlap into one tail
        } else {
          tip.position.set(x + Math.cos(ang) * 0.086, y + Math.sin(ang) * 0.086, z);
          tip.rotation.z = ang;
        }
      }
    };
    layout();
    // rear up behind the slab's right shoulder...
    s.tl.to(C, { x: 1.4, y: 0.2, z: -0.3, duration: 0.24, ease: 'power2.out' }, 0);
    s.tl.to(T, { x: 0.82, y: 1.05, z: -0.15, duration: 0.24, ease: 'power2.out' }, 0);
    // ...and strike down into the pedestal
    const hitW = floorAt(s, 0.86, 0.34, 0.03);
    const hit = local(F, hitW);
    s.tl.to(C, { x: 1.3, y: 0.75, z: -0.1, duration: 0.09, ease: 'power3.in' }, 0.32);
    s.tl.to(T, { x: hit[0] + 0.051, y: hit[1] + 0.201, z: hit[2], duration: 0.09, ease: 'power4.in' }, 0.32);
    s.tl.to(T, { x: 1.074, y: -0.311, z: 0.241, duration: 0.254, ease: 'power2.out' }, 0.514);
    s.tl.to(C, { x: 1.517, y: 1.351, z: -0.351, duration: 0.246, ease: 'power2.out' }, 0.524);
    s.tl.to({ v: 0 }, { v: 1, duration: 0.851, ease: 'none', onUpdate: layout }, 0);
    for (let j = 0; j < 8; j++) {
      const w = hitW.clone().addScaledVector(s.right, Math.cos(j * 2.4) * 0.206).addScaledVector(s.toCam, Math.sin(j * 2.4) * 0.126);
      const bubble = bones.ball(j % 2 ? '#82903B' : '+#BFF841', local(F, w), [0.023, 0.023, 0.023]);
      const t = 0.425 + 0.047 * j;
      popIn(s, bubble, t, 0.198, 0.052 + (j % 4) * 0.011);
      s.tl.to(bubble.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.051 }, t + 0.185);
      s.at(t + 0.184, () => sparks(s, w, { color: ['#C6EF31', '#DCF48A'], count: 3, speed: [0.55, 1.302] }));
    }
    s.at(0.41, () => {
      sparks(s, hitW, { count: 10, color: ['#FFFFFF', '#C8D0C0'], speed: [1.5, 3.5] });
      s.fx.shake(0.14);
      s.fx.hitStop(0.035, 0.06);
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.9 });
      burst(s, {
        count: 16,
        at: hitW,
        spread: 0.06,
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.8, 2] },
        life: [0.35, 0.6],
        size: [0.02, 0.04],
        color: ['#C8FF3A', '#8CE01E', s.c.secondary],
        gravity: 7,
        drag: 0.6,
        shape: 'dot',
        hot: 0.4,
        intensity: [1.8, 2.6],
      });
    });
    // acid burning into the stone
    const acid = sprite(s, {
      draw: (c, w, h) => {
        for (let i = 0; i < 7; i++) {
          const a = s.rng() * TAU;
          const r = s.rng() * w * 0.26;
          radial(c, w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, w * (0.08 + s.rng() * 0.1), [
            [0, 'rgba(230,255,140,1)'],
            [0.45, 'rgba(140,224,30,0.8)'],
            [1, 'rgba(60,90,10,0)'],
          ]);
        }
      },
      w: 0.7,
      at: hitW.clone().setY(s.disc.y + 0.013),
      floor: true,
      blend: 'add',
      opacity: 0,
    });
    s.tl.to(acid.mat, { opacity: 1, duration: 0.06 }, 0.42);
    s.tl.to(acid.mat, { opacity: 0.6, duration: 0.05, ease: 'none', yoyo: true, repeat: 5 }, 0.5);
    s.at(0.46, () => {
      smoke(s, hitW, { color: ['#7C8A5E', '#5A6644'], count: 9, spread: 0.18, size: [0.12, 0.24], rise: [0.3, 0.8], opacity: [0.2, 0.32] });
      s.fx.sfx('vfx_flame', { volume: 0.26, rate: 1.9 });
    });
    s.drop(acid.obj, 1.0, 0.25);
    s.drop(F, 0.95, 0.2);
  },
};

export default SET;
