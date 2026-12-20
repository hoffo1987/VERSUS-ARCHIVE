import * as THREE from 'three/webgpu';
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
  [-0.13, 0.95], [0.09, 0.95], [0.09, 0.3], [0.2, 0.17], [0.36, 0.06], [0.44, 0.0], [0.42, -0.03], [0.16, -0.03],
  [0.05, 0.06], [-0.07, 0.12], [-0.095, -0.03], [-0.115, -0.03], [-0.135, 0.22],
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
const CROW: readonly Pt[] = [
  [0.04, 0.66], [0.22, 0.58], [0.44, 0.68], [0.62, 0.62], [0.72, 0.52], [0.9, 0.5], [0.75, 0.44], [0.68, 0.38],
  [0.58, 0.42], [0.5, 0.06], [0.4, 0.12], [0.36, 0.46], [0.22, 0.52], [0.04, 0.56],
];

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

const drawCrow: Draw = (c, w, h) => {
  glow(c, '#FF2A3A', w * 0.05, () => poly(
    c,
    CROW.map(([x, y]) => [x * w, y * h] as const),
    { fill: '#0B0B12' },
  ));
  c.fillStyle = '#FF2A3A';
  c.beginPath();
  c.arc(w * 0.74, h * 0.47, w * 0.018, 0, TAU);
  c.fill();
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

const drawFish: Draw = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1F6E2A');
  g.addColorStop(1, '#A5D6A7');
  c.fillStyle = g;
  c.beginPath();
  c.ellipse(w * 0.56, h * 0.5, w * 0.34, h * 0.3, 0, 0, TAU);
  c.fill();
  c.beginPath();
  c.moveTo(w * 0.26, h * 0.5);
  c.lineTo(w * 0.04, h * 0.14);
  c.lineTo(w * 0.1, h * 0.5);
  c.lineTo(w * 0.04, h * 0.86);
  c.closePath();
  c.fill();
  c.fillStyle = '#FF8F00';
  c.fillRect(w * 0.44, h * 0.24, w * 0.05, h * 0.52);
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.arc(w * 0.78, h * 0.42, h * 0.07, 0, TAU);
  c.fill();
  c.fillStyle = '#0A0A0A';
  c.beginPath();
  c.arc(w * 0.79, h * 0.42, h * 0.035, 0, TAU);
  c.fill();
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
  c.moveTo(w * 0.38, 0);
  c.lineTo(w * 0.62, 0);
  c.quadraticCurveTo(w * 0.9, h * 0.3, w * 0.99, h * 0.72);
  const teeth = 9;
  for (let i = 0; i <= teeth; i++) {
    const u = 1 - i / teeth;
    c.lineTo(w * (0.01 + 0.98 * u), h * (i % 2 ? 0.98 : 0.8 + 0.08 * Math.sin(i * 1.7)));
  }
  c.quadraticCurveTo(w * 0.1, h * 0.3, w * 0.38, 0);
  c.closePath();
  c.fill();
  c.strokeStyle = 'rgba(30,0,6,0.5)';
  c.lineWidth = w * 0.012;
  for (const x of [0.3, 0.45, 0.58, 0.72]) {
    c.beginPath();
    c.moveTo(w * 0.5, h * 0.05);
    c.quadraticCurveTo(w * x, h * 0.4, w * (x * 1.3 - 0.15), h * 0.85);
    c.stroke();
  }
};

const drawGrin: Draw = (c, w, h) => {
  const P0: [number, number] = [w * 0.03, h * 0.22];
  const P2: [number, number] = [w * 0.97, h * 0.22];
  const T1: [number, number] = [w * 0.5, h * 0.42];
  const B1: [number, number] = [w * 0.5, h * 1.18];
  const q = (p1: [number, number], t: number): [number, number] => [
    (1 - t) * (1 - t) * P0[0] + 2 * (1 - t) * t * p1[0] + t * t * P2[0],
    (1 - t) * (1 - t) * P0[1] + 2 * (1 - t) * t * p1[1] + t * t * P2[1],
  ];
  c.fillStyle = '#06060A';
  c.beginPath();
  c.moveTo(P0[0], P0[1]);
  c.quadraticCurveTo(T1[0], T1[1], P2[0], P2[1]);
  c.quadraticCurveTo(B1[0], B1[1], P0[0], P0[1]);
  c.fill();
  c.strokeStyle = '#E8E8F0';
  c.lineWidth = w * 0.006;
  c.stroke();
  // the tongue lolls out over the lower jaw
  c.fillStyle = '#B0103A';
  c.beginPath();
  c.moveTo(w * 0.42, h * 0.62);
  c.quadraticCurveTo(w * 0.4, h * 0.98, w * 0.5, h * 0.98);
  c.quadraticCurveTo(w * 0.62, h * 0.96, w * 0.58, h * 0.62);
  c.fill();
  c.fillStyle = '#F4F4F8';
  const N = 15;
  for (let i = 1; i < N; i++) {
    const t = i / N;
    const [ux, uy] = q(T1, t);
    const len = h * (0.1 + 0.12 * Math.sin(t * Math.PI));
    c.beginPath();
    c.moveTo(ux - w * 0.022, uy - 2);
    c.lineTo(ux + w * 0.022, uy - 2);
    c.lineTo(ux, uy + len);
    c.closePath();
    c.fill();
    const [lx, ly] = q(B1, t);
    const len2 = h * (0.08 + 0.1 * Math.sin(t * Math.PI));
    c.beginPath();
    c.moveTo(lx - w * 0.02, ly + 2);
    c.lineTo(lx + w * 0.02, ly + 2);
    c.lineTo(lx + w * 0.004, ly - len2);
    c.closePath();
    c.fill();
  }
};

/* ── the set ─────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // All For One — six stolen Quirks blink into a ring, crimson grab-lines snap onto each and reel them into a black hole behind him.
  'all-for-one': (s) => {
    const cols = ['#FF5A3C', '#46C8FF', '#9DFF5A', '#FFD34A', '#C77DFF', '#FF7FC8'];
    const core = s.p(0, 0.1, -0.42);
    const hand = s.p(0, 0.05, -0.12);
    cols.forEach((col, i) => {
      const a = 0.35 + (i / cols.length) * TAU;
      const at = s.p(Math.cos(a) * 1.0, Math.sin(a) * 1.22, 0.05);
      const orb = prop(s, new THREE.IcosahedronGeometry(0.075, 2), glowMat(s, col, { intensity: 2.8, fresnel: true }).material, at);
      popIn(s, orb, i * 0.025, 0.16);
      s.at(i * 0.025, () => motes(s, at, { color: [col, '#FFFFFF'], count: 6, spread: 0.08 }));
      s.at(0.2 + i * 0.02, () => s.fx.bolt(hand, at, { color: '#B3203A', width: 0.02, jitter: 0.07, segments: 10, branches: 0, duration: 0.18, intensity: 2.6 }));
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
    s.at(0.3, () => {
      s.fx.sphere(core, { mode: 'void', color: '#C0283A', radius: 0.64, duration: 0.66, grow: 0.16, intensity: 3 });
      s.fx.sfx('mythic_void', { volume: 0.4, rate: 1.25 });
    });
    s.at(0.7, () => {
      s.fx.shockwave(core, { color: '#C0283A', radius: 1.45, duration: 0.45, facing: 'camera', intensity: 2.2, thickness: 0.05 });
      s.fx.light(core, { color: '#C0283A', intensity: 12, duration: 0.5, distance: 5 });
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
      targets.forEach(([tx, tz], i) => {
        const a = Math.PI * (0.88 - 0.76 * (i / (targets.length - 1)));
        const from = s.p(Math.cos(a) * 1.25, 0.38 + Math.sin(a) * 0.95, -0.3);
        const hit = floorPt(s, tx, tz, 0);
        dir.subVectors(hit, from).normalize();
        const spear = prop(s, new THREE.ConeGeometry(0.045, 0.62, 6), ice, from, holder);
        spear.quaternion.setFromUnitVectors(UP, dir);
        popIn(s, spear, i * 0.03, 0.14, 1, 'back.out(3)');
        const rest = hit.clone().addScaledVector(dir, -0.19);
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

      // the Mimic
      const ch = s.fx.add(new THREE.Group());
      floorPt(s, 0.8, 0.32, 0, ch.position);
      ch.rotation.y = Math.atan2(s.toCam.x, s.toCam.z) - 0.35;
      const W = 0.28;
      const H = 0.14;
      const D = 0.19;
      prop(s, new THREE.BoxGeometry(W, H, D), solidMat(s, '#7A4A22', { metal: 0.1, rough: 0.7, emissive: '#2A1405', emissiveIntensity: 0.6 }), [0, H / 2, 0], ch);
      const lid = s.fx.add(new THREE.Group(), ch);
      lid.position.set(0, H, -D / 2);
      prop(s, new THREE.BoxGeometry(W, 0.055, D), solidMat(s, '#C9A44C', { metal: 0.85, rough: 0.35, emissive: '#3A2A08' }), [0, 0.0275, D / 2], lid);
      const bone = solidMat(s, '#F4EFE6', { metal: 0, rough: 0.5, emissive: '#3A3530' });
      for (let i = 0; i < 4; i++) prop(s, new THREE.ConeGeometry(0.016, 0.05, 5), bone, [-0.09 + i * 0.06, -0.02, D - 0.015], lid).rotation.x = Math.PI;
      popIn(s, ch, 0.3, 0.18, 1.3, 'back.out(2.6)');
      const gp = ch.position.clone();
      gp.y += 0.26;
      const y0 = ch.position.y;
      s.at(0.42, () => {
        glint(s, gp, { color: '#FFE9A8', size: 0.26 });
        s.fx.sfx('mythic_coin', { volume: 0.22, rate: 1.6 });
      });
      for (const [t0, loud] of [[0.54, true], [0.7, false]] as const) {
        s.tl.to(lid.rotation, { x: -1.05, duration: 0.06, ease: 'power3.out' }, t0);
        s.tl.to(ch.position, { y: y0 + 0.07, duration: 0.06, ease: 'power2.out' }, t0);
        s.tl.to(lid.rotation, { x: 0, duration: 0.05, ease: 'power4.in' }, t0 + 0.09);
        s.tl.to(ch.position, { y: y0, duration: 0.05, ease: 'power2.in' }, t0 + 0.09);
        s.at(t0 + 0.14, () => {
          sparks(s, gp, { color: ['#FFFFFF', '#FFE9A8'], count: 6, speed: [1, 2.5] });
          if (loud) s.fx.sfx('card_place', { volume: 0.45, rate: 1.7 });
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

    const crows = planes(s, canvasTex(s, drawCrow, 128, 0.7), 7, 0.32, { aspect: 0.7, blend: 'alpha', opacity: 0 });
    crows.forEach((cr, i) => {
      const side = i % 2 ? 1 : -1;
      const y0 = -0.55 + (i / (crows.length - 1)) * 1.2;
      const t0 = 0.3 + i * 0.03;
      cr.mesh.scale.x = side;
      s.tl.set(cr.mat, { opacity: 1 }, t0);
      fly(s, cr.obj, { from: s.p(side * 0.46, y0, -0.04), to: s.p(side * (1.6 + s.rng() * 0.5), y0 + 0.5 + s.rng() * 0.5, 0.25), t: t0, dur: 0.46, arc: 0.12, ease: 'power2.in' });
      s.tl.to(cr.mat, { opacity: 0, duration: 0.14 }, t0 + 0.34);
      s.drop(cr.obj, t0 + 0.5, 0.02);
    });
    let ft = 0;
    const un = s.fx.onUpdate((dt) => {
      ft += dt;
      for (let i = 0; i < crows.length; i++) crows[i]!.mesh.scale.y = 0.45 + 0.55 * Math.abs(Math.sin(ft * 20 + i * 1.3));
    });
    s.at(1.05, un);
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
        s.p(side * 0.16, -0.32, -0.14),
        s.p(side * 0.6, -0.1 + i * 0.06, -0.1),
        s.p(side * (rx - 0.22), ry - 0.32, 0),
        s.p(side * rx, ry, 0.05),
        s.p(side * (rx - 0.18), ry + 0.22, 0.08),
      ]);
      const geo = taperedTube(curve, SEG, 0.055, RAD);
      const m = prop(s, geo, flesh);
      geo.setDrawRange(0, 0);
      const st = { u: 0 };
      const set = () => geo.setDrawRange(0, Math.floor(st.u * SEG) * RAD * 6);
      const t0 = i * 0.04;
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
    const cnt = sprite(s, { draw: say('1000 − 7'), w: 1.0, aspect: 0.2, px: 512, at: s.p(0, 1.07, 0.06), blend: 'alpha', opacity: 0 });
    const tex = cnt.mat.map as THREE.CanvasTexture;
    s.tl.set(cnt.mat, { opacity: 1 }, 0.18);
    s.tl.fromTo(cnt.obj.scale, { x: 1.3, y: 1.3, z: 1.3 }, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, 0.18);
    ['993', '986', '979'].forEach((n, i) => s.at(0.34 + i * 0.12, () => redraw(tex, say(n))));
    s.at(0.34, () => s.fx.sfx('stat_tick', { volume: 0.3, rate: 0.85 }));
    s.tl.to(cnt.mat, { opacity: 0, duration: 0.15 }, 0.8);
    s.drop(cnt.obj, 0.96, 0.02);
  },

  // Light Yagami — the Death Note flips open at his side and a name gets written in it; then the potato chip: taken… and EATEN.
  'light-yagami': (s) => {
    const g = rig(s, s.p(-1.0, 0.05, 0.4));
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
        for (let i = 0; i < n; i++) {
          text(c, lines[i]!, { x: w * 0.08, y: h * (0.165 + i * 0.14), size: h * 0.1, font: 'serif', italic: true, weight: 600, fill: '#141416', align: 'left', maxWidth: w * 0.86 });
        }
      };
    const tex = canvasTex(s, page(0), 384, BH / BW);
    const [pg] = planes(s, tex, 1, BW - 0.03, { aspect: (BH - 0.03) / (BW - 0.03), blend: 'alpha', parent: book });
    pg.obj.position.z = 0.0165;
    const hinge = s.fx.add(new THREE.Group(), book);
    hinge.position.set(-BW / 2, 0, 0.022);
    prop(s, new THREE.BoxGeometry(BW, BH, 0.012), black, [BW / 2, 0, 0], hinge);
    prop(s, rimGeo(), rim, [BW / 2, 0, 0], hinge);
    popIn(s, g, 0, 0.16, 1.8);
    s.tl.to(hinge.rotation, { y: -2.6, duration: 0.2, ease: 'power2.inOut' }, 0.08);
    s.at(0.08, () => s.fx.sfx('card_whoosh', { volume: 0.25, rate: 1.5 }));
    lines.forEach((_, i) => s.at(0.24 + i * 0.1, () => redraw(tex, page(i + 1))));

    // the potato chip
    const chip = prop(s, new THREE.SphereGeometry(0.17, 16, 8, 0, TAU, 0, 0.6), solidMat(s, '#E9B949', { metal: 0.05, rough: 0.55, emissive: '#7A4A0A', emissiveIntensity: 0.55 }));
    chip.scale.set(1, 0.42, 0.78);
    const top = s.p(-0.66, 1.02, 0.25);
    fly(s, chip, { from: s.p(-0.92, 0.0, 0.25), to: top, t: 0.5, dur: 0.22, arc: 0.08, ease: 'power2.out', spin: [6, 2, 5] });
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
    s.fx.light(s.p(0, 0.1, -0.2), { color: '#F2C94C', intensity: 7, duration: 0.7, attack: 0.12 });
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
    const sword = s.fx.add(new THREE.Group(), g);
    const inner = s.fx.add(new THREE.Group(), sword);
    inner.position.y = 0.34;
    const steel = solidMat(s, '#B4BEDD', { metal: 0.95, rough: 0.2, emissive: '#1A237E', emissiveIntensity: 0.45 });
    const dark = solidMat(s, '#5A6288', { metal: 0.6, rough: 0.45, emissive: '#283593', emissiveIntensity: 0.5 });
    const BL = 0.95;
    prop(s, shapeGeo([[-0.045, 0], [0.045, 0], [0.045, -BL + 0.09], [0, -BL], [-0.045, -BL + 0.09]], 0.016, 0.004), steel, [0, -BL / 2, 0], inner);
    prop(s, new THREE.BoxGeometry(0.3, 0.04, 0.05), dark, [0, 0, 0], inner);
    prop(s, new THREE.CylinderGeometry(0.018, 0.018, 0.2, 8), dark, [0, 0.12, 0], inner);
    prop(s, new THREE.SphereGeometry(0.032, 10, 8), steel, [0, 0.24, 0], inner);
    const flip = -TAU * 1.25;
    const dur = 0.3;
    sword.rotation.z = 0.12 - flip;
    fly(s, sword, { from: [-1.35, 1.85, 0.05], to: [-0.86, -0.5, 0.2], t: 0.04, dur, arc: 0.3, ease: 'power2.in', spin: [0, 0, flip / dur], trail: { color: '#7986CB', width: 0.1, length: 14 } });
    s.at(0.04, () => s.fx.sfx('card_whoosh', { volume: 0.32, rate: 0.7 }));
    const fp = floorPt(s, -0.82, 0.22);
    s.at(0.34, () => {
      s.fx.crack(fp, { color: '#3949AB', radius: 0.55, duration: 0.8, intensity: 3.5, scale: 4.2 });
      sparks(s, fp, { color: ['#E8EAF6', '#7986CB'], count: 22, speed: [2, 5], cone: 1.1 });
      smoke(s, fp, { color: ['#0B0E24', '#161C40'], count: 9, spread: 0.14, opacity: [0.35, 0.55], rise: [0.3, 0.8] });
      s.fx.light(fp, { color: '#5C6BC0', intensity: 10, duration: 0.45 });
      s.fx.shake(0.18);
      s.fx.hitStop(0.04);
      s.fx.sfx('clash_hit', { volume: 0.5, rate: 0.7 });
    });
    s.tl.to(sword.rotation, { z: 0.2, duration: 0.04, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.35);
    s.at(0.5, () => {
      motes(s, fp, { color: ['#3949AB', '#9FA8DA', '#0D1033'], count: 16, spread: 0.25, speed: [0.1, 0.5] });
      smoke(s, fp, { color: ['#06081A', '#10143A'], count: 6, spread: 0.3, opacity: [0.3, 0.5], rise: [0.15, 0.4] });
    });
    s.at(0.62, () => glint(s, s.p(-0.9, -0.16, 0.26), { color: '#E8EAF6', size: 0.32 }));
    s.drop(g, 0.85, 0.25);
  },

  // Bayonetta — Witch Time ripples out, an Umbran circle opens and a colossal hair-woven stiletto (Wicked Weave) stomps the stone; butterflies scatter.
  bayonetta: (s) => {
    s.fx.shockwave(s.center, { color: '#9B5CFF', radius: 2.1, duration: 0.5, facing: 'camera', thickness: 0.03, intensity: 1.8 });
    s.fx.hitStop(0.04);
    s.fx.sfx('mythic_timestop', { volume: 0.35, rate: 1.5 });
    emblem(s, drawUmbra, { t: 0.04, at: s.p(1.05, 1.2, -0.12), w: 0.9, blend: 'add', hold: 0.48, spin: 1.6, pop: 0.16 });
    const g = rig(s);
    const heel = prop(
      s,
      shapeGeo(HEEL.map(([x, y]) => [x * 1.35, y * 1.35] as const), 0.07, 0.012),
      solidMat(s, '#1C0F2E', { metal: 0.55, rough: 0.28, emissive: '#6B2FB8', emissiveIntensity: 0.85 }),
      undefined,
      g,
    );
    const from: [number, number, number] = [1.05, 1.3, -0.12];
    const to: [number, number, number] = [0.9, -0.38, -0.06];
    fly(s, heel, { from, to, t: 0.16, dur: 0.13, ease: 'power3.in', trail: { color: '#9B5CFF', width: 0.14, length: 10 } });
    s.tl.fromTo(heel.scale, { x: 0.35, y: 0.35, z: 0.35 }, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'power2.out', immediateRender: false }, 0.16);
    const fp = floorPt(s, 0.9, 0.12);
    s.at(0.29, () => {
      s.fx.shockwave(fp, { color: '#E8C25A', radius: 1.1, duration: 0.45, facing: 'y', intensity: 2.2, thickness: 0.07 });
      sparks(s, fp, { color: ['#E8C25A', '#FFF1C0', '#B07CFF'], count: 24, speed: [2, 5], cone: 1.2 });
      s.fx.light(fp, { color: '#9B5CFF', intensity: 12, duration: 0.45 });
      s.fx.shake(0.2);
      s.fx.sfx('clash_hit', { volume: 0.5, rate: 0.65 });
    });
    s.tl.to(heel.position, { y: to[1] + 0.06, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.3);
    s.tl.to(heel.position, { x: from[0], y: from[1], z: from[2], duration: 0.2, ease: 'power3.in' }, 0.66);
    s.tl.to(heel.scale, { x: 0.3, y: 0.3, z: 0.3, duration: 0.2, ease: 'power3.in' }, 0.66);
    s.drop(g, 0.86, 0.06);

    const flies = planes(s, canvasTex(s, drawButterfly, 128, 0.8), 6, 0.16, { aspect: 0.8, blend: 'add', opacity: 0 });
    flies.forEach((b, i) => {
      const t0 = 0.32 + i * 0.03;
      s.tl.set(b.mat, { opacity: 1 }, t0);
      fly(s, b.obj, { from: fp, to: s.p(0.6 + s.rng() * 1.1, -0.3 + s.rng() * 1.4, 0.1 + s.rng() * 0.3), t: t0, dur: 0.55, arc: 0.15, ease: 'power1.out' });
      s.tl.to(b.mat, { opacity: 0, duration: 0.2 }, t0 + 0.45);
      s.drop(b.obj, t0 + 0.67, 0.02);
    });
    let ft = 0;
    const un = s.fx.onUpdate((dt) => {
      ft += dt;
      for (let i = 0; i < flies.length; i++) flies[i]!.mesh.scale.x = 0.25 + 0.75 * Math.abs(Math.cos(ft * 26 + i));
    });
    s.at(1.1, un);
  },

  // Big Boss — a codec call crackles open beside him (140.85, voice meter jumping): «Kept you waiting, huh?» — then the screen collapses to a line.
  'big-boss': (s) => {
    const g = rig(s, s.p(1.2, 0.42, 0.1));
    const draw =
      (line: boolean): Draw =>
      (c, w, h) =>
        drawCodec(c, w, h, line);
    const tex = canvasTex(s, draw(false), 512, 0.56);
    const PW = 1.08;
    const PH = PW * 0.56;
    planes(s, tex, 1, PW, { aspect: 0.56, blend: 'add', parent: g, opacity: 0.95 });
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
    emblem(s, drawClock, { t: 0, at: cc, w: 2.05, px: 512, blend: 'add', color: '#FFE08A', hold: 0.62, pop: 0.22, ease: 'power2.out' });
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

    const kp = s.p(1.12, -0.05, 0.12);
    const g = rig(s, kp);
    const kb = s.fx.add(new THREE.Group(), g);
    const dark = solidMat(s, '#37474F', { metal: 0.85, rough: 0.3, emissive: '#11181C' });
    const gold = solidMat(s, '#FFD54F', { metal: 0.95, rough: 0.25, emissive: '#5A4200', emissiveIntensity: 0.6 });
    prop(s, new THREE.CylinderGeometry(0.016, 0.016, 0.74, 8), dark, [0, 0.2, 0], kb);
    prop(s, new THREE.TorusGeometry(0.075, 0.013, 6, 20), gold, [0, -0.21, 0], kb);
    prop(s, new THREE.CylinderGeometry(0.021, 0.021, 0.17, 8), dark, [0, -0.24, 0], kb);
    prop(s, shapeGeo(KEY_TEETH, 0.022, 0.004), gold, [0.07, 0.5, 0], kb);
    kb.rotation.z = -0.35;
    popIn(s, kb, 0.16, 0.2);
    s.tl.to(kb.rotation, { z: -0.35 - TAU, duration: 0.36, ease: 'power2.inOut' }, 0.3);
    s.at(0.12, () => {
      smoke(s, kp, { color: ['#07070C', '#1A1428'], count: 10, spread: 0.25, opacity: [0.35, 0.5] });
      motes(s, kp, { color: ['#5A4A8A', '#FFD54F'], count: 12, spread: 0.3 });
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.15 });
    });
    s.at(0.5, () => {
      for (let i = 0; i < 13; i++) {
        const a = Math.PI / 2 + (i / 13) * TAU;
        s.fx.burst({ count: 1, at: s.p(Math.cos(a) * 1.12, 0.3 + Math.sin(a) * 1.12, -0.3), life: 0.4, size: 0.16, endScale: 0.2, color: i % 2 ? '#FFD54F' : '#FFF4D0', shape: 'star', intensity: 3.6, spin: 2, delay: i * 0.018 });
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
      const gh = s.fx.ghost(s.ctx.slab, { color: '#CFF3FF', opacity: 0, intensity: 1.5, portrait: 0.45 });
      const o = gh.object;
      const to = o.position.clone().addScaledVector(s.right, -1.05).addScaledVector(s.toCam, -0.32);
      s.tl.to(o.position, { x: to.x, y: to.y, z: to.z, duration: 0.14, ease: 'power3.out' }, 0);
      s.tl.to(o.scale, { x: 0.92, y: 0.92, z: 0.92, duration: 0.14 }, 0);
      s.tl.to(gh.opacity, { value: 0.85, duration: 0.1 }, 0.03);
      s.at(0.02, () => s.fx.sfx('vfx_frost', { volume: 0.3, rate: 1.4 }));
      s.at(0.14, () => {
        flakes(s, to, { shape: 'shard', color: ['#FFFFFF', '#CFF3FF'], count: 18, spread: [0.45, 0.75, 0.05], speed: [0.05, 0.2], gravity: 0, life: [0.25, 0.45], blend: 'add' });
        motes(s, to, { color: ['#FFFFFF', '#CFF3FF', '#2C6BD8'], count: 16, spread: 0.6 });
        s.fx.light(to, { color: '#7FB8FF', intensity: 4.1, duration: 0.54, attack: 0.15 });
      });
      s.tl.to(gh.opacity, { value: 1, duration: 0.25, ease: 'power1.in' }, 0.15);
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
    const g = rig(s, s.p(0.98, 0.22, 0.14));
    const arm = s.fx.add(new THREE.Group(), g);
    const steel = solidMat(s, '#D9DDE6', { metal: 0.9, rough: 0.3, emissive: '#2A2E38' });
    prop(s, anchored(NAIL, 0.012, 0.003), steel, undefined, arm);
    prop(s, new THREE.BoxGeometry(0.02, 0.07, 0.024), steel, [0.055, 0, 0], arm);
    prop(s, new THREE.BoxGeometry(0.06, 0.022, 0.02), solidMat(s, '#3A3A48', { metal: 0.4, rough: 0.6 }), [0.02, 0, 0], arm);
    arm.rotation.z = 1.65;
    popIn(s, g, 0, 0.08);
    s.tl.to(arm.rotation, { z: -1.15, duration: 0.1, ease: 'power3.in' }, 0.05);
    s.at(0.07, () => {
      s.fx.slash(s.p(1.2, 0.2, 0.16), { color: '#FFFFFF', angle: 1.45, length: 1.05, width: 0.09, curve: 0.55, duration: 0.24, facing: 'camera', intensity: 3.6 });
      s.fx.sfx('vfx_slash', { volume: 0.35, rate: 1.5 });
    });
    const hit = s.p(1.42, 0.12, 0.12);
    s.at(0.12, () => {
      glint(s, hit, { color: '#FFFFFF', size: 0.38, life: 0.22 });
      sparks(s, hit, { color: ['#FFFFFF', '#E0E0F0'], count: 10, speed: [1.5, 3.5] });
      burst(s, { count: 10, at: hit, spread: 0.05, velocity: { cone: Math.PI, speed: [0.6, 1.8] }, life: [0.3, 0.6], size: [0.02, 0.04], color: ['#0B0B14', '#1B1B2E'], gravity: 2, drag: 1.5, shape: 'dot', blend: 'alpha', intensity: 1 });
    });
    s.drop(g, 0.6, 0.15);
    const vessel = s.p(-0.98, 0.98, 0.1);
    for (let i = 0; i < 6; i++) {
      const soul = prop(s, new THREE.SphereGeometry(0.03, 10, 8), glowMat(s, '#FFFFFF', { intensity: 2.6 }).material);
      const t0 = 0.16 + i * 0.035;
      fly(s, soul, { from: hit, to: vessel, t: t0, dur: 0.32, arc: 0.45 + i * 0.04, ease: 'power2.inOut', trail: { color: '#F1F1F1', width: 0.03, length: 8 } });
      s.drop(soul, t0 + 0.33, 0.04);
    }
    const mask = emblem(s, drawKnightMask, { t: 0.24, at: vessel, w: 0.4, aspect: 1.1, blend: 'alpha', hold: 0.5, pop: 0.16 });
    s.tl.to(mask.obj.scale, { x: 1.15, y: 1.15, z: 1.15, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.55);
    s.at(0.55, () => {
      glint(s, vessel, { color: '#FFFFFF', size: 0.45 });
      motes(s, vessel, { color: ['#FFFFFF', '#DADAE8'], count: 12, spread: 0.2 });
      s.fx.sfx('synergy_link', { volume: 0.3, rate: 1.5 });
    });
  },

  // Apocalypse — a sandstone pyramid heaves up out of the table behind him, four Horsemen sigils ignite round the slab and pour their power into its capstone.
  apocalypse: (s) => {
    const H = 2.6;
    const R = 1.1;
    const base = floorPt(s, 0, -1.25, 0);
    base.y = 0;
    const pyr = s.fx.add(new THREE.Group());
    pyr.position.set(base.x, -H - 0.05, base.z);
    pyr.rotation.y = Math.atan2(s.toCam.x, s.toCam.z) + Math.PI / 4 + 0.3;
    prop(s, new THREE.ConeGeometry(R, H, 4, 1), solidMat(s, '#C9A86A', { metal: 0.15, rough: 0.75, emissive: '#3A2A10', emissiveIntensity: 0.5 }), [0, H / 2, 0], pyr);
    const cap = glowMat(s, '#82B1FF', { intensity: 3 });
    prop(s, new THREE.OctahedronGeometry(0.13, 0), cap.material, [0, H + 0.02, 0], pyr);
    const apex = new THREE.Vector3(base.x, H + 0.02, base.z);
    s.tl.to(pyr.position, { y: 0, duration: 0.42, ease: 'power3.out' }, 0);
    s.fx.sfx('mythic_rumble', { volume: 0.42, rate: 0.9 });
    s.fx.shake(0.12);
    flakes(s, [base.x, 0.4, base.z], { shape: 'square', color: ['#D8C08A', '#B89A5E', '#8C7448'], count: 34, spread: [1.0, 0.3, 0.6], cone: 0.7, speed: [0.5, 1.6], gravity: 4, size: [0.014, 0.028], life: [0.6, 1.1] });
    smoke(s, [base.x, 0.35, base.z], { color: ['#B8A27A', '#8C7A5A'], count: 10, spread: 0.9, opacity: [0.18, 0.3] });

    const sig = planes(s, canvasTex(s, drawAnkh, 128, 1.25), 4, 0.3, { aspect: 1.25, blend: 'add', opacity: 0, color: '#BFD3FF' });
    const corners: [number, number][] = [[-0.9, 0.92], [0.9, 0.92], [0.9, -0.72], [-0.9, -0.72]];
    sig.forEach((h, i) => {
      const [x, y] = corners[i]!;
      const p = s.p(x, y, 0.05, h.obj.position);
      const t0 = 0.34 + i * 0.04;
      s.tl.set(h.mat, { opacity: 1 }, t0);
      popIn(s, h.obj, t0, 0.16);
      s.at(t0 + 0.12, () => s.fx.bolt(p, apex, { color: '#82B1FF', width: 0.024, duration: 0.24, branches: 1, jitter: 0.1, segments: 12, intensity: 3 }));
      s.tl.to(h.mat, { opacity: 0, duration: 0.15 }, 0.74);
      s.drop(h.obj, 0.9, 0.02);
    });
    s.at(0.46, () => s.fx.sfx('mythic_charge', { volume: 0.35, rate: 1.2 }));
    s.at(0.62, () => {
      glint(s, apex, { color: '#E3ECFF', size: 0.7, life: 0.4 });
      s.fx.shockwave(apex, { color: '#82B1FF', radius: 1.5, duration: 0.45, facing: 'camera', intensity: 2, thickness: 0.04 });
      s.fx.light(apex, { color: '#82B1FF', intensity: 14, duration: 0.5, distance: 6 });
    });
    s.tl.to(cap.intensity, { value: 7, duration: 0.15, yoyo: true, repeat: 1 }, 0.6);
    s.tl.to(pyr.position, { y: -H - 0.05, duration: 0.3, ease: 'power2.in' }, 0.88);
    s.drop(pyr, 1.18, 0.02);
  },

  // Aquaman — his golden trident bursts up out of the stone in a column of spray, then a school of fish circles the slab (yes, they are listening).
  aquaman: {
    offset: 0.08,
    main: (s) => {
      const fp = floorPt(s, 0.95, 0.18);
      const g = rig(s, fp);
      const tri = s.fx.add(new THREE.Group(), g);
      const gold = solidMat(s, '#FFB300', { metal: 0.83, rough: 0.24, emissive: '#D48613', emissiveIntensity: 0.5 });
      prop(s, new THREE.CylinderGeometry(0.024, 0.024, 1.25, 10), gold, [0, 0.62, 0], tri);
      prop(s, new THREE.BoxGeometry(0.29, 0.046, 0.042), gold, [0, 1.25, 0], tri);
      for (const x of [-0.115, 0, 0.115]) prop(s, new THREE.ConeGeometry(0.039, x ? 0.2 : 0.27, 8), gold, [x, x ? 1.34 : 1.37, 0], tri);
      tri.rotation.z = -0.08;
      tri.position.y = -1.5;
      s.tl.to(tri.position, { y: 0, duration: 0.2, ease: 'back.out(1.6)' }, 0);
      burst(s, { count: 40, at: fp, spread: 0.08, velocity: { dir: [0, 1, 0], cone: 0.4, speed: [2, 5] }, life: [0.4, 0.8], size: [0.014, 0.03], color: ['#B3E5FC', '#FFFFFF', '#4FC3F7'], gravity: 9, drag: 0.6, shape: 'dot', intensity: [1.4, 2.2] });
      s.fx.shockwave(fp, { color: '#4FC3F7', radius: 0.75, duration: 0.4, facing: 'y', intensity: 1.8, thickness: 0.09 });
      smoke(s, fp, { color: ['#E0F7FA', '#B3E5FC'], count: 6, spread: 0.12, opacity: [0.2, 0.32] });
      s.fx.light(fp, { color: '#4FC3F7', intensity: 8, duration: 0.5 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.6 });
      const tip = new THREE.Vector3();
      s.at(0.22, () => {
        tri.updateWorldMatrix(true, false);
        tri.localToWorld(tip.set(0, 1.47, 0));
        glint(s, tip, { color: '#FFF3C0', size: 0.36 });
      });

      const school = planes(s, canvasTex(s, drawFish, 128, 0.5), 8, 0.264, { aspect: 0.5, blend: 'alpha', opacity: 0 });
      const st = { u: 0 };
      const place = () => {
        for (let i = 0; i < school.length; i++) {
          const f = school[i]!;
          const a = 0.9 + st.u * 5.2 - i * 0.2;
          const rx = 1.28 + (i % 3) * 0.085;
          const ry = 0.957 + (i % 2) * 0.084;
          s.p(Math.cos(a) * rx, 0.13 + Math.sin(a) * ry, -0.17 + (i % 2) * 0.08, f.obj.position);
          f.mesh.rotation.z = Math.atan2(Math.cos(a) * ry, -Math.sin(a) * rx);
        }
      };
      place();
      school.forEach((f, i) => {
        s.tl.to(f.mat, { opacity: 1, duration: 0.1 }, 0.22 + i * 0.02);
        s.tl.to(f.mat, { opacity: 0, duration: 0.15 }, 0.82 + i * 0.01);
        s.drop(f.obj, 1.02, 0.02);
      });
      s.tl.to(st, { u: 1, duration: 0.8, ease: 'none', onUpdate: place }, 0.22);
      s.at(0.22, () => s.fx.sfx('card_whoosh', { volume: 0.25, rate: 0.9 }));
      s.tl.to(tri.position, { y: -1.5, duration: 0.25, ease: 'power2.in' }, 0.8);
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

    const g = rig(s, s.p(-0.92, -0.25, 0.15));
    const arm = s.fx.add(new THREE.Group(), g);
    prop(s, anchored(SCIMITAR, 0.014, 0.003), solidMat(s, '#D8DDE4', { metal: 0.95, rough: 0.18, emissive: '#1A2A1A' }), undefined, arm);
    prop(s, new THREE.BoxGeometry(0.025, 0.13, 0.035), solidMat(s, '#FBC02D', { metal: 0.95, rough: 0.25, emissive: '#5A4200', emissiveIntensity: 0.5 }), [0, 0, 0], arm);
    prop(s, new THREE.BoxGeometry(0.15, 0.03, 0.03), solidMat(s, '#2E7D32', { metal: 0.3, rough: 0.6 }), [-0.08, 0, 0], arm);
    arm.rotation.z = 1.25;
    popIn(s, g, 0.24, 0.12);
    s.tl.to(arm.rotation, { z: 3.55, duration: 0.17, ease: 'power3.out' }, 0.3);
    s.at(0.3, () => {
      s.fx.slash(s.p(-1.14, -0.05, 0.16), { color: '#FBC02D', angle: 0.83, length: 1.25, width: 0.06, curve: 0.45, duration: 0.26, facing: 'camera', intensity: 3.2 });
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.1 });
    });
    s.at(0.5, () => glint(s, s.p(-1.35, -0.45, 0.2), { color: '#FFF3C0', size: 0.3 }));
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
    const g = rig(s, s.p(0, 0, -0.12));
    const steel = solidMat(s, '#60646C', { metal: 0.95, rough: 0.35, emissive: '#101214' });
    for (const side of [-1, 1]) {
      const ax = side * 0.36;
      const ay = 0.48;
      const bx = side * 1.42;
      const by = 1.18;
      const ang = Math.atan2(by - ay, bx - ax);
      for (let i = 0; i < 5; i++) {
        const u = (i + 0.5) / 5.6;
        const link = prop(s, new THREE.TorusGeometry(0.068, 0.014, 6, 14), steel, [ax + (bx - ax) * u, ay + (by - ay) * u, 0], g);
        link.rotation.set(i % 2 ? Math.PI / 2 : 0, 0, ang, 'ZYX');
        link.scale.setScalar(0.001);
        s.tl.to(link.scale, { x: 1.55, y: 1, z: 1, duration: 0.07, ease: 'back.out(2)' }, i * 0.025);
      }
      const tx = ax + (bx - ax) * 0.98;
      const ty = ay + (by - ay) * 0.98;
      const spike = prop(s, new THREE.ConeGeometry(0.045, 0.17, 6), steel, [tx, ty, 0], g);
      spike.rotation.z = ang - Math.PI / 2;
      spike.scale.setScalar(0.001);
      s.tl.to(spike.scale, { x: 1, y: 1, z: 1, duration: 0.07, ease: 'back.out(2)' }, 0.13);
      const tw = s.p(tx, ty, -0.12);
      s.at(0.17, () => {
        sparks(s, tw, { color: ['#B6FF9E', '#FFFFFF'], count: 8, speed: [1, 3] });
        glint(s, tw, { color: '#4AE34A', size: 0.24 });
      });
    }
    s.tl.to(g.position, { y: g.position.y + 0.025, duration: 0.03, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.16);
    s.at(0.16, () => s.fx.sfx('ui_reroll', { volume: 0.4, rate: 0.75 }));
    s.drop(g, 0.95, 0.2);

    const cape = sprite(s, { draw: drawCape, w: 2.4, aspect: 0.85, px: 256, at: s.p(0, -0.05, -0.45), blend: 'alpha', opacity: 0, renderOrder: 16 });
    cape.mesh.scale.set(0.15, 0.9, 1);
    s.tl.set(cape.mat, { opacity: 0.97 }, 0.26);
    s.tl.to(cape.mesh.scale, { x: 1, y: 1, duration: 0.38, ease: 'elastic.out(1, 0.55)' }, 0.26);
    s.tl.to(cape.mesh.scale, { y: 1.04, duration: 0.16, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.64);
    s.at(0.28, () => {
      embers(s, s.p(-1.0, -0.4, -0.3), { color: ['#4AE34A', '#B6FF9E'], count: 12, spread: 0.3 });
      embers(s, s.p(1.0, -0.4, -0.3), { color: ['#4AE34A', '#B6FF9E'], count: 12, spread: 0.3 });
      s.fx.sfx('mythic_wings', { volume: 0.38, rate: 0.65 });
      s.fx.light(s.p(0, 0, -0.6), { color: '#4AE34A', intensity: 6, duration: 0.6 });
    });
    s.drop(cape.obj, 0.96, 0.2);
  },

  // Venom — symbiote goo splatters off the slab's edges, then a huge fanged grin opens above it, tongue lolling, and CHOMPS shut. «NOI SIAMO VENOM.»
  venom: (s) => {
    const spots: [number, number][] = [[-0.52, 0.5], [0.52, 0.22], [-0.5, -0.75], [0.52, -0.75]];
    for (const [x, y] of spots) {
      const dir = s.right.clone().multiplyScalar(Math.sign(x)).addScaledVector(s.up, 0.25);
      burst(s, { count: 10, at: s.p(x, y, 0.02), spread: 0.04, velocity: { dir, cone: 0.7, speed: [0.8, 2.4] }, life: [0.5, 0.9], size: [0.08, 0.14], endScale: 0.8, color: ['#06060A', '#22222E', '#4A4A5E', '#D8D8E8'], gravity: 4, drag: 1.5, shape: 'dot', blend: 'alpha', intensity: [0.9, 1] });
    }
    s.fx.sfx('vfx_shadow', { volume: 0.3, rate: 0.75 });
    const grin = sprite(s, { draw: drawGrin, w: 1.4, aspect: 0.5, px: 512, at: s.p(0, 1.2, -0.12), blend: 'alpha', opacity: 0, renderOrder: 31 });
    grin.mesh.scale.y = 0.08;
    s.tl.set(grin.mat, { opacity: 1 }, 0.1);
    s.tl.to(grin.mesh.scale, { y: 1, duration: 0.16, ease: 'back.out(2.2)' }, 0.1);
    s.tl.to(grin.mesh.scale, { y: 0.1, duration: 0.05, ease: 'power4.in' }, 0.5);
    s.at(0.55, () => {
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.5 });
      s.fx.shake(0.08);
      burst(s, { count: 8, at: s.p(0, 1.05, -0.05), spread: 0.3, velocity: { cone: Math.PI, speed: [0.5, 1.5] }, life: [0.3, 0.6], size: [0.03, 0.06], color: ['#06060A', '#E8E8F0'], gravity: 3, shape: 'dot', blend: 'alpha', intensity: 1 });
    });
    s.tl.to(grin.mat, { opacity: 0, duration: 0.15 }, 0.62);
    s.drop(grin.obj, 0.8, 0.02);
    word(s, 'NOI SIAMO VENOM', { t: 0.56, where: 'below', fill: '#E8E8F0', stroke: '#06060A', w: 1.35, aspect: 0.16, hold: 0.45 });
  },
};

export default SET;
