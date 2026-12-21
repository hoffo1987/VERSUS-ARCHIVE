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
import { parts, propSound } from './miniature';
import { hand as makeHand } from './hand';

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

/** Ink over the curved latex. The eye cuts go through both sides. */
const drawMask: Draw = (c, w, h) => {
  c.save();
  c.scale(w / 300, h / 392);
  const base = c.createLinearGradient(0, 0, 300, 30);
  base.addColorStop(0, '#9E745A');
  base.addColorStop(0.52, '#FFDDAD');
  base.addColorStop(1, '#B38964');
  c.fillStyle = base;
  c.fillRect(0, 0, 300, 392);
  const ink = (d: string, color: string) => {
    c.fillStyle = color;
    c.fill(new Path2D(d));
  };
  ink('M0 0H300V144L263 173L254 94L215 71Q162 106 88 76L47 105L36 168L0 134Z', '#2C3036');
  ink('M37 73Q62 12 243 37Q211 49 185 63Q144 41 37 73Z', '#58636A');
  ink('M117 231Q152 249 182 229L157 244L126 241Z', '#926455');
  ink('M92 289Q126 279 150 286Q168 278 208 289Q173 298 151 296Q123 298 92 289Z', '#6C4132');
  ink('M124 310Q152 318 176 308L157 324L142 322Z', '#B58462');
  for (const sign of [-1, 1]) {
    c.save();
    c.translate(150, 0);
    c.scale(sign, 1);
    ink('M21 136L84 111L116 135L92 129L33 152Z', '#302C2C');
    ink('M20 171Q61 143 109 155L117 177L73 201L33 191Z', '#AF7D60');
    ink('M43 198L105 184L77 201Z', '#815849');
    ink('M34 222L91 275L108 314L68 264Z', '#B58462');
    ink('M0 249L34 241Q81 255 93 284Q51 266 1 270Z', '#3B3030');
    ink('M103 89L146 77L127 128L123 105Z', '#CAC2B8');
    c.globalCompositeOperation = 'destination-out';
    ink('M29 173Q63 149 101 164Q90 187 35 186Z', '#000');
    c.restore();
  }
  c.restore();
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
    // The chin peels first. The displacement front travels up to the hairline,
    // releasing the disguise from the moving portrait one row at a time.
    const cols = 30, rows = 36;
    const latex = s.fx.track(new THREE.PlaneGeometry(1, 1, cols, rows));
    const pos = latex.getAttribute('position') as THREE.BufferAttribute;
    pos.setUsage(THREE.DynamicDrawUsage);
    const paint = canvasTex(s, drawMask, 384, 1.307);
    const face = solidMat(s, '#FFEEDC', { metal: 0.024, rough: 0.67, emissive: '#FDECD5', emissiveIntensity: 0.512 });
    face.map = face.emissiveMap = paint;
    face.side = THREE.FrontSide;
    face.transparent = false;
    face.alphaTest = 0.464;
    const reverse = solidMat(s, '#C7B5A2', { metal: 0.03, rough: 0.9, emissive: '#A6988B', emissiveIntensity: 0.453 });
    reverse.map = paint;
    reverse.side = THREE.BackSide;
    reverse.transparent = false;
    reverse.alphaTest = 0.46;
    const mask = rig(s);
    for (const side of [face, reverse]) {
      const film = new THREE.Mesh(latex, side);
      film.frustumCulled = false;
      mask.add(film);
    }
    const progress = { t: 0 };
    const contact = new THREE.Vector3();
    const exit = s.p(s.fit(-1.42, -1.032), 1.135, 0.105);
    const curve = new THREE.Vector3();
    const shape = Array.from({ length: pos.count }, (_, k) => {
      const u = (k % (cols + 1)) * 2 / cols - 1, v = Math.floor(k / (cols + 1)) / rows;
      const jaw = 1 - 0.463 * Math.max(0, (v - 0.572) * 2.337);
      const width = Math.pow(Math.max(0.002, Math.sin(Math.PI * v)), 0.285);
      const ridge = Math.exp(-u * u * 44 - (v - 0.552) ** 2 * 39);
      const cheek = Math.exp(-((Math.abs(u) - 0.473) ** 2) * 18 - (v - 0.58) ** 2 * 64);
      const socket = Math.exp(-((Math.abs(u) - 0.398) ** 2) * 17 - (v - 0.43) ** 2 * 148);
      const z = (1 - 0.866 * u * u) * width * 0.148 + 0.119 * ridge + 0.037 * cheek - 0.044 * socket;
      return { x: 0.307 * jaw * width * u, y: (0.50 - v) * 0.826, z, u, v };
    });
    const fold = () => {
      const t = progress.t;
      s.onSlab(0, 0.069, 0.116, contact);
      s.p(s.fit(-0.967, -0.842), 0.245, 0.294, curve);
      mask.position.copy(contact).lerp(curve, THREE.MathUtils.smoothstep(t, 0.035, 0.417));
      mask.position.lerp(exit, THREE.MathUtils.smoothstep(t, 0.627, 1));
      for (let k = 0; k < shape.length; k++) {
        const { x, y, z, u, v } = shape[k]!;
        const released = THREE.MathUtils.smoothstep(t * 3.21 + 0.139 * u, 1 - v, 1.546 - v);
        const wave = 0.064 * Math.sin(22.457 * t + v * 8 + u) * v;
        const bend = Math.sin(Math.PI * released);
        pos.setXYZ(k, x - 0.197 * bend + wave * released, y + 0.139 * bend * v, z + bend * v * 0.185 + 0.062 * released * Math.sin(5.43 * u + 15.33 * t));
      }
      pos.needsUpdate = true;
      latex.computeVertexNormals();
    };
    fold();
    popIn(s, mask, 0, 0.072, s.fit(1.09, 0.932), 'power2.out');
    s.tl.to(progress, { t: 1, duration: 0.726, ease: 'none', onUpdate: fold }, 0.017);
    mask.rotateY(0.089);
    s.tl.to(mask.rotation, { y: 0.421, x: -0.283, z: 0.247, duration: 0.301, ease: 'sine.inOut' }, 0.033);
    s.tl.to(mask.rotation, { y: 1.991, x: -0.972, z: 1.812, duration: 0.321, ease: 'power1.in' }, 0.366);
    s.at(0.16, () => s.fx.sfx('card_whoosh', { volume: 0.26, rate: 1.5 }));
    s.drop(mask, 0.608, 0.15);

    const grip = s.fit(0.973, 0.789);
    const size = s.fit(2.818, 1.736);
    const g = rig(s, s.p(grip, -0.003, 0.272), size);
    const gun = s.fx.add(new THREE.Group(), g);
    const black = solidMat(s, '#3A4048', { metal: 0.85, rough: 0.3, emissive: '#22364A', emissiveIntensity: 0.6 });
    const slide = new THREE.Group();
    gun.add(slide);
    prop(s, new THREE.BoxGeometry(0.2, 0.05, 0.035), black, [0, 0, 0], slide);
    const metal = parts(s, gun);
    const edge = '*#8A99AF', ebony = '*#232732';
    metal.box(edge, [0.002, 0.019, 0.018], [0.19, 0.006, 0.004], slide);
    metal.box(ebony, [-0.008, -0.027, 0], [0.17, 0.026, 0.032]);
    metal.box('*#C3A06B', [-0.009, 0.009, 0.018], [0.04, 0.014, 0.003], slide);
    metal.box(edge, [0.087, 0.029, 0], [0.016, 0.012, 0.005], slide);
    for (let i = 0; i < 6; i++)
      metal.box(edge, [-0.092 + i * 0.008, 0, 0.019], [0.003, 0.031, 0.003], slide).rotation.z = -0.182;
    metal.ring(edge, [-0.007, -0.045, 0], 0.025, 0.004).scale.x = 1.343;
    metal.rod(ebony, [-0.017, -0.031, 0], [-0.009, -0.053, 0.002], 0.006, 0.003);
    for (let i = 0; i < 4; i++)
      metal.rod(i === 0 || i === 3 ? edge : ebony, [0.103 + i * 0.062, 0.005, 0], [0.112 + i * 0.062, 0.005, 0], 0.021);
    metal.box('#784736', [-0.072, -0.076, 0.017], [0.041, 0.078, 0.012]).rotation.z = -0.2;
    for (let i = 0; i < 2; i++) metal.ball(edge, [-0.067 - 0.01 * i, -0.049 - 0.053 * i, 0.024], [0.005, 0.005, 0.003]);
    prop(s, new THREE.BoxGeometry(0.05, 0.11, 0.032), solidMat(s, '#2A2420', { metal: 0.2, rough: 0.7 }), [-0.07, -0.07, 0], gun).rotation.z = -0.2;
    prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.2, 12), solidMat(s, '#3A3E44', { metal: 0.9, rough: 0.3 }), [0.2, 0.005, 0], gun).rotation.z = Math.PI / 2;
    gun.rotation.z = -0.946;
    s.tl.to(gun.rotation, { z: 0.166, y: -0.113, duration: 0.189, ease: 'back.out(1.217)' }, 0.202);
    s.tl.to(slide.position, { x: -0.041, duration: 0.034, yoyo: true, repeat: 1, ease: 'power1.inOut' }, 0.418);
    popIn(s, g, 0.18, 0.14, size, 'power2.out');
    s.at(0.42, () => {
      const mz = worldOf(gun, 0.31, 0.005, 0);
      glint(s, mz, { color: '#E6C76A', size: 0.2, life: 0.1 });
      smoke(s, mz, { color: ['#B8B4AC', '#8C877F'], count: 3, spread: 0.03, size: [0.08, 0.14] });
      s.fx.sfx('ui_click', { volume: 0.4, rate: 0.55 });
    });
    s.tl.to(gun.rotation, { z: 0.42, duration: 0.05, ease: 'power3.out' }, 0.42);
    s.tl.to(gun.rotation, { z: 0.2, duration: 0.2, ease: 'power2.inOut' }, 0.47);
    const casing = prop(s, new THREE.CylinderGeometry(0.017, 0.017, 0.064, 9), solidMat(s, '#D2A548', { metal: 0.95, rough: 0.25 }));
    casing.visible = false;
    const eject = { t: 0 };
    const source = new THREE.Vector3();
    const stone = floorPt(s, grip + 0.061, 0.327, 0.037);
    s.at(0.446, () => {
      source.copy(worldOf(slide, -0.012, 0.033, 0.023));
      casing.position.copy(source);
      casing.visible = true;
    });
    s.tl.to(eject, { t: 1, ease: 'none', duration: 0.349, onUpdate() {
      const t = eject.t;
      casing.position.copy(source).lerp(stone, t).addScaledVector(s.up, 2.85 * t * (1 - t));
      casing.rotation.set(t * 9.785, 3.346 * t, t * 8.606);
    } }, 0.446);
    s.tl.to(casing.position, { y: stone.y + 0.081, duration: 0.071, repeat: 1, yoyo: true }, 0.795);
    s.drop(casing, 0.95, 0.12);
    s.drop(g, 0.92, 0.18);
  },

  // Ban — the Fox Sin of Greed flares on his shoulder, his three-section staff whirls, and «SNATCH!»: a glint is pinched
  // off every slab on the table and flies into his hand.
  ban: (s) => {
    emblem(s, drawFox, { t: 0, at: s.p(s.fit(-1.074, -0.902), 0.494, 0.117), w: s.fit(0.825, 0.674), px: 256, blend: 'alpha', hold: 0.5, pop: 0.16 });
    const cx = s.fit(1.093, 0.881);
    const g = rig(s, s.p(cx, 0.086, 0.171));
    const staff = new THREE.Group();
    g.add(staff);
    const m = parts(s, staff);
    const red = '*#C0242B', edge = '*#FAEBDC', seam = '*#633444';
    const segment = (base: THREE.Group) => {
      m.rod(red, [-0.189, 0, 0], [0.189, 0, 0], 0.041, 0.041, base);
      m.rod('#F87043', [-0.13, 0.023, 0.033], [0.128, 0.023, 0.033], 0.006, 0.006, base);
      for (const sign of [-1, 1]) {
        m.rod(seam, [sign * 0.105, 0, 0], [sign * 0.158, 0, 0], 0.046, 0.046, base);
        m.rod(edge, [sign * 0.143, 0, 0], [sign * 0.188, 0, 0], 0.052, 0.049, base);
        m.rod(edge, [sign * 0.094, 0, 0], [sign * 0.109, 0, 0], 0.046, 0.046, base);
      }
    };
    segment(staff);
    for (const sign of [-1, 1]) {
      const swivel = new THREE.Group();
      staff.add(swivel);
      swivel.position.x = sign * 0.19;
      const end = new THREE.Group();
      swivel.add(end);
      end.position.x = sign * 0.334;
      segment(end);
      for (let j = 0; j < 4; j++) {
        const link = m.ring(edge, [sign * (0.017 + j * 0.039), 0, 0], 0.024, 0.006, swivel);
        link.rotation.x = j % 2 ? 1.026 : 0.177;
        link.scale.y = 0.783;
      }
      swivel.rotation.z = sign * 1.456;
      s.tl.to(swivel.rotation, { z: 0.257, y: -sign * 0.347, duration: 0.096, ease: 'power1.in' }, 0.046);
      s.tl.to(swivel.rotation, { z: -0.472, y: sign * 0.671, duration: 0.111, yoyo: true, repeat: 1 }, 0.155);
      s.tl.to(swivel.rotation, { z: sign * 1.849, y: -sign * 0.658, duration: 0.18, ease: 'sine.inOut' }, 0.377);
      const cap = m.ball(edge, [sign * 0.191, 0, 0], [0.043, 0.045, 0.045], end);
      s.at(0.296, () => glint(s, cap.getWorldPosition(new THREE.Vector3()), { color: '#FFD4A8', size: 0.232 }));
    }
    popIn(s, g, 0, 0.124, s.fit(1.219, 0.937), 'power2.out');
    staff.rotation.y = -0.496;
    s.tl.to(staff.rotation, { z: -TAU * 2.158, y: 0.439, duration: 0.519, ease: 'power1.inOut' }, 0);
    s.at(0.02, () => s.fx.sfx('card_whoosh', { volume: 0.28, rate: 1.1 }));
    s.drop(g, 0.441, 0.132);
    const hand = s.p(cx, 0.05, 0.243);
    const grip = rig(s, hand);
    const fox = makeHand(s, grip, '#E7B692', '#FFE1B7');
    const cuff = parts(s, fox.root);
    cuff.rod('#A51931', [0, -0.468, 0], [0, -0.171, 0], 0.177, 0.121);
    for (let i = 0; i < 3; i++)
      cuff.rod(i === 1 ? seam : edge, [0, -0.251 + 0.029 * i, 0], [0, -0.237 + 0.029 * i, 0], 0.137 - 0.004 * i);
    for (let k = 0; k < 8; k++) {
      const x = Math.cos(k * TAU / 8), z = Math.sin(k * TAU / 8);
      cuff.rod(edge, [x * 0.149, -0.293, z * 0.149], [x * 0.23, -0.277, z * 0.23], 0.032, 0.002);
    }
    fox.root.rotation.set(-0.419, -0.558, -0.482, 'ZXY');
    fox.pose(0.125, 0.202, 0.184);
    popIn(s, grip, 0.396, 0.129, s.fit(1.59, 1.298), 'power2.out');
    const steal = { t: 0 };
    s.tl.to(steal, { t: 1, duration: 0.167, ease: 'power2.in', onUpdate() {
      const t = steal.t;
      fox.pose([0.125 + t * 0.826, 0.125 + t * 0.814, 0.125 + t * 0.844, 0.125 + t * 0.855], 0.202 * (1 - t), 0.184 + t * 0.786);
      fox.root.rotation.set(-0.419 + t * 0.782, -0.558 + t * 0.812, -0.482 + t * 0.637, 'ZXY');
    } }, 0.533);
    s.drop(grip, 0.797, 0.143);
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
    s.at(0.694, () => glint(s, hand, { color: '#FFF7E4', size: 0.418 }));
  },

  // Altaïr — the Apple of Eden rises from the stone, gold light pulsing in its seams, and the hidden blade snaps out of
  // his bracer with a single clean «snikt».
  altair: (s) => {
    const apple = s.fx.add(new THREE.Group());
    const gold = solidMat(s, '#C9A44C', { metal: 0.95, rough: 0.2, emissive: '#7A5A10', emissiveIntensity: 0.6 });
    prop(s, new THREE.SphereGeometry(0.12, 24, 16), gold, undefined, apple);
    const seam = glowMat(s, '#FFE7A0', { intensity: 2.6 });
    for (let i = 0; i < 3; i++) prop(s, new THREE.TorusGeometry(0.123, 0.005, 6, 40), seam.material, undefined, apple).rotation.set(i * 1.05, i * 0.7, 0);
    const inlay = parts(s, apple);
    for (let k = 0; k < 8; k++) {
      const rail = new THREE.Group();
      apple.add(rail);
      rail.rotation.y = TAU * k / 8;
      const lat = k % 2 ? 0.484 : -0.421;
      const socket = new THREE.Group();
      rail.add(socket);
      socket.rotation.x = lat;
      inlay.ring('*#875626', [0, 0, 0.118], 0.031, 0.006, socket);
      inlay.ring('*#F7D479', [0, 0, 0.122], 0.023, 0.004, socket);
      inlay.ball(k % 2 ? '*#D4982F' : '+#FFF29B', [0, 0, 0.123], [0.016, 0.016, 0.006], socket);
      inlay.rod('*#B27839', [-0.017, 0.024, 0.118], [-0.017, 0.049, 0.109], 0.004, 0.004, socket);
      inlay.rod('+#FBD572', [-0.017, 0.049, 0.109], [0.037, 0.049, 0.105], 0.002, 0.002, socket);
    }
    const from = floorPt(s, -0.85, 0.42, 0.1);
    const up = s.p(s.fit(-1.047, -0.842), 0.251, 0.186);
    apple.position.copy(from);
    popIn(s, apple, 0, 0.16, s.fit(2.544, 2.141));
    s.tl.to(apple.position, { x: up.x, y: up.y, z: up.z, duration: 0.3, ease: 'power2.out' }, 0);
    s.tl.to(apple.rotation, { y: TAU, duration: 0.9, ease: 'none' }, 0);
    s.tl.to(seam.intensity, { value: 3.418, duration: 0.1, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.2);
    s.at(0.24, () => {
      s.fx.shockwave(up, { color: '#FFE7A0', radius: 0.9, duration: 0.4, facing: 'camera', intensity: 2, thickness: 0.03 });
      s.fx.light(up, { color: '#FFD070', intensity: 6.18, duration: 0.56 });
      motes(s, up, { color: ['#FFE7A0', '#FFFFFF'], count: 14, spread: 0.3 });
      s.fx.sfx('rarity_epic', { volume: 0.26, rate: 1.4 });
    });
    s.drop(apple, 0.9, 0.2);

    const g = rig(s, s.p(s.fit(1.026, 0.915), -0.241, 0.194));
    const arm = new THREE.Group();
    g.add(arm);
    const cuff = parts(s, arm);
    const leather = '#694730', iron = '*#666F73', steel = '*#D5E4E9';
    cuff.rod(leather, [-0.253, 0, 0], [-0.021, 0, 0], 0.097, 0.067).scale.z = 0.742;
    for (let j = 0; j < 3; j++) {
      const x = -0.218 + j * 0.086;
      cuff.rod(iron, [x, 0, 0], [x + 0.027, 0, 0], 0.102 - j * 0.012).scale.z = 0.812;
      for (const sign of [-1, 1]) cuff.ball(steel, [x + 0.014, sign * (0.067 - j * 0.007), 0.054], [0.008, 0.008, 0.008]);
    }
    cuff.cut('*#A6A9AA', [-0.13, 0, 0.084], [[-0.123, 0.061], [0.066, 0.049], [0.122, 0], [0.066, -0.049], [-0.123, -0.061]], 0.018);
    cuff.box('#23293C', [-0.092, 0, 0.094], [0.178, 0.051, 0.013]);
    for (const sign of [-1, 1])
      cuff.rod('*#DEC18C', [-0.208, 0.034 * sign, 0.097], [-0.001, 0.034 * sign, 0.097], 0.007);
    const carriage = cuff.box(iron, [-0.135, 0, 0.105], [0.151, 0.031, 0.008]);
    const bolt = cuff.box(steel, [-0.155, 0, 0.118], [0.017, 0.057, 0.011]);
    const blade = prop(s, bladeGeo(0.309, 0.037), solidMat(s, '#E6E8EC', { metal: 1, rough: 0.12, emissive: '#BDD8EC', emissiveIntensity: 0.61 }), [-0.012, 0, 0.118], arm);
    cuff.rod('+#DEE9FF', [0, 0.008, 0.005], [0.304, 0.006, 0.005], 0.003, 0.001, blade);
    blade.scale.x = 0.001;
    arm.rotation.set(0.679, 0.055, 0.421, 'ZXY');
    s.tl.to(arm.rotation, { z: 1.22, x: -0.141, duration: 0.142, ease: 'power2.out' }, 0.298);
    s.tl.to(carriage.position, { x: -0.058, duration: 0.071, ease: 'power3.out' }, 0.378);
    s.tl.to(bolt.position, { x: -0.013, duration: 0.061, ease: 'power2.out' }, 0.388);
    popIn(s, g, 0.251, 0.146, s.fit(2.736, 2.277), 'power3.out');
    s.tl.to(blade.scale, { x: 1, duration: 0.05, ease: 'power4.out' }, 0.42);
    s.at(0.468, () => {
      glint(s, worldOf(blade, 0.309, 0, 0.01), { size: 0.34 });
      s.fx.sfx('mythic_sword_draw', { volume: 0.3, rate: 1.9 });
      flakes(s, s.p(0.5, 0.9, 0.2), { shape: 'feather', color: ['#FFFFFF', '#E9E4D6'], count: 4, spread: 0.2, dir: [0, -1, 0], speed: [0.1, 0.3], gravity: 0.4, size: [0.06, 0.09] });
    });
    s.tl.to(arm.rotation, { z: 1.524, y: -0.379, duration: 0.209, ease: 'power2.out' }, 0.469);
    s.tl.to(blade.scale, { x: 0.002, duration: 0.064, ease: 'power1.in' }, 0.745);
    s.tl.to(bolt.position, { x: -0.151, duration: 0.057 }, 0.769);
    s.drop(g, 0.816, 0.153);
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
    const x = s.fit(-1.093, -0.886);
    const g = rig(s, s.p(x, 0.091, 0.155));
    const hg = new THREE.Group();
    g.add(hg);
    const m = parts(s, hg);
    const gold = '*#E1BE6B', bronze = '*#765329', ebony = '#221E30';
    const sand = '#EFC163';
    const glass = solidMat(s, '#BADFF2', { metal: 0.08, rough: 0.073, opacity: 0.227, emissive: '#7797B1', emissiveIntensity: 0.268 });
    glass.depthWrite = false;
    const profile = [[0.008, 0.003], [0.009, 0.027], [0.033, 0.071], [0.082, 0.139], [0.116, 0.192],
      [0.131, 0.243], [0.132, 0.274], [0.12, 0.306], [0.089, 0.323], [0.008, 0.329]];
    for (const sign of [-1, 1]) {
      const bell = new THREE.Group();
      hg.add(bell);
      bell.scale.y = sign;
      m.rod(ebony, [0, 0.325, 0], [0, 0.386, 0], 0.205, 0.207, bell);
      m.rod(gold, [0, 0.326, 0], [0, 0.339, 0], 0.211, 0.212, bell);
      m.rod(gold, [0, 0.372, 0], [0, 0.385, 0], 0.213, 0.209, bell);
      m.rod(bronze, [0, 0.385, 0], [0, 0.399, 0], 0.157, 0.132, bell);
      const globe = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 26);
      m.part(globe, glass, [0, 0, 0], bell);
      for (let k = 0; k < 4; k++) {
        const angle = k * Math.PI / 2 + 0.558;
        const x = Math.sin(angle) * 0.178, z = Math.cos(angle) * 0.178;
        m.rod(bronze, [x, 0, z], [x, 0.331, z], 0.014, 0.018, bell);
        m.rod(gold, [x, 0.216, z], [x, 0.317, z], 0.017, 0.024, bell);
        m.ball(gold, [x, 0.218, z], [0.026, 0.026, 0.026], bell);
        m.ball(gold, [x, 0.004, z], [0.024, 0.024, 0.024], bell);
      }
    }
    m.rod(gold, [0, -0.014, 0], [0, 0.014, 0], 0.026);
    const top = m.part(new THREE.CylinderGeometry(0.109, 0.003, 0.209, 24).translate(0, 0.1045, 0), sand, [0, 0.018, 0]);
    const pile = m.part(new THREE.ConeGeometry(0.122, 0.167, 24).translate(0, 0.0835, 0), sand, [0, -0.307, 0]);
    const pour = m.rod('+#FFE198', [0, -0.297, 0], [0, 0, 0], 0.004);
    pour.visible = false;
    pile.scale.setScalar(0.012);
    const flecks = Array.from({ length: 10 }, () => {
      const grain = m.ball('+#FFCD64', [0, 0, 0], [0.006, 0.009, 0.006]);
      grain.visible = false;
      return grain;
    });
    const timer = { t: 0 };
    hg.rotation.set(0.039, -0.426, Math.PI, 'ZXY');
    popIn(s, g, 0, 0.14, s.fit(1.462, 1.227), 'power2.out');
    s.tl.to(hg.rotation, { z: 0, duration: 0.223, ease: 'power2.inOut' }, 0.029);
    s.tl.to(hg.rotation, { y: 1.283, duration: 0.878, ease: 'sine.inOut' }, 0.016);
    // Linear flow in volume. Cube-root scaling keeps the top at the neck
    // and the accumulating lower cone fixed to its base.
    s.tl.to(timer, { t: 1, duration: 0.616, ease: 'none', onUpdate() {
      const flow = Math.min(1, timer.t / 0.867);
      const settled = Math.max(0, (timer.t - 0.133) / 0.867);
      const h = Math.cbrt(settled);
      top.scale.setScalar(Math.max(0.001, Math.cbrt(1 - flow)));
      pile.scale.setScalar(Math.max(0.001, h));
      const length = 0.303 - h * 0.167;
      const front = Math.min(1, timer.t / 0.133);
      const back = Math.max(0, (timer.t - 0.867) / 0.133);
      pour.visible = front > back;
      pour.scale.y = length * (front - back) / 0.297;
      pour.position.y = -0.5 * (front + back) * length;
      for (const [i, grain] of flecks.entries()) {
        const u = (timer.t * 7.519 + 0.1 * i) % 1;
        grain.visible = u <= front && u >= back;
        grain.position.set(Math.sin(8.323 * i) * u * 0.013, -u * u * length, 0.006);
      }
    } }, 0.249);
    s.at(0.04, () => s.fx.sfx('mythic_timestop', { volume: 0.24, rate: 1.5 }));
    s.drop(g, 0.876, 0.146);

    const sg = rig(s, s.p(s.fit(1.09, 0.89), 0.162, -0.167));
    const scythe = s.fx.add(new THREE.Group(), sg);
    prop(s, new THREE.CylinderGeometry(0.02, 0.016, 0.887, 10), solidMat(s, '#2A2E36', { metal: 0.6, rough: 0.4 }), [0, -0.2, 0], scythe);
    const bone = parts(s, scythe);
    const silver = '*#C4D8EC';
    bone.rod(silver, [0, -0.639, 0], [0, -0.522, 0], 0.026, 0.02);
    bone.rod(gold, [0, -0.639, 0], [0, -0.711, 0], 0.027, 0.002);
    for (let i = 0; i < 7; i++)
      bone.rod(i === 3 ? gold : bronze, [0, -0.293 + i * 0.036, 0], [0, -0.274 + i * 0.036, 0], 0.024);
    bone.ring(gold, [0, 0.173, 0.031], 0.061, 0.009);
    bone.ball('*#7239AF', [0, 0.173, 0.027], [0.058, 0.058, 0.032]);
    bone.rod('+#DABDFF', [-0.026, 0.184, 0.058], [0.009, 0.144, 0.061], 0.006);
    for (let i = 0; i < 4; i++) {
      const feather = bone.cut(i % 2 ? silver : gold, [0.101 - 0.009 * i, 0.256 - i * 0.041, 0], [[0, 0], [0.015, 0.058], [0.176 - i * 0.019, 0.137], [0.118 - i * 0.017, 0.043]], 0.01);
      feather.rotation.z = -0.237 * i;
    }
    const curve: Pt[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * 1.2;
      curve.push([-Math.sin(a) * 0.479, 0.257 - (1 - Math.cos(a)) * 0.446]);
    }
    for (let i = 10; i >= 0; i--) {
      const a = (i / 10) * 1.2;
      curve.push([-Math.sin(a) * 0.477, 0.161 - (1 - Math.cos(a)) * 0.294 - 0.021 * (1 - i / 10)]);
    }
    prop(s, shapeGeo(curve, 0.019), solidMat(s, '#B8C2CC', { metal: 1, rough: 0.15, emissive: '#708094', emissiveIntensity: 0.736 }), [-0.223, 0.115, 0], scythe);
    for (let i = 0; i < 10; i++) {
      const a = curve[i]!, b = curve[i + 1]!;
      bone.rod('+#D2E2FF', [a[0], a[1], 0.013], [b[0], b[1], 0.013], 0.004);
    }
    scythe.rotation.z = -1.0;
    for (let i = 0; i < 8; i++) s.at(0.325 + i * 0.028, () => {
      const tip = worldOf(scythe, -0.446, -0.032, 0.013);
      motes(s, tip, { color: ['#DEDFF8', '#AE99F5'], count: 3, spread: 0.025, speed: [0.093, 0.414] });
    });
    popIn(s, sg, 0.229, 0.121, s.fit(1.94, 1.624), 'power2.out');
    s.tl.to(scythe.rotation, { z: 0.856, duration: 0.204, ease: 'power3.inOut' }, 0.34);
    s.at(0.36, () => {
      s.fx.slash(s.p(0.63, 0.16, -0.18), { color: '#E4ECF4', angle: 2.6, length: 1.67, width: 0.048, duration: 0.22, intensity: 2.6, facing: 'camera', curve: 0.5 });
      s.fx.sfx('vfx_slash', { volume: 0.34, rate: 1.1 });
    });
    s.tl.to(scythe.rotation, { z: 0.214, y: -0.514, duration: 0.244, ease: 'power2.out' }, 0.548);
    s.drop(sg, 0.853, 0.176);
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
    const x = s.fx.camera.aspect < 0.756 ? 0.89 : 1.073;
    const tgt = floorPt(s, x - 0.11, 0.29, 0.116);
    const glass = rig(s, s.p(x, 0.257, 0.254));
    const visor = new THREE.Group();
    glass.add(visor);
    const m = parts(s, visor);
    m.cut('*#3C5268', [0.081, 0.048, 0], [[0, 0], [0.417, 0.039], [0.5, 0.192], [0.464, 0.304],
      [0.331, 0.34], [0, 0.193]], 0.147);
    m.rod('*#7F8F9F', [0.217, 0.076, -0.176], [0.217, 0.076, 0.165], 0.115);
    m.ring('*#293146', [0.217, 0.076, 0.162], 0.093, 0.021);
    m.rod('#154972', [0.217, 0.076, 0.165], [0.217, 0.076, 0.186], 0.082);
    const eye = m.ball('+#46C6F9', [0.217, 0.076, 0.19], [0.049, 0.05, 0.012]);
    for (let j = 0; j < 5; j++) m.box(j === 2 ? '#E93346' : '#1E2937',
      [j * 0.044 - 0.129, 0.089, 0.077], [0.021, 0.082, 0.016]).rotation.z = -0.38;
    const scope = new THREE.Group();
    visor.add(scope);
    scope.position.set(-0.102, -0.044, 0.083);
    const pane = shapeGeo([[-0.247, -0.126], [0.121, -0.126], [0.205, -0.051],
      [0.205, 0.128], [-0.181, 0.128], [-0.247, 0.067]], 0.026, 0.006);
    m.part(pane, solidMat(s, '#1A78AF', { opacity: 0.859, metal: 0.25, emissive: '#105697' }), [0, 0, 0], scope);
    m.print(drawReticle, [-0.046, 0, 0.023], 0.261, 0.261, scope);
    for (let i = 0; i < 6; i++) {
      const meter = m.box(i === 5 ? '+#FC6049' : '#B4E6F8', [0.121, -0.09 + i * 0.036, 0.022],
        [0.063 + i * 0.009, 0.014, 0.009], scope);
      s.tl.fromTo(meter.scale, { x: 0.013 }, { x: 1, duration: 0.078, ease: 'power1.in' }, 0.134 + 0.043 * i);
    }
    popIn(s, visor, 0, 0.153, 1, 'sine.out');
    s.tl.fromTo(visor.rotation, { y: 1.268, z: 0.307 }, { y: -0.244, z: -0.067, duration: 0.287, ease: 'power2.out' }, 0);
    s.tl.fromTo(scope.rotation, { y: 1.315 }, { y: 0, duration: 0.196, ease: 'back.out(1.33)' }, 0.091);
    s.tl.to(eye.scale, { y: 0.011, duration: 0.042, repeat: 1, yoyo: true }, 0.308);
    s.tl.to(visor.rotation, { x: 0.443, duration: 0.163, ease: 'sine.inOut' }, 0.239);
    s.drop(glass, 0.773, 0.163);
    const r = sprite(s, { draw: drawReticle, w: 1.631, px: 384, at: tgt, blend: 'add', opacity: 0 });
    s.tl.to(r.mat, { opacity: 0.95, duration: 0.08 }, 0);
    s.tl.fromTo(r.obj.scale, { x: 1.08, y: 1.08, z: 1.08 }, { x: 0.5, y: 0.5, z: 0.5, duration: 0.3, ease: 'power3.out', immediateRender: false }, 0);
    s.tl.to(r.mesh.rotation, { z: 0.6, duration: 0.3, ease: 'power3.out' }, 0);
    s.at(0.3, () => s.fx.sfx('ui_click', { volume: 0.34, rate: 0.8 }));
    s.drop(r.obj, 0.66, 0.15);
    word(s, 'Calibrazioni...', { t: 0.08, w: 1.483, at: s.p(-0.129, 1.127, 0.087), font: 'mono', fill: '#BFE0FF', hold: 0.5, aspect: 0.16 });
    s.at(0.44, () => {
      const origin = eye.getWorldPosition(new THREE.Vector3());
      s.fx.beam(origin, tgt, { color: '#85E1FF', width: 0.027, duration: 0.105, intensity: 1.73 });
      streaks(s, origin, tgt.clone().sub(origin).normalize(), { count: 4, spread: 0.02, color: ['#BFE0FF', '#FFFFFF'], speed: [16, 22] });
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

    const x = s.fit(-0.963, -0.885);
    const g = rig(s, s.p(x, -0.078, 0.223));
    const gun = s.fx.add(new THREE.Group(), g);
    const m = parts(s, gun);
    m.box('*#50515A', [0, 0, 0], [0.382, 0.139, 0.091]);
    m.box('*#2E313C', [-0.015, 0.069, 0], [0.398, 0.068, 0.1]);
    m.rod('*#87867B', [-0.292, 0.052, 0], [0.424, 0.052, 0], 0.031);
    m.rod('*#413D39', [0.346, 0.052, 0], [0.461, 0.052, 0], 0.049, 0.054);
    for (let j = 0; j < 5; j++) m.rod('#343643', [0.181 + j * 0.031, 0.052, 0], [0.201 + j * 0.031, 0.052, 0], 0.068);
    m.box('*#B5B4AE', [-0.055, 0.041, 0.052], [0.152, 0.044, 0.015]);
    m.box('#252831', [-0.141, -0.134, 0], [0.076, 0.213, 0.054]).rotation.z = -0.387;
    m.box('#333038', [0.072, -0.113, 0], [0.088, 0.106, 0.091]);
    for (const sign of [-1, 1]) {
      const px = 0.084 + sign * 0.098;
      m.rod('*#242632', [px, -0.201, -0.09], [px, -0.201, 0.099], 0.109);
      m.ring('*#61636B', [px, -0.201, 0.099], 0.084, 0.009);
      m.ball('*#ADB0AE', [px, -0.201, 0.103], [0.021, 0.021, 0.009]);
      m.rod('*#414349', [sign * 0.126, 0.097, 0], [sign * 0.162, 0.191, 0], 0.025);
    }
    m.box('#DFDCCC', [0, 0.19, 0], [0.361, 0.03, 0.054]);
    gun.scale.x = -1;
    g.rotation.z -= 0.855;
    popIn(s, g, 0.064, 0.173, s.fit(1.09, 0.908));
    emblem(s, drawInfinity, { t: 0.151, at: s.p(x, 0.643, 0.165), w: 0.611, px: 128, blend: 'add', hold: 0.478, pop: 0.14 });
    const dir = s.right.clone().multiplyScalar(-0.655).addScaledVector(s.up, 0.755);
    // At 45 ms per round the long tails mask the action and exhaust the
    // voice pool. Let the first report and the red petal ring out.
    const report = propSound(s, 'shot');
    const cycling = propSound(s, 'pistol');
    const eject = s.fx.add(new THREE.Group());
    const shells = parts(s, eject);
    for (let i = 0; i < 9; i++) {
      const t = 0.22 + i * 0.045;
      const shell = new THREE.Group();
      eject.add(shell);
      const brass = shells.rod('*#EAC171', [0, -0.059, 0], [0, 0.049, 0], 0.022, 0.017, shell);
      const rim = shells.rod('*#C09254', [0, -0.069, 0], [0, -0.054, 0], 0.026, 0.023, shell);
      const petal = shells.cut(i === 8 ? '#C61E36' : '#FFF3D2', [0, 0, 0],
        [[0, -0.084], [0.063, 0.031], [0.052, 0.086], [0.009, 0.063], [-0.047, 0.073], [-0.064, 0.021]], 0.008, shell);
      const q = { u: 0 };
      const start = new THREE.Vector3();
      shell.visible = petal.visible = false;
      s.at(t, () => {
        const mz = worldOf(gun, 0.467, 0.052, 0);
        const fire = i === 0 || i === 8 ? report : cycling;
        fire(mz, i % 3 - 1, i % 4 ? 0.191 : 0.264, fire === cycling ? 0.128 : undefined);
        start.copy(worldOf(gun, -0.065, 0.037, 0.059));
        shell.position.copy(start);
        shell.visible = true;
        glint(s, mz, { color: '#FFE2B0', size: 0.226, life: 0.066 });
        sparks(s, mz, { dir, cone: 0.25, count: 4, speed: [4, 8], color: ['#FFE2B0', '#FF7A3A'], gravity: 1 });
        streaks(s, mz, dir, { count: 1, spread: 0.01, color: ['#FFFFFF'] });
      });
      const arc = 0.356 + (i % 3) * 0.079;
      s.tl.to(q, { u: 1, duration: 0.453, ease: 'none', onUpdate: () => {
        const u = q.u, b = Math.sin(u * Math.PI);
        shell.position.copy(start).addScaledVector(s.right, u * (1.828 + i * 0.058))
          .addScaledVector(s.up, b * arc - u * 0.602).addScaledVector(s.toCam, -1.02 * b);
        shell.rotation.set(u * 3.14 + i, 0.343 * Math.sin(7 * u), 10.77 * u);
        brass.visible = rim.visible = u < 0.645;
        petal.visible = !brass.visible;
        shell.scale.setScalar(i === 8 ? 1 + u * 0.706 : 1 - u ** 7);
      } }, t);
    }
    s.tl.to(gun.position, { x: 0.057, y: -0.017, duration: 0.0225, yoyo: true, repeat: 17, ease: 'none' }, 0.22);
    s.tl.to(gun.rotation, { z: -0.076, duration: 0.0225, yoyo: true, repeat: 17, ease: 'sine.inOut' }, 0.22);
    s.tl.to(g.rotation, { z: g.rotation.z - 0.59, duration: 0.263, ease: 'sine.inOut' }, 0.63);
    s.drop(g, 0.852, 0.184);
    s.drop(eject, 0.984, 0.167);
  },
};

export default SET;
