import * as THREE from 'three/webgpu';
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

/** Baki's imaginary praying mantis, rearing with its raptorial forelegs up. */
const drawMantis: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    const col = '#F2E6D0';
    glow(c, 'rgba(242,230,208,0.8)', 18, () => {
      c.fillStyle = col;
      c.strokeStyle = col;
      c.beginPath();
      c.ellipse(34, 52, 20, 64, -0.5, 0, TAU);
      c.fill();
      c.lineWidth = 13;
      c.beginPath();
      c.moveTo(18, 4);
      c.quadraticCurveTo(-4, -30, -26, -62);
      c.stroke();
      poly(c, [[-56, -86], [-8, -92], [-30, -56]], { fill: col });
      c.lineWidth = 2.5;
      c.beginPath();
      c.moveTo(-44, -88);
      c.quadraticCurveTo(-70, -126, -100, -120);
      c.moveTo(-22, -91);
      c.quadraticCurveTo(-30, -130, -6, -124);
      c.stroke();
      c.lineWidth = 9;
      c.beginPath();
      c.moveTo(-18, -44);
      c.lineTo(-80, -100);
      c.lineTo(-104, -30);
      c.stroke();
      c.beginPath();
      c.moveTo(-10, -38);
      c.lineTo(36, -108);
      c.lineTo(66, -48);
      c.stroke();
      c.lineWidth = 3;
      c.beginPath();
      for (let i = 0; i < 4; i++) {
        const u = 0.25 + i * 0.18;
        const ax = -80 + (-104 + 80) * u;
        const ay = -100 + (-30 + 100) * u;
        c.moveTo(ax, ay);
        c.lineTo(ax + 9, ay + 3);
        const bx = 36 + (66 - 36) * u;
        const by = -108 + (-48 + 108) * u;
        c.moveTo(bx, by);
        c.lineTo(bx - 9, by + 3);
      }
      c.stroke();
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(14, 10);
      c.lineTo(-30, 60);
      c.lineTo(-44, 118);
      c.moveTo(22, 14);
      c.lineTo(70, 64);
      c.lineTo(92, 120);
      c.moveTo(30, 24);
      c.lineTo(0, 80);
      c.lineTo(6, 124);
      c.stroke();
    });
    c.fillStyle = '#3A2A1E';
    c.beginPath();
    c.arc(-48, -84, 6, 0, TAU);
    c.fill();
    c.beginPath();
    c.arc(-16, -88, 6, 0, TAU);
    c.fill();
  });

/** Attack Titan head & shoulders: long hair, skinless jaw, green glowing eyes. */
const TITAN_EYE: readonly [number, number] = [20 / 256, 42 / 256];
const drawTitan: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    const body = '#161A19';
    poly(c, [[-128, 128], [-118, 74], [-64, 44], [64, 44], [118, 74], [128, 128]], { fill: body });
    c.fillStyle = body;
    c.fillRect(-30, -4, 60, 56);
    c.beginPath();
    c.ellipse(0, -52, 64, 60, 0, 0, TAU);
    c.fill();
    poly(c, [[-64, -50], [-74, 32], [-48, 8], [-40, -30]], { fill: body });
    poly(c, [[64, -50], [74, 32], [48, 8], [40, -30]], { fill: body });
    c.fillStyle = '#231C1A';
    c.beginPath();
    c.ellipse(0, -30, 44, 56, 0, 0, TAU);
    c.fill();
    c.strokeStyle = '#5A2A24';
    c.lineWidth = 3;
    for (const sx of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.moveTo(sx * (24 + i * 4), -18);
        c.lineTo(sx * (18 + i * 3), 18);
        c.stroke();
      }
    }
    c.strokeStyle = '#6E5A50';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(-18, 6);
    c.lineTo(18, 6);
    for (let i = -3; i <= 3; i++) {
      c.moveTo(i * 5, 1);
      c.lineTo(i * 5, 11);
    }
    c.stroke();
    glow(c, '#35FFC0', 16, () => {
      c.fillStyle = '#B8FFEA';
      for (const sx of [-1, 1]) {
        c.beginPath();
        c.ellipse(sx * TITAN_EYE[0] * 256, -TITAN_EYE[1] * 256, 11, 4, sx * -0.25, 0, TAU);
        c.fill();
      }
    });
  });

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

/** A little flailing figure (a Mishima heir on his way down the ravine). */
const drawTossed: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    const ink = '#F2EDE4';
    glow(c, 'rgba(0,0,0,0.9)', 10, () => {
      c.fillStyle = ink;
      c.strokeStyle = ink;
      c.lineWidth = 16;
      c.beginPath();
      c.arc(0, -62, 26, 0, TAU);
      c.fill();
      poly(c, [[-26, -72], [-42, -106], [-12, -86], [0, -120], [12, -86], [42, -106], [26, -72]], { fill: ink });
      c.beginPath();
      c.moveTo(0, -36);
      c.lineTo(0, 40);
      c.moveTo(0, -20);
      c.lineTo(-56, -70);
      c.moveTo(0, -20);
      c.lineTo(58, -58);
      c.moveTo(0, 40);
      c.lineTo(-48, 104);
      c.moveTo(0, 40);
      c.lineTo(52, 96);
      c.stroke();
    });
  });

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

/** Leonard, Radahn's tiny horse (he holds back the stars so he doesn't crush it). */
const drawPony: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    // Dark silhouette with a light rim: it has to read on the cream pedestal and on the dark table alike.
    const pony = (ink: string, pad: number) => {
      const edge = pad ? { fill: ink, stroke: ink, lineWidth: pad } : { fill: ink };
      c.fillStyle = ink;
      c.strokeStyle = ink;
      c.lineWidth = pad;
      c.beginPath();
      c.ellipse(-6, 6, 62, 32, 0, 0, TAU);
      c.fill();
      if (pad) c.stroke();
      poly(c, [[36, -6], [62, -62], [84, -66], [64, 8]], edge);
      c.beginPath();
      c.ellipse(86, -62, 28, 15, 0.45, 0, TAU);
      c.fill();
      if (pad) c.stroke();
      poly(c, [[66, -80], [72, -98], [78, -78]], edge);
      c.lineWidth = 12 + pad;
      c.beginPath();
      for (const [x0, x1] of [[-50, -56], [-30, -22], [30, 36], [46, 54]] as const) {
        c.moveTo(x0, 22);
        c.lineTo(x1, 96);
      }
      c.stroke();
      c.lineWidth = 9 + pad;
      c.beginPath();
      c.moveTo(-64, -4);
      c.quadraticCurveTo(-100, 10, -96, 60);
      c.stroke();
    };
    glow(c, 'rgba(0,0,0,0.6)', 10, () => pony('#F2EDE4', 16));
    pony('#2A1E18', 0);
    c.fillStyle = '#C2401E';
    c.fillRect(-30, -26, 46, 22);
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
    const m = sprite(s, { draw: drawMantis, w: 2.1, px: 512, at: s.p(0.2, 0.3, -0.55), blend: 'alpha', opacity: 0 });
    m.obj.scale.setScalar(0.85);
    s.tl.to(m.mat, { opacity: 0.55, duration: 0.18, ease: 'power1.out' }, 0);
    s.tl.to(m.obj.scale, { x: 1.06, y: 1.06, z: 1.06, duration: 0.4, ease: 'power2.out' }, 0);
    s.tl.to(m.mesh.rotation, { z: 0.12, duration: 0.16, ease: 'power2.in' }, 0.14);
    s.tl.to(m.mesh.rotation, { z: -0.06, duration: 0.08, ease: 'power3.in' }, 0.3);
    s.at(0.33, () => {
      s.fx.slash(s.p(-0.5, 0.32, 0.22), { color: bone, angle: -0.9, length: 0.8, width: 0.05, duration: 0.14, facing: 'camera', intensity: 2.5 });
      s.fx.slash(s.p(-0.42, 0.12, 0.22), { color: bone, angle: -0.6, length: 0.7, width: 0.04, duration: 0.14, facing: 'camera', intensity: 2.2, delay: 0.04 });
      s.fx.sfx('vfx_slash', { volume: 0.3, rate: 1.35 });
    });
    const hit = s.p(-0.05, 0.75, -0.5);
    s.at(0.5, () => {
      sparks(s, hit, { count: 22, color: [s.c.light, '#FFF4E0'], speed: [3, 6] });
      glint(s, hit, { size: 0.5 });
      flakes(s, s.p(0.2, 0.3, -0.55), { count: 34, spread: [0.7, 0.8, 0.1], shape: 'shard', color: [bone, '#CDBFA4'], speed: [0.8, 2.6], cone: Math.PI, gravity: 2, life: [0.5, 1.0] });
      s.fx.shake(0.14);
      s.fx.light(hit, { color: s.c.light, intensity: 14, duration: 0.35, distance: 4 });
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.25 });
    });
    s.tl.to(m.mat, { opacity: 0, duration: 0.12, ease: 'power2.in' }, 0.5);
    s.tl.to(m.obj.scale, { x: 1.25, y: 1.25, z: 1.25, duration: 0.14, ease: 'power2.out' }, 0.5);
    s.drop(m.obj, 0.64, 0.05);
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
    const W = 2.7;
    const titan = sprite(s, { draw: drawTitan, w: W, px: 512, at: s.p(0, 0.1, -1.0), blend: 'alpha', opacity: 0 });
    const top = s.p(0, 0.55, -1.0);
    s.tl.to(titan.mat, { opacity: 0.85, duration: 0.3, ease: 'power1.out' }, 0.12);
    s.tl.to(titan.obj.position, { x: top.x, y: top.y, z: top.z, duration: 0.45, ease: 'power2.out' }, 0.12);
    s.at(0.56, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * TITAN_EYE[0] * W, 0.55 + TITAN_EYE[1] * W, -0.98), { color: '#8CFFE0', size: 0.32 });
      s.fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.75 });
    });
    s.drop(titan.obj, 0.95, 0.25);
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

    const fists = quads(s, tex, 8, 0.34, 0.34, { cell: [0, 0.5] });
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
      s.fx.light(s.p(0, 0.2, 0.6), { color: '#9C7BFF', intensity: 18, duration: 0.45 });
      s.fx.sfx('mythic_punch', { volume: 0.45, rate: 1.2 });
    });
    word(s, 'オラオラオラ!', { t: 0.58, font: 'cjk', weight: 900, fill: '#E6D8FF', stroke: '#2A1260', halo: '#8F6BFF', skew: -0.12, w: 1.7, hold: 0.28 });
  },

  // Kaido — an azure dragon writhes up behind the slab on a ribbon of wind, then his spiked kanabo comes down: Thunder Bagua, purple lightning on contact.
  kaido: (s) => {
    const ring = stage(s);
    const head = prop(s, new THREE.SphereGeometry(0.075, 12, 8), glowMat(s, '#CFEAFF', { intensity: 3 }).material, undefined, ring);
    const st = { u: 0 };
    const place = (): void => {
      const a = st.u * Math.PI * 3;
      head.position.set(Math.sin(a) * 1.05, -1.1 + st.u * 2.4, -0.55 + 0.25 * Math.cos(a));
    };
    place();
    let stopTrail: ((fade?: number) => void) | null = null;
    s.at(0, () => {
      stopTrail = s.fx.trail(head, { color: '#5FB4FF', width: 0.16, length: 26, intensity: 2.2 });
      smoke(s, s.p(0, -0.9, -0.5), { count: 6, color: ['#E8F2FA', '#C9D8E4'], size: [0.2, 0.35], opacity: [0.15, 0.25] });
    });
    s.tl.to(st, { u: 1, duration: 0.6, ease: 'power1.inOut', onUpdate: place }, 0);
    s.at(0.6, () => {
      stopTrail?.(0.3);
      motes(s, worldOf(head), { color: ['#BFE6FF', '#5FB4FF'], count: 16, spread: 0.3 });
    });
    s.drop(ring, 0.62, 0.08);

    const { root, arm } = pivot(s, 1.7, -0.5, -0.15);
    const iron = solidMat(s, '#2A2430', { metal: 0.75, rough: 0.4, emissive: s.c.primary, emissiveIntensity: 0.35 });
    const clubGeo = new THREE.CylinderGeometry(0.11, 0.045, 1.15, 10);
    clubGeo.rotateZ(Math.PI / 2);
    clubGeo.translate(-0.575, 0, 0);
    prop(s, clubGeo, iron, undefined, arm);
    const spikeGeo = new THREE.ConeGeometry(0.03, 0.09, 5);
    const spikes: readonly (readonly [number, number, number])[] = [[-1.05, 1, 0], [-0.94, 0, 1], [-0.82, -1, 0], [-0.72, 0, -1], [-0.98, 0, -1], [-0.86, 1, 0]];
    for (const [x, dy, dz] of spikes) {
      const sp = prop(s, spikeGeo, iron, [x, dy * 0.13, dz * 0.13], arm);
      sp.rotation.x = dz ? (dz > 0 ? Math.PI / 2 : -Math.PI / 2) : dy < 0 ? Math.PI : 0;
    }
    const tip = new THREE.Object3D();
    tip.position.set(-1.05, 0, 0);
    arm.add(tip);
    arm.rotation.z = -1.3;
    popIn(s, root, 0.26, 0.14);
    s.at(0.42, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.7 }));
    s.tl.to(arm.rotation, { z: -1.45, duration: 0.1, ease: 'power1.out' }, 0.32);
    s.tl.to(arm.rotation, { z: 0.48, duration: 0.14, ease: 'power3.in' }, 0.42);
    s.at(0.56, () => {
      const p = worldOf(tip);
      s.fx.bolt(s.p(0.9, 2.8, -0.4), p, { color: '#C08BFF', width: 0.05, branches: 3, duration: 0.28 });
      s.fx.bolt(p, s.p(1.6, -0.4, 0.2), { color: '#FFD36B', width: 0.03, branches: 1, duration: 0.2 });
      sparks(s, p, { count: 26, color: ['#E9D2FF', '#FFD36B'], speed: [2.5, 6] });
      shards(s, p, { count: 12, color: ['#6B5F55', '#9A8E80'] });
      s.fx.light(p, { color: '#B07CFF', intensity: 24, duration: 0.45, distance: 5 });
      s.fx.shake(0.22);
      s.fx.shock(p, { strength: 0.022, radius: 0.4, duration: 0.35 });
      s.fx.sfx('mythic_thunder', { volume: 0.45, rate: 0.9 });
    });
    s.tl.to(arm.rotation, { z: 0.4, duration: 0.2, ease: 'power2.out' }, 0.56);
    word(s, '雷鳴八卦', { t: 0.6, font: 'cjk', weight: 900, fill: '#F3D27A', stroke: '#2A1240', halo: '#8A4FD8', w: 1.4, hold: 0.25 });
    s.drop(root, 0.95, 0.2);
  },

  // Katsuki Bakugo — palm blasts crackle around the slab, then two blast-propelled orbs spiral in: Howitzer Impact detonates behind it. 死ね!!
  'katsuki-bakugo': (s) => {
    const orange = '#FF9A1F';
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
        stops.push(s.fx.trail(o, { color: orange, width: 0.1, length: 14, intensity: 2 }));
      }
    });
    orbit(s, orbs, { t: 0.3, dur: 0.38, radius: [1.15, 0.35], speed: 15, center: s.p(0, 0.05, -0.1), axisA: s.right, axisB: s.toCam, squash: 0.7, phase: 0.5 });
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
    const cx = 0.56;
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
      s.fx.sfx('rarity_rare', { volume: 0.28, rate: 1.35 });
    });
    word(s, 'お前はもう死んでいる', { t: 0.4, font: 'cjk', weight: 900, fill: '#F4F1EA', stroke: '#0B1630', halo: '#1E3A6E', w: 1.9, aspect: 0.18, where: 'below', hold: 0.32 });
    const points: readonly (readonly [number, number])[] = [[-0.62, -0.3], [0.6, 0.15], [-0.58, 0.45]];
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
    const board = sprite(s, { draw: drawGungi, w: 0.95, at: ground(s, 0, 0.32, 0.014), floor: true, blend: 'alpha', opacity: 0 });
    s.tl.to(board.mat, { opacity: 0.85, duration: 0.2 }, 0);
    const pieceGeo = shapeGeo([[0, 0.075], [0.055, 0.05], [0.048, -0.06], [-0.048, -0.06], [-0.055, 0.05]], 0.022, 0.004);
    const pieceMat = solidMat(s, '#D9C79A', { metal: 0.05, rough: 0.55 });
    const spots: readonly (readonly [number, number])[] = [[-0.22, 0.2], [0.18, 0.38], [0.02, 0.5]];
    const pieces = spots.map(([x, z], i) => {
      const land = ground(s, x, z, 0.026);
      const p = prop(s, pieceGeo, pieceMat, ground(s, x, z, 0.6));
      p.rotation.set(-Math.PI / 2, 0, 0);
      p.visible = false;
      const t = 0.04 + i * 0.12;
      s.at(t, () => {
        p.visible = true;
      });
      s.tl.to(p.position, { y: land.y, duration: 0.12, ease: 'power2.in' }, t);
      s.at(t + 0.12, () => sparks(s, land, { count: 3, speed: [0.8, 1.6], color: ['#F2EAD0', '#FFFFFF'], size: [0.01, 0.02] }));
      return { p, land };
    });
    s.at(0.4, () => s.fx.sfx('ui_click', { volume: 0.45, rate: 0.8 }));

    const { root, arm } = pivot(s, 0.3, -0.7, -0.45);
    const curve = new THREE.CatmullRomCurve3([V(0, 0, 0), V(0.35, 0.5, 0), V(0.3, 1.1, 0), V(-0.15, 1.55, 0), V(-0.6, 1.45, 0)]);
    const tailMat = solidMat(s, '#2F5E4A', { metal: 0.3, rough: 0.45, emissive: s.c.primary, emissiveIntensity: 0.25 });
    prop(s, new THREE.TubeGeometry(curve, 28, 0.055, 7), tailMat, undefined, arm);
    const tan = curve.getTangent(1).normalize();
    const tip = prop(s, new THREE.ConeGeometry(0.07, 0.24, 7), tailMat, curve.getPoint(1).addScaledVector(tan, 0.1), arm);
    tip.quaternion.setFromUnitVectors(V(0, 1, 0), tan);
    arm.rotation.z = -1.0;
    popIn(s, root, 0.3, 0.12);
    let stopT: ((fade?: number) => void) | null = null;
    s.at(0.38, () => {
      stopT = s.fx.trail(tip, { color: '#7FE0B0', width: 0.08, length: 10, intensity: 1.8 });
    });
    s.tl.to(arm.rotation, { z: 0.55, duration: 0.2, ease: 'power4.in' }, 0.38);
    s.tl.to(arm.rotation, { z: 0.35, duration: 0.25, ease: 'power2.out' }, 0.58);
    s.at(0.58, () => {
      const p = worldOf(tip);
      streaks(s, p, dir(s, -1, -0.3), { count: 10, color: ['#BFF5D8', '#FFFFFF'], spread: 0.15 });
      glint(s, p, { color: '#CFFFE6' });
      s.fx.light(p, { color: '#6BE3A8', intensity: 10, duration: 0.3 });
      s.fx.sfx('vfx_slash', { volume: 0.35, rate: 0.7 });
    });
    s.at(0.72, () => stopT?.(0.2));
    s.drop(root, 0.95, 0.2);

    const last = pieces[2]!;
    s.tl.to(last.p.position, { y: last.land.y + 0.12, duration: 0.1, ease: 'power2.out', yoyo: true, repeat: 1 }, 0.74);
    s.tl.to(last.p.rotation, { x: Math.PI / 2, duration: 0.2, ease: 'power1.inOut' }, 0.74);
    s.at(0.94, () => glint(s, last.land, { color: '#FFF4D8', size: 0.22 }));
    for (const { p } of pieces) s.drop(p, 1.02, 0.2);
    s.drop(board.obj, 1.02, 0.2);
  },

  // Nobara Kugisaki — three cursed nails fly in and pin the air around the slab, heat up red... Kanzashi (簪)! They detonate in sequence.
  'nobara-kugisaki': (s) => {
    const steel = solidMat(s, '#B9C0C8', { metal: 0.95, rough: 0.25, emissive: '#FF5722', emissiveIntensity: 0 });
    const shaft = new THREE.CylinderGeometry(0.005, 0.011, 0.24, 6);
    shaft.rotateX(Math.PI / 2);
    const head = new THREE.CylinderGeometry(0.032, 0.032, 0.012, 10);
    head.rotateX(Math.PI / 2);
    head.translate(0, 0, -0.12);
    const from = s.p(-1.6, 0.9, 0.7);
    const targets = [s.p(-0.7, 0.4, 0.1), s.p(0.72, 0.12, 0.1), s.p(-0.66, -0.42, 0.1)];
    const nails = targets.map((to, i) => {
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
    s.tl.to(steel, { emissiveIntensity: 2.5, duration: 0.2, ease: 'power1.in' }, 0.22);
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
    const fist = s.p(-0.66, 0.08, 0.22);
    s.at(0, () => {
      s.fx.shockwave(fist, { facing: 'camera', radius: 0.42, color: blue, duration: 0.22, thickness: 0.12, intensity: 3 });
      streaks(s, fist, dir(s, -1, 0.1), { count: 10, color: ['#CFE6FF', blue], spread: [0.05, 0.25, 0.05] });
      sparks(s, fist, { count: 8, color: ['#E0F0FF', blue] });
      s.fx.sfx('mythic_punch', { volume: 0.35, rate: 1.25 });
    });
    s.at(0.14, () => {
      s.fx.shockwave(fist, { facing: 'camera', radius: 0.75, color: '#8EC8FF', duration: 0.32, thickness: 0.08, intensity: 3.4 });
      s.fx.shock(fist, { strength: 0.018, radius: 0.3, duration: 0.3 });
      s.fx.light(fist, { color: blue, intensity: 12, duration: 0.3 });
      s.fx.shake(0.12);
    });
    const bf = s.p(0.58, 0.22, 0.18);
    const crack = sprite(s, { draw: drawBlackFlash(s.rng), w: 1.15, at: bf, blend: 'alpha', opacity: 0 });
    s.tl.set(crack.mat, { opacity: 1 }, 0.4);
    s.tl.fromTo(crack.obj.scale, { x: 0.6, y: 0.6, z: 0.6 }, { x: 1.1, y: 1.1, z: 1.1, duration: 0.12, ease: 'power3.out', immediateRender: false }, 0.4);
    s.drop(crack.obj, 0.5, 0.05);
    s.at(0.4, () => {
      s.fx.hitStop(0.04);
      s.fx.flash('#FF2A2A', 0.15, 0.2);
      s.fx.bolt(bf, s.p(1.15, 0.7, 0.05), { color: '#FF3030', width: 0.035, branches: 2, duration: 0.18 });
      s.fx.bolt(bf, s.p(0.95, -0.35, 0.05), { color: '#FF3030', width: 0.03, branches: 1, duration: 0.16 });
      sparks(s, bf, { count: 16, color: ['#FF4A4A', '#FFB0A0'], speed: [2.5, 6] });
      s.fx.shock(bf, { strength: 0.03, radius: 0.4, duration: 0.3 });
      s.fx.light(bf, { color: '#FF2020', intensity: 16, duration: 0.35 });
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
    const wood = solidMat(s, '#8D5A35', { metal: 0, rough: 0.85 });
    const hoop = solidMat(s, '#3B3B40', { metal: 0.8, rough: 0.4 });
    const barrel = s.fx.add(new THREE.Group());
    const inner = new THREE.Group();
    inner.rotation.z = Math.PI / 2;
    barrel.add(inner);
    const profile = [V(0.13, -0.18), V(0.16, -0.09), V(0.17, 0), V(0.16, 0.09), V(0.13, 0.18)].map((v) => new THREE.Vector2(v.x, v.y));
    prop(s, new THREE.LatheGeometry(profile, 16), wood, undefined, inner);
    for (const y of [-0.11, 0.11]) {
      const r = prop(s, new THREE.TorusGeometry(0.163, 0.012, 6, 18), hoop, [0, y, 0], inner);
      r.rotation.x = Math.PI / 2;
    }
    const hit = ground(s, -0.55, 0.3, 0.17);
    fly(s, barrel, {
      from: s.p(-1.7, 1.3, 0.3),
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

    const banGeo = new THREE.TorusGeometry(0.085, 0.022, 6, 12, Math.PI * 0.75);
    const banMat = solidMat(s, '#FFD54F', { metal: 0.05, rough: 0.45, emissive: '#6B4A00', emissiveIntensity: 0.3 });
    const ends = [s.p(-1.05, 0.5, 0.25), s.p(-0.78, 0.98, 0.2), s.p(-0.32, 1.12, 0.3)];
    ends.forEach((to, i) => {
      const b = prop(s, banGeo, banMat);
      const t = 0.26 + i * 0.05;
      fly(s, b, { from: hit, to, t, dur: 0.34, arc: 0.3, ease: 'power2.out', spin: [3, 5, 9], onArrive: () => glint(s, to, { color: '#FFF3B0', size: 0.28 }) });
      s.drop(b, t + 0.34, 0.08);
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
    // Side-on just past the slab's right edge (barrels firing outward), big and light enough to read on the dark table;
    // pushed back so the receiver tucks behind the card instead of covering the portrait's corner.
    const { root, arm } = pivot(s, s.fx.camera.aspect < 0.76 ? 0.8 : 1, -0.35, -0.12);
    arm.rotation.y = 1.2;
    arm.scale.setScalar(1.5);
    const gunMetal = solidMat(s, '#6E727C', { metal: 0.85, rough: 0.35, emissive: '#2A2D33', emissiveIntensity: 0.6 });
    const rotor = new THREE.Group();
    arm.add(rotor);
    const barrelGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.6, 6);
    barrelGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      prop(s, barrelGeo, gunMetal, [Math.cos(a) * 0.045, Math.sin(a) * 0.045, 0], rotor);
    }
    const collar = new THREE.CylinderGeometry(0.075, 0.075, 0.03, 12);
    collar.rotateX(Math.PI / 2);
    prop(s, collar, gunMetal, [0, 0, 0.22], rotor);
    prop(s, new THREE.BoxGeometry(0.17, 0.15, 0.3), solidMat(s, '#7A7E88', { metal: 0.7, rough: 0.4, emissive: '#2A2D33', emissiveIntensity: 0.5 }), [0, 0, -0.42], arm);
    const muzzle = new THREE.Object3D();
    muzzle.position.set(0, 0, 0.32);
    arm.add(muzzle);
    const port = new THREE.Object3D();
    port.position.set(0.1, 0.06, -0.3);
    arm.add(port);
    const to = root.position.clone();
    const from = s.p(1.55, -0.35, -0.12);
    s.tl.fromTo(root.position, { x: from.x, y: from.y, z: from.z }, { x: to.x, y: to.y, z: to.z, duration: 0.14, ease: 'power3.out' }, 0);
    s.at(0.08, () => s.fx.sfx('vfx_mech', { volume: 0.35, rate: 1.5 }));
    s.tl.to(rotor.rotation, { z: 42, duration: 0.6, ease: 'power2.in' }, 0.08);
    s.tl.to(rotor.rotation, { z: 52, duration: 0.3, ease: 'power2.out' }, 0.68);
    s.at(0.36, () => {
      const m = worldOf(muzzle);
      const d = m.clone().sub(worldOf(arm)).normalize();
      s.fx.stream({ count: 1, rate: 40, duration: 0.3, at: m, spread: 0.03, velocity: { dir: d, cone: 0.06, speed: [12, 16] }, life: [0.06, 0.1], size: [0.02, 0.03], color: ['#FFE8A0', '#FFFFFF'], shape: 'spark', stretch: 0.1, intensity: [2.5, 3.5] });
      s.fx.stream({ count: 1, rate: 45, duration: 0.3, at: worldOf(port), spread: 0.02, velocity: { dir: dir(s, 1, 1.3, 0.3), cone: 0.5, speed: [1.2, 2.4] }, life: [0.5, 0.8], size: [0.028, 0.042], color: ['#D4A94F', '#B58A3A'], gravity: 6, drag: 1, shape: 'square', blend: 'alpha', spin: [-14, 14], intensity: [0.9, 1] });
      s.fx.sfx('stat_tick', { volume: 0.4, rate: 1.8 });
    });
    for (const t of [0.36, 0.46, 0.56]) {
      s.at(t, () => {
        const m = worldOf(muzzle);
        glint(s, m, { color: '#FFE2A0', size: 0.26, life: 0.08 });
        s.fx.light(m, { color: '#FFD080', intensity: 8, duration: 0.09 });
      });
    }
    s.drop(root, 0.95, 0.2);
  },

  // Heihachi Mishima — a lightning uppercut tears up the slab's flank; then a small heir is tossed off the pedestal, tumbling into the ravine.
  'heihachi-mishima': (s) => {
    const base = ground(s, 0.72, 0.1, 0.03);
    s.at(0, () => {
      s.fx.bolt(base, s.p(0.82, 1.25, 0.1), { color: '#8CCBFF', width: 0.05, branches: 3, duration: 0.26, jitter: 0.15 });
      s.fx.bolt(base, s.p(0.62, 1.05, 0.15), { color: '#FFFFFF', width: 0.025, branches: 1, duration: 0.2, delay: 0.04 });
      s.fx.slash(s.p(0.74, 0.15, 0.12), { color: '#CFE8FF', angle: Math.PI / 2 - 0.15, length: 2.0, width: 0.08, duration: 0.24, curve: 0.25, facing: 'camera' });
      sparks(s, base, { count: 16, color: ['#DDF0FF', '#8CCBFF'], speed: [2.5, 5.5] });
      s.fx.light(s.p(0.75, 0.3, 0.3), { color: '#8CCBFF', intensity: 16, duration: 0.35 });
      s.fx.sfx('vfx_lightning', { volume: 0.35, rate: 1.2 });
    });
    const start = s.p(-0.7, -0.85, 0.2);
    const kid = sprite(s, { draw: drawTossed, w: 0.32, at: start, blend: 'alpha', opacity: 0 });
    s.tl.set(kid.mat, { opacity: 1 }, 0.3);
    fly(s, kid.obj, { from: start, to: s.p(-1.95, -1.55, -0.3), t: 0.3, dur: 0.55, arc: 0.5, ease: 'power1.in' });
    s.tl.to(kid.mesh.rotation, { z: 14, duration: 0.55, ease: 'none' }, 0.3);
    s.tl.to(kid.obj.scale, { x: 0.6, y: 0.6, z: 0.6, duration: 0.55, ease: 'power1.in' }, 0.3);
    s.at(0.3, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.3 }));
    s.drop(kid.obj, 0.76, 0.12);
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
    const flesh = solidMat(s, '#3A1F2E', { metal: 0.15, rough: 0.5, emissive: s.c.secondary, emissiveIntensity: 0.35 });
    const defs = [
      { x: -0.3, y: -0.15, side: -1, sw: 1.1 },
      { x: 0.32, y: 0.05, side: 1, sw: 1.0 },
      { x: -0.1, y: 0.45, side: -1, sw: 0.7 },
    ] as const;
    const tips: THREE.Object3D[] = [];
    defs.forEach((d, i) => {
      const { root, arm } = pivot(s, d.x, d.y, -0.3);
      const pts = [V(0, 0, 0), V(0.12 * d.side, 0.35, -0.05), V(-0.06 * d.side, 0.7, 0.02), V(0.18 * d.side, 1.0, 0), V(0.05 * d.side, 1.25, 0.05)];
      prop(s, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.032, 6), flesh, undefined, arm);
      const tip = new THREE.Object3D();
      tip.position.copy(pts[4]!);
      arm.add(tip);
      tips.push(tip);
      arm.scale.setScalar(0.05);
      const t = i * 0.07;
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
    const skull = sprite(s, { draw: drawKahnSkull, w: 1.8, px: 512, at: s.p(0, 0.75, -0.9), blend: 'alpha', opacity: 0 });
    s.tl.to(skull.mat, { opacity: 0.75, duration: 0.25 }, 0);
    s.tl.fromTo(skull.obj.scale, { x: 0.9, y: 0.9, z: 0.9 }, { x: 1.05, y: 1.05, z: 1.05, duration: 0.9, ease: 'power1.out' }, 0);
    s.at(0.22, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * KAHN_EYE[0] * 1.8, 0.75 + KAHN_EYE[1] * 1.8, -0.88), { color: '#FF5A2A', size: 0.3 });
    });

    const hammer = s.fx.add(new THREE.Group());
    const iron = solidMat(s, '#2E2826', { metal: 0.8, rough: 0.35, emissive: '#FBC02D', emissiveIntensity: 0 });
    const gold = solidMat(s, '#C9962A', { metal: 1, rough: 0.3 });
    prop(s, new THREE.BoxGeometry(0.46, 0.24, 0.24), iron, [0, 0.12, 0], hammer);
    prop(s, new THREE.CylinderGeometry(0.03, 0.035, 0.95, 8), gold, [0, 0.715, 0], hammer);
    prop(s, new THREE.ConeGeometry(0.05, 0.14, 6), gold, [0, 1.26, 0], hammer);
    for (const sx of [-1, 1]) {
      const sp = prop(s, new THREE.ConeGeometry(0.05, 0.12, 6), gold, [sx * 0.29, 0.12, 0], hammer);
      sp.rotation.z = -sx * (Math.PI / 2);
    }
    const land = ground(s, -0.8, 0.18, 0);
    hammer.position.copy(land);
    hammer.position.y = land.y + 2.2;
    hammer.visible = false;
    s.at(0.12, () => {
      hammer.visible = true;
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.6 });
    });
    s.tl.to(hammer.position, { y: land.y, duration: 0.2, ease: 'power3.in' }, 0.12);
    s.tl.fromTo(hammer.rotation, { y: 0 }, { y: TAU * 1.5 + 0.4, duration: 0.2, ease: 'power1.in', immediateRender: false }, 0.12);
    s.at(0.32, () => {
      s.fx.shockwave(ground(s, -0.8, 0.18, 0.02), { facing: 'y', radius: 1.0, color: '#FBC02D', duration: 0.4, thickness: 0.08 });
      shards(s, land, { count: 16, color: ['#6B5F55', '#9A8E80'], speed: [1.5, 4] });
      sparks(s, land, { count: 20, color: ['#FFE9A8', '#FBC02D'], speed: [2.5, 6] });
      smoke(s, land, { count: 6, size: [0.2, 0.32] });
      s.fx.light(land, { color: '#FBC02D', intensity: 22, duration: 0.45, distance: 5 });
      s.fx.shake(0.24);
      s.fx.shock(land, { strength: 0.025, radius: 0.45, duration: 0.35 });
      s.fx.sfx('mythic_punch', { volume: 0.5, rate: 0.75 });
    });
    s.tl.to(iron, { emissiveIntensity: 1.4, duration: 0.05 }, 0.32);
    s.tl.to(iron, { emissiveIntensity: 0.15, duration: 0.4 }, 0.37);
    s.tl.to(hammer.rotation, { z: 0.08, duration: 0.08, yoyo: true, repeat: 1, ease: 'sine.out' }, 0.32);
    word(s, 'YOU SUCK!', { t: 0.45, fill: '#FBC02D', stroke: '#1E120C', halo: '#000000', w: 1.5, skew: -0.08, hold: 0.4 });
    s.drop(hammer, 0.98, 0.22);
    s.drop(skull.obj, 0.95, 0.25);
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
    const rocks = [0.07, 0.09, 0.06, 0.1, 0.075].map((r) => prop(s, new THREE.IcosahedronGeometry(r, 0), rockMat));
    const tilt = V().addScaledVector(s.toCam, 0.8).addScaledVector(s.up, 0.35).normalize();
    orbit(s, rocks, { t: 0, dur: 0.52, radius: [1.35, 0.8], speed: 5.5, center: s.p(0, 0.1, 0), axisA: s.right, axisB: tilt, squash: 0.85 });
    rocks.forEach((r, i) => s.tl.to(r.rotation, { x: 6 + i, y: 4 - i, duration: 0.52, ease: 'none' }, 0));
    s.at(0, () => {
      s.fx.shockwave(s.p(0, 0.1, -0.4), { facing: 'camera', radius: 1.4, color: violet, duration: 0.55, thickness: 0.05 });
      motes(s, s.center, { color: [violet, '#B9A6FF'], count: 26, spread: 1.0 });
    });
    for (const r of rocks) s.drop(r, 0.52, 0.1);

    const met = prop(s, new THREE.SphereGeometry(0.11, 12, 10), glowMat(s, '#FFB27A', { intensity: 3.2 }).material);
    const impact = s.p(0.2, -0.95, -0.75);
    fly(s, met, {
      from: s.p(1.9, 3.2, -1.6),
      to: impact,
      t: 0.32,
      dur: 0.2,
      ease: 'power2.in',
      trail: { color: '#B38CFF', width: 0.18, length: 14, intensity: 2.4 },
      onArrive: () => {
        s.fx.sphere(impact, { color: violet, radius: 0.7, duration: 0.4, mode: 'energy', intensity: 2.5 });
        sparks(s, impact, { count: 26, color: ['#FFC9A0', '#B9A6FF'], speed: [3, 6.5] });
        embers(s, impact, { count: 16, color: ['#FF8A5A', violet] });
        s.fx.light(impact, { color: violet, intensity: 26, duration: 0.5, distance: 5 });
        s.fx.shake(0.22);
        s.fx.shock(impact, { strength: 0.028, radius: 0.5, duration: 0.4 });
        s.fx.sfx('mythic_explosion', { volume: 0.42, rate: 0.8 });
      },
    });
    s.drop(met, 0.52, 0.04);

    const horse = sprite(s, { draw: drawPony, w: 0.5, at: ground(s, -0.62, 0.48, 0.22), blend: 'alpha', opacity: 0 });
    const end = ground(s, 0.55, 0.48, 0.22);
    s.tl.to(horse.mat, { opacity: 1, duration: 0.1 }, 0.55);
    s.tl.to(horse.obj.position, { x: end.x, z: end.z, duration: 0.55, ease: 'none' }, 0.55);
    s.tl.to(horse.mesh.position, { y: 0.03, duration: 0.07, yoyo: true, repeat: 7, ease: 'sine.out' }, 0.55);
    s.at(0.58, () => s.fx.sfx('ui_hover', { volume: 0.3, rate: 1.4 }));
    s.drop(horse.obj, 1.05, 0.2);
  },

  // Terry Bogard — Power Geyser: three energy geysers erupt from the pedestal; then his red cap flies up, spins and is caught. OK!
  'terry-bogard': (s) => {
    const gold = '#FFB23F';
    const geysers: readonly (readonly [number, number, number])[] = [[0.66, 0.12, 0], [-0.66, 0.12, 0.09], [0, -0.45, 0.18]];
    for (const [x, z, t] of geysers) {
      const at = ground(s, x, z, 0);
      s.at(t, () => {
        s.fx.pillar(at, { color: gold, radius: 0.2, height: 1.8, duration: 0.5, intensity: 3, swirl: 2 });
        shards(s, at, { count: 10, color: ['#8A7A66', '#C2B4A0'], speed: [2, 4.5], cone: 0.5 });
        sparks(s, at, { count: 10, color: ['#FFE6A8', gold], speed: [3, 6], cone: 0.4 });
        s.fx.light(at, { color: gold, intensity: 14, duration: 0.4 });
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
    cap.scale.setScalar(1.8);
    const apex = s.p(0.7, 1.25, 0.15);
    const catchAt = s.p(0.55, 0.95, 0.2);
    fly(s, cap, { from: s.p(0.3, 0.85, 0.2), to: apex, t: 0.36, dur: 0.22, ease: 'power2.out', spin: [9, 2, 4] });
    fly(s, cap, { from: apex, to: catchAt, t: 0.58, dur: 0.18, ease: 'power2.in', spin: [6, 1, 2], onArrive: () => glint(s, catchAt, { color: '#FFF0C0', size: 0.3 }) });
    cap.visible = false;
    s.at(0.36, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.2 }));
    word(s, 'OK!', { t: 0.6, w: 1.1, at: s.p(0.22, 1.3, 0.15), fill: '#FBC02D', stroke: '#5A0E0E', halo: '#C62828', skew: -0.1, hold: 0.25 });
    s.drop(cap, 0.9, 0.15);
  },

  // Tifa Lockhart — an FF-style LIMIT gauge fills under the slab and flashes; Final Heaven detonates behind it and the gauge empties.
  'tifa-lockhart': (s) => {
    const st = stage(s, 0, -1.0, 0.22);
    prop(s, new THREE.BoxGeometry(0.98, 0.075, 0.02), solidMat(s, '#141A3A', { metal: 0.3, rough: 0.5, emissive: '#2A3A8A', emissiveIntensity: 0.4 }), undefined, st);
    const fillGeo = new THREE.BoxGeometry(0.92, 0.045, 0.024);
    fillGeo.translate(0.46, 0, 0);
    const fillH = glowMat(s, '#FF4FA3', { intensity: 2.2 });
    const fill = prop(s, fillGeo, fillH.material, [-0.46, 0, 0.004], st);
    fill.scale.x = 0.001;
    popIn(s, st, 0, 0.12);
    s.tl.to(fill.scale, { x: 1, duration: 0.32, ease: 'power1.in' }, 0.06);
    s.tl.to(fillH.intensity, { value: 4.5, duration: 0.05, yoyo: true, repeat: 3 }, 0.38);
    s.at(0.38, () => s.fx.sfx('rarity_rare', { volume: 0.3, rate: 1.45 }));
    const label = sprite(s, { draw: drawLimitLabel, w: 0.34, aspect: 0.4, at: s.p(-0.72, -1.0, 0.24), blend: 'alpha', opacity: 0 });
    s.tl.to(label.mat, { opacity: 1, duration: 0.1 }, 0.04);

    // Final Heaven goes off well behind the slab: the sphere's radius stays below its depth so it never wraps the card.
    const core = s.p(0, 0.1, -1.1);
    s.at(0.48, () => {
      s.fx.sphere(core, { color: '#FF6A3D', radius: 0.8, duration: 0.45, mode: 'energy', intensity: 2.6 });
      s.fx.shockwave(s.p(0, 0.1, -0.3), { facing: 'camera', radius: 1.7, color: '#FFD0A0', duration: 0.42, thickness: 0.07 });
      sparks(s, core, { count: 30, color: ['#FFE0C0', '#FF6A3D'], speed: [3, 7] });
      s.fx.flash('#FFE0C8', 0.18, 0.25);
      s.fx.light(s.p(0, 0.1, 0.3), { color: '#FF7A4A', intensity: 24, duration: 0.5 });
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
    for (const sx of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([V(sx * 0.3, -0.75, -0.2), V(sx * 0.7, -0.3, -0.12), V(sx * 0.72, 0.45, -0.08), V(sx * 0.4, 0.98, -0.15)]);
      prop(s, new THREE.TubeGeometry(curve, 24, 0.022, 6), venom.material, undefined, st);
    }
    s.tl.to(venom.intensity, { value: 3, duration: 0.15, ease: 'power2.out' }, 0);
    s.tl.to(venom.intensity, { value: 1.4, duration: 0.1, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.15);
    s.at(0.05, () => {
      motes(s, s.p(0, 0.1, -0.1), { color: ['#9CFF8A', '#3CCB4A'], count: 26, spread: [0.8, 1.0, 0.2] });
      s.fx.light(s.p(0, 0.2, 0.3), { color: '#4CFF5A', intensity: 10, duration: 0.6, attack: 0.15 });
      s.fx.sfx('mythic_charge', { volume: 0.3, rate: 0.8 });
    });
    s.drop(st, 0.85, 0.2);

    const batMat = spriteMat(s, canvasTex(s, drawBatHalf, 256, 1), { blend: 'alpha', opacity: 0 });
    const g = s.fx.add(new THREE.Group());
    s.p(0, 1.12, 0.05, g.position);
    s.billboard(g);
    const hw = 0.42;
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
    const st = stage(s, 0.78, -0.5, 0.2);
    const tin = solidMat(s, '#B8C2CC', { metal: 0.85, rough: 0.3 });
    const can = new THREE.Group();
    st.add(can);
    prop(s, new THREE.CylinderGeometry(0.1, 0.1, 0.24, 18), tin, undefined, can);
    prop(s, new THREE.CylinderGeometry(0.103, 0.103, 0.15, 18), solidMat(s, '#2E7D32', { metal: 0.2, rough: 0.5, emissive: '#1B5E20', emissiveIntensity: 0.4 }), undefined, can);
    const lid = prop(s, new THREE.CylinderGeometry(0.1, 0.1, 0.012, 18), tin, [0, 0.126, 0], can);
    popIn(s, can, 0, 0.16);
    s.tl.to(can.scale, { x: 1.18, y: 0.72, z: 1.18, duration: 0.08, ease: 'power3.in' }, 0.2);
    s.tl.to(can.scale, { x: 1, y: 1, z: 1, duration: 0.2, ease: 'elastic.out(1, 0.4)' }, 0.28);
    s.tl.to(lid.position, { y: 0.9, duration: 0.35, ease: 'power2.out' }, 0.28);
    s.tl.to(lid.rotation, { x: 14, z: 6, duration: 0.45, ease: 'none' }, 0.28);
    s.at(0.28, () => {
      const top = s.p(0.78, -0.36, 0.2);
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
    const skin = solidMat(s, '#4A9A3A', { metal: 0.05, rough: 0.6, emissive: '#1F4A12', emissiveIntensity: 0.3 });
    const st = stage(s, 0, 1.22, -0.2);
    // Real hand silhouettes: a palm, four splayed fingers and an angled thumb, palms turned toward each other at 3/4
    // so the fingers read from the camera; they swing face-to-face for the clap and open again.
    const palmGeo = new THREE.BoxGeometry(0.22, 0.28, 0.08);
    const fingerGeos = [0.2, 0.22, 0.2, 0.16].map((len) => new THREE.BoxGeometry(0.05, len, 0.05).translate(0, len / 2, 0));
    const thumbGeo = new THREE.BoxGeometry(0.055, 0.15, 0.055).translate(0, 0.075, 0);
    const hands = [-1, 1].map((sx) => {
      const inner = -sx;
      const h = new THREE.Group();
      st.add(h);
      prop(s, palmGeo, skin, undefined, h);
      [0.08, 0.027, -0.027, -0.08].forEach((fx, i) => {
        const f = prop(s, fingerGeos[i]!, skin, [inner * fx, 0.13, 0], h);
        f.rotation.z = -inner * fx * 1.8;
      });
      const thumb = prop(s, thumbGeo, skin, [inner * 0.1, -0.05, 0.02], h);
      thumb.rotation.z = -inner * 0.9;
      h.scale.setScalar(1.5);
      h.position.set(sx * 1.7, -0.05, 0);
      h.rotation.set(0, inner * 0.5, sx * 0.25);
      return { h, sx, inner };
    });
    for (const { h, sx, inner } of hands) {
      s.tl.to(h.position, { x: sx * 0.09, duration: 0.18, ease: 'power3.in' }, 0);
      s.tl.to(h.rotation, { y: inner * 1.3, z: 0, duration: 0.18, ease: 'power2.in' }, 0);
      s.tl.to(h.position, { x: sx * 0.42, duration: 0.3, ease: 'power2.out' }, 0.26);
      s.tl.to(h.rotation, { y: inner * 0.6, duration: 0.3, ease: 'power2.out' }, 0.26);
    }
    const c0 = s.p(0, 1.22, -0.25);
    s.at(0.18, () => {
      s.fx.shockwave(c0, { facing: 'camera', radius: 2.3, color: '#D8FFC8', duration: 0.45, thickness: 0.06, intensity: 3.2 });
      s.fx.shock(c0, { strength: 0.035, radius: 0.7, duration: 0.45 });
      s.fx.flash('#EFFFE8', 0.2, 0.22);
      s.fx.hitStop(0.05);
      s.fx.shake(0.25);
      s.fx.fov(2.5);
      s.fx.light(s.p(0, 1.0, 0.2), { color: '#7CFF6B', intensity: 26, duration: 0.45 });
      streaks(s, c0, s.right, { count: 10, color: ['#E8FFE0', '#9CFF8A'], spread: [0.1, 0.5, 0.1] });
      streaks(s, c0, s.right.clone().negate(), { count: 10, color: ['#E8FFE0', '#9CFF8A'], spread: [0.1, 0.5, 0.1] });
      s.fx.sfx('clash_hit', { volume: 0.55, rate: 0.65 });
    });
    s.drop(st, 0.6, 0.2);
    word(s, 'HULK SPACCA!', { t: 0.28, fill: '#8BFF6B', stroke: '#16320E', halo: '#2E7D32', skew: -0.12, w: 1.7, aspect: 0.24, where: 'below', hold: 0.45 });
    s.at(0.3, () => s.fx.sfx('mythic_rumble', { volume: 0.35, rate: 1.1 }));
    s.at(0.36, () =>
      flakes(s, s.p(0, 1.0, 0.05), { count: 22, color: ['#6A1B9A', '#8E44AD', '#4A148C'], shape: 'square', size: [0.04, 0.08], spread: [0.9, 0.15, 0.2], speed: [0.3, 1.0], gravity: 1.3, life: [0.8, 1.2] }),
    );
  },

  // Invincible — the show's yellow title card slams in above the slab... and gets punched and splattered, like Mark every episode.
  invincible: (s) => {
    const card = sprite(s, { draw: drawTitleCard, w: 1.7, aspect: 0.26, px: 512, at: s.p(0, 1.12, 0.08), blend: 'alpha', opacity: 0 });
    s.tl.set(card.mat, { opacity: 1 }, 0);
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
    const steel = solidMat(s, '#C9D1D9', { metal: 1, rough: 0.22 });
    const hook = s.fx.add(new THREE.Group());
    prop(s, new THREE.TorusGeometry(0.08, 0.018, 6, 14, Math.PI * 1.25), steel, undefined, hook);
    prop(s, new THREE.ConeGeometry(0.028, 0.08, 6), steel, [0.08, 0.02, 0], hook);
    hook.scale.setScalar(1.6);
    const C = s.p(0, 0.95, 0);
    const R = 0.75;
    const SP = 13;
    const DUR = 0.45;
    let stop: ((fade?: number) => void) | null = null;
    s.at(0, () => {
      stop = s.fx.trail(hook, { color: '#B8C4CF', width: 0.06, length: 24, intensity: 1.8 });
      s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.8 });
    });
    orbit(s, [hook], { t: 0, dur: DUR, radius: R, speed: SP, center: C, axisA: s.right, axisB: s.toCam, face: true });
    const ang = DUR * SP;
    const from = C.clone().addScaledVector(s.right, Math.cos(ang) * R).addScaledVector(s.toCam, Math.sin(ang) * R);
    const land = ground(s, 0.62, 0.35, 0.04);
    fly(s, hook, {
      from,
      to: land,
      t: DUR,
      dur: 0.12,
      ease: 'power2.in',
      onArrive: () => {
        stop?.(0.2);
        sparks(s, land, { count: 18, color: ['#FFF4D0', '#DCE3E8'], speed: [2, 5] });
        shards(s, land, { count: 10, color: ['#6B5F55', '#9A8E80'], speed: [1.2, 3] });
        glint(s, land, { size: 0.35 });
        s.fx.shake(0.12);
        s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.9 });
      },
    });
    // fly() parked it at the orbit's end point: start it where the orbit starts (no one-frame pop).
    hook.position.copy(C).addScaledVector(s.right, R);
    hook.visible = true;
    word(s, 'BASTICH!', { t: 0.5, fill: '#F2EDE4', stroke: '#C1121F', halo: '#000000', italic: true, skew: -0.15, w: 1.3, hold: 0.3 });
    s.at(0.6, () => smoke(s, s.p(-0.55, 0.95, 0.15), { count: 6, color: ['#A9A39A', '#8A857D'], size: [0.2, 0.32], rise: [0.3, 0.6], opacity: [0.45, 0.6] }));
    s.drop(hook, 0.95, 0.2);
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

    // Hinged on its left edge behind the slab's right side: it fans out from behind the card and settles beside it,
    // never crossing in front of the slab plane (the whole sheet stays at z ≤ -0.5).
    const { root, arm } = pivot(s, 0.4, 0.82, -0.6);
    const capeGeo = new THREE.PlaneGeometry(1.15, 1.6, 8, 10);
    capeGeo.translate(0, -0.8, 0);
    const pos = capeGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      pos.setZ(i, -0.25 * x * x + 0.08 * Math.sin(x * 6 + y * 3) * y);
    }
    capeGeo.translate(0.575, 0, 0);
    capeGeo.computeVertexNormals();
    prop(s, capeGeo, solidMat(s, '#B3101C', { metal: 0, rough: 0.75, emissive: '#3A0006', emissiveIntensity: 0.4 }), undefined, arm);
    arm.rotation.y = 2.2;
    root.visible = false;
    s.at(0.12, () => {
      root.visible = true;
    });
    s.tl.to(arm.rotation, { y: 0.85, duration: 0.32, ease: 'power2.out' }, 0.12);
    s.tl.to(arm.rotation, { x: 0.3, duration: 0.2, ease: 'sine.inOut', yoyo: true, repeat: 1 }, 0.14);
    s.tl.to(arm.rotation, { y: 1.0, duration: 0.4, ease: 'sine.inOut' }, 0.44);
    s.drop(root, 0.95, 0.25);

    const fistAt = s.p(-0.62, 0.55, 0.15);
    s.at(0.42, () => {
      s.fx.shockwave(fistAt, { facing: 'camera', radius: 0.5, color: '#FFD6D6', duration: 0.22, thickness: 0.1 });
      sparks(s, fistAt, { count: 14, color: ['#FFFFFF', '#FF4A4A'], speed: [2, 5] });
      s.fx.light(fistAt, { color: '#FF5A5A', intensity: 10, duration: 0.3 });
      s.fx.shake(0.12);
      s.fx.sfx('mythic_punch', { volume: 0.4, rate: 0.85 });
    });
    word(s, 'PENSA, MARK!', { t: 0.42, fill: '#F0F0F0', stroke: '#C1121F', halo: '#000000', w: 1.6, aspect: 0.24, hold: 0.4 });
  },

  // Rambo — an explosive arrow whips across and sticks in the pedestal, its charge blinks red twice... and blows.
  rambo: (s) => {
    const arrow = s.fx.add(new THREE.Group());
    const shaftG = new THREE.CylinderGeometry(0.007, 0.007, 0.56, 6);
    shaftG.rotateX(Math.PI / 2);
    prop(s, shaftG, solidMat(s, '#2E2E2E', { metal: 0.4, rough: 0.5 }), [0, 0, -0.28], arrow);
    const headG = new THREE.ConeGeometry(0.022, 0.07, 6);
    headG.rotateX(Math.PI / 2);
    prop(s, headG, solidMat(s, '#C9D1D9', { metal: 1, rough: 0.2 }), [0, 0, 0.035], arrow);
    const chargeG = new THREE.CylinderGeometry(0.02, 0.02, 0.07, 8);
    chargeG.rotateX(Math.PI / 2);
    prop(s, chargeG, solidMat(s, '#5D4037', { metal: 0.3, rough: 0.6 }), [0, 0, -0.03], arrow);
    const finG = new THREE.BoxGeometry(0.002, 0.05, 0.09);
    const finMat = solidMat(s, '#C62828', { metal: 0, rough: 0.7 });
    for (const r of [0, Math.PI / 2]) {
      const f = prop(s, finG, finMat, [0, 0, -0.52], arrow);
      f.rotation.z = r;
    }
    const from = s.p(-2.1, 0.7, 0.6);
    const to = ground(s, 0.72, 0.22, -0.02);
    arrow.position.copy(from);
    arrow.lookAt(to);
    fly(s, arrow, {
      from,
      to,
      dur: 0.14,
      arc: 0.05,
      ease: 'power1.in',
      trail: { color: '#FFE0B2', width: 0.02, length: 8 },
      onArrive: () => {
        sparks(s, to, { count: 6, speed: [1, 2.5] });
        s.fx.sfx('ui_click', { volume: 0.4, rate: 0.6 });
      },
    });
    for (const t of [0.24, 0.36]) s.at(t, () => glint(s, worldOf(arrow, V(0, 0, -0.03)), { color: '#FF3030', size: 0.18, life: 0.12 }));
    s.at(0.48, () => {
      s.fx.sphere(to, { color: '#FF8A3D', radius: 0.45, duration: 0.35, mode: 'energy', intensity: 3 });
      smoke(s, to, { count: 12, color: ['#3A332E', '#5A5048'], size: [0.25, 0.42], opacity: [0.28, 0.42], rise: [0.5, 1.4] });
      sparks(s, to, { count: 24, color: ['#FFE0A8', '#FF7A2A'], speed: [3, 6.5] });
      shards(s, to, { count: 10, color: ['#6B5F55', '#9A8E80'] });
      s.fx.light(to, { color: '#FF8A3D', intensity: 22, duration: 0.45, distance: 5 });
      s.fx.shake(0.18);
      s.fx.sfx('mythic_explosion', { volume: 0.45, rate: 1.05 });
    });
    s.drop(arrow, 0.48, 0.03);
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
    const rock = solidMat(s, '#7A6A55', { metal: 0, rough: 0.95, emissive: '#2E7D32', emissiveIntensity: 0.05 });
    const spots: readonly (readonly [number, number, number])[] = [[-0.82, 0.05, 0.62], [0.82, 0.08, 0.7], [-0.46, -0.48, 0.85], [0.48, -0.5, 0.78]];
    spots.forEach(([x, z, hgt], i) => {
      const g = new THREE.BoxGeometry(0.2, hgt, 0.2);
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
