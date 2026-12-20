import * as THREE from 'three/webgpu';
import type { GlowMaterialHandle } from '../../meshFx';
import { toVec3, type Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  FONTS,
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
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "aura" (see ../kit.ts for the contract).
 *
 * The AURA archetype fires `sig` right after its FLARE (an aura column erupts behind the slab, a ring and a
 * ground wave roll out, the slab drops to rest). So these signatures never add another column / ring: they bring
 * the character's own object, gesture, gag or power into the space around the slab while the dust settles.
 */

const TAU = Math.PI * 2;

/* ── local helpers ──────────────────────────────────────────────────────── */

/** Camera-facing group at `at` (local x = screen right, y = screen up, z = toward the camera). */
function rig(s: Sig, at: Vec3In, parent?: THREE.Object3D): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  toVec3(at, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** Upright group standing at `at` (world up), its local +z turned toward the camera on the horizontal plane. */
function upright(s: Sig, at: Vec3In, parent?: THREE.Object3D): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  toVec3(at, g.position);
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  return g;
}

/** Point on the pedestal top: x along the screen's right, z toward the camera (both flattened), lifted by `lift`. */
function floorAt(s: Sig, x: number, z: number, lift = 0.01): THREE.Vector3 {
  const r = s.right.clone().setY(0).normalize();
  const f = s.toCam.clone().setY(0).normalize();
  return s.disc.clone().addScaledVector(r, x).addScaledVector(f, z).setY(s.disc.y + lift);
}

/** Unit world direction from screen-plane components. */
function dirOf(s: Sig, x: number, y: number, z = 0): THREE.Vector3 {
  return new THREE.Vector3().addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z).normalize();
}

/** One extra (quiet) SFX at `t` on the signature timeline. */
function sfx(s: Sig, t: number, key: string, volume: number, rate = 1): void {
  s.at(t, () => s.fx.sfx(key, { volume, rate }));
}

/** Tween a glow material's opacity to `value` at `t`. */
function glowTo(s: Sig, h: GlowMaterialHandle, t: number, value: number, duration = 0.08): void {
  s.tl.to(h.opacity, { value, duration, ease: 'power2.out' }, t);
}

/** Canvas-textured plane mounted on a 3D prop (local placement under `parent`). */
function plate(
  s: Sig,
  parent: THREE.Object3D,
  draw: Draw,
  w: number,
  aspect = 1,
  px = 256,
  blend: 'add' | 'alpha' = 'add',
): { mesh: THREE.Mesh; tex: THREE.CanvasTexture } {
  const tex = canvasTex(s, draw, px, aspect);
  const mesh = prop(s, new THREE.PlaneGeometry(w, w * aspect), spriteMat(s, tex, { blend }), undefined, parent);
  mesh.renderOrder = 31;
  return { mesh, tex };
}

/** Repaint a canvas texture in place (counters, flips). */
function repaint(tex: THREE.Texture | null, draw: Draw): void {
  if (!tex) return;
  const cv = tex.image as HTMLCanvasElement | undefined;
  const c = cv?.getContext('2d');
  if (!cv || !c) return;
  c.clearRect(0, 0, cv.width, cv.height);
  draw(c, cv.width, cv.height);
  tex.needsUpdate = true;
}

/** fly() hides a prop until its leg starts and parks it at the leg's start: put it back where it begins, visible. */
function park(obj: THREE.Object3D, at: Vec3In): void {
  toVec3(at, obj.position);
  obj.visible = true;
}

/** Rounded-rectangle path (canvas px). */
function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  const rr = Math.min(r, w / 2, h / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

/** A wavy tapered ribbon outline from (0, 0) to (len, ~0) (headband tails). */
function tailPts(len: number, amp: number, ph: number): [number, number][] {
  const top: [number, number][] = [];
  const bot: [number, number][] = [];
  const N = 9;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const y = amp * Math.sin(u * 5.5 + ph) * u;
    const half = 0.036 * (1 - 0.5 * u);
    top.push([u * len, y + half]);
    bot.push([u * len, y - half]);
  }
  return [...top, ...bot.reverse()];
}

/* ── shapes (world units, for shapeGeo) ─────────────────────────────────── */

/** Kamina's pointy shades. */
const SHADES: [number, number][] = [
  [0, 0.02], [0.06, 0.03], [0.31, 0.17], [0.21, -0.02], [0.11, -0.075], [0.04, -0.035], [0, -0.02],
  [-0.04, -0.035], [-0.11, -0.075], [-0.21, -0.02], [-0.31, 0.17], [-0.06, 0.03],
];

/** Kenpachi's eyepatch. */
const PATCH: [number, number][] = [[-0.075, 0.035], [0.07, 0.05], [0.09, 0], [0.06, -0.055], [-0.06, -0.055], [-0.09, -0.005]];

/** An open palm, fingers up (Netero's Bodhisattva hand). */
const HAND: [number, number][] = [
  [-0.2, -0.35], [0.2, -0.35], [0.2, 0.31], [0.115, 0.31], [0.115, 0.05], [0.095, 0.05], [0.095, 0.41], [0.01, 0.41],
  [0.01, 0.05], [-0.01, 0.05], [-0.01, 0.43], [-0.095, 0.43], [-0.095, 0.05], [-0.115, 0.05], [-0.115, 0.35], [-0.2, 0.35],
  [-0.2, 0.02], [-0.29, 0.13], [-0.35, 0.09], [-0.2, -0.12],
];

/** Keyblade teeth. */
const TEETH: [number, number][] = [[0, 0], [0.13, 0], [0.13, 0.035], [0.095, 0.035], [0.095, 0.08], [0.055, 0.08], [0.055, 0.035], [0, 0.035]];

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** Flashlight beam falloff along the cone (top row = the lens end). */
const drawBeamFade: Draw = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,255,255,0.5)');
  g.addColorStop(0.75, 'rgba(255,255,255,0.2)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
};

/** A little white mansion ghost, startled. */
const drawBoo: Draw = (c, w, h) => {
  c.beginPath();
  c.moveTo(w * 0.2, h * 0.56);
  c.bezierCurveTo(w * 0.2, h * 0.1, w * 0.8, h * 0.1, w * 0.8, h * 0.56);
  c.lineTo(w * 0.8, h * 0.86);
  for (let i = 0; i < 4; i++) {
    const x = w * (0.8 - (i + 1) * 0.15);
    c.quadraticCurveTo(x + w * 0.075, h * (i % 2 ? 0.78 : 0.96), x, h * 0.86);
  }
  c.closePath();
  glow(c, '#D8F0FF', 18, () => {
    c.fillStyle = '#F4F8FF';
    c.fill();
  });
  c.fillStyle = '#1A1A2E';
  for (const ex of [0.4, 0.6]) {
    c.beginPath();
    c.ellipse(w * ex, h * 0.44, w * 0.045, h * 0.075, 0, 0, TAU);
    c.fill();
  }
  c.beginPath();
  c.ellipse(w * 0.5, h * 0.64, w * 0.05, h * 0.06, 0, 0, TAU);
  c.fill();
};

/** Gon's Jajanken rock fist + "GU!". */
const drawFist: Draw = (c, w, h) => {
  glow(c, '#9CF06A', w * 0.09, () => {
    c.fillStyle = '#F2FFE6';
    c.strokeStyle = '#173A1B';
    c.lineWidth = w * 0.025;
    rrect(c, w * 0.22, h * 0.3, w * 0.56, h * 0.36, w * 0.09);
    c.fill();
    c.stroke();
    for (let i = 0; i < 4; i++) {
      rrect(c, w * (0.2 + i * 0.145), h * 0.16, w * 0.15, h * 0.24, w * 0.07);
      c.fill();
      c.stroke();
    }
    rrect(c, w * 0.16, h * 0.38, w * 0.42, h * 0.1, w * 0.05);
    c.fill();
    c.stroke();
  });
  text(c, 'GU!', { x: w * 0.5, y: h * 0.84, size: h * 0.2, fill: '#FFFFFF', stroke: '#2E7D32', lineWidth: h * 0.025, skew: -0.15 });
};

/** Team Dai-Gurren-style flaming skull (the 3D shades land on its eyes). */
const drawGurrenSkull: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h * 0.54;
  const N = 15;
  c.beginPath();
  for (let i = 0; i <= N; i++) {
    const a = Math.PI + (i / N) * Math.PI;
    const r = (i % 2 ? 0.3 : 0.47) * w;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r * 1.05;
    if (i) c.lineTo(x, y);
    else c.moveTo(x, y);
  }
  c.lineTo(cx + w * 0.3, cy + h * 0.1);
  c.lineTo(cx - w * 0.3, cy + h * 0.1);
  c.closePath();
  const g = c.createLinearGradient(0, cy - w * 0.5, 0, cy);
  g.addColorStop(0, '#FFE066');
  g.addColorStop(1, '#FF4A12');
  c.save();
  c.shadowColor = '#FF7A1A';
  c.shadowBlur = w * 0.05;
  c.fillStyle = g;
  c.fill();
  c.restore();
  c.fillStyle = '#F6F1E6';
  c.beginPath();
  c.ellipse(cx, cy - h * 0.02, w * 0.2, h * 0.19, 0, 0, TAU);
  c.fill();
  rrect(c, cx - w * 0.11, cy + h * 0.1, w * 0.22, h * 0.13, w * 0.03);
  c.fill();
  c.fillStyle = '#16120E';
  for (const sx of [-1, 1]) {
    c.beginPath();
    c.ellipse(cx + sx * w * 0.08, cy - h * 0.01, w * 0.055, h * 0.05, 0, 0, TAU);
    c.fill();
  }
  poly(c, [[cx, cy + h * 0.05], [cx - w * 0.02, cy + h * 0.1], [cx + w * 0.02, cy + h * 0.1]], { fill: '#16120E' });
  for (let i = -2; i <= 2; i++) c.fillRect(cx + i * w * 0.04 - w * 0.005, cy + h * 0.14, w * 0.01, h * 0.08);
};

/** Kamina's battle cry on two lines. */
const drawShout: Draw = (c, w, h) => {
  const o = { font: 'display', weight: 700, fill: '#FFB300', stroke: '#0D2A5C', skew: -0.18, italic: true, lineWidth: h * 0.05, maxWidth: w * 0.94 };
  text(c, 'CHI DIAVOLO', { ...o, x: w / 2, y: h * 0.28, size: h * 0.38 });
  text(c, 'CREDI CHE IO SIA?!', { ...o, x: w / 2, y: h * 0.74, size: h * 0.36 });
};

/** Kenpachi's skull-shaped reiatsu (additive: the dark sockets read as holes). */
const drawReiatsu: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h * 0.5;
  const pts: [number, number][] = [];
  for (let i = 0; i < 26; i++) {
    const a = (i / 26) * TAU;
    const r = (i % 2 ? 0.3 : 0.46 + 0.035 * Math.sin(i * 1.7)) * w;
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r * 1.05]);
  }
  glow(c, '#FFE27A', w * 0.06, () => poly(c, pts, { fill: 'rgba(232,197,71,0.5)' }));
  c.fillStyle = 'rgba(255,240,170,0.95)';
  c.beginPath();
  c.ellipse(cx, cy - h * 0.04, w * 0.22, h * 0.2, 0, 0, TAU);
  c.fill();
  rrect(c, cx - w * 0.12, cy + h * 0.1, w * 0.24, h * 0.14, w * 0.03);
  c.fill();
  c.fillStyle = '#000000';
  for (const sx of [-1, 1]) {
    c.beginPath();
    c.ellipse(cx + sx * w * 0.085, cy - h * 0.03, w * 0.06, h * 0.07, sx * 0.4, 0, TAU);
    c.fill();
  }
  poly(c, [[cx, cy + h * 0.05], [cx - w * 0.025, cy + h * 0.1], [cx + w * 0.025, cy + h * 0.1]], { fill: '#000000' });
  for (let i = -2; i <= 2; i++) c.fillRect(cx + i * w * 0.045 - w * 0.006, cy + h * 0.13, w * 0.012, h * 0.09);
};

/** Yusuke's finger gun, in spirit energy. */
const drawFingerGun: Draw = (c, w, h) => {
  glow(c, '#48C1FF', w * 0.06, () => {
    c.fillStyle = 'rgba(200,240,255,0.88)';
    c.strokeStyle = '#E8FBFF';
    c.lineWidth = w * 0.014;
    rrect(c, w * 0.08, h * 0.38, w * 0.36, h * 0.42, w * 0.08);
    c.fill();
    c.stroke();
    rrect(c, w * 0.36, h * 0.36, w * 0.6, h * 0.13, h * 0.065);
    c.fill();
    c.stroke();
    rrect(c, w * 0.3, h * 0.08, w * 0.1, h * 0.36, w * 0.05);
    c.fill();
    c.stroke();
  });
};

/** Irezumi dragon uncoiling (tail left, head lower right). */
const drawDragon: Draw = (c, w, h) => {
  const N = 46;
  const pt = (u: number): [number, number] => [w * (0.06 + 0.68 * u), h * (0.52 + 0.27 * Math.sin(u * TAU * 1.1 + 0.5) * (0.55 + 0.45 * u))];
  const rad = (u: number): number => h * (0.016 + 0.07 * u);
  // red dorsal fins first: the body covers their roots
  for (let i = 3; i < N - 2; i += 3) {
    const u = i / N;
    const [x, y] = pt(u);
    const [x2, y2] = pt(u + 0.02);
    let nx = y2 - y;
    let ny = -(x2 - x);
    if (ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    const l = Math.hypot(nx, ny) || 1;
    const r = rad(u);
    const tx = (x2 - x) * 0.9;
    const ty = (y2 - y) * 0.9;
    poly(c, [[x - tx, y - ty], [x + (nx / l) * r * 1.8, y + (ny / l) * r * 1.8], [x + tx, y + ty]], { fill: '#C8283A' });
  }
  c.save();
  c.shadowColor = '#7FB2FF';
  c.shadowBlur = w * 0.025;
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const [x, y] = pt(u);
    c.fillStyle = i % 2 ? '#3A6FD8' : '#2C58B4';
    c.beginPath();
    c.arc(x, y, rad(u), 0, TAU);
    c.fill();
  }
  c.restore();
  c.strokeStyle = 'rgba(225,238,255,0.8)';
  c.lineWidth = w * 0.004;
  for (let i = 3; i < N; i += 2) {
    const u = i / N;
    const [x, y] = pt(u);
    c.beginPath();
    c.arc(x, y, rad(u) * 0.65, 0.3, Math.PI - 0.3);
    c.stroke();
  }
  const [hx, hy] = pt(1);
  const r = rad(1);
  c.save();
  c.shadowColor = '#7FB2FF';
  c.shadowBlur = w * 0.02;
  poly(
    c,
    [[hx - r * 0.7, hy - r], [hx + r * 1.5, hy - r * 0.45], [hx + r * 1.9, hy - r * 0.05], [hx + r * 0.6, hy + r * 0.2], [hx + r * 1.6, hy + r * 0.7], [hx - r * 0.4, hy + r * 0.95]],
    { fill: '#2C58B4', stroke: '#E1EEFF', lineWidth: w * 0.004 },
  );
  c.restore();
  c.strokeStyle = '#E8C66B';
  c.lineWidth = w * 0.007;
  c.beginPath();
  c.moveTo(hx - r * 0.2, hy - r * 0.8);
  c.quadraticCurveTo(hx - r * 1.1, hy - r * 2.0, hx - r * 2.0, hy - r * 1.7);
  c.stroke();
  c.strokeStyle = '#E1EEFF';
  c.lineWidth = w * 0.004;
  c.beginPath();
  c.moveTo(hx + r * 1.8, hy);
  c.quadraticCurveTo(hx + r * 2.6, hy + r * 0.8, hx + r * 2.1, hy + r * 1.7);
  c.stroke();
  c.fillStyle = '#FF3B3B';
  c.beginPath();
  c.arc(hx + r * 0.55, hy - r * 0.45, r * 0.16, 0, TAU);
  c.fill();
};

/** Karaoke notes + "ばかみたい". */
const drawNotes: Draw = (c, w, h) => {
  const note = (x: number, y: number, sc: number): void => {
    c.fillStyle = '#FFFFFF';
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = w * 0.02 * sc;
    c.beginPath();
    c.ellipse(x, y, w * 0.055 * sc, w * 0.04 * sc, -0.4, 0, TAU);
    c.fill();
    c.beginPath();
    c.moveTo(x + w * 0.05 * sc, y);
    c.lineTo(x + w * 0.05 * sc, y - h * 0.28 * sc);
    c.quadraticCurveTo(x + w * 0.15 * sc, y - h * 0.2 * sc, x + w * 0.12 * sc, y - h * 0.1 * sc);
    c.stroke();
  };
  glow(c, '#8FB8FF', 14, () => {
    note(w * 0.22, h * 0.55, 1);
    note(w * 0.58, h * 0.38, 0.8);
    note(w * 0.78, h * 0.66, 0.65);
  });
  text(c, 'ばかみたい', { x: w * 0.5, y: h * 0.88, size: h * 0.13, font: 'cjk', fill: '#FFFFFF', stroke: '#8B1E2D', lineWidth: h * 0.016 });
};

/** Dark Souls summon sign, scrawled in white soapstone gold. */
const drawSummon =
  (rng: () => number): Draw =>
  (c, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    radial(c, cx, cy, w * 0.48, [[0, 'rgba(255,214,110,0.35)'], [0.7, 'rgba(255,190,60,0.12)'], [1, 'rgba(255,190,60,0)']]);
    glow(c, '#FFC93C', 14, () => {
      c.strokeStyle = '#FFE9A8';
      c.lineWidth = w * 0.012;
      c.beginPath();
      c.arc(cx, cy, w * 0.36, 0, TAU);
      c.stroke();
      c.lineWidth = w * 0.008;
      for (let i = 0; i < 5; i++) {
        const a = rng() * TAU;
        const r = w * 0.08 + rng() * w * 0.16;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
        c.bezierCurveTo(cx + (rng() - 0.5) * w * 0.5, cy + (rng() - 0.5) * h * 0.5, cx + (rng() - 0.5) * w * 0.5, cy + (rng() - 0.5) * h * 0.5, cx + Math.cos(a + 2) * r, cy + Math.sin(a + 2) * r);
        c.stroke();
      }
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * TAU;
        c.beginPath();
        c.moveTo(cx + Math.cos(a) * w * 0.39, cy + Math.sin(a) * w * 0.39);
        c.lineTo(cx + Math.cos(a) * w * 0.43, cy + Math.sin(a) * w * 0.43);
        c.stroke();
      }
    });
  };

/** Swamp roots spreading from the centre (dark strokes, bioluminescent halo). */
const drawRoots =
  (rng: () => number): Draw =>
  (c, w) => {
    const cx = w / 2;
    const branch = (x: number, y: number, a: number, len: number, wd: number, depth: number): void => {
      const x2 = x + Math.cos(a) * len;
      const y2 = y + Math.sin(a) * len;
      const bend = (rng() - 0.5) * len * 0.5;
      c.lineWidth = wd;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo((x + x2) / 2 - Math.sin(a) * bend, (y + y2) / 2 + Math.cos(a) * bend, x2, y2);
      c.stroke();
      if (depth <= 0) return;
      branch(x2, y2, a + (rng() - 0.5) * 0.9, len * 0.66, wd * 0.62, depth - 1);
      if (rng() < 0.65) branch(x2, y2, a + (rng() - 0.5) * 1.6, len * 0.5, wd * 0.5, depth - 1);
    };
    radial(c, cx, cx, w * 0.3, [[0, 'rgba(20,30,12,0.55)'], [1, 'rgba(20,30,12,0)']]);
    glow(c, '#A3C940', w * 0.02, () => {
      c.strokeStyle = '#2B3A1E';
      for (let i = 0; i < 9; i++) branch(cx, cx, (i / 9) * TAU + rng() * 0.4, w * 0.13, w * 0.028, 3);
    });
  };

/** Swamp Thing's red eyes in the dark. */
const drawRedEyes: Draw = (c, w, h) => {
  for (const sx of [0.3, 0.7]) {
    glow(c, '#FF2A1A', h * 0.25, () => {
      c.fillStyle = '#FF5A3A';
      c.beginPath();
      c.ellipse(w * sx, h * 0.5, w * 0.11, h * 0.16, sx < 0.5 ? 0.18 : -0.18, 0, TAU);
      c.fill();
    });
    c.fillStyle = '#FFE0C8';
    c.beginPath();
    c.ellipse(w * sx, h * 0.5, w * 0.04, h * 0.07, 0, 0, TAU);
    c.fill();
  }
};

/** Netero's Hundred-Type Guanyin Bodhisattva: halo, fan of arms, seated figure. */
const drawKannon: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h * 0.5;
  radial(c, cx, cy, w * 0.5, [[0, 'rgba(255,226,150,0.55)'], [0.55, 'rgba(232,198,107,0.2)'], [1, 'rgba(232,198,107,0)']]);
  glow(c, '#FFD98A', w * 0.03, () => {
    c.strokeStyle = '#FFE7A8';
    c.fillStyle = '#FFE7A8';
    c.lineWidth = w * 0.008;
    c.beginPath();
    c.arc(cx, cy, w * 0.44, 0, TAU);
    c.stroke();
    for (let i = 0; i < 22; i++) {
      const a = -Math.PI / 2 + (i - 10.5) * ((Math.PI * 1.7) / 21);
      const r0 = w * 0.1;
      const r1 = w * (0.36 + 0.03 * (i % 2));
      c.lineWidth = w * 0.014;
      c.beginPath();
      c.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      c.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      c.stroke();
      c.beginPath();
      c.ellipse(cx + Math.cos(a) * (r1 + w * 0.02), cy + Math.sin(a) * (r1 + w * 0.02), w * 0.024, w * 0.014, a, 0, TAU);
      c.fill();
    }
    c.beginPath();
    c.arc(cx, cy - h * 0.14, w * 0.05, 0, TAU);
    c.fill();
    poly(c, [[cx - w * 0.09, cy + h * 0.12], [cx, cy - h * 0.09], [cx + w * 0.09, cy + h * 0.12]], { fill: '#FFE7A8' });
    c.beginPath();
    c.ellipse(cx, cy + h * 0.15, w * 0.16, h * 0.04, 0, 0, TAU);
    c.fill();
  });
};

/** Mob's meter: "100%" (white, cyan glow) or the rainbow "???%". */
const drawPct =
  (str: string, rainbow: boolean): Draw =>
  (c, w, h) => {
    const size = h * 0.78;
    c.save();
    c.font = `700 ${size}px ${FONTS.display}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.lineWidth = size * 0.1;
    c.strokeStyle = '#1C1C24';
    c.shadowColor = rainbow ? '#FFFFFF' : '#3FD0FF';
    c.shadowBlur = size * 0.3;
    c.strokeText(str, w / 2, h / 2, w * 0.94);
    c.shadowBlur = 0;
    if (rainbow) {
      const g = c.createLinearGradient(w * 0.2, 0, w * 0.8, 0);
      ['#FF5A5A', '#FFC93C', '#7CFF6A', '#3FD0FF', '#B07CFF'].forEach((col, i) => g.addColorStop(i / 4, col));
      c.fillStyle = g;
    } else c.fillStyle = '#FFFFFF';
    c.fillText(str, w / 2, h / 2, w * 0.94);
    c.restore();
  };

/** Lit skyscraper windows. */
const drawWindows =
  (rng: () => number): Draw =>
  (c, w, h) => {
    const cols = 4;
    const rows = 15;
    const cw = w / cols;
    const rh = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        if (rng() < 0.3) continue;
        c.fillStyle = rng() < 0.55 ? 'rgba(255,224,150,0.95)' : 'rgba(170,220,255,0.55)';
        c.fillRect(k * cw + cw * 0.2, r * rh + rh * 0.22, cw * 0.6, rh * 0.52);
      }
    }
  };

/** Scouter readout. */
const drawReadout =
  (v: string): Draw =>
  (c, w, h) => {
    glow(c, '#38FF6A', 10, () => {
      c.strokeStyle = 'rgba(170,255,180,0.85)';
      c.lineWidth = 3;
      c.strokeRect(w * 0.05, h * 0.08, w * 0.9, h * 0.84);
      c.beginPath();
      c.moveTo(w * 0.1, h * 0.24);
      c.lineTo(w * 0.24, h * 0.24);
      c.moveTo(w * 0.76, h * 0.76);
      c.lineTo(w * 0.9, h * 0.76);
      c.stroke();
      text(c, v, { x: w * 0.5, y: h * 0.54, size: h * 0.44, font: 'mono', weight: 700, fill: '#D2FFC0', maxWidth: w * 0.84 });
    });
  };

/** A keyhole of light. */
const drawKeyhole: Draw = (c, w, h) => {
  radial(c, w / 2, h * 0.45, w * 0.5, [[0, 'rgba(255,236,170,0.8)'], [0.5, 'rgba(245,197,66,0.3)'], [1, 'rgba(245,197,66,0)']]);
  glow(c, '#FFFFFF', w * 0.06, () => {
    c.fillStyle = '#FFFFFF';
    c.beginPath();
    c.arc(w / 2, h * 0.38, w * 0.11, 0, TAU);
    c.fill();
    poly(c, [[w * 0.45, h * 0.42], [w * 0.55, h * 0.42], [w * 0.6, h * 0.72], [w * 0.4, h * 0.72]], { fill: '#FFFFFF' });
  });
};

/** Aang's airbender arrow (pointing down to the forehead). */
const drawArrow: Draw = (c, w, h) => {
  glow(c, '#4FC3F7', w * 0.08, () => {
    poly(c, [[w * 0.42, h * 0.08], [w * 0.58, h * 0.08], [w * 0.58, h * 0.55], [w * 0.74, h * 0.55], [w * 0.5, h * 0.9], [w * 0.26, h * 0.55], [w * 0.42, h * 0.55]], { fill: '#BFEFFF' });
  });
};

/** Sentry's Void: a black head-and-shoulders shape with white slit eyes. */
const drawVoid: Draw = (c, w, h) => {
  const cx = w / 2;
  c.save();
  c.shadowColor = '#1A2050';
  c.shadowBlur = w * 0.04;
  c.fillStyle = 'rgba(4,4,8,0.94)';
  c.beginPath();
  c.moveTo(w * 0.04, h);
  c.quadraticCurveTo(w * 0.1, h * 0.5, cx - w * 0.15, h * 0.42);
  c.quadraticCurveTo(cx - w * 0.13, h * 0.06, cx, h * 0.05);
  c.quadraticCurveTo(cx + w * 0.13, h * 0.06, cx + w * 0.15, h * 0.42);
  c.quadraticCurveTo(w * 0.9, h * 0.5, w * 0.96, h);
  c.closePath();
  c.fill();
  for (let i = 0; i < 7; i++) {
    const side = i % 2 ? 1 : -1;
    const x = cx + side * w * (0.22 + 0.04 * i);
    const y = h * (0.55 + 0.05 * i);
    poly(c, [[x, y], [x + side * w * 0.1, y - h * 0.16], [x + side * w * 0.03, y + h * 0.04]], { fill: 'rgba(4,4,8,0.9)' });
  }
  c.restore();
  glow(c, '#FFFFFF', w * 0.02, () => {
    c.fillStyle = '#FFFFFF';
    for (const sx of [-1, 1]) {
      c.beginPath();
      c.ellipse(cx + sx * w * 0.045, h * 0.2, w * 0.03, h * 0.012, -sx * 0.25, 0, TAU);
      c.fill();
    }
  });
};

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // King — the "King Engine": his panicked heart thumps twice (DOKI DOKI) as an ECG trace sweeps behind the slab.
  'king-opm': (s) => {
    const beatX = [0.15, 0.8];
    const ecg = sprite(s, {
      w: 2.6,
      aspect: 0.25,
      px: 512,
      at: s.p(-1.3, -0.12, -0.32),
      billboard: false,
      draw: (c, w, h) => {
        const y0 = h * 0.58;
        c.beginPath();
        c.moveTo(0, y0);
        for (const bx of beatX) {
          const x = w * bx;
          c.lineTo(x - w * 0.06, y0);
          c.lineTo(x - w * 0.04, y0 - h * 0.1);
          c.lineTo(x - w * 0.025, y0);
          c.lineTo(x - w * 0.012, y0 + h * 0.14);
          c.lineTo(x + w * 0.006, y0 - h * 0.46);
          c.lineTo(x + w * 0.024, y0 + h * 0.26);
          c.lineTo(x + w * 0.04, y0);
          c.lineTo(x + w * 0.07, y0 - h * 0.08);
          c.lineTo(x + w * 0.1, y0);
        }
        c.lineTo(w, y0);
        glow(c, '#FFC93C', 16, () => {
          c.strokeStyle = '#FFF4C8';
          c.lineWidth = h * 0.045;
          c.stroke();
        });
      },
    });
    // anchored at its left end: growing x sweeps the trace left → right
    ecg.mesh.position.x = 1.3;
    ecg.obj.scale.set(0.001, 1, 1);
    s.tl.to(ecg.obj.scale, { x: 1, duration: 0.42, ease: 'none' }, 0);
    s.drop(ecg.obj, 0.66, 0.2);
    const dk = word(s, 'DOKI DOKI', { t: 0.06, w: 1.25, fill: '#FFE07A', stroke: '#1C1C1C', skew: -0.15, hold: 0.45 });
    // the sweep crosses each spike at these times: thump
    [0.07, 0.34].forEach((t, i) => {
      s.at(t, () => {
        s.fx.shake(0.08);
        s.fx.light(s.p(0, 0.1, -0.45), { color: '#FFC93C', intensity: 12, duration: 0.22, distance: 3 });
      });
      sfx(s, t, 'card_place', 0.45, 0.5 + i * 0.06);
    });
    s.tl.to(dk.obj.scale, { x: 1.2, y: 1.2, z: 1.2, duration: 0.06, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.34);
    // a nervous bead of sweat flicks off the corner
    s.fx.burst({
      count: 4,
      at: s.p(0.48, 0.78, 0.05),
      velocity: { dir: dirOf(s, 1, 1), cone: 0.4, speed: [0.9, 1.5] },
      life: [0.45, 0.65],
      size: [0.022, 0.034],
      color: ['#CFEFFF', '#9FD8FF'],
      gravity: 6,
      shape: 'dot',
      intensity: [1.2, 1.6],
      delay: [0.38, 0.45],
    });
  },

  // Rock Lee — he drops his ankle weights: two training weights thud onto the pedestal and crack it.
  'rock-lee': (s) => {
    const cloth = solidMat(s, '#C07A2E', { metal: 0.05, rough: 0.85 });
    const strap = solidMat(s, '#2E5E2F', { metal: 0.1, rough: 0.7 });
    const block = new THREE.BoxGeometry(0.2, 0.13, 0.1);
    const band = new THREE.BoxGeometry(0.212, 0.026, 0.112);
    [-1, 1].forEach((side, i) => {
      const t = i * 0.09;
      const from = s.p(side * 0.56, -0.34, 0.19);
      const land = floorAt(s, side * 0.67, 0.34, 0.101);
      const g = upright(s, from);
      g.scale.setScalar(1.46);
      g.visible = false;
      s.tl.set(g, { visible: true }, t);
      prop(s, block, cloth, undefined, g);
      prop(s, band, strap, [0, 0.032, 0], g);
      prop(s, band, strap, [0, -0.032, 0], g);
      g.rotation.z = side * 0.35;
      fly(s, g, {
        from,
        to: land,
        t,
        dur: 0.16,
        ease: 'power3.in',
        spin: [0, 0, -side * 0.35],
        onArrive: () => {
          s.fx.crack(floorAt(s, side * 0.67, 0.34, 0.01), { color: '#FF9A3C', radius: 0.51, duration: 0.59, intensity: 2.61 });
          smoke(s, land, { color: ['#A39B90', '#7C756D'], count: 7, spread: 0.12, size: [0.12, 0.22], rise: [0.3, 0.8] });
          shards(s, land, { color: ['#6E6A64', '#CFC7B8'], count: 8, speed: [1, 2.4], size: [0.02, 0.04] });
          s.fx.shake(0.12 + i * 0.04);
        },
      });
      sfx(s, t + 0.16, i ? 'card_place' : 'clash_hit', 0.5, i ? 0.55 : 0.5);
      s.drop(g, 0.85, 0.2);
    });
    // lighter now: a rush of speed lines up past the slab
    s.at(0.26, () => streaks(s, s.p(0, -0.5, -0.15), s.up, { count: 10, spread: [0.7, 0.3, 0.1], color: ['#B9F5A0', '#FFFFFF'], speed: [6, 10] }));
  },

  // Dan Hibiki — the Gadoken: a feeble pink one-handed fireball sputters a few centimetres and fizzles out.
  'dan-hibiki': (s) => {
    const from = s.p(0.6, -0.1, 0.26);
    const to = s.p(0.98, -0.24, 0.32);
    const ball = rig(s, from);
    prop(s, new THREE.SphereGeometry(0.085, 18, 12), glowMat(s, '#F06AA8', { intensity: 2.3, fresnel: true }).material, undefined, ball);
    prop(s, new THREE.SphereGeometry(0.045, 12, 8), glowMat(s, '#FFE6F2', { intensity: 2.6 }).material, undefined, ball);
    popIn(s, ball, 0, 0.09);
    fly(s, ball, { from, to, t: 0, dur: 0.36, ease: 'power2.out', trail: { color: '#F06AA8', width: 0.05, length: 8, intensity: 1.1 } });
    s.tl.to(ball.scale, { x: 0.45, y: 0.45, z: 0.45, duration: 0.26, ease: 'steps(5)' }, 0.1);
    sfx(s, 0, 'vfx_flame', 0.3, 1.7);
    s.at(0.36, () => {
      smoke(s, to, { color: ['#E7B9CF', '#B9A3AE'], count: 5, spread: 0.05, size: [0.08, 0.14], rise: [0.2, 0.5], life: [0.5, 0.8] });
      sparks(s, to, { color: ['#F06AA8', '#FFD34E'], count: 6, speed: [0.4, 1], gravity: 7, life: [0.2, 0.4], size: [0.012, 0.02] });
    });
    sfx(s, 0.36, 'vfx_stealth', 0.3, 1.8);
    s.drop(ball, 0.36, 0.06);
    const tag = word(s, 'GADOKEN!', { t: 0.04, w: 1.12, at: s.fx.camera.aspect < 0.74 ? s.p(0.53, 1.12, 0.1) : s.p(1.13, 0.51, 0.1), fill: '#FFD34E', stroke: '#7E114E', skew: -0.2, hold: 0.55 });
    // ...and the lettering droops with it
    s.tl.to(tag.mesh.rotation, { z: -0.32, duration: 0.3, ease: 'bounce.out' }, 0.4);
    s.tl.to(tag.obj.position, { y: tag.obj.position.y - 0.1, duration: 0.3, ease: 'bounce.out' }, 0.4);
  },

  // Luigi — Luigi's Mansion: a flashlight clicks on, its beam sweeps up and catches a little ghost that flees.
  luigi: (s) => {
    const base = rig(s, s.p(0.6, -0.52, -0.14));
    const arm = s.fx.add(new THREE.Group(), base);
    arm.rotation.z = 0.35;
    const cone = new THREE.ConeGeometry(0.34, 1.3, 28, 1, true);
    cone.rotateX(Math.PI);
    cone.translate(0, 0.75, 0);
    // soft light, not a solid: bright at the lens, fading to nothing at the wide end (the cone's apex is uv.y = 1)
    const beamM = spriteMat(s, canvasTex(s, drawBeamFade, 32, 4), { blend: 'add', color: '#FFF1B8', opacity: 0 });
    prop(s, cone, beamM, undefined, arm);
    const torch = s.fx.add(new THREE.Group(), arm);
    torch.scale.setScalar(1.6);
    torch.position.y = -0.062;
    prop(s, new THREE.CylinderGeometry(0.042, 0.032, 0.2, 14), solidMat(s, '#B8C0C8', { metal: 0.6, rough: 0.35, emissive: '#3A3F46', emissiveIntensity: 0.6 }), undefined, torch);
    prop(s, new THREE.CylinderGeometry(0.036, 0.036, 0.012, 14), glowMat(s, '#FFF6D0', { intensity: 3 }).material, [0, 0.102, 0], torch);
    popIn(s, base, 0, 0.1);
    s.tl.to(beamM, { opacity: 0.24, duration: 0.04 }, 0.04);
    s.tl.to(beamM, { opacity: 0.08, duration: 0.03, yoyo: true, repeat: 3 }, 0.08);
    s.tl.to(arm.rotation, { z: -0.6, duration: 0.28, ease: 'power2.inOut' }, 0.06);
    s.at(0.05, () => s.fx.light(s.p(0.9, 0.1, 0.1), { color: '#FFF1B8', intensity: 8, duration: 0.6, attack: 0.05, distance: 3 }));
    sfx(s, 0.03, 'ui_click', 0.55, 0.8);
    const ghostAt = s.p(s.fx.camera.aspect < 0.74 ? 1.01 : 1.28, 0.4, -0.08);
    const gh = sprite(s, { w: 0.44, at: ghostAt, blend: 'alpha', opacity: 0, draw: drawBoo });
    s.tl.to(gh.mat, { opacity: 0.85, duration: 0.15 }, 0.06);
    s.tl.to(gh.obj.position, { y: ghostAt.y + 0.05, duration: 0.15, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0);
    // caught in the beam: a jolt of fright...
    s.at(0.32, () => glint(s, ghostAt, { color: '#FFF6D0', size: 0.3 }));
    s.tl.to(gh.mesh.scale, { x: 1.25, y: 0.8, duration: 0.05, yoyo: true, repeat: 1 }, 0.32);
    // ...and it bolts
    const flee = s.p(2.0, 1.05, -0.35);
    s.tl.to(gh.obj.position, { x: flee.x, y: flee.y, z: flee.z, duration: 0.26, ease: 'power2.in' }, 0.42);
    s.tl.to(gh.obj.scale, { x: 0.35, y: 0.35, z: 0.35, duration: 0.26, ease: 'power2.in' }, 0.42);
    sfx(s, 0.4, 'card_whoosh', 0.3, 1.6);
    s.drop(gh.obj, 0.58, 0.1);
    s.drop(base, 0.72, 0.18);
  },

  // Groot — a twig sprouts from the slab's corner, a tiny flower blooms on it and glowing spores drift up: "IO SONO GROOT."
  groot: (s) => {
    const wood = solidMat(s, '#6D4C35', { metal: 0.05, rough: 0.9 });
    const leafM = solidMat(s, '#7CB342', { metal: 0.05, rough: 0.6, emissive: '#2E5A10', emissiveIntensity: 0.4 });
    const petalM = solidMat(s, '#F8D7E6', { metal: 0, rough: 0.5, emissive: '#5A2A3A', emissiveIntensity: 0.35 });
    const heartM = solidMat(s, '#FBC02D', { metal: 0.1, rough: 0.4, emissive: '#7A5A00', emissiveIntensity: 0.6 });
    const root = rig(s, s.p(0.38, 0.78, 0));
    const segGeo = new THREE.CylinderGeometry(0.016, 0.026, 0.26, 7);
    segGeo.translate(0, 0.13, 0);
    const seg1 = prop(s, segGeo, wood, undefined, root);
    seg1.rotation.z = -0.55;
    const seg2 = prop(s, segGeo, wood, [0, 0.25, 0], seg1);
    seg2.rotation.z = 0.75;
    const leafGeo = shapeGeo([[0, 0], [0.05, 0.028], [0.1, 0], [0.05, -0.028]], 0.006);
    const leaf1 = prop(s, leafGeo, leafM, [0.045, 0.16, 0], seg1);
    leaf1.rotation.z = 0.5;
    const leaf2 = prop(s, leafGeo, leafM, [-0.045, 0.1, 0], seg2);
    leaf2.rotation.z = Math.PI - 0.5;
    const flower = s.fx.add(new THREE.Group(), seg2);
    flower.position.y = 0.27;
    const petalGeo = new THREE.SphereGeometry(0.03, 10, 8);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * TAU;
      const p = prop(s, petalGeo, petalM, [Math.cos(a) * 0.034, Math.sin(a) * 0.034, 0], flower);
      p.rotation.z = a;
      p.scale.set(1, 0.55, 0.35);
    }
    prop(s, new THREE.SphereGeometry(0.019, 10, 8), heartM, [0, 0, 0.008], flower);
    popIn(s, seg1, 0, 0.16, 1, 'back.out(1.8)');
    popIn(s, seg2, 0.12, 0.16, 0.85, 'back.out(1.8)');
    popIn(s, leaf1, 0.14, 0.12, 1.55);
    popIn(s, leaf2, 0.24, 0.12, 1.58);
    popIn(s, flower, 0.3, 0.2, 2.06, 'back.out(2.1)');
    s.tl.to(flower.rotation, { z: 1.2, duration: 0.6, ease: 'power2.out' }, 0.3);
    s.at(0.42, () => {
      const p = flower.getWorldPosition(new THREE.Vector3());
      motes(s, p, { color: ['#FFE9A8', '#C6F07A'], count: 26, spread: 0.2, speed: [0.2, 0.7], life: [0.8, 1.4], gravity: -0.35 });
      glint(s, p, { color: '#FFF4D0', size: 0.22 });
      s.fx.light(p, { color: '#C6F07A', intensity: 8, duration: 0.6, distance: 2 });
    });
    sfx(s, 0.3, 'synergy_link', 0.3, 1.4);
    word(s, 'IO SONO GROOT.', { t: 0.22, w: 1.58, where: 'below', fill: '#EFE4CC', stroke: '#3E2A1E', hold: 0.5 });
    s.drop(root, 0.95, 0.2);
  },

  // Po — a bamboo steamer pops its lid in a puff of steam and two dumplings hop out: SKADOOSH!
  'po-kung-fu-panda': (s) => {
    const bamboo = solidMat(s, '#C8A165', { metal: 0.05, rough: 0.8 });
    const rim = solidMat(s, '#8A6A3A', { metal: 0.05, rough: 0.7 });
    const dough = solidMat(s, '#F4EEE2', { metal: 0, rough: 0.55 });
    const seat = floorAt(s, 0.8, 0.28, 0.06);
    const base = upright(s, seat);
    prop(s, new THREE.CylinderGeometry(0.17, 0.17, 0.11, 28), bamboo, undefined, base);
    prop(s, new THREE.TorusGeometry(0.172, 0.01, 6, 28), rim, [0, 0.03, 0], base).rotation.x = Math.PI / 2;
    const lid = s.fx.add(new THREE.Group(), base);
    lid.position.y = 0.075;
    prop(s, new THREE.CylinderGeometry(0.18, 0.18, 0.035, 28), bamboo, undefined, lid);
    prop(s, new THREE.SphereGeometry(0.024, 10, 8), rim, [0, 0.028, 0], lid);
    popIn(s, base, 0, 0.14);
    s.tl.to(lid.position, { y: 0.45, x: 0.12, duration: 0.18, ease: 'power2.out' }, 0.14);
    s.tl.to(lid.rotation, { z: -1.1, x: 0.5, duration: 0.3, ease: 'power1.out' }, 0.14);
    s.tl.to(lid.position, { y: 0.02, x: 0.3, duration: 0.22, ease: 'power2.in' }, 0.32);
    const top = seat.clone().setY(seat.y + 0.1);
    s.at(0.14, () => smoke(s, top, { color: ['#FFFFFF', '#EEE8DE'], count: 9, spread: 0.08, size: [0.1, 0.2], rise: [0.6, 1.2], opacity: [0.25, 0.4] }));
    sfx(s, 0.14, 'ui_click', 0.5, 0.6);
    const geo = new THREE.SphereGeometry(0.055, 14, 10);
    [floorAt(s, 0.45, 0.62, 0.045), floorAt(s, 1.12, 0.55, 0.045)].forEach((land, i) => {
      const d = prop(s, geo, dough, top);
      d.scale.set(1, 0.78, 1);
      const t = 0.18 + i * 0.07;
      fly(s, d, { from: top, to: land, t, dur: 0.3, arc: 0.3, ease: 'none', spin: [0, 0, i ? -6 : 6] });
      s.tl.to(d.position, { y: land.y + 0.06, duration: 0.07, yoyo: true, repeat: 1, ease: 'power1.out' }, t + 0.3);
      s.drop(d, 0.88, 0.15);
    });
    word(s, 'SKADOOSH!', { t: 0.2, w: 1.35, fill: '#FBC02D', stroke: '#212121', skew: -0.14, hold: 0.48 });
    sfx(s, 0.2, 'vfx_halftone', 0.4, 1.15);
    s.drop(base, 0.88, 0.15);
  },

  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Gon — Jajanken: "JAN… KEN…" while nen pools at his side, then "GU!": a rock fist of light slams out.
  'gon-freecss': (s) => {
    const at = s.p(0.88, -0.08, 0.2);
    const orb = glowMat(s, '#B9F57A', { intensity: 2.6, opacity: 0, fresnel: true });
    const ball = prop(s, new THREE.SphereGeometry(0.11, 20, 14), orb.material, at);
    ball.scale.setScalar(0.2);
    glowTo(s, orb, 0, 1, 0.1);
    s.tl.fromTo(ball.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1.3, y: 1.3, z: 1.3, duration: 0.32, ease: 'power2.in', immediateRender: false }, 0);
    burst(s, {
      count: 22,
      at,
      spread: 0.5,
      velocity: { radial: [-1.8, -1.1] },
      life: [0.22, 0.3],
      size: [0.012, 0.024],
      color: ['#B9F57A', '#F4F4F4'],
      shape: 'spark',
      stretch: 0.05,
      intensity: [1.8, 2.6],
    });
    s.fx.light(at, { color: '#9CF06A', intensity: 14, attack: 0.3, duration: 0.6, distance: 2.5 });
    sfx(s, 0, 'mythic_charge', 0.3, 1.4);
    word(s, 'JAN… KEN…', { t: 0, w: 1.15, fill: '#F4F4F4', stroke: '#1E5A22', skew: -0.12, hold: 0.2 });
    s.drop(ball, 0.34, 0.05);
    const fist = emblem(s, drawFist, { t: 0.34, w: 0.72, aspect: 1.15, at, blend: 'alpha', hold: 0.32, pop: 0.1, ease: 'back.out(3)', drift: 1.1 });
    const push = at.clone().addScaledVector(s.right, 0.12);
    s.tl.to(fist.obj.position, { x: push.x, y: push.y, z: push.z, duration: 0.12, ease: 'power3.out' }, 0.34);
    s.at(0.34, () => {
      sparks(s, at, { color: ['#D8FFB0', '#FFFFFF'], count: 22, dir: s.right, cone: 0.9, speed: [3, 6.5] });
      streaks(s, at, s.right, { count: 10, spread: [0.05, 0.25, 0.1], color: ['#B9F57A', '#FFFFFF'] });
      s.fx.shock(at, { strength: 0.03, radius: 0.25, duration: 0.35 });
      s.fx.shake(0.18);
      s.fx.light(at, { color: '#C8FF8A', intensity: 28, duration: 0.35, distance: 3 });
    });
    sfx(s, 0.34, 'mythic_punch', 0.45, 1.15);
  },

  // Kamina — his pointy shades spin in and land on a flaming Dai-Gurren skull behind him: "CHI DIAVOLO CREDI CHE IO SIA?!"
  kamina: (s) => {
    emblem(s, drawGurrenSkull, { t: 0, w: 1.9, at: s.p(0, 1.0, -0.5), blend: 'alpha', pop: 0.2, ease: 'back.out(1.8)', hold: 0.5, drift: 1.05 });
    const from = s.p(-1.9, 1.3, 0.3);
    const eyes = s.p(0, 0.95, -0.42);
    const shades = rig(s, from);
    const lens = prop(
      s,
      shapeGeo(SHADES, 0.025, 0.006),
      solidMat(s, '#F2461E', { metal: 0.35, rough: 0.16, emissive: '#7A1A05', emissiveIntensity: 0.6 }),
      undefined,
      shades,
    );
    lens.rotation.z = 3 * TAU;
    fly(s, shades, { from, to: eyes, t: 0, dur: 0.28, arc: 0.12, ease: 'power2.out', trail: { color: '#FFB300', width: 0.05, length: 10 } });
    s.tl.to(lens.rotation, { z: 0, duration: 0.28, ease: 'power2.out' }, 0);
    s.at(0.28, () => {
      glint(s, s.p(0.32, 1.12, -0.38), { color: '#FFE0A0', size: 0.34 });
      s.fx.light(eyes, { color: '#FF7A1A', intensity: 22, duration: 0.5, distance: 3 });
    });
    sfx(s, 0.27, 'mythic_sword_draw', 0.3, 1.7);
    s.drop(shades, 0.72, 0.2);
    emblem(s, drawShout, { t: 0.3, w: 1.6, aspect: 0.36, px: 512, at: s.p(0, -1.08, 0.18), blend: 'alpha', pop: 0.14, ease: 'back.out(3)', hold: 0.4 });
    s.at(0.3, () => {
      embers(s, s.p(-0.75, 0.5, -0.3), { color: ['#FF7A1A', '#FFB300'], count: 12 });
      embers(s, s.p(0.75, 0.5, -0.3), { color: ['#FF7A1A', '#FFB300'], count: 12 });
      s.fx.shake(0.12);
    });
    sfx(s, 0.3, 'vfx_flame', 0.35, 0.9);
  },

  // Kenpachi — the bells in his hair jingle, he tears off his eyepatch and his yellow skull-shaped reiatsu erupts behind him.
  'kenpachi-zaraki': (s) => {
    const hair = rig(s, s.p(0, 0.86, 0.12));
    const gold = solidMat(s, '#E8C547', { metal: 0.95, rough: 0.2, emissive: '#4A3A08', emissiveIntensity: 0.5 });
    const bellGeo = new THREE.CylinderGeometry(0.035, 0.085, 0.12, 12);
    const knobGeo = new THREE.SphereGeometry(0.03, 8, 6);
    const spots: [number, number][] = [[-0.38, 0.04], [-0.13, 0.12], [0.14, 0.11], [0.39, 0.04]];
    spots.forEach(([x, y], i) => {
      const bell = s.fx.add(new THREE.Group(), hair);
      bell.position.set(x, y, 0);
      prop(s, bellGeo, gold, undefined, bell);
      prop(s, knobGeo, gold, [0, 0.075, 0], bell);
      popIn(s, bell, i * 0.03, 0.1);
      s.tl.fromTo(bell.rotation, { z: -0.5 }, { z: 0.5, duration: 0.055, yoyo: true, repeat: 5, ease: 'sine.inOut', immediateRender: false }, 0.04 + i * 0.02);
    });
    sfx(s, 0.03, 'mythic_coin', 0.22, 2.1);
    s.drop(hair, 0.44, 0.12);
    // the eyepatch: in front of the glass for barely a tenth of a second, then torn away
    const patchAt = s.p(0.17, 0.42, 0.14);
    const patch = rig(s, patchAt);
    const black = solidMat(s, '#121214', { metal: 0.3, rough: 0.35 });
    prop(s, shapeGeo(PATCH, 0.014, 0.004), black, undefined, patch);
    prop(s, new THREE.BoxGeometry(0.5, 0.009, 0.009), black, [0, 0.03, -0.004], patch).rotation.z = -0.1;
    popIn(s, patch, 0.2, 0.04, 1, 'power2.out');
    fly(s, patch, { from: patchAt, to: s.p(1.7, 1.45, 0.45), t: 0.24, dur: 0.18, ease: 'power2.out', spin: [8, 3, 18] });
    park(patch, patchAt);
    s.drop(patch, 0.42, 0.04);
    emblem(s, drawReiatsu, { t: 0.26, w: 1.7, at: s.p(0, 1.15, -0.5), blend: 'add', pop: 0.14, ease: 'back.out(1.6)', hold: 0.38, drift: 1.12 });
    s.at(0.26, () => {
      sparks(s, s.p(-0.6, 0.4, -0.1), { color: ['#FFE27A', '#FFFFFF'], count: 12, dir: dirOf(s, -1, 0.6), cone: 0.8 });
      sparks(s, s.p(0.6, 0.4, -0.1), { color: ['#FFE27A', '#FFFFFF'], count: 12, dir: dirOf(s, 1, 0.6), cone: 0.8 });
      s.fx.shake(0.22);
      s.fx.shock(s.center, { strength: 0.035, radius: 0.5, duration: 0.45 });
      s.fx.light(s.p(0, 0.6, -0.4), { color: '#FFE066', intensity: 34, duration: 0.6, distance: 5 });
    });
    sfx(s, 0.26, 'mythic_rumble', 0.4, 1.3);
  },

  // Yusuke — Spirit Gun: a finger-gun of spirit energy charges at his side and fires the REIGAN in a cyan blast.
  'yusuke-urameshi': (s) => {
    const handAt = s.p(0.84, -0.05, 0.1);
    const tip = s.p(1.07, -0.024, 0.1);
    const hand = sprite(s, { w: 0.5, aspect: 0.7, at: handAt, blend: 'alpha', opacity: 0, draw: drawFingerGun });
    s.tl.to(hand.mat, { opacity: 1, duration: 0.08 }, 0);
    s.tl.fromTo(hand.obj.scale, { x: 0.6, y: 0.6, z: 0.6 }, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(2)', immediateRender: false }, 0);
    const orb = rig(s, tip);
    prop(s, new THREE.SphereGeometry(0.08, 18, 12), glowMat(s, '#48C1FF', { intensity: 2.4, fresnel: true }).material, undefined, orb);
    prop(s, new THREE.SphereGeometry(0.04, 12, 8), glowMat(s, '#E8FBFF', { intensity: 3 }).material, undefined, orb);
    popIn(s, orb, 0.04, 0.3, 1.3, 'power2.in');
    burst(s, {
      count: 20,
      at: tip,
      spread: 0.45,
      velocity: { radial: [-1.6, -1.0] },
      life: [0.22, 0.3],
      size: [0.01, 0.02],
      color: ['#48C1FF', '#E8FBFF'],
      shape: 'spark',
      stretch: 0.05,
      intensity: [1.8, 2.6],
      delay: [0.02, 0.12],
    });
    s.fx.light(tip, { color: '#48C1FF', intensity: 16, attack: 0.3, duration: 0.6, distance: 3 });
    sfx(s, 0.02, 'mythic_charge', 0.28, 1.5);
    s.at(0.34, () => {
      s.fx.beam(tip, s.p(3.4, 0.3, 0.5), { color: '#48C1FF', width: 0.09, duration: 0.32, intensity: 3, attack: 0.03 });
      sparks(s, tip, { color: ['#E8FBFF', '#48C1FF'], count: 14, dir: s.right, cone: 0.8, speed: [3, 6] });
      streaks(s, tip, dirOf(s, 1, 0.1), { count: 10, spread: 0.1, color: ['#48C1FF', '#FFFFFF'] });
      s.fx.shock(tip, { strength: 0.03, radius: 0.22, duration: 0.3 });
      s.fx.shake(0.18);
      s.fx.fov(2);
    });
    sfx(s, 0.34, 'mythic_laser', 0.35, 1.25);
    s.drop(orb, 0.34, 0.05);
    // recoil
    s.tl.to(hand.mesh.rotation, { z: 0.35, duration: 0.06, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.34);
    s.drop(hand.obj, 0.72, 0.18);
    word(s, '霊丸!', { t: 0.34, w: 0.95, aspect: 0.45, font: 'cjk', fill: '#E8FBFF', stroke: '#1B5E20', halo: '#48C1FF', hold: 0.38 });
  },

  // Kiryu — the Dragon of Dojima tattoo uncoils behind him, then a karaoke mic pops up with a burst of "Baka Mitai" notes.
  'kazuma-kiryu': (s) => {
    emblem(s, drawDragon, { t: 0, w: 2.4, aspect: 0.75, px: 512, at: s.p(0, 0.25, -0.55), blend: 'alpha', opacity: 0.95, pop: 0.24, ease: 'power3.out', hold: 0.45, drift: 1.06 });
    embers(s, s.p(-0.7, -0.2, -0.2), { color: ['#3A6FD8', '#9FC2FF'], count: 10 });
    embers(s, s.p(0.7, -0.2, -0.2), { color: ['#3A6FD8', '#9FC2FF'], count: 10 });
    sfx(s, 0, 'card_whoosh', 0.35, 0.7);
    const mic = rig(s, s.p(-0.84, -0.3, 0.25));
    const hold = s.fx.add(new THREE.Group(), mic);
    hold.rotation.z = 0.3;
    prop(s, new THREE.CylinderGeometry(0.026, 0.019, 0.26, 12), solidMat(s, '#18181A', { metal: 0.5, rough: 0.4 }), [0, -0.13, 0], hold);
    prop(s, new THREE.SphereGeometry(0.058, 16, 12), solidMat(s, '#C9CDD2', { metal: 0.9, rough: 0.38 }), [0, 0.035, 0], hold);
    prop(s, new THREE.TorusGeometry(0.05, 0.008, 6, 20), solidMat(s, '#D4AF37', { metal: 0.9, rough: 0.25 }), [0, 0, 0], hold).rotation.x = Math.PI / 2;
    popIn(s, mic, 0.3, 0.14, 2.2);
    s.tl.to(hold.rotation, { z: -0.15, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.42);
    const notes = emblem(s, drawNotes, { t: 0.38, w: 0.62, at: s.p(-0.9, 0.22, 0.18), blend: 'alpha', hold: 0.42, pop: 0.14 });
    s.tl.to(notes.obj.position, { y: notes.obj.position.y + 0.25, duration: 0.8, ease: 'power1.out' }, 0.38);
    s.tl.to(notes.mesh.rotation, { z: 0.15, duration: 0.15, yoyo: true, repeat: 4, ease: 'sine.inOut' }, 0.38);
    sfx(s, 0.38, 'rarity_rare', 0.3, 1.2);
    s.drop(mic, 0.9, 0.15);
  },

  // Ryu — his red headband tails whip in the wind, then HADOKEN: a blue fireball surges out across the frame.
  ryu: (s) => {
    const knot = rig(s, s.p(-0.42, 0.72, -0.1));
    const cloth = solidMat(s, '#C8102E', { metal: 0.05, rough: 0.7 });
    const tails: [number, number, number][] = [
      [Math.PI - 0.18, 0.62, 0],
      [Math.PI + 0.12, 0.5, 1.7],
    ];
    tails.forEach(([ang, len, ph], i) => {
      const geo = shapeGeo(tailPts(len, 0.045, ph), 0.008);
      geo.translate(len / 2, 0, 0);
      const tail = prop(s, geo, cloth, undefined, knot);
      tail.rotation.z = ang;
      s.tl.to(tail.rotation, { z: ang + (i ? -0.22 : 0.22), duration: 0.08, yoyo: true, repeat: 7, ease: 'sine.inOut' }, 0);
    });
    popIn(s, knot, 0, 0.12, 1, 'power2.out');
    s.drop(knot, 0.8, 0.15);
    streaks(s, s.p(-0.9, 0.7, -0.1), dirOf(s, -1, 0.05), { count: 8, spread: [0.25, 0.12, 0.05], color: ['#FFFFFF', '#FFD6D6'], speed: [5, 9] });
    // Hadoken
    const from = s.p(0.62, -0.12, 0.28);
    const ball = rig(s, from);
    prop(s, new THREE.SphereGeometry(0.07, 16, 12), glowMat(s, '#E6F3FF', { intensity: 3 }).material, undefined, ball);
    prop(s, new THREE.SphereGeometry(0.14, 20, 14), glowMat(s, '#4FA3FF', { intensity: 2.4, fresnel: true }).material, undefined, ball);
    const swirl = prop(s, new THREE.TorusGeometry(0.15, 0.014, 6, 32), glowMat(s, '#D8ECFF', { intensity: 2.4 }).material, undefined, ball);
    s.tl.to(swirl.rotation, { z: '+=30', x: '+=6', duration: 0.6, ease: 'none' }, 0.18);
    popIn(s, ball, 0.18, 0.08, 1, 'power2.out');
    s.at(0.18, () => glint(s, from, { color: '#BFE0FF', size: 0.3 }));
    fly(s, ball, { from, to: s.p(2.9, 0.06, 0.55), t: 0.24, dur: 0.34, ease: 'power1.in', trail: { color: '#4FA3FF', width: 0.16, length: 14, intensity: 1.6 } });
    park(ball, from);
    s.at(0.26, () => {
      streaks(s, from, dirOf(s, 1, 0.03), { count: 12, spread: 0.15, color: ['#4FA3FF', '#FFFFFF'] });
      sparks(s, from, { color: ['#D8ECFF', '#4FA3FF'], count: 12, dir: s.right, cone: 1, speed: [2, 4.5] });
      s.fx.shake(0.12);
      s.fx.light(from, { color: '#4FA3FF', intensity: 22, duration: 0.45, distance: 3 });
    });
    s.drop(ball, 0.6, 0.04);
    word(s, 'HADOKEN!', { t: 0.22, w: 1.35, fill: '#FFFFFF', stroke: '#C8102E', halo: '#4FA3FF', italic: true, skew: -0.22, hold: 0.42 });
    sfx(s, 0.18, 'vfx_cosmic', 0.25, 1.5);
    sfx(s, 0.24, 'card_whoosh', 0.45, 0.75);
  },

  // Solaire — a golden summon sign scrawls itself on the pedestal, then a 3D sun blazes up behind him: "LODE AL SOLE! \[T]/"
  solaire: (s) => {
    emblem(s, drawSummon(s.rng), { t: 0, where: 'floor', w: 1.5, blend: 'add', pop: 0.25, ease: 'power2.out', hold: 0.55, spin: 0.5 });
    burst(s, {
      count: 20,
      at: floorAt(s, 0, 0, 0.02),
      ring: { radius: [0.5, 0.62], axis: 'y' },
      velocity: { dir: [0, 1, 0], cone: 0.15, speed: [0.4, 1.1] },
      life: [0.5, 0.9],
      size: [0.014, 0.026],
      color: ['#FFE9A8', '#FBC02D'],
      shape: 'dot',
      intensity: [1.8, 2.6],
      drag: 0.8,
    });
    sfx(s, 0.02, 'synergy_link', 0.3, 0.85);
    const sun = rig(s, s.p(0, 0.12, -0.5));
    const spin = s.fx.add(new THREE.Group(), sun);
    prop(s, new THREE.SphereGeometry(0.62, 24, 16), glowMat(s, '#FFD54A', { intensity: 2, opacity: 0.75, fresnel: true }).material, undefined, spin);
    const rayGeo = new THREE.ConeGeometry(0.07, 0.5, 4);
    rayGeo.translate(0, 0.25, 0);
    const rayM = glowMat(s, '#FFE08A', { intensity: 2.4 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const ray = prop(s, rayGeo, rayM.material, [Math.cos(a) * 0.75, Math.sin(a) * 0.75, 0], spin);
      ray.rotation.z = a - Math.PI / 2;
      if (i % 2) ray.scale.set(0.8, 0.65, 0.8);
    }
    popIn(s, sun, 0.24, 0.24, 1, 'back.out(1.6)');
    s.tl.to(spin.rotation, { z: -0.6, duration: 0.7, ease: 'power1.out' }, 0.24);
    s.at(0.24, () => s.fx.light(s.p(0, 0.3, -0.2), { color: '#FFD54A', intensity: 30, attack: 0.08, duration: 0.6, distance: 5 }));
    sfx(s, 0.24, 'mythic_star', 0.3, 1.15);
    s.drop(sun, 0.82, 0.2);
    word(s, 'LODE AL SOLE! \\[T]/', { t: 0.3, w: 1.6, fill: '#FFF6D0', stroke: '#8A5A00', halo: '#FBC02D', hold: 0.42 });
  },

  // Green Lantern — the power ring whips in and flares, then a hard-light boxing-glove construct punches out beside him.
  'green-lantern': (s) => {
    const ringAt = s.p(0.66, 0.02, 0.2);
    const from = s.p(-1.5, 1.15, 0.1);
    const ring = rig(s, from);
    prop(s, new THREE.TorusGeometry(0.065, 0.016, 10, 28), solidMat(s, '#1FBF68', { metal: 0.7, rough: 0.2, emissive: '#00A651', emissiveIntensity: 1.2 }), undefined, ring);
    prop(s, new THREE.BoxGeometry(0.05, 0.045, 0.03), glowMat(s, '#7CFFB0', { intensity: 2.6 }).material, [0, 0.078, 0], ring);
    fly(s, ring, { from, to: ringAt, t: 0, dur: 0.26, arc: 0.25, ease: 'power2.out', spin: [0, (2 * TAU) / 0.26, 0], trail: { color: '#3CFF8A', width: 0.05, length: 12 } });
    s.at(0.26, () => {
      glint(s, ringAt, { color: '#B8FFD0', size: 0.32 });
      s.fx.light(ringAt, { color: '#3CFF8A', intensity: 22, duration: 0.5, distance: 3 });
    });
    sfx(s, 0.26, 'synergy_link', 0.3, 1.5);
    // the construct
    const glove = rig(s, ringAt);
    const shellM = glowMat(s, '#3CFF8A', { intensity: 2.2, fresnel: true });
    const fillM = glowMat(s, '#00A651', { intensity: 1.1, opacity: 0.35 });
    prop(s, new THREE.SphereGeometry(0.16, 20, 14), shellM.material, undefined, glove).scale.set(1.2, 1, 0.9);
    prop(s, new THREE.SphereGeometry(0.15, 16, 12), fillM.material, undefined, glove).scale.set(1.15, 0.95, 0.85);
    prop(s, new THREE.SphereGeometry(0.06, 12, 8), shellM.material, [0.04, 0.12, 0.08], glove);
    prop(s, new THREE.CylinderGeometry(0.11, 0.125, 0.2, 18, 1, true), shellM.material, [-0.24, 0, 0], glove).rotation.z = Math.PI / 2;
    popIn(s, glove, 0.3, 0.1, 1, 'power3.out');
    const out = s.p(1.62, 0.06, 0.08);
    s.tl.fromTo(glove.position, { x: ringAt.x, y: ringAt.y, z: ringAt.z }, { x: out.x, y: out.y, z: out.z, duration: 0.13, ease: 'power4.out', immediateRender: false }, 0.3);
    s.at(0.34, () => {
      streaks(s, ringAt, s.right, { count: 12, spread: 0.12, color: ['#3CFF8A', '#E0FFE8'] });
      sparks(s, out, { color: ['#B8FFD0', '#3CFF8A'], count: 14, dir: s.right, cone: 1, speed: [2.5, 5] });
      s.fx.shake(0.15);
      s.fx.fov(1.5);
    });
    sfx(s, 0.3, 'mythic_punch', 0.4, 1.25);
    s.tl.to(glove.position, { x: ringAt.x, y: ringAt.y, z: ringAt.z, duration: 0.2, ease: 'power2.in' }, 0.56);
    s.tl.to(glove.scale, { x: 0.2, y: 0.2, z: 0.2, duration: 0.2, ease: 'power2.in' }, 0.56);
    s.drop(glove, 0.74, 0.06);
    s.drop(ring, 0.86, 0.15);
  },

  // Swamp Thing — roots crawl over the pedestal and bog bubbles rise, then two red eyes open in the murk behind him and blink.
  'swamp-thing': (s) => {
    emblem(s, drawRoots(s.rng), { t: 0, where: 'floor', w: 2.1, px: 512, blend: 'alpha', pop: 0.4, ease: 'power2.out', hold: 0.45 });
    burst(s, {
      count: 14,
      at: floorAt(s, 0, 0, 0.03),
      ring: { radius: [0.3, 0.85], axis: 'y' },
      velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.12, 0.35] },
      life: [0.35, 0.7],
      size: [0.03, 0.06],
      color: ['#A3C940', '#6F9A2E'],
      shape: 'ring',
      intensity: [0.9, 1.4],
      delay: [0, 0.4],
    });
    flakes(s, s.p(0, -0.84, 0.02), {
      color: ['#3E6B2F', '#5B7F3A', '#2B3A1E'],
      count: 10,
      spread: [0.45, 0.02, 0.05],
      shape: 'square',
      size: [0.018, 0.035],
      speed: [0.05, 0.2],
      dir: [0, -1, 0],
      cone: 0.3,
      gravity: 3,
      life: [0.6, 1.0],
    });
    s.at(0.16, () => smoke(s, s.p(0, 1.0, -0.5), { color: ['#16220F', '#22331A'], count: 8, spread: 0.35, size: [0.35, 0.6], rise: [0.05, 0.25], opacity: [0.35, 0.5] }));
    const eyes = sprite(s, { w: 0.72, aspect: 0.34, at: s.p(0, 1.05, -0.32), blend: 'add', opacity: 0, draw: drawRedEyes });
    s.tl.to(eyes.mat, { opacity: 1, duration: 0.06 }, 0.3);
    s.tl.to(eyes.mat, { opacity: 0.4, duration: 0.03, yoyo: true, repeat: 1 }, 0.38);
    s.tl.to(eyes.mesh.scale, { y: 0.08, duration: 0.05, yoyo: true, repeat: 1, ease: 'power2.in' }, 0.58);
    s.at(0.3, () => s.fx.light(s.p(0, 1.0, -0.2), { color: '#FF2A1A', intensity: 8, duration: 0.6, distance: 2.5 }));
    sfx(s, 0.3, 'vfx_shadow', 0.35, 0.65);
    s.drop(eyes.obj, 0.82, 0.12);
  },

  /* ── epics: small set pieces ─────────────────────────────────────────── */

  // Hashirama — Mokuton: 木遁 flares and a ring of living tree trunks bursts out of the pedestal behind him, shedding leaves.
  'hashirama-senju': (s) => {
    word(s, '木遁', { t: 0, w: 0.9, aspect: 0.5, font: 'cjk', fill: '#F3E9CC', stroke: '#1E3A12', halo: '#8EE06A', hold: 0.45 });
    const forest = s.fx.add(new THREE.Group());
    const bark = solidMat(s, '#6B4A2B', { metal: 0.05, rough: 0.92 });
    const leafM = solidMat(s, '#3E8A2A', { metal: 0.05, rough: 0.8, emissive: '#1E5210', emissiveIntensity: 0.55 });
    const geo = new THREE.CylinderGeometry(0.1, 0.17, 1, 9);
    geo.translate(0, 0.5, 0);
    const crownGeo = new THREE.IcosahedronGeometry(0.2, 0);
    const tops: THREE.Vector3[] = [];
    const N = 7;
    for (let i = 0; i < N; i++) {
      const a = Math.PI + 0.12 + (i / (N - 1)) * (Math.PI - 0.24);
      const R = 0.95 + s.rng() * 0.2;
      const base = floorAt(s, Math.cos(a) * R, Math.sin(a) * R * 0.8, -0.02);
      const g = upright(s, base, forest);
      g.rotation.z = -Math.cos(a) * 0.22;
      const H = 1.05 + s.rng() * 0.6;
      const trunk = prop(s, geo, bark, undefined, g);
      trunk.scale.set(1, 0.001, 1);
      const t = 0.05 + i * 0.035;
      s.tl.to(trunk.scale, { y: H, duration: 0.2, ease: 'back.out(1.5)' }, t);
      s.tl.to(trunk.scale, { y: 0.001, duration: 0.22, ease: 'power2.in' }, 0.66 + i * 0.015);
      // a leafy crown bursts open on top once the trunk is up, and folds away before it sinks
      const crown = prop(s, crownGeo, leafM, [0, H - 0.04, 0], g);
      crown.rotation.set(s.rng() * TAU, s.rng() * TAU, 0);
      popIn(s, crown, t + 0.12, 0.16, 1 + s.rng() * 0.3);
      s.tl.to(crown.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.12, ease: 'power2.in' }, 0.6 + i * 0.015);
      s.at(t, () => {
        smoke(s, base, { color: ['#8C7B66', '#6A5D4C'], count: 4, spread: 0.08, size: [0.12, 0.2], rise: [0.3, 0.7] });
        shards(s, base, { color: ['#5A3E24', '#CFC7B8'], count: 4, speed: [1, 2.2], size: [0.02, 0.035] });
      });
      tops.push(base.clone().setY(base.y + H));
    }
    s.at(0.3, () => {
      for (let i = 0; i < tops.length; i += 2) {
        flakes(s, tops[i]!, { color: ['#4E9A2E', '#7CC24E', '#C8A165'], count: 14, spread: 0.22, shape: 'feather', size: [0.07, 0.12], speed: [0.2, 0.8], gravity: 1.1, life: [0.9, 1.4] });
      }
    });
    s.at(0.05, () => s.fx.light(s.disc.clone().setY(s.disc.y + 0.5), { color: '#9BE27A', intensity: 18, attack: 0.1, duration: 0.8, distance: 4 }));
    s.at(0.08, () => s.fx.shake(0.12));
    sfx(s, 0.06, 'mythic_rumble', 0.38, 1.15);
    sfx(s, 0.1, 'clash_crack', 0.3, 0.55);
    s.drop(forest, 0.92, 0.1);
  },

  // Netero — gratitude first: a prayer clap, the many-armed golden Bodhisattva rises behind him, and its giant palm slams the table.
  'isaac-netero': (s) => {
    emblem(s, drawKannon, { t: 0, w: 2.7, px: 512, at: s.p(0, 0.25, -0.6), blend: 'add', opacity: 0.9, pop: 0.28, ease: 'power3.out', hold: 0.5, drift: 1.07 });
    word(s, '感謝', { t: 0.02, w: 0.8, aspect: 0.5, font: 'cjk', fill: '#FFF3D0', stroke: '#6B3A1F', halo: '#E8C66B', hold: 0.32 });
    s.at(0.02, () => {
      glint(s, s.p(0, 0.86, 0.1), { color: '#FFE9B0', size: 0.4 });
      motes(s, s.p(0, 0.9, 0), { color: ['#FFE9B0', '#E8C66B'], count: 14, spread: 0.25 });
    });
    sfx(s, 0.02, 'clash_hit', 0.25, 1.7);
    const hover = floorAt(s, 1.0, 0.05, 1.3);
    // tilted toward the camera, its wrist edge touches down: the group lands a little above the floor
    const land = floorAt(s, 1.0, 0.05, 0.24);
    const hit = floorAt(s, 1.0, 0.05, 0.05);
    const g = upright(s, hover);
    const palm = prop(s, shapeGeo(HAND, 0.06, 0.012), solidMat(s, '#E8C66B', { metal: 0.85, rough: 0.3, emissive: '#7A5A10', emissiveIntensity: 0.8 }), undefined, g);
    palm.rotation.x = -1.25;
    palm.scale.setScalar(1.8);
    popIn(s, g, 0.24, 0.08, 1, 'power2.out');
    s.tl.to(g.position, { y: land.y, duration: 0.12, ease: 'power4.in' }, 0.32);
    s.at(0.44, () => {
      s.fx.crack(floorAt(s, 1.0, 0.05, 0.004), { color: '#FFD27A', radius: 0.6, duration: 0.8, intensity: 1.5 });
      smoke(s, hit, { color: ['#B8A98E', '#8C7E68'], count: 10, spread: 0.3, size: [0.16, 0.3], rise: [0.3, 0.9] });
      shards(s, hit, { color: ['#CFC7B8', '#6E6A64', '#E8C66B'], count: 14, speed: [1.5, 3.4] });
      s.fx.shock(hit, { strength: 0.04, radius: 0.35, duration: 0.4 });
      s.fx.shake(0.22);
      s.fx.hitStop(0.04, 0.08);
      s.fx.light(hit.clone().setY(hit.y + 0.3), { color: '#FFD98A', intensity: 18, duration: 0.45, distance: 4 });
    });
    sfx(s, 0.44, 'mythic_punch', 0.5, 0.75);
    s.drop(g, 0.9, 0.2);
  },

  // Mob — ESP: a spoon floats up and bends, the meter slams "100%"… then flips to a rainbow "???%" and the spoon snaps.
  'mob-kageyama': (s) => {
    const silver = solidMat(s, '#D9DEE4', { metal: 0.85, rough: 0.2, emissive: '#3FD0FF', emissiveIntensity: 0.5 });
    const spoonAt = s.p(-0.95, -0.1, 0.25);
    const spoon = rig(s, spoonAt);
    prop(s, new THREE.BoxGeometry(0.06, 0.48, 0.02), silver, undefined, spoon);
    const neck = s.fx.add(new THREE.Group(), spoon);
    neck.position.y = 0.24;
    prop(s, new THREE.SphereGeometry(0.1, 14, 10), silver, [0, 0.13, 0], neck).scale.set(0.85, 1.35, 0.3);
    popIn(s, spoon, 0, 0.12);
    const lifted = spoonAt.clone().addScaledVector(s.up, 0.26);
    s.tl.to(spoon.position, { x: lifted.x, y: lifted.y, z: lifted.z, duration: 0.55, ease: 'sine.out' }, 0);
    s.tl.to(neck.rotation, { z: 1.35, duration: 0.2, ease: 'back.out(2)' }, 0.14);
    s.at(0.14, () => s.fx.light(lifted, { color: '#3FD0FF', intensity: 10, duration: 0.5, distance: 2.5 }));
    motes(s, spoonAt, { color: ['#3FD0FF', '#BFF2FF'], count: 16, spread: 0.18, speed: [0.2, 0.6], shape: 'ring' });
    sfx(s, 0.14, 'vfx_mech', 0.22, 1.7);
    // the meter
    const meter = sprite(s, { w: 1.25, aspect: 0.4, px: 512, at: s.p(0, 1.12, 0.08), blend: 'alpha', opacity: 0, draw: drawPct('100%', false) });
    s.tl.set(meter.mat, { opacity: 1 }, 0.3);
    s.tl.fromTo(meter.obj.scale, { x: 1.7, y: 1.7, z: 1.7 }, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'power3.out', immediateRender: false }, 0.3);
    s.at(0.3, () => {
      s.fx.shake(0.14);
      s.fx.shock(meter.obj.position, { strength: 0.025, radius: 0.3, duration: 0.3 });
    });
    sfx(s, 0.3, 'mythic_snap', 0.4, 1);
    s.at(0.56, () => {
      repaint(meter.mat.map, drawPct('???%', true));
      s.fx.shake(0.1);
      burst(s, {
        count: 30,
        at: s.p(0, 0.2, -0.3),
        spread: [0.6, 0.8, 0.1],
        velocity: { radial: [0.8, 1.8] },
        life: [0.4, 0.8],
        size: [0.014, 0.028],
        color: ['#FF5A5A', '#FFC93C', '#7CFF6A', '#3FD0FF', '#B07CFF'],
        shape: 'star',
        intensity: [1.8, 2.6],
        drag: 1.2,
      });
    });
    // the bowl snaps off and tumbles away
    s.tl.to(neck.position, { x: 0.35, y: 0.7, duration: 0.3, ease: 'power2.out' }, 0.56);
    s.tl.to(neck.rotation, { z: 6, duration: 0.3, ease: 'power1.out' }, 0.56);
    s.drop(meter.obj, 0.84, 0.18);
    s.drop(spoon, 0.84, 0.18);
  },

  // Naruto — Kage Bunshin: four shadow clones of the slab poof out of smoke around him, then a Rasengan whirs at his side.
  'naruto-uzumaki': (s) => {
    const spots: [number, number, number][] = [
      [-1.2, 0.02, -0.4],
      [1.2, 0.02, -0.4],
      [-2.15, 0.08, -0.95],
      [2.15, 0.08, -0.95],
    ];
    spots.forEach(([x, y, z], i) => {
      const g = s.fx.ghost(s.ctx.slab, { color: '#FF8A2A', opacity: 0, intensity: 1.4, portrait: 0.9 });
      g.object.position.addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z);
      g.object.scale.multiplyScalar(0.9);
      const at = g.object.position.clone();
      const tIn = 0.02 + i * 0.05;
      const tOut = 0.5 + i * 0.04;
      s.tl.set(g.opacity, { value: 0.8 }, tIn);
      s.tl.to(g.opacity, { value: 0, duration: 0.06 }, tOut);
      s.at(tIn, () => smoke(s, at, { color: ['#FFFFFF', '#E9E4DA'], count: 7, spread: 0.3, size: [0.26, 0.44], rise: [0.2, 0.6], life: [0.45, 0.8], opacity: [0.35, 0.55] }));
      s.at(tOut, () => smoke(s, at, { color: ['#FFFFFF', '#E9E4DA'], count: 5, spread: 0.25, size: [0.22, 0.36], life: [0.35, 0.6], opacity: [0.3, 0.45] }));
      s.at(tOut + 0.1, () => g.dispose());
    });
    s.at(0.02, () => s.fx.light(s.p(0, 0, 0.3), { color: '#FF8A2A', intensity: 14, duration: 0.4, distance: 4 }));
    sfx(s, 0.02, 'vfx_stealth', 0.4, 1.25);
    // Rasengan
    const rAt = s.p(0.72, -0.45, 0.3);
    const ras = rig(s, rAt);
    prop(s, new THREE.SphereGeometry(0.07, 16, 12), glowMat(s, '#E8FBFF', { intensity: 3 }).material, undefined, ras);
    prop(s, new THREE.SphereGeometry(0.13, 20, 14), glowMat(s, '#5EC8FF', { intensity: 2.2, fresnel: true }).material, undefined, ras);
    const ringGeo = new THREE.TorusGeometry(0.145, 0.007, 6, 40);
    const ringM = glowMat(s, '#BFEFFF', { intensity: 2.4 });
    for (let i = 0; i < 3; i++) {
      const pivot = s.fx.add(new THREE.Group(), ras);
      pivot.rotation.set(i * 1.05, i * 0.6, 0);
      const ring = prop(s, ringGeo, ringM.material, undefined, pivot);
      s.tl.to(ring.rotation, { x: `+=${14 + i * 4}`, duration: 0.5, ease: 'none' }, 0.3);
    }
    popIn(s, ras, 0.3, 0.14, 1, 'back.out(2)');
    s.at(0.3, () => {
      s.fx.light(rAt, { color: '#5EC8FF', intensity: 18, attack: 0.05, duration: 0.55, distance: 2.5 });
      burst(s, {
        count: 22,
        at: rAt,
        ring: { radius: [0.16, 0.22], axis: 'z' },
        velocity: { swirl: [3, 4.5] },
        life: [0.2, 0.4],
        size: [0.01, 0.02],
        color: ['#BFEFFF', '#5EC8FF'],
        shape: 'spark',
        stretch: 0.05,
        drag: 1,
        intensity: [2, 3],
      });
    });
    sfx(s, 0.3, 'mythic_drill', 0.28, 1.7);
    s.at(0.78, () => sparks(s, rAt, { color: ['#BFEFFF', '#5EC8FF', '#FFFFFF'], count: 18, speed: [2, 4.5], gravity: 2 }));
    s.drop(ras, 0.78, 0.08);
  },

  // Tatsumaki — a whole skyscraper is torn out of the floor in her green psychic grip, crumpled like paper and flung away.
  tatsumaki: (s) => {
    const rip = floorAt(s, -1.15, -0.45, 0);
    const b = upright(s, rip.clone().setY(rip.y - 0.25));
    const inner = s.fx.add(new THREE.Group(), b);
    const concrete = solidMat(s, '#4A505A', { metal: 0.45, rough: 0.5, emissive: '#0E2A1A', emissiveIntensity: 0.5, opacity: 0 });
    prop(s, new THREE.BoxGeometry(0.3, 1.0, 0.26), concrete, undefined, inner);
    const win = plate(s, inner, drawWindows(s.rng), 0.27, 3.4, 150, 'add');
    win.mesh.position.z = 0.132;
    const aura = glowMat(s, '#5BFF8F', { intensity: 1.6, opacity: 0 });
    prop(s, new THREE.BoxGeometry(0.36, 1.06, 0.32), aura.material, undefined, inner);
    s.tl.to(concrete, { opacity: 1, duration: 0.08 }, 0);
    glowTo(s, aura, 0, 0.3, 0.1);
    const lift = rip.clone().setY(rip.y + 1.25);
    s.tl.to(b.position, { y: lift.y, duration: 0.38, ease: 'power2.out' }, 0);
    s.tl.to(inner.rotation, { z: -0.3, x: 0.15, duration: 0.4, ease: 'sine.inOut' }, 0);
    shards(s, rip, { color: ['#16171A', '#CFC7B8', '#6E6A64'], count: 16, speed: [1.5, 3.2] });
    smoke(s, rip, { color: ['#9C948A', '#6E6A64'], count: 7, spread: 0.2 });
    s.fx.light(lift, { color: '#5BFF8F', intensity: 16, duration: 0.8, attack: 0.15, distance: 4 });
    sfx(s, 0, 'mythic_rumble', 0.35, 0.9);
    // crush
    s.tl.to(inner.scale, { x: 0.55, y: 0.28, z: 0.55, duration: 0.12, ease: 'power3.in' }, 0.42);
    s.tl.to(inner.rotation, { z: 2.4, y: 1.2, duration: 0.24, ease: 'power2.out' }, 0.42);
    glowTo(s, aura, 0.42, 0.7, 0.08);
    s.at(0.54, () => {
      shards(s, lift, { color: ['#4A505A', '#5BFF8F', '#CFE8D8'], count: 18, speed: [1.5, 3.6] });
      s.fx.shake(0.14);
    });
    sfx(s, 0.5, 'clash_crack', 0.4, 0.7);
    // fling
    const away = lift.clone().addScaledVector(s.right, -1.9).addScaledVector(s.up, 1.2).addScaledVector(s.toCam, -0.6);
    s.tl.to(b.position, { x: away.x, y: away.y, z: away.z, duration: 0.28, ease: 'power2.in' }, 0.58);
    s.at(0.6, () => streaks(s, lift, dirOf(s, -1, 0.6), { count: 10, color: ['#5BFF8F', '#E8FFF0'], spread: 0.2 }));
    s.drop(b, 0.84, 0.06);
    // her psychic tornado around the slab
    burst(s, {
      count: 30,
      at: s.p(0, -0.3, 0),
      ring: { radius: [0.75, 0.95], axis: 'y' },
      velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.3, 0.9], swirl: [2.5, 4] },
      life: [0.5, 0.9],
      size: [0.014, 0.028],
      color: ['#5BFF8F', '#BFFFD2'],
      shape: 'spark',
      stretch: 0.05,
      drag: 0.6,
      intensity: [1.8, 2.6],
    });
  },

  // Vegeta — the scouter reads the power level, "8000… 9000… 9001!", and its lens bursts: È PIÙ DI 9000!
  vegeta: (s) => {
    const at = s.p(1.0, 0.45, 0.3);
    const sc = rig(s, at);
    // dark tinted glass: the additive green digits read on it instead of drowning in a blooming green box
    const lensMesh = prop(s, new THREE.BoxGeometry(0.27, 0.18, 0.008), glowMat(s, '#0E4A1E', { intensity: 0.35, opacity: 0.3, blend: 'alpha' }).material, undefined, sc);
    const metal = solidMat(s, '#4A505A', { metal: 0.7, rough: 0.35, emissive: '#1A1E24', emissiveIntensity: 0.6 });
    prop(s, new THREE.BoxGeometry(0.035, 0.22, 0.04), metal, [0.15, -0.01, -0.01], sc);
    prop(s, new THREE.CylinderGeometry(0.05, 0.05, 0.05, 18), metal, [0.19, -0.1, -0.04], sc).rotation.x = Math.PI / 2;
    const read = plate(s, sc, drawReadout('8000'), 0.25, 0.66, 256, 'add');
    read.mesh.position.z = 0.006;
    popIn(s, sc, 0, 0.14, 2.2);
    s.at(0.13, () => repaint(read.tex, drawReadout('9000')));
    s.at(0.25, () => repaint(read.tex, drawReadout('9001!')));
    s.at(0.32, () => repaint(read.tex, drawReadout('ERR')));
    sfx(s, 0.13, 'stat_tick', 0.6, 1.1);
    // overload jitter
    s.tl.to(sc.rotation, { z: sc.rotation.z + 0.08, duration: 0.03, yoyo: true, repeat: 5 }, 0.24);
    s.at(0.38, () => {
      shards(s, at, { color: ['#A8FFB8', '#38FF6A', '#E8FFF0'], count: 22, speed: [1.6, 3.8], size: [0.02, 0.05] });
      sparks(s, at, { color: ['#C8FFB0', '#FFFFFF'], count: 12 });
      glint(s, at, { color: '#C8FFB0', size: 0.4 });
      s.fx.shake(0.16);
      s.fx.fov(2);
      s.fx.light(at, { color: '#F4D35E', intensity: 26, duration: 0.4, distance: 3 });
    });
    sfx(s, 0.38, 'mythic_glass', 0.4, 1.1);
    s.drop(lensMesh, 0.38, 0.02);
    s.drop(read.mesh, 0.38, 0.02);
    const fall = at.clone().addScaledVector(s.up, -0.6).addScaledVector(s.right, 0.3);
    s.tl.to(sc.position, { x: fall.x, y: fall.y, z: fall.z, duration: 0.35, ease: 'power2.in' }, 0.4);
    s.tl.to(sc.rotation, { z: sc.rotation.z - 2.5, duration: 0.35, ease: 'power1.in' }, 0.4);
    s.drop(sc, 0.7, 0.12);
    word(s, 'È PIÙ DI 9000!', { t: 0.38, w: 1.6, fill: '#F4D35E', stroke: '#1F3FA8', skew: -0.12, hold: 0.45 });
  },

  // Asura — wrath unbound: six arms of molten light fan out behind him, hammer a flurry of fists, and 怒 blazes overhead.
  asura: (s) => {
    const body = rig(s, s.p(0, 0.18, -0.22));
    const armGeo = new THREE.CylinderGeometry(0.05, 0.09, 1.25, 8);
    armGeo.translate(0, 0.625, 0);
    const fistGeo = new THREE.SphereGeometry(0.085, 14, 10);
    const armM = glowMat(s, '#FF5A22', { intensity: 2.8, opacity: 1 });
    const fistM = glowMat(s, '#FFD27A', { intensity: 2.8 });
    const fan = [0.75, -0.75, 1.45, -1.45, 2.15, -2.15];
    const arms: THREE.Mesh[] = [];
    const fists: THREE.Mesh[] = [];
    fan.forEach((ang, i) => {
      const arm = prop(s, armGeo, armM.material, undefined, body);
      fists.push(prop(s, fistGeo, fistM.material, [0, 1.3, 0], arm));
      arms.push(arm);
      popIn(s, arm, i * 0.025, 0.16, 1, 'power2.out');
      s.tl.to(arm.rotation, { z: ang, duration: 0.24, ease: 'back.out(1.6)' }, i * 0.025);
    });
    s.fx.light(s.p(0, 0.3, -0.4), { color: '#FF5A22', intensity: 22, attack: 0.1, duration: 0.8, distance: 4 });
    // flurry
    [0, 1, 2, 3, 4, 5, 0, 1].forEach((k, j) => {
      const t = 0.3 + j * 0.045;
      s.tl.to(arms[k]!.scale, { y: 1.3, duration: 0.045, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
      s.at(t + 0.045, () => sparks(s, fists[k]!.getWorldPosition(new THREE.Vector3()), { color: ['#FFE3B0', '#FF8A3A'], count: 5, speed: [1.5, 3.5], life: [0.15, 0.3] }));
    });
    s.at(0.3, () => s.fx.shake(0.16));
    s.at(0.48, () => s.fx.shake(0.12));
    sfx(s, 0.3, 'mythic_punch', 0.35, 1.45);
    word(s, '怒', { t: 0.5, w: 0.62, aspect: 0.85, font: 'cjk', fill: '#FFE3B0', stroke: '#7A0A00', halo: '#FF4A1A', hold: 0.3 });
    s.at(0.5, () => {
      embers(s, s.p(-0.7, 0.2, -0.2), { color: ['#FF5A22', '#F5B638'], count: 14 });
      embers(s, s.p(0.7, 0.2, -0.2), { color: ['#FF5A22', '#F5B638'], count: 14 });
    });
    sfx(s, 0.5, 'vfx_flame', 0.35, 0.75);
    for (const arm of arms) s.tl.to(arm.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.18, ease: 'power2.in' }, 0.72);
    s.drop(body, 0.92, 0.06);
  },

  // Sora — the Keyblade spins into his hand, points at a keyhole of light above him and unlocks it with a beam.
  sora: (s) => {
    const start = s.p(-1.0, -0.22, 0.22);
    const hole = s.p(0, 1.02, -0.3);
    const from = s.p(-2.1, 0.7, 0.3);
    const kb = rig(s, from);
    const blade = s.fx.add(new THREE.Group(), kb);
    const silver = solidMat(s, '#CFD6DE', { metal: 0.95, rough: 0.2 });
    const gold = solidMat(s, '#F5C542', { metal: 0.9, rough: 0.25, emissive: '#5A4210', emissiveIntensity: 0.5 });
    prop(s, new THREE.CylinderGeometry(0.022, 0.022, 0.15, 10), solidMat(s, '#26262B', { metal: 0.3, rough: 0.6 }), [0, -0.075, 0], blade);
    prop(s, new THREE.TorusGeometry(0.075, 0.015, 8, 26), gold, [0, -0.07, 0], blade);
    const shaft = new THREE.CylinderGeometry(0.02, 0.02, 0.62, 10);
    shaft.translate(0, 0.31, 0);
    prop(s, shaft, silver, undefined, blade);
    prop(s, shapeGeo(TEETH, 0.022), silver, [0.06, 0.585, 0], blade);
    // aim the blade (+y) at the keyhole in the screen plane
    const aim = -Math.atan2(1.0, 1.24);
    blade.rotation.z = aim + 2 * TAU;
    s.tl.to(blade.rotation, { z: aim, duration: 0.32, ease: 'power2.out' }, 0);
    fly(s, kb, { from, to: start, t: 0, dur: 0.3, arc: 0.15, ease: 'power2.out', trail: { color: '#F5C542', width: 0.05, length: 10 } });
    sfx(s, 0.28, 'mythic_sword_draw', 0.3, 1.35);
    s.at(0.36, () => {
      blade.updateWorldMatrix(true, false);
      const tip = blade.localToWorld(new THREE.Vector3(0, 0.66, 0));
      s.fx.beam(tip, hole, { color: '#FFE7A0', width: 0.035, duration: 0.3, intensity: 2.6, attack: 0.04 });
      glint(s, tip, { color: '#FFF3C8', size: 0.26 });
      s.fx.light(hole, { color: '#F5C542', intensity: 20, duration: 0.6, distance: 3 });
    });
    emblem(s, drawKeyhole, { t: 0.38, at: hole, w: 0.62, aspect: 1.15, blend: 'add', hold: 0.32, pop: 0.16, drift: 1.12 });
    s.at(0.4, () => motes(s, hole, { color: ['#FFE7A0', '#FFFFFF'], count: 18, spread: 0.3, shape: 'star', speed: [0.3, 0.8] }));
    sfx(s, 0.38, 'rarity_epic', 0.3, 1.3);
    s.drop(kb, 0.9, 0.18);
  },

  // Aang — he zips round the slab on an air scooter, the four elements orbit him once and his arrow tattoo lights up.
  aang: (s) => {
    const scooterC = s.p(0, -0.84, 0);
    const ball = rig(s, s.p(-0.92, -0.84, 0));
    prop(s, new THREE.SphereGeometry(0.13, 18, 12), glowMat(s, '#E8FBFF', { intensity: 1.8, opacity: 0.8, fresnel: true }).material, undefined, ball);
    const swirl = prop(s, new THREE.TorusGeometry(0.12, 0.01, 6, 30), glowMat(s, '#9FE3FF', { intensity: 2.4 }).material, undefined, ball);
    s.tl.to(swirl.rotation, { x: '+=30', y: '+=12', duration: 0.42, ease: 'none' }, 0);
    popIn(s, ball, 0, 0.08);
    orbit(s, [ball], { t: 0, dur: 0.4, radius: 0.92, speed: TAU / 0.4, center: scooterC, axisA: s.right, axisB: s.toCam, phase: Math.PI });
    const stopScooter = s.fx.trail(ball, { color: '#DFF6FF', width: 0.09, length: 16, intensity: 1.3 });
    s.at(0.4, () => stopScooter(0.2));
    s.drop(ball, 0.4, 0.08);
    sfx(s, 0, 'card_whoosh', 0.4, 1.15);
    // water, earth, fire, air
    const elems: THREE.Mesh[] = [
      prop(s, new THREE.SphereGeometry(0.075, 16, 12), glowMat(s, '#4FC3F7', { intensity: 2, fresnel: true }).material),
      prop(s, new THREE.IcosahedronGeometry(0.075, 0), solidMat(s, '#7A5A3A', { metal: 0.05, rough: 0.9 })),
      prop(s, new THREE.SphereGeometry(0.07, 16, 12), glowMat(s, '#FF8F00', { intensity: 2.8 }).material),
      prop(s, new THREE.SphereGeometry(0.075, 16, 12), glowMat(s, '#F2FBFF', { intensity: 1.6, fresnel: true }).material),
    ];
    for (const e of elems) {
      popIn(s, e, 0.34, 0.12);
      s.drop(e, 0.86, 0.12);
    }
    orbit(s, elems, { t: 0.34, dur: 0.52, radius: [1.15, 1.0], speed: TAU / 0.6, center: s.center, phase: Math.PI / 4 });
    let stopWater: ((fade?: number) => void) | null = null;
    let stopFire: ((fade?: number) => void) | null = null;
    s.at(0.35, () => {
      stopWater = s.fx.trail(elems[0]!, { color: '#4FC3F7', width: 0.06, length: 12 });
      stopFire = s.fx.trail(elems[2]!, { color: '#FF8F00', width: 0.06, length: 12 });
    });
    s.at(0.84, () => {
      stopWater?.(0.15);
      stopFire?.(0.15);
    });
    emblem(s, drawArrow, { t: 0.56, where: 'above', w: 0.42, aspect: 1.1, blend: 'add', hold: 0.3, pop: 0.14 });
    s.at(0.56, () => {
      glint(s, s.p(0, 1.1, 0.1), { color: '#BFEFFF', size: 0.4 });
      s.fx.light(s.p(0, 0.9, 0.2), { color: '#4FC3F7', intensity: 20, duration: 0.5, distance: 3 });
      s.fx.flash('#BFEFFF', 0.12, 0.2);
    });
    sfx(s, 0.56, 'vfx_cosmic', 0.3, 1.25);
  },

  // Gandalf — "You shall not pass!": his staff slams the stone in a white blaze that cracks the floor, then a lazy smoke ring drifts off.
  gandalf: (s) => {
    const foot = floorAt(s, 0.82, 0.3, 0);
    const g = upright(s, foot);
    const staff = s.fx.add(new THREE.Group(), g);
    staff.position.y = 0.38;
    staff.rotation.z = -0.12;
    const shaft = new THREE.CylinderGeometry(0.02, 0.028, 1.62, 8);
    shaft.translate(0, 0.81, 0);
    prop(s, shaft, solidMat(s, '#E6E0D2', { metal: 0.1, rough: 0.55 }), undefined, staff);
    const tineGeo = new THREE.ConeGeometry(0.014, 0.17, 5);
    const tineM = solidMat(s, '#D8D2C4', { metal: 0.2, rough: 0.5 });
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU;
      const tine = prop(s, tineGeo, tineM, [Math.cos(a) * 0.045, 1.68, Math.sin(a) * 0.045], staff);
      tine.rotation.set(Math.sin(a) * 0.35, 0, -Math.cos(a) * 0.35);
    }
    const gem = prop(s, new THREE.OctahedronGeometry(0.05, 0), glowMat(s, '#F4F8FF', { intensity: 3 }).material, [0, 1.7, 0], staff);
    popIn(s, g, 0, 0.1, 1, 'power2.out');
    s.tl.to(staff.position, { y: 0, duration: 0.1, ease: 'power4.in' }, 0.08);
    s.tl.to(staff.rotation, { z: 0, duration: 0.1, ease: 'power2.in' }, 0.08);
    s.at(0.18, () => {
      const top = gem.getWorldPosition(new THREE.Vector3());
      s.fx.crack(floorAt(s, 0.82, 0.3, 0.004), { color: '#DDE8FF', radius: 0.75, duration: 0.85, intensity: 1.6 });
      s.fx.shock(foot, { strength: 0.035, radius: 0.4, duration: 0.4 });
      s.fx.light(top, { color: '#F4F8FF', intensity: 40, duration: 0.5, distance: 5 });
      glint(s, top, { size: 0.55, life: 0.4 });
      sparks(s, foot, { color: ['#FFFFFF', '#DDE8FF'], count: 18, speed: [2, 4.5], dir: s.up, cone: 1.1 });
      s.fx.flash('#FFFFFF', 0.18, 0.22);
      s.fx.shake(0.22);
      s.fx.hitStop(0.04, 0.08);
    });
    sfx(s, 0.18, 'clash_hit', 0.5, 0.6);
    word(s, 'TU NON PUOI PASSARE!', { t: 0.18, w: 1.75, fill: '#FFFFFF', stroke: '#3A4250', halo: '#BFD4FF', hold: 0.48 });
    // a smoke ring, unhurried
    s.at(0.5, () =>
      burst(s, {
        count: 18,
        at: s.p(0.66, 0.84, 0.04),
        ring: { radius: [0.08, 0.1], axis: 'y' },
        velocity: { dir: [0, 1, 0], cone: 0.05, speed: [0.32, 0.38], radial: [0.12, 0.16] },
        life: [0.85, 1.0],
        size: [0.05, 0.08],
        endScale: 2,
        color: ['#D8D4CC', '#BDB8AE'],
        shape: 'smoke',
        blend: 'alpha',
        intensity: [0.3, 0.45],
        drag: 0.5,
        gravity: -0.05,
      }),
    );
    s.drop(g, 0.9, 0.2);
  },

  // Sentry — "a million exploding suns": a ring of tiny suns detonates in sequence, then the Void flickers behind him and is burned away.
  sentry: (s) => {
    const sunM = glowMat(s, '#FFE08A', { intensity: 3.2 });
    const geo = new THREE.SphereGeometry(0.06, 14, 10);
    const ring = s.fx.add(new THREE.Group());
    const N = 10;
    for (let i = 0; i < N; i++) {
      const a = Math.PI / 2 - (i / N) * TAU;
      const at = s.p(Math.cos(a) * 1.0, Math.sin(a) * 1.02 + 0.05, -0.1);
      const sun = prop(s, geo, sunM.material, at, ring);
      const t = i * 0.03;
      popIn(s, sun, t, 0.06, 1.2, 'power2.out');
      s.tl.to(sun.scale, { x: 2, y: 2, z: 2, duration: 0.05, ease: 'power2.out' }, t + 0.1);
      s.tl.to(sun.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.05, ease: 'power2.in' }, t + 0.15);
      s.at(t + 0.15, () => {
        sparks(s, at, { color: ['#FFE08A', '#FFFFFF', '#FFC93C'], count: 6, speed: [1.5, 3.2], life: [0.18, 0.35], gravity: 1 });
        glint(s, at, { color: '#FFF4D0', size: 0.22, life: 0.25 });
      });
    }
    s.at(0.05, () => s.fx.light(s.p(0, 0, 0.3), { color: '#FFC93C', intensity: 30, attack: 0.1, duration: 0.6, distance: 5 }));
    sfx(s, 0.12, 'mythic_explosion', 0.3, 1.45);
    s.drop(ring, 0.6, 0.05);
    // the Void
    const v = sprite(s, { w: 2.3, aspect: 0.85, px: 512, at: s.p(0, 0.55, -0.45), blend: 'alpha', opacity: 0, draw: drawVoid });
    s.tl.set(v.mat, { opacity: 0.95 }, 0.42);
    s.tl.set(v.mat, { opacity: 0 }, 0.48);
    s.tl.set(v.mat, { opacity: 0.95 }, 0.53);
    s.tl.to(v.mat, { opacity: 0, duration: 0.1 }, 0.62);
    s.at(0.62, () => {
      s.fx.flash('#FFE6A0', 0.18, 0.25);
      s.fx.light(s.p(0, 0.6, -0.2), { color: '#FFE08A', intensity: 32, duration: 0.45, distance: 5 });
      sparks(s, s.p(0, 1.0, -0.3), { color: ['#FFE08A', '#FFFFFF'], count: 20, speed: [2, 4.5] });
    });
    sfx(s, 0.42, 'vfx_shadow', 0.35, 0.75);
    s.drop(v.obj, 0.74, 0.05);
  },

  // Wonder Woman — the golden Lasso of Truth whirls overhead and cinches round the slab, then her crossed bracelets deflect a hail of bullets.
  'wonder-woman': (s) => {
    const lasso = upright(s, s.p(0, 1.12, 0));
    lasso.rotation.x = 0.4;
    const spin = s.fx.add(new THREE.Group(), lasso);
    const ropeM = glowMat(s, '#FFD54A', { intensity: 2.4 });
    prop(s, new THREE.TorusGeometry(0.42, 0.012, 6, 56), ropeM.material, undefined, spin).rotation.x = Math.PI / 2;
    const knot = prop(s, new THREE.SphereGeometry(0.03, 10, 8), ropeM.material, [0.42, 0, 0], spin);
    popIn(s, lasso, 0, 0.12, 1, 'power2.out');
    s.tl.to(spin.rotation, { y: -TAU * 2.2, duration: 0.36, ease: 'none' }, 0);
    const stopRope = s.fx.trail(knot, { color: '#FFE08A', width: 0.03, length: 14, intensity: 1.4 });
    s.at(0.36, () => stopRope(0.15));
    sfx(s, 0, 'card_whoosh', 0.35, 0.85);
    // cinch round the slab's base, below the portrait
    const waist = s.p(0, -0.7, 0);
    s.tl.to(lasso.position, { x: waist.x, y: waist.y, z: waist.z, duration: 0.18, ease: 'power2.in' }, 0.34);
    s.tl.to(lasso.rotation, { x: 0, duration: 0.18 }, 0.34);
    s.tl.to(lasso.scale, { x: 1.32, z: 0.34, duration: 0.18, ease: 'power2.in' }, 0.34);
    s.tl.to(lasso.scale, { x: 1.24, z: 0.3, duration: 0.06, ease: 'back.in(3)' }, 0.52);
    s.tl.to(ropeM.intensity, { value: 4.5, duration: 0.08, yoyo: true, repeat: 1 }, 0.52);
    s.at(0.52, () => {
      motes(s, s.center, { color: ['#FFE08A', '#FFFFFF'], count: 20, spread: [0.5, 0.8, 0.1], speed: [0.2, 0.6] });
      s.fx.light(s.p(0, -0.5, 0.3), { color: '#FFD54A', intensity: 18, duration: 0.4, distance: 3 });
    });
    s.drop(lasso, 0.78, 0.15);
    // the bracelets
    const brAt = s.p(0.92, 0.08, 0.24);
    const br = rig(s, brAt);
    const steel = solidMat(s, '#D5DAE0', { metal: 0.9, rough: 0.25, emissive: '#3A4048', emissiveIntensity: 0.5 });
    const gold = solidMat(s, '#FBC02D', { metal: 0.9, rough: 0.25, emissive: '#5A4008', emissiveIntensity: 0.5 });
    const cuff = new THREE.CylinderGeometry(0.058, 0.066, 0.26, 22);
    const band = new THREE.TorusGeometry(0.064, 0.009, 6, 22);
    for (const sd of [-1, 1]) {
      const arm = s.fx.add(new THREE.Group(), br);
      arm.rotation.z = sd * 0.72;
      arm.position.z = sd * 0.02;
      prop(s, cuff, steel, undefined, arm);
      prop(s, band, gold, [0, 0.115, 0], arm).rotation.x = Math.PI / 2;
      prop(s, band, gold, [0, -0.115, 0], arm).rotation.x = Math.PI / 2;
    }
    popIn(s, br, 0.42, 0.1, 2.2);
    [0.48, 0.55, 0.61].forEach((t, i) =>
      s.at(t, () => {
        const p = brAt.clone().addScaledVector(s.up, (i - 1) * 0.12).addScaledVector(s.right, i % 2 ? -0.06 : 0.06);
        sparks(s, p, { color: ['#FFFFFF', '#FFE6A0'], count: 8, speed: [2.5, 5], dir: s.right, cone: 1.2 });
        streaks(s, p, dirOf(s, 0.6 + 0.4 * s.rng(), (s.rng() - 0.5) * 1.4, 0.2), { count: 3, spread: 0.02 });
        glint(s, p, { size: 0.2, life: 0.15 });
      }),
    );
    s.at(0.48, () => s.fx.shake(0.1));
    sfx(s, 0.48, 'clash_hit', 0.3, 1.9);
    s.drop(br, 0.85, 0.15);
  },

  // Yoda — a green lightsaber ignites, cartwheels over the slab in his flipping frenzy, then stops dead: "FARE. O NON FARE."
  yoda: (s) => {
    const a = s.p(-0.9, -0.25, 0.2);
    const b = s.p(0, 1.2, 0.15);
    const c = s.p(0.9, -0.22, 0.2);
    const sab = rig(s, a);
    const spin = s.fx.add(new THREE.Group(), sab);
    prop(s, new THREE.CylinderGeometry(0.02, 0.023, 0.16, 12), solidMat(s, '#8E9399', { metal: 0.9, rough: 0.3 }), [0, -0.08, 0], spin);
    const beam = s.fx.add(new THREE.Group(), spin);
    const bladeGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.62, 10);
    bladeGeo.translate(0, 0.31, 0);
    const coreGeo = new THREE.CylinderGeometry(0.009, 0.009, 0.6, 8);
    coreGeo.translate(0, 0.3, 0);
    prop(s, bladeGeo, glowMat(s, '#7CFF6A', { intensity: 2.6, opacity: 0.85 }).material, undefined, beam);
    prop(s, coreGeo, glowMat(s, '#F2FFF0', { intensity: 3 }).material, undefined, beam);
    beam.scale.set(1, 0.001, 1);
    s.tl.to(beam.scale, { y: 1, duration: 0.12, ease: 'power3.out' }, 0.02);
    popIn(s, sab, 0, 0.08);
    sfx(s, 0.02, 'mythic_sword_draw', 0.35, 1.15);
    s.at(0.02, () => s.fx.light(a, { color: '#7CFF6A', intensity: 14, duration: 0.9, attack: 0.08, distance: 3 }));
    fly(s, sab, { from: a, to: b, t: 0.16, dur: 0.17, arc: 0.12, ease: 'power1.inOut' });
    fly(s, sab, { from: b, to: c, t: 0.33, dur: 0.17, arc: 0.12, ease: 'power1.inOut' });
    park(sab, a);
    s.tl.to(spin.rotation, { z: -2 * TAU, duration: 0.34, ease: 'none' }, 0.16);
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.15, () => {
      stop = s.fx.trail(beam, { color: '#7CFF6A', width: 0.08, length: 14, intensity: 1.4, offset: [0, 0.45, 0] });
    });
    s.at(0.52, () => {
      stop?.(0.2);
      glint(s, s.p(0.9, 0.38, 0.2), { color: '#E8FFE0', size: 0.3 });
    });
    sfx(s, 0.16, 'card_whoosh', 0.3, 1.35);
    word(s, 'FARE. O NON FARE.', { t: 0.52, w: 1.5, font: 'serif', italic: true, fill: '#EFFFE6', stroke: '#2E4A1E', halo: '#66BB6A', hold: 0.32 });
    s.drop(sab, 0.92, 0.15);
  },
};

export default SET;
