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
  ngonPts,
  text,
  radial,
  shapeGeo,
} from '../kit';

/**
 * Signatures — set "lightning" (see ../kit.ts for the contract).
 *
 * The lightning archetype fires its `sig` label at 0.46 s: the slab has landed, two arcs are crawling around
 * its frame and the room lights come back ~0.12 s later. Every flourish here frames the slab (sides, above,
 * behind, the pedestal top) and keeps anything crossing the portrait under 0.15 s.
 */

/* ── shared helpers ─────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
const _r = new THREE.Vector3();
const _f = new THREE.Vector3();

type Pt = readonly [number, number];

/** Classic zig-zag bolt outline: unit height, tip at the origin, pointing down. */
const BOLT: readonly Pt[] = [
  [0.036, 1],
  [0.167, 1],
  [0.095, 0.595],
  [0.179, 0.595],
  [0, 0],
  [0.06, 0.452],
  [-0.024, 0.452],
];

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

/** Extruded outline that keeps its authored origin as the pivot (shapeGeo recentres). */
function pivotGeo(pts: readonly Pt[], depth: number, sx = 1, sy = sx): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? sh.lineTo(x * sx, y * sy) : sh.moveTo(x * sx, y * sy)));
  sh.closePath();
  const g = new THREE.ExtrudeGeometry(sh, { depth, bevelEnabled: false, curveSegments: 4 });
  g.translate(0, 0, -depth / 2);
  return g;
}

/** Centred zig-zag bolt prop of height `h` (`wide` stretches it sideways). */
function boltShape(h: number, wide = 1.6, depth = 0.03): THREE.ExtrudeGeometry {
  return shapeGeo(
    BOLT.map(([x, y]) => [x * h * wide, y * h] as const),
    depth,
  );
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

/** A column of gold hieroglyphs (ankh, eye, water, sun disc) for Black Adam's obelisks. */
const drawGlyphs: Draw = (c, w, h) => {
  glow(c, '#FFC84A', 6, () => {
    c.strokeStyle = '#FFFFFF';
    c.fillStyle = '#FFFFFF';
    c.lineWidth = w * 0.07;
    const cell = h / 7;
    const r = w * 0.28;
    const cx = w / 2;
    for (let i = 0; i < 7; i++) {
      const cy = cell * (i + 0.5);
      switch (i % 4) {
        case 0:
          c.beginPath();
          c.ellipse(cx, cy - r * 0.6, r * 0.45, r * 0.6, 0, 0, TAU);
          c.stroke();
          c.beginPath();
          c.moveTo(cx, cy);
          c.lineTo(cx, cy + r * 1.3);
          c.moveTo(cx - r * 0.8, cy + r * 0.15);
          c.lineTo(cx + r * 0.8, cy + r * 0.15);
          c.stroke();
          break;
        case 1:
          c.beginPath();
          c.ellipse(cx, cy, r, r * 0.45, 0, 0, TAU);
          c.stroke();
          c.beginPath();
          c.arc(cx, cy, r * 0.22, 0, TAU);
          c.fill();
          c.beginPath();
          c.moveTo(cx - r * 0.2, cy + r * 0.45);
          c.lineTo(cx - r * 0.35, cy + r * 1.1);
          c.stroke();
          break;
        case 2:
          c.beginPath();
          for (let k = 0; k <= 6; k++) {
            const x = cx - r + (k / 6) * 2 * r;
            const y = cy + (k % 2 ? -r * 0.25 : r * 0.25);
            if (k) c.lineTo(x, y);
            else c.moveTo(x, y);
          }
          c.stroke();
          break;
        default:
          c.beginPath();
          c.arc(cx, cy, r * 0.75, 0, TAU);
          c.stroke();
          c.beginPath();
          c.arc(cx, cy, r * 0.18, 0, TAU);
          c.fill();
      }
    }
  });
};

/** Devil-wing outline (root at the origin, spreading toward +x). */
const WING: readonly Pt[] = [
  [0, 0],
  [0.18, 0.2],
  [0.42, 0.42],
  [0.75, 0.58],
  [0.98, 0.52],
  [0.86, 0.36],
  [0.9, 0.16],
  [0.72, 0.2],
  [0.7, -0.02],
  [0.52, 0.1],
  [0.42, -0.14],
  [0.28, 0.02],
  [0.14, -0.18],
];

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Ash — "Poké Ball, vai!": a ball is lobbed in, bounces on the pedestal beside the slab and pops open in a burst of white light.
  'ash-ketchum': (s) => {
    const R = 0.1;
    const ball = group(s);
    const red = solidMat(s, '#E3262B', { metal: 0.15, rough: 0.22, emissive: '#6A0C0C', emissiveIntensity: 0.6 });
    const white = solidMat(s, '#F3F0EA', { metal: 0.05, rough: 0.3, emissive: '#4A4844', emissiveIntensity: 0.5 });
    const hinge = new THREE.Group();
    hinge.position.set(0, 0, -R);
    ball.add(hinge);
    part(hinge, new THREE.SphereGeometry(R, 24, 12, 0, TAU, 0, Math.PI / 2), red, 0, 0, R);
    part(ball, new THREE.SphereGeometry(R, 24, 12, 0, TAU, Math.PI / 2, Math.PI / 2), white);
    part(ball, new THREE.TorusGeometry(R, R * 0.09, 8, 32), solidMat(s, '#121214', { metal: 0.4, rough: 0.45 })).rotation.x = Math.PI / 2;
    part(ball, new THREE.CylinderGeometry(R * 0.32, R * 0.32, R * 0.14, 20), white, 0, 0, R * 0.98).rotation.x = Math.PI / 2;
    faceCam(s, ball);
    const land = onDisc(s, 0.7, 0.3, R);
    const D = 0.3;
    fly(s, ball, { from: s.p(-1.5, -0.45, 0.7), to: land, dur: D, arc: 0.45, ease: 'power1.in', spin: [0, 0, -(2 * TAU) / D], trail: { color: '#FFFFFF', width: 0.04, length: 10 } });
    s.tl.to(ball.position, { y: land.y + 0.14, duration: 0.09, ease: 'power2.out' }, D);
    s.tl.to(ball.position, { y: land.y, duration: 0.09, ease: 'power2.in' }, D + 0.09);
    s.at(D, () => smoke(s, onDisc(s, 0.7, 0.3, 0.03), { count: 4, size: [0.08, 0.14], rise: [0.1, 0.3] }));
    // the lid hinges back and the light pours out
    const T = D + 0.2;
    s.tl.to(hinge.rotation, { x: -1.9, duration: 0.12, ease: 'back.out(2)' }, T);
    const top = land.clone().setY(land.y + 1.5);
    s.at(T, () => {
      s.fx.beam(land, top, { color: '#FFF1F1', width: 0.16, duration: 0.32, intensity: 4, attack: 0.04 });
      glint(s, land, { size: 0.5 });
      burst(s, { count: 22, at: land, spread: 0.05, velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1.5, 3.5] }, life: [0.3, 0.6], size: [0.02, 0.04], color: ['#FFFFFF', '#FF6A5E'], gravity: 1, drag: 1.5, shape: 'star', intensity: [2, 3.2] });
      s.fx.light(land, { color: '#FFE9E4', intensity: 14, duration: 0.5, distance: 4 });
      s.fx.flash('#FFF2EE', 0.12, 0.2);
    });
    sfx(s, 0, 'card_whoosh', 0.35, 1.3);
    sfx(s, T, 'synergy_link', 0.4, 1.35);
    s.drop(ball, T + 0.32, 0.2);
  },

  // Edward — the clap, a transmutation circle flares on the pedestal and stone spears burst out of the stone around the slab.
  'edward-elric': (s) => {
    const ALC = '#8FD8FF';
    const clap = s.p(0, -0.95, 0.4);
    s.at(0, () => {
      s.fx.shockwave(clap, { color: '#E6F7FF', radius: 0.35, duration: 0.18, facing: 'camera', intensity: 2.5, thickness: 0.12 });
      sparks(s, clap, { color: [ALC, '#FFFFFF'], count: 10, speed: [1.5, 3] });
    });
    emblem(
      s,
      (c, w) => {
        const m = w / 2;
        glow(c, ALC, 14, () => {
          ring(c, m, m, m * 0.95, 6, '#FFFFFF');
          ring(c, m, m, m * 0.86, 3, '#FFFFFF');
          ring(c, m, m, m * 0.4, 3, '#FFFFFF');
          poly(c, ngonPts(m, m, m * 0.86, 3), { stroke: '#FFFFFF', lineWidth: 4 });
          poly(c, ngonPts(m, m, m * 0.86, 3, Math.PI / 2), { stroke: '#FFFFFF', lineWidth: 4 });
          for (const [x, y] of ngonPts(m, m, m * 0.86, 6)) ring(c, x, y, m * 0.07, 3, '#FFFFFF');
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = 2;
          for (let i = 0; i < 60; i++) {
            const a = (i / 60) * TAU;
            const r1 = m * (i % 5 ? 0.9 : 0.94);
            c.beginPath();
            c.moveTo(m + Math.cos(a) * m * 0.87, m + Math.sin(a) * m * 0.87);
            c.lineTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1);
            c.stroke();
          }
        });
      },
      { at: onDisc(s, 0, 0.05, 0.012), where: 'floor', w: 1.8, px: 512, blend: 'add', color: ALC, hold: 0.62, spin: 0.5, pop: 0.16 },
    );
    // alchemic reaction: blue arcs skate across the circle
    for (let i = 0; i < 4; i++) {
      const a0 = s.rng() * TAU;
      const a1 = a0 + 2 + s.rng();
      zap(s, 0.06 + i * 0.07, onDisc(s, Math.cos(a0) * 0.8, Math.sin(a0) * 0.8, 0.03), onDisc(s, Math.cos(a1) * 0.8, Math.sin(a1) * 0.8, 0.03), { color: ALC, width: 0.006, jitter: 0.12, segments: 9, branches: 1, duration: 0.12, intensity: 4 });
    }
    s.at(0.04, () =>
      burst(s, { count: 24, at: onDisc(s, 0, 0, 0.03), ring: { radius: [0.78, 0.86] }, velocity: { dir: [0, 1, 0], cone: 0.4, speed: [0.4, 1.4] }, life: [0.2, 0.45], size: [0.012, 0.024], color: [ALC, '#FFFFFF'], drag: 2, shape: 'spark', stretch: 0.04, intensity: [2.4, 3.4] }),
    );
    lamp(s, 0.04, onDisc(s, 0, 0.35, 0.35), ALC, 10, 0.7);
    // stone spears (never in front of the portrait: sides and behind)
    const stone = solidMat(s, '#8C857A', { metal: 0.05, rough: 0.92, emissive: '#221E19', emissiveIntensity: 0.6 });
    const spots: readonly (readonly [number, number, number])[] = [
      [-0.78, 0.05, 0.6],
      [-0.55, -0.5, 0.82],
      [0.6, -0.45, 0.74],
      [0.8, 0.12, 0.54],
      [0.12, -0.72, 0.66],
    ];
    spots.forEach(([x, z, h], i) => {
      const geo = new THREE.ConeGeometry(0.06 + h * 0.06, h, 6);
      geo.translate(0, h / 2, 0);
      const base = onDisc(s, x, z, -0.01);
      const m = prop(s, geo, stone, base);
      m.rotation.set(z * 0.35, 0, -x * 0.35);
      m.scale.set(1, 0.001, 1);
      const t = 0.2 + i * 0.035;
      s.tl.to(m.scale, { y: 1, duration: 0.14, ease: 'back.out(2.4)' }, t);
      s.at(t, () => {
        shards(s, base, { color: ['#A39C90', '#6E685F'], count: 6, speed: [1, 2.4], cone: 0.8, size: [0.02, 0.045] });
        smoke(s, base, { count: 3, size: [0.1, 0.2], color: ['#9A9388', '#7A746A'], rise: [0.1, 0.4] });
      });
      s.tl.to(m.scale, { y: 0.001, duration: 0.18, ease: 'power2.in' }, 0.8 + i * 0.02);
      s.drop(m, 1.02, 0.08);
    });
    sfx(s, 0, 'clash_hit', 0.3, 1.9);
    sfx(s, 0.2, 'vfx_impact', 0.4, 1.35);
  },

  // Izuku — the "Hero Analysis No.13" notebook pops up and sheds pages, then a Delaware Smash flick: air-pressure rings + SMASH!
  'izuku-midoriya': (s) => {
    const G = '#7CFF6B';
    const book = group(s, s.p(-1.05, 0.2, 0.2));
    faceCam(s, book, 0.2);
    part(book, new THREE.BoxGeometry(0.5, 0.68, 0.045), solidMat(s, '#D9C59A', { metal: 0, rough: 0.8, emissive: '#3A3222', emissiveIntensity: 0.7 }));
    const cover = canvasTex(
      s,
      (c, w, h) => {
        radial(c, w * 0.92, h * 0.06, w * 0.5, [
          [0, 'rgba(34,20,8,0.95)'],
          [0.55, 'rgba(70,45,20,0.55)'],
          [1, 'rgba(70,45,20,0)'],
        ]);
        c.fillStyle = 'rgba(255,255,255,0.94)';
        c.fillRect(w * 0.08, h * 0.26, w * 0.84, h * 0.38);
        text(c, 'HERO ANALYSIS', { x: w / 2, y: h * 0.34, size: w * 0.1, font: 'mono', fill: '#1E1E1E', maxWidth: w * 0.8 });
        text(c, 'FOR THE FUTURE', { x: w / 2, y: h * 0.42, size: w * 0.085, font: 'mono', fill: '#1E1E1E', maxWidth: w * 0.8 });
        text(c, 'No.13', { x: w / 2, y: h * 0.54, size: w * 0.17, fill: '#1E5E2A' });
      },
      256,
      1.35,
    );
    part(book, new THREE.PlaneGeometry(0.5, 0.68), spriteMat(s, cover, { blend: 'alpha' }), 0, 0, 0.0235).renderOrder = 31;
    popIn(s, book, 0, 0.18);
    s.at(0.08, () => flakes(s, book.position, { shape: 'square', color: ['#FFFFFF', '#ECE7DA'], count: 14, spread: 0.1, size: [0.06, 0.1], speed: [0.8, 1.8], cone: 0.9, gravity: 1.2 }));
    s.drop(book, 0.72, 0.2);
    // Delaware Smash — a flick on the other side of the slab
    const at = s.p(0.82, -0.3, 0.3);
    s.at(0.28, () => {
      s.fx.shockwave(at, { color: G, radius: 0.5, duration: 0.3, facing: 'camera', intensity: 3, thickness: 0.1 });
      s.fx.shockwave(s.p(1.12, -0.3, 0.3), { color: '#E8FFE0', radius: 0.8, duration: 0.4, facing: 'camera', intensity: 2, thickness: 0.06, delay: 0.05 });
      streaks(s, at, s.right, { color: [G, '#FFFFFF'], count: 16, spread: [0.05, 0.25, 0.1] });
      for (let i = 0; i < 3; i++) {
        s.fx.bolt(at, s.p(0.7 + s.rng() * 0.4, -0.3 + (s.rng() - 0.5) * 0.7, 0.3), { color: G, width: 0.006, jitter: 0.25, segments: 6, branches: 0, duration: 0.12, intensity: 4 });
      }
      s.fx.shock(at, { strength: 0.02, duration: 0.35, radius: 0.4 });
      s.fx.shake(0.18);
      s.fx.light(at, { color: G, intensity: 12, duration: 0.45, distance: 4 });
    });
    word(s, 'SMASH!', { t: 0.3, at: s.p(1.02, 0.55, 0.25), w: 0.9, fill: '#FFFFFF', stroke: '#1E7A2E', italic: true, skew: -0.18, hold: 0.42, halo: G });
    sfx(s, 0.05, 'card_draw', 0.3, 1.6);
    sfx(s, 0.28, 'mythic_punch', 0.45, 1.25);
  },

  // Kakashi — the Sharingan (scar and all) opens above the slab with its tomoe spinning, then a chirping Chidori rips out as a Raikiri dash.
  'kakashi-hatake': (s) => {
    const eye = group(s, s.p(0, 1.14, 0.06));
    s.billboard(eye);
    const W = 0.7;
    const EA = 0.9;
    const white = canvasTex(
      s,
      (c, w, h) => {
        // almond in the middle band (≈ 0.41 w tall), leaving room for the scar above and below
        const cy = h / 2;
        const k = w * 0.41;
        c.beginPath();
        c.moveTo(w * 0.04, cy);
        c.quadraticCurveTo(w * 0.5, cy - k, w * 0.96, cy);
        c.quadraticCurveTo(w * 0.5, cy + k, w * 0.04, cy);
        c.closePath();
        c.fillStyle = '#EFE7DE';
        c.fill();
        c.lineWidth = w * 0.04;
        c.strokeStyle = '#0D0B0B';
        c.stroke();
        // the vertical scar: from the brow, through the lid, down the cheek
        c.lineCap = 'round';
        c.beginPath();
        c.moveTo(w * 0.73, h * 0.05);
        c.lineTo(w * 0.69, h * 0.95);
        c.lineWidth = w * 0.05;
        c.strokeStyle = 'rgba(40,8,8,0.9)';
        c.stroke();
        c.lineWidth = w * 0.024;
        c.strokeStyle = '#D9877A';
        c.stroke();
      },
      256,
      EA,
    );
    const iris = canvasTex(
      s,
      (c, w) => {
        const m = w / 2;
        radial(c, m, m, m, [
          [0, '#FF3030'],
          [0.7, '#C3101E'],
          [0.93, '#5A0508'],
          [1, 'rgba(40,0,0,0)'],
        ]);
        ring(c, m, m, m * 0.55, w * 0.018, '#1A0204');
        c.fillStyle = '#0A0102';
        c.beginPath();
        c.arc(m, m, m * 0.17, 0, TAU);
        c.fill();
        c.strokeStyle = '#0A0102';
        c.lineWidth = m * 0.14;
        for (let i = 0; i < 3; i++) {
          const a = -Math.PI / 2 + (i * TAU) / 3;
          c.beginPath();
          c.arc(m + Math.cos(a) * m * 0.55, m + Math.sin(a) * m * 0.55, m * 0.18, 0, TAU);
          c.fill();
          c.beginPath();
          c.arc(m, m, m * 0.55, a, a + 0.6);
          c.stroke();
        }
      },
      256,
    );
    const wMat = spriteMat(s, white, { blend: 'alpha', opacity: 0 });
    const iMat = spriteMat(s, iris, { blend: 'alpha', opacity: 0 });
    part(eye, new THREE.PlaneGeometry(W, W * EA), wMat).renderOrder = 30;
    const irisMesh = part(eye, new THREE.PlaneGeometry(0.26, 0.26), iMat, 0, 0, 0.003);
    irisMesh.renderOrder = 31;
    eye.scale.set(1, 0.02, 1);
    s.tl.set([wMat, iMat], { opacity: 1 }, 0);
    s.tl.to(eye.scale, { y: 1, duration: 0.12, ease: 'power3.out' }, 0);
    s.tl.to(irisMesh.rotation, { z: -TAU * 1.5, duration: 0.6, ease: 'power2.inOut' }, 0.04);
    s.tl.to(eye.scale, { y: 0.02, duration: 0.08, ease: 'power2.in' }, 0.62);
    s.drop(eye, 0.7, 0.05);
    lamp(s, 0.04, s.p(0, 1.14, 0.3), '#FF2A2A', 6, 0.6);
    // Chidori: a chirping ball of lightning in the hand, then the Raikiri dash under the slab
    const orb = s.p(0.8, -0.6, 0.3);
    s.at(0.16, () => {
      s.fx.sphere(orb, { color: '#BFE9FF', radius: 0.13, duration: 0.6, mode: 'energy', intensity: 4, grow: 0.08 });
      s.fx.light(orb, { color: '#8FD8FF', intensity: 12, duration: 0.6, distance: 4 });
    });
    for (let i = 0; i < 7; i++) {
      const a = s.rng() * TAU;
      const r = 0.22 + s.rng() * 0.2;
      zap(s, 0.18 + i * 0.055, orb, s.p(0.8 + Math.cos(a) * r, -0.6 + Math.sin(a) * r, 0.3 + (s.rng() - 0.5) * 0.2), { color: '#A8E4FF', width: 0.006, jitter: 0.3, segments: 6, branches: 1, duration: 0.08, intensity: 5 });
    }
    s.at(0.2, () => sparks(s, orb, { color: ['#BFE9FF', '#FFFFFF'], count: 16, speed: [1, 2.5], gravity: 0 }));
    s.at(0.58, () => {
      s.fx.slash(s.p(0.12, -0.72, 0.35), { color: '#9FDCFF', angle: 0.15, length: 1.7, width: 0.05, duration: 0.14, intensity: 5 });
      streaks(s, orb, s.right.clone().negate(), { color: ['#BFE9FF', '#FFFFFF'], count: 12, spread: [0.1, 0.06, 0.05] });
    });
    sfx(s, 0.16, 'mythic_charge', 0.3, 1.7);
    sfx(s, 0.58, 'vfx_slash', 0.35, 1.3);
  },

  // Killua — Godspeed "Whirlwind": a crackling afterimage zig-zags around the slab in four bounds, then a ChocoRobot box drops in as the reward.
  'killua-zoldyck': (s) => {
    const B = '#9FE6FF';
    const pts = [s.p(-0.95, 0.85, 0.2), s.p(0.92, 0.45, 0.25), s.p(-0.92, -0.08, 0.3), s.p(0.9, -0.55, 0.3), s.p(-0.5, -1.02, 0.38)];
    const legs = pts.length - 1;
    const LEG = 0.065;
    const runner = prop(s, new THREE.SphereGeometry(0.05, 12, 8), glowMat(s, '#FFFFFF', { intensity: 3 }).material, pts[0]);
    along(s, runner, pts, 0, LEG * legs);
    trailFor(s, runner, 0, LEG * legs, { color: B, width: 0.06, length: 14, intensity: 2.2 });
    for (let i = 0; i < legs; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      zap(s, (i + 0.9) * LEG, a, b, { color: B, width: 0.007, jitter: 0.08, segments: 8, branches: 0, duration: 0.1, intensity: 4.5 });
      s.at((i + 1) * LEG, () => sparks(s, b, { count: 6, color: [B, '#FFFFFF'], speed: [1.5, 3] }));
    }
    s.drop(runner, LEG * legs, 0.06);
    lamp(s, 0, s.center.clone().addScaledVector(s.toCam, 0.6), B, 8, 0.35);
    // ChocoRobot-kun
    const box = group(s);
    faceCam(s, box, -0.15);
    part(box, new THREE.BoxGeometry(0.2, 0.25, 0.07), solidMat(s, '#5A2E1A', { metal: 0.1, rough: 0.55, emissive: '#2A140A', emissiveIntensity: 0.6 }));
    const label = canvasTex(
      s,
      (c, w, h) => {
        c.fillStyle = '#C8302A';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#F2E9D8';
        c.fillRect(w * 0.18, h * 0.16, w * 0.64, h * 0.5);
        c.fillStyle = '#1C1C1C';
        c.fillRect(w * 0.3, h * 0.3, w * 0.12, h * 0.1);
        c.fillRect(w * 0.58, h * 0.3, w * 0.12, h * 0.1);
        c.fillRect(w * 0.36, h * 0.5, w * 0.28, h * 0.05);
        c.strokeStyle = '#F2E9D8';
        c.lineWidth = w * 0.03;
        c.beginPath();
        c.moveTo(w * 0.5, h * 0.16);
        c.lineTo(w * 0.5, h * 0.07);
        c.stroke();
        c.fillStyle = '#FFD84A';
        c.beginPath();
        c.arc(w * 0.5, h * 0.06, w * 0.05, 0, TAU);
        c.fill();
        text(c, 'CHOCO ROBO', { x: w / 2, y: h * 0.82, size: w * 0.11, font: 'mono', fill: '#FFD84A', maxWidth: w * 0.9 });
      },
      128,
      1.25,
    );
    part(box, new THREE.PlaneGeometry(0.2, 0.25), spriteMat(s, label, { blend: 'alpha' }), 0, 0, 0.0355).renderOrder = 31;
    const land = onDisc(s, 0.72, 0.28, 0.14);
    const TL = 0.56;
    fly(s, box, { from: s.p(0.95, 1.4, 0.25), to: land, t: 0.36, dur: TL - 0.36, ease: 'power2.in' });
    s.tl.to(box.position, { y: land.y + 0.06, duration: 0.07, ease: 'power2.out', yoyo: true, repeat: 1 }, TL);
    s.at(TL, () => {
      glint(s, land.clone().setY(land.y + 0.16), { color: '#FFE7B0', size: 0.3 });
      smoke(s, onDisc(s, 0.72, 0.28, 0.02), { count: 3, size: [0.06, 0.12] });
    });
    s.drop(box, 0.95, 0.2);
    sfx(s, 0, 'card_whoosh', 0.3, 1.6);
    sfx(s, TL, 'card_place', 0.35, 1.5);
  },

  // Rimuru — the slime himself plops onto the pedestal (squash and bounce), then « Predator » opens a void that swallows the charge in the air.
  'rimuru-tempest': (s) => {
    const slime = group(s);
    faceCam(s, slime);
    const body = part(slime, new THREE.SphereGeometry(0.16, 32, 20), solidMat(s, '#63CCFF', { metal: 0, rough: 0.08, emissive: '#1C6FA0', emissiveIntensity: 0.7, opacity: 0.9 }), 0, 0.13, 0);
    body.scale.set(1.1, 0.82, 1);
    const eyeMat = solidMat(s, '#0D1620', { metal: 0, rough: 0.4 });
    const eyeGeo = new THREE.SphereGeometry(0.018, 10, 8);
    for (const x of [-0.055, 0.055]) part(slime, eyeGeo, eyeMat, x, 0.16, 0.152).scale.set(0.7, 1.4, 0.5);
    const land = onDisc(s, 0.74, 0.28, 0);
    const mid = land.clone().setY(land.y + 0.13);
    fly(s, slime, { from: s.p(1.05, 1.3, 0.3), to: land, dur: 0.22, ease: 'power2.in' });
    s.tl.to(slime.scale, { x: 1.35, y: 0.6, z: 1.35, duration: 0.06, ease: 'power2.out' }, 0.22);
    s.tl.to(slime.scale, { x: 0.9, y: 1.18, z: 0.9, duration: 0.1, ease: 'sine.inOut' }, 0.28);
    s.tl.to(slime.position, { y: land.y + 0.1, duration: 0.09, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.3);
    s.tl.to(slime.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'elastic.out(1, 0.45)' }, 0.38);
    s.at(0.22, () => {
      burst(s, { count: 14, at: mid, spread: 0.06, velocity: { dir: [0, 1, 0], cone: 1.2, speed: [1, 2.2] }, life: [0.3, 0.5], size: [0.015, 0.03], color: ['#7FD8FF', '#BFEFFF'], gravity: 6, drag: 1, shape: 'dot', intensity: [1.6, 2.4] });
      s.fx.light(mid, { color: '#5CC8FF', intensity: 8, duration: 0.4, distance: 3 });
    });
    // « Predator »: a void opens on the slime and everything in the air is sucked in
    s.at(0.5, () => {
      s.fx.sphere(mid, { mode: 'void', color: '#5CC8FF', radius: 0.22, duration: 0.36, intensity: 3, grow: 0.1 });
      burst(s, { count: 36, at: mid, ring: { radius: [0.55, 0.75] }, velocity: { radial: [-2.2, -1.7] }, life: [0.28, 0.34], size: [0.014, 0.03], color: ['#5CC8FF', '#F2C14E', '#FFFFFF'], shape: 'spark', stretch: 0.05, intensity: [2, 3] });
    });
    word(s, '« PREDATOR »', { t: 0.52, where: 'above', w: 1.15, font: 'mono', fill: '#F2C14E', stroke: '#0E2A3A', hold: 0.42, halo: '#5CC8FF' });
    // gulp, a golden glint, gone
    s.tl.to(slime.scale, { x: 1.3, y: 0.85, z: 1.3, duration: 0.08, ease: 'power2.out' }, 0.84);
    s.tl.to(slime.scale, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'back.out(3)' }, 0.92);
    s.at(0.92, () => glint(s, mid, { color: '#F2C14E', size: 0.36 }));
    lamp(s, 0.9, mid, '#F2C14E', 6, 0.3);
    sfx(s, 0.22, 'card_place', 0.35, 1.7);
    sfx(s, 0.5, 'mythic_void', 0.3, 1.5);
    s.drop(slime, 1.0, 0.2);
  },

  // Senku — a flask of revival fluid fizzes over beside the slab: "10.000.000.000%".
  'senku-ishigami': (s) => {
    const at = s.p(-0.86, -0.45, 0.25);
    const flask = group(s, at);
    flask.rotation.z = 0.1;
    const glass = solidMat(s, '#DDF3FF', { metal: 0, rough: 0.04, emissive: '#2A4A5A', emissiveIntensity: 0.35, opacity: 0.4 });
    part(flask, new THREE.CylinderGeometry(0.045, 0.15, 0.22, 24, 1, true), glass);
    part(flask, new THREE.CylinderGeometry(0.04, 0.04, 0.12, 16, 1, true), glass, 0, 0.17, 0);
    part(flask, new THREE.TorusGeometry(0.043, 0.008, 6, 20), glass, 0, 0.23, 0).rotation.x = Math.PI / 2;
    part(flask, new THREE.CylinderGeometry(0.088, 0.146, 0.12, 24), glowMat(s, '#7CFF5A', { intensity: 1.6, opacity: 0.85 }).material, 0, -0.045, 0);
    popIn(s, flask, 0, 0.2);
    const neck = at.clone().add(new THREE.Vector3(-0.024, 0.24, 0));
    s.at(0.06, () =>
      burst(s, { count: 14, at: neck, spread: 0.03, velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.3, 0.8] }, life: [0.4, 0.7], size: [0.012, 0.026], color: ['#9CFF7A', '#E6FFD8'], gravity: -1.2, drag: 1.2, shape: 'ring', intensity: [1.6, 2.4] }),
    );
    s.at(0.3, () => {
      burst(s, { count: 18, at: neck, spread: 0.02, velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.2, 2.4] }, life: [0.3, 0.55], size: [0.015, 0.03], color: ['#7CFF5A', '#C8FFB0'], gravity: 5, drag: 0.8, shape: 'dot', intensity: [2, 3] });
      glint(s, neck, { color: '#DFFFD0', size: 0.3 });
      s.fx.light(neck, { color: '#7CFF5A', intensity: 3.7, duration: 0.41, distance: 2 });
    });
    word(s, '10.000.000.000%', { t: 0.14, where: 'above', w: 1.8, fill: '#EFFFE6', stroke: '#2F6B1E', italic: true, skew: -0.12, hold: 0.45 });
    sfx(s, 0.3, 'mythic_glass', 0.22, 1.7);
    s.drop(flask, 0.66, 0.2);
  },

  // Zenitsu — fast asleep (a snot bubble swells, "Zzz")… the bubble pops: Thunderclap and Flash, one golden cut across the whole frame.
  'zenitsu-agatsuma': (s) => {
    const bub = prop(s, new THREE.SphereGeometry(1, 24, 16), glowMat(s, '#CFEFFF', { intensity: 1.3, opacity: 0.85, fresnel: true }).material, s.p(-0.58, 0.6, 0.28));
    bub.scale.setScalar(0.02);
    s.tl.to(bub.scale, { x: 0.1, y: 0.1, z: 0.1, duration: 0.2, ease: 'sine.inOut' }, 0);
    s.tl.to(bub.scale, { x: 0.075, y: 0.075, z: 0.075, duration: 0.06, ease: 'sine.inOut' }, 0.2);
    s.tl.to(bub.scale, { x: 0.12, y: 0.12, z: 0.12, duration: 0.07, ease: 'power1.in' }, 0.26);
    const ZZ: readonly (readonly [string, number, number, number])[] = [
      ['z', 0.22, 0.78, 0.3],
      ['z', 0.5, 0.5, 0.38],
      ['Z', 0.78, 0.2, 0.48],
    ];
    const zz = sprite(s, {
      draw: (c, w, h) => {
        for (const [ch, x, y, k] of ZZ) text(c, ch, { x: w * x, y: h * y, size: h * k, fill: '#F2F6FF', stroke: '#2B3550', lineWidth: h * k * 0.12, italic: true });
      },
      w: 0.34,
      at: s.p(-0.86, 0.84, 0.22),
      blend: 'alpha',
      opacity: 0,
    });
    s.tl.to(zz.mat, { opacity: 1, duration: 0.08 }, 0.02);
    s.tl.to(zz.obj.position, { y: zz.obj.position.y + 0.14, duration: 0.33, ease: 'sine.out' }, 0);
    s.drop(zz.obj, 0.3, 0.06);
    const T = 0.34;
    s.at(T, () => {
      s.fx.remove(bub);
      burst(s, { count: 8, at: bub.position, spread: 0.04, velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.6, 1.4] }, life: [0.15, 0.3], size: [0.01, 0.02], color: ['#DDF4FF'], gravity: 3, shape: 'dot', intensity: [1.4, 2] });
      s.fx.hitStop(0.04);
      s.fx.slash(s.p(0, -0.38, 0.32), { color: '#FFD447', angle: -0.05, length: 2.8, width: 0.06, duration: 0.14, intensity: 5.5 });
      s.fx.bolt(s.p(-1.4, -0.32, 0.32), s.p(1.4, -0.45, 0.32), { color: '#FFE27A', width: 0.01, jitter: 0.035, segments: 16, branches: 2, duration: 0.13, intensity: 5 });
      streaks(s, s.p(0, -0.38, 0.3), s.right, { color: ['#FFE27A', '#FFFFFF'], count: 18, spread: [0.9, 0.06, 0.05] });
      sparks(s, s.p(1.35, -0.44, 0.3), { color: ['#FFD447', '#FFF8D0'], count: 14, dir: s.right, cone: 0.9, speed: [2, 5] });
      s.fx.light(s.p(0, -0.4, 0.5), { color: '#FFD447', intensity: 14, duration: 0.35, distance: 4 });
      s.fx.flash('#FFE9A8', 0.042, 0.1);
    });
    // ...and the blade clicks home in its sheath
    s.at(T + 0.3, () => glint(s, s.p(1.0, -0.62, 0.3), { color: '#FFF2C0', size: 0.26 }));
    sfx(s, T, 'vfx_slash', 0.4, 1.35);
    sfx(s, T + 0.3, 'ui_click', 0.55, 0.75);
  },

  // Gael — ash falls, his broken greatsword stabs into the pedestal, the Dark Soul throbs above the slab and red lightning rains around it.
  'slave-knight-gael': (s) => {
    const RED = '#E0283A';
    s.at(0, () =>
      flakes(s, s.p(0, 1.25, 0), { color: ['#5A5550', '#2E2B28', '#8A8279'], count: 34, spread: [1.4, 0.15, 0.5], shape: 'square', size: [0.012, 0.03], speed: [0.1, 0.3], dir: [0, -1, 0], cone: 0.6, gravity: 0.35, life: [1.0, 1.5] }),
    );
    const sword = group(s);
    const steel = solidMat(s, '#5E5A55', { metal: 0.85, rough: 0.55, emissive: '#2A0C0C', emissiveIntensity: 0.5 });
    const blade: readonly Pt[] = [
      [-0.01, 0],
      [0.03, 0.05],
      [0.02, 0.08],
      [0.055, 0.13],
      [0.055, 0.95],
      [-0.055, 0.95],
      [-0.055, 0.18],
      [-0.035, 0.1],
      [-0.045, 0.06],
    ];
    part(sword, pivotGeo(blade, 0.022), steel);
    part(sword, new THREE.BoxGeometry(0.3, 0.04, 0.06), steel, 0, 0.97, 0);
    part(sword, new THREE.CylinderGeometry(0.018, 0.018, 0.24, 10), solidMat(s, '#3A2A20', { metal: 0, rough: 0.8 }), 0, 1.11, 0);
    part(sword, new THREE.SphereGeometry(0.032, 12, 8), steel, 0, 1.25, 0);
    sword.rotation.z = 0.12;
    const land = onDisc(s, -0.8, 0.1, -0.06);
    fly(s, sword, { from: land.clone().setY(land.y + 1.7), to: land, dur: 0.14, ease: 'power3.in' });
    s.at(0.14, () => {
      sparks(s, land, { color: ['#FFB070', '#FF5030'], count: 18, speed: [2, 4.5], cone: 1.1 });
      shards(s, land, { color: ['#8C857A', '#5E584F'], count: 8, cone: 1 });
      smoke(s, land, { count: 5, color: ['#4A4440', '#2E2A27'], size: [0.15, 0.3] });
      s.fx.crack(onDisc(s, -0.8, 0.1, 0.004), { color: RED, radius: 0.45, duration: 0.9, intensity: 2 });
      s.fx.shake(0.16);
      s.fx.light(land, { color: '#FF4A3A', intensity: 10, duration: 0.45, distance: 3 });
    });
    // the Dark Soul
    const soul = s.p(0, 1.2, -0.1);
    s.at(0.26, () => {
      s.fx.sphere(soul, { mode: 'void', color: '#D01A30', radius: 0.17, duration: 0.75, intensity: 3.5, grow: 0.18 });
      s.fx.light(soul, { color: '#C2182B', intensity: 8, duration: 0.7, distance: 3 });
      motes(s, soul, { color: ['#FF3A4A', '#7A0A14'], count: 20, spread: 0.3, shape: 'ember' });
    });
    // red lightning rains around the pedestal (sides and back, never across the portrait for long)
    const spots: readonly Pt[] = [
      [0.84, 0.2],
      [-0.7, 0.5],
      [0.45, -0.7],
      [-0.86, -0.25],
      [0.66, 0.55],
    ];
    spots.forEach(([x, z], i) => {
      const g = onDisc(s, x, z, 0.01);
      const t = 0.36 + i * 0.07;
      zap(s, t, g.clone().add(new THREE.Vector3(0.15, 2.5, -0.1)), g, { color: RED, width: 0.012, jitter: 0.1, segments: 12, branches: 2, duration: 0.14, intensity: 5 });
      s.at(t + 0.02, () => {
        sparks(s, g, { color: ['#FF6A6A', '#FFD0C8'], count: 8, speed: [1.5, 3.5], cone: 1 });
        s.fx.light(g, { color: RED, intensity: 7, duration: 0.2, distance: 2.5 });
      });
    });
    sfx(s, 0.14, 'clash_hit', 0.4, 0.75);
    sfx(s, 0.36, 'mythic_thunder', 0.3, 1.25);
    s.drop(sword, 0.95, 0.25);
  },

  // Chun-Li — Hyakuretsukyaku: a flurry of blurred kick arcs hammers beside the slab (百裂脚), then a Kikoken skims under it.
  'chun-li': (s) => {
    for (let i = 0; i < 9; i++) {
      const at = s.p(0.86 + (s.rng() - 0.5) * 0.24, -0.25 + (s.rng() - 0.5) * 0.45, 0.3);
      const ang = -0.8 + s.rng() * 1.6;
      s.at(i * 0.038, () => {
        s.fx.slash(at, { color: i % 2 ? '#FFE08A' : '#8FB4FF', angle: ang, length: 0.6, width: 0.045, duration: 0.11, intensity: 4.5, curve: 0.06 });
        burst(s, { count: 3, at, spread: 0.02, life: [0.1, 0.18], size: [0.05, 0.09], endScale: 0.2, color: ['#FFFFFF', '#FFE9A8'], shape: 'star', intensity: [3, 4] });
        if (i % 3 === 0) s.fx.shockwave(at, { color: '#FFF2C8', radius: 0.2, duration: 0.14, facing: 'camera', intensity: 2.5, thickness: 0.18 });
      });
    }
    lamp(s, 0, s.p(0.86, -0.25, 0.5), '#FFE08A', 8, 0.45);
    word(s, '百裂脚', { t: 0.06, at: s.p(0.92, 0.62, 0.2), w: 0.85, font: 'cjk', fill: '#FBC02D', stroke: '#1E3A8A', hold: 0.42, aspect: 0.4 });
    // Kikoken
    const ki = group(s);
    part(ki, new THREE.SphereGeometry(0.085, 20, 14), glowMat(s, '#BFE0FF', { intensity: 3 }).material);
    part(ki, new THREE.SphereGeometry(0.14, 20, 14), glowMat(s, '#4F9BFF', { intensity: 2.2, fresnel: true }).material);
    popIn(s, ki, 0.4, 0.08);
    fly(s, ki, {
      from: s.p(0.78, -0.98, 0.35),
      to: s.p(-1.8, -0.98, 0.3),
      t: 0.4,
      dur: 0.32,
      ease: 'power1.in',
      trail: { color: '#5AA9FF', width: 0.12, length: 14 },
      onArrive: () => sparks(s, ki.position, { color: ['#8FC4FF', '#FFFFFF'], count: 10 }),
    });
    s.drop(ki, 0.74, 0.06);
    lamp(s, 0.4, s.p(0.6, -0.98, 0.5), '#5AA9FF', 9, 0.4);
    sfx(s, 0, 'vfx_impact', 0.35, 1.8);
    sfx(s, 0.4, 'card_whoosh', 0.35, 0.85);
  },

  // Kazuya — an Electric Wind God Fist crackles beside the slab, Devil wings unfurl behind it, the third-eye laser scorches the pedestal.
  'kazuya-mishima': (s) => {
    const hit = s.p(0.82, -0.42, 0.3);
    s.at(0, () => {
      s.fx.slash(s.p(0.78, -0.62, 0.3), { color: '#B388FF', angle: 1.25, length: 0.9, width: 0.07, duration: 0.15, intensity: 5, curve: 0.1 });
      for (let i = 0; i < 4; i++) {
        s.fx.bolt(hit, s.p(0.82 + Math.cos(i * 1.7) * 0.35, -0.42 + Math.sin(i * 1.7) * 0.35, 0.3), { color: '#9DB4FF', width: 0.007, jitter: 0.3, segments: 5, branches: 0, duration: 0.1, intensity: 6 });
      }
      burst(s, { count: 20, at: hit, spread: 0.03, velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 5] }, life: [0.12, 0.3], size: [0.02, 0.05], color: ['#7FA2FF', '#E0D4FF', '#FFFFFF'], gravity: 2, drag: 2, shape: 'shard', spin: [-10, 10], intensity: [2.6, 3.6] });
      glint(s, hit, { color: '#D9CCFF', size: 0.45 });
      s.fx.light(hit, { color: '#8C6CFF', intensity: 14, duration: 0.35, distance: 4 });
      s.fx.shake(0.15);
    });
    // Devil wings
    const wingMat = solidMat(s, '#140A1E', { metal: 0.3, rough: 0.45, emissive: '#4A148C', emissiveIntensity: 0.6 });
    const wingGeo = pivotGeo(WING, 0.02, 1.05);
    for (const side of [-1, 1]) {
      const g = group(s, s.p(side * 0.4, 0.45, -0.22));
      faceCam(s, g);
      part(g, wingGeo, wingMat).scale.x = side;
      const z0 = g.rotation.z;
      g.scale.set(0.001, 0.001, 1);
      s.tl.to(g.scale, { x: 1, y: 1, duration: 0.2, ease: 'power3.out' }, 0.12);
      s.tl.fromTo(g.rotation, { z: z0 - side * 0.9 }, { z: z0, duration: 0.26, ease: 'back.out(1.8)', immediateRender: false }, 0.12);
      s.tl.to(g.rotation, { z: z0 + side * 0.12, duration: 0.12, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.5);
      s.drop(g, 0.92, 0.22);
    }
    s.at(0.2, () => motes(s, s.p(0, 0.55, -0.2), { color: ['#9C5CFF', '#E53935'], count: 22, spread: [1.2, 0.4, 0.1], shape: 'ember' }));
    // third-eye laser
    const eyeP = s.p(0.02, 0.98, 0.12);
    const tgt = onDisc(s, -0.82, 0.35, 0.01);
    s.at(0.45, () => {
      glint(s, eyeP, { color: '#FF4D6A', size: 0.4 });
      s.fx.beam(eyeP, tgt, { color: '#FF3B5C', width: 0.035, duration: 0.14, intensity: 6, attack: 0.02 });
    });
    s.at(0.49, () => {
      sparks(s, tgt, { color: ['#FF6A80', '#FFD0D8'], count: 18, speed: [2, 4.5], cone: 1.1 });
      smoke(s, tgt, { count: 4, color: ['#3A2440', '#24182A'] });
      s.fx.crack(tgt, { color: '#FF3B5C', radius: 0.25, duration: 0.7, intensity: 2 });
      s.fx.light(tgt, { color: '#FF3B5C', intensity: 12, duration: 0.4, distance: 3 });
    });
    sfx(s, 0, 'vfx_impact', 0.4, 1.3);
    sfx(s, 0.45, 'mythic_laser', 0.22, 1.5);
  },

  // Raiden (MK) — his straw kasa is flung like a crackling frisbee around the slab, then teleports in a thunderclap… onto the slab's head.
  'raiden-mk': (s) => {
    const hat = group(s);
    const HH = 0.23;
    part(hat, new THREE.ConeGeometry(0.34, HH, 32, 1), solidMat(s, '#D9C08A', { metal: 0, rough: 0.9, emissive: '#4A3A18', emissiveIntensity: 0.2 }));
    part(hat, new THREE.TorusGeometry(0.335, 0.012, 6, 48), glowMat(s, '#9FD8FF', { intensity: 4 }).material, 0, -HH / 2, 0).rotation.x = Math.PI / 2;
    // woven straw ribs running down from a small apex knob, so it reads as a conical kasa
    part(hat, new THREE.CylinderGeometry(0.018, 0.03, 0.04, 12), solidMat(s, '#8A6A34', { metal: 0, rough: 0.85 }), 0, HH / 2 + 0.005, 0);
    const ribGeo = new THREE.BoxGeometry(0.01, Math.hypot(0.34, HH), 0.006);
    const ribMat = solidMat(s, '#7A5C2A', { metal: 0, rough: 0.9 });
    const slant = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      slant.set(-0.34 * Math.cos(a), HH, -0.34 * Math.sin(a)).normalize();
      const rib = part(hat, ribGeo, ribMat, 0.172 * Math.cos(a), 0.004, 0.172 * Math.sin(a));
      rib.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), slant);
    }
    const fwd = s.toCam.clone().setY(0).normalize();
    const c0 = s.p(0, -0.35, 0);
    hat.position.copy(c0).addScaledVector(s.right, -1.25);
    popIn(s, hat, 0, 0.12);
    const D = 0.5;
    orbit(s, [hat], { t: 0, dur: D, radius: [1.25, 0.95], speed: -12.6, center: c0, axisA: s.right, axisB: fwd, phase: Math.PI, squash: 0.8 });
    let spin = 24;
    s.fx.onUpdate((dt) => {
      hat.rotateY(-dt * spin);
    });
    trailFor(s, hat, 0, D, { color: '#9FD8FF', width: 0.05, length: 16, intensity: 2 });
    for (let i = 1; i <= 4; i++) s.at(i * 0.1, () => sparks(s, hat.position, { color: ['#BFE6FF', '#FFFFFF'], count: 4, speed: [0.8, 2] }));
    // thunder teleport
    s.at(D, () => {
      const p = hat.position.clone();
      s.fx.bolt(p.clone().setY(p.y + 2.6), p, { color: '#DDF2FF', width: 0.014, jitter: 0.1, segments: 12, branches: 2, duration: 0.16, intensity: 6 });
      sparks(s, p, { color: ['#BFE6FF', '#FFFFFF'], count: 18, speed: [2, 4] });
      s.fx.light(p, { color: '#BFE6FF', intensity: 14, duration: 0.35, distance: 4 });
      s.fx.flash('#E6F4FF', 0.14, 0.18);
      hat.visible = false;
    });
    // ...and it lands, jaunty, on top of the slab
    s.at(D + 0.1, () => {
      s.onSlab(0, 0.97, 0, hat.position);
      // tilted sideways in the screen plane (roll about the flattened view axis), so the cone stays side-on
      hat.quaternion.setFromAxisAngle(fwd, 0.22);
      spin = 0.8;
      hat.visible = true;
      glint(s, hat.position, { color: '#DDF2FF', size: 0.4 });
      sparks(s, hat.position, { color: ['#9FD8FF', '#FFFFFF'], count: 10, speed: [1, 2.5] });
    });
    sfx(s, 0, 'card_whoosh', 0.35, 1.1);
    sfx(s, D, 'mythic_portal', 0.3, 1.7);
    s.drop(hat, 0.98, 0.2);
  },

  // Pikachu — two black-tipped ears peek up from behind the slab, twitch… "PIKA-CHUUU!" and a Thunderbolt leaps from their tips.
  pikachu: (s) => {
    const ears = group(s);
    faceCam(s, ears);
    const low = s.p(0, 0.12, -0.14);
    const high = s.p(0, 0.85, -0.14);
    ears.position.copy(low);
    const yellow = solidMat(s, '#FDD835', { metal: 0, rough: 0.55, emissive: '#6A5200', emissiveIntensity: 0.6 });
    const black = solidMat(s, '#151515', { metal: 0, rough: 0.6 });
    const earGeo = new THREE.ConeGeometry(0.08, 0.36, 18);
    earGeo.translate(0, 0.18, 0);
    const tipGeo = new THREE.ConeGeometry(0.038, 0.165, 18);
    tipGeo.translate(0, 0.0825, 0);
    const pivots: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const pv = new THREE.Group();
      pv.position.set(side * 0.26, 0, 0);
      pv.rotation.z = -side * 0.38;
      pv.scale.z = 0.55;
      ears.add(pv);
      part(pv, earGeo, yellow);
      part(pv, tipGeo, black, 0, 0.198, 0);
      pivots.push(pv);
    }
    s.tl.to(ears.position, { x: high.x, y: high.y, z: high.z, duration: 0.18, ease: 'back.out(2.2)' }, 0.02);
    pivots.forEach((pv, i) => {
      s.tl.to(pv.rotation, { z: i ? '-=0.22' : '+=0.22', duration: 0.06, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.2 + i * 0.03);
    });
    s.at(0.36, () => {
      ears.updateMatrixWorld(true);
      pivots.forEach((pv, i) => {
        const tip = pv.localToWorld(new THREE.Vector3(0, 0.36, 0));
        s.fx.bolt(tip, s.p(i ? 0.85 : -0.8, 2.1, 0), { color: '#FFE45A', width: 0.012, jitter: 0.15, segments: 10, branches: 2, duration: 0.22, intensity: 6 });
        sparks(s, tip, { color: ['#FFE45A', '#FFFFFF'], count: 12, speed: [1.5, 3.5] });
      });
      s.fx.light(high, { color: '#FFE45A', intensity: 14, duration: 0.45, distance: 4 });
      s.fx.flash('#FFF4B0', 0.12, 0.18);
    });
    word(s, 'PIKA-CHUUU!', { t: 0.34, at: s.p(0, 1.45, 0.1), w: 1.25, fill: '#FFE45A', stroke: '#2A1A00', italic: true, skew: -0.15, hold: 0.4 });
    s.tl.to(ears.position, { x: low.x, y: low.y, z: low.z, duration: 0.12, ease: 'power2.in' }, 0.78);
    s.drop(ears, 0.92, 0.05);
    sfx(s, 0.04, 'ui_hover', 0.45, 1.5);
    sfx(s, 0.34, 'mythic_charge', 0.3, 1.9);
  },

  // Raiden (MGR) — Blade Mode: time snaps, six HF cuts slice the frame, then Zandatsu: a glowing electrolyte spine is torn out and crushed.
  raiden: (s) => {
    s.at(0, () => s.fx.hitStop(0.05));
    for (let i = 0; i < 6; i++) {
      const at = s.p((s.rng() - 0.5) * 0.5, (s.rng() - 0.5) * 0.8, 0.32);
      const ang = (i * 2.399) % Math.PI;
      s.at(0.03 + i * 0.045, () => s.fx.slash(at, { color: i % 2 ? '#FF3344' : '#EAF4FF', angle: ang, length: 2.2, width: 0.022, duration: 0.12, intensity: 6 }));
    }
    s.at(0.3, () => shards(s, s.p(0, 0, 0.3), { color: ['#FF4455', '#E6E9EE'], count: 18, speed: [1.5, 3.5] }));
    // the HF blade sweeps up beside the slab (down → right → up, never across the portrait)
    const kat = group(s, s.p(0.86, -0.62, 0.22));
    const BL: readonly Pt[] = [
      [-0.03, 0],
      [0.03, 0],
      [0.03, 0.94],
      [0.004, 1.04],
      [-0.03, 0.97],
    ];
    part(kat, pivotGeo(BL, 0.008), solidMat(s, '#E8ECF2', { metal: 0.55, rough: 0.28, emissive: '#8A96A8', emissiveIntensity: 0.25 }));
    // the HF edge: only a thin red strip glows, so the steel body still reads
    part(kat, new THREE.BoxGeometry(0.008, 0.92, 0.01), glowMat(s, '#FF3344', { intensity: 1.6 }).material, 0.03, 0.47, 0);
    part(kat, new THREE.CylinderGeometry(0.045, 0.045, 0.012, 16), solidMat(s, '#2A2A2E', { metal: 0.8, rough: 0.4 }));
    part(kat, new THREE.BoxGeometry(0.03, 0.24, 0.022), solidMat(s, '#18181C', { metal: 0.2, rough: 0.7 }), 0, -0.126, 0);
    faceCam(s, kat, -0.5);
    const z0 = kat.rotation.z;
    popIn(s, kat, 0, 0.08);
    s.tl.fromTo(kat.rotation, { z: z0 - 2.8 }, { z: z0, duration: 0.32, ease: 'power3.out' }, 0);
    trailFor(s, kat, 0, 0.3, { color: '#FF3344', width: 0.06, length: 8, offset: [0, 0.98, 0] });
    s.drop(kat, 0.85, 0.2);
    // Zandatsu
    const sAt = s.p(-0.86, -0.32, 0.22);
    const spine = group(s, sAt);
    faceCam(s, spine, 0.15);
    const vert = new THREE.BoxGeometry(0.11, 0.045, 0.05);
    const vMat = glowMat(s, '#3FD6FF', { intensity: 2.6 }).material;
    for (let i = 0; i < 6; i++) part(spine, vert, vMat, 0, -0.2 + i * 0.08, 0).scale.x = 1 - Math.abs(i - 2.5) * 0.12;
    part(spine, new THREE.CylinderGeometry(0.012, 0.012, 0.5, 8), glowMat(s, '#BFF2FF', { intensity: 3 }).material);
    popIn(s, spine, 0.36, 0.14);
    s.tl.to(spine.scale, { x: 1.5, y: 0.25, z: 1.5, duration: 0.05, ease: 'power2.in' }, 0.58);
    s.drop(spine, 0.63, 0.04);
    s.at(0.6, () => {
      shards(s, sAt, { color: ['#3FD6FF', '#BFF2FF'], count: 14, speed: [1.5, 3.2] });
      burst(s, { count: 22, at: sAt, spread: 0.08, velocity: { dir: s.right, cone: 0.45, speed: [2, 3.4] }, life: [0.2, 0.3], size: [0.014, 0.026], color: ['#3FD6FF', '#FFFFFF'], drag: 0.5, shape: 'dot', intensity: [2.4, 3.4] });
      glint(s, sAt, { color: '#BFF2FF', size: 0.42 });
      s.fx.light(sAt, { color: '#3FD6FF', intensity: 12, duration: 0.45, distance: 4 });
    });
    word(s, 'ZANDATSU', { t: 0.6, where: 'above', w: 1.25, fill: '#FFFFFF', stroke: '#E0162B', italic: true, skew: -0.15, hold: 0.36 });
    sfx(s, 0, 'mythic_sword_draw', 0.35, 1.15);
    sfx(s, 0.6, 'mythic_glass', 0.25, 1.35);
  },

  // Shadow — a Chaos Emerald spins up beside the slab: "CHAOS CONTROL!", time ripples, four Chaos Spears fan out, the emerald blinks away.
  'shadow-the-hedgehog': (s) => {
    const at = s.p(-0.86, -0.4, 0.28);
    const gem = group(s, at);
    const gm = solidMat(s, '#2EE07A', { metal: 0.2, rough: 0.05, emissive: '#0F9A45', emissiveIntensity: 1.1, opacity: 0.95 });
    part(gem, new THREE.CylinderGeometry(0.075, 0.135, 0.06, 8), gm, 0, 0.03, 0);
    part(gem, new THREE.ConeGeometry(0.135, 0.16, 8), gm, 0, -0.08, 0).rotation.x = Math.PI;
    gem.rotation.x = 0.35;
    popIn(s, gem, 0, 0.2);
    s.tl.to(gem.rotation, { y: TAU * 1.5, duration: 0.85, ease: 'power1.inOut' }, 0);
    s.at(0.1, () => glint(s, at, { color: '#CFFFE0', size: 0.36 }));
    lamp(s, 0.05, at, '#2EE07A', 8, 0.8);
    word(s, 'CHAOS CONTROL!', { t: 0.22, where: 'above', w: 1.5, fill: '#FFFFFF', stroke: '#C8102E', italic: true, skew: -0.15, hold: 0.42, halo: '#7CFFB0' });
    s.at(0.26, () => {
      s.fx.hitStop(0.05);
      s.fx.sphere(at, { mode: 'shell', color: '#8CFFC0', radius: 1.2, duration: 0.5, intensity: 2.2, grow: 0.3 });
      s.fx.shock(at, { strength: 0.022, duration: 0.45, radius: 0.6 });
    });
    // Chaos Spears: four, fanned away from the slab
    const spearGeo = shapeGeo(
      [
        [0, 0.2],
        [0.035, 0.03],
        [0.012, 0],
        [0.02, -0.18],
        [0, -0.13],
        [-0.02, -0.18],
        [-0.012, 0],
        [-0.035, 0.03],
      ],
      0.015,
    );
    const spearMat = glowMat(s, '#FFE14A', { intensity: 3 }).material;
    [1.75, 2.5, 3.3, 4.1].forEach((a, i) => {
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const sp = prop(s, spearGeo, spearMat);
      faceCam(s, sp, Math.atan2(-dx, dy));
      const to = s.p(-0.86 + dx * 1.3, -0.4 + dy * 1.3, 0.3);
      const t = 0.42 + i * 0.04;
      popIn(s, sp, 0.32 + i * 0.02, 0.1);
      fly(s, sp, { from: s.p(-0.86 + dx * 0.2, -0.4 + dy * 0.2, 0.3), to, t, dur: 0.14, ease: 'power2.in', trail: { color: '#FFD23A', width: 0.05, length: 10 }, onArrive: () => sparks(s, to, { color: ['#FFE14A', '#FFFFFF'], count: 8 }) });
      s.at(0.32 + i * 0.02, () => {
        sp.visible = true;
      });
      s.drop(sp, t + 0.15, 0.05);
    });
    // Chaos Control: the emerald blinks out
    s.at(0.86, () => {
      glint(s, at, { color: '#CFFFE0', size: 0.5 });
      sparks(s, at, { color: ['#7CFFB0', '#FFFFFF'], count: 12 });
    });
    s.drop(gem, 0.86, 0.06);
    sfx(s, 0.26, 'mythic_timestop', 0.3, 1.25);
    sfx(s, 0.42, 'mythic_laser', 0.2, 1.9);
  },

  // Tracer — three blue Blinks hop under the slab, then Recall rewinds her along the same path while the Chronal Accelerator spins backwards.
  tracer: (s) => {
    const P = [s.p(-0.95, -0.92, 0.38), s.p(-0.05, -1.02, 0.42), s.p(0.9, -0.9, 0.38)];
    P.forEach((p, i) => {
      s.at(i * 0.09, () => {
        s.fx.slash(p, { color: '#6FD3FF', angle: 0.02, length: 0.75, width: 0.05, duration: 0.12, intensity: 5 });
        streaks(s, p, s.right, { color: ['#9FE4FF', '#FFFFFF'], count: 8, spread: [0.25, 0.08, 0.05], speed: [6, 10] });
        glint(s, p, { color: '#FFB347', size: 0.22 });
        s.fx.light(p, { color: '#5FD0FF', intensity: 7, duration: 0.25, distance: 3 });
      });
    });
    // Recall: rewind along the blink path
    const orb = prop(s, new THREE.SphereGeometry(0.045, 12, 8), glowMat(s, '#DFF6FF', { intensity: 3 }).material);
    orb.visible = false;
    along(s, orb, [P[2]!, P[1]!, P[0]!], 0.36, 0.26, 'power1.inOut');
    s.at(0.36, () => {
      orb.visible = true;
    });
    trailFor(s, orb, 0.36, 0.62, { color: '#5FD0FF', width: 0.07, length: 18, intensity: 2.2 });
    s.drop(orb, 0.62, 0.05);
    // Chronal Accelerator: the hand winds back three turns
    const acc = group(s, s.p(0.95, 0.38, 0.2));
    faceCam(s, acc);
    part(acc, new THREE.TorusGeometry(0.15, 0.018, 8, 40), glowMat(s, '#5FD0FF', { intensity: 2.6 }).material);
    part(acc, new THREE.CircleGeometry(0.12, 32), glowMat(s, '#BFEFFF', { intensity: 1.4, opacity: 0.45 }).material);
    const handGeo = new THREE.BoxGeometry(0.014, 0.1, 0.004);
    handGeo.translate(0, 0.05, 0);
    const hand = part(acc, handGeo, glowMat(s, '#FFFFFF', { intensity: 3 }).material, 0, 0, 0.004);
    popIn(s, acc, 0.3, 0.14);
    s.tl.to(hand.rotation, { z: TAU * 3, duration: 0.42, ease: 'power2.inOut' }, 0.34);
    s.at(0.76, () => {
      glint(s, acc.position, { color: '#BFEFFF', size: 0.4 });
      s.fx.light(acc.position, { color: '#5FD0FF', intensity: 9, duration: 0.3, distance: 3 });
    });
    s.drop(acc, 0.82, 0.12);
    word(s, 'CHEERS, LOVE!', { t: 0.58, where: 'above', w: 1.3, fill: '#FFFFFF', stroke: '#FF8A00', italic: true, skew: -0.15, hold: 0.32 });
    sfx(s, 0, 'card_whoosh', 0.3, 1.7);
    sfx(s, 0.36, 'mythic_timestop', 0.25, 1.6);
  },

  // Zeus — a golden Greek-key ring blazes on the pedestal, storm clouds gather, and a keraunos is hurled from them into the stone.
  'zeus-gow': (s) => {
    emblem(
      s,
      (c, w) => {
        const m = w / 2;
        const r0 = m * 0.7;
        const r1 = m * 0.9;
        const N = 20;
        const key: readonly Pt[] = [
          [0, 0],
          [0, 1],
          [0.75, 1],
          [0.75, 0.3],
          [0.4, 0.3],
          [0.4, 0.62],
        ];
        const P = (u: number, v: number): Pt => {
          const a = (u / N) * TAU;
          const r = r0 + v * (r1 - r0);
          return [m + Math.cos(a) * r, m + Math.sin(a) * r];
        };
        glow(c, '#FFE6A0', 10, () => {
          ring(c, m, m, r1 + 10, 4, '#FFF4D6');
          ring(c, m, m, r0 - 10, 4, '#FFF4D6');
          c.strokeStyle = '#FFE9B0';
          c.lineWidth = 5;
          c.lineJoin = 'miter';
          for (let i = 0; i < N; i++) {
            c.beginPath();
            key.forEach(([u, v], j) => {
              const [x, y] = P(i + u, v);
              if (j) c.lineTo(x, y);
              else c.moveTo(x, y);
            });
            const [ax, ay] = P(i, 0);
            const [bx, by] = P(i + 1, 0);
            c.moveTo(ax, ay);
            c.lineTo(bx, by);
            c.stroke();
          }
        });
      },
      { at: onDisc(s, 0, 0.05, 0.012), where: 'floor', w: 1.95, px: 512, blend: 'add', color: '#FFD98A', hold: 0.72, spin: -0.35 },
    );
    // storm clouds over the slab, lit from inside
    s.at(0.06, () => smoke(s, s.p(0, 1.28, -0.3), { color: ['#6A7385', '#525A6A', '#7A8394'], count: 14, spread: 0.5, size: [0.35, 0.6], rise: [0.05, 0.2], opacity: [0.55, 0.75], life: [0.9, 1.3] }));
    lamp(s, 0.12, s.p(0, 1.32, -0.2), '#9FD8FF', 10, 0.12);
    lamp(s, 0.22, s.p(0.3, 1.28, -0.2), '#9FD8FF', 8, 0.12);
    // the keraunos forms in the clouds: a solid gold spindle, only a soft halo behind its zig-zag prongs
    const jav = group(s);
    const gold = solidMat(s, '#E8C35A', { metal: 0.9, rough: 0.28, emissive: '#7A5410', emissiveIntensity: 0.6 });
    const halo = glowMat(s, '#FFE6A0', { intensity: 1.3, opacity: 0.8 }).material;
    part(jav, new THREE.OctahedronGeometry(0.06), gold).scale.set(1, 7.5, 1);
    const prong = boltShape(0.42, 1.8, 0.02);
    part(jav, prong, gold, 0, 0.24, 0);
    part(jav, prong, gold, 0, -0.24, 0).rotation.z = Math.PI;
    const h1 = part(jav, prong, halo, 0, 0.24, -0.012);
    h1.scale.set(1.18, 1.08, 0.5);
    const h2 = part(jav, prong, halo, 0, -0.24, -0.012);
    h2.rotation.z = Math.PI;
    h2.scale.set(1.18, 1.08, 0.5);
    part(jav, new THREE.TorusGeometry(0.05, 0.012, 6, 20), gold).rotation.x = Math.PI / 2;
    const JS = 1.25;
    const A = s.p(0.5, 1.45, -0.05);
    const tip = onDisc(s, 0.88, 0.05, 0);
    const dir = tip.clone().sub(A).normalize();
    const C = tip.clone().addScaledVector(dir, -0.38 * JS);
    aimY(jav, dir, s.toCam);
    jav.scale.setScalar(0.001);
    s.tl.to(jav.scale, { x: JS, y: JS, z: JS, duration: 0.14, ease: 'back.out(2)' }, 0.22);
    // ...and is hurled into the stone
    const TH = 0.38;
    const TI = TH + 0.11;
    fly(s, jav, { from: A, to: C, t: TH, dur: TI - TH, ease: 'power3.in', trail: { color: '#BFE6FF', width: 0.08, length: 10 } });
    s.at(0.22, () => {
      jav.visible = true;
      sparks(s, A, { color: ['#DDF2FF', '#FFFFFF'], count: 10, speed: [1, 2.5] });
      s.fx.light(A, { color: '#BFE6FF', intensity: 8, duration: 0.3, distance: 3 });
    });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.4;
      zap(s, 0.24 + i * 0.045, A, A.clone().addScaledVector(s.right, Math.cos(a) * 0.3).addScaledVector(s.up, Math.sin(a) * 0.3), { color: '#BFE6FF', width: 0.005, jitter: 0.3, segments: 5, branches: 0, duration: 0.07, intensity: 5 });
    }
    s.at(TI, () => {
      s.fx.shockwave(onDisc(s, 0.88, 0.05, 0.02), { color: '#BFE6FF', radius: 1.2, duration: 0.45, facing: 'y', intensity: 2.6, thickness: 0.08 });
      sparks(s, tip, { color: ['#DDF2FF', '#FFFFFF'], count: 22, speed: [2.5, 5], cone: 1.2 });
      smoke(s, tip, { count: 5, size: [0.15, 0.3] });
      s.fx.crack(onDisc(s, 0.88, 0.05, 0.004), { color: '#7FC8FF', radius: 0.45, duration: 0.9, intensity: 2 });
      s.fx.light(tip, { color: '#BFE6FF', intensity: 16, duration: 0.45, distance: 4 });
      s.fx.shake(0.22);
      s.fx.fov(2.5);
      s.fx.flash('#E6F4FF', 0.12, 0.18);
    });
    zap(s, TI + 0.12, C, onDisc(s, 0.5, 0.35, 0.02), { color: '#BFE6FF', width: 0.006, jitter: 0.25, segments: 6, branches: 0, duration: 0.1, intensity: 5 });
    zap(s, TI + 0.22, C, onDisc(s, 0.95, -0.2, 0.02), { color: '#BFE6FF', width: 0.006, jitter: 0.25, segments: 6, branches: 0, duration: 0.1, intensity: 5 });
    sfx(s, 0.06, 'mythic_rumble', 0.25, 1.3);
    sfx(s, TI, 'mythic_thunder', 0.38, 0.95);
    s.drop(jav, 0.88, 0.2);
  },

  // Black Adam — Kahndaq's sand swirls, two black obelisks rise from the stone, gold glyphs ignite, a gold arc crowns the slab: "KNEEL."
  'black-adam': (s) => {
    s.at(0, () =>
      burst(s, { count: 60, at: onDisc(s, 0, 0, 0.06), ring: { radius: [0.75, 1.0] }, velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.3, 0.9], swirl: [1.5, 2.5] }, life: [0.7, 1.1], size: [0.012, 0.026], color: ['#D8B878', '#B8915A', '#E8D3A0'], gravity: -0.2, drag: 0.6, shape: 'dot', blend: 'alpha', intensity: [0.7, 1] }),
    );
    const H = 1.3;
    const black = solidMat(s, '#151515', { metal: 0.55, rough: 0.22, emissive: '#1A1408', emissiveIntensity: 0.5 });
    const gold = solidMat(s, '#F2C14E', { metal: 1, rough: 0.2, emissive: '#8A6510', emissiveIntensity: 0.9 });
    const shaft = new THREE.CylinderGeometry(0.065, 0.1, H, 4);
    shaft.rotateY(Math.PI / 4);
    shaft.translate(0, H / 2, 0);
    const cap = new THREE.ConeGeometry(0.065, 0.13, 4);
    cap.rotateY(Math.PI / 4);
    cap.translate(0, H + 0.065, 0);
    const glyphMat = spriteMat(s, canvasTex(s, drawGlyphs, 64, 8), { blend: 'add', color: '#FFD36A', opacity: 0 });
    const glyphGeo = new THREE.PlaneGeometry(0.07, 0.56);
    const crown = s.p(0, 1.5, 0);
    for (const side of [-1, 1]) {
      const base = onDisc(s, side * 0.8, 0, 0);
      const sunk = base.y - H - 0.15;
      const ob = group(s, base.clone().setY(sunk));
      part(ob, shaft, black);
      part(ob, cap, gold);
      part(ob, glyphGeo, glyphMat, 0, H * 0.55, 0.0605).renderOrder = 31;
      s.tl.to(ob.position, { y: base.y, duration: 0.3, ease: 'power2.out' }, 0.04 + (side > 0 ? 0.05 : 0));
      s.at(0.05, () => smoke(s, base, { count: 5, color: ['#C9A86A', '#8A7048'], size: [0.12, 0.24] }));
      // gold lightning climbs each obelisk, then both tips arc up to crown the slab
      const top = base.clone().setY(base.y + H + 0.13);
      zap(s, 0.3, base.clone().setY(base.y + 0.1).addScaledVector(s.toCam, 0.08), top, { color: '#FFD84A', width: 0.007, jitter: 0.08, segments: 10, branches: 0, duration: 0.12, intensity: 5 });
      zap(s, 0.38, top, crown, { color: '#FFD84A', width: 0.012, jitter: 0.12, segments: 10, branches: 1, duration: 0.2, intensity: 5.5 });
      s.tl.to(ob.position, { y: sunk, duration: 0.22, ease: 'power2.in' }, 0.84);
      s.drop(ob, 1.07, 0.04);
    }
    s.tl.to(glyphMat, { opacity: 1, duration: 0.12 }, 0.3);
    s.at(0.42, () => {
      glint(s, crown, { color: '#FFE7A0', size: 0.55 });
      sparks(s, crown, { color: ['#FFD84A', '#FFFFFF'], count: 14, speed: [1.5, 3.5] });
      s.fx.light(crown, { color: '#FFD84A', intensity: 14, duration: 0.5, distance: 4 });
    });
    word(s, 'KNEEL.', { t: 0.5, where: 'below', w: 1.2, font: 'serif', fill: '#F2C14E', stroke: '#0A0A0A', hold: 0.4, halo: '#FFB000' });
    s.at(0.5, () => s.fx.shake(0.12));
    sfx(s, 0.04, 'mythic_rumble', 0.35, 1.2);
    sfx(s, 0.5, 'clash_hit', 0.35, 0.6);
  },

  // Darth Sidious — a hooded silhouette looms behind the slab, Force lightning pours from both hands onto its edges: "UNLIMITED POWER!"
  'darth-sidious': (s) => {
    const hood = sprite(s, {
      draw: (c, w, h) => {
        const g = c.createLinearGradient(0, 0, 0, h);
        g.addColorStop(0, 'rgba(12,7,18,0.96)');
        g.addColorStop(0.75, 'rgba(12,7,18,0.75)');
        g.addColorStop(1, 'rgba(12,7,18,0)');
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(w * 0.5, h * 0.03);
        c.bezierCurveTo(w * 0.66, h * 0.03, w * 0.73, h * 0.14, w * 0.71, h * 0.27);
        c.bezierCurveTo(w * 0.86, h * 0.31, w * 0.98, h * 0.5, w * 0.99, h);
        c.lineTo(w * 0.01, h);
        c.bezierCurveTo(w * 0.02, h * 0.5, w * 0.14, h * 0.31, w * 0.29, h * 0.27);
        c.bezierCurveTo(w * 0.27, h * 0.14, w * 0.34, h * 0.03, w * 0.5, h * 0.03);
        c.fill();
        c.fillStyle = 'rgba(0,0,0,0.92)';
        c.beginPath();
        c.ellipse(w * 0.5, h * 0.17, w * 0.1, h * 0.085, 0, 0, TAU);
        c.fill();
        glow(c, '#FFB000', 14, () => {
          for (const side of [-1, 1]) {
            poly(
              c,
              [
                [w * (0.5 + side * 0.018), h * 0.165],
                [w * (0.5 + side * 0.07), h * 0.155],
                [w * (0.5 + side * 0.06), h * 0.18],
              ],
              { fill: '#FFD84A' },
            );
          }
        });
      },
      w: 2.7,
      aspect: 1.15,
      px: 512,
      at: s.p(0, 0.32, -0.5),
      blend: 'alpha',
      opacity: 0,
    });
    s.tl.to(hood.mat, { opacity: 0.94, duration: 0.2, ease: 'power1.out' }, 0);
    s.drop(hood.obj, 0.86, 0.22);
    // Force lightning from both hands onto the slab's edges
    const hands = [s.p(-1.18, 0.3, 0.1), s.p(1.18, 0.3, 0.1)];
    for (let k = 0; k < 6; k++) {
      for (let side = 0; side < 2; side++) {
        const y = -0.55 + s.rng() * 1.2;
        s.at(0.12 + k * 0.07 + side * 0.03, () => {
          const end = s.onSlab(side ? 0.5 : -0.5, y, 0.04);
          s.fx.bolt(hands[side]!, end, { color: k % 2 ? '#B9A6FF' : '#8FD8FF', width: 0.008, jitter: 0.18, segments: 10, branches: 1, duration: 0.1, intensity: 5 });
          sparks(s, end, { color: ['#CFC2FF', '#FFFFFF'], count: 4, speed: [1, 2.5] });
        });
      }
    }
    s.at(0.12, () => {
      for (const p of hands) {
        s.fx.light(p, { color: '#9C88FF', intensity: 10, duration: 0.6, distance: 3 });
        glint(s, p, { color: '#CFC2FF', size: 0.3 });
      }
    });
    word(s, 'UNLIMITED POWER!', { t: 0.36, where: 'below', w: 1.6, fill: '#F1ECFF', stroke: '#2A0E52', italic: true, skew: -0.12, hold: 0.4, halo: '#9C88FF' });
    sfx(s, 0.1, 'mythic_charge', 0.3, 1.3);
    sfx(s, 0.36, 'mythic_thunder', 0.25, 1.7);
  },

  // Doc Brown — the flux capacitor's Y pulses on the pedestal faster and faster, a white time-jump flash, twin fire tracks burn across the stone.
  'doc-brown': (s) => {
    const hub = onDisc(s, 0, 0.42, 0.012);
    const flux = emblem(
      s,
      (c, w) => {
        const m = w / 2;
        c.strokeStyle = 'rgba(190,225,255,0.55)';
        c.lineWidth = 6;
        c.strokeRect(w * 0.1, w * 0.1, w * 0.8, w * 0.8);
        glow(c, '#7FD0FF', 18, () => {
          c.strokeStyle = '#EAF7FF';
          c.lineWidth = 16;
          const hy = m * 1.02;
          const arms: readonly Pt[] = [
            [w * 0.22, w * 0.2],
            [w * 0.78, w * 0.2],
            [m, w * 0.86],
          ];
          for (const [x, y] of arms) {
            c.beginPath();
            c.moveTo(x, y);
            c.lineTo(m, hy);
            c.stroke();
          }
          c.fillStyle = '#FFFFFF';
          c.beginPath();
          c.arc(m, hy, 14, 0, TAU);
          c.fill();
        });
      },
      { at: hub, where: 'floor', w: 0.85, px: 256, blend: 'add', color: '#BFE6FF', hold: 0.3, pop: 0.12 },
    );
    s.tl.to(flux.mat, { opacity: 0.25, duration: 0.06, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.12);
    s.at(0.12, () => sparks(s, hub, { color: ['#BFE6FF', '#FFFFFF'], count: 6, speed: [0.8, 2] }));
    s.at(0.24, () => sparks(s, hub, { color: ['#BFE6FF', '#FFFFFF'], count: 8, speed: [1, 2.4] }));
    // 88 mph
    s.at(0.34, () => {
      s.fx.flash('#DDF0FF', 0.045, 0.15);
      glint(s, hub, { color: '#DDF0FF', size: 0.5 });
      s.fx.light(hub, { color: '#BFE6FF', intensity: 6.4, duration: 0.25, distance: 3 });
    });
    // twin fire tracks, run right after the flash peak and left burning on the stone (scorch under the flames)
    const T0 = 0.45;
    const TD = 0.16;
    const fireTex = canvasTex(
      s,
      (c, w, h) => {
        const g = c.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, '#FF2A0A');
        g.addColorStop(0.55, '#FF6A1F');
        g.addColorStop(1, '#FFD27A');
        c.fillStyle = g;
        c.fillRect(0, 0, w, h);
        c.globalCompositeOperation = 'destination-in';
        const v = c.createLinearGradient(0, 0, 0, h);
        v.addColorStop(0, 'rgba(0,0,0,0)');
        v.addColorStop(0.5, 'rgba(0,0,0,1)');
        v.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = v;
        c.fillRect(0, 0, w, h);
        const e = c.createLinearGradient(0, 0, w, 0);
        e.addColorStop(0, 'rgba(0,0,0,0)');
        e.addColorStop(0.06, 'rgba(0,0,0,1)');
        e.addColorStop(0.95, 'rgba(0,0,0,1)');
        e.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = e;
        c.fillRect(0, 0, w, h);
        c.globalCompositeOperation = 'source-over';
      },
      256,
      0.125,
    );
    const fireMat = spriteMat(s, fireTex, { blend: 'add', color: new THREE.Color(1.8, 1.8, 1.8), opacity: 1 });
    const scorchMat = spriteMat(s, fireTex, { blend: 'alpha', color: '#2A1206', opacity: 0.8 });
    const UP = new THREE.Vector3(0, 1, 0);
    const tracks: readonly Pt[] = [
      [0.24, 0.84],
      [0.52, 0.72],
    ];
    for (const [z, half] of tracks) {
      const a = onDisc(s, -half, z, 0.02);
      const b = onDisc(s, half, z, 0.02);
      const car = prop(s, new THREE.SphereGeometry(0.03, 8, 6), glowMat(s, '#FFD08A', { intensity: 3 }).material);
      fly(s, car, { from: a, to: b, t: T0, dur: TD, ease: 'none', trail: { color: '#FF8A2A', width: 0.06, length: 12, intensity: 2.2 } });
      s.drop(car, T0 + TD + 0.02, 0.05);
      // the burning strip grows behind the car from a to b, then stays lit on the stone
      const X = b.clone().sub(a).normalize();
      const basis = new THREE.Matrix4().makeBasis(X, new THREE.Vector3().crossVectors(UP, X), UP);
      const L = 2 * half;
      for (const [wid, mat, lift, ro] of [
        [0.26, scorchMat, 0.012, 28],
        [0.16, fireMat, 0.016, 29],
      ] as const) {
        const geo = new THREE.PlaneGeometry(L, wid);
        geo.translate(L / 2, 0, 0);
        const strip = prop(s, geo, mat, onDisc(s, -half, z, lift));
        strip.quaternion.setFromRotationMatrix(basis);
        strip.renderOrder = ro;
        strip.scale.x = 0.001;
        s.tl.to(strip.scale, { x: 1, duration: TD, ease: 'none' }, T0);
        s.drop(strip, mat === fireMat ? 1.0 : 1.02, 0.25);
      }
      for (let j = 0; j <= 8; j++) {
        const pt = a.clone().lerp(b, j / 8);
        s.at(T0 + (j / 8) * TD, () =>
          burst(s, { count: 9, at: pt, spread: [0.05, 0.01, 0.025], velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.2, 0.6] }, life: [0.7, 1.1], size: [0.08, 0.14], endScale: 0.6, color: ['#FFB347', '#FF6A1F', '#FFE08A'], gravity: -1.2, drag: 1, shape: 'ember', hot: 0.8, intensity: [2, 3] }),
        );
      }
    }
    s.tl.to(fireMat, { opacity: 0.7, duration: 0.07, yoyo: true, repeat: 3, ease: 'sine.inOut' }, T0 + TD);
    lamp(s, T0 + 0.04, onDisc(s, 0, 0.4, 0.25), '#FF7A2A', 5, 0.5, 2.5);
    sfx(s, 0.04, 'mythic_charge', 0.3, 1.15);
    sfx(s, T0, 'vfx_flame', 0.35, 1.4);
  },

  // Nightwing — both electrified escrima sticks are thrown in spinning from the sides and clack into an X above the slab, crackling.
  nightwing: (s) => {
    const meet = s.p(0, 1.08, 0.15);
    const stickMat = solidMat(s, '#4A5262', { metal: 0.35, rough: 0.45, emissive: '#1E4A8A', emissiveIntensity: 1 });
    const tipMat = glowMat(s, '#3FA0FF', { intensity: 3 }).material;
    const coreMat = glowMat(s, '#5AB0FF', { intensity: 1.8 }).material;
    const shaft = new THREE.CylinderGeometry(0.028, 0.028, 0.6, 12);
    const core = new THREE.CylinderGeometry(0.008, 0.008, 0.52, 6);
    const tipGeo = new THREE.CylinderGeometry(0.032, 0.032, 0.07, 12);
    const D = 0.22;
    const sticks: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const st = group(s);
      part(st, shaft, stickMat);
      part(st, core, coreMat, 0, 0, 0.024);
      part(st, tipGeo, tipMat, 0, 0.3, 0);
      part(st, tipGeo, tipMat, 0, -0.3, 0);
      faceCam(s, st, side * 0.72);
      fly(s, st, { from: s.p(side * 1.7, 0.45, 0.35), to: meet, dur: D, arc: 0.18, ease: 'power2.out', spin: [0, 0, (-side * 2 * TAU) / D], trail: { color: '#3FA0FF', width: 0.05, length: 10 } });
      sticks.push(st);
      s.drop(st, 0.66, 0.18);
    }
    s.at(D, () => {
      sparks(s, meet, { color: ['#7FC0FF', '#FFFFFF'], count: 16, speed: [2, 4] });
      glint(s, meet, { color: '#CFE6FF', size: 0.42 });
      s.fx.shockwave(meet, { color: '#7FC0FF', radius: 0.32, duration: 0.2, facing: 'camera', intensity: 2.5, thickness: 0.12 });
      s.fx.light(meet, { color: '#3FA0FF', intensity: 10, duration: 0.45, distance: 3 });
    });
    const end = (st: THREE.Object3D, y: number) => new THREE.Vector3(0, y, 0).applyQuaternion(st.quaternion).add(st.position);
    for (let k = 0; k < 3; k++) {
      s.at(D + 0.06 + k * 0.1, () => {
        const [a, b] = sticks;
        if (!a || !b) return;
        s.fx.bolt(end(a, 0.3), end(b, 0.3), { color: '#7FC0FF', width: 0.006, jitter: 0.3, segments: 7, branches: 0, duration: 0.08, intensity: 5 });
        s.fx.bolt(end(a, -0.3), end(b, -0.3), { color: '#7FC0FF', width: 0.006, jitter: 0.3, segments: 7, branches: 0, duration: 0.08, intensity: 5 });
      });
    }
    sfx(s, 0, 'card_whoosh', 0.3, 1.4);
    sfx(s, D, 'clash_hit', 0.35, 1.6);
  },

  // Reverse-Flash — a yellow blur laps the slab backwards trailing red lightning, stops, his red-eyed face vibrates; a newspaper from the future drifts by.
  'reverse-flash': (s) => {
    const c0 = s.p(0, 0, 0.15);
    const runner = prop(s, new THREE.SphereGeometry(0.05, 12, 8), glowMat(s, '#FFE27A', { intensity: 3.2 }).material, s.p(1.1, 0, 0.15));
    const D = 0.42;
    const SP = -30;
    const R0 = 1.1;
    const R1 = 1.0;
    const SQ = 0.92;
    orbit(s, [runner], { t: 0, dur: D, radius: [R0, R1], speed: SP, center: c0, squash: SQ });
    // analytic point on the lap at time t (same formula as orbit, phase 0)
    const lapAt = (t: number, out: THREE.Vector3): THREE.Vector3 => {
      const a = SP * t;
      const r = R0 + (R1 - R0) * Math.min(1, t / D);
      return out.copy(c0).addScaledVector(s.right, Math.cos(a) * r).addScaledVector(s.up, Math.sin(a) * r * SQ);
    };
    // the yellow blur: a strip laid along the orbit arc itself (smooth at any frame rate), tapering toward its tail
    const N = 48;
    const ARC = 2.6;
    const BW = 0.055;
    const pos = new Float32Array(N * 6);
    const idx: number[] = [];
    for (let i = 0; i < N - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const blurGeo = new THREE.BufferGeometry();
    const blurAttr = new THREE.BufferAttribute(pos, 3);
    blurAttr.setUsage(THREE.DynamicDrawUsage);
    blurGeo.setAttribute('position', blurAttr);
    blurGeo.setIndex(idx);
    const blur = prop(s, blurGeo, glowMat(s, '#FFC93C', { intensity: 2.4 }).material);
    blur.renderOrder = 23;
    const R = s.right;
    const U = s.up;
    const lap = { u: 0 };
    s.tl.to(
      lap,
      {
        u: 1,
        duration: D,
        ease: 'none',
        onUpdate: () => {
          const head = SP * lap.u * D;
          const r = R0 + (R1 - R0) * lap.u;
          const len = Math.min(ARC, Math.abs(head));
          for (let k = 0; k < N; k++) {
            const f = k / (N - 1);
            const a = head + f * len;
            const ca = Math.cos(a);
            const sa = Math.sin(a);
            const w = BW * (1 - f) + 0.004;
            const px = c0.x + R.x * ca * r + U.x * sa * r * SQ;
            const py = c0.y + R.y * ca * r + U.y * sa * r * SQ;
            const pz = c0.z + R.z * ca * r + U.z * sa * r * SQ;
            const dx = R.x * ca + U.x * sa;
            const dy = R.y * ca + U.y * sa;
            const dz = R.z * ca + U.z * sa;
            const o = k * 6;
            pos[o] = px - dx * w;
            pos[o + 1] = py - dy * w;
            pos[o + 2] = pz - dz * w;
            pos[o + 3] = px + dx * w;
            pos[o + 4] = py + dy * w;
            pos[o + 5] = pz + dz * w;
          }
          blurAttr.needsUpdate = true;
        },
      },
      0,
    );
    s.drop(blur, D, 0.2);
    // red lightning crackling along the lap, in short sub-arcs so it hugs the circle
    for (let i = 1; i <= 26; i++) {
      const a = lapAt((i - 1) * 0.015, new THREE.Vector3());
      const b = lapAt(i * 0.015, new THREE.Vector3());
      s.at(i * 0.015, () => {
        s.fx.bolt(a, b, { color: '#FF2A2A', width: 0.007, jitter: 0.25, segments: 4, branches: 0, duration: 0.12, intensity: 5 });
      });
    }
    s.at(D, () => {
      sparks(s, runner.position, { color: ['#FFE27A', '#FF3A2A'], count: 14, speed: [2, 4] });
      streaks(s, runner.position, s.up, { color: ['#FFE27A', '#FF3A2A'], count: 10, spread: [0.05, 0.3, 0.05] });
    });
    s.drop(runner, D + 0.02, 0.05);
    // the vibrating face: red eyes in a blur, jittering copies
    const fAt = s.p(0, 1.16, 0.12);
    const faceTex = canvasTex(
      s,
      (c, w, h) => {
        c.save();
        c.translate(w / 2, h / 2);
        c.scale(2, 1);
        radial(c, 0, 0, h * 0.48, [
          [0, 'rgba(26,6,6,0.9)'],
          [0.6, 'rgba(26,6,6,0.6)'],
          [1, 'rgba(26,6,6,0)'],
        ]);
        c.restore();
        glow(c, '#FF2020', 16, () => {
          for (const side of [-1, 1]) {
            poly(
              c,
              [
                [w / 2 + side * w * 0.07, h * 0.47],
                [w / 2 + side * w * 0.26, h * 0.36],
                [w / 2 + side * w * 0.22, h * 0.54],
              ],
              { fill: '#FF4A3A' },
            );
          }
        });
      },
      256,
      0.5,
    );
    const fGeo = new THREE.PlaneGeometry(0.64, 0.32);
    const copies: THREE.Group[] = [];
    for (let i = 0; i < 3; i++) {
      const g = group(s, fAt);
      s.billboard(g);
      const mat = spriteMat(s, faceTex, { blend: i ? 'add' : 'alpha', color: i ? '#FF3030' : '#FFFFFF', opacity: 0 });
      part(g, fGeo, mat).renderOrder = 32 - i;
      copies.push(g);
      s.tl.to(mat, { opacity: i ? 0.4 : 1, duration: 0.06 }, 0.44);
      s.drop(g, 0.86, 0.12);
    }
    let shaking = false;
    s.at(0.44, () => {
      shaking = true;
    });
    s.at(0.86, () => {
      shaking = false;
    });
    s.fx.onUpdate(() => {
      if (!shaking) return;
      for (let i = 0; i < copies.length; i++) {
        const amp = i ? 0.07 : 0.025;
        copies[i]!.position.copy(fAt)
          .addScaledVector(s.right, (Math.random() - 0.5) * amp)
          .addScaledVector(s.up, (Math.random() - 0.5) * amp);
      }
    });
    // a newspaper from the future
    const paper = sprite(s, {
      draw: (c, w, h) => {
        c.fillStyle = '#ECE5D3';
        c.fillRect(0, 0, w, h);
        text(c, 'CENTRAL CITY CITIZEN', { x: w / 2, y: h * 0.08, size: w * 0.075, font: 'serif', fill: '#1A1A1A', maxWidth: w * 0.9 });
        c.fillStyle = '#1A1A1A';
        c.fillRect(w * 0.06, h * 0.13, w * 0.88, h * 0.008);
        text(c, 'FLASH MISSING', { x: w / 2, y: h * 0.21, size: w * 0.13, fill: '#111111', maxWidth: w * 0.9 });
        text(c, 'VANISHES IN CRISIS', { x: w / 2, y: h * 0.3, size: w * 0.065, fill: '#333333', maxWidth: w * 0.9 });
        text(c, 'APRIL 25, 2024', { x: w / 2, y: h * 0.36, size: w * 0.04, font: 'mono', fill: '#444444' });
        c.fillStyle = 'rgba(40,40,40,0.35)';
        for (let col = 0; col < 3; col++) {
          for (let r = 0; r < 14; r++) c.fillRect(w * (0.07 + col * 0.3), h * (0.42 + r * 0.038), w * (r % 5 === 4 ? 0.15 : 0.25), h * 0.012);
        }
      },
      w: 0.6,
      aspect: 1.3,
      px: 384,
      at: s.p(-1.02, 0.95, 0.2),
      blend: 'alpha',
      opacity: 0,
      billboard: false,
    });
    s.tl.to(paper.mat, { opacity: 1, duration: 0.1 }, 0.5);
    s.tl.to(paper.obj.position, { y: paper.obj.position.y - 0.75, duration: 0.5, ease: 'sine.in' }, 0.5);
    s.tl.to(paper.mesh.rotation, { z: 0.6, duration: 0.5, ease: 'sine.inOut' }, 0.5);
    s.tl.to(paper.mesh.rotation, { y: 0.5, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.5);
    s.drop(paper.obj, 0.94, 0.15);
    sfx(s, 0, 'card_whoosh', 0.35, 1.5);
    sfx(s, 0.44, 'vfx_glitch', 0.3, 1.3);
  },

  // Shazam — a giant golden lightning bolt plunges from the sky behind the slab, then the letters S·H·A·Z·A·M pop above it and swirl around the frame.
  shazam: (s) => {
    const GOLD = '#FFD447';
    const bolt = group(s);
    part(bolt, pivotGeo(BOLT, 0.07, 3.15 * 1.4, 3.15), solidMat(s, '#F6C443', { metal: 0.85, rough: 0.45, emissive: '#C88A10', emissiveIntensity: 0.6 }));
    bolt.rotation.z = -0.1;
    const tip = onDisc(s, -0.3, -0.45, -0.05);
    fly(s, bolt, { from: tip.clone().setY(tip.y + 3.2), to: tip, dur: 0.16, ease: 'power3.in' });
    const crownPt = tip.clone().add(new THREE.Vector3(0.25, 3.0, 0));
    s.at(0.16, () => {
      s.fx.shockwave(onDisc(s, 0, 0, 0.02), { color: GOLD, radius: 1.4, duration: 0.45, facing: 'y', intensity: 2.8, thickness: 0.07 });
      burst(s, { count: 26, at: onDisc(s, 0, 0, 0.05), ring: { radius: [0.6, 0.9] }, velocity: { dir: [0, 1, 0], cone: 0.5, speed: [1.5, 3.2] }, life: [0.3, 0.6], size: [0.018, 0.035], color: [GOLD, '#FFFFFF'], gravity: 4, drag: 1.4, shape: 'spark', stretch: 0.05, intensity: [2.4, 3.4] });
      s.fx.bolt(s.p(0.1, 2.8, -0.4), crownPt, { color: '#FFF6DA', width: 0.016, jitter: 0.1, segments: 12, branches: 2, duration: 0.2, intensity: 6 });
      // strike glow at the bolt's foot (behind the slab), not at letter height: keeps the bolt face from blooming behind the S·H·A·Z·A·M row
      s.fx.light(onDisc(s, -0.2, -0.35, 0.3), { color: GOLD, intensity: 14, duration: 0.4, distance: 3 });
      s.fx.shake(0.22);
      s.fx.fov(2.5);
      s.fx.flash('#FFE7A0', 0.15, 0.2);
    });
    s.drop(bolt, 0.7, 0.2);
    // the magic word, letter by letter, then swirling around the frame
    const L = 'SHAZAM';
    const atlas = canvasTex(
      s,
      (c, w, h) => {
        const cw = w / 6;
        for (let i = 0; i < 6; i++) {
          const letter = () => text(c, L.charAt(i), { x: (i + 0.5) * cw, y: h / 2, size: h * 0.8, fill: '#FFF6DA', stroke: '#6A0A0A', lineWidth: h * 0.14, italic: true });
          // dark halo first (keeps each letter readable where it crosses the gold bolt), then a soft gold glow
          glow(c, '#1A0000', 12, letter);
          glow(c, GOLD, 6, letter);
        }
      },
      512,
      1 / 5,
    );
    const mat = spriteMat(s, atlas, { blend: 'alpha', opacity: 0 });
    const LW = 0.26;
    const letters: THREE.Group[] = [];
    const lineAt: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const geo = new THREE.PlaneGeometry(LW, LW * 1.2);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 6);
      // well in front of the bolt (whose upper half leans toward the camera): the letters must never dip into its face
      const g = group(s, s.p((i - 2.5) * 0.27, 1.06, 0.4));
      s.billboard(g);
      part(g, geo, mat).renderOrder = 32;
      popIn(s, g, 0.2 + i * 0.035, 0.14);
      letters.push(g);
      lineAt.push(g.position.clone());
    }
    s.tl.set(mat, { opacity: 1 }, 0.2);
    const st = { u: 0 };
    const ringP = new THREE.Vector3();
    s.tl.to(
      st,
      {
        u: 1,
        duration: 0.5,
        ease: 'power1.in',
        onUpdate: () => {
          const f = Math.min(1, st.u * 3);
          const e = f * f * (3 - 2 * f);
          for (let i = 0; i < letters.length; i++) {
            const a = Math.PI / 2 + (2.5 - i) * 0.3 - st.u * TAU * 0.85;
            ringP.copy(s.center).addScaledVector(s.right, Math.cos(a) * 1.12).addScaledVector(s.up, Math.sin(a) * 1.12).addScaledVector(s.toCam, 0.4);
            letters[i]!.position.lerpVectors(lineAt[i]!, ringP, e);
          }
        },
      },
      0.5,
    );
    for (const g of letters) s.drop(g, 0.88, 0.15);
    sfx(s, 0.16, 'mythic_thunder', 0.35, 0.9);
    sfx(s, 0.5, 'synergy_link', 0.3, 1.25);
  },

  // Thor — Mjolnir comes spinning in and slams into the pedestal, the storm answers with a bolt straight into the hammer, then it is recalled.
  thor: (s) => {
    const ham = group(s);
    const inner = new THREE.Group();
    inner.position.y = -0.24;
    inner.scale.setScalar(1.24);
    ham.add(inner);
    const steel = solidMat(s, '#A7AFB8', { metal: 0.92, rough: 0.28, emissive: '#1A2633', emissiveIntensity: 0.5 });
    const leather = solidMat(s, '#5B3A22', { metal: 0.05, rough: 0.8, emissive: '#1E120A', emissiveIntensity: 0.4 });
    part(inner, new THREE.BoxGeometry(0.32, 0.18, 0.18), steel, 0, 0.09, 0);
    const trim = solidMat(s, '#BFD4E7', { metal: 0.67, rough: 0.36, emissive: '#273542', emissiveIntensity: 0.92 });
    for (const side of [-1, 1]) {
      part(inner, new THREE.BoxGeometry(0.041, 0.2, 0.197), trim, side * 0.159, 0.091, 0);
      part(inner, new THREE.BoxGeometry(0.015, 0.164, 0.189), trim, side * 0.12, 0.09, 0);
    }
    const rune = glowMat(s, '#61C4FF', { intensity: 1.24 });
    for (let j = 0; j < 3; j++) {
      const t = j * TAU / 3;
      part(inner, new THREE.TorusGeometry(0.03, 0.004, 5, 18), rune.material, 0.02 * Math.sin(t), 0.09 + 0.02 * Math.cos(t), 0.093);
    }
    for (let j = 0; j < 5; j++) part(inner, new THREE.CylinderGeometry(0.027, 0.027, 0.013, 9), trim, 0, 0.23 + j * 0.065, 0);
    part(inner, new THREE.CylinderGeometry(0.024, 0.028, 0.36, 12), leather, 0, 0.36, 0);
    part(inner, new THREE.CylinderGeometry(0.034, 0.03, 0.05, 12), steel, 0, 0.565, 0);
    part(inner, new THREE.TorusGeometry(0.035, 0.008, 6, 16), leather, 0, 0.625, 0);
    const base = onDisc(s, 0.88, 0.17, 0);
    const land = base.clone().setY(base.y + 0.25);
    const D = 0.28;
    fly(s, ham, { from: s.p(1.9, 1.35, 0.3), to: land, dur: D, arc: 0.12, ease: 'power2.in', spin: [0, 0, (2 * TAU) / D], trail: { color: '#9FD8FF', width: 0.07, length: 12 } });
    s.at(D, () => {
      s.fx.shockwave(base.clone().setY(base.y + 0.02), { color: '#BFE6FF', radius: 1.3, duration: 0.5, facing: 'y', intensity: 2.6, thickness: 0.07 });
      shards(s, base, { color: ['#A39C90', '#6E685F'], count: 10, cone: 1.1 });
      smoke(s, base, { count: 6, size: [0.16, 0.3], color: ['#9A9388', '#7A746A'] });
      s.fx.crack(base.clone().setY(base.y + 0.004), { color: '#7FC8FF', radius: 0.42, duration: 0.9, intensity: 2 });
      s.fx.light(land, { color: '#BFE6FF', intensity: 7, duration: 0.4, distance: 4 });
      s.fx.shake(0.24);
      s.fx.fov(2.5);
      s.fx.shock(base, { strength: 0.025, duration: 0.4, radius: 0.5 });
    });
    // the storm answers the worthy
    const top = base.clone().setY(base.y + 0.8);
    s.at(D + 0.12, () => {
      s.fx.bolt(s.p(1.36, 2.7, -0.18), top, { color: '#CFEFFF', width: 0.016, jitter: 0.1, segments: 12, branches: 2, duration: 0.22, intensity: 4.1 });
      glint(s, top, { color: '#DDF2FF', size: 0.45 });
      s.fx.light(top, { color: '#9FD8FF', intensity: 8, duration: 0.36, distance: 4 });
      s.fx.flash('#E6F4FF', 0.12, 0.18);
    });
    const head = base.clone().setY(base.y + 0.1);
    const grounds: readonly Pt[] = [
      [0.5, 0.45],
      [0.88, 0.0],
      [0.52, -0.05],
    ];
    grounds.forEach(([x, z], i) => {
      zap(s, D + 0.18 + i * 0.06, head, onDisc(s, x, z, 0.02), { color: '#9FD8FF', width: 0.006, jitter: 0.3, segments: 6, branches: 0, duration: 0.1, intensity: 5 });
    });
    // ...and Mjolnir answers its master's call
    const R = 0.74;
    const away = s.p(1.9, 2.3, 0.1);
    s.tl.to(ham.position, { x: away.x, y: away.y, z: away.z, duration: 0.22, ease: 'power2.in' }, R);
    s.tl.to(ham.rotation, { z: `+=${TAU * 1.5}`, duration: 0.22, ease: 'power2.in' }, R);
    trailFor(s, ham, R, R + 0.22, { color: '#9FD8FF', width: 0.07, length: 12 });
    s.drop(ham, R + 0.22, 0.04);
    sfx(s, D, 'vfx_impact', 0.45, 0.8);
    sfx(s, D + 0.12, 'mythic_thunder', 0.32, 1.1);
  },
};

export default SET;
