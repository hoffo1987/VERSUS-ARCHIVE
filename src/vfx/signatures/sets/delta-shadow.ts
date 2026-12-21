import * as THREE from 'three/webgpu';
import { miniature, parts, propSound } from './miniature';
import { drape } from '../../entrances/epic/cloth';
import { hand as makeHand } from './hand';
import { rope } from './delta-slash';
import { toVec3, type Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  type SpriteHandle,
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
  orbit,
  poly,
  popIn,
  prop,
  radial,
  shards,
  smoke,
  solidMat,
  sparks,
  sprite,
  spriteMat,
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "delta-shadow" (see ../kit.ts for the contract).
 *
 * The shadow entrance ("Fuori dal Buio") pulls the slab up out of an ink pool; at `sig` (0.63 s) the shadows
 * flinch, a rim of light runs round the slab and it is fully revealed, with two glints at 0.68 s. These
 * flourishes come out of that receding dark: what the character drags out of the shadows with them.
 */

/* ── shared helpers ──────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
type Pt = readonly [number, number];

/** Horizontal unit vector from the slab toward the camera. */
function fwd(s: Sig): THREE.Vector3 {
  return new THREE.Vector3(s.toCam.x, 0, s.toCam.z).normalize();
}

/** Point on the pedestal disc: x along the camera's right, z horizontally toward the camera, lifted by `lift`. */
function floorPt(s: Sig, x: number, z = 0, lift = 0.015, out = new THREE.Vector3()): THREE.Vector3 {
  return out.copy(s.disc).addScaledVector(s.right, x).addScaledVector(fwd(s), z).setY(s.disc.y + lift);
}

/** Camera-aligned group at `at`: its children use screen-plane coordinates (x right, y up, z toward camera). */
function rig(s: Sig, at: Vec3In = s.center): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  toVec3(at, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** World-space group on the floor, yawed so its local +z faces the camera. */
function floorGroup(s: Sig, x: number, z: number): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  floorPt(s, x, z, 0, g.position);
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  return g;
}

/** Current world position of a local point on a (moving) object. */
function worldOf(obj: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Vector3 {
  obj.updateWorldMatrix(true, false);
  return obj.localToWorld(new THREE.Vector3(x, y, z));
}

/** `count` planes sharing one canvas texture (own material each, so they fade independently). */
function planes(
  s: Sig,
  tex: THREE.Texture,
  count: number,
  w: number,
  o: { aspect?: number; blend?: 'add' | 'alpha'; color?: THREE.ColorRepresentation; opacity?: number; billboard?: boolean; parent?: THREE.Object3D; renderOrder?: number } = {},
): SpriteHandle[] {
  const out: SpriteHandle[] = [];
  for (let i = 0; i < count; i++) {
    const mat = spriteMat(s, tex, { blend: o.blend, color: o.color, opacity: o.opacity ?? 1 });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, w * (o.aspect ?? 1)), mat);
    mesh.renderOrder = o.renderOrder ?? 30;
    mesh.frustumCulled = false;
    const obj = s.fx.add(new THREE.Group(), o.parent);
    obj.add(mesh);
    if (!o.parent && o.billboard !== false) s.billboard(obj);
    out.push({ obj, mesh, mat });
  }
  return out;
}

/** Repaint a canvas texture in place (discrete beats only, never per frame). */
function redraw(tex: THREE.CanvasTexture, draw: Draw): void {
  const cv = tex.image as HTMLCanvasElement;
  const c = cv.getContext('2d')!;
  c.clearRect(0, 0, cv.width, cv.height);
  draw(c, cv.width, cv.height);
  tex.needsUpdate = true;
}

/** Tween an object (already visible) to `to` in its parent's space, with an optional ribbon trail. */
function moveTo(
  s: Sig,
  obj: THREE.Object3D,
  to: Vec3In,
  t: number,
  dur: number,
  o: { ease?: string; trail?: THREE.ColorRepresentation; width?: number; onArrive?: () => void } = {},
): void {
  const b = toVec3(to);
  let stop: ((fade?: number) => void) | null = null;
  const col = o.trail;
  if (col !== undefined) s.at(t, () => (stop = s.fx.trail(obj, { color: col, width: o.width ?? 0.05, length: 10, intensity: 1.7 })));
  s.tl.to(obj.position, { x: b.x, y: b.y, z: b.z, duration: dur, ease: o.ease ?? 'power2.in' }, t);
  s.at(t + dur, () => {
    stop?.(0.15);
    o.onArrive?.();
  });
}

/** Tube along `curve` tapering toward its end (`end` = tip radius fraction). Grows with setDrawRange. */
function taperedTube(curve: THREE.Curve<THREE.Vector3>, segs: number, r: number, rad: number, end = 0.18): THREE.TubeGeometry {
  const g = new THREE.TubeGeometry(curve, segs, r, rad, false);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const P = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve.getPointAt(u, P);
    const k = 1 - (1 - end) * Math.pow(u, 1.4);
    for (let j = 0; j <= rad; j++) {
      const idx = i * (rad + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(P).multiplyScalar(k).add(P);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  return g;
}

/** A tendril that grows along `pts` (world) at t0 and withdraws at t1, removed after. */
function tendril(s: Sig, pts: THREE.Vector3[], mat: THREE.Material, o: { r?: number; t0?: number; grow?: number; t1?: number; back?: number; end?: number } = {}): THREE.Mesh {
  const SEG = 40;
  const RAD = 7;
  const geo = taperedTube(new THREE.CatmullRomCurve3(pts), SEG, o.r ?? 0.04, RAD, o.end ?? 0.12);
  const m = prop(s, geo, mat);
  m.visible = false;
  const st = { u: 0 };
  const set = () => {
    const n = Math.floor(st.u * SEG);
    m.visible = n > 0;
    geo.setDrawRange(0, n * RAD * 6);
  };
  const t0 = o.t0 ?? 0;
  const t1 = o.t1 ?? 0.7;
  s.tl.to(st, { u: 1, duration: o.grow ?? 0.2, ease: 'power3.out', onUpdate: set }, t0);
  s.tl.to(st, { u: 0, duration: o.back ?? 0.2, ease: 'power2.in', onUpdate: set }, t1);
  s.drop(m, t1 + (o.back ?? 0.2) + 0.02, 0.02);
  return m;
}


function ell(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, rot = 0): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, TAU);
  c.fillStyle = fill;
  c.fill();
}

/** Unit outline (0..1 box) → canvas px. */
function px(pts: readonly Pt[], w: number, h: number): [number, number][] {
  return pts.map(([x, y]) => [x * w, y * h]);
}

/* ── canvas art ─────────────────────────────────────────────────────────── */


const drawRyuk: Draw = (c, w, h) => {
  // Ink washes into the night at the edge. The pupils track the incoming apple, down and right.
  c.save();
  c.scale(w / 256, h / 256);
  const shade = c.createRadialGradient(127, 147, 32, 127, 136, 121);
  shade.addColorStop(0, '#0B0811');
  shade.addColorStop(0.7, '#14101EEA');
  shade.addColorStop(1, '#16142200');
  c.fillStyle = shade;
  c.fillRect(0, 0, 256, 256);
  const fill = (d: string, ink: string) => {
    c.fillStyle = ink;
    c.fill(new Path2D(d));
  };
  fill('M42 138 Q48 183 87 209 L116 233 L142 233 L155 218 Q181 211 218 123 Q176 151 130 153 Q86 154 42 138Z', '#475264');
  for (const s of [-1, 1]) {
    c.save();
    c.translate(128, 0);
    c.scale(s, 1);
    fill('M1 43 L16 4 L21 43 L42 15 L39 46 L75 21 L62 61 L107 40 L80 75 L122 73 L86 103 L72 91 L14 85Z', '#0F0B16');
    fill('M1 51 Q28 66 40 56 L72 50 L64 65 L79 76 Q64 91 40 85 Q22 86 13 111 L0 139Z', '#4E5A71');
    fill('M17 128 Q30 151 67 126 L102 103 L87 141 Q53 143 41 162 L14 154Z', '#68778C');
    fill('M7 139 L17 108 L23 139 L8 133Z', '#161221');
    fill('M10 89 Q36 62 91 89 Q72 84 63 94 L86 93 Q63 105 53 130 Q28 142 14 114Z', '#0A0711');
    glow(c, '#D62232', 12, () => ell(c, 42, 105, 23, 24, '#A21322'));
    ell(c, 42, 105, 20, 21, '#FA912F');
    ell(c, 42, 105, 16, 17, '#FADB64');
    ell(c, 42 + s * 4, 110, 4.8, 5.2, '#130817');
    ell(c, 39 + s * 4, 107, 1.8, 1.8, '#FFF3D1');
    c.restore();
  }
  fill('M40 134 Q128 183 216 134 Q128 264 40 134Z', '#2D0B17');
  c.restore();
};

/** Phantom Troupe spider: twelve legs and the number on its back. */
const spiderTattoo =
  (ink: string, num: string): Draw =>
  (c, w, h) => {
    const cx = w / 2;
    const cy = h * 0.5;
    glow(c, ink, 14, () => {
      c.strokeStyle = ink;
      c.lineWidth = w * 0.022;
      for (const sx of [-1, 1]) {
        for (let i = 0; i < 6; i++) {
          const a = -0.95 + i * 0.36;
          const kx = cx + sx * w * (0.2 + 0.03 * Math.cos(a));
          const ky = cy + Math.sin(a) * h * 0.2 - h * 0.04;
          const fx = cx + sx * w * (0.44 - 0.03 * Math.abs(i - 2.5));
          const fy = cy + Math.sin(a) * h * 0.38 + h * 0.06;
          c.beginPath();
          c.moveTo(cx + sx * w * 0.05, cy - h * 0.02 + (i - 2.5) * h * 0.025);
          c.lineTo(kx, ky);
          c.lineTo(fx, fy);
          c.stroke();
        }
      }
      ell(c, cx, cy - h * 0.09, w * 0.08, h * 0.08, ink);
      ell(c, cx, cy + h * 0.12, w * 0.13, h * 0.17, ink);
    });
    text(c, num, { x: cx, y: cy + h * 0.13, size: h * 0.2, font: 'mono', weight: 700, fill: '#16141C' });
  };

/** Onigumo's burn: a ragged spider scar. */
const drawSpiderScar: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h * 0.5;
  const ink = '#B23A2C';
  glow(c, '#FF3A20', 18, () => {
    c.strokeStyle = ink;
    c.lineWidth = w * 0.03;
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const a = -0.7 + i * 0.45;
        c.beginPath();
        c.moveTo(cx + sx * w * 0.06, cy + (i - 1.5) * h * 0.04);
        c.quadraticCurveTo(cx + sx * w * 0.26, cy + Math.sin(a) * h * 0.32 - h * 0.12, cx + sx * w * 0.42, cy + Math.sin(a) * h * 0.4 + h * 0.05);
        c.stroke();
      }
    }
    ell(c, cx, cy - h * 0.08, w * 0.07, h * 0.08, ink);
    ell(c, cx, cy + h * 0.12, w * 0.11, h * 0.15, ink);
  });
  c.fillStyle = 'rgba(40,6,4,0.5)';
  for (let i = 0; i < 26; i++) {
    c.beginPath();
    c.arc(cx + (Math.sin(i * 7.1) * 0.5) * w * 0.3, cy + Math.cos(i * 3.7) * h * 0.18, w * 0.008, 0, TAU);
    c.fill();
  }
};

const drawWasp: Draw = (c, w, h) => {
  ell(c, w * 0.3, h * 0.38, w * 0.2, h * 0.16, 'rgba(230,226,240,0.55)', -0.4);
  ell(c, w * 0.45, h * 0.34, w * 0.18, h * 0.13, 'rgba(230,226,240,0.45)', -0.7);
  ell(c, w * 0.32, h * 0.6, w * 0.26, h * 0.12, '#2A1A08');
  for (let i = 0; i < 3; i++) ell(c, w * (0.2 + i * 0.09), h * 0.6, w * 0.025, h * 0.11, '#D9A52A');
  ell(c, w * 0.66, h * 0.58, w * 0.12, h * 0.1, '#3A2410');
  ell(c, w * 0.82, h * 0.56, w * 0.08, h * 0.08, '#2A1A08');
  ell(c, w * 0.86, h * 0.53, w * 0.03, h * 0.03, '#C8102E');
  c.strokeStyle = '#2A1A08';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(w * 0.07, h * 0.6);
  c.lineTo(w * 0.0, h * 0.66);
  c.stroke();
};

/** Pinned to the wrist. Flex each distal joint a little later than the knuckle. */
function reach(s: Sig) {
  const hand = miniature(s, s.p(-1.11, -1.32, -0.46));
  const skin = '#A9AEC8', ivory = '#D8DBEA';
  hand.rod(skin, [-0.13, -0.86, -0.05], [0, -0.08, 0], 0.18, 0.14);
  for (let j = 0; j < 5; j++) {
    const y = -0.721 + j * 0.108;
    hand.ring(j === 4 ? '*#4A425B' : '#746C8D', [0.16 * (y + 0.08), y, 0.059 * (y + 0.08)], 0.178 - j * 0.006, 0.015).rotation.x = 1.556;
  }
  hand.ball(skin, [0, 0.04, 0], [0.26, 0.35, 0.15]);
  hand.ball(ivory, [0.08, 0.02, 0.1], [0.16, 0.21, 0.08]);
  for (let i = 0; i < 5; i++) {
    const thumb = i === 4;
    const base = new THREE.Group();
    base.position.set(thumb ? 0.18 : (i - 1.5) * 0.119, thumb ? -0.04 : 0.23 + Math.sin(i) * 0.058, thumb ? 0.11 : 0);
    hand.pivot.add(base);
    base.rotation.set(thumb ? 0.45 : 0.2, 0, thumb ? -1.09 : (1.5 - i) * 0.23);
    const len = [0.22, 0.29, 0.32, 0.27, 0.22][i]!;
    hand.rod(ivory, [0, 0, 0], [0, len, 0], 0.074, 0.055, base);
    const finger = new THREE.Group();
    finger.position.y = len;
    base.add(finger);
    hand.ball(skin, [0, 0, 0], [0.059, 0.071, 0.068], finger);
    hand.rod(ivory, [0, 0, 0], [0, len * 0.84, 0], 0.058, 0.035, finger);
    hand.rod('*#382E5D', [0, len * 0.72, 0], [0, len + 0.081, 0.041], 0.055, 0.037, finger);
    hand.rod('*#211B38', [0, len + 0.08, 0.041], [0, len + 0.152, 0.166], 0.038, 0, finger);
    hand.rod('+#9873DF', [-0.029, len + 0.077, 0.043], [-0.006, len + 0.145, 0.164], 0.007, 0.001, finger);
    hand.rod('#5E577C', [0.049, 0.006, 0.056], [0.043, len * 0.782, 0.034], 0.012, 0.002, finger);
    finger.rotation.x = 0.34;
    const when = 0.38 + i * 0.037;
    s.tl.to(base.rotation, { z: thumb ? -0.16 : (1.4 - i) * 0.1, x: thumb ? 0.97 : 0.76,
      duration: 0.2, ease: 'power2.inOut' }, when);
    s.tl.to(finger.rotation, { x: 1.85, duration: 0.19, ease: 'power2.inOut' }, when + 0.056);
  }
  const target = s.p(s.fit(-0.915, -0.789), 0.24, -0.55);
  hand.pivot.rotation.set(0.1, 0.09, 0.37);
  s.tl.to(hand.carrier.position, { x: target.x, y: target.y, z: target.z, duration: 0.33, ease: 'power3.out' }, 0.18);
  s.tl.to(hand.pivot.rotation, { x: -0.18, y: 0.41, z: -0.23, duration: 0.38, ease: 'power2.out' }, 0.18);
  s.tl.to(hand.pivot.rotation, { y: 0.86, z: -0.51, duration: 0.25, ease: 'sine.inOut' }, 0.59);
  s.tl.to(hand.carrier.position, { y: target.y - 0.69, duration: 0.27, ease: 'power2.in' }, 0.78);
  hand.show(0.16, 0.86, 0.18);
}

/** Kenjaku's forehead seam: `open` lifts the skull's lid away from the stitches. */
const drawSeam: Draw = (c, w, h) => {
  const y = h * 0.5;
  c.strokeStyle = '#2A1416';
  c.lineWidth = h * 0.08;
  c.beginPath();
  c.moveTo(w * 0.05, y);
  c.quadraticCurveTo(w * 0.5, y - h * 0.18, w * 0.95, y);
  c.stroke();
};

function peekOut(s: Sig) {
  const brain = miniature(s, s.p(0, 0.94, -0.07));
  for (const k of [-1, 1]) {
    brain.ball('#AE5968', [k * 0.15, 0.02, 0], [0.19, 0.21, 0.17]);
    for (let j = 0; j < 5; j++) {
      const t = j * 0.66 - 1.36;
      const lobe = brain.ball(j % 2 ? '#BC7076' : '#DF9696', [k * (0.15 + 0.098 * Math.sin(t)), 0.038, 0.13 * Math.cos(t)], [0.079, 0.207 - 0.052 * Math.abs(t), 0.076]);
      lobe.rotation.set(0.13 * k, -0.4 * k, k * Math.sin(2 * t) * 0.47);
      brain.ball('#E39DA0', [k * (0.17 + 0.115 * Math.sin(t)), 0.09 * Math.cos(4 * t), 0.19 * Math.cos(t)], [0.071, 0.062, 0.047]);
    }
  }
  brain.ball('#2D0E1E', [0, -0.083, 0.21], [0.145, 0.053, 0.028]);
  for (let j = -4; j <= 4; j++)
    brain.rod('#F2E0CC', [j * 0.029, -0.113 + 0.002 * j * j, 0.233], [j * 0.029, -0.062 + 0.001 * j * j, 0.24], 0.012, 0.009);
  const target = s.p(0, 1.26, -0.03);
  s.tl.to(brain.carrier.position, { x: target.x, y: target.y, z: target.z, duration: 0.18, ease: 'back.out(1.7)' }, 0.16);
  brain.pivot.rotation.set(0.46, -0.31, -0.13);
  s.tl.to(brain.pivot.rotation, { x: -0.19, y: 0.33, z: 0.11, duration: 0.25, ease: 'sine.inOut' }, 0.18);
  s.tl.to(brain.pivot.rotation, { z: -0.1, duration: 0.12, yoyo: true, repeat: 1 }, 0.42);
  s.tl.to(brain.pivot.position, { y: -0.35, duration: 0.163, ease: 'power1.in' }, 0.546);
  brain.show(0.183, 0.56, 0.16);
}

const drawSpiral =
  (a: string, b: string): Draw =>
  (c, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    radial(c, cx, cy, w * 0.48, [[0, 'rgba(0,0,0,0.9)'], [0.6, 'rgba(20,10,20,0.6)'], [1, 'rgba(0,0,0,0)']]);
    for (let arm = 0; arm < 3; arm++) {
      glow(c, b, 12, () => {
        c.strokeStyle = arm ? a : b;
        c.lineWidth = w * (0.03 - arm * 0.006);
        c.beginPath();
        for (let i = 0; i <= 80; i++) {
          const u = i / 80;
          const ang = arm * (TAU / 3) + u * TAU * 1.6;
          const r = w * 0.46 * (1 - u);
          const x = cx + Math.cos(ang) * r;
          const y = cy + Math.sin(ang) * r;
          if (i) c.lineTo(x, y);
          else c.moveTo(x, y);
        }
        c.stroke();
      });
    }
  };

/** Shadow-puppet dog head (Megumi's hand sign), facing right. */
const DOG_HEAD: readonly Pt[] = [
  [0.08, 0.95], [0.12, 0.55], [0.22, 0.32], [0.3, 0.06], [0.4, 0.26], [0.5, 0.2], [0.6, 0.3], [0.92, 0.42],
  [0.96, 0.5], [0.66, 0.52], [0.9, 0.6], [0.88, 0.66], [0.6, 0.66], [0.48, 0.78], [0.42, 0.95],
];
/** Two different silhouettes out of the same canine skeleton. The stance
 * uses world up so all four feet arrive on the pedestal at the same level. */
function divineDog(s: Sig, side: number, t0: number) {
  const dark = side > 0;
  const root = floorGroup(s, 0, 0);
  root.scale.x = side;
  const body = new THREE.Group();
  root.add(body);
  const dog = parts(s, body);
  const coat = dark ? '#151621' : '#E5ECF5';
  const shadow = dark ? '#292C48' : '#A4AEC3';
  const highlight = dark ? '#777A91' : '#FFFFFF';
  dog.ball(coat, [0, 0, 0], [0.252, 0.102, 0.104]).rotation.z = 0.042;
  dog.ball(shadow, [0.146, -0.02, -0.016], [0.117, 0.132, 0.118]);
  dog.ball(coat, [0.213, 0.093, 0], [0.143, 0.113, 0.103]).rotation.z = 0.818;
  dog.ball(coat, [-0.152, 0.018, 0], [0.127, 0.116, 0.111]);
  dog.rod(highlight, [-0.179, 0.111, 0.038], [0.184, 0.108, 0.049], 0.01, 0.02);
  const skull = new THREE.Group();
  skull.position.set(0.302, 0.179, 0);
  body.add(skull);
  dog.ball(coat, [0, 0.014, 0], [0.108, 0.099, 0.093], skull);
  dog.rod(coat, [0.011, -0.008, 0], [0.169, -0.012, 0], 0.082, 0.041, skull);
  dog.ball('#10111B', [0.173, 0, 0], [0.03, 0.026, 0.033], skull);
  dog.rod(shadow, [0.021, -0.056, 0], [0.142, -0.082, 0], 0.052, 0.017, skull);
  for (const e of [-1, 1]) {
    dog.rod(coat, [-0.033, 0.063, 0.034 * e], [-0.056, 0.203, e * 0.087], 0.065, 0.003, skull);
    dog.rod(highlight, [-0.05, 0.093, 0.068 * e], [-0.055, 0.198, 0.088 * e], 0.011, 0.002, skull);
    dog.ball(dark ? '+#FB414C' : '#28334D', [0.064, 0.037, 0.074 * e], [0.029, 0.013, 0.01], skull).rotation.z = -0.29;
    dog.rod(shadow, [0.185, 0.097, 0.055 * e], [0.049, 0.152, 0.086 * e], 0.074, 0.003);
  }
  dog.rod('#9B1C32', [0.101, 0.076, 0], [0.108, 0.06, 0], 0.02, 0.003, skull);
  const tail = new THREE.Group();
  tail.position.set(-0.233, 0.065, 0);
  body.add(tail);
  const plume = new THREE.CatmullRomCurve3([
    new THREE.Vector3(), new THREE.Vector3(-0.143, 0.012, 0.021),
    new THREE.Vector3(-0.237, 0.106, 0.034), new THREE.Vector3(-0.313, 0.131, 0.056),
  ]);
  dog.part(taperedTube(plume, 14, 0.061, 7, 0.04), coat, [0, 0, 0], tail);
  const legs = [-1, 1].flatMap(e => [-1, 1].map(front => {
    const z = 0.071 * e;
    const c = e === 1 ? coat : shadow;
    const thigh = dog.rod(c, [0, 0, 0], [0, 1, 0], 0.061, 0.035);
    const shin = dog.rod(c, [0, 0, 0], [0, 1, 0], 0.032, 0.022);
    const foot = dog.ball(c, [0, 0, z], [0.052, 0.026, 0.033]);
    const hip = 0.154 * front;
    return (u: number, lift: number) => {
      // Front elbows fold back, hind knees fold forward. The feet extend
      // at different instants and both pairs flex to absorb the landing.
      const sweep = Math.sin(Math.PI * u);
      const dx = front * (0.023 + 0.255 * sweep) + e * (0.017 + 0.039 * sweep);
      const dy = -(lift - 0.03) * (1 - 0.57 * sweep) + 0.024 * front * Math.sin(TAU * u);
      const r = Math.hypot(dx, dy), bend = Math.sqrt(Math.max(0, 0.175 ** 2 - r * r * 0.25)) / r;
      const kx = dx * 0.5 + front * dy * bend, ky = dy * 0.5 - front * dx * bend;
      thigh.position.set(hip + kx / 2, ky / 2, z);
      thigh.scale.y = Math.hypot(kx, ky);
      thigh.rotation.z = Math.atan2(-kx, ky);
      shin.position.set(hip + (dx + kx) / 2, (dy + ky) / 2, z);
      shin.scale.y = Math.hypot(dx - kx, dy - ky);
      shin.rotation.z = Math.atan2(kx - dx, dy - ky);
      foot.position.set(hip + dx + 0.022, dy - 0.004, z);
      foot.rotation.z = 0.384 * front * sweep;
    };
  }));
  const time = { u: 0, bounce: 0 };
  const pose = () => {
    const { u, bounce } = time;
    const lift = 0.296 - 0.115 * (1 - u) ** 4 + 0.017 * u - 0.081 * bounce;
    body.position.set(0.155 + 0.87 * u, lift + 2.301 * u * (1 - u), 0.246 + u * 0.222);
    body.rotation.z = Math.sin(TAU * u) * 0.211;
    skull.rotation.z = -0.151 * Math.sin(TAU * u) - bounce * 0.184;
    tail.rotation.z = Math.sin(u * TAU + 0.68) * 0.693 + 0.294 * bounce;
    for (const leg of legs) leg(u, lift);
  };
  pose();
  popIn(s, body, t0 - 0.049, 0.134, 1, 'power2.out');
  s.tl.to(time, { u: 1, duration: 0.473, ease: 'none', onUpdate: pose }, t0);
  s.tl.to(time, { bounce: 1, duration: 0.071, repeat: 1, yoyo: true, ease: 'sine.inOut', onUpdate: pose }, t0 + 0.473);
  s.at(t0 + 0.473, () => smoke(s, floorPt(s, side * 1.04, 0.455), { count: 4, color: [coat, shadow], spread: 0.12, opacity: [0.28, 0.43] }));
  s.drop(root, t0 + 0.695, 0.141);
}
const silhouette =
  (pts: readonly Pt[], fill: string, rim: string, eye?: string): Draw =>
  (c, w, h) => {
    const p = px(pts, w * 0.92, h * 0.92).map(([x, y]): [number, number] => [x + w * 0.04, y + h * 0.04]);
    glow(c, rim, 14, () => poly(c, p, { fill, stroke: rim, lineWidth: w * 0.012 }));
    if (eye) glow(c, eye, 10, () => ell(c, w * 0.79, h * 0.27, w * 0.022, h * 0.03, eye));
  };

const drawSkyCrack: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  glow(c, '#FFFFFF', 14, () => {
    c.strokeStyle = '#F4F1EA';
    for (let i = 0; i < 9; i++) {
      let a = (i / 9) * TAU + Math.sin(i * 3.1) * 0.25;
      let x = cx;
      let y = cy;
      c.lineWidth = w * 0.016;
      c.beginPath();
      c.moveTo(x, y);
      const steps = 5;
      for (let k = 0; k < steps; k++) {
        const len = w * (0.05 + 0.05 * Math.abs(Math.sin(i * 2.3 + k)));
        a += Math.sin(i * 5.7 + k * 2.1) * 0.5;
        x += Math.cos(a) * len;
        y += Math.sin(a) * len;
        c.lineTo(x, y);
        c.lineWidth = w * 0.016 * (1 - k / steps);
      }
      c.stroke();
    }
    c.beginPath();
    c.arc(cx, cy, w * 0.07, 0, TAU);
    c.lineWidth = w * 0.01;
    c.stroke();
  });
};

/** Small full bat (canvas unit outline, y down), mirrored from its right half. */
const BAT_HALF: readonly Pt[] = [
  [0, 0.34], [0.05, 0.2], [0.08, 0.3], [0.22, 0.2], [0.38, 0.16], [0.5, 0.32], [0.42, 0.34], [0.38, 0.46], [0.3, 0.42],
  [0.24, 0.54], [0.16, 0.48], [0.08, 0.6], [0, 0.7],
];
const BAT: readonly Pt[] = [...BAT_HALF, ...BAT_HALF.slice(1, -1).reverse().map(([x, y]): Pt => [-x, y])];
const drawBat =
  (fill: string, rim: string): Draw =>
  (c, w, h) =>
    glow(c, rim, 8, () => poly(c, BAT.map(([x, y]): [number, number] => [w / 2 + x * w * 0.95, y * h]), { fill, stroke: rim, lineWidth: 2 }));

/** Insect wing (translucent, veined), root at the left. */
const drawInsectWing =
  (tint: string, vein: string): Draw =>
  (c, w, h) => {
    const shape = () => {
      c.beginPath();
      c.moveTo(w * 0.03, h * 0.5);
      c.bezierCurveTo(w * 0.3, h * 0.02, w * 0.85, h * 0.05, w * 0.97, h * 0.4);
      c.bezierCurveTo(w * 0.9, h * 0.8, w * 0.4, h * 0.85, w * 0.03, h * 0.5);
      c.closePath();
    };
    shape();
    c.fillStyle = tint;
    c.fill();
    glow(c, vein, 10, () => {
      c.strokeStyle = vein;
      c.lineWidth = w * 0.012;
      shape();
      c.stroke();
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.moveTo(w * 0.05, h * 0.5);
        c.quadraticCurveTo(w * 0.5, h * (0.25 + i * 0.14), w * (0.9 - i * 0.1), h * (0.3 + i * 0.13));
        c.stroke();
      }
    });
  };


const drawHexCounter: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  glow(c, '#F2D16B', 18, () => {
    for (let i = 0; i < 2; i++) {
      const r = w * (0.46 - i * 0.08);
      const pts: [number, number][] = [];
      for (let k = 0; k < 6; k++) pts.push([cx + Math.cos((k * TAU) / 6) * r, cy + Math.sin((k * TAU) / 6) * r]);
      poly(c, pts, { stroke: i ? '#FFF2C0' : '#F2D16B', lineWidth: w * (0.03 - i * 0.012) });
    }
  });
  radial(c, cx, cy, w * 0.34, [[0, 'rgba(255,240,190,0.5)'], [1, 'rgba(242,209,107,0)']]);
};

/** Umbran clock: Jeanne's moon-and-runes watch face. */
const drawUmbran: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  glow(c, '#FF4060', 16, () => {
    c.strokeStyle = '#E8E8EC';
    c.lineWidth = w * 0.014;
    for (const r of [0.46, 0.38]) {
      c.beginPath();
      c.arc(cx, cy, w * r, 0, TAU);
      c.stroke();
    }
  });
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    text(c, '☽☉✦◇'.charAt(i % 4), { x: cx + Math.cos(a) * w * 0.42, y: cy + Math.sin(a) * w * 0.42, size: w * 0.05, font: 'serif', fill: '#E8E8EC' });
  }
  glow(c, '#C8102E', 18, () => {
    c.fillStyle = '#C8102E';
    c.beginPath();
    c.arc(cx, cy, w * 0.24, 0, TAU);
    c.fill();
  });
  c.fillStyle = '#0E0F12';
  c.beginPath();
  c.arc(cx + w * 0.08, cy - w * 0.03, w * 0.21, 0, TAU);
  c.fill();
  c.strokeStyle = '#E8E8EC';
  c.lineWidth = w * 0.012;
  c.beginPath();
  c.moveTo(cx, cy);
  c.lineTo(cx, cy - w * 0.32);
  c.moveTo(cx, cy);
  c.lineTo(cx + w * 0.2, cy + w * 0.1);
  c.stroke();
};

/** Badeline: floating-haired silhouette (a dark reflection mid-dash), facing right. */
const drawBadeline: Draw = (c, w, h) => {
  glow(c, '#E0294B', 14, () => {
    c.fillStyle = '#8E3BA8';
    c.strokeStyle = '#8E3BA8';
    c.lineCap = 'round';
    c.lineWidth = w * 0.07;
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(w * 0.5, h * 0.24);
      c.bezierCurveTo(w * (0.36 - i * 0.04), h * (0.05 + i * 0.02), w * (0.2 - i * 0.03), h * (0.3 + i * 0.06), w * (0.12 - i * 0.02), h * (0.12 + i * 0.1));
      c.stroke();
    }
    ell(c, w * 0.52, h * 0.26, w * 0.11, h * 0.09, '#8E3BA8');
    poly(c, [[w * 0.44, h * 0.34], [w * 0.62, h * 0.34], [w * 0.66, h * 0.62], [w * 0.4, h * 0.62]], { fill: '#6A2A84' });
    c.lineWidth = w * 0.06;
    c.strokeStyle = '#4A1E5E';
    c.beginPath();
    c.moveTo(w * 0.46, h * 0.62);
    c.lineTo(w * 0.36, h * 0.86);
    c.moveTo(w * 0.6, h * 0.62);
    c.lineTo(w * 0.74, h * 0.82);
    c.stroke();
  });
  ell(c, w * 0.56, h * 0.25, w * 0.018, h * 0.016, '#FF4A6A');
};

/** The Rune of Destined Death: thorned strands braided into a twisted spire. */
const drawDestinedDeath: Draw = (c, w, h) => {
  const cx = w / 2;
  const strand = (ph: number, col: string, lw: number) => {
    c.strokeStyle = col;
    c.lineWidth = lw;
    c.beginPath();
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      const x = cx + Math.sin(u * TAU * 1.6 + ph) * w * 0.2 * (1 - u * 0.6);
      const y = h * (0.95 - u * 0.9);
      if (i) c.lineTo(x, y);
      else c.moveTo(x, y);
    }
    c.stroke();
  };
  glow(c, '#FF2A3A', 22, () => {
    for (let k = 0; k < 3; k++) strand((k * TAU) / 3, '#A3162B', w * 0.05);
  });
  for (let k = 0; k < 3; k++) strand((k * TAU) / 3, '#0A0406', w * 0.025);
  c.strokeStyle = '#E8DCC6';
  c.lineWidth = w * 0.012;
  for (let i = 0; i < 7; i++) {
    const y = h * (0.85 - i * 0.11);
    const x = cx + Math.sin(i * 2.4) * w * 0.12;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + (i % 2 ? 1 : -1) * w * 0.12, y - h * 0.05);
    c.stroke();
  }
};

/** Akechi's tarot: XI — Justice, before the mask comes off. */
const drawJustice: Draw = (c, w, h) => {
  c.fillStyle = '#F2ECE0';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#18161C';
  c.lineWidth = w * 0.04;
  c.strokeRect(w * 0.05, h * 0.04, w * 0.9, h * 0.92);
  text(c, 'XI', { x: w / 2, y: h * 0.13, size: h * 0.08, font: 'serif', weight: 700, fill: '#18161C' });
  c.lineWidth = w * 0.025;
  c.beginPath();
  c.moveTo(w / 2, h * 0.3);
  c.lineTo(w / 2, h * 0.66);
  c.moveTo(w * 0.22, h * 0.38);
  c.lineTo(w * 0.78, h * 0.38);
  c.stroke();
  for (const sx of [-1, 1]) {
    c.beginPath();
    c.moveTo(w / 2 + sx * w * 0.28, h * 0.38);
    c.lineTo(w / 2 + sx * w * 0.2, h * 0.5);
    c.lineTo(w / 2 + sx * w * 0.36, h * 0.5);
    c.closePath();
    c.stroke();
    c.beginPath();
    c.arc(w / 2 + sx * w * 0.28, h * 0.5, w * 0.08, 0, Math.PI);
    c.fillStyle = '#E02B3A';
    c.fill();
  }
  text(c, 'JUSTICE', { x: w / 2, y: h * 0.86, size: h * 0.075, font: 'serif', weight: 700, fill: '#18161C' });
};

/** The Black Mask: Akechi's visor helmet with red eye-slits. */
const drawBlackMask: Draw = (c, w, h) => {
  const cx = w / 2;
  glow(c, '#E02B3A', 18, () => {
    c.fillStyle = '#18161C';
    c.beginPath();
    c.moveTo(cx - w * 0.36, h * 0.3);
    c.quadraticCurveTo(cx, -h * 0.05, cx + w * 0.36, h * 0.3);
    c.lineTo(cx + w * 0.3, h * 0.72);
    c.quadraticCurveTo(cx, h * 0.98, cx - w * 0.3, h * 0.72);
    c.closePath();
    c.fill();
  });
  for (const sx of [-1, 1]) poly(c, [[cx + sx * w * 0.05, h * 0.44], [cx + sx * w * 0.3, h * 0.36], [cx + sx * w * 0.26, h * 0.46], [cx + sx * w * 0.06, h * 0.52]], { fill: '#FF2A3A' });
  c.strokeStyle = '#3A3640';
  c.lineWidth = w * 0.015;
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.moveTo(cx - w * 0.16 + i * w * 0.1, h * 0.62);
    c.lineTo(cx - w * 0.16 + i * w * 0.1, h * 0.78);
    c.stroke();
  }
};

/** The Fused Shadow helmet: dark stone, one great eye and teal channels. */
const drawFusedShadow: Draw = (c, w, h) => {
  const cx = w / 2;
  glow(c, '#2A9D8F', 18, () => {
    c.fillStyle = '#1A1C20';
    c.beginPath();
    c.moveTo(cx - w * 0.4, h * 0.8);
    c.quadraticCurveTo(cx - w * 0.42, h * 0.1, cx, h * 0.08);
    c.quadraticCurveTo(cx + w * 0.42, h * 0.1, cx + w * 0.4, h * 0.8);
    c.lineTo(cx + w * 0.2, h * 0.7);
    c.lineTo(cx, h * 0.92);
    c.lineTo(cx - w * 0.2, h * 0.7);
    c.closePath();
    c.fill();
  });
  for (const sx of [-1, 1]) poly(c, [[cx + sx * w * 0.34, h * 0.3], [cx + sx * w * 0.5, h * 0.02], [cx + sx * w * 0.42, h * 0.36]], { fill: '#1A1C20', stroke: '#2A9D8F', lineWidth: 3 });
  c.strokeStyle = '#3FE0C8';
  c.lineWidth = w * 0.014;
  for (const sx of [-1, 1]) {
    c.beginPath();
    c.moveTo(cx + sx * w * 0.08, h * 0.2);
    c.lineTo(cx + sx * w * 0.28, h * 0.4);
    c.lineTo(cx + sx * w * 0.28, h * 0.7);
    c.stroke();
  }
  glow(c, '#F28C28', 16, () => ell(c, cx, h * 0.46, w * 0.12, h * 0.1, '#F2E6C8'));
  ell(c, cx, h * 0.46, w * 0.05, h * 0.08, '#C0392B');
};


/** The beating heart from the Dead Man's Chest. */
const drawHeart: Draw = (c, w, h) => {
  glow(c, '#FF2A3A', 18, () => {
    c.fillStyle = '#8A1020';
    c.beginPath();
    c.moveTo(w * 0.5, h * 0.92);
    c.bezierCurveTo(w * 0.05, h * 0.6, w * 0.1, h * 0.15, w * 0.4, h * 0.22);
    c.bezierCurveTo(w * 0.48, h * 0.24, w * 0.5, h * 0.3, w * 0.5, h * 0.32);
    c.bezierCurveTo(w * 0.55, h * 0.18, w * 0.9, h * 0.12, w * 0.9, h * 0.45);
    c.bezierCurveTo(w * 0.9, h * 0.65, w * 0.7, h * 0.8, w * 0.5, h * 0.92);
    c.fill();
  });
  c.strokeStyle = '#C8303A';
  c.lineWidth = w * 0.05;
  c.beginPath();
  c.moveTo(w * 0.44, h * 0.24);
  c.lineTo(w * 0.4, h * 0.04);
  c.moveTo(w * 0.56, h * 0.26);
  c.lineTo(w * 0.62, h * 0.06);
  c.stroke();
  c.strokeStyle = 'rgba(255,170,170,0.5)';
  c.lineWidth = w * 0.02;
  c.beginPath();
  c.moveTo(w * 0.3, h * 0.4);
  c.quadraticCurveTo(w * 0.45, h * 0.6, w * 0.6, h * 0.5);
  c.stroke();
};

/** Raven's soul-self: a vast bird of dark energy with four red eyes. */
function soulSelf(s: Sig) {
  const wings = miniature(s, s.p(0, 0.39, -0.76));
  wings.carrier.scale.x = s.fit(1.043, 0.851);
  const skull = new THREE.Group();
  skull.position.set(0, 0.791, -0.02);
  wings.ball('#14132C', [0, 0.371, -0.071], [0.304, 0.424, 0.143]);
  wings.pivot.add(skull);
  wings.ball('#201A38', [0, -0.142, 0], [0.311, 0.37, 0.213], skull);
  wings.ball('#161229', [0, 0.053, 0.064], [0.246, 0.216, 0.191], skull);
  const beak = new THREE.Group();
  beak.position.set(0, 0.011, 0.21);
  skull.add(beak);
  wings.rod('*#8B82B1', [0, 0, 0], [0, -0.071, 0.283], 0.081, 0.032, beak);
  wings.rod('*#8B82B1', [0, -0.069, 0.28], [0, -0.139, 0.289], 0.031, 0.001, beak);
  wings.rod('#776798', [0, -0.084, 0.174], [0, -0.09, 0.451], 0.044, 0.004, skull);
  wings.part(new THREE.OctahedronGeometry(0.06), '#E30B37', [0, 0.223, 0.196], skull).scale.y = 1.33;
  skull.rotation.y = -1.26;
  s.tl.to(skull.rotation, { y: 0.449, duration: 0.313, ease: 'power2.out' }, 0.219);
  s.tl.to(skull.rotation, { y: -0.338, x: -0.274, duration: 0.238, ease: 'sine.inOut' }, 0.542);
  s.tl.to(beak.rotation, { x: -0.374, duration: 0.133, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.517);
  for (const side of [-1, 1]) {
    for (let j = 0; j < 2; j++) {
      const eye = wings.ball('+#FA2143', [side * (0.101 + 0.03 * j), 0.122 - j * 0.079, 0.231 - j * 0.008], [0.062, 0.001, 0.018], skull);
      eye.rotation.z = side * 0.327;
      s.tl.to(eye.scale, { y: 0.021, duration: 0.069 }, 0.264 + j * 0.251);
    }
    const elbow = new THREE.Group();
    elbow.position.set(side * 0.22, 0.04, 0);
    elbow.rotation.set(0.23, -side * 0.18, -side * 0.84);
    wings.pivot.add(elbow);
    wings.ball('#14112D', [side * 0.29, 0.01, 0], [0.42, 0.21, 0.13], elbow);
    const wrist = new THREE.Group();
    wrist.position.set(side * 0.42, 0.09, 0);
    wrist.rotation.z = -side * 0.83;
    elbow.add(wrist);
    for (let j = 0; j < 10; j++) {
      const feather = new THREE.Group();
      feather.rotation.z = side * (0.31 - j * 0.136);
      feather.position.set(-side * j * 0.012, 0.01 - j * 0.01, -j * 0.021);
      wrist.add(feather);
      const n = 1.15 - j * 0.057;
      wings.cut(j % 2 ? '#14122F' : '#211A41', [side * n / 2, 0.027, 0], [[0, 0.074], [side * 0.362, 0.161],
        [side * n, 0.089], [side * n * 0.85, 0.011], [side * n * 0.79, 0.026], [side * n * 0.707, -0.031],
        [side * n * 0.281, -0.106], [0, -0.049]], 0.026, feather);
      s.tl.to(feather.rotation, { x: 0.471, z: side * (0.477 - j * 0.157), ease: 'sine.inOut', duration: 0.184, repeat: 1, yoyo: true }, 0.512 + j * 0.013);
      wings.rod('+#6C66D2', [side * 0.19, 0.145, 0], [side * n, 0.09, 0], 0.012, 0.002, feather);
    }
    s.tl.to(elbow.rotation, { z: side * 0.67, y: side * 0.19, duration: 0.25, ease: 'power2.out' }, 0.23);
    s.tl.to(wrist.rotation, { z: -side * 0.19, duration: 0.26, ease: 'power2.out' }, 0.28);
    s.tl.to(elbow.rotation, { z: -side * 0.05, x: -0.18, duration: 0.22, ease: 'power2.inOut' }, 0.5);
    s.tl.to(wrist.rotation, { z: side * 0.36, duration: 0.21, ease: 'sine.inOut' }, 0.54);
    s.tl.to(elbow.rotation, { z: side * 0.61, duration: 0.29, ease: 'sine.inOut' }, 0.72);
    s.tl.to(wrist.rotation, { z: -side * 0.37, duration: 0.28, ease: 'sine.inOut' }, 0.78);
  }
  wings.show(0.23, 0.96, 0.24);
}

/* ── the set ─────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Ulquiorra — Segunda Etapa: black bat wings unfurl out of the dark behind him, then the Lanza del Relámpago is
  // conjured above and hurled into the stone in a green detonation.
  'ulquiorra-cifer': (s) => {
    // Each wing folds at the shoulder and wrist. Raised spar bones
    // separate five scalloped membranes suspended between the fingers.
    for (const e of [-1, 1]) {
      const root = rig(s, s.p(0.205 * e, 0.195, -0.624));
      const shoulder = new THREE.Group(), hand = new THREE.Group();
      root.add(shoulder);
      shoulder.scale.x = e;
      shoulder.add(hand);
      hand.position.set(0.437, 0.282, 0.078);
      const wing = parts(s, shoulder);
      wing.rod('#113831', [-0.061, -0.109, 0], [0.437, 0.282, 0.078], 0.081, 0.057);
      wing.ball('*#446958', [0.431, 0.285, 0.075], [0.081, 0.069, 0.079]);
      wing.rod('#8DFDC3', [0, 0.018, 0], [0.117, 0.168, -0.011], 0.038, 0.003, hand);
      const fingers: [number, number, number][] = [
        [-0.52, -0.554, -0.099], [-0.214, -0.673, 0.057], [0.129, -0.815, -0.015],
        [0.505, -0.651, 0.106], [0.849, -0.378, -0.151], [1.052, 0.304, -0.311],
      ];
      for (let i = 0; i < fingers.length; i++) {
        const a = fingers[i];
        wing.rod('#245843', [0, 0, 0], a, i === 5 ? 0.05 : 0.027, 0.006, hand);
        wing.rod('#63CC98', [0, 0, 0.014], [a[0], a[1], a[2] + 0.013], 0.009, 0.003, hand);
        if (!i) continue;
        const b = fingers[i - 1];
        const panel = new THREE.PlaneGeometry(1, 1, 7, 6);
        const pos = panel.getAttribute('position');
        for (let y = 0; y <= 6; y++) for (let x = 0; x <= 7; x++) {
          const u = x / 7, v = y / 6;
          const fold = Math.sin(Math.PI * u);
          const span = v * (1 - 0.177 * fold);
          pos.setXYZ(y * 8 + x, span * (b[0] + (a[0] - b[0]) * u),
            span * (b[1] + (a[1] - b[1]) * u),
            span * (b[2] + (a[2] - b[2]) * u) - fold * 0.078 * Math.sin(Math.PI * v));
        }
        panel.computeVertexNormals();
        wing.part(panel, i % 2 ? '#0E1518' : '#121E21', [0, 0, 0], hand);
      }
      popIn(s, root, 0, 0.227);
      s.tl.fromTo(shoulder.rotation, { z: e * 0.94, y: e * 1.23 }, { z: e * 0.119, y: -e * 0.044, duration: 0.314, ease: 'power2.out' }, 0);
      s.tl.fromTo(hand.rotation, { y: -1.237, z: 0.831 }, { y: -0.072, z: -0.09, duration: 0.288, ease: 'power2.out' }, 0.066);
      s.tl.to(shoulder.rotation, { z: e * -0.185, duration: 0.236, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.347);
      s.tl.to(hand.rotation, { y: -0.523, z: 0.212, duration: 0.239, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.413);
      s.drop(root, 0.86, 0.22);
    }
    s.at(0, () => s.fx.sfx('mythic_wings', { volume: 0.34, rate: 0.85 }));

    // Lanza del Relámpago
    const from = s.p(1.151, 0.832, 0.108);
    const hit = floorPt(s, 0.841, 0.42, 0.022);
    const dir = new THREE.Vector3().subVectors(hit, from).normalize();
    const lance = s.fx.add(new THREE.Group());
    lance.position.copy(from);
    lance.quaternion.setFromUnitVectors(UP, dir);
    const green = glowMat(s, '#7DFFB0', { intensity: 3.2 });
    prop(s, new THREE.CylinderGeometry(0.018, 0.018, 0.86, 8), green.material, undefined, lance);
    prop(s, new THREE.ConeGeometry(0.05, 0.22, 8), green.material, [0, 0.52, 0], lance);
    prop(s, new THREE.ConeGeometry(0.035, 0.14, 8), glowMat(s, '#2FA36B', { intensity: 2.4 }).material, [0, -0.48, 0], lance).rotation.x = Math.PI;
    const plasma = parts(s, lance);
    for (let i = 0; i < 2; i++) {
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: 26 }, (_, j) => {
        const f = j / 25, a = f * 13.5 + i * Math.PI;
        const rad = 0.092 * Math.sin(f * Math.PI);
        return new THREE.Vector3(Math.cos(a) * rad, -0.472 + f, Math.sin(a) * rad);
      }));
      plasma.part(new THREE.TubeGeometry(curve, 29, 0.012, 5), '+#2EF6A6', [0, 0, 0]);
    }
    popIn(s, lance, 0.08, 0.159, 1.19, 'back.out(2.6)');
    s.at(0.207, () => {
      motes(s, from, { color: ['#7DFFB0', '#FFFFFF'], count: 14, spread: 0.3 });
      for (let i = 0; i < 2; i++) s.fx.bolt(worldOf(lance, 0, -0.4, 0), worldOf(lance, 0, 0.5, 0), { color: '#9DFFC8', width: 0.012, jitter: 0.12, segments: 8, branches: 1, duration: 0.2, intensity: 2.4, delay: i * 0.08 });
    });
    moveTo(s, lance, hit.clone().addScaledVector(dir, -0.748), 0.336, 0.164, {
      ease: 'power3.in',
      trail: '#7DFFB0',
      width: 0.06,
      onArrive: () => {
        lance.visible = false;
        s.fx.sphere(hit, { color: '#2FA36B', radius: 0.5, duration: 0.5, grow: 0.08, intensity: 2.71 });
        s.fx.shockwave(hit, { color: '#7DFFB0', radius: 1.3, duration: 0.42, facing: 'y', intensity: 2.6, thickness: 0.08 });
        s.fx.light(hit, { color: '#2FA36B', intensity: 16, duration: 0.45, distance: 5 });
        sparks(s, hit, { color: ['#C8FFD8', '#2FA36B'], count: 28, speed: [2.5, 6] });
        s.fx.flash('#BFFFD6', 0.14, 0.2);
        s.fx.shake(0.18);
        s.fx.sfx('mythic_explosion', { volume: 0.36, rate: 1.25 });
      },
    });
    s.drop(lance, 0.56, 0.02);
  },

  // Ryuk — the Death Note thuds onto the stone, the shinigami's grin opens in the dark behind the slab, black feathers
  // fall... and his apple flies straight into his mouth. Crunch. «Hyuk.»
  ryuk: (s) => {
    const x = s.fit(0.926, 0.726);
    const nb = floorGroup(s, x, 0.271);
    const book = parts(s, nb);
    book.box('#121116', [0, 0.027, 0], [0.566, 0.035, 0.723]);
    book.box('#EEE1CA', [0, 0.071, 0], [0.525, 0.062, 0.688]);
    book.rod('#18151D', [-0.275, 0.068, -0.357], [-0.275, 0.068, 0.357], 0.048, 0.048);
    const cover = new THREE.Group();
    nb.add(cover);
    cover.position.set(-0.263, 0.119, 0);
    book.box('#121116', [0.263, 0, 0], [0.566, 0.029, 0.723], cover);
    book.print((c, w, h) => {
      text(c, 'DEATH NOTE', { x: w / 2, y: h * 0.236, size: h * 0.126, font: 'serif', italic: true, weight: 700, fill: '#EDE7DA', maxWidth: w * 0.94 });
    }, [0.263, 0.016, 0], 0.532, 0.69, cover).rotation.x = -Math.PI / 2;
    for (let i = 0; i < 6; i++) {
      const leaf = new THREE.Group();
      nb.add(leaf);
      leaf.position.set(-0.254, 0.104 + 0.0019 * i, 0);
      book.box(i % 2 ? '#E6DACC' : '#F6EBDC', [0.254, 0, 0], [0.509, 0.002, 0.683], leaf);
      for (let j = 0; j < 5; j++) book.box('#7A7679', [0.232, 0.002, 0.064 * j - 0.231], [0.346, 0.002, 0.007], leaf);
      s.tl.to(leaf.rotation, { z: 0.149 + 0.216 * i, duration: 0.142, ease: 'power2.out' }, 0.211 + i * 0.013);
      s.tl.to(leaf.rotation, { z: 0, duration: 0.228, ease: 'power2.in' }, 0.39 + 0.021 * i);
    }
    s.tl.to(cover.rotation, { z: 1.788, duration: 0.158, ease: 'power2.out' }, 0.216);
    s.tl.to(cover.rotation, { z: 0, duration: 0.247, ease: 'power2.in' }, 0.506);

    const land = nb.position.clone();
    s.tl.to(nb.rotation, { x: 1.069, y: nb.rotation.y - 0.184, duration: 0.167, ease: 'power2.out',
      onUpdate: () => { nb.position.y = land.y + Math.sin(nb.rotation.x) * 0.365; } }, 0.756);
    s.tl.fromTo(nb.position, { y: land.y + 1.1 }, { y: land.y, duration: 0.24, ease: 'power2.in', immediateRender: true }, 0);
    s.tl.fromTo(nb.rotation, { x: 1.356, z: 0.122 }, { x: 0, z: 0, duration: 0.24, ease: 'power1.in', immediateRender: true }, 0);
    s.at(0.24, () => {
      smoke(s, land, { color: ['#4A464E', '#2A282E'], count: 6, spread: 0.12, size: [0.12, 0.2], rise: [0.05, 0.2] });
      s.fx.sfx('card_place', { volume: 0.42, rate: 0.8 });
    });
    s.drop(nb, 1.05, 0.2);

    const left = -s.fit(1.09, 0.885);
    const face = miniature(s, s.p(left, 0.512, -0.192));
    const grin = face.print(drawRyuk, [0, 0, 0], 1.197, 1.197);
    grin.renderOrder = 7;
    const jaw = new THREE.Group();
    face.pivot.add(jaw);
    jaw.position.set(0, -0.065, 0.037);
    face.ball('#260C1E', [0, -0.155, 0.009], [0.359, 0.124, 0.014], jaw);
    face.ball('#4E5262', [0, -0.227, -0.015], [0.25, 0.121, 0.058], jaw);
    for (let i = -10; i <= 10; i++) {
      const t = i / 11, span = 1 - t * t, h = i % 3 ? 0.064 : 0.093;
      const x = 0.378 * t;
      face.rod('#EFE4CD', [x, -0.038 - 0.099 * span, 0.073], [x - t * 0.019, -0.051 - (0.092 + h) * span, 0.095], 0.023, 0.001).renderOrder = 33;
      face.rod('#DBD3C3', [x, 0.005 - 0.225 * span, 0.043], [x + 0.009 - t * 0.014, 0.016 - (0.221 - h * 0.913) * span, 0.066], 0.023, 0.001, jaw).renderOrder = 33;
    }
    for (const d of [-1, 1]) {
      const socket = face.ball('#FFCA36', [0.196 * d, 0.109, 0.028], [0.079, 0.084, 0.056]);
      socket.renderOrder = 32;
      const iris = face.ball('#110F19', [0.196 * d, 0.093, 0.089], [0.026, 0.031, 0.014]);
      iris.renderOrder = 33;
      s.tl.to(iris.position, { x: 0.192 * d + 0.029, y: 0.07, duration: 0.129, ease: 'sine.inOut' }, 0.19);
      s.tl.to(iris.position, { x: 0.167 * d, y: 0.063, duration: 0.111, ease: 'power2.out' }, 0.423);
      s.tl.to(iris.position, { x: 0.196 * d, y: 0.114, duration: 0.172, ease: 'power2.out' }, 0.576);
      for (let n = 0; n < 6; n++) face.rod('#10101B', [0.281 * d, 0.114, -0.061], [d * (0.336 + 0.05 * n), 0.645 - 0.061 * n, 0], 0.083, 0.001);
    }
    const size = s.fit(1, 0.811);
    popIn(s, face.pivot, 0.061, 0.227, size);
    s.tl.to(jaw.position, { y: -0.206, duration: 0.174, ease: 'power2.out' }, 0.312);
    s.tl.to(jaw.position, { y: -0.023, duration: 0.066, ease: 'power2.in' }, 0.507);
    s.tl.to(jaw.position, { y: -0.102, duration: 0.097, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.573);
    s.drop(face.carrier, 0.934, 0.165);
    s.fx.light(s.p(-0.9, 0.55, -0.2), { color: '#D7263D', intensity: 6, duration: 0.9, attack: 0.2 });
    s.at(0.1, () =>
      flakes(s, s.p(0, 1.2, -0.3), { shape: 'feather', color: ['#0B0A0E', '#1E1A24'], count: 22, spread: [1.4, 0.2, 0.2], dir: [0, -1, 0], cone: 0.6, speed: [0.2, 0.6], gravity: 0.6, size: [0.06, 0.1] }),
    );

    const apple = s.fx.add(new THREE.Group());
    const fruit = parts(s, apple);
    const contour = [[0, -0.116], [0.079, -0.151], [0.132, -0.126], [0.179, 0.031], [0.168, 0.126], [0.094, 0.157], [0, 0.106]] as const;
    fruit.part(new THREE.LatheGeometry(contour.map(([r, y]) => new THREE.Vector2(r, y)), 26), '#BF0C2C', [0, 0, 0]);
    fruit.rod('#653822', [0, 0.093, 0], [0.029, 0.232, 0], 0.018, 0.012);
    fruit.ball('#4C8039', [0.078, 0.214, 0], [0.085, 0.029, 0.041]).rotation.z = 0.295;
    const mouth = s.p(left, 0.512 - size * 0.246, 0.018);
    fly(s, apple, { from: s.p(0.376, -0.832, 0.581), to: mouth, t: 0.212, dur: 0.347, arc: 0.471, ease: 'power1.in',
      spin: [3, 8, 2], trail: { color: '#D7263D', width: 0.04, length: 10, intensity: 1.2 } });
    s.tl.to(apple.scale, { x: 0.34, y: 0.143, z: 0.39, duration: 0.049, ease: 'power2.in' }, 0.518);
    s.at(0.56, () => {
      apple.visible = false;
      shards(s, mouth, { color: ['#C0102A', '#F4EBD6', '#FFF6E8'], count: 16, speed: [0.8, 2.4], size: [0.02, 0.04] });
      s.fx.sfx('clash_crack', { volume: 0.4, rate: 2.2 });
    });
    s.drop(apple, 0.58, 0.02);
    word(s, 'Hyuk.', { t: 0.6, w: 0.8, at: s.p(-0.95, 1.285, 0.05), font: 'serif', italic: true, fill: '#EDE7DA', stroke: '#D7263D', hold: 0.38 });
  },

  // Seras Victoria — the Harkonnen anti-Midian cannon swings in and fires (recoil, a casing the size of a fist), while
  // her shadow arm claws out of the dark on the other side.
  'seras-victoria': (s) => {
    const small = s.fx.camera.aspect < 0.96;
    const g = rig(s, s.p(0.799, -0.381, 0.28));
    g.scale.setScalar(small ? 1.04 : 1.283);
    const cannon = s.fx.add(new THREE.Group(), g);
    const angle = small ? 0.836 : 0.628;
    cannon.rotation.z = angle;
    const steel = solidMat(s, '#707480', { metal: 0.85, rough: 0.38, emissive: '#616878', emissiveIntensity: 0.49 });
    prop(s, new THREE.BoxGeometry(0.4, 0.12, 0.09), steel, [0, 0, 0], cannon);
    prop(s, new THREE.CylinderGeometry(0.032, 0.036, 0.78, 12), steel, [0.58, 0.02, 0], cannon).rotation.z = Math.PI / 2;
    prop(s, new THREE.BoxGeometry(0.09, 0.075, 0.075), solidMat(s, '#25282C', { metal: 0.9, rough: 0.3 }), [0.98, 0.02, 0], cannon);
    prop(s, new THREE.BoxGeometry(0.18, 0.1, 0.06), solidMat(s, '#5A3A22', { metal: 0.1, rough: 0.7 }), [-0.28, -0.04, 0], cannon);
    prop(s, new THREE.BoxGeometry(0.05, 0.14, 0.05), steel, [0.06, -0.12, 0], cannon);
    const fittings = parts(s, cannon);
    fittings.box('*#A49270', [0, 0.042, 0.054], [0.34, 0.018, 0.02]);
    fittings.box('#21232D', [-0.047, -0.114, 0], [0.138, 0.17, 0.074]).rotation.z = 0.22;
    fittings.box('*#1F2734', [0, 0.081, 0], [0.198, 0.088, 0.078]);
    fittings.rod('*#686369', [-0.209, 0.148, 0], [0.23, 0.148, 0], 0.038, 0.052);
    fittings.rod('#171A25', [0.153, 0.148, 0], [0.239, 0.148, 0], 0.055, 0.076);
    fittings.ball('#B5322B', [0.241, 0.148, 0], [0.012, 0.063, 0.058]);
    fittings.rod('*#2E3137', [0.181, 0.016, 0], [0.493, 0.016, 0], 0.072, 0.049);
    for (let i = 0; i < 6; i++) fittings.ring('*#AAADBA', [0.203 + 0.05 * i, 0.016, 0], 0.066 - i * 0.003, 0.009).rotation.y = Math.PI / 2;
    fittings.rod('*#9298A7', [0.894, 0.02, 0], [1.035, 0.02, 0], 0.072, 0.066);
    for (let i = 0; i < 3; i++) fittings.box('#22252E', [0.921 + 0.038 * i, 0.023, 0.066], [0.018, 0.04, 0.012]);
    s.tl.from(cannon.rotation, { z: -0.44, duration: 0.24, ease: 'power2.out' }, 0);
    s.tl.fromTo(g.position, { x: g.position.x + s.right.x * 0.9, z: g.position.z + s.right.z * 0.9 }, { x: g.position.x, z: g.position.z, duration: 0.18, ease: 'power3.out', immediateRender: true }, 0);
    s.at(0.26, () => {
      const mz = worldOf(cannon, 1.04, 0.02, 0);
      const dir = s.right.clone().multiplyScalar(Math.cos(angle)).addScaledVector(s.up, Math.sin(angle)).normalize();
      glint(s, mz, { color: '#FFE2B0', size: 0.7, life: 0.2 });
      sparks(s, mz, { dir, cone: 0.4, count: 24, speed: [4, 9], color: ['#FFD08A', '#FF6A3A'], gravity: 2 });
      streaks(s, mz, dir, { count: 8, color: ['#FFE2B0', '#FFFFFF'], spread: 0.04 });
      smoke(s, mz, { color: ['#5A4E48', '#3A3230'], count: 9, spread: 0.1, size: [0.18, 0.3] });
      s.fx.light(mz, { color: '#FF8A3A', intensity: 18, duration: 0.25, distance: 5 });
      s.fx.flash('#FFD8A0', 0.14, 0.18);
      s.fx.shake(0.2);
      s.fx.sfx('mythic_explosion', { volume: 0.42, rate: 1.05 });
    });
    s.tl.to(cannon.position, { x: -0.14, duration: 0.05, ease: 'power3.out' }, 0.26);
    s.tl.to(cannon.position, { x: 0, duration: 0.3, ease: 'power2.inOut' }, 0.32);
    const casing = prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.14, 12), solidMat(s, '#D9A441', { metal: 0.95, rough: 0.22, emissive: '#5A3A00' }));
    const brass = parts(s, casing);
    brass.ring('*#F0CB6C', [0, -0.06, 0], 0.031, 0.006).rotation.x = Math.PI / 2;
    brass.rod('#251810', [0, 0.068, 0], [0, 0.072, 0], 0.025);
    casing.scale.setScalar(1.82);
    const land = floorPt(s, 1.226, 0.368, 0.071);
    fly(s, casing, {
      from: s.p(0.777, -0.327, 0.311),
      to: land,
      t: 0.29,
      dur: 0.42,
      arc: 0.731,
      spin: [12, 3, 8],
      onArrive: () => {
        sparks(s, land, { count: 6, speed: [0.6, 1.6], color: ['#FFE0A0', '#D9A441'] });
        s.fx.sfx('card_place', { volume: 0.3, rate: 2.1 });
      },
    });
    s.tl.to(casing.position, { y: land.y + 0.108, duration: 0.085, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.71);
    s.tl.to(casing.rotation, { x: TAU, y: 1.13, z: Math.PI * 1.5, duration: 0.17, ease: 'sine.out' }, 0.71);
    s.drop(casing, 1.0, 0.15);
    s.drop(g, 0.98, 0.2);

    // the shadow arm (Alucard's gift), three claws of living dark
    const makeInk = () => solidMat(s, '#140406', { metal: 0.3, rough: 0.3, emissive: '#B0121B', emissiveIntensity: 0.55 });
    const root = s.p(-0.35, -0.3, -0.15);
    ([[-1.25, 0.75], [-1.35, 0.35], [-1.15, 1.05]] as const).forEach(([x, y], i) => {
      tendril(s, [root, s.p(-0.7, -0.15 + i * 0.05, -0.05), s.p((x - 0.2) * 0.9, y - 0.3, 0.02), s.p(x, y, 0.05), s.p(x + 0.12, y + 0.18, 0.08)], makeInk(), {
        r: 0.075 - i * 0.01,
        t0: 0.08 + i * 0.05,
        grow: 0.22,
        t1: 0.7 + i * 0.03,
      });
    });
    s.at(0.1, () => smoke(s, s.p(-0.6, -0.2, -0.05), { color: ['#1A0608', '#2E0A10'], count: 7, spread: 0.3, opacity: [0.3, 0.45] }));
  },

  // Chrollo — the Bandit's Secret opens at his side, its pages flicking through stolen Nen abilities, while the
  // twelve-legged spider of the Phantom Troupe (No. 0, the head) glows on the dark behind him.
  'chrollo-lucilfer': (s) => {
    const m = miniature(s, s.p(s.fit(-1.047, -0.817), 0.054, 0.277));
    const book = m.pivot;
    book.rotation.set(0.113, 0.577, 0.273);
    m.carrier.scale.setScalar(s.fit(1.11, 0.828));
    m.box('#66302A', [0.201, 0, -0.043], [0.402, 0.574, 0.026]);
    m.box('#CFBA89', [0.197, 0, -0.015], [0.371, 0.545, 0.047]);
    m.rod('#632833', [0, -0.289, 0], [0, 0.289, 0], 0.038);
    const hinge = new THREE.Group();
    book.add(hinge);
    hinge.position.z = 0.035;
    m.box('#66302A', [0.201, 0, 0], [0.402, 0.574, 0.024], hinge);
    m.print(spiderTattoo('#DBCAAC', '0'), [0.196, 0, -0.016], 0.359, 0.412, hinge);
    for (const d of [-1, 1]) {
      m.box('*#DAA663', [0.198, d * 0.26, 0.014], [0.347, 0.011, 0.011], hinge);
      m.box('*#DAA663', [0.204 + d * 0.172, 0, 0.014], [0.011, 0.53, 0.011], hinge);
      for (let j = 0; j < 2; j++)
        m.rod('*#B49458', [0, d * (0.25 - j * 0.061), 0], [0, d * (0.235 - j * 0.061), 0], 0.045);
    }
    const skills = ['Indoor Fish', 'Sun and Moon', 'Fun Fun Cloth', 'Convert Hands'];
    const page = (i: number): Draw => (c, w, h) => {
      c.fillStyle = '#ECE2C9';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#935242';
      c.lineWidth = 3;
      c.strokeRect(w * 0.05, h * 0.04, w * 0.9, h * 0.92);
      text(c, 'BANDIT’S SECRET', { x: w / 2, y: h * 0.119, size: h * 0.058, font: 'mono', weight: 700, fill: '#7A2A20' });
      text(c, skills[i]!, { x: w / 2, y: h * 0.301, size: h * 0.089, font: 'serif', italic: true, weight: 700, fill: '#16141C', maxWidth: w * 0.814 });
      for (let j = 0; j < 7; j++) {
        c.fillStyle = j % 3 ? '#493731' : '#643934';
        c.fillRect(w * 0.13, h * (0.437 + 0.053 * j), w * (0.42 + ((j + i) % 4) * 0.101), 3);
      }
      text(c, String(i + 1), { x: w * 0.5, y: h * 0.903, size: h * 0.049, font: 'serif', fill: '#4E2323' });
      ell(c, w * 0.737, h * 0.822, w * 0.086, h * 0.063, '#93251A');
      for (let j = 0; j < 5; j++) ell(c, w * (0.647 + 0.044 * j), h * (j === 0 ? 0.794 : 0.749), w * 0.018, h * 0.055, '#93251A', (j - 2) * 0.167);
    };
    m.print((c, w, h) => {
      ell(c, w * 0.5, h * 0.62, w * 0.239, h * 0.184, '#B8A27A');
      for (let i = 0; i < 4; i++) ell(c, w * (0.31 + i * 0.127), h * (0.3 - (i === 1 || i === 2 ? 0.05 : 0)), w * 0.054, h * 0.171, '#B8A27A');
      ell(c, w * 0.75, h * 0.61, w * 0.062, h * 0.138, '#B8A27A', -0.7);
    }, [0.201, 0, 0.021], 0.283, 0.395, hinge);
    m.show(0, 0.944, 0.118);
    s.tl.to(book.rotation, { z: -0.097, y: 0.102, duration: 0.413, ease: 'power2.out' }, 0.06);
    s.tl.to(hinge.rotation, { y: -2.937, duration: 0.214, ease: 'sine.inOut' }, 0.093);
    // Integrate the sheet tangent along its width. The fore-edge trails
    // the gutter and the lower corner curls further, without stretching.
    for (let i = 0; i < skills.length; i++) {
      const t = 0.259 + i * 0.126;
      const paper = solidMat(s, '#F7F1EC', { rough: 0.9, metal: 0, emissive: '#FFFFFF', emissiveIntensity: 0.472 });
      paper.map = paper.emissiveMap = canvasTex(s, page(i), 256, 1.456);
      const leaf = m.part(new THREE.PlaneGeometry(0.369, 0.535, 16, 5), paper, [0.19, 0, 0.024 - i * 0.003]);
      if (i === skills.length - 1) break;
      leaf.frustumCulled = false;
      const pos = leaf.geometry.getAttribute('position') as THREE.BufferAttribute;
      const uv = leaf.geometry.getAttribute('uv') as THREE.BufferAttribute;
      pos.setUsage(THREE.DynamicDrawUsage);
      const f = { u: 0 };
      s.tl.to(f, { u: 1, duration: 0.183, ease: 'sine.inOut', onUpdate: () => {
        for (let j = 0; j <= 5; j++) {
          let x = -0.1845;
          let z = f.u * (0.039 + i * 0.009);
          for (let k = 0; k <= 16; k++) {
            pos.setXYZ(j * 17 + k, x, (0.5 - j / 5) * 0.535, z);
            const a = 2.865 * f.u + (0.488 - (0.827 + 0.127 * j) * k / 16) * Math.sin(f.u * Math.PI);
            x += 0.369 / 16 * Math.cos(a);
            z += 0.369 / 16 * Math.sin(a);
          }
        }
        // Once the reverse faces the camera the print is on the verso.
        for (let n = 0; n < uv.count; n++) uv.setX(n, f.u > 0.55 ? 1 - n % 17 / 16 : n % 17 / 16);
        uv.needsUpdate = pos.needsUpdate = true;
        leaf.geometry.computeVertexNormals();
      } }, t);
      s.at(t + 0.082, () => flakes(s, worldOf(book, 0, 0.201, 0.22), { shape: 'square', color: ['#F0E8D6', '#D9CDB0'], count: 4, spread: 0.06, speed: [0.4, 1], size: [0.025, 0.04], gravity: 0.6 }));
    }
    const ribbon = drape(s.ctx, s.tl, 48, 101, 0.064, 0.709, (c, w, h) => {
      c.fillStyle = '#A0152E'; c.fillRect(0, 0, w, h);
      c.fillStyle = '#EEC680';
      c.fillRect(w * 0.436, h * 0.705, w * 0.128, h * 0.215);
      c.fillRect(w * 0.128, h * 0.757, w * 0.744, h * 0.043);
    }, 0.17, 1);
    ribbon.position.set(0.259, 1.411, 0.057);
    book.add(ribbon);
    s.tl.to(ribbon.position, { y: 0.297, duration: 0.216, ease: 'power3.in' }, 0.499);
    s.at(0.715, () => glint(s, worldOf(book, 0.259, -0.253, 0.074), { color: '#FFD358', size: 0.317 }));
    s.tl.to(book.rotation, { z: 0.078, y: -0.516, duration: 0.237, ease: 'sine.inOut' }, 0.724);
    emblem(s, spiderTattoo('#E9E4D6', '0'), { t: 0.22, at: s.p(s.fit(0.98, 0.868), 0.45, -0.35), w: s.fit(1.25, 1.084), px: 384, blend: 'alpha', hold: 0.48, pop: 0.24, ease: 'power2.out', drift: 1.05, opacity: 0.92 });
    s.at(0.22, () => {
      s.fx.sfx('rarity_epic', { volume: 0.3, rate: 0.7 });
      s.fx.light(s.p(0.2, 0.4, -0.3), { color: '#E9E4D6', intensity: 5, duration: 0.7, attack: 0.12 });
    });
  },

  // Naraku — his miasma rolls over the stone inside a violet barrier, Saimyōshō hell-wasps circle the slab, the
  // spider burn of Onigumo glows on the dark, and the tainted Shikon Jewel pulses at his feet.
  naraku: (s) => {
    s.fx.sphere(s.p(0, 0.05, 0), { mode: 'shell', color: '#8E5BD0', radius: 1.12, duration: 0.95, grow: 0.22, intensity: 2.2 });
    smoke(s, floorPt(s, 0, 0.1, 0.1), { color: ['#3A1F4F', '#5A2D82', '#2A1838'], count: 16, spread: 0.95, size: [0.3, 0.5], rise: [0.1, 0.4], opacity: [0.3, 0.45] });
    emblem(s, drawSpiderScar, { t: 0.05, at: s.p(0, 0.38, -0.58), w: 1.35, px: 384, blend: 'alpha', hold: 0.52, pop: 0.24, ease: 'power2.out', drift: 1.05 });
    s.fx.sfx('mythic_void', { volume: 0.3, rate: 1.15 });

    const wasps = planes(s, canvasTex(s, drawWasp, 128, 0.8), 3, 0.143, { aspect: 0.8, blend: 'alpha', opacity: 0 });
    wasps.forEach((w, i) => {
      s.tl.set(w.mat, { opacity: 0.67 }, 0.049 + i * 0.03);
      s.drop(w.obj, 0.889 + i * 0.01, 0.12);
    });
    orbit(s, wasps.map((w) => w.obj), { t: 0.06, dur: 0.95, radius: [0.89, 1.33], speed: 5.2, center: s.p(0, 0.461, -0.75), axisA: s.right, axisB: s.up, squash: 0.638 });
    const jp = s.p(0, -0.708, 0.441);
    const jewel = miniature(s, jp);
    const core = solidMat(s, '#381746', { metal: 0.4, rough: 0.097, emissive: '#8535B2', emissiveIntensity: 0.72 });
    jewel.part(new THREE.SphereGeometry(0.117, 24, 16), core, [0, 0, 0]);
    jewel.ball('#E0B8EC', [-0.037, 0.061, 0.091], [0.034, 0.016, 0.013]).rotation.z = 0.459;
    jewel.ball('+#FD5195', [0.041, -0.051, 0.093], [0.046, 0.028, 0.012]);
    jewel.ring('*#C6B498', [0, 0.134, 0], 0.026, 0.01);
    jewel.show(0.112, 0.962);
    s.at(0.112, () => s.fx.sfx('mythic_wings', { volume: 0.217, rate: 2.32 }));
    // Three scouts deliver shards to the jewel, then bank away from it.
    for (let i = 0; i < 3; i++) {
      const d = i === 1 ? -1 : 1;
      const t = 0.021 + i * 0.129;
      const flight = miniature(s, s.p(d * 1.41, i === 2 ? -0.206 : 0.996, -0.245));
      const bug = new THREE.Group();
      flight.pivot.add(bug);
      bug.scale.x = -d;
      flight.ball('#35152A', [-0.118, 0.012, 0], [0.101, 0.061, 0.058], bug).rotation.z = 0.139;
      for (let j = 0; j < 3; j++) {
        const r = j === 0 ? 0.052 : 0.061;
        flight.rod('#DF9829', [-0.18 + j * 0.044, 0.004 + j * 0.006, 0], [-0.16 + j * 0.044, 0.007 + j * 0.006, 0], r, r, bug);
      }
      flight.rod('#EFDEBB', [-0.209, 0, 0], [-0.274, -0.037, 0], 0.013, 0, bug);
      flight.ball('#2F1B2C', [0.004, 0, 0], [0.067, 0.066, 0.061], bug);
      flight.ball('#FACB62', [0.079, 0, 0], [0.059, 0.062, 0.067], bug);
      const film = solidMat(s, '#AFB9F4', { metal: 0.079, emissive: '#C9BBE5', emissiveIntensity: 0.51, opacity: 0.624 });
      for (const k of [-1, 1]) {
        flight.ball('+#EB135F', [0.093, 0.012, 0.053 * k], [0.034, 0.039, 0.016], bug);
        flight.rod('#321527', [0.101, 0.026, 0.029 * k], [0.143, 0.093, 0.062 * k], 0.007, 0.003, bug);
        const wing = new THREE.Group();
        wing.position.set(0.016, 0.049, k * 0.027);
        bug.add(wing);
        const skin = flight.part(new THREE.SphereGeometry(1, 12, 8), film, [-0.084, 0.093, 0], wing);
        skin.scale.set(0.061, 0.136, 0.009);
        skin.rotation.z = 0.739;
        flight.rod('#F0CA8F', [0, 0, 0], [-0.164, 0.19, 0], 0.007, 0.002, wing);
        const calm = s.ctx.sm.rig.calm;
        s.tl.fromTo(wing.rotation, { x: 0.39 * k }, { x: (calm ? 0.984 : 1.961) * k, duration: calm ? 0.107 : 0.052, repeat: calm ? 7 : 16, yoyo: true, ease: 'sine.inOut' }, t);
        for (let j = -1; j <= 1; j++)
          flight.rod('#451834', [0.018 * j, -0.021, 0.023 * k], [0.098 * j, -0.091, 0.039 * k], 0.01, 0.003, bug);
      }
      const shard = flight.part(new THREE.OctahedronGeometry(0.041), '+#E5A7FF', [0.077, -0.085, 0], bug);
      shard.scale.y = 1.43;
      const reach = 0.446 + 0.144 * i;
      const via = s.p(d * s.fit(1.02, 0.818), 0.543 - i * 0.233, 0.106);
      const at = jp.clone().addScaledVector(s.right, d * 0.167).addScaledVector(s.up, 0.126);
      const exit = s.p(d * 1.641, 1.14 - 0.347 * i, 0.039);
      flight.show(t, reach + 0.197, 0.111);
      s.tl.to(flight.carrier.position, { x: via.x, y: via.y, z: via.z, duration: 0.183, ease: 'power2.out' }, t);
      s.tl.to(flight.carrier.position, { x: at.x, y: at.y, z: at.z, duration: reach - t - 0.183, ease: 'sine.inOut' }, t + 0.183);
      s.tl.fromTo(flight.pivot.rotation, { z: d * 0.034 }, { z: d * 0.68, duration: 0.26, ease: 'sine.inOut' }, t);
      s.tl.to(flight.pivot.rotation, { z: d * 0.216, duration: 0.09, ease: 'power1.in' }, reach - 0.09);
      s.tl.to(flight.pivot.rotation, { y: Math.PI, z: d * 0.769, duration: 0.125, ease: 'sine.inOut' }, reach);
      s.tl.to(flight.carrier.position, { x: exit.x, y: exit.y, z: exit.z, duration: 0.27, ease: 'power2.in' }, reach);
      s.at(reach, () => {
        shard.visible = false;
        glint(s, jp, { color: '#E8B5FF', size: 0.282 + 0.061 * i });
        motes(s, jp, { color: ['#C9A0FF', '#903459'], count: 8, spread: 0.12 });
        s.fx.light(jp, { color: '#8E5BD0', intensity: 3 + i, duration: 0.182 });
      });
      s.tl.to(core, { emissiveIntensity: 2.36 + i * 0.36, duration: 0.058, yoyo: true, repeat: 1 }, reach);
    }
  },

  // Yuta Okkotsu — the promise ring glints on its own, then Rika's colossal hand reaches up out of the dark behind
  // him and a katana stroke of pure cursed energy cuts across the frame.
  'yuta-okkotsu': (s) => {
    const m = miniature(s, s.p(s.fit(0.934, 0.794), -0.251, 0.098));
    m.carrier.scale.setScalar(s.fit(1.844, 1.575));
    m.pivot.rotation.set(0.174, 0.338, -0.066);
    const palm = makeHand(s, m.pivot, '#D3AE9E', '#EFD2C1');
    palm.root.rotation.y = Math.PI;
    palm.pose([0.112, 0.063, 0, 0.137], 0.184, 0.193);
    m.rod('#E9E9F1', [0, -0.424, -0.115], [0, -0.173, 0], 0.154, 0.111);
    m.rod('#2C2B3F', [0, -0.197, -0.01], [0, -0.168, 0], 0.115, 0.113);
    const gold = new THREE.Group();
    palm.fingers[2]!.base.add(gold);
    gold.position.set(0, 0.429, -0.067);
    gold.rotation.x = -Math.PI * 0.12;
    gold.scale.setScalar(2.919);
    m.ring('*#D5D6EB', [0, 0, 0], 0.04, 0.007, gold);
    m.ring('*#F3DAAF', [0, 0, 0.006], 0.041, 0.002, gold);
    const stone = m.part(new THREE.OctahedronGeometry(0.019), '*#F5F5FF', [0, 0.046, 0], gold);
    m.part(new THREE.OctahedronGeometry(0.012), '+#7FAFFF', [0, 0.054, 0], gold);
    const flash = () => glint(s, stone.getWorldPosition(new THREE.Vector3()), { color: '#E8F7FF', size: 0.327 });
    s.tl.to(gold.rotation, { x: -Math.PI / 2, z: Math.PI * 2, duration: 0.187, ease: 'power1.inOut' }, 0.048);
    s.tl.to(gold.scale, { x: 1, y: 1, z: 1, duration: 0.156, ease: 'power1.inOut' }, 0.081);
    s.tl.to(gold.position, { y: 0.306, z: 0, duration: 0.156, ease: 'sine.inOut' }, 0.081);
    s.tl.to(gold.position, { y: 0.061, duration: 0.106, ease: 'power1.in' }, 0.237);
    s.at(0.124, flash);
    s.at(0.343, () => {
      flash();
      s.fx.light(stone.getWorldPosition(new THREE.Vector3()), { color: '#A8D9FF', intensity: 1.74, duration: 0.208 });
    });
    const grip = { u: 0 };
    s.tl.to(grip, { u: 1, duration: 0.168, ease: 'power2.in', onUpdate: () => {
      const t = grip.u;
      palm.pose([0.112 + 0.781 * t, 0.063 + 0.855 * t, t * 0.948, 0.137 + t * 0.799], 0.184 - t * 0.16, 0.193 + 0.739 * t);
    } }, 0.366);
    s.tl.to(m.pivot.rotation, { z: 0.456, y: -0.46, duration: 0.237, ease: 'sine.inOut' }, 0.343);
    s.tl.to(m.pivot.position, { y: -0.26, duration: 0.161, ease: 'power2.in' }, 0.413);
    m.show(0, 0.427, 0.108);
    const sword = miniature(s, s.p(-0.219, -0.376, 0.277));
    sword.cut('*#AEBACF', [0.039, 0.606, 0], [[-0.037, 0], [-0.027, 0.757], [0.053, 1.177], [0.114, 1.212],
      [0.026, 0.701], [0.031, 0]], 0.029);
    sword.rod('+#B6C7FF', [0.032, 0, 0.016], [0.028, 0.701, 0.016], 0.009);
    sword.rod('+#B6C7FF', [0.028, 0.701, 0.016], [0.114, 1.212, 0.016], 0.009, 0.002);
    const tip = new THREE.Group();
    tip.position.set(0.114, 1.212, 0);
    sword.pivot.add(tip);
    sword.rod('#23213A', [0, -0.421, 0], [0, 0, 0], 0.046);
    for (let j = 0; j < 8; j++)
      sword.box('#C6B9BC', [0, -0.382 + j * 0.046, 0.044], [0.026, 0.024, 0.006]).rotation.z = Math.PI / 4;
    sword.rod('*#B8A576', [0, -0.025, 0], [0, 0.028, 0], 0.092, 0.079).scale.z = 0.611;
    sword.rod('*#4B495A', [0, -0.057, 0], [0, -0.016, 0], 0.109);
    sword.pivot.rotation.z = 0.783;
    sword.show(0.298, 0.844, 0.119);
    const strike = s.p(1.13, -0.42, 0.277);
    const theta = -1.375;
    const dest = strike.clone().addScaledVector(s.right, Math.sin(theta) * 1.212 - Math.cos(theta) * 0.114)
      .addScaledVector(s.up, -Math.sin(theta) * 0.114 - Math.cos(theta) * 1.212);
    s.tl.to(sword.pivot.rotation, { z: theta, duration: 0.138, ease: 'power1.inOut' }, 0.392);
    s.tl.to(sword.carrier.position, { x: dest.x, y: dest.y, z: dest.z, duration: 0.138, ease: 'power1.inOut' }, 0.392);
    const retreat = s.p(s.fit(0.983, 0.801), -0.416, 0.041);
    s.tl.to(sword.carrier.position, { x: retreat.x, y: retreat.y, z: retreat.z, duration: 0.298, ease: 'power2.out' }, 0.562);
    s.tl.to(sword.pivot.rotation, { z: 0.019, duration: 0.281, ease: 'sine.inOut' }, 0.603);
    let trail: ((fade?: number) => void) | undefined;
    s.at(0.395, () => { trail = s.fx.trail(tip, { color: '#8F7EE1', length: 11, width: 0.076 }); });
    s.at(0.532, () => {
      trail?.(0.194);
      glint(s, strike, { size: 0.362, color: '#DDDFFF' });
    });
    reach(s);
    s.at(0.2, () => {
      smoke(s, s.p(-0.6, -0.5, -0.4), { color: ['#1C1A2E', '#2E2A48'], count: 10, spread: 0.4, opacity: [0.3, 0.45] });
      s.fx.light(s.p(-1.26, 0.87, -0.03), { color: '#8FA2FF', intensity: 1.65, duration: 0.58, attack: 0.1 });
    });

    s.at(0.528, () => {
      const at = s.p(0.24, -0.08, -0.29);
      s.fx.slash(at, { color: '#E4E9FF', angle: -0.62, length: 2.3, width: 0.07, duration: 0.26, intensity: 3.6, facing: 'camera', curve: 0.3 });
      s.fx.slash(at, { color: '#5A4ACF', angle: -0.62, length: 2.0, width: 0.13, duration: 0.3, intensity: 1.6, facing: 'camera', curve: 0.32 });
      sparks(s, strike, { color: ['#FFFFFF', '#AFC0FF'], count: 14, speed: [2, 5], dir: s.right, cone: 0.9 });
      s.fx.sfx('vfx_slash', { volume: 0.42, rate: 1.25 });
      s.fx.shake(0.1);
    });
  },

  // Kenjaku — the stitches across the brow give, the lid of the skull lifts and the grinning brain peeks out; then a
  // spiral of absorbed curses winds tight and fires: Uzumaki.
  kenjaku: (s) => {
    const scalp = miniature(s, s.p(0, 0.944, 0.132));
    scalp.print(drawSeam, [0, 0, 0.013], 1.195, 0.263);
    const lid = new THREE.Group();
    lid.position.set(-0.45, 0.026, -0.024);
    scalp.pivot.add(lid);
    scalp.part(new THREE.SphereGeometry(1, 25, 10, 0, TAU, 0, Math.PI / 2), '#20202D', [0.45, 0, 0], lid).scale.set(0.472, 0.232, 0.117);
    scalp.rod('#A26153', [-0.032, 0, 0.098], [0.939, 0, 0.098], 0.021, 0.022, lid);
    for (let j = -5; j <= 5; j++) {
      const x = j * 0.088;
      const t = 0.054 + 0.013 * (j + 5);
      const stitch = new THREE.Group();
      stitch.position.set(x, -0.035, 0.156);
      scalp.pivot.add(stitch);
      scalp.ball('#2F1B23', [x, -0.035, 0.152], [0.021, 0.016, 0.008]);
      scalp.ball('#582931', [x + 0.424, 0.057, 0.116], [0.016, 0.01, 0.007], lid);
      scalp.rod('#E8DABB', [0, 0, 0], [-0.021, 0.118, -0.031], 0.009, 0.008, stitch);
      scalp.rod('#CAA680', [0, 0, 0], [-0.039, 0.093, -0.037], 0.006, 0.001, stitch);
      const tuft = scalp.ball('#3F3C54', [x + 0.45, 0.096 - 0.002 * j * j, 0.066], [0.044, 0.113 - 0.002 * j * j, 0.03], lid);
      tuft.rotation.z = 0.38 + j * 0.061;
      s.tl.to(stitch.rotation, { z: j % 2 ? 1.916 : -1.538, x: 0.241, duration: 0.074, ease: 'back.out(1.7)' }, t);
      s.tl.to(stitch.scale, { y: 0.481, duration: 0.079 }, t);
      s.tl.to(stitch.rotation, { z: 0, x: 0, duration: 0.079, ease: 'power2.in' }, t + 0.659);
      s.tl.to(stitch.scale, { y: 1, duration: 0.069 }, t + 0.659);
    }
    s.tl.to(lid.rotation, { z: 0.982, x: -0.47, duration: 0.196, ease: 'back.out(1.1)' }, 0.18);
    s.tl.to(lid.rotation, { z: 0, x: 0, duration: 0.155, ease: 'power2.in' }, 0.561);
    scalp.show(0, 0.931, 0.097);
    peekOut(s);
    s.at(0.18, () => s.fx.sfx('card_place', { volume: 0.32, rate: 1.9 }));

    const sc = s.p(s.fit(1.078, 0.863), 0.095, 0.191);
    // Each curse coils independently and disappears into the source
    // of the beam. The last eye closes on discharge.
    for (let i = 0; i < 5; i++) {
      const wraith = miniature(s, sc);
      const soul = new THREE.Group();
      wraith.pivot.add(soul);
      const head = wraith.ball('#302536', [0, 0, 0], [0.098, 0.126, 0.079], soul);
      wraith.ball('#E3B7A1', [0, 0.027, 0.062], [0.079, 0.043, 0.019], soul);
      wraith.ball('+#FF4B69', [0, 0.021, 0.083], [0.032, 0.03, 0.011], soul);
      wraith.ball('#130F24', [0, 0.021, 0.094], [0.008, 0.021, 0.007], soul);
      for (const d of [-1, 1]) {
        wraith.rod('#B3938B', [d * 0.047, 0.063, 0], [d * 0.118, 0.167, 0.014], 0.038, 0.001, soul);
        wraith.rod('#532347', [d * 0.036, -0.093, 0], [d * 0.01, -0.228, -0.069], 0.035, 0, soul);
      }
      const t = 0.167 + i * 0.022;
      const end = 0.516 + i * 0.025;
      const f = { u: 0 };
      const move = () => {
        const a = i * TAU / 5 + f.u * 6.209;
        const r = (1 - f.u) * s.fit(0.807, 0.605);
        soul.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.099 + Math.cos(a) * 0.11);
        soul.rotation.set(0.226, 0.411 * Math.cos(a), a + 0.263);
        soul.scale.setScalar(1 - f.u * f.u);
      };
      move();
      wraith.show(t, end, 0.102);
      s.tl.to(f, { u: 1, duration: end - t, ease: 'power1.in', onUpdate: move }, t);
      let stop: ((fade?: number) => void) | undefined;
      s.at(t + 0.024, () => { stop = s.fx.trail(head, { color: i % 2 ? '#6A215B' : '#E389A4', width: 0.031, length: 10 }); });
      s.at(end, () => { stop?.(0.135); soul.visible = false; });
    }
    const sp = sprite(s, { draw: drawSpiral('#D9A3A0', '#7A3A6A'), w: 1.0, px: 384, at: sc, blend: 'alpha', opacity: 0 });
    s.tl.set(sp.mat, { opacity: 1 }, 0.3);
    s.tl.fromTo(sp.obj.scale, { x: 1.4, y: 1.4, z: 1.4 }, { x: 0.35, y: 0.35, z: 0.35, duration: 0.3, ease: 'power3.in', immediateRender: false }, 0.3);
    s.tl.to(sp.mesh.rotation, { z: -TAU * 1.4, duration: 0.32, ease: 'power2.in' }, 0.3);
    s.at(0.3, () => {
      smoke(s, sc, { color: ['#25232A', '#4A2A40'], count: 8, spread: 0.4 });
      s.fx.sfx('mythic_void', { volume: 0.34, rate: 1.35 });
    });
    s.at(0.62, () => {
      sp.obj.visible = false;
      const to = s.p(1.9, 0.75, -0.3);
      s.fx.beam(sc, to, { color: '#D9A3A0', width: 0.11, duration: 0.36, intensity: 2.45, attack: 0.04 });
      s.fx.sphere(sc, { color: '#D07688', radius: 0.24, duration: 0.3, intensity: 1.65 });
      s.fx.light(sc, { color: '#D9A3A0', intensity: 14, duration: 0.4, distance: 5 });
      sparks(s, sc, { color: ['#FFE2DE', '#7A3A6A'], count: 18, speed: [2, 5] });
      s.fx.shake(0.16);
    });
    s.drop(sp.obj, 0.66, 0.02);
  },

  // Megumi — the hand sign casts a dog's head on the dark («玉犬»), and the Divine Dogs, one white, one black, leap
  // out of the shadow pooled under the slab.
  'megumi-fushiguro': (s) => {
    emblem(s, silhouette(DOG_HEAD, '#0C0D14', '#EDEDED', '#EDEDED'), { t: 0, at: s.p(0, 1.08, 0.05), w: 0.5, px: 256, blend: 'alpha', hold: 0.3, pop: 0.14 });
    word(s, '玉犬', { t: 0.06, w: 0.5, at: s.p(0.62, 1.12, 0.05), font: 'cjk', fill: '#EDEDED', stroke: '#1A1C2C', aspect: 0.5, hold: 0.3 });
    const pool = sprite(s, {
      draw: (c, w, h) => radial(c, w / 2, h / 2, w / 2, [[0, 'rgba(4,4,10,0.95)'], [0.65, 'rgba(10,10,24,0.7)'], [1, 'rgba(0,0,0,0)']]),
      w: 2.2,
      at: floorPt(s, 0, 0.15, 0.02),
      floor: true,
      blend: 'alpha',
      opacity: 0.95,
      renderOrder: 12,
    });
    popIn(s, pool.obj, 0.1, 0.2);
    s.drop(pool.obj, 0.9, 0.25);
    divineDog(s, -1, 0.178);
    divineDog(s, 1, 0.251);
    s.at(0.187, () => smoke(s, floorPt(s, 0, 0.2, 0.05), { color: ['#0A0A14', '#1A1C2C'], count: 12, spread: 0.29, opacity: [0.35, 0.5] }));
    s.at(0.22, () => s.fx.sfx('vfx_shadow', { volume: 0.34, rate: 1.35 }));
    s.at(0.26, () => s.fx.sfx('mythic_rumble', { volume: 0.26, rate: 1.8 }));
  },

  // Blackbeard — Yami Yami: a black hole opens beside him and swallows chips of the vault; then the Gura Gura fist
  // cracks the very air, every slab on the table shudders, and he laughs: «ZEHAHAHA!»
  barbanera: (s) => {
    const vc = s.p(s.fit(-0.917, -0.768), -0.101, 0.195);
    s.fx.sphere(vc, { mode: 'void', color: '#7A4AB0', radius: 0.337, duration: 0.8, grow: 0.16, intensity: 3 });
    s.fx.sfx('mythic_void', { volume: 0.36, rate: 0.8 });
    const stone = solidMat(s, '#CFC7B8', { metal: 0.05, rough: 0.8 });
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * TAU + s.rng() * 0.4;
      const at = vc.clone().addScaledVector(s.right, Math.cos(a) * 0.75).addScaledVector(s.up, Math.sin(a) * 0.6).addScaledVector(s.toCam, 0.1);
      const chip = prop(s, new THREE.TetrahedronGeometry(0.03 + s.rng() * 0.03), stone, at);
      chip.rotation.set(s.rng() * 3, s.rng() * 3, 0);
      popIn(s, chip, 0.04 + i * 0.015, 0.1);
      s.tl.to(chip.rotation, { x: '+=8', y: '+=6', duration: 0.5, ease: 'none' }, 0.06);
      moveTo(s, chip, vc, 0.14 + i * 0.03, 0.24, { ease: 'power3.in', onArrive: () => (chip.visible = false) });
      s.drop(chip, 0.6, 0.02);
    }
    smoke(s, vc, { color: ['#0A0610', '#2A1B3D'], count: 8, spread: 0.35, opacity: [0.3, 0.45] });

    const cp = s.p(0.83, 0.38, 0.15);
    // Darkness draws things inward with the left hand. Tremor hits the
    // other side of the frame through the green stone on the knuckle.
    for (const d of [-1, 1]) {
      const m = miniature(s, d > 0 ? cp : vc);
      const hand = makeHand(s, m.pivot, '#9A5F44', '#D2A882');
      const rings = ['*#D53857', '*#209E7C', '*#775DC1', '*#55AADA'];
      m.carrier.scale.setScalar(s.fit(1.555, 1.255));
      hand.root.scale.x = d;
      const sleeve = new THREE.Group();
      m.pivot.add(sleeve);
      sleeve.scale.z = -d;
      m.rod('#A97151', [0, -0.216, 0.009], [0.105 * d, -0.474, -0.172], 0.105, 0.15, sleeve);
      m.rod('#93232D', [0.101 * d, -0.457, -0.156], [0.178 * d, -0.677, -0.354], 0.181, 0.188, sleeve);
      m.ring('*#D39C51', [0.057 * d, -0.357, -0.091], 0.159, 0.024, sleeve).rotation.set(2.171, 0, 0.441 * d, 'ZXY');
      for (let j = 0; j < 10; j++) {
        const a = j * TAU / 10;
        m.ball('#E9DDB8', [0.08 * d + 0.144 * Math.cos(a), -0.438 + 0.089 * Math.sin(a), -0.142 + 0.134 * Math.sin(a)], [0.072, 0.069, 0.073], sleeve);
      }
      const gems = hand.fingers.map((finger, i) => {
        m.ring('*#E4B146', [0, 0.042, 0], 0.039, 0.01, finger.base).rotation.x = 1.57;
        m.ring('*#E8C06A', [0, 0.047, -0.042], 0.031, 0.009, finger.base);
        return m.part(new THREE.DodecahedronGeometry(0.031), rings[i]!, [0, 0.047, -0.049], finger.base);
      });
      const f = { u: 0 };
      hand.pose(0.125, 0.163, 0.174);
      s.tl.to(f, { u: d > 0 ? 1 : 0.618, duration: d > 0 ? 0.186 : 0.385, ease: 'sine.inOut', onUpdate: () => {
        hand.pose(0.125 + f.u * 0.832, 0.163 - 0.151 * f.u, 0.174 + 0.791 * f.u);
      } }, d > 0 ? 0.177 : 0.187);
      if (d < 0) {
        m.pivot.position.set(-0.053, 0.041, -0.129);
        s.tl.fromTo(m.pivot.rotation, { z: 0.573, y: 1.334 }, { y: 0.109, z: 0.19, duration: 0.251 }, 0.023);
        for (let j = 0; j < 8; j++) {
          const spiral = m.part(new THREE.TorusGeometry(0.335 + 0.018 * j, 0.014, 5, 28, 1.31), j % 2 ? '#251738' : '#5D348C', [0, 0.076, 0.197]);
          spiral.rotation.set(0.226 * j, 0.064, 1.417 * j, 'ZXY');
          s.tl.to(spiral.rotation, { z: 1.417 * j - TAU, duration: 0.673, ease: 'power1.in' }, 0.061);
          s.tl.to(spiral.scale, { x: 0.042, y: 0.042, duration: 0.36, ease: 'power2.in' }, 0.391);
        }
      } else {
        const knuckle = gems[1]!;
        hand.pose(0.957, 0.012, 0.965);
        m.pivot.rotation.set(0.632, 2.92, 0.329, 'ZYX');
        const strike = m.carrier.worldToLocal(knuckle.getWorldPosition(new THREE.Vector3())).negate();
        hand.pose(0.125, 0.163, 0.174);
        s.tl.fromTo(m.pivot.rotation, { x: 0.171, y: -0.478, z: -0.557 }, { y: 2.92, z: 0.329, x: 0.632, duration: 0.245, ease: 'power2.inOut' }, 0.194);
        m.pivot.position.set(0.282, -0.258, -0.571);
        s.tl.to(m.pivot.position, { x: strike.x, y: strike.y, z: strike.z, duration: 0.123, ease: 'power2.in' }, 0.317);
        s.tl.to(m.pivot.position, { x: 0.11, y: -0.318, z: -0.168, duration: 0.309, ease: 'power1.out' }, 0.491);
        s.tl.to(m.pivot.rotation, { z: 0.219, x: 0.297, duration: 0.278 }, 0.503);
        s.at(0.44, () => glint(s, cp, { color: '#BBECFF', size: 0.412 }));
      }
      m.show(d > 0 ? 0.086 : 0, d > 0 ? 0.824 : 0.672, 0.148);
    }
    emblem(s, drawSkyCrack, { t: 0.44, at: cp.clone().addScaledVector(s.toCam, 0.036), w: 1.15, px: 384, blend: 'add', hold: 0.32, pop: 0.06, ease: 'power4.out' });
    s.at(0.44, () => {
      s.fx.shock(cp, { strength: 0.03, duration: 0.42, radius: 0.45 });
      s.fx.shockwave(cp, { color: '#F4F1EA', radius: 1.3, duration: 0.36, facing: 'camera', intensity: 2.4, thickness: 0.04 });
      s.fx.hitStop(0.04);
      s.fx.shake(0.22);
      s.ctx.tableSlabs.forEach((sl, i) => s.fx.jolt(sl.group, { height: 0.06, tilt: 0.14, duration: 0.45, delay: i * 0.015 }));
      s.fx.sfx('mythic_rumble', { volume: 0.44, rate: 0.9 });
    });
    word(s, 'ZEHAHAHA!', { t: 0.5, w: 1.35, where: 'above', fill: '#E8E2D0', stroke: '#2A1B3D', skew: -0.12, hold: 0.42 });
  },
  // Shalltear — the Spuit Lance, a crimson spiral-grooved spike, thrusts up at her side and drinks: drops of blood are
  // pulled out of the air into its grooves... «...de arinsu!»
  'shalltear-bloodfallen': (s) => {
    const g = rig(s, s.p(s.fit(1.025, 0.832), -0.352, 0.217));
    g.scale.setScalar(s.fit(1.342, 1.147));
    const lance = new THREE.Group();
    g.add(lance);
    lance.rotation.z = -0.371;
    const hilt = parts(s, lance);
    const crimson = solidMat(s, '#9A0F30', { metal: 0.8, rough: 0.25, emissive: '#B0123A', emissiveIntensity: 0.5 });
    hilt.part(new THREE.ConeGeometry(0.129, 1.25, 28), crimson, [0, 0.625, 0]);
    const helix = (u: number, out: THREE.Vector3) => {
      const r = 0.129 * (1 - u) + 0.009;
      return out.set(Math.cos(u * TAU * 3) * r, u * 1.25, Math.sin(u * TAU * 3) * r);
    };
    const groove = glowMat(s, '#FF4A6A', { intensity: 1.08 });
    const path = Array.from({ length: 74 }, (_, i) => helix(i / 73, new THREE.Vector3()));
    hilt.part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), 97, 0.008, 5, false), groove.material, [0, 0, 0]);
    hilt.ring('*#E6E1EE', [0, 0, 0], 0.129, 0.021).rotation.x = Math.PI / 2;
    hilt.rod('#260917', [0, -0.364, 0], [0, 0, 0], 0.029);
    hilt.rod('*#B89954', [0, -0.372, 0], [0, -0.304, 0], 0.046, 0.028);
    hilt.ring('*#D6BE83', [0, -0.391, 0], 0.041, 0.009);
    const garnet = hilt.part(new THREE.OctahedronGeometry(0.064), '+#BF2248', [0, -0.083, 0]);
    const blades: THREE.Group[] = [];
    for (let j = 0; j < 6; j++) {
      const anchor = new THREE.Group();
      anchor.rotation.y = TAU * j / 6;
      lance.add(anchor);
      const petal = new THREE.Group();
      anchor.add(petal);
      petal.position.set(0, -0.041, 0.069);
      const leaf = hilt.cut('*#D69D9D', [0, 0.112, 0], [[0, 0], [-0.037, 0.083], [-0.028, 0.154], [0, 0.224], [0.028, 0.154], [0.037, 0.083]], 0.019, petal);
      leaf.scale.x = 1.117;
      hilt.rod('#A90C36', [0, 0.041, 0.017], [0, 0.186, 0.017], 0.018, 0.001, petal);
      petal.rotation.x = 0.252;
      s.tl.to(petal.rotation, { x: 1.444, duration: 0.196, ease: 'back.out(1.63)' }, 0.113 + 0.013 * j);
      blades.push(petal);
    }
    const base = g.position.clone();
    const ax = s.up.clone().multiplyScalar(Math.cos(0.371)).addScaledVector(s.right, -Math.sin(0.371));
    s.tl.fromTo(g.position, { x: base.x - ax.x * 0.961, y: base.y - ax.y * 0.961, z: base.z - ax.z * 0.961 },
      { x: base.x, y: base.y, z: base.z, duration: 0.168, ease: 'power4.out', immediateRender: true }, 0);
    s.tl.to(lance.rotation, { z: 0.167, duration: 0.173, ease: 'power2.out' }, 0);
    s.tl.to(lance.rotation, { y: s.ctx.sm.rig.calm ? -1.67 : -TAU, z: -0.139, duration: 0.531, ease: 'sine.inOut' }, 0.19);
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.36, rate: 1.15 }));
    s.at(0.17, () => glint(s, worldOf(lance, 0, 1.25, 0), { color: '#FFD0DA', size: 0.44 }));
    const blood = solidMat(s, '#BE1137', { metal: 0.29, rough: 0.15, emissive: '#82001C', emissiveIntensity: 0.87 });
    const clot = new THREE.Group();
    g.add(clot);
    for (let i = 0; i < 9; i++) {
      const a = i * TAU / 9;
      const t = 0.132 + i * 0.018;
      const start = new THREE.Vector3(s.fit(0.659, 0.457) * Math.cos(a) - 0.166, 0.653 + 0.633 * Math.sin(a), 0.066);
      const drop = hilt.part(new THREE.SphereGeometry(0.032, 12, 9), blood, [start.x, start.y, start.z], clot);
      popIn(s, drop, t, 0.088);
      const h = 0.534 + (i % 3) * 0.176;
      const end = new THREE.Vector3();
      const f = { u: 0 };
      s.tl.to(f, { u: 1, duration: 0.458, ease: 'none', onUpdate: () => {
        const slide = Math.max(0, (f.u - 0.471) / 0.529);
        helix(h * (1 - slide), end).applyQuaternion(lance.quaternion);
        const u = Math.min(1, f.u / 0.471);
        drop.position.lerpVectors(start, end, u * u);
        drop.position.y += (1 - u) * u * 0.439;
        drop.scale.y = 1.74 - 0.61 * slide;
        drop.rotation.z = a - 0.83;
      } }, t + 0.071);
      let stop: ((fade?: number) => void) | undefined;
      s.at(t + 0.145, () => { stop = s.fx.trail(drop, { color: '#B5093D', width: 0.023, length: 10 }); });
      s.at(t + 0.529, () => {
        drop.visible = false;
        stop?.(0.107);
        garnet.scale.multiplyScalar(1.083);
      });
    }
    blades.forEach((petal, i) => s.tl.to(petal.rotation, { x: 2.757, duration: 0.1, ease: 'sine.in' }, 0.723 + i * 0.01));
    s.tl.to(groove.intensity, { value: 3.64, duration: 0.221, ease: 'power2.out' }, 0.421);
    s.tl.to(crimson, { emissiveIntensity: 1.41, duration: 0.158, yoyo: true, repeat: 1 }, 0.472);
    s.at(0.811, () => {
      const p = garnet.getWorldPosition(new THREE.Vector3());
      glint(s, p, { color: '#FF7E98', size: 0.482 });
      s.fx.light(p, { color: '#FF2A4A', intensity: 8, duration: 0.254 });
      s.fx.sfx('synergy_link', { volume: 0.3, rate: 0.75 });
    });
    word(s, '...de arinsu!', { t: 0.5, w: 1.1, at: s.p(-0.85, 1.05, 0.05), font: 'serif', italic: true, fill: '#E6E1EE', stroke: '#B0123A', hold: 0.4 });
    s.drop(g, 0.96, 0.2);
  },

  // Beru — the shadow ant-king rises: four veined insect wings thrum behind the slab, his burning eyes open over it,
  // two claw strokes rake an X... and he kneels: «MIO RE.»
  beru: (s) => {
    const veins = canvasTex(s, drawInsectWing('rgba(142,91,255,0.28)', '#B48CFF'), 256, 0.42);
    const calm = s.ctx.sm.rig.calm;
    for (const d of [-1, 1]) {
      const m = miniature(s, s.p(0.319 * d, 0.196, -0.371));
      m.carrier.scale.x = d * s.fit(1.057, 0.783);
      for (let j = 0; j < 2; j++) {
        const pivot = new THREE.Group();
        m.pivot.add(pivot);
        pivot.position.set(0, j ? -0.087 : 0.187, -0.07 * j);
        const length = j ? 1.097 : 1.295;
        const geo = new THREE.PlaneGeometry(length, 0.513, 15, 5);
        const pos = geo.getAttribute('position') as THREE.BufferAttribute;
        pos.setUsage(THREE.DynamicDrawUsage);
        const wing = m.part(geo, spriteMat(s, veins, { blend: 'alpha' }), [0.466 * length, 0, 0], pivot);
        wing.renderOrder = 17;
        wing.frustumCulled = false;
        const motion = { t: 0 };
        const stroke = () => {
          const phase = motion.t * (calm ? 7 : 34) - j * 0.827;
          const mag = calm ? 0.36 : 1;
          pivot.rotation.set(0.287 * Math.cos(phase) * mag, 0.586 * Math.sin(phase) * mag, (j ? -0.363 : 0.559) + 0.204 * mag * Math.sin(phase + 0.911), 'ZYX');
          for (let i = 0; i < pos.count; i++) {
            const u = (i % 16) / 15;
            pos.setZ(i, mag * u * u * (0.117 + Math.floor(i / 16) * 0.028) * Math.sin(phase - 2.71 * u));
          }
          pos.needsUpdate = true;
        };
        stroke();
        s.tl.to(motion, { t: 0.727, duration: 0.868, ease: 'power1.out', onUpdate: stroke }, 0.014 + j * 0.021);
      }
      m.show(0.009, 0.864, 0.162);
      s.tl.to(m.pivot.rotation, { z: -0.812, y: 0.551, duration: 0.253, ease: 'sine.inOut' }, 0.579);
      const arm = miniature(s, s.p(d * s.fit(1.047, 0.782), 0.065, 0.055));
      const chitin = '*#211A38', dark = '*#4F3276';
      arm.carrier.scale.set(d * s.fit(1, 0.807), s.fit(1, 0.896), 1);
      const fist = arm.pivot;
      arm.ball(chitin, [0, -0.059, 0], [0.163, 0.209, 0.153]);
      for (let k = 0; k < 3; k++) {
        arm.part(new THREE.OctahedronGeometry(0.16), k === 1 ? dark : chitin, [0, -0.221 - k * 0.151, -0.039 * k]).scale.y = 1.521;
        arm.rod('+#8750D9', [-0.069, -0.233 - k * 0.15, 0.069 - 0.045 * k], [0.089, -0.287 - k * 0.15, 0.037 - 0.047 * k], 0.009, 0.002);
      }
      const t = d > 0 ? 0.375 : 0.291;
      for (let i = -1; i <= 1; i++) {
        const claw = new THREE.Group();
        fist.add(claw);
        claw.position.set(i * 0.106, 0.061 - 0.045 * i * i, 0.066);
        arm.rod(dark, [0, 0, 0], [0, 0.216, 0.046], 0.068, 0.031, claw);
        arm.rod(chitin, [0, 0.212, 0.046], [-0.101, 0.458, 0.121], 0.036, 0.001, claw);
        arm.rod('+#D1A5FF', [-0.021, 0.212, 0.069], [-0.101, 0.458, 0.121], 0.011, 0.003, claw);
        const tip = new THREE.Group();
        tip.position.set(-0.101, 0.458, 0.121);
        claw.add(tip);
        let stop: ((fade?: number) => void) | undefined;
        s.at(t - 0.025, () => { stop = s.fx.trail(tip, { color: '#A474F9', width: 0.036, length: 10 }); });
        s.at(t + 0.168, () => stop?.(0.118));
        s.tl.fromTo(claw.rotation, { x: 0.892, z: -0.043 * i }, { x: 0.034, z: -0.361 * i, duration: 0.128 }, t - 0.136);
        s.tl.to(claw.rotation, { x: 1.494, z: -0.127 * i, duration: 0.196, ease: 'power2.inOut' }, t + 0.132 + 0.018 * i);
      }
      arm.show(t - 0.187, 0.815, 0.154);
      fist.rotation.z = -0.419;
      s.tl.to(fist.rotation, { z: 1.511, x: -0.628, duration: 0.171, ease: 'power2.inOut' }, t - 0.05);
      s.tl.to(fist.position, { x: -0.143, y: -0.368, duration: 0.173, ease: 'power2.inOut' }, t - 0.05);
      s.tl.to(fist.position, { y: -0.614, x: 0.012, duration: 0.14, ease: 'power2.in' }, t + 0.144);
      s.tl.to(fist.rotation, { z: -0.237, x: 0.475, duration: 0.199, ease: 'power1.out' }, t + 0.119);
    }
    s.fx.sfx('mythic_wings', { volume: 0.3, rate: 1.9 });
    s.at(0.1, () => s.fx.light(s.p(0, 1.33, -0.48), { color: '#8E5BFF', intensity: 3.45, duration: 0.5 }));
    ([[-0.75, -0.47], [0.75, 0.47]] as const).forEach(([a, x], i) =>
      s.at(0.3 + i * 0.07, () => {
        const at = s.p(x, 0.08, -0.32);
        s.fx.slash(at, { color: '#B48CFF', angle: i ? a : a + Math.PI, length: 1.69, width: 0.055, duration: 0.2, intensity: 2.4, facing: 'camera', curve: 0.18 });
        sparks(s, at, { color: ['#E6D8FF', '#8E5BFF'], count: 10, speed: [2, 4.5] });
        if (!i) s.fx.sfx('vfx_slash', { volume: 0.38, rate: 1.4 });
      }),
    );
    word(s, 'MIO RE.', { t: 0.56, w: 0.85, at: s.p(0, -1.0, 0.35), fill: '#E6D8FF', stroke: '#151018', hold: 0.42, font: 'syne', weight: 800 });
    s.at(0.56, () => smoke(s, floorPt(s, 0, 0.3, 0.05), { color: ['#151018', '#2A1A40'], count: 8, spread: 0.4, opacity: [0.3, 0.45] }));
  },

  // Meliodas — a fireball comes screaming at him, a golden hexagon catches it — FULL COUNTER — and sends it back twice as
  // big, to burst against the far dark.
  meliodas: (s) => {
    const ball = s.fx.add(new THREE.Group());
    const core = glowMat(s, '#FF7A2A', { intensity: 3.2, fresnel: true });
    prop(s, new THREE.IcosahedronGeometry(0.11, 2), core.material, undefined, ball);
    const x = s.fit(-0.944, -0.812);
    const catchAt = s.p(x, 0.09, 0.219);
    const weapon = miniature(s, catchAt);
    const edge = new THREE.Group();
    const jade = '*#639564', brass = '*#E0AC4B';
    weapon.cut('*#ECDFB3', [0, 0.462, 0], [[0, 0], [-0.111, 0.13], [-0.089, 0.64], [0, 0.924], [0.071, 0.73], [0.104, 0.107]], 0.047, edge);
    weapon.cut(jade, [-0.014, 0.461, 0.031], [[0, 0], [-0.063, 0.069], [-0.044, 0.542], [0, 0.759], [0.041, 0.591], [0.049, 0.062]], 0.009, edge);
    for (let j = 0; j < 5; j++) {
      const y = 0.142 + j * 0.105;
      weapon.rod('#1C3027', [-0.058, y, 0.049], [0.041, y + 0.062, 0.049], 0.014, 0.009, edge);
    }
    weapon.rod('#542021', [0, -0.455, 0], [0, 0, 0], 0.046, 0.046, edge);
    for (let i = 0; i < 7; i++)
      weapon.ring('#9A3423', [0, -0.407 + 0.056 * i, 0], 0.048, 0.012, edge).rotation.x = 1.327;
    for (const d of [-1, 1]) {
      weapon.rod(brass, [0, 0, 0], [d * 0.149, 0.051, 0], 0.048, 0.036, edge);
      weapon.rod(brass, [d * 0.149, 0.051, 0], [d * 0.228, 0.015, 0], 0.036, 0.009, edge);
      weapon.rod(brass, [d * 0.041, -0.411, 0], [d * 0.096, -0.532, 0], 0.026, 0.006, edge);
    }
    weapon.ring(brass, [0, 0.018, 0.046], 0.083, 0.017, edge);
    weapon.ball('*#D02A42', [0, 0.018, 0.047], [0.069, 0.067, 0.033], edge);
    weapon.ball(brass, [0, -0.478, 0], [0.076, 0.08, 0.068], edge);
    const wrist = makeHand(s, edge, '#E2B084', '#EBD1BC');
    wrist.root.position.set(-0.023, -0.216, -0.081);
    wrist.root.rotation.z = -1.571;
    wrist.pose(0.933, 0.042, 0.862);
    weapon.rod('#F0EAD3', [-0.174, -0.213, -0.089], [-0.514, -0.297, -0.247], 0.117, 0.167, edge);
    weapon.pivot.rotation.set(0.113, 1.193, -0.517, 'ZYX');
    weapon.show(0, 0.841, 0.141);
    s.tl.to(weapon.pivot.rotation, { z: 0.357, y: 0.056, x: 0.023, duration: 0.203, ease: 'power1.inOut' }, 0.017);
    s.tl.to(weapon.pivot.rotation, { z: 0.219, duration: 0.046, ease: 'power2.out' }, 0.22);
    s.tl.to(weapon.pivot.rotation, { z: 0.499, duration: 0.044, ease: 'power1.in' }, 0.266);
    const tip = new THREE.Group();
    tip.position.set(0, 0.929, 0);
    edge.add(tip);
    const swing = new THREE.Group();
    weapon.pivot.add(swing);
    swing.position.y = -0.819;
    edge.position.y = 0.208;
    swing.add(edge);
    let sweep: ((fade?: number) => void) | undefined;
    s.at(0.3, () => { sweep = s.fx.trail(tip, { color: '#F9D259', width: 0.061, length: 10 }); });
    s.tl.to(swing.rotation, { z: -1.741, duration: 0.184, ease: 'power3.out' }, 0.302);
    s.tl.to(swing.rotation, { z: -0.389, duration: 0.317, ease: 'sine.inOut' }, 0.543);
    s.at(0.526, () => sweep?.(0.184));
    const guard = miniature(s, catchAt);
    for (let j = 0; j < 6; j++) {
      const hinge = new THREE.Group();
      guard.pivot.add(hinge);
      hinge.rotation.z = j * TAU / 6;
      const plate = guard.cut(brass, [0, 0.31, 0], [[-0.177, 0], [-0.147, 0.05], [0, 0.093], [0.147, 0.05], [0.177, 0]], 0.031, hinge);
      s.tl.to(plate.position, { y: 0.622, z: 0.139, duration: 0.144, ease: 'power1.out' }, 0.311);
      s.tl.to(plate.rotation, { x: 2.814, duration: 0.184 }, 0.309);
    }
    guard.show(0.109, 0.351, 0.112);
    s.tl.to(guard.pivot.rotation, { z: Math.PI / 3, duration: 0.264, ease: 'power2.inOut' }, 0.169);
    fly(s, ball, { from: s.p(-2.3, 0.45, 0.1), to: catchAt, t: 0, dur: 0.22, ease: 'power1.in', trail: { color: '#FF7A2A', width: 0.09, length: 12, intensity: 2 } });
    s.at(0.02, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.9 }));
    emblem(s, drawHexCounter, { t: 0.2, at: catchAt, w: 0.75, px: 256, blend: 'add', hold: 0.18, pop: 0.06, ease: 'power4.out' });
    s.at(0.22, () => {
      s.fx.hitStop(0.05);
      s.fx.shockwave(catchAt, { color: '#F2D16B', radius: 0.9, duration: 0.3, facing: 'camera', intensity: 2.6, thickness: 0.06 });
      sparks(s, catchAt, { color: ['#FFF2C0', '#F2D16B'], count: 16, speed: [2, 5] });
      s.fx.flash('#FFE7A0', 0.12, 0.18);
      core.color.value.set('#FFD34A');
    });
    word(s, 'FULL COUNTER!', { t: 0.24, w: 1.4, where: 'above', fill: '#F2D16B', stroke: '#16151A', skew: -0.1, hold: 0.45 });
    s.tl.to(ball.scale, { x: 1.9, y: 1.9, z: 1.9, duration: 0.08, ease: 'power2.out' }, 0.26);
    const boom = s.p(s.fit(1.37, 0.954), 0.55, -0.476);
    moveTo(s, ball, boom, 0.3, 0.16, {
      ease: 'power2.in',
      trail: '#FFD34A',
      width: 0.092,
      onArrive: () => {
        ball.visible = false;
        s.fx.sphere(boom, { color: '#FF9A3A', radius: 0.511, duration: 0.394, grow: 0.089, intensity: 2.65 });
        s.fx.light(boom, { color: '#FF9A3A', intensity: 16, duration: 0.4, distance: 5 });
        sparks(s, boom, { color: ['#FFE7A0', '#FF7A2A'], count: 24, speed: [2.5, 6] });
        s.fx.shake(0.16);
        s.fx.sfx('mythic_explosion', { volume: 0.34, rate: 1.2 });
      },
    });
    s.drop(ball, 0.5, 0.02);
  },

  // Jeanne — the Umbran clock turns behind her shoulder, Witch Time stops the world for a heartbeat, then Bullet
  // Climax: her four guns spin a ring of muzzle flashes all round the slab.
  jeanne: (s) => {
    emblem(s, drawUmbran, { t: 0, at: s.p(-0.95, 0.5, -0.3), w: 1.0, px: 384, blend: 'alpha', hold: 0.6, pop: 0.2, spin: 0.9, ease: 'power2.out' });
    s.at(0.04, () => {
      s.fx.hitStop(0.05);
      s.fx.shockwave(s.center, { color: '#E8E8EC', radius: 1.6, duration: 0.4, facing: 'camera', intensity: 2, thickness: 0.015 });
      s.fx.sfx('mythic_timestop', { volume: 0.3, rate: 1.6 });
    });
    // Each flash is attached to one moving barrel. The orbital motion
    // pauses with the dial, then the four slides kick back independently.
    const quartet = rig(s, s.p(0, 0, -0.212));
    const details = parts(s, quartet);
    const guns = Array.from({ length: 4 }, (_, i) => {
      const swivel = new THREE.Group();
      const receiver = new THREE.Group();
      quartet.add(swivel);
      swivel.add(receiver);
      details.box('*#C3BEAD', [0.063, 0.018, 0], [0.451, 0.112, 0.084], receiver);
      details.box('#D52E44', [0.036, 0.053, 0.049], [0.414, 0.043, 0.018], receiver);
      details.rod('*#B6A37B', [-0.072, -0.002, 0], [-0.134, -0.215, 0], 0.062, 0.044, receiver);
      details.rod('*#2F283A', [0.251, 0.022, 0], [0.339, 0.022, 0], 0.044, 0.043, receiver);
      details.ring('*#FFCE85', [0.061, -0.063, 0], 0.061, 0.012, receiver);
      details.ring('*#FFBF55', [-0.085, 0.028, 0.067], 0.054, 0.011, receiver);
      details.ball('#812A61', [-0.085, 0.028, 0.069], [0.042, 0.042, 0.021], receiver);
      details.rod('#EA3156', [-0.131, -0.211, 0], [-0.22, -0.277, 0], 0.029, 0.006, receiver);
      popIn(s, receiver, 0.072 + 0.018 * i, 0.132);
      const mark = { angle: 0.265 + i * TAU / 4 };
      const turn = () => {
        swivel.position.set(0.989 * Math.cos(mark.angle), 1.084 * Math.sin(mark.angle), 0);
        swivel.rotation.z = mark.angle;
      };
      turn();
      s.tl.to(mark, { angle: mark.angle + (s.ctx.sm.rig.calm ? 0.68 : 4.457), duration: 0.669, ease: 'sine.inOut', onUpdate: turn }, 0.125);
      return receiver;
    });
    const fire = propSound(s, 'pistol');
    const pitches = [3, -1, 0, 5];
    for (let i = 0; i < 12; i++) {
      const t = 0.177 + i * 0.039;
      const gun = guns[i % 4];
      s.at(t, () => {
        const at = worldOf(gun, 0.344, 0.023, 0);
        // Keep the room in the last report, clear the air between volleys.
        fire(at, pitches[i % 4]!, i % 4 === 0 ? 0.24 : 0.18, i === 11 ? undefined : 0.116);
        const dir = at.clone().sub(worldOf(gun)).normalize();
        glint(s, at, { color: '#FFE2B0', size: 0.26, life: 0.12 });
        sparks(s, at, { dir, cone: 0.3, count: 5, speed: [4, 8], color: ['#FFE2B0', '#C8102E'], gravity: 1 });
        streaks(s, at, dir, { count: 2, spread: 0.02, color: ['#FFFFFF', '#FFE2B0'] });
        if (i % 3 === 0) s.fx.light(at, { color: '#FFB070', intensity: 5, duration: 0.12, distance: 3 });
      });
      s.tl.to(gun.position, { x: -0.075, duration: 0.054, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
    }
    s.drop(quartet, 0.719, 0.184);
    s.at(0.16, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 2.1 }));
    s.at(0.56, () => smoke(s, s.center, { color: ['#6A6266', '#4A4448'], count: 7, spread: 0.7, size: [0.15, 0.25] }));
  },

  // Alucard — he comes apart into mist and a flight of bats, and his Sword Familiar floats up beside him, turns point
  // down and drives itself into the stone.
  'alucard-castlevania': (s) => {
    smoke(s, s.p(0, -0.1, 0), { color: ['#C9C2D8', '#8E86A6'], count: 14, spread: 0.85, size: [0.25, 0.4], opacity: [0.2, 0.32] });
    const coat = miniature(s, s.p(0, 0.488, -0.293));
    for (const d of [-1, 1]) {
      const collar = new THREE.Group();
      coat.pivot.add(collar);
      collar.position.x = d * 0.312;
      collar.scale.x = d;
      coat.cut('#261F32', [0.254, 0.079, 0], [[0, -0.151], [0.216, 0.377], [0.49, 0.193], [0.502, -0.106], [0.237, -0.197]], 0.072, collar);
      coat.rod('*#B78D53', [0, -0.178, 0.073], [0.221, 0.357, 0.073], 0.027, 0.009, collar);
      coat.ring('*#D4AB51', [0.209, -0.053, 0.121], 0.074, 0.013, collar);
      const cape = drape(s.ctx, s.tl, 0, 73, 0.961, 1.337, (c, w, h) => {
        c.fillStyle = '#2B1630'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#63182B'; c.fillRect(w * 0.12, 0, w * 0.813, h);
        for (const u of [0.082, 0.879, 0.921]) {
          c.fillStyle = '#DBAD65'; c.fillRect(u * w, 0, 6, h);
        }
        for (let j = 0; j < 9; j++) {
          const y = h * (0.117 + j * 0.1);
          c.beginPath(); c.arc(0.146 * w, y, 5, 0, TAU); c.fill();
        }
      }, 0.53, 0.371);
      cape.position.set(0.281, -0.02, -0.039);
      collar.add(cape);
      s.tl.fromTo(collar.rotation, { z: d * 0.374 }, { z: -d * 0.237, y: -d * 0.161, duration: 0.221 }, 0.037);
      s.tl.to(collar.position, { x: d * 1.649, y: 0.354, z: -0.786, duration: 0.324, ease: 'power1.in' }, 0.189);
      s.tl.to(collar.rotation, { z: d * 1.09, y: d * 1.561, duration: 0.267 }, 0.27);
    }
    coat.show(0, 0.307, 0.112);
    for (let i = 0; i < 7; i++) {
      const d = i % 2 ? 1 : -1;
      const t = 0.084 + i * 0.034;
      const start = s.p(0.483 * d, 0.443 - 0.158 * i, -0.083);
      const b = miniature(s, start);
      b.carrier.scale.setScalar(0.916 + (i % 3) * 0.124);
      b.ball('#1C1526', [0, 0, 0], [0.043, 0.064, 0.048]);
      b.ball('#292539', [0, 0.039, 0.031], [0.048, 0.037, 0.037]);
      for (const k of [-1, 1]) {
        b.rod('#181528', [0.024 * k, 0.059, 0.021], [0.049 * k, 0.102, 0.009], 0.022, 0.004);
        b.ball('+#ED2849', [0.021 * k, 0.048, 0.061], [0.008, 0.006, 0.005]);
        const wing = new THREE.Group();
        b.pivot.add(wing);
        wing.scale.x = k;
        b.cut('#2E172E', [0.136, 0.019, 0], [[0, 0.026], [0.082, 0.101], [0.193, 0.148], [0.271, 0.081], [0.215, 0.071], [0.166, -0.011],
          [0.132, 0.011], [0.081, -0.059], [0.053, -0.047], [0.008, -0.104]], 0.012, wing);
        b.rod('#BF9785', [0, 0.031, 0.01], [0.179, 0.128, 0.01], 0.01, 0.005, wing);
        b.rod('#7C3950', [0.068, 0.067, 0.008], [0.155, -0.011, 0.01], 0.006, 0.002, wing);
        s.tl.fromTo(wing.rotation, { y: k * -0.512, z: k * 0.353 }, { y: k * 0.939, z: k * -0.69, duration: 0.053 + 0.006 * (i % 4), repeat: 9, yoyo: true, ease: 'sine.inOut' }, t);
      }
      fly(s, b.carrier, { from: start, to: s.p(s.fit(1.471, 1.147) * d, 1.221 - i * 0.138, -0.336), arc: 0.331 - i * 0.138,
        t, dur: 0.366, ease: 'sine.out' });
      const back = s.p(d * 0.639, 1.511, 0.171);
      s.tl.to(b.carrier.position, { x: back.x, y: back.y, z: back.z, duration: 0.249, ease: 'power1.in' }, t + 0.366);
      s.tl.to(b.pivot.rotation, { z: d * 1.232, y: d * 0.756, duration: 0.309, ease: 'sine.inOut' }, t + 0.183);
      b.show(t, t + 0.467, 0.094);
    }
    const omen = emblem(s, drawBat('#14080C', '#E9E0C9'), { w: 0.741, aspect: 0.75, t: 0.404, at: s.p(0, 1.101, -0.427), hold: 0.191, pop: 0.133, blend: 'alpha' });
    s.tl.to(omen.mesh.rotation, { y: Math.PI, duration: 0.339, ease: 'power2.inOut' }, 0.589);
    s.fx.sfx('mythic_wings', { volume: 0.34, rate: 1.4 });

    const mount = rig(s);
    const sw = new THREE.Group();
    mount.add(sw);
    const steel = solidMat(s, '#D8DCE6', { metal: 0.95, rough: 0.15, emissive: '#3A4A7A', emissiveIntensity: 0.6 });
    prop(s, new THREE.BoxGeometry(0.05, 0.62, 0.012), steel, [0, -0.31, 0], sw);
    prop(s, new THREE.ConeGeometry(0.025, 0.08, 4), steel, [0, -0.66, 0], sw).rotation.x = Math.PI;
    prop(s, new THREE.BoxGeometry(0.2, 0.03, 0.03), solidMat(s, '#C9A44C', { metal: 0.9, rough: 0.3 }), [0, 0, 0], sw);
    prop(s, new THREE.CylinderGeometry(0.016, 0.016, 0.14, 8), solidMat(s, '#7A1324', { metal: 0.2, rough: 0.6 }), [0, 0.08, 0], sw);
    const familiar = parts(s, sw);
    familiar.rod('+#BBD3FF', [0, -0.04, 0.01], [0, -0.61, 0.01], 0.005, 0.001);
    familiar.ball('*#D6B665', [0, 0.15, 0], [0.037, 0.044, 0.037]);
    familiar.ring('*#D4AB56', [0, 0, 0.02], 0.045, 0.009);
    familiar.ball('*#AC1928', [0, 0, 0.02], [0.037, 0.037, 0.024]);
    for (const k of [-1, 1]) familiar.rod('*#EBBC5F', [0.083 * k, 0, 0], [0.158 * k, -0.054, 0], 0.023, 0.002);
    for (let j = 0; j < 6; j++) {
      const a = j * TAU / 6;
      familiar.rod('*#D6B665', [0.061 * Math.cos(a), 0.061 * Math.sin(a), 0.039], [0.035 * Math.cos(a), 0.035 * Math.sin(a), 0.04], 0.009, 0.006);
    }
    const hover = s.p(s.fit(0.977, 0.812), 0.798, 0.166);
    mount.position.copy(hover);
    sw.rotation.z = Math.PI;
    const length = 1.917;
    popIn(s, sw, 0.093, 0.169, length);
    s.tl.to(sw.rotation, { z: TAU, duration: 0.275, ease: 'back.out(1.21)' }, 0.114);
    s.at(0.16, () => motes(s, hover, { color: ['#CFE0FF', '#E9E0C9'], count: 12, spread: 0.25 }));
    const hit = floorPt(s, 0.78, 0.35, 0.02);
    moveTo(s, mount, hit.clone().addScaledVector(s.up, 0.69 * length), 0.436, 0.104, {
      ease: 'power3.in',
      trail: '#CFE0FF',
      width: 0.05,
      onArrive: () => {
        sparks(s, hit, { color: ['#FFFFFF', '#CFE0FF'], count: 16, speed: [1.5, 4] });
        s.fx.shockwave(hit, { color: '#CFE0FF', radius: 0.45, duration: 0.3, facing: 'y', intensity: 2, thickness: 0.1 });
        s.fx.sfx('mythic_sword_draw', { volume: 0.36, rate: 0.9 });
      },
    });
    s.tl.to(sw.rotation, { y: 0.147, duration: 0.057, yoyo: true, repeat: 3 }, 0.54);
    s.drop(mount, 0.924, 0.2);
  },

  // Badeline — "Part of Me": a chase of purple after-images dashes round the slab, each one a step behind the last,
  // and the leader flicks a shard of dark energy at you.
  badeline: (s) => {
    const tex = canvasTex(s, drawBadeline, 256);
    const path = [s.p(-1.3, -0.35, -0.3), s.p(-1.05, 0.6, -0.1), s.p(-0.15, 1.2, 0.1), s.p(0.85, 0.85, 0.25), s.p(1.15, -0.05, 0.3)];
    const ghosts = planes(s, tex, 5, 0.95, { blend: 'alpha', opacity: 0 });
    ghosts.forEach((g, i) => {
      g.obj.position.copy(path[i]!);
      const t0 = 0.02 + i * 0.06;
      s.tl.set(g.mat, { opacity: i === 4 ? 1 : 0.35 + i * 0.12 }, t0);
      popIn(s, g.obj, t0, 0.08, 1, 'power3.out');
      s.tl.to(g.mat, { opacity: 0, duration: 0.18 }, t0 + (i === 4 ? 0.48 : 0.14));
      s.drop(g.obj, t0 + 0.7, 0.02);
      s.at(t0, () => motes(s, path[i]!, { color: ['#E0294B', '#8E3BA8'], count: 4, spread: 0.12 }));
    });
    s.at(0.02, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.25 }));
    const shot = prop(s, new THREE.OctahedronGeometry(0.06), glowMat(s, '#FF4A8A', { intensity: 3 }).material);
    fly(s, shot, {
      from: s.p(1.05, 0.05, 0.32),
      to: s.p(0.3, -0.7, 0.6),
      t: 0.34,
      dur: 0.16,
      spin: [0, 0, 18],
      trail: { color: '#E0294B', width: 0.04 },
      onArrive: () => {
        shot.visible = false;
        sparks(s, s.p(0.3, -0.7, 0.6), { color: ['#FFB0C8', '#8E3BA8'], count: 12, speed: [1.5, 3.5] });
      },
    });
    s.drop(shot, 0.52, 0.02);
  },

  // Maliketh — the Rune of Destined Death burns over him in black and crimson, the Black Blade sweeps a dark arc, and
  // its phantom blades rain down into the stone around the pedestal.
  maliketh: (s) => {
    emblem(s, drawDestinedDeath, { t: 0, at: s.p(0, 1.25, 0.05), w: 0.5, aspect: 1.5, px: 256, blend: 'alpha', hold: 0.55, pop: 0.2 });
    s.at(0, () => {
      burst(s, { count: 20, at: s.p(0, 0.2, 0.1), spread: [0.8, 0.9, 0.2], velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 1] }, life: [0.6, 1], size: [0.03, 0.05], color: ['#0A0406', '#3A0A10'], gravity: -0.6, shape: 'ember', blend: 'alpha', intensity: [0.8, 1] });
      s.fx.light(s.p(0, 1.0, 0.2), { color: '#A3162B', intensity: 7, duration: 0.7 });
    });
    s.at(0.16, () => {
      const at = s.p(0.19, 0.04, -0.37);
      s.fx.slash(at, { color: '#FF3A4A', angle: 0.5, length: 2.4, width: 0.1, duration: 0.26, intensity: 3.4, facing: 'camera', curve: 0.45 });
      s.fx.slash(at, { color: '#2A0408', angle: 0.5, length: 2.2, width: 0.18, duration: 0.3, intensity: 1, facing: 'camera', curve: 0.47 });
      embers(s, at, { color: ['#FF3A4A', '#0A0406'], count: 16, spread: 0.6 });
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 0.7 });
    });
    const blade = solidMat(s, '#141014', { metal: 0.85, rough: 0.3, emissive: '#A3162B', emissiveIntensity: 0.8 });
    ([[-0.85, 0.35], [0.0, 0.62], [0.85, 0.35]] as const).forEach(([x, z], i) => {
      const hit = floorPt(s, x, z, 0.02);
      const from = hit.clone().setY(hit.y + 1.5).addScaledVector(s.right, x * 0.3);
      const dir = new THREE.Vector3().subVectors(hit, from).normalize();
      const b = s.fx.add(new THREE.Group());
      b.position.copy(from);
      b.quaternion.setFromUnitVectors(UP, dir.clone().negate());
      const phantom = parts(s, b);
      phantom.part(new THREE.ConeGeometry(0.092, 0.508, 5).rotateX(Math.PI), blade, [0, -0.293, 0]);
      const runes = new THREE.Group();
      b.add(runes);
      runes.rotation.z = Math.PI;
      phantom.cut('*#24131F', [0, 0.266, 0], [[-0.056, 0], [-0.129, 0.182], [-0.089, 0.17], [-0.101, 0.323],
        [-0.022, 0.541], [0.073, 0.367], [0.065, 0.297], [0.117, 0.366], [0.054, 0]], 0.043, runes);
      phantom.rod('+#CE1738', [0.021, 0, 0.097], [-0.031, -0.262, 0.051], 0.017, 0.007);
      phantom.rod('+#FF2938', [-0.031, -0.262, 0.051], [0.009, -0.529, 0.034], 0.01, 0.003);
      for (const d of [-1, 1]) {
        phantom.rod('*#B98148', [0.161 * d, -0.043, 0], [0, 0, 0], 0.007, 0.035);
        phantom.rod('*#B98148', [0.153 * d, -0.042, 0], [0.11 * d, -0.076, 0.011], 0.011, 0.003);
      }
      phantom.rod('*#503027', [0, 0, 0], [0, 0.158, 0], 0.024);
      phantom.part(new THREE.OctahedronGeometry(0.039), '*#AE8153', [0, 0.159, 0]);
      popIn(s, b, 0.239 + i * 0.052, 0.13);
      moveTo(s, b, hit.clone().addScaledVector(dir, -0.516), 0.44 + i * 0.05, 0.1, {
        ease: 'power3.in',
        trail: '#A3162B',
        width: 0.061,
        onArrive: () => {
          const pulse = new THREE.Vector3().subVectors(b.position, hit);
          s.fx.bolt(hit, hit.clone().addScaledVector(pulse, 1.231), { color: '#E33142', width: 0.013, jitter: 0.075, segments: 11, branches: 1, duration: 0.19, intensity: 1.846 });
          embers(s, hit, { color: ['#FF3A4A', '#2A0408'], count: 8, spread: 0.1 });
          s.fx.shockwave(hit, { color: '#A3162B', radius: 0.35, duration: 0.3, facing: 'y', intensity: 2, thickness: 0.12 });
          if (i === 2) {
            s.fx.shake(0.12);
            s.fx.sfx('clash_hit', { volume: 0.36, rate: 0.65 });
          }
        },
      });
      s.drop(b, 0.98, 0.2);
    });
  },

  // Hades — the Lord of the Dead's bident spins down and stakes the stone in a burst of Styx-red, his Helm of Darkness
  // leaves a hanging smoke... «NON C'È SCAMPO.»
  ade: (s) => {
    const bident = s.fx.add(new THREE.Group());
    const bronze = solidMat(s, '#3A2A22', { metal: 0.8, rough: 0.4 });
    const gold = solidMat(s, '#D4A537', { metal: 0.95, rough: 0.25, emissive: '#5A3A00' });
    prop(s, new THREE.CylinderGeometry(0.02, 0.02, 1.2, 8), bronze, [0, 0, 0], bident);
    prop(s, new THREE.BoxGeometry(0.24, 0.035, 0.035), gold, [0, -0.6, 0], bident);
    for (const sx of [-1, 1]) prop(s, new THREE.ConeGeometry(0.03, 0.26, 6), gold, [sx * 0.1, -0.74, 0], bident).rotation.x = Math.PI;
    prop(s, new THREE.SphereGeometry(0.04, 10, 8), gold, [0, 0.6, 0], bident);
    const styx = parts(s, bident);
    styx.ring('*#E6A935', [0, 0.58, 0], 0.067, 0.012);
    styx.ball('+#CE2536', [0, 0.6, 0.035], [0.04, 0.04, 0.03]);
    for (let j = 0; j < 5; j++) styx.rod('*#BC843D', [0, -0.35 + j * 0.13, 0], [0, -0.32 + j * 0.13, 0], 0.032);
    for (const k of [-1, 1]) styx.rod('+#DA1F32', [k * 0.1, -0.67, 0], [k * 0.17, -0.77, 0], 0.02, 0.001);
    const hit = floorPt(s, -0.8, 0.42, 0.0);
    const rest = hit.clone().setY(hit.y + 0.87 * 1.4);
    bident.scale.setScalar(1.4);
    bident.rotation.z = s.ctx.sm.rig.calm ? -0.32 : -Math.PI;
    fly(s, bident, { from: s.p(-1.6, 1.6, 0.0), to: rest, t: 0, dur: 0.24, arc: 0.1, ease: 'power2.in' });
    s.tl.to(bident.rotation, { z: 0, duration: 0.21, ease: 'power2.out' }, 0);
    s.tl.set(bident.rotation, { x: 0, y: 0, z: 0 }, 0.24);
    s.at(0.24, () => {
      s.fx.crack(hit, { color: '#FF2A2A', radius: 0.7, duration: 0.9, intensity: 4, scale: 3.5 });
      s.fx.shockwave(hit, { color: '#B3121B', radius: 1.2, duration: 0.42, facing: 'y', intensity: 2.6, thickness: 0.08 });
      s.fx.light(hit, { color: '#FF3A2A', intensity: 14, duration: 0.5, distance: 5 });
      embers(s, hit, { color: ['#FF6A3A', '#B3121B'], count: 18, spread: 0.3 });
      s.fx.shake(0.18);
      s.fx.sfx('clash_hit', { volume: 0.46, rate: 0.7 });
    });
    s.tl.to(bident.rotation, { z: 0.08, duration: 0.05, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.24);
    s.drop(bident, 0.98, 0.2);
    // The impact wakes three bloodstones. Each jaw shuts just before
    // the skull is swallowed by the red crystal at the top of the bident.
    const tip = new THREE.Group();
    tip.position.set(0, 0.602, 0.036);
    bident.add(tip);
    const ruby = styx.part(new THREE.OctahedronGeometry(0.109), '#AE1624', [0, 0, 0.025], tip);
    ruby.scale.set(0.48, 0.742, 0.571);
    for (const sign of [-1, 1]) {
      styx.rod('*#B47732', [0, 0.418, 0], [sign * 0.139, 0.719, 0], 0.034, 0.003);
      styx.rod('*#D6A444', [0, -0.432, 0], [sign * 0.124, -0.56, 0], 0.043, 0.016);
      styx.cut('*#E9B846', [sign * 0.102, -0.687, 0.013], [[0, 0.182], [sign * 0.068, 0.063],
        [0, -0.181], [-sign * 0.037, 0.018]], 0.036);
      styx.ball('#AA0929', [sign * 0.114, -0.611, 0.044], [0.026, 0.043, 0.026]);
    }
    const offset = s.fit(1.054, 0.949);
    for (let i = 0; i < 3; i++) {
      const t = 0.253 + i * 0.117;
      const start = floorPt(s, offset, -0.125 + i * 0.223);
      const spirit = miniature(s, start);
      spirit.ball('#DFCB9D', [0, 0.069, -0.014], [0.151, 0.144, 0.123]);
      spirit.box('#E3C797', [0, -0.039, 0], [0.219, 0.093, 0.143]);
      const jaw = new THREE.Group();
      jaw.position.set(0, -0.054, -0.05);
      spirit.pivot.add(jaw);
      spirit.ball('#BF985C', [0, -0.076, 0.127], [0.105, 0.037, 0.074], jaw);
      for (let k = -1; k < 2; k++) {
        spirit.box('#FFECBD', [k * 0.052, -0.046, 0.173], [0.035, 0.045, 0.027], jaw);
        spirit.box('#FFDEAC', [k * 0.052, -0.069, 0.083], [0.033, 0.046, 0.031]);
      }
      for (const sign of [-1, 1]) {
        spirit.ball('#3F2020', [0.065 * sign, 0.039, 0.088], [0.057, 0.063, 0.038]);
        spirit.ball('+#FF2824', [0.065 * sign, 0.039, 0.126], [0.024, 0.027, 0.013]);
        for (let j = 0; j < 3; j++) {
          const leaf = spirit.ball(j === 1 ? '#D52E26' : '*#E8AD45', [sign * (0.068 + j * 0.032), 0.193 - j * 0.044, 0.041], [0.029, 0.079, 0.022]);
          leaf.rotation.z = -sign * (0.476 + 0.19 * j);
        }
      }
      spirit.show(t, t + 0.439, 0.139);
      s.tl.to(jaw.rotation, { x: 0.641, duration: 0.128, ease: 'sine.inOut' }, t + 0.087);
      s.tl.to(jaw.rotation, { x: -0.144, duration: 0.062, ease: 'power3.in' }, t + 0.219);
      const p = { u: 0 };
      const target = new THREE.Vector3();
      s.tl.to(p, { u: 1, duration: 0.437, ease: 'sine.inOut', onUpdate: () => {
        const u = p.u;
        tip.getWorldPosition(target);
        spirit.carrier.position.lerpVectors(start, target, u ** 2).addScaledVector(s.up, Math.sin(Math.PI * u) * (1.531 - i * 0.134))
          .addScaledVector(s.toCam, -1.127 * Math.sin(Math.PI * u));
        spirit.pivot.rotation.set(0.166 * Math.cos(u * Math.PI), -u * 0.791, -0.266 + u * 0.63);
        spirit.carrier.scale.setScalar(1 - 0.974 * u ** 5);
      } }, t);
      s.at(t + 0.437, () => {
        const at = tip.getWorldPosition(new THREE.Vector3());
        glint(s, at, { color: '#FF4D18', size: 0.287 + 0.117 * i, life: 0.124 });
        embers(s, at, { color: ['#FF802F', '#C41228'], count: 8, spread: 0.153 });
        ruby.scale.multiplyScalar(1.227);
      });
    }
    s.at(0.34, () => {
      smoke(s, s.p(0.55, 0.55, 0.1), { color: ['#0E0A0A', '#2A1414'], count: 9, spread: 0.3, opacity: [0.35, 0.5] });
      glint(s, s.p(0.5, 0.8, 0.12), { color: '#D4A537', size: 0.36 });
      s.fx.sfx('mythic_rumble', { volume: 0.26, rate: 1.4 });
    });
    word(s, "NON C'È SCAMPO.", { t: 0.4, w: 1.45, where: 'below', font: 'serif', weight: 700, fill: '#D4A537', stroke: '#2A0608', hold: 0.45 });
  },
  // Riku — a Corridor of Darkness swirls open beside him, Way to the Dawn slides out of it into his hand, and three
  // Dark Firaga orbs scatter into the stone.
  riku: (s) => {
    const pc = s.p(-1.0, 0.2, -0.25);
    const portal = sprite(s, { draw: drawSpiral('#8E6BD0', '#3B1F5C'), w: 1.1, px: 384, at: pc, blend: 'alpha', opacity: 0 });
    s.tl.set(portal.mat, { opacity: 1 }, 0);
    s.tl.fromTo(portal.obj.scale, { x: 0.1, y: 0.1, z: 0.1 }, { x: 1, y: 1.25, z: 1, duration: 0.2, ease: 'back.out(1.8)', immediateRender: false }, 0);
    s.tl.to(portal.mesh.rotation, { z: -TAU * 1.5, duration: 0.9, ease: 'none' }, 0);
    s.tl.to(portal.obj.scale, { x: 0.05, y: 0.05, z: 0.05, duration: 0.2, ease: 'power3.in' }, 0.62);
    s.drop(portal.obj, 0.84, 0.02);
    s.fx.sfx('mythic_portal', { volume: 0.3, rate: 1.2 });

    const g = rig(s, pc);
    const kb = s.fx.add(new THREE.Group(), g);
    kb.rotation.z = 0.55;
    const silver = solidMat(s, '#C0C7D0', { metal: 0.95, rough: 0.2, emissive: '#CDE6FF', emissiveIntensity: 0.46 });
    prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.16, 8), solidMat(s, '#2A2A30', { metal: 0.4, rough: 0.6 }), [0, 0, 0], kb).rotation.z = Math.PI / 2;
    prop(s, new THREE.TorusGeometry(0.09, 0.012, 6, 20, Math.PI), solidMat(s, '#3A6AD0', { metal: 0.7, rough: 0.3 }), [0.08, 0, 0], kb).rotation.z = -Math.PI / 2;
    prop(s, new THREE.BoxGeometry(0.5, 0.028, 0.02), silver, [0.34, 0, 0], kb);
    const wing = solidMat(s, '#3B1F5C', { metal: 0.6, rough: 0.3, emissive: '#2A1450', emissiveIntensity: 0.7 });
    prop(s, new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.08, 0.16), new THREE.Vector2(0.02, 0.12), new THREE.Vector2(-0.04, 0.2), new THREE.Vector2(-0.06, 0.06)]), { depth: 0.015, bevelEnabled: false }), wing, [0.56, 0, -0.008], kb);
    prop(s, new THREE.SphereGeometry(0.022, 10, 8), glowMat(s, '#FFD34A', { intensity: 2.6 }).material, [0.58, 0.05, 0.01], kb);
    const facets = parts(s, kb);
    facets.cut('*#39467B', [0.348, -0.024, -0.009], [[0.08, 0.012], [0.48, 0.025], [0.588, 0.021], [0.25, -0.04], [0.204, -0.069], [0.128, -0.024]], 0.027);
    for (let i = 0; i < 4; i++) {
      const x = 0.079 + i * 0.039;
      const fin = facets.ball(i % 2 ? '#DEF3F8' : '#82C4E7', [x, 0.054 + 0.024 * i, 0.012], [0.117 - i * 0.015, 0.026, 0.016]);
      fin.rotation.z = -0.247 - i * 0.113;
      facets.rod('#955EBC', [x, -0.024, 0], [x - 0.06, -0.119 - i * 0.019, 0], 0.022, 0.004);
    }
    facets.ring('*#FFC85B', [0.119, 0, 0.041], 0.058, 0.01);
    facets.ball('#33C7E9', [0.119, 0, 0.053], [0.036, 0.044, 0.012]);
    for (let i = 0; i < 4; i++) facets.ring('*#A6BDE0', [-0.111 - i * 0.037, 0, 0], 0.02, 0.006).rotation.x = i % 2;
    facets.box('#72449B', [-0.274, 0, 0], [0.061, 0.061, 0.022]).rotation.z = 0.785;
    popIn(s, g, 0.12, 0.156, 2.094);
    const hand = s.p(-0.938, -0.341, 0.205);
    moveTo(s, g, hand, 0.14, 0.18, { ease: 'power3.out', trail: '#8E6BD0', width: 0.04 });
    s.tl.to(kb.rotation, { z: 1.714, duration: 0.241, ease: 'power2.out' }, 0.14);
    s.tl.to(kb.rotation, { z: 1.44, duration: 0.4, ease: 'sine.inOut' }, 0.4);
    s.at(0.34, () => glint(s, worldOf(kb, 0.58, 0.05, 0.02), { color: '#E6DCFF', size: 0.36 }));
    ([[-0.5, 0.6], [0.55, 0.62], [1.05, 0.2]] as const).forEach(([x, z], i) => {
      const orb = prop(s, new THREE.IcosahedronGeometry(0.121, 2), glowMat(s, '#7A3AE0', { intensity: 3, fresnel: true }).material);
      const hit = floorPt(s, x, z, 0.06);
      fly(s, orb, {
        from: s.p(-0.773, -0.36, 0.301),
        to: hit,
        t: 0.4 + i * 0.07,
        dur: 0.273,
        arc: 0.219,
        trail: { color: '#3B1F5C', width: 0.07, length: 10, intensity: 1.8 },
        onArrive: () => {
          orb.visible = false;
          burst(s, { count: 14, at: hit, spread: 0.08, velocity: { dir: [0, 1, 0], cone: 0.7, speed: [0.6, 1.8] }, life: [0.4, 0.7], size: [0.06, 0.1], endScale: 0.3, color: ['#7A3AE0', '#1A0A2A', '#C0A0FF'], gravity: -0.8, shape: 'ember', intensity: [1.8, 2.6] });
          s.fx.light(hit, { color: '#7A3AE0', intensity: 8, duration: 0.3 });
          if (!i) s.fx.sfx('vfx_flame', { volume: 0.3, rate: 1.3 });
        },
      });
      s.drop(orb, 0.42 + i * 0.07 + 0.28, 0.02);
    });
    s.drop(g, 0.96, 0.2);
  },

  // Dark Samus — Phazon crystals erupt from the stone round the pedestal, then her arm cannon charges a blue-white
  // phazon shot and lets it go.
  'dark-samus': (s) => {
    const ph = glowMat(s, '#3DE0FF', { intensity: 2.6 });
    const shell = solidMat(s, '#1A2A5A', { metal: 0.3, rough: 0.1, emissive: '#1A6AFF', emissiveIntensity: 0.6, opacity: 0.9 });
    ([[-0.9, 0.2, 0.3], [-0.6, 0.55, -0.4], [-0.15, 0.7, 0.2], [0.4, 0.66, -0.3], [0.85, 0.4, 0.4], [1.0, 0.0, -0.2]] as const).forEach(([x, z, lean], i) => {
      const at = floorPt(s, x, z, 0);
      const cr = s.fx.add(new THREE.Group());
      cr.position.copy(at);
      cr.rotation.set(lean * 0.6, s.rng() * TAU, lean);
      prop(s, new THREE.ConeGeometry(0.115, 0.405, 5), shell, [0, 0.18, 0], cr);
      prop(s, new THREE.ConeGeometry(0.064, 0.338, 5), ph.material, [0, 0.16, 0], cr);
      const crystal = parts(s, cr);
      for (const e of [-1, 1]) {
        crystal.rod('#4F62BD', [e * 0.048, 0, 0], [e * 0.156, 0.23 + 0.046 * e, 0.012], 0.061, 0.002);
        crystal.rod('+#54C2FA', [e * 0.088, 0, 0], [e * 0.048, 0.195, 0.004], 0.009, 0.001);
      }
      cr.scale.set(1, 0.001, 1);
      s.tl.to(cr.scale, { y: 1 + (i % 3) * 0.3, duration: 0.14, ease: 'back.out(2.4)' }, i * 0.03);
      s.at(i * 0.03, () => motes(s, at.clone().setY(at.y + 0.1), { color: ['#3DE0FF', '#FFFFFF'], count: 5, spread: 0.08 }));
      s.drop(cr, 0.92, 0.22);
    });
    s.at(0, () => {
      s.fx.sfx('mythic_charge', { volume: 0.32, rate: 1.3 });
      s.fx.light(floorPt(s, 0, 0.3, 0.3), { color: '#3DE0FF', intensity: 8, duration: 0.8, attack: 0.1 });
    });
    const barrel = rig(s, s.p(1.291, 0.234, 0.168));
    const arm = new THREE.Group();
    barrel.add(arm);
    arm.rotation.z = 0.86;
    const metal = parts(s, arm);
    metal.rod('*#202C54', [-0.81, 0, 0], [-0.122, 0, 0], 0.146, 0.102);
    metal.ball('*#2F4D83', [-0.741, 0, 0], [0.204, 0.193, 0.206]);
    metal.ring('+#34BDEE', [-0.732, 0, 0], 0.191, 0.017).rotation.y = Math.PI / 2;
    metal.rod('*#35538E', [-0.096, 0, 0], [0, 0, 0], 0.138, 0.172);
    metal.ring('+#43E1FF', [0, 0, 0], 0.164, 0.018).rotation.y = Math.PI / 2;
    metal.ring('*#0C1126', [-0.09, 0, 0], 0.141, 0.031).rotation.y = Math.PI / 2;
    for (let j = 0; j < 5; j++) {
      const fin = new THREE.Group();
      arm.add(fin);
      fin.rotation.x = j * TAU / 5;
      metal.rod('*#254177', [-0.673, 0.13, 0], [-0.102, 0.166, 0], 0.061, 0.013, fin);
      metal.rod('+#329DED', [-0.661, 0.193, 0], [-0.099, 0.186, 0], 0.012, 0.008, fin);
      s.tl.to(fin.rotation, { z: -0.115, duration: 0.24, ease: 'power2.inOut' }, 0.23);
      s.tl.to(fin.rotation, { z: 0.036, duration: 0.073, ease: 'power3.out' }, 0.501);
    }
    const gun = barrel.position.clone();
    popIn(s, barrel, 0.06, 0.163);
    s.tl.to(arm.position, { x: -0.083, y: -0.09, duration: 0.068, yoyo: true, repeat: 1 }, 0.5);
    s.drop(barrel, 0.829, 0.213);
    s.at(0.16, () => s.fx.sphere(gun, { color: '#7AEFFF', radius: 0.207, duration: 0.36, grow: 0.3, intensity: 2.43 }));
    s.at(0.16, () => burst(s, { count: 16, at: gun, spread: 0.45, velocity: { radial: [-1.6, -0.8] }, life: [0.2, 0.3], size: [0.015, 0.03], color: ['#3DE0FF', '#FFFFFF'], shape: 'spark', stretch: 0.05, intensity: [2, 3] }));
    s.at(0.5, () => {
      const to = s.p(2.779, 1.956, 0.177);
      s.fx.beam(gun, to, { color: '#5AE8FF', width: 0.12, duration: 0.3, intensity: 2.84, attack: 0.03 });
      s.fx.shockwave(gun, { color: '#BFF6FF', radius: 0.6, duration: 0.25, facing: 'camera', intensity: 2.4, thickness: 0.08 });
      s.fx.light(gun, { color: '#3DE0FF', intensity: 14, duration: 0.3, distance: 4 });
      s.fx.shake(0.12);
      s.fx.sfx('mythic_laser', { volume: 0.34, rate: 1.1 });
    });
  },

  // Reaper — Death Blossom: twin shotguns whirl round him spitting fire, «DIE! DIE! DIE!», and a soul globe drops at
  // his feet.
  reaper: (s) => {
    const iron = solidMat(s, '#464352', { metal: 0.8, rough: 0.4, emissive: '#605364', emissiveIntensity: 0.33 });
    const trim = solidMat(s, '#B3121D', { metal: 0.5, rough: 0.4, emissive: '#5A0008' });
    const guns = [-1, 1].map((side) => {
      const g = rig(s, s.p(side * s.fit(0.963, 0.861), 0.057, -0.141));
      const gun = s.fx.add(new THREE.Group(), g);
      prop(s, new THREE.BoxGeometry(0.26, 0.1, 0.06), iron, [0, 0, 0], gun);
      prop(s, new THREE.CylinderGeometry(0.028, 0.028, 0.32, 10), iron, [0.28, 0.02, 0], gun).rotation.z = Math.PI / 2;
      prop(s, new THREE.BoxGeometry(0.06, 0.12, 0.05), trim, [-0.08, -0.09, 0], gun);
      const slides = parts(s, gun);
      slides.rod('*#544D59', [0.083, -0.041, 0], [0.396, -0.041, 0], 0.035, 0.033);
      slides.box('*#2F3240', [0.269, -0.057, 0], [0.155, 0.077, 0.094]);
      slides.rod('*#B5A7AB', [0.392, 0.02, 0], [0.456, 0.02, 0], 0.046);
      slides.box('#B8ABA8', [0.043, 0.026, 0.035], [0.152, 0.027, 0.016]);
      slides.box('#FF473D', [-0.039, 0.044, 0.035], [0.117, 0.021, 0.016]);
      slides.ring('*#A17960', [-0.034, -0.072, 0], 0.041, 0.009);
      for (let i = 0; i < 4; i++) slides.box('#A53441', [0.207 + 0.034 * i, -0.059, 0.047], [0.014, 0.058, 0.011]).rotation.z = -0.31;
      const scale = s.fit(1.817, 1.481);
      gun.scale.set(side * scale, scale, scale);
      g.rotateY(side * s.fit(0, 0.598));
      popIn(s, g, 0, 0.12);
      s.tl.to(gun.rotation, { z: side * (s.ctx.sm.rig.calm ? -0.7 : -TAU + 0.31), duration: 0.63, ease: 'power1.inOut' }, 0.05);
      s.tl.to(gun.position, { y: side * 0.249, duration: 0.302, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.059);
      s.drop(g, 0.8, 0.15);
      return gun;
    });
    const fire = propSound(s, 'buckshot');
    for (let i = 0; i < 10; i++) {
      s.at(0.08 + i * 0.05, () => {
        const gun = guns[i % 2]!;
        const mz = worldOf(gun, 0.46, 0.02, 0);
        fire(mz, (i % 2 ? -2 : -4) + (i % 3), i < 2 || i > 7 ? 0.3 : 0.23, i >= 8 ? undefined : 0.16);
        const ctr = worldOf(gun, 0, 0, 0);
        const dir = mz.clone().sub(ctr).normalize();
        glint(s, mz, { color: '#FFD08A', size: 0.32, life: 0.1 });
        sparks(s, mz, { dir, cone: 0.35, count: 6, speed: [3, 7], color: ['#FFD08A', '#FF4A2A'], gravity: 1 });
        smoke(s, mz, { color: ['#1A0A0C', '#3A1014'], count: 2, spread: 0.05, size: [0.12, 0.2], opacity: [0.35, 0.5] });
      });
    }
    s.at(0.08, () => s.fx.sfx('clash_hit', { volume: 0.34, rate: 1.5 }));
    word(s, 'DIE! DIE! DIE!', { t: 0.12, w: 1.45, where: 'above', fill: '#F2EDE4', stroke: '#B3121D', skew: -0.1, hold: 0.45 });
    const orb = prop(s, new THREE.SphereGeometry(0.134, 16, 12), glowMat(s, '#FF3A4A', { intensity: 2.37, fresnel: true }).material);
    const land = floorPt(s, 0.386, 0.55, 0.15);
    fly(s, orb, { from: s.p(0.87, 0.11, 0.189), to: land, t: 0.62, dur: 0.22, arc: 0.12, ease: 'power2.in', onArrive: () => motes(s, land, { color: ['#FF3A4A', '#FFFFFF'], count: 10, spread: 0.08 }) });
    s.at(0.62, () => s.fx.sfx('mythic_void', { volume: 0.22, rate: 1.7 }));
    s.tl.to(orb.position, { y: land.y + 0.05, duration: 0.12, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.84);
    s.drop(orb, 1.08, 0.15);
  },

  // Goro Akechi — the Justice card spins up beside him and he crushes it: it shatters into blue flame, and the Black
  // Mask stares out of the fire. «PERSONA!»
  'goro-akechi': (s) => {
    const at = s.p(-0.95, 0.35, 0.3);
    // Each wedge retains its portion of the printed tarot as it fractures.
    const card = rig(s, at);
    const pivot = new THREE.Group();
    card.add(pivot);
    const tarot = parts(s, pivot);
    const ink = spriteMat(s, canvasTex(s, drawJustice, 384, 1.6), { blend: 'alpha' });
    const rim: Pt[] = [[0, 0], [0.46, 0], [1, 0], [1, 0.284], [1, 0.674], [1, 1], [0.61, 1], [0, 1], [0, 0.71], [0, 0.19]];
    const meet: Pt = [0.53, 0.431];
    rim.forEach((a, i) => {
      const b = rim[(i + 1) % rim.length];
      const x = (a[0] + b[0] + meet[0]) / 3, y = (a[1] + b[1] + meet[1]) / 3;
      const shape = new THREE.BufferGeometry();
      const p = [a, b, meet];
      shape.setAttribute('position', new THREE.Float32BufferAttribute(p.flatMap(([u, v]) => [(u - x) * 0.638, (v - y) * 1.021, 0]), 3));
      shape.setAttribute('uv', new THREE.Float32BufferAttribute(p.flat(), 2));
      const shard = tarot.part(shape, ink, [(x - 0.5) * 0.638, (y - 0.5) * 1.021, 0]);
      const t = 0.307 + 0.014 * (i % 3);
      s.tl.to(shard.position, { x: (x - 0.5) * 1.96, y: (y - 0.5) * 2.34, z: (i % 4) * 0.12, duration: 0.231, ease: 'power2.out' }, t);
      s.tl.to(shard.rotation, { x: i * 0.38, y: 1.08 + i * 0.28, z: (y - x) * 10, duration: 0.341, ease: 'power1.out' }, t);
      s.tl.to(shard.scale, { x: 0.001, y: 0.001, duration: 0.162, ease: 'power1.in' }, t + 0.111);
    });
    popIn(s, card, 0, 0.16);
    s.tl.fromTo(pivot.rotation, { y: -Math.PI }, { y: 0.173, duration: 0.296, ease: 'power2.out', immediateRender: false }, 0);
    s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.5 });
    s.at(0.32, () => {
      shards(s, at, { color: ['#F2ECE0', '#9FD8FF', '#2A6AFF'], count: 12, speed: [1.2, 3.2] });
      burst(s, { count: 16, at, spread: 0.12, velocity: { dir: [0, 1, 0], cone: 0.8, speed: [0.5, 1.6] }, life: [0.4, 0.7], size: [0.06, 0.1], endScale: 0.3, color: ['#2A6AFF', '#9FD8FF', '#FFFFFF'], gravity: -1, shape: 'ember', intensity: [2, 3] });
      s.fx.light(at, { color: '#2A6AFF', intensity: 12, duration: 0.4 });
      s.fx.sfx('mythic_glass', { volume: 0.32, rate: 1.2 });
    });
    s.drop(card, 0.532, 0.115);
    const mask = emblem(s, drawBlackMask, { t: 0.369, at: s.p(-1.029, 0.426, 0.182), w: 0.873, px: 384, blend: 'alpha', hold: 0.45, pop: 0.163 });
    s.tl.fromTo(mask.mesh.rotation, { z: 0.4, y: 1.07 }, { z: -0.143, y: -0.1, duration: 0.316, ease: 'power2.out' }, 0.363);
    word(s, 'PERSONA!', { t: 0.4, w: 1.1, where: 'above', fill: '#F2ECE0', stroke: '#E02B3A', skew: -0.15, hold: 0.42 });
  },

  // Midna — twilight motes rise off the stone, the Fused Shadow settles over her like a crown, and her hair twists into
  // a giant orange hand that snatches at the air.
  midna: (s) => {
    s.at(0, () => {
      flakes(s, floorPt(s, 0, 0.2, 0.05), { shape: 'square', color: ['#0A0A0C', '#1A1C20'], count: 22, spread: [1.1, 0.05, 0.6], dir: [0, 1, 0], cone: 0.3, speed: [0.4, 1.0], gravity: -0.5, size: [0.04, 0.07], life: [1.0, 1.3] });
      motes(s, floorPt(s, 0, 0.2, 0.2), { shape: 'square', color: ['#3FE0C8', '#2A9D8F'], count: 20, spread: [1.0, 0.2, 0.5], speed: [0.2, 0.6], gravity: -0.6 });
      s.fx.sfx('mythic_portal', { volume: 0.26, rate: 1.6 });
    });
    emblem(s, drawFusedShadow, { t: 0.06, at: s.p(0, 1.22, 0.05), w: 0.72, px: 256, blend: 'alpha', hold: 0.5, pop: 0.2 });
    s.at(0.08, () => s.fx.light(s.p(0, 1.1, 0.2), { color: '#2A9D8F', intensity: 7, duration: 0.6 }));
    const hand = rig(s, s.p(0.563, 0.907, -0.027));
    const palm = new THREE.Group();
    hand.add(palm);
    const hair = parts(s, palm);
    hair.ball('#FA8528', [0, 0.121, 0], [0.201, 0.196, 0.106]);
    for (let i = 0; i < 4; i++) {
      const finger = new THREE.Group(), tip = new THREE.Group();
      palm.add(finger);
      finger.add(tip);
      const len = 0.207 - 0.032 * Math.abs(i - 1.26);
      finger.position.set((i - 1.5) * 0.096, 0.227 - Math.abs(i - 1.5) * 0.029, 0.024);
      finger.rotation.z = -(i - 1.5) * 0.247;
      hair.rod('#FF9736', [0, 0, 0], [0, len, 0], 0.056, 0.041, finger);
      tip.position.set(0, len, 0);
      hair.ball('#FBB23F', [0, 0, 0], [0.043, 0.044, 0.044], tip);
      hair.rod('#FFA335', [0, 0, 0], [0, len * 1.16, 0], 0.044, 0.007, tip);
      const t = 0.403 + i * 0.015;
      s.tl.to(finger.rotation, { x: 1.44, z: -(i - 1.5) * 0.067, duration: 0.11, ease: 'power2.in' }, t);
      s.tl.to(tip.rotation, { x: 1.92, duration: 0.128, ease: 'power3.in' }, t);
      s.tl.to(finger.rotation, { x: 0.19, z: -(i - 1.5) * 0.17, duration: 0.247, ease: 'back.out(1.7)' }, t + 0.173);
      s.tl.to(tip.rotation, { x: 0.254, duration: 0.26, ease: 'power2.out' }, t + 0.185);
    }
    const thumb = new THREE.Group();
    palm.add(thumb);
    thumb.position.set(-0.109, 0.011, 0.039);
    hair.rod('#EC7128', [0, 0, 0], [-0.152, 0.131, 0.029], 0.069, 0.045, thumb);
    hair.rod('#FFA035', [-0.152, 0.131, 0.029], [-0.185, 0.261, 0.081], 0.045, 0.006, thumb);
    s.tl.to(thumb.rotation, { y: 1.662, z: -0.49, duration: 0.142, yoyo: true, repeat: 1 }, 0.429);
    popIn(s, hand, 0.106, 0.201);
    const reach = s.p(1.092, -0.114, 0.255);
    moveTo(s, hand, reach, 0.15, 0.298, { ease: 'power2.out' });
    s.tl.fromTo(palm.rotation, { z: -1.05 }, { z: -0.31, duration: 0.372, ease: 'power2.out' }, 0.106);
    s.tl.to(palm.rotation, { z: 0.381, y: -0.363, duration: 0.23, ease: 'power2.out' }, 0.52);
    const root = s.p(0.202, 1.091, -0.168), elbow = s.p(1.29, -1.03, -0.291);
    const bend = s.p(1.603, 0.943, -0.327);
    const coil = { a: 0, u: 0 };
    s.tl.to(coil, { u: 1, duration: 0.31, ease: 'power2.out' }, 0.111);
    s.tl.to(coil, { a: 7.61, duration: 0.83, ease: 'sine.inOut' }, 0.1);
    for (let i = 0; i < 3; i++) {
      const fiber = solidMat(s, ['#C65920', '#FE942D', '#FDBC49'][i], { metal: 0.12, rough: 0.72, emissive: '#F17F25', emissiveIntensity: 0.53 });
      const strand = rope(s, { n: 41, width: 0.097 - i * 0.014, mat: fiber, taper: 0.27, at: (f, out) => {
        const u = coil.u * f, v = 1 - u;
        const a = i * TAU / 3 + u * 13 + coil.a, r = Math.sin(Math.PI * u) * 0.068;
        out.copy(root).multiplyScalar(v ** 3).addScaledVector(bend, 3 * v * v * u).addScaledVector(elbow, 3 * v * u * u)
          .addScaledVector(hand.position, u ** 3).addScaledVector(s.right, Math.cos(a) * r).addScaledVector(s.toCam, Math.sin(a) * r);
      } });
      s.drop(strand, 0.9, 0.2);
    }
    s.at(0.5, () => {
      sparks(s, worldOf(hand, 0, 0.224, 0.117), { color: ['#FFB060', '#3FE0C8'], count: 12, speed: [1, 3] });
      s.fx.sfx('mythic_snap', { volume: 0.3, rate: 1.4 });
    });
    s.drop(hand, 0.9, 0.2);
  },

  // Davy Jones — tentacles coil up round the pedestal in a slap of sea-water, and the heart from the Dead Man's Chest
  // beats beside him: «TEMI LA MORTE?»
  'davy-jones': (s) => {
    // Two rows of cups follow the inner face of each curling arm. Their
    // instance count and the tube share a length parameter, even on skip.
    const spots: [number, number, number, number][] = [
      [-1.11, 0.16, -1, 0.742], [0.964, 0.132, 1, 1.327],
      [-0.623, 0.577, 1, 0.542], [0.684, 0.599, -1, 0.645],
      [-0.163, 0.808, -1, 0.287], [0.183, 0.773, 1, 0.398],
    ];
    spots.forEach(([x, z, curl, size], i) => {
      const arm = floorGroup(s, x, z);
      const points = [
        [0, -0.024], [0.089, 0.243], [0.252, 0.465], [0.318, 0.745],
        [0.261, 0.945], [0.102, 0.995], [0.012, 0.886], [0.103, 0.804], [0.178, 0.85],
      ].map(([dx, dy], j) => new THREE.Vector3(dx * curl * (0.32 + size * 0.68), dy * size, Math.sin(j * 0.74) * 0.145));
      const curve = new THREE.CatmullRomCurve3(points);
      const r = i < 2 ? 0.126 : 0.079;
      const shell = taperedTube(curve, 44, r, 9, 0.083);
      const flesh = solidMat(s, '#2B605E', { metal: 0.18, rough: 0.361, emissive: '#285054', emissiveIntensity: 0.75 });
      const tentacle = prop(s, shell, flesh, undefined, arm);
      const cups = s.fx.track(s.fx.add(new THREE.InstancedMesh(
        new THREE.TorusGeometry(1, 0.35, 5, 10),
        solidMat(s, '#A79263', { metal: 0.1, rough: 0.354, emissive: '#AC9263', emissiveIntensity: 0.65 }), 32), arm));
      cups.frustumCulled = false;
      const item = new THREE.Object3D();
      for (let j = 0; j < 32; j++) {
        const f = 0.055 + j * 0.028;
        const radius = r * (1 - 0.917 * Math.pow(f, 1.4));
        const normal = curve.getTangentAt(f).cross(new THREE.Vector3(0, 0, 1)).normalize();
        item.position.copy(curve.getPointAt(f)).addScaledVector(normal, (j % 2 ? -0.593 : 0.174) * radius * curl);
        item.position.z += radius * (j % 2 ? 0.778 : 0.946);
        item.scale.setScalar(radius * 0.256);
        item.rotation.y = Math.sin(f * 3.04) * 0.351 * curl;
        item.updateMatrix();
        cups.setMatrixAt(j, item.matrix);
      }
      cups.instanceMatrix.needsUpdate = true;
      const reveal = { u: 0 };
      const grow = () => {
        const n = Math.floor(reveal.u * 44);
        tentacle.visible = n > 0;
        shell.setDrawRange(0, n * 9 * 6);
        cups.count = Math.max(0, Math.min(32, Math.floor((reveal.u - 0.055) / 0.028)));
        cups.visible = cups.count > 0;
      };
      grow();
      const t = i * 0.031;
      s.tl.to(reveal, { u: 1, duration: 0.316, ease: 'power2.out', onUpdate: grow }, t);
      s.tl.to(reveal, { u: 0, duration: 0.263, ease: 'power2.in', onUpdate: grow }, t + 0.682);
      s.tl.to(arm.rotation, { z: 0.19 * curl, duration: 0.395, ease: 'sine.inOut', repeat: 1, yoyo: true }, t);
      s.at(t, () => flakes(s, arm.position, { shape: 'dot', color: ['#9ED9C8', '#5AA89A', '#E0F4EE'], count: 6, spread: 0.06, dir: [0, 1, 0], cone: 0.5, speed: [1, 2.2], gravity: 5, size: [0.02, 0.035], life: [0.4, 0.7] }));
      s.drop(arm, t + 0.95, 0.02);
    });
    s.at(0, () => {
      s.fx.shockwave(floorPt(s, 0, 0.3, 0.02), { color: '#9ED9C8', radius: 1.3, duration: 0.45, facing: 'y', intensity: 1.8, thickness: 0.06 });
      s.fx.sfx('mythic_rumble', { volume: 0.3, rate: 1.2 });
    });
    const coffer = floorGroup(s, -0.937, 0.227);
    const chest = parts(s, coffer);
    const lid = new THREE.Group();
    lid.position.set(0, 0.329, -0.205);
    coffer.add(lid);
    chest.box('#6E3A25', [0, 0.17, 0], [0.716, 0.315, 0.443]);
    chest.box('#1C0C14', [0, 0.329, 0], [0.657, 0.014, 0.376]);
    chest.box('#6E3A25', [0, 0.046, 0.204], [0.716, 0.091, 0.434], lid);
    chest.part(new THREE.CylinderGeometry(0.214, 0.214, 0.713, 18, 1, false, 0, Math.PI), '#6D3520', [0, 0.091, 0.201], lid).rotation.z = Math.PI / 2;
    for (const e of [-1, 1]) {
      chest.box('*#C39953', [0.262 * e, 0.16, 0], [0.048, 0.318, 0.473]);
      chest.box('*#C39953', [0.262 * e, 0.045, 0.2], [0.048, 0.104, 0.451], lid);
      const brace = chest.part(new THREE.TorusGeometry(0.218, 0.018, 6, 18, Math.PI), '*#C39953', [0.262 * e, 0.087, 0.202], lid);
      brace.rotation.y = Math.PI / 2;
    }
    chest.box('*#C39953', [0, 0.266, 0.239], [0.123, 0.116, 0.027]);
    chest.ball('#211914', [0, 0.264, 0.26], [0.025, 0.037, 0.01]);
    coffer.rotation.y += 0.326;
    popIn(s, coffer, 0.02, 0.173);
    s.tl.to(lid.rotation, { x: -1.992, duration: 0.256, ease: 'back.out(1.48)' }, 0.13);
    s.drop(coffer, 0.943, 0.172);
    const heart = sprite(s, { draw: drawHeart, w: 0.542, px: 256, at: floorPt(s, -0.936, 0.257, 0.342), blend: 'alpha', opacity: 0 });
    s.tl.set(heart.mat, { opacity: 1 }, 0.216);
    popIn(s, heart.obj, 0.216, 0.164);
    moveTo(s, heart.obj, s.p(-1.027, 0.288, 0.292), 0.213, 0.273, { ease: 'power2.out' });
    for (let i = 0; i < 3; i++) s.tl.to(heart.obj.scale, { x: 1.22, y: 1.22, z: 1.22, duration: 0.068, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.398 + i * 0.18);
    s.at(0.36, () => {
      s.fx.light(s.p(-1.0, -0.2, 0.5), { color: '#FF2A3A', intensity: 6, duration: 0.5 });
      s.fx.sfx('card_place', { volume: 0.32, rate: 0.55 });
    });
    s.drop(heart.obj, 0.92, 0.18);
    word(s, 'TEMI LA MORTE?', { t: 0.42, w: 1.35, where: 'above', font: 'serif', weight: 700, fill: '#D8E8D0', stroke: '#16302A', hold: 0.45 });
  },

  // Aku — the time portal tears open behind the slab, the Shogun of Sorrow's face looms out of the dark with burning
  // scarlet brows, his eyes fire twin red beams into the stone... «HA HA HA!»
  aku: (s) => {
    const pc = s.p(s.fit(1.0, 0.874), 0.45, -0.4);
    const portal = sprite(s, { draw: drawSpiral('#F2F2F2', '#2E7D32'), w: s.fit(1.25, 1.013), px: 384, at: pc, blend: 'alpha', opacity: 0 });
    s.tl.set(portal.mat, { opacity: 1 }, 0);
    s.tl.fromTo(portal.obj.scale, { x: 0.1, y: 0.1, z: 0.1 }, { x: 1, y: 1, z: 1, duration: 0.24, ease: 'back.out(1.6)', immediateRender: false }, 0);
    s.tl.to(portal.mesh.rotation, { z: s.ctx.sm.rig.calm ? 1.323 : TAU * 1.5, duration: 1.0, ease: 'none' }, 0);
    s.drop(portal.obj, 0.88, 0.2);
    s.at(0.04, () => {
      for (let i = 0; i < 3; i++) s.fx.bolt(pc, s.p(1.0 + Math.cos(i * 2.1) * 0.7, 0.45 + Math.sin(i * 2.1) * 0.6, -0.4), { color: '#7CFF5A', width: 0.012, jitter: 0.18, segments: 8, branches: 1, duration: 0.2, intensity: 2.4, delay: i * 0.06 });
      s.fx.sfx('mythic_portal', { volume: 0.3, rate: 0.9 });
    });
    // The pen it caught earlier reappears through the other end of the rift.
    const inkHand = miniature(s, pc);
    const brush = new THREE.Group();
    inkHand.pivot.add(brush);
    inkHand.rod('#912923', [0, -0.351, 0], [0, 0.531, 0], 0.048, 0.029, brush);
    for (const y of [-0.357, -0.243, 0.417]) inkHand.rod('*#B88A49', [0, y, 0], [0, y + 0.042, 0], 0.053, 0.047, brush);
    inkHand.rod('#E9D1A9', [0, -0.347, 0], [0, -0.511, 0], 0.062, 0.077, brush);
    inkHand.rod('#160F1B', [0, -0.458, 0], [-0.041, -0.61, 0], 0.078, 0.001, brush);
    inkHand.ball('#121114', [0.105, -0.06, -0.091], [0.151, 0.184, 0.074]);
    inkHand.rod('#120F17', [0.123, -0.176, -0.119], [0.232, -0.743, -0.673], 0.122, 0.021);
    for (let j = 0; j < 3; j++) {
      const claw = new THREE.Group();
      claw.position.set(0.165, 0.102 - j * 0.113, -0.067);
      inkHand.pivot.add(claw);
      inkHand.rod('#17101C', [0, 0, 0], [-0.076, 0.113, 0.156], 0.048, 0.037, claw);
      inkHand.rod('#17101C', [-0.076, 0.113, 0.156], [-0.214, 0.062, 0.172], 0.039, 0.021, claw);
      inkHand.rod('#17101C', [-0.214, 0.062, 0.172], [-0.256, -0.012, 0.094], 0.021, 0.001, claw);
      s.tl.to(claw.rotation, { z: -1.341 - j * 0.22, duration: 0.128, ease: 'power2.out' }, 0.54 + 0.024 * j);
    }
    inkHand.pivot.rotation.z = 0.713;
    inkHand.pivot.position.z = -0.195;
    inkHand.show(0.142, 0.921, 0.218);
    s.tl.to(inkHand.pivot.position, { z: 0.366, duration: 0.286, ease: 'power2.out' }, 0.151);
    s.tl.to(inkHand.pivot.rotation, { z: -0.266, duration: 0.332, ease: 'power1.inOut' }, 0.194);
    s.tl.to(brush.rotation, { z: s.ctx.sm.rig.calm ? 0.56 : 3.841, duration: 0.358, ease: 'none' }, 0.564);
    s.tl.to(brush.position, { y: -1.574, x: -0.223, duration: 0.401, ease: 'power2.in' }, 0.551);
    const x = s.fit(-1.059, -0.886);
    const mask = miniature(s, s.p(x, 0.514, -0.243));
    mask.carrier.scale.setScalar(s.fit(1.055, 0.87));
    // The ink stroke from the prologue forks into horns and a hooked
    // beard. All three laughs have a separate jaw and brow accent.
    const ink = '#100E19';
    mask.cut(ink, [0, -0.007, 0], [[-0.306, 0.21], [0.304, 0.21], [0.219, -0.084],
      [0.074, -0.18], [0, -0.233], [-0.074, -0.18], [-0.219, -0.084]], 0.112);
    mask.rod('#1E6C29', [0, 0.134, 0.087], [0, -0.027, 0.113], 0.044, 0.016);
    for (const sign of [-1, 1]) {
      mask.rod(ink, [sign * 0.176, -0.128, -0.101], [sign * 0.129, -0.79, -0.363], 0.071, 0.168);
      const horn = new THREE.Group();
      horn.position.set(sign * 0.209, 0.143, 0);
      mask.pivot.add(horn);
      mask.cut(ink, [sign * 0.107, 0.227, 0], [[0, 0], [sign * 0.236, 0.182], [sign * 0.109, 0.467],
        [sign * 0.138, 0.223], [-sign * 0.022, 0.12]], 0.074, horn);
      mask.rod(ink, [sign * 0.139, 0.252, 0], [sign * 0.034, 0.351, 0], 0.045, 0.001, horn);
      horn.rotation.z = sign * 0.771;
      s.tl.to(horn.rotation, { z: 0, duration: 0.204, ease: 'back.out(1.471)' }, 0.126);
      mask.cut('#E8F4D6', [sign * 0.136, 0.052, 0.067], [[sign * 0.033, 0.037], [sign * 0.243, 0.113],
        [sign * 0.197, 0.007], [sign * 0.09, 0.007]], 0.017);
      mask.ball('#327B32', [sign * 0.117, 0.051, 0.083], [0.042, 0.035, 0.013]);
      const pupil = mask.ball('+#FF2B17', [sign * 0.118, 0.045, 0.102], [0.024, 0.024, 0.015]);
      const brow = new THREE.Group();
      mask.pivot.add(brow);
      brow.position.set(sign * 0.036, 0.089, 0.094);
      for (let j = 0; j < 5; j++) {
        const a = sign * 0.051 * j;
        const ember = mask.rod(j % 2 ? '#CA1D1D' : '#F64A29', [a, j * 0.017, 0],
          [a + sign * (0.117 - 0.013 * j), j * 0.014 + 0.18, 0.005], 0.059, 0.002, brow);
        s.tl.to(ember.scale, { y: 1.356, duration: 0.079 + j * 0.013, repeat: 4, yoyo: true, ease: 'sine.inOut' }, 0.173);
      }
      mask.rod('#F0EDCA', [0.124 * sign, -0.119, 0.063], [0.089 * sign, -0.208, 0.089], 0.029, 0.002);
      s.at(0.38, () => {
        const eye = pupil.getWorldPosition(new THREE.Vector3());
        const hit = floorPt(s, -0.45 + sign * 0.25, 0.55, 0.02);
        s.fx.beam(eye, hit, { color: '#FF2A20', width: 0.037, duration: 0.212, intensity: 3.2, attack: 0.024 });
        sparks(s, hit, { color: ['#FFB080', '#FF2A20'], count: 12, speed: [1.5, 4] });
        smoke(s, hit, { color: ['#3A1010', '#1A0A0A'], count: 4, spread: 0.08 });
      });
      s.tl.to(brow.position, { y: 0.147, duration: 0.065, repeat: 5, yoyo: true, ease: 'sine.inOut' }, 0.567);
    }
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.117, -0.054);
    mask.pivot.add(jaw);
    mask.ball('#821C19', [0, -0.048, 0.109], [0.151, 0.054, 0.087], jaw);
    mask.rod('#B61920', [0, -0.058, 0.143], [0, -0.445, 0.129], 0.082, 0.018, jaw);
    mask.rod('#B61920', [0, -0.438, 0.129], [0.114, -0.422, 0.125], 0.019, 0, jaw);
    for (let j = -2; j < 3; j++) mask.rod('#FFEECC', [j * 0.049, -0.052, 0.181], [j * 0.051, 0, 0.184], 0.018, 0, jaw);
    s.tl.to(jaw.rotation, { x: 0.588, duration: 0.065, repeat: 5, yoyo: true, ease: 'sine.inOut' }, 0.567);
    s.tl.to(mask.pivot.rotation, { z: 0.091, x: -0.201, duration: 0.065, repeat: 5, yoyo: true, ease: 'sine.inOut' }, 0.591);
    mask.show(0.074, 0.94, 0.244);
    s.at(0.38, () => {
      s.fx.light(floorPt(s, -0.501, 0.55, 0.08), { color: '#FF2A20', intensity: 6.7, duration: 0.31 });
      s.fx.shake(0.12);
      s.fx.sfx('mythic_laser', { volume: 0.32, rate: 0.85 });
    });
    word(s, 'HA HA HA!', { t: 0.56, w: 1.2, where: 'above', fill: '#7CFF5A', stroke: '#0A0A0A', skew: -0.1, hold: 0.42 });
  },

  // Raven — «AZARATH... METRION... ZINTHOS!»: the chant builds word by word, her soul-self raven spreads its wings over
  // the vault and every slab on the table lifts in its black grip.
  raven: (s) => {
    glint(s, s.onSlab(0, 0.55, 0.1), { color: '#FF2A2A', size: 0.36 });
    s.fx.sfx('mythic_void', { volume: 0.26, rate: 1.3 });
    const chant = ['AZARATH', 'METRION', 'ZINTHOS!'];
    const say =
      (i: number): Draw =>
      (c, w, h) =>
        glow(c, '#6A6FFF', h * 0.25, () => text(c, chant[i]!, { x: w / 2, y: h / 2, size: h * 0.62, font: 'display', weight: 700, fill: '#E8E6FF', stroke: '#2B2F77', lineWidth: h * 0.06, maxWidth: w * 0.94 }));
    const lab = sprite(s, { draw: say(0), w: 1.2, aspect: 0.26, px: 512, at: s.p(0, -0.937, 0.147), blend: 'alpha', opacity: 0 });
    const tex = lab.mat.map as THREE.CanvasTexture;
    s.tl.set(lab.mat, { opacity: 1 }, 0);
    [0, 1, 2].forEach((i) => {
      if (i) s.at(i * 0.26, () => redraw(tex, say(i)));
      s.tl.fromTo(lab.obj.scale, { x: 1.25, y: 1.25, z: 1.25 }, { x: 1 + i * 0.08, y: 1 + i * 0.08, z: 1, duration: 0.1, ease: 'power3.out', immediateRender: false }, i * 0.26);
    });
    s.tl.to(lab.mat, { opacity: 0, duration: 0.15 }, 0.9);
    s.drop(lab.obj, 1.07, 0.02);
    soulSelf(s);
    // Each word opens a new finger. The three stones from the mirror
    // orbit the wrists before returning to the brow of the soul-self.
    for (const sign of [-1, 1]) {
      const claws = miniature(s, s.p(sign * s.fit(1.019, 0.917), -0.226, 0.126));
      const palm = makeHand(s, claws.pivot, '#B3AABD', '#493F67');
      const root = palm.root;
      root.scale.set(sign * 1.129, 1.129, 1.129);
      root.rotation.set(0.114, -sign * 0.634, sign * 0.546, 'ZYX');
      claws.rod('#292055', [0, -0.432, 0], [0, -0.077, 0], 0.149, 0.128, root);
      claws.ring('*#D6A25B', [0, -0.162, 0.007], 0.129, 0.022, root).rotation.x = 1.571;
      claws.ring('*#EEAF5B', [0, -0.197, 0.137], 0.087, 0.017, root);
      claws.ball('#A91834', [0, -0.197, 0.137], [0.083, 0.083, 0.054], root);
      const q = { a: 0.913, b: 0.874, c: 0.972 };
      const bend = () => palm.pose([q.a, q.b, q.c, q.a * 0.641], 0.178, 0.221 + q.c * 0.701);
      bend();
      claws.show(sign === 1 ? 0.04 : 0, 0.91, 0.203);
      s.tl.to(q, { a: 0.023, duration: 0.179, onUpdate: bend }, 0.018);
      s.tl.to(q, { b: 0.068, duration: 0.149, onUpdate: bend }, 0.261);
      s.tl.to(q, { c: 0.094, duration: 0.119, onUpdate: bend }, 0.521);
      s.tl.to(root.rotation, { z: -sign * 0.176, y: sign * 0.411, duration: 0.187 }, 0.418);
      s.tl.to(claws.pivot.position, { y: 0.191, duration: 0.361, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.177);
    }
    for (let j = 0; j < 3; j++) {
      const t = 0.014 + j * 0.26;
      const d = j % 2 ? 1 : -1;
      const from = s.p(d * s.fit(1.084, 0.966), 0.019, 0.126);
      const gem = miniature(s, from);
      gem.ring('*#DEA654', [0, 0, 0], 0.104, 0.015);
      gem.part(new THREE.OctahedronGeometry(0.109), '#AE173E', [0, 0, 0]);
      gem.ball('+#FF6571', [-0.031, 0.033, 0.072], [0.022, 0.033, 0.013]);
      gem.show(t, t + 0.285, 0.107);
      s.tl.to(gem.carrier.scale, { x: 0.164, y: 0.164, z: 0.164, duration: 0.137, ease: 'sine.inOut' }, t + 0.179);
      const dest = s.p(0, 1.431, -0.417);
      fly(s, gem.carrier, { from, to: dest, t, dur: 0.287, arc: 0.457, ease: 'sine.inOut',
        trail: { width: 0.024, color: '#A62F82' }, onArrive: () => glint(s, dest, { color: '#FF605E', size: 0.239 }) });
    }
    s.at(0.28, () => {
      s.fx.sfx('mythic_wings', { volume: 0.36, rate: 0.75 });
      s.fx.light(s.p(0, 0.5, -0.3), { color: '#5A60D8', intensity: 8, duration: 0.7 });
      smoke(s, s.p(0, 0.2, -0.4), { color: ['#0E0F26', '#1A1C48'], count: 10, spread: 0.9, opacity: [0.3, 0.45] });
    });
    s.at(0.34, () => s.ctx.tableSlabs.forEach((sl, i) => s.fx.jolt(sl.group, { height: 0.08, tilt: 0.1, duration: 0.55, delay: i * 0.02 })));
  },
};

export default SET;
