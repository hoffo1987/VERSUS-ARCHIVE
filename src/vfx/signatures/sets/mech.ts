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

/** A spectral clawed demon arm reaching in from the right (additive blue). Canvas units: 100 × 75. */
const drawDevilArm: Draw = (c, w) => {
  const u = w / 100;
  const finger = (bx: number, by: number, tx: number, ty: number, wd: number): void => {
    const dx = tx - bx;
    const dy = ty - by;
    const L = Math.hypot(dx, dy) || 1;
    const ox = (-dy / L) * wd;
    const oy = (dx / L) * wd;
    c.beginPath();
    c.moveTo((bx + ox) * u, (by + oy) * u);
    c.quadraticCurveTo(((bx + tx) / 2 + ox) * u, ((by + ty) / 2 + oy - 4) * u, tx * u, ty * u);
    c.quadraticCurveTo(((bx + tx) / 2 - ox * 0.4) * u, ((by + ty) / 2 - oy * 0.4 - 2) * u, (bx - ox) * u, (by - oy) * u);
    c.closePath();
    c.fill();
  };
  const hand = (k: number, fill: string, arm: boolean): void => {
    if (arm) {
      // tapered forearm fading out well before the canvas edge (no squared-off cut)
      const fade = c.createLinearGradient(62 * u, 0, 86 * u, 0);
      fade.addColorStop(0, 'rgba(70,150,255,0.45)');
      fade.addColorStop(1, 'rgba(70,150,255,0)');
      c.fillStyle = fade;
      poly(c, [
        [88 * u, 34 * u],
        [62 * u, 30 * u],
        [62 * u, 52 * u],
        [88 * u, 46 * u],
      ]);
      c.fill();
    }
    c.fillStyle = fill;
    c.beginPath();
    c.ellipse(56 * u, 41 * u, 13 * k * u, 12 * k * u, 0, 0, TAU);
    c.fill();
    finger(47, 31, 12, 18, 3.6 * k);
    finger(45, 38, 6, 33, 3.6 * k);
    finger(45, 45, 8, 49, 3.4 * k);
    finger(47, 51, 16, 63, 3.0 * k);
    finger(57, 30, 42, 8, 3.4 * k);
  };
  glow(c, '#2F7DFF', 22, () => hand(1, 'rgba(70,150,255,0.8)', true));
  hand(0.42, 'rgba(210,235,255,0.6)', false);
};

/** A steel forearm giving a thumbs-up, the heat of the pool creeping up from below. Canvas units: 100 × 160. */
const drawThumb: Draw = (c, w, h) => {
  c.save();
  c.scale(w / 100, h / 160);
  const metal = c.createLinearGradient(0, 0, 100, 0);
  metal.addColorStop(0, '#3C4147');
  metal.addColorStop(0.45, '#A3AAB1');
  metal.addColorStop(1, '#3C4147');
  c.fillStyle = metal;
  c.fill(new Path2D('M32 102 L68 102 L71 160 L29 160 Z'));
  c.fill(new Path2D('M26 60 L74 60 Q82 60 82 70 L82 96 Q82 106 72 106 L30 106 Q20 106 20 96 L20 68 Q20 60 26 60 Z'));
  c.fill(new Path2D('M30 64 L30 20 Q30 10 40 10 Q50 10 50 20 L50 64 Z'));
  c.strokeStyle = 'rgba(20,22,26,0.7)';
  c.lineWidth = 2;
  for (const y of [72, 84, 96]) {
    c.beginPath();
    c.moveTo(52, y);
    c.lineTo(80, y);
    c.stroke();
  }
  c.globalCompositeOperation = 'source-atop';
  const heat = c.createLinearGradient(0, 160, 0, 88);
  heat.addColorStop(0, 'rgba(255,120,30,0.95)');
  heat.addColorStop(1, 'rgba(255,120,30,0)');
  c.fillStyle = heat;
  c.fillRect(0, 0, 100, 160);
  c.restore();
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
    pod.scale.setScalar(1.8);
    const shell = solidMat(s, '#D2CBB8', { metal: 0.3, rough: 0.45 });
    prop(s, new THREE.BoxGeometry(0.11, 0.17, 0.1), shell, undefined, pod);
    for (const x of [-0.075, 0.075]) {
      const arm = prop(s, new THREE.BoxGeometry(0.035, 0.12, 0.07), shell, undefined, pod);
      arm.position.set(x, -0.035, 0);
    }
    const flash = glowMat(s, '#FFF6E0', { intensity: 3, opacity: 0 });
    const mz = prop(s, new THREE.CircleGeometry(0.035, 12), flash.material, undefined, pod);
    mz.position.set(0.075, 0.03, 0.06);
    const home = s.p(1.02, 0.66, 0.2);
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
    const marks = [s.p(1.3, 0.5, 0.05), s.p(-1.32, -0.32, 0.05)];
    const markMeshes = marks.map((p, i) => {
      const mat = spriteMat(s, tex, { blend: 'add', opacity: 0 });
      const m = prop(s, new THREE.PlaneGeometry(0.34, 0.34), mat, p, box);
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
      { from: s.p(2.0, -0.5, 1.3), t: 0.3 },
      { from: s.p(-2.1, -1.3, 1.2), t: 0.42 },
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
      const dir = to.clone().sub(from).normalize();
      arrow.quaternion.setFromUnitVectors(UP, dir);
      fly(s, arrow, {
        from,
        to: to.clone().addScaledVector(dir, -0.24),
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
          s.fx.tween(arrow.rotation, { z: arrow.rotation.z + 0.06, duration: 0.04, yoyo: true, repeat: 3 });
        },
      });
    });
    s.drop(box, 0.84, 0.12);
  },

  // Dr. Eggman — his checkered wrecking ball swings in from the upper left at the slab until a blue blur streaks through and smashes it
  // beside the slab (never behind it): «I HATE THAT HEDGEHOG!».
  'dr-eggman': (s) => {
    const g = frame(s, 0, 2.3, -0.5);
    const swing = new THREE.Group();
    g.add(swing);
    const L = 1.95;
    const BR = 0.27;
    const chain = prop(s, new THREE.CylinderGeometry(0.016, 0.016, L - BR, 6), solidMat(s, '#3A3D42', { metal: 0.8, rough: 0.4 }), undefined, swing);
    chain.position.y = -(L - BR) / 2;
    const ball = s.fx.add(
      new THREE.Mesh(checkerSphere(BR, 12, 8), [solidMat(s, '#1A1A1C', { metal: 0.5, rough: 0.35 }), solidMat(s, '#EEEEEE', { metal: 0.45, rough: 0.35 })]),
      swing,
    );
    ball.position.y = -L;
    ball.frustumCulled = false;
    // falls from the upper left; smashed at x ≈ −0.95, y ≈ 0.6 (clear of the slab's left edge, below the HUD band)
    const HIT = 0.38;
    swing.rotation.z = -1.1;
    s.tl.to(swing.rotation, { z: -0.51, duration: HIT, ease: 'sine.in' }, 0);
    s.tl.to(ball.rotation, { y: 3, duration: HIT, ease: 'none' }, 0);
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
    s.drop(g, HIT + 0.04, 0.16);
    word(s, 'I HATE THAT HEDGEHOG!', { t: 0.44, where: 'below', w: 1.65, fill: '#FBC02D', stroke: '#B71C1C', skew: -0.12, hold: 0.42 });
  },

  // Fox McCloud — a swept-wing fighter screams over the slab doing a barrel roll with twin wingtip contrails; a blue hexagonal Reflector flares behind.
  'fox-mccloud': (s) => {
    const ship = s.fx.add(new THREE.Group());
    ship.quaternion.copy(s.fx.camera.quaternion);
    const roll = new THREE.Group();
    ship.add(roll);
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
    fly(s, ship, { from: s.p(-2.1, 0.86, -0.1), to: s.p(2.2, 1.22, 0.25), dur: 0.46, arc: 0.05, ease: 'none' });
    s.tl.to(roll.rotation, { x: TAU, duration: 0.24, ease: 'power1.inOut' }, 0.1);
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
    const muzzle = s.p(-1.2, -0.98, 0.15);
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
    fly(s, shot, { from: muzzle, to: s.p(2.5, -0.98, 0.15), t: 0.38, dur: 0.24, ease: 'power1.in', trail: { color: '#FFF59D', width: 0.14, length: 10, intensity: 1.8 } });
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
      s.fx.light(muzzle, { color: '#FFF59D', intensity: 4, duration: 0.2, distance: 3 });
      s.fx.shake(0.08);
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.35 });
    });
    s.drop(orb, 0.4, 0.02);
    s.drop(shot, 0.62, 0.04);
  },

  // Din Djarin — a gauntlet volley of Whistling Birds arcs out around the slab and pops in a ring of tiny blasts; beskar glints: «Questa è la Via.»
  'din-djarin': (s) => {
    const origin = s.p(-1.1, -0.78, 0.2);
    glint(s, origin, { color: '#E8EEF2', size: 0.3 });
    const box = s.fx.add(new THREE.Group());
    [168, 130, 94, 58, 22, -14].forEach((deg, i) => {
      const a = (deg * Math.PI) / 180;
      const tgt = s.p(Math.cos(a) * 1.42, Math.sin(a) * 1.12 + 0.12, -0.3);
      const dart = prop(s, new THREE.SphereGeometry(0.024, 8, 6), glowMat(s, '#FFE6B0', { intensity: 3 }).material, undefined, box);
      fly(s, dart, {
        from: origin,
        to: tgt,
        t: 0.03 + i * 0.035,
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
    s.at(0.03, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 2.1 }));
    s.at(0.27, () => s.fx.sfx('vfx_impact', { volume: 0.3, rate: 1.6 }));
    s.drop(box, 0.5, 0.05);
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
        s.p(sx * 1.15, sy * 1.05 + 0.1, -0.15),
        s.p(sx * 1.38, sy * 0.8 + 0.08, 0.12),
      );
      const geo = ribTube(curve, TUB, RAD, 0.043);
      geo.setDrawRange(0, 0);
      prop(s, geo, metal, undefined, box);
      const claw = s.fx.add(new THREE.Group(), box);
      const head = prop(s, new THREE.ConeGeometry(0.065, 0.14, 3, 1, true), clawMat, undefined, claw);
      head.position.y = 0.075;
      head.rotation.y = 0.5;
      const ring = prop(s, new THREE.TorusGeometry(0.048, 0.012, 6, 18), red.material, undefined, claw);
      ring.rotation.x = Math.PI / 2;
      claw.scale.setScalar(0.001);
      claws.push(claw);
      const st = { u: 0 };
      const upd = (): void => {
        const u = Math.min(1, Math.max(0.001, st.u));
        geo.setDrawRange(0, Math.floor(u * TUB) * RAD * 6);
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
    box.position.set(0.62, 0, 0.36);
    box.rotation.y = -0.45;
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
    const inner = glowMat(s, kg, { intensity: 2.4, opacity: 0 });
    const mouth = prop(s, new THREE.PlaneGeometry(0.22, 0.16), inner.material, undefined, box);
    mouth.rotation.x = -Math.PI / 2;
    mouth.position.y = 0.152;
    const crys = glowMat(s, kg, { intensity: 2 });
    const crystals = (
      [
        [-0.05, 0.0, 0.2],
        [0.045, 0.03, -0.25],
        [0.0, -0.04, 0.05],
      ] as const
    ).map(([x, z, tilt]) => {
      const m = prop(s, new THREE.OctahedronGeometry(0.055), crys.material, undefined, box);
      m.scale.set(0.55, 1.9, 0.55);
      m.position.set(x, 0.06, z);
      m.rotation.z = tilt;
      return m;
    });
    popIn(s, box, 0, 0.14, 1.5, 'back.out(2)');
    s.tl.to(hinge.rotation, { x: -1.95, duration: 0.2, ease: 'back.out(1.6)' }, 0.14);
    s.tl.to(inner.opacity, { value: 1, duration: 0.1 }, 0.16);
    crystals.forEach((m, i) => s.tl.to(m.position, { y: 0.24 + i * 0.03, duration: 0.26, ease: 'power3.out' }, 0.18 + i * 0.03));
    s.at(0.14, () => s.fx.sfx('ui_reroll', { volume: 0.35, rate: 0.8 }));
    s.at(0.2, () => {
      const p = wp(box, 0, 0.3, 0);
      s.fx.light(p, { color: kg, intensity: 2.5, duration: 0.6, distance: 4, attack: 0.1 });
      motes(s, p, { color: [kg, '#D8FFD0'], count: 20, spread: 0.12, speed: [0.3, 1], gravity: -0.6 });
    });
    s.at(0.42, () => {
      const p = wp(box, 0, 0.3, 0);
      s.fx.shockwave(wp(box, 0, 0.02, 0), { color: kg, radius: 1.0, duration: 0.38, facing: 'y', intensity: 2.4 });
      s.fx.shock(p, { strength: 0.012, radius: 0.35, duration: 0.4 });
      sparks(s, p, { count: 16, color: [kg, '#FFFFFF'], speed: [1.2, 3] });
      s.fx.sfx('mythic_glass', { volume: 0.3, rate: 0.75 });
    });
    s.tl.to(crys.intensity, { value: 4, duration: 0.06, yoyo: true, repeat: 1 }, 0.42);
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
    // the thumb stands a little nearer the camera than the pool's centre so its silhouette isn't lost in the glow
    const TZ = PZ + 0.12;
    const thumb = sprite(s, { draw: drawThumb, w: 0.45, aspect: 1.6, px: 160, at: wp(g, PX, 0.3, TZ), blend: 'alpha', opacity: 0 });
    s.tl.to(thumb.mat, { opacity: 1, duration: 0.06 }, 0.38);
    const sunk = wp(g, PX, -0.42, TZ);
    s.tl.to(thumb.obj.position, { x: sunk.x, y: sunk.y, z: sunk.z, duration: 0.5, ease: 'power1.in' }, 0.44);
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
    s.drop(thumb.obj, 0.94, 0.06);
    s.drop(g, 0.98, 0.16);
  },

  // Vision — the Mind Stone kindles above the slab and fires a golden beam; then magenta and green density echoes phase out through the slab sideways.
  vision: (s) => {
    const gold = '#FFD54F';
    const gemAt = s.p(0, 1.04, 0.12);
    const gg = s.fx.add(new THREE.Group());
    gg.position.copy(gemAt);
    const gem = prop(s, new THREE.OctahedronGeometry(0.075), glowMat(s, gold, { intensity: 3.2 }).material, undefined, gg);
    gem.scale.set(0.8, 1.15, 0.5);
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
      s.fx.sfx('vfx_stealth', { volume: 0.35, rate: 0.85 });
    });
    s.drop(gg, 0.62, 0.15);
  },

  /* ── epics: small set pieces ─────────────────────────────────────────── */

  // BT-7274 — a Titanfall beacon marks the pedestal, the Titan's chassis slams down beside the slab, and his HUD lists the three Protocols, then «FIDATI DI ME.»
  'bt-7274': (s) => {
    const amber = '#FFB300';
    const g = floorFrame(s);
    const MX = 0.82;
    const MZ = -0.3;
    /** BT lands a little further out than the beacon's centre so his broad frame clears the slab's right edge. */
    const BX = 1.0;
    const mark = sprite(s, { draw: drawReticle, w: 0.85, floor: true, at: wp(g, MX, 0.004, MZ), blend: 'add', opacity: 0 });
    s.tl.to(mark.mat, { opacity: 1, duration: 0.08 }, 0);
    s.tl.to(mark.mesh.rotation, { z: 2.2, duration: 0.9, ease: 'power1.out' }, 0);
    s.at(0.02, () => s.fx.pillar(wp(g, MX, 0, MZ), { color: amber, radius: 0.05, height: 2.8, duration: 0.34, intensity: 2.4 }));
    const bt = new THREE.Group();
    const BS = 1.35;
    bt.position.set(BX, 2.6, MZ);
    bt.rotation.y = -0.35;
    bt.scale.setScalar(BS);
    bt.visible = false;
    g.add(bt);
    // Titan silhouette (front profile, extruded): two legs, a boxy hull, arms hanging from broad shoulders
    const D = 0.28;
    const bodyGeo = shapeGeo(
      [
        [-0.2, 0],
        [-0.05, 0],
        [-0.05, 0.18],
        [0.05, 0.18],
        [0.05, 0],
        [0.2, 0],
        [0.17, 0.24],
        [0.21, 0.26],
        [0.21, 0.46],
        [0.25, 0.46],
        [0.25, 0.2],
        [0.35, 0.2],
        [0.36, 0.52],
        [0.33, 0.64],
        [0.1, 0.66],
        [-0.1, 0.66],
        [-0.33, 0.64],
        [-0.36, 0.52],
        [-0.35, 0.2],
        [-0.25, 0.2],
        [-0.25, 0.46],
        [-0.21, 0.46],
        [-0.21, 0.26],
        [-0.17, 0.24],
      ],
      D,
    );
    bodyGeo.translate(0, 0.33, 0);
    prop(s, bodyGeo, solidMat(s, '#8A9AA4', { metal: 0.6, rough: 0.42, emissive: '#26313A', emissiveIntensity: 1 }), undefined, bt);
    const hatch = prop(s, new THREE.BoxGeometry(0.28, 0.2, 0.02), solidMat(s, '#8C9BA3', { metal: 0.65, rough: 0.38 }), undefined, bt);
    hatch.position.set(0, 0.4, D / 2 + 0.01);
    const optic = prop(s, new THREE.CircleGeometry(0.06, 24), glowMat(s, '#8FDBFF', { intensity: 3.4 }).material, undefined, bt);
    optic.position.set(0, 0.41, D / 2 + 0.022);
    const stripe = prop(s, new THREE.PlaneGeometry(0.56, 0.026), glowMat(s, amber, { intensity: 2 }).material, undefined, bt);
    stripe.position.set(0, 0.585, D / 2 + 0.004);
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
    s.tl.to(
      bt.scale,
      {
        keyframes: [
          { x: 1.05 * BS, y: 0.86 * BS, z: 1.05 * BS, duration: 0.04 },
          { x: BS, y: BS, z: BS, duration: 0.12, ease: 'back.out(3)' },
        ],
      },
      0.32,
    );
    const hud = frame(s, -2.72, 0.8, 0.2);
    hudLines(s, hud, ['PROTOCOLLO 1 · LINK AL PILOTA', 'PROTOCOLLO 2 · LA MISSIONE', 'PROTOCOLLO 3 · PROTEGGI IL PILOTA', '> FIDATI DI ME.'], {
      w: 1.7,
      lineH: 0.15,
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
    // pushed back far enough that the band's near arc (z ≈ −0.45) passes behind the slab foot, never across it
    const g = frame(s, 0, 0.18, -2.1);
    const tilt = new THREE.Group();
    tilt.rotation.set(0.55, 0, -0.16);
    g.add(tilt);
    const spin = new THREE.Group();
    tilt.add(spin);
    const R = 1.95;
    const hullMat = solidMat(s, '#A7AFB5', { metal: 0.85, rough: 0.3, opacity: 0 });
    prop(s, new THREE.CylinderGeometry(R, R, 0.13, 112, 1, true), hullMat, undefined, spin);
    const land = glowMat(s, '#6FB58A', { intensity: 1.25, opacity: 0, blend: 'alpha' });
    prop(s, new THREE.CylinderGeometry(R - 0.015, R - 0.015, 0.1, 112, 1, true), land.material, undefined, spin);
    g.scale.setScalar(0.82);
    s.tl.to(g.scale, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'power2.out' }, 0);
    s.tl.to(hullMat, { opacity: 1, duration: 0.22 }, 0);
    s.tl.to(land.opacity, { value: 0.85, duration: 0.22 }, 0);
    s.tl.to(spin.rotation, { y: 0.9, duration: 1.0, ease: 'none' }, 0);
    s.at(0, () => s.fx.sfx('vfx_cosmic', { volume: 0.32, rate: 0.8 }));
    s.at(0.14, () => glint(s, s.p(-1.62, 0.5, -1.0), { color: '#FFF4D6', size: 0.6 }));
    // shield: a fresnel shell (clear in the middle) flickers twice, then the recharge runs up both edges
    const sh = frame(s, 0, 0, 0.02);
    const shield = glowMat(s, '#FFC94A', { intensity: 1.0, opacity: 0, fresnel: true });
    const shell = prop(s, new THREE.SphereGeometry(1, 28, 18), shield.material, undefined, sh);
    shell.scale.set(0.68, 0.98, 0.5);
    s.tl.set(shield.opacity, { value: 0.55 }, 0.32);
    s.tl.set(shield.opacity, { value: 0 }, 0.37);
    s.tl.set(shield.opacity, { value: 0.55 }, 0.43);
    s.tl.to(shield.opacity, { value: 0, duration: 0.12, ease: 'power2.in' }, 0.47);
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
    s.drop(sh, 0.62, 0.02);
    s.drop(g, 0.98, 0.2);
  },

  // Nero — the Red Queen revs three times (EX gauge filling, flame jets, the blade heating) and the spectral Devil Bringer claw reaches round the slab and grabs.
  'nero-dmc': (s) => {
    const g = frame(s, -1.32, -0.15, 0.12);
    const lean = new THREE.Group();
    lean.rotation.z = 0.25;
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
    const pips = [-0.065, 0, 0.065].map((x) => {
      const h = glowMat(s, '#FF3D1F', { intensity: 3, opacity: 0.15 });
      const m = prop(s, new THREE.PlaneGeometry(0.045, 0.035), h.material, undefined, lean);
      m.position.set(x, 0, 0.04);
      return h;
    });
    popIn(s, g, 0, 0.12, 1, 'back.out(2)');
    const v = new THREE.Vector3();
    const exhaust = s.p(-1, -0.25, 0.25).sub(s.center);
    [0.06, 0.18, 0.3].forEach((t, k) => {
      s.at(t, () => {
        wp(lean, -0.13, 0, 0, v);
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
      s.tl.to(bladeMat, { emissiveIntensity: 0.32 * k, duration: 0.05 }, t);
      s.tl.to(lean.rotation, { z: 0.31, duration: 0.03, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
    });
    s.at(0.06, () => s.fx.sfx('mythic_drill', { volume: 0.3, rate: 1.5 }));
    // the Devil Bringer: a ghostly blue claw reaching round the slab from behind, then the grab
    const hand = sprite(s, { draw: drawDevilArm, w: 1.35, aspect: 0.75, at: s.p(1.85, 0.25, -0.5), blend: 'add', opacity: 0 });
    const reach = s.p(1.05, 0.3, -0.5);
    s.tl.to(hand.mat, { opacity: 1, duration: 0.1 }, 0.4);
    s.tl.to(hand.obj.position, { x: reach.x, y: reach.y, z: reach.z, duration: 0.16, ease: 'power3.out' }, 0.4);
    s.tl.to(hand.obj.scale, { x: 0.8, y: 0.9, duration: 0.06, ease: 'power2.in' }, 0.56);
    s.tl.to(hand.obj.scale, { x: 1, y: 1, duration: 0.15, ease: 'back.out(2)' }, 0.62);
    s.at(0.56, () => {
      const p = s.p(0.62, 0.3, -0.3);
      s.fx.shockwave(p, { color: '#4FA8FF', radius: 0.45, duration: 0.25, facing: 'camera', intensity: 2.4 });
      motes(s, p, { color: ['#4FA8FF', '#BFE0FF'], count: 22, spread: 0.3, speed: [0.4, 1.4] });
      s.fx.light(p, { color: '#4FA8FF', intensity: 4, duration: 0.25, distance: 4 });
      s.fx.sfx('vfx_shadow', { volume: 0.35, rate: 1.3 });
    });
    s.drop(hand.obj, 0.82, 0.18);
    s.drop(g, 0.8, 0.15);
  },

  // Iron Man — eight armour plates fly in and lock around the slab with glowing seams, then twin repulsors charge in the lower corners and blast outwards.
  'iron-man': (s) => {
    const g = frame(s);
    const red = solidMat(s, '#B11226', { metal: 0.85, rough: 0.25, emissive: '#FFC850', emissiveIntensity: 0 });
    const gold = solidMat(s, '#E7B13A', { metal: 0.95, rough: 0.2, emissive: '#FFC850', emissiveIntensity: 0 });
    const D = 0.17;
    const SPIN = TAU / D;
    for (let k = 0; k < 8; k++) {
      const a = (k * TAU) / 8 + TAU / 16;
      const x = Math.cos(a) * 1.3;
      const y = Math.sin(a) * 1.1 + 0.02;
      const plate = prop(s, new THREE.BoxGeometry(0.25, 0.1, 0.035), k % 4 === 1 ? gold : red, undefined, g);
      plate.rotation.z = a + Math.PI / 2;
      fly(s, plate, {
        from: [x * 2.6, y * 2.6, 0.8],
        to: [x, y, 0.06],
        t: k * 0.026,
        dur: D,
        ease: 'power3.in',
        spin: [SPIN, 0, SPIN],
        onArrive: () => sparks(s, wp(g, x, y, 0.08), { count: 6, color: ['#FFE8A0', '#FFFFFF'], speed: [1, 2.6] }),
      });
    }
    s.at(0.14, () => s.fx.sfx('ui_swap', { volume: 0.4, rate: 1.25 }));
    s.tl.to([red, gold], { emissiveIntensity: 1.3, duration: 0.06 }, 0.36);
    s.tl.to([red, gold], { emissiveIntensity: 0.25, duration: 0.3, ease: 'power2.out' }, 0.42);
    const pulses = ([-1, 1] as const).map((sx) => {
      const h = glowMat(s, '#DFF6FF', { intensity: 3 });
      const disc = prop(s, new THREE.CircleGeometry(0.09, 24), h.material, undefined, g);
      disc.position.set(sx * 1.46, -0.86, 0.12);
      disc.scale.setScalar(0.001);
      s.tl.to(disc.scale, { x: 1, y: 1, z: 1, duration: 0.1, ease: 'power2.out' }, 0.38);
      s.tl.to(h.intensity, { value: 7, duration: 0.05, yoyo: true, repeat: 1 }, 0.48);
      return sx;
    });
    s.at(0.48, () => {
      for (const sx of pulses) {
        const a = wp(g, sx * 1.46, -0.86, 0.12);
        s.fx.beam(a, wp(g, sx * 2.9, -1.95, 0.5), { color: '#BFE9FF', width: 0.09, duration: 0.22, intensity: 5, attack: 0.02 });
        glint(s, a, { color: '#FFFFFF', size: 0.5 });
      }
      s.fx.light(s.p(0, -0.9, 0.6), { color: '#BFE9FF', intensity: 5, duration: 0.25, distance: 5 });
      s.fx.shake(0.12);
      s.fx.sfx('mythic_laser', { volume: 0.4, rate: 1.15 });
    });
    s.drop(g, 0.9, 0.16);
  },

  // Magneto — steel I-beams and rebar tear off the pedestal, orbit the slab inside his crimson field (the archive's slabs tug in their wells) and are flung away.
  magneto: (s) => {
    const steel = solidMat(s, '#8A9097', { metal: 0.95, rough: 0.32 });
    const rust = solidMat(s, '#6F5A4E', { metal: 0.7, rough: 0.55 });
    const box = s.fx.add(new THREE.Group());
    const geos: THREE.BufferGeometry[] = [iBeam(0.44), rebar(0.5), iBeam(0.36), rebar(0.42), iBeam(0.5), rebar(0.46)];
    const N = geos.length;
    const items = geos.map((geo, i) => prop(s, geo, i % 2 ? rust : steel, undefined, box));
    const fr = new THREE.Vector3(s.right.x, 0, s.right.z).normalize();
    const ff = new THREE.Vector3(s.toCam.x, 0, s.toCam.z).normalize();
    const starts = items.map((m, i) => {
      const a = (i / N) * TAU + 0.4;
      const p = s.disc.clone().addScaledVector(fr, Math.cos(a) * 0.72).addScaledVector(ff, Math.sin(a) * 0.55);
      p.y = s.disc.y + 0.04;
      m.position.copy(p);
      m.rotation.set(0, i * 1.1, 0);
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
          const r = 1.3 + fling * fling * 4;
          for (let i = 0; i < N; i++) {
            const ang = (i / N) * TAU + W * T;
            const sn = Math.sin(ang);
            pos
              .copy(c0)
              .addScaledVector(s.right, Math.cos(ang) * r)
              .addScaledVector(s.toCam, sn * r * 0.45)
              .addScaledVector(s.up, -sn * r * 0.73 + Math.sin(ang * 2 + i) * 0.08);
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
    const fieldHs = (
      [
        ['#E0457B', 1.3, 0.0],
        ['#9C6BD8', 1.48, 0.22],
      ] as const
    ).map(([col, r, dz]) => {
      const h = glowMat(s, col, { intensity: 2.2, opacity: 0 });
      const ring = prop(s, new THREE.TorusGeometry(1, 0.007, 6, 96), h.material, undefined, fg);
      ring.rotation.set(2.59, 0, dz);
      ring.scale.set(r, r, 1);
      s.tl.to(ring.scale, { x: r * 1.06, y: r * 1.06, duration: 0.18, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.18);
      return h;
    });
    for (const h of fieldHs) {
      s.tl.to(h.opacity, { value: 0.8, duration: 0.12 }, 0.16);
      s.tl.to(h.opacity, { value: 0, duration: 0.14 }, 0.72);
    }
    s.at(0.22, () => s.ctx.tableSlabs.forEach((t, i) => s.fx.jolt(t.group, { height: 0.035, tilt: 0.04, duration: 0.42, delay: 0.012 * i })));
    s.at(0.72, () => {
      s.fx.shockwave(c0, { color: '#E0457B', radius: 1.8, duration: 0.3, facing: 'camera', intensity: 2, thickness: 0.05 });
      s.fx.shock(c0, { strength: 0.018, radius: 0.5, duration: 0.4 });
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.75 });
    });
    s.drop(fg, 0.86, 0.05);
    s.drop(box, 1.0, 0.05);
  },

  // Megatron — his fusion cannon slides in at the slab's shoulder, gathers violet energy and fires a recoiling blast over the slab.
  megatron: (s) => {
    const violet = '#B388FF';
    const home = s.p(1.42, 0.78, 0.02);
    const g = frame(s, 2.4, 0.95, 0.02);
    const aim = new THREE.Group();
    aim.rotation.z = -0.32;
    g.add(aim);
    const barrelGeo = new THREE.CylinderGeometry(0.085, 0.105, 0.6, 22);
    barrelGeo.rotateZ(Math.PI / 2);
    const barrel = prop(s, barrelGeo, solidMat(s, '#59616A', { metal: 0.85, rough: 0.32 }), undefined, aim);
    barrel.position.x = -0.12;
    const body = prop(s, new THREE.BoxGeometry(0.26, 0.22, 0.2), solidMat(s, '#3F454C', { metal: 0.7, rough: 0.4 }), undefined, aim);
    body.position.x = 0.28;
    const collar = glowMat(s, violet, { intensity: 2.2 });
    for (const x of [-0.34, 0.04]) {
      const tg = new THREE.TorusGeometry(0.108, 0.018, 8, 26);
      tg.rotateY(Math.PI / 2);
      const ring = prop(s, tg, collar.material, undefined, aim);
      ring.position.x = x;
    }
    const orb = prop(s, new THREE.SphereGeometry(0.08, 14, 10), glowMat(s, '#E6D6FF', { intensity: 3 }).material, undefined, aim);
    orb.position.x = -0.44;
    orb.scale.setScalar(0.1);
    s.tl.to(g.position, { x: home.x, y: home.y, z: home.z, duration: 0.14, ease: 'power3.out' }, 0);
    const m = new THREE.Vector3();
    s.tl.to(orb.scale, { x: 1, y: 1, z: 1, duration: 0.28, ease: 'power1.in' }, 0.14);
    for (const t of [0.15, 0.23, 0.31])
      s.at(t, () =>
        burst(s, {
          count: 16,
          at: wp(aim, -0.44, 0, 0, m),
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
      const a = wp(aim, -0.46, 0, 0, m);
      const dir = wp(aim, -1, 0, 0).sub(wp(aim, 0, 0, 0)).normalize();
      s.fx.beam(a, a.clone().addScaledVector(dir, 4.2), { color: violet, width: 0.17, duration: 0.32, intensity: 5, attack: 0.03 });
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
    const g = frame(s, 0, 0, -0.38);
    const red = solidMat(s, '#C62828', { metal: 0.7, rough: 0.32 });
    const blue = solidMat(s, '#1565C0', { metal: 0.7, rough: 0.32 });
    const chrome = solidMat(s, '#DDE2E8', { metal: 1, rough: 0.12 });
    // the grille sits right under the key spot: a satin finish so it doesn't bloom into a glare over the slab foot
    const grille = solidMat(s, '#9EA7B0', { metal: 0.6, rough: 0.5 });
    const parts: { geo: THREE.BufferGeometry; mat: THREE.Material; at: readonly [number, number, number] }[] = [
      { geo: new THREE.BoxGeometry(0.42, 0.3, 0.16), mat: red, at: [-0.98, 0.64, 0] },
      { geo: new THREE.BoxGeometry(0.42, 0.3, 0.16), mat: red, at: [0.98, 0.64, 0] },
      { geo: new THREE.BoxGeometry(0.3, 0.56, 0.16), mat: blue, at: [-0.92, -0.5, 0] },
      { geo: new THREE.BoxGeometry(0.3, 0.56, 0.16), mat: blue, at: [0.92, -0.5, 0] },
      { geo: new THREE.BoxGeometry(0.46, 0.16, 0.08), mat: grille, at: [0, -0.98, 0.1] },
      { geo: new THREE.CylinderGeometry(0.036, 0.036, 0.56, 12), mat: chrome, at: [-1.12, 1.06, 0.02] },
      { geo: new THREE.CylinderGeometry(0.036, 0.036, 0.56, 12), mat: chrome, at: [1.12, 1.06, 0.02] },
    ];
    parts.forEach((p, i) => {
      const m = prop(s, p.geo, p.mat, undefined, g);
      m.scale.setScalar(0.001);
      m.rotation.set(i % 2 ? Math.PI / 2 : 0, i % 3 ? Math.PI / 2 : 0, i % 2 ? 0 : Math.PI / 2);
      const t = 0.02 + i * 0.03;
      const [x, y, z] = p.at;
      // slide out → snap-rotate → lock in place, the classic stepped transformation
      s.tl.to(m.scale, { x: 0.7, y: 0.7, z: 0.7, duration: 0.08, ease: 'power2.out' }, t);
      s.tl.to(m.position, { x: x * 0.55, y: y * 0.55, z: z - 0.1, duration: 0.08, ease: 'power2.out' }, t);
      s.tl.to(m.rotation, { x: 0, y: 0, z: 0, duration: 0.07, ease: 'back.out(2)' }, t + 0.1);
      s.tl.to(m.position, { x, y, z, duration: 0.08, ease: 'back.out(2)' }, t + 0.19);
      s.tl.to(m.scale, { x: 1, y: 1, z: 1, duration: 0.08, ease: 'back.out(2)' }, t + 0.19);
      s.at(t + 0.27, () => sparks(s, wp(g, x, y, z + 0.1), { count: 5, color: ['#FFFFFF', '#BFD7FF'], speed: [1, 2.4] }));
      s.tl.to(m.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.12, ease: 'back.in(2)' }, 0.86 + i * 0.015);
    });
    s.at(0.02, () => s.fx.sfx('vfx_mech', { volume: 0.35, rate: 1.6 }));
    s.at(0.3, () => s.fx.sfx('ui_swap', { volume: 0.35, rate: 0.85 }));
    s.at(0.52, () => {
      for (const x of [-1.12, 1.12])
        smoke(s, wp(g, x, 1.36, 0.02), { color: ['#5E5A55', '#8C877F'], count: 7, spread: 0.04, size: [0.1, 0.2], rise: [0.6, 1.2], opacity: [0.35, 0.5] });
      glint(s, wp(g, 1.12, 1.3, 0.08), { color: '#FFFFFF', size: 0.4 });
    });
    word(s, 'AUTOBOT, TRASFORMAZIONE!', { t: 0.56, at: s.p(0, -1.06, 0.3), w: 2.0, fill: '#D32F2F', stroke: '#0D1B3D', skew: -0.1, hold: 0.36 });
    s.drop(g, 1.0, 0.04);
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
      const A = s.p(ax, ay, 0.08);
      const T = s.p(tx, 2.4, 0.08);
      const len = A.distanceTo(T);
      const geo = new THREE.CylinderGeometry(0.0045, 0.0045, len, 4);
      geo.translate(0, -len / 2, 0);
      const m = prop(s, geo, glowMat(s, '#F2ECE2', { intensity: 1.5, opacity: 0.85 }).material, T, box);
      m.quaternion.setFromUnitVectors(DOWN, A.clone().sub(T).normalize());
      m.scale.y = 0.001;
      s.tl.to(m.scale, { y: 1, duration: 0.12, ease: 'power2.in' }, i * 0.025);
      const cut = 0.24 + i * 0.075;
      s.tl.set(m.scale, { y: 0.62 }, cut);
      s.tl.to(m.scale, { y: 0.001, duration: 0.16, ease: 'power3.out' }, cut + 0.01);
      s.at(cut, () => {
        const p = T.clone().lerp(A, 0.62);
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
    const eg = frame(s, 0, 1.12, -0.42);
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
        count: 34,
        at: s.p(0, 0.3, -0.5),
        spread: [1.9, 0.8, 0.2],
        velocity: { dir: [0, 1, 0], cone: 0.5, speed: [0.3, 0.9] },
        life: [0.6, 1.0],
        size: [0.05, 0.08],
        color: ['#FF2A1A', '#FF6A50'],
        drag: 1,
        gravity: -0.4,
        shape: 'dot',
        intensity: 4,
      });
      s.fx.sfx('vfx_glitch', { volume: 0.3, rate: 0.65 });
    });
    word(s, 'NO STRINGS ON ME', { t: 0.64, where: 'below', w: 1.6, fill: '#F2F4F6', stroke: '#5A0A0A', halo: '#D32F2F', hold: 0.34 });
    s.drop(box, 0.62, 0.05);
    s.drop(eg, 0.95, 0.15);
  },

  // Samus Aran — the Morph Ball rolls across the pedestal and lays a pulsing bomb that blows; her visor HUD flashes «ENERGY 99» with full tanks.
  'samus-aran': (s) => {
    const g = floorFrame(s);
    const R = 0.085;
    const Z = 0.5;
    const ball = new THREE.Group();
    ball.position.set(-1.0, R, Z);
    g.add(ball);
    const roll = new THREE.Group();
    ball.add(roll);
    prop(s, new THREE.SphereGeometry(R, 20, 14), solidMat(s, '#E8641B', { metal: 0.75, rough: 0.28 }), undefined, roll);
    const bandMat = glowMat(s, '#FFD54F', { intensity: 2.6 });
    const b1 = prop(s, new THREE.TorusGeometry(R * 1.01, 0.011, 6, 32), bandMat.material, undefined, roll);
    b1.rotation.x = Math.PI / 2;
    const b2 = prop(s, new THREE.TorusGeometry(R * 1.01, 0.011, 6, 32), bandMat.material, undefined, roll);
    b2.rotation.y = Math.PI / 2;
    popIn(s, ball, 0, 0.08, 1, 'power2.out');
    s.tl.to(ball.position, { x: 0.95, duration: 0.52, ease: 'none' }, 0);
    s.tl.to(roll.rotation, { z: -1.95 / R, duration: 0.52, ease: 'none' }, 0);
    s.drop(ball, 0.52, 0.1);
    const BX = -0.35;
    const bomb = prop(s, new THREE.SphereGeometry(0.042, 12, 8), glowMat(s, '#CFF3FF', { intensity: 3 }).material, undefined, g);
    bomb.position.set(BX, 0.045, Z);
    popIn(s, bomb, 0.17, 0.06, 1, 'power2.out');
    s.tl.to(bomb.scale, { x: 1.45, y: 1.45, z: 1.45, duration: 0.07, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.25);
    s.at(0.17, () => s.fx.sfx('ui_hover', { volume: 0.45, rate: 0.55 }));
    s.at(0.53, () => {
      bomb.visible = false;
      const p = wp(g, BX, 0.06, Z);
      s.fx.sphere(p, { color: '#E1F5FE', radius: 0.24, duration: 0.28, mode: 'energy', intensity: 3 });
      s.fx.shockwave(wp(g, BX, 0.02, Z), { color: '#9BE7FF', radius: 0.55, duration: 0.3, facing: 'y', intensity: 2.4 });
      sparks(s, p, { count: 20, color: ['#FFFFFF', '#9BE7FF', '#FFD54F'], speed: [2, 4.5] });
      s.fx.light(p, { color: '#BFEFFF', intensity: 5, duration: 0.25, distance: 3 });
      s.fx.sfx('vfx_impact', { volume: 0.4, rate: 1.7 });
    });
    emblem(s, drawEnergyHud, { t: 0.6, at: s.p(-1.25, 0.98, 0.12), w: 0.78, aspect: 0.42, blend: 'add', hold: 0.36, pop: 0.1, ease: 'power3.out' });
    s.drop(g, 0.9, 0.1);
  },
};

export default SET;
