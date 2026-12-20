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
      if (i === 0) path(c, 'M5 -24 L-9 2 L0 2 L-5 24 L11 -5 L2 -5 L9 -24 Z', { x: cx, y: cy, scale: 1.2, fill: col });
      else if (i === 1)
        path(c, 'M0 24 L0 -12 M-13 -22 L-13 -9 Q-13 0 0 0 Q13 0 13 -9 L13 -22 M0 -26 L0 -12 M-17 -16 L-13 -24 L-9 -16 M9 -16 L13 -24 L17 -16', {
          x: cx,
          y: cy,
          scale: 1.15,
          stroke: col,
          lineWidth: 5,
        });
      else path(c, 'M0 17 C -28 -2 -15 -24 0 -11 C 15 -24 28 -2 0 17 Z', { x: cx, y: cy + 2, scale: 1.2, fill: col });
    });
  }
};

/** Dormammu's head: a dark face crowned by tongues of orange-violet fire, burning eyes. */
const drawDreadFace: Draw = (c, w, h) => {
  // the slab hides the lower half of the head: the eyes and the maw sit high in the oval, above the slab top
  const cx = w / 2;
  const cy = h * 0.56;
  const ey = h * 0.29;
  const my = h * 0.35;
  const fg = c.createLinearGradient(0, h * 0.02, 0, h * 0.62);
  fg.addColorStop(0, 'rgba(255,214,120,0.2)');
  fg.addColorStop(0.25, '#FFB74D');
  fg.addColorStop(0.6, '#FF6F00');
  fg.addColorStop(1, '#AA00FF');
  glow(c, '#FF6F00', 22, () => {
    c.fillStyle = fg;
    for (let i = 0; i < 15; i++) {
      const a = Math.PI * (1.02 + (i / 14) * 0.96);
      const bx = cx + Math.cos(a) * w * 0.28;
      const by = cy + Math.sin(a) * h * 0.37;
      const len = (i % 3 === 1 ? 0.26 : 0.19) * h;
      const tx = bx + Math.cos(a) * len * 0.6 + Math.sin(i * 2.3) * 14;
      const ty = by + Math.sin(a) * len - len * 0.4;
      const nx = -Math.sin(a) * 20;
      const ny = Math.cos(a) * 20;
      c.beginPath();
      c.moveTo(bx - nx, by - ny);
      c.quadraticCurveTo(bx + (tx - bx) * 0.5 - nx * 0.8, by + (ty - by) * 0.5 - ny * 0.8 - 10, tx, ty);
      c.quadraticCurveTo(bx + (tx - bx) * 0.5 + nx * 0.6, by + (ty - by) * 0.5 + ny * 0.6, bx + nx, by + ny);
      c.closePath();
      c.fill();
    }
  });
  c.fillStyle = '#16051F';
  c.beginPath();
  c.ellipse(cx, cy, w * 0.3, h * 0.4, 0, 0, TAU);
  c.fill();
  c.strokeStyle = '#8E24AA';
  c.lineWidth = 5;
  c.stroke();
  glow(c, '#FFD54F', 18, () => {
    for (const sx of [-1, 1]) {
      poly(
        c,
        [
          [cx + sx * 64, ey - 22],
          [cx + sx * 16, ey - 4],
          [cx + sx * 26, ey + 10],
          [cx + sx * 60, ey - 4],
        ],
        { fill: '#FFE082' },
      );
    }
    poly(
      c,
      [
        [cx - 50, my + 8],
        [cx - 24, my],
        [cx - 8, my + 12],
        [cx + 8, my],
        [cx + 26, my + 12],
        [cx + 50, my + 4],
        [cx + 30, my + 22],
        [cx - 30, my + 22],
      ],
      { fill: '#FF8A1F' },
    );
  });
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
  glow(c, '#FF6F00', 16, () => {
    c.strokeStyle = '#FF8F1F';
    c.lineWidth = 3;
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * TAU;
      const ex = Math.cos(a);
      const ey = Math.sin(a);
      const len = 1.12 + (0.2 * ((i * 7) % 5)) / 4;
      c.beginPath();
      c.moveTo(cx + ex * w * 0.36, cy + ey * h * 0.26);
      c.quadraticCurveTo(cx + ex * w * 0.42 + ey * 10, cy + ey * h * 0.34, cx + ex * w * 0.36 * len * 1.04, cy + ey * h * 0.26 * len * 1.45);
      c.stroke();
    }
  });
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
};

/* ── the set ────────────────────────────────────────────────────────────── */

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
    const muzzR = s.p(0.6, 0.06, 0.16);
    const muzzL = s.p(-0.6, 0.12, 0.16);
    const R = quad(s, tex, W, 0.5, muzzR.clone().addScaledVector(s.right, W / 2), { opacity: 0 });
    const L = quad(s, tex, W, 0.5, muzzL.clone().addScaledVector(s.right, -W / 2), { opacity: 0 });
    L.mesh.scale.x = -1;
    const outR = s.right.clone();
    const outL = s.right.clone().negate();
    const ejectR = sdir(s, -0.4, 1);
    const ejectL = sdir(s, 0.4, 1);
    [R, L, R, L, R].forEach((h, i) => {
      const t = i * 0.085;
      const isR = h === R;
      const muzzle = isR ? muzzR : muzzL;
      s.tl.set(h.mat, { opacity: 1 }, t);
      s.tl.set(h.mesh.rotation, { z: (s.rng() - 0.5) * 0.25 }, t);
      s.tl.fromTo(h.obj.scale, { x: 0.55, y: 0.7, z: 1 }, { x: 1.05, y: 1, z: 1, duration: 0.05, ease: 'power2.out', immediateRender: false }, t);
      s.tl.set(h.mat, { opacity: 0 }, t + 0.075);
      s.at(t, () => {
        sparks(s, muzzle, { dir: isR ? outR : outL, cone: 0.3, count: 7, speed: [4, 7], gravity: 2, color: ['#FFF4D6', '#FFB060'] });
        // two hot brass casings per shot, big enough to catch the eye as they tumble down
        s.fx.burst({
          count: 2,
          at: muzzle,
          velocity: { dir: isR ? ejectR : ejectL, cone: 0.45, speed: [1.6, 2.6] },
          life: [0.7, 0.9],
          size: 0.065,
          endScale: 1,
          color: ['#F2C862', '#D9AE55'],
          gravity: 7,
          drag: 0.4,
          shape: 'square',
          blend: 'alpha',
          spin: [-14, 14],
          hot: 0.35,
          intensity: 1,
        });
        s.fx.light(muzzle, { color: '#FFB060', intensity: 6, duration: 0.08, distance: 2.2 });
        s.fx.shake(0.05);
      });
    });
    s.at(0, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 2.1 }));
    s.at(0.42, () => {
      s.fx.sfx('mythic_coin', { volume: 0.18, rate: 2.4 });
      for (const m of [muzzR, muzzL]) smoke(s, m, { count: 7, color: ['#E6E0D6', '#C8C2B8'], size: [0.14, 0.24], rise: [0.3, 0.5], life: [0.8, 1.0], opacity: [0.38, 0.55] });
    });
    s.drop(R.obj, 0.45, 0.05);
    s.drop(L.obj, 0.45, 0.05);
  },

  // Roy Mustang — the snap: his glove's transmutation circle flares, a spark zips over the slab and detonates in a chain.
  'roy-mustang': (s) => {
    const C = s.p(-0.92, 0.3, 0.12);
    emblem(s, drawFlameArray, { at: C, w: 0.62, blend: 'add', hold: 0.22, spin: 1.4, pop: 0.12 });
    s.at(0.03, () => {
      s.fx.sfx('mythic_snap', { volume: 0.5 });
      glint(s, C, { color: '#FFE7A8', size: 0.3 });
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
        s.fx.sphere(b, { radius: 0.13 - i * 0.01, color: '#FF9A3C', duration: 0.2, intensity: 2.2 });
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
        s.fx.light(b, { color: '#FF8A3D', intensity: 6.3, duration: 0.25, distance: 3 });
        s.fx.shake(0.1);
        if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.35, rate: 1.25 });
      }),
    );
  },

  // Shinra Kusakabe — "Devil's Footprints": his soles ignite and a trail of burning footprints dashes across the disc to the slab.
  'shinra-kusakabe': (s) => {
    const tex = canvasTex(s, drawFootprint, 128, 1.7);
    const group = s.fx.add(new THREE.Group());
    // the stride runs diagonally across the front of the disc toward the slab, toes along the path: seen from the
    // camera the soles keep their length instead of collapsing into dots
    const DX = 0.83;
    const DZ = -0.56;
    const yaw = floorYaw(s) + Math.atan2(-DX, -DZ);
    for (let i = 0; i < 4; i++) {
      const side = i % 2 ? 1 : -1;
      const x = -0.87 + DX * 0.34 * i - side * 0.106 * DZ;
      const z = 0.78 + DZ * 0.34 * i + side * 0.106 * DX;
      // alpha-blended (charred sole + glowing rim) so the prints read on the pale disc; HDR at first, then they cool to ember
      const h = quad(s, tex, 0.27, 1.7, floorPt(s, x, z, 0.022), { floor: true, yaw, blend: 'alpha', opacity: 0, parent: group });
      if (side < 0) h.mesh.scale.x = -1;
      h.mat.color.setScalar(1.6);
      const t = i * 0.06;
      pop(s, h, t, { from: 1.5, dur: 0.1, ease: 'power2.out' });
      s.tl.fromTo(h.mat.color, { r: 1.6, g: 1.6, b: 1.6 }, { r: 1, g: 0.45, b: 0.1, duration: 0.45, ease: 'power1.in', immediateRender: false }, t + 0.35);
      s.at(t, () => {
        licks(s, h.obj.position, { count: 5, spread: 0.04, size: [0.07, 0.12], speed: [0.6, 1.2] });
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
    const tip = prop(s, new THREE.SphereGeometry(0.035, 10, 8), glowMat(s, '#FFE3A8', { intensity: 3 }).material);
    tip.position.copy(C).addScaledVector(s.right, Math.cos(phase) * r0).addScaledVector(s.up, Math.sin(phase) * r0 * sq);
    const stop = s.fx.trail(tip, { color: '#FFB126', width: 0.054, length: 9, intensity: 1.95 });
    orbit(s, [tip], { center: C, radius: [r0, 0.98], speed: -TAU / 0.32, dur: 0.32, phase, squash: sq });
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
    s.drop(tip, 0.32, 0.02);
    const card = canvasTex(s, drawHanafuda, 128, 1.75);
    for (const side of [-1, 1]) {
      const h = quad(s, card, 0.217, 1.75, s.p(side * 0.74, 0.67, 0.06), { blend: 'alpha', opacity: 0, anchor: 'top' });
      pop(s, h, 0.3, { from: 0.3, dur: 0.18 });
      s.tl.fromTo(h.mesh.rotation, { z: side * 0.7 }, { z: 0, duration: 0.7, ease: 'elastic.out(1, 0.32)', immediateRender: false }, 0.3);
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
    const tex = canvasTex(s, drawDeadEyeX, 128);
    const marks = [s.p(-0.82, 0.55, 0.1), s.p(0.85, 0.16, 0.1), s.p(-0.78, -0.48, 0.1)];
    s.at(0, () => s.fx.sfx('stat_tick', { volume: 0.5, rate: 0.75 }));
    marks.forEach((m, i) => {
      const h = quad(s, tex, 0.2, 1, m, { blend: 'alpha', opacity: 0 });
      h.mesh.rotation.z = (s.rng() - 0.5) * 0.5;
      pop(s, h, i * 0.08, { from: 1.9, dur: 0.1, ease: 'power3.out' });
      const tf = 0.36 + i * 0.07;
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
    const green = solidMat(s, '#2E7D32', { metal: 0.15, rough: 0.42 });
    const cream = solidMat(s, '#EEDDAA', { metal: 0.05, rough: 0.6 });
    const horn = solidMat(s, '#F5F3EA', { metal: 0.2, rough: 0.35 });
    prop(s, new THREE.SphereGeometry(0.26, 20, 10, 0, TAU, 0, Math.PI / 2), green, undefined, shell);
    const rim = prop(s, new THREE.TorusGeometry(0.26, 0.035, 8, 28), cream, undefined, shell);
    rim.rotation.x = Math.PI / 2;
    for (let i = 0; i < 7; i++) {
      const a = (i / 6) * TAU;
      const el = i === 6 ? Math.PI / 2 : 0.72;
      const dir = new THREE.Vector3(Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el));
      const spike = prop(s, new THREE.ConeGeometry(0.045, 0.13, 8), horn, dir.clone().multiplyScalar(0.27), shell);
      spike.quaternion.setFromUnitVectors(Y_AXIS, dir);
    }
    fly(s, shell, { from: floorPt(s, -1.6, -0.22, 0), to: floorPt(s, 2.0, -0.3, 0), t: 0, dur: 0.38, ease: 'none', spin: [0, 30, 0], arc: 0.04 });
    for (let k = 0; k < 4; k++) {
      s.at(0.08 + k * 0.07, () => sparks(s, shell.position, { count: 6, cone: 0.8, speed: [1.5, 3], gravity: 6, color: ['#FFF1C4', '#FFB347'] }));
    }
    s.drop(shell, 0.38, 0.06);
    const fb = canvasTex(s, drawFireball, 256, 0.5);
    for (let i = 0; i < 3; i++) {
      const y = 1.02 + (i % 2) * 0.14;
      const from = s.p(1.9, y, 0.05);
      const h = quad(s, fb, 0.46, 0.5, from);
      const t = 0.26 + i * 0.08;
      fly(s, h.obj, { from, to: s.p(-2.1, y - 0.06, 0.05), t, dur: 0.5, ease: 'none', arc: 0.05, trail: { color: '#FF8F00', width: 0.1, length: 10, intensity: 2 } });
      s.drop(h.obj, t + 0.5, 0.05);
    }
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.45, rate: 0.8 }));
    s.at(0.26, () => {
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.25 });
      s.fx.light(s.p(1.2, 1.1, 0.2), { color: '#FF8F00', intensity: 9, duration: 0.5, distance: 3 });
    });
    word(s, 'BWAHAHA!', { t: 0.5, at: s.p(0, -1.14, 0.22), w: 1.3, fill: '#FF9F1C', stroke: '#14350F', skew: -0.15, hold: 0.36 });
  },

  // Captain Falcon — FALCON PAUNCH: fire gathers in his fist beside the slab and bursts out as a blazing falcon.
  'captain-falcon': (s) => {
    const F = s.p(0.75, 0.02, 0.22);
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
    const bird = emblem(s, drawFalcon, { t: T, at: F, w: 1.3, aspect: 0.75, blend: 'add', pop: 0.12, hold: 0.3, drift: 1.2, ease: 'expo.out' });
    const B = s.p(1.25, 0.12, 0.1);
    s.tl.to(bird.obj.position, { x: B.x, y: B.y, z: B.z, duration: 0.16, ease: 'expo.out' }, T);
    s.at(T, () => {
      s.fx.sfx('mythic_punch', { volume: 0.5 });
      s.fx.hitStop(0.05);
      s.fx.fov(2.5);
      s.fx.shake(0.22);
      s.fx.shock(F, { strength: 0.022, radius: 0.35, duration: 0.4 });
      s.fx.light(F, { color: '#FFB300', intensity: 6.8, duration: 0.35, distance: 3.5 });
      sparks(s, F, { dir: s.right, cone: 0.5, count: 24, speed: [5, 9], gravity: 1, color: ['#FFF3C4', '#FBC02D'] });
      streaks(s, s.p(1.0, 0.05, 0.1), s.right, { count: 12, spread: [0.2, 0.25, 0.1], color: ['#FFE08A', '#FFFFFF'] });
      licks(s, F, { count: 10, dir: s.right, cone: 0.5, speed: [2.5, 4], size: [0.1, 0.18] });
    });
    word(s, 'FALCON PAUNCH!', { t: T + 0.04, fill: '#FBC02D', stroke: '#0D1B4C', italic: true, skew: -0.2, w: 1.7, hold: 0.42, halo: '#FF6D00' });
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
    const P0 = s.p(-1.8, 1.3, -0.2);
    const P1 = s.p(-0.62, 0.72, -0.35);
    const P2 = s.p(0.58, 1.08, -0.42);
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
    s.at(0.3, () => {
      s.fx.sfx('mythic_explosion', { volume: 0.38, rate: 1.35 });
      s.fx.sphere(P2, { radius: 0.42, color: '#EC407A', duration: 0.4, intensity: 3 });
      flakes(s, P2, { shape: 'square', color: ['#EC407A', '#29B6F6', '#F8BBD0', '#7E57C2'], count: 30, spread: 0.12, speed: [1.5, 3.2], cone: Math.PI, gravity: 2.4, size: [0.03, 0.055] });
      sparks(s, P2, { count: 14, color: ['#B3E5FC', '#29B6F6', '#FFFFFF'] });
      s.fx.light(P2, { color: '#FF5FA2', intensity: 5.9, duration: 0.4, distance: 3.5 });
      s.fx.shake(0.15);
    });
    emblem(s, drawGraffiti, { t: 0.33, at: s.p(0.62, 0.98, -0.55), w: 1.1, blend: 'alpha', hold: 0.45, drift: 1.06, pop: 0.14 });
  },

  // Joker (P5) — "Persona!": the white mask is torn off in a burst of blue flame, then the red calling card flicks in and sticks.
  'joker-p5': (s) => {
    const M = s.p(0, 1.02, 0.22);
    const g = facingGroup(s, M);
    const mask = prop(s, maskGeo(), solidMat(s, '#F4F4F2', { metal: 0.1, rough: 0.32 }), undefined, g);
    mask.scale.setScalar(1.35);
    popIn(s, g, 0, 0.1, 1, 'back.out(2)');
    const away = s.p(0.95, 1.95, 0.45);
    s.tl.to(g.position, { x: away.x, y: away.y, z: away.z, duration: 0.22, ease: 'power3.out' }, 0.14);
    s.tl.to(g.rotation, { x: '+=3', y: '+=1.5', z: '+=4', duration: 0.22, ease: 'power2.out' }, 0.14);
    s.drop(g, 0.34, 0.08);
    s.at(0.14, () => {
      s.fx.sfx('clash_crack', { volume: 0.3, rate: 1.25 });
      licks(s, M, { count: 26, color: ['#E3F2FF', '#6FA8FF', '#2142FF'], spread: [0.25, 0.05, 0.05], cone: 0.8, speed: [1.2, 2.6], size: [0.12, 0.22], life: [0.25, 0.45] });
      embers(s, M, { count: 14, color: ['#BBDEFB', '#448AFF'], spread: 0.3 });
      s.fx.burst({ count: 8, at: M, velocity: { dir: [0, 1, 0], cone: 1, speed: [1, 2] }, life: [0.5, 0.8], size: [0.02, 0.035], color: '#8B0010', gravity: 6, drag: 0.5, shape: 'dot', blend: 'alpha', intensity: 1 });
      s.fx.light(M, { color: '#4D7CFF', intensity: 12, duration: 0.4, distance: 3 });
      s.fx.fov(2);
      s.fx.shake(0.14);
    });
    // the card is pinned onto the slab's lower-right corner, in front of the glass
    const from = s.p(1.9, -0.95, 0.3);
    const stick = s.p(0.42, -0.5, 0.16);
    const card = sprite(s, { draw: drawCallingCard, w: 0.55, aspect: 0.62, at: from, blend: 'alpha' });
    fly(s, card.obj, { from, to: stick, t: 0.36, dur: 0.16, ease: 'power3.out' });
    s.tl.fromTo(card.mesh.rotation, { z: 7 }, { z: -0.32, duration: 0.16, ease: 'power3.out', immediateRender: false }, 0.36);
    s.tl.fromTo(card.obj.scale, { x: 1.12, y: 1.12, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'back.out(3)', immediateRender: false }, 0.52);
    s.at(0.36, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.3 }));
    s.at(0.52, () => {
      glint(s, s.p(0.62, -0.38, 0.2), { size: 0.24 });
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
    const hourG = new THREE.BoxGeometry(0.035, 0.62, 0.012);
    hourG.translate(0, 0.31, 0);
    const minG = new THREE.BoxGeometry(0.022, 1.0, 0.01);
    minG.translate(0, 0.5, 0);
    const hour = prop(s, hourG, handMat, undefined, hands);
    const minute = prop(s, minG, handMat, undefined, hands);
    popIn(s, hands, 0, 0.2, 1, 'power2.out');
    // the hands race round to midnight
    s.tl.fromTo(minute.rotation, { z: TAU * 1.25 }, { z: 0, duration: 0.7, ease: 'power2.inOut' }, 0);
    s.tl.fromTo(hour.rotation, { z: 1.0 }, { z: 0, duration: 0.7, ease: 'power2.inOut' }, 0);
    s.drop(hands, 0.85, 0.2);
    s.at(0, () => s.fx.sfx('mythic_timestop', { volume: 0.25, rate: 1.3 }));
    // Rakuyo: the long blade and the short one fly in from both sides and cross in an X above the slab
    const X = s.p(0, 1.06, -0.25);
    const steel = solidMat(s, '#D7DCE3', { metal: 0.95, rough: 0.18, emissive: '#D2203A', emissiveIntensity: 0 });
    const hiltMat = solidMat(s, '#2A1418', { metal: 0.4, rough: 0.6 });
    const angles = [Math.PI / 4, (3 * Math.PI) / 4];
    [
      { len: 1.1, from: s.p(-1.8, 1.45, -0.25), spin: 1 },
      { len: 0.78, from: s.p(1.8, 1.45, -0.25), spin: -1 },
    ].forEach((b, i) => {
      const g = facingGroup(s, b.from);
      const inner = s.fx.add(new THREE.Group(), g);
      const L = b.len;
      prop(
        s,
        shapeGeo(
          [
            [0, 0],
            [0.05, 0.022],
            [L * 0.8, 0.05],
            [L, 0],
            [L * 0.8, 0.018],
            [0.05, -0.022],
          ],
          0.012,
        ),
        steel,
        undefined,
        inner,
      );
      prop(s, new THREE.BoxGeometry(0.16, 0.035, 0.03), hiltMat, [-L / 2 - 0.07, 0, 0], inner);
      fly(s, g, { from: b.from, to: X, t: 0.08, dur: 0.18, ease: 'power3.out' });
      s.tl.fromTo(inner.rotation, { z: angles[i]! + b.spin * TAU * 1.5 }, { z: angles[i]!, duration: 0.18, ease: 'power3.out', immediateRender: false }, 0.08);
      s.drop(g, 0.88, 0.2);
    });
    s.at(0.08, () => s.fx.sfx('mythic_sword_draw', { volume: 0.45 }));
    s.at(0.26, () => {
      sparks(s, X, { count: 16, color: ['#FFFFFF', '#FFC9D2'] });
      glint(s, X, { size: 0.32 });
      s.fx.shake(0.08);
    });
    // blood-fire: the steel blushes crimson and burns
    s.tl.to(steel, { emissiveIntensity: 2.4, duration: 0.14, ease: 'power2.in' }, 0.3);
    s.at(0.32, () => {
      for (const ang of angles) {
        for (const d of [-0.42, -0.2, 0.2, 0.42]) {
          const at = X.clone().addScaledVector(s.right, Math.cos(ang) * d).addScaledVector(s.up, Math.sin(ang) * d);
          licks(s, at, { count: 4, color: ['#FFB3BE', '#E0213F', '#7A0A1E'], size: [0.09, 0.15], speed: [0.6, 1.3] });
        }
      }
      flakes(s, X, { shape: 'dot', color: ['#7A0A1E', '#B0122E'], count: 10, spread: 0.3, speed: [0.5, 1.5], gravity: 5, size: [0.02, 0.035] });
      s.fx.light(X, { color: '#E0213F', intensity: 11, duration: 0.5, distance: 3 });
      s.fx.fov(1.5);
      s.fx.shake(0.1);
    });
  },

  // Ridley — leathery wings unfurl behind the slab, plasma breath rains three fireballs on the disc, the barbed tail lashes past.
  ridley: (s) => {
    const WING: [number, number][] = [
      [0, 0],
      [0.28, 0.36],
      [0.62, 0.6],
      [0.98, 0.66],
      [1.34, 0.52],
      [1.12, 0.36],
      [1.16, 0.12],
      [0.9, 0.2],
      [0.84, -0.12],
      [0.6, 0.02],
      [0.46, -0.3],
      [0.3, -0.06],
      [0.1, -0.18],
    ];
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [x, y] of WING) {
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const wingMat = solidMat(s, '#2A0E4A', { metal: 0.3, rough: 0.55, emissive: '#7B1FA2', emissiveIntensity: 0.35 });
    for (const side of [-1, 1]) {
      const root = facingGroup(s, s.p(side * 0.3, 0.55, -0.38));
      root.scale.x = side;
      const hinge = s.fx.add(new THREE.Group(), root);
      // shapeGeo centres the wing on its bounds: shift it back so the hinge sits at the wing root
      prop(s, shapeGeo(WING, 0.02), wingMat, [(minX + maxX) / 2, (minY + maxY) / 2, 0], hinge);
      s.tl.fromTo(hinge.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'power3.out' }, 0);
      s.tl.fromTo(hinge.rotation, { z: -1.3 }, { z: 0.06, duration: 0.24, ease: 'power3.out' }, 0);
      s.tl.to(hinge.rotation, { z: -0.28, duration: 0.1, ease: 'power2.in' }, 0.3);
      s.tl.to(hinge.rotation, { z: 0.04, duration: 0.16, ease: 'power2.out' }, 0.4);
      s.tl.to(hinge.rotation, { z: -1.1, duration: 0.2, ease: 'power2.in' }, 0.82);
      s.drop(root, 0.9, 0.15);
    }
    s.at(0, () => s.fx.sfx('mythic_wings', { volume: 0.5 }));
    s.at(0.36, () => {
      for (const x of [-1.5, 1.5]) motes(s, s.p(x, 0.95, -0.38), { count: 8, spread: 0.25, color: ['#B388FF', '#FF7043'], speed: [0.3, 0.9] });
    });
    // plasma breath from above the slab
    const mouth = s.p(0, 1.22, -0.1);
    [floorPt(s, -0.82, 0.38, 0.05), floorPt(s, 0.86, 0.22, 0.05), floorPt(s, -0.5, -0.45, 0.05)].forEach((tg, i) => {
      const ball = prop(s, new THREE.SphereGeometry(0.07, 12, 10), glowMat(s, '#FFB070', { intensity: 3.2 }).material, mouth);
      const t = 0.38 + i * 0.07;
      fly(s, ball, {
        from: mouth,
        to: tg,
        t,
        dur: 0.16,
        arc: 0.12,
        ease: 'power1.in',
        trail: { color: '#B388FF', width: 0.07, length: 12, intensity: 2.2 },
        onArrive: () => {
          licks(s, tg, { count: 9, color: ['#FFE0B2', '#FF7043', '#7B1FA2'], cone: 0.7, speed: [0.8, 1.8], size: [0.1, 0.18] });
          sparks(s, tg, { count: 7, color: ['#FFE0B2', '#FF7043'] });
          s.fx.shockwave(tg, { radius: 0.38, color: '#FF7043', duration: 0.32, facing: 'y', thickness: 0.12 });
          s.fx.light(tg, { color: '#FF7043', intensity: 8, duration: 0.25, distance: 2.5 });
          if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.3, rate: 1.5 });
        },
      });
      s.drop(ball, t + 0.16, 0.02);
    });
    // the barbed tail whips beneath the slab
    const tailFrom = s.p(-1.6, -0.98, 0.05);
    const tail = facingGroup(s, tailFrom);
    const tip = new THREE.ConeGeometry(0.06, 0.24, 4);
    tip.rotateZ(-Math.PI / 2);
    prop(s, tip, solidMat(s, '#3B1460', { metal: 0.4, rough: 0.4, emissive: '#FF7043', emissiveIntensity: 0.3 }), undefined, tail);
    fly(s, tail, { from: tailFrom, to: s.p(1.7, -0.72, -0.05), t: 0.58, dur: 0.2, arc: 0.1, ease: 'power2.inOut', trail: { color: '#9C27B0', width: 0.09, length: 12, intensity: 2 } });
    s.drop(tail, 0.8, 0.04);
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
    // a big, readable rope-dart: the kunai at 2×, the tip biting into the slab's left edge
    kunai.scale.setScalar(2);
    const rope = prop(s, rodGeo(0.018), solidMat(s, '#D2B07A', { metal: 0, rough: 0.85 }));
    const A = s.p(-2.5, 0.16, 0.35);
    const G = s.p(-0.84, 0.12, 0.1);
    const tipW = s.p(-0.44, 0.12, 0.1);
    const ringW = new THREE.Vector3();
    const un = s.fx.onUpdate(() => {
      ring.getWorldPosition(ringW);
      span(rope, A, ringW);
    });
    fly(s, kunai, { from: A, to: G, t: 0, dur: 0.1, ease: 'power2.in' });
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.5 }));
    s.at(0.1, () => {
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.3 });
      sparks(s, tipW, { count: 14, dir: s.right.clone().negate(), cone: 0.9 });
      glint(s, tipW, { size: 0.24 });
      s.fx.hitStop(0.04);
      s.fx.shake(0.12);
    });
    // the rope quivers taut
    s.tl.to(kunai.position, { y: G.y + 0.015, duration: 0.03, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.12);
    word(s, 'GET OVER HERE!', { t: 0.14, fill: '#F2C200', stroke: '#1A1A1A', italic: true, skew: -0.12, w: 1.6, hold: 0.42, halo: '#FF4A1A' });
    // ...and the yank
    fly(s, kunai, { from: G, to: A, t: 0.42, dur: 0.14, ease: 'power2.in' });
    s.at(0.42, () => {
      licks(s, tipW, { count: 16, color: ['#FFF3B0', '#FFB000', '#FF4A1A'], cone: 0.8, speed: [1, 2.2], size: [0.12, 0.2] });
      embers(s, tipW, { count: 10, color: ['#FFD54F', '#FF4A1A'] });
      s.fx.light(tipW, { color: '#FF8A1A', intensity: 9, duration: 0.35, distance: 2.5 });
    });
    s.drop(kunai, 0.56, 0.02);
    s.drop(rope, 0.56, 0.02);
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
      const P = floorPt(s, Math.cos(phi) * 0.72, Math.sin(phi) * 0.72, 0);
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
      s.fx.slash(s.p(-0.8, 0.3, 0.05), { facing: 'camera', angle: 1.3, length: 1.9, width: 0.13, curve: -0.22, color: '#FF5A1F', intensity: 4.5, duration: 0.34 });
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
    const swordFrom = s.p(-0.85, -1.3, 0.1);
    const sword = facingGroup(s, swordFrom);
    const inner = s.fx.add(new THREE.Group(), sword);
    inner.rotation.z = -0.25;
    const blade = prop(s, new THREE.BoxGeometry(0.1, 0.74, 0.028), solidMat(s, '#9EA3AA', { metal: 0.85, rough: 0.32, emissive: '#FF3D00', emissiveIntensity: 0.6 }), [0, 0.42, 0], inner);
    prop(s, new THREE.BoxGeometry(0.05, 0.6, 0.032), solidMat(s, '#B71C1C', { metal: 0.5, rough: 0.4, emissive: '#FF5A1F', emissiveIntensity: 0.8 }), [0, 0.4, 0], inner);
    prop(s, new THREE.BoxGeometry(0.26, 0.05, 0.05), solidMat(s, '#3A3A3A', { metal: 0.7, rough: 0.4 }), [0, 0.03, 0], inner);
    prop(s, new THREE.CylinderGeometry(0.025, 0.025, 0.18, 8), solidMat(s, '#1E1E1E', { metal: 0.1, rough: 0.8 }), [0, -0.08, 0], inner);
    fly(s, sword, { from: swordFrom, to: s.p(-0.72, 1.2, 0.08), t: 0.3, dur: 0.26, ease: 'power3.out' });
    let stopTrail: ((fade?: number) => void) | null = null;
    s.at(0.3, () => {
      stopTrail = s.fx.trail(blade, { offset: [0, 0.37, 0], color: '#FF6A1A', width: 0.18, length: 14, intensity: 2.4 });
    });
    s.at(0.58, () => stopTrail?.(0.2));
    s.drop(sword, 0.64, 0.12);
    word(s, "LET'S ROCK!", { t: 0.5, fill: '#F5F5F5', stroke: '#B71C1C', halo: '#FF3D00', skew: -0.18, w: 1.5, hold: 0.34 });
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
    const atlas = canvasTex(s, drawBoons, 384, 1 / 3);
    const C = s.p(0, 0.04, -0.15);
    const dur = 0.48;
    const speed = 5.2;
    const phase = 0.4;
    const r1 = 1.04;
    const orbs = [0, 1, 2].map((i) => {
      const h = quad(s, atlas, 0.457, 1, C, { cell: [i, 3] as const });
      pop(s, h, i * 0.05, { from: 0.2, dur: 0.18 });
      return h;
    });
    orbit(s, orbs.map((o) => o.obj), { center: C, radius: [1.45, r1], speed, dur, phase });
    s.at(0, () => s.fx.sfx('rarity_rare', { volume: 0.25, rate: 1.25 }));
    // the choice: Zeus' boon (orb 0) sinks into the slab, the others fade away
    const sink = s.center.clone().addScaledVector(s.toCam, 0.06);
    const zeus = orbs[0]!;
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
    // raised so the eyes and the maw clear the slab top (~0.8); the flame crown stays inside the frame
    const face = emblem(s, drawDreadFace, { at: s.p(0, 0.64, -0.62), w: 2.25, aspect: 1.05, px: 384, blend: 'alpha', opacity: 0.95, pop: 0.22, hold: 0.68, ease: 'back.out(1.6)' });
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
    emblem(s, drawLoopRing, { t: 0.28, at: s.p(0, 0.9, -0.36), w: 1.8, blend: 'add', opacity: 0.85, pop: 0.1, hold: 0.16, spin: -9 });
    s.at(0.28, () => {
      s.fx.sfx('mythic_timestop', { volume: 0.3, rate: 1.2 });
      motes(s, s.p(0, 0.9, -0.3), { count: 18, spread: 0.75, color: ['#76FF7A', '#B9F6CA'], speed: [0.2, 0.5] });
    });
    s.tl.to(face.obj.scale, { x: 0.55, y: 0.55, z: 0.55, duration: 0.1, ease: 'power2.in' }, 0.3);
    // ...and the same roar plays again
    s.tl.to(face.obj.scale, { x: 1.04, y: 1.04, z: 1.04, duration: 0.2, ease: 'back.out(1.8)' }, 0.42);
    s.at(0.42, roar);
  },

  // Ghost Rider — a hellfire chain lashes over the slab, then the burning wheel tears past beneath it, scorching a tyre track into the disc.
  'ghost-rider': (s) => {
    const chain = s.fx.add(new THREE.Group());
    const linkMat = solidMat(s, '#3A3A3A', { metal: 0.9, rough: 0.35, emissive: '#FF5A00', emissiveIntensity: 1.3 });
    const N = 10;
    const links: THREE.Mesh[] = [];
    for (let i = 0; i < N; i++) {
      const l = prop(s, new THREE.TorusGeometry(0.042, 0.013, 6, 12), linkMat, undefined, chain);
      l.visible = false;
      links.push(l);
    }
    const C = s.p(0, 0.05, -0.1);
    const R = 0.98;
    const th0 = Math.PI * 1.12;
    const th1 = -Math.PI * 0.14;
    const camQ = s.fx.camera.quaternion.clone();
    const st = { h: 0 };
    s.tl.to(
      st,
      {
        h: 1,
        duration: 0.36,
        ease: 'power2.out',
        onUpdate: () => {
          for (let i = 0; i < N; i++) {
            const u = Math.min(1, st.h - i * 0.05);
            const l = links[i]!;
            l.visible = u > 0;
            if (u <= 0) continue;
            const th = th0 + (th1 - th0) * u;
            l.position.copy(C).addScaledVector(s.right, Math.cos(th) * R).addScaledVector(s.up, Math.sin(th) * R);
            l.quaternion.copy(camQ);
            l.rotateZ(th - Math.PI / 2);
            if (i % 2) l.rotateX(Math.PI / 2);
          }
        },
      },
      0,
    );
    s.at(0, () => s.fx.sfx('vfx_mech', { volume: 0.3, rate: 1.35 }));
    for (let k = 0; k < 4; k++) s.at(0.06 + k * 0.08, () => licks(s, links[0]!.position, { count: 4, size: [0.08, 0.13], speed: [0.6, 1.3] }));
    s.drop(chain, 0.5, 0.15);
    // the wheel of fire and its scorched track, on the front half of the disc (alpha + HDR tint: it glows, then chars)
    const TZ = 0.45;
    const track = quad(s, canvasTex(s, drawTyreTrack, 512, 0.11), 1.56, 0.11, floorPt(s, -0.78, TZ, 0.024), { floor: true, anchor: 'left', blend: 'alpha', opacity: 0 });
    track.mesh.scale.x = 0.001;
    track.mat.color.setScalar(1.6);
    s.tl.set(track.mat, { opacity: 1 }, 0.36);
    s.tl.to(track.mesh.scale, { x: 1, duration: 0.24, ease: 'none' }, 0.36);
    s.tl.to(track.mat.color, { r: 0.6, g: 0.15, b: 0.05, duration: 0.5 }, 0.62);
    s.drop(track.obj, 0.95, 0.25);
    const wheel = prop(s, new THREE.TorusGeometry(0.2, 0.055, 10, 28), solidMat(s, '#1A1A1A', { metal: 0.4, rough: 0.6, emissive: '#FF5A00', emissiveIntensity: 1.1 }));
    fly(s, wheel, {
      from: floorPt(s, -1.5, TZ, 0.255),
      to: floorPt(s, 1.6, TZ, 0.255),
      t: 0.32,
      dur: 0.3,
      ease: 'none',
      spin: [0, 0, -24],
      trail: { color: '#FF5A00', width: 0.32, length: 14, intensity: 2.4 },
    });
    s.at(0.32, () => s.fx.sfx('card_whoosh', { volume: 0.45, rate: 0.7 }));
    for (let k = 0; k < 4; k++) s.at(0.4 + k * 0.05, () => licks(s, floorPt(s, -0.6 + k * 0.4, TZ, 0.02), { count: 5, size: [0.08, 0.14] }));
    s.drop(wheel, 0.62, 0.04);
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
    const E = s.p(0.95, 1.5, -0.55);
    const E1 = E.clone().addScaledVector(s.right, -0.045);
    const E2 = E.clone().addScaledVector(s.right, 0.045);
    const Ha = floorPt(s, -0.85, -0.3, 0.02);
    const Hb = floorPt(s, 0.8, -0.12, 0.02);
    const beamMat = glowMat(s, '#FF2A1A', { intensity: 4.5 }).material;
    const b1 = prop(s, rodGeo(0.016), beamMat);
    const b2 = prop(s, rodGeo(0.016), beamMat);
    b1.visible = false;
    b2.visible = false;
    const H = new THREE.Vector3();
    const H2 = new THREE.Vector3();
    const st = { u: 0 };
    const place = () => {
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
    // a nice glass of milk
    const glassG = s.fx.add(new THREE.Group());
    floorPt(s, -0.74, 0.3, 0, glassG.position);
    const gGeo = new THREE.CylinderGeometry(0.072, 0.062, 0.22, 20, 1, true);
    gGeo.translate(0, 0.11, 0);
    prop(s, gGeo, solidMat(s, '#E8F1F5', { metal: 0, rough: 0.05, opacity: 0.32 }), undefined, glassG);
    const mGeo = new THREE.CylinderGeometry(0.066, 0.058, 0.18, 20);
    mGeo.translate(0, 0.09, 0);
    const milk = prop(s, mGeo, solidMat(s, '#FAFAF5', { metal: 0, rough: 0.4 }), undefined, glassG);
    popIn(s, glassG, 0.5, 0.2, 1, 'back.out(2.6)');
    const rim = glassG.position.clone().setY(glassG.position.y + 0.24);
    s.at(0.5, () => {
      s.fx.sfx('rarity_rare', { volume: 0.2, rate: 1.8 });
      glint(s, rim, { size: 0.2 });
    });
    s.tl.to(milk.scale, { y: 0.08, duration: 0.28, ease: 'power1.in' }, 0.72);
    s.drop(glassG, 1.04, 0.18);
  },

  // Sauron — the One Ring drops and spins like a coin, its fiery script flaring; the lidless Eye opens behind the slab, its slit pupil darting about, then shuts.
  sauron: (s) => {
    const R = floorPt(s, -0.6, 0.42, 0.115);
    const ring = s.fx.add(new THREE.Group());
    const gold = solidMat(s, '#E2B33C', { metal: 1, rough: 0.16, emissive: '#FF6F00', emissiveIntensity: 0 });
    prop(s, new THREE.TorusGeometry(0.095, 0.02, 14, 40), gold, undefined, ring);
    const script = glowMat(s, '#FF8A1F', { intensity: 3, opacity: 0 });
    prop(s, new THREE.TorusGeometry(0.095, 0.023, 10, 40), script.material, undefined, ring);
    fly(s, ring, { from: R.clone().setY(R.y + 0.9), to: R, t: 0, dur: 0.17, ease: 'power2.in' });
    s.tl.to(ring.rotation, { y: 20, duration: 0.75, ease: 'power2.out' }, 0.17);
    s.tl.to(gold, { emissiveIntensity: 1.3, duration: 0.12 }, 0.17);
    s.tl.to(script.opacity, { value: 0.75, duration: 0.12 }, 0.17);
    s.tl.to(script.opacity, { value: 0, duration: 0.3 }, 0.62);
    s.tl.to(ring.rotation, { x: -Math.PI / 2, duration: 0.12, ease: 'power2.in' }, 0.86);
    s.tl.to(ring.position, { y: R.y - 0.093, duration: 0.12, ease: 'power2.in' }, 0.86);
    const base = R.clone().setY(R.y - 0.1);
    s.at(0.17, () => {
      s.fx.sfx('mythic_coin', { volume: 0.35, rate: 0.85 });
      sparks(s, base, { count: 8, color: ['#FFE7A8', '#FF8A1F'], speed: [1.2, 2.5] });
    });
    s.drop(ring, 1.02, 0.2);
    // the Eye
    const eye = sprite(s, { draw: drawEye, w: 2.3, aspect: 0.5, px: 512, at: s.p(0, 0.98, -0.72), blend: 'add', opacity: 0 });
    const P0 = s.p(0, 0.98, -0.68);
    const pupil = facingGroup(s, P0);
    const pm = prop(s, new THREE.BoxGeometry(0.07, 0.62, 0.01), solidMat(s, '#050302', { metal: 0, rough: 1 }), undefined, pupil);
    pm.renderOrder = 31;
    eye.obj.scale.set(1, 0.02, 1);
    pupil.scale.set(1, 0.02, 1);
    s.tl.set(eye.mat, { opacity: 1 }, 0.16);
    s.tl.to([eye.obj.scale, pupil.scale], { y: 1, duration: 0.22, ease: 'power3.out' }, 0.16);
    s.at(0.16, () => {
      s.fx.sfx('mythic_rumble', { volume: 0.45 });
      s.fx.light(s.p(0, 0.98, -0.95), { color: '#FF6F00', intensity: 9, duration: 0.7, attack: 0.15, distance: 3.5 });
    });
    s.at(0.22, () => {
      for (const x of [-1, 1]) licks(s, s.p(x * 0.92, 0.98, -0.7), { count: 8, dir: sdir(s, x, 0.4), cone: 0.5, speed: [1, 2], size: [0.12, 0.2] });
    });
    // the pupil dilates, then darts left, right... and settles on you
    s.tl.to(pupil.scale, { x: 2.3, duration: 0.08, ease: 'power2.out' }, 0.36);
    s.tl.to(pupil.scale, { x: 1, duration: 0.2, ease: 'power2.inOut' }, 0.46);
    const PL = s.p(-0.24, 0.96, -0.68);
    const PR = s.p(0.22, 0.99, -0.68);
    s.tl.to(pupil.position, { x: PL.x, y: PL.y, z: PL.z, duration: 0.08, ease: 'power3.out' }, 0.5);
    s.tl.to(pupil.position, { x: PR.x, y: PR.y, z: PR.z, duration: 0.1, ease: 'power3.out' }, 0.64);
    s.tl.to(pupil.position, { x: P0.x, y: P0.y, z: P0.z, duration: 0.07, ease: 'power3.out' }, 0.78);
    s.tl.to([eye.obj.scale, pupil.scale], { y: 0.02, duration: 0.12, ease: 'power2.in' }, 0.92);
    s.drop(eye.obj, 1.04, 0.04);
    s.drop(pupil, 1.04, 0.04);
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
    floorPt(s, 0.66, 0.34, 0, cup.position);
    const porcelain = solidMat(s, '#F2EBDD', { metal: 0.05, rough: 0.25 });
    prop(s, new THREE.CylinderGeometry(0.11, 0.1, 0.012, 22), porcelain, [0, 0.006, 0], cup);
    prop(s, new THREE.CylinderGeometry(0.072, 0.05, 0.085, 20, 1, true), porcelain, [0, 0.055, 0], cup);
    prop(s, new THREE.CylinderGeometry(0.067, 0.067, 0.004, 20), solidMat(s, '#A8641E', { metal: 0, rough: 0.15, emissive: '#5A3008', emissiveIntensity: 0.4 }), [0, 0.085, 0], cup);
    const handle = prop(s, new THREE.TorusGeometry(0.026, 0.007, 6, 12, Math.PI), porcelain, [0.075, 0.058, 0], cup);
    handle.rotation.z = -Math.PI / 2;
    const lip = prop(s, new THREE.TorusGeometry(0.072, 0.004, 6, 32), solidMat(s, '#BE812C', { metal: 0.52, rough: 0.24 }), [0, 0.096, 0], cup);
    lip.rotation.x = Math.PI / 2;
    popIn(s, cup, 0.44, 0.2, 2.12, 'back.out(2.4)');
    const steamAt = cup.position.clone().setY(cup.position.y + 0.22);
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
