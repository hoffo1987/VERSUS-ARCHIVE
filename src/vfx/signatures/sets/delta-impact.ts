import * as THREE from 'three/webgpu';
import { miniature, parts, strand } from './miniature';
import { hand } from './hand';
import { drape } from '../../entrances/epic/cloth';
import { instrument } from '../../entrances/instruments';
import {
  type Draw,
  type Sig,
  type SignatureSet,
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
  poly,
  popIn,
  prop,
  shapeGeo,
  shards,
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
 * Signatures — set "delta-impact" (roster delta 2026-12-08; see ../kit.ts for the contract).
 *
 * The IMPACT archetype owns the meteor drop, the disc fissures, the dust ring and the seismic hop of the
 * table; these fire at its `sig` label (0.55: second touchdown, the slab rising to its hover) and add each
 * brawler's own weapon, technique or gag around the slab — never another generic crater or dust ring.
 */

/* ── shared helpers ─────────────────────────────────────────────────────── */

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);
const _fw = new THREE.Vector3();

/** Camera-aligned group at a slab-plane point: its children use slab-plane coords (x right, y up, z to camera). */
function stage(s: Sig, x = 0, y = 0, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  s.p(x, y, z, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** A stage plus an inner group free to rotate / scale in slab-plane axes (swings, recoils, sweeps). */
function pivot(s: Sig, x = 0, y = 0, z = 0): { root: THREE.Group; arm: THREE.Group } {
  const root = stage(s, x, y, z);
  const arm = new THREE.Group();
  root.add(arm);
  return { root, arm };
}

/** World point on the pedestal floor: x along screen-right, z toward the camera (horizontal), lifted by y. */
function ground(s: Sig, x: number, z = 0, y = 0.01, out = new THREE.Vector3()): THREE.Vector3 {
  _fw.copy(s.toCam).setY(0);
  if (_fw.lengthSq() < 1e-6) _fw.set(0, 0, 1);
  _fw.normalize();
  out.copy(s.disc).addScaledVector(s.right, x).addScaledVector(_fw, z);
  out.y = s.disc.y + y;
  return out;
}

/** Upright group standing on the floor at `at` (world up), its local +z turned toward the camera. */
function upright(s: Sig, at: THREE.Vector3): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(at);
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  g.updateMatrixWorld(true);
  return g;
}

/** World direction from slab-plane components. */
function dir(s: Sig, x: number, y: number, z = 0): THREE.Vector3 {
  return V().addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z).normalize();
}

/** Current world position of `obj` (or of a point in its local space). */
function worldOf(obj: THREE.Object3D, local?: THREE.Vector3): THREE.Vector3 {
  obj.updateWorldMatrix(true, false);
  return local ? obj.localToWorld(local.clone()) : obj.getWorldPosition(V());
}

/** Rounded-rect path (call fill / stroke after). */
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

/** Draw in a `span`-wide design space centred on the canvas (y down), scaled to the canvas width. */
function unit(c: CanvasRenderingContext2D, w: number, h: number, fn: () => void, span = 256): void {
  c.save();
  c.translate(w / 2, h / 2);
  c.scale(w / span, w / span);
  fn();
  c.restore();
}


/* ── canvas drawings ────────────────────────────────────────────────────── */

/** A fist seen from the front (knuckles up), in the given skin / glove colours. */
function drawFist(fill: string, shade: string, edge: string, halo?: string): Draw {
  return (c, w, h) =>
    unit(c, w, h, () => {
      const body = (): void => {
        rrect(c, -66, -54, 132, 112, 28);
        c.fill();
      };
      c.fillStyle = fill;
      if (halo) glow(c, halo, 24, body);
      else body();
      c.fillStyle = shade;
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.ellipse(-48 + i * 32, -36, 17, 15, 0, 0, TAU);
        c.fill();
      }
      c.strokeStyle = edge;
      c.lineWidth = 4;
      c.beginPath();
      for (let i = 1; i < 4; i++) {
        c.moveTo(-64 + i * 32, -42);
        c.lineTo(-64 + i * 32, 10);
      }
      c.stroke();
      c.fillStyle = shade;
      rrect(c, -60, 14, 96, 34, 16);
      c.fill();
      c.lineWidth = 5;
      rrect(c, -66, -54, 132, 112, 28);
      c.stroke();
    });
}

/** Index-style magic circle: double ring, hexagram, rune ticks. */
const drawMagicCircle: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#7FC4FF', 14, () => {
      c.strokeStyle = '#CFE8FF';
      c.lineWidth = 4;
      c.beginPath();
      c.arc(0, 0, 118, 0, TAU);
      c.stroke();
      c.lineWidth = 2;
      c.beginPath();
      c.arc(0, 0, 100, 0, TAU);
      c.arc(0, 0, 46, 0, TAU);
      c.stroke();
      poly(c, ngonPts(0, 0, 100, 3), { stroke: '#FFE7A0', lineWidth: 3 });
      poly(c, ngonPts(0, 0, 100, 3, Math.PI / 2), { stroke: '#FFE7A0', lineWidth: 3 });
      c.beginPath();
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        const r1 = i % 2 ? 110 : 116;
        c.moveTo(Math.cos(a) * 102, Math.sin(a) * 102);
        c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      }
      c.stroke();
    });
  });

/** Sandstone lion with a separate mandible. The mane breaks into locks
 * on contact so the disappearing silhouette and the dust share an origin. */
function stoneLion(s: Sig) {
  const { root, arm: face } = pivot(s, s.fit(1.336, 0.969), 0.196, -0.181);
  const h = parts(s, face);
  const sable = '#371F1D', ochre = '#C57C38', gold = '#E5A244', sand = '#EACDA2';
  const rough = new THREE.IcosahedronGeometry(1, 1);
  h.part(rough, ochre, [0, 0.062, 0.027]).scale.set(0.309, 0.314, 0.25);
  for (let k = 0; k < 19; k++) {
    const a = TAU * k / 19;
    const c = Math.cos(a), b = Math.sin(a);
    const tuft = h.part(rough, ['#753E28', '#8A4C27', '#A95E29', '#833D1F'][k % 4]!,
      [0.307 * c, 0.333 * b - 0.025, -0.114 + k % 3 * 0.037]);
    tuft.scale.set(0.131, 0.239 + k % 4 * 0.028, 0.197);
    tuft.rotation.z = a - 1.409;
    s.tl.to(tuft.rotation, { z: a - 1.676, duration: 0.186, ease: 'sine.inOut' }, k % 4 * 0.011);
    const push = 0.237 + 0.008 * (k % 5);
    s.tl.to(tuft.position, { x: 0.874 * c, y: 0.84 * b - 0.278, z: 0.293, duration: 0.331, ease: 'power2.out' }, push);
    s.tl.to(tuft.rotation, { z: a + (k % 2 ? 3 : -4), x: 3.13, duration: 0.364, ease: 'power2.out' }, push);
    s.tl.to(tuft.scale, { x: 0.01, y: 0.035, z: 0.01, ease: 'power1.out', duration: 0.271 }, push);
  }
  const muzzle = new THREE.Group();
  face.add(muzzle);
  const jaw = new THREE.Group();
  muzzle.add(jaw);
  jaw.position.set(0, -0.128, 0.158);
  h.ball('#481322', [0, -0.066, 0.091], [0.151, 0.13, 0.089], jaw);
  h.ball('#B7575A', [0, -0.112, 0.147], [0.082, 0.065, 0.026], jaw);
  h.ball(sand, [0, -0.168, 0.119], [0.135, 0.069, 0.082], jaw);
  for (const d of [-1, 1]) {
    const cheek = new THREE.Group();
    muzzle.add(cheek);
    cheek.scale.x = d;
    h.ball(ochre, [0.254, 0.278, -0.029], [0.104, 0.122, 0.064], cheek);
    h.ball(sable, [0.254, 0.268, 0.006], [0.071, 0.091, 0.047], cheek);
    h.ball(gold, [0.157, -0.006, 0.082], [0.159, 0.195, 0.142], cheek);
    h.ball(sable, [0.128, 0.087, 0.223], [0.081, 0.061, 0.029], cheek).rotation.z = 0.321;
    h.ball('+#F9B644', [0.131, 0.089, 0.247], [0.035, 0.033, 0.011], cheek);
    h.ball('#170D18', [0.127, 0.088, 0.257], [0.013, 0.024, 0.008], cheek);
    h.ball('#AD6336', [0.123, 0.159, 0.194], [0.122, 0.052, 0.075], cheek).rotation.z = 0.473;
    h.rod('#44201C', [0.095, 0.069, 0.234], [0.073, 0.002, 0.273], 0.013, 0.015, cheek);
    h.ball(sand, [0.083, -0.06, 0.254], [0.113, 0.083, 0.092], cheek);
    h.rod('#FFEDC3', [0.12, -0.087, 0.293], [0.109, -0.231, 0.363], 0.037, 0.004, cheek);
    h.rod('#F7E5CB', [0.094 * d, -0.141, 0.169], [0.095 * d, -0.067, 0.196], 0.02, 0.004, jaw);
    for (let k = -1; k <= 1; k++) h.rod('#E9C898', [0.133, -0.06 + k * 0.022, 0.323], [0.337, -0.076 + k * 0.073, 0.258], 0.005, 0.001, cheek);
  }
  h.cut(sable, [0, 0.006, 0.342], [[-0.09, 0.033], [0.09, 0.033], [0.048, -0.017], [0, -0.061], [-0.054, -0.017]], 0.047, muzzle);
  face.rotation.y = -0.972;
  jaw.rotation.x = -0.325;
  s.tl.to(face.rotation, { y: -0.261, z: 0.213, duration: 0.213, ease: 'sine.inOut' }, 0);
  s.tl.to(jaw.rotation, { x: 0.611, duration: 0.139, ease: 'back.out(1.214)' }, 0.022);
  s.tl.to(face.rotation, { y: 0.618, z: -0.526, x: -0.318, duration: 0.18, ease: 'power2.out' }, 0.239);
  s.tl.to(muzzle.scale, { x: 0.01, y: 0.034, z: 0.01, duration: 0.132, ease: 'power2.in' }, 0.249);
  popIn(s, root, 0, 0.211, s.fit(1.085, 0.863), 'power2.out');
  s.drop(root, 0.361, 0.194);
  return root;
}

/** Rinnegan: lilac iris with concentric rings and a dark pupil. */
const drawRinnegan: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#B9A8FF', 26, () => {
      c.fillStyle = '#9C8FD0';
      c.beginPath();
      c.arc(0, 0, 118, 0, TAU);
      c.fill();
    });
    c.strokeStyle = '#2A2140';
    c.lineWidth = 5;
    for (const r of [104, 80, 56, 32]) {
      c.beginPath();
      c.arc(0, 0, r, 0, TAU);
      c.stroke();
    }
    c.fillStyle = '#1A1428';
    c.beginPath();
    c.arc(0, 0, 11, 0, TAU);
    c.fill();
  });

/** Hero Association ID card (Garou's trophies). */
const drawHeroCard: Draw = (c, w, h) => {
  c.fillStyle = '#F4F2EC';
  rrect(c, 4, 4, w - 8, h - 8, w * 0.06);
  c.fill();
  c.fillStyle = '#C21E2E';
  c.fillRect(4, h * 0.08, w - 8, h * 0.26);
  text(c, 'HERO', { x: w / 2, y: h * 0.21, size: h * 0.2, font: 'display', weight: 700, fill: '#FFFFFF' });
  c.fillStyle = '#9AA0A8';
  c.fillRect(w * 0.1, h * 0.44, w * 0.3, h * 0.42);
  text(c, 'S', { x: w * 0.7, y: h * 0.64, size: h * 0.4, font: 'display', weight: 700, fill: '#1A1A1A' });
};

/** Musical note glyph (Gascoigne's music box). */
const drawNote: Draw = (c, w, h) => text(c, '♪', { x: w / 2, y: h / 2, size: h * 0.9, font: 'serif', weight: 700, fill: '#F2E6C8', stroke: '#3A1A10', lineWidth: h * 0.04 });

/** Dante's IOU (Lady is still waiting). */
const drawIOU: Draw = (c, w, h) => {
  c.fillStyle = '#F3ECD8';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#B8A888';
  c.lineWidth = 2;
  for (let i = 1; i < 5; i++) {
    c.beginPath();
    c.moveTo(w * 0.08, (h * i) / 5 + h * 0.06);
    c.lineTo(w * 0.92, (h * i) / 5 + h * 0.06);
    c.stroke();
  }
  text(c, 'I.O.U.', { x: w / 2, y: h * 0.24, size: h * 0.22, font: 'serif', weight: 700, fill: '#2A1A10' });
  text(c, '$ ∞ — Dante', { x: w / 2, y: h * 0.58, size: h * 0.15, font: 'serif', italic: true, weight: 700, fill: '#C62828' });
  c.strokeStyle = '#C62828';
  c.lineWidth = 6;
  c.strokeRect(3, 3, w - 6, h - 6);
};

/** Toguro's percentage counter. */
function drawPercent(pct: number): Draw {
  return (c, w, h) =>
    text(c, `${pct}%`, { x: w / 2, y: h / 2, size: h * 0.82, font: 'display', weight: 700, fill: pct >= 100 ? '#C9E07A' : '#E8E8D8', stroke: '#1A1A1A', lineWidth: h * 0.08, skew: -0.1 });
}


/** Fake end credits (K. Rool's favourite trick). */
const drawCredits: Draw = (c, w, h) => {
  c.fillStyle = 'rgba(8,10,8,0.92)';
  c.fillRect(0, 0, w, h);
  c.strokeStyle = '#B71C1C';
  c.lineWidth = 4;
  c.strokeRect(4, 4, w - 8, h - 8);
  text(c, '~ THE END ~', { x: w / 2, y: h * 0.32, size: h * 0.24, font: 'serif', weight: 700, fill: '#F2E6A0' });
  text(c, 'KREMLING KREW  ·  KING K. ROOL', { x: w / 2, y: h * 0.62, size: h * 0.1, font: 'mono', weight: 700, fill: '#9CCB6A' });
  text(c, 'THANK YOU FOR PLAYING', { x: w / 2, y: h * 0.8, size: h * 0.08, font: 'mono', weight: 400, fill: '#C8C8C0' });
};


/** Norse ward ring (Freya's spell around Baldur). */
const drawWard: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#9FE07A', 16, () => {
      c.strokeStyle = '#D8F5B8';
      c.lineWidth = 4;
      c.beginPath();
      c.arc(0, 0, 118, 0, TAU);
      c.arc(0, 0, 92, 0, TAU);
      c.stroke();
      const runes = 'ᚠᚢᚦᚨᚱᚲᚷᚹᚺᚾᛁᛃ';
      for (let i = 0; i < runes.length; i++) {
        const a = (i / runes.length) * TAU;
        c.save();
        c.rotate(a);
        text(c, runes[i]!, { x: 0, y: -105, size: 20, font: 'serif', weight: 700, fill: '#E8FFD0' });
        c.restore();
      }
    });
  });

/** King's jaguar mask (front). */
const drawJaguar: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    for (const sx of [-1, 1]) poly(c, [[sx * 50, -70], [sx * 92, -112], [sx * 96, -50]], { fill: '#E8A317' });
    c.fillStyle = '#E8A317';
    c.beginPath();
    c.ellipse(0, 0, 100, 92, 0, 0, TAU);
    c.fill();
    c.fillStyle = '#F6E2B0';
    c.beginPath();
    c.ellipse(0, 40, 54, 40, 0, 0, TAU);
    c.fill();
    c.fillStyle = '#1A1208';
    for (const [x, y, r] of [[-62, -30, 9], [62, -30, 9], [-40, -64, 8], [40, -64, 8], [0, -72, 9], [-76, 10, 8], [76, 10, 8], [-20, -48, 6], [20, -48, 6]] as const) {
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
    poly(c, [[-16, 18], [16, 18], [0, 34]], { fill: '#3A1A10' });
    for (const sx of [-1, 1]) {
      c.fillStyle = '#FFFFFF';
      c.beginPath();
      c.ellipse(sx * 34, -12, 16, 10, sx * 0.25, 0, TAU);
      c.fill();
      c.fillStyle = '#1E3A8A';
      c.beginPath();
      c.arc(sx * 34, -12, 5, 0, TAU);
      c.fill();
    }
    c.fillStyle = '#7A1E1E';
    c.beginPath();
    c.ellipse(0, 58, 26, 14, 0, 0, TAU);
    c.fill();
  });

/** Red Hood's helmet (front): red dome, white eye slits. */
const drawHelmet: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, 'rgba(255,60,40,0.6)', 18, () => {
      c.fillStyle = '#B3261E';
      c.beginPath();
      c.ellipse(0, 0, 86, 108, 0, 0, TAU);
      c.fill();
    });
    c.fillStyle = 'rgba(255,255,255,0.18)';
    c.beginPath();
    c.ellipse(-30, -50, 22, 40, -0.3, 0, TAU);
    c.fill();
    c.fillStyle = '#FFFFFF';
    for (const sx of [-1, 1]) poly(c, [[sx * 12, -8], [sx * 62, -26], [sx * 58, -6], [sx * 14, 4]], { fill: '#FFFFFF' });
  });

/** Knuckles' spiked glove (a white fist with two spikes). */
const drawSpikedGlove: Draw = (c, w, h) => {
  drawFist('#F7F7F4', '#DCDCD6', '#2A2A2A', '#FFFFFF')(c, w, h);
  unit(c, w, h, () => {
    for (const x of [-26, 26]) poly(c, [[x - 14, -54], [x + 14, -54], [x, -104]], { fill: '#F7F7F4', stroke: '#2A2A2A', lineWidth: 4 });
  });
};

/** Omnitrix dial: hourglass on a ringed disc, in `col`. */
function drawOmnitrix(col: string): Draw {
  return (c, w, h) =>
    unit(c, w, h, () => {
      glow(c, col, 26, () => {
        c.fillStyle = '#1C1C1C';
        c.beginPath();
        c.arc(0, 0, 112, 0, TAU);
        c.fill();
      });
      c.strokeStyle = '#D8D8D8';
      c.lineWidth = 10;
      c.beginPath();
      c.arc(0, 0, 104, 0, TAU);
      c.stroke();
      c.fillStyle = col;
      poly(c, [[-62, -78], [62, -78], [14, 0], [62, 78], [-62, 78], [-14, 0]], { fill: col });
    });
}

/** Night skyline: Kingpin's New York, windows lit in purple. */
function drawSkyline(rng: () => number): Draw {
  return (c, w, h) => {
    let x = 0;
    while (x < w) {
      const bw = w * (0.05 + rng() * 0.07);
      const bh = h * (0.35 + rng() * 0.6);
      c.fillStyle = '#16121E';
      c.fillRect(x, h - bh, bw - 2, bh);
      c.fillStyle = 'rgba(180,140,255,0.85)';
      for (let yy = h - bh + 8; yy < h - 6; yy += 12) {
        for (let xx = x + 5; xx < x + bw - 8; xx += 9) if (rng() < 0.4) c.fillRect(xx, yy, 4, 6);
      }
      x += bw;
    }
  };
}

/** Rock fist (the Thing): orange plated knuckles with dark seams. */
const drawRockFist: Draw = (c, w, h) => {
  drawFist('#E0762B', '#C45E1C', '#4A2410', '#FFB070')(c, w, h);
  unit(c, w, h, () => {
    c.strokeStyle = '#5A2A10';
    c.lineWidth = 3;
    c.beginPath();
    for (const [x0, y0, x1, y1] of [[-50, -10, -20, 30], [10, -20, 40, 10], [-30, 30, 10, 50], [30, 30, 58, 44]] as const) {
      c.moveTo(x0, y0);
      c.lineTo(x1, y1);
    }
    c.stroke();
  });
};

/** Fantastic Four "4" in its circle. */
const drawFour: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    c.fillStyle = '#1F4FA0';
    c.beginPath();
    c.arc(0, 0, 112, 0, TAU);
    c.fill();
    c.strokeStyle = '#FFFFFF';
    c.lineWidth = 12;
    c.beginPath();
    c.arc(0, 0, 92, 0, TAU);
    c.stroke();
    text(c, '4', { x: 0, y: 6, size: 160, font: 'display', weight: 700, fill: '#FFFFFF' });
  });

/** Brass knuckles. */
const drawBrass: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#FFE08A', 14, () => {
      c.strokeStyle = '#D9A93A';
      c.lineWidth = 16;
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.arc(-72 + i * 48, -20, 22, 0, TAU);
        c.stroke();
      }
      c.fillStyle = '#C8962C';
      rrect(c, -100, 10, 200, 40, 18);
      c.fill();
    });
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(-84, 16, 120, 6);
  });


/** Superman's torn cape with the S-shield. */
const drawCape: Draw = (c, w, h) => {
  c.fillStyle = '#B71C1C';
  c.beginPath();
  c.moveTo(w * 0.2, 0);
  c.lineTo(w * 0.8, 0);
  c.lineTo(w * 0.95, h * 0.82);
  for (let i = 0; i <= 8; i++) c.lineTo(w * (0.95 - i * 0.11), h * (i % 2 ? 0.88 : 1.0) - (i === 8 ? h * 0.1 : 0));
  c.closePath();
  c.fill();
  unit(c, w, w, () => {
    c.translate(0, -10);
    poly(c, [[-48, -38], [48, -38], [64, -14], [0, 56], [-64, -14]], { fill: '#FBC02D', stroke: '#7A0E0E', lineWidth: 5 });
    text(c, 'S', { x: 0, y: -2, size: 64, font: 'serif', weight: 900, fill: '#B71C1C' });
  });
};

/** Cyclops' ruby-quartz visor. */
const drawVisor: Draw = (c, w, h) => {
  c.fillStyle = '#E0B020';
  rrect(c, w * 0.02, h * 0.18, w * 0.96, h * 0.64, h * 0.3);
  c.fill();
  glow(c, '#FF2A2A', 18, () => {
    c.fillStyle = '#E53935';
    rrect(c, w * 0.1, h * 0.34, w * 0.8, h * 0.32, h * 0.16);
    c.fill();
  });
  c.fillStyle = 'rgba(255,255,255,0.55)';
  c.fillRect(w * 0.16, h * 0.38, w * 0.3, h * 0.06);
};

/* ── signatures ─────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Kamijou Touma — a spell circle hurtles at him and his right hand meets it: Imagine Breaker shatters magic like glass. Fukou da...
  'kamijou-touma': (s) => {
    const mc = sprite(s, { draw: drawMagicCircle, w: 1.0, px: 512, at: s.p(s.fit(-1.42, -1.006), 0.45, 0.045), blend: 'add', opacity: 0 });
    s.tl.to(mc.mat, { opacity: 0.95, duration: 0.1 }, 0);
    const hit = s.p(-0.81, 0.32, 0.145);
    s.tl.to(mc.obj.position, { x: hit.x, y: hit.y, z: hit.z, duration: 0.3, ease: 'power2.in' }, 0);
    s.tl.to(mc.mesh.rotation, { z: 2.6, duration: 0.32, ease: 'none' }, 0);
    const palm = stage(s, -0.307, -0.78, 0.172);
    const wrist = hand(s, palm, '#E7B088', '#F6D6B2');
    const sleeve = parts(s, wrist.root);
    sleeve.rod('#F0F6FF', [0, -0.336, -0.012], [0, -0.201, -0.012], 0.136, 0.109);
    sleeve.ring('#C2CCDE', [0, -0.212, -0.012], 0.112, 0.009).rotation.x = 1.571;
    sleeve.ball('*#8390A0', [-0.047, -0.249, 0.101], [0.018, 0.019, 0.009]);
    const spread = { curl: 0.862, fold: 0.785, splay: 0.037 };
    const flex = () => wrist.pose(spread.curl, spread.splay, spread.fold);
    flex();
    popIn(s, palm, 0.097, 0.169, s.fit(1.482, 1.184), 'power2.out');
    wrist.root.rotation.set(0.22, -1.042, 0.913);
    const press = hit.clone().addScaledVector(s.toCam, 0.137);
    const recoil = s.p(-0.921, -0.152, 0.178);
    s.tl.to(palm.position, { x: press.x, y: press.y, z: press.z, duration: 0.173, ease: 'power2.in' }, 0.127);
    s.tl.to(wrist.root.rotation, { z: 0.176, x: -0.099, y: 0.147, duration: 0.173, ease: 'power2.inOut' }, 0.137);
    s.tl.to(spread, { curl: 0.027, fold: 0.014, splay: 0.288, duration: 0.085, onUpdate: flex }, 0.201);
    s.tl.to(spread, { curl: 0.942, splay: 0.014, fold: 0.877, duration: 0.212, ease: 'power2.in', onUpdate: flex }, 0.427);
    s.tl.to(palm.position, { x: recoil.x, y: recoil.y, z: recoil.z, duration: 0.23, ease: 'power2.inOut' }, 0.461);
    s.tl.to(wrist.root.rotation, { z: 0.496, y: 0.842, duration: 0.245, ease: 'power2.out' }, 0.487);
    // The broken runes retain the same angular speed as the sigil until
    // the palm stops it. Each sector then spins around its own centre.
    const fragments = stage(s, -0.81, 0.32, 0.153);
    const glass = parts(s, fragments);
    for (let j = 0; j < 11; j++) {
      const a = TAU * j / 11 + 2.437;
      const spin = new THREE.Group();
      fragments.add(spin);
      spin.position.set(0.428 * Math.cos(a), 0.428 * Math.sin(a), 0);
      spin.rotation.z = a - Math.PI / 2;
      glass.cut('*#6DA2C3', [0, -0.023, 0], [[-0.108, 0.051], [0.023, 0.077], [0.1, 0.054], [0.079, -0.043], [-0.049, -0.122], [-0.061, -0.017]], 0.028, spin);
      glass.rod('+#B6FDFF', [-0.096, 0.037, 0.019], [0.087, 0.048, 0.019], 0.009, 0.011, spin);
      glass.box('+#9AD1FF', [0.033, 0, 0.015], [0.013, 0.071, 0.008], spin).rotation.z = -0.729;
      popIn(s, spin, 0.286, 0.029, 1, 'none');
      const drift = 0.893 + (j % 4) * 0.127;
      s.tl.to(spin.position, { x: drift * Math.cos(a), z: j * 0.043, duration: 0.415, ease: 'power1.out' }, 0.304);
      s.tl.to(spin.position, { y: drift * Math.sin(a) + 0.176, duration: 0.177, ease: 'power1.out' }, 0.304);
      s.tl.to(spin.position, { y: -1.257, duration: 0.329, ease: 'power2.in' }, 0.481);
      s.tl.to(spin.rotation, { x: -2.238 + j, z: j % 2 ? a + 3 : a - 5, y: a, duration: 0.513, ease: 'none' }, 0.304);
    }
    s.drop(fragments, 0.523, 0.21);
    s.at(0.3, () => {
      streaks(s, s.p(-0.65, 0.19, 0.16), dir(s, -1, 0.05), { count: 10, color: ['#FFFFFF', s.c.light], spread: [0.15, 0.08, 0.04] });
      s.fx.sphere(hit, { color: '#EAF6FF', radius: 0.22, duration: 0.18, mode: 'energy', intensity: 3 });
      shards(s, hit, { count: 34, color: ['#9FD4FF', '#FFE7A0', '#FFFFFF'], speed: [1.5, 4.2], size: [0.04, 0.09] });
      glint(s, hit, { size: 0.55 });
      s.fx.hitStop(0.04);
      s.fx.shake(0.14);
      s.fx.light(hit, { color: '#BFE2FF', intensity: 6.43, duration: 0.311 });
      s.fx.sfx('mythic_glass', { volume: 0.45, rate: 1.2 });
    });
    s.tl.set(mc.mat, { opacity: 0 }, 0.3);
    s.drop(mc.obj, 0.32, 0.02);
    s.drop(palm, 0.706, 0.149);
    word(s, '不幸だ…', { t: 0.55, font: 'cjk', weight: 900, fill: '#F4F1EA', stroke: '#22252E', w: 1.1, where: 'below', hold: 0.4 });
    s.at(0.55, () => s.fx.sfx('ui_denied', { volume: 0.3, rate: 0.85 }));
  },

  // Reiner Braun — the Armored Titan's hardened plates slam onto the slab's flanks, crystallise with a glint, then vent titan steam.
  'reiner-braun': (s) => {
    const armor = solidMat(s, '#D8C08A', { metal: 0.6, rough: 0.32, emissive: '#5B3A2E', emissiveIntensity: 0.25 });
    const plateGeo = shapeGeo([[-0.13, 0.24], [0.13, 0.2], [0.16, -0.18], [0, -0.28], [-0.16, -0.18]], 0.05, 0.012);
    const spots: readonly (readonly [number, number, number])[] = [[-0.66, 0.42, -0.25], [0.66, 0.42, 0.25], [-0.68, -0.22, 0.12], [0.68, -0.22, -0.12]];
    const st = stage(s, 0, 0, 0.14);
    spots.forEach(([x, y, rz], i) => {
      const p = prop(s, plateGeo, armor, [x + Math.sign(x) * 1.1, y, 0], st);
      p.rotation.z = rz * 2.5;
      const crease = parts(s, p);
      crease.cut('#8C5834', [0, 0, 0.056], [[-0.139, 0.065], [0.03, -0.02], [0.14, 0.054], [0.03, 0.008]], 0.005);
      crease.cut('#8D5535', [0, 0, 0.06], [[-0.127, -0.05], [0, -0.13], [0.137, -0.06], [0, -0.09]], 0.005);
      crease.rod('*#ECE1B1', [-0.121, 0.231, 0.06], [0.121, 0.195, 0.06], 0.016, 0.019);
      p.rotation.y = Math.sign(x) * 1.15;
      const t = i * 0.06;
      s.tl.to(p.rotation, { z: rz, y: -Math.sign(x) * 0.28, duration: 0.16, ease: 'back.out(1.63)' }, t);
      s.tl.to(p.position, { x, duration: 0.12, ease: 'power3.in' }, t);
      s.at(t + 0.12, () => {
        const at = s.p(x, y, 0.16);
        sparks(s, at, { count: 8, color: ['#FFF1C8', '#D2B270'], speed: [1.5, 3.5] });
        if (i === 1) s.fx.shake(0.12);
      });
    });
    s.at(0.14, () => s.fx.sfx('clash_hit', { volume: 0.35, rate: 0.8 }));
    s.at(0.42, () => {
      for (const [x, y] of spots) glint(s, s.p(x + 0.05, y + 0.12, 0.2), { color: '#FFF6D8', size: 0.24 });
      s.fx.light(s.p(1.25, 0.24, -0.14), { color: '#FFE2A0', intensity: 10, duration: 0.35 });
      s.fx.sfx('rarity_rare', { volume: 0.25, rate: 0.9 });
    });
    s.at(0.52, () => {
      for (const [x, y] of spots) smoke(s, s.p(x, y - 0.1, 0.12), { count: 4, color: ['#F4EFE6', '#E0D8CC'], size: [0.15, 0.28], rise: [0.6, 1.4], opacity: [0.2, 0.32], life: [0.6, 1.0] });
    });
    s.drop(st, 0.95, 0.2);
  },

  // Jack Hanma — a jab of the syringe, then the jaw that tasted Pickle: two rows of teeth CHOMP on the slab's corner.
  'jack-hanma': (s) => {
    const { root, arm } = pivot(s, 0.86, 0.3, 0.22);
    arm.rotation.z = -0.981;
    const glass = solidMat(s, '#DDEFF4', { metal: 0.1, rough: 0.1, opacity: 0.55 });
    const steel = solidMat(s, '#C9CED4', { metal: 0.9, rough: 0.25 });
    prop(s, new THREE.CylinderGeometry(0.045, 0.045, 0.3, 14), glass, [0, 0, 0], arm);
    const juice = prop(s, new THREE.CylinderGeometry(0.036, 0.036, 0.26, 12), glowMat(s, '#7CFF6B', { intensity: 2.2 }).material, [0, -0.01, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.004, 0.004, 0.16, 6), steel, [0, -0.23, 0], arm);
    const plunger = prop(s, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 14), steel, [0, 0.314, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.014, 0.014, 0.18, 8), steel, [0, -0.09, 0], plunger);
    const dose = parts(s, arm);
    dose.rod('#233849', [0, -0.174, 0], [0, -0.194, 0], 0.038, 0.016, plunger);
    dose.rod('*#B5B9C1', [0, -0.198, 0], [0, -0.131, 0], 0.012, 0.043);
    dose.box('#D5EDF2', [0, 0.14, 0], [0.172, 0.014, 0.071]);
    for (let i = 0; i < 10; i++) {
      dose.box('#264056', [0.014, -0.112 + i * 0.025, 0.045], [i % 3 ? 0.026 : 0.054, 0.005, 0.005]);
    }
    const lunge = s.p(0.769, 0.271, 0.141);
    const remove = s.p(1.153, 0.748, 0.131);
    s.tl.to(root.position, { x: lunge.x, y: lunge.y, z: lunge.z, duration: 0.115, ease: 'power2.in' }, 0.014);
    s.tl.to(root.position, { x: remove.x, y: remove.y, z: remove.z, duration: 0.156, ease: 'power1.in' }, 0.284);
    popIn(s, root, 0, 0.12, s.fit(1.698, 1.352));
    s.tl.to(plunger.position, { y: 0.049, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.tl.to(juice.scale, { y: 0.05, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.tl.to(juice.position, { y: -0.13, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.at(0.1, () => s.fx.sfx('ui_click', { volume: 0.35, rate: 0.7 }));
    s.drop(root, 0.34, 0.1);

    // A curved bite with a hinged ramus, steel canines and flatter
    // incisors in front. The contact follows the corner of the glass.
    const tooth = new THREE.CylinderGeometry(0.047, 0.034, 0.154, 7);
    const enamel = solidMat(s, '#E6E7F5', { metal: 0.792, rough: 0.232, emissive: '#C4B8A7', emissiveIntensity: 0.55 });
    const corner = new THREE.Vector3();
    const jaws = [1, -1].map((sy) => {
      const j = stage(s, 0.711, 0.65 + sy * 0.49, 0.14);
      const jaw = parts(s, j);
      jaw.cut('#832C2E', [0, sy * 0.088, -0.066], [[-0.394, 0.039 * sy], [-0.286, 0.081 * sy], [0.32, 0.071 * sy], [0.391, 0], [0, -0.047 * sy]], 0.092);
      for (let i = 0; i < 7; i++) {
        const big = i === 1 || i === 5;
        const x = (i - 3) * 0.107;
        const z = 0.099 - 1.224 * x * x;
        jaw.ball('#762C32', [x, sy * 0.079, z], [0.078, 0.066, 0.069]);
        jaw.rod('*#9C866C', [x, sy * 0.041, z], [x, sy * 0.078, z], 0.049);
        if (big) {
          jaw.rod('*#E1E9FD', [x, sy * 0.055, z], [x * 0.91, -sy * 0.141, z + 0.061], 0.054, 0.006);
          continue;
        }
        const t = prop(s, tooth, enamel, [x, -sy * 0.017, z], j);
        t.rotation.z = sy === -1 ? Math.PI : 0;
        t.scale.set(1.056, 1, 0.838);
        t.rotation.y = x * 1.438;
      }
      jaw.rod('*#866854', [0.278, sy * 0.104, -0.047], [0.472, -sy * 0.012, -0.189], 0.078, 0.064);
      jaw.ring('*#C6B3A1', [0.471, 0, -0.143], 0.052, 0.014);
      popIn(s, j, 0.3, 0.08, 1.03, 'power2.out');
      const socket = new THREE.Quaternion().copy(j.quaternion);
      j.rotateZ(-sy * 0.496);
      const hinge = { a: -sy * 0.496 };
      const swing = () => { j.quaternion.copy(socket); j.rotateZ(hinge.a); };
      s.tl.to(hinge, { a: -sy * 0.073, duration: 0.09, ease: 'power4.in', onUpdate: swing }, 0.36);
      s.tl.to(hinge, { a: -sy * 0.363, duration: 0.171, ease: 'sine.out', onUpdate: swing }, 0.55);
      const shut = s.p(0.711, 0.65 + sy * 0.106, 0.14);
      s.tl.to(j.position, { x: shut.x, y: shut.y, z: shut.z, duration: 0.09, ease: 'power4.in' }, 0.36);
      const open = s.p(0.711, 0.65 + sy * 0.28, 0.14);
      s.tl.to(j.position, { x: open.x, y: open.y, z: open.z, duration: 0.2, ease: 'power2.out' }, 0.55);
      return j;
    });
    s.at(0.45, () => {
      s.onSlab(0.465, 0.682, 0.065, corner);
      shards(s, corner, { count: 22, color: ['#3A3A40', '#D4A93A', '#FFFFFF'], speed: [1.5, 3.8], size: [0.03, 0.07] });
      sparks(s, corner, { count: 12, color: ['#FFF4E0', '#D4A93A'] });
      s.fx.shake(0.2);
      s.fx.hitStop(0.05);
      s.fx.light(s.p(1, 0.47, -0.12), { color: '#FFE0A0', intensity: 2.6, duration: 0.3 });
      s.fx.sfx('clash_crack', { volume: 0.5, rate: 0.85 });
      // The glass answers the teeth on the audio clock, even during hit-stop.
      s.fx.sfx('clash_crack', { volume: 0.28, rate: 0.59, delay: 1 / 15 });
    });
    for (const j of jaws) s.drop(j, 0.8, 0.2);
  },

  // Roberta — the Lovelace maid's umbrella swings up and booms three shotgun blasts; red shells spin out, her round glasses glint.
  roberta: (s) => {
    const { root, arm } = pivot(s, -0.81, -0.24, 0.075);
    const narrow = s.fx.camera.aspect < 1;
    const aim = narrow ? 0.38 : 0.83;
    arm.rotation.z = aim + 0.63;
    s.tl.to(arm.rotation, { z: aim, duration: 0.135, ease: 'power2.out' }, 0);
    const rib = parts(s, arm);
    for (const a of [-1, 1]) rib.rod('*#B5AFC5', [0.064 * a, 0.023, 0.018], [0.003 * a, 0.561, 0.018], 0.008, 0.003);
    rib.rod('#A33B48', [0, 0.152, 0], [0, 0.204, 0], 0.067, 0.062);
    rib.rod('*#8C9098', [0, 0.698, 0], [0, 0.746, 0], 0.027);
    const cloth = solidMat(s, '#2A2A33', { metal: 0.3, rough: 0.4, emissive: '#4A4A5C', emissiveIntensity: 0.5 });
    const wood = solidMat(s, '#5A3A22', { metal: 0.1, rough: 0.5 });
    prop(s, new THREE.ConeGeometry(0.07, 0.55, 8), cloth, [0, 0.3, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.012, 0.012, 0.18, 8), solidMat(s, '#9EA3AA', { metal: 0.9, rough: 0.2 }), [0, 0.66, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.014, 0.014, 0.2, 8), wood, [0, -0.06, 0], arm);
    const crook = prop(s, new THREE.TorusGeometry(0.05, 0.014, 6, 12, Math.PI), wood, [0.05, -0.16, 0], arm);
    crook.rotation.z = Math.PI;
    const tip = new THREE.Object3D();
    tip.position.set(0, 0.76, 0);
    arm.add(tip);
    popIn(s, root, 0, 0.14, 1.73);
    [0.14, 0.3, 0.46].forEach((t, i) => {
      s.at(t, () => {
        const p = worldOf(tip);
        const d = worldOf(tip).sub(worldOf(root)).normalize();
        s.fx.sphere(p, { color: '#FFC870', radius: 0.18, duration: 0.12, mode: 'energy', intensity: 3.5 });
        sparks(s, p, { count: 16, color: ['#FFE6B0', '#FFB347'], dir: d, cone: 0.35, speed: [4, 8] });
        smoke(s, p, { count: 3, color: ['#6E6A66', '#4A4743'], size: [0.12, 0.2], opacity: [0.2, 0.32], life: [0.4, 0.7] });
        flakes(s, worldOf(root), { count: 2, shape: 'square', color: ['#B3261E', '#D4A93A'], size: [0.03, 0.045], speed: [1.5, 2.5], dir: s.up, cone: 0.4, gravity: 6, spread: 0.02, life: [0.5, 0.8] });
        s.fx.light(p, { color: '#FFB347', intensity: 10, duration: 0.18 });
        s.fx.shake(0.08 + i * 0.03);
      });
      s.tl.to(arm.rotation, { z: aim - 0.45 + 0.11 * i, duration: 0.047, yoyo: true, repeat: 1 }, t);
      s.tl.to(arm.position, { x: 0.05, y: -0.04, duration: 0.04, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
    });
    s.at(0.14, () => s.fx.sfx('mythic_explosion', { volume: 0.32, rate: 1.7 }));
    s.at(0.46, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.5 }));
    s.at(0.68, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * 0.12, 0.5, 0.25), { color: '#FFFFFF', size: 0.22 });
    });
    s.tl.to(arm.rotation, { z: -0.17, duration: 0.23, ease: 'sine.inOut' }, 0.577);
    s.drop(root, 0.9, 0.2);
  },

  // Tsukasa Shishio — a lion lunges from the dark; the strongest primate meets it bare-handed and it bursts into dust. 霊長類最強.
  'tsukasa-shishio': (s) => {
    const lion = stoneLion(s);
    const lunge = s.p(0.867, 0.258, 0.026);
    s.tl.to(lion.position, { x: lunge.x, y: lunge.y, z: lunge.z, duration: 0.24, ease: 'power2.in' }, 0);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.6 }));
    const wrist = stage(s, 0.156, -0.536, 0.157);
    const fist = hand(s, wrist, '#CD9365', '#F3C296');
    fist.pose(1, 0.011, 0.878);
    fist.root.rotation.set(0.482, -0.786, -0.227, 'ZXY');
    const bracer = parts(s, fist.root);
    for (let j = 0; j < 3; j++) bracer.ring(j === 1 ? '#543C32' : '#B98B59', [0, -0.161 - j * 0.026, -0.011], 0.096, 0.015).rotation.x = 1.62;
    popIn(s, wrist, 0.132, 0.104, s.fit(1.382, 1.174));
    const f1 = s.p(0.72, 0.133, 0.471);
    const f2 = s.p(1.076, 0.272, 0.278);
    s.tl.to(wrist.position, { x: f1.x, y: f1.y, z: f1.z, duration: 0.106, ease: 'power3.in' }, 0.134);
    s.tl.to(wrist.position, { x: f2.x, y: f2.y, z: f2.z, duration: 0.225, ease: 'power3.out' }, 0.24);
    s.tl.to(fist.root.rotation, { z: -1.113, x: 0.872, y: 0.349, duration: 0.158, ease: 'power1.inOut' }, 0.154);
    s.tl.to(fist.root.rotation, { z: -0.329, y: 1.431, duration: 0.291, ease: 'sine.out' }, 0.416);
    s.at(0.24, () => {
      s.fx.sphere(lunge, { color: '#FFE6B0', radius: 0.25, duration: 0.18, mode: 'energy', intensity: 2.6 });
      flakes(s, lunge, { count: 40, shape: 'square', color: ['#C98A3E', '#8A5424', '#E8C48A', '#9E978C'], speed: [1, 3.2], cone: Math.PI, gravity: 2.4, spread: 0.3, size: [0.03, 0.06], life: [0.5, 1.0] });
      streaks(s, lunge, dir(s, 1, 0.1), { count: 12, color: ['#FFF4E0', '#C9A267'], spread: [0.1, 0.3, 0.1] });
      s.fx.shake(0.2);
      s.fx.hitStop(0.05);
      s.fx.light(lunge, { color: '#FFD9A0', intensity: 6.34, duration: 0.302 });
      s.fx.sfx('mythic_punch', { volume: 0.42, rate: 1.05 });
    });
    s.drop(wrist, 0.565, 0.167);
    word(s, '霊長類最強', { t: 0.42, font: 'cjk', weight: 900, fill: '#F2E4C8', stroke: '#3B2A20', w: 1.3, where: 'above', hold: 0.42 });
  },

  // Piccolo — the weighted cape and turban hit the floor like boulders (the pedestal shudders), then Makankosappo: a drilling beam wrapped in a spiral.
  piccolo: (s) => {
    const F = ground(s, -0.82, 0.32, 0);
    const g = upright(s, F);
    const white = solidMat(s, '#F2F0EA', { metal: 0, rough: 0.7 });
    const cape = new THREE.Group();
    g.add(cape);
    const cloth = drape(s.ctx, s.tl, 0, 39, 0.59, 0.69, (c, w, h) => {
      const shade = c.createLinearGradient(0, 0, w, 0);
      for (let i = 0; i <= 8; i++) shade.addColorStop(i / 8, i % 2 ? '#9993AB' : '#F3EFEB');
      c.fillStyle = shade;
      c.fillRect(0, 0, w, h);
      c.fillStyle = '#795497';
      c.fillRect(0, h * 0.94, w, h * 0.022);
    }, -0.69, 0.67);
    cloth.position.y = 0.65;
    cloth.material.transparent = true;
    cape.add(cloth);
    const folds = parts(s, cape);
    for (const side of [-1, 1]) folds.cut('#E8E3DD', [side * 0.12, 0.62, 0], [[0, 0], [side * 0.2, 0.12], [side * 0.168, -0.058]], 0.082);
    folds.ball('#736785', [0, 0.67, 0], [0.127, 0.083, 0.11]);
    folds.ring('#F7EEDC', [0, 0.68, 0.024], 0.114, 0.036).rotation.x = 1.33;
    const turban = prop(s, new THREE.CylinderGeometry(0.1, 0.11, 0.1, 16), white, [0.32, 0.05, 0.05], g);
    const wraps = parts(s, turban);
    wraps.ball('#EAE7E1', [0, 0.048, 0], [0.096, 0.063, 0.098]);
    for (const a of [-1, 1]) wraps.ring('#AD9FB7', [0, 0.03 * a, 0], 0.102, 0.017).rotation.x = Math.PI / 2 + 0.15 * a;
    prop(s, new THREE.CylinderGeometry(0.035, 0.035, 0.04, 10), solidMat(s, '#5E2C8C', { metal: 0.2, rough: 0.4 }), [0, 0.02, 0.105], turban).rotation.x = Math.PI / 2;
    cape.position.y = 0.9;
    turban.position.y = 1.1;
    popIn(s, g, 0, 0.08, 1.3, 'power1.out');
    s.tl.to(cape.position, { y: 0.077, duration: 0.18, ease: 'power3.in' }, 0);
    s.tl.to(cape.rotation, { x: -Math.PI / 2, duration: 0.18, ease: 'power3.in' }, 0);
    s.tl.to(cape.scale, { z: 0.37, duration: 0.11, ease: 'power2.out' }, 0.18);
    s.tl.to(turban.position, { y: 0.066, duration: 0.2, ease: 'power3.in' }, 0.04);
    s.tl.to(turban.rotation, { z: -0.21, y: 1.2, duration: 0.21 }, 0);
    s.tl.to(turban.position, { y: 0.14, x: 0.266, duration: 0.061, repeat: 1, yoyo: true, ease: 'power1.out' }, 0.24);
    s.at(0.19, () => {
      smoke(s, F, { count: 10, color: ['#B8B0A2', '#8C877F'], spread: 0.3, size: [0.18, 0.32], rise: [0.2, 0.6], opacity: [0.25, 0.4] });
      s.fx.crack(V(F.x, s.disc.y + 0.004, F.z), { color: '#C9F0A0', radius: 0.42, duration: 0.6, intensity: 1.2 });
      s.fx.shake(0.22);
      s.fx.shock(F, { strength: 0.02, radius: 0.4, duration: 0.35 });
      s.fx.sfx('card_place', { volume: 0.55, rate: 0.55 });
    });
    s.drop(g, 1.05, 0.2);

    const A = s.p(0.77, 0.55, 0.04);
    const B = s.p(3.0, 1.6, -0.6);
    const ax = B.clone().sub(A);
    const len = ax.length();
    ax.normalize();
    const u = V().crossVectors(ax, s.toCam).normalize();
    const w2 = V().crossVectors(ax, u).normalize();
    s.at(0.4, () => {
      glint(s, A, { color: '#FFF6C0', size: 0.3 });
      s.fx.sphere(A, { color: '#FFE97A', radius: 0.08, duration: 0.25, mode: 'energy', intensity: 4, grow: 0.06 });
    });
    s.at(0.5, () => {
      s.fx.beam(A, B, { color: '#FFE981', width: 0.059, duration: 0.42, attack: 0.03, intensity: 3.2 });
      s.fx.light(A, { color: '#FFE97A', intensity: 8, duration: 0.4 });
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.35 });
    });
    const coil = prop(s, new THREE.SphereGeometry(0.02, 6, 4), glowMat(s, '#E9C8FF', { intensity: 3 }).material, A);
    coil.visible = false;
    const st = { u: 0 };
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.5, () => {
      coil.visible = true;
      stop = s.fx.trail(coil, { color: '#C86DFF', width: 0.057, length: 27, intensity: 2.1 });
    });
    s.tl.to(
      st,
      {
        u: 1,
        duration: 0.32,
        ease: 'power1.in',
        onUpdate: () => {
          const a = st.u * TAU * 4.5;
          coil.position.copy(A).addScaledVector(ax, st.u * len * 0.89).addScaledVector(u, Math.cos(a) * 0.133).addScaledVector(w2, Math.sin(a) * 0.133);
        },
      },
      0.5,
    );
    s.at(0.84, () => stop?.(0.2));
    s.drop(coil, 0.86, 0.05);
  },

  // Raoh — Kokuoh's hooves crack the floor twice, the King's fist rises behind him into a shaft of heaven's light: 我が生涯に一片の悔い無し.
  raoh: (s) => {
    [0, 0.15].forEach((t, i) => {
      const at = ground(s, i ? 0.55 : -0.55, 0.36, 0.004);
      s.at(t, () => {
        s.fx.crack(at, { color: '#E8B85A', radius: 0.3, duration: 0.6, intensity: 1.4, scale: 3 });
        smoke(s, at, { count: 6, color: ['#6A5F52', '#4A4339'], size: [0.15, 0.28], opacity: [0.25, 0.4], rise: [0.2, 0.6] });
        shards(s, at, { count: 8, color: ['#5A5248', '#8A7F70'], speed: [1, 2.5], size: [0.02, 0.05] });
        s.fx.shake(0.13);
      });
    });
    s.at(0, () => s.fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.75 }));

    const fist = stage(s, 0, -0.371, -0.694);
    const top = s.p(0, 1.252, -0.452);
    const kit = parts(s, fist);
    const king = hand(s, fist, '#C88052', '#EDAE79');
    king.root.rotation.set(0.031, 0.839, -0.071);
    king.root.scale.setScalar(2.346);
    const pose = { grip: 0.296 };
    const close = () => king.pose([pose.grip, pose.grip + 0.036, pose.grip + 0.048, pose.grip + 0.006], 0.042, pose.grip);
    close();
    kit.rod('#BC7044', [0, -0.372, 0], [0, -1.545, -0.107], 0.214, 0.389);
    kit.rod('*#352938', [0, -0.426, 0.008], [0, -1.237, -0.079], 0.239, 0.382);
    for (let i = 0; i < 6; i++)
      kit.ring('*#C38836', [0, -0.445 - 0.146 * i, 0.009 - i * 0.016], 0.244 + i * 0.026, i % 5 ? 0.014 : 0.04).rotation.x = 1.67;
    for (let i = -2; i < 3; i++)
      kit.rod('*#E2B55D', [i * 0.076, -0.459, 0.247 - i * i * 0.014], [i * 0.12, -1.159, 0.321 - i * i * 0.028], 0.025, 0.029);
    popIn(s, fist, 0.189, 0.193);
    s.tl.to(fist.position, { x: top.x, y: top.y, z: top.z, duration: 0.331, ease: 'power2.inOut' }, 0.237);
    s.tl.to(king.root.rotation, { y: -0.196, z: 0.098, duration: 0.31, ease: 'power2.out' }, 0.282);
    s.tl.to(pose, { grip: 1.032, duration: 0.198, ease: 'power2.in', onUpdate: close }, 0.347);
    const sky = stage(s, 0, 0, -0.675);
    const stars = parts(s, sky);
    // The Dipper traces from its handle across the fist to the bowl.
    const chart = [[-1.773, 0.354], [-1.427, 0.741], [-0.878, 1.084],
      [0.689, 1.173], [1.32, 0.86], [1.436, 0.255], [0.751, 0.442]] as const;
    for (let j = 0; j < chart.length; j++) {
      const [x, y] = chart[j]!, t = 0.309 + j * 0.061;
      const at = new THREE.Vector3(x * s.fit(1, 0.686), y, 0);
      const star = stars.part(new THREE.OctahedronGeometry(j === 2 ? 0.099 : 0.073), '+#FFCE5B', [at.x, at.y, 0]);
      popIn(s, star, t, 0.113);
      s.at(t + 0.064, () => glint(s, star.getWorldPosition(new THREE.Vector3()), { size: 0.349, color: '#FFEFAE' }));
      if (j === 2) continue;
      const [a, b] = chart[j === 6 ? 3 : j + 1]!;
      const leg = stars.rod('+#D08C41', [at.x, at.y, 0], [a * s.fit(1, 0.686), b, 0], 0.009);
      leg.scale.y = 0.01;
      s.tl.to(leg.scale, { y: 1, duration: 0.095 }, t + 0.044);
    }
    s.drop(sky, 0.936, 0.176);
    s.at(0.36, () => streaks(s, s.p(0, 0.4, -0.4), s.up, { count: 14, color: ['#FFE3A0', '#FFFFFF'], spread: [0.3, 0.4, 0.05] }));
    s.at(0.62, () => {
      s.fx.pillar(ground(s, 0, -1.097, 0.0), { color: '#FFE3A0', radius: 0.42, height: 7, duration: 0.575, intensity: 0.551, swirl: 0.2 });
      glint(s, top, { color: '#FFF6D8', size: 0.287 });
      s.fx.flash('#FFF0C8', 0.094, 0.154);
      s.fx.light(top, { color: '#FFE3A0', intensity: 3.267, duration: 0.496, distance: 5 });
      motes(s, top, { color: ['#FFF6D8', '#FFE3A0'], count: 24, spread: [0.5, 1.2, 0.2], speed: [0.2, 0.8] });
      s.fx.sfx('mythic_star', { volume: 0.35, rate: 0.8 });
    });
    s.drop(fist, 0.967, 0.194);
    word(s, '我が生涯に一片の悔い無し', { t: 0.68, font: 'cjk', weight: 900, fill: '#F5E6C0', stroke: '#1F1C24', halo: '#C9A24A', w: 2.0, aspect: 0.14, where: 'below', hold: 0.38 });
  },

  // Kagura — the Yato's lavender parasol pops open and spins, then rattles off a machine-gun burst from its tip.
  kagura: (s) => {
    const { root, arm } = pivot(s, -0.82, 0.38, 0.25);
    arm.rotation.z = Math.PI / 2 - 0.45;
    const canopy = new THREE.Group();
    arm.add(canopy);
    const lav = solidMat(s, '#B79BDA', { metal: 0.05, rough: 0.55, emissive: '#7E57C2', emissiveIntensity: 0.2 });
    const cg = new THREE.ConeGeometry(0.4, 0.16, 8, 1, true);
    prop(s, cg, lav, [0, 0.1, 0], canopy);
    const rib = solidMat(s, '#E8E0F2', { metal: 0.3, rough: 0.4 });
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU;
      const r = prop(s, new THREE.BoxGeometry(0.006, 0.006, 0.42), rib, [Math.cos(a) * 0.2, 0.1, Math.sin(a) * 0.2], canopy);
      r.rotation.y = -a + Math.PI / 2;
      r.rotation.x = 0.38;
    }
    const steel = solidMat(s, '#3A3A40', { metal: 0.9, rough: 0.3 });
    prop(s, new THREE.CylinderGeometry(0.012, 0.012, 0.7, 8), steel, [0, -0.05, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.02, 0.016, 0.1, 8), steel, [0, 0.25, 0], arm);
    const tip = new THREE.Object3D();
    tip.position.set(0, 0.3, 0);
    arm.add(tip);
    root.rotateY(0.85);
    canopy.scale.set(0.15, 1, 0.15);
    popIn(s, root, 0, 0.1, 1.35);
    s.tl.to(canopy.scale, { x: 1, z: 1, duration: 0.14, ease: 'back.out(2)' }, 0.04);
    s.tl.to(canopy.rotation, { y: 5, duration: 0.8, ease: 'power1.out' }, 0.04);
    for (let i = 0; i < 7; i++) {
      const t = 0.22 + i * 0.05;
      s.at(t, () => {
        const p = worldOf(tip);
        const d = p.clone().sub(worldOf(root)).normalize();
        s.fx.burst({ count: 1, at: p, velocity: { dir: d, cone: 0.06, speed: 14 }, life: 0.12, size: 0.022, color: '#FFE6A0', shape: 'spark', stretch: 0.12, drag: 0, gravity: 0, intensity: 3 });
        sparks(s, p, { count: 4, color: ['#FFF4D0', '#FFB347'], dir: d, cone: 0.5, speed: [2, 4], size: [0.012, 0.024] });
        if (i % 2 === 0) s.fx.light(p, { color: '#FFAC68', intensity: 1.8, duration: 0.068, distance: 1.21 });
      });
      s.tl.to(arm.position, { x: 0.025, duration: 0.025, yoyo: true, repeat: 1 }, t);
    }
    s.at(0.22, () => {
      s.fx.shake(0.1);
      s.fx.sfx('clash_hit', { volume: 0.25, rate: 2.3 });
    });
    s.at(0.4, () => s.fx.sfx('clash_hit', { volume: 0.22, rate: 2.5 }));
    s.drop(root, 0.85, 0.2);
  },

  // Leorio Paradinight — punches into a Nen warp at his side and the fist bursts out of a second hole up by Ging's face: a stolen hit.
  'leorio-paradinight': (s) => {
    const ring = glowMat(s, '#E6C887', { intensity: 2.6 });
    const holes = [s.p(-0.9, -0.2, 0.2), s.p(0.62, 0.95, 0.32)].map((at) => {
      const g = stage(s);
      g.position.copy(at);
      const r = prop(s, new THREE.TorusGeometry(0.24, 0.024, 8, 32), ring.material, undefined, g);
      prop(s, new THREE.CircleGeometry(0.23, 28), solidMat(s, '#0E1220', { metal: 0, rough: 1, opacity: 0.85 }), [0, 0, -0.005], g);
      r.scale.setScalar(1);
      return g;
    });
    popIn(s, holes[0]!, 0, 0.12);
    popIn(s, holes[1]!, 0.12, 0.12);
    s.at(0, () => s.fx.sfx('mythic_portal', { volume: 0.3, rate: 1.5 }));
    const fist = sprite(s, { draw: drawFist('#F0C9A2', '#CFA27C', '#1F2A44'), w: 0.5, at: s.p(-1.6, -0.2, 0.22), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.08);
    const in1 = holes[0]!.position;
    s.tl.to(fist.obj.position, { x: in1.x, y: in1.y, z: in1.z, duration: 0.14, ease: 'power2.in' }, 0.08);
    s.tl.to(fist.obj.scale, { x: 0.2, y: 0.2, z: 0.2, duration: 0.05 }, 0.2);
    const out0 = holes[1]!.position;
    const out1 = s.p(1.02, 1.12, 0.34);
    s.at(0.3, () => fist.obj.position.copy(out0));
    s.tl.to(fist.obj.scale, { x: 1.25, y: 1.25, z: 1.25, duration: 0.06 }, 0.3);
    s.tl.to(fist.obj.position, { x: out1.x, y: out1.y, z: out1.z, duration: 0.08, ease: 'power3.out' }, 0.3);
    s.at(0.36, () => {
      sparks(s, out1, { count: 18, color: ['#FFF4E0', '#E6C887'], speed: [2, 5] });
      glint(s, out1, { size: 0.42 });
      streaks(s, out0, dir(s, 1, 0.45), { count: 8, color: ['#FFFFFF', '#E6C887'], spread: 0.08 });
      s.fx.shake(0.14);
      s.fx.light(out1, { color: '#FFE6B0', intensity: 10, duration: 0.3 });
      s.fx.sfx('mythic_punch', { volume: 0.38, rate: 1.3 });
    });
    s.drop(fist.obj, 0.62, 0.15);
    for (const h of holes) {
      s.tl.to(h.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.16, ease: 'back.in(2)' }, 0.6);
      s.drop(h, 0.78, 0.05);
    }
  },
  // Josuke Higashikata — Crazy Diamond in reverse: pink shards rewind out of the air into a whole diamond, DORARARA!
  'josuke-higashikata': (s) => {
    const cx = s.fit(1.047, 0.889);
    const G = s.p(cx, 0.337, 0.212);
    const gem = stage(s, cx, 0.337, 0.212);
    const restored = parts(s, gem);
    gem.scale.setScalar(s.fit(1.132, 0.942));
    // Each displaced wedge already has its crown, girdle and pavilion.
    // The seams meet at the culet and the same faces survive the rewind.
    const facet = new THREE.BufferGeometry();
    const points: number[] = [];
    const vertex = (r: number, y: number, side: number) => V(Math.sin(side * Math.PI / 12) * r, y, Math.cos(side * Math.PI / 12) * r);
    const triangle = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => points.push(...a.toArray(), ...b.toArray(), ...c.toArray());
    const pole = V(0, 0.251, 0), tip = V(0, -0.417, 0);
    const left = vertex(0.172, 0.251, -1), right = vertex(0.172, 0.251, 1);
    const edgeL = vertex(0.354, 0.059, -1), edgeR = vertex(0.354, 0.059, 1), ridge = vertex(0.282, 0.174, 0);
    triangle(pole, left, right);
    triangle(left, ridge, right);
    triangle(left, edgeL, ridge);
    triangle(ridge, edgeR, right);
    triangle(edgeL, edgeR, ridge);
    triangle(edgeL, tip, edgeR);
    triangle(pole, tip, edgeL);
    triangle(pole, edgeL, left);
    triangle(pole, edgeR, tip);
    triangle(pole, right, edgeR);
    facet.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    facet.computeVertexNormals();
    const shades = ['*#F279B0', '*#D83B94', '*#DC63B0', '*#ED89AC'];
    for (let i = 0; i < 12; i++) {
      const a = i / 12 * TAU;
      const r = (0.879 + s.rng() * 0.537) * s.fit(1, 0.747);
      const sh = restored.part(facet, shades[i % 4]!, [Math.cos(a) * r, Math.sin(a) * r * 0.927, 0.611 * Math.sin(i * 1.825)]);
      restored.rod('*#FFACC7', [-0.0916, 0.059, 0.342], [0.0916, 0.059, 0.342], 0.009, 0.008, sh);
      restored.rod('*#FA8CC5', [-0.0916, 0.059, 0.342], [0, -0.417, 0], 0.006, 0.001, sh);
      sh.rotation.set(s.rng() * 6, a + s.rng() * 6, s.rng() * -4);
      const t = (i % 4) * 0.02;
      popIn(s, sh, 0.001, 0.126, 0.31);
      s.tl.to(sh.position, { x: 0, y: 0, z: 0, duration: 0.312, ease: 'power2.inOut' }, t);
      s.tl.to(sh.scale, { x: 1, y: 1, z: 1, duration: 0.182 + t, ease: 'power1.in' }, 0.13);
      s.tl.to(sh.rotation, { x: 0, y: a, z: 0, duration: 0.312, ease: 'power2.out' }, t);
    }
    s.at(0, () => streaks(s, G, s.up, { count: 6, color: ['#FFD2E6', '#FFFFFF'], spread: 0.6 }));
    const badge = new THREE.Group();
    gem.add(badge);
    badge.position.set(0, 0.028, 0.364);
    const heart: [number, number][] = [[0, 0.096], [0.065, 0.155], [0.124, 0.154], [0.169, 0.101], [0.145, 0.003], [0, -0.151],
      [-0.145, 0.003], [-0.169, 0.101], [-0.124, 0.154], [-0.065, 0.155]];
    restored.cut('*#E4AF53', [0, 0, 0], heart, 0.036, badge);
    restored.cut('#382F6E', [0, 0, 0.024], heart, 0.018, badge).scale.set(0.836, 0.812, 1);
    restored.ring('*#F3CC74', [0, 0.01, 0.043], 0.071, 0.009, badge);
    restored.rod('*#F3CC74', [0, -0.061, 0.044], [0, 0.082, 0.044], 0.009, 0.009, badge);
    for (const d of [-1, 1]) restored.rod('*#F3CC74', [0, 0.004, 0.041], [0.052 * d, -0.034, 0.041], 0.01, 0.009, badge);
    popIn(s, badge, 0.488, 0.18);
    gem.rotation.y = -0.691;
    s.tl.to(gem.rotation, { y: 0.261, x: 0.172, z: -0.084, duration: 0.339, ease: 'power2.out' }, 0.29);
    s.tl.to(gem.rotation, { y: -0.4, x: -0.14, z: 0.097, duration: 0.354, ease: 'sine.inOut' }, 0.653);
    s.at(0.38, () => {
      glint(s, G, { color: '#FFFFFF', size: 0.55 });
      sparks(s, G, { count: 18, color: ['#FFD2E6', '#F07AAE', '#FFFFFF'], speed: [2, 4.5] });
      s.fx.light(G, { color: '#F07AAE', intensity: 5, duration: 0.4 });
      s.fx.sfx('mythic_glass', { volume: 0.3, rate: 0.7 });
    });
    word(s, 'ドラララ!', { t: 0.5, font: 'cjk', weight: 900, fill: '#FFB6D6', stroke: '#2E3A78', skew: -0.12, w: 1.3, at: s.p(-0.85, 0.9, 0.15), hold: 0.35 });
    s.at(0.5, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.8 }));
    s.drop(gem, 0.878, 0.174);
  },

  // Pain (Nagato) — the Rinnegan opens behind him, 神羅天征 blows everything away, and black chakra receivers rain down to pin the floor.
  'pain-nagato': (s) => {
    const xEye = s.fit(-1.033, -0.818);
    const eye = miniature(s, s.p(xEye, 0.286, -0.261));
    eye.carrier.scale.setScalar(s.fit(1.0, 0.774));
    const lids = new THREE.Group();
    eye.pivot.add(lids);
    eye.ball('#3F3059', [0, 0, -0.038], [0.446, 0.439, 0.161], lids);
    eye.print(drawRinnegan, [0, 0, 0.13], 0.881, 0.881, lids);
    eye.ball('#34243D', [0, 0, 0.134], [0.089, 0.089, 0.033], lids);
    eye.ball('#E3E4F1', [-0.058, 0.064, 0.15], [0.043, 0.024, 0.014], lids).rotation.z = 0.421;
    for (let i = 0; i < 6; i++) {
      const rim = eye.ring('+#BC9EE5', [0, 0, 0.141], 0.088 + 0.061 * i, 0.007, lids);
      rim.visible = false;
      s.tl.set(rim, { visible: true }, 0.127 + i * 0.031);
      s.tl.set(rim, { visible: false }, 0.233 + i * 0.031);
    }
    s.tl.fromTo(lids.scale, { y: 0.027 }, { y: 1, duration: 0.154, ease: 'sine.inOut' }, 0.031);
    s.tl.to(lids.scale, { y: 0.015, duration: 0.162, ease: 'sine.in' }, 0.532);
    eye.show(0, 0.591, 0.145);
    const arm = miniature(s, s.p(s.fit(0.934, 0.813), -0.068, 0.134));
    const palm = hand(s, arm.pivot, '#D4AA91', '#633A50');
    arm.carrier.scale.setScalar(s.fit(1.765, 1.361));
    arm.rod('#1E1929', [0, -0.392, -0.286], [0, -0.221, -0.048], 0.182, 0.142);
    arm.rod('#8F1820', [0, -0.227, -0.053], [0, -0.193, -0.018], 0.142, 0.14);
    arm.ring('*#4B4D69', [0, 0.033, 0], 0.046, 0.008, palm.thumb.base).rotation.x = 1.57;
    const spread = { t: 0 };
    palm.pose(0.729, 0.05, 0.87);
    s.tl.to(spread, { t: 1, duration: 0.121, ease: 'power2.in', onUpdate: () => {
      palm.pose(0.729 - 0.711 * spread.t, 0.05 + spread.t * 0.254, 0.87 - 0.841 * spread.t);
    } }, 0.159);
    arm.show(0.017, 0.621, 0.15);
    s.tl.fromTo(arm.pivot.rotation, { y: -1.172, z: 0.519 }, { y: -0.07, z: -0.031, duration: 0.211, ease: 'power2.in' }, 0.069);
    s.tl.to(arm.pivot.position, { z: 0.324, duration: 0.114, ease: 'power3.in' }, 0.166);
    s.tl.to(arm.pivot.position, { z: -0.194, y: -0.236, duration: 0.481, ease: 'power2.out' }, 0.283);
    const city = miniature(s, s.p(0, -0.76, 0.032));
    for (let j = 0; j < 11; j++) {
      const block = new THREE.Group();
      city.pivot.add(block);
      const x = (j - 5) * 0.209;
      const h = 0.136 + ((j * 7) % 4) * 0.081;
      block.position.set(x, 0, 0.336 - 0.214 * x * x);
      city.box('#545369', [0, h * 0.5, 0], [0.166, h, 0.137], block);
      city.box('#353141', [0, h, 0], [0.188, 0.038, 0.161], block);
      city.rod('*#B5A7A0', [0, h + 0.042, 0], [0, h, 0], 0.059, 0.084, block);
      for (let row = 0; row < 3; row++)
        city.box(row === 1 ? '#A5937C' : '#2B2C4E', [0, 0.031 + row * h * 0.29, 0.069], [0.123, 0.021, 0.008], block);
      const u = { t: 0 };
      const d = j % 2 ? -1 : 1;
      s.tl.to(u, { t: 1, duration: 0.409 + 0.029 * (j % 3), ease: 'none', onUpdate: () => {
        const f = u.t;
        block.position.set(x * (1 + 1.947 * f) + d * f * 0.39, (2.76 + 0.371 * (j % 4)) * f - 5.87 * f * f,
          0.336 - 0.214 * x * x + 0.418 * f);
        block.rotation.set(-3.16 * f, f, (-x + d * 0.238) * f * 3.09);
      } }, 0.28 + Math.abs(x) * 0.043);
    }
    city.show(0, 0.591, 0.099);
    const C = s.p(0, 0.2, -1.4);
    s.at(0.28, () => {
      s.fx.sphere(C, { color: '#E8E2FF', radius: 1.25, duration: 0.42, mode: 'energy', intensity: 2.2 });
      s.fx.shockwave(s.p(0, 0.2, -0.2), { facing: 'camera', radius: 2.6, color: '#D6CCFF', duration: 0.5, thickness: 0.08, intensity: 2.6 });
      s.fx.shock(s.center, { strength: 0.035, radius: 0.7, duration: 0.45 });
      s.fx.burst({ count: 40, at: s.p(0, 0.1, -0.3), spread: 0.4, velocity: { radial: [3, 6] }, life: [0.5, 0.9], size: [0.03, 0.07], color: ['#6A6460', '#8A847C', '#D6CCFF'], gravity: 2, drag: 1.2, shape: 'shard', spin: [-10, 10], intensity: [1.2, 2] });
      s.fx.flash('#EEE8FF', 0.2, 0.3);
      s.fx.shake(0.22);
      s.fx.light(s.p(0, 0.3, 0.3), { color: '#C8BCFF', intensity: 20, duration: 0.45 });
      s.fx.sfx('mythic_void', { volume: 0.42, rate: 1.1 });
    });
    word(s, '神羅天征', { t: 0.3, font: 'cjk', weight: 900, fill: '#F2EEFF', stroke: '#2A2140', halo: '#9C8FD0', w: 1.35, where: 'above', hold: 0.4 });
    const spots: readonly (readonly [number, number])[] = [[-0.62, 0.42], [0.66, 0.36], [-0.3, 0.62], [0.35, 0.6]];
    spots.forEach(([x, z], i) => {
      const land = ground(s, x, z, 0);
      const g = s.fx.add(new THREE.Group());
      g.position.copy(land);
      const rod = new THREE.Group();
      g.add(rod);
      const p = parts(s, rod);
      p.rod('#16151F', [0, 0, 0], [0, 0.748, 0], 0.018, 0.031);
      for (let j = 0; j < 3; j++) p.rod('*#534868', [0, 0.617 + 0.05 * j, 0], [0, 0.635 + 0.05 * j, 0], 0.037);
      p.rod('*#292635', [0, -0.029, 0], [0, 0.164, 0], 0.001, 0.041);
      const tilt = 0.18 * (x < 0 ? 1 : -1);
      rod.rotation.z = tilt;
      const t = 0.52 + i * 0.06;
      g.position.y = land.y + 1.6;
      g.visible = false;
      s.at(t, () => {
        g.visible = true;
      });
      s.tl.to(g.position, { y: land.y - 0.05, duration: 0.08, ease: 'power3.in' }, t);
      s.at(t + 0.08, () => {
        sparks(s, land, { count: 8, color: ['#D6CCFF', '#FFFFFF'], speed: [1.5, 3], size: [0.012, 0.024] });
        smoke(s, land, { count: 2, size: [0.1, 0.16], opacity: [0.2, 0.3] });
      });
      s.tl.to(rod.rotation, { z: tilt * 1.431, duration: 0.043, yoyo: true, repeat: 1 }, t + 0.08);
      s.drop(g, 0.986, 0.2);
    });
    s.at(0.6, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.4 }));
  },

  // Gaara — a river of sand coils up around the slab and clamps shut (Sabaku Sōsō); the red 愛 he carved on his brow burns above.
  gaara: (s) => {
    const em = s.fx.add(new THREE.Object3D());
    // The gourd tips its cork toward the pedestal. The first grains become the helix.
    const { root, arm } = pivot(s, -1.08, 0.06, -0.14);
    const gourd = parts(s, arm);
    gourd.ball('#BB7445', [0, -0.17, 0], [0.254, 0.293, 0.244]);
    gourd.ball('#D59556', [0, 0.175, 0], [0.18, 0.199, 0.18]);
    gourd.rod('#773A21', [0, 0.322, 0], [0, 0.409, 0], 0.089, 0.104);
    gourd.rod('#8F2225', [0, 0.007, 0], [0, 0.101, 0], 0.193, 0.181);
    gourd.ring('#4C2B1F', [0, -0.161, 0.218], 0.087, 0.017);
    gourd.ball('#573A27', [0, -0.159, 0.247], [0.042, 0.042, 0.019]);
    const cork = gourd.rod('#CFA070', [0, 0.392, 0], [0, 0.465, 0], 0.06);
    arm.rotation.z = -0.62;
    popIn(s, arm, 0, 0.124);
    s.tl.to(arm.rotation, { z: -2.01, duration: 0.26, ease: 'sine.inOut' }, 0);
    s.tl.to(cork.position, { x: 0.23, y: 1.15, duration: 0.28 }, 0.093);
    s.tl.to(cork.scale, { x: 0, y: 0, z: 0, duration: 0.14 }, 0.25);
    s.tl.to(arm.rotation, { z: -0.3, duration: 0.25, ease: 'power2.out' }, 0.49);
    s.drop(root, 0.73, 0.16);
    const sandCols = ['#D8B77E', '#C9A46A', '#A9864E', '#E8D2A0'];
    let stopSand: ((fade?: number) => void) | null = null;
    s.at(0, () => {
      s.fx.stream({
        count: 4,
        rate: 120,
        duration: 0.46,
        at: em.position,
        spread: 0.07,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.35] },
        life: [0.35, 0.7],
        size: [0.035, 0.07],
        color: sandCols,
        gravity: 1.2,
        drag: 1.5,
        shape: 'dot',
        blend: 'alpha',
        intensity: [0.85, 1],
      });
      s.fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.65 });
      stopSand = s.fx.trail(em, { color: '#D8B77E', width: 0.2, length: 24, intensity: 1.2 });
    });
    const lip = new THREE.Object3D();
    lip.position.y = 0.421;
    arm.add(lip);
    s.at(0.16, () => {
      s.fx.stream({ count: 6, rate: 146, duration: 0.3, at: worldOf(lip), spread: 0.04, velocity: { dir: dir(s, 1, -0.5), cone: 0.26, speed: [1, 2.2] },
        life: [0.35, 0.59], size: [0.028, 0.052], gravity: 7.8, shape: 'dot', color: sandCols, blend: 'alpha' });
    });
    const st = { u: 0 };
    const r = s.right;
    const f = V().copy(s.toCam).setY(0).normalize();
    const place = (): void => {
      const a = st.u * TAU * 1.6 + 1.2;
      const rad = 1.05 - st.u * 0.35;
      em.position.copy(s.disc).addScaledVector(r, Math.cos(a) * rad).addScaledVector(f, Math.sin(a) * rad * 0.75);
      em.position.y = s.disc.y + 0.08 + st.u * 1.5;
    };
    place();
    s.tl.to(st, { u: 1, duration: 0.46, ease: 'power1.inOut', onUpdate: place }, 0);
    s.at(0.48, () => {
      stopSand?.(0.15);
      for (const sx of [-1, 1]) {
        s.fx.burst({ count: 26, at: s.p(sx * 0.9, 0.1, 0.1), spread: [0.1, 0.6, 0.1], velocity: { dir: dir(s, -sx, 0), cone: 0.4, speed: [2, 4] }, life: [0.25, 0.45], size: [0.03, 0.06], color: sandCols, gravity: 2, drag: 2, shape: 'dot', blend: 'alpha', intensity: [0.85, 1] });
      }
      smoke(s, s.center, { count: 10, color: ['#D8C29A', '#B89E70'], spread: 0.5, opacity: [0.25, 0.4] });
      s.fx.shake(0.16);
      s.fx.shock(s.center, { strength: 0.02, radius: 0.5, duration: 0.35 });
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 0.6 });
    });
    emblem(s, (c, w, h) => glow(c, '#FF3B2E', 20, () => text(c, '愛', { x: w / 2, y: h / 2, size: h * 0.8, font: 'cjk', weight: 900, fill: '#D3261E' })), { t: 0.52, w: 0.62, where: 'above', blend: 'alpha', hold: 0.4, drift: 1.12 });
    s.drop(em, 1.0, 0.05);
  },

  // Garou — Water Stream Rock Smashing Fist: flowing arcs whirl around him, then he swats three Hero Association cards out of the air.
  garou: (s) => {
    const arcs: readonly (readonly [number, number, number, number])[] = [
      [-0.62, 0.2, 0.7, 1.4],
      [0.6, 0.45, -2.3, -1.2],
      [-0.4, -0.45, 2.2, 1.2],
      [0.55, -0.3, -0.6, -1.4],
      [0, 0.85, 0, 1.6],
    ];
    arcs.forEach(([x, y, ang, curve], i) => {
      s.at(i * 0.06, () =>
        s.fx.slash(s.p(x, y, 0.22), { color: i % 2 ? '#FFFFFF' : '#CFE6FF', angle: ang, length: 0.9, width: 0.05, duration: 0.2, facing: 'camera', intensity: 2.6, curve }),
      );
    });
    s.at(0, () => s.fx.sfx('vfx_slash', { volume: 0.3, rate: 1.25 }));
    word(s, '流水岩砕拳', { t: 0.18, font: 'cjk', weight: 900, fill: '#F2F2F6', stroke: '#1A1A1E', w: 1.4, where: 'below', hold: 0.3 });
    const tex = canvasTex(s, drawHeroCard, 256, 0.62);
    const spots = [[s.fit(0.91, 0.791), 0.12], [s.fit(-0.95, -0.812), 0.29], [0.01, -0.603]] as const;
    const strikes = [0.49, 0.61, 0.73];
    for (const d of [-1, 1]) {
      const arm = miniature(s, s.p(d * s.fit(0.97, 0.753), -0.451, 0.241));
      const fist = hand(s, arm.pivot, '#C58D65', '#D6AF85');
      fist.root.scale.set(d * 1.262, 1.262, 1.262);
      fist.root.rotation.y = -d * 0.682;
      fist.pose([0.334, 0.186, 0.251, 0.451], 0.206, 0.147);
      arm.rod('#9A6749', [0, -0.204, -0.006], [0.053 * d, -0.682, -0.227], 0.109, 0.155);
      for (let j = 0; j < 8; j++) {
        const y = -0.224 - j * 0.055;
        const x = 0.006 * j * d;
        const r = 0.123 + j * 0.006;
        arm.rod(j % 2 ? '#CAC3BB' : '#E5E3DE', [x, y, -j * 0.026], [x + 0.006 * d, y - 0.048, -j * 0.026 - 0.027], r, r + 0.003);
      }
      const t = d > 0 ? 0.49 : 0.61;
      arm.pivot.rotation.set(0.434, -d * 0.217, d * 1.232);
      s.tl.to(arm.pivot.rotation, { z: -d * 0.777, x: -0.193, y: d * 0.374, duration: 0.223, ease: 'sine.inOut' }, 0.086);
      s.tl.to(arm.pivot.position, { x: d * 0.087, y: 0.314, duration: 0.269, ease: 'sine.inOut' }, 0.036);
      // Solve for the wrist at contact using the knuckle in the new pose.
      const bind = fist.fingers[1]!.joints[1]!;
      const joint = new THREE.Vector3();
      const last = arm.pivot.rotation.clone();
      arm.pivot.rotation.set(0, 0, d * 0.293);
      bind.getWorldPosition(joint);
      const offset = joint.sub(arm.carrier.position);
      const [x, y] = spots[d > 0 ? 0 : 1]!;
      const target = s.p(x, y, 0.207).sub(offset);
      arm.pivot.rotation.copy(last);
      arm.show(0.018 + (d + 1) * 0.037, 0.872, 0.144);
      s.tl.to(arm.pivot.position, { x: 0, y: 0, duration: 0.114 }, t - 0.114);
      s.tl.to(arm.pivot.rotation, { z: d * 0.293, x: 0, y: 0, duration: 0.124, ease: 'power2.in' }, t - 0.124);
      s.tl.to(arm.carrier.position, { x: target.x, y: target.y, z: target.z, duration: 0.159, ease: 'power2.in' }, t - 0.159);
      let stop: ((fade?: number) => void) | undefined;
      s.at(0.146, () => { stop = s.fx.trail(bind, { color: '#47A9EE', length: 10, width: 0.052 }); });
      if (d > 0) {
        const center = s.p(spots[2][0], spots[2][1], 0.255);
        const angle = 1.338;
        const delta = offset.clone().applyAxisAngle(new THREE.Vector3(0, 0, 1).applyQuaternion(arm.carrier.quaternion), angle - 0.293);
        center.sub(delta);
        s.tl.to(arm.carrier.position, { x: center.x, y: center.y, z: center.z, duration: 0.231, ease: 'power2.inOut' }, 0.499);
        s.tl.to(arm.pivot.rotation, { z: angle, duration: 0.231, ease: 'power2.inOut' }, 0.499);
      }
      s.tl.to(arm.pivot.rotation, { x: -0.206, z: d * 0.342, duration: 0.213, ease: 'power2.out' }, d > 0 ? 0.733 : 0.622);
      s.tl.to(arm.pivot.position, { x: d * (d > 0 ? 0.337 : 0.193), y: d > 0 ? 0.273 : -0.346, duration: 0.272, ease: 'power1.out' }, d > 0 ? 0.734 : 0.617);
      s.at(0.814, () => stop?.(0.154));
    }
    spots.forEach(([x, y], i) => {
      const g = stage(s, x, y, 0.2);
      const t = strikes[i]!;
      const ang = [-0.644, 0.303, 1.268][i]!;
      const ink = spriteMat(s, tex, { blend: 'alpha' });
      const angle = ang - Math.PI / 2;
      g.rotateZ(angle);
      // The jagged seam is identical on the two halves, including UVs.
      for (const d of [-1, 1]) {
        const geo = new THREE.PlaneGeometry(0.244, 0.304, 1, 8);
        const p = geo.getAttribute('position');
        const uv = geo.getAttribute('uv');
        for (let k = 0; k < p.count; k++) {
          const u = (k % 2 === 0) === (d > 0) ? 0.5 + 0.059 * Math.sin((k >> 1) * 3.8) : d > 0 ? 1 : 0;
          p.setX(k, 0.488 * (u - 0.5) - d * 0.122);
          uv.setX(k, u);
        }
        const piece = prop(s, geo, ink, [d * 0.122, 0, 0], g);
        s.tl.to(piece.position, { x: d * 0.818, y: d * 0.318 + 0.253, z: 0.258 * d, duration: 0.212, ease: 'power1.out' }, t);
        s.tl.to(piece.rotation, { x: d * 2.891, z: -d * 1.561, duration: 0.247 }, t);
      }
      popIn(s, g, t - 0.193, 0.108);
      s.at(t, () => {
        const at = s.p(x, y, 0.22);
        s.fx.slash(at, { color: '#FF3B3B', angle: ang, length: 0.643, width: 0.041, duration: 0.14, facing: 'camera', intensity: 3 });
        flakes(s, at, { count: 11, shape: 'square', color: ['#F4F2EC', '#C21E2E', '#9AA0A8'], speed: [1, 2.5], cone: Math.PI, gravity: 3, spread: 0.12, size: [0.03, 0.06], life: [0.5, 0.9] });
        if (i === 2) s.fx.shake(0.14);
      });
      s.drop(g, t + 0.109, 0.114);
    });
    s.at(0.5, () => s.fx.sfx('clash_hit', { volume: 0.32, rate: 1.3 }));
    s.at(0.75, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * 0.1, 0.55, 0.25), { color: '#FF5A5A', size: 0.2 });
    });
  },

  // Albedo — black wings unfurl behind the Overseer in a fall of dark feathers, and a heart burns for her one and only: モモンガ様♡.
  albedo: (s) => {
    [-1, 1].forEach((d) => {
      const m = miniature(s, s.p(0.224 * d, 0.041, -0.371));
      m.carrier.scale.set(d * s.fit(1.11, 0.763), s.fit(1.11, 0.919), 1);
      const arm = m.pivot;
      const wrist = new THREE.Group();
      arm.add(wrist);
      wrist.position.set(0.461, 0.422, 0.038);
      m.rod('#1C1B2F', [0, 0, 0], [0.216, 0.163, -0.067], 0.148, 0.089);
      m.rod('#2E273C', [0.202, 0.161, -0.067], [0.461, 0.422, 0.038], 0.094, 0.114);
      m.rod('#221C32', [0, 0, 0], [0.481, 0.183, 0], 0.111, 0.051, wrist);
      m.ball('#422E4B', [0, 0, 0], [0.133, 0.119, 0.094], wrist);
      // The wrist leads the outer primaries. Secondaries stay on the
      // forearm, so the two fans still overlap when the wing folds.
      for (let j = 0; j < 20; j++) {
        const primary = j < 9;
        const covert = j >= 15;
        const pin = new THREE.Group();
        const u = primary ? j / 8 : covert ? (j - 15) / 4 : (j - 9) / 5;
        (primary || covert ? wrist : arm).add(pin);
        if (primary || covert) pin.position.set(0.41 * (1 - u), 0.155 * (1 - u), 0.066 * u + (covert ? 0.099 : 0));
        else pin.position.set(0.443 - 0.294 * u, 0.383 - u * 0.309, -0.011 * u);
        const length = primary ? 0.56 + u * 0.383 : covert ? 0.347 : 0.835 - 0.285 * u;
        pin.scale.set(length, covert ? 0.868 : 1, 1);
        m.cut(covert ? '#53415F' : j % 2 ? '#211B37' : '#101123', [0.494, 0.038, 0],
          [[0, 0], [0.064, 0.062], [0.262, 0.092], [0.606, 0.082], [0.978, 0.18], [0.875, 0.054], [0.702, -0.024],
            [0.648, 0.012], [0.669, -0.04], [0.312, -0.112], [0.118, -0.077]], 0.019, pin);
        m.rod(covert ? '*#B49661' : '#695483', [0.018, 0, 0.02], [0.721, 0.027, 0.018], 0.011, 0.002, pin);
        const rest = primary ? 0.542 - u * 1.034 : covert ? -0.131 - u * 0.691 : -0.679 - u * 0.687;
        const t = 0.043 + 0.11 * u;
        pin.rotation.set(0.04, -0.042, -1.383);
        s.tl.to(pin.rotation, { z: rest, y: 0.055 - 0.081 * u, duration: 0.261, ease: 'back.out(1.37)' }, t);
        s.tl.to(pin.rotation, { z: rest - 0.271, y: -0.12, duration: 0.217, ease: 'sine.inOut', repeat: 1, yoyo: true }, 0.429 + u * 0.104);
      }
      s.tl.fromTo(arm.rotation, { z: -1.114, y: 0.731 }, { z: 0.038, y: -0.039, duration: 0.257, ease: 'back.out(1.53)' }, 0.006);
      s.tl.fromTo(wrist.rotation, { z: -0.656, y: 0.821 }, { z: 0.091, y: -0.031, duration: 0.324, ease: 'sine.inOut' }, 0.033);
      s.tl.to(arm.rotation, { z: -0.156, y: 0.238, duration: 0.241, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.321);
      s.tl.to(wrist.rotation, { z: -0.335, y: -0.661, duration: 0.204, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.373);
      m.show(0, 0.881, 0.118);
    });
    const horns = miniature(s, s.p(0, 0.942, -0.081));
    for (const d of [-1, 1]) {
      const pt = (u: number) => new THREE.Vector3(d * (0.139 + 0.383 * Math.sin(u * 2.26)), 0.061 + 0.258 * Math.sin(u * Math.PI) - u * 0.246, 0.127 * u);
      for (let j = 0; j < 13; j++) {
        const a = pt(j / 13), b = pt((j + 1) / 13);
        const r = 0.104 * (1 - (j / 13) ** 2);
        horns.rod(j === 1 ? '*#B59149' : j % 3 ? '#F3EFDF' : '#DBD4CF', [a.x, a.y, a.z], [b.x, b.y, b.z], r, 0.105 * (1 - ((j + 1) / 13) ** 2));
      }
    }
    const clasp = horns.part(new THREE.OctahedronGeometry(0.094), '*#FDB539', [0, 0.017, 0.051]);
    clasp.scale.y = 1.537;
    horns.ring('*#D6A152', [0, 0.017, 0.041], 0.136, 0.019);
    horns.show(0.026, 0.866, 0.254);
    s.tl.to(clasp.rotation, { y: TAU, duration: 0.517, ease: 'power1.inOut' }, 0.126);
    s.at(0.346, () => glint(s, clasp.getWorldPosition(new THREE.Vector3()), { color: '#FFD075', size: 0.324 }));
    s.at(0, () => s.fx.sfx('mythic_wings', { volume: 0.38, rate: 0.85 }));
    s.at(0.22, () => {
      flakes(s, s.p(0, 0.6, -0.3), { count: 30, shape: 'feather', color: ['#121016', '#2C2636', '#4A3A5C'], spread: [1.2, 0.4, 0.2], speed: [0.4, 1.4], gravity: 0.9, size: [0.05, 0.09], life: [1.0, 1.5] });
      s.fx.light(s.p(0, 0.4, 0.4), { color: '#B48CFF', intensity: 8, duration: 0.5 });
    });
    const heart: Draw = (c, w, h) =>
      unit(c, w, h, () => {
        glow(c, '#FF5FA2', 24, () => {
          c.fillStyle = '#FF7AB6';
          c.beginPath();
          c.moveTo(0, 70);
          c.bezierCurveTo(-120, -10, -70, -100, 0, -40);
          c.bezierCurveTo(70, -100, 120, -10, 0, 70);
          c.fill();
        });
        text(c, 'モモンガ様', { x: 0, y: 2, size: 26, font: 'cjk', weight: 900, fill: '#FFFFFF', stroke: '#7A1E4A', lineWidth: 5 });
      });
    emblem(s, heart, { t: 0.45, w: 0.7, at: s.p(s.fit(1.054, 0.788), 1.034, 0.187), blend: 'alpha', hold: 0.42, drift: 1.15 });
    s.at(0.45, () => s.fx.sfx('rarity_rare', { volume: 0.25, rate: 1.5 }));
  },

  // Thorkell — a whole tree trunk comes spinning in from off-screen and splinters beside the slab; he's laughing about it.
  thorkell: (s) => {
    const bark = solidMat(s, '#6B4A2E', { metal: 0.05, rough: 0.85, emissive: '#996135', emissiveIntensity: 0.28 });
    const log = s.fx.add(new THREE.Group());
    prop(s, new THREE.CylinderGeometry(0.12, 0.14, 1.1, 10), bark, undefined, log);
    const cut = solidMat(s, '#D9B98A', { metal: 0, rough: 0.7 });
    prop(s, new THREE.CircleGeometry(0.12, 10), cut, [0, 0.551, 0], log).rotation.x = -Math.PI / 2;
    const trunk = parts(s, log);
    for (let i = 0; i < 9; i++) {
      const t = TAU * i / 9;
      const dx = Math.sin(t), dz = Math.cos(t);
      trunk.rod(i % 2 ? '#A2663B' : '#59331D', [dx * 0.128, -0.52, dz * 0.128], [dx * 0.116, 0.51, dz * 0.116], 0.021, 0.014);
    }
    trunk.rod('#936337', [0.081, 0.083, 0], [0.19, 0.223, 0.034], 0.062, 0.035);
    trunk.ring('#86613E', [0, 0.553, 0], 0.086, 0.008).rotation.x = Math.PI / 2;
    trunk.ring('#986539', [0, 0.553, 0], 0.05, 0.008).rotation.x = Math.PI / 2;
    log.scale.setScalar(1.18);
    const hit = s.p(-0.98, -0.26, -0.19);
    fly(s, log, { from: s.p(1.74, 1.12, -0.52), to: hit, t: 0, dur: 0.34, arc: 0.25, ease: 'power1.in', spin: [0, 0, 16] });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.55 }));
    s.at(0.34, () => {
      flakes(s, hit, { count: 30, shape: 'shard', color: ['#6B4A2E', '#8A6440', '#D9B98A'], speed: [1.5, 3.5], cone: Math.PI, gravity: 4, spread: 0.2, size: [0.04, 0.09], life: [0.5, 0.9] });
      smoke(s, hit, { count: 8, color: ['#9A8C78', '#7A6E5E'], spread: 0.3, opacity: [0.25, 0.4] });
      s.fx.shake(0.2);
      s.fx.hitStop(0.04);
      s.fx.light(hit, { color: '#FFC98A', intensity: 10, duration: 0.3 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.7 });
    });
    s.tl.to(log.rotation, { z: '+=1.2', x: 0.6, duration: 0.3, ease: 'power2.out' }, 0.34);
    const rest = s.p(-1.05, -0.62, 0.15);
    s.tl.to(log.position, { x: rest.x, y: rest.y, z: rest.z, duration: 0.25, ease: 'bounce.out' }, 0.34);
    s.drop(log, 0.95, 0.2);
    word(s, 'HAHAHA!', { t: 0.42, fill: '#FFD08A', stroke: '#3A2414', skew: -0.15, w: 1.1, at: s.p(0.7, 1.05, 0.15), hold: 0.4 });
  },

  // Toguro Minore — the muscle percentage climbs 30 → 100% with a pulse at every step; at full power the dark aura bursts... the shades never move.
  'toguro-minore': (s) => {
    const steps = [30, 45, 60, 80, 100];
    const beats = [0.032, 0.151, 0.26, 0.46, 0.70];
    const meter = stage(s, s.fit(1.02, 0.913), 0.22, 0.14);
    const m = parts(s, meter);
    const width = s.fit(0.746, 0.573);
    for (let j = 0; j < 20; j++) {
      const t = beats[steps.findIndex(v => v > j * 5)]!;
      const band = m.box('+' + (j < 12 ? '#70A566' : j < 16 ? '#B7DC53' : '#F3EB72'),
        [width * (j - 9.5) / 20, 0, 0], [width / 25, 0.062, 0.011]);
      popIn(s, band, t, 0.087);
    }
    s.drop(meter, 1.03, 0.16);
    steps.forEach((pct, i) => {
      const t = beats[i]!;
      // Keep the five faces resident: during a hitch we can cross several
      // beats between uploads, but the gauge must always match the digits.
      const face = m.print(drawPercent(pct), [0, 0.201, 0], width * 1.21, width * 0.484);
      face.visible = false;
      s.tl.set(face, { visible: true }, t);
      if (i < steps.length - 1) s.tl.set(face, { visible: false }, beats[i + 1]!);
      s.tl.fromTo(face.scale, { x: 1.14, y: 1.14 }, { x: 1, y: 1, duration: 0.1, ease: 'power2.out', immediateRender: false }, t);
      s.at(t, () => {
        s.fx.shockwave(s.p(0, 0.1, -0.1), { facing: 'camera', radius: 0.9 + i * 0.25, color: i === 4 ? '#C9E07A' : '#8A9A5A', duration: 0.3, thickness: 0.04, intensity: 1.8 });
        if (i < 4) s.fx.shake(0.05 + i * 0.02);
      });
    });
    s.at(0, () => s.fx.sfx('mythic_charge', { volume: 0.3, rate: 0.8 }));
    s.at(beats[4]!, () => {
      s.fx.sphere(s.p(0, 0.1, -1.2), { color: '#3A4A22', radius: 1.0, duration: 0.5, mode: 'void', intensity: 1.5 });
      embers(s, s.p(0, -0.2, 0), { count: 20, color: ['#C9E07A', '#5A6B3A'], spread: 0.6, rise: [1, 2.4] });
      smoke(s, s.p(0, -0.6, -0.2), { count: 10, color: ['#2A2E22', '#1A1A1A'], spread: 0.6, opacity: [0.3, 0.45] });
      s.fx.shake(0.22);
      s.fx.shock(s.center, { strength: 0.03, radius: 0.6, duration: 0.4 });
      s.fx.light(s.center, { color: '#B8D068', intensity: 16, duration: 0.45 });
      s.fx.sfx('mythic_punch', { volume: 0.4, rate: 0.75 });
    });
    // His trademark sharp frames stay level through the last surge.
    const sh = stage(s, 0, 1.08, 0.13);
    const glasses = parts(s, sh);
    glasses.rod('*#B0A398', [-0.055, 0, 0], [0.055, 0, 0], 0.015);
    for (const dir of [-1, 1]) {
      const half = new THREE.Group();
      half.scale.x = dir;
      sh.add(half);
      glasses.cut('*#19151F', [0.189, 0, 0], [[0.015, 0.028], [0.363, 0.083], [0.171, -0.084], [0.076, -0.055]], 0.025, half);
      glasses.cut('*#817E96', [0.184, 0.026, 0.016], [[0, 0.045], [0.301, 0.086], [0.16, -0.012]], 0.009, half);
      glasses.rod('*#A29685', [0.321, 0.069, 0], [0.321, -0.01, -0.34], 0.013, 0.009, half);
    }
    popIn(s, sh, 0.63, 0.102);
    s.at(0.774, () => glint(s, s.p(-0.219, 1.103, 0.15), { color: '#FFFFFF', size: 0.26 }));
    s.drop(sh, 1.01, 0.18);
  },

  // Padre Gascoigne — his daughter's music box chimes on the floor, notes drift up... and his hunter's axe cleaves through the tune.
  'padre-gascoigne': (s) => {
    const F = ground(s, -0.78, 0.38, 0);
    const g = upright(s, F);
    const wood = solidMat(s, '#5A3420', { metal: 0.1, rough: 0.45 });
    const brass = solidMat(s, '#C9A45A', { metal: 0.85, rough: 0.3 });
    prop(s, new THREE.BoxGeometry(0.26, 0.12, 0.18), wood, [0, 0.06, 0], g);
    const music = parts(s, g);
    music.box('*#C9A45A', [0, 0.102, 0], [0.275, 0.018, 0.19]);
    music.box('*#CE9547', [0, 0.018, 0], [0.275, 0.014, 0.187]);
    music.ring('*#D6A74D', [0, 0.061, 0.091], 0.028, 0.008);
    const drum = music.rod('*#B38B5A', [-0.072, 0.129, 0], [0.072, 0.129, 0], 0.036);
    s.tl.to(drum.rotation, { x: 4, duration: 0.73, ease: 'none' }, 0.07);
    const teeth = Array.from({ length: 7 }, (_, k) =>
      music.box('*#FEDE9E', [-0.067 + k * 0.021, 0.131, 0.048], [0.012, 0.01, 0.043 + 0.005 * k]));
    const tick = instrument(s.ctx, 'comb');
    const lidPiv = s.fx.add(new THREE.Group(), g);
    lidPiv.position.set(0, 0.12, -0.09);
    prop(s, new THREE.BoxGeometry(0.27, 0.03, 0.19), wood, [0, 0.015, 0.095], lidPiv);
    prop(s, new THREE.CylinderGeometry(0.015, 0.015, 0.06, 8), brass, [0.1, 0.15, 0], g);
    popIn(s, g, 0, 0.14, 2.0);
    s.tl.to(lidPiv.rotation, { x: -1.6, duration: 0.2, ease: 'power2.out' }, 0.06);
    const lid = parts(s, lidPiv);
    lid.box('#942638', [0, -0.001, 0.092], [0.228, 0.008, 0.138]);
    lid.ring('*#E9B573', [0, -0.007, 0.093], 0.05, 0.007).rotation.x = Math.PI / 2;
    const tex = canvasTex(s, drawNote, 128);
    const noteMat = spriteMat(s, tex, { blend: 'add', color: '#FFE3A0' });
    g.scale.setScalar(2.0);
    g.updateMatrixWorld(true);
    const top = g.localToWorld(V(0, 0.25, 0));
    g.scale.setScalar(0.001);
    for (let i = 0; i < 4; i++) {
      const n = stage(s);
      n.position.copy(top);
      prop(s, new THREE.PlaneGeometry(0.26, 0.26), noteMat, undefined, n);
      const t = 0.1 + i * 0.086;
      const tooth = teeth[[5, 2, 0, 3][i]!]!;
      s.tl.to(tooth.rotation, { x: 0.68, duration: 0.024, ease: 'power1.in' }, t - 0.024);
      s.tl.to(tooth.rotation, { x: 0, duration: 0.13, ease: 'elastic.out(1,0.28)' }, t);
      n.visible = false;
      s.at(t, () => {
        n.visible = true;
        tick([-5, 0, 3, -2][i]!, 0.3, -0.21, 0.49 - t);
      });
      const to = top.clone().addScaledVector(s.up, 0.5 + i * 0.08).addScaledVector(s.right, (i % 2 ? 1 : -1) * 0.18);
      s.tl.to(n.position, { x: to.x, y: to.y, z: to.z, duration: 0.5, ease: 'sine.out' }, t);
      s.drop(n, 0.5, 0.06);
    }
    s.at(0.48, () => {
      s.fx.slash(s.p(-0.79, 0.33, -0.17), { color: '#E8D8C0', angle: -0.9, length: 2.2, width: 0.09, duration: 0.2, facing: 'camera', intensity: 3, curve: 0.6 });
      burst(s, { count: 22, at: s.p(-0.75, 0.15, 0.3), spread: 0.15, velocity: { dir: dir(s, -1, -0.3, 0.4), cone: 0.8, speed: [1, 3] }, life: [0.4, 0.8], size: [0.03, 0.06], color: ['#8A1C1C', '#5A0E0E', '#B32626'], gravity: 6, drag: 1, shape: 'dot', blend: 'alpha', intensity: [0.9, 1] });
      s.fx.shake(0.18);
      s.fx.light(s.p(-0.68, 0.4, -0.25), { color: '#FFD0A0', intensity: 10, duration: 0.3 });
      s.fx.sfx('vfx_slash', { volume: 0.4, rate: 0.7 });
    });
    s.tl.to(lidPiv.rotation, { x: 0, duration: 0.08, ease: 'power3.in' }, 0.5);
    s.drop(g, 0.95, 0.2);
  },

  // Lady — Kalina Ann kicks back and a rocket screams off to burst behind the slab; then Dante's unpaid IOU flutters down.
  lady: (s) => {
    const { root, arm } = pivot(s, s.fit(-1.11, -0.938), 0.181, 0.012);
    arm.rotation.set(0, s.fit(0, 0.458), s.fit(0.33, 0.51), 'ZYX');
    const tube = parts(s, arm);
    for (const x of [-0.32, 0.16, 0.309]) tube.rod('*#B5C5DD', [x, 0, 0], [x + 0.05, 0, 0], 0.085);
    tube.box('#952B2A', [0.025, 0.022, 0.056], [0.132, 0.035, 0.019]);
    tube.box('*#C6B9AF', [-0.074, 0.106, 0], [0.127, 0.019, 0.027]);
    for (const x of [-0.133, -0.019]) tube.box('#495362', [x, 0.082, 0], [0.019, 0.061, 0.021]);
    const steel = solidMat(s, '#3C4450', { metal: 0.8, rough: 0.35, emissive: '#2F6FD0', emissiveIntensity: 0.15 });
    prop(s, new THREE.CylinderGeometry(0.07, 0.07, 0.7, 12), steel, [0, 0, 0], arm).rotation.z = Math.PI / 2;
    prop(s, new THREE.BoxGeometry(0.12, 0.14, 0.08), steel, [-0.08, -0.1, 0], arm);
    const blade = prop(s, new THREE.ConeGeometry(0.025, 0.28, 4), solidMat(s, '#E6E8EC', { metal: 0.95, rough: 0.15 }), [0.49, -0.05, 0], arm);
    blade.rotation.z = -Math.PI / 2;
    const detail = '*#8FAACC';
    tube.rod('*#252E47', [0.27, 0, 0], [0.362, 0, 0], 0.079, 0.071);
    tube.ring(detail, [0.361, 0, 0], 0.077, 0.012).rotation.y = Math.PI / 2;
    tube.rod('*#304574', [-0.387, 0, 0], [-0.307, 0, 0], 0.109, 0.082);
    tube.ring(detail, [-0.382, 0, 0], 0.105, 0.008).rotation.y = Math.PI / 2;
    tube.box('*#1E294B', [-0.032, -0.132, 0], [0.142, 0.047, 0.093]);
    tube.box('*#B8BDCB', [0.101, -0.102, 0], [0.036, 0.114, 0.04]).rotation.z = 0.329;
    tube.ring('#24263D', [-0.164, -0.095, 0], 0.043, 0.011);
    tube.box('#672B2A', [-0.235, -0.103, 0], [0.058, 0.158, 0.046]).rotation.z = -0.316;
    const hint = tube.cut(detail, [0.319, -0.097, 0], [[0.08, -0.014], [0.436, -0.034], [0.606, -0.013], [0.425, -0.082], [0.131, -0.088]], 0.035);
    hint.rotation.z = 0.063;
    tube.print((c, w, h) => {
      c.fillStyle = '#294676';
      c.fillRect(0, 0, w, h);
      text(c, 'KALINA ANN', { x: w / 2, y: h / 2, size: h * 0.62, font: 'mono', weight: 800, fill: '#DDE6EE' });
    }, [-0.147, 0.011, 0.079], 0.191, 0.054);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0.36, 0, 0);
    arm.add(muzzle);
    popIn(s, root, 0, 0.12, s.fit(1.6, 1.36));
    const rocket = s.fx.add(new THREE.Group());
    prop(s, new THREE.ConeGeometry(0.045, 0.16, 8), solidMat(s, '#C62828', { metal: 0.5, rough: 0.4 }), [0, 0.08, 0], rocket);
    prop(s, new THREE.CylinderGeometry(0.04, 0.04, 0.14, 8), s.fx.track(steel.clone()), [0, -0.06, 0], rocket);
    rocket.visible = false;
    const rocketKit = parts(s, rocket);
    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Group();
      rocket.add(fin);
      fin.rotation.y = Math.PI * i / 2;
      rocketKit.cut('*#A14545', [0.052, -0.095, 0], [[0.034, -0.059], [0.089, -0.128], [0.089, -0.158], [0.015, -0.128]], 0.009, fin);
      fin.scale.x = 0.42;
      s.tl.to(fin.scale, { x: 1.07, duration: 0.053 }, 0.192);
    }
    const flame = rocketKit.rod('+#FF832C', [0, -0.137, 0], [0, -0.398, 0], 0.046, 0);
    rocketKit.rod('+#FFEAB6', [0, -0.113, 0], [0, -0.261, 0], 0.039, 0);
    s.tl.to(flame.scale, { y: 1.314, duration: 0.038, ease: 'sine.inOut', repeat: 5, yoyo: true }, 0.16);
    rocket.scale.setScalar(1.47);
    const boom = s.p(0.994, 0.964, -0.914);
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.16, () => {
      const p = worldOf(muzzle);
      rocket.position.copy(p);
      rocket.visible = true;
      rocket.quaternion.setFromUnitVectors(V(0, 1, 0), boom.clone().sub(p).normalize());
      stop = s.fx.trail(rocket, { color: '#BFC6D0', width: 0.07, length: 18, intensity: 1.2 });
      smoke(s, p, { count: 6, color: ['#C8C8C8', '#8C8C8C'], size: [0.15, 0.25], opacity: [0.25, 0.4] });
      s.fx.sphere(p, { color: '#FFC870', radius: 0.12, duration: 0.12, mode: 'energy', intensity: 3 });
    });
    s.tl.to(arm.position, { x: -0.089, duration: 0.056, yoyo: true, repeat: 1 }, 0.16);
    s.tl.to(arm.rotation, { z: s.fit(0.637, 0.856), duration: 0.065, ease: 'power2.out' }, 0.16);
    s.tl.to(arm.rotation, { z: s.fit(0.261, 0.371), y: s.fit(-0.334, 0.399), duration: 0.444, ease: 'elastic.out(1,0.64)' }, 0.225);
    s.at(0.16, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.7 }));
    s.tl.to(rocket.position, { x: boom.x, y: boom.y, z: boom.z, duration: 0.24, ease: 'power1.in' }, 0.16);
    s.at(0.4, () => {
      stop?.(0.2);
      rocket.visible = false;
      s.fx.sphere(boom, { color: '#FFB347', radius: 0.6, duration: 0.4, mode: 'energy', intensity: 2.6 });
      sparks(s, boom, { count: 26, color: ['#FFE6B0', '#FF7A3C'], speed: [3, 6] });
      smoke(s, boom, { count: 10, color: ['#4A4440', '#2E2A28'], spread: 0.4, opacity: [0.3, 0.45] });
      s.fx.light(boom, { color: '#FF9A3C', intensity: 12.36, duration: 0.329, distance: 5 });
      s.fx.shake(0.2);
      s.fx.sfx('mythic_explosion', { volume: 0.4, rate: 1.2 });
    });
    s.drop(rocket, 0.45, 0.02);
    s.drop(root, 0.8, 0.2);
    const receipt = stage(s, 0.993, 1.377, 0.188);
    const sheet = drape(s.ctx, s.tl, 46, 111, s.fit(0.907, 0.684), s.fit(0.563, 0.484), drawIOU, -0.27, 1);
    receipt.add(sheet);
    sheet.rotation.set(1.726, -0.256, -0.592);
    popIn(s, receipt, 0.439, 0.122);
    s.tl.to(sheet.rotation, { x: -0.133, y: 0.163, z: 0.318, duration: 0.214, ease: 'power2.out' }, 0.479);
    s.tl.to(sheet.rotation, { z: -0.18, x: -0.029, duration: 0.287, ease: 'sine.inOut' }, 0.718);
    const lo = s.p(s.fit(1.112, 0.936), 0.348, 0.214);
    s.tl.to(receipt.position, { x: lo.x, y: lo.y, z: lo.z, duration: 0.482, ease: 'sine.out' }, 0.471);
    s.drop(receipt, 0.916, 0.166);
  },
  // King K. Rool — fake end credits roll above the slab ("THE END")... then he springs back and his crown boomerangs around the pedestal.
  'king-k-rool': (s) => {
    const cr = sprite(s, { draw: drawCredits, w: 1.5, aspect: 0.42, px: 512, at: s.p(0, 0.6, 0.28), blend: 'alpha', opacity: 0 });
    s.tl.to(cr.mat, { opacity: 1, duration: 0.15 }, 0);
    const up = s.p(0, 1.15, 0.28);
    s.tl.to(cr.obj.position, { x: up.x, y: up.y, z: up.z, duration: 0.36, ease: 'none' }, 0);
    s.at(0, () => s.fx.sfx('rarity_rare', { volume: 0.22, rate: 0.75 }));
    s.tl.to(cr.mesh.rotation, { z: -0.5, duration: 0.18, ease: 'power2.in' }, 0.36);
    const fall = s.p(1.75, -0.48, 0.11);
    s.tl.to(cr.obj.position, { x: fall.x, y: fall.y, z: fall.z, duration: 0.25, ease: 'power2.in' }, 0.36);
    s.drop(cr.obj, 0.5, 0.12);
    // The pirate barrel pokes in during the fake ending. It fires the
    // black shot through the credits and recoils as the king jumps up.
    const { root: gun, arm: barrel } = pivot(s, s.fit(-1.248, -0.93), -0.179, 0.126);
    const brass = parts(s, barrel);
    const gilt = '*#E3AC38', oak = '*#8B5032';
    brass.cut(oak, [-0.193, -0.058, 0], [[-0.418, 0.108], [0.026, 0.039], [0.006, -0.111], [-0.236, -0.105], [-0.369, -0.229]], 0.121);
    brass.rod(gilt, [-0.399, 0.071, 0], [-0.348, -0.22, 0], 0.053, 0.044);
    brass.ring(gilt, [-0.123, -0.131, 0], 0.071, 0.019);
    brass.rod('*#B3771E', [-0.16, 0.021, 0], [0.227, 0.021, 0], 0.107, 0.123);
    brass.rod(gilt, [0.191, 0.021, 0], [0.393, 0.021, 0], 0.092, 0.196);
    brass.rod('#201D22', [0.391, 0.021, 0], [0.4, 0.021, 0], 0.17);
    for (const [x, r] of [[-0.14, 0.114], [0.142, 0.112], [0.403, 0.19]] as const) {
      brass.ring(gilt, [x, 0.021, 0], r, 0.023).rotation.y = Math.PI / 2;
    }
    brass.ball('*#DF2F3A', [-0.054, 0.026, 0.096], [0.041, 0.041, 0.026]);
    barrel.rotation.set(0, -0.458, 1.197, 'ZYX');
    const scale = s.fit(1.175, 0.897);
    popIn(s, gun, 0.048, 0.183, scale, 'power2.out');
    s.tl.to(barrel.rotation, { z: 0.829, y: -0.099, duration: 0.209, ease: 'power2.inOut' }, 0.049);
    s.tl.to(barrel.position, { x: -0.146, y: -0.137, duration: 0.05, ease: 'power2.out' }, 0.255);
    s.tl.to(barrel.rotation, { z: 1.57, duration: 0.181, ease: 'sine.out' }, 0.255);
    const ball = stage(s, 0, 0);
    const round = parts(s, ball);
    round.ball('*#29232E', [0, 0, 0], [0.148, 0.148, 0.148]);
    round.ball('*#CED9F2', [-0.054, 0.068, 0.104], [0.033, 0.021, 0.024]);
    ball.visible = false;
    const start = s.p(s.fit(-1.248, -0.93) + 0.255 * scale, -0.179 + 0.316 * scale, 0.162);
    fly(s, ball, { from: start, to: s.p(0.457, 1.139, 0.382), t: 0.251, dur: 0.112, ease: 'none' });
    fly(s, ball, { from: s.p(0.457, 1.139, 0.382), to: s.p(2.143, 1.857, 0.442), t: 0.363, dur: 0.138, ease: 'none' });
    s.at(0.253, () => {
      smoke(s, start, { count: 8, size: [0.125, 0.229], opacity: [0.24, 0.362], color: ['#BFAB8C', '#DDC5A3'], spread: 0.081 });
      glint(s, start, { color: '#FFD890', size: 0.381 });
    });
    s.at(0.363, () => flakes(s, ball.position, { shape: 'square', count: 16, speed: [1.745, 3.254], gravity: 3.417, spread: 0.146, size: [0.03, 0.076], color: ['#252C21', '#E3CB78', '#51271A'] }));
    s.drop(ball, 0.417, 0.091);
    s.drop(gun, 0.405, 0.154);
    const gold = solidMat(s, '#E2B23A', { metal: 0.9, rough: 0.25, emissive: '#B71C1C', emissiveIntensity: 0.15 });
    const crown = s.fx.add(new THREE.Group());
    prop(s, new THREE.CylinderGeometry(0.13, 0.12, 0.09, 16, 1, true), gold, undefined, crown);
    const spike = new THREE.ConeGeometry(0.03, 0.09, 4);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      prop(s, spike, gold, [Math.cos(a) * 0.125, 0.085, Math.sin(a) * 0.125], crown);
    }
    const ruby = glowMat(s, '#FF3B3B', { intensity: 2.4 });
    prop(s, new THREE.SphereGeometry(0.025, 8, 6), ruby.material, [0, 0, 0.13], crown);
    crown.scale.setScalar(2.377);
    const jewels = parts(s, crown);
    for (const y of [-0.046, 0.037]) jewels.ring('#F6C131', [0, y, 0], 0.126, 0.013).rotation.x = Math.PI / 2;
    for (let k = 1; k < 6; k++) jewels.ball('#C71F2E', [0.129 * Math.sin(TAU * k / 6), 0, 0.129 * Math.cos(TAU * k / 6)], [0.021, 0.023, 0.021]);
    crown.visible = false;
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.38, () => {
      crown.visible = true;
      stop = s.fx.trail(crown, { color: '#FFD76A', width: 0.08, length: 14, intensity: 1.8 });
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.9 });
    });
    orbit(s, [crown], { t: 0.38, dur: 0.5, radius: [0.81, s.fit(1.29, 1.034)], speed: 13, center: s.p(0, -0.45, -0.013), axisA: s.right, axisB: s.toCam, squash: 0.8, phase: -1.2 });
    s.tl.to(crown.rotation, { y: 18, duration: 0.5, ease: 'none' }, 0.38);
    s.at(0.88, () => {
      stop?.(0.2);
      glint(s, crown.position, { color: '#FFF4C0', size: 0.35 });
    });
    // The last bounce sits on the actual top edge as the slab settles.
    const crownSeat = s.p(0, 0.924, 0.014);
    s.tl.to(crown.position, { x: crownSeat.x, y: crownSeat.y, z: crownSeat.z, duration: 0.129, ease: 'power2.out' }, 0.88);
    s.tl.to(crown.rotation, { z: -0.094, y: 18.862, duration: 0.161, ease: 'power2.out' }, 0.88);
    s.drop(crown, 1.024, 0.12);
  },

  // Godfrey — the axe is flung aside, the lion shrugged off: HOARAH LOUX, WARRIOR! and an Earthshaker stomp cracks the floor in gold.
  godfrey: (s) => {
    const axe = miniature(s, s.p(s.fit(-0.967, -0.769), 0.058, 0.042));
    const brass = '*#BD945B';
    axe.rod('#534033', [0, -0.841, 0], [0, 0.74, 0], 0.046, 0.055);
    axe.rod(brass, [0, -0.873, 0], [0, -0.686, 0], 0.063, 0.072);
    axe.rod(brass, [0, 0.198, 0], [0, 0.869, 0], 0.056, 0.071);
    for (let j = 0; j < 5; j++) axe.ring('*#AA8042', [0, -0.541 + j * 0.128, 0], 0.046, 0.011).rotation.x = 1.571;
    axe.cut('*#857458', [-0.217, 0.497, 0], [[0, 0.62], [-0.231, 0.749], [-0.426, 0.926], [-0.508, 0.688],
      [-0.521, 0.351], [-0.41, 0.159], [-0.262, 0.069], [-0.21, 0.272], [0, 0.358]], 0.086);
    axe.cut('*#B19863', [0.147, 0.591, 0], [[0, 0.273], [0.226, 0.421], [0.131, 0.466], [0.289, 0.613], [0.101, 0.666], [0.144, 0.719], [0, 0.64]], 0.079);
    axe.ring(brass, [-0.089, 0.501, 0.037], 0.121, 0.023);
    axe.ring(brass, [-0.214, 0.501, 0.037], 0.121, 0.023);
    axe.ring(brass, [-0.155, 0.384, 0.043], 0.118, 0.022);
    axe.rod('*#E4D6BA', [-0.491, 0.707, 0.048], [-0.513, 0.369, 0.042], 0.018, 0.028);
    axe.rod('*#E4D6BA', [-0.513, 0.369, 0.042], [-0.276, 0.073, 0.042], 0.026, 0.006);
    const grip = hand(s, axe.pivot, '#AA795C');
    grip.root.position.set(-0.026, -0.193, -0.087);
    grip.root.rotation.z = -1.571;
    axe.rod('#815741', [0.036, -0.197, 0], [0.284, -0.308, -0.176], 0.121, 0.165, grip.root);
    grip.pose(0.916, 0.021, 0.904);
    axe.show(0, 0.361, 0.106);
    const letGo = { t: 0 };
    s.tl.to(letGo, { t: 1, duration: 0.091, ease: 'power1.inOut', onUpdate: () => grip.pose(0.916 - 0.895 * letGo.t, 0.021 + 0.198 * letGo.t, 0.904 - 0.647 * letGo.t) }, 0.111);
    s.tl.to(grip.root.position, { x: -0.372, y: -0.456, z: -0.452, duration: 0.181 }, 0.162);
    s.tl.to(grip.root.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.109 }, 0.168);
    s.tl.to(axe.pivot.rotation, { z: -0.393, duration: 0.099, ease: 'sine.inOut' }, 0.045);
    s.tl.to(axe.pivot.rotation, { z: 3.771, x: -0.426, duration: 0.303, ease: 'power1.in' }, 0.144);
    s.tl.to(axe.pivot.position, { x: -1.377, y: 1.169, z: -0.739, duration: 0.297, ease: 'power1.in' }, 0.162);
    const spot = ground(s, 0.186, 0.562, 0.008);
    const foot = miniature(s, spot);
    foot.carrier.rotation.set(0, Math.atan2(s.toCam.x, s.toCam.z) - 0.294, 0);
    const skin = '#AB745B';
    foot.ball(skin, [0, 0.111, -0.077], [0.169, 0.113, 0.171]);
    foot.ball(skin, [-0.029, 0.127, 0.094], [0.185, 0.088, 0.237]).rotation.x = 0.182;
    foot.ball(skin, [-0.013, 0.089, 0.227], [0.223, 0.089, 0.132]);
    for (let j = 0; j < 5; j++) {
      const px = -0.169 + j * 0.087;
      const z = 0.369 - 0.027 * j;
      const w = 0.059 - j * 0.005;
      foot.ball(skin, [px, w, z], [w, w, w * 1.45]);
      foot.ball('#CC9578', [px, 1.84 * w, z + w * 0.51], [w * 0.641, 0.011, w * 0.64]);
    }
    foot.rod(skin, [0, 0.136, -0.063], [0.31, 0.994, -0.268], 0.123, 0.207);
    for (let j = 0; j < 7; j++) {
      const r = 0.137 + 0.007 * j;
      const a = 0.044 + j * 0.028;
      foot.rod(j % 3 ? '#897260' : '#61544C', [a, 0.264 + j * 0.079, -0.086 - j * 0.02], [a + 0.023, 0.339 + j * 0.079, -0.1 - j * 0.02], r, r + 0.009);
    }
    foot.rod('*#946C3F', [0.226, 0.79, -0.211], [0.253, 0.904, -0.23], 0.221, 0.232);
    foot.show(0.12, 0.73, 0.141);
    foot.pivot.position.set(0.809, 0.031, -0.362);
    foot.pivot.rotation.set(0.101, 0.436, 0);
    s.tl.to(foot.pivot.position, { x: 0.483, y: 0.889, z: -0.086, duration: 0.204, ease: 'power2.out' }, 0.172);
    s.tl.to(foot.pivot.rotation, { x: -0.569, y: -0.531, duration: 0.176 }, 0.188);
    s.tl.to(foot.pivot.position, { x: 0, y: 0, z: 0, duration: 0.154, ease: 'power3.in' }, 0.376);
    s.tl.to(foot.pivot.rotation, { x: 0, y: 0, duration: 0.121, ease: 'power2.in' }, 0.409);
    s.tl.to(foot.pivot.position, { x: 0.477, y: 0.326, z: -0.319, duration: 0.249, ease: 'power2.in' }, 0.669);
    const fault = miniature(s, spot);
    fault.carrier.rotation.copy(foot.carrier.rotation);
    for (let i = 0; i < 16; i++) {
      const a = i * TAU / 16;
      const rock = fault.part(new THREE.DodecahedronGeometry(0.153, 0), i % 2 ? '#64564F' : '#473D3B', [0, 0, 0]);
      const r = 0.39 + 0.173 * (i % 3);
      rock.position.set(Math.cos(a) * r, -0.099, Math.sin(a) * r);
      rock.scale.set(0.717, 0.001, 0.918);
      rock.rotation.set(0.411 * Math.sin(a), a, -0.151);
      const t = 0.482 + 0.136 * r;
      const h = 0.071 + 0.054 * (i % 4);
      s.tl.to(rock.position, { y: h, duration: 0.124, ease: 'power2.out', repeat: 1, yoyo: true }, t);
      s.tl.to(rock.scale, { y: 1.8, duration: 0.169, ease: 'power2.out', repeat: 1, yoyo: true }, t);
    }
    fault.show(0.52, 0.823, 0.045);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.32, rate: 0.6 }));
    word(s, 'HOARAH LOUX, WARRIOR!', { t: 0.22, fill: '#F2D27A', stroke: '#3A2414', halo: '#D9A93A', w: 1.9, aspect: 0.16, where: 'above', hold: 0.42 });
    const F = spot;
    s.at(0.53, () => {
      s.fx.shockwave(F, { facing: 'y', radius: 2.6, color: '#FFD36B', duration: 0.5, thickness: 0.12, intensity: 3 });
      for (const [x, z] of [[-0.6, 0.3], [0.6, 0.3], [0, 0.55]] as const) s.fx.crack(ground(s, x, z, 0.004), { color: '#FFC94A', radius: 0.45, duration: 0.7, intensity: 2, scale: 3 });
      shards(s, F, { count: 22, color: ['#6B5F55', '#9A8E80', '#D9A93A'], speed: [1.5, 3.5], size: [0.03, 0.07] });
      embers(s, F, { count: 26, color: ['#FFE3A0', '#D9A93A'], spread: 0.9, rise: [0.6, 1.8] });
      s.fx.shake(0.25);
      s.fx.hitStop(0.05);
      s.fx.shock(F, { strength: 0.035, radius: 0.6, duration: 0.45 });
      s.fx.light(s.p(0, -0.5, 0.4), { color: '#FFC94A', intensity: 9.75, duration: 0.5, distance: 5 });
      s.fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.8 });
    });
  },

  // Baldur — Freya's ward of runes rings him, untouchable... until a mistletoe dart flies in and the spell shatters: he finally feels it.
  baldur: (s) => {
    const ward = sprite(s, { draw: drawWard, w: 2.1, px: 512, at: s.p(0, 0.05, -0.2), blend: 'add', opacity: 0 });
    s.tl.to(ward.mat, { opacity: 0.8, duration: 0.16 }, 0);
    s.tl.to(ward.mesh.rotation, { z: -1.4, duration: 0.5, ease: 'none' }, 0);
    const hit = s.p(-0.783, 0.38, 0.119);
    const dart = stage(s, -1.32, 0.513, 0.271);
    const herb = parts(s, dart);
    const wood = '#887044', green = '#8FAA44';
    herb.rod(wood, [-0.621, 0, 0], [0, 0, 0], 0.027, 0.002);
    herb.rod('#CCD178', [-0.182, 0, 0], [-0.018, 0, 0], 0.027, 0.004);
    // Opposite leaves in pairs with pearl-coloured berries at the forks.
    for (let j = 0; j < 3; j++) {
      const pair = new THREE.Group();
      pair.position.x = -0.164 - j * 0.144;
      pair.rotation.x = j * 1.248;
      dart.add(pair);
      for (const d of [-1, 1]) {
        herb.rod(green, [0, 0, 0], [-0.137, d * 0.076, 0], 0.014, 0.011, pair);
        const leaf = herb.ball(j % 2 ? '#749936' : '#A4BE57', [-0.177, 0.13 * d, 0], [0.151, 0.054, 0.026], pair);
        leaf.rotation.z = -d * (0.685 + j * 0.114);
        herb.rod('#D2E59D', [-0.078, d * 0.053, 0.023], [-0.289, 0.217 * d, 0.022], 0.007, 0.002, pair);
        herb.ball('#F6F5C9', [-0.034, 0.051 * d, 0.038], [0.047, 0.046, 0.044], pair);
        herb.ball('#796A50', [-0.048, 0.065 * d, 0.077], [0.009, 0.008, 0.007], pair);
      }
      s.tl.to(pair.rotation, { x: pair.rotation.x + 0.318, y: 0.121, duration: 0.272, ease: 'elastic.out(1,0.44)' }, 0.416);
    }
    const fit = s.fit(1.121, 0.748);
    dart.rotation.z = -0.478;
    dart.scale.setScalar(fit);
    fly(s, dart, { from: s.p(s.fit(-1.833, -1.264), 0.953, 0.211), to: hit, t: 0.171, dur: 0.229, ease: 'power1.in' });
    s.tl.to(dart.rotation, { z: -0.098, duration: 0.19, ease: 'elastic.out(1,0.418)' }, 0.401);
    s.tl.to(dart.rotation, { z: 2.67, duration: 0.385, ease: 'power1.in' }, 0.577);
    const sink = s.p(-0.754, -0.937, 0.233);
    s.tl.to(dart.position, { x: sink.x, y: sink.y, z: sink.z, duration: 0.374, ease: 'power2.in' }, 0.576);
    const circle = stage(s, 0, 0.05, -0.179);
    const fragments = parts(s, circle);
    const seal = new THREE.TorusGeometry(0.894, 0.023, 7, 12, 0.489);
    const rune = new THREE.TorusGeometry(0.748, 0.01, 7, 12, 0.488);
    const rim = glowMat(s, '#C1F199', { intensity: 1.653 }).material;
    for (let j = 0; j < 12; j++) {
      const a = 2.468 + TAU * j / 12;
      const sector = new THREE.Group();
      circle.add(sector);
      sector.position.set(0.798 * Math.cos(a + 0.247), 0.798 * Math.sin(a + 0.247), 0);
      sector.rotation.z = a;
      const piece = new THREE.Group();
      piece.position.set(-0.774, -0.194, 0);
      sector.add(piece);
      fragments.part(seal, '*#739465', [0, 0, 0], piece);
      fragments.part(rune, rim, [0, 0, 0], piece);
      fragments.rod('*#BCEA8A', [0.735, 0.053, 0], [0.897, 0.076, 0], 0.014, 0.009, piece);
      popIn(s, sector, 0.314 + j * 0.005, 0.062, 1, 'power1.in');
      const delay = 0.401 + 0.016 * Math.min(j, 12 - j);
      s.tl.to(sector.position, { x: 1.503 * Math.cos(a + 0.247), y: 1.379 * Math.sin(a + 0.247) - 0.468, z: j % 3 * 0.216, duration: 0.319, ease: 'power1.out' }, delay);
      s.tl.to(sector.rotation, { x: j * 0.759, z: j % 2 ? a - 3 : a + 3, duration: 0.355, ease: 'power1.out' }, delay);
    }
    s.drop(circle, 0.589, 0.214);
    s.at(0.22, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.4 }));
    s.at(0.4, () => {
      shards(s, hit, { count: 36, color: ['#D8F5B8', '#9FE07A', '#FFFFFF'], speed: [1.5, 4], size: [0.04, 0.08] });
      s.fx.sphere(s.center, { color: '#FF3B3B', radius: 1.14, duration: 0.27, mode: 'shell', intensity: 1.6 });
      glint(s, hit, { size: 0.5 });
      s.fx.flash('#FFD0D0', 0.15, 0.25);
      s.fx.shake(0.16);
      s.fx.light(s.p(-0.88, 0.19, -0.21), { color: '#FF6A5A', intensity: 14, duration: 0.35 });
      s.fx.sfx('mythic_glass', { volume: 0.42, rate: 0.95 });
    });
    s.tl.set(ward.mat, { opacity: 0 }, 0.4);
    s.drop(ward.obj, 0.42, 0.02);
    s.drop(dart, 0.793, 0.152);
  },

  // King Dedede — the royal mallet swings over his head and slams the floor: a bounce, a ring and Dream Land stars everywhere.
  'king-dedede': (s) => {
    const { root, arm } = pivot(s, 0.58, -0.44, -0.15);
    const wood = solidMat(s, '#B07A42', { metal: 0.05, rough: 0.6 });
    const band = solidMat(s, '#FBC02D', { metal: 0.85, rough: 0.3 });
    prop(s, new THREE.CylinderGeometry(0.025, 0.03, 0.85, 8).translate(0, 0.425, 0), wood, undefined, arm);
    const head = new THREE.Group();
    head.position.set(0, 0.9, 0);
    arm.add(head);
    prop(s, new THREE.CylinderGeometry(0.15, 0.15, 0.36, 16), wood, undefined, head).rotation.z = Math.PI / 2;
    for (const x of [-0.16, 0.16]) prop(s, new THREE.CylinderGeometry(0.155, 0.155, 0.04, 16), band, [x, 0, 0], head).rotation.z = Math.PI / 2;
    const hammer = parts(s, head);
    const badge = shapeGeo(starShape(0.111, 0.052), 0.019, 0.004);
    for (const side of [-1, 1]) {
      hammer.rod('#AC2B2C', [0.18 * side, 0, 0], [0.201 * side, 0, 0], 0.141);
      hammer.part(badge, '#FFC542', [0.204 * side, 0, 0]).rotation.y = side * Math.PI / 2;
    }
    hammer.ring('#D3A04A', [0, 0, 0.122], 0.094, 0.014);
    hammer.part(badge, '#FFDD52', [0, 0, 0.132]);
    head.scale.setScalar(1.65);
    arm.rotation.z = 1.07;
    popIn(s, root, 0, 0.12);
    s.tl.to(arm.rotation, { z: 0.36, y: 0.16, duration: 0.14, ease: 'power1.out' }, 0.04);
    s.tl.to(arm.rotation, { z: -2.02, y: 0.6, duration: 0.18, ease: 'power3.in' }, 0.18);
    s.at(0.18, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.65 }));
    s.at(0.36, () => {
      const p = worldOf(head);
      s.fx.shockwave(V(p.x, s.disc.y + 0.01, p.z), { facing: 'y', radius: 1.3, color: '#FFE36B', duration: 0.4, thickness: 0.08, intensity: 2.6 });
      flakes(s, p, { count: 18, shape: 'star', color: ['#FFE36B', '#FFF6C0', '#FF9AC8'], speed: [1.5, 3.2], cone: 1.0, gravity: 3, spread: 0.1, size: [0.06, 0.1], blend: 'add', life: [0.6, 1.0] });
      smoke(s, p, { count: 5, color: ['#E8E0D0', '#C8C0B0'], size: [0.14, 0.24], opacity: [0.2, 0.3] });
      s.fx.shake(0.22);
      s.fx.hitStop(0.04);
      s.fx.light(p, { color: '#FFE36B', intensity: 3.2, duration: 0.3 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.7 });
    });
    s.tl.to(arm.rotation, { z: -1.23, duration: 0.12, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.36);
    const starMat = solidMat(s, '#FFD84A', { metal: 0.6, rough: 0.3, emissive: '#FBC02D', emissiveIntensity: 0.7 });
    const starGeo = shapeGeo(starShape(0.11, 0.05), 0.03, 0.008);
    [-1, 0, 1].forEach((k, i) => {
      const st = prop(s, starGeo, starMat);
      st.visible = false;
      fly(s, st, { from: s.p(1.33, -0.78, 0.08), to: s.p(1.1 + k * 0.55, 0.1 - Math.abs(k) * 0.3, 0.3), t: 0.38 + i * 0.03, dur: 0.4, arc: 0.35, ease: 'power1.out', spin: [0, 6, 10] });
      s.drop(st, 0.9, 0.15);
    });
    s.drop(root, 0.85, 0.2);
  },

  // Vi — two hextech gauntlets clap together above her head with a clang, then Vault Breaker: a pink hex-shock and her "VI".
  vi: (s) => {
    const plate = solidMat(s, '#6E6A78', { metal: 0.85, rough: 0.3, emissive: '#E0457B', emissiveIntensity: 0.2 });
    const core = glowMat(s, '#FF7AB0', { intensity: 1.67 });
    const fists = [-1, 1].map((sx) => {
      const g = stage(s, sx * 1.13, 1.14, 0.057);
      prop(s, new THREE.BoxGeometry(0.3, 0.26, 0.24), plate, undefined, g);
      prop(s, new THREE.BoxGeometry(0.08, 0.28, 0.26), plate, [-sx * 0.15, 0, 0], g);
      const c = prop(s, new THREE.CylinderGeometry(0.06, 0.06, 0.02, 6), core.material, [0, 0, 0.125], g);
      c.rotation.x = Math.PI / 2;
      const forge = parts(s, g);
      for (let i = 0; i < 4; i++) {
        const y = 0.124 - 0.083 * i;
        forge.box('*#C58B50', [-sx * 0.215, y, 0.029], [0.089, 0.076, 0.231]);
        forge.box('#5D4345', [-sx * 0.221, y, 0.155], [0.039, 0.037, 0.022]);
      }
      forge.ring('*#D5A361', [0, 0, 0.138], 0.086, 0.021);
      forge.rod('*#B27145', [sx * 0.158, 0, 0], [sx * 0.224, 0, 0], 0.151, 0.177);
      forge.rod('*#4B435E', [sx * 0.231, 0, 0], [sx * 0.331, 0, 0], 0.159, 0.211);
      forge.box('#B56A49', [-sx * 0.076, -0.159, 0.1], [0.178, 0.078, 0.121]);
      popIn(s, g, 0, 0.12, 1.32);
      const to = s.p(sx * 0.338, 1.14, 0.058);
      s.tl.to(g.position, { x: to.x, y: to.y, z: to.z, duration: 0.14, ease: 'power3.in' }, 0.1);
      const back = s.p(sx * 0.611, 1.26, 0.12);
      s.tl.to(g.position, { x: back.x, y: back.y, z: back.z, duration: 0.2, ease: 'power2.out' }, 0.26);
      return g;
    });
    const C = s.p(0, 1.05, 0.25);
    s.at(0.24, () => {
      sparks(s, C, { count: 24, color: ['#FFD0E4', '#F5A623', '#FFFFFF'], speed: [2.5, 5.5] });
      glint(s, C, { size: 0.5 });
      s.fx.light(C, { color: '#FF7AB0', intensity: 4.5, duration: 0.25 });
      s.fx.shake(0.12);
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.1 });
    });
    s.at(0.46, () => {
      s.fx.shockwave(s.p(0, 0.2, 0), { facing: 'camera', radius: 2.4, color: '#FF7AB0', duration: 0.45, thickness: 0.08, intensity: 1.81 });
      s.fx.shock(s.center, { strength: 0.03, radius: 0.6, duration: 0.4 });
      s.fx.burst({ count: 16, at: s.p(0, 0.2, 0.1), spread: 0.3, velocity: { radial: [2, 4] }, life: [0.3, 0.6], size: [0.05, 0.08], color: ['#FF7AB0', '#F5A623'], gravity: 0, drag: 2, shape: 'ring', intensity: [2, 3] });
      s.fx.shake(0.2);
      s.fx.fov(2);
      s.fx.sfx('mythic_punch', { volume: 0.4, rate: 1.1 });
    });
    for (const g of fists) s.drop(g, 0.62, 0.15);
    word(s, 'VI', { t: 0.5, fill: '#FF7AB0', stroke: '#2A1020', halo: '#E0457B', w: 0.7, aspect: 0.5, at: s.p(-0.88, 0.6, 0.2), hold: 0.4 });
  },

  // Chris Redfield — a boulder rolls in hot from the volcano; one punch and it's rubble and magma sparks.
  'chris-redfield': (s) => {
    const rockMat = solidMat(s, '#5A524A', { metal: 0.05, rough: 0.9, emissive: '#FF5A1F', emissiveIntensity: 0.18 });
    const rock = s.fx.add(new THREE.Group());
    rock.position.copy(s.p(s.fit(2.2, 1.77), -0.347, 0));
    const basalt = new THREE.IcosahedronGeometry(0.457, 1);
    const pos = basalt.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const n = 1 + Math.sin(x * 29 + y * 17) * 0.117 + 0.056 * Math.cos(z * 51);
      pos.setXYZ(i, x * n, y * n, z * n);
    }
    // Each group of four subdivision faces belongs to one of the
    // original twenty triangles. Keep the outside intact, then expose
    // their heated inner sides as the fist knocks the wedges apart.
    const fragments = parts(s, rock);
    const magma = solidMat(s, '#783726', { metal: 0.073, rough: 0.72, emissive: '#F94F14', emissiveIntensity: 0.114 });
    const spin = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.6, 0, 3.5));
    const inv = spin.clone().invert();
    for (let i = 0; i < pos.count; i += 12) {
      const centre = V();
      const vertices = Array.from({ length: 12 }, (_, j) => {
        const p = V().fromBufferAttribute(pos, i + j);
        centre.add(p);
        return p;
      });
      centre.multiplyScalar(0.0625);
      const piece = new THREE.Group();
      piece.position.copy(centre);
      rock.add(piece);
      const front: number[] = [];
      const sides: number[] = [];
      const boundary = new Map<string, [THREE.Vector3, THREE.Vector3]>();
      for (let j = 0; j < vertices.length; j++) {
        const a = vertices[j]!;
        const b = vertices[j % 3 === 2 ? j - 2 : j + 1]!;
        front.push(...a.clone().sub(centre).toArray());
        const l = a.toArray().map(n => n.toFixed(5)).join(',');
        const r = b.toArray().map(n => n.toFixed(5)).join(',');
        const key = l < r ? l + '/' + r : r + '/' + l;
        if (boundary.has(key)) boundary.delete(key);
        else boundary.set(key, [a, b]);
      }
      for (const [a, b] of boundary.values()) {
        sides.push(...b.clone().sub(centre).toArray(), ...a.clone().sub(centre).toArray(), ...centre.clone().negate().toArray());
      }
      for (const array of [front, sides]) {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(array, 3));
        geometry.computeVertexNormals();
        const face = fragments.part(geometry, array === front ? rockMat : magma, [0, 0, 0], piece);
        if (array === sides) {
          face.visible = false;
          s.at(0.364, () => { face.visible = true; });
        }
      }
      const n = centre.clone().normalize().applyQuaternion(spin);
      const kick = V().addScaledVector(s.right, 1.493 + n.dot(s.right) * 2.219)
        .addScaledVector(s.toCam, n.dot(s.toCam) * 2.292).setY(1.937 + n.y * 1.833);
      kick.applyQuaternion(inv);
      const down = V(0, -6.385, 0).applyQuaternion(inv);
      const state = { t: 0 };
      const turn = 0.462 + (i % 7) * 0.638;
      s.tl.to(state, { t: 0.566, duration: 0.566, ease: 'none', onUpdate() {
        const t = state.t;
        piece.position.copy(centre).addScaledVector(kick, t).addScaledVector(down, t * t);
        piece.rotation.set(t * turn, t * 9 * n.z, -t * 7.72 * n.x);
        piece.scale.setScalar(Math.max(0.071, 1 - t * 2.238));
      } }, 0.37 + 0.018 * (n.dot(s.right) + 1));
    }
    basalt.dispose();
    const stop = s.p(s.fit(1.09, 0.966), -0.36, 0.003);
    s.tl.to(rock.position, { x: stop.x, y: stop.y, z: stop.z, duration: 0.3, ease: 'power2.out' }, 0);
    s.tl.to(rock.rotation, { z: 3.5, x: 0.6, duration: 0.3, ease: 'power2.out' }, 0);
    s.at(0, () => s.fx.sfx('mythic_rumble', { volume: 0.32, rate: 1.2 }));
    const wrist = stage(s, 0.103, -0.727, 0.316);
    const fist = hand(s, wrist, '#464333');
    const glove = parts(s, fist.root);
    fist.root.rotation.set(0.662, -0.253, -1.289, 'ZXY');
    fist.pose(0.979, 0.014, 0.963);
    glove.box('*#2B2B27', [0, -0.173, 0], [0.226, 0.071, 0.174]);
    glove.box('*#B5A68B', [-0.038, -0.176, 0.088], [0.083, 0.064, 0.021]);
    glove.rod('#AD795C', [0, -0.366, -0.019], [0, -0.194, -0.013], 0.13, 0.105);
    for (let i = 0; i < 4; i++) {
      const joint = fist.fingers[i]!.base;
      glove.ball('*#989172', [0, 0.021, -0.02], [0.033, 0.061, 0.024], joint);
      glove.ball('#DBA477', [0, 0.059, 0.005], [0.036, 0.072, 0.034], fist.fingers[i]!.joints[1]!);
    }
    const contact = s.p(s.fit(0.663, 0.59), -0.352, 0.308);
    const extent = s.p(s.fit(1.014, 0.839), -0.269, 0.251);
    popIn(s, wrist, 0.206, 0.129, s.fit(1.456, 1.234), 'power2.out');
    s.tl.to(wrist.position, { x: contact.x, y: contact.y, z: contact.z, duration: 0.118, ease: 'power3.in' }, 0.252);
    s.tl.to(wrist.position, { x: extent.x, y: extent.y, z: extent.z, duration: 0.153, ease: 'power3.out' }, 0.37);
    s.tl.to(fist.root.rotation, { z: -1.315, x: 0.244, y: 1.34, duration: 0.313, ease: 'power2.inOut' }, 0.347);
    s.tl.to(magma, { emissiveIntensity: 2.377, duration: 0.042, ease: 'power2.out' }, 0.362);
    s.tl.to(magma, { emissiveIntensity: 0.23, duration: 0.348, ease: 'sine.inOut' }, 0.412);
    s.at(0.37, () => {
      shards(s, stop, { count: 34, color: ['#5A524A', '#7A7068', '#3A342E'], speed: [1.5, 4], size: [0.05, 0.11] });
      embers(s, stop, { count: 22, color: ['#FFB067', '#FF5A1F'], spread: 0.25, rise: [0.6, 2] });
      sparks(s, stop, { count: 18, color: ['#FFE0A0', '#FF7A3C'], dir: s.right, cone: 1.0, speed: [3, 6] });
      s.fx.sphere(stop, { color: '#FF8A3D', radius: 0.32, duration: 0.2, mode: 'energy', intensity: 2.6 });
      s.fx.shake(0.22);
      s.fx.hitStop(0.05);
      s.fx.light(stop, { color: '#FF7A3C', intensity: 8, duration: 0.4 });
      s.fx.sfx('mythic_punch', { volume: 0.42, rate: 0.95 });
    });
    s.drop(rock, 0.647, 0.186);
    s.drop(wrist, 0.687, 0.172);
  },

  // Knuckles — the Master Emerald rises glowing behind the guardian, then his spiked glove drives an uppercut through the frame.
  knuckles: (s) => {
    const g = stage(s, 0, -0.3, -0.75);
    const em = solidMat(s, '#2EE07A', { metal: 0.3, rough: 0.1, emissive: '#1BAF55', emissiveIntensity: 0.9 });
    prop(s, new THREE.CylinderGeometry(0.34, 0.34, 0.22, 8), em, undefined, g);
    prop(s, new THREE.ConeGeometry(0.34, 0.24, 8), em, [0, 0.23, 0], g);
    prop(s, new THREE.ConeGeometry(0.34, 0.24, 8), em, [0, -0.23, 0], g).rotation.x = Math.PI;
    const facets = parts(s, g);
    for (let i = 0; i < 8; i++) {
      const t = TAU * i / 8;
      const x = Math.sin(t) * 0.342, z = Math.cos(t) * 0.342;
      facets.rod('#A2FAC2', [x, 0.11, z], [0, 0.354, 0], 0.009);
      facets.rod('#299856', [x, -0.11, z], [0, -0.354, 0], 0.012);
      facets.rod('#0D794C', [x, 0.11, z], [x, -0.11, z], 0.009);
    }
    g.rotateX(0.25);
    const top = s.p(0, 1.29, -0.75);
    popIn(s, g, 0, 0.18);
    s.tl.to(g.position, { x: top.x, y: top.y, z: top.z, duration: 0.4, ease: 'power2.out' }, 0);
    s.tl.to(g.rotation, { y: '+=2.2', duration: 0.9, ease: 'power1.out' }, 0);
    s.at(0.36, () => {
      glint(s, top, { color: '#D8FFE8', size: 0.6 });
      motes(s, top, { color: ['#8CFFB8', '#2EE07A'], count: 22, spread: 0.45 });
      s.fx.light(top, { color: '#2EE07A', intensity: 7, duration: 0.5 });
      s.fx.sfx('mythic_star', { volume: 0.3, rate: 1.1 });
    });
    s.drop(g, 0.95, 0.2);
    const glove = sprite(s, { draw: drawSpikedGlove, w: 0.97, at: s.p(0.82, -1.1, 0.35), blend: 'alpha', opacity: 0 });
    s.tl.set(glove.mat, { opacity: 1 }, 0.45);
    const up = s.p(0.82, 0.55, 0.35);
    s.tl.to(glove.obj.position, { x: up.x, y: up.y, z: up.z, duration: 0.12, ease: 'power3.out' }, 0.45);
    s.at(0.5, () => {
      streaks(s, s.p(0.82, -0.2, 0.35), s.up, { count: 14, color: ['#FFFFFF', '#FF8A80'], spread: [0.15, 0.4, 0.05] });
      sparks(s, up, { count: 16, color: ['#FFFFFF', '#D32F2F'], speed: [2, 5] });
      s.fx.shake(0.18);
      s.fx.sfx('mythic_punch', { volume: 0.38, rate: 1.2 });
    });
    s.drop(glove.obj, 0.85, 0.15);
  },

  // King (Tekken) — the jaguar mask roars, then a Giant Swing whirls twice around the pedestal and lets go.
  'king-tekken': (s) => {
    emblem(s, drawJaguar, { t: 0, w: 0.62, at: s.p(-0.85, 0.75, 0.2), blend: 'alpha', hold: 0.32, drift: 1.12 });
    const o = prop(s, new THREE.SphereGeometry(0.05, 8, 6), glowMat(s, '#FFD36B', { intensity: 3 }).material);
    o.visible = false;
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.15, () => {
      o.visible = true;
      stop = s.fx.trail(o, { color: '#E8A317', width: 0.08, length: 19, intensity: 1.62 });
      s.fx.sfx('card_whoosh', { volume: 0.32, rate: 0.75 });
    });
    orbit(s, [o], { t: 0.15, dur: 0.42, radius: 1.05, speed: 30, center: s.p(0, -0.63, 0), axisA: s.right, axisB: s.toCam, squash: 0.7 });
    s.at(0.57, () => {
      stop?.(0.15);
      const p = o.position.clone();
      streaks(s, p, dir(s, 1, 0.3), { count: 12, color: ['#FFE6A0', '#FFFFFF'], spread: 0.1 });
      sparks(s, p, { count: 12, color: ['#FFE6A0', '#E8A317'] });
      s.fx.shake(0.12);
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.0 });
    });
    s.drop(o, 0.6, 0.03);
  },

  // Red Hood — the red helmet flares up, and twin pistols bark from both sides of the slab.
  'red-hood': (s) => {
    emblem(s, drawHelmet, { t: 0, w: 0.63, where: 'above', blend: 'alpha', hold: 0.55, drift: 1.08 });
    s.at(0.06, () => glint(s, s.p(0.1, 1.12, 0.1), { color: '#FFFFFF', size: 0.3 }));
    const gunMat = solidMat(s, '#5A5A64', { metal: 0.85, rough: 0.25, emissive: '#786E7B', emissiveIntensity: 0.57 });
    const guns = [-1, 1].map((sx) => {
      const { root, arm } = pivot(s, sx * 0.85, 0.05, 0.3);
      prop(s, new THREE.BoxGeometry(0.28, 0.07, 0.05), gunMat, [sx * 0.07, 0.03, 0], arm);
      prop(s, new THREE.BoxGeometry(0.07, 0.15, 0.045), gunMat, [-sx * 0.04, -0.06, 0], arm).rotation.z = sx * 0.25;
      const hardware = parts(s, arm);
      hardware.box('*#A3A6B0', [sx * 0.071, 0.064, 0], [0.28, 0.013, 0.051]);
      hardware.box('#BC242E', [sx * 0.071, 0.03, 0.027], [0.161, 0.015, 0.004]);
      hardware.box('#110E18', [-sx * 0.06, -0.035, 0.024], [0.049, 0.086, 0.005]).rotation.z = sx * 0.25;
      hardware.ring('*#AA967B', [sx * 0.018, -0.021, 0], 0.027, 0.005);
      arm.rotation.z = sx * 0.35;
      popIn(s, root, 0.12, 0.12, 2.19);
      const muzzle = new THREE.Object3D();
      muzzle.position.set(sx * 0.22, 0.03, 0);
      arm.add(muzzle);
      return { root, arm, muzzle, sx };
    });
    [0.3, 0.38, 0.5, 0.58].forEach((t, i) => {
      const gn = guns[i % 2]!;
      s.at(t, () => {
        const p = worldOf(gn.muzzle);
        const d = p.clone().sub(worldOf(gn.root)).normalize();
        s.fx.sphere(p, { color: '#FFD08A', radius: 0.08, duration: 0.08, mode: 'energy', intensity: 3.5 });
        s.fx.burst({ count: 1, at: p, velocity: { dir: d, cone: 0.02, speed: 16 }, life: 0.12, size: 0.025, color: '#FFE6A0', shape: 'spark', stretch: 0.14, drag: 0, gravity: 0, intensity: 3 });
        sparks(s, p, { count: 5, color: ['#FFF4D0', '#FFB347'], dir: d, cone: 0.5, speed: [2, 4], size: [0.012, 0.024] });
        s.fx.light(p, { color: '#FFC870', intensity: 8, duration: 0.1 });
      });
      s.tl.to(gn.arm.rotation, { z: gn.sx * 0.6, duration: 0.04, yoyo: true, repeat: 1 }, t);
    });
    s.at(0.3, () => s.fx.sfx('clash_hit', { volume: 0.28, rate: 2.1 }));
    s.at(0.5, () => s.fx.sfx('clash_hit', { volume: 0.28, rate: 2.0 }));
    for (const gn of guns) s.drop(gn.root, 0.85, 0.2);
  },
  // Vilgax — the Omnitrix flares on one side, his tentacles lash out of the dark to seize it... and it flashes red: time out.
  vilgax: (s) => {
    const x = s.fit(1.043, 0.921);
    const watch = miniature(s, s.p(-x, 0.287, 0.16));
    const b = watch.pivot;
    b.rotation.set(-0.177, 1.271, -0.162);
    watch.show(0, 0.941, 0.177);
    s.tl.to(b.rotation, { y: -0.232, duration: 0.26, ease: 'power2.out' }, 0.031);
    s.tl.to(b.rotation, { y: 0, z: 0.059, duration: 0.22, ease: 'power2.inOut' }, 0.386);
    s.tl.to(b.position, { x: 0.143, y: -0.142, duration: 0.233, ease: 'sine.inOut' }, 0.439);
    s.tl.to(b.position, { x: -0.023, y: 0.138, duration: 0.212, ease: 'back.out(1.3)' }, 0.72);
    watch.ring('#232635', [0, 0, -0.293], 0.331, 0.093).rotation.y = 1.571;
    for (const sign of [-1, 1]) {
      watch.ring('*#39494F', [0.105 * sign, 0, -0.294], 0.331, 0.064).rotation.y = 1.571;
      for (let j = 0; j < 5; j++) {
        const a = sign * (0.579 + j * 0.394);
        watch.box(j === 1 ? '#A5AA9C' : '#1E231F', [0, 0.373 * Math.sin(a), -0.29 + 0.373 * Math.cos(a)], [0.305, 0.103, 0.067]).rotation.x = -a;
      }
    }
    watch.rod('*#697976', [0, 0, -0.054], [0, 0, 0.109], 0.311, 0.306);
    const lock = new THREE.Group();
    b.add(lock);
    watch.rod('#1D2729', [0, 0, 0.078], [0, 0, 0.186], 0.257, 0.279, lock);
    watch.ring('*#B6C2BD', [0, 0, 0.185], 0.277, 0.024, lock);
    const green = watch.print(drawOmnitrix('#4CFF5A'), [0, 0, 0.195], 0.598, 0.598, lock);
    const red = watch.print(drawOmnitrix('#FF3030'), [0, 0, 0.195], 0.598, 0.598, lock);
    red.visible = false;
    s.tl.to(lock.position, { z: 0.096, duration: 0.113, ease: 'back.out(2.4)' }, 0.143);
    s.tl.to(lock.rotation, { z: Math.PI, duration: 0.25, ease: 'power1.inOut' }, 0.176);
    s.tl.to(lock.position, { z: -0.033, duration: 0.072, ease: 'power3.in' }, 0.39);
    const switchFace = (bad: boolean) => { green.visible = !bad; red.visible = bad; };
    for (const t of [0.46, 0.6]) {
      s.at(t, () => switchFace(true));
      s.at(t + 0.07, () => switchFace(false));
    }
    // A fan of facial tentacles wraps around opposite lugs. The
    // endpoints track the dial through the tug and spring free on red.
    // The stalks meet the jaw, including through the recoil.
    const skull = miniature(s, s.p(x, 0.142, -0.346));
    const mask = skull.pivot;
    skull.ball('#4E874B', [0, 0.197, 0], [0.295, 0.351, 0.236]);
    skull.ball('#183B29', [0, -0.057, 0.041], [0.264, 0.212, 0.23]);
    skull.box('*#3A3741', [0, -0.144, -0.102], [0.506, 0.346, 0.263]);
    skull.part(new THREE.OctahedronGeometry(0.114), '#CD212B', [0, 0.344, 0.214]);
    for (const sign of [-1, 1]) {
      skull.ball('#28342D', [sign * 0.116, 0.214, 0.191], [0.098, 0.071, 0.039]).rotation.z = 0.371 * sign;
      skull.ball('+#FF3825', [sign * 0.116, 0.214, 0.225], [0.063, 0.026, 0.013]).rotation.z = 0.374 * sign;
      skull.rod('#75A85D', [0, 0.23, 0.231], [sign * 0.247, 0.351, 0.127], 0.043, 0.086);
      skull.ball('#8F1820', [sign * 0.239, -0.149, -0.046], [0.191, 0.162, 0.206]);
      skull.rod('*#D6A444', [sign * 0.234, -0.239, 0.142], [sign * 0.398, -0.11, 0.128], 0.032, 0.029);
    }
    skull.show(0.068, 0.906, 0.157);
    mask.rotation.y = -0.652;
    s.tl.to(mask.rotation, { y: -0.24, duration: 0.274, ease: 'power1.inOut' }, 0.331);
    s.tl.to(mask.rotation, { x: -0.56, y: 0, duration: 0.154, ease: 'power2.out' }, 0.72);
    s.tl.to(mask.position, { x: 0.109, y: 0.134, duration: 0.183, ease: 'power3.out' }, 0.72);
    const host = s.fx.add(new THREE.Group());
    const mounts = parts(s, host);
    for (let i = 0; i < 4; i++) {
      const d = i % 2 ? 1 : -1;
      const arm = strand(s, host, solidMat(s, i % 2 ? '#579458' : '#337347', { metal: 0.186, rough: 0.37, emissive: '#326139', emissiveIntensity: 0.534 }), 36);
      const n = new THREE.Group();
      b.add(n);
      const angle = i * 1.571 + 0.784;
      n.position.set(0.307 * Math.cos(angle), 0.307 * Math.sin(angle), 0.139);
      watch.rod('#AAB8AC', [0, 0, -0.126], [0, 0, 0], 0.051, 0.047, n);
      watch.ball('#596958', [0, 0, 0], [0.037, 0.037, 0.027], n);
      const cuffs = [7, 11, 24].map(() => mounts.ring('*#B09A46', [0, 0, 0], 0.058, 0.012));
      const tip = mounts.ball('#95B765', [0, 0, 0], [0.063, 0.063, 0.078]);
      const origin = new THREE.Vector3();
      const root = new THREE.Group();
      root.position.set((i - 1.5) * 0.104, 0.052 - 0.025 * (i % 2), 0.236);
      mask.add(root);
      skull.ball('#488955', [0, 0, 0], [0.066, 0.072, 0.083], root);
      const resting = s.p(0.791, d * 0.404, 0.047);
      const ctrl = s.p(-0.125, d * (i < 2 ? 1.038 : 1.501), -1.329);
      const point = new THREE.Vector3(), knot = new THREE.Vector3();
      const f = { u: 0.001, grip: 0 };
      const curl = () => {
        n.getWorldPosition(point);
        root.getWorldPosition(origin);
        knot.lerpVectors(resting, point, f.u);
        for (let j = 0; j <= 36; j++) {
          const u = j / 36, h = u * u, t = u * Math.PI;
          arm.pts[j]!.lerpVectors(origin, knot, u)
            .lerp(ctrl, Math.sin(t) * 0.743)
            .addScaledVector(s.right, Math.cos(t * 3 + angle + f.grip) * Math.sin(t) * 0.31)
            .addScaledVector(s.up, Math.sin(t * 4 + angle + f.grip) * Math.sin(t) * 0.143)
            .addScaledVector(s.toCam, Math.sin(t * 2) * h * -0.531);
        }
        arm.bend((0.057 + 0.004 * d) * Math.min(1, f.u * 12));
        cuffs.forEach((cuff, k) => {
          const idx = [7, 11, 24][k]!;
          cuff.position.copy(arm.pts[idx]!);
          cuff.lookAt(arm.pts[idx + 1]!);
          cuff.visible = f.u > 0.143;
        });
        tip.position.copy(knot);
        tip.visible = f.u > 0.1;
      };
      curl();
      s.tl.to(f, { u: 1, duration: 0.246, ease: 'power2.inOut' }, 0.11 + 0.028 * i);
      s.tl.to(f, { u: 0.001, duration: 0.208, ease: 'power3.out' }, 0.72 + i * 0.012);
      s.tl.to(f, { grip: Math.PI * 2, duration: 0.982, ease: 'none', onUpdate: curl }, 0);
    }
    s.at(0.18, () => s.fx.sfx('vfx_shadow', { volume: 0.32, rate: 1.3 }));
    s.at(0.72, () => {
      switchFace(true);
      const A = red.getWorldPosition(new THREE.Vector3());
      s.fx.shockwave(A, { color: '#FF3030', radius: 0.648, duration: 0.25, facing: 'camera', thickness: 0.052, intensity: 1.84 });
      sparks(s, A, { count: 20, color: ['#FF8A8A', '#4CFF5A'], speed: [2, 4.5] });
      s.fx.light(A, { color: '#FF3030', intensity: 3.481, duration: 0.184 });
      s.fx.shake(0.14);
      s.fx.sfx('ui_denied', { volume: 0.4, rate: 0.8 });
    });
    s.drop(host, 0.872, 0.122);
  },

  // Kingpin — the diamond-topped cane strikes the floor once, and behind him his New York lights up window by window.
  kingpin: (s) => {
    const F = ground(s, 0.78, 0.36, 0);
    const g = upright(s, F);
    const cane = s.fx.add(new THREE.Group(), g);
    prop(s, new THREE.CylinderGeometry(0.02, 0.021, 0.78, 10).translate(0, 0.39, 0), solidMat(s, '#141218', { metal: 0.6, rough: 0.3 }), undefined, cane);
    const dia = prop(s, new THREE.OctahedronGeometry(0.06, 0), solidMat(s, '#F2F4FF', { metal: 0.2, rough: 0.05, emissive: '#B9A8FF', emissiveIntensity: 0.6 }), [0, 0.83, 0], cane);
    dia.scale.set(1.34, 1.57, 1.34);
    const fittings = parts(s, cane);
    fittings.rod('*#B39465', [0, 0, 0], [0, 0.061, 0], 0.023, 0.028);
    fittings.rod('*#DDC390', [0, 0.63, 0], [0, 0.784, 0], 0.026, 0.057);
    fittings.rod('#69357D', [0, 0.663, 0], [0, 0.716, 0], 0.047);
    cane.position.y = 0.4;
    popIn(s, g, 0, 0.12, 1.5);
    s.tl.to(cane.position, { y: 0, duration: 0.14, ease: 'power3.in' }, 0.08);
    s.at(0.22, () => {
      s.fx.shockwave(V(F.x, s.disc.y + 0.01, F.z), { facing: 'y', radius: 1.4, color: '#C8B4FF', duration: 0.4, thickness: 0.06, intensity: 2.2 });
      glint(s, g.localToWorld(V(0, 0.83, 0)), { color: '#FFFFFF', size: 0.42 });
      s.fx.shake(0.12);
      s.fx.sfx('card_place', { volume: 0.45, rate: 0.7 });
    });
    s.drop(g, 0.95, 0.2);
    const sky = sprite(s, { draw: drawSkyline(s.rng), w: 4.23, aspect: 0.33, px: 1024, at: s.p(0, -0.05, -1.1), blend: 'alpha', opacity: 0 });
    s.tl.to(sky.mat, { opacity: 0.9, duration: 0.3, ease: 'power1.out' }, 0.25);
    s.at(0.3, () => {
      s.fx.light(s.p(0, 0.2, -0.8), { color: '#9C6BFF', intensity: 10, duration: 0.6 });
      s.fx.sfx('synergy_link', { volume: 0.25, rate: 0.8 });
    });
    s.drop(sky.obj, 0.95, 0.25);
  },

  // The Thing — IT'S CLOBBERIN' TIME! The rock fist hammers the floor, rubble flies and the blue "4" pops.
  'la-cosa': (s) => {
    word(s, "IT'S CLOBBERIN' TIME!", { t: 0, fill: '#FFB070', stroke: '#1F2A4A', halo: '#E0762B', skew: -0.12, w: 2.23, aspect: 0.18, where: 'above', hold: 0.55 });
    const fist = sprite(s, { draw: drawRockFist, w: 1.12, at: s.p(1.19, 0.94, 0.11), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.18);
    fist.mesh.rotation.z = Math.PI;
    const hit = s.p(0.97, -0.71, 0.135);
    s.tl.to(fist.obj.position, { x: hit.x, y: hit.y, z: hit.z, duration: 0.12, ease: 'power4.in' }, 0.18);
    const F = ground(s, 0.9, 0.3, 0.004);
    s.at(0.3, () => {
      s.fx.crack(F, { color: '#FF9A4A', radius: 0.45, duration: 0.7, intensity: 1.6, scale: 3 });
      shards(s, F, { count: 30, color: ['#E0762B', '#A94E18', '#6B5F55'], speed: [1.5, 4], size: [0.04, 0.09] });
      smoke(s, F, { count: 8, color: ['#A89A88', '#7A6E5E'], spread: 0.3, opacity: [0.25, 0.4] });
      s.fx.shake(0.22);
      s.fx.hitStop(0.05);
      s.fx.light(F, { color: '#FFB070', intensity: 14, duration: 0.35 });
      s.fx.sfx('mythic_punch', { volume: 0.45, rate: 0.85 });
    });
    s.drop(fist.obj, 0.6, 0.15);
    emblem(s, drawFour, { t: 0.45, w: 0.68, at: s.p(-0.9, 0.5, 0.2), blend: 'alpha', hold: 0.4, drift: 1.1 });
    s.at(0.45, () => s.fx.sfx('rarity_rare', { volume: 0.22, rate: 1.2 }));
  },

  // Grunkle Stan — brass knuckles out, one dirty jab, and the fez flies off his head.
  'prozio-stan': (s) => {
    const br = sprite(s, { draw: drawBrass, w: 0.55, at: s.p(-1.5, 0.15, 0.3), blend: 'alpha', opacity: 0 });
    s.tl.set(br.mat, { opacity: 1 }, 0);
    const hit = s.p(-0.62, 0.2, 0.32);
    s.tl.to(br.obj.position, { x: hit.x, y: hit.y, z: hit.z, duration: 0.14, ease: 'power3.in' }, 0.04);
    s.at(0.18, () => {
      sparks(s, hit, { count: 16, color: ['#FFE08A', '#FFFFFF'], speed: [2, 5] });
      glint(s, hit, { color: '#FFF2C0', size: 0.4 });
      s.fx.shake(0.14);
      s.fx.light(hit, { color: '#FFD36B', intensity: 10, duration: 0.25 });
      s.fx.sfx('clash_hit', { volume: 0.38, rate: 1.2 });
    });
    s.drop(br.obj, 0.5, 0.15);
    const fez = s.fx.add(new THREE.Group());
    const red = solidMat(s, '#B3262E', { metal: 0.1, rough: 0.6 });
    prop(s, new THREE.CylinderGeometry(0.075, 0.1, 0.14, 14), red, undefined, fez);
    prop(s, new THREE.CylinderGeometry(0.006, 0.006, 0.08, 6), solidMat(s, '#1C1C1C', { metal: 0, rough: 0.8 }), [0.04, 0.1, 0], fez).rotation.z = -0.8;
    fez.scale.setScalar(1.6);
    fez.visible = false;
    fly(s, fez, { from: s.p(0.1, 0.85, 0.1), to: s.p(0.85, -0.4, 0.3), t: 0.2, dur: 0.5, arc: 0.4, ease: 'power1.in', spin: [3, 0, -8] });
    s.drop(fez, 0.85, 0.15);
  },

  // Drax the Destroyer — his twin knives carve an X, then he holds perfectly still: "SONO INVISIBILE." (He isn't.)
  'drax-il-distruttore': (s) => {
    const steel = '#DDE3E8';
    s.at(0, () => s.fx.slash(s.p(0, 0.1, -0.31), { color: steel, angle: 0.76, length: 2.74, width: 0.07, duration: 0.18, facing: 'camera', intensity: 3 }));
    s.at(0.08, () => {
      s.fx.slash(s.p(0, 0.1, -0.27), { color: '#FF6A5A', angle: -0.78, length: 2.74, width: 0.07, duration: 0.18, facing: 'camera', intensity: 3 });
      sparks(s, s.p(0, 0.09, -0.23), { count: 16, color: ['#FFFFFF', '#FFB0A0'], speed: [2, 5] });
      s.fx.shake(0.12);
      s.fx.sfx('vfx_slash', { volume: 0.35, rate: 1.1 });
    });
    const span = s.fit(1.002, 0.881);
    const blade = shapeGeo([[0.043, 0.323], [0.057, 0.067], [0.046, -0.035], [0.064, -0.088], [-0.045, -0.088], [-0.066, -0.043], [-0.079, 0.057], [-0.054, 0.163], [-0.022, 0.246]], 0.021, 0.004);
    for (const d of [-1, 1]) {
      const first = d < 0;
      const t = first ? 0 : 0.079;
      const { root, arm } = pivot(s, span * -d, 0.776, -0.46);
      const grip = parts(s, arm);
      const metal = '*#DBE3D8';
      grip.part(blade, metal, [0, 0.211, 0]);
      grip.cut('*#68879B', [0.002, 0.191, 0.011], [[-0.037, -0.026], [0.029, -0.012], [0.045, 0.261], [-0.012, 0.14]], 0.009);
      grip.rod('*#86828A', [0.042, 0.051, 0.015], [0.038, 0.326, 0.016], 0.008, 0.003);
      grip.rod('#632833', [0, -0.137, 0], [0, 0.019, 0], 0.035);
      grip.cut('*#918D8C', [0, 0.014, 0], [[-0.093, 0.052], [-0.038, 0.021], [0.113, 0.013], [0.073, -0.031], [-0.046, -0.018]], 0.066);
      grip.ring('*#ACA5A1', [0, -0.159, 0], 0.033, 0.011);
      for (let j = 0; j < 4; j++) grip.ring('*#44313A', [0, -0.027 - j * 0.028, 0], 0.033, 0.007).rotation.x = 1.433;
      popIn(s, root, t, 0.069, s.fit(2.061, 1.722), 'power2.out');
      arm.rotation.set(0, d * 1.028, -d * 1.468);
      const cross = s.p(d * span, -0.394, -0.233);
      s.tl.to(root.position, { x: cross.x, y: cross.y, z: cross.z, duration: 0.143, ease: 'power1.inOut' }, t);
      s.tl.to(arm.rotation, { z: d * 0.554, y: 0.314, duration: 0.127, ease: 'sine.inOut' }, t);
      const pose = s.p(span * d, -0.185, 0.168);
      s.tl.to(root.position, { x: pose.x, y: pose.y, z: pose.z, duration: 0.092, ease: 'power2.out' }, t + 0.143);
      s.tl.to(arm.rotation, { z: -d * 0.218, y: -d * 0.449, duration: 0.124, ease: 'back.out(1.32)' }, 0.149 + t);
      s.at(0.328 + t, () => glint(s, arm.localToWorld(V(0.051, 0.411, 0.024)), { color: '#FFFFFF', size: 0.236 }));
      s.drop(root, 0.872, 0.178);
    }
    // Drax freezes completely. A single crunchy nut escapes the bag
    // and gives him away after the pause.
    const { root: bag, arm: snack } = pivot(s, -0.718, -0.671, 0.18);
    const fold = parts(s, snack);
    fold.box('#96552D', [0, 0, 0], [0.254, 0.288, 0.157]);
    fold.box('#B87D4C', [0, 0.121, 0], [0.296, 0.06, 0.191]);
    fold.box('#492C18', [0, 0.146, 0], [0.267, 0.019, 0.161]);
    fold.ring('#F2BF67', [0, -0.014, 0.085], 0.086, 0.013);
    for (let i = 0; i < 6; i++) {
      const x = (i % 3 - 1) * 0.073;
      const bit = fold.ball('#DDA455', [x, 0.147 + (i % 2) * 0.048, i < 3 ? 0.043 : -0.036], [0.048, 0.046, 0.043]);
      if (i === 5) {
        s.tl.to(bit.position, { y: 0.281, z: 0.091, x: 0.154, duration: 0.094, ease: 'sine.out' }, 0.52);
        s.tl.to(bit.position, { x: 0.381, y: -0.138, duration: 0.194, ease: 'power2.in' }, 0.614);
        s.tl.to(bit.position, { x: 0.51, y: -0.092, duration: 0.121, ease: 'power1.out' }, 0.808);
      }
    }
    fold.ball('#E8BB75', [-0.016, 0.008, 0.096], [0.035, 0.054, 0.011]).rotation.z = 0.553;
    fold.ball('#E8BB75', [0.031, -0.03, 0.096], [0.03, 0.046, 0.013]).rotation.z = 0.531;
    snack.rotation.z = -0.193;
    popIn(s, bag, 0.233, 0.131, 1.251);
    s.drop(bag, 0.864, 0.154);
    const w = word(s, 'SONO INVISIBILE.', { t: 0.35, fill: '#C8D0D2', stroke: '#2A1A1A', w: 1.6, aspect: 0.16, where: 'below', hold: 0.5 });
    s.tl.to(w.mat, { opacity: 0.35, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.55);
    s.at(0.6, () => s.fx.sfx('vfx_stealth', { volume: 0.25, rate: 1.2 }));
  },

  // Tai Lung — claw rake, nerve strikes and the Dragon Scroll's empty gold.
  'tai-lung': (s) => {
    const { root: reach, arm: paw } = pivot(s, s.fit(1.298, 0.999), 1.232, 0.182);
    const cat = parts(s, paw);
    const fur = '#B6B4AE', black = '#302F3E';
    cat.ball(fur, [0, 0.064, 0], [0.239, 0.244, 0.167]);
    cat.rod(fur, [0, 0.04, 0], [0, 0.456, 0], 0.158, 0.204);
    for (let j = 0; j < 4; j++) {
      const x = (j - 1.5) * 0.117;
      const toe = new THREE.Group();
      paw.add(toe);
      toe.position.x = x;
      toe.rotation.z = x * 0.885;
      cat.ball(fur, [0, -0.099, 0.027], [0.081, 0.139, 0.093], toe);
      cat.ball(black, [0, -0.067, 0.113], [0.043, 0.049, 0.014], toe);
      cat.rod('*#DCE7EA', [0, -0.169, 0.081], [0, -0.287, 0.103], 0.041, 0.019, toe);
      cat.rod('*#F0E7DF', [0, -0.274, 0.097], [0, -0.374, 0.055], 0.022, 0.001, toe);
      s.tl.to(toe.rotation, { x: 0.822, z: x * 0.43, duration: 0.136, ease: 'power1.in' }, 0.084 + 0.018 * j);
    }
    for (let j = 0; j < 8; j++) {
      const a = TAU * j / 8;
      cat.ring(black, [0.142 * Math.cos(a), 0.115 + 0.114 * Math.sin(a), 0.128], 0.024, 0.011);
    }
    for (let j = 0; j < 4; j++) cat.ring(j === 1 ? '*#AD8D62' : '#3A344C', [0, 0.298 + j * 0.045, 0], 0.189, 0.033).rotation.x = 1.571;
    paw.rotation.set(0.012, -0.459, -0.513);
    const rake = s.p(0.758, -0.177, 0.281);
    s.tl.to(reach.position, { x: rake.x, y: rake.y, z: rake.z, duration: 0.163, ease: 'power2.out' }, 0);
    s.tl.to(paw.rotation, { y: 0.211, z: -0.266, duration: 0.195, ease: 'sine.out' }, 0);
    s.tl.to(paw.rotation, { x: 0.287, y: 0.841, z: -1.285, duration: 0.217, ease: 'power2.inOut' }, 0.178);
    const exit = s.p(1.34, 0.226, -0.263);
    s.tl.to(reach.position, { x: exit.x, y: exit.y, z: exit.z, duration: 0.282, ease: 'power1.in' }, 0.219);
    s.drop(reach, 0.274, 0.171);
    for (const d of [-1, 1]) {
      const point = s.p(0.82, d * 0.231, 0.134);
      s.at(0.163 + (d < 0 ? 0.088 : 0), () => {
        glint(s, point, { size: 0.28, color: '#7BDDFF' });
        s.fx.shockwave(point, { color: '#64B1EF', radius: 0.351, duration: 0.21, facing: 'camera', intensity: 1.43, thickness: 0.082 });
      });
    }
    [-0.18, 0, 0.18].forEach((dx, i) => {
      s.at(i * 0.04, () => s.fx.slash(s.p(0.88 + dx, 0.2, -0.077), { color: '#ECE6DA', angle: 1.25, length: 1.1, width: 0.04, duration: 0.15, facing: 'camera', intensity: 2.8 }));
    });
    s.at(0.06, () => {
      sparks(s, s.p(0.83, 0.2, -0.052), { count: 12, color: ['#FFFFFF', '#B8B2A6'], dir: dir(s, -0.3, -1), cone: 0.6, speed: [2, 4] });
      s.fx.sfx('vfx_slash', { volume: 0.32, rate: 1.3 });
    });
    // The scroll opens left of the glass. The reflected art borrows
    // the existing slab texture, including its crop and opacity.
    const { root, arm: scroll } = pivot(s, s.fit(-1.081, -0.913), 0.162, 0.141);
    const dragon = parts(s, scroll);
    const flap = new THREE.Group();
    scroll.add(flap);
    const foil = '*#EFC473', border = '*#AA472E';
    dragon.box(foil, [0, 0, 0], [0.642, 0.874, 0.026], flap);
    for (const d of [-1, 1]) {
      dragon.box(border, [0.306 * d, 0, 0.016], [0.037, 0.85, 0.009], flap);
      dragon.box('*#734927', [0.264 * d, 0, 0.017], [0.009, 0.85, 0.009], flap);
      const roller = new THREE.Group();
      scroll.add(roller);
      roller.position.y = d * 0.061;
      dragon.rod(border, [-0.421, 0, 0], [0.421, 0, 0], 0.048, 0.048, roller);
      dragon.rod('*#80A17A', [-0.318, 0, 0], [0.318, 0, 0], 0.064, 0.064, roller);
      for (const sgn of [-1, 1]) {
        dragon.rod(foil, [0.335 * sgn, 0, 0], [0.37 * sgn, 0, 0], 0.069, 0.069, roller);
        dragon.ball(foil, [0.43 * sgn, 0, 0], [0.029, 0.08, 0.08], roller);
      }
      s.tl.to(roller.position, { y: d * 0.439, duration: 0.216, ease: 'power2.inOut' }, 0.326);
      s.tl.to(roller.rotation, { x: d * 5.912, duration: 0.216, ease: 'power2.inOut' }, 0.326);
      s.tl.to(roller.position, { y: d * 0.061, duration: 0.157, ease: 'power2.inOut' }, 0.865);
    }
    const slab = s.ctx.slab;
    const mirrored = solidMat(s, '#FFD895', { metal: 0.29, rough: 0.256, emissive: '#F3CB80', emissiveIntensity: 0.675, opacity: 0 });
    mirrored.map = mirrored.emissiveMap = slab.portraitNode.value as THREE.Texture;
    const picture = new THREE.PlaneGeometry(0.528, 0.673);
    const uv = picture.getAttribute('uv');
    const rep = slab.portraitRepeat.value, off = slab.portraitOffset.value;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (1 - uv.getX(i)) * rep.x + off.x, uv.getY(i) * rep.y + off.y);
    dragon.part(picture, mirrored, [0, -0.016, 0.022], flap);
    flap.scale.y = 0.138;
    s.tl.to(flap.scale, { y: 1, duration: 0.216, ease: 'power2.inOut' }, 0.326);
    s.tl.to(flap.scale, { y: 0.138, duration: 0.157, ease: 'power2.inOut' }, 0.865);
    popIn(s, root, 0.217, 0.121, s.fit(1.161, 0.921));
    scroll.rotation.set(-0.168, -0.891, -0.442);
    s.tl.to(scroll.rotation, { y: 0.146, z: 0.137, x: -0.023, duration: 0.321, ease: 'power1.inOut' }, 0.239);
    s.tl.to(scroll.rotation, { y: 0.486, z: -0.116, duration: 0.364, ease: 'sine.inOut' }, 0.582);
    s.tl.to(mirrored, { opacity: 0.869, duration: 0.153, ease: 'sine.out' }, 0.523);
    s.tl.to(mirrored, { opacity: 0, duration: 0.081 }, 0.832);
    s.drop(root, 0.934, 0.126);
    s.at(0.55, () => {
      s.fx.shockwave(s.p(0, 0.1, -0.2), { facing: 'camera', radius: 2.8, color: '#FFD36B', duration: 0.5, thickness: 0.055, intensity: 1.94 });
      s.fx.shock(s.center, { strength: 0.03, radius: 0.6, duration: 0.4 });
      motes(s, s.center, { color: ['#FFF0B0', '#FFD36B'], count: 28, spread: 0.9, speed: [0.5, 1.5] });
      s.fx.flash('#FFF0C0', 0.051, 0.164);
      s.fx.light(s.p(-0.63, 0.27, -0.1), { color: '#FFD36B', intensity: 3.2, duration: 0.31 });
      s.fx.sfx('mythic_star', { volume: 0.38, rate: 0.9 });
    });
    s.at(0.564, () => glint(s, scroll.localToWorld(V(0.238, 0.349, 0.085)), { size: 0.328, color: '#FFEDAA' }));
  },

  // Doomsday — bone spikes tear up through the floor in a ring, and a torn red cape with the S-shield drifts down: the day Superman died.
  doomsday: (s) => {
    const bone = solidMat(s, '#E8E0CC', { metal: 0.05, rough: 0.55 });
    const spikeGeo = new THREE.ConeGeometry(0.06, 0.5, 6).translate(0, 0.25, 0);
    for (let i = 0; i < 9; i++) {
      const a = -0.25 + (i / 8) * (Math.PI + 0.5);
      const x = Math.cos(a) * 1.05;
      const z = Math.sin(a) * 0.62 - 0.05;
      const at = ground(s, x, -z, 0);
      const g = s.fx.add(new THREE.Group());
      g.position.copy(at);
      const sp = prop(s, spikeGeo, bone, undefined, g);
      sp.rotation.set((s.rng() - 0.5) * 0.5, 0, (s.rng() - 0.5) * 0.6);
      sp.scale.setScalar(0.85 + s.rng() * 0.6);
      g.scale.set(1, 0.001, 1);
      const t = i * 0.035;
      s.tl.to(g.scale, { y: 1, duration: 0.12, ease: 'back.out(2.5)' }, t);
      s.at(t, () => {
        shards(s, at, { count: 5, color: ['#6B6E66', '#9A9C92'], speed: [1, 2.4], size: [0.02, 0.05] });
        if (i % 3 === 0) s.fx.crack(V(at.x, s.disc.y + 0.004, at.z), { color: '#C8D0B8', radius: 0.25, duration: 0.5, intensity: 0.9, scale: 3 });
      });
      s.tl.to(g.scale, { y: 0.001, duration: 0.2, ease: 'power2.in' }, 0.85);
      s.drop(g, 1.06, 0.02);
    }
    s.at(0, () => {
      s.fx.shake(0.2);
      s.fx.sfx('clash_crack', { volume: 0.42, rate: 0.6 });
    });
    const x = s.fit(1.026, 0.896);
    const boneColor = '#E5DEC8';
    const left = miniature(s, s.p(-x, -0.472, -0.1));
    const right = miniature(s, s.p(x, -0.44, 0.086));
    for (const [i, arm] of [left, right].entries()) {
      const d = i ? 1 : -1;
      const t = i ? 0.117 : 0.019;
      const paw = hand(s, arm.pivot, '#81827A', '#D6D5BD');
      const root = paw.root;
      root.scale.set(d * 1.77, 1.77, 1.77);
      root.rotation.set(0.216, d * 1.12, -d * 0.27, 'ZYX');
      arm.rod('#646A60', [0, -0.438, 0], [0, -0.128, 0], 0.139, 0.096, root);
      for (let j = 0; j < 3; j++) {
        const y = -0.336 + j * 0.065;
        arm.rod(boneColor, [0.074, y, -0.019], [0.201 + 0.046 * j, y + 0.117, -0.173], 0.047, 0, root);
      }
      paw.fingers.forEach(({ base, end }, j) => {
        arm.rod(boneColor, [0, 0.021, 0.007], [0.013, 0.082, -0.141 - (j % 2) * 0.062], 0.043, 0.004, base);
        arm.rod(boneColor, [0, -0.021, 0], [0, 0.069, 0.036], 0.026, 0.003, end);
      });
      // Halves of a shackle separate at the seam when the arm strains.
      for (const sign of [-1, 1]) {
        const band = new THREE.Group();
        root.add(band);
        band.position.y = -0.281;
        const arc = arm.part(new THREE.TorusGeometry(0.164, 0.034, 7, 23, Math.PI), '*#888577', [0, 0, 0], band);
        arc.rotation.x = Math.PI / 2;
        arc.scale.z = 2.013;
        band.rotation.y = Math.PI * 0.5 * sign;
        arm.box('*#6A6B61', [0.155, 0, 0], [0.061, 0.129, 0.062], band);
        const slip = 0.248 + t;
        s.tl.to(band.position, { x: 0.541 * sign, y: -0.724, z: 0.249 * sign, duration: 0.326, ease: 'power1.in' }, slip);
        s.tl.to(band.rotation, { z: sign * 2.874, x: -1.307, duration: 0.268, ease: 'none' }, slip);
        s.tl.to(band.scale, { x: 0.011, y: 0.011, z: 0.011, duration: 0.116 }, slip + 0.169);
      }
      const flex = { n: 0.931 };
      const bend = () => paw.pose(flex.n, (1 - flex.n) * 0.198, flex.n);
      bend();
      arm.show(t, 0.937, 0.183);
      s.tl.to(arm.pivot.position, { y: i ? 0.754 : 0.864, duration: 0.255, ease: 'power3.out' }, t + 0.043);
      s.tl.to(flex, { n: 0.214, duration: 0.201, onUpdate: bend }, t + 0.147);
      s.tl.to(root.rotation, { y: d * 0.373, z: d * 0.263, duration: 0.171, ease: 'sine.inOut' }, t + 0.211);
      s.tl.to(flex, { n: i ? 0.982 : 0.793, duration: 0.143, ease: 'power2.in', onUpdate: bend }, 0.435);
      s.tl.to(arm.pivot.position, { y: i ? 0.449 : 0.625, x: 0.076 * d, duration: 0.143, ease: 'power2.out' }, 0.588);
      s.tl.to(root.rotation, { y: d * 1.607, z: -d * 0.348, duration: 0.249, ease: 'sine.inOut' }, 0.597);
    }
    const cape = miniature(s, s.p(-x * 0.714, 1.724, 0.2));
    const cloth = drape(s.ctx, s.tl, 27, 111, s.fit(0.959, 0.893), 1.184, drawCape, -0.379, 0.798);
    cape.pivot.add(cloth);
    cape.pivot.rotation.set(0.581, -0.436, -0.815, 'ZYX');
    cape.show(0.241, 0.933, 0.21);
    s.tl.to(cape.pivot.rotation, { x: 0.075, z: 0.328, y: 0.13, duration: 0.364, ease: 'sine.inOut' }, 0.269);
    const grip = new THREE.Vector3();
    const start = cape.carrier.position.clone();
    const fall = { u: 0 };
    s.tl.to(fall, { u: 1, duration: 0.846, ease: 'none', onUpdate: () => {
      left.pivot.localToWorld(grip.set(0.019, 0.143, 0.341));
      cape.carrier.position.lerpVectors(start, grip, Math.min(1, fall.u * 3.125) ** 2);
    } }, 0.309);
    s.tl.to(cape.pivot.rotation, { x: -0.265, z: -0.094, duration: 0.19, ease: 'power2.out' }, 0.607);
    // The hem tears free on the recoil. Strips flutter down separately.
    for (let j = 0; j < 6; j++) {
      const rag = miniature(s, start);
      const t = 0.583 + j * 0.018;
      rag.cut(j % 2 ? '#9D1A24' : '#C82E29', [0, 0, 0], [[0, 0.163], [0.043, 0.077], [-0.027, -0.149], [-0.053, 0.047]], 0.009);
      rag.show(t, 0.904, 0.081);
      const source = new THREE.Vector3();
      s.at(t, () => {
        cloth.localToWorld(source.fromBufferAttribute(cloth.geometry.getAttribute('position'), 21 * 29 + 4 + j * 4));
        rag.carrier.position.copy(source);
      });
      const flit = { a: 0 };
      s.tl.to(flit, { a: 1, duration: 0.343, ease: 'none', onUpdate: () => {
        const a = flit.a;
        rag.carrier.position.copy(source).addScaledVector(s.right, a * (-0.483 + j * 0.182))
          .addScaledVector(s.up, a * (0.706 - 0.96 * a));
        rag.pivot.rotation.set(1.473 * a, 3.521 * a, j + a * 4.216);
      } }, t);
    }
    s.at(0.4, () => s.fx.sfx('mythic_wings', { volume: 0.22, rate: 0.6 }));
  },

  // Billy Butcher — a crowbar swung like he means it, sparks off the slab's edge: DIABOLICAL!
  'billy-butcher': (s) => {
    const { root, arm } = pivot(s, s.fit(0.86, 0.64), 0.95, 0.25);
    const iron = solidMat(s, '#9E2A22', { metal: 0.7, rough: 0.4, emissive: '#3A0A08', emissiveIntensity: 0.3 });
    prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.75, 8).translate(0, -0.375, 0), iron, undefined, arm);
    const hook = prop(s, new THREE.TorusGeometry(0.06, 0.02, 6, 10, Math.PI * 1.1), iron, [0.06, -0.75, 0], arm);
    hook.rotation.z = Math.PI;
    const steel = parts(s, arm);
    steel.rod('*#BEB4A8', [0.113, -0.758, 0], [0.149, -0.661, 0], 0.021, 0.009);
    steel.rod('#313237', [0, -0.031, 0], [0, -0.279, 0], 0.034);
    for (let i = 0; i < 4; i++) steel.ring('#A94935', [0, -0.06 - i * 0.058, 0], 0.033, 0.005).rotation.x = 1.442;
    steel.rod('*#C2BDAD', [0, 0.047, 0], [0, 0.183, 0], 0.02, 0.008);
    arm.rotation.z = 2.0;
    popIn(s, root, 0, 0.1, 1.3);
    s.tl.to(arm.rotation, { z: 0.2, duration: 0.16, ease: 'power3.in' }, 0.08);
    s.at(0.24, () => {
      const p = worldOf(arm, V(0.03, -0.72, 0));
      sparks(s, p, { count: 22, color: ['#FFF4E0', '#FFB347'], speed: [2.5, 5.5] });
      glint(s, p, { size: 0.35 });
      s.fx.shake(0.16);
      s.fx.light(p, { color: '#FFC870', intensity: 10, duration: 0.25 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.9 });
    });
    s.tl.to(arm.rotation, { z: s.fit(0.5, 0.362), duration: 0.15, ease: 'power2.out' }, 0.24);
    s.drop(root, 0.7, 0.15);
    word(s, 'DIABOLICAL!', { t: 0.32, fill: '#F2F2F2', stroke: '#A51C1C', skew: -0.12, w: 1.4, where: 'below', hold: 0.45 });
  },

  // Cyclops — the ruby visor glows, then an optic blast banks off two points in the room and lands behind him, dead on target.
  ciclope: (s) => {
    emblem(s, drawVisor, { t: 0, w: 0.94, aspect: 0.34, where: 'above', blend: 'alpha', hold: 0.6, drift: 1.04 });
    const eyes = s.p(0, 1.15, 0.12);
    const reach = s.fx.camera.aspect < 1 ? 1.13 : 1.73;
    const A = s.p(-reach, 0.7, -0.32);
    const B = s.p(reach * 0.94, 1.46, -0.6);
    const C = ground(s, 0.82, -0.56, 0.05);
    const legs: readonly (readonly [THREE.Vector3, THREE.Vector3, number])[] = [
      [eyes, A, 0.18],
      [A, B, 0.28],
      [B, C, 0.38],
    ];
    for (const [a, b, t] of legs) {
      s.at(t, () => {
        s.fx.beam(a, b, { color: '#FF0D10', width: 0.058, duration: 0.295, attack: 0.04, intensity: 3.18 });
        sparks(s, b, { count: 10, color: ['#FFB0A8', '#FF3B30'], speed: [1.5, 3.5] });
        glint(s, b, { color: '#FFD0C8', size: 0.3 });
      });
    }
    s.at(0.18, () => s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.2 }));
    s.at(0.4, () => {
      s.fx.sphere(C, { color: '#FF5A3C', radius: 0.4, duration: 0.3, mode: 'energy', intensity: 2.8 });
      smoke(s, C, { count: 6, color: ['#5A4A48', '#3A3230'], opacity: [0.25, 0.4] });
      s.fx.light(C, { color: '#FF3B30', intensity: 16, duration: 0.4, distance: 5 });
      s.fx.shake(0.15);
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 0.8 });
    });
  },
};

export default SET;
