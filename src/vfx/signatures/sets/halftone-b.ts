import * as THREE from 'three/webgpu';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
  emblem,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  motes,
  path,
  poly,
  popIn,
  prop,
  radial,
  shapeGeo,
  smoke,
  solidMat,
  sparks,
  sprite,
  spriteMat,
  starShape,
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "halftone-b" (see ../kit.ts for the contract).
 *
 * Cartoon / comic pickers. The HALFTONE archetype already owns the printed starburst behind the slab and the
 * onomatopoeia in the top-right corner (still on screen for ~0.4 s after `sig`), so every flourish here is a
 * toon prop or gag that frames the slab from the left, the bottom, the pedestal or from behind — never over
 * the portrait for more than an instant.
 */

const TAU = Math.PI * 2;
const INK = '#141418';
const PAPER = '#F2EDE4';
const SKIN = '#F2C7A0';
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _hr = new THREE.Vector3();
const _hz = new THREE.Vector3();

/* ── rigs & small builders ───────────────────────────────────────────────── */

/** Screen-aligned rig at the slab centre: children use slab-plane coords (x right, y up, z toward camera). */
function frame(s: Sig): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(s.center);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** Point on the pedestal top: x along the camera's horizontal right, z toward the camera (horizontal). */
function floorPt(s: Sig, x: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  _hr.set(s.right.x, 0, s.right.z).normalize();
  _hz.set(s.toCam.x, 0, s.toCam.z).normalize();
  return out.copy(s.disc).addScaledVector(_hr, x).addScaledVector(_hz, z).setY(s.disc.y + 0.012);
}

/** Upright rig standing on the pedestal: x = horizontal screen-right, y = world up, z = toward the camera. */
function stand(s: Sig, x: number, z: number): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  floorPt(s, x, z, g.position);
  g.rotation.set(0, Math.atan2(s.toCam.x, s.toCam.z), 0);
  return g;
}

function group(s: Sig, parent: THREE.Object3D, x = 0, y = 0, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  g.position.set(x, y, z);
  return g;
}

function part(s: Sig, parent: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, x = 0, y = 0, z = 0): THREE.Mesh {
  return prop(s, geo, mat, [x, y, z], parent);
}

/** Flat textured card inside a rig. */
function flat(s: Sig, parent: THREE.Object3D, mat: THREE.Material, w: number, h: number, x = 0, y = 0, z = 0): THREE.Mesh {
  const m = part(s, parent, new THREE.PlaneGeometry(w, h), mat, x, y, z);
  m.renderOrder = 30;
  return m;
}

/** Cylinder whose base sits at the origin and grows along +y (scale.y = length for unit rods). */
function rodGeo(r: number, len = 1, seg = 8, rTop = r): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(rTop, r, len, seg);
  g.translate(0, len / 2, 0);
  return g;
}

/** In-plane rotation (about z) that points local +y along (dx, dy). */
const aim = (dx: number, dy: number): number => Math.atan2(-dx, dy);

function sfx(s: Sig, t: number, key: string, volume: number, rate = 1): void {
  s.at(t, () => s.fx.sfx(key, { volume, rate }));
}

/* ── canvas drawings ─────────────────────────────────────────────────────── */

function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function inked(c: CanvasRenderingContext2D, fill: string, lw = 8): void {
  c.fillStyle = fill;
  c.fill();
  c.strokeStyle = INK;
  c.lineWidth = lw;
  c.stroke();
}

function blob(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, 0, 0, TAU);
}

/** Ace Attorney pointing hand (512×256), drawn pointing right then mirrored so it points LEFT. */
const drawPointer =
  (sleeve: string): Draw =>
  (c, w) => {
    c.save();
    c.translate(w, 0);
    c.scale(-w / 512, w / 512);
    rrect(c, -10, 66, 168, 132, 14);
    inked(c, sleeve, 9);
    rrect(c, 148, 70, 36, 124, 10);
    inked(c, PAPER, 9);
    rrect(c, 280, 94, 212, 42, 21);
    inked(c, SKIN, 9);
    rrect(c, 178, 86, 138, 110, 34);
    inked(c, SKIN, 9);
    c.beginPath();
    c.ellipse(262, 96, 52, 22, -0.1, 0, TAU);
    inked(c, SKIN, 8);
    c.strokeStyle = INK;
    c.lineWidth = 7;
    for (const y of [140, 161, 181]) {
      c.beginPath();
      c.moveTo(250, y);
      c.lineTo(306, y - 2);
      c.stroke();
    }
    c.restore();
  };

/** Serif puzzle glyph ("?" / "!") with ink keyline and a warm halo. */
const drawGlyph =
  (ch: string, fill: string): Draw =>
  (c, w, h) => {
    glow(c, fill, 16, () => text(c, ch, { x: w / 2, y: h * 0.54, size: h * 0.8, font: 'serif', weight: 700, fill, stroke: INK, lineWidth: 12 }));
  };

/** Loan tag (256×128). */
const drawTag: Draw = (c, w, h) => {
  poly(c, [[10, h / 2], [52, 10], [w - 8, 10], [w - 8, h - 10], [52, h - 10]], { fill: PAPER, stroke: INK, lineWidth: 6 });
  c.fillStyle = INK;
  c.beginPath();
  c.arc(42, h / 2, 8, 0, TAU);
  c.fill();
  text(c, '-98.000', { x: w * 0.6, y: h * 0.42, size: h * 0.36, font: 'mono', weight: 800, fill: '#2E7D32', maxWidth: w * 0.68 });
  text(c, 'BELL · MUTUO', { x: w * 0.6, y: h * 0.76, size: h * 0.14, font: 'mono', weight: 700, fill: INK });
};

/** Racket string bed (128², clipped to a circle). */
const drawStrings =
  (col: string): Draw =>
  (c, w, h) => {
    c.save();
    c.beginPath();
    c.arc(w / 2, h / 2, w / 2 - 2, 0, TAU);
    c.clip();
    c.fillStyle = 'rgba(255,255,255,0.08)';
    c.fillRect(0, 0, w, h);
    c.strokeStyle = col;
    c.lineWidth = 2.5;
    for (let i = 8; i < w; i += 14) {
      c.beginPath();
      c.moveTo(i, 0);
      c.lineTo(i, h);
      c.stroke();
      c.beginPath();
      c.moveTo(0, i);
      c.lineTo(w, i);
      c.stroke();
    }
    c.restore();
  };

/** Top-down ant (128², head up): dark body and legs with a thin pale rim so it reads on the travertine. */
const ANT_LEGS = [
  [52, 22, 40, 34, 26],
  [58, 26, 60, 38, 64],
  [64, 22, 78, 32, 100],
] as const;
const drawAnt: Draw = (c, w) => {
  c.scale(w / 128, w / 128);
  const legs = (col: string, lw: number) => {
    c.strokeStyle = col;
    c.lineWidth = lw;
    for (const sd of [-1, 1]) {
      for (const [y0, kx, ky, fx, fy] of ANT_LEGS) {
        c.beginPath();
        c.moveTo(64, y0);
        c.lineTo(64 + sd * kx, ky);
        c.lineTo(64 + sd * fx, fy);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(64 + sd * 4, 24);
      c.quadraticCurveTo(64 + sd * 8, 6, 64 + sd * 24, 4);
      c.stroke();
    }
  };
  // near-black red body, dark legs, thin pale body rim: crisp against the travertine
  legs('#2A0B08', 7);
  for (const [col, g] of [['#FFD8CC', 2.5], ['#3A0D0A', 0]] as const) {
    c.fillStyle = col;
    blob(c, 64, 92, 16 + g, 22 + g);
    c.fill();
    blob(c, 64, 58, 9 + g, 12 + g);
    c.fill();
    blob(c, 64, 32, 11 + g, 10 + g);
    c.fill();
  }
  // red sheen: still the red ants of the intent
  c.fillStyle = '#D2392B';
  blob(c, 59, 86, 6, 10);
  c.fill();
  blob(c, 60, 29, 4, 3.5);
  c.fill();
};

/** Rabbit hole decal (256²): lumpy dirt rim around a black pit. */
const drawHole: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  c.fillStyle = '#6D4C41';
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * TAU;
    c.beginPath();
    c.arc(cx + Math.cos(a) * 94, cy + Math.sin(a) * 94, 18 + (i % 3) * 6, 0, TAU);
    c.fill();
  }
  radial(c, cx, cy, 100, [
    [0, '#030202'],
    [0.7, '#120C08'],
    [0.92, '#2E2018'],
    [1, '#4E342E'],
  ]);
};

/** The Joker card (256×384): jester cap, grin, corner indices. */
const drawCard =
  (pri: string, sec: string): Draw =>
  (c, w, h) => {
    rrect(c, 6, 6, w - 12, h - 12, 22);
    c.fillStyle = '#F7F3EA';
    c.fill();
    c.strokeStyle = INK;
    c.lineWidth = 6;
    c.stroke();
    rrect(c, 22, 22, w - 44, h - 44, 12);
    c.strokeStyle = pri;
    c.lineWidth = 4;
    c.stroke();
    text(c, 'J', { x: 42, y: 50, size: 40, font: 'serif', weight: 800, fill: pri });
    text(c, 'J', { x: w - 42, y: h - 50, size: 40, font: 'serif', weight: 800, fill: sec });
    const cx = w / 2;
    const cy = h * 0.42;
    const o = { x: cx, y: cy, lineWidth: 5, stroke: INK };
    path(c, 'M -70 30 Q -84 -30 -110 -70 Q -46 -58 -16 30 Z', { ...o, fill: pri });
    path(c, 'M 16 30 Q 46 -58 110 -70 Q 84 -30 70 30 Z', { ...o, fill: pri });
    path(c, 'M -30 30 Q -12 -56 0 -98 Q 12 -56 30 30 Z', { ...o, fill: sec });
    path(c, 'M -74 26 L 74 26 L 74 50 L -74 50 Z', { ...o, fill: sec });
    for (const [bx, by] of [[-110, -70], [0, -98], [110, -70]] as const) {
      c.beginPath();
      c.arc(cx + bx, cy + by, 11, 0, TAU);
      inked(c, '#F2C744', 4);
    }
    path(c, 'M -62 84 Q 0 150 62 84 Q 0 116 -62 84 Z', { ...o, fill: '#C62828' });
    text(c, 'JOKER', { x: cx, y: h - 46, size: 32, font: 'display', weight: 700, fill: pri });
  };

/** Toy-gun flag (512×256). */
const drawFlag: Draw = (c, w, h) => {
  c.beginPath();
  c.moveTo(10, 16);
  c.quadraticCurveTo(w * 0.3, 0, w * 0.55, 18);
  c.quadraticCurveTo(w * 0.8, 36, w - 10, 16);
  c.lineTo(w - 10, h - 20);
  c.quadraticCurveTo(w * 0.8, h - 2, w * 0.55, h - 22);
  c.quadraticCurveTo(w * 0.3, h - 40, 10, h - 20);
  c.closePath();
  inked(c, PAPER, 8);
  text(c, 'BANG!', { x: w / 2, y: h / 2, size: h * 0.56, font: 'display', weight: 700, fill: '#D32F2F', stroke: INK, lineWidth: 10, skew: -0.12 });
};

/** Reed Richards' blueprint (512×320): grid, an atom, a spring and equations on the flanks. */
const drawBlueprint: Draw = (c, w, h) => {
  c.strokeStyle = 'rgba(150,190,255,0.22)';
  c.lineWidth = 1;
  for (let x = 0; x <= w; x += 32) {
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x, h);
    c.stroke();
  }
  for (let y = 0; y <= h; y += 32) {
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(w, y);
    c.stroke();
  }
  c.strokeStyle = 'rgba(200,225,255,0.75)';
  c.lineWidth = 2;
  for (const rot of [0.5, -0.5, 1.57]) {
    c.beginPath();
    c.ellipse(w * 0.12, h * 0.4, 56, 15, rot, 0, TAU);
    c.stroke();
  }
  c.beginPath();
  for (let i = 0; i <= 40; i++) {
    const x = w * 0.88 + Math.sin(i * 0.9) * 20;
    const y = h * 0.3 + i * 4;
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  }
  c.stroke();
  const eqs: [string, number, number][] = [
    ['E = mc²', 0.14, 0.1],
    ['∇·B = 0', 0.86, 0.1],
    ['Δx·Δp ≥ ħ/2', 0.17, 0.9],
    ['∫ψ*ψ dx = 1', 0.83, 0.9],
    ['F × 4', 0.12, 0.7],
  ];
  for (const [str, x, y] of eqs) {
    glow(c, '#6FA8FF', 8, () => text(c, str, { x: x * w, y: y * h, size: 24, font: 'mono', weight: 700, fill: '#E3EFFF' }));
  }
};

/** Orb web (512²). */
const drawWeb: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  const R = w * 0.48;
  const N = 12;
  c.strokeStyle = '#FFFFFF';
  c.lineWidth = 2.4;
  glow(c, '#BFD4FF', 6, () => {
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU;
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
      c.stroke();
    }
    for (let r = R * 0.16; r < R; r += R * 0.14) {
      c.beginPath();
      for (let i = 0; i <= N; i++) {
        const a = (i / N) * TAU;
        const x = cx + Math.cos(a) * r;
        const y = cy + Math.sin(a) * r;
        if (i === 0) c.moveTo(x, y);
        else {
          const am = ((i - 0.5) / N) * TAU;
          c.quadraticCurveTo(cx + Math.cos(am) * r * 0.86, cy + Math.sin(am) * r * 0.86, x, y);
        }
      }
      c.stroke();
    }
  });
};

/** Little spider (128²), paper-rimmed. */
const drawSpider: Draw = (c, w) => {
  c.scale(w / 128, w / 128);
  const legs = (col: string, lw: number) => {
    c.strokeStyle = col;
    c.lineWidth = lw;
    for (const sd of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const y0 = 50 + i * 6;
        const ky = 30 + i * 16;
        c.beginPath();
        c.moveTo(64, y0);
        c.lineTo(64 + sd * 30, ky);
        c.lineTo(64 + sd * 46, ky + 22 - i * 4);
        c.stroke();
      }
    }
  };
  // thick paper outline: the spider has to read against the dark wall and the web
  legs(PAPER, 13);
  legs('#111116', 5.5);
  for (const [col, g] of [[PAPER, 6], ['#111116', 0]] as const) {
    c.fillStyle = col;
    blob(c, 64, 80, 17 + g, 21 + g);
    c.fill();
    blob(c, 64, 50, 11 + g, 11 + g);
    c.fill();
  }
  c.fillStyle = PAPER;
  blob(c, 59, 46, 2.5, 2.5);
  c.fill();
  blob(c, 69, 46, 2.5, 2.5);
  c.fill();
};

/** Bushy squirrel tail (256×512), base at the bottom centre, curl at the top. */
const drawTail =
  (rng: () => number): Draw =>
  (c, w, h) => {
    c.scale(w / 256, h / 512);
    const bez = (t: number): [number, number] => {
      const u = 1 - t;
      return [
        u * u * u * 128 + 3 * u * u * t * 28 + 3 * u * t * t * 236 + t * t * t * 112,
        u * u * u * 505 + 3 * u * u * t * 380 + 3 * u * t * t * 220 + t * t * t * 96,
      ];
    };
    const rad = (t: number) => 10 + 64 * Math.pow(t, 0.75);
    const pass = (col: string, k: number, from = 0) => {
      c.fillStyle = col;
      for (let i = 0; i <= 44; i++) {
        const t = i / 44;
        if (t < from) continue;
        const [x, y] = bez(t);
        c.beginPath();
        c.arc(x, y, rad(t) * k, 0, TAU);
        c.fill();
      }
      c.beginPath();
      c.arc(150, 70, 56 * k, 0, TAU);
      c.fill();
    };
    pass('#3E2412', 1.08);
    pass('#9C5B2E', 1);
    pass('#C98A4B', 0.62, 0.15);
    pass('#FFC94A', 0.3, 0.55);
    c.strokeStyle = '#3E2412';
    c.lineWidth = 3;
    for (let i = 0; i < 60; i++) {
      const t = 0.1 + rng() * 0.9;
      const [x, y] = bez(t);
      const r = rad(t) * (0.8 + rng() * 0.25);
      const a = rng() * TAU;
      c.beginPath();
      c.moveTo(x + Math.cos(a) * r * 0.7, y + Math.sin(a) * r * 0.7);
      c.lineTo(x + Math.cos(a) * r * 1.05, y + Math.sin(a) * r * 1.05);
      c.stroke();
    }
  };

const LEAF: [number, number][] = [
  [0, 0.075],
  [0.03, 0.05],
  [0.042, 0.01],
  [0.03, -0.035],
  [0, -0.06],
  [-0.03, -0.035],
  [-0.042, 0.01],
  [-0.03, 0.05],
];

/* ── the set ─────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Phoenix Wright — the OBJECTION finger: a blue-sleeved hand thrusts out from behind the slab and points at the opponent.
  'phoenix-wright': (s) => {
    const fr = frame(s);
    const mat = spriteMat(s, canvasTex(s, drawPointer(s.c.primary), 512, 0.5), { blend: 'alpha' });
    const hand = flat(s, fr, mat, 1.05, 0.525, -0.3, 0.14, -0.035);
    s.tl.to(hand.position, { x: -0.98, duration: 0.11, ease: 'power4.out' }, 0);
    s.tl.to(hand.position, { x: -0.93, duration: 0.14, ease: 'power2.inOut' }, 0.11);
    s.tl.fromTo(hand.rotation, { z: 0.22 }, { z: 0, duration: 0.34, ease: 'elastic.out(1.2, 0.35)' }, 0);
    sfx(s, 0, 'card_whoosh', 0.4, 1.45);
    s.at(0.09, () => {
      const tip = s.p(-1.47, 0.17, 0.02);
      glint(s, tip, { color: PAPER, size: 0.55 });
      streaks(s, s.p(-1.75, 0.17, 0.02), s.right.clone().negate(), { color: [PAPER, s.c.secondary], count: 12, spread: [0.04, 0.45, 0.1], speed: [6, 11] });
      s.fx.light(tip, { color: '#FFF4E0', intensity: 12, duration: 0.3 });
      s.fx.shake(0.14);
    });
    s.drop(fr, 0.66, 0.18);
  },

  // Professor Layton — a gentleman's hat-tip over the slab while a gold "?" flips into "!": puzzle solved.
  'professor-layton': (s) => {
    const fr = frame(s);
    const hat = group(s, fr, 0.02, 0.66, -0.1);
    const felt = solidMat(s, '#3B2A26', { metal: 0.05, rough: 0.7 });
    part(s, hat, new THREE.CylinderGeometry(0.16, 0.15, 0.3, 28), felt, 0, 0.16, 0);
    part(s, hat, new THREE.CylinderGeometry(0.154, 0.154, 0.055, 28), solidMat(s, '#7B2E22', { metal: 0.1, rough: 0.55 }), 0, 0.045, 0);
    part(s, hat, new THREE.CylinderGeometry(0.29, 0.3, 0.016, 32), felt, 0, 0.008, 0);
    hat.rotation.set(0.32, 0, -0.06);
    popIn(s, hat, 0, 0.16);
    s.tl.to(hat.position, { y: 0.96, duration: 0.22, ease: 'back.out(2)' }, 0);
    // the tip of the hat
    s.tl.to(hat.rotation, { x: 0.95, z: 0.1, duration: 0.1, ease: 'power2.out' }, 0.24);
    s.tl.to(hat.position, { y: 0.9, duration: 0.1, ease: 'power2.out' }, 0.24);
    s.tl.to(hat.rotation, { x: 0.32, z: -0.06, duration: 0.3, ease: 'elastic.out(1, 0.45)' }, 0.34);
    s.tl.to(hat.position, { y: 0.96, duration: 0.3, ease: 'elastic.out(1, 0.45)' }, 0.34);
    sfx(s, 0.24, 'ui_click', 0.3, 0.7);
    // "?" → "!"
    const gold = s.c.secondary;
    const q = flat(s, fr, spriteMat(s, canvasTex(s, drawGlyph('?', gold), 256), { blend: 'alpha' }), 0.42, 0.42, -0.74, 0.98, 0.04);
    const e = flat(s, fr, spriteMat(s, canvasTex(s, drawGlyph('!', gold), 256), { blend: 'alpha' }), 0.42, 0.42, -0.74, 0.98, 0.04);
    popIn(s, q, 0.04, 0.18);
    e.visible = false;
    s.tl.to(q.rotation, { y: Math.PI / 2, duration: 0.08, ease: 'power2.in' }, 0.32);
    s.tl.fromTo(e.rotation, { y: -Math.PI / 2 }, { y: 0, duration: 0.16, ease: 'back.out(2.5)', immediateRender: false }, 0.4);
    s.at(0.4, () => {
      q.visible = false;
      e.visible = true;
      const p = s.p(-0.74, 0.98, 0.1);
      glint(s, p, { color: '#FFE9A8', size: 0.4 });
      motes(s, p, { color: [gold, '#FFF3C4'], count: 16, spread: 0.2, shape: 'star' });
      s.fx.light(p, { color: gold, intensity: 8, duration: 0.4 });
    });
    sfx(s, 0.4, 'synergy_link', 0.35, 1.3);
    s.drop(fr, 0.92, 0.2);
  },

  // Tom Nook — a sack of Bells plonks onto the pedestal, coins spill, and the loan tag floats up: -98.000.
  'tom-nook': (s) => {
    const st = stand(s, 0.84, 0.26);
    const bag = group(s, st);
    const sack = solidMat(s, '#E6D8B8', { metal: 0, rough: 0.85 });
    const body = part(s, bag, new THREE.SphereGeometry(1, 22, 16), sack, 0, 0.17, 0);
    body.scale.set(0.19, 0.17, 0.19);
    part(s, bag, new THREE.CylinderGeometry(0.07, 0.055, 0.09, 16), sack, 0, 0.36, 0);
    part(s, bag, new THREE.ConeGeometry(0.085, 0.08, 16), sack, 0, 0.43, 0).rotation.x = Math.PI;
    part(s, bag, new THREE.TorusGeometry(0.062, 0.016, 8, 24), solidMat(s, s.c.secondary, { metal: 0.1, rough: 0.6 }), 0, 0.345, 0).rotation.x = Math.PI / 2;
    part(s, bag, shapeGeo(LEAF, 0.012), solidMat(s, '#4CAF50', { metal: 0.1, rough: 0.5 }), 0, 0.18, 0.19);
    s.tl.fromTo(bag.position, { y: 1.15 }, { y: 0, duration: 0.2, ease: 'power2.in' }, 0);
    s.tl.to(bag.scale, { x: 1.22, y: 0.76, z: 1.22, duration: 0.05, ease: 'power2.out' }, 0.2);
    s.tl.to(bag.scale, { x: 1, y: 1, z: 1, duration: 0.38, ease: 'elastic.out(1.1, 0.35)' }, 0.25);
    s.at(0.2, () => {
      const mouth = floorPt(s, 0.84, 0.26).setY(s.disc.y + 0.22);
      flakes(s, mouth, { color: ['#F7C948', '#FFE082', '#E0A800'], shape: 'square', count: 20, size: [0.035, 0.05], speed: [1.6, 3], cone: 0.8, gravity: 7, spread: 0.08, life: [0.5, 0.8] });
      glint(s, mouth.clone().setY(mouth.y + 0.22), { color: '#FFE9A8', size: 0.3 });
      smoke(s, floorPt(s, 0.84, 0.26), { count: 5, size: [0.08, 0.16], opacity: [0.12, 0.2], rise: [0.1, 0.4], color: ['#B8AE9C', '#8C877F'] });
    });
    sfx(s, 0.2, 'card_place', 0.3, 1.4);
    // the loan tag
    const tag = sprite(s, { draw: drawTag, w: 0.56, aspect: 0.5, px: 256, at: s.p(0.92, -0.3, 0.2), blend: 'alpha', opacity: 0 });
    s.tl.set(tag.mat, { opacity: 1 }, 0.26);
    s.tl.fromTo(tag.obj.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(2.5)', immediateRender: false }, 0.26);
    const up = s.p(0.95, 0.12, 0.2);
    s.tl.to(tag.obj.position, { x: up.x, y: up.y, z: up.z, duration: 0.55, ease: 'power1.out' }, 0.26);
    s.tl.fromTo(tag.mesh.rotation, { z: 0.25 }, { z: -0.08, duration: 0.5, ease: 'elastic.out(1, 0.4)', immediateRender: false }, 0.26);
    sfx(s, 0.28, 'mythic_coin', 0.35, 1.2);
    s.drop(tag.obj, 0.82, 0.18);
    s.drop(st, 0.95, 0.2);
  },

  // Waluigi — Mario Tennis: a purple racket whips across and smashes a tennis ball off into the dark.
  waluigi: (s) => {
    const fr = frame(s);
    const piv = group(s, fr, -0.98, -0.8, 0.2);
    part(s, piv, rodGeo(0.026, 0.26, 10), solidMat(s, '#24162F', { metal: 0, rough: 0.85 }));
    part(s, piv, rodGeo(0.015, 0.11, 8), solidMat(s, s.c.secondary, { metal: 0.6, rough: 0.3 }), 0, 0.26, 0);
    part(s, piv, new THREE.TorusGeometry(0.15, 0.021, 8, 34), solidMat(s, s.c.primary, { metal: 0.35, rough: 0.35 }), 0, 0.56, 0).scale.set(1, 1.28, 1);
    const netMat = spriteMat(s, canvasTex(s, drawStrings(s.c.secondary), 128), { blend: 'alpha', opacity: 0.9 });
    part(s, piv, new THREE.CircleGeometry(0.15, 28), netMat, 0, 0.56, 0).scale.set(1, 1.28, 1);
    piv.rotation.z = -1.1;
    popIn(s, piv, 0, 0.1);
    const ball = part(s, fr, new THREE.SphereGeometry(0.055, 16, 12), solidMat(s, '#D6EC3F', { metal: 0, rough: 0.9, emissive: '#3A4410' }));
    fly(s, ball, { from: [-0.86, -0.62, 0.22], to: [-0.98, -0.22, 0.22], t: 0, dur: 0.16, ease: 'power2.out', spin: [0, 0, 8] });
    // the swing: the head passes the ball at ~0.185
    s.tl.to(piv.rotation, { z: -1.3, duration: 0.08, ease: 'power2.out' }, 0.02);
    s.tl.to(piv.rotation, { z: 1.45, duration: 0.11, ease: 'power3.in' }, 0.1);
    s.tl.to(piv.rotation, { z: 1.85, duration: 0.2, ease: 'power2.out' }, 0.21);
    sfx(s, 0.1, 'card_whoosh', 0.38, 1.25);
    const out = new THREE.Vector3().addScaledVector(s.right, -2.3).addScaledVector(s.up, 0.95).normalize();
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.185, () => {
      const p = s.p(-0.98, -0.22, 0.22);
      sparks(s, p, { color: ['#E8F56A', PAPER], count: 14, dir: out, cone: 0.7, speed: [3, 6] });
      glint(s, p, { size: 0.36 });
      streaks(s, p, out, { color: [PAPER, '#E8F56A'], count: 10, spread: 0.12 });
      s.fx.shake(0.12);
      s.fx.hitStop(0.035);
      stop = s.fx.trail(ball, { color: '#E8F56A', width: 0.05, length: 10, intensity: 1.6 });
    });
    s.tl.to(ball.position, { x: -3.4, y: 0.8, z: 0.55, duration: 0.16, ease: 'none' }, 0.185);
    s.at(0.36, () => {
      ball.visible = false;
      stop?.(0.15);
    });
    sfx(s, 0.185, 'clash_hit', 0.32, 2.1);
    s.drop(fr, 0.62, 0.16);
  },

  // Ant-Man — Pym particles: red/silver rings collapse to a pinpoint on the pedestal and a file of tiny ants marches out of it.
  'ant-man': (s) => {
    const PIN_X = 0.58;
    const PIN_Z = 0.2;
    const pin = floorPt(s, PIN_X, PIN_Z).setY(s.disc.y + 0.06);
    const fr = frame(s);
    fr.position.copy(pin);
    const ringGeo = new THREE.TorusGeometry(1, 0.013, 6, 56);
    const red = glowMat(s, '#FF3B2F', { intensity: 2.4 });
    const steel = glowMat(s, '#D8DEE6', { intensity: 1.8 });
    for (let i = 0; i < 3; i++) {
      const r = part(s, fr, ringGeo, (i % 2 ? steel : red).material);
      r.scale.setScalar(0.001);
      s.tl.fromTo(r.scale, { x: 1.2, y: 1.2, z: 1.2 }, { x: 0.02, y: 0.02, z: 0.02, duration: 0.24, ease: 'power3.in', immediateRender: false }, i * 0.06);
    }
    sfx(s, 0, 'card_whoosh', 0.3, 1.9);
    s.at(0.36, () => {
      glint(s, pin, { color: '#FFB4A8', size: 0.3 });
      sparks(s, pin, { color: ['#FF5A4A', '#E6EAF0'], count: 12, speed: [1.5, 3], gravity: 3 });
      s.fx.light(pin, { color: '#FF4A3A', intensity: 8, duration: 0.3 });
    });
    sfx(s, 0.36, 'ui_hover', 0.45, 1.5);
    s.drop(fr, 0.42, 0.06);
    // the ants: a spaced single file marching out of the pinpoint toward the front-centre of the pedestal top
    // (the column moves as one, so each ant keeps its own gap and the file never piles up or leaves the disc)
    const colony = s.fx.add(new THREE.Group());
    const antMat = spriteMat(s, canvasTex(s, drawAnt, 128), { blend: 'alpha' });
    const antGeo = new THREE.PlaneGeometry(0.28, 0.28);
    const start = floorPt(s, PIN_X, PIN_Z).setY(s.disc.y + 0.014);
    const hr = new THREE.Vector3(s.right.x, 0, s.right.z).normalize();
    const hz = new THREE.Vector3(s.toCam.x, 0, s.toCam.z).normalize();
    const d = hr.multiplyScalar(-0.95).addScaledVector(hz, 0.3).normalize();
    const yaw = Math.atan2(-d.x, -d.z);
    const ANTS = 4;
    const GAP = 0.3;
    const SPEED = 2;
    const march = (ANTS - 1) * GAP + 0.06;
    for (let i = 0; i < ANTS; i++) {
      const ant = prop(s, antGeo, antMat, start, colony);
      ant.renderOrder = 31;
      ant.rotation.set(-Math.PI / 2, 0, yaw);
      ant.scale.setScalar(0.001);
      const t = 0.38 + (i * GAP) / SPEED;
      const len = march - i * GAP;
      const end = start.clone().addScaledVector(d, len);
      s.tl.to(ant.scale, { x: 1, y: 1, z: 1, duration: 0.08, ease: 'back.out(2)' }, t);
      s.tl.to(ant.position, { x: end.x, z: end.z, duration: len / SPEED, ease: 'none' }, t);
      s.tl.to(ant.rotation, { z: yaw + 0.22, duration: 0.06, ease: 'sine.inOut', yoyo: true, repeat: Math.max(1, 2 * Math.round(len / SPEED / 0.12) - 1) }, t);
    }
    s.drop(colony, 1.0, 0.16);
  },

  // Bugs Bunny — a rabbit hole opens on the pedestal, a carrot is yanked out and chomped down in three crunchy bites.
  'bugs-bunny': (s) => {
    // well inside the travertine top (disc radius 0.92), clear of the rim and the dark bezel
    const HX = -0.6;
    const HZ = 0.38;
    const hole = sprite(s, { draw: drawHole, w: 0.44, px: 256, at: floorPt(s, HX, HZ), floor: true, blend: 'alpha' });
    hole.obj.scale.setScalar(0.001);
    s.tl.to(hole.obj.scale, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(2.4)' }, 0);
    s.at(0.02, () =>
      flakes(s, floorPt(s, HX, HZ), { color: ['#6D4C41', '#4E342E', '#8D6E63'], shape: 'square', count: 16, size: [0.03, 0.05], speed: [1.4, 2.6], cone: 0.7, gravity: 7, spread: 0.12, life: [0.45, 0.7] }),
    );
    const st = stand(s, HX, HZ);
    const carrot = group(s, st, 0, -0.5, 0);
    const bodyGeo = new THREE.ConeGeometry(0.085, 0.52, 18);
    bodyGeo.rotateX(Math.PI);
    bodyGeo.translate(0, -0.26, 0);
    const body = part(s, carrot, bodyGeo, solidMat(s, '#F57C00', { metal: 0, rough: 0.55 }));
    const leafGeo = new THREE.ConeGeometry(0.025, 0.24, 6);
    leafGeo.translate(0, 0.12, 0);
    const green = solidMat(s, '#43A047', { metal: 0, rough: 0.7 });
    for (let i = 0; i < 3; i++) part(s, carrot, leafGeo, green).rotation.z = (i - 1) * 0.38;
    // beat 1: yanked out of the ground, tip swung away from the slab
    s.tl.to(carrot.position, { y: 0.62, duration: 0.2, ease: 'back.out(1.8)' }, 0.06);
    s.tl.to(carrot.rotation, { z: -1.2, duration: 0.18, ease: 'power2.out' }, 0.2);
    // beat 2: chomp, chomp, chomp
    [0.68, 0.42, 0.16].forEach((k, i) => {
      const t = 0.4 + i * 0.12;
      s.tl.to(body.scale, { y: k, duration: 0.035, ease: 'power4.out' }, t);
      s.tl.fromTo(carrot.scale, { x: 1.12, y: 0.9, z: 1.12 }, { x: 1, y: 1, z: 1, duration: 0.1, ease: 'power2.out', immediateRender: false }, t);
      s.at(t, () => {
        carrot.updateWorldMatrix(true, false);
        const tip = carrot.localToWorld(new THREE.Vector3(0, -0.52 * k - 0.01, 0));
        flakes(s, tip, { color: ['#F57C00', '#FFB74D', '#FFE0B2'], shape: 'square', count: 9, size: [0.02, 0.035], speed: [1, 2.2], cone: 1.4, gravity: 6, spread: 0.03, life: [0.35, 0.6] });
      });
    });
    sfx(s, 0.4, 'ui_click', 0.45, 0.55);
    sfx(s, 0.64, 'ui_click', 0.45, 0.5);
    // the stub goes over the shoulder
    s.tl.to(carrot.position, { x: -0.5, y: 1.25, duration: 0.32, ease: 'power2.out' }, 0.72);
    s.tl.to(carrot.rotation, { z: 5.8, duration: 0.32, ease: 'none' }, 0.72);
    s.drop(st, 1.0, 0.14);
    s.drop(hole.obj, 1.05, 0.2);
  },

  // Captain America — the star shield snaps up and deflects a hail of bullets; then Mjolnir whirls in and calls the lightning: worthy.
  'captain-america': (s) => {
    const fr = frame(s);
    const shield = group(s, fr, -0.95, -1.2, 0.22);
    const rings: [number, string, number][] = [
      [0.3, '#B3202A', 0.7],
      [0.238, '#DCE0E6', 0.9],
      [0.178, '#B3202A', 0.7],
      [0.118, s.c.primary, 0.6],
    ];
    rings.forEach(([r, col, metal], i) => {
      part(s, shield, new THREE.CylinderGeometry(r, r, 0.024, 48), solidMat(s, col, { metal, rough: 0.28 }), 0, 0, i * 0.008).rotation.x = Math.PI / 2;
    });
    part(s, shield, shapeGeo(starShape(0.105, 0.042), 0.012), solidMat(s, '#EEF1F5', { metal: 0.9, rough: 0.22 }), 0, 0, 0.04);
    popIn(s, shield, 0, 0.14);
    s.tl.to(shield.position, { y: -0.2, duration: 0.16, ease: 'back.out(1.6)' }, 0);
    s.tl.fromTo(shield.rotation, { y: 1.3 }, { y: 0.12, duration: 0.2, ease: 'power3.out' }, 0);
    // beat 1: the ricochets off the face
    const defl = new THREE.Vector3().addScaledVector(s.right, -0.7).addScaledVector(s.up, 0.35).addScaledVector(s.toCam, 0.6).normalize();
    [0.17, 0.23, 0.29].forEach((t, i) => {
      s.at(t, () => {
        const p = s.p(-1.10 + i * 0.14, -0.20 + [0.09, 0.19, 0.12][i]!, 0.30);
        sparks(s, p, { color: ['#FFF4E0', '#FFD58A'], count: 10, dir: defl, cone: 0.8, speed: [3, 6], gravity: 4 });
        glint(s, p, { size: 0.16, life: 0.12 });
      });
      s.tl.fromTo(shield.position, { x: -0.99 }, { x: -0.95, duration: 0.06, ease: 'power2.out', immediateRender: false }, t);
    });
    s.at(0.17, () => s.fx.light(s.p(-1.32, 0.22, 0.69), { color: '#E8F0FF', intensity: 1.8, duration: 0.22 }));
    sfx(s, 0.17, 'clash_hit', 0.35, 1.7);
    // beat 2: Mjolnir — whirls in and lands the way it rests: head down on the pedestal top, handle up.
    const HAM_X = 0.7;
    const HAM_Z = 0.2;
    const st = stand(s, HAM_X, HAM_Z);
    const ham = group(s, st);
    ham.scale.setScalar(1.4);
    part(s, ham, new THREE.BoxGeometry(0.22, 0.13, 0.13), solidMat(s, '#B8C0CA', { metal: 0.8, rough: 0.34, emissive: '#56606C', emissiveIntensity: 0.7 }), 0, 0.13, 0);
    part(s, ham, rodGeo(0.032, 0.2, 10), solidMat(s, '#8D6E63', { metal: 0.05, rough: 0.7 }), 0, -0.135, 0);
    part(s, ham, new THREE.CylinderGeometry(0.04, 0.04, 0.03, 10), solidMat(s, '#8D949C', { metal: 0.9, rough: 0.3 }), 0, -0.15, 0);
    // upside down (z = π): the head's face (0.195 · 1.4 below the rig origin) touches the pedestal top
    const REST = 0.273;
    ham.rotation.z = Math.PI + 5.6;
    fly(s, ham, {
      from: [1.3, 1.15, -0.1],
      to: [0, REST, 0],
      t: 0.36,
      dur: 0.2,
      ease: 'power2.in',
      spin: [0, 0, -28],
      trail: { color: '#BFD9FF', width: 0.05 },
      onArrive: () => {
        const pommel = floorPt(s, HAM_X, HAM_Z);
        pommel.y += REST + 0.23;
        const mid = floorPt(s, HAM_X, HAM_Z);
        s.fx.crack(mid.clone(), { color: '#A6CBFA', radius: 0.54, duration: 0.6, intensity: s.ctx.sm.rig.calm ? 0.89 : 2.45, scale: 2.7 });
        mid.y += 0.2;
        s.fx.bolt(s.p(1.2, 2.3, -0.1), pommel, { color: '#CFE3FF', branches: 2, duration: 0.24, intensity: 4 });
        sparks(s, pommel, { color: ['#E3EEFF', '#9CC3FF'], count: 18, speed: [2, 5] });
        s.fx.light(mid, { color: '#9CC3FF', intensity: 8.5, duration: 0.4 });
        s.fx.flash('#DCE8FF', 0.04, 0.2);
        s.fx.shake(0.16);
      },
    });
    s.tl.fromTo(ham.rotation, { z: Math.PI + 0.12 }, { z: Math.PI, duration: 0.3, ease: 'elastic.out(1.2, 0.3)', immediateRender: false }, 0.57);
    sfx(s, 0.56, 'mythic_thunder', 0.35, 1.15);
    s.drop(fr, 1.0, 0.2);
    s.drop(st, 1.0, 0.2);
  },

  // Harley Quinn — BONK: the giant red-and-black mallet swings down beside the slab, rebounds, and harlequin diamonds spill.
  'harley-quinn': (s) => {
    const fr = frame(s);
    // grip hidden behind the slab: the raised head peeks out past its top-left corner, the swing lands it on the
    // pedestal's left rim with the handle sloping back behind the slab
    const piv = group(s, fr, -0.25, -0.5, -0.12);
    part(s, piv, rodGeo(0.036, 0.95, 10), solidMat(s, '#2B2B33', { metal: 0.4, rough: 0.45 }));
    const hGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.32, 28);
    const capGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.056, 28);
    const red = solidMat(s, s.c.primary, { metal: 0.15, rough: 0.4 });
    const blk = solidMat(s, '#18181D', { metal: 0.2, rough: 0.4 });
    const pieces: [number, THREE.Material, THREE.BufferGeometry][] = [
      [-0.16, red, hGeo],
      [0.16, blk, hGeo],
      [-0.344, blk, capGeo],
      [0.344, red, capGeo],
    ];
    for (const [x, m, g] of pieces) part(s, piv, g, m, x, 1.05, 0).rotation.z = Math.PI / 2;
    piv.rotation.z = 0.45;
    popIn(s, piv, 0, 0.1);
    s.tl.to(piv.rotation, { z: 0.22, duration: 0.12, ease: 'power2.out' }, 0);
    s.tl.to(piv.rotation, { z: 2.0, duration: 0.11, ease: 'power3.in' }, 0.12);
    s.tl.to(piv.rotation, { z: 1.62, duration: 0.09, ease: 'power2.out' }, 0.23);
    s.tl.to(piv.rotation, { z: 2.0, duration: 0.22, ease: 'bounce.out' }, 0.32);
    sfx(s, 0.23, 'clash_hit', 0.45, 0.85);
    s.at(0.23, () => {
      const hit = s.p(-1.08, -1.2, -0.05);
      s.fx.shockwave(hit, { color: s.c.primary, radius: 0.55, duration: 0.32, facing: 'camera', intensity: 2 });
      burst(s, {
        count: 26,
        at: hit,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: 1.0, speed: [1.6, 3.4], swirl: [0.2, 0.8] },
        life: [0.6, 1.0],
        size: [0.04, 0.07],
        color: [s.c.primary, '#18181D', PAPER],
        gravity: 6,
        drag: 1.4,
        shape: 'square',
        spin: [-8, 8],
        blend: 'alpha',
        intensity: 1,
      });
      glint(s, s.p(-1.2, -0.8, 0.15), { color: '#FFE3EC', size: 0.35 });
      s.fx.shake(0.2);
      s.fx.hitStop(0.04);
    });
    s.drop(fr, 0.8, 0.16);
  },

  // Homer Simpson — a pink-frosted sprinkled donut rolls in, wobbles flat like a dropped coin, sprinkles pop: D'OH!
  'homer-simpson': (s) => {
    const st = stand(s, -0.8, 0.34);
    const roll = group(s, st, -0.9, 0.18, 0);
    const donut = group(s, roll);
    part(s, donut, new THREE.TorusGeometry(0.12, 0.062, 14, 32), solidMat(s, '#D99A52', { metal: 0, rough: 0.7 }));
    part(s, donut, new THREE.TorusGeometry(0.12, 0.054, 12, 32), solidMat(s, '#F06292', { metal: 0.05, rough: 0.28 }), 0, 0, 0.024).scale.z = 0.8;
    const sprGeo = new THREE.BoxGeometry(0.036, 0.01, 0.01);
    const cols = ['#FFF59D', '#81D4FA', '#FFFFFF', '#AED581', '#FFAB91', '#CE93D8'];
    cols.forEach((col, i) => {
      const a = (i / cols.length) * TAU + 0.3;
      const r = 0.12 + (i % 2 ? 0.025 : -0.022);
      part(s, donut, sprGeo, solidMat(s, col, { metal: 0, rough: 0.5 }), Math.cos(a) * r, Math.sin(a) * r, 0.072).rotation.z = a * 2.3;
    });
    s.tl.fromTo(donut.rotation, { z: 5 }, { z: 0, duration: 0.28, ease: 'power1.out' }, 0);
    s.tl.to(roll.position, { x: 0, duration: 0.28, ease: 'power1.out' }, 0);
    // tips over and settles flat with a coin-like wobble
    s.tl.to(roll.rotation, { x: -Math.PI / 2, duration: 0.32, ease: 'bounce.out' }, 0.26);
    s.tl.to(roll.position, { y: 0.065, duration: 0.32, ease: 'bounce.out' }, 0.26);
    s.tl.fromTo(roll.rotation, { y: 0 }, { y: 1.4, duration: 0.4, ease: 'power2.out', immediateRender: false }, 0.26);
    sfx(s, 0.3, 'card_place', 0.3, 1.7);
    s.at(0.44, () => {
      const p = floorPt(s, -0.8, 0.34).setY(s.disc.y + 0.1);
      burst(s, { count: 16, at: p, spread: 0.1, velocity: { dir: [0, 1, 0], cone: 0.9, speed: [1, 2.2] }, life: [0.4, 0.7], size: [0.022, 0.034], color: cols, gravity: 6, drag: 1, shape: 'square', spin: [-12, 12], blend: 'alpha', intensity: 1 });
    });
    word(s, "D'OH!", { t: 0.36, w: 0.78, at: s.p(-1.0, 0.42, 0.1), fill: s.c.primary, stroke: INK, skew: -0.14, hold: 0.36, aspect: 0.4 });
    s.drop(st, 0.98, 0.2);
  },

  // Howard the Duck — a fat cigar glows beside the slab and puffs three lazy smoke rings while white duck feathers drift.
  'howard-the-duck': (s) => {
    const fr = frame(s);
    const cig = group(s, fr, -0.76, -0.34, 0.16);
    cig.rotation.z = -0.22;
    const tube = (r0: number, r1: number, len: number, mat: THREE.Material, x: number) => {
      part(s, cig, new THREE.CylinderGeometry(r0, r1, len, 14), mat, x, 0, 0).rotation.z = Math.PI / 2;
    };
    tube(0.036, 0.031, 0.34, solidMat(s, '#6B4226', { metal: 0, rough: 0.85 }), 0);
    tube(0.038, 0.034, 0.04, solidMat(s, '#C9A13B', { metal: 0.85, rough: 0.3 }), 0.08);
    const ember = glowMat(s, '#FF6A1F', { intensity: 2 });
    tube(0.036, 0.036, 0.026, ember.material, -0.182);
    popIn(s, cig, 0, 0.14);
    const TIP: [number, number, number] = [-0.95, -0.3, 0.18];
    s.tl.to(ember.intensity, { value: 6.5, duration: 0.14, ease: 'power2.in' }, 0.04);
    s.tl.to(ember.intensity, { value: 2.6, duration: 0.25, ease: 'power2.out' }, 0.18);
    s.at(0.08, () => s.fx.light(s.p(...TIP), { color: '#FF7A2E', intensity: 7, duration: 0.45, attack: 0.08 }));
    const ringGeo = new THREE.TorusGeometry(0.07, 0.018, 8, 28);
    for (let i = 0; i < 3; i++) {
      const g = glowMat(s, '#D9D4CB', { intensity: 1.1, opacity: 0, blend: 'alpha' });
      const ring = part(s, fr, ringGeo, g.material, TIP[0], TIP[1], TIP[2]);
      ring.rotation.y = 0.55;
      ring.scale.setScalar(0.5);
      const t = 0.18 + i * 0.13;
      s.tl.set(g.opacity, { value: 0.8 }, t);
      s.tl.to(ring.position, { x: TIP[0] - 0.2 - i * 0.07, y: TIP[1] + 0.5 + i * 0.16, duration: 0.6, ease: 'power2.out' }, t);
      s.tl.to(ring.scale, { x: 2.4, y: 2.4, z: 2.4, duration: 0.6, ease: 'power2.out' }, t);
      s.tl.to(g.opacity, { value: 0, duration: 0.45, ease: 'power1.in' }, t + 0.2);
      s.at(t, () => smoke(s, s.p(...TIP), { count: 4, size: [0.06, 0.12], opacity: [0.12, 0.22], rise: [0.3, 0.6], spread: 0.03 }));
    }
    s.at(0.06, () =>
      flakes(s, s.p(-0.62, 0.35, 0.05), { color: ['#FFFFFF', '#EDE7DD'], shape: 'feather', count: 10, spread: 0.2, speed: [0.6, 1.4], dir: s.up.clone().sub(s.right).normalize(), cone: 0.8, gravity: 0.8, life: [0.9, 1.3] }),
    );
    sfx(s, 0.18, 'vfx_stealth', 0.3, 1.35);
    s.drop(fr, 1.0, 0.2);
  },

  // Joker — his own card is flicked in spinning and sticks in the pedestal; then a toy-gun BANG! flag springs out of it.
  joker: (s) => {
    const fr = frame(s);
    const card = flat(s, fr, spriteMat(s, canvasTex(s, drawCard(s.c.primary, s.c.secondary), 256, 1.5), { blend: 'alpha' }), 0.36, 0.54);
    card.rotation.set(0, 0, -0.3);
    fly(s, card, {
      from: [-2.4, 1.0, 0.35],
      to: [-0.86, -0.82, 0.08],
      t: 0,
      dur: 0.2,
      ease: 'power2.out',
      spin: [0, (4 * Math.PI) / 0.2, 0],
      trail: { color: s.c.primary, width: 0.05 },
      onArrive: () => {
        sparks(s, s.p(-0.86, -1.05, 0.1), { color: [s.c.secondary, PAPER], count: 12, speed: [1.5, 3.5], gravity: 6 });
        glint(s, s.p(-0.78, -0.56, 0.1), { size: 0.3 });
      },
    });
    s.tl.fromTo(card.rotation, { x: 0.45 }, { x: 0, duration: 0.4, ease: 'elastic.out(1.3, 0.25)', immediateRender: false }, 0.2);
    sfx(s, 0, 'card_whoosh', 0.4, 1.5);
    // beat 2: the trick flag
    const rod = part(s, fr, rodGeo(0.009, 0.5, 8), solidMat(s, '#CFD3D8', { metal: 0.85, rough: 0.3 }), -0.78, -0.58, 0.07);
    rod.rotation.z = 0.3;
    rod.scale.set(1, 0.001, 1);
    s.tl.to(rod.scale, { y: 1, duration: 0.1, ease: 'back.out(2)' }, 0.36);
    const flagGeo = new THREE.PlaneGeometry(0.6, 0.3);
    flagGeo.translate(-0.3, -0.15, 0);
    const flag = part(s, fr, flagGeo, spriteMat(s, canvasTex(s, drawFlag, 512, 0.5), { blend: 'alpha' }), -0.928, -0.1, 0.07);
    flag.renderOrder = 31;
    flag.scale.setScalar(0.001);
    s.tl.to(flag.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'elastic.out(1.1, 0.4)' }, 0.44);
    s.tl.fromTo(flag.rotation, { z: -0.5 }, { z: 0.06, duration: 0.4, ease: 'elastic.out(1.2, 0.3)', immediateRender: false }, 0.44);
    s.at(0.44, () => {
      flakes(s, s.p(-1.2, -0.25, 0.12), { color: [s.c.primary, s.c.secondary, PAPER], shape: 'square', count: 22, spread: 0.18, speed: [1.2, 2.6], cone: 1.3, gravity: 3 });
      s.fx.light(s.p(-1.1, -0.2, 0.5), { color: s.c.secondary, intensity: 8, duration: 0.35 });
    });
    sfx(s, 0.44, 'ui_reroll', 0.4, 1.3);
    s.drop(fr, 1.02, 0.18);
  },

  // Kite Man — a green-and-gold diamond kite soars up on its string, tail streaming, until a gust snaps it away. Hell yeah.
  'kite-man': (s) => {
    const fr = frame(s);
    const kite = group(s, fr);
    const green = solidMat(s, s.c.primary, { metal: 0.05, rough: 0.6 });
    const gold = solidMat(s, s.c.secondary, { metal: 0.1, rough: 0.55 });
    const spar = solidMat(s, '#3E2C1C', { metal: 0, rough: 0.85 });
    part(s, kite, shapeGeo([[0, 0.26], [0.18, 0.05], [0, -0.3], [-0.18, 0.05]], 0.008), green, 0, -0.02, 0);
    part(s, kite, shapeGeo([[0, 0.26], [0, 0.05], [-0.18, 0.05]], 0.008), gold, -0.09, 0.155, 0.009);
    part(s, kite, shapeGeo([[0, 0.05], [0.18, 0.05], [0, -0.3]], 0.008), gold, 0.09, -0.125, 0.009);
    part(s, kite, new THREE.BoxGeometry(0.012, 0.56, 0.012), spar, 0, -0.02, 0.016);
    part(s, kite, new THREE.BoxGeometry(0.36, 0.012, 0.012), spar, 0, 0.05, 0.016);
    // the string, re-aimed every frame from its anchor to the kite
    const line = part(s, fr, rodGeo(0.0045, 1, 5), solidMat(s, '#E8E2D4', { metal: 0, rough: 0.8 }));
    const anchor = new THREE.Vector3(-0.5, -1.2, 0.1);
    line.position.copy(anchor);
    line.scale.set(1, 0.001, 1);
    const dir = new THREE.Vector3();
    s.fx.onUpdate(() => {
      if (!line.visible) return;
      dir.subVectors(kite.position, anchor);
      const L = dir.length();
      if (L < 1e-4) return;
      line.scale.y = L;
      line.quaternion.setFromUnitVectors(Y_AXIS, dir.multiplyScalar(1 / L));
    });
    kite.rotation.z = -0.25;
    fly(s, kite, { from: [-0.55, -0.95, 0.12], to: [-1.05, 0.48, 0.02], t: 0, dur: 0.42, arc: 0.06, ease: 'power2.out' });
    const stopTail = s.fx.trail(kite, { color: s.c.secondary, width: 0.035, length: 16, intensity: 1.3, offset: [0, -0.3, 0] });
    s.tl.to(kite.rotation, { z: 0.3, duration: 0.13, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0.08);
    // the gust
    s.at(0.58, () => {
      streaks(s, s.p(-0.7, 0.9, 0.05), s.right.clone().negate(), { color: [PAPER, '#DDE6EE'], count: 12, spread: [0.5, 0.35, 0.1], speed: [7, 11], life: [0.12, 0.2] });
      line.visible = false;
      sparks(s, s.p(-0.5, -1.2, 0.1), { count: 5, color: [PAPER], speed: [1, 2] });
    });
    s.tl.to(kite.position, { x: -2.9, y: 1.45, duration: 0.32, ease: 'power3.in' }, 0.6);
    s.tl.to(kite.rotation, { z: 3.5, duration: 0.32, ease: 'power2.in' }, 0.6);
    sfx(s, 0.56, 'card_whoosh', 0.4, 0.75);
    sfx(s, 0.6, 'ui_click', 0.3, 1.8);
    s.at(0.85, () => stopTail(0.2));
    s.drop(fr, 0.95, 0.12);
  },

  // Mister Fantastic — rubber genius: arms shoot out to the frame edges and snap back, his stretched body wraps the slab
  // like a rubber band with a BOING, then a blueprint of equations glows behind it.
  'mr-fantastic': (s) => {
    const fr = frame(s);
    const suit = solidMat(s, s.c.primary, { metal: 0.15, rough: 0.42 });
    const glove = solidMat(s, s.c.secondary, { metal: 0.05, rough: 0.6 });
    const armGeo = rodGeo(0.042, 1, 12);
    const fistGeo = new THREE.SphereGeometry(0.075, 16, 12);
    const arms = [
      { a: new THREE.Vector3(-0.42, 0.1, -0.05), d: new THREE.Vector3(-1, 0.16, 0.08).normalize(), L: 1.3 },
      { a: new THREE.Vector3(0.42, -0.22, -0.05), d: new THREE.Vector3(1, -0.1, 0.08).normalize(), L: 1.2 },
    ].map((sp) => {
      const arm = part(s, fr, armGeo, suit, sp.a.x, sp.a.y, sp.a.z);
      arm.quaternion.setFromUnitVectors(Y_AXIS, sp.d);
      arm.scale.set(1, 0.001, 1);
      const fist = part(s, fr, fistGeo, glove, sp.a.x, sp.a.y, sp.a.z);
      fist.scale.setScalar(0.001);
      return { ...sp, arm, fist };
    });
    const u = { v: 0 };
    const upd = () => {
      for (const k of arms) {
        const len = Math.max(0.001, u.v * k.L);
        k.arm.scale.y = len;
        k.fist.position.copy(k.a).addScaledVector(k.d, len);
        k.fist.scale.setScalar(u.v > 0.03 ? 1 : 0.001);
      }
    };
    // beat 1: the stretch
    s.tl.to(u, { v: 1, duration: 0.36, ease: 'elastic.out(1, 0.32)', onUpdate: upd }, 0);
    s.tl.to(u, { v: 0, duration: 0.14, ease: 'back.in(1.7)', onUpdate: upd }, 0.4);
    sfx(s, 0, 'card_whoosh', 0.4, 0.7);
    s.at(0.1, () => {
      for (const k of arms) {
        const p = s.p(k.a.x + k.d.x * k.L, k.a.y + k.d.y * k.L, k.a.z + k.d.z * k.L);
        glint(s, p, { size: 0.28 });
        sparks(s, p, { color: [s.c.light, PAPER], count: 8, speed: [1.5, 3] });
      }
    });
    // beat 2: the rubber band wrap
    const band = part(s, fr, new THREE.TorusGeometry(1, 0.026, 10, 80), solidMat(s, s.c.primary, { metal: 0.15, rough: 0.35, emissive: s.c.primary, emissiveIntensity: 0.35 }));
    band.scale.set(0.001, 0.001, 1);
    s.tl.fromTo(band.scale, { x: 2.1, y: 2.5 }, { x: 0.76, y: 1.16, duration: 0.5, ease: 'elastic.out(1.15, 0.28)', immediateRender: false }, 0.44);
    sfx(s, 0.5, 'ui_swap', 0.4, 0.8);
    s.at(0.52, () => {
      motes(s, s.center, { color: [s.c.light, '#FFFFFF'], count: 26, spread: [1.4, 1.8, 0.3] });
      s.fx.light(s.p(0, 0, 0.7), { color: s.c.light, intensity: 10, duration: 0.5 });
    });
    // beat 3: the blueprint
    emblem(s, drawBlueprint, { t: 0.58, w: 2.5, aspect: 0.625, px: 512, where: 'behind', blend: 'add', color: '#9CC8FF', opacity: 0.85, hold: 0.28, drift: 1.07 });
    s.drop(fr, 1.08, 0.18);
  },

  // Mr. Bean — Teddy drops onto the pedestal beside the slab, cocks his head... and flops over, as Teddy does.
  'mr-bean': (s) => {
    const st = stand(s, 0.84, 0.3);
    const ted = group(s, st);
    const fur = solidMat(s, '#8D6E63', { metal: 0, rough: 0.95 });
    const muzzle = solidMat(s, '#CDB7A2', { metal: 0, rough: 0.9 });
    const black = solidMat(s, '#111111', { metal: 0.3, rough: 0.25 });
    const S = new THREE.SphereGeometry(1, 18, 14);
    const ball = (parent: THREE.Object3D, mat: THREE.Material, r: number, x: number, y: number, z: number, sy = 1) => {
      part(s, parent, S, mat, x, y, z).scale.set(r, r * sy, r);
    };
    ball(ted, fur, 0.13, 0, 0.15, 0, 1.12);
    ball(ted, fur, 0.05, -0.075, 0.045, 0.075);
    ball(ted, fur, 0.05, 0.075, 0.045, 0.075);
    ball(ted, fur, 0.046, -0.135, 0.2, 0.035);
    ball(ted, fur, 0.046, 0.135, 0.2, 0.035);
    const head = group(s, ted, 0, 0.29, 0);
    ball(head, fur, 0.1, 0, 0.08, 0);
    ball(head, fur, 0.038, -0.078, 0.165, -0.01);
    ball(head, fur, 0.038, 0.078, 0.165, -0.01);
    ball(head, muzzle, 0.046, 0, 0.055, 0.08, 0.8);
    ball(head, black, 0.016, 0, 0.072, 0.122);
    ball(head, black, 0.014, -0.038, 0.11, 0.088);
    ball(head, black, 0.014, 0.038, 0.11, 0.088);
    s.tl.fromTo(ted.position, { y: 1.25 }, { y: 0, duration: 0.34, ease: 'bounce.out' }, 0);
    s.tl.to(ted.scale, { x: 1.16, y: 0.84, z: 1.16, duration: 0.04, ease: 'power2.out' }, 0.12);
    s.tl.to(ted.scale, { x: 1, y: 1, z: 1, duration: 0.25, ease: 'elastic.out(1, 0.4)' }, 0.16);
    s.at(0.12, () => smoke(s, floorPt(s, 0.84, 0.3), { count: 6, size: [0.08, 0.16], opacity: [0.12, 0.2], rise: [0.1, 0.4], color: ['#9C948A', '#7D766D'] }));
    sfx(s, 0.12, 'card_place', 0.28, 1.9);
    s.tl.to(head.rotation, { z: 0.4, duration: 0.18, ease: 'back.out(2.5)' }, 0.38);
    s.tl.to(ted.rotation, { z: -1.35, duration: 0.24, ease: 'power2.in' }, 0.62);
    s.drop(st, 0.95, 0.14);
  },

  // Plastic Man — Plas turns into a red rubber ball in shades and boings across the pedestal in squash-and-stretch hops.
  'plastic-man': (s) => {
    const Z = 0.55;
    const st = stand(s, 0, Z);
    const ball = group(s, st);
    const R = 0.11;
    part(s, ball, new THREE.SphereGeometry(R, 24, 16), solidMat(s, s.c.primary, { metal: 0.1, rough: 0.3 }), 0, R, 0);
    part(s, ball, new THREE.TorusGeometry(R * 1.01, 0.017, 8, 34), solidMat(s, s.c.secondary, { metal: 0.3, rough: 0.35 }), 0, R * 0.85, 0).rotation.x = Math.PI / 2;
    part(s, ball, new THREE.BoxGeometry(0.15, 0.036, 0.03), solidMat(s, '#0E0E10', { metal: 0.6, rough: 0.2 }), 0, R + 0.045, 0.088).rotation.x = -0.35;
    const lens = new THREE.SphereGeometry(0.011, 8, 6);
    const shine = solidMat(s, '#FFFFFF', { metal: 0, rough: 0.2, emissive: '#FFFFFF', emissiveIntensity: 0.8 });
    part(s, ball, lens, shine, -0.035, R + 0.052, 0.106);
    part(s, ball, lens, shine, 0.035, R + 0.052, 0.106);
    const xs = [-1.5, -0.82, -0.08, 0.62, 1.22];
    const ap = [0.3, 0.2, 0.18, 0.28];
    const D = 0.14;
    const SQ = 0.04;
    ball.position.set(xs[0]!, 0, 0);
    ball.scale.setScalar(0.001);
    for (let i = 0; i < 4; i++) {
      const t = i * (D + SQ);
      s.tl.to(ball.position, { x: xs[i + 1]!, duration: D, ease: 'none' }, t);
      s.tl.to(ball.position, { y: ap[i]!, duration: D / 2, ease: 'power2.out' }, t);
      s.tl.to(ball.position, { y: 0, duration: D / 2, ease: 'power2.in' }, t + D / 2);
      s.tl.to(ball.scale, { x: 0.8, y: 1.28, z: 0.8, duration: 0.05, ease: 'power2.out' }, t);
      s.tl.to(ball.scale, { x: 1, y: 1, z: 1, duration: 0.06, ease: 'power2.in' }, t + 0.05);
      s.tl.to(ball.scale, { x: 1.34, y: 0.64, z: 1.34, duration: 0.025, ease: 'power2.out' }, t + D);
      const land = floorPt(s, xs[i + 1]!, Z).setY(s.disc.y + 0.02);
      s.at(t + D, () =>
        burst(s, { count: 8, at: land, ring: { radius: 0.06, axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.3, speed: [0.05, 0.2], radial: [0.6, 1.2] }, life: [0.2, 0.35], size: [0.025, 0.04], color: [PAPER, s.c.secondary], gravity: 0, drag: 2, shape: 'dot', intensity: 1.6 }),
      );
    }
    const tEnd = 3 * (D + SQ) + D;
    s.tl.to(ball.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'elastic.out(1.2, 0.3)' }, tEnd + 0.025);
    sfx(s, D, 'card_place', 0.25, 2.1);
    sfx(s, tEnd, 'card_place', 0.3, 1.8);
    s.drop(st, tEnd + 0.26, 0.16);
  },

  // Spider-Man — THWIP x4: web lines shoot from the slab's corners to the frame and twang taut; an orb web glints behind
  // and a little spider drops in on its thread.
  'spider-man': (s) => {
    const fr = frame(s);
    const silk = glowMat(s, '#F4F6FA', { intensity: 1.6 });
    const lineGeo = rodGeo(0.0075, 1, 5);
    const lines: [number, number, number, number][] = [
      [-0.47, 0.77, -1.9, 1.4],
      [0.47, 0.77, 1.95, 1.3],
      [-0.47, -0.77, -1.95, -1.25],
      [0.47, -0.77, 1.85, -1.3],
    ];
    lines.forEach(([cx, cy, ex, ey], i) => {
      const piv = group(s, fr, cx, cy, -0.02);
      const rot = aim(ex - cx, ey - cy);
      piv.rotation.z = rot;
      const line = part(s, piv, lineGeo, silk.material);
      line.scale.set(1, 0.001, 1);
      const t = i * 0.045;
      s.tl.to(line.scale, { y: Math.hypot(ex - cx, ey - cy), duration: 0.08, ease: 'power3.out' }, t);
      s.tl.fromTo(piv.rotation, { z: rot + (i % 2 ? -0.035 : 0.035) }, { z: rot, duration: 0.45, ease: 'elastic.out(1.4, 0.1)', immediateRender: false }, t + 0.08);
      s.at(t + 0.08, () => {
        const p = s.p(ex, ey, -0.02);
        glint(s, p, { size: 0.22 });
        motes(s, p, { color: ['#FFFFFF', '#DDE6F5'], count: 6, spread: 0.06, speed: [0.3, 0.9] });
      });
    });
    s.tl.to(silk.intensity, { value: 3.2, duration: 0.05, yoyo: true, repeat: 3 }, 0.16);
    sfx(s, 0, 'card_whoosh', 0.32, 1.9);
    // beat 2: the web and the spider
    emblem(s, drawWeb, { t: 0.26, w: 2.7, px: 512, where: 'behind', blend: 'add', color: '#E8EEFF', opacity: 0.5, hold: 0.42, spin: 0.12, pop: 0.2, ease: 'power3.out' });
    // a short, dim thread of its own (not the pulsing silk) so the eye lands on the spider, not the line
    const top = 1.1;
    const X = -0.8;
    const thread = part(s, fr, lineGeo, glowMat(s, '#E8ECF4', { intensity: 0.8 }).material, X, top, 0.04);
    thread.rotation.z = Math.PI;
    thread.scale.set(1, 0.001, 1);
    const spider = flat(s, fr, spriteMat(s, canvasTex(s, drawSpider, 128), { blend: 'alpha' }), 0.36, 0.36, X, top, 0.05);
    spider.visible = false;
    const drop = { y: top };
    s.at(0.34, () => {
      spider.visible = true;
    });
    s.tl.to(
      drop,
      {
        y: 0.42,
        duration: 0.42,
        ease: 'elastic.out(1, 0.45)',
        onUpdate: () => {
          spider.position.y = drop.y;
          thread.scale.y = Math.max(0.001, top - drop.y - 0.07);
        },
      },
      0.34,
    );
    sfx(s, 0.34, 'ui_hover', 0.4, 0.75);
    s.drop(fr, 1.0, 0.18);
  },

  // SpongeBob — the Krabby Patty flip: the spatula tosses a patty end over end and catches it, soap bubbles drifting up.
  spongebob: (s) => {
    const fr = frame(s);
    const sp = group(s, fr, -0.92, -0.64, 0.18);
    sp.rotation.x = 0.5;
    const steel = solidMat(s, '#C9CED6', { metal: 0.9, rough: 0.3 });
    part(s, sp, new THREE.BoxGeometry(0.24, 0.012, 0.17), steel);
    const ang = aim(-0.93, -0.37);
    part(s, sp, rodGeo(0.009, 0.13, 6), steel, -0.12, 0, 0).rotation.z = ang;
    part(s, sp, rodGeo(0.02, 0.2, 10), solidMat(s, '#5D4037', { metal: 0, rough: 0.8 }), -0.12 - 0.93 * 0.13, -0.37 * 0.13, 0).rotation.z = ang;
    popIn(s, sp, 0, 0.1);
    // the patty: centred group so it flips around its middle
    const seat: [number, number, number] = [-0.92, -0.555, 0.18];
    const pat = group(s, fr, ...seat);
    pat.rotation.x = 0.5;
    const stack = group(s, pat, 0, -0.08, 0);
    const layer = (geo: THREE.BufferGeometry, col: string, y: number, rough = 0.7) => part(s, stack, geo, solidMat(s, col, { metal: 0, rough }), 0, y, 0);
    layer(new THREE.CylinderGeometry(0.1, 0.09, 0.034, 22), '#D9963F', 0.017);
    layer(new THREE.CylinderGeometry(0.104, 0.104, 0.03, 22), '#4E2A12', 0.049, 0.85);
    layer(new THREE.BoxGeometry(0.16, 0.008, 0.16), '#FFC107', 0.067, 0.5).rotation.y = Math.PI / 4;
    layer(new THREE.CylinderGeometry(0.114, 0.112, 0.01, 22), '#7CB342', 0.075, 0.6);
    layer(new THREE.SphereGeometry(0.1, 20, 10, 0, TAU, 0, Math.PI / 2), '#E3A24C', 0.08, 0.55).scale.y = 0.72;
    popIn(s, pat, 0, 0.1);
    s.tl.to(sp.rotation, { z: 0.38, duration: 0.06, ease: 'power2.out' }, 0.02);
    s.tl.to(sp.rotation, { z: 0, duration: 0.25, ease: 'elastic.out(1.1, 0.4)' }, 0.08);
    fly(s, pat, { from: seat, to: seat, t: 0, dur: 0.4, arc: 0.55, ease: 'none', spin: [TAU / 0.4, 0, 0] });
    sfx(s, 0.02, 'ui_click', 0.35, 1.4);
    // the catch
    s.tl.fromTo(pat.scale, { x: 1.12, y: 0.82, z: 1.12 }, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'elastic.out(1, 0.4)', immediateRender: false }, 0.4);
    s.tl.fromTo(sp.position, { y: -0.68 }, { y: -0.64, duration: 0.2, ease: 'elastic.out(1, 0.4)', immediateRender: false }, 0.4);
    s.at(0.4, () => {
      glint(s, s.p(-0.92, -0.45, 0.25), { color: '#FFF8D6', size: 0.32 });
      burst(s, {
        count: 16,
        at: s.p(-1.0, -0.3, 0.1),
        spread: [0.3, 0.25, 0.15],
        velocity: { dir: [0, 1, 0], cone: 0.6, speed: [0.3, 0.9], swirl: [0.3, 0.9] },
        life: [0.7, 1.1],
        size: [0.04, 0.085],
        color: ['#BFE9FF', '#FFFFFF', '#FFF3B0'],
        gravity: -0.6,
        drag: 1,
        shape: 'ring',
        intensity: [1.2, 1.8],
      });
    });
    sfx(s, 0.4, 'card_place', 0.25, 2.2);
    s.drop(fr, 0.9, 0.16);
  },

  // Squirrel Girl — a huge bushy tail swishes up from behind the slab and flicks a volley of acorns: NUTS!
  'squirrel-girl': (s) => {
    const fr = frame(s);
    const tailGeo = new THREE.PlaneGeometry(0.75, 1.5);
    tailGeo.translate(0, 0.75, 0);
    const tail = part(s, fr, tailGeo, spriteMat(s, canvasTex(s, drawTail(s.rng), 256, 2), { blend: 'alpha' }), -0.42, -0.8, -0.14);
    tail.renderOrder = 29;
    tail.rotation.z = 1.5;
    tail.scale.setScalar(0.001);
    s.tl.to(tail.scale, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(1.8)' }, 0);
    s.tl.to(tail.rotation, { z: 0.35, duration: 0.2, ease: 'back.out(1.6)' }, 0);
    s.tl.to(tail.rotation, { z: 0.75, duration: 0.07, ease: 'power2.in' }, 0.28);
    s.tl.to(tail.rotation, { z: 0.45, duration: 0.3, ease: 'elastic.out(1.1, 0.35)' }, 0.35);
    s.tl.to(tail.rotation, { z: 1.6, duration: 0.2, ease: 'power2.in' }, 0.72);
    sfx(s, 0, 'card_whoosh', 0.3, 1.3);
    // the acorns
    const nutGeo = new THREE.SphereGeometry(1, 14, 10);
    const capGeo = new THREE.SphereGeometry(1, 14, 8, 0, TAU, 0, Math.PI / 2);
    const stemGeo = new THREE.CylinderGeometry(0.008, 0.01, 0.03, 6);
    const nutMat = solidMat(s, '#B8743A', { metal: 0.1, rough: 0.45 });
    const capMat = solidMat(s, '#5D3A1E', { metal: 0, rough: 0.9 });
    const from: [number, number, number] = [-1.3, 0.35, 0.05];
    const targets: [number, number, number][] = [
      [-2.0, -0.6, 0.3],
      [-1.75, -1.2, 0.35],
      [-1.35, -1.05, 0.25],
    ];
    targets.forEach((to, i) => {
      const ac = group(s, fr);
      part(s, ac, nutGeo, nutMat).scale.set(0.05, 0.064, 0.05);
      part(s, ac, capGeo, capMat, 0, 0.03, 0).scale.set(0.056, 0.045, 0.056);
      part(s, ac, stemGeo, capMat, 0, 0.08, 0);
      fly(s, ac, { from, to, t: 0.34 + i * 0.03, dur: 0.5, arc: 0.35 + i * 0.08, ease: 'none', spin: [7 + i, 9, 5 - i * 3] });
    });
    s.at(0.34, () => {
      const p = s.p(...from);
      glint(s, p, { color: '#FFE3A8', size: 0.3 });
      flakes(s, p, { color: ['#9C5B2E', '#C98A4B', '#FFC94A'], shape: 'feather', count: 8, spread: 0.12, speed: [0.6, 1.4], gravity: 1 });
    });
    sfx(s, 0.34, 'ui_click', 0.35, 1.6);
    s.drop(fr, 0.95, 0.16);
  },
};

export default SET;
