import * as THREE from 'three/webgpu';
import { miniature, parts } from './miniature';
import { hand as makeHand } from './hand';
import { drape } from '../../entrances/epic/cloth';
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
  path,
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
  starPts,
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "mech" (see ../kit.ts for the contract).
 *
 * The mech archetype clamps the slab inside a spinning docking ring (radius ≈ 1, just behind the glass),
 * welds it at the four jaws and scans it; the `sig` label sits right after the clamp lock. These flourishes
 * live OUTSIDE that machinery: beyond the ring (|x| > 1.15), above the slab top, behind it, or on the
 * pedestal disc — never over the portrait for more than a blink.
 */

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

/* ── shared helpers ───────────────────────────────────────────────────────── */

/** A group in the slab's screen plane (local x = right, y = up, z = toward the camera), origin at s.p(x, y, z). */
function frame(s: Sig, x = 0, y = 0, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  s.p(x, y, z, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** A group lying on the pedestal disc: local x = screen right, z = toward the camera (both flattened), y = up. */
function floorFrame(s: Sig): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(s.disc);
  g.position.y += 0.01;
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  return g;
}

/** World position of a point given in `g`'s local frame. */
function wp(g: THREE.Object3D, x: number, y: number, z: number, out = new THREE.Vector3()): THREE.Vector3 {
  g.updateWorldMatrix(true, false);
  return g.localToWorld(out.set(x, y, z));
}

/** Plane mapping only the horizontal band [v0, v1] of a texture (several lines of one canvas, animated apart). */
function bandPlane(w: number, h: number, v0: number, v1: number): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, v0 + uv.getY(i) * (v1 - v0));
  uv.needsUpdate = true;
  return g;
}

/**
 * HUD read-out: one canvas, one mesh per line (top-left anchored at `parent`'s origin), each line opening like a
 * CRT row at its own time.
 */
function hudLines(
  s: Sig,
  parent: THREE.Object3D,
  lines: readonly string[],
  o: { w: number; lineH: number; fill: string; halo: string; bg?: string; times: readonly number[] },
): THREE.Mesh[] {
  const n = lines.length;
  // Keep the entire read-out above the card on a vertical table.
  if (s.fx.camera.aspect < 1.28) s.p(-o.w / 2, 1.12 + n * o.lineH, 0.17, parent.position);
  const tex = canvasTex(
    s,
    (c, w, h) => {
      const lh = h / n;
      lines.forEach((str, i) => {
        if (o.bg) {
          c.fillStyle = o.bg;
          c.fillRect(0, i * lh + lh * 0.1, w, lh * 0.8);
        }
        glow(c, o.halo, lh * 0.35, () =>
          text(c, str, { x: w * 0.025, y: (i + 0.5) * lh, size: lh * 0.56, font: 'mono', weight: 700, fill: o.fill, align: 'left', maxWidth: w * 0.95 }),
        );
      });
    },
    512,
    (o.lineH * n) / o.w,
  );
  return lines.map((_, i) => {
    const mat = spriteMat(s, tex, { blend: 'add', opacity: 0 });
    const m = prop(s, bandPlane(o.w, o.lineH, 1 - (i + 1) / n, 1 - i / n), mat, undefined, parent);
    m.position.set(o.w / 2, -(i + 0.5) * o.lineH, 0);
    m.renderOrder = 31;
    m.scale.y = 0.001;
    const t = o.times[i] ?? 0;
    s.tl.set(mat, { opacity: 1 }, t);
    s.tl.to(m.scale, { y: 1, duration: 0.07, ease: 'power3.out' }, t);
    return m;
  });
}

/** Sphere whose quads alternate between material 0 and material 1 (checkerboard). */
function checkerSphere(r: number, ws: number, hs: number): THREE.SphereGeometry {
  const g = new THREE.SphereGeometry(r, ws, hs);
  const a: number[] = [];
  const b: number[] = [];
  const row = ws + 1;
  for (let iy = 0; iy < hs; iy++)
    for (let ix = 0; ix < ws; ix++) {
      const v1 = iy * row + ix + 1;
      const v2 = iy * row + ix;
      const v3 = (iy + 1) * row + ix;
      const v4 = (iy + 1) * row + ix + 1;
      const out = (ix + iy) % 2 ? b : a;
      if (iy !== 0) out.push(v1, v2, v4);
      if (iy !== hs - 1) out.push(v2, v3, v4);
    }
  g.setIndex([...a, ...b]);
  g.clearGroups();
  g.addGroup(0, a.length, 0);
  g.addGroup(a.length, b.length, 1);
  return g;
}

/** Tapering mechanical tentacle: every 4th ring of the tube bulges into a collar. */
function ribTube(curve: THREE.Curve<THREE.Vector3>, tub: number, rad: number, r: number): THREE.TubeGeometry {
  const geo = new THREE.TubeGeometry(curve, tub, r, rad, false);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const c = new THREE.Vector3();
  const p = new THREE.Vector3();
  for (let j = 0; j <= tub; j++) {
    curve.getPointAt(j / tub, c);
    const f = (1 - (0.35 * j) / tub) * (j % 4 === 0 ? 1.32 : 1);
    for (let i = 0; i <= rad; i++) {
      const k = j * (rad + 1) + i;
      p.fromBufferAttribute(pos, k).sub(c).multiplyScalar(f).add(c);
      pos.setXYZ(k, p.x, p.y, p.z);
    }
  }
  pos.needsUpdate = true;
  return geo;
}

/** Steel I-beam extruded along z. */
function iBeam(len: number): THREE.BufferGeometry {
  const w = 0.09;
  const h = 0.1;
  const t = 0.018;
  return shapeGeo(
    [
      [-w / 2, -h / 2],
      [w / 2, -h / 2],
      [w / 2, -h / 2 + t],
      [t / 2, -h / 2 + t],
      [t / 2, h / 2 - t],
      [w / 2, h / 2 - t],
      [w / 2, h / 2],
      [-w / 2, h / 2],
      [-w / 2, h / 2 - t],
      [-t / 2, h / 2 - t],
      [-t / 2, -h / 2 + t],
      [-w / 2, -h / 2 + t],
    ],
    len,
  );
}

/** Rebar rod along z. */
function rebar(len: number): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(0.013, 0.013, len, 7);
  g.rotateX(Math.PI / 2);
  return g;
}

/* ── canvas drawings ──────────────────────────────────────────────────────── */

/** Titanfall drop beacon: amber ring, dashed inner ring, four inward chevrons. */
const drawReticle: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  const amber = '#FFB300';
  radial(c, cx, cy, w * 0.22, [
    [0, 'rgba(255,200,80,0.55)'],
    [1, 'rgba(255,200,80,0)'],
  ]);
  glow(c, amber, 14, () => {
    c.strokeStyle = amber;
    c.lineWidth = w * 0.022;
    c.beginPath();
    c.arc(cx, cy, w * 0.42, 0, TAU);
    c.stroke();
    c.lineWidth = w * 0.012;
    c.setLineDash([w * 0.04, w * 0.03]);
    c.beginPath();
    c.arc(cx, cy, w * 0.3, 0, TAU);
    c.stroke();
    c.setLineDash([]);
    for (let i = 0; i < 4; i++) {
      const a = (i * TAU) / 4 + Math.PI / 4;
      const pt = (r: number, da: number): [number, number] => [cx + Math.cos(a + da) * r, cy + Math.sin(a + da) * r];
      poly(c, [pt(w * 0.34, 0), pt(w * 0.47, 0.1), pt(w * 0.47, -0.1)], { fill: amber });
    }
  });
};

/** Focus weak-point tag: amber diamond, violet corner brackets, thin ring. */
const drawFocusMark: Draw = (c, w) => {
  const cx = w / 2;
  const cy = w / 2;
  glow(c, '#FFB84D', 14, () => {
    poly(c, ngonPts(cx, cy, w * 0.15, 4, 0), { fill: 'rgba(255,190,80,0.9)' });
    c.strokeStyle = '#E07BFF';
    c.lineWidth = 6;
    const r = w * 0.38;
    const k = w * 0.12;
    for (const [sx, sy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      c.beginPath();
      c.moveTo(cx + sx * r, cy + sy * (r - k));
      c.lineTo(cx + sx * r, cy + sy * r);
      c.lineTo(cx + sx * (r - k), cy + sy * r);
      c.stroke();
    }
  });
  c.strokeStyle = 'rgba(224,123,255,0.6)';
  c.lineWidth = 3;
  c.beginPath();
  c.arc(cx, cy, w * 0.26, 0, TAU);
  c.stroke();
};

/** Power-suit visor read-out: a row of full energy tanks over «ENERGY 99». */
const drawEnergyHud: Draw = (c, w, h) => {
  const teal = '#7CFFB2';
  glow(c, '#2BD97A', 12, () => {
    c.fillStyle = teal;
    for (let i = 0; i < 6; i++) c.fillRect(w * 0.05 + i * w * 0.075, h * 0.12, w * 0.055, h * 0.2);
    text(c, 'ENERGY', { x: w * 0.05, y: h * 0.62, size: h * 0.3, font: 'mono', weight: 700, fill: teal, align: 'left' });
    text(c, '99', { x: w * 0.6, y: h * 0.6, size: h * 0.46, font: 'mono', weight: 700, fill: '#FFFFFF', align: 'left' });
    c.fillStyle = teal;
    c.fillRect(w * 0.05, h * 0.88, w * 0.85, 3);
  });
};

/** Gold sponsor sticker with a blue star. */
const drawSticker: Draw = (c, w, h) => {
  c.fillStyle = '#F2C230';
  c.fillRect(w * 0.03, h * 0.08, w * 0.94, h * 0.84);
  c.strokeStyle = '#1F5FB5';
  c.lineWidth = h * 0.08;
  c.strokeRect(w * 0.07, h * 0.16, w * 0.86, h * 0.68);
  poly(c, starPts(w * 0.17, h * 0.5, h * 0.25, h * 0.1), { fill: '#1F5FB5' });
  text(c, 'SPONSOR', { x: w * 0.58, y: h * 0.52, size: h * 0.42, font: 'display', weight: 700, fill: '#1F5FB5', maxWidth: w * 0.64 });
};

/** Android system panel: beige band, square bullet, dark mono text, two hairlines. */
const drawSystemPanel: Draw = (c, w, h) => {
  c.fillStyle = 'rgba(218,212,187,0.94)';
  c.fillRect(0, h * 0.2, w, h * 0.6);
  c.fillStyle = 'rgba(218,212,187,0.8)';
  c.fillRect(0, h * 0.04, w, 2);
  c.fillRect(0, h * 0.96 - 2, w, 2);
  c.fillStyle = '#4E4B42';
  c.fillRect(w * 0.03, h * 0.4, h * 0.2, h * 0.2);
  text(c, "GLORIA ALL'UMANITÀ", { x: w * 0.09, y: h * 0.5, size: h * 0.3, font: 'mono', weight: 600, fill: '#4E4B42', align: 'left', maxWidth: w * 0.86 });
};

/** A tall dark helmet with a single vertical violet light slit. Path units: 100 wide. */
const drawSlitHelmet: Draw = (c, w, h) => {
  const violet = '#A97BFF';
  const sc = w / 120;
  glow(c, violet, 22, () =>
    path(c, 'M50 6 C78 6 90 30 90 56 L84 82 L66 96 L34 96 L16 82 L10 56 C10 30 22 6 50 6 Z', {
      x: w / 2 - 50 * sc,
      y: h * 0.02,
      scale: sc,
      fill: '#15131B',
      stroke: '#6C4FB8',
      lineWidth: 4,
    }),
  );
  glow(c, violet, 18, () => {
    c.fillStyle = '#E2D2FF';
    c.fillRect(w / 2 - w * 0.018, h * 0.14, w * 0.036, h * 0.62);
  });
};

/* ── the set ──────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // Asuka — the EVA-02's A.T. Field ripples open behind her in concentric orange octagons; «ANTA BAKA?!» snaps in.
  'asuka-langley-soryu': (s) => {
    const field = '#FF8A1E';
    const rot = -Math.PI / 2 + Math.PI / 8;
    emblem(
      s,
      (c, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        radial(c, cx, cy, w * 0.5, [
          [0, 'rgba(255,140,40,0)'],
          [0.7, 'rgba(255,140,40,0.12)'],
          [1, 'rgba(255,140,40,0)'],
        ]);
        for (let i = 0; i < 5; i++) {
          const a = (1 - i * 0.17).toFixed(2);
          glow(c, field, 12, () => poly(c, ngonPts(cx, cy, w * (0.1 + i * 0.088), 8, rot), { stroke: `rgba(255,190,110,${a})`, lineWidth: 7 - i }));
        }
      },
      { where: 'behind', w: 2.5, blend: 'add', hold: 0.36, pop: 0.14, ease: 'power3.out', drift: 1.32 },
    );
    s.at(0.05, () => {
      for (let i = 0; i < 8; i++) {
        const a = rot + (i * TAU) / 8;
        sparks(s, s.p(Math.cos(a) * 1.12, Math.sin(a) * 1.12 + 0.05, -0.42), { count: 3, color: [field, '#FFE2B8'], speed: [0.8, 1.8], gravity: 2 });
      }
      s.fx.sfx('mythic_glass', { volume: 0.3, rate: 1.45 });
    });
    word(s, 'ANTA BAKA?!', { t: 0.14, where: 'above', w: 1.35, fill: '#FFF2E6', stroke: '#E8201C', skew: -0.18, hold: 0.4 });
  },

  // Bulma — a Hoi-Poi capsule is flicked onto the pedestal, bursts in a white poof and a whole dome house pops out of it.
  bulma: (s) => {
    const g = floorFrame(s);
    const PX = -0.72;
    const PZ = 0.5;
    const HS = 1.7;
    const cap = new THREE.Group();
    g.add(cap);
    prop(s, new THREE.CapsuleGeometry(0.042, 0.09, 6, 14), solidMat(s, '#F5F3EE', { metal: 0.3, rough: 0.25 }), undefined, cap);
    const band = prop(s, new THREE.CylinderGeometry(0.0445, 0.0445, 0.028, 18), solidMat(s, s.c.primary, { metal: 0.5, rough: 0.3 }), undefined, cap);
    band.position.y = 0.022;
    fly(s, cap, { from: [-1.5, 1.35, 0.95], to: [PX, 0.05, PZ], dur: 0.26, arc: 0.22, ease: 'power1.in', spin: [9, 3, 14] });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.5 }));
    s.at(0.26, () => {
      cap.visible = false;
      const p = wp(g, PX, 0.16, PZ);
      smoke(s, p, { color: ['#FFFFFF', '#EAF6FB'], count: 18, spread: 0.16, size: [0.3, 0.5], rise: [0.3, 0.9], life: [0.5, 0.85], opacity: [0.8, 0.95] });
      motes(s, p, { color: [s.c.primary, s.c.secondary, '#FFFFFF'], count: 14, spread: 0.15, speed: [0.6, 1.6], shape: 'star' });
      s.fx.sfx('vfx_stealth', { volume: 0.45, rate: 1.3 });
    });
    const house = new THREE.Group();
    house.position.set(PX, 0, PZ);
    house.rotation.y = 0.35;
    g.add(house);
    const base = prop(s, new THREE.CylinderGeometry(0.18, 0.19, 0.035, 28), solidMat(s, '#9AA4AE', { metal: 0.6, rough: 0.35 }), undefined, house);
    base.position.y = 0.0175;
    const dome = prop(s, new THREE.SphereGeometry(0.17, 28, 12, 0, TAU, 0, Math.PI / 2), solidMat(s, '#F2F0EA', { metal: 0.15, rough: 0.4 }), undefined, house);
    dome.position.y = 0.035;
    const door = prop(s, new THREE.BoxGeometry(0.06, 0.085, 0.03), solidMat(s, '#33404D', { metal: 0.3, rough: 0.5 }), undefined, house);
    door.position.set(0, 0.075, 0.155);
    // two lit porthole windows either side of the door and a Capsule-blue band round the dome's waist
    const lit = glowMat(s, '#FFE9A8', { intensity: 4 }).material;
    for (const sx of [-1, 1]) {
      const win = prop(s, new THREE.TorusGeometry(0.03, 0.01, 6, 20), lit, undefined, house);
      win.position.set(sx * 0.1, 0.12, 0.125);
      win.rotation.y = sx * 0.68;
      const pane = prop(s, new THREE.CircleGeometry(0.026, 16), lit, undefined, house);
      pane.position.copy(win.position);
      pane.rotation.y = win.rotation.y;
    }
    const belt = prop(s, new THREE.TorusGeometry(0.172, 0.012, 6, 36), solidMat(s, s.c.primary, { metal: 0.4, rough: 0.35, emissive: s.c.primary, emissiveIntensity: 0.35 }), undefined, house);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = 0.05;
    popIn(s, house, 0.28, 0.22, HS, 'back.out(2.6)');
    s.tl.to(house.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.12, ease: 'back.in(2)' }, 0.68);
    s.at(0.72, () => smoke(s, wp(g, PX, 0.14, PZ), { color: '#FFFFFF', count: 8, size: [0.2, 0.34], opacity: [0.6, 0.8] }));
    s.drop(g, 0.82, 0.08);
  },

  // Claptrap — three steps rise on the pedestal; the one-wheeled bot races at them, bonks on the first one and despairs: «LE SCALE?!».
  claptrap: (s) => {
    const g = floorFrame(s);
    // everything sits on the front half of the disc (z 0.55) so the yellow bot reads in front of the slab foot
    const Z = 0.55;
    const BS = 1.6;
    const stone = solidMat(s, '#8A8F97', { metal: 0.3, rough: 0.55 });
    for (let i = 0; i < 3; i++) {
      const h = 0.1 * (i + 1);
      const geo = new THREE.BoxGeometry(0.2, h, 0.4);
      geo.translate(0, h / 2, 0);
      const st = prop(s, geo, stone, undefined, g);
      st.position.set(0.45 + i * 0.2, 0, Z);
      st.scale.y = 0.001;
      s.tl.to(st.scale, { y: 1, duration: 0.1, ease: 'back.out(2)' }, 0.02 + i * 0.04);
    }
    const bot = new THREE.Group();
    bot.position.set(-0.95, 0, Z);
    bot.scale.setScalar(BS);
    g.add(bot);
    const wheelGeo = new THREE.CylinderGeometry(0.06, 0.06, 0.035, 18);
    wheelGeo.rotateX(Math.PI / 2);
    const wheel = prop(s, wheelGeo, solidMat(s, '#2E3238', { metal: 0.4, rough: 0.6 }), undefined, bot);
    wheel.position.y = 0.06;
    const body = prop(s, new THREE.BoxGeometry(0.15, 0.13, 0.1), solidMat(s, '#FBC02D', { metal: 0.35, rough: 0.4 }), undefined, bot);
    body.position.y = 0.19;
    const eye = glowMat(s, '#6FE3FF', { intensity: 2.6 });
    const eyeM = prop(s, new THREE.CircleGeometry(0.034, 18), eye.material, undefined, bot);
    eyeM.position.set(0.035, 0.2, 0.052);
    // body half-width 0.075 × BS meets the first step's left face (0.45 − 0.1)
    const HIT = 0.35 - 0.075 * BS;
    const BACK = HIT - 0.2;
    const R = 0.06 * BS;
    const spinIn = -(HIT + 0.95) / R;
    s.tl.to(bot.position, { x: HIT, duration: 0.26, ease: 'power1.in' }, 0);
    s.tl.to(wheel.rotation, { z: spinIn, duration: 0.26, ease: 'power1.in' }, 0);
    s.at(0.26, () => {
      sparks(s, wp(g, 0.35, 0.26, Z), { count: 14, color: ['#FFF3C0', '#FBC02D'], speed: [1.5, 3], dir: [-1, 0.6, 0.3], cone: 0.8 });
      s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.9 });
    });
    s.tl.to(bot.position, { x: BACK, duration: 0.2, ease: 'power2.out' }, 0.26);
    s.tl.to(wheel.rotation, { z: spinIn + (HIT - BACK) / R, duration: 0.2, ease: 'power2.out' }, 0.26);
    s.tl.to(
      bot.rotation,
      {
        keyframes: [
          { z: 0.45, duration: 0.06, ease: 'power2.out' },
          { z: -0.12, duration: 0.14, ease: 'power2.inOut' },
          { z: 0.05, duration: 0.1 },
        ],
      },
      0.26,
    );
    s.tl.to(eye.intensity, { value: 6, duration: 0.05, yoyo: true, repeat: 3 }, 0.26);
    word(s, 'LE SCALE?!', { t: 0.32, where: 'above', w: 1.2, fill: '#FBC02D', stroke: '#2B2F35', skew: -0.15, hold: 0.36 });
    s.at(0.36, () => s.fx.sfx('ui_reroll', { volume: 0.3, rate: 1.6 }));
    s.drop(g, 0.76, 0.1);
  },

  // Isaac Clarke — the plasma cutter's three-dot laser sight locks beside the slab, twists 90° with a clack and fires a vertical plasma line.
  'isaac-clarke': (s) => {
    const g = frame(s, -1.22, 0.1, 0.12);
    const sight = new THREE.Group();
    g.add(sight);
    const laser = glowMat(s, '#5FD0FF', { intensity: 3 });
    const dotGeo = new THREE.CircleGeometry(0.026, 16);
    for (const x of [-0.13, 0, 0.13]) {
      const d = prop(s, dotGeo, laser.material, undefined, sight);
      d.position.x = x;
    }
    prop(s, new THREE.PlaneGeometry(0.3, 0.007), glowMat(s, '#5FD0FF', { intensity: 1.6, opacity: 0.55 }).material, undefined, sight);
    popIn(s, sight, 0, 0.1, 1, 'power3.out');
    s.tl.to(sight.position, { x: 0.025, y: -0.02, duration: 0.045, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.02);
    s.tl.to(sight.rotation, { z: Math.PI / 2, duration: 0.08, ease: 'back.out(2.5)' }, 0.2);
    s.at(0.2, () => s.fx.sfx('ui_click', { volume: 0.45, rate: 1.25 }));
    s.at(0.36, () => {
      const p = wp(g, 0, 0, 0);
      s.fx.slash(p, { color: '#FFB347', angle: Math.PI / 2, length: 0.55, width: 0.07, duration: 0.22, intensity: 4, facing: 'camera' });
      sparks(s, p, { count: 20, color: ['#FFE0A0', '#FFA000', '#5FD0FF'], speed: [1.5, 4] });
      embers(s, p, { count: 8, color: ['#FFB347', '#FF7A1A'], spread: 0.12 });
      s.fx.light(p, { color: '#FFB347', intensity: 4, duration: 0.2, distance: 3 });
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.7 });
    });
    s.tl.to(laser.intensity, { value: 6, duration: 0.04, yoyo: true, repeat: 1 }, 0.36);
    s.drop(g, 0.56, 0.12);
  },

  // Ratchet — the OmniWrench is hurled over the slab like a boomerang, clangs off a point and rains golden bolts, then whirls back.
  ratchet: (s) => {
    const wrench = prop(
      s,
      shapeGeo(
        [
          [-0.27, -0.026],
          [0.13, -0.026],
          [0.13, -0.09],
          [0.3, -0.09],
          [0.3, -0.035],
          [0.21, -0.035],
          [0.21, 0.035],
          [0.3, 0.035],
          [0.3, 0.09],
          [0.13, 0.09],
          [0.13, 0.026],
          [-0.27, 0.026],
        ],
        0.035,
        0.008,
      ),
      solidMat(s, '#E8C547', { metal: 0.85, rough: 0.28 }),
    );
    const grip = prop(s, new THREE.CylinderGeometry(0.034, 0.034, 0.16, 12), solidMat(s, '#2A6FD6', { metal: 0.4, rough: 0.5 }), undefined, wrench);
    grip.rotation.z = Math.PI / 2;
    grip.position.x = -0.18;
    wrench.quaternion.copy(s.fx.camera.quaternion);
    const a = s.p(-1.7, 0.55, 0.25);
    const b = s.p(1.3, 0.98, 0.05);
    const c = s.p(-1.8, 1.35, 0.1);
    fly(s, wrench, {
      from: a,
      to: b,
      dur: 0.28,
      arc: 0.18,
      spin: [0, 0, -26],
      trail: { color: '#FFE38A', width: 0.05 },
      onArrive: () => {
        sparks(s, b, { count: 16, color: ['#FFF3C0', '#E8C547'] });
        flakes(s, b, { color: ['#D9B44A', '#F4DA7A', '#A88A3A'], count: 22, shape: 'square', size: [0.025, 0.04], speed: [1, 2.6], cone: 1.1, gravity: 6, life: [0.6, 1.0] });
        glint(s, b, { color: '#FFF4C8', size: 0.4 });
        s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.5 });
        s.fx.sfx('mythic_coin', { volume: 0.28, rate: 2, delay: 0.05 });
      },
    });
    fly(s, wrench, { from: b, to: c, t: 0.28, dur: 0.3, arc: 0.1, spin: [0, 0, -26], trail: { color: '#FFE38A', width: 0.05 } });
    s.drop(wrench, 0.56, 0.08);
  },

  // Booster Gold — Skeets, his golden robot sidekick, zips round the slab, snaps three paparazzi flashes and a «SPONSOR» sticker slaps on.
  'booster-gold': (s) => {
    const sk = s.fx.add(new THREE.Group());
    sk.quaternion.copy(s.fx.camera.quaternion);
    sk.scale.setScalar(1.8);
    const shell = prop(s, new THREE.SphereGeometry(0.07, 18, 12), solidMat(s, '#F2C230', { metal: 0.9, rough: 0.22 }), undefined, sk);
    shell.scale.set(1.35, 0.85, 0.85);
    const eye = glowMat(s, '#7FC4FF', { intensity: 2.8 });
    const band = prop(s, new THREE.TorusGeometry(0.064, 0.011, 6, 24), eye.material, undefined, sk);
    band.rotation.y = Math.PI / 2;
    const c0 = s.center;
    sk.position.copy(c0).addScaledVector(s.right, 1.45);
    // half an orbit (right → front → left; the front pass is a blink), then up to the top-left corner for the photo op
    const st = { a: 0 };
    const DUR = 0.3;
    s.tl.to(
      st,
      {
        a: Math.PI,
        duration: DUR,
        ease: 'power1.inOut',
        onUpdate: () => {
          const r = 1.45 - 0.25 * (st.a / Math.PI);
          sk.position.copy(c0).addScaledVector(s.right, Math.cos(st.a) * r).addScaledVector(s.toCam, Math.sin(st.a) * r * 0.7);
        },
      },
      0,
    );
    const ph = s.p(-1.1, 0.62, 0.1);
    s.tl.to(sk.position, { x: ph.x, y: ph.y, z: ph.z, duration: 0.12, ease: 'power2.out' }, DUR);
    let stopTrail: ((fade?: number) => void) | null = null;
    s.at(0, () => (stopTrail = s.fx.trail(sk, { color: '#FFE38A', width: 0.04, length: 14, intensity: 1.5 })));
    s.at(0.44, () => stopTrail?.(0.2));
    const v = new THREE.Vector3();
    [0.46, 0.53, 0.6].forEach((t, i) =>
      s.at(t, () => {
        glint(s, sk.getWorldPosition(v), { color: '#FFFFFF', size: 0.5 });
        s.fx.light(v, { color: '#FFF8E6', intensity: 3.5, duration: 0.1, distance: 4 });
        if (i === 0) s.fx.sfx('ui_click', { volume: 0.45, rate: 1.7 });
      }),
    );
    s.tl.to(eye.intensity, { value: 5, duration: 0.03, yoyo: true, repeat: 5 }, 0.46);
    // slapped onto the slab frame's top-right corner (over the plaque, clear of the portrait)
    const sticker = emblem(s, drawSticker, { t: 0.62, at: s.onSlab(0.42, 0.66, 0.2), w: 0.66, aspect: 0.38, blend: 'alpha', hold: 0.34, pop: 0.12, ease: 'back.out(3)' });
    sticker.mesh.rotation.z = -0.22;
    s.at(0.62, () => s.fx.sfx('mythic_coin', { volume: 0.3, rate: 1.25 }));
    s.drop(sk, 0.86, 0.12);
  },

  // Cyborg — his red eye flares, the arm's sonic cannon fires a ringing beam over the slab, and a «BOOYAH!» bursts below.
  'cyborg-dc': (s) => {
    const y = 1.12;
    const m = s.p(-1.7, y, 0.1);
    const e = s.p(1.9, y + 0.12, 0.1);
    glint(s, s.p(-1.7, y, 0.12), { color: '#FF3B30', size: 0.42 });
    s.fx.light(m, { color: '#FF5040', intensity: 3, duration: 0.25, distance: 3 });
    s.at(0.08, () => {
      s.fx.beam(m, e, { color: '#9FD0FF', width: 0.07, duration: 0.32, intensity: 4, attack: 0.04 });
      // pressure rings turned partly toward the camera so they read as ellipses strung along the beam
      const dir = e.clone().sub(m).normalize().lerp(s.toCam, 0.6).normalize();
      for (let i = 0; i < 5; i++) {
        const p = m.clone().lerp(e, 0.12 + i * 0.19);
        s.fx.shockwave(p, { color: '#BFE0FF', radius: 0.3 + i * 0.03, duration: 0.3, facing: dir, intensity: 2.6, thickness: 0.18, delay: i * 0.04 });
      }
      s.fx.shake(0.1);
      s.fx.sfx('mythic_laser', { volume: 0.32, rate: 0.75 });
    });
    word(s, 'BOOYAH!', { t: 0.22, where: 'below', w: 1.2, fill: '#FFFFFF', stroke: '#D32F2F', skew: -0.2, italic: true, hold: 0.42 });
  },

  // Dexter — a big red lab button rises on the pedestal; a pink pirouette of sparkles (Dee Dee) twirls in and presses it: poof, «DEE DEE!!».
  dexter: (s) => {
    const g = floorFrame(s);
    const BX = -0.62;
    const BZ = 0.4;
    const btn = new THREE.Group();
    btn.position.set(BX, 0, BZ);
    g.add(btn);
    const base = prop(s, new THREE.BoxGeometry(0.22, 0.06, 0.22), solidMat(s, '#D8DCE0', { metal: 0.5, rough: 0.35 }), undefined, btn);
    base.position.y = 0.03;
    const cap = prop(
      s,
      new THREE.CylinderGeometry(0.075, 0.08, 0.05, 24),
      solidMat(s, '#E53935', { metal: 0.2, rough: 0.3, emissive: '#7A0A08', emissiveIntensity: 0.6 }),
      undefined,
      btn,
    );
    cap.position.y = 0.085;
    popIn(s, btn, 0, 0.16, 1, 'back.out(2.5)');
    const dd = prop(s, new THREE.SphereGeometry(0.035, 12, 8), glowMat(s, '#FF7FC8', { intensity: 3 }).material, undefined, g);
    fly(s, dd, { from: [-1.5, 0.55, 0.9], to: [BX, 0.16, BZ], t: 0.02, dur: 0.22, arc: 0.12, ease: 'power1.inOut', spin: [0, 14, 0], trail: { color: '#FF9AD5', width: 0.05, length: 16 } });
    const v = new THREE.Vector3();
    for (const t of [0.08, 0.15, 0.22])
      s.at(t, () =>
        flakes(s, dd.getWorldPosition(v), { color: ['#FF9AD5', '#FFFFFF'], count: 6, shape: 'star', blend: 'add', size: [0.03, 0.05], speed: [0.3, 0.9], gravity: 0.6, life: [0.4, 0.7] }),
      );
    s.at(0.24, () => {
      dd.visible = false;
      s.fx.sfx('ui_click', { volume: 0.5, rate: 0.85 });
    });
    s.tl.to(cap.position, { y: 0.065, duration: 0.05, ease: 'power3.in' }, 0.24);
    s.at(0.3, () => {
      const p = wp(g, BX, 0.15, BZ);
      smoke(s, p, { color: ['#8E44C9', '#B57CFF', '#E2C8FF'], count: 22, spread: 0.16, size: [0.3, 0.55], rise: [0.5, 1.2], opacity: [0.6, 0.85] });
      s.fx.sphere(p, { color: '#B57CFF', radius: 0.3, duration: 0.3, mode: 'energy', intensity: 2.6, grow: 0.08 });
      sparks(s, p, { count: 18, color: ['#FFD54F', '#FF7043', '#FFFFFF'], speed: [2, 4.5] });
      s.fx.light(p, { color: '#FFB060', intensity: 5, duration: 0.25, distance: 3 });
      s.fx.sfx('vfx_impact', { volume: 0.35, rate: 1.45 });
    });
    s.tl.to(btn.scale, { x: 1.25, y: 0.6, z: 1.25, duration: 0.06, yoyo: true, repeat: 1 }, 0.3);
    word(s, 'DEE DEE!!', { t: 0.34, where: 'above', w: 1.25, fill: '#E9D7FF', stroke: '#6A1B9A', skew: -0.12, hold: 0.38 });
    s.drop(g, 0.78, 0.12);
  },

  // Rocket Raccoon — an absurdly oversized blaster slides out from behind the slab, cocks, fires a fat orange bolt and spits brass casings.
  'rocket-raccoon': (s) => {
    const g = frame(s, 0, -0.3, -0.26);
    const gun = new THREE.Group();
    const compact = s.fx.camera.aspect < 1.12;
    const extension = compact ? 0.73 : 0.99;
    gun.position.x = 0.27;
    gun.scale.setScalar(compact ? 1.03 : 1.48);
    g.add(gun);
    const dark = solidMat(s, '#6B655E', { metal: 0.6, rough: 0.4, emissive: '#FF9A1F', emissiveIntensity: 0.06 });
    prop(s, new THREE.BoxGeometry(0.42, 0.15, 0.13), dark, undefined, gun);
    const barrelGeo = new THREE.CylinderGeometry(0.045, 0.05, 0.34, 14);
    barrelGeo.rotateZ(Math.PI / 2);
    const barrel = prop(s, barrelGeo, solidMat(s, '#6E6A64', { metal: 0.85, rough: 0.3 }), undefined, gun);
    barrel.position.x = 0.36;
    const brakeGeo = new THREE.CylinderGeometry(0.066, 0.066, 0.07, 14);
    brakeGeo.rotateZ(Math.PI / 2);
    const brake = prop(s, brakeGeo, dark, undefined, gun);
    brake.position.x = 0.55;
    const coil = glowMat(s, '#FF9A1F', { intensity: 2.4 });
    for (const x of [0.24, 0.42]) {
      const tg = new THREE.TorusGeometry(0.06, 0.012, 6, 20);
      tg.rotateY(Math.PI / 2);
      const ring = prop(s, tg, coil.material, undefined, gun);
      ring.position.x = x;
    }
    const scope = prop(s, new THREE.BoxGeometry(0.16, 0.05, 0.05), dark, undefined, gun);
    scope.position.set(-0.02, 0.105, 0);
    s.tl.to(gun.position, { x: extension, duration: 0.12, ease: 'power3.out' }, 0);
    s.at(0.13, () => s.fx.sfx('ui_click', { volume: 0.4, rate: 0.75 }));
    s.tl.to(gun.rotation, { z: 0.08, duration: 0.04, yoyo: true, repeat: 1 }, 0.13);
    s.tl.to(coil.intensity, { value: 5, duration: 0.1, ease: 'power2.in' }, 0.14);
    s.at(0.24, () => {
      const a = wp(gun, 0.6, 0, 0);
      s.fx.beam(a, wp(g, 4.8, 0.3, 0.4), { color: '#FF9A1F', width: 0.12, duration: 0.2, intensity: 5, attack: 0.02 });
      glint(s, a, { color: '#FFE0A0', size: 0.55 });
      s.fx.light(a, { color: '#FF9A1F', intensity: 5, duration: 0.2, distance: 4 });
      flakes(s, wp(gun, 0.05, 0.08, 0), {
        color: ['#D4A84B', '#F0CF7A', '#A8802E'],
        count: 10,
        shape: 'square',
        size: [0.03, 0.045],
        speed: [1.5, 2.6],
        dir: s.p(-0.5, 1, 0.3).sub(s.center),
        cone: 0.4,
        gravity: 7,
        life: [0.5, 0.8],
      });
      smoke(s, a, { count: 4, size: [0.1, 0.18], opacity: [0.25, 0.4] });
      s.fx.shake(0.12);
      s.fx.sfx('mythic_explosion', { volume: 0.35, rate: 1.5 });
    });
    s.tl.to(coil.intensity, { value: 1.2, duration: 0.2 }, 0.26);
    s.tl.to(gun.position, { x: extension - 0.18, duration: 0.04, ease: 'power2.out' }, 0.24);
    s.tl.to(gun.position, { x: extension, duration: 0.14, ease: 'power2.inOut' }, 0.28);
    s.tl.to(gun.position, { x: 0.35, duration: 0.12, ease: 'power2.in' }, 0.56);
    s.drop(g, 0.66, 0.06);
  },

  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Bondrewd — his dark helmet rises behind the slab, its single violet slit fires a fan of light beams: «Splendido!».
  bondrewd: (s) => {
    const violet = '#A97BFF';
    const helm = sprite(s, { draw: drawSlitHelmet, w: 0.95, at: s.p(0, 0.62, -0.5), blend: 'alpha', opacity: 0 });
    const top = s.p(0, 1.08, -0.5);
    s.tl.to(helm.mat, { opacity: 1, duration: 0.16 }, 0);
    s.tl.to(helm.obj.position, { x: top.x, y: top.y, z: top.z, duration: 0.24, ease: 'power3.out' }, 0);
    s.at(0, () => s.fx.sfx('synergy_link', { volume: 0.3, rate: 0.6 }));
    s.at(0.12, () => motes(s, top, { color: [violet, '#E2D2FF'], count: 18, spread: 0.4, speed: [0.2, 0.6] }));
    s.at(0.3, () => {
      const o = s.p(0, 1.14, -0.44);
      for (const [x, y] of [
        [-1.9, 2.2],
        [0.15, 2.6],
        [1.95, 2.0],
      ] as const)
        s.fx.beam(o, s.p(x, y, -0.25), { color: violet, width: 0.045, duration: 0.3, intensity: 4.5, attack: 0.03 });
      glint(s, o, { color: '#EADCFF', size: 0.42 });
      sparks(s, o, { count: 14, color: [violet, '#FFFFFF'], speed: [1.2, 3], gravity: 1 });
      s.fx.light(o, { color: violet, intensity: 5, duration: 0.3, distance: 4 });
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 0.85 });
    });
    word(s, 'SPLENDIDO!', { t: 0.42, where: 'below', w: 1.3, font: 'serif', italic: true, fill: '#EDE4FF', halo: violet, hold: 0.4 });
    s.drop(helm.obj, 0.86, 0.18);
  },

  // 2B — Pod 042 drifts in at her shoulder and fires a gatling volley off-frame; a system panel prints «GLORIA ALL'UMANITÀ».
  '2b': (s) => {
    const pod = s.fx.add(new THREE.Group());
    pod.quaternion.copy(s.fx.camera.quaternion);
    pod.scale.setScalar(2.42);
    const shell = solidMat(s, '#D2CBB8', { metal: 0.3, rough: 0.45 });
    prop(s, new THREE.BoxGeometry(0.11, 0.17, 0.1), shell, undefined, pod);
    const body = parts(s, pod);
    body.box('*#393537', [0, 0.027, 0.05], [0.108, 0.032, 0.018]);
    body.box('*#45403C', [0, -0.082, 0], [0.086, 0.038, 0.09]);
    body.rod('*#BEB8AB', [0.027, 0.08, -0.027], [0.027, 0.16, -0.027], 0.005);
    body.ball('+#FF351D', [-0.013, 0.027, 0.065], [0.012, 0.012, 0.008]);
    for (const x of [-0.075, 0.075]) {
      const arm = prop(s, new THREE.BoxGeometry(0.035, 0.12, 0.07), shell, undefined, pod);
      arm.position.set(x, -0.035, 0);
      body.rod('*#382F33', [0, -0.05, 0], [0, -0.139, 0], 0.01, 0.006, arm);
      body.box('*#AB9B85', [0, -0.133, 0], [0.037, 0.027, 0.03], arm);
      s.tl.to(arm.rotation, { z: Math.sign(x) * 0.37, duration: 0.16, ease: 'power2.out' }, 0.09);
      s.tl.to(arm.rotation, { z: 0, duration: 0.24, ease: 'sine.inOut' }, 0.42);
    }
    const flash = glowMat(s, '#FFF6E0', { intensity: 3, opacity: 0 });
    const mz = prop(s, new THREE.CircleGeometry(0.035, 12), flash.material, undefined, pod);
    mz.position.set(0.075, 0.03, 0.06);
    const home = s.p(0.97, 0.57, 0.11);
    fly(s, pod, { from: s.p(2.0, 1.2, 0), to: home, dur: 0.18, ease: 'power2.out' });
    s.tl.to(pod.position, { y: home.y + 0.025, duration: 0.17, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.18);
    const v = new THREE.Vector3();
    // the volley goes out to the upper right, away from the slab, as tracer beams plus slower streaks
    const dir = s.p(2.6, 1.3, 0.1).sub(home).normalize();
    for (let k = 0; k < 7; k++)
      s.at(0.2 + k * 0.035, () => {
        mz.getWorldPosition(v);
        streaks(s, v, dir, { color: ['#FFF6E0', '#FFE2A8'], count: 3, spread: 0.02, speed: [5, 7], life: [0.2, 0.3] });
        if (k % 2 === 0) s.fx.beam(v, v.clone().addScaledVector(dir, 2.4), { color: '#FFE9B8', width: 0.03, duration: 0.06, intensity: 3.5, attack: 0.01 });
      });
    s.tl.to(flash.opacity, { value: 1, duration: 0.02, yoyo: true, repeat: 13, ease: 'none' }, 0.2);
    s.at(0.2, () => s.fx.sfx('stat_tick', { volume: 0.35, rate: 1.9 }));
    emblem(s, drawSystemPanel, { t: 0.48, at: s.p(0, -1.1, 0.35), w: 1.8, aspect: 0.2, px: 512, blend: 'alpha', hold: 0.4, pop: 0.12, ease: 'power3.out' });
    s.at(0.48, () => s.fx.sfx('ui_hover', { volume: 0.45, rate: 0.7 }));
    s.drop(pod, 0.86, 0.12);
  },

  // Aloy — her Focus tags two weak points beside the slab, then arrows fly in from the viewer's side and shatter them.
  aloy: (s) => {
    const tag = '#E07BFF';
    const tex = canvasTex(s, drawFocusMark, 256);
    const box = s.fx.add(new THREE.Group());
    const x = s.fit(1.227, 0.935);
    const marks = [s.p(x, 0.472, 0.038), s.p(-x, -0.197, 0.038)];
    const markMeshes = marks.map((p, i) => {
      // Armoured optics and power cell. The scan passes through the
      // casing, then the arrow physically dislodges each tagged module.
      const armor = miniature(s, p.clone().addScaledVector(s.toCam, -0.243));
      const hit = 0.44 + i * 0.12;
      const steel = '*#455364';
      const white = '#E5E0CE';
      const power = i ? '+#9DD138' : '+#5BE8FF';
      armor.carrier.scale.setScalar(s.fit(1.054, 0.848));
      if (i === 0) {
        armor.rod(steel, [0, 0, -0.257], [0, 0, 0.083], 0.174, 0.273);
        armor.ring('*#617485', [0, 0, 0.123], 0.218, 0.044);
        armor.ball(power, [0, 0, 0.094], [0.151, 0.151, 0.092]);
        armor.ball('#237098', [0, 0, 0.158], [0.092, 0.092, 0.057]);
        armor.ring('+#BCFAFF', [0, 0, 0.19], 0.061, 0.009);
      } else {
        armor.rod(steel, [0, -0.357, 0], [0, 0.357, 0], 0.141);
        armor.rod(power, [0, -0.201, 0], [0, 0.201, 0], 0.162);
        for (const sign of [-1, 1]) {
          armor.ring('#F48727', [0, sign * 0.229, 0], 0.17, 0.026).rotation.x = Math.PI / 2;
          armor.box('*#475855', [sign * 0.139, 0, 0.088], [0.042, 0.476, 0.091]);
        }
      }
      for (let j = 0; j < 4; j++) {
        const d = j % 2 ? 1 : -1;
        const top = j < 2;
        const shield = new THREE.Group();
        armor.pivot.add(shield);
        if (!i) {
          shield.position.set(d * 0.137, top ? 0.256 : -0.256, 0.048);
          shield.rotation.z = d * (top ? -0.548 : 0.548);
          armor.box(white, [0, 0, 0], [0.248, 0.081, 0.244], shield);
          armor.box('#FF711C', [0, 0, 0.129], [0.067, 0.085, 0.012], shield);
          armor.ball(steel, [d * 0.083, 0, 0.117], [0.023, 0.024, 0.021], shield);
        } else {
          shield.position.set(d * 0.094, top ? 0.289 : -0.289, 0);
          armor.box(white, [0, 0, 0], [0.176, 0.101, 0.294], shield);
          armor.box(steel, [0, 0, 0.148], [0.103, 0.037, 0.017], shield);
        }
        s.tl.to(shield.position, { x: d * 0.415, y: top ? 0.468 : -0.503, z: 0.31, duration: 0.243, ease: 'power1.out' }, hit);
        s.tl.to(shield.rotation, { z: d * (top ? 2.67 : -3.1), x: 1.738, duration: 0.25 }, hit);
        s.tl.to(shield.scale, { x: 0.03, y: 0.03, z: 0.03, duration: 0.158 }, hit + 0.103);
      }
      armor.pivot.rotation.set(-0.174, i ? -0.919 : 0.98, i ? 0.524 : -0.037);
      armor.show(i * 0.062, hit + 0.219, 0.144);
      s.tl.to(armor.pivot.rotation, { y: 0, x: 0, duration: 0.198, ease: 'power1.out' }, 0.012 + i * 0.08);
      s.tl.to(armor.pivot.position, { y: -0.301, z: -0.239, duration: 0.342, ease: 'power1.in' }, hit);
      s.tl.to(armor.pivot.rotation, { x: 0.962, z: i ? 1.168 : -0.418, duration: 0.316 }, hit);
      const mat = spriteMat(s, tex, { blend: 'add', opacity: 0 });
      const m = prop(s, new THREE.PlaneGeometry(0.551, 0.551), mat, p, box);
      m.quaternion.copy(s.fx.camera.quaternion);
      m.renderOrder = 31;
      const t = 0.02 + i * 0.08;
      s.tl.set(mat, { opacity: 1 }, t);
      s.tl.fromTo(m.scale, { x: 1.8, y: 1.8, z: 1 }, { x: 1, y: 1, z: 1, duration: 0.12, ease: 'power3.out', immediateRender: false }, t);
      s.at(t, () => s.fx.shockwave(p, { color: tag, radius: 0.32, duration: 0.25, facing: 'camera', intensity: 2 }));
      return { m, mat };
    });
    s.at(0.02, () => s.fx.sfx('synergy_link', { volume: 0.3, rate: 1.5 }));
    const shaftMat = solidMat(s, '#7A5A3A', { metal: 0.1, rough: 0.7 });
    const headMat = solidMat(s, '#B8C2CA', { metal: 0.9, rough: 0.25 });
    const fletchMat = solidMat(s, '#26A69A', { metal: 0.1, rough: 0.6 });
    const shots = [
      { from: s.p(s.fit(1.482, 1.061), -0.757, 1.144), t: 0.3 },
      { from: s.p(s.fit(-1.562, -1.118), -1.348, 1.184), t: 0.42 },
    ];
    shots.forEach(({ from, t }, i) => {
      const to = marks[i]!;
      const mk = markMeshes[i]!;
      const arrow = s.fx.add(new THREE.Group(), box);
      prop(s, new THREE.CylinderGeometry(0.008, 0.008, 0.42, 6), shaftMat, undefined, arrow);
      const head = prop(s, new THREE.ConeGeometry(0.022, 0.07, 4), headMat, undefined, arrow);
      head.position.y = 0.245;
      for (const ry of [0, Math.PI / 2]) {
        const f = prop(s, new THREE.PlaneGeometry(0.035, 0.08), fletchMat, undefined, arrow);
        f.position.y = -0.17;
        f.rotation.y = ry;
      }
      const k = s.fit(1.713, 1.462);
      arrow.scale.setScalar(k);
      const dir = to.clone().sub(from).normalize();
      arrow.quaternion.setFromUnitVectors(UP, dir);
      fly(s, arrow, {
        from,
        to: to.clone().addScaledVector(dir, -0.241 * k),
        t,
        dur: 0.14,
        ease: 'power1.in',
        onArrive: () => {
          s.fx.tween(mk.mat, { opacity: 0, duration: 0.12 });
          s.fx.tween(mk.m.scale, { x: 1.6, y: 1.6, duration: 0.12, ease: 'power2.out' });
          shards(s, to, { color: [s.c.primary, '#9AA6AE', '#26A69A'], count: 14, speed: [1.2, 3] });
          sparks(s, to, { count: 12, color: ['#FFE0A0', '#FFB84D'] });
          s.fx.light(to, { color: '#FFB84D', intensity: 3.5, duration: 0.2, distance: 3 });
          if (i === 0) s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.7 });
          s.fx.tween(arrow.rotation, { z: arrow.rotation.z + 0.081, duration: 0.04, yoyo: true, repeat: 3 });
        },
      });
    });
    s.drop(box, 0.84, 0.12);
  },

  // Dr. Eggman — his checkered wrecking ball swings in from the upper left at the slab until a blue blur streaks through and smashes it
  // beside the slab (never behind it): «I HATE THAT HEDGEHOG!».
  'dr-eggman': (s) => {
    const g = frame(s, s.fit(-0.49, -0.414), 1.409, -0.342);
    const ship = new THREE.Group();
    g.add(ship);
    const craft = parts(s, ship);
    const gunmetal = '*#566273';
    const saffron = '#F2A932';
    craft.ball(gunmetal, [0, 0.102, 0], [0.431, 0.201, 0.264]);
    craft.ball('#D62326', [0, 0.171, 0], [0.452, 0.106, 0.269]);
    craft.ring('*#C2C5D3', [0, 0.227, 0], 0.351, 0.027).rotation.x = Math.PI / 2;
    craft.box('#382F36', [0, 0.107, 0.246], [0.433, 0.073, 0.061]);
    for (let j = -2; j < 3; j++) craft.box(saffron, [0.081 * j, 0.107, 0.278], [0.046, 0.078, 0.01]).rotation.z = -0.318;
    craft.ball('#FFDDAC', [0, 0.317, 0.032], [0.127, 0.146, 0.098]);
    craft.ball('#DD674C', [0, 0.304, 0.173], [0.047, 0.044, 0.041]);
    for (const d of [-1, 1]) {
      craft.rod(gunmetal, [d * 0.279, 0.181, 0], [d * 0.306, 0.023, 0], 0.081, 0.098);
      const jet = craft.rod('+#B6EEFF', [d * 0.306, 0.029, 0], [d * 0.324, -0.187, 0], 0.063, 0.006);
      s.tl.to(jet.scale, { y: 1.49, duration: 0.058, ease: 'sine.inOut', repeat: 13, yoyo: true }, 0.022);
      craft.ball('#211927', [d * 0.048, 0.355, 0.121], [0.066, 0.041, 0.033]).rotation.z = d * 0.206;
      craft.ball('+#46C9FF', [d * 0.048, 0.356, 0.151], [0.051, 0.024, 0.021]);
      craft.cut('#994028', [d * 0.113, 0.269, 0.149], [[0, 0], [d * 0.217, 0.074], [d * 0.168, 0.031], [d * 0.239, 0.019], [d * 0.064, -0.057]], 0.026);
      craft.ball('#F6F0D8', [d * 0.241, 0.237, 0.195], [0.054, 0.051, 0.043]);
    }
    craft.ball('*#262833', [0, -0.049, 0.01], [0.104, 0.102, 0.111]);
    ship.rotation.z = 0.129;
    popIn(s, g, 0, 0.163, 1, 'power2.out');
    s.tl.to(ship.rotation, { z: -0.161, duration: 0.381, ease: 'sine.inOut' }, 0);
    const swing = new THREE.Group();
    g.add(swing);
    const L = s.fit(0.956, 0.904);
    const BR = s.fit(0.361, 0.291);
    const links = parts(s, swing);
    for (let j = 0; j < 8; j++) {
      const o = links.ring('*#BCC4D1', [0, -(j + 0.47) * (L - BR) / 8, 0], 0.04, 0.012);
      o.scale.y = 1.368;
      o.rotation.y = j % 2 ? 0.513 : -0.91;
    }
    const chain = links.rod('*#504753', [0, 0.057, 0], [0, -0.057, 0], 0.069);
    chain.position.y = -(L - BR);
    const ball = s.fx.add(
      new THREE.Mesh(checkerSphere(BR, 12, 8), [solidMat(s, '#1A1A1C', { metal: 0.5, rough: 0.35 }), solidMat(s, '#EEEEEE', { metal: 0.45, rough: 0.35 })]),
      swing,
    );
    ball.position.y = -L;
    ball.frustumCulled = false;
    // falls from the upper left; smashed at x ≈ −0.95, y ≈ 0.6 (clear of the slab's left edge, below the HUD band)
    const HIT = 0.38;
    swing.rotation.z = s.fit(-1.164, -0.986);
    s.tl.to(swing.rotation, { z: -0.51, duration: HIT, ease: 'sine.in' }, 0);
    s.tl.to(ball.rotation, { y: 3, duration: HIT, ease: 'none' }, 0);
    s.tl.to(swing.rotation, { z: 1.173, duration: 0.241, ease: 'power2.out' }, HIT);
    s.tl.to(swing.rotation, { z: 0.14, duration: 0.333, ease: 'sine.inOut' }, HIT + 0.241);
    s.tl.to(ship.rotation, { z: 0.567, duration: 0.102, ease: 'sine.out' }, HIT);
    s.tl.to(ship.rotation, { z: -0.01, duration: 0.297, ease: 'elastic.out(1,0.58)' }, HIT + 0.102);
    s.tl.to(g.position, { x: '+=0.472', y: '+=0.143', duration: 0.154, ease: 'power2.out' }, HIT);
    s.tl.to(g.position, { y: '-=0.289', duration: 0.374, ease: 'sine.inOut' }, HIT + 0.154);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.7 }));
    const v = new THREE.Vector3();
    s.at(HIT - 0.04, () => {
      ball.getWorldPosition(v);
      streaks(s, s.p(-2.3, 0.58, -0.3), s.right, { color: ['#2E7BFF', '#9CC4FF', '#FFFFFF'], count: 18, spread: [0.25, 0.06, 0.06], speed: [12, 18] });
      s.fx.slash(v, { color: '#3D8BFF', angle: 0.12, length: 1.4, width: 0.12, duration: 0.24, intensity: 4.5, facing: 'camera' });
    });
    s.at(HIT, () => {
      ball.getWorldPosition(v);
      ball.visible = false;
      // alpha-blended so the black half of the checker shows as well as the white
      burst(s, {
        count: 30,
        at: v,
        spread: 0.12,
        velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [1.5, 4] },
        life: [0.55, 0.95],
        size: [0.065, 0.12],
        color: ['#141416', '#F4F4F4'],
        gravity: 7,
        drag: 0.8,
        shape: 'shard',
        blend: 'alpha',
        spin: [-12, 12],
        intensity: [0.9, 1],
      });
      sparks(s, v, { color: ['#FFFFFF', '#FBC02D', '#9CC4FF'], count: 18 });
      glint(s, v, { color: '#CFE2FF', size: 0.5 });
      s.fx.light(v, { color: '#9CC4FF', intensity: 4, duration: 0.25, distance: 4 });
      s.fx.sfx('clash_crack', { volume: 0.4, rate: 1.15 });
    });
    s.drop(g, HIT + 0.464, 0.164);
    word(s, 'I HATE THAT HEDGEHOG!', { t: 0.44, where: 'below', w: 1.65, fill: '#FBC02D', stroke: '#B71C1C', skew: -0.12, hold: 0.42 });
  },

  // Fox McCloud — a swept-wing fighter screams over the slab doing a barrel roll with twin wingtip contrails; a blue hexagonal Reflector flares behind.
  'fox-mccloud': (s) => {
    const ship = s.fx.add(new THREE.Group());
    ship.quaternion.copy(s.fx.camera.quaternion);
    const roll = new THREE.Group();
    ship.add(roll);
    roll.scale.setScalar(1.86);
    const fins = parts(s, roll);
    for (const side of [-1, 1]) {
      fins.rod('*#1745A4', [-0.17, 0, side * 0.093], [0.09, 0, side * 0.127], 0.044, 0.008);
      fins.rod('*#4471C8', [-0.125, 0.02, side * 0.086], [-0.17, 0.12, side * 0.16], 0.026, 0.006);
      fins.ball('+#74BDF6', [-0.17, 0, side * 0.093], [0.038, 0.028, 0.028]);
    }
    const hull = solidMat(s, '#E3E8EE', { metal: 0.55, rough: 0.3 });
    const noseGeo = new THREE.ConeGeometry(0.05, 0.36, 6);
    noseGeo.rotateZ(-Math.PI / 2);
    prop(s, noseGeo, hull, undefined, roll);
    const wingMat = solidMat(s, '#C9D3DD', { metal: 0.6, rough: 0.3, emissive: '#1D4FB8', emissiveIntensity: 0.25 });
    for (const side of [1, -1]) {
      const geo = shapeGeo(
        [
          [0.1, 0],
          [-0.12, 0],
          [0.05, 0.3],
        ],
        0.012,
      );
      geo.rotateX(Math.PI / 2);
      const wing = prop(s, geo, wingMat, undefined, roll);
      wing.position.set(-0.02, 0, side * 0.16);
      wing.scale.z = side;
      wing.rotation.x = -side * 0.28;
    }
    const cockpit = prop(s, new THREE.SphereGeometry(0.04, 12, 8), solidMat(s, '#24456E', { metal: 0.3, rough: 0.1 }), undefined, roll);
    cockpit.position.set(0.04, 0.03, 0);
    cockpit.scale.set(1.6, 0.8, 0.9);
    const engine = prop(s, new THREE.SphereGeometry(0.035, 10, 8), glowMat(s, '#7FD1FF', { intensity: 3 }).material, undefined, roll);
    engine.position.x = -0.19;
    fly(s, ship, { from: s.p(s.fit(-2.1, -1.736), 0.86, -0.1), to: s.p(s.fit(2.2, 1.801), 1.22, 0.25), dur: 0.46, arc: 0.05, ease: 'none' });
    roll.rotation.x = 0.54;
    s.tl.to(roll.rotation, { x: s.ctx.sm.rig.calm ? 1.07 : TAU + 0.74, duration: 0.37, ease: 'power1.inOut' }, 0.04);
    const stops: ((fade?: number) => void)[] = [];
    s.at(0, () => {
      for (const z of [0.31, -0.31]) stops.push(s.fx.trail(roll, { color: '#EAF6FF', width: 0.018, length: 18, intensity: 1.3, offset: [0.04, 0.05, z] }));
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.2 });
    });
    s.at(0.46, () => stops.forEach((f) => f(0.25)));
    s.drop(ship, 0.47, 0.04);
    word(s, 'DO A BARREL ROLL!', { t: 0.22, where: 'below', w: 1.55, fill: '#FFFFFF', stroke: '#F57C00', skew: -0.14, hold: 0.4 });
    emblem(
      s,
      (c, w, h) => {
        const cx = w / 2;
        const cy = h / 2;
        poly(c, ngonPts(cx, cy, w * 0.43, 6, 0), { fill: 'rgba(79,195,247,0.16)' });
        glow(c, '#4FC3F7', 20, () => poly(c, ngonPts(cx, cy, w * 0.44, 6, 0), { stroke: '#B8ECFF', lineWidth: 8 }));
        glow(c, '#4FC3F7', 10, () => poly(c, ngonPts(cx, cy, w * 0.3, 6, 0), { stroke: 'rgba(184,236,255,0.6)', lineWidth: 3 }));
      },
      { t: 0.5, where: 'behind', w: 2.5, blend: 'add', hold: 0.22, spin: 1.4, pop: 0.12 },
    );
    s.at(0.5, () => s.fx.sfx('synergy_link', { volume: 0.35, rate: 1.3 }));
  },

  // Mega Man — the Mega Buster charges beside the slab (rings collapsing, colour cycling) and looses a fat charged shot along the pedestal.
  'mega-man': (s) => {
    const muzzle = s.p(s.fit(-0.787, -0.711), -0.653, 0.159);
    const m = miniature(s, muzzle);
    const buster = new THREE.Group();
    m.pivot.add(buster);
    const blue = '*#195AD1';
    const cyan = '#5DC6F8';
    m.rod(cyan, [0, -0.874, 0], [0, -0.517, 0], 0.126, 0.134, buster);
    m.ball(blue, [0, -0.426, 0], [0.238, 0.237, 0.232], buster);
    m.rod(blue, [0, -0.465, 0], [0, -0.13, 0], 0.23, 0.247, buster);
    m.rod('#202751', [0, -0.13, 0], [0, -0.032, 0], 0.221, 0.217, buster);
    m.rod('#E63934', [0, -0.056, 0], [0, -0.017, 0], 0.141, 0.132, buster);
    m.ring(cyan, [0, -0.054, 0], 0.206, 0.028, buster).rotation.x = Math.PI / 2;
    m.box('#07275B', [0, -0.314, 0.23], [0.139, 0.367, 0.021], buster);
    buster.rotation.set(0.578, 0.072, s.fit(-2.154, -2.431), 'ZXY');
    m.carrier.scale.setScalar(s.fit(1.047, 0.841));
    m.show(0, 0.682, 0.096);
    for (let j = 0; j < 4; j++) {
      const meter = m.box('+#FFE26A', [0, -0.443 + j * 0.081, 0.247], [0.091, 0.054, 0.013], buster);
      meter.visible = false;
      s.tl.set(meter, { visible: true }, j * 0.085 + 0.023);
      s.tl.set(meter, { visible: false }, 0.386 + j * 0.023);
      const cover = new THREE.Group();
      buster.add(cover);
      cover.rotation.y = Math.PI * 0.5 * j;
      const petal = m.box(blue, [0.166, -0.129, 0], [0.083, 0.095, 0.192], cover);
      const slit = m.box('+#50DBFA', [0.209, -0.128, 0], [0.011, 0.021, 0.152], cover);
      s.tl.to([petal.position, slit.position], { x: '+=0.092', duration: 0.157, ease: 'power1.inOut' }, 0.169 + j * 0.012);
      s.tl.to([petal.position, slit.position], { x: '-=0.092', duration: 0.172, ease: 'sine.inOut' }, 0.493);
    }
    s.tl.to(buster.position, { x: -0.12, y: 0.153, duration: 0.067, ease: 'power2.out' }, 0.381);
    s.tl.to(buster.position, { x: 0, y: 0, duration: 0.229, ease: 'sine.inOut' }, 0.448);
    s.tl.to(buster.rotation, { z: -2.748, duration: 0.29, ease: 'power2.inOut' }, 0.417);
    const cycle = ['#81D4FA', '#FFF59D', '#B9F6CA', '#FFFFFF'] as const;
    const core = glowMat(s, cycle[0], { intensity: 2.6 });
    const orb = prop(s, new THREE.SphereGeometry(0.11, 16, 12), core.material, muzzle);
    orb.scale.setScalar(0.15);
    s.tl.to(orb.scale, { x: 1, y: 1, z: 1, duration: 0.34, ease: 'power1.in' }, 0);
    for (let i = 0; i < 4; i++)
      s.at(i * 0.085, () => {
        const col = cycle[i % 4]!;
        burst(s, {
          count: 14,
          at: muzzle,
          ring: { radius: [0.3, 0.36], axis: 'z' },
          velocity: { radial: [-3, -2.4] },
          life: [0.1, 0.13],
          size: [0.018, 0.032],
          color: col,
          drag: 0,
          shape: 'dot',
          intensity: 2.6,
        });
        core.color.value.set(col);
      });
    s.tl.to(core.intensity, { value: 4, duration: 0.04, yoyo: true, repeat: 7, ease: 'none' }, 0);
    s.at(0, () => s.fx.sfx('mythic_charge', { volume: 0.3, rate: 1.6 }));
    const shot = s.fx.add(new THREE.Group());
    shot.quaternion.copy(s.fx.camera.quaternion);
    const o1 = prop(s, new THREE.SphereGeometry(0.13, 16, 12), glowMat(s, '#FFF176', { intensity: 2.4, fresnel: true }).material, undefined, shot);
    o1.scale.set(1.9, 1, 1);
    const o2 = prop(s, new THREE.SphereGeometry(0.07, 12, 8), glowMat(s, '#FFFFFF', { intensity: 3 }).material, undefined, shot);
    o2.scale.set(1.7, 1, 1);
    fly(s, shot, { from: muzzle, to: s.p(2.417, -0.867, 0.134), t: 0.38, dur: 0.24, ease: 'power1.in', trail: { color: '#FFF59D', width: 0.14, length: 10, intensity: 1.8 } });
    s.at(0.38, () => {
      orb.visible = false;
      glint(s, muzzle, { color: '#FFFDE7', size: 0.55 });
      burst(s, {
        count: 10,
        at: muzzle,
        velocity: { dir: [-1, 0.4, 0.3], cone: 1.0, speed: [1, 2.5] },
        life: [0.2, 0.35],
        size: [0.035, 0.05],
        color: ['#81D4FA', '#FFFFFF'],
        shape: 'square',
        gravity: 3,
        drag: 1.5,
        intensity: 2.2,
      });
      s.fx.light(muzzle, { color: '#FFF59D', intensity: 2.931, duration: 0.2, distance: 3 });
      s.fx.shake(0.08);
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.35 });
    });
    s.drop(orb, 0.4, 0.02);
    s.drop(shot, 0.62, 0.04);
  },

  // Din Djarin — a gauntlet volley of Whistling Birds arcs out around the slab and pops in a ring of tiny blasts; beskar glints: «Questa è la Via.»
  'din-djarin': (s) => {
    const origin = s.p(-s.fit(1.083, 0.891), -0.152, 0.156);
    const gauntlet = miniature(s, origin);
    const metal = '*#A6B4BF';
    const steel = '*#495663';
    gauntlet.rod(steel, [0, -0.56, 0], [0, 0.212, 0], 0.217, 0.166);
    gauntlet.rod(metal, [0, -0.513, 0], [0, -0.166, 0], 0.223, 0.204);
    for (const y of [-0.5, -0.411, -0.273]) gauntlet.ring(steel, [0, y, 0], 0.208, 0.018).rotation.x = Math.PI / 2;
    gauntlet.box(steel, [0, -0.179, 0.188], [0.176, 0.481, 0.107]);
    gauntlet.rod(metal, [0, -0.113, 0.161], [0, 0.216, 0.197], 0.151, 0.168);
    gauntlet.ring(steel, [0, 0.223, 0.2], 0.163, 0.014).rotation.x = Math.PI / 2;
    gauntlet.pivot.rotation.set(0.473, 0.178, 0.127);
    gauntlet.carrier.scale.setScalar(s.fit(1.161, 1));
    for (const sign of [-1, 1]) {
      gauntlet.box('*#C3CDD3', [sign * 0.131, -0.164, 0.174], [0.053, 0.519, 0.081]);
      for (let j = 0; j < 5; j++) gauntlet.box(j % 2 ? '#280F18' : '+#FC3831', [sign * 0.048, -0.362 + j * 0.041, 0.243], [0.041, 0.022, 0.009]);
    }
    glint(s, origin, { color: '#E8EEF2', size: 0.3 });
    const box = s.fx.add(new THREE.Group());
    [168, 130, 94, 58, 22, -14].forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const tgt = s.p(Math.cos(a) * s.fit(1.428, 1.089), Math.sin(a) * 1.12 + 0.12, -0.3);
      const x = Math.cos(i * TAU / 6) * 0.103, z = 0.199 + Math.sin(i * TAU / 6) * 0.1;
      const port = gauntlet.rod('#181F31', [x, 0.198, z], [x, 0.235, z], 0.042);
      const start = port.getWorldPosition(new THREE.Vector3());
      const pin = gauntlet.rod('*#B68D53', [x, 0.235, z], [x, 0.328, z], 0.026, 0.004);
      const at = 0.067 + 0.035 * i;
      s.tl.set(pin, { visible: false }, at);
      s.at(at, () => sparks(s, start, { count: 4, color: ['#FFD593', '#EEEBE8'], speed: [0.64, 1.27] }));
      const dart = prop(s, new THREE.SphereGeometry(0.024, 8, 6), glowMat(s, '#FFE6B0', { intensity: 3 }).material, undefined, box);
      fly(s, dart, {
        from: start,
        to: tgt,
        t: at,
        dur: 0.24,
        arc: 0.28,
        ease: 'power1.in',
        trail: { color: '#FFB060', width: 0.024, length: 10, intensity: 1.4 },
        onArrive: () => {
          dart.visible = false;
          sparks(s, tgt, { count: 10, color: ['#FFE6B0', '#FF9A3C', '#FFFFFF'], speed: [1.5, 3.5], gravity: 3 });
          smoke(s, tgt, { count: 2, size: [0.08, 0.14], opacity: [0.25, 0.4] });
          if (i === 2) s.fx.light(tgt, { color: '#FFB060', intensity: 3, duration: 0.25, distance: 4 });
        },
      });
    });
    gauntlet.show(0, 0.691, 0.071);
    s.tl.to(gauntlet.pivot.rotation, { x: -0.11, z: -0.299, y: -0.644, duration: 0.39, ease: 'power1.inOut' }, 0.264);
    // Hover cradle. The shell closes as the volley passes and opens again
    // when the loose silver knob comes back down.
    const cradle = miniature(s, s.p(s.fit(1.131, 0.929), -0.314, -0.122));
    const cream = '#D6C9B8';
    const dome = new THREE.SphereGeometry(0.324, 28, 12, 0, TAU, 0, Math.PI / 2);
    const bottom = cradle.part(dome, cream, [0, 0, 0]);
    bottom.rotation.x = Math.PI;
    bottom.scale.set(1.189, 0.866, 0.928);
    const lid = cradle.part(dome, '*#9EACB8', [0, 0, 0]);
    lid.scale.set(1.158, 0.844, 0.931);
    lid.rotation.x = -1.353;
    cradle.ball('#493834', [0, 0.001, 0], [0.356, 0.041, 0.259]);
    const rim = cradle.ring('*#80766A', [0, 0, 0], 0.328, 0.024);
    rim.rotation.x = Math.PI / 2;
    rim.scale.set(1.151, 0.956, 1);
    for (const d of [-1, 1]) {
      cradle.rod(steel, [d * 0.36, 0, 0], [d * 0.416, 0, 0], 0.082);
      cradle.rod('#BE5722', [d * 0.416, 0, 0], [d * 0.429, 0, 0], 0.059);
      cradle.box('#C5693E', [d * 0.186, -0.089, 0.241], [0.042, 0.141, 0.019]).rotation.y = d * 0.489;
    }
    const bead = cradle.ball('*#D6E6EB', [0.024, -0.021, 0.108], [0.075, 0.075, 0.075]);
    cradle.carrier.scale.setScalar(s.fit(1.063, 0.878));
    cradle.show(0.088, 0.932, 0.168);
    cradle.pivot.rotation.set(0.21, -0.501, 0.094);
    s.tl.to(lid.rotation, { x: -0.019, duration: 0.133, ease: 'power1.in' }, 0.134);
    s.tl.to(lid.rotation, { x: -1.749, duration: 0.229, ease: 'power2.out' }, 0.483);
    s.tl.to(cradle.pivot.position, { y: 0.287, duration: 0.395, ease: 'sine.inOut', repeat: 1, yoyo: true }, 0.16);
    s.tl.to(cradle.pivot.rotation, { z: -0.194, y: 0.219, duration: 0.473, ease: 'sine.inOut' }, 0.322);
    s.tl.to(bead.position, { y: 0.562, duration: 0.185, ease: 'power1.out', repeat: 1, yoyo: true }, 0.569);
    s.at(0.744, () => glint(s, bead.getWorldPosition(new THREE.Vector3()), { size: 0.191, color: '#FBEDBD' }));
    s.at(0.067, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 2.1 }));
    s.at(0.307, () => s.fx.sfx('vfx_impact', { volume: 0.3, rate: 1.6 }));
    s.drop(box, 0.539, 0.05);
    word(s, 'QUESTA È LA VIA.', { t: 0.4, where: 'below', w: 1.55, font: 'serif', fill: '#E4E9EC', stroke: '#1C2329', halo: '#90A4AE', hold: 0.45 });
    s.at(0.48, () => glint(s, s.onSlab(0.46, 0.76), { color: '#F4F8FF', size: 0.45 }));
  },

  // Doctor Octopus — four ribbed mechanical tentacles uncoil from behind the slab to its corners, snap their pincers with red lights flaring, and recoil.
  'doctor-octopus': (s) => {
    const metal = solidMat(s, '#8C959C', { metal: 0.9, rough: 0.28 });
    const clawMat = solidMat(s, '#5A6168', { metal: 0.9, rough: 0.3 });
    const red = glowMat(s, '#FF3B30', { intensity: 2.4 });
    const box = s.fx.add(new THREE.Group());
    const TUB = 44;
    const RAD = 8;
    const tmp = new THREE.Vector3();
    const tan = new THREE.Vector3();
    const claws: THREE.Group[] = [];
    (
      [
        [-1, 1],
        [1, 1],
        [-1, -1],
        [1, -1],
      ] as const
    ).forEach(([sx, sy], i) => {
      const curve = new THREE.CubicBezierCurve3(
        s.p(sx * 0.22, sy * 0.2 - 0.05, -0.32),
        s.p(sx * 0.95, sy * 0.3 - 0.1, -0.6),
        s.p(sx * s.fit(1.15, 1.034), sy * 1.05 + 0.1, -0.15),
        s.p(sx * s.fit(1.38, 1.063), sy * 0.8 + 0.08, 0.12),
      );
      const geo = ribTube(curve, TUB, RAD, 0.056);
      const cable = prop(s, geo, metal, undefined, box);
      cable.visible = false;
      const claw = s.fx.add(new THREE.Group(), box);
      // Separate fingers pivot around the collar. The tube and its socket share
      // the same end parameter, including during retraction.
      const grip = parts(s, claw);
      grip.part(new THREE.CylinderGeometry(0.071, 0.051, 0.085, 10), clawMat, [0, 0.026, 0]);
      const ring = prop(s, new THREE.TorusGeometry(0.066, 0.014, 6, 18), red.material, undefined, claw);
      ring.position.y = 0.068;
      ring.rotation.x = Math.PI / 2;
      grip.ball('+#FF4918', [0, 0.077, 0], [0.04, 0.041, 0.04]);
      for (let j = 0; j < 3; j++) {
        const collar = new THREE.Group();
        collar.rotation.y = j * TAU / 3 + i * 0.49;
        claw.add(collar);
        const finger = new THREE.Group();
        finger.position.set(0.061, 0.059, 0);
        collar.add(finger);
        grip.rod('*#B6A694', [0, 0, 0], [0.036, 0.12, 0], 0.027, 0.021, finger);
        grip.rod('*#D6C9B7', [0.036, 0.12, 0], [-0.06, 0.193, 0], 0.025, 0.002, finger);
        grip.rod('*#725231', [0.036, 0.12, -0.024], [0.036, 0.12, 0.024], 0.028, 0.028, finger);
        const snap = 0.34 + i * 0.02;
        s.tl.to(finger.rotation, { z: -0.66, duration: 0.16, ease: 'power2.out' }, snap - 0.2);
        s.tl.to(finger.rotation, { z: 0, duration: 0.052, ease: 'power3.in' }, snap - 0.052);
        s.tl.to(finger.rotation, { z: -0.23, duration: 0.16, ease: 'sine.inOut' }, snap + 0.08);
      }
      claw.scale.setScalar(0.001);
      claws.push(claw);
      const st = { u: 0 };
      const upd = (): void => {
        const u = Math.min(1, Math.max(0.001, st.u));
        const segments = Math.floor(u * TUB);
        cable.visible = segments > 0;
        geo.setDrawRange(0, segments * RAD * 6);
        curve.getPointAt(u, tmp);
        curve.getTangentAt(u, tan);
        claw.position.copy(tmp);
        claw.quaternion.setFromUnitVectors(UP, tan);
      };
      upd();
      const t0 = i * 0.035;
      s.tl.to(claw.scale, { x: 1, y: 1, z: 1, duration: 0.1 }, t0);
      s.tl.to(st, { u: 1, duration: 0.28, ease: 'power3.out', onUpdate: upd }, t0);
      s.tl.to(
        claw.scale,
        {
          keyframes: [
            { x: 1.4, y: 0.8, z: 1.4, duration: 0.05 },
            { x: 0.85, y: 1.15, z: 0.85, duration: 0.06 },
            { x: 1, y: 1, z: 1, duration: 0.08 },
          ],
        },
        0.34 + i * 0.02,
      );
      s.tl.to(st, { u: 0, duration: 0.2, ease: 'power2.in', onUpdate: upd }, 0.62 + i * 0.02);
    });
    s.at(0.34, () => {
      for (const c of claws) sparks(s, c.position, { count: 8, color: ['#FFF3C0', '#FBC02D'], speed: [1.2, 3] });
      s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.45 });
    });
    s.tl.to(red.intensity, { value: 6, duration: 0.05, yoyo: true, repeat: 1 }, 0.34);
    s.at(0, () => s.fx.sfx('ui_swap', { volume: 0.4, rate: 0.75 }));
    s.drop(box, 0.84, 0.06);
  },

  // Lex Luthor — a lead box pops open on the pedestal, a cluster of green kryptonite rises in its glow and a radiation pulse rolls out.
  'lex-luthor': (s) => {
    const g = floorFrame(s);
    const kg = '#7CFF6B';
    const box = new THREE.Group();
    box.position.set(s.fit(0.926, 0.861), 0.003, 0.216);
    box.rotation.y = -0.264;
    g.add(box);
    const lead = solidMat(s, '#50555C', { metal: 0.7, rough: 0.55 });
    const baseGeo = new THREE.BoxGeometry(0.26, 0.15, 0.2);
    baseGeo.translate(0, 0.075, 0);
    prop(s, baseGeo, lead, undefined, box);
    const hinge = new THREE.Group();
    hinge.position.set(0, 0.15, -0.1);
    box.add(hinge);
    const lid = prop(s, new THREE.BoxGeometry(0.27, 0.03, 0.21), lead, undefined, hinge);
    lid.position.set(0, 0.015, 0.105);
    const vault = parts(s, box);
    const alloy = '*#8B949E';
    const violet = '#4D225C';
    for (const d of [-1, 1]) {
      vault.box(violet, [d * 0.078, 0.08, 0.102], [0.026, 0.153, 0.012]);
      vault.box(alloy, [d * 0.123, 0.074, 0.096], [0.015, 0.136, 0.026]);
      vault.box(alloy, [d * 0.118, 0.011, 0.102], [0.02, 0.041, 0.211], hinge);
      vault.rod(alloy, [d * 0.041, 0.156, -0.103], [d * 0.095, 0.156, -0.103], 0.011);
      const latch = vault.box(alloy, [d * 0.077, 0.148, 0.118], [0.034, 0.055, 0.013]);
      s.tl.to(latch.position, { y: 0.093, duration: 0.063, ease: 'power2.in' }, 0.088);
      for (let j = 0; j < 3; j++) vault.box('#161824', [0.131 * d, 0.092 - j * 0.023, 0.029], [0.009, 0.009, 0.071]);
    }
    vault.box('#1C1A28', [0, 0.079, 0.106], [0.116, 0.063, 0.009]);
    vault.print((c, w, h) => text(c, 'LEX', { x: w / 2, y: h / 2, size: h, fill: '#DDE8DD', weight: 900, font: 'display' }), [0, 0.079, 0.112], 0.103, 0.051);
    vault.box('#222132', [0, -0.004, 0.109], [0.186, 0.008, 0.154], hinge);
    const inner = glowMat(s, kg, { intensity: 1.314, opacity: 0 });
    const mouth = prop(s, new THREE.PlaneGeometry(0.22, 0.16), inner.material, undefined, box);
    mouth.rotation.x = -Math.PI / 2;
    mouth.position.y = 0.152;
    const crys = glowMat(s, kg, { intensity: 1.783 });
    const crystals = (
      [
        [-0.05, 0.0, 0.2],
        [0.045, 0.03, -0.25],
        [0.0, -0.04, 0.05],
      ] as const
    ).map(([x, z, tilt]) => {
      const m = new THREE.Group();
      box.add(m);
      const hull = new THREE.LatheGeometry([
        new THREE.Vector2(0, -0.056), new THREE.Vector2(0.039, -0.027),
        new THREE.Vector2(0.046, 0.013), new THREE.Vector2(0, 0.079),
      ], 5);
      const jewel = solidMat(s, '#0B9A5E', { metal: 0.55, rough: 0.132, emissive: '#25B425', emissiveIntensity: 0.3 });
      prop(s, hull, jewel, undefined, m);
      for (let j = 0; j < 5; j++) {
        const a = j * TAU / 5;
        vault.rod('+#B6FD55', [Math.sin(a) * 0.046, 0.013, Math.cos(a) * 0.046], [0, 0.079, 0], 0.003, 0.001, m);
      }
      prop(s, new THREE.OctahedronGeometry(0.013), crys.material, [0, 0.074, 0], m);
      s.tl.to(m.rotation, { y: 1.743 + x * 18, duration: 0.73, ease: 'sine.inOut' }, 0.165);
      m.scale.set(0.72, 1.716, 0.72);
      m.position.set(x, 0.06, z);
      m.rotation.z = tilt;
      return m;
    });
    popIn(s, box, 0, 0.14, s.fit(2.952, 2.437), 'back.out(2)');
    s.tl.to(hinge.rotation, { x: -1.95, duration: 0.2, ease: 'back.out(1.6)' }, 0.14);
    s.tl.to(inner.opacity, { value: 1, duration: 0.1 }, 0.16);
    crystals.forEach((m, i) => s.tl.to(m.position, { y: 0.29 + i * 0.039, duration: 0.26, ease: 'power3.out' }, 0.18 + i * 0.03));
    s.at(0.14, () => s.fx.sfx('ui_reroll', { volume: 0.35, rate: 0.8 }));
    s.at(0.2, () => {
      const p = wp(box, 0, 0.3, 0);
      s.fx.light(p, { color: kg, intensity: 1.372, duration: 0.6, distance: 4, attack: 0.1 });
      motes(s, p, { color: [kg, '#D8FFD0'], count: 20, spread: 0.12, speed: [0.3, 1], gravity: -0.6 });
    });
    s.at(0.42, () => {
      const p = wp(box, 0, 0.3, 0);
      s.fx.shockwave(wp(box, 0, 0.02, 0), { color: kg, radius: 1.0, duration: 0.38, facing: 'y', intensity: 2.4 });
      s.fx.shock(p, { strength: 0.012, radius: 0.35, duration: 0.4 });
      sparks(s, p, { count: 16, color: [kg, '#FFFFFF'], speed: [1.2, 3] });
      s.fx.sfx('mythic_glass', { volume: 0.3, rate: 0.75 });
    });
    s.tl.to(crys.intensity, { value: 3, duration: 0.06, yoyo: true, repeat: 1 }, 0.42);
    s.drop(g, 0.9, 0.14);
  },

  // T-800 — red machine-vision HUD lines type out the verdict, then a steel thumbs-up sinks slowly into a pool of molten metal on the pedestal.
  't-800': (s) => {
    const hud = frame(s, -2.4, 0.78, 0.15);
    hudLines(s, hud, ['ANALISI SOGGETTO...', 'MINACCIA: NEUTRALIZZATA', "RISPOSTA: I'LL BE BACK."], {
      w: 1.6,
      lineH: 0.15,
      fill: '#FFECEA',
      halo: '#FF2A1A',
      bg: 'rgba(190,20,20,0.35)',
      times: [0, 0.09, 0.2],
    });
    s.at(0, () => s.fx.sfx('stat_tick', { volume: 0.35, rate: 1.4 }));
    const g = floorFrame(s);
    const PX = 0.8;
    const PZ = 0.3;
    const pool = prop(s, new THREE.CircleGeometry(0.26, 36), glowMat(s, '#FF7A1A', { intensity: 1.3 }).material, undefined, g);
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(PX, 0.004, PZ);
    pool.scale.setScalar(0.001);
    s.tl.to(pool.scale, { x: 1, y: 1, z: 1, duration: 0.14, ease: 'power2.out' }, 0.36);
    // Articulate the steel fingers in sequence. The wrist stays aligned
    // with the normal of the pool as the final joint disappears.
    const wrist = new THREE.Group();
    g.add(wrist);
    wrist.position.set(PX, 0.297, PZ);
    const arm = makeHand(s, wrist, '*#ACBFCF');
    const m = parts(s, wrist);
    const alloy = '*#E4EAF4';
    const black = '*#34363D';
    const knuckles = arm.root;
    knuckles.rotation.set(-0.19, 0.313, -1.396, 'ZXY');
    knuckles.position.set(0.048, 0.214, 0);
    for (const [j, finger] of [...arm.fingers, arm.thumb].entries()) {
      for (const joint of finger.joints) {
        m.rod(black, [-0.037, 0, 0], [0.037, 0, 0], 0.022, 0.022, joint);
        for (const d of [-1, 1]) m.ball(alloy, [d * 0.034, 0, 0], [0.011, 0.016, 0.017], joint);
        m.rod('*#4B4F59', [0, 0.011, 0.028], [0, j === 4 ? 0.074 : 0.054, 0.028], 0.009, 0.006, joint);
      }
    }
    m.rod(black, [-0.053, -0.351, 0], [-0.053, 0.215, 0], 0.136, 0.086);
    m.ball('*#8596AB', [-0.046, 0.149, 0], [0.126, 0.104, 0.113]);
    for (let j = 0; j < 5; j++) m.ring(alloy, [-0.057, 0.031 - 0.064 * j, 0], 0.096 + j * 0.009, 0.016).rotation.x = Math.PI / 2;
    for (const d of [-1, 1]) {
      m.rod(alloy, [-0.059 + d * 0.109, -0.362, 0.064], [-0.05 + d * 0.064, 0.109, 0.099], 0.029, 0.026);
      m.rod('*#59311B', [-0.056 + d * 0.111, -0.369, 0.068], [-0.06 + d * 0.103, -0.052, 0.075], 0.041);
    }
    const salute = { f: 0 };
    const close = () => {
      const t = salute.f;
      const clamp = (n: number) => THREE.MathUtils.clamp(n, 0.167, 1);
      arm.pose([clamp(t), clamp(t + 0.077), clamp(t + 0.153), clamp(t + 0.232)], 0.014);
      arm.thumb.base.rotation.set(0.39 - t * 0.268, 0.163, 0.572 + 0.987 * t, 'YXZ');
      arm.thumb.joints[1]!.rotation.x = 0.43 * (1 - t);
    };
    close();
    popIn(s, wrist, 0.14, 0.157, s.fit(1.829, 1.516), 'power2.out');
    s.tl.to(salute, { f: 1, duration: 0.215, ease: 'power2.out', onUpdate: close }, 0.213);
    s.tl.to(wrist.rotation, { y: -0.864, duration: 0.33, ease: 'sine.inOut' }, 0.287);
    s.tl.to(wrist.position, { y: -1.081, duration: 0.52, ease: 'power1.in' }, 0.453);
    for (let j = 0; j < 3; j++) {
      const rim = m.ring('+#FC8622', [PX, 0.016, PZ], 0.258, 0.017, g);
      rim.rotation.x = Math.PI / 2;
      popIn(s, rim, 0.353 + 0.187 * j, 0.237, 1.174, 'sine.out');
      s.tl.to(rim.scale, { z: 0.001, x: 0.004, y: 0.004, duration: 0.103 }, 0.599 + j * 0.181);
    }
    s.at(0.38, () => {
      const p = wp(g, PX, 0.03, PZ);
      s.fx.light(wp(g, PX, 0.25, PZ + 0.2), { color: '#FF7A1A', intensity: 1.5, duration: 0.6, distance: 3, attack: 0.1 });
      embers(s, p, { color: ['#FFB060', '#FF6A1A'], count: 14, spread: 0.18 });
      s.fx.sfx('vfx_flame', { volume: 0.3, rate: 0.7 });
    });
    s.at(0.62, () => {
      const p = wp(g, PX, 0.03, PZ);
      embers(s, p, { color: ['#FFB060', '#FF6A1A'], count: 10, spread: 0.15 });
      smoke(s, p, { count: 5, size: [0.12, 0.22], opacity: [0.2, 0.32] });
    });
    s.drop(hud, 0.88, 0.15);
    s.drop(g, 0.98, 0.16);
  },

  // Vision — the Mind Stone kindles above the slab and fires a golden beam; then magenta and green density echoes phase out through the slab sideways.
  vision: (s) => {
    const gold = '#FFD54F';
    const gemAt = s.p(0, 1.154, 0.128);
    // The two hems pull apart with the density echoes. Each copper path
    // is printed into the cloth and deforms with the folds.
    for (const d of [-1, 1]) {
      const cloak = frame(s, 0.149 * d, 0.722, -0.591);
      const width = s.fit(1.37, 1.043);
      const draped = drape(s.ctx, s.tl, 0, 111, width, 1.575, (c, w, h) => {
        const sheen = c.createLinearGradient(0, 0, 0, h);
        sheen.addColorStop(0, '#EDD579');
        sheen.addColorStop(0.526, '#B89A38');
        sheen.addColorStop(1, '#774A29');
        c.fillStyle = sheen;
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#FBD971';
        c.lineWidth = 3;
        for (let j = 0; j < 5; j++) {
          const x = w * (0.036 + j * 0.069);
          const y = h * (0.411 + j * 0.033);
          for (const side of [-1, 1]) {
            c.save();
            if (side < 0) { c.translate(w, 0); c.scale(-1, 1); }
            c.beginPath();
            c.moveTo(x, h);
            c.lineTo(x, y);
            c.lineTo(x + w * 0.133, y - w * 0.156);
            c.lineTo(x + w * 0.133, 0);
            c.stroke();
            c.restore();
          }
        }
        c.fillStyle = '#F5DC84';
        c.fillRect(0, h * 0.954, w, h * 0.022);
        c.fillStyle = '#814139';
        c.fillRect(0, h * 0.934, w, h * 0.009);
      }, d * 0.767, 0.539);
      cloak.add(draped);
      const to = s.p(d * s.fit(0.464, 0.308), 0.715, -0.648);
      popIn(s, cloak, 0.177, 0.256);
      s.tl.to(cloak.position, { x: to.x, y: to.y, z: to.z, duration: 0.238, ease: 'power1.inOut' }, 0.249);
      s.tl.to(draped.rotation, { z: d * 0.591, duration: 0.41, ease: 'power2.out' }, 0.207);
      s.tl.to(draped.scale, { x: 0.483, y: 0.621, duration: 0.239, ease: 'power1.in' }, 0.699);
      s.drop(cloak, 0.74, 0.247);
    }
    const gg = s.fx.add(new THREE.Group());
    gg.position.copy(gemAt);
    gg.quaternion.copy(s.fx.camera.quaternion);
    const lattice = parts(s, gg);
    const amber = '*#E9A42B';
    const mint = '*#3F9783';
    const ruby = '*#932558';
    const setting = lattice.ring(amber, [0, 0, -0.027], 0.165, 0.022);
    setting.scale.set(0.861, 1.12, 1);
    for (const d of [-1, 1]) {
      const brow = new THREE.Group();
      brow.scale.x = d;
      gg.add(brow);
      lattice.cut(ruby, [0.287, 0.013, -0.064], [[0.071, 0.168], [0.284, 0.101], [0.541, 0.126], [0.212, -0.142], [0.091, -0.13], [0.143, 0.013]], 0.071, brow);
      lattice.cut(mint, [0.417, -0.033, -0.01], [[0.159, -0.097], [0.497, 0.064], [0.677, 0.039], [0.279, -0.135]], 0.036, brow);
      lattice.rod(amber, [0.163, -0.074, 0.026], [0.473, 0.083, 0.025], 0.018, 0.006, brow);
      s.tl.to(brow.position, { x: d * 0.142, y: -0.029, duration: 0.229, ease: 'power1.out' }, 0.249);
      s.tl.to(brow.rotation, { z: d * 0.339, duration: 0.213, ease: 'power1.inOut' }, 0.266);
    }
    const cut = lattice.part(new THREE.OctahedronGeometry(0.158), amber, [0, 0, 0]);
    cut.scale.set(0.9, 1.34, 0.716);
    s.tl.to(cut.rotation, { y: 3.742, duration: 0.692, ease: 'power1.inOut' }, 0);
    const gem = prop(s, new THREE.OctahedronGeometry(0.075), glowMat(s, gold, { intensity: 3.2 }).material, undefined, gg);
    gem.scale.set(0.913, 1.254, 0.446);
    gem.position.z = 0.107;
    popIn(s, gg, 0, 0.12, 1, 'back.out(2.4)');
    s.tl.to(gem.rotation, { y: 2.4, duration: 0.6, ease: 'power1.out' }, 0);
    glint(s, gemAt, { color: '#FFF8E1', size: 0.45 });
    s.at(0.12, () => {
      s.fx.beam(gemAt, s.p(-2.4, 2.1, 0.3), { color: '#FFE082', width: 0.06, duration: 0.26, intensity: 4.5, attack: 0.03 });
      s.fx.light(gemAt, { color: gold, intensity: 4, duration: 0.3, distance: 4 });
      motes(s, gemAt, { color: [gold, '#FFFFFF'], count: 14, spread: 0.1, speed: [0.4, 1.2] });
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.55 });
    });
    s.at(0.3, () => {
      for (const [col, sx] of [
        ['#E040A0', -1],
        ['#4CAF50', 1],
      ] as const) {
        const gh = s.fx.ghost(s.ctx.slab, { color: col, opacity: 0.55, intensity: 1.7, portrait: 0.3, duration: 0.5 });
        const to = gh.object.position.clone().addScaledVector(s.right, sx * 1.05).addScaledVector(s.toCam, -0.35);
        s.fx.tween(gh.object.position, { x: to.x, y: to.y, z: to.z, duration: 0.42, ease: 'power3.out' });
        s.fx.tween(gh.opacity, { value: 0, duration: 0.45, ease: 'power1.in' });
        motes(s, s.p(sx * 0.56, 0, 0.02), { color: [col, '#FFFFFF'], count: 12, spread: [0.04, 0.7, 0.04], speed: [0.2, 0.6] });
      }
      s.fx.sfx('card_whoosh', { volume: 0.21, rate: 0.91 });
    });
    s.drop(gg, 0.748, 0.18);
  },

  /* ── epics: small set pieces ─────────────────────────────────────────── */

  // BT-7274 — a Titanfall beacon marks the pedestal, the Titan's chassis slams down beside the slab, and his HUD lists the three Protocols, then «FIDATI DI ME.»
  'bt-7274': (s) => {
    const amber = '#FFB300';
    const g = floorFrame(s);
    const MX = s.fit(1.168, 0.917);
    const MZ = -0.3;
    const BX = MX;
    const mark = sprite(s, { draw: drawReticle, w: 0.85, floor: true, at: wp(g, MX, 0.004, MZ), blend: 'add', opacity: 0 });
    s.tl.to(mark.mat, { opacity: 1, duration: 0.08 }, 0);
    s.tl.to(mark.mesh.rotation, { z: 2.2, duration: 0.9, ease: 'power1.out' }, 0);
    s.at(0.02, () => s.fx.pillar(wp(g, MX, 0, MZ), { color: amber, radius: 0.05, height: 2.8, duration: 0.34, intensity: 2.4 }));
    const bt = new THREE.Group();
    const BS = s.fit(1.436, 1.107);
    bt.position.set(BX, 2.6, MZ);
    bt.rotation.y = -0.35;
    bt.scale.setScalar(BS);
    bt.visible = false;
    g.add(bt);
    // The cockpit and the legs share a pelvis. The ankles stay planted
    // through the landing. Each knee follows two equal-length struts.
    const chassis = s.fx.add(new THREE.Group(), bt);
    const chest = s.fx.add(new THREE.Group(), chassis);
    chest.position.y = 0.079;
    const m = parts(s, chest);
    const olive = '#69714B', paint = '#DA7417', alloy = '*#393E42', ceramic = '#DDDFC8';
    m.box(alloy, [0, -0.063, 0], [0.307, 0.121, 0.22]);
    m.box(ceramic, [0, -0.077, 0.116], [0.163, 0.119, 0.082]).rotation.x = -0.24;
    m.box(alloy, [0, 0.211, -0.034], [0.31, 0.374, 0.236]);
    m.cut(olive, [0, 0.27, 0.034], [[-0.18, 0.091], [-0.119, 0], [0.121, 0], [0.183, 0.091],
      [0.183, 0.29], [0.104, 0.38], [-0.119, 0.38], [-0.18, 0.274]], 0.291);
    m.box(olive, [0, 0.154, 0.142], [0.232, 0.106, 0.129]).rotation.x = -0.354;
    m.box('#3A4344', [0, 0.294, 0.174], [0.216, 0.119, 0.096]);
    m.box(olive, [0, 0.399, 0.141], [0.196, 0.128, 0.133]).rotation.x = -0.65;
    m.box('#1C3135', [0, 0.454, 0.181], [0.131, 0.024, 0.031]).rotation.x = -0.65;
    m.box('+#46C9C6', [0, 0.453, 0.192], [0.085, 0.011, 0.019]);
    const socket = s.fx.add(new THREE.Group(), chest);
    socket.position.set(0, 0.293, 0.198);
    m.rod(alloy, [0, 0, 0], [0, 0, 0.066], 0.067, 0.058, socket);
    m.ring('*#99ADBD', [0, 0, 0.066], 0.045, 0.008, socket);
    const iris = m.ball('+#40D8FF', [0, 0, 0.069], [0.043, 0.043, 0.023], socket);
    s.tl.fromTo(socket.rotation, { y: 0.625 }, { y: -0.352, duration: 0.162, ease: 'sine.inOut', immediateRender: false }, 0.474);
    s.tl.to(socket.rotation, { y: 0.46, duration: 0.28, ease: 'sine.inOut' }, 0.69);
    s.at(0.751, () => glint(s, iris.getWorldPosition(new THREE.Vector3()), { size: 0.197, color: '#50DBFF' }));
    const legs: [THREE.Group, THREE.Group][] = [];
    for (const sign of [-1, 1]) {
      const side = s.fx.add(new THREE.Group(), chest);
      side.scale.x = sign;
      m.rod(alloy, [0.101, 0.241, 0], [0.299, 0.241, 0], 0.067, 0.086, side);
      m.box(ceramic, [0.137, 0.341, 0.161], [0.067, 0.179, 0.074], side).rotation.z = 0.197;
      m.box(paint, [0.139, 0.253, 0.198], [0.066, 0.047, 0.042], side);
      m.box('#41483A', [0.223, 0.316, -0.094], [0.156, 0.22, 0.203], side);
      m.box(paint, [0.248, 0.338, 0.011], [0.066, 0.128, 0.038], side);
      for (let j = 0; j < 5; j++) m.box(alloy, [0.248, 0.295 + j * 0.022, 0.028], [0.048, 0.013, 0.013], side);
      const pod = s.fx.add(new THREE.Group(), side);
      pod.position.set(0.175, 0.352, -0.132);
      m.rod(alloy, [0, 0, 0], [0.136, 0.272, 0], 0.033, 0.026, pod);
      m.box('*#666D6A', [0.157, 0.26, 0.041], [0.147, 0.085, 0.204], pod);
      for (let j = 0; j < 3; j++) m.rod('#1D2729', [0.116 + j * 0.041, 0.26, 0.109], [0.116 + j * 0.041, 0.26, 0.151], 0.019, 0.019, pod);
      pod.rotation.x = -1.464;
      s.tl.to(pod.rotation, { x: 0.012, duration: 0.185, ease: 'back.out(1.71)' }, 0.486 + sign * 0.035);
      const arm = s.fx.add(new THREE.Group(), side);
      arm.position.set(0.256, 0.232, 0.013);
      m.ball(alloy, [0, 0, 0], [0.094, 0.096, 0.094], arm);
      m.box(olive, [0, -0.139, 0], [0.12, 0.192, 0.134], arm);
      m.box(paint, [0, -0.066, 0.067], [0.092, 0.088, 0.038], arm);
      const elbow = s.fx.add(new THREE.Group(), arm);
      elbow.position.y = -0.238;
      m.ball(alloy, [0, 0, 0], [0.074, 0.074, 0.074], elbow);
      m.box(olive, [0, -0.123, 0], [0.127, 0.187, 0.155], elbow);
      m.box(ceramic, [0, -0.204, 0], [0.141, 0.062, 0.162], elbow);
      m.box(paint, [0, -0.067, 0.077], [0.092, 0.047, 0.029], elbow);
      const palm = makeHand(s, elbow, alloy);
      palm.root.scale.setScalar(0.427);
      palm.root.position.set(0, -0.298, 0.009);
      palm.root.rotation.set(0, 1.418, Math.PI);
      palm.pose(0.901, 0.019, 0.882);
      arm.rotation.z = 0.467;
      elbow.rotation.x = -0.541;
      s.tl.to(arm.rotation, { x: -0.61, z: 0.746, duration: 0.083, ease: 'power1.out' }, 0.317);
      s.tl.to(arm.rotation, { x: -0.27, z: 0.288, duration: 0.175, ease: 'sine.inOut' }, 0.4);
      if (sign > 0) {
        // Protocol 3. Turn the wrist and raise one digit towards the pilot.
        s.tl.to(elbow.rotation, { x: -2.046, duration: 0.187, ease: 'sine.inOut' }, 0.551);
        s.tl.to(palm.root.rotation, { z: 1.492, y: 0, x: -0.848, duration: 0.188, ease: 'power2.out' }, 0.599);
        const salute = { thumb: 0.882 };
        s.tl.to(salute, { thumb: 0.049, duration: 0.098, ease: 'back.out(1.8)',
          onUpdate: () => palm.pose(0.942, 0.02, salute.thumb) }, 0.716);
      } else {
        const rifle = s.fx.add(new THREE.Group(), elbow);
        rifle.position.set(0, -0.306, 0.065);
        m.box(alloy, [0, -0.078, 0.026], [0.096, 0.286, 0.159], rifle);
        m.box('*#343738', [0, -0.241, 0.021], [0.07, 0.217, 0.093], rifle);
        m.rod(alloy, [0, -0.32, 0], [0, -0.496, 0], 0.033, 0.027, rifle);
        rifle.rotation.x = 0.411;
        s.tl.to(rifle.rotation, { x: -0.816, duration: 0.149, ease: 'power1.inOut' }, 0.242);
        s.tl.to(rifle.rotation, { x: -0.252, duration: 0.252, ease: 'sine.inOut' }, 0.454);
      }
      const foot = s.fx.add(new THREE.Group(), bt);
      foot.position.x = sign * 0.182;
      m.box(alloy, [0, 0.041, 0.028], [0.159, 0.082, 0.235], foot);
      m.box(olive, [0, 0.085, 0.077], [0.129, 0.044, 0.138], foot).rotation.x = 0.25;
      const shin = s.fx.add(new THREE.Group(), foot);
      shin.position.y = 0.083;
      const thigh = s.fx.add(new THREE.Group(), shin);
      thigh.position.y = 0.261;
      legs.push([shin, thigh]);
      m.rod(alloy, [0, 0, 0], [0, 0.266, 0], 0.047, 0.076, shin);
      m.box(olive, [0, 0.157, 0.031], [0.124, 0.152, 0.109], shin);
      m.box(ceramic, [0, 0.123, 0.089], [0.12, 0.033, 0.032], shin);
      m.box(paint, [0, 0.253, 0.078], [0.116, 0.111, 0.082], shin);
      m.rod(alloy, [0, 0, 0], [-sign * 0.061, 0.261, 0], 0.064, 0.079, thigh);
      m.box(olive, [-sign * 0.029, 0.125, 0.053], [0.159, 0.205, 0.108], thigh).rotation.z = sign * 0.19;
      m.box(ceramic, [-sign * 0.021, 0.065, 0.11], [0.129, 0.063, 0.028], thigh);
    }
    const spring = { knee: 0.331 };
    const flex = () => {
      for (const [shin, thigh] of legs) {
        shin.rotation.x = spring.knee;
        thigh.rotation.x = -2 * spring.knee;
      }
      chassis.position.y = 0.083 + 0.522 * Math.cos(spring.knee);
      chest.rotation.x = spring.knee * 0.463;
    };
    flex();
    s.tl.to(spring, { knee: 1.097, duration: 0.081, ease: 'power2.out', onUpdate: flex }, 0.32);
    s.tl.to(spring, { knee: 0.318, duration: 0.235, ease: 'back.out(2)', onUpdate: flex }, 0.401);
    s.at(0.2, () => (bt.visible = true));
    s.tl.to(bt.position, { y: 0, duration: 0.12, ease: 'power3.in' }, 0.2);
    s.at(0.32, () => {
      const p = wp(g, BX, 0.05, MZ);
      s.fx.shockwave(wp(g, BX, 0.01, MZ), { color: amber, radius: 0.8, duration: 0.32, facing: 'y', intensity: 2.6 });
      burst(s, {
        count: 18,
        at: p,
        ring: { radius: [0.18, 0.24], axis: 'y' },
        velocity: { radial: [0.6, 1.4], dir: [0, 1, 0], speed: [0.1, 0.4] },
        life: [0.5, 0.8],
        size: [0.12, 0.22],
        endScale: 2,
        color: ['#8A857C', '#6A665F'],
        drag: 2,
        gravity: -0.2,
        shape: 'smoke',
        blend: 'alpha',
        intensity: 0.4,
      });
      sparks(s, p, { count: 16, color: ['#FFE8A0', amber], speed: [2, 4.5] });
      s.fx.shake(0.18);
      s.fx.sfx('vfx_impact', { volume: 0.5, rate: 0.75 });
    });
    const hud = frame(s, -2.59, 0.671, 0.114);
    hudLines(s, hud, ['PROTOCOLLO 1 · LINK AL PILOTA', 'PROTOCOLLO 2 · LA MISSIONE', 'PROTOCOLLO 3 · PROTEGGI IL PILOTA', '> FIDATI DI ME.'], {
      w: 1.94,
      lineH: 0.176,
      fill: '#E6F7FF',
      halo: '#4FC3F7',
      times: [0.4, 0.5, 0.6, 0.76],
    });
    s.at(0.4, () => s.fx.sfx('stat_tick', { volume: 0.35, rate: 1.3 }));
    s.drop(mark.obj, 0.7, 0.2);
    s.drop(g, 1.02, 0.15);
    s.drop(hud, 1.04, 0.15);
  },

  // Master Chief — a ringworld band rises and turns behind the slab, his energy shield flickers gold and recharges up the frame: «FINISH THE FIGHT».
  'master-chief': (s) => {
    // The two surfaces move together. The near arc is the ribbed service deck,
    // the opposite one the concave, inhabited shore. Keep the rim behind the glass.
    const g = frame(s, 0, 0.254, -1.934);
    const tilt = new THREE.Group();
    g.add(tilt);
    const spin = new THREE.Group();
    tilt.add(spin);
    const R = s.fit(1.973, 1.643);
    const m = parts(s, spin);
    const ocean = canvasTex(s, (c, w, h) => {
      const sea = c.createLinearGradient(0, 0, 0, h);
      for (const [t, col] of [[0, '#ACF2FF'], [0.23, '#157B9F'], [0.6, '#174779'], [1, '#90EBFF']] as const)
        sea.addColorStop(t, col);
      c.fillStyle = sea;
      c.fillRect(0, 0, w, h);
      for (const side of [-1, 1]) {
        c.save();
        if (side < 0) { c.translate(w, h); c.rotate(Math.PI); }
        for (let x = 0; x < w; x++) {
          const a = TAU * x / w;
          const shore = h * (0.25 + 0.2 * Math.sin(9 * a + side) + 0.12 * Math.cos(23 * a + side) + 0.053 * Math.sin(67 * a) + s.rng() * 0.11);
          c.fillStyle = '#B9F4D6';
          c.fillRect(x, 0, 1, shore + 3);
          c.fillStyle = s.rng() > 0.34 ? '#658953' : '#93B675';
          c.fillRect(x, 0, 1, shore);
          if (shore > h * 0.3) {
            c.fillStyle = '#345E56';
            c.fillRect(x, 0, 1, shore * 0.65);
          }
        }
        c.restore();
      }
    }, 1024, 0.052);
    const land = spriteMat(s, ocean, { blend: 'alpha' });
    land.side = THREE.BackSide;
    land.depthWrite = true;
    prop(s, new THREE.CylinderGeometry(R - 0.026, R - 0.026, 0.284, 108, 1, true), land, undefined, spin);
    const hull = solidMat(s, '#5F717E', { metal: 0.78, emissive: '#1C303D' });
    hull.side = THREE.FrontSide;
    prop(s, new THREE.CylinderGeometry(R, R, 0.293, 108, 1, true), hull, undefined, spin);
    for (const side of [-1, 1]) {
      m.ring('*#B8C2C5', [0, side * 0.145, 0], R - 0.014, 0.028).rotation.x = Math.PI / 2;
      m.ring('+#3CE0FB', [0, side * 0.116, 0], R - 0.035, 0.008).rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 36; i++) {
      const bay = new THREE.Group();
      bay.rotation.y = TAU * i / 36;
      spin.add(bay);
      m.box(i % 3 ? '*#A3B5BF' : '*#3F515F', [0, 0, R], [R * 0.145, 0.226, 0.042], bay);
      m.box(i % 3 ? '#324856' : '+#75F5FF', [0, -0.011, R + 0.025], [0.164, 0.044, 0.015], bay);
      if (i % 3 === 0) {
        m.box('*#C6DAE4', [0, 0.011, R - 0.06], [0.038, 0.07, 0.106], bay);
        m.ball('+#FFBD50', [0, 0.011, R - 0.115], [0.016, 0.022, 0.016], bay);
      }
    }
    tilt.rotation.set(0.081, -0.11, -0.462);
    s.tl.to(tilt.rotation, { x: 0.581, z: -0.298, duration: 0.578, ease: 'power2.out' }, 0);
    s.tl.to(tilt.rotation, { x: 0.693, z: -0.185, duration: 0.516, ease: 'sine.inOut' }, 0.578);
    popIn(s, g, 0, 0.308, 1, 'power3.out');
    s.tl.to(spin.rotation, { y: 1.04, duration: 1.161, ease: 'none' }, 0);
    s.at(0, () => s.fx.sfx('vfx_cosmic', { volume: 0.32, rate: 0.8 }));
    s.at(0.14, () => glint(s, s.p(s.fit(-1.527, -1.113), 0.516, -1.366), { color: '#FFF4D6', size: 0.6 }));
    // shield: a fresnel shell (clear in the middle) flickers twice, then the recharge runs up both edges
    const sh = frame(s, 0, 0, 0.02);
    const shield = glowMat(s, '#FFC94A', { intensity: 1.0, opacity: 0, fresnel: true });
    const shell = prop(s, new THREE.SphereGeometry(1, 28, 18), shield.material, undefined, sh);
    shell.scale.set(0.68, 0.98, 0.5);
    s.tl.set(shield.opacity, { value: 0.55 }, 0.32);
    s.tl.set(shield.opacity, { value: 0 }, 0.37);
    s.tl.set(shield.opacity, { value: 0.55 }, 0.43);
    s.tl.to(shield.opacity, { value: 0, duration: 0.12, ease: 'power2.in' }, 0.47);
    // The first pulse breaks the capacitors. Each row clicks back in from
    // bottom to top. On completion the two columns dissolve into the shell.
    const battery = parts(s, sh);
    const hex = s.fx.track(new THREE.TorusGeometry(0.093, 0.008, 5, 6));
    for (const side of [-1, 1]) {
      for (let row = 0; row < 9; row++) {
        const y = (row - 4) * 0.171;
        const x = side * (0.714 - y * y * 0.21);
        const tile = new THREE.Group();
        tile.position.set(x, y, 0.04);
        tile.rotation.set(0, 0.559 * side, -side * y * 0.35);
        sh.add(tile);
        battery.part(hex, '+#FFB53B', [0, 0, 0], tile);
        const cell = battery.rod('+#FFE294', [0, 0, -0.004], [0, 0, 0.005], 0.072, 0.072, tile);
        cell.scale.setScalar(0.001);
        popIn(s, tile, 0.084 + (8 - row) * 0.009, 0.098);
        s.tl.to(tile.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.064, ease: 'power2.in' }, 0.203 + row * 0.009);
        const at = 0.378 + 0.039 * row;
        s.tl.to(tile.scale, { x: 1, y: 1, z: 1, duration: 0.082, ease: 'back.out(1.6)' }, at);
        s.tl.to(cell.scale, { x: 1, y: 1, z: 1, duration: 0.055 }, at);
        s.tl.to(cell.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.112 }, at + 0.067);
      }
    }
    s.tl.to(shield.opacity, { value: 0.325, duration: 0.16 }, 0.573);
    s.tl.to(shield.opacity, { value: 0.024, duration: 0.163 }, 0.733);
    s.at(0.43, () => {
      for (const x of [-0.56, 0.56])
        burst(s, {
          count: 22,
          at: s.p(x, 0, 0.06),
          spread: [0.02, 0.78, 0.02],
          velocity: { dir: [0, 1, 0], cone: 0.15, speed: [1, 2.2] },
          life: [0.2, 0.35],
          size: [0.02, 0.035],
          color: ['#FFE08A', '#FFFFFF'],
          drag: 1.5,
          shape: 'spark',
          stretch: 0.06,
          intensity: 2.4,
        });
      s.fx.sfx('mythic_charge', { volume: 0.3, rate: 1.9 });
    });
    word(s, 'FINISH THE FIGHT', { t: 0.6, where: 'above', w: 1.5, fill: '#F1ECDD', halo: '#F2A33A', hold: 0.36 });
    s.drop(sh, 0.866, 0.153);
    s.drop(g, 0.98, 0.2);
  },

  // Nero — the Red Queen revs three times (EX gauge filling, flame jets, the blade heating) and the spectral Devil Bringer claw reaches round the slab and grabs.
  'nero-dmc': (s) => {
    const g = frame(s, s.fit(-1.014, -0.814), -0.231, 0.123);
    const lean = new THREE.Group();
    lean.rotation.z = 0.119;
    g.add(lean);
    const bladeMat = solidMat(s, '#C9CFD6', { metal: 0.85, rough: 0.24, emissive: '#FF3D00', emissiveIntensity: 0 });
    const blade = prop(
      s,
      shapeGeo(
        [
          [-0.065, 0],
          [0.065, 0],
          [0.08, 0.5],
          [0.0, 0.66],
          [-0.055, 0.56],
        ],
        0.026,
        0.006,
      ),
      bladeMat,
      undefined,
      lean,
    );
    blade.position.y = 0.36;
    // lighter guard and grip so the hilt still reads against the dark wall (sword silhouette, not a crayon)
    prop(s, new THREE.BoxGeometry(0.3, 0.075, 0.075), solidMat(s, '#B71C1C', { metal: 0.5, rough: 0.35, emissive: '#B71C1C', emissiveIntensity: 0.6 }), undefined, lean);
    const grip = prop(s, new THREE.CylinderGeometry(0.024, 0.024, 0.2, 10), solidMat(s, '#6B6F76', { metal: 0.5, rough: 0.5 }), undefined, lean);
    grip.position.y = -0.14;
    const q = parts(s, lean);
    // Red Queen's exhausts share the same pivots as the three revs.
    q.cut('*#A41520', [-0.048, 0.406, 0.019], [[-0.059, 0], [0.049, 0.065], [0.049, 0.379], [0.007, 0.481], [0.045, 0.445], [-0.008, 0.766], [-0.053, 0.721]], 0.044);
    q.rod('*#ECE8CB', [0.074, 0.019, 0], [0.078, 0.548, 0], 0.012, 0.009);
    q.rod('*#ECE8CB', [0.078, 0.548, 0], [0, 0.719, 0], 0.009, 0.002);
    q.box('*#2E3442', [0, -0.003, 0.039], [0.269, 0.089, 0.063]);
    const piston = q.rod('*#E54F34', [0, -0.199, 0], [0, -0.098, 0], 0.034);
    for (let i = 0; i < 5; i++)
      q.box('*#958A84', [-0.046, 0.162 + i * 0.054, 0.049], [0.081, 0.023, 0.029]).rotation.z = 0.269;
    for (const x of [-0.072, 0.072]) {
      q.rod('*#38373D', [x, -0.017, 0], [x, 0.107, 0], 0.044, 0.051);
      q.ring('*#D6C8BE', [x, 0.089, 0.038], 0.039, 0.009);
    }
    const pipes = [0, 1, 2].map((i) => {
      const sock = new THREE.Group();
      sock.position.set(-0.116, 0.001 + 0.074 * i, 0);
      sock.rotation.z = 1.761 - 0.112 * i;
      lean.add(sock);
      q.rod('*#ADABAC', [0, -0.052, 0], [0, 0.087, 0], 0.024, 0.029, sock);
      q.rod('*#45404D', [0, 0.056, 0], [0, 0.096, 0], 0.035, 0.038, sock);
      const jet = q.rod('+#FF8929', [0, 0, 0], [0, 0.321, 0], 0.038, 0.001);
      const nozzle = new THREE.Group();
      nozzle.position.y = 0.094;
      sock.add(nozzle);
      nozzle.add(jet);
      jet.position.y = 0.16;
      nozzle.scale.y = 0.001;
      return { sock, nozzle };
    });
    const pips = [-0.065, 0, 0.065].map((x) => {
      const h = glowMat(s, '#FF3D1F', { intensity: 3, opacity: 0.15 });
      const m = prop(s, new THREE.PlaneGeometry(0.045, 0.035), h.material, undefined, lean);
      m.position.set(x, 0, 0.077);
      return h;
    });
    popIn(s, g, 0, 0.12, s.fit(1.51, 1.29), 'back.out(2)');
    const v = new THREE.Vector3();
    const exhaust = s.p(-1, -0.25, 0.25).sub(s.center);
    [0.082, 0.231, 0.376].forEach((t, k) => {
      const { sock, nozzle } = pipes[k]!;
      s.tl.to(piston.position, { y: -0.106, duration: 0.052, yoyo: true, repeat: 1 }, t - 0.038);
      s.tl.to(sock.position, { x: -0.086, duration: 0.036, yoyo: true, repeat: 1 }, t);
      s.tl.to(nozzle.scale, { y: 0.69 + k * 0.41, duration: 0.043, ease: 'power2.out' }, t);
      s.tl.to(nozzle.scale, { y: 0.001, duration: 0.124, ease: 'power3.in' }, t + 0.043);
      s.at(t, () => {
        wp(sock, 0, 0.095, 0, v);
        burst(s, {
          count: 16,
          at: v,
          spread: 0.02,
          velocity: { dir: exhaust, cone: 0.45, speed: [1.6, 3.6] },
          life: [0.14, 0.3],
          size: [0.03, 0.06],
          color: ['#FFE0A0', '#FF7A1A', '#E53935'],
          drag: 2,
          gravity: -1,
          shape: 'ember',
          hot: 0.9,
          intensity: 2.8,
        });
        s.fx.light(v, { color: '#FF6A1A', intensity: 2.5 + k, duration: 0.12, distance: 3 });
      });
      s.tl.to(pips[k]!.opacity, { value: 1, duration: 0.03 }, t);
      s.tl.to(bladeMat, { emissiveIntensity: 0.235 * (k + 1), duration: 0.05 }, t);
      s.tl.to(lean.rotation, { z: 0.189, duration: 0.03, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
    });
    s.at(0.06, () => s.fx.sfx('mythic_drill', { volume: 0.3, rate: 1.5 }));
    // Each talon folds with its distal phalanx. Light gathers in the palm
    // and is swallowed as the thumb locks over the other fingers.
    const claw = miniature(s, s.p(s.fit(1.69, 1.173), -0.241, -0.427));
    const arm = makeHand(s, claw.pivot, '#247DD0', '*#CCF6FF');
    arm.root.scale.setScalar(s.fit(2.238, 1.913));
    arm.root.rotation.set(-0.07, -0.173, 0.596, 'ZYX');
    for (const finger of [...arm.fingers, arm.thumb]) {
      claw.rod('+#8EEDFF', [0, -0.023, -0.014], [0, 0.069, 0.028], 0.023, 0.002, finger.end);
      for (const joint of finger.joints) {
        claw.rod('#314688', [0, 0.014, 0.031], [0, 0.053, 0.029], 0.015, 0.008, joint);
        claw.rod('+#64C2FF', [0, 0.013, -0.033], [0, 0.052, -0.028], 0.012, 0.006, joint);
      }
    }
    claw.rod('*#21599E', [0, -0.37, 0], [0, -0.139, 0], 0.12, 0.094, arm.root);
    for (let i = 0; i < 3; i++)
      claw.ring(i === 1 ? '+#54C6FF' : '*#80CDEF', [0, -0.183 - i * 0.039, 0], 0.107 + i * 0.005, 0.016, arm.root).rotation.x = 1.57;
    const aura = claw.ball('+#82DAFF', [0, 0.051, 0.12], [0.077, 0.079, 0.081], arm.root);
    const gripPose = { amount: 0 };
    arm.pose(0.054, 0.257, 0);
    const reach = s.p(s.fit(0.87, 0.743), 0.182, 0.051);
    claw.show(0.291, 0.905, 0.147);
    s.tl.to(claw.carrier.position, { x: reach.x, y: reach.y, z: reach.z, duration: 0.241, ease: 'power2.out' }, 0.303);
    s.tl.to(gripPose, { amount: 1, duration: 0.164, ease: 'power3.in', onUpdate: () => {
      const t = gripPose.amount;
      arm.pose([t * 0.875 + 0.054, t * 0.927 + 0.054, t * 0.914 + 0.054, t * 0.932 + 0.054], 0.257 - t * 0.247, t * 0.986);
      aura.scale.setScalar(0.061 * (1 - 0.985 * t));
    } }, 0.397);
    s.tl.to(arm.root.rotation, { z: 0.497, y: -2.104, duration: 0.316, ease: 'power3.out' }, 0.492);
    s.tl.to(arm.root.position, { x: 0.05, y: 0.119, duration: 0.311, ease: 'back.out(2)' }, 0.56);
    s.at(0.56, () => {
      const p = s.p(0.62, 0.3, -0.3);
      s.fx.shockwave(p, { color: '#4FA8FF', radius: 0.45, duration: 0.25, facing: 'camera', intensity: 2.4 });
      motes(s, p, { color: ['#4FA8FF', '#BFE0FF'], count: 22, spread: 0.3, speed: [0.4, 1.4] });
      s.fx.light(p, { color: '#4FA8FF', intensity: 4, duration: 0.25, distance: 4 });
      s.fx.sfx('vfx_shadow', { volume: 0.35, rate: 1.3 });
    });
    s.drop(g, 0.937, 0.162);
  },

  // Iron Man — eight armour plates fly in and lock around the slab with glowing seams, then twin repulsors charge in the lower corners and blast outwards.
  'iron-man': (s) => {
    const g = frame(s);
    // Eight pieces form the two gauntlets in mirrored pairs. All positions
    // are palm-local. Rolled wrists carry the iris and its emitter with them.
    const sockets: { source: THREE.Object3D; sign: number }[] = [];
    for (const sign of [-1, 1]) {
      const arm = makeHand(s, g, '*#9A1525', '*#DD931E');
      const pose = arm.root;
      const m = parts(s, pose);
      pose.scale.x = sign;
      pose.position.set(sign * s.fit(1.047, 0.852), -0.307, 0.121);
      pose.rotation.set(0.055, 0.162 * sign, -0.254 * sign, 'ZYX');
      const scale = s.fit(1.834, 1.53);
      const clench = { p: 0 };
      arm.pose(0.967, 0.039, 0.928);
      s.tl.fromTo(pose.scale, { x: 0.001, y: 0.001, z: 0.001 }, { x: sign * scale, y: scale, z: scale, duration: 0.126, ease: 'power2.out' }, 0);
      m.rod('*#63212C', [0, -0.317, 0], [0, -0.159, 0], 0.128, 0.093);
      for (const digit of [...arm.fingers, arm.thumb]) {
        digit.joints.forEach((joint, k) => {
          m.box(k === 1 ? '*#FFBA49' : '*#D83B22', [0, 0.039, 0.027], [0.049, 0.051, 0.021], joint);
          m.rod('*#5E5665', [0, 0.003, 0], [0, 0.014, 0], 0.036, 0.036, joint);
        });
      }
      const liftAt = 0.187 + (sign > 0 ? 0.019 : 0);
      s.tl.to(clench, { p: 1, duration: 0.206, ease: 'power3.out', onUpdate: () => arm.pose(0.967 - clench.p * 0.96, 0.039 + clench.p * 0.157, 0.928 - clench.p * 0.92) }, liftAt);
      s.tl.to(pose.position, { y: 0.098, duration: 0.217, ease: 'power2.out' }, 0.193);
      s.tl.to(pose.rotation, { z: sign * 0.068, y: sign * 0.287, duration: 0.173, ease: 'sine.inOut' }, 0.247);
      for (let k = 0; k < 4; k++) {
        const panel = new THREE.Group();
        pose.add(panel);
        const dir = k % 2 ? 1 : -1;
        panel.scale.x = dir;
        if (k < 2) {
          m.cut('*#C6261E', [0.069, -0.239, 0.109], [[0, 0], [0.116, 0.035], [0.155, -0.191], [0.011, -0.146]], 0.044, panel);
          m.rod('*#EFAC3D', [0.018, -0.174, 0.136], [0.119, -0.144, 0.136], 0.008, 0.016, panel);
          m.rod('*#6C2332', [0.021, -0.26, 0.144], [0.11, -0.3, 0.144], 0.019, 0.009, panel);
        } else {
          m.cut('*#DFA530', [0.081, -0.008, 0.079], [[0, 0.096], [0.127, 0.111], [0.132, 0.047], [0.102, -0.126], [0, -0.109], [0.062, -0.038], [0.062, 0.048]], 0.033, panel);
          m.box('*#C52824', [0.118, -0.003, 0.101], [0.036, 0.149, 0.031], panel).rotation.z = -0.144;
        }
        panel.position.set(dir * (0.413 + 0.052 * k), k < 2 ? -0.56 : 0.581, 0.173);
        panel.rotation.set(0.717, dir * 2.64, -0.691 * dir);
        const t = k * 0.049 + (sign > 0 ? 0.021 : 0);
        panel.visible = false;
        s.tl.set(panel, { visible: true }, t);
        s.tl.to(panel.position, { x: 0, y: 0, z: 0, duration: 0.181, ease: 'power2.in' }, t);
        s.tl.to(panel.rotation, { x: 0, y: 0, z: 0, duration: 0.181, ease: 'power1.inOut' }, t);
        s.at(t + 0.181, () => sparks(s, panel.localToWorld(new THREE.Vector3(0.077, k < 2 ? -0.228 : 0, 0.127)), { count: 6, color: ['#FFE8A0', '#FFFFFF'], speed: [1, 2.6] }));
      }
      const iris = new THREE.Group();
      iris.position.set(0.009, 0.006, 0.119);
      pose.add(iris);
      sockets.push({ source: iris, sign });
      m.ring('*#38242C', [0, 0, -0.014], 0.078, 0.017, iris);
      m.ring('*#EFD79B', [0, 0, -0.003], 0.072, 0.008, iris);
      const core = m.ball('+#C9F7FF', [0, 0, 0], [0.063, 0.063, 0.011], iris);
      core.scale.setScalar(0.001);
      s.tl.to(core.scale, { x: 0.064, y: 0.064, z: 0.014, duration: 0.136, ease: 'power2.in' }, 0.321);
      for (let i = 0; i < 7; i++) {
        const vane = new THREE.Group();
        vane.rotation.z = i * TAU / 7;
        iris.add(vane);
        const fin = m.box('*#8E959C', [0, 0.033, 0.011], [0.034, 0.047, 0.011], vane);
        s.tl.to(fin.position, { y: 0.079, duration: 0.133 }, 0.344);
        s.tl.to(fin.rotation, { z: -1.15, duration: 0.133 }, 0.344);
      }
      s.tl.to(pose.position, { y: -0.117, duration: 0.167 }, 0.748);
      s.tl.to(pose.rotation, { x: -0.415, z: -0.254 * sign, duration: 0.197 }, 0.737);
    }
    s.at(0.14, () => s.fx.sfx('ui_swap', { volume: 0.4, rate: 1.25 }));
    s.at(0.48, () => {
      for (const { source, sign } of sockets) {
        const a = source.getWorldPosition(new THREE.Vector3());
        const end = wp(g, sign * s.fit(1.722, 1.231), -0.724, 1.968);
        s.fx.beam(a, end, { color: '#81DEFF', width: 0.162, duration: 0.234, intensity: 2.314, attack: 0.026 });
        s.fx.beam(a, end, { color: '#FFFFFF', width: 0.062, duration: 0.217, intensity: 3.275, attack: 0.02 });
        glint(s, a, { color: '#FFFFFF', size: 0.399 });
      }
      s.fx.light(s.p(0, -0.9, 0.6), { color: '#BFE9FF', intensity: 5, duration: 0.25, distance: 5 });
      s.fx.shake(0.12);
      s.fx.sfx('mythic_laser', { volume: 0.4, rate: 1.15 });
    });
    s.drop(g, 0.9, 0.16);
  },

  // Magneto — steel I-beams and rebar tear off the pedestal, orbit the slab inside his crimson field (the archive's slabs tug in their wells) and are flung away.
  magneto: (s) => {
    const steel = solidMat(s, '#A0A8BD', { metal: 0.82, rough: 0.26, emissive: '#F6CADC', emissiveIntensity: 0.196 });
    const rust = solidMat(s, '#D78962', { metal: 0.7, rough: 0.47, emissive: '#BE5C3C', emissiveIntensity: 0.46 });
    const box = s.fx.add(new THREE.Group());
    const geos: THREE.BufferGeometry[] = [iBeam(0.44), rebar(0.5), iBeam(0.36), rebar(0.42), iBeam(0.5), rebar(0.46)];
    const N = geos.length;
    const items = geos.map((geo, i) => prop(s, geo, i % 2 ? rust : steel, undefined, box));
    const hardware = parts(s, box);
    for (const [i, m] of items.entries()) {
      if (i % 2) {
        for (let j = -4; j <= 4; j++) hardware.ring('*#5C3842', [0, 0, j * 0.045], 0.014, 0.0039, m).rotation.x = 0.397;
      } else {
        for (const d of [-1, 1]) for (const j of [-1, 1]) {
          hardware.box('*#475268', [0, 0.052 * d, 0.141 * j], [0.092, 0.009, 0.026], m);
          hardware.ball('*#87859C', [0.021 * j, 0.056 * d, 0.141 * j], [0.01, 0.01, 0.01], m);
        }
      }
    }
    const fr = new THREE.Vector3(s.right.x, 0, s.right.z).normalize();
    const ff = new THREE.Vector3(s.toCam.x, 0, s.toCam.z).normalize();
    const starts = items.map((m, i) => {
      const a = (i / N) * TAU + 0.4;
      const p = s.disc.clone().addScaledVector(fr, Math.cos(a) * 0.72).addScaledVector(ff, Math.sin(a) * 0.55);
      p.y = s.disc.y + 0.04;
      m.position.copy(p);
      m.rotation.set(0, i * 1.1, 0);
      m.scale.set(i % 2 ? 1.87 : 1.239, i % 2 ? 1.87 : 1.239, 1.26);
      return p;
    });
    // orbit plane tilted so its front arc runs under the slab and its back arc rises behind it
    const st = { t: 0 };
    const pos = new THREE.Vector3();
    const c0 = s.center;
    const W = 6.5;
    s.tl.to(
      st,
      {
        t: 1,
        duration: 1,
        ease: 'none',
        onUpdate: () => {
          const T = st.t;
          const rise = Math.min(1, T / 0.2);
          const k = 1 - (1 - rise) * (1 - rise);
          const fling = T > 0.72 ? (T - 0.72) / 0.28 : 0;
          const r = s.fit(1.38, 1.035) + fling * fling * 4;
          for (let i = 0; i < N; i++) {
            const ang = (i / N) * TAU + W * T;
            const sn = Math.sin(ang);
            pos
              .copy(c0)
              .addScaledVector(s.right, Math.cos(ang) * r)
              .addScaledVector(s.toCam, sn * r * 0.45)
              .addScaledVector(s.up, -sn * r * s.fit(0.73, 1.05) + Math.sin(ang * 2 + i) * 0.08);
            const m = items[i]!;
            m.position.lerpVectors(starts[i]!, pos, k);
            m.rotation.set((1.5 + i * 0.4) * T * 3, i * 1.1 + (-2 + i * 0.3) * T * 3, (2.5 - i * 0.5) * T * 3);
          }
        },
      },
      0,
    );
    s.at(0, () => {
      shards(s, s.disc.clone().setY(s.disc.y + 0.06), { color: ['#8A9097', '#B5BBC1', '#6F5A4E'], count: 16, speed: [1, 2.4], cone: 0.6 });
      s.fx.sfx('mythic_rumble', { volume: 0.4, rate: 1.25 });
    });
    // field loops along the orbit plane
    const fg = frame(s);
    // The brow clears the card as the steel rises. The two crests and
    // rolled edges frame the cut-out right through to the lining.
    const helm = miniature(s, s.p(0, 1.171, -0.245));
    const red = '*#C9204E', violet = '*#6F3EAB';
    helm.part(new THREE.SphereGeometry(0.333, 28, 14, 0, TAU, 0, 1.615), red, [0, 0.042, 0]);
    helm.part(new THREE.CylinderGeometry(0.335, 0.352, 0.386, 32, 1, true, 0.663, TAU - 1.326), red, [0, -0.15, 0]);
    helm.ball('#21152F', [0, -0.116, -0.033], [0.285, 0.217, 0.209]);
    for (const d of [-1, 1]) {
      const cheek = new THREE.Group();
      helm.pivot.add(cheek);
      cheek.scale.x = d;
      helm.cut(red, [0.217, -0.141, 0.26], [[0, 0.19], [-0.093, -0.054], [-0.142, -0.217], [0.072, -0.173], [0.086, 0.165]], 0.065, cheek).rotation.y = 0.51;
      helm.rod(violet, [0.218, 0.046, 0.293], [0.095, -0.34, 0.349], 0.023, 0.019, cheek);
      helm.rod(violet, [0.097, -0.341, 0.339], [0.292, -0.312, 0.223], 0.023, 0.018, cheek);
      helm.cut(violet, [0.128, 0.062, 0.326], [[0, -0.14], [0.134, 0.007], [0.252, -0.018], [0.182, 0.147], [0.121, 0.075], [0, 0.015]], 0.043, cheek).rotation.y = 0.28;
      helm.rod('*#EE94AF', [0, -0.053, 0.394], [0.194, 0.171, 0.312], 0.009, 0.003, cheek);
      helm.rod('+#DFA9FF', [0.047, -0.067, 0.192], [0.151, -0.031, 0.164], 0.014, 0.008, cheek);
      helm.ball(violet, [0.336, -0.067, -0.026], [0.026, 0.109, 0.097], cheek);
    }
    helm.show(0.052, 0.753, 0.228);
    s.tl.fromTo(helm.pivot.rotation, { y: -1.33, x: 0.24 }, { y: 0.215, x: 0.057, duration: 0.399, ease: 'power2.out' }, 0.053);
    s.tl.to(helm.pivot.rotation, { x: -0.294, y: -0.118, duration: 0.165, ease: 'power2.in' }, 0.56);
    // Filings follow the tangent of each dipole loop, from pole to pole.
    const filings = parts(s, fg);
    for (const d of [-1, 1]) for (let j = 0; j < 3; j++) {
      const r = d * s.fit(1.11 + 0.617 * j, 1.036 + 0.357 * j);
      const arc = new THREE.CubicBezierCurve3(
        new THREE.Vector3(d * 0.204, 1.113, -0.36), new THREE.Vector3(r, 1.24 + j * 0.24, -0.41),
        new THREE.Vector3(r, -1.45 - j * 0.098, -0.43), new THREE.Vector3(d * 0.185, -0.955, -0.21));
      const g = new THREE.Group();
      fg.add(g);
      filings.part(new THREE.TubeGeometry(arc, 32, 0.0045, 5), j % 2 ? '+#A557C2' : '+#E14F6C', [0, 0, 0], g);
      const dust = Array.from({ length: 10 }, (_, n) =>
        filings.box(n % 3 ? '*#DBD9E5' : '+#FFA594', [0, 0, 0], [0.023, 0.019, 0.079], g));
      const phase = { t: 0 };
      const a = new THREE.Vector3(), b = new THREE.Vector3(0, 0, 1);
      const update = () => dust.forEach((f, n) => {
        const k = (n / 10 + phase.t) % 1;
        arc.getPointAt(k, f.position);
        f.quaternion.setFromUnitVectors(b, arc.getTangentAt(k, a));
      });
      update();
      popIn(s, g, 0.066 + 0.026 * j, 0.213);
      s.tl.to(phase, { t: 0.812 + 0.17 * j, duration: 0.711, ease: 'power1.in', onUpdate: update }, 0.094);
      s.tl.to(g.scale, { x: 1.39, y: 1.21, duration: 0.171, ease: 'power2.in' }, 0.709);
    }
    s.at(0.22, () => s.ctx.tableSlabs.forEach((t, i) => s.fx.jolt(t.group, { height: 0.035, tilt: 0.04, duration: 0.42, delay: 0.012 * i })));
    s.at(0.72, () => {
      s.fx.shockwave(c0, { color: '#E0457B', radius: 1.8, duration: 0.3, facing: 'camera', intensity: 2, thickness: 0.05 });
      s.fx.shock(c0, { strength: 0.018, radius: 0.5, duration: 0.4 });
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.75 });
    });
    s.drop(fg, 0.707, 0.153);
    s.drop(box, 1.0, 0.05);
  },

  // Megatron — his fusion cannon slides in at the slab's shoulder, gathers violet energy and fires a recoiling blast over the slab.
  megatron: (s) => {
    const violet = '#B388FF';
    const home = s.p(s.fit(1.137, 0.767), 0.767, 0.02);
    const g = frame(s, 2.4, 0.95, 0.02);
    const aim = new THREE.Group();
    aim.rotation.set(-0.175, 0.533, -0.329);
    aim.scale.setScalar(s.fit(1.13, 0.827));
    s.tl.to(aim.rotation, { y: 0.192, z: -0.183, duration: 0.253, ease: 'power2.inOut' }, 0.085);
    s.tl.to(aim.rotation, { z: -0.279, duration: 0.189, ease: 'power2.out' }, 0.42);
    g.add(aim);
    // The breech rides on the arm. Only the inner tube slides back,
    // keeping the light anchored to the muzzle even through the recoil.
    const kit = parts(s, aim);
    const alloy = '*#C4D0DC', charcoal = '*#303143', chrome = '*#7A8296';
    kit.box(charcoal, [0.328, -0.085, -0.03], [0.52, 0.493, 0.447]);
    kit.cut(alloy, [0.368, -0.091, 0.18], [[-0.263, 0.274], [0.28, 0.194], [0.312, -0.149], [0.128, -0.258], [-0.217, -0.174]], 0.146);
    kit.box('*#C3112E', [0.381, -0.164, 0.263], [0.398, 0.058, 0.025]);
    for (let k = 0; k < 5; k++) kit.box(charcoal, [0.243 + k * 0.067, -0.021, 0.267], [0.039, 0.134, 0.023]).rotation.z = -0.237;
    kit.rod(chrome, [0.413, -0.11, -0.073], [0.482, -0.563, -0.091], 0.209, 0.232);
    const claw = makeHand(s, aim, '*#414154', '*#8683A4');
    claw.root.position.set(0.471, -0.578, -0.069);
    claw.root.rotation.set(0.31, 0.389, -2.569);
    claw.root.scale.setScalar(1.171);
    const fist = { k: 0.114 };
    const close = () => claw.pose(fist.k, 0.107, fist.k * 0.936);
    close();
    s.tl.to(fist, { k: 1.017, duration: 0.186, ease: 'power2.in', onUpdate: close }, 0.203);
    s.tl.to(fist, { k: 0.273, duration: 0.153, ease: 'power1.inOut', onUpdate: close }, 0.617);
    const tube = new THREE.Group();
    aim.add(tube);
    kit.rod(charcoal, [-0.594, 0, 0], [0.123, 0, 0], 0.164, 0.231, tube);
    kit.rod('*#10152A', [-0.623, 0, 0], [-0.459, 0, 0], 0.194, 0.182, tube);
    kit.rod('+#B057FF', [-0.63, 0, 0], [-0.616, 0, 0], 0.126, 0.126, tube);
    kit.rod('#1E143A', [-0.638, 0, 0], [-0.63, 0, 0], 0.077, 0.077, tube);
    const fan = new THREE.Group();
    tube.add(fan);
    for (let i = 0; i < 8; i++) {
      const base = new THREE.Group();
      fan.add(base);
      base.rotation.x = i * TAU / 8;
      const petal = new THREE.Group();
      base.add(petal);
      petal.position.set(0.065, 0.202, 0);
      kit.box(i % 2 ? chrome : charcoal, [-0.233, 0, 0], [0.516, 0.071, 0.107], petal);
      kit.box('+#9A4DFC', [-0.28, 0.04, 0], [0.311, 0.016, 0.039], petal);
      kit.box(alloy, [-0.478, 0.009, 0], [0.065, 0.091, 0.126], petal);
      s.tl.to(petal.rotation, { z: -0.317, duration: 0.128, ease: 'back.out(1.4)' }, 0.107 + i * 0.011);
      s.tl.to(petal.rotation, { z: -0.047, duration: 0.126, ease: 'power2.in' }, 0.564 + i * 0.009);
    }
    s.tl.to(fan.rotation, { x: s.ctx.sm.rig.calm ? 0.535 : 5.2, duration: 0.532, ease: 'power2.inOut' }, 0.146);
    s.tl.to(tube.position, { x: 0.199, duration: 0.056, ease: 'power2.out' }, 0.42);
    s.tl.to(tube.position, { x: 0, duration: 0.219, ease: 'power2.out' }, 0.476);
    const shot = new THREE.Group();
    tube.add(shot);
    shot.position.x = -0.622;
    for (const [j, shade] of ['+#8E1BE8', '+#EDD4FF'].entries()) {
      const r = j ? 0.058 : 0.126;
      kit.rod(shade, [0, 0, 0], [-4.47, 0, 0], r, r * 0.673, shot);
    }
    shot.visible = false;
    shot.scale.set(0.037, 0.41, 0.41);
    s.tl.set(shot, { visible: true }, 0.42);
    s.tl.to(shot.scale, { x: 1, y: 1.196, z: 1.196, duration: 0.059, ease: 'power2.out' }, 0.42);
    s.tl.to(shot.scale, { y: 0.001, z: 0.001, duration: 0.138, ease: 'power2.in' }, 0.54);
    s.tl.set(shot, { visible: false }, 0.678);
    s.at(0.675, () => smoke(s, wp(tube, -0.63, 0, 0), { count: 8, size: [0.112, 0.237], color: ['#A288DA', '#EBD8FB'] }));
    const collar = glowMat(s, violet, { intensity: 2.2 });
    for (const x of [-0.597, 0.025]) {
      const tg = new THREE.TorusGeometry(0.201, 0.018, 8, 26);
      tg.rotateY(Math.PI / 2);
      const ring = prop(s, tg, collar.material, undefined, tube);
      ring.position.x = x;
    }
    const orb = prop(s, new THREE.SphereGeometry(0.08, 14, 10), glowMat(s, '#E6D6FF', { intensity: 3 }).material, undefined, tube);
    orb.position.x = -0.665;
    orb.scale.setScalar(0.1);
    s.tl.to(g.position, { x: home.x, y: home.y, z: home.z, duration: 0.14, ease: 'power3.out' }, 0);
    const m = new THREE.Vector3();
    s.tl.to(orb.scale, { x: 2, y: 2, z: 2, duration: 0.28, ease: 'power1.in' }, 0.14);
    for (const t of [0.15, 0.23, 0.31])
      s.at(t, () =>
        burst(s, {
          count: 16,
          at: wp(tube, -0.665, 0, 0, m),
          ring: { radius: [0.35, 0.42], axis: 'z' },
          velocity: { radial: [-3.4, -2.8] },
          life: [0.11, 0.14],
          size: [0.018, 0.03],
          color: [violet, '#E6D6FF'],
          drag: 0,
          shape: 'dot',
          intensity: 2.6,
        }),
      );
    s.tl.to(collar.intensity, { value: 5, duration: 0.07, yoyo: true, repeat: 3 }, 0.14);
    s.at(0.14, () => s.fx.sfx('mythic_charge', { volume: 0.35, rate: 0.85 }));
    s.at(0.42, () => {
      const a = wp(tube, -0.666, 0, 0, m);
      s.fx.shockwave(a, { color: violet, radius: 0.55, duration: 0.25, facing: 'camera', intensity: 2.6 });
      sparks(s, a, { count: 18, color: ['#FFFFFF', violet], speed: [2, 5] });
      s.fx.light(a, { color: violet, intensity: 6, duration: 0.3, distance: 5 });
      s.fx.flash(violet, 0.14, 0.2);
      s.fx.shake(0.2);
      s.fx.sfx('mythic_laser', { volume: 0.45, rate: 0.65 });
      orb.visible = false;
    });
    s.tl.to(aim.position, { x: 0.13, duration: 0.04, ease: 'power2.out' }, 0.42);
    s.tl.to(aim.position, { x: 0, duration: 0.2, ease: 'power2.inOut' }, 0.46);
    s.tl.to(collar.intensity, { value: 0.8, duration: 0.25 }, 0.44);
    const out = s.p(2.5, 0.95, 0.02);
    s.tl.to(g.position, { x: out.x, y: out.y, z: out.z, duration: 0.16, ease: 'power2.in' }, 0.78);
    s.drop(g, 0.92, 0.04);
  },

  // Optimus Prime — truck panels burst from behind the slab and transform in stepped mechanical moves into shoulders, legs, grille and chrome stacks: «AUTOBOT, TRASFORMAZIONE!».
  'optimus-prime': (s) => {
    const g = frame(s, 0, 0, -0.487);
    const kit = parts(s, g);
    const red = '*#E02B31', blue = '*#1755BD', chrome = '*#C9D8E6', iron = '*#566378';
    const joint = (parent: THREE.Object3D, x: number, y: number, z: number) => {
      const o = new THREE.Group();
      parent.add(o);
      o.position.set(x, y, z);
      return o;
    };
    const half = s.fit(1.005, 0.811);
    // The card locks into the chest between the windshields. The twin
    // wheel sets roll round with the shins, the stacks telescope last.
    const head = joint(g, 0, 0.587, 0.063);
    kit.rod(iron, [0, -0.36, 0], [0, 0.016, 0], 0.166, 0.127, head);
    kit.box(blue, [0, 0, 0], [0.412, 0.364, 0.298], head);
    kit.ball(blue, [0, 0.096, 0], [0.211, 0.149, 0.154], head);
    kit.box(iron, [0, 0.033, 0.147], [0.324, 0.113, 0.04], head);
    kit.cut(chrome, [0, -0.076, 0.161], [[-0.144, 0.056], [0, 0.102], [0.144, 0.056], [0.084, -0.105], [-0.084, -0.105]], 0.111, head);
    kit.box('*#8499AE', [0, -0.083, 0.221], [0.017, 0.187, 0.019], head);
    kit.box(blue, [0, 0.175, 0.149], [0.106, 0.171, 0.065], head);
    for (let i = 0; i < 4; i++) kit.box(chrome, [0, 0.132 + 0.027 * i, 0.186], [0.058, 0.016, 0.014], head);
    s.tl.to(head.position, { y: 1.116, duration: 0.174, ease: 'back.out(1.1)' }, 0.341);
    s.tl.fromTo(head.rotation, { x: 0.936, y: -0.45 }, { x: 0, y: 0.183, duration: 0.229, ease: 'power2.out' }, 0.364);
    s.tl.to(head.rotation, { y: -0.352, duration: 0.211, ease: 'sine.inOut' }, 0.67);
    const grille = joint(g, 0, -0.561, 0.146);
    kit.box(iron, [0, 0, 0], [0.941, 0.217, 0.219], grille);
    for (let i = -5; i <= 5; i++) kit.box(chrome, [i * 0.063, 0, 0.119], [0.036, 0.196, 0.044], grille);
    s.tl.to(grille.position, { y: -0.891, duration: 0.169, ease: 'back.out(1.8)' }, 0.143);
    for (const d of [-1, 1]) {
      const t = 0.049 + d * 0.029;
      kit.box('+#6CCFFF', [0.083 * d, 0.039, 0.169], [0.099, 0.033, 0.014], head).rotation.z = 0.159 * d;
      kit.rod(blue, [0.211 * d, -0.07, 0.062], [0.24 * d, 0.336, 0.062], 0.035, 0.018, head);
      kit.rod(chrome, [0.226 * d, 0, 0], [0.248 * d, 0, 0], 0.089, 0.087, head);
      const side = joint(g, d * 0.217, 0.633, 0.031);
      side.scale.x = d;
      const arm = joint(side, 0.117, -0.014, -0.256);
      const cab = joint(side, -0.183, 0.077, 0.119);
      kit.box(red, [0, 0, 0], [0.642, 0.412, 0.269], cab);
      kit.box(chrome, [0, 0.048, 0.14], [0.511, 0.227, 0.021], cab);
      kit.box('*#1B496C', [0, 0.048, 0.158], [0.47, 0.185, 0.017], cab);
      kit.box('*#A3D2F3', [0.09, 0.048, 0.172], [0.053, 0.186, 0.009], cab).rotation.z = -0.416;
      kit.box(chrome, [0, -0.124, 0.151], [0.64, 0.069, 0.052], cab);
      for (let i = 0; i < 3; i++) kit.ball('+#FFCA6B', [0.195 * (i - 1), 0.191, 0.142], [0.029, 0.018, 0.018], cab);
      kit.box(red, [0.035, -0.096, 0], [0.35, 0.561, 0.296], arm);
      const stack = joint(arm, 0.161, 0.087, -0.086);
      kit.rod(chrome, [0, -0.193, 0], [0, 0.193, 0], 0.069, 0.073, stack);
      kit.rod(chrome, [0, 0.188, 0], [0, 0.533, 0], 0.049, 0.048, stack);
      kit.rod('#121D22', [0, 0.534, 0], [0, 0.538, 0], 0.039, 0.039, stack);
      kit.rod(iron, [0, -0.429, -0.18], [0, -0.429, 0.18], 0.143, 0.142, arm);
      const elbow = joint(arm, 0, -0.429, 0);
      kit.box(red, [0, -0.245, 0], [0.312, 0.383, 0.326], elbow);
      for (let j = 0; j < 3; j++) kit.box(iron, [0, -0.189 - j * 0.065, 0.166], [0.207, 0.036, 0.027], elbow);
      const fist = makeHand(s, elbow, blue, '*#2F73C0');
      fist.root.rotation.set(0.25, 1.321, Math.PI);
      fist.root.position.y = -0.566;
      fist.pose(1.071, 0.018, 1);
      const hip = joint(g, 0.41 * d, -0.272, -0.174);
      kit.box(iron, [0, 0, 0], [0.339, 0.394, 0.256], hip);
      kit.box(chrome, [0, 0.078, 0.126], [0.325, 0.177, 0.087], hip);
      kit.box('*#F0AC29', [0, 0.081, 0.174], [0.219, 0.092, 0.022], hip);
      kit.rod(iron, [0, 0.127, 0], [d * 0.118, 0.461, 0], 0.134, 0.166, hip);
      s.tl.to(hip.position, { x: d * half * 0.57, duration: 0.187, ease: 'power2.out' }, t + 0.036);
      const shin = joint(g, d * 0.391, -0.347, -0.129);
      shin.scale.x = d;
      kit.box(chrome, [-0.131, 0.246, 0], [0.329, 0.511, 0.255], shin);
      kit.box(blue, [0, 0, 0.014], [0.368, 0.598, 0.374], shin);
      kit.box(blue, [0.054, -0.292, 0.095], [0.476, 0.148, 0.524], shin);
      for (let i = 0; i < 4; i++) kit.box(chrome, [0, 0.134 - i * 0.092, 0.211], [0.254, 0.052, 0.035], shin);
      for (let i = 0; i < 2; i++) {
        const wheel = joint(shin, 0.207, 0.155 - i * 0.286, -0.05);
        kit.ring('#141722', [0, 0, 0], 0.098, 0.045, wheel).rotation.y = Math.PI / 2;
        kit.rod(chrome, [-0.043, 0, 0], [0.056, 0, 0], 0.079, 0.072, wheel);
        kit.box(iron, [0.057, 0, 0], [0.018, 0.129, 0.029], wheel);
        s.tl.to(wheel.rotation, { x: 3.667, duration: 0.376, ease: 'power2.out' }, t);
      }
      s.tl.to(shin.position, { x: d * half * 0.797, y: -0.608, duration: 0.245, ease: 'back.out(1.3)' }, t);
      s.tl.fromTo(shin.rotation, { x: 1.555, y: d * 1.29 }, { x: 0, y: -d * 0.397, duration: 0.221, ease: 'power2.out' }, t + 0.071);
      s.tl.to(side.position, { x: d * half, duration: 0.23, ease: 'back.out(1.3)' }, t + 0.078);
      s.tl.fromTo(cab.rotation, { x: 1.331 }, { x: 0.086, y: -0.287, z: -0.128, duration: 0.179, ease: 'power2.out' }, 0.162 + t);
      s.tl.fromTo(arm.rotation, { z: 1.289 }, { z: 0.172, duration: 0.188, ease: 'back.out(1.4)' }, t + 0.212);
      s.tl.fromTo(elbow.rotation, { x: -2.812 }, { x: d === -1 ? -1.669 : -0.833, duration: 0.229, ease: 'back.out(1.45)' }, 0.278 + t);
      s.tl.fromTo(stack.position, { y: -0.256 }, { y: 0.133, duration: 0.124, ease: 'back.out(1.2)' }, 0.358 + t);
      s.at(0.288 + t, () => sparks(s, wp(shin, 0, -0.217, 0.185), { count: 8, color: ['#FFFFFF', '#BFD7FF'], speed: [1, 2.4] }));
      s.at(0.533 + t, () => smoke(s, wp(stack, 0, 0.534, 0), { color: ['#5E5A55', '#8C877F'], count: 8, spread: 0.04, size: [0.103, 0.227], rise: [0.6, 1.2], opacity: [0.35, 0.5] }));
    }
    const body = joint(g, 0, 0, 0);
    for (const c of [...g.children]) if (c !== body) body.add(c);
    popIn(s, body, 0, 0.141);
    s.tl.to(body.position, { y: -0.057, duration: 0.064, repeat: 1, yoyo: true, ease: 'power2.out' }, 0.532);
    s.at(0.021, () => s.fx.sfx('vfx_mech', { volume: 0.35, rate: 1.6 }));
    s.at(0.511, () => glint(s, wp(head, 0.099, 0.036, 0.17), { color: '#87EBFF', size: 0.349 }));
    word(s, 'AUTOBOT, TRASFORMAZIONE!', { t: 0.577, at: s.p(0, -1.05, 0.3), w: 2.12, fill: '#FF624B', stroke: '#0D1B3D', skew: -0.1, hold: 0.334 });
    s.drop(g, 0.86, 0.157);
  },

  // Ultron — puppet strings hang the slab from above and are cut one by one in red; two angry red eyes and a swarm of red drone lights rise: «NO STRINGS ON ME».
  ultron: (s) => {
    const box = s.fx.add(new THREE.Group());
    (
      [
        [-0.42, 0.79, -0.75],
        [0.42, 0.79, 0.75],
        [-0.5, 0.25, -1.35],
        [0.5, 0.25, 1.35],
      ] as const
    ).forEach(([ax, ay, tx], i) => {
      const A = s.onSlab(ax, ay, 0.079);
      const T = s.p(tx, 2.4, 0.08);
      const curve = new THREE.Vector3(), tangent = new THREE.Vector3();
      const cut = 0.24 + i * 0.075;
      const makeWire = () => {
        const geo = new THREE.CylinderGeometry(0.008, 0.008, 1, 6);
        geo.translate(0, -0.5, 0);
        return prop(s, geo, glowMat(s, '#F2ECE2', { intensity: 1.53, opacity: 0.86 }).material, T, box);
      };
      const upper = makeWire(), lower = makeWire();
      const state = { drop: 0, release: 0 };
      const mount = parts(s, box);
      const anchor = mount.ball('*#B6BBC5', [0, 0, 0], [0.038, 0.038, 0.047]);
      const wire = (m: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) => {
        m.position.copy(a);
        tangent.subVectors(b, a);
        m.scale.y = Math.max(0.0001, tangent.length());
        m.quaternion.setFromUnitVectors(DOWN, tangent.normalize());
      };
      const animate = () => {
        s.onSlab(ax, ay, 0.077, A);
        anchor.position.copy(A);
        const u = state.release;
        const split = 0.62 * state.drop;
        curve.lerpVectors(T, A, split * (1 - u));
        wire(upper, T, curve);
        curve.lerpVectors(T, A, split + (state.drop - split) * u).addScaledVector(s.right, Math.sin(u * Math.PI) * Math.sign(ax) * 0.242);
        if (state.drop > 0.999) wire(lower, curve, A);
        lower.visible = state.drop > 0.999 && u < 0.988;
        upper.visible = state.drop > 0.001 && u < 0.989;
        anchor.visible = u < 0.989;
      };
      animate();
      const start = i * 0.025;
      s.tl.to(state, { drop: 1, duration: 0.117, ease: 'power2.in', onUpdate: animate }, start);
      s.tl.to({}, { duration: cut - start - 0.117, onUpdate: animate }, start + 0.117);
      s.tl.to(state, { release: 1, duration: 0.181, ease: 'power2.out', onUpdate: animate }, cut);
      s.at(cut, () => {
        const p = T.clone().lerp(s.onSlab(ax, ay, 0.077), 0.62);
        s.fx.slash(p, { color: '#FF3B30', angle: 0.6 + i, length: 0.32, width: 0.05, duration: 0.14, intensity: 4.5, facing: 'camera' });
        sparks(s, p, { count: 9, color: ['#FF6A5A', '#FFFFFF'], speed: [1.2, 3] });
        burst(s, {
          count: 6,
          at: p.clone().lerp(A, 0.5),
          spread: [0.04, 0.12, 0.02],
          velocity: { dir: [0, -1, 0], cone: 0.3, speed: [0.3, 0.8] },
          life: [0.25, 0.4],
          size: [0.012, 0.02],
          color: '#F2ECE2',
          gravity: 6,
          drag: 0.5,
          shape: 'spark',
          stretch: 0.08,
          intensity: 1.6,
        });
      });
    });
    s.at(0.24, () => s.fx.sfx('clash_crack', { volume: 0.3, rate: 1.9 }));
    const eg = frame(s, 0, 1.228, -0.42);
    const skull = parts(s, eg);
    const alloy = '*#8997AE';
    const cheeks = new THREE.Group();
    eg.add(cheeks);
    skull.ball('*#3D3A50', [0, 0.021, -0.222], [0.323, 0.341, 0.208], cheeks);
    skull.cut(alloy, [0, 0.157, -0.098], [[-0.246, 0.028], [-0.184, 0.184], [0, 0.232], [0.184, 0.184],
      [0.246, 0.028], [0, -0.11]], 0.145, cheeks);
    skull.rod('+#DC2224', [0, 0.111, 0.008], [0, 0.307, 0.007], 0.021, 0.007, cheeks);
    for (const d of [-1, 1]) {
      skull.rod('*#55637A', [d * 0.067, 0.078, -0.025], [d * 0.166, 0.302, -0.021], 0.028, 0.017, cheeks);
      skull.rod('*#CCD7E7', [d * 0.087, 0.089, -0.014], [d * 0.215, 0.217, -0.031], 0.015, 0.007, cheeks);
      skull.rod('+#D9301A', [d * 0.213, 0.115, -0.021], [d * 0.252, 0.178, -0.077], 0.009, 0.016, cheeks);
      const mandible = new THREE.Group();
      cheeks.add(mandible);
      mandible.scale.x = d;
      skull.cut('*#A6B0BB', [0.169, -0.121, -0.076], [[0, -0.209], [0.191, -0.141], [0.333, 0.207],
        [0.114, 0.037], [0.076, -0.098]], 0.105, mandible);
      skull.rod('+#FF2C1D', [0.013, -0.192, 0], [0.115, -0.125, -0.019], 0.016, 0.028, mandible);
      skull.rod(alloy, [0.244, -0.031, -0.144], [0.353, 0.277, -0.164], 0.058, 0.035, mandible);
      skull.ball('*#3F4853', [0.294, -0.036, -0.165], [0.087, 0.163, 0.128], mandible);
      skull.rod('+#FF3D28', [0.298, -0.164, -0.075], [0.339, 0.149, -0.102], 0.015, 0.008, mandible);
      s.tl.fromTo(mandible.rotation, { z: -0.429 }, { z: 0.034, duration: 0.146, ease: 'power2.in' }, 0.487);
      s.tl.to(mandible.rotation, { z: -0.165, duration: 0.081, yoyo: true, repeat: 1 }, 0.688);
      for (let j = 0; j < 3; j++) {
        const drone = new THREE.Group();
        eg.add(drone);
        const t = 0.307 + 0.088 * j + 0.037 * d;
        const w = d * s.fit(1.379 - j * 0.212, 0.967 - j * 0.054);
        const y = -1.771 + 0.613 * j;
        drone.position.set(w, y - 0.927, -0.717);
        skull.ball('*#354054', [0, 0.036, 0], [0.164, 0.149, 0.164], drone);
        skull.rod('*#9CACC0', [0, -0.096, 0.102], [0, -0.019, 0.115], 0.039, 0.019, drone);
        skull.box('*#7F8CA5', [0, 0.117, 0.126], [0.143, 0.056, 0.051], drone);
        skull.box(alloy, [0, -0.103, 0], [0.207, 0.143, 0.191], drone);
        skull.box('+#FC2225', [0, 0.067, 0.164], [0.226, 0.024, 0.022], drone);
        for (const j of [-1, 1]) {
          skull.rod(alloy, [0.131 * j, 0, 0], [0.243 * j, 0.194, -0.06], 0.077, 0.013, drone);
          skull.rod('+#F04221', [0.072 * j, -0.104, 0], [0.072 * j, -0.353, -0.034], 0.036, 0.002, drone);
        }
        popIn(s, drone, t, 0.164);
        s.tl.to(drone.position, { y, z: 0.139, duration: 0.326, ease: 'power2.out' }, t);
        s.tl.fromTo(drone.rotation, { y: d * 1.55, z: d * 0.823 }, { y: -0.327 * d, z: 0.152 * d, duration: 0.274, ease: 'back.out(1.11)' }, t);
        s.tl.to(drone.position, { x: 1.162 * w, y: y + 0.764, z: 0.713, duration: 0.226, ease: 'power2.in' }, 0.829 + j * 0.027);
      }
    }
    popIn(s, cheeks, 0.328, 0.217);
    const eye = glowMat(s, '#FF2A1A', { intensity: 3.6 });
    for (const sx of [-1, 1]) {
      const e = prop(s, new THREE.PlaneGeometry(0.17, 0.034), eye.material, undefined, eg);
      e.position.x = sx * 0.15;
      e.rotation.z = sx * 0.2;
      e.scale.y = 0.001;
      s.tl.to(e.scale, { y: 1, duration: 0.05, ease: 'power2.out' }, 0.56);
    }
    s.tl.to(eye.intensity, { value: 7, duration: 0.04, yoyo: true, repeat: 3 }, 0.56);
    s.at(0.56, () => {
      s.fx.light(s.p(0, 1.12, -0.2), { color: '#FF2A1A', intensity: 4, duration: 0.35, distance: 4 });
      burst(s, {
        count: 17,
        at: s.p(0, 0.3, -0.5),
        spread: [1.9, 0.8, 0.2],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
        life: [0.6, 1.0],
        size: [0.023, 0.058],
        color: ['#FF2A1A', '#FF6A50'],
        drag: 1,
        gravity: -0.4,
        shape: 'dot',
        intensity: 4,
      });
      s.fx.sfx('vfx_glitch', { volume: 0.3, rate: 0.65 });
    });
    word(s, 'NO STRINGS ON ME', { t: 0.64, where: 'below', w: 1.6, fill: '#F2F4F6', stroke: '#5A0A0A', halo: '#D32F2F', hold: 0.34 });
    s.drop(box, 0.607, 0.052);
    s.drop(eg, 0.95, 0.15);
  },

  // Samus Aran — the Morph Ball rolls across the pedestal and lays a pulsing bomb that blows; her visor HUD flashes «ENERGY 99» with full tanks.
  'samus-aran': (s) => {
    const g = floorFrame(s);
    const R = 0.202;
    const Z = 0.311;
    const ball = new THREE.Group();
    ball.position.set(-1.051, R, Z);
    g.add(ball);
    const roll = new THREE.Group();
    ball.add(roll);
    const shell = parts(s, roll);
    const orange = solidMat(s, '#EF5A14', { metal: 0.6, rough: 0.266, emissive: '#88200A' });
    shell.ball('*#3E3036', [0, 0, 0], [R * 0.961, R * 0.961, R * 0.961]);
    for (let i = 0; i < 6; i++) {
      const petal = new THREE.Group();
      roll.add(petal);
      petal.rotation.y = TAU * i / 6;
      prop(s, new THREE.SphereGeometry(R, 8, 14, 0.043, TAU / 6 - 0.086, 0.491, Math.PI - 0.982), orange, undefined, petal);
      if (i < 3) shell.ring('+#7DFF45', [0, 0, 0], R * 0.966, 0.005, petal);
    }
    for (const sign of [-1, 1]) {
      shell.ring('*#FFA927', [0, 0.849 * sign * R, 0], 0.097, 0.018).rotation.x = Math.PI / 2;
      shell.rod('*#BF3020', [0, sign * 0.855 * R, 0], [0, sign * R, 0], 0.077, 0.051);
      shell.ring('+#78FD46', [0, sign * R, 0], 0.042, 0.009).rotation.x = Math.PI / 2;
      shell.ball('+#CEFF8C', [0, sign * R, 0], [0.026, 0.011, 0.026]);
    }
    roll.rotation.order = 'ZXY';
    roll.rotation.x = 0.62;
    popIn(s, ball, 0, 0.104, 1, 'power2.out');
    const BX = -0.398;
    const m = { t: 0 };
    // Rolling circumference sets the shell angle up to takeoff. Reverse
    // over the dropped bomb, then keep the last spin throughout free flight.
    s.tl.to(m, { t: 1.073, duration: 1.073, ease: 'none', onUpdate: () => {
      if (m.t < 0.53) {
        const d = (m.t - 0.306) / 0.306;
        ball.position.x = 0.367 - 1.418 * d * d;
        ball.position.y = R + 0.171 * Math.max(0, 1 - ((m.t - 0.092) / 0.088) ** 2) + 0.141 * Math.max(0, 1 - ((m.t - 0.53) / 0.064) ** 2);
        roll.rotation.z = -(ball.position.x + 1.051) / R;
      } else {
        const u = (m.t - 0.53) / 0.458;
        ball.position.x = BX - s.fit(0.656, 0.463) * u;
        ball.position.y = R + Math.max(0, 0.141 * (1 - u) + 4.392 * u * (1 - u)) + Math.max(0, 2.851 * (u - 1) * (1.223 - u));
        roll.rotation.z = -(BX + 1.051) / R + u * TAU * 1.116;
      }
    } }, 0);
    const bomb = new THREE.Group();
    bomb.position.set(BX, 0.071, Z);
    g.add(bomb);
    const charge = parts(s, bomb);
    charge.ball('+#B6FDFF', [0, 0, 0], [0.059, 0.059, 0.059]);
    charge.ring('*#237991', [0, 0, 0], 0.057, 0.012).rotation.x = 1.57;
    charge.ring('+#33A9F2', [0, 0, 0], 0.066, 0.008);
    popIn(s, bomb, 0.092, 0.065, 1, 'power2.out');
    s.tl.to(bomb.scale, { x: 1.411, y: 1.411, z: 1.411, duration: 0.059, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.172);
    s.at(0.092, () => s.fx.sfx('ui_hover', { volume: 0.45, rate: 0.55 }));
    s.at(0.986, () => {
      const p = wp(g, ball.position.x, 0.027, Z);
      sparks(s, p, { count: 15, color: ['#C2FA56', '#FC731B'], speed: [0.71, 1.931] });
      s.fx.shockwave(p, { radius: 0.367, duration: 0.181, facing: 'y', color: '#A8FD40' });
    });
    s.at(0.53, () => {
      bomb.visible = false;
      const p = wp(g, BX, 0.06, Z);
      s.fx.sphere(p, { color: '#E1F5FE', radius: 0.24, duration: 0.28, mode: 'energy', intensity: 3 });
      s.fx.shockwave(wp(g, BX, 0.02, Z), { color: '#9BE7FF', radius: 0.55, duration: 0.3, facing: 'y', intensity: 2.4 });
      sparks(s, p, { count: 20, color: ['#FFFFFF', '#9BE7FF', '#FFD54F'], speed: [2, 4.5] });
      s.fx.light(p, { color: '#BFEFFF', intensity: 5, duration: 0.25, distance: 3 });
      s.fx.sfx('vfx_impact', { volume: 0.4, rate: 1.7 });
    });
    emblem(s, drawEnergyHud, { t: 0.6, at: s.p(s.fit(1.05, 0.781), 1.031, 0.093), w: s.fit(1.039, 0.843), aspect: 0.42, blend: 'add', hold: 0.36, pop: 0.1, ease: 'power3.out' });
    s.drop(g, 1.024, 0.162);
  },
};

export default SET;
