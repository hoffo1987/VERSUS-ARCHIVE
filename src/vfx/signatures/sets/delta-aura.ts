import * as THREE from 'three/webgpu';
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

/** A five-petal flower (white / yellow lily), coloured by the material. */
const drawFlower: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  c.fillStyle = '#FFFFFF';
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU - Math.PI / 2;
    c.beginPath();
    c.ellipse(cx + Math.cos(a) * w * 0.2, cy + Math.sin(a) * h * 0.2, w * 0.17, h * 0.1, a, 0, TAU);
    c.fill();
  }
  c.fillStyle = '#F6C445';
  c.beginPath();
  c.arc(cx, cy, w * 0.09, 0, TAU);
  c.fill();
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
const drawDipper: Draw = (c, w, h) => {
  glow(c, '#9EC4E8', w * 0.03, () => {
    c.strokeStyle = 'rgba(127,178,255,0.95)';
    c.lineWidth = w * 0.012;
    c.beginPath();
    DIPPER.forEach(([x, y], i) => (i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)));
    c.lineTo(DIPPER[3]![0] * w, DIPPER[3]![1] * h);
    c.stroke();
  });
};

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

/** Soldier Boy's vintage star shield. */
const drawShield: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  const ring = (r: number, col: string): void => {
    c.fillStyle = col;
    c.beginPath();
    c.arc(cx, cy, w * r, 0, TAU);
    c.fill();
  };
  ring(0.49, '#4E5B31');
  ring(0.42, '#B8321E');
  ring(0.35, '#E8E0C8');
  ring(0.28, '#1F3A6A');
  poly(c, starPts(cx, cy, w * 0.25, w * 0.1), { fill: '#F2EEDC' });
};

/** Ozymandias' golden pyramid. */
const drawPyramid: Draw = (c, w, h) => {
  glow(c, '#D4AF37', w * 0.06, () => {
    poly(c, [[w * 0.5, h * 0.12], [w * 0.92, h * 0.86], [w * 0.08, h * 0.86]], { fill: '#E6C35A' });
  });
  poly(c, [[w * 0.5, h * 0.12], [w * 0.92, h * 0.86], [w * 0.58, h * 0.86]], { fill: '#B8922A' });
  c.strokeStyle = 'rgba(94,53,177,0.8)';
  c.lineWidth = w * 0.012;
  for (let i = 1; i < 6; i++) {
    const y = h * (0.12 + i * 0.124);
    const half = (w * 0.42 * (y - h * 0.12)) / (h * 0.74);
    c.beginPath();
    c.moveTo(w * 0.5 - half, y);
    c.lineTo(w * 0.5 + half, y);
    c.stroke();
  }
};

/** Ode to Joy notes. */
const drawJoy: Draw = (c, w, h) => {
  glow(c, '#FFFFFF', w * 0.03, () => {
    c.fillStyle = '#F4F6FA';
    c.strokeStyle = '#F4F6FA';
    c.lineWidth = w * 0.02;
    const notes: [number, number][] = [[0.15, 0.6], [0.32, 0.5], [0.5, 0.45], [0.68, 0.55], [0.86, 0.4]];
    for (const [x, y] of notes) {
      c.beginPath();
      c.ellipse(w * x, h * y, w * 0.05, h * 0.075, -0.4, 0, TAU);
      c.fill();
      c.beginPath();
      c.moveTo(w * (x + 0.045), h * y);
      c.lineTo(w * (x + 0.045), h * (y - 0.4));
      c.stroke();
    }
    c.beginPath();
    c.moveTo(w * 0.555, h * 0.05);
    c.lineTo(w * 0.725, h * 0.15);
    c.lineWidth = w * 0.035;
    c.stroke();
  });
};

/** An AT Field octagon outline. */
const drawOctagon: Draw = (c, w, h) => {
  glow(c, '#FF9A2A', w * 0.05, () => poly(c, ngonPts(w / 2, h / 2, w * 0.44, 8, Math.PI / 8), { stroke: '#FFC070', lineWidth: w * 0.025 }));
};

/** Milim's honey jar label. */
const drawHoney: Draw = (c, w, h) => {
  c.fillStyle = '#FFF3D0';
  rrect(c, w * 0.05, h * 0.15, w * 0.9, h * 0.7, w * 0.08);
  c.fill();
  text(c, 'HONEY', { x: w / 2, y: h * 0.5, size: h * 0.36, fill: '#B06A10', weight: 800 });
};

/** A tiny falling man in a suit (Geese, off his tower). */
const drawFaller: Draw = (c, w, h) => {
  c.fillStyle = '#EDE8DC';
  c.strokeStyle = '#EDE8DC';
  c.lineWidth = w * 0.08;
  c.beginPath();
  c.arc(w * 0.5, h * 0.78, w * 0.1, 0, TAU);
  c.fill();
  c.beginPath();
  c.moveTo(w * 0.5, h * 0.7);
  c.lineTo(w * 0.5, h * 0.4);
  c.moveTo(w * 0.5, h * 0.62);
  c.lineTo(w * 0.2, h * 0.85);
  c.moveTo(w * 0.5, h * 0.62);
  c.lineTo(w * 0.82, h * 0.88);
  c.moveTo(w * 0.5, h * 0.4);
  c.lineTo(w * 0.28, h * 0.1);
  c.moveTo(w * 0.5, h * 0.4);
  c.lineTo(w * 0.74, h * 0.14);
  c.stroke();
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
      s.tl.to(h.position, { x: sd > 0 ? 0.26 : -0.11, y: sd * 0.28 - 0.13, duration: 0.24, ease: 'power3.out' }, 0.36);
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
    // pizza slice
    const from = s.p(1.5, 0.65, 0.3);
    const to = s.p(0.82, -0.2, 0.25);
    const slice = rig(s, from);
    const crust = solidMat(s, '#D9A35A', { metal: 0, rough: 0.7 });
    const cheese = solidMat(s, '#F6CE5A', { metal: 0, rough: 0.5, emissive: '#5A3A08', emissiveIntensity: 0.35 });
    const pep = solidMat(s, '#B8321E', { metal: 0, rough: 0.5 });
    const tri = shapeGeo([[0, -0.2], [0.13, 0.16], [-0.13, 0.16]], 0.02);
    prop(s, tri, cheese, undefined, slice);
    prop(s, new THREE.CylinderGeometry(0.022, 0.022, 0.28, 10), crust, [0, 0.165, 0], slice).rotation.z = Math.PI / 2;
    const pg = new THREE.CylinderGeometry(0.03, 0.03, 0.008, 12);
    for (const [x, y] of [[-0.04, 0.08], [0.05, 0.05], [0, -0.04]] as const) prop(s, pg, pep, [x, y, 0.014], slice).rotation.x = Math.PI / 2;
    slice.visible = false;
    fly(s, slice, { from, to, t: 0.22, dur: 0.32, arc: 0.1, ease: 'power2.out', spin: [0, 0, 1.4] });
    s.tl.to(slice.position, { y: '+=0.04', duration: 0.16, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.56);
    s.at(0.56, () => glint(s, s.p(0.9, -0.08, 0.3), { color: '#FFE9A8', size: 0.24 }));
    sfx(s, 0.54, 'mythic_coin', 0.22, 1.3);
    s.drop(slice, 0.95, 0.18);
  },

  // Kagome — a sacred arrow, wreathed in pink light, streaks past the slab and bursts into purifying light: "A CUCCIA!"
  'kagome-higurashi': (s) => {
    const from = s.p(-1.9, 0.1, 0.35);
    const to = s.p(s.fx.camera.aspect < 0.78 ? 1.02 : 1.5, 0.32, 0.2);
    const arrow = rig(s, from);
    const shaftG = new THREE.CylinderGeometry(0.008, 0.008, 0.6, 6);
    shaftG.rotateZ(Math.PI / 2);
    prop(s, shaftG, solidMat(s, '#C8A26A', { metal: 0, rough: 0.6 }), undefined, arrow);
    const head = prop(s, new THREE.ConeGeometry(0.025, 0.08, 6), solidMat(s, '#DDE2E8', { metal: 0.9, rough: 0.2 }), [0.33, 0, 0], arrow);
    head.rotation.z = -Math.PI / 2;
    for (const sd of [-1, 1]) prop(s, shapeGeo([[0, 0], [0.09, 0], [0.12, 0.035 * sd]], 0.004), solidMat(s, '#F4F0EA', { metal: 0, rough: 0.6 }), [-0.28, 0.012 * sd, 0], arrow);
    prop(s, new THREE.SphereGeometry(0.06, 14, 10), glowMat(s, '#F59ACB', { intensity: 2.6, fresnel: true }).material, [0.33, 0, 0], arrow);
    fly(s, arrow, { from, to, t: 0.02, dur: 0.3, ease: 'power1.in', trail: { color: '#F2A7C3', width: 0.1, length: 16, intensity: 1.8 } });
    park(arrow, from);
    sfx(s, 0.02, 'card_whoosh', 0.45, 1.3);
    s.at(0.32, () => {
      burst(s, { count: 28, at: to, spread: 0.05, velocity: { radial: [1.5, 3.5] }, life: [0.3, 0.6], size: [0.02, 0.05], color: ['#FFFFFF', '#F2A7C3', '#E86AB0'], shape: 'star', intensity: [2, 3], drag: 2 });
      glint(s, to, { color: '#FFE6F2', size: 0.5 });
      s.fx.light(to, { color: '#F59ACB', intensity: 10, duration: 0.39, distance: 3 });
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
    const fl = canvasTex(s, drawFlower, 96);
    const yaw = Math.atan2(s.toCam.x, s.toCam.z);
    const holder = s.fx.add(new THREE.Group());
    for (let i = 0; i < 7; i++) {
      const a = 0.4 + i * 0.9;
      const r = 0.55 + (i % 3) * 0.2;
      const f = prop(s, new THREE.PlaneGeometry(0.2, 0.2), spriteMat(s, fl, { blend: 'alpha', color: i % 2 ? '#FFF6C8' : '#FFFFFF' }), floorAt(s, Math.cos(a) * r, Math.sin(a) * r * 0.7 + 0.1, 0.02 + i * 0.001), holder);
      f.rotation.set(-1.25, yaw, s.rng() * TAU, 'YXZ');
      f.renderOrder = 19;
      popIn(s, f, 0.04 + i * 0.05, 0.2, 0.8 + s.rng() * 0.5, 'back.out(2.2)');
    }
    s.drop(holder, 0.95, 0.2);
    const from = floorAt(s, 0, 0.42, 0.08);
    const top = s.p(0, -0.95, 0.4);
    const orb = rig(s, from);
    prop(s, new THREE.SphereGeometry(0.06, 18, 14), glowMat(s, '#E8FFF0', { intensity: 2.4 }).material, undefined, orb);
    prop(s, new THREE.SphereGeometry(0.11, 18, 14), glowMat(s, '#7FD99A', { intensity: 2, fresnel: true }).material, undefined, orb);
    popIn(s, orb, 0, 0.18);
    s.tl.to(orb.position, { x: top.x, y: top.y, z: top.z, duration: 0.5, ease: 'power2.out' }, 0.05);
    s.at(0.4, () => {
      glint(s, top, { color: '#F0FFF4', size: 0.42 });
      motes(s, top, { color: ['#7FD99A', '#FFFFFF', '#E8739F'], count: 22, spread: 0.3, speed: [0.2, 0.6], gravity: -0.3 });
      s.fx.light(top, { color: '#7FD99A', intensity: 16, attack: 0.1, duration: 0.6, distance: 3 });
    });
    sfx(s, 0.4, 'synergy_link', 0.3, 1.3);
    s.drop(orb, 0.85, 0.2);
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
    const W = 1.9;
    const at = s.p(0, 0.5, 0.3);
    const dip = sprite(s, { w: W, at, blend: 'add', opacity: 0, px: 512, draw: drawDipper });
    DIPPER.forEach(([x, y], i) => {
      const p = at.clone().addScaledVector(s.right, (x - 0.5) * W).addScaledVector(s.up, (0.5 - y) * W);
      const t = i * 0.045;
      s.at(t, () => {
        glint(s, p, { color: i === 6 ? '#FFFFFF' : '#7FB2FF', size: 0.3, life: 0.75 });
        motes(s, p, { color: ['#FFFFFF', '#9EC4E8'], count: 3, spread: 0.03, speed: [0.05, 0.2] });
      });
    });
    s.tl.to(dip.mat, { opacity: 1, duration: 0.12 }, 0.3);
    s.drop(dip.obj, 0.72, 0.2);
    sfx(s, 0.02, 'stat_tick', 0.35, 1.4);
    sfx(s, 0.3, 'rarity_rare', 0.3, 0.9);
    s.at(0.3, () => s.fx.light(s.p(0, 0.2, 0.4), { color: '#9EC4E8', intensity: 14, attack: 0.08, duration: 0.6, distance: 3 }));
    // Ujoken: no pain, just a gentle fall of pale petals and a soft blue breath
    s.at(0.42, () => {
      flakes(s, s.p(0, 1.1, 0.1), { shape: 'feather', color: ['#FFFFFF', '#DCE8F4', '#6A8FB0'], count: 22, spread: [0.9, 0.1, 0.3], dir: [0, -1, 0], cone: 0.4, speed: [0.2, 0.5], gravity: 0.5, size: [0.03, 0.05], life: [1, 1.4] });
      smoke(s, floorAt(s, 0, 0.2, 0.1), { color: ['#9EC4E8', '#C8DCEE'], count: 6, spread: 0.4, opacity: [0.12, 0.2] });
    });
    word(s, 'HOKUTO UJOKEN', { t: 0.42, w: 1.3, where: 'below', fill: '#EDE8DC', stroke: '#2A3A50', halo: '#6A8FB0', hold: 0.42 });
  },

  // Fern — a Zoltraak circle snaps open and fires five killing beams in a rapid volley... then the pout: "HMPH."
  fern: (s) => {
    const at = s.p(-0.85, 0.15, 0.2);
    const circ = emblem(s, drawZoltraak, { t: 0, w: 0.75, at, blend: 'add', pop: 0.12, hold: 0.42, spin: 1.2, color: '#C9A8FF' });
    s.at(0.02, () => s.fx.light(at, { color: '#9B7BD6', intensity: 16, duration: 0.7, distance: 3 }));
    sfx(s, 0, 'synergy_link', 0.25, 1.6);
    const offs: [number, number][] = [[0, 0], [0.16, 0.12], [-0.14, -0.1], [0.12, -0.15], [-0.1, 0.16]];
    offs.forEach(([dx, dy], i) => {
      const t = 0.14 + i * 0.055;
      const from = at.clone().addScaledVector(s.right, 0.05).addScaledVector(s.up, dy * 0.7).addScaledVector(s.toCam, dx * 0.3);
      const to = s.p(3.2, 0.3 + dy * 1.6 + dx, 0.4);
      s.at(t, () => {
        s.fx.beam(from, to, { color: '#D9C6FF', width: 0.045, duration: 0.18, intensity: 3.2, attack: 0.02 });
        sparks(s, from, { color: ['#FFFFFF', '#C9A8FF'], count: 5, dir: s.right, cone: 0.7, speed: [2, 4] });
      });
    });
    s.at(0.14, () => s.fx.shake(0.12));
    sfx(s, 0.14, 'mythic_laser', 0.35, 1.5);
    void circ;
    const pout = word(s, 'HMPH.', { t: 0.58, w: 0.7, at: s.p(0.75, 0.62, 0.2), fill: '#EDE6F2', stroke: '#4A2E6E', hold: 0.38 });
    s.tl.to(pout.obj.scale, { x: 1.15, y: 0.9, duration: 0.08, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.74);
  },

  // Kurapika — the Dowsing Chain swings its crystal pendulum beside him; his eyes turn scarlet and the Chain Jail lashes across the frame.
  kurapika: (s) => {
    const steel = solidMat(s, '#C9CED6', { metal: 0.95, rough: 0.22, emissive: '#2A2E34', emissiveIntensity: 0.5 });
    const linkG = new THREE.TorusGeometry(0.022, 0.006, 5, 12);
    const pivot = rig(s, s.p(0.82, 0.55, 0.2));
    const swing = s.fx.add(new THREE.Group(), pivot);
    for (let i = 0; i < 10; i++) {
      const l = prop(s, linkG, steel, [0, -0.04 - i * 0.036, 0], swing);
      l.rotation.set(0, i % 2 ? Math.PI / 2 : 0, Math.PI / 2);
    }
    const gem = prop(s, new THREE.OctahedronGeometry(0.05, 0), glowMat(s, '#9EC0FF', { intensity: 2.6 }).material, [0, -0.44, 0], swing);
    gem.scale.y = 1.6;
    popIn(s, pivot, 0, 0.12, 1, 'power2.out');
    s.tl.fromTo(swing.rotation, { z: 0.55 }, { z: -0.55, duration: 0.16, yoyo: true, repeat: 2, ease: 'sine.inOut', immediateRender: false }, 0);
    s.at(0.1, () => glint(s, s.p(0.82, 0.11, 0.25), { color: '#CFE0FF', size: 0.22 }));
    sfx(s, 0.02, 'mythic_coin', 0.25, 2);
    s.drop(pivot, 0.5, 0.12);
    // scarlet eyes + Chain Jail
    emblem(s, drawScarletEyes, { t: 0.36, w: 1.1, aspect: 0.4, px: 512, at: s.p(0, 1.0, -0.4), blend: 'add', pop: 0.1, hold: 0.36 });
    s.at(0.36, () => s.fx.light(s.p(0, 0.9, -0.2), { color: '#D3122A', intensity: 20, duration: 0.5, distance: 4 }));
    const from = s.p(-1.8, -0.5, 0.35);
    const tip = rig(s, from);
    const blade = prop(s, new THREE.ConeGeometry(0.03, 0.12, 4), steel, undefined, tip);
    blade.rotation.z = -Math.PI / 2;
    for (let i = 1; i <= 4; i++) prop(s, linkG, steel, [-0.03 - i * 0.034, 0, 0], tip).rotation.set(i % 2 ? Math.PI / 2 : 0, 0, 0);
    tip.visible = false;
    fly(s, tip, { from, to: s.p(1.7, 0.4, 0.25), t: 0.42, dur: 0.26, arc: 0.18, ease: 'power2.in', trail: { color: '#CFD6E0', width: 0.025, length: 18, intensity: 1.2 } });
    sfx(s, 0.42, 'card_whoosh', 0.4, 1.2);
    s.drop(tip, 0.7, 0.04);
  },

  // Jolyne — Stone Free unravels her into string that spins a web in front of the slab; then "ORA ORA ORA!" and the butterfly brooch glints.
  'jolyne-cujoh': (s) => {
    const corner = s.p(-0.5, 0.8, 0.12);
    const center = s.p(0.15, 0.1, 0.18);
    const spool = rig(s, corner);
    prop(s, new THREE.SphereGeometry(0.02, 8, 6), glowMat(s, '#BFFFEF', { intensity: 3 }).material, undefined, spool);
    fly(s, spool, { from: corner, to: center, t: 0, dur: 0.2, arc: -0.1, ease: 'power2.inOut', trail: { color: '#3BB8A0', width: 0.02, length: 14, intensity: 1.5 } });
    s.drop(spool, 0.22, 0.04);
    const web = sprite(s, { w: 1.5, at: center, blend: 'add', opacity: 0.85, px: 512, draw: drawWeb });
    web.obj.scale.setScalar(0.001);
    s.tl.to(web.obj.scale, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'power2.out' }, 0.18);
    s.tl.to(web.mesh.rotation, { z: 0.3, duration: 0.6, ease: 'power1.out' }, 0.18);
    s.drop(web.obj, 0.75, 0.2);
    sfx(s, 0.18, 'synergy_link', 0.3, 1.5);
    // ORA rush: three slams staggered up the side
    [0, 1, 2].forEach((i) => {
      const t = 0.32 + i * 0.08;
      word(s, 'ORA', { t, w: 0.62, at: s.p(0.85 + i * 0.12, -0.3 + i * 0.32, 0.2), fill: '#3BB8A0', stroke: '#0B2A24', skew: -0.2, italic: true, hold: 0.32 - i * 0.04 });
      s.at(t, () => {
        sparks(s, s.p(0.5, -0.2 + i * 0.3, 0.2), { color: ['#FFFFFF', '#3BB8A0'], count: 6, dir: s.right, cone: 1, speed: [1.5, 3] });
        s.fx.shake(0.07);
      });
    });
    sfx(s, 0.32, 'mythic_punch', 0.35, 1.4);
    emblem(s, drawButterfly, { t: 0.56, w: 0.36, at: s.p(-0.75, 0.55, 0.2), blend: 'alpha', pop: 0.14, hold: 0.36 });
    s.at(0.6, () => glint(s, s.p(-0.75, 0.6, 0.25), { color: '#FFF0B0', size: 0.26 }));
  },

  // Teruki — four golden psychic blades of his Psycho Sword orbit and cut, then the gag: his blond hair slides off and flops onto the pedestal. A wig.
  'teruki-hanazawa': (s) => {
    const blades: THREE.Group[] = [];
    const bladeM = glowMat(s, '#F2C94C', { intensity: 2.6 });
    const geo = shapeGeo([[0, 0.2], [0.035, 0], [0, -0.2], [-0.035, 0]], 0.01);
    for (let i = 0; i < 4; i++) {
      const b = rig(s, s.center);
      prop(s, geo, bladeM.material, undefined, b);
      popIn(s, b, i * 0.03, 0.1);
      blades.push(b);
    }
    orbit(s, blades, { t: 0, dur: 0.36, radius: [0.75, 0.95], speed: 9 });
    s.at(0.02, () => s.fx.light(s.center.clone().addScaledVector(s.toCam, 0.4), { color: '#F2C94C', intensity: 16, duration: 0.5, distance: 3 }));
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
    const land = floorAt(s, 0.45, 0.5, 0.05);
    const wig = rig(s, from);
    plate(s, wig, drawWig, 0.4, 0.7, 128);
    wig.visible = false;
    fly(s, wig, { from, to: land, t: 0.5, dur: 0.32, arc: 0.12, ease: 'power2.in', spin: [0, 0, -3] });
    s.at(0.82, () => smoke(s, land, { color: ['#CFC7B8', '#A8A196'], count: 3, spread: 0.05, size: [0.06, 0.1] }));
    sfx(s, 0.82, 'card_place', 0.25, 1.8);
    s.drop(wig, 1.0, 0.15);
  },

  // Princess Peach — her pink parasol pops open and twirls; then she plucks a grinning turnip from the stone and lobs it.
  'principessa-peach': (s) => {
    const pAt = s.p(-0.82, 0.55, 0.2);
    const para = rig(s, pAt);
    const tilt = s.fx.add(new THREE.Group(), para);
    tilt.rotation.z = 0.35;
    const canopy = prop(s, new THREE.ConeGeometry(0.36, 0.16, 12, 1, true), solidMat(s, '#F48FB1', { metal: 0, rough: 0.6, emissive: '#5A1A30', emissiveIntensity: 0.4 }), [0, 0.1, 0], tilt);
    prop(s, new THREE.TorusGeometry(0.355, 0.014, 6, 24), solidMat(s, '#FFFFFF', { metal: 0, rough: 0.5 }), [0, 0.02, 0], tilt).rotation.x = Math.PI / 2;
    prop(s, new THREE.CylinderGeometry(0.008, 0.008, 0.62, 6), solidMat(s, '#FFD54F', { metal: 0.6, rough: 0.3 }), [0, -0.18, 0], tilt);
    tilt.scale.set(0.1, 1, 0.1);
    s.tl.to(tilt.scale, { x: 1, z: 1, duration: 0.14, ease: 'back.out(2.5)' }, 0);
    s.tl.to(canopy.rotation, { y: TAU * 1.5, duration: 0.7, ease: 'power1.out' }, 0);
    s.at(0.06, () => flakes(s, pAt, { shape: 'star', color: ['#FFD54F', '#F48FB1', '#FFFFFF'], count: 10, spread: 0.25, blend: 'add', gravity: 0.8 }));
    sfx(s, 0.0, 'ui_click', 0.4, 0.8);
    s.drop(para, 0.85, 0.15);
    // the turnip
    const pull = floorAt(s, 0.65, 0.35, 0.02);
    const turnip = upright(s, pull);
    const body = prop(s, new THREE.SphereGeometry(0.09, 16, 12), solidMat(s, '#F4EEF2', { metal: 0, rough: 0.6, emissive: '#3A2A30', emissiveIntensity: 0.3 }), [0, 0.08, 0], turnip);
    body.scale.y = 0.95;
    const face = plate(s, turnip, drawTurnipFace, 0.12, 1, 64);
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
    s.tl.to(turnip.position, { x: '+=' + (s.right.x * 0.9).toFixed(3), z: '+=' + (s.right.z * 0.9).toFixed(3), duration: 0.32, ease: 'none' }, 0.5);
    s.tl.to(turnip.position, { y: pull.y + 0.5, duration: 0.16, ease: 'power2.out' }, 0.5);
    s.tl.to(turnip.position, { y: pull.y - 0.1, duration: 0.16, ease: 'power2.in' }, 0.66);
    s.tl.to(turnip.rotation, { z: -6, duration: 0.32, ease: 'none' }, 0.5);
    sfx(s, 0.5, 'card_whoosh', 0.3, 1.6);
    s.drop(turnip, 0.82, 0.08);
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
    const pt = s.p(0.85, -0.3, 0.25);
    const rock = rig(s, pt);
    prop(s, new THREE.DodecahedronGeometry(0.11, 0), solidMat(s, '#6E6A64', { metal: 0.1, rough: 0.9 }), undefined, rock).rotation.set(0.4, 0.7, 0.2);
    popIn(s, rock, 0.06, 0.12);
    s.tl.to(rock.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.1, ease: 'power2.in' }, 0.4);
    s.drop(rock, 0.5, 0.02);
    burst(s, { count: 30, at: pt, spread: 0.13, velocity: { radial: [-0.6, -0.3] }, life: [0.25, 0.35], size: [0.012, 0.022], color: ['#FF6FA8', '#FFFFFF'], shape: 'square', intensity: [2, 3], delay: [0.3, 0.42] });
    const apple = rig(s, pt);
    prop(s, new THREE.SphereGeometry(0.1, 18, 14), solidMat(s, '#D42A2A', { metal: 0.1, rough: 0.3, emissive: '#4A0808', emissiveIntensity: 0.4 }), undefined, apple).scale.y = 0.9;
    prop(s, new THREE.CylinderGeometry(0.006, 0.008, 0.06, 6), solidMat(s, '#5D4037', { metal: 0, rough: 0.8 }), [0, 0.1, 0], apple);
    prop(s, shapeGeo([[0, 0], [0.04, 0.02], [0.07, 0], [0.04, -0.015]], 0.004), solidMat(s, '#5DBB63', { metal: 0, rough: 0.6 }), [0.035, 0.11, 0], apple);
    apple.visible = false;
    s.at(0.48, () => {
      apple.visible = true;
      glint(s, pt.clone().addScaledVector(s.up, 0.06).addScaledVector(s.right, -0.04), { color: '#FFE0EC', size: 0.24 });
    });
    popIn(s, apple, 0.48, 0.16, 1, 'back.out(2.6)');
    sfx(s, 0.48, 'rarity_rare', 0.3, 1.4);
    s.drop(apple, 1.0, 0.2);
  },

  // Master Oogway — a peach drops from the sacred tree and bounces on the stone; then a vortex of peach blossoms: "NON ESISTONO INCIDENTI."
  'maestro-oogway': (s) => {
    const from = s.p(0.7, 1.6, 0.2);
    const land = floorAt(s, 0.7, 0.35, 0.08);
    const peach = rig(s, from);
    prop(s, new THREE.SphereGeometry(0.08, 18, 14), solidMat(s, '#F7A97A', { metal: 0, rough: 0.5, emissive: '#5A2010', emissiveIntensity: 0.4 }), undefined, peach);
    prop(s, shapeGeo([[0, 0], [0.05, 0.025], [0.09, 0], [0.05, -0.02]], 0.004), solidMat(s, '#6B8E23', { metal: 0, rough: 0.6 }), [0.02, 0.08, 0], peach);
    fly(s, peach, { from, to: land, t: 0, dur: 0.26, ease: 'power2.in', spin: [0, 0, 2] });
    s.tl.to(peach.position, { y: land.y + 0.12, duration: 0.09, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.26);
    s.at(0.26, () => smoke(s, land, { color: ['#CFC7B8', '#A8A196'], count: 3, spread: 0.05, size: [0.06, 0.1] }));
    sfx(s, 0.26, 'card_place', 0.3, 1.7);
    s.drop(peach, 0.95, 0.15);
    // petal vortex round the slab
    s.at(0.3, () => {
      burst(s, { count: 60, at: s.p(0, -0.6, 0), ring: { radius: [0.7, 0.95], axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.6, 1.2], swirl: [1.6, 2.4] }, life: [0.9, 1.2], size: [0.06, 0.1], color: ['#F8BBD0', '#F48FB1', '#FFFFFF'], gravity: -0.1, drag: 0.6, shape: 'feather', blend: 'alpha', spin: [-6, 6], intensity: [0.8, 1] });
      s.fx.light(s.p(0, 0, 0.4), { color: '#F48FB1', intensity: 10, attack: 0.1, duration: 0.7, distance: 3 });
    });
    sfx(s, 0.3, 'card_whoosh', 0.3, 0.7);
    word(s, 'NON ESISTONO INCIDENTI.', { t: 0.38, w: 1.75, font: 'serif', italic: true, fill: '#FFF0F4', stroke: '#3E5A14', halo: '#F48FB1', hold: 0.5 });
  },

  // Soldier Boy — his vintage star shield boomerangs round the slab; then the radiation blast erupts from his chest in a searing orange beam.
  'soldier-boy': (s) => {
    const a = s.p(-1.6, 0.6, 0.3);
    const b = s.p(1.3, 0.2, 0.35);
    const shield = rig(s, a);
    const sh = s.fx.add(new THREE.Group(), shield);
    prop(s, new THREE.CylinderGeometry(0.2, 0.2, 0.025, 32), solidMat(s, '#4E5B31', { metal: 0.7, rough: 0.35 }), undefined, sh).rotation.x = Math.PI / 2;
    plate(s, sh, drawShield, 0.4, 1, 256).position.z = 0.014;
    fly(s, shield, { from: a, to: b, t: 0, dur: 0.24, arc: 0.12, ease: 'power1.inOut', trail: { color: '#E8E0C8', width: 0.04, length: 10, intensity: 1.2 } });
    fly(s, shield, { from: b, to: s.p(-0.85, -0.45, 0.3), t: 0.24, dur: 0.2, arc: -0.15, ease: 'power2.out' });
    park(shield, a);
    s.tl.to(sh.rotation, { z: -TAU * 3, duration: 0.44, ease: 'power1.out' }, 0);
    s.at(0.24, () => {
      sparks(s, b, { color: ['#FFFFFF', '#E8E0C8'], count: 10, speed: [2, 4] });
      s.fx.shake(0.08);
    });
    sfx(s, 0.24, 'clash_hit', 0.35, 1.5);
    s.drop(shield, 0.72, 0.15);
    // the blast
    const chest = s.p(0, 0.05, 0.25);
    const orb = rig(s, chest);
    prop(s, new THREE.SphereGeometry(0.12, 18, 12), glowMat(s, '#FF9A3C', { intensity: 2.6, fresnel: true }).material, undefined, orb);
    popIn(s, orb, 0.36, 0.14, 1.3, 'power2.in');
    s.at(0.36, () => s.fx.light(chest, { color: '#FF7A1A', intensity: 14, attack: 0.14, duration: 0.6, distance: 3 }));
    sfx(s, 0.36, 'mythic_charge', 0.3, 1.5);
    s.at(0.52, () => {
      s.fx.beam(chest, s.p(2.8, 0.35, 1.2), { color: '#FF7A1A', width: 0.16, duration: 0.32, intensity: 3.2, attack: 0.03 });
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
    const stop = s.p(0.82, 0.18, 0.25);
    const bullet = rig(s, from);
    const brass = solidMat(s, '#D4AF37', { metal: 0.95, rough: 0.2, emissive: '#3A2A08', emissiveIntensity: 0.5 });
    const cas = new THREE.CylinderGeometry(0.018, 0.018, 0.06, 10);
    cas.rotateZ(Math.PI / 2);
    prop(s, cas, brass, undefined, bullet);
    const tipG = new THREE.ConeGeometry(0.018, 0.04, 10);
    tipG.rotateZ(Math.PI / 2);
    prop(s, tipG, solidMat(s, '#B87333', { metal: 0.9, rough: 0.3 }), [-0.05, 0, 0], bullet);
    fly(s, bullet, { from, to: stop, t: 0, dur: 0.12, ease: 'none', trail: { color: '#FFE6A0', width: 0.02, length: 10 } });
    // the catch: two golden fingertips pinch it and the world holds
    const pinch = rig(s, stop);
    const skin = glowMat(s, '#F2D27A', { intensity: 1.6, opacity: 0.85 });
    for (const sd of [-1, 1]) {
      const f = prop(s, new THREE.CapsuleGeometry(0.022, 0.12, 4, 8), skin.material, [0.04, sd * 0.042, 0], pinch);
      f.rotation.z = Math.PI / 2 + sd * 0.25;
    }
    popIn(s, pinch, 0.1, 0.05, 1, 'power3.out');
    s.at(0.12, () => {
      s.fx.hitStop(0.05);
      glint(s, stop, { color: '#FFF0C0', size: 0.4 });
      burst(s, { count: 1, at: stop, life: 0.35, size: 0.5, endScale: 1.6, color: '#D4AF37', shape: 'ring', intensity: 2.6 });
      s.fx.light(stop, { color: '#D4AF37', intensity: 18, duration: 0.4, distance: 3 });
    });
    sfx(s, 0.12, 'mythic_timestop', 0.3, 1.6);
    s.drop(pinch, 0.42, 0.1);
    const drop = floorAt(s, 0.82, 0.3, 0.03);
    fly(s, bullet, { from: stop, to: drop, t: 0.4, dur: 0.22, ease: 'power2.in', spin: [0, 0, 8] });
    s.at(0.62, () => sparks(s, drop, { color: ['#FFE6A0'], count: 4, speed: [0.5, 1.2] }));
    sfx(s, 0.62, 'mythic_coin', 0.25, 2.2);
    s.drop(bullet, 0.8, 0.12);
    emblem(s, drawPyramid, { t: 0.2, w: 0.9, at: s.p(0, 1.2, -0.3), blend: 'alpha', pop: 0.2, hold: 0.45, drift: 1.05 });
    word(s, "L'HO FATTO 35 MINUTI FA.", { t: 0.48, w: 1.7, where: 'below', fill: '#F6E6B0', stroke: '#3A2A6A', hold: 0.42 });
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
    s.at(0.05, () => s.fx.shake(0.12));
    sfx(s, 0.02, 'mythic_rumble', 0.3, 1.4);
    s.drop(ring, 1.0, 0.22);
    // Kamehameha
    const hands = s.p(-0.82, -0.2, 0.3);
    const orb = rig(s, hands);
    prop(s, new THREE.SphereGeometry(0.06, 16, 12), glowMat(s, '#E6F6FF', { intensity: 3 }).material, undefined, orb);
    prop(s, new THREE.SphereGeometry(0.13, 18, 14), glowMat(s, '#3FA9F5', { intensity: 2.4, fresnel: true }).material, undefined, orb);
    popIn(s, orb, 0.18, 0.3, 1.3, 'power2.in');
    burst(s, { count: 22, at: hands, spread: 0.45, velocity: { radial: [-1.6, -1.0] }, life: [0.22, 0.3], size: [0.01, 0.02], color: ['#7CC8FF', '#FFFFFF'], shape: 'spark', stretch: 0.05, intensity: [1.8, 2.6], delay: [0.18, 0.36] });
    s.at(0.18, () => s.fx.light(hands, { color: '#3FA9F5', intensity: 18, attack: 0.3, duration: 0.7, distance: 3 }));
    sfx(s, 0.18, 'mythic_charge', 0.3, 1.2);
    word(s, 'KA-ME-HA-ME...', { t: 0.18, w: 1.4, fill: '#E6F6FF', stroke: '#1F4A2A', skew: -0.12, hold: 0.24 });
    s.at(0.5, () => {
      s.fx.beam(hands, s.p(2.6, 1.6, 0.6), { color: '#5BBEFF', width: 0.2, duration: 0.38, intensity: 3.2, attack: 0.03 });
      s.fx.flash('#D8F0FF', 0.2, 0.25);
      s.fx.shake(0.22);
      s.fx.fov(2.5);
      sparks(s, hands, { color: ['#FFFFFF', '#5BBEFF'], count: 22, dir: dirOf(s, 1, 0.6), cone: 0.9, speed: [3, 6] });
    });
    sfx(s, 0.5, 'mythic_laser', 0.4, 0.95);
    s.drop(orb, 0.5, 0.05);
    word(s, 'PERFETTO!', { t: 0.56, w: 1.25, where: 'below', fill: '#C6F07A', stroke: '#2A1A30', skew: -0.15, hold: 0.42 });
  },

  // Kaworu — he hums the Ode to Joy, its notes drifting past; then orange octagons of his A.T. Field ripple out in front of the slab, absolute.
  'kaworu-nagisa': (s) => {
    const notes = emblem(s, drawJoy, { t: 0, w: 1.1, aspect: 0.45, px: 512, at: s.p(-0.4, 0.95, 0.05), blend: 'add', pop: 0.2, ease: 'power2.out', hold: 0.5 });
    s.tl.to(notes.obj.position, { x: `+=${(s.right.x * 0.5).toFixed(3)}`, z: `+=${(s.right.z * 0.5).toFixed(3)}`, y: '+=0.12', duration: 0.95, ease: 'none' }, 0);
    motes(s, s.p(-0.2, 0.9, 0), { color: ['#FFFFFF', '#DCE3EA'], count: 14, spread: 0.4, speed: [0.1, 0.3] });
    sfx(s, 0, 'rarity_epic', 0.25, 1.3);
    // the A.T. Field: concentric octagons rippling outward, one after another
    const tex = canvasTex(s, drawOctagon, 256);
    const center = s.p(0.15, 0.0, 0.45);
    const field = s.fx.add(new THREE.Group());
    for (let i = 0; i < 4; i++) {
      const t = 0.26 + i * 0.08;
      const m = spriteMat(s, tex, { blend: 'add', opacity: 0 });
      const oct = prop(s, new THREE.PlaneGeometry(1, 1), m, center, field);
      oct.quaternion.copy(s.fx.camera.quaternion);
      oct.renderOrder = 32;
      oct.scale.setScalar(0.3);
      s.tl.set(m, { opacity: 0.95 }, t);
      s.tl.to(oct.scale, { x: 2.2 + i * 0.25, y: 2.2 + i * 0.25, z: 1, duration: 0.45, ease: 'power2.out' }, t);
      s.tl.to(m, { opacity: 0, duration: 0.3, ease: 'power1.in' }, t + 0.18);
    }
    s.at(0.26, () => {
      s.fx.light(center, { color: '#FF9A2A', intensity: 24, duration: 0.6, distance: 4 });
      s.fx.shock(center, { strength: 0.03, radius: 0.45, duration: 0.45 });
      s.fx.shake(0.14);
      glint(s, center, { color: '#FFE0B0', size: 0.5 });
    });
    sfx(s, 0.26, 'mythic_glass', 0.35, 1.3);
    s.drop(field, 0.9, 0.05);
    word(s, 'A.T. FIELD', { t: 0.4, w: 1.1, where: 'below', fill: '#FFC070', stroke: '#4A0A12', halo: '#D2122E', hold: 0.42 });
  },

  // Milim — a jar of honey pops up beside her (that's all it takes to buy her)... then DRAGO NOVA: a pink-and-blue star beam tears into the sky.
  'milim-nava': (s) => {
    const jarAt = floorAt(s, -0.78, 0.35, 0.02);
    const jar = upright(s, jarAt);
    prop(s, new THREE.CylinderGeometry(0.1, 0.09, 0.2, 20), glowMat(s, '#FFB020', { intensity: 1.5, opacity: 0.9, blend: 'alpha' }).material, [0, 0.1, 0], jar);
    prop(s, new THREE.CylinderGeometry(0.105, 0.105, 0.04, 20), solidMat(s, '#C8102E', { metal: 0.2, rough: 0.5 }), [0, 0.22, 0], jar);
    plate(s, jar, drawHoney, 0.17, 0.5, 128).position.set(0, 0.1, 0.1);
    popIn(s, jar, 0, 0.18, 1.7, 'back.out(2.6)');
    s.at(0.12, () => {
      glint(s, jarAt.clone().setY(jarAt.y + 0.38), { color: '#FFF0B0', size: 0.3 });
      flakes(s, jarAt.clone().setY(jarAt.y + 0.3), { shape: 'star', color: ['#FF4F9A', '#3FA9F5', '#FFE14A'], count: 10, spread: 0.12, blend: 'add', gravity: 0.6 });
    });
    sfx(s, 0.1, 'mythic_coin', 0.25, 1.4);
    s.drop(jar, 1.0, 0.2);
    // Drago Nova: charge between the fists, then a twin-colour beam skyward
    const fist = s.p(0.72, 0.1, 0.3);
    const orb = rig(s, fist);
    prop(s, new THREE.SphereGeometry(0.09, 16, 12), glowMat(s, '#FF4F9A', { intensity: 2.8, fresnel: true }).material, undefined, orb);
    prop(s, new THREE.SphereGeometry(0.05, 12, 8), glowMat(s, '#E6F4FF', { intensity: 3 }).material, undefined, orb);
    popIn(s, orb, 0.22, 0.24, 1.4, 'power2.in');
    s.tl.to(orb.rotation, { z: 8, duration: 0.3 }, 0.22);
    s.at(0.22, () => s.fx.light(fist, { color: '#FF4F9A', intensity: 16, attack: 0.24, duration: 0.6, distance: 3 }));
    sfx(s, 0.22, 'mythic_charge', 0.3, 1.6);
    s.at(0.48, () => {
      const sky = s.p(1.3, 3.4, 0.2);
      s.fx.beam(fist, sky, { color: '#FF4F9A', width: 0.22, duration: 0.42, intensity: 3, attack: 0.03 });
      s.fx.beam(fist, sky, { color: '#3FA9F5', width: 0.1, duration: 0.42, intensity: 3.4, attack: 0.05 });
      s.fx.flash('#FFD0E6', 0.22, 0.25);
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
      return g;
    };
    [0, 0.2].forEach((t, i) => {
      const w = waveM();
      const a = floorAt(s, 0.35, 0.35, 0);
      const b = floorAt(s, 2.2, 0.45, 0);
      w.position.copy(a);
      w.visible = false;
      s.at(t, () => {
        w.visible = true;
        sparks(s, a, { color: ['#FFFFFF', '#3D6FE0'], count: 8, dir: s.right, cone: 0.8, speed: [1.5, 3] });
        s.fx.light(a, { color: '#3D6FE0', intensity: 14, duration: 0.4, distance: 3 });
      });
      s.tl.to(w.position, { x: b.x, z: b.z, duration: 0.4, ease: 'power1.in' }, t);
      s.tl.fromTo(w.scale, { y: 0.4 }, { y: 1.15, duration: 0.12, ease: 'power2.out', immediateRender: false }, t);
      s.at(t + 0.05, () => streaks(s, a.clone().setY(a.y + 0.1), s.right, { count: 6, spread: [0.1, 0.06, 0.05], color: ['#9EC0FF', '#FFFFFF'] }));
      s.drop(w, t + 0.4, 0.06);
      sfx(s, t, 'card_whoosh', 0.35, 0.8 + i * 0.15);
    });
    word(s, 'REPPUKEN!', { t: 0.02, w: 1.25, fill: '#EDE8DC', stroke: '#1A2A5A', halo: '#3D6FE0', skew: -0.18, italic: true, hold: 0.36 });
    // ...and somewhere in South Town, the long way down
    const fall = sprite(s, { w: 0.24, at: s.p(-1.35, 1.5, -0.3), blend: 'alpha', opacity: 0, draw: drawFaller });
    s.tl.set(fall.mat, { opacity: 0.9 }, 0.5);
    s.tl.to(fall.obj.position, { y: `-=${0.9}`, duration: 0.45, ease: 'power1.in' }, 0.5);
    s.tl.to(fall.mesh.rotation, { z: 2.4, duration: 0.45, ease: 'none' }, 0.5);
    s.drop(fall.obj, 0.95, 0.1);
    word(s, 'AAAAH...', { t: 0.52, w: 0.7, at: s.p(-1.0, 1.45, -0.25), fill: '#EDE8DC', stroke: '#22232B', hold: 0.35 });
  },

  // Terra — Trance: green magicite shards orbit her in pink light; then ULTIMA, called from the battle menu, swells into a green-white sphere.
  'terra-branford': (s) => {
    const shardsArr: THREE.Mesh[] = [];
    const magM = glowMat(s, '#7CF0A0', { intensity: 2.4, fresnel: true });
    for (let i = 0; i < 5; i++) {
      const m = prop(s, new THREE.OctahedronGeometry(0.06, 0), magM.material, s.center);
      m.scale.y = 1.7;
      popIn(s, m, i * 0.03, 0.12);
      shardsArr.push(m);
    }
    orbit(s, shardsArr, { t: 0, dur: 0.45, radius: [1.05, 0.75], speed: 7, axisA: s.right, axisB: s.toCam, squash: 0.6 });
    s.at(0.02, () => {
      motes(s, s.center, { color: ['#F27BB5', '#FFD6EA', '#FFFFFF'], count: 26, spread: [0.6, 0.9, 0.2], speed: [0.2, 0.6] });
      s.fx.light(s.p(0, 0.2, 0.5), { color: '#F27BB5', intensity: 16, attack: 0.1, duration: 0.7, distance: 4 });
    });
    sfx(s, 0, 'vfx_aura', 0.25, 1.4);
    shardsArr.forEach((m) => s.drop(m, 0.45, 0.06));
    emblem(s, drawUltimaBox, { t: 0.18, w: 0.95, aspect: 0.28, px: 512, at: s.p(0, 1.08, 0.15), blend: 'alpha', pop: 0.1, ease: 'power2.out', hold: 0.6 });
    sfx(s, 0.18, 'ui_select_pick', 0.4, 1);
    const at = s.p(0.15, -0.05, 0.55);
    const ult = rig(s, at);
    const shell = glowMat(s, '#8CFFC0', { intensity: 2.4, fresnel: true, opacity: 0.9 });
    const core = glowMat(s, '#F0FFF6', { intensity: 2.6, opacity: 0.8 });
    prop(s, new THREE.SphereGeometry(0.5, 28, 20), shell.material, undefined, ult);
    prop(s, new THREE.SphereGeometry(0.25, 20, 14), core.material, undefined, ult);
    popIn(s, ult, 0.46, 0.3, 1, 'power2.out');
    s.at(0.46, () => {
      s.fx.flash('#E8FFF0', 0.22, 0.25);
      s.fx.shake(0.2);
      s.fx.light(at, { color: '#5DBB63', intensity: 32, duration: 0.5, distance: 5 });
      s.fx.shockwave(at, { color: '#8CFFC0', radius: 1.6, duration: 0.45, facing: 'camera', thickness: 0.04, intensity: 2.4 });
    });
    sfx(s, 0.46, 'mythic_explosion', 0.4, 1.0);
    s.drop(ult, 0.8, 0.2);
  },

  // The Radiance — vast moth wings of light open behind her, orbs of light hang in the air... then her sword rain falls on the stone.
  'the-radiance': (s) => {
    emblem(s, drawMoth, { t: 0, w: 2.8, aspect: 0.75, px: 512, at: s.p(0, 0.55, -0.6), blend: 'add', pop: 0.32, ease: 'power2.out', hold: 0.5, drift: 1.08 });
    s.at(0.02, () => s.fx.light(s.p(0, 0.7, -0.3), { color: '#FFF4D6', intensity: 26, attack: 0.15, duration: 0.8, distance: 5 }));
    sfx(s, 0, 'mythic_wings', 0.3, 1.2);
    const orbM = glowMat(s, '#FFE6B0', { intensity: 2.6, fresnel: true });
    const orbs = s.fx.add(new THREE.Group());
    for (const [x, y] of [[-1.05, 0.6], [1.1, 0.45], [-0.9, -0.3]] as const) {
      const o = prop(s, new THREE.SphereGeometry(0.08, 16, 12), orbM.material, s.p(x, y, 0.2), orbs);
      popIn(s, o, 0.1, 0.2, 1, 'back.out(2)');
    }
    s.drop(orbs, 0.75, 0.15);
    // sword rain
    const swordG = shapeGeo([[0, 0.3], [0.025, 0.24], [0.022, -0.22], [0.06, -0.24], [0.06, -0.27], [0, -0.27], [-0.06, -0.27], [-0.06, -0.24], [-0.022, -0.22], [-0.025, 0.24]], 0.012);
    const swordM = glowMat(s, '#FFF4D6', { intensity: 2.8 });
    const rain = s.fx.add(new THREE.Group());
    const xs = [-0.95, -0.55, 0.6, 1.0, -0.2, 0.25];
    xs.forEach((x, i) => {
      const land = floorAt(s, x, 0.45 + (i % 2) * 0.15, 0.24);
      const from = land.clone().setY(land.y + 2.2);
      const sw = upright(s, from, rain);
      prop(s, swordG, swordM.material, undefined, sw).rotation.z = Math.PI;
      const t = 0.28 + i * 0.06;
      sw.visible = false;
      s.at(t, () => (sw.visible = true));
      s.tl.to(sw.position, { y: land.y, duration: 0.16, ease: 'power3.in' }, t);
      s.at(t + 0.16, () => {
        sparks(s, land.clone().setY(land.y - 0.22), { color: ['#FFFFFF', '#F28C28'], count: 6, speed: [1, 2.6] });
        if (i % 2 === 0) s.fx.shake(0.08);
      });
    });
    s.at(0.28, () => streaks(s, s.p(0, 1.6, 0.4), [0, -1, 0], { count: 10, spread: [1.2, 0.2, 0.3], color: ['#FFF4D6', '#FFFFFF'] }));
    sfx(s, 0.44, 'clash_hit', 0.3, 1.7);
    s.drop(rain, 0.95, 0.2);
  },

  // Rayquaza — the green sky-serpent coils up round the slab, yellow rings flashing along its body, and roars into the ozone: DELTA STREAM.
  rayquaza: (s) => {
    const pts: THREE.Vector3[] = [];
    const N = 40;
    for (let i = 0; i <= N; i++) {
      const u = i / N;
      const a = u * TAU * 1.6 - Math.PI / 2;
      const r = 0.85 - u * 0.2;
      pts.push(s.p(Math.cos(a) * r, -0.9 + u * 2.6, Math.sin(a) * r * 0.8));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const SEG = 96;
    const RAD = 8;
    const geo = new THREE.TubeGeometry(curve, SEG, 0.075, RAD, false);
    const body = prop(s, geo, solidMat(s, '#1F9A5A', { metal: 0.3, rough: 0.35, emissive: '#0A3A20', emissiveIntensity: 0.6 }));
    const total = geo.index ? geo.index.count : 0;
    geo.setDrawRange(0, 0);
    const head = s.fx.add(new THREE.Group());
    prop(s, new THREE.ConeGeometry(0.09, 0.24, 8), solidMat(s, '#1F9A5A', { metal: 0.3, rough: 0.35, emissive: '#0A3A20', emissiveIntensity: 0.6 }), undefined, head).rotation.x = Math.PI / 2;
    for (const sd of [-1, 1]) prop(s, new THREE.SphereGeometry(0.02, 8, 6), glowMat(s, '#F5C518', { intensity: 3 }).material, [sd * 0.05, 0.03, -0.02], head);
    const ringM = glowMat(s, '#F5C518', { intensity: 2.4 });
    const rings: THREE.Mesh[] = [];
    for (let i = 1; i <= 6; i++) {
      const u = i / 7;
      const r = prop(s, new THREE.TorusGeometry(0.08, 0.014, 6, 16), ringM.material, curve.getPointAt(u));
      r.lookAt(curve.getPointAt(Math.min(1, u + 0.01)));
      r.visible = false;
      rings.push(r);
    }
    const st = { u: 0 };
    const P = new THREE.Vector3();
    const T = new THREE.Vector3();
    s.tl.to(st, {
      u: 1,
      duration: 0.5,
      ease: 'power2.out',
      onUpdate: () => {
        const segs = Math.floor(st.u * SEG);
        geo.setDrawRange(0, Math.min(total, segs * RAD * 6));
        const u = Math.max(0.001, st.u);
        curve.getPointAt(u, P);
        curve.getTangentAt(u, T);
        head.position.copy(P);
        head.lookAt(P.clone().add(T));
        rings.forEach((r, i) => (r.visible = u > (i + 1) / 7));
      },
    }, 0);
    s.at(0, () => streaks(s, s.p(0, 0, 0), [0, 1, 0], { count: 16, spread: [1, 0.8, 0.4], color: ['#BFF5D6', '#FFFFFF'], speed: [4, 8] }));
    sfx(s, 0, 'card_whoosh', 0.4, 0.6);
    s.at(0.5, () => {
      s.fx.shockwave(head.position.clone(), { color: '#BFF5D6', radius: 1.4, duration: 0.45, facing: 'camera', thickness: 0.05, intensity: 2 });
      s.fx.shake(0.2);
      s.fx.light(head.position.clone(), { color: '#F5C518', intensity: 20, duration: 0.5, distance: 4 });
      burst(s, { count: 30, at: s.p(0, 0.2, 0), ring: { radius: [0.9, 1.1], axis: 'y' }, velocity: { dir: [0, 1, 0], cone: 0.2, speed: [1.5, 3], swirl: [2, 3] }, life: [0.4, 0.7], size: [0.015, 0.03], color: ['#BFF5D6', '#FFFFFF'], shape: 'spark', stretch: 0.05, intensity: [1.6, 2.4] });
    });
    sfx(s, 0.5, 'mythic_rumble', 0.35, 1.5);
    s.drop(body, 0.85, 0.2);
    s.drop(head, 0.85, 0.2);
    rings.forEach((r) => s.drop(r, 0.85, 0.2));
    word(s, 'DELTA STREAM', { t: 0.52, w: 1.3, where: 'below', fill: '#F5C518', stroke: '#0A3A20', halo: '#1F9A5A', hold: 0.4 });
  },

  // M. Bison — the Shadaloo skull flares in Psycho Power; then the Psycho Crusher: a spinning drill of purple fire rips across the frame. "YES! YES!"
  'm-bison': (s) => {
    emblem(s, drawShadaloo, { t: 0, w: 1.3, at: s.p(0, 1.2, -0.3), blend: 'add', pop: 0.2, ease: 'back.out(1.8)', hold: 0.5, color: '#E0B0FF' });
    s.at(0.02, () => s.fx.light(s.p(0, 0.7, -0.2), { color: '#8E24AA', intensity: 22, attack: 0.1, duration: 0.7, distance: 4 }));
    sfx(s, 0, 'vfx_shadow', 0.3, 1.1);
    const from = s.p(-2.2, -0.05, 0.45);
    const to = s.p(2.4, 0.15, 0.45);
    const drill = rig(s, from);
    const spin = s.fx.add(new THREE.Group(), drill);
    const coneG = new THREE.ConeGeometry(0.18, 0.55, 12, 1, true);
    coneG.rotateZ(-Math.PI / 2);
    prop(s, coneG, glowMat(s, '#B040FF', { intensity: 2.6, fresnel: true }).material, undefined, spin);
    const coreG = new THREE.ConeGeometry(0.09, 0.4, 10);
    coreG.rotateZ(-Math.PI / 2);
    prop(s, coreG, glowMat(s, '#F2D8FF', { intensity: 3 }).material, [0.04, 0, 0], spin);
    drill.visible = false;
    fly(s, drill, { from, to, t: 0.24, dur: 0.36, ease: 'power1.in', trail: { color: '#8E24AA', width: 0.3, length: 16, intensity: 1.8 } });
    s.tl.to(spin.rotation, { x: 40, duration: 0.36, ease: 'none' }, 0.24);
    for (let i = 0; i < 5; i++) {
      const u = (i + 1) / 6;
      s.at(0.24 + 0.36 * Math.pow(u, 0.6), () => {
        const p = from.clone().lerp(to, u);
        embers(s, p, { color: ['#B040FF', '#E0B0FF', '#FFFFFF'], count: 10, spread: 0.15, rise: [0.3, 1.2] });
      });
    }
    s.at(0.36, () => {
      s.fx.shake(0.18);
      s.fx.light(s.p(0, 0, 0.5), { color: '#B040FF', intensity: 26, duration: 0.4, distance: 4 });
    });
    sfx(s, 0.24, 'vfx_flame', 0.35, 0.8);
    s.drop(drill, 0.62, 0.04);
    word(s, 'YES! YES!', { t: 0.5, w: 1.2, where: 'below', fill: '#FFFFFF', stroke: '#C62828', halo: '#8E24AA', skew: -0.15, hold: 0.42 });
  },

  // Zelda — the three golden triangles fly together into the Triforce, Wisdom blazing brightest; then she looses a Light Arrow.
  'principessa-zelda': (s) => {
    const gold = solidMat(s, '#E6C34A', { metal: 0.95, rough: 0.18, emissive: '#7A5A10', emissiveIntensity: 0.9 });
    const triG = shapeGeo([[0, 0.17], [0.196, -0.17], [-0.196, -0.17]], 0.03, 0.006);
    const apex = s.p(0, 1.02, 0.1);
    const tri = rig(s, apex);
    const homes: [number, number][] = [[0, 0.17], [-0.2, -0.17], [0.2, -0.17]];
    const starts: [number, number][] = [[0, 1.2], [-1.4, -0.5], [1.4, -0.5]];
    homes.forEach(([hx, hy], i) => {
      const m = prop(s, triG, gold, undefined, tri);
      const [sx, sy] = starts[i]!;
      s.tl.fromTo(m.position, { x: sx, y: sy, z: 0 }, { x: hx, y: hy, z: 0, duration: 0.3, ease: 'power3.out', immediateRender: true }, 0.02 + i * 0.04);
      s.tl.fromTo(m.rotation, { y: TAU }, { y: 0, duration: 0.3, ease: 'power3.out', immediateRender: true }, 0.02 + i * 0.04);
    });
    tri.scale.setScalar(0.9);
    s.at(0.38, () => {
      glint(s, apex, { color: '#FFF4C0', size: 0.6 });
      s.fx.light(apex, { color: '#E6C34A', intensity: 26, duration: 0.6, distance: 4 });
      // Wisdom: the lower-right piece
      s.fx.light(apex.clone().addScaledVector(s.right, 0.18).addScaledVector(s.up, -0.15).addScaledVector(s.toCam, 0.2), { color: '#9EC0FF', intensity: 16, duration: 0.6, distance: 1.5 });
      motes(s, apex, { color: ['#FFF4C0', '#E6C34A'], count: 18, spread: 0.3, speed: [0.2, 0.6] });
    });
    s.tl.to(gold, { emissiveIntensity: 2.4, duration: 0.1, yoyo: true, repeat: 1 }, 0.38);
    sfx(s, 0.38, 'rarity_epic', 0.3, 1.2);
    s.drop(tri, 0.95, 0.2);
    // Light Arrow
    const bow = s.p(-0.85, -0.25, 0.35);
    const arrow = rig(s, bow);
    const shaftG = new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6);
    shaftG.rotateZ(Math.PI / 2);
    prop(s, shaftG, glowMat(s, '#FFF4D0', { intensity: 3 }).material, undefined, arrow);
    const hd = prop(s, new THREE.ConeGeometry(0.035, 0.1, 4), glowMat(s, '#FFFFFF', { intensity: 3.4 }).material, [0.29, 0, 0], arrow);
    hd.rotation.z = -Math.PI / 2;
    arrow.visible = false;
    fly(s, arrow, { from: bow, to: s.p(2.6, 0.2, 0.45), t: 0.5, dur: 0.22, ease: 'power1.in', trail: { color: '#FFE89A', width: 0.08, length: 16, intensity: 2 } });
    s.at(0.5, () => {
      s.fx.flash('#FFF4D0', 0.16, 0.2);
      sparks(s, bow, { color: ['#FFFFFF', '#E6C34A'], count: 14, dir: s.right, cone: 0.8, speed: [2, 4] });
      s.fx.light(bow, { color: '#FFF4D0', intensity: 22, duration: 0.4, distance: 3 });
    });
    sfx(s, 0.5, 'mythic_laser', 0.3, 1.7);
    s.drop(arrow, 0.74, 0.04);
  },

  // Sinestro — his yellow ring flares on his fist and fear takes shape: a crown of yellow construct spikes bursts round the slab under the Sinestro Corps sigil.
  sinestro: (s) => {
    const fist = s.p(0.8, -0.25, 0.3);
    const ring = rig(s, fist);
    prop(s, new THREE.TorusGeometry(0.06, 0.016, 10, 28), solidMat(s, '#F5C400', { metal: 0.8, rough: 0.2, emissive: '#C89A00', emissiveIntensity: 1.3 }), undefined, ring);
    prop(s, new THREE.BoxGeometry(0.05, 0.045, 0.03), glowMat(s, '#FFF07A', { intensity: 2.8 }).material, [0, 0.075, 0], ring);
    popIn(s, ring, 0, 0.14, 2, 'back.out(2.4)');
    s.at(0.1, () => {
      glint(s, fist, { color: '#FFF07A', size: 0.4 });
      s.fx.light(fist, { color: '#F5C400', intensity: 22, duration: 0.5, distance: 3 });
    });
    sfx(s, 0.08, 'synergy_link', 0.3, 0.8);
    s.drop(ring, 0.6, 0.15);
    // the construct: spikes erupt from the stone round the slab
    const spikeM = glowMat(s, '#F5C400', { intensity: 2.4, fresnel: true });
    const crown = s.fx.add(new THREE.Group());
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = Math.PI + (i / (n - 1)) * Math.PI;
      const base = floorAt(s, Math.cos(a) * 1.0, -Math.sin(a) * 0.55 + 0.1, 0);
      const h = 0.5 + (i % 2) * 0.35;
      const sp = prop(s, new THREE.ConeGeometry(0.07, h, 5), spikeM.material, base.clone().setY(base.y + h / 2), crown);
      sp.rotation.z = Math.cos(a) * -0.25;
      const t = 0.22 + Math.abs(i - (n - 1) / 2) * 0.025;
      sp.scale.set(1, 0.001, 1);
      s.tl.to(sp.scale, { y: 1, duration: 0.1, ease: 'back.out(3)' }, t);
    }
    s.at(0.22, () => {
      s.fx.shake(0.18);
      s.fx.shock(s.disc, { strength: 0.03, radius: 0.4, duration: 0.4 });
      s.fx.light(s.p(0, -0.4, 0.4), { color: '#F5C400', intensity: 22, duration: 0.6, distance: 4 });
    });
    sfx(s, 0.22, 'clash_crack', 0.35, 0.9);
    s.drop(crown, 0.82, 0.2);
    emblem(s, drawSinestro, { t: 0.3, w: 1.15, at: s.p(0, 0.8, -0.5), blend: 'add', pop: 0.16, ease: 'back.out(2)', hold: 0.45, color: '#FFE14A' });
    word(s, 'PAURA.', { t: 0.36, w: 0.95, where: 'below', fill: '#FFE14A', stroke: '#4A0A2A', halo: '#8E2457', hold: 0.4 });
  },

  // General Zod — the House of Zod crest burns behind him, his eyes ignite and heat vision scores the stone: "INGINOCCHIATI DAVANTI A ZOD!"
  'generale-zod': (s) => {
    emblem(s, drawZod, { t: 0, w: 1.2, at: s.p(0, 0.75, -0.5), blend: 'alpha', pop: 0.22, ease: 'back.out(1.6)', hold: 0.55 });
    sfx(s, 0, 'vfx_aura', 0.25, 0.8);
    const eyes = [s.p(-0.07, 0.35, 0.3), s.p(0.07, 0.35, 0.3)];
    const eyeM = glowMat(s, '#FF3A2A', { intensity: 3.2 });
    const eg = s.fx.add(new THREE.Group());
    for (const e of eyes) popIn(s, prop(s, new THREE.SphereGeometry(0.03, 10, 8), eyeM.material, e, eg), 0.16, 0.1, 1.3);
    s.at(0.16, () => s.fx.light(eyes[0]!, { color: '#FF3A2A', intensity: 14, attack: 0.08, duration: 0.6, distance: 2 }));
    // heat vision sweeping across the stone
    const sweep = [floorAt(s, -0.9, 0.7, 0.01), floorAt(s, 0.95, 0.55, 0.01)];
    const st = { u: 0 };
    const P = new THREE.Vector3();
    s.at(0.3, () => {
      for (const e of eyes) s.fx.beam(e, sweep[0]!, { color: '#FF2A1A', width: 0.035, duration: 0.05, intensity: 3.4 });
    });
    for (let i = 0; i < 6; i++) {
      const u = i / 5;
      s.at(0.3 + u * 0.3, () => {
        P.copy(sweep[0]!).lerp(sweep[1]!, u);
        for (const e of eyes) s.fx.beam(e, P, { color: '#FF2A1A', width: 0.035, duration: 0.09, intensity: 3.4 });
        s.fx.crack(P.clone(), { color: '#FF5A1F', radius: 0.22, duration: 0.6, intensity: 1.6 });
        sparks(s, P, { color: ['#FFD08A', '#FF5A1F'], count: 6, speed: [1, 2.5] });
        smoke(s, P, { color: ['#5A504A', '#3A3430'], count: 2, spread: 0.05, size: [0.08, 0.14] });
      });
    }
    void st;
    s.at(0.3, () => {
      s.fx.shake(0.16);
      s.fx.light(s.p(0, -0.6, 0.5), { color: '#FF3A2A', intensity: 20, duration: 0.6, distance: 3 });
    });
    sfx(s, 0.3, 'mythic_laser', 0.35, 0.8);
    s.drop(eg, 0.7, 0.12);
    word(s, 'INGINOCCHIATI DAVANTI A ZOD!', { t: 0.52, w: 1.9, where: 'below', fill: '#E8E8EE', stroke: '#1C1F26', halo: '#C62828', hold: 0.45 });
  },
};

export default SET;
