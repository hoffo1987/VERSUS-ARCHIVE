import * as THREE from 'three/webgpu';
import { toVec3, type Range, type Vec3In } from '../../particles';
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
  orbit,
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
import { hand } from './hand';
import { webbedWing } from './webbedWing';
import { chainAlong } from './chain';

/**
 * Signatures — set "flame" (see ../kit.ts for the contract).
 *
 * They fire at the flame archetype's `sig` label (0.62 s, the PARTING: the fire column recedes into the disc and
 * the slab un-chars). The archetype still owns the coal bed, the snuffed-wick wisp at the right of the base (+0.18)
 * and the stray ember popping on the top-right corner (+0.24): every signature frames the slab around those.
 */

type ColorIn = THREE.ColorRepresentation | readonly THREE.ColorRepresentation[];

/** Real fire colours (for characters whose own palette is not fire-coloured). */
const FIRE = ['#FFF1C4', '#FFB347', '#FF6A1F'] as const;
const TAU = Math.PI * 2;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();

/* ── shared helpers ─────────────────────────────────────────────────────── */

/** Flame licks: stretched additive puffs licking upward (the archetype's own fire vocabulary). */
function licks(
  s: Sig,
  at: Vec3In,
  o: {
    color?: ColorIn;
    count?: number;
    spread?: number | readonly [number, number, number];
    dir?: Vec3In;
    cone?: number;
    speed?: Range;
    size?: Range;
    life?: Range;
    gravity?: number;
    ring?: Range;
  } = {},
): void {
  burst(s, {
    count: o.count ?? 12,
    at,
    spread: o.spread ?? 0.06,
    ring: o.ring !== undefined ? { radius: o.ring, axis: 'y' } : undefined,
    velocity: { dir: o.dir ?? [0, 1, 0], cone: o.cone ?? 0.45, speed: o.speed ?? [0.7, 1.5] },
    life: o.life ?? [0.2, 0.36],
    size: o.size ?? [0.09, 0.16],
    endScale: 0.3,
    color: o.color ?? FIRE,
    gravity: o.gravity ?? -2,
    drag: 1.6,
    shape: 'smoke',
    stretch: 0.22,
    hot: 0.5,
    intensity: [1.3, 2.1],
  });
}

/** Point on the pedestal disc: x along the camera's (flattened) right, z toward the camera, `lift` above the top. */
function floorPt(s: Sig, x: number, z: number, lift = 0.02, out = new THREE.Vector3()): THREE.Vector3 {
  const rl = Math.hypot(s.right.x, s.right.z) || 1;
  const fl = Math.hypot(s.toCam.x, s.toCam.z) || 1;
  return out.set(
    s.disc.x + (s.right.x / rl) * x + (s.toCam.x / fl) * z,
    s.disc.y + lift,
    s.disc.z + (s.right.z / rl) * x + (s.toCam.z / fl) * z,
  );
}

/** Yaw that lays a floor quad's local +x along the camera's flattened right. */
function floorYaw(s: Sig): number {
  return Math.atan2(-s.right.z, s.right.x);
}

/** A group whose local x / y are the slab's screen plane (right / up) and z points at the camera. */
function facingGroup(s: Sig, at: Vec3In): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  toVec3(at, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** Unit-height open cylinder standing on its base (for rods stretched between two points with `span`). */
function rodGeo(r: number, seg = 8): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(r, r, 1, seg, 1, true);
  g.translate(0, 0.5, 0);
  return g;
}

/** Stretch a `rodGeo` mesh from a to b (no allocations: safe per frame). */
function span(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  _d.subVectors(b, a);
  const len = Math.max(1e-4, _d.length());
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(Y_AXIS, _d.divideScalar(len));
  m.scale.set(1, len, 1);
}

/**
 * A flat quad on a shared canvas texture (several quads, one texture). Billboarded, or lying on the disc with
 * `floor`. `anchor` moves the pivot to the top / left edge; `cell` maps one column of an n-column atlas.
 */
function quad(
  s: Sig,
  tex: THREE.Texture,
  w: number,
  aspect: number,
  at: Vec3In,
  o: {
    blend?: 'add' | 'alpha';
    opacity?: number;
    color?: THREE.ColorRepresentation;
    floor?: boolean;
    yaw?: number;
    anchor?: 'center' | 'top' | 'left';
    cell?: readonly [number, number];
    parent?: THREE.Object3D;
  } = {},
): SpriteHandle {
  const geo = new THREE.PlaneGeometry(w, w * aspect);
  if (o.anchor === 'top') geo.translate(0, (-w * aspect) / 2, 0);
  else if (o.anchor === 'left') geo.translate(w / 2, 0, 0);
  if (o.cell) {
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let j = 0; j < uv.count; j++) uv.setX(j, (o.cell[0] + uv.getX(j)) / o.cell[1]);
  }
  const mat = spriteMat(s, tex, { blend: o.blend, opacity: o.opacity ?? 1, color: o.color });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 30;
  mesh.frustumCulled = false;
  const obj = s.fx.add(new THREE.Group(), o.parent);
  obj.add(mesh);
  toVec3(at, obj.position);
  if (o.floor) obj.rotation.set(-Math.PI / 2, 0, o.yaw ?? floorYaw(s));
  else s.billboard(obj);
  return { obj, mesh, mat };
}

/** Show a quad at `t` with a scale pop (from × → 1). */
function pop(s: Sig, h: SpriteHandle, t: number, o: { opacity?: number; from?: number; dur?: number; ease?: string } = {}): void {
  const f = o.from ?? 0.4;
  h.obj.scale.setScalar(0.001);
  s.tl.set(h.mat, { opacity: o.opacity ?? 1 }, t);
  s.tl.fromTo(
    h.obj.scale,
    { x: f, y: f, z: f },
    { x: 1, y: 1, z: 1, duration: o.dur ?? 0.16, ease: o.ease ?? 'back.out(2.4)', immediateRender: false },
    t,
  );
}

/** World direction in the screen plane (x right, y up). */
function sdir(s: Sig, x: number, y: number): THREE.Vector3 {
  return new THREE.Vector3().addScaledVector(s.right, x).addScaledVector(s.up, y).normalize();
}

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** Roy Mustang's glove circle (evocative, not the exact array). */
const drawFlameArray: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#FF5A3C', 12, () => {
    c.strokeStyle = '#FF6B4A';
    c.lineWidth = 7;
    c.beginPath();
    c.arc(m, m, m * 0.88, 0, TAU);
    c.stroke();
    c.lineWidth = 3;
    c.beginPath();
    c.arc(m, m, m * 0.74, 0, TAU);
    c.stroke();
    poly(c, ngonPts(m, m, m * 0.74, 3), { stroke: '#FF6B4A', lineWidth: 4 });
    poly(c, ngonPts(m, m, m * 0.37, 3, Math.PI / 2), { stroke: '#FF6B4A', lineWidth: 3 });
    c.lineWidth = 3;
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      const r1 = m * (i % 2 ? 0.8 : 0.86);
      c.beginPath();
      c.moveTo(m + Math.cos(a) * m * 0.75, m + Math.sin(a) * m * 0.75);
      c.lineTo(m + Math.cos(a) * r1, m + Math.sin(a) * r1);
      c.stroke();
    }
    path(c, 'M0 -26 C 11 -12 15 -1 8 11 C 4 18 -4 18 -8 11 C -14 1 -7 -10 0 -26 Z', { x: m, y: m + 6, scale: 1.4, fill: '#FF8A4A' });
  });
};

/**
 * A burning sole + heel print (Shinra's "devil's footprints"), alpha-blended so it reads on the pale disc:
 * an orange heat halo, a white-hot rim and a charred sole with a few live embers.
 */
const drawFootprint: Draw = (c, w, h) => {
  const sole = (k: number) => {
    c.beginPath();
    c.ellipse(w * 0.54, h * 0.32, w * 0.3 * k, h * 0.25 * k, 0.1, 0, TAU);
    c.fill();
    c.beginPath();
    c.ellipse(w * 0.46, h * 0.78, w * 0.22 * k, h * 0.15 * k, 0, 0, TAU);
    c.fill();
  };
  glow(c, '#FF5A1F', 14, () => {
    c.fillStyle = '#FF7A2A';
    sole(1);
  });
  c.fillStyle = '#FFC46B';
  sole(0.86);
  c.fillStyle = '#2B1409';
  sole(0.7);
  c.fillStyle = '#FF8A2A';
  for (const [x, y, r] of [
    [0.5, 0.26, 4],
    [0.62, 0.36, 3],
    [0.46, 0.4, 3],
    [0.58, 0.22, 2.5],
    [0.44, 0.78, 3.5],
    [0.52, 0.74, 2.5],
  ] as const) {
    c.beginPath();
    c.arc(w * x, h * y, r, 0, TAU);
    c.fill();
  }
};

/** Tanjiro's hanafuda earring: a white card with a red rising sun. */
const drawHanafuda: Draw = (c, w, h) => {
  c.fillStyle = '#F3EEE3';
  c.fillRect(w * 0.08, h * 0.06, w * 0.84, h * 0.9);
  c.strokeStyle = '#3B2A20';
  c.lineWidth = 3;
  c.strokeRect(w * 0.08, h * 0.06, w * 0.84, h * 0.9);
  c.strokeStyle = '#C8102E';
  c.lineWidth = w * 0.045;
  for (let i = -3; i <= 3; i++) {
    c.beginPath();
    c.moveTo(w / 2 + i * w * 0.05, h * 0.5);
    c.lineTo(w / 2 + i * w * 0.12, h * 0.92);
    c.stroke();
  }
  c.fillStyle = '#C8102E';
  c.beginPath();
  c.arc(w / 2, h * 0.36, w * 0.25, 0, TAU);
  c.fill();
  c.strokeStyle = '#B8902E';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(w / 2, h * 0.035, w * 0.06, 0, TAU);
  c.stroke();
};

/** Vash's WANTED poster. */
const drawWanted: Draw = (c, w, h) => {
  c.fillStyle = '#E9DBB8';
  c.fillRect(0, 0, w, h);
  c.fillStyle = 'rgba(122,90,51,0.22)';
  c.fillRect(0, 0, w, h * 0.04);
  c.fillRect(0, h * 0.96, w, h * 0.04);
  c.strokeStyle = '#6B4A28';
  c.lineWidth = 5;
  c.strokeRect(10, 10, w - 20, h - 20);
  text(c, 'WANTED', { x: w / 2, y: h * 0.13, size: w * 0.2, font: 'serif', weight: 900, fill: '#3B2512' });
  const cx = w / 2;
  const cy = h * 0.47;
  // spiky hair, face, round glasses, shoulders
  poly(
    c,
    [
      [cx - 62, cy - 4],
      [cx - 44, cy - 54],
      [cx - 24, cy - 40],
      [cx - 8, cy - 74],
      [cx + 8, cy - 44],
      [cx + 30, cy - 70],
      [cx + 34, cy - 34],
      [cx + 64, cy - 50],
      [cx + 58, cy - 4],
    ],
    { fill: '#4A3320' },
  );
  c.fillStyle = '#5C4128';
  c.beginPath();
  c.ellipse(cx, cy + 8, 48, 56, 0, 0, TAU);
  c.fill();
  c.beginPath();
  c.ellipse(cx, cy + 74, 76, 22, 0, Math.PI, 0);
  c.fill();
  c.strokeStyle = '#E07B2E';
  c.lineWidth = 5;
  for (const dx of [-21, 21]) {
    c.beginPath();
    c.arc(cx + dx, cy + 2, 14, 0, TAU);
    c.stroke();
  }
  text(c, 'DEAD OR ALIVE', { x: w / 2, y: h * 0.79, size: w * 0.07, font: 'serif', weight: 700, fill: '#3B2512' });
  text(c, '$$60,000,000,000', { x: w / 2, y: h * 0.89, size: w * 0.1, font: 'mono', weight: 800, fill: '#8B1A1A', maxWidth: w * 0.88 });
};

/** Yoriichi's sun: twelve rays around a white-gold core. */
const drawSun: Draw = (c, w) => {
  const m = w / 2;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    poly(
      c,
      [
        [m + Math.cos(a - 0.08) * m * 0.3, m + Math.sin(a - 0.08) * m * 0.3],
        [m + Math.cos(a) * m * 0.98, m + Math.sin(a) * m * 0.98],
        [m + Math.cos(a + 0.08) * m * 0.3, m + Math.sin(a + 0.08) * m * 0.3],
      ],
      { fill: i % 2 ? 'rgba(246,195,67,0.55)' : 'rgba(229,57,53,0.5)' },
    );
  }
  radial(c, m, m, m * 0.62, [
    [0, 'rgba(255,246,214,1)'],
    [0.35, 'rgba(246,195,67,0.85)'],
    [0.7, 'rgba(229,57,53,0.35)'],
    [1, 'rgba(229,57,53,0)'],
  ]);
};

/** Dead Eye target mark. */
const drawDeadEyeX: Draw = (c, w) => {
  for (const [col, lw] of [
    ['#2A0606', w * 0.2],
    ['#E0281E', w * 0.12],
  ] as const) {
    c.strokeStyle = col;
    c.lineWidth = lw;
    c.beginPath();
    c.moveTo(w * 0.22, w * 0.2);
    c.lineTo(w * 0.8, w * 0.8);
    c.moveTo(w * 0.78, w * 0.2);
    c.lineTo(w * 0.2, w * 0.8);
    c.stroke();
  }
};

/** Classic platformer fireball: hot head on the left, licking tail to the right. */
const drawFireball: Draw = (c, w, h) => {
  const cy = h / 2;
  const tail = (k: number, col: string) =>
    poly(
      c,
      [
        [w * 0.26, cy - h * 0.4 * k],
        [w * 0.55, cy - h * 0.3 * k],
        [w * (0.26 + 0.71 * k), cy - h * 0.2 * k],
        [w * (0.26 + 0.44 * k), cy - h * 0.04 * k],
        [w * (0.26 + 0.66 * k), cy + h * 0.14 * k],
        [w * (0.26 + 0.36 * k), cy + h * 0.22 * k],
        [w * (0.26 + 0.54 * k), cy + h * 0.38 * k],
        [w * 0.26, cy + h * 0.4 * k],
      ],
      { fill: col },
    );
  glow(c, '#FF5A00', 14, () => tail(1, '#FF6A1A'));
  tail(0.62, '#FFC24A');
  c.fillStyle = '#FF8F00';
  c.beginPath();
  c.arc(w * 0.26, cy, h * 0.36, 0, TAU);
  c.fill();
  radial(c, w * 0.26, cy, h * 0.46, [
    [0, '#FFFFFF'],
    [0.3, '#FFF3A0'],
    [0.7, 'rgba(255,167,38,0.9)'],
    [1, 'rgba(255,87,34,0)'],
  ]);
};

/** A blazing falcon, wings spread (256 × 192). */
const drawFalcon: Draw = (c, w, h) => {
  const L: [number, number][] = [
    [116, 92],
    [84, 72],
    [46, 52],
    [8, 46],
    [28, 62],
    [12, 72],
    [40, 80],
    [22, 92],
    [54, 98],
    [42, 110],
    [76, 110],
    [112, 118],
  ];
  const R = L.map(([x, y]) => [256 - x, y] as [number, number]);
  const tail: [number, number][] = [
    [114, 130],
    [100, 172],
    [118, 160],
    [128, 180],
    [138, 160],
    [156, 172],
    [142, 130],
  ];
  const sx = w / 256;
  const sy = h / 192;
  c.save();
  c.scale(sx, sy);
  const g = c.createLinearGradient(0, 30, 0, 180);
  g.addColorStop(0, '#FFF6D0');
  g.addColorStop(0.45, '#FFC107');
  g.addColorStop(1, '#FF5722');
  glow(c, '#FF6D00', 20, () => {
    c.fillStyle = g;
    for (const shape of [L, R, tail]) {
      poly(c, shape);
      c.fill();
    }
    c.beginPath();
    c.ellipse(128, 104, 18, 36, 0, 0, TAU);
    c.fill();
    c.beginPath();
    c.arc(128, 62, 14, 0, TAU);
    c.fill();
    poly(c, [
      [138, 56],
      [162, 66],
      [138, 72],
    ]);
    c.fill();
  });
  c.fillStyle = '#7A1F00';
  c.beginPath();
  c.arc(133, 60, 3, 0, TAU);
  c.fill();
  c.restore();
};

/** Jinx-style spray-paint doodle: an X-eyed grin with drips, plus blue scribbles. */
const drawGraffiti: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#FF4FA3', 10, () => {
    c.strokeStyle = '#FF4FA3';
    c.lineWidth = 9;
    c.beginPath();
    c.arc(m, m * 0.92, m * 0.6, 0, TAU);
    c.stroke();
    for (const ex of [m - 34, m + 34]) {
      c.beginPath();
      c.moveTo(ex - 13, m * 0.72 - 13);
      c.lineTo(ex + 13, m * 0.72 + 13);
      c.moveTo(ex + 13, m * 0.72 - 13);
      c.lineTo(ex - 13, m * 0.72 + 13);
      c.stroke();
    }
    c.beginPath();
    c.moveTo(m - 52, m * 1.05);
    c.quadraticCurveTo(m, m * 1.5, m + 52, m * 1.05);
    c.closePath();
    c.stroke();
    c.lineWidth = 4;
    c.beginPath();
    for (let i = 0; i <= 8; i++) c.lineTo(m - 46 + i * 11.5, m * 1.1 + (i % 2 ? 14 : 0));
    c.stroke();
    c.lineWidth = 6;
    for (const dx of [-40, 6, 44]) {
      c.beginPath();
      c.moveTo(m + dx, m * 1.45);
      c.lineTo(m + dx, m * 1.45 + 18 + Math.abs(dx) * 0.4);
      c.stroke();
    }
  });
  glow(c, '#29B6F6', 8, () => {
    c.strokeStyle = '#29B6F6';
    c.lineWidth = 6;
    c.beginPath();
    c.arc(m - 82, m * 0.38, 16, Math.PI, 0);
    c.arc(m - 52, m * 0.34, 20, Math.PI, 0);
    c.stroke();
    c.beginPath();
    c.moveTo(m + 70, m * 0.22);
    c.lineTo(m + 100, m * 0.5);
    c.moveTo(m + 84, m * 0.5);
    c.lineTo(m + 100, m * 0.5);
    c.lineTo(m + 100, m * 0.34);
    c.stroke();
  });
};

/** A red calling card with ransom-note letters. */
const drawCallingCard: Draw = (c, w, h) => {
  c.fillStyle = '#E3001B';
  c.fillRect(0, 0, w, h);
  for (let i = -1; i < 10; i++) {
    const x = i * 38;
    poly(
      c,
      [
        [x, 0],
        [x + 14, 0],
        [x + 14 - h * 0.45, h],
        [x - h * 0.45, h],
      ],
      { fill: 'rgba(17,17,17,0.35)' },
    );
  }
  c.strokeStyle = '#111111';
  c.lineWidth = 6;
  c.strokeRect(5, 5, w - 10, h - 10);
  const msg = 'TAKE YOUR HEART';
  const fonts = ['display', 'serif', 'mono', 'syne'] as const;
  let x = 22;
  let y = h * 0.36;
  for (let i = 0; i < msg.length; i++) {
    const ch = msg[i]!;
    if (ch === ' ') {
      if (i === 9) {
        x = (w - 5 * 26) / 2;
        y = h * 0.7;
      } else x += 8;
      continue;
    }
    const white = i % 3 !== 1;
    c.save();
    c.translate(x + 11, y);
    c.rotate((((i * 37) % 9) - 4) * 0.045);
    c.fillStyle = white ? '#F4F4F2' : '#111111';
    c.fillRect(-12, -16, 24, 32);
    text(c, ch, { x: 0, y: 1, size: 25, font: fonts[i % 4], weight: 800, fill: white ? '#111111' : '#F4F4F2' });
    c.restore();
    x += 26;
  }
};

/** The Astral Clocktower's face. */
const drawClock: Draw = (c, w) => {
  const m = w / 2;
  const ROMAN = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  c.strokeStyle = '#E8ECF2';
  glow(c, '#9DB4FF', 10, () => {
    c.lineWidth = 6;
    c.beginPath();
    c.arc(m, m, m * 0.95, 0, TAU);
    c.stroke();
    c.lineWidth = 2.5;
    c.beginPath();
    c.arc(m, m, m * 0.88, 0, TAU);
    c.stroke();
    c.beginPath();
    c.arc(m, m, m * 0.62, 0, TAU);
    c.stroke();
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * TAU;
      const r0 = i % 5 ? m * 0.86 : m * 0.82;
      c.lineWidth = i % 5 ? 1.5 : 3;
      c.beginPath();
      c.moveTo(m + Math.cos(a) * r0, m + Math.sin(a) * r0);
      c.lineTo(m + Math.cos(a) * m * 0.88, m + Math.sin(a) * m * 0.88);
      c.stroke();
    }
    ROMAN.forEach((r, i) => {
      const a = -Math.PI / 2 + (i / 12) * TAU;
      text(c, r, { x: m + Math.cos(a) * m * 0.74, y: m + Math.sin(a) * m * 0.74, size: m * 0.11, font: 'serif', weight: 700, fill: '#E8ECF2' });
    });
    c.lineWidth = 2;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      c.beginPath();
      c.ellipse(m + Math.cos(a) * m * 0.3, m + Math.sin(a) * m * 0.3, m * 0.14, m * 0.05, a, 0, TAU);
      c.stroke();
    }
  });
};

/** The white domino mask (with eye holes) as an extruded prop. */
function maskGeo(): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(-0.23, 0.075);
  sh.quadraticCurveTo(-0.12, 0.05, 0, 0.036);
  sh.quadraticCurveTo(0.12, 0.05, 0.23, 0.075);
  sh.quadraticCurveTo(0.2, -0.02, 0.15, -0.06);
  sh.quadraticCurveTo(0.08, -0.085, 0.03, -0.045);
  sh.lineTo(0, -0.022);
  sh.lineTo(-0.03, -0.045);
  sh.quadraticCurveTo(-0.08, -0.085, -0.15, -0.06);
  sh.quadraticCurveTo(-0.2, -0.02, -0.23, 0.075);
  for (const cx of [-0.095, 0.095]) {
    const eye = new THREE.Path();
    eye.absellipse(cx, 0.004, 0.055, 0.026, 0, TAU, false, cx > 0 ? -0.18 : 0.18);
    sh.holes.push(eye);
  }
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.014, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1, curveSegments: 10 });
  g.center();
  return g;
}

/** Three Olympian boon medallions side by side (atlas: Zeus' bolt · Poseidon's trident · Aphrodite's heart). */
const drawBoons: Draw = (c, w, h) => {
  const cell = w / 3;
  const COL = ['#FFE14D', '#4FC3F7', '#FF6FB5'];
  for (let i = 0; i < 3; i++) {
    const cx = cell * i + cell / 2;
    const cy = h / 2;
    const r = cell * 0.44;
    const col = COL[i]!;
    radial(c, cx, cy, r, [
      [0, 'rgba(48,22,8,0.95)'],
      [0.82, 'rgba(36,16,6,0.92)'],
      [1, 'rgba(36,16,6,0)'],
    ]);
    glow(c, '#F2C14E', 8, () => {
      poly(c, starPts(cx, cy, r * 0.98, r * 0.84, 8), { stroke: '#F2C14E', lineWidth: 3 });
      c.strokeStyle = '#F2C14E';
      c.lineWidth = 4;
      c.beginPath();
      c.arc(cx, cy, r * 0.74, 0, TAU);
      c.stroke();
    });
    glow(c, col, 12, () => {
      if (i === 0) path(c, 'M5 -24 L-9 2 L0 2 L-5 24 L11 -5 L2 -5 L9 -24 Z', { x: cx, y: cy, scale: 2.71, fill: col });
      else if (i === 1)
        path(c, 'M0 24 L0 -12 M-13 -22 L-13 -9 Q-13 0 0 0 Q13 0 13 -9 L13 -22 M0 -26 L0 -12 M-17 -16 L-13 -24 L-9 -16 M9 -16 L13 -24 L17 -16', {
          x: cx,
          y: cy,
          scale: 2.52,
          stroke: col,
          lineWidth: 5,
        });
      else path(c, 'M0 17 C -28 -2 -15 -24 0 -11 C 15 -24 28 -2 0 17 Z', { x: cx, y: cy + 2, scale: 2.84, fill: col });
    });
  }
};

/** A green time-loop spell circle (evocative of the Eye's mandala, not a logo). */
const drawLoopRing: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#76FF7A', 10, () => {
    c.strokeStyle = '#8CFF8C';
    c.lineWidth = 4;
    c.beginPath();
    c.arc(m, m, m * 0.92, 0, TAU);
    c.stroke();
    c.lineWidth = 2;
    c.beginPath();
    c.arc(m, m, m * 0.78, 0, TAU);
    c.stroke();
    poly(c, ngonPts(m, m, m * 0.78, 4), { stroke: '#8CFF8C', lineWidth: 2 });
    poly(c, ngonPts(m, m, m * 0.78, 4, -Math.PI / 4), { stroke: '#8CFF8C', lineWidth: 2 });
    c.beginPath();
    c.arc(m, m, m * 0.4, 0, TAU);
    c.stroke();
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * TAU;
      c.save();
      c.translate(m + Math.cos(a) * m * 0.85, m + Math.sin(a) * m * 0.85);
      c.rotate(a);
      c.beginPath();
      c.moveTo(-5, -4);
      c.lineTo(0, 4);
      c.lineTo(5, -4);
      c.moveTo(0, -5);
      c.lineTo(0, 0);
      c.stroke();
      c.restore();
    }
  });
};

/** A glowing tyre track with a chevron tread (alpha-blended: the dark chevrons read as tread marks on the disc). */
const drawTyreTrack: Draw = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,90,0,0)');
  g.addColorStop(0.3, 'rgba(255,120,30,0.9)');
  g.addColorStop(0.5, 'rgba(255,230,160,1)');
  g.addColorStop(0.7, 'rgba(255,120,30,0.9)');
  g.addColorStop(1, 'rgba(255,90,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  for (let x = 0; x < w; x += 18) {
    poly(
      c,
      [
        [x, h * 0.2],
        [x + 9, h * 0.5],
        [x, h * 0.8],
        [x + 5, h * 0.8],
        [x + 14, h * 0.5],
        [x + 5, h * 0.2],
      ],
      { fill: 'rgba(16,4,0,1)' },
    );
  }
};

/** A heat-vision scorch line: white-hot core, red rim, charred edges. */
const drawScorch: Draw = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(20,6,4,0)');
  g.addColorStop(0.24, 'rgba(26,8,4,0.85)');
  g.addColorStop(0.42, 'rgba(255,70,30,1)');
  g.addColorStop(0.5, 'rgba(255,240,220,1)');
  g.addColorStop(0.58, 'rgba(255,70,30,1)');
  g.addColorStop(0.76, 'rgba(26,8,4,0.85)');
  g.addColorStop(1, 'rgba(20,6,4,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
};

/** The lidless Eye: a fiery almond with radiating flame strands (the slit pupil is a separate 3D prop). */
const drawEye: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  // Build two uneven rims of flame. Each tongue bends back towards the
  // pupil and leaves a dark gap before the next, even at phone scale.
  for (let j = 0; j < 2; j++) for (const sign of [-1, 1]) {
    const n = 72;
    for (let i = 0; i < n; i++) {
      const t = -1 + 2 * i / n, span = 1 - t * t;
      const x = cx + 0.398 * w * t;
      const y = cy + sign * h * (0.298 + j * 0.026) * span;
      const len = h * (0.032 + 0.136 * (0.5 + 0.5 * Math.sin(i * 5.37 + sign * 2.71 + j * 13.95)) ** 2);
      const bend = -0.024 * w * t + w * 0.027 * Math.sin(i * 0.74 - sign);
      c.fillStyle = j ? 'rgba(255,123,26,0.69)' : 'rgba(211,43,9,0.70)';
      c.beginPath(); c.moveTo(x - w * 0.009, y);
      c.quadraticCurveTo(x + bend, y + sign * len * 0.466, x + 0.624 * bend, y + sign * len);
      c.quadraticCurveTo(x + bend + w * 0.008, y + sign * len * 0.434, x + w * 0.015, y - sign * 0.044 * h);
      c.closePath(); c.fill();
    }
  }
  const g = c.createRadialGradient(cx, cy, 2, cx, cy, w * 0.4);
  g.addColorStop(0, '#FFF6C8');
  g.addColorStop(0.12, '#FFD54F');
  g.addColorStop(0.45, '#FF8F00');
  g.addColorStop(0.8, '#C43C00');
  g.addColorStop(1, '#4A1000');
  c.fillStyle = g;
  glow(c, '#FF6F00', 28, () => {
    c.beginPath();
    c.moveTo(cx - w * 0.4, cy);
    c.quadraticCurveTo(cx, cy - h * 0.66, cx + w * 0.4, cy);
    c.quadraticCurveTo(cx, cy + h * 0.66, cx - w * 0.4, cy);
    c.closePath();
    c.fill();
  });
  c.save();
  c.clip();
  for (let i = 0; i < 313; i++) {
    const theta = TAU * i / 313;
    const dx = Math.cos(theta) * w, dy = Math.sin(theta) * h;
    const l = 0.416 + 0.057 * Math.sin(i * 14.234);
    const j = 0.071 + 0.188 * Math.abs(Math.sin(i * 12.26));
    c.beginPath(); c.moveTo(cx + dx * j, cy + dy * j);
    c.quadraticCurveTo(cx + dx * 0.337 + dy * 0.074, cy + dy * 0.274, cx + dx * l, cy + dy * l);
    c.lineWidth = i % 4 ? 1.09 : 2.2;
    c.strokeStyle = i % 3 ? 'rgba(123,19,3,0.391)' : 'rgba(255,219,83,0.653)';
    c.stroke();
  }
  c.restore();
};

/* ── the set ────────────────────────────────────────────────────────────── */

/** Press thumb against middle finger, then flick the latter into the palm.
 * Position the marked glove relative to the contact point on the downbeat. */
function ignition(s: Sig) {
  const m = miniature(s, s.p(s.fit(-0.814, -0.727), 0.32, 0.227));
  const arm = hand(s, m.pivot, '#CCC4C1');
  const g = arm.root;
  g.scale.setScalar(s.fit(1.687, 1.441));
  g.rotation.set(0.224, 2.45, 0.24, 'YXZ');
  arm.pose([0.112, 0.698, 0.941, 0.977], 0.068, 0.526);
  g.updateMatrix();
  const finger = arm.fingers[1]!.end;
  const meet = m.pivot.worldToLocal(finger.getWorldPosition(new THREE.Vector3()));
  g.position.copy(meet).negate();
  m.rod('#202D5A', [0, -0.424, 0], [0, -0.21, 0], 0.144, 0.112, g);
  m.rod('*#CCB477', [0, -0.298, 0], [0, -0.274, 0], 0.134, 0.132, g);
  m.rod('#E9E4DC', [0, -0.231, 0], [0, -0.158, 0], 0.122, 0.103, g);
  const seal = m.print((c, w, h) => {
    drawFlameArray(c, w, h);
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = '#661D17';
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'source-over';
  }, [0, -0.022, -0.072], 0.267, 0.267, g);
  seal.rotation.y = Math.PI;
  const snap = { pressure: 0, release: 0 };
  const bend = () => {
    const { pressure, release } = snap;
    const middle = 0.137 + pressure * 0.561 + release * 0.312;
    arm.pose([0.183 - 0.071 * pressure, middle, 0.941, 0.977], 0.068, 0.079 + pressure * 0.447 - release * 0.477);
  };
  bend();
  m.show(0.171, 0.961, 0.196);
  m.pivot.rotation.set(-0.047, -0.804, -0.817);
  s.tl.to(m.pivot.rotation, { x: 0, y: 0, z: 0, duration: 0.307, ease: 'power2.out' }, 0.202);
  s.tl.to(snap, { pressure: 1, duration: 0.22, ease: 'sine.inOut', onUpdate: bend }, 0.267);
  s.tl.to(snap, { release: 1, duration: 0.057, ease: 'power3.in', onUpdate: bend }, 0.532);
  s.tl.to(m.pivot.rotation, { x: -0.11, z: -0.296, y: 0.532, duration: 0.21, ease: 'back.out(1.7)' }, 0.573);
  s.tl.to(m.pivot.position, { y: -0.239, duration: 0.423, ease: 'power2.in' }, 0.619);
}

const SET: SignatureSet = {
  // Kyojuro Rengoku — Second Form "Rising Scorching Sun": the flame-guard nichirin carves a burning crescent up behind the slab, then 心を燃やせ.
  'kyojuro-rengoku': (s) => {
    const PIV: [number, number, number] = [-0.05, -0.2, -0.34];
    const pivot = facingGroup(s, s.p(...PIV));
    const arm = s.fx.add(new THREE.Group(), pivot);
    const steel = solidMat(s, '#DCE0E6', { metal: 0.95, rough: 0.16, emissive: '#FF7A1A', emissiveIntensity: 0.3 });
    // the sword rides the outer part of the arc (hilt ~0.85, guard ~0.98 from the pivot), so the hilt and the flame
    // guard clear the slab outline instead of hiding behind it; the tip carves the crescent
    const blade = prop(s, shapeGeo([[-0.038, -0.36], [0.038, -0.36], [0.034, 0.22], [-0.027, 0.36], [-0.043, 0.18]], 0.016, 0.003), steel, [0, 1.34, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.026, 0.026, 0.26, 8), solidMat(s, '#2B1C14', { metal: 0.1, rough: 0.8 }), [0, 0.84, 0], arm);
    const tongues: [number, number][] = [];
    for (let i = 0; i < 16; i++) {
      const outer = i % 2 === 0;
      const a = (i / 16) * TAU + (outer ? 0.24 : 0);
      const r = outer ? 0.22 : 0.12;
      tongues.push([Math.cos(a) * r, Math.sin(a) * r]);
    }
    const tsuba = prop(
      s,
      shapeGeo(tongues, 0.03, 0.006),
      solidMat(s, '#E8741E', { metal: 0.7, rough: 0.3, emissive: '#FF8A1F', emissiveIntensity: 1.1 }),
      [0, 0.98, 0],
      arm,
    );
    tsuba.rotation.x = 1.05;
    // the sweep: lower-left → over the top → upper-right, the blade tip trailing a sheet of flame
    arm.rotation.z = 2.5;
    // The full crescent is drawn by distance in the score. This short white
    // edge stays on the steel, even when only a few frames sample the swing.
    const stopTrail = s.fx.trail(blade, { offset: [0, 0.3, 0], color: '#FFCF58', width: 0.041, length: 6, intensity: 1.7 });
    s.tl.to(arm.rotation, { z: -0.73, duration: 0.25, ease: 'none' }, 0);
    s.tl.to(arm.rotation, { z: -0.95, duration: 0.14, ease: 'power2.out' }, 0.25);
    s.at(0, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.1 });
      s.fx.fov(1.5);
    });
    [2.0, 1.3, 0.6, -0.1, -0.6].forEach((th, i) => {
      const at = s.p(PIV[0] - Math.sin(th) * 1.55, PIV[1] + Math.cos(th) * 1.55, PIV[2]);
      const dir = sdir(s, -Math.sin(th), Math.cos(th));
      s.at(0.04 + i * 0.045, () => licks(s, at, { count: 6, dir, cone: 0.7, speed: [0.8, 1.8], size: [0.12, 0.2] }));
    });
    s.at(0.18, () => {
      s.fx.light(s.p(0.6, 0.9, -0.2), { color: '#FF8A1F', intensity: 10, duration: 0.35, distance: 3 });
      embers(s, s.p(0, 0.9, -0.3), { count: 18, spread: 0.6, color: ['#FFE08A', '#FF7A1A'] });
    });
    s.at(0.32, () => stopTrail(0.25));
    s.drop(pivot, 0.4, 0.2);
    word(s, '心を燃やせ', { t: 0.3, font: 'cjk', weight: 900, fill: '#FFE7A0', stroke: '#9E1B0F', halo: '#FF7A1A', w: 1.45, hold: 0.45 });
  },

  // Natsu Dragneel — Fire Dragon's Roar blasts across behind the slab... then he slurps the leftover flames back up: "GNAM!".
  'natsu-dragneel': (s) => {
    const mouth = s.p(-1.5, 0.5, -0.4);
    const dir = sdir(s, 1, -0.12);
    s.at(0, () => {
      s.fx.sfx('vfx_flame', { volume: 0.45, rate: 0.78 });
      // The score carries the moving flame front. Keep the roar's root in
      // shadow here so individual plumes still read through the bloom.
      sparks(s, mouth, { dir, cone: 0.25, count: 14, speed: [5, 8], gravity: 1, color: ['#FFE0B2', '#FFB347'] });
      s.fx.light(s.p(-0.9, 0.45, -0.3), { color: '#FF7A2A', intensity: 5.2, duration: 0.43, distance: 3.5 });
      s.fx.shake(0.12);
    });
    // ...wrapped in billowing fire: staggered gouts, big enough to read as a roar
    for (let i = 0; i < 6; i++) {
      s.at(i * 0.04, () =>
        burst(s, {
          count: 11,
          at: mouth,
          spread: 0.13,
          velocity: { dir, cone: 0.27, speed: [8, 11] },
          life: [0.35, 0.5],
          size: [0.16, 0.26],
          endScale: 1.82,
          color: ['#FFA23F', '#FF4620', '#D62C12', '#FF620F'],
          gravity: -1.2,
          drag: 2,
          shape: 'smoke',
          stretch: 0.08,
          hot: 0.28,
          intensity: [0.46, 0.83],
        }),
      );
    }
    // the meal: the scattered flames are sucked back into one point (his mouth)
    const E = s.p(-0.85, 1.12, 0.12);
    s.at(0.36, () => {
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.72 });
      burst(s, {
        count: 26,
        at: E,
        ring: { radius: [0.42, 0.52], axis: 'z' },
        velocity: { radial: [-1.75, -1.5] },
        life: [0.24, 0.28],
        size: [0.08, 0.13],
        endScale: 0.35,
        color: ['#FFE0B2', '#FF8A3D', '#FF5722'],
        drag: 0,
        shape: 'smoke',
        stretch: 0.25,
        intensity: [1.4, 2],
      });
      burst(s, {
        count: 14,
        at: E,
        ring: { radius: [0.25, 0.55], axis: 'z' },
        velocity: { radial: [-2.4, -2.0] },
        life: [0.16, 0.24],
        size: [0.02, 0.035],
        color: ['#FFF1C4', '#FFB347'],
        shape: 'ember',
        intensity: 2.6,
      });
    });
    s.at(0.62, () => {
      glint(s, E, { color: '#FFE0B2', size: 0.26 });
      smoke(s, E, { count: 3, size: [0.08, 0.14], rise: [0.3, 0.6], life: [0.5, 0.8] });
    });
    word(s, 'GNAM!', { t: 0.6, at: s.p(-0.85, 1.42, 0.15), w: 0.62, fill: '#FFE0B2', stroke: '#BF360C', skew: -0.15, hold: 0.24 });
  },

  // Revy — "Two Hands": crossed-arm Berettas fire alternately off both sides of the slab, brass casings flicking out.
  revy: (s) => {
    const W = 0.65;
    const tex = canvasTex(
      s,
      (c, w, h) => {
        const cy = h / 2;
        const g = c.createLinearGradient(0, 0, w, 0);
        g.addColorStop(0, 'rgba(255,255,255,1)');
        g.addColorStop(0.3, 'rgba(255,226,140,0.95)');
        g.addColorStop(0.65, 'rgba(255,112,67,0.7)');
        g.addColorStop(1, 'rgba(255,90,40,0)');
        poly(c, [
          [w * 0.04, cy],
          [w * 0.32, cy - h * 0.18],
          [w * 0.56, cy - h * 0.46],
          [w * 0.5, cy - h * 0.12],
          [w * 0.98, cy],
          [w * 0.5, cy + h * 0.12],
          [w * 0.56, cy + h * 0.46],
          [w * 0.32, cy + h * 0.18],
        ]);
        c.fillStyle = g;
        c.fill();
        radial(c, w * 0.1, cy, h * 0.45, [
          [0, 'rgba(255,255,255,1)'],
          [0.4, 'rgba(255,220,150,0.8)'],
          [1, 'rgba(255,140,60,0)'],
        ]);
      },
      256,
      0.5,
    );
    const mobile = s.fx.camera.aspect < 0.76;
    const reach = mobile ? 1.146 : 1.428;
    const muzzR = s.p(reach, 0.06, 0.16);
    const muzzL = s.p(-reach, 0.12, 0.16);
    // Mirror the silhouette. The slides and grips kick independently on alternating beats.
    const pair = [muzzR, muzzL].map((at, i) => {
      const sign = i ? -1 : 1;
      const frame = facingGroup(s, at);
      const hand = new THREE.Group();
      frame.add(hand);
      hand.position.x = sign * -0.476;
      hand.scale.x = sign;
      const m = parts(s, hand);
      const slide = new THREE.Group();
      hand.add(slide);
      m.box('*#BCC2C4', [0.151, 0, 0], [0.585, 0.103, 0.136], slide);
      m.box('#414452', [0.133, -0.022, 0.069], [0.559, 0.015, 0.009], slide);
      m.box('*#DFE9ED', [0.273, 0.01, 0.071], [0.313, 0.022, 0.009], slide);
      m.box('#282932', [0.384, 0.063, 0], [0.033, 0.026, 0.044], slide);
      for (let j = 0; j < 5; j++) m.box('#333644', [-0.124 + j * 0.018, 0.004, 0.072],
        [0.009, 0.069, 0.006], slide).rotation.z = -0.185;
      m.rod('*#494B54', [0.234, 0.003, 0], [0.475, 0.003, 0], 0.043, 0.039);
      m.box('*#7F8287', [0.071, -0.085, 0], [0.342, 0.068, 0.109]);
      m.ring('*#AAA49C', [0.086, -0.14, 0], 0.082, 0.013);
      const grip = m.cut('*#CACED7', [-0.043, -0.223, 0], [[0, 0], [0.157, 0], [0.068, -0.302],
        [-0.109, -0.302], [-0.116, -0.269]], 0.121);
      grip.rotation.z = -0.022;
      m.box('#67351E', [-0.037, -0.223, 0.066], [0.138, 0.25, 0.017]).rotation.z = -0.337;
      m.ball('*#F3CC7D', [-0.037, -0.22, 0.079], [0.034, 0.034, 0.008]);
      for (const k of [-1, 1]) m.box('#2C201C', [-0.034, -0.219, 0.09], [0.009, 0.041, 0.003]).rotation.z = k * 0.831;
      s.tl.fromTo(hand.rotation, { z: sign * -0.802 }, { z: 0, duration: 0.134, ease: 'power2.out' }, i * 0.037);
      popIn(s, frame, 0, 0.111, mobile ? 0.73 : 1, 'sine.out');
      s.tl.to(hand.rotation, { z: sign * 0.916, y: -0.73, duration: 0.275, ease: 'power1.inOut' }, 0.561 - i * 0.061);
      s.drop(frame, 0.682, 0.197);
      return { hand, frame, slide, m, sign };
    });
    const R = quad(s, tex, W, 0.5, muzzR.clone().addScaledVector(s.right, W / 2), { opacity: 0 });
    const L = quad(s, tex, W, 0.5, muzzL.clone().addScaledVector(s.right, -W / 2), { opacity: 0 });
    L.mesh.scale.x = -1;
    const outR = s.right.clone();
    const outL = s.right.clone().negate();
    [R, L, R, L, R].forEach((h, i) => {
      const t = 0.133 + i * 0.085;
      const isR = h === R;
      const muzzle = isR ? muzzR : muzzL;
      const { hand, frame, slide, m, sign } = pair[isR ? 0 : 1]!;
      s.tl.to(hand.rotation, { z: sign * 0.212, duration: 0.057, ease: 'power1.out', yoyo: true, repeat: 1 }, t);
      s.tl.to(slide.position, { x: -0.09, duration: 0.042, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
      const casing = new THREE.Group();
      frame.add(casing);
      m.rod('*#EFB654', [0, -0.051, 0], [0, 0.051, 0], 0.021, 0.021, casing);
      fly(s, casing, { from: [-sign * 0.435, 0.054, 0.01], to: [-sign * 0.625, -0.885, 0.27],
        t: t + 0.023, dur: 0.418, arc: 0.688, ease: 'none', spin: [3, 10, 25 * sign] });
      s.tl.set(h.mat, { opacity: 1 }, t);
      s.tl.set(h.mesh.rotation, { z: (s.rng() - 0.5) * 0.25 }, t);
      s.tl.fromTo(h.obj.scale, { x: 0.55, y: 0.7, z: 1 }, { x: 1.05, y: 1, z: 1, duration: 0.05, ease: 'power2.out', immediateRender: false }, t);
      s.tl.set(h.mat, { opacity: 0 }, t + 0.075);
      s.at(t, () => {
        sparks(s, muzzle, { dir: isR ? outR : outL, cone: 0.3, count: 7, speed: [4, 7], gravity: 2, color: ['#FFF4D6', '#FFB060'] });
        s.fx.light(muzzle, { color: '#FFB060', intensity: 6, duration: 0.08, distance: 2.2 });
        s.fx.shake(0.05);
      });
    });
    s.at(0.556, () => {
      s.fx.sfx('mythic_coin', { volume: 0.18, rate: 2.4 });
      for (const m of [muzzR, muzzL]) smoke(s, m, { count: 7, color: ['#E6E0D6', '#C8C2B8'], size: [0.14, 0.24], rise: [0.3, 0.5], life: [0.8, 1.0], opacity: [0.38, 0.55] });
    });
    s.drop(R.obj, 0.572, 0.05);
    s.drop(L.obj, 0.572, 0.05);
  },

  // Roy Mustang — the snap: his glove's transmutation circle flares, a spark zips over the slab and detonates in a chain.
  'roy-mustang': {
    intro: ignition,
    main: (s) => {
      const C = s.p(s.fit(-0.814, -0.727), 0.32, 0.227);
      emblem(s, drawFlameArray, { at: s.p(s.fit(-1.082, -0.899), 0.22, -0.195), w: s.fit(1.158, 0.94), blend: 'add', hold: 0.194, spin: 1.14, pop: 0.091 });
      s.at(0.03, () => {
        s.fx.sfx('mythic_snap', { volume: 0.5 });
        glint(s, C, { color: '#FFE7A8', size: 0.232 });
        sparks(s, C, { count: 8, speed: [1.5, 3], color: ['#FFF1C4', '#FFB347'] });
      });
      const spark = prop(s, new THREE.SphereGeometry(0.028, 10, 8), glowMat(s, '#FFE7A8', { intensity: 4 }).material);
      const top = s.p(0.1, 1.05, -0.1);
      const R1 = s.p(0.92, 0.32, -0.12);
      const trail = { color: '#FFC46B', width: 0.04, length: 14, intensity: 2.4 };
      fly(s, spark, { from: C, to: top, t: 0.05, dur: 0.14, arc: 0.12, trail });
      fly(s, spark, { from: top, to: R1, t: 0.19, dur: 0.11, trail });
      s.drop(spark, 0.3, 0.02);
      // the chain of detonations runs back over the top of the slab
      [R1, s.p(0.55, 1.02, -0.4), s.p(-0.4, 1.08, -0.45)].forEach((b, i) =>
        s.at(0.3 + i * 0.08, () => {
          // a short white-hot fireball, torn open by tongues of flame, with a blast ring
          s.fx.sphere(b, { radius: 0.159 - i * 0.01, color: '#FF9A3C', duration: 0.2, intensity: 2.2 });
          glint(s, b, { color: '#FFF6E0', size: 0.26, life: 0.18 });
          s.fx.shockwave(b, { facing: 'camera', radius: 0.6, color: '#FFB060', duration: 0.3, thickness: 0.1, intensity: 2.6 });
          burst(s, {
            count: 22,
            at: b,
            spread: 0.08,
            velocity: { cone: Math.PI, speed: [0.8, 1.9] },
            life: [0.25, 0.4],
            size: [0.16, 0.28],
            endScale: 1.6,
            color: ['#FFF1C4', '#FFB347', '#FF6A1F', '#E2401A'],
            gravity: -1.5,
            drag: 2.5,
            shape: 'smoke',
            hot: 0.7,
            intensity: [1.6, 2.4],
          });
          sparks(s, b, { count: 8, color: ['#FFE7A8', '#FF9A3C'] });
          s.fx.light(b, { color: '#FF8A3D', intensity: 4.197, duration: 0.25, distance: 3 });
          s.fx.shake(0.1);
          if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.35, rate: 1.25 });
        }),
      );
    },
  },

  // Shinra Kusakabe — "Devil's Footprints": his soles ignite and a trail of burning footprints dashes across the disc to the slab.
  'shinra-kusakabe': (s) => {
    const tex = canvasTex(s, drawFootprint, 256, 1.7);
    // Air from the last heel strike flips the Company 8 helmet off the rim.
    const helmet = miniature(s, floorPt(s, s.fit(0.926, 0.781), 0.134, 0.073));
    const black = '*#253043';
    const gold = '*#EFC150';
    const cyan = '+#4CB4EE';
    helmet.ball(black, [0, 0.018, 0], [0.416, 0.041, 0.389]);
    helmet.ball('#272D3B', [0, 0.033, 0], [0.315, 0.323, 0.324]);
    helmet.rod(black, [0, 0.048, 0], [0, 0.214, 0], 0.33, 0.278);
    for (const sign of [-1, 1]) {
      helmet.box(black, [sign * 0.263, -0.051, -0.079], [0.14, 0.221, 0.241]).rotation.x = 0.383;
      helmet.box(cyan, [sign * 0.263, -0.069, 0.048], [0.143, 0.038, 0.012]).rotation.x = 0.383;
      helmet.ring(cyan, [0, 0.117 + sign * 0.039, 0], 0.324 - sign * 0.012, 0.018).rotation.x = Math.PI / 2;
    }
    for (let j = -1; j <= 1; j++) {
      const rail = helmet.part(new THREE.TorusGeometry(0.313, 0.021, 6, 24, Math.PI), '*#42506A', [0, 0.052, 0]);
      rail.rotation.y = Math.PI * 0.5 + j * 0.663;
    }
    helmet.cut(gold, [0, 0.198, 0.331], [[-0.123, 0.089], [-0.074, 0.089], [0, 0.149], [0.076, 0.091], [0.123, 0.09], [0.106, -0.1], [0, -0.152], [-0.107, -0.102]], 0.028);
    helmet.ball('#352C32', [0, 0.194, 0.347], [0.094, 0.113, 0.009]);
    helmet.print((c, w, h) => text(c, '8', { x: w / 2, y: h / 2, size: w, weight: 900, fill: '#FFDF84' }), [0, 0.193, 0.362], 0.205, 0.206);
    helmet.carrier.scale.setScalar(s.fit(1.05, 0.836));
    helmet.pivot.rotation.set(0.463, 0.822, -0.414);
    helmet.show(0.115, 0.857, 0.163);
    s.tl.to(helmet.pivot.position, { y: 1.152, duration: 0.377, ease: 'power1.out' }, 0.179);
    s.tl.to(helmet.pivot.position, { y: 0.137, duration: 0.314, ease: 'power1.in' }, 0.556);
    s.tl.to(helmet.pivot.rotation, { x: -0.169, y: -0.417, z: s.ctx.sm.rig.calm ? -0.13 : TAU - 0.126, duration: 0.472, ease: 'power2.out' }, 0.186);
    s.tl.to(helmet.pivot.rotation, { x: 0.203, y: 0.214, duration: 0.279, ease: 'sine.inOut' }, 0.624);
    s.at(0.861, () => {
      sparks(s, helmet.carrier.position, { count: 6, speed: [0.8, 1.819], color: ['#FFCA61', '#EF5011'] });
      smoke(s, helmet.carrier.position, { count: 3, size: [0.072, 0.109], rise: [0.159, 0.338] });
    });
    const group = s.fx.add(new THREE.Group());
    // the stride runs diagonally across the front of the disc toward the slab, toes along the path: seen from the
    // camera the soles keep their length instead of collapsing into dots
    const DX = 0.83;
    const DZ = -0.56;
    const yaw = floorYaw(s) + Math.atan2(-DX, -DZ);
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 1 : -1;
      const x = -0.87 + DX * 0.34 * i - side * 0.106 * DZ;
      const z = 0.695 + DZ * 0.267 * i + side * 0.106 * DX;
      // alpha-blended (charred sole + glowing rim) so the prints read on the pale disc; HDR at first, then they cool to ember
      const h = quad(s, tex, 0.322, 1.7, floorPt(s, x, z, 0.035), { floor: true, yaw, blend: 'alpha', opacity: 0, parent: group });
      if (side < 0) h.mesh.scale.x = -1;
      h.mat.color.setScalar(1.6);
      const t = i * 0.06;
      pop(s, h, t, { from: 1.5, dur: 0.1, ease: 'power2.out' });
      s.tl.fromTo(h.mat.color, { r: 1.6, g: 1.6, b: 1.6 }, { r: 1, g: 0.45, b: 0.1, duration: 0.45, ease: 'power1.in', immediateRender: false }, t + 0.35);
      s.at(t, () => {
        licks(s, h.obj.position, { count: 5, spread: 0.04, size: [0.055, 0.097], speed: [0.6, 1.2] });
        sparks(s, h.obj.position, { count: 4, speed: [1.5, 3], color: ['#FFF1B0', '#FF7A2A'] });
      });
    }
    s.at(0, () => {
      s.fx.sfx('card_place', { volume: 0.3, rate: 1.5 });
      for (const x of [-0.16, 0.16]) licks(s, s.p(x, -0.86, 0.05), { count: 8, dir: [0, -1, 0], cone: 0.35, speed: [2, 3.5], gravity: 1, size: [0.08, 0.14] });
    });
    s.at(0.18, () => s.fx.sfx('card_place', { volume: 0.25, rate: 1.75 }));
    s.drop(group, 0.85, 0.25);
  },

  // Tanjiro Kamado — Hinokami Kagura: one unbroken circle of sun-fire around the slab; the hanafuda earrings swing in; checkered haori scraps flutter.
  'tanjiro-kamado': (s) => {
    const C = s.p(0, 0.02, -0.3);
    const r0 = 1.02;
    const phase = Math.PI * 0.75;
    const sq = 0.92;
    // The blade cuts the same circle as the fire. Start the trail on the
    // kissaki so it stays attached when the sword is pulled out to the side.
    const m = miniature(s, C);
    const blade = new THREE.Group();
    m.pivot.add(blade);
    m.cut('*#20212A', [0.018, 0.455, 0], [[-0.046, -0.022], [-0.047, 0.518], [-0.022, 0.817], [0.015, 0.966],
      [0.087, 1.013], [0.059, 0.741], [0.045, 0.317], [0.049, -0.022]], 0.035, blade);
    m.cut('+#E24A22', [0.019, 0.455, 0.022], [[-0.047, -0.022], [-0.047, 0.518], [-0.022, 0.817], [0.015, 0.966],
      [0.087, 1.013], [0.034, 0.935], [-0.003, 0.798], [-0.029, 0.475], [-0.032, 0]], 0.009, blade);
    m.rod('*#BEB9AD', [0.044, 0.044, 0.017], [0.049, 0.673, 0.017], 0.007, 0.004, blade);
    m.rod('#20252B', [0, -0.452, 0], [0, 0, 0], 0.049, 0.051, blade);
    m.rod('*#B1965E', [0, -0.474, 0], [0, -0.433, 0], 0.053, 0.055, blade);
    for (let j = 0; j < 6; j++) m.box('#CB3B31', [0, -0.089 - j * 0.061, 0.046], [0.035, 0.035, 0.01], blade).rotation.z = Math.PI / 4;
    m.rod('*#25212A', [0, -0.039, 0], [0, 0.002, 0], 0.152, 0.147, blade);
    m.ring('*#D18E54', [0, -0.017, 0], 0.149, 0.009, blade).rotation.x = Math.PI / 2;
    const tip = m.ball('+#FFBE63', [0.084, 0.969, 0], [0.031, 0.035, 0.032], blade);
    m.pivot.rotation.z = phase - Math.PI / 2 + 0.082;
    m.pivot.scale.setScalar(r0);
    const stop = s.fx.trail(tip, { color: '#FFB126', width: 0.056, length: 10, intensity: 1.95 });
    if (!s.ctx.sm.rig.calm) {
      s.tl.to(m.pivot.rotation, { z: m.pivot.rotation.z - TAU, duration: 0.32, ease: 'none' }, 0);
      m.carrier.scale.y = sq;
    }
    const left = s.p(-s.fit(1.158, 0.936), -0.416, -0.061);
    s.tl.to(m.carrier.position, { x: left.x, y: left.y, z: left.z, duration: 0.221, ease: 'power2.out' }, 0.32);
    s.tl.to(m.pivot.rotation, { z: s.ctx.sm.rig.calm ? 0.221 : -TAU + 0.13, y: -0.32, duration: 0.266, ease: 'back.out(1.9)' }, 0.318);
    s.tl.to(m.carrier.scale, { y: 1.289, duration: 0.239 }, 0.32);
    s.tl.to(tip.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.112 }, 0.526);
    s.at(0.534, () => glint(s, tip.getWorldPosition(new THREE.Vector3()), { size: 0.28, color: '#FFC978' }));
    s.drop(m.carrier, 0.881, 0.214);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.15 }));
    s.at(0.3, () => {
      stop(0.25);
      burst(s, {
        count: 28,
        at: C,
        ring: { radius: [0.95, 1.05], axis: 'z' },
        velocity: { radial: [0.3, 0.8], dir: [0, 1, 0], cone: 0.3, speed: [0.4, 0.9] },
        life: [0.22, 0.36],
        size: [0.1, 0.16],
        endScale: 0.3,
        color: FIRE,
        gravity: -1.5,
        drag: 1.4,
        shape: 'smoke',
        stretch: 0.2,
        intensity: [1.3, 2],
      });
      s.fx.light(s.p(0, 0.9, -0.2), { color: '#FF9A3C', intensity: 9, duration: 0.4, distance: 3 });
    });

    const card = canvasTex(s, drawHanafuda, 256, 1.75);
    for (const side of [-1, 1]) {
      const h = quad(s, card, 0.284, 1.75, s.p(side * 0.801, 0.822, 0.098), { blend: 'alpha', opacity: 0, anchor: 'top' });
      const gold = parts(s, h.mesh);
      gold.box('*#312224', [0, -0.248, -0.019], [0.306, 0.516, 0.03]);
      gold.ring('*#D6BD89', [0, 0.043, 0], 0.047, 0.011);
      gold.ball('#AB2C23', [0, 0.108, 0], [0.036, 0.036, 0.033]);
      gold.rod('*#B8A479', [0, 0.121, 0], [0, 0.183, 0], 0.009);
      pop(s, h, 0.3, { from: 0.3, dur: 0.18 });
      s.tl.fromTo(h.mesh.rotation, { y: side * 1.31 }, { y: -side * 0.38, duration: 0.413, ease: 'back.out(1.7)', immediateRender: false }, 0.302);
      s.tl.fromTo(h.mesh.rotation, { z: side * 0.53 }, { z: 0, duration: 0.7, ease: 'elastic.out(1, 0.32)', immediateRender: false }, 0.3);
      s.drop(h.obj, 0.95, 0.2);
    }
    s.at(0.32, () => {
      s.fx.sfx('rarity_rare', { volume: 0.22, rate: 1.35 });
      flakes(s, s.p(0, -0.55, 0.05), {
        shape: 'square',
        color: ['#1B5E20', '#111111', '#2E7D32', '#111111'],
        count: 22,
        spread: [0.6, 0.12, 0.15],
        speed: [0.9, 1.9],
        gravity: 0.9,
        size: [0.04, 0.065],
      });
    });
  },

  // Vash the Stampede — his $$60,000,000,000 WANTED poster flutters down, one silver-gun shot punches through it: LOVE & PEACE!
  'vash-the-stampede': (s) => {
    const start = s.p(-0.98, 1.45, -0.18);
    const poster = sprite(s, { draw: drawWanted, w: 0.67, aspect: 1.3, px: 384, at: start, blend: 'alpha' });
    fly(s, poster.obj, { from: start, to: s.p(-0.98, 0.34, -0.18), t: 0, dur: 0.4, ease: 'sine.out' });
    s.tl.fromTo(poster.mesh.rotation, { z: 0.45 }, { z: -0.08, duration: 0.4, ease: 'sine.inOut' }, 0);
    const H = s.p(-0.98, 0.42, -0.14);
    s.at(0.42, () => {
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.9 });
      s.fx.beam(s.p(1.2, 1.15, 0.25), H, { color: '#FFF2C0', width: 0.014, duration: 0.07, intensity: 2.45, attack: 0.01 });
      s.fx.burst({ count: 1, at: H, life: 0.6, size: 0.06, endScale: 1, color: '#24160C', shape: 'ring', blend: 'alpha', intensity: 1 });
      sparks(s, H, { count: 10, dir: s.right.clone().negate(), cone: 0.6, color: ['#FFF4D6', '#F2C94C'] });
      flakes(s, H, { color: ['#E9DBB8', '#CDB98F'], count: 6, shape: 'square', size: [0.02, 0.035], speed: [0.6, 1.4], spread: 0.03 });
      glint(s, H, { size: 0.22 });
    });
    s.tl.to(poster.mesh.rotation, { z: -0.22, duration: 0.05, ease: 'power2.out' }, 0.42);
    s.tl.to(poster.mesh.rotation, { z: -0.08, duration: 0.3, ease: 'elastic.out(1, 0.4)' }, 0.47);
    word(s, 'LOVE & PEACE!', { t: 0.5, fill: '#F2C94C', stroke: '#8E0A1E', halo: '#FF5A4A', w: 1.78, hold: 0.43 });
    s.at(0.5, () => s.fx.sfx('rarity_rare', { volume: 0.25, rate: 1.2 }));
    s.drop(poster.obj, 0.98, 0.22);
  },

  // Yoriichi Tsugikuni — the Thirteenth Form: the twelve Sun-Breathing forms close a clock of blades around the slab, the sun blooms, his black blade turns crimson.
  'yoriichi-tsugikuni': (s) => {
    const R = 1.08;
    s.at(0, () => s.fx.sfx('vfx_slash', { volume: 0.3, rate: 1.25 }));
    for (let i = 0; i < 12; i++) {
      const a = Math.PI / 2 - (i / 12) * TAU;
      const at = s.p(Math.cos(a) * R, 0.02 + Math.sin(a) * R, -0.3);
      const out = sdir(s, Math.cos(a), Math.sin(a));
      s.at(i * 0.028, () => {
        s.fx.slash(at, { facing: 'camera', angle: a - Math.PI / 2, length: 0.62, width: 0.075, curve: 0.045, duration: 0.3, intensity: 4.2, color: i % 2 ? '#F6C343' : '#E53935' });
        licks(s, at, { count: 3, dir: out, cone: 0.5, size: [0.08, 0.13] });
      });
    }
    emblem(s, drawSun, { t: 0.36, w: 2.7, where: 'behind', blend: 'add', opacity: 0.6, hold: 0.32, spin: -0.5, drift: 1.12, pop: 0.2, ease: 'power2.out' });
    s.at(0.36, () => s.fx.light(s.p(0, 0.3, -0.6), { color: '#F6C343', intensity: 10, duration: 0.5, distance: 3.5 }));
    word(s, '日の呼吸', { t: 0.4, font: 'cjk', weight: 900, fill: '#F6C343', stroke: '#5E0B0B', halo: '#E53935', w: 1.25, hold: 0.4 });
    // the Red Nichirin: a black blade beside the slab blushes crimson
    const g = facingGroup(s, s.p(0.8, -0.02, 0.06));
    const bladeMat = solidMat(s, '#141012', { metal: 0.85, rough: 0.28, emissive: '#FF2A1A', emissiveIntensity: 0 });
    prop(s, new THREE.BoxGeometry(0.036, 1.3, 0.01), bladeMat, [0, 0.12, 0], g);
    prop(s, new THREE.CylinderGeometry(0.07, 0.07, 0.016, 18), solidMat(s, '#1C1C1C', { metal: 0.6, rough: 0.5 }), [0, -0.54, 0], g);
    prop(s, new THREE.CylinderGeometry(0.022, 0.022, 0.24, 8), solidMat(s, '#2A1E14', { metal: 0.1, rough: 0.8 }), [0, -0.68, 0], g);
    popIn(s, g, 0.52, 0.12, 1, 'power3.out');
    s.tl.to(bladeMat, { emissiveIntensity: 3.2, duration: 0.18, ease: 'power2.in' }, 0.56);
    [-0.4, 0.1, 0.6].forEach((y, i) => s.at(0.58 + i * 0.04, () => glint(s, s.p(0.8, y, 0.1), { color: '#FFD0C0', size: 0.22 })));
    s.at(0.6, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.45 });
      s.fx.hitStop(0.04);
      s.fx.light(s.p(0.85, 0.1, 0.3), { color: '#FF2A1A', intensity: 9, duration: 0.4, distance: 2.5 });
      embers(s, s.p(0.8, 0, 0.05), { count: 14, spread: 0.5, color: ['#FF6A4A', '#F6C343'] });
    });
    s.drop(g, 1.0, 0.2);
  },

  // Arthur Morgan — Dead Eye: three red X marks get painted around the slab, then the Cattleman fans all three in one breath.
  'arthur-morgan': (s) => {
    const mobile = s.fx.camera.aspect < 0.76;
    const x = mobile ? 0.83 : 1.029;
    const saddle = facingGroup(s, s.p(x, -0.513, 0.158));
    const grip = new THREE.Group();
    saddle.add(grip);
    const m = parts(s, grip);
    const drum = new THREE.Group();
    grip.add(drum);
    drum.position.set(0, 0.031, 0);
    // Warm brass, walnut and blued steel, lit by each of the three marked hits.
    m.cut('#994E2D', [-0.113, -0.177, 0], [[0, 0.182], [0.124, 0.178], [0.047, 0.023], [0.036, -0.181],
      [-0.127, -0.138], [-0.093, 0.046]], 0.1);
    m.box('*#C49758', [-0.13, -0.312, 0], [0.177, 0.043, 0.118]).rotation.z = -0.246;
    m.box('*#D6A966', [0, -0.046, 0], [0.294, 0.048, 0.184]);
    m.rod('*#B5A287', [-0.117, 0, 0], [0.118, 0, 0], 0.083, 0.083, drum);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      m.rod('*#4D423B', [-0.059, 0.074 * Math.sin(a), 0.074 * Math.cos(a)],
        [0.108, 0.074 * Math.sin(a), 0.074 * Math.cos(a)], 0.018, 0.018, drum);
    }
    m.rod('*#6A7277', [0.082, 0.081, 0], [0.57, 0.081, 0], 0.047);
    m.rod('*#C4A46C', [0.098, 0.017, 0], [0.512, 0.017, 0], 0.019);
    m.box('*#E4D097', [0.519, 0.125, 0], [0.056, 0.046, 0.02]);
    m.ring('*#DCA75F', [0.044, -0.099, 0], 0.084, 0.012);
    m.ball('*#F0CB83', [-0.108, -0.168, 0.053], [0.019, 0.019, 0.009]);
    const spur = m.box('*#8E8172', [-0.141, 0.079, 0], [0.047, 0.149, 0.066]);
    spur.rotation.z = 0.605;
    const size = mobile ? 0.796 : 0.995;
    popIn(s, saddle, 0.04, 0.213, size, 'sine.out');
    grip.rotation.z = s.ctx.sm.rig.calm ? 1.189 : 1.219 - TAU;
    s.tl.to(grip.rotation, { z: 1.028, duration: 0.312, ease: 'power2.out' }, 0.03);
    s.drop(saddle, 0.765, 0.195);
    const tex = canvasTex(s, drawDeadEyeX, 192);
    const marks = [s.p(-0.863, 0.482, 0.109), s.p(0.797, 0.477, 0.1), s.p(-0.783, -0.348, 0.12)];
    s.at(0, () => s.fx.sfx('stat_tick', { volume: 0.5, rate: 0.75 }));
    marks.forEach((m, i) => {
      const h = quad(s, tex, 0.314, 1, m, { blend: 'alpha', opacity: 0 });
      h.mesh.rotation.z = (s.rng() - 0.5) * 0.5;
      pop(s, h, i * 0.08, { from: 1.9, dur: 0.1, ease: 'power3.out' });
      const tf = 0.36 + i * 0.07;
      s.tl.to(drum.rotation, { x: (i + 1) * Math.PI / 3, duration: 0.067, ease: 'sine.out' }, tf - 0.032);
      s.tl.to(spur.rotation, { z: 1.303, duration: 0.03, repeat: 1, yoyo: true, ease: 'sine.inOut' }, tf - 0.031);
      s.tl.to(grip.rotation, { z: 1.203, duration: 0.034, repeat: 1, yoyo: true, ease: 'power2.out' }, tf);
      s.at(tf, () => {
        const muzzle = grip.localToWorld(new THREE.Vector3(0.57, 0.081, 0));
        glint(s, muzzle, { color: '#FFD184', size: 0.314, life: 0.067 });
        sparks(s, muzzle, { color: ['#FFCE6D', '#FFF3D1'], count: 6, speed: [1.83, 3.04], dir: sdir(s, 0.49, 1), cone: 0.39 });
      });
      s.tl.to(h.obj.scale, { x: 1.6, y: 1.6, z: 1.6, duration: 0.1, ease: 'power2.out' }, tf);
      s.tl.to(h.mat, { opacity: 0, duration: 0.1 }, tf);
      s.at(tf, () => {
        if (i === 0) s.fx.sfx('clash_hit', { volume: 0.32, rate: 1.6 });
        sparks(s, m, { count: 10, color: ['#FFF4D6', '#FFB060'] });
        smoke(s, m, { count: 3, size: [0.08, 0.14], rise: [0.2, 0.5], life: [0.5, 0.8] });
        glint(s, m, { color: '#FFE6C0', size: 0.24 });
        s.fx.light(m, { color: '#FFC07A', intensity: 6, duration: 0.12, distance: 2 });
        s.fx.shake(0.07);
      });
      s.drop(h.obj, tf + 0.12, 0.02);
    });
  },

  // Bowser — his spiked shell spin-dashes under the floating slab, then three classic fireballs roar overhead: BWAHAHA!
  bowser: (s) => {
    const shell = s.fx.add(new THREE.Group());
    const plates = s.fx.add(new THREE.Group(), shell);
    const m = parts(s, plates);
    const green = solidMat(s, '#1A6622', { metal: 0.095, rough: 0.462, emissive: '#10542A', emissiveIntensity: 0.627 });
    prop(s, new THREE.SphereGeometry(0.351, 28, 12, 0, TAU, 0, Math.PI / 2), green, undefined, plates);
    m.ring('#F4EBD1', [0, 0, 0], 0.363, 0.058).rotation.x = Math.PI / 2;
    m.rod('#CA883E', [0, -0.035, 0], [0, 0.069, 0], 0.345, 0.351);
    for (let i = 0; i < 9; i++) {
      const a = i * TAU / 8;
      const el = i === 8 ? Math.PI / 2 : 0.57;
      const normal = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
      const scale = s.fx.add(new THREE.Group(), plates);
      scale.quaternion.setFromUnitVectors(Y_AXIS, normal);
      m.ball(i % 2 ? '#359635' : '#32882E', [0, 0.308, 0], [0.127, 0.068, 0.191], scale);
      m.ring('#AF4320', [0, 0.369, 0], 0.077, 0.026, scale).rotation.x = Math.PI / 2;
      m.rod('#ECBC73', [0, 0.372, 0], [0, 0.427, 0], 0.074, 0.054, scale);
      m.rod('#FFEDC4', [0, 0.426, 0], [0, 0.561, 0], 0.055, 0.001, scale);
    }
    const edge = s.fit(1.181, 0.836);
    const run = { x: -edge - 0.54, z: 0.372, bank: 0.105, lift: 0 };
    const roll = () => {
      shell.rotation.z = run.bank;
      floorPt(s, run.x, run.z, 0.062 + 0.363 * Math.abs(Math.sin(run.bank)) + run.lift, shell.position);
    };
    roll();
    popIn(s, shell, 0, 0.097, s.fit(1.09, 0.97), 'power2.out');
    s.tl.to(plates.rotation, { y: 13.616, duration: 0.337, ease: 'power1.in' }, 0);
    s.tl.to(plates.rotation, { y: -3.246, duration: 0.478, ease: 'power1.out' }, 0.337);
    s.tl.to(run, { x: edge, bank: -0.496, z: 0.51, duration: 0.337, ease: 'power1.inOut', onUpdate: roll }, 0);
    s.tl.to(run, { x: 0, bank: 0.336, lift: 0.143, z: 0.765, duration: 0.171, ease: 'power1.out', onUpdate: roll }, 0.337);
    s.tl.to(run, { x: -edge, bank: 0.026, lift: 0, z: 0.194, duration: 0.173, ease: 'power1.in', onUpdate: roll }, 0.508);
    s.tl.to(run, { x: -edge - 1.33, bank: 0.628, z: -0.152, duration: 0.166, ease: 'power2.in', onUpdate: roll }, 0.681);
    [0.056, 0.142, 0.251, 0.337, 0.681].forEach((t, i) => s.at(t, () => {
      const mark = shell.position.clone().setY(s.disc.y + 0.015);
      sparks(s, mark, { count: i > 2 ? 15 : 5, cone: 0.8, speed: [1.5, 3], gravity: 6, color: ['#FFF1C4', '#FFB347'] });
      if (i > 2) {
        s.fx.shockwave(mark, { facing: 'y', radius: 0.611, color: '#FF8F00', duration: 0.237, thickness: 0.037 });
        s.fx.shake(0.095);
      }
    }));
    s.drop(shell, 0.745, 0.091);
    const fb = canvasTex(s, drawFireball, 256, 0.5);
    for (let i = 0; i < 3; i++) {
      const y = 0.969 + (i % 2) * 0.29;
      const from = s.p(s.fit(1.897, 1.445), y, 0.05);
      const h = quad(s, fb, 0.701, 0.5, from);
      const core = parts(s, h.obj);
      core.ball('+#FF8A28', [-0.172, 0, 0.032], [0.119, 0.122, 0.117]);
      core.ball('+#FFE370', [-0.206, 0.017, 0.091], [0.065, 0.068, 0.064]);
      const t = 0.26 + i * 0.104;
      fly(s, h.obj, { from, to: s.p(s.fit(-2.1, -1.629), y - 0.066, 0.05), t, dur: 0.5, ease: 'none', arc: i === 1 ? -0.05 : 0.12, trail: { color: '#FF8F00', width: 0.1, length: 10, intensity: 2 } });
      s.drop(h.obj, t + 0.5, 0.05);
    }
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.45, rate: 0.8 }));
    s.at(0.26, () => {
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.25 });
      s.fx.light(s.p(1.2, 1.1, 0.2), { color: '#FF8F00', intensity: 9, duration: 0.5, distance: 3 });
    });
    word(s, 'BWAHAHA!', { t: 0.646, at: s.p(0, -0.901, 0.773), w: 1.244, fill: '#FF9F1C', stroke: '#14350F', skew: -0.15, hold: 0.264 });
  },

  // Captain Falcon — FALCON PAUNCH: fire gathers in his fist beside the slab and bursts out as a blazing falcon.
  'captain-falcon': (s) => {
    const F = s.p(s.fit(1.039, 0.866), 0.021, 0.204);
    const punch = miniature(s, s.p(-0.818, -0.371, -0.229));
    const arm = hand(s, punch.pivot, '#E43725');
    const g = arm.root;
    g.rotation.set(2.42, -0.091, 1.641, 'ZXY');
    g.scale.setScalar(s.fit(1.75, 1.456));
    punch.rod('*#EFB53C', [0, -0.291, 0], [0, -0.12, 0], 0.149, 0.125, g);
    punch.rod('#1D3A85', [0, -0.53, 0], [0, -0.284, 0], 0.114, 0.125, g);
    punch.rod('*#FAEFAD', [0, -0.312, 0], [0, -0.286, 0], 0.143, 0.152, g);
    punch.box('#24357D', [0, -0.227, -0.129], [0.147, 0.105, 0.019], g);
    punch.print(drawFalcon, [0, -0.224, -0.14], 0.15, 0.102, g).rotation.y = Math.PI;
    for (const finger of arm.fingers) punch.ball('*#FFD267', [0, 0, -0.026], [0.033, 0.031, 0.02], finger.base);
    punch.show(0, 0.409, 0.096);
    s.tl.to(punch.pivot.scale, { x: 0.013, y: 0.013, z: 0.013, duration: 0.134 }, 0.397);
    const clench = { curl: 0.374 };
    arm.pose(clench.curl);
    s.tl.to(clench, { curl: 0.983, duration: 0.118, ease: 'power1.in', onUpdate: () => arm.pose(clench.curl, 0.012, clench.curl) }, 0.012);
    const fist = s.p(s.fit(0.963, 0.81), -0.009, -0.119);
    s.tl.to(punch.carrier.position, { x: fist.x, y: fist.y, z: fist.z, duration: 0.152, ease: 'power2.in' }, 0.109);
    s.tl.to(punch.pivot.position, { z: 0.329, x: -0.042, duration: 0.061 }, 0.243);
    s.tl.to(g.rotation, { x: 3.753, z: 1.438, duration: 0.193, ease: 'power2.out' }, 0.218);
    s.tl.to(punch.pivot.position, { x: -0.194, y: -0.338, z: -0.56, duration: 0.251 }, 0.328);
    const T = 0.3;
    s.at(0, () => {
      s.fx.sfx('mythic_charge', { volume: 0.3, rate: 1.6 });
      burst(s, {
        count: 22,
        at: F,
        ring: { radius: [0.36, 0.44], axis: 'z' },
        velocity: { radial: [-1.4, -1.25] },
        life: [0.28, 0.32],
        size: [0.05, 0.08],
        color: ['#FFF3C4', '#FBC02D', '#FF6D00'],
        shape: 'ember',
        intensity: 2.6,
      });
      s.fx.light(F, { color: '#FF9800', intensity: 5, duration: T, distance: 2 });
    });
    s.at(0.13, () =>
      burst(s, {
        count: 16,
        at: F,
        ring: { radius: [0.26, 0.32], axis: 'z' },
        velocity: { radial: [-1.7, -1.5] },
        life: [0.16, 0.18],
        size: [0.05, 0.075],
        color: ['#FFF3C4', '#FBC02D'],
        shape: 'ember',
        intensity: 3,
      }),
    );
    // the fist charges: a hot core swells where the embers converge
    const core = prop(s, new THREE.SphereGeometry(0.11, 14, 10), glowMat(s, '#FFC94A', { intensity: 3, fresnel: true }).material, F);
    core.scale.setScalar(0.001);
    s.tl.to(core.scale, { x: 1, y: 1, z: 1, duration: T, ease: 'power1.in' }, 0);
    s.drop(core, T, 0.06);
    // The charge separates from the knuckles into a falcon. Unfold the
    // primaries with a slight lag behind each shoulder, then bank away.
    const bird = miniature(s, F);
    bird.show(T, 0.821, 0.169);
    bird.carrier.scale.setScalar(s.fit(1.07, 0.759));
    bird.ball('#F77A18', [0, -0.035, 0], [0.103, 0.268, 0.108]);
    bird.ball('+#FFBD42', [0, 0.117, 0.068], [0.096, 0.108, 0.109]);
    bird.rod('#FF600B', [0.022, 0.124, 0.103], [0.107, 0.097, 0.244], 0.05, 0.008);
    for (const d of [-1, 1]) {
      bird.ball('#54221F', [d * 0.061, 0.149, 0.148], [0.021, 0.012, 0.013]).rotation.z = d * 0.25;
      const arm = new THREE.Group();
      bird.pivot.add(arm);
      arm.scale.x = d;
      arm.rotation.set(0.421, d * 0.793, -d * 0.736);
      bird.cut('#FFAC1D', [0.199, 0.066, 0], [[0, 0], [0.161, 0.133], [0.394, 0.197], [0.318, 0.022], [0.146, -0.061], [0, -0.068]], 0.051, arm);
      for (let j = 0; j < 7; j++) {
        const feather = new THREE.Group();
        arm.add(feather);
        feather.position.set(0.275 - 0.029 * j, 0.107 - j * 0.021, 0.004 * j);
        const length = 0.442 - j * 0.031;
        bird.cut(j < 2 ? '+#FFBD45' : j % 2 ? '#F9750F' : '#FFA322', [length * 0.5, 0, 0], [[0, 0.044], [length * 0.433, 0.071], [length, 0.031], [length * 0.799, -0.024], [0, -0.051]], 0.022, feather);
        feather.rotation.z = -0.73;
        s.tl.to(feather.rotation, { z: 0.336 - 0.164 * j, duration: 0.165, ease: 'back.out(1.704)' }, T + 0.044 + j * 0.012);
      }
      s.tl.to(arm.rotation, { z: 0.286 * d, y: -d * 0.221, x: 0.15, duration: 0.255, ease: 'power1.out' }, T);
      s.tl.to(arm.rotation, { z: -0.397 * d, y: d * -0.829, duration: 0.217, ease: 'power2.inOut' }, T + 0.244);
      s.tl.to(arm.rotation, { z: d * 0.67, y: d * 0.458, duration: 0.272, ease: 'sine.inOut' }, T + 0.462);
    }
    for (const j of [-1, 0, 1]) bird.rod('#FF7F11', [0, -0.188, 0], [0.119 * j, -0.393 + 0.036 * Math.abs(j), -0.086], 0.025, 0.052);
    bird.pivot.rotation.set(0, -0.53, 0.511);
    s.tl.to(bird.pivot.rotation, { x: 0.46, y: 0.31, z: -0.143, duration: 0.38, ease: 'power1.out' }, T);
    s.tl.to(bird.pivot.rotation, { z: -0.733, x: 0.712, duration: 0.271 }, 0.68);
    const B = s.p(s.fit(1.296, 0.788), s.fit(0.276, 0.424), 0.154);
    s.tl.to(bird.carrier.position, { x: B.x, y: B.y, z: B.z, duration: 0.251, ease: 'power1.out' }, T);
    s.tl.to(bird.pivot.position, { y: 0.647, x: s.fit(0.718, 0.106), z: -0.245, duration: 0.271, ease: 'power1.in' }, T + 0.383);
    s.at(T, () => {
      s.fx.sfx('mythic_punch', { volume: 0.5 });
      s.fx.hitStop(0.05);
      s.fx.fov(2.5);
      s.fx.shake(0.22);
      s.fx.shock(F, { strength: 0.022, radius: 0.35, duration: 0.4 });
      s.fx.light(F, { color: '#FFB300', intensity: 4.03, duration: 0.298, distance: 3.5 });
      sparks(s, F, { dir: s.right, cone: 0.5, count: 24, speed: [5, 9], gravity: 1, color: ['#FFF3C4', '#FBC02D'] });
      streaks(s, s.p(1.0, 0.05, 0.1), s.right, { count: 12, spread: [0.2, 0.25, 0.1], color: ['#FFE08A', '#FFFFFF'] });
      licks(s, F, { count: 10, dir: s.right, cone: 0.5, speed: [2.5, 4], size: [0.1, 0.18] });
    });
    word(s, 'FALCON PUNCH!', { t: T + 0.04, fill: '#FBC02D', stroke: '#0D1B4C', italic: true, skew: -0.2, w: 1.7, hold: 0.42, halo: '#FF6D00' });
  },

  // Jinx — a shark-nosed Fishbones rocket zig-zags in behind the slab and pops into pink-and-blue confetti and a spray-painted grin.
  jinx: (s) => {
    const rocket = s.fx.add(new THREE.Group());
    const body = new THREE.CylinderGeometry(0.05, 0.055, 0.3, 12);
    body.rotateX(Math.PI / 2);
    prop(s, body, solidMat(s, '#EC407A', { metal: 0.3, rough: 0.35 }), undefined, rocket);
    const nose = new THREE.ConeGeometry(0.05, 0.12, 12);
    nose.rotateX(Math.PI / 2);
    prop(s, nose, solidMat(s, '#29B6F6', { metal: 0.3, rough: 0.3, emissive: '#29B6F6', emissiveIntensity: 0.3 }), [0, 0, 0.21], rocket);
    const finMat = solidMat(s, '#7E57C2', { metal: 0.2, rough: 0.5 });
    prop(s, new THREE.BoxGeometry(0.17, 0.012, 0.07), finMat, [0, 0, -0.13], rocket);
    prop(s, new THREE.BoxGeometry(0.012, 0.17, 0.07), finMat, [0, 0, -0.13], rocket);
    const fish = parts(s, rocket);
    rocket.scale.setScalar(s.fit(2.321, 1.946));
    fish.ring('#FDC74A', [0, 0, -0.081], 0.053, 0.008);
    fish.ring('*#252748', [0, 0, 0.038], 0.053, 0.008);
    fish.rod('*#65539A', [0, 0, -0.129], [0, 0, -0.2], 0.037, 0.064);
    const jet = fish.rod('+#F9976B', [0, 0, -0.19], [0, 0, -0.329], 0.039, 0.002);
    s.tl.to(jet.scale, { y: 1.389, duration: 0.029, repeat: 9, yoyo: true }, 0);
    fish.cut('#3F3A77', [0, 0.069, -0.086], [[-0.053, -0.037], [0.063, -0.043], [-0.059, 0.061]], 0.016).rotation.y = -Math.PI / 2;
    fish.ball('*#38BCEA', [0, 0.036, 0.137], [0.071, 0.055, 0.117]);
    const jaw = new THREE.Group();
    rocket.add(jaw);
    jaw.position.set(0, -0.021, 0.062);
    fish.ball('#6CCAEE', [0, -0.012, 0.089], [0.069, 0.025, 0.102], jaw);
    for (const d of [-1, 1]) {
      fish.ball('#161938', [d * 0.058, 0.051, 0.114], [0.016, 0.031, 0.027]);
      fish.ball('+#FD3C9C', [d * 0.072, 0.052, 0.117], [0.007, 0.018, 0.015]);
      for (let j = 0; j < 5; j++) {
        const x = d * (0.057 - j * 0.005);
        const z = 0.121 + j * 0.029;
        fish.rod('#FFF3D1', [x, 0.02, z], [x, -0.016, z], 0.014, 0.001);
        fish.rod('#FFF3D1', [x, 0, z - 0.076], [x, 0.031, z - 0.076], 0.013, 0.001, jaw);
      }
    }
    jaw.rotation.x = 0.12;
    s.tl.to(jaw.rotation, { x: 0.584, duration: 0.145, ease: 'power2.out', repeat: 1, yoyo: true }, 0);
    const P0 = s.p(s.fit(-1.803, -1.154), 1.326, -0.073);
    const P1 = s.p(-0.783, 0.754, -0.105);
    const P2 = s.p(0.681, 1.093, -0.244);
    rocket.position.copy(P0);
    rocket.lookAt(P1);
    fly(s, rocket, { from: P0, to: P1, t: 0, dur: 0.16, ease: 'none', trail: { color: '#EC407A', width: 0.07, length: 14, intensity: 2 } });
    s.at(0.16, () => {
      rocket.lookAt(P2);
      smoke(s, P1, { count: 3, color: ['#F8BBD0', '#B39DDB'], size: [0.08, 0.14] });
    });
    fly(s, rocket, { from: P1, to: P2, t: 0.16, dur: 0.14, ease: 'power1.in', trail: { color: '#29B6F6', width: 0.07, length: 14, intensity: 2 } });
    s.drop(rocket, 0.3, 0.02);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.4 }));
    // A loose paint can catches the recoil. Track the spray at the nozzle.
    const paint = miniature(s, s.p(-s.fit(1.121, 0.929), -0.569, 0.144));
    paint.rod('#B62D77', [0, -0.23, 0], [0, 0.199, 0], 0.137);
    paint.rod('*#3D405C', [0, 0.198, 0], [0, 0.246, 0], 0.142, 0.076);
    for (const y of [-0.23, 0.199]) paint.ring('*#E6E0D3', [0, y, 0], 0.135, 0.012).rotation.x = Math.PI / 2;
    paint.box('#C2FFFF', [0, 0.274, 0], [0.066, 0.081, 0.069]);
    const nozzle = paint.rod('#343858', [0.022, 0.281, 0], [0.057, 0.281, 0], 0.02);
    paint.print(drawGraffiti, [0, 0, 0.141], 0.241, 0.244);
    paint.pivot.rotation.set(0.22, -0.134, 1.883);
    paint.show(0.273, 0.891, 0.164);
    s.tl.to(paint.pivot.rotation, { z: -0.624, duration: 0.258, ease: 'back.out(1.25)' }, 0.284);
    s.tl.to(paint.pivot.position, { y: 0.862, duration: 0.321, ease: 'power1.out' }, 0.269);
    s.tl.to(paint.pivot.position, { y: 0, duration: 0.247, ease: 'power1.in' }, 0.602);
    s.tl.to(paint.pivot.rotation, { z: 0.158, y: 0.33, duration: 0.251, ease: 'power2.in' }, 0.591);
    for (let j = 0; j < 6; j++) s.at(0.471 + j * 0.03, () => {
      const source = nozzle.getWorldPosition(new THREE.Vector3());
      const target = s.p(-0.457, 1.237 + Math.sin(j * 1.6) * 0.19, -0.32);
      burst(s, { at: source, count: 8, velocity: { dir: target.sub(source).normalize(), cone: 0.142, speed: [3.7, 5.2] },
        size: [0.023, 0.051], life: [0.171, 0.237], color: ['#39C5F8', '#93D9F6', '#1A99CE'], shape: 'dot', drag: 0.71, gravity: 0.384, blend: 'alpha' });
    });
    s.at(0.3, () => {
      s.fx.sfx('mythic_explosion', { volume: 0.38, rate: 1.35 });
      s.fx.sphere(P2, { radius: 0.42, color: '#EC407A', duration: 0.4, intensity: 3 });
      flakes(s, P2, { shape: 'square', color: ['#EC407A', '#29B6F6', '#F8BBD0', '#7E57C2'], count: 30, spread: 0.12, speed: [1.5, 3.2], cone: Math.PI, gravity: 2.4, size: [0.03, 0.055] });
      sparks(s, P2, { count: 14, color: ['#B3E5FC', '#29B6F6', '#FFFFFF'] });
      s.fx.light(P2, { color: '#FF5FA2', intensity: 5.9, duration: 0.4, distance: 3.5 });
      s.fx.shake(0.15);
    });
    emblem(s, drawGraffiti, { t: 0.33, at: s.p(0.754, 1.077, -0.48), w: s.fit(1.223, 1.043), blend: 'alpha', hold: 0.45, drift: 1.06, pop: 0.14 });
  },

  // Joker (P5) — "Persona!": the white mask is torn off in a burst of blue flame, then the red calling card flicks in and sticks.
  'joker-p5': (s) => {
    const M = s.p(s.fit(-0.967, -0.793), 0.457, 0.306);
    const g = facingGroup(s, M);
    const pose = s.fx.add(new THREE.Group(), g);
    const mask = prop(s, maskGeo(), solidMat(s, '#F4F4F2', { metal: 0.113, rough: 0.319,
      emissive: '#FDFBFA', emissiveIntensity: 0.726 }), undefined, pose);
    const trim = parts(s, mask);
    mask.scale.setScalar(1.937);
    for (const sign of [-1, 1]) {
      const ring = trim.ring('#101014', [sign * 0.096, 0.003, 0.012], 0.039, 0.006);
      ring.scale.set(1.51, 0.733, 0.773);
      ring.rotation.z = -sign * 0.18;
      const brow = trim.cut('#18171A', [sign * 0.171, 0.029, 0.014],
        [[0.119, 0.029], [0.226, 0.064], [0.166, 0.011], [0.152, -0.014]], 0.003);
      brow.scale.x = sign;
    }
    const glove = hand(s, pose, '#A60923', '#D93335');
    glove.root.position.set(-0.237, -0.218, 0.023);
    glove.root.rotation.set(0.081, 2.845, 0.471, 'ZXY');
    const lift = { grip: 0.012 };
    const clasp = () => glove.pose([lift.grip, lift.grip + 0.043, 0.832, 0.944], 0.079, 0.69);
    clasp();
    s.tl.to(lift, { grip: 0.527, duration: 0.116, ease: 'power2.in', onUpdate: clasp }, 0.028);
    popIn(s, g, 0, 0.105, s.fit(1.107, 0.906), 'back.out(1.362)');
    const fromFace = s.onSlab(-0.02, 0.285, 0.187);
    g.position.copy(fromFace);
    s.tl.to(g.position, { x: M.x, y: M.y, z: M.z, duration: 0.179, ease: 'power2.out' }, 0.123);
    s.tl.to(pose.rotation, { z: 0.466, y: 0.47, duration: 0.19, ease: 'back.out(1.62)' }, 0.122);
    s.tl.to(lift, { grip: 0.031, duration: 0.101, ease: 'power2.out', onUpdate: clasp }, 0.312);
    s.tl.to(glove.root.position, { y: -0.702, x: -0.362, duration: 0.177, ease: 'power1.in' }, 0.311);
    s.tl.to(mask.position, { x: 0.364, y: 0.653, duration: 0.273, ease: 'power1.out' }, 0.32);
    s.tl.to(mask.rotation, { x: 3.066, y: 1.197, z: 3.892, duration: 0.273, ease: 'power1.inOut' }, 0.32);
    s.drop(g, 0.421, 0.159);
    s.at(0.231, () => {
      s.fx.sfx('clash_crack', { volume: 0.3, rate: 1.25 });
      licks(s, M, { count: 26, color: ['#E3F2FF', '#6FA8FF', '#2142FF'], spread: [0.25, 0.05, 0.05], cone: 0.8, speed: [1.2, 2.6], size: [0.12, 0.22], life: [0.25, 0.45] });
      embers(s, M, { count: 14, color: ['#BBDEFB', '#448AFF'], spread: 0.3 });
      s.fx.burst({ count: 8, at: M, velocity: { dir: [0, 1, 0], cone: 1, speed: [1, 2] }, life: [0.5, 0.8], size: [0.02, 0.035], color: '#8B0010', gravity: 6, drag: 0.5, shape: 'dot', blend: 'alpha', intensity: 1 });
      s.fx.light(M, { color: '#4D7CFF', intensity: 12, duration: 0.4, distance: 3 });
      s.fx.fov(2);
      s.fx.shake(0.14);
    });
    // The calling card is held by a real pin. Keep its three axes on
    // the moving glass after the throw, even while the slab is recoiling.
    const from = s.p(s.fit(1.814, 1.217), -0.991, 0.345);
    const stick = s.onSlab(0.473, -0.445, 0.151);
    const card = sprite(s, { draw: drawCallingCard, w: 0.783, aspect: 0.62, at: from, blend: 'alpha', billboard: false });
    card.obj.quaternion.copy(s.fx.camera.quaternion);
    const ink = parts(s, card.mesh);
    const pin = s.fx.add(new THREE.Group(), card.mesh);
    pin.position.set(-0.219, 0.194, 0.015);
    ink.rod('*#B5C9CD', [0, 0, -0.057], [0, 0, 0.14], 0.005, 0.017, pin);
    ink.ball('#120E12', [0, 0, 0.136], [0.058, 0.058, 0.024], pin);
    ink.rod('#FFF9F2', [-0.029, 0.011, 0.16], [0.031, 0.011, 0.16], 0.011, 0.011, pin);
    popIn(s, pin, 0.463, 0.074, 1.066);
    const latch = { u: 0 };
    const poseAt = () => {
      s.onSlab(0.473, -0.445, 0.151, stick);
      card.obj.position.lerpVectors(from, stick, latch.u);
      card.obj.quaternion.slerpQuaternions(s.fx.camera.quaternion, s.ctx.slab.group.quaternion, latch.u);
    };
    s.tl.to(latch, { u: 1, duration: 0.172, ease: 'power2.out', onUpdate: poseAt }, 0.348);
    s.tl.to(latch, { u: 1, duration: 0.627, onUpdate: poseAt }, 0.52);
    s.tl.fromTo(card.mesh.rotation, { z: 4.125, y: -1.12 }, { z: -0.272, y: 0, duration: 0.169, ease: 'power2.out', immediateRender: false }, 0.348);
    s.tl.fromTo(card.obj.scale, { x: 0.001, y: 0.001, z: 1 }, { x: 1.146, y: 1.146, z: 1, duration: 0.17, ease: 'power1.out' }, 0.35);
    s.tl.to(card.obj.scale, { x: 1, y: 1, duration: 0.14, ease: 'elastic.out(1.05,0.51)' }, 0.52);
    s.at(0.36, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.3 }));
    s.at(0.52, () => {
      glint(s, pin.getWorldPosition(new THREE.Vector3()), { size: 0.24 });
      sparks(s, stick, { count: 6, speed: [1, 2.2], color: ['#FFFFFF', '#FF5252'] });
      s.fx.shake(0.06);
    });
    s.drop(card.obj, 0.95, 0.2);
  },

  // Lady Maria — the Astral Clocktower's face looms behind; Rakuyo splits into two blades that cross above the slab and ignite with her blood.
  'lady-maria': (s) => {
    emblem(s, drawClock, { at: s.p(0, 0.05, -0.45), w: 2.7, px: 384, blend: 'add', opacity: 0.45, hold: 0.6, pop: 0.25, ease: 'power2.out', spin: -0.12 });
    const hands = facingGroup(s, s.p(0, 0.05, -0.42));
    const handMat = solidMat(s, '#C9CED6', { metal: 0.9, rough: 0.3, emissive: '#9DB4FF', emissiveIntensity: 0.35 });
    const hourG = new THREE.BoxGeometry(0.042, 0.984, 0.012);
    hourG.translate(0, 0.492, 0);
    const minG = new THREE.BoxGeometry(0.026, 1.154, 0.016);
    minG.translate(0, 0.577, 0);
    const hour = prop(s, hourG, handMat, undefined, hands);
    const minute = prop(s, minG, handMat, undefined, hands);
    const brass = parts(s, hands);
    for (const [pointer, length] of [[hour, 0.934], [minute, 1.095]] as const) {
      brass.box('*#C59959', [0, length, 0.021], [0.099, 0.099, 0.021], pointer).rotation.z = Math.PI / 4;
      brass.ring('*#EAD299', [0, length, 0.043], 0.081, 0.011, pointer);
      brass.rod('*#C79E5A', [0, 0.22, 0.021], [0, length - 0.052, 0.021], 0.048, 0.013, pointer);
    }
    popIn(s, hands, 0, 0.2, 1, 'power2.out');
    // the hands race round to midnight
    s.tl.fromTo(minute.rotation, { z: TAU * 1.25 }, { z: 0, duration: 0.7, ease: 'power2.inOut' }, 0);
    s.tl.fromTo(hour.rotation, { z: 1.0 }, { z: 0, duration: 0.7, ease: 'power2.inOut' }, 0);
    s.drop(hands, 0.85, 0.2);
    s.at(0, () => s.fx.sfx('mythic_timestop', { volume: 0.25, rate: 1.3 }));
    // The two grips meet at a collar. Unlock, split the weapon, cross
    // above the portrait and pull the burning edges apart at midnight.
    const X = s.p(0, 1.072, -0.216);
    const steel = solidMat(s, '#D7DCE3', { metal: 0.794, rough: 0.221, emissive: '#DC7E76', emissiveIntensity: 0.437 });
    const mount = facingGroup(s, X);
    const knives = [1, -1].map((sign, i) => {
      const L = i ? 0.842 : 1.196;
      const arm = s.fx.add(new THREE.Group(), mount);
      const hilt = s.fx.add(new THREE.Group(), arm);
      arm.scale.x = sign;
      const m = parts(s, hilt);
      const blade = prop(s, shapeGeo([[0, -0.037], [0.07, -0.032], [0.61 * L, -0.024], [0.821 * L, 0],
        [L, 0.143], [0.78 * L, 0.084], [L * 0.498, 0.055], [0.023, 0.044]], 0.026, 0.003), steel, [0.316 + L / 2, 0.053, 0], hilt);
      m.rod('#F0D8D1', [0.324, -0.031, 0.022], [0.302 + L * 0.772, 0.005, 0.021], 0.012, 0.005);
      m.rod('#402329', [0, 0, 0], [0.317, 0, 0], 0.039);
      m.rod('*#A28057', [0.007, 0, 0], [0.068, 0, 0], 0.052);
      m.rod('*#B99976', [0.303, -0.128, 0], [0.303, 0.134, 0], 0.018);
      m.rod('*#B99976', [0.303, -0.124, 0], [0.206, -0.077, 0], 0.021, 0.011);
      m.rod('*#B99976', [0.303, 0.128, 0], [0.209, 0.091, 0], 0.018, 0.009);
      for (let k = 0; k < 4; k++) m.ring('*#89725F', [0.108 + k * 0.045, 0, 0], 0.042, 0.006).rotation.y = 1.401;
      const width = s.fit(1, 0.865);
      hilt.scale.setScalar(width);
      const t = 0.131 + i * 0.033;
      const tip = s.fx.add(new THREE.Group(), hilt);
      tip.position.set(L + 0.32, 0.139, 0);
      const angle = 0.717 + i * 0.116;
      const to = 0.317 + 0.579 * L;
      const y = Math.sin(angle) * to * width;
      s.tl.to(arm.position, { x: -sign * s.fit(1.153, 0.871), y: -1.468, z: (i ? -1 : 1) * 0.093,
        duration: 0.189, ease: 'power2.out' }, t);
      s.tl.to(hilt.rotation, { z: 1.63 + i * 0.027, duration: 0.193, ease: 'power2.out' }, t);
      s.tl.to(arm.position, { x: -sign * Math.cos(angle) * to * width, y: -y, duration: 0.197 - i * 0.025, ease: 'power2.in' }, t + 0.19);
      s.tl.to(hilt.rotation, { z: angle, duration: 0.196 - i * 0.025, ease: 'power1.in' }, t + 0.19);
      s.tl.to(arm.position, { x: -sign * s.fit(1.016, 0.807), y: -1.471, duration: 0.219, ease: 'power2.out' }, 0.694);
      s.tl.to(hilt.rotation, { z: 1.671, duration: 0.219, ease: 'power1.out' }, 0.694);
      let stop: ((fade?: number) => void) | undefined;
      s.at(0.344, () => { stop = s.fx.trail(tip, { color: '#E42142', width: 0.057, length: 10, intensity: 1.473 }); });
      s.at(0.88, () => stop?.(0.127));
      return blade;
    });
    popIn(s, mount, 0, 0.132, 1, 'power2.out');
    s.at(0.132, () => {
      glint(s, X, { color: '#FFF7DA', size: 0.215 });
      s.fx.sfx('mythic_sword_draw', { volume: 0.37 });
    });
    s.at(0.529, () => {
      sparks(s, X, { count: 16, color: ['#FFFFFF', '#FFC9D2'] });
      glint(s, X, { size: 0.312 });
      s.fx.shake(0.095);
    });
    s.tl.to(steel.emissive, { r: 0.884, g: 0.026, b: 0.047, duration: 0.147 }, 0.41);
    s.tl.to(steel, { emissiveIntensity: 1.661, duration: 0.116, ease: 'power2.in' }, 0.516);
    for (let i = 0; i < 6; i++) s.at(0.561 + i * 0.052, () => {
      for (const blade of knives) {
        const at = blade.localToWorld(new THREE.Vector3(i * 0.155 - 0.351, 0.027, 0));
        licks(s, at, { count: 5, color: ['#FFB3BE', '#E0213F', '#7A0A1E'], size: [0.096, 0.147], speed: [0.612, 1.294] });
      }
    });
    s.drop(mount, 0.943, 0.174);
    s.at(0.563, () => {
      flakes(s, X, { shape: 'dot', color: ['#7A0A1E', '#B0122E'], count: 10, spread: 0.3, speed: [0.5, 1.5], gravity: 5, size: [0.02, 0.035] });
      s.fx.light(X, { color: '#E0213F', intensity: 11, duration: 0.5, distance: 3 });
      s.fx.fov(1.5);
      s.fx.shake(0.1);
    });
  },

  // Ridley — leathery wings unfurl behind the slab, plasma breath rains three fireballs on the disc, the barbed tail lashes past.
  ridley: (s) => {
    for (const side of [-1, 1]) {
      const root = facingGroup(s, s.p(side * 0.22, 0.231, -0.544));
      root.scale.x = side * s.fit(1.054, 0.847);
      const hinge = new THREE.Group();
      root.add(hinge);
      const bones = parts(s, hinge);
      bones.rod('*#514557', [0, 0, 0], [0.26, 0.44, 0.081], 0.113, 0.062);
      bones.rod('*#A39A82', [0.26, 0.44, 0.081], [0.459, 0.85, 0.028], 0.061, 0.047);
      const wrist = new THREE.Group();
      wrist.position.set(0.459, 0.85, 0.028);
      hinge.add(wrist);
      bones.ball('#56475A', [0, 0, 0], [0.089, 0.082, 0.094], wrist);
      bones.rod('*#E2CEAC', [0, 0, 0], [-0.037, 0.21, 0.079], 0.044, 0, wrist);
      const wing = webbedWing(s, wrist, [
        [-0.45, -1.096, 0.004], [0.161, -1.397, -0.145], [0.787, -1.166, -0.168],
        [1.223, -0.547, -0.075], [1.297, 0.282, 0.09],
      ], '#321C35', '#AA1D38', '*#B29887');
      popIn(s, hinge, 0, 0.189);
      hinge.rotation.z = -0.65;
      s.tl.to(hinge.rotation, { z: 0.173, duration: 0.284, ease: 'power3.out' }, 0);
      s.tl.to(hinge.rotation, { z: -0.229, duration: 0.173, ease: 'power2.in' }, 0.284);
      s.tl.to(hinge.rotation, { z: 0.086, duration: 0.208, ease: 'power2.out' }, 0.457);
      s.tl.to(hinge.rotation, { z: -0.714, duration: 0.272, ease: 'power2.in' }, 0.774);
      s.tl.to(wing.pose, { spread: 1, thrust: 0.08, duration: 0.271, ease: 'power2.out', onUpdate: wing.update }, 0);
      s.tl.to(wing.pose, { spread: 0.859, thrust: 0.537, duration: 0.171, ease: 'sine.in', onUpdate: wing.update }, 0.276);
      s.tl.to(wing.pose, { spread: 1, thrust: -0.31, duration: 0.262, ease: 'sine.out', onUpdate: wing.update }, 0.447);
      s.tl.to(wing.pose, { spread: 0.281, thrust: 0.247, duration: 0.261, ease: 'sine.in', onUpdate: wing.update }, 0.776);
      s.drop(root, 0.863, 0.207);
    }
    const head = miniature(s, s.p(0.123, 1.09, -0.123));
    head.rod('#574953', [0.117, -0.438, -0.24], [0.079, 0.032, 0], 0.135, 0.105);
    head.ball('*#76647B', [0.042, 0.073, 0], [0.165, 0.135, 0.136]);
    head.cut('*#8B718A', [-0.082, 0.092, 0], [[-0.448, -0.041], [-0.32, 0.079], [-0.169, 0.127], [0.009, 0.182], [0.328, 0.256], [0.106, 0.071], [0.15, -0.019], [-0.076, 0.024], [-0.381, 0]], 0.126);
    const jaw = new THREE.Group();
    head.pivot.add(jaw);
    head.rod('#766470', [0.036, -0.009, 0], [-0.422, -0.037, 0], 0.069, 0.017, jaw);
    head.rod('#C93546', [-0.036, 0.017, 0], [-0.394, -0.022, 0], 0.051, 0.007, jaw);
    for (const side of [-1, 1]) {
      head.ball('#211331', [-0.106, 0.114, side * 0.082], [0.078, 0.05, 0.035]).rotation.z = 0.4;
      head.ball('+#FFCD35', [-0.121, 0.108, side * 0.109], [0.045, 0.021, 0.013]).rotation.z = 0.4;
      head.rod('*#A59176', [0.031, 0.122, side * 0.074], [0.337, 0.27, side * 0.202], 0.058, 0.003);
      for (let j = 0; j < 5; j++) {
        const x = -0.159 - j * 0.052;
        head.rod('#F0E3CA', [x, 0.031, side * 0.062], [x + 0.014, -0.036 - (j % 2) * 0.028, side * 0.043], 0.021, 0.001);
        head.rod('#ECD4BB', [x - 0.02, -0.027, side * 0.017], [x - 0.041, 0.033, side * 0.015], 0.014, 0.001, jaw);
      }
    }
    const throat = head.ball('+#FF8929', [-0.196, -0.04, 0], [0.009, 0.009, 0.009]);
    head.show(0.077, 0.757);
    head.pivot.rotation.set(0.141, 0.371, 0.24, 'ZYX');
    s.tl.to(head.pivot.rotation, { y: 1.961, z: 0.274, duration: 0.154, ease: 'sine.inOut' }, 0.3);
    s.tl.to(head.pivot.rotation, { y: 0.104, z: 0.33, duration: 0.139, ease: 'sine.inOut' }, 0.457);
    s.at(0, () => s.fx.sfx('mythic_wings', { volume: 0.5 }));
    s.at(0.36, () => {
      for (const x of [-1.5, 1.5]) motes(s, s.p(x, 0.95, -0.38), { count: 8, spread: 0.25, color: ['#B388FF', '#FF7043'], speed: [0.3, 0.9] });
    });
    // Sample the jaw in world space at each release, after the neck has turned.
    [floorPt(s, -0.82, 0.38, 0.05), floorPt(s, 0.86, 0.22, 0.05), floorPt(s, -0.5, -0.45, 0.05)].forEach((tg, i) => {
      const ball = prop(s, new THREE.SphereGeometry(0.079, 12, 10), glowMat(s, '#FF9926', { intensity: 3.2 }).material);
      const t = 0.298 + i * 0.145;
      s.tl.to(jaw.rotation, { z: 0.694, duration: 0.078, ease: 'sine.inOut' }, t - 0.078);
      s.tl.to(jaw.rotation, { z: 0.119, duration: 0.065 }, t);
      s.tl.to(throat.scale, { x: 0.097, y: 0.067, z: 0.089, duration: 0.069, ease: 'power2.in' }, t - 0.069);
      s.tl.to(throat.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.036 }, t);
      ball.visible = false;
      const mouth = new THREE.Vector3();
      const f = { p: 0 };
      let stop: (() => void) | undefined;
      s.at(t, () => {
        throat.getWorldPosition(mouth);
        ball.position.copy(mouth);
        ball.visible = true;
        stop = s.fx.trail(ball, { color: '#FF643B', width: 0.098, length: 10, intensity: 2.42 });
      });
      s.tl.to(f, { p: 1, duration: 0.175, ease: 'power1.in',
        onUpdate: () => {
          ball.position.lerpVectors(mouth, tg, f.p).addScaledVector(s.right, Math.sin(Math.PI * f.p) * (i % 2 ? 0.686 : -0.627));
        },
        onComplete: () => {
          stop?.();
          licks(s, tg, { count: 9, color: ['#FFE0B2', '#FF7043', '#7B1FA2'], cone: 0.7, speed: [0.8, 1.8], size: [0.1, 0.18] });
          sparks(s, tg, { count: 7, color: ['#FFE0B2', '#FF7043'] });
          s.fx.shockwave(tg, { radius: 0.38, color: '#FF7043', duration: 0.32, facing: 'y', thickness: 0.12 });
          s.fx.light(tg, { color: '#FF7043', intensity: 8, duration: 0.25, distance: 2.5 });
          if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.3, rate: 1.5 });
        },
      }, t);
      s.drop(ball, t + 0.175, 0.02);
    });
    // The stinger leads a wave back towards the root of the armoured tail.
    const lash = miniature(s, s.p(0, -0.745, 0.116));
    const spine = strand(s, lash.pivot, solidMat(s, '#675474', { metal: 0.54, emissive: '#251533' }), 20);
    const plates = spine.pts.map((_, i) => {
      const r = 0.072 - 0.002 * i;
      const plate = lash.ball(i % 3 === 0 ? '*#AB917B' : '*#685770', [0, 0, 0], [r * 1.18, r, r]);
      if (i % 3 === 1) lash.rod('#CFB99F', [0, 0.5, 0], [-0.731, 2.163, 0], 0.52, 0.012, plate);
      return plate;
    });
    const dart = lash.cut('*#D8C6AE', [0, 0, 0], [[0, 0], [-0.098, 0.132], [0.252, 0], [-0.098, -0.132]], 0.06);
    const whip = { x: 0 };
    const reach = s.fit(1.569, 1.191);
    lash.show(0.487, 0.937, 0.133);
    s.tl.to(whip, { x: 1, duration: 0.418, ease: 'sine.inOut', onUpdate: () => {
      spine.pts.forEach((v, i) => {
        const a = i / 20;
        const t = whip.x + (a - 1) * 0.232;
        v.set(-0.383 * (1 - a) + reach * (2 * t - 1) * a, 0.196 * Math.sin(t * 7.16 + a * 5.313) - 0.059, -0.644 + 0.876 * a);
        plates[i]!.position.copy(v);
      });
      spine.bend(0.029);
      dart.position.copy(spine.pts[20]!);
      dart.rotation.z = Math.cos(whip.x * 7.16 + 5.313) * 0.493;
      dart.position.x += 0.093;
    } }, 0.498);
  },

  // Scorpion — "GET OVER HERE!": the rope-dart kunai spears in beside the slab, holds taut, then yanks back in a gout of hellfire.
  scorpion: (s) => {
    const kunai = s.fx.add(new THREE.Group());
    kunai.quaternion.copy(s.fx.camera.quaternion);
    const steel = solidMat(s, '#C9CDD3', { metal: 0.81, rough: 0.26, emissive: '#907358', emissiveIntensity: 0.6 });
    prop(
      s,
      shapeGeo(
        [
          [0, 0],
          [0.07, 0.036],
          [0.2, 0],
          [0.07, -0.036],
        ],
        0.012,
        0.004,
      ),
      steel,
      [0.1, 0, 0],
      kunai,
    );
    prop(s, new THREE.BoxGeometry(0.1, 0.022, 0.018), solidMat(s, '#2A2A2A', { metal: 0.2, rough: 0.8 }), [-0.05, 0, 0], kunai);
    const ring = prop(s, new THREE.TorusGeometry(0.024, 0.006, 6, 14), steel, [-0.125, 0, 0], kunai);
    const fittings = parts(s, kunai);
    for (const sign of [-1, 1]) {
      fittings.cut('*#D09336', [0.061, 0.031 * sign, 0], [[0.003, sign * 0.063], [0.12, sign * 0.022], [0.061, 0], [0.041, sign * 0.028]], 0.012);
      fittings.rod('*#EFD080', [0, 0, sign * 0.009], [0.185, 0, sign * 0.009], 0.007, 0.003);
    }
    for (let j = 0; j < 5; j++) fittings.ring('#AA3A20', [-0.017 * j - 0.011, 0, 0], 0.015, 0.0048).rotation.y = Math.PI / 2;
    const k = s.fit(2.27, 1.838);
    kunai.scale.setScalar(k);
    const chain = s.fx.add(new THREE.Group());
    const links = parts(s, chain);
    const n = 23;
    const geo = new THREE.TorusGeometry(0.034, 0.011, 6, 12);
    const eyes = Array.from({ length: n }, (_, j) => links.part(geo, j % 4 === 1 ? '*#D18E3C' : '*#857F7B', [0, 0, 0]));
    const cord = strand(s, chain, solidMat(s, '#DA5421', { metal: 0.36, rough: 0.44, emissive: '#FF6434', emissiveIntensity: 1.259 }), n);
    const A = s.p(-2.622, 0.512, 0.35);
    const G = new THREE.Vector3();
    const tipW = new THREE.Vector3();
    const ringW = new THREE.Vector3();
    const delta = new THREE.Vector3();
    const control = { reach: 0, tension: 0, phase: 0 };
    const xAxis = new THREE.Vector3(1, 0, 0);
    // Keep the tip embedded in the moving bevel until the chain pulls free.
    const follow = () => {
      s.onSlab(-0.455, 0.129, 0.114, tipW);
      const angle = 0.012 + 0.047 * Math.sin(control.phase) * control.tension;
      kunai.quaternion.copy(s.fx.camera.quaternion);
      kunai.rotateZ(angle);
      G.set(-0.2 * k, 0, 0).applyQuaternion(kunai.quaternion).add(tipW);
      kunai.position.lerpVectors(A, G, control.reach);
      ring.getWorldPosition(ringW);
      const sag = 0.473 * (1 - control.tension);
      for (let i = 0; i <= n; i++) {
        const f = i / n;
        const wave = 0.09 * Math.sin(f * 14.19 + control.phase) * (1 - control.tension * 0.85);
        const pt = cord.pts[i]!.lerpVectors(ringW, A, f);
        pt.addScaledVector(s.up, (wave - sag) * Math.sin(f * Math.PI));
        if (i === 0) continue;
        const prev = cord.pts[i - 1]!;
        const eye = eyes[i - 1]!;
        eye.position.lerpVectors(prev, pt, 0.5);
        const len = delta.subVectors(prev, pt).length();
        eye.scale.set(len * 19.65, 1, 1);
        eye.quaternion.setFromUnitVectors(xAxis, delta.normalize());
        eye.rotateX(i % 2 ? 0.718 : -0.75);
      }
      cord.bend(0.009);
    };
    follow();
    const un = s.fx.onUpdate(follow);
    s.tl.to(control, { reach: 1, duration: 0.1, ease: 'power1.in' }, 0);
    s.tl.to(control, { tension: 1, duration: 0.278, ease: 'power2.out' }, 0.095);
    s.tl.to(control, { phase: 27, duration: 0.56, ease: 'none' }, 0);
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.5 }));
    s.at(0.1, () => {
      follow();
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.3 });
      sparks(s, tipW, { count: 14, dir: s.right.clone().negate(), cone: 0.9 });
      glint(s, tipW, { size: 0.24 });
      s.fx.hitStop(0.04);
      s.fx.shake(0.12);
    });
    s.at(0.314, () => sparks(s, ringW, { count: 6, speed: [0.711, 1.36], color: ['#FFAC42', '#FF6929'] }));
    word(s, 'GET OVER HERE!', { t: 0.14, fill: '#F2C200', stroke: '#1A1A1A', italic: true, skew: -0.12, w: 1.6, hold: 0.42, halo: '#FF4A1A' });
    // ...and the yank
    s.tl.to(control, { reach: 0, duration: 0.14, ease: 'power2.in' }, 0.42);
    s.at(0.42, () => {
      licks(s, tipW, { count: 16, color: ['#FFF3B0', '#FFB000', '#FF4A1A'], cone: 0.8, speed: [1, 2.2], size: [0.12, 0.2] });
      embers(s, tipW, { count: 10, color: ['#FFD54F', '#FF4A1A'] });
      s.fx.light(tipW, { color: '#FF8A1A', intensity: 9, duration: 0.35, distance: 2.5 });
    });
    s.drop(kunai, 0.56, 0.02);
    s.drop(chain, 0.56, 0.02);
    s.at(0.6, () => un());
  },

  // Sol Badguy — Gun Flame races round the rim of the disc, Volcanic Viper rips upward with the Fireseal: LET'S ROCK!
  'sol-badguy': (s) => {
    s.at(0, () => {
      s.fx.sfx('vfx_impact', { volume: 0.35, rate: 1.35 });
      s.fx.shake(0.1);
    });
    for (let i = 0; i < 5; i++) {
      const phi = -1.0 + i * 0.4;
      const P = floorPt(s, Math.cos(phi) * 0.876, Math.sin(phi) * 0.876, 0);
      s.at(i * 0.045, () => {
        s.fx.pillar(P, { radius: 0.11 + i * 0.012, height: 0.7 + i * 0.1, duration: 0.34, color: '#FF6A1A', intensity: 3.2, swirl: 1.4 });
        licks(s, P, { count: 6, spread: 0.08, speed: [1.2, 2.4], size: [0.1, 0.18] });
        sparks(s, P, { count: 4, color: ['#FFF1C4', '#FF9A3C'] });
        if (i === 2) s.fx.light(P.clone().setY(P.y + 0.4), { color: '#FF6A1A', intensity: 10, duration: 0.4, distance: 3 });
      });
    }
    // Volcanic Viper on the left
    s.at(0.3, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 0.9 });
      s.fx.slash(s.p(-0.8, 0.3, 0.05), { facing: 'camera', angle: 1.3, length: 1.9, width: 0.093, curve: -0.313, color: '#FF5A1F', intensity: 4.5, duration: 0.34 });
      s.fx.stream({
        count: 0,
        rate: 140,
        duration: 0.2,
        at: s.p(-0.78, -0.3, 0.05),
        spread: [0.08, 0.3, 0.05],
        velocity: { dir: [0, 1, 0], cone: 0.25, speed: [2.2, 3.6] },
        life: [0.22, 0.34],
        size: [0.1, 0.17],
        endScale: 0.4,
        color: FIRE,
        gravity: -1,
        drag: 1.2,
        shape: 'smoke',
        stretch: 0.25,
        intensity: [1.4, 2.1],
      });
      s.fx.light(s.p(-0.8, 0.6, 0.2), { color: '#FF5A1F', intensity: 10, duration: 0.4, distance: 3 });
    });
    const x = s.fit(-1.082, -0.848);
    const swordFrom = s.p(x - 0.121, -0.916, 0.171);
    const sword = facingGroup(s, swordFrom);
    const inner = new THREE.Group();
    sword.add(inner);
    inner.rotation.order = 'ZYX';
    inner.rotation.z = 0.338;
    const steel = parts(s, inner);
    const blade = steel.cut('*#A79988', [0, 0.463, 0], [[-0.134, 0], [-0.134, 0.776], [-0.026, 0.941], [0.122, 0.942], [0.134, 0.236], [0.109, 0.031]], 0.114);
    steel.box('#C02618', [0.035, 0.468, 0.071], [0.127, 0.901, 0.041]);
    steel.box('*#312630', [-0.097, 0.407, 0.078], [0.073, 0.752, 0.045]);
    steel.box('+#FF4B19', [-0.129, 0.378, 0.092], [0.015, 0.695, 0.013]);
    steel.rod('*#E6BA7A', [-0.117, 0.048, 0.08], [-0.117, 0.762, 0.08], 0.012, 0.015);
    steel.box('*#A5793C', [0, 0.025, 0], [0.41, 0.091, 0.177]);
    steel.rod('#27232D', [0, -0.317, 0], [0, 0, 0], 0.04, 0.038);
    steel.ring('*#D6A360', [0, -0.319, 0], 0.054, 0.012);
    const breech = steel.box('*#463942', [0.056, 0.191, 0.102], [0.195, 0.206, 0.092]);
    steel.ring('*#FFD37A', [0, 0, 0.053], 0.072, 0.019, breech);
    steel.ball('+#FF4D05', [0, 0, 0.055], [0.042, 0.042, 0.018], breech);
    for (let i = 0; i < 6; i++) {
      const row = steel.box('*#24191F', [0.026, 0.366 + i * 0.069, 0.103], [0.122, 0.036, 0.031]);
      row.rotation.z = -0.249;
      const slot = steel.box('+#FF9E23', [0, 0, 0.018], [0.089, 0.014, 0.002], row);
      popIn(s, slot, 0.234 + i * 0.036, 0.056);
    }
    const vent = new THREE.Group();
    inner.add(vent);
    vent.position.set(0.103, 0.849, 0);
    steel.rod('*#433C39', [0, -0.065, 0], [0, 0.099, 0], 0.047, 0.065, vent);
    steel.rod('*#FFC962', [0, 0.081, 0], [0, 0.112, 0], 0.072, 0.073, vent);
    steel.rod('+#FF551D', [0, 0.112, 0], [0, 0.128, 0], 0.063, 0.052, vent);
    popIn(s, inner, 0.087, 0.156, s.fit(1.33, 1.169));
    const top = s.p(x, 0.133, 0.187);
    const drop = s.p(x + 0.161, -0.501, 0.224);
    const turn = s.ctx.sm.rig.calm ? 0 : TAU;
    s.tl.to(sword.position, { x: top.x, y: top.y, z: top.z, duration: 0.214, ease: 'power2.out' }, 0.245);
    s.tl.to(inner.rotation, { z: 0.489 + turn, y: -0.838, duration: 0.353, ease: 'power1.inOut' }, 0.208);
    s.tl.to(inner.rotation, { z: 0.112 + turn, y: 0.22, duration: 0.18, ease: 'power3.out' }, 0.561);
    s.tl.to(sword.position, { x: drop.x, y: drop.y, z: drop.z, duration: 0.139, ease: 'power2.in' }, 0.459);
    s.tl.to(breech.position, { y: 0.108, duration: 0.073, repeat: 1, yoyo: true }, 0.588);
    s.at(0.598, () => {
      const p = vent.localToWorld(new THREE.Vector3(0, 0.128, 0));
      licks(s, p, { count: 21, speed: [1.32, 2.71], cone: 0.376, color: ['#FF4A14', '#F6AF25'] });
      sparks(s, p, { count: 17, color: ['#FFDE6A', '#FFFDC4'] });
    });
    let stopTrail: ((fade?: number) => void) | null = null;
    s.at(0.3, () => {
      stopTrail = s.fx.trail(blade, { offset: [0, 0.467, 0], color: '#FF6A1A', width: 0.18, length: 14, intensity: 2.4 });
    });
    s.at(0.58, () => stopTrail?.(0.2));
    s.drop(sword, 0.94, 0.183);
    word(s, "LET'S ROCK!", { t: 0.621, fill: '#F5F5F5', stroke: '#B71C1C', halo: '#FF3D00', skew: -0.18, w: 1.5, hold: 0.34 });
  },

  // Spyro — a fountain of treasure gems pops out of the pedestal and is hoovered into the slab, while Sparx buzzes a halo overhead.
  spyro: (s) => {
    const COLS = ['#E53935', '#43A047', '#1E88E5', '#FDD835', '#8E24AA', '#EC407A'];
    const src = s.disc.clone().setY(s.disc.y + 0.06);
    const home = s.center.clone().addScaledVector(s.toCam, 0.08);
    COLS.forEach((col, i) => {
      const gem = prop(s, new THREE.OctahedronGeometry(0.065), solidMat(s, col, { metal: 0.3, rough: 0.08, emissive: col, emissiveIntensity: 0.6 }));
      gem.scale.set(1, 1.45, 1);
      const Q = s.p(i < 3 ? -0.8 : 0.8, 0.5 - (i % 3) * 0.5, 0.15);
      const t0 = i * 0.03;
      fly(s, gem, { from: src, to: Q, t: t0, dur: 0.26, arc: 0.3, ease: 'power2.out', spin: [0, 12, 0] });
      s.at(t0 + 0.26, () => glint(s, Q, { color: col, size: 0.12, life: 0.25 }));
      const t1 = 0.4 + i * 0.035;
      fly(s, gem, { from: Q, to: home, t: t1, dur: 0.13, ease: 'power2.in', spin: [0, 16, 0] });
      s.at(t1 + 0.13, () => {
        gem.visible = false;
        glint(s, home, { color: col, size: 0.18, life: 0.25 });
      });
      s.drop(gem, t1 + 0.14, 0.01);
    });
    s.at(0.42, () => s.fx.sfx('mythic_coin', { volume: 0.3, rate: 1.7 }));
    s.at(0.62, () => {
      s.fx.sfx('rarity_rare', { volume: 0.2, rate: 1.6 });
      motes(s, s.center, { count: 16, spread: 0.55, color: ['#FFE082', '#FFFFFF', '#E1BEE7'], shape: 'star' });
    });
    // Sparx the dragonfly
    const SC = s.p(0, 0.98, 0);
    const sparx = prop(s, new THREE.SphereGeometry(0.026, 10, 8), glowMat(s, '#FFE082', { intensity: 3.5 }).material);
    sparx.position.copy(SC).addScaledVector(s.right, 0.55);
    const stop = s.fx.trail(sparx, { color: '#FFD54F', width: 0.045, length: 16, intensity: 2.2 });
    orbit(s, [sparx], { center: SC, radius: 0.55, speed: 10, dur: 0.8, axisA: s.right, axisB: s.toCam, squash: 0.55 });
    s.at(0.78, () => stop(0.15));
    s.drop(sparx, 0.8, 0.1);
  },

  // Trevor Philips — a lit Molotov tumbles in from the right and shatters beside the slab: glass, a spreading pool of fire, black smoke.
  'trevor-philips': (s) => {
    const bottle = s.fx.add(new THREE.Group());
    const glass = solidMat(s, '#4F7A36', { metal: 0.1, rough: 0.12, opacity: 0.85 });
    prop(s, new THREE.CylinderGeometry(0.055, 0.06, 0.18, 14), glass, undefined, bottle);
    prop(s, new THREE.CylinderGeometry(0.02, 0.052, 0.1, 12), glass, [0, 0.14, 0], bottle);
    prop(s, new THREE.BoxGeometry(0.03, 0.08, 0.03), solidMat(s, '#D9C7A0', { metal: 0, rough: 0.9, emissive: '#FF7A1A', emissiveIntensity: 0.6 }), [0, 0.22, 0], bottle);
    const impact = floorPt(s, 0.64, 0.2, 0.02);
    fly(s, bottle, { from: s.p(1.8, 1.3, -0.2), to: impact, t: 0, dur: 0.34, arc: 0.3, ease: 'power1.in', spin: [8, 2, 11] });
    const stop = s.fx.trail(bottle, { offset: [0, 0.25, 0], color: '#FF7A1A', width: 0.12, length: 12, intensity: 2.4 });
    s.at(0.34, () => {
      stop(0.1);
      s.fx.sfx('mythic_glass', { volume: 0.4, rate: 1.15 });
      shards(s, impact, { color: ['#8FBF6A', '#D8F0C0', '#4F7A36'], count: 16, speed: [1.2, 3] });
      licks(s, impact, { count: 24, ring: [0.02, 0.32], spread: 0.02, speed: [0.6, 1.6], size: [0.12, 0.24], life: [0.28, 0.5] });
      embers(s, impact, { count: 12, spread: 0.25 });
      smoke(s, impact, { count: 6, color: ['#2B2622', '#3C3530'], size: [0.2, 0.36], rise: [0.4, 0.9], opacity: [0.25, 0.4] });
      s.fx.crack(impact, { radius: 0.42, color: '#FF6A1A', duration: 0.8, intensity: 2.4, scale: 4 });
      s.fx.light(impact.clone().setY(impact.y + 0.3), { color: '#FF7A1A', intensity: 12, duration: 0.6, distance: 3 });
      s.fx.shake(0.14);
    });
    s.at(0.36, () => s.fx.sfx('vfx_flame', { volume: 0.3, rate: 1.15 }));
    s.drop(bottle, 0.34, 0.02);
  },

  // Zagreus — three Olympian boons (Zeus' bolt, Poseidon's trident, Aphrodite's heart) spiral round the slab; the bolt is chosen and sinks in.
  zagreus: (s) => {
    const atlas = canvasTex(s, drawBoons, 768, 1 / 3);
    const C = s.p(0, 0.04, -0.15);
    const dur = 0.48;
    const speed = s.ctx.sm.rig.calm ? 2.317 : 5.2;
    const phase = 2.896 - dur * speed;
    const r1 = s.fit(1.122, 0.951);
    const orbs = [0, 1, 2].map((i) => {
      const h = quad(s, atlas, s.fit(0.632, 0.543), 1, C, { cell: [i, 3] as const });
      const gold = parts(s, h.obj);
      const r = s.fit(0.242, 0.208);
      gold.rod('*#3D2329', [0, 0, -0.084], [0, 0, -0.039], r * 0.821, r);
      gold.ring('*#FFCF51', [0, 0, -0.022], r, 0.016);
      for (let j = 0; j < 8; j++) {
        const a = j * TAU / 8;
        gold.box('*#FFE18D', [Math.cos(a) * r, Math.sin(a) * r, -0.02], [0.065, 0.065, 0.031]).rotation.z = a + Math.PI / 4;
      }
      pop(s, h, i * 0.037, { from: 0.2, dur: 0.158 });
      return h;
    });
    orbit(s, orbs.map((o) => o.obj), { center: C, radius: [s.fit(1.455, 1.105), r1], speed, dur, phase, squash: 0.786 });
    s.at(0, () => s.fx.sfx('rarity_rare', { volume: 0.25, rate: 1.25 }));
    // the choice: Zeus' boon (orb 0) sinks into the slab, the others fade away
    const sink = s.center.clone().addScaledVector(s.toCam, 0.06);
    const zeus = orbs[0]!;
    // The chosen boon closes a double laurel around the prince's skull clasp.
    const m = miniature(s, s.p(0, -0.886, 0.235));
    const bone = '#ECD5A6';
    m.ball('#923229', [0, 0, -0.067], [0.241, 0.166, 0.098]);
    m.ball(bone, [0, 0.027, 0], [0.143, 0.117, 0.079]);
    m.box(bone, [0, -0.073, 0.036], [0.174, 0.092, 0.043]);
    m.rod('#1E171F', [0, -0.068, 0.071], [0, -0.017, 0.088], 0.023, 0.004);
    for (const x of [-0.047, 0, 0.047]) m.box('#4C2B28', [x, -0.096, 0.061], [0.012, 0.042, 0.013]);
    for (const d of [-1, 1]) {
      m.ball('#1E171F', [d * 0.061, 0.017, 0.074], [0.044, 0.028, 0.014]).rotation.z = d * 0.268;
      const branch = new THREE.Group();
      branch.scale.x = d;
      m.pivot.add(branch);
      let prev: [number, number, number] = [0.103, 0.017, -0.033];
      for (let j = 0; j < 10; j++) {
        const t = (j + 1) / 10;
        const x = 0.087 + Math.sin(t * 1.331) * 0.912;
        const y = 0.016 + (1 - Math.cos(t * 1.231)) * 0.729;
        m.rod('*#CB873E', prev, [x, y, -0.056], 0.017, 0.012, branch);
        prev = [x, y, -0.056];
        const node = new THREE.Group();
        node.position.set(x, y, -0.047);
        branch.add(node);
        const leaf = m.cut(j % 3 === 0 ? '#FD7234' : j % 3 === 1 ? '*#FFDB50' : '#B51416', [0.007, 0.143, 0],
          [[0, 0], [-0.058, 0.107], [-0.027, 0.212], [0.026, 0.286], [0.068, 0.124]], 0.015, node);
        leaf.rotation.y = 0.41;
        m.rod('#FFE396', [0, 0, 0.018], [0.008, 0.219, 0.018], 0.009, 0.002, node);
        node.rotation.z = -2.63;
        node.scale.setScalar(0.001);
        const at = dur + 0.031 + j * 0.019;
        s.tl.to(node.scale, { x: 1, y: 1, z: 1, duration: 0.123, ease: 'power1.out' }, at);
        s.tl.to(node.rotation, { z: t * 1.221 - (j % 2 ? 0.91 : 1.944), duration: 0.159, ease: 'back.out(1.427)' }, at);
      }
    }
    m.carrier.scale.setScalar(s.fit(1.074, 0.946));
    m.show(0.453, 0.957, 0.167);
    s.at(0.716, () => glint(s, m.carrier.position, { size: 0.211, color: '#FFD861' }));
    s.tl.to(zeus.obj.position, { x: sink.x, y: sink.y, z: sink.z, duration: 0.14, ease: 'power2.in' }, dur);
    s.tl.to(zeus.obj.scale, { x: 0.35, y: 0.35, z: 0.35, duration: 0.14, ease: 'power2.in' }, dur);
    s.drop(zeus.obj, dur + 0.14, 0.04);
    s.drop(orbs[1]!.obj, dur, 0.2);
    s.drop(orbs[2]!.obj, dur, 0.2);
    s.at(dur + 0.14, () => {
      s.fx.sfx('synergy_link', { volume: 0.35 });
      glint(s, sink, { color: '#FFF3B0', size: 0.4 });
      s.fx.shockwave(s.p(0, 0, -0.1), { facing: 'camera', radius: 0.95, color: '#F2C14E', duration: 0.4, thickness: 0.06 });
      motes(s, s.center, { count: 20, spread: 0.5, color: ['#FFE14D', '#F2C14E', '#FFFFFF'], shape: 'star' });
      s.fx.light(sink, { color: '#FFE14D', intensity: 3.2, duration: 0.27, distance: 2.5 });
    });
  },

  // Dormammu — the burning face of the Dark Dimension looms behind the slab... a green time loop rewinds it, and it roars all over again.
  dormammu: (s) => {
    const locus = s.p(0, 1.194, -0.626);
    const mask = miniature(s, locus);
    // A charcoal carapace over a live furnace. The plates separate with
    // the roar, so the fissures are real apertures looking into the fire.
    const jaw = new THREE.Group();
    mask.pivot.add(jaw);
    mask.ball('#390E40', [0, -0.109, -0.024], [0.549, 0.506, 0.199]);
    mask.ball('#F34D1B', [0, -0.042, 0.09], [0.421, 0.424, 0.181]);
    mask.ball('#1E102A', [0, -0.181, 0.251], [0.236, 0.135, 0.082]);
    mask.ball('#341539', [0, -0.269, 0.273], [0.294, 0.094, 0.078], jaw);
    mask.ball('+#FF8327', [0, -0.199, 0.267], [0.169, 0.066, 0.061], jaw);
    for (let i = 0; i < 9; i++) {
      const x = (i - 4) * 0.05;
      mask.rod('#FFD25F', [x, -0.22, 0.333], [x, -0.16 - Math.abs(x) * 0.114, 0.348], 0.022, 0.001, jaw);
      mask.rod('#FFBB44', [x, -0.103, 0.332], [x, -0.154 + (i % 2) * 0.023, 0.349], 0.022, 0.002);
    }
    const brows = [-1, 1].map((sign) => {
      const cheek = new THREE.Group();
      cheek.scale.x = sign;
      mask.pivot.add(cheek);
      mask.cut('#230828', [0.217, -0.064, 0.236], [[0.033, 0.106], [0.381, 0.247], [0.414, 0.02], [0.274, -0.34], [0.179, -0.201], [0, -0.076]], 0.067, cheek);
      mask.cut('+#FFA224', [0.184, 0.076, 0.282], [[0.05, 0.034], [0.331, 0.162], [0.276, 0.048], [0.106, -0.009]], 0.026, cheek);
      mask.cut('#6E2356', [0.224, 0.211, 0.247], [[0.014, 0.149], [0.164, 0.358], [0.465, 0.314], [0.315, 0.206], [0.054, 0.089]], 0.059, cheek);
      for (let i = 0; i < 4; i++)
        mask.rod(i % 2 ? '#893868' : '#461948', [0.316, 0.094 - i * 0.096, 0.154], [0.532, 0.187 - i * 0.078, 0.026], 0.041, 0.064, cheek);
      return cheek;
    });
    const tongues = Array.from({ length: 19 }, (_, i) => {
      const a = i / 18 * 3.953 - 0.399;
      const t = new THREE.Group();
      t.position.set(0.471 * Math.cos(a), -0.112 + 0.432 * Math.sin(a), -0.048);
      mask.pivot.add(t);
      mask.rod(i % 3 === 0 ? '#BB3191' : '#ED5014', [0, -0.142, 0], [0.134, 0.42, 0], 0.124, 0.001, t);
      mask.rod('+#FF9413', [-0.017, -0.051, 0.089], [0.091, 0.269, 0.054], 0.049, 0, t);
      return { t, a };
    });
    const field = miniature(s, s.p(0, 0.232, -0.356));
    const shards = Array.from({ length: 31 }, (_, i) => {
      const scale = 0.039 + 0.075 * s.rng();
      const mesh = field.part(new THREE.OctahedronGeometry(scale), ['*#632460', '#DC5440', '+#EE750C'][i % 3]!, [0, 0, 0]);
      mesh.scale.y = 1.435;
      return { mesh, a: i / 31 * TAU, r: 0.229 + s.rng() * 0.651 };
    });
    // Drive every reversible part with the same phase. On the way back,
    // fragments, expression and flame tips retrace exactly the same paths.
    const time = { p: 0 };
    const rewind = () => {
      const p = time.p;
      mask.pivot.rotation.set(0.436 - p * 0.549, -0.321 + p * 0.416, -0.099 + 0.173 * p);
      jaw.position.y = -0.162 * p;
      jaw.rotation.x = p * 0.22;
      brows.forEach((g, i) => {
        g.position.x = (i ? 1 : -1) * 0.049 * p;
        g.rotation.z = (i ? 1 : -1) * p * 0.141;
      });
      tongues.forEach(({ t, a }, i) => {
        t.scale.y = 0.287 + 0.71 * p + 0.233 * Math.sin(i * 3.291 + p * 8);
        t.rotation.z = a - Math.PI / 2 + 0.365 * Math.cos(i * 2.71 + p * 5);
      });
      shards.forEach(({ mesh, a, r }) => {
        const radius = 0.48 + p * (0.732 + r * 0.631);
        mesh.position.set(Math.cos(a + p * r) * radius, 0.446 - p * 0.379 + 0.744 * Math.sin(a + p * r) * radius, r * p - 0.671);
        mesh.rotation.set(a + 4 * p, r + p * 6, 2 * a - p * 5);
      });
    };
    rewind();
    mask.show(0, 0.96, 0.121);
    field.show(0.018, 0.977, 0.105);
    s.tl.to(time, { p: 1, duration: 0.291, ease: 'sine.inOut', onUpdate: rewind }, 0.009);
    s.tl.to(time, { p: 0, duration: 0.225, ease: 'power2.inOut', onUpdate: rewind }, 0.301);
    s.tl.to(time, { p: 1, duration: 0.291, ease: 'sine.inOut', onUpdate: rewind }, 0.53);
    const roar = () => {
      licks(s, s.p(0, 0.98, -0.58), { count: 22, color: ['#FFD180', '#FF6F00', '#AA00FF'], spread: [0.7, 0.12, 0.1], speed: [1, 2.2], size: [0.14, 0.24], life: [0.28, 0.45] });
      embers(s, s.p(0, 0.9, -0.55), { count: 12, spread: 0.8, color: ['#FFB74D', '#CE93D8'] });
      s.fx.light(s.p(0, 0.9, -0.85), { color: '#FF6F00', intensity: 10, duration: 0.45, distance: 3.5 });
      s.fx.shake(0.12);
    };
    s.at(0, () => {
      s.fx.sfx('mythic_rumble', { volume: 0.45 });
      roar();
    });
    // "Dormammu, I've come to bargain": the loop spins backward, the face is rewound...
    emblem(s, drawLoopRing, { t: 0.28, at: s.p(0, 0.9, -0.36), w: 2.061, blend: 'add', opacity: 0.702, pop: 0.082, hold: 0.102, spin: -9 });
    s.at(0.28, () => {
      s.fx.sfx('mythic_timestop', { volume: 0.3, rate: 1.2 });
      motes(s, s.p(0, 0.9, -0.3), { count: 18, spread: 0.75, color: ['#76FF7A', '#B9F6CA'], speed: [0.2, 0.5] });
    });
    s.at(0.53, roar);
  },

  // Ghost Rider — a hellfire chain lashes over the slab, then the burning wheel tears past beneath it, scorching a tyre track into the disc.
  'ghost-rider': (s) => {
    const x = s.fit(1.159, 0.959);
    const arc = new THREE.CatmullRomCurve3([
      s.p(-x, -0.721, 0.069), s.p(-x - 0.069, 0.284, 0.095),
      s.p(-0.614, 0.986, 0.081), s.p(0.167, 1.174, -0.078),
      s.p(0.921, 0.793, -0.102), s.p(x, 0.126, 0.016),
      s.p(x - 0.178, -0.597, 0.114),
    ]);
    const chain = chainAlong(s, arc, 37, 0.139, '*#B26838', '+#F9510C');
    const lead = miniature(s, chain.head);
    lead.ring('*#D8C397', [0, 0, 0], 0.104, 0.029);
    lead.ball('+#FF7710', [0, 0, 0], [0.061, 0.061, 0.06]);
    for (let i = 0; i < 7; i++) {
      const a = i * TAU / 7;
      lead.rod('*#A8835D', [0.102 * Math.sin(a), 0.102 * Math.cos(a), 0], [0.208 * Math.sin(a), 0.208 * Math.cos(a), 0], 0.037, 0.004);
    }
    const pull = { progress: 0 };
    const lash = () => {
      chain.update(pull.progress);
      lead.carrier.position.copy(chain.head);
      lead.pivot.rotation.z = -pull.progress * TAU;
    };
    lead.show(0, 0.566, 0.123);
    s.tl.to(pull, { progress: 1, duration: 0.389, ease: 'power1.inOut', onUpdate: lash }, 0);
    s.tl.to(pull, { progress: 0.722, duration: 0.198, ease: 'power2.out', onUpdate: lash }, 0.389);
    s.at(0, () => s.fx.sfx('vfx_mech', { volume: 0.3, rate: 1.35 }));
    for (let k = 0; k < 10; k++)
      s.at(0.044 + k * 0.041, () => licks(s, chain.head, { count: 6, size: [0.087, 0.154], speed: [0.6, 1.3] }));
    s.at(0.391, () => sparks(s, chain.head, { count: 21, color: ['#FFD66A', '#FF8620'], speed: [1.32, 3.48] }));
    s.drop(chain.carrier, 0.511, 0.204);
    // the wheel of fire and its scorched track, on the front half of the disc (alpha + HDR tint: it glows, then chars)
    const TZ = 0.45;
    const track = quad(s, canvasTex(s, drawTyreTrack, 512, 0.11), 1.84, 0.078, floorPt(s, -0.92, TZ, 0.024), { floor: true, anchor: 'left', blend: 'alpha', opacity: 0 });
    track.mesh.scale.x = 0.001;
    track.mat.color.setScalar(1.6);
    s.tl.set(track.mat, { opacity: 1 }, 0.36);
    s.tl.to(track.mat.color, { r: 0.6, g: 0.15, b: 0.05, duration: 0.361 }, 0.739);
    s.drop(track.obj, 0.95, 0.25);
    const wheel = s.fx.add(new THREE.Group());
    wheel.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
    const rim = new THREE.Group();
    wheel.add(rim);
    const hub = parts(s, rim);
    const radius = 0.287;
    hub.ring('#211D1B', [0, 0, 0], 0.221, 0.062);
    hub.ring('*#ACB6C5', [0, 0, 0.006], 0.17, 0.022);
    hub.ring('+#FF7003', [0, 0, 0.05], 0.193, 0.009);
    hub.rod('*#A69B8A', [0, 0, -0.061], [0, 0, 0.067], 0.065);
    hub.rod('+#FF6012', [0, 0, 0.066], [0, 0, 0.074], 0.041);
    for (let i = 0; i < 24; i++) {
      const part = new THREE.Group();
      part.rotation.z = i * TAU / 24;
      rim.add(part);
      hub.box(i % 3 ? '*#4B4546' : '#E24314', [0, 0.272, 0], [0.048, 0.031, 0.09], part).rotation.y = i % 2 ? 0.251 : -0.251;
      if (i % 3 === 0) {
        hub.rod('*#BEB4A9', [0, 0.049, 0.052], [-0.037, 0.162, 0], 0.011, 0.009, part);
        hub.rod('*#766E65', [0, 0.049, -0.045], [0.037, 0.162, 0], 0.011, 0.009, part);
      }
    }
    // Wheel angle is distance / tyre radius. Start writing the tread only
    // at the first contact and char the grooves after the hub passes.
    const start = floorPt(s, -0.92, TZ, radius);
    const end = floorPt(s, 0.92, TZ, radius);
    const rotation = { p: 0 };
    wheel.position.copy(start);
    popIn(s, wheel, 0.279, 0.116, 1, 'power2.out');
    s.tl.to(rotation, { p: 1, duration: 0.467, ease: 'power1.in', onUpdate: () => {
      wheel.position.lerpVectors(start, end, rotation.p);
      rim.rotation.z = -1.84 * rotation.p / radius;
      track.mesh.scale.x = Math.max(0.001, rotation.p);
    } }, 0.361);
    let stop: (() => void) | undefined;
    s.at(0.341, () => {
      stop = s.fx.trail(wheel, { color: '#FF5A00', width: 0.216, length: 10, intensity: 1.971 });
      s.fx.sfx('card_whoosh', { volume: 0.45, rate: 0.7 });
    });
    const contact = new THREE.Vector3();
    for (let k = 0; k < 13; k++) s.at(0.343 + k * 0.039, () => {
      contact.copy(wheel.position);
      contact.y -= radius;
      licks(s, contact, { count: 6, size: [0.113, 0.171], speed: [0.714, 1.81] });
      if (k % 3 === 0) sparks(s, contact, { count: 7, color: ['#FFD467', '#FF6130'], speed: [0.82, 2.384] });
    });
    s.at(0.836, () => stop?.());
    s.drop(wheel, 0.837, 0.152);
  },

  // Hellboy — the Right Hand of Doom punches up through the pedestal beside the slab... and a stack of pancakes turns up on the other side.
  hellboy: (s) => {
    const B = floorPt(s, 0.94, 0.12, 0);
    const fist = facingGroup(s, B.clone().setY(B.y - 0.7));
    fist.scale.setScalar(2.06);
    const stone = solidMat(s, '#9C271D', { metal: 0.11, rough: 0.73, emissive: '#742314', emissiveIntensity: 0.16 });
    const knuckle = solidMat(s, '#C64A30', { metal: 0.09, rough: 0.69, emissive: '#92320E', emissiveIntensity: 0.23 });
    const seam = solidMat(s, '#341415', { metal: 0.22, rough: 0.68 });
    const palm = shapeGeo([[-0.107, -0.126], [-0.155, 0.015], [-0.137, 0.098], [0.104, 0.109], [0.14, 0.052], [0.094, -0.125]], 0.136, 0.021);
    prop(s, palm, stone, [0, 0, 0], fist);
    // Knuckles step down to the little finger. Recess each folded middle
    // phalanx to leave a distinct joint in the grazing light of the plinth.
    const block = shapeGeo([[-0.03, -0.039], [-0.027, 0.038], [0.011, 0.044], [0.027, 0.026], [0.026, -0.039]], 0.083, 0.007);
    for (const [i, lift] of [0.076, 0.086, 0.072, 0.046].entries()) {
      const x = -0.116 + i * 0.076;
      const finger = prop(s, block, knuckle, [x, lift, 0.095], fist);
      finger.rotation.x = -0.24;
      finger.rotation.z = (i - 1) * 0.055;
      const curl = prop(s, block, stone, [x, lift - 0.092, 0.1], fist);
      curl.rotation.x = 0.46;
      curl.scale.y = 0.83;
    }
    const thumb = prop(s, block, knuckle, [0.058, -0.042, 0.157], fist);
    thumb.rotation.z = 1.22;
    thumb.scale.set(1.3, 1.79, 0.73);
    const heel = prop(s, block, knuckle, [0.139, -0.007, 0.102], fist);
    heel.rotation.y = 0.59;
    heel.scale.set(1.22, 1.38, 1.13);
    prop(s, new THREE.CylinderGeometry(0.102, 0.141, 0.4, 10), stone, [0, -0.302, 0], fist);
    for (const y of [-0.154, -0.213]) prop(s, new THREE.CylinderGeometry(0.124, 0.127, 0.013, 10), seam, [0, y, 0], fist);
    fist.rotateY(-0.74);
    s.tl.to(fist.rotation, { y: '+=0.57', z: '+=0.13', duration: 0.26, ease: 'power2.out' }, 0);
    s.tl.to(fist.position, { y: B.y + 0.77, duration: 0.147, ease: 'power3.out' }, 0);
    s.tl.to(fist.position, { y: B.y + 0.64, duration: 0.17, ease: 'sine.inOut' }, 0.147);
    s.at(0, () => {
      s.fx.sfx('vfx_impact', { volume: 0.45, rate: 0.85 });
      shards(s, B, { color: ['#6E625A', '#8B7F75', '#9E2A1E'], count: 18, speed: [1.5, 3.5], size: [0.035, 0.07] });
      smoke(s, B, { count: 6, color: ['#7A6E66', '#5A514B'], size: [0.18, 0.3], rise: [0.3, 0.7] });
      s.fx.crack(B, { radius: 0.38, color: '#FF8A3D', duration: 0.7, intensity: 1.8, scale: 4 });
      s.fx.shock(B, { strength: 0.02, radius: 0.3, duration: 0.35 });
      s.fx.shake(0.2);
    });
    s.tl.to(fist.position, { y: B.y - 0.7, duration: 0.16, ease: 'power2.in' }, 0.5);
    s.drop(fist, 0.66, 0.02);
    // breakfast: a proper stack (1.6×) with a fat pat of butter
    const stack = s.fx.add(new THREE.Group());
    floorPt(s, -0.78, 0.28, 0, stack.position);
    prop(s, new THREE.CylinderGeometry(0.166, 0.119, 0.019, 32), solidMat(s, '#EFE9DE', { rough: 0.25 }), [0, 0.009, 0], stack);
    const cake = solidMat(s, '#C98B3C', { metal: 0, rough: 0.7 });
    for (let i = 0; i < 4; i++) prop(s, new THREE.CylinderGeometry(0.12 - (i % 2) * 0.006, 0.115, 0.032, 22), cake, [0, 0.035 + i * 0.034, 0], stack);
    prop(s, new THREE.BoxGeometry(0.075, 0.036, 0.075), solidMat(s, '#FFE58A', { metal: 0, rough: 0.35, emissive: '#FFE58A', emissiveIntensity: 0.15 }), [0, 0.168, 0], stack);
    popIn(s, stack, 0.38, 0.2, 1.6, 'back.out(3)');
    const top = stack.position.clone().setY(stack.position.y + 0.32);
    s.at(0.38, () => {
      s.fx.sfx('rarity_rare', { volume: 0.22, rate: 1.5 });
      glint(s, top, { size: 0.22 });
      smoke(s, top, { count: 4, color: ['#F2EDE4', '#D8D2C8'], size: [0.06, 0.1], rise: [0.25, 0.45], opacity: [0.15, 0.25] });
    });
    s.drop(stack, 0.98, 0.2);
  },

  // Homelander — heat vision from above sweeps the disc behind the slab and scorches a line into it... then a glass of milk, drained in one gulp.
  homelander: (s) => {
    // Start behind the optic highlights on the portrait and finish on
    // the front half of the dais so the beams never hit the back of the card.
    const E1 = s.onSlab(-0.044, 0.061, 0.062);
    const E2 = s.onSlab(0.047, 0.061, 0.062);
    const Ha = floorPt(s, -0.812, 0.39, 0.024);
    const Hb = floorPt(s, 0.783, 0.563, 0.024);
    const beamMat = glowMat(s, '#FF1E09', { intensity: 3.346 }).material;
    const b1 = prop(s, rodGeo(0.011), beamMat);
    const b2 = prop(s, rodGeo(0.011), beamMat);
    const eyes = new THREE.Group();
    s.fx.add(eyes);
    const glow = parts(s, eyes);
    const red = [-1, 1].map(() => glow.ball('+#FF2812', [0, 0, 0], [0.026, 0.013, 0.012]));
    b1.visible = false;
    b2.visible = false;
    const H = new THREE.Vector3();
    const H2 = new THREE.Vector3();
    const st = { u: 0 };
    const place = () => {
      s.onSlab(-0.044, 0.061, 0.062, E1);
      s.onSlab(0.047, 0.061, 0.062, E2);
      red[0]!.position.copy(E1);
      red[1]!.position.copy(E2);
      eyes.quaternion.copy(s.fx.camera.quaternion);
      eyes.worldToLocal(red[0]!.position);
      eyes.worldToLocal(red[1]!.position);
      H.lerpVectors(Ha, Hb, st.u);
      H2.copy(H).addScaledVector(s.right, 0.05);
      span(b1, E1, H);
      span(b2, E2, H2);
    };
    place();
    s.at(0, () => {
      b1.visible = true;
      b2.visible = true;
      s.fx.sfx('mythic_laser', { volume: 0.3, rate: 1.15 });
      glint(s, E1, { color: '#FF4D4D', size: 0.14 });
      glint(s, E2, { color: '#FF4D4D', size: 0.14 });
      s.fx.fov(1.5);
      s.fx.shake(0.08);
    });
    s.tl.to(st, { u: 1, duration: 0.42, ease: 'sine.inOut', onUpdate: place }, 0.02);
    for (let k = 0; k < 8; k++) {
      s.at(0.04 + k * 0.055, () => {
        sparks(s, H, { count: 5, speed: [1.5, 3.5], color: ['#FFE0D0', '#FF5A3C'] });
        licks(s, H, { count: 2, size: [0.06, 0.1] });
      });
    }
    s.at(0.2, () => s.fx.light(H, { color: '#FF3A1A', intensity: 8, duration: 0.3, distance: 2.5 }));
    s.drop(b1, 0.46, 0.06);
    s.drop(b2, 0.46, 0.06);
    s.drop(eyes, 0.433, 0.089);
    // the scorch line follows the hit point
    const dx = Hb.x - Ha.x;
    const dz = Hb.z - Ha.z;
    const L = Math.hypot(dx, dz);
    const strip = quad(s, canvasTex(s, drawScorch, 256, 0.125), L, 0.07 / L, Ha, { floor: true, yaw: Math.atan2(-dz, dx), anchor: 'left', blend: 'alpha', opacity: 0 });
    strip.mesh.scale.x = 0.001;
    s.tl.set(strip.mat, { opacity: 1 }, 0.02);
    s.tl.to(strip.mesh.scale, { x: 1, duration: 0.42, ease: 'sine.inOut' }, 0.02);
    s.tl.to(strip.mat.color, { r: 0.45, g: 0.12, b: 0.08, duration: 0.45 }, 0.46);
    s.drop(strip.obj, 0.95, 0.3);
    // The tumbler pivots about the bottom. A cross section along each x
    // column clips the free surface at both the lip and the foot. The
    // downhill side empties at the mouth, leaving a crescent on the base.
    const glassG = s.fx.add(new THREE.Group());
    const seat = floorPt(s, -0.776, 0.361, 0.016);
    glassG.position.copy(seat);
    glassG.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
    const cup = new THREE.Group();
    glassG.add(cup);
    const radius = 0.159, height = 0.524;
    const vessel = parts(s, cup);
    const clear = solidMat(s, '#ADD0DF', { metal: 0.16, rough: 0.136, opacity: 0.233 });
    clear.depthWrite = false;
    prop(s, new THREE.CylinderGeometry(radius, radius, height, 36, 1, true), clear, [0, height / 2, 0], cup).renderOrder = 16;
    vessel.ring('*#ABC6CE', [0, 0.016, 0], radius * 0.952, 0.014).rotation.x = Math.PI / 2;
    const lip = vessel.ring('#C9E1E9', [0, height, 0], radius, 0.009);
    lip.rotation.x = Math.PI / 2;
    for (const sign of [-1, 1])
      vessel.rod('#AAC7D6', [sign * radius, 0.016, 0], [sign * radius, height, 0], 0.006);
    vessel.rod('#DCF1F2', [-0.114, 0.076, 0.113], [-0.114, 0.473, 0.113], 0.008, 0.004);
    const n = 36;
    const geo = new THREE.PlaneGeometry(1, 1, n, 4);
    const milk = vessel.part(geo, '#FFF5D9', [0, 0.021, 0]);
    milk.frustumCulled = false;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    pos.setUsage(THREE.DynamicDrawUsage);
    const sip = { tilt: 0, drain: 0 };
    const surface = () => {
      cup.rotation.z = -sip.tilt;
      const slope = Math.tan(sip.tilt);
      const full = height - 0.029;
      const fill = THREE.MathUtils.lerp(Math.min(0.39, full - radius * slope), 0.008 - radius * slope, sip.drain);
      for (let i = 0; i <= n; i++) {
        const a = i * Math.PI / n;
        const x = (radius - 0.008) * Math.cos(a);
        const z = (radius - 0.008) * Math.sin(a);
        const y = THREE.MathUtils.clamp(fill + slope * x, 0.001, full);
        pos.setXYZ(i, x, 0, -z);
        pos.setXYZ(i + n + 1, x, y, -z);
        pos.setXYZ(i + 2 * (n + 1), x, y, z);
        pos.setXYZ(i + 3 * (n + 1), x, 0, z);
        pos.setXYZ(i + 4 * (n + 1), x, 0, -z);
      }
      pos.needsUpdate = true;
      geo.computeVertexNormals();
    };
    surface();
    popIn(s, glassG, 0.353, 0.116, 1, 'power2.out');
    const rest = new THREE.Vector3();
    const meet = new THREE.Vector3();
    const apex = { p: 0 };
    // Place the downhill lip against the mouth in slab space. Re-evaluate
    // the pivot while the glass turns so it cannot drift across the face.
    const tip = () => {
      cup.updateMatrix();
      const p = s.onSlab(0.011, -0.023, 0.164, meet);
      const edge = rest.set(radius, height, 0).applyQuaternion(cup.quaternion).applyQuaternion(glassG.quaternion);
      p.sub(edge);
      glassG.position.lerpVectors(seat, p, apex.p);
    };
    s.tl.to(apex, { p: 1, duration: 0.222, ease: 'power2.inOut' }, 0.485);
    s.tl.to(apex, { p: 0, duration: 0.197, ease: 'power2.in' }, 0.826);
    s.tl.to(sip, { tilt: 1.262, duration: 0.252, ease: 'sine.inOut', onUpdate: surface }, 0.523);
    s.tl.to(sip, { drain: 1, duration: 0.153, ease: 'power1.inOut', onUpdate: surface }, 0.683);
    s.tl.to(sip, { tilt: 0, duration: 0.191, ease: 'power2.inOut', onUpdate: surface }, 0.821);
    s.tl.to({}, { duration: 0.553, ease: 'none', onUpdate: tip }, 0.485);
    s.at(0.483, () => glint(s, lip.getWorldPosition(new THREE.Vector3()), { size: 0.157 }));
    s.at(1.024, () => s.fx.shockwave(seat, { color: '#B0CEE5', radius: 0.231, duration: 0.143, intensity: 0.786, facing: 'y' }));
    s.drop(glassG, 1.069, 0.134);
  },

  // Sauron — the One Ring drops and spins like a coin, its fiery script flaring; the lidless Eye opens behind the slab, its slit pupil darting about, then shuts.
  sauron: (s) => {
    const x = s.fit(-0.88, -0.722), base = floorPt(s, x, 0.422, 0.005);
    const pivot = s.fx.add(new THREE.Group());
    const tilt = new THREE.Group(), ring = new THREE.Group();
    pivot.add(tilt);
    tilt.add(ring);
    const gold = solidMat(s, '#FFCD53', { metal: 0.885, rough: 0.202, emissive: '#F56206', emissiveIntensity: 0.267 });
    const radius = 0.304, height = 0.073;
    const profile = [[0.238, -0.048], [0.246, -height], [0.284, -height], [0.3, -0.049], [radius, 0],
      [0.3, 0.049], [0.284, height], [0.246, height], [0.238, 0.048], [0.238, -0.048]] as const;
    prop(s, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 52), gold, undefined, ring);
    const kit = parts(s, ring);
    for (const d of [-1, 1]) kit.ring('*#FFDE84', [0, d * 0.066, 0], 0.285, 0.009).rotation.x = Math.PI / 2;
    // Curved, individually kindled strokes. Use the same chisel marks
    // on the inner and outer surfaces of the gold.
    const marks = canvasTex(s, (c, w, h) => {
      c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 9;
      c.strokeStyle = '#FFF1B3'; c.shadowColor = '#FF3704'; c.shadowBlur = 15;
      c.beginPath(); c.moveTo(0, 0.642 * h);
      c.bezierCurveTo(0.332 * w, 0.051 * h, 0.243 * w, 0.827 * h, 0.089 * w, 0.875 * h);
      c.moveTo(0.264 * w, 0.134 * h); c.lineTo(0.346 * w, 0.677 * h);
      c.bezierCurveTo(0.645 * w, 0.123 * h, 0.768 * w, 0.842 * h, 0.419 * w, 0.794 * h);
      c.moveTo(0.635 * w, 0.225 * h); c.lineTo(0.741 * w, 0.729 * h);
      c.quadraticCurveTo(0.951 * w, 0.233 * h, w, h * 0.642); c.stroke();
      c.fillStyle = '#FFF0A1'; c.beginPath(); c.arc(w * 0.491, 0.215 * h, 0.046 * h, 0, TAU); c.fill();
    }, 256, 0.808);
    for (let i = 0; i < 12; i++) {
      const ink = spriteMat(s, marks, { opacity: 0 });
      for (const r of [0.307, 0.236]) {
        kit.part(new THREE.CylinderGeometry(r, r, 0.119, 8, 1, true, TAU * i / 12, TAU / 12), ink, [0, 0, 0]).renderOrder = 29;
      }
      s.tl.to(ink, { opacity: 1, duration: 0.064, ease: 'power1.in' }, 0.162 + 0.021 * i);
      s.tl.to(ink, { opacity: 0.15, duration: 0.133 }, 0.834 + 0.011 * i);
    }
    const roll = { t: 0, lift: 1.601 };
    const calm = s.ctx.sm.rig.calm;
    const precess = () => {
      const k = roll.t;
      const theta = 1.338 * (1 - k * k) ** 1.414;
      const a = (calm ? 0.242 : 1) * (k * 9.327 + 19.7 * k ** 6);
      pivot.rotation.y = floorYaw(s) - 0.533 + a;
      tilt.rotation.x = theta;
      ring.rotation.y = -a * Math.cos(theta) * 0.926;
      const rise = Math.max(...profile.map(([r, y]) => r * Math.sin(theta) + y * Math.cos(theta)));
      pivot.position.copy(base);
      pivot.position.y += rise + roll.lift;
      pivot.position.x += 0.076 * (1 - k) * Math.sin(a);
      pivot.position.z += 0.076 * (1 - k) * Math.cos(a);
    };
    precess();
    s.tl.to(roll, { lift: 0, duration: 0.171, ease: 'power2.in', onUpdate: precess }, 0);
    s.tl.to(roll, { t: 1, duration: 0.831, ease: 'none', onUpdate: precess }, 0.171);
    s.tl.to(gold, { emissiveIntensity: 0.887, duration: 0.177, yoyo: true, repeat: 1 }, 0.17);
    s.at(0.171, () => {
      s.fx.sfx('mythic_coin', { volume: 0.35, rate: 0.85 });
      sparks(s, base, { count: 16, color: ['#FFE7A8', '#FF8A1F'], speed: [1.2, 2.5] });
    });
    s.drop(pivot, 1.022, 0.166);

    // Refracted fire around a convex iris. The rim opens from a slit
    // between the two spires, the gaze moves independently of the lid.
    const eye = miniature(s, s.p(0, 1.152, -0.638));
    const spires = new THREE.Group();
    eye.carrier.add(spires);
    const span = s.fit(1.158, 0.933);
    for (const d of [-1, 1]) {
      const tower = new THREE.Group();
      tower.scale.x = d;
      spires.add(tower);
      eye.cut('*#3D2531', [span * 0.724, -0.672, -0.114],
        [[-0.229, -1.019], [0.135, -1.019], [0.218, 0.398], [0.308, 1.004], [0.046, 0.486], [-0.16, 0.258]], 0.276, tower);
      for (let i = 0; i < 3; i++) {
        const u = span * 0.56 + i * 0.135;
        eye.rod('*#512733', [u, -1.662, 0.023], [u + 0.175, -0.279 + i * 0.175, 0.027], 0.122, 0.019, tower);
        eye.rod('+#ED450F', [u, -1.227, 0.121], [u + 0.084, -0.477 + i * 0.052, 0.081], 0.014, 0.008, tower);
      }
    }
    popIn(s, spires, 0.011, 0.244);
    const screen = new THREE.PlaneGeometry(span * 2.116, 1.153, 38, 18);
    const pos = screen.getAttribute('position') as THREE.BufferAttribute;
    for (let n = 0; n < pos.count; n++) pos.setZ(n, 0.171 - 0.162 * (pos.getX(n) / span) ** 2 - 0.18 * pos.getY(n) ** 2);
    const lid = eye.part(screen, spriteMat(s, canvasTex(s, drawEye, 512, 0.479), { blend: 'alpha' }), [0, 0, 0]);
    lid.renderOrder = 23;
    const iris = new THREE.Group();
    eye.pivot.add(iris);
    iris.position.z = 0.202;
    for (let i = 0; i < 38; i++) {
      const a = i * TAU / 38, c = Math.cos(a), v = Math.sin(a);
      const vein = eye.rod(i % 3 ? '#D8580E' : '+#FF9624', [c * 0.138, v * 0.213, -0.013], [c * (0.312 + 0.112 * Math.cos(a * 7)), v * 0.343, -0.024], 0.007, 0.001, iris);
      vein.renderOrder = 25;
    }
    const pupil = eye.cut('#140609', [0, 0, 0.027], [[0, 0.332], [-0.041, 0.174], [-0.063, 0.092], [-0.074, -0.018], [-0.066, -0.114], [-0.041, -0.179],
      [0, -0.337], [0.04, -0.179], [0.065, -0.114], [0.074, -0.018], [0.063, 0.092], [0.041, 0.174]], 0.052, iris);
    pupil.renderOrder = 28;
    eye.pivot.scale.y = 0.015;
    eye.pivot.visible = false;
    s.tl.set(eye.pivot, { visible: true }, 0.145);
    s.tl.to(eye.pivot.scale, { y: 1, duration: 0.194, ease: 'power2.out' }, 0.145);
    s.at(0.16, () => {
      s.fx.sfx('mythic_rumble', { volume: 0.45 });
      s.fx.light(s.p(0, 1.141, -0.95), { color: '#FF6F00', intensity: 7, duration: 0.691, attack: 0.154, distance: 3.5 });
    });
    for (let j = 0; j < 5; j++) s.at(0.193 + j * 0.135, () => {
      for (const d of [-1, 1]) licks(s, s.p(d * (span * 0.795 - 0.071 * j), 1.154, -0.633), {
        count: 6, dir: sdir(s, d * 0.776, 0.661), cone: 0.583, speed: [0.553, 1.678], size: [0.107, 0.209] });
    });
    s.tl.to(pupil.scale, { x: 1.731, duration: 0.077, ease: 'power2.out' }, 0.344);
    s.tl.to(pupil.scale, { x: 0.73, duration: 0.157, ease: 'power2.inOut' }, 0.459);
    s.tl.to(iris.position, { x: -0.274, duration: 0.074, ease: 'power3.out' }, 0.467);
    s.tl.to(iris.position, { x: 0.249, duration: 0.103, ease: 'power3.out' }, 0.643);
    s.tl.to(iris.position, { x: 0, duration: 0.073, ease: 'power3.out' }, 0.781);
    s.tl.to(eye.pivot.scale, { y: 0.023, duration: 0.119, ease: 'power2.in' }, 0.911);
    s.drop(eye.carrier, 0.939, 0.141);
  },

  // Zuko — a low spinning firebending kick sweeps a crescent of fire, two fire-fist jets punch out ("ONORE!"), then Uncle Iroh's tea, steaming.
  zuko: (s) => {
    s.at(0, () => {
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.95 });
      s.fx.slash(s.p(0, -0.66, -0.3), { facing: 'camera', angle: 0.12, length: 2.5, width: 0.11, curve: -0.28, color: '#FF7A1A', duration: 0.29, intensity: 2.1 });
    });
    [-0.9, -0.45, 0.45, 0.9].forEach((x, i) => {
      const at = s.p(x, -0.72 + Math.abs(x) * 0.12, -0.25);
      s.at(0.05 + i * 0.03, () => licks(s, at, { count: 5, size: [0.1, 0.16] }));
    });
    [-1, 1].forEach((side, i) => {
      // The paired dao start back to back, then split along the two jets.
      const curved = miniature(s, s.p(side * 0.051, -0.657, -0.278 + 0.063 * i));
      curved.carrier.scale.set(side * s.fit(1.05, 0.912), 1.176, 1);
      const steel = '*#BFDBE6';
      curved.cut(steel, [0.062, 0.581, 0], [[-0.059, 0], [-0.059, 0.58], [-0.019, 0.89], [0.041, 1.04],
        [0.181, 1.162], [0.149, 0.921], [0.097, 0.683], [0.061, 0]], 0.031);
      curved.cut('*#ECFAFF', [0.062, 0.581, 0.021], [[-0.059, 0], [-0.059, 0.58], [-0.019, 0.89], [0.041, 1.04],
        [0.181, 1.162], [0.071, 1.02], [0.009, 0.861], [-0.033, 0.554], [-0.029, 0]], 0.01);
      curved.rod('*#69789A', [0.021, 0.061, 0.02], [0.039, 0.642, 0.02], 0.012, 0.005);
      curved.rod('#5B2530', [0, -0.282, 0], [0, 0, 0], 0.047, 0.047);
      for (let j = 0; j < 5; j++) curved.ring('#C54D35', [0, -0.059 - j * 0.044, 0], 0.046, 0.008).rotation.x = Math.PI / 2;
      curved.rod('*#C7893C', [0, -0.032, 0], [0, 0.007, 0], 0.159, 0.157);
      curved.ball('*#F0BC50', [0, -0.277, 0], [0.069, 0.036, 0.06]);
      const tip = curved.ball('+#FF8C29', [0.183, 1.158, 0.016], [0.019, 0.021, 0.02]);
      const t = 0.14 + 0.08 * i;
      const end = s.p(side * s.fit(1.045, 0.861), -0.524, 0.074);
      curved.show(0, 0.727 + i * 0.068, 0.108);
      curved.pivot.rotation.set(0.216, 0.297, -1.454);
      s.tl.to(curved.carrier.position, { x: end.x, y: end.y, z: end.z, duration: 0.245, ease: 'power1.inOut' }, t - 0.108);
      s.tl.to(curved.pivot.rotation, { z: 0.22, x: -0.062, y: -0.552, duration: 0.31, ease: 'back.out(1.65)' }, t - 0.076);
      s.tl.to(curved.pivot.rotation, { z: 0.065, y: 0.52, duration: 0.32, ease: 'sine.inOut' }, t + 0.298);
      const stop = s.fx.trail(tip, { color: i ? '#FFD166' : '#E3521A', width: 0.046, length: 10, intensity: 1.543 });
      s.at(t + 0.213, () => {
        stop(0.177);
        glint(s, tip.getWorldPosition(new THREE.Vector3()), { size: 0.297, color: '#FFD77A' });
      });
      const at = s.p(side * 0.6, 0.18 - i * 0.12, 0.1);
      const dir = sdir(s, side, 0);
      s.at(0.14 + i * 0.08, () => {
        s.fx.stream({
          count: 0,
          rate: 220,
          duration: 0.1,
          at,
          spread: 0.03,
          velocity: { dir, cone: 0.12, speed: [4.5, 6.5] },
          life: [0.2, 0.3],
          size: [0.08, 0.14],
          endScale: 2.6,
          color: FIRE,
          gravity: -1,
          drag: 2.4,
          shape: 'smoke',
          stretch: 0.1,
          hot: 0.6,
          intensity: [1.4, 2.1],
        });
        s.fx.light(at, { color: '#FF7A1A', intensity: 8, duration: 0.25, distance: 2.5 });
      });
    });
    word(s, 'ONORE!', { t: 0.24, fill: '#FBC02D', stroke: '#7A1010', halo: '#FF5A1F', w: 1.2, hold: 0.4, skew: -0.1 });
    // Uncle Iroh's jasmine tea
    const cup = s.fx.add(new THREE.Group());
    floorPt(s, 0.692, 0.468, 0.008, cup.position);
    cup.rotation.y = floorYaw(s);
    const porcelain = solidMat(s, '#F2EBDD', { metal: 0.05, rough: 0.25 });
    prop(s, new THREE.CylinderGeometry(0.11, 0.1, 0.012, 22), porcelain, [0, 0.006, 0], cup);
    prop(s, new THREE.CylinderGeometry(0.072, 0.05, 0.085, 20, 1, true), porcelain, [0, 0.055, 0], cup);
    prop(s, new THREE.CylinderGeometry(0.067, 0.067, 0.004, 20), solidMat(s, '#A8641E', { metal: 0, rough: 0.15, emissive: '#5A3008', emissiveIntensity: 0.4 }), [0, 0.085, 0], cup);
    const handle = prop(s, new THREE.TorusGeometry(0.026, 0.007, 6, 12, Math.PI), porcelain, [0.075, 0.058, 0], cup);
    handle.rotation.z = -Math.PI / 2;
    const lip = prop(s, new THREE.TorusGeometry(0.072, 0.004, 6, 32), solidMat(s, '#BE812C', { metal: 0.52, rough: 0.24 }), [0, 0.096, 0], cup);
    lip.rotation.x = Math.PI / 2;
    const glaze = parts(s, cup);
    for (let j = 0; j < 8; j++) {
      const a = j * TAU / 8;
      glaze.ball('#7E382D', [Math.cos(a) * 0.063, 0.057, Math.sin(a) * 0.063], [0.011, 0.023, 0.01]).rotation.z = 0.44;
    }
    glaze.ring('*#D69B48', [0, 0.014, 0], 0.107, 0.004).rotation.x = Math.PI / 2;
    popIn(s, cup, 0.47, 0.197, s.fit(2.818, 2.494), 'back.out(1.81)');
    const steamAt = cup.position.clone().setY(cup.position.y + 0.279);
    s.at(0.46, () => {
      s.fx.sfx('mythic_coin', { volume: 0.18, rate: 2.3 });
      s.fx.stream({
        count: 0,
        rate: 16,
        duration: 0.45,
        at: steamAt,
        spread: 0.03,
        velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.2, 0.35] },
        life: [0.6, 0.9],
        size: [0.05, 0.09],
        endScale: 2.6,
        color: ['#F2EDE4', '#D9D3C9'],
        gravity: -0.2,
        drag: 0.8,
        shape: 'smoke',
        blend: 'alpha',
        spin: [-1, 1],
        intensity: [0.14, 0.22],
      });
    });
    s.drop(cup, 1.0, 0.2);
  },
};

export default SET;
