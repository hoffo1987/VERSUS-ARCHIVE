import * as THREE from 'three/webgpu';
import { miniature, parts } from './miniature';
import { hand } from './hand';
import { chainAlong } from './chain';
import { drape } from '../../entrances/epic/cloth';
import {
  type Draw,
  type Rng,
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
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "impact" (see ../kit.ts for the contract).
 *
 * The IMPACT archetype already owns the meteor drop, the disc fissures, the dust ring and the
 * seismic hop of the table: these flourishes fire at its `sig` label (second touchdown, the slab
 * rising to its hover) and add each brawler's own prop, gesture or gag around the slab.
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

/** A stage plus an inner group free to rotate / scale in slab-plane axes (swings, whips, sweeps). */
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

/** World direction from slab-plane components. */
function dir(s: Sig, x: number, y: number, z = 0): THREE.Vector3 {
  return V().addScaledVector(s.right, x).addScaledVector(s.up, y).addScaledVector(s.toCam, z).normalize();
}

/** Current world position of `obj` (or of a point in its local space). */
function worldOf(obj: THREE.Object3D, local?: THREE.Vector3): THREE.Vector3 {
  obj.updateWorldMatrix(true, false);
  return local ? obj.localToWorld(local.clone()) : obj.getWorldPosition(V());
}

/** Plane showing only the u0..u1 slice of its texture (two glyphs in one canvas). */
function cellGeo(w: number, h: number, u0: number, u1: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setX(i, uv.getX(i) > 0.5 ? u1 : u0);
  uv.needsUpdate = true;
  return g;
}

interface Quads {
  root: THREE.Group;
  objs: THREE.Group[];
  meshes: THREE.Mesh[];
  mat: THREE.MeshBasicNodeMaterial;
}

/** `count` billboarded quads sharing one texture + material, parked at scale 0 (scale them to show / hide). */
function quads(
  s: Sig,
  map: THREE.Texture,
  count: number,
  w: number,
  h: number,
  o: { cell?: readonly [number, number]; blend?: 'add' | 'alpha'; color?: THREE.ColorRepresentation } = {},
): Quads {
  const mat = spriteMat(s, map, { blend: o.blend ?? 'alpha', color: o.color });
  const geo = s.fx.track(o.cell ? cellGeo(w, h, o.cell[0], o.cell[1]) : new THREE.PlaneGeometry(w, h));
  const root = s.fx.add(new THREE.Group());
  const objs: THREE.Group[] = [];
  const meshes: THREE.Mesh[] = [];
  for (let i = 0; i < count; i++) {
    const g = new THREE.Group();
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.renderOrder = 31;
    g.add(m);
    g.scale.setScalar(0.001);
    root.add(g);
    s.billboard(g);
    objs.push(g);
    meshes.push(m);
  }
  return { root, objs, meshes, mat };
}

/** Rounded-rect path (call fill / stroke after). */
function rrect(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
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


/** JoJo atlas: left cell Star Platinum's fist (front view, impact lines), right cell a menacing ゴ. */
const drawJojoAtlas: Draw = (c, w, h) => {
  c.save();
  c.translate(h / 2, h / 2);
  c.scale(h / 256, h / 256);
  c.strokeStyle = 'rgba(232,222,255,0.9)';
  c.lineWidth = 5;
  c.beginPath();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU;
    c.moveTo(Math.cos(a) * 94, Math.sin(a) * 94);
    c.lineTo(Math.cos(a) * 124, Math.sin(a) * 124);
  }
  c.stroke();
  glow(c, '#A98BFF', 22, () => {
    c.fillStyle = '#5E4CC0';
    rrect(c, -66, -54, 132, 112, 28);
    c.fill();
  });
  c.fillStyle = '#8A7CEB';
  for (let i = 0; i < 4; i++) {
    c.beginPath();
    c.ellipse(-48 + i * 32, -36, 17, 15, 0, 0, TAU);
    c.fill();
  }
  c.strokeStyle = '#2D2170';
  c.lineWidth = 4;
  c.beginPath();
  for (let i = 1; i < 4; i++) {
    c.moveTo(-64 + i * 32, -42);
    c.lineTo(-64 + i * 32, 10);
  }
  c.stroke();
  c.fillStyle = '#4B3BA6';
  rrect(c, -60, 14, 96, 34, 16);
  c.fill();
  c.strokeStyle = '#D8CCFF';
  c.lineWidth = 3;
  rrect(c, -66, -54, 132, 112, 28);
  c.stroke();
  c.restore();
  text(c, 'ゴ', { x: w * 0.75, y: h / 2, size: h * 0.8, font: 'cjk', weight: 900, fill: '#B99BFF', stroke: '#1E0F3D', lineWidth: h * 0.07, skew: -0.12 });
};

/** Big Dipper (Hokuto Shichisei) in slab-plane units, centred on its sprite: Alkaid → Dubhe. */
const DIPPER: readonly (readonly [number, number])[] = [
  [-0.81, 0.36],
  [-0.45, 0.26],
  [-0.14, 0.16],
  [0.17, 0.04],
  [0.25, -0.3],
  [0.79, -0.36],
  [0.81, 0.06],
];
const DIPPER_PATH = [0, 1, 2, 3, 4, 5, 6, 3] as const;

/** Gungi board: 9×9 grid in ivory over a faint wood wash. */
const drawGungi: Draw = (c, w, h) => {
  const m = w * 0.06;
  c.fillStyle = 'rgba(150,112,62,0.45)';
  c.fillRect(m, m, w - 2 * m, h - 2 * m);
  c.strokeStyle = '#E5D8B0';
  c.lineWidth = w * 0.012;
  c.beginPath();
  for (let i = 0; i <= 9; i++) {
    const p = m + ((w - 2 * m) * i) / 9;
    c.moveTo(p, m);
    c.lineTo(p, h - m);
    c.moveTo(m, p);
    c.lineTo(w - m, p);
  }
  c.stroke();
  c.lineWidth = w * 0.022;
  c.strokeRect(m, m, w - 2 * m, h - 2 * m);
};

/** Yuji's Black Flash: black lightning with a red corona (paths fixed by the character's rng). */
function drawBlackFlash(rng: Rng): Draw {
  return (c, w, h) => {
    const cx = w / 2;
    const cy = h / 2;
    const arms: [number, number][][] = [];
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * TAU + rng() * 0.6;
      const len = w * (0.3 + rng() * 0.18);
      const pts: [number, number][] = [[cx, cy]];
      for (let j = 1; j <= 5; j++) {
        const r = (len * j) / 5;
        const off = (rng() - 0.5) * w * 0.08;
        pts.push([cx + Math.cos(a) * r - Math.sin(a) * off, cy + Math.sin(a) * r + Math.cos(a) * off]);
      }
      arms.push(pts);
    }
    const stroke = () => {
      c.beginPath();
      for (const pts of arms) {
        pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
      }
      c.stroke();
    };
    c.save();
    c.shadowColor = '#FF1E1E';
    c.shadowBlur = 18;
    c.strokeStyle = '#080203';
    c.lineWidth = w * 0.024;
    stroke();
    c.restore();
    c.strokeStyle = '#FF4A3A';
    c.lineWidth = w * 0.006;
    stroke();
  };
}

/** Yujiro's Ogre: a demon face sculpted by back muscles, with burning eyes. */
const ONI_EYE: readonly [number, number] = [34 / 256, 30 / 256];
const drawOni: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, 'rgba(198,40,40,0.7)', 26, () => {
      c.fillStyle = '#2A0A0A';
      c.beginPath();
      c.moveTo(-110, -40);
      c.quadraticCurveTo(-100, -112, 0, -114);
      c.quadraticCurveTo(100, -112, 110, -40);
      c.quadraticCurveTo(120, 60, 60, 110);
      c.quadraticCurveTo(0, 130, -60, 110);
      c.quadraticCurveTo(-120, 60, -110, -40);
      c.fill();
    });
    c.fillStyle = '#5E1414';
    for (const sx of [-1, 1]) {
      c.beginPath();
      c.moveTo(sx * 8, -42);
      c.quadraticCurveTo(sx * 50, -80, sx * 100, -46);
      c.quadraticCurveTo(sx * 56, -52, sx * 8, -26);
      c.fill();
    }
    c.fillStyle = 'rgba(142,36,32,0.85)';
    for (const sx of [-1, 1]) {
      c.beginPath();
      c.ellipse(sx * 60, 30, 30, 44, sx * 0.3, 0, TAU);
      c.fill();
    }
    c.strokeStyle = '#5E1414';
    c.lineWidth = 6;
    c.beginPath();
    c.moveTo(0, -30);
    c.lineTo(0, 54);
    c.stroke();
    c.fillStyle = '#120404';
    c.beginPath();
    c.moveTo(-48, 62);
    c.quadraticCurveTo(0, 100, 48, 62);
    c.quadraticCurveTo(0, 78, -48, 62);
    c.fill();
    for (const sx of [-1, 1]) poly(c, [[sx * 30, 67], [sx * 18, 69], [sx * 25, 88]], { fill: '#E0D2C0' });
    glow(c, '#FF3A1A', 18, () => {
      for (const sx of [-1, 1]) poly(c, [[sx * 12, -24], [sx * 54, -40], [sx * 44, -16]], { fill: '#FFB08A' });
    });
  });

/** Treaty seal: red hanko impression reading 範馬. */
const drawSeal: Draw = (c, w, h) => {
  c.fillStyle = '#B71C1C';
  rrect(c, w * 0.08, h * 0.08, w * 0.84, h * 0.84, w * 0.06);
  c.fill();
  c.strokeStyle = '#F7E9E0';
  c.lineWidth = w * 0.03;
  rrect(c, w * 0.15, h * 0.15, w * 0.7, h * 0.7, w * 0.03);
  c.stroke();
  text(c, '範馬', { x: w / 2, y: h / 2, size: w * 0.3, font: 'cjk', weight: 900, fill: '#F7E9E0' });
};


/** Hardened nanomachine skin: hex plates with hot red seams, fading out radially. */
const drawHexLattice: Draw = (c, w, h) => {
  const r = w / 15;
  const dx = r * Math.sqrt(3);
  const dy = r * 1.5;
  glow(c, '#FF3A1A', 8, () => {
    for (let row = -1; row * dy < h + r; row++) {
      for (let col = -1; col * dx < w + dx; col++) {
        const x = col * dx + (row % 2 ? dx / 2 : 0);
        const y = row * dy;
        const d = Math.hypot(x - w / 2, y - h / 2) / (w * 0.5);
        if (d > 1) continue;
        c.globalAlpha = Math.pow(1 - d, 0.7);
        poly(c, ngonPts(x, y, r * 0.9, 6), { fill: '#16171D', stroke: '#FF4A26', lineWidth: 2.5 });
      }
    }
  });
  c.globalAlpha = 1;
};

/** Shao Kahn's horned skull helmet, eyes burning. */
const KAHN_EYE: readonly [number, number] = [28 / 256, 10 / 256];
const drawKahnSkull: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    const bone = '#D8CBB0';
    glow(c, 'rgba(251,192,45,0.55)', 22, () => {
      c.fillStyle = bone;
      for (const sx of [-1, 1]) {
        c.beginPath();
        c.moveTo(sx * 48, -46);
        c.quadraticCurveTo(sx * 110, -60, sx * 118, -122);
        c.quadraticCurveTo(sx * 92, -84, sx * 40, -18);
        c.fill();
      }
      c.beginPath();
      c.ellipse(0, -30, 70, 72, 0, 0, TAU);
      c.fill();
      poly(c, [[-62, -4], [-50, 50], [-26, 80], [26, 80], [50, 50], [62, -4]], { fill: bone });
    });
    c.fillStyle = '#7A5A22';
    c.fillRect(-70, -50, 140, 9);
    c.fillStyle = '#140C08';
    for (const sx of [-1, 1]) {
      c.beginPath();
      c.ellipse(sx * KAHN_EYE[0] * 256, -12, 20, 16, sx * 0.25, 0, TAU);
      c.fill();
    }
    poly(c, [[-8, 18], [8, 18], [0, 34]], { fill: '#140C08' });
    c.strokeStyle = '#5A4A3A';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(-32, 58);
    c.lineTo(32, 58);
    for (let i = -3; i <= 3; i++) {
      c.moveTo(i * 9, 48);
      c.lineTo(i * 9, 70);
    }
    c.stroke();
    glow(c, '#FF2A10', 14, () => {
      c.fillStyle = '#FF6A3A';
      for (const sx of [-1, 1]) {
        c.beginPath();
        c.arc(sx * KAHN_EYE[0] * 256, -KAHN_EYE[1] * 256, 6, 0, TAU);
        c.fill();
      }
    });
  });

/** FF menu window reading LIMIT. */
const drawLimitLabel: Draw = (c, w, h) => {
  const g = c.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#3A4FB8');
  g.addColorStop(1, '#0E1650');
  c.fillStyle = g;
  rrect(c, 4, 4, w - 8, h - 8, h * 0.18);
  c.fill();
  c.strokeStyle = '#E8ECF8';
  c.lineWidth = 4;
  c.stroke();
  text(c, 'LIMIT', { x: w / 2, y: h / 2 + 2, size: h * 0.55, font: 'mono', weight: 700, fill: '#FFFFFF' });
};

/** Left half of a bat silhouette; the canvas' right edge is the bat's spine (mirror for the other half). */
const drawBatHalf: Draw = (c, w) => {
  const s = w / 256;
  const pts: [number, number][] = [
    [256, 96],
    [240, 66],
    [228, 98],
    [172, 94],
    [92, 82],
    [8, 104],
    [40, 126],
    [70, 120],
    [92, 150],
    [130, 140],
    [162, 168],
    [200, 150],
    [232, 184],
    [256, 204],
  ];
  glow(c, '#A8B6C8', 10, () => poly(c, pts.map(([x, y]) => [x * s, y * s] as [number, number]), { fill: '#2B2F36' }));
};

/** Popeye's anchor tattoo. */
const drawAnchor: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    const ink = '#1E3A8A';
    for (const [col, lw] of [['#F2EDE4', 34], [ink, 20]] as const) {
      c.strokeStyle = col;
      c.lineWidth = lw;
      c.beginPath();
      c.moveTo(0, -84);
      c.lineTo(0, 94);
      c.moveTo(-46, -54);
      c.lineTo(46, -54);
      c.moveTo(-84, 30);
      c.quadraticCurveTo(-70, 96, 0, 96);
      c.quadraticCurveTo(70, 96, 84, 30);
      c.stroke();
      c.beginPath();
      c.arc(0, -104, 18, 0, TAU);
      c.stroke();
    }
    for (const sx of [-1, 1]) poly(c, [[sx * 100, 42], [sx * 84, 10], [sx * 64, 44]], { fill: ink, stroke: '#F2EDE4', lineWidth: 5 });
  });

/** The show's title card. */
const drawTitleCard: Draw = (c, w, h) => {
  text(c, 'INVINCIBLE', { x: w / 2 + 6, y: h / 2 + 6, size: h * 0.78, font: 'display', weight: 700, fill: '#0B2A5A', maxWidth: w * 0.94 });
  text(c, 'INVINCIBLE', { x: w / 2, y: h / 2, size: h * 0.78, font: 'display', weight: 700, fill: '#FFE100', stroke: '#1E5AA8', lineWidth: h * 0.06, maxWidth: w * 0.94 });
};

/** A punch's blood splat: ragged blob, flung droplets and a couple of drips. */
const SPLAT_DROPS: readonly (readonly [number, number, number])[] = [
  [-92, -40, 11],
  [-70, -86, 8],
  [84, -62, 12],
  [102, 18, 8],
  [-100, 46, 9],
  [56, 92, 10],
  [-30, 104, 7],
  [10, -108, 9],
];
const drawSplat: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    c.fillStyle = '#9E0F1A';
    c.beginPath();
    for (let i = 0; i <= 20; i++) {
      const a = (i / 20) * TAU;
      const r = i % 2 ? 44 + ((i * 13) % 9) : 58 + ((i * 29) % 21);
      if (i) c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      else c.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    c.closePath();
    c.fill();
    for (const [x, y, r] of SPLAT_DROPS) {
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
    c.lineWidth = 9;
    c.strokeStyle = '#9E0F1A';
    c.beginPath();
    c.moveTo(-18, 40);
    c.lineTo(-22, 96);
    c.moveTo(22, 44);
    c.lineTo(26, 78);
    c.stroke();
    c.fillStyle = '#D61A2A';
    c.beginPath();
    c.ellipse(-12, -14, 26, 18, -0.4, 0, TAU);
    c.fill();
  });

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Baki Hanma — his imaginary praying mantis looms behind the slab and lands its scythes first (he loses, as ever); a counter-punch bursts it to dust.
  'baki-hanma': (s) => {
    const bone = s.c.secondary;
    // The insect leans in first. Only the last few frames of the sweep
    // snap the spined tibiae shut against the thicker femora.
    const m = miniature(s, s.p(s.fit(-1.364, -1.047), 0.054, -0.041));
    const joint = (p: THREE.Object3D, x: number, y: number, z: number) => {
      const o = new THREE.Group();
      p.add(o); o.position.set(x, y, z);
      return o;
    };
    const green = '#6F9B47', ivory = '#DEEB98', belly = '#BCDB68';
    m.ball(green, [-0.072, -0.305, 0], [0.139, 0.363, 0.093]).rotation.z = -0.285;
    m.rod(belly, [0, -0.032, 0], [0.058, 0.406, 0], 0.082, 0.058);
    m.ball(green, [0.02, 0.195, 0], [0.095, 0.209, 0.074]).rotation.z = -0.135;
    const head = joint(m.pivot, 0.087, 0.471, 0);
    m.cut(belly, [0, 0, 0.03], [[-0.166, 0.059], [-0.12, 0.116], [0.121, 0.119], [0.165, 0.05],
      [0.036, -0.11], [-0.044, -0.11]], 0.11, head);
    const claws: THREE.Group[] = [];
    for (const dir of [-1, 1]) {
      const half = joint(head, 0, 0, 0);
      half.scale.x = dir;
      m.ball('*#ABDC4F', [0.136, 0.049, 0.08], [0.073, 0.083, 0.051], half);
      m.ball('#18261B', [0.152, 0.04, 0.122], [0.031, 0.036, 0.014], half);
      m.ball('+#FDFFBF', [0.148, 0.057, 0.137], [0.01, 0.01, 0.006], half);
      m.rod('#476827', [0, -0.125, 0.102], [0.071, -0.027, 0.066], 0.01, 0.04, half);
      const antenna = joint(half, 0.057, 0.102, 0.054);
      m.rod(ivory, [0, 0, 0], [0.088, 0.225, -0.051], 0.01, 0.007, antenna);
      m.rod(ivory, [0.088, 0.225, -0.051], [0.237, 0.34, -0.15], 0.007, 0.002, antenna);
      s.tl.to(antenna.rotation, { z: 0.31 + dir * 0.22, yoyo: true, repeat: 2, duration: 0.165 }, 0.052);
      for (let j = 0; j < 2; j++) {
        const leg = joint(m.pivot, -0.022 - 0.041 * j, -0.067 - 0.118 * j, 0);
        const x = dir * (0.353 + 0.066 * j), z = 0.13 - j * 0.35;
        m.rod(green, [0, 0, 0], [x, 0.165 - 0.17 * j, z], 0.031, 0.023, leg);
        m.rod(belly, [x, 0.165 - 0.17 * j, z], [x * 1.21, -0.544, z * 1.7], 0.017, 0.007, leg);
        s.tl.to(leg.rotation, { z: -0.29 * dir, x: 0.44, duration: 0.267 }, 0.21 + j * 0.019);
      }
      const coxa = joint(m.pivot, 0.034 + dir * 0.048, 0.29, 0.02);
      coxa.rotation.z = dir * 0.958;
      m.rod(green, [0, 0, 0], [0, -0.447, 0.16], 0.053, 0.032, coxa);
      const femur = joint(coxa, 0, -0.447, 0.16);
      femur.rotation.z = dir * -1.053;
      m.ball(belly, [0, 0.221, 0], [0.064, 0.254, 0.05], femur);
      const tibia = joint(femur, 0, 0.46, 0.022);
      tibia.rotation.z = dir * 0.487;
      m.rod(ivory, [0, 0, 0], [0, -0.43, 0.1], 0.034, 0.007, tibia);
      for (let j = 1; j <= 5; j++) m.rod('#FFEBC0', [0, -0.064 * j, 0.015 * j],
        [-dir * (0.068 - j * 0.004), -0.06 * j, 0.015 * j], 0.013, 0.001, tibia);
      const tip = joint(tibia, 0, -0.43, 0.1);
      const t = dir > 0 ? 0.219 : 0.258;
      s.tl.to(coxa.rotation, { z: 1.294 + 0.19 * dir, duration: 0.164, ease: 'power2.inOut' }, t - 0.083);
      s.tl.to(femur.rotation, { z: -2.135 - dir * 0.28, duration: 0.156, ease: 'power1.inOut' }, t - 0.085);
      s.tl.to(tibia.rotation, { z: 2.372, x: -0.42, duration: 0.112, ease: 'power2.out' }, t - 0.031);
      s.tl.to(tibia.rotation, { z: 0.183, x: 0.12, duration: 0.071, ease: 'power3.in' }, t + 0.081);
      claws.push(tip);
      let stop: ((fade?: number) => void) | undefined;
      s.at(t, () => {
        stop = s.fx.trail(tip, { color: '#BADA80', width: 0.062, length: 7, intensity: 1.6 });
      });
      s.at(t + 0.189, () => stop?.(0.096));
    }
    const scale = s.fit(1.096, 0.877);
    m.pivot.rotation.set(-0.061, 0.396, 0.057);
    popIn(s, m.pivot, 0, 0.174, scale, 'power3.out');
    s.tl.to(head.rotation, { z: 0.098, y: -0.12, duration: 0.111 }, 0.074);
    s.tl.to(m.pivot.rotation, { z: -0.251, y: 0.034, duration: 0.143 }, 0.218);
    s.tl.to(m.pivot.rotation, { z: -0.077, duration: 0.132 }, 0.361);
    s.tl.to(m.pivot.position, { x: 0.064, y: 0.083, duration: 0.171 }, 0.204);
    s.at(0.33, () => {
      for (const claw of claws) s.fx.slash(worldOf(claw), { color: bone, angle: -0.9, length: 0.81,
        width: 0.047, duration: 0.14, facing: 'camera', intensity: 2.3 });
      s.fx.sfx('vfx_slash', { volume: 0.3, rate: 1.35 });
    });
    s.at(0.51, () => {
      const hit = worldOf(head);
      sparks(s, hit, { count: 22, color: [s.c.light, '#FFF4E0'], speed: [3, 6] });
      glint(s, hit, { size: 0.5 });
      flakes(s, worldOf(m.pivot), { count: 34, spread: [0.31, 0.66, 0.17], shape: 'shard', color: [bone, green, belly],
        speed: [0.8, 2.6], cone: Math.PI, gravity: 2, life: [0.5, 1.0] });
      s.fx.shake(0.14);
      s.fx.light(hit, { color: s.c.light, intensity: 10, duration: 0.35, distance: 4 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.25 });
    });
    s.tl.to(m.pivot.position, { x: -0.32, y: 0.33, duration: 0.193, ease: 'power2.out' }, 0.51);
    s.tl.to(m.pivot.rotation, { z: 1.135, duration: 0.188 }, 0.51);
    s.drop(m.carrier, 0.51, 0.17);
  },

  // Eren Yeager — the yellow transformation bolt strikes behind the pedestal, steam erupts and the Attack Titan rises out of it, eyes glowing.
  'eren-yeager': (s) => {
    const strike = ground(s, 0, -0.4, 0.02);
    s.at(0, () => {
      s.fx.bolt(s.p(0.25, 3.4, -0.7), strike, { color: '#FFE066', width: 0.06, branches: 3, duration: 0.3, intensity: 4, jitter: 0.12 });
      s.fx.flash('#FFE9A8', 0.2, 0.25);
      s.fx.light(strike, { color: '#FFD84A', intensity: 22, duration: 0.4, distance: 5 });
      sparks(s, strike, { count: 18, color: ['#FFF3B0', '#FFD84A'], speed: [2, 5] });
      s.fx.sfx('vfx_lightning', { volume: 0.4, rate: 0.85 });
    });
    s.at(0.06, () => {
      smoke(s, strike, { count: 18, color: ['#F4EFE6', '#DCD5CA'], spread: 0.4, size: [0.35, 0.6], rise: [1.0, 2.2], opacity: [0.22, 0.38], life: [0.8, 1.3] });
      embers(s, strike, { count: 12, color: ['#FFB067', '#FF7A3C'], spread: 0.4, rise: [0.8, 1.8] });
    });
    // Lift the silhouette clear of the card. The jaw pivots beneath the
    // temples, with a second lag on the hair and breath at the open mouth.
    const m = miniature(s, s.p(s.fit(-1.138, -0.934), -0.117, -0.71));
    const bust = m.pivot;
    const mask = new THREE.Group(), jaw = new THREE.Group();
    bust.add(mask); mask.add(jaw);
    mask.position.set(0, 0.459, 0.007);
    jaw.position.set(0, -0.117, 0.038);
    const dark = '#151619', skin = '#64372A', sinew = '#AD5037';
    m.rod(dark, [0, -0.519, -0.113], [0, 0.23, -0.028], 0.399, 0.187);
    m.rod(dark, [0, -1.166, -0.17], [0, -0.481, -0.113], 0.324, 0.551);
    m.ball(dark, [0, 0.069, -0.129], [0.431, 0.531, 0.298], mask);
    m.ball(skin, [0, 0.09, 0.01], [0.342, 0.406, 0.311], mask);
    m.ball('#28191B', [0, -0.17, 0.05], [0.275, 0.237, 0.206], mask);
    m.ball('#70412E', [0, -0.24, 0.162], [0.172, 0.086, 0.11], jaw);
    m.cut('#935841', [0, -0.05, 0.327], [[0, 0.084], [0.058, -0.095], [-0.047, -0.095]], 0.058, mask);
    const eyes: THREE.Mesh[] = [];
    for (const dir of [-1, 1]) {
      const shoulder = m.ball('#2F201D', [dir * 0.355, -0.472, -0.142], [0.445, 0.217, 0.249]);
      shoulder.rotation.z = -dir * 0.485;
      m.ball('#422824', [dir * 0.243, -0.577, 0.035], [0.288, 0.187, 0.142]).rotation.z = dir * 0.088;
      m.rod('#211D1D', [dir * 0.541, -0.578, -0.159], [dir * 0.721, -1.127, -0.235], 0.193, 0.118);
      m.rod('#653022', [dir * 0.464, -0.439, 0.018], [dir * 0.111, -0.514, 0.17], 0.028, 0.014);
      m.rod('#744031', [dir * 0.091, -0.095, 0.088], [dir * 0.424, -0.431, 0.051], 0.048, 0.083);
      m.rod(skin, [dir * 0.258, 0, 0.062], [dir * 0.084, -0.233, 0.189], 0.071, 0.054, jaw);
      m.rod('#713B2E', [dir * 0.307, 0.077, 0.091], [dir * 0.53, 0.283, -0.062], 0.081, 0.004, mask);
      m.rod(sinew, [dir * 0.281, 0, 0.173], [dir * 0.17, -0.16, 0.204], 0.041, 0.03, mask);
      m.ball(dark, [dir * 0.155, 0.067, 0.285], [0.142, 0.061, 0.042], mask).rotation.z = dir * 0.26;
      const eye = m.ball('+#72FFD0', [dir * 0.151, 0.049, 0.316], [0.095, 0.025, 0.019], mask);
      eye.rotation.z = dir * 0.26;
      eye.scale.y = 0.001;
      s.tl.to(eye.scale, { y: 0.032, duration: 0.071, ease: 'power2.out' }, 0.506);
      eyes.push(eye);
      m.rod('#38221D', [dir * 0.038, 0.071, 0.327], [dir * 0.277, 0.176, 0.247], 0.035, 0.05, mask);
      for (let j = 0; j < 5; j++) {
        const x = dir * (0.046 + 0.063 * j);
        const hair = new THREE.Group(); mask.add(hair);
        hair.position.set(x, 0.474 - j * 0.051, 0.229 - j * 0.041);
        hair.scale.x = dir;
        const length = j < 2 ? 0.332 : 0.612 + 0.088 * j;
        m.cut(j % 2 ? dark : '#292529', [0.143, -length * 0.42, 0.016],
          [[-0.082, 0], [0.061, 0.017], [0.19, -0.132], [0.29, -length], [0.164, -0.342], [0.077, -0.153]], 0.088, hair);
        s.tl.to(hair.rotation, { z: dir * (0.216 + 0.031 * j), duration: 0.24, ease: 'sine.inOut' }, 0.48 + 0.016 * j);
        s.tl.to(hair.rotation, { z: -dir * 0.061, duration: 0.28 }, 0.74 + 0.014 * j);
      }
    }
    for (let i = -4; i <= 4; i++) {
      const x = i * 0.042, z = 0.285 - x * x * 2.45;
      m.rod('#E9CE9B', [x, -0.15, z], [x, -0.212, z], 0.023, 0.016, mask);
      m.rod('#D2B689', [x, -0.173, z - 0.036], [x, -0.1, z - 0.034], 0.022, 0.015, jaw);
    }
    const scale = s.fit(1.09, 0.89);
    popIn(s, bust, 0.083, 0.351, scale, 'power2.out');
    bust.rotation.y = 0.713;
    mask.rotation.x = 0.38;
    s.tl.to(bust.position, { y: 0.355, duration: 0.47, ease: 'power2.out' }, 0.112);
    s.tl.to(mask.rotation, { x: -0.121, y: -0.44, duration: 0.294, ease: 'power1.inOut' }, 0.275);
    s.tl.to(jaw.rotation, { x: 0.805, duration: 0.108, ease: 'power2.in' }, 0.446);
    s.tl.to(jaw.rotation, { x: 0.132, duration: 0.254 }, 0.805);
    s.at(0.56, () => {
      for (const eye of eyes) glint(s, worldOf(eye), { color: '#8CFFE0', size: 0.23 });
      smoke(s, worldOf(jaw, V(0, -0.146, 0.29)), { color: ['#DBD9D3', '#DBC1B2'], count: 7,
        size: [0.09, 0.197], rise: [0.51, 1.036], spread: 0.097, opacity: [0.29, 0.42], life: [0.28, 0.48] });
      s.fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.75 });
    });
    s.drop(m.carrier, 0.92, 0.249);
  },

  // Jotaro Kujo — menacing ゴゴゴ rises at the sides, Star Platinum's fists ORA-barrage the slab's border, and a final ORA rings out behind it.
  'jotaro-kujo': (s) => {
    const tex = canvasTex(s, drawJojoAtlas, 512, 0.5);
    const go = quads(s, tex, 4, 0.42, 0.42, { cell: [0.5, 1] });
    const goAt: readonly (readonly [number, number])[] = [[-0.86, 0.45], [-0.8, -0.2], [0.84, 0.6], [0.88, -0.05]];
    go.objs.forEach((o, i) => {
      const [x, y] = goAt[i]!;
      s.p(x, y, 0.05, o.position);
      const t = i * 0.07;
      s.tl.to(o.scale, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'back.out(2.5)' }, t);
      const end = s.p(x + (x < 0 ? -0.05 : 0.05), y + 0.22, 0.05);
      s.tl.to(o.position, { x: end.x, y: end.y, z: end.z, duration: 0.9, ease: 'none' }, t);
      s.tl.to(go.meshes[i]!.rotation, { z: x < 0 ? 0.12 : -0.12, duration: 0.12, yoyo: true, repeat: 5, ease: 'sine.inOut' }, t);
    });
    s.drop(go.root, 0.95, 0.2);

    // Two articulated arms lead the barrage. The faster ink afterimages
    // are short-lived but the last right hook stays on the page.
    for (const dir of [-1, 1]) {
      const root = stage(s, dir * s.fit(1.021, 0.899), 0.019, 0.14);
      const arm = new THREE.Group();
      root.add(arm);
      const glove = hand(s, arm, '*#7758C5');
      glove.root.scale.x = dir;
      glove.pose([0.977, 0.961, 0.949, 0.99], 0.011, 0.909);
      const cuff = parts(s, arm);
      cuff.rod('#3C3184', [0, -0.371, 0], [0, -0.216, 0], 0.118, 0.088);
      for (let j = 0; j < 3; j++) cuff.rod(j === 1 ? '#22203C' : '*#D8B257',
        [0, -0.261 + j * 0.036, 0], [0, -0.23 + j * 0.036, 0], 0.126);
      for (const f of glove.fingers) cuff.ring('*#D8B257', [0, 0.042, 0], 0.038, 0.009, f.base).rotation.x = Math.PI / 2;
      arm.rotation.set(1.287, -dir * 0.419, -dir * 0.064, 'YXZ');
      arm.scale.setScalar(0.001);
      const hits = dir < 0 ? [0.151, 0.308, 0.448] : [0.223, 0.376, 0.565];
      hits.forEach((t, j) => {
        const final = j === 2 && dir > 0;
        const peak = final ? s.fit(2.146, 1.695) : s.fit(1.641, 1.353);
        const tHit = final ? 0.68 : t + 0.044;
        const y = [0.319, -0.22, 0.144][j]!;
        s.tl.set(arm.position, { x: 0.145 * dir, y: y * dir, z: -0.492 }, t);
        s.tl.to(arm.position, { z: 0.08, x: -0.043 * dir, duration: tHit - t, ease: 'power1.in' }, t);
        s.tl.to(arm.scale, { x: peak, y: peak, z: peak, duration: tHit - t, ease: 'power1.in' }, t);
        s.tl.to(arm.scale, { x: 0.001, y: 0.001, z: 0.001, duration: final ? 0.222 : 0.084, ease: 'power2.in' }, tHit + 0.018);
        s.at(tHit, () => {
          const p = worldOf(arm, V(0, 0.108, 0));
          sparks(s, p, { count: final ? 12 : 5, speed: [1, 3.8], color: ['#C5ADFF', '#FFF1B6'] });
          if (final) s.fx.shockwave(p, { radius: 0.746, color: '#A385FF', facing: 'camera', duration: 0.295 });
        });
      });
      s.drop(root, 0.908, 0.123);
    }
    const fists = quads(s, tex, 8, 0.397, 0.397, { cell: [0, 0.5] });
    const ring: readonly (readonly [number, number])[] = [
      [-0.62, 0.55], [0.64, 0.2], [-0.66, -0.15], [0.6, 0.62], [-0.58, 0.15], [0.66, -0.4], [0.3, 0.9], [-0.3, -0.9],
      [0.62, -0.05], [-0.64, 0.4], [-0.2, 0.92], [0.68, 0.45], [-0.6, -0.5], [0.25, -0.92], [0.6, 0.8], [-0.66, 0.7],
    ];
    ring.forEach(([x, y], i) => {
      const o = fists.objs[i % 8]!;
      const mesh = fists.meshes[i % 8]!;
      const at = s.p(x, y, 0.28);
      const t = 0.16 + i * 0.03;
      const spin = (s.rng() - 0.5) * 0.9;
      s.at(t, () => {
        o.position.copy(at);
        mesh.rotation.z = spin;
      });
      s.tl.fromTo(o.scale, { x: 0.5, y: 0.5, z: 0.5 }, { x: 1, y: 1, z: 1, duration: 0.04, ease: 'power2.out', immediateRender: false }, t);
      s.tl.to(o.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.06, ease: 'power1.in' }, t + 0.06);
      s.at(t + 0.02, () => sparks(s, at, { count: 4, speed: [1.5, 3.5], color: ['#CDBBFF', '#FFF4E0'], size: [0.012, 0.025] }));
    });
    s.drop(fists.root, 0.7, 0.05);
    s.at(0.16, () => s.fx.sfx('clash_hit', { volume: 0.28, rate: 1.9 }));

    const fin = s.p(0, 0.05, -0.3);
    s.at(0.68, () => {
      s.fx.shockwave(fin, { facing: 'camera', radius: 1.5, color: s.c.light, duration: 0.4, thickness: 0.07 });
      s.fx.shock(s.center, { strength: 0.025, radius: 0.5, duration: 0.4 });
      s.fx.shake(0.2);
      s.fx.light(s.p(0.827, 0.32, 0.178), { color: '#9C7BFF', intensity: 9.11, duration: 0.45 });
      s.fx.sfx('mythic_punch', { volume: 0.45, rate: 1.2 });
    });
    word(s, 'オラオラオラ!', { t: 0.58, font: 'cjk', weight: 900, fill: '#E6D8FF', stroke: '#2A1260', halo: '#8F6BFF', skew: -0.12, w: 1.7, hold: 0.28 });
  },

  // Kaido — an azure dragon writhes up behind the slab on a ribbon of wind, then his spiked kanabo comes down: Thunder Bagua, purple lightning on contact.
  kaido: (s) => {
    const ring = stage(s);
    const scales = parts(s, ring);
    const w = s.fit(1.175, 0.959);
    const path = new THREE.CatmullRomCurve3([
      V(-0.219, -0.934, -0.563), V(-w, -0.392, -0.492), V(-w * 0.947, 0.194, -0.811),
      V(0.53, 0.054, -0.931), V(w, 0.513, -0.812), V(w * 0.742, 1.032, -0.542),
      V(-0.426, 1.239, -0.491), V(-w * 1.064, 0.882, -0.319), V(-w * 0.959, 0.475, 0.036),
    ]);
    const head = new THREE.Group();
    ring.add(head);
    const blue = '*#3675AE', gold = '*#E9B654', black = '#30223A';
    scales.ball(blue, [0, 0, 0], [0.226, 0.213, 0.224], head);
    scales.ball('#306391', [0, -0.057, 0.204], [0.144, 0.092, 0.195], head);
    scales.ball('#751E2B', [0, -0.141, 0.162], [0.111, 0.058, 0.171], head);
    const jaw = new THREE.Group();
    head.add(jaw); jaw.position.set(0, -0.15, 0.071);
    scales.ball('#AE7F3F', [0, -0.053, 0.165], [0.122, 0.052, 0.175], jaw);
    for (const dir of [-1, 1]) {
      scales.ball('+#FFBE39', [dir * 0.118, 0.051, 0.174], [0.064, 0.028, 0.031], head).rotation.z = dir * 0.333;
      scales.rod(gold, [dir * 0.068, 0.07, 0.194], [dir * 0.237, 0.169, 0.106], 0.028, 0.046, head);
      scales.rod('#FFE4B1', [dir * 0.101, -0.102, 0.265], [dir * 0.09, -0.237, 0.284], 0.031, 0.001, head);
      scales.rod('#F0D18B', [dir * 0.152, 0.152, -0.043], [dir * 0.293, 0.322, -0.231], 0.061, 0.029, head);
      scales.rod('#F2E2B3', [dir * 0.293, 0.322, -0.231], [dir * 0.276, 0.442, -0.372], 0.031, 0.002, head);
      const curl = new THREE.CatmullRomCurve3([V(dir * 0.079, -0.057, 0.321), V(dir * 0.277, 0.006, 0.342),
        V(dir * 0.343, -0.123, 0.276), V(dir * 0.391, -0.186, 0.127)]);
      scales.part(new THREE.TubeGeometry(curl, 24, 0.013, 6), gold, [0, 0, 0], head);
      for (let i = 0; i < 6; i++) {
        const a = i * 0.447;
        scales.rod(black, [dir * 0.142, 0.132 - i * 0.049, 0.061],
          [dir * (0.25 + 0.118 * Math.sin(a)), Math.cos(a) * 0.302, -0.284], 0.092, 0.004, head);
      }
    }
    const spine = Array.from({ length: 41 }, (_, i) => {
      const o = new THREE.Group();
      ring.add(o);
      const r = 0.145 * (1 - 0.861 * (i / 41) ** 2);
      scales.ball(i % 2 ? blue : '*#416F90', [0, 0, 0], [r, r, 0.132], o);
      scales.ball('*#D6A450', [0, -r * 0.691, 0], [r * 0.815, r * 0.412, 0.105], o);
      if (i % 2 === 0) scales.rod(black, [0, r * 0.881, 0], [0, r * 1.723, -0.131], 0.038, 0.002, o);
      return o;
    });
    const st = { u: 0 };
    const up = V(0, 1, 0), zero = V(), direction = V(), frame = new THREE.Matrix4();
    const look = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.05, 0.328, -0.13));
    const retreat = 0.16 / path.getLength();
    const locate = (object: THREE.Group, u: number) => {
      object.visible = u > 0;
      if (u <= 0) return;
      path.getPointAt(u, object.position);
      path.getTangentAt(u, direction);
      object.quaternion.setFromRotationMatrix(frame.lookAt(direction, zero, up));
    };
    const place = () => {
      locate(head, st.u);
      head.quaternion.slerp(look, THREE.MathUtils.smoothstep(st.u, 0.831, 1));
      spine.forEach((o, i) => locate(o, st.u - (i + 1) * retreat));
    };
    place();
    popIn(s, head, 0, 0.103, s.fit(1, 0.882));
    s.tl.to(jaw.rotation, { x: 0.763, duration: 0.119, yoyo: true, repeat: 1 }, 0.452);
    s.at(0, () => {
      smoke(s, s.p(0, -0.9, -0.5), { count: 6, color: ['#E8F2FA', '#C9D8E4'], size: [0.2, 0.35], opacity: [0.15, 0.25] });
    });
    s.tl.to(st, { u: 1, duration: 0.561, ease: 'power1.inOut', onUpdate: place }, 0);
    s.at(0.579, () => motes(s, worldOf(head), { color: ['#BFE6FF', '#5FB4FF'], count: 16, spread: 0.3 }));
    s.drop(ring, 0.899, 0.257);

    const { root, arm } = pivot(s, s.fit(1.389, 1.14), -0.185, -0.115);
    const grip = parts(s, arm);
    const end = s.fit(1.14, 1.284);
    const target = ground(s, s.fit(0.811, 0.708), 0.256);
    const slam = target.clone().addScaledVector(s.right, Math.cos(end) * 1.29).addScaledVector(s.up, Math.sin(end) * 1.29);
    grip.rod('*#35273F', [-1.226, 0, 0], [0.034, 0, 0], 0.142, 0.051);
    grip.ball('*#807987', [-1.203, 0, 0], [0.094, 0.149, 0.149]);
    for (let i = 0; i < 4; i++) {
      const x = -1.141 + i * 0.146;
      for (let j = 0; j < 5; j++) {
        const a = j * TAU / 5 + i * 0.58, y = Math.cos(a), z = Math.sin(a);
        grip.rod('*#A798C1', [x, y * 0.081, z * 0.081], [x, y * 0.222, z * 0.222], 0.053, 0.002);
      }
    }
    for (let i = 0; i < 6; i++) grip.rod(i === 5 || i === 0 ? gold : '#732D41',
      [-0.065 - i * 0.069, 0, 0], [-0.103 - i * 0.069, 0, 0], 0.081 + i * 0.007);
    arm.rotation.z = -1.226;
    popIn(s, root, 0.25, 0.14);
    s.at(0.42, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.7 }));
    s.tl.to(arm.rotation, { z: -1.53, duration: 0.1, ease: 'power1.out' }, 0.32);
    s.tl.to(arm.rotation, { z: end, duration: 0.152, ease: 'power3.in' }, 0.413);
    s.tl.to(root.position, { x: slam.x, y: slam.y, z: slam.z, duration: 0.168, ease: 'power2.inOut' }, 0.397);
    s.at(0.565, () => {
      const p = target;
      s.fx.bolt(worldOf(jaw, V(0, 0, 0.275)), p, { color: '#6094DE', width: 0.022, branches: 1, duration: 0.151, intensity: 1.963 });
      s.fx.bolt(s.p(0.9, 2.8, -0.4), p, { color: '#996ADD', width: 0.031, branches: 2, duration: 0.195, intensity: 1.934 });
      s.fx.bolt(p, s.p(1.6, -0.4, 0.2), { color: '#FFD36B', width: 0.016, branches: 1, duration: 0.139, intensity: 1.691 });
      sparks(s, p, { count: 26, color: ['#E9D2FF', '#FFD36B'], speed: [2.5, 6] });
      shards(s, p, { count: 12, color: ['#6B5F55', '#9A8E80'] });
      s.fx.light(p, { color: '#B07CFF', intensity: 8.159, duration: 0.333, distance: 5 });
      s.fx.shake(0.22);
      s.fx.shock(p, { strength: 0.022, radius: 0.4, duration: 0.35 });
      s.fx.sfx('mythic_thunder', { volume: 0.45, rate: 0.9 });
    });
    s.tl.to(arm.rotation, { z: end - 0.083, duration: 0.114, ease: 'power2.out', repeat: 1, yoyo: true }, 0.565);
    word(s, '雷鳴八卦', { t: 0.6, font: 'cjk', weight: 900, fill: '#F3D27A', stroke: '#2A1240', halo: '#8A4FD8', w: 1.4, hold: 0.25 });
    s.drop(root, 0.95, 0.2);
  },

  // Katsuki Bakugo — palm blasts crackle around the slab, then two blast-propelled orbs spiral in: Howitzer Impact detonates behind it. 死ね!!
  'katsuki-bakugo': (s) => {
    const orange = '#FF9A1F';
    // The two vents kick independently, then close just as the spiral takes over.
    for (const side of [-1, 1]) {
      const { root, arm } = pivot(s, side * 0.97, -0.13, -0.17);
      const gauntlet = parts(s, arm);
      gauntlet.rod('#23322D', [0, -0.23, 0], [0, 0.16, 0], 0.17, 0.164);
      for (let i = 0; i < 8; i++) {
        const a = i * Math.PI / 4;
        const pad = gauntlet.box('#677A44', [0.151 * Math.sin(a), -0.03, 0.151 * Math.cos(a)], [0.12, 0.35, 0.084]);
        pad.rotation.y = a;
      }
      gauntlet.rod('*#B5ADA8', [0, 0.14, 0], [0, 0.214, 0], 0.193, 0.146);
      gauntlet.rod('+#FF8F18', [0, 0.218, 0], [0, 0.245, 0], 0.124);
      gauntlet.rod('#192824', [0, -0.067, 0], [0, -0.015, 0], 0.201);
      gauntlet.ring('*#E6E0D3', [side * 0.195, 0.127, 0.06], 0.074, 0.016);
      arm.rotation.set(0.35, 0.15, side * 0.68);
      popIn(s, arm, 0, 0.1);
      const phase = side === 1 ? 0.065 : 0;
      s.tl.to(arm.position, { x: 0.08 * side, y: -0.13, duration: 0.065, yoyo: true, repeat: 3 }, phase);
      s.tl.to(arm.rotation, { z: side * 1.65, x: -0.29, duration: 0.27 }, phase + 0.09);
      s.drop(root, 0.35, 0.13);
    }
    const pops: readonly (readonly [number, number])[] = [[-0.7, 0.05], [0.72, 0.3], [-0.66, 0.5], [0.7, -0.2], [-0.74, -0.3]];
    pops.forEach(([x, y], i) => {
      const at = s.p(x, y, 0.15);
      s.at(i * 0.065, () => {
        s.fx.sphere(at, { color: '#FFC266', radius: 0.13, duration: 0.18, mode: 'energy', intensity: 3 });
        sparks(s, at, { count: 7, color: ['#FFE0A0', orange], speed: [2, 4.5] });
        smoke(s, at, { count: 3, color: ['#4A4F55', '#2E3338'], size: [0.12, 0.2], opacity: [0.25, 0.4], life: [0.4, 0.7] });
      });
    });
    s.at(0, () => s.fx.sfx('vfx_flame', { volume: 0.3, rate: 1.6 }));

    const orbs = [0, 1].map(() => prop(s, new THREE.SphereGeometry(0.06, 10, 8), glowMat(s, '#FFD08A', { intensity: 3 }).material));
    for (const o of orbs) o.visible = false;
    const stops: ((fade?: number) => void)[] = [];
    s.at(0.3, () => {
      for (const o of orbs) {
        o.visible = true;
        stops.push(s.fx.trail(o, { color: orange, width: 0.067, length: 11, intensity: 1.65 }));
      }
    });
    orbit(s, orbs, { t: 0.3, dur: 0.38, radius: [1.15, 0.35], speed: 15, center: s.p(0, -0.38, -0.25), axisA: s.right, axisB: s.toCam, squash: 0.7, phase: 0.5 });
    // Deep enough behind the slab that the blast sphere (radius < depth) never wraps the card.
    const boom = s.p(0, 0.1, -1.2);
    s.at(0.68, () => {
      for (const f of stops) f(0.15);
      s.fx.sphere(boom, { color: '#FFB347', radius: 0.9, duration: 0.45, mode: 'energy', intensity: 2.6 });
      smoke(s, boom, { count: 16, color: ['#3A3F44', '#263238'], spread: 0.5, size: [0.35, 0.6], opacity: [0.3, 0.45], rise: [0.4, 1.2] });
      sparks(s, boom, { count: 30, color: ['#FFE6B0', orange], speed: [3, 7] });
      s.fx.flash('#FFD9A0', 0.18, 0.25);
      s.fx.light(boom, { color: orange, intensity: 26, duration: 0.5, distance: 5 });
      s.fx.shake(0.22);
      s.fx.shock(boom, { strength: 0.03, radius: 0.55, duration: 0.4 });
      s.fx.sfx('mythic_explosion', { volume: 0.45, rate: 1.15 });
    });
    for (const o of orbs) s.drop(o, 0.68, 0.04);
    word(s, '死ね!!', { t: 0.66, font: 'cjk', weight: 900, fill: '#FFB13B', stroke: '#141414', skew: -0.15, w: 1.2, hold: 0.2 });
  },

  // Kenshiro — the seven stars of the Big Dipper ignite one by one around the slab, お前はもう死んでいる... and a beat later the pressure points burst.
  kenshiro: (s) => {
    const W = 2.0;
    const A = 0.5;
    const cx = s.fit(0.404, 0.269);
    const cy = 0.91;
    const z = -0.35;
    const lines = sprite(s, {
      draw: (c, w, h) => {
        const P = (i: number): [number, number] => [(DIPPER[i]![0] / W + 0.5) * w, (0.5 - DIPPER[i]![1] / (W * A)) * h];
        glow(c, '#7FA8FF', 14, () => {
          c.strokeStyle = 'rgba(205,222,255,0.9)';
          c.lineWidth = 4;
          c.beginPath();
          DIPPER_PATH.forEach((k, j) => {
            const [x, y] = P(k);
            if (j) c.lineTo(x, y);
            else c.moveTo(x, y);
          });
          c.stroke();
        });
      },
      w: W,
      aspect: A,
      px: 512,
      at: s.p(cx, cy, z),
      blend: 'add',
      opacity: 0,
    });
    s.tl.to(lines.mat, { opacity: 0.9, duration: 0.45, ease: 'power1.in' }, 0.05);
    const starGeo = new THREE.SphereGeometry(0.045, 10, 8);
    const starMat = glowMat(s, '#EAF1FF', { intensity: 3.2 });
    DIPPER.forEach(([x, y], i) => {
      const at = s.p(cx + x, cy + y, z);
      const st = prop(s, starGeo, starMat.material, at);
      const t = i * 0.065;
      popIn(s, st, t, 0.14, 1, 'back.out(3)');
      s.at(t, () => glint(s, at, { color: '#CFE0FF', size: 0.3 }));
      s.drop(st, 0.95, 0.2);
    });
    s.drop(lines.obj, 0.95, 0.2);
    s.at(0.32, () => {
      s.fx.light(s.p(cx, cy, z), { color: '#8FB0FF', intensity: 10, duration: 0.6, distance: 4 });
      s.fx.sfx('stat_tick', { volume: 0.22, rate: 1.47 });
    });
    word(s, 'お前はもう死んでいる', { t: 0.4, font: 'cjk', weight: 900, fill: '#F4F1EA', stroke: '#0B1630', halo: '#1E3A6E', w: 1.9, aspect: 0.18, where: 'below', hold: 0.32 });
    // Each thrust places a mark. They sit dormant through the line,
    // then burst in the same order, a beat after the fingers withdraw.
    const marks = stage(s);
    const scars = parts(s, marks);
    const points = [[-0.657, -0.283], [0.655, 0.151], [-0.672, 0.422]] as const;
    for (const dir of [-1, 1]) {
      const root = stage(s, 0, 0, 0.197);
      const arm = new THREE.Group();
      root.add(arm);
      const h = hand(s, arm, '#B77753', '#D99875');
      h.root.scale.x = dir;
      h.pose([0.026, 0.014, 0.984, 0.926], 0.035, 0.747);
      const wrap = parts(s, arm);
      wrap.rod('#1C2336', [0, -0.313, 0], [0, -0.165, 0], 0.129, 0.119);
      for (let j = 0; j < 5; j++) {
        const y = -0.139 - 0.039 * j;
        wrap.rod(j % 2 ? '#7C6C5A' : '#E5D6B2', [0, y, 0], [0, y - 0.035, 0], 0.11, 0.126).rotation.z = 0.098 * (j % 2 ? 1 : -1);
      }
      arm.rotation.set(-0.177, -0.612 * dir, dir * 1.571, 'ZXY');
      arm.scale.setScalar(0.001);
      points.forEach(([x, y], i) => {
        if (Math.sign(x) !== dir) return;
        const t = [0.186, 0.316, 0.449][i]!;
        const magnitude = s.fit(1.195, 0.88);
        const knuckle = h.fingers[0]!.end;
        const strike = new THREE.Vector3();
        arm.worldToLocal(knuckle.getWorldPosition(strike));
        strike.multiplyScalar(magnitude).applyQuaternion(arm.quaternion);
        const end = x - strike.x;
        const dot = scars.ball('+#FF4025', [x, y, 0.173], [0.042, 0.042, 0.021]);
        dot.visible = false;
        s.tl.set(dot, { visible: true }, t);
        s.tl.set(dot, { visible: false }, 0.8 + i * 0.049);
        s.tl.set(arm.position, { x: end + dir * 0.494, y: y - strike.y, z: -strike.z }, t - 0.117);
        s.tl.to(arm.position, { x: end, duration: 0.117, ease: 'power2.in' }, t - 0.117);
        s.tl.to(arm.scale, { x: magnitude, y: magnitude, z: magnitude, duration: 0.078, ease: 'power2.out' }, t - 0.117);
        s.tl.to(arm.position, { x: end + dir * 0.213, duration: 0.101, ease: 'power2.in' }, t + 0.019);
        s.tl.to(arm.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.101, ease: 'power2.in' }, t + 0.019);
        s.at(t, () => {
          const contact = worldOf(knuckle);
          glint(s, contact, { color: '#FFD4C8', size: 0.222 });
          s.fx.shockwave(contact, { radius: 0.209, thickness: 0.069, duration: 0.175, facing: 'camera', color: '#A8D9FF' });
        });
      });
      s.drop(root, 0.682, 0.055);
    }
    s.drop(marks, 0.955, 0.117);
    points.forEach(([x, y], i) => {
      const at = s.p(x, y, 0.15);
      s.at(0.8 + i * 0.05, () => {
        s.fx.sphere(at, { color: '#FF4A3A', radius: 0.16, duration: 0.2, mode: 'energy', intensity: 3 });
        sparks(s, at, { count: 10, color: ['#FFB0A0', '#FF3B2E'], speed: [2, 4.5] });
      });
    });
    s.at(0.8, () => {
      s.fx.light(s.center, { color: '#FF3B2E', intensity: 12, duration: 0.35 });
      s.fx.shake(0.12);
      s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.7 });
    });
  },

  // Meruem — a Gungi board appears on the pedestal and the pieces click down, his tail whips behind the slab, and the King's last piece flips: he lost again.
  meruem: (s) => {
    const set = miniature(s, s.p(s.fit(-1.105, -0.927), -0.132, 0.051));
    const board = set.pivot;
    board.rotation.set(-1.198, 0.077, 0.198);
    set.box('#603C29', [0, 0, -0.046], [1.029, 1.029, 0.082]);
    set.print(drawGungi, [0, 0, 0], 1.12, 1.12);
    for (const dir of [-1, 1]) {
      set.box('*#CFA470', [dir * 0.51, 0, -0.019], [0.019, 1.03, 0.035]);
      set.box('*#CFA470', [0, dir * 0.51, -0.019], [1.03, 0.019, 0.035]);
    }
    const scale = s.fit(1.038, 0.766);
    popIn(s, board, 0, 0.185, scale, 'power2.out');
    s.tl.to(board.rotation, { x: -0.418, y: 0.274, z: -0.098, duration: 0.437, ease: 'power2.out' }, 0.055);
    const tile = s.fx.track(new THREE.CylinderGeometry(0.048, 0.049, 0.044, 24));
    tile.rotateX(Math.PI / 2);
    function token(x: number, y: number, level: number, dark: boolean, glyph: string) {
      const o = new THREE.Group();
      board.add(o);
      o.position.set(x * 0.10952, y * 0.10952, 0.025 + level * 0.045);
      set.part(tile, dark ? '#262334' : '#EDD9A4', [0, 0, 0], o);
      const ink = set.print((c, w, h) => {
        c.fillStyle = dark ? '#FFE8B6' : '#1E1920';
        c.font = 'bold ' + w * 0.821 + 'px serif';
        c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(glyph, w / 2, h / 2);
      }, [0, 0, 0.023], 0.091, 0.091, o);
      if (dark) ink.rotation.z = Math.PI;
      return o;
    }
    for (const y of [-3, 3]) for (let x = -3; x <= 3; x += 2) token(x, y, 0, y > 0, '兵');
    token(-1, 1, 0, true, '侍');
    token(2, 0, 0, false, '兵');
    const plays = [token(-1, 1, 1, true, '馬'), token(2, 0, 1, false, '大'), token(0, -1, 0, false, '帥')];
    plays.forEach((piece, i) => {
      const t = 0.059 + i * 0.139;
      const z = piece.position.z;
      piece.position.z = 0.724;
      piece.visible = false;
      s.tl.set(piece, { visible: true }, t);
      s.tl.to(piece.position, { z, duration: 0.132, ease: 'power2.in' }, t);
      s.at(t + 0.132, () => sparks(s, worldOf(piece), { count: 4, speed: [0.31, 0.861], size: [0.011, 0.021], color: ['#F3CC81', '#FFF4D8'] }));
    });
    const marshal = plays[2]!;
    s.at(0.469, () => s.fx.sfx('ui_click', { volume: 0.36, rate: 0.8 }));
    s.tl.to(marshal.position, { z: 0.477, duration: 0.156, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.616);
    s.tl.to(marshal.rotation, { x: Math.PI, duration: 0.312, ease: 'power1.inOut' }, 0.616);
    s.tl.to(marshal.scale, { x: 2.329, y: 2.329, z: 1.486, duration: 0.156, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.616);
    s.at(0.928, () => glint(s, worldOf(marshal), { color: '#FFF4D8', size: 0.243 }));
    s.drop(set.carrier, 1.024, 0.189);
    const { root, arm } = pivot(s, 0.419, -0.658, -0.391);
    const armour = parts(s, arm);
    const curve = new THREE.CatmullRomCurve3([V(0, 0, 0), V(0.538, 0.179, 0), V(0.864, 0.747, -0.11),
      V(0.595, 1.42, 0), V(-0.449, 1.741, 0.031)]);
    const units = Array.from({ length: 22 }, (_, i) => {
      const t = i / 21;
      const segment = new THREE.Group();
      arm.add(segment);
      const r = 0.119 - 0.049 * t;
      armour.rod(i % 2 ? '*#38715C' : '*#3F865F', [0, -0.085, 0], [0, 0.086, 0], r, r * 0.905, segment);
      armour.ring('*#82B78A', [0, 0.062, 0], r * 0.939, 0.012, segment).rotation.x = Math.PI / 2;
      return segment;
    });
    const tip = armour.rod('*#B8B8A4', [0, 0.062, 0], [0, 0.424, 0], 0.093, 0.004, units.at(-1)!);
    const q = { t: 0 }, up = V(0, 1, 0), axis = V();
    const bend = () => {
      units.forEach((node, i) => {
        const u = i / 21;
        curve.getPointAt(u, node.position);
        node.position.x += 0.142 * Math.sin(q.t * 11 - 5.38 * u) * u;
        node.position.x *= s.fit(1, 0.812);
        curve.getTangentAt(u, axis);
        axis.x -= 0.23 * Math.cos(q.t * 11 - 5.38 * u) * u;
        node.quaternion.setFromUnitVectors(up, axis.normalize());
      });
    };
    bend();
    s.tl.to(q, { t: 1.1, duration: 1.1, ease: 'none', onUpdate: bend }, 0);
    arm.rotation.z = -0.436;
    popIn(s, root, 0.222, 0.161, s.fit(1, 0.86));
    let stopT: ((fade?: number) => void) | null = null;
    s.at(0.38, () => {
      stopT = s.fx.trail(tip, { color: '#7FE0B0', width: 0.08, length: 10, intensity: 1.8 });
    });
    s.tl.to(arm.rotation, { z: 0.493, duration: 0.2, ease: 'power4.in' }, 0.38);
    s.tl.to(arm.rotation, { z: 0.158, duration: 0.25, ease: 'power2.out' }, 0.58);
    s.at(0.58, () => {
      const p = worldOf(tip);
      streaks(s, p, dir(s, -1, -0.3), { count: 10, color: ['#BFF5D8', '#FFFFFF'], spread: 0.15 });
      glint(s, p, { color: '#CFFFE6' });
      s.fx.light(p, { color: '#6BE3A8', intensity: 10, duration: 0.3 });
      s.fx.sfx('vfx_slash', { volume: 0.35, rate: 0.7 });
    });
    s.at(0.72, () => stopT?.(0.2));
    s.drop(root, 0.95, 0.2);

  },

  // Nobara Kugisaki — three cursed nails fly in and pin the air around the slab, heat up red... Kanzashi (簪)! They detonate in sequence.
  'nobara-kugisaki': (s) => {
    const makeSteel = () => solidMat(s, '#B9C0C8', { metal: 0.95, rough: 0.25, emissive: '#FF5722', emissiveIntensity: 0 });
    const shaft = new THREE.CylinderGeometry(0.005, 0.011, 0.24, 6);
    shaft.rotateX(Math.PI / 2);
    const head = new THREE.CylinderGeometry(0.032, 0.032, 0.012, 10);
    head.rotateX(Math.PI / 2);
    head.translate(0, 0, -0.12);
    const from = s.p(-1.6, 0.9, 0.7);
    const targets = [s.p(-0.7, 0.4, 0.1), s.p(0.72, 0.12, 0.1), s.p(-0.66, -0.42, 0.1)];
    const plates = targets.map(() => makeSteel());
    s.fx.track(head);
    s.fx.track(shaft);
    const nails = targets.map((to, i) => {
      const steel = plates[i]!;
      const g = s.fx.add(new THREE.Group());
      prop(s, shaft, steel, undefined, g);
      prop(s, head, steel, undefined, g);
      g.position.copy(from);
      g.lookAt(to);
      fly(s, g, {
        from,
        to,
        t: i * 0.06,
        dur: 0.13,
        ease: 'power2.in',
        trail: { color: s.c.secondary, width: 0.025, length: 6 },
        onArrive: () => sparks(s, to, { count: 5, speed: [1.5, 3], color: ['#FFE0D0', '#FFFFFF'] }),
      });
      return g;
    });
    s.at(0.13, () => s.fx.sfx('ui_click', { volume: 0.4, rate: 1.7 }));
    s.tl.to(plates, { emissiveIntensity: 2.5, duration: 0.2, ease: 'power1.in' }, 0.22);
    word(s, '簪!', { t: 0.3, font: 'cjk', weight: 900, fill: '#FFCCBC', stroke: '#5A1405', halo: '#FF5722', w: 1.0, aspect: 0.42, at: s.p(0, 1.17, 0.1), hold: 0.3 });
    targets.forEach((at, i) => {
      const t = 0.42 + i * 0.08;
      s.at(t, () => {
        s.fx.sphere(at, { color: '#FF6E40', radius: 0.15, duration: 0.24, mode: 'energy', intensity: 3 });
        sparks(s, at, { count: 12, color: ['#FFD0B0', '#FF5722'], speed: [2, 5] });
        smoke(s, at, { count: 3, color: ['#3A2A26', '#5A3A30'], size: [0.12, 0.2], life: [0.4, 0.7] });
        s.fx.light(at, { color: '#FF6E40', intensity: 9, duration: 0.25 });
      });
      s.drop(nails[i]!, t, 0.04);
    });
    s.at(0.42, () => s.fx.sfx('mythic_explosion', { volume: 0.3, rate: 1.6 }));
  },

  // Yuji Itadori — Divergent Fist: the punch lands, then its cursed energy hits a beat late; then a Black Flash cracks space beside the slab. 黒閃.
  'yuji-itadori': (s) => {
    const blue = '#62B0FF';
    const fist = s.p(-0.81, 0.08, -0.091);
    // The second impact breaks the paper seals on the cursed relic.
    const m = miniature(s, s.p(s.fit(-1.105, -0.927), -0.035, 0.132));
    const lacquer = '#702834';
    m.rod(lacquer, [0.029, -0.417, 0], [0, -0.122, 0], 0.147, 0.111);
    m.ball('#923D38', [0, -0.113, 0], [0.127, 0.09, 0.122]);
    m.rod(lacquer, [0, -0.154, 0], [-0.038, 0.145, 0], 0.102, 0.093);
    m.ball('#90352F', [-0.038, 0.137, 0], [0.112, 0.073, 0.107]);
    m.rod('#86342D', [-0.038, 0.17, 0], [-0.026, 0.385, 0], 0.093, 0.069);
    m.ball('#9A3731', [-0.023, 0.354, 0], [0.081, 0.083, 0.074]);
    m.cut('*#251725', [0.025, 0.438, 0.056], [[-0.105, 0.226], [0.043, 0.254], [0.056, 0.389], [0.154, 0.675], [-0.042, 0.463]], 0.054);
    m.rod('*#B77367', [-0.09, 0.248, 0.079], [0.136, 0.64, 0.081], 0.018, 0.003);
    for (let j = 0; j < 5; j++) {
      const strip = m.ring('#321A25', [-0.014, -0.17 + j * 0.083, 0], j > 1 ? 0.101 : 0.116, 0.012);
      strip.rotation.set(Math.PI / 2, j % 2 ? 0.194 : -0.105, 0.14);
    }
    for (const d of [-1, 1]) {
      m.rod('#381927', [0.108 * d, -0.347, 0.057], [0.064 * d, -0.103, 0.096], 0.026, 0.011);
      m.rod('#411A26', [0.058 * d, -0.113, 0.099], [0.026 * d, 0.109, 0.092], 0.014, 0.008);
    }
    m.pivot.rotation.set(0.25, 1.16, -0.421);
    m.show(0.034, 0.812, 0.166);
    s.tl.to(m.pivot.rotation, { x: -0.017, y: -0.278, z: 0.224, duration: 0.349, ease: 'power1.inOut' }, 0.065);
    s.tl.to(m.pivot.rotation, { z: -0.223, y: 0.32, duration: 0.426, ease: 'sine.inOut' }, 0.438);
    s.tl.to(m.pivot.position, { y: 0.316, duration: 0.35, ease: 'power2.in' }, 0.567);
    for (let i = 0; i < 4; i++) {
      const d = i % 2 ? 1 : -1;
      const paper = new THREE.Group();
      paper.position.set(0, -0.292 + 0.194 * i, 0);
      m.pivot.add(paper);
      paper.rotation.z = d * 0.174;
      m.rod('#E9CE9C', [0, -0.111, 0], [0, 0.109, 0], 0.179 - i * 0.012, 0.168 - i * 0.012, paper);
      for (const side of [-1, 1]) {
        const seam = m.ring('#833026', [0, side * 0.086, 0], 0.175 - i * 0.012 - side * 0.004, 0.007, paper);
        seam.rotation.x = Math.PI / 2;
      }
      m.print((c, w, h) => {
        for (let j = 0; j < 5; j++) text(c, ['封', '印', '呪', '封', '印'][(j + i) % 5]!, { x: (j + 0.5) * w / 5, y: h / 2, size: w * 0.18, font: 'cjk', weight: 900, fill: '#2A1622' });
      }, [0, 0, 0.182 - i * 0.012], 0.276, 0.115, paper);
      const t = 0.173 + (3 - i) * 0.061;
      s.tl.to(paper.position, { y: 0.791 + 0.081 * i, x: d * 0.294, z: 0.181, duration: 0.288, ease: 'power2.in' }, t);
      s.tl.to(paper.rotation, { z: d * 1.51, x: 1.347, duration: 0.265 }, t);
      s.tl.to(paper.scale, { x: 0.003, y: 0.003, z: 0.003, duration: 0.134 }, t + 0.146);
    }
    s.at(0, () => {
      s.fx.shockwave(fist, { facing: 'camera', radius: 0.42, color: blue, duration: 0.22, thickness: 0.12, intensity: 3 });
      streaks(s, fist, dir(s, -1, 0.1), { count: 10, color: ['#CFE6FF', blue], spread: [0.05, 0.25, 0.05] });
      sparks(s, fist, { count: 8, color: ['#E0F0FF', blue] });
      s.fx.sfx('mythic_punch', { volume: 0.35, rate: 1.25 });
    });
    s.at(0.14, () => {
      s.fx.shockwave(fist, { facing: 'camera', radius: 0.75, color: '#8EC8FF', duration: 0.32, thickness: 0.08, intensity: 3.4 });
      s.fx.shock(fist, { strength: 0.018, radius: 0.3, duration: 0.3 });
      s.fx.light(fist, { color: blue, intensity: 4.12, duration: 0.283 });
      s.fx.shake(0.12);
    });
    const bf = s.p(0.8, 0.22, -0.13);
    const crack = sprite(s, { draw: drawBlackFlash(s.rng), w: 1.46, at: bf, blend: 'alpha', opacity: 0 });
    s.tl.set(crack.mat, { opacity: 1 }, 0.4);
    s.tl.fromTo(crack.obj.scale, { x: 0.6, y: 0.6, z: 0.6 }, { x: 1.1, y: 1.1, z: 1.1, duration: 0.12, ease: 'power3.out', immediateRender: false }, 0.4);
    s.drop(crack.obj, 0.59, 0.11);
    s.at(0.4, () => {
      s.fx.hitStop(0.04);
      s.fx.flash('#FF2A2A', 0.15, 0.2);
      s.fx.bolt(bf, s.p(1.15, 0.7, 0.05), { color: '#FF3030', width: 0.035, branches: 2, duration: 0.18 });
      s.fx.bolt(bf, s.p(0.95, -0.35, 0.05), { color: '#FF3030', width: 0.03, branches: 1, duration: 0.16 });
      sparks(s, bf, { count: 16, color: ['#FF4A4A', '#FFB0A0'], speed: [2.5, 6] });
      s.fx.shock(bf, { strength: 0.03, radius: 0.4, duration: 0.3 });
      s.fx.light(bf, { color: '#FF2020', intensity: 9.83, duration: 0.35 });
      s.fx.shake(0.18);
      s.fx.sfx('vfx_lightning', { volume: 0.35, rate: 1.35 });
    });
    word(s, '黒閃', { t: 0.46, font: 'cjk', weight: 900, fill: '#121212', stroke: '#FF3B30', halo: '#FF2A2A', w: 0.95, hold: 0.35 });
  },

  // Yujiro Hanma — the Ogre's face surfaces in his back muscles behind the slab and flexes twice; a hanko slams the peace treaty's seal on the pedestal.
  'yujiro-hanma': (s) => {
    // Raised so the burning eyes and brow loom over the slab's top edge (the jaw stays hidden behind it).
    const W = 2.3;
    const OY = 0.8;
    const oni = sprite(s, { draw: drawOni, w: W, px: 512, at: s.p(0, OY, -0.95), blend: 'alpha', opacity: 0 });
    oni.obj.scale.setScalar(0.9);
    s.tl.to(oni.mat, { opacity: 0.85, duration: 0.25, ease: 'power1.out' }, 0);
    s.tl.to(oni.obj.scale, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'power2.out' }, 0);
    for (const t of [0.14, 0.36]) {
      s.tl.to(oni.obj.scale, { x: 1.07, y: 1.07, z: 1.07, duration: 0.07, ease: 'power2.out' }, t);
      s.tl.to(oni.obj.scale, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'power2.inOut' }, t + 0.07);
    }
    s.at(0.14, () => s.fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.8 }));
    s.at(0.38, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * ONI_EYE[0] * W, OY + ONI_EYE[1] * W, -0.93), { color: '#FF6A4A', size: 0.34 });
      s.fx.light(s.p(0, 0.95, -0.55), { color: '#E53935', intensity: 12, duration: 0.5 });
    });

    const at = ground(s, 0.5, 0.42, 0.015);
    const hanko = s.fx.add(new THREE.Group());
    prop(s, new THREE.CylinderGeometry(0.075, 0.075, 0.16, 18), solidMat(s, '#9E1B1B', { metal: 0.1, rough: 0.5 }), [0, 0.08, 0], hanko);
    prop(s, new THREE.SphereGeometry(0.05, 12, 8), solidMat(s, '#2B1A12', { metal: 0.2, rough: 0.4 }), [0, 0.2, 0], hanko);
    hanko.scale.setScalar(1.8);
    hanko.position.copy(at);
    hanko.position.y = at.y + 0.9;
    hanko.visible = false;
    s.at(0.4, () => {
      hanko.visible = true;
    });
    s.tl.to(hanko.position, { y: at.y, duration: 0.14, ease: 'power3.in' }, 0.4);
    const seal = sprite(s, { draw: drawSeal, w: 0.4, at, floor: true, blend: 'alpha', opacity: 0 });
    s.tl.set(seal.mat, { opacity: 0.95 }, 0.54);
    s.at(0.54, () => {
      s.fx.shockwave(at, { facing: 'y', radius: 0.45, color: '#FF5A4A', duration: 0.3, thickness: 0.1, intensity: 2 });
      smoke(s, at, { count: 4, size: [0.1, 0.18], opacity: [0.18, 0.28] });
      s.fx.shake(0.14);
      s.fx.sfx('card_place', { volume: 0.5, rate: 0.85 });
    });
    s.tl.to(hanko.position, { y: at.y + 0.5, duration: 0.25, ease: 'power2.out' }, 0.62);
    s.drop(hanko, 0.72, 0.15);
    s.drop(oni.obj, 0.95, 0.25);
    s.drop(seal.obj, 1.02, 0.2);
  },

  // Donkey Kong — a barrel is hurled in and smashes to planks on the pedestal; three bananas pop out of the wreck and are collected with a ding.
  'donkey-kong': (s) => {
    const wood = solidMat(s, '#A86636', { metal: 0, rough: 0.85, emissive: '#502A13', emissiveIntensity: 0.52 });
    const hoop = solidMat(s, '#7F8184', { metal: 0.8, rough: 0.4, emissive: '#8D93A2', emissiveIntensity: 0.23 });
    const barrel = s.fx.add(new THREE.Group());
    const inner = new THREE.Group();
    inner.rotation.z = Math.PI / 2;
    barrel.scale.setScalar(1.76);
    barrel.rotation.y = -0.5;
    barrel.add(inner);
    const staves = parts(s, inner);
    for (const sign of [-1, 1]) {
      staves.rod('#A35624', [0, sign * 0.159, 0], [0, sign * 0.179, 0], 0.135, 0.132);
      staves.ring('#683612', [0, sign * 0.182, 0], 0.115, 0.012).rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 10; i++) {
      const a = i * TAU / 10;
      const slat = staves.box(i % 2 ? '#7C3414' : '#9A491F', [0.163 * Math.cos(a), 0, 0.163 * Math.sin(a)], [0.018, 0.203, 0.089]);
      slat.rotation.y = -a;
    }
    const profile = [V(0.13, -0.18), V(0.16, -0.09), V(0.17, 0), V(0.16, 0.09), V(0.13, 0.18)].map((v) => new THREE.Vector2(v.x, v.y));
    prop(s, new THREE.LatheGeometry(profile, 16), wood, undefined, inner);
    for (const y of [-0.11, 0.11]) {
      const r = prop(s, new THREE.TorusGeometry(0.163, 0.012, 6, 18), hoop, [0, y, 0], inner);
      r.rotation.x = Math.PI / 2;
    }
    const hit = ground(s, -0.78, 0.3, 0.287);
    fly(s, barrel, {
      from: s.p(-1.55, 1.04, 0.12),
      to: hit,
      dur: 0.22,
      arc: 0.25,
      ease: 'power1.in',
      spin: [14, 0, 0],
      onArrive: () => {
        shards(s, hit, { count: 22, color: ['#8D5A35', '#5D3A1F', '#B07A4A'], speed: [1.5, 4], size: [0.04, 0.08] });
        smoke(s, hit, { count: 6, color: ['#8C7A66', '#6A5A4A'], size: [0.18, 0.3] });
        s.fx.shake(0.12);
        s.fx.sfx('clash_crack', { volume: 0.4, rate: 0.65 });
      },
    });
    s.drop(barrel, 0.22, 0.04);

    const ends = [s.p(-1.28, 0.33, 0.21), s.p(-0.99, 0.83, 0.2), s.p(-0.46, 1.16, 0.13)];
    ends.forEach((to, i) => {
      const b = s.fx.add(new THREE.Group());
      const fruit = parts(s, b);
      fruit.cut('#FFCD1B', [0, 0, 0], [[-0.18, 0.035], [-0.123, -0.06], [-0.046, -0.089], [0.048, -0.083], [0.12, -0.041],
        [0.153, 0.043], [0.13, 0.091], [0.079, 0.021], [0.034, 0.007], [-0.063, -0.013], [-0.149, 0.061]], 0.046);
      fruit.rod('#88662C', [0.136, 0.063, 0], [0.149, 0.133, 0], 0.018, 0.012);
      fruit.ball('#FFF5A6', [-0.009, -0.05, 0.048], [0.084, 0.009, 0.013]);
      b.rotation.z = -1.32 + 0.33 * i;
      const t = 0.26 + i * 0.05;
      fly(s, b, { from: hit, to, t, dur: 0.34, arc: 0.3, ease: 'power2.out', spin: [0.6, 0.8, 4], onArrive: () => glint(s, to, { color: '#FFF3B0', size: 0.37 }) });
      s.drop(b, t + 0.37, 0.107);
    });
    s.at(0.62, () => s.fx.sfx('mythic_coin', { volume: 0.35, rate: 1.3 }));
  },

  // Duke Nukem — a pink bubble of gum swells beside the slab and POPS... ALL OUTTA GUM.
  'duke-nukem': (s) => {
    const at = s.p(0.8, 0.5, 0.2);
    const gum = prop(s, new THREE.SphereGeometry(1, 22, 16), solidMat(s, '#FF86BD', { metal: 0, rough: 0.18, emissive: '#FF4F9A', emissiveIntensity: 0.22, opacity: 0.92 }), at);
    gum.scale.setScalar(0.01);
    s.tl.to(gum.scale, { x: 0.15, y: 0.14, z: 0.15, duration: 0.2, ease: 'power1.out' }, 0);
    s.tl.to(gum.scale, { x: 0.2, y: 0.23, z: 0.2, duration: 0.12, ease: 'sine.inOut' }, 0.2);
    s.tl.to(gum.scale, { x: 0.27, y: 0.25, z: 0.27, duration: 0.12, ease: 'power2.in' }, 0.32);
    s.at(0.44, () => {
      flakes(s, at, { count: 26, color: ['#FF86BD', '#FFB3D6', '#FF5FA8'], shape: 'square', size: [0.025, 0.05], speed: [1.5, 3.6], cone: Math.PI, gravity: 4, spread: 0.12, life: [0.5, 0.9] });
      glint(s, at, { color: '#FFE0F0' });
      s.fx.sfx('ui_click', { volume: 0.5, rate: 0.6 });
    });
    s.drop(gum, 0.44, 0.03);
    word(s, 'ALL OUTTA GUM', { t: 0.46, w: 2.02, aspect: 0.23, at: s.p(0.04, 1.13, 0.1), fill: '#FFD54F', stroke: '#3A0A0A', skew: -0.1, hold: 0.35 });
  },

  // Heavy — Sasha's six barrels slide out beside the slab, spin up, and spit tracers and a shower of brass casings.
  'heavy-tf2': (s) => {
    const mobile = s.fx.camera.aspect < 0.76;
    const { root, arm } = pivot(s, mobile ? 0.92 : 1.162, -0.317, 0.055);
    const kit = parts(s, arm);
    arm.rotation.set(-0.15, mobile ? 0.582 : 0.926, -0.098, 'YXZ');
    arm.scale.setScalar(mobile ? 1.02 : 1.42);
    const rotor = new THREE.Group();
    arm.add(rotor);
    for (let i = 0; i < 6; i++) {
      const a = i * TAU / 6;
      const x = Math.cos(a) * 0.076, y = Math.sin(a) * 0.076;
      kit.rod('*#979DA8', [x, y, -0.212], [x, y, 0.362], 0.024, 0.024, rotor);
      kit.rod('#16191C', [x, y, 0.361], [x, y, 0.366], 0.017, 0.017, rotor);
    }
    for (const z of [-0.148, 0.183, 0.302]) {
      kit.rod('*#434954', [0, 0, z - 0.024], [0, 0, z + 0.024], 0.107, 0.107, rotor);
      kit.ring('*#C6B581', [0, 0, z - 0.012], 0.108, 0.006, rotor);
    }
    kit.box('*#444750', [0, 0, -0.308], [0.246, 0.218, 0.231]);
    kit.rod('#B0362C', [0, -0.147, -0.409], [0, -0.147, -0.206], 0.163);
    for (const z of [-0.433, -0.208]) kit.rod('*#4D515A', [0, -0.147, z], [0, -0.147, z + 0.026], 0.181);
    kit.rod('#F1DBB5', [0, -0.147, -0.326], [0, -0.147, -0.29], 0.164);
    kit.box('*#9298A0', [0, 0.154, -0.389], [0.044, 0.115, 0.041]);
    kit.box('*#9298A0', [0, 0.154, -0.198], [0.044, 0.115, 0.041]);
    kit.rod('#5E3424', [0, 0.211, -0.419], [0, 0.211, -0.163], 0.044);
    for (let i = 0; i < 5; i++) {
      const a = i * 0.242;
      const x = -0.158 + 0.156 * Math.sin(a);
      const y = 0.106 - 0.19 * Math.cos(a);
      kit.rod('*#D6A450', [x, y, -0.197], [x, y, -0.106], 0.016);
      kit.rod('*#D78249', [x, y, -0.106], [x, y, -0.081], 0.016, 0.004);
    }
    const muzzle = new THREE.Group();
    muzzle.position.z = 0.368;
    arm.add(muzzle);
    const flame = kit.cut('+#FFB54D', [0, 0, 0.18], [[-0.18, 0.045], [-0.017, 0.142], [-0.083, 0.038],
      [0.223, 0], [-0.064, -0.037], [0.025, -0.151], [-0.178, -0.051]], 0.01, muzzle);
    flame.rotation.y = -Math.PI / 2;
    flame.visible = false;
    const to = root.position.clone();
    const from = s.p(1.748, -0.48, -0.213);
    s.tl.fromTo(root.position, { x: from.x, y: from.y, z: from.z }, { x: to.x, y: to.y, z: to.z, duration: 0.166, ease: 'power3.out' }, 0);
    s.tl.from(arm.rotation, { y: 1.425, duration: 0.232, ease: 'power2.out' }, 0);
    s.at(0.08, () => s.fx.sfx('vfx_mech', { volume: 0.27, rate: 1.5 }));
    s.tl.to(rotor.rotation, { z: 7, duration: 0.32, ease: 'power1.in' }, 0.027);
    s.tl.to(rotor.rotation, { z: 21, duration: 0.301, ease: 'none' }, 0.347);
    s.tl.to(rotor.rotation, { z: 25.9, duration: 0.232, ease: 'power1.out' }, 0.648);
    for (let i = 0; i < 6; i++) {
      const t = 0.36 + i * 0.05;
      if (i % 2 === 0) {
        s.tl.set(flame, { visible: true }, t);
        s.tl.set(flame, { visible: false }, t + 0.043);
        s.tl.to(arm.position, { x: mobile ? -0.051 : -0.082, y: 0.023, duration: 0.033, ease: 'power2.out', yoyo: true, repeat: 1 }, t);
      }
      const shell = new THREE.Group();
      root.add(shell);
      kit.rod('*#FFD16D', [0, -0.057, 0], [0, 0.057, 0], 0.022, 0.019, shell);
      kit.rod('#76512B', [0, 0.054, 0], [0, 0.063, 0], 0.017, 0.017, shell);
      const x = 0.196 + 0.461 * s.rng();
      fly(s, shell, { from: [-0.317, -0.03, 0.209], to: [x, -0.804, 0.42],
        t, dur: 0.337, arc: 0.234 + 0.17 * s.rng(), ease: 'none', spin: [7, 0, 13 + 8 * s.rng()] });
      s.at(t, () => {
        const at = worldOf(muzzle);
        const d = at.clone().sub(worldOf(arm)).normalize();
        sparks(s, at, { dir: d, cone: 0.106, color: ['#FFDA71', '#FFF6D1'], count: 6, speed: [8, 14], gravity: 0.63 });
        if (i % 2 === 0) s.fx.light(at, { color: '#FFD080', intensity: 5.1, duration: 0.094 });
      });
    }
    s.drop(root, 0.817, 0.215);
  },

  // Heihachi Mishima — a lightning uppercut tears up the slab's flank; then a small heir is tossed off the pedestal, tumbling into the ravine.
  'heihachi-mishima': (s) => {
    const base = ground(s, 0.72, 0.1, 0.03);
    s.at(0, () => {
      s.fx.slash(s.p(0.85, 0.15, -0.13), { color: '#85BBFA', angle: Math.PI / 2 - 0.15, length: 1.94, width: 0.045, duration: 0.19, curve: 0.19, facing: 'camera' });
      sparks(s, base, { count: 16, color: ['#DDF0FF', '#8CCBFF'], speed: [2.5, 5.5] });
      s.fx.light(s.p(0.81, 0.3, -0.26), { color: '#8CCBFF', intensity: 7, duration: 0.35 });
      s.fx.sfx('vfx_lightning', { volume: 0.35, rate: 1.2 });
    });
    // The studded cuff rolls through an electric rising uppercut.
    const m = miniature(s, base);
    const arm = hand(s, m.pivot, '#66342E');
    const g = arm.root;
    g.scale.setScalar(s.fit(1.758, 1.487));
    g.rotation.set(-0.03, -1.32, 0.632, 'ZXY');
    arm.pose([0.944, 0.987, 0.988, 0.978], 0.016, 0.909);
    m.rod('#AD7052', [0, -0.418, 0], [0, -0.142, 0], 0.145, 0.105, g);
    m.rod('#221E28', [0, -0.306, 0], [0, -0.11, 0], 0.154, 0.125, g);
    for (const y of [-0.291, -0.133]) m.ring('*#C2C5D2', [0, y, 0], -y * 0.129 + 0.112, 0.014, g).rotation.x = Math.PI / 2;
    for (let j = 0; j < 10; j++) {
      const x = Math.cos(j * TAU / 10), z = Math.sin(j * TAU / 10);
      m.rod('*#B8C2D5', [x * 0.125, -0.21, z * 0.125], [x * 0.202, -0.21, z * 0.202], 0.047, 0.012, g);
    }
    for (const finger of arm.fingers) {
      m.ball('*#B5C0D6', [0, 0.048, -0.036], [0.032, 0.061, 0.023], finger.base);
      m.ball('#36171B', [0, 0.018, -0.053], [0.016, 0.017, 0.008], finger.base);
    }
    m.show(0, 0.49, 0.084);
    const apex = s.p(s.fit(1.042, 0.856), 0.763, 0.154);
    s.tl.to(m.carrier.position, { x: apex.x, y: apex.y, z: apex.z, duration: 0.247, ease: 'power2.out' }, 0.019);
    s.tl.to(g.rotation, { x: -0.411, y: -3.237, z: -0.179, duration: 0.218, ease: 'power1.inOut' }, 0.004);
    s.tl.to(m.pivot.position, { y: -0.441, z: -0.41, duration: 0.363, ease: 'power2.in' }, 0.243);
    for (let j = 0; j < 4; j++) s.at(0.076 + 0.047 * j, () => {
      const knuckle = worldOf(arm.fingers[j]!.base);
      s.fx.bolt(base, knuckle, { color: '#91B6FF', width: 0.009, jitter: 0.146, segments: 9, branches: 1, duration: 0.113, intensity: 3.2 });
    });

    // A small articulated silhouette flails as it tumbles into the distance.
    const start = s.p(-0.706, -0.719, 0.18);
    const kid = miniature(s, start);
    const ink = '#201E2A';
    const gi = '#ECE4D3';
    const skin = '#BF8462';
    kid.ball(skin, [0, 0.179, 0], [0.079, 0.087, 0.059]);
    kid.ball(ink, [0, 0.223, -0.01], [0.091, 0.063, 0.067]);
    kid.rod('#B76F51', [0, -0.062, 0], [0, 0.099, 0], 0.062, 0.091);
    kid.rod(gi, [0, -0.127, 0], [0, -0.056, 0], 0.086, 0.067);
    kid.rod('#A4232B', [0, -0.073, 0], [0, -0.048, 0], 0.075, 0.074);
    for (const d of [-1, 1]) {
      kid.rod(ink, [0.047 * d, 0.216, 0], [0.151 * d, 0.319, -0.051], 0.051, 0.001);
      kid.box(ink, [d * 0.031, 0.187, 0.056], [0.039, 0.008, 0.009]).rotation.z = d * 0.394;
      for (let j = 0; j < 2; j++) {
        const joint = new THREE.Group();
        joint.position.set((j ? 0.051 : 0.083) * d, j ? -0.116 : 0.07, 0);
        kid.pivot.add(joint);
        const mid = new THREE.Group();
        mid.position.y = -0.109;
        joint.add(mid);
        kid.rod(j ? gi : skin, [0, 0, 0], [0, -0.119, 0], j ? 0.054 : 0.034, j ? 0.049 : 0.031, joint);
        kid.rod(j ? gi : skin, [0, 0, 0], [0, -0.107, 0], j ? 0.048 : 0.031, j ? 0.042 : 0.021, mid);
        kid.ball(j ? ink : '#932428', [0, -0.115, 0.018], [0.034, 0.039, 0.041], mid);
        joint.rotation.z = d * (j ? 0.286 : 1.531);
        s.tl.to(joint.rotation, { z: d * (j ? 0.971 : 2.854), duration: 0.116 + j * 0.037, repeat: 3, yoyo: true, ease: 'sine.inOut' }, 0.305 + d * 0.037);
        s.tl.to(mid.rotation, { x: j ? 1.061 : -0.964, z: 0.419 * d, duration: 0.143 - j * 0.029, repeat: 3, yoyo: true }, 0.361 + d * 0.021);
      }
    }
    kid.carrier.scale.setScalar(s.fit(1.127, 0.926));
    kid.show(0.194, 0.776, 0.115);
    fly(s, kid.carrier, { from: start, to: s.p(s.fit(-1.971, -1.229), -1.543, -0.62), t: 0.3, dur: 0.55, arc: 0.772, ease: 'none' });
    s.tl.to(kid.pivot.rotation, { z: s.ctx.sm.rig.calm ? 0.924 : TAU * 1.5, y: 1.682, duration: 0.558, ease: 'power1.in' }, 0.3);
    s.tl.to(kid.carrier.scale, { x: 0.236, y: 0.236, z: 0.236, duration: 0.55, ease: 'power2.in' }, 0.3);
    s.at(0.3, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.3 }));
  },

  // Leon S. Kennedy — his combat knife flicks in and PARRIES (hit-stop, sparks), then flips and sticks blade-down in the pedestal.
  'leon-kennedy': (s) => {
    const knife = s.fx.add(new THREE.Group());
    knife.quaternion.copy(s.fx.camera.quaternion);
    const steel = solidMat(s, '#CED6DE', { metal: 1, rough: 0.18 });
    const dark = solidMat(s, '#1E1F22', { metal: 0.3, rough: 0.6 });
    const blade = shapeGeo([[0, -0.022], [0.2, -0.016], [0.28, 0.004], [0.24, 0.022], [0, 0.022]], 0.008);
    blade.translate(0.14, 0, 0);
    prop(s, blade, steel, undefined, knife);
    prop(s, new THREE.BoxGeometry(0.012, 0.07, 0.03), dark, [0, 0, 0], knife);
    prop(s, new THREE.BoxGeometry(0.12, 0.034, 0.026), dark, [-0.065, 0, 0], knife);
    const camQ = s.fx.camera.quaternion.clone();
    const parry = s.p(-0.66, 0.15, 0.22);
    fly(s, knife, {
      from: s.p(-1.4, -0.6, 0.45),
      to: parry,
      dur: 0.14,
      ease: 'power2.out',
      spin: [0, 0, 26],
      onArrive: () => {
        knife.quaternion.copy(camQ);
        knife.rotateZ(0.9);
      },
    });
    s.at(0.2, () => {
      const p = worldOf(knife, V(0.2, 0, 0));
      sparks(s, p, { count: 26, color: ['#FFF4D0', '#FFC867'], speed: [3, 7], cone: 1.4, dir: dir(s, -0.6, 0.5, 0.6) });
      glint(s, p, { size: 0.33 });
      s.fx.hitStop(0.04);
      s.fx.flash('#FFF4E0', 0.12, 0.15);
      s.fx.light(p, { color: '#FFE2A8', intensity: 5.2, duration: 0.21, distance: 2 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.55 });
    });
    s.tl.to(knife.rotation, { z: '+=0.35', duration: 0.06, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.2);
    const stab = ground(s, -0.55, 0.32, 0.24);
    const turn = -Math.PI / 2 - 4 * Math.PI;
    fly(s, knife, {
      from: parry,
      to: stab,
      t: 0.42,
      dur: 0.24,
      arc: 0.2,
      ease: 'power2.in',
      spin: [0, 0, turn / 0.24],
      onArrive: () => {
        smoke(s, ground(s, -0.55, 0.32, 0.02), { count: 4, size: [0.1, 0.16], opacity: [0.18, 0.28] });
        sparks(s, ground(s, -0.55, 0.32, 0.02), { count: 6, speed: [1, 2.5] });
        s.fx.sfx('ui_click', { volume: 0.35, rate: 0.6 });
      },
    });
    knife.visible = true;
    s.drop(knife, 0.98, 0.2);
  },

  // Nemesis — slimy tentacles lash out from behind the slab and one whip-cracks, while a growl spells it out: S.T.A.R.S...
  'nemesis-re': (s) => {
    const makeFlesh = () => solidMat(s, '#712742', { metal: 0.22, rough: 0.24, emissive: '#7D336F', emissiveIntensity: 0.52 });
    const defs = [
      { x: -0.3, y: -0.15, side: -1, sw: 1.1 },
      { x: 0.32, y: 0.05, side: 1, sw: 1.0 },
      { x: -0.1, y: 0.45, side: -1, sw: 0.7 },
    ] as const;
    const tips: THREE.Object3D[] = [];
    defs.forEach((d, i) => {
      const { root, arm } = pivot(s, d.x, d.y, -0.3);
      // Displace each cross-section further down the length a few frames later.
      // A quick change at the base reaches the narrow tip just before the crack.
      const tube = new THREE.CylinderGeometry(0.008, 0.105, 1.47, 8, 30, true);
      tube.translate(0, 0.735, 0);
      const pos = tube.getAttribute('position');
      const rest = new Float32Array(pos.array);
      const strand = prop(s, tube, makeFlesh(), undefined, arm);
      strand.frustumCulled = false;
      const tip = new THREE.Object3D();
      arm.add(tip);
      tips.push(tip);
      arm.scale.setScalar(0.05);
      const t = i * 0.07;
      const wave = { time: 0 };
      function lash() {
        for (let j = 0; j <= 30; j++) {
          const v = 1 - j / 30;
          const a = 11 * v - 13 * wave.time + i * 2;
          const snap = Math.exp(-(((wave.time - 0.28 - 0.27 * v) * 17) ** 2));
          const x = d.side * v * (0.201 * Math.sin(a) + 0.32 * snap);
          const z = v * 0.115 * Math.sin(a * 1.24);
          if (j === 0) tip.position.set(x, 1.47, z);
          for (let k = j * 9; k < (j + 1) * 9; k++) {
            pos.setX(k, rest[k * 3]! + x);
            pos.setZ(k, rest[k * 3 + 2]! + z);
          }
        }
        pos.needsUpdate = true;
        tube.computeVertexNormals();
      }
      lash();
      s.tl.to(wave, { time: 1.075, duration: 1.075, ease: 'none', onUpdate: lash }, t);
      s.tl.to(arm.scale, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'back.out(1.6)' }, t);
      s.tl.to(arm.rotation, { z: -d.side * d.sw, duration: 0.25, ease: 'power3.out' }, t);
      s.tl.to(arm.rotation, { z: -d.side * d.sw * 0.75, duration: 0.16, yoyo: true, repeat: 3, ease: 'sine.inOut' }, t + 0.25);
      s.tl.to(arm.scale, { x: 0.05, y: 0.05, z: 0.05, duration: 0.2, ease: 'power2.in' }, 0.9 + i * 0.03);
      s.drop(root, 1.0 + i * 0.03, 0.15);
    });
    s.at(0, () => s.fx.light(s.p(0, 0.2, -0.6), { color: '#9C27B0', intensity: 12, duration: 0.8, attack: 0.15 }));
    s.at(0.3, () => s.fx.sfx('mythic_rumble', { volume: 0.45, rate: 0.7 }));
    word(s, 'S.T.A.R.S...', { t: 0.3, fill: '#E4D2EE', stroke: '#14080F', halo: '#7B1FA2', italic: true, skew: -0.08, w: 1.6, aspect: 0.22, hold: 0.45 });
    s.at(0.55, () => {
      const p = worldOf(tips[0]!);
      streaks(s, p, dir(s, -1, 0.4), { count: 10, color: ['#E1BEE7', '#FFFFFF'], spread: 0.12 });
      motes(s, p, { color: ['#CE93D8', '#8E24AA'], count: 10, spread: 0.2 });
      s.fx.sfx('vfx_slash', { volume: 0.3, rate: 0.6 });
    });
  },

  // Senator Armstrong — nanomachines harden: a hex lattice spreads behind the slab, armour plates flip in on its border and ring red when struck. NANOMACHINES, SON!
  'senator-armstrong': (s) => {
    const lattice = sprite(s, { draw: drawHexLattice, w: 2.3, px: 512, at: s.p(0, 0.05, -0.35), blend: 'alpha', opacity: 0 });
    lattice.obj.scale.setScalar(0.2);
    s.tl.set(lattice.mat, { opacity: 0.9 }, 0);
    s.tl.to(lattice.obj.scale, { x: 1, y: 1, z: 1, duration: 0.35, ease: 'power2.out' }, 0);
    s.at(0, () => s.fx.sfx('vfx_mech', { volume: 0.3, rate: 0.8 }));
    const plateMat = solidMat(s, '#1B1C22', { metal: 0.85, rough: 0.3, emissive: '#FF3B1F', emissiveIntensity: 0 });
    const hexGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.035, 6);
    hexGeo.rotateX(Math.PI / 2);
    const st = stage(s);
    const spots: readonly (readonly [number, number])[] = [[-0.6, 0.62], [0.62, 0.45], [-0.64, -0.1], [0.6, -0.3], [-0.58, -0.62], [0.6, 0.85]];
    spots.forEach(([x, y], i) => {
      const p = prop(s, hexGeo, plateMat, [x, y, 0.06], st);
      p.rotation.y = Math.PI / 2;
      p.scale.setScalar(0.001);
      const t = 0.08 + i * 0.045;
      s.tl.to(p.scale, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'back.out(2)' }, t);
      s.tl.to(p.rotation, { y: 0, duration: 0.18, ease: 'back.out(1.8)' }, t);
    });
    const struck = s.p(0.62, 0.45, 0.1);
    s.at(0.45, () => {
      sparks(s, struck, { count: 18, color: ['#FFE0C0', '#FF5A2A'], speed: [2.5, 5.5], dir: dir(s, 0.6, 0.3, 0.7), cone: 1.2 });
      glint(s, struck, { color: '#FFD0B0', size: 0.4 });
      s.fx.light(struck, { color: '#FF3B1F', intensity: 12, duration: 0.3 });
      s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.05 });
    });
    s.tl.to(plateMat, { emissiveIntensity: 2.2, duration: 0.05 }, 0.45);
    s.tl.to(plateMat, { emissiveIntensity: 0.4, duration: 0.3 }, 0.5);
    word(s, 'NANOMACHINES, SON!', { t: 0.5, fill: '#F2EDE4', stroke: '#1F2F6B', halo: '#D7281E', w: 1.9, aspect: 0.16, hold: 0.35 });
    s.drop(st, 0.95, 0.25);
    s.drop(lattice.obj, 0.95, 0.25);
  },

  // Shao Kahn — his horned skull glares from the dark, the Wrath Hammer drops spinning and plants itself in the pedestal: YOU SUCK!
  'shao-kahn': (s) => {
    const skull = miniature(s, s.p(0.091, 1.234, -0.716));
    const mask = skull.pivot;
    skull.ball('*#572126', [0, 0.051, -0.072], [0.307, 0.278, 0.213]);
    skull.ball('*#B18751', [0, 0.069, -0.024], [0.274, 0.217, 0.178]);
    skull.cut('*#E4CB97', [0, -0.065, 0.125], [[-0.234, 0.084], [0.234, 0.084], [0.267, -0.103], [0.164, -0.137], [0.144, -0.232], [-0.144, -0.232], [-0.164, -0.137], [-0.267, -0.103]], 0.061);
    skull.cut('#25161B', [0, -0.102, 0.161], [[-0.049, -0.07], [0, 0.047], [0.049, -0.07], [0, -0.048]], 0.007);
    skull.cut('*#9F3C21', [0, 0.196, 0.133], [[0, 0.384], [-0.083, 0.158], [0, -0.023], [0.083, 0.158]], 0.064);
    const jaw = new THREE.Group();
    mask.add(jaw);
    skull.box('*#A18869', [0, -0.308, 0.101], [0.288, 0.065, 0.101], jaw);
    for (let i = 0; i < 7; i++) {
      const x = (i - 3) * 0.042;
      const len = Math.abs(i - 3) === 2 ? 0.078 : 0.051;
      skull.rod('#F1DCB6', [x, -0.202, 0.143], [x, -0.202 - len, 0.16], 0.023, 0.011);
      skull.box('#D3C0A2', [x, -0.268, 0.119], [0.034, 0.054, 0.048], jaw);
    }
    for (const sign of [-1, 1]) {
      const side = new THREE.Group();
      side.scale.x = sign;
      mask.add(side);
      skull.ball('#26181C', [0.134, 0.012, 0.155], [0.101, 0.064, 0.029], side).rotation.z = 0.362;
      skull.rod('*#B49661', [0, 0.023, 0.176], [0.287, 0.142, 0.126], 0.049, 0.024, side);
      const eye = skull.ball('+#FF4219', [0.137, 0.007, 0.185], [0.049, 0.014, 0.011], side);
      eye.rotation.z = 0.382;
      skull.rod('*#5A3431', [0.219, 0.122, -0.044], [0.44, 0.334, 0.026], 0.139, 0.117, side);
      skull.rod('*#5A3431', [0.44, 0.334, 0.026], [0.715, 0.433, 0.073], 0.117, 0.062, side);
      skull.rod('*#D6A75F', [0.715, 0.433, 0.073], [0.918, 0.396, 0.017], 0.062, 0, side);
      for (let i = 0; i < 3; i++)
        skull.rod('*#E2BD7D', [0.28 + i * 0.048, 0.184 + i * 0.046, -0.028 + 0.016 * i], [0.294 + i * 0.048, 0.198 + i * 0.046, -0.023 + 0.016 * i], 0.142 - i * 0.005, 0.136 - i * 0.005, side);
      skull.rod('*#A22528', [0.253, 0.026, 0.032], [0.337, -0.343, 0.032], 0.068, 0.023, side);
      s.at(0.198, () => glint(s, eye.getWorldPosition(new THREE.Vector3()), { color: '#FF5A2A', size: 0.191 }));
    }
    skull.show(0, 0.597, 0.193);
    mask.rotation.set(0.457, 0.518, -0.139);
    s.tl.to(mask.rotation, { x: -0.046, y: -0.132, z: 0.02, duration: 0.279, ease: 'power2.out' }, 0.001);
    s.tl.to(jaw.rotation, { x: -0.388, duration: 0.093, ease: 'power2.in', yoyo: true, repeat: 1 }, 0.219);
    s.tl.to(jaw.position, { y: -0.086, duration: 0.093, ease: 'power2.in', yoyo: true, repeat: 1 }, 0.219);
    const hammer = s.fx.add(new THREE.Group());
    const iron = solidMat(s, '#2E2826', { metal: 0.8, rough: 0.35, emissive: '#FBC02D', emissiveIntensity: 0 });
    const weapon = parts(s, hammer);
    prop(s, new THREE.BoxGeometry(0.561, 0.364, 0.312), iron, [0, 0.196, 0], hammer);
    weapon.rod('*#B1834F', [0, 0.288, 0], [0, 1.437, 0], 0.052, 0.039);
    weapon.rod('#551915', [0, 0.581, 0], [0, 1.253, 0], 0.052, 0.043);
    for (let i = 0; i < 10; i++)
      weapon.rod('*#DCAC63', [0, 0.598 + i * 0.069, 0], [0, 0.614 + i * 0.069, 0], 0.055, 0.055).rotation.z = 0.317;
    weapon.rod('*#E1BE7D', [0, 1.362, 0], [0, 1.587, 0], 0.086, 0.001);
    weapon.ring('*#ECB453', [0, 0.192, 0.161], 0.136, 0.014);
    weapon.print(drawKahnSkull, [0, 0.186, 0.171], 0.295, 0.295);
    for (const sign of [-1, 1]) {
      weapon.box('*#C09252', [sign * 0.241, 0.199, 0], [0.063, 0.392, 0.357]);
      weapon.box('*#8E8076', [sign * 0.308, 0.199, 0], [0.076, 0.398, 0.386]);
      for (let i = 0; i < 3; i++)
        weapon.ball('*#F0CB83', [sign * 0.242, 0.075 + i * 0.124, 0.188], [0.018, 0.018, 0.018]);
      weapon.rod('*#B78543', [sign * 0.191, 0.358, 0], [sign * 0.141, 0.531, 0], 0.053, 0.001);
    }
    const land = ground(s, s.fit(-0.856, -0.738), 0.141, 0.002);
    hammer.scale.setScalar(s.fit(1.13, 0.996));
    hammer.position.copy(land);
    hammer.position.y = land.y + 1.639;
    const angle = Math.atan2(s.toCam.x, s.toCam.z) + 0.235;
    hammer.visible = false;
    s.at(0.12, () => {
      hammer.visible = true;
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.6 });
    });
    s.tl.to(hammer.position, { y: land.y, duration: 0.2, ease: 'power3.in' }, 0.12);
    s.tl.fromTo(hammer.rotation, { y: angle - (s.ctx.sm.rig.calm ? 0.66 : TAU), z: -0.558 }, { y: angle, z: 0, duration: 0.2, ease: 'power1.out', immediateRender: false }, 0.12);
    s.at(0.32, () => {
      s.fx.shockwave(land, { facing: 'y', radius: 1.0, color: '#FBC02D', duration: 0.4, thickness: 0.08 });
      shards(s, land, { count: 16, color: ['#6B5F55', '#9A8E80'], speed: [1.5, 4] });
      sparks(s, land, { count: 20, color: ['#FFE9A8', '#FBC02D'], speed: [2.5, 6] });
      smoke(s, land, { count: 6, size: [0.2, 0.32] });
      s.fx.light(land, { color: '#FBC02D', intensity: 16, duration: 0.45, distance: 5 });
      s.fx.shake(0.24);
      s.fx.shock(land, { strength: 0.025, radius: 0.45, duration: 0.35 });
      s.fx.sfx('mythic_punch', { volume: 0.5, rate: 0.75 });
    });
    s.tl.to(iron, { emissiveIntensity: 1.4, duration: 0.05 }, 0.32);
    s.tl.to(iron, { emissiveIntensity: 0.15, duration: 0.4 }, 0.37);
    s.tl.to(hammer.rotation, { z: 0.08, duration: 0.08, yoyo: true, repeat: 1, ease: 'sine.out' }, 0.32);
    word(s, 'YOU SUCK!', { t: 0.672, fill: '#FBC02D', stroke: '#1E120C', halo: '#000000', w: 1.5, skew: -0.08, hold: 0.4 });
    s.drop(hammer, 0.98, 0.22);
  },

  // Shovel Knight — Shovel Drop! The shovel pogo-bounces across the pedestal and digs up a fountain of treasure gems.
  'shovel-knight': (s) => {
    const shovel = s.fx.add(new THREE.Group());
    shovel.quaternion.copy(s.fx.camera.quaternion);
    const steel = solidMat(s, '#9FB8D8', { metal: 0.9, rough: 0.25, emissive: '#2F6FE0', emissiveIntensity: 0.25 });
    prop(s, shapeGeo([[-0.085, 0], [0.085, 0], [0.095, -0.1], [0, -0.19], [-0.095, -0.1]], 0.016, 0.004), steel, [0, -0.1, 0], shovel);
    prop(s, new THREE.CylinderGeometry(0.016, 0.016, 0.46, 8), solidMat(s, '#8B5A2B', { metal: 0, rough: 0.7 }), [0, 0.23, 0], shovel);
    prop(s, new THREE.BoxGeometry(0.14, 0.03, 0.03), solidMat(s, '#E8C547', { metal: 0.9, rough: 0.3 }), [0, 0.46, 0], shovel);
    shovel.scale.setScalar(1.6);
    const hop1 = ground(s, -0.75, 0.32, 0.28);
    const hop2 = ground(s, 0.72, 0.32, 0.28);
    const start = s.p(-0.95, 1.1, 0.35);
    const dirt = (p: THREE.Vector3) => p.clone().setY(s.disc.y + 0.02);
    const puff = (p: THREE.Vector3) =>
      burst(s, { count: 8, at: dirt(p), shape: 'square', color: ['#E8C547', '#FFFFFF'], size: [0.02, 0.035], velocity: { dir: [0, 1, 0], cone: 1.2, speed: [1.2, 2.4] }, life: [0.25, 0.4], gravity: 6, intensity: [1.6, 2.4] });
    fly(s, shovel, {
      from: start,
      to: hop1,
      dur: 0.22,
      ease: 'power2.in',
      onArrive: () => {
        puff(hop1);
        s.fx.sfx('ui_click', { volume: 0.35, rate: 1.25 });
      },
    });
    fly(s, shovel, {
      from: hop1,
      to: hop2,
      t: 0.22,
      dur: 0.34,
      arc: 0.3,
      onArrive: () => {
        puff(hop2);
        const at = dirt(hop2);
        burst(s, { count: 28, at, shape: 'square', color: ['#3DDC84', '#4FC3F7', '#FFD54F', '#EF5350', '#BA68C8'], size: [0.07, 0.11], velocity: { dir: [0, 1, 0], cone: 0.8, speed: [1.5, 2.8] }, life: [0.9, 1.2], gravity: 6, drag: 0.6, spin: [-8, 8], intensity: [2, 3] });
        glint(s, at, { color: '#FFF6C8' });
        s.fx.sfx('mythic_coin', { volume: 0.3, rate: 1.6 });
      },
    });
    fly(s, shovel, { from: hop2, to: s.p(0.95, 1.1, 0.3), t: 0.56, dur: 0.22, arc: 0.12, ease: 'power2.out' });
    // The later fly() calls parked it at hop2: start it where the first hop begins (no one-frame pop at hop2).
    shovel.position.copy(start);
    shovel.visible = true;
    s.drop(shovel, 0.78, 0.12);
  },

  // Starscourge Radahn — gravity drags rocks into orbit, a meteor slams down behind the slab, and little Leonard trots across the pedestal.
  radahn: (s) => {
    const violet = s.c.secondary;
    const rockMat = solidMat(s, '#5C4D48', { metal: 0.1, rough: 0.9, emissive: violet, emissiveIntensity: 0.15 });
    const rocks = [0.118, 0.074, 0.153, 0.062, 0.124, 0.119, 0.071].map((r) => prop(s, new THREE.IcosahedronGeometry(r, 0), rockMat));
    const tilt = V().addScaledVector(s.toCam, 0.8).addScaledVector(s.up, 0.35).normalize();
    orbit(s, rocks, { t: 0, dur: 0.52, radius: [1.35, 0.8], speed: 5.5, center: s.p(0, 0.1, 0), axisA: s.right, axisB: tilt, squash: 0.85 });
    rocks.forEach((r, i) => s.tl.to(r.rotation, { x: 6 + i, y: 4 - i, duration: 0.52, ease: 'none' }, 0));
    s.at(0, () => {
      s.fx.shockwave(s.p(0, 0.1, -0.4), { facing: 'camera', radius: 1.4, color: violet, duration: 0.55, thickness: 0.05 });
      motes(s, s.center, { color: [violet, '#B9A6FF'], count: 26, spread: 1.0 });
    });
    for (const r of rocks) s.drop(r, 0.536, 0.1);

    const met = s.fx.add(new THREE.Group());
    const stone = parts(s, met);
    const core = stone.part(new THREE.IcosahedronGeometry(0.268, 0), '#532C30', [0, 0, 0]);
    stone.ring('+#BC61F8', [0, 0, 0], 0.279, 0.012).rotation.y = -0.821;
    stone.ring('+#FF6D10', [0, 0, 0], 0.27, 0.01).rotation.x = 1.172;
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4;
      const r = 0.131 - i * 0.009;
      const x = 0.177 * Math.cos(a), y = 0.212 * Math.sin(a);
      stone.part(new THREE.IcosahedronGeometry(r, 0), i % 2 ? '#902A1E' : '#BD4313', [x, y, 0.117], core);
      stone.rod(i % 2 ? '+#FF7F18' : '+#B382FA', [x, y, 0], [x + 0.226, y + 0.491 + 0.092 * i, -0.42], r * 0.6, 0.002);
    }
    s.tl.to(core.rotation, { z: 3.891, x: -3.251, duration: 0.363, ease: 'power1.in' }, 0.217);
    const impact = ground(s, 0.827, -0.261, 0.118);
    fly(s, met, {
      from: s.p(s.fit(1.496, 1.28), 1.512, -1.368),
      to: impact,
      t: 0.218,
      dur: 0.362,
      ease: 'power1.in',
      trail: { color: '#B38CFF', width: 0.18, length: 14, intensity: 2.4 },
      onArrive: () => {
        s.fx.sphere(impact, { color: violet, radius: 0.463, duration: 0.22, mode: 'energy', intensity: 1.539 });
        sparks(s, impact, { count: 26, color: ['#FFC9A0', '#B9A6FF'], speed: [3, 6.5] });
        embers(s, impact, { count: 16, color: ['#FF8A5A', violet] });
        s.fx.light(impact, { color: violet, intensity: 13, duration: 0.284, distance: 5 });
        s.fx.shake(0.22);
        s.fx.shock(impact, { strength: 0.028, radius: 0.5, duration: 0.4 });
        s.fx.sfx('mythic_explosion', { volume: 0.42, rate: 0.8 });
      },
    });
    s.drop(met, 0.58, 0.04);

    // Leonard crosses the front of the dais after the meteor. The diagonal
    // feet stay planted during stance while the light saddle rises off his back.
    const start = ground(s, -0.803, 0.587, 0.008);
    const finish = ground(s, 0.536, 0.587, 0.008);
    const horse = s.fx.add(new THREE.Group());
    horse.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
    const body = new THREE.Group();
    horse.add(body);
    const m = parts(s, body);
    m.ball('#855E47', [0, 0.004, 0], [0.227, 0.096, 0.093]);
    m.ball('#90674D', [-0.146, 0, 0], [0.101, 0.105, 0.092]);
    m.ball('#735240', [0.147, -0.006, 0], [0.084, 0.117, 0.085]);
    const neck = new THREE.Group();
    neck.position.set(0.135, 0.019, 0);
    body.add(neck);
    m.rod('#855E47', [0, 0, 0], [0.114, 0.167, 0], 0.087, 0.044, neck);
    for (let i = 0; i < 6; i++) {
      const x = 0.101 - i * 0.019, y = 0.199 - i * 0.02;
      m.rod('#3B2E2B', [x, y, 0], [x - 0.096, y - 0.037, 0], 0.026 + i * 0.003, 0.003, neck);
    }
    const head = new THREE.Group();
    head.position.set(0.134, 0.177, 0);
    neck.add(head);
    m.ball('#926A52', [0, -0.007, 0], [0.079, 0.063, 0.056], head);
    m.rod('#A8805E', [0, 0.004, 0], [0.104, -0.086, 0], 0.058, 0.037, head);
    m.ball('#47312B', [0.113, -0.091, 0], [0.045, 0.036, 0.042], head);
    for (const sign of [-1, 1]) {
      m.rod('#7E5139', [-0.018, 0.019, 0.023 * sign], [-0.046, 0.107, 0.032 * sign], 0.024, 0.003, head);
      m.ball('#180E0B', [0.031, 0.005, sign * 0.051], [0.014, 0.011, 0.009], head);
      m.rod('#4F2A20', [-0.039, 0.037, 0.05 * sign], [0.083, -0.08, 0.048 * sign], 0.01, 0.006, head);
      m.ring('*#D6A654', [0.082, -0.079, 0.047 * sign], 0.016, 0.006, head);
    }
    const tail = new THREE.Group();
    tail.position.set(-0.233, 0.047, 0);
    body.add(tail);
    for (let i = 0; i < 5; i++)
      m.rod(i % 2 ? '#312328' : '#4C3325', [0, 0, 0], [-0.08 - i * 0.026, -0.263 + i * 0.031, 0.011 * (i - 2)], 0.032, 0.008, tail);
    const saddle = new THREE.Group();
    body.add(saddle);
    m.box('#86221E', [0, 0.048, 0], [0.211, 0.127, 0.197], saddle);
    m.ball('#492E24', [-0.034, 0.119, 0], [0.111, 0.029, 0.083], saddle);
    m.box('*#C39953', [0, -0.009, 0], [0.212, 0.016, 0.201], saddle);
    m.ring('*#E4BD61', [0, 0.047, 0.104], 0.036, 0.008, saddle);
    const legs: { hip: THREE.Group; knee: THREE.Group; hoof: THREE.Group; fore: number; delta: number }[] = [];
    const length = 0.164;
    for (const fore of [-1, 1]) for (const side of [-1, 1]) {
      const hip = new THREE.Group(), knee = new THREE.Group(), hoof = new THREE.Group();
      body.add(hip);
      hip.position.set(0.151 * fore, 0, 0.054 * side);
      hip.add(knee);
      knee.position.y = -length;
      knee.add(hoof);
      hoof.position.y = -length;
      m.rod('#704E3A', [0, 0, 0], [0, -length, 0], fore > 0 ? 0.037 : 0.057, 0.022, hip);
      m.ball('#5A3D2D', [0, 0, 0], [0.026, 0.028, 0.023], knee);
      m.rod('#996945', [0, 0, 0], [0, -length, 0], 0.019, 0.014, knee);
      m.rod('#D5BC8A', [0, -0.117, 0], [0, -length, 0], 0.016, 0.018, knee);
      m.rod('#241819', [0.012, -0.019, 0], [0, 0.014, 0], 0.032, 0.019, hoof);
      legs.push({ hip, knee, hoof, fore, delta: side === fore ? 0 : 0.5 });
    }
    const run = { t: 0 };
    const period = 0.308, contact = 0.312, duration = 0.655;
    const stride = start.distanceTo(finish) * period / duration;
    const trot = () => {
      const phase = (run.t - 0.092) / period;
      const beat = phase * 4 * Math.PI;
      const height = 0.293 - 0.024 * Math.cos(beat - 1.836);
      body.position.y = height;
      horse.position.lerpVectors(start, finish, run.t / duration);
      neck.rotation.z = Math.sin(beat - 0.3) * 0.121 - 0.203;
      head.rotation.z = 0.144 * Math.sin(beat - 1.056);
      tail.rotation.z = 0.199 * Math.sin(beat - 0.852) - 0.24;
      saddle.position.y = 0.021 * Math.max(0, Math.sin(beat + 0.68));
      for (const { hip, knee, hoof, fore, delta } of legs) {
        const f = (phase + delta + 1) % 1;
        const u = Math.max(0, (f - contact) / (1 - contact));
        const dx = stride * (u > 0 ? -0.5 * contact * Math.cos(u * Math.PI) : 0.5 * contact - f);
        const dy = height - 0.019 - (fore > 0 ? 0.118 : 0.097) * Math.sin(u * Math.PI);
        const angle = fore * Math.acos(Math.min(1, Math.hypot(dx, dy) / (2 * length)));
        hip.rotation.z = Math.atan2(dx, dy) + angle;
        knee.rotation.z = -2 * angle;
        hoof.rotation.z = 2 * angle - hip.rotation.z - 0.596 * Math.sin(Math.PI * u);
      }
    };
    trot();
    popIn(s, horse, 0.404, 0.102, 1, 'power2.out');
    s.tl.to(run, { t: duration, duration, ease: 'none', onUpdate: trot }, 0.418);
    for (let i = 0; i < 4; i++) {
      const at = 0.51 + i * period / 2;
      s.at(at, () => {
        const hoof = legs[1 - i % 2]!.hoof.getWorldPosition(new THREE.Vector3());
        sparks(s, hoof, { count: 4, color: ['#C4A8FF', '#FCDF95'], speed: [0.24, 0.78] });
      });
    }
    s.drop(horse, 1.008, 0.164);
  },

  // Terry Bogard — Power Geyser: three energy geysers erupt from the pedestal; then his red cap flies up, spins and is caught. OK!
  'terry-bogard': (s) => {
    const gold = '#FFB23F';
    const geysers: readonly (readonly [number, number, number])[] = [[0.83, 0.04, 0], [-0.85, 0.04, 0.09], [0, -0.45, 0.18]];
    for (const [x, z, t] of geysers) {
      const at = ground(s, x, z, 0);
      s.at(t, () => {
        s.fx.pillar(at, { color: gold, radius: 0.2, height: 1.8, duration: 0.5, intensity: 2.25, swirl: 2 });
        shards(s, at, { count: 10, color: ['#8A7A66', '#C2B4A0'], speed: [2, 4.5], cone: 0.5 });
        sparks(s, at, { count: 10, color: ['#FFE6A8', gold], speed: [3, 6], cone: 0.4 });
        s.fx.light(at, { color: gold, intensity: 9, duration: 0.4 });
      });
    }
    s.at(0, () => {
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 0.8 });
      s.fx.shake(0.15);
    });

    const cap = s.fx.add(new THREE.Group());
    const red = solidMat(s, '#C62828', { metal: 0, rough: 0.7 });
    prop(s, new THREE.SphereGeometry(0.11, 14, 8, 0, TAU, 0, Math.PI / 2), red, undefined, cap);
    prop(s, new THREE.CylinderGeometry(0.1, 0.1, 0.012, 14), red, [0, 0.006, 0.08], cap);
    const panel = prop(s, new THREE.BoxGeometry(0.1, 0.06, 0.012), solidMat(s, '#F2EDE4', { metal: 0, rough: 0.8 }), [0, 0.055, 0.092], cap);
    panel.rotation.x = -0.55;
    cap.scale.setScalar(2.38);
    cap.rotation.set(0.23, -0.23, 0.18);
    const top = parts(s, cap);
    top.ball('#B01623', [0, 0.11, 0], [0.012, 0.008, 0.012]);
    top.ring('#F3E2CC', [0, 0.014, 0], 0.11, 0.004).rotation.x = Math.PI / 2;
    top.cut('#CF2732', [0, 0.054, 0.102], [[0, 0.025], [0.006, 0.01], [0.024, 0.008], [0.011, -0.004], [0.014, -0.018], [0, -0.012], [-0.015, -0.018], [-0.012, -0.004], [-0.024, 0.008], [-0.006, 0.01]], 0.004).rotation.x = -0.55;
    const apex = s.p(0.86, 1.31, 0.15);
    const catchAt = s.p(0.59, 0.96, 0.17);
    fly(s, cap, { from: s.p(0.3, 0.85, 0.2), to: apex, t: 0.36, dur: 0.22, ease: 'power2.out' });
    fly(s, cap, { from: apex, to: catchAt, t: 0.58, dur: 0.18, ease: 'power2.in', onArrive: () => glint(s, catchAt, { color: '#FFF0C0', size: 0.3 }) });
    cap.visible = false;
    s.tl.to(cap.rotation, { z: TAU - 0.23, x: 0.42, y: 0.59, duration: 0.395, ease: 'sine.inOut' }, 0.36);
    s.at(0.36, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.2 }));
    word(s, 'OK!', { t: 0.6, w: 1.1, at: s.p(-0.49, 1.24, 0.15), fill: '#FBC02D', stroke: '#5A0E0E', halo: '#C62828', skew: -0.1, hold: 0.25 });
    s.drop(cap, 0.9, 0.15);
  },

  // Tifa Lockhart — an FF-style LIMIT gauge fills under the slab and flashes; Final Heaven detonates behind it and the gauge empties.
  'tifa-lockhart': (s) => {
    const st = stage(s, 0.22, -1.1, 0.23);
    prop(s, new THREE.BoxGeometry(0.98, 0.075, 0.02), solidMat(s, '#141A3A', { metal: 0.3, rough: 0.5, emissive: '#2A3A8A', emissiveIntensity: 0.4 }), undefined, st);
    const fillGeo = new THREE.BoxGeometry(0.92, 0.045, 0.024);
    fillGeo.translate(0.46, 0, 0);
    const fillH = glowMat(s, '#FF4FA3', { intensity: 2.2 });
    const fill = prop(s, fillGeo, fillH.material, [-0.46, 0, 0.004], st);
    fill.scale.x = 0.001;
    const bezel = parts(s, st);
    for (const y of [-0.047, 0.047]) bezel.box('*#C3B9EA', [0, y, 0], [1.01, 0.012, 0.02]);
    for (const x of [-0.503, 0.503]) bezel.box('*#DCD4FC', [x, 0, 0], [0.021, 0.102, 0.02]);
    popIn(s, st, 0, 0.12, 1.47);
    s.tl.to(fill.scale, { x: 1, duration: 0.32, ease: 'power1.in' }, 0.06);
    s.tl.to(fillH.intensity, { value: 4.5, duration: 0.05, yoyo: true, repeat: 3 }, 0.38);
    s.at(0.38, () => s.fx.sfx('rarity_rare', { volume: 0.3, rate: 1.45 }));
    const label = sprite(s, { draw: drawLimitLabel, w: 0.486, aspect: 0.4, at: s.p(-0.821, -1.1, 0.24), blend: 'alpha', opacity: 0 });
    s.tl.to(label.mat, { opacity: 1, duration: 0.1 }, 0.04);

    // Final Heaven goes off well behind the slab: the sphere's radius stays below its depth so it never wraps the card.
    const core = s.p(0, 0.1, -1.1);
    s.at(0.48, () => {
      s.fx.sphere(core, { color: '#FF6A3D', radius: 0.8, duration: 0.45, mode: 'energy', intensity: 2.6 });
      s.fx.shockwave(s.p(0, 0.1, -0.3), { facing: 'camera', radius: 1.7, color: '#FFD0A0', duration: 0.42, thickness: 0.07 });
      sparks(s, core, { count: 30, color: ['#FFE0C0', '#FF6A3D'], speed: [3, 7] });
      s.fx.flash('#FFE0C8', 0.18, 0.25);
      s.fx.light(s.p(0.88, 0.14, -0.23), { color: '#FF7A4A', intensity: 10, duration: 0.5 });
      s.fx.shake(0.22);
      s.fx.fov(2);
      s.fx.shock(s.center, { strength: 0.03, radius: 0.6, duration: 0.45 });
      s.fx.sfx('mythic_punch', { volume: 0.5, rate: 1.0 });
    });
    s.tl.to(fill.scale, { x: 0.001, duration: 0.25, ease: 'power2.in' }, 0.5);
    s.drop(st, 0.85, 0.2);
    s.drop(label.obj, 0.85, 0.2);
  },

  // Bane — Venom pumps green through the tubes over his shoulders, then a bat silhouette above the slab is broken in two.
  bane: (s) => {
    const venom = glowMat(s, '#5CFF6B', { intensity: 0, opacity: 0.9 });
    const st = stage(s);
    const couplings = parts(s, st);
    for (const sx of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([V(sx * 0.3, -0.75, -0.2), V(sx * 0.7, -0.3, -0.12), V(sx * 0.72, 0.45, -0.08), V(sx * 0.4, 0.98, -0.15)]);
      const hose = new THREE.TubeGeometry(curve, 36, 0.036, 8);
      const pump = { u: 0 };
      const tube = prop(s, hose, venom.material, undefined, st);
      tube.visible = false;
      s.tl.to(pump, { u: 1, duration: sx === 1 ? 0.27 : 0.21, ease: 'sine.in', onUpdate: () => {
        const n = Math.round(36 * pump.u);
        tube.visible = n > 0;
        hose.setDrawRange(0, 48 * n);
      } }, 0);
      for (const u of [0.17, 0.22, 0.66, 0.71, 0.95]) {
        const a = curve.getPointAt(u).toArray(), b = curve.getPointAt(u + 0.033).toArray();
        const joint = couplings.rod('*#93A59F', a, b, 0.068);
        joint.scale.setScalar(0);
        const t = u * 0.18;
        s.tl.to(joint.scale, { x: 1, y: 1, z: 1, duration: 0.096 }, t);
      }
    }
    s.tl.to(venom.intensity, { value: 2.1, duration: 0.15, ease: 'power2.out' }, 0);
    s.tl.to(venom.intensity, { value: 1.4, duration: 0.1, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.15);
    s.at(0.05, () => {
      motes(s, s.p(0, 0.1, -0.1), { color: ['#9CFF8A', '#3CCB4A'], count: 26, spread: [0.8, 1.0, 0.2] });
      s.fx.light(s.p(-0.64, -0.09, -0.27), { color: '#4CFF5A', intensity: 10, duration: 0.6, attack: 0.15 });
      s.fx.sfx('mythic_charge', { volume: 0.3, rate: 0.8 });
    });
    s.drop(st, 0.85, 0.2);

    const batMat = spriteMat(s, canvasTex(s, drawBatHalf, 256, 1), { blend: 'alpha', opacity: 0 });
    const g = s.fx.add(new THREE.Group());
    s.p(0, 1.12, 0.05, g.position);
    s.billboard(g);
    const hw = 0.59;
    const geo = new THREE.PlaneGeometry(hw, hw);
    const L = new THREE.Mesh(geo, batMat);
    const R = new THREE.Mesh(geo, batMat);
    L.position.x = -hw / 2;
    R.position.x = hw / 2;
    R.scale.x = -1;
    for (const m of [L, R]) {
      m.frustumCulled = false;
      m.renderOrder = 31;
      g.add(m);
    }
    g.scale.setScalar(0.001);
    s.tl.set(batMat, { opacity: 1 }, 0.42);
    s.tl.to(g.scale, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'back.out(2.5)' }, 0.42);
    s.at(0.62, () => {
      shards(s, g.position, { count: 14, color: ['#4A4F58', '#8A93A0'], speed: [1, 3] });
      s.fx.shake(0.12);
      s.fx.sfx('clash_crack', { volume: 0.4, rate: 0.85 });
    });
    s.tl.to(L.rotation, { z: 0.6, duration: 0.3, ease: 'power2.in' }, 0.62);
    s.tl.to(R.rotation, { z: -0.6, duration: 0.3, ease: 'power2.in' }, 0.62);
    s.tl.to(L.position, { x: -hw / 2 - 0.12, y: -0.35, duration: 0.35, ease: 'power2.in' }, 0.62);
    s.tl.to(R.position, { x: hw / 2 + 0.12, y: -0.35, duration: 0.35, ease: 'power2.in' }, 0.62);
    s.drop(g, 0.82, 0.18);
  },

  // Popeye — a spinach can pops up, gets squeezed, the lid flies and spinach shoots out; his anchor tattoo flexes beside the slab.
  popeye: (s) => {
    const x = s.fx.camera.aspect < 0.76 ? 0.849 : 0.962;
    const st = stage(s, x, -0.394, 0.172);
    const m = parts(s, st);
    const can = new THREE.Group();
    st.add(can);
    can.rotation.x = 0.231;
    m.rod('#30773B', [0, -0.214, 0], [0, 0.214, 0], 0.172, 0.172, can);
    for (const sign of [-1, 1]) {
      m.ring('*#DCE6E7', [0, sign * 0.204, 0], 0.171, 0.012, can).rotation.x = Math.PI / 2;
      for (const y of [0.147, 0.166]) m.ring('#F6C04E', [0, sign * y, 0], 0.171, 0.005, can).rotation.x = Math.PI / 2;
    }
    const label = m.print((c, w, h) => {
      c.translate(w / 2, h / 2);
      c.fillStyle = '#FFDE78';
      c.strokeStyle = '#B72520';
      c.lineWidth = 9;
      c.beginPath();
      c.ellipse(0, 0, w * 0.485, h * 0.447, 0, 0, TAU);
      c.fill();
      c.stroke();
      c.fillStyle = '#193F20';
      c.font = '900 59px "Arial Black", Arial, sans-serif';
      c.textAlign = 'center';
      c.fillText('SPINACI', 0, 15, w * 0.86);
      for (let i = -1; i < 2; i++) {
        c.beginPath();
        c.ellipse(i * 19, -51 + Math.abs(i) * 4, 8, 15, i * 0.73, 0, TAU);
        c.fill();
      }
      c.fillStyle = '#B72520';
      c.fillRect(-53, 29, 106, 9);
    }, [0, 0, 0.177], 0.34, 0.236, can);
    label.rotation.z = 0.072;
    const top = new THREE.Group();
    st.add(top);
    m.rod('*#B1BDC3', [0, -0.006, 0], [0, 0.006, 0], 0.165, 0.165, top);
    m.ring('*#E3ECEF', [0, 0.007, 0], 0.123, 0.006, top).rotation.x = Math.PI / 2;
    m.ring('*#B1BDC3', [0.04, 0.017, 0], 0.054, 0.011, top).rotation.x = Math.PI / 2;
    popIn(s, st, 0, 0.166);
    s.tl.to(st.scale, { x: 1.14, y: 0.66, z: 1.14, duration: 0.08, ease: 'power2.in' }, 0.2);
    s.tl.to(st.scale, { x: 1, y: 1, z: 1, duration: 0.213, ease: 'elastic.out(1, 0.47)' }, 0.28);
    // The lid and the stamped rim part company on the squeeze.
    top.rotation.x = can.rotation.x;
    top.position.set(0, 0.21, 0.05);
    s.tl.to(top.position, { x: s.fit(0.429, 0.231), z: 0.213, duration: 0.486, ease: 'sine.out' }, 0.28);
    s.tl.to(top.position, { y: 1.176, duration: 0.221, ease: 'power1.out' }, 0.28);
    s.tl.to(top.position, { y: -0.446, duration: 0.265, ease: 'power1.in' }, 0.501);
    s.tl.to(top.rotation, { x: TAU * 1.5, z: Math.PI, duration: 0.491, ease: 'none' }, 0.28);
    for (let i = 0; i < 7; i++) {
      const leaf = new THREE.Group();
      st.add(leaf);
      m.ball(i % 2 ? '#6CB63B' : '#2B872D', [0, 0, 0], [0.046, 0.102, 0.019], leaf);
      m.rod('#B2D765', [0, -0.124, 0.018], [0, 0.081, 0.018], 0.007, 0.002, leaf);
      const t = 0.286 + i * 0.016;
      fly(s, leaf, { from: [0, 0.184, 0.01], to: [-0.379 - s.rng() * 0.152, 0.443 + s.rng() * 0.186, 0.16],
        arc: 0.31 + s.rng() * 0.485, t, dur: 0.317, ease: 'none', spin: [5, s.rng() * 11, 6 + i] });
      s.tl.to(leaf.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.082, ease: 'power2.in' }, t + 0.235);
    }
    s.at(0.28, () => {
      const top = s.p(x, -0.244, 0.208);
      flakes(s, top, { count: 26, color: ['#43A047', '#2E7D32', '#7CB342'], shape: 'feather', size: [0.05, 0.09], speed: [2, 3.6], dir: dir(s, -0.3, 1, 0.2), cone: 0.5, gravity: 3.2, spread: 0.05, life: [0.7, 1.1] });
      glint(s, top, { color: '#E8FFD0' });
      s.fx.sfx('ui_click', { volume: 0.45, rate: 0.8 });
    });
    emblem(s, drawAnchor, { t: 0.42, w: 0.42, at: s.p(-0.82, 0.1, 0.1), blend: 'alpha', hold: 0.35, drift: 1.12 });
    s.at(0.42, () => s.fx.sfx('rarity_rare', { volume: 0.28, rate: 1.25 }));
    s.drop(st, 0.8, 0.15);
  },

  // Hulk — two giant green hands clap above the slab: Thunderclap shockwave, HULK SPACCA!, and shreds of purple trousers flutter down.
  hulk: (s) => {
    const st = stage(s, 0, 1.036, -0.164);
    const c0 = s.p(0, 1.036, -0.164);
    const size = s.fit(1.999, 1.762);
    for (const sign of [-1, 1]) {
      const giant = hand(s, st, '#408A39', '#9CB65F');
      const h = giant.root;
      h.scale.set(size * sign, size, size);
      h.position.set(sign * s.fit(1.212, 0.921), -0.318, 0);
      h.rotation.set(-0.385, -sign * 0.46, 0, 'XYZ');
      const muscle = parts(s, h);
      muscle.ball('#347534', [0, -0.293, -0.017], [0.127, 0.172, 0.116]);
      muscle.ball('#519441', [0.034, -0.294, -0.029], [0.102, 0.145, 0.121]).rotation.z = 0.082;
      muscle.ball('#498238', [-0.071, -0.309, -0.016], [0.074, 0.133, 0.098]).rotation.z = -0.148;
      muscle.rod('#3C7A39', [0, -0.269, -0.021], [0, -0.14, 0], 0.099, 0.085);
      muscle.rod('#30612B', [-0.092, -0.33, 0.072], [-0.047, -0.186, 0.072], 0.01, 0.005);
      muscle.rod('#73AA46', [0.071, -0.351, 0.089], [0.029, -0.256, 0.102], 0.009, 0.008);
      muscle.rod('#73AA46', [0.029, -0.256, 0.102], [0.058, -0.167, 0.066], 0.008, 0.004);
      // Torn fabric flares open on the backswing. It hides the ends of the
      // forearms without making them read as flat circular sections.
      muscle.ball('#54265C', [0, -0.413, -0.022], [0.134, 0.066, 0.132]);
      for (let i = 0; i < 10; i++) {
        const knot = new THREE.Group();
        knot.rotation.y = TAU * i / 10;
        h.add(knot);
        const flap = muscle.cut(i % 3 ? '#622772' : '#813970', [0, -0.396, 0.119], [[-0.037, 0.041], [0.044, 0.063], [0.041, -0.038], [0.008, -0.077 - (i % 3) * 0.031], [-0.041, -0.044]], 0.01, knot);
        s.tl.to(flap.rotation, { x: 0.779, duration: 0.136, repeat: 1, yoyo: true }, 0.211 + i * 0.006);
      }
      for (const finger of giant.fingers) {
        muscle.ball('#538E37', [0, 0.024, -0.021], [0.038, 0.056, 0.03], finger.base);
      }
      const flex = { t: 0 };
      giant.pose([0.104, 0.085, 0.146, 0.173], 0.209, 0.015);
      s.tl.to(h.position, { x: sign * (0.067 * size), y: 0, duration: 0.21, ease: 'power3.in' }, 0);
      s.tl.to(h.rotation, { y: -sign * Math.PI / 2, x: -0.478, duration: 0.21, ease: 'power2.in' }, 0);
      s.tl.to(flex, { t: 1, duration: 0.194, ease: 'power2.in', onUpdate: () => giant.pose(0.103 * (1 - flex.t), 0.197 - flex.t * 0.167, 0.009) }, 0);
      const x = s.fit(0.913, 0.784) * sign;
      s.tl.to(h.position, { x, y: -0.22, duration: 0.209, ease: 'power2.out' }, 0.246);
      s.tl.to(h.rotation, { x: -0.228, y: -sign * 0.47, duration: 0.204, ease: 'power2.out' }, 0.246);
      s.tl.to(flex, { t: 2, duration: 0.146, ease: 'power2.in', onUpdate: () => {
        const curl = flex.t - 1;
        giant.pose(0.993 * curl, 0.053 * (1 - curl), 0.949 * curl);
      } }, 0.323);
      // The arms turn in the recoil. Plant the closed knuckles on both
      // sides of the base as the slab comes back down.
      const target = ground(s, x, 0.064, 0.012);
      const land = st.worldToLocal(target.clone().addScaledVector(s.up, size * 0.171));
      s.tl.to(h.rotation, { z: sign * Math.PI, x: 0.183, y: sign * 0.628, duration: 0.19, ease: 'power2.inOut' }, 0.418);
      s.tl.to(h.position, { x: land.x, y: land.y, z: land.z, duration: 0.157, ease: 'power3.in' }, 0.463);
      s.at(0.62, () => {
        s.fx.shockwave(target, { facing: 'y', radius: 0.539, color: '#A8D43E', duration: 0.312, thickness: 0.067 });
        shards(s, target, { count: 13, color: ['#9E9072', '#675A49'], speed: [0.946, 2.757] });
      });
      s.tl.to(h.position, { y: land.y + 0.136, duration: 0.061, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.621);
    }
    s.at(0.21, () => {
      s.fx.shockwave(c0, { facing: 'camera', radius: 2.3, color: '#D8FFC8', duration: 0.45, thickness: 0.06, intensity: 3.2 });
      s.fx.shock(c0, { strength: 0.035, radius: 0.7, duration: 0.45 });
      s.fx.flash('#EFFFE8', 0.2, 0.22);
      s.fx.hitStop(0.05);
      s.fx.shake(0.25);
      s.fx.fov(2.5);
      s.fx.light(s.p(0, 1.0, 0.2), { color: '#7CFF6B', intensity: 14, duration: 0.367 });
      streaks(s, c0, s.right, { count: 10, color: ['#E8FFE0', '#9CFF8A'], spread: [0.1, 0.5, 0.1] });
      streaks(s, c0, s.right.clone().negate(), { count: 10, color: ['#E8FFE0', '#9CFF8A'], spread: [0.1, 0.5, 0.1] });
      s.fx.sfx('clash_hit', { volume: 0.55, rate: 0.65 });
    });
    s.drop(st, 0.834, 0.2);
    word(s, 'HULK SPACCA!', { t: 0.304, fill: '#8BFF6B', stroke: '#16320E', halo: '#2E7D32', skew: -0.12, w: 1.7, aspect: 0.24, where: 'below', hold: 0.45 });
    s.at(0.3, () => s.fx.sfx('mythic_rumble', { volume: 0.35, rate: 1.1 }));
    s.at(0.36, () =>
      flakes(s, s.p(0, 1.0, 0.05), { count: 22, color: ['#6A1B9A', '#8E44AD', '#4A148C'], shape: 'square', size: [0.04, 0.08], spread: [0.9, 0.15, 0.2], speed: [0.3, 1.0], gravity: 1.3, life: [0.8, 1.2] }),
    );
  },

  // Invincible — the show's yellow title card slams in above the slab... and gets punched and splattered, like Mark every episode.
  invincible: (s) => {
    const obj = stage(s, 0, 1.126, 0.076);
    const card = { obj, mesh: new THREE.Group() };
    obj.add(card.mesh);
    const paper = spriteMat(s, canvasTex(s, drawTitleCard, 512, 0.26), { blend: 'alpha' });
    // All wedges sample one uninterrupted print. Each pivots around its own
    // centroid only after the impact has left the ink on the title.
    const corners = [[0, 0], [0.19, 0], [0.343, 0], [0.616, 0], [0.797, 0], [1, 0], [1, 0.48],
      [1, 1], [0.839, 1], [0.661, 1], [0.47, 1], [0.263, 1], [0, 1], [0, 0.537]] as const;
    corners.forEach(([u, v], i) => {
      const [a, b] = corners[(i + 1) % corners.length]!;
      const cx = (u + a + 0.695) / 3, cy = (v + b + 0.455) / 3;
      const shape = new THREE.BufferGeometry();
      const p: number[] = [];
      const uv = [0.695, 0.455, u, v, a, b];
      for (let k = 0; k < uv.length; k += 2) p.push((uv[k]! - cx) * 1.7, (uv[k + 1]! - cy) * 0.442, 0);
      shape.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
      shape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const shard = prop(s, shape, paper, [(cx - 0.5) * 1.7, (cy - 0.5) * 0.442, 0], card.mesh);
      shard.renderOrder = 30;
      const at = 0.567 + (i % 5) * 0.019;
      s.tl.to(shard.position, { x: 2.101 * (cx - 0.512), y: (cy - 0.5) * 1.762 - 0.19, z: (i % 4) * 0.108, duration: 0.302, ease: 'power2.in' }, at);
      s.tl.to(shard.rotation, { z: (i % 2 ? 1 : -1) * 1.291, x: (i % 3 - 1) * 3.124, duration: 0.321, ease: 'power2.in' }, at);
    });
    const punch = miniature(s, s.p(s.fit(1.639, 1.18), 0.32, 0.368));
    const arm = hand(s, punch.pivot, '#165197');
    arm.pose([0.977, 0.961, 0.966, 0.984], 0.015, 0.98);
    arm.root.scale.setScalar(1.459);
    for (const digit of arm.fingers) {
      punch.ball('#2471AD', [0, 0.016, -0.026], [0.034, 0.047, 0.017], digit.base);
      punch.rod('#142F61', [-0.025, -0.009, -0.042], [-0.03, -0.084, -0.066], 0.008, 0.004, digit.base);
    }
    arm.root.rotation.set(0.021, 2.774, 1.126, 'ZYX');
    punch.rod('#171B26', [0, -0.622, 0], [0, -0.134, 0], 0.136, 0.083, arm.root);
    punch.rod('#1E66B3', [0, -0.376, 0], [0, -0.141, 0], 0.103, 0.108, arm.root);
    punch.box('#FDE127', [0, -0.396, -0.108], [0.087, 0.143, 0.016], arm.root);
    const stop = s.p(0.571, 1.024, 0.216);
    const recoil = s.p(s.fit(1.334, 0.945), 0.276, 0.006);
    punch.show(0.111, 0.542, 0.143);
    s.tl.to(punch.carrier.position, { x: stop.x, y: stop.y, z: stop.z, duration: 0.186, ease: 'power3.in' }, 0.154);
    s.tl.to(punch.carrier.position, { x: recoil.x, y: recoil.y, z: recoil.z, duration: 0.26, ease: 'power2.out' }, 0.384);
    s.tl.to(arm.root.rotation, { z: 0.401, y: 1.498, duration: 0.257, ease: 'power2.inOut' }, 0.378);
    s.tl.fromTo(card.obj.scale, { x: 1.4, y: 1.4, z: 1.4 }, { x: 1, y: 1, z: 1, duration: 0.16, ease: 'power3.out', immediateRender: false }, 0);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.4 }));
    const hit = s.p(0.35, 1.1, 0.12);
    // A blood splat stamped on the title where the punch lands: it tilts and falls with the card until the drop.
    const splatMat = spriteMat(s, canvasTex(s, drawSplat, 256), { blend: 'alpha', opacity: 0 });
    const splat = s.fx.add(new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.42), splatMat), card.mesh);
    splat.position.set(0.33, -0.02, 0.01);
    splat.renderOrder = 31;
    splat.frustumCulled = false;
    splat.scale.setScalar(0.001);
    s.tl.set(splatMat, { opacity: 1 }, 0.34);
    s.tl.fromTo(splat.scale, { x: 0.3, y: 0.3, z: 0.3 }, { x: 1, y: 1, z: 1, duration: 0.1, ease: 'back.out(2.5)', immediateRender: false }, 0.34);
    s.tl.to(splatMat, { opacity: 0, duration: 0.134, ease: 'power2.out' }, 0.637);
    s.at(0.34, () => {
      streaks(s, s.p(1.4, 1.1, 0.1), s.right.clone().negate(), { count: 12, color: ['#FFFFFF', '#FFE100'], spread: [0.05, 0.15, 0.05] });
      burst(s, { count: 22, at: hit, spread: 0.08, velocity: { dir: dir(s, -0.5, 0.2, 1), cone: 1.0, speed: [0.8, 2.2] }, life: [0.5, 0.9], size: [0.06, 0.12], color: ['#B3121F', '#7A0A12', '#D61A2A'], gravity: 6, drag: 1.2, shape: 'dot', blend: 'alpha', intensity: [0.9, 1] });
      s.fx.shake(0.16);
      s.fx.light(hit, { color: '#FF4A4A', intensity: 10, duration: 0.3 });
      s.fx.sfx('mythic_punch', { volume: 0.4, rate: 1.15 });
    });
    s.tl.to(card.mesh.rotation, { z: -0.2, duration: 0.18, ease: 'power2.out' }, 0.34);
    const fall = s.p(0.25, 0.92, 0.08);
    s.tl.to(card.obj.position, { x: fall.x, y: fall.y, z: fall.z, duration: 0.45, ease: 'power2.in' }, 0.4);
    s.drop(card.obj, 0.72, 0.25);
  },

  // John McClane — a Nakatomi window pane beside the slab is shot out in a spray of glass, and a Christmas-red YIPPEE-KI-YAY sparkles above.
  'john-mcclane': (s) => {
    const st = stage(s, -0.88, 0.2, -0.1);
    const win = new THREE.Group();
    win.rotation.y = 0.45;
    st.add(win);
    // Faint see-through glass in a dark office-window frame (with a transom bar), so it reads as a window, not a card.
    const paneMat = solidMat(s, '#8FB4C8', { metal: 0.2, rough: 0.3, opacity: 0 });
    const pane = prop(s, new THREE.BoxGeometry(0.62, 0.95, 0.012), paneMat, undefined, win);
    const frameMat = solidMat(s, '#2B2F36', { metal: 0.6, rough: 0.45, opacity: 0 });
    const railGeo = new THREE.BoxGeometry(0.67, 0.025, 0.03);
    const stileGeo = new THREE.BoxGeometry(0.025, 0.95, 0.03);
    for (const y of [0.4875, -0.4875, 0.12]) prop(s, railGeo, frameMat, [0, y, 0], win);
    for (const x of [0.3225, -0.3225]) prop(s, stileGeo, frameMat, [x, 0, 0], win);
    s.tl.to(paneMat, { opacity: 0.07, duration: 0.08 }, 0);
    s.tl.to(frameMat, { opacity: 1, duration: 0.08 }, 0);
    s.at(0.06, () => glint(s, s.p(-0.72, 0.5, 0), { size: 0.28 }));
    const c0 = s.p(-0.88, 0.2, -0.1);
    s.at(0.18, () => s.fx.sfx('clash_hit', { volume: 0.25, rate: 2.0 }));
    s.at(0.2, () => {
      shards(s, c0, { count: 40, color: ['#E3F2FD', '#B3E5FC', '#FFFFFF'], speed: [1, 2.6], dir: dir(s, -1, 0.4, 0.35), cone: 1.0, size: [0.06, 0.12] });
      glint(s, c0, { size: 0.45 });
      s.fx.light(c0, { color: '#DDF2FF', intensity: 12, duration: 0.3 });
      s.fx.shake(0.1);
      s.fx.sfx('mythic_glass', { volume: 0.4, rate: 1.1 });
    });
    // The glass is shot out; the empty frame lingers a beat.
    s.drop(pane, 0.2, 0.03);
    s.drop(st, 0.5, 0.15);
    word(s, 'YIPPEE-KI-YAY', { t: 0.3, fill: '#D32F2F', stroke: '#F5E6B8', halo: '#FFD54F', w: 1.6, aspect: 0.2, italic: true, hold: 0.45 });
    s.at(0.32, () =>
      flakes(s, s.p(0, 1.15, 0.1), { count: 14, shape: 'star', color: ['#FFD54F', '#FFF3C4'], blend: 'add', size: [0.03, 0.05], spread: [0.8, 0.1, 0.1], speed: [0.2, 0.7], gravity: 0.8, life: [0.6, 1.0] }),
    );
  },

  // Lobo — his chain-hook lassoes around the slab's head and slams into the pedestal; a puff of cigar smoke. BASTICH!
  lobo: (s) => {
    const x = s.fit(1.203, 0.976);
    const land = ground(s, 0.748, 0.153, 0.028);
    const path = new THREE.CatmullRomCurve3([
      s.p(-x, -0.721, 0.132), s.p(-x, 0.491, -0.291),
      s.p(-0.526, 1.078, -0.513), s.p(0.527, 1.237, -0.348),
      s.p(0.881, 0.966, -0.172), s.p(-0.236, 0.911, 0.379),
      s.p(-0.811, 1.136, 0.14), s.p(0.193, 1.382, -0.37),
      s.p(x, 0.896, -0.35), s.p(x, -0.091, 0.014), land.clone().addScaledVector(s.up, 0.451),
    ]);
    const chain = chainAlong(s, path, 34, 0.168, '*#B9C9D4', '*#767F8E');
    const hook = miniature(s, chain.head);
    hook.ring('*#A6B6C7', [0, 0, 0], 0.074, 0.018);
    hook.rod('*#697785', [0, -0.061, 0], [0, -0.257, 0], 0.041, 0.036);
    for (let i = 0; i < 4; i++)
      hook.rod(i === 3 ? '*#CE1429' : '*#CED9E6', [0, -0.061 - i * 0.026, 0], [0, -0.079 - i * 0.026, 0], 0.048, 0.044);
    const barb = new THREE.TorusGeometry(0.139, 0.037, 8, 24, Math.PI);
    barb.rotateZ(Math.PI);
    hook.part(barb, '*#C3D0D8', [-0.139, -0.251, 0]);
    hook.rod('*#D6E4ED', [-0.278, -0.252, 0], [-0.231, -0.091, 0], 0.036, 0);
    hook.rod('*#D6E4ED', [-0.254, -0.177, 0], [-0.194, -0.211, 0], 0.019, 0.001);
    const run = { p: 0 };
    const track = () => {
      chain.update(run.p);
      hook.carrier.position.copy(chain.head);
    };
    hook.show(0, 0.981, 0.089);
    s.tl.to(run, { p: 0.808, duration: 0.439, ease: 'power1.inOut', onUpdate: track }, 0);
    s.tl.to(run, { p: 1, duration: 0.113, ease: 'power2.in', onUpdate: track }, 0.439);
    s.tl.fromTo(hook.pivot.rotation, { z: s.ctx.sm.rig.calm ? -0.401 : -TAU }, { z: -0.164, duration: 0.551, ease: 'power1.inOut' }, 0);
    s.tl.to(hook.pivot.rotation, { z: 0.178, duration: 0.103, repeat: 1, yoyo: true, ease: 'power1.out' }, 0.551);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.8 }));
    s.at(0.552, () => {
      sparks(s, land, { count: 18, color: ['#FFF4D0', '#DCE3E8'], speed: [2, 5] });
      shards(s, land, { count: 10, color: ['#6B5F55', '#9A8E80'], speed: [1.2, 3] });
      glint(s, land, { size: 0.35 });
      s.fx.shake(0.12);
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.9 });
    });
    s.drop(chain.carrier, 0.651, 0.236);
    word(s, 'BASTICH!', { t: 0.627, fill: '#F2EDE4', stroke: '#C1121F', halo: '#000000', italic: true, skew: -0.15, w: 1.3, hold: 0.266 });
    const smokeAt = s.p(s.fit(-1.019, -0.843), -0.073, 0.187);
    const cigar = miniature(s, smokeAt);
    cigar.rod('#632816', [-0.326, 0, 0], [0.298, 0, 0], 0.089, 0.051);
    cigar.rod('*#DDA552', [0.039, 0, 0], [0.146, 0, 0], 0.086, 0.08);
    cigar.rod('#AB1731', [0.056, 0, 0], [0.128, 0, 0], 0.086, 0.084);
    cigar.rod('#A19086', [-0.361, 0, 0], [-0.287, 0, 0], 0.084, 0.091);
    const ember = cigar.rod('+#F1350E', [-0.295, 0, 0], [-0.261, 0, 0], 0.096);
    cigar.pivot.rotation.set(0.091, 0.687, -0.508, 'ZYX');
    cigar.show(0.519, 0.937, 0.15);
    s.tl.to(cigar.pivot.rotation, { z: -0.011, y: 1.059, duration: 0.297, ease: 'power1.inOut' }, 0.582);
    for (const t of [0.698, 0.832])
      s.at(t, () => {
        const p = ember.getWorldPosition(new THREE.Vector3());
        smoke(s, p, { count: 7, color: ['#BCC3C9', '#8A857D'], size: [0.151, 0.274], rise: [0.813, 1.41], opacity: [0.433, 0.652] });
        embers(s, p, { count: 6, color: ['#FF4D19'], spread: 0.074 });
      });
  },

  // Omni-Man — he drops from the sky behind the slab with a sonic boom, his red cape sweeps out, and he punches the point home: PENSA, MARK!
  'omni-man': (s) => {
    const streak = prop(s, new THREE.SphereGeometry(0.06, 10, 8), glowMat(s, '#FFFFFF', { intensity: 3 }).material);
    const boom = s.p(0.15, 1.0, -0.5);
    fly(s, streak, {
      from: s.p(0.35, 4.2, -0.9),
      to: boom,
      dur: 0.14,
      ease: 'power3.in',
      trail: { color: '#FFE8E8', width: 0.12, length: 10, intensity: 2.4 },
      onArrive: () => {
        s.fx.shockwave(boom, { facing: 'y', radius: 1.5, color: '#F0F0F0', duration: 0.42, thickness: 0.05, intensity: 3 });
        streaks(s, boom, s.up.clone().negate(), { count: 14, color: ['#FFFFFF', '#FFD6D6'], spread: [0.4, 0.1, 0.4] });
        s.fx.shock(boom, { strength: 0.025, radius: 0.5, duration: 0.35 });
        s.fx.shake(0.16);
        s.fx.light(boom, { color: '#FFFFFF', intensity: 14, duration: 0.35 });
        s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.6 });
      },
    });
    s.drop(streak, 0.14, 0.05);

    const { root, arm } = pivot(s, 0.194, 0.768, -0.859);
    // Air catches the hem first. The shoulder stays pinned while the
    // wave runs out to the free edge and the fabric settles.
    const cape = drape(s.ctx, s.tl, 0, 111, s.fit(1.922, 1.48), 1.803, (c, w, h) => {
      const field = c.createLinearGradient(0, 0, w, h);
      field.addColorStop(0, '#61152A');
      field.addColorStop(0.55, '#C41128');
      field.addColorStop(1, '#7C1023');
      c.fillStyle = field;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(w, 0); c.lineTo(w, h);
      c.quadraticCurveTo(w * 0.461, h * 0.841, 0, h * 0.949);
      c.closePath(); c.fill();
      c.strokeStyle = '#FF5252';
      c.lineWidth = 7; c.stroke();
      c.fillStyle = '#540C224F';
      for (let i = 1; i < 6; i++) {
        const x = w * i / 6;
        c.beginPath(); c.moveTo(x, 0); c.lineTo(x + 33, 0); c.lineTo(x + 11, h * 0.849); c.fill();
      }
    }, 0.862, 0.392);
    arm.add(cape);
    popIn(s, arm, 0.109, 0.201);
    s.tl.fromTo(arm.rotation, { z: -0.306, x: -0.71 }, { z: 0.586, x: -0.095, duration: 0.235, ease: 'power2.out' }, 0.122);
    s.tl.to(arm.rotation, { z: -0.176, x: 0.211, duration: 0.431, ease: 'sine.inOut' }, 0.351);
    s.drop(root, 0.866, 0.184);

    // Clenched gloves punch past both edges. At the second accent he
    // unfolds just the index fingers and draws them to his temples.
    for (const d of [-1, 1]) {
      const reach = s.fit(1.172, 0.901);
      const m = miniature(s, s.p(reach * d, -0.344, -0.336));
      const fist = hand(s, m.pivot, '#C72231', '#EE3844');
      const knuckles = { curl: 1.02 };
      const bend = () => fist.pose([knuckles.curl, 1.036, 1.043, 0.985], 0.093, 0.905);
      bend();
      m.rod('#AC142D', [0, -0.165, 0], [0, -0.483, -0.203], 0.099, 0.155);
      m.rod('#AC142D', [0, -0.136, 0], [0, -0.407, -0.157], 0.121, 0.179);
      m.rod('#EC3848', [0, -0.369, -0.141], [0, -0.412, -0.165], 0.183, 0.191);
      m.rod('#8BCADC', [0, -0.395, -0.157], [0, -0.66, -0.402], 0.169, 0.204);
      m.ball('#8BCADC', [0, -0.626, -0.359], [0.203, 0.222, 0.206]);
      m.rod('#821128', [0, -0.252, -0.063], [0, -0.269, -0.073], 0.154, 0.158);
      const t = d > 0 ? 0.42 : 0.347;
      popIn(s, m.pivot, t - 0.179, 0.164, s.fit(1.379, 1.109));
      const at = s.p(d * s.fit(0.825, 0.668), 0.287, 0.415);
      s.tl.to(m.carrier.position, { x: at.x, y: at.y, z: at.z, duration: 0.164, ease: 'power2.in' }, t - 0.164);
      m.pivot.rotation.set(1.493, 0, -0.395 * d);
      fist.root.scale.x = d;
      s.at(t, () => {
        s.fx.shockwave(at, { facing: 'camera', radius: 0.492, color: '#FFD6D6', duration: 0.205, thickness: 0.081 });
        sparks(s, at, { count: 13, color: ['#FFFFFF', '#FF4A4A'], speed: [2, 5] });
        s.fx.light(at, { color: '#FF5A5A', intensity: 7, duration: 0.228 });
        s.fx.shake(0.114);
        s.fx.sfx('mythic_punch', { volume: 0.31, rate: d > 0 ? 0.791 : 1.093 });
      });
      const back = s.p(d * reach, 0.188, 0.079), point = s.p(d * s.fit(0.827, 0.772), 0.274, 0.364);
      s.tl.to(m.carrier.position, { x: back.x, y: back.y, z: back.z, duration: 0.544 - t, ease: 'power2.out' }, t);
      s.tl.to(m.pivot.rotation, { x: 0.119, y: -0.237 * d, z: 1.033 * d, duration: 0.273, ease: 'power2.out' }, t);
      s.tl.to(knuckles, { curl: 0.034, duration: 0.109, ease: 'power2.out', onUpdate: bend }, 0.529);
      s.tl.to(m.carrier.position, { x: point.x, y: point.y, z: point.z, duration: 0.117, ease: 'power2.in' }, 0.561);
      s.tl.to(m.pivot.rotation, { z: d * 1.199, duration: 0.067, repeat: 1, yoyo: true, ease: 'sine.inOut' }, 0.718);
      s.drop(m.carrier, 0.891, 0.158);
    }
    word(s, 'PENSA, MARK!', { t: 0.534, fill: '#F0F0F0', stroke: '#C1121F', halo: '#000000', w: 1.6, aspect: 0.24, hold: 0.4 });
  },

  // Rambo — an explosive arrow whips across and sticks in the pedestal, its charge blinks red twice... and blows.
  rambo: (s) => {
    const mobile = s.fx.camera.aspect < 0.76;
    const { root, arm } = pivot(s, mobile ? 0.898 : 1.196, 0.359, 0.25);
    const to = ground(s, 0.854, 0.312, 0.02);
    const hit = root.worldToLocal(to.clone());
    const reach = hit.length();
    arm.rotation.set(0, -Math.asin(hit.z / reach), Math.atan2(hit.y, hit.x), 'ZYX');
    const bow = new THREE.Group();
    const arrow = new THREE.Group();
    arm.add(bow, arrow);
    const m = parts(s, bow);
    const n = parts(s, arrow);
    const half = mobile ? 0.367 : 0.589;
    const up = V(0, 1, 0);
    const delta = V();
    m.rod('#796042', [0, -0.118, 0], [0, 0.118, 0], 0.032);
    for (const sign of [-1, 1]) {
      const draw = { x: -0.201 };
      const cam = new THREE.Group();
      cam.position.set(-0.15, half * sign, 0);
      bow.add(cam);
      m.ring('*#899188', [0, 0, 0], 0.07, 0.016, cam);
      m.rod('*#B88A49', [0, 0, -0.015], [0, 0, 0.015], 0.024, 0.024, cam);
      for (let k = 0; k < 3; k++) m.box('*#C3A46D', [0, 0, 0], [0.012, 0.13, 0.016], cam).rotation.z = k * Math.PI / 3;
      m.rod('#496047', [0, 0.087 * sign, 0], [0.058, half * 0.56 * sign, 0], 0.049, 0.033);
      m.rod('*#616C69', [0.058, half * 0.56 * sign, 0], [-0.15, half * sign, 0], 0.031, 0.02);
      const cord = m.rod('#F0D8B5', [0, -0.5, 0], [0, 0.5, 0], 0.008);
      const follow = () => {
        delta.set(draw.x - cam.position.x, -cam.position.y, 0);
        cord.position.copy(cam.position).addScaledVector(delta, 0.5);
        cord.scale.y = delta.length();
        cord.quaternion.setFromUnitVectors(up, delta.normalize());
        cam.rotation.z = sign * draw.x * 4.65;
      };
      follow();
      s.tl.to(draw, { x: -0.553, duration: 0.173, ease: 'power1.out', onUpdate: follow }, 0);
      s.tl.to(draw, { x: -0.093, duration: 0.048, ease: 'power1.in', onUpdate: follow }, 0.173);
      s.tl.to(draw, { x: -0.186, duration: 0.066, ease: 'back.out(1.7)', onUpdate: follow }, 0.221);
    }
    n.rod('*#C2AE82', [-0.896, 0, 0], [-0.118, 0, 0], 0.018, 0.014);
    n.rod('#3C3324', [-0.718, 0, 0], [-0.671, 0, 0], 0.024);
    n.rod('#ED493B', [-0.66, 0, 0], [-0.626, 0, 0], 0.024);
    for (const side of [-1, 1]) {
      n.cut('#C53025', [-0.801, 0.037 * side, 0], [[0, 0], [0.176, 0], [0.099, 0.056], [0, 0.057]], 0.009)
        .rotation.x = side < 0 ? Math.PI : 0;
    }
    n.rod('#94914D', [-0.239, 0, 0], [-0.057, 0, 0], 0.063);
    n.rod('*#D6BD8E', [-0.06, 0, 0], [0, 0, 0], 0.063, 0.002);
    for (const x of [-0.217, -0.082]) n.rod('#43392D', [x - 0.014, 0, 0], [x + 0.014, 0, 0], 0.07);
    n.ball('+#FF2E18', [-0.147, 0, 0.062], [0.028, 0.022, 0.013]);
    popIn(s, arm, 0, 0.094, 1, 'sine.out');
    arrow.position.x = 0.695;
    s.tl.to(arrow.position, { x: 0.343, duration: 0.173, ease: 'power1.out' }, 0);
    s.tl.to(arrow.position, { x: 0.803, duration: 0.048, ease: 'power1.in' }, 0.173);
    s.tl.to(arrow.position, { x: reach, duration: 0.067, ease: 'none' }, 0.221);
    s.tl.to(bow.rotation, { z: 0.25, duration: 0.18, ease: 'power1.out' }, 0.216);
    s.drop(bow, 0.233, 0.149);
    s.at(0.288, () => {
      sparks(s, to, { count: 6, speed: [1, 2.5] });
      s.fx.sfx('ui_click', { volume: 0.43, rate: 0.64 });
    });
    for (const t of [0.337, 0.45]) s.at(t, () => glint(s, worldOf(arrow, V(-0.147, 0, 0.076)), { color: '#FF3030', size: 0.359, life: 0.111 }));
    s.at(0.568, () => {
      s.fx.sphere(to, { color: '#FF8A3D', radius: 0.45, duration: 0.35, mode: 'energy', intensity: 3 });
      smoke(s, to, { count: 12, color: ['#3A332E', '#5A5048'], size: [0.25, 0.42], opacity: [0.28, 0.42], rise: [0.5, 1.4] });
      sparks(s, to, { count: 24, color: ['#FFE0A8', '#FF7A2A'], speed: [3, 6.5] });
      shards(s, to, { count: 10, color: ['#6B5F55', '#9A8E80'] });
      s.fx.light(to, { color: '#FF8A3D', intensity: 22, duration: 0.45, distance: 5 });
      s.fx.shake(0.18);
      s.fx.sfx('mythic_explosion', { volume: 0.45, rate: 1.05 });
    });
    s.drop(arrow, 0.566, 0.044);
  },

  // Shrek — an onion pops up beside the slab and peels off its layers one by one ("ogres have layers")... then a swamp-green whiff.
  shrek: (s) => {
    const st = stage(s, -0.78, -0.48, 0.22);
    const layers = (
      [
        [0.17, '#B88A4A'],
        [0.14, '#E6D3A3'],
        [0.11, '#F3EAD0'],
      ] as const
    ).map(([r, col], i) => {
      const m = solidMat(s, col, { metal: 0, rough: 0.45, emissive: col, emissiveIntensity: 0.08 });
      const mesh = prop(s, new THREE.SphereGeometry(r, 18, 14), m, undefined, st);
      mesh.scale.set(1, 1.12, 1);
      // Inner layers draw first, so a peeling (fading) outer layer blends over the next one instead of hiding it.
      mesh.renderOrder = -1 - i;
      return { mesh, m, col };
    });
    const sprout = prop(s, new THREE.ConeGeometry(0.03, 0.16, 6), solidMat(s, '#7CB342', { metal: 0, rough: 0.6 }), [0, 0.24, 0], st);
    popIn(s, st, 0, 0.18);
    const at = s.p(-0.78, -0.48, 0.22);
    for (let i = 0; i < 2; i++) {
      const { mesh, m, col } = layers[i]!;
      const t = 0.24 + i * 0.16;
      s.tl.to(mesh.scale, { x: 1.7, y: 1.9, z: 1.7, duration: 0.2, ease: 'power2.out' }, t);
      s.tl.to(m, { opacity: 0, duration: 0.2, ease: 'power1.in' }, t);
      // A peeled layer at opacity 0 would still write depth (a dark hole in the haze): hide it once gone.
      s.at(t + 0.21, () => {
        mesh.visible = false;
      });
      s.tl.to(sprout.position, { y: i ? 0.185 : 0.215, duration: 0.18, ease: 'power2.out' }, t + 0.02);
      s.at(t, () => flakes(s, at, { count: 7, color: [col, '#8A6A3A'], shape: 'feather', size: [0.04, 0.07], speed: [0.8, 1.8], cone: Math.PI, gravity: 2.4, spread: 0.12 }));
    }
    s.at(0.24, () => s.fx.sfx('ui_swap', { volume: 0.3, rate: 1.3 }));
    s.at(0.58, () => smoke(s, s.p(-0.78, -0.3, 0.2), { count: 8, color: ['#9CCC65', '#7CB342'], size: [0.16, 0.3], opacity: [0.2, 0.32], rise: [0.3, 0.7] }));
    s.drop(st, 0.8, 0.2);
  },

  // Toph Beifong — seismic sense: white echo rings run across the pedestal, then earth pillars jut up around the slab and sink back.
  'toph-beifong': (s) => {
    for (let i = 0; i < 3; i++) {
      s.at(i * 0.1, () => s.fx.shockwave(ground(s, 0, 0, 0.02), { facing: 'y', radius: 1.3 + i * 0.25, thickness: 0.025, color: '#F4F8FF', duration: 0.5, intensity: 2.2 }));
    }
    s.at(0, () => s.fx.sfx('vfx_impact', { volume: 0.3, rate: 1.4 }));
    const rock = solidMat(s, '#A38454', { metal: 0, rough: 0.95, emissive: '#B08A45', emissiveIntensity: 0.26 });
    const spots: readonly (readonly [number, number, number])[] = [[-0.94, 0.05, 0.79], [0.94, 0.08, 0.92], [-0.73, -0.48, 1.34], [0.69, -0.5, 1.24]];
    spots.forEach(([x, z, hgt], i) => {
      const g = new THREE.CylinderGeometry(0.137, 0.19, hgt, 5);
      const a = g.getAttribute('position');
      for (let k = 0; k < a.count; k++) if (a.getY(k) > 0) a.setY(k, a.getY(k) + a.getX(k) * (i % 2 ? 0.47 : -0.62));
      g.computeVertexNormals();
      g.translate(0, hgt / 2, 0);
      const at = ground(s, x, z, 0);
      const p = prop(s, g, rock, at);
      p.rotation.y = s.rng() * 1.2;
      p.scale.set(1, 0.001, 1);
      const t = 0.32 + i * 0.05;
      s.tl.to(p.scale, { y: 1, duration: 0.14, ease: 'back.out(2.2)' }, t);
      s.at(t, () => {
        shards(s, at, { count: 8, color: ['#8A7A62', '#5E5242'], speed: [1.2, 3], cone: 0.7 });
        smoke(s, at, { count: 3, size: [0.15, 0.25], opacity: [0.2, 0.3] });
      });
      s.tl.to(p.scale, { y: 0.001, duration: 0.2, ease: 'power2.in' }, 0.88 + i * 0.03);
      s.drop(p, 1.1, 0.1);
    });
    s.at(0.32, () => {
      s.fx.shake(0.16);
      s.fx.sfx('mythic_rumble', { volume: 0.4, rate: 1.2 });
    });
  },
};

export default SET;
