import * as THREE from 'three/webgpu';
import { parts, strand } from './miniature';
import { hand } from './hand';
import { drape } from '../../entrances/epic/cloth';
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
  [-0.13, -0.35], [0.13, -0.35], [0.2, -0.21], [0.21, 0.24], [0.196, 0.27], [0.16, 0.28], [0.132, 0.25],
  [0.12, 0.026], [0.1, 0.04], [0.096, 0.34], [0.079, 0.375], [0.044, 0.38], [0.014, 0.353], [0.012, 0.06],
  [-0.01, 0.061], [-0.018, 0.401], [-0.048, 0.43], [-0.082, 0.426], [-0.103, 0.395], [-0.108, 0.05],
  [-0.13, 0.04], [-0.133, 0.331], [-0.156, 0.36], [-0.187, 0.357], [-0.214, 0.327], [-0.21, -0.037],
  [-0.239, -0.066], [-0.343, 0.079], [-0.378, 0.093], [-0.407, 0.073], [-0.404, 0.018], [-0.293, -0.165],
];

/** Keyblade teeth. */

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
    const rows = 3;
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
    s.fx.light(at, { color: '#9CF06A', intensity: 8, attack: 0.3, duration: 0.6, distance: 2.5 });
    sfx(s, 0, 'mythic_charge', 0.3, 1.4);
    word(s, 'JAN… KEN…', { t: 0, w: 1.15, fill: '#F4F4F4', stroke: '#1E5A22', skew: -0.12, hold: 0.2 });
    s.drop(ball, 0.34, 0.05);
    // The four curled fingers lock first. The thumb crosses below the
    // knuckles as the rocks form one closed fist and lunge at the lens.
    const fist = rig(s, at);
    const hand = new THREE.Group();
    fist.add(hand);
    const rock = parts(s, hand);
    rock.cut('#6A9346', [0, -0.037, -0.03], [[-0.281, 0.1], [0.26, 0.14], [0.239, -0.081], [0.148, -0.21], [-0.16, -0.21], [-0.282, -0.125]], 0.179);
    for (let i = 0; i < 4; i++) {
      const finger = new THREE.Group();
      hand.add(finger);
      const h = [0.148, 0.165, 0.14, 0.11][i];
      const x = (i - 1.5) * 0.138;
      finger.position.set(x, h, 0);
      rock.cut('#C4ED74', [0, -0.05, 0.083], [[-0.059, 0.046], [0.027, 0.068], [0.061, 0.026], [0.059, -0.13], [0.011, -0.162], [-0.059, -0.126]], 0.161, finger);
      rock.rod('#FFFFBA', [-0.059, 0.038, 0.169], [0.023, 0.061, 0.169], 0.008, 0.013, finger);
      rock.rod('*#477C2D', [-0.043, -0.061, 0.168], [0.041, -0.045, 0.168], 0.005, 0.009, finger);
      s.tl.from(finger.rotation, { x: 1.64, duration: 0.127, ease: 'power2.in' }, 0.187 + (3 - i) * 0.009);
    }
    const thumb = new THREE.Group();
    thumb.position.set(-0.253, -0.105, 0.156);
    hand.add(thumb);
    rock.ball('#B7CA5A', [0.049, 0.039, 0.009], [0.081, 0.12, 0.059], thumb).rotation.z = -0.64;
    rock.cut('#FFE380', [0.193, 0.074, 0.051], [[-0.113, 0.04], [0.066, 0.06], [0.118, 0.018], [0.09, -0.051], [-0.092, -0.037]], 0.068, thumb);
    s.tl.from(thumb.rotation, { z: 1.24, duration: 0.102, ease: 'power2.in' }, 0.24);
    popIn(s, hand, 0.149, 0.152, 0.44, 'power1.inOut');
    s.tl.to(hand.scale, { x: 1.1, y: 1.1, z: 1.1, duration: 0.121, ease: 'back.out(1.7)' }, 0.34);
    s.tl.fromTo(hand.rotation, { y: -1.26, z: -0.54 }, { y: 0.26, z: 0.12, duration: 0.31, ease: 'power2.inOut' }, 0.16);
    const push = at.clone().addScaledVector(s.right, 0.13).addScaledVector(s.toCam, 0.19);
    s.tl.to(fist.position, { x: push.x, y: push.y, z: push.z, duration: 0.12, ease: 'power3.out' }, 0.34);
    s.drop(fist, 0.79, 0.16);
    word(s, 'GU!', { t: 0.36, at: s.p(1.03, -0.52, 0.27), w: 0.53, aspect: 0.45, fill: '#FFFFFF', stroke: '#2E7D32', skew: -0.18, hold: 0.29 });
    s.at(0.34, () => {
      sparks(s, at, { color: ['#D8FFB0', '#FFFFFF'], count: 22, dir: s.right, cone: 0.9, speed: [3, 6.5] });
      streaks(s, at, s.right, { count: 10, spread: [0.05, 0.25, 0.1], color: ['#B9F57A', '#FFFFFF'] });
      s.fx.shock(at, { strength: 0.03, radius: 0.25, duration: 0.35 });
      s.fx.shake(0.18);
      s.fx.light(at, { color: '#C8FF8A', intensity: 16, duration: 0.31, distance: 3 });
    });
    sfx(s, 0.34, 'mythic_punch', 0.45, 1.15);
  },

  // Kamina — his pointy shades spin in and land on a flaming Dai-Gurren skull behind him: "CHI DIAVOLO CREDI CHE IO SIA?!"
  kamina: (s) => {
    emblem(s, drawGurrenSkull, { t: 0, w: 1.82, at: s.p(0, 1.152, -0.5), blend: 'alpha', pop: 0.2, ease: 'back.out(1.8)', hold: 0.5, drift: 1.05 });
    const from = s.p(-1.9, 1.3, 0.3);
    const eyes = s.p(0, 1.11, -0.4);
    const shades = rig(s, from);
    const lens = prop(
      s,
      shapeGeo(SHADES, 0.025, 0.006),
      solidMat(s, '#F2461E', { metal: 0.35, rough: 0.16, emissive: '#7A1A05', emissiveIntensity: 0.6 }),
      undefined,
      shades,
    );
    const facets = parts(s, lens);
    lens.scale.setScalar(1.42);
    for (const e of [-1, 1]) {
      facets.rod('#FFD78B', [e * 0.033, -0.02, 0.023], [e * 0.286, 0.113, 0.023], 0.008, 0.003);
      facets.rod('#FF915D', [e * 0.101, -0.083, 0.021], [e * 0.133, 0.023, 0.021], 0.008, 0.018);
      facets.rod('*#32172B', [e * 0.251, 0.044, 0], [e * 0.197, 0.011, -0.19], 0.016, 0.009);
    }
    lens.rotation.z = 1.72 * TAU;
    fly(s, shades, { from, to: eyes, t: 0, dur: 0.28, arc: 0.12, ease: 'power2.out', trail: { color: '#FFB300', width: 0.05, length: 10 } });
    s.tl.to(lens.rotation, { z: 0, duration: 0.28, ease: 'power2.out' }, 0);
    s.at(0.28, () => {
      glint(s, s.p(0.37, 1.26, -0.38), { color: '#FFE0A0', size: 0.34 });
      s.fx.light(eyes, { color: '#FF7A1A', intensity: 22, duration: 0.5, distance: 3 });
    });
    sfx(s, 0.27, 'mythic_sword_draw', 0.3, 1.7);
    s.drop(shades, 0.72, 0.2);
    emblem(s, drawShout, { t: 0.3, w: 1.86, aspect: 0.36, px: 512, at: s.p(0, -1.08, 0.26), blend: 'alpha', pop: 0.14, ease: 'back.out(3)', hold: 0.4 });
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
    const bells = parts(s, hair);
    const knobGeo = new THREE.SphereGeometry(0.03, 8, 6);
    const spots: [number, number][] = [[-0.38, 0.04], [-0.13, 0.12], [0.14, 0.11], [0.39, 0.04]];
    spots.forEach(([x, y], i) => {
      const bell = s.fx.add(new THREE.Group(), hair);
      bell.position.set(x, y, 0);
      prop(s, bellGeo, gold, undefined, bell);
      prop(s, knobGeo, gold, [0, 0.075, 0], bell);
      bells.ring('*#D6A348', [0, -0.061, 0], 0.084, 0.009, bell).rotation.x = Math.PI / 2;
      bells.ball('#9C7121', [0, -0.073, 0], [0.024, 0.028, 0.024], bell);
      popIn(s, bell, i * 0.03, 0.1);
      s.tl.fromTo(bell.rotation, { z: -0.5 }, { z: 0.5, duration: 0.055, yoyo: true, repeat: 5, ease: 'sine.inOut', immediateRender: false }, 0.04 + i * 0.02);
    });
    sfx(s, 0.03, 'mythic_coin', 0.22, 2.1);
    s.drop(hair, 0.44, 0.12);
    // The covered eye is on the portrait's left. Track it through the
    // tilt until the strap snaps, then let the patch spin free of the slab.
    const patchAt = s.onSlab(-0.141, 0.104, 0.118);
    const patch = rig(s, patchAt);
    const cloth = parts(s, patch);
    cloth.part(shapeGeo(PATCH, 0.026, 0.007), '#131219', [0, 0, 0]);
    const loose = new THREE.Group();
    patch.add(loose);
    cloth.rod('#1E1616', [-0.09, 0, 0], [-0.277, 0.112, -0.035], 0.011);
    cloth.rod('#241819', [0.072, 0.018, 0], [0.219, 0.191, -0.014], 0.008, 0.008, loose);
    cloth.ball('*#D6A542', [-0.071, 0.014, 0.019], [0.011, 0.011, 0.006]);
    popIn(s, patch, 0.07, 0.084, 1, 'power2.out');
    const sync = () => { s.onSlab(-0.141, 0.104, 0.118, patch.position); };
    const stop = s.fx.onUpdate(sync);
    s.at(0.237, stop);
    const exit = s.p(s.fit(-1.361, -1.118), 1.17, 0.322);
    s.tl.to(patch.position, { x: exit.x, y: exit.y, z: exit.z, duration: 0.486, ease: 'power2.out' }, 0.238);
    s.tl.to(patch.rotation, { z: 5.678, y: -0.387, duration: 0.537, ease: 'power1.inOut' }, 0.238);
    s.tl.to(loose.rotation, { z: -1.151, duration: 0.134, yoyo: true, repeat: 2 }, 0.256);
    s.tl.to(patch.scale, { x: 2.048, y: 2.048, z: 2.048, duration: 0.231 }, 0.238);
    s.at(0.273, () => glint(s, s.onSlab(-0.141, 0.104, 0.13), { color: '#FFD95E', size: 0.239 }));
    s.drop(patch, 0.642, 0.196);

    // Gilded skull rising from the yellow pressure field. The lower jaw
    // opens a beat after the seal gives way, with two hinged rows of teeth.
    const skull = rig(s, s.p(s.fit(1.184, 0.967), 0.34, -0.398));
    const mask = parts(s, skull);
    const bone = '*#E4B43A';
    mask.ball(bone, [0, 0.126, 0], [0.396, 0.414, 0.299]);
    mask.ball(bone, [0, -0.111, 0.051], [0.292, 0.2, 0.266]);
    const jaw = new THREE.Group(); skull.add(jaw);
    jaw.position.set(0, -0.187, -0.046);
    for (const dir of [-1, 1]) {
      mask.ball('#201423', [dir * 0.154, 0.044, 0.281], [0.111, 0.122, 0.041]).rotation.z = dir * 0.454;
      mask.ball('+#FFE053', [dir * 0.144, 0.037, 0.325], [0.028, 0.016, 0.012]);
      mask.rod('*#F3CC59', [dir * 0.066, 0.131, 0.299], [dir * 0.306, 0.236, 0.118], 0.046, 0.078);
      mask.rod(bone, [dir * 0.236, 0, 0], [dir * 0.129, -0.224, 0.277], 0.036, 0.047, jaw);
      mask.ball(bone, [dir * 0.25, -0.104, 0.186], [0.101, 0.067, 0.081]);
    }
    mask.cut('#412522', [0, -0.124, 0.314], [[0, 0.072], [-0.058, -0.051], [0.058, -0.051]], 0.012);
    mask.ball(bone, [0, -0.227, 0.258], [0.188, 0.054, 0.094], jaw);
    for (let j = -2; j < 3; j++) {
      mask.rod('#F7D672', [j * 0.068, -0.197, 0.284 - j * j * 0.017],
        [j * 0.068, -0.301, 0.288 - j * j * 0.017], 0.034, 0.026);
      mask.rod('#E8C06A', [j * 0.067, -0.216, 0.316 - j * j * 0.014],
        [j * 0.067, -0.113, 0.309 - j * j * 0.014], 0.034, 0.025, jaw);
    }
    skull.rotation.y = -0.696;
    popIn(s, skull, 0.247, 0.198, s.fit(1.121, 0.91));
    s.tl.to(skull.rotation, { y: -0.248, x: -0.18, duration: 0.29 }, 0.293);
    s.tl.to(jaw.rotation, { x: 0.722, duration: 0.146, yoyo: true, repeat: 1 }, 0.419);
    s.drop(skull, 0.92, 0.21);
    emblem(s, drawReiatsu, { t: 0.26, w: 1.639, at: s.p(s.fit(1.193, 0.923), 0.42, -0.782), blend: 'add',
      pop: 0.14, ease: 'back.out(1.6)', opacity: 0.632, hold: 0.428, drift: 1.12 });
    s.at(0.26, () => {
      sparks(s, s.p(-0.6, 0.4, -0.1), { color: ['#FFE27A', '#FFFFFF'], count: 12, dir: dirOf(s, -1, 0.6), cone: 0.8 });
      sparks(s, s.p(0.6, 0.4, -0.1), { color: ['#FFE27A', '#FFFFFF'], count: 12, dir: dirOf(s, 1, 0.6), cone: 0.8 });
      s.fx.shake(0.22);
      s.fx.shock(s.center, { strength: 0.035, radius: 0.5, duration: 0.45 });
      s.fx.light(s.p(0, 0.6, -0.4), { color: '#FFE066', intensity: 8.6, duration: 0.62, distance: 5 });
    });
    sfx(s, 0.26, 'mythic_rumble', 0.4, 1.3);
  },

  // Yusuke — Spirit Gun: a finger-gun of spirit energy charges at his side and fires the REIGAN in a cyan blast.
  'yusuke-urameshi': (s) => {
    const hand = rig(s, s.p(0.939, -0.093, 0.15));
    const spirit = parts(s, hand);
    spirit.ball('#599FD4', [-0.093, -0.01, 0], [0.159, 0.159, 0.075]);
    spirit.rod('#68CCE9', [-0.273, -0.046, 0], [-0.109, -0.03, 0], 0.103, 0.138);
    const thumb = new THREE.Group();
    thumb.position.set(-0.108, 0.03, 0.03);
    hand.add(thumb);
    spirit.ball('#AAEFF9', [0.024, 0.073, 0], [0.056, 0.118, 0.043], thumb).rotation.z = -0.37;
    spirit.ball('#DFFBFF', [0.064, 0.186, 0.015], [0.047, 0.079, 0.04], thumb);
    s.tl.from(thumb.rotation, { z: -1.33, duration: 0.21, ease: 'back.out(1.6)' }, 0.03);
    for (let i = 0; i < 3; i++) {
      const y = -0.012 - i * 0.073, x = 0.021 - i * 0.023;
      spirit.ball('#9DECF7', [x, y, 0.043], [0.081, 0.04, 0.064]).rotation.z = -0.35;
      spirit.ball('#DCFEFF', [x - 0.035, y - 0.014, 0.08], [0.057, 0.035, 0.037]);
    }
    spirit.rod('#B6F1F7', [-0.058, 0.059, 0], [0.162, 0.08, 0], 0.063, 0.046);
    spirit.rod('#E8F7FF', [0.153, 0.08, 0], [0.344, 0.104, 0], 0.045, 0.025);
    spirit.ball('#E8F7FF', [0.343, 0.104, 0], [0.023, 0.025, 0.026]);
    const tip = s.p(1.31, 0.015, 0.15);
    popIn(s, hand, 0, 0.14, 1, 'power1.out');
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
    s.tl.to(hand.rotation, { z: 0.35, duration: 0.06, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.34);
    s.drop(hand, 0.72, 0.18);
    word(s, '霊丸!', { t: 0.34, w: 0.95, aspect: 0.45, font: 'cjk', fill: '#E8FBFF', stroke: '#1B5E20', halo: '#48C1FF', hold: 0.38 });
  },

  // Kiryu — the Dragon of Dojima tattoo uncoils behind him, then a karaoke mic pops up with a burst of "Baka Mitai" notes.
  'kazuma-kiryu': (s) => {
    emblem(s, drawDragon, { t: 0, w: 2.4, aspect: 0.75, px: 512, at: s.p(0, 0.25, -0.55), blend: 'alpha', opacity: 0.95, pop: 0.24, ease: 'power3.out', hold: 0.45, drift: 1.06 });
    embers(s, s.p(-0.7, -0.2, -0.2), { color: ['#3A6FD8', '#9FC2FF'], count: 10 });
    embers(s, s.p(0.7, -0.2, -0.2), { color: ['#3A6FD8', '#9FC2FF'], count: 10 });
    sfx(s, 0, 'card_whoosh', 0.35, 0.7);
    const mic = rig(s, s.p(-1.04, -0.045, 0.19));
    const hold = s.fx.add(new THREE.Group(), mic);
    hold.rotation.z = 0.3;
    prop(s, new THREE.CylinderGeometry(0.026, 0.019, 0.26, 12), solidMat(s, '#18181A', { metal: 0.5, rough: 0.4 }), [0, -0.13, 0], hold);
    prop(s, new THREE.SphereGeometry(0.058, 16, 12), solidMat(s, '#C9CDD2', { metal: 0.9, rough: 0.38 }), [0, 0.035, 0], hold);
    prop(s, new THREE.TorusGeometry(0.05, 0.008, 6, 20), solidMat(s, '#D4AF37', { metal: 0.9, rough: 0.25 }), [0, 0, 0], hold).rotation.x = Math.PI / 2;
    const grille = parts(s, hold);
    for (let i = -2; i <= 2; i++) {
      grille.ring(i ? '*#4F5C6D' : '*#E4C481', [0, 0.035 + i * 0.018, 0], Math.sqrt(0.058 ** 2 - (0.018 * i) ** 2), 0.0039).rotation.x = Math.PI / 2;
    }
    grille.box('*#C86D48', [0, -0.081, 0.025], [0.023, 0.057, 0.009]);
    grille.box('+#6CC4FF', [0, -0.071, 0.032], [0.013, 0.011, 0.005]);
    grille.rod('*#B8C6DA', [0, -0.241, 0], [0, -0.269, 0], 0.022);
    popIn(s, mic, 0.3, 0.14, 2.92);
    s.tl.to(hold.rotation, { z: -0.15, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.42);
    const notes = emblem(s, drawNotes, { t: 0.38, w: 0.83, at: s.p(-1.05, 0.52, 0.18), blend: 'alpha', hold: 0.42, pop: 0.14 });
    s.tl.to(notes.obj.position, { y: notes.obj.position.y + 0.25, duration: 0.8, ease: 'power1.out' }, 0.38);
    s.tl.to(notes.mesh.rotation, { z: 0.15, duration: 0.15, yoyo: true, repeat: 4, ease: 'sine.inOut' }, 0.38);
    sfx(s, 0.38, 'rarity_rare', 0.3, 1.2);
    s.drop(mic, 0.9, 0.15);
  },

  // Ryu — his red headband tails whip in the wind, then HADOKEN: a blue fireball surges out across the frame.
  ryu: (s) => {
    const knot = rig(s, s.p(-0.42, 0.72, -0.1));
    parts(s, knot).ball('#B6102B', [0, 0, 0], [0.094, 0.084, 0.073]);
    for (const i of [0, 1]) {
      const tail = drape(s.ctx, s.tl, 0, 91, i ? 0.115 : 0.153, i ? 0.95 : 1.23, (c, w, h) => {
        c.fillStyle = i ? '#B11129' : '#F22130';
        c.beginPath();
        c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w * 0.83, h * 0.94);
        c.lineTo(w * 0.58, h * 0.88); c.lineTo(w * 0.23, h); c.fill();
        c.fillStyle = '#FF734F';
        c.fillRect(w * 0.73, 0, w * 0.07, h * 0.89);
      }, i ? 0.76 : -0.82, 0.84);
      knot.add(tail);
      tail.rotation.z = -Math.PI / 2;
      s.tl.to(tail.rotation, { z: -Math.PI / 2 + (i ? 0.16 : -0.16), duration: 0.19, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.06);
    }
    popIn(s, knot, 0, 0.12, 1, 'power2.out');
    s.drop(knot, 0.8, 0.15);
    streaks(s, s.p(-0.9, 0.7, -0.1), dirOf(s, -1, 0.05), { count: 8, spread: [0.25, 0.12, 0.05], color: ['#FFFFFF', '#FFD6D6'], speed: [5, 9] });
    // Hadoken
    const from = s.p(0.83, -0.12, 0.28);
    const ball = rig(s, from);
    prop(s, new THREE.SphereGeometry(0.07, 16, 12), glowMat(s, '#E6F3FF', { intensity: 3 }).material, undefined, ball);
    prop(s, new THREE.SphereGeometry(0.14, 20, 14), glowMat(s, '#4FA3FF', { intensity: 2.4, fresnel: true }).material, undefined, ball);
    const swirl = prop(s, new THREE.TorusGeometry(0.15, 0.014, 6, 32), glowMat(s, '#D8ECFF', { intensity: 2.4 }).material, undefined, ball);
    s.tl.to(swirl.rotation, { z: '+=30', x: '+=6', duration: 0.6, ease: 'none' }, 0.18);
    // Two coiling arcs fold back into the tail of the projectile.
    const wave = parts(s, ball);
    for (const direction of [-1, 1]) {
      const path = new THREE.CatmullRomCurve3(Array.from({ length: 17 }, (_, i) => {
        const u = i / 16, a = u * 6.7;
        const r = direction * (0.192 - u * 0.118);
        return new THREE.Vector3(0.091 - u * 0.486, r * Math.cos(a), r * Math.sin(a));
      }));
      const arc = wave.part(new THREE.TubeGeometry(path, 24, 0.016, 5), '+#56B7FF', [0, 0, 0]);
      s.tl.to(arc.rotation, { x: 7.3, duration: 0.4, ease: 'none' }, 0.17);
    }
    popIn(s, ball, 0.095, 0.18, 1.44, 'power2.in');
    s.at(0.18, () => glint(s, from, { color: '#BFE0FF', size: 0.3 }));
    fly(s, ball, { from, to: s.p(2.9, 0.06, 0.55), t: 0.24, dur: 0.34, ease: 'power1.in', trail: { color: '#4FA3FF', width: 0.16, length: 14, intensity: 1.6 } });
    park(ball, from);
    s.at(0.26, () => {
      streaks(s, from, dirOf(s, 1, 0.03), { count: 12, spread: 0.15, color: ['#4FA3FF', '#FFFFFF'] });
      sparks(s, from, { color: ['#D8ECFF', '#4FA3FF'], count: 12, dir: s.right, cone: 1, speed: [2, 4.5] });
      s.fx.shake(0.12);
      s.fx.light(from, { color: '#4FA3FF', intensity: 15, duration: 0.41, distance: 3 });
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
    // The painted sun stays readable as the shield rotates out of profile.
    const shield = rig(s, s.p(-1.11, -0.22, 0.22));
    const oak = parts(s, shield);
    oak.rod('*#5C4836', [0, 0, -0.053], [0, 0, 0.021], 0.397);
    oak.ring('*#C8B582', [0, 0, 0.019], 0.383, 0.026);
    oak.print((c, w) => {
      c.translate(w / 2, w / 2);
      c.beginPath(); c.arc(0, 0, w * 0.49, 0, TAU);
      c.fillStyle = '#F0EAD3'; c.fill();
      c.fillStyle = '#BA3721';
      for (let i = 0; i < 12; i++) {
        c.rotate(TAU / 12);
        c.beginPath(); c.moveTo(-14, -43);
        c.bezierCurveTo(-31, -59, 15, -72, -3, -114);
        c.bezierCurveTo(29, -70, 5, -64, 15, -49);
        c.fill();
      }
      c.beginPath(); c.arc(0, 0, 55, 0, TAU); c.fillStyle = '#F0B128'; c.fill();
      c.strokeStyle = '#823E19'; c.lineWidth = 6; c.stroke();
      c.fillStyle = '#572A18';
      for (const e of [-1, 1]) {
        c.beginPath(); c.ellipse(e * 23, -10, 8, 6, 0, 0, TAU); c.fill();
      }
      c.beginPath(); c.moveTo(2, -9); c.lineTo(-5, 6); c.lineTo(7, 6);
      c.moveTo(-19, 19); c.quadraticCurveTo(0, 29, 19, 19); c.stroke();
    }, [0, 0, 0.031], 0.721, 0.721);
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10;
      oak.ball('*#F0E3CA', [0.387 * Math.cos(a), 0.387 * Math.sin(a), 0.042], [0.017, 0.017, 0.012]);
    }
    popIn(s, shield, 0.04, 0.19);
    s.tl.fromTo(shield.rotation, { y: -1.6, z: 0.41 }, { y: 0.28, z: -0.19, duration: 0.43, ease: 'power2.out' }, 0.05);
    s.drop(shield, 0.78, 0.19);
    const sun = rig(s, s.p(0, 0.12, -0.5));
    const spin = s.fx.add(new THREE.Group(), sun);
    prop(s, new THREE.SphereGeometry(0.62, 24, 16), glowMat(s, '#FFD54A', { intensity: 2, opacity: 0.75, fresnel: true }).material, undefined, spin);
    const rayGeo = new THREE.ConeGeometry(0.07, 0.5, 4);
    rayGeo.translate(0, 0.25, 0);
    const rayM = glowMat(s, '#FFE08A', { intensity: 1.64 });
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      const ray = prop(s, rayGeo, rayM.material, [Math.cos(a) * 0.75, Math.sin(a) * 0.75, 0], spin);
      ray.rotation.z = a - Math.PI / 2;
      if (i % 2) ray.scale.set(0.8, 0.65, 0.8);
    }
    popIn(s, sun, 0.24, 0.24, 1, 'back.out(1.6)');
    s.tl.to(spin.rotation, { z: -0.6, duration: 0.7, ease: 'power1.out' }, 0.24);
    s.at(0.24, () => s.fx.light(s.p(0, 0.3, -0.35), { color: '#FFD54A', intensity: 16, attack: 0.08, duration: 0.6, distance: 5 }));
    sfx(s, 0.24, 'mythic_star', 0.3, 1.15);
    s.drop(sun, 0.82, 0.2);
    emblem(s, (c, w, h) => {
      const pennant = [[0, 0.1 * h], [w, 0.1 * h], [0.945 * w, 0.5 * h], [w, 0.9 * h], [0, 0.9 * h], [0.055 * w, 0.5 * h]] as [number, number][];
      poly(c, pennant, { fill: '#45281B', stroke: '#FCD882', lineWidth: h * 0.033 });
      text(c, 'LODE AL SOLE! \\[T]/', { x: w / 2, y: h * 0.52, font: 'display', size: h * 0.58, weight: 800, fill: '#FFEEAF', maxWidth: w * 0.845 });
    }, { t: 0.3, where: 'below', w: 1.99, px: 512, aspect: 0.187, blend: 'alpha', hold: 0.42 });
  },

  // Green Lantern — the power ring whips in and flares, then a hard-light boxing-glove construct punches out beside him.
  'green-lantern': (s) => {
    const ringAt = s.p(0.835, 0.006, 0.2);
    const from = s.p(-1.5, 1.15, 0.1);
    const ring = rig(s, from);
    prop(s, new THREE.TorusGeometry(0.065, 0.016, 10, 28), solidMat(s, '#1FBF68', { metal: 0.7, rough: 0.2, emissive: '#00A651', emissiveIntensity: 1.2 }), undefined, ring);
    const seal = parts(s, ring);
    seal.rod('*#177638', [0, 0.078, -0.03], [0, 0.078, 0.026], 0.069);
    seal.ring('#C9FFDE', [0, 0.078, 0.029], 0.027, 0.006);
    for (const e of [-1, 1]) seal.box('#CCFFD5', [0, 0.078 + e * 0.034, 0.029], [0.069, 0.012, 0.004]);
    ring.scale.setScalar(2.84);
    s.tl.to(ring.scale, { x: 1.49, y: 1.49, z: 1.49, duration: 0.16, ease: 'power2.in' }, 0.14);
    fly(s, ring, { from, to: ringAt, t: 0, dur: 0.26, arc: 0.25, ease: 'power2.out', spin: [0, (2 * TAU) / 0.26, 0], trail: { color: '#3CFF8A', width: 0.05, length: 12 } });
    s.at(0.26, () => {
      glint(s, ringAt, { color: '#B8FFD0', size: 0.32 });
      s.fx.light(ringAt, { color: '#3CFF8A', intensity: 13, duration: 0.5, distance: 3 });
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
    const seams = parts(s, glove);
    for (let i = -1; i < 2; i++) {
      seams.ring('#BAFFD6', [-0.243 + 0.071 * i, 0, 0], 0.123, 0.006).rotation.y = Math.PI / 2;
      seams.rod('#1CF48D', [-0.035, -0.088 + 0.046 * i, 0.127], [0.106, -0.078 + 0.046 * i, 0.1], 0.011);
    }
    seams.ball('#2FCE7D', [-0.052, 0.115, 0.1], [0.108, 0.069, 0.078]).rotation.z = 0.4;
    popIn(s, glove, 0.275, 0.119, s.fit(1.57, 1.306), 'power2.out');
    const out = s.p(s.fit(1.38, 1.083), 0.06, 0.12);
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
    const roots = upright(s, floorAt(s, 0, 0, 0.015));
    const kit = parts(s, roots);
    // Bald-cypress knees break the surface in succession. The vines cross
    // around them and open the leaves only after the growing tip has passed.
    for (let i = 0; i < 13; i++) {
      const t = TAU * i / 13, r = 0.624 + (i % 3) * 0.091;
      const knee = new THREE.Group();
      roots.add(knee);
      knee.position.set(r * Math.cos(t), 0, r * Math.sin(t));
      const height = 0.187 + 0.034 * (i % 5);
      kit.rod('#493221', [0, -0.024, 0], [0.023, height, 0], 0.096, 0.033, knee);
      kit.ball('#5B7532', [0.023, height, 0], [0.041, 0.048, 0.042], knee);
      kit.rod('#8F7B4A', [0, 0.012, 0.074], [0.022, height * 0.86, 0.029], 0.04, 0.009, knee);
      popIn(s, knee, 0.021 + 0.022 * i, 0.178);
    }
    const half = s.fit(1.065, 0.842);
    for (const d of [-1, 1]) for (let i = 0; i < 3; i++) {
      const twig = new THREE.Group();
      roots.add(twig);
      const points: THREE.Vector3[] = [];
      for (let j = 0; j <= 24; j++) {
        const u = j / 24;
        const a = i * 2.094 + d * 9.293 * u;
        const reach = 0.174 + (half - 0.174) * Math.sin(2.129 * u);
        points.push(new THREE.Vector3(d * (reach + (0.157 + 0.042 * i) * Math.cos(a)),
          0.037 + (2.281 - i * 0.383) * u ** 1.49, 0.538 - 0.853 * Math.sin(u * Math.PI * 0.631) + 0.182 * Math.sin(a)));
      }
      const path = new THREE.CatmullRomCurve3(points);
      const vine = new THREE.TubeGeometry(path, 54, 0.093 - i * 0.019, 8);
      const pos = vine.getAttribute('position') as THREE.BufferAttribute;
      const p = new THREE.Vector3(), center = new THREE.Vector3();
      for (let n = 0; n < pos.count; n++) {
        const k = Math.floor(n / 9) / 54;
        path.getPointAt(k, center);
        p.fromBufferAttribute(pos, n).lerp(center, k * 0.814);
        pos.setXYZ(n, p.x, p.y, p.z);
      }
      vine.computeVertexNormals();
      const mesh = kit.part(vine, i === 0 ? '#584329' : i === 1 ? '#42572A' : '#687D32', [0, 0, 0], twig);
      const u = { growth: 0 };
      const start = 0.059 + i * 0.086 - d * 0.023;
      const grow = () => {
        mesh.visible = u.growth > 0;
        vine.setDrawRange(0, Math.max(1, Math.round(u.growth * 54)) * 48);
      };
      grow();
      s.tl.to(u, { growth: 1, duration: 0.411, ease: 'none', onUpdate: grow }, start);
      for (let j = 0; j < 5; j++) {
        const k = 0.31 + 0.166 * j, side = j % 2 ? d : -d;
        const sprout = new THREE.Group();
        twig.add(sprout);
        path.getPointAt(k, sprout.position);
        const t = start + 0.411 * k;
        kit.ball(j % 2 ? '#719631' : '#4D872B', [0, 0.114, 0], [0.064, 0.148, 0.026], sprout);
        kit.rod('#AAC43C', [0, 0, 0.027], [0, 0.244, 0.027], 0.011, 0.002, sprout);
        popIn(s, sprout, t, 0.124);
        s.tl.to(sprout.rotation, { z: side * (0.583 + 0.151 * j), y: 0.612 * d, duration: 0.176, ease: 'back.out(1.683)' }, t);
      }
      if (i !== 1) continue;
      const bud = new THREE.Group();
      twig.add(bud);
      path.getPointAt(1, bud.position);
      kit.ball('+#FFCC38', [0, 0, 0.046], [0.055, 0.055, 0.044], bud);
      for (let j = 0; j < 9; j++) {
        const leaf = new THREE.Group(), petal = new THREE.Group();
        bud.add(leaf); leaf.add(petal);
        leaf.rotation.z = j * TAU / 9;
        kit.ball(j % 2 ? '#FFE8B4' : '#F6AF78', [0, 0.093, 0], [0.042, 0.113, 0.028], petal);
        s.tl.fromTo(petal.rotation, { x: 1.308 }, { x: 0.241, duration: 0.211, ease: 'power2.out' }, start + 0.438 + 0.009 * j);
      }
      popIn(s, bud, start + 0.389, 0.167);
      s.at(start + 0.607, () => motes(s, bud.getWorldPosition(new THREE.Vector3()), { color: ['#FCDF96', '#C7FF81'], count: 11, spread: [0.173, 0.114, 0.179] }));
    }
    s.drop(roots, 0.901, 0.178);
    const bark = rig(s, s.p(0, 1.074, -0.664));
    const face = parts(s, bark);
    face.ball('#29361D', [0, -0.011, 0], [0.436, 0.322, 0.257]);
    for (const d of [-1, 1]) for (let i = 0; i < 6; i++) {
      face.rod(i % 2 ? '#6A702B' : '#3A531B', [d * (0.01 + 0.026 * i), 0.02 + i * 0.027, 0.227 - i * 0.016],
        [d * (0.384 + 0.038 * i), 0.136 + 0.036 * i, 0.035], 0.053, 0.011);
      face.rod(i % 2 ? '#1E321F' : '#475B22', [d * (0.105 + 0.047 * i), -0.025, 0.089],
        [d * (0.131 + 0.082 * i), -0.28 - 0.027 * i, 0.114], 0.057, 0.012);
    }
    popIn(s, bark, 0.157, 0.221);
    s.drop(bark, 0.865, 0.183);
    const eyes = sprite(s, { w: 0.827, aspect: 0.34, at: s.p(0, 1.05, -0.32), blend: 'add', opacity: 0, draw: drawRedEyes });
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
    const m = parts(s, forest);
    const bark = solidMat(s, '#8D6140', { metal: 0.051, rough: 0.916, emissive: '#442114', emissiveIntensity: 0.71 });
    bark.vertexColors = true;
    // Taper and flute every root. Ribs continue around a bend so the
    // grain runs with the tree even as the scale climbs from the ground.
    function branch(parent: THREE.Object3D, knots: THREE.Vector3[], width: number) {
      const spine = new THREE.CatmullRomCurve3(knots);
      const shell = new THREE.TubeGeometry(spine, 12, width, 9);
      const pos = shell.getAttribute('position');
      const p = new THREE.Vector3(), c = new THREE.Vector3();
      const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
      for (let k = 0; k < pos.count; k++) {
        const f = Math.floor(k / 10) / 12;
        spine.getPointAt(f, c);
        const ridge = (k % 10) % 3;
        p.fromBufferAttribute(pos, k).sub(c).multiplyScalar((1.019 - f ** 1.4) * (ridge ? 0.936 : 1.148)).add(c);
        pos.setXYZ(k, p.x, p.y, p.z);
        const l = [1.315, 0.48, 0.85][ridge]!;
        colors.setXYZ(k, l, l, l);
      }
      shell.setAttribute('color', colors);
      shell.computeVertexNormals();
      m.part(shell, bark, [0, 0, 0], parent);
    }
    const N = 7;
    for (let i = 0; i < N; i++) {
      const a = Math.PI + 0.12 + (i / (N - 1)) * (Math.PI - 0.24);
      const R = (0.979 + s.rng() * 0.139) * s.fit(1, 0.88);
      const base = floorAt(s, Math.cos(a) * R, Math.sin(a) * R * 0.8, -0.02);
      const g = upright(s, base, forest);
      const side = i < 3 ? -1 : 1;
      const H = [1.41, 1.87, 2.269, 2.01, 2.146, 1.874, 1.506][i]!;
      const t = 0.017 + Math.min(i, 6 - i) * 0.059;
      const bend = side * s.fit(0.411, 0.206);
      const end = new THREE.Vector3(bend * 0.329, H, 0.02);
      branch(g, [new THREE.Vector3(), new THREE.Vector3(bend * 0.1, H * 0.277, 0.122),
        new THREE.Vector3(bend, H * 0.671, -0.17), new THREE.Vector3(bend * 1.043, H * 0.864, -0.095), end], 0.178);
      g.scale.y = 0.001;
      s.tl.to(g.scale, { y: 1, duration: 0.267, ease: 'power2.out' }, t);
      s.tl.to(g.scale, { y: 0.001, duration: 0.214, ease: 'power3.in' }, 0.791 + i * 0.011);
      for (const dir of [-1, 1]) {
        const crown = new THREE.Group();
        g.add(crown);
        crown.position.set(bend, H * 0.692, -0.153);
        const reach = s.fit(0.317, 0.224) * dir;
        branch(crown, [new THREE.Vector3(), new THREE.Vector3(reach * 0.687, 0.23, 0.068),
          new THREE.Vector3(reach * 1.091, 0.284, 0.01), new THREE.Vector3(reach, 0.472, 0.192)], 0.063);
        for (let j = 0; j < 5; j++) {
          const leaf = m.ball(j % 2 ? '#6A9E3D' : '#2A7328', [reach + 0.132 * Math.cos(j * 2.4), 0.433 + 0.088 * Math.sin(j * 2.4),
            0.159 + j * 0.018], [0.19, 0.052, 0.069], crown);
          leaf.rotation.set(j * 0.51, 0.46 * j, dir * (0.144 + j * 0.293));
        }
        popIn(s, crown, t + 0.168, 0.197, 1, 'back.out(1.7)');
        s.tl.to(crown.rotation, { z: dir * 0.29, duration: 0.212, yoyo: true, repeat: 1 }, t + 0.222);
      }
      s.at(t + 0.282, () => {
        flakes(s, g.localToWorld(end), { color: ['#4E9A2E', '#7CC24E', '#C8A165'], count: 8, spread: 0.177, shape: 'feather',
          size: [0.07, 0.12], speed: [0.2, 0.8], gravity: 1.1, life: [0.55, 0.98] });
      });
      s.at(t, () => {
        smoke(s, base, { color: ['#8C7B66', '#6A5D4C'], count: 4, spread: 0.08, size: [0.12, 0.2], rise: [0.3, 0.7] });
        shards(s, base, { color: ['#5A3E24', '#CFC7B8'], count: 4, speed: [1, 2.2], size: [0.02, 0.035] });
      });
    }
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
    const circle = s.fx.add(new THREE.Group());
    circle.position.copy(s.p(0, 0.095, -0.472));
    circle.quaternion.copy(s.fx.camera.quaternion);
    const metal = parts(s, circle);
    const hands = s.fx.track(shapeGeo(HAND, 0.083, 0.008));
    for (const sign of [-1, 1]) for (let i = 0; i < 6; i++) {
      const spoke = new THREE.Group();
      circle.add(spoke);
      spoke.rotation.z = sign * 0.163;
      metal.rod('*#B47732', [0, 0.44, 0], [0, 1.029, 0], 0.089, 0.047, spoke);
      const hand = metal.part(hands, '*#F2C866', [0, 1.123, 0.032], spoke);
      hand.scale.set(sign * 0.424, 0.437, 0.496);
      metal.ball('+#FFD977', [-sign * 0.03, 1.058, 0.072], [0.026, 0.026, 0.019], spoke);
      const t = 0.018 + 0.019 * i;
      popIn(s, spoke, t, 0.153, s.fit(1.088, 0.973));
      s.tl.to(spoke.rotation, { z: sign * (0.413 + i * 0.349), duration: 0.213, ease: 'power2.out' }, t);
      s.tl.to(spoke.rotation, { z: sign * (0.264 + i * 0.386), duration: 0.244, ease: 'sine.inOut' }, 0.428 + i * 0.013);
    }
    s.drop(circle, 0.763, 0.234);

    const x = s.fit(1.051, 0.926), scale = s.fit(2.119, 1.744);
    const hover = floorAt(s, x, -0.212, 1.182);
    const hit = floorAt(s, x, 0.049, 0.016);
    const g = upright(s, hover);
    const strike = hand(s, g, '*#EFC666');
    const palm = strike.root;
    palm.scale.setScalar(scale);
    palm.rotation.x = -0.241;
    const crest = parts(s, palm);
    crest.ball('*#D5952F', [0, -0.007, 0.069], [0.098, 0.101, 0.016]);
    for (const r of [0.082, 0.054]) crest.ring('#763F1F', [0, -0.007, 0.088], r, 0.006);
    for (let i = 0; i < 4; i++) crest.box('#643212', [0, -0.007, 0.087], [0.006, 0.16, 0.01]).rotation.z = i * Math.PI / 4;
    for (let i = 0; i < 3; i++) crest.rod(i === 1 ? '#783C18' : '*#DEAA3C', [0, -0.24 + i * 0.028, 0],
      [0, -0.21 + i * 0.028, 0], 0.122);
    const pose = { curl: 0.398 };
    strike.pose(pose.curl, 0.126, 0.16);
    s.tl.to(pose, { curl: 0.006, duration: 0.177, onUpdate: () => strike.pose(pose.curl, 0.074, 0.19) }, 0.187);
    s.tl.to(palm.rotation, { x: 1.517, duration: 0.176, ease: 'power2.in' }, 0.264);
    s.tl.to(palm.rotation, { x: 1.321, duration: 0.135, ease: 'power2.out' }, 0.456);
    popIn(s, g, 0.147, 0.126, 1, 'power2.out');
    s.tl.to(g.position, { y: s.disc.y + 0.094 * scale, duration: 0.143, ease: 'power3.in' }, 0.297);
    s.tl.to(g.position, { y: s.disc.y + 0.143 * scale, duration: 0.131, ease: 'power2.out' }, 0.459);
    s.tl.to(palm.rotation, { x: 0.41, duration: 0.277 }, 0.647);
    s.tl.to(g.position, { y: s.disc.y + 0.444 * scale, duration: 0.277 }, 0.647);
    s.at(0.44, () => {
      s.fx.crack(hit, { color: '#FFD27A', radius: 0.6, duration: 0.8, intensity: 1.5 });
      smoke(s, hit, { color: ['#B8A98E', '#8C7E68'], count: 10, spread: 0.3, size: [0.16, 0.3], rise: [0.3, 0.9] });
      shards(s, hit, { color: ['#CFC7B8', '#6E6A64', '#E8C66B'], count: 14, speed: [1.5, 3.4] });
      s.fx.shock(hit, { strength: 0.04, radius: 0.35, duration: 0.4 });
      s.fx.shake(0.22);
      s.fx.hitStop(0.04, 0.08);
      s.fx.light(hit.clone().setY(hit.y + 0.3), { color: '#FFD98A', intensity: 3.63, duration: 0.267, distance: 2.8 });
    });
    sfx(s, 0.44, 'mythic_punch', 0.5, 0.75);
    s.drop(g, 0.9, 0.2);
  },

  // Mob — ESP: a spoon floats up and bends, the meter slams "100%"… then flips to a rainbow "???%" and the spoon snaps.
  'mob-kageyama': (s) => {
    const silver = solidMat(s, '#D9DEE4', { metal: 0.85, rough: 0.2, emissive: '#3FD0FF', emissiveIntensity: 0.5 });
    const spoonAt = s.p(s.fit(-1.026, -0.842), -0.139, 0.173);
    const spoon = rig(s, spoonAt);
    const metal = parts(s, spoon);
    metal.rod('*#B0C7CA', [0, -0.326, 0], [0, 0.116, 0], 0.052, 0.026).scale.z = 0.45;
    metal.ball('*#B0C7CA', [0, -0.302, 0], [0.061, 0.094, 0.022]);
    metal.ring('*#C6DAE1', [0, -0.301, 0.013], 0.039, 0.007).scale.y = 1.512;
    // The deformation propagates along the neck before the narrowest
    // joint gives way. The bowl is a hollow shell with a polished lip.
    let link = spoon;
    for (let j = 0; j < 5; j++) {
      const joint = new THREE.Group();
      link.add(joint);
      joint.position.y = j ? 0.044 : 0.107;
      metal.rod('*#BDC8D4', [0, -0.009, 0], [0, 0.051, 0], 0.022, 0.021, joint);
      s.tl.to(joint.rotation, { z: 0.266 + j * 0.013, duration: 0.146, ease: 'back.out(1.6)' }, 0.101 + j * 0.028);
      s.tl.to(joint.rotation, { z: 0.423, duration: 0.11, ease: 'power2.in' }, 0.446);
      s.tl.to(joint.rotation, { z: 0.055, duration: 0.241, ease: 'elastic.out(1.1,0.56)' }, 0.56);
      link = joint;
    }
    const neck = new THREE.Group();
    link.add(neck);
    neck.position.y = 0.044;
    prop(s, new THREE.SphereGeometry(0.151, 28, 12, Math.PI, Math.PI), silver, [0, 0.181, 0], neck).scale.set(0.823, 1.345, 0.344);
    metal.ring('*#E1EDFA', [0, 0.181, 0], 0.124, 0.007, neck).scale.y = 1.632;
    const field = parts(s, spoon);
    for (let i = 0; i < 3; i++) {
      const band = field.ring('+#39A9EA', [0, -0.241 + 0.198 * i, 0], 0.116, 0.006);
      band.rotation.set(1.114, 0.25 * i, 0.071);
      s.tl.to(band.position, { y: 0.252, duration: 0.264, ease: 'power1.inOut' }, 0.192 + 0.035 * i);
      s.tl.to(band.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.089 }, 0.502);
    }
    popIn(s, spoon, 0, 0.117, s.fit(1.297, 1.06));
    const lifted = spoonAt.clone().addScaledVector(s.up, 0.26);
    s.tl.to(spoon.position, { x: lifted.x, y: lifted.y, z: lifted.z, duration: 0.55, ease: 'sine.out' }, 0);
    s.tl.to(spoon.rotation, { y: -0.73, z: -0.437, duration: 0.42, ease: 'sine.inOut' }, 0.05);
    s.at(0.14, () => s.fx.light(lifted, { color: '#3FD0FF', intensity: 10, duration: 0.5, distance: 2.5 }));
    motes(s, spoonAt, { color: ['#3FD0FF', '#BFF2FF'], count: 16, spread: 0.18, speed: [0.2, 0.6], shape: 'ring' });
    sfx(s, 0.14, 'vfx_mech', 0.22, 1.7);
    const meter = rig(s, s.p(0, 1.116, 0.08));
    const readout = parts(s, meter);
    const percentages = ['85%', '94%', '99%', '100%', '???%'];
    percentages.forEach((value, i) => {
      const face = readout.print(drawPct(value, i === 4), [0, 0, 0], 1.218, 0.487);
      const times = [0.012, 0.124, 0.215, 0.3, 0.56];
      face.visible = false;
      s.tl.set(face, { visible: true }, times[i]!);
      if (i < 4) s.tl.set(face, { visible: false }, times[i + 1]!);
      s.tl.fromTo(face.scale, { x: i < 3 ? 0.81 : 1.393, y: 1.349 }, { x: 1, y: 1,
        duration: i < 3 ? 0.077 : 0.143, ease: 'power3.out', immediateRender: false }, times[i]!);
    });
    s.at(0.3, () => {
      s.fx.shake(0.14);
      s.fx.shock(meter.position, { strength: 0.025, radius: 0.3, duration: 0.3 });
    });
    sfx(s, 0.3, 'mythic_snap', 0.4, 1);
    s.at(0.56, () => {
      spoon.attach(neck);
      glint(s, neck.getWorldPosition(new THREE.Vector3()), { color: '#82D5FF', size: 0.23 });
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
    s.tl.to(neck.position, { x: -0.164, y: 0.52, duration: 0.3, ease: 'power2.out' }, 0.56);
    s.tl.to(neck.rotation, { z: 6, duration: 0.3, ease: 'power1.out' }, 0.56);
    s.drop(meter, 0.84, 0.18);
    s.drop(spoon, 0.84, 0.18);
  },

  // Naruto — Kage Bunshin: four shadow clones of the slab poof out of smoke around him, then a Rasengan whirs at his side.
  'naruto-uzumaki': (s) => {
    const portrait = s.fx.camera.aspect < 0.9;
    const spots: [number, number, number][] = portrait ? [
      [-0.94, 0.65, -0.44], [0.94, 0.65, -0.44], [-1.03, -0.38, -0.58], [1.03, -0.38, -0.58],
    ] : [
      [-1.02, 0.03, -0.44],
      [1.02, 0.03, -0.44],
      [-1.92, 0.21, -0.9],
      [1.92, 0.21, -0.9],
    ];
    spots.forEach(([x, y, z], i) => {
      const g = s.fx.ghost(s.ctx.slab, { color: '#FF8A2A', opacity: 0, intensity: 1.4, portrait: 0.9 });
      g.object.position.addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z);
      g.object.scale.multiplyScalar(portrait ? 0.56 : i < 2 ? 0.84 : 0.72);
      g.object.rotation.z = -Math.sign(x) * (i < 2 ? 0.046 : 0.12);
      const at = g.object.position.clone();
      const tIn = 0.02 + i * 0.05;
      const tOut = 0.5 + i * 0.04;
      s.tl.set(g.opacity, { value: 0.86 }, tIn);
      g.object.position.addScaledVector(s.right, -x * 0.26);
      s.tl.to(g.object.position, { x: at.x, y: at.y, z: at.z, duration: 0.19, ease: 'back.out(1.34)' }, tIn);
      s.tl.to(g.opacity, { value: 0, duration: 0.06 }, tOut);
      s.at(tIn, () => smoke(s, at, { color: ['#FFFFFF', '#E9E4DA'], count: 7, spread: 0.3, size: [0.21, 0.32], rise: [0.2, 0.6], life: [0.45, 0.8], opacity: [0.35, 0.55] }));
      s.at(tOut, () => smoke(s, at, { color: ['#FFFFFF', '#E9E4DA'], count: 5, spread: 0.25, size: [0.22, 0.36], life: [0.35, 0.6], opacity: [0.3, 0.45] }));
      s.at(tOut + 0.1, () => g.dispose());
    });
    s.at(0.02, () => s.fx.light(s.p(0, -0.19, -0.52), { color: '#FF8A2A', intensity: 7, duration: 0.4, distance: 4 }));
    sfx(s, 0.02, 'vfx_stealth', 0.4, 1.25);
    // Rasengan
    // The palm cups the vortex. Three off-axis streams spiral from the shell
    // into the luminous core, while the open fingers close under its recoil.
    const rAt = s.p(s.fit(1.029, 0.878), -0.099, 0.292);
    const wrist = rig(s, rAt);
    const m = parts(s, wrist);
    const ninja = hand(s, wrist, '#DA925D', '#F6BD88');
    ninja.root.rotation.set(-1.007, 0.331, 0.56, 'ZXY');
    ninja.root.position.set(-0.027, -0.299, 0.047);
    ninja.root.scale.setScalar(1.32);
    m.rod('#DA611B', [0, -0.49, -0.012], [0, -0.241, -0.012], 0.155, 0.131, ninja.root);
    m.rod('#242632', [0, -0.289, -0.014], [0, -0.189, -0.011], 0.151, 0.122, ninja.root);
    m.box('*#A3AAC1', [0, -0.239, 0.124], [0.163, 0.068, 0.023], ninja.root);
    for (const sign of [-1, 1]) m.ball('*#DBE5F0', [sign * 0.061, -0.239, 0.138], [0.009, 0.009, 0.009], ninja.root);
    const palm = { pressure: 0.763 };
    const cup = () => ninja.pose([palm.pressure * 0.81, palm.pressure, 0.041 + palm.pressure, 0.082 + palm.pressure], 0.216, 0.251);
    cup();
    popIn(s, wrist, 0.256, 0.218, s.fit(1.136, 0.989), 'power2.out');
    s.tl.to(palm, { pressure: 0.158, duration: 0.214, ease: 'power2.out', onUpdate: cup }, 0.296);
    s.tl.to(palm, { pressure: 0.627, duration: 0.112, ease: 'power2.in', onUpdate: cup }, 0.721);
    s.tl.to(ninja.root.rotation, { z: 0.08, y: -0.222, duration: 0.413, ease: 'sine.inOut' }, 0.298);
    s.tl.to(ninja.root.position, { y: -0.176, duration: 0.097, ease: 'back.out(1.6)' }, 0.733);
    const ras = rig(s, rAt);
    prop(s, new THREE.SphereGeometry(0.094, 16, 12), glowMat(s, '#B3FCFF', { intensity: 1.94 }).material, undefined, ras);
    prop(s, new THREE.SphereGeometry(0.226, 24, 16), glowMat(s, '#2589FF', { intensity: 1.19, fresnel: true }).material, undefined, ras);
    const stream = new THREE.CatmullRomCurve3(Array.from({ length: 41 }, (_, j) => {
      const t = j / 40, a = t * TAU * 1.853, r = 0.094 + t * 0.164;
      return new THREE.Vector3(Math.sin(a) * r, Math.sin(Math.PI * t) * 0.085, Math.cos(a) * r);
    }));
    const filaments = new THREE.TubeGeometry(stream, 78, 0.008, 5);
    const ringM = glowMat(s, '#8DE7FF', { intensity: 1.577 });
    for (let i = 0; i < 3; i++) {
      const pivot = s.fx.add(new THREE.Group(), ras);
      pivot.rotation.set(0.394 + i * 0.811, 0, i * 1.18);
      const ring = prop(s, filaments, ringM.material, undefined, pivot);
      s.tl.to(ring.rotation, { y: 9 + i * 5, duration: 0.542, ease: 'power1.in' }, 0.3);
    }
    popIn(s, ras, 0.319, 0.257, s.fit(1.181, 1.034), 'back.out(1.34)');
    s.tl.to(ras.scale, { x: 0.731, y: 0.691, z: 0.713, duration: 0.103, ease: 'power2.in' }, 0.677);
    s.drop(wrist, 0.821, 0.176);
    s.at(0.3, () => {
      s.fx.light(rAt, { color: '#5EC8FF', intensity: 9, attack: 0.05, duration: 0.55, distance: 2.5 });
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
    const rip = floorAt(s, s.fit(-1.106, -0.886), -0.212, 0);
    const b = upright(s, rip.clone().setY(rip.y - 0.229));
    const inner = s.fx.add(new THREE.Group(), b);
    const m = parts(s, inner);
    // Floors buckle towards the middle from both ends of the tower.
    // The front and side windows stay attached to their own storey.
    const windows = spriteMat(s, canvasTex(s, drawWindows(s.rng), 112, 0.513), { blend: 'add' });
    const pane = new THREE.PlaneGeometry(0.339, 0.153);
    const aura = glowMat(s, '#5BFF8F', { intensity: 1.295, opacity: 0 });
    const field = new THREE.BoxGeometry(0.452, 0.226, 0.385);
    for (let j = 0; j < 6; j++) {
      const slab = s.fx.add(new THREE.Group(), inner);
      slab.position.y = (j - 2.5) * 0.192;
      if (j === 5 || j === 4) slab.scale.set(j === 5 ? 0.611 : 0.829, 1, j === 5 ? 0.611 : 0.829);
      m.box('*#2F4655', [0, 0, 0], [0.384, 0.193, 0.315], slab);
      m.box('#859195', [0, 0.093, 0], [0.41, 0.018, 0.341], slab);
      for (const sign of [-1, 1]) m.box('#779096', [sign * 0.18, 0, 0.151], [0.018, 0.189, 0.029], slab);
      prop(s, pane, windows, [0, 0, 0.162], slab);
      const side = prop(s, pane, windows, [0.195, 0, 0], slab);
      side.rotation.y = Math.PI / 2;
      side.scale.x = 0.855;
      prop(s, field, aura.material, undefined, slab);
      if (j === 5) {
        m.box('#83979A', [0, 0.143, 0], [0.192, 0.099, 0.148], slab);
        m.rod('*#B5D0D9', [0, 0.175, 0], [0, 0.429, 0], 0.027, 0.008, slab);
        m.ball('+#FF4B42', [0, 0.409, 0], [0.031, 0.019, 0.031], slab);
      }
      const t = 0.386 + Math.min(j, 5 - j) * 0.028;
      const sgn = j % 2 ? 1 : -1;
      s.tl.to(slab.rotation, { z: 0.716 * sgn, x: -0.378, y: (2.5 - j) * 0.457, duration: 0.139, ease: 'power2.in' }, t);
      s.tl.to(slab.position, { x: sgn * 0.073, y: 0.048 * (j - 2.5), z: sgn * 0.035, duration: 0.143, ease: 'power2.inOut' }, t);
      if (j % 2) s.at(t + 0.11, () => {
        shards(s, slab.getWorldPosition(new THREE.Vector3()), { color: ['#87ADB6', '#F6E2AD'], count: 5, speed: [0.9, 2.3] });
      });
    }
    popIn(s, inner, 0, 0.111, 1, 'power2.out');
    glowTo(s, aura, 0, 0.174, 0.112);
    const lift = rip.clone().setY(rip.y + 1.25);
    s.tl.to(b.position, { y: lift.y, duration: 0.38, ease: 'power2.out' }, 0);
    s.tl.to(inner.rotation, { z: -0.198, y: -0.469, x: 0.163, duration: 0.4, ease: 'sine.inOut' }, 0);
    shards(s, rip, { color: ['#16171A', '#CFC7B8', '#6E6A64'], count: 16, speed: [1.5, 3.2] });
    smoke(s, rip, { color: ['#9C948A', '#6E6A64'], count: 7, spread: 0.2 });
    s.fx.light(lift, { color: '#5BFF8F', intensity: 16, duration: 0.8, attack: 0.15, distance: 4 });
    sfx(s, 0, 'mythic_rumble', 0.35, 0.9);
    // crush
    s.tl.to(inner.scale, { x: 0.689, y: 0.685, z: 0.682, duration: 0.146, ease: 'power3.in' }, 0.42);
    s.tl.to(inner.rotation, { z: 2.4, y: 1.2, duration: 0.24, ease: 'power2.out' }, 0.42);
    glowTo(s, aura, 0.42, 0.281, 0.08);
    glowTo(s, aura, 0.51, 0.072, 0.07);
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
    const x = s.fit(1.056, 0.841);
    const at = s.p(x, 0.43, 0.199);
    const sc = rig(s, at);
    const shell = s.fx.add(new THREE.Group(), sc);
    const m = parts(s, shell);
    // Outer ceramic shell, hinge pin and the three vents on the ear unit.
    m.cut('#DBE5E8', [0.334, -0.003, -0.064],
      [[-0.09, -0.097], [-0.054, -0.161], [0.042, -0.161], [0.092, -0.103], [0.092, 0.117], [0.057, 0.16], [-0.09, 0.137]], 0.166);
    m.box('*#536979', [0.299, 0.022, 0.024], [0.084, 0.21, 0.031]);
    for (let i = 0; i < 3; i++) m.box('#273140', [0.384, i * 0.041, 0.025], [0.049, 0.018, 0.014]);
    m.rod('*#395464', [0.341, -0.08, 0.019], [0.341, -0.08, 0.058], 0.061);
    m.rod('#CD3727', [0.341, -0.08, 0.056], [0.341, -0.08, 0.089], 0.038, 0.032);
    m.box('#91B4C1', [0.267, -0.002, 0.012], [0.043, 0.26, 0.062]);
    const glass = s.fx.add(new THREE.Group(), sc);
    const tint = solidMat(s, '#0B2C17', { metal: 0.477, rough: 0.143, emissive: '#06381D', emissiveIntensity: 0.712 });
    // Tessellate the actual lens around the stress point. It bursts apart without
    // switching to a second, differently shaped collection of debris.
    const corners = [[-0.286, 0.017], [-0.266, -0.101], [-0.184, -0.148], [-0.035, -0.148],
      [0.208, -0.141], [0.255, -0.093], [0.255, 0.059], [0.255, 0.151],
      [0.085, 0.151], [0.04, 0.151], [-0.208, 0.151], [-0.278, 0.112]] as const;
    corners.forEach(([ax, ay], i) => {
      const [bx, by] = corners[(i + 1) % corners.length]!;
      const cx = (Math.min(ax, bx, 0.042) + Math.max(ax, bx, 0.042)) / 2;
      const cy = (Math.min(ay, by, 0.019) + Math.max(ay, by, 0.019)) / 2;
      const piece = prop(s, shapeGeo([[ax, ay], [bx, by], [0.042, 0.019]], 0.016), tint, [cx, cy, 0], glass);
      const flash = parts(s, piece).rod('+#77FF91', [ax - cx, ay - cy, 0.01], [0.042 - cx, 0.019 - cy, 0.01], 0.006, 0.002);
      flash.visible = false;
      s.tl.set(flash, { visible: true }, 0.371 + (i % 3) * 0.014);
      s.tl.to(piece.position, { x: 3.34 * cx - 0.092, y: 3.91 * cy, z: i % 2 ? 0.36 : -0.287, duration: 0.236, ease: 'power2.out' }, 0.411);
      s.tl.to(piece.rotation, { y: i % 2 ? 4.67 : -3.475, x: (i - 7) * 0.875, duration: 0.267, ease: 'power1.out' }, 0.411);
    });
    const times = [0.02, 0.149, 0.249, 0.351, 0.411];
    ['8000', '9000', '9001!', 'ERR'].forEach((value, i) => {
      const { mesh } = plate(s, glass, drawReadout(value), 0.511, 0.529, 256, 'add');
      mesh.position.set(-0.006, 0, 0.021);
      mesh.visible = false;
      s.tl.set(mesh, { visible: true }, times[i]!);
      s.tl.set(mesh, { visible: false }, times[i + 1]!);
    });
    const size = s.fit(1.435, 1.073);
    popIn(s, sc, 0, 0.102, size, 'back.out(1.372)');
    s.tl.fromTo(shell.rotation, { y: -0.71 }, { y: 0.056, duration: 0.171, ease: 'power2.out', immediateRender: false }, 0);
    sfx(s, 0.149, 'stat_tick', 0.35, 1.1);
    // overload jitter
    s.tl.to(sc.rotation, { z: sc.rotation.z + 0.08, duration: 0.03, yoyo: true, repeat: 5 }, 0.24);
    s.at(0.411, () => {
      shards(s, at, { color: ['#A8FFB8', '#38FF6A', '#E8FFF0'], count: 22, speed: [1.6, 3.8], size: [0.02, 0.05] });
      sparks(s, at, { color: ['#C8FFB0', '#FFFFFF'], count: 12 });
      glint(s, at, { color: '#C8FFB0', size: 0.4 });
      s.fx.shake(0.16);
      s.fx.fov(2);
      s.fx.light(at, { color: '#F4D35E', intensity: 16, duration: 0.4, distance: 3 });
    });
    sfx(s, 0.411, 'mythic_glass', 0.4, 1.1);
    s.drop(glass, 0.53, 0.172);
    const land = floorAt(s, s.fit(1.034, 0.926), 0.109, 0.131);
    const dest = land.clone().sub(at).applyQuaternion(sc.quaternion.clone().invert()).divideScalar(size);
    s.tl.to(shell.position, { x: dest.x - 0.106, y: dest.y + 0.291, z: dest.z, duration: 0.313, ease: 'power2.in' }, 0.411);
    s.tl.to(shell.rotation, { z: -1.353, y: 0.73, duration: 0.313, ease: 'power1.in' }, 0.411);
    s.tl.to(shell.position, { y: '+=0.082', duration: 0.068, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.724);
    s.tl.to(shell.rotation, { z: -1.597, duration: 0.176, ease: 'elastic.out(1,0.618)' }, 0.724);
    s.at(0.724, () => sparks(s, land, { color: ['#C0F9B8', '#78B0C7'], speed: [0.441, 1.324], count: 6, gravity: 3 }));
    s.drop(sc, 0.883, 0.168);
    word(s, 'È PIÙ DI 9000!', { t: 0.419, w: 1.6, fill: '#F4D35E', stroke: '#1F3FA8', skew: -0.12, hold: 0.45 });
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
    const x = s.fit(-1.159, -0.934);
    const start = s.p(x, -0.097, 0.334);
    const hole = s.p(0, 1.326, 0.032);
    const from = s.p(x - 0.277, 0.588, 0.317);
    const kb = rig(s, from);
    const blade = new THREE.Group();
    kb.add(blade);
    const key = parts(s, blade);
    key.rod('#2B282F', [0, -0.279, 0], [0, -0.024, 0], 0.045);
    for (let i = 0; i < 5; i++)
      key.rod('*#697387', [0, -0.255 + 0.038 * i, 0], [0, -0.246 + 0.038 * i, 0], 0.046);
    for (const sign of [-1, 1]) {
      key.box('*#EDAC2D', [sign * 0.197, -0.141, 0], [0.049, 0.334, 0.081]).rotation.z = sign * 0.097;
      key.box('#FFC43E', [0, -0.14 + sign * 0.151, 0], [0.437 - sign * 0.028, 0.057, 0.091]);
    }
    key.rod('*#40769A', [0, 0.028, 0], [0, 0.092, 0], 0.081, 0.065);
    key.rod('*#CCD6E3', [0, 0.081, 0], [0, 0.97, 0], 0.044, 0.039);
    key.rod('#F2FBFF', [-0.022, 0.094, 0.034], [-0.019, 0.968, 0.031], 0.007);
    key.rod('*#9CABC4', [0, 0.933, 0], [0, 0.982, 0], 0.052);
    key.cut('*#D6E4F0', [-0.157, 0.856, 0], [[0, 0.951], [-0.339, 0.951], [-0.339, 0.776], [-0.267, 0.867], [-0.223, 0.764], [-0.139, 0.862], [-0.087, 0.758], [0, 0.758]], 0.067);
    // The short lanyard hangs from the pommel, with a rotating crown charm.
    const chain = new THREE.Group();
    chain.position.y = -0.327;
    blade.add(chain);
    for (let i = 0; i < 5; i++) {
      const loop = key.ring('*#ABC5DD', [0, -i * 0.041, 0], 0.024, 0.006, chain);
      loop.rotation.y = i % 2 ? 1.102 : 0.146;
      loop.scale.y = 1.15;
    }
    key.cut('*#FCC84C', [0, -0.248, 0], [[-0.084, 0], [-0.103, 0.115], [-0.046, 0.065], [0, 0.137], [0.042, 0.059], [0.108, 0.106], [0.082, 0]], 0.023, chain);
    const aim = -Math.atan2(-x, 1.423);
    blade.rotation.order = 'ZXY';
    blade.rotation.z = aim + (s.ctx.sm.rig.calm ? 0.531 : TAU);
    s.tl.to(chain.rotation, { z: 1.513, duration: 0.308, ease: 'power1.inOut' }, 0.014);
    s.tl.to(chain.rotation, { z: -aim, duration: 0.514, ease: 'elastic.out(1,0.44)' }, 0.322);
    s.tl.to(blade.rotation, { z: aim, x: -0.156, duration: 0.32, ease: 'power2.out' }, 0);
    s.tl.to(blade.rotation, { y: 1.484, duration: 0.158, ease: 'power3.inOut' }, 0.358);
    s.tl.to(blade.rotation, { y: 0.074, z: -0.265, duration: 0.243, ease: 'back.out(1.37)' }, 0.679);
    fly(s, kb, { from, to: start, t: 0, dur: 0.3, arc: 0.15, ease: 'power2.out', trail: { color: '#F5C542', width: 0.05, length: 10 } });
    popIn(s, blade, 0.012, 0.133, s.fit(1.235, 1.059));
    const gate = rig(s, hole);
    const doors = parts(s, gate);
    doors.ring('*#FBC34F', [0, 0, -0.062], 0.358, 0.026);
    doors.ring('+#7CC8FF', [0, 0, -0.091], 0.399, 0.009);
    for (const side of [-1, 1]) {
      const hinge = new THREE.Group();
      gate.add(hinge);
      hinge.position.x = side * 0.305;
      doors.box('*#394876', [-side * 0.151, 0, 0], [0.302, 0.578, 0.052], hinge);
      for (const sign of [-1, 1]) {
        doors.box('*#FFDB84', [-side * 0.151, sign * 0.263, 0.037], [0.276, 0.022, 0.026], hinge);
        doors.box('*#EBA947', [-side * 0.151 + sign * 0.128, 0, 0.037], [0.021, 0.506, 0.026], hinge);
        doors.box('*#A3C6E9', [-side * 0.15, sign * 0.135, 0.038], [0.116, 0.116, 0.017], hinge).rotation.z = Math.PI / 4;
      }
      doors.ball('#FFE566', [-side * 0.214, 0, 0.047], [0.021, 0.021, 0.021], hinge);
      s.tl.to(hinge.rotation, { y: side * 1.987, duration: 0.255, ease: 'power2.inOut' }, 0.493);
    }
    popIn(s, gate, 0.119, 0.208);
    s.drop(gate, 0.927, 0.166);
    sfx(s, 0.28, 'mythic_sword_draw', 0.3, 1.35);
    s.at(0.36, () => {
      blade.updateWorldMatrix(true, false);
      const tip = blade.localToWorld(new THREE.Vector3(0, 0.98, 0));
      s.fx.beam(tip, hole, { color: '#FFE7A0', width: 0.035, duration: 0.3, intensity: 2.6, attack: 0.04 });
      glint(s, tip, { color: '#FFF3C8', size: 0.26 });
      s.fx.light(hole, { color: '#F5C542', intensity: 5.41, duration: 0.6, distance: 3 });
    });
    emblem(s, drawKeyhole, { t: 0.38, at: hole.clone().addScaledVector(s.toCam, 0.102), w: 0.431, aspect: 1.15, blend: 'add', hold: 0.32, pop: 0.16, drift: 1.12 });
    s.at(0.592, () => motes(s, hole, { color: ['#FFE7A0', '#FFFFFF'], count: 18, spread: 0.3, shape: 'star', speed: [0.3, 0.8] }));
    sfx(s, 0.495, 'rarity_epic', 0.3, 1.3);
    s.drop(kb, 0.9, 0.18);
  },

  // Aang — he zips round the slab on an air scooter, the four elements orbit him once and his arrow tattoo lights up.
  aang: (s) => {
    const scooterC = s.p(0, -0.641, 0);
    const ball = rig(s, s.p(-0.92, -0.641, 0));
    prop(s, new THREE.SphereGeometry(0.194, 18, 12), glowMat(s, '#E8FBFF', { intensity: 1.8, opacity: 0.8, fresnel: true }).material, undefined, ball);
    const swirl = prop(s, new THREE.TorusGeometry(0.186, 0.014, 6, 30), glowMat(s, '#9FE3FF', { intensity: 2.4 }).material, undefined, ball);
    s.tl.to(swirl.rotation, { x: '+=30', y: '+=12', duration: 0.42, ease: 'none' }, 0);
    popIn(s, ball, 0, 0.08);
    orbit(s, [ball], { t: 0, dur: 0.4, radius: 0.92, squash: 0.527, speed: TAU / 0.4, center: scooterC, axisA: s.right, axisB: s.toCam, phase: Math.PI });
    const stopScooter = s.fx.trail(ball, { color: '#DFF6FF', width: 0.09, length: 16, intensity: 1.3 });
    s.at(0.4, () => stopScooter(0.2));
    s.drop(ball, 0.4, 0.08);
    sfx(s, 0, 'card_whoosh', 0.4, 1.15);
    // Each element keeps its own silhouette all the way around the orbit.
    const water = rig(s, s.center);
    const wave = parts(s, water);
    const crest = strand(s, water, solidMat(s, '#208ECE', { metal: 0.21, rough: 0.167, emissive: '#175496' }), 18);
    const foam = crest.pts.map((_, i) => wave.ball(i > 8 ? '#B1F8FF' : '#50BBE2', [0, 0, 0], [0.032, 0.024, 0.036]));
    const drift = { angle: 0 };
    const curl = () => {
      crest.pts.forEach((v, i) => {
        const f = i / 18;
        const a = -2.565 + 6.114 * f + 0.396 * f * Math.sin(drift.angle);
        const r = 0.216 - 0.157 * f;
        v.set(-r * Math.cos(a), r * Math.sin(a), f * 0.08);
        foam[i]!.position.set(v.x * 1.192, v.y * 1.19, v.z + 0.028);
        foam[i]!.scale.setScalar(0.029 + 0.012 * Math.sin(a * 2.46 + drift.angle));
      });
      crest.bend(0.053);
    };
    curl();
    s.tl.to(drift, { angle: TAU * 1.773, duration: 0.788, ease: 'none', onUpdate: curl }, 0.226);
    for (let i = 0; i < 7; i++) {
      const drop = wave.ball('#88E5FF', [0.079 + i * 0.014, 0.116, 0], [0.016, 0.033, 0.016]);
      s.tl.to(drop.position, { x: 0.141 + i * 0.019, y: 0.194 + 0.056 * (i % 3), duration: 0.139 + i * 0.007, yoyo: true, repeat: 2, ease: 'sine.inOut' }, 0.324 + 0.037 * i);
    }
    const earth = rig(s, s.center);
    const rock = parts(s, earth);
    rock.part(new THREE.DodecahedronGeometry(0.168, 0), '#A97641', [0, 0, 0]);
    const lump = new THREE.IcosahedronGeometry(0.042, 0);
    for (let i = 0; i < 8; i++) {
      const a = TAU * i / 8;
      const stone = rock.part(lump, i % 2 ? '#E6B876' : '#674025', [Math.cos(a) * 0.119, Math.sin(a) * 0.105, i % 2 ? 0.071 : -0.035]);
      stone.scale.y = 1.41;
      s.tl.to(stone.position, { x: Math.cos(a) * 0.237, y: Math.sin(a) * 0.227, duration: 0.141, yoyo: true, repeat: 2 }, 0.398 + i * 0.02);
    }
    s.tl.to(earth.rotation, { z: 2.541, x: -1.831, duration: 0.691, ease: 'sine.inOut' }, 0.304);
    const fire = rig(s, s.center);
    const flame = parts(s, fire);
    flame.ball('#F14A14', [0, -0.047, 0], [0.138, 0.136, 0.114]);
    for (let i = 0; i < 9; i++) {
      const a = TAU * i / 9;
      const flamelet = new THREE.Group();
      fire.add(flamelet);
      flamelet.position.set(Math.sin(a) * 0.076, -0.109, Math.cos(a) * 0.076);
      flame.rod(i % 3 ? '#FF7A17' : '+#FFAA24', [0, 0, 0], [0.032 * Math.sin(a), 0.303 + 0.024 * (i % 3), 0], 0.068, 0, flamelet);
      s.tl.to(flamelet.rotation, { z: Math.sin(2.1 * i) * 0.598, duration: 0.093 + i * 0.005, ease: 'sine.inOut', repeat: 4, yoyo: true }, 0.343);
      s.tl.to(flamelet.scale, { y: 0.563, duration: 0.107, repeat: 4, yoyo: true }, 0.313 + i * 0.017);
    }
    flame.ball('+#FFEE83', [0, -0.035, 0.116], [0.06, 0.091, 0.047]);
    const air = rig(s, s.center);
    const column = parts(s, air);
    const funnel = strand(s, air, glowMat(s, '#E2FBFF', { intensity: 1.762 }).material, 54);
    funnel.pts.forEach((v, i) => {
      const f = i / 54;
      const a = f * TAU * 3.677;
      const r = 0.029 + 0.19 * f ** 1.47;
      v.set(0.082 * Math.sin(f * 4.12) + Math.cos(a) * r, 0.452 * f - 0.19, Math.sin(a) * r);
      if (i % 6 === 0)
        column.ball('#EAFBFF', [v.x * 1.17, v.y, v.z * 1.17], [0.034, 0.012, 0.022]);
    });
    funnel.bend(0.016);
    s.tl.to(air.rotation, { y: 12.35, z: 0.355, duration: 0.725, ease: 'none' }, 0.251);
    const elems = [water, earth, fire, air];
    elems.forEach((e, i) => {
      popIn(s, e, 0.217 + i * 0.036, 0.127, s.fit(1.088, 0.923));
      s.drop(e, 0.913, 0.181);
    });
    const orbitPhase = { a: 0 };
    const move = () => {
      elems.forEach((e, i) => {
        const a = Math.PI * 0.271 + (i / 4) * TAU + orbitPhase.a;
        s.p(Math.cos(a) * s.fit(1.238, 1.017), 0.029 + Math.sin(a) * 1.076, -0.138 + 0.285 * Math.sin(2 * a), e.position);
      });
    };
    move();
    s.tl.to(orbitPhase, { a: s.ctx.sm.rig.calm ? Math.PI / 2 : TAU, duration: 0.711, ease: 'sine.inOut', onUpdate: move }, 0.219);
    let stopWater: ((fade?: number) => void) | null = null;
    let stopFire: ((fade?: number) => void) | null = null;
    s.at(0.317, () => {
      stopWater = s.fx.trail(elems[0]!, { color: '#4FC3F7', width: 0.06, length: 12 });
      stopFire = s.fx.trail(elems[2]!, { color: '#FF8F00', width: 0.06, length: 12 });
    });
    s.at(0.917, () => {
      stopWater?.(0.15);
      stopFire?.(0.15);
    });
    emblem(s, drawArrow, { t: 0.56, where: 'above', w: 0.42, aspect: 1.1, blend: 'add', hold: 0.3, pop: 0.14 });
    s.at(0.56, () => {
      glint(s, s.p(0, 1.1, 0.1), { color: '#BFEFFF', size: 0.4 });
      s.fx.light(s.p(0, 0.9, 0.2), { color: '#4FC3F7', intensity: 8, duration: 0.5, distance: 3 });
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
    const wood = parts(s, staff);
    wood.rod('#744A31', [0, 0, 0], [0, 1.574, 0], 0.037, 0.061);
    wood.rod('*#B39666', [0, 0, 0], [0, 0.116, 0], 0.046, 0.04);
    // Twisted roots converge below the stone. Each one bends open when the
    // ferrule strikes, briefly exposing the cut crystal inside the crown.
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      const b = new THREE.Group();
      b.rotation.y = a;
      staff.add(b);
      const bark = i % 2 ? '#AC8156' : '#553727';
      wood.rod(bark, [0.029, 0.153, -0.024], [0.027, 0.804, 0.032], 0.007, 0.013, b);
      wood.rod(bark, [0.027, 0.804, 0.032], [0.054, 1.411, -0.017], 0.013, 0.025, b);
      const finger = new THREE.Group();
      finger.position.set(0.054, 1.403, -0.017);
      b.add(finger);
      wood.rod(bark, [0, 0, 0], [0.087, 0.221, 0.033], 0.029, 0.041, finger);
      wood.rod(bark, [0.087, 0.221, 0.033], [0.069, 0.357, 0.059], 0.041, 0.018, finger);
      wood.rod(bark, [0.069, 0.357, 0.059], [0.008, 0.421 + i * 0.018, 0.006], 0.018, 0.002, finger);
      wood.rod(bark, [0.081, 0.237, 0.031], [0.145, 0.314, -0.013], 0.019, 0.003, finger);
      s.tl.to(finger.rotation, { z: -0.561, duration: 0.159, ease: 'back.out(1.7)' }, 0.18 + i * 0.01);
      s.tl.to(finger.rotation, { z: 0, duration: 0.225, ease: 'power2.inOut' }, 0.581 + i * 0.014);
    }
    const gem = wood.part(new THREE.OctahedronGeometry(0.111, 0), '+#DCFBFF', [0, 1.697, 0]);
    gem.scale.y = 1.467;
    s.tl.to(gem.position, { y: 1.909, duration: 0.211, ease: 'power3.out' }, 0.194);
    s.tl.to(gem.position, { y: 1.697, duration: 0.233, ease: 'sine.inOut' }, 0.538);
    s.tl.to(gem.rotation, { y: TAU * 0.742, duration: 0.669, ease: 'power1.inOut' }, 0.158);
    popIn(s, g, 0, 0.1, 1, 'power2.out');
    s.tl.to(staff.position, { y: 0, duration: 0.1, ease: 'power4.in' }, 0.08);
    s.tl.to(staff.rotation, { z: 0, duration: 0.1, ease: 'power2.in' }, 0.08);
    s.at(0.18, () => {
      const top = gem.getWorldPosition(new THREE.Vector3());
      s.fx.crack(floorAt(s, 0.82, 0.3, 0.004), { color: '#DDE8FF', radius: 0.75, duration: 0.85, intensity: 1.6 });
      s.fx.shock(foot, { strength: 0.035, radius: 0.4, duration: 0.4 });
      s.fx.light(top, { color: '#F4F8FF', intensity: 18, duration: 0.5, distance: 5 });
      glint(s, top, { size: 0.55, life: 0.4 });
      sparks(s, foot, { color: ['#FFFFFF', '#DDE8FF'], count: 18, speed: [2, 4.5], dir: s.up, cone: 1.1 });
      s.fx.flash('#FFFFFF', 0.18, 0.22);
      s.fx.shake(0.22);
      s.fx.hitStop(0.04, 0.08);
    });
    sfx(s, 0.18, 'clash_hit', 0.5, 0.6);
    word(s, 'TU NON PUOI PASSARE!', { t: 0.18, w: 1.75, fill: '#FFFFFF', stroke: '#3A4250', halo: '#BFD4FF', hold: 0.48 });
    // A long churchwarden stem, a glowing ember and two slow, tilted
    // toroidal plumes. Their rims deform as the smoke lifts from the bowl.
    const pipe = rig(s, s.p(s.fit(-0.869, -0.658), -0.277, 0.091));
    const briar = parts(s, pipe);
    briar.rod('#794326', [0, -0.136, 0], [0, 0.078, 0], 0.076, 0.114);
    briar.ball('#66351C', [0, -0.114, 0], [0.078, 0.069, 0.074]);
    briar.ring('*#D6A152', [0, 0.074, 0], 0.105, 0.016).rotation.x = Math.PI / 2;
    briar.rod('#241513', [0, 0.072, 0], [0, 0.076, 0], 0.097);
    const ember = briar.ball('+#FF7919', [0, 0.079, 0], [0.071, 0.011, 0.073]);
    const stem = strand(s, pipe, solidMat(s, '#5D3823', { emissive: '#3F210F', rough: 0.446 }), 24);
    const path = new THREE.CubicBezierCurve3(new THREE.Vector3(-0.051, -0.098, 0), new THREE.Vector3(-0.519, -0.131, 0.062), new THREE.Vector3(-0.271, 0.32, 0), new THREE.Vector3(-0.779, 0.437, -0.138));
    stem.pts.forEach((v, i) => path.getPoint(i / 24, v));
    stem.bend(0.027);
    briar.rod('*#C6AE80', [-0.059, -0.098, 0], [-0.162, -0.094, 0.009], 0.043, 0.033);
    briar.rod('#262027', [-0.734, 0.424, -0.113], [-0.824, 0.449, -0.143], 0.032, 0.024);
    pipe.rotation.x = 0.316;
    popIn(s, pipe, 0.284, 0.138, s.fit(1.096, 0.818));
    s.tl.to(pipe.rotation, { x: 0.161, z: -0.286, duration: 0.457, ease: 'sine.inOut' }, 0.424);
    s.tl.to(ember.scale, { y: 0.052, duration: 0.101, repeat: 3, yoyo: true }, 0.43);
    s.drop(pipe, 0.922, 0.184);
    for (let i = 0; i < 2; i++) {
      const t = 0.472 + i * 0.153;
      const puff = rig(s, s.center);
      const vapor = strand(s, puff, glowMat(s, '#E0E2DD', { opacity: 0.511, intensity: 1.101, blend: 'alpha' }).material, 40, true);
      const lift = { y: 0 };
      puff.visible = false;
      s.at(t, () => {
        ember.getWorldPosition(puff.position);
        puff.visible = true;
        smoke(s, puff.position, { count: 8, size: [0.042, 0.092], spread: 0.072, rise: [0.384, 0.712], opacity: [0.231, 0.414] });
      });
      s.tl.to(lift, { y: 1, duration: 0.525, ease: 'power1.out', onUpdate: () => {
        const y = lift.y;
        vapor.pts.forEach((v, j) => {
          const a = j * TAU / 40;
          const radius = 0.056 + y * (0.276 - i * 0.072) + Math.sin(4 * a + y * 8) * 0.019 * y;
          v.set(radius * Math.cos(a) + y * (i ? 0.106 : -0.246), y * 0.927 + radius * Math.sin(a) * (0.166 + 0.546 * y), radius * Math.sin(a) * 0.721);
        });
        vapor.bend(0.029 - y * 0.013);
      } }, t);
      s.drop(puff, t + 0.36, 0.188);
    }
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
    const arms = rig(s, s.center);
    const kit = parts(s, arms);
    const half = s.fit(0.956, 0.813);
    const gold = '*#F2B84A', steel = '*#A3BAD1';
    const wrists = [-1, 1].map(d => {
      const arm = new THREE.Group();
      arms.add(arm);
      arm.position.set(d * half, 0.129, 0.168 + d * 0.061);
      const fist = hand(s, arm, '#D98C66', '#F6AE98');
      fist.root.position.y = 0.357;
      fist.root.rotation.y = -0.417 * d;
      fist.root.scale.set(d * 0.941, 0.941, 0.941);
      fist.pose(0.946, 0.045, 0.961);
      kit.rod(steel, [0, -0.317, 0], [0, 0.216, 0], 0.181, 0.114, arm);
      kit.rod('#CA7050', [0, -0.484, 0], [0, -0.265, 0], 0.182, 0.161, arm);
      for (let j = 0; j < 5; j++) {
        const y = [-0.311, -0.251, -0.214, 0.114, 0.191][j]!;
        kit.ring(gold, [0, y, 0], 0.143 - 0.128 * y, j % 3 === 0 ? 0.024 : 0.013, arm).rotation.x = Math.PI / 2;
      }
      for (const sign of [-1, 1]) {
        kit.rod(gold, [0, -0.123, 0.153], [0.112 * sign, 0.074, 0.088], 0.021, 0.022, arm);
        kit.rod(gold, [0, -0.164, 0.163], [0.112 * sign, 0.027, 0.108], 0.011, 0.011, arm);
      }
      const star: [number, number][] = [];
      for (let j = 0; j < 10; j++) {
        const a = j * Math.PI / 5, r = j % 2 ? 0.041 : 0.08;
        star.push([r * Math.sin(a), r * Math.cos(a)]);
      }
      kit.cut('*#C12032', [0, 0.014, 0.149], star, 0.032, arm);
      popIn(s, arm, d === -1 ? 0 : 0.144, 0.159, s.fit(1.089, 0.943));
      s.tl.fromTo(arm.rotation, { z: d * 1.174 }, { z: d * 0.242, duration: 0.178, ease: 'power2.out' }, d < 0 ? 0.035 : 0.154);
      s.tl.to(arm.position, { x: 0.005 * d, y: 1.014, z: 0.043 + d * 0.161, duration: 0.217, ease: 'power3.inOut' }, 0.644);
      s.tl.to(arm.rotation, { z: d * 0.825, duration: 0.203, ease: 'power2.inOut' }, 0.658);
      return arm;
    });
    const lasso = rig(s, s.center);
    const rope = glowMat(s, '#FFD150', { intensity: 1.82 });
    const loop = strand(s, lasso, rope.material, 56, true);
    const lead = strand(s, lasso, rope.material, 25);
    const knot = parts(s, lasso).ball('*#F3BC28', [0, 0, 0], [0.047, 0.051, 0.042]);
    const state = { angle: 0, h: 1.113, rx: 0.034, ry: 0.285, rz: 0.44, cinch: 0 };
    const source = new THREE.Vector3();
    const update = () => {
      const { angle, h, rx, ry, rz, cinch } = state;
      for (let j = 0; j < 56; j++) {
        const a = angle + j * TAU / 56;
        loop.pts[j]!.set(rx * Math.cos(a), h + ry * Math.sin(a) + 0.092 * (1 - cinch) * Math.sin(a * 2 - angle),
          rz * Math.sin(a) + 0.027);
      }
      loop.bend(0.022);
      knot.position.copy(loop.pts[0]!);
      source.set(0, 0.397, 0.096);
      lasso.worldToLocal(wrists[0]!.localToWorld(source));
      for (let j = 0; j < lead.pts.length; j++) {
        const u = j / 25;
        lead.pts[j]!.lerpVectors(source, knot.position, u);
        lead.pts[j]!.x -= Math.sin(u * Math.PI) * (0.366 - 0.316 * cinch);
        lead.pts[j]!.y -= (1 - cinch) * Math.sin(Math.PI * u) * 0.177;
      }
      lead.bend(0.016);
    };
    update();
    s.tl.to(state, { angle: Math.PI * (s.ctx.sm.rig.calm ? 1 : 5), duration: 0.52, ease: 'power1.inOut', onUpdate: update }, 0);
    s.tl.to(state, { rx: s.fit(1.186, 0.95), duration: 0.227, ease: 'back.out(1.535)', onUpdate: update }, 0);
    s.tl.to(state, { h: -0.679, rx: 0.581, ry: 0.039, rz: 0.212, cinch: 1, duration: 0.232, ease: 'power2.inOut', onUpdate: update }, 0.318);
    s.tl.to(state, { rx: 0.509, rz: 0.143, duration: 0.072, ease: 'back.out(1.9)', onUpdate: update }, 0.555);
    s.tl.to(rope.intensity, { value: 3.124, duration: 0.068, yoyo: true, repeat: 1 }, 0.525);
    sfx(s, 0, 'card_whoosh', 0.35, 0.85);
    s.drop(lasso, 0.59, 0.075);
    const ammo = parts(s, arms);
    for (const [j, t] of [0.395, 0.477, 0.548, 0.62].entries()) {
      const side = j % 2, d = side ? 1 : -1;
      const arm = wrists[side]!;
      const slug = new THREE.Group();
      arm.add(slug);
      ammo.rod('*#B86B2D', [0, -0.071, 0], [0, 0.024, 0], 0.037, 0.035, slug);
      ammo.ball('*#F6CB80', [0, 0.033, 0], [0.035, 0.049, 0.035], slug);
      ammo.rod('+#F9DF86', [0, -0.081, 0], [0, -0.373, 0], 0.019, 0.002, slug);
      const y = j < 2 ? 0.041 : -0.153;
      const at = new THREE.Vector3(d * 0.113, y, 0.143);
      slug.visible = false;
      s.tl.set(slug, { visible: true }, t - 0.136);
      s.tl.fromTo(slug.position, { x: 1.242 * d, y: y + 0.323, z: 0.647 }, { x: at.x, y, z: at.z, duration: 0.136, ease: 'none' }, t - 0.136);
      slug.rotation.z = d * 1.847;
      s.tl.to(slug.position, { x: d * 0.727, y: y + 1.317, z: 0.484, duration: 0.137, ease: 'none' }, t);
      s.tl.set(slug.rotation, { z: -d * 0.436 }, t);
      s.tl.set(slug, { visible: false }, t + 0.138);
      s.tl.to(arm.rotation, { z: 0.397 * d, duration: j === 3 ? 0.018 : 0.047, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
      s.at(t, () => {
        const p = arm.localToWorld(at);
        sparks(s, p, { color: ['#FFFFFF', '#FFE6A0'], count: 13, speed: [2.5, 5], dir: dirOf(s, d, 0.45), cone: 0.906 });
        glint(s, p, { size: 0.243, life: 0.142 });
      });
    }
    s.at(0.862, () => {
      const p = s.p(0, 1.014, 0.121);
      s.fx.shockwave(p, { radius: 1.478, facing: 'camera', color: '#FFD95E', thickness: 0.063, intensity: 2.284, duration: 0.312 });
      sparks(s, p, { count: 21, color: ['#FFE8A9', '#FFF4C7'] });
      s.fx.shake(0.123);
    });
    sfx(s, 0.862, 'clash_hit', 0.33, 1.39);
    s.drop(arms, 0.959, 0.157);
  },

  // Yoda — a green lightsaber ignites, cartwheels over the slab in his flipping frenzy, then stops dead: "FARE. O NON FARE."
  yoda: (s) => {
    const a = s.p(-s.fit(1.112, 0.813), -0.25, 0.2);
    const b = s.p(0, 1.089, -0.251);
    const c = s.p(s.fit(0.908, 0.737), -0.167, 0.147);
    const sab = rig(s, a);
    const spin = s.fx.add(new THREE.Group(), sab);
    // Three fingers curl around the short emitter. The free hand stays
    // low and raises the training stones as the blade crosses overhead.
    const buildGrip = (parent: THREE.Object3D, open: boolean) => {
      const m = parts(s, parent);
      const hand = new THREE.Group();
      parent.add(hand);
      m.ball('#8EAB6A', [0, -0.024, 0], [0.129, 0.116, 0.072], hand);
      m.rod('#6F824F', [0, -0.158, -0.027], [0, -0.051, -0.009], 0.067, 0.088, hand);
      m.rod('#AA9069', [0, -0.339, -0.205], [0, -0.137, -0.043], 0.104, 0.174, hand);
      m.rod('#DEC69A', [0, -0.146, -0.051], [0, -0.118, -0.037], 0.174, 0.181, hand);
      m.rod('#655036', [0, -0.105, -0.035], [0, -0.113, -0.037], 0.129, 0.138, hand);
      for (let i = 0; i < 7; i++) {
        const a = i * TAU / 7;
        m.rod('#D2B994', [0.153 * Math.cos(a), -0.135, -0.046 + 0.143 * Math.sin(a)],
          [0.103 * Math.cos(a), -0.324, -0.181 + 0.1 * Math.sin(a)], 0.025, 0.012, hand);
      }
      for (const i of [-1, 0, 1]) {
        const base = new THREE.Group(), tip = new THREE.Group();
        base.position.set(0.082 * i, i ? 0.028 : 0.047, i < 0 ? 0.051 : 0.018);
        hand.add(base);
        tip.position.y = i < 0 ? 0.103 : 0.129;
        base.add(tip);
        m.rod('#96AE69', [0, 0, 0], [0, tip.position.y, 0], 0.043, 0.032, base);
        m.ball('#799654', [0, 0, 0], [0.035, 0.035, 0.034], tip);
        m.rod('#8DA961', [0, 0, 0], [0, 0.093, 0.005], 0.034, 0.024, tip);
        m.rod('#DCD3AF', [0, 0.078, -0.012], [0, 0.137, 0.018], 0.026, 0.003, tip);
        base.rotation.set(1.372, 0, -0.049 * i);
        tip.rotation.x = 1.641;
        if (open) {
          s.tl.to(base.rotation, { x: 0.158 + 0.127 * i, z: -i * 0.427, duration: 0.268, ease: 'power2.out' }, 0.291);
          s.tl.to(tip.rotation, { x: 0.214, duration: 0.319, ease: 'power2.out' }, 0.314);
          s.tl.to(tip.rotation, { x: 0.885, duration: 0.175, ease: 'sine.inOut' }, 0.705);
        }
      }
      return hand;
    };
    const hilt = parts(s, spin);
    hilt.rod('*#BFCAD1', [0, -0.353, 0], [0, 0.022, 0], 0.052, 0.059);
    for (let k = 0; k < 8; k++) hilt.ring(k % 2 ? '*#4C5A65' : '#1E222D', [0, -0.043 * k - 0.011, 0], 0.055, 0.0094).rotation.x = Math.PI / 2;
    hilt.rod('*#282A35', [0, -0.021, 0], [0, 0.043, 0], 0.071, 0.078);
    hilt.rod('*#637386', [0, 0.032, 0], [0, 0.078, 0], 0.075, 0.062);
    hilt.rod('+#7DFF84', [0, 0.066, 0], [0, 0.083, 0], 0.052, 0.044);
    hilt.box('*#C49B46', [-0.061, -0.067, 0.017], [0.041, 0.084, 0.057]);
    hilt.ball('+#F42C27', [-0.065, -0.059, 0.054], [0.014, 0.014, 0.011]);
    const fist = buildGrip(spin, false);
    fist.rotation.z = Math.PI / 2;
    fist.position.set(0.033, -0.18, -0.076);
    const wrist = rig(s, s.p(-s.fit(0.953, 0.816), -0.561, 0.056));
    const palm = buildGrip(wrist, true);
    popIn(s, palm, 0.245, 0.187, 1.229);
    palm.rotation.set(0.855, -0.193, 0.451);
    s.tl.to(palm.rotation, { x: 0.119, z: -0.058, duration: 0.348, ease: 'power2.out' }, 0.302);
    const stone = parts(s, wrist);
    for (let i = 0; i < 5; i++) {
      const r = 0.182 - 0.021 * i;
      const rock = stone.part(new THREE.DodecahedronGeometry(r), i % 2 ? '#676B52' : '#454941', [0, 0, 0]);
      rock.scale.set(1.158, 0.713, 0.817);
      rock.visible = false;
      const t = 0.343 + 0.064 * i;
      rock.position.set(0.435, -0.37, 0);
      s.tl.set(rock, { visible: true }, t);
      s.tl.to(rock.position, { x: -0.03 + 0.071 * Math.sin(i * 3.78), y: 0.588 + 0.328 * i - i * i * 0.014, duration: 0.275, ease: 'power2.out' }, t);
      s.tl.to(rock.rotation, { y: i + 0.87, z: (i % 2 ? 1 : -1) * 2.92, duration: 0.59, ease: 'power1.out' }, t);
      stone.ball('+#8ED55A', [0, r * 0.681, 0], [r * 0.207, r * 0.163, r * 0.253], rock);
      s.at(t + 0.218, () => motes(s, rock.getWorldPosition(new THREE.Vector3()), { count: 6, color: ['#C8EBA3', '#EFFFFF'], spread: [0.149, 0.119, 0.082] }));
    }
    s.drop(wrist, 0.923, 0.189);
    const beam = s.fx.add(new THREE.Group(), spin);
    const bladeGeo = new THREE.CylinderGeometry(0.037, 0.039, 1.042, 12);
    bladeGeo.translate(0, 0.521, 0);
    const coreGeo = new THREE.CylinderGeometry(0.019, 0.023, 1.035, 9);
    coreGeo.translate(0, 0.519, 0);
    prop(s, bladeGeo, glowMat(s, '#7CFF6A', { intensity: 2.6, opacity: 0.85 }).material, undefined, beam);
    prop(s, coreGeo, glowMat(s, '#F2FFF0', { intensity: 3 }).material, undefined, beam);
    beam.scale.set(1, 0.001, 1);
    s.tl.to(beam.scale, { y: 1, duration: 0.12, ease: 'power3.out' }, 0.02);
    popIn(s, sab, 0, 0.08);
    sfx(s, 0.02, 'mythic_sword_draw', 0.35, 1.15);
    s.at(0.02, () => s.fx.light(a, { color: '#7CFF6A', intensity: 7, duration: 0.346, attack: 0.08, distance: 3 }));
    fly(s, sab, { from: a, to: b, t: 0.16, dur: 0.17, arc: 0.12, ease: 'power1.inOut' });
    fly(s, sab, { from: b, to: c, t: 0.33, dur: 0.17, arc: 0.12, ease: 'power1.inOut' });
    park(sab, a);
    s.tl.to(spin.rotation, { z: s.ctx.sm.rig.calm ? -0.196 : -2 * TAU - 0.196, duration: 0.34, ease: 'none' }, 0.16);
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.15, () => {
      stop = s.fx.trail(beam, { color: '#7CFF6A', width: 0.08, length: 14, intensity: 1.4, offset: [0, 0.938, 0] });
    });
    s.at(0.52, () => {
      stop?.(0.2);
      glint(s, beam.localToWorld(new THREE.Vector3(0, 1.039, 0)), { color: '#E8FFE0', size: 0.3 });
    });
    sfx(s, 0.16, 'card_whoosh', 0.3, 1.35);
    word(s, 'FARE. O NON FARE.', { t: 0.52, w: 1.5, font: 'serif', italic: true, fill: '#EFFFE6', stroke: '#2E4A1E', halo: '#66BB6A', hold: 0.32 });
    s.tl.to(beam.scale, { y: 0.002, duration: 0.121, ease: 'power2.in' }, 0.841);
    s.drop(sab, 0.92, 0.15);
  },
};

export default SET;
