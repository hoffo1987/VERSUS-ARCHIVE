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
    fan.position.set(-1.02, -0.42, 0.05);
    const N = 7;
    const step = (Math.PI * 0.8) / N;
    const cream = solidMat(s, s.c.secondary, { metal: 0, rough: 0.9 });
    const green = solidMat(s, s.c.primary, { metal: 0, rough: 0.9 });
    const wedge = new THREE.RingGeometry(0.1, 0.5, 3, 1, -step / 2, step);
    const closed = Math.PI / 2 + ((N - 1) / 2) * step;
    for (let i = 0; i < N; i++) {
      const w = prop(s, wedge, i % 2 ? green : cream, [0, 0, i * 0.002], fan);
      w.rotation.z = closed;
      s.tl.to(w.rotation, { z: Math.PI / 2 + ((N - 1) / 2 - i) * step, duration: 0.16, ease: 'power3.out' }, 0.02 + i * 0.012);
    }
    popIn(s, fan, 0, 0.12, 1, 'power2.out');
    s.at(0.03, () => s.fx.sfx('ui_click', { volume: 0.5, rate: 0.85 }));

    // beat 2 — Benihime sings
    word(s, '啼け、紅姫', { t: 0.2, w: 1.35, where: 'above', font: 'cjk', fill: '#FFE6EA', stroke: '#7A0E20', halo: '#D81E3A', hold: 0.5 });
    s.at(0.3, () => {
      s.fx.slash(s.p(0.15, 0, -0.4), { color: '#E0203E', angle: -0.62, length: 2.9, width: 0.13, duration: 0.32, intensity: 4.5, facing: 'camera', curve: 0.35 });
      const dir = new THREE.Vector3().addScaledVector(s.right, 0.8).addScaledVector(s.up, -0.6);
      streaks(s, s.p(0.15, 0, -0.3), dir, { color: ['#FF6A7E', '#FFFFFF'], count: 12, spread: 0.4 });
      s.fx.light(s.p(0.2, 0.1, 0.3), { color: '#FF2A44', intensity: 14, duration: 0.45, distance: 4 });
      s.fx.shake(0.12);
      s.fx.sfx('mythic_sword_draw', { volume: 0.45, rate: 1.05 });
    });

    // beat 3 — Chikasumi no Tate, the Blood Mist Shield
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

  // Sugar-cube tower: five cubes stack themselves beside him, tick by tick, crowned with a strawberry — then the tower sways.
  'l-lawliet': (s) => {
    const T = s.fx.add(new THREE.Group());
    T.position.copy(floorAt(s, 0.8, 0.2, 0));
    yawToCam(s, T);
    const sugar = solidMat(s, '#F6F5F0', { metal: 0, rough: 0.95 });
    const cube = new THREE.BoxGeometry(0.11, 0.11, 0.11);
    const S = 0.112;
    for (let i = 0; i < 5; i++) {
      const y = 0.056 + i * S;
      const m = prop(s, cube, sugar, [(s.rng() - 0.5) * 0.02, y, (s.rng() - 0.5) * 0.02], T);
      m.rotation.y = (s.rng() - 0.5) * 0.6;
      m.visible = false;
      const t = 0.02 + i * 0.065;
      s.tl.set(m, { visible: true }, t);
      s.tl.fromTo(m.position, { y: y + 0.5 }, { y, duration: 0.1, ease: 'power2.in', immediateRender: false }, t);
      s.at(t + 0.1, () =>
        burst(s, {
          count: 3,
          at: worldOf(m, 0, -0.05, 0),
          spread: 0.05,
          velocity: { dir: [0, 1, 0], cone: 1.2, speed: [0.3, 0.8] },
          life: [0.25, 0.4],
          size: [0.012, 0.02],
          color: '#FFFFFF',
          shape: 'square',
          gravity: 3,
          intensity: [1, 1.4],
        }),
      );
    }
    const berry = s.fx.add(new THREE.Group(), T);
    const topY = 0.56 + 0.05;
    prop(s, new THREE.SphereGeometry(0.045, 12, 10), solidMat(s, '#D7263D', { metal: 0.1, rough: 0.35 }), undefined, berry).scale.set(1, 1.15, 1);
    prop(s, new THREE.ConeGeometry(0.04, 0.025, 6), solidMat(s, '#3F8F3A', { metal: 0, rough: 0.7 }), [0, 0.055, 0], berry);
    berry.visible = false;
    s.tl.set(berry, { visible: true }, 0.38);
    s.tl.fromTo(berry.position, { y: topY + 0.6 }, { y: topY, duration: 0.12, ease: 'power2.in', immediateRender: false }, 0.38);
    s.at(0.15, () => s.fx.sfx('stat_tick', { volume: 0.45, rate: 0.8 }));
    s.at(0.5, () => {
      glint(s, worldOf(berry, 0.02, 0.03, 0.04), { size: 0.22 });
      s.fx.sfx('ui_click', { volume: 0.45, rate: 1.3 });
    });
    s.tl.to(T.rotation, { z: 0.05, duration: 0.12, ease: 'sine.inOut', yoyo: true, repeat: 1 }, 0.52);
    s.drop(T, 0.95, 0.18);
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
    const steel = solidMat(s, '#9AA3A8', { metal: 0.95, rough: 0.3 });
    const linkGeo = new THREE.TorusGeometry(0.04, 0.011, 6, 14);
    const links: THREE.Mesh[] = [];
    for (let i = 0; i < 9; i++) {
      const l = prop(s, linkGeo, steel, undefined, F);
      l.rotation.order = 'ZYX';
      l.rotation.x = i % 2 ? Math.PI / 2 : 0;
      l.scale.set(1.5, 1, 1);
      l.visible = false;
      links.push(l);
    }
    const spear = s.fx.add(new THREE.Group(), F);
    const blade = solidMat(s, '#CDD3D8', { metal: 1, rough: 0.18 });
    prop(s, shapeGeo([[0, -0.028], [0.3, -0.012], [0.4, 0], [0.3, 0.012], [0, 0.028]], 0.014), blade, [0.2, 0, 0], spear);
    prop(
      s,
      shapeGeo([[0, -0.11], [0.035, -0.11], [0.13, -0.05], [0.1, -0.038], [0.035, -0.07], [0.035, 0.07], [0.1, 0.038], [0.13, 0.05], [0.035, 0.11], [0, 0.11]], 0.016),
      blade,
      [0.065, 0, 0],
      spear,
    );
    prop(s, new THREE.CylinderGeometry(0.017, 0.017, 0.16, 8), solidMat(s, '#15181C', { metal: 0.2, rough: 0.6 }), [-0.08, 0, 0], spear).rotation.z = Math.PI / 2;

    // the sweep: an arc behind the slab from lower-left, over the top, to lower-right; the chain trails the blade
    const RX = 1.02;
    const RY = 1.06;
    const Z = -0.3;
    const A0 = 3.55;
    const A1 = -0.42;
    const GAP = 0.09;
    const place = (o: THREE.Object3D, a: number): void => {
      o.position.set(Math.cos(a) * RX, Math.sin(a) * RY + 0.04, Z);
      o.rotation.z = Math.atan2(-Math.cos(a) * RY, Math.sin(a) * RX);
    };
    place(spear, A0);
    const st = { u: 0 };
    s.tl.to(
      st,
      {
        u: 1,
        duration: 0.4,
        ease: 'power1.inOut',
        onUpdate: () => {
          const head = A0 - (A0 - A1) * st.u;
          place(spear, head);
          for (let i = 0; i < links.length; i++) {
            const a = head + (i + 1.7) * GAP;
            const l = links[i]!;
            l.visible = a < A0;
            if (l.visible) place(l, a);
          }
        },
      },
      0,
    );
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.85 }));

    // the plunge into the pedestal
    const hit = floorAt(s, 0.55, 0.12, 0.1);
    const hl = local(F, hit);
    const ex = Math.cos(A1) * RX;
    const ey = Math.sin(A1) * RY + 0.04;
    const dx = hl[0] - ex;
    const dy = hl[1] - ey;
    const dz = hl[2] - Z;
    const dl = Math.hypot(dx, dy, dz) || 1;
    s.tl.set(spear.rotation, { z: Math.atan2(dy, dx) }, 0.4);
    s.tl.to(spear.position, { x: hl[0] - (dx / dl) * 0.36, y: hl[1] - (dy / dl) * 0.36, z: hl[2] - (dz / dl) * 0.36, duration: 0.07, ease: 'power3.in' }, 0.4);
    s.at(0.47, () => {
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
      w: s.fx.camera.aspect < 0.78 ? 0.91 : 1.17,
      aspect: 0.52,
      px: 512,
      at: s.p(s.fx.camera.aspect < 0.78 ? 0.93 : 1.19, -0.15, 0.1),
      blend: 'alpha',
      opacity: 0,
    });
    stamp.mesh.rotation.z = -0.16;
    s.tl.set(stamp.mat, { opacity: 0.95 }, 0.38);
    s.tl.fromTo(stamp.obj.scale, { x: 1.9, y: 1.9, z: 1.9 }, { x: 1, y: 1, z: 1, duration: 0.08, ease: 'power3.in', immediateRender: false }, 0.38);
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
    const lensMat = solidMat(s, '#0A0A0C', { metal: 0.85, rough: 0.06 });
    const frameMat = solidMat(s, '#26272B', { metal: 0.9, rough: 0.3 });
    const lens = shapeGeo([[-0.085, 0.035], [0.085, 0.042], [0.08, -0.015], [0.045, -0.04], [-0.055, -0.04], [-0.085, -0.008]], 0.008);
    prop(s, lens, lensMat, [-0.1, 0, 0], shades);
    prop(s, lens, lensMat, [0.1, 0, 0], shades).scale.x = -1;
    prop(s, new THREE.BoxGeometry(0.05, 0.012, 0.012), frameMat, [0, 0.03, 0], shades);
    for (const sx of [-1, 1]) prop(s, new THREE.BoxGeometry(0.01, 0.012, 0.2), frameMat, [sx * 0.185, 0.03, -0.1], shades);
    shades.scale.setScalar(1.6);
    // tumble so they come to rest propped on the travertine with the lenses angled up at the camera
    const spin: [number, number, number] = [8, 4, 2];
    const rest: [number, number, number] = [-0.5, 0.28, 0.06];
    shades.rotation.set(rest[0] - spin[0] * 0.42, rest[1] - spin[1] * 0.42, rest[2] - spin[2] * 0.42);
    fly(s, shades, {
      from: [0.15, 1.3, 0.05],
      to: local(F, floorAt(s, -0.48, 0.32, 0.1)),
      t: 0.22,
      dur: 0.42,
      arc: 0.12,
      ease: 'power1.in',
      spin,
      onArrive: () => {
        const at = worldOf(shades);
        glint(s, at, { size: 0.28, color: '#FFF1C8' });
        shards(s, at, { color: ['#FFFFFF', '#9AA0A8'], count: 6, speed: [0.6, 1.6], size: [0.015, 0.03] });
        s.fx.sfx('mythic_glass', { volume: 0.22, rate: 1.7 });
      },
    });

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
          ellipse(c, x, y, w * 0.014, h * 0.17, '#120400');
        }
      },
      w: 1.9,
      aspect: 0.26,
      px: 512,
      at: s.p(0, 0.5, -0.5),
      blend: 'alpha',
      opacity: 0,
    });
    s.tl.set(eyes.mat, { opacity: 1 }, 0.42);
    s.tl.fromTo(eyes.obj.scale, { y: 0.05 }, { y: 1, duration: 0.09, ease: 'power2.out', immediateRender: false }, 0.42);
    s.at(0.42, () => s.fx.light(s.p(0, 0.5, -0.3), { color: '#FF7A00', intensity: 8, duration: 0.6, attack: 0.05, distance: 3.5 }));
    s.drop(eyes.obj, 1.0, 0.25);
    s.drop(F, 1.0, 0.2);
  },

  // Hidden blade: a steel blade springs from his bracer with a «shink», then an eagle sweeps behind him shedding white feathers.
  'ezio-auditore': (s) => {
    const F = frame(s);
    const arm = s.fx.add(new THREE.Group(), F);
    arm.rotation.z = 0.55;
    arm.scale.setScalar(1.9);
    prop(s, new THREE.BoxGeometry(0.24, 0.09, 0.075), solidMat(s, '#5A3A26', { metal: 0.1, rough: 0.8 }), undefined, arm);
    prop(s, new THREE.BoxGeometry(0.045, 0.095, 0.08), solidMat(s, s.c.secondary, { metal: 0.2, rough: 0.6 }), [0.05, 0, 0], arm);
    const slide = s.fx.add(new THREE.Group(), arm);
    slide.position.x = 0.1;
    slide.scale.x = 0.001;
    prop(s, shapeGeo([[0, -0.017], [0.27, -0.011], [0.34, 0], [0.27, 0.011], [0, 0.017]], 0.008), solidMat(s, '#E4E8EC', { metal: 0.85, rough: 0.12, emissive: '#7A828C', emissiveIntensity: 0.6 }), [0.17, 0, 0], slide);
    s.tl.fromTo(arm.position, { x: 1.25, y: -0.05, z: 0.05 }, { x: 0.7, y: -0.2, z: 0.08, duration: 0.12, ease: 'power3.out', immediateRender: true }, 0);
    s.tl.to(slide.scale, { x: 1, duration: 0.06, ease: 'power4.out' }, 0.14);
    s.at(0.14, () => s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.6 }));
    s.at(0.2, () => {
      const tip = worldOf(slide, 0.34, 0, 0);
      glint(s, tip, { size: 0.3 });
      sparks(s, tip, { count: 6, speed: [1, 2.5] });
    });

    // beat 2 — the eagle
    const eagle = sprite(s, {
      draw: (c, w, h) => glow(c, '#FFFFFF', 10, () => poly(c, toCanvas(EAGLE, w / 2, h / 2, w * 0.92), { fill: s.c.primary })),
      w: 0.95,
      aspect: 0.5,
      px: 256,
      blend: 'alpha',
      opacity: 0.92,
      at: s.p(-1.8, 0.95, -0.5),
    });
    fly(s, eagle.obj, { from: s.p(-1.8, 0.95, -0.5), to: s.p(1.9, 0.6, -0.35), t: 0.22, dur: 0.58, arc: 0.1, ease: 'sine.inOut' });
    s.tl.to(eagle.mesh.scale, { y: 0.45, duration: 0.07, ease: 'sine.inOut', yoyo: true, repeat: 7 }, 0.22);
    s.at(0.22, () => s.fx.sfx('mythic_wings', { volume: 0.3, rate: 1.25 }));
    s.at(0.45, () =>
      flakes(s, s.p(-0.1, 0.85, -0.4), { color: ['#FFFFFF', '#E6E1D6'], count: 12, shape: 'feather', dir: [0, -1, 0], cone: 1.0, speed: [0.3, 0.9], gravity: 0.8, size: [0.05, 0.09] }),
    );
    s.drop(eagle.obj, 0.82, 0.1);
    s.drop(F, 0.9, 0.2);
  },

  // Master of Unlocking: a padlock pops up beside her and springs open with a click.
  'jill-valentine': (s) => {
    const F = frame(s);
    const lock = s.fx.add(new THREE.Group(), F);
    lock.position.set(0.9, -0.42, 0.1);
    lock.rotation.y = -0.35;
    const steel = solidMat(s, '#C9D1D8', { metal: 0.95, rough: 0.22 });
    prop(s, new THREE.BoxGeometry(0.24, 0.19, 0.08), solidMat(s, '#C8A14A', { metal: 0.9, rough: 0.3 }), undefined, lock);
    prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.01, 12), solidMat(s, '#141414', { metal: 0.3, rough: 0.6 }), [0, 0, 0.042], lock).rotation.x = Math.PI / 2;
    const shackle = s.fx.add(new THREE.Group(), lock);
    shackle.position.set(-0.07, 0.095, 0);
    prop(s, new THREE.TorusGeometry(0.07, 0.016, 8, 20, Math.PI), steel, [0.07, 0.06, 0], shackle);
    const leg = new THREE.CylinderGeometry(0.016, 0.016, 0.06, 8);
    prop(s, leg, steel, [0, 0.03, 0], shackle);
    prop(s, leg, steel, [0.14, 0.03, 0], shackle);
    popIn(s, lock, 0, 0.18, 1.5);
    s.tl.to(shackle.position, { y: 0.15, duration: 0.06, ease: 'power3.out' }, 0.24);
    // swing open in the screen plane (pivot on the long leg) so the open shackle stays readable
    s.tl.to(shackle.rotation, { z: 0.6, duration: 0.2, ease: 'back.out(2)' }, 0.27);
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
    const clay = solidMat(s, '#8A3B28', { metal: 0, rough: 0.95 });
    const brick = prop(s, new THREE.BoxGeometry(0.36, 0.12, 0.17), clay);
    const land = floorAt(s, 0.78, 0.2, 0.065);
    // the two broken halves left on the pedestal
    const halves = s.fx.add(new THREE.Group());
    halves.position.copy(floorAt(s, 0.78, 0.2, 0.06));
    yawToCam(s, halves);
    halves.visible = false;
    const halfGeo = new THREE.BoxGeometry(0.17, 0.12, 0.17);
    const halfMat = solidMat(s, '#8A3B28', { metal: 0, rough: 0.95 }); // own material: dropping the brick fades `clay`
    const hs = [-1, 1].map((sx) => {
      const h = prop(s, halfGeo, halfMat, [sx * 0.1, 0, 0], halves);
      h.rotation.set(0, sx * 0.35, sx * -0.12);
      return h;
    });
    fly(s, brick, {
      from: s.p(-1.7, 0.2, 0.3),
      to: land,
      t: 0,
      dur: 0.4,
      arc: 0.55,
      ease: 'none',
      spin: [9, 4, 12],
      onArrive: () => {
        brick.visible = false;
        halves.visible = true;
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
    hs.forEach((h, i) => s.tl.to(h.position, { x: (i ? 1 : -1) * 0.17, duration: 0.16, ease: 'power2.out' }, 0.4));
    s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.0 });
    s.drop(brick, 0.42, 0.02);
    s.drop(halves, 0.9, 0.2);
  },

  // Akimbo: twin pistols bark left-right-left-right from both sides of the slab with tracers, then a golden relic rises in teal light.
  'lara-croft': (s) => {
    const shots: Tuple[] = [
      [-0.7, -0.1, 0.12],
      [0.7, -0.05, 0.12],
      [-0.7, -0.14, 0.12],
      [0.7, -0.09, 0.12],
    ];
    shots.forEach(([x, y, z], i) => {
      s.at(i * 0.075, () => {
        const sx = Math.sign(x);
        const m = s.p(x, y, z);
        glint(s, m, { color: '#FFD98A', size: 0.3, life: 0.1 });
        s.fx.beam(m, s.p(x + sx * 3.2, y + 0.35 + i * 0.05, z - 0.8), { color: '#FFD27A', width: 0.012, duration: 0.09, intensity: 3, attack: 0.01 });
        sparks(s, m, { count: 6, dir: s.right.clone().multiplyScalar(sx), cone: 0.4, speed: [2.5, 5], color: ['#FFE7A8', '#FFB347'], gravity: 1 });
        burst(s, {
          count: 1,
          at: m,
          velocity: { dir: [-sx * 0.4, 1, 0.3], cone: 0.4, speed: [1.4, 2] },
          life: 0.45,
          size: 0.022,
          color: '#D2A548',
          gravity: 6,
          shape: 'square',
          spin: [-12, 12],
          intensity: 1.6,
        });
        if (i < 2) s.fx.light(m, { color: '#FFC870', intensity: 8, duration: 0.25, distance: 2.5 });
      });
    });
    s.fx.sfx('clash_hit', { volume: 0.3, rate: 2.0 });
    s.at(0.15, () => s.fx.sfx('clash_hit', { volume: 0.28, rate: 2.15 }));

    // beat 2 — the relic
    const relic = prop(s, new THREE.ConeGeometry(0.157, 0.33, 4), solidMat(s, '#E0B54A', { metal: 0.86, rough: 0.32, emissive: '#895B0E', emissiveIntensity: 0.6 }));
    prop(s, new THREE.TorusGeometry(0.123, 0.012, 6, 4), solidMat(s, '#EEC270', { metal: 0.75, rough: 0.32 }), [0, -0.064, 0], relic).rotation.x = Math.PI / 2;
    prop(s, new THREE.OctahedronGeometry(0.039), solidMat(s, '#68DFD5', { metal: 0.3, emissive: '#1D7E88' }), [0, 0.166, 0], relic);
    const base = floorAt(s, -0.82, 0.3, 0.14);
    relic.position.copy(base);
    relic.visible = false;
    s.tl.set(relic, { visible: true }, 0.36);
    s.tl.fromTo(relic.position, { y: base.y - 0.14 }, { y: base.y + 0.26, duration: 0.4, ease: 'power2.out', immediateRender: false }, 0.36);
    s.tl.to(relic.rotation, { y: 5, duration: 0.7, ease: 'power1.out' }, 0.36);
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
    kat.position.set(0.74, -0.38, 0.16);
    prop(s, bladeGeo(0.82, 0.06, 0.06), solidMat(s, '#E2E6EA', { metal: 0.9, rough: 0.14, emissive: '#5C636B', emissiveIntensity: 0.5 }), [0.02, 0, 0], kat);
    prop(s, new THREE.CylinderGeometry(0.045, 0.045, 0.012, 16), solidMat(s, '#2B2622', { metal: 0.7, rough: 0.4 }), [0.01, 0, 0], kat).rotation.z = Math.PI / 2;
    prop(s, new THREE.BoxGeometry(0.22, 0.034, 0.03), solidMat(s, '#3A1512', { metal: 0.1, rough: 0.8 }), [-0.115, 0, 0], kat);
    kat.scale.y = -1; // the curve bows away from the slab
    kat.rotation.z = -0.7;
    kat.visible = false;
    const GUARD = 1.82; // tilted past vertical: a parry, not a stake
    s.tl.set(kat, { visible: true }, 0.1);
    s.tl.to(kat.rotation, { z: GUARD, duration: 0.12, ease: 'power3.out' }, 0.1);
    [0.22, 0.32, 0.42].forEach((t, i) => {
      s.at(t, () => {
        const p = worldOf(kat, 0.5 - i * 0.1, 0, 0.03);
        const dir = s.right.clone().negate().add(s.up);
        sparks(s, p, { count: 22, color: ['#FFF0C0', '#FF9A2A', '#FF5A1A'], speed: [3, 7], dir, cone: 1.1, gravity: 4 });
        glint(s, p, { color: '#FFD08A', size: 0.36, life: 0.18 });
        s.fx.light(p, { color: '#FF9A3A', intensity: 9, duration: 0.18, distance: 3 });
        s.fx.hitStop(0.035, 0.06);
        s.fx.shake(0.1);
      });
      s.tl.to(kat.rotation, { z: GUARD - 0.14, duration: 0.035, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
    });
    s.at(0.22, () => s.fx.sfx('clash_hit', { volume: 0.5, rate: 1.25 }));
    s.at(0.42, () => s.fx.sfx('clash_hit', { volume: 0.45, rate: 1.45 }));
    word(s, '回生', { t: 0.56, w: 0.85, where: 'above', font: 'cjk', fill: '#F3E6CF', stroke: '#7A120E', halo: '#E0201A', hold: 0.4 });
    s.at(0.56, () => embers(s, s.p(0, -0.82, 0.1), { color: ['#FF4A2A', s.c.primary, '#FFC08A'], count: 18, spread: 0.45, rise: [0.6, 1.6] }));
    s.drop(F, 0.98, 0.2);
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
    const base = floorAt(s, -0.81, 0.36, 0);
    const B = s.fx.add(new THREE.Group());
    B.position.copy(base);
    yawToCam(s, B);
    B.rotation.y += 0.25;
    prop(s, new THREE.BoxGeometry(0.44, 0.3, 0.34), solidMat(s, '#A9844F', { metal: 0, rough: 0.95 }), [0, 0.15, 0], B);
    prop(s, new THREE.BoxGeometry(0.46, 0.012, 0.07), solidMat(s, '#D9C49A', { metal: 0, rough: 0.6 }), [0, 0.305, 0], B);
    prop(s, new THREE.BoxGeometry(0.16, 0.05, 0.006), solidMat(s, '#5A4A30', { metal: 0, rough: 0.8 }), [0.08, 0.2, 0.173], B);
    const from = base.clone().addScaledVector(flat(s.right, new THREE.Vector3(1, 0, 0)), -0.85);
    s.tl.fromTo(B.position, { x: from.x, z: from.z }, { x: base.x, z: base.z, duration: 0.28, ease: 'power2.out', immediateRender: true }, 0);
    s.tl.fromTo(B.rotation, { z: -0.06 }, { z: 0.06, duration: 0.07, ease: 'sine.inOut', yoyo: true, repeat: 3, immediateRender: true }, 0);
    s.tl.to(B.rotation, { z: 0, duration: 0.05 }, 0.3);
    s.fx.sfx('card_draw', { volume: 0.25, rate: 1.3 });
    emblem(
      s,
      (c, w, h) => glow(c, '#FF2A1A', 14, () => text(c, '!', { x: w / 2, y: h / 2, size: h * 0.9, font: 'display', weight: 700, fill: '#E3261C', stroke: '#FFFFFF', lineWidth: 10 })),
      { t: 0.36, w: 0.45, aspect: 1.3, at: base.clone().setY(base.y + 0.89), blend: 'alpha', hold: 0.42, pop: 0.1, ease: 'back.out(3)' },
    );
    s.at(0.36, () => s.fx.sfx('rarity_rare', { volume: 0.45, rate: 1.5 }));
    s.tl.to(B.position, { y: base.y + 0.16, duration: 0.08, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.38);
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
      { t: 0, w: 1.6, at: sigAt, blend: 'add', color: '#FFE48A', opacity: 0.9, hold: 0.62, pop: 0.22, ease: 'power3.out' },
    );
    s.fx.beam(s.p(-1.4, -2.4, -1.3), sigAt, { color: '#FFE38A', width: 0.32, duration: 0.85, intensity: 0.8, attack: 0.12 });
    s.fx.light(sigAt, { color: '#FFD54A', intensity: 7, duration: 0.9, attack: 0.15, distance: 4 });

    // beat 2 — the batarang boomerangs around the slab
    const bat = prop(s, shapeGeo(toWorldPts(BAT, 0.36), 0.018), solidMat(s, '#2B2E36', { metal: 0.9, rough: 0.28 }));
    bat.quaternion.copy(s.fx.camera.quaternion);
    bat.visible = false;
    along(
      s,
      bat,
      [s.p(1.9, -0.35, 0.5), s.p(0.9, -0.1, 0.3), s.p(0.1, 0.3, -0.5), s.p(-0.88, 0.15, -0.15), s.p(-0.5, 1.0, 0.15), s.p(0.6, 1.05, 0.15), s.p(1.9, 0.55, 0.3)],
      { t: 0.16, dur: 0.6, ease: 'sine.inOut', trail: { color: s.c.secondary, width: 0.025, length: 14, intensity: 0.9 } },
    );
    s.tl.set(bat, { visible: true }, 0.16);
    s.tl.to(bat.rotation, { z: '+=22', duration: 0.6, ease: 'none' }, 0.16);
    s.at(0.16, () => s.fx.sfx('card_whoosh', { volume: 0.38, rate: 1.3 }));
    s.drop(bat, 0.78, 0.05);

    // beat 3 — the bats
    s.at(0.5, () => {
      burst(s, {
        count: 22,
        at: s.p(0, 0.7, 0.25),
        spread: [0.9, 0.2, 0.15],
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.6, 3.2], swirl: [0.8, 1.8] },
        life: [0.6, 1.0],
        size: [0.1, 0.15],
        endScale: 0.8,
        color: ['#2E3140', '#3A3D4C', '#454858'],
        gravity: -0.6,
        drag: 1.4,
        shape: 'feather',
        blend: 'alpha',
        spin: [-12, 12],
        intensity: [0.9, 1],
      });
      s.fx.sfx('mythic_wings', { volume: 0.3, rate: 1.6 });
    });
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

    // beat 2 — the salute
    const F = frame(s);
    const X = s.fx.add(new THREE.Group(), F);
    X.position.set(0, 1.3, 0.05);
    const bar = glowMat(s, violet, { intensity: 2.6 });
    for (const a of [0.62, -0.62]) prop(s, new THREE.BoxGeometry(0.075, 0.46, 0.02), bar.material, undefined, X).rotation.z = a;
    popIn(s, X, 0.46, 0.16);
    word(s, 'WAKANDA FOREVER', { t: 0.5, w: 1.86, at: s.p(0, 1.28, 0.08), fill: '#EDE4FF', stroke: '#2A1650', aspect: 0.2, hold: 0.4 });
    s.drop(F, 0.98, 0.2);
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
    const flameAt = s.p(0.74, -0.22, 0.2);
    s.fx.sfx('ui_click', { volume: 0.5, rate: 1.45 });
    sparks(s, flameAt, { count: 8, color: ['#FFE2A0', '#FF9A3A'], speed: [1, 2.4], gravity: 2 });
    s.fx.stream({
      count: 1,
      rate: 40,
      duration: 0.5,
      at: flameAt,
      spread: 0.01,
      velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.3, 0.6] },
      life: [0.14, 0.24],
      size: [0.04, 0.07],
      endScale: 0.3,
      color: ['#FFF0C0', '#FF9A3A', s.c.secondary],
      gravity: -1.5,
      drag: 1,
      shape: 'ember',
      hot: 0.8,
      intensity: [2, 3],
    });
    s.fx.light(flameAt, { color: '#FF9A3A', intensity: 2, duration: 0.7, attack: 0.04, distance: 2.5 });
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
      s.tl.to(l.mat, { opacity: 1, duration: 0.18 }, 0.1);
      s.tl.fromTo(l.obj.scale, { x: 0.55, y: 0.55, z: 0.55 }, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'power3.out', immediateRender: true }, 0.1);
      s.tl.to(l.mesh.rotation, { z: 0.7, duration: 1.0, ease: 'none' }, 0.1);
    }
    s.at(0.12, () => {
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
    const th = 0.32;
    const L = 0.24;
    const dur = 0.3;
    const hit = local(F, floorAt(s, 0.72, 0.22, 0.01));
    pencil.rotation.z = th + 30 * dur;
    fly(s, pencil, {
      from: [-1.9, 0.7, 0.05],
      to: [hit[0] - L * Math.sin(th), hit[1] + L * Math.cos(th), hit[2]],
      t: 0,
      dur,
      arc: 0.15,
      ease: 'power1.in',
      spin: [0, 0, -30],
      onArrive: () => {
        const tip = worldOf(pencil, 0, -0.24, 0);
        shards(s, tip, { color: ['#E3C08A', '#9C7A4A'], count: 8, speed: [0.8, 2], size: [0.015, 0.03] });
        sparks(s, tip, { count: 6, speed: [1, 2.5] });
        s.fx.sfx('card_place', { volume: 0.4, rate: 1.7 });
        s.fx.shake(0.06);
      },
    });
    s.tl.to(pencil.rotation, { z: th + 0.07, duration: 0.035, ease: 'sine.inOut', yoyo: true, repeat: 5 }, dur);

    // beat 2 — the Continental coin
    const coin = prop(s, new THREE.CylinderGeometry(0.1, 0.1, 0.014, 28), solidMat(s, '#D9B24C', { metal: 0.6, rough: 0.25, emissive: '#B8861C', emissiveIntensity: 0.8 }), undefined, F);
    coin.rotation.x = Math.PI / 2;
    const spot = local(F, floorAt(s, -0.6, 0.42, 0.04));
    fly(s, coin, {
      from: spot,
      to: spot,
      t: 0.4,
      dur: 0.46,
      arc: 0.42,
      ease: 'none',
      spin: [24, 0, 0],
      onArrive: () => {
        glint(s, worldOf(coin), { color: '#FFE7A0', size: 0.3 });
        s.fx.sfx('mythic_coin', { volume: 0.35, rate: 1.05 });
      },
    });
    s.drop(F, 0.98, 0.2);
  },

  // Phase shift: three green intangible echoes drift back through the stone and the air ripples — then he levitates his beloved Chocos cookie and it vanishes in a crunch.
  'martian-manhunter': (s) => {
    const green = '#43D97B';
    const offs: Tuple[] = [
      [-0.45, 0.05, -0.55],
      [0.45, -0.05, -0.55],
      [0, 0.1, -0.85],
    ];
    offs.forEach(([x, y, z], i) => {
      const t = i * 0.07;
      const g = s.fx.ghost(s.ctx.slab, { color: green, opacity: 0, intensity: 1.5, portrait: 0.35, duration: 0.62 });
      const p = g.object.position;
      const to = p.clone().addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z);
      s.tl.set(g.opacity, { value: 0.5 }, t);
      s.tl.to(p, { x: to.x, y: to.y, z: to.z, duration: 0.42, ease: 'power2.out' }, t);
      s.tl.to(g.opacity, { value: 0, duration: 0.3, ease: 'power1.in' }, t + 0.2);
    });
    s.fx.shock(s.center, { strength: 0.016, duration: 0.5, radius: 0.5 });
    s.fx.light(s.p(0, 0, 0.4), { color: green, intensity: 6, duration: 0.5, distance: 4 });
    s.fx.sfx('mythic_portal', { volume: 0.25, rate: 1.4 });
    motes(s, s.center, { color: [green, '#BFF5D2'], count: 18, spread: [0.6, 0.9, 0.2], speed: [0.1, 0.4] });

    // beat 2 — the cookie, held up by telekinesis
    const F = frame(s);
    const ck = s.fx.add(new THREE.Group(), F);
    const dark = solidMat(s, '#4A3226', { metal: 0.05, rough: 0.8, emissive: '#2A160C', emissiveIntensity: 0.6 });
    const wafer = new THREE.CylinderGeometry(0.14, 0.14, 0.03, 28);
    prop(s, wafer, dark, [0, 0.027, 0], ck);
    prop(s, wafer, dark, [0, -0.027, 0], ck);
    prop(s, new THREE.CylinderGeometry(0.128, 0.128, 0.024, 28), solidMat(s, '#F3EEE2', { metal: 0, rough: 0.6, emissive: '#5A564C', emissiveIntensity: 0.4 }), undefined, ck);
    const restAt: Tuple = [-0.95, -0.12, 0.12];
    ck.position.set(-1.15, -0.95, 0.1);
    ck.rotation.set(0.4, 0, 0.2); // edge-on enough that the cream stripe shows
    ck.visible = false;
    s.tl.set(ck, { visible: true }, 0.3);
    s.tl.to(ck.position, { x: restAt[0], y: restAt[1], z: restAt[2], duration: 0.32, ease: 'power2.out' }, 0.3);
    s.tl.to(ck.rotation, { x: 0.55, z: -0.2, duration: 0.48, ease: 'sine.inOut' }, 0.3);
    const ringH = glowMat(s, green, { intensity: 2.2, opacity: 0 });
    const ring = prop(s, new THREE.TorusGeometry(0.22, 0.008, 6, 48), ringH.material, restAt, F);
    s.tl.to(ringH.opacity, { value: 0.9, duration: 0.1 }, 0.45);
    s.tl.fromTo(ring.scale, { x: 0.7, y: 0.7, z: 0.7 }, { x: 1.1, y: 1.1, z: 1.1, duration: 0.33, ease: 'sine.inOut', immediateRender: false }, 0.45);

    // beat 3 — crunch
    s.tl.to(ck.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.05, ease: 'power2.in' }, 0.78);
    s.tl.to(ringH.opacity, { value: 0, duration: 0.1 }, 0.78);
    s.at(0.78, () => {
      burst(s, {
        count: 22,
        at: worldOf(ck),
        spread: 0.08,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.8, 2.2] },
        life: [0.5, 0.8],
        size: [0.014, 0.03],
        color: ['#4A3226', '#3B2A20', '#F3EEE2'],
        gravity: 5,
        drag: 1,
        shape: 'square',
        blend: 'alpha',
        spin: [-14, 14],
        intensity: [0.9, 1],
      });
      s.fx.sfx('ui_click', { volume: 0.5, rate: 0.6 });
    });
    s.drop(F, 0.95, 0.12);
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
    const arrow = s.fx.add(new THREE.Group(), F);
    const purple = solidMat(s, s.c.primary, { metal: 0.6, rough: 0.35 });
    prop(s, new THREE.CylinderGeometry(0.008, 0.008, 0.62, 6), solidMat(s, '#26262B', { metal: 0.3, rough: 0.5 }), undefined, arrow).rotation.z = Math.PI / 2;
    prop(s, new THREE.ConeGeometry(0.026, 0.08, 8), purple, [0.35, 0, 0], arrow).rotation.z = -Math.PI / 2;
    const fletch = shapeGeo([[0, 0], [0.12, 0], [0.16, 0.05], [0.03, 0.05]], 0.004);
    prop(s, fletch, purple, [-0.24, 0.025, 0], arrow);
    prop(s, fletch, purple, [-0.24, -0.025, 0], arrow).rotation.x = Math.PI;
    const hitW = floorAt(s, 0.78, 0.28, 0.02);
    const hit = local(F, hitW);
    const from: Tuple = [-2.1, 0.95, 0.1];
    const dx = hit[0] - from[0];
    const dy = hit[1] - from[1];
    const dz = hit[2] - from[2];
    const len = Math.hypot(dx, dy, dz) || 1;
    const TIP = 0.37;
    const ang = Math.atan2(dy, dx);
    arrow.rotation.z = ang;
    fly(s, arrow, {
      from,
      to: [hit[0] - (dx / len) * TIP, hit[1] - (dy / len) * TIP, hit[2] - (dz / len) * TIP],
      t: 0,
      dur: 0.16,
      ease: 'none',
      trail: { color: '#C9A2FF', width: 0.02, length: 8, intensity: 1.2 },
      onArrive: () => {
        shards(s, hitW, { color: ['#CFC7B8', '#8E877C'], count: 8, speed: [0.8, 2] });
        s.fx.shake(0.05);
      },
    });
    s.tl.to(arrow.rotation, { z: ang + 0.05, duration: 0.03, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0.16);
    s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.9 });
    s.at(0.36, () => {
      const at = worldOf(arrow, 0.34, 0, 0);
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
    s.drop(F, 0.62, 0.12);
  },

  // The hunter's sight: the air ripples as the cloak drops, three red laser dots crawl into a triangle on him — then the shoulder cannon fires a plasma bolt into the pedestal.
  predator: (s) => {
    s.fx.shock(s.center, { strength: 0.02, duration: 0.45, radius: 0.55 });
    s.fx.sfx('stat_tick', { volume: 0.5, rate: 0.45 });
    const F = frame(s);
    const origin: Tuple = [-1.7, 1.6, 0.6];
    // points on the slab's glass (the frame's +y leans away from the camera: plain frame z would sit behind the face)
    const onGlass = (x: number, y: number): Tuple => local(F, s.onSlab(x, y, 0.1));
    const tri: Tuple[] = [onGlass(0, 0.44), onGlass(-0.085, 0.3), onGlass(0.085, 0.3)];
    const starts: Tuple[] = [onGlass(0.35, 0.05), onGlass(-0.38, 0.62), onGlass(0.3, 0.68)];
    const dotH = glowMat(s, '#FF1A1A', { intensity: 4 });
    const dotGeo = new THREE.SphereGeometry(0.026, 10, 8);
    tri.forEach((p, i) => {
      const d = prop(s, dotGeo, dotH.material, starts[i]!, F);
      s.tl.to(d.position, { x: p[0], y: p[1], z: p[2], duration: 0.2, ease: 'power2.inOut' }, 0.02 + i * 0.03);
    });
    s.at(0.24, () => {
      const o = world(F, ...origin);
      for (const p of tri) s.fx.beam(o, world(F, ...p), { color: '#FF2A1A', width: 0.006, duration: 0.24, intensity: 2.5, attack: 0.02 });
    });
    s.tl.to(dotH.opacity, { value: 0, duration: 0.08 }, 0.44);

    // beat 2 — the plasmacaster
    const boltH = glowMat(s, '#7FE8FF', { intensity: 4 });
    const bolt = prop(s, new THREE.SphereGeometry(0.06, 14, 10), boltH.material, undefined, F);
    const hitW = floorAt(s, -0.72, 0.32, 0.05);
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
    const chitin = solidMat(s, '#273437', { metal: 0.78, rough: 0.22, emissive: '#153336', emissiveIntensity: 0.73 });
    const segGeo = new THREE.SphereGeometry(1, 10, 8);
    const N = 15;
    const segs: THREE.Mesh[] = [];
    for (let i = 0; i < N; i++) segs.push(prop(s, segGeo, chitin, undefined, F));
    const tip = prop(s, shapeGeo([[0, 0], [0.07, 0.05], [0.2, 0], [0.07, -0.05]], 0.012), solidMat(s, '#2A2F33', { metal: 0.8, rough: 0.2 }), undefined, F);
    // quadratic Bézier base → control → tip, re-laid out every frame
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
          const r = 0.08 - 0.04 * u;
          m.position.set(x, y, z);
          m.rotation.z = ang;
          m.scale.set(r * 2.3, r, r); // stretched along the tangent so the segments overlap into one tail
        } else {
          tip.position.set(x + Math.cos(ang) * 0.08, y + Math.sin(ang) * 0.08, z);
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
    s.tl.to(T, { x: hit[0] - 0.03, y: hit[1] + 0.16, z: hit[2], duration: 0.09, ease: 'power4.in' }, 0.32);
    s.tl.to({ v: 0 }, { v: 1, duration: 0.45, ease: 'none', onUpdate: layout }, 0);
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
