import * as THREE from 'three/webgpu';
import { toVec3, type Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  emblem,
  flakes,
  glint,
  glow,
  glowMat,
  motes,
  popIn,
  prop,
  radial,
  shapeGeo,
  smoke,
  solidMat,
  sparks,
  sprite,
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — delta 2026-12-08, archetype "glitch" (see ../kit.ts for the contract).
 *
 * GLITCH fires `sig` at its LOCK (0.66: the channels register, registration brackets snap in, the slab sheds pixels,
 * a scan line steps down the face). So none of these add brackets, scan lines or RGB ghosts of the slab: each brings
 * the character's own object, power, gesture or gag around the slab — a little "corrupted" in timing where it fits.
 */

const TAU = Math.PI * 2;
type P2 = readonly [number, number];

/* ── local helpers ──────────────────────────────────────────────────────── */

/** Camera-facing group at `at` (local x = screen right, y = screen up, z = toward the camera). */
function rig(s: Sig, at: Vec3In, parent?: THREE.Object3D): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  toVec3(at, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** Upright group standing at `at` (world up), its local +z turned toward the camera on the horizontal plane. */
function upright(s: Sig, at: Vec3In): THREE.Group {
  const g = s.fx.add(new THREE.Group());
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

/** Text with a chromatic (RGB-split) offset: the glitch look for lettering. */
function splitText(c: CanvasRenderingContext2D, str: string, o: { x: number; y: number; size: number; fill: string; a: string; b: string; off: number; font?: string; weight?: number }): void {
  c.save();
  c.globalCompositeOperation = 'lighter';
  text(c, str, { x: o.x - o.off, y: o.y, size: o.size, font: o.font ?? 'mono', weight: o.weight ?? 800, fill: o.a });
  text(c, str, { x: o.x + o.off, y: o.y, size: o.size, font: o.font ?? 'mono', weight: o.weight ?? 800, fill: o.b });
  c.restore();
  text(c, str, { x: o.x, y: o.y, size: o.size, font: o.font ?? 'mono', weight: o.weight ?? 800, fill: o.fill });
}

/** Snap a value to steps (quantised, "corrupted" motion). */
const STEPS = (n: number) => `steps(${n})`;

/* ── shapes (world units) ───────────────────────────────────────────────── */

/** Agent Smith's narrow rectangular shades (two lenses + bridge). */
const SMITH_SHADES: P2[] = [
  [-0.2, 0.035], [-0.02, 0.035], [0, 0.022], [0.02, 0.035], [0.2, 0.035], [0.2, -0.03], [0.04, -0.03], [0.02, 0.0],
  [-0.02, 0.0], [-0.04, -0.03], [-0.2, -0.03],
];

/** T-1000's arm-blade (a long stabbing spike, base at y = 0). */
const BLADE: P2[] = [[-0.05, 0], [0.05, 0], [0.035, 0.45], [0, 0.72], [-0.035, 0.45]];

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** Shigaraki's five-finger print of Decay (seen from above, lying on the disc). */
const drawDecayHand: Draw = (c, w, h) => {
  const skin = '#C9D2DA';
  const edge = '#5E6E7C';
  c.save();
  c.translate(w / 2, h * 0.6);
  glow(c, '#A3121E', w * 0.05, () => {
    c.fillStyle = skin;
    c.beginPath();
    c.ellipse(0, 0, w * 0.17, h * 0.15, 0, 0, TAU);
    c.fill();
    const fingers: [number, number, number][] = [
      [-0.62, 0.2, 0.11],
      [-0.22, 0.27, 0.12],
      [0.05, 0.29, 0.12],
      [0.3, 0.26, 0.11],
      [-1.25, 0.16, 0.1],
    ];
    for (const [a, len, wd] of fingers) {
      c.save();
      c.rotate(a + (a < -1 ? 0 : 0.0));
      rrect(c, -w * wd * 0.35, -h * (0.12 + len), w * wd * 0.7, h * len, w * 0.04);
      c.fill();
      c.restore();
    }
  });
  // decay cracks over the skin
  c.strokeStyle = '#A3121E';
  c.lineWidth = w * 0.008;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU;
    c.beginPath();
    c.moveTo(0, 0);
    c.lineTo(Math.cos(a) * w * 0.08, Math.sin(a) * h * 0.06);
    c.lineTo(Math.cos(a + 0.3) * w * 0.14, Math.sin(a + 0.3) * h * 0.12);
    c.stroke();
  }
  c.strokeStyle = edge;
  c.lineWidth = w * 0.006;
  c.beginPath();
  c.ellipse(0, 0, w * 0.17, h * 0.15, 0, 0, TAU);
  c.stroke();
  c.restore();
};

/** Kurisu's paper: a holographic brain scan, memories as a data stream. */
const drawBrain: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h * 0.45;
  glow(c, '#FF8A70', w * 0.04, () => {
    c.strokeStyle = '#FFD2C4';
    c.lineWidth = w * 0.014;
    // two hemispheres
    for (const sd of [-1, 1]) {
      c.beginPath();
      c.ellipse(cx + sd * w * 0.13, cy, w * 0.17, h * 0.24, 0, 0, TAU);
      c.stroke();
    }
    // gyri
    c.lineWidth = w * 0.008;
    for (let i = 0; i < 6; i++) {
      const y = cy - h * 0.16 + i * h * 0.065;
      c.beginPath();
      for (let x = -0.26; x <= 0.26; x += 0.02) {
        const yy = y + Math.sin(x * 40 + i) * h * 0.015;
        if (x === -0.26) c.moveTo(cx + x * w, yy);
        else c.lineTo(cx + x * w, yy);
      }
      c.stroke();
    }
  });
  // neuron nodes
  c.fillStyle = '#FFFFFF';
  for (let i = 0; i < 9; i++) {
    const a = i * 2.3;
    c.beginPath();
    c.arc(cx + Math.cos(a) * w * 0.2, cy + Math.sin(a) * h * 0.15, w * 0.012, 0, TAU);
    c.fill();
  }
  text(c, 'TIME LEAP · −48h', { x: cx, y: h * 0.86, size: h * 0.075, font: 'mono', weight: 700, fill: '#FFE6DC' });
};

/** Hyperion's "H" mark, as a yellow hologram. */
const drawHyperion: Draw = (c, w, h) => {
  glow(c, '#F2B705', w * 0.05, () => {
    c.fillStyle = 'rgba(242,183,5,0.9)';
    const bw = w * 0.14;
    c.fillRect(w * 0.24, h * 0.18, bw, h * 0.64);
    c.fillRect(w * 0.62, h * 0.18, bw, h * 0.64);
    c.beginPath();
    c.moveTo(w * 0.24 + bw, h * 0.44);
    c.lineTo(w * 0.62, h * 0.38);
    c.lineTo(w * 0.62, h * 0.54);
    c.lineTo(w * 0.24 + bw, h * 0.6);
    c.closePath();
    c.fill();
  });
  // hologram scan rows
  c.fillStyle = 'rgba(0,0,0,0.35)';
  for (let y = 0; y < h; y += h / 32) c.fillRect(0, y, w, h / 96);
  text(c, 'HYPERION', { x: w / 2, y: h * 0.92, size: h * 0.09, font: 'display', weight: 700, fill: '#FFE9A0' });
};

/** Butt Stallion: a pony carved from one big diamond. */
const drawPony: Draw = (c, w, h) => {
  const P: [number, number][] = [
    [0.18, 0.4], [0.26, 0.22], [0.3, 0.1], [0.36, 0.2], [0.4, 0.3], [0.72, 0.36], [0.82, 0.3], [0.92, 0.36],
    [0.84, 0.46], [0.8, 0.62], [0.82, 0.9], [0.74, 0.9], [0.7, 0.64], [0.44, 0.64], [0.36, 0.9], [0.28, 0.9],
    [0.32, 0.6], [0.26, 0.48], [0.12, 0.5], [0.08, 0.44],
  ];
  c.beginPath();
  P.forEach(([x, y], i) => (i ? c.lineTo(x * w, y * h) : c.moveTo(x * w, y * h)));
  c.closePath();
  const g = c.createLinearGradient(0, 0, w, h);
  g.addColorStop(0, '#FFFFFF');
  g.addColorStop(0.4, '#BFEFFF');
  g.addColorStop(0.7, '#F3D9FF');
  g.addColorStop(1, '#9FD8FF');
  glow(c, '#DFF6FF', w * 0.05, () => {
    c.fillStyle = g;
    c.fill();
  });
  c.save();
  c.clip();
  // diamond facets
  c.strokeStyle = 'rgba(255,255,255,0.9)';
  c.lineWidth = w * 0.006;
  const F: [number, number, number, number][] = [
    [0.3, 0.1, 0.5, 0.64], [0.4, 0.3, 0.28, 0.9], [0.72, 0.36, 0.44, 0.64], [0.72, 0.36, 0.82, 0.9], [0.18, 0.4, 0.6, 0.36],
    [0.5, 0.33, 0.74, 0.9], [0.84, 0.46, 0.6, 0.64],
  ];
  for (const [x0, y0, x1, y1] of F) {
    c.beginPath();
    c.moveTo(x0 * w, y0 * h);
    c.lineTo(x1 * w, y1 * h);
    c.stroke();
  }
  c.restore();
  c.fillStyle = '#2A3A5A';
  c.beginPath();
  c.arc(w * 0.22, h * 0.36, w * 0.012, 0, TAU);
  c.fill();
};

/** Giygas: the swirling red face of the unknowable (concentric warped rings, hollow eyes). */
const drawGiygas =
  (rng: () => number): Draw =>
  (c, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    for (let r = w * 0.5; r > w * 0.02; r -= w * 0.024) {
      const k = r / (w * 0.5);
      c.beginPath();
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * TAU;
        const wob = 1 + 0.12 * Math.sin(a * 3 + k * 9) + 0.05 * Math.sin(a * 7 - k * 13 + rng());
        const x = cx + Math.cos(a + k * 2.2) * r * wob;
        const y = cy + Math.sin(a + k * 2.2) * r * wob * 0.92;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.closePath();
      c.strokeStyle = `rgba(${Math.round(200 + 55 * (1 - k))},${Math.round(16 + 40 * (1 - k))},${Math.round(46 * (1 - k))},${0.25 + 0.55 * k})`;
      c.lineWidth = w * 0.012;
      c.stroke();
    }
    // the hint of a face in the static
    c.fillStyle = 'rgba(10,0,2,0.85)';
    for (const sd of [-1, 1]) {
      c.beginPath();
      c.ellipse(cx + sd * w * 0.13, cy - h * 0.06, w * 0.05, h * 0.09, sd * 0.3, 0, TAU);
      c.fill();
    }
    c.beginPath();
    c.ellipse(cx, cy + h * 0.15, w * 0.1, h * 0.05, 0, 0, TAU);
    c.fill();
    // fade the square edge out
    const g = c.createRadialGradient(cx, cy, w * 0.3, cx, cy, w * 0.5);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(0,0,0,1)');
    c.globalCompositeOperation = 'destination-out';
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
    c.globalCompositeOperation = 'source-over';
  };

/** An EarthBound battle text window. */
const drawEBText =
  (lines: readonly string[]): Draw =>
  (c, w, h) => {
    rrect(c, w * 0.02, h * 0.06, w * 0.96, h * 0.88, h * 0.12);
    c.fillStyle = '#0A0A0A';
    c.fill();
    c.lineWidth = h * 0.06;
    c.strokeStyle = '#F4F4F4';
    c.stroke();
    lines.forEach((ln, i) => {
      text(c, ln, { x: w * 0.07, y: h * (0.34 + i * 0.3), size: h * 0.22, font: 'mono', weight: 700, fill: '#F4F4F4', align: 'left', maxWidth: w * 0.88 });
    });
  };

/** Half-Life closed captions. */
const drawCaption: Draw = (c, w, h) => {
  rrect(c, w * 0.02, h * 0.1, w * 0.96, h * 0.8, h * 0.1);
  c.fillStyle = 'rgba(10,12,16,0.82)';
  c.fill();
  text(c, 'Rise and shine, Mr. Freeman.', { x: w / 2, y: h * 0.38, size: h * 0.26, font: 'syne', weight: 700, fill: '#E9E3B5' });
  text(c, 'Rise and... shine.', { x: w / 2, y: h * 0.7, size: h * 0.18, font: 'syne', weight: 600, italic: true, fill: '#C9E36A' });
};

/** Herobrine: two glowing white pixel eyes. */
const drawEyes: Draw = (c, w, h) => {
  for (const x of [0.2, 0.6]) {
    glow(c, '#FFFFFF', w * 0.06, () => {
      c.fillStyle = '#FFFFFF';
      c.fillRect(w * x, h * 0.35, w * 0.2, h * 0.3);
    });
  }
};

/** The changelog line every Minecraft update keeps repeating. */
const drawChangelog: Draw = (c, w, h) => {
  c.fillStyle = 'rgba(16,18,20,0.8)';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#5BBF3E';
  c.fillRect(0, 0, w * 0.012, h);
  text(c, '- Removed Herobrine', { x: w * 0.05, y: h * 0.5, size: h * 0.46, font: 'mono', weight: 700, fill: '#F5F5F5', align: 'left' });
};

/** A portal splash on a surface: oval rim with a soft inner glow. */
const drawPortal =
  (col: string): Draw =>
  (c, w, h) => {
    const g = c.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w * 0.48);
    g.addColorStop(0, 'rgba(255,255,255,0.15)');
    g.addColorStop(0.7, col + '66');
    g.addColorStop(0.86, col);
    g.addColorStop(0.92, '#FFFFFF');
    g.addColorStop(1, col + '00');
    c.fillStyle = g;
    c.beginPath();
    c.ellipse(w / 2, h / 2, w * 0.48, h * 0.48, 0, 0, TAU);
    c.fill();
  };

/** Harvey Dent's coin face: clean, or burned and gouged. */
const drawCoinFace =
  (scarred: boolean): Draw =>
  (c, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    radial(c, cx, cy, w * 0.5, [
      [0, scarred ? '#9A948A' : '#F4F2EC'],
      [0.85, scarred ? '#6E685E' : '#C9CCD2'],
      [1, scarred ? '#3A3630' : '#8A8E96'],
    ]);
    c.strokeStyle = scarred ? '#2A2620' : '#7A7E86';
    c.lineWidth = w * 0.02;
    c.beginPath();
    c.arc(cx, cy, w * 0.4, 0, TAU);
    c.stroke();
    // a profile bust
    c.fillStyle = scarred ? '#4A443C' : '#A8ACB4';
    c.beginPath();
    c.ellipse(cx, cy - h * 0.04, w * 0.14, h * 0.17, 0, 0, TAU);
    c.fill();
    c.fillRect(cx - w * 0.1, cy + h * 0.1, w * 0.2, h * 0.12);
    if (scarred) {
      c.strokeStyle = '#1A1612';
      c.lineWidth = w * 0.018;
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        const x = cx - w * 0.25 + i * w * 0.09;
        c.moveTo(x, cy - h * 0.3);
        c.lineTo(x + w * 0.12, cy + h * 0.3);
        c.stroke();
      }
    }
  };

/** Miguel's wrist-comm hologram: the canon web (nodes and threads). */
const drawCanonWeb =
  (rng: () => number): Draw =>
  (c, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    c.strokeStyle = 'rgba(80,170,255,0.75)';
    c.lineWidth = w * 0.005;
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(cx + Math.cos(a) * w * 0.46, cy + Math.sin(a) * h * 0.46);
      c.stroke();
    }
    for (let r = 0.1; r < 0.5; r += 0.09) {
      c.beginPath();
      for (let i = 0; i <= 6; i++) {
        const a = (i / 6) * TAU;
        const x = cx + Math.cos(a) * w * r;
        const y = cy + Math.sin(a) * h * r;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
    }
    // canon events: red nodes on the threads
    for (let i = 0; i < 14; i++) {
      const a = Math.floor(rng() * 6) * (TAU / 6);
      const r = 0.1 + Math.floor(rng() * 5) * 0.09;
      const x = cx + Math.cos(a) * w * r;
      const y = cy + Math.sin(a) * h * r;
      glow(c, '#E53935', w * 0.03, () => {
        c.fillStyle = i % 4 ? '#FF5A5A' : '#FFFFFF';
        c.beginPath();
        c.arc(x, y, w * 0.014, 0, TAU);
        c.fill();
      });
    }
    text(c, 'CANON EVENT', { x: cx, y: h * 0.94, size: h * 0.06, font: 'mono', weight: 800, fill: '#FF6A6A' });
  };

/** The T-1000's wagging index finger, in chrome. */
const drawFinger: Draw = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#6E7680');
  g.addColorStop(0.45, '#F4F7FA');
  g.addColorStop(0.6, '#AEB6C0');
  g.addColorStop(1, '#4A525C');
  c.fillStyle = g;
  rrect(c, w * 0.4, h * 0.06, w * 0.2, h * 0.5, w * 0.1);
  c.fill();
  rrect(c, w * 0.22, h * 0.48, w * 0.56, h * 0.46, w * 0.14);
  c.fill();
  c.strokeStyle = '#2A3038';
  c.lineWidth = w * 0.02;
  c.beginPath();
  c.moveTo(w * 0.3, h * 0.66);
  c.lineTo(w * 0.7, h * 0.66);
  c.moveTo(w * 0.3, h * 0.8);
  c.lineTo(w * 0.7, h * 0.8);
  c.stroke();
};

/** A column of falling green glyphs (bright head at the bottom). */
const drawRain =
  (rng: () => number): Draw =>
  (c, w, h) => {
    const glyphs = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉ012345789Z:.=*+-<>';
    const n = 16;
    const cell = h / n;
    for (let i = 0; i < n; i++) {
      const k = i / (n - 1);
      const ch = glyphs[Math.floor(rng() * glyphs.length)]!;
      const head = i === n - 1;
      c.save();
      c.translate(w / 2, cell * (i + 0.5));
      c.scale(-1, 1);
      text(c, ch, { x: 0, y: 0, size: cell * 0.85, font: 'cjk', weight: 700, fill: head ? '#E8FFF0' : `rgba(0,230,118,${0.15 + 0.85 * k})` });
      c.restore();
    }
  };

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // Kurisu — her own paper, live: a holographic brain scan flickers up and squeezes into a Time Leap packet... "AND DON'T CALL ME CHRISTINA!"
  'kurisu-makise': (s) => {
    const at = s.p(-0.98, 0.25, 0.12);
    const brain = sprite(s, { w: 0.9, at, blend: 'add', opacity: 0, draw: drawBrain });
    // quantised flicker on
    s.tl.to(brain.mat, { opacity: 1, duration: 0.12, ease: STEPS(4) }, 0);
    s.tl.fromTo(brain.obj.scale, { x: 1.15, y: 0.2, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.12, ease: STEPS(3), immediateRender: false }, 0);
    s.at(0.02, () => s.fx.light(at, { color: '#FF8A70', intensity: 10, duration: 0.5, distance: 2.5 }));
    sfx(s, 0, 'vfx_glitch', 0.3, 1.3);
    // compressed into a packet that zips into the slab
    s.tl.to(brain.obj.scale, { x: 0.08, y: 0.08, z: 0.08, duration: 0.18, ease: 'power3.in' }, 0.42);
    s.tl.to(brain.obj.position, { x: s.center.x, y: s.center.y, z: s.center.z, duration: 0.18, ease: 'power3.in' }, 0.42);
    s.at(0.6, () => {
      glint(s, s.p(0, 0.1, 0.1), { color: '#FFD2C4', size: 0.32 });
      sparks(s, s.p(0, 0.1, 0.1), { color: ['#FFFFFF', '#FF8A70'], count: 10, speed: [1, 2.5] });
    });
    sfx(s, 0.58, 'stat_tick', 0.4, 1.6);
    s.drop(brain.obj, 0.6, 0.04);
    word(s, 'NON CHIAMARMI CHRISTINA!', { t: 0.64, w: 1.55, where: 'below', fill: '#FFFFFF', stroke: '#3A1A12', halo: '#B84A35', skew: -0.1, hold: 0.42 });
  },

  // Herobrine — fog thickens off to one side, two white eyes open in it, blink... and are gone. The changelog insists he was removed.
  herobrine: (s) => {
    const at = s.p(-1.15, 0.45, -0.35);
    smoke(s, at, { color: ['#2A2E33', '#3A4046'], count: 12, spread: 0.35, size: [0.3, 0.5], rise: [0.05, 0.2], opacity: [0.35, 0.5], life: [0.9, 1.2] });
    const eyes = sprite(s, { w: 0.6, aspect: 0.32, at: s.p(-1.15, 0.5, -0.1), blend: 'add', opacity: 0, draw: drawEyes });
    s.tl.to(eyes.mat, { opacity: 1, duration: 0.14, ease: 'power2.in' }, 0.12);
    // one blink
    s.tl.to(eyes.mesh.scale, { y: 0.08, duration: 0.04, yoyo: true, repeat: 1, ease: STEPS(2) }, 0.44);
    s.at(0.14, () => s.fx.light(s.p(-1.15, 0.5, 0), { color: '#F5F5F5', intensity: 5, duration: 0.5, distance: 1.6 }));
    sfx(s, 0.12, 'vfx_stealth', 0.3, 0.6);
    // gone between two frames
    s.at(0.66, () => {
      eyes.obj.visible = false;
      motes(s, s.p(-1.15, 0.5, -0.1), { color: ['#FFFFFF', '#2FA7A0'], count: 8, spread: 0.12, shape: 'square', speed: [0.2, 0.6], life: [0.3, 0.5] });
    });
    s.drop(eyes.obj, 0.7, 0.02);
    emblem(s, drawChangelog, { t: 0.7, w: 1.7, aspect: 0.14, px: 512, at: s.p(-0.55, -1.02, 0.25), blend: 'alpha', pop: 0.06, hold: 0.4, ease: STEPS(3) });
    sfx(s, 0.7, 'ui_click', 0.35, 1.4);
  },

  // Chell — the Aperture handheld portal device: one shot opens blue on the stone, the tip flips to orange and the second shot opens on the far side.
  chell: (s) => {
    const gun = rig(s, s.p(0.95, -0.28, 0.35));
    const hold = s.fx.add(new THREE.Group(), gun);
    hold.rotation.z = 0.22;
    hold.scale.setScalar(1.5);
    const white = solidMat(s, '#EEF0F2', { metal: 0.15, rough: 0.25 });
    const black = solidMat(s, '#1C1E22', { metal: 0.4, rough: 0.4 });
    const body = new THREE.CapsuleGeometry(0.06, 0.18, 6, 14);
    body.rotateZ(Math.PI / 2);
    prop(s, body, white, [0.04, 0, 0], hold);
    prop(s, new THREE.CylinderGeometry(0.05, 0.065, 0.08, 14).rotateZ(Math.PI / 2), black, [-0.1, 0, 0], hold);
    const prongGeo = new THREE.BoxGeometry(0.12, 0.012, 0.012);
    for (const a of [0.5, -0.5, 2.6]) {
      const p = prop(s, prongGeo, black, [-0.19, Math.sin(a) * 0.035, Math.cos(a) * 0.035], hold);
      p.rotation.z = Math.sin(a) * 0.25;
    }
    const tipM = glowMat(s, '#2A8CFF', { intensity: 3 });
    prop(s, new THREE.SphereGeometry(0.03, 12, 8), tipM.material, [-0.2, 0, 0], hold);
    popIn(s, gun, 0, 0.12);
    const muzzle = s.p(0.6, -0.2, 0.35);
    const shoot = (t: number, col: string, to: THREE.Vector3, onFloor: boolean) => {
      s.at(t, () => {
        s.fx.beam(muzzle, to, { color: col, width: 0.03, duration: 0.14, intensity: 3, attack: 0.02 });
        s.fx.light(muzzle, { color: col, intensity: 12, duration: 0.25, distance: 2 });
        sparks(s, to, { color: [col, '#FFFFFF'], count: 10, speed: [1, 2.5] });
      });
      const p = sprite(s, { w: onFloor ? 0.8 : 0.6, aspect: onFloor ? 0.5 : 1.6, at: to, blend: 'add', opacity: 0, floor: onFloor, billboard: !onFloor, draw: drawPortal(col) });
      s.tl.to(p.mat, { opacity: 1, duration: 0.04 }, t + 0.1);
      s.tl.fromTo(p.obj.scale, { x: 0.1, y: 0.1, z: 0.1 }, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(2.2)', immediateRender: false }, t + 0.1);
      s.drop(p.obj, 0.95, 0.2);
      sfx(s, t, 'mythic_portal', 0.3, onFloor ? 1.6 : 1.4);
    };
    shoot(0.12, '#2A8CFF', floorAt(s, -0.95, 0.45, 0.015), true);
    s.tl.set(tipM.color.value, { r: 1, g: 0.48, b: 0.12 }, 0.4);
    s.tl.to(hold.rotation, { z: 0.5, duration: 0.05, yoyo: true, repeat: 1 }, 0.12);
    s.tl.to(hold.rotation, { z: 0.5, duration: 0.05, yoyo: true, repeat: 1 }, 0.46);
    shoot(0.46, '#F07A1E', s.p(-1.3, 0.55, -0.6), false);
    s.drop(gun, 0.92, 0.18);
  },

  // Two-Face — the scarred silver dollar: flipped high, it spins, and lands on the disc. The face decides.
  'due-facce': (s) => {
    const coin = s.fx.add(new THREE.Group());
    const R = 0.22;
    prop(s, new THREE.CylinderGeometry(R, R, 0.022, 36), solidMat(s, '#C9CCD2', { metal: 0.95, rough: 0.18 }), undefined, coin);
    const face = (scarred: boolean, y: number, flip: boolean) => {
      const tex = sprite(s, { w: R * 2, draw: drawCoinFace(scarred), blend: 'alpha', billboard: false }).mesh;
      coin.add(tex);
      tex.position.set(0, y, 0);
      tex.rotation.set(flip ? Math.PI / 2 : -Math.PI / 2, 0, 0);
    };
    face(false, 0.012, false);
    face(true, -0.012, true);
    const top = s.rng() < 0.5;
    const from = s.p(0.62, -0.5, 0.4);
    const apex = s.p(0.75, 1.15, 0.4);
    const land = floorAt(s, 0.78, 0.5, 0.012);
    coin.position.copy(from);
    coin.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
    popIn(s, coin, 0, 0.06);
    sfx(s, 0.02, 'mythic_coin', 0.45, 1.5);
    s.tl.to(coin.position, { x: apex.x, y: apex.y, z: apex.z, duration: 0.3, ease: 'power2.out' }, 0.02);
    s.tl.to(coin.position, { x: land.x, y: land.y, z: land.z, duration: 0.26, ease: 'power2.in' }, 0.32);
    // tumble: an even number of half-turns lands clean face up, odd the scar
    const turns = (top ? 8 : 9) * Math.PI;
    s.tl.fromTo(coin.rotation, { x: 0.3 }, { x: turns, duration: 0.56, ease: 'power1.out', immediateRender: false }, 0.02);
    s.at(0.32, () => glint(s, apex, { color: '#FFFFFF', size: 0.3 }));
    s.at(0.58, () => {
      sparks(s, land, { color: ['#FFFFFF', '#C9CCD2'], count: 8, speed: [0.8, 2], gravity: 8 });
      s.fx.light(land, { color: top ? '#E9E4D8' : '#8E5EC4', intensity: 10, duration: 0.4, distance: 2 });
    });
    sfx(s, 0.58, 'card_place', 0.35, 1.9);
    // the little wobble of a coin settling
    s.tl.to(coin.rotation, { z: 0.12, duration: 0.05, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.58);
    word(s, top ? 'TESTA. VIVI.' : 'CROCE.', { t: 0.66, w: 1.0, at: s.p(0.78, -0.95, 0.5), fill: top ? '#E9E4D8' : '#B68CE0', stroke: '#1A1220', hold: 0.38 });
    s.drop(coin, 1.08, 0.18);
  },

  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Handsome Jack — the Hyperion "H" digistructs behind him, then Butt Stallion, his diamond pony, prances across the stone throwing glints.
  'handsome-jack': (s) => {
    const logo = sprite(s, { w: 1.0, at: s.p(0, 1.25, -0.3), blend: 'add', opacity: 0, draw: drawHyperion });
    // digistruct: builds up bottom to top in quantised slices
    s.tl.to(logo.mat, { opacity: 0.85, duration: 0.1 }, 0);
    s.tl.fromTo(logo.obj.scale, { x: 1, y: 0.05, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.24, ease: STEPS(6), immediateRender: false }, 0);
    s.at(0, () => {
      burst(s, { count: 26, at: s.p(0, 1.25, -0.3), spread: [0.7, 0.7, 0.05], velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.1, 0.4] }, life: [0.3, 0.6], size: [0.02, 0.035], color: ['#7FD8FF', '#F2B705'], shape: 'square', intensity: [1.6, 2.4] });
      s.fx.light(s.p(0, 0.6, -0.3), { color: '#F2B705', intensity: 14, duration: 0.6, distance: 3 });
    });
    sfx(s, 0, 'vfx_mech', 0.3, 1.4);
    s.drop(logo.obj, 0.5, 0.2);
    // beat 2: Butt Stallion
    const a = floorAt(s, -1.5, 0.55, 0.32);
    const b = floorAt(s, 1.55, 0.6, 0.32);
    const pony = sprite(s, { w: 0.75, at: a, blend: 'alpha', opacity: 0, draw: drawPony });
    s.tl.to(pony.mat, { opacity: 1, duration: 0.06 }, 0.36);
    s.tl.fromTo(pony.obj.position, { x: a.x, z: a.z }, { x: b.x, z: b.z, duration: 0.7, ease: 'none', immediateRender: false }, 0.36);
    // a little gallop bounce
    s.tl.fromTo(pony.obj.position, { y: a.y }, { y: a.y + 0.12, duration: 0.087, yoyo: true, repeat: 7, ease: 'sine.out', immediateRender: false }, 0.36);
    s.tl.to(pony.mesh.rotation, { z: 0.12, duration: 0.087, yoyo: true, repeat: 7, ease: 'sine.inOut' }, 0.36);
    [0.45, 0.62, 0.8, 0.96].forEach((t) => {
      s.at(t, () => {
        glint(s, pony.obj.position.clone().addScaledVector(s.up, 0.12), { color: '#E8FBFF', size: 0.28 });
        motes(s, pony.obj.position, { color: ['#FFFFFF', '#BFEFFF', '#F3D9FF'], count: 6, spread: 0.15, shape: 'star' });
      });
    });
    sfx(s, 0.44, 'rarity_epic', 0.3, 1.6);
    s.drop(pony.obj, 1.06, 0.06);
    word(s, 'BUTT STALLION!', { t: 0.4, w: 1.2, at: s.p(0, -1.05, 0.4), fill: '#F2B705', stroke: '#2A1E00', skew: -0.1, hold: 0.45 });
  },

  // Spider-Man 2099 — his wrist-comm throws up the canon web of the Spider-Society; then the talons: three red rips across the air.
  'spider-man-2099': (s) => {
    const at = s.p(-1.0, 0.3, 0.1);
    const web = sprite(s, { w: 1.0, at, blend: 'add', opacity: 0, draw: drawCanonWeb(s.rng) });
    s.tl.to(web.mat, { opacity: 0.95, duration: 0.1, ease: STEPS(3) }, 0);
    s.tl.fromTo(web.obj.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(1.8)', immediateRender: false }, 0);
    s.tl.to(web.mesh.rotation, { z: 0.6, duration: 0.6, ease: 'power1.out' }, 0);
    s.at(0.02, () => s.fx.light(at, { color: '#3F8CFF', intensity: 10, duration: 0.5, distance: 2.5 }));
    sfx(s, 0, 'vfx_glitch', 0.3, 1.1);
    s.drop(web.obj, 0.5, 0.12);
    // beat 2: talons
    [0, 1, 2].forEach((i) => {
      const t = 0.42 + i * 0.03;
      s.at(t, () => s.fx.slash(s.p(0.82 + i * 0.12, 0.05 - i * 0.04, 0.25), { color: '#FF3B30', angle: -1.0, length: 1.3, width: 0.05, duration: 0.3, intensity: 3.2 }));
    });
    s.at(0.44, () => {
      sparks(s, s.p(0.95, 0.0, 0.25), { color: ['#FF6A5A', '#FFFFFF'], count: 16, dir: dirOf(s, 1, -0.6), cone: 0.6, speed: [2, 4.5] });
      s.fx.shake(0.14);
    });
    sfx(s, 0.42, 'vfx_slash', 0.4, 1.3);
    word(s, 'EVENTO CANONICO', { t: 0.5, w: 1.3, where: 'below', fill: '#FFFFFF', stroke: '#0D2B6B', halo: '#E53935', font: 'mono', hold: 0.42 });
  },

  // T-1000 — chrome droplets on the stone run together into a puddle; an arm-blade rises out of it and stabs, then a chrome finger wags: no, no.
  't-1000': (s) => {
    const chrome = solidMat(s, '#D6DCE2', { metal: 1, rough: 0.08, emissive: '#2A3038', emissiveIntensity: 0.4 });
    const pool = floorAt(s, 0.85, 0.45, 0.004);
    const drops: THREE.Mesh[] = [];
    const dropGeo = new THREE.SphereGeometry(0.055, 12, 8);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + s.rng();
      const r = 0.45 + s.rng() * 0.3;
      const from = floorAt(s, 0.85 + Math.cos(a) * r, 0.45 + Math.sin(a) * r * 0.6, 0.02);
      const d = prop(s, dropGeo, chrome, from);
      d.scale.set(1, 0.5, 1);
      popIn(s, d, i * 0.015, 0.06);
      d.scale.set(1, 0.5, 1);
      s.tl.to(d.position, { x: pool.x, y: pool.y + 0.01, z: pool.z, duration: 0.24, ease: 'power2.in' }, 0.06 + i * 0.012);
      drops.push(d);
    }
    drops.forEach((d) => s.drop(d, 0.34, 0.03));
    const puddle = prop(s, new THREE.SphereGeometry(0.3, 24, 12), chrome, pool);
    puddle.scale.set(0.01, 0.01, 0.01);
    s.tl.to(puddle.scale, { x: 1, y: 0.1, z: 1, duration: 0.14, ease: 'back.out(2)' }, 0.28);
    s.at(0.3, () => glint(s, pool.clone().setY(pool.y + 0.05), { color: '#FFFFFF', size: 0.26 }));
    sfx(s, 0.28, 'vfx_mech', 0.3, 0.7);
    // beat 2: the blade
    const bladeG = upright(s, pool);
    const blade = prop(s, shapeGeo(BLADE, 0.03, 0.006), chrome, undefined, bladeG);
    blade.geometry.translate(0, 0.36, 0);
    bladeG.scale.set(1, 0.01, 1);
    bladeG.scale.set(1.7, 0.01, 1.7);
    s.tl.to(bladeG.scale, { y: 1.8, duration: 0.1, ease: 'power4.out' }, 0.42);
    s.at(0.5, () => {
      sparks(s, pool.clone().setY(pool.y + 0.8), { color: ['#FFFFFF', '#C0C7CF'], count: 12, speed: [1.5, 3.5] });
      s.fx.shake(0.1);
    });
    sfx(s, 0.42, 'mythic_sword_draw', 0.35, 1.3);
    s.tl.to(bladeG.scale, { y: 0.01, duration: 0.14, ease: 'power2.in' }, 0.74);
    s.tl.to(puddle.scale, { x: 0.01, z: 0.01, duration: 0.16, ease: 'power2.in' }, 0.86);
    s.drop(bladeG, 0.9, 0.04);
    s.drop(puddle, 1.02, 0.06);
    const fing = sprite(s, { w: 0.45, aspect: 1.4, at: s.p(-0.85, 0.2, 0.3), blend: 'alpha', opacity: 0, draw: drawFinger });
    fing.mesh.geometry.translate(0, 0.2, 0);
    s.tl.to(fing.mat, { opacity: 1, duration: 0.06 }, 0.5);
    s.tl.fromTo(fing.mesh.rotation, { z: -0.3 }, { z: 0.3, duration: 0.09, yoyo: true, repeat: 4, ease: 'sine.inOut', immediateRender: false }, 0.52);
    s.drop(fing.obj, 0.98, 0.14);
  },

  /* ── epics: small set pieces ─────────────────────────────────────────── */

  // Shigaraki — five fingers press the stone: Decay. The disc cracks out from the handprint, the stone turns to dust that climbs into the air, GAME OVER.
  'tomura-shigaraki': (s) => {
    const at = floorAt(s, -0.62, 0.42, 0.016);
    const hand = sprite(s, { w: 1.1, at, floor: true, blend: 'alpha', opacity: 0, draw: drawDecayHand });
    hand.mesh.rotation.z = -0.5;
    s.tl.to(hand.mat, { opacity: 1, duration: 0.08 }, 0);
    s.tl.fromTo(hand.obj.scale, { x: 1.25, y: 1.25, z: 1.25 }, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'power3.in', immediateRender: false }, 0);
    sfx(s, 0.12, 'card_place', 0.4, 0.55);
    s.at(0.14, () => {
      s.fx.crack(at, { color: '#A3121E', radius: 1.4, duration: 0.95, intensity: 1.2, scale: 7 });
      s.fx.shake(0.16);
      s.fx.hitStop(0.04);
      s.fx.light(at.clone().setY(at.y + 0.2), { color: '#A3121E', intensity: 14, duration: 0.6, distance: 3 });
    });
    sfx(s, 0.14, 'clash_crack', 0.4, 0.75);
    // the decay wave: rings of crumbling stone rising as dust, rolling outward
    [0.18, 0.28, 0.38, 0.48].forEach((t, i) => {
      s.at(t, () => {
        burst(s, {
          count: 22,
          at,
          ring: { radius: [0.25 + i * 0.32, 0.35 + i * 0.32], axis: 'y' },
          velocity: { dir: [0, 1, 0], cone: 0.35, speed: [0.35, 1.0] },
          life: [0.6, 1.0],
          size: [0.025, 0.05],
          color: ['#9DB0C2', '#6E7884', '#CFC7B8'],
          gravity: -0.4,
          drag: 1.4,
          shape: 'square',
          spin: [-4, 4],
          intensity: [1, 1.4],
          blend: 'alpha',
        });
        smoke(s, at, { color: ['#8E959C', '#6E7378'], count: 4, spread: 0.3 + i * 0.25, size: [0.18, 0.3], opacity: [0.15, 0.25] });
      });
    });
    sfx(s, 0.3, 'vfx_shadow', 0.3, 1.4);
    // the slab-side table slabs shiver once
    s.at(0.2, () => flakes(s, s.p(-0.5, 0.6, 0), { shape: 'square', color: ['#9DB0C2', '#C9D2DA'], count: 12, spread: [0.4, 0.3, 0.1], speed: [0.2, 0.6], gravity: -0.3, life: [0.7, 1.0] }));
    s.drop(hand.obj, 0.78, 0.2);
    // GAME OVER, in the corrupted UI of the game he thinks the world is
    const go = emblem(
      s,
      (c, w, h) => splitText(c, 'GAME OVER', { x: w / 2, y: h / 2, size: h * 0.62, fill: '#F2E6E6', a: '#A3121E', b: '#3FB8FF', off: w * 0.012 }),
      { t: 0.46, w: 1.55, aspect: 0.24, px: 512, at: s.p(0, 1.12, 0.1), blend: 'alpha', pop: 0.08, ease: STEPS(3), hold: 0.5 },
    );
    s.tl.to(go.mesh.position, { x: 0.03, duration: 0.034, yoyo: true, repeat: 3, ease: STEPS(1) }, 0.62);
    sfx(s, 0.46, 'vfx_glitch', 0.35, 0.8);
  },

  // Giygas — the swirl opens behind the slab, red static breathing in and out, and the battle text tells you what you can't do.
  giygas: (s) => {
    const sw = sprite(s, { w: 3.0, at: s.p(0, 0.3, -0.8), blend: 'add', opacity: 0, draw: drawGiygas(s.rng), px: 512 });
    s.tl.to(sw.mat, { opacity: 0.95, duration: 0.2, ease: STEPS(5) }, 0);
    s.tl.fromTo(sw.mesh.rotation, { z: 0 }, { z: -2.4, duration: 1.0, ease: 'none', immediateRender: false }, 0);
    // breathing in uneven, stepped pulses
    s.tl.fromTo(sw.obj.scale, { x: 0.6, y: 0.6, z: 1 }, { x: 1.08, y: 1.08, z: 1, duration: 0.22, ease: STEPS(4), immediateRender: false }, 0);
    s.tl.to(sw.obj.scale, { x: 0.94, y: 0.94, duration: 0.12, yoyo: true, repeat: 3, ease: STEPS(2) }, 0.24);
    s.at(0.02, () => {
      s.fx.light(s.p(0, 0.3, -0.4), { color: '#C8102E', intensity: 22, attack: 0.1, duration: 0.9, distance: 5 });
      s.fx.shake(0.1);
    });
    s.at(0.36, () => s.fx.shake(0.12));
    s.at(0.6, () => s.fx.shake(0.1));
    sfx(s, 0, 'mythic_void', 0.35, 0.7);
    s.drop(sw.obj, 1.0, 0.2);
    // red static flecks
    burst(s, { count: 30, at: s.p(0, 0.3, -0.4), spread: [1.4, 1.0, 0.1], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.25] }, life: [0.1, 0.25], size: [0.02, 0.04], color: ['#FF2A3A', '#1A0508', '#FFFFFF'], shape: 'square', intensity: [1.4, 2.4], delay: [0, 0.8] });
    emblem(s, drawEBText(['YOU CANNOT GRASP THE TRUE', "FORM OF GIYGAS' ATTACK!"]), {
      t: 0.16,
      w: 1.75,
      aspect: 0.27,
      px: 512,
      at: s.p(0, -1.05, 0.35),
      blend: 'alpha',
      pop: 0.06,
      ease: STEPS(2),
      hold: 0.62,
    });
    sfx(s, 0.16, 'ui_click', 0.4, 0.7);
    // ...and the only answer: pray (a soft rise of golden light)
    s.at(0.7, () => motes(s, s.p(0, -0.5, 0.2), { color: ['#FFE9A8', '#FFFFFF'], count: 18, spread: [0.6, 0.2, 0.2], speed: [0.4, 1.0], gravity: -0.6, shape: 'star' }));
    word(s, 'PREGA.', { t: 0.72, w: 0.65, at: s.p(0.9, 0.85, 0.2), fill: '#FFF4D0', stroke: '#1A0508', hold: 0.3 });
  },

  // G-Man — time stops: his briefcase sets down beside the slab, a door of pure light swings open in the void... "Rise and shine, Mr. Freeman."
  'g-man': (s) => {
    s.at(0, () => {
      s.fx.hitStop(0.05);
      s.fx.sfx('mythic_timestop', { volume: 0.3, rate: 1.3 });
    });
    // motes hang still in the air: time stopped
    burst(s, { count: 30, at: s.center, spread: [1.6, 1.0, 0.5], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0, 0.02] }, life: [0.9, 1.2], size: [0.01, 0.02], color: ['#C9E36A', '#FFFFFF'], gravity: 0, drag: 0, shape: 'dot', intensity: [1.4, 2] });
    // the briefcase
    const bc = upright(s, floorAt(s, 0.82, 0.42, 0.0));
    const leather = solidMat(s, '#3A2A1E', { metal: 0.15, rough: 0.55 });
    const brass = solidMat(s, '#C9A64A', { metal: 0.9, rough: 0.25 });
    prop(s, new THREE.BoxGeometry(0.42, 0.3, 0.1), leather, [0, 0.15, 0], bc);
    prop(s, new THREE.TorusGeometry(0.05, 0.012, 6, 16, Math.PI), leather, [0, 0.3, 0], bc);
    for (const x of [-0.12, 0.12]) prop(s, new THREE.BoxGeometry(0.04, 0.03, 0.012), brass, [x, 0.26, 0.055], bc);
    bc.position.y += 0.4;
    s.tl.from(bc.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.01 }, 0);
    s.tl.to(bc.position, { y: bc.position.y - 0.4, duration: 0.16, ease: 'power2.in' }, 0.04);
    s.at(0.2, () => smoke(s, floorAt(s, 0.82, 0.42, 0.05), { color: ['#8E959C', '#6E7378'], count: 4, spread: 0.1, size: [0.1, 0.16], rise: [0.1, 0.3], opacity: [0.15, 0.25] }));
    sfx(s, 0.2, 'card_place', 0.4, 0.8);
    // the door of light
    const door = rig(s, s.p(-1.15, 0.05, -0.4));
    const doorM = glowMat(s, '#F4FFE0', { intensity: 3, opacity: 0.95 });
    const leaf = prop(s, new THREE.PlaneGeometry(0.62, 1.25), doorM.material, undefined, door);
    leaf.scale.x = 0.001;
    const frameM = glowMat(s, '#C9E36A', { intensity: 2.6 });
    for (const [x, y, w, h] of [[-0.33, 0, 0.03, 1.3], [0.33, 0, 0.03, 1.3], [0, 0.645, 0.69, 0.03], [0, -0.645, 0.69, 0.03]] as const) {
      prop(s, new THREE.PlaneGeometry(w, h), frameM.material, [x, y, 0.01], door);
    }
    popIn(s, door, 0.18, 0.1, 1, 'power2.out');
    s.tl.to(leaf.scale, { x: 1, duration: 0.26, ease: 'power2.out' }, 0.26);
    s.at(0.28, () => s.fx.light(s.p(-1.15, 0.05, 0.2), { color: '#F4FFE0', intensity: 22, attack: 0.15, duration: 0.8, distance: 4 }));
    sfx(s, 0.26, 'mythic_portal', 0.3, 0.8);
    emblem(s, drawCaption, { t: 0.24, w: 1.8, aspect: 0.2, px: 512, at: s.p(0, -1.06, 0.4), blend: 'alpha', pop: 0.08, ease: 'power2.out', hold: 0.6 });
    // ...and he is gone: briefcase and door snap shut
    s.tl.to(bc.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.08, ease: 'power3.in' }, 0.86);
    s.tl.to(leaf.scale, { x: 0.001, duration: 0.12, ease: 'power3.in' }, 0.84);
    s.at(0.96, () => glint(s, s.p(-1.15, 0.05, -0.3), { color: '#F4FFE0', size: 0.4 }));
    s.drop(door, 0.98, 0.06);
    s.drop(bc, 0.96, 0.04);
  },

  // Agent Smith — green code rains behind the slab; a pair of shades appears, then another, and another — "Me, me, me..." — "Mister Anderson..."
  'agente-smith': (s) => {
    const cols: THREE.Object3D[] = [];
    const N = 9;
    for (let i = 0; i < N; i++) {
      const x = -1.5 + (i / (N - 1)) * 3.0 + (s.rng() - 0.5) * 0.12;
      const z = -0.5 - s.rng() * 0.35;
      const y0 = 1.2 + s.rng() * 0.6;
      const r = sprite(s, { w: 0.3, aspect: 6, px: 96, at: s.p(x, y0, z), blend: 'add', opacity: 0, draw: drawRain(s.rng) });
      const t = s.rng() * 0.18;
      s.tl.to(r.mat, { opacity: 1, duration: 0.04 }, t);
      const y1 = s.p(x, -1.2, z);
      s.tl.to(r.obj.position, { x: y1.x, y: y1.y, z: y1.z, duration: 0.8 + s.rng() * 0.3, ease: STEPS(14) }, t);
      s.drop(r.obj, 0.92, 0.2);
      cols.push(r.obj);
    }
    s.at(0, () => s.fx.light(s.p(0, 0.5, -0.4), { color: '#00E676', intensity: 14, attack: 0.15, duration: 0.9, distance: 4 }));
    sfx(s, 0, 'vfx_glitch', 0.3, 0.75);
    // the copies multiply
    const shadesGeo = shapeGeo(SMITH_SHADES, 0.012, 0.003);
    const black = solidMat(s, '#101412', { metal: 0.9, rough: 0.08, emissive: '#00B85E', emissiveIntensity: 0.12 });
    const spots: [number, number, number][] = [
      [0, 0.38, 0.12], [-0.95, 0.55, 0.0], [0.95, 0.5, 0.0], [-0.65, -0.35, 0.2], [0.7, -0.3, 0.2], [-1.35, 0.05, -0.1], [1.35, 0.1, -0.1],
    ];
    spots.forEach(([x, y, z], i) => {
      const g = rig(s, s.p(x, y, z));
      prop(s, shadesGeo, black, undefined, g);
      g.scale.setScalar(i === 0 ? 1.5 : 2.2);
      const t = 0.16 + i * 0.07;
      popIn(s, g, t, 0.06, i === 0 ? 1.5 : 2.2, STEPS(2));
      s.at(t, () => glint(s, s.p(x + 0.18, y + 0.03, z + 0.05), { color: '#B9FFD6', size: i === 0 ? 0.3 : 0.2 }));
      if (i % 2 === 1) sfx(s, t, 'stat_tick', 0.3, 0.8 + i * 0.05);
      s.drop(g, 0.92 + i * 0.015, 0.14);
    });
    word(s, 'MISTER ANDERSON...', { t: 0.58, w: 1.55, where: 'below', fill: '#D8FFE6', stroke: '#06140C', halo: '#00E676', font: 'mono', hold: 0.48 });
    streaks(s, s.p(0, 1.2, -0.5), [0, -1, 0], { count: 10, spread: [1.4, 0.2, 0.1], color: ['#00E676', '#B9FFD6'], speed: [4, 7], life: [0.15, 0.3] });
  },
};

export default SET;
