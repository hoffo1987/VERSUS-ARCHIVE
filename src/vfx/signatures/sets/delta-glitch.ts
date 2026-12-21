import * as THREE from 'three/webgpu';
import { toVec3, type Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
  canvasTex,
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
  spriteMat,
  streaks,
  text,
  word,
} from '../kit';
import { miniature, parts } from './miniature';
import { hand } from './hand';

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

/** Right lens. The left one mirrors its lower taper. */
const SMITH_LENS: P2[] = [
  [-0.078, 0.029], [0.061, 0.04], [0.084, 0.03], [0.078, -0.02],
  [0.066, -0.034], [-0.046, -0.04], [-0.067, -0.023], [-0.082, 0.011],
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
    // A Liberty profile and a radiate crown, struck on both faces.
    c.save();
    c.scale(w / 100, h / 100);
    const ink = scarred ? '#382E38' : '#666B7D';
    const edge = scarred ? '#AAA195' : '#FFFEED';
    c.lineJoin = 'round';
    c.lineCap = 'round';
    for (let k = 0; k < 48; k++) {
      const a = TAU * k / 48;
      c.fillStyle = k % 2 ? ink : edge;
      c.beginPath();
      c.arc(50 + Math.sin(a) * 44.6, 50 + Math.cos(a) * 44.6, 1.14, 0, TAU);
      c.fill();
    }
    const liberty = new Path2D('M26 78Q45 74 42 61L35 60L34 56L31 54L33 51L30 49L31 46L26 45L33 36C29 20 62 18 70 34Q77 48 65 54L60 57Q59 70 74 78Z');
    c.lineWidth = 2.4;
    c.fillStyle = scarred ? '#8D8492' : '#D8D6D1';
    c.fill(liberty);
    c.strokeStyle = ink;
    c.stroke(liberty);
    const tiara = new Path2D('M34 33L26 22L39 26L37 14L47 24L52 11L54 25L67 16L61 29L77 28L64 36Q52 20 34 33Z');
    c.fillStyle = edge;
    c.fill(tiara);
    c.stroke(tiara);
    c.fillStyle = ink;
    c.fill(new Path2D('M39 31Q56 24 68 35Q82 44 66 55L77 70Q63 69 57 56Q48 50 51 44T39 31Z'));
    c.lineWidth = 1.8;
    c.stroke(new Path2D('M34 36L41 35L38 38H35 M32 52L38 52 M42 61L49 56 M41 72L55 70'));
    c.strokeStyle = edge;
    c.stroke(new Path2D('M47 31Q70 29 66 51M52 34Q67 43 57 49L65 59 M37 44L42 42'));
    if (scarred) {
      const cuts = new Path2D('M20 17L45 40L38 39L73 76L69 66L83 75M23 77L42 43L46 50L71 18M26 71L23 56M57 58L72 61L78 78M61 35L79 32');
      c.lineWidth = 4.93;
      c.strokeStyle = '#21171F';
      c.stroke(cuts);
      c.translate(0.7, 1.8);
      c.lineWidth = 1.07;
      c.strokeStyle = '#D6B9E0';
      c.stroke(cuts);
    }
    c.restore();
  };

/** Miguel's wrist-comm hologram: the canon web (nodes and threads). */
const drawCanonWeb =
  (rng: () => number): Draw =>
  (c, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    c.strokeStyle = 'rgba(103,192,255,0.95)';
    c.lineWidth = w * 0.009;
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
    // compressed into a packet that zips into the slab
    s.tl.to(brain.obj.scale, { x: 0.08, y: 0.08, z: 0.08, duration: 0.18, ease: 'power3.in' }, 0.42);
    s.tl.to(brain.obj.position, { x: s.center.x, y: s.center.y, z: s.center.z, duration: 0.18, ease: 'power3.in' }, 0.42);
    s.at(0.6, () => {
      glint(s, s.p(0, 0.1, 0.1), { color: '#FFD2C4', size: 0.32 });
      sparks(s, s.p(0, 0.1, 0.1), { color: ['#FFFFFF', '#FF8A70'], count: 10, speed: [1, 2.5] });
    });
    sfx(s, 0.58, 'stat_tick', 0.4, 1.6);
    s.drop(brain.obj, 0.6, 0.04);
    word(s, 'NON CHIAMARMI CHRISTINA!', { t: 0.6, w: 2.26, where: 'below', fill: '#FFF2EF', stroke: '#581F1C', skew: -0.1, hold: 0.42 });
  },

  // Herobrine — fog thickens off to one side, two white eyes open in it, blink... and are gone. The changelog insists he was removed.
  herobrine: (s) => {
    const x = s.fx.camera.aspect < 0.756 ? -0.886 : -1.074;
    const at = s.p(x, 0.258, -0.208);
    const ruin = rig(s, at);
    const voxel = parts(s, ruin);
    const blocks = new THREE.Group();
    ruin.add(blocks);
    const voidMat = solidMat(s, '#080F14', { metal: 0.06, rough: 1 });
    const well = voxel.part(new THREE.BoxGeometry(0.527, 0.613, 0.057), voidMat, [0, -0.037, -0.029]);
    const wall = ['.xx.xx', 'xx..xx', 'x....x', 'x....x', 'x....x', 'xx...x', '.xxxxx'];
    const size = 0.134;
    for (const [j, line] of wall.entries()) {
      for (let i = 0; i < line.length; i++) {
        if (line[i] === '.') continue;
        const x0 = (i - 2.5) * size, y0 = (3 - j) * size;
        const color = j === 0 ? '#417C65' : s.rng() < 0.481 ? '#39494C' : '#212F32';
        const brick = voxel.box(color, [x0, y0, s.rng() * 0.049], [size, size, size], blocks);
        if (i % 3 === j % 3) voxel.box('#618681', [0.018, 0.029, 0.069], [0.044, 0.02, 0.004], brick);
        const t = 0.011 + s.rng() * 0.114;
        s.tl.from(brick.position, { x: x0 * 1.37, y: y0 - 0.261, z: -0.347, duration: 0.167, ease: STEPS(5) }, t);
        popIn(s, brick, t, 0.144, 1, STEPS(4));
        const cut = 0.613 + 0.015 * (6 - j);
        s.tl.to(brick.position, { x: x0 * 1.48, y: y0 - 0.328, z: 0.176, duration: 0.168, ease: STEPS(4) }, cut);
        s.tl.to(brick.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.14, ease: STEPS(3) }, cut + 0.019);
      }
    }
    popIn(s, well, 0.118, 0.138, 1, STEPS(4));
    s.tl.set(well, { visible: false }, 0.656);
    if (s.fx.camera.aspect < 0.756) ruin.scale.setScalar(0.826);
    s.drop(ruin, 0.87, 0.057);
    const focus = s.p(x, 0.308, -0.093);
    smoke(s, at, { color: ['#182526', '#3A4046'], count: 15, spread: 0.38, size: [0.29, 0.481], rise: [0.05, 0.2], opacity: [0.23, 0.42], life: [0.831, 1.003] });
    const eyes = sprite(s, { w: 0.659, aspect: 0.32, at: focus, blend: 'add', opacity: 0, draw: drawEyes });
    s.tl.to(eyes.mat, { opacity: 1, duration: 0.14, ease: 'power2.in' }, 0.12);
    // one blink
    s.tl.to(eyes.mesh.scale, { y: 0.08, duration: 0.04, yoyo: true, repeat: 1, ease: STEPS(2) }, 0.44);
    s.at(0.14, () => s.fx.light(focus, { color: '#F5F5F5', intensity: 1.671, duration: 0.5, distance: 1.6 }));
    sfx(s, 0.12, 'vfx_stealth', 0.3, 0.6);
    // gone between two frames
    s.at(0.66, () => {
      eyes.obj.visible = false;
      motes(s, focus, { color: ['#FFFFFF', '#2FA7A0'], count: 8, spread: 0.12, shape: 'square', speed: [0.2, 0.6], life: [0.3, 0.5] });
    });
    s.drop(eyes.obj, 0.7, 0.02);
    emblem(s, drawChangelog, { t: 0.56, w: 2.13, aspect: 0.152, px: 512, at: s.p(-0.021, 1.106, 0.107), blend: 'alpha', pop: 0.06, hold: 0.4, ease: STEPS(3) });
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
        s.fx.light(muzzle, { color: col, intensity: 4.5, duration: 0.18, distance: 1.8 });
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
    const x = s.fx.camera.aspect < 0.756 ? 0.872 : 0.991;
    const coin = s.fx.add(new THREE.Group());
    const m = parts(s, coin);
    const R = 0.307;
    m.rod('*#B8BAC8', [0, -0.02, 0], [0, 0.02, 0], R);
    for (const sign of [-1, 1]) {
      const face = m.print(drawCoinFace(sign < 0), [0, 0.024 * sign, 0], R * 1.923, R * 1.923);
      face.material.side = THREE.FrontSide;
      face.rotation.x = -sign * Math.PI / 2;
      m.ring('*#EEF1FC', [0, sign * 0.019, 0], R - 0.011, 0.012).rotation.x = Math.PI / 2;
    }
    const top = s.rng() < 0.5;
    const from = s.p(0.753, -0.455, 0.357);
    const apex = s.p(x, 0.782, 0.342);
    const land = floorAt(s, 0.792, 0.417, 0.026);
    coin.position.copy(from);
    coin.rotation.set(0.313, Math.atan2(s.toCam.x, s.toCam.z), 0, 'YXZ');
    popIn(s, coin, 0, 0.073);
    sfx(s, 0.02, 'mythic_coin', 0.391, 1.5);
    // Slow the flight at the apex just long enough to show the gouges.
    s.tl.to(coin.position, { x: apex.x, y: apex.y, z: apex.z, duration: 0.266, ease: 'power1.out' }, 0.02);
    s.tl.to(coin.position, { x: land.x, y: land.y, z: land.z, duration: 0.228, ease: 'power1.in' }, 0.352);
    const spin = s.ctx.sm.rig.calm ? 0 : TAU;
    s.tl.to(coin.rotation, { x: spin + 3.975, duration: 0.253, ease: 'power1.out' }, 0.02);
    s.tl.to(coin.rotation, { x: spin + 4.469, duration: 0.092, ease: 'none' }, 0.273);
    const end = TAU + 2 * spin + (top ? 0 : Math.PI);
    s.tl.to(coin.rotation, { x: end, duration: 0.215, ease: 'power1.in' }, 0.365);
    s.at(0.303, () => glint(s, s.p(x - 0.177, 0.978, 0.362), { color: '#FFFAD3', size: 0.258 }));
    s.at(0.58, () => {
      sparks(s, land, { color: ['#FFFFFF', '#C9CCD2'], count: 8, speed: [0.8, 2], gravity: 8 });
      s.fx.light(land, { color: top ? '#E9E4D8' : '#8E5EC4', intensity: 3.68, duration: 0.35, distance: 2 });
    });
    sfx(s, 0.58, 'card_place', 0.31, 1.94);
    // The lower edge stays on the pedestal as the wobble damps away.
    const roll = { f: 0 };
    s.tl.to(roll, { f: 1, duration: 0.266, ease: 'none', onUpdate: () => {
      const angle = 0.414 * (1 - roll.f) ** 2 * Math.sin(TAU * roll.f * 2.247);
      coin.rotation.z = angle;
      coin.position.y = land.y + R * Math.abs(Math.sin(angle));
    } }, 0.58);
    word(s, top ? 'TESTA. VIVI.' : 'CROCE.', { t: 0.597, w: 1.42, where: 'above', fill: top ? '#E9E4D8' : '#B68CE0', stroke: '#1A1220', hold: 0.23 });
    s.drop(coin, 0.852, 0.172);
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
      s.fx.light(s.p(0, 0.6, -0.3), { color: '#F2B705', intensity: 7.8, duration: 0.498, distance: 3 });
    });
    sfx(s, 0, 'vfx_mech', 0.3, 1.4);
    s.drop(logo.obj, 0.432, 0.143);
    // beat 2: Butt Stallion
    const distance = s.fit(2.954, 2.501);
    const start = floorAt(s, -distance / 2, 0.596, 0);
    const finish = floorAt(s, distance / 2, 0.596, 0);
    const pony = upright(s, start);
    const torso = new THREE.Group();
    pony.add(torso);
    const cut = parts(s, torso);
    const opal = '*#8FB7F4', rose = '*#E06FB8', snow = '#AADAEF', violet = '*#8442B8';
    const facet = s.fx.track(new THREE.DodecahedronGeometry(1));
    const crystal = (color: string, x: number, y: number, z: number, w: number, h: number, depth: number, parent = torso) => {
      const gem = cut.part(facet, color, [x, y, z], parent);
      gem.scale.set(w, h, depth);
      return gem;
    };
    crystal(opal, 0, 0, 0, 0.273, 0.126, 0.105);
    crystal(snow, -0.162, 0.009, 0, 0.131, 0.122, 0.112);
    crystal(snow, 0.156, -0.004, 0, 0.119, 0.137, 0.111);
    const head = new THREE.Group();
    torso.add(head);
    head.position.set(0.126, 0.038, 0);
    crystal(opal, 0.079, 0.091, 0, 0.095, 0.162, 0.075, head).rotation.z = -0.449;
    crystal(snow, 0.142, 0.203, 0, 0.112, 0.094, 0.074, head);
    crystal(opal, 0.222, 0.157, 0, 0.102, 0.058, 0.059, head).rotation.z = -0.672;
    for (const sign of [-1, 1]) {
      cut.rod(rose, [0.102, 0.238, sign * 0.038], [0.062, 0.358, sign * 0.059], 0.037, 0.001, head);
      cut.ball('#2F2956', [0.179, 0.214, sign * 0.066], [0.021, 0.018, 0.011], head);
      cut.ball('+#F0FCFF', [0.187, 0.217, sign * 0.077], [0.006, 0.006, 0.005], head);
      cut.rod('*#E9DEBD', [0.209, 0.254, sign * 0.021], [0.349, 0.389, sign * 0.037], 0.026, 0.001, head);
      for (let k = 0; k < 4; k++)
        crystal(k % 2 ? rose : violet, 0.028 - k * 0.031, 0.229 - k * 0.046, sign * 0.027, 0.11, 0.041, 0.043, head).rotation.z = 0.396;
    }
    const tail = new THREE.Group();
    torso.add(tail);
    tail.position.set(-0.253, 0.058, 0);
    for (let k = 0; k < 5; k++) {
      const plume = crystal([violet, rose, opal][k % 3]!, -0.092 - k * 0.033, 0.02 - 0.028 * k, 0.009 * k, 0.136, 0.034, 0.041, tail);
      plume.rotation.z = 0.084 * k;
    }
    const legs: { hip: THREE.Group; knee: THREE.Group; hoof: THREE.Group; forward: number; phase: number }[] = [];
    const length = 0.18;
    for (const forward of [-1, 1]) for (const side of [-1, 1]) {
      const hip = new THREE.Group(), knee = new THREE.Group(), hoof = new THREE.Group();
      torso.add(hip);
      hip.position.set(0.157 * forward, -0.006, side * 0.059);
      hip.add(knee);
      knee.position.y = -length;
      knee.add(hoof);
      hoof.position.y = -length;
      crystal(opal, 0, -0.072, 0, 0.057, 0.12, 0.05, hip);
      cut.rod(snow, [0, -0.076, 0], [0, -length, 0], 0.041, 0.025, hip);
      crystal(rose, 0, 0, 0, 0.031, 0.031, 0.033, knee);
      cut.rod(opal, [0, 0, 0], [0, -length, 0], 0.024, 0.019, knee);
      cut.rod(violet, [0.013, -0.022, 0], [0, 0.025, 0], 0.041, 0.024, hoof);
      legs.push({ hip, knee, hoof, forward, phase: side === forward ? 0 : 0.5 });
    }
    // A diagonal pair touches down every 170 ms. Subtract the forward
    // motion in stance, then solve the two segments to reach each hoof.
    const run = { t: 0 };
    const stride = 0.34, stance = 0.245, span = 0.71;
    const half = distance / span * stride * stance * 0.5;
    const trot = () => {
      const phase = (run.t - 0.117) * span / stride;
      const beat = phase * 4 * Math.PI;
      const height = 0.313 - 0.034 * Math.cos(beat - 1.438);
      torso.position.y = height;
      pony.position.copy(start).lerp(finish, run.t);
      head.rotation.z = 0.165 * Math.sin(beat - 0.231);
      tail.rotation.z = 0.314 * Math.sin(beat - 1.13) - 0.037;
      tail.rotation.y = Math.cos(beat * 0.5) * 0.234;
      for (const leg of legs) {
        const f = (phase + leg.phase + 1) % 1;
        const swing = Math.max(0, (f - stance) / (1 - stance));
        const dx = f <= stance ? half * (1 - 2 * f / stance) : -half * Math.cos(swing * Math.PI);
        const dy = height - 0.028 - (leg.forward > 0 ? 0.162 : 0.106) * Math.sin(swing * Math.PI);
        const bend = Math.acos(Math.min(1, Math.hypot(dx, dy) / (2 * length))) * leg.forward;
        leg.hip.rotation.z = Math.atan2(dx, dy) + bend;
        leg.knee.rotation.z = -2 * bend;
        leg.hoof.rotation.z = -leg.hip.rotation.z + 2 * bend + Math.sin(swing * Math.PI) * -0.579;
      }
    };
    trot();
    popIn(s, pony, 0.265, 0.097, 1, 'power2.out');
    s.tl.to(run, { t: 1, duration: span, ease: 'none', onUpdate: trot }, 0.269);
    for (let i = 0; i < 4; i++) {
      const foot = legs[i % 2]!.hoof;
      s.at(0.353 + i * 0.17, () => {
        const at = foot.getWorldPosition(new THREE.Vector3());
        glint(s, at, { color: '#E8FBFF', size: 0.121, life: 0.123 });
        motes(s, at, { color: ['#FFFFFF', '#BFEFFF', '#F3D9FF'], count: 3, spread: 0.06, shape: 'star', life: [0.134, 0.213], speed: [0.107, 0.306] });
      });
    }
    sfx(s, 0.44, 'rarity_epic', 0.3, 1.6);
    s.drop(pony, 0.899, 0.118);
    word(s, 'BUTT STALLION!', { t: 0.575, w: 1.376, where: 'above', fill: '#F2B705', stroke: '#2A1E00', skew: -0.1, hold: 0.356 });
  },

  // Spider-Man 2099 — his wrist-comm throws up the canon web of the Spider-Society; then the talons: three red rips across the air.
  'spider-man-2099': (s) => {
    const cx = s.fit(-1.114, -0.886);
    const at = s.p(cx, 0.461, 0.133);
    const wrist = rig(s, s.p(cx, -0.111, 0.142));
    const m = parts(s, wrist);
    const red = '*#DB1C35', blue = '*#123672', black = '*#0B1933';
    m.rod(blue, [-0.073, -0.611, -0.053], [0.029, 0.195, -0.076], 0.197, 0.117);
    for (let k = 0; k < 2; k++) {
      const y = -0.217 + k * 0.227;
      m.rod(black, [0.011, y - 0.074, -0.063], [0.017, y + 0.023, -0.064], 0.178, 0.16);
      m.rod(red, [0.006, y - 0.056, -0.066], [0.016, y - 0.034, -0.065], 0.186, 0.179);
    }
    const dial = new THREE.Group();
    wrist.add(dial);
    dial.position.set(0, -0.13, 0.13);
    const hex = (r: number, colour: string, z: number) => {
      const points: [number, number][] = [];
      for (let j = 0; j < 6; j++) points.push([r * Math.sin(j * TAU / 6), r * Math.cos(j * TAU / 6)]);
      return m.cut(colour, [0, 0, z], points, 0.019, dial);
    };
    hex(0.251, '#59261B', 0);
    hex(0.226, '*#F2A337', 0.024);
    hex(0.186, black, 0.041);
    const pulse = hex(0.145, '+#FC6930', 0.057);
    hex(0.112, '#751F1F', 0.077);
    m.ring('+#FCC56A', [0, 0, 0.088], 0.073, 0.005, dial);
    dial.rotation.z = 0.486;
    s.tl.to(dial.rotation, { z: -1.558, duration: 0.361, ease: STEPS(9) }, 0.039);
    s.tl.to(pulse.scale, { x: 1.199, y: 1.199, duration: 0.095, yoyo: true, repeat: 3 }, 0.111);
    popIn(s, wrist, 0, 0.128, s.fit(1.151, 0.94), 'power2.out');
    for (let k = -1; k <= 1; k++) s.at(0.102 + 0.018 * (k + 1), () => {
      const source = dial.localToWorld(new THREE.Vector3(0, 0, 0.12));
      s.fx.beam(source, s.p(cx + k * 0.331, 0.327 + Math.abs(k) * 0.074, 0.148), { color: '#58A9FC', width: 0.009, duration: 0.415, intensity: 1.29, attack: 0.054 });
    });
    s.drop(wrist, 0.538, 0.154);
    const web = sprite(s, { w: s.fit(1.132, 0.908), at, blend: 'add', opacity: 0, draw: drawCanonWeb(s.rng) });
    s.tl.to(web.mat, { opacity: 1, duration: 0.1, ease: STEPS(3) }, 0.106);
    s.tl.fromTo(web.obj.scale, { x: 0.2, y: 0.2, z: 0.2 }, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'back.out(1.8)', immediateRender: false }, 0.099);
    s.tl.to(web.mesh.rotation, { z: 0.264, duration: 0.6, ease: 'power1.out' }, 0);
    s.at(0.02, () => s.fx.light(at, { color: '#3F8CFF', intensity: 10, duration: 0.5, distance: 2.5 }));
    s.drop(web.obj, 0.5, 0.12);
    const claw = rig(s, s.center);
    const talons = hand(s, claw, blue);
    const plates = parts(s, talons.root);
    talons.pose([0.389, 0.424, 0.437, 0.831], 0.142, 0.626);
    plates.rod(blue, [0, -0.346, 0], [0, -0.102, 0], 0.118, 0.076);
    plates.cut(red, [0, -0.04, -0.061], [[-0.108, 0.078], [-0.034, 0.03], [0, 0.097], [0.023, 0.031], [0.11, 0.089], [0.022, -0.04], [0, -0.121], [-0.024, -0.037]], 0.011);
    const tips = talons.fingers.slice(0, 3).map((finger, i) => {
      const holder = new THREE.Group();
      finger.end.add(holder);
      plates.rod(red, [0, -0.052, 0], [0, 0.071, 0.031], 0.039, 0.023, holder);
      plates.rod('+#FB3831', [0, 0.062, 0.026], [0, 0.147, 0.132], 0.027, 0.001, holder);
      const tip = new THREE.Group();
      holder.add(tip);
      tip.position.set(0, 0.147, 0.132);
      holder.scale.y = 0.005;
      s.tl.to(holder.scale, { y: 1, duration: 0.076, ease: 'power1.in' }, 0.264 + i * 0.016);
      return tip;
    });
    const sweep = { t: 0 };
    const x = s.fit(1.134, 0.879);
    const path = () => {
      const t = sweep.t;
      s.p(x - 0.245 + 0.368 * t, 0.758 - t * 1.126, 0.106 + 0.144 * Math.sin(Math.PI * t), claw.position);
      talons.root.rotation.set(0.302, -2.585 - t * 0.612, -0.799 - 1.642 * t, 'ZXY');
    };
    path();
    popIn(s, claw, 0.197, 0.139, s.fit(1.38, 1.082), 'power2.out');
    s.tl.to(sweep, { t: 1, duration: 0.217, ease: 'power2.inOut', onUpdate: path }, 0.337);
    for (const [i, tip] of tips.entries()) {
      s.at(0.378 + 0.012 * i, () => {
        const stop = s.fx.trail(tip, { color: '#FF1D36', width: 0.042, length: 10, intensity: 1.857 });
        s.at(0.565 + 0.007 * i, () => stop(0.132));
      });
      const hit = new THREE.Vector3();
      s.at(0.433 + i * 0.014, () => {
        tip.getWorldPosition(hit);
        sparks(s, hit, { color: ['#FF6A5A', '#FFFFFF'], count: 6, dir: dirOf(s, 1, -0.6), cone: 0.6, speed: [2, 4.5] });
        if (i === 1) s.fx.shake(0.14);
      });
    }
    s.tl.to(talons.root.rotation, { z: -1.244, x: -0.429, duration: 0.211, ease: 'sine.inOut' }, 0.563);
    s.drop(claw, 0.736, 0.16);
    sfx(s, 0.42, 'vfx_slash', 0.4, 1.3);
    word(s, 'EVENTO CANONICO', { t: 0.5, w: 1.3, where: 'below', fill: '#FFFFFF', stroke: '#0D2B6B', halo: '#E53935', font: 'mono', hold: 0.42 });
  },

  // T-1000 — chrome droplets on the stone run together into a puddle; an arm-blade rises out of it and stabs, then a chrome finger wags: no, no.
  't-1000': (s) => {
    const chrome = solidMat(s, '#E1EDF9', { metal: 0.93, rough: 0.12, emissive: '#647E9A', emissiveIntensity: 0.53 });
    const pool = floorAt(s, 0.85, 0.45, 0.004);
    const drops: THREE.Mesh[] = [];
    const dropGeo = new THREE.SphereGeometry(0.07, 16, 10);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + s.rng();
      const r = 0.45 + s.rng() * 0.3;
      const from = floorAt(s, 0.85 + Math.cos(a) * r, 0.45 + Math.sin(a) * r * 0.6, 0.02);
      const d = prop(s, dropGeo, chrome, from);
      d.scale.setScalar(0.001);
      s.tl.to(d.scale, { x: 1, y: 0.56, z: 1, duration: 0.065, ease: 'back.out(1.7)' }, i * 0.015);
      s.tl.to(d.position, { x: pool.x, y: pool.y + 0.01, z: pool.z, duration: 0.24, ease: 'power2.in' }, 0.06 + i * 0.012);
      drops.push(d);
    }
    drops.forEach((d) => s.drop(d, 0.34, 0.03));
    const puddle = prop(s, new THREE.SphereGeometry(0.3, 24, 12), s.fx.track(chrome.clone()), pool);
    puddle.scale.set(0.01, 0.01, 0.01);
    s.tl.to(puddle.scale, { x: 1, y: 0.1, z: 1, duration: 0.14, ease: 'back.out(2)' }, 0.28);
    s.at(0.3, () => glint(s, pool.clone().setY(pool.y + 0.05), { color: '#FFFFFF', size: 0.26 }));
    sfx(s, 0.28, 'vfx_mech', 0.3, 0.7);
    // beat 2: the blade
    const bladeG = upright(s, pool);
    const blade = prop(s, shapeGeo(BLADE, 0.03, 0.006), s.fx.track(chrome.clone()), undefined, bladeG);
    blade.geometry.translate(0, 0.36, 0);
    const fluid = parts(s, bladeG);
    for (let k = 0; k < 7; k++) {
      const t = TAU * k / 7;
      const x = Math.cos(t), z = Math.sin(t);
      fluid.rod('*#B4CEE5', [x * 0.073, 0.027, z * 0.073], [0, 0.313 + k * 0.039, 0], 0.039, 0.002);
    }
    fluid.rod('*#ECFAFF', [-0.037, 0.144, 0.027], [-0.001, 0.714, 0.01], 0.009, 0.001);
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
    const finger = rig(s, s.p(s.fit(-1.053, -0.909), -0.286, 0.136));
    const alloy = hand(s, finger, '*#B6CFDE', '*#F2FBFF');
    const steel = parts(s, alloy.root);
    alloy.pose([0.019, 0.936, 0.983, 0.964], 0.023, 0.99);
    steel.rod('*#93ACCB', [0, -0.413, -0.02], [0, -0.152, -0.012], 0.133, 0.094);
    for (let k = 0; k < 7; k++) {
      const angle = k * TAU / 7;
      const x = Math.sin(angle), z = Math.cos(angle);
      const drip = steel.ball('*#D6EDFA', [0.105 * x, -0.314, 0.096 * z], [0.033, 0.126, 0.033]);
      s.tl.to(drip.position, { y: -0.136, duration: 0.212, ease: 'power2.out' }, 0.414 + 0.019 * k);
      s.tl.to(drip.scale, { y: 0.017, duration: 0.177, ease: 'sine.inOut' }, 0.494 + 0.014 * k);
    }
    alloy.root.rotation.set(-0.15, 2.337, 0.141, 'ZXY');
    popIn(s, finger, 0.341, 0.154, s.fit(1.912, 1.582), 'power2.out');
    const level = s.p(s.fit(-1.053, -0.91), 0.021, 0.127);
    s.tl.to(finger.position, { x: level.x, y: level.y, z: level.z, duration: 0.181, ease: 'power1.out' }, 0.35);
    const index = alloy.fingers[0]!;
    s.tl.to(alloy.root.rotation, { z: -0.124, y: 2.762, duration: 0.142, ease: 'sine.inOut' }, 0.434);
    index.base.rotation.z = -0.397;
    s.tl.to(index.base.rotation, { z: 0.362, duration: 0.092, repeat: 3, yoyo: true, ease: 'sine.inOut' }, 0.531);
    for (let i = 0; i < 2; i++) s.at(0.623 + 0.184 * i, () => {
      glint(s, index.end.getWorldPosition(new THREE.Vector3()), { color: '#BDEBFF', size: 0.177 });
    });
    s.drop(finger, 0.897, 0.111);
  },

  /* ── epics: small set pieces ─────────────────────────────────────────── */

  // Shigaraki — five fingers press the stone: Decay. The disc cracks out from the handprint, the stone turns to dust that climbs into the air, GAME OVER.
  'tomura-shigaraki': (s) => {
    const at = floorAt(s, -0.62, 0.42, 0.016);
    const mark = sprite(s, { w: 1.1, at, floor: true, blend: 'alpha', opacity: 0, draw: drawDecayHand });
    mark.mesh.rotation.z = -0.5;
    s.tl.to(mark.mat, { opacity: 1, duration: 0.051 }, 0.131);
    const palm = miniature(s, at);
    const fwd = s.toCam.clone().setY(0).normalize();
    const down = new THREE.Vector3(0, -1, 0);
    const side = new THREE.Vector3().crossVectors(fwd, down);
    palm.carrier.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, fwd, down));
    palm.carrier.scale.setScalar(1.775);
    const touch = hand(s, palm.pivot, '#AD9994', '#362232');
    touch.pose(0, 0.234, 0);
    palm.rod('#A7958E', [0, -0.468, -0.216], [0, -0.211, -0.012], 0.095, 0.089);
    palm.rod('#322833', [0, -0.491, -0.234], [0, -0.349, -0.125], 0.127, 0.113);
    palm.rod('*#B57847', [0, -0.354, -0.13], [0, -0.323, -0.106], 0.111);
    palm.pivot.rotation.set(0.411, -0.448, -0.514, 'ZXY');
    palm.pivot.position.set(-0.233, -0.153, -0.769);
    palm.show(0, 0.57, 0.079);
    s.tl.to(palm.pivot.position, { x: 0, z: -0.069, duration: 0.126, ease: 'power2.in' }, 0);
    s.tl.to(palm.pivot.rotation, { x: 0, y: 0, duration: 0.126, ease: 'power1.in' }, 0);
    // Flatten each finger to its own pad height. The thumb lands last.
    [...touch.fingers, touch.thumb].forEach(({ base, joints, end }, i) => {
      const t = 0.099 + i * 0.01;
      const length = [0.269, 0.286, 0.264, 0.199, 0.194][i]!;
      const r = [0.026, 0.026, 0.025, 0.023, 0.036][i]!;
      const bend = Math.asin((0.069 - base.position.z - r) / length);
      const spread = i === 4 ? 1.174 : base.rotation.z;
      base.rotation.set(-0.406, 0, spread, 'ZXY');
      if (i === 4) joints[1]!.rotation.x = 0;
      s.tl.to(base.rotation, { x: bend, duration: 0.093, ease: 'power2.in' }, t - 0.093);
      s.at(Math.max(0.126, t), () => {
        const p = end.getWorldPosition(new THREE.Vector3()).setY(at.y + 0.013);
        s.fx.sphere(p, { radius: 0.073, duration: 0.17, color: '#CC1E27', grow: 0.037, intensity: 1.6 });
      });
      s.tl.to(base.rotation, { x: 1.074, duration: 0.196, ease: 'sine.inOut' }, 0.303 + 0.024 * i);
      s.tl.to(joints[1]!.rotation, { x: 1.334, duration: 0.15 }, 0.357 + 0.021 * i);
    });
    s.tl.to(palm.pivot.position, { x: -0.134, y: -0.012, z: -0.818, duration: 0.436, ease: 'power1.in' }, 0.234);
    s.tl.to(palm.pivot.rotation, { x: -0.965, y: -0.807, z: 0.387, duration: 0.375 }, 0.299);
    const mosaic = miniature(s, at);
    mosaic.carrier.quaternion.copy(palm.carrier.quaternion);
    for (let i = 0; i < 17; i++) {
      const angle = Math.PI * 2 * i / 17;
      const a = angle + Math.PI * 2 / 17;
      const x = 0.353 * Math.cos(angle), y = 0.353 * Math.sin(angle);
      const start = 0.151 + (1 + Math.cos(a)) * 0.084;
      const slab = mosaic.cut(i % 3 ? '#6A6470' : '#9D8F87', [x, y, -0.009],
        [[-0.21, -0.026], [0.169, -0.097], [0.244, 0.005], [0.144, 0.089], [-0.16, 0.041]], 0.043);
      slab.rotation.z = angle;
      slab.visible = false;
      s.tl.set(slab, { visible: true }, start);
      s.tl.to(slab.position, { x: x * 2.44, y: y * 2.44, z: -0.796 - (i % 5) * 0.152, duration: 0.438, ease: 'power2.in' }, start);
      s.tl.to(slab.rotation, { x: 2.212 * Math.sin(a), z: angle + 1.573, duration: 0.384 }, start);
      s.tl.to(slab.scale, { x: 0.037, y: 0.012, z: 0.037, duration: 0.368, ease: 'power1.in' }, start + 0.046);
    }
    s.drop(mosaic.carrier, 0.664, 0.138);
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
    s.drop(mark.obj, 0.78, 0.2);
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
      s.fx.light(s.p(0, 0.3, -0.4), { color: '#C8102E', intensity: 13.716, attack: 0.1, duration: 0.9, distance: 5 });
      s.fx.shake(0.1);
    });
    s.at(0.36, () => s.fx.shake(0.12));
    s.at(0.6, () => s.fx.shake(0.1));
    sfx(s, 0, 'mythic_void', 0.35, 0.7);
    s.drop(sw.obj, 1.0, 0.2);
    // The rolling damage counter stops at one. A pixel heart comes
    // together as the three drums reverse on the prayer cue.
    const calm = s.ctx.sm.rig.calm;
    const counter = miniature(s, s.p(s.fit(-1.086, -0.812), 0.181, 0.094));
    counter.carrier.scale.setScalar(s.fit(1.11, 0.877));
    counter.box('#E2DBDF', [0, 0, -0.101], [0.628, 0.397, 0.099]);
    counter.box('#120B1B', [0, 0, -0.024], [0.597, 0.369, 0.074]);
    counter.print((c, w, h) => {
      text(c, 'HP', { x: w / 2, y: h / 2, size: h * 0.921, font: 'mono', weight: 900, fill: '#FFDFDA' });
    }, [-0.168, 0.109, 0.162], 0.196, 0.093);
    // Only the curved viewing window is exposed. Feed a strip of
    // numbers through it, so the off-screen digits never protrude.
    const strip = canvasTex(s, (c, w) => {
      c.fillStyle = '#09060C'; c.fillRect(0, 0, w, w * 10);
      for (let i = 0; i < 10; i++)
        text(c, String(i), { x: w / 2, y: w * (0.517 + i), size: w * 0.937, font: 'mono', weight: 900, fill: '#F6EFF1' });
    }, 128, 10);
    const numbers = spriteMat(s, strip, { blend: 'alpha' });
    for (let i = 0; i < 3; i++) {
      const geo = new THREE.PlaneGeometry(0.144, 0.153, 1, 8);
      const pos = geo.getAttribute('position');
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      uv.setUsage(THREE.DynamicDrawUsage);
      const drum = counter.part(geo, numbers, [-0.174 + i * 0.174, -0.047, 0.127]);
      drum.renderOrder = 29;
      for (let k = 0; k < pos.count; k++) pos.setZ(k, 0.021 * Math.sin((k >> 1) * Math.PI / 8));
      const n = [1, 4, 9][i]!;
      const roll = { digit: n };
      const tick = () => {
        for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (roll.digit + (k >> 1) / 8) * 0.1);
        uv.needsUpdate = true;
      };
      tick();
      s.tl.to(roll, { digit: i === 2 ? 1 : 0, duration: 0.246 + i * 0.071, ease: STEPS(calm ? 3 : n + 4), onUpdate: tick }, 0.127 + 0.057 * (2 - i));
      s.tl.to(roll, { digit: n, duration: 0.163 + 0.036 * i, ease: 'power2.out', onUpdate: tick }, 0.722);
    }
    for (const d of [-1, 1]) {
      counter.box('#150F1C', [0, d > 0 ? 0.104 : -0.15, 0.144], [0.566, d > 0 ? 0.143 : 0.047, 0.023]);
      counter.box('#F1EDE5', [0, -0.047 + 0.083 * d, 0.159], [0.541, 0.011, 0.017]);
    }
    const health = new THREE.Group();
    counter.pivot.add(health);
    health.position.set(0.019, 0.102, 0.174);
    counter.box('+#EE2F48', [0.122, 0, 0], [0.244, 0.034, 0.009], health);
    s.tl.to(health.scale, { x: 0.058, duration: 0.374, ease: STEPS(8) }, 0.141);
    s.tl.to(health.scale, { x: 1, duration: 0.19, ease: STEPS(5) }, 0.714);
    counter.show(0.017, 0.953, 0.118);
    const heart = miniature(s, s.p(s.fit(1.021, 0.798), 0.161, 0.163));
    heart.carrier.scale.setScalar(s.fit(1.04, 0.862));
    const pixels = ['.##.##.', '#######', '#######', '.#####.', '..###..', '...#...'];
    let n = 0;
    for (const [j, line] of pixels.entries()) {
      for (let k = 0; k < line.length; k++) {
        if (line[k] !== '#') continue;
        const x = (k - 3) * 0.086;
        const y = (2.5 - j) * 0.086;
        const px = heart.box(j === 1 && (k === 1 || k === 2) ? '#FFF3D6' : '#C31126', [x, y, 0], [0.084, 0.084, 0.116]);
        const light = heart.box('#EEA340', [x, y, 0.067], [0.069, 0.069, 0.013]);
        light.visible = false;
        const a = n * 2.419;
        const z = n % 3 * 0.061;
        const t = 0.233 + (n % 11) * 0.019;
        s.tl.fromTo(px.position, { x: 0.471 * Math.cos(a), y: 1.074 * Math.sin(a), z: -z },
          { x, y, z: 0, duration: 0.261, ease: STEPS(calm ? 4 : 9) }, t);
        s.tl.fromTo(px.rotation, { z: a % 2, y: 1.31 }, { z: 0, y: 0, duration: 0.247 }, t);
        s.tl.set(light, { visible: true }, 0.718 + 0.016 * (5 - j));
        n++;
      }
    }
    heart.show(0.102, 0.942, 0.194);
    s.tl.to(heart.pivot.scale, { x: 1.24, y: 1.24, duration: 0.086, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.714);
    // red static flecks
    burst(s, { count: 30, at: s.p(0, 0.3, -0.4), spread: [1.4, 1.0, 0.1], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.05, 0.25] }, life: [0.1, 0.25], size: [0.02, 0.04], color: ['#FF2A3A', '#1A0508', '#FFFFFF'], shape: 'square', intensity: [1.4, 2.4], delay: [0, 0.8] });
    emblem(s, drawEBText(['YOU CANNOT GRASP THE TRUE', "FORM OF GIYGAS' ATTACK!"]), {
      t: 0.16,
      w: 1.75,
      aspect: 0.27,
      px: 512,
      at: s.p(0, -0.97, 0.35),
      blend: 'alpha',
      pop: 0.06,
      ease: STEPS(2),
      hold: 0.62,
    });
    sfx(s, 0.16, 'ui_click', 0.4, 0.7);
    // ...and the only answer: pray (a soft rise of golden light)
    s.at(0.7, () => motes(s, s.p(0, -0.5, 0.2), { color: ['#FFE9A8', '#FFFFFF'], count: 18, spread: [0.6, 0.2, 0.2], speed: [0.4, 1.0], gravity: -0.6, shape: 'star' }));
    word(s, 'PREGA.', { t: 0.72, w: 0.65, at: s.p(s.fit(1.022, 0.817), 0.756, 0.203), fill: '#FFF4D0', stroke: '#1A0508', hold: 0.3 });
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
    // the copies multiply
    const lens = s.fx.track(shapeGeo(SMITH_LENS, 0.009, 0.002));
    const spots: [number, number, number][] = [
      [0, 1.03, -0.07], [-0.99, 0.59, 0.0], [1.01, 0.55, 0.0], [-0.92, -0.42, 0.12], [0.94, -0.38, 0.12],
      [-1.4, 0.08, -0.23], [1.4, 0.04, -0.23],
    ];
    spots.forEach(([side, y, z], i) => {
      const x = side * s.fit(1, i > 4 ? 0.737 : 0.875);
      const g = rig(s, s.p(x, y, z));
      const m = parts(s, g);
      const glass = solidMat(s, '#0B1C16', { metal: 0.68, rough: 0.12, emissive: '#063A2D', emissiveIntensity: 0.39 });
      const scale = s.fit(i === 0 ? 2.43 : 2.18, i === 0 ? 2.06 : 1.66);
      const t = 0.16 + i * 0.07;
      m.rod('*#B5D9C3', [-0.036, 0.017, 0], [0.036, 0.017, 0], 0.008);
      for (const dir of [-1, 1]) {
        const half = new THREE.Group();
        g.add(half);
        half.scale.x = dir;
        half.rotation.y = 0.17 * dir;
        m.part(lens, glass, [0.104, 0, 0], half);
        m.rod('*#8CD4A9', [0.026, 0.034, 0], [0.19, 0.043, 0], 0.006, 0.006, half);
        m.rod('*#728F86', [0.184, 0.03, 0], [0.18, 0.017, -0.256], 0.009, 0.006, half);
        m.rod('*#333F36', [0.18, 0.017, -0.256], [0.175, -0.045, -0.308], 0.008, 0.006, half);
        m.rod('+#779D8A', [0.116, -0.02, 0.008], [0.14, 0.031, 0.008], 0.006, 0.003, half);
        m.rod('+#62A182', [0.131, -0.02, 0.008], [0.155, 0.031, 0.008], 0.002, 0.002, half);
      }
      g.rotation.y = Math.sign(side) * 0.83;
      s.tl.to(g.rotation, { y: -Math.sign(side) * 0.25, x: -0.14, duration: 0.22, ease: STEPS(5) }, t);
      popIn(s, g, t, 0.092, scale, STEPS(3));
      s.at(t + 0.075, () => glint(s, g.localToWorld(new THREE.Vector3(0.135, 0.029, 0.018)),
        { color: '#B9FFD6', size: i === 0 ? 0.27 : 0.16 }));
      if (i % 2 === 1) sfx(s, t, 'stat_tick', 0.3, 0.8 + i * 0.05);
      s.drop(g, 0.92 + i * 0.015, 0.14);
    });
    word(s, 'MISTER ANDERSON...', { t: 0.58, w: 1.55, where: 'below', fill: '#D8FFE6', stroke: '#06140C', halo: '#00E676', font: 'mono', hold: 0.48 });
    streaks(s, s.p(0, 1.2, -0.5), [0, -1, 0], { count: 10, spread: [1.4, 0.2, 0.1], color: ['#00E676', '#B9FFD6'], speed: [4, 7], life: [0.15, 0.3] });
  },
};

export default SET;
