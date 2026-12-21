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
import { miniature, parts, strand } from './miniature';
import { hand as makeHand } from './hand';
import { drape } from '../../entrances/epic/cloth';
import { webbedWing } from './webbedWing';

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

/** Meet on the clap before the seal ignites. The blade grows from the back
 * of the automail while the fingers fold out of its path. */
function transmute(s: Sig) {
  for (const d of [-1, 1]) {
    const steel = d < 0;
    const m = miniature(s, s.p(d * s.fit(1.29, 0.96), 0.058, 0.45));
    const arm = makeHand(s, m.pivot, steel ? '*#97A9BF' : '#FFE1B9', steel ? '*#E5ECF4' : '#FFEDD9');
    const g = arm.root;
    g.scale.set(d * 1.41, 1.41, 1.41);
    g.rotation.set(-0.15, d * -0.36, d * 1.19, 'ZXY');
    const aim = (at: number, x: number, y: number, z: number, duration: number, ease: string) => {
      const end = s.p(x, y, z);
      s.tl.to(m.carrier.position, { x: end.x, y: end.y, z: end.z, ease, duration }, at);
    };
    m.show(0.01, steel ? 1.26 : 0.52, 0.116);
    m.rod('#9F1A2B', [0, -0.392, 0], [0, -0.18, 0], 0.145, 0.121, g);
    m.rod('#4A1A22', [0, -0.21, 0], [0, -0.177, 0], 0.127, 0.119, g);
    arm.pose(0.011, 0.031, 0.04);
    aim(0.055, 0.08 * d, 0.26, 0.52, 0.207, 'power2.in');
    s.tl.to(g.rotation, { x: 0, y: -d * Math.PI / 2, z: 0, duration: 0.201, ease: 'sine.inOut' }, 0.055);
    aim(0.303, d * s.fit(1.05, 0.86), -0.43, 0.3, 0.209, 'power2.in');
    if (!steel) {
      s.tl.to(g.rotation, { y: -0.34, z: 2.67, duration: 0.211, ease: 'power1.in' }, 0.305);
      continue;
    }
    const alloy = '*#E2EDF3';
    m.cut('*#586779', [0, 0, -0.065], [[-0.09, -0.179], [-0.121, 0.052], [-0.072, 0.115], [0.118, 0.077], [0.08, -0.18]], 0.054, g);
    for (const x of [-0.061, 0, 0.061]) {
      m.rod('*#B8C6D6', [x * 0.87, -0.185, -0.082], [x, 0.032, -0.09], 0.014, 0.026, g);
      m.ball('*#3D4652', [x, 0.032, -0.107], [0.012, 0.012, 0.009], g);
    }
    for (const f of arm.fingers) {
      for (const joint of f.joints) {
        m.rod('*#263341', [-0.037, 0, 0], [0.037, 0, 0], 0.024, 0.024, joint);
        m.ball(alloy, [0, 0, -0.023], [0.03, 0.036, 0.02], joint);
      }
    }
    s.tl.to(g.rotation, { x: -0.318, y: 3.32, z: -1.54, duration: 0.21, ease: 'sine.in' }, 0.303);
    aim(0.514, -s.fit(1.18, 0.935), -0.173, 0.12, 0.316, 'power1.out');
    s.tl.to(g.rotation, { x: 0.151, y: 2.77, z: -0.22, duration: 0.307, ease: 'back.out(1.3)' }, 0.514);
    const grip = { n: 0 };
    s.tl.to(grip, { n: 1, duration: 0.269, ease: 'power2.inOut', onUpdate: () => arm.pose(grip.n, 0.02, grip.n) }, 0.44);
    const edge = new THREE.Group();
    g.add(edge);
    edge.position.set(0, -0.097, -0.128);
    m.cut('*#889DB5', [0.0075, 0.515, 0], [[-0.044, 0], [-0.094, 0.357], [-0.061, 0.754], [0.109, 1.03], [0.062, 0.358], [0.103, 0.262], [0.056, 0]], 0.034, edge);
    m.cut(alloy, [0.0075, 0.515, -0.018], [[-0.073, 0.347], [-0.036, 0.75], [0.109, 1.03], [-0.061, 0.754], [-0.094, 0.357], [-0.044, 0]], 0.013, edge);
    m.rod('*#303F57', [0, 0.05, -0.018], [0, 0.57, -0.018], 0.016, 0.004, edge);
    const tip = m.ball('+#C1F4FF', [0.109, 1.03, -0.016], [0.022, 0.047, 0.018], edge);
    edge.scale.set(0.01, 0.001, 0.01);
    s.tl.to(edge.scale, { x: 1, y: 1, z: 1, duration: 0.255, ease: 'power2.inOut' }, 0.587);
    trailFor(s, tip, 0.612, 0.842, { color: '#A7DDFF', width: 0.036, length: 10, intensity: 1.75 });
    s.at(0.839, () => glint(s, tip.getWorldPosition(new THREE.Vector3()), { color: '#CDEEFF', size: 0.31 }));
    s.tl.to(g.rotation, { y: 3.38, z: -0.411, duration: 0.46, ease: 'sine.inOut' }, 0.839);
    s.tl.to(edge.scale, { y: 0.002, duration: 0.21, ease: 'power2.in' }, 1.14);
  }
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

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Ash — "Poké Ball, vai!": a ball is lobbed in, bounces on the pedestal beside the slab and pops open in a burst of white light.
  'ash-ketchum': (s) => {
    const R = 0.225;
    const ball = group(s);
    const red = solidMat(s, '#E3262B', { metal: 0.15, rough: 0.22, emissive: '#6A0C0C', emissiveIntensity: 0.6 });
    const white = solidMat(s, '#F3F0EA', { metal: 0.05, rough: 0.3, emissive: '#4A4844', emissiveIntensity: 0.5 });
    const hinge = new THREE.Group();
    hinge.position.set(0, 0, -R);
    ball.add(hinge);
    part(hinge, new THREE.SphereGeometry(R, 24, 12, 0, TAU, 0, Math.PI / 2), red, 0, 0, R);
    part(ball, new THREE.SphereGeometry(R, 24, 12, 0, TAU, Math.PI / 2, Math.PI / 2), white);
    const shell = parts(s, ball);
    shell.ring('#131421', [0, 0, 0], R * 0.98, R * 0.107).rotation.x = Math.PI / 2;
    shell.rod('#12131B', [0, 0, R * 0.89], [0, 0, R * 1.074], R * 0.397);
    const button = shell.rod('#FFFCF6', [0, 0, R * 1.04], [0, 0, R * 1.17], R * 0.262);
    shell.ring('*#86818A', [0, 0, R * 1.17], R * 0.168, R * 0.021);
    shell.rod('*#25232B', [-0.069, 0, -R], [0.069, 0, -R], 0.036);
    shell.rod('#252734', [0, -0.02, 0], [0, 0, 0], R * 0.99);
    shell.rod('*#434353', [0, 0, R], [0, 0.02, R], R * 0.99, R * 0.99, hinge);
    for (const rad of [0.55, 0.88]) {
      shell.ring('*#B8BAC8', [0, -0.004, R], R * rad, 0.009, hinge).rotation.x = Math.PI / 2;
      shell.ring('+#FF8282', [0, 0.004, 0], R * rad, 0.008).rotation.x = Math.PI / 2;
    }
    const core = shell.ball('+#FFDFDA', [0, 0, 0], [0.076, 0.079, 0.076]);
    core.visible = false;
    faceCam(s, ball);
    const land = onDisc(s, 0.78, 0.25, R);
    const D = 0.3;
    fly(s, ball, { from: s.p(s.fit(-1.56, -1.05), -0.45, 0.53), to: land, dur: D, arc: 0.45, ease: 'power1.in', spin: [0, 0, s.ctx.sm.rig.calm ? 0 : -TAU / D], trail: { color: '#FFFFFF', width: 0.04, length: 10 } });
    s.tl.to(ball.position, { y: land.y + 0.14, duration: 0.09, ease: 'power2.out' }, D);
    s.tl.to(ball.position, { y: land.y, duration: 0.09, ease: 'power2.in' }, D + 0.09);
    s.at(D, () => smoke(s, onDisc(s, 0.78, 0.25, 0.03), { count: 4, size: [0.08, 0.14], rise: [0.1, 0.3] }));
    // the lid hinges back and the light pours out
    const T = D + 0.2;
    s.tl.to(button.position, { z: '-=0.019', duration: 0.037, yoyo: true, repeat: 1 }, T - 0.053);
    s.tl.to(ball.rotation, { y: '-=0.85', duration: 0.18, ease: 'sine.inOut' }, D);
    s.tl.to(hinge.rotation, { x: -1.61, duration: 0.134, ease: 'back.out(1.7)' }, T - 0.013);
    s.tl.set(core, { visible: true }, T + 0.026);
    s.tl.to(core.position, { y: 1.48, duration: 0.148, ease: 'power2.in' }, T + 0.044);
    s.tl.to(core.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.11 }, T + 0.166);
    const top = land.clone().setY(land.y + 1.5);
    s.at(T, () => {
      s.fx.beam(land, top, { color: '#FF8D92', width: 0.037, duration: 0.28, intensity: 1.65, attack: 0.056 });
      glint(s, land, { size: 0.27 });
      burst(s, { count: 22, at: land, spread: 0.05, velocity: { dir: [0, 1, 0], cone: 0.7, speed: [1.5, 3.5] }, life: [0.3, 0.6], size: [0.02, 0.04], color: ['#FFFFFF', '#FF6A5E'], gravity: 1, drag: 1.5, shape: 'star', intensity: [2, 3.2] });
      s.fx.light(land, { color: '#FFE9E4', intensity: 2.7, duration: 0.42, distance: 3 });
      s.fx.flash('#FFF2EE', 0.043, 0.13);
    });
    sfx(s, 0, 'card_whoosh', 0.35, 1.3);
    sfx(s, T, 'synergy_link', 0.4, 1.35);
    // Two pointed ears break the column of light, then dive back behind the slab.
    const pair = miniature(s, top);
    for (const d of [-1, 1]) {
      const ear = new THREE.Group();
      pair.pivot.add(ear);
      ear.position.x = d * 0.103;
      ear.rotation.z = d * 0.12;
      pair.rod('#FFCF38', [0, 0, 0], [0, 0.187, 0], 0.037, 0.061, ear);
      pair.rod('#FFCF38', [0, 0.187, 0], [0, 0.288, 0], 0.061, 0.046, ear);
      pair.rod('#27212F', [0, 0.288, 0], [0, 0.431, 0], 0.046, 0.008, ear);
      s.tl.to(ear.rotation, { z: -d * (d === 1 ? 0.67 : 0.32), duration: 0.139, ease: 'back.out(3)' }, T + 0.16);
    }
    pair.ball('#FFC02E', [0, -0.064, 0], [0.19, 0.158, 0.141]);
    for (const d of [-1, 1]) {
      pair.ball('#F14A31', [d * 0.126, -0.09, 0.096], [0.047, 0.042, 0.026]).rotation.y = d * 0.58;
      pair.ball('#261E2A', [d * 0.081, -0.04, 0.126], [0.028, 0.032, 0.014]);
      pair.ball('#FFFFED', [d * 0.081 - 0.006, -0.028, 0.14], [0.009, 0.011, 0.006]);
      pair.rod('#402622', [0, -0.092, 0.142], [d * 0.025, -0.108, 0.14], 0.007);
      pair.rod('#402622', [d * 0.025, -0.108, 0.14], [d * 0.042, -0.101, 0.139], 0.007);
    }
    pair.ball('#201522', [0, -0.066, 0.143], [0.014, 0.009, 0.005]);
    pair.carrier.scale.setScalar(1.286);
    pair.pivot.rotation.set(0.135, -0.688, -0.211);
    s.tl.to(pair.pivot.rotation, { z: 0.159, y: 0.164, duration: 0.159, ease: 'sine.inOut' }, T + 0.145);
    s.tl.to(pair.pivot.rotation, { x: 0.611, y: -1.874, duration: 0.168, ease: 'sine.in' }, T + 0.315);
    pair.show(T + 0.112, T + 0.39, 0.14);
    const dest = s.p(0.19, 0.33, -0.62);
    s.tl.to(pair.carrier.position, { x: dest.x, y: dest.y, z: dest.z, duration: 0.236, ease: 'power1.in' }, T + 0.274);
    s.drop(ball, T + 0.32, 0.2);
  },

  // Edward — the clap, a transmutation circle flares on the pedestal and stone spears burst out of the stone around the slab.
  'edward-elric': {
    intro: transmute,
    main: (s) => {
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
      lamp(s, 0.04, onDisc(s, 0, 0.35, 0.35), ALC, 3.2, 0.67);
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
        m.scale.set(1.45, 0.001, 1.45);
        const t = 0.2 + i * 0.035;
        s.tl.to(m.scale, { y: 1.47, duration: 0.17, ease: 'back.out(2.4)' }, t);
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
  },

  // Izuku — the "Hero Analysis No.13" notebook pops up and sheds pages, then a Delaware Smash flick: air-pressure rings + SMASH!
  'izuku-midoriya': (s) => {
    const G = '#7CFF6B';
    const book = group(s, s.p(s.fit(-1.05, -0.886), 0.2, 0.2));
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
    const binding = parts(s, book);
    for (let i = 0; i < 8; i++) {
      binding.ring('*#66523B', [-0.247, -0.276 + i * 0.079, 0], 0.042, 0.007).rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 3; i++)
      binding.box(['#A7C37A', '#E6984A', '#789FAE'][i]!, [0.254, 0.237 - i * 0.077, 0.007], [0.056, 0.039, 0.016]);
    popIn(s, book, 0, 0.18, s.fit(1, 0.931));
    s.at(0.08, () => flakes(s, book.position, { shape: 'square', color: ['#FFFFFF', '#ECE7DA'], count: 14, spread: 0.1, size: [0.06, 0.1], speed: [0.8, 1.8], cone: 0.9, gravity: 1.2 }));
    s.drop(book, 0.72, 0.2);
    // Delaware Smash — a flick on the other side of the slab
    const flick = miniature(s, s.p(s.fit(0.957, 0.879), -0.492, 0.128));
    const glove = makeHand(s, flick.pivot, '#E0E2DD', '#F6FFFF');
    const wrist = glove.root;
    wrist.rotation.set(0.075, -0.359, -0.052);
    wrist.scale.setScalar(s.fit(1.47, 1.261));
    flick.rod('#156C61', [0, -0.311, 0], [0, -0.201, 0], 0.129, 0.108, wrist);
    flick.rod('*#B5BDC4', [0, -0.222, 0], [0, -0.199, 0], 0.123, 0.116, wrist);
    for (const finger of glove.fingers)
      flick.rod('#427879', [0, 0.071, 0], [0, 0.091, 0], 0.037, 0.037, finger.base);
    const release = { u: 0 };
    const pose = () => glove.pose([0.899 - release.u * 0.941, 0.971, 0.942, 0.911], 0.041, 1 - release.u * 0.941);
    pose();
    flick.show(0.107, 0.527, 0.108);
    s.tl.to(release, { u: 1, duration: 0.049, ease: 'power2.in', onUpdate: pose }, 0.231);
    s.tl.to(wrist.rotation, { z: -0.531, x: -0.218, duration: 0.119, ease: 'power2.out' }, 0.26);
    s.tl.to(wrist.rotation, { z: -0.27, x: 0.019, duration: 0.171, ease: 'sine.inOut' }, 0.379);
    s.tl.to(release, { u: 0.798, duration: 0.182, onUpdate: pose }, 0.372);
    const at = new THREE.Vector3();
    s.at(0.28, () => {
      glove.fingers[0]!.end.getWorldPosition(at);
      glint(s, at, { color: '#A8FFDE', size: 0.273, life: 0.104 });
      s.fx.shockwave(at, { color: G, radius: 0.5, duration: 0.3, facing: 'camera', intensity: 3, thickness: 0.1 });
      s.fx.shockwave(at.clone().addScaledVector(s.right, 0.289), { color: '#E8FFE0', radius: 0.8, duration: 0.4, facing: 'camera', intensity: 2, thickness: 0.06, delay: 0.05 });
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
    const W = 0.847;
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
        const sclera = c.createLinearGradient(0, cy - k * 0.5, 0, cy + k * 0.5);
        sclera.addColorStop(0, '#5F4656');
        sclera.addColorStop(0.44, '#FFF5EB');
        sclera.addColorStop(1, '#B89FA6');
        c.fillStyle = sclera;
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
        for (let j = 0; j < 42; j++) {
          const a = j * TAU / 42;
          c.lineWidth = m * 0.024;
          c.strokeStyle = j % 3 ? '#841420' : '#F4666F';
          c.beginPath();
          c.moveTo(m + Math.cos(a) * m * 0.61, m + Math.sin(a) * m * 0.61);
          c.lineTo(m + Math.cos(a) * m * 0.823, m + Math.sin(a) * m * 0.823);
          c.stroke();
        }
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
    const irisMesh = part(eye, new THREE.PlaneGeometry(0.302, 0.302), iMat, 0, 0, 0.003);
    irisMesh.renderOrder = 31;
    eye.scale.set(1, 0.02, 1);
    s.tl.set([wMat, iMat], { opacity: 1 }, 0);
    s.tl.to(eye.scale, { y: 1, duration: 0.12, ease: 'power3.out' }, 0);
    s.tl.to(irisMesh.rotation, { z: s.ctx.sm.rig.calm ? -0.645 : -TAU, duration: 0.6, ease: 'power2.inOut' }, 0.04);
    s.tl.to(eye.scale, { y: 0.02, duration: 0.08, ease: 'power2.in' }, 0.62);
    s.drop(eye, 0.7, 0.05);
    lamp(s, 0.04, s.p(0, 1.14, 0.3), '#FF2A2A', 6, 0.6);
    // Chidori: a chirping ball of lightning in the hand, then the Raikiri dash under the slab
    const x = s.fit(1.011, 0.875);
    const orb = s.p(x, -0.407, 0.272);
    const m = miniature(s, s.p(x + 0.076, -0.625, 0.25));
    const arm = makeHand(s, m.pivot, '#273348');
    const g = arm.root;
    g.scale.setScalar(s.fit(1.47, 1.24));
    g.rotation.set(-1.05, -0.298, 1.265, 'YXZ');
    m.rod('#1E2A3F', [0, -0.302, -0.012], [0, -0.118, -0.003], 0.126, 0.098, g);
    m.rod('*#A6B8C6', [0, -0.21, -0.012], [0, -0.184, -0.003], 0.124, 0.118, g);
    for (const [i, f] of arm.fingers.entries()) {
      const phalanx = f.joints[1]!;
      const end = f.joints[2]!;
      m.rod('#E9B394', [0, 0, 0], [0, end.position.y, 0], 0.034, 0.03, phalanx);
      m.rod('#F1C0A0', [0, 0, 0], [0, f.end.position.y, 0], 0.031, 0.027, end);
      m.ball('#FFD4B3', [0, 0, 0], [0.029, 0.026, 0.029], f.end);
      s.at(0.164 + i * 0.072, () => {
        s.fx.bolt(f.end.getWorldPosition(new THREE.Vector3()), orb, { color: '#A8E7FF', width: 0.007, jitter: 0.09, segments: 5, duration: 0.123, intensity: 3 });
      });
    }
    const grip = { n: 0.7 };
    arm.pose(grip.n);
    m.show(0.014, 0.741, 0.164);
    s.tl.to(grip, { n: 0.141, duration: 0.239, ease: 'power2.out', onUpdate: () => arm.pose([grip.n, grip.n + 0.03, grip.n + 0.07, grip.n + 0.16], 0.127, 0.11) }, 0.083);
    const dash = s.p(-s.fit(1.138, 0.914), -0.66, 0.38);
    s.tl.to(g.rotation, { z: 1.7, y: -0.174, duration: 0.132 }, 0.474);
    s.tl.to(m.carrier.position, { x: dash.x, y: dash.y, z: dash.z, duration: 0.135, ease: 'power2.inOut' }, 0.576);
    const flash = m.ball('+#BFE9FF', [-0.076, 0.214, 0.032], [0.001, 0.001, 0.001]);
    s.tl.to(flash.scale, { x: 0.121, y: 0.072, z: 0.098, duration: 0.11 }, 0.48);
    trailFor(s, flash, 0.564, 0.713, { color: '#90CFFF', width: 0.097, length: 10, intensity: 1.91 });
    s.at(0.71, () => sparks(s, flash.getWorldPosition(new THREE.Vector3()), { count: 15, color: ['#A8E7FF', '#FFFFFF'], speed: [1.4, 3.2], gravity: 3.6 }));
    s.at(0.16, () => {
      s.fx.sphere(orb, { color: '#BFE9FF', radius: 0.15, duration: 0.436, mode: 'energy', intensity: 2.09, grow: 0.08 });
      s.fx.light(orb, { color: '#8FD8FF', intensity: 2.47, duration: 0.428, distance: 4 });
    });
    for (let i = 0; i < 7; i++) {
      const a = s.rng() * TAU;
      const r = 0.22 + s.rng() * 0.2;
      zap(s, 0.18 + i * 0.055, orb, s.p(x + Math.cos(a) * r, -0.407 + Math.sin(a) * r, 0.3 + (s.rng() - 0.5) * 0.2), { color: '#A8E4FF', width: 0.006, jitter: 0.3, segments: 6, branches: 1, duration: 0.08, intensity: 5 });
    }
    s.at(0.2, () => sparks(s, orb, { color: ['#BFE9FF', '#FFFFFF'], count: 16, speed: [1, 2.5], gravity: 0 }));
    s.at(0.58, () => {
      s.fx.slash(s.p(0.08, -0.437, 0.35), { color: '#9FDCFF', angle: 0.15, length: 1.7, width: 0.05, duration: 0.14, intensity: 5 });
      streaks(s, orb, s.right.clone().negate(), { color: ['#BFE9FF', '#FFFFFF'], count: 12, spread: [0.1, 0.06, 0.05] });
    });
    sfx(s, 0.16, 'mythic_charge', 0.3, 1.7);
    sfx(s, 0.58, 'vfx_slash', 0.35, 1.3);
  },

  // Killua — Godspeed "Whirlwind": a crackling afterimage zig-zags around the slab in four bounds, then a ChocoRobot box drops in as the reward.
  'killua-zoldyck': (s) => {
    const B = '#9FE6FF';
    const pts = [s.p(-1.06, 0.91, -0.29), s.p(1.03, 0.45, -0.36), s.p(-1.1, -0.08, -0.38), s.p(1.01, -0.55, -0.21), s.p(-0.5, -1.02, 0.38)];
    const legs = pts.length - 1;
    const LEG = 0.065;
    const runner = prop(s, new THREE.SphereGeometry(0.05, 12, 8), glowMat(s, '#FFFFFF', { intensity: 3 }).material, pts[0]);
    along(s, runner, pts, 0, LEG * legs);
    trailFor(s, runner, 0, LEG * legs, { color: B, width: 0.06, length: 14, intensity: 2.2 });
    for (let i = 0; i < legs; i++) {
      const a = pts[i]!;
      const b = pts[i + 1]!;
      zap(s, (i + 0.9) * LEG, a, b, { color: B, width: 0.007, jitter: 0.08, segments: 8, branches: 0, duration: 0.1, intensity: 2.6 });
      s.at((i + 1) * LEG, () => sparks(s, b, { count: 6, color: [B, '#FFFFFF'], speed: [1.5, 3] }));
    }
    s.drop(runner, LEG * legs, 0.06);
    lamp(s, 0, s.p(0.28, 0.6, -0.41), B, 4, 0.35);
    // The heavy spools sleep at the end of the throw. The string catches
    // on the return, winding on the opposite side of the still-spinning axle.
    for (const d of [-1, 1]) {
      const t = d < 0 ? 0.097 : 0;
      const m = miniature(s, s.p(d * s.fit(0.866, 0.761), d < 0 ? 1.013 : 0.856, 0.181));
      const mount = new THREE.Group();
      const reel = new THREE.Group();
      m.pivot.add(mount);
      mount.add(reel);
      const shell = '*#367CCC';
      const steel = '*#DEE8F1';
      const r = 0.057;
      m.rod(steel, [0, 0, -0.084], [0, 0, 0.084], r, r, reel);
      for (const sign of [-1, 1]) {
        m.rod(shell, [0, 0, sign * 0.022], [0, 0, sign * 0.083], 0.159, 0.202, reel);
        m.rod('*#19498E', [0, 0, sign * 0.083], [0, 0, sign * 0.127], 0.2, 0.166, reel);
        m.ring(steel, [0, 0, sign * 0.085], 0.192, 0.012, reel);
      }
      m.ring('+#7AD9FF', [0, 0, 0.13], 0.149, 0.008, reel);
      for (let j = 0; j < 6; j++) {
        const a = j * TAU / 6;
        m.rod('#E8F6FF', [Math.cos(a) * 0.12, Math.sin(a) * 0.12, 0.134],
          [Math.cos(a + TAU / 3) * 0.12, Math.sin(a + TAU / 3) * 0.12, 0.134], 0.011, 0.011, reel);
      }
      m.ball(steel, [0, 0, 0.126], [0.039, 0.039, 0.019], reel);
      m.ring('*#92A9D2', [0, 0, 0], 0.053, 0.012);
      const cord = strand(s, m.pivot, solidMat(s, '#E0F5FF', { metal: 0.3, emissive: '#68A1DF', emissiveIntensity: 0.81 }), 12);
      const calm = s.ctx.sm.rig.calm;
      const reach = d > 0 ? 1.335 : 1.414;
      const time = { t: 0 };
      const bend = () => {
        const fall = Math.min(1, time.t / 0.216);
        const sleep = THREE.MathUtils.clamp((time.t - 0.216) / 0.112, 0, 1);
        const climb = THREE.MathUtils.clamp((time.t - 0.328) / 0.213, 0, 1);
        const wind = 1 - (1 - climb) ** 2;
        const len = 0.169 + reach * (fall * fall - wind);
        const swing = 0.161 + Math.sin(time.t * 11.36) * 0.133;
        mount.position.set(d * len * Math.sin(swing), -len * Math.cos(swing), -0.01);
        mount.rotation.set(0.471 * Math.cos(time.t * 9.84), -d * (0.32 - 0.71 * sleep), 0);
        reel.rotation.z = d * (fall * fall + wind + sleep * 0.864) * (calm ? 0.421 : reach / r);
        for (let k = 0; k < cord.pts.length; k++) {
          const u = k / 12;
          const tension = Math.sin(Math.PI * u) * 0.093 * Math.sin(time.t * 19) * (1 - fall + wind);
          cord.pts[k]!.set(d * (r * (1 - 2 * sleep) * u + tension) + u * mount.position.x, u * mount.position.y, -u * 0.01);
        }
        cord.bend(0.0076);
      };
      bend();
      m.show(t, t + 0.478, 0.115);
      s.tl.to(time, { t: 0.541, duration: 0.541, ease: 'none', onUpdate: bend }, t);
      s.at(t + 0.216, () => {
        const hit = reel.getWorldPosition(new THREE.Vector3());
        s.fx.bolt(hit, s.p(d * 0.48, -0.21, 0.197), { color: B, width: 0.009, jitter: 0.161, segments: 7, duration: 0.117, intensity: 3.2 });
        sparks(s, hit, { color: [B, '#FFFFFF'], count: 6, speed: [1.5, 3.5] });
      });
      s.tl.to(m.pivot.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.116, ease: 'sine.in' }, t + 0.425);
    }
    // ChocoRobot-kun
    const box = group(s);
    faceCam(s, box, -0.15);
    box.scale.setScalar(1.74);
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
    const pack = parts(s, box);
    const lid = pack.box('#EA4032', [0, 0.128, -0.036], [0.2, 0.009, 0.07]);
    const sweet = new THREE.Group();
    box.add(sweet);
    for (const x of [-0.037, 0.037]) {
      for (let row = 0; row < 3; row++) {
        pack.box('#874527', [x, 0.086 - 0.064 * row, 0.016], [0.066, 0.057, 0.025], sweet);
        pack.box('#B87443', [x, 0.086 - 0.064 * row, 0.032], [0.052, 0.044, 0.009], sweet);
      }
    }
    pack.box('#572E20', [0, 0.023, 0.002], [0.156, 0.2, 0.025], sweet);
    const land = onDisc(s, 0.78, 0.28, 0.247);
    const TL = 0.56;
    s.tl.to(lid.rotation, { x: 1.979, duration: 0.081, ease: 'back.out(1.9)' }, TL);
    s.tl.to(sweet.position, { y: 0.171, duration: 0.148, ease: 'back.out(2.4)' }, TL + 0.063);
    s.tl.to(box.rotation, { z: '+=0.294', duration: 0.192, ease: 'power2.out', repeat: 1, yoyo: true }, TL - 0.108);
    fly(s, box, { from: s.p(s.fit(1.305, 1.025), 1.375, 0.261), to: land, t: 0.36, dur: TL - 0.36, ease: 'power2.in' });
    s.tl.to(box.position, { y: land.y + 0.06, duration: 0.07, ease: 'power2.out', yoyo: true, repeat: 1 }, TL);
    s.at(TL, () => {
      glint(s, land.clone().setY(land.y + 0.24), { color: '#FFE7B0', size: 0.3 });
      smoke(s, onDisc(s, 0.78, 0.28, 0.02), { count: 3, size: [0.06, 0.12] });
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
    const x = s.fit(-0.997, -0.864);
    const steel = solidMat(s, '#865249', { metal: 0.861, rough: 0.477, emissive: '#662120', emissiveIntensity: 0.572 });
    const m = parts(s, sword);
    const blade: readonly Pt[] = [
      [-0.044, 0], [0.031, 0.059], [0.013, 0.122], [0.086, 0.176], [0.069, 0.277], [0.095, 0.311], [0.105, 0.937],
      [-0.111, 0.937], [-0.104, 0.572], [-0.08, 0.533], [-0.094, 0.509], [-0.083, 0.182], [-0.062, 0.105],
    ];
    part(sword, pivotGeo(blade, 0.051), steel);
    const fuller = part(sword, pivotGeo([[-0.021, 0.185], [0.029, 0.325], [0.044, 0.896], [-0.049, 0.894]], 0.01),
      solidMat(s, '#29151A', { rough: 0.72, emissive: RED, emissiveIntensity: 0.017 }), 0, 0, 0.029);
    s.tl.to(fuller.material as THREE.MeshStandardNodeMaterial, { emissiveIntensity: 1.271, yoyo: true, repeat: 3, duration: 0.157 }, 0.252);
    for (const sign of [-1, 1]) {
      m.rod('*#BEB4A3', [sign * 0.084, 0.304, 0.028], [sign * 0.093, 0.906, 0.028], 0.007, 0.014);
      m.rod('*#B9A185', [0, 0.961, 0], [sign * 0.188, 0.976, 0], 0.037, 0.024);
      m.rod('*#A89481', [sign * 0.181, 0.973, 0], [sign * 0.243, 0.937, 0], 0.029, 0.016);
      m.ball('*#5F4F40', [sign * 0.232, 0.941, 0], [0.032, 0.043, 0.039]);
    }
    m.rod('#3C211B', [0, 0.959, 0], [0, 1.269, 0], 0.043);
    for (let i = 0; i < 6; i++) m.ring('#886145', [0, 1.016 + i * 0.044, 0], 0.044, 0.011).rotation.x = 1.261;
    m.ball('*#C2AE95', [0, 1.311, 0], [0.078, 0.092, 0.065]);
    m.ring('*#AA8A68', [0, 0.951, 0.038], 0.069, 0.017);
    m.ball('#39141B', [0, 0.951, 0.055], [0.055, 0.068, 0.038]);
    // A torn shred of red cloak stays caught under the guard.
    const cloth = s.fx.add(drape(s.ctx, s.tl, 0, 111, 0.409, 0.918, (c, w, h) => {
      const silk = c.createLinearGradient(0, 0, w, 0);
      silk.addColorStop(0, '#4D0A16'); silk.addColorStop(0.52, '#A9212F'); silk.addColorStop(1, '#3C0712');
      c.beginPath(); c.moveTo(0, 0); c.lineTo(w, 0);
      for (let i = 24; i >= 0; i--) {
        c.lineTo(i / 24 * w, h * (0.672 + 0.293 * Math.sin(i * 5.041) - (i % 3) * 0.057));
      }
      c.closePath(); c.fillStyle = silk; c.fill();
      c.fillStyle = '#997248'; c.fillRect(0.084 * w, 0, 0.024 * w, 0.54 * h);
      for (let i = 0; i < 7; i++) c.clearRect((0.2 + 0.077 * i) * w, (0.197 + i * 0.061) * h, 0.022 * w, h * 0.083);
    }, -0.48, 0.196), sword);
    cloth.position.set(-0.137, 0.971, -0.037);
    cloth.rotation.z = -0.063;
    sword.rotation.set(0, Math.atan2(s.toCam.x, s.toCam.z), 0.086, 'YXZ');
    const land = onDisc(s, x, 0.137, -0.048);
    s.tl.to(sword.rotation, { z: -0.074, duration: 0.067, ease: 'power2.out' }, 0.14);
    s.tl.to(sword.rotation, { z: 0.046, duration: 0.238, ease: 'elastic.out(1,0.546)' }, 0.207);
    fly(s, sword, { from: land.clone().setY(land.y + 1.7), to: land, dur: 0.14, ease: 'power3.in' });
    s.at(0.14, () => {
      sparks(s, land, { color: ['#FFB070', '#FF5030'], count: 18, speed: [2, 4.5], cone: 1.1 });
      shards(s, land, { color: ['#8C857A', '#5E584F'], count: 8, cone: 1 });
      smoke(s, land, { count: 5, color: ['#4A4440', '#2E2A27'], size: [0.15, 0.3] });
      s.fx.crack(onDisc(s, x, 0.137, 0.004), { color: RED, radius: 0.45, duration: 0.9, intensity: 2 });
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
      // Souls peel out of the orb. The bolts strike where the wisps die.
      const spirit = miniature(s, soul);
      spirit.ball('#43101A', [0, 0, 0], [0.097, 0.084, 0.076]);
      spirit.box('#511524', [0, -0.067, 0.036], [0.109, 0.061, 0.069]);
      for (const sign of [-1, 1]) {
        spirit.ball('+#FF4E3D', [sign * 0.041, 0.001, 0.073], [0.027, 0.022, 0.011]).rotation.z = sign * 0.36;
      }
      const time = i * 0.071 + 0.274;
      const side = Math.sign(x);
      const bend = s.p(side * s.fit(1.151, 0.953), 0.976 - i * 0.092, -0.358);
      const path = new THREE.QuadraticBezierCurve3(soul, bend.clone().addScaledVector(s.right, 0.683 * side), g);
      const f = { u: 0 };
      popIn(s, spirit.carrier, time, 0.117, 1.127);
      trailFor(s, spirit.carrier, time, time + 0.208, { color: '#B7182D', width: 0.064, length: 10, intensity: 1.341 });
      s.tl.to(f, { u: 1, duration: 0.208, ease: 'power1.in', onUpdate: () => { path.getPoint(f.u, spirit.carrier.position); } }, time);
      s.drop(spirit.carrier, time + 0.173, 0.053);
      const t = time + 0.208;
      zap(s, t, g.clone().add(new THREE.Vector3(0.15, 2.5, -0.1)), g, { color: RED, width: 0.012, jitter: 0.1, segments: 12, branches: 2, duration: 0.14, intensity: 5 });
      s.at(t + 0.02, () => {
        sparks(s, g, { color: ['#FF6A6A', '#FFD0C8'], count: 8, speed: [1.5, 3.5], cone: 1 });
        s.fx.light(g, { color: RED, intensity: 7, duration: 0.2, distance: 2.5 });
      });
    });
    sfx(s, 0.14, 'clash_hit', 0.4, 0.75);
    sfx(s, 0.482, 'mythic_thunder', 0.3, 1.25);
    s.drop(sword, 0.95, 0.25);
  },

  // Chun-Li — Hyakuretsukyaku: a flurry of blurred kick arcs hammers beside the slab (百裂脚), then a Kikoken skims under it.
  'chun-li': (s) => {
    // The laced boot draws three distinct arcs, each with two short echoes.
    const boot = miniature(s, s.p(s.fit(1.235, 0.966), -0.334, 0.238));
    const ivory = '#F5F1EC';
    const sole = boot.ball('#956138', [-0.082, -0.093, 0], [0.243, 0.043, 0.108]);
    boot.ball(ivory, [-0.087, -0.022, 0], [0.224, 0.09, 0.106]);
    boot.ball(ivory, [-0.022, 0.023, 0], [0.144, 0.111, 0.106]);
    boot.rod(ivory, [0.03, 0.039, 0], [0.016, 0.463, 0], 0.115, 0.153);
    boot.rod('#FDD370', [0.016, 0.45, 0], [0.016, 0.512, 0], 0.156, 0.158);
    boot.rod('#204EB6', [0.016, 0.49, 0], [0.016, 0.555, 0], 0.149, 0.142);
    for (let j = 0; j < 5; j++) {
      const y = 0.055 + j * 0.068;
      for (const sign of [-1, 1]) {
        boot.rod('*#B68D49', [-0.029 * sign - 0.04, y, 0.096 + j * 0.009],
          [0.029 * sign - 0.04, y + 0.054, 0.096 + j * 0.009], 0.009);
      }
    }
    boot.show(0, 0.304, 0.075);
    s.tl.to(boot.pivot.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.082, ease: 'sine.in' }, 0.298);
    boot.pivot.rotation.set(0.214, -0.359, -2.163);
    trailFor(s, sole, 0.027, 0.329, { color: '#A8D9FF', width: 0.049, length: 5, intensity: 1.653 });
    for (let j = 0; j < 3; j++) {
      const angle = j === 1 ? -0.886 : j === 0 ? -1.545 : -0.132;
      const t = j * 0.114;
      s.tl.to(boot.pivot.rotation, { z: angle, duration: 0.06, ease: 'sine.inOut' }, t);
      s.tl.to(boot.pivot.rotation, { z: -2.163, duration: 0.054, ease: 'power1.in' }, t + 0.06);
      s.tl.to(boot.pivot.position, { x: -0.126, y: 0.145 * j, duration: 0.057, ease: 'power1.out', yoyo: true, repeat: 1 }, t);
    }
    for (let i = 0; i < 9; i++) {
      const at = s.p(0.86 + (s.rng() - 0.5) * 0.24, -0.25 + (s.rng() - 0.5) * 0.45, 0.3);
      const ang = -0.771 + Math.floor(i / 3) * 0.631 + (s.rng() - 0.5) * 0.414;
      s.at(i * 0.038, () => {
        s.fx.slash(at, { color: i % 2 ? '#FFE08A' : '#8FB4FF', angle: ang, length: 0.6, width: 0.045, duration: 0.11, intensity: 2.71, curve: 0.06 });
        burst(s, { count: 3, at, spread: 0.02, life: [0.1, 0.18], size: [0.05, 0.09], endScale: 0.2, color: ['#FFFFFF', '#FFE9A8'], shape: 'star', intensity: [3, 4] });
        if (i % 3 === 0) s.fx.shockwave(at, { color: '#FFF2C8', radius: 0.2, duration: 0.14, facing: 'camera', intensity: 2.5, thickness: 0.18 });
      });
    }
    lamp(s, 0, s.p(0.86, -0.25, 0.5), '#FFE08A', 3.24, 0.35);
    word(s, '百裂脚', { t: 0.06, at: s.p(0.92, 0.62, 0.2), w: 0.85, font: 'cjk', fill: '#FBC02D', stroke: '#1E3A8A', hold: 0.42, aspect: 0.4 });
    // Turn both palms out. The two weighted cuffs recoil on release.
    for (const sign of [-1, 1]) {
      const m = miniature(s, s.p(s.fit(1.216, 0.953), -0.512 + sign * 0.236, 0.265 - sign * 0.069));
      const arm = makeHand(s, m.pivot, '#F7BF90', '#FFE6CE');
      arm.root.scale.set(sign * 0.943, 0.943, 0.943);
      arm.root.rotation.set(0.3, -1.127, sign < 0 ? 2.279 : 0.862, 'YXZ');
      arm.pose([0.081, 0.119, 0.142, 0.194], 0.13, 0.17);
      const cuff = new THREE.Group();
      arm.root.add(cuff);
      cuff.position.y = -0.193;
      m.rod('#211C39', [0, -0.085, 0], [0, 0.073, 0], 0.158, 0.158, cuff);
      for (const d of [-1, 1]) m.ring('*#FFCE6D', [0, d * 0.071, 0], 0.153, 0.009, cuff).rotation.x = Math.PI / 2;
      for (let j = 0; j < 8; j++) {
        const a = j * TAU / 8;
        const x = Math.cos(a), z = Math.sin(a);
        m.rod('*#FFF8EC', [x * 0.139, 0, z * 0.139], [x * 0.265, 0, z * 0.265], 0.063, 0.001, cuff);
      }
      m.show(0.257, 0.724, 0.131);
      const push = s.p(s.fit(0.851, 0.805), -0.476 + sign * 0.287, 0.316 - sign * 0.059);
      s.tl.to(m.carrier.position, { x: push.x, y: push.y, z: push.z, duration: 0.104, ease: 'power2.in' }, 0.31);
      s.tl.to(m.pivot.position, { x: s.fit(0.157, 0.078), duration: 0.203, ease: 'elastic.out(1,0.68)' }, 0.414);
      s.tl.to(cuff.rotation, { y: sign * 0.542, duration: 0.28, ease: 'sine.inOut' }, 0.355);
    }
    // Kikoken
    const ki = group(s);
    part(ki, new THREE.SphereGeometry(0.085, 20, 14), glowMat(s, '#BFE0FF', { intensity: 3 }).material);
    part(ki, new THREE.SphereGeometry(0.14, 20, 14), glowMat(s, '#4F9BFF', { intensity: 2.2, fresnel: true }).material);
    popIn(s, ki, 0.4, 0.08);
    fly(s, ki, {
      from: s.p(0.715, -0.476, 0.422),
      to: s.p(-1.8, -0.864, 0.3),
      t: 0.4,
      dur: 0.32,
      ease: 'power1.in',
      trail: { color: '#5AA9FF', width: 0.12, length: 14 },
      onArrive: () => sparks(s, ki.position, { color: ['#8FC4FF', '#FFFFFF'], count: 10 }),
    });
    s.drop(ki, 0.74, 0.06);
    lamp(s, 0.4, s.p(0.6, -0.71, 0.5), '#5AA9FF', 4.75, 0.4);
    sfx(s, 0, 'vfx_impact', 0.35, 1.8);
    sfx(s, 0.4, 'card_whoosh', 0.35, 0.85);
  },

  // Kazuya — an Electric Wind God Fist crackles beside the slab, Devil wings unfurl behind it, the third-eye laser scorches the pedestal.
  'kazuya-mishima': (s) => {
    const x = s.fit(1.026, 0.827);
    const hit = s.p(x, 0.251, 0.235);
    const gauntlet = miniature(s, s.p(x - 0.121, -0.784, 0.179));
    const fist = makeHand(s, gauntlet.pivot, '#A5172A');
    fist.pose(0.975, 0.004, 0.925);
    fist.root.rotation.set(0.221, Math.PI - 0.446, -0.078);
    gauntlet.rod('#510F1C', [0, -0.312, -0.026], [0, -0.154, -0.016], 0.147, 0.132);
    gauntlet.rod('#A4162E', [0, -0.284, -0.026], [0, -0.22, -0.021], 0.15, 0.147);
    const studs = [-0.108, -0.036, 0.041, 0.107].map((v, i) => {
      const stud = gauntlet.ball('*#D6C8AE', [v, 0.087 - 0.005 * i, -0.049], [0.026, 0.024, 0.024], fist.root);
      gauntlet.ball('*#C6B8B8', [v * 0.831, -0.026, -0.057], [0.019, 0.019, 0.019], fist.root);
      return stud;
    });
    gauntlet.show(0, 0.239, 0.129);
    gauntlet.carrier.scale.setScalar(s.fit(1.616, 1.382));
    s.tl.to(gauntlet.carrier.position, { x: hit.x, y: hit.y, z: hit.z, duration: 0.159, ease: 'power2.in' }, 0);
    s.tl.to(fist.root.rotation, { y: Math.PI + 0.409, duration: 0.224, ease: 'sine.inOut' }, 0);
    s.tl.to(gauntlet.pivot.position, { y: 0.175, duration: 0.125, ease: 'power2.out' }, 0.159);
    s.at(0.159, () => {
      s.fx.slash(s.p(x, -0.189, 0.196), { color: '#B388FF', angle: 1.386, length: 1.167, width: 0.057, duration: 0.155, intensity: 3.12, curve: 0.1 });
      for (let i = 0; i < 4; i++) {
        const start = studs[i]!.getWorldPosition(new THREE.Vector3());
        s.fx.bolt(start, s.p(x + Math.cos(i * 1.7) * 0.398, 0.302 + Math.sin(i * 1.7) * 0.472, 0.247),
          { color: '#9DB4FF', width: 0.009, jitter: 0.14, segments: 5, branches: 0, duration: 0.127, intensity: 3.59 });
      }
      burst(s, { count: 20, at: hit, spread: 0.03, velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [2, 5] }, life: [0.12, 0.3], size: [0.02, 0.05], color: ['#7FA2FF', '#E0D4FF', '#FFFFFF'], gravity: 2, drag: 2, shape: 'shard', spin: [-10, 10], intensity: [2.6, 3.6] });
      glint(s, hit, { color: '#D9CCFF', size: 0.45 });
      s.fx.light(hit, { color: '#8C6CFF', intensity: 14, duration: 0.35, distance: 4 });
      s.fx.shake(0.15);
    });
    // Devil wings
    for (const sign of [-1, 1]) {
      const shoulder = miniature(s, s.p(sign * 0.297, 0.244, -0.592));
      const root = shoulder.pivot;
      root.scale.x = sign;
      const wrist = s.fx.add(new THREE.Group(), root);
      wrist.position.set(0.457, 0.521, -0.057);
      shoulder.rod('#280D30', [0, 0, 0], [0.279, 0.163, 0.056], 0.067, 0.076);
      shoulder.rod('#491648', [0.279, 0.163, 0.056], [0.457, 0.521, -0.057], 0.077, 0.053);
      shoulder.rod('*#B78798', [0, 0, 0], [0.013, 0.177, -0.06], 0.047, 0.002, wrist);
      shoulder.ball('#390D36', [0, 0, 0], [0.08, 0.067, 0.067], wrist);
      const wing = webbedWing(s, wrist, [[-0.412, -0.811, 0.108], [0.089, -1.02, 0.059],
        [0.636, -0.791, -0.031], [0.953, -0.284, -0.158], [1.166, 0.432, -0.321]],
        '#250833', '#43103C', '#B13B78');
      popIn(s, shoulder.carrier, 0.169, 0.232, s.fit(1.017, 0.739), 'power2.out');
      s.tl.fromTo(root.rotation, { y: 1.11 * sign, z: 0.742 * sign }, { y: 0.047 * sign, z: 0.084 * sign, duration: 0.311,
        ease: 'sine.out', immediateRender: false }, 0.166);
      s.tl.to(wing.pose, { spread: 1, thrust: 0.217, duration: 0.237, ease: 'power2.out', onUpdate: wing.update }, 0.239);
      s.tl.to(wing.pose, { spread: 0.779, thrust: -0.639, duration: 0.194, ease: 'sine.inOut',
        yoyo: true, repeat: 1, onUpdate: wing.update }, 0.49);
      s.tl.to(root.rotation, { z: -0.212 * sign, y: 0.344 * sign, duration: 0.179, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.457);
      s.drop(shoulder.carrier, 0.889, 0.2);
    }
    s.at(0.2, () => motes(s, s.p(0, 0.55, -0.2), { color: ['#9C5CFF', '#E53935'], count: 22, spread: [1.2, 0.4, 0.1], shape: 'ember' }));
    // third-eye laser
    const eyeP = s.p(0, 1.077, 0.062);
    const eye = miniature(s, eyeP);
    eye.cut('#26071F', [0, 0, 0], [[-0.303, 0.083], [0, 0.103], [0.301, 0.083], [0.069, -0.096], [-0.089, -0.096]], 0.057);
    eye.ball('+#F1345F', [0, -0.01, 0.029], [0.186, 0.073, 0.022]);
    eye.ball('#2F0927', [0, -0.006, 0.061], [0.026, 0.067, 0.023]);
    eye.pivot.scale.y = 0.008;
    eye.carrier.visible = false;
    s.tl.set(eye.carrier, { visible: true }, 0.359);
    s.tl.to(eye.pivot.scale, { y: 1, duration: 0.121, ease: 'back.out(1.9)' }, 0.359);
    s.tl.to(eye.pivot.scale, { y: 0.009, duration: 0.142, ease: 'power2.in' }, 0.684);
    s.drop(eye.carrier, 0.769, 0.078);
    const tgt = onDisc(s, -0.82, 0.35, 0.01);
    s.at(0.515, () => {
      glint(s, eyeP, { color: '#FF4D6A', size: 0.4 });
      s.fx.beam(eyeP, tgt, { color: '#FF3B5C', width: 0.035, duration: 0.14, intensity: 6, attack: 0.02 });
    });
    s.at(0.551, () => {
      sparks(s, tgt, { color: ['#FF6A80', '#FFD0D8'], count: 18, speed: [2, 4.5], cone: 1.1 });
      smoke(s, tgt, { count: 4, color: ['#3A2440', '#24182A'] });
      s.fx.crack(tgt, { color: '#FF3B5C', radius: 0.25, duration: 0.7, intensity: 2 });
      s.fx.light(tgt, { color: '#FF3B5C', intensity: 12, duration: 0.4, distance: 3 });
    });
    sfx(s, 0.159, 'vfx_impact', 0.4, 1.3);
    sfx(s, 0.515, 'mythic_laser', 0.22, 1.5);
  },

  // Raiden (MK) — his straw kasa is flung like a crackling frisbee around the slab, then teleports in a thunderclap… onto the slab's head.
  'raiden-mk': (s) => {
    const hat = group(s);
    const straw = s.fx.add(new THREE.Group(), hat);
    const m = parts(s, straw);
    const height = 0.302, radius = 0.528;
    const shell = solidMat(s, '#96754C', { metal: 0.079, rough: 0.783, emissive: '#865E36', emissiveIntensity: 0.605 });
    part(straw, new THREE.ConeGeometry(radius, height, 40, 1, true), shell);
    // Flat strips from the crown are stitched to hoops of increasing radius.
    for (let j = 0; j < 20; j++) {
      const a = j * TAU / 20;
      const rib = s.fx.add(new THREE.Group(), straw);
      rib.rotation.y = a;
      m.rod(j % 2 ? '#F4CB85' : '#CCA865', [0, 0.151, 0], [radius, -0.147, 0], 0.006, 0.013, rib);
      m.rod('#49331A', [0, 0.149, 0.016], [radius, -0.155, 0.014], 0.003, 0.006, rib);
    }
    for (let i = 1; i < 10; i++) {
      const v = i * 0.1;
      m.ring(i % 2 ? '#A57E48' : '#C9A265', [0, height * (0.5 - v), 0], v * radius, 0.007).rotation.x = Math.PI / 2;
    }
    m.ring('*#3B4654', [0, -0.151, 0], radius, 0.023).rotation.x = Math.PI / 2;
    m.ring('+#7FCEFF', [0, -0.153, 0], radius + 0.022, 0.009).rotation.x = Math.PI / 2;
    m.rod('*#B08744', [0, 0.137, 0], [0, 0.204, 0], 0.058, 0.036);
    m.ring('*#523916', [0, 0.144, 0], 0.058, 0.012).rotation.x = Math.PI / 2;
    const fwd = s.toCam.clone().setY(0).normalize();
    const st = { u: 0, rise: 0 };
    const flight = () => {
      const a = Math.PI - 3 * Math.PI * st.u;
      s.p(Math.cos(a) * s.fit(1.173, 0.879), -0.446 - 0.149 * Math.sin(a) + 0.58 * st.u ** 3,
        0.637 * Math.sin(a), hat.position);
      hat.quaternion.setFromAxisAngle(fwd, Math.cos(a) * 0.388);
      hat.rotateX(0.221 * Math.sin(a));
    };
    flight();
    popIn(s, hat, 0, 0.095, s.fit(1.054, 0.871), 'power2.out');
    const D = 0.5;
    s.tl.to(st, { u: 1, duration: D, ease: 'sine.inOut', onUpdate: flight }, 0);
    s.tl.to(straw.rotation, { y: -11.88, duration: D, ease: 'none' }, 0);
    s.tl.to(straw.rotation, { y: -13.07, duration: 0.312, ease: 'power3.out' }, D + 0.1);
    trailFor(s, hat, 0, D, { color: '#9FD8FF', width: 0.042, length: 11, intensity: 1.643 });
    for (let i = 1; i <= 4; i++) s.at(i * 0.1, () => {
      const point = straw.localToWorld(new THREE.Vector3(radius, -0.151, 0));
      sparks(s, point, { color: ['#BFE6FF', '#FFFFFF'], count: 6, speed: [0.8, 2] });
      s.fx.bolt(point, straw.localToWorld(new THREE.Vector3(0, 0.204, 0)), { color: '#7ABFFF', width: 0.009,
        jitter: 0.074, segments: 7, duration: 0.102, intensity: 2.031 });
    });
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
      s.onSlab(-0.027, 1.126, 0.012, hat.position);
      // tilted sideways in the screen plane (roll about the flattened view axis), so the cone stays side-on
      hat.quaternion.setFromAxisAngle(fwd, 0.22);
      st.rise = 0.141;
      hat.visible = true;
      glint(s, hat.position, { color: '#DDF2FF', size: 0.4 });
      sparks(s, hat.position, { color: ['#9FD8FF', '#FFFFFF'], count: 10, speed: [1, 2.5] });
    });
    s.tl.to(st, { rise: 0, duration: 0.554, ease: 'elastic.out(1.05,0.492)', onUpdate: () => {
      s.onSlab(-0.027, 0.985 + st.rise, 0.012, hat.position);
      hat.quaternion.setFromAxisAngle(fwd, 0.109 + st.rise * 0.735);
    } }, D + 0.1);
    sfx(s, 0, 'card_whoosh', 0.35, 1.1);
    sfx(s, D, 'mythic_portal', 0.3, 1.7);
    s.drop(hat, 0.98, 0.2);
  },

  // Pikachu — two black-tipped ears peek up from behind the slab, twitch… "PIKA-CHUUU!" and a Thunderbolt leaps from their tips.
  pikachu: (s) => {
    // The root follows the jump behind the card. Only the tip stores charge.
    const tail = miniature(s, s.p(-0.177, -0.472, -0.302));
    tail.rod('#9A5622', [0, 0, 0], [-0.338, 0.095, 0], 0.046, 0.079);
    const blade = new THREE.Group();
    blade.position.set(-0.333, 0.089, 0);
    tail.pivot.add(blade);
    tail.cut('#A35324', [-0.078, 0.068, 0], [[0.065, -0.06], [-0.168, -0.044], [-0.115, 0.202], [-0.037, 0.131], [-0.04, 0.02]], 0.073, blade);
    tail.cut('#FFCF1D', [-0.287, 0.542, 0],
      [[-0.037, 0.097], [-0.067, 0.225], [-0.31, 0.323], [-0.13, 0.444], [-0.493, 1.058],
       [-0.753, 0.858], [-0.377, 0.491], [-0.535, 0.344], [-0.175, 0.177], [-0.238, 0.124],
       [-0.156, 0.041], [-0.114, 0.135]], 0.08, blade);
    const point = tail.ball('+#FFEE83', [-0.395, 1.045, 0.037], [0.012, 0.011, 0.01], blade);
    tail.rod('#FFE382', [-0.382, 1.019, 0.039], [-0.06, 0.465, 0.039], 0.019, 0.006, blade);
    tail.show(0.018, 0.81, 0.174);
    blade.rotation.z = -1.19;
    s.tl.to(blade.rotation, { z: 0.066, duration: 0.171, ease: 'back.out(1.7)' }, 0.03);
    s.tl.to(blade.rotation, { z: -0.494, duration: 0.167, ease: 'power2.in' }, 0.196);
    s.tl.to(blade.rotation, { z: 0.021, duration: 0.22, ease: 'elastic.out(1,0.68)' }, 0.363);
    s.tl.to(blade.rotation, { z: -1.5, duration: 0.25, ease: 'power1.in' }, 0.705);
    s.tl.to(tail.pivot.position, { y: 0.118, duration: 0.188, yoyo: true, repeat: 1 }, 0.287);
    s.at(0.193, () => {
      const spark = point.getWorldPosition(new THREE.Vector3());
      glint(s, spark, { size: 0.241, color: '#FFF083' });
      s.fx.bolt(spark, s.p(-1.653, 1.4, -0.12), { color: '#FFE563', segments: 8, duration: 0.129, jitter: 0.141, width: 0.012, intensity: 3 });
    });
    const ears = group(s);
    faceCam(s, ears);
    const low = s.p(0, 0.12, -0.14);
    const high = s.p(0, 0.85, -0.14);
    ears.position.copy(low);
    const yellow = solidMat(s, '#FDD835', { metal: 0, rough: 0.55, emissive: '#6A5200', emissiveIntensity: 0.6 });
    const black = solidMat(s, '#151515', { metal: 0, rough: 0.6 });
    const earGeo = new THREE.LatheGeometry([
      new THREE.Vector2(0, -0.117), new THREE.Vector2(0.064, -0.079),
      new THREE.Vector2(0.085, 0.049), new THREE.Vector2(0.079, 0.153),
      new THREE.Vector2(0.068, 0.217), new THREE.Vector2(0, 0.217),
    ], 16);

    const tipGeo = new THREE.ConeGeometry(0.068, 0.181, 18);
    tipGeo.translate(0, 0.09, 0);
    const pivots: THREE.Group[] = [];
    for (const side of [-1, 1]) {
      const pv = new THREE.Group();
      pv.position.set(side * 0.26, 0, 0);
      pv.rotation.z = -side * 0.38;
      pv.scale.z = 0.55;
      ears.add(pv);
      part(pv, earGeo, yellow);
      part(pv, tipGeo, black, 0, 0.217, 0);
      pivots.push(pv);
    }
    s.tl.to(ears.position, { x: high.x, y: high.y, z: high.z, duration: 0.18, ease: 'back.out(2.2)' }, 0.02);
    pivots.forEach((pv, i) => {
      s.tl.to(pv.rotation, { z: i ? '-=0.22' : '+=0.22', duration: 0.06, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.2 + i * 0.03);
    });
    s.at(0.36, () => {
      ears.updateMatrixWorld(true);
      pivots.forEach((pv, i) => {
        const tip = pv.localToWorld(new THREE.Vector3(0, 0.398, 0));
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
    const kat = group(s, s.p(s.fit(0.884, 0.701), -0.465, 0.22));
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
    const hf = parts(s, kat);
    hf.rod('*#737D88', [-0.029, 0.025, 0], [-0.029, 0.927, 0], 0.016, 0.006);
    hf.box('*#BABFC6', [0, 0, 0], [0.157, 0.024, 0.087]).rotation.z = 0.262;
    for (let i = 0; i < 6; i++)
      hf.box(i === 0 ? '+#FB1B25' : '*#9EABBA', [0, -0.039 - 0.039 * i, 0], [0.047, 0.021, 0.043]).rotation.z = -0.183;
    for (let i = 0; i < 4; i++)
      hf.box('#272736', [0, 0.034 + 0.033 * i, 0.006], [0.019, 0.011, 0.006]);
    faceCam(s, kat, -0.31);
    const z0 = kat.rotation.z;
    popIn(s, kat, 0, 0.08, s.fit(1.382, 1.167));
    s.tl.fromTo(kat.rotation, { z: z0 - (s.ctx.sm.rig.calm ? 0.38 : 2.8) }, { z: z0, duration: 0.32, ease: 'power3.out' }, 0);
    trailFor(s, kat, 0, 0.3, { color: '#FF3344', width: 0.06, length: 8, offset: [0, 0.98, 0] });
    s.drop(kat, 0.85, 0.2);
    // Zandatsu. A conductive core slides between the plated fingers.
    // The collars bend outwards near each end as tension leaves the cable.
    const sAt = s.p(s.fit(-0.967, -0.812), 0.01, 0.166);
    const grab = miniature(s, sAt);
    const palm = makeHand(s, grab.pivot, '*#777A89', '*#D4DCEA');
    palm.root.scale.setScalar(s.fit(1.47, 1.321));
    palm.root.rotation.set(0.026, 0.114, -1.032, 'ZYX');
    palm.root.position.set(-0.132, -0.094, -0.083);
    for (const finger of [...palm.fingers, palm.thumb]) {
      for (const joint of finger.joints) {
        grab.rod('*#B8BAC7', [0, 0.014, 0], [0, 0.026, 0], 0.038, 0.036, joint);
        grab.box('*#C3C7D2', [0, 0.04, -0.032], [0.045, 0.056, 0.015], joint);
        grab.ball('+#C32B20', [0, 0, -0.035], [0.009, 0.009, 0.006], joint);
      }
    }
    grab.rod('*#B8B8BF', [0, -0.319, 0], [0, -0.178, 0], 0.121, 0.099, palm.root);
    grab.rod('*#363646', [0, -0.307, 0], [0, -0.272, 0], 0.127, 0.124, palm.root);
    grab.show(0.273, 0.939, 0.19);
    const spine = miniature(s, s.p(-0.612, -0.509, 0.311));
    const vertebrae = Array.from({ length: 10 }, (_, i) => {
      const collar = new THREE.Group();
      spine.pivot.add(collar);
      spine.rod('*#526477', [0, -0.024, 0], [0, 0.024, 0], 0.066, 0.077, collar);
      spine.rod('+#39C4EB', [0, -0.047, 0], [0, -0.025, 0], 0.052, 0.053, collar);
      spine.box(i % 2 ? '*#EBF0F7' : '*#80BEDF', [0.013, 0, 0.069], [0.157, 0.035, 0.019], collar);
      spine.rod('+#37AEFF', [0, -0.038, 0.08], [0, 0.044, 0.08], 0.008, 0.012, collar);
      return collar;
    });
    spine.pivot.rotation.z = -0.348;
    const pos = sAt.clone().addScaledVector(s.toCam, 0.089);
    s.tl.to(spine.carrier.position, { x: pos.x, y: pos.y, z: pos.z, duration: 0.196, ease: 'power2.out' }, 0.29);
    popIn(s, spine.pivot, 0.273, 0.134);
    const crush = { p: 0, wave: 0 };
    palm.pose(0.07, 0.145, 0.085);
    s.tl.to(crush, { p: 1, duration: 0.172, ease: 'power3.in', onUpdate: () => {
      const t = crush.p;
      palm.pose(0.07 + 0.864 * t, 0.145 - 0.131 * t, 0.085 + 0.881 * t);
    } }, 0.428);
    s.tl.to(crush, { wave: 1, duration: 0.399, ease: 'none', onUpdate: () => {
      vertebrae.forEach((v, i) => {
        const d = (i - 4.5) / 4.5;
        const bend = 0.046 * Math.sin(9 * crush.wave + 3.4 * d) + 0.124 * crush.p;
        v.position.set(d * d * bend, (0.328 - 0.112 * crush.p) * d, 0.017 * d);
        v.rotation.z = -6.03 * bend * d;
        v.scale.x = 1 - (0.869 - d * d * 0.41) * crush.p;
      });
    } }, 0.263);
    s.tl.to(palm.root.rotation, { z: -0.69, x: -0.823, duration: 0.235, ease: 'power3.out' }, 0.583);
    s.drop(spine.carrier, 0.601, 0.043);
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
    const x = s.fit(-0.997, -0.812);
    const at = s.p(x, 0.431, 0.161);
    const palm = miniature(s, s.p(x, -0.404, 0.063));
    const glove = makeHand(s, palm.pivot, '#F5F1ED', '#D9D5E1');
    glove.root.rotation.set(-0.583, 0.536, 0.626, 'ZYX');
    glove.root.scale.setScalar(s.fit(1.69, 1.366));
    palm.rod('#1C1622', [0, -0.399, 0], [0, -0.203, 0], 0.073, 0.068, glove.root);
    palm.rod('#D22923', [0, -0.399, 0.061], [0, -0.224, 0.055], 0.026, 0.029, glove.root);
    for (let i = 0; i < 3; i++)
      palm.ring(i === 1 ? '#D0CED0' : '#F6F5EE', [0, -0.153 - i * 0.037, 0], 0.114, 0.031, glove.root).rotation.x = Math.PI / 2;
    const ring = palm.ring('*#FFB637', [0, -0.268, 0], 0.134, 0.032, glove.root);
    ring.rotation.x = Math.PI / 2;
    const flick = { p: 0 };
    glove.pose(0.759, 0.035, 0.8);
    palm.show(0, 0.93, 0.116);
    s.tl.to(flick, { p: 1, duration: 0.137, ease: 'power2.inOut', onUpdate: () => {
      glove.pose(0.759 - flick.p * 0.581, 0.035 + 0.114 * flick.p, 0.8 - flick.p * 0.5);
    } }, 0.046);
    s.tl.to(glove.root.rotation, { z: 0.164, x: -0.119, duration: 0.112, ease: 'power2.in' }, 0.069);
    s.tl.to(glove.root.rotation, { z: 0.593, x: -0.697, duration: 0.157 }, 0.674);
    s.tl.to(ring.position, { y: -0.337, duration: 0.198, repeat: 1, yoyo: true }, 0.124);
    // Flat crown, alternating kite facets and a point, each face lit separately.
    const gem = miniature(s, at);
    const verts: number[] = [];
    const vertex = (i: number, h: number, r: number) => [r * Math.sin(i * TAU / 8), h, r * Math.cos(i * TAU / 8)];
    for (let i = 0; i < 8; i++) {
      const a = vertex(i, 0, 0.241), b = vertex(i + 1, 0, 0.241);
      const c = vertex(i + 0.5, 0.113, 0.149), d = vertex(i + 1.5, 0.113, 0.149);
      verts.push(...a, ...b, ...c, ...c, ...b, ...d, ...c, ...d, 0, 0.113, 0, ...b, ...a, 0, -0.286, 0);
      gem.rod(i % 2 ? '#0A6342' : '#8BFFD5', [a[0]!, 0, a[2]!], [0, -0.286, 0], 0.006, 0.002);
    }
    const cut = new THREE.BufferGeometry();
    cut.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    cut.computeVertexNormals();
    gem.part(cut, solidMat(s, '#29FF95', { metal: 0.47, rough: 0.109, emissive: '#04693B' }), [0, 0, 0]);
    gem.ring('+#7EFFB8', [0, 0, 0], 0.233, 0.005).rotation.x = Math.PI / 2;
    const from = s.p(x, -0.259, 0.247);
    gem.carrier.position.copy(from);
    gem.pivot.rotation.x = 0.32;
    popIn(s, gem.pivot, 0.078, 0.128);
    s.tl.to(gem.carrier.position, { x: at.x, y: at.y, z: at.z, duration: 0.19, ease: 'power2.out' }, 0.078);
    // Freeze the rotation during Chaos Control. The launch resumes on the
    // exact facet on which it stopped, then dives back into the closing glove.
    const turn = s.ctx.sm.rig.calm ? 0.72 : TAU;
    s.tl.to(gem.pivot.rotation, { y: turn * 0.937, duration: 0.201, ease: 'power1.out' }, 0.078);
    s.tl.to(gem.pivot.rotation, { y: turn * 1.72, duration: 0.237, ease: 'power2.in' }, 0.625);
    s.tl.to(gem.carrier.position, { x: from.x, y: from.y, z: from.z, duration: 0.197, ease: 'power2.in' }, 0.649);
    s.tl.to(flick, { p: 0, duration: 0.133, ease: 'power2.in', onUpdate: () => {
      glove.pose(0.943 - flick.p * 0.765, 0.035 + 0.114 * flick.p, 0.91 - flick.p * 0.61);
    } }, 0.721);
    s.at(0.25, () => glint(s, at, { color: '#CFFFE0', size: 0.36 }));
    lamp(s, 0.05, at, '#2EE07A', 3.931, 0.652);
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
    const makeSpear = () => glowMat(s, '#FFE14A', { intensity: 3 }).material;
    [1.298, 2.241, 3.118, 4.208].forEach((a, i) => {
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      const sp = prop(s, s.fx.track(spearGeo), makeSpear());
      faceCam(s, sp, Math.atan2(-dx, dy));
      const to = s.p(x + dx * 1.464, 0.431 + dy * 1.18, 0.29);
      const t = 0.42 + i * 0.04;
      popIn(s, sp, 0.32 + i * 0.02, 0.1, s.fit(1.174, 0.934));
      fly(s, sp, { from: s.p(x + dx * 0.221, 0.431 + dy * 0.263, 0.29), to, t, dur: 0.14, ease: 'power2.in', trail: { color: '#FFD23A', width: 0.05, length: 10 }, onArrive: () => sparks(s, to, { color: ['#FFE14A', '#FFFFFF'], count: 8 }) });
      s.at(0.32 + i * 0.02, () => {
        sp.visible = true;
      });
      s.drop(sp, t + 0.15, 0.05);
    });
    // Chaos Control: the emerald blinks out
    s.at(0.86, () => {
      glint(s, from, { color: '#CFFFE0', size: 0.5 });
      sparks(s, from, { color: ['#7CFFB0', '#FFFFFF'], count: 12 });
    });
    s.drop(gem.carrier, 0.814, 0.06);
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
    const acc = group(s, s.p(s.fit(1.09, 0.879), 0.28, 0.173));
    faceCam(s, acc);
    const m = parts(s, acc);
    m.rod('*#25273C', [0, 0, -0.113], [0, 0, -0.034], 0.211, 0.253);
    m.ring('*#C3D0D9', [0, 0, -0.027], 0.239, 0.021);
    m.ring('#242442', [0, 0, -0.013], 0.189, 0.034);
    const turbine = new THREE.Group();
    acc.add(turbine);
    for (let j = 0; j < 3; j++) {
      const axle = new THREE.Group();
      axle.rotation.z = j * TAU / 3;
      turbine.add(axle);
      const vane = new THREE.Group();
      axle.add(vane);
      vane.position.set(0, 0.199, -0.021);
      m.cut('#F8F9F5', [0, 0.027, 0.019], [[-0.108, -0.02], [-0.148, 0.028], [-0.1, 0.098], [0.09, 0.086], [0.141, 0.03], [0.105, -0.028]], 0.04, vane);
      m.box('*#2D394A', [0, 0.051, 0.047], [0.163, 0.032, 0.01], vane);
      m.rod('+#FF8F27', [-0.052, 0.051, 0.058], [0.056, 0.051, 0.058], 0.011, 0.011, vane);
      m.rod('*#718196', [0, 0.024, -0.033], [0, -0.064, -0.04], 0.043, 0.032, vane);
      s.tl.to(vane.position, { y: 0.268, duration: 0.108, ease: 'back.out(1.3)' }, 0.358 + j * 0.032);
      s.tl.to(vane.rotation, { z: -0.33, duration: 0.12, ease: 'sine.inOut' }, 0.355 + j * 0.032);
      s.tl.to(vane.position, { y: 0.199, duration: 0.124, ease: 'power2.in' }, 0.631 - j * 0.025);
      s.tl.to(vane.rotation, { z: 0, duration: 0.148, ease: 'power2.in' }, 0.607 - j * 0.025);
    }
    for (let j = 0; j < 12; j++) {
      const a = j * TAU / 12;
      const x = Math.cos(a), y = Math.sin(a);
      m.rod(j % 3 ? '#B2CFEB' : '+#FFAA41', [x * 0.167, y * 0.167, 0.009], [x * 0.193, y * 0.193, 0.009], 0.008);
    }
    m.ball('*#727996', [0, 0, 0.01], [0.033, 0.033, 0.024]);
    m.rod('+#FF901A', [0, 0, 0.012], [0.087, -0.046, 0.012], 0.011);
    const calm = s.ctx.sm.rig.calm;
    s.tl.to(turbine.rotation, { z: calm ? 0.23 : -TAU / 3, duration: 0.357, ease: 'power2.inOut' }, 0.384);
    s.tl.fromTo(acc.rotation, { y: acc.rotation.y - 0.81 }, { y: acc.rotation.y + 0.163, duration: 0.375, ease: 'sine.out', immediateRender: false }, 0.309);
    part(acc, new THREE.TorusGeometry(0.15, 0.018, 8, 40), glowMat(s, '#5FD0FF', { intensity: 2.6 }).material);
    part(acc, new THREE.CircleGeometry(0.12, 32), glowMat(s, '#BFEFFF', { intensity: 1.4, opacity: 0.45 }).material);
    const handGeo = new THREE.BoxGeometry(0.014, 0.1, 0.004);
    handGeo.translate(0, 0.05, 0);
    const hand = part(acc, handGeo, glowMat(s, '#FFFFFF', { intensity: 3 }).material, 0, 0, 0.004);
    popIn(s, acc, 0.274, 0.156, s.fit(1.34, 1.01));
    s.tl.to(hand.rotation, { z: calm ? 0.579 : TAU * 3, duration: 0.42, ease: 'power2.inOut' }, 0.34);
    s.at(0.76, () => {
      glint(s, acc.position, { color: '#BFEFFF', size: 0.4 });
      s.fx.light(acc.position, { color: '#5FD0FF', intensity: 4.93, duration: 0.3, distance: 3 });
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
    // The eagle lifts the spindle in its talons, then releases it on the
    // downstroke. The shoulder feathers and the long primaries overlap.
    const A = s.p(s.fit(0.881, 0.758), 0.746, 0.016);
    const eagle = miniature(s, A);
    eagle.pivot.rotation.set(0.198, -0.378, 0.193);
    eagle.ball('*#B0864E', [0, 0.317, 0], [0.135, 0.163, 0.119]);
    eagle.ball('#F6EAD1', [-0.061, 0.456, 0.073], [0.117, 0.092, 0.098]);
    eagle.rod('*#E2AB36', [-0.114, 0.437, 0.098], [-0.24, 0.424, 0.14], 0.056, 0.024);
    eagle.rod('*#FFE19C', [-0.233, 0.429, 0.14], [-0.229, 0.369, 0.152], 0.025, 0.001);
    for (const sign of [-1, 1]) {
      eagle.ball('#171118', [-0.126, 0.471, 0.092 + sign * 0.067], [0.023, 0.019, 0.021]);
      const wing = new THREE.Group();
      wing.position.set(sign * 0.083, 0.349, 0);
      eagle.pivot.add(wing);
      wing.scale.x = sign;
      eagle.rod('*#BF8C52', [0, 0, 0], [0.309, 0.151, 0], 0.096, 0.062, wing);
      const hand = new THREE.Group();
      hand.position.set(0.273, 0.132, 0);
      wing.add(hand);
      for (let i = 0; i < 7; i++) {
        const f = i / 6;
        eagle.rod(i % 2 ? '*#D7A456' : '*#86582E', [0, 0.031 - f * 0.133, 0], [0.418 - 0.41 * f, 0.233 - 0.595 * f, 0.017 * i], 0.062, 0.003, hand);
        eagle.ball('*#E7B85D', [0.267 - 0.037 * i, 0.019 - f * 0.071, 0.041], [0.044, 0.151 - f * 0.023, 0.043], wing).rotation.z = 0.236;
      }
      const foot = new THREE.Group();
      foot.position.set(sign * 0.067, 0.209, 0.018);
      eagle.pivot.add(foot);
      eagle.rod('*#E6B358', [0, 0, 0], [-sign * 0.022, -0.18, 0], 0.024, 0.019, foot);
      for (let i = 0; i < 3; i++)
        eagle.rod('*#FFE094', [0, -0.136, 0.015], [0.021 * i - sign * 0.042, -0.212, 0.074], 0.016, 0.002, foot);
      s.tl.to(foot.rotation, { z: sign * 0.764, duration: 0.096, ease: 'power2.out' }, 0.373);
      s.tl.fromTo(wing.rotation, { z: -sign * 0.804 }, { z: sign * 0.497, duration: 0.251, ease: 'sine.inOut' }, 0.02);
      s.tl.to(wing.rotation, { z: -sign * 1.073, duration: 0.179, ease: 'sine.inOut' }, 0.279);
      s.tl.to(wing.rotation, { z: sign * 0.312, duration: 0.207, ease: 'sine.inOut' }, 0.458);
      s.tl.fromTo(hand.rotation, { z: -0.66 }, { z: 0.206, duration: 0.21, ease: 'sine.out' }, 0.101);
      s.tl.to(hand.rotation, { z: -0.72, duration: 0.208, ease: 'sine.inOut' }, 0.328);
    }
    const soar = s.p(-0.783, 1.266, -0.809);
    s.tl.to(eagle.carrier.position, { x: soar.x, y: soar.y, z: soar.z, duration: 0.413, ease: 'power2.inOut' }, 0.383);
    popIn(s, eagle.pivot, 0.018, 0.188, s.fit(1.156, 0.996));
    s.drop(eagle.carrier, 0.718, 0.224);
    // the keraunos forms in the clouds: a solid gold spindle, only a soft halo behind its zig-zag prongs
    const jav = group(s);
    const gold = solidMat(s, '#E8C35A', { metal: 0.9, rough: 0.28, emissive: '#7A5410', emissiveIntensity: 0.6 });
    const halo = glowMat(s, '#FFE6A0', { intensity: 1.3, opacity: 0.8 }).material;
    part(jav, new THREE.OctahedronGeometry(0.06), gold).scale.set(1, 7.5, 1);
    const prong = boltShape(0.42, 1.8, 0.02);
    part(jav, prong, gold, 0, 0.24, 0);
    const rear = part(jav, prong, gold, 0, -0.181, 0);
    rear.scale.set(0.79, 0.601, 0.93);
    rear.rotation.z = Math.PI;
    const h1 = part(jav, prong, halo, 0, 0.24, -0.012);
    h1.scale.set(1.18, 1.08, 0.5);
    const h2 = part(jav, prong, halo, 0, -0.24, -0.012);
    h2.rotation.z = Math.PI;
    h2.position.y = -0.181;
    h2.scale.set(0.845, 0.631, 0.5);
    part(jav, new THREE.TorusGeometry(0.05, 0.012, 6, 20), gold).rotation.x = Math.PI / 2;
    const JS = s.fit(1.426, 1.228);
    const bolt = parts(s, jav);
    for (const sign of [-1, 1]) {
      bolt.rod('*#B97832', [0, 0.083 * sign, 0], [0, 0.159 * sign, 0], 0.074, 0.052);
      bolt.ring('*#FFEA93', [0, 0.135 * sign, 0], 0.065, 0.013).rotation.x = Math.PI / 2;
      for (const direction of [-1, 1]) {
        bolt.rod('+#FFC64D', [0, 0.167 * sign, 0], [direction * 0.143, 0.256 * sign, 0], 0.021, 0.013);
        bolt.rod('+#F0FCFF', [direction * 0.143, 0.256 * sign, 0], [direction * 0.108, 0.377 * sign, 0], 0.013, 0.003);
      }
    }
    const tip = onDisc(s, s.fit(0.88, 0.757), 0.05, 0);
    const dir = tip.clone().sub(A).normalize();
    const C = tip.clone().addScaledVector(dir, -0.45 * JS);
    aimY(jav, dir, s.toCam);
    jav.scale.setScalar(0.001);
    s.tl.to(jav.scale, { x: JS, y: JS, z: JS, duration: 0.14, ease: 'back.out(2)' }, 0.22);
    // ...and is hurled into the stone
    const TH = 0.38;
    const TI = TH + 0.169;
    fly(s, jav, { from: A, to: C, t: TH, dur: TI - TH, ease: 'power3.in', trail: { color: '#BFE6FF', width: 0.122, length: 12 } });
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
      s.fx.shockwave(tip, { color: '#BFE6FF', radius: 1.2, duration: 0.45, facing: 'y', intensity: 2.6, thickness: 0.08 });
      sparks(s, tip, { color: ['#DDF2FF', '#FFFFFF'], count: 22, speed: [2.5, 5], cone: 1.2 });
      smoke(s, tip, { count: 5, size: [0.15, 0.3] });
      s.fx.crack(tip, { color: '#7FC8FF', radius: 0.45, duration: 0.9, intensity: 2 });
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
    const H = 1.683;
    const glyphs = canvasTex(s, drawGlyphs, 96, 7);
    const crown = s.p(0, 1.212, -0.035);
    const seal = miniature(s, crown);
    // Inlaid bolt in the same blue and gold as the winged disk.
    seal.rod('*#25232B', [0, 0, -0.061], [0, 0, 0.027], 0.316);
    seal.ring('*#EAC568', [0, 0, 0.031], 0.314, 0.027);
    seal.ring('#287392', [0, 0, 0.046], 0.277, 0.019);
    const signet = seal.cut('*#ECBA43', [0, 0, 0.064], [[0.003, 0.297], [-0.132, -0.013], [-0.031, -0.004], [-0.131, -0.336], [0.163, 0.076], [0.046, 0.048], [0.176, 0.297]], 0.057);
    const halo = seal.part(signet.geometry, '+#FFE27B', [0, 0, 0.091]);
    popIn(s, halo, 0.444, 0.133, 0.784);
    seal.show(0.237, 0.934);
    s.tl.fromTo(seal.pivot.rotation, { y: -2.251 }, { y: 0.149, duration: 0.241, ease: 'power2.out' }, 0.216);
    for (const side of [-1, 1]) {
      const base = onDisc(s, side * s.fit(0.938, 0.811), 0.069, 0);
      const sunk = base.y - H - 0.274;
      const ob = group(s, base.clone().setY(sunk));
      ob.rotation.y = Math.atan2(s.toCam.x, s.toCam.z) - side * 0.219;
      const mast = parts(s, ob);
      const h = H / 7;
      const cap = new THREE.ConeGeometry(0.19, 0.221, 4);
      cap.rotateY(Math.PI / 4);
      mast.part(cap, '*#F2C14E', [0, H + 0.111, 0]);
      mast.box('*#2F2F34', [0, 0.058, 0], [0.562, 0.116, 0.562]);
      mast.box('*#D6A557', [0, 0.128, 0], [0.497, 0.039, 0.497]);
      for (let i = 0; i < 7; i++) {
        const joint = new THREE.Group();
        joint.position.y = h * (i + 0.5);
        ob.add(joint);
        const width = 0.414 - i * 0.024;
        mast.box(i % 2 ? '*#22222B' : '*#322A29', [0, 0, 0], [width, h * 0.941, width], joint);
        mast.box('*#CA9946', [0, h * 0.465, 0], [width, 0.018, width], joint);
        const symbol = new THREE.PlaneGeometry(0.211, 0.21);
        const uv = symbol.getAttribute('uv');
        for (let k = 0; k < uv.count; k++) uv.setY(k, (i + uv.getY(k)) / 7);
        const glow = spriteMat(s, glyphs, { color: '#FFD36A', opacity: 0 });
        mast.part(symbol, glow, [0, 0, width * 0.502], joint).renderOrder = 31;
        const t = 0.142 + i * 0.024;
        s.tl.fromTo(joint.rotation, { y: side * 1.513 }, { y: 0, duration: 0.135, ease: 'power3.out' }, t - 0.067);
        s.tl.to(glow, { opacity: 1, duration: 0.094 }, t + 0.041);
        s.tl.to(joint.rotation, { y: -side * 1.573, duration: 0.157, ease: 'power2.in' }, 0.778 + i * 0.014);
      }
      s.tl.to(ob.position, { y: base.y, duration: 0.3, ease: 'power2.out' }, 0.04 + (side > 0 ? 0.05 : 0));
      s.at(0.05, () => smoke(s, base, { count: 5, color: ['#C9A86A', '#8A7048'], size: [0.12, 0.24] }));
      // gold lightning climbs each obelisk, then both tips arc up to crown the slab
      const top = base.clone().setY(base.y + H + 0.221);
      zap(s, 0.3, base.clone().setY(base.y + 0.1).addScaledVector(s.toCam, 0.08), top, { color: '#FFD84A', width: 0.007, jitter: 0.08, segments: 10, branches: 0, duration: 0.12, intensity: 5 });
      zap(s, 0.38, top, crown, { color: '#FFD84A', width: 0.022, jitter: 0.16, segments: 10, branches: 1, duration: 0.2, intensity: 5.5 });
      s.tl.to(ob.position, { y: sunk, duration: 0.22, ease: 'power2.in' }, 0.84);
      s.drop(ob, 1.07, 0.04);
    }
    s.at(0.42, () => {
      glint(s, crown, { color: '#FFE7A0', size: 0.55 });
      sparks(s, crown, { color: ['#FFD84A', '#FFFFFF'], count: 14, speed: [1.5, 3.5] });
      s.fx.light(crown, { color: '#FFD84A', intensity: 9, duration: 0.39, distance: 4 });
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
        g.addColorStop(0, '#312847');
        g.addColorStop(0.115, '#17131F');
        g.addColorStop(0.373, '#0B0B18');
        g.addColorStop(0.807, 'rgba(25,18,42,0.83)');
        g.addColorStop(1, 'rgba(5,6,16,0)');
        c.save();
        c.scale(w, h);
        c.beginPath();
        c.moveTo(0.5, 0.008);
        c.bezierCurveTo(0.682, 0.007, 0.633, 0.126, 0.711, 0.249);
        c.bezierCurveTo(0.912, 0.289, 0.921, 0.493, 0.991, 1);
        c.lineTo(0.009, 1);
        c.bezierCurveTo(0.079, 0.493, 0.088, 0.289, 0.289, 0.249);
        c.bezierCurveTo(0.367, 0.126, 0.318, 0.007, 0.5, 0.008);
        c.restore();
        c.fillStyle = g;
        c.fill();
        c.save();
        c.clip();
        c.scale(w, h);
        // Folds of the cowl turn into the red lining at the clasp.
        for (const sign of [-1, 1]) {
          c.save();
          if (sign < 0) { c.translate(1, 0); c.scale(-1, 1); }
          for (let i = 0; i < 9; i++) {
            const x = 0.553 + i * 0.024;
            c.beginPath();
            c.moveTo(x, 0.213 + i * 0.008);
            c.quadraticCurveTo(x + 0.072, 0.318, 0.566 + 0.057 * i, 0.841);
            c.quadraticCurveTo(x + 0.036, 0.361, x, 0.213 + i * 0.008);
            c.fillStyle = i % 2 ? '#211D33' : '#100B1F';
            c.fill();
          }
          c.beginPath();
          c.moveTo(0.5, 0.042);
          c.bezierCurveTo(0.673, 0.117, 0.536, 0.174, 0.786, 0.341);
          c.quadraticCurveTo(0.568, 0.286, 0.5, 0.469);
          c.fillStyle = '#090913';
          c.fill();
          c.beginPath();
          c.moveTo(0.5, 0.077);
          c.bezierCurveTo(0.666, 0.091, 0.551, 0.26, 0.706, 0.291);
          c.quadraticCurveTo(0.547, 0.269, 0.5, 0.371);
          c.fillStyle = '#641C32';
          c.fill();
          c.beginPath();
          c.moveTo(0.5, 0.047);
          c.quadraticCurveTo(0.649, 0.101, 0.749, 0.306);
          c.bezierCurveTo(0.631, 0.187, 0.618, 0.084, 0.5, 0.061);
          c.fillStyle = '#504361';
          c.fill();
          c.restore();
        }
        c.beginPath();
        c.moveTo(0.5, 0.067);
        c.quadraticCurveTo(0.573, 0.075, 0.624, 0.21);
        c.lineTo(0.559, 0.243);
        c.lineTo(0.52, 0.293);
        c.lineTo(0.48, 0.293);
        c.lineTo(0.441, 0.243);
        c.lineTo(0.376, 0.21);
        c.quadraticCurveTo(0.427, 0.075, 0.5, 0.067);
        c.fillStyle = '#06050D';
        c.fill();
        c.fillStyle = '#342334';
        c.beginPath();
        c.moveTo(0.415, 0.177);
        c.lineTo(0.493, 0.211);
        c.lineTo(0.531, 0.168);
        c.lineTo(0.597, 0.171);
        c.lineTo(0.534, 0.211);
        c.lineTo(0.559, 0.248);
        c.lineTo(0.501, 0.237);
        c.lineTo(0.458, 0.252);
        c.closePath();
        c.fill();
        c.restore();
        glow(c, '#FFB000', 14, () => {
          for (const side of [-1, 1]) {
            poly(
              c,
              [
                [w * (0.5 + side * 0.018), h * 0.165],
                [w * (0.5 + side * 0.073), h * 0.148],
                [w * (0.5 + side * 0.054), h * 0.173],
              ],
              { fill: '#FFD84A' },
            );
          }
        });
      },
      w: 2.84,
      aspect: 1.15,
      px: 512,
      at: s.p(0, 0.163, -0.571),
      blend: 'alpha',
      opacity: 0,
    });
    s.tl.to(hood.mat, { opacity: 0.94, duration: 0.2, ease: 'power1.out' }, 0);
    s.tl.fromTo(hood.obj.scale, { x: 0.782, y: 0.826 }, { x: 1.019, y: 1, duration: 0.523, ease: 'power2.out' }, 0);
    s.drop(hood.obj, 0.86, 0.22);
    // The index and middle fingers cast the first twin arcs. Current then
    // skips across the knuckles and the other fingers touch the live bevel.
    for (const sign of [-1, 1]) {
      const delayed = sign > 0 ? 0.032 : 0;
      const arm = miniature(s, s.p(sign * s.fit(1.326, 1.012), -0.317, -0.119));
      const palm = makeHand(s, arm.pivot, '#B89F96', '#B4A1AA');
      const pose = palm.root;
      pose.scale.setScalar(s.fit(1.523, 1.276));
      pose.scale.x *= sign;
      pose.rotation.set(0.261, -sign * 0.527, sign * 0.632, 'ZYX');
      arm.rod('#1B1728', [0, -0.441, 0], [0, -0.147, 0], 0.144, 0.173, pose);
      arm.rod('#560E26', [0, -0.164, 0], [0, -0.133, 0], 0.161, 0.164, pose);
      for (let i = 0; i < 7; i++) {
        const a = i * TAU / 7;
        arm.rod('#2E253A', [Math.cos(a) * 0.112, -0.438, Math.sin(a) * 0.112], [Math.cos(a) * 0.158, -0.148, Math.sin(a) * 0.158], 0.038, 0.017, pose);
      }
      const lift = s.p(sign * s.fit(1.158, 0.967), 0.284, 0.064);
      const release = s.p(sign * s.fit(0.931, 0.828), 0.131, 0.161);
      const fingers = { t: 0 };
      arm.show(0.014 + delayed, 0.912 + delayed, 0.133);
      s.tl.to(arm.carrier.position, { x: lift.x, y: lift.y, z: lift.z, duration: 0.199, ease: 'power2.out' }, delayed);
      s.tl.to(arm.carrier.position, { x: release.x, y: release.y, z: release.z, duration: 0.388, ease: 'sine.inOut' }, 0.214 + delayed);
      s.tl.to(pose.rotation, { z: 0.913 * sign, y: -0.084 * sign, duration: 0.391, ease: 'sine.inOut' }, 0.231);
      palm.pose(0.534, 0.019, 0.208);
      s.tl.to(fingers, { t: 1, duration: 0.779, ease: 'none', onUpdate: () => {
        const wave = 0.079 * Math.sin(17 * fingers.t);
        const t = Math.min(1, fingers.t * 4.81);
        const curl = 0.549 - t * 0.44;
        palm.pose([curl + wave, curl - wave, curl + 0.11, curl + 0.16 - wave], 0.12 + 0.121 * t, 0.216 + wave);
      } }, 0.047 + delayed);
      for (let i = 0; i < 8; i++) {
        const digit = palm.fingers[[1, 0, 3, 2, 1, 2, 0, 1][i]!]!;
        const toY = [0.71, 0.284, -0.531, -0.123, 0.495, 0.11, -0.282, -0.69][i]!;
        s.at(0.149 + i * 0.067 + delayed, () => {
          const p = digit.end.getWorldPosition(new THREE.Vector3());
          const edge = s.onSlab(sign * 0.499, toY, 0.042);
          s.fx.bolt(p, edge, { color: i % 2 ? '#A589FF' : '#80C7FF', width: 0.016, jitter: 0.192, segments: 11, branches: 1, duration: 0.147, intensity: 3.75 });
          const next = palm.fingers[(i + 2) % 4]!;
          if (next !== digit)
            s.fx.bolt(next.end.getWorldPosition(new THREE.Vector3()), p, { color: '#A786FF', width: 0.007, jitter: 0.173, segments: 5, branches: 0, duration: 0.093, intensity: 2.754 });
          sparks(s, edge, { color: ['#CFC2FF', '#FFFFFF'], count: 4, speed: [1, 2.5] });
          if (i % 3 === 0) {
            s.fx.light(p, { color: '#9C88FF', intensity: 4, duration: 0.187, distance: 2.119 });
            glint(s, p, { color: '#CFC2FF', size: 0.186 });
          }
        });
      }
      const retreat = s.p(sign * s.fit(1.186, 0.901), -0.312, -0.269);
      s.tl.to(arm.carrier.position, { x: retreat.x, y: retreat.y, z: retreat.z, duration: 0.27, ease: 'power1.in' }, 0.723 + delayed);
      s.tl.to(fingers, { t: 1.782, duration: 0.157, ease: 'power2.out', onUpdate: () => {
        palm.pose(0.141 + (fingers.t - 1) * 0.752, 0.074, 0.561);
      } }, 0.827 + delayed);
      s.tl.to(pose.rotation, { z: 0.334 * sign, x: -0.317, duration: 0.184, ease: 'back.out(1.7)' }, 0.729 + delayed);
    }
    word(s, 'UNLIMITED POWER!', { t: 0.443, where: 'below', w: 1.6, fill: '#F1ECFF', stroke: '#2A0E52', italic: true, skew: -0.12, hold: 0.4, halo: '#9C88FF' });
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
    const meet = s.p(0, 1.121, 0.116);
    const D = 0.22;
    const sticks: THREE.Group[] = [];
    const mobile = s.fx.camera.aspect < 0.76;
    for (const side of [-1, 1]) {
      const st = group(s);
      const m = parts(s, st);
      m.rod('*#69788A', [0, -0.44, 0], [0, 0.44, 0], 0.042);
      m.rod('#1B2233', [0, -0.273, 0], [0, 0.045, 0], 0.049);
      for (let i = 0; i < 5; i++)
        m.ring('#3B5875', [0, -0.246 + i * 0.058, 0], 0.05, 0.006).rotation.x = 1.741;
      for (const sign of [-1, 1]) {
        m.rod('*#222637', [0, sign * 0.371, 0], [0, sign * 0.482, 0], 0.06);
        m.rod('+#299BFF', [0, sign * 0.408, 0], [0, sign * 0.437, 0], 0.063);
        m.ball('+#A7D8FF', [0, sign * 0.488, 0], [0.042, 0.021, 0.042]);
      }
      for (const z of [-0.042, 0.042]) m.box('+#1697FA', [0, 0.216, z], [0.018, 0.271, 0.007]);
      faceCam(s, st, side * 0.857);
      const revolutions = s.ctx.sm.rig.calm ? 0 : -side * TAU;
      const hit = s.p(0, 1.121, 0.116 + side * 0.055);
      fly(s, st, { from: s.p(side * 1.692, 0.21, 0.214), to: hit, dur: D, arc: 0.192, ease: 'power1.out',
        spin: [0, 0, revolutions / D], trail: { color: '#3FA0FF', width: 0.059, length: 10 } });
      // Hold the X, then break it into the two tips of the wings.
      const turn = st.rotation.z + revolutions;
      s.tl.to(st.rotation, { z: turn + side * 0.129, duration: 0.062, repeat: 1, yoyo: true, ease: 'power1.out' }, D);
      const end = s.p(side * (mobile ? 0.863 : 1.083), 0.067, 0.183);
      s.tl.to(st.position, { x: end.x, duration: 0.203, ease: 'sine.out' }, 0.485);
      s.tl.to(st.position, { y: end.y, z: end.z, duration: 0.204, ease: 'power1.in' }, 0.485);
      s.tl.to(st.rotation, { z: turn - side * 1.204, duration: 0.21, ease: 'sine.inOut' }, 0.476);
      sticks.push(st);
      s.drop(st, 0.747, 0.165);
    }
    s.at(D, () => {
      sparks(s, meet, { color: ['#7FC0FF', '#FFFFFF'], count: 16, speed: [2, 4] });
      glint(s, meet, { color: '#CFE6FF', size: 0.42 });
      s.fx.shockwave(meet, { color: '#7FC0FF', radius: 0.32, duration: 0.2, facing: 'camera', intensity: 2.5, thickness: 0.12 });
      s.fx.light(meet, { color: '#3FA0FF', intensity: 5.12, duration: 0.451, distance: 3 });
    });
    const end = (st: THREE.Object3D, y: number) => new THREE.Vector3(0, y, 0).applyQuaternion(st.quaternion).add(st.position);
    for (let k = 0; k < 3; k++) {
      s.at(D + 0.06 + k * 0.1, () => {
        const [a, b] = sticks;
        if (!a || !b) return;
        s.fx.bolt(end(a, 0.488), end(b, 0.488), { color: '#7FC0FF', width: 0.006, jitter: 0.3, segments: 7, branches: 0, duration: 0.08, intensity: 5 });
        s.fx.bolt(end(a, -0.488), end(b, -0.488), { color: '#7FC0FF', width: 0.006, jitter: 0.3, segments: 7, branches: 0, duration: 0.08, intensity: 5 });
      });
    }
    sfx(s, 0, 'card_whoosh', 0.3, 1.4);
    sfx(s, D, 'clash_hit', 0.35, 1.6);
  },

  // Reverse-Flash — a yellow blur laps the slab backwards trailing red lightning, stops, his red-eyed face vibrates; a newspaper from the future drifts by.
  'reverse-flash': (s) => {
    const c0 = s.p(0, 0, 0.15);
    const dash = miniature(s, s.p(1.1, 0, 0.15));
    const runner = dash.carrier;
    const yellow = '#FFBE17', scarlet = '#AF142B';
    dash.rod(yellow, [-0.059, 0, 0], [0.075, 0.074, 0], 0.048, 0.075);
    dash.ball(yellow, [0.124, 0.087, 0], [0.068, 0.057, 0.057]);
    dash.box('+#FD170F', [0.159, 0.099, 0.043], [0.046, 0.011, 0.019]);
    dash.rod(scarlet, [-0.036, 0.014, 0], [-0.019, 0.021, 0], 0.06, 0.06);
    dash.ball(scarlet, [0.111, 0.101, 0.051], [0.021, 0.021, 0.012]);
    dash.rod(scarlet, [0.114, 0.101, 0.051], [0.042, 0.148, 0.051], 0.018, 0.004);
    const limbs = [-1, 1].map(d => {
      const hip = new THREE.Group(), shoulder = new THREE.Group(), knee = new THREE.Group();
      dash.pivot.add(hip, shoulder); hip.add(knee);
      hip.position.set(-0.049, 0, d * 0.033);
      knee.position.set(0, -0.128, 0);
      shoulder.position.set(0.048, 0.061, 0.071 * d);
      dash.rod(yellow, [0, 0, 0], [0, -0.128, 0], 0.039, 0.026, hip);
      dash.rod(scarlet, [0, 0, 0], [0, -0.127, 0], 0.027, 0.018, knee);
      dash.ball(scarlet, [0.025, -0.139, 0], [0.048, 0.024, 0.025], knee);
      dash.rod(yellow, [0, 0, 0], [0, -0.081, 0], 0.029, 0.022, shoulder);
      dash.rod(scarlet, [0, -0.081, 0], [0.087, -0.065, 0], 0.025, 0.019, shoulder);
      return { hip, knee, shoulder, d };
    });
    const D = 0.42;
    const SP = s.ctx.sm.rig.calm ? -14.96 : -30;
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
          dash.pivot.rotation.z = head - Math.PI / 2;
          for (const { hip, knee, shoulder, d } of limbs) {
            const swing = Math.sin(19.2 * lap.u) * d;
            hip.rotation.z = -0.286 + swing * 0.979;
            knee.rotation.z = -0.798 + Math.cos(19.2 * lap.u) * d * 0.732;
            shoulder.rotation.z = -0.32 - swing * 0.941;
          }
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
    // The lightning ear pieces oscillate with the cowl. Work in phase
    // with the timeline so a paused or replayed frame keeps the same eyes.
    const mask = miniature(s, s.p(0, 1.139, -0.257));
    mask.ball('*#F7BC0A', [0, 0.024, 0], [0.316, 0.351, 0.274]);
    mask.cut('#260E0D', [0, -0.122, 0.211], [[-0.228, 0.084], [0, 0.052], [0.228, 0.084], [0.149, -0.132], [0, -0.201], [-0.149, -0.132]], 0.071);
    for (const d of [-1, 1]) {
      mask.ball('*#B91F27', [d * 0.302, 0, 0], [0.034, 0.102, 0.093]);
      mask.rod('*#B91923', [d * 0.312, -0.012, 0], [d * 0.444, 0.083, -0.012], 0.033, 0.027);
      mask.rod('*#FB3645', [d * 0.395, 0.067, -0.01], [d * 0.489, 0.197, -0.044], 0.027, 0.003);
      mask.rod('#863E10', [d * 0.039, 0.054, 0.263], [d * 0.194, 0.119, 0.221], 0.029, 0.022);
    }
    mask.cut('#F8CE8F', [0, -0.151, 0.256], [[-0.123, 0.047], [0.044, 0.014], [0.116, 0.05], [0.088, -0.029], [-0.063, -0.034]], 0.009);
    for (let i = -2; i <= 2; i++) mask.box('#61150C', [i * 0.031, -0.157, 0.265], [0.004, 0.033, 0.009]);
    const phase = { t: 0 };
    mask.show(0.393, 0.879, 0.109);
    s.tl.to(phase, { t: 1, duration: 0.517, ease: 'none', onUpdate: () => {
      const dx = (s.ctx.sm.rig.calm ? 0.002 : 0.036) * Math.sin(phase.t * 72.3);
      mask.pivot.position.x = dx;
      for (let i = 0; i < copies.length; i++) {
        const f = i ? i === 1 ? -2.213 : 2.814 : 1;
        copies[i]!.position.copy(fAt).addScaledVector(s.right, f * dx).addScaledVector(s.up, dx * 0.369);
      }
    } }, 0.406);
    // The centre fold is a hinge, ink continues over the crease.
    const paper = miniature(s, s.p(-s.fit(1.11, 0.849), 0.735, 0.16));
    const sheet = new THREE.Group();
    paper.pivot.add(sheet);
    const W = s.fit(0.807, 0.62), H = W * 1.233;
    for (const d of [-1, 1]) {
      const leaf = new THREE.Group();
      sheet.add(leaf);
      paper.box('#DED5BF', [0, d * H / 4, 0], [W, H / 2, 0.017], leaf);
      paper.print((c, w, h) => {
        if (d < 0) c.translate(0, -h);
        h *= 2;
        c.fillStyle = '#F3ECD8';
        c.fillRect(0, 0, w, h);
        text(c, 'CENTRAL CITY CITIZEN', { x: w / 2, y: h * 0.072, size: w * 0.085, font: 'serif', fill: '#191C26', maxWidth: w * 0.94 });
        c.fillStyle = '#1A1A1A';
        c.fillRect(w * 0.046, h * 0.127, w * 0.908, h * 0.009);
        text(c, 'FLASH MISSING', { x: w / 2, y: h * 0.229, size: w * 0.143, fill: '#231F1A', maxWidth: w * 0.925 });
        text(c, 'VANISHES IN CRISIS', { x: w / 2, y: h * 0.336, size: w * 0.083, fill: '#AF2521', maxWidth: w * 0.902 });
        text(c, 'APRIL 25, 2024', { x: w / 2, y: h * 0.432, size: w * 0.056, font: 'mono', fill: '#444444' });
        c.fillStyle = '#917F6A';
        for (let col = 0; col < 3; col++) for (let r = 0; r < 11; r++) {
          c.fillRect(w * (0.054 + col * 0.302), h * (0.528 + r * 0.038), w * (r % 5 === 4 ? 0.15 : 0.268), h * 0.014);
        }
        c.fillStyle = '#412E29'; c.fillRect(w * 0.053, h * 0.532, w * 0.571, h * 0.27);
        c.strokeStyle = '#FCDC61'; c.lineWidth = 9;
        c.beginPath(); c.moveTo(w * 0.416, h * 0.564); c.lineTo(w * 0.274, h * 0.665);
        c.lineTo(w * 0.398, h * 0.665); c.lineTo(w * 0.222, h * 0.774); c.stroke();
      }, [0, d * H / 4, 0.012], W, H / 2, leaf);
      s.tl.fromTo(leaf.rotation, { x: d * 1.357 }, { x: d * 0.123, duration: 0.192, ease: 'back.out(1.386)' }, 0.446);
      s.tl.to(leaf.rotation, { x: -d * 1.261, duration: 0.168, ease: 'power1.in' }, 0.846);
    }
    paper.show(0.398, 0.913, 0.173);
    s.tl.to(sheet.position, { y: -1.207, duration: 0.633, ease: 'sine.in' }, 0.419);
    s.tl.fromTo(sheet.rotation, { z: 0.748, y: -0.688 }, { z: -0.183, y: 0.153, duration: 0.327, ease: 'power2.out' }, 0.431);
    s.tl.to(sheet.rotation, { z: -0.606, y: -0.382, duration: 0.252, ease: 'power1.in' }, 0.772);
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
    s.tl.to(bolt.scale, { x: 0.114, y: 0.053, z: 0.107, duration: 0.183, ease: 'power1.in' }, 0.211);
    s.drop(bolt, 0.257, 0.145);
    // The hem carries the same chevron as each raised gold clasp. Its
    // opening follows the flash, then the current runs along the braid.
    const wrap = miniature(s, s.p(0, 0.756, -0.666));
    const clasps: THREE.Mesh[] = [];
    for (const d of [-1, 1]) {
      const pin = new THREE.Group();
      pin.position.x = s.fit(0.731, 0.606) * d;
      wrap.pivot.add(pin);
      const veil = drape(s.ctx, s.tl, 15, 103, s.fit(1.181, 0.827), 1.751, (c, w, h) => {
        c.fillStyle = '#F9EEDF'; c.fillRect(0, 0, w, h);
        if (d < 0) { c.translate(w, 0); c.scale(-1, 1); }
        c.fillStyle = '#BC7915'; c.fillRect(w * 0.904, 0, w * 0.069, h);
        c.fillStyle = '#F9C746'; c.fillRect(w * 0.92, 0, w * 0.037, h);
        c.strokeStyle = '#E1A434'; c.lineWidth = 6;
        c.beginPath(); c.moveTo(w * 0.881, 0); c.lineTo(w * 0.881, h * 0.969);
        c.lineTo(0, h * 0.969); c.stroke();
        c.fillStyle = '#B38423';
        for (let k = 0; k < 7; k++) {
          c.save(); c.translate(w * 0.716, h * (0.117 + 0.117 * k));
          c.beginPath();
          for (const [x, y] of BOLT) c.lineTo(x * 219, -y * h * 0.092);
          c.closePath(); c.fill(); c.restore();
        }
      }, d * 0.495, 0.455);
      veil.position.set(-0.177 * d, 0, -0.134);
      pin.add(veil);
      wrap.ball('*#DA2A21', [0, -0.023, 0], [0.217, 0.229, 0.102], pin);
      wrap.ring('*#FFBD28', [0, -0.026, 0.088], 0.205, 0.028, pin);
      wrap.part(boltShape(0.339, 2.524), '*#FBE160', [0, -0.027, 0.132], pin);
      const spark = wrap.part(boltShape(0.333, 2.277), '+#FFEFA8', [0, -0.027, 0.16], pin);
      popIn(s, spark, d < 0 ? 0.369 : 0.496, 0.113);
      const cord = new THREE.CubicBezierCurve3(new THREE.Vector3(0, 0, 0.076), new THREE.Vector3(d * 0.397, -0.128, 0.08),
        new THREE.Vector3(d * 0.298, -0.739, 0.121), new THREE.Vector3(-d * 0.087, -0.538, 0.146));
      for (let i = 0; i < 13; i++) {
        const p = cord.getPointAt(i / 12);
        const link = wrap.ring('*#ECA82F', [p.x, p.y, p.z], 0.044, 0.012, pin);
        link.rotation.y = i % 2 ? 1.224 : 0.193;
      }
      s.tl.fromTo(pin.rotation, { z: -d * 1.333 }, { z: d * 0.195, duration: 0.279, ease: 'back.out(1.131)' }, 0.167);
      s.tl.to(pin.rotation, { z: -d * 0.147, duration: 0.331, ease: 'power2.inOut' }, 0.491);
      clasps.push(spark);
    }
    wrap.show(0.144, 0.869, 0.186);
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
    const LW = 0.313;
    const letters: THREE.Group[] = [];
    const lineAt: THREE.Vector3[] = [];
    for (let i = 0; i < 6; i++) {
      const geo = new THREE.PlaneGeometry(LW, LW * 1.2);
      const uv = geo.attributes.uv as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / 6);
      // well in front of the bolt (whose upper half leans toward the camera): the letters must never dip into its face
      const g = group(s, s.p((i - 2.5) * 0.298, 1.111, 0.37));
      s.billboard(g);
      part(g, geo, mat).renderOrder = 32;
      popIn(s, g, 0.2 + i * 0.035, 0.14);
      letters.push(g);
      const pin = clasps[i < 3 ? 0 : 1]!;
      s.at(0.316 + i * 0.039, () => {
        s.fx.bolt(pin.getWorldPosition(new THREE.Vector3()), g.position, { color: '#FFD64D', width: 0.011, jitter: 0.132, segments: 7, duration: 0.094, branches: 1, intensity: 3.1 });
      });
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
            ringP.copy(s.center).addScaledVector(s.right, Math.cos(a) * s.fit(1.183, 0.957)).addScaledVector(s.up, Math.sin(a) * 1.12).addScaledVector(s.toCam, 0.4);
            letters[i]!.position.lerpVectors(lineAt[i]!, ringP, e);
          }
        },
      },
      0.547,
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
    ham.add(inner);
    const scale = s.fit(1.953, 1.627);
    inner.scale.setScalar(scale);
    const yaw = Math.atan2(s.toCam.x, s.toCam.z) - 0.219;
    ham.rotation.y = yaw;
    const metal = parts(s, inner);
    const headMat = '*#8194AC';
    metal.box(headMat, [0, 0.092, 0], [0.319, 0.184, 0.181]);
    for (const d of [-1, 1]) {
      const facet = new THREE.Group();
      inner.add(facet);
      facet.scale.x = d;
      metal.cut('*#C6D8E9', [0.159, 0.1, 0], [[-0.034, -0.1], [0.016, -0.1], [0.038, -0.068],
        [0.038, 0.068], [0.016, 0.1], [-0.034, 0.1]], 0.19, facet);
      metal.box('*#475775', [0.114, 0.092, 0], [0.018, 0.189, 0.193], facet);
      for (let j = 0; j < 5; j++) {
        const y = 0.026 + 0.035 * j;
        metal.rod('*#B17C32', [0.135, y, 0.104], [0.161, y + 0.016, 0.104], 0.006, 0.004, facet);
        metal.rod('*#B17C32', [0.161, y + 0.016, 0.104], [0.135, y + 0.033, 0.104], 0.004, 0.006, facet);
      }
    }
    const rune = glowMat(s, '#61C4FF', { intensity: 0.58 });
    for (let j = 0; j < 3; j++) {
      const a = j * TAU / 3;
      const petal = metal.part(new THREE.TorusGeometry(0.041, 0.0046, 6, 24), rune.material,
        [0.026 * Math.sin(a), 0.094 + 0.026 * Math.cos(a), 0.097]);
      petal.scale.set(0.672, 1.119, 1);
      petal.rotation.z = -a;
    }
    metal.rod('*#596A83', [0, 0.16, 0], [0, 0.222, 0], 0.091, 0.045);
    metal.rod('#693724', [0, 0.201, 0], [0, 0.568, 0], 0.034, 0.035);
    for (let j = 0; j < 7; j++) {
      const band = metal.ring('*#C3CEDB', [0, 0.236 + j * 0.049, 0], 0.035, 0.0068);
      band.rotation.x = 1.709;
    }
    metal.rod('*#9CBBCA', [0, 0.547, 0], [0, 0.584, 0], 0.041, 0.052);
    const strap = new THREE.Group();
    strap.position.y = 0.573;
    inner.add(strap);
    const loop = new THREE.CatmullRomCurve3([[0, 0], [-0.062, 0.137], [-0.031, 0.188], [0.044, 0.172], [0.037, 0.071], [0, 0]].map(
      ([x, y]) => new THREE.Vector3(x, y, 0)));
    metal.part(new THREE.TubeGeometry(loop, 27, 0.01, 7), '#65311E', [0, 0, 0], strap);
    strap.rotation.z = -0.817;
    s.tl.to(strap.rotation, { z: 2.441, duration: 0.243, ease: 'elastic.out(1,0.54)' }, 0.279);
    s.tl.to(strap.rotation, { z: 1.12, duration: 0.151, ease: 'power2.in' }, 0.593);
    s.tl.to(strap.rotation, { z: -0.116, duration: 0.229, ease: 'back.out(1.613)' }, 0.757);
    s.tl.to(rune.intensity, { value: 3.32, duration: 0.073, repeat: 1, yoyo: true }, 0.398);
    const base = onDisc(s, s.fit(0.843, 0.747), 0.247, 0);
    const land = base.clone().setY(base.y + 0.25);
    const D = 0.28;
    fly(s, ham, { from: s.p(1.9, 1.35, 0.3), to: land, dur: D, arc: 0.12, ease: 'power2.in', spin: [0, 0, (s.ctx.sm.rig.calm ? 0 : 2 * TAU) / D], trail: { color: '#9FD8FF', width: 0.07, length: 12 } });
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
    const top = base.clone().setY(base.y + scale * 0.584);
    s.at(D + 0.12, () => {
      s.fx.bolt(s.p(1.36, 2.7, -0.18), top, { color: '#CFEFFF', width: 0.016, jitter: 0.1, segments: 12, branches: 2, duration: 0.22, intensity: 4.1 });
      glint(s, top, { color: '#DDF2FF', size: 0.45 });
      s.fx.light(top, { color: '#9FD8FF', intensity: 8, duration: 0.36, distance: 4 });
      s.fx.flash('#E6F4FF', 0.12, 0.18);
    });
    const head = base.clone().setY(base.y + scale * 0.092);
    const grounds: readonly Pt[] = [
      [0.5, 0.45],
      [0.88, 0.0],
      [0.52, -0.05],
    ];
    grounds.forEach(([x, z], i) => {
      zap(s, D + 0.18 + i * 0.06, head, onDisc(s, x, z, 0.02), { color: '#9FD8FF', width: 0.006, jitter: 0.3, segments: 6, branches: 0, duration: 0.1, intensity: 5 });
    });
    // At the catch the grip is horizontal across the palm in local
    // coordinates. Derive the hammer centre from this point, not the wrist.
    const R = 0.626, hold = s.p(s.fit(0.971, 0.797), 0.263, 0.026);
    const glove = miniature(s, hold);
    glove.carrier.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    const palm = makeHand(s, glove.pivot, '#E49A6B', '#FAC798');
    palm.root.rotation.z = Math.PI / 2;
    palm.root.scale.setScalar(1.188);
    palm.root.position.z = -0.107;
    glove.rod('#B98060', [0.133, 0, -0.112], [0.285, -0.037, -0.183], 0.116, 0.145);
    glove.rod('*#282A48', [0.242, -0.027, -0.175], [0.614, -0.168, -0.367], 0.165, 0.177);
    for (let i = 0; i < 3; i++)
      glove.rod('*#C59D4B', [0.251 + i * 0.106, -0.03 - i * 0.04, -0.181 - i * 0.055],
        [0.285 + i * 0.106, -0.043 - i * 0.04, -0.198 - i * 0.055], 0.171 + i * 0.004, 0.172 + i * 0.005);
    glove.show(0.486, 0.949);
    const clench = { n: 0 };
    const close = () => palm.pose(clench.n * 0.874, 0.124 * (1 - clench.n), clench.n * 0.968);
    close();
    s.tl.to(clench, { n: 1, ease: 'power2.out', duration: 0.079, onUpdate: close }, 0.819);
    const end = hold.clone().setY(hold.y + 0.393 * scale - 0.24);
    s.tl.to(ham.position, { x: end.x, y: end.y, z: end.z, duration: 0.199, ease: 'power2.inOut' }, R);
    s.tl.to(ham.rotation, { z: '+=3.14159265359', duration: 0.199, ease: 'power2.inOut' }, R);
    trailFor(s, ham, R, R + 0.2, { color: '#9FD8FF', width: 0.078, length: 11 });
    s.at(0.825, () => {
      glint(s, hold, { size: 0.348, color: '#D5F6FF' });
      const cap = inner.localToWorld(new THREE.Vector3(0, 0.089, 0));
      for (const d of [-1, 1]) s.fx.bolt(cap, s.p(d * 0.927, 1.793, -0.511),
        { color: '#ADDCFF', width: 0.014, jitter: 0.178, segments: 12, duration: 0.18, branches: 1 });
    });
    s.tl.to([glove.carrier.position, ham.position], { y: '+=0.069', duration: 0.061, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.826);
    s.drop(ham, 0.949, 0.2);
    sfx(s, D, 'vfx_impact', 0.45, 0.8);
    sfx(s, D + 0.12, 'mythic_thunder', 0.32, 1.1);
  },
};

export default SET;
