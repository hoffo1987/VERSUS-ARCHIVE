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
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "delta-stealth" (see ../kit.ts for the contract).
 *
 * The stealth entrance ("Shunshin") owns a smoke poof, three kunai streaks and a corner glint at sig + 0.22 s;
 * at `sig` (0.38 s) the slab has just landed and is lighting up. These flourishes keep the set's restraint:
 * one object, one gesture, one sound per beat — the spy's tool, the hunter's sight, the thief's sleight of hand.
 */

/* ── shared helpers ──────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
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
function rig(s: Sig, at: Vec3In = s.center, scale = 1): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  toVec3(at, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  g.scale.setScalar(scale);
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
  o: { aspect?: number; blend?: 'add' | 'alpha'; opacity?: number; billboard?: boolean; parent?: THREE.Object3D; renderOrder?: number } = {},
): SpriteHandle[] {
  const out: SpriteHandle[] = [];
  for (let i = 0; i < count; i++) {
    const mat = spriteMat(s, tex, { blend: o.blend, opacity: o.opacity ?? 1 });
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

function ell(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, fill: string, rot = 0): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, TAU);
  c.fillStyle = fill;
  c.fill();
}

/** Single-edged blade along +x from the origin (the origin is the pivot / hilt), extruded thin. */
function bladeGeo(len: number, w: number, depth = 0.008): THREE.ExtrudeGeometry {
  const pts: Pt[] = [[0, -w / 2], [len * 0.78, -w / 2], [len, w * 0.15], [len * 0.7, w / 2], [0, w / 2]];
  const shape = new THREE.Shape();
  pts.forEach(([x, y], i) => (i ? shape.lineTo(x, y) : shape.moveTo(x, y)));
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  g.translate(0, 0, -depth / 2);
  return g;
}

/* ── canvas art ─────────────────────────────────────────────────────────── */

const drawCardBack: Draw = (c, w, h) => {
  c.fillStyle = '#F2EDE4';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#2A2A30';
  c.fillRect(w * 0.07, h * 0.05, w * 0.86, h * 0.9);
  c.strokeStyle = '#E9E4DC';
  c.lineWidth = w * 0.02;
  for (let i = -6; i <= 6; i++) {
    c.beginPath();
    c.moveTo(w * 0.07 + i * w * 0.14, h * 0.05);
    c.lineTo(w * 0.07 + i * w * 0.14 + h * 0.9, h * 0.95);
    c.moveTo(w * 0.93 - i * w * 0.14, h * 0.05);
    c.lineTo(w * 0.93 - i * w * 0.14 - h * 0.9, h * 0.95);
    c.stroke();
  }
  c.strokeStyle = '#F2EDE4';
  c.lineWidth = w * 0.03;
  c.strokeRect(w * 0.07, h * 0.05, w * 0.86, h * 0.9);
};

/** Gen's reveal: the card turns out to be... cola. */
const drawColaCard: Draw = (c, w, h) => {
  c.fillStyle = '#F6F1E6';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#2A2A30';
  c.lineWidth = w * 0.03;
  c.strokeRect(w * 0.06, h * 0.04, w * 0.88, h * 0.92);
  const cx = w / 2;
  c.fillStyle = '#5A2A12';
  c.beginPath();
  c.moveTo(cx - w * 0.06, h * 0.18);
  c.lineTo(cx + w * 0.06, h * 0.18);
  c.lineTo(cx + w * 0.07, h * 0.32);
  c.quadraticCurveTo(cx + w * 0.2, h * 0.4, cx + w * 0.18, h * 0.5);
  c.lineTo(cx + w * 0.18, h * 0.78);
  c.lineTo(cx - w * 0.18, h * 0.78);
  c.lineTo(cx - w * 0.18, h * 0.5);
  c.quadraticCurveTo(cx - w * 0.2, h * 0.4, cx - w * 0.07, h * 0.32);
  c.closePath();
  c.fill();
  c.fillStyle = '#C8102E';
  c.fillRect(cx - w * 0.18, h * 0.55, w * 0.36, h * 0.12);
  text(c, 'COLA', { x: cx, y: h * 0.61, size: h * 0.07, font: 'display', weight: 700, fill: '#FFFFFF' });
  text(c, '♪', { x: w * 0.8, y: h * 0.14, size: h * 0.1, font: 'serif', fill: '#2A2A30' });
};

/** A latex disguise face (Loid's mask), with a peeling corner. */
const drawMask: Draw = (c, w, h) => {
  const cx = w / 2;
  ell(c, cx, h * 0.52, w * 0.36, h * 0.44, '#E6C2A0');
  c.fillStyle = '#4A3424';
  c.beginPath();
  c.ellipse(cx, h * 0.22, w * 0.36, h * 0.16, 0, Math.PI, TAU);
  c.fill();
  for (const sx of [-1, 1]) {
    ell(c, cx + sx * w * 0.13, h * 0.46, w * 0.05, h * 0.025, '#2A1E16');
    c.fillStyle = '#4A3424';
    c.fillRect(cx + sx * w * 0.13 - w * 0.07, h * 0.4, w * 0.14, h * 0.02);
  }
  c.fillStyle = '#4A3424';
  c.beginPath();
  c.moveTo(cx - w * 0.15, h * 0.7);
  c.quadraticCurveTo(cx, h * 0.62, cx + w * 0.15, h * 0.7);
  c.quadraticCurveTo(cx, h * 0.68, cx - w * 0.15, h * 0.7);
  c.fill();
  c.strokeStyle = '#B08A6A';
  c.lineWidth = w * 0.012;
  c.beginPath();
  c.moveTo(cx - w * 0.02, h * 0.48);
  c.lineTo(cx - w * 0.04, h * 0.6);
  c.lineTo(cx + w * 0.02, h * 0.6);
  c.stroke();
  // the peel: the chin corner lifts, showing the pale latex underside
  poly(c, [[cx + w * 0.12, h * 0.94], [cx + w * 0.34, h * 0.68], [cx + w * 0.3, h * 0.92]], { fill: '#F4E6D6', stroke: '#C8A888', lineWidth: 2 });
};

/** Ban's Sin of Greed: the fox. */
const drawFox: Draw = (c, w, h) => {
  const cx = w / 2;
  glow(c, '#FF4A40', 16, () =>
    poly(c, [[cx, h * 0.92], [cx - w * 0.3, h * 0.42], [cx - w * 0.36, h * 0.06], [cx - w * 0.12, h * 0.3], [cx + w * 0.12, h * 0.3], [cx + w * 0.36, h * 0.06], [cx + w * 0.3, h * 0.42]], { fill: '#B3262B', stroke: '#E6E6E6', lineWidth: w * 0.025 }),
  );
  for (const sx of [-1, 1]) poly(c, [[cx + sx * w * 0.06, h * 0.5], [cx + sx * w * 0.2, h * 0.44], [cx + sx * w * 0.16, h * 0.52]], { fill: '#E6E6E6' });
  poly(c, [[cx - w * 0.05, h * 0.78], [cx + w * 0.05, h * 0.78], [cx, h * 0.86]], { fill: '#E6E6E6' });
};

/** Niko's phone screen: an incoming call. */
const drawCall: Draw = (c, w, h) => {
  c.fillStyle = '#9EC8A0';
  c.fillRect(0, 0, w, h);
  text(c, 'ROMAN', { x: w / 2, y: h * 0.3, size: h * 0.14, font: 'mono', weight: 700, fill: '#1A2A1A' });
  text(c, 'chiamata...', { x: w / 2, y: h * 0.52, size: h * 0.09, font: 'mono', fill: '#1A2A1A' });
  c.strokeStyle = '#1A2A1A';
  c.lineWidth = w * 0.03;
  for (let i = 0; i < 3; i++) {
    c.beginPath();
    c.arc(w / 2, h * 0.78, w * (0.08 + i * 0.08), -2.4, -0.7);
    c.stroke();
  }
};

const bubble =
  (str: string, sub?: string): Draw =>
  (c, w, h) => {
    c.fillStyle = '#F2EDE4';
    c.strokeStyle = '#1A1A1E';
    c.lineWidth = h * 0.04;
    c.beginPath();
    c.roundRect(w * 0.03, h * 0.05, w * 0.94, h * 0.66, h * 0.16);
    c.fill();
    c.stroke();
    poly(c, [[w * 0.2, h * 0.66], [w * 0.14, h * 0.95], [w * 0.36, h * 0.66]], { fill: '#F2EDE4' });
    c.beginPath();
    c.moveTo(w * 0.2, h * 0.7);
    c.lineTo(w * 0.14, h * 0.95);
    c.lineTo(w * 0.36, h * 0.71);
    c.stroke();
    text(c, str, { x: w / 2, y: sub ? h * 0.28 : h * 0.38, size: h * 0.2, font: 'syne', weight: 800, fill: '#1A1A1E', maxWidth: w * 0.86 });
    if (sub) text(c, sub, { x: w / 2, y: h * 0.52, size: h * 0.16, font: 'syne', weight: 700, fill: '#1A1A1E', maxWidth: w * 0.86 });
  };

const drawFocus: Draw = (c, w, h) => {
  glow(c, '#6EC6FF', 18, () => {
    poly(c, [[w * 0.5, h * 0.12], [w * 0.9, h * 0.84], [w * 0.1, h * 0.84]], { stroke: '#BFE6FF', lineWidth: w * 0.07 });
    ell(c, w * 0.5, h * 0.6, w * 0.08, w * 0.08, '#6EC6FF');
  });
};

/** Sniper scope reticle (turian blue), with a range readout. */
const drawReticle: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  glow(c, '#6EB8FF', 10, () => {
    c.strokeStyle = '#BFE0FF';
    c.lineWidth = w * 0.01;
    c.beginPath();
    c.arc(cx, cy, w * 0.4, 0, TAU);
    c.stroke();
    c.lineWidth = w * 0.006;
    c.beginPath();
    c.arc(cx, cy, w * 0.12, 0, TAU);
    c.stroke();
    c.beginPath();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      c.moveTo(cx + dx * w * 0.16, cy + dy * w * 0.16);
      c.lineTo(cx + dx * w * 0.44, cy + dy * w * 0.44);
    }
    c.stroke();
    for (let i = 1; i <= 4; i++) {
      c.beginPath();
      c.moveTo(cx - w * 0.02, cy + i * w * 0.06);
      c.lineTo(cx + w * 0.02, cy + i * w * 0.06);
      c.stroke();
    }
  });
  ell(c, cx, cy, w * 0.008, w * 0.008, '#E0483B');
  text(c, '1.4 km', { x: cx + w * 0.3, y: cy - w * 0.3, size: w * 0.05, font: 'mono', fill: '#BFE0FF' });
};

/** A single white lily (The Boss's field of flowers). */
const drawLily: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    c.save();
    c.translate(cx + Math.cos(a) * w * 0.16, cy + Math.sin(a) * h * 0.16);
    c.rotate(a + Math.PI / 2);
    c.fillStyle = i % 2 ? '#FFFFFF' : '#ECE8DC';
    c.strokeStyle = '#B8B4A8';
    c.lineWidth = 2;
    c.beginPath();
    c.ellipse(0, 0, w * 0.09, h * 0.22, 0, 0, TAU);
    c.fill();
    c.stroke();
    c.restore();
  }
  radial(c, cx, cy, w * 0.08, [[0, '#FFF2B0'], [1, 'rgba(230,200,90,0)']]);
};

const drawInfinity: Draw = (c, w, h) => glow(c, '#FFFFFF', 14, () => text(c, '∞', { x: w / 2, y: h * 0.52, size: h * 0.9, font: 'serif', weight: 700, fill: '#ECE8DC' }));

/* ── the set ─────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Gen Asagiri — the mentalist fans a deck between his fingers, pick a card... the front one flips over: it's cola.
  'gen-asagiri': (s) => {
    const g = rig(s, s.p(0.95, -0.15, 0.35), 1.5);
    const back = canvasTex(s, drawCardBack, 128, 1.4);
    const cards = planes(s, back, 5, 0.26, { aspect: 1.4, blend: 'alpha', opacity: 0, parent: g });
    const face = canvasTex(s, drawCardBack, 128, 1.4);
    cards.forEach((cd, i) => {
      cd.mesh.position.y = 0.16;
      cd.obj.position.z = i * 0.004;
      s.tl.set(cd.mat, { opacity: 1 }, 0);
      s.tl.fromTo(cd.obj.rotation, { z: 0 }, { z: 0.55 - i * 0.275, duration: 0.18, ease: 'back.out(2)', immediateRender: false }, 0.02);
    });
    const front = cards[2]!;
    front.obj.position.z = 0.03;
    front.mat.map = face;
    s.at(0.02, () => s.fx.sfx('card_whoosh', { volume: 0.26, rate: 1.7 }));
    s.tl.to(front.obj.position, { y: 0.12, duration: 0.12, ease: 'power2.out' }, 0.22);
    s.tl.to(front.mesh.rotation, { y: Math.PI / 2, duration: 0.08, ease: 'power2.in' }, 0.3);
    s.at(0.38, () => {
      redraw(face, drawColaCard);
      s.fx.sfx('card_inspect_flip', { volume: 0.34, rate: 1.1 });
    });
    s.tl.to(front.mesh.rotation, { y: 0, duration: 0.1, ease: 'power2.out' }, 0.38);
    s.at(0.44, () => glint(s, worldOf(front.mesh, 0.1, 0.18, 0.02), { size: 0.3 }));
    s.drop(g, 0.95, 0.18);
  },

  // Loid Forger — a stranger's face peels off and flutters away (it was latex all along), and Twilight's suppressed
  // pistol coughs once on the other side.
  'loid-forger': (s) => {
    const m = sprite(s, { draw: drawMask, w: 0.62, aspect: 1.15, px: 256, at: s.p(-0.92, 0.35, 0.35), blend: 'alpha', opacity: 0 });
    s.tl.set(m.mat, { opacity: 1 }, 0);
    popIn(s, m.obj, 0, 0.12, 1, 'power3.out');
    s.tl.to(m.mesh.rotation, { x: -1.1, z: 0.5, duration: 0.3, ease: 'power2.in' }, 0.16);
    const off = s.p(-1.5, 1.0, 0.1);
    s.tl.to(m.obj.position, { x: off.x, y: off.y, z: off.z, duration: 0.42, ease: 'power2.in' }, 0.18);
    s.tl.to(m.mat, { opacity: 0, duration: 0.18 }, 0.42);
    s.at(0.16, () => s.fx.sfx('card_whoosh', { volume: 0.26, rate: 1.5 }));
    s.drop(m.obj, 0.62, 0.02);

    const g = rig(s, s.p(0.95, 0.05, 0.35), 2.3);
    const gun = s.fx.add(new THREE.Group(), g);
    const black = solidMat(s, '#3A4048', { metal: 0.85, rough: 0.3, emissive: '#22364A', emissiveIntensity: 0.6 });
    prop(s, new THREE.BoxGeometry(0.2, 0.05, 0.035), black, [0, 0, 0], gun);
    prop(s, new THREE.BoxGeometry(0.05, 0.11, 0.032), solidMat(s, '#2A2420', { metal: 0.2, rough: 0.7 }), [-0.07, -0.07, 0], gun).rotation.z = -0.2;
    prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.2, 12), solidMat(s, '#3A3E44', { metal: 0.9, rough: 0.3 }), [0.2, 0.005, 0], gun).rotation.z = Math.PI / 2;
    gun.rotation.z = 0.2;
    popIn(s, g, 0.18, 0.14, 2.3);
    s.at(0.42, () => {
      const mz = worldOf(gun, 0.31, 0.005, 0);
      glint(s, mz, { color: '#E6C76A', size: 0.2, life: 0.1 });
      smoke(s, mz, { color: ['#B8B4AC', '#8C877F'], count: 3, spread: 0.03, size: [0.08, 0.14] });
      s.fx.sfx('ui_click', { volume: 0.4, rate: 0.55 });
    });
    s.tl.to(gun.rotation, { z: 0.42, duration: 0.05, ease: 'power3.out' }, 0.42);
    s.tl.to(gun.rotation, { z: 0.2, duration: 0.2, ease: 'power2.inOut' }, 0.47);
    const casing = prop(s, new THREE.CylinderGeometry(0.009, 0.009, 0.03, 8), solidMat(s, '#D2A548', { metal: 0.95, rough: 0.25 }));
    fly(s, casing, { from: s.p(0.95, 0.1, 0.36), to: floorPt(s, 1.2, 0.4, 0.02), t: 0.44, dur: 0.36, arc: 0.25, spin: [12, 2, 8] });
    s.drop(casing, 0.95, 0.12);
    s.drop(g, 0.92, 0.18);
  },

  // Ban — the Fox Sin of Greed flares on his shoulder, his three-section staff whirls, and «SNATCH!»: a glint is pinched
  // off every slab on the table and flies into his hand.
  ban: (s) => {
    emblem(s, drawFox, { t: 0, at: s.p(-0.95, 0.5, 0.25), w: 0.48, px: 256, blend: 'alpha', hold: 0.5, pop: 0.16 });
    const g = rig(s, s.p(0.95, 0.0, 0.3), 2);
    const staff = s.fx.add(new THREE.Group(), g);
    const red = solidMat(s, '#B3262B', { metal: 0.4, rough: 0.4 });
    const band = solidMat(s, '#E6E6E6', { metal: 0.8, rough: 0.3 });
    for (let i = 0; i < 3; i++) {
      const seg = prop(s, new THREE.CylinderGeometry(0.014, 0.014, 0.2, 8), red, [(i - 1) * 0.22, 0, 0], staff);
      seg.rotation.z = Math.PI / 2 + (i - 1) * 0.25;
      prop(s, new THREE.CylinderGeometry(0.017, 0.017, 0.025, 8), band, [(i - 1) * 0.22 + 0.09, 0, 0], staff).rotation.z = Math.PI / 2;
    }
    popIn(s, g, 0, 0.1, 2);
    s.tl.to(staff.rotation, { z: -TAU * 2.2, duration: 0.5, ease: 'power2.out' }, 0);
    s.at(0.02, () => s.fx.sfx('card_whoosh', { volume: 0.28, rate: 1.1 }));
    const hand = s.p(0.9, 0.05, 0.35);
    const wp = new THREE.Vector3();
    s.ctx.tableSlabs.slice(0, 6).forEach((sl, i) => {
      sl.group.getWorldPosition(wp);
      const from = wp.clone().setY(wp.y + 0.12);
      const o = prop(s, new THREE.OctahedronGeometry(0.035), glowMat(s, '#FFE7A0', { intensity: 3 }).material);
      o.visible = false;
      s.at(0.3 + i * 0.03, () => glint(s, from, { color: '#FFE7A0', size: 0.22, life: 0.2 }));
      fly(s, o, { from, to: hand, t: 0.32 + i * 0.03, dur: 0.24, arc: 0.3, ease: 'power2.in', spin: [6, 6, 0], trail: { color: '#FF6A50', width: 0.02, length: 8, intensity: 1.4 }, onArrive: () => (o.visible = false) });
      s.drop(o, 0.6 + i * 0.03, 0.02);
    });
    s.at(0.58, () => {
      sparks(s, hand, { color: ['#FFE7A0', '#B3262B'], count: 12, speed: [1, 3] });
      s.fx.sfx('mythic_coin', { volume: 0.3, rate: 1.3 });
    });
    word(s, 'SNATCH!', { t: 0.56, w: 0.95, where: 'above', fill: '#E6E6E6', stroke: '#B3262B', skew: -0.15, hold: 0.36 });
    s.drop(g, 0.92, 0.15);
  },

  // Altaïr — the Apple of Eden rises from the stone, gold light pulsing in its seams, and the hidden blade snaps out of
  // his bracer with a single clean «snikt».
  altair: (s) => {
    const apple = s.fx.add(new THREE.Group());
    const gold = solidMat(s, '#C9A44C', { metal: 0.95, rough: 0.2, emissive: '#7A5A10', emissiveIntensity: 0.6 });
    prop(s, new THREE.SphereGeometry(0.12, 24, 16), gold, undefined, apple);
    const seam = glowMat(s, '#FFE7A0', { intensity: 2.6 });
    for (let i = 0; i < 3; i++) prop(s, new THREE.TorusGeometry(0.123, 0.005, 6, 40), seam.material, undefined, apple).rotation.set(i * 1.05, i * 0.7, 0);
    const from = floorPt(s, -0.85, 0.42, 0.1);
    const up = s.p(-0.88, 0.25, 0.35);
    apple.position.copy(from);
    popIn(s, apple, 0, 0.16, 1.8);
    s.tl.to(apple.position, { x: up.x, y: up.y, z: up.z, duration: 0.3, ease: 'power2.out' }, 0);
    s.tl.to(apple.rotation, { y: TAU, duration: 0.9, ease: 'none' }, 0);
    s.tl.to(seam.intensity, { value: 5, duration: 0.1, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.2);
    s.at(0.24, () => {
      s.fx.shockwave(up, { color: '#FFE7A0', radius: 0.9, duration: 0.4, facing: 'camera', intensity: 2, thickness: 0.03 });
      s.fx.light(up, { color: '#FFD070', intensity: 9, duration: 0.6 });
      motes(s, up, { color: ['#FFE7A0', '#FFFFFF'], count: 14, spread: 0.3 });
      s.fx.sfx('rarity_epic', { volume: 0.26, rate: 1.4 });
    });
    s.drop(apple, 0.9, 0.2);

    const g = rig(s, s.p(0.66, -0.32, 0.4), 2.3);
    prop(s, new THREE.BoxGeometry(0.16, 0.05, 0.05), solidMat(s, '#6A4A2E', { metal: 0.2, rough: 0.7 }), [-0.08, 0, 0], g);
    const blade = prop(s, bladeGeo(0.2, 0.022), solidMat(s, '#E6E8EC', { metal: 1, rough: 0.12 }), [0, 0.005, 0.03], g);
    blade.scale.x = 0.001;
    g.rotation.z += 0.25;
    popIn(s, g, 0.3, 0.1, 2.3);
    s.tl.to(blade.scale, { x: 1, duration: 0.05, ease: 'power4.out' }, 0.42);
    s.at(0.44, () => {
      glint(s, worldOf(blade, 0.2, 0, 0.01), { size: 0.34 });
      s.fx.sfx('mythic_sword_draw', { volume: 0.3, rate: 1.9 });
      flakes(s, s.p(0.5, 0.9, 0.2), { shape: 'feather', color: ['#FFFFFF', '#E9E4D6'], count: 4, spread: 0.2, dir: [0, -1, 0], speed: [0.1, 0.3], gravity: 0.4, size: [0.06, 0.09] });
    });
    s.drop(g, 0.95, 0.18);
  },

  // Niko Bellic — his old phone buzzes on the stone: it's Roman. «Cugino! Andiamo a bowling?»
  'niko-bellic': (s) => {
    const g = rig(s, s.p(-0.92, 0.0, 0.35), 2.4);
    const phone = s.fx.add(new THREE.Group(), g);
    prop(s, new THREE.BoxGeometry(0.12, 0.24, 0.025), solidMat(s, '#2A2C30', { metal: 0.4, rough: 0.5 }), [0, 0, 0], phone);
    const [scr] = planes(s, canvasTex(s, drawCall, 128, 1.1), 1, 0.095, { aspect: 1.1, blend: 'alpha', parent: phone });
    scr.obj.position.set(0, 0.04, 0.0135);
    for (let i = 0; i < 4; i++) prop(s, new THREE.BoxGeometry(0.022, 0.012, 0.004), solidMat(s, '#9EA3A8', { metal: 0.6, rough: 0.4 }), [-0.03 + (i % 2) * 0.06, -0.05 - Math.floor(i / 2) * 0.03, 0.013], phone);
    phone.rotation.z = -0.15;
    popIn(s, g, 0, 0.14, 2.4);
    s.tl.to(phone.rotation, { z: 0.0, duration: 0.03, yoyo: true, repeat: 9, ease: 'none' }, 0.1);
    s.at(0.1, () => {
      s.fx.sfx('stat_tick', { volume: 0.34, rate: 1.6 });
      s.fx.light(s.p(-0.9, 0.05, 0.5), { color: '#9EC8A0', intensity: 4, duration: 0.6 });
    });
    const b = sprite(s, { draw: bubble('Cugino!', 'Andiamo a bowling?'), w: 1.35, aspect: 0.45, px: 384, at: s.p(-0.75, 0.82, 0.3), blend: 'alpha', opacity: 0 });
    s.tl.set(b.mat, { opacity: 1 }, 0.2);
    popIn(s, b.obj, 0.2, 0.16);
    s.drop(b.obj, 0.86, 0.18);
    s.drop(g, 0.92, 0.15);
  },

  // Thanatos — an hourglass turns over beside him and the sand starts to run, then his scythe reaps a silver arc.
  thanatos: (s) => {
    const g = rig(s, s.p(-0.95, 0.1, 0.3), 2.3);
    const hg = s.fx.add(new THREE.Group(), g);
    const gold = solidMat(s, '#D4A537', { metal: 0.95, rough: 0.25 });
    const glass = solidMat(s, '#DDEBF2', { metal: 0.1, rough: 0.05, opacity: 0.4 });
    for (const sy of [-1, 1]) {
      prop(s, new THREE.CylinderGeometry(0.09, 0.09, 0.02, 20), gold, [0, sy * 0.15, 0], hg);
      prop(s, new THREE.ConeGeometry(0.075, 0.13, 20, 1, true), glass, [0, sy * 0.075, 0], hg).rotation.x = sy > 0 ? Math.PI : 0;
    }
    for (const sx of [-1, 1]) prop(s, new THREE.CylinderGeometry(0.008, 0.008, 0.3, 6), gold, [sx * 0.075, 0, 0], hg);
    const sand = solidMat(s, '#E8D08A', { metal: 0, rough: 0.9, emissive: '#5A4A1A' });
    const top = prop(s, new THREE.ConeGeometry(0.05, 0.06, 16), sand, [0, 0.1, 0], hg);
    top.rotation.x = Math.PI;
    const bot = prop(s, new THREE.ConeGeometry(0.06, 0.05, 16), sand, [0, -0.115, 0], hg);
    bot.scale.setScalar(0.2);
    popIn(s, g, 0, 0.14, 2.3);
    s.tl.fromTo(hg.rotation, { z: Math.PI }, { z: 0, duration: 0.22, ease: 'back.out(1.6)', immediateRender: false }, 0.04);
    s.tl.to(top.scale, { x: 0.3, y: 0.3, z: 0.3, duration: 0.55, ease: 'none' }, 0.26);
    s.tl.to(bot.scale, { x: 1, y: 1, z: 1, duration: 0.55, ease: 'none' }, 0.26);
    s.at(0.04, () => s.fx.sfx('mythic_timestop', { volume: 0.24, rate: 1.5 }));
    s.drop(g, 0.95, 0.18);

    const sg = rig(s, s.p(0.86, 0.24, -0.13), 1.5);
    const scythe = s.fx.add(new THREE.Group(), sg);
    prop(s, new THREE.CylinderGeometry(0.012, 0.012, 0.8, 8), solidMat(s, '#2A2E36', { metal: 0.6, rough: 0.4 }), [0, -0.2, 0], scythe);
    const curve: Pt[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * 1.2;
      curve.push([-Math.sin(a) * 0.36, 0.2 - (1 - Math.cos(a)) * 0.2]);
    }
    for (let i = 10; i >= 0; i--) {
      const a = (i / 10) * 1.2;
      curve.push([-Math.sin(a) * 0.3, 0.17 - (1 - Math.cos(a)) * 0.13 - 0.02 * (1 - i / 10)]);
    }
    prop(s, shapeGeo(curve, 0.008), solidMat(s, '#B8C2CC', { metal: 1, rough: 0.15, emissive: '#3A4250' }), [-0.16, 0.12, 0], scythe);
    scythe.rotation.z = -1.0;
    popIn(s, sg, 0.28, 0.08, 1.5);
    s.tl.to(scythe.rotation, { z: 1.2, duration: 0.16, ease: 'power3.inOut' }, 0.34);
    s.at(0.36, () => {
      s.fx.slash(s.p(0.63, 0.16, -0.18), { color: '#E4ECF4', angle: 2.6, length: 1.67, width: 0.048, duration: 0.22, intensity: 2.6, facing: 'camera', curve: 0.5 });
      s.fx.sfx('vfx_slash', { volume: 0.34, rate: 1.1 });
    });
    s.drop(sg, 0.85, 0.18);
  },

  // Sylens — his Focus lights at his temple and a holographic scan line sweeps the slab top to bottom: data, always data.
  sylens: (s) => {
    emblem(s, drawFocus, { t: 0, at: s.p(0.62, 0.6, 0.25), w: 0.26, px: 128, blend: 'add', hold: 0.6, pop: 0.12 });
    s.at(0.02, () => s.fx.sfx('synergy_link', { volume: 0.26, rate: 1.7 }));
    const g = rig(s, s.p(0, 0.85, 0.12));
    const h = glowMat(s, '#6EC6FF', { intensity: 2.4, opacity: 0 });
    prop(s, new THREE.PlaneGeometry(1.25, 0.018), h.material, undefined, g);
    const band = glowMat(s, '#6EC6FF', { intensity: 0.6, opacity: 0 });
    prop(s, new THREE.PlaneGeometry(1.25, 0.16), band.material, [0, 0.08, -0.002], g);
    s.tl.to(h.opacity, { value: 1, duration: 0.05 }, 0.1);
    s.tl.to(band.opacity, { value: 0.35, duration: 0.05 }, 0.1);
    const end = s.p(0, -0.85, 0.12);
    s.tl.to(g.position, { x: end.x, y: end.y, z: end.z, duration: 0.42, ease: 'power1.inOut' }, 0.12);
    s.drop(g, 0.56, 0.12);
    s.at(0.2, () => motes(s, s.p(0, 0.3, 0.15), { shape: 'square', color: ['#6EC6FF', '#BFE6FF'], count: 14, spread: [0.6, 0.6, 0.05] }));
    word(s, 'ANALISI COMPLETA', { t: 0.56, w: 1.05, at: s.p(0, -1.02, 0.3), font: 'mono', fill: '#BFE6FF', hold: 0.32, aspect: 0.14 });
  },

  // Garrus — the scope tightens on its target, «Calibrazioni...», and one round goes downrange.
  'garrus-vakarian': (s) => {
    const tgt = floorPt(s, 0.85, 0.45, 0.12);
    const r = sprite(s, { draw: drawReticle, w: 1.8, px: 384, at: tgt, blend: 'add', opacity: 0 });
    s.tl.to(r.mat, { opacity: 0.95, duration: 0.08 }, 0);
    s.tl.fromTo(r.obj.scale, { x: 1.6, y: 1.6, z: 1.6 }, { x: 0.5, y: 0.5, z: 0.5, duration: 0.3, ease: 'power3.out', immediateRender: false }, 0);
    s.tl.to(r.mesh.rotation, { z: 0.6, duration: 0.3, ease: 'power3.out' }, 0);
    s.at(0.3, () => s.fx.sfx('ui_click', { volume: 0.34, rate: 0.8 }));
    s.drop(r.obj, 0.66, 0.15);
    word(s, 'Calibrazioni...', { t: 0.08, w: 0.9, at: s.p(0.95, 0.78, 0.2), font: 'mono', fill: '#BFE0FF', hold: 0.5, aspect: 0.16 });
    s.at(0.44, () => {
      streaks(s, s.p(-1.6, 1.0, 0.2), tgt.clone().sub(s.p(-1.6, 1.0, 0.2)).normalize(), { count: 4, spread: 0.02, color: ['#BFE0FF', '#FFFFFF'], speed: [16, 22] });
      sparks(s, tgt, { color: ['#BFE0FF', '#E0483B'], count: 18, speed: [1.5, 4] });
      s.fx.shockwave(tgt, { color: '#6EB8FF', radius: 0.4, duration: 0.25, facing: 'y', intensity: 2.2, thickness: 0.1 });
      s.fx.sfx('clash_hit', { volume: 0.32, rate: 1.8 });
    });
  },

  // The Boss — white flowers bloom over the stone and petals spin up round her; the Patriot fires its endless burst under
  // a glowing «∞»... and one petal, at the end, is red.
  'the-boss': (s) => {
    const lilies = planes(s, canvasTex(s, drawLily, 128), 7, 0.42, { blend: 'alpha', billboard: false, renderOrder: 19 });
    const yaw = Math.atan2(s.toCam.x, s.toCam.z);
    lilies.forEach((l, i) => {
      const a = i * 2.3 + 0.4;
      const rr = 0.5 + (i / lilies.length) * 0.55;
      floorPt(s, Math.cos(a) * rr, Math.sin(a) * rr * 0.7 + 0.1, 0.05 + i * 0.002, l.obj.position);
      l.obj.rotation.set(-0.75, yaw, 0, 'YXZ');
      popIn(s, l.obj, 0.02 + i * 0.03, 0.2, 0.9 + s.rng() * 0.4, 'back.out(2)');
      s.drop(l.obj, 0.95, 0.2);
    });
    s.at(0.02, () => {
      flakes(s, floorPt(s, 0, 0.2, 0.2), { shape: 'feather', color: ['#FFFFFF', '#ECE8DC'], count: 26, spread: [1.1, 0.1, 0.5], dir: [0, 1, 0], cone: 0.5, speed: [0.6, 1.6], gravity: 0.3, size: [0.04, 0.07] });
      s.fx.sfx('mythic_wings', { volume: 0.2, rate: 1.3 });
    });

    const g = rig(s, s.p(-0.95, -0.05, 0.35), 2.3);
    const gun = s.fx.add(new THREE.Group(), g);
    const black = solidMat(s, '#4A4E56', { metal: 0.8, rough: 0.35, emissive: '#2A2C34', emissiveIntensity: 0.8 });
    prop(s, new THREE.BoxGeometry(0.26, 0.06, 0.04), black, [0, 0, 0], gun);
    prop(s, new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), black, [0.2, 0.01, 0], gun).rotation.z = Math.PI / 2;
    prop(s, new THREE.BoxGeometry(0.035, 0.1, 0.03), black, [0.0, -0.07, 0], gun).rotation.z = 0.15;
    prop(s, new THREE.BoxGeometry(0.04, 0.08, 0.03), black, [-0.1, -0.05, 0], gun).rotation.z = -0.3;
    prop(s, new THREE.BoxGeometry(0.06, 0.02, 0.045), solidMat(s, '#ECE8DC', { metal: 0, rough: 0.9 }), [-0.12, 0.035, 0], gun);
    gun.scale.x = -1;
    popIn(s, g, 0.12, 0.12, 2.3);
    emblem(s, drawInfinity, { t: 0.2, at: s.p(-0.95, 0.42, 0.3), w: 0.42, px: 128, blend: 'add', hold: 0.42, pop: 0.14 });
    const dir = s.right.clone().negate();
    for (let i = 0; i < 9; i++) {
      s.at(0.22 + i * 0.045, () => {
        const mz = worldOf(gun, 0.29, 0.01, 0);
        glint(s, mz, { color: '#FFE2B0', size: 0.18, life: 0.07 });
        sparks(s, mz, { dir, cone: 0.25, count: 4, speed: [4, 8], color: ['#FFE2B0', '#FF7A3A'], gravity: 1 });
        streaks(s, mz, dir, { count: 1, spread: 0.01, color: ['#FFFFFF'] });
      });
    }
    s.tl.to(gun.position, { x: 0.015, duration: 0.022, yoyo: true, repeat: 17, ease: 'none' }, 0.22);
    s.at(0.22, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 2.1 }));
    s.drop(g, 0.92, 0.15);
    s.at(0.62, () => flakes(s, s.p(0.1, 0.9, 0.3), { shape: 'feather', color: '#B71C1C', count: 1, spread: 0.02, dir: [0, -1, 0], speed: [0.05, 0.15], gravity: 0.3, size: [0.07, 0.07], life: [0.6, 0.6] }));
  },
};

export default SET;
