import * as THREE from 'three/webgpu';
import { toVec3, type Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  type SpriteHandle,
  canvasTex,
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
  starPts,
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
  geo.setDrawRange(0, 0);
  const st = { u: 0 };
  const set = () => geo.setDrawRange(0, Math.floor(st.u * SEG) * RAD * 6);
  const t0 = o.t0 ?? 0;
  const t1 = o.t1 ?? 0.7;
  s.tl.to(st, { u: 1, duration: o.grow ?? 0.2, ease: 'power3.out', onUpdate: set }, t0);
  s.tl.to(st, { u: 0, duration: o.back ?? 0.2, ease: 'power2.in', onUpdate: set }, t1);
  s.drop(m, t1 + (o.back ?? 0.2) + 0.02, 0.02);
  return m;
}

/** Thick limb stroke with a dark outline (canvas). */
function limb(c: CanvasRenderingContext2D, pts: readonly Pt[], wid: number, fill: string, ink: string): void {
  const run = () => {
    c.beginPath();
    c.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i]![0], pts[i]![1]);
    c.stroke();
  };
  c.strokeStyle = ink;
  c.lineWidth = wid + 6;
  run();
  c.strokeStyle = fill;
  c.lineWidth = wid;
  run();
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

/** Left bat wing, shoulder at the right edge (mirror with scale.x = −1). */
const batWing =
  (fill: string, edge: string): Draw =>
  (c, w, h) => {
    const tips: [number, number][] = [[w * 0.16, h * 0.52], [w * 0.36, h * 0.66], [w * 0.58, h * 0.72], [w * 0.8, h * 0.74], [w * 0.97, h * 0.6]];
    const shape = () => {
      c.beginPath();
      c.moveTo(w * 0.97, h * 0.4);
      c.quadraticCurveTo(w * 0.62, h * 0.02, w * 0.03, h * 0.12);
      let pxx = w * 0.03;
      let pyy = h * 0.12;
      for (const [x, y] of tips) {
        c.quadraticCurveTo((pxx + x) / 2 + w * 0.02, (pyy + y) / 2 - h * 0.13, x, y);
        pxx = x;
        pyy = y;
      }
      c.closePath();
    };
    shape();
    c.fillStyle = fill;
    c.fill();
    glow(c, edge, 12, () => {
      c.strokeStyle = edge;
      c.lineWidth = w * 0.012;
      shape();
      c.stroke();
    });
    c.strokeStyle = edge;
    c.lineWidth = w * 0.007;
    for (const [x, y] of tips.slice(0, 4)) {
      c.beginPath();
      c.moveTo(w * 0.92, h * 0.38);
      c.lineTo(x, y);
      c.stroke();
    }
  };

const drawRyuk: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h * 0.54;
  poly(c, starPts(cx, cy - h * 0.06, w * 0.48, w * 0.27, 13), { fill: '#0B0A0E', stroke: '#3A1018', lineWidth: 3 });
  ell(c, cx, cy, w * 0.24, h * 0.29, '#5E6E84');
  ell(c, cx, cy + h * 0.08, w * 0.2, h * 0.16, '#4C5A6E');
  for (const sx of [-1, 1]) {
    const ex = cx + sx * w * 0.1;
    const ey = cy - h * 0.07;
    glow(c, '#FF2A3A', 16, () => ell(c, ex, ey, w * 0.068, w * 0.068, '#D7263D'));
    ell(c, ex, ey, w * 0.052, w * 0.052, '#F6E04A');
    ell(c, ex, ey, w * 0.012, w * 0.012, '#0B0A0E');
  }
  const mouth = () => {
    c.beginPath();
    c.moveTo(cx - w * 0.21, cy + h * 0.07);
    c.quadraticCurveTo(cx, cy + h * 0.33, cx + w * 0.21, cy + h * 0.07);
    c.quadraticCurveTo(cx, cy + h * 0.17, cx - w * 0.21, cy + h * 0.07);
    c.closePath();
  };
  mouth();
  c.fillStyle = '#250810';
  c.fill();
  c.strokeStyle = '#120408';
  c.lineWidth = w * 0.02;
  c.stroke();
  c.strokeStyle = '#E9E2D6';
  c.lineWidth = w * 0.008;
  for (let i = -5; i <= 5; i++) {
    const x = cx + i * w * 0.032;
    const top = cy + h * (0.13 + 0.005 * (25 - i * i) * 0.2);
    c.beginPath();
    c.moveTo(x, top);
    c.lineTo(x, top + h * 0.05);
    c.stroke();
  }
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

/** Rika's enormous pale hand, fingers reaching up. */
const drawRikaHand: Draw = (c, w, h) => {
  const skin = '#D8DCE6';
  const ink = '#1C1A2E';
  const palm: Pt = [w * 0.5, h * 0.66];
  const fingers: Pt[] = [[w * 0.2, h * 0.12], [w * 0.38, h * 0.04], [w * 0.58, h * 0.05], [w * 0.76, h * 0.15]];
  glow(c, '#8FA2FF', 26, () => ell(c, palm[0], palm[1], w * 0.22, h * 0.15, skin));
  limb(c, [[palm[0], palm[1]], [palm[0], h * 1.0]], w * 0.26, skin, ink);
  fingers.forEach(([fx, fy], i) => {
    const bx = w * (0.36 + i * 0.09);
    const by = h * 0.56;
    const kx = (bx + fx) / 2 + (i - 1.5) * w * 0.03;
    const ky = (by + fy) / 2 + h * 0.03;
    limb(c, [[bx, by], [kx, ky], [fx, fy]], w * 0.07, skin, ink);
    poly(c, [[fx - w * 0.025, fy + h * 0.01], [fx + (i - 1.5) * w * 0.015, fy - h * 0.06], [fx + w * 0.025, fy + h * 0.01]], { fill: '#2A2840' });
  });
  limb(c, [[w * 0.66, h * 0.7], [w * 0.84, h * 0.56], [w * 0.92, h * 0.4]], w * 0.075, skin, ink);
  ell(c, palm[0], palm[1], w * 0.2, h * 0.13, skin);
  c.strokeStyle = 'rgba(28,26,46,0.45)';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(w * 0.36, h * 0.66);
  c.quadraticCurveTo(w * 0.5, h * 0.6, w * 0.64, h * 0.68);
  c.stroke();
};

/** Kenjaku's forehead seam: `open` lifts the skull's lid away from the stitches. */
const drawSeam: Draw = (c, w, h) => {
  const y = h * 0.5;
  c.strokeStyle = '#2A1416';
  c.lineWidth = h * 0.08;
  c.beginPath();
  c.moveTo(w * 0.05, y);
  c.quadraticCurveTo(w * 0.5, y - h * 0.18, w * 0.95, y);
  c.stroke();
  c.strokeStyle = '#E9D8D2';
  c.lineWidth = h * 0.05;
  for (let i = 0; i < 11; i++) {
    const x = w * (0.1 + i * 0.08);
    const yy = y - h * 0.18 * (1 - Math.pow((x / w - 0.5) * 2, 2)) * 0.9;
    c.beginPath();
    c.moveTo(x - w * 0.018, yy - h * 0.2);
    c.lineTo(x + w * 0.018, yy + h * 0.2);
    c.stroke();
  }
};

const drawBrain: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h * 0.55;
  glow(c, '#FFB0B8', 20, () => ell(c, cx, cy, w * 0.42, h * 0.36, '#E8A0A6'));
  c.strokeStyle = '#B85A66';
  c.lineWidth = w * 0.022;
  for (let i = 0; i < 6; i++) {
    c.beginPath();
    const y = cy - h * 0.24 + i * h * 0.09;
    c.moveTo(cx - w * 0.34, y);
    for (let k = 1; k <= 8; k++) c.quadraticCurveTo(cx - w * 0.34 + (k - 0.5) * w * 0.085, y + (k % 2 ? -1 : 1) * h * 0.05, cx - w * 0.34 + k * w * 0.085, y);
    c.stroke();
  }
  c.beginPath();
  c.moveTo(cx, cy - h * 0.34);
  c.lineTo(cx, cy + h * 0.3);
  c.stroke();
  // the little mouth on the brain
  c.fillStyle = '#4A0E18';
  c.beginPath();
  c.moveTo(cx - w * 0.12, cy + h * 0.14);
  c.quadraticCurveTo(cx, cy + h * 0.3, cx + w * 0.12, cy + h * 0.14);
  c.closePath();
  c.fill();
};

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
/** Leaping wolf silhouette, facing right. */
const WOLF: readonly Pt[] = [
  [0.0, 0.3], [0.1, 0.42], [0.22, 0.4], [0.44, 0.36], [0.62, 0.3], [0.72, 0.18], [0.74, 0.04], [0.8, 0.14], [0.85, 0.04],
  [0.87, 0.18], [0.99, 0.28], [0.96, 0.34], [0.84, 0.36], [0.8, 0.46], [0.94, 0.66], [0.88, 0.7], [0.72, 0.54],
  [0.52, 0.56], [0.34, 0.6], [0.16, 0.9], [0.08, 0.86], [0.2, 0.56], [0.14, 0.5], [0.04, 0.4],
];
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

/* ── the set ─────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Ulquiorra — Segunda Etapa: black bat wings unfurl out of the dark behind him, then the Lanza del Relámpago is
  // conjured above and hurled into the stone in a green detonation.
  'ulquiorra-cifer': (s) => {
    const wings = planes(s, canvasTex(s, batWing('#0E0F12', '#2FA36B'), 256, 0.8), 2, 1.25, { aspect: 0.8, blend: 'alpha', opacity: 0, renderOrder: 18 });
    wings.forEach((w, i) => {
      const side = i ? 1 : -1;
      w.mesh.scale.x = side;
      s.p(side * 0.78, 0.42, -0.42, w.obj.position);
      w.mesh.rotation.z = -side * 0.7;
      w.obj.scale.setScalar(0.35);
      s.tl.set(w.mat, { opacity: 1 }, 0);
      s.tl.to(w.obj.scale, { x: 1, y: 1, z: 1, duration: 0.26, ease: 'back.out(1.6)' }, 0);
      s.tl.to(w.mesh.rotation, { z: 0, duration: 0.3, ease: 'power3.out' }, 0);
      s.tl.to(w.mesh.rotation, { z: side * 0.08, duration: 0.12, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.32);
      s.drop(w.obj, 0.86, 0.22);
    });
    s.at(0, () => s.fx.sfx('mythic_wings', { volume: 0.34, rate: 0.85 }));

    // Lanza del Relámpago
    const from = s.p(0.95, 1.12, 0.1);
    const hit = floorPt(s, 0.7, 0.42, 0.02);
    const dir = new THREE.Vector3().subVectors(hit, from).normalize();
    const lance = s.fx.add(new THREE.Group());
    lance.position.copy(from);
    lance.quaternion.setFromUnitVectors(UP, dir);
    const green = glowMat(s, '#7DFFB0', { intensity: 3.2 });
    prop(s, new THREE.CylinderGeometry(0.018, 0.018, 0.86, 8), green.material, undefined, lance);
    prop(s, new THREE.ConeGeometry(0.05, 0.22, 8), green.material, [0, 0.52, 0], lance);
    prop(s, new THREE.ConeGeometry(0.035, 0.14, 8), glowMat(s, '#2FA36B', { intensity: 2.4 }).material, [0, -0.48, 0], lance).rotation.x = Math.PI;
    popIn(s, lance, 0.12, 0.16, 1, 'back.out(2.6)');
    s.at(0.14, () => {
      motes(s, from, { color: ['#7DFFB0', '#FFFFFF'], count: 14, spread: 0.3 });
      for (let i = 0; i < 2; i++) s.fx.bolt(worldOf(lance, 0, -0.4, 0), worldOf(lance, 0, 0.5, 0), { color: '#9DFFC8', width: 0.012, jitter: 0.12, segments: 8, branches: 1, duration: 0.2, intensity: 2.4, delay: i * 0.08 });
    });
    moveTo(s, lance, hit.clone().addScaledVector(dir, -0.5), 0.4, 0.1, {
      ease: 'power3.in',
      trail: '#7DFFB0',
      width: 0.06,
      onArrive: () => {
        lance.visible = false;
        s.fx.sphere(hit, { color: '#2FA36B', radius: 0.5, duration: 0.5, grow: 0.08, intensity: 3.4 });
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
    const nb = floorGroup(s, 0.72, 0.42);
    nb.rotation.y -= 0.35;
    const black = solidMat(s, '#121114', { metal: 0.2, rough: 0.55, emissive: '#050506' });
    prop(s, new THREE.BoxGeometry(0.24, 0.024, 0.32), black, [0, 0.012, 0], nb);
    const [lbl] = planes(
      s,
      canvasTex(s, (c, w, h) => text(c, 'DEATH NOTE', { x: w / 2, y: h / 2, size: h * 0.5, font: 'serif', italic: true, weight: 700, fill: '#EDE7DA', maxWidth: w * 0.9 }), 256, 0.3),
      1,
      0.2,
      { aspect: 0.3, blend: 'alpha', parent: nb },
    );
    lbl.obj.position.set(0, 0.026, 0.02);
    lbl.obj.rotation.x = -Math.PI / 2;
    const land = nb.position.clone();
    s.tl.fromTo(nb.position, { y: land.y + 1.1 }, { y: land.y, duration: 0.24, ease: 'power2.in', immediateRender: true }, 0);
    s.tl.fromTo(nb.rotation, { x: 0.9, z: 0.4 }, { x: 0, z: 0, duration: 0.24, ease: 'power1.in', immediateRender: true }, 0);
    s.at(0.24, () => {
      smoke(s, land, { color: ['#4A464E', '#2A282E'], count: 6, spread: 0.12, size: [0.12, 0.2], rise: [0.05, 0.2] });
      s.fx.sfx('card_place', { volume: 0.42, rate: 0.8 });
    });
    s.drop(nb, 1.05, 0.2);

    const face = s.p(-1.0, 0.62, -0.4);
    emblem(s, drawRyuk, { t: 0.08, at: face, w: 1.15, px: 384, blend: 'alpha', hold: 0.66, pop: 0.26, ease: 'power2.out', drift: 1.04 });
    s.fx.light(s.p(-0.9, 0.55, -0.2), { color: '#D7263D', intensity: 6, duration: 0.9, attack: 0.2 });
    s.at(0.1, () =>
      flakes(s, s.p(0, 1.2, -0.3), { shape: 'feather', color: ['#0B0A0E', '#1E1A24'], count: 22, spread: [1.4, 0.2, 0.2], dir: [0, -1, 0], cone: 0.6, speed: [0.2, 0.6], gravity: 0.6, size: [0.06, 0.1] }),
    );

    const apple = s.fx.add(new THREE.Group());
    prop(s, new THREE.SphereGeometry(0.075, 18, 12), solidMat(s, '#C0102A', { metal: 0.15, rough: 0.25, emissive: '#3A0008', emissiveIntensity: 0.8 }), undefined, apple).scale.set(1, 0.9, 1);
    prop(s, new THREE.CylinderGeometry(0.006, 0.006, 0.05, 5), solidMat(s, '#4A2E16', { metal: 0, rough: 0.8 }), [0, 0.08, 0], apple);
    const mouth = s.p(-1.0, 0.4, -0.3);
    fly(s, apple, { from: s.p(0.35, -0.55, 0.45), to: mouth, t: 0.22, dur: 0.34, arc: 0.35, ease: 'power1.in', spin: [3, 8, 2], trail: { color: '#D7263D', width: 0.03, length: 10, intensity: 1.2 } });
    s.at(0.56, () => {
      apple.visible = false;
      shards(s, mouth, { color: ['#C0102A', '#F4EBD6', '#FFF6E8'], count: 16, speed: [0.8, 2.4], size: [0.02, 0.04] });
      s.fx.sfx('clash_crack', { volume: 0.4, rate: 2.2 });
    });
    s.drop(apple, 0.58, 0.02);
    word(s, 'Hyuk.', { t: 0.6, w: 0.8, at: s.p(-0.95, 1.2, 0.05), font: 'serif', italic: true, fill: '#EDE7DA', stroke: '#D7263D', hold: 0.38 });
  },

  // Seras Victoria — the Harkonnen anti-Midian cannon swings in and fires (recoil, a casing the size of a fist), while
  // her shadow arm claws out of the dark on the other side.
  'seras-victoria': (s) => {
    const g = rig(s, s.p(1.0, -0.3, 0.3));
    g.scale.setScalar(1.6);
    const cannon = s.fx.add(new THREE.Group(), g);
    cannon.rotation.z = 0.32;
    const steel = solidMat(s, '#3C4046', { metal: 0.85, rough: 0.38 });
    prop(s, new THREE.BoxGeometry(0.4, 0.12, 0.09), steel, [0, 0, 0], cannon);
    prop(s, new THREE.CylinderGeometry(0.032, 0.036, 0.78, 12), steel, [0.58, 0.02, 0], cannon).rotation.z = Math.PI / 2;
    prop(s, new THREE.BoxGeometry(0.09, 0.075, 0.075), solidMat(s, '#25282C', { metal: 0.9, rough: 0.3 }), [0.98, 0.02, 0], cannon);
    prop(s, new THREE.BoxGeometry(0.18, 0.1, 0.06), solidMat(s, '#5A3A22', { metal: 0.1, rough: 0.7 }), [-0.28, -0.04, 0], cannon);
    prop(s, new THREE.BoxGeometry(0.05, 0.14, 0.05), steel, [0.06, -0.12, 0], cannon);
    s.tl.fromTo(g.position, { x: g.position.x + s.right.x * 0.9, z: g.position.z + s.right.z * 0.9 }, { x: g.position.x, z: g.position.z, duration: 0.18, ease: 'power3.out', immediateRender: true }, 0);
    s.at(0.26, () => {
      const mz = worldOf(cannon, 1.04, 0.02, 0);
      const dir = s.right.clone().multiplyScalar(Math.cos(0.32)).addScaledVector(s.up, Math.sin(0.32)).normalize();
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
    const land = floorPt(s, 1.35, 0.35, 0.03);
    fly(s, casing, {
      from: s.p(0.95, -0.15, 0.3),
      to: land,
      t: 0.29,
      dur: 0.42,
      arc: 0.4,
      spin: [12, 3, 8],
      onArrive: () => {
        sparks(s, land, { count: 6, speed: [0.6, 1.6], color: ['#FFE0A0', '#D9A441'] });
        s.fx.sfx('card_place', { volume: 0.3, rate: 2.1 });
      },
    });
    s.drop(casing, 1.0, 0.15);
    s.drop(g, 0.98, 0.2);

    // the shadow arm (Alucard's gift), three claws of living dark
    const ink = solidMat(s, '#140406', { metal: 0.3, rough: 0.3, emissive: '#B0121B', emissiveIntensity: 0.55 });
    const root = s.p(-0.35, -0.3, -0.15);
    ([[-1.25, 0.75], [-1.35, 0.35], [-1.15, 1.05]] as const).forEach(([x, y], i) => {
      tendril(s, [root, s.p(-0.7, -0.15 + i * 0.05, -0.05), s.p((x - 0.2) * 0.9, y - 0.3, 0.02), s.p(x, y, 0.05), s.p(x + 0.12, y + 0.18, 0.08)], ink, {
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
    const g = rig(s, s.p(-1.0, 0.05, 0.35));
    const book = s.fx.add(new THREE.Group(), g);
    book.rotation.set(0.1, 0.36, -0.06);
    const leather = solidMat(s, '#3A1E1A', { metal: 0.15, rough: 0.6, emissive: '#120806' });
    const BW = 0.3;
    const BH = 0.4;
    prop(s, new THREE.BoxGeometry(BW, BH, 0.012), leather, [0, 0, -0.03], book);
    prop(s, new THREE.BoxGeometry(BW - 0.02, BH - 0.02, 0.04), solidMat(s, '#E6DDC8', { metal: 0, rough: 0.9 }), [0, 0, -0.005], book);
    const skills = ['Indoor-Fish', 'Sun and Moon', 'Fun Fun Cloth', 'Convert Hands'];
    const page =
      (n: number): Draw =>
      (c, w, h) => {
        c.fillStyle = '#F0E8D6';
        c.fillRect(0, 0, w, h);
        text(c, 'BANDIT’S SECRET', { x: w / 2, y: h * 0.1, size: h * 0.055, font: 'mono', weight: 700, fill: '#7A2A20' });
        const name = skills[Math.min(n, skills.length - 1)]!;
        text(c, name, { x: w / 2, y: h * 0.45, size: h * 0.1, font: 'serif', italic: true, weight: 700, fill: '#16141C', maxWidth: w * 0.9 });
        c.strokeStyle = 'rgba(22,20,28,0.55)';
        c.lineWidth = 2;
        for (let i = 0; i < 4; i++) {
          c.beginPath();
          c.moveTo(w * 0.12, h * (0.6 + i * 0.08));
          c.lineTo(w * (0.88 - (i % 2) * 0.2), h * (0.6 + i * 0.08));
          c.stroke();
        }
        // the hand print that seals the skill
        c.fillStyle = 'rgba(120,30,25,0.45)';
        ell(c, w * 0.78, h * 0.86, w * 0.07, h * 0.05, 'rgba(120,30,25,0.45)');
      };
    const tex = canvasTex(s, page(0), 384, BH / BW);
    const [pg] = planes(s, tex, 1, BW - 0.03, { aspect: (BH - 0.03) / (BW - 0.03), blend: 'alpha', parent: book });
    pg.obj.position.z = 0.0165;
    const hinge = s.fx.add(new THREE.Group(), book);
    hinge.position.set(-BW / 2, 0, 0.022);
    prop(s, new THREE.BoxGeometry(BW, BH, 0.012), leather, [BW / 2, 0, 0], hinge);
    const [hand] = planes(
      s,
      canvasTex(s, (c, w, h) => {
        ell(c, w * 0.5, h * 0.62, w * 0.2, h * 0.17, '#B8A27A');
        for (let i = 0; i < 4; i++) ell(c, w * (0.33 + i * 0.11), h * (0.3 - (i === 1 || i === 2 ? 0.05 : 0)), w * 0.045, h * 0.14, '#B8A27A');
        ell(c, w * 0.75, h * 0.6, w * 0.045, h * 0.11, '#B8A27A', -0.7);
      }, 128, 1.3),
      1,
      0.2,
      { aspect: 1.3, blend: 'alpha', parent: hinge },
    );
    hand.obj.position.set(BW / 2, 0, 0.0075);
    popIn(s, g, 0, 0.16, 1.7);
    s.tl.to(hinge.rotation, { y: -2.6, duration: 0.2, ease: 'power2.inOut' }, 0.1);
    s.at(0.1, () => s.fx.sfx('card_whoosh', { volume: 0.28, rate: 1.4 }));
    skills.forEach((_, i) =>
      s.at(0.26 + i * 0.1, () => {
        redraw(tex, page(i));
        flakes(s, worldOf(book, 0.05, 0.15, 0.05), { shape: 'square', color: ['#F0E8D6', '#D9CDB0'], count: 3, spread: 0.06, speed: [0.4, 1], size: [0.025, 0.04], gravity: 0.6 });
      }),
    );
    s.drop(g, 0.98, 0.2);

    emblem(s, spiderTattoo('#E9E4D6', '0'), { t: 0.22, at: s.p(0.98, 0.45, -0.35), w: 1.25, px: 384, blend: 'alpha', hold: 0.48, pop: 0.24, ease: 'power2.out', drift: 1.05, opacity: 0.92 });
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

    const wasps = planes(s, canvasTex(s, drawWasp, 128, 0.8), 6, 0.2, { aspect: 0.8, blend: 'alpha', opacity: 0 });
    wasps.forEach((w, i) => {
      s.tl.set(w.mat, { opacity: 1 }, 0.06 + i * 0.02);
      s.drop(w.obj, 0.92 + i * 0.01, 0.12);
    });
    orbit(s, wasps.map((w) => w.obj), { t: 0.06, dur: 0.95, radius: [0.55, 1.15], speed: 5.5, center: s.p(0, 0.15, 0), axisA: s.right, axisB: s.toCam, squash: 0.55 });
    let ft = 0;
    const un = s.fx.onUpdate((dt) => {
      ft += dt;
      wasps.forEach((w, i) => (w.mesh.scale.y = 0.75 + 0.25 * Math.sin(ft * 60 + i)));
    });
    s.at(1.05, un);
    s.at(0.08, () => s.fx.sfx('mythic_wings', { volume: 0.2, rate: 2.6 }));

    const jp = s.p(0, -0.68, 0.45);
    const jm = solidMat(s, '#2A1238', { metal: 0.3, rough: 0.08, emissive: '#5A2D82', emissiveIntensity: 1 });
    const jewel = prop(s, new THREE.SphereGeometry(0.07, 20, 14), jm, jp);
    popIn(s, jewel, 0.32, 0.18);
    s.tl.to(jm, { emissiveIntensity: 2.2, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.4);
    s.at(0.34, () => {
      glint(s, jp, { color: '#C9A0FF', size: 0.36 });
      motes(s, jp, { color: ['#C9A0FF', '#2A1238'], count: 12, spread: 0.15 });
      s.fx.light(jp, { color: '#8E5BD0', intensity: 7, duration: 0.6 });
    });
    s.drop(jewel, 0.95, 0.2);
  },

  // Yuta Okkotsu — the promise ring glints on its own, then Rika's colossal hand reaches up out of the dark behind
  // him and a katana stroke of pure cursed energy cuts across the frame.
  'yuta-okkotsu': (s) => {
    const rp = s.p(0, -0.2, 0.55);
    const ring = prop(s, new THREE.TorusGeometry(0.07, 0.013, 10, 40), solidMat(s, '#E6E8EE', { metal: 1, rough: 0.12, emissive: '#3A3A50' }), rp);
    popIn(s, ring, 0, 0.18);
    s.tl.to(ring.rotation, { y: TAU * 1.5, duration: 0.6, ease: 'power2.out' }, 0);
    s.at(0.14, () => {
      glint(s, rp.clone().addScaledVector(s.up, 0.07), { color: '#FFFFFF', size: 0.42 });
      s.fx.sfx('mythic_coin', { volume: 0.24, rate: 1.35 });
    });
    s.drop(ring, 0.6, 0.15);

    const hand = sprite(s, { draw: drawRikaHand, w: 1.6, aspect: 1.25, px: 384, at: s.p(-0.9, -1.5, -0.45), blend: 'alpha', opacity: 0, renderOrder: 18 });
    hand.mesh.rotation.z = 0.25;
    const top = s.p(-0.88, 0.4, -0.45);
    s.tl.set(hand.mat, { opacity: 1 }, 0.18);
    s.tl.to(hand.obj.position, { x: top.x, y: top.y, z: top.z, duration: 0.3, ease: 'power3.out' }, 0.18);
    s.tl.to(hand.mesh.rotation, { z: -0.05, duration: 0.4, ease: 'power2.out' }, 0.18);
    s.at(0.2, () => {
      smoke(s, s.p(-0.6, -0.5, -0.4), { color: ['#1C1A2E', '#2E2A48'], count: 10, spread: 0.4, opacity: [0.3, 0.45] });
      s.fx.light(s.p(-0.6, 0.2, -0.2), { color: '#8FA2FF', intensity: 7, duration: 0.6, attack: 0.1 });
    });
    s.drop(hand.obj, 0.86, 0.2);

    s.at(0.5, () => {
      const at = s.p(0.15, 0.05, 0.3);
      s.fx.slash(at, { color: '#E4E9FF', angle: -0.62, length: 2.3, width: 0.07, duration: 0.26, intensity: 3.6, facing: 'camera', curve: 0.3 });
      s.fx.slash(at, { color: '#5A4ACF', angle: -0.62, length: 2.0, width: 0.13, duration: 0.3, intensity: 1.6, facing: 'camera', curve: 0.32 });
      sparks(s, at, { color: ['#FFFFFF', '#AFC0FF'], count: 14, speed: [2, 5], dir: s.right, cone: 0.9 });
      s.fx.sfx('vfx_slash', { volume: 0.42, rate: 1.25 });
      s.fx.shake(0.1);
    });
  },

  // Kenjaku — the stitches across the brow give, the lid of the skull lifts and the grinning brain peeks out; then a
  // spiral of absorbed curses winds tight and fires: Uzumaki.
  kenjaku: (s) => {
    const seam = sprite(s, { draw: drawSeam, w: 1.2, aspect: 0.22, px: 384, at: s.p(0, 0.95, 0.12), blend: 'alpha', opacity: 0 });
    s.tl.set(seam.mat, { opacity: 1 }, 0);
    s.tl.fromTo(seam.obj.scale, { x: 0.2 }, { x: 1, duration: 0.14, ease: 'power3.out', immediateRender: false }, 0);
    s.drop(seam.obj, 0.66, 0.15);
    const brain = sprite(s, { draw: drawBrain, w: 0.85, aspect: 0.8, px: 256, at: s.p(0, 0.95, 0.1), blend: 'alpha', opacity: 0, renderOrder: 29 });
    const peek = s.p(0, 1.3, 0.1);
    s.tl.set(brain.mat, { opacity: 1 }, 0.16);
    s.tl.to(brain.obj.position, { x: peek.x, y: peek.y, z: peek.z, duration: 0.16, ease: 'back.out(2.4)' }, 0.16);
    s.tl.to(brain.mesh.rotation, { z: 0.12, duration: 0.08, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.3);
    s.at(0.18, () => s.fx.sfx('card_place', { volume: 0.32, rate: 1.9 }));
    s.drop(brain.obj, 0.6, 0.12);

    const sc = s.p(1.08, 0.1, 0.2);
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
      s.fx.beam(sc, to, { color: '#D9A3A0', width: 0.22, duration: 0.36, intensity: 4, attack: 0.04 });
      s.fx.sphere(sc, { color: '#F0C8C4', radius: 0.32, duration: 0.3, intensity: 3 });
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
    const tex = [canvasTex(s, silhouette(WOLF, '#F2F2F4', '#8A90B8', '#1A1C2C'), 256, 0.75), canvasTex(s, silhouette(WOLF, '#0A0B12', '#EDEDED', '#EDEDED'), 256, 0.75)];
    tex.forEach((tx, i) => {
      const side = i ? 1 : -1;
      const [d] = planes(s, tx, 1, 0.62, { aspect: 0.75, blend: 'alpha', opacity: 0 });
      d.mesh.scale.x = side;
      const t0 = 0.22 + i * 0.07;
      s.tl.set(d.mat, { opacity: 1 }, t0);
      fly(s, d.obj, { from: floorPt(s, side * 0.15, 0.2, 0.05), to: floorPt(s, side * 1.45, 0.55, 0.1), t: t0, dur: 0.46, arc: 0.45, ease: 'power1.inOut' });
      s.tl.fromTo(d.mesh.rotation, { z: side * 0.45 }, { z: -side * 0.45, duration: 0.46, ease: 'none', immediateRender: false }, t0);
      s.tl.to(d.mat, { opacity: 0, duration: 0.12 }, t0 + 0.38);
      s.drop(d.obj, t0 + 0.52, 0.02);
      s.at(t0, () => smoke(s, floorPt(s, side * 0.15, 0.2, 0.05), { color: ['#0A0A14', '#1A1C2C'], count: 6, spread: 0.15, opacity: [0.35, 0.5] }));
    });
    s.at(0.22, () => s.fx.sfx('vfx_shadow', { volume: 0.34, rate: 1.35 }));
    s.at(0.26, () => s.fx.sfx('mythic_rumble', { volume: 0.26, rate: 1.8 }));
  },

  // Blackbeard — Yami Yami: a black hole opens beside him and swallows chips of the vault; then the Gura Gura fist
  // cracks the very air, every slab on the table shudders, and he laughs: «ZEHAHAHA!»
  barbanera: (s) => {
    const vc = s.p(-0.8, -0.3, 0.22);
    s.fx.sphere(vc, { mode: 'void', color: '#7A4AB0', radius: 0.42, duration: 0.8, grow: 0.16, intensity: 3 });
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

    const cp = s.p(0.75, 0.28, 0.15);
    emblem(s, drawSkyCrack, { t: 0.44, at: cp, w: 1.15, px: 384, blend: 'add', hold: 0.32, pop: 0.06, ease: 'power4.out' });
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
};

export default SET;
