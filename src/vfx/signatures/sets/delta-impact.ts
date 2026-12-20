import * as THREE from 'three/webgpu';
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
  starPts,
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

/** Repaint a canvas texture in place (counters). */
function repaint(tex: THREE.Texture, draw: Draw): void {
  const cv = tex.image as HTMLCanvasElement | undefined;
  const c = cv?.getContext('2d');
  if (!cv || !c) return;
  c.clearRect(0, 0, cv.width, cv.height);
  draw(c, cv.width, cv.height);
  tex.needsUpdate = true;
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

/** Roaring lion head (front), for Tsukasa's bare-handed kill. */
const drawLion: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    poly(c, starPts(0, 0, 124, 88, 18), { fill: '#6E4019' });
    poly(c, starPts(0, 4, 100, 78, 14, 0.2), { fill: '#8A5424' });
    c.fillStyle = '#C98A3E';
    c.beginPath();
    c.ellipse(0, 6, 62, 74, 0, 0, TAU);
    c.fill();
    c.fillStyle = '#E8C48A';
    c.beginPath();
    c.ellipse(0, 46, 38, 30, 0, 0, TAU);
    c.fill();
    c.fillStyle = '#4A0E0E';
    c.beginPath();
    c.ellipse(0, 62, 22, 16, 0, 0, TAU);
    c.fill();
    c.fillStyle = '#FFF6E0';
    for (const sx of [-1, 1]) poly(c, [[sx * 14, 50], [sx * 8, 50], [sx * 11, 64]], { fill: '#FFF6E0' });
    poly(c, [[-14, 24], [14, 24], [0, 40]], { fill: '#2A1A10' });
    for (const sx of [-1, 1]) {
      c.fillStyle = '#FFE27A';
      c.beginPath();
      c.ellipse(sx * 25, -10, 11, 6, sx * 0.35, 0, TAU);
      c.fill();
      c.fillStyle = '#140A04';
      c.beginPath();
      c.arc(sx * 25, -10, 3.5, 0, TAU);
      c.fill();
      c.strokeStyle = '#3A2414';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(sx * 10, -26);
      c.lineTo(sx * 38, -22);
      c.stroke();
    }
  });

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

/** One black angel wing (right side, root at the left edge), feathers fanning up and out. */
const drawWing: Draw = (c, w, h) => {
  const ox = w * 0.06;
  const oy = h * 0.62;
  glow(c, 'rgba(140,90,200,0.85)', 14, () => {
    for (let row = 0; row < 3; row++) {
      const n = 9 - row * 2;
      const len = w * (0.86 - row * 0.24);
      for (let i = 0; i < n; i++) {
        const a = -1.25 + (i / Math.max(1, n - 1)) * 1.45;
        const l = len * (0.62 + 0.38 * Math.sin(((i + 1) / (n + 1)) * Math.PI));
        c.save();
        c.translate(ox, oy);
        c.rotate(a);
        c.fillStyle = row === 0 ? '#121016' : row === 1 ? '#1E1A26' : '#2C2636';
        c.beginPath();
        c.ellipse(l * 0.5, 0, l * 0.5, h * (0.045 + row * 0.01), 0, 0, TAU);
        c.fill();
        c.restore();
      }
    }
  });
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

/** Toguro's black shades. */
const drawShades: Draw = (c, w, h) => {
  c.fillStyle = '#0A0A0C';
  for (const sx of [-1, 1]) {
    c.beginPath();
    c.ellipse(w / 2 + sx * w * 0.22, h * 0.5, w * 0.19, h * 0.34, sx * 0.08, 0, TAU);
    c.fill();
  }
  c.strokeStyle = '#0A0A0C';
  c.lineWidth = h * 0.1;
  c.beginPath();
  c.moveTo(w * 0.42, h * 0.38);
  c.quadraticCurveTo(w * 0.5, h * 0.3, w * 0.58, h * 0.38);
  c.stroke();
  c.fillStyle = 'rgba(255,255,255,0.55)';
  for (const sx of [-1, 1]) {
    c.beginPath();
    c.ellipse(w / 2 + sx * w * 0.22 - w * 0.06, h * 0.36, w * 0.05, h * 0.07, -0.5, 0, TAU);
    c.fill();
  }
};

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

/** Mistletoe sprig: the one thing that can hurt Baldur. */
const drawMistletoe: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    c.strokeStyle = '#6B4A2E';
    c.lineWidth = 7;
    c.beginPath();
    c.moveTo(-110, 0);
    c.lineTo(90, 0);
    c.stroke();
    poly(c, [[90, -10], [124, 0], [90, 10]], { fill: '#C9CED4' });
    c.fillStyle = '#7FA33A';
    for (const [x, y, a] of [[-60, -18, -0.5], [-30, 20, 0.6], [0, -20, -0.4], [30, 18, 0.5], [-90, 16, 0.6]] as const) {
      c.save();
      c.translate(x, y);
      c.rotate(a);
      c.beginPath();
      c.ellipse(0, 0, 24, 9, 0, 0, TAU);
      c.fill();
      c.restore();
    }
    c.fillStyle = '#F4F2E8';
    for (const [x, y] of [[-46, 4], [-14, -6], [14, 6], [-76, -4]] as const) {
      c.beginPath();
      c.arc(x, y, 7, 0, TAU);
      c.fill();
    }
  });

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

/** Wuxi finger hold: a golden fist with the pinky raised. */
const drawWuxi: Draw = (c, w, h) => {
  drawFist('#F2D27A', '#D9B04A', '#5A3A10', '#FFE9A0')(c, w, h);
  unit(c, w, h, () => {
    c.fillStyle = '#F2D27A';
    rrect(c, 34, -118, 30, 80, 14);
    c.fill();
    c.strokeStyle = '#5A3A10';
    c.lineWidth = 5;
    rrect(c, 34, -118, 30, 80, 14);
    c.stroke();
  });
};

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
    const mc = sprite(s, { draw: drawMagicCircle, w: 1.0, px: 512, at: s.p(-1.5, 0.45, 0.1), blend: 'add', opacity: 0 });
    s.tl.to(mc.mat, { opacity: 0.95, duration: 0.1 }, 0);
    const hit = s.p(-0.62, 0.3, 0.28);
    s.tl.to(mc.obj.position, { x: hit.x, y: hit.y, z: hit.z, duration: 0.3, ease: 'power2.in' }, 0);
    s.tl.to(mc.mesh.rotation, { z: 2.6, duration: 0.32, ease: 'none' }, 0);
    const fist = sprite(s, { draw: drawFist('#F1CDAA', '#D9A884', '#5A3A28', '#FFFFFF'), w: 0.56, at: s.p(0.4, 0.15, 0.32), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.2);
    s.tl.to(fist.obj.position, { x: hit.x + s.right.x * 0.12, y: hit.y + s.right.y * 0.12, z: hit.z + s.right.z * 0.12, duration: 0.1, ease: 'power3.in' }, 0.2);
    s.at(0.3, () => {
      streaks(s, s.p(0.2, 0.25, 0.32), dir(s, -1, 0.05), { count: 10, color: ['#FFFFFF', s.c.light], spread: [0.15, 0.08, 0.04] });
      s.fx.sphere(hit, { color: '#EAF6FF', radius: 0.22, duration: 0.18, mode: 'energy', intensity: 3 });
      shards(s, hit, { count: 34, color: ['#9FD4FF', '#FFE7A0', '#FFFFFF'], speed: [1.5, 4.2], size: [0.04, 0.09] });
      glint(s, hit, { size: 0.55 });
      s.fx.hitStop(0.04);
      s.fx.shake(0.14);
      s.fx.light(hit, { color: '#BFE2FF', intensity: 14, duration: 0.35 });
      s.fx.sfx('mythic_glass', { volume: 0.45, rate: 1.2 });
    });
    s.tl.set(mc.mat, { opacity: 0 }, 0.3);
    s.drop(mc.obj, 0.32, 0.02);
    s.drop(fist.obj, 0.55, 0.15);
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
      p.rotation.z = rz;
      const t = i * 0.06;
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
      s.fx.light(s.p(0, 0.1, 0.5), { color: '#FFE2A0', intensity: 10, duration: 0.35 });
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
    arm.rotation.z = 0.9;
    const glass = solidMat(s, '#DDEFF4', { metal: 0.1, rough: 0.1, opacity: 0.55 });
    const steel = solidMat(s, '#C9CED4', { metal: 0.9, rough: 0.25 });
    prop(s, new THREE.CylinderGeometry(0.045, 0.045, 0.3, 14), glass, [0, 0, 0], arm);
    const juice = prop(s, new THREE.CylinderGeometry(0.036, 0.036, 0.26, 12), glowMat(s, '#7CFF6B', { intensity: 2.2 }).material, [0, -0.01, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.004, 0.004, 0.16, 6), steel, [0, -0.23, 0], arm);
    const plunger = prop(s, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 14), steel, [0, 0.2, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), steel, [0, 0.06, 0], plunger);
    popIn(s, root, 0, 0.12, 1.7);
    s.tl.to(plunger.position, { y: 0.06, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.tl.to(juice.scale, { y: 0.05, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.tl.to(juice.position, { y: -0.13, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.at(0.1, () => s.fx.sfx('ui_click', { volume: 0.35, rate: 0.7 }));
    s.drop(root, 0.34, 0.1);

    const tooth = new THREE.ConeGeometry(0.055, 0.2, 6);
    const enamel = solidMat(s, '#F5F0E6', { metal: 0.05, rough: 0.35 });
    const corner = s.p(0.45, 0.72, 0.2);
    const jaws = [1, -1].map((sy) => {
      const j = stage(s, 0.45, 0.72 + sy * 0.6, 0.2);
      for (let i = 0; i < 7; i++) {
        const big = i === 1 || i === 5;
        const t = prop(s, tooth, enamel, [(i - 3) * 0.105, 0, 0], j);
        t.rotation.z = sy > 0 ? Math.PI : 0;
        t.scale.set(1, big ? 1.5 : 1, 1);
      }
      popIn(s, j, 0.3, 0.08, 1, 'power2.out');
      const shut = s.p(0.45, 0.72 + sy * 0.1, 0.2);
      s.tl.to(j.position, { x: shut.x, y: shut.y, z: shut.z, duration: 0.09, ease: 'power4.in' }, 0.36);
      const open = s.p(0.45, 0.72 + sy * 0.3, 0.2);
      s.tl.to(j.position, { x: open.x, y: open.y, z: open.z, duration: 0.2, ease: 'power2.out' }, 0.55);
      return j;
    });
    s.at(0.45, () => {
      shards(s, corner, { count: 22, color: ['#3A3A40', '#D4A93A', '#FFFFFF'], speed: [1.5, 3.8], size: [0.03, 0.07] });
      sparks(s, corner, { count: 12, color: ['#FFF4E0', '#D4A93A'] });
      s.fx.shake(0.2);
      s.fx.hitStop(0.05);
      s.fx.light(corner, { color: '#FFE0A0', intensity: 12, duration: 0.3 });
      s.fx.sfx('clash_crack', { volume: 0.5, rate: 0.85 });
    });
    for (const j of jaws) s.drop(j, 0.8, 0.2);
  },

  // Roberta — the Lovelace maid's umbrella swings up and booms three shotgun blasts; red shells spin out, her round glasses glint.
  roberta: (s) => {
    const { root, arm } = pivot(s, -0.98, -0.05, 0.3);
    arm.rotation.z = Math.PI / 2 + 0.35;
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
    popIn(s, root, 0, 0.14, 1.5);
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
      s.tl.to(arm.position, { x: 0.05, y: -0.04, duration: 0.04, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
    });
    s.at(0.14, () => s.fx.sfx('mythic_explosion', { volume: 0.32, rate: 1.7 }));
    s.at(0.46, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.5 }));
    s.at(0.68, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * 0.12, 0.5, 0.25), { color: '#FFFFFF', size: 0.22 });
    });
    s.drop(root, 0.9, 0.2);
  },

  // Tsukasa Shishio — a lion lunges from the dark; the strongest primate meets it bare-handed and it bursts into dust. 霊長類最強.
  'tsukasa-shishio': (s) => {
    const lion = sprite(s, { draw: drawLion, w: 0.95, px: 512, at: s.p(1.6, 0.15, -0.15), blend: 'alpha', opacity: 0 });
    s.tl.to(lion.mat, { opacity: 1, duration: 0.1 }, 0);
    const lunge = s.p(0.78, 0.3, 0.05);
    s.tl.to(lion.obj.position, { x: lunge.x, y: lunge.y, z: lunge.z, duration: 0.24, ease: 'power2.in' }, 0);
    s.tl.to(lion.mesh.rotation, { z: 0.25, duration: 0.24, ease: 'power1.in' }, 0);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.6 }));
    const fist = sprite(s, { draw: drawFist('#E9C29A', '#C99B74', '#3B2A20'), w: 0.52, at: s.p(0.1, 0.2, 0.3), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.16);
    const f1 = s.p(0.6, 0.28, 0.25);
    s.tl.to(fist.obj.position, { x: f1.x, y: f1.y, z: f1.z, duration: 0.08, ease: 'power3.in' }, 0.16);
    s.at(0.24, () => {
      s.fx.sphere(lunge, { color: '#FFE6B0', radius: 0.25, duration: 0.18, mode: 'energy', intensity: 2.6 });
      flakes(s, lunge, { count: 40, shape: 'square', color: ['#C98A3E', '#8A5424', '#E8C48A', '#9E978C'], speed: [1, 3.2], cone: Math.PI, gravity: 2.4, spread: 0.3, size: [0.03, 0.06], life: [0.5, 1.0] });
      streaks(s, lunge, dir(s, 1, 0.1), { count: 12, color: ['#FFF4E0', '#C9A267'], spread: [0.1, 0.3, 0.1] });
      s.fx.shake(0.2);
      s.fx.hitStop(0.05);
      s.fx.light(lunge, { color: '#FFD9A0', intensity: 14, duration: 0.35 });
      s.fx.sfx('mythic_punch', { volume: 0.42, rate: 1.05 });
    });
    s.tl.to(lion.mat, { opacity: 0, duration: 0.08 }, 0.24);
    s.tl.to(lion.obj.scale, { x: 1.4, y: 1.4, z: 1.4, duration: 0.1 }, 0.24);
    s.drop(lion.obj, 0.34, 0.02);
    s.drop(fist.obj, 0.5, 0.15);
    word(s, '霊長類最強', { t: 0.42, font: 'cjk', weight: 900, fill: '#F2E4C8', stroke: '#3B2A20', w: 1.3, where: 'above', hold: 0.42 });
  },

  // Piccolo — the weighted cape and turban hit the floor like boulders (the pedestal shudders), then Makankosappo: a drilling beam wrapped in a spiral.
  piccolo: (s) => {
    const F = ground(s, -0.82, 0.32, 0);
    const g = upright(s, F);
    const white = solidMat(s, '#F2F0EA', { metal: 0, rough: 0.7 });
    const cape = new THREE.Group();
    g.add(cape);
    const capeGeo = new THREE.PlaneGeometry(0.46, 0.62, 4, 6);
    const pos = capeGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) / 0.46) * Math.PI * 3) * 0.025);
    capeGeo.computeVertexNormals();
    prop(s, capeGeo, white, [0, 0.31, 0], cape);
    const pad = solidMat(s, '#D8D4CA', { metal: 0.1, rough: 0.5 });
    for (const sx of [-1, 1]) prop(s, new THREE.BoxGeometry(0.14, 0.05, 0.12), pad, [sx * 0.16, 0.62, 0], cape);
    const turban = prop(s, new THREE.CylinderGeometry(0.1, 0.11, 0.1, 16), white, [0.32, 0.05, 0.05], g);
    prop(s, new THREE.CylinderGeometry(0.035, 0.035, 0.04, 10), solidMat(s, '#5E2C8C', { metal: 0.2, rough: 0.4 }), [0, 0.02, 0.105], turban).rotation.x = Math.PI / 2;
    cape.position.y = 0.9;
    turban.position.y = 1.1;
    popIn(s, g, 0, 0.08, 1.3, 'power1.out');
    s.tl.to(cape.position, { y: 0.0, duration: 0.18, ease: 'power3.in' }, 0);
    s.tl.to(cape.rotation, { x: -Math.PI / 2, duration: 0.18, ease: 'power3.in' }, 0);
    s.tl.to(turban.position, { y: 0.05, duration: 0.2, ease: 'power3.in' }, 0.04);
    s.at(0.19, () => {
      smoke(s, F, { count: 10, color: ['#B8B0A2', '#8C877F'], spread: 0.3, size: [0.18, 0.32], rise: [0.2, 0.6], opacity: [0.25, 0.4] });
      s.fx.crack(V(F.x, s.disc.y + 0.004, F.z), { color: '#C9F0A0', radius: 0.42, duration: 0.6, intensity: 1.2 });
      s.fx.shake(0.22);
      s.fx.shock(F, { strength: 0.02, radius: 0.4, duration: 0.35 });
      s.fx.sfx('card_place', { volume: 0.55, rate: 0.55 });
    });
    s.drop(g, 1.05, 0.2);

    const A = s.p(0.48, 0.55, 0.3);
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
      s.fx.beam(A, B, { color: '#FFF2A8', width: 0.035, duration: 0.42, attack: 0.03, intensity: 5 });
      s.fx.light(A, { color: '#FFE97A', intensity: 14, duration: 0.4 });
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.35 });
    });
    const coil = prop(s, new THREE.SphereGeometry(0.02, 6, 4), glowMat(s, '#E9C8FF', { intensity: 3 }).material, A);
    coil.visible = false;
    const st = { u: 0 };
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.5, () => {
      coil.visible = true;
      stop = s.fx.trail(coil, { color: '#C99BFF', width: 0.035, length: 40, intensity: 2.4 });
    });
    s.tl.to(
      st,
      {
        u: 1,
        duration: 0.32,
        ease: 'power1.in',
        onUpdate: () => {
          const a = st.u * TAU * 7;
          coil.position.copy(A).addScaledVector(ax, st.u * len * 0.8).addScaledVector(u, Math.cos(a) * 0.09).addScaledVector(w2, Math.sin(a) * 0.09);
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

    const fist = sprite(s, { draw: drawFist('#C9A24A', '#9E7C30', '#1F1C24', '#FFE3A0'), w: 1.25, px: 512, at: s.p(0, -0.2, -0.4), blend: 'alpha', opacity: 0 });
    const top = s.p(0, 1.4, -0.4);
    s.tl.to(fist.mat, { opacity: 0.95, duration: 0.15 }, 0.28);
    s.tl.to(fist.obj.position, { x: top.x, y: top.y, z: top.z, duration: 0.34, ease: 'power3.out' }, 0.28);
    s.at(0.36, () => streaks(s, s.p(0, 0.4, -0.4), s.up, { count: 14, color: ['#FFE3A0', '#FFFFFF'], spread: [0.3, 0.4, 0.05] }));
    s.at(0.62, () => {
      s.fx.pillar(ground(s, 0, -0.75, 0.0), { color: '#FFE3A0', radius: 0.42, height: 7, duration: 0.6, intensity: 2.4, swirl: 0.2 });
      glint(s, top, { color: '#FFF6D8', size: 0.6 });
      s.fx.flash('#FFF0C8', 0.18, 0.3);
      s.fx.light(top, { color: '#FFE3A0', intensity: 20, duration: 0.55, distance: 5 });
      motes(s, top, { color: ['#FFF6D8', '#FFE3A0'], count: 24, spread: [0.5, 1.2, 0.2], speed: [0.2, 0.8] });
      s.fx.sfx('mythic_star', { volume: 0.35, rate: 0.8 });
    });
    s.drop(fist.obj, 1.05, 0.22);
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
    const pink = solidMat(s, '#FFC2DC', { metal: 0.3, rough: 0.1, emissive: '#F07AAE', emissiveIntensity: 1.1 });
    const shardGeo = new THREE.TetrahedronGeometry(0.06);
    const G = s.p(0.95, 0.45, 0.22);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU + s.rng() * 0.4;
      const r = 0.7 + s.rng() * 0.5;
      const from = s.p(0.95 + Math.cos(a) * r, 0.45 + Math.sin(a) * r * 0.8, 0.22 + (s.rng() - 0.5) * 0.4);
      const sh = prop(s, shardGeo, pink, from);
      sh.rotation.set(s.rng() * 6, s.rng() * 6, 0);
      const t = s.rng() * 0.06;
      s.tl.to(sh.position, { x: G.x, y: G.y, z: G.z, duration: 0.3, ease: 'power3.in' }, t);
      s.tl.to(sh.rotation, { x: 0, y: 0, duration: 0.3, ease: 'power2.in' }, t);
      s.drop(sh, 0.37, 0.02);
    }
    s.at(0, () => streaks(s, G, s.up, { count: 6, color: ['#FFD2E6', '#FFFFFF'], spread: 0.6 }));
    const gem = stage(s, 0.95, 0.45, 0.22);
    const dia = prop(s, new THREE.OctahedronGeometry(0.3, 0), pink, undefined, gem);
    dia.scale.set(1, 1.3, 1);
    popIn(s, gem, 0.36, 0.16, 1, 'back.out(3)');
    s.tl.to(dia.rotation, { y: 4, duration: 0.6, ease: 'power2.out' }, 0.36);
    s.at(0.38, () => {
      glint(s, G, { color: '#FFFFFF', size: 0.55 });
      sparks(s, G, { count: 18, color: ['#FFD2E6', '#F07AAE', '#FFFFFF'], speed: [2, 4.5] });
      s.fx.light(G, { color: '#F07AAE', intensity: 12, duration: 0.4 });
      s.fx.sfx('mythic_glass', { volume: 0.3, rate: 0.7 });
    });
    word(s, 'ドラララ!', { t: 0.5, font: 'cjk', weight: 900, fill: '#FFB6D6', stroke: '#2E3A78', skew: -0.12, w: 1.3, at: s.p(-0.85, 0.9, 0.15), hold: 0.35 });
    s.at(0.5, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.8 }));
    s.drop(gem, 0.98, 0.2);
  },

  // Pain (Nagato) — the Rinnegan opens behind him, 神羅天征 blows everything away, and black chakra receivers rain down to pin the floor.
  'pain-nagato': (s) => {
    const eye = sprite(s, { draw: drawRinnegan, w: 1.5, px: 512, at: s.p(0, 0.25, -0.9), blend: 'alpha', opacity: 0 });
    s.tl.to(eye.mat, { opacity: 0.9, duration: 0.18 }, 0);
    s.tl.fromTo(eye.obj.scale, { x: 1, y: 0.05, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power3.out', immediateRender: false }, 0);
    s.tl.to(eye.mesh.rotation, { z: 0.6, duration: 0.8, ease: 'power1.out' }, 0);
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
    s.drop(eye.obj, 0.5, 0.2);
    const rodMat = solidMat(s, '#141218', { metal: 0.7, rough: 0.35, emissive: '#3A2A60', emissiveIntensity: 0.4 });
    const rodGeo = new THREE.CylinderGeometry(0.018, 0.018, 0.7, 8).translate(0, 0.35, 0);
    const spots: readonly (readonly [number, number])[] = [[-0.62, 0.42], [0.66, 0.36], [-0.3, 0.62], [0.35, 0.6]];
    spots.forEach(([x, z], i) => {
      const land = ground(s, x, z, 0);
      const g = s.fx.add(new THREE.Group());
      g.position.copy(land);
      const rod = prop(s, rodGeo, rodMat, undefined, g);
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
      s.drop(g, 1.05, 0.2);
    });
    s.at(0.6, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.4 }));
  },

  // Gaara — a river of sand coils up around the slab and clamps shut (Sabaku Sōsō); the red 愛 he carved on his brow burns above.
  gaara: (s) => {
    const em = s.fx.add(new THREE.Object3D());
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
    const cardMat = spriteMat(s, tex, { blend: 'alpha' });
    const geo = new THREE.PlaneGeometry(0.42, 0.26);
    const spots: readonly (readonly [number, number])[] = [[-0.9, 0.6], [0.92, 0.75], [0.88, -0.1]];
    spots.forEach(([x, y], i) => {
      const g = stage(s, x, y, 0.2);
      const m = prop(s, geo, cardMat, undefined, g);
      m.rotation.z = (s.rng() - 0.5) * 0.5;
      popIn(s, g, 0.3 + i * 0.04, 0.12);
      const t = 0.5 + i * 0.08;
      s.at(t, () => {
        const at = s.p(x, y, 0.22);
        s.fx.slash(at, { color: '#FF3B3B', angle: -0.7 + i, length: 0.6, width: 0.045, duration: 0.14, facing: 'camera', intensity: 3 });
        flakes(s, at, { count: 12, shape: 'square', color: ['#F4F2EC', '#C21E2E', '#9AA0A8'], speed: [1, 2.5], cone: Math.PI, gravity: 3, spread: 0.12, size: [0.03, 0.06], life: [0.5, 0.9] });
        if (i === 2) s.fx.shake(0.14);
      });
      s.tl.to(g.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.05 }, t + 0.02);
      s.drop(g, t + 0.08, 0.02);
    });
    s.at(0.5, () => s.fx.sfx('clash_hit', { volume: 0.32, rate: 1.3 }));
    s.at(0.75, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * 0.1, 0.55, 0.25), { color: '#FF5A5A', size: 0.2 });
    });
  },

  // Albedo — black wings unfurl behind the Overseer in a fall of dark feathers, and a heart burns for her one and only: モモンガ様♡.
  albedo: (s) => {
    const tex = canvasTex(s, drawWing, 512, 0.75);
    const wings = [-1, 1].map((sx) => {
      const { root, arm } = pivot(s, sx * 0.18, 0.35, -0.35);
      const mat = spriteMat(s, tex, { blend: 'alpha', opacity: 0 });
      const m = prop(s, new THREE.PlaneGeometry(1.3, 0.975), mat, [0.6, 0.12, 0], arm);
      m.renderOrder = 29;
      arm.scale.x = sx;
      arm.rotation.z = -1.1;
      s.tl.to(mat, { opacity: 1, duration: 0.12 }, 0);
      s.tl.to(arm.rotation, { z: 0.08, duration: 0.32, ease: 'back.out(1.6)' }, 0);
      s.tl.to(arm.rotation, { z: -0.04, duration: 0.25, ease: 'sine.inOut', yoyo: true, repeat: 1 }, 0.4);
      return root;
    });
    s.at(0, () => s.fx.sfx('mythic_wings', { volume: 0.38, rate: 0.85 }));
    s.at(0.22, () => {
      flakes(s, s.p(0, 0.6, -0.3), { count: 30, shape: 'feather', color: ['#121016', '#2C2636', '#4A3A5C'], spread: [1.2, 0.4, 0.2], speed: [0.4, 1.4], gravity: 0.9, size: [0.05, 0.09], life: [1.0, 1.5] });
      s.fx.light(s.p(0, 0.4, 0.4), { color: '#B48CFF', intensity: 8, duration: 0.5 });
    });
    for (const w of wings) s.drop(w, 0.95, 0.25);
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
    emblem(s, heart, { t: 0.45, w: 0.7, at: s.p(0.78, 0.95, 0.25), blend: 'alpha', hold: 0.42, drift: 1.15 });
    s.at(0.45, () => s.fx.sfx('rarity_rare', { volume: 0.25, rate: 1.5 }));
  },

  // Thorkell — a whole tree trunk comes spinning in from off-screen and splinters beside the slab; he's laughing about it.
  thorkell: (s) => {
    const bark = solidMat(s, '#6B4A2E', { metal: 0.05, rough: 0.85 });
    const log = s.fx.add(new THREE.Group());
    prop(s, new THREE.CylinderGeometry(0.12, 0.14, 1.1, 10), bark, undefined, log);
    const cut = solidMat(s, '#D9B98A', { metal: 0, rough: 0.7 });
    prop(s, new THREE.CircleGeometry(0.12, 10), cut, [0, 0.551, 0], log).rotation.x = -Math.PI / 2;
    const hit = s.p(-0.9, -0.3, 0.15);
    fly(s, log, { from: s.p(2.6, 1.7, -0.3), to: hit, t: 0, dur: 0.34, arc: 0.25, ease: 'power1.in', spin: [0, 0, 16] });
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
    const tex = canvasTex(s, drawPercent(steps[0]!), 512, 0.4);
    const ctr = sprite(s, { draw: () => {}, w: 0.9, aspect: 0.4, at: s.p(0.95, 0.55, 0.2), blend: 'alpha', opacity: 0 });
    ctr.mat.map = tex;
    s.tl.set(ctr.mat, { opacity: 1 }, 0);
    popIn(s, ctr.obj, 0, 0.14);
    steps.forEach((pct, i) => {
      const t = i * 0.11;
      if (i) s.at(t, () => repaint(tex, drawPercent(pct)));
      s.tl.fromTo(ctr.obj.scale, { x: 1.18, y: 1.18, z: 1.18 }, { x: 1, y: 1, z: 1, duration: 0.1, ease: 'power2.out', immediateRender: false }, t);
      s.at(t, () => {
        s.fx.shockwave(s.p(0, 0.1, -0.1), { facing: 'camera', radius: 0.9 + i * 0.25, color: i === 4 ? '#C9E07A' : '#8A9A5A', duration: 0.3, thickness: 0.04, intensity: 1.8 });
        if (i < 4) s.fx.shake(0.05 + i * 0.02);
      });
    });
    s.at(0, () => s.fx.sfx('mythic_charge', { volume: 0.3, rate: 0.8 }));
    s.at(0.44, () => {
      s.fx.sphere(s.p(0, 0.1, -1.2), { color: '#3A4A22', radius: 1.0, duration: 0.5, mode: 'void', intensity: 1.5 });
      embers(s, s.p(0, -0.2, 0), { count: 20, color: ['#C9E07A', '#5A6B3A'], spread: 0.6, rise: [1, 2.4] });
      smoke(s, s.p(0, -0.6, -0.2), { count: 10, color: ['#2A2E22', '#1A1A1A'], spread: 0.6, opacity: [0.3, 0.45] });
      s.fx.shake(0.22);
      s.fx.shock(s.center, { strength: 0.03, radius: 0.6, duration: 0.4 });
      s.fx.light(s.center, { color: '#B8D068', intensity: 16, duration: 0.45 });
      s.fx.sfx('mythic_punch', { volume: 0.4, rate: 0.75 });
    });
    s.drop(ctr.obj, 0.95, 0.2);
    const sh = sprite(s, { draw: drawShades, w: 0.52, aspect: 0.32, at: s.p(0, 1.02, 0.2), blend: 'alpha', opacity: 0 });
    s.tl.set(sh.mat, { opacity: 1 }, 0.5);
    popIn(s, sh.obj, 0.5, 0.12);
    s.at(0.68, () => glint(s, s.p(-0.14, 1.06, 0.24), { color: '#FFFFFF', size: 0.26 }));
    s.drop(sh.obj, 0.98, 0.2);
  },

  // Padre Gascoigne — his daughter's music box chimes on the floor, notes drift up... and his hunter's axe cleaves through the tune.
  'padre-gascoigne': (s) => {
    const F = ground(s, -0.78, 0.38, 0);
    const g = upright(s, F);
    const wood = solidMat(s, '#5A3420', { metal: 0.1, rough: 0.45 });
    const brass = solidMat(s, '#C9A45A', { metal: 0.85, rough: 0.3 });
    prop(s, new THREE.BoxGeometry(0.26, 0.12, 0.18), wood, [0, 0.06, 0], g);
    const lidPiv = s.fx.add(new THREE.Group(), g);
    lidPiv.position.set(0, 0.12, -0.09);
    prop(s, new THREE.BoxGeometry(0.27, 0.03, 0.19), wood, [0, 0.015, 0.095], lidPiv);
    prop(s, new THREE.CylinderGeometry(0.015, 0.015, 0.06, 8), brass, [0.1, 0.15, 0], g);
    popIn(s, g, 0, 0.14, 2.0);
    s.tl.to(lidPiv.rotation, { x: -1.6, duration: 0.2, ease: 'power2.out' }, 0.06);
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
      const t = 0.1 + i * 0.07;
      n.visible = false;
      s.at(t, () => {
        n.visible = true;
      });
      const to = top.clone().addScaledVector(s.up, 0.5 + i * 0.08).addScaledVector(s.right, (i % 2 ? 1 : -1) * 0.18);
      s.tl.to(n.position, { x: to.x, y: to.y, z: to.z, duration: 0.5, ease: 'sine.out' }, t);
      s.drop(n, 0.5, 0.06);
    }
    s.at(0.1, () => s.fx.sfx('rarity_rare', { volume: 0.25, rate: 1.7 }));
    s.at(0.48, () => {
      s.fx.slash(s.p(-0.4, 0.6, 0.3), { color: '#E8D8C0', angle: -0.9, length: 2.2, width: 0.09, duration: 0.2, facing: 'camera', intensity: 3, curve: 0.6 });
      burst(s, { count: 22, at: s.p(-0.75, 0.15, 0.3), spread: 0.15, velocity: { dir: dir(s, -1, -0.3, 0.4), cone: 0.8, speed: [1, 3] }, life: [0.4, 0.8], size: [0.03, 0.06], color: ['#8A1C1C', '#5A0E0E', '#B32626'], gravity: 6, drag: 1, shape: 'dot', blend: 'alpha', intensity: [0.9, 1] });
      s.fx.shake(0.18);
      s.fx.light(s.p(-0.4, 0.4, 0.3), { color: '#FFD0A0', intensity: 10, duration: 0.3 });
      s.fx.sfx('vfx_slash', { volume: 0.4, rate: 0.7 });
    });
    s.tl.to(lidPiv.rotation, { x: 0, duration: 0.08, ease: 'power3.in' }, 0.5);
    s.drop(g, 0.95, 0.2);
  },

  // Lady — Kalina Ann kicks back and a rocket screams off to burst behind the slab; then Dante's unpaid IOU flutters down.
  lady: (s) => {
    const { root, arm } = pivot(s, -0.95, 0.2, 0.3);
    arm.rotation.z = -0.35;
    const steel = solidMat(s, '#3C4450', { metal: 0.8, rough: 0.35, emissive: '#2F6FD0', emissiveIntensity: 0.15 });
    prop(s, new THREE.CylinderGeometry(0.07, 0.07, 0.7, 12), steel, [0, 0, 0], arm).rotation.z = Math.PI / 2;
    prop(s, new THREE.BoxGeometry(0.12, 0.14, 0.08), steel, [-0.08, -0.1, 0], arm);
    const blade = prop(s, new THREE.ConeGeometry(0.025, 0.28, 4), solidMat(s, '#E6E8EC', { metal: 0.95, rough: 0.15 }), [0.49, -0.05, 0], arm);
    blade.rotation.z = -Math.PI / 2;
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0.36, 0, 0);
    arm.add(muzzle);
    popIn(s, root, 0, 0.12, 1.3);
    const rocket = s.fx.add(new THREE.Group());
    prop(s, new THREE.ConeGeometry(0.045, 0.16, 8), solidMat(s, '#C62828', { metal: 0.5, rough: 0.4 }), [0, 0.08, 0], rocket);
    prop(s, new THREE.CylinderGeometry(0.04, 0.04, 0.14, 8), steel, [0, -0.06, 0], rocket);
    rocket.visible = false;
    const boom = s.p(0.9, 0.95, -1.0);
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
    s.tl.to(arm.position, { x: -0.08, duration: 0.05, yoyo: true, repeat: 1 }, 0.16);
    s.at(0.16, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.7 }));
    s.tl.to(rocket.position, { x: boom.x, y: boom.y, z: boom.z, duration: 0.24, ease: 'power1.in' }, 0.16);
    s.at(0.4, () => {
      stop?.(0.2);
      rocket.visible = false;
      s.fx.sphere(boom, { color: '#FFB347', radius: 0.6, duration: 0.4, mode: 'energy', intensity: 2.6 });
      sparks(s, boom, { count: 26, color: ['#FFE6B0', '#FF7A3C'], speed: [3, 6] });
      smoke(s, boom, { count: 10, color: ['#4A4440', '#2E2A28'], spread: 0.4, opacity: [0.3, 0.45] });
      s.fx.light(boom, { color: '#FF9A3C', intensity: 20, duration: 0.45, distance: 5 });
      s.fx.shake(0.2);
      s.fx.sfx('mythic_explosion', { volume: 0.4, rate: 1.2 });
    });
    s.drop(rocket, 0.45, 0.02);
    s.drop(root, 0.8, 0.2);
    const note = sprite(s, { draw: drawIOU, w: 0.62, aspect: 0.62, px: 256, at: s.p(0.8, 1.35, 0.25), blend: 'alpha', opacity: 0 });
    s.tl.set(note.mat, { opacity: 1 }, 0.5);
    const lo = s.p(0.72, 0.55, 0.25);
    s.tl.to(note.obj.position, { x: lo.x, y: lo.y, z: lo.z, duration: 0.55, ease: 'sine.in' }, 0.5);
    s.tl.to(note.mesh.rotation, { z: 0.35, duration: 0.18, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0.5);
    s.drop(note.obj, 1.02, 0.2);
  },
  // King K. Rool — fake end credits roll above the slab ("THE END")... then he springs back and his crown boomerangs around the pedestal.
  'king-k-rool': (s) => {
    const cr = sprite(s, { draw: drawCredits, w: 1.5, aspect: 0.42, px: 512, at: s.p(0, 0.6, 0.28), blend: 'alpha', opacity: 0 });
    s.tl.to(cr.mat, { opacity: 1, duration: 0.15 }, 0);
    const up = s.p(0, 1.15, 0.28);
    s.tl.to(cr.obj.position, { x: up.x, y: up.y, z: up.z, duration: 0.36, ease: 'none' }, 0);
    s.at(0, () => s.fx.sfx('rarity_rare', { volume: 0.22, rate: 0.75 }));
    s.tl.to(cr.mesh.rotation, { z: -0.5, duration: 0.18, ease: 'power2.in' }, 0.36);
    const fall = s.p(0.4, -0.2, 0.28);
    s.tl.to(cr.obj.position, { x: fall.x, y: fall.y, z: fall.z, duration: 0.25, ease: 'power2.in' }, 0.36);
    s.drop(cr.obj, 0.5, 0.12);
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
    crown.scale.setScalar(1.4);
    crown.visible = false;
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.38, () => {
      crown.visible = true;
      stop = s.fx.trail(crown, { color: '#FFD76A', width: 0.08, length: 14, intensity: 1.8 });
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.9 });
    });
    orbit(s, [crown], { t: 0.38, dur: 0.5, radius: [0.5, 1.2], speed: 13, center: s.p(0, 0.05, 0), axisA: s.right, axisB: s.toCam, squash: 0.8, phase: -1.2 });
    s.tl.to(crown.rotation, { y: 18, duration: 0.5, ease: 'none' }, 0.38);
    s.at(0.88, () => {
      stop?.(0.2);
      glint(s, crown.position, { color: '#FFF4C0', size: 0.35 });
    });
    s.drop(crown, 0.9, 0.15);
  },

  // Godfrey — the axe is flung aside, the lion shrugged off: HOARAH LOUX, WARRIOR! and an Earthshaker stomp cracks the floor in gold.
  godfrey: (s) => {
    const steel = solidMat(s, '#B8A070', { metal: 0.9, rough: 0.3, emissive: '#5A3A22', emissiveIntensity: 0.2 });
    const axe = s.fx.add(new THREE.Group());
    prop(s, new THREE.CylinderGeometry(0.025, 0.025, 1.0, 8), solidMat(s, '#4A3020', { metal: 0.1, rough: 0.6 }), undefined, axe);
    const bladePts: [number, number][] = [];
    for (let i = 0; i <= 10; i++) {
      const a = -1.2 + (i / 10) * 2.4;
      bladePts.push([0.06 + Math.cos(a) * 0.26, Math.sin(a) * 0.26]);
    }
    bladePts.push([0.04, 0.08], [0.04, -0.08]);
    prop(s, shapeGeo(bladePts, 0.03, 0.006), steel, [0.12, 0.38, 0], axe);
    const from = s.p(-0.85, 0.3, 0.2);
    fly(s, axe, { from, to: s.p(-2.8, 1.5, -0.4), t: 0, dur: 0.4, arc: 0.3, ease: 'power1.in', spin: [0, 0, 14] });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.32, rate: 0.6 }));
    s.drop(axe, 0.42, 0.02);
    word(s, 'HOARAH LOUX, WARRIOR!', { t: 0.22, fill: '#F2D27A', stroke: '#3A2414', halo: '#D9A93A', w: 1.9, aspect: 0.16, where: 'above', hold: 0.42 });
    const F = ground(s, 0, 0.1, 0.006);
    s.at(0.5, () => {
      s.fx.shockwave(F, { facing: 'y', radius: 2.6, color: '#FFD36B', duration: 0.5, thickness: 0.12, intensity: 3 });
      for (const [x, z] of [[-0.6, 0.3], [0.6, 0.3], [0, 0.55]] as const) s.fx.crack(ground(s, x, z, 0.004), { color: '#FFC94A', radius: 0.45, duration: 0.7, intensity: 2, scale: 3 });
      shards(s, F, { count: 22, color: ['#6B5F55', '#9A8E80', '#D9A93A'], speed: [1.5, 3.5], size: [0.03, 0.07] });
      embers(s, F, { count: 26, color: ['#FFE3A0', '#D9A93A'], spread: 0.9, rise: [0.6, 1.8] });
      s.fx.shake(0.25);
      s.fx.hitStop(0.05);
      s.fx.shock(F, { strength: 0.035, radius: 0.6, duration: 0.45 });
      s.fx.light(s.p(0, -0.5, 0.4), { color: '#FFC94A', intensity: 22, duration: 0.5, distance: 5 });
      s.fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.8 });
    });
  },

  // Baldur — Freya's ward of runes rings him, untouchable... until a mistletoe dart flies in and the spell shatters: he finally feels it.
  baldur: (s) => {
    const ward = sprite(s, { draw: drawWard, w: 2.1, px: 512, at: s.p(0, 0.05, -0.2), blend: 'add', opacity: 0 });
    s.tl.to(ward.mat, { opacity: 0.8, duration: 0.16 }, 0);
    s.tl.to(ward.mesh.rotation, { z: -1.4, duration: 0.5, ease: 'none' }, 0);
    const dart = sprite(s, { draw: drawMistletoe, w: 0.55, at: s.p(-2.2, 0.6, 0.3), blend: 'alpha', opacity: 1 });
    const hit = s.p(-0.82, 0.35, 0.1);
    dart.obj.visible = false;
    fly(s, dart.obj, { from: s.p(-2.2, 0.75, 0.3), to: hit, t: 0.22, dur: 0.18, ease: 'power1.in' });
    s.at(0.22, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.4 }));
    s.at(0.4, () => {
      shards(s, hit, { count: 36, color: ['#D8F5B8', '#9FE07A', '#FFFFFF'], speed: [1.5, 4], size: [0.04, 0.08] });
      s.fx.sphere(s.center, { color: '#FF3B3B', radius: 0.95, duration: 0.25, mode: 'shell', intensity: 1.6 });
      glint(s, hit, { size: 0.5 });
      s.fx.flash('#FFD0D0', 0.15, 0.25);
      s.fx.shake(0.16);
      s.fx.light(s.center, { color: '#FF6A5A', intensity: 14, duration: 0.35 });
      s.fx.sfx('mythic_glass', { volume: 0.42, rate: 0.95 });
    });
    s.tl.set(ward.mat, { opacity: 0 }, 0.4);
    s.drop(ward.obj, 0.42, 0.02);
    s.drop(dart.obj, 0.75, 0.15);
  },

  // King Dedede — the royal mallet swings over his head and slams the floor: a bounce, a ring and Dream Land stars everywhere.
  'king-dedede': (s) => {
    const { root, arm } = pivot(s, 0.9, -0.55, 0.15);
    const wood = solidMat(s, '#B07A42', { metal: 0.05, rough: 0.6 });
    const band = solidMat(s, '#FBC02D', { metal: 0.85, rough: 0.3 });
    prop(s, new THREE.CylinderGeometry(0.025, 0.03, 0.85, 8).translate(0, 0.425, 0), wood, undefined, arm);
    const head = new THREE.Group();
    head.position.set(0, 0.9, 0);
    arm.add(head);
    prop(s, new THREE.CylinderGeometry(0.15, 0.15, 0.36, 16), wood, undefined, head).rotation.z = Math.PI / 2;
    for (const x of [-0.16, 0.16]) prop(s, new THREE.CylinderGeometry(0.155, 0.155, 0.04, 16), band, [x, 0, 0], head).rotation.z = Math.PI / 2;
    arm.rotation.z = 1.9;
    popIn(s, root, 0, 0.12);
    s.tl.to(arm.rotation, { z: 2.3, duration: 0.14, ease: 'power1.out' }, 0.04);
    s.tl.to(arm.rotation, { z: -1.45, duration: 0.18, ease: 'power3.in' }, 0.18);
    s.at(0.18, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.65 }));
    s.at(0.36, () => {
      const p = worldOf(head);
      s.fx.shockwave(V(p.x, s.disc.y + 0.01, p.z), { facing: 'y', radius: 1.3, color: '#FFE36B', duration: 0.4, thickness: 0.08, intensity: 2.6 });
      flakes(s, p, { count: 18, shape: 'star', color: ['#FFE36B', '#FFF6C0', '#FF9AC8'], speed: [1.5, 3.2], cone: 1.0, gravity: 3, spread: 0.1, size: [0.06, 0.1], blend: 'add', life: [0.6, 1.0] });
      smoke(s, p, { count: 5, color: ['#E8E0D0', '#C8C0B0'], size: [0.14, 0.24], opacity: [0.2, 0.3] });
      s.fx.shake(0.22);
      s.fx.hitStop(0.04);
      s.fx.light(p, { color: '#FFE36B', intensity: 12, duration: 0.3 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.7 });
    });
    s.tl.to(arm.rotation, { z: -1.1, duration: 0.12, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.36);
    const starMat = solidMat(s, '#FFD84A', { metal: 0.6, rough: 0.3, emissive: '#FBC02D', emissiveIntensity: 0.7 });
    const starGeo = shapeGeo(starShape(0.11, 0.05), 0.03, 0.008);
    [-1, 0, 1].forEach((k, i) => {
      const st = prop(s, starGeo, starMat);
      st.visible = false;
      fly(s, st, { from: s.p(1.1, -0.6, 0.3), to: s.p(1.1 + k * 0.55, 0.1 - Math.abs(k) * 0.3, 0.3), t: 0.38 + i * 0.03, dur: 0.4, arc: 0.35, ease: 'power1.out', spin: [0, 6, 10] });
      s.drop(st, 0.9, 0.15);
    });
    s.drop(root, 0.85, 0.2);
  },

  // Vi — two hextech gauntlets clap together above her head with a clang, then Vault Breaker: a pink hex-shock and her "VI".
  vi: (s) => {
    const plate = solidMat(s, '#6E6A78', { metal: 0.85, rough: 0.3, emissive: '#E0457B', emissiveIntensity: 0.2 });
    const core = glowMat(s, '#FF7AB0', { intensity: 3 });
    const fists = [-1, 1].map((sx) => {
      const g = stage(s, sx * 1.2, 1.05, 0.2);
      prop(s, new THREE.BoxGeometry(0.3, 0.26, 0.24), plate, undefined, g);
      prop(s, new THREE.BoxGeometry(0.08, 0.28, 0.26), plate, [-sx * 0.15, 0, 0], g);
      const c = prop(s, new THREE.CylinderGeometry(0.06, 0.06, 0.02, 6), core.material, [0, 0, 0.125], g);
      c.rotation.x = Math.PI / 2;
      for (let i = 0; i < 4; i++) prop(s, new THREE.BoxGeometry(0.05, 0.05, 0.05), plate, [sx * 0.165, 0.09 - i * 0.06, 0.05], g);
      popIn(s, g, 0, 0.12);
      const to = s.p(sx * 0.17, 1.05, 0.2);
      s.tl.to(g.position, { x: to.x, y: to.y, z: to.z, duration: 0.14, ease: 'power3.in' }, 0.1);
      const back = s.p(sx * 0.32, 1.05, 0.2);
      s.tl.to(g.position, { x: back.x, y: back.y, z: back.z, duration: 0.2, ease: 'power2.out' }, 0.26);
      return g;
    });
    const C = s.p(0, 1.05, 0.25);
    s.at(0.24, () => {
      sparks(s, C, { count: 24, color: ['#FFD0E4', '#F5A623', '#FFFFFF'], speed: [2.5, 5.5] });
      glint(s, C, { size: 0.5 });
      s.fx.light(C, { color: '#FF7AB0', intensity: 12, duration: 0.25 });
      s.fx.shake(0.12);
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.1 });
    });
    s.at(0.46, () => {
      s.fx.shockwave(s.p(0, 0.2, 0), { facing: 'camera', radius: 2.4, color: '#FF7AB0', duration: 0.45, thickness: 0.08, intensity: 2.8 });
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
    const rock = prop(s, new THREE.IcosahedronGeometry(0.34, 0), rockMat, s.p(2.2, -0.35, 0.0));
    const stop = s.p(0.98, -0.32, 0.05);
    s.tl.to(rock.position, { x: stop.x, y: stop.y, z: stop.z, duration: 0.3, ease: 'power2.out' }, 0);
    s.tl.to(rock.rotation, { z: 3.5, x: 0.6, duration: 0.3, ease: 'power2.out' }, 0);
    s.at(0, () => s.fx.sfx('mythic_rumble', { volume: 0.32, rate: 1.2 }));
    const fist = sprite(s, { draw: drawFist('#E3B48C', '#C08F68', '#2E2418'), w: 0.5, at: s.p(0.15, -0.25, 0.45), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.3);
    const f1 = s.p(0.68, -0.3, 0.38);
    s.tl.to(fist.obj.position, { x: f1.x, y: f1.y, z: f1.z, duration: 0.07, ease: 'power3.in' }, 0.3);
    s.at(0.37, () => {
      shards(s, stop, { count: 34, color: ['#5A524A', '#7A7068', '#3A342E'], speed: [1.5, 4], size: [0.05, 0.11] });
      embers(s, stop, { count: 22, color: ['#FFB067', '#FF5A1F'], spread: 0.25, rise: [0.6, 2] });
      sparks(s, stop, { count: 18, color: ['#FFE0A0', '#FF7A3C'], dir: s.right, cone: 1.0, speed: [3, 6] });
      s.fx.sphere(stop, { color: '#FF8A3D', radius: 0.32, duration: 0.2, mode: 'energy', intensity: 2.6 });
      s.fx.shake(0.22);
      s.fx.hitStop(0.05);
      s.fx.light(stop, { color: '#FF7A3C', intensity: 16, duration: 0.4 });
      s.fx.sfx('mythic_punch', { volume: 0.42, rate: 0.95 });
    });
    s.tl.set(rockMat, { opacity: 0 }, 0.37);
    s.drop(rock, 0.39, 0.02);
    s.drop(fist.obj, 0.62, 0.15);
  },

  // Knuckles — the Master Emerald rises glowing behind the guardian, then his spiked glove drives an uppercut through the frame.
  knuckles: (s) => {
    const g = stage(s, 0, -0.3, -0.75);
    const em = solidMat(s, '#2EE07A', { metal: 0.3, rough: 0.1, emissive: '#1BAF55', emissiveIntensity: 0.9 });
    prop(s, new THREE.CylinderGeometry(0.34, 0.34, 0.22, 8), em, undefined, g);
    prop(s, new THREE.ConeGeometry(0.34, 0.24, 8), em, [0, 0.23, 0], g);
    prop(s, new THREE.ConeGeometry(0.34, 0.24, 8), em, [0, -0.23, 0], g).rotation.x = Math.PI;
    g.rotateX(0.25);
    const top = s.p(0, 1.15, -0.75);
    popIn(s, g, 0, 0.18);
    s.tl.to(g.position, { x: top.x, y: top.y, z: top.z, duration: 0.4, ease: 'power2.out' }, 0);
    s.tl.to(g.rotation, { y: '+=2.2', duration: 0.9, ease: 'power1.out' }, 0);
    s.at(0.36, () => {
      glint(s, top, { color: '#D8FFE8', size: 0.6 });
      motes(s, top, { color: ['#8CFFB8', '#2EE07A'], count: 22, spread: 0.45 });
      s.fx.light(top, { color: '#2EE07A', intensity: 14, duration: 0.5 });
      s.fx.sfx('mythic_star', { volume: 0.3, rate: 1.1 });
    });
    s.drop(g, 0.95, 0.2);
    const glove = sprite(s, { draw: drawSpikedGlove, w: 0.8, at: s.p(0.82, -1.1, 0.35), blend: 'alpha', opacity: 0 });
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
    emblem(s, drawHelmet, { t: 0, w: 0.5, where: 'above', blend: 'alpha', hold: 0.55, drift: 1.08 });
    s.at(0.06, () => glint(s, s.p(0.1, 1.12, 0.1), { color: '#FFFFFF', size: 0.3 }));
    const gunMat = solidMat(s, '#5A5A64', { metal: 0.85, rough: 0.25, emissive: '#3B3330', emissiveIntensity: 0.4 });
    const guns = [-1, 1].map((sx) => {
      const { root, arm } = pivot(s, sx * 0.85, 0.05, 0.3);
      prop(s, new THREE.BoxGeometry(0.28, 0.07, 0.05), gunMat, [sx * 0.07, 0.03, 0], arm);
      prop(s, new THREE.BoxGeometry(0.07, 0.15, 0.045), gunMat, [-sx * 0.04, -0.06, 0], arm).rotation.z = sx * 0.25;
      arm.rotation.z = sx * 0.35;
      popIn(s, root, 0.12, 0.12, 1.9);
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
    const A = s.p(-0.98, 0.62, 0.15);
    const green = sprite(s, { draw: drawOmnitrix('#4CFF5A'), w: 0.55, at: A, blend: 'alpha', opacity: 0 });
    s.tl.set(green.mat, { opacity: 1 }, 0);
    popIn(s, green.obj, 0, 0.16);
    s.at(0.02, () => s.fx.light(A, { color: '#4CFF5A', intensity: 10, duration: 0.4 }));
    const skin = solidMat(s, '#2F6E3B', { metal: 0.2, rough: 0.5, emissive: '#1A3A20', emissiveIntensity: 0.3 });
    const tents = [0, 1].map((k) => {
      const { root, arm } = pivot(s, -0.15, -0.35 + k * 0.5, -0.35);
      const end = new THREE.Vector3(-0.78, 0.95 - k * 0.48, 0.45);
      const curve = new THREE.CatmullRomCurve3([V(0, 0, 0), V(-0.15, 0.4 - k * 0.2, 0.1), V(-0.5, 0.75 - k * 0.4, 0.3), end]);
      prop(s, new THREE.TubeGeometry(curve, 24, 0.045 - k * 0.008, 7), skin, undefined, arm);
      const tip = prop(s, new THREE.ConeGeometry(0.045, 0.12, 7), skin, end, arm);
      tip.quaternion.setFromUnitVectors(V(0, 1, 0), curve.getTangent(1).normalize());
      arm.scale.setScalar(0.15);
      arm.rotation.z = -0.6;
      s.tl.to(arm.scale, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'power3.out' }, 0.18 + k * 0.05);
      s.tl.to(arm.rotation, { z: 0, duration: 0.2, ease: 'power3.out' }, 0.18 + k * 0.05);
      s.tl.to(arm.rotation, { z: 0.06, duration: 0.08, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0.4);
      return root;
    });
    s.at(0.18, () => s.fx.sfx('vfx_shadow', { volume: 0.32, rate: 1.3 }));
    const red = sprite(s, { draw: drawOmnitrix('#FF3030'), w: 0.55, at: A, blend: 'alpha', opacity: 0 });
    for (const t of [0.46, 0.6]) {
      s.tl.set(red.mat, { opacity: 1 }, t);
      s.tl.set(red.mat, { opacity: 0 }, t + 0.07);
    }
    s.tl.set(red.mat, { opacity: 1 }, 0.72);
    s.at(0.72, () => {
      s.fx.sphere(A, { color: '#FF3030', radius: 0.35, duration: 0.25, mode: 'energy', intensity: 3 });
      sparks(s, A, { count: 20, color: ['#FF8A8A', '#4CFF5A'], speed: [2, 4.5] });
      s.fx.light(A, { color: '#FF3030', intensity: 14, duration: 0.3 });
      s.fx.shake(0.14);
      s.fx.sfx('ui_denied', { volume: 0.4, rate: 0.8 });
    });
    s.drop(green.obj, 0.74, 0.05);
    s.drop(red.obj, 0.9, 0.15);
    for (const r of tents) s.drop(r, 0.92, 0.2);
  },

  // Kingpin — the diamond-topped cane strikes the floor once, and behind him his New York lights up window by window.
  kingpin: (s) => {
    const F = ground(s, 0.78, 0.36, 0);
    const g = upright(s, F);
    const cane = s.fx.add(new THREE.Group(), g);
    prop(s, new THREE.CylinderGeometry(0.014, 0.014, 0.78, 10).translate(0, 0.39, 0), solidMat(s, '#141218', { metal: 0.6, rough: 0.3 }), undefined, cane);
    const dia = prop(s, new THREE.OctahedronGeometry(0.06, 0), solidMat(s, '#F2F4FF', { metal: 0.2, rough: 0.05, emissive: '#B9A8FF', emissiveIntensity: 0.6 }), [0, 0.83, 0], cane);
    dia.scale.y = 1.3;
    cane.position.y = 0.4;
    popIn(s, g, 0, 0.12, 1.5);
    s.tl.to(cane.position, { y: 0, duration: 0.14, ease: 'power3.in' }, 0.08);
    s.at(0.22, () => {
      s.fx.shockwave(V(F.x, s.disc.y + 0.01, F.z), { facing: 'y', radius: 1.4, color: '#C8B4FF', duration: 0.4, thickness: 0.06, intensity: 2.2 });
      glint(s, g.localToWorld(V(0, 1.25, 0)), { color: '#FFFFFF', size: 0.42 });
      s.fx.shake(0.12);
      s.fx.sfx('card_place', { volume: 0.45, rate: 0.7 });
    });
    s.drop(g, 0.95, 0.2);
    const sky = sprite(s, { draw: drawSkyline(s.rng), w: 3.2, aspect: 0.35, px: 1024, at: s.p(0, -0.05, -1.1), blend: 'alpha', opacity: 0 });
    s.tl.to(sky.mat, { opacity: 0.9, duration: 0.3, ease: 'power1.out' }, 0.25);
    s.at(0.3, () => {
      s.fx.light(s.p(0, 0.2, -0.8), { color: '#9C6BFF', intensity: 10, duration: 0.6 });
      s.fx.sfx('synergy_link', { volume: 0.25, rate: 0.8 });
    });
    s.drop(sky.obj, 0.95, 0.25);
  },

  // The Thing — IT'S CLOBBERIN' TIME! The rock fist hammers the floor, rubble flies and the blue "4" pops.
  'la-cosa': (s) => {
    word(s, "IT'S CLOBBERIN' TIME!", { t: 0, fill: '#FFB070', stroke: '#1F2A4A', halo: '#E0762B', skew: -0.12, w: 1.9, aspect: 0.16, where: 'above', hold: 0.55 });
    const fist = sprite(s, { draw: drawRockFist, w: 0.62, at: s.p(0.9, 1.0, 0.3), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.18);
    fist.mesh.rotation.z = Math.PI;
    const hit = s.p(0.9, -0.62, 0.3);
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
    emblem(s, drawFour, { t: 0.45, w: 0.5, at: s.p(-0.9, 0.5, 0.2), blend: 'alpha', hold: 0.4, drift: 1.1 });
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
    s.at(0, () => s.fx.slash(s.p(0, 0.15, 0.3), { color: steel, angle: 0.8, length: 1.8, width: 0.07, duration: 0.18, facing: 'camera', intensity: 3 }));
    s.at(0.08, () => {
      s.fx.slash(s.p(0, 0.15, 0.3), { color: '#FF6A5A', angle: -0.8, length: 1.8, width: 0.07, duration: 0.18, facing: 'camera', intensity: 3 });
      sparks(s, s.p(0, 0.15, 0.3), { count: 16, color: ['#FFFFFF', '#FFB0A0'], speed: [2, 5] });
      s.fx.shake(0.12);
      s.fx.sfx('vfx_slash', { volume: 0.35, rate: 1.1 });
    });
    const blade = shapeGeo([[0, 0.24], [0.04, 0.02], [0.03, -0.06], [-0.03, -0.06], [-0.04, 0.02]], 0.012, 0.003);
    const kn = [-1, 1].map((sx) => {
      const g = stage(s, sx * 0.85, -0.25, 0.2);
      prop(s, blade, solidMat(s, steel, { metal: 0.95, rough: 0.15 }), [0, 0.08, 0], g);
      prop(s, new THREE.BoxGeometry(0.035, 0.12, 0.03), solidMat(s, '#3A2A20', { metal: 0.1, rough: 0.6 }), [0, -0.08, 0], g);
      g.rotateZ(-sx * 0.3);
      popIn(s, g, 0.14, 0.12, 1.4);
      return g;
    });
    s.at(0.3, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * 0.85, 0.05, 0.22), { color: '#FFFFFF', size: 0.26 });
    });
    for (const g of kn) s.drop(g, 0.85, 0.2);
    const w = word(s, 'SONO INVISIBILE.', { t: 0.35, fill: '#C8D0D2', stroke: '#2A1A1A', w: 1.6, aspect: 0.16, where: 'below', hold: 0.5 });
    s.tl.to(w.mat, { opacity: 0.35, duration: 0.12, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.55);
    s.at(0.6, () => s.fx.sfx('vfx_stealth', { volume: 0.25, rate: 1.2 }));
  },

  // Tai Lung — three nerve-strike claw rakes... then the Wuxi finger hold appears: SKADOOSH, a golden ring blows out.
  'tai-lung': (s) => {
    [-0.18, 0, 0.18].forEach((dx, i) => {
      s.at(i * 0.04, () => s.fx.slash(s.p(0.55 + dx, 0.2, 0.3), { color: '#ECE6DA', angle: 1.25, length: 1.1, width: 0.04, duration: 0.15, facing: 'camera', intensity: 2.8 }));
    });
    s.at(0.06, () => {
      sparks(s, s.p(0.55, 0.2, 0.3), { count: 12, color: ['#FFFFFF', '#B8B2A6'], dir: dir(s, -0.3, -1), cone: 0.6, speed: [2, 4] });
      s.fx.sfx('vfx_slash', { volume: 0.32, rate: 1.3 });
    });
    emblem(s, drawWuxi, { t: 0.34, w: 0.5, at: s.p(-0.82, 0.55, 0.25), blend: 'alpha', hold: 0.36, drift: 1.05 });
    s.at(0.55, () => {
      s.fx.shockwave(s.p(0, 0.1, -0.2), { facing: 'camera', radius: 2.8, color: '#FFD36B', duration: 0.5, thickness: 0.1, intensity: 3 });
      s.fx.shock(s.center, { strength: 0.03, radius: 0.6, duration: 0.4 });
      motes(s, s.center, { color: ['#FFF0B0', '#FFD36B'], count: 28, spread: 0.9, speed: [0.5, 1.5] });
      s.fx.flash('#FFF0C0', 0.18, 0.3);
      s.fx.light(s.center, { color: '#FFD36B', intensity: 18, duration: 0.45 });
      s.fx.sfx('mythic_star', { volume: 0.38, rate: 0.9 });
    });
    word(s, 'SKADOOSH!', { t: 0.58, fill: '#FFE08A', stroke: '#4A2C6B', halo: '#FFD36B', skew: -0.1, w: 1.3, where: 'above', hold: 0.35 });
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
    const cape = sprite(s, { draw: drawCape, w: 0.7, aspect: 1.1, at: s.p(-0.75, 1.5, 0.3), blend: 'alpha', opacity: 0 });
    s.tl.to(cape.mat, { opacity: 1, duration: 0.15 }, 0.35);
    const lo = s.p(-0.85, 0.35, 0.3);
    s.tl.to(cape.obj.position, { x: lo.x, y: lo.y, z: lo.z, duration: 0.7, ease: 'sine.out' }, 0.35);
    s.tl.to(cape.mesh.rotation, { z: 0.3, duration: 0.22, ease: 'sine.inOut', yoyo: true, repeat: 2 }, 0.35);
    s.at(0.4, () => s.fx.sfx('mythic_wings', { volume: 0.22, rate: 0.6 }));
    s.drop(cape.obj, 1.05, 0.2);
  },

  // Billy Butcher — a crowbar swung like he means it, sparks off the slab's edge: DIABOLICAL!
  'billy-butcher': (s) => {
    const { root, arm } = pivot(s, 0.9, 0.95, 0.25);
    const iron = solidMat(s, '#9E2A22', { metal: 0.7, rough: 0.4, emissive: '#3A0A08', emissiveIntensity: 0.3 });
    prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.75, 8).translate(0, -0.375, 0), iron, undefined, arm);
    const hook = prop(s, new THREE.TorusGeometry(0.06, 0.02, 6, 10, Math.PI * 1.1), iron, [0.06, -0.75, 0], arm);
    hook.rotation.z = Math.PI;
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
    s.tl.to(arm.rotation, { z: 0.5, duration: 0.15, ease: 'power2.out' }, 0.24);
    s.drop(root, 0.7, 0.15);
    word(s, 'DIABOLICAL!', { t: 0.32, fill: '#F2F2F2', stroke: '#A51C1C', skew: -0.12, w: 1.4, where: 'below', hold: 0.45 });
  },

  // Cyclops — the ruby visor glows, then an optic blast banks off two points in the room and lands behind him, dead on target.
  ciclope: (s) => {
    emblem(s, drawVisor, { t: 0, w: 0.7, aspect: 0.32, where: 'above', blend: 'alpha', hold: 0.6, drift: 1.04 });
    const eyes = s.p(0, 1.15, 0.12);
    const A = s.p(-1.6, 1.4, -0.4);
    const B = s.p(1.5, 1.9, -0.7);
    const C = ground(s, 0.55, -0.7, 0.05);
    const legs: readonly (readonly [THREE.Vector3, THREE.Vector3, number])[] = [
      [eyes, A, 0.18],
      [A, B, 0.28],
      [B, C, 0.38],
    ];
    for (const [a, b, t] of legs) {
      s.at(t, () => {
        s.fx.beam(a, b, { color: '#FF3B30', width: 0.045, duration: 0.3, attack: 0.03, intensity: 5 });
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
