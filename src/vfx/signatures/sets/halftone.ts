import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
  emblem,
  embers,
  flakes,
  fly,
  glint,
  glowMat,
  motes,
  orbit,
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
  starShape,
  streaks,
  text,
  word,
} from '../kit';
import { parts, strand } from './miniature';
import { hand } from './hand';

/**
 * Signatures — set "halftone" (see ../kit.ts for the contract).
 *
 * The halftone archetype fires `sig` at 0.40 s: its lettering card sits top-right of the slab until ~0.31 s after
 * that and the printed starburst spins shut behind the slab by ~0.38 s, so these flourishes live left / below /
 * around the slab first and only reach the top-right once the lettering has zipped off.
 */

/* ── shared helpers ─────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
const INK = '#141216';
const PAPER = '#F2EDE4';
const UP = new THREE.Vector3(0, 1, 0);
const _v = new THREE.Vector3();
const _x = new THREE.Vector3();
const _f = new THREE.Vector3();
const _m = new THREE.Matrix4();

type V3 = THREE.Vector3;
type Cell = readonly [number, number, number, number];

/** Camera right flattened on the floor (_x) and the floor direction toward the camera (_f = right × up). */
function floorAxes(s: Sig): void {
  _x.copy(s.right).setY(0);
  if (_x.lengthSq() < 1e-6) _x.set(1, 0, 0);
  _x.normalize();
  _f.crossVectors(_x, UP);
}

/** A point on the pedestal disc (radius 0.92): x along the camera's right, z toward the camera, lifted by h. */
function floorAt(s: Sig, x: number, z: number, h = 0): V3 {
  floorAxes(s);
  return s.disc.clone().addScaledVector(_x, x).addScaledVector(_f, z).setY(s.disc.y + h);
}

/** Orient `obj` upright on the floor, facing the camera (local x = right, y = world up, z = toward the camera). */
function standUp(s: Sig, obj: THREE.Object3D): void {
  floorAxes(s);
  _m.makeBasis(_x, UP, _f);
  obj.quaternion.setFromRotationMatrix(_m);
}

/** An empty carrier group at `at`, laid in the slab's screen plane (camera orientation at fire time). */
function plane(s: Sig, at: V3): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(at);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** A child group (spins / tilts inside a carrier). Removed with its parent. */
function child(parent: THREE.Object3D): THREE.Group {
  const g = new THREE.Group();
  parent.add(g);
  return g;
}

/** Stretch a unit-height, Y-aligned mesh from a to b with radius scale r (no allocations: safe per frame). */
function span(obj: THREE.Object3D, a: V3, b: V3, r: number): void {
  _v.subVectors(b, a);
  const len = Math.max(1e-4, _v.length());
  obj.position.copy(a).addScaledVector(_v, 0.5);
  obj.quaternion.setFromUnitVectors(UP, _v.multiplyScalar(1 / len));
  obj.scale.set(r, len, r);
}

/** Flat textured quad (kit sprite material) on a shared texture; `cell` = atlas window [u0, v0, u1, v1]. */
function quad(
  s: Sig,
  tex: THREE.Texture,
  w: number,
  h: number,
  parent: THREE.Object3D,
  o: { cell?: Cell; at?: readonly [number, number, number]; color?: THREE.ColorRepresentation; order?: number } = {},
): { mesh: THREE.Mesh; mat: THREE.MeshBasicNodeMaterial } {
  const geo = new THREE.PlaneGeometry(w, h);
  if (o.cell) {
    const [u0, v0, u1, v1] = o.cell;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * (u1 - u0), v0 + uv.getY(i) * (v1 - v0));
    uv.needsUpdate = true;
  }
  const mat = spriteMat(s, tex, { blend: 'alpha', color: o.color });
  const mesh = prop(s, geo, mat, o.at, parent);
  mesh.renderOrder = o.order ?? 31;
  return { mesh, mat };
}

/** Tween a world position to `to` on the signature timeline. */
function moveTo(s: Sig, obj: THREE.Object3D, to: V3, t: number, dur: number, ease = 'power2.inOut'): void {
  s.tl.to(obj.position, { x: to.x, y: to.y, z: to.z, duration: dur, ease }, t);
}

/** Cartoon "boing" on a uniform scale `base`. */
function boing(s: Sig, obj: THREE.Object3D, t: number, base = 1, k = 1.22, dur = 0.22): void {
  s.tl.to(obj.scale, { x: base * k, y: base * k, z: base * k, duration: dur * 0.3, ease: 'power2.out' }, t);
  s.tl.to(obj.scale, { x: base, y: base, z: base, duration: dur * 0.7, ease: 'elastic.out(1.2, 0.4)' }, t + dur * 0.3);
}

/* ── canvas drawings (flat printed inks, ink keylines) ──────────────────── */

function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** A limb / stroke with an ink keyline under it. */
function limb(c: CanvasRenderingContext2D, pts: readonly (readonly [number, number])[], width: number, color: string): void {
  const trace = (): void => {
    c.beginPath();
    c.moveTo(pts[0]![0], pts[0]![1]);
    for (let i = 1; i < pts.length; i++) c.lineTo(pts[i]![0], pts[i]![1]);
  };
  c.lineCap = 'round';
  c.lineJoin = 'round';
  trace();
  c.lineWidth = width + 7;
  c.strokeStyle = INK;
  c.stroke();
  trace();
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}

function dot(c: CanvasRenderingContext2D, x: number, y: number, r: number, fill: string): void {
  c.beginPath();
  c.arc(x, y, r, 0, TAU);
  c.fillStyle = fill;
  c.fill();
}

/** 洞爺湖 — the inscription on Gintoki's bokuto (drawn white, tinted hot → burnt by the material). */
const drawToya: Draw = (c, w, h) => {
  ['洞', '爺', '湖'].forEach((ch, i) => text(c, ch, { x: w / 2, y: (h * (i + 0.5)) / 3, size: w * 0.82, font: 'cjk', weight: 700, fill: '#FFFFFF' }));
};

/** Strawberry-milk carton label. */
const drawMilk: Draw = (c, w, h) => {
  rrect(c, 5, 5, w - 10, h - 10, 12);
  c.fillStyle = '#FFF4F7';
  c.fill();
  c.lineWidth = 5;
  c.strokeStyle = '#D9567E';
  c.stroke();
  text(c, 'いちご', { x: w / 2, y: h * 0.2, size: w * 0.2, font: 'cjk', weight: 700, fill: '#D9567E' });
  c.beginPath();
  c.moveTo(w * 0.5, h * 0.86);
  c.bezierCurveTo(w * 0.2, h * 0.66, w * 0.26, h * 0.4, w * 0.5, h * 0.44);
  c.bezierCurveTo(w * 0.74, h * 0.4, w * 0.8, h * 0.66, w * 0.5, h * 0.86);
  c.fillStyle = '#E8334F';
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = INK;
  c.stroke();
  poly(c, starPts(w * 0.5, h * 0.43, w * 0.13, w * 0.05, 5), { fill: '#3E9B3A' });
  for (const [x, y] of [[0.42, 0.56], [0.58, 0.56], [0.5, 0.64], [0.4, 0.69], [0.6, 0.69], [0.5, 0.76]] as const) dot(c, w * x, h * y, w * 0.018, '#FFE58A');
};

const SUITS = [
  ['♠', INK],
  ['♥', '#E8336E'],
  ['♦', '#E8336E'],
  ['♣', INK],
] as const;

/** Hisoka's four cards in one atlas (four 2:3 cells side by side). */
const drawCards: Draw = (c, w, h) => {
  const cw = w / 4;
  SUITS.forEach(([g, col], i) => {
    const x = i * cw;
    rrect(c, x + 5, 5, cw - 10, h - 10, 12);
    c.fillStyle = '#FBF6EE';
    c.fill();
    c.lineWidth = 5;
    c.strokeStyle = '#E84A9A';
    c.stroke();
    text(c, g, { x: x + cw / 2, y: h / 2 + 4, size: cw * 0.6, font: 'serif', fill: col });
    text(c, g, { x: x + 24, y: 32, size: 26, font: 'serif', fill: col });
    text(c, g, { x: x + cw - 24, y: h - 32, size: 26, font: 'serif', fill: col });
  });
};

/** A startled little Mob Psycho spirit. */
const drawSpirit: Draw = (c, w, h) => {
  c.beginPath();
  c.moveTo(w * 0.18, h * 0.6);
  c.bezierCurveTo(w * 0.14, h * 0.1, w * 0.86, h * 0.1, w * 0.82, h * 0.6);
  c.quadraticCurveTo(w * 0.88, h * 0.88, w * 0.7, h * 0.8);
  c.quadraticCurveTo(w * 0.6, h * 0.95, w * 0.5, h * 0.82);
  c.quadraticCurveTo(w * 0.4, h * 0.95, w * 0.3, h * 0.8);
  c.quadraticCurveTo(w * 0.12, h * 0.88, w * 0.18, h * 0.6);
  c.closePath();
  c.fillStyle = '#C6F2D6';
  c.fill();
  c.lineWidth = w * 0.03;
  c.strokeStyle = '#1D3A2B';
  c.stroke();
  for (const ex of [0.4, 0.6]) {
    c.beginPath();
    c.ellipse(w * ex, h * 0.42, w * 0.05, h * 0.075, 0, 0, TAU);
    c.fillStyle = INK;
    c.fill();
    dot(c, w * (ex + 0.015), h * 0.4, w * 0.016, '#FFFFFF');
  }
  c.beginPath();
  c.ellipse(w * 0.5, h * 0.6, w * 0.045, h * 0.055, 0, 0, TAU);
  c.fillStyle = '#3A1B22';
  c.fill();
  // panic sweat drop
  c.beginPath();
  c.moveTo(w * 0.83, h * 0.2);
  c.quadraticCurveTo(w * 0.9, h * 0.32, w * 0.83, h * 0.34);
  c.quadraticCurveTo(w * 0.76, h * 0.32, w * 0.83, h * 0.2);
  c.fillStyle = '#9FD8FF';
  c.fill();
};

/** Usopp's bullseye. */
const drawTarget: Draw = (c, w, h) => {
  const R = w * 0.46;
  ['#F4EFE6', '#D7263D', '#F4EFE6', '#D7263D', '#F4EFE6', '#D7263D'].forEach((col, i) => dot(c, w / 2, h / 2, R * (1 - i / 6), col));
  c.lineWidth = w * 0.025;
  c.strokeStyle = INK;
  c.beginPath();
  c.arc(w / 2, h / 2, R, 0, TAU);
  c.stroke();
};

/** The crater — and Yamcha, curled in it, in THE pose. */
const drawCrater: Draw = (c, w, h) => {
  c.save();
  c.translate(w / 2, h / 2);
  c.scale(1, (h / w) * 0.98);
  radial(c, 0, 0, w * 0.47, [
    [0, 'rgba(34,26,20,0.96)'],
    [0.66, 'rgba(62,46,34,0.92)'],
    [0.84, 'rgba(150,122,92,0.88)'],
    [1, 'rgba(150,122,92,0)'],
  ]);
  c.restore();
  const X = (k: number): number => w * k;
  const Y = (k: number): number => h * k;
  const gi = '#E8641A';
  const skin = '#E7B07E';
  limb(c, [[X(0.6), Y(0.47)], [X(0.7), Y(0.34)], [X(0.8), Y(0.31)]], w * 0.035, skin); // arm flung over the head
  limb(c, [[X(0.42), Y(0.55)], [X(0.3), Y(0.43)], [X(0.23), Y(0.56)]], w * 0.06, gi);
  limb(c, [[X(0.42), Y(0.57)], [X(0.32), Y(0.62)], [X(0.21), Y(0.66)]], w * 0.06, gi);
  dot(c, X(0.22), Y(0.56), w * 0.03, '#1F3E7A');
  dot(c, X(0.2), Y(0.66), w * 0.03, '#1F3E7A');
  limb(c, [[X(0.42), Y(0.56)], [X(0.6), Y(0.5)]], w * 0.1, gi); // torso
  dot(c, X(0.69), Y(0.45), w * 0.062, INK);
  dot(c, X(0.68), Y(0.45), w * 0.05, '#20180F'); // hair
  limb(c, [[X(0.6), Y(0.51)], [X(0.57), Y(0.63)], [X(0.67), Y(0.68)]], w * 0.035, skin); // limp arm
  dot(c, X(0.635), Y(0.665), w * 0.02, '#1F5FBF'); // wristband
};

/** A Crash crate face: light border, dark planks, nails. */
const drawCrate: Draw = (c, w, h) => {
  c.fillStyle = '#B5692A';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#7A4119';
  c.lineWidth = w * 0.025;
  for (let i = 1; i < 4; i++) {
    const y = h * (0.13 + i * 0.185);
    c.beginPath();
    c.moveTo(w * 0.14, y);
    c.lineTo(w * 0.86, y);
    c.stroke();
  }
  c.lineWidth = w * 0.13;
  c.strokeStyle = '#E2A15A';
  c.strokeRect(w * 0.065, h * 0.065, w * 0.87, h * 0.87);
  c.lineWidth = w * 0.025;
  c.strokeStyle = '#3A1E0C';
  c.strokeRect(w * 0.012, h * 0.012, w * 0.976, h * 0.976);
  c.strokeRect(w * 0.13, h * 0.13, w * 0.74, h * 0.74);
  for (const [x, y] of [[0.065, 0.065], [0.935, 0.065], [0.065, 0.935], [0.935, 0.935]] as const) dot(c, w * x, h * y, w * 0.022, '#3A1E0C');
};

/** "?" block face. */
const drawQ: Draw = (c, w, h) => {
  c.fillStyle = '#F7B32B';
  c.fillRect(0, 0, w, h);
  c.lineWidth = w * 0.06;
  c.strokeStyle = '#B86A0A';
  c.strokeRect(w * 0.03, h * 0.03, w * 0.94, h * 0.94);
  for (const [x, y] of [[0.14, 0.14], [0.86, 0.14], [0.14, 0.86], [0.86, 0.86]] as const) dot(c, w * x, h * y, w * 0.035, '#7A3E06');
  text(c, '?', { x: w / 2 + w * 0.045, y: h / 2 + h * 0.05, size: h * 0.72, font: 'display', weight: 700, fill: '#7A3E06' });
  text(c, '?', { x: w / 2, y: h / 2, size: h * 0.72, font: 'display', weight: 700, fill: '#FFF7E8' });
};

/** Two bones in one atlas: Papyrus white, and the blue one (don't move!). */
const drawBones: Draw = (c, w, h) => {
  const cw = w / 2;
  ['#F6F2EA', '#3FA9F5'].forEach((col, i) => {
    const cx = i * cw + cw / 2;
    const sw = cw * 0.3;
    const kr = cw * 0.2;
    const top = kr * 1.15;
    const bot = h - kr * 1.15;
    c.beginPath();
    c.rect(cx - sw / 2, top, sw, bot - top);
    for (const [x, y] of [[cx - kr * 0.8, top], [cx + kr * 0.8, top], [cx - kr * 0.8, bot], [cx + kr * 0.8, bot]] as const) {
      c.moveTo(x + kr, y);
      c.arc(x, y, kr, 0, TAU);
    }
    c.lineWidth = 8;
    c.strokeStyle = INK;
    c.stroke();
    c.fillStyle = col;
    c.fill();
  });
};

/** The Goose: long S-neck (entering from the bottom-left corner, fading out there), head, beak wide open mid-HONK. */
const drawGoose: Draw = (c, w, h) => {
  const neck = (): void => {
    c.beginPath();
    c.moveTo(-w * 0.25, h + w * 0.12);
    c.bezierCurveTo(w * 0.25, h - w * 0.05, w * 0.6, h - w * 0.4, w * 0.55, h - w * 0.9);
    c.bezierCurveTo(w * 0.5, w * 1.05, w * 0.14, w * 0.8, w * 0.42, w * 0.39);
  };
  const head = (): void => {
    c.beginPath();
    c.ellipse(w * 0.47, w * 0.3, w * 0.17, w * 0.1125, -0.08, 0, TAU);
  };
  c.lineCap = 'round';
  neck();
  c.lineWidth = w * 0.2;
  c.strokeStyle = INK;
  c.stroke();
  head();
  c.lineWidth = w * 0.035;
  c.stroke();
  neck();
  c.lineWidth = w * 0.16;
  c.strokeStyle = '#F7F5F0';
  c.stroke();
  head();
  c.fillStyle = '#F7F5F0';
  c.fill();
  poly(c, [[w * 0.6, w * 0.2475], [w * 0.95, w * 0.18], [w * 0.62, w * 0.3225]], { fill: '#FF8F00', stroke: INK, lineWidth: 5 });
  poly(c, [[w * 0.61, w * 0.345], [w * 0.9, w * 0.435], [w * 0.59, w * 0.39]], { fill: '#E07800', stroke: INK, lineWidth: 5 });
  dot(c, w * 0.5, w * 0.2625, w * 0.028, INK);
  // the base trails off toward the bottom-left corner (no cut end)
  const fade = c.createLinearGradient(w * 0.42, h - w * 0.62, w * 0.02, h - w * 0.02);
  fade.addColorStop(0, 'rgba(0,0,0,0)');
  fade.addColorStop(1, 'rgba(0,0,0,1)');
  c.globalCompositeOperation = 'destination-out';
  c.fillStyle = fade;
  c.fillRect(0, h - w * 0.75, w, w * 0.75);
  c.globalCompositeOperation = 'source-over';
};

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // All Might — "United States of SMASH": the punch's updraft rips a column through the clouds, the golden V of his
  // hair springs up behind the slab, then the inevitable cough of blood ("COF!").
  'all-might': (s) => {
    const gold = s.c.secondary;
    // The foreshortened glove breaks out of the panel on the upstroke.
    const gauntlet = plane(s, s.p(s.fit(1.161, 0.959), -0.084, 0.066));
    const arm = child(gauntlet);
    const fist = hand(s, arm, '#D38419');
    const ink = parts(s, arm);
    ink.rod('#1C429A', [0, -0.426, 0], [0, -0.21, 0], 0.137, 0.083);
    ink.rod('#BE2C32', [0, -0.395, 0], [0, -0.335, 0], 0.134, 0.127);
    ink.rod('#F0EAD1', [0, -0.334, 0], [0, -0.295, 0], 0.127, 0.123);
    ink.rod('*#EAA82B', [0, -0.299, 0], [0, -0.105, 0], 0.146, 0.103);
    for (let j = 0; j < 3; j++) {
      const y = -0.288 + j * 0.052;
      ink.rod('#FAD658', [0, y, 0], [0, y + 0.024, 0], 0.152 - j * 0.011, 0.147 - j * 0.011);
    }
    const curl = { f: 0.33 };
    fist.pose(curl.f, 0.04, 0.58);
    s.tl.to(curl, { f: 0.974, duration: 0.179, ease: 'power2.in', onUpdate: () => fist.pose(curl.f, 0.009, 0.85) }, 0.03);
    arm.rotation.set(0.13, -1.244, 0.204);
    arm.position.y = -0.39;
    popIn(s, arm, 0, 0.189, 1.04, 'power2.out');
    const peak = s.fit(2.288, 1.834);
    s.tl.to(arm.scale, { x: peak, y: peak, z: peak, duration: 0.169, ease: 'power3.in' }, 0.191);
    s.tl.to(arm.rotation, { x: 1.316, y: -0.504, z: -0.141, duration: 0.187, ease: 'power2.in' }, 0.173);
    s.tl.to(arm.position, { x: -0.058, y: 0.467, duration: 0.186, ease: 'power2.in' }, 0.174);
    s.tl.to(arm.position, { y: 0.562, duration: 0.154, ease: 'power2.out' }, 0.36);
    s.tl.to(arm.rotation, { x: 0.34, y: -0.86, duration: 0.236 }, 0.507);
    s.tl.to(arm.position, { x: 0.238, y: -0.34, duration: 0.265, ease: 'power2.in' }, 0.516);
    s.at(0.36, () => {
      const at = arm.localToWorld(new THREE.Vector3(0, 0.119, -0.042));
      s.fx.shockwave(at, { color: '#FFD951', radius: 0.861, duration: 0.299, thickness: 0.053, facing: 'camera' });
      streaks(s, at, s.up, { count: 15, spread: [0.26, 0.031, 0.169], speed: [2, 6], life: [0.11, 0.23], color: ['#F6E787', PAPER] });
    });
    s.drop(gauntlet, 0.565, 0.189);
    s.fx.pillar(floorAt(s, 0, -0.9), { color: '#D6E2FF', radius: 0.36, height: 4.2, duration: 0.8, intensity: 1.6, swirl: 2.6 });
    streaks(s, s.p(0, -0.1, -0.3), s.up, { count: 22, spread: [0.85, 0.7, 0.2], speed: [10, 16], life: [0.1, 0.2], color: [PAPER, '#CFE0FF'] });
    burst(s, {
      count: 14,
      at: s.p(0, 1.55, -0.35),
      ring: { radius: [0.25, 0.45], axis: 'y' },
      velocity: { radial: [2.2, 3.6], speed: [0, 0.3] },
      life: [0.6, 0.95],
      size: [0.3, 0.5],
      endScale: 2,
      color: ['#D9DCE3', '#B8BEC9'],
      drag: 2.2,
      shape: 'smoke',
      blend: 'alpha',
      spin: [-1, 1],
      intensity: [0.22, 0.36],
    });
    s.fx.shake(0.2);
    s.fx.fov(-2.2);
    s.fx.shock(s.p(0, 0, 0.1), { strength: 0.022, duration: 0.45, radius: 0.7 });
    s.at(0.36, () => s.fx.sfx('mythic_punch', { volume: 0.42, rate: 0.85 }));
    s.fx.light(s.p(0, 1.1, 0.4), { color: gold, intensity: 10, duration: 0.7 });

    // the V: two golden blades of hair spring up from behind the top edge
    const hair = plane(s, s.p(0, 0.7, -0.14));
    hair.scale.set(1, 0.001, 1);
    const goldMat = solidMat(s, gold, { metal: 0.85, rough: 0.28, emissive: gold, emissiveIntensity: 0.5 });
    const geo = shapeGeo([[-0.075, 0], [0.075, 0], [0.05, 0.26], [0.014, 0.6], [-0.012, 0.62], [-0.04, 0.3]], 0.05, 0.01);
    for (const side of [-1, 1]) {
      const pv = child(hair);
      pv.position.x = side * 0.11;
      const m = prop(s, geo, goldMat, [0, 0.31, 0], pv);
      m.scale.x = -side;
      s.tl.fromTo(pv.rotation, { z: side * -0.05 }, { z: side * -0.44, duration: 0.5, ease: 'elastic.out(1.3, 0.3)', immediateRender: false }, 0.08);
    }
    s.tl.to(hair.scale, { y: 1, duration: 0.32, ease: 'back.out(2.6)' }, 0.06);
    s.at(0.36, () => {
      glint(s, s.p(-0.37, 1.26, -0.05), { color: '#FFF3C4' });
      glint(s, s.p(0.37, 1.26, -0.05), { color: '#FFF3C4' });
    });
    s.drop(hair, 0.95, 0.22);

    // ...and the cough
    word(s, 'COF!', { t: 0.6, at: s.p(s.fit(-1.04, -0.889), 0.55, 0.15), w: s.fit(0.7, 0.59), fill: PAPER, stroke: '#7E0F16', skew: -0.15, hold: 0.28 });
    s.at(0.6, () => {
      const dir = s.right.clone().negate().addScaledVector(s.up, 0.7).normalize();
      burst(s, {
        count: 16,
        at: s.p(-0.44, 0.38, 0.22),
        spread: 0.03,
        velocity: { dir, cone: 0.35, speed: [1.2, 2.4] },
        life: [0.35, 0.6],
        size: [0.05, 0.08],
        endScale: 0.6,
        color: ['#B3121B', '#D8222A'],
        gravity: 6,
        drag: 1,
        shape: 'dot',
        blend: 'alpha',
        intensity: 1,
      });
    });
  },

  // Buggy — Bara Bara no Mi: his white-gloved hands come off at the wrist, each clutching a knife, whirl one lap
  // around the slab and zip back off-frame.
  buggy: (s) => {
    const glove = solidMat(s, '#F4F1EA', { metal: 0.05, rough: 0.7, emissive: '#F4F1EA', emissiveIntensity: 0.3 });
    const cuffM = solidMat(s, s.c.primary, { metal: 0.1, rough: 0.6, emissive: s.c.primary, emissiveIntensity: 0.3 });
    const steel = solidMat(s, '#D7DCE2', { metal: 0.95, rough: 0.18, emissive: '#A9B2BC', emissiveIntensity: 0.35 });
    const hilt = solidMat(s, '#3A2A22', { metal: 0.2, rough: 0.6 });
    // A cartoon glove in profile (screen plane), gripping a knife that points along +x: puffy palm, three curled
    // fingers along the bottom, a thumb wrapped over the top.
    const parts: THREE.BufferGeometry[] = [new THREE.SphereGeometry(0.13, 16, 12).scale(1.15, 0.9, 0.62)];
    for (let i = 0; i < 3; i++) parts.push(new THREE.SphereGeometry(0.05, 12, 8).scale(1, 1, 1.3).translate(-0.065 + i * 0.075, -0.1, 0.02));
    parts.push(new THREE.SphereGeometry(0.05, 12, 8).scale(1.7, 0.85, 1).rotateZ(-0.35).translate(0.07, 0.085, 0.03));
    const gloveGeo = mergeGeometries(parts, false)!;
    for (const g of parts) g.dispose();
    const cuffGeo = new THREE.CylinderGeometry(0.085, 0.095, 0.08, 14).rotateZ(Math.PI / 2);
    const guardGeo = new THREE.BoxGeometry(0.03, 0.12, 0.05);
    const bladeGeo = new THREE.ConeGeometry(0.06, 0.36, 4).scale(1, 1, 0.3).rotateZ(-Math.PI / 2);
    const C = s.p(0, 0.02, 0.04);
    const R0 = 1.22;
    const R1 = 1.0;
    const SQ = 0.86;
    const SP = 12;
    const DUR = 0.52;
    const hands: THREE.Group[] = [];
    for (let i = 0; i < 2; i++) {
      const a = Math.PI + i * Math.PI;
      const h = plane(s, C.clone().addScaledVector(s.right, Math.cos(a) * R0).addScaledVector(s.up, Math.sin(a) * R0 * SQ));
      // the hand turns in the screen plane so its knife always leads along the orbit
      const turn = child(h);
      prop(s, gloveGeo, glove, undefined, turn);
      prop(s, cuffGeo, cuffM, [-0.17, 0, 0], turn);
      prop(s, guardGeo, hilt, [0.155, 0, 0], turn);
      prop(s, bladeGeo, steel, [0.34, 0, 0], turn);
      s.tl.fromTo(turn.rotation, { z: a + Math.PI / 2 }, { z: a + Math.PI / 2 + DUR * SP, duration: DUR, ease: 'none' }, 0.04);
      popIn(s, h, 0, 0.12);
      hands.push(h);
    }
    s.at(0, () => {
      for (const h of hands) smoke(s, h.position, { count: 4, size: [0.1, 0.18], rise: [0.1, 0.3], color: ['#E9E4DA', '#CFC8BC'] });
    });
    s.at(0.02, () => s.fx.sfx('vfx_slash', { volume: 0.3, rate: 1.7 }));
    orbit(s, hands, { t: 0.04, dur: DUR, radius: [R0, R1], speed: SP, squash: SQ, phase: Math.PI, center: C });
    const stops: ((fade?: number) => void)[] = [];
    s.at(0.05, () => {
      for (const h of hands) stops.push(s.fx.trail(h, { color: s.c.primary, width: 0.05, length: 10, intensity: 1.3 }));
    });
    s.at(0.3, () => sparks(s, s.p(0, -R1 * SQ, 0.1), { count: 6, color: ['#FFFFFF', '#DDE6EE'], speed: [1.5, 3] }));
    hands.forEach((h, i) => {
      const a = Math.PI + i * Math.PI + DUR * SP;
      const end = C.clone().addScaledVector(s.right, Math.cos(a) * R1).addScaledVector(s.up, Math.sin(a) * R1 * SQ);
      moveTo(s, h, C.clone().lerp(end, 2.6), 0.04 + DUR, 0.14, 'power2.in');
      s.drop(h, 0.72, 0.06);
    });
    s.at(0.56, () => {
      for (const stop of stops) stop(0.15);
      s.fx.sfx('card_whoosh', { volume: 0.28, rate: 1.5 });
    });
  },

  // Gintoki — the "Lake Toya" bokuto cartwheels in and plants itself in the pedestal, 洞爺湖 branded hot then cooling
  // on the blade; then a carton of strawberry milk pops up for the sugar fix.
  'gintoki-sakata': (s) => {
    const wood = solidMat(s, '#C9A06A', { metal: 0.05, rough: 0.75, emissive: '#C9A06A', emissiveIntensity: 0.22 });
    const dark = solidMat(s, '#2E2620', { metal: 0.25, rough: 0.55, emissive: '#2E2620', emissiveIntensity: 0.2 });
    const LEAN = -0.2;
    const land = s.p(-0.856, -0.274, 0.07);
    const sw = plane(s, land);
    const spin = child(sw);
    spin.rotation.z = LEAN + (s.ctx.sm.rig.calm ? 0.52 : TAU);
    const oak = parts(s, spin);
    // Slightly curved spine, chamfered edge and a clipped wooden point.
    const edge = shapeGeo([[-0.065, 0.355], [-0.059, -0.33], [-0.044, -0.594],
      [-0.011, -0.819], [0.074, -0.886], [0.057, -0.55], [0.062, 0.355]], 0.062, 0.012);
    prop(s, edge, wood, [0, -0.2655, 0], spin);
    oak.rod('#E8BB84', [-0.056, 0.343, 0.039], [-0.05, -0.37, 0.039], 0.009, 0.006);
    oak.rod('#E8BB84', [-0.05, -0.37, 0.039], [-0.009, -0.81, 0.039], 0.006, 0.009);
    oak.rod('#815432', [0.045, 0.331, 0.043], [0.041, -0.586, 0.043], 0.007, 0.005);
    oak.rod('#815432', [0.041, -0.586, 0.043], [0.053, -0.833, 0.043], 0.005, 0.003);
    prop(s, new THREE.CylinderGeometry(0.118, 0.118, 0.034, 20), dark, [0, 0.36, 0], spin);
    oak.rod('#AE7546', [0, 0.379, 0], [0, 0.751, 0], 0.064, 0.057).scale.z = 0.733;
    oak.rod('#64381D', [0, 0.739, 0], [0, 0.769, 0], 0.062, 0.057).scale.z = 0.733;
    for (let j = 0; j < 5; j++) oak.rod('#7C4F2C', [-0.051, 0.43 + j * 0.062, 0.018], [-0.006, 0.473 + j * 0.062, 0.046], 0.006);
    const kanji = quad(s, canvasTex(s, drawToya, 128, 3), 0.113, 0.339, spin, { at: [0, 0.093, 0.048], color: '#FFB070' });
    kanji.mat.opacity = 0;
    fly(s, sw, { from: s.p(s.fit(-1.86, -1.08), 1.321, 0.1), to: land, t: 0, dur: 0.24, ease: 'power2.in' });
    s.tl.to(spin.rotation, { z: LEAN, duration: 0.24, ease: 'power1.in' }, 0);
    s.tl.to(spin.rotation, { z: LEAN - 0.09, duration: 0.05, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0.24);
    s.at(0.24, () => {
      const tip = spin.localToWorld(new THREE.Vector3(0.074, -0.884, 0));
      burst(s, {
        count: 12,
        at: tip,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: 1.1, speed: [1.2, 2.6] },
        life: [0.4, 0.7],
        size: [0.02, 0.04],
        color: ['#C9A06A', '#8A6640', '#E3C69A'],
        gravity: 7,
        drag: 1,
        shape: 'square',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 1,
      });
      smoke(s, tip, { count: 5, size: [0.12, 0.22], rise: [0.1, 0.35], color: ['#A39887', '#857B6D'] });
      s.fx.shake(0.08);
      s.fx.sfx('clash_hit', { volume: 0.32, rate: 0.72 });
    });
    // the brand: flares hot, cools to burnt wood
    s.tl.to(kanji.mat, { opacity: 1, duration: 0.08 }, 0.26);
    const burnt = new THREE.Color('#5A3218');
    s.tl.to(kanji.mat.color, { r: burnt.r, g: burnt.g, b: burnt.b, duration: 0.45, ease: 'power1.in' }, 0.32);
    s.at(0.28, () => embers(s, s.p(-0.84, -0.221, 0.116), { count: 8, spread: 0.08, color: ['#FFB070', '#FF7A2A'] }));
    s.drop(sw, 1.0, 0.2);

    // strawberry milk
    const at = s.p(0.863, -0.551, 0.156);
    const carton = plane(s, at);
    const pink = solidMat(s, '#F5A3BF', { metal: 0.05, rough: 0.6, emissive: '#F5A3BF', emissiveIntensity: 0.3 });
    const pinkL = solidMat(s, '#FBD5E2', { metal: 0.05, rough: 0.6, emissive: '#FBD5E2', emissiveIntensity: 0.3 });
    prop(s, new THREE.BoxGeometry(0.15, 0.2, 0.15), pink, undefined, carton);
    prop(s, shapeGeo([[-0.075, 0], [0.075, 0], [0, 0.065]], 0.15), pinkL, [0, 0.1325, 0], carton);
    const straw = prop(s, new THREE.CylinderGeometry(0.008, 0.008, 0.16, 6), solidMat(s, '#FFFFFF', { metal: 0, rough: 0.5, emissive: '#FFFFFF', emissiveIntensity: 0.3 }), [0.035, 0.2, 0], carton);
    straw.rotation.z = -0.3;
    const pack = parts(s, carton);
    pack.box('#D4517B', [0, 0.169, 0], [0.014, 0.02, 0.153]);
    for (const y of [-0.092, 0.083]) pack.box('#FFF1F1', [0, y, 0], [0.154, 0.01, 0.153]);
    const neck = child(carton);
    neck.position.set(0.059, 0.276, 0);
    for (let j = 0; j < 3; j++) pack.ring('#F87888', [0, 0.008 * j, 0], 0.008, 0.0019, neck).rotation.x = Math.PI / 2;
    pack.rod('#FFFAEE', [0, 0.006, 0], [0, 0.087, 0], 0.007, 0.007, neck);
    neck.rotation.z = -0.24;
    s.tl.to(neck.rotation, { z: -1.167, duration: 0.198, ease: 'elastic.out(1,0.68)' }, 0.562);
    s.tl.to(carton.rotation, { z: '+=0.19', y: '-=0.317', duration: 0.32, ease: 'back.out(1.7)' }, 0.438);
    for (let i = 0; i < 3; i++) {
      const drop = pack.ball('#FFDBE6', [0.128, 0.311, 0], [0.012, 0.017, 0.012]);
      drop.visible = false;
      const t = 0.634 + i * 0.044;
      s.tl.set(drop, { visible: true }, t);
      s.tl.to(drop.position, { x: s.fit(0.314, 0.177) - i * 0.016, z: 0.031, duration: 0.269 }, t);
      s.tl.to(drop.position, { y: 0.399 + i * 0.028, duration: 0.091, ease: 'power1.out' }, t);
      s.tl.to(drop.position, { y: 0.116, duration: 0.178, ease: 'power1.in' }, t + 0.091);
      s.tl.to(drop.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.093 }, t + 0.176);
    }
    quad(s, canvasTex(s, drawMilk, 128), 0.13, 0.13, carton, { at: [0, -0.01, 0.077] });
    popIn(s, carton, 0.42, 0.219, s.fit(2.215, 1.92));
    s.tl.to(carton.position, { y: at.y + 0.1, duration: 0.1, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.66);
    s.at(0.42, () => {
      s.fx.sfx('ui_click', { volume: 0.4, rate: 1.5 });
      motes(s, at, { count: 10, spread: 0.18, color: ['#FFC2D6', '#FFFFFF'] });
    });
    s.at(0.7, () => glint(s, s.p(0.971, 0.144, 0.201), { color: '#FFE4EE', size: 0.26 }));
    s.drop(carton, 1.0, 0.2);
  },

  // Hisoka — ♠♥♦♣: four cards are flicked in and stick around the slab, Bungee Gum strings them together like taffy,
  // then the gum contracts — snap! — and the stack flicks away.
  hisoka: (s) => {
    const tex = canvasTex(s, drawCards, 512, 0.375);
    const spots = [
      { at: s.p(-0.76, 0.55, 0.07), rot: 0.38, from: s.p(-2.4, 1.0, 0.25) },
      { at: s.p(-0.82, -0.08, 0.07), rot: 0.08, from: s.p(-2.5, 0.1, 0.3) },
      { at: s.p(-0.72, -0.8, 0.09), rot: -0.3, from: s.p(-2.3, -1.2, 0.3) },
      { at: s.p(0.7, -0.86, 0.09), rot: -0.5, from: s.p(2.3, -1.5, 0.3) },
    ];
    s.fx.sfx('card_whoosh', { volume: 0.32, rate: 1.6 });
    const cards = spots.map((sp, i) => {
      const g = plane(s, sp.from);
      const turn = child(g);
      quad(s, tex, 0.2, 0.3, turn, { cell: [i / 4, 0, (i + 1) / 4, 1] });
      const t = i * 0.055;
      fly(s, g, { from: sp.from, to: sp.at, t, dur: 0.15, ease: 'power2.out', onArrive: () => sparks(s, sp.at, { count: 6, color: ['#FF9ACB', '#FFFFFF'], speed: [1.5, 3] }) });
      s.tl.fromTo(turn.rotation, { z: sp.rot + TAU * 2 }, { z: sp.rot, duration: 0.15, ease: 'power2.out', immediateRender: false }, t);
      return g;
    });

    // Bungee Gum: pink taffy strung card to card
    const gum = glowMat(s, '#FF7FC4', { intensity: 1.3, opacity: 0.95, blend: 'alpha' });
    const strandGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
    const strands = [0, 1, 2].map(() => {
      const m = prop(s, strandGeo, gum.material);
      m.visible = false;
      return m;
    });
    const gw = { r: 0.004 };
    s.fx.onUpdate(() => {
      for (let i = 0; i < 3; i++) span(strands[i]!, cards[i]!.position, cards[i + 1]!.position, gw.r);
    });
    s.at(0.33, () => {
      for (const m of strands) m.visible = true;
    });
    s.tl.fromTo(gw, { r: 0.004 }, { r: 0.017, duration: 0.2, ease: 'elastic.out(1.2, 0.3)', immediateRender: false }, 0.33);

    // ...it has the properties of both rubber and gum: contract!
    const knot = spots[2]!.at;
    cards.forEach((g, i) => {
      if (i !== 2) moveTo(s, g, knot.clone().addScaledVector(s.toCam, 0.01 * i), 0.56, 0.16, 'power3.in');
    });
    s.tl.to(gw, { r: 0.008, duration: 0.16, ease: 'power2.in' }, 0.56);
    s.at(0.56, () => s.fx.sfx('synergy_link', { volume: 0.3, rate: 1.5 }));
    s.at(0.72, () => {
      glint(s, knot, { color: '#FFB3D9', size: 0.4 });
      motes(s, knot, { count: 14, spread: 0.15, color: ['#FF7FC4', '#F2D14A'] });
    });
    for (const m of strands) s.drop(m, 0.72, 0.05);
    const off = s.p(-2.4, -0.9, 0.3);
    for (const g of cards) {
      moveTo(s, g, off, 0.76, 0.16, 'power2.in');
      s.drop(g, 0.9, 0.06);
    }
  },

  // Joseph — Hermit Purple: thorny purple vines lash out from under the slab and climb its sides, Hamon crackling
  // gold along the thorns, then whip back.
  'joseph-joestar': (s) => {
    const vineMat = solidMat(s, '#7E3FA6', { metal: 0.1, rough: 0.5, emissive: s.c.secondary, emissiveIntensity: 0.55 });
    const paths: (readonly [number, number, number])[][] = [
      [[-0.22, -0.8, -0.1], [-0.6, -0.72, 0.06], [-0.84, -0.32, 0.1], [-0.68, 0.08, 0.08], [-0.9, 0.44, 0.05], [-0.74, 0.78, 0.02]],
      [[0.22, -0.8, -0.1], [0.6, -0.72, 0.06], [0.86, -0.42, 0.1], [0.7, -0.06, 0.08], [0.9, 0.26, 0.05]],
      [[0, -0.84, 0], [-0.3, -1.04, 0.25], [-0.8, -1.1, 0.3], [-1.2, -0.96, 0.22], [-1.5, -1.1, 0.12]],
    ];
    const SEG = 40;
    const RAD = 6;
    const FULL = SEG * RAD * 6;
    const grow = { u: 0 };
    const vines = paths.map((pts) => {
      const curve = new THREE.CatmullRomCurve3(pts.map(([x, y, z]) => s.p(x, y, z)));
      const geo = new THREE.TubeGeometry(curve, SEG, 0.022, RAD, false);
      const mesh = prop(s, geo, vineMat);
      mesh.visible = false;
      return { curve, geo, mesh };
    });
    const apply = (): void => {
      const n = Math.min(FULL, Math.floor(grow.u * SEG) * RAD * 6);
      for (const v of vines) {
        v.mesh.visible = n > 0;
        v.geo.setDrawRange(0, n);
      }
    };
    s.tl.to(grow, { u: 1, duration: 0.3, ease: 'power2.out', onUpdate: apply }, 0);
    s.tl.to(grow, { u: 0, duration: 0.2, ease: 'power2.in', onUpdate: apply }, 0.62);
    // Hamon running up the thorns (tip positions precomputed along the growth ease)
    for (let k = 1; k <= 6; k++) {
      const t = k * 0.05;
      const u = Math.min(1, 1 - (1 - t / 0.3) ** 2);
      const tips = vines.map((v) => v.curve.getPointAt(u));
      s.at(t, () => {
        for (const p of tips) sparks(s, p, { count: 3, color: ['#FFD54A', '#FFF2B0'], speed: [1, 2.5], size: [0.012, 0.024] });
      });
    }
    s.at(0.32, () => {
      for (const v of vines) shards(s, v.curve.getPointAt(1), { count: 4, color: ['#9B59B6', '#5E2D79'], speed: [0.8, 1.8], size: [0.02, 0.04] });
    });
    s.fx.sfx('vfx_shadow', { volume: 0.3, rate: 1.6 });
    s.fx.light(s.p(0, -0.8, 0.35), { color: '#B07CE0', intensity: 6, duration: 0.7 });
    s.at(0.12, () => s.fx.sfx('vfx_lightning', { volume: 0.18, rate: 1.8 }));
    for (const v of vines) s.drop(v.mesh, 0.84, 0.04);
  },

  // Luffy — Gomu Gomu no Pistol: a rubber arm rockets out of the slab's edge, punches the air (shockwave), snaps back
  // wobbling like elastic; then the straw hat sails in and lands on his "head", while Gear Second steam rises.
  'monkey-d-luffy': (s) => {
    const skin = solidMat(s, '#DC8960', { metal: 0.05, rough: 0.57, emissive: '#DE9362', emissiveIntensity: 0.33 });
    const A = s.onSlab(-0.45, 0.071, -0.084);
    const B = s.p(s.fit(-1.368, -0.946), 0.226, 0.384);
    const arm = s.fx.add(new THREE.Group());
    const rubber = strand(s, arm, skin, 18);
    const fist = plane(s, A);
    const palm = hand(s, fist, '#DB8B60', '#F6BD95');
    const fp = new THREE.Vector3();
    const st = { reach: 0.001, curl: 0.5, flex: 0, whip: 0, size: 0.001 };
    // Track both ends. The travelling kink runs back up the forearm on recoil.
    const update = () => {
      s.onSlab(-0.45, 0.071, -0.084, A);
      fist.position.lerpVectors(A, B, st.reach).addScaledVector(s.up, st.flex);
      fist.scale.setScalar(st.size);
      palm.root.rotation.set(1.126, -1.285 + 0.548 * st.reach, -0.239 - 0.414 * st.reach, 'YXZ');
      palm.pose(st.curl, 0.013, st.curl);
      palm.root.localToWorld(fp.set(0, -0.184, -0.008));
      rubber.pts.forEach((v, i) => {
        const u = i / 18;
        v.lerpVectors(A, fp, u).addScaledVector(s.up, Math.sin(Math.PI * u) *
          (Math.sin(u * 7.5 + st.whip) * st.flex * 1.14 - 0.116 * (1 - st.reach)));
      });
      rubber.bend((0.083 - 0.029 * st.reach) * Math.min(1, st.size));
    };
    update();
    s.tl.to(st, { reach: 0.308, size: 1.24, curl: 0.972, flex: -0.11, duration: 0.081, ease: 'power2.out', onUpdate: update }, 0);
    s.tl.to(st, { reach: 1, size: s.fit(1.892, 1.523), flex: 0, duration: 0.093, ease: 'power2.in', onUpdate: update }, 0.081);
    s.tl.to(st, { reach: 0.832, flex: 0.082, duration: 0.113, ease: 'back.out(2)', onUpdate: update }, 0.174);
    s.tl.to(st, { reach: 0.245, size: 1.051, flex: -0.178, whip: 7.8, duration: 0.091, ease: 'power2.in', onUpdate: update }, 0.287);
    s.tl.to(st, { reach: 0.088, flex: 0, whip: 14.23, size: 0.001, duration: 0.122, ease: 'sine.inOut', onUpdate: update }, 0.378);
    s.at(0.174, () => {
      s.fx.shockwave(B, { facing: 'camera', color: PAPER, radius: 0.55, duration: 0.3, intensity: 2 });
      streaks(s, B, s.right.clone().negate(), { count: 12, spread: [0.2, 0.25, 0.1], color: [PAPER, s.c.light] });
      sparks(s, B, { count: 10, color: [PAPER, s.c.secondary] });
      s.fx.light(B, { color: '#FFE9CF', intensity: 9, duration: 0.35 });
      s.fx.shake(0.16);
      s.fx.fov(-2);
      s.fx.hitStop(0.04, 0.05);
      s.fx.sfx('mythic_punch', { volume: 0.4, rate: 1.25 });
    });
    s.drop(arm, 0.48, 0.08);
    s.drop(fist, 0.48, 0.08);

    // Braided concentric rows, a rolled edge, and the red band tied round the crown.
    const hat = plane(s, s.p(0, 1.2, 0));
    const hatSpin = child(hat);
    const braid = parts(s, hatSpin);
    braid.ball('#E1B455', [0, 0.081, 0], [0.226, 0.174, 0.226]);
    braid.rod('#DFAB46', [0, 0.006, 0], [0, 0.11, 0], 0.236, 0.224);
    braid.rod('#BC1024', [0, 0.009, 0], [0, 0.088, 0], 0.245, 0.235);
    braid.rod('#F1C86B', [0, -0.008, 0], [0, 0.006, 0], 0.452);
    for (let j = 0; j < 11; j++) {
      const dome = j >= 6;
      const r = dome ? 0.224 * Math.cos(0.193 + 0.264 * (j - 6)) : 0.253 + 0.04 * j;
      const y = dome ? 0.081 + 0.174 * Math.sin(0.193 + 0.264 * (j - 6)) : 0;
      braid.ring(j === 5 || j & 1 ? '#B88037' : '#F6D375', [0, y, 0], r, j === 5 ? 0.012 : 0.007).rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 21; i++) {
      const a = i * TAU / 21;
      braid.box('#FAD87B', [0.45 * Math.sin(a), 0, 0.45 * Math.cos(a)], [0.014, 0.029, 0.032]).rotation.set(0, a, 0.414, 'YXZ');
    }
    braid.ball('#901C2B', [0.192, 0.042, 0.158], [0.046, 0.042, 0.061]);
    const from = s.p(s.fit(1.894, 1.317), 1.477, 0.215);
    const move = { u: 0, bob: 0 };
    const seat = () => {
      s.onSlab(-0.079, 0.853, 0.067, hat.position).lerp(from, 1 - move.u);
      hat.position.addScaledVector(s.up, 0.15 * Math.sin(Math.PI * move.u) + move.bob);
    };
    seat();
    popIn(s, hat, 0.347, 0.12, 1.101);
    s.tl.to(move, { u: 1, duration: 0.326, ease: 'sine.inOut', onUpdate: seat }, 0.347);
    s.tl.to(move, { bob: 0.064, repeat: 1, yoyo: true, duration: 0.069, ease: 'power2.out', onUpdate: seat }, 0.673);
    s.tl.to(move, { bob: 0, duration: 0.359, onUpdate: seat }, 0.811);
    s.tl.fromTo(hatSpin.rotation, { x: 1.34, z: 0.842, y: -7.667 }, { x: 0.269, z: 0.14, y: 0.25,
      duration: 0.343, ease: 'power1.out', immediateRender: false }, 0.347);
    s.at(0.673, () => {
      flakes(s, hat.position, { count: 8, color: ['#EBCB7A', '#C9A44E'], shape: 'square', size: [0.015, 0.03], spread: 0.25 });
      glint(s, s.onSlab(0.277, 0.879, 0.122), { color: '#FFF3C4', size: 0.28 });
    });
    s.at(0.36, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.1 }));
    s.drop(hat, 1.05, 0.2);

    // Gear Second: pink steam off his sides
    s.at(0.55, () => {
      for (const x of [-0.56, 0.56]) smoke(s, s.p(x, -0.3, -0.1), { count: 6, color: ['#F3D6CF', '#EFE6E2'], rise: [0.6, 1.2], opacity: [0.2, 0.34], size: [0.18, 0.3] });
    });
  },

  // Mr. Satan — the World Champion poses for the press: a volley of flashbulbs pops around the slab and gold confetti
  // rains on the "saviour of the world".
  'mr-satan': (s) => {
    const spots: readonly (readonly [number, number, number, number])[] = [
      [-0.95, 0.55, 0.1, 0.02],
      [0.9, -0.3, 0.12, 0.09],
      [-0.8, -0.66, 0.15, 0.16],
      [-1.15, 0.05, 0.05, 0.23],
      [0.98, 0.6, 0.08, 0.33],
      [0.7, -0.95, 0.2, 0.4],
      [-0.6, 1.05, 0.05, 0.47],
    ];
    spots.forEach(([x, y, z, t], i) => {
      s.at(t, () => {
        const at = s.p(x, y, z);
        glint(s, at, { size: 0.55, life: 0.22 });
        s.fx.burst({ count: 1, at, life: 0.14, size: 0.8, endScale: 1.6, color: '#FFFFFF', shape: 'dot', intensity: 2.5 });
        sparks(s, at, { count: 4, color: ['#FFFFFF', '#FFF6DA'], speed: [0.8, 1.8], gravity: 1 });
        if (i % 2 === 0) s.fx.light(at, { color: '#FFFFFF', intensity: 7, duration: 0.18 });
      });
    });
    s.fx.sfx('ui_click', { volume: 0.5, rate: 0.85 });
    s.fx.flash('#FFFFFF', 0.12, 0.1);
    s.at(0.33, () => s.fx.sfx('ui_click', { volume: 0.45, rate: 1.05 }));
    s.at(0.12, () =>
      flakes(s, s.p(0, 1.45, 0.1), {
        color: ['#F2C230', '#FFFFFF', s.c.secondary],
        shape: 'square',
        count: 40,
        spread: [1.1, 0.1, 0.4],
        dir: [0, -1, 0],
        speed: [0.2, 0.6],
        gravity: 1.2,
        life: [1.0, 1.4],
        size: [0.03, 0.05],
      }),
    );
  },

  // Mumen Rider — Justice Crash! the bicycle's front wheel rolls in on its own, wobbles like a dropped coin and
  // clatters flat, shedding bolts.
  'mumen-rider': (s) => {
    const tire = solidMat(s, '#1E1F22', { metal: 0.1, rough: 0.8, emissive: '#1E1F22', emissiveIntensity: 0.2 });
    const chrome = solidMat(s, '#D9DDE2', { metal: 0.95, rough: 0.2, emissive: '#9AA1AA', emissiveIntensity: 0.2 });
    const R = 0.24;
    const start = floorAt(s, -1.2, 0.45, R);
    const end = floorAt(s, -0.6, 0.5, R);
    const wheel = s.fx.add(new THREE.Group());
    wheel.position.copy(start);
    standUp(s, wheel);
    const tilt = child(wheel);
    const spin = child(tilt);
    prop(s, new THREE.TorusGeometry(R, 0.024, 8, 36), tire, undefined, spin);
    prop(s, new THREE.TorusGeometry(R * 0.88, 0.009, 6, 36), chrome, undefined, spin);
    const spokeGeo = new THREE.CylinderGeometry(0.004, 0.004, R * 1.76, 4);
    for (let i = 0; i < 3; i++) prop(s, spokeGeo, chrome, undefined, spin).rotation.z = (i * Math.PI) / 3;
    prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.07, 12), chrome, undefined, spin).rotation.x = Math.PI / 2;
    popIn(s, wheel, 0, 0.1);
    s.fx.sfx('mythic_coin', { volume: 0.25, rate: 2.2 });
    moveTo(s, wheel, end, 0, 0.38, 'power1.out');
    s.tl.to(spin.rotation, { z: -start.distanceTo(end) / R, duration: 0.38, ease: 'power1.out' }, 0);
    // ...wobble, topple, clatter flat
    s.tl.to(tilt.rotation, { y: 0.35, duration: 0.12, ease: 'sine.inOut', yoyo: true, repeat: 1 }, 0.34);
    s.tl.to(tilt.rotation, { x: -1.48, duration: 0.34, ease: 'bounce.out' }, 0.44);
    s.tl.to(wheel.position, { y: end.y - R + 0.035, duration: 0.34, ease: 'bounce.out' }, 0.44);
    s.tl.to(spin.rotation, { z: '-=1.4', duration: 0.5, ease: 'power2.out' }, 0.38);
    s.at(0.58, () => {
      const at = floorAt(s, -0.6, 0.5, 0.04);
      burst(s, {
        count: 10,
        at,
        spread: 0.1,
        velocity: { dir: [0, 1, 0], cone: 1.0, speed: [1.2, 2.4] },
        life: [0.45, 0.75],
        size: [0.02, 0.035],
        color: ['#9AA1AA', '#5C6168', '#D9DDE2'],
        gravity: 8,
        drag: 0.8,
        shape: 'square',
        spin: [-14, 14],
        blend: 'alpha',
        intensity: 1,
      });
      sparks(s, at, { count: 6, color: ['#FFFFFF', s.c.light], speed: [1.2, 2.4] });
      smoke(s, at, { count: 4, size: [0.12, 0.2], rise: [0.1, 0.3], color: ['#A39887', '#857B6D'] });
      s.fx.sfx('card_place', { volume: 0.32, rate: 1.6 });
    });
    s.drop(wheel, 1.0, 0.2);
  },

  // Reigen — "Shio!": a fistful of salt sprays across a startled little spirit, which squeaks and puffs away.
  'reigen-arataka': (s) => {
    const at = s.p(-1.12, 0.32, 0.06);
    const spirit = sprite(s, { draw: drawSpirit, w: 0.42, px: 256, at, blend: 'alpha', renderOrder: 32 });
    popIn(s, spirit.obj, 0, 0.18);
    s.tl.to(spirit.mesh.rotation, { z: 0.14, duration: 0.07, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0);
    s.at(0.14, () => {
      const from = s.p(-0.48, 0.02, 0.22);
      const dir = at.clone().sub(from).normalize();
      burst(s, {
        count: 46,
        at: from,
        spread: 0.04,
        velocity: { dir, cone: 0.24, speed: [3.5, 6] },
        life: [0.25, 0.5],
        size: [0.014, 0.028],
        color: ['#FFFFFF', '#EDEFF2', '#DDE6EE'],
        gravity: 4,
        drag: 1.2,
        shape: 'square',
        spin: [-14, 14],
        blend: 'alpha',
        intensity: 1,
      });
      sparks(s, from, { count: 8, dir, cone: 0.3, speed: [3, 5], color: ['#FFFFFF', '#E8F4FF'], gravity: 2 });
      s.fx.sfx('vfx_stealth', { volume: 0.3, rate: 1.6 });
    });
    // hit: squash, shrink, poof
    s.tl.to(spirit.obj.scale, { x: 1.3, y: 0.7, z: 1, duration: 0.05, ease: 'power2.out' }, 0.26);
    s.tl.to(spirit.obj.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.14, ease: 'back.in(2)' }, 0.31);
    s.tl.to(spirit.mesh.rotation, { z: -1.2, duration: 0.14, ease: 'power2.in' }, 0.31);
    s.at(0.4, () => {
      smoke(s, at, { count: 8, size: [0.12, 0.24], rise: [0.3, 0.7], color: ['#B9F0CB', '#8FD9AA'], opacity: [0.3, 0.5] });
      motes(s, at, { count: 12, spread: 0.2, color: ['#C6F2D6', '#FFFFFF'] });
      s.fx.sfx('ui_reroll', { volume: 0.25, rate: 1.9 });
    });
    s.drop(spirit.obj, 0.46, 0.04);
  },

  // Speedwagon — the bowler hat with the razor in its brim is flung like a boomerang: it slices a loop around the
  // slab and lands back on top of it — Speedwagon withdraws with style.
  'robert-speedwagon': (s) => {
    const felt = solidMat(s, '#5A4032', { metal: 0.1, rough: 0.7, emissive: '#5A4032', emissiveIntensity: 0.25 });
    const ribbon = solidMat(s, '#22180F', { metal: 0.1, rough: 0.6 });
    const razor = solidMat(s, '#E6EBF0', { metal: 1, rough: 0.15, emissive: '#FFFFFF', emissiveIntensity: 0.5 });
    const curve = new THREE.CatmullRomCurve3([
      s.p(1.9, -0.75, 0.25),
      s.p(0.6, -1.08, 0.3),
      s.p(-0.45, -1.05, 0.3),
      s.p(-1.12, -0.35, 0.15),
      s.p(-1.0, 0.65, 0.05),
      s.p(-0.45, 1.12, 0.0),
      s.p(0.08, 0.85, 0.02),
    ]);
    const hat = s.fx.add(new THREE.Group());
    curve.getPointAt(0, hat.position);
    const tilt = child(hat);
    tilt.rotation.x = 0.3;
    const spin = child(tilt);
    prop(s, new THREE.SphereGeometry(0.13, 20, 10, 0, TAU, 0, Math.PI / 2), felt, [0, 0.05, 0], spin).scale.y = 1.15;
    prop(s, new THREE.CylinderGeometry(0.132, 0.135, 0.05, 24), ribbon, [0, 0.025, 0], spin);
    prop(s, new THREE.CylinderGeometry(0.25, 0.25, 0.012, 32), felt, undefined, spin);
    prop(s, new THREE.TorusGeometry(0.252, 0.007, 4, 40), razor, undefined, spin).rotation.x = Math.PI / 2;
    const st = { u: 0, rate: 30 };
    s.fx.onUpdate((dt) => {
      spin.rotation.y += dt * st.rate;
    });
    s.tl.to(st, { u: 1, duration: 0.62, ease: 'power1.inOut', onUpdate: () => void curve.getPointAt(st.u, hat.position) }, 0);
    s.tl.to(st, { rate: 0, duration: 0.18, ease: 'power2.out' }, 0.56);
    const stop = s.fx.trail(hat, { color: '#E8E4DC', width: 0.05, length: 14, intensity: 1.3 });
    s.at(0.6, () => stop(0.2));
    s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.1 });
    s.at(0.3, () => {
      s.fx.slash(s.p(-1.08, 0.1, 0.12), { color: '#E8EEF5', angle: 1.25, length: 0.9, width: 0.05, duration: 0.22, intensity: 3, facing: 'camera' });
      sparks(s, s.p(-1.1, 0.1, 0.15), { count: 8, color: ['#FFFFFF', '#DDE6EE'], speed: [1.5, 3] });
      s.fx.sfx('vfx_slash', { volume: 0.25, rate: 1.4 });
    });
    // lands on top, a gentleman's tip of the hat
    s.tl.to(tilt.rotation, { x: -0.25, duration: 0.12, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.72);
    s.at(0.62, () => glint(s, s.p(0.33, 0.9, 0.1), { color: '#FFFFFF', size: 0.3 }));
    s.drop(hat, 1.0, 0.18);
  },

  // Usopp — Sniper King: a bullseye pops up beside the slab and a lead pellet from a far-off slingshot drills the
  // dead centre ("ping!"), leaving a smoking hole.
  usopp: (s) => {
    const T = s.p(-1.05, 0.42, 0.05);
    const target = emblem(s, drawTarget, { t: 0, w: 0.5, at: T, blend: 'alpha', hold: 0.6, pop: 0.16 });
    const pellet = prop(s, new THREE.SphereGeometry(0.035, 12, 8), solidMat(s, '#4D4A46', { metal: 0.5, rough: 0.4 }));
    const hit = T.clone().addScaledVector(s.toCam, 0.03);
    fly(s, pellet, { from: s.p(-2.6, -1.3, 0.5), to: hit, t: 0.14, dur: 0.2, arc: 0.25, ease: 'none', trail: { color: s.c.secondary, width: 0.03, length: 10 } });
    s.at(0.14, () => s.fx.sfx('card_whoosh', { volume: 0.25, rate: 1.8 }));
    const hole = prop(s, new THREE.CircleGeometry(0.03, 16), solidMat(s, INK, { metal: 0, rough: 0.9 }), hit);
    hole.quaternion.copy(s.fx.camera.quaternion);
    hole.visible = false;
    s.at(0.34, () => {
      pellet.visible = false;
      hole.visible = true;
      glint(s, hit, { size: 0.5, color: '#FFF6D0' });
      sparks(s, hit, { count: 10, color: [s.c.secondary, '#FFFFFF'] });
      s.fx.shockwave(T, { facing: 'camera', radius: 0.42, duration: 0.3, color: s.c.secondary, intensity: 2, thickness: 0.12 });
      smoke(s, hit, { count: 3, size: [0.06, 0.12], rise: [0.3, 0.6], opacity: [0.2, 0.3] });
      s.fx.light(hit, { color: '#FFE08A', intensity: 5, duration: 0.3 });
      s.fx.sfx('rarity_rare', { volume: 0.35, rate: 1.5 });
    });
    boing(s, target.obj, 0.34, 1, 1.2, 0.24);
    s.tl.to(target.mesh.rotation, { z: 0.12, duration: 0.05, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.34);
    s.drop(pellet, 0.36, 0.02);
    s.drop(hole, 0.76, 0.2);
  },

  // Yamcha — a Saibaman-sized pop on the pedestal, the smoke clears... and there he is, curled in his crater in THE
  // pose. The crater thanks you.
  yamcha: (s) => {
    const F = floorAt(s, -0.32, 0.5, 0.014);
    s.fx.burst({ count: 1, at: F.clone().setY(F.y + 0.1), life: 0.16, size: 0.9, endScale: 1.5, color: '#FFB35A', shape: 'dot', intensity: 3 });
    sparks(s, F, { count: 14, color: ['#FFB35A', '#FFF0C8'], speed: [2, 4] });
    smoke(s, F, { count: 10, size: [0.2, 0.36], rise: [0.2, 0.6], color: ['#9C8F7E', '#7A6F62'], opacity: [0.3, 0.45] });
    s.fx.crack(F, { radius: 0.42, duration: 0.9, color: '#FF7A1A', intensity: 2.5, scale: 4 });
    s.fx.light(F.clone().setY(F.y + 0.25), { color: '#FF9A3A', intensity: 8, duration: 0.4 });
    s.fx.shake(0.12);
    s.fx.sfx('vfx_impact', { volume: 0.35, rate: 1.3 });
    // a slanted sticker leaning back 0.6 rad off the floor (bottom edge on the disc) so the pose reads from the camera
    const lean = 0.6;
    const crater = emblem(s, drawCrater, { t: 0.2, at: floorAt(s, -0.32, 0.5, 0.375 * Math.sin(lean) + 0.01), where: 'floor', w: 1.0, aspect: 0.75, px: 384, blend: 'alpha', hold: 0.62, pop: 0.12, ease: 'power2.out' });
    standUp(s, crater.obj);
    crater.obj.rotateX(lean - Math.PI / 2);
    s.at(0.6, () => smoke(s, F, { count: 3, size: [0.08, 0.14], rise: [0.3, 0.5], color: ['#B8AFA2', '#968C7E'], opacity: [0.15, 0.25] }));
  },

  // Crash — a wooden crate thuds onto the pedestal, a whirling Spin Attack tornado smashes it to planks and a Wumpa
  // fruit pops out, spinning. Woah!
  'crash-bandicoot': (s) => {
    const C = floorAt(s, -0.66, 0.38, 0.15);
    const crate = s.fx.add(new THREE.Group());
    crate.position.copy(C).setY(C.y + 1.1);
    standUp(s, crate);
    prop(s, new THREE.BoxGeometry(0.3, 0.3, 0.3), solidMat(s, '#B06A2C', { metal: 0.05, rough: 0.8, emissive: '#B06A2C', emissiveIntensity: 0.25 }), undefined, crate);
    const tex = canvasTex(s, drawCrate, 128);
    quad(s, tex, 0.3, 0.3, crate, { at: [0, 0, 0.152] });
    quad(s, tex, 0.3, 0.3, crate, { at: [0, 0.152, 0] }).mesh.rotation.x = -Math.PI / 2;
    moveTo(s, crate, C, 0, 0.16, 'power2.in');
    s.at(0.16, () => {
      smoke(s, floorAt(s, -0.66, 0.38, 0.02), { count: 5, size: [0.12, 0.22], rise: [0.1, 0.3], color: ['#A39887', '#857B6D'] });
      s.fx.sfx('card_place', { volume: 0.3, rate: 1.2 });
    });
    s.tl.to(crate.scale, { x: 1.12, y: 0.86, z: 1.12, duration: 0.05, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.16);

    // spin attack: a whirlwind of three rings
    const whirl = s.fx.add(new THREE.Group());
    const from = floorAt(s, -0.25, 0.42, 0);
    whirl.position.copy(from);
    const ringGeo = new THREE.TorusGeometry(1, 0.06, 6, 32);
    const cols = [s.c.primary, '#F2D5A0', s.c.secondary];
    cols.forEach((col, i) => {
      const r = 0.17 + i * 0.045;
      const m = prop(s, ringGeo, glowMat(s, col, { intensity: 1.6, opacity: 0.9 }).material, [0, 0.06 + i * 0.12, 0], whirl);
      m.scale.set(r, r, r * 0.35);
      m.rotation.set(Math.PI / 2 + (i - 1) * 0.12, 0, 0);
    });
    whirl.visible = false;
    s.fx.onUpdate((dt) => {
      whirl.rotation.y += dt * 38;
    });
    s.at(0.24, () => {
      whirl.visible = true;
      streaks(s, from.clone().setY(from.y + 0.2), s.right.clone().negate(), { count: 10, spread: [0.15, 0.15, 0.15], color: [s.c.light, '#FFFFFF'] });
    });
    popIn(s, whirl, 0.24, 0.08);
    moveTo(s, whirl, C.clone().setY(C.y - 0.15), 0.24, 0.12, 'power2.in');
    s.at(0.36, () => {
      crate.visible = false;
      burst(s, {
        count: 18,
        at: C,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: 1.3, speed: [2, 4] },
        life: [0.5, 0.8],
        size: [0.03, 0.06],
        color: ['#B5692A', '#E2A15A', '#7A4119'],
        gravity: 7,
        drag: 0.8,
        shape: 'square',
        spin: [-12, 12],
        blend: 'alpha',
        intensity: 1,
      });
      shards(s, C, { count: 10, color: ['#C47A35', '#8A4E1E'], speed: [1.5, 3.2], size: [0.05, 0.09] });
      smoke(s, C, { count: 6, size: [0.14, 0.26], color: ['#A39887', '#857B6D'] });
      s.fx.shake(0.1);
      s.fx.sfx('clash_crack', { volume: 0.35, rate: 0.8 });
    });
    s.drop(crate, 0.4, 0.02);
    s.drop(whirl, 0.48, 0.1);

    // Wumpa fruit
    const fruit = s.fx.add(new THREE.Group());
    const fspin = child(fruit);
    prop(s, new THREE.SphereGeometry(0.075, 16, 12), solidMat(s, '#F2701C', { metal: 0.1, rough: 0.35, emissive: '#F2701C', emissiveIntensity: 0.4 }), undefined, fspin).scale.set(1, 0.92, 1);
    prop(s, new THREE.ConeGeometry(0.025, 0.07, 6), solidMat(s, '#4FA83D', { metal: 0, rough: 0.6, emissive: '#4FA83D', emissiveIntensity: 0.3 }), [0.01, 0.09, 0], fspin).rotation.z = -0.4;
    const peak = C.clone().setY(C.y + 0.55);
    fly(s, fruit, { from: C, to: peak, t: 0.38, dur: 0.24, ease: 'power2.out' });
    s.tl.fromTo(fspin.rotation, { y: 0 }, { y: TAU * 2, duration: 0.5, ease: 'none', immediateRender: false }, 0.38);
    s.at(0.66, () => {
      glint(s, peak, { color: '#FFE2B0', size: 0.36 });
      motes(s, peak, { count: 12, spread: 0.1, color: ['#FFB35A', '#FFFFFF'] });
    });
    s.tl.to(fruit.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.12, ease: 'back.in(2)' }, 0.68);
    s.drop(fruit, 0.82, 0.04);
  },

  // Cuphead — "parry the pink": a pink bullet wobbles in, he slaps it on contact (pink pop, a frame of freeze) and
  // it pings off into sparkles.
  cuphead: (s) => {
    const pinkM = solidMat(s, '#FF5FA8', { metal: 0.1, rough: 0.35, emissive: '#FF5FA8', emissiveIntensity: 0.7 });
    const orb = s.fx.add(new THREE.Group());
    prop(s, new THREE.SphereGeometry(0.09, 18, 14), pinkM, undefined, orb);
    const contact = s.p(-0.58, 0.42, 0.22);
    fly(s, orb, { from: s.p(-2.0, 1.2, 0.3), to: contact, t: 0, dur: 0.22, arc: 0.1, ease: 'none', trail: { color: '#FF7FBF', width: 0.05, length: 10 } });
    s.tl.to(orb.scale, { x: 1.15, y: 0.88, z: 1, duration: 0.05, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0);
    s.at(0.22, () => {
      s.fx.hitStop(0.04, 0.05);
      s.fx.flash('#FF8CC6', 0.028, 0.09);
      s.fx.shockwave(contact, { facing: 'camera', color: '#FF7FBF', radius: 0.45, duration: 0.28, intensity: 2.2 });
      s.fx.burst({ count: 8, at: contact, spread: 0.02, velocity: { cone: Math.PI, speed: [1.5, 3] }, life: [0.3, 0.5], size: [0.06, 0.1], endScale: 0.2, color: ['#FF7FBF', '#FFFFFF'], drag: 2.4, shape: 'star', spin: [-6, 6], intensity: [2, 3] });
      sparks(s, contact, { count: 10, color: ['#FF7FBF', '#FFE0F0'] });
      s.fx.sfx('ui_click', { volume: 0.55, rate: 0.7 });
      s.fx.sfx('rarity_rare', { volume: 0.3, rate: 1.7 });
    });
    s.tl.set(orb.scale, { x: 0.7, y: 1.35, z: 1 }, 0.22);
    s.tl.to(orb.scale, { x: 0.4, y: 0.4, z: 0.4, duration: 0.24, ease: 'power2.in' }, 0.26);
    moveTo(s, orb, s.p(-1.35, 1.25, 0.2), 0.26, 0.24, 'power2.out');
    s.at(0.5, () => {
      const at = s.p(-1.35, 1.25, 0.2);
      motes(s, at, { count: 16, spread: 0.12, color: ['#FF7FBF', '#FFFFFF'], shape: 'star' });
      glint(s, at, { color: '#FFC2E0', size: 0.3 });
    });
    s.drop(orb, 0.5, 0.04);
  },

  // The Goose — a long white neck pokes in from the left edge, beak wide open: HONK! Feathers everywhere, then it
  // retracts, entirely unrepentant.
  'untitled-goose': (s) => {
    const home = s.p(-0.95, -0.45, 0.04);
    const out = s.p(-3.4, -0.9, 0.04);
    const goose = sprite(s, { draw: drawGoose, w: 0.5, aspect: 2.4, px: 210, at: out, blend: 'alpha', renderOrder: 32 });
    moveTo(s, goose.obj, home, 0, 0.13, 'back.out(2)');
    s.fx.sfx('card_whoosh', { volume: 0.25, rate: 1.3 });
    s.at(0.2, () => {
      flakes(s, s.p(-0.8, 0.26, 0.1), { color: ['#FFFFFF', '#ECE8E0'], count: 14, spread: 0.12, speed: [0.6, 1.6], shape: 'feather', size: [0.04, 0.07] });
      s.fx.sfx('ui_hover', { volume: 0.6, rate: 0.5 });
      s.fx.shake(0.06);
    });
    boing(s, goose.obj, 0.2, 1, 1.12, 0.2);
    s.tl.to(goose.mesh.rotation, { z: 0.16, duration: 0.06, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.2);
    word(s, 'HONK!', { t: 0.2, at: s.p(-0.9, 0.56, 0.1), w: 0.62, fill: '#FFFFFF', stroke: INK, skew: -0.15, hold: 0.32 });
    moveTo(s, goose.obj, out, 0.56, 0.15, 'back.in(2)');
    s.drop(goose.obj, 0.7, 0.04);
  },

  // Mario — a "?" block pops beside the slab and gets bumped: a coin spins out with its "ding", then a Super Star
  // bounces off across the pedestal trailing rainbow sparkles, leaving the block spent.
  mario: (s) => {
    const x = s.fit(-1.029, -0.88);
    const B = s.p(x, 0.621, 0.07);
    const block = plane(s, B);
    const cube = child(block);
    const boxMat = solidMat(s, '#F0A818', { metal: 0.1, rough: 0.5, emissive: '#F0A818', emissiveIntensity: 0.35 });
    prop(s, new THREE.BoxGeometry(0.411, 0.411, 0.411), boxMat, undefined, cube);
    const ink = canvasTex(s, drawQ, 192);
    const faces = [0, Math.PI / 2, Math.PI, -Math.PI / 2].map(a => {
      const wall = child(cube);
      wall.rotation.y = a;
      return quad(s, ink, 0.411, 0.411, wall, { at: [0, 0, 0.207] });
    });
    const details = parts(s, cube);
    for (const a of [-1, 1]) for (const b of [-1, 1])
      details.ball('*#874514', [0.148 * a, 0.148 * b, 0.21], [0.016, 0.016, 0.007]);
    cube.rotation.set(-0.177, -0.268, 0);
    popIn(s, block, 0, 0.104, 1, 'back.out(1.233)');
    const bump = B.clone().addScaledVector(s.up, 0.117);
    const glove = plane(s, s.p(x, -0.435, 0.096));
    const arm = hand(s, glove, '#FFF5E7');
    arm.pose(0.946, 0.017, 0.963);
    arm.root.rotation.y = 2.45;
    const handwear = parts(s, glove);
    handwear.rod('#F0E5D3', [0, -0.219, 0], [0, -0.162, 0], 0.133, 0.12);
    handwear.rod('#D01623', [0, -0.412, 0], [0, -0.215, 0], 0.109, 0.096);
    for (const sign of [-1, 0, 1])
      handwear.rod('#A9A7AD', [sign * 0.063, -0.068, -0.062], [sign * 0.067, 0.043, -0.07], 0.006, 0.004, arm.root);
    popIn(s, glove, 0, 0.118, 1.195, 'power2.out');
    const touch = s.p(x, 0.212, 0.079);
    for (const t of [0.12, 0.463]) {
      moveTo(s, glove, touch, t - 0.117, 0.117, 'power1.in');
      moveTo(s, glove, s.p(x, -0.186, 0.119), t, 0.149, 'power1.out');
      s.tl.to(block.position, { x: bump.x, y: bump.y, z: bump.z, duration: 0.061, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
      s.tl.to(cube.rotation, { z: t < 0.2 ? 0.116 : -0.198, duration: 0.062, ease: 'power1.out', repeat: 1, yoyo: true }, t);
    }
    s.drop(glove, 0.51, 0.111);
    s.at(0.12, () => {
      s.fx.sfx('mythic_coin', { volume: 0.45, rate: 1.5 });
      s.fx.light(B, { color: '#FFD45A', intensity: 8, duration: 0.5 });
      sparks(s, s.p(x, 0.444, 0.147), { count: 6, color: ['#FFE08A', '#FFFFFF'], dir: s.up.clone().negate(), cone: 0.8, speed: [1, 2] });
    });

    // the coin
    const gold = solidMat(s, '#F6C232', { metal: 0.9, rough: 0.25, emissive: '#F6C232', emissiveIntensity: 0.45 });
    const coinTop = s.p(x, 0.872, 0.142);
    const coinHigh = s.p(x + 0.174, 1.381, 0.151);
    const coinFall = s.p(x + 0.36, 1.124, 0.17);
    const coin = plane(s, coinTop);
    const coinSpin = child(coin);
    const edge = parts(s, coinSpin);
    prop(s, new THREE.CylinderGeometry(0.144, 0.144, 0.034, 32), gold, undefined, coinSpin).rotation.x = Math.PI / 2;
    coinSpin.scale.y = 1.141;
    for (const z of [-1, 1]) {
      edge.ring('*#FFECA0', [0, 0, z * 0.024], 0.117, 0.011);
      edge.box('#C7800A', [0.005, -0.007, z * 0.021], [0.061, 0.168, 0.014]);
      edge.box('#FFF484', [-0.006, 0.007, z * 0.032], [0.042, 0.156, 0.014]);
    }
    fly(s, coin, { from: coinTop, to: coinHigh, t: 0.13, dur: 0.22, ease: 'power2.out' });
    s.tl.fromTo(coinSpin.rotation, { y: 0 }, { y: TAU * 3, duration: 0.34, ease: 'none', immediateRender: false }, 0.13);
    moveTo(s, coin, coinFall, 0.35, 0.1, 'power1.in');
    s.at(0.45, () => {
      glint(s, coinFall, { color: '#FFF1B8', size: 0.36 });
      sparks(s, coinFall, { count: 8, color: ['#FFE07A', '#FFFFFF'], speed: [1, 2.2] });
    });
    s.drop(coin, 0.44, 0.04);

    // the Super Star
    const starMat = solidMat(s, '#FFD21F', { metal: 0.3, rough: 0.35, emissive: '#FFD21F', emissiveIntensity: 0.75 });
    const eyeMat = solidMat(s, INK, { metal: 0, rough: 0.6 });
    const P0 = s.p(x, 0.939, 0.114);
    const P1 = floorAt(s, s.fit(-0.787, -0.624), 0.584, 0.203);
    const P2 = floorAt(s, s.fit(0.321, 0.246), 0.745, 0.203);
    const P3 = s.p(s.fit(1.096, 0.846), -0.083, 0.318);
    const star = plane(s, P0);
    const starSpin = child(star);
    const yellow = shapeGeo(starShape(0.249, 0.124), 0.067, 0.026);
    prop(s, yellow, starMat, undefined, starSpin);
    const shine = parts(s, starSpin);
    for (const sign of [-1, 1]) {
      const pupil = prop(s, new THREE.SphereGeometry(1, 12, 8), eyeMat, [0.048 * sign, 0.028, 0.056], starSpin);
      pupil.scale.set(0.019, 0.055, 0.018);
      shine.ball('#FFF5D4', [0.048 * sign - 0.003, 0.061, 0.074], [0.009, 0.012, 0.005]);
      s.tl.to(pupil.scale, { y: 0.009, yoyo: true, repeat: 1, duration: 0.045 }, 0.614);
    }
    const RAINBOW = ['#FF4D4D', '#FFB020', '#FFF04D', '#4DDB6B', '#4DA6FF', '#B86BFF'] as const;
    const sparkle = (p: V3): void => {
      motes(s, p, { count: 14, spread: 0.12, color: RAINBOW, speed: [0.3, 1] });
      glint(s, p, { size: 0.249, color: '#FFF6C8' });
      s.fx.shockwave(p.clone().setY(s.disc.y + 0.026), { radius: 0.364, facing: 'y', duration: 0.163, color: '#FFDF25' });
    };
    fly(s, star, { from: P0, to: P1, t: 0.463, dur: 0.209, arc: 0.29, ease: 'power1.in',
      trail: { width: 0.06, length: 7, color: '#FFC723', intensity: 1.422 }, onArrive: () => sparkle(P1) });
    fly(s, star, { from: P1, to: P2, t: 0.672, dur: 0.219, arc: 0.374, ease: 'none', onArrive: () => sparkle(P2) });
    fly(s, star, { from: P2, to: P3, t: 0.891, dur: 0.172, arc: 0.102, ease: 'power1.out' });
    popIn(s, star, 0.463, 0.095, 0.949);
    for (const t of [0.672, 0.891]) {
      s.tl.to(starSpin.scale, { x: 1.18, y: 0.744, duration: 0.039, repeat: 1, yoyo: true, ease: 'sine.inOut' }, t - 0.027);
      s.tl.to(starSpin.rotation, { z: t < 0.75 ? -0.372 : 0.325, duration: 0.133, ease: 'back.out(1.564)' }, t);
    }
    s.tl.to(starSpin.rotation, { y: TAU, duration: 0.179, ease: 'power1.inOut' }, 0.711);
    s.at(0.463, () => s.fx.sfx('mythic_star', { volume: 0.3, rate: 1.3 }));
    s.drop(star, 1.014, 0.126);
    // ...and the block is spent
    const used = new THREE.Color('#8A5A2E');
    s.tl.to(boxMat.color, { r: used.r, g: used.g, b: used.b, duration: 0.1 }, 0.5);
    s.tl.to(boxMat, { emissiveIntensity: 0.06, duration: 0.1 }, 0.5);
    for (const face of faces) s.tl.to(face.mat, { opacity: 0, duration: 0.1 }, 0.5);
    s.drop(block, 1.0, 0.2);
  },

  // Pac-Man — waka waka: he chomps a line of pellets along the slab's foot and gulps the blinking power pellet in a
  // blue "frightened" flash.
  'pac-man': (s) => {
    const yellow = solidMat(s, '#FDD835', { metal: 0.1, rough: 0.45, emissive: '#FDD835', emissiveIntensity: 0.55 });
    const mouth = solidMat(s, '#2A0B08', { metal: 0, rough: 0.8 });
    const dotMat = solidMat(s, '#FFE3B3', { metal: 0, rough: 0.5, emissive: '#FFE3B3', emissiveIntensity: 0.9 });
    const R = 0.13;
    const Y0 = -0.98;
    const Z0 = 0.3;
    const X0 = -1.7;
    const X1 = 1.7;
    const DUR = 0.62;
    const a = s.p(X0, Y0, Z0);
    const b = s.p(X1, Y0, Z0);
    const pac = plane(s, a);
    const top = child(pac);
    const bot = child(pac);
    prop(s, new THREE.SphereGeometry(R, 22, 10, 0, TAU, 0, Math.PI / 2), yellow, undefined, top);
    prop(s, new THREE.SphereGeometry(R, 22, 10, 0, TAU, Math.PI / 2, Math.PI / 2), yellow, undefined, bot);
    const capGeo = new THREE.CircleGeometry(R * 0.985, 22);
    prop(s, capGeo, mouth, undefined, top).rotation.x = Math.PI / 2;
    prop(s, capGeo, mouth, undefined, bot).rotation.x = Math.PI / 2;
    popIn(s, pac, 0, 0.1);

    const small = new THREE.SphereGeometry(0.028, 10, 8);
    const big = new THREE.SphereGeometry(0.056, 12, 10);
    const pellets: THREE.Mesh[] = [];
    const px: number[] = [];
    for (let i = 0; i < 7; i++) {
      const x = -1.05 + i * 0.35;
      const m = prop(s, i === 6 ? big : small, dotMat, s.p(x, Y0, Z0));
      popIn(s, m, i * 0.012, 0.1);
      pellets.push(m);
      px.push(x);
    }
    const power = pellets[6]!;
    let clock = 0;
    s.fx.onUpdate((dt) => {
      clock += dt;
      if (clock > 0.2 && power.visible) power.scale.setScalar(clock % 0.16 < 0.08 ? 1 : 0.55);
    });
    const st = { u: 0 };
    s.tl.to(
      st,
      {
        u: 1,
        duration: DUR,
        ease: 'none',
        onUpdate: () => {
          pac.position.lerpVectors(a, b, st.u);
          const x = X0 + (X1 - X0) * st.u;
          const open = 0.42 * Math.abs(Math.sin(st.u * DUR * Math.PI * 9));
          top.rotation.z = open;
          bot.rotation.z = -open;
          for (let i = 0; i < 7; i++) if (pellets[i]!.visible && x >= px[i]! - 0.04) pellets[i]!.visible = false;
        },
      },
      0,
    );
    s.fx.sfx('stat_tick', { volume: 0.45, rate: 0.85 });
    const tPow = ((px[6]! - 0.04 - X0) / (X1 - X0)) * DUR;
    s.at(tPow, () => {
      const p = s.p(1.05, Y0, Z0);
      s.fx.shockwave(p, { facing: 'camera', color: '#2E5BFF', radius: 0.6, duration: 0.32, intensity: 2.4 });
      glint(s, p, { color: '#CFE0FF', size: 0.4 });
      s.fx.light(p, { color: '#3D6BFF', intensity: 6, duration: 0.4 });
      s.fx.sfx('rarity_rare', { volume: 0.3, rate: 0.8 });
    });
    boing(s, pac, tPow, 1, 1.25, 0.16);
    s.drop(pac, DUR + 0.02, 0.08);
    for (const m of pellets) s.drop(m, DUR + 0.04, 0.04);
  },

  // Papyrus — NYEH HEH HEH! A wave of bones erupts from the pedestal around the slab (one of them blue: don't move!)
  // and sinks back, signed in his own font.
  papyrus: (s) => {
    const tex = canvasTex(s, drawBones, 128, 2.5);
    const xs = [-0.84, -0.7, -0.56, 0.56, 0.7, 0.84];
    xs.forEach((x, i) => {
      const hgt = 0.62 + ((i * 3) % 4) * 0.05;
      const base = floorAt(s, x, i % 2 ? 0.14 : -0.02);
      const g = s.fx.add(new THREE.Group());
      g.position.copy(base).setY(base.y - hgt * 0.55);
      s.billboard(g);
      quad(s, tex, 0.11, hgt, g, { cell: i === 2 ? [0.5, 0, 1, 1] : [0, 0, 0.5, 1] });
      const t = 0.02 + i * 0.045;
      s.tl.to(g.position, { y: base.y + hgt * 0.4, duration: 0.13, ease: 'back.out(2.2)' }, t);
      s.at(t, () => burst(s, { count: 4, at: base, spread: 0.04, velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.6, 1.4] }, life: [0.3, 0.5], size: [0.02, 0.035], color: ['#CFC7B8', '#F2EDE4'], gravity: 5, shape: 'square', spin: [-8, 8], blend: 'alpha', intensity: 1 }));
      s.tl.to(g.position, { y: base.y - hgt * 0.6, duration: 0.12, ease: 'power2.in' }, 0.62 + i * 0.03);
      s.drop(g, 0.76 + i * 0.03, 0.04);
    });
    s.fx.sfx('ui_reroll', { volume: 0.3, rate: 1.3 });
    word(s, 'NYEH HEH HEH!', { t: 0.34, at: s.p(-0.12, 1.12, 0.1), w: 1.3, fill: '#FFFFFF', stroke: INK, font: `Papyrus, "Comic Sans MS", fantasy`, hold: 0.45 });
    s.at(0.34, () => s.fx.sfx('ui_click', { volume: 0.35, rate: 1.7 }));
  },

  // Peppino — Mach 4 panic: tricolore afterimages of the slab (green, white, red) catch up from the left, the skid
  // kicks up dust and sparks, and panic sweat flies off.
  'peppino-spaghetti': (s) => {
    const cols = ['#2DB34A', '#F4F1EA', '#E23B2E'];
    cols.forEach((col, i) => {
      const off = -(1.05 - i * 0.33);
      const g = s.fx.ghost(s.ctx.slab, { color: col, opacity: 0.6, intensity: 1.5, portrait: 0.25, duration: 0.42 });
      const o = g.object;
      const home = o.position.clone().addScaledVector(s.toCam, -0.2);
      o.position.copy(home).addScaledVector(s.right, off);
      s.tl.to(o.position, { x: home.x, y: home.y, z: home.z, duration: 0.2 + i * 0.04, ease: 'power2.in' }, 0);
      s.tl.to(g.opacity, { value: 0, duration: 0.24, ease: 'power1.in' }, 0.1 + i * 0.03);
    });
    streaks(s, s.p(-0.9, 0, 0.1), s.right, { count: 16, spread: [0.6, 0.7, 0.1], color: [PAPER, s.c.light] });
    const skid = floorAt(s, -0.3, 0.3, 0.04);
    smoke(s, skid, { count: 8, size: [0.14, 0.26], rise: [0.1, 0.4], color: ['#B8AFA2', '#968C7E'] });
    sparks(s, s.p(-0.35, -0.82, 0.1), { count: 12, dir: s.right.clone().negate().addScaledVector(s.up, 0.4), cone: 0.5, speed: [2, 4], color: ['#FFB35A', '#FFF0C8'] });
    s.fx.shake(0.1);
    s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.6 });
    s.at(0.04, () => s.fx.sfx('ui_reroll', { volume: 0.25, rate: 0.8 }));
    s.at(0.18, () => {
      for (const side of [-1, 1]) {
        const dir = s.up.clone().addScaledVector(s.right, side * 0.8).normalize();
        burst(s, { count: 4, at: s.p(side * 0.45, 0.78, 0.15), spread: 0.03, velocity: { dir, cone: 0.4, speed: [1.4, 2.4] }, life: [0.4, 0.6], size: [0.03, 0.05], endScale: 0.6, color: ['#BFE6FF', '#FFFFFF'], gravity: 6, drag: 0.8, shape: 'dot', blend: 'alpha', intensity: 1 });
      }
    });
  },
};

export default SET;
