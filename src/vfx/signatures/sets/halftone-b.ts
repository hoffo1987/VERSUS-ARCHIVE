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
import { parts, strand } from './miniature';
import { hand as makeHand } from './hand';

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
    const reach = s.fit(-0.97, -0.82);
    const piv = group(s, fr, reach, -0.78, 0.2);
    const kit = parts(s, piv);
    for (let i = 0; i < 6; i++) kit.ring('#9A6BE9', [0, 0.021 + 0.029 * i, 0], 0.025, 0.006).rotation.x = 1.42;
    for (const k of [-1, 1]) {
      kit.rod('#E8BB2E', [0, 0.218, 0], [k * 0.094, 0.411, 0], 0.011);
      kit.rod('#8F5AE1', [k * 0.156, 0.509, 0], [k * 0.156, 0.611, 0], 0.015);
    }
    part(s, piv, rodGeo(0.026, 0.26, 10), solidMat(s, '#24162F', { metal: 0, rough: 0.85 }));
    part(s, piv, rodGeo(0.015, 0.11, 8), solidMat(s, s.c.secondary, { metal: 0.6, rough: 0.3 }), 0, 0.26, 0);
    part(s, piv, new THREE.TorusGeometry(0.15, 0.021, 8, 34), solidMat(s, s.c.primary, { metal: 0.35, rough: 0.35 }), 0, 0.56, 0).scale.set(1, 1.28, 1);
    const netMat = spriteMat(s, canvasTex(s, drawStrings(s.c.secondary), 128), { blend: 'alpha', opacity: 0.9 });
    part(s, piv, new THREE.CircleGeometry(0.15, 28), netMat, 0, 0.56, 0).scale.set(1, 1.28, 1);
    piv.rotation.z = -1.1;
    popIn(s, piv, 0, 0.1);
    const ball = part(s, fr, new THREE.SphereGeometry(0.055, 16, 12), solidMat(s, '#D6EC3F', { metal: 0, rough: 0.9, emissive: '#3A4410' }));
    fly(s, ball, { from: [reach + 0.125, -0.62, 0.22], to: [reach, -0.22, 0.22], t: 0, dur: 0.16, ease: 'power2.out', spin: [0, 0, 8] });
    // the swing: the head passes the ball at ~0.185
    s.tl.to(piv.rotation, { z: -1.3, duration: 0.08, ease: 'power2.out' }, 0.02);
    s.tl.to(piv.rotation, { z: 1.45, duration: 0.103, ease: 'power3.in' }, 0.1);
    s.tl.to(piv.rotation, { z: 1.665, duration: 0.096, ease: 'power2.out' }, 0.203);
    s.tl.to(piv.rotation, { z: 0.292, duration: 0.221, ease: 'back.out(1.47)' }, 0.302);
    sfx(s, 0.1, 'card_whoosh', 0.38, 1.25);
    const out = new THREE.Vector3().addScaledVector(s.right, -2.3).addScaledVector(s.up, 0.95).normalize();
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.185, () => {
      const p = s.p(reach, -0.22, 0.22);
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
    const garden = parts(s, carrot);
    // Reveal the pale cut face at three different depths, without shrinking
    // the whole carrot. The shoulders and peel marks stay put between bites.
    const cuts = [0, -0.139, -0.326, -0.512, -0.764] as const;
    const sizes = [0.087, 0.124, 0.103, 0.071, 0.006] as const;
    const pieces = Array.from({ length: 4 }, (_, j) => {
      const piece = group(s, carrot, 0, cuts[j], 0);
      const h = cuts[j]! - cuts[j + 1]!, r = sizes[j]!, b = sizes[j + 1]!;
      garden.rod('#F57614', [0, 0, 0], [0, -h, 0], r, b, piece);
      garden.rod('#FFCC74', [0, -h, 0], [0, -h - 0.009, 0], b * 0.86, b * 0.85, piece);
      for (let k = 1; k < 4; k++) {
        const y = h * k * -0.237;
        const rad = r + (b - r) * k * 0.236;
        const sign = k % 2 ? 1 : -1;
        garden.rod(k % 2 ? '#9D3A14' : '#FBA044', [-sign * rad * 0.12, y, rad], [sign * rad * 0.618, y + 0.012, rad * 0.854], 0.004, 0.011, piece);
      }
      return piece;
    });
    for (let i = 0; i < 5; i++) {
      const sprig = group(s, carrot);
      sprig.rotation.z = (i - 2) * 0.379;
      sprig.rotation.y = Math.sin(i * 3.114) * 0.44;
      const emerald = i % 2 ? '#68B243' : '#438830';
      garden.rod(emerald, [0, 0, 0], [0, 0.32, 0], 0.018, 0.003, sprig);
      for (const d of [-1, 1]) garden.ball(emerald, [d * 0.031, 0.182 + d * 0.027, 0], [0.034, 0.123, 0.026], sprig).rotation.z = -d * 0.38;
      garden.ball('#9DC348', [0, 0.312, 0], [0.033, 0.082, 0.038], sprig);
      s.tl.to(sprig.rotation, { z: sprig.rotation.z - 0.42, duration: 0.086, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.21 + i * 0.006);
    }
    const burrow = group(s, st, -0.064, 0, -0.091);
    for (const d of [-1, 1]) {
      const ear = group(s, burrow, 0.063 * d, 0, 0);
      const grey = '#A1A7B4';
      garden.ball(grey, [0, 0.477, 0], [0.129, 0.551, 0.091], ear);
      garden.ball('#F6A2AC', [0, 0.511, 0.042], [0.085, 0.427, 0.066], ear);
      const base = d === 1 ? 0.124 : s.fit(0.586, 0.382);
      ear.rotation.z = base;
      ear.scale.y = 0.001;
      s.tl.to(ear.scale, { y: d === 1 ? 1.643 : 1.728, duration: 0.171, ease: 'back.out(2.83)' }, d === 1 ? 0.056 : 0.029);
      for (let i = 0; i < 3; i++) s.tl.to(ear.rotation, { z: base + 0.229 * d, duration: 0.057, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.385 + i * 0.12);
      s.tl.to(ear.rotation, { z: base + 0.513, duration: 0.158, ease: 'power2.out' }, 0.746);
      s.tl.to(ear.scale, { y: 0.003, duration: 0.149, ease: 'power2.in' }, d === 1 ? 0.787 : 0.84);
    }
    const fit = s.fit(1, 0.751);
    st.scale.set(fit, fit, fit);
    // beat 1: yanked out of the ground, tip swung away from the slab
    s.tl.to(carrot.position, { x: -0.584, y: 0.921, z: 0.124, duration: 0.241, ease: 'back.out(1.448)' }, 0.06);
    s.tl.to(carrot.rotation, { z: 1.138, duration: 0.197, ease: 'power2.out' }, 0.182);
    // Each bite feeds the rest into the same spot on the left edge.
    [3, 2, 1].forEach((j, i) => {
      const t = 0.4 + i * 0.12;
      const length = -cuts[j]!;
      const piece = pieces[j]!;
      s.tl.to(piece.scale, { y: 0.01, duration: 0.027, ease: 'power4.out' }, t);
      s.at(t + 0.028, () => { piece.visible = false; });
      s.tl.to(carrot.position, { x: -length * 0.858, y: 0.642 + length * 0.419, duration: 0.092, ease: 'sine.inOut' }, t + 0.014);
      s.tl.to(carrot.rotation, { z: 1.252, duration: 0.055, repeat: 1, yoyo: true }, t);
      s.at(t, () => {
        carrot.updateWorldMatrix(true, false);
        const tip = carrot.localToWorld(new THREE.Vector3(0, -length, 0));
        flakes(s, tip, { color: ['#F57C00', '#FFB74D', '#FFE0B2'], shape: 'square', count: 11, size: [0.021, 0.037], speed: [1, 2.2], cone: 1.4, gravity: 6, spread: 0.03, life: [0.275, 0.454] });
      });
    });
    // the stub goes over the shoulder
    s.tl.to(carrot.position, { x: -0.675, z: -0.108, duration: 0.279, ease: 'sine.out' }, 0.745);
    s.tl.to(carrot.position, { y: 1.623, duration: 0.162, ease: 'power2.out' }, 0.745);
    s.tl.to(carrot.position, { y: 0.449, duration: 0.195, ease: 'power2.in' }, 0.907);
    s.tl.to(carrot.rotation, { z: 6.638, duration: 0.311, ease: 'none' }, 0.745);
    s.drop(st, 1.0, 0.14);
    s.drop(hole.obj, 1.05, 0.2);
  },

  // Captain America — the star shield snaps up and deflects a hail of bullets; then Mjolnir whirls in and calls the lightning: worthy.
  'captain-america': (s) => {
    const fr = frame(s);
    const x = s.fit(-1.043, -0.886);
    const shield = group(s, fr, x, -1.2, 0.216);
    const kit = parts(s, shield);
    const steel = '*#E2E6EF', ruby = '*#CA2138';
    // Each annulus runs along the same spherical cap. The star sits on
    // the crown, and the leather cuffs are visible in the wind-up.
    const rings: [number, number, string][] = [
      [0.29, 0.366, ruby], [0.215, 0.29, steel], [0.139, 0.215, ruby], [0, 0.139, '*#25458E'],
    ];
    const curve = 0.829, z = (r: number) => Math.sqrt(curve * curve - r * r) - 0.743;
    rings.forEach(([a, b, color]) => {
      const t = Math.asin(a / curve);
      const shell = kit.part(new THREE.SphereGeometry(curve, 56, 6, 0, TAU, t, Math.asin(b / curve) - t), color, [0, 0, -0.743]);
      shell.rotation.x = Math.PI / 2;
      if (a) kit.ring('*#745564', [0, 0, z(a)], a, 0.0025);
    });
    kit.ring(steel, [0, 0, -0.004], 0.362, 0.012);
    kit.cut(steel, [0, 0, 0.092], starShape(0.136, 0.055), 0.013);
    for (const sign of [-1, 1]) {
      const cuff = kit.ring('*#86503B', [sign * 0.141, 0, 0.028], 0.094, 0.022);
      cuff.rotation.y = Math.PI / 2;
      kit.ball(steel, [sign * 0.14, 0.1, 0.06], [0.03, 0.026, 0.021]);
    }
    const size = s.fit(1.235, 0.971);
    popIn(s, shield, 0, 0.133, size, 'power2.out');
    s.tl.to(shield.position, { y: -0.141, duration: 0.159, ease: 'back.out(1.5)' }, 0);
    s.tl.fromTo(shield.rotation, { y: 2.724, z: -2.189 }, { y: -0.238, z: 0.041, duration: 0.169, ease: 'power2.out' }, 0);
    const defl = new THREE.Vector3().addScaledVector(s.right, -0.7).addScaledVector(s.up, 0.35).addScaledVector(s.toCam, 0.6).normalize();
    [0.17, 0.23, 0.29].forEach((t, i) => {
      const u = -0.176 + i * 0.136, v = [0.077, 0.223, 0.054][i]!;
      const p = s.p(x + size * (u - 0.015), -0.141 + size * v, 0.216 + size * z(Math.hypot(u, v)));
      const incoming = s.p(-2.436, 0.733 - 0.428 * i, 0.799);
      const out = s.p(-1.817, 1.33 - i * 1.08, 1.318);
      const shot = prop(s, new THREE.CylinderGeometry(0.007, 0.014, 0.294, 7), glowMat(s, '#FFC78A', { intensity: 1.833 }).material);
      const longitudinal = new THREE.Vector3(0, 1, 0);
      shot.quaternion.setFromUnitVectors(longitudinal, p.clone().sub(incoming).normalize());
      fly(s, shot, { from: incoming, to: p, t: t - 0.073, dur: 0.073, ease: 'none' });
      fly(s, shot, { from: p, to: out, t, dur: 0.088, ease: 'none' });
      s.at(t, () => {
        shot.quaternion.setFromUnitVectors(longitudinal, out.clone().sub(p).normalize());
        const contact = shield.localToWorld(new THREE.Vector3(u, v, z(Math.hypot(u, v))));
        sparks(s, contact, { color: ['#FFF4E0', '#FFD58A'], count: 10, dir: defl, cone: 0.8, speed: [3, 6], gravity: 4 });
        glint(s, contact, { size: 0.192, life: 0.116 });
      });
      s.tl.to(shield.rotation, { y: i % 2 ? -0.441 : 0.057, duration: 0.028, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
      s.drop(shot, t + 0.078, 0.016);
    });
    s.tl.to(shield.rotation, { y: 0.453, z: 0.101, x: -0.142, duration: 0.391, ease: 'sine.inOut' }, 0.358);
    s.tl.to(shield.position, { y: 0.135, z: 0.063, duration: 0.437, ease: 'sine.inOut' }, 0.36);
    s.at(0.17, () => s.fx.light(s.p(-1.32, 0.22, 0.69), { color: '#E8F0FF', intensity: 1.8, duration: 0.22 }));
    sfx(s, 0.17, 'clash_hit', 0.35, 1.7);
    // beat 2: Mjolnir — whirls in and lands the way it rests: head down on the pedestal top, handle up.
    const HAM_X = 0.7;
    const HAM_Z = 0.2;
    const st = stand(s, HAM_X, HAM_Z);
    const ham = group(s, st);
    const design = parts(s, ham);
    const heft = s.fit(1.963, 1.758);
    ham.scale.setScalar(heft);
    const iron = '*#858C9C', silver = '*#CCD2DC', leather = '#643831';
    design.box(iron, [0, 0.122, 0], [0.228, 0.153, 0.146]);
    for (const sign of [-1, 1]) {
      const face = design.part(new THREE.CylinderGeometry(0.081, 0.099, 0.039, 8), silver, [sign * 0.126, 0.122, 0]);
      face.rotation.z = -sign * Math.PI / 2;
      design.box('*#545866', [sign * 0.098, 0.122, 0], [0.012, 0.158, 0.151]);
      for (let j = -1; j < 2; j++) design.rod(silver, [0.043 * j, 0.156, 0.076], [0.042 * j + sign * 0.022, 0.088, 0.076], 0.005);
    }
    design.ring(silver, [0, 0.122, 0.077], 0.042, 0.006);
    design.rod(leather, [0, -0.252, 0], [0, 0.064, 0], 0.025);
    for (let i = 0; i < 7; i++) design.ring(iron, [0, -0.223 + i * 0.04, 0], 0.026, 0.006).rotation.x = 1.411;
    design.rod(silver, [0, -0.262, 0], [0, -0.227, 0], 0.039, 0.034);
    const strap = group(s, ham, 0, -0.251);
    design.ring(leather, [0, -0.061, 0], 0.061, 0.009, strap).scale.x = 0.466;
    s.tl.to(strap.rotation, { z: 1.462, duration: 0.193, ease: 'power1.in' }, 0.359);
    s.tl.to(strap.rotation, { z: -2.811, duration: 0.349, ease: 'elastic.out(1,0.66)' }, 0.556);
    // Head down. The bevel touches the tabletop and the strap settles.
    const REST = 0.201 * heft;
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
        const pommel = ham.localToWorld(new THREE.Vector3(0, -0.262, 0));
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
    const piv = group(s, fr, s.fit(-0.19, -0.097), s.fit(-0.468, -0.543), -0.12);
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
    const trim = parts(s, piv);
    for (const k of [-1, 1]) {
      trim.ring('*#C3B59B', [k * 0.282, 1.05, 0], 0.238, 0.013).rotation.y = Math.PI / 2;
      trim.box(k === 1 ? '#EF2C52' : '#1E1A20', [k * 0.146, 1.05, 0.237], [0.105, 0.105, 0.018]).rotation.z = Math.PI / 4;
    }
    for (let i = 0; i < 8; i++) trim.ring(i % 2 ? '#E6E0C0' : '#A82749', [0, 0.18 + i * 0.067, 0], 0.037, 0.009).rotation.x = 1.42;
    piv.rotation.z = 0.45;
    popIn(s, piv, 0, 0.1, s.fit(1, 0.847));
    s.tl.to(piv.rotation, { z: 0.22, duration: 0.12, ease: 'power2.out' }, 0);
    s.tl.to(piv.rotation, { z: 2.0, duration: 0.11, ease: 'power3.in' }, 0.12);
    s.tl.to(piv.rotation, { z: 1.62, duration: 0.09, ease: 'power2.out' }, 0.23);
    s.tl.to(piv.rotation, { z: 2.0, duration: 0.22, ease: 'bounce.out' }, 0.32);
    sfx(s, 0.23, 'clash_hit', 0.45, 0.85);
    s.at(0.23, () => {
      const hit = s.p(s.fit(-1.08, -0.832), -1.18, -0.05);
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
      glint(s, s.p(s.fit(-1.15, -0.876), -0.8, 0.15), { color: '#FFE3EC', size: 0.35 });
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
    const x = s.fx.camera.aspect < 0.756 ? 0.838 : 0.926;
    const cig = group(s, fr, -x, -0.317, 0.146);
    cig.rotation.z = -0.364;
    const m = parts(s, cig);
    m.rod('#834125', [-0.279, 0, 0], [0.288, 0, 0], 0.094, 0.074);
    m.rod('#164D90', [0.053, 0, 0], [0.185, 0, 0], 0.089);
    for (const k of [0.05, 0.192]) m.ring('#F9B616', [k, 0, 0], 0.089, 0.012).rotation.y = Math.PI / 2;
    m.box('#F7D470', [0.093, 0, 0.091], [0.016, 0.09, 0.008]);
    m.box('#F7D470', [0.146, 0, 0.091], [0.016, 0.09, 0.008]);
    m.box('#F7D470', [0.119, 0, 0.091], [0.07, 0.014, 0.008]);
    const ember = glowMat(s, '#FF6A1F', { intensity: 1.7 });
    m.part(new THREE.CylinderGeometry(0.094, 0.09, 0.041, 16), ember.material, [-0.283, 0, 0]).rotation.z = Math.PI / 2;
    popIn(s, cig, 0, 0.14);
    const TIP: [number, number, number] = [-x - 0.269, -0.216, 0.17];
    // A soft felt brim, two pinches and a jaunty feather. The hat tips to the last puff.
    const hat = group(s, fr, x + 0.039, 0.255, 0.18);
    const felt = parts(s, hat);
    felt.ball('#4E352C', [0, -0.087, 0], [0.408, 0.049, 0.315]);
    felt.rod('#A67144', [0, -0.073, 0], [0, 0.143, 0], 0.281, 0.221);
    felt.rod('#433029', [0, -0.051, 0], [0, 0.028, 0], 0.284, 0.269);
    for (const side of [-1, 1]) felt.ball('#B37D4D', [side * 0.101, 0.129, 0], [0.13, 0.098, 0.231]);
    felt.rod('#FCFAE2', [0.197, -0.004, 0.174], [0.316, 0.354, 0.198], 0.008, 0.006);
    for (let i = 0; i < 5; i++)
      felt.ball(i % 2 ? '#FFE18B' : '#F6F1DF', [0.246 + i * 0.017, 0.142 + i * 0.048, 0.187],
        [0.04, 0.062, 0.012]).rotation.z = -0.67;
    felt.ball('#BE3122', [0.204, -0.006, 0.183], [0.038, 0.04, 0.017]);
    popIn(s, hat, 0.131, 0.195, 1, 'back.out(1.33)');
    s.tl.fromTo(hat.rotation, { z: 0.673, x: -0.426 }, { z: -0.224, x: 0.206, duration: 0.344, ease: 'back.out(1.51)' }, 0.11);
    s.tl.to(hat.rotation, { z: 0.073, x: 0.68, duration: 0.164, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.469);
    s.tl.to(ember.intensity, { value: 3.9, duration: 0.14, ease: 'power2.in' }, 0.04);
    s.tl.to(ember.intensity, { value: 2.6, duration: 0.25, ease: 'power2.out' }, 0.18);
    s.at(0.08, () => s.fx.light(s.p(...TIP), { color: '#FF7A2E', intensity: 2.45, duration: 0.45, attack: 0.08 }));
    const ringGeo = new THREE.TorusGeometry(0.087, 0.015, 8, 28);
    for (let i = 0; i < 3; i++) {
      const g = glowMat(s, '#D9D4CB', { intensity: 1.1, opacity: 0, blend: 'alpha' });
      const ring = part(s, fr, ringGeo, g.material, TIP[0], TIP[1], TIP[2]);
      ring.rotation.set(-0.664, 0.38, -0.173);
      ring.scale.setScalar(0.5);
      const t = 0.148 + i * 0.153;
      s.tl.set(g.opacity, { value: 0.8 }, t);
      s.tl.to(ring.position, { x: TIP[0] + 0.151 + 0.091 * i, y: TIP[1] + 1.147 - i * 0.234, duration: 0.6, ease: 'power2.out' }, t);
      s.tl.to(ring.scale, { x: 2.751 - 0.31 * i, y: 2.751 - 0.31 * i, z: 2.4, duration: 0.6, ease: 'power2.out' }, t);
      s.tl.to(g.opacity, { value: 0, duration: 0.45, ease: 'power1.in' }, t + 0.2);
      s.at(t, () => smoke(s, s.p(...TIP), { count: 4, size: [0.06, 0.12], opacity: [0.12, 0.22], rise: [0.3, 0.6], spread: 0.03 }));
    }
    s.at(0.06, () =>
      flakes(s, s.p(-0.62, 0.35, 0.05), { color: ['#FFFFFF', '#EDE7DD'], shape: 'feather', count: 10, spread: 0.2, speed: [0.6, 1.4], dir: s.up.clone().sub(s.right).normalize(), cone: 0.8, gravity: 0.8, life: [0.9, 1.3] }),
    );
    sfx(s, 0.18, 'vfx_stealth', 0.3, 1.35);
    s.drop(fr, 0.824, 0.186);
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

  // Mister Fantastic catches both halves of the emblem and joins them over the slab.
  'mr-fantastic': (s) => {
    const fr = frame(s);
    const kit = parts(s, fr);
    const suit = solidMat(s, '#2175CE', { metal: 0.19, rough: 0.38, emissive: '#1553B9', emissiveIntensity: 0.48 });
    // The stretch is one continuous sleeve from shoulder to wrist.
    // Two halves are caught separately and pressed together above the glass.
    const radius = 0.298, outer = s.fit(1.273, 0.929);
    for (const d of [-1, 1]) {
      const t = d < 0 ? 0.061 : 0;
      const arm = strand(s, fr, suit, 34);
      const hand = makeHand(s, fr, '#AAC8E3', '#BBCFDF');
      const cuff = new THREE.Group();
      fr.add(cuff);
      kit.rod('#1C2143', [0, -0.293, 0], [0, -0.137, 0], 0.109, 0.115, cuff);
      kit.rod('+#82F7FF', [0, -0.251, 0], [0, -0.218, 0], 0.116, 0.116, cuff);
      const seal = new THREE.Group();
      fr.add(seal);
      const relief = new THREE.Group();
      seal.add(relief);
      relief.scale.x = d;
      kit.part(new THREE.CylinderGeometry(radius, radius, 0.061, 32, 1, false, 0, Math.PI), '*#A8D9F3', [0, 0, 0], relief).rotation.x = Math.PI / 2;
      kit.print((c, w, h) => {
        if (d < 0) { c.translate(w, 0); c.scale(-1, 1); }
        const x = d < 0 ? w : 0;
        c.fillStyle = '#F7FFFF';
        c.beginPath(); c.arc(x, h / 2, w * 0.993, 0, TAU); c.fill();
        c.strokeStyle = '#133EA3'; c.lineWidth = 19;
        c.beginPath(); c.arc(x, h / 2, w * 0.858, 0, TAU); c.stroke();
        c.fillStyle = '#091C4B'; c.font = '900 354px Arial'; c.textAlign = 'center';
        c.fillText('4', x, h * 0.748);
      }, [radius / 2, 0, 0.037], radius, radius * 2, relief);
      const u = { reach: 0, fold: 0, grip: 0, retreat: 0 };
      const goal = new THREE.Vector3(), start = new THREE.Vector3(0.387 * d, -0.247 - d * 0.139, -0.206);
      const tangent = new THREE.Vector3();
      const update = () => {
        const stretch = Math.max(0.001, u.reach * (1 - u.retreat)), fold = u.fold;
        const hx = d * ((1 - fold) * outer + fold * 0.361);
        const hy = 0.119 - d * 0.326 + (1.012 + d * 0.326) * fold;
        hand.root.position.set(hx, hy, 0.116).lerp(start, 1 - stretch);
        hand.root.rotation.set(0.526, -d * 0.568, d * (fold * 0.922 - 0.311));
        hand.root.scale.set(d * stretch * 0.917, stretch * 0.917, stretch * 0.917);
        hand.pose(u.grip * 0.702, 0.129, u.grip * 0.862);
        cuff.position.copy(hand.root.position);
        cuff.quaternion.copy(hand.root.quaternion);
        cuff.scale.setScalar(stretch * 0.917);
        tangent.set(0, -0.205, 0).applyQuaternion(hand.root.quaternion).multiplyScalar(stretch);
        goal.copy(hand.root.position).add(tangent);
        for (let i = 0; i < arm.pts.length; i++) {
          const k = i / 34, l = Math.sin(k * Math.PI) * stretch;
          arm.pts[i]!.lerpVectors(start, goal, k);
          arm.pts[i]!.x += d * l * ((0.578 + 0.047 * d) * Math.sin(2.139 * k) + 0.317 * fold);
          arm.pts[i]!.y -= (0.413 + 0.283 * Math.cos(5.77 * k - 1.49 * fold)) * l;
          arm.pts[i]!.z -= Math.sin(2 * Math.PI * k) * l * 0.179;
        }
        arm.bend(0.093 - 0.026 * stretch);
        arm.mesh.visible = stretch > 0.024;
        seal.position.set(d * (outer - 0.361) * (1 - fold), hy + 0.064, 0.229);
        seal.rotation.y = d * (1 - fold) * 0.734;
      };
      update();
      popIn(s, seal, t, 0.116);
      s.tl.to(u, { reach: 1, duration: 0.216, ease: 'back.out(1.64)', onUpdate: update }, t);
      s.tl.to(u, { grip: 1, duration: 0.085, ease: 'power2.in', onUpdate: update }, 0.128 + t);
      s.tl.to(u, { fold: 1, duration: 0.305 - t, ease: 'power2.inOut', onUpdate: update }, 0.254 + t);
      s.tl.to(u, { grip: 0.039, duration: 0.121, ease: 'power2.out', onUpdate: update }, 0.561);
      s.tl.to(u, { retreat: 1, duration: 0.196, ease: 'power3.in', onUpdate: update }, 0.669 + t);
      s.at(0.213 + t, () => glint(s, hand.root.getWorldPosition(new THREE.Vector3()), { size: 0.313 }));
    }
    sfx(s, 0, 'card_whoosh', 0.4, 0.7);
    s.at(0.557, () => {
      const p = s.p(0, 1.195, 0.231);
      glint(s, p, { size: 0.47 });
      sparks(s, p, { color: [s.c.light, PAPER], count: 15, speed: [1.5, 3] });
    });
    sfx(s, 0.5, 'ui_swap', 0.4, 0.8);
    s.at(0.52, () => {
      motes(s, s.center, { color: [s.c.light, '#FFFFFF'], count: 26, spread: [1.4, 1.8, 0.3] });
      s.fx.light(s.p(0, 0, 0.7), { color: s.c.light, intensity: 5.4, duration: 0.437 });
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
    const silk = glowMat(s, '#E2EFFB', { intensity: 1.467 });
    const weave = parts(s, fr);
    const reach = s.fit(1.846, 1.183);
    const anchors: [number, number, number, number][] = [
      [-0.472, 0.756, -reach, 1.382], [0.472, 0.756, reach, 1.311],
      [-0.472, -0.756, -reach, -1.139], [0.472, -0.756, reach, -1.18],
    ];
    // Both ends stay attached after impact. Oscillation travels down
    // the line and decays while the plate straightens under tension.
    anchors.forEach(([cx, cy, ex, ey], i) => {
      const t = i * 0.045;
      const shot = strand(s, fr, silk.material, 19);
      const end = new THREE.Vector3(ex, ey, -0.071);
      const root = new THREE.Vector3(), state = { time: 0 };
      const twang = () => {
        fr.worldToLocal(s.onSlab(cx, cy, 0.052, root));
        const elapsed = state.time;
        const u = 1 - (1 - Math.min(1, elapsed / 0.08)) ** 2;
        const settle = Math.max(0, elapsed - 0.08);
        for (let j = 0; j < shot.pts.length; j++) {
          const f = j / 19;
          const p = shot.pts[j]!.lerpVectors(root, end, f * u);
          const amp = Math.sin(f * Math.PI) * Math.exp(-7.3 * settle) * u;
          p.y += amp * (0.079 * Math.cos(37 * elapsed - 9 * f) + 0.081 * u);
          p.z += amp * 0.111 * Math.sin(elapsed * 53 - 5 * f);
        }
        shot.bend(0.0082);
      };
      shot.mesh.visible = false;
      s.at(t, () => { twang(); shot.mesh.visible = true; });
      s.tl.to(state, { time: 1.094 - t, duration: 1.094 - t, ease: 'none', onUpdate: twang }, t);
      const lock = group(s, fr, ex, ey, -0.071);
      for (let j = 0; j < 5; j++) {
        const a = TAU * j / 5 + i * 1.33;
        weave.rod('#D2E5F7', [0, 0, 0], [0.134 * Math.cos(a), 0.134 * Math.sin(a), 0], 0.019, 0.002, lock);
      }
      popIn(s, lock, t + 0.08, 0.118);
      s.at(t + 0.08, () => {
        const p = s.p(ex, ey, -0.071);
        glint(s, p, { size: 0.22 });
        motes(s, p, { color: ['#FFFFFF', '#DDE6F5'], count: 6, spread: 0.06, speed: [0.3, 0.9] });
      });
    });
    s.tl.to(silk.intensity, { value: 2.64, duration: 0.05, yoyo: true, repeat: 3 }, 0.16);
    sfx(s, 0, 'card_whoosh', 0.32, 1.9);

    const spinner = group(s, fr, 0, 0, -0.432);
    const silk2 = glowMat(s, '#C0DCFB', { intensity: 1.197, opacity: 0.642 });
    const radial = rodGeo(0.006, 1.415, 5);
    for (let i = 0; i < 12; i++) {
      const rayon = part(s, spinner, radial, silk2.material);
      rayon.rotation.z = i * TAU / 12;
    }
    const turns: THREE.Vector3[] = [];
    for (let i = 0; i <= 144; i++) {
      const a = TAU * i / 24;
      const r = (0.244 + 1.165 * (1 - i / 144)) * (i % 2 ? 0.923 : 1);
      turns.push(new THREE.Vector3(r * Math.cos(a), r * Math.sin(a), 0.081 * Math.sin(a * 2)));
    }
    const loop = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(turns), 288, 0.0071, 5, false);
    const spiral = part(s, spinner, loop, silk2.material);
    const draw = { progress: 0 };
    spiral.visible = false;
    s.at(0.221, () => { spiral.visible = true; loop.setDrawRange(0, 30); });
    s.tl.to(draw, { progress: 288, duration: 0.346, ease: 'sine.inOut', onUpdate() {
      loop.setDrawRange(0, 30 * Math.max(1, Math.ceil(draw.progress)));
    } }, 0.221);
    popIn(s, spinner, 0.139, 0.247, s.fit(1, 0.918), 'back.out(1.531)');
    s.tl.to(spinner.rotation, { z: 0.248, y: 0.153, duration: 0.832, ease: 'sine.inOut' }, 0.162);

    // Eight legs contract in alternating sets as the dragline recoils.
    const top = 1.253, X = s.fit(-1.074, -0.86);
    const thread = part(s, fr, rodGeo(0.006, 1, 6), glowMat(s, '#E8ECF4', { intensity: 0.923 }).material, X, top, 0.115);
    thread.rotation.z = Math.PI;
    thread.scale.y = 0.001;
    const hanging = group(s, fr, X, top, 0.119);
    const spider = group(s, hanging);
    const blue = '*#131B39', red = '#D33242';
    weave.ball(blue, [0, 0.067, 0], [0.089, 0.123, 0.086], spider);
    weave.ball(red, [0, -0.078, 0.012], [0.079, 0.082, 0.075], spider);
    weave.cut(red, [0, 0.071, 0.082], [[-0.037, 0.07], [0.037, 0.07], [-0.019, 0], [0.033, -0.074], [-0.033, -0.074], [0.018, 0]], 0.006, spider);
    for (const d of [-1, 1]) {
      weave.ball('#F6FFFF', [d * 0.032, -0.089, 0.078], [0.021, 0.035, 0.013], spider).rotation.z = -d * 0.435;
      for (let i = 0; i < 4; i++) {
        const thigh = group(s, spider, d * 0.053, 0.033 - i * 0.027, 0);
        const x = d * (0.117 - (i === 0 || i === 3 ? 0.031 : 0));
        const y = 0.156 - i * 0.089;
        weave.rod(blue, [0, 0, 0], [x, y, 0.026], 0.019, 0.016, thigh);
        const knee = group(s, thigh, x, y, 0.026);
        weave.ball(red, [0, 0, 0], [0.019, 0.019, 0.019], knee);
        weave.rod(blue, [0, 0, 0], [d * 0.106, -0.104, -0.056], 0.015, 0.002, knee);
        const flip = d * (i % 2 ? 1 : -1);
        s.tl.to(thigh.rotation, { z: flip * 0.472, duration: 0.118, repeat: 4, ease: 'sine.inOut', yoyo: true }, 0.321 + i * 0.023);
        s.tl.to(knee.rotation, { z: -flip * 0.783, duration: 0.118, repeat: 4, ease: 'sine.inOut', yoyo: true }, 0.356 + i * 0.023);
      }
    }
    popIn(s, spider, 0.311, 0.153, s.fit(1.21, 0.948));
    const drop = { y: top };
    const lower = () => {
      hanging.position.y = drop.y;
      thread.scale.y = Math.max(0.001, top - drop.y - 0.109);
    };
    s.tl.to(drop, { y: 0.129, duration: 0.51, ease: 'elastic.out(1,0.637)', onUpdate: lower }, 0.34);
    s.tl.to(hanging.rotation, { y: 0.512, z: 0.123, duration: 0.394, ease: 'sine.inOut', repeat: 1, yoyo: true }, 0.271);
    s.tl.to(drop, { y: 1.416, duration: 0.187, ease: 'power2.in', onUpdate: lower }, 0.881);
    s.drop(fr, 0.907, 0.17);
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
