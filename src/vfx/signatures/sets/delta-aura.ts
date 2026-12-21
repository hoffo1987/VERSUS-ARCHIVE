import * as THREE from 'three/webgpu';
import { miniature, parts, strand } from './miniature';
import { hand } from './hand';
import { drape } from '../../entrances/epic/cloth';
import { instrument } from '../../entrances/instruments';
import { toVec3, type Vec3In } from '../../particles';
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
 * Signatures — delta 2026-12-08, archetype "aura" (see ../kit.ts for the contract).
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

/** Canvas-textured plane mounted on a 3D prop (local placement under `parent`). */
function plate(s: Sig, parent: THREE.Object3D, draw: Draw, w: number, aspect = 1, px = 256, blend: 'add' | 'alpha' = 'alpha'): THREE.Mesh {
  const tex = canvasTex(s, draw, px, aspect);
  const mesh = prop(s, new THREE.PlaneGeometry(w, w * aspect), spriteMat(s, tex, { blend }), undefined, parent);
  mesh.renderOrder = 31;
  return mesh;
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

/** Heart path centred on (cx, cy), half-width r. */
function heart(c: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  c.beginPath();
  c.moveTo(cx, cy + r * 0.9);
  c.bezierCurveTo(cx - r * 1.3, cy - r * 0.1, cx - r * 0.7, cy - r * 1.1, cx, cy - r * 0.45);
  c.bezierCurveTo(cx + r * 0.7, cy - r * 1.1, cx + r * 1.3, cy - r * 0.1, cx, cy + r * 0.9);
  c.closePath();
}

/** RPG menu window (FF blue gradient, white rounded border). */
function rpgWindow(c: CanvasRenderingContext2D, w: number, h: number): void {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#3A4FC8');
  g.addColorStop(1, '#0C1660');
  c.fillStyle = g;
  rrect(c, w * 0.02, h * 0.06, w * 0.96, h * 0.88, h * 0.16);
  c.fill();
  c.strokeStyle = '#F4F4F4';
  c.lineWidth = h * 0.07;
  c.stroke();
}

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** Survey Corps "Wings of Freedom" crest: a white wing over a blue wing on a shield. */
const drawWings: Draw = (c, w, h) => {
  const shield = (): void => {
    c.beginPath();
    c.moveTo(w * 0.14, h * 0.1);
    c.lineTo(w * 0.86, h * 0.1);
    c.lineTo(w * 0.86, h * 0.55);
    c.quadraticCurveTo(w * 0.86, h * 0.82, w * 0.5, h * 0.95);
    c.quadraticCurveTo(w * 0.14, h * 0.82, w * 0.14, h * 0.55);
    c.closePath();
  };
  glow(c, '#E6D27A', w * 0.05, () => {
    shield();
    c.fillStyle = '#5A3B22';
    c.fill();
  });
  shield();
  c.strokeStyle = '#E6D27A';
  c.lineWidth = w * 0.025;
  c.stroke();
  const wing = (dir: number, fill: string, dy: number): void => {
    c.save();
    c.translate(w * 0.5, h * (0.5 + dy));
    c.scale(dir, 1);
    c.beginPath();
    c.moveTo(0, h * 0.14);
    c.bezierCurveTo(w * 0.06, -h * 0.05, w * 0.2, -h * 0.28, w * 0.32, -h * 0.3);
    for (let i = 0; i < 4; i++) {
      const y = -h * 0.3 + i * h * 0.12;
      c.lineTo(w * (0.32 - i * 0.05), y + h * 0.06);
      c.lineTo(w * (0.28 - i * 0.05), y + h * 0.12);
    }
    c.quadraticCurveTo(w * 0.08, h * 0.2, 0, h * 0.14);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
    c.restore();
  };
  wing(-1, '#2E5BB8', 0.02);
  wing(1, '#F6F4EE', -0.02);
};

/** The Geass sigil (a red bird with spread wings). */
const drawGeass: Draw = (c, w, h) => {
  glow(c, '#FF2A4A', w * 0.06, () => {
    c.fillStyle = '#FF3B55';
    // body: a pointed teardrop, beak up
    c.beginPath();
    c.moveTo(w * 0.5, h * 0.2);
    c.quadraticCurveTo(w * 0.6, h * 0.5, w * 0.5, h * 0.74);
    c.quadraticCurveTo(w * 0.4, h * 0.5, w * 0.5, h * 0.2);
    c.fill();
    // wings: two swept crescents
    for (const sd of [-1, 1]) {
      c.beginPath();
      c.moveTo(w * 0.5, h * 0.48);
      c.quadraticCurveTo(w * (0.5 + sd * 0.22), h * 0.26, w * (0.5 + sd * 0.44), h * 0.34);
      c.quadraticCurveTo(w * (0.5 + sd * 0.25), h * 0.38, w * (0.5 + sd * 0.3), h * 0.5);
      c.quadraticCurveTo(w * (0.5 + sd * 0.16), h * 0.46, w * 0.5, h * 0.6);
      c.closePath();
      c.fill();
    }
    // tail feathers
    poly(c, [[w * 0.5, h * 0.66], [w * 0.42, h * 0.86], [w * 0.5, h * 0.8], [w * 0.58, h * 0.86]], { fill: '#FF3B55' });
  });
};

/** A playing-card back (red diamond lattice) — tinted by the material. */
const drawCardBack: Draw = (c, w, h) => {
  c.fillStyle = '#F6F2EA';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#B22A2A';
  c.fillRect(w * 0.08, h * 0.06, w * 0.84, h * 0.88);
  c.strokeStyle = '#F6F2EA';
  c.lineWidth = w * 0.02;
  for (let i = -6; i <= 12; i++) {
    c.beginPath();
    c.moveTo(w * 0.08 + i * w * 0.12, h * 0.06);
    c.lineTo(w * 0.08 + (i + 6) * w * 0.12, h * 0.94);
    c.stroke();
    c.beginPath();
    c.moveTo(w * 0.08 + i * w * 0.12, h * 0.94);
    c.lineTo(w * 0.08 + (i + 6) * w * 0.12, h * 0.06);
    c.stroke();
  }
};

/** Ace of spades (Gambit's card), face side. */
const drawAce: Draw = (c, w, h) => {
  c.fillStyle = '#FBF8F2';
  rrect(c, 0, 0, w, h, w * 0.08);
  c.fill();
  c.fillStyle = '#16121A';
  heart(c, w * 0.5, h * 0.52, w * 0.26);
  c.save();
  c.translate(w * 0.5, h * 0.5);
  c.scale(1, -1);
  c.translate(-w * 0.5, -h * 0.5);
  heart(c, w * 0.5, h * 0.5, w * 0.26);
  c.fill();
  c.restore();
  poly(c, [[w * 0.5, h * 0.52], [w * 0.42, h * 0.72], [w * 0.58, h * 0.72]], { fill: '#16121A' });
  text(c, 'A', { x: w * 0.16, y: h * 0.1, size: h * 0.12, fill: '#16121A' });
  text(c, 'A', { x: w * 0.84, y: h * 0.9, size: h * 0.12, fill: '#16121A' });
};


/** An old leather-bound book (Kamar-Taj library). */
const drawBook: Draw = (c, w, h) => {
  c.fillStyle = '#6A2A14';
  rrect(c, w * 0.08, h * 0.08, w * 0.84, h * 0.84, w * 0.04);
  c.fill();
  c.strokeStyle = '#E8B45A';
  c.lineWidth = w * 0.025;
  rrect(c, w * 0.16, h * 0.15, w * 0.68, h * 0.7, w * 0.03);
  c.stroke();
  glow(c, '#F2A23A', w * 0.05, () => {
    c.beginPath();
    c.arc(w * 0.5, h * 0.5, w * 0.17, 0, TAU);
    c.stroke();
    poly(c, ngonPts(w * 0.5, h * 0.5, w * 0.12, 4, 0), { stroke: '#F2C46A', lineWidth: w * 0.02 });
  });
};

/** Big Dipper / Hokuto Shichisei: seven stars and their lines (canvas px of a 512×512 sprite). */
const DIPPER: readonly (readonly [number, number])[] = [
  [0.12, 0.3], [0.28, 0.24], [0.42, 0.33], [0.56, 0.44], [0.6, 0.66], [0.86, 0.7], [0.84, 0.46],
];

/** Zoltraak magic circle (concentric rings, runes, hexagram). */
const drawZoltraak: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  glow(c, '#C9A8FF', w * 0.04, () => {
    c.strokeStyle = '#EDE6F2';
    c.lineWidth = w * 0.012;
    for (const r of [0.46, 0.38, 0.2]) {
      c.beginPath();
      c.arc(cx, cy, w * r, 0, TAU);
      c.stroke();
    }
    poly(c, ngonPts(cx, cy, w * 0.38, 3), { stroke: '#EDE6F2', lineWidth: w * 0.01 });
    poly(c, ngonPts(cx, cy, w * 0.38, 3, Math.PI / 2), { stroke: '#EDE6F2', lineWidth: w * 0.01 });
    c.fillStyle = '#EDE6F2';
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU;
      c.save();
      c.translate(cx + Math.cos(a) * w * 0.42, cy + Math.sin(a) * w * 0.42);
      c.rotate(a + Math.PI / 2);
      c.fillRect(-w * 0.008, -w * 0.02, w * 0.016, w * (i % 3 ? 0.025 : 0.04));
      c.restore();
    }
  });
};

/** Kurapika's scarlet eyes. */
const drawScarletEyes: Draw = (c, w, h) => {
  for (const sx of [0.3, 0.7]) {
    glow(c, '#FF1030', w * 0.06, () => {
      c.fillStyle = '#FF2A40';
      c.beginPath();
      c.moveTo(w * (sx - 0.16), h * 0.55);
      c.quadraticCurveTo(w * sx, h * 0.2, w * (sx + 0.16), h * 0.5);
      c.quadraticCurveTo(w * sx, h * 0.75, w * (sx - 0.16), h * 0.55);
      c.fill();
    });
    c.fillStyle = '#FFE0E4';
    c.beginPath();
    c.arc(w * sx, h * 0.5, w * 0.03, 0, TAU);
    c.fill();
  }
};

/** Stone Free's string web, spun from the top-left corner. */
const drawWeb: Draw = (c, w, h) => {
  glow(c, '#3BB8A0', w * 0.02, () => {
    c.strokeStyle = 'rgba(200,255,240,0.95)';
    c.lineWidth = w * 0.006;
    const cx = w * 0.5;
    const cy = h * 0.5;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a) * w * 0.5, cy + Math.sin(a) * h * 0.5);
      c.stroke();
    }
    for (let r = 1; r <= 5; r++) {
      c.beginPath();
      for (let i = 0; i <= 12; i++) {
        const a = (i / 12) * TAU;
        const rr = (r / 5.4) * 0.5 * (0.92 + 0.08 * Math.sin(i * 2.1 + r));
        const x = cx + Math.cos(a) * w * rr;
        const y = cy + Math.sin(a) * h * rr;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
    }
  });
};

/** Jolyne's butterfly brooch. */
const drawButterfly: Draw = (c, w, h) => {
  glow(c, '#E8C547', w * 0.05, () => {
    c.fillStyle = '#E8C547';
    for (const sd of [-1, 1]) {
      c.beginPath();
      c.ellipse(w * (0.5 + sd * 0.2), h * 0.36, w * 0.19, h * 0.17, sd * 0.5, 0, TAU);
      c.fill();
      c.beginPath();
      c.ellipse(w * (0.5 + sd * 0.15), h * 0.64, w * 0.12, h * 0.13, -sd * 0.5, 0, TAU);
      c.fill();
    }
  });
  c.fillStyle = '#3BB8A0';
  for (const sd of [-1, 1]) {
    c.beginPath();
    c.ellipse(w * (0.5 + sd * 0.2), h * 0.36, w * 0.08, h * 0.07, 0, 0, TAU);
    c.fill();
  }
  c.fillStyle = '#2A2A2A';
  rrect(c, w * 0.475, h * 0.24, w * 0.05, h * 0.56, w * 0.025);
  c.fill();
};

/** A blond wig, bowl cut with a front lock (Teru's hair). */
const drawWig: Draw = (c, w, h) => {
  c.fillStyle = '#F2C94C';
  c.beginPath();
  c.moveTo(w * 0.1, h * 0.8);
  c.bezierCurveTo(w * 0.05, h * 0.15, w * 0.95, h * 0.15, w * 0.9, h * 0.8);
  c.lineTo(w * 0.78, h * 0.62);
  c.lineTo(w * 0.62, h * 0.74);
  c.lineTo(w * 0.5, h * 0.58);
  c.lineTo(w * 0.36, h * 0.72);
  c.lineTo(w * 0.24, h * 0.6);
  c.closePath();
  c.fill();
  c.strokeStyle = '#B88A1C';
  c.lineWidth = w * 0.015;
  for (let i = 0; i < 7; i++) {
    c.beginPath();
    c.moveTo(w * (0.3 + i * 0.06), h * 0.28);
    c.quadraticCurveTo(w * (0.25 + i * 0.07), h * 0.5, w * (0.2 + i * 0.09), h * 0.66);
    c.stroke();
  }
};

/** Turnip face (Peach's vegetable). */
const drawTurnipFace: Draw = (c, w, h) => {
  c.fillStyle = '#2A1A1A';
  for (const sx of [0.38, 0.62]) {
    c.beginPath();
    c.ellipse(w * sx, h * 0.42, w * 0.05, h * 0.1, 0, 0, TAU);
    c.fill();
  }
  c.strokeStyle = '#2A1A1A';
  c.lineWidth = w * 0.04;
  c.beginPath();
  c.arc(w * 0.5, h * 0.58, w * 0.12, 0.2, Math.PI - 0.2);
  c.stroke();
};


/** Milim's honey jar label. */
const drawHoney: Draw = (c, w, h) => {
  c.fillStyle = '#FFF3D0';
  rrect(c, w * 0.05, h * 0.15, w * 0.9, h * 0.7, w * 0.08);
  c.fill();
  text(c, 'HONEY', { x: w / 2, y: h * 0.5, size: h * 0.36, fill: '#B06A10', weight: 800 });
};

/** FF window reading "ULTIMA". */
const drawUltimaBox: Draw = (c, w, h) => {
  rpgWindow(c, w, h);
  text(c, 'ULTIMA', { x: w / 2, y: h * 0.52, size: h * 0.46, font: 'serif', fill: '#FFFFFF', weight: 700 });
};

/** The Radiance's moth wings of light. */
const drawMoth: Draw = (c, w, h) => {
  const g = c.createRadialGradient(w / 2, h * 0.55, 0, w / 2, h * 0.55, w * 0.5);
  g.addColorStop(0, 'rgba(255,250,230,0.95)');
  g.addColorStop(0.6, 'rgba(255,230,180,0.55)');
  g.addColorStop(1, 'rgba(242,140,40,0)');
  c.fillStyle = g;
  for (const sd of [-1, 1]) {
    c.beginPath();
    c.moveTo(w * 0.5, h * 0.5);
    c.bezierCurveTo(w * (0.5 + sd * 0.15), h * 0.05, w * (0.5 + sd * 0.48), h * 0.02, w * (0.5 + sd * 0.47), h * 0.3);
    c.bezierCurveTo(w * (0.5 + sd * 0.46), h * 0.5, w * (0.5 + sd * 0.25), h * 0.52, w * 0.5, h * 0.55);
    c.bezierCurveTo(w * (0.5 + sd * 0.3), h * 0.62, w * (0.5 + sd * 0.38), h * 0.92, w * (0.5 + sd * 0.12), h * 0.92);
    c.closePath();
    c.fill();
  }
  c.strokeStyle = 'rgba(255,255,255,0.7)';
  c.lineWidth = w * 0.006;
  for (const sd of [-1, 1]) {
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.moveTo(w * 0.5, h * 0.52);
      c.quadraticCurveTo(w * (0.5 + sd * (0.15 + i * 0.07)), h * (0.25 + i * 0.03), w * (0.5 + sd * (0.3 + i * 0.04)), h * (0.1 + i * 0.12));
      c.stroke();
    }
  }
};

/** Shadaloo's winged skull, in psycho purple. */
const drawShadaloo: Draw = (c, w, h) => {
  glow(c, '#B040FF', w * 0.05, () => {
    c.fillStyle = '#E8D8F4';
    for (const sd of [-1, 1]) {
      c.beginPath();
      c.moveTo(w * 0.5, h * 0.4);
      for (let i = 0; i < 4; i++) {
        c.lineTo(w * (0.5 + sd * (0.2 + i * 0.08)), h * (0.18 + i * 0.05));
        c.lineTo(w * (0.5 + sd * (0.17 + i * 0.08)), h * (0.3 + i * 0.05));
      }
      c.lineTo(w * (0.5 + sd * 0.2), h * 0.55);
      c.closePath();
      c.fill();
    }
    c.beginPath();
    c.ellipse(w * 0.5, h * 0.48, w * 0.15, h * 0.16, 0, 0, TAU);
    c.fill();
    rrect(c, w * 0.42, h * 0.58, w * 0.16, h * 0.14, w * 0.02);
    c.fill();
  });
  c.fillStyle = '#2A0A3A';
  for (const sd of [-1, 1]) {
    c.beginPath();
    c.ellipse(w * (0.5 + sd * 0.06), h * 0.47, w * 0.04, h * 0.05, sd * 0.3, 0, TAU);
    c.fill();
  }
  poly(c, [[w * 0.5, h * 0.52], [w * 0.48, h * 0.57], [w * 0.52, h * 0.57]], { fill: '#2A0A3A' });
};

/** Sinestro Corps emblem: a yellow ring around a sharp, dagger-like crest. */
const drawSinestro: Draw = (c, w, h) => {
  glow(c, '#F5C400', w * 0.06, () => {
    c.strokeStyle = '#FFE14A';
    c.lineWidth = w * 0.06;
    c.beginPath();
    c.arc(w / 2, h / 2, w * 0.36, 0, TAU);
    c.stroke();
    poly(c, [[w * 0.5, h * 0.06], [w * 0.6, h * 0.4], [w * 0.92, h * 0.5], [w * 0.6, h * 0.6], [w * 0.5, h * 0.94], [w * 0.4, h * 0.6], [w * 0.08, h * 0.5], [w * 0.4, h * 0.4]], { fill: '#FFE14A' });
  });
  c.fillStyle = '#1A0A14';
  c.beginPath();
  c.arc(w / 2, h / 2, w * 0.1, 0, TAU);
  c.fill();
};

/** House of Zod crest: a Kryptonian glyph in a shield. */
const drawZod: Draw = (c, w, h) => {
  glow(c, '#C62828', w * 0.04, () => {
    c.strokeStyle = '#E8E8EE';
    c.lineWidth = w * 0.03;
    c.beginPath();
    c.moveTo(w * 0.5, h * 0.06);
    c.lineTo(w * 0.94, h * 0.32);
    c.lineTo(w * 0.5, h * 0.95);
    c.lineTo(w * 0.06, h * 0.32);
    c.closePath();
    c.stroke();
  });
  c.strokeStyle = '#C62828';
  c.lineWidth = w * 0.045;
  c.beginPath();
  c.moveTo(w * 0.3, h * 0.3);
  c.lineTo(w * 0.7, h * 0.3);
  c.lineTo(w * 0.36, h * 0.62);
  c.lineTo(w * 0.64, h * 0.62);
  c.moveTo(w * 0.5, h * 0.62);
  c.lineTo(w * 0.5, h * 0.8);
  c.moveTo(w * 0.36, h * 0.46);
  c.lineTo(w * 0.64, h * 0.46);
  c.stroke();
};

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // Erwin Smith — a green signal flare streaks up off his side, the Wings of Freedom crest unfurls behind him: "SASAGEYO!"
  'erwin-smith': (s) => {
    emblem(s, drawWings, { t: 0, w: 1.0, aspect: 1, at: s.p(0, 1.2, -0.3), blend: 'alpha', pop: 0.22, ease: 'back.out(1.8)', hold: 0.55, drift: 1.06 });
    const from = s.p(0.78, -0.55, 0.2);
    const to = s.p(1.25, 1.55, -0.1);
    const shell = rig(s, from);
    prop(s, new THREE.SphereGeometry(0.035, 10, 8), glowMat(s, '#9CF08A', { intensity: 3.2 }).material, undefined, shell);
    fly(s, shell, { from, to, t: 0.06, dur: 0.42, ease: 'power2.out', trail: { color: '#5FD46A', width: 0.05, length: 14, intensity: 1.3 } });
    park(shell, from);
    // the flare gun's green smoke rising along its path
    [0.1, 0.2, 0.3].forEach((t, i) =>
      s.at(t, () => smoke(s, from.clone().lerp(to, 0.18 + i * 0.26), { color: ['#4E9E5A', '#6FBF78'], count: 4, spread: 0.06, size: [0.1, 0.18], rise: [0.1, 0.3], opacity: [0.25, 0.4] })),
    );
    s.at(0.06, () => s.fx.light(from, { color: '#5FD46A', intensity: 14, duration: 0.5, distance: 3 }));
    sfx(s, 0.05, 'mythic_laser', 0.25, 1.9);
    s.at(0.48, () => glint(s, to, { color: '#C8FFC0', size: 0.32 }));
    s.drop(shell, 0.5, 0.05);
    word(s, 'SHINZOU WO SASAGEYO!', { t: 0.22, w: 2.17, where: 'below', fill: '#FFF9D8', stroke: '#103A32', hold: 0.48 });
  },

  // Kaoru Hanayama — a full deck of cards appears in his grip and is torn clean in half: the two halves fly apart in a storm of cards.
  'kaoru-hanayama': (s) => {
    const at = s.p(0.78, -0.12, 0.25);
    const deck = rig(s, at);
    const backTex = canvasTex(s, drawCardBack, 128, 1.4);
    const pageM = solidMat(s, '#F2EEE6', { metal: 0, rough: 0.8 });
    const halves: THREE.Group[] = [];
    for (const sd of [-1, 1]) {
      const h = s.fx.add(new THREE.Group(), deck);
      const box = prop(s, new THREE.BoxGeometry(0.13, 0.36, 0.08), pageM, [sd * 0.065, 0, 0], h);
      box.scale.x = 0.98;
      const face = prop(s, new THREE.PlaneGeometry(0.13, 0.36), spriteMat(s, backTex, { blend: 'alpha' }), [sd * 0.065, 0, 0.041], h);
      face.renderOrder = 31;
      // each half shows its own half of the back
      const uv = (face.geometry as THREE.PlaneGeometry).getAttribute('uv') as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setX(i, sd < 0 ? uv.getX(i) * 0.5 : 0.5 + uv.getX(i) * 0.5);
      uv.needsUpdate = true;
      halves.push(h);
    }
    popIn(s, deck, 0, 0.12, 1.5, 'back.out(2)');
    // strain... then RIP
    s.tl.to(deck.rotation, { z: 0.06, duration: 0.04, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.12);
    halves.forEach((h, i) => {
      const sd = i ? 1 : -1;
      s.tl.to(h.position, { x: sd > 0 ? s.fit(0.26, 0.121) : -0.11, y: sd * 0.28 - 0.13, duration: 0.24, ease: 'power3.out' }, 0.36);
      s.tl.to(h.rotation, { z: -sd * 0.9, duration: 0.2, ease: 'power3.out' }, 0.36);
    });
    s.at(0.36, () => {
      flakes(s, at, { shape: 'square', color: ['#F6F2EA', '#B22A2A', '#F6F2EA'], count: 26, spread: 0.06, speed: [1, 2.6], cone: 1.4, size: [0.04, 0.07], gravity: 2.2 });
      s.fx.shake(0.14);
      s.fx.light(at, { color: '#FFF4E0', intensity: 10, duration: 0.3, distance: 2.5 });
    });
    sfx(s, 0.36, 'clash_crack', 0.4, 0.75);
    s.drop(deck, 0.82, 0.18);
  },

  // C.C. — the red Geass sigil burns open behind her, and a slice of pizza drifts in: the contract is signed, you pay.
  cc: (s) => {
    const sig = emblem(s, drawGeass, { t: 0, w: 1.15, at: s.p(0, 1.15, -0.25), blend: 'add', pop: 0.25, ease: 'power3.out', hold: 0.5, drift: 1.12 });
    s.tl.to(sig.mesh.rotation, { z: 0.08, duration: 0.6, ease: 'sine.inOut' }, 0);
    s.at(0.02, () => s.fx.light(s.p(0, 0.5, -0.2), { color: '#FF2A4A', intensity: 18, attack: 0.1, duration: 0.6, distance: 4 }));
    sfx(s, 0, 'vfx_shadow', 0.3, 1.4);
    // The box opens on the contract. The last three strands part as the slice is lifted.
    const mobile = s.fx.camera.aspect < 0.78;
    const table = rig(s, s.p(mobile ? 0.89 : 1.042, -0.46, 0.217));
    const m = parts(s, table);
    const tray = new THREE.Group();
    table.add(tray);
    tray.rotation.x = 0.45;
    m.box('#C78042', [0, 0, 0], [0.637, 0.108, 0.625], tray);
    m.box('#AD7840', [0, 0.055, 0], [0.601, 0.012, 0.604], tray);
    for (let i = 0; i < 10; i++) m.box(i % 2 ? '#F3ECD1' : '#C13C24', [(i - 4.5) * 0.062, 0, 0.313], [0.061, 0.057, 0.006], tray);
    const lid = new THREE.Group();
    lid.position.set(0, 0.059, -0.311);
    tray.add(lid);
    m.box('#D5A76A', [0, 0, 0.313], [0.649, 0.043, 0.64], lid);
    m.box('#B36434', [0, -0.012, 0.619], [0.635, 0.068, 0.028], lid);
    m.print((c, w) => {
      c.translate(w / 2, w / 2);
      c.fillStyle = c.strokeStyle = '#95331E';
      c.lineWidth = 9;
      for (const r of [0.433, 0.363]) {
        c.beginPath();
        c.arc(0, 0, w * r, 0, TAU);
        c.stroke();
        c.lineWidth = 3;
      }
      c.fillStyle = '#9F4325';
      c.fillRect(-w * 0.487, -w * 0.147, w * 0.974, w * 0.294);
      c.fillStyle = '#FFEDAA';
      c.font = 'italic 900 68px Georgia, serif';
      c.textAlign = 'center';
      c.fillText('PIZZA', 0, 23, w * 0.821);
      for (const a of [-1, 1]) for (let i = -1; i < 2; i++) {
        c.beginPath();
        c.arc(38 * i, a * 62, i ? 5 : 10, 0, TAU);
        c.fill();
      }
    }, [0, -0.027, 0.316], 0.44, 0.44, lid).rotation.x = Math.PI / 2;
    m.ring('#824327', [0, 0.061, 0], 0.235, 0.008, tray).rotation.x = Math.PI / 2;
    for (let i = 0; i < 11; i++) m.ball(i % 2 ? '#76391B' : '#985322',
      [s.rng() * 0.473 - 0.236, 0.065, s.rng() * 0.413 - 0.205], [0.014, 0.008, 0.017], tray);
    const slice = new THREE.Group();
    table.add(slice);
    m.cut('#CC652C', [0, 0, 0], [[0, -0.31], [-0.235, 0.205], [-0.087, 0.239], [0.097, 0.239], [0.235, 0.205]], 0.054, slice);
    m.cut('#FFCC51', [0, -0.011, 0.038], [[0, -0.31], [-0.206, 0.153], [0, 0.19], [0.206, 0.153]], 0.029, slice);
    m.ball('#E7963B', [0, 0.228, 0.033], [0.244, 0.061, 0.061], slice);
    for (const [x, y] of [[-0.096, 0.103], [0.087, 0.124], [0.016, 0.013], [-0.01, -0.13]] as const) {
      m.ball('#BD3120', [x, y, 0.057], [0.051, 0.054, 0.009], slice);
      m.ball('#EE7144', [x + 0.011, y - 0.012, 0.067], [0.01, 0.012, 0.002], slice);
    }
    for (const side of [-1, 1]) m.ball('#537737', [side * 0.087, 0.007, 0.058], [0.021, 0.045, 0.009], slice).rotation.z = side * 0.58;
    const stretch = { k: 0 };
    const up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3();
    const strings = [-1, 0, 1].map(side => ({
      rod: m.rod('#FFE299', [0, -0.5, 0], [0, 0.5, 0], side ? 0.012 : 0.019),
      a: new THREE.Vector3(side * 0.094, 0.07, 0.054),
      b: new THREE.Vector3(side * 0.086, side ? -0.06 : -0.233, 0.029),
      end: side === 0 ? 0.968 : side < 0 ? 0.733 : 0.851,
    }));
    const rise = () => {
      const k = stretch.k;
      slice.position.set(-0.109 * Math.sin(k * Math.PI), 0.082 + 0.847 * k, 0.033 + 0.165 * Math.sin(k * Math.PI));
      slice.rotation.set(-1.154 * (1 - k), 0.218 * k, 0.448 * k);
      for (const { rod, a, b, end } of strings) {
        rod.visible = k > 0.09 && k < end;
        if (!rod.visible) continue;
        v.copy(b).applyEuler(slice.rotation).add(slice.position).sub(a);
        const f = 1 - THREE.MathUtils.smoothstep(k, end - 0.124, end);
        rod.position.copy(a).addScaledVector(v, 1 - f * 0.5);
        rod.scale.set(f, Math.max(0.001, v.length() * f), f);
        rod.quaternion.setFromUnitVectors(up, v.normalize());
      }
    };
    rise();
    slice.visible = false;
    s.tl.set(slice, { visible: true }, 0.168);
    popIn(s, table, 0.085, 0.179);
    s.tl.to(lid.rotation, { x: -1.735, duration: 0.177, ease: 'back.out(1.34)' }, 0.14);
    s.tl.to(stretch, { k: 1, duration: 0.293, ease: 'power1.inOut', onUpdate: rise }, 0.229);
    s.tl.to(slice.position, { y: 0.799, duration: 0.253, ease: 'sine.inOut' }, 0.525);
    s.at(0.525, () => glint(s, s.p(1.052, 0.44, 0.301), { color: '#FFE9A8', size: 0.217 }));
    sfx(s, 0.54, 'mythic_coin', 0.19, 1.3);
    s.drop(table, 0.807, 0.166);
  },

  // Kagome — a sacred arrow, wreathed in pink light, streaks past the slab and bursts into purifying light: "A CUCCIA!"
  'kagome-higurashi': (s) => {
    const x = s.fx.camera.aspect < 0.78 ? 0.861 : 1.167;
    const target = s.p(x, 0.351, 0.092);
    const from = s.p(-1.596, 0.057, -0.417);
    // Keep the sacred arrow and its wake behind the glass. Its point meets the beads.
    const arrow = rig(s, from);
    const kit = parts(s, arrow);
    arrow.rotateZ(0.103);
    kit.rod('#E9C386', [-0.936, 0, 0], [0, 0, 0], 0.012);
    kit.rod('*#ECE8EC', [-0.141, 0, 0], [0, 0, 0], 0.045, 0.001);
    for (const sign of [-1, 1]) {
      kit.cut('#FAF5EF', [-0.788, 0.045 * sign, 0], [[0, 0], [0.229, 0], [0.152, 0.063], [-0.023, 0.076]], 0.011).rotation.x = sign > 0 ? 0 : Math.PI;
      kit.rod('#AD3151', [-0.801, 0.01 * sign, 0.008], [-0.849, 0.074 * sign, 0.008], 0.009);
    }
    for (const t of [-0.879, -0.658, -0.172]) kit.rod('#BE3151', [t, 0, 0], [t + 0.038, 0, 0], 0.018);
    kit.ball('+#FFABD2', [-0.041, 0, 0], [0.086, 0.063, 0.063]);
    const to = s.p(x, 0.351, -0.313);
    fly(s, arrow, { from, to, t: 0.012, dur: 0.307, ease: 'power1.in',
      trail: { color: '#F6A2C7', width: 0.072, length: 11, intensity: 1.45 } });
    park(arrow, from);
    sfx(s, 0.062, 'card_whoosh', 0.41, 1.3);
    const collar = rig(s, target);
    const chain = new THREE.Group();
    collar.add(chain);
    const beads = parts(s, chain);
    for (let i = 0; i < 16; i++) {
      const a = i * TAU / 16;
      const stone = new THREE.Group();
      chain.add(stone);
      stone.rotation.z = a;
      stone.position.set(0.281 * Math.sin(a), -0.32 * Math.cos(a), Math.cos(a) * 0.081);
      if (i % 4 === 2) {
        beads.cut('#F8E8CE', [0, -0.051, 0], [[-0.052, 0.091], [-0.049, 0.045], [0.021, -0.086],
          [0.091, -0.131], [0.054, -0.044], [0.044, 0.05], [0.028, 0.091]], 0.058, stone);
        beads.ring('*#CAA557', [0, 0.036, 0], 0.043, 0.012, stone).rotation.x = Math.PI / 2;
      } else {
        beads.ball(i % 2 ? '#74419E' : '#583779', [0, 0, 0], [0.058, 0.06, 0.058], stone);
        beads.ball('#FFBDDF', [-0.017, 0.017, 0.048], [0.016, 0.013, 0.009], stone);
      }
    }
    popIn(s, chain, 0.141, 0.186, 1, 'sine.out');
    s.tl.fromTo(chain.rotation, { y: -1.32 }, { y: -0.208, duration: 0.268, ease: 'power1.out' }, 0.148);
    s.tl.to(chain.rotation, { x: 1.168, duration: 0.201, ease: 'power2.in' }, 0.448);
    const ground = floorAt(s, x * 0.844, 0.29, 0.121);
    s.tl.to(collar.position, { x: ground.x, y: ground.y, z: ground.z, duration: 0.208, ease: 'power2.in' }, 0.444);
    s.tl.to(chain.scale, { y: 0.75, duration: 0.061, ease: 'sine.inOut', repeat: 1, yoyo: true }, 0.652);
    s.at(0.653, () => {
      s.fx.shockwave(ground, { radius: 0.514, thickness: 0.053, duration: 0.235, color: '#F7ADD3', intensity: 1.67 });
      s.fx.sfx('clash_hit', { volume: 0.26, rate: 1.42 });
    });
    s.drop(collar, 0.831, 0.14);
    s.at(0.32, () => {
      burst(s, { count: 25, at: target, spread: 0.05, velocity: { radial: [1.5, 3.5] }, life: [0.3, 0.6], size: [0.02, 0.05], color: ['#FFFFFF', '#F2A7C3', '#E86AB0'], shape: 'star', intensity: [2, 3], drag: 2 });
      glint(s, target, { color: '#FFE6F2', size: 0.38 });
      s.fx.light(target, { color: '#F59ACB', intensity: 5.2, duration: 0.39, distance: 3 });
      s.fx.shake(0.1);
    });
    sfx(s, 0.32, 'rarity_rare', 0.3, 1.3);
    s.drop(arrow, 0.32, 0.05);
    word(s, 'A CUCCIA!', { t: 0.4, w: 1.2, fill: '#FFFFFF', stroke: '#2E6B4A', halo: '#F2A7C3', skew: -0.15, hold: 0.42 });
  },

  // Aqua — her party trick: a fan of water sprays up from the pedestal... and then she bursts into tears: "KAZUMA-SAAAN!"
  aqua: (s) => {
    const base = floorAt(s, 0.72, 0.25, 0.04);
    s.at(0.02, () => {
      burst(s, { count: 70, at: base, spread: 0.04, velocity: { dir: [0, 1, 0], cone: 0.45, speed: [2.4, 3.8] }, life: [0.55, 0.85], size: [0.035, 0.07], color: ['#81D4FA', '#29B6F6', '#E1F5FE'], gravity: 7, drag: 0.4, shape: 'spark', stretch: 0.05, intensity: [2.2, 3.2] });
      smoke(s, base, { color: ['#E1F5FE', '#B3E5FC'], count: 6, spread: 0.12, size: [0.12, 0.2], rise: [0.8, 1.6], opacity: [0.25, 0.4] });
      glint(s, base.clone().setY(base.y + 0.9), { color: '#E1F5FE', size: 0.3 });
      s.fx.light(base, { color: '#29B6F6', intensity: 12, duration: 0.6, distance: 3 });
    });
    s.at(0.16, () => flakes(s, base.clone().setY(base.y + 0.5), { shape: 'star', color: ['#FFFFFF', '#B3E5FC'], count: 10, spread: 0.3, blend: 'add', gravity: 0.5, size: [0.03, 0.06] }));
    sfx(s, 0.02, 'vfx_frost', 0.3, 1.5);
    // the tears: two arcs of drops jetting sideways from the top corners
    for (const sd of [-1, 1]) {
      burst(s, { count: 16, at: s.p(sd * 0.22, 0.62, 0.12), spread: 0.02, velocity: { dir: dirOf(s, sd, 0.7, 0.3), cone: 0.25, speed: [1.6, 2.6] }, life: [0.4, 0.6], size: [0.02, 0.035], color: ['#B3E5FC', '#FFFFFF'], gravity: 6, shape: 'dot', intensity: [1.4, 2], delay: [0.36, 0.6] });
    }
    const w = word(s, 'KAZUMA-SAAAN!', { t: 0.36, w: 1.45, fill: '#E1F5FE', stroke: '#0277BD', skew: -0.1, hold: 0.45 });
    s.tl.to(w.mesh.rotation, { z: 0.05, duration: 0.05, yoyo: true, repeat: 7, ease: 'sine.inOut' }, 0.5);
    sfx(s, 0.36, 'ui_denied', 0.3, 1.3);
  },

  // Aerith — her white materia glows green as it rises off the pedestal, and little yellow flowers bloom on the stone around her.
  'aerith-gainsborough': (s) => {
    const garden = upright(s, s.disc.clone());
    const m = parts(s, garden);
    // Each stem grows to its own height. Petals open from the throat of the bloom.
    const beds = [[-0.95, 0.175, 0.286], [-0.679, 0.369, 0.198], [-0.451, 0.688, 0.163],
      [0.353, 0.714, 0.194], [0.716, 0.531, 0.284], [0.963, 0.209, 0.461]];
    for (const [i, bed] of beds.entries()) {
      const [x, z, height] = bed as [number, number, number];
      const sprout = new THREE.Group();
      garden.add(sprout);
      sprout.position.set(x, 0.004, z);
      const t = 0.033 + 0.051 * i;
      const lean = 0.069 * (i % 2 ? 1 : -1);
      m.rod('#628A4D', [0, 0, 0], [lean, height, 0], 0.015, 0.009, sprout);
      for (const side of [-1, 1]) {
        m.ball(side > 0 ? '#99B553' : '#619546', [side * 0.069 + 0.021, height * 0.48, 0.01],
          [0.044, 0.122, 0.014], sprout).rotation.z = side * -0.977;
      }
      const flower = new THREE.Group();
      sprout.add(flower);
      flower.position.set(lean, height, 0);
      flower.rotation.set(-0.787 + 0.21 * (i % 3), -0.336 * x, i * 0.71, 'YXZ');
      m.ball('#FA8629', [0, 0, 0.014], [0.046, 0.046, 0.029], flower);
      for (let j = 0; j < 5; j++) {
        const hinge = new THREE.Group();
        flower.add(hinge);
        hinge.rotation.z = j * TAU / 5;
        m.ball((i + j) % 2 ? '#FFE57C' : '#FFF2A5', [0, 0.086, 0], [0.052, 0.085, 0.017], hinge);
        s.tl.fromTo(hinge.rotation, { x: 1.324 }, { x: 0.134 + (j % 2) * 0.181, duration: 0.218,
          ease: 'back.out(1.34)' }, t + 0.121 + 0.007 * j);
      }
      popIn(s, sprout, t, 0.203, 0.841 + i * 0.034, 'sine.out');
      s.tl.to(sprout.rotation, { z: (i % 2 ? -1 : 1) * 0.166, duration: 0.19,
        ease: 'sine.inOut', repeat: 1, yoyo: true }, t + 0.206);
    }
    s.drop(garden, 0.827, 0.174);
    const from = floorAt(s, 0, 0.429, 0.08);
    const top = s.p(-0.841, 0.123, 0.161);
    const orb = rig(s, from);
    const gem = parts(s, orb);
    gem.ball('#EBF7DC', [0, 0, 0], [0.109, 0.109, 0.109]);
    gem.part(new THREE.SphereGeometry(0.127, 24, 16), glowMat(s, '#7FDEAD', { intensity: 1.52, fresnel: true }).material, [0, 0, 0]);
    gem.ball('#FFFFFF', [0.036, 0.041, 0.09], [0.024, 0.024, 0.014]);
    gem.ball('#EE6687', [0, 0.117, 0], [0.052, 0.046, 0.041]);
    for (const side of [-1, 1]) {
      const loop = gem.ring('#F587A4', [side * 0.108, 0.157, 0], 0.095, 0.031);
      loop.scale.set(1.13, 0.534, 1);
      loop.rotation.z = side * 0.43;
      const tie = new THREE.Group();
      tie.position.y = 0.127;
      orb.add(tie);
      gem.cut('#D74272', [side * 0.129, -0.067, -0.012], [[0, 0], [0.079, -0.058], [0.252, -0.072],
        [0.215, -0.112], [0.247, -0.151], [0.101, -0.124]], 0.012, tie).rotation.y = side < 0 ? Math.PI : 0;
      s.tl.to(tie.rotation, { z: -0.46 * side, duration: 0.206, repeat: 3, yoyo: true, ease: 'sine.inOut' }, 0.047);
    }
    popIn(s, orb, 0, 0.165);
    const via = s.p(-0.853, -0.531, 0.354);
    s.tl.to(orb.position, { x: via.x, y: via.y, z: via.z, duration: 0.217, ease: 'sine.inOut' }, 0.014);
    s.tl.to(orb.position, { x: top.x, y: top.y, z: top.z, duration: 0.248, ease: 'power1.out' }, 0.231);
    s.at(0.474, () => {
      glint(s, top, { color: '#EDFFF4', size: 0.274 });
      motes(s, top, { color: ['#7FD99A', '#FFFFFF', '#E8739F'], count: 15, spread: 0.268, speed: [0.2, 0.54], gravity: -0.29 });
      s.fx.light(top, { color: '#7FD99A', intensity: 3.2, attack: 0.086, duration: 0.415, distance: 2 });
    });
    sfx(s, 0.462, 'synergy_link', 0.22, 1.26);
    s.drop(orb, 0.785, 0.184);
  },

  // Wong — a sling-ring portal spits sparks beside him and the Kamar-Taj library sends a book flying through it.
  wong: (s) => {
    const at = s.p(0.95, 0.05, 0.1);
    const portal = rig(s, at);
    const rim = glowMat(s, '#F2A23A', { intensity: 3, opacity: 0.9 });
    const ring = prop(s, new THREE.TorusGeometry(0.34, 0.022, 8, 48), rim.material, undefined, portal);
    const inner = prop(s, new THREE.CircleGeometry(0.33, 40), glowMat(s, '#3A1405', { intensity: 0.6, opacity: 0.6, blend: 'alpha' }).material, undefined, portal);
    inner.position.z = -0.01;
    popIn(s, portal, 0, 0.18, 1, 'back.out(1.8)');
    s.tl.to(ring.rotation, { z: -TAU, duration: 0.8, ease: 'none' }, 0);
    // the rim sheds sparks round its circumference
    for (let i = 0; i < 4; i++) {
      s.at(0.05 + i * 0.12, () => {
        for (let k = 0; k < 6; k++) {
          const a = s.rng() * TAU;
          const p = at.clone().addScaledVector(s.right, Math.cos(a) * 0.34).addScaledVector(s.up, Math.sin(a) * 0.34);
          sparks(s, p, { color: ['#FFD07A', '#F2A23A'], count: 2, dir: dirOf(s, -Math.sin(a), Math.cos(a)), cone: 0.3, speed: [1.5, 3], gravity: 4 });
        }
      });
    }
    s.at(0.02, () => s.fx.light(at, { color: '#F2A23A', intensity: 7.6, duration: 0.68, distance: 2.4 }));
    sfx(s, 0, 'vfx_lightning', 0.25, 1.8);
    // a book shoots out
    const book = rig(s, at);
    const bk = s.fx.add(new THREE.Group(), book);
    prop(s, new THREE.BoxGeometry(0.22, 0.28, 0.06), solidMat(s, '#5A2010', { metal: 0.1, rough: 0.7 }), undefined, bk);
    plate(s, bk, drawBook, 0.22, 1.27, 128).position.z = 0.032;
    book.visible = false;
    fly(s, book, { from: at, to: s.p(0.62, -0.62, 0.45), t: 0.3, dur: 0.24, arc: 0.12, ease: 'power2.out', spin: [0, 0, -4] });
    sfx(s, 0.3, 'card_whoosh', 0.35, 1.1);
    s.drop(book, 0.85, 0.15);
    s.tl.to(portal.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.18, ease: 'back.in(2)' }, 0.66);
    s.drop(portal, 0.84, 0.02);
    word(s, 'SOLO WONG.', { t: 0.4, w: 1.1, where: 'below', fill: '#F2C46A', stroke: '#3A1405', hold: 0.4 });
  },

  // Gambit — three kinetically charged cards fan out of his hand and detonate in pink one after another: "CHÈRE."
  gambit: (s) => {
    const tex = canvasTex(s, drawAce, 128, 1.4);
    const hand = s.p(-0.75, -0.1, 0.3);
    const targets = [s.p(1.0, 0.55, 0.2), s.p(1.25, 0.0, 0.25), s.p(0.95, -0.5, 0.3)];
    targets.forEach((to, i) => {
      const card = rig(s, hand);
      prop(s, new THREE.PlaneGeometry(0.16, 0.22), spriteMat(s, tex, { blend: 'alpha' }), undefined, card).renderOrder = 31;
      prop(s, new THREE.PlaneGeometry(0.24, 0.3), glowMat(s, '#E91E63', { intensity: 2.2, opacity: 0.55 }).material, [0, 0, -0.005], card);
      const t = 0.04 + i * 0.08;
      card.visible = false;
      fly(s, card, { from: hand, to, t, dur: 0.22, arc: 0.06, ease: 'power2.out', spin: [0, 0, 14], trail: { color: '#FF4F9A', width: 0.04, length: 10 } });
      const boom = t + 0.22 + 0.1 + i * 0.04;
      s.at(boom, () => {
        sparks(s, to, { color: ['#FFFFFF', '#FF4F9A', '#E91E63'], count: 18, speed: [2, 4.5] });
        smoke(s, to, { color: ['#7A3A5A', '#4E2A3A'], count: 4, spread: 0.08, size: [0.12, 0.2] });
        glint(s, to, { color: '#FFC0DC', size: 0.36, life: 0.25 });
        s.fx.light(to, { color: '#FF4F9A', intensity: 22, duration: 0.3, distance: 3 });
        s.fx.shake(0.1);
      });
      s.drop(card, boom, 0.03);
    });
    sfx(s, 0.04, 'card_whoosh', 0.35, 1.4);
    sfx(s, 0.4, 'mythic_explosion', 0.3, 1.6);
    word(s, 'CHÈRE.', { t: 0.55, w: 0.85, at: s.p(-0.75, 0.55, 0.2), font: 'serif', italic: true, fill: '#FFD6E6', stroke: '#5D4037', hold: 0.4 });
  },
  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Toki — the seven stars of Hokuto light up on the glass one by one and join into the Big Dipper; then his painless Ujoken: a calm blue hush of falling petals.
  toki: (s) => {
    const W = s.fit(2.471, 2.178);
    const at = s.p(s.fit(0.415, 0.262), 0.694, 0.14);
    const light = glowMat(s, '#9FC7FF', { intensity: 1.828 }).material;
    const constellation = rig(s, at);
    const stars = parts(s, constellation);
    DIPPER.forEach(([x, y], i) => {
      const p = at.clone().addScaledVector(s.right, (x - 0.5) * W).addScaledVector(s.up, (0.5 - y) * W);
      const t = i * 0.045;
      const spark = new THREE.Group();
      constellation.add(spark);
      spark.position.set((x - 0.5) * W, (0.5 - y) * W, 0.013);
      stars.part(new THREE.OctahedronGeometry(0.055), '+#E1E9FF', [0, 0, 0], spark);
      stars.ring('#C9E6FF', [0, 0, 0], 0.091, 0.006, spark);
      popIn(s, spark, t, 0.113, i === 6 ? 1.24 : 0.86);
      s.tl.to(spark.rotation, { y: Math.PI, duration: 0.48, ease: 'sine.inOut' }, t + 0.04);
      s.at(t, () => {
        glint(s, p, { color: i === 6 ? '#FFFFFF' : '#7FB2FF', size: 0.3, life: 0.75 });
        motes(s, p, { color: ['#FFFFFF', '#9EC4E8'], count: 3, spread: 0.03, speed: [0.05, 0.2] });
      });
    });
    // Each line grows from the last star, including the closing edge.
    for (let i = 0; i < 7; i++) {
      const [x0, y0] = DIPPER[i]!, [x1, y1] = DIPPER[i === 6 ? 3 : i + 1]!;
      const dx = (x1 - x0) * W, dy = (y0 - y1) * W;
      const line = new THREE.CylinderGeometry(0.009, 0.012, Math.hypot(dx, dy), 7);
      line.translate(0, Math.hypot(dx, dy) / 2, 0);
      const connect = stars.part(line, light, [(x0 - 0.5) * W, (0.5 - y0) * W, 0]);
      connect.rotation.z = Math.atan2(-dx, dy);
      connect.scale.y = 0.001;
      s.tl.to(connect.scale, { y: 1, duration: 0.052, ease: 'sine.inOut' }, 0.014 + i * 0.045);
    }
    s.drop(constellation, 0.69, 0.21);
    const arm = rig(s, s.p(s.fit(-1.194, -0.913), -0.43, 0.076));
    const gentle = hand(s, arm, '#EBCAB1', '#F6E0D3');
    const sleeves = parts(s, gentle.root);
    sleeves.rod('#51708D', [0, -0.552, 0], [0, -0.199, 0], 0.171, 0.102);
    sleeves.rod('*#B49363', [0, -0.555, 0], [0, -0.509, 0], 0.178, 0.167);
    sleeves.rod('#27364F', [0, -0.562, 0], [0, -0.542, 0], 0.151);
    for (const sign of [-1, 1]) {
      const strip = sleeves.rod('#D8E4E8', [0.062 * sign, -0.492, 0.142], [0, -0.394, 0.152], 0.006);
      strip.scale.z = 0.651;
      sleeves.rod('*#D8BA87', [0, -0.498, 0.16], [0.049 * sign, -0.435, 0.151], 0.007);
    }
    for (let i = 0; i < 6; i++) {
      const radius = 0.118 + i * 0.015;
      const band = sleeves.rod(i === 4 ? '*#CBAC75' : i % 2 ? '#BAC5CE' : '#F4EBDF', [0, -0.228 - i * 0.049, 0], [0, -0.165 - i * 0.049, 0], radius + 0.018, radius);
      band.rotation.z = (i % 3 - 1) * 0.069;
    }
    const palm = gentle.root;
    palm.rotation.set(-0.74, 0.644, -1.087, 'ZXY');
    gentle.pose(0.571, 0.049, 0.497);
    const reach = { u: 0 };
    const x = s.fit(-0.935, -0.765);
    popIn(s, arm, 0.131, 0.192, s.fit(1.579, 1.228), 'power2.out');
    s.tl.to(reach, { u: 1, duration: 0.241, ease: 'power2.inOut', onUpdate() {
      const t = reach.u;
      gentle.pose([0.571 - 0.557 * t, 0.571 - 0.532 * t, 0.571 + 0.297 * t, 0.571 + 0.376 * t], 0.099 - 0.042 * t, 0.497 + 0.253 * t);
      s.p(x - s.fit(0.184, 0.065) * (1 - t), -0.43 + 0.747 * t, 0.119, arm.position);
      palm.rotation.set(-0.74 + t * 0.661, 0.644 - t * 0.987, -1.087 + t * 0.644, 'ZXY');
    } }, 0.169);
    const point = new THREE.Vector3();
    s.at(0.413, () => {
      gentle.fingers[0]!.end.getWorldPosition(point);
      glint(s, point, { color: '#E8F7FF', size: 0.296 });
      s.fx.shockwave(point, { color: '#A8D9FF', radius: 0.408, duration: 0.398, facing: 'camera', intensity: 1.133 });
      flakes(s, point, { shape: 'feather', color: ['#C6EEFF', '#FFFFFF'], dir: dirOf(s, -0.337, 1), count: 8, cone: 0.772, gravity: 0.417, speed: [0.414, 0.98] });
    });
    const relax = { u: 0 };
    s.tl.to(relax, { u: 1, duration: 0.298, ease: 'sine.inOut', onUpdate() {
      const t = relax.u;
      gentle.pose([0.014 + t * 0.189, 0.039 + t * 0.172, 0.868 - t * 0.582, 0.947 - t * 0.668], 0.057 + t * 0.086, 0.75 - 0.426 * t);
      palm.rotation.set(-0.079 - t * 0.991, -0.343 + t * 0.443, -0.443 - t * 0.691, 'ZXY');
      s.p(x - 0.071 * t, 0.317 - 0.497 * t, 0.119, arm.position);
    } }, 0.491);
    s.drop(arm, 0.746, 0.184);
    sfx(s, 0.02, 'stat_tick', 0.35, 1.4);
    sfx(s, 0.3, 'rarity_rare', 0.3, 0.9);
    s.at(0.3, () => s.fx.light(s.p(0.71, 0.51, 0.15), { color: '#9EC4E8', intensity: 7, attack: 0.08, duration: 0.6, distance: 3 }));
    // Ujoken: no pain, just a gentle fall of pale petals and a soft blue breath
    s.at(0.42, () => {
      flakes(s, s.p(0, 1.1, 0.1), { shape: 'feather', color: ['#FFFFFF', '#DCE8F4', '#6A8FB0'], count: 22, spread: [0.9, 0.1, 0.3], dir: [0, -1, 0], cone: 0.4, speed: [0.2, 0.5], gravity: 0.5, size: [0.049, 0.085], life: [1, 1.4] });
      smoke(s, floorAt(s, 0, 0.2, 0.1), { color: ['#9EC4E8', '#C8DCEE'], count: 6, spread: 0.4, opacity: [0.12, 0.2] });
    });
    word(s, 'HOKUTO UJOKEN', { t: 0.42, w: 1.3, where: 'below', fill: '#EDE8DC', stroke: '#2A3A50', halo: '#6A8FB0', hold: 0.42 });
  },

  // Fern — a Zoltraak circle snaps open and fires five killing beams in a rapid volley... then the pout: "HMPH."
  fern: (s) => {
    // The staff stays in the near plane. The volley passes behind the
    // case and separates into five distinct trajectories as it exits.
    const at = s.p(-0.963, 0.166, -0.29);
    const staff = rig(s, s.p(-0.963, 0.166, 0.09));
    const wood = parts(s, staff);
    wood.rod('#5E352C', [0, -1.02, 0], [0, -0.15, 0], 0.025, 0.046);
    wood.rod('*#B17C42', [0, -0.466, 0], [0, -0.32, 0], 0.051, 0.052);
    wood.ring('*#D6A75F', [0, -0.071, 0], 0.121, 0.022);
    wood.ball('#7D2D62', [0, -0.044, 0], [0.082, 0.097, 0.081]);
    wood.ball('+#FFE7EC', [-0.031, -0.021, 0.075], [0.024, 0.02, 0.012]);
    for (const e of [-1, 1]) {
      wood.rod('*#B87634', [0, -0.201, 0], [e * 0.182, -0.046, 0], 0.034, 0.012);
      wood.rod('*#D8B662', [e * 0.178, -0.053, 0], [e * 0.129, 0.146, 0], 0.018, 0.004);
    }
    staff.rotation.z = 0.26;
    popIn(s, staff, 0, 0.16);
    s.drop(staff, 0.711, 0.17);
    const circ = emblem(s, drawZoltraak, { t: 0, w: 0.97, at, blend: 'add', pop: 0.12, hold: 0.42, spin: 1.2, color: '#C9A8FF' });
    s.at(0.02, () => s.fx.light(at, { color: '#9B7BD6', intensity: 9, duration: 0.7, distance: 3 }));
    sfx(s, 0, 'synergy_link', 0.25, 1.6);
    const offs: [number, number][] = [[0, 0], [0.16, 0.12], [-0.14, -0.1], [0.12, -0.15], [-0.1, 0.16]];
    offs.forEach(([dx, dy], i) => {
      const t = 0.136 + i * 0.076;
      const from = at.clone().addScaledVector(s.right, 0.05).addScaledVector(s.up, dy * 0.7).addScaledVector(s.toCam, dx * 0.3);
      const to = s.p(3.03, 0.29 + dy * 4.2 + dx * 1.8, -0.45);
      s.tl.to(staff.rotation, { z: 0.26 + dy * 0.91, duration: 0.07, ease: 'sine.inOut' }, t - 0.061);
      s.tl.to(circ.mesh.scale, { x: 1.12, y: 1.12, duration: 0.036, yoyo: true, repeat: 1 }, t);
      s.at(t, () => {
        s.fx.beam(from, to, { color: '#D9C6FF', width: i === 4 ? 0.056 : 0.033, duration: 0.165, intensity: 2.45, attack: 0.04 });
        sparks(s, from, { color: ['#FFFFFF', '#C9A8FF'], count: 5, dir: s.right, cone: 0.7, speed: [2, 4] });
      });
    });
    s.at(0.14, () => s.fx.shake(0.12));
    sfx(s, 0.14, 'mythic_laser', 0.35, 1.5);
    sfx(s, 0.29, 'mythic_laser', 0.24, 1.62);
    sfx(s, 0.444, 'mythic_laser', 0.28, 1.8);
    const pout = word(s, 'HMPH.', { t: 0.58, w: 0.86, at: s.p(0.99, 0.62, 0.2), fill: '#EDE6F2', stroke: '#4A2E6E', hold: 0.38 });
    s.tl.to(pout.obj.scale, { x: 1.15, y: 0.9, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.74);
  },

  // Kurapika — the Dowsing Chain swings its crystal pendulum beside him; his eyes turn scarlet and the Chain Jail lashes across the frame.
  kurapika: (s) => {
    const steel = solidMat(s, '#C9CED6', { metal: 0.95, rough: 0.22, emissive: '#9BAFC5', emissiveIntensity: 0.52 });
    const linkG = s.fx.track(new THREE.TorusGeometry(0.039, 0.0125, 7, 18));
    const pivot = rig(s, s.p(1.05, 0.73, 0.2));
    const swing = s.fx.add(new THREE.Group(), pivot);
    for (let i = 0; i < 10; i++) {
      const l = prop(s, linkG, steel, [0, -0.04 - i * 0.074, 0], swing);
      l.rotation.set(0, i % 2 ? 1.1 : -0.36, 0);
      l.scale.y = 1.24;
    }
    const gem = prop(s, new THREE.OctahedronGeometry(0.105, 0), solidMat(s, '#ADD2F5', { metal: 0.42, rough: 0.101, emissive: '#5FA7E9', emissiveIntensity: 0.78 }), [0, -0.89, 0], swing);
    parts(s, swing).ring('*#F3CC67', [0, -0.852, 0], 0.094, 0.014).rotation.x = Math.PI / 2;
    s.tl.to(gem.rotation, { y: 4.9, duration: 0.65, ease: 'none' }, 0);
    gem.scale.y = 1.6;
    popIn(s, pivot, 0, 0.12, 1, 'power2.out');
    s.tl.fromTo(swing.rotation, { z: 0.49 }, { z: -0.43, duration: 0.25, yoyo: true, repeat: 2, ease: 'sine.inOut', immediateRender: false }, 0);
    s.at(0.14, () => glint(s, gem.getWorldPosition(new THREE.Vector3()), { color: '#CFE0FF', size: 0.22 }));
    sfx(s, 0.02, 'mythic_coin', 0.25, 2);
    s.drop(pivot, 0.67, 0.12);
    // scarlet eyes + Chain Jail
    emblem(s, drawScarletEyes, { t: 0.36, w: 1.1, aspect: 0.4, px: 512, at: s.p(0, 1.0, -0.4), blend: 'add', pop: 0.1, hold: 0.36 });
    s.at(0.36, () => s.fx.light(s.p(0, 0.9, -0.2), { color: '#D3122A', intensity: 20, duration: 0.5, distance: 4 }));
    const from = s.p(-1.8, -0.5, -0.2);
    const tip = rig(s, from);
    const tipSteel = s.fx.track(steel.clone());
    const blade = prop(s, new THREE.ConeGeometry(0.068, 0.22, 4), tipSteel, undefined, tip);
    blade.rotation.z = -Math.PI / 2;
    for (let i = 1; i <= 27; i++) {
      const link = prop(s, linkG, tipSteel, [-0.08 - i * 0.096, 0, 0], tip);
      link.rotation.x = i % 2 ? 1.06 : -0.41;
      link.scale.x = 1.72;
    }
    tip.rotateZ(0.228);
    tip.visible = false;
    fly(s, tip, { from, to: s.p(1.58, 0.4, -0.17), t: 0.42, dur: 0.254, arc: 0.12, ease: 'power1.out', trail: { color: '#CFD6E0', width: 0.025, length: 18, intensity: 1.2 } });
    sfx(s, 0.42, 'card_whoosh', 0.4, 1.2);
    s.drop(tip, 0.86, 0.13);
  },

  // Jolyne — Stone Free unravels her into string that spins a web in front of the slab; then "ORA ORA ORA!" and the butterfly brooch glints.
  'jolyne-cujoh': (s) => {
    const corner = s.p(-0.5, 0.8, -0.085);
    const center = s.p(s.fit(-0.961, -0.844), 0.14, -0.32);
    const spool = rig(s, corner);
    prop(s, new THREE.SphereGeometry(0.02, 8, 6), glowMat(s, '#BFFFEF', { intensity: 3 }).material, undefined, spool);
    fly(s, spool, { from: corner, to: center, t: 0, dur: 0.2, arc: -0.1, ease: 'power2.inOut', trail: { color: '#3BB8A0', width: 0.02, length: 14, intensity: 1.5 } });
    s.drop(spool, 0.22, 0.04);
    const web = sprite(s, { w: s.fit(1.75, 1.37), at: center, blend: 'add', opacity: 0.85, px: 512, draw: drawWeb });
    web.obj.scale.setScalar(0.001);
    s.tl.to(web.obj.scale, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'power2.out' }, 0.18);
    s.tl.to(web.mesh.rotation, { z: 0.3, duration: 0.6, ease: 'power1.out' }, 0.18);
    // Each strand pulls taut at its own angle before the disc catches up.
    const warp = rig(s, center);
    const weave = parts(s, warp);
    for (let i = 0; i < 7; i++) {
      const swivel = new THREE.Group();
      warp.add(swivel);
      const a = i * TAU / 7 + 0.08;
      swivel.rotation.z = a;
      const len = (0.709 + (i % 3) * 0.171) * s.fit(1, 0.732);
      weave.rod(i % 2 ? '#FCDE76' : '#9FFFEC', [0, 0, 0], [len, 0, 0.12], 0.011, 0.002, swivel);
      s.tl.from(swivel.scale, { x: 0.001, duration: 0.12, ease: 'power2.out' }, 0.14 + i * 0.021);
      s.tl.from(swivel.rotation, { z: a - 0.48, duration: 0.33, ease: 'power2.out' }, 0.14 + i * 0.021);
    }
    s.drop(warp, 0.68, 0.21);
    s.drop(web.obj, 0.75, 0.2);
    sfx(s, 0.18, 'synergy_link', 0.3, 1.5);
    // ORA rush: three slams staggered up the side
    [0, 1, 2].forEach((i) => {
      const t = 0.32 + i * 0.08;
      word(s, 'ORA', { t, w: s.fit(0.84, 0.551), at: s.p(s.fit(0.93 + i * 0.1, 0.79 + i * 0.017), -0.37 + i * 0.43, 0.2), fill: '#85FFDD', stroke: '#0B2A24', skew: -0.2, italic: true, hold: 0.32 - i * 0.04 });
      s.at(t, () => {
        sparks(s, s.p(0.5, -0.2 + i * 0.3, 0.2), { color: ['#FFFFFF', '#3BB8A0'], count: 6, dir: s.right, cone: 1, speed: [1.5, 3] });
        s.fx.shake(0.07);
      });
    });
    sfx(s, 0.32, 'mythic_punch', 0.35, 1.4);
    emblem(s, drawButterfly, { t: 0.56, w: 0.574, at: s.p(-0.973, 0.2, 0.2), blend: 'alpha', pop: 0.14, hold: 0.36 });
    s.at(0.6, () => glint(s, s.p(-0.975, 0.238, 0.25), { color: '#FFF0B0', size: 0.26 }));
  },

  // Teruki — four golden psychic blades of his Psycho Sword orbit and cut, then the gag: his blond hair slides off and flops onto the pedestal. A wig.
  'teruki-hanazawa': (s) => {
    const blades: THREE.Group[] = [];
    const makeBlade = () => glowMat(s, '#F2C94C', { intensity: 2.6 });
    const geo = s.fx.track(shapeGeo([[0, 0.31], [0.055, 0], [0, -0.23], [-0.055, 0]], 0.01));
    for (let i = 0; i < 4; i++) {
      const b = rig(s, s.center);
      prop(s, geo, makeBlade().material, undefined, b);
      const edge = parts(s, b);
      edge.ring('*#C68123', [0, -0.171, 0], 0.059, 0.014);
      edge.rod('#FFFFC8', [0, -0.139, 0.02], [0, 0.268, 0.01], 0.019, 0.002);
      popIn(s, b, i * 0.03, 0.1);
      const angle = 0.6 + i * 0.8;
      s.tl.to(b.rotation, { z: angle - Math.PI / 2, duration: 0.29, ease: 'sine.inOut' }, 0.07 + 0.03 * i);
      blades.push(b);
    }
    orbit(s, blades, { t: 0, dur: 0.36, radius: [0.75, 0.95], speed: 9 });
    s.at(0.02, () => s.fx.light(s.center.clone().addScaledVector(s.toCam, 0.4), { color: '#F2C94C', intensity: 7, duration: 0.5, distance: 3 }));
    sfx(s, 0.0, 'card_whoosh', 0.35, 1.5);
    blades.forEach((b, i) => {
      const t = 0.36 + i * 0.03;
      s.at(t, () => {
        const p = b.position.clone();
        s.fx.slash(p, { color: '#F2C94C', angle: 0.6 + i * 0.8, length: 0.9, width: 0.05, duration: 0.25, intensity: 2.6 });
      });
      s.drop(b, t, 0.05);
    });
    sfx(s, 0.36, 'vfx_slash', 0.3, 1.3);
    // the wig
    const from = s.p(0, 1.0, 0.18);
    const land = floorAt(s, 0.69, 0.52, 0.101);
    const wig = rig(s, from);
    const bow = parts(s, wig);
    bow.ball('#C1842F', [0, 0, 0], [0.243, 0.12, 0.198]);
    for (let i = -3; i <= 3; i++) {
      const clump = bow.ball(i % 2 ? '#FCCB42' : '#D89E27', [i * 0.074, 0.048 - 0.011 * i * i, 0.052], [0.063, 0.142, 0.113]);
      clump.rotation.z = i * 0.214;
      s.tl.to(clump.rotation, { z: 0.422 * i - 0.56, duration: 0.19, yoyo: true, repeat: 1 }, 0.52);
    }
    plate(s, wig, drawWig, 0.744, 0.72, 196).position.z = 0.153;
    popIn(s, wig, 0.4, 0.108);
    fly(s, wig, { from, to: land, t: 0.5, dur: 0.32, arc: 0.12, ease: 'power2.in', spin: [0, 0, -3] });
    wig.visible = true;
    s.tl.to(wig.scale, { y: 0.43, x: 1.24, duration: 0.046, ease: 'power2.out' }, 0.82);
    s.tl.to(wig.scale, { y: 0.8, x: 1, duration: 0.18, ease: 'elastic.out(1.2,0.44)' }, 0.866);
    s.tl.to(wig.rotation, { z: 0.12, duration: 0.206, ease: 'back.out(1.7)' }, 0.82);
    s.at(0.82, () => smoke(s, land, { color: ['#CFC7B8', '#A8A196'], count: 3, spread: 0.05, size: [0.06, 0.1] }));
    sfx(s, 0.82, 'card_place', 0.25, 1.8);
    s.drop(wig, 1.0, 0.15);
  },

  // Princess Peach — her pink parasol pops open and twirls; then she plucks a grinning turnip from the stone and lobs it.
  'principessa-peach': (s) => {
    const pAt = s.p(s.fit(-1.04, -0.834), 0.47, 0.2);
    const para = rig(s, pAt);
    para.scale.setScalar(s.fit(1, 0.848));
    const tilt = s.fx.add(new THREE.Group(), para);
    tilt.rotation.set(0.41, 0, 0.33);
    const canopy = s.fx.add(new THREE.Group(), tilt);
    const lace = parts(s, canopy);
    const panel = new THREE.PlaneGeometry(1, 1, 8, 8);
    const seam = panel.getAttribute('position');
    const point = (r: number, t: number) => {
      const a = TAU * t / 10;
      const flute = Math.sin(t * Math.PI);
      return new THREE.Vector3(Math.cos(a) * r * 0.486, 0.308 * (1 - r * r) + (0.025 * r - 0.074 * r ** 6) * flute, Math.sin(a) * r * 0.486);
    };
    for (let j = 0; j <= 8; j++) for (let i = 0; i <= 8; i++) {
      const v = point(j / 8, i / 8);
      seam.setXYZ(j * 9 + i, v.x, v.y, v.z);
    }
    panel.computeVertexNormals();
    const hem = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => point(1, i / 8))), 9, 0.012, 6);
    const rib = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, i) => point(i / 8, 0))), 9, 0.008, 5);
    for (let i = 0; i < 10; i++) {
      const slice = s.fx.add(new THREE.Group(), canopy);
      slice.rotation.y = TAU * i / 10;
      lace.part(panel, i % 2 ? '#EF5A94' : '#FFA7C7', [0, 0, 0], slice);
      lace.part(hem, '#FFF5D4', [0, 0, 0], slice);
      lace.part(rib, '#FFE6E8', [0, 0.004, 0], slice);
      lace.ball('*#F0AB3E', [0.486, 0, 0], [0.022, 0.023, 0.022], slice);
    }
    lace.ball('*#FFD350', [0, 0.324, 0], [0.051, 0.073, 0.051]);
    lace.rod('*#FFD54F', [0, -0.704, 0], [0, 0.31, 0], 0.021, 0.015, tilt);
    lace.part(new THREE.TorusGeometry(0.091, 0.026, 7, 18, Math.PI), '#F56391', [0.091, -0.7, 0], tilt).rotation.z = Math.PI;
    canopy.scale.set(0.085, 1.58, 0.085);
    s.tl.to(canopy.scale, { x: 1, y: 1, z: 1, duration: 0.19, ease: 'back.out(2.2)' }, 0);
    s.tl.to(canopy.rotation, { y: TAU * 0.73, duration: 0.82, ease: 'power1.out' }, 0);
    s.tl.to(tilt.rotation, { x: 0.18, z: -0.16, duration: 0.74, ease: 'sine.inOut' }, 0.12);
    s.at(0.06, () => flakes(s, pAt, { shape: 'star', color: ['#FFD54F', '#F48FB1', '#FFFFFF'], count: 10, spread: 0.25, blend: 'add', gravity: 0.8 }));
    sfx(s, 0.0, 'ui_click', 0.4, 0.8);
    s.drop(para, 0.85, 0.15);
    // the turnip
    const pull = floorAt(s, 0.78, 0.35, 0.02);
    const turnip = upright(s, pull);
    turnip.scale.setScalar(2.18);
    const body = prop(s, new THREE.SphereGeometry(0.09, 16, 12), solidMat(s, '#F4EEF2', { metal: 0, rough: 0.6, emissive: '#3A2A30', emissiveIntensity: 0.3 }), [0, 0.08, 0], turnip);
    body.scale.y = 0.95;
    const face = plate(s, turnip, drawTurnipFace, 0.134, 1, 128);
    face.position.set(0, 0.085, 0.091);
    const leafM = solidMat(s, '#5DBB63', { metal: 0, rough: 0.6 });
    for (let i = -1; i <= 1; i++) {
      const l = prop(s, new THREE.ConeGeometry(0.025, 0.14, 5), leafM, [i * 0.03, 0.22, 0], turnip);
      l.rotation.z = -i * 0.4;
    }
    turnip.visible = false;
    s.at(0.32, () => {
      turnip.visible = true;
      smoke(s, pull, { color: ['#A8A196', '#8C877F'], count: 4, spread: 0.06, size: [0.08, 0.14] });
    });
    s.tl.fromTo(turnip.position, { y: pull.y - 0.15 }, { y: pull.y + 0.12, duration: 0.12, ease: 'back.out(2)', immediateRender: false }, 0.32);
    sfx(s, 0.32, 'card_draw', 0.35, 1.6);
    const landing = floorAt(s, 1.145, 0.42, 0.044);
    s.tl.to(turnip.position, { x: landing.x, z: landing.z, duration: 0.47, ease: 'none' }, 0.5);
    s.tl.to(turnip.position, { y: pull.y + 1.19, duration: 0.22, ease: 'power1.out' }, 0.5);
    s.tl.to(turnip.position, { y: landing.y, duration: 0.25, ease: 'power1.in' }, 0.72);
    s.tl.to(turnip.rotation, { z: -TAU, duration: 0.45, ease: 'sine.inOut' }, 0.5);
    s.tl.to(turnip.scale, { y: 1.39, x: 2.71, duration: 0.055, yoyo: true, repeat: 1 }, 0.97);
    sfx(s, 0.5, 'card_whoosh', 0.3, 1.6);
    s.drop(turnip, 1.08, 0.13);
  },

  // Atom Eve — a pink atom of her power spins up beside her; she rewrites a lump of rock into a ripe red apple, atom by atom.
  'atom-eve': (s) => {
    const at = s.p(-0.85, 0.35, 0.2);
    const atom = rig(s, at);
    const ringM = glowMat(s, '#FF6FA8', { intensity: 2.6 });
    for (let i = 0; i < 3; i++) {
      const r = s.fx.add(new THREE.Group(), atom);
      r.rotation.z = (i / 3) * Math.PI;
      const tor = prop(s, new THREE.TorusGeometry(0.22, 0.008, 6, 40), ringM.material, undefined, r);
      tor.scale.y = 0.38;
      const e = prop(s, new THREE.SphereGeometry(0.022, 8, 6), glowMat(s, '#FFFFFF', { intensity: 3 }).material, [0.22, 0, 0], r);
      const st = { a: i * 2 };
      s.tl.to(st, { a: st.a + 14, duration: 0.8, ease: 'none', onUpdate: () => e.position.set(Math.cos(st.a) * 0.22, Math.sin(st.a) * 0.22 * 0.38, 0) }, 0);
    }
    prop(s, new THREE.SphereGeometry(0.05, 14, 10), glowMat(s, '#F8F8F8', { intensity: 2.6, fresnel: true }).material, undefined, atom);
    popIn(s, atom, 0, 0.18, 1, 'back.out(2)');
    s.tl.to(atom.rotation, { z: 1.2, duration: 0.8, ease: 'none' }, 0);
    s.at(0.02, () => s.fx.light(at, { color: '#E91E63', intensity: 14, duration: 0.7, distance: 3 }));
    sfx(s, 0, 'synergy_link', 0.3, 1.2);
    s.drop(atom, 0.82, 0.15);
    // rock → apple
    // The scan advances from stem to calyx. Each vertex passes through a
    // luminous front, leaving red skin behind while the bottom is still stone.
    const pt = s.p(1.002, -0.184, 0.21);
    const apple = rig(s, pt);
    const geo = new THREE.SphereGeometry(1, 26, 19);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const stone = new Float32Array(pos.count * 3);
    const skin = new Float32Array(pos.count * 3);
    const colors = new THREE.BufferAttribute(new Float32Array(pos.count * 3), 3);
    geo.setAttribute('color', colors);
    colors.setUsage(THREE.DynamicDrawUsage);
    pos.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const n = Math.hypot(x, z);
      const radius = 0.247 / Math.max(0.77, Math.abs(x), Math.abs(y), Math.abs(z), Math.abs(0.71 * x - 0.56 * y + 0.5 * z));
      const d = 0.3 * (0.926 + 0.156 * y + 0.042 * n * Math.cos(5 * Math.atan2(x, z)));
      stone.set([x * radius + y * 0.053, y * radius * 0.862, z * radius], 3 * i);
      skin.set([x * d, y * 0.276 - 0.084 * Math.max(0, y) ** 16 + 0.027 * Math.min(y, 0) ** 12, z * d], 3 * i);
    }
    const fruit = solidMat(s, '#FFFFFF', { rough: 0.31, metal: 0.07 });
    fruit.vertexColors = true;
    const body = prop(s, geo, fruit, [0, 0, 0], apple);
    const scan = parts(s, apple);
    const band = scan.ring('+#FF85B5', [0, 0.28, 0], 0.332, 0.019);
    band.rotation.x = Math.PI / 2;
    const progress = { height: 0.33 };
    const convert = () => {
      const h = progress.height;
      band.position.y = h;
      band.scale.setScalar(Math.sqrt(Math.max(0, 1 - (h / 0.324) ** 2)));
      for (let i = 0; i < pos.count; i++) {
        const j = i * 3;
        const u = THREE.MathUtils.smoothstep(stone[j + 1] - h, -0.076, 0.058);
        const k = 1 - u, flash = k * u * 6.7;
        pos.setXYZ(i, k * stone[j] + u * skin[j], k * stone[j + 1] + u * skin[j + 1], k * stone[j + 2] + u * skin[j + 2]);
        colors.setXYZ(i, 0.27 + u * 0.58 + flash, k * 0.24 + 0.019 + 0.24 * flash, k * 0.27 + 0.023 + 0.66 * flash);
      }
      pos.needsUpdate = colors.needsUpdate = true;
      geo.computeVertexNormals();
    };
    convert();
    body.frustumCulled = false;
    popIn(s, apple, 0.06, 0.16);
    const twig = new THREE.Group();
    apple.add(twig);
    scan.rod('#744126', [0, 0.187, 0], [0.061, 0.362, 0], 0.023, 0.014, twig);
    scan.ball('#76BE3E', [-0.069, 0.331, 0], [0.132, 0.061, 0.031], twig).rotation.z = -0.41;
    scan.rod('#C9E14A', [0.034, 0.3, 0.029], [-0.143, 0.351, 0.028], 0.005, 0.002, twig);
    popIn(s, twig, 0.395, 0.183);
    s.tl.to(apple.rotation, { y: 1.91, z: 0.219, duration: 0.57, ease: 'sine.inOut' }, 0.12);
    s.tl.to(apple.rotation, { y: 0.31, z: -0.113, duration: 0.41, ease: 'power2.out' }, 0.69);
    s.tl.to(progress, { height: -0.345, duration: 0.356, ease: 'sine.inOut', onUpdate: convert }, 0.335);
    burst(s, { count: 21, at: pt, spread: 0.38, velocity: { radial: [-0.6, -0.3] }, life: [0.25, 0.35], size: [0.013, 0.029], color: ['#FF6FA8', '#FFFFFF'], shape: 'square', intensity: [1.4, 2.2], delay: [0.3, 0.54] });
    s.at(0.72, () => glint(s, pt.clone().addScaledVector(s.up, 0.123).addScaledVector(s.right, -0.178).addScaledVector(s.toCam, 0.25), { color: '#FFE0EC', size: 0.23 }));
    sfx(s, 0.48, 'rarity_rare', 0.3, 1.4);
    s.drop(apple, 1.0, 0.2);
  },

  // Master Oogway — a peach drops from the sacred tree and bounces on the stone; then a vortex of peach blossoms: "NON ESISTONO INCIDENTI."
  'maestro-oogway': (s) => {
    const from = s.p(s.fit(1.02, 0.781), 1.263, 0.2);
    const branch = rig(s, from);
    const twig = parts(s, branch);
    twig.rod('#513321', [0.815, -0.216, 0], [0.38, 0.1, 0], 0.078, 0.052);
    twig.rod('#673623', [0.383, 0.1, 0], [-0.279, 0.21, 0], 0.052, 0.011);
    twig.rod('#673623', [0.517, -0.014, 0], [0.265, -0.246, 0], 0.041, 0.009);
    for (const [i, b] of [[-0.266, 0.191], [-0.056, 0.181], [0.332, 0.094], [0.27, -0.239], [0.431, -0.122]].entries()) {
      const petal = new THREE.Group();
      petal.position.set(b[0], b[1], 0.055);
      branch.add(petal);
      twig.ball('#FFC369', [0, 0, 0.013], [0.037, 0.037, 0.016], petal);
      for (let k = 0; k < 5; k++) {
        const a = i + k * TAU / 5;
        twig.ball(i % 2 ? '#F893B4' : '#F6CBD9', [0.067 * Math.cos(a), 0.067 * Math.sin(a), 0], [0.057, 0.042, 0.017], petal).rotation.z = a;
      }
      popIn(s, petal, i * 0.053, 0.181, 0.86 + 0.21 * (i % 2));
    }
    s.tl.to(branch.rotation, { z: 0.111, duration: 0.59, ease: 'sine.inOut' }, 0.08);
    s.drop(branch, 0.639, 0.19);
    const land = floorAt(s, 0.827, 0.356, 0.188);
    const peach = rig(s, from);
    prop(s, new THREE.SphereGeometry(0.08, 18, 14), solidMat(s, '#F7A97A', { metal: 0, rough: 0.5, emissive: '#5A2010', emissiveIntensity: 0.4 }), undefined, peach);
    prop(s, shapeGeo([[0, 0], [0.05, 0.025], [0.09, 0], [0.05, -0.02]], 0.004), solidMat(s, '#6B8E23', { metal: 0, rough: 0.6 }), [0.02, 0.08, 0], peach);
    const pulp = parts(s, peach);
    pulp.ball('#F18168', [-0.025, 0.004, 0.016], [0.058, 0.077, 0.069]);
    pulp.ball('#FFC285', [0.037, 0.003, 0.018], [0.052, 0.071, 0.064]);
    pulp.rod('#895139', [0, 0.062, 0], [-0.022, 0.117, 0], 0.008, 0.005);
    pulp.ball('#93B33F', [-0.05, 0.094, 0.009], [0.044, 0.018, 0.012]).rotation.z = -0.49;
    peach.scale.setScalar(2.24);
    fly(s, peach, { from, to: land, t: 0, dur: 0.26, ease: 'power1.in', spin: [0, 0, 1.74] });
    s.tl.to(peach.position, { y: land.y + 0.286, duration: 0.113, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.26);
    s.tl.to(peach.position, { y: land.y + 0.063, duration: 0.052, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.486);
    s.tl.to(peach.rotation, { z: -0.37, duration: 0.394, ease: 'power2.out' }, 0.26);
    s.tl.to(peach.position, { x: land.x + s.right.x * 0.155, z: land.z + s.right.z * 0.155, duration: 0.39, ease: 'power1.out' }, 0.26);
    s.at(0.26, () => smoke(s, land, { color: ['#CFC7B8', '#A8A196'], count: 3, spread: 0.05, size: [0.06, 0.1] }));
    sfx(s, 0.26, 'card_place', 0.3, 1.7);
    s.drop(peach, 0.95, 0.15);
    // petal vortex round the slab
    s.at(0.3, () => {
      burst(s, { count: 60, at: s.p(0, -0.6, 0), ring: { radius: [0.7, 0.95], axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.6, 1.2], swirl: [1.6, 2.4] }, life: [0.9, 1.2], size: [0.06, 0.1], color: ['#F8BBD0', '#F48FB1', '#FFFFFF'], gravity: -0.1, drag: 0.6, shape: 'feather', blend: 'alpha', spin: [-6, 6], intensity: [0.8, 1] });
      s.fx.light(s.p(-0.74, 0, 0.27), { color: '#F48FB1', intensity: 10, attack: 0.1, duration: 0.7, distance: 3 });
    });
    sfx(s, 0.3, 'card_whoosh', 0.3, 0.7);
    word(s, 'NON ESISTONO INCIDENTI.', { t: 0.38, w: 1.96, font: 'serif', italic: true, fill: '#FFF0F4', stroke: '#3E5A14', halo: '#F48FB1', hold: 0.5 });
  },

  // Soldier Boy — the winged shield strikes, returns on edge and catches the light of the chest blast.
  'soldier-boy': (s) => {
    const a = s.p(s.fit(-1.367, -0.927), 0.618, -0.584);
    const b = s.p(s.fit(1.196, 0.881), 0.269, 0.082);
    const shield = rig(s, a);
    const sh = new THREE.Group();
    shield.add(sh);
    const steel = parts(s, sh);
    const copper = '*#AC623D', brass = '*#DBAE67', bronze = '*#664532', dark = '*#273B35', bevel = '*#FFE2A5';
    const shape: [number, number][] = [[0, 0.377], [-0.129, 0.414], [-0.338, 0.461], [-0.331, 0.109], [-0.257, -0.183],
      [-0.181, -0.321], [0, -0.458], [0.181, -0.321], [0.257, -0.183], [0.331, 0.109], [0.338, 0.461], [0.129, 0.414]];
    steel.cut(brass, [0, 0, 0], shape, 0.068);
    steel.cut(bronze, [0, 0.009, 0.039], shape, 0.021).scale.set(0.928, 0.922, 1);
    steel.cut(dark, [0, 0.013, 0.056], shape, 0.02).scale.set(0.858, 0.841, 1);
    steel.cut(copper, [0, 0.014, 0.064], [[0, 0.216], [0.172, 0.117], [0, -0.31], [-0.172, 0.117]], 0.024);
    for (const sign of [-1, 1]) {
      const wing = new THREE.Group();
      sh.add(wing);
      wing.scale.x = sign;
      // Nested copper and brass feather edges leave an open channel between ribs.
      for (let i = 0; i < 5; i++) {
        const length = 0.264 - 0.023 * i;
        const root = 0.15 - i * 0.097, tip = 0.394 - i * 0.129;
        const offset = (root + tip - 0.071) / 2;
        steel.cut(i === 0 ? bevel : i % 2 ? brass : copper, [length / 2 + 0.029, offset, 0.087],
          [[0, root], [length, tip], [length - 0.009, tip - 0.086], [0.002, root - 0.071]], 0.021, wing);
        steel.rod(brass, [0.025, root, 0.103], [length + 0.027, tip, 0.104], 0.009, 0.004, wing);
        steel.ball(bronze, [length + 0.006, tip - 0.055, 0.104], [0.012, 0.012, 0.006], wing);
      }
      steel.rod('#442A20', [0.127, 0.207, -0.046], [0.127, 0.166, -0.126], 0.034, 0.029, wing);
      steel.rod('#69412C', [0.127, 0.166, -0.126], [0.127, -0.076, -0.126], 0.031, 0.031, wing);
      steel.rod('#442A20', [0.127, -0.076, -0.126], [0.127, -0.124, -0.038], 0.029, 0.034, wing);
    }
    steel.cut(brass, [-0.009, 0.221, 0.129], [[-0.034, -0.103], [-0.023, 0.026], [-0.109, 0.041], [-0.059, 0.104],
      [0.04, 0.097], [0.099, -0.071], [0.042, -0.107]], 0.041);
    steel.ball(dark, [-0.031, 0.284, 0.154], [0.015, 0.013, 0.008]);
    steel.ring(brass, [0, 0.02, 0.121], 0.116, 0.014);
    steel.rod(dark, [0, 0.02, 0.063], [0, 0.02, 0.125], 0.111);
    steel.cut(bevel, [0, 0.032, 0.143], starPts(0, 0, 0.099, 0.042, 5, Math.PI / 2), 0.027);
    sh.scale.setScalar(s.fit(1.083, 0.903));
    sh.rotation.set(-0.174, -0.225, -0.217, 'ZXY');
    s.tl.to(sh.rotation, { y: 1.25, z: -6.081, duration: 0.141, ease: 'power1.in' }, 0.012);
    s.tl.to(sh.rotation, { y: -0.587, z: -TAU * 2 + 0.176, duration: 0.078, ease: 'power1.out' }, 0.153);
    s.tl.to(sh.rotation, { y: -1.334, z: -TAU * 2 - 0.922, duration: 0.105, ease: 'power1.in' }, 0.244);
    s.tl.to(sh.rotation, { y: 0.192, x: -0.127, z: -TAU * 3 - 0.199, duration: 0.146, ease: 'power1.out' }, 0.349);
    s.tl.to(sh.rotation, { y: 0.575, z: -TAU * 3 + 0.227, duration: 0.306, ease: 'sine.inOut' }, 0.503);
    fly(s, shield, { from: a, to: b, t: 0, dur: 0.24, arc: 0.12, ease: 'power1.inOut', trail: { color: '#E8E0C8', width: 0.04, length: 10, intensity: 1.2 } });
    fly(s, shield, { from: b, to: s.p(s.fit(-1.091, -0.879), -0.233, 0.111), t: 0.24, dur: 0.24, arc: -0.49, ease: 'power2.out' });
    park(shield, a);
    s.at(0.24, () => {
      sparks(s, b, { color: ['#FFFFFF', '#E8E0C8'], count: 10, speed: [2, 4] });
      s.fx.shake(0.08);
    });
    sfx(s, 0.24, 'clash_hit', 0.35, 1.5);
    s.drop(shield, 0.72, 0.15);
    // the blast
    const chest = s.onSlab(0.064, -0.254, 0.137);
    const orb = rig(s, chest);
    prop(s, new THREE.SphereGeometry(0.12, 18, 12), glowMat(s, '#FF9A3C', { intensity: 2.6, fresnel: true }).material, undefined, orb);
    popIn(s, orb, 0.36, 0.14, 1.3, 'power2.in');
    s.tl.to(orb.rotation, { y: 1.86, duration: 0.212, onUpdate() {
      s.onSlab(0.064, -0.254, 0.137, chest);
      orb.position.copy(chest);
    } }, 0.345);
    s.at(0.36, () => s.fx.light(chest, { color: '#FF7A1A', intensity: 8, attack: 0.14, duration: 0.6, distance: 3 }));
    sfx(s, 0.36, 'mythic_charge', 0.3, 1.5);
    s.at(0.52, () => {
      s.fx.beam(chest, s.p(2.8, 0.35, 1.2), { color: '#FF7A1A', width: 0.143, duration: 0.33, intensity: 2.64, attack: 0.03 });
      s.fx.flash('#FFB070', 0.18, 0.25);
      s.fx.shake(0.2);
      s.fx.shock(chest, { strength: 0.03, radius: 0.3, duration: 0.35 });
      sparks(s, chest, { color: ['#FFE0A0', '#FF7A1A'], count: 22, speed: [2.5, 5] });
    });
    s.drop(orb, 0.52, 0.06);
    sfx(s, 0.52, 'mythic_explosion', 0.35, 1.3);
  },

  // Ozymandias — a bullet screams in... and stops dead between his fingers (time pinches); he lets it drop: the golden pyramid: "L'HO FATTO 35 MINUTI FA."
  ozymandias: (s) => {
    const from = s.p(2.4, 0.25, 0.4);
    const x = s.fit(0.953, 0.781);
    const stop = s.p(x, 0.177, 0.214);
    const bullet = rig(s, from);
    const size = s.fit(1.056, 0.817);
    bullet.scale.setScalar(size);
    const slug = parts(s, bullet);
    slug.rod('*#B86D3C', [-0.047, 0, 0], [0.108, 0, 0], 0.051);
    slug.ball('*#D29554', [-0.046, 0, 0], [0.088, 0.051, 0.051]);
    for (let k = 0; k < 3; k++) slug.rod('*#8E5032', [0.051 + k * 0.019, 0, 0], [0.059 + k * 0.019, 0, 0], 0.052);
    fly(s, bullet, { from, to: stop, t: 0, dur: 0.12, ease: 'none', trail: { color: '#FFE6A0', width: 0.02, length: 10 } });
    // Grip from the right. Each digit closes about its own knuckle.
    const pinch = rig(s, stop);
    const gold = parts(s, pinch);
    const alloy = '*#E9B547', shade = '*#A36A28', trim = '*#FFF0A1', purple = '#53286D';
    gold.ball(alloy, [0.472, -0.003, -0.104], [0.216, 0.195, 0.144]);
    gold.rod(purple, [0.476, 0, -0.082], [0.747, -0.041, -0.12], 0.138, 0.187);
    gold.rod(alloy, [0.566, -0.009, -0.083], [0.632, -0.032, -0.103], 0.178, 0.181);
    for (let k = 0; k < 3; k++) {
      const px = 0.252 + k * 0.058;
      const py = 0.102 - k * 0.069;
      const pz = -0.055 + k * 0.053;
      gold.rod(shade, [0.388 + k * 0.038, py, pz], [px, py, pz], 0.053, 0.048);
      gold.ball(alloy, [px, py, pz], [0.061, 0.054, 0.052]);
      gold.rod(alloy, [px, py, pz], [px + 0.084, py - 0.077, pz + 0.04], 0.044, 0.04);
    }
    for (const sd of [-1, 1]) {
      const digit = new THREE.Group();
      pinch.add(digit);
      digit.position.set(0.419, sd * 0.115, 0.004);
      digit.scale.y = sd;
      gold.ball(alloy, [0, 0, 0], [0.09, 0.079, 0.076], digit);
      gold.rod(alloy, [0, 0, 0], [-0.182, 0.096, 0.003], 0.08, 0.068, digit);
      gold.ball(shade, [-0.182, 0.096, 0.003], [0.075, 0.066, 0.067], digit);
      gold.rod(alloy, [-0.185, 0.096, 0.003], [-0.295, 0.063, 0.004], 0.066, 0.054, digit);
      gold.rod(trim, [-0.186, 0.096, 0.007], [-0.21, 0.089, 0.008], 0.07, 0.067, digit);
      gold.ball(shade, [-0.291, 0.065, 0.008], [0.055, 0.051, 0.055], digit);
      gold.rod(alloy, [-0.291, 0.061, 0.005], [-0.41, -0.009, 0.005], 0.058, 0.056, digit);
      gold.ball(alloy, [-0.409, -0.008, 0.005], [0.064, 0.056, 0.058], digit);
      gold.ball(trim, [-0.407, 0.021, 0.049], [0.046, 0.029, 0.015], digit).rotation.z = 0.502;
      digit.rotation.z = sd * -0.703;
      s.tl.to(digit.rotation, { z: 0, duration: 0.092, ease: 'power2.in' }, 0.028);
      s.tl.to(digit.rotation, { z: -sd * 0.547, duration: 0.147, ease: 'sine.inOut' }, 0.383);
    }
    popIn(s, pinch, 0.006, 0.092, size, 'power3.out');
    s.at(0.12, () => {
      s.fx.hitStop(0.05);
      glint(s, stop, { color: '#FFF0C0', size: 0.4 });
      burst(s, { count: 1, at: stop, life: 0.35, size: 0.5, endScale: 1.6, color: '#D4AF37', shape: 'ring', intensity: 2.6 });
      s.fx.light(stop, { color: '#D4AF37', intensity: 6, duration: 0.4, distance: 3 });
    });
    sfx(s, 0.12, 'mythic_timestop', 0.3, 1.6);
    s.drop(pinch, 0.484, 0.117);
    const drop = floorAt(s, x, 0.3, 0.087);
    fly(s, bullet, { from: stop, to: drop, t: 0.4, dur: 0.22, ease: 'power2.in', spin: [0, 0, 8] });
    park(bullet, from);
    s.tl.to(bullet.position, { y: drop.y + 0.118, duration: 0.068, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.62);
    s.tl.to(bullet.rotation, { z: Math.PI, duration: 0.154, ease: 'sine.out' }, 0.62);
    s.at(0.62, () => sparks(s, drop, { color: ['#FFE6A0'], count: 4, speed: [0.5, 1.2] }));
    sfx(s, 0.62, 'mythic_coin', 0.25, 2.2);
    s.drop(bullet, 0.8, 0.12);
    const pyramid = rig(s, s.p(0, 1.128, -0.196));
    const courses = parts(s, pyramid);
    const tiers = 7;
    for (let k = 0; k < tiers; k++) {
      const layer = new THREE.Group();
      pyramid.add(layer);
      const r = 0.491 * (1 - k / tiers);
      const apex = k === tiers - 1;
      const next = apex ? 0 : r - 0.491 / tiers;
      courses.part(new THREE.CylinderGeometry(next, r, 0.069, 4), apex ? '+#FFF1B2' : alloy, [0, 0.034, 0], layer);
      courses.part(new THREE.CylinderGeometry(r, r, 0.012, 4), k % 2 ? purple : shade, [0, 0, 0], layer);
      layer.position.y = -0.259 + k * 0.081 + (apex ? 0.041 : 0);
      layer.rotation.y = -Math.PI * (0.573 + k * 0.096);
      popIn(s, layer, 0.216 + k * 0.033, 0.148, 1, 'power2.out');
      s.tl.to(layer.rotation, { y: 0.539, duration: 0.263, ease: 'power2.out' }, 0.216 + k * 0.028);
    }
    s.at(0.623, () => glint(s, s.p(0, 1.462, -0.19), { color: '#FFF0AB', size: 0.293 }));
    s.drop(pyramid, 0.785, 0.173);
    word(s, "L'HO FATTO 35 MINUTI FA.", { t: 0.48, w: 2.15, where: 'below', fill: '#F6E6B0', stroke: '#3A2A6A', hold: 0.42 });
  },
  /* ── epics: small set pieces ─────────────────────────────────────────── */

  // Cell — the white stone tiles of the Cell Games ring punch up round the pedestal; then a Kamehameha charges in his cupped hands and fires: "PERFETTO!"
  cell: (s) => {
    const tileM = solidMat(s, '#E9E3EF', { metal: 0.05, rough: 0.75, emissive: '#2A2830', emissiveIntensity: 0.4 });
    const tileG = new THREE.BoxGeometry(0.26, 0.06, 0.26);
    const ring = s.fx.add(new THREE.Group());
    const spots: [number, number][] = [];
    for (let i = -3; i <= 3; i++) {
      spots.push([i * 0.3, -0.5], [i * 0.3, 0.75]);
    }
    for (const z of [-0.2, 0.05, 0.3, 0.55]) spots.push([-0.95, z], [0.95, z]);
    spots.forEach(([x, z], i) => {
      const at = floorAt(s, x, z, 0.03);
      const t = (Math.abs(x) + Math.abs(z - 0.1)) * 0.08;
      const tile = prop(s, tileG, tileM, at.clone().setY(at.y - 0.12), ring);
      tile.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
      tile.visible = false;
      s.at(t, () => (tile.visible = true));
      s.tl.to(tile.position, { y: at.y, duration: 0.1, ease: 'back.out(3)' }, t);
      if (i % 3 === 0) s.at(t + 0.05, () => smoke(s, at, { color: ['#CFC7B8', '#A8A196'], count: 2, spread: 0.08, size: [0.08, 0.14] }));
    });
    const pillars = parts(s, ring);
    for (const d of [-1, 1]) for (const z of [-1, 1]) {
      const post = new THREE.Group();
      ring.add(post);
      post.position.copy(floorAt(s, d * 0.907, z > 0 ? 0.731 : -0.473, 0.064));
      post.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
      pillars.box('#BCB4B0', [0, 0.051, 0], [0.221, 0.116, 0.211], post);
      pillars.rod('#D2C7B4', [0, 0.047, 0], [0, 0.335, 0], 0.092, 0.079, post);
      pillars.rod('*#DBAA46', [0, 0.316, 0], [0, 0.392, 0], 0.092, 0.087, post);
      pillars.rod('*#E6BD63', [0, 0.387, 0], [0, 0.718, 0], 0.079, 0.003, post);
      popIn(s, post, 0.108 + d * 0.032, 0.188);
      s.tl.to(post.rotation, { z: -d * 1.413, duration: 0.211, ease: 'power2.in' }, 0.511 + (z + 1) * 0.058);
      s.at(0.719 + (z + 1) * 0.058, () => sparks(s, post.localToWorld(new THREE.Vector3(0, 0.541, 0)), { count: 8, color: ['#F7D574', '#C6BAA8'] }));
    }
    s.at(0.05, () => s.fx.shake(0.12));
    sfx(s, 0.02, 'mythic_rumble', 0.3, 1.4);
    s.drop(ring, 1.0, 0.22);
    // Kamehameha
    const hands = s.p(-s.fit(1.135, 0.878), -0.035, 0.143);
    const cup = rig(s, hands);
    const shell = parts(s, cup);
    for (const d of [-1, 1]) {
      const arm = new THREE.Group();
      cup.add(arm);
      const palm = hand(s, arm, '#DDD7DF', '#C7C8D6');
      palm.root.scale.x = d;
      const shape = { k: 0.186 };
      const bend = () => palm.pose([shape.k, shape.k, shape.k + 0.045, shape.k + 0.077], 0.177, shape.k * 0.695);
      bend();
      shell.rod('*#321F47', [0, -0.151, 0.012], [0, -0.235, 0], 0.123, 0.148, arm);
      shell.rod('#73AA2C', [0, -0.234, 0], [0.064, -0.587, -0.123], 0.139, 0.183, arm);
      for (let i = 0; i < 13; i++) {
        const u = (i + 1) / 14, a = 1.186 * Math.cos(i * 3.9);
        const r = 0.14 + 0.045 * u;
        const dot = shell.ball('#242338', [u * 0.064 + r * Math.sin(a), -0.231 - u * 0.344, -0.123 * u + Math.cos(a) * r],
          [0.024 + 0.012 * Math.cos(i * 1.71), 0.031, 0.007], arm);
        dot.rotation.y = a;
      }
      shell.rod('*#322442', [0.053, -0.544, -0.107], [0.083, -0.634, -0.177], 0.184, 0.144, arm);
      arm.position.set(0.194, d * 0.589, -0.176);
      arm.rotation.set(0.232, 0.113, d > 0 ? 2.695 : 0.344);
      popIn(s, arm, 0.045, 0.148, s.fit(1.112, 0.927));
      s.tl.to(arm.position, { x: 0.166, y: 0.198 * d, z: -0.18, duration: 0.229, ease: 'power2.out' }, 0.081);
      s.tl.to(arm.rotation, { z: d > 0 ? 1.828 : 1.29, x: d * 0.284, duration: 0.232, ease: 'power2.out' }, 0.079);
      s.tl.to(shape, { k: 0.509, duration: 0.195, ease: 'power1.inOut', onUpdate: bend }, 0.115);
      for (let j = 0; j < 3; j++) s.at(0.221 + j * 0.086 - d * 0.022, () => {
        s.fx.bolt(palm.fingers[j]!.end.getWorldPosition(new THREE.Vector3()), hands,
          { width: 0.011, jitter: 0.133, segments: 7, duration: 0.113, color: '#67D6FF', branches: 1 });
      });
      s.tl.to(arm.position, { y: d * 0.113, x: d * 0.197 + 0.057, z: -0.048, duration: 0.112, ease: 'power2.in' }, 0.388);
      s.tl.to(arm.rotation, { z: d > 0 ? 0.337 : 0.811, y: d * 0.609, x: 0.471, duration: 0.161, ease: 'power1.inOut' }, 0.365);
      s.tl.to(shape, { k: 0.083, duration: 0.107, onUpdate: bend }, 0.399);
      s.tl.to(arm.position, { y: '-=0.084', x: '+=0.083', duration: 0.119, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.511);
    }
    s.drop(cup, 0.842, 0.147);
    const orb = rig(s, hands);
    prop(s, new THREE.SphereGeometry(0.06, 16, 12), glowMat(s, '#E6F6FF', { intensity: 3 }).material, undefined, orb);
    prop(s, new THREE.SphereGeometry(0.174, 18, 14), glowMat(s, '#3FA9F5', { intensity: 2.4, fresnel: true }).material, undefined, orb);
    popIn(s, orb, 0.18, 0.3, 1.3, 'power2.in');
    burst(s, { count: 22, at: hands, spread: 0.45, velocity: { radial: [-1.6, -1.0] }, life: [0.22, 0.3], size: [0.01, 0.02], color: ['#7CC8FF', '#FFFFFF'], shape: 'spark', stretch: 0.05, intensity: [1.8, 2.6], delay: [0.18, 0.36] });
    s.at(0.18, () => s.fx.light(hands, { color: '#3FA9F5', intensity: 4.586, attack: 0.3, duration: 0.7, distance: 3 }));
    sfx(s, 0.18, 'mythic_charge', 0.3, 1.2);
    word(s, 'KA-ME-HA-ME...', { t: 0.18, w: 1.4, fill: '#E6F6FF', stroke: '#0A192A', halo: '#132C37', skew: -0.12, hold: 0.24 });
    s.at(0.5, () => {
      const target = s.p(-2.39, 2.67, -0.34);
      s.fx.beam(hands, target, { color: '#238DEE', width: 0.208, duration: 0.36, intensity: 2.9, attack: 0.05 });
      s.fx.beam(hands, target, { color: '#D9F6FF', width: 0.046, duration: 0.32, intensity: 2.8, attack: 0.05 });
      s.fx.flash('#D8F0FF', 0.11, 0.21);
      s.fx.shake(0.22);
      s.fx.fov(2.5);
      sparks(s, hands, { color: ['#FFFFFF', '#5BBEFF'], count: 22, dir: dirOf(s, -0.58, 1), cone: 0.9, speed: [3, 6] });
    });
    sfx(s, 0.5, 'mythic_laser', 0.4, 0.95);
    s.drop(orb, 0.5, 0.05);
    word(s, 'PERFETTO!', { t: 0.56, w: 1.25, where: 'below', fill: '#C6F07A', stroke: '#2A1A30', skew: -0.15, hold: 0.42 });
  },

  // Kaworu — he hums the Ode to Joy, its notes drifting past; then orange octagons of his A.T. Field ripple out in front of the slab, absolute.
  'kaworu-nagisa': (s) => {
    // The concert grand's second phrase. The pitches determine both the
    // vertical positions on the staff and the notes heard over the field.
    const notes = rig(s, s.p(0, 1.112, -0.07));
    const kit = parts(s, notes);
    const piano = instrument(s.ctx, 'piano');
    const score = [1, 0, -2, -4, -4, -2, 0];
    const heights = [3, 2, 1, 0, 0, 1, 2];
    for (let i = 0; i < 5; i++) {
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: 19 }, (_, j) =>
        new THREE.Vector3((j / 9 - 1) * s.fit(1.218, 0.939), -0.184 + i * 0.081 + 0.069 * Math.sin(j * 0.351), -0.141)));
      const wire = kit.part(new THREE.TubeGeometry(curve, 29, 0.0045, 5), '*#BBBAB7', [0, 0, 0]);
      s.tl.fromTo(wire.scale, { x: 0.01 }, { x: 1, duration: 0.209, ease: 'power2.out' }, 0.019 * i);
    }
    const plumage = rig(s, s.p(0, -0.217, -0.568));
    const angel = parts(s, plumage);
    for (const d of [-1, 1]) {
      const wing = new THREE.Group();
      plumage.add(wing);
      wing.position.x = d * 0.279;
      wing.scale.x = d * s.fit(1, 0.715);
      for (let j = 0; j < 11; j++) {
        const feather = new THREE.Group();
        wing.add(feather);
        const length = 1.441 - 0.061 * j;
        angel.cut(j % 2 ? '#E1E9F7' : '#AFBECE', [length * 0.5, 0, j * 0.018], [[0, 0], [0.561, 0.097],
          [length * 0.807, 0.093], [length, 0.18], [length * 0.862, -0.051], [0.534, -0.089]], 0.025, feather);
        angel.rod('*#B5C5DD', [0, 0, j * 0.018 + 0.018], [length * 0.919, 0.041, j * 0.018 + 0.018], 0.014, 0.003, feather);
        s.tl.fromTo(feather.rotation, { z: 1.495 }, { z: 0.912 - j * 0.175, duration: 0.359, ease: 'power3.out' }, 0.043 + j * 0.021);
      }
      s.tl.to(wing.rotation, { x: 0.389, y: -0.289 * d, duration: 0.393, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.18);
    }
    popIn(s, plumage, 0.061, 0.216);
    s.drop(plumage, 0.929, 0.149);
    for (const [j, key] of score.entries()) {
      const n = new THREE.Group();
      notes.add(n);
      const x = (j - 3) * s.fit(0.319, 0.252);
      const y = -0.127 + heights[j]! * 0.042 + 0.069 * Math.sin(Math.PI * (j + 1) / 4);
      n.position.set(x, y, 0.136);
      const shade = j === 6 ? '+#FF7F76' : '+#E2EEFF';
      kit.ball(shade, [0, 0, 0], [0.074, 0.047, 0.028], n).rotation.z = 0.463;
      kit.rod(shade, [0.064, 0, 0], [0.064, 0.277, 0], 0.012, 0.009, n);
      const t = 0.046 + 0.14 * j;
      popIn(s, n, t - 0.031, 0.114);
      s.at(t, () => {
        piano(key, j === 6 ? 0.339 : 0.269, x * 0.283, j === 6 ? 0.656 : 0.326);
        glint(s, n.getWorldPosition(new THREE.Vector3()), { color: '#D5E4FF', size: 0.224 });
      });
      s.tl.to(n.position, { y: y + 0.167, duration: 0.213, ease: 'power2.out' }, t + 0.024);
      s.tl.to(n.rotation, { y: 1.119, duration: 0.267, ease: 'power1.in' }, t + 0.056);
    }
    s.drop(notes, 0.974, 0.151);
    const field = rig(s, s.p(0, 0, -0.27));
    const center = field.position;
    for (const [i] of score.entries()) {
      const t = 0.046 + i * 0.14;
      const oct = new THREE.Group();
      field.add(oct);
      const glass = parts(s, oct);
      for (let j = 0; j < 8; j++) {
        const a = TAU * j / 8;
        const segment = new THREE.Group();
        segment.rotation.z = a;
        oct.add(segment);
        glass.box(i % 2 ? '+#F86E29' : '+#FFA757', [0, 0.924, 0], [0.758, 0.016, 0.029], segment);
        glass.box('+#F07842', [0, 0.876, -0.039], [0.706, 0.007, 0.017], segment);
        glass.ball('*#EDAB62', [0.38, 0.924, 0.003], [0.027, 0.028, 0.029], segment);
      }
      const target = 1.523 + 0.062 * i;
      oct.visible = false;
      s.tl.set(oct, { visible: true }, t);
      s.tl.fromTo(oct.position, { z: -0.293 }, { z: 0.28, duration: 0.386 }, t);
      s.tl.fromTo(oct.scale, { x: 0.449, y: 0.449, z: 1 }, { x: target, y: target, z: 1, duration: 0.367, ease: 'power2.out' }, t);
      s.tl.to(oct.rotation, { x: 0.113, y: (i % 2 ? 1 : -1) * 0.172, duration: 0.335 }, t);
      s.drop(oct, t + 0.221, 0.166);
    }
    s.at(0.26, () => {
      s.fx.light(center, { color: '#FF9A2A', intensity: 8, duration: 0.57, distance: 4 });
      s.fx.shock(center, { strength: 0.03, radius: 0.45, duration: 0.45 });
      s.fx.shake(0.14);
      glint(s, s.p(1.02, 0.44, 0.05), { color: '#FFE0B0', size: 0.5 });
    });
    sfx(s, 0.26, 'mythic_glass', 0.35, 1.3);
    s.tl.set(field, { visible: false }, 1.212);
    word(s, 'A.T. FIELD', { t: 0.4, w: 1.1, where: 'below', fill: '#FFC070', stroke: '#4A0A12', halo: '#D2122E', hold: 0.42 });
  },

  // Milim — a jar of honey pops up beside her (that's all it takes to buy her)... then DRAGO NOVA: a pink-and-blue star beam tears into the sky.
  'milim-nava': (s) => {
    const jarAt = floorAt(s, s.fit(-0.904, -0.738), 0.323, 0.02);
    const jar = upright(s, jarAt);
    const pot = parts(s, jar);
    const glass = solidMat(s, '#FFDCA8', { opacity: 0.227, rough: 0.081, metal: 0.194 });
    const gold = solidMat(s, '#FA9413', { emissive: '#FF8014', emissiveIntensity: 0.547, rough: 0.166, metal: 0.17 });
    const nectar = pot.part(new THREE.CylinderGeometry(0.191, 0.17, 1, 24).translate(0, 0.5, 0), gold, [0, 0.018, 0]);
    nectar.scale.y = 0.331;
    pot.part(new THREE.CylinderGeometry(0.211, 0.189, 0.46, 28, 1, true), glass, [0, 0.241, 0]);
    pot.ring('*#DFA456', [0, 0.029, 0], 0.178, 0.022).rotation.x = 1.571;
    pot.ring('*#FFF1C4', [0, 0.463, 0], 0.213, 0.018).rotation.x = 1.571;
    for (const d of [-1, 1])
      pot.rod('#FFEDAB', [d * 0.151, 0.157, 0.133], [d * 0.152, 0.382, 0.153], 0.006, 0.013);
    plate(s, jar, drawHoney, 0.333, 0.56, 256).position.set(0, 0.231, 0.214);
    const lid = new THREE.Group();
    jar.add(lid);
    lid.position.y = 0.503;
    pot.rod('#C92C37', [0, -0.037, 0], [0, 0.035, 0], 0.224, 0.217, lid);
    for (let j = 0; j < 20; j++) {
      const a = j * Math.PI / 10;
      pot.box('*#EAA261', [Math.cos(a) * 0.22, 0, Math.sin(a) * 0.22], [0.021, 0.056, 0.021], lid);
    }
    const spoon = new THREE.Group();
    jar.add(spoon);
    spoon.position.set(-0.318, 1.788, 0);
    pot.rod('#8D481B', [0, 0, 0], [0, 0.55, 0], 0.021, 0.029, spoon);
    for (let j = -2; j <= 2; j++) {
      const r = 0.114 - j * j * 0.009;
      pot.rod('#C57A36', [0, j * 0.043, 0], [0, j * 0.043 + 0.027, 0], r, r, spoon);
    }
    pot.ball('#F6A121', [0, -0.078, 0], [0.075, 0.057, 0.075], spoon);
    popIn(s, jar, 0, 0.144, s.fit(1.215, 1.04), 'back.out(1.57)');
    s.tl.to(lid.rotation, { z: 3.34, y: 1.146, duration: 0.288, ease: 'power1.inOut' }, 0.101);
    s.tl.to(lid.position, { x: -0.447, y: 0.994, z: -0.111, duration: 0.188, ease: 'power1.out' }, 0.101);
    s.tl.to(lid.position, { x: -0.269, y: 0.05, z: -0.252, duration: 0.256, ease: 'power1.in' }, 0.289);
    s.tl.to(lid.rotation, { x: 0, y: 0, z: Math.PI, duration: 0.086 }, 0.461);
    s.tl.to(spoon.position, { x: 0, y: 0.364, duration: 0.191, ease: 'power2.in' }, 0.108);
    s.tl.to(spoon.position, { x: 0.019, y: 1.102, duration: 0.366, ease: 'sine.inOut' }, 0.354);
    s.tl.to(spoon.rotation, { z: 0.281, y: 2.657, duration: 0.312 }, 0.399);
    s.tl.to(nectar.scale, { y: 0.365, duration: 0.052, repeat: 1, yoyo: true }, 0.254);
    // Honey winds onto the surface before the neck thins and breaks.
    const stream = strand(s, jar, gold, 32);
    stream.mesh.visible = false;
    const flow = { t: 0 };
    const source = new THREE.Vector3();
    s.tl.set(stream.mesh, { visible: true }, 0.421);
    s.tl.to(flow, { t: 1, duration: 0.396, ease: 'none', onUpdate: () => {
      source.set(0, -0.111, 0).applyQuaternion(spoon.quaternion).add(spoon.position);
      const h = Math.max(0.02, source.y - 0.341);
      stream.pts.forEach((v, j) => {
        const u = j / 32, a = u * 29 - 13 * flow.t, r = u ** 4 * 0.071;
        v.set(source.x * (1 - u) + Math.cos(a) * r, 0.341 + h * (1 - u) ** 1.94,
          source.z * (1 - u) + Math.sin(a) * r);
      });
      stream.bend(0.031 - 0.026 * flow.t);
    } }, 0.421);
    s.tl.set(stream.mesh, { visible: false }, 0.819);
    const last = pot.ball('#FFA632', [0.025, 0.934, 0], [0.037, 0.059, 0.035]);
    last.visible = false;
    s.tl.set(last, { visible: true }, 0.811);
    s.tl.to(last.position, { y: 0.334, duration: 0.141, ease: 'power1.in' }, 0.812);
    s.at(0.12, () => {
      glint(s, jarAt.clone().setY(jarAt.y + 0.539), { color: '#FFF0B0', size: 0.3 });
      flakes(s, jarAt.clone().setY(jarAt.y + 0.389), { shape: 'star', color: ['#FF4F9A', '#3FA9F5', '#FFE14A'], count: 10, spread: 0.12, blend: 'add', gravity: 0.6 });
    });
    sfx(s, 0.1, 'mythic_coin', 0.25, 1.4);
    s.drop(jar, 0.966, 0.17);
    // Drago Nova: charge between the fists, then a twin-colour beam skyward
    const fist = s.p(s.fit(1.048, 0.839), 0.206, 0.062);
    const star = miniature(s, fist);
    for (const d of [-1, 1]) {
      const arm = new THREE.Group();
      star.pivot.add(arm);
      const handRig = hand(s, arm, '#F1B191', '#FADECF');
      handRig.root.scale.set(d * 0.754, 0.754, 0.754);
      handRig.root.rotation.set(0.543, -d * 0.814, d * 0.329);
      handRig.pose(0.927, 0.021, 0.946);
      star.rod('#20203A', [0, -0.123, -0.151], [0.074 * d, -0.36, -0.211], 0.082, 0.127, arm);
      star.rod('*#CA9359', [0, -0.132, -0.153], [d * 0.021, -0.193, -0.162], 0.098, 0.106, arm);
      arm.position.set(d * 0.402, -0.574, 0.03);
      s.tl.to(arm.position, { x: d * 0.129, y: -0.166, duration: 0.221, ease: 'power2.inOut' }, 0.203);
      s.tl.to(arm.position, { x: d * 0.202, y: -0.262, duration: 0.092, ease: 'power2.out' }, 0.481);
      s.tl.to(arm.position, { x: d * 0.141, y: -0.207, duration: 0.249, ease: 'sine.inOut' }, 0.573);
      for (let j = 0; j < 5; j++) {
        const a = (2 * j + d * 0.5) * Math.PI / 5;
        const b = a + 4 * Math.PI / 5;
        const spark = new THREE.Group();
        star.pivot.add(spark);
        star.rod(d > 0 ? '+#FF4493' : '+#579EFE', [0.328 * Math.cos(a), 0.328 * Math.sin(a), -0.108],
          [0.328 * Math.cos(b), 0.328 * Math.sin(b), -0.108], 0.007, 0.013, spark);
        s.tl.to(spark.rotation, { z: d * 2.507, duration: 0.341, ease: 'power1.in' }, 0.143);
        s.tl.to(spark.position, { y: 1.575, x: 0.435, z: -0.311, duration: 0.233, ease: 'power2.in' }, 0.48 + 0.011 * j);
      }
    }
    star.show(0.127, 0.801, 0.283);
    const orb = rig(s, fist);
    prop(s, new THREE.SphereGeometry(0.09, 16, 12), glowMat(s, '#FF4F9A', { intensity: 2.8, fresnel: true }).material, undefined, orb);
    prop(s, new THREE.SphereGeometry(0.05, 12, 8), glowMat(s, '#E6F4FF', { intensity: 3 }).material, undefined, orb);
    popIn(s, orb, 0.22, 0.24, 1.4, 'power2.in');
    s.tl.to(orb.rotation, { z: 8, duration: 0.3 }, 0.22);
    s.at(0.22, () => s.fx.light(fist, { color: '#FF4F9A', intensity: 4.93, attack: 0.24, duration: 0.6, distance: 3 }));
    sfx(s, 0.22, 'mythic_charge', 0.3, 1.6);
    s.at(0.48, () => {
      const sky = s.p(1.83, 3.1, -0.6);
      s.fx.beam(fist, sky, { color: '#FF4F9A', width: 0.149, duration: 0.38, intensity: 1.824, attack: 0.03 });
      s.fx.beam(fist, sky, { color: '#3FA9F5', width: 0.064, duration: 0.42, intensity: 2.6, attack: 0.05 });
      s.fx.flash('#FFD0E6', 0.1, 0.21);
      s.fx.shake(0.24);
      s.fx.fov(2.5);
      s.fx.shock(fist, { strength: 0.035, radius: 0.4, duration: 0.4 });
      motes(s, fist, { color: ['#FF4F9A', '#3FA9F5', '#FFFFFF'], count: 30, spread: 0.3, speed: [0.6, 1.6], shape: 'star' });
    });
    sfx(s, 0.48, 'mythic_explosion', 0.4, 1.15);
    s.drop(orb, 0.48, 0.05);
    word(s, 'DRAGO NOVA!', { t: 0.5, w: 1.35, fill: '#FFFFFF', stroke: '#FF4F9A', halo: '#3FA9F5', skew: -0.15, italic: true, hold: 0.42 });
  },

  // Geese Howard — Double Reppuken: two blue wind-blades skate across the stone; a "HA!" ... and far off, a tiny Geese drops from his tower. Again.
  'geese-howard': (s) => {
    const hands = miniature(s, s.p(s.fit(-0.967, -0.812), -0.113, 0.161));
    for (const d of [-1, 1]) {
      const wrist = new THREE.Group();
      hands.pivot.add(wrist);
      const grip = hand(s, wrist, '#CB9B79', '#DFB090');
      grip.root.scale.set(d * 1.116, 1.116, 1.116);
      grip.pose([0.128, 0.086, 0.146, 0.303], 0.048, 0.324);
      hands.rod('#212433', [0, -0.208, -0.018], [-0.093, -0.539, -0.237], 0.116, 0.151, wrist);
      hands.rod('#EFE4D9', [0, -0.181, 0], [-0.017, -0.236, -0.021], 0.104, 0.119, wrist);
      hands.box('*#C1A569', [0.063, -0.209, 0.088], [0.038, 0.042, 0.009], wrist);
      const t = d < 0 ? 0.004 : 0.201;
      wrist.position.set(-0.196, 0.369, d * 0.172);
      wrist.rotation.set(0.266, -0.783, 0.273);
      s.tl.to(wrist.position, { x: 0.516, y: -0.519, z: 0.018 + d * 0.062, duration: 0.135, ease: 'power2.in' }, t);
      s.tl.to(wrist.rotation, { z: -1.628, x: -0.481, duration: 0.135, ease: 'sine.inOut' }, t);
      s.tl.to(wrist.position, { x: 0.752, y: 0.132, z: -0.104, duration: 0.131, ease: 'power2.out' }, t + 0.135);
      s.tl.to(wrist.rotation, { z: -0.761, y: 0.043, duration: 0.13, ease: 'power2.out' }, t + 0.135);
      s.tl.to(wrist.scale, { x: 0.03, y: 0.03, z: 0.03, duration: 0.137 }, t + 0.223);
      let stop: ((fade?: number) => void) | undefined;
      s.at(t + 0.066, () => { stop = s.fx.trail(grip.fingers[0]!.end, { color: '#78ADFD', width: 0.041, length: 10 }); });
      s.at(t + 0.223, () => stop?.(0.121));
    }
    hands.show(0, 0.472, 0.113);
    const waveM = (): THREE.Group => {
      const g = upright(s, floorAt(s, 0.2, 0.35, 0));
      const tex = canvasTex(s, (c, w, h) => {
        const gr = c.createLinearGradient(0, h, 0, 0);
        gr.addColorStop(0, 'rgba(220,235,255,1)');
        gr.addColorStop(0.5, 'rgba(61,111,224,0.8)');
        gr.addColorStop(1, 'rgba(61,111,224,0)');
        c.fillStyle = gr;
        c.beginPath();
        c.moveTo(w * 0.1, h);
        c.quadraticCurveTo(w * 0.1, h * 0.2, w * 0.4, 0);
        c.quadraticCurveTo(w * 0.5, h * 0.4, w * 0.6, h * 0.15);
        c.quadraticCurveTo(w * 0.75, h * 0.5, w * 0.95, h);
        c.closePath();
        c.fill();
      }, 128, 1.6);
      prop(s, new THREE.PlaneGeometry(0.5, 0.8), spriteMat(s, tex, { blend: 'add', color: '#9EC0FF' }), [0, 0.4, 0], g);
      prop(s, new THREE.PlaneGeometry(0.34, 0.55), spriteMat(s, tex, { blend: 'add' }), [0, 0.28, 0.01], g);
      const wake = parts(s, g);
      for (let j = 0; j < 5; j++) {
        const crest = new THREE.Group();
        g.add(crest);
        crest.position.set(-j * 0.062, 0, -j * 0.041);
        wake.cut(j % 2 ? '+#508AE3' : '+#6495FA', [0, 0.364, 0], [[0, 0], [0.227, 0.097], [0.159, 0.312],
          [0.016, 0.716], [0.068, 0.364], [0.005, 0.221], [-0.094, 0.083]], 0.019, crest);
        crest.scale.set(0.803, 1.1 - j * 0.149, 1);
        s.tl.to(crest.rotation, { z: 0.347 + j * 0.088, duration: 0.13, yoyo: true, repeat: 4 }, 0.135);
      }
      return g;
    };
    [0.139, 0.336].forEach((t, i) => {
      const w = waveM();
      const a = floorAt(s, 0.015, 0.35, 0);
      const b = floorAt(s, 2.2, 0.45, 0);
      w.position.copy(a);
      w.visible = false;
      s.at(t, () => {
        w.visible = true;
        sparks(s, a, { color: ['#FFFFFF', '#3D6FE0'], count: 8, dir: s.right, cone: 0.8, speed: [1.5, 3] });
        s.fx.light(a, { color: '#3D6FE0', intensity: 5.29, duration: 0.4, distance: 3 });
      });
      s.tl.to(w.position, { x: b.x, z: b.z, duration: 0.4, ease: 'power1.in' }, t);
      s.tl.fromTo(w.scale, { y: 0.4 }, { y: 1.15, duration: 0.12, ease: 'power2.out', immediateRender: false }, t);
      s.at(t + 0.05, () => streaks(s, a.clone().setY(a.y + 0.1), s.right, { count: 6, spread: [0.1, 0.06, 0.05], color: ['#9EC0FF', '#FFFFFF'] }));
      s.drop(w, t + 0.4, 0.06);
      sfx(s, t, 'card_whoosh', 0.35, 0.8 + i * 0.15);
    });
    word(s, 'REPPUKEN!', { t: 0.02, w: 1.25, fill: '#EDE8DC', stroke: '#1A2A5A', halo: '#3D6FE0', skew: -0.18, italic: true, hold: 0.36 });
    // ...and somewhere in South Town, the long way down
    word(s, 'AAAAH...', { t: 0.52, w: 0.82, at: s.p(s.fit(-1.087, -0.805), 1.178, -0.189), fill: '#EDE8DC', stroke: '#22232B', hold: 0.35 });
  },

  // Terra — Trance: green magicite shards orbit her in pink light; then ULTIMA, called from the battle menu, swells into a green-white sphere.
  'terra-branford': (s) => {
    const x = s.fit(1.047, 0.794);
    const at = s.p(x, 0.081, 0.124);
    const menu = miniature(s, s.p(-x, 0.318, 0.164));
    const entries = ['FIRA', 'CURA', 'ULTIMA'];
    menu.carrier.scale.setScalar(s.fit(1.116, 0.852));
    menu.print((c, w, h) => {
      rpgWindow(c, w, h);
      for (let i = 0; i < entries.length; i++) {
        text(c, entries[i]!, { x: w * 0.309, y: h * (0.251 + 0.249 * i), size: h * 0.165, font: 'mono', fill: i === 2 ? '#FEF5C1' : '#F6F5ED', weight: 700, align: 'left' });
      }
    }, [0, 0, 0], 0.677, 0.58);
    const pointer = hand(s, menu.pivot, '#F7EED1');
    pointer.root.position.set(-0.332, 0.163, 0.079);
    pointer.root.rotation.z = -1.571;
    pointer.root.scale.setScalar(0.437);
    pointer.pose([0, 0.899, 0.915, 0.892], 0.03, 0.939);
    s.tl.to(pointer.root.position, { y: 0.041, duration: 0.036, ease: 'steps(2)' }, 0.081);
    s.tl.to(pointer.root.position, { y: -0.097, duration: 0.036, ease: 'steps(2)' }, 0.155);
    s.tl.to(pointer.root.position, { x: -0.243, duration: 0.041, ease: 'power2.in', repeat: 1, yoyo: true }, 0.192);
    menu.show(0, 0.318, 0.091);
    const pin = miniature(s, s.p(-x, 0.249, 0.049));
    const center = pin.part(new THREE.OctahedronGeometry(0.113), '*#F25290', [0, 0, 0.062]);
    pin.ring('*#D6A95F', [0, 0, 0.023], 0.118, 0.021);
    for (let j = 0; j < 8; j++) {
      const petal = new THREE.Group();
      pin.pivot.add(petal);
      petal.rotation.z = j * Math.PI / 4;
      const leaf = pin.ball(j % 2 ? '#C92A58' : '#F283AE', [0, 0.161, 0], [0.062, 0.107, 0.047], petal);
      leaf.rotation.z = 0.523;
      s.tl.fromTo(petal.rotation, { x: 1.31 }, { x: -0.114, duration: 0.236, ease: 'back.out(1.746)' }, 0.361 + j * 0.021);
      s.tl.to(leaf.position, { y: 0.411, duration: 0.186, ease: 'power2.in' }, 0.728 + j * 0.017);
      s.tl.to(leaf.rotation, { y: 3.353, z: 1.421, duration: 0.237 }, 0.729 + j * 0.013);
    }
    for (const d of [-1, 1]) {
      const ribbon = drape(s.ctx, s.tl, 29, 105, 0.151, 0.962, (c, w, h) => {
        c.fillStyle = d > 0 ? '#C72559' : '#79244F'; c.fillRect(0, 0, w, h);
        c.fillStyle = '#FBD47E';
        for (const k of [0.063, 0.889]) c.fillRect(w * k, 0, 0.052 * w, h);
        for (let j = 0; j < 8; j++) {
          const y = h * (0.054 + 0.125 * j);
          c.beginPath(); c.ellipse(w * 0.509, y, w * 0.123, h * 0.024, j, 0, 2 * Math.PI); c.fill();
        }
      }, 0.649 * d, 0.611);
      ribbon.position.x = d * 0.047;
      pin.pivot.add(ribbon);
      s.tl.to(ribbon.rotation, { z: d * 0.372, x: -0.39, duration: 0.372, ease: 'power1.inOut' }, 0.381);
    }
    pin.show(0.316, 0.857, 0.181);
    s.tl.to(center.rotation, { y: 5.511, duration: 0.476 }, 0.351);
    for (let i = 0; i < 5; i++) {
      const shard = miniature(s, s.center);
      const stone = shard.part(new THREE.OctahedronGeometry(0.089), i % 2 ? '*#4DB996' : '*#3C954E', [0, 0, 0]);
      stone.scale.y = 1.824;
      shard.rod('+#86FD97', [0, 0.163, 0], [0.088, 0, 0], 0.009, 0.004);
      shard.rod('+#5BFFBE', [0.088, 0, 0], [0, -0.163, 0], 0.004, 0.009);
      shard.ring('*#E6C780', [0, 0, 0], 0.093, 0.011).rotation.x = 1.384;
      const time = { t: 0 };
      const path = () => {
        const a = i * 2 * Math.PI / 5 + time.t * 3.581;
        const u = THREE.MathUtils.smoothstep(time.t, 0.532, 1);
        s.p(Math.cos(a) * s.fit(1.077, 0.948), Math.sin(a) * 0.42 - 0.241, Math.sin(a) * 0.711, shard.carrier.position);
        shard.carrier.position.lerp(at, u);
        shard.pivot.rotation.set(0, 2 * a, Math.sin(a + i));
      };
      path();
      const end = 0.368 + i * 0.023;
      shard.show(i * 0.021, end, 0.139);
      s.tl.to(time, { t: 1, duration: end, ease: 'none', onUpdate: path }, 0);
      s.at(end, () => {
        shard.pivot.visible = false;
        glint(s, at, { color: '#A8FFCE', size: 0.216 + 0.031 * i });
      });
    }
    s.at(0.02, () => {
      motes(s, s.center, { color: ['#F27BB5', '#FFD6EA', '#FFFFFF'], count: 26, spread: [0.6, 0.9, 0.2], speed: [0.2, 0.6] });
      s.fx.light(s.p(-0.55, 0.2, -0.5), { color: '#F27BB5', intensity: 7.5, attack: 0.1, duration: 0.7, distance: 4 });
    });
    sfx(s, 0, 'mythic_star', 0.21, 1.4);
    emblem(s, drawUltimaBox, { t: 0.241, w: 0.95, aspect: 0.28, px: 512, at: s.p(0, 1.08, 0.15), blend: 'alpha', pop: 0.1, ease: 'power2.out', hold: 0.6 });
    sfx(s, 0.18, 'ui_select_pick', 0.4, 1);
    const ult = rig(s, at);
    const shell = glowMat(s, '#8CFFC0', { intensity: 1.87, fresnel: true, opacity: 0.83 });
    const core = glowMat(s, '#F0FFF6', { intensity: 2.2, opacity: 0.66 });
    prop(s, new THREE.SphereGeometry(0.5, 28, 20), shell.material, undefined, ult);
    prop(s, new THREE.SphereGeometry(0.25, 20, 14), core.material, undefined, ult);
    popIn(s, ult, 0.46, 0.26, s.fit(0.808, 0.646), 'power2.out');
    const rings = parts(s, ult);
    for (let i = 0; i < 3; i++) {
      const orbit = rings.ring(i === 1 ? '*#B6BC71' : '+#7BC99A', [0, 0, 0], 0.534 + i * 0.041, 0.014);
      orbit.rotation.set(0.23 * i, 1.214, 1.047 * i, 'ZXY');
      s.tl.to(orbit.rotation, { x: i + 2.003, y: 3.116, duration: 0.49 }, 0.463);
    }
    const end = s.p(s.fit(1.54, 0.914), 1.3, -0.9);
    s.tl.to(ult.position, { x: end.x, y: end.y, z: end.z, ease: 'power2.in', duration: 0.32 }, 0.68);
    s.at(0.46, () => {
      s.fx.flash('#E8FFF0', 0.096, 0.22);
      s.fx.shake(0.2);
      s.fx.light(at, { color: '#5DBB63', intensity: 9, duration: 0.47, distance: 5 });
      s.fx.shockwave(at, { color: '#8CFFC0', radius: 1.6, duration: 0.45, facing: 'camera', thickness: 0.04, intensity: 2.4 });
    });
    sfx(s, 0.46, 'mythic_explosion', 0.4, 1.0);
    s.drop(ult, 0.8, 0.2);
  },

  // The Radiance — vast moth wings of light open behind her, orbs of light hang in the air... then her sword rain falls on the stone.
  'the-radiance': (s) => {
    emblem(s, drawMoth, { t: 0, w: 2.8, aspect: 0.75, px: 512, at: s.p(0, 0.54, -0.55), blend: 'add', opacity: 0.372, pop: 0.32, ease: 'power2.out', hold: 0.5, drift: 1.08 });
    s.at(0.02, () => s.fx.light(s.p(0, 0.7, -0.3), { color: '#FFF4D6', intensity: 4.12, attack: 0.15, duration: 0.8, distance: 5 }));
    sfx(s, 0, 'mythic_wings', 0.3, 1.2);
    const crown = miniature(s, s.p(0, 1.243, -0.573));
    const pearl = '#FBEDC9';
    crown.ball(pearl, [0, 0, 0], [0.307, 0.212, 0.148]);
    for (let j = -1; j <= 1; j++)
      crown.rod('*#EFD69B', [j * 0.117, 0.139, -0.038], [j * 0.262, j ? 0.482 : 0.621, -0.045], 0.057, 0.002);
    for (const sign of [-1, 1]) {
      const eye = new THREE.Group();
      eye.position.set(0.103 * sign, 0.012, 0.145);
      eye.rotation.z = sign * 0.15;
      eye.scale.y = 0.042;
      crown.pivot.add(eye);
      crown.ball('#432F2B', [0, 0, 0], [0.067, 0.081, 0.022], eye);
      crown.ball('+#FFBD4C', [0, 0, 0.015], [0.033, 0.057, 0.021], eye);
      s.tl.to(eye.scale, { y: 1, duration: 0.099, ease: 'power2.out' }, 0.189);
      for (let i = 0; i < 6; i++) {
        const joint = new THREE.Group();
        joint.position.set(0.191 * sign, -0.041 - i * 0.022, -i * 0.024);
        crown.pivot.add(joint);
        const len = (1.311 - 0.037 * i) * s.fit(1, 0.893);
        const w = len * sign;
        const arc = i * 0.023 + 0.142;
        crown.cut(i % 2 ? '#AC987F' : '#DDCEB9', [w * 0.5, 0.013 - arc / 2, 0],
          [[0, 0], [w * 0.4, -arc * 0.132], [w * 0.777, -arc * 0.35], [w, 0.032],
            [w * 0.8, -arc * 0.819], [w * 0.61, -arc], [w * 0.33, -arc * 0.88], [0, -0.082]], 0.023, joint);
        crown.rod('*#E4BD73', [0, -0.031, 0.022], [w * 0.817, -arc * 0.51, 0.018], 0.017, 0.002, joint);
        joint.rotation.set(0, sign * 1.344, -sign * 1.04, 'ZXY');
        const open = sign * (0.132 - i * 0.167);
        s.tl.to(joint.rotation, { z: open, y: sign * i * 0.048, duration: 0.249, ease: 'power2.out' }, i * 0.028);
        s.tl.to(joint.rotation, { z: open - sign * 0.196, y: sign * 0.63, duration: 0.131, ease: 'sine.inOut' }, 0.369 + i * 0.024);
        s.tl.to(joint.rotation, { z: open + sign * 0.096, y: -sign * 0.118, duration: 0.271, ease: 'power2.out' }, 0.5 + i * 0.024);
      }
    }
    crown.show(0, 0.86, 0.217);
    s.tl.to(crown.pivot.position, { y: -0.086, duration: 0.16, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.386);
    // Each pearl becomes a nail. The crown and quillons flare on impact.
    for (let i = 0; i < 6; i++) {
      const sign = i % 2 ? 1 : -1;
      const j = i >> 1;
      const x = sign * (s.fit(1.149, 1.063) - j * 0.172);
      const hit = floorAt(s, x, -0.139 + j * 0.421);
      const mint = hit.clone().setY(hit.y + 1.743 - j * 0.269);
      const t = 0.281 + i * 0.06;
      const orb = miniature(s, mint);
      orb.ball('#FFCD69', [0, 0, 0], [0.079, 0.079, 0.079]);
      orb.ring('*#FFDA84', [0, 0, 0], 0.119, 0.016);
      orb.show(0.048 + i * 0.04, t + 0.037, 0.163);
      s.tl.to(orb.pivot.scale, { x: 0.027, z: 0.027, y: 2.26, duration: 0.053 }, t - 0.015);
      const nail = upright(s, mint);
      const blade = parts(s, nail);
      blade.cut('#FFE8AD', [0, -0.069, 0], [[0, -0.446], [0.059, 0.227], [0.12, 0.311], [-0.12, 0.311], [-0.059, 0.227]], 0.033);
      blade.rod('+#FFF0CE', [0, 0.233, 0.021], [0, -0.437, 0.021], 0.019, 0);
      blade.ring('*#FFD771', [0, 0.33, 0], 0.077, 0.017);
      blade.rod('*#D79954', [0, 0.257, 0], [0, 0.493, 0], 0.022);
      popIn(s, nail, t, 0.079, 1, 'power2.out');
      s.tl.to(nail.position, { y: hit.y + 0.438, duration: 0.16, ease: 'power3.in' }, t);
      s.at(t + 0.16, () => {
        sparks(s, hit, { color: ['#FFFFFF', '#F28C28'], count: 8, speed: [1, 2.6] });
        glint(s, hit.clone().setY(hit.y + 0.751), { color: '#FFD68D', size: 0.241, life: 0.111 });
        if (i % 2 === 0) s.fx.shake(0.08);
      });
      s.drop(nail, 0.89 + j * 0.029, 0.172);
    }
    s.at(0.28, () => streaks(s, s.p(0, 1.6, -0.53), [0, -1, 0], { count: 10, spread: [1.2, 0.2, 0.3], color: ['#FFF4D6', '#FFFFFF'] }));
    sfx(s, 0.44, 'clash_hit', 0.3, 1.7);
  },

  // Rayquaza — the green sky-serpent coils up round the slab, yellow rings flashing along its body, and roars into the ozone: DELTA STREAM.
  rayquaza: (s) => {
    const pts: THREE.Vector3[] = [];
    const N = 40;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const a = u * TAU * 1.5 + 0.21;
      const r = s.fit(1.113, 1.021) - u * 0.19;
      // Let the coils pass in front only at the two shoulders of the silhouette.
      const x = Math.cos(a) * r;
      const outside = THREE.MathUtils.smoothstep(Math.abs(x), 0.61, 0.95);
      pts.push(s.p(x, -0.88 + u * 1.76, -0.53 + 0.23 * Math.sin(a) + outside * 0.74));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const dragon = s.fx.add(new THREE.Group());
    const body = strand(s, dragon, solidMat(s, '#1F9A5A', { metal: 0.3, rough: 0.35, emissive: '#0A3A20', emissiveIntensity: 0.6 }), 85);
    const head = new THREE.Group();
    dragon.add(head);
    const m = parts(s, head);
    const green = '#1D8753', dark = '#155A3B', red = '#AF373B';
    m.ball(green, [0, 0.036, -0.02], [0.159, 0.146, 0.214]);
    m.ball(green, [0, 0.028, 0.148], [0.143, 0.087, 0.193]);
    m.ball('#793036', [0, -0.029, 0.179], [0.138, 0.039, 0.162]);
    const jaw = new THREE.Group();
    head.add(jaw);
    jaw.position.set(0, -0.05, 0.011);
    m.ball(green, [0, -0.052, 0.149], [0.119, 0.054, 0.179], jaw);
    m.ball('#F9737C', [0, -0.021, 0.138], [0.104, 0.042, 0.172], jaw);
    for (const sd of [-1, 1]) {
      for (let j = 0; j < 3; j++) {
        const d = 0.138 + j * 0.064;
        m.rod('#FFF9E6', [sd * 0.102, -0.031, d], [sd * 0.098, -0.082 - j * 0.013, d], 0.021, 0.001);
        m.rod('#FFF9E6', [sd * 0.09, -0.025, d + 0.021], [sd * 0.088, 0.011, d + 0.006], 0.018, 0, jaw);
      }
      m.ball(dark, [sd * 0.062, 0.074, 0.279], [0.019, 0.012, 0.03]);
      m.ball('#331D1E', [sd * 0.132, 0.083, 0.087], [0.037, 0.054, 0.083]).rotation.x = 0.477;
      m.ball('+#FAD146', [sd * 0.151, 0.086, 0.095], [0.02, 0.029, 0.051]);
      m.ball('#261E30', [sd * 0.168, 0.082, 0.115], [0.011, 0.022, 0.008]);
      m.rod(green, [sd * 0.096, 0.118, 0.154], [sd * 0.259, 0.319, -0.449], 0.072, 0);
      m.rod(green, [sd * 0.117, -0.045, 0.039], [sd * 0.331, -0.156, -0.276], 0.065, 0.002);
      m.rod('#F3C833', [sd * 0.142, -0.058, 0.046], [sd * 0.286, -0.132, -0.186], 0.017, 0.004);
      m.rod('#F2CC4B', [sd * 0.116, 0.132, 0.14], [sd * 0.167, 0.193, -0.014], 0.011);
      const arm = new THREE.Group();
      arm.position.set(sd * 0.081, -0.061, -0.209);
      head.add(arm);
      m.rod(green, [0, 0, 0], [sd * 0.167, -0.164, 0], 0.064, 0.054, arm);
      m.rod(green, [sd * 0.167, -0.164, 0], [sd * 0.228, -0.094, 0.142], 0.055, 0.071, arm);
      m.ball(green, [sd * 0.228, -0.094, 0.142], [0.079, 0.061, 0.071], arm);
      for (let j = -1; j < 2; j++) m.rod('#FFF5D4', [sd * 0.234 + j * 0.051, -0.083, 0.167],
        [sd * 0.254 + j * 0.074, -0.036, 0.261 - 0.022 * j * j], 0.027, 0.002, arm);
      arm.rotation.x = -1.237;
      s.tl.to(arm.rotation, { x: 0.316, z: 0.104 * sd, duration: 0.219, ease: 'back.out(1.71)' }, 0.326);
      s.tl.to(arm.rotation, { x: 0.661, z: -0.217 * sd, duration: 0.229, ease: 'sine.inOut' }, 0.603);
    }
    s.tl.to(jaw.rotation, { x: 0.993, duration: 0.146, ease: 'power2.out' }, 0.367);
    s.tl.to(jaw.rotation, { x: 0.146, duration: 0.168, ease: 'back.out(1.5)' }, 0.653);
    // Marks and fins ride on the passing body, with the head leading.
    const bands = Array.from({ length: 11 }, (_, i) => {
      const joint = new THREE.Group();
      dragon.add(joint);
      const r = 0.098 - i * 0.0013;
      m.ball(green, [0, 0, 0], [r, r, 0.129], joint);
      m.ring('#F8C839', [0, 0, -0.025], r, 0.012, joint);
      m.ring(dark, [0, 0, 0.031], r, 0.008, joint);
      if (i % 2 === 0) for (const d of [-1, 1]) {
        m.rod(green, [d * 0.062, 0, 0.048], [d * 0.212, 0, -0.174], 0.048, 0.004, joint);
        m.rod(red, [d * 0.086, 0, 0.072], [d * 0.213, 0, -0.174], 0.032, 0.005, joint);
      }
      return joint;
    });
    const tail = new THREE.Group();
    dragon.add(tail);
    m.rod(green, [0, 0, 0], [0, 0, -0.412], 0.077, 0, tail);
    for (const d of [-1, 1]) m.rod(red, [0, 0, -0.142], [d * 0.153, 0, -0.401], 0.045, 0.004, tail);
    const st = { u: 0.004, breath: 0 };
    const vec = new THREE.Vector3();
    const aim = new THREE.Vector3();
    const front = new THREE.Vector3();
    const temp = new THREE.Vector3();
    const slide = (t: number, out: THREE.Vector3) => {
      // Arc-length lookup is undefined even one ULP beyond the last point.
      curve.getPointAt(THREE.MathUtils.clamp(t, 0, 1), out);
      out.addScaledVector(s.up, 0.047 * Math.sin(st.breath * 10 + t * 11))
        .addScaledVector(s.right, -0.049 * Math.cos(st.breath * 8 + t * 16));
    };
    const align = (node: THREE.Group, u: number) => {
      slide(u, node.position);
      curve.getTangentAt(u, vec);
      aim.copy(node.position).add(vec);
      if (node === head) {
        front.copy(node.position).addScaledVector(s.right, 0.99).addScaledVector(s.up, -0.311).addScaledVector(s.toCam, 0.682);
        aim.lerp(front, THREE.MathUtils.smoothstep(u, 0.882, 0.997));
      }
      node.lookAt(aim);
    };
    const update = () => {
      const back = Math.max(0, st.u - 0.796 + 0.042 * st.breath);
      align(head, st.u);
      align(tail, back);
      tail.scale.setScalar(THREE.MathUtils.smoothstep(st.u, 0.05, 0.21));
      for (let i = 0; i < body.pts.length; i++) {
        const u = THREE.MathUtils.lerp(back, st.u, i / (body.pts.length - 1));
        slide(u, temp);
        body.pts[i]!.copy(temp);
      }
      body.bend(0.078);
      bands.forEach((joint, i) => {
        const u = st.u - (i + 1) * 0.065;
        joint.visible = u > back;
        if (joint.visible) {
          align(joint, u);
          joint.rotation.z += Math.sin(i * 0.79 + st.breath * 6) * 0.689;
        }
      });
    };
    update();
    popIn(s, head, 0, 0.127, s.fit(1.273, 1.12));
    s.tl.to(st, { u: 1, duration: 0.518, ease: 'power1.out' }, 0);
    s.tl.to(st, { breath: 1, duration: 1.012, ease: 'none', onUpdate: update }, 0);
    s.at(0, () => streaks(s, s.p(0, 0, 0), [0, 1, 0], { count: 16, spread: [1, 0.8, 0.4], color: ['#BFF5D6', '#FFFFFF'], speed: [4, 8] }));
    sfx(s, 0, 'card_whoosh', 0.4, 0.6);
    s.at(0.5, () => {
      s.fx.shockwave(head.position.clone(), { color: '#BFF5D6', radius: 1.4, duration: 0.45, facing: 'camera', thickness: 0.05, intensity: 2 });
      s.fx.shake(0.2);
      s.fx.light(head.position.clone(), { color: '#F5C518', intensity: 8.5, duration: 0.46, distance: 4 });
      burst(s, { count: 30, at: s.p(0, 0.2, 0), ring: { radius: [0.9, 1.1], axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.2, speed: [1.5, 3], swirl: [2, 3] }, life: [0.4, 0.7], size: [0.015, 0.03], color: ['#BFF5D6', '#FFFFFF'], shape: 'spark', stretch: 0.05, intensity: [1.6, 2.4] });
    });
    sfx(s, 0.5, 'mythic_rumble', 0.35, 1.5);
    s.drop(dragon, 0.884, 0.174);
    word(s, 'DELTA STREAM', { t: 0.52, w: 1.3, where: 'below', fill: '#F5C518', stroke: '#0A3A20', halo: '#1F9A5A', hold: 0.4 });
  },

  // M. Bison — the Shadaloo skull flares in Psycho Power; then the Psycho Crusher: a spinning drill of purple fire rips across the frame. "YES! YES!"
  'm-bison': (s) => {
    emblem(s, drawShadaloo, { t: 0, w: 1.3, at: s.p(0, 1.2, -0.3), blend: 'add', pop: 0.2, ease: 'back.out(1.8)', hold: 0.5, color: '#E0B0FF' });
    s.at(0.02, () => s.fx.light(s.p(0, 0.7, -0.2), { color: '#8E24AA', intensity: 9, attack: 0.1, duration: 0.7, distance: 4 }));
    sfx(s, 0, 'vfx_shadow', 0.3, 1.1);
    const x = s.fit(0.984, 0.845);
    const from = s.p(-x * 0.899, -0.255, 0.114);
    const to = s.p(x, 0.488, 0.079);
    const drill = rig(s, from);
    const spin = s.fx.add(new THREE.Group(), drill);
    const m = parts(s, spin);
    const left = hand(s, spin, '#D88D6A');
    const right = hand(s, spin, '#C26950');
    // Wind up with folded arms, then lead the Psycho Crusher with
    // both fists. The two flame helices remain anchored at the cuffs.
    for (const sign of [-1, 1]) {
      const arm = sign < 0 ? left : right;
      arm.root.scale.set(sign * 0.985, 0.968, 0.99);
      arm.root.rotation.set(0, 0, sign * 1.53, 'ZXY');
      arm.root.position.set(-0.175, 0.236 * sign, 0.158 * sign);
      arm.pose(0.387, 0.098, 0.69);
      m.rod('#AD1B30', [0, -0.488, 0], [0, -0.199, 0], 0.157, 0.127, arm.root);
      m.rod('*#7F8190', [0, -0.464, 0], [0, -0.169, 0], 0.177, 0.13, arm.root);
      m.rod('*#D6C4A2', [0, -0.207, 0], [0, -0.141, 0], 0.146, 0.151, arm.root);
      m.rod('#B40E27', [0, -0.727, 0], [0, -0.461, 0], 0.204, 0.161, arm.root);
      for (let j = 0; j < 3; j++) m.ring('*#4B4F63', [0, -0.271 - 0.051 * j, 0], 0.151 + 0.007 * j, 0.009, arm.root).rotation.x = 1.57;
      const fist = { n: 0.387 };
      s.tl.to(fist, { n: 0.993, duration: 0.149, onUpdate: () => arm.pose(fist.n, 0.042, 0.973) }, 0.071);
      s.tl.to(arm.root.rotation, { z: -Math.PI / 2, y: (sign > 0 ? Math.PI : 0), duration: 0.201, ease: 'power2.inOut' }, 0.083);
      s.tl.to(arm.root.position, { x: 0.219, y: 0.152 * sign, z: 0.065 * sign, duration: 0.202, ease: 'power2.inOut' }, 0.083);
      const points = Array.from({ length: 42 }, (_, i) => {
        const u = i / 41, theta = u * 7.61;
        return new THREE.Vector3(0.386 - u * 1.224, sign * (0.201 + u * 0.173) * Math.sin(theta), sign * (0.193 + u * 0.181) * Math.cos(theta));
      });
      const helix = m.part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 42, 0.022, 6), sign > 0 ? '+#D258F6' : '+#7C40F4', [0, 0, 0]);
      popIn(s, helix, 0.168, 0.132);
    }
    const calm = s.ctx.sm.rig.calm;
    popIn(s, spin, 0.032, 0.167, s.fit(1.066, 0.866));
    s.tl.to(spin.rotation, { z: 0.427, x: calm ? 0.394 : Math.PI * 4, duration: 0.403, ease: 'power1.inOut' }, 0.22);
    const energy = m.ball('+#C969F7', [0.329, 0, 0], [0.136, 0.138, 0.136]);
    const d = { u: 0 };
    s.tl.to(d, { u: 1, duration: 0.362, ease: 'power1.inOut', onUpdate: () => {
      const chord = Math.sin(d.u * Math.PI);
      drill.position.lerpVectors(from, to, d.u).addScaledVector(s.toCam, -1.161 * chord);
      energy.scale.setScalar(0.079 + 0.157 * chord);
    } }, 0.232);
    let stop: ((fade?: number) => void) | undefined;
    s.at(0.204, () => { stop = s.fx.trail(energy, { color: '#A328FD', width: 0.138, length: 16, intensity: 1.387 }); });
    s.at(0.605, () => stop?.(0.155));
    for (let i = 0; i < 7; i++) s.at(0.243 + 0.055 * i, () => {
      const p = energy.getWorldPosition(new THREE.Vector3());
      embers(s, p, { color: ['#B040FF', '#E0B0FF', '#FFFFFF'], count: 8, spread: 0.113, rise: [0.3, 1.2] });
      if (i === 6) {
        s.fx.shake(0.18);
        s.fx.shockwave(p, { color: '#E4A1FF', radius: 0.859, duration: 0.326, facing: 'camera', thickness: 0.078, intensity: 1.457 });
        s.fx.light(p, { color: '#B040FF', intensity: 7.9, duration: 0.317, distance: 4 });
      }
    });
    s.tl.to(spin.rotation, { x: (calm ? 0 : Math.PI * 4) + 0.348, z: -0.191, duration: 0.191, ease: 'sine.inOut' }, 0.639);
    s.tl.to(drill.position, { y: to.y - 0.351, duration: 0.217, ease: 'power2.in' }, 0.664);
    sfx(s, 0.24, 'vfx_flame', 0.35, 0.8);
    s.drop(drill, 0.819, 0.194);
    word(s, 'YES! YES!', { t: 0.5, w: 1.2, where: 'below', fill: '#FFFFFF', stroke: '#C62828', halo: '#8E24AA', skew: -0.15, hold: 0.42 });
  },

  // Zelda — the three golden triangles fly together into the Triforce, Wisdom blazing brightest; then she looses a Light Arrow.
  'principessa-zelda': (s) => {
    const gold = solidMat(s, '#E6C34A', { metal: 0.95, rough: 0.18, emissive: '#7A5A10', emissiveIntensity: 0.9 });
    const triG = shapeGeo([[0, 0.17], [0.196, -0.17], [-0.196, -0.17]], 0.03, 0.006);
    const apex = s.p(0, 1.18, -0.096);
    const tri = rig(s, apex);
    const homes: [number, number][] = [[0, 0.17], [-0.2, -0.17], [0.2, -0.17]];
    const starts: [number, number][] = [[0, 1.2], [-1.4, -0.5], [1.4, -0.5]];
    homes.forEach(([hx, hy], i) => {
      const m = prop(s, triG, gold, undefined, tri);
      const [sx, sy] = starts[i]!;
      s.tl.fromTo(m.position, { x: sx, y: sy, z: 0 }, { x: hx, y: hy, z: 0, duration: 0.3, ease: 'power3.out', immediateRender: true }, 0.02 + i * 0.04);
      s.tl.fromTo(m.rotation, { y: s.ctx.sm.rig.calm ? 0.518 : TAU }, { y: 0, duration: 0.3, ease: 'power3.out', immediateRender: true }, 0.02 + i * 0.04);
    });
    tri.scale.setScalar(0.9);
    s.at(0.38, () => {
      glint(s, apex, { color: '#FFF4C0', size: 0.6 });
      s.fx.light(apex, { color: '#E6C34A', intensity: 3.141, duration: 0.35, distance: 4 });
      // Wisdom: the lower-right piece
      s.fx.light(apex.clone().addScaledVector(s.right, 0.18).addScaledVector(s.up, -0.15).addScaledVector(s.toCam, 0.2), { color: '#9EC0FF', intensity: 2.854, duration: 0.301, distance: 1.5 });
      motes(s, apex, { color: ['#FFF4C0', '#E6C34A'], count: 18, spread: 0.3, speed: [0.2, 0.6] });
    });
    s.tl.to(gold, { emissiveIntensity: 2.4, duration: 0.1, yoyo: true, repeat: 1 }, 0.38);
    sfx(s, 0.38, 'rarity_epic', 0.3, 1.2);
    s.drop(tri, 0.95, 0.2);
    // The light of Wisdom enters the arrow at full draw. The nock
    // remains on the string through the first instant of the release.
    const bow = miniature(s, s.p(s.fit(-0.875, -0.812), -0.177, 0.086));
    const grip = '*#CB8736', gilt = '*#FFD76A';
    bow.rod(grip, [0, -0.166, 0], [0, 0.166, 0], 0.041);
    for (let j = 0; j < 5; j++) bow.ring('#274B86', [0, j * 0.05 - 0.099, 0], 0.042, 0.014).rotation.x = 1.364;
    bow.pivot.rotation.set(0, -0.542, 0.814);
    s.tl.to(bow.pivot.rotation, { z: -0.183, y: 0, duration: 0.272, ease: 'power2.out' }, 0.156);
    bow.show(0.137, 0.833, 0.181);
    bow.carrier.scale.setScalar(s.fit(1.02, 0.893));
    const light = glowMat(s, '#FFE491', { intensity: 1.526 }).material;
    const wood = solidMat(s, '#C79436', { metal: 0.612, emissive: '#F6BD38', emissiveIntensity: 0.338 });
    const half = [-1, 1].map(sign => {
      const curve = strand(s, bow.pivot, wood, 26);
      const braid = strand(s, bow.pivot, light, 26);
      const string = strand(s, bow.pivot, light, 1);
      const tip = new THREE.Group();
      bow.pivot.add(tip);
      bow.rod(gilt, [0, 0, 0], [-0.059, sign * 0.101, 0], 0.039, 0.002, tip);
      bow.ball('#255AAE', [0, 0, 0], [0.048, 0.049, 0.049], tip);
      for (let j = 0; j < 3; j++) bow.rod(gilt, [0, sign * (0.117 + 0.077 * j), 0],
        [-0.199 + 0.047 * j, sign * (0.257 + j * 0.113), 0], 0.036, 0.002);
      return { sign, curve, braid, string, tip };
    });
    const arrow = new THREE.Group();
    bow.pivot.add(arrow);
    bow.rod('+#F9E67E', [0, 0, 0], [0.761, 0, 0], 0.014, 0.009, arrow);
    bow.cut('#F8EAA0', [0.789, 0, 0], [[0.123, 0], [-0.122, -0.082], [-0.066, 0], [-0.122, 0.082]], 0.029, arrow);
    const gem = bow.part(new THREE.OctahedronGeometry(0.05), '#78B9EB', [0.743, 0, 0.021], arrow);
    for (const sign of [-1, 1]) for (let j = 0; j < 3; j++) {
      const x = 0.05 + j * 0.064;
      bow.ball('#F6F1DA', [x, sign * 0.029, 0], [0.06, 0.017, 0.011], arrow).rotation.z = -sign * 0.536;
    }
    const draw = { u: 0, linked: true };
    const pull = () => {
      const nock = -0.149 - 0.388 * draw.u;
      if (draw.linked) arrow.position.set(nock, 0, 0.069);
      for (const { sign, curve, braid, string, tip } of half) {
        for (let i = 0; i <= 26; i++) {
          const u = i / 26;
          const x = 0.103 * Math.sin(2 * Math.PI * u) - (0.149 + 0.137 * draw.u) * u ** 1.93;
          const point = curve.pts[i]!.set(x, sign * (0.096 + (0.616 - 0.077 * draw.u) * u), 0);
          braid.pts[i]!.copy(point).z += 0.027;
        }
        tip.position.copy(curve.pts[26]!);
        string.pts[0]!.copy(tip.position);
        string.pts[1]!.set(nock, 0, 0.069);
        curve.bend(0.031);
        braid.bend(0.009);
        string.bend(0.007);
      }
    };
    pull();
    s.tl.to(draw, { u: 1, duration: 0.231, ease: 'sine.inOut', onUpdate: pull }, 0.201);
    const lightSeed = miniature(s, apex);
    lightSeed.ball('+#78D3FF', [0, 0, 0], [0.052, 0.052, 0.052]);
    lightSeed.show(0.38, 0.509, 0.037);
    const flight = { u: 0 };
    const source = new THREE.Vector3(), target = new THREE.Vector3();
    s.tl.to(flight, { u: 1, duration: 0.114, ease: 'power1.in', onUpdate: () => {
      tri.localToWorld(source.set(0.2, -0.17, 0));
      gem.getWorldPosition(target);
      lightSeed.carrier.position.lerpVectors(source, target, flight.u).addScaledVector(s.right, -0.413 * Math.sin(flight.u * Math.PI));
    } }, 0.389);
    s.tl.to(draw, { u: 0, duration: 0.042, ease: 'power2.in', onUpdate: pull }, 0.5);
    s.tl.to(draw, { u: -0.138, duration: 0.031, repeat: 1, yoyo: true, onUpdate: pull }, 0.542);
    let release: ((fade?: number) => void) | undefined;
    s.at(0.542, () => {
      draw.linked = false;
      bow.carrier.attach(arrow);
      const point = gem.getWorldPosition(new THREE.Vector3());
      glint(s, point, { color: '#FEFEB2', size: 0.337, life: 0.133 });
      sparks(s, point, { color: ['#FFFFFF', '#E6C34A'], count: 14, dir: s.right, cone: 0.8, speed: [2, 4] });
      release = s.fx.trail(gem, { color: '#FFE89A', width: 0.047, length: 12, intensity: 1.53 });
    });
    s.tl.to(arrow.position, { x: 3.599, y: -0.67, z: -0.143, duration: 0.243, ease: 'none' }, 0.542);
    s.tl.to(bow.pivot.rotation, { z: -0.056, duration: 0.226, ease: 'sine.inOut' }, 0.567);
    s.at(0.785, () => { release?.(0.128); arrow.visible = false; });
    sfx(s, 0.537, 'mythic_laser', 0.22, 1.7);
  },

  // Sinestro — his yellow ring flares on his fist and fear takes shape: a crown of yellow construct spikes bursts round the slab under the Sinestro Corps sigil.
  sinestro: (s) => {
    const x = s.fit(1.026, 0.941);
    const m = miniature(s, s.p(x, -0.037, 0.192));
    const arm = hand(s, m.pivot, '#B03B74', '#CF538F');
    arm.root.scale.setScalar(1.608);
    arm.root.rotation.set(0.567, 2.674, -0.374, 'ZXY');
    m.rod('#1E1C24', [0, -0.452, 0], [0, -0.118, 0], 0.17, 0.107, arm.root);
    m.rod('*#F0B526', [0, -0.383, 0], [0, -0.191, 0], 0.158, 0.135, arm.root);
    for (let j = 0; j < 3; j++) m.ring('#3A2334', [0, -0.336 + j * 0.038, 0], 0.156 - j * 0.009, 0.009, arm.root).rotation.x = 1.57;
    const ring = arm.fingers[1]!.base;
    m.ring('*#F7C122', [0, 0.059, 0], 0.05, 0.017, ring).rotation.x = 1.57;
    m.rod('*#FFD856', [0, 0.059, -0.029], [0, 0.059, -0.087], 0.054, 0.076, ring);
    const light = m.ball('#272025', [0, 0.059, -0.087], [0.061, 0.062, 0.009], ring);
    m.print(drawSinestro, [0, 0.059, -0.103], 0.116, 0.116, ring).rotation.y = Math.PI;
    m.show(0, 0.919, 0.136);
    const grip = { n: 0 };
    s.tl.to(grip, { n: 0.924, duration: 0.164, ease: 'power1.in', onUpdate: () => arm.pose(grip.n, 0.116 * (1 - grip.n), grip.n) }, 0.017);
    s.tl.to(arm.root.rotation, { x: 1.184, y: 3.014, z: 0.132, duration: 0.157, ease: 'power2.out' }, 0.082);
    s.tl.to(arm.root.rotation, { x: 0.887, y: 2.64, z: 0.479, duration: 0.233, ease: 'sine.inOut' }, 0.593);
    const p = new THREE.Vector3();
    s.at(0.19, () => {
      light.getWorldPosition(p);
      glint(s, p, { color: '#FFF07A', size: 0.378 });
      s.fx.light(p, { color: '#F5C400', intensity: 3.74, duration: 0.289, distance: 3 });
    });
    sfx(s, 0.107, 'synergy_link', 0.3, 0.8);
    // The projected pincers echo the lantern's jaws. Their individual
    // serrations grow from the outer spine in order before the snap.
    const prism = miniature(s, s.p(-x, -0.026, -0.075));
    prism.ball('*#B08414', [0, -0.517, 0], [0.241, 0.227, 0.165]);
    prism.ring('*#EEAB14', [0, -0.519, 0.143], 0.144, 0.023);
    prism.ball('+#FFCA19', [0, -0.519, 0.152], [0.086, 0.11, 0.063]);
    const energy = s.fx.add(new THREE.Group());
    const ray = strand(s, energy, glowMat(s, '#FFCD2E', { intensity: 2.18 }).material, 19);
    const apex = prism.ball('#FFF5B2', [0, -0.513, 0.195], [0.042, 0.066, 0.064]);
    prism.show(0.237, 0.839, 0.174);
    const q = { t: 0 };
    energy.visible = false;
    s.at(0.192, () => { energy.visible = true; });
    const target = new THREE.Vector3();
    s.tl.to(q, { t: 1, duration: 0.569, ease: 'none', onUpdate: () => {
      light.getWorldPosition(p);
      apex.getWorldPosition(target);
      for (let j = 0; j < ray.pts.length; j++) {
        const u = j / 19 * Math.min(q.t * 6.476, 1);
        ray.pts[j]!.lerpVectors(p, target, u).addScaledVector(s.toCam, -1.279 * Math.sin(Math.PI * u))
          .addScaledVector(s.up, (0.201 + 0.107 * Math.sin(q.t * 12)) * Math.sin(u * TAU));
      }
      ray.bend(0.021 * Math.min(1, (1 - q.t) * 9.5) + 0.002);
    } }, 0.192);
    s.drop(energy, 0.748, 0.059);
    for (const sign of [-1, 1]) {
      const pin = new THREE.Group();
      pin.position.set(sign * 0.135, -0.445, 0);
      prism.pivot.add(pin);
      prism.cut('*#DEA823', [sign * 0.113, 0.512, 0], [[0, 0], [sign * 0.187, 0.218], [sign * 0.246, 0.59],
        [sign * 0.218, 0.901], [-sign * 0.113, 1.024], [sign * 0.115, 0.819], [sign * 0.122, 0.355], [-sign * 0.074, 0.162]], 0.077, pin);
      prism.rod('+#FFCA28', [sign * 0.208, 0.848, 0.049], [-sign * 0.127, 1.027, 0.024], 0.047, 0, pin);
      for (let j = 0; j < 6; j++) {
        const y = j * 0.092 + 0.314;
        const tooth = prism.rod('+#FFCC1D', [sign * 0.177, y, 0], [-sign * (0.069 + 0.039 * (j % 2)), y - 0.109, 0], 0.039, 0, pin);
        popIn(s, tooth, 0.302 + 0.027 * j, 0.094);
      }
      pin.rotation.z = sign * 0.078;
      s.tl.to(pin.rotation, { z: -sign * s.fit(0.27, 0.151), duration: 0.246, ease: 'power2.out' }, 0.259);
      s.tl.to(pin.rotation, { z: sign * 0.084, duration: 0.078, ease: 'power2.in' }, 0.504);
      s.tl.to(pin.rotation, { z: -sign * 0.096, duration: 0.174, ease: 'sine.inOut' }, 0.621);
    }
    s.at(0.582, () => sparks(s, s.p(-x, 0.574, 0.012), { dir: s.up, speed: [1, 3], count: 15, color: '#FFDC27' }));
    // the construct: spikes erupt from the stone round the slab
    const spikeM = glowMat(s, '#F5C400', { intensity: 1.37, fresnel: true });
    const crown = s.fx.add(new THREE.Group());
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1)) * Math.PI;
      const base = floorAt(s, Math.cos(a) * 0.913, Math.sin(a) * 0.623 - 0.522, 0);
      const h = 0.433 + (i % 2) * 0.347 + Math.abs(Math.cos(a)) * 0.282;
      const sp = prop(s, new THREE.ConeGeometry(0.07, h, 5), spikeM.material, base.clone().setY(base.y + h / 2), crown);
      sp.rotation.z = Math.cos(a) * -0.25;
      const t = 0.22 + Math.abs(i - (n - 1) / 2) * 0.025;
      sp.scale.set(1, 0.001, 1);
      s.tl.to(sp.scale, { y: 1, duration: 0.1, ease: 'back.out(3)' }, t);
    }
    s.at(0.22, () => {
      s.fx.shake(0.18);
      s.fx.shock(s.disc, { strength: 0.03, radius: 0.4, duration: 0.4 });
      s.fx.light(s.p(0, -0.59, -0.46), { color: '#F5C400', intensity: 8.9, duration: 0.6, distance: 4 });
    });
    sfx(s, 0.22, 'clash_crack', 0.35, 0.9);
    s.drop(crown, 0.82, 0.2);
    emblem(s, drawSinestro, { t: 0.3, w: 1.15, at: s.p(0, 1.123, -0.5), blend: 'add', pop: 0.16, ease: 'back.out(2)', hold: 0.45, color: '#FFE14A' });
    word(s, 'PAURA.', { t: 0.36, w: 0.95, where: 'below', fill: '#FFE14A', stroke: '#4A0A2A', halo: '#8E2457', hold: 0.4 });
  },

  // General Zod — the House of Zod crest burns behind him, his eyes ignite and heat vision scores the stone: "INGINOCCHIATI DAVANTI A ZOD!"
  'generale-zod': (s) => {
    emblem(s, drawZod, { t: 0, w: 1.064, at: s.p(0, 1.079, -0.5), blend: 'alpha', pop: 0.22, ease: 'back.out(1.6)', hold: 0.55 });
    sfx(s, 0, 'mythic_charge', 0.21, 0.8);
    // Both eyes follow the actual printed face. Two continuous rays, even at
    // high refresh rates. The stone chips are timed independently of the sweep.
    const eg = s.fx.add(new THREE.Group());
    const eyeM = glowMat(s, '#FF2612', { intensity: 2.5 });
    const heatM = glowMat(s, '#FF1504', { intensity: 1.47, opacity: 0.32 });
    const coreM = glowMat(s, '#FF6152', { intensity: 2.6 });
    const eyes = [-0.119, 0.067].map(x => {
      const eye = prop(s, new THREE.SphereGeometry(0.018, 12, 8), eyeM.material, undefined, eg);
      popIn(s, eye, 0.16, 0.1);
      const beam = s.fx.add(new THREE.Group(), eg);
      prop(s, new THREE.CylinderGeometry(0.007, 0.011, 1, 7), coreM.material, undefined, beam);
      prop(s, new THREE.CylinderGeometry(0.019, 0.033, 1, 7), heatM.material, undefined, beam);
      beam.visible = false;
      return { x, eye, beam };
    });
    const left = floorAt(s, -0.95, 0.71, 0.01);
    const right = floorAt(s, 0.98, 0.62, 0.01);
    const up = new THREE.Vector3(0, 1, 0);
    const dir = new THREE.Vector3();
    // The broken faces of the prison stand on either side of the
    // corridor. When the sweep reaches one, its upper panels shear off.
    for (const sign of [-1, 1]) {
      const px = sign * s.fit(1.026, 0.944);
      const tower = miniature(s, floorAt(s, px, 0.592, 0.035));
      tower.carrier.rotation.set(0, Math.atan2(s.toCam.x, s.toCam.z), 0);
      tower.carrier.scale.setScalar(s.fit(1, 0.857));
      const root = tower.pivot;
      const frame = new THREE.Group();
      root.add(frame);
      frame.position.y = 0.127;
      tower.box('*#667683', [0, 0.048, 0], [0.399, 0.109, 0.279]);
      tower.box('#2C3236', [0, 0.102, 0], [0.355, 0.05, 0.233]);
      const scar = tower.box('+#EC5229', [0, 0.126, 0], [0.351, 0.017, 0.217]);
      scar.visible = false;
      tower.box('*#405461', [0, 0.586, 0], [0.312, 1.175, 0.173], frame);
      for (const d of [-1, 1]) {
        tower.rod('*#93A8B1', [d * 0.156, 0, 0.088], [d * 0.156, 1.198, 0.088], 0.019, 0.014, frame);
        tower.rod('*#93A8B1', [d * 0.156, 1.178, 0.088], [0, 1.47, 0], 0.019, 0.007, frame);
        tower.rod('*#333947', [d * 0.113, 1.081, 0], [0, 1.461, 0], 0.103, 0, frame);
      }
      tower.print(drawZod, [0, 0.94, 0.093], 0.312, 0.312, frame);
      for (let j = 0; j < 5; j++) {
        const y = 0.119 + j * 0.132;
        tower.rod('*#95A3AB', [0, y - 0.051, 0.096], [0.081, y, 0.096], 0.011, 0.011, frame);
        tower.rod('*#95A3AB', [0, y - 0.051, 0.096], [-0.081, y, 0.096], 0.011, 0.011, frame);
        const point = tower.part(new THREE.OctahedronGeometry(0.028), '+#F33730', [0, y + 0.033, 0.097], frame);
        point.scale.y = 1.38;
      }
      const t = sign < 0 ? 0.299 : 0.61;
      frame.rotation.y = -sign * 1.571;
      s.tl.to(frame.rotation, { y: -sign * 0.149, duration: 0.209, ease: 'power3.out' }, sign < 0 ? 0 : 0.051);
      tower.show(sign < 0 ? 0 : 0.063, sign < 0 ? 0.761 : 0.953, 0.178);
      s.at(t, () => {
        scar.visible = true;
        const cut = scar.getWorldPosition(new THREE.Vector3());
        sparks(s, cut, { color: ['#FF5629', '#D6EBF3'], count: 16, speed: [1.01, 3.13] });
        glint(s, cut, { color: '#FB5931', size: 0.481, life: 0.177 });
      });
      s.tl.to(frame.position, { x: 0.153 * sign, y: 0.081, duration: 0.203, ease: 'power1.inOut' }, t);
      s.tl.to(frame.rotation, { x: -1.549, z: -sign * 0.713, y: sign * 0.83, duration: 0.353, ease: 'power3.in' }, t + 0.023);
      s.tl.to(frame.scale, { x: 0.031, y: 0.128, z: 0.032, duration: 0.169, ease: 'power2.in' }, t + 0.239);
    }
    const slag = miniature(s, left);
    slag.carrier.quaternion.setFromUnitVectors(up, dir.subVectors(right, left).normalize());
    const length = right.distanceTo(left);
    const seam = slag.rod('+#FE3810', [0, 0, 0], [0, length, 0], 0.013);
    seam.position.y = 0;
    seam.scale.y = 0.001;
    s.tl.to(seam.scale, { y: 1, duration: 0.31, ease: 'sine.inOut' }, 0.3);
    s.tl.to(seam.position, { y: length * 0.5, duration: 0.31, ease: 'sine.inOut' }, 0.3);
    s.drop(slag.carrier, 0.803);
    const sweep = { u: 0, power: 0 };
    const sync = () => {
      for (const { x, eye, beam } of eyes) {
        s.onSlab(x, 0.185, 0.079, eye.position);
        beam.visible = sweep.power > 0;
        if (!beam.visible) continue;
        dir.copy(left).lerp(right, sweep.u);
        dir.y += 0.149 * Math.abs(2 * sweep.u - 1) ** 16;
        dir.sub(eye.position);
        beam.position.copy(eye.position).addScaledVector(dir, 0.5);
        beam.scale.set(sweep.power, dir.length(), sweep.power);
        beam.quaternion.setFromUnitVectors(up, dir.normalize());
      }
    };
    sync();
    const stop = s.fx.onUpdate(sync);
    s.tl.to(sweep, { power: 1, duration: 0.045 }, 0.27);
    s.tl.to(sweep, { u: 1, duration: 0.31, ease: 'sine.inOut' }, 0.3);
    s.tl.to(sweep, { power: 0, duration: 0.065 }, 0.61);
    s.at(0.83, stop);
    for (let i = 0; i <= 7; i++) {
      const u = i / 7;
      const hit = left.clone().lerp(right, u);
      s.at(0.3 + 0.31 * Math.acos(1 - 2 * u) / Math.PI, () => {
        s.fx.crack(hit, { color: '#FF5A1F', radius: 0.19, duration: 0.6, intensity: 1.4 });
        sparks(s, hit, { color: ['#FFD08A', '#FF5A1F'], count: 6, speed: [1, 2.5] });
        smoke(s, hit, { color: ['#5A504A', '#3A3430'], count: 2, spread: 0.05, size: [0.08, 0.14] });
      });
    }
    s.at(0.3, () => {
      s.fx.shake(0.16);
      s.fx.light(s.p(0, -0.83, 0.51), { color: '#FF3A2A', intensity: 5.3, duration: 0.48, distance: 2 });
    });
    sfx(s, 0.3, 'mythic_laser', 0.35, 0.8);
    s.drop(eg, 0.7, 0.12);
    word(s, 'INGINOCCHIATI DAVANTI A ZOD!', { t: 0.52, w: 1.9, where: 'below', fill: '#E8E8EE', stroke: '#1C1F26', halo: '#C62828', hold: 0.45 });
  },
};

export default SET;
