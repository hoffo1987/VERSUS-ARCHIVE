import * as THREE from 'three/webgpu';
import { drape } from '../../entrances/epic/cloth';
import { parts, strand } from './miniature';
import { hand } from './hand';
import { chainAlong } from './chain';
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
  ngonPts,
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
  streaks,
  text,
  word,
} from '../kit';

/** Signatures — set "shadow-frost" (see ../kit.ts for the contract). */

/* ── shared helpers ──────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const HZ = new THREE.Vector3();

type Pt = readonly [number, number];

/** Horizontal unit vector from the slab toward the camera. */
function fwd(s: Sig, out = HZ): THREE.Vector3 {
  return out.set(s.toCam.x, 0, s.toCam.z).normalize();
}

/** Point on the pedestal disc: x along the camera's right, z horizontally toward the camera, lifted by `lift`. */
function floorPt(s: Sig, x: number, z = 0, lift = 0.015, out = new THREE.Vector3()): THREE.Vector3 {
  const f = fwd(s);
  return out.copy(s.disc).addScaledVector(s.right, x).addScaledVector(f, z).setY(s.disc.y + lift);
}

/** Yaw (around world y) that turns local +x toward the horizontal direction (dx, dz). */
function yawOf(dx: number, dz: number): number {
  return Math.atan2(-dz, dx);
}

/** Camera-aligned group at `at`: its children use screen-plane coordinates (x right, y up, z toward camera). */
function rig(s: Sig, at: Vec3In = s.center): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  toVec3(at, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** `count` planes sharing one canvas texture (own material each, so they fade independently). */
function planes(
  s: Sig,
  tex: THREE.Texture,
  count: number,
  w: number,
  o: {
    aspect?: number;
    blend?: 'add' | 'alpha';
    color?: THREE.ColorRepresentation;
    opacity?: number;
    billboard?: boolean;
    parent?: THREE.Object3D;
    renderOrder?: number;
  } = {},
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

/** shapeGeo, with its centring undone: the shape's own (0, 0) stays the mesh origin (hilts, tips, pivots). */
function anchored(pts: readonly Pt[], depth: number, bevel = 0): THREE.ExtrudeGeometry {
  const g = shapeGeo(pts, depth, bevel);
  let x0 = Infinity;
  let x1 = -Infinity;
  let y0 = Infinity;
  let y1 = -Infinity;
  for (const [x, y] of pts) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
  return g;
}

/** Tube along `curve` tapering toward its end (`end` = tip radius fraction). Grows with setDrawRange. */
function taperedTube(curve: THREE.Curve<THREE.Vector3>, segs: number, r: number, radial: number, end = 0.18): THREE.TubeGeometry {
  const g = new THREE.TubeGeometry(curve, segs, r, radial, false);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const P = new THREE.Vector3();
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const u = i / segs;
    curve.getPointAt(u, P);
    const k = 1 - (1 - end) * Math.pow(u, 1.4);
    for (let j = 0; j <= radial; j++) {
      const idx = i * (radial + 1) + j;
      v.fromBufferAttribute(pos, idx).sub(P).multiplyScalar(k).add(P);
      pos.setXYZ(idx, v.x, v.y, v.z);
    }
  }
  pos.needsUpdate = true;
  return g;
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

/* ── shapes & canvas art ─────────────────────────────────────────────────── */

const JACKAL: readonly Pt[] = [
  [-0.24, 0.07], [0.5, 0.07], [0.5, 0.0], [-0.04, 0.0], [-0.07, -0.05], [-0.1, -0.21], [-0.21, -0.21], [-0.2, -0.03], [-0.25, 0.01],
];
const HEEL: readonly Pt[] = [
  [-0.39, 0.61], [-0.07, 0.55], [-0.1, 0.34], [-0.12, 0.09], [-0.11, -0.05], [0.01, -0.24],
  [0.17, -0.4], [0.32, -0.45], [0.39, -0.52], [0.37, -0.59], [0.07, -0.61], [-0.04, -0.51],
  [-0.15, -0.32], [-0.26, -0.25], [-0.31, -0.61], [-0.35, -0.61], [-0.35, -0.18], [-0.3, 0.04],
  [-0.35, 0.15], [-0.38, 0.36],
];
const GOBLET: readonly Pt[] = [
  [0, 0], [0.07, 0], [0.07, 0.012], [0.016, 0.03], [0.012, 0.12], [0.022, 0.14], [0.075, 0.175], [0.088, 0.27], [0.08, 0.272], [0.068, 0.185], [0, 0.16],
];
const KEY_TEETH: readonly Pt[] = [
  [0, 0], [0.16, 0], [0.16, 0.05], [0.12, 0.05], [0.12, 0.1], [0.07, 0.1], [0.07, 0.055], [0.03, 0.055], [0.03, 0.12], [0, 0.12],
];
const GREAT_KNIFE: readonly Pt[] = [[0, 0], [0.22, 0.09], [1.0, 0.2], [1.08, 0.2], [1.08, -0.05], [0.2, -0.03]];
const SCIMITAR: readonly Pt[] = [
  [0, 0.025], [0.25, 0.045], [0.5, 0.09], [0.66, 0.16], [0.76, 0.26], [0.72, 0.12], [0.55, 0.0], [0.3, -0.04], [0, -0.025],
];
const NAIL: readonly Pt[] = [[0.06, -0.017], [0.44, -0.013], [0.49, 0], [0.44, 0.013], [0.06, 0.017]];

const drawEye: Draw = (c, w, h) => {
  const lid = () => {
    c.beginPath();
    c.moveTo(w * 0.05, h / 2);
    c.quadraticCurveTo(w / 2, -h * 0.12, w * 0.95, h / 2);
    c.quadraticCurveTo(w / 2, h * 1.12, w * 0.05, h / 2);
    c.closePath();
  };
  c.save();
  lid();
  c.clip();
  radial(c, w / 2, h / 2, w * 0.46, [[0, '#FFE0D0'], [0.18, '#FF3A2A'], [0.55, '#A00014'], [1, '#2A0006']]);
  c.fillStyle = '#000000';
  c.beginPath();
  c.ellipse(w / 2, h / 2, w * 0.04, h * 0.4, 0, 0, TAU);
  c.fill();
  c.restore();
  glow(c, '#FF2020', 8, () => {
    c.strokeStyle = '#FF6A50';
    c.lineWidth = 2.5;
    lid();
    c.stroke();
  });
};

const drawFlower: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  for (let i = 0; i < 5; i++) {
    const a = -Math.PI / 2 + (i * TAU) / 5;
    c.save();
    c.translate(cx + Math.cos(a) * w * 0.2, cy + Math.sin(a) * h * 0.2);
    c.rotate(a + Math.PI / 2);
    const g = c.createLinearGradient(0, -h * 0.2, 0, h * 0.2);
    g.addColorStop(0, '#CFE6FF');
    g.addColorStop(1, '#3E7FD6');
    c.fillStyle = g;
    c.strokeStyle = '#0F4A4A';
    c.lineWidth = w * 0.022;
    c.beginPath();
    c.ellipse(0, 0, w * 0.12, h * 0.2, 0, 0, TAU);
    c.fill();
    c.stroke();
    c.restore();
  }
  radial(c, cx, cy, w * 0.12, [[0, '#FFF6CC'], [0.6, '#E6C25A'], [1, 'rgba(201,164,76,0)']]);
};

const behelitFace =
  (open: boolean): Draw =>
  (c, w, h) => {
    c.strokeStyle = '#2A0006';
    c.fillStyle = '#2A0006';
    c.lineWidth = w * 0.035;
    const eye = (x: number, y: number, r: number, rot: number) => {
      c.save();
      c.translate(x, y);
      c.rotate(rot);
      if (open) {
        c.fillStyle = '#F4E6D8';
        c.beginPath();
        c.ellipse(0, 0, r, r * 0.55, 0, 0, TAU);
        c.fill();
        c.fillStyle = '#1A0004';
        c.beginPath();
        c.arc(0, 0, r * 0.38, 0, TAU);
        c.fill();
      } else {
        c.beginPath();
        c.moveTo(-r, 0);
        c.quadraticCurveTo(0, r * 0.5, r, 0);
        c.stroke();
      }
      c.restore();
    };
    // the Behelit's features are all in the wrong place
    eye(w * 0.32, h * 0.26, w * 0.12, 0.4);
    eye(w * 0.68, h * 0.5, w * 0.11, -0.6);
    c.beginPath();
    c.moveTo(w * 0.42, h * 0.5);
    c.lineTo(w * 0.5, h * 0.6);
    c.lineTo(w * 0.4, h * 0.62);
    c.stroke();
    c.beginPath();
    c.ellipse(w * 0.36, h * 0.8, w * 0.05, h * 0.1, 0.2, 0, TAU);
    if (open) c.fill();
    else c.stroke();
  };

const drawBrand: Draw = (c, w, h) => {
  glow(c, '#FF1A3A', w * 0.06, () => {
    c.strokeStyle = '#E0102A';
    c.lineWidth = w * 0.06;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(w * 0.5, h * 0.1);
    c.lineTo(w * 0.5, h * 0.74);
    c.quadraticCurveTo(w * 0.5, h * 0.9, w * 0.34, h * 0.9);
    c.stroke();
    c.beginPath();
    c.moveTo(w * 0.24, h * 0.62);
    c.quadraticCurveTo(w * 0.42, h * 0.3, w * 0.78, h * 0.28);
    c.stroke();
    c.beginPath();
    c.moveTo(w * 0.5, h * 0.3);
    c.lineTo(w * 0.66, h * 0.08);
    c.stroke();
  });
  c.fillStyle = '#B0001C';
  for (const [x, y, l] of [[0.34, 0.92, 0.05], [0.5, 0.78, 0.1], [0.27, 0.64, 0.08], [0.76, 0.3, 0.07]] as const) {
    c.fillRect(w * x - w * 0.008, h * y, w * 0.016, h * l);
    c.beginPath();
    c.arc(w * x, h * (y + l), w * 0.016, 0, TAU);
    c.fill();
  }
};

const drawTsukuyomi: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  const R = w * 0.4;
  glow(c, '#FF1A2E', w * 0.08, () => {
    c.fillStyle = '#B81A30';
    c.beginPath();
    c.arc(cx, cy, R, 0, TAU);
    c.fill();
  });
  radial(c, cx - R * 0.25, cy - R * 0.3, R * 0.9, [[0, 'rgba(255,140,140,0.4)'], [1, 'rgba(255,90,90,0)']]);
  c.fillStyle = '#10050A';
  for (let i = 0; i < 3; i++) {
    c.save();
    c.translate(cx, cy);
    c.rotate((i * TAU) / 3);
    c.beginPath();
    c.moveTo(R * 0.06, -R * 0.12);
    c.quadraticCurveTo(R * 0.62, -R * 0.42, R * 0.8, R * 0.16);
    c.quadraticCurveTo(R * 0.42, -R * 0.04, R * 0.02, R * 0.14);
    c.closePath();
    c.fill();
    c.restore();
  }
  c.beginPath();
  c.arc(cx, cy, R * 0.15, 0, TAU);
  c.fill();
  c.strokeStyle = '#10050A';
  c.lineWidth = R * 0.05;
  c.beginPath();
  c.arc(cx, cy, R * 0.96, 0, TAU);
  c.stroke();
};


const drawShoji: Draw = (c, w, h) => {
  c.fillStyle = '#1A060C';
  c.fillRect(0, 0, w, h);
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#F6D3DF');
  g.addColorStop(0.6, '#E07AA0');
  g.addColorStop(1, '#8E1048');
  c.fillStyle = g;
  c.fillRect(w * 0.1, h * 0.04, w * 0.8, h * 0.92);
  c.strokeStyle = '#1A060C';
  c.lineWidth = w * 0.035;
  for (let i = 1; i < 3; i++) {
    const x = w * (0.1 + (0.8 * i) / 3);
    c.beginPath();
    c.moveTo(x, h * 0.04);
    c.lineTo(x, h * 0.96);
    c.stroke();
  }
  for (let j = 1; j < 7; j++) {
    const y = h * (0.04 + (0.92 * j) / 7);
    c.beginPath();
    c.moveTo(w * 0.1, y);
    c.lineTo(w * 0.9, y);
    c.stroke();
  }
};

const drawSplat: Draw = (c, w, h) => {
  c.fillStyle = '#9E1010';
  c.strokeStyle = '#9E1010';
  c.beginPath();
  c.arc(w / 2, h / 2, w * 0.28, 0, TAU);
  c.fill();
  for (let i = 0; i < 11; i++) {
    const a = i * 2.39;
    const r = w * (0.26 + (i % 3) * 0.07);
    const rr = w * (0.025 + (i % 4) * 0.012);
    c.beginPath();
    c.arc(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r, rr, 0, TAU);
    c.fill();
    c.lineWidth = rr;
    c.beginPath();
    c.moveTo(w / 2, h / 2);
    c.lineTo(w / 2 + Math.cos(a) * r, h / 2 + Math.sin(a) * r);
    c.stroke();
  }
  radial(c, w * 0.44, h * 0.44, w * 0.16, [[0, 'rgba(255,140,140,0.5)'], [1, 'rgba(255,140,140,0)']]);
};

const drawShadowThread: Draw = (c, w, h) => {
  c.fillStyle = 'rgba(6,8,6,0.95)';
  c.beginPath();
  c.moveTo(0, h * 0.1);
  for (let i = 1; i <= 20; i++) {
    const u = i / 20;
    c.lineTo(u * w * 0.94, h * (0.5 - 0.4 * (1 - u * 0.8)) + Math.sin(i * 2.3) * h * 0.035);
  }
  for (let i = 20; i >= 0; i--) {
    const u = i / 20;
    c.lineTo(u * w * 0.94, h * (0.5 + 0.4 * (1 - u * 0.8)) + Math.sin(i * 1.9) * h * 0.035);
  }
  c.closePath();
  c.fill();
  c.beginPath();
  c.arc(w * 0.94, h / 2, h * 0.16, 0, TAU);
  c.fill();
};

const drawSoldier: Draw = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(8,6,20,0.98)');
  g.addColorStop(0.65, 'rgba(22,14,54,0.92)');
  g.addColorStop(1, 'rgba(60,36,150,0)');
  c.fillStyle = g;
  c.beginPath();
  c.arc(w * 0.5, h * 0.15, w * 0.14, 0, TAU);
  c.fill();
  for (const sg of [-1, 1]) {
    c.beginPath();
    c.moveTo(w * (0.5 + sg * 0.1), h * 0.1);
    c.lineTo(w * (0.5 + sg * 0.24), h * 0.01);
    c.lineTo(w * (0.5 + sg * 0.15), h * 0.14);
    c.closePath();
    c.fill();
  }
  c.beginPath();
  c.moveTo(w * 0.5, h * 0.2);
  c.lineTo(w * 0.84, h * 0.27);
  c.lineTo(w * 0.94, h * 0.37);
  c.lineTo(w * 0.8, h * 0.62);
  c.lineTo(w * 0.88, h * 0.99);
  c.lineTo(w * 0.7, h * 0.9);
  c.lineTo(w * 0.6, h);
  c.lineTo(w * 0.5, h * 0.9);
  c.lineTo(w * 0.4, h);
  c.lineTo(w * 0.3, h * 0.9);
  c.lineTo(w * 0.12, h * 0.99);
  c.lineTo(w * 0.2, h * 0.62);
  c.lineTo(w * 0.06, h * 0.37);
  c.lineTo(w * 0.16, h * 0.27);
  c.closePath();
  c.fill();
  glow(c, '#8F7BFF', w * 0.08, () => {
    c.fillStyle = '#D6CCFF';
    c.fillRect(w * 0.4, h * 0.145, w * 0.07, h * 0.012);
    c.fillRect(w * 0.53, h * 0.145, w * 0.07, h * 0.012);
  });
};

const drawUmbra: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  const R = w * 0.46;
  glow(c, '#E8C25A', w * 0.04, () => {
    c.strokeStyle = '#FFE6A0';
    c.lineWidth = w * 0.012;
    for (const k of [1, 0.84, 0.52]) {
      c.beginPath();
      c.arc(cx, cy, R * k, 0, TAU);
      c.stroke();
    }
    for (const off of [0, Math.PI]) poly(c, ngonPts(cx, cy, R * 0.82, 3, off - Math.PI / 2), { stroke: '#FFE6A0', lineWidth: w * 0.01 });
    c.fillStyle = '#FFE6A0';
    for (let i = 0; i < 24; i++) {
      const a = (i * TAU) / 24;
      c.beginPath();
      c.arc(cx + Math.cos(a) * R * 0.92, cy + Math.sin(a) * R * 0.92, w * (i % 2 ? 0.006 : 0.011), 0, TAU);
      c.fill();
    }
  });
  // crescent moon at the heart of the circle
  c.fillStyle = '#FFE6A0';
  c.beginPath();
  c.arc(cx, cy, R * 0.3, 0, TAU);
  c.fill();
  c.globalCompositeOperation = 'destination-out';
  c.beginPath();
  c.arc(cx + R * 0.13, cy - R * 0.07, R * 0.27, 0, TAU);
  c.fill();
  c.globalCompositeOperation = 'source-over';
};

const drawButterfly: Draw = (c, w, h) => {
  glow(c, '#B07CFF', w * 0.08, () => {
    c.fillStyle = '#D9C2FF';
    for (const sg of [-1, 1]) {
      c.beginPath();
      c.ellipse(w / 2 + sg * w * 0.2, h * 0.38, w * 0.19, h * 0.24, sg * 0.5, 0, TAU);
      c.fill();
      c.beginPath();
      c.ellipse(w / 2 + sg * w * 0.15, h * 0.7, w * 0.12, h * 0.16, -sg * 0.4, 0, TAU);
      c.fill();
    }
    c.fillRect(w * 0.485, h * 0.3, w * 0.03, h * 0.5);
  });
};

function drawCodec(c: CanvasRenderingContext2D, w: number, h: number, line: boolean): void {
  const G = '#7CFFA0';
  c.fillStyle = 'rgba(30,90,45,0.45)';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = G;
  c.lineWidth = 4;
  c.strokeRect(6, 6, w - 12, h - 12);
  c.strokeRect(w * 0.06, h * 0.14, w * 0.2, h * 0.56);
  if (line) {
    text(c, '140.85', { x: w * 0.62, y: h * 0.2, size: h * 0.15, font: 'mono', weight: 700, fill: G });
    text(c, 'PTT', { x: w * 0.62, y: h * 0.33, size: h * 0.07, font: 'mono', weight: 700, fill: G });
    ['KEPT YOU', 'WAITING,', 'HUH?'].forEach((ln, i) =>
      glow(c, '#7CFFA0', h * 0.04, () => text(c, ln, { x: w * 0.62, y: h * (0.49 + i * 0.165), size: h * 0.16, font: 'mono', weight: 700, fill: '#E8FFEE', maxWidth: w * 0.64 })),
    );
  } else {
    text(c, '140.85', { x: w * 0.62, y: h * 0.36, size: h * 0.28, font: 'mono', weight: 700, fill: G });
    text(c, 'PTT', { x: w * 0.62, y: h * 0.6, size: h * 0.09, font: 'mono', weight: 700, fill: G });
  }
  c.fillStyle = 'rgba(0,0,0,0.4)';
  for (let y = 0; y < h; y += 4) c.fillRect(0, y, w, 1.5);
}

const drawClock: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  const R = w * 0.46;
  const NUM = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  glow(c, '#FFD54F', w * 0.02, () => {
    c.strokeStyle = '#FFE9A8';
    c.lineWidth = w * 0.008;
    c.beginPath();
    c.arc(cx, cy, R, 0, TAU);
    c.stroke();
    c.beginPath();
    c.arc(cx, cy, R * 0.8, 0, TAU);
    c.stroke();
    NUM.forEach((n, i) => {
      const a = -Math.PI / 2 + (i * TAU) / 12;
      text(c, n, { x: cx + Math.cos(a) * R * 0.9, y: cy + Math.sin(a) * R * 0.9, size: w * 0.04, font: 'serif', weight: 700, fill: '#FFE9A8' });
    });
  });
};

const drawKnightMask: Draw = (c, w, h) => {
  glow(c, '#FFFFFF', w * 0.08, () => {
    c.fillStyle = '#F6F6F8';
    for (const sg of [-1, 1]) {
      c.beginPath();
      c.moveTo(w * (0.5 + sg * 0.2), h * 0.5);
      c.quadraticCurveTo(w * (0.5 + sg * 0.34), h * 0.2, w * (0.5 + sg * 0.26), h * 0.04);
      c.quadraticCurveTo(w * (0.5 + sg * 0.2), h * 0.26, w * (0.5 + sg * 0.08), h * 0.42);
      c.closePath();
      c.fill();
    }
    c.beginPath();
    c.ellipse(w * 0.5, h * 0.66, w * 0.25, h * 0.25, 0, 0, TAU);
    c.fill();
  });
  c.fillStyle = '#0E0E16';
  for (const x of [0.41, 0.59]) {
    c.beginPath();
    c.ellipse(w * x, h * 0.68, w * 0.06, h * 0.1, 0, 0, TAU);
    c.fill();
  }
};

const drawAnkh: Draw = (c, w, h) => {
  glow(c, '#82B1FF', w * 0.08, () => {
    c.strokeStyle = '#E3ECFF';
    c.lineWidth = w * 0.09;
    c.beginPath();
    c.ellipse(w / 2, h * 0.26, w * 0.17, h * 0.17, 0, 0, TAU);
    c.stroke();
    c.beginPath();
    c.moveTo(w / 2, h * 0.43);
    c.lineTo(w / 2, h * 0.94);
    c.stroke();
    c.beginPath();
    c.moveTo(w * 0.2, h * 0.5);
    c.lineTo(w * 0.8, h * 0.5);
    c.stroke();
  });
};


const drawLazarus: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  radial(c, cx, cy, w * 0.5, [[0, 'rgba(30,170,70,0.96)'], [0.4, 'rgba(10,105,38,0.94)'], [0.78, 'rgba(6,66,24,0.8)'], [1, 'rgba(4,40,14,0)']]);
  radial(c, cx, cy, w * 0.14, [[0, 'rgba(200,255,190,0.75)'], [1, 'rgba(120,255,140,0)']]);
  glow(c, '#7CFF8A', w * 0.02, () => {
    c.strokeStyle = 'rgba(205,255,195,0.9)';
    c.lineWidth = w * 0.009;
    for (let i = 1; i <= 4; i++) {
      c.beginPath();
      c.arc(cx, cy, w * 0.1 * i, 0, TAU);
      c.stroke();
    }
  });
};

const drawCape: Draw = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#5A0010');
  g.addColorStop(0.5, '#B3001B');
  g.addColorStop(1, '#7A0012');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, 0);
  c.bezierCurveTo(w * 0.23, h * 0.21, w * 0.72, h * 0.19, w, 0);
  c.bezierCurveTo(w * 0.8, h * 0.26, w * 1.01, h * 0.61, w, h * 0.95);
  const teeth = 24;
  for (let i = 0; i <= teeth; i++) {
    const u = 1 - i / teeth;
    const tip = h * (0.94 + 0.055 * Math.cos(i * 2.5));
    c.quadraticCurveTo(w * (u + 0.01), h * (0.82 + 0.07 * Math.cos(i)), w * u, i % 2 ? tip : h * (0.65 + 0.19 * Math.cos(i * 2.3)));
  }
  c.bezierCurveTo(w * -0.07, h * 0.38, w * 0.18, h * 0.29, 0, 0);
  c.closePath();
  c.fill();
  c.save();
  c.clip();
  c.strokeStyle = 'rgba(30,0,6,0.5)';
  c.lineWidth = w * 0.012;
  for (const x of [0.2, 0.26, 0.33, 0.45, 0.58, 0.72, 0.81]) {
    c.beginPath();
    c.moveTo(w * 0.5, h * 0.05);
    c.quadraticCurveTo(w * x, h * 0.4, w * (x * 1.3 - 0.15), h * 0.85);
    c.stroke();
  }
  c.restore();
};


/* ── the set ─────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // All For One — six stolen Quirks blink into a ring, crimson grab-lines snap onto each and reel them into a black hole behind him.
  'all-for-one': (s) => {
    const cols = ['#FF5A3C', '#46C8FF', '#9DFF5A', '#FFD34A', '#C77DFF', '#FF7FC8'];
    const x = s.fit(-1.11, -0.934);
    const palm = rig(s, s.p(x, 0.079, 0.042));
    const grip = hand(s, palm, '#B89D97', '#D6B6AA');
    const graft = parts(s, palm);
    graft.rod('#1C1B24', [0, -0.455, 0], [0, -0.211, 0], 0.143, 0.116);
    graft.rod('#C9BDBC', [0, -0.235, 0], [0, -0.176, 0], 0.122, 0.103);
    graft.ball('#290817', [0, -0.008, 0.064], [0.062, 0.065, 0.014]);
    graft.ring('+#BC2439', [0, -0.008, 0.074], 0.057, 0.009);
    const aperture = graft.ball('+#FF5364', [0, -0.008, 0.081], [0.015, 0.015, 0.009]);
    const size = s.fit(1.946, 1.584);
    popIn(s, palm, 0, 0.156, size, 'power2.out');
    palm.rotation.set(-0.15, 0.317, 0.213);
    const hold = { f: 0.774, spread: 0 };
    const clamp = () => grip.pose(hold.f, hold.spread, hold.f * 0.849);
    clamp();
    s.tl.to(hold, { f: 0.094, spread: 0.183, duration: 0.184, ease: 'power2.out', onUpdate: clamp }, 0.01);
    s.tl.to(hold, { f: 0.985, spread: 0, duration: 0.236, ease: 'power3.in', onUpdate: clamp }, 0.512);
    s.tl.to(palm.rotation, { z: -0.197, y: -0.16, duration: 0.285 }, 0.534);
    s.drop(palm, 0.912, 0.242);
    const core = s.p(x + 0.05, 0.103, 0.196);
    cols.forEach((col, i) => {
      const a = 0.35 + (i / cols.length) * TAU;
      const at = s.p(Math.cos(a) * s.fit(1.278, 1.024), Math.sin(a) * 1.165, -0.32);
      const orb = prop(s, new THREE.IcosahedronGeometry(0.111, 1), glowMat(s, col, { intensity: 2.8, fresnel: true }).material, at);
      popIn(s, orb, i * 0.025, 0.16);
      s.at(i * 0.025, () => motes(s, at, { color: [col, '#FFFFFF'], count: 6, spread: 0.08 }));
      s.at(0.2 + i * 0.02, () => {
        const port = aperture.getWorldPosition(new THREE.Vector3());
        s.fx.bolt(port, at, { color: '#B3203A', width: 0.02, jitter: 0.07, segments: 10, branches: 0, duration: 0.18, intensity: 2.6 });
      });
      moveTo(s, orb, core, 0.34 + i * 0.025, 0.22, {
        ease: 'power3.in',
        trail: col,
        width: 0.045,
        onArrive: () => {
          orb.visible = false;
        },
      });
      s.drop(orb, 0.72, 0.04);
    });
    s.at(0.2, () => s.fx.sfx('synergy_link', { volume: 0.32, rate: 0.62 }));
    s.at(0.337, () => {
      s.fx.sphere(core, { mode: 'void', color: '#C0283A', radius: 0.214, duration: 0.428, grow: 0.138, intensity: 3 });
      s.fx.sfx('mythic_void', { volume: 0.4, rate: 1.25 });
    });
    s.at(0.744, () => {
      s.fx.shockwave(core, { color: '#C0283A', radius: 1.45, duration: 0.45, facing: 'camera', intensity: 2.2, thickness: 0.05 });
      s.fx.light(core, { color: '#C0283A', intensity: 7, duration: 0.5, distance: 5 });
      sparks(s, core, { color: cols, count: 26, speed: [2, 5] });
      s.fx.shake(0.12);
    });
  },

  // Alucard — a swarm of crimson eyes opens in the dark around him, then the Jackal swings in and fires: muzzle blast, ejected casing.
  'alucard-hellsing': (s) => {
    const eyes = planes(s, canvasTex(s, drawEye, 128, 0.5), 9, 0.26, { aspect: 0.5, blend: 'add', opacity: 0 });
    eyes.forEach((e, i) => {
      const a = (i / eyes.length) * TAU + s.rng() * 0.35;
      s.p(Math.cos(a) * (0.8 + s.rng() * 0.28), Math.sin(a) * (1.06 + s.rng() * 0.2), -0.22, e.obj.position);
      e.obj.scale.setScalar(0.7 + s.rng() * 0.6);
      e.mesh.scale.y = 0.04;
      const t0 = 0.02 + s.rng() * 0.16;
      s.tl.set(e.mat, { opacity: 1 }, t0);
      s.tl.to(e.mesh.scale, { y: 1, duration: 0.1, ease: 'power2.out' }, t0);
      s.tl.to(e.mesh.scale, { y: 0.06, duration: 0.05, yoyo: true, repeat: 1, ease: 'power1.inOut' }, t0 + 0.2 + s.rng() * 0.12);
      s.tl.to(e.mesh.scale, { y: 0.02, duration: 0.08, ease: 'power2.in' }, 0.6 + i * 0.012);
      s.drop(e.obj, 0.72, 0.05);
    });
    smoke(s, s.p(0, 0, -0.32), { color: ['#16030A', '#2A0A10'], count: 9, spread: 0.75, opacity: [0.3, 0.45] });

    // the Jackal: long black 13mm pistol
    const g = rig(s, s.p(1.0, 0.3, 0.12));
    const gun = prop(s, anchored(JACKAL, 0.035, 0.006), solidMat(s, '#2E2E38', { metal: 0.85, rough: 0.4, emissive: '#2A0008', emissiveIntensity: 0.6 }), undefined, g);
    gun.rotation.z = 1.1;
    popIn(s, g, 0.26, 0.14, 1.3);
    s.tl.to(gun.rotation, { z: 0.3, duration: 0.16, ease: 'back.out(2)' }, 0.26);
    const mz = new THREE.Vector3();
    const dir = new THREE.Vector3();
    s.at(0.44, () => {
      gun.updateWorldMatrix(true, false);
      gun.localToWorld(mz.set(0.5, 0.035, 0));
      dir.copy(s.right).multiplyScalar(Math.cos(0.3)).addScaledVector(s.up, Math.sin(0.3)).normalize();
      glint(s, mz, { color: '#FFE2B0', size: 0.5, life: 0.2 });
      sparks(s, mz, { dir, cone: 0.35, count: 18, speed: [4, 9], color: ['#FFD08A', '#FF6A3A'], gravity: 2 });
      streaks(s, mz, dir, { count: 6, color: ['#FFE2B0', '#FFFFFF'], spread: 0.02 });
      smoke(s, mz, { color: ['#3A3030', '#22181A'], count: 5, spread: 0.06, size: [0.12, 0.22] });
      s.fx.light(mz, { color: '#FF7A3A', intensity: 14, duration: 0.22, distance: 4 });
      s.fx.sfx('clash_hit', { volume: 0.5, rate: 0.72 });
      s.fx.shake(0.1);
    });
    s.tl.to(gun.rotation, { z: 0.75, duration: 0.05, ease: 'power2.out' }, 0.44);
    s.tl.to(gun.rotation, { z: 0.3, duration: 0.22, ease: 'power2.inOut' }, 0.49);
    const casing = prop(s, new THREE.CylinderGeometry(0.014, 0.014, 0.05, 10), solidMat(s, '#D9A441', { metal: 0.95, rough: 0.2, emissive: '#5A3A00' }));
    const land = floorPt(s, 1.25, 0.3, 0.02);
    fly(s, casing, {
      from: s.p(0.98, 0.4, 0.14),
      to: land,
      t: 0.46,
      dur: 0.42,
      arc: 0.35,
      spin: [14, 3, 9],
      onArrive: () => {
        sparks(s, land, { count: 5, speed: [0.6, 1.6], color: ['#FFE0A0', '#D9A441'] });
        s.fx.sfx('ui_click', { volume: 0.28, rate: 2.2 });
      },
    });
    s.drop(casing, 1.0, 0.15);
    s.drop(g, 0.95, 0.2);
  },

  // Esdeath — Weissschnabel: a fan of ice javelins crystallises above her, time freezes for a heartbeat (Mahapadma), then they rain into the stone round the pedestal.
  esdeath: {
    offset: 0.06,
    main: (s) => {
      const ice = solidMat(s, '#DDF4FF', { metal: 0.1, rough: 0.06, emissive: '#6EC6FF', emissiveIntensity: 0.75, opacity: 0.92 });
      const holder = s.fx.add(new THREE.Group());
      const targets: [number, number][] = [[-1.0, 0.1], [-0.78, 0.38], [-0.52, 0.55], [0.05, -0.6], [0.52, 0.55], [0.78, 0.38], [1.0, 0.1]];
      const dir = new THREE.Vector3();
      const lance = s.fx.track(new THREE.ConeGeometry(0.086, 0.789, 6));
      const m = parts(s, holder);
      const frost = solidMat(s, '#66ADDE', { rough: 0.088, emissive: '#268CD6', emissiveIntensity: 0.62, opacity: 0.836 });
      targets.forEach(([tx, tz], i) => {
        const a = Math.PI * (0.88 - 0.76 * (i / (targets.length - 1)));
        const from = s.p(Math.cos(a) * s.fit(1.364, 1.143), 0.478 + Math.sin(a) * 0.879, -0.29);
        const hit = floorPt(s, tx, tz, 0);
        dir.subVectors(hit, from).normalize();
        const spear = new THREE.Group();
        holder.add(spear);
        spear.position.copy(from);
        const point = m.part(lance, ice, [0, 0, 0], spear);
        point.scale.y = 0.773;
        s.tl.to(point.scale, { y: 1.16, duration: 0.167, ease: 'power1.in' }, 0.289 + i * 0.025);
        const seal = new THREE.Group();
        seal.position.copy(hit);
        holder.add(seal);
        seal.rotation.y = a;
        for (let k = 0; k < 3; k++) {
          const angle = k * TAU / 3;
          const fin = m.part(lance, frost, [0.063 * Math.cos(angle), -0.117, 0.063 * Math.sin(angle)], spear);
          fin.scale.set(0.473, 0.678, 0.511);
          fin.rotation.set(-0.174 * Math.sin(angle), 0, 0.174 * Math.cos(angle));
          const branch = m.part(lance, ice, [0.189 * Math.cos(angle), 0.009, 0.189 * Math.sin(angle)], seal);
          branch.quaternion.setFromUnitVectors(UP, new THREE.Vector3(Math.cos(angle), 0.006, Math.sin(angle)).normalize());
          branch.scale.set(0.31, 0.488, 0.22);
          const tooth = m.part(lance, frost, [0.085 * Math.cos(angle), 0.114, 0.085 * Math.sin(angle)], seal);
          tooth.scale.set(0.719, 0.339 + 0.056 * (k % 2), 0.627);
          tooth.rotation.set(0.65 * Math.sin(angle), angle, -0.65 * Math.cos(angle));
        }
        popIn(s, seal, 0.45 + i * 0.025, 0.147, 1, 'power3.out');
        spear.quaternion.setFromUnitVectors(UP, dir);
        popIn(s, spear, i * 0.03, 0.136, 1, 'back.out(1.83)');
        const rest = hit.clone().addScaledVector(dir, -0.239);
        moveTo(s, spear, rest, 0.34 + i * 0.025, 0.11, {
          ease: 'power3.in',
          trail: '#BFE9FF',
          width: 0.05,
          onArrive: () => {
            shards(s, hit, { color: ['#FFFFFF', '#CFEFFF', '#6EC6FF'], count: 8, speed: [0.8, 2.4], cone: 0.9 });
            s.fx.shockwave(hit, { color: '#BFE9FF', radius: 0.38, duration: 0.35, facing: 'y', intensity: 2, thickness: 0.1 });
            if (i === targets.length - 1) {
              s.fx.shake(0.14);
              s.fx.sfx('clash_crack', { volume: 0.32, rate: 1.6 });
            }
          },
        });
      });
      motes(s, s.p(0, 0.9, -0.3), { color: ['#FFFFFF', '#BFE9FF'], count: 20, spread: [1.2, 0.4, 0.1] });
      // Mahapadma: the world holds still for a beat
      s.at(0.24, () => {
        s.fx.hitStop(0.05);
        s.fx.flash('#E8F6FF', 0.2, 0.25);
        s.fx.shockwave(s.center, { color: '#F2F6FA', radius: 1.7, duration: 0.42, facing: 'camera', thickness: 0.015, intensity: 2.4 });
        s.fx.sfx('mythic_timestop', { volume: 0.35, rate: 1.35 });
      });
      s.at(0.62, () => motes(s, floorPt(s, 0, 0.2, 0.1), { color: ['#FFFFFF', '#BFE9FF'], count: 18, spread: [1.0, 0.1, 0.5], gravity: -0.4 }));
      s.drop(holder, 0.92, 0.25);
    },
  },

  // Frieren — her favourite spell, a field of flowers blooming on the stone... and a treasure chest at her feet that turns out to be a Mimic. Again.
  frieren: {
    offset: 0.08,
    main: (s) => {
      const fl = planes(s, canvasTex(s, drawFlower, 128), 6, 0.42, { blend: 'alpha', billboard: false, renderOrder: 19 });
      const yaw = Math.atan2(s.toCam.x, s.toCam.z);
      fl.forEach((f, i) => {
        const a = i * 2.4 + 0.5;
        const r = 0.45 + (i / fl.length) * 0.6;
        floorPt(s, Math.cos(a) * r, Math.sin(a) * r * 0.8, 0.1 + i * 0.0015, f.obj.position);
        f.obj.rotation.set(-1.2, yaw, 0, 'YXZ');
        f.mesh.rotation.z = s.rng() * TAU;
        const t0 = 0.02 + i * 0.045;
        popIn(s, f.obj, t0, 0.22, 0.8 + s.rng() * 0.5, 'back.out(2)');
        s.tl.to(f.mesh.rotation, { z: f.mesh.rotation.z + 0.8, duration: 0.6, ease: 'power2.out' }, t0);
        s.drop(f.obj, 0.95, 0.22);
      });
      s.at(0.08, () => {
        flakes(s, floorPt(s, 0, 0.1, 0.05), { shape: 'feather', color: ['#CFEAFF', '#FFFFFF', '#9ED9C8'], count: 18, spread: [0.8, 0.02, 0.5], dir: [0, 1, 0], cone: 0.5, speed: [0.3, 1.0], gravity: -0.25, size: [0.025, 0.045], life: [0.8, 1.2] });
        s.fx.light(floorPt(s, 0, 0.2, 0.3), { color: '#9ED9C8', intensity: 6, duration: 0.8, attack: 0.15 });
      });

      // The tallest blossoms open to the left of the chest.
      const garden = s.fx.add(new THREE.Group());
      const sprouts = parts(s, garden);
      for (let j = 0; j < 5; j++) {
        const bloom = new THREE.Group();
        garden.add(bloom);
        floorPt(s, s.fit(-1.063, -0.981) + j * 0.196, 0.21 + j * 0.124, 0, bloom.position);
        bloom.rotation.y = yaw;
        const height = [0.238, 0.411, 0.162, 0.222, 0.121][j]!;
        sprouts.rod('#5E965E', [0, 0, 0], [0, height, 0], 0.013, 0.008, bloom);
        for (const dir of [-1, 1]) sprouts.ball('#82B177', [dir * 0.048, height * 0.33, 0],
          [0.08, 0.027, 0.019], bloom).rotation.z = dir * 0.562;
        const corolla = new THREE.Group();
        bloom.add(corolla);
        corolla.position.y = height;
        corolla.rotation.x = -0.644;
        sprouts.ball('+#FFBD53', [0, 0, 0.029], [0.034, 0.034, 0.017], corolla);
        const t = 0.043 + j * 0.039;
        for (let i = 0; i < 6; i++) {
          const hinge = new THREE.Group();
          corolla.add(hinge);
          hinge.rotation.set(1.194, 0, i * Math.PI / 3, 'ZXY');
          sprouts.ball(i % 2 ? '#9DD9FF' : '#E5F4FF', [0, 0.055, 0], [0.039, 0.074, 0.013], hinge);
          s.tl.to(hinge.rotation, { x: 0.19, duration: 0.167, ease: 'back.out(2)' }, t + 0.11 + 0.012 * i);
        }
        popIn(s, bloom, t, 0.18);
        s.tl.to(bloom.rotation, { z: 0.12 + j * 0.074, duration: 0.143, repeat: 1, yoyo: true }, 0.681 + 0.01 * j);
      }
      s.drop(garden, 0.941, 0.235);

      // A brass-bound chest. The clasp lifts with the jaw and the tongue
      // flicks out, then recoils just before the two rows of teeth meet.
      const ch = s.fx.add(new THREE.Group());
      floorPt(s, s.fit(0.956, 0.839), 0.187, 0, ch.position);
      ch.rotation.y = yaw - 0.451;
      const body = parts(s, ch);
      const brass = '*#E6B056', wood = '#83412A';
      body.box('#421E16', [0, 0.107, 0], [0.468, 0.214, 0.319]);
      for (let i = 0; i < 3; i++) body.box(wood, [0, 0.039 + i * 0.067, 0.159], [0.447, 0.059, 0.014]);
      body.box('#431527', [0, 0.214, 0], [0.463, 0.009, 0.309]);
      const lid = s.fx.add(new THREE.Group(), ch);
      lid.position.set(0, 0.217, -0.16);
      body.box(wood, [0, 0.041, 0.16], [0.473, 0.083, 0.326], lid);
      body.ball('#92462C', [0, 0.076, 0.16], [0.231, 0.08, 0.158], lid);
      body.box(brass, [0, 0.014, 0.16], [0.481, 0.027, 0.337], lid);
      body.box(brass, [0, 0.003, 0.337], [0.081, 0.115, 0.021], lid);
      body.ball('#41291A', [0, -0.011, 0.351], [0.019, 0.022, 0.008], lid);
      for (const sign of [-1, 1]) {
        body.box(brass, [sign * 0.177, 0.113, 0], [0.039, 0.225, 0.345]);
        body.box(brass, [sign * 0.177, 0.066, 0.16], [0.043, 0.1, 0.333], lid);
        body.rod(brass, [sign * 0.243, 0.122, -0.068], [sign * 0.243, 0.122, 0.068], 0.018);
      }
      for (let i = 0; i < 8; i++) {
        const x = -0.192 + i * 0.055;
        body.rod('#FFF5D4', [x, 0.003, 0.299], [x, -0.074, 0.294], 0.025, 0.001, lid);
        body.rod('#E9CAA4', [x + 0.012, 0.221, 0.129], [x + 0.012, 0.266, 0.134], 0.019, 0.001);
      }
      const tongue = new THREE.Group();
      ch.add(tongue);
      tongue.position.set(0, 0.236, 0.018);
      body.ball('#CB4A65', [0, 0.024, 0.144], [0.062, 0.032, 0.185], tongue);
      body.ball('#ED7484', [0, 0.066, 0.329], [0.047, 0.027, 0.073], tongue).rotation.x = -0.733;
      tongue.scale.z = 0.001;
      const mag = s.fit(1.662, 1.388);
      popIn(s, ch, 0.213, 0.189, mag, 'back.out(1.57)');
      const gp = ch.position.clone();
      gp.y += 0.216 * mag;
      const y0 = ch.position.y;
      s.at(0.42, () => {
        glint(s, lid.localToWorld(new THREE.Vector3(0, 0.019, 0.34)), { color: '#FFE9A8', size: 0.26 });
        s.fx.sfx('mythic_coin', { volume: 0.22, rate: 1.6 });
      });
      for (const [t0, loud] of [[0.426, true], [0.699, false]] as const) {
        s.tl.to(lid.rotation, { x: -1.237, duration: 0.073, ease: 'power3.out' }, t0);
        s.tl.to(ch.position, { y: y0 + 0.139, duration: 0.114, ease: 'power2.out' }, t0);
        s.tl.to(tongue.scale, { z: 1, duration: 0.074, ease: 'back.out(2)' }, t0 + 0.042);
        s.tl.to(tongue.scale, { z: 0.001, duration: 0.071 }, t0 + 0.135);
        s.tl.to(lid.rotation, { x: 0, duration: 0.069, ease: 'power4.in' }, t0 + 0.169);
        s.tl.to(ch.position, { y: y0, duration: 0.124, ease: 'power1.in' }, t0 + 0.114);
        s.at(t0 + 0.238, () => {
          sparks(s, gp, { color: ['#FFFFFF', '#FFE9A8'], count: 6, speed: [1, 2.5] });
          if (loud) s.fx.sfx('card_place', { volume: 0.4, rate: 1.7 });
        });
      }
      s.drop(ch, 0.98, 0.2);
    },
  },

  // Griffith — the Crimson Behelit opens its misplaced eyes beside him, the Brand of Sacrifice bleeds behind the slab and white hawk feathers fall.
  griffith: (s) => {
    const egg = s.fx.add(new THREE.Group());
    const ep = s.p(-0.85, -0.3, 0.25);
    egg.position.copy(ep);
    s.billboard(egg);
    prop(s, new THREE.SphereGeometry(0.17, 24, 16), solidMat(s, '#B3122A', { metal: 0.35, rough: 0.22, emissive: '#4A0010', emissiveIntensity: 0.8 }), undefined, egg).scale.set(0.8, 1.12, 0.8);
    const faceTex = canvasTex(s, behelitFace(false), 128, 1.3);
    const [face] = planes(s, faceTex, 1, 0.26, { aspect: 1.3, blend: 'alpha', parent: egg });
    face.obj.position.z = 0.14;
    popIn(s, egg, 0, 0.2);
    s.tl.to(egg.position, { y: ep.y + 0.06, duration: 0.5, ease: 'sine.inOut' }, 0.05);
    s.at(0.16, () => {
      redraw(faceTex, behelitFace(true));
      s.fx.sfx('rarity_epic', { volume: 0.32, rate: 0.6 });
      s.fx.light(ep, { color: '#FF2040', intensity: 6, duration: 0.5 });
    });
    s.at(0.22, () =>
      burst(s, { count: 3, at: s.p(-0.9, -0.22, 0.42), velocity: { dir: [0, -1, 0], cone: 0.2, speed: [0.05, 0.2] }, life: [0.6, 0.9], size: [0.026, 0.036], color: '#E0001A', gravity: 2.5, shape: 'dot', blend: 'alpha', intensity: 1 }),
    );
    emblem(s, drawBrand, { t: 0.24, at: s.p(0, 0.75, -0.5), w: 2.4, aspect: 1.15, px: 384, blend: 'add', hold: 0.42, drift: 1.07, pop: 0.22, ease: 'power2.out' });
    s.at(0.3, () => {
      flakes(s, s.p(0, 1.35, 0), { shape: 'feather', color: ['#FFFFFF', '#EDEBF5', '#D9D4EA'], count: 26, spread: [1.3, 0.15, 0.35], dir: [0, -1, 0], cone: 0.6, speed: [0.1, 0.5], gravity: 0.55, size: [0.06, 0.1], life: [1.0, 1.5] });
      s.fx.sfx('mythic_wings', { volume: 0.3, rate: 1.25 });
    });
    s.drop(egg, 0.85, 0.2);
  },

  // Itachi — Tsukuyomi: a blood moon carrying the Mangekyō pinwheel rises behind him, then he breaks apart into a murder of crows.
  'itachi-uchiha': (s) => {
    const lo = s.p(0, 0.4, -0.7);
    const hi = s.p(0, 1.05, -0.7);
    const moon = emblem(s, drawTsukuyomi, { t: 0, at: hi, w: 1.85, blend: 'alpha', hold: 0.62, pop: 0.32, ease: 'power2.out', spin: -1.1, drift: 1.04 });
    s.tl.fromTo(moon.obj.position, { x: lo.x, y: lo.y, z: lo.z }, { x: hi.x, y: hi.y, z: hi.z, duration: 0.42, ease: 'power2.out', immediateRender: false }, 0);
    s.fx.light(s.p(0, 0.2, -0.4), { color: '#FF1A2E', intensity: 8, duration: 0.8, attack: 0.15 });
    s.fx.sfx('mythic_void', { volume: 0.32, rate: 0.75 });

    // Two travelling joints per wing. The primaries trail the upper
    // arm on each downstroke, then fan out as the bird banks away.
    const flock = s.fx.add(new THREE.Group());
    const m = parts(s, flock);
    const primary = s.fx.track(shapeGeo([[-0.108, 0.02], [0.048, 0.03], [0.121, 0.002],
      [0.089, -0.02], [-0.061, -0.027]], 0.013, 0.002));
    for (let i = 0; i < 7; i++) {
      const side = i % 2 ? 1 : -1;
      const y0 = -0.609 + (i / 6) * 1.327;
      const t0 = 0.226 + i * 0.044;
      const bird = new THREE.Group();
      flock.add(bird);
      bird.quaternion.copy(s.fx.camera.quaternion);
      const body = new THREE.Group();
      bird.add(body);
      body.scale.setScalar(0.861 + 0.105 * (i % 3));
      body.rotation.set(-0.233, side * 0.719, -side * 0.427);
      m.ball('#10101B', [0, 0, 0], [0.074, 0.076, 0.17], body);
      m.ball('#161423', [0, 0.041, 0.123], [0.069, 0.077, 0.084], body);
      m.rod('#1E1D2E', [0, 0.039, 0.172], [0, 0.021, 0.298], 0.043, 0.004, body);
      for (let k = -1; k <= 1; k++) m.ball('#100D16', [k * 0.036, -0.043, -0.187],
        [0.037, 0.012, 0.092], body).rotation.y = -0.244 * k;
      for (const dir of [-1, 1]) {
        m.ball('+#FF283D', [dir * 0.051, 0.059, 0.165], [0.016, 0.016, 0.017], body);
        const arm = new THREE.Group(), hand = new THREE.Group();
        body.add(arm); arm.add(hand);
        arm.scale.x = dir;
        arm.position.set(dir * 0.036, 0.023, 0);
        hand.position.x = 0.149;
        m.ball('#161528', [0.074, 0, 0], [0.116, 0.019, 0.096], arm);
        for (let k = 0; k < 5; k++) {
          const pinion = m.part(primary, k % 2 ? '#0E0C18' : '#242035', [0.085 - 0.008 * k, 0, 0.069 - k * 0.042], hand);
          pinion.rotation.set(0, -0.114 + k * 0.147, -0.181);
        }
        const period = 0.116 + 0.013 * (i % 3);
        arm.rotation.z = dir * 0.831;
        hand.rotation.z = 0.29;
        s.tl.to(arm.rotation, { z: -dir * 0.797, duration: period, yoyo: true, repeat: 3, ease: 'sine.inOut' }, t0);
        s.tl.to(hand.rotation, { z: -0.522, duration: period, yoyo: true, repeat: 3, ease: 'sine.inOut' }, t0 + period * 0.344);
      }
      const x = side * s.fit(1.913, 1.662);
      fly(s, bird, { from: s.p(side * 0.354, y0, -0.125), to: s.p(x, y0 + 0.327 + s.rng() * 0.721, 0.519),
        t: t0, dur: 0.582, arc: (i % 3 - 1) * 0.235, ease: 'power1.in' });
      s.tl.to(body.rotation, { z: side * 0.182, y: side * 1.337, duration: 0.57 }, t0);
      s.tl.to(body.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.123 }, t0 + 0.481);
    }
    s.drop(flock, 1.036, 0.116);
    s.at(0.3, () => {
      flakes(s, s.center, { shape: 'feather', color: ['#0B0B12', '#1A1A2E'], count: 22, spread: [0.55, 0.85, 0.1], cone: Math.PI, speed: [0.6, 1.6], gravity: 0.8, size: [0.04, 0.07] });
      s.fx.sfx('mythic_wings', { volume: 0.38, rate: 1.5 });
    });
  },

  // Ken Kaneki — four crimson rinkaku kagune tear out from behind the slab and coil, while the count runs: 1000 − 7… 993… 986… 979…
  'ken-kaneki': (s) => {
    const flesh = solidMat(s, '#9E0F1A', { metal: 0.3, rough: 0.28, emissive: '#C62828', emissiveIntensity: 0.9 });
    const arms: [number, number, number][] = [[-1, 1.0, 0.72], [-1, 1.32, -0.2], [1, 1.22, 0.86], [1, 1.36, -0.08]];
    const SEG = 48;
    const RAD = 8;
    arms.forEach(([side, rx, ry], i) => {
      const curve = new THREE.CatmullRomCurve3([
        s.p(side * 0.16, -0.32, -0.34),
        s.p(side * 0.6, -0.1 + i * 0.06, -0.201),
        s.p(side * (rx - 0.22), ry - 0.32, 0),
        s.p(side * rx, ry, 0.05),
        s.p(side * (rx - 0.18), ry + 0.22, 0.08),
      ]);
      // The four roots stay pinned. A wave travels into each hook, with
      // a smaller secondary bend in depth and ridges along the cuticle.
      const geo = taperedTube(curve, SEG, 0.108, RAD, 0.065);
      const m = prop(s, geo, flesh);
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      pos.setUsage(THREE.DynamicDrawUsage);
      const normal = geo.getAttribute('normal');
      const rest = new Float32Array(pos.array);
      for (let row = 0; row <= SEG; row++) {
        const rib = (1 - row / SEG) * (row % 3 === 1 ? 0.026 : -0.009);
        for (let col = 0; col <= RAD; col++) {
          const j = row * (RAD + 1) + col;
          rest[3 * j] += normal.getX(j) * rib;
          rest[3 * j + 1] += normal.getY(j) * rib;
          rest[3 * j + 2] += normal.getZ(j) * rib;
        }
      }
      m.visible = false;
      const st = { u: 0, phase: i * 1.77 };
      const set = () => {
        const n = Math.floor(st.u * SEG);
        m.visible = n > 0;
        geo.setDrawRange(0, n * RAD * 6);
      };
      const t0 = i * 0.04;
      const delta = new THREE.Vector3();
      const range = s.ctx.sm.rig.calm ? 0.31 : 1;
      s.tl.to(st, { phase: st.phase + TAU * (i % 2 ? 1.23 : 1.77), duration: 0.96, ease: 'sine.inOut', onUpdate: () => {
        for (let row = 0; row <= SEG; row++) {
          const u = row / SEG;
          const a = st.phase - u * 7.3;
          const r = range * u * u;
          delta.copy(s.right).multiplyScalar(Math.sin(a) * r * 0.246 * side)
            .addScaledVector(s.up, Math.cos(a * 1.16) * r * 0.214)
            .addScaledVector(s.toCam, Math.sin(a * 0.9) * r * 0.246);
          for (let col = 0; col <= RAD; col++) {
            const j = row * (RAD + 1) + col;
            pos.setXYZ(j, rest[j * 3] + delta.x, rest[j * 3 + 1] + delta.y, rest[j * 3 + 2] + delta.z);
          }
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
      } }, t0);
      s.tl.to(st, { u: 1, duration: 0.2, ease: 'power3.out', onUpdate: set }, t0);
      s.tl.to(st, { u: 0, duration: 0.22, ease: 'power2.in', onUpdate: set }, 0.74 + i * 0.03);
      const sd = s.right.clone().multiplyScalar(side).addScaledVector(s.up, 0.3);
      s.at(t0, () => sparks(s, s.p(side * 0.55, -0.12, -0.05), { color: ['#FF3030', '#7A0010'], count: 8, speed: [1, 3], dir: sd, cone: 0.8 }));
      s.drop(m, 1.06, 0.04);
    });
    s.tl.to(flesh, { emissiveIntensity: 1.6, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.2);
    s.fx.sfx('ui_click', { volume: 0.45, rate: 0.55 });

    const say =
      (str: string): Draw =>
      (c, w, h) =>
        glow(c, '#FF1A1A', h * 0.2, () => text(c, str, { x: w / 2, y: h / 2, size: h * 0.6, font: 'mono', weight: 700, fill: '#F4F4F4', stroke: '#7A0010', lineWidth: h * 0.05 }));
    const cnt = sprite(s, { draw: say('1000 − 7'), w: 1.52, aspect: 0.224, px: 512, at: s.p(0, 1.11, 0.06), blend: 'alpha', opacity: 0 });
    const tex = cnt.mat.map as THREE.CanvasTexture;
    s.tl.set(cnt.mat, { opacity: 1 }, 0.18);
    s.tl.fromTo(cnt.obj.scale, { x: 1.3, y: 1.3, z: 1.3 }, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, 0.18);
    ['993', '986', '979'].forEach((n, i) => s.at(0.34 + i * 0.139, () => {
      redraw(tex, say(n));
      s.fx.sfx('stat_tick', { volume: 0.24, rate: 0.9 - 0.14 * i });
    }));
    s.tl.to(cnt.mat, { opacity: 0, duration: 0.15 }, 0.8);
    s.drop(cnt.obj, 0.96, 0.02);
  },

  // Light Yagami — the Death Note flips open at his side and a name gets written in it; then the potato chip: taken… and EATEN.
  'light-yagami': (s) => {
    const g = rig(s, s.p(s.fit(-0.88, -0.836), 0.05, 0.214));
    const book = s.fx.add(new THREE.Group(), g);
    book.rotation.set(0.12, 0.38, -0.06);
    const black = solidMat(s, '#141416', { metal: 0.25, rough: 0.5, emissive: '#050506' });
    const BW = 0.3;
    const BH = 0.42;
    // thin crimson rim so the black covers read against the dark wall
    const rim = glowMat(s, '#C4142C', { intensity: 1.6, opacity: 0.85 }).material;
    const rimGeo = () => {
      const sh = new THREE.Shape();
      const ox = BW / 2 + 0.014;
      const oy = BH / 2 + 0.014;
      sh.moveTo(-ox, -oy).lineTo(ox, -oy).lineTo(ox, oy).lineTo(-ox, oy).closePath();
      const hole = new THREE.Path();
      const ix = BW / 2 - 0.004;
      const iy = BH / 2 - 0.004;
      hole.moveTo(-ix, -iy).lineTo(-ix, iy).lineTo(ix, iy).lineTo(ix, -iy).closePath();
      sh.holes.push(hole);
      return new THREE.ShapeGeometry(sh);
    };
    prop(s, new THREE.BoxGeometry(BW, BH, 0.012), black, [0, 0, -0.03], book);
    prop(s, rimGeo(), rim, [0, 0, -0.03], book);
    prop(s, new THREE.BoxGeometry(BW - 0.02, BH - 0.02, 0.04), solidMat(s, '#E8E2D0', { metal: 0, rough: 0.9 }), [0, 0, -0.005], book);
    const lines = ['Lind L. Tailor', 'attacco cardiaco', '13:23'];
    const page =
      (n: number): Draw =>
      (c, w, h) => {
        c.fillStyle = '#F1ECDD';
        c.fillRect(0, 0, w, h);
        c.strokeStyle = 'rgba(110,100,85,0.35)';
        c.lineWidth = 1.5;
        for (let i = 0; i < 6; i++) {
          const y = h * (0.22 + i * 0.14);
          c.beginPath();
          c.moveTo(w * 0.06, y);
          c.lineTo(w * 0.94, y);
          c.stroke();
        }
        for (let i = 0; i < n && i < lines.length; i++) {
          c.save();
          c.beginPath();
          c.rect(0, 0, w * (0.08 + 0.86 * Math.min(1, n - i)), h);
          c.clip();
          text(c, lines[i]!, { x: w * 0.08, y: h * (0.165 + i * 0.14), size: h * 0.1, font: 'serif', italic: true, weight: 600, fill: '#141416', align: 'left', maxWidth: w * 0.86 });
          c.restore();
        }
      };
    const tex = canvasTex(s, page(0), 384, BH / BW);
    const [pg] = planes(s, tex, 1, BW - 0.03, { aspect: (BH - 0.03) / (BW - 0.03), blend: 'alpha', parent: book });
    pg.obj.position.z = 0.0165;
    const hinge = s.fx.add(new THREE.Group(), book);
    hinge.position.set(-BW / 2, 0, 0.022);
    prop(s, new THREE.BoxGeometry(BW, BH, 0.012), black, [BW / 2, 0, 0], hinge);
    prop(s, rimGeo(), rim, [BW / 2, 0, 0], hinge);
    const leather = parts(s, hinge);
    leather.print((c, w, h) => {
      text(c, 'DEATH', { x: w * 0.5, y: h * 0.29, font: 'serif', size: h * 0.21, fill: '#F6ECE0', maxWidth: w * 0.94 });
      text(c, 'NOTE', { x: w * 0.5, y: h * 0.59, font: 'serif', size: h * 0.21, fill: '#F6ECE0', maxWidth: w * 0.86 });
    }, [BW / 2, 0.056, 0.008], 0.252, 0.24);
    popIn(s, g, 0, 0.16, s.fit(1.8, 1.61));
    s.tl.to(hinge.rotation, { y: -2.6, duration: 0.2, ease: 'power2.inOut' }, 0.08);
    s.at(0.08, () => s.fx.sfx('card_whoosh', { volume: 0.25, rate: 1.5 }));
    const pen = new THREE.Group();
    book.add(pen);
    const nib = parts(s, pen);
    nib.rod('*#E9B961', [0, 0, 0], [0.026, 0.071, 0.027], 0.001, 0.017);
    nib.rod('#17161C', [0.026, 0.071, 0.027], [0.098, 0.287, 0.041], 0.019, 0.013);
    nib.rod('*#EED9A4', [0.089, 0.265, 0.04], [0.099, 0.289, 0.042], 0.017);
    const ink = { line: 0 };
    const write = () => {
      const row = Math.min(2, Math.floor(ink.line)), u = ink.line - row;
      pen.position.set((BW - 0.03) * (-0.42 + 0.86 * u), (BH - 0.03) * (0.335 - row * 0.14) + 0.006 * Math.sin(u * TAU * 4), 0.022);
      redraw(tex, page(ink.line));
    };
    write();
    popIn(s, pen, 0.23, 0.07);
    s.tl.to(ink, { line: 3, duration: 0.457, ease: 'none', onUpdate: write }, 0.256);
    s.tl.to(pen.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.11, ease: 'power1.in' }, 0.718);

    // the potato chip
    const chip = prop(s, new THREE.SphereGeometry(0.17, 16, 8, 0, TAU, 0, 0.6), solidMat(s, '#E9B949', { metal: 0.05, rough: 0.55, emissive: '#7A4A0A', emissiveIntensity: 0.55 }));
    chip.scale.set(1.95, 0.956, 1.44);
    const top = s.p(0.89, 0.689, 0.25);
    fly(s, chip, { from: s.p(1.18, -0.78, 0.25), to: top, t: 0.5, dur: 0.22, arc: 0.183, ease: 'power2.out', spin: [7.6, 2, 4] });
    s.at(0.72, () => glint(s, top, { color: '#FFF2C0', size: 0.42, life: 0.3 }));
    s.at(0.84, () => {
      chip.visible = false;
      shards(s, top, { color: ['#E9B949', '#F6D27A', '#C08A2A'], count: 14, speed: [0.8, 2.2], size: [0.015, 0.035] });
      s.fx.sfx('clash_crack', { volume: 0.35, rate: 2.4 });
    });
    s.drop(chip, 0.86, 0.02);
    s.drop(g, 0.98, 0.2);
  },

  // Makima — her ringed gaze unfolds in golden rings behind the slab, every slab already on the table bows like an obedient dog, and the only allowed answer pops up: «BAU.»
  makima: (s) => {
    const g = rig(s, s.p(0, 0.1, -0.38));
    [0.4, 0.64, 0.88, 1.12, 1.36].forEach((r, i) => {
      const h = glowMat(s, i % 2 ? '#F2C94C' : '#FFE7A0', { intensity: 2.2, opacity: 0 });
      const ring = prop(s, new THREE.TorusGeometry(r, 0.011 + i * 0.002, 6, 96), h.material, undefined, g);
      ring.scale.setScalar(0.3);
      const t0 = 0.02 + i * 0.045;
      s.tl.to(h.opacity, { value: 0.85 - i * 0.08, duration: 0.12 }, t0);
      s.tl.to(ring.scale, { x: 1, y: 1, z: 1, duration: 0.36, ease: 'expo.out' }, t0);
      s.tl.to(ring.scale, { x: 0.9, y: 0.9, z: 0.9, duration: 0.2, ease: 'power2.in' }, 0.58 + i * 0.02);
    });
    s.fx.light(s.p(0, 0.85, -0.82), { color: '#F2C94C', intensity: 4.3, duration: 0.7, attack: 0.12 });
    // The trigger gesture cues the bow. Watch the fingertip, not a
    // fixed point on the frame, as her wrist cocks back on the recoil.
    const wrist = rig(s, s.p(s.fit(1.055, 0.929), 0.199, 0.101));
    const arm = hand(s, wrist, '#ECBEAC', '#EBD2C6');
    const sleeve = parts(s, wrist);
    sleeve.rod('#E9E1D2', [0, -0.307, 0], [0, -0.169, 0], 0.128, 0.114);
    sleeve.rod('#15131C', [0, -0.458, 0], [0, -0.269, 0], 0.159, 0.141);
    sleeve.ball('*#B68B58', [-0.093, -0.217, 0.08], [0.016, 0.016, 0.016]);
    const finger = arm.fingers[0]!.end;
    const cock = { f: 0.83, fold: 0.91 };
    const gesture = () => arm.pose([cock.f, 0.914, 0.962, 0.917], 0.021, cock.fold);
    gesture();
    s.tl.to(cock, { f: 0.015, fold: 0.039, duration: 0.176, ease: 'power1.inOut', onUpdate: gesture }, 0.018);
    s.tl.to(cock, { fold: 0.651, duration: 0.069, ease: 'power3.in', onUpdate: gesture }, 0.347);
    s.tl.to(cock, { f: 0.614, fold: 0.913, duration: 0.238, onUpdate: gesture }, 0.637);
    wrist.rotation.set(0.13, 0.042, 0.401, 'ZXY');
    popIn(s, wrist, 0.022, 0.141, s.fit(1.706, 1.335));
    s.tl.to(wrist.rotation, { z: 1.407, duration: 0.202, ease: 'power1.inOut' }, 0.071);
    s.tl.to(wrist.rotation, { z: 0.74, duration: 0.076, ease: 'power3.out' }, 0.416);
    s.tl.to(wrist.rotation, { z: 1.176, duration: 0.143 }, 0.492);
    s.at(0.413, () => {
      const touch = finger.getWorldPosition(new THREE.Vector3());
      glint(s, touch, { color: '#FFE595', size: 0.239 });
      s.fx.shockwave(touch, { color: '#FFDF8D', facing: 'camera', radius: 0.336, duration: 0.278, thickness: 0.061 });
    });
    s.drop(wrist, 0.84, 0.204);

    const chain = rig(s, s.p(s.fit(-1.003, -0.914), 0.014, -0.145));
    const leash = parts(s, chain);
    const master = new THREE.Group();
    chain.add(master);
    leash.ring('#9A2924', [0, 0, 0], 0.287, 0.048, master);
    for (let j = 0; j < 11; j++) leash.ball('*#D6A450', [0.273 * Math.cos(j * TAU / 11), 0.273 * Math.sin(j * TAU / 11), 0.039],
      [0.021, 0.021, 0.019], master);
    leash.ball('#E9AC42', [0, 0, 0], [0.233, 0.233, 0.059], master);
    for (const r of [0.079, 0.13, 0.181]) leash.ring('#B63E1C', [0, 0, 0.059], r, 0.011, master);
    leash.ball('#4E2114', [0, 0, 0.063], [0.037, 0.037, 0.012], master);
    const links = Array.from({ length: 10 }, (_, j) => {
      const link = leash.ring('*#D3A14B', [0, 0, 0], 0.044, 0.013);
      link.rotation.order = 'ZYX';
      link.rotation.y = j % 2 ? 1.253 : 0.083;
      link.scale.y = 1.41;
      return link;
    });
    const sway = { t: 0 };
    const hang = () => {
      let x = 0, y = 1.241;
      const damp = 1 - THREE.MathUtils.smoothstep(sway.t, 0.195, 0.421);
      links.forEach((link, j) => {
        const a = damp * 0.344 * Math.sin(sway.t * 15 - j * 0.489);
        link.position.set(x, y, 0);
        link.rotation.z = a;
        x += 0.092 * Math.sin(a); y -= 0.092 * Math.cos(a);
      });
      master.position.set(x, y - 0.298, 0);
      master.rotation.y = 0.65 * damp;
    };
    hang();
    popIn(s, chain, 0.024, 0.186, s.fit(1.071, 0.912));
    s.tl.to(sway, { t: 0.524, duration: 0.524, ease: 'none', onUpdate: hang }, 0);
    s.tl.to(master.rotation, { x: -0.806, duration: 0.188, yoyo: true, repeat: 1 }, 0.465);
    s.drop(chain, 0.84, 0.212);
    const wp = new THREE.Vector3();
    s.at(0.24, () => {
      s.ctx.tableSlabs.forEach((sl, i) => {
        s.fx.jolt(sl.group, { height: 0.05, tilt: 0.18, duration: 0.5, delay: i * 0.025 });
        sl.group.getWorldPosition(wp);
        wp.y += 0.14;
        glint(s, wp, { color: '#F2C94C', size: 0.2, life: 0.3 });
      });
      s.fx.sfx('mythic_snap', { volume: 0.4, rate: 1.05 });
    });
    word(s, 'BAU.', { t: 0.42, where: 'above', fill: '#F2C94C', stroke: '#5A1010', w: 0.85, aspect: 0.38, hold: 0.4, font: 'syne', weight: 800 });
    s.at(0.42, () => s.fx.sfx('card_place', { volume: 0.25, rate: 1.9 }));
    s.drop(g, 0.8, 0.22);
  },

  // Muzan — a biwa twang and the Infinity Castle's sliding doors part behind him, room after room; then his flesh-whips lash the air round the slab.
  'muzan-kibutsuji': (s) => {
    const g = rig(s);
    const doors = planes(s, canvasTex(s, drawShoji, 128, 2.4), 4, 0.62, { aspect: 2.4, blend: 'alpha', opacity: 0, parent: g, renderOrder: 16 });
    doors.forEach((d, i) => {
      const side = i % 2 ? 1 : -1;
      const far = i >= 2;
      d.obj.position.set(side * 0.31, 0.05, far ? -0.95 : -0.4);
      s.tl.to(d.mat, { opacity: far ? 0.8 : 0.95, duration: 0.06 }, 0);
      s.tl.to(d.obj.position, { x: side * (far ? 0.95 : 1.02), duration: 0.22, ease: 'power3.out' }, far ? 0.1 : 0.02);
      s.drop(d.obj, 0.82, 0.2);
    });
    s.fx.sfx('synergy_link', { volume: 0.45, rate: 0.7 });
    s.fx.light(s.p(0, 0.1, -1.3), { color: '#C2185B', intensity: 10, duration: 0.85, attack: 0.1 });
    const lashes: [number, number, number][] = [[-0.8, 0.35, 1.3], [0.82, -0.15, -1.35], [0, 1.0, 0.12], [-0.68, -0.78, -0.5]];
    lashes.forEach(([x, y, a], i) =>
      s.at(0.3 + i * 0.05, () => {
        const at = s.p(x, y, 0.08);
        s.fx.slash(at, { color: '#C2185B', angle: a, length: 1.5, width: 0.05, duration: 0.22, intensity: 3.2, facing: 'camera', curve: 0.35 });
        burst(s, { count: 8, at, spread: 0.3, velocity: { cone: Math.PI, speed: [0.5, 1.8] }, life: [0.4, 0.7], size: [0.014, 0.026], color: ['#7A0A1E', '#C2185B'], gravity: 5, shape: 'dot', blend: 'alpha', intensity: 1 });
      }),
    );
    s.at(0.3, () => s.fx.sfx('vfx_slash', { volume: 0.4, rate: 0.75 }));
  },

  // Power — a Blood Hammer congeals out of a splash and BONKS the stone next to the slab, leaving a big red splat. Number one!
  'power-csm': (s) => {
    const g = rig(s, s.p(1.22, -0.5, 0.2));
    const arm = s.fx.add(new THREE.Group(), g);
    const blood = solidMat(s, '#B71C1C', { metal: 0.15, rough: 0.22, emissive: '#6A0000', emissiveIntensity: 0.7 });
    prop(s, new THREE.CylinderGeometry(0.028, 0.034, 0.6, 10), blood, [0, 0.3, 0], arm);
    prop(s, new THREE.BoxGeometry(0.34, 0.2, 0.2), blood, [0, 0.68, 0], arm);
    arm.rotation.z = -0.5;
    popIn(s, g, 0, 0.12);
    burst(s, { count: 14, at: s.p(1.55, 0.1, 0.2), spread: 0.12, velocity: { cone: Math.PI, speed: [0.4, 1.6] }, life: [0.3, 0.6], size: [0.016, 0.03], color: ['#B71C1C', '#7A0000'], gravity: 4, shape: 'dot', blend: 'alpha', intensity: 1 });
    s.tl.to(arm.rotation, { z: 2.36, duration: 0.15, ease: 'power3.in' }, 0.14);
    const fp = floorPt(s, 0.72, 0.34);
    s.at(0.29, () => {
      s.fx.shake(0.2);
      s.fx.hitStop(0.04);
      s.fx.sfx('clash_hit', { volume: 0.5, rate: 0.85 });
      burst(s, { count: 26, at: fp, spread: 0.1, velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.2, 3.2] }, life: [0.4, 0.8], size: [0.016, 0.034], color: ['#C62828', '#7A0000', '#F8BBD0'], gravity: 7, shape: 'dot', blend: 'alpha', intensity: 1 });
      s.fx.shockwave(fp, { color: '#F8BBD0', radius: 0.6, duration: 0.3, facing: 'y', intensity: 1.6, thickness: 0.08 });
    });
    emblem(s, drawSplat, { t: 0.29, where: 'floor', at: floorPt(s, 0.72, 0.34, 0.016), w: 1.2, blend: 'alpha', hold: 0.62, pop: 0.08, ease: 'power3.out' });
    s.tl.to(arm.rotation, { z: 2.1, duration: 0.12, ease: 'power2.out' }, 0.31);
    s.at(0.32, () => s.fx.sfx('card_place', { volume: 0.3, rate: 0.7 }));
    s.drop(g, 0.62, 0.18);
  },

  // Shikamaru — Shadow Possession: three shadow threads shoot out of the slab's own shadow across the stone and lock on with a snap. «Che seccatura…»
  'shikamaru-nara': (s) => {
    const tex = canvasTex(s, drawShadowThread, 256, 0.25);
    const f = fwd(s, new THREE.Vector3());
    const dirs: [number, number, number][] = [[-0.78, 0.7, 1.0], [0.08, 1.0, 1.05], [0.86, 0.55, 1.0]];
    dirs.forEach(([a, b, len], i) => {
      const geo = new THREE.PlaneGeometry(1, 0.2);
      geo.translate(0.5, 0, 0);
      const mesh = new THREE.Mesh(geo, spriteMat(s, tex, { blend: 'alpha', opacity: 0.94 }));
      mesh.rotation.x = -Math.PI / 2;
      mesh.renderOrder = 18;
      mesh.frustumCulled = false;
      mesh.scale.set(0.001, 1, 1);
      const holder = s.fx.add(new THREE.Group());
      floorPt(s, 0, 0, 0.013 + i * 0.002, holder.position);
      const d = new THREE.Vector3().addScaledVector(s.right, a).addScaledVector(f, b).setY(0).normalize();
      holder.rotation.y = yawOf(d.x, d.z);
      holder.add(mesh);
      const t0 = 0.02 + i * 0.04;
      s.tl.to(mesh.scale, { x: len, duration: 0.2, ease: 'power3.out' }, t0);
      s.tl.to(mesh.scale, { y: 1.6, duration: 0.05, yoyo: true, repeat: 1, ease: 'power1.inOut' }, t0 + 0.2);
      const tip = holder.position.clone().addScaledVector(d, len * 0.94);
      s.at(t0 + 0.2, () => glint(s, tip, { color: '#D8D8B8', size: 0.2, life: 0.25 }));
      s.tl.to(mesh.scale, { x: 0.001, duration: 0.24, ease: 'power2.in' }, 0.72 + i * 0.03);
      s.drop(holder, 1.02, 0.04);
    });
    s.at(0.24, () => s.fx.sfx('vfx_stealth', { volume: 0.4, rate: 0.75 }));
    word(s, 'che seccatura…', { t: 0.38, where: 'above', font: 'mono', weight: 700, italic: true, fill: '#E4E4D2', stroke: '#192516', w: 1.96, aspect: 0.21, hold: 0.5 });
  },

  // Sung Jin-Woo — «ARISE»: violet-black pools open on the stone and his shadow soldiers climb up out of the floor around him, eyes lit.
  'sung-jin-woo': (s) => {
    word(s, 'ARISE', { t: 0, where: 'above', font: 'syne', weight: 800, fill: '#EDE8FF', stroke: '#0D0B1A', halo: '#5B3BFF', w: 1.15, aspect: 0.28, hold: 0.55 });
    s.fx.sfx('synergy_link', { volume: 0.3, rate: 0.55 });
    const spots: [number, number][] = [[-1.12, 0.05], [-0.74, -0.42], [0.74, -0.42], [1.12, 0.05]];
    const order = [1, 0, 3, 2];
    const sol = planes(s, canvasTex(s, drawSoldier, 128, 2), spots.length, 0.5, { aspect: 2, blend: 'alpha', opacity: 0.96, renderOrder: 19 });
    sol.forEach((h, i) => {
      const [x, z] = spots[i]!;
      const b = floorPt(s, x, z, 0);
      const sc = 0.9 + s.rng() * 0.25;
      h.obj.scale.setScalar(sc);
      const half = 0.5 * sc;
      h.obj.position.set(b.x, b.y - half - 0.04, b.z);
      const t0 = 0.1 + order[i]! * 0.06;
      s.at(t0, () => {
        smoke(s, b, { color: ['#0D0B1A', '#2A1C5A'], count: 6, spread: 0.15, opacity: [0.35, 0.5], rise: [0.2, 0.6] });
        embers(s, b, { color: ['#8F7BFF', '#5B3BFF'], count: 8, spread: 0.15 });
        s.fx.shockwave(b, { color: '#5B3BFF', radius: 0.4, duration: 0.4, facing: 'y', intensity: 1.8, thickness: 0.1 });
      });
      s.tl.to(h.obj.position, { y: b.y + half - 0.03, duration: 0.34, ease: 'power2.out' }, t0);
      s.tl.to(h.obj.position, { y: b.y - half - 0.04, duration: 0.28, ease: 'power2.in' }, 0.8 + i * 0.03);
      s.drop(h.obj, 1.12, 0.06);
    });
    s.at(0.1, () => {
      s.fx.sfx('mythic_rumble', { volume: 0.35, rate: 1.3 });
      s.fx.light(floorPt(s, 0, -0.2, 0.3), { color: '#5B3BFF', intensity: 10, duration: 0.8, attack: 0.12 });
    });
  },

  // Artorias — the Abysswalker's somersault: his greatsword flips end over end and plants itself in the stone beside the slab; the Abyss oozes out of the wound.
  artorias: (s) => {
    const g = rig(s);
    const x = s.fit(-0.912, -0.793);
    const fp = floorPt(s, x, 0.243);
    const contact = g.worldToLocal(fp.clone());
    const sword = s.fx.add(new THREE.Group(), g);
    const inner = s.fx.add(new THREE.Group(), sword);
    inner.position.y = 0.353;
    const steel = solidMat(s, '#B4BEDD', { metal: 0.873, rough: 0.196, emissive: '#747FC1', emissiveIntensity: 0.521 });
    const m = parts(s, inner);
    const blade = [[-0.09, 0], [0.09, 0], [0.084, -0.408], [0.069, -0.864], [0, -1.098], [-0.069, -0.864], [-0.084, -0.408]] as const;
    prop(s, shapeGeo(blade, 0.04, 0.006), steel, [0, -0.549, 0], inner);
    m.cut('*#162254', [0, -0.473, 0.028], [[0, 0.031], [0.063, -0.067], [0.039, -0.727], [0, -0.977], [-0.039, -0.727], [-0.063, -0.067]], 0.012);
    m.rod('*#93A8DA', [0, 0.014, 0.038], [0, -0.976, 0.028], 0.017, 0.002);
    for (const sign of [-1, 1]) {
      const quillon = m.cut('*#57638F', [sign * 0.142, -0.036, 0],
        [[0, 0.051], [0.219, 0.021], [0.284, 0.113], [0.252, -0.027], [0.119, -0.092], [0, -0.183]], 0.074);
      quillon.scale.x = sign;
      m.rod('*#D6B87D', [0, 0, 0.046], [sign * 0.233, -0.006, 0.046], 0.023, 0.008);
      for (let i = 0; i < 4; i++) m.rod('*#B5B9CF', [0, -0.377 - i * 0.091, 0.042],
        [sign * 0.057, -0.301 - i * 0.091, 0.041], 0.008, 0.002);
    }
    m.rod('#192349', [0, 0.039, 0], [0, 0.367, 0], 0.044, 0.033);
    for (let i = 0; i < 6; i++) m.ring('*#A18B65', [0, 0.102 + 0.044 * i, 0], 0.042, 0.007).rotation.x = 1.323;
    m.ball('*#B7C3E8', [0, 0.387, 0], [0.061, 0.091, 0.061]);
    m.ring('*#CEAD6C', [0, -0.039, 0.052], 0.084, 0.018);
    m.ball('#18235F', [0, -0.039, 0.066], [0.069, 0.096, 0.047]);
    const tip = s.fx.add(new THREE.Group(), inner);
    tip.position.y = -1.098;
    const point = new THREE.Vector3(0, -0.745, 0);
    const offset = new THREE.Vector3();
    const pin = () => sword.position.copy(contact).sub(offset.copy(point).applyQuaternion(sword.quaternion));
    sword.rotation.z = 0.157;
    pin();
    const to = sword.position.clone();
    const flip = -TAU * 1.208;
    sword.rotation.z -= flip;
    fly(s, sword, { from: [x * 0.737, 1.353, -0.318], to, t: 0.02, dur: 0.34, arc: 0.069, ease: 'power1.in',
      spin: [0, 0, flip / 0.34] });
    let wake: ((fade?: number) => void) | undefined;
    s.at(0.048, () => {
      s.fx.sfx('card_whoosh', { volume: 0.32, rate: 0.7 });
      wake = s.fx.trail(tip, { color: '#8097FE', width: 0.083, length: 10, intensity: 1.54 });
    });
    s.at(0.36, () => {
      wake?.(0.164);
      s.fx.crack(fp, { color: '#3949AB', radius: 0.55, duration: 0.8, intensity: 3.5, scale: 4.2 });
      sparks(s, fp, { color: ['#E8EAF6', '#7986CB'], count: 22, speed: [2, 5], cone: 1.1 });
      smoke(s, fp, { color: ['#0B0E24', '#161C40'], count: 9, spread: 0.14, opacity: [0.35, 0.55], rise: [0.3, 0.8] });
      s.fx.light(fp, { color: '#5C6BC0', intensity: 10, duration: 0.45 });
      s.fx.shake(0.18);
      s.fx.hitStop(0.04);
      s.fx.sfx('clash_hit', { volume: 0.5, rate: 0.7 });
    });
    s.tl.to(sword.rotation, { z: 0.039, duration: 0.054, ease: 'power2.out', onUpdate: pin }, 0.36);
    s.tl.to(sword.rotation, { z: 0.112, duration: 0.325, ease: 'elastic.out(1,0.322)', onUpdate: pin }, 0.414);
    // The Abyss climbs the blade from the split in the stone.
    const ooze = parts(s, tip);
    for (let i = 0; i < 5; i++) {
      const stem = s.fx.add(new THREE.Group(), tip);
      const path = new THREE.CatmullRomCurve3(Array.from({ length: 19 }, (_, j) => {
        const f = j / 18, a = i * 1.2566 + 4.9 * f, r = 0.107 + 0.034 * i;
        return new THREE.Vector3(r * Math.sin(a), (0.532 + 0.144 * i) * f, r * Math.cos(a));
      }));
      const thread = prop(s, new THREE.TubeGeometry(path, 29, 0.018 + i * 0.001, 6),
        solidMat(s, '#100D24', { emissive: '#312083', emissiveIntensity: 0.67 }), undefined, stem);
      const end = path.getPoint(1);
      ooze.ball('+#7D6AFF', [end.x, end.y, end.z], [0.018, 0.034, 0.018], thread);
      stem.scale.y = 0.001;
      s.tl.to(stem.scale, { y: 1, duration: 0.309, ease: 'power1.out' }, 0.387 + 0.046 * i);
      s.tl.to(stem.rotation, { y: -2.874, duration: 0.569, ease: 'sine.inOut' }, 0.368 + i * 0.021);
    }
    s.at(0.5, () => {
      motes(s, fp, { color: ['#3949AB', '#9FA8DA', '#0D1033'], count: 16, spread: 0.25, speed: [0.1, 0.5] });
      smoke(s, fp, { color: ['#06081A', '#10143A'], count: 6, spread: 0.3, opacity: [0.3, 0.5], rise: [0.15, 0.4] });
    });
    s.at(0.62, () => glint(s, inner.localToWorld(new THREE.Vector3(0, -0.04, 0.097)), { color: '#E8EAF6', size: 0.32 }));
    s.drop(g, 0.85, 0.25);
  },

  // Bayonetta — Witch Time ripples out, an Umbran circle opens and a colossal hair-woven stiletto (Wicked Weave) stomps the stone; butterflies scatter.
  bayonetta: (s) => {
    s.fx.shockwave(s.center, { color: '#9B5CFF', radius: 2.1, duration: 0.5, facing: 'camera', thickness: 0.03, intensity: 1.8 });
    s.fx.hitStop(0.04);
    s.fx.sfx('mythic_timestop', { volume: 0.35, rate: 1.5 });
    emblem(s, drawUmbra, { t: 0.04, at: s.p(s.fit(1.047, 0.912), 1.2, -0.12), w: s.fit(1.029, 0.812), blend: 'add', hold: 0.48, spin: 1.6, pop: 0.16 });
    const g = rig(s);
    const heel = prop(
      s,
      shapeGeo(HEEL, 0.18, 0.018),
      solidMat(s, '#1C0F2E', { metal: 0.42, rough: 0.28, emissive: '#51217B', emissiveIntensity: 0.64 }),
      undefined,
      g,
    );
    const boot = parts(s, heel);
    boot.box('*#CB1D37', [-0.31, -0.11, 0.12], [0.23, 0.13, 0.1]);
    boot.rod('*#BD1230', [-0.33, 0.04, 0.13], [-0.33, -0.5, 0.13], 0.055);
    boot.rod('*#E2BD66', [-0.33, -0.49, 0.13], [-0.33, -0.6, 0.13], 0.04);
    boot.rod('*#D6A557', [-0.39, 0.6, 0.12], [-0.08, 0.54, 0.12], 0.022);
    boot.ring('*#E9B745', [-0.23, -0.08, 0.16], 0.092, 0.017);
    boot.ball('*#B052DA', [-0.23, -0.08, 0.17], [0.07, 0.07, 0.04]);
    boot.rod('*#D6A557', [0.07, -0.6, 0.11], [0.36, -0.58, 0.11], 0.019);
    for (let i = 0; i < 4; i++) {
      boot.rod('*#D6A557', [-0.32, 0.42 - 0.1 * i, 0.12], [-0.13, 0.34 - 0.1 * i, 0.12], 0.009);
      boot.rod('*#D6A557', [-0.32, 0.34 - 0.1 * i, 0.12], [-0.13, 0.42 - 0.1 * i, 0.12], 0.009);
    }
    const x = s.fit(1.047, 0.912);
    const size = s.fit(1.173, 0.947);
    const fp = floorPt(s, x - 0.257 * size, 0.211, 0.011);
    const anchor = g.worldToLocal(fp.clone());
    heel.rotation.set(0, -0.472, -0.42);
    const start = new THREE.Vector3(x, 1.199, -0.113);
    const end = anchor.clone().add(new THREE.Vector3(0.271, 0.614, -0.099).multiplyScalar(size));
    s.tl.to(heel.rotation, { y: 0.12, z: 0, duration: 0.198, ease: 'power2.in' }, 0.232);
    s.tl.to(heel.rotation, { y: 0.573, z: 0.321, duration: 0.215, ease: 'power1.in' }, 0.663);
    fly(s, heel, { from: start, to: end, t: 0.143, dur: 0.287, ease: 'power2.in',
      trail: { color: '#9B5CFF', width: 0.117, length: 10 } });
    s.tl.fromTo(heel.scale, { x: 0.08, y: 0.08, z: 0.08 }, { x: size, y: size, z: size, duration: 0.191,
      ease: 'power1.in', immediateRender: false }, 0.143);
    // Locks of the weave remain threaded through the seal while the boot
    // moves. Measure at the cuff in the same frame as the portal.
    const woven = s.fx.add(new THREE.Group(), g);
    const shadow = solidMat(s, '#150E23', { metal: 0.47, rough: 0.265, emissive: '#322051', emissiveIntensity: 0.49 });
    const rim = solidMat(s, '#48285E', { emissive: '#7B409D', emissiveIntensity: 0.72 });
    const locks = Array.from({ length: 10 }, (_, i) => strand(s, woven, i % 4 ? shadow : rim, 19));
    const weave = { phase: 0 };
    const cuff = new THREE.Vector3();
    const update = () => {
      heel.updateMatrix();
      for (let i = 0; i < locks.length; i++) {
        const a = i * TAU / locks.length;
        cuff.set(-0.233 + Math.sin(a) * 0.11, 0.55, 0.068 * Math.cos(a)).applyMatrix4(heel.matrix);
        const lock = locks[i]!;
        lock.pts.forEach((v, j) => {
          const f = j / 19, angle = a + 2.865 * f + weave.phase * f;
          const radius = f * (0.193 + 0.055 * Math.sin(i + weave.phase));
          v.lerpVectors(cuff, start, f);
          v.x += Math.sin(angle) * radius;
          v.z += Math.cos(angle) * radius;
          v.y += Math.sin(f * Math.PI) * (0.068 * Math.cos(angle) + 0.098);
        });
        lock.bend((0.031 + i % 3 * 0.006) * Math.min(1, heel.scale.y));
      }
    };
    woven.visible = false;
    s.tl.set(woven, { visible: true }, 0.242);
    s.tl.to(weave, { phase: 5.322, duration: 0.626, ease: 'none', onUpdate: update }, 0.242);
    s.tl.set(woven, { visible: false }, 0.849);
    s.at(0.43, () => {
      s.fx.shockwave(fp, { color: '#E8C25A', radius: 1.1, duration: 0.45, facing: 'y', intensity: 2.2, thickness: 0.07 });
      sparks(s, fp, { color: ['#E8C25A', '#FFF1C0', '#B07CFF'], count: 24, speed: [2, 5], cone: 1.2 });
      s.fx.light(fp, { color: '#9B5CFF', intensity: 12, duration: 0.45 });
      s.fx.shake(0.2);
      s.fx.sfx('clash_hit', { volume: 0.5, rate: 0.65 });
    });
    s.tl.to(heel.position, { y: end.y + 0.057, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.437);
    s.tl.to(heel.position, { x: start.x, y: start.y, z: start.z, duration: 0.2, ease: 'power3.in' }, 0.66);
    s.tl.to(heel.scale, { x: 0.3, y: 0.3, z: 0.3, duration: 0.2, ease: 'power3.in' }, 0.66);
    s.drop(g, 0.86, 0.06);

    // Each side of the ink drawing hinges independently about the thorax.
    const ink = canvasTex(s, drawButterfly, 144, 0.8);
    const panels = [-1, 1].map(side => {
      const wing = new THREE.PlaneGeometry(0.136, 0.217);
      wing.translate(side * 0.068, 0, 0);
      const uv = wing.getAttribute('uv');
      for (let j = 0; j < uv.count; j++) uv.setX(j, (side > 0 ? 0.5 : 0) + 0.5 * uv.getX(j));
      return wing;
    });
    for (let i = 0; i < 6; i++) {
      const t = 0.442 + i * 0.023;
      const body = rig(s, fp);
      const mat = spriteMat(s, ink, { blend: 'add' });
      const wings = panels.map(p => prop(s, p, mat, undefined, body));
      const flap = { angle: 0 };
      body.rotation.z = (i - 3) * -0.221;
      const finish = s.p(s.fit(0.49 + i * 0.227, 0.449 + i * 0.14), 0.876 - 0.286 * (i % 3), 0.212 + 0.052 * i);
      fly(s, body, { from: fp, to: finish, t, dur: 0.56, arc: 0.117 + i * 0.034, ease: 'power1.out' });
      s.tl.to(flap, { angle: 15.184 + i * 0.87, duration: 0.61, ease: 'none', onUpdate: () => {
        const a = 0.472 + 0.806 * Math.cos(flap.angle + i);
        wings[0]!.rotation.y = a;
        wings[1]!.rotation.y = -a;
      } }, t);
      s.drop(body, t + 0.436, 0.165);
    }

  },

  // Big Boss — a codec call crackles open beside him (140.85, voice meter jumping): «Kept you waiting, huh?» — then the screen collapses to a line.
  'big-boss': (s) => {
    const small = s.fx.camera.aspect < 0.93;
    const g = rig(s, s.p(small ? 0 : 1.235, small ? 1.19 : 0.405, 0.077));
    const set = rig(s, s.p(-1.032, -0.164, 0.18));
    const radio = parts(s, set);
    radio.box('*#2E3624', [0, 0, 0], [0.436, 0.667, 0.208]);
    radio.box('#172320', [0, 0.134, 0.106], [0.362, 0.239, 0.044]);
    radio.box('#53845D', [0, 0.138, 0.128], [0.31, 0.129, 0.012]);
    radio.print((c, w, h) => {
      text(c, '140.85', { x: w / 2, y: h / 2, size: h * 0.8, weight: 800, font: 'mono', fill: '#D8FFBB', maxWidth: w * 0.93 });
    }, [0, 0.138, 0.139], 0.31, 0.127);
    radio.rod('#20201B', [-0.133, 0.33, 0], [-0.133, 0.491, 0], 0.055, 0.029);
    const aerial = radio.rod('*#B0A682', [-0.133, 0.47, 0], [-0.133, 1.09, 0], 0.018, 0.011);
    radio.rod('*#5F6745', [0.106, 0.327, 0], [0.106, 0.409, 0], 0.064, 0.063);
    for (let i = 0; i < 6; i++) radio.box('#0D1510', [0, -0.039 - 0.041 * i, 0.104], [0.276, 0.018, 0.026]);
    const pilot = radio.ball('+#C1FF88', [0.144, 0.289, 0.094], [0.022, 0.022, 0.024]);
    set.rotation.z = 0.17;
    popIn(s, set, 0, 0.149);
    s.tl.from(aerial.scale, { y: 0.01, duration: 0.21, ease: 'power2.out' }, 0.086);
    s.tl.from(aerial.position, { y: 0.472, duration: 0.21, ease: 'power2.out' }, 0.086);
    s.tl.to(pilot.scale, { x: 0.037, y: 0.037, duration: 0.097, yoyo: true, repeat: 7 }, 0.067);
    s.drop(set, 0.88, 0.12);
    const draw =
      (line: boolean): Draw =>
      (c, w, h) =>
        drawCodec(c, w, h, line);
    const tex = canvasTex(s, draw(false), 512, 0.56);
    const PW = small ? 0.98 : 1.28;
    const PH = PW * 0.56;
    planes(s, tex, 1, PW, { aspect: 0.56, blend: 'add', parent: g, opacity: 0.95 });
    const sweep = parts(s, g).box('+#A1EF9F', [0, PH / 2, 0.014], [PW * 0.948, 0.004, 0.002]);
    s.tl.to(sweep.position, { y: -PH / 2, duration: 0.33, repeat: 1, ease: 'none' }, 0.14);
    const green = glowMat(s, '#7CFFA0', { intensity: 2.2 });
    for (let i = 0; i < 5; i++) {
      const geo = new THREE.BoxGeometry(0.022, 1, 0.004);
      geo.translate(0, 0.5, 0);
      const bar = prop(s, geo, green.material, [-PW / 2 + PW * (0.085 + i * 0.033), PH / 2 - PH * 0.68, 0.006], g);
      bar.scale.y = 0.02;
      s.tl.to(bar.scale, { y: 0.1 + s.rng() * 0.16, duration: 0.06 + i * 0.012, yoyo: true, repeat: 7, ease: 'sine.inOut' }, 0.14);
    }
    g.scale.set(0.05, 0.02, 1);
    s.tl.to(g.scale, { x: 1, duration: 0.06, ease: 'power2.out' }, 0);
    s.tl.to(g.scale, { y: 1, duration: 0.08, ease: 'power2.out' }, 0.06);
    s.fx.sfx('ui_click', { volume: 0.35, rate: 1.7 });
    s.at(0.3, () => {
      redraw(tex, draw(true));
      s.fx.sfx('stat_tick', { volume: 0.3, rate: 0.75 });
    });
    s.tl.to(g.scale, { y: 0.015, duration: 0.06, ease: 'power2.in' }, 0.86);
    s.tl.to(g.scale, { x: 0.001, duration: 0.06, ease: 'power2.in' }, 0.92);
    s.drop(g, 0.98, 0.04);
  },

  // Dracula — «What is a man?»: he raises a golden goblet of wine, hurls it to the floor where it shatters in red — «BASTA PARLARE!»
  'dracula-castlevania': (s) => {
    const cup = s.fx.add(new THREE.Group());
    prop(s, new THREE.LatheGeometry(GOBLET.map(([x, y]) => new THREE.Vector2(x, y)), 20), solidMat(s, '#D4AF37', { metal: 0.95, rough: 0.22, emissive: '#3A2600', emissiveIntensity: 0.7 }), [0, -0.135, 0], cup);
    prop(s, new THREE.CircleGeometry(0.072, 20), glowMat(s, '#7A0010', { intensity: 1.3, blend: 'alpha' }).material, [0, 0.11, 0], cup).rotation.x = -Math.PI / 2;
    const lo = s.p(-0.95, -0.35, 0.22);
    const hi = s.p(-0.95, 0.12, 0.22);
    cup.position.copy(lo);
    popIn(s, cup, 0, 0.16, 1.8);
    s.tl.to(cup.position, { x: hi.x, y: hi.y, z: hi.z, duration: 0.2, ease: 'power2.out' }, 0.02);
    s.tl.to(cup.rotation, { z: -0.25, duration: 0.2, ease: 'power2.out' }, 0.02);
    s.at(0.16, () => glint(s, s.p(-0.84, 0.38, 0.3), { color: '#FFE9A0', size: 0.32 }));
    const tgt = floorPt(s, -0.58, 0.44, 0.08);
    s.tl.to(cup.rotation, { x: 6, z: -4, duration: 0.18, ease: 'none' }, 0.28);
    s.at(0.28, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.1 }));
    moveTo(s, cup, tgt, 0.28, 0.18, {
      ease: 'power2.in',
      trail: '#B0001A',
      width: 0.1,
      onArrive: () => {
        cup.visible = false;
        shards(s, tgt, { color: ['#FFE9A0', '#D4AF37', '#FFFFFF'], count: 28, speed: [1.2, 3.4], cone: 1.3, size: [0.05, 0.1] });
        burst(s, { count: 30, at: tgt, spread: 0.05, velocity: { dir: [0, 1, 0], cone: 1.2, speed: [1, 3.2] }, life: [0.4, 0.8], size: [0.035, 0.065], color: ['#D0102A', '#FF2A3A', '#8A0010'], gravity: 7, drag: 1, shape: 'dot', blend: 'alpha', intensity: 1 });
        burst(s, { count: 12, at: tgt, spread: 0.05, velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.2, 3] }, life: [0.35, 0.6], size: [0.025, 0.045], color: ['#FF3040', '#FF6A6A'], gravity: 7, drag: 1, shape: 'dot', intensity: [1.6, 2.4] });
        s.fx.shockwave(tgt, { color: '#B0001A', radius: 0.55, duration: 0.35, facing: 'y', intensity: 1.6, thickness: 0.1 });
        s.fx.light(tgt, { color: '#FF3A2A', intensity: 4, duration: 0.35 });
        s.fx.sfx('mythic_glass', { volume: 0.45, rate: 1.25 });
      },
    });
    s.drop(cup, 0.5, 0.02);
    word(s, 'BASTA PARLARE!', { t: 0.5, where: 'above', font: 'serif', italic: true, fill: '#FFD54F', stroke: '#4A0E0E', w: 1.4, aspect: 0.2, hold: 0.45 });
  },

  // Madeline — a strawberry bobs beside the slab; she dashes up through it (hair flashing red → blue) and the berry is collected with a sparkle.
  'madeline-celeste': {
    offset: 0.1,
    main: (s) => {
      const berry = s.fx.add(new THREE.Group());
      const bp = s.p(0.95, 0.7, 0.12);
      berry.position.copy(bp);
      prop(s, new THREE.SphereGeometry(0.07, 16, 12), solidMat(s, '#E53935', { metal: 0.1, rough: 0.3, emissive: '#7A0A0A', emissiveIntensity: 0.7 }), undefined, berry).scale.set(0.95, 1.12, 0.95);
      prop(s, new THREE.ConeGeometry(0.06, 0.035, 6), solidMat(s, '#43A047', { metal: 0, rough: 0.6, emissive: '#1B5E20', emissiveIntensity: 0.6 }), [0, 0.075, 0], berry).rotation.x = Math.PI;
      popIn(s, berry, 0, 0.16);
      s.tl.to(berry.position, { y: bp.y + 0.05, duration: 0.1, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.06);
      s.tl.to(berry.rotation, { y: TAU, duration: 0.6, ease: 'none' }, 0);
      const dh = glowMat(s, '#FF5A5A', { intensity: 2.6 });
      const dot = prop(s, new THREE.SphereGeometry(0.045, 12, 8), dh.material);
      const start = s.p(0.98, -0.78, 0.14);
      fly(s, dot, { from: start, to: bp, t: 0.28, dur: 0.1, ease: 'power2.in', trail: { color: '#90CAF9', width: 0.1, length: 10, intensity: 2 } });
      s.at(0.28, () => {
        dh.color.value.set('#90CAF9');
        smoke(s, start, { color: ['#FFFFFF', '#DDE8F5'], count: 5, spread: 0.05, size: [0.08, 0.14], opacity: [0.35, 0.5] });
        streaks(s, start, s.up, { count: 8, color: ['#90CAF9', '#FFFFFF'], spread: 0.06 });
        s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.7 });
      });
      s.at(0.38, () => {
        burst(s, { count: 14, at: bp, spread: 0.03, velocity: { cone: Math.PI, speed: [1, 2.6] }, life: [0.3, 0.55], size: [0.03, 0.05], color: ['#E53935', '#FFFFFF', '#90CAF9'], drag: 2, shape: 'star', intensity: [2, 3] });
        glint(s, bp, { color: '#FFFFFF', size: 0.4 });
        s.fx.sfx('rarity_rare', { volume: 0.4, rate: 1.4 });
      });
      s.tl.to(berry.scale, { x: 1.35, y: 1.35, z: 1.35, duration: 0.08, ease: 'power2.out' }, 0.38);
      s.tl.to(berry.position, { y: bp.y + 0.28, duration: 0.4, ease: 'power2.out' }, 0.4);
      s.drop(dot, 0.4, 0.06);
      s.drop(berry, 0.62, 0.18);
    },
  },

  // Master Xehanort — a golden clock face wakes behind him and its hands spin backwards, his No Name Keyblade forms in a corridor of darkness and twirls, and thirteen lights (the Seekers) blink on.
  'master-xehanort': (s) => {
    const cc = s.p(0, 0.3, -0.5);
    emblem(s, drawClock, { t: 0, at: cc, w: 2.314, px: 512, blend: 'add', color: '#FFE08A', hold: 0.62, pop: 0.22, ease: 'power2.out' });
    const hands = rig(s, s.p(0, 0.3, -0.24));
    const hg = glowMat(s, '#FFD54F', { intensity: 2.4, opacity: 0 });
    const hourGeo = new THREE.BoxGeometry(0.05, 0.66, 0.01);
    hourGeo.translate(0, 0.33, 0);
    const minGeo = new THREE.BoxGeometry(0.036, 0.92, 0.01);
    minGeo.translate(0, 0.46, 0);
    const hh = prop(s, hourGeo, hg.material, undefined, hands);
    const mh = prop(s, minGeo, hg.material, undefined, hands);
    s.tl.to(hg.opacity, { value: 0.9, duration: 0.12 }, 0.05);
    s.tl.to(mh.rotation, { z: TAU * 2.5, duration: 0.7, ease: 'power2.inOut' }, 0.05);
    s.tl.to(hh.rotation, { z: TAU * 0.5, duration: 0.7, ease: 'power2.inOut' }, 0.05);
    s.drop(hands, 0.78, 0.2);

    const kp = s.p(s.fit(0.972, 0.867), 0.088, 0.173);
    const g = rig(s, kp);
    const kb = new THREE.Group();
    g.add(kb);
    const key = parts(s, kb);
    // No Name. The hilt cradles a second eye, with a chain pivot at its foot.
    key.rod('*#262738', [0, -0.417, 0], [0, 0.648, 0], 0.042, 0.027);
    key.rod('*#FFD16A', [0, -0.431, 0], [0, -0.398, 0], 0.065, 0.049);
    key.cut('*#42435B', [0, 0.285, 0], [[0, 0.659], [-0.074, 0.456], [-0.033, 0.358], [-0.078, 0.241], [-0.043, 0.202], [-0.087, 0.079], [0, -0.089], [0.087, 0.079], [0.043, 0.202], [0.078, 0.241], [0.033, 0.358], [0.074, 0.456]], 0.054);
    key.cut('*#ADBAC8', [0, 0.277, 0.037], [[0, 0.621], [-0.037, 0.398], [0, -0.054], [0.037, 0.398]], 0.013);
    for (let i = 0; i < 6; i++)
      key.rod(i === 5 ? '*#FFDB75' : '*#86838F', [0, -0.372 + i * 0.052, 0], [0, -0.356 + i * 0.052, 0], 0.044);
    for (const side of [-1, 1]) {
      const quillon = new THREE.Group();
      quillon.scale.x = side;
      kb.add(quillon);
      key.cut('*#48485E', [0.111, -0.207, 0], [[0, 0.007], [0.131, 0.058], [0.229, 0.186], [0.214, 0.01], [0.16, -0.113], [0.173, -0.263], [0.214, -0.321], [0, -0.458], [0, -0.392], [0.11, -0.298], [0.082, -0.112], [0, -0.103]], 0.044, quillon);
      key.rod('*#F1CA6A', [0.017, -0.408, 0.029], [0.191, -0.29, 0.031], 0.023, 0.014, quillon);
      key.rod('*#B5C4D0', [0, -0.079, 0.049], [0.191, -0.002, 0.035], 0.029, 0.003, quillon);
      key.rod('*#7E7C8B', [0.041, 0.532, 0.015], [0.146, 0.662, 0.03], 0.055, 0.036, quillon);
      key.rod('*#D6C098', [0.146, 0.662, 0.03], [0.112, 0.789, 0.022], 0.036, 0.001, quillon);
    }
    const teeth = prop(s, shapeGeo(KEY_TEETH, 0.048, 0.007), solidMat(s, '#726880', { metal: 0.78, emissive: '#352D43' }), [-0.168, 0.487, -0.003], kb);
    teeth.scale.set(1.857, 1.623, 1);
    teeth.rotation.z = Math.PI;
    key.cut('*#D2C5BB', [0, 0.479, 0.044], [[0, 0], [-0.106, 0.175], [0, 0.143], [0.106, 0.175]], 0.033);
    key.ring('*#FFC961', [0, -0.025, 0.054], 0.102, 0.022).scale.y = 0.796;
    const eye = new THREE.Group();
    eye.position.set(0, -0.024, 0.072);
    kb.add(eye);
    key.ball('#61DDFE', [0, 0, 0], [0.095, 0.068, 0.045], eye);
    const pupil = key.ball('#0C1140', [0, 0, 0.039], [0.022, 0.06, 0.015], eye);
    key.ball('+#B6FDFF', [0.037, 0.029, 0.045], [0.016, 0.016, 0.015], eye);
    key.ring('*#D29544', [0, -0.436, 0], 0.043, 0.011);
    const chain = parts(s, g);
    const links = Array.from({ length: 7 }, (_, i) => {
      const link = chain.ring('*#E9CF87', [0, 0, 0], 0.023, 0.007);
      link.rotation.order = 'ZXY';
      link.rotation.y = i % 2 ? Math.PI * 0.392 : -0.371;
      link.scale.y = 1.409;
      return link;
    });
    const charm = new THREE.Group();
    g.add(charm);
    chain.cut('*#4B4B64', [0, -0.048, 0], [[0, 0.03], [-0.091, 0.064], [-0.042, -0.044], [-0.061, -0.063], [0, -0.125], [0.061, -0.063], [0.042, -0.044], [0.091, 0.064]], 0.027, charm);
    chain.ball('+#34BFFE', [0, -0.047, 0.022], [0.036, 0.026, 0.012], charm);
    kb.rotation.order = 'ZYX';
    kb.rotation.z = -0.153;
    popIn(s, g, 0.112, 0.194, s.fit(1.215, 1.068));
    const turn = s.ctx.sm.rig.calm ? 0 : TAU;
    s.tl.to(kb.rotation, { z: 0.309 - turn, y: -0.67, duration: 0.396, ease: 'power2.inOut' }, 0.263);
    s.tl.to(kb.rotation, { z: -0.146 - turn, y: 0.151, duration: 0.219, ease: 'back.out(1.6)' }, 0.659);
    s.tl.fromTo(eye.scale, { y: 0.044 }, { y: 1, duration: 0.11 }, 0.634);
    s.tl.to(pupil.position, { x: -0.027, duration: 0.134 }, 0.741);
    // Inertia trails the hilt by a different angle at each link. Integrate
    // fixed lengths from the pommel so it never separates, including on seek.
    const tip = new THREE.Vector3();
    const swing = { t: 0 };
    s.tl.to(swing, { t: 1.148, duration: 1.148, ease: 'none', onUpdate: () => {
      tip.set(0, -0.466, 0).applyQuaternion(kb.quaternion);
      links.forEach((link, i) => {
        const d = swing.t - 0.446 - i * 0.012;
        const a = 0.217 * Math.sin(17 * d) + (turn ? 1 : 0.32) * (1.387 * Math.exp(-75 * d * d) - 0.514 * Math.exp(-72 * (d - 0.264) ** 2));
        link.rotation.z = a;
        link.position.copy(tip);
        tip.x += Math.sin(a) * 0.047;
        tip.y -= Math.cos(a) * 0.047;
        link.position.lerp(tip, 0.5);
        charm.rotation.z = a;
      });
      charm.position.copy(tip);
    } }, 0);
    // Thirteen hooded markers wake in reverse order, one for each tick.
    const seekers = rig(s, cc);
    const circle = parts(s, seekers);
    for (let i = 0; i < 13; i++) {
      const a = Math.PI * 0.5 + (i / 13) * TAU;
      const hood = new THREE.Group();
      hood.position.set(Math.cos(a) * 1.262, Math.sin(a) * 1.262, 0.06);
      seekers.add(hood);
      circle.cut('#161220', [0, 0, 0], [[-0.108, -0.094], [-0.068, -0.011], [-0.062, 0.062], [0, 0.129], [0.062, 0.062], [0.068, -0.011], [0.108, -0.094]], 0.032, hood);
      circle.ball('#534163', [0, 0.018, 0.021], [0.053, 0.069, 0.011], hood);
      circle.ball('#110D19', [0, 0.009, 0.035], [0.043, 0.058, 0.009], hood);
      circle.ball('+#FFD677', [0, 0.021, 0.05], [0.027, 0.014, 0.009], hood);
      popIn(s, hood, 0.468 + i * 0.022, 0.117);
    }
    s.drop(seekers, 0.928, 0.185);
    s.at(0.12, () => {
      smoke(s, kp, { color: ['#07070C', '#1A1428'], count: 10, spread: 0.25, opacity: [0.35, 0.5] });
      motes(s, kp, { color: ['#5A4A8A', '#FFD54F'], count: 12, spread: 0.3 });
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.15 });
    });
    s.at(0.51, () => {
      for (let i = 0; i < 13; i++) {
        const a = Math.PI / 2 + (i / 13) * TAU;
        s.fx.burst({ count: 1, at: s.p(Math.cos(a) * 1.234, 0.3 + Math.sin(a) * 1.234, -0.3), life: 0.4, size: 0.16, endScale: 0.2, color: i % 2 ? '#FFD54F' : '#FFF4D0', shape: 'star', intensity: 3.6, spin: 2, delay: i * 0.018 });
      }
      s.fx.sfx('stat_tick', { volume: 0.32, rate: 0.55 });
    });
    s.drop(g, 0.95, 0.2);
  },

  // Pyramid Head — the Great Knife is dragged slowly across the front of the pedestal, its tip screeching sparks over the stone.
  'pyramid-head': (s) => {
    const holder = s.fx.add(new THREE.Group());
    const a = floorPt(s, -0.9, 0.62, 0);
    const b = floorPt(s, 0.1, 0.62, 0);
    const back = s.right.clone().negate();
    // sparks kick back and UP off the stone (a flat spray at disc height vanished into the pedestal)
    const kick = back.clone().addScaledVector(UP, 0.8).addScaledVector(fwd(s), 0.25).normalize();
    holder.position.copy(a);
    holder.rotation.y = yawOf(s.right.x, s.right.z);
    const tilt = s.fx.add(new THREE.Group(), holder);
    tilt.rotation.z = 0.15;
    tilt.scale.setScalar(0.65);
    // the tip glows hot from the drag: alpha-blended core (reads on the bright travertine) + additive halo
    const hot = glowMat(s, '#FF3A00', { intensity: 1.1, opacity: 0, blend: 'alpha' });
    prop(s, new THREE.SphereGeometry(0.045, 12, 8), hot.material, [0, 0.03, 0], holder);
    const halo = glowMat(s, '#FF7A20', { intensity: 2.2, opacity: 0 });
    prop(s, new THREE.SphereGeometry(0.08, 12, 8), halo.material, [0, 0.03, 0], holder);
    s.tl.to(hot.opacity, { value: 1, duration: 0.16 }, 0);
    s.tl.to(halo.opacity, { value: 0.3, duration: 0.16 }, 0);
    const rust = solidMat(s, '#5A4636', { metal: 0.7, rough: 0.78, emissive: '#160A05', opacity: 0 });
    prop(s, anchored(GREAT_KNIFE, 0.03, 0.006), rust, undefined, tilt);
    prop(s, new THREE.BoxGeometry(0.32, 0.04, 0.04), rust, [1.24, 0.08, 0], tilt);
    s.tl.to(rust, { opacity: 1, duration: 0.16 }, 0);
    s.tl.to(holder.position, { x: b.x, y: b.y, z: b.z, duration: 0.7, ease: 'power1.inOut' }, 0.05);
    for (let i = 0; i < 9; i++) {
      s.at(0.08 + i * 0.075, () => {
        const tip = holder.position.clone().addScaledVector(UP, 0.04);
        burst(s, { count: 8, at: tip, spread: 0.03, velocity: { dir: kick, cone: 0.6, speed: [1.8, 4] }, life: [0.3, 0.55], size: [0.05, 0.09], color: ['#FFB060', '#FF6A20', '#FFE0B0'], gravity: 4, drag: 2.2, shape: 'spark', stretch: 0.22, hot: 0.6, intensity: [2.4, 3.4] });
        // saturated alpha streaks: additive sparks alone wash out on the bright travertine
        burst(s, { count: 10, at: tip, spread: 0.03, velocity: { dir: kick, cone: 0.6, speed: [1.5, 3.4] }, life: [0.3, 0.5], size: [0.055, 0.095], color: ['#FF4A00', '#D02E00', '#FF8A00'], gravity: 4, drag: 2, shape: 'spark', stretch: 0.22, blend: 'alpha', intensity: 1.3 });
      });
    }
    s.at(0.05, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 0.55 });
      s.fx.light(floorPt(s, -0.4, 0.62, 0.25), { color: '#FF7A30', intensity: 4, duration: 0.8, attack: 0.1 });
    });
    s.at(0.4, () => {
      s.fx.sfx('clash_crack', { volume: 0.22, rate: 0.5 });
      flakes(s, holder.position.clone().addScaledVector(UP, 0.05), { shape: 'square', color: ['#6E4A30', '#8B1A10', '#3A2A20'], count: 10, spread: 0.2, dir: kick, speed: [0.4, 1.2], gravity: 3, size: [0.014, 0.026], life: [0.4, 0.8] });
    });
    s.drop(holder, 0.85, 0.2);
  },

  // Sub-Zero — Ice Clone: a frozen double of the slab slides out beside him, frost creeping over it... then it shatters into glittering shards.
  'sub-zero': {
    offset: 0.1,
    main: (s) => {
      const gh = s.fx.ghost(s.ctx.slab, { color: '#CFF3FF', opacity: 0, intensity: 1.03, portrait: 0.68 });
      const o = gh.object;
      const to = o.position.clone().addScaledVector(s.right, s.fit(-1.11, -0.934)).addScaledVector(s.toCam, -0.32);
      s.tl.to(o.position, { x: to.x, y: to.y, z: to.z, duration: 0.14, ease: 'power3.out' }, 0);
      s.tl.to(o.scale, { x: 0.92, y: 0.92, z: 0.92, duration: 0.14 }, 0);
      s.tl.to(gh.opacity, { value: 0.85, duration: 0.1 }, 0.03);
      // The clone hisses just after the main freeze, as its opacity rises.
      s.fx.sfx('vfx_frost', { volume: 0.3, rate: 1.4, delay: 1 / 30 });
      s.at(0.14, () => {
        flakes(s, to, { shape: 'shard', color: ['#FFFFFF', '#CFF3FF'], count: 18, spread: [0.45, 0.75, 0.05], speed: [0.05, 0.2], gravity: 0, life: [0.25, 0.45], blend: 'add' });
        motes(s, to, { color: ['#FFFFFF', '#CFF3FF', '#2C6BD8'], count: 16, spread: 0.6 });
        s.fx.light(to, { color: '#7FB8FF', intensity: 4.1, duration: 0.54, attack: 0.15 });
      });
      s.tl.to(gh.opacity, { value: 1, duration: 0.25, ease: 'power1.in' }, 0.15);
      // A seam grows from the respirator to each of the edges. Give the
      // actual pieces thickness so the fracture stays legible as they turn.
      const ice = rig(s, to);
      const hull = parts(s, ice);
      ice.scale.x = s.fit(1, 0.822);
      const seams: [number, number][] = [
        [-0.427, 0.72], [-0.108, 0.72], [0.427, 0.72], [0.427, 0.46], [0.427, -0.3],
        [0.427, -0.72], [0.081, -0.72], [-0.427, -0.72], [-0.427, -0.235], [-0.427, 0.243],
      ];
      const frost = solidMat(s, '#71C3EE', { metal: 0.44, rough: 0.15, emissive: '#68B4E2', emissiveIntensity: 0.36, opacity: 0.36 });
      const edge = glowMat(s, '#9DF0FD', { intensity: 1.64 }).material;
      for (let i = 0; i < seams.length; i++) {
        const [x, y] = seams[i]!, [u, v] = seams[(i + 1) % seams.length]!;
        const turn = i % 2 ? 1 : -1;
        const a = x * 0.47 + turn * y * 0.114;
        const b = y * 0.447 - turn * x * 0.131 + 0.086;
        const e = u * 0.47 - turn * v * 0.114;
        const f = v * 0.447 + turn * u * 0.131 + 0.086;
        const shard = new THREE.Group();
        ice.add(shard);
        const cx = (x + u) * 0.275, cy = (y + v) * 0.267 + 0.074;
        shard.position.set(cx, cy, 0.081);
        const pts: [number, number][] = [[0, 0.141], [a, b], [x, y], [u, v], [e, f]];
        const xx = pts.map(p => p[0]), yy = pts.map(p => p[1]);
        hull.part(shapeGeo(pts, 0.049, 0.002), frost,
          [(Math.min(...xx) + Math.max(...xx)) / 2 - cx, (Math.min(...yy) + Math.max(...yy)) / 2 - cy, 0], shard);
        const split = new THREE.Group();
        split.position.set(-cx, 0.141 - cy, 0.031);
        shard.add(split);
        for (const [p, q, j, k] of [[0, 0.141, a, b], [a, b, x, y]] as const) {
          const dir = new THREE.Vector3(j - p, k - q, 0);
          const segment = hull.part(new THREE.CylinderGeometry(0.004, 0.01, dir.length(), 5), edge, [(p + j) / 2, (q + k) / 2 - 0.141, 0], split);
          segment.quaternion.setFromUnitVectors(UP, dir.normalize());
        }
        popIn(s, shard, 0.117 + (y + 0.72) * 0.057, 0.107, 1, 'power1.out');
        popIn(s, split, 0.267 + (i % 3) * 0.031, 0.11, 1, 'power1.inOut');
        const release = 0.424 + (i % 4) * 0.009;
        s.tl.to(shard.position, { x: cx * 2.92, z: 0.3 + i * 0.039, duration: 0.394, ease: 'power2.out' }, release);
        s.tl.to(shard.position, { y: cy + 0.157 + cy * 0.913, duration: 0.164, ease: 'sine.out' }, release);
        s.tl.to(shard.position, { y: -1.2, duration: 0.371, ease: 'power2.in' }, release + 0.164);
        s.tl.to(shard.rotation, { x: i * 0.471, z: -turn * 2.98, y: cx * 13, duration: 0.402, ease: 'power1.out' }, release);
        s.tl.to(shard.scale, { x: 0.08, y: 0.09, z: 0.088, duration: 0.38, ease: 'sine.out' }, release);
      }
      const mask = new THREE.Group();
      ice.add(mask);
      mask.position.set(0, 0.141, 0.196);
      hull.cut('*#C3EFFF', [0, -0.012, 0.077], [[0, 0.164], [0.092, 0.07], [0.068, -0.143], [0, -0.188], [-0.068, -0.143], [-0.092, 0.07]], 0.102, mask);
      hull.cut('*#1A4775', [0, -0.028, 0.134], [[0, 0.113], [0.044, 0.059], [0.035, -0.113], [0, -0.169], [-0.035, -0.113], [-0.044, 0.059]], 0.022, mask);
      for (const d of [-1, 1]) {
        const cheek = new THREE.Group();
        mask.add(cheek);
        cheek.rotation.y = 0.569 * d;
        cheek.scale.x = d;
        hull.cut('*#9ADCFD', [0.166, -0.008, 0.07], [[0.033, 0.119], [0.188, 0.073], [0.299, 0.156], [0.268, -0.018], [0.207, -0.119], [0.073, -0.172]], 0.076, cheek);
        hull.ball('*#163963', [0.181, -0.024, 0.112], [0.073, 0.137, 0.02], cheek).rotation.z = -0.581;
        for (let i = 0; i < 3; i++) {
          hull.rod('*#6DAFEA', [0.108 + 0.035 * i, -0.087 + i * 0.047, 0.137], [0.182 + 0.033 * i, -0.108 + i * 0.047, 0.137], 0.009, 0.003, cheek);
        }
      }
      popIn(s, mask, 0.105, 0.173, 0.88);
      s.tl.to(mask.position, { y: 0.048, z: 0.769, duration: 0.247, ease: 'power2.out' }, 0.43);
      s.tl.to(mask.scale, { x: 1.51, y: 1.51, z: 1.51, duration: 0.178, ease: 'power2.out' }, 0.409);
      mask.rotation.y = -0.956;
      s.tl.to(mask.rotation, { y: 0.571, x: -0.136, duration: 0.543, ease: 'power2.out' }, 0.11);
      s.tl.to(mask.rotation, { x: 0.72, z: -0.421, duration: 0.194, ease: 'sine.in' }, 0.735);
      s.at(0.538, () => {
        for (const d of [-1, 1]) {
          const vent = mask.localToWorld(new THREE.Vector3(0.208 * d, -0.082, 0.04));
          burst(s, { at: vent, count: 15, spread: 0.023, velocity: { dir: [0.574 * d, -1, 0.252], cone: 0.296, speed: [0.714, 1.891] }, life: [0.167, 0.423], color: ['#A8EAFF', '#FFFFFF'], shape: 'dot', size: [0.009, 0.018], gravity: 0.48 });
          smoke(s, vent, { color: ['#CFF4FF'], count: 3, spread: 0.076, opacity: [0.17, 0.29], life: [0.187, 0.319] });
        }
      });
      s.drop(ice, 0.743, 0.178);
      const g1 = to.clone().addScaledVector(s.up, 0.5).addScaledVector(s.right, -0.3);
      const g2 = to.clone().addScaledVector(s.up, -0.45).addScaledVector(s.right, 0.32);
      s.at(0.44, () => {
        gh.opacity.value = 0;
        gh.dispose();
        shards(s, to, { color: ['#FFFFFF', '#CFF3FF', '#2C6BD8'], count: 34, speed: [1.5, 4.2], size: [0.03, 0.08] });
        sparks(s, to, { color: ['#FFFFFF', '#CFF3FF'], count: 14, speed: [2, 4.5] });
        glint(s, g1, { color: '#FFFFFF', size: 0.36 });
        glint(s, g2, { color: '#CFF3FF', size: 0.28 });
        smoke(s, to, { color: ['#E8F6FF', '#CFE6F5'], count: 5, spread: 0.3, opacity: [0.12, 0.2], life: [0.35, 0.6] });
        s.fx.shake(0.12);
        s.fx.sfx('mythic_glass', { volume: 0.45, rate: 1.15 });
      });
    },
  },

  // The Knight — a quick Nail strike cuts a pale crescent beside the slab; the hit spills SOUL that streams into its little horned mask.
  'the-knight': (s) => {
    const g = rig(s, s.p(0.772, 0.069, 0.148));
    const arm = s.fx.add(new THREE.Group(), g);
    const steel = solidMat(s, '#D9DDE6', { metal: 0.9, rough: 0.3, emissive: '#B3C4EA', emissiveIntensity: 0.6 });
    prop(s, anchored(NAIL, 0.012, 0.003), steel, undefined, arm);
    prop(s, new THREE.BoxGeometry(0.02, 0.07, 0.024), steel, [0.055, 0, 0], arm);
    prop(s, new THREE.BoxGeometry(0.06, 0.022, 0.02), solidMat(s, '#3A3A48', { metal: 0.4, rough: 0.6 }), [0.02, 0, 0], arm);
    arm.scale.set(1.78, 2.19, 1.52);
    const nail = parts(s, arm);
    nail.rod('#F0F5FF', [0.081, 0.013, 0.007], [0.454, 0.009, 0.007], 0.005, 0.002);
    for (let i = 0; i < 6; i++) nail.box('#444568', [0.095 + 0.055 * i, 0, 0.008], [0.022, 0.004, 0.003]).rotation.z = i % 2 ? 0.49 : -0.49;
    nail.rod('#30313A', [-0.114, 0, 0], [0.035, 0, 0], 0.022, 0.019);
    arm.rotation.z = 1.65;
    popIn(s, g, 0, 0.08);
    s.tl.to(arm.rotation, { z: -1.175, duration: 0.127, ease: 'power2.inOut' }, 0.05);
    s.at(0.07, () => {
      s.fx.slash(s.p(1.2, 0.2, 0.16), { color: '#FFFFFF', angle: 1.45, length: 1.05, width: 0.09, curve: 0.55, duration: 0.24, facing: 'camera', intensity: 3.6 });
      s.fx.sfx('vfx_slash', { volume: 0.35, rate: 1.5 });
    });
    const hit = s.p(1.607, 0.122, 0.152);
    s.at(0.12, () => {
      glint(s, hit, { color: '#FFFFFF', size: 0.38, life: 0.22 });
      sparks(s, hit, { color: ['#FFFFFF', '#E0E0F0'], count: 10, speed: [1.5, 3.5] });
      burst(s, { count: 10, at: hit, spread: 0.05, velocity: { cone: Math.PI, speed: [0.6, 1.8] }, life: [0.3, 0.6], size: [0.02, 0.04], color: ['#0B0B14', '#1B1B2E'], gravity: 2, drag: 1.5, shape: 'dot', blend: 'alpha', intensity: 1 });
    });
    s.drop(g, 0.6, 0.15);
    const vessel = s.p(-1.025, 0.771, 0.1);
    for (let i = 0; i < 6; i++) {
      const soul = prop(s, new THREE.SphereGeometry(0.03, 10, 8), glowMat(s, '#FFFFFF', { intensity: 2.6 }).material);
      const t0 = 0.16 + i * 0.035;
      fly(s, soul, { from: hit, to: vessel, t: t0, dur: 0.32, arc: 0.575 + i * 0.038, ease: 'power2.inOut', trail: { color: '#F1F1F1', width: 0.03, length: 8 } });
      s.drop(soul, t0 + 0.33, 0.04);
    }
    const mask = emblem(s, drawKnightMask, { t: 0.24, at: vessel, w: 0.615, aspect: 1.1, blend: 'alpha', hold: 0.5, pop: 0.16 });
    s.tl.to(mask.obj.scale, { x: 1.15, y: 1.15, z: 1.15, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.55);
    s.at(0.55, () => {
      glint(s, vessel, { color: '#FFFFFF', size: 0.45 });
      motes(s, vessel, { color: ['#FFFFFF', '#DADAE8'], count: 12, spread: 0.2 });
      s.fx.sfx('synergy_link', { volume: 0.3, rate: 1.5 });
    });
  },

  // Apocalypse — a sandstone pyramid heaves up out of the table behind him, four Horsemen sigils ignite round the slab and pour their power into its capstone.
  apocalypse: (s) => {
    const H = 2.611;
    const R = s.fit(2.317, 2.018);
    const base = floorPt(s, 0, -2.389, -0.263);
    const pyr = s.fx.add(new THREE.Group());
    pyr.position.copy(base);
    pyr.rotation.y = Math.atan2(s.toCam.x, s.toCam.z) + Math.PI / 4 + 0.302;
    // The courses rise one at a time. A thin lapis seam is exposed when
    // the layer above it locks into the stepped sandstone shell.
    const build = parts(s, pyr);
    const layers = 11;
    const h = H / layers;
    for (let i = 0; i < layers; i++) {
      const row = new THREE.Group();
      pyr.add(row);
      const r = R * (1 - i / layers);
      const end = r - R / layers * 0.694;
      build.part(new THREE.CylinderGeometry(end, r, h * 0.932, 4), i % 2 ? '*#A9783B' : '*#D8B071', [0, h * 0.463, 0], row);
      build.part(new THREE.CylinderGeometry(end * 0.993, end, h * 0.084, 4), i % 3 === 1 ? '+#418AFF' : '#263555', [0, h * 0.96, 0], row);
      row.position.y = -0.439;
      s.tl.to(row.position, { y: h * i, duration: 0.204 + i * 0.005, ease: 'power2.out' }, 0.012 * i);
    }
    const crown = new THREE.Group();
    pyr.add(crown);
    crown.position.y = H + 0.083;
    build.part(new THREE.CylinderGeometry(0.17, 0.081, 0.178, 4), '*#F5BB56', [0, -0.071, 0], crown);
    build.ring('*#E7BF66', [0, 0.062, 0], 0.224, 0.024, crown).rotation.y = -1.06;
    const cap = glowMat(s, '#82B1FF', { intensity: 1.362 });
    const stone = prop(s, new THREE.OctahedronGeometry(0.131, 0), cap.material, [0, 0.062, 0], crown);
    popIn(s, crown, 0.29, 0.139);
    s.tl.to(stone.rotation, { y: TAU, duration: 0.854, ease: 'sine.inOut' }, 0.246);
    const apex = new THREE.Vector3(base.x, base.y + H + 0.145, base.z);
    const mark = rig(s, apex);
    const seal = parts(s, mark);
    seal.print(drawAnkh, [0, 0.011, 0.164], 0.225, 0.288);
    popIn(s, mark, 0.496, 0.149);
    s.drop(mark, 0.848, 0.123);
    s.fx.sfx('mythic_rumble', { volume: 0.42, rate: 0.9 });
    s.fx.shake(0.12);
    flakes(s, [base.x, 0.4, base.z], { shape: 'square', color: ['#D8C08A', '#B89A5E', '#8C7448'], count: 34, spread: [1.0, 0.3, 0.6], cone: 0.7, speed: [0.5, 1.6], gravity: 4, size: [0.014, 0.028], life: [0.6, 1.1] });
    smoke(s, [base.x, 0.35, base.z], { color: ['#B8A27A', '#8C7A5A'], count: 10, spread: 0.9, opacity: [0.18, 0.3] });

    const x = s.fit(1.191, 0.936);
    const corners = [[-x, 0.684], [x, 0.684], [x, -0.472], [-x, -0.472]] as const;
    const tones = ['#FF673D', '#F3CC66', '#8AF189', '#BAACFF'] as const;
    corners.forEach(([a, b], i) => {
      const p = s.p(a, b, -0.024);
      const disc = rig(s, p);
      const glyph = parts(s, disc);
      const tint = tones[i]!;
      const z = 0.056;
      glyph.rod('#182543', [0, 0, -0.029], [0, 0, 0.028], 0.261);
      glyph.ring('*#DEAE57', [0, 0, 0.027], 0.249, 0.024);
      glyph.ring('+' + tint, [0, 0, 0.027], 0.214, 0.006);
      if (i === 0) { // war
        glyph.cut(tint, [0, 0.06, z], [[-0.037, -0.07], [-0.037, 0.127], [0, 0.187], [0.037, 0.127], [0.037, -0.07]], 0.017);
        glyph.box('#F1CE7A', [0, -0.058, z], [0.189, 0.031, 0.031]);
        glyph.rod('#D8A460', [0, -0.073, z], [0, -0.168, z], 0.023);
        glyph.ball(tint, [0, -0.161, z], [0.028, 0.03, 0.023]);
        disc.rotation.z = -0.581;
      } else if (i === 1) { // famine
        glyph.rod(tint, [0, -0.119, z], [0, 0.156, z], 0.013);
        glyph.box(tint, [0, -0.126, z], [0.123, 0.025, 0.023]);
        const balance = glyph.box(tint, [0, 0.069, z], [0.255, 0.022, 0.021]);
        for (const sign of [-1, 1]) {
          glyph.rod(tint, [sign * 0.113, 0, 0], [sign * 0.113, -0.104, 0], 0.007, 0.007, balance);
          glyph.ball(tint, [sign * 0.113, -0.108, 0], [0.063, 0.021, 0.035], balance);
        }
        s.tl.fromTo(balance.rotation, { z: 0.289 }, { z: -0.128, duration: 0.281, repeat: 1, yoyo: true }, 0.254);
      } else if (i === 2) { // pestilence
        glyph.ball(tint, [0, 0, z], [0.118, 0.118, 0.03]);
        for (let j = 0; j < 8; j++) {
          const u = Math.cos(j * TAU / 8), v = Math.sin(j * TAU / 8);
          glyph.rod(tint, [0.079 * u, 0.079 * v, z], [0.161 * u, 0.161 * v, z], 0.018, 0.008);
          glyph.ball(tint, [0.162 * u, 0.162 * v, z], [0.023, 0.023, 0.012]);
          if (j % 2) glyph.ball('#1C4153', [0.06 * u, 0.06 * v, 0.087], [0.023, 0.023, 0.01]);
        }
        s.tl.to(disc.rotation, { z: -1.279, duration: 0.66 }, 0.323);
      } else { // death
        glyph.ball(tint, [0, 0.017, z], [0.134, 0.127, 0.023]);
        for (const side of [-1, 1])
          glyph.ball('#1A1734', [0.058 * side, 0.008, 0.079], [0.043, 0.035, 0.013]).rotation.z = 0.429 * side;
        for (let j = -1; j <= 1; j++)
          glyph.box(tint, [0.046 * j, -0.111, z], [0.037, 0.073, 0.027]);
      }
      const t = 0.119 + 0.072 * i;
      const charge = 0.447 + 0.056 * i;
      popIn(s, disc, t, 0.152, s.fit(1.146, 0.974));
      s.tl.fromTo(disc.rotation, { y: -1.823 }, { y: 0, duration: 0.21, ease: 'back.out(1.264)' }, t);
      s.at(charge, () => {
        s.fx.bolt(p, apex, { color: tint, width: 0.021, duration: 0.213, branches: 1, jitter: 0.112, segments: 12, intensity: 2.227 });
        glint(s, p, { color: tint, size: 0.261, life: 0.14 });
      });
      s.tl.to(disc.rotation, { y: 1.601, duration: 0.193, ease: 'power2.in' }, charge + 0.161);
      s.drop(disc, charge + 0.248, 0.134);
    });
    s.at(0.46, () => s.fx.sfx('mythic_charge', { volume: 0.35, rate: 1.2 }));
    s.at(0.62, () => {
      glint(s, apex, { color: '#E3ECFF', size: 0.501, life: 0.366 });
      s.fx.shockwave(apex, { color: '#82B1FF', radius: 1.5, duration: 0.45, facing: 'camera', intensity: 2, thickness: 0.04 });
      s.fx.light(apex, { color: '#82B1FF', intensity: 14, duration: 0.5, distance: 6 });
    });
    s.tl.to(cap.intensity, { value: 3.42, duration: 0.15, yoyo: true, repeat: 1 }, 0.6);
    s.tl.to(pyr.position, { y: -H - 0.05, duration: 0.3, ease: 'power2.in' }, 0.88);
    s.drop(pyr, 1.18, 0.02);
  },

  // Aquaman — his golden trident bursts up out of the stone in a column of spray, then a school of fish circles the slab (yes, they are listening).
  aquaman: {
    offset: 0.08,
    main: (s) => {
      const fp = floorPt(s, s.fit(0.95, 0.789), 0.18);
      const g = rig(s, fp);
      const tri = s.fx.add(new THREE.Group(), g);
      // The tines travel folded and lock just before the glint.
      const maul = parts(s, tri);
      const gild = '*#F2AB30', sea = '*#13896D';
      maul.rod(gild, [0, -0.07, 0], [0, 1.461, 0], 0.029, 0.036);
      maul.rod(sea, [0, 0.51, 0], [0, 0.873, 0], 0.041);
      for (let i = 0; i < 9; i++) {
        const y = 0.51 + i * 0.046;
        maul.ring(gild, [0, y, 0], 0.041, 0.009).rotation.x = 1.164;
      }
      maul.ball(gild, [0, 1.268, 0], [0.092, 0.159, 0.068]);
      maul.part(new THREE.OctahedronGeometry(0.061), sea, [0, 1.265, 0.063]).scale.y = 1.713;
      for (const d of [-1, 0, 1]) {
        const fin = new THREE.Group();
        tri.add(fin);
        fin.position.y = 1.216;
        const x = d * 0.223, y = d ? 0.381 : 0.516;
        if (d) {
          const wing = new THREE.Group();
          wing.scale.x = d;
          fin.add(wing);
          maul.cut(gild, [0.14, 0.123, 0], [[0.008, -0.05], [0.143, 0.01], [0.233, 0.119], [0.271, 0.264], [0.214, 0.296], [0.178, 0.142], [0.098, 0.08], [0.026, 0.082]], 0.063, wing);
          maul.rod(sea, [0.063, 0.027, 0.035], [0.189, 0.112, 0.035], 0.017, 0.005, wing);
          maul.rod(gild, [0.143, 0.069, -0.01], [0.336, 0.141, -0.02], 0.033, 0.002, wing);
          fin.rotation.z = d * 0.348;
          s.tl.to(fin.rotation, { z: 0, ease: 'back.out(2)', duration: 0.125 }, 0.094);
        } else {
          maul.rod(gild, [0, 0.22, 0], [0, 0.51, 0], 0.04, 0.022, fin);
        }
        const spear = maul.cut('*#FFCE59', [x, y, 0], [[0, 0.199], [0.073, -0.069], [0.029, -0.048], [0.025, -0.164], [-0.025, -0.164], [-0.029, -0.048], [-0.073, -0.069]], 0.039, fin);
        spear.rotation.z = 0.082 * d;
        maul.rod('*#B76B16', [0, -0.063, 0.023], [0, 0.15, 0.023], 0.023, 0.001, spear);
      }
      g.scale.x = s.fit(1, 0.847);
      tri.rotation.y = -1.074;
      s.tl.to(tri.rotation, { y: 0.29, duration: 0.311, ease: 'power2.out' }, 0);
      s.tl.to(tri.rotation, { y: -0.389, duration: 0.481, ease: 'sine.inOut' }, 0.361);
      tri.rotation.z = -0.08;
      tri.position.y = -1.997;
      s.tl.to(tri.position, { y: 0, duration: 0.2, ease: 'back.out(1.6)' }, 0);
      burst(s, { count: 40, at: fp, spread: 0.08, velocity: { dir: [0, 1, 0], cone: 0.4, speed: [2, 5] }, life: [0.4, 0.8], size: [0.014, 0.03], color: ['#B3E5FC', '#FFFFFF', '#4FC3F7'], gravity: 9, drag: 0.6, shape: 'dot', intensity: [1.4, 2.2] });
      s.fx.shockwave(fp, { color: '#4FC3F7', radius: 0.75, duration: 0.4, facing: 'y', intensity: 1.8, thickness: 0.09 });
      smoke(s, fp, { color: ['#E0F7FA', '#B3E5FC'], count: 6, spread: 0.12, opacity: [0.2, 0.32] });
      s.fx.light(fp, { color: '#4FC3F7', intensity: 8, duration: 0.5 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.6 });
      const tip = new THREE.Vector3();
      s.at(0.22, () => {
        tri.updateWorldMatrix(true, false);
        tri.localToWorld(tip.set(0, 1.917, 0));
        glint(s, tip, { color: '#FFF3C0', size: 0.36 });
      });

      // Yellowtail fusiliers. The leader breaches over the top edge,
      // banks on the way down and the shoal dives back across the foot.
      const current = rig(s);
      const shoal = parts(s, current);
      const school = Array.from({ length: 7 }, (_, i) => {
        const fish = new THREE.Group();
        current.add(fish);
        const body = i % 2 ? '#2486A2' : '#358DC1';
        const flank = i % 2 ? '*#97F7D6' : '*#ADDAE2';
        shoal.ball(body, [0.009, 0.008, 0], [0.136, 0.062, 0.046], fish);
        shoal.ball(flank, [0.013, -0.008, 0.003], [0.131, 0.05, 0.047], fish);
        shoal.ball('#143550', [0.093, 0.014, 0.038], [0.018, 0.019, 0.007], fish);
        shoal.ball('#DDF8FC', [0.099, 0.021, 0.045], [0.008, 0.008, 0.004], fish);
        shoal.cut('#2088AA', [-0.044, 0.064, 0], [[-0.09, 0], [-0.021, 0.031], [0.056, 0.05], [0.078, 0.021]], 0.008, fish);
        shoal.ball('*#F3CC4F', [-0.08, 0.023, 0.021], [0.075, 0.017, 0.021], fish).rotation.z = 0.247;
        const tail = new THREE.Group();
        tail.position.x = -0.103;
        fish.add(tail);
        shoal.cut('#FFC237', [-0.069, 0.003, 0], [[0.02, 0.022], [-0.04, 0.024], [-0.134, 0.079], [-0.088, 0], [-0.134, -0.081], [-0.031, -0.02], [0.019, -0.024]], 0.016, tail);
        const fin = shoal.ball('#35738F', [-0.01, -0.015, 0.053], [0.051, 0.013, 0.007], fish);
        popIn(s, fish, 0.112 + i * 0.033, 0.108, i ? 0.937 + (i % 3) * 0.193 : 1.517, 'power2.out');
        s.tl.to(fish.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.126, ease: 'sine.in' }, 0.759 + i * 0.023);
        return { fish, tail, fin };
      });
      const st = { u: 0 };
      const rx = s.fit(1.33, 1.052);
      const place = () => {
        for (let i = 0; i < school.length; i++) {
          const { fish, tail, fin } = school[i]!;
          const beat = st.u * 42 - i * 1.32;
          const a = 0.086 + st.u * 6.05 - i * 0.276;
          const spread = ((i + 1) % 3 - 1) * 0.122;
          const x = rx + spread, y = 0.968 - spread;
          fish.position.set(Math.cos(a) * x, 0.112 + Math.sin(a) * y, -0.186 - Math.sin(a) * 0.599 + spread);
          fish.rotation.set(0.283 * Math.cos(a * 2.4), Math.cos(a) * 0.252 + 0.136 * Math.sin(beat), Math.atan2(Math.cos(a) * y, -Math.sin(a) * x), 'ZYX');
          tail.rotation.y = 0.918 * Math.sin(beat - 0.779);
          fin.rotation.z = 0.321 + 0.4 * Math.sin(beat + 1.21);
        }
      };
      place();
      s.tl.to(st, { u: 1, duration: 0.895, ease: 'sine.inOut', onUpdate: place }, 0.107);
      s.drop(current, 0.986, 0.057);
      s.at(0.22, () => s.fx.sfx('card_whoosh', { volume: 0.25, rate: 0.9 }));
      s.tl.to(tri.position, { y: -2.02, duration: 0.224, ease: 'power2.in' }, 0.791);
      s.drop(g, 1.06, 0.02);
    },
  },

  // Ra's al Ghul — the Lazarus Pit wells up green on the pedestal, bubbling and steaming, and his scimitar is drawn in a golden arc.
  'ras-al-ghul': (s) => {
    const pool = floorPt(s, 0, 0.08, 0.014);
    emblem(s, drawLazarus, { t: 0, where: 'floor', at: pool, w: 2.1, blend: 'alpha', hold: 0.6, pop: 0.26, ease: 'power2.out', drift: 1.12 });
    s.fx.light(floorPt(s, 0, 0.2, 0.3), { color: '#3CFF6A', intensity: 4, duration: 0.8, attack: 0.15 });
    const fizz = floorPt(s, 0, 0.08, 0.06);
    s.fx.sfx('mythic_portal', { volume: 0.3, rate: 1.35 });
    for (let i = 0; i < 4; i++) {
      s.at(0.05 + i * 0.12, () =>
        burst(s, { count: 10, at: fizz, spread: [0.75, 0.02, 0.5], velocity: { dir: [0, 1, 0], cone: 0.25, speed: [0.3, 1.0] }, life: [0.4, 0.8], size: [0.04, 0.08], color: ['#76FF03', '#B9F6CA', '#2E7D32'], gravity: -0.4, drag: 0.8, shape: 'ring', intensity: [1.6, 2.6] }),
      );
    }
    s.at(0.1, () => smoke(s, floorPt(s, 0, 0.1, 0.1), { color: ['#5A8A5A', '#3A5A3A'], count: 8, spread: 0.6, opacity: [0.26, 0.38] }));

    const bubbles = s.fx.add(new THREE.Group());
    const mist = parts(s, bubbles);
    for (let i = 0; i < 13; i++) {
      const a = i * 2.39;
      const at = floorPt(s, Math.cos(a) * 0.935, Math.sin(a) * 0.7, 0.042);
      const shell = mist.ball(i % 2 ? '#5EBB63' : '#9AD33B', [at.x, at.y, at.z], [0.01, 0.01, 0.01]);
      mist.ball('#D6F9AB', [0.418, 0.47, 0.702], [0.218, 0.174, 0.187], shell);
      const start = 0.073 + 0.04 * i;
      const r = 0.105 - (i % 3) * 0.023;
      s.tl.to(shell.scale, { x: r, z: r, y: r, duration: 0.241, ease: 'sine.out' }, start);
      s.tl.to(shell.position, { y: at.y + r * 2.17, duration: 0.316, ease: 'power2.in' }, start);
      s.tl.to(shell.scale, { y: 0.001, x: 0.001, z: 0.001, duration: 0.059 }, start + 0.277);
    }
    s.drop(bubbles, 0.93, 0.11);

    // The Demon's Head surfaces dead. The eyes catch on the heartbeat,
    // the jaw sets and the apparition is drawn back through the water.
    const spirit = rig(s, floorPt(s, 0.823, 0.269, 0.016));
    const reliquary = parts(s, spirit);
    const visage = new THREE.Group();
    spirit.add(visage);
    const bone = '*#8FB77F', shade = '#0D2726', jade = '*#2E6958', bronze = '*#D7A14A';
    const jaw = new THREE.Group();
    visage.add(jaw);
    jaw.position.set(0, -0.07, 0.016);
    reliquary.ball(bone, [0, 0.104, -0.026], [0.222, 0.247, 0.19], visage);
    reliquary.ball(bone, [0, -0.053, 0.074], [0.142, 0.13, 0.102], visage);
    reliquary.ball(shade, [0, -0.066, 0.162], [0.036, 0.047, 0.026], visage);
    reliquary.ball(jade, [0, -0.174, 0.102], [0.108, 0.052, 0.06], jaw);
    reliquary.ball(shade, [0, -0.109, 0.069], [0.096, 0.082, 0.047], jaw);
    for (let j = -2; j <= 2; j++) {
      reliquary.box('#E0DAAB', [j * 0.032, -0.168, 0.139 - j * j * 0.006], [0.028, 0.049, 0.038], visage);
      reliquary.box('#AAC288', [j * 0.032, -0.137, 0.124 - j * j * 0.006], [0.029, 0.048, 0.035], jaw);
    }
    const seal = reliquary.part(new THREE.OctahedronGeometry(0.054), bronze, [0, 0.232, 0.142], visage);
    seal.scale.set(0.763, 1.261, 0.643);
    for (const d of [-1, 1]) {
      const side = new THREE.Group();
      side.scale.x = d;
      visage.add(side);
      reliquary.ball(shade, [0.097, 0.052, 0.144], [0.085, 0.057, 0.033], side).rotation.z = 0.341;
      reliquary.ball(bone, [0.152, -0.016, 0.097], [0.073, 0.046, 0.053], side).rotation.z = 0.27;
      reliquary.rod(bronze, [0.007, 0.089, 0.168], [0.216, 0.179, 0.055], 0.022, 0.039, side);
      reliquary.rod(jade, [0.182, 0.139, -0.018], [0.272, 0.268, -0.035], 0.079, 0.042, side);
      reliquary.rod(bronze, [0.27, 0.256, -0.031], [0.284, 0.461, 0.004], 0.049, 0.001, side);
      reliquary.rod(bone, [0.144 * d, 0, 0], [0.088 * d, -0.175, 0.075], 0.029, 0.04, jaw);
      const eye = new THREE.Group();
      side.add(eye);
      eye.position.set(0.096, 0.05, 0.177);
      eye.rotation.z = 0.372;
      reliquary.ball('+#8EFA68', [0, 0, 0], [0.049, 0.019, 0.012], eye);
      popIn(s, eye, 0.512, 0.069);
      const ember = reliquary.ring('+#7FFB68', [0, 0, 0], 0.229 + 0.044 * d, 0.005);
      ember.rotation.x = 1.331;
      ember.scale.setScalar(0.001);
      s.tl.to(ember.scale, { x: 1.61, z: 1.61, y: 1.61, duration: 0.357, ease: 'power2.out' }, d < 0 ? 0.058 : 0.532);
    }
    popIn(s, spirit, 0.05, 0.217, s.fit(1.235, 1.039), 'power2.out');
    visage.rotation.set(-0.927, 0.919, 0.192);
    jaw.rotation.x = 0.681;
    s.tl.to(visage.position, { y: 0.839, z: 0.105, duration: 0.457, ease: 'power2.out' }, 0.051);
    s.tl.to(visage.rotation, { x: -0.203, y: 0.16, z: -0.091, duration: 0.383, ease: 'sine.inOut' }, 0.069);
    s.tl.to(jaw.rotation, { x: 0.001, duration: 0.086, ease: 'power2.in' }, 0.449);
    s.tl.to(visage.rotation, { x: 0.124, y: -0.501, z: 0, duration: 0.122, ease: 'back.out(1.32)' }, 0.515);
    s.at(0.532, () => {
      const brow = seal.getWorldPosition(new THREE.Vector3());
      glint(s, brow, { color: '#E1FC9D', size: 0.306 });
      s.fx.light(brow, { color: '#5BE56F', intensity: 1.4, duration: 0.256 });
    });
    s.tl.to(visage.position, { y: 0, z: -0.11, duration: 0.228, ease: 'power2.in' }, 0.707);
    s.tl.to(visage.scale, { x: 0.13, y: 0.963, z: 0.15, duration: 0.214, ease: 'power2.in' }, 0.723);
    s.drop(spirit, 0.844, 0.138);
    const g = rig(s, s.p(-0.869, -0.308, 0.15));
    const arm = s.fx.add(new THREE.Group(), g);
    prop(s, anchored(SCIMITAR, 0.014, 0.003), solidMat(s, '#D8DDE4', { metal: 0.95, rough: 0.18, emissive: '#D8FADA', emissiveIntensity: 0.51 }), undefined, arm);
    prop(s, new THREE.BoxGeometry(0.025, 0.13, 0.035), solidMat(s, '#FBC02D', { metal: 0.95, rough: 0.25, emissive: '#5A4200', emissiveIntensity: 0.5 }), [0, 0, 0], arm);
    prop(s, new THREE.BoxGeometry(0.15, 0.03, 0.03), solidMat(s, '#2E7D32', { metal: 0.3, rough: 0.6 }), [-0.08, 0, 0], arm);
    const pommel = parts(s, arm);
    pommel.cut('*#688F77', [0.372, 0.071, 0.013], [[0.027, 0.02], [0.247, 0.04], [0.496, 0.084], [0.637, 0.146], [0.717, 0.207], [0.523, 0.032], [0.261, -0.014], [0.034, -0.02]], 0.007);
    for (let i = 0; i < 6; i++) pommel.ring('*#A78443', [-0.025 * (i + 1), 0, 0], 0.024, 0.0047).rotation.y = 1.352;
    pommel.ring('*#F0BF3D', [0, 0, 0], 0.082, 0.013).scale.x = 0.5;
    pommel.ball('#2F5853', [0, 0, 0.027], [0.026, 0.034, 0.028]);
    pommel.ball('*#D6A532', [-0.176, -0.012, 0], [0.041, 0.035, 0.026]);
    arm.scale.setScalar(s.fit(1.32, 1.091));
    arm.rotation.set(0, s.fit(0, 0.573), 1.25);
    popIn(s, g, 0.24, 0.12);
    s.tl.to(arm.rotation, { z: 2.608, duration: 0.17, ease: 'power3.out' }, 0.3);
    s.at(0.3, () => {
      s.fx.slash(s.p(-1.14, -0.05, 0.16), { color: '#FBC02D', angle: 0.83, length: 1.25, width: 0.06, curve: 0.45, duration: 0.26, facing: 'camera', intensity: 3.2 });
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.1 });
    });
    s.tl.to(arm.rotation, { z: 1.664, duration: 0.357, ease: 'sine.inOut' }, 0.53);
    s.at(0.5, () => glint(s, arm.localToWorld(new THREE.Vector3(0.76, 0.26, 0.014)), { color: '#FFF3C0', size: 0.3 }));
    s.drop(g, 0.92, 0.2);
  },

  // Rorschach — his mask: a symmetric ink blot spread behind the slab that keeps shifting shape, three times in half a second.
  rorschach: (s) => {
    type Blob = readonly [number, number, number, number, number];
    const sets: Blob[][] = [];
    for (let k = 0; k < 3; k++) {
      const b: Blob[] = [];
      for (let i = 0; i < 10; i++) b.push([0.27 + s.rng() * 0.17, 0.14 + s.rng() * 0.72, 0.04 + s.rng() * 0.09, 0.03 + s.rng() * 0.1, s.rng() * 3]);
      for (let i = 0; i < 2; i++) b.push([0.03 + s.rng() * 0.1, 0.07 + s.rng() * 0.07, 0.05 + s.rng() * 0.06, 0.025 + s.rng() * 0.035, s.rng() * 3]);
      sets.push(b);
    }
    const blot =
      (k: number): Draw =>
      (c, w, h) => {
        c.fillStyle = '#E8E1D0';
        c.beginPath();
        c.ellipse(w / 2, h / 2, w * 0.48, h * 0.48, 0, 0, TAU);
        c.fill();
        c.save();
        c.beginPath();
        c.ellipse(w / 2, h / 2, w * 0.46, h * 0.46, 0, 0, TAU);
        c.clip();
        c.fillStyle = '#0E0E0E';
        for (const [x, y, rx, ry, rot] of sets[k]!) {
          for (const sg of [-1, 1]) {
            c.beginPath();
            c.ellipse(w / 2 + sg * x * w, y * h, rx * w, ry * h, sg * rot, 0, TAU);
            c.fill();
          }
        }
        c.restore();
      };
    const m = sprite(s, { draw: blot(0), w: 2.0, aspect: 1.15, px: 256, at: s.p(0, 0.02, -0.32), blend: 'alpha', opacity: 0, renderOrder: 16 });
    const tex = m.mat.map as THREE.CanvasTexture;
    s.tl.to(m.mat, { opacity: 1, duration: 0.1 }, 0);
    s.tl.fromTo(m.obj.scale, { x: 0.85, y: 0.85, z: 0.85 }, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power2.out', immediateRender: false }, 0);
    [1, 2, 0].forEach((k, i) => s.at(0.17 + i * 0.15, () => redraw(tex, blot(k))));
    s.at(0.17, () => s.fx.sfx('card_place', { volume: 0.25, rate: 2.1 }));
    s.tl.to(m.mat, { opacity: 0, duration: 0.18 }, 0.7);
    s.drop(m.obj, 0.9, 0.02);
  },

  // Spawn — two spiked chains lash out from behind him and snap taut toward the corners, then his living red cape billows open behind the slab in a spray of green necroplasm.
  spawn: (s) => {
    // Two hooked chains fire, two lower ones curl round to guard him.
    // The points turn with the last link all the way through the recoil.
    const C = s.fit(1.502, 0.966);
    for (const d of [-1, 1]) for (let j = 0; j < 2; j++) {
      const curve = new THREE.CatmullRomCurve3(j === 0 ? [
        s.p(0.116 * d, 0.34, -0.472), s.p(d * 0.67, 0.468, -0.293), s.p(d * C * 0.807, 0.288, 0.094),
        s.p(C * d * 1.029, 0.634, 0.184), s.p(C * d * 0.826, 1.187, -0.151),
      ] : [
        s.p(0.29 * d, -0.067, -0.316), s.p(C * 0.787 * d, -0.243, -0.061), s.p(C * d, -0.639, 0.142),
        s.p(C * 0.719 * d, -0.946, 0.195), s.p(0.224 * d, -0.922, 0.272),
      ]);
      const pitch = s.fit(0.114, 0.092);
      const chain = chainAlong(s, curve, Math.ceil(curve.getLength() / pitch) + 1, pitch, '*#9EADAE', '*#CEDAD2');
      const p = parts(s, chain.carrier);
      chain.links.forEach((link, i) => {
        if (i % 3 === 1) p.rod('*#B8C2BD', [0, 0.039, 0], [0, 0.126, 0], 0.028, 0.001, link);
      });
      const tip = new THREE.Group();
      chain.carrier.add(tip);
      p.rod('*#C6C9D0', [0, -0.022, 0], [0, 0.189, 0], 0.072, 0.003, tip);
      for (const dir of [-1, 1]) p.rod('*#9CABBA', [0, 0.072, 0], [dir * 0.096, -0.079, 0], 0.044, 0.002, tip);
      p.ring('+#67FF70', [0, 0.021, 0], 0.069, 0.01, tip).rotation.x = Math.PI / 2;
      const t = 0.022 + 0.034 * d + 0.166 * j + 0.019;
      const step = { u: 0 };
      const tangent = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
      const update = () => {
        chain.update(step.u);
        tip.position.copy(chain.head);
        tip.quaternion.setFromUnitVectors(up, curve.getTangentAt(step.u, tangent));
      };
      update();
      popIn(s, tip, t, 0.083);
      s.tl.to(step, { u: 1, duration: 0.259, ease: 'power1.inOut', onUpdate: update }, t);
      s.tl.to(step, { u: 0.91, duration: 0.083, yoyo: true, repeat: 1, ease: 'sine.inOut', onUpdate: update }, t + 0.26);
      s.tl.to(step, { u: 0.013, duration: 0.227, ease: 'power2.in', onUpdate: update }, 0.793 + 0.031 * d + 0.024 * j);
      s.at(t + 0.258, () => {
        const at = tip.localToWorld(new THREE.Vector3(0, 0.183, 0));
        sparks(s, at, { color: ['#B6FF9E', '#3CFF6C'], count: 14, speed: [1, 3] });
        glint(s, at, { color: '#4AE34A', size: 0.334 });
      });
      s.drop(chain.carrier, 0.927, 0.155);
    }
    const collar = rig(s, s.p(0, 1.179, -0.379));
    const kit = parts(s, collar);
    kit.ball('*#D6C9B3', [0, 0, 0], [0.219, 0.199, 0.152]);
    kit.cut('*#C7B79E', [0, -0.128, 0.08], [[-0.177, 0.097], [0.177, 0.097], [0.095, -0.103], [-0.095, -0.103]], 0.11);
    kit.cut('#1F1E17', [0, -0.099, 0.148], [[0, 0.036], [-0.038, -0.024], [0.038, -0.024]], 0.021);
    for (let i = -2; i < 3; i++) kit.box('*#614F4C', [i * 0.039, -0.196, 0.139], [0.009, 0.069, 0.013]);
    for (const d of [-1, 1]) {
      kit.rod('*#DFD1B4', [0.015 * d, 0.058, 0.146], [0.164 * d, 0.126, 0.071], 0.018, 0.037);
      kit.rod('*#C6B994', [0.179 * d, -0.047, 0.058], [0.112 * d, -0.127, 0.073], 0.045, 0.035);
      const cheek = kit.ball('#1E1920', [0.087 * d, 0.006, 0.127], [0.073, 0.064, 0.041]);
      cheek.rotation.z = d * 0.276;
      const eye = kit.ball('+#48FC83', [0.087 * d, 0.006, 0.167], [0.049, 0.017, 0.014]);
      eye.rotation.z = d * 0.388;
      const wing = new THREE.Group();
      collar.add(wing);
      wing.scale.x = d;
      kit.cut('#8F0828', [0.486, -0.069, -0.173], [[0, -0.316], [0.074, -0.015], [0.567, 0.132],
        [0.857, 0.457], [0.656, 0.012], [0.767, 0.014], [0.492, -0.313]], 0.087, wing);
      s.tl.fromTo(wing.rotation, { z: -1.166 }, { z: 0.018, duration: 0.322, ease: 'back.out(1.513)' }, 0.358);
      s.at(0.582, () => embers(s, eye.getWorldPosition(new THREE.Vector3()), { color: ['#4AE34A', '#C4FFCF'], count: 11, spread: 0.086 }));
    }
    popIn(s, collar, 0.274, 0.202);
    s.drop(collar, 0.917, 0.166);
    s.at(0.16, () => s.fx.sfx('ui_reroll', { volume: 0.4, rate: 0.75 }));
    const cape = s.fx.add(drape(s.ctx, s.tl, 26, 116, s.fit(3.2, 2.121), 2.15, drawCape, -0.47, 0.69));
    cape.position.copy(s.p(0, 1.03, -0.65));
    cape.quaternion.copy(s.fx.camera.quaternion);
    cape.scale.set(0.001, 0.68, 1);
    s.tl.to(cape.scale, { x: 1, y: 1, duration: 0.38, ease: 'back.out(1.6)' }, 0.26);
    s.tl.to(cape.scale, { y: 1.04, duration: 0.16, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.64);
    s.at(0.28, () => {
      embers(s, s.p(-1.0, -0.4, -0.3), { color: ['#4AE34A', '#B6FF9E'], count: 12, spread: 0.3 });
      embers(s, s.p(1.0, -0.4, -0.3), { color: ['#4AE34A', '#B6FF9E'], count: 12, spread: 0.3 });
      s.fx.sfx('mythic_wings', { volume: 0.38, rate: 0.65 });
      s.fx.light(s.p(0, 0, -0.6), { color: '#4AE34A', intensity: 6, duration: 0.6 });
    });
    s.tl.to(cape.scale, { x: 0.01, y: 0.34, duration: 0.2, ease: 'power2.in' }, 0.96);
    s.tl.set(cape, { visible: false }, 1.16);
  },

  // Venom — symbiote goo splatters off the slab's edges, then a huge fanged grin opens above it, tongue lolling, and CHOMPS shut. «NOI SIAMO VENOM.»
  venom: (s) => {
    const spots: [number, number][] = [[-0.52, 0.5], [0.52, 0.22], [-0.5, -0.75], [0.52, -0.75]];
    for (const [x, y] of spots) {
      const dir = s.right.clone().multiplyScalar(Math.sign(x)).addScaledVector(s.up, 0.25);
      burst(s, { count: 10, at: s.p(x, y, 0.02), spread: 0.04, velocity: { dir, cone: 0.7, speed: [0.8, 2.4] }, life: [0.5, 0.9], size: [0.08, 0.14], endScale: 0.8, color: ['#06060A', '#22222E', '#4A4A5E', '#D8D8E8'], gravity: 4, drag: 1.5, shape: 'dot', blend: 'alpha', intensity: [0.9, 1] });
    }
    s.fx.sfx('vfx_shadow', { volume: 0.3, rate: 0.75 });
    // The upper fangs are fixed to the lip. The lower jaw closes on its
    // own hinge, a few frames after the tongue has whipped back inside.
    const grin = rig(s, s.p(0, 1.117, -0.37));
    const maw = parts(s, grin);
    const jaw = new THREE.Group();
    jaw.position.set(0, 0.196, 0);
    grin.add(jaw);
    const top: THREE.Vector3[] = [], base: THREE.Vector3[] = [];
    const aperture: [number, number][] = [];
    const gum = '*#36122D';
    for (let i = 0; i <= 20; i++) {
      const t = i * 0.1 - 1, k = 1 - t * t, x = 0.853 * t;
      top.push(new THREE.Vector3(x, 0.196 - 0.071 * k, 0.101 * k));
      base.push(new THREE.Vector3(x, -0.487 * k, 0.091 * k));
      aperture.push([x, -0.073 * k]);
      if (i === 0 || i === 20) continue;
      const fang = 0.073 + 0.172 * k * (i % 3 ? 0.65 : 1);
      const py = 0.188 - 0.071 * k;
      maw.rod('#F1F4EE', [x, py, 0.113 * k], [x - 0.035 * t, py - fang, 0.153 * k], 0.041, 0.003);
      maw.rod('#DFE4F0', [x + 0.031, -0.485 * k, 0.084 * k], [x + 0.023, -0.485 * k + fang * 0.81, 0.143 * k], 0.036, 0.002, jaw);
    }
    for (let i = 19; i > 0; i--) aperture.push([base[i].x, base[i].y]);
    const cavity = maw.part(anchored(aperture, 0.056, 0.003), '#080815', [0, 0.196, -0.038]);
    for (const [curve, parent] of [[top, grin], [base, jaw]] as const) {
      const arc = new THREE.CatmullRomCurve3(curve);
      maw.part(new THREE.TubeGeometry(arc, 40, 0.065, 8), '#111124', [0, 0, -0.027], parent);
      maw.part(new THREE.TubeGeometry(arc, 40, 0.029, 6), gum, [0, 0, 0.022], parent);
    }
    const curl = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, -0.063, 0.04), new THREE.Vector3(0.085, -0.143, 0.263),
      new THREE.Vector3(0.284, -0.31, 0.304), new THREE.Vector3(0.735, -0.42, 0.254),
      new THREE.Vector3(0.944, -0.705, 0.272), new THREE.Vector3(0.802, -0.965, 0.386),
      new THREE.Vector3(0.956, -1.05, 0.501),
    ]);
    const tongue = maw.part(taperedTube(curl, 44, 0.127, 10, 0.047), '#C42443', [0, 0, 0]);
    maw.part(taperedTube(curl, 44, 0.019, 6, 0.076), '#F07686', [0, 0.047, 0.057], tongue);
    popIn(s, grin, 0.05, 0.19);
    popIn(s, tongue, 0.138, 0.173, 1, 'power2.out');
    s.tl.fromTo(tongue.rotation, { z: 0.227 }, { z: -0.071, duration: 0.119, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.186);
    s.tl.to(tongue.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.11, ease: 'power2.in' }, 0.388);
    s.tl.fromTo(jaw.rotation, { x: 1.21 }, { x: -0.11, duration: 0.175, ease: 'power2.out' }, 0.052);
    s.tl.fromTo(cavity.scale, { y: 0.402 }, { y: 1, duration: 0.175 }, 0.052);
    s.tl.to(jaw.rotation, { x: 1.167, duration: 0.067, ease: 'power3.in' }, 0.483);
    s.tl.to(cavity.scale, { y: 0.419, duration: 0.067, ease: 'power3.in' }, 0.483);
    s.at(0.55, () => {
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.5 });
      s.fx.shake(0.08);
      burst(s, { count: 8, at: s.p(0, 1.05, -0.05), spread: 0.3, velocity: { cone: Math.PI, speed: [0.5, 1.5] }, life: [0.3, 0.6], size: [0.03, 0.06], color: ['#06060A', '#E8E8F0'], gravity: 3, shape: 'dot', blend: 'alpha', intensity: 1 });
    });
    s.tl.to(grin.scale, { x: 0.591, y: 0.352, z: 0.63, duration: 0.171, ease: 'power2.in' }, 0.638);
    s.drop(grin, 0.63, 0.19);
    word(s, 'NOI SIAMO VENOM', { t: 0.56, where: 'below', fill: '#E8E8F0', stroke: '#06060A', w: 1.35, aspect: 0.16, hold: 0.45 });
  },
};

export default SET;
