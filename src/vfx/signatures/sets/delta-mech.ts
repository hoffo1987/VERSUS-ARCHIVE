import * as THREE from 'three/webgpu';
import { miniature, parts, strand } from './miniature';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  burst,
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
  smoke,
  solidMat,
  sparks,
  sprite,
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — delta 2026-12-08, archetype "mech" (see ../kit.ts for the contract, ./mech.ts for the archetype).
 *
 * The mech archetype clamps the slab inside a spinning docking ring (radius ≈ 1, just behind the glass), welds it
 * at the four jaws and scans it; `sig` sits right after the clamp lock. As in ./mech.ts these flourishes live
 * OUTSIDE that machinery: beyond the ring (|x| > 1.15), above the slab top, behind it, or on the pedestal disc.
 */

const TAU = Math.PI * 2;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const _d = new THREE.Vector3();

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

/** Unit-height open cylinder standing on its base (stretched between two points with `span`). */
function rodGeo(r: number, seg = 8): THREE.CylinderGeometry {
  const g = new THREE.CylinderGeometry(r, r, 1, seg, 1, true);
  g.translate(0, 0.5, 0);
  return g;
}

/** Stretch a `rodGeo` mesh from a to b (world space, mesh parented to the FX root). */
function span(m: THREE.Object3D, a: THREE.Vector3, b: THREE.Vector3): void {
  _d.subVectors(b, a);
  const len = Math.max(1e-4, _d.length());
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(Y_AXIS, _d.divideScalar(len));
  m.scale.set(1, len, 1);
}

/** World direction in the screen plane (x right, y up). */
function sdir(s: Sig, x: number, y: number): THREE.Vector3 {
  return new THREE.Vector3().addScaledVector(s.right, x).addScaledVector(s.up, y).normalize();
}

/** Multi-line mono read-out (a HUD panel / notebook page). */
function panel(lines: readonly string[], o: { fill: string; halo?: string; bg?: string; border?: string; font?: string; align?: CanvasTextAlign }): Draw {
  return (c, w, h) => {
    if (o.bg) {
      c.fillStyle = o.bg;
      c.fillRect(0, 0, w, h);
    }
    if (o.border) {
      c.strokeStyle = o.border;
      c.lineWidth = 4;
      c.strokeRect(3, 3, w - 6, h - 6);
    }
    const lh = h / (lines.length + 0.4);
    lines.forEach((str, i) => {
      const draw = (): void =>
        text(c, str, {
          x: o.align === 'center' ? w / 2 : w * 0.05,
          y: (i + 0.7) * lh,
          size: lh * 0.58,
          font: o.font ?? 'mono',
          weight: 700,
          fill: o.fill,
          align: o.align ?? 'left',
          maxWidth: w * 0.9,
        });
      if (o.halo) glow(c, o.halo, lh * 0.3, draw);
      else draw();
    });
  };
}

/* ── canvas drawings ──────────────────────────────────────────────────────── */

/** The Geass sigil (evocative bird-of-Geass): a winged crest of red light. */
const drawGeass: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#FF1A3C', 24, () => {
    path(c, 'M0 -34 C6 -18 10 -10 16 -8 C28 -16 40 -16 48 -10 C36 -4 24 2 14 4 C16 16 12 28 0 40 C-12 28 -16 16 -14 4 C-24 2 -36 -4 -48 -10 C-40 -16 -28 -16 -16 -8 C-10 -10 -6 -18 0 -34 Z', {
      x: m,
      y: m,
      scale: w / 110,
      fill: 'rgba(255,40,70,0.85)',
      stroke: '#FFB3C0',
      lineWidth: 3,
    });
  });
};


/** Alphonse's helmet: grey dome, crest spike, a dark slit with two glowing eye-lights. */
const drawAlHelmet: Draw = (c, w, h) => {
  const steel = c.createLinearGradient(0, 0, w, 0);
  steel.addColorStop(0, '#59626B');
  steel.addColorStop(0.5, '#B7C0C8');
  steel.addColorStop(1, '#59626B');
  // crest spike
  poly(c, [
    [w * 0.5, h * 0.02],
    [w * 0.56, h * 0.3],
    [w * 0.44, h * 0.3],
  ], { fill: '#8F99A2' });
  c.fillStyle = steel;
  c.beginPath();
  c.moveTo(w * 0.18, h * 0.95);
  c.lineTo(w * 0.18, h * 0.5);
  c.quadraticCurveTo(w * 0.2, h * 0.24, w * 0.5, h * 0.22);
  c.quadraticCurveTo(w * 0.8, h * 0.24, w * 0.82, h * 0.5);
  c.lineTo(w * 0.82, h * 0.95);
  c.closePath();
  c.fill();
  c.fillStyle = '#15181B';
  c.fillRect(w * 0.26, h * 0.52, w * 0.48, h * 0.1);
  glow(c, '#FFE9A8', 12, () => {
    c.fillStyle = '#FFF2C4';
    for (const x of [0.38, 0.62]) {
      c.beginPath();
      c.arc(w * x, h * 0.57, h * 0.028, 0, TAU);
      c.fill();
    }
  });
  c.strokeStyle = 'rgba(30,34,38,0.6)';
  c.lineWidth = 3;
  for (const x of [0.32, 0.44, 0.56, 0.68]) {
    c.beginPath();
    c.moveTo(w * x, h * 0.68);
    c.lineTo(w * x, h * 0.9);
    c.stroke();
  }
};

/** A grey-and-white kitten peeking out. */
const drawKitten: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h * 0.6;
  c.fillStyle = '#E9E4DA';
  poly(c, [
    [cx - w * 0.3, cy - h * 0.05],
    [cx - w * 0.24, cy - h * 0.48],
    [cx - w * 0.06, cy - h * 0.2],
  ], { fill: '#D9D2C4' });
  poly(c, [
    [cx + w * 0.3, cy - h * 0.05],
    [cx + w * 0.24, cy - h * 0.48],
    [cx + w * 0.06, cy - h * 0.2],
  ], { fill: '#D9D2C4' });
  c.beginPath();
  c.ellipse(cx, cy, w * 0.32, h * 0.3, 0, 0, TAU);
  c.fill();
  c.fillStyle = '#9A9286';
  c.fillRect(cx - w * 0.04, cy - h * 0.3, w * 0.08, h * 0.12);
  c.fillStyle = '#2B2A27';
  for (const sx of [-1, 1]) {
    c.beginPath();
    c.ellipse(cx + sx * w * 0.12, cy - h * 0.02, w * 0.045, h * 0.07, 0, 0, TAU);
    c.fill();
  }
  c.fillStyle = '#E98C9A';
  poly(c, [
    [cx - w * 0.035, cy + h * 0.07],
    [cx + w * 0.035, cy + h * 0.07],
    [cx, cy + h * 0.11],
  ]);
  c.strokeStyle = '#7A746B';
  c.lineWidth = 2;
  for (const sx of [-1, 1])
    for (const dy of [-0.02, 0.04]) {
      c.beginPath();
      c.moveTo(cx + sx * w * 0.1, cy + h * (0.1 + dy));
      c.lineTo(cx + sx * w * 0.42, cy + h * (0.06 + dy * 2));
      c.stroke();
    }
};

/** Batou's cybernetic eyes: two round lenses with stacked iris rings. */
const drawOptics: Draw = (c, w, h) => {
  for (const x of [0.28, 0.72]) {
    const cx = w * x;
    const cy = h / 2;
    const r = h * 0.4;
    c.fillStyle = '#2A2F33';
    c.beginPath();
    c.arc(cx, cy, r, 0, TAU);
    c.fill();
    radial(c, cx, cy, r * 0.9, [
      [0, '#F4FBFF'],
      [0.25, '#8FD3FF'],
      [0.55, '#3C7FA8'],
      [1, '#1A2D3A'],
    ]);
    c.strokeStyle = '#CFE9FF';
    c.lineWidth = 2;
    for (const k of [0.35, 0.6, 0.85]) {
      c.beginPath();
      c.arc(cx, cy, r * k, 0, TAU);
      c.stroke();
    }
    c.strokeStyle = '#9AA3AA';
    c.lineWidth = 5;
    c.beginPath();
    c.arc(cx, cy, r, 0, TAU);
    c.stroke();
  }
};

/** A playing card (`rank` + `suit`, red or black). */
function drawCard(rank: string, suit: string, red: boolean): Draw {
  return (c, w, h) => {
    c.fillStyle = '#FBF8F1';
    c.beginPath();
    c.roundRect(w * 0.04, h * 0.03, w * 0.92, h * 0.94, 14);
    c.fill();
    c.strokeStyle = '#B8B0A0';
    c.lineWidth = 3;
    c.stroke();
    const col = red ? '#C8102E' : '#1C1C1E';
    text(c, rank, { x: w * 0.2, y: h * 0.12, size: h * 0.13, font: 'serif', weight: 900, fill: col });
    text(c, suit, { x: w * 0.2, y: h * 0.24, size: h * 0.1, font: 'serif', fill: col });
    text(c, suit, { x: w * 0.5, y: h * 0.55, size: h * 0.38, font: 'serif', fill: col });
  };
}

/* ── the set ──────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // Tatsumi — Incursio's key-sword drops point-first into the pedestal beside the slab and the armour answers: «INCURSIO!».
  tatsumi: (s) => {
    const g = floorFrame(s);
    const X = 0.86;
    const Z = 0.32;
    const sw = new THREE.Group();
    g.add(sw);
    const steel = solidMat(s, '#D9DEE3', { metal: 0.95, rough: 0.18, emissive: '#9FB2C4', emissiveIntensity: 0.35 });
    const dark = solidMat(s, '#2E3135', { metal: 0.7, rough: 0.4 });
    const blade = prop(s, new THREE.BoxGeometry(0.075, 0.62, 0.016), steel, undefined, sw);
    blade.position.y = 0.33;
    const tip = prop(s, new THREE.ConeGeometry(0.053, 0.08, 4), steel, undefined, sw);
    tip.rotation.x = Math.PI;
    tip.rotation.y = Math.PI / 4;
    tip.scale.z = 0.3;
    tip.position.y = 0.0;
    const guard = prop(s, new THREE.BoxGeometry(0.26, 0.045, 0.05), solidMat(s, '#8B2A2E', { metal: 0.5, rough: 0.35 }), undefined, sw);
    guard.position.y = 0.66;
    const grip = prop(s, new THREE.CylinderGeometry(0.022, 0.022, 0.18, 8), dark, undefined, sw);
    grip.position.y = 0.77;
    // the "key" pommel ring
    const ring = prop(s, new THREE.TorusGeometry(0.045, 0.013, 6, 18), steel, undefined, sw);
    ring.position.y = 0.9;
    sw.rotation.z = 0.08;
    sw.scale.setScalar(1.75);
    fly(s, sw, { from: [X, 1.7, Z], to: [X, 0.02, Z], dur: 0.16, ease: 'power3.in' });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.4 }));
    s.at(0.16, () => {
      const p = wp(g, X, 0.02, Z);
      sparks(s, p, { count: 22, color: ['#FFFFFF', '#CFD6DC', '#FFB0A0'], speed: [1.8, 4] });
      smoke(s, p, { count: 6, size: [0.14, 0.26], opacity: [0.25, 0.4] });
      s.fx.shockwave(p, { color: '#E9EEF2', radius: 0.55, duration: 0.3, facing: 'y', intensity: 2.2 });
      s.fx.light(wp(g, X, 0.3, Z + 0.1), { color: '#FFD9D0', intensity: 3, duration: 0.25, distance: 3 });
      s.fx.shake(0.1);
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.85 });
    });
    s.tl.to(sw.rotation, { keyframes: [{ z: 0.16, duration: 0.05 }, { z: 0.03, duration: 0.07 }, { z: 0.08, duration: 0.08 }] }, 0.16);
    word(s, 'INCURSIO!', { t: 0.22, where: 'above', w: 1.3, fill: '#F2F4F6', stroke: '#8B2A2E', skew: -0.14, hold: 0.42 });
    s.drop(g, 0.84, 0.14);
  },

  // Faye Valentine — the gambler's flourish: three cards fan out beside the slab (a royal bluff) and a spill of casino chips rains on the pedestal.
  'faye-valentine': (s) => {
    const cards: [string, string, boolean][] = [
      ['A', '♠', false],
      ['K', '♥', true],
      ['Q', '♦', true],
    ];
    cards.forEach(([r, su, red], i) => {
      const h = emblem(s, drawCard(r, su, red), {
        t: 0.02 + i * 0.07,
        at: s.p(-1.23 + i * 0.22, 0.42 - i * 0.072, 0.15 + i * 0.02),
        w: 0.43,
        color: '#C9B89F',
        aspect: 1.4,
        px: 180,
        blend: 'alpha',
        hold: 0.5 - i * 0.04,
        pop: 0.14,
        ease: 'back.out(2.6)',
      });
      h.mesh.rotation.z = 0.32 - i * 0.28;
      s.at(0.02 + i * 0.07, () => s.fx.sfx('card_whoosh', { volume: 0.25, rate: 1.7 + i * 0.1 }));
    });
    s.at(0.3, () => {
      flakes(s, s.p(-1.25, 0.1, 0.25), {
        color: ['#C8102E', '#1E50C8', '#F2C531', '#F4F1EA'],
        count: 22,
        shape: 'dot',
        size: [0.04, 0.06],
        speed: [0.8, 2],
        dir: [0.2, 1, 0.3],
        cone: 0.9,
        gravity: 6,
        life: [0.6, 1.0],
      });
      glint(s, s.p(-1.1, 0.55, 0.2), { color: '#FFE89A', size: 0.32 });
      s.fx.sfx('mythic_coin', { volume: 0.28, rate: 1.6 });
    });
  },

  // Alphonse Elric — his hollow helmet floats up over the slab, eyes lit... then wobbles, tips, and a stray kitten pops its head out: «MIAO».
  'alphonse-elric': (s) => {
    const helm = sprite(s, { draw: drawAlHelmet, w: 0.8, aspect: 1.05, px: 220, at: s.p(0, 0.9, -0.1), blend: 'alpha', opacity: 0 });
    const top = s.p(0, 1.16, -0.1);
    s.tl.to(helm.mat, { opacity: 1, duration: 0.1 }, 0);
    s.tl.to(helm.obj.position, { x: top.x, y: top.y, z: top.z, duration: 0.2, ease: 'back.out(1.8)' }, 0);
    s.tl.to(helm.mesh.rotation, { keyframes: [{ z: 0.16, duration: 0.06 }, { z: -0.12, duration: 0.07 }, { z: 0.22, duration: 0.09 }] }, 0.22);
    s.at(0.22, () => s.fx.sfx('clash_hit', { volume: 0.25, rate: 2.1 }));
    const kit = emblem(s, drawKitten, { t: 0.38, at: s.p(0.1, 1.58, -0.12), w: 0.42, px: 180, blend: 'alpha', hold: 0.36, pop: 0.16, ease: 'back.out(3)' });
    kit.mesh.rotation.z = -0.12;
    s.at(0.38, () => {
      motes(s, s.p(0.08, 1.45, -0.05), { color: ['#FFF2C4', '#FFFFFF'], count: 8, spread: 0.12, speed: [0.2, 0.5], shape: 'star' });
      s.fx.sfx('ui_hover', { volume: 0.4, rate: 1.9 });
    });
    word(s, 'MIAO', { t: 0.44, at: s.p(0.62, 1.58, -0.1), w: 0.5, fill: '#FFF7EA', stroke: '#5D6670', skew: -0.1, hold: 0.28 });
    s.drop(helm.obj, 0.86, 0.14);
  },

  // Batou — his round cyber-optics iris in over the slab, then a Section 9 read-out confirms the link.
  batou: (s) => {
    const eyes = emblem(s, drawOptics, { t: 0, where: 'above', w: 0.95, aspect: 0.42, px: 320, blend: 'alpha', hold: 0.55, pop: 0.14, ease: 'power3.out' });
    s.tl.to(eyes.obj.scale, { keyframes: [{ x: 1.12, y: 1.12, duration: 0.06 }, { x: 0.96, y: 0.96, duration: 0.06 }, { x: 1, y: 1, duration: 0.08 }] }, 0.18);
    s.at(0.18, () => {
      for (const x of [-0.2, 0.2]) glint(s, s.p(x, 1.15, 0.08), { color: '#CFEFFF', size: 0.26 });
      s.fx.sfx('ui_click', { volume: 0.4, rate: 0.8 });
    });
    emblem(s, panel(['SEZIONE 9 // LINK OK', 'CYBERBRAIN: BATOU'], { fill: '#CFEFFF', halo: '#2F6DB5', bg: 'rgba(20,50,90,0.45)' }), {
      t: 0.3,
      at: s.fx.camera.aspect < 1.11 ? s.p(0, -0.98, 0.25) : s.p(1.4, -0.34, 0.15),
      w: 1.46,
      aspect: 0.24,
      px: 512,
      blend: 'add',
      hold: 0.4,
      pop: 0.1,
      ease: 'power3.out',
    });
    s.at(0.3, () => s.fx.sfx('stat_tick', { volume: 0.3, rate: 1.3 }));
  },

  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Suzaku Kururugi — the Lancelot's two Slash Harkens shoot out on their cables, bite and reel back... then the Geass flares: «VIVI!».
  'suzaku-kururugi': (s) => {
    const cable = solidMat(s, '#B8BDC4', { metal: 0.9, rough: 0.3, emissive: '#F1E8D0', emissiveIntensity: 0.429 });
    const box = s.fx.add(new THREE.Group());
    const pearl = '*#F1F1E4', gold = '*#DEAA3C', black = '*#282339';
    for (const [i, side] of [-1, 1].entries()) {
      const t = i * 0.06;
      const a = s.p(side * 0.418, side < 0 ? 0.128 : -0.116, -0.152);
      const b = s.p(side * s.fit(1.622, 1.034), side < 0 ? 0.83 : -0.543, 0.122);
      const head = new THREE.Group();
      box.add(head);
      const size = s.fit(1.136, 0.793);
      const cableRun = strand(s, box, cable, 19);
      const m = parts(s, head);
      m.rod(black, [-0.307, 0, 0], [0.049, 0, 0], 0.053, 0.082);
      m.rod(gold, [-0.241, 0, 0], [-0.194, 0, 0], 0.084, 0.087);
      m.rod(pearl, [-0.172, 0, 0], [-0.046, 0, 0], 0.097, 0.079);
      m.rod(gold, [0.04, 0, 0], [0.239, 0, 0], 0.074, 0.002);
      m.ring(gold, [0, 0, 0.088], 0.062, 0.013);
      m.ball('+#81ECD2', [0, 0, 0.093], [0.041, 0.041, 0.022]);
      m.rod('+#F9E67C', [-0.18, 0, 0.094], [-0.083, 0, 0.094], 0.009);
      for (const d of [-1, 1]) {
        const claw = new THREE.Group();
        head.add(claw);
        claw.position.y = d * 0.063;
        claw.scale.y = d;
        m.cut(pearl, [0.057, 0.057, 0], [[-0.186, 0.067], [0.01, 0], [0.286, 0.033], [0.177, 0.129], [-0.043, 0.119]], 0.054, claw);
        m.cut(gold, [0.183, 0.012, 0.029], [[0.073, 0.031], [0.291, 0.041], [0.196, -0.04]], 0.029, claw);
        s.tl.to(claw.rotation, { z: d * 0.619, duration: 0.062, ease: 'power1.inOut' }, t + 0.037);
        s.tl.to(claw.rotation, { z: d * -0.215, duration: 0.054, ease: 'power1.in' }, t + 0.107);
        s.tl.to(claw.rotation, { z: d * 0.192, duration: 0.073, ease: 'power1.out' }, t + 0.231);
      }
      const st = { u: 0.02, loose: 0.326 };
      const attach = new THREE.Vector3();
      const angle = Math.atan2(b.clone().sub(a).dot(s.up), Math.abs(b.clone().sub(a).dot(s.right)));
      const update = () => {
        head.position.copy(a).lerp(b, st.u);
        head.quaternion.copy(s.fx.camera.quaternion);
        head.rotateZ(side * angle);
        const scale = size * Math.min(1, st.u * 3);
        head.scale.set(side * scale, scale, scale);
        wp(head, -0.306, 0, 0, attach);
        for (const [j, p] of cableRun.pts.entries()) {
          const u = j / 19;
          const sag = Math.sin(Math.PI * u) * st.loose * st.u;
          p.copy(a).lerp(attach, u).addScaledVector(s.up, -sag).addScaledVector(s.toCam, sag * 0.461);
        }
        cableRun.bend(0.015);
      };
      update();
      head.visible = cableRun.mesh.visible = false;
      s.at(t, () => { head.visible = cableRun.mesh.visible = true; });
      s.tl.to(st, { u: 1, duration: 0.14, ease: 'power2.out', onUpdate: update }, t);
      s.tl.to(st, { loose: 0.007, duration: 0.074, ease: 'back.out(1.57)', onUpdate: update }, t + 0.095);
      s.at(t + 0.156, () => {
        sparks(s, wp(head, 0.235, 0, 0), { count: 12, color: ['#FFF3C0', '#C9A43A'], speed: [1.5, 3.2] });
        if (i === 0) s.fx.sfx('clash_hit', { volume: 0.32, rate: 1.6 });
      });
      s.tl.to(st, { loose: 0.392, u: 0.002, duration: 0.151, ease: 'power2.in', onUpdate: update }, t + 0.24);
    }
    s.at(0, () => s.fx.sfx('ui_swap', { volume: 0.35, rate: 1.4 }));
    s.drop(box, 0.46, 0.04);
    emblem(s, drawGeass, { t: 0.42, where: 'behind', w: 1.6, blend: 'add', hold: 0.32, pop: 0.12, ease: 'power3.out', drift: 1.15 });
    s.at(0.42, () => {
      s.fx.light(s.p(0, 0.3, -0.3), { color: '#FF2A4A', intensity: 4, duration: 0.35, distance: 4 });
      s.fx.sfx('mythic_glass', { volume: 0.28, rate: 0.8 });
    });
    word(s, 'VIVI!', { t: 0.48, where: 'below', w: 0.95, font: 'serif', italic: true, fill: '#FFE4E8', stroke: '#9E0F24', halo: '#FF1A3C', hold: 0.36 });
  },

  // Shinji Ikari — the S-DAT clicks over from track 25 to 26 beside the slab... and he steels himself: «NON DEVO SCAPPARE».
  'shinji-ikari': (s) => {
    const x = s.fit(1.192, 0.899);
    const unit = miniature(s, s.p(x, 0.062, 0.115));
    const deck = unit.pivot;
    const steel = '*#AEBAC7', edge = '*#404753', glass = '#BDE795', ink = '#213D32';
    const outline: [number, number][] = [[-0.372, 0.296], [-0.332, 0.336], [0.328, 0.336], [0.372, 0.291], [0.372, -0.307], [0.34, -0.337], [-0.344, -0.337], [-0.372, -0.31]];
    unit.cut(edge, [0, 0, -0.037], outline, 0.16);
    unit.cut(steel, [0, 0, 0.064], outline, 0.067);
    unit.box(edge, [0, 0.071, 0.099], [0.662, 0.297, 0.012]);
    unit.box(glass, [0, 0.071, 0.111], [0.609, 0.247, 0.012]);
    unit.print((c, w, h) => {
      text(c, 'S-DAT', { x: w / 2, y: h / 2, size: h * 0.93, fill: '#151C22', font: 'display', weight: 800, italic: true });
    }, [-0.185, 0.271, 0.105], 0.294, 0.081);
    unit.print((c, w, h) => {
      text(c, 'TRACK', { x: w / 2, y: h * 0.5, size: h * 0.913, fill: '#152819', font: 'mono', weight: 700 });
    }, [-0.155, 0.131, 0.12], 0.223, 0.061);
    for (let i = 0; i < 10; i++) {
      const meter = unit.box(ink, [-0.266 + i * 0.024, -0.019, 0.121], [0.016, 0.012, 0.005]);
      const phase = i * 1.097;
      const sweep = { f: 0 };
      s.tl.to(sweep, { f: 1, duration: 0.768, ease: 'none', onUpdate() {
        const h = 0.0091 + 0.0382 * (0.5 + 0.5 * Math.sin(sweep.f * 25 + phase));
        meter.scale.y = h * 2 / 0.012;
        meter.position.y = h - 0.019;
      } }, 0.088);
    }
    const lcd = (x: number, pattern: string) => {
      for (let i = 0; i < 7; i++) {
        const vx = i < 3 ? 0 : (i % 2 ? -0.048 : 0.048);
        const vy = i < 3 ? 0.087 - i * 0.087 : (i < 5 ? 0.043 : -0.043);
        const segment = unit.box(ink, [x + vx, 0.069 + vy, 0.123], i < 3 ? [0.078, 0.017, 0.004] : [0.017, 0.067, 0.004]);
        segment.visible = pattern.includes(String(i));
        if (x > 0.147 && i === 5) s.at(0.24, () => { segment.visible = true; });
      }
    };
    lcd(0.06, '01245');
    lcd(0.211, '01236');
    unit.box(edge, [0, -0.19, 0.1], [0.647, 0.148, 0.016]);
    for (let i = 0; i < 4; i++) {
      const end = i === 3;
      const button = new THREE.Group();
      deck.add(button);
      button.position.set(-0.233 + i * 0.154, -0.193, 0.109);
      unit.box(end ? '*#CF7449' : steel, [0, 0, 0], [0.131, 0.096, 0.042], button);
      if (i === 0) unit.box(edge, [0, 0, 0.024], [0.036, 0.036, 0.006], button);
      for (let j = 0; j < (i === 0 ? 0 : i === 2 ? 1 : 2); j++) {
        const sign = i === 1 ? -1 : 1;
        unit.cut(edge, [0.046 * (j - 0.5) + (i === 2 ? 0.023 : 0), 0, 0.026], [[-0.018, 0.026], [0.019, 0], [-0.018, -0.026]], 0.003, button).scale.x = sign;
      }
      if (end) s.tl.to(button.position, { z: 0.089, duration: 0.061, repeat: 1, yoyo: true }, 0.179);
    }
    for (let i = 0; i < 8; i++) unit.box(edge, [0.126 + 0.026 * i, 0.271, 0.105], [0.012, 0.046, 0.004]);
    unit.rod(edge, [0.278, 0.336, -0.023], [0.278, 0.496, -0.023], 0.043, 0.029);
    unit.rod('*#DDDAD6', [0.278, 0.393, -0.023], [0.278, 0.423, -0.023], 0.045);
    const wire = solidMat(s, '#E5EBEF', { emissive: '#CCD4D8', emissiveIntensity: 0.51 });
    const phones = [-1, 1].map(side => {
      const cord = strand(s, deck, wire, 29);
      const ear = new THREE.Group();
      deck.add(ear);
      unit.rod('#F1F4F6', [0, -0.083, 0], [0, 0.071, 0], 0.026, 0.045, ear);
      unit.ball('#E2E6ED', [0, 0.084, 0], [0.091, 0.091, 0.07], ear);
      unit.ball(edge, [0, 0.084, 0.044], [0.073, 0.073, 0.049], ear);
      unit.ring(steel, [0, 0.084, 0.072], 0.062, 0.007, ear);
      return { cord, ear, side };
    });
    const swing = { t: 0 };
    const pendulum = () => {
      for (const { cord, ear, side } of phones) {
        const t = swing.t, xa = -0.062 + side * 0.171 + 0.119 * Math.sin(9 * t + side) * (1 - 0.692 * t);
        const y = 0.626 - side * 0.079 + 0.093 * Math.sin(10.3 * t + side * 0.673);
        ear.position.set(xa, y, 0.151);
        ear.rotation.y = side * 0.543 + 0.385 * Math.sin(11.469 * t + side);
        for (const [j, p] of cord.pts.entries()) {
          const u = j / 29;
          p.set(0.278 * (1 - u) + xa * u + 0.165 * Math.sin(TAU * u), 0.484 * (1 - u) + (y - 0.083) * u + Math.sin(TAU * u) * 0.306, -0.023 + 0.174 * u);
        }
        cord.bend(0.009);
      }
    };
    pendulum();
    s.tl.to(swing, { t: 1, duration: 0.913, ease: 'none', onUpdate: pendulum }, 0);
    deck.rotation.set(-0.26, 1.291, 0.371, 'ZXY');
    s.tl.to(deck.rotation, { x: 0.07, y: -0.137, z: -0.082, duration: 0.186, ease: 'power2.out' }, 0.012);
    s.tl.to(deck.rotation, { z: 0.062, y: -0.247, duration: 0.318, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.232);
    popIn(s, deck, 0, 0.167, s.fit(1.191, 0.895), 'power2.out');
    s.at(0.24, () => s.fx.sfx('ui_click', { volume: 0.42, rate: 1.1 }));
    s.drop(unit.carrier, 0.798, 0.168);
    s.at(0.34, () => {
      motes(s, s.p(0, 0.95, -0.2), { color: ['#8BE04E', '#B38BE0'], count: 16, spread: 0.5, speed: [0.2, 0.6] });
      s.fx.light(s.p(0, 0.6, -0.3), { color: '#8BE04E', intensity: 2.5, duration: 0.4, distance: 4 });
    });
    word(s, 'NON DEVO SCAPPARE', { t: 0.36, where: 'below', w: 1.7, fill: '#EBDDFF', stroke: '#3E1F66', halo: '#8BE04E', hold: 0.42 });
  },

  // Reg — his telescoping arm whips out on its cable and grabs the air; then the palm opens on the Incinerator and fires a white-hot beam skyward.
  reg: (s) => {
    const cable = solidMat(s, '#8B8F94', { metal: 0.9, rough: 0.3 });
    const glove = solidMat(s, '#E8E2D5', { metal: 0.4, rough: 0.4 });
    const box = s.fx.add(new THREE.Group());
    const a = s.p(-0.35, 0.05, -0.32);
    const b = s.p(-1.27, 0.68, -0.05);
    const rod = prop(s, rodGeo(0.024), cable, undefined, box);
    const hand = prop(s, new THREE.BoxGeometry(0.23, 0.26, 0.12), glove, undefined, box);
    hand.quaternion.copy(s.fx.camera.quaternion);
    hand.rotateZ(0.94);
    const claw = parts(s, hand);
    claw.rod('*#735437', [0, -0.18, 0], [0, -0.08, 0], 0.14);
    claw.ring('*#83542D', [0, 0, 0.06], 0.065, 0.013);
    claw.ball('+#FFCA75', [0, 0, 0.063], [0.05, 0.05, 0.02]);
    for (let j = -2; j <= 2; j++) {
      const joint = new THREE.Group();
      joint.position.set(j * 0.055, j === -2 ? 0 : 0.11, 0.017);
      joint.rotation.z = j === -2 ? 1.24 : -j * 0.17;
      hand.add(joint);
      claw.rod('*#C3A370', [0, 0, 0], [0, 0.13, 0], 0.033, 0.024, joint);
      claw.rod('*#EADEBB', [0, 0.13, 0], [0, 0.19, 0.04], 0.026, 0.021, joint);
      s.tl.to(joint.rotation, { x: 1.67, duration: 0.074, ease: 'power3.in' }, 0.104 + j * 0.009);
    }
    const st = { u: 0.001 };
    const tip = new THREE.Vector3();
    const upd = (): void => {
      tip.copy(a).lerp(b, st.u);
      span(rod, a, tip);
      hand.position.copy(tip);
    };
    upd();
    s.tl.to(st, { u: 1, duration: 0.15, ease: 'power3.out', onUpdate: upd }, 0);
    s.tl.to(hand.scale, { keyframes: [{ x: 0.7, y: 0.8, duration: 0.04 }, { x: 1, y: 1, duration: 0.06 }] }, 0.15);
    s.at(0, () => s.fx.sfx('ui_swap', { volume: 0.35, rate: 1.6 }));
    s.at(0.15, () => sparks(s, b, { count: 8, color: ['#FFE8A3', '#FFFFFF'], speed: [1, 2.2] }));
    s.tl.to(st, { u: 0.001, duration: 0.16, ease: 'power2.in', onUpdate: upd }, 0.24);
    s.drop(box, 0.42, 0.04);
    // the Incinerator: a palm glow charging beside the slab, then the beam
    const palm = s.p(1.06, -0.35, 0.12);
    const core = prop(s, new THREE.SphereGeometry(0.1, 16, 12), glowMat(s, '#FFE8A3', { intensity: 3 }).material, palm);
    core.scale.setScalar(0.1);
    s.tl.to(core.scale, { x: 1.3, y: 1.3, z: 1.3, duration: 0.22, ease: 'power2.in' }, 0.2);
    s.at(0.2, () => {
      s.fx.sfx('mythic_charge', { volume: 0.3, rate: 1.5 });
      burst(s, {
        count: 16,
        at: palm,
        ring: { radius: [0.32, 0.4], axis: 'z' },
        velocity: { radial: [-1.6, -1.3] },
        life: [0.2, 0.24],
        size: [0.02, 0.035],
        color: ['#FFE8A3', '#FFFFFF'],
        drag: 0,
        shape: 'dot',
        intensity: 2.4,
      });
    });
    s.at(0.44, () => {
      core.visible = false;
      s.fx.beam(palm, s.p(2.7, 2.5, -0.25), { color: '#FFF4D0', width: 0.12, duration: 0.38, intensity: 3.2, attack: 0.03 });
      s.fx.beam(palm, s.p(2.7, 2.5, -0.25), { color: '#FF6A3A', width: 0.25, duration: 0.3, intensity: 1.45, attack: 0.03 });
      glint(s, palm, { color: '#FFFFFF', size: 0.6 });
      s.fx.light(palm, { color: '#FFE8A3', intensity: 7, duration: 0.35, distance: 5 });
      s.fx.flash('#FFF4E0', 0.053, 0.14);
      s.fx.shake(0.2);
      s.fx.sfx('mythic_laser', { volume: 0.4, rate: 0.7 });
    });
    s.drop(core, 0.46, 0.02);
  },

  // Genos — both palms flare beside the slab and the Incineration Cannons blast outward... then his notebook: Saitama-sensei's training secrets.
  genos: (s) => {
    const palms = [-1, 1].map((sx) => s.p(sx * 1.03, 0.1, 0.06));
    const cores = palms.map((p, i) => {
      const vents = miniature(s, p);
      vents.ring('*#565254', [0, 0, -0.06], 0.19, 0.052);
      vents.ring('+#DA5812', [0, 0, -0.01], 0.15, 0.014);
      for (let k = 0; k < 8; k++) {
        const a = k * Math.PI / 4;
        const fin = vents.box('*#C09969', [0.22 * Math.cos(a), 0.22 * Math.sin(a), -0.03], [0.13, 0.077, 0.085]);
        fin.rotation.z = a + 0.33;
        s.tl.to(fin.position, { x: 0.29 * Math.cos(a), y: 0.29 * Math.sin(a), duration: 0.1, yoyo: true, repeat: 1 }, 0.15);
      }
      vents.show(0, 0.46, 0.12);
      s.tl.to(vents.pivot.rotation, { z: i ? 1.41 : -1.41, duration: 0.31, ease: 'power1.inOut' }, 0);
      const h = glowMat(s, '#FFB347', { intensity: 2.6 });
      const m = prop(s, new THREE.CircleGeometry(0.11, 20), h.material, p);
      m.quaternion.copy(s.fx.camera.quaternion);
      m.scale.setScalar(0.2);
      s.tl.to(m.scale, { x: 1, y: 1, z: 1, duration: 0.18, ease: 'power2.in' }, 0);
      s.drop(m, 0.42, 0.1);
      return h;
    });
    s.at(0, () => s.fx.sfx('mythic_charge', { volume: 0.28, rate: 1.8 }));
    s.at(0.2, () => {
      palms.forEach((p, i) => {
        const sx = i === 0 ? -1 : 1;
        const end = s.p(sx * 3.2, 0.35, -0.1);
        s.fx.beam(p, end, { color: '#FF7A1A', width: 0.17, duration: 0.3, intensity: 2.1, attack: 0.03 });
        s.fx.beam(p, end, { color: '#FFF1C4', width: 0.06, duration: 0.28, intensity: 3.2, attack: 0.02 });
        embers(s, p, { count: 10, color: ['#FFE0A0', '#FF7A1A'], spread: 0.1 });
        streaks(s, p, sdir(s, sx, 0.08), { color: ['#FFE0A0', '#FFB347'], count: 10, spread: 0.08 });
      });
      s.fx.light(s.p(0, 0.2, 0.2), { color: '#FF9A3C', intensity: 6, duration: 0.3, distance: 5 });
      s.fx.shake(0.15);
      s.fx.sfx('mythic_explosion', { volume: 0.32, rate: 1.4 });
    });
    for (const h of cores) s.tl.to(h.intensity, { value: 6, duration: 0.04, yoyo: true, repeat: 3 }, 0.2);
    const note = emblem(
      s,
      (c, w, h) => {
        c.fillStyle = '#F7F3E8';
        c.fillRect(0, 0, w, h);
        c.strokeStyle = 'rgba(80,120,200,0.35)';
        c.lineWidth = 2;
        for (let i = 1; i < 5; i++) {
          c.beginPath();
          c.moveTo(0, (h * i) / 5 + h * 0.04);
          c.lineTo(w, (h * i) / 5 + h * 0.04);
          c.stroke();
        }
        c.strokeStyle = 'rgba(200,60,60,0.5)';
        c.beginPath();
        c.moveTo(w * 0.08, 0);
        c.lineTo(w * 0.08, h);
        c.stroke();
        const lines = ['APPUNTI — SAITAMA-SENSEI', '100 FLESSIONI', '100 ADDOMINALI', '100 SQUAT · 10 KM'];
        lines.forEach((str, i) =>
          text(c, str, { x: w * 0.12, y: (h * (i + 0.55)) / 4.6 + h * 0.04, size: h * 0.13, font: 'mono', weight: i ? 600 : 800, fill: i ? '#2B3A55' : '#8B1A1A', align: 'left', maxWidth: w * 0.85 }),
        );
      },
      { t: 0.46, at: s.p(0, -1.12, 0.35), w: 1.25, aspect: 0.42, px: 512, blend: 'alpha', hold: 0.38, pop: 0.12, ease: 'back.out(2)' },
    );
    note.mesh.rotation.z = 0.04;
    s.at(0.46, () => s.fx.sfx('card_whoosh', { volume: 0.25, rate: 1.6 }));
  },
  // Nicholas D. Wolfwood — the Punisher, his cloth-wrapped cross, slams down on the pedestal; the wrappings tear and its arm rattles off a burst.
  'nicholas-d-wolfwood': (s) => {
    const g = floorFrame(s);
    const X = -0.88;
    const Z = 0.28;
    const cr = new THREE.Group();
    cr.position.set(X, 0, Z);
    cr.rotation.y = 0.25;
    cr.scale.setScalar(1.35);
    g.add(cr);
    const steel = solidMat(s, '#6A6D78', { metal: 0.7, rough: 0.3, emissive: '#9A9AAA', emissiveIntensity: 0.45 });
    const cloth = solidMat(s, '#D8D3C4', { metal: 0, rough: 0.9 });
    const post = prop(s, new THREE.BoxGeometry(0.15, 0.95, 0.08), steel, undefined, cr);
    post.position.y = 0.475;
    const arm = prop(s, new THREE.BoxGeometry(0.6, 0.14, 0.08), steel, undefined, cr);
    arm.position.y = 0.68;
    for (const y of [0.18, 0.34, 0.5]) {
      const band = prop(s, new THREE.BoxGeometry(0.17, 0.045, 0.1), cloth, undefined, cr);
      band.position.y = y;
      band.rotation.z = 0.18;
    }
    for (const x of [-0.18, 0.18]) {
      const band = prop(s, new THREE.BoxGeometry(0.045, 0.16, 0.1), cloth, undefined, cr);
      band.position.set(x, 0.68, 0);
    }
    fly(s, cr, { from: [X, 1.8, Z], to: [X, 0, Z], dur: 0.15, ease: 'power3.in' });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.8 }));
    s.at(0.15, () => {
      const p = wp(g, X, 0.02, Z);
      s.fx.shockwave(p, { color: '#D8D3C4', radius: 0.7, duration: 0.32, facing: 'y', intensity: 2 });
      smoke(s, p, { count: 10, size: [0.2, 0.36], opacity: [0.3, 0.45], color: ['#B8B2A4', '#8C877F'] });
      flakes(s, wp(cr, 0, 0.5, 0), { color: ['#E8E3D4', '#CFC8B6'], count: 12, shape: 'feather', size: [0.06, 0.1], speed: [1, 2.4], gravity: 2 });
      s.fx.shake(0.16);
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.6 });
    });
    const v = new THREE.Vector3();
    for (let k = 0; k < 6; k++)
      s.at(0.3 + k * 0.045, () => {
        wp(cr, -0.32, 0.68, 0, v);
        glint(s, v, { color: '#FFE6B0', size: 0.3, life: 0.08 });
        streaks(s, v, sdir(s, -1, 0.05), { color: ['#FFE6B0', '#FFFFFF'], count: 3, spread: 0.03, speed: [7, 10], life: [0.12, 0.2] });
        if (k === 0) s.fx.sfx('stat_tick', { volume: 0.35, rate: 1.6 });
      });
    s.at(0.3, () => s.fx.light(wp(cr, -0.35, 0.68, 0.1), { color: '#FFC870', intensity: 3, duration: 0.3, distance: 3 }));
    s.drop(g, 0.84, 0.14);
  },

  // Dr. Neo Cortex — the big yellow «N» stamps itself over the slab like his forehead, and he shrieks for his nemesis: «CRASH BANDICOOOT!».
  'neo-cortex': (s) => {
    const logo = miniature(s, s.p(0, 1.174, 0.045));
    const letter: [number, number][] = [[-0.218, -0.248], [-0.218, 0.248], [-0.093, 0.248], [0.087, -0.036],
      [0.087, 0.248], [0.218, 0.248], [0.218, -0.248], [0.091, -0.248], [-0.085, 0.037], [-0.085, -0.248]];
    logo.cut('#503249', [0, -0.017, 0], letter, 0.128).scale.set(1.118, 1.106, 1);
    logo.cut('#F8C52F', [0, 0, 0.072], letter, 0.038);
    logo.show(0, 0.659, 0.177);
    s.tl.fromTo(logo.pivot.rotation, { y: -1.329 }, { y: 0.168, duration: 0.241, ease: 'back.out(1.29)' }, 0);
    s.at(0.126, () => {
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.3 });
      sparks(s, s.p(0, 1.165, 0.11), { count: 11, color: ['#FFF3C0', '#E2C044'], speed: [1.2, 2.6] });
    });
    const mobile = s.fx.camera.aspect < 0.78;
    const blaster = miniature(s, s.p(mobile ? -0.89 : -1.067, -0.259, 0.128));
    blaster.cut('#713563', [0.134, -0.154, 0], [[0, 0.217], [0.151, 0.217], [0.208, -0.093], [0.191, -0.14],
      [-0.014, -0.139], [0.043, 0.014]], 0.108);
    blaster.ball('#EDD245', [0.048, 0, 0], [0.265, 0.141, 0.143]);
    blaster.rod('*#754893', [-0.343, 0, 0], [-0.101, 0, 0], 0.073, 0.113);
    blaster.rod('*#85438E', [0.198, 0, 0], [0.343, 0, 0], 0.136, 0.043);
    for (let i = 0; i < 3; i++)
      blaster.ring(i % 2 ? '#852D69' : '*#80C1DA', [-0.319 + 0.061 * i, 0, 0],
        0.102 + 0.015 * i, 0.018).rotation.y = Math.PI / 2;
    const lens = blaster.ball('+#8FF459', [-0.384, 0, 0], [0.089, 0.088, 0.088]);
    const cell = blaster.ball('#12A357', [0.06, 0, 0.131], [0.107, 0.079, 0.04]);
    blaster.show(0, 0.742, 0.154);
    if (mobile) blaster.carrier.scale.setScalar(0.74);
    const gun = blaster.pivot;
    s.tl.fromTo(gun.rotation, { z: 0.688 }, { z: -0.286, duration: 0.22, ease: 'power2.out' }, 0);
    for (const [i, col] of ['#7CFF6B', '#5FB8FF'].entries()) {
      const t = 0.222 + i * 0.203;
      s.tl.to(gun.rotation, { z: i ? -0.847 : -0.681, duration: 0.056, repeat: 1, yoyo: true, ease: 'power2.out' }, t);
      s.tl.to(cell.scale, { x: 0.052, duration: 0.073, yoyo: true, repeat: 1 }, t);
      s.at(t, () => {
        const a = lens.getWorldPosition(new THREE.Vector3());
        const b = s.p(mobile ? -1.246 : -2.356, 0.946 - i * 0.38, 0.281);
        s.fx.beam(a, b, { color: col, width: 0.044, duration: 0.13, intensity: 3.26, attack: 0.014 });
        glint(s, a, { color: col, size: 0.292, life: 0.136 });
        sparks(s, b, { count: 9, color: [col, '#FFFFAE'], speed: [1.1, 2.4] });
      });
    }
    word(s, 'CRASH BANDICOOOT!', { t: 0.26, where: 'below', w: 1.7, fill: '#F4D03F', stroke: '#5A2A8C', skew: -0.16, hold: 0.42 });
  },

  // Proto Man — his signature whistle drifts in before he does: a little melody of notes, then the scarf flicks and the shield glints.
  'proto-man': (s) => {
    const note = (glyph: string): ((c: CanvasRenderingContext2D, w: number, h: number) => void) => (c, w, h) =>
      glow(c, '#FF5A4A', 14, () => text(c, glyph, { x: w / 2, y: h / 2, size: h * 0.8, font: 'serif', weight: 700, fill: '#FFE7A0' }));
    const glyphs = ['♪', '♫', '♪', '♬', '♪'];
    glyphs.forEach((gl, i) => {
      const t = i * 0.075;
      const h = emblem(s, note(gl), { t, at: s.p(-1.35 + i * 0.12, 0.5 + Math.sin(i * 1.4) * 0.14 + i * 0.08, 0.1), w: 0.42, px: 128, blend: 'add', hold: 0.42 - i * 0.03, pop: 0.12, drift: 1.2 });
      const end = s.p(-1.2 + i * 0.16, 0.9 + i * 0.1, 0.1);
      s.tl.to(h.obj.position, { x: end.x, y: end.y, z: end.z, duration: 0.55, ease: 'sine.out' }, t);
    });
    s.at(0, () => s.fx.sfx('ui_hover', { volume: 0.45, rate: 1.5 }));
    s.at(0.3, () => s.fx.sfx('ui_hover', { volume: 0.4, rate: 1.9 }));
    s.at(0.42, () => {
      flakes(s, s.p(1.3, 0.55, 0.05), { color: ['#FFC107', '#FFD54F'], count: 8, shape: 'feather', size: [0.06, 0.1], dir: [1, 0.4, 0], speed: [0.8, 1.6], gravity: 0.6 });
      glint(s, s.p(1.25, -0.25, 0.12), { color: '#FFE0D0', size: 0.5 });
      s.fx.light(s.p(1.25, -0.25, 0.3), { color: '#D32F2F', intensity: 2.5, duration: 0.3, distance: 3 });
    });
  },

  // Clank — his heli-pack unfolds above the slab: twin rotors whir up, green eye-lights blink, downwash streaks blow past.
  clank: (s) => {
    const mobile = s.fx.camera.aspect < 0.78;
    const g = frame(s, 0, 1.078, -0.07);
    const assembly = new THREE.Group();
    g.add(assembly);
    const kit = parts(s, assembly);
    kit.ball('*#B5C1C6', [0, -0.036, 0], [0.247, 0.124, 0.17]);
    kit.rod('*#789294', [0, 0.004, 0], [0, 0.164, 0], 0.024);
    kit.ball('+#FF4E3D', [0, 0.169, 0], [0.038, 0.039, 0.039]);
    kit.box('#415059', [0, -0.064, 0.138], [0.349, 0.113, 0.071]);
    kit.box('#1B272A', [0, -0.161, 0.024], [0.166, 0.041, 0.155]);
    popIn(s, assembly, 0, 0.16, mobile ? 0.863 : 1);
    for (const sign of [-1, 1]) {
      const arm = new THREE.Group();
      assembly.add(arm);
      arm.position.set(0.124 * sign, 0.01, 0);
      arm.rotation.z = sign * 1.137;
      const t = sign < 0 ? 0.04 : 0.078;
      s.tl.to(arm.rotation, { z: sign * 0.07, duration: 0.176, ease: 'back.out(1.465)' }, t);
      kit.rod('*#8896A5', [0, 0, 0], [sign * 0.234, 0, 0], 0.046, 0.036, arm);
      kit.rod('*#D6E4EC', [sign * 0.214, 0, 0], [sign * 0.484, 0, 0], 0.023, 0.023, arm);
      kit.rod('*#899299', [sign * 0.484, -0.041, 0], [sign * 0.484, 0.099, 0], 0.084, 0.048, arm);
      const rotor = new THREE.Group();
      rotor.position.set(sign * 0.484, 0.089, 0);
      rotor.rotation.x = 0.448;
      arm.add(rotor);
      kit.ball('#5FCF58', [0, 0.016, 0], [0.07, 0.057, 0.07], rotor);
      for (let k = 0; k < 3; k++) {
        const blade = new THREE.Group();
        blade.rotation.y = TAU * k / 3;
        rotor.add(blade);
        kit.box('*#CBDBE2', [0.222, 0, 0], [0.407, 0.021, 0.059], blade).rotation.x = 0.223;
        kit.box('#F4C84C', [0.411, 0, 0], [0.052, 0.022, 0.062], blade).rotation.x = 0.223;
      }
      const speed = sign * (s.ctx.sm.rig.calm ? 3.124 : 19);
      s.tl.to(rotor.rotation, { y: speed * 0.197, duration: 0.23, ease: 'power1.in' }, t);
      s.tl.to(rotor.rotation, { y: speed, duration: 0.467, ease: 'none' }, t + 0.23);
      s.tl.to(rotor.rotation, { y: speed * 1.17, duration: 0.18, ease: 'power1.out' }, t + 0.697);
      kit.ring('*#616F79', [0.107 * sign, -0.047, 0.18], 0.062, 0.016);
      const eye = kit.ball('+#70FA5A', [0.107 * sign, -0.047, 0.185], [0.059, 0.056, 0.026]);
      s.tl.to(eye.scale, { y: 0.006, duration: 0.048, yoyo: true, repeat: 1 }, 0.424);
    }
    s.tl.to(assembly.position, { y: 0.148, duration: 0.224, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.235);
    s.tl.to(assembly.rotation, { z: -0.113, duration: 0.198, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.257);
    s.at(0, () => s.fx.sfx('ui_swap', { volume: 0.35, rate: 1.7 }));
    for (const t of [0.2, 0.4, 0.6])
      s.at(t, () => {
        streaks(s, s.p(0, 1.0, -0.05), [0, -1, 0], { color: ['#E8F6FF', '#9FFFA0'], count: 10, spread: [0.6, 0.04, 0.1], speed: [4, 6], life: [0.12, 0.2] });
      });
    s.at(0.18, () => {
      for (const x of [-0.12, 0.12]) glint(s, s.p(x, 0.98, 0.1), { color: '#9FFFA0', size: 0.22 });
      s.fx.sfx('ui_click', { volume: 0.35, rate: 1.8 });
    });
    s.drop(g, 0.86, 0.14);
  },

  // Tails — the Tornado biplane buzzes over the top of the slab, prop spinning, and loops a golden ring on the way past: ding!
  tails: (s) => {
    const plane = s.fx.add(new THREE.Group());
    plane.quaternion.copy(s.fx.camera.quaternion);
    plane.scale.setScalar(1.6);
    const blue = solidMat(s, '#1E6FE0', { metal: 0.4, rough: 0.35 });
    const white = solidMat(s, '#F2F2EE', { metal: 0.2, rough: 0.4 });
    const body = prop(s, new THREE.CylinderGeometry(0.035, 0.05, 0.34, 10), blue, undefined, plane);
    body.rotation.z = Math.PI / 2;
    for (const y of [0.05, -0.04]) {
      const wing = prop(s, new THREE.BoxGeometry(0.1, 0.012, 0.46), white, undefined, plane);
      wing.position.set(0.04, y, 0);
    }
    const tailFin = prop(s, new THREE.BoxGeometry(0.07, 0.08, 0.01), blue, undefined, plane);
    tailFin.position.set(-0.16, 0.04, 0);
    const prop1 = prop(s, new THREE.CircleGeometry(0.07, 16), glowMat(s, '#F5A623', { intensity: 1.2, opacity: 0.55 }).material, undefined, plane);
    prop1.position.x = 0.18;
    prop1.rotation.y = Math.PI / 2;
    plane.rotateY(-0.35);
    fly(s, plane, { from: s.p(-2.4, 1.0, 0.1), to: s.p(2.4, 1.32, 0.1), dur: 0.62, arc: 0.06, ease: 'none', trail: { color: '#FFE2A8', width: 0.03, length: 18, intensity: 1.2 } });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.9 }));
    const ringAt = s.p(0.35, 1.28, 0.12);
    const ring = prop(s, new THREE.TorusGeometry(0.11, 0.022, 8, 28), solidMat(s, '#FFD23F', { metal: 0.95, rough: 0.2, emissive: '#F5A623', emissiveIntensity: 0.6 }), ringAt);
    ring.quaternion.copy(s.fx.camera.quaternion);
    s.tl.to(ring.rotation, { y: ring.rotation.y + 12, duration: 0.4, ease: 'none' }, 0);
    s.at(0.36, () => {
      ring.visible = false;
      motes(s, ringAt, { color: ['#FFF3C0', '#FFD23F'], count: 16, spread: 0.12, speed: [0.6, 1.4], shape: 'star' });
      glint(s, ringAt, { color: '#FFF8D0', size: 0.45 });
      s.fx.sfx('mythic_coin', { volume: 0.35, rate: 1.4 });
    });
    s.drop(ring, 0.38, 0.02);
    s.drop(plane, 0.64, 0.04);
  },

  // Ellen Ripley — the M314 motion tracker pings beside the slab, the blip closing in: 12 m… 6 m… 2 m — it's right here.
  'ellen-ripley': (s) => {
    const tracker = (dist: string, r: number): ((c: CanvasRenderingContext2D, w: number, h: number) => void) => (c, w, h) => {
      c.fillStyle = 'rgba(6,24,10,0.85)';
      c.fillRect(0, 0, w, h);
      const cx = w / 2;
      const cy = h * 0.92;
      c.save();
      c.beginPath();
      c.moveTo(cx, cy);
      c.arc(cx, cy, h * 0.86, -Math.PI * 0.82, -Math.PI * 0.18);
      c.closePath();
      c.clip();
      radial(c, cx, cy, h * 0.86, [
        [0, 'rgba(90,255,120,0.05)'],
        [1, 'rgba(90,255,120,0.22)'],
      ]);
      c.strokeStyle = 'rgba(120,255,140,0.55)';
      c.lineWidth = 2;
      for (const k of [0.3, 0.55, 0.8]) {
        c.beginPath();
        c.arc(cx, cy, h * k, 0, TAU);
        c.stroke();
      }
      glow(c, '#7CFF8A', 16, () => {
        c.fillStyle = '#D8FFD8';
        c.beginPath();
        c.arc(cx + w * 0.05, cy - h * r, h * 0.05, 0, TAU);
        c.fill();
      });
      c.restore();
      text(c, dist, { x: w * 0.06, y: h * 0.12, size: h * 0.13, font: 'mono', weight: 700, fill: '#9CFFA6', align: 'left' });
    };
    const at = s.p(s.fx.camera.aspect < 1 ? -0.99 : -1.26, -0.1, 0.12);
    const steps: [string, number][] = [
      ['12 M', 0.78],
      ['06 M', 0.5],
      ['02 M', 0.22],
    ];
    steps.forEach(([d, r], i) => {
      const t = i * 0.2;
      const h = sprite(s, { draw: tracker(d, r), w: s.fx.camera.aspect < 1 ? 0.77 : 1.07, aspect: 0.62, px: 384, at, blend: 'alpha', opacity: 0 });
      h.mesh.rotation.z = 0.06;
      s.tl.set(h.mat, { opacity: 1 }, t);
      if (i < steps.length - 1) s.tl.set(h.mat, { opacity: 0 }, t + 0.2);
      if (i === 0) popIn(s, h.obj, 0, 0.12, 1, 'power3.out');
      s.drop(h.obj, i < steps.length - 1 ? t + 0.22 : 0.86, i < steps.length - 1 ? 0.02 : 0.14);
      s.at(t, () => s.fx.shockwave(at, { color: '#7CFF8A', radius: 0.5, duration: 0.25, facing: 'camera', intensity: 1.6 }));
    });
    s.at(0, () => s.fx.sfx('stat_tick', { volume: 0.4, rate: 0.55 }));
    s.at(0.4, () => {
      s.fx.sfx('stat_tick', { volume: 0.45, rate: 0.7 });
      s.fx.light(at, { color: '#7CFF8A', intensity: 2, duration: 0.3, distance: 3 });
    });
  },

  // Mandark — the evil genius cackle in his own staccato rhythm: «HA HA HA… ha ha… HA!», with a lab bolt crackling between the words.
  mandark: (s) => {
    const parts: [string, number, number, number, number][] = [
      ['HA HA HA', -1.15, 1.05, 1.05, 0],
      ['ha ha', 1.2, 0.85, 0.6, 0.16],
      ['HA!', 0, 1.35, 0.8, 0.3],
    ];
    for (const [str, x, y, w, t] of parts)
      word(s, str, { t, at: s.p(x, y, 0.05), w, fill: '#F2E6FF', stroke: '#C62828', skew: -0.18, hold: 0.62 - t, halo: '#6A1B9A' });
    s.at(0.12, () => {
      s.fx.bolt(s.p(-1.9, 0.4, -0.2), s.p(-1.3, -0.5, -0.1), { color: '#E57CFF', width: 0.03, duration: 0.2, intensity: 4 });
      s.fx.sfx('mythic_thunder', { volume: 0.22, rate: 1.6 });
    });
    s.at(0.3, () => s.fx.bolt(s.p(1.9, 0.5, -0.2), s.p(1.35, -0.4, -0.1), { color: '#E57CFF', width: 0.03, duration: 0.2, intensity: 4 }));
  },

  // Cyberdemon — the arm-launcher thumps out three rockets that arc over the slab and blow up the far side; then a hoof stomp cracks the pedestal.
  cyberdemon: (s) => {
    const launchX = s.fit(-0.967, -0.738);
    const launcher = s.p(launchX, 0.61, -0.079);
    const mount = frame(s, launchX, 0.61, -0.079);
    const cannon = new THREE.Group();
    mount.add(cannon);
    const armor = parts(s, cannon);
    const steel = '*#89939B', iron = '*#383742', copper = '*#A75B38', flesh = '#903624';
    cannon.rotation.z = 0.543;
    cannon.scale.setScalar(s.fit(1.047, 0.767));
    armor.rod(flesh, [-0.792, -0.189, 0], [-0.477, 0, 0], 0.21, 0.234);
    armor.ball(flesh, [-0.632, 0, 0], [0.186, 0.221, 0.192]);
    for (let i = 0; i < 3; i++)
      armor.rod('*#CCB392', [-0.716 + i * 0.091, 0.148, 0], [-0.841 + i * 0.091, 0.394 - i * 0.059, 0.026], 0.068, 0.001);
    armor.rod(iron, [-0.56, 0, 0], [-0.171, 0, 0], 0.241, 0.214);
    armor.rod(steel, [-0.46, 0, 0], [-0.246, 0, 0], 0.257, 0.25);
    for (let i = 0; i < 7; i++) {
      const a = i * TAU / 7, y = 0.206 * Math.cos(a), z = 0.206 * Math.sin(a);
      armor.rod(copper, [-0.543, y, z], [-0.182, y, z], 0.056);
      armor.rod('+#FF4C13', [-0.412, y * 1.206, z * 1.206], [-0.257, y * 1.206, z * 1.206], 0.018);
    }
    const slide = new THREE.Group();
    cannon.add(slide);
    armor.rod(iron, [-0.316, 0, 0], [-0.052, 0, 0], 0.168, 0.133, slide);
    armor.rod(steel, [-0.092, 0, 0], [-0.012, 0, 0], 0.16, 0.158, slide);
    armor.rod(iron, [-0.016, 0, 0], [0.001, 0, 0], 0.129, 0.125, slide);
    armor.rod('+#FE5117', [-0.003, 0, 0], [0.009, 0, 0], 0.08, 0.071, slide);
    for (let i = 0; i < 3; i++) {
      s.tl.to(slide.position, { x: -0.136, duration: 0.032, ease: 'power2.out' }, i * 0.1);
      s.tl.to(slide.position, { x: 0, duration: 0.064, ease: 'power1.inOut' }, i * 0.1 + 0.032);
      s.tl.to(cannon.rotation, { z: 0.612, duration: 0.041, repeat: 1, yoyo: true }, i * 0.1);
    }
    s.drop(mount, 0.341, 0.172);
    const shellMat = solidMat(s, '#8A8E94', { metal: 0.8, rough: 0.35 });
    const tipMat = solidMat(s, '#B0352A', { metal: 0.4, rough: 0.4 });
    const targets = [s.p(s.fit(1.283, 0.946), -0.459, 0.143), s.p(s.fit(1.625, 0.96), 0.503, -0.144), s.p(s.fit(1.416, 0.834), -0.914, 0.241)];
    targets.forEach((tgt, i) => {
      const r = s.fx.add(new THREE.Group());
      const body = prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8), shellMat, undefined, r);
      body.rotation.z = -Math.PI / 2;
      const nose = prop(s, new THREE.ConeGeometry(0.03, 0.07, 8), tipMat, undefined, r);
      nose.rotation.z = -Math.PI / 2;
      nose.position.x = 0.13;
      r.quaternion.copy(s.fx.camera.quaternion);
      r.rotateZ(0.606);
      const rocket = parts(s, r);
      rocket.rod('+#FF8923', [-0.09, 0, 0], [-0.257, 0, 0], 0.024, 0.001);
      for (const sign of [-1, 1]) rocket.cut(iron, [-0.074, sign * 0.033, 0], [[0, 0.064], [0.073, 0], [0.019, 0]], 0.013).scale.y = sign;
      r.scale.setScalar(s.fit(1.688, 1.307));
      const t = i * 0.1;
      s.at(t, () => {
        glint(s, launcher, { color: '#FFB060', size: 0.35, life: 0.12 });
        smoke(s, launcher, { count: 3, size: [0.12, 0.2], opacity: [0.3, 0.45] });
        if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.3, rate: 1.7 });
      });
      fly(s, r, {
        from: launcher,
        to: tgt,
        t,
        dur: 0.26,
        arc: 0.614 + 0.049 * i,
        ease: 'power1.in',
        spin: [0, 0, -5.31],
        trail: { color: '#BBB4A8', width: 0.05, length: 14, intensity: 0.8 },
        onArrive: () => {
          r.visible = false;
          s.fx.sphere(tgt, { color: '#FF8A3A', radius: 0.32, duration: 0.3, mode: 'energy', intensity: 2.4, grow: 0.06 });
          sparks(s, tgt, { count: 14, color: ['#FFE0A0', '#FF6A1A'], speed: [1.5, 3.5] });
          smoke(s, tgt, { count: 5, size: [0.2, 0.34], opacity: [0.3, 0.45], color: ['#4A4440', '#6A625A'] });
          if (i === 0) s.fx.light(tgt, { color: '#FF8A3A', intensity: 6, duration: 0.35, distance: 4 });
        },
      });
      s.at(t + 0.28, () => s.fx.remove(r));
    });
    const foot = floorFrame(s);
    const shin = new THREE.Group();
    foot.add(shin);
    shin.position.set(-0.708, 0.823, 0.419);
    const hoof = parts(s, shin);
    hoof.rod(flesh, [0, 0.143, 0], [-0.186, 0.704, -0.102], 0.198, 0.141);
    hoof.rod(iron, [-0.033, 0.226, 0], [-0.132, 0.498, -0.061], 0.229, 0.212);
    for (let i = 0; i < 4; i++) {
      const r = hoof.ring(i % 2 ? copper : steel, [-0.026 - i * 0.031, 0.217 + i * 0.079, -0.019 * i], 0.216, 0.027);
      r.rotation.set(Math.PI / 2 - 0.18, 0.302, 0, 'ZXY');
    }
    for (const side of [-1, 1]) {
      const toe = hoof.rod('*#614433', [side * 0.124, 0.022, 0.097], [side * 0.091, 0.214, 0.033], 0.137, 0.098);
      toe.scale.z = 1.517;
      hoof.rod('*#C6B187', [side * 0.103, 0.135, 0.218], [side * 0.168, 0.031, 0.332], 0.066, 0.004);
    }
    shin.rotation.x = -0.524;
    shin.rotation.y = 0.298;
    popIn(s, shin, 0.292, 0.167, s.fit(1.184, 0.944), 'power2.out');
    s.tl.to(shin.position, { y: 0.022, duration: 0.133, ease: 'power3.in' }, 0.427);
    s.tl.to(shin.rotation, { x: 0, duration: 0.135, ease: 'power2.in' }, 0.425);
    s.tl.to(shin.scale, { y: s.fit(0.953, 0.804), duration: 0.049, yoyo: true, repeat: 1 }, 0.56);
    s.drop(foot, 0.792, 0.17);
    s.at(0.56, () => {
      const p = s.disc.clone().addScaledVector(s.right, -0.708).addScaledVector(s.toCam, 0.431);
      p.y = s.disc.y + 0.02;
      s.fx.crack(p, { color: '#FF5A1F', radius: 0.55, duration: 0.6, intensity: 4 });
      s.fx.shockwave(p, { color: '#FFB060', radius: 1.1, duration: 0.35, facing: 'y', intensity: 2.2 });
      smoke(s, p, { count: 8, size: [0.2, 0.35], opacity: [0.3, 0.45], color: ['#5A524A', '#7A7068'] });
      s.fx.shake(0.22);
      s.fx.sfx('vfx_impact', { volume: 0.35, rate: 0.6 });
    });
  },

  // Wolf O'Donnell — his Wolfen screams across the top of the slab, spits two red lasers and taunts: «CAN'T LET YOU DO THAT, STAR FOX!».
  'wolf-odonnell': (s) => {
    const ship = s.fx.add(new THREE.Group());
    ship.quaternion.copy(s.fx.camera.quaternion);
    const bank = new THREE.Group();
    ship.add(bank);
    const hull = parts(s, bank);
    hull.rod('*#B4ABBA', [0.26, 0, 0], [-0.46, 0, 0], 0.105, 0.008);
    hull.ball('#4A2158', [-0.04, 0.06, 0], [0.17, 0.087, 0.089]);
    hull.rod('+#B388FF', [0.23, 0, 0], [0.46, 0, 0], 0.079, 0.001);
    for (const top of [-1, 1]) for (const side of [-1, 1]) {
      const wing = new THREE.Group();
      bank.add(wing);
      wing.rotation.x = top * side * 0.67;
      hull.cut('#BB274D', [0, 0, 0], [[-0.18, 0], [0.26, top * 0.51], [0.28, top * 0.35], [0.13, 0]], 0.023, wing);
      hull.rod('*#B3BAD3', [-0.17, 0, 0.02], [0.23, top * 0.47, 0.02], 0.04, 0.006, wing);
      hull.rod('*#E6DFDF', [0.25, top * 0.38, 0], [0, top * 0.38, 0], 0.033, 0.008, wing);
    }
    bank.rotation.set(0.13, -0.5, 0.2);
    s.tl.to(bank.rotation, { x: 2.85, y: 0.36, z: -0.2, ease: 'sine.inOut', duration: 0.61 }, 0);
    fly(s, ship, { from: s.p(s.fit(2.5, 1.753), 1.14, 0.1), to: s.p(s.fit(-2.61, -1.84), 0.85, 0.2), dur: 0.61, arc: 0.32, ease: 'none', trail: { color: '#D1B8FF', width: 0.053, length: 14, intensity: 1.15 } });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.1 }));
    const v = new THREE.Vector3();
    for (const t of [0.16, 0.24])
      s.at(t, () => {
        ship.getWorldPosition(v);
        s.fx.beam(v, v.clone().addScaledVector(sdir(s, -1, -0.12), 2.2), { color: '#FF3B30', width: 0.04, duration: 0.12, intensity: 4.5, attack: 0.01 });
        if (t < 0.2) s.fx.sfx('mythic_laser', { volume: 0.3, rate: 1.9 });
      });
    s.drop(ship, 0.61, 0.04);
    word(s, "CAN'T LET YOU DO THAT, STAR FOX!", { t: 0.3, where: 'below', w: 2.45, aspect: 0.18, fill: '#E9DDFF', stroke: '#4A2C6E', skew: -0.14, hold: 0.45 });
  },

  // Jack Cooper — the grapple fires and snaps taut to the upper right; BT-7274's link lights up: Protocol 1, Protocol 3.
  'jack-cooper': (s) => {
    const a = s.p(-1.1, -0.38, -0.26);
    const b = s.p(s.fx.camera.aspect < 1 ? 1.05 : 1.73, 1.18, -0.11);
    const rod = prop(s, rodGeo(0.009), glowMat(s, '#F28C28', { intensity: 1.55 }).material);
    const hook = frame(s);
    const latch = parts(s, hook);
    hook.rotateZ(Math.atan2(1.56, b.clone().sub(a).dot(s.right)));
    latch.rod('*#B8B8AA', [-0.13, 0, 0], [0.15, 0, 0], 0.049, 0.018);
    latch.ring('+#7FD3FF', [-0.04, 0, 0.023], 0.053, 0.009);
    for (const side of [-1, 1]) {
      const claw = latch.cut('*#CACDBC', [0.083, 0, 0], [[0.04, 0], [-0.04, side * 0.15], [-0.17, side * 0.1], [-0.06, side * 0.09], [-0.03, 0]], 0.041);
      claw.rotation.z = side * 0.88;
      s.tl.to(claw.rotation, { z: 0, duration: 0.052, ease: 'power3.out' }, 0.09);
      s.tl.to(claw.rotation, { z: side * 0.76, duration: 0.08 }, 0.32);
    }
    const st = { u: 0.001 };
    const tip = new THREE.Vector3();
    const upd = (): void => {
      tip.copy(a).lerp(b, st.u);
      span(rod, a, tip);
      hook.position.copy(tip);
    };
    upd();
    s.tl.to(st, { u: 1, duration: 0.14, ease: 'power2.out', onUpdate: upd }, 0);
    s.at(0, () => s.fx.sfx('ui_swap', { volume: 0.35, rate: 1.8 }));
    s.at(0.14, () => sparks(s, b, { count: 10, color: ['#FFD8A8', '#F28C28'], speed: [1, 2.5] }));
    s.tl.to(st, { u: 0.001, duration: 0.12, ease: 'power2.in', onUpdate: upd }, 0.34);
    s.drop(rod, 0.48, 0.02);
    s.drop(hook, 0.48, 0.02);
    // BT's cyclopean optic over the slab, then the protocols
    glint(s, s.p(0, 1.2, 0.05), { color: '#7FD3FF', size: 0.5 });
    emblem(s, panel(['COOPER // LINK STABILITO', '01  COLLEGARSI AL PILOTA', '03  PROTEGGERE IL PILOTA'], { fill: '#FFE2C0', halo: '#F28C28', bg: 'rgba(80,40,10,0.45)' }), {
      t: 0.2,
      at: s.fx.camera.aspect < 1.46 ? s.p(0, 1.34, 0.15) : s.p(-1.48, 0.99, -0.07),
      w: 2.0,
      aspect: 0.268,
      px: 512,
      blend: 'add',
      hold: 0.52,
      pop: 0.1,
      ease: 'power3.out',
    });
    s.at(0.2, () => s.fx.sfx('stat_tick', { volume: 0.32, rate: 1.2 }));
  },

  // War Machine — the shoulder rotary cannon spins up and hoses tracers off-frame, then a micro-missile salvo ripples up from the other shoulder.
  'war-machine': (s) => {
    const g = frame(s, 1.02, 0.67, -0.04);
    const gun = new THREE.Group();
    g.add(gun);
    const mk = parts(s, gun);
    mk.box('*#A7AFC3', [-0.133, -0.04, 0], [0.108, 0.184, 0.178]);
    mk.box('#25304D', [-0.131, 0.003, 0.087], [0.085, 0.083, 0.016]);
    mk.box('+#EF3428', [-0.135, 0.005, 0.096], [0.059, 0.011, 0.012]);
    mk.rod('*#BDB9B7', [-0.145, -0.051, 0], [-0.26, -0.222, 0], 0.074, 0.05);
    mk.box('#364256', [-0.19, -0.199, 0], [0.22, 0.056, 0.14]);
    const metal = solidMat(s, '#5A6068', { metal: 0.9, rough: 0.3, emissive: '#5E6C83', emissiveIntensity: 0.63 });
    const housing = prop(s, new THREE.BoxGeometry(0.16, 0.12, 0.12), metal, undefined, gun);
    housing.position.x = -0.06;
    const barrels = new THREE.Group();
    gun.add(barrels);
    for (const x of [0.054, 0.204, 0.25]) mk.rod('*#919EB3', [x, 0, 0], [x + 0.026, 0, 0], 0.063, 0.061, barrels);
    mk.rod('#232634', [0.02, 0, 0], [0.269, 0, 0], 0.024, 0.022, barrels);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const geo = new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6);
      geo.rotateZ(Math.PI / 2);
      const b = prop(s, geo, solidMat(s, '#C0C6CC', { metal: 0.92, rough: 0.2, emissive: '#B1BEC6', emissiveIntensity: 0.45 }), undefined, barrels);
      b.position.set(0.14, Math.cos(a) * 0.035, Math.sin(a) * 0.035);
    }
    gun.rotation.z = 0.35;
    gun.rotation.y = -0.47;
    s.tl.to(gun.position, { x: -0.072, duration: 0.035, repeat: 7, yoyo: true, ease: 'power2.out' }, 0.16);
    popIn(s, gun, 0, 0.12, s.fx.camera.aspect < 1 ? 1.63 : 2.27, 'back.out(2)');
    s.tl.to(barrels.rotation, { x: 40, duration: 0.6, ease: 'power2.in' }, 0);
    s.at(0, () => s.fx.sfx('ui_swap', { volume: 0.3, rate: 0.8 }));
    const v = new THREE.Vector3();
    const dir = sdir(s, 1, 0.38);
    for (let k = 0; k < 8; k++)
      s.at(0.16 + k * 0.035, () => {
        wp(gun, 0.3, 0, 0, v);
        glint(s, v, { color: '#FFE6B0', size: 0.25, life: 0.06 });
        streaks(s, v, dir, { color: ['#FFE6B0', '#FFB347'], count: 3, spread: 0.02, speed: [8, 11], life: [0.12, 0.2] });
        if (k % 3 === 0) s.fx.beam(v, v.clone().addScaledVector(dir, 2.2), { color: '#FFD58A', width: 0.025, duration: 0.06, intensity: 3.5, attack: 0.01 });
        if (k === 0) s.fx.sfx('stat_tick', { volume: 0.35, rate: 1.8 });
      });
    s.at(0.16, () => s.fx.light(s.p(1.6, 0.9, 0.2), { color: '#FFC870', intensity: 3, duration: 0.45, distance: 3 }));
    // micro-missiles from the left shoulder
    const box = s.fx.add(new THREE.Group());
    const origin = s.p(-1.25, 0.75, 0.05);
    for (let i = 0; i < 6; i++) {
      const m = prop(s, new THREE.SphereGeometry(0.022, 8, 6), glowMat(s, '#FFE0B0', { intensity: 3 }).material, undefined, box);
      const tgt = s.p(-1.6 - i * 0.18, 1.6 + (i % 3) * 0.15, -0.2);
      fly(s, m, {
        from: origin,
        to: tgt,
        t: 0.38 + i * 0.03,
        dur: 0.22,
        arc: 0.12,
        trail: { color: '#C9C2B6', width: 0.03, length: 10, intensity: 0.8 },
        onArrive: () => {
          m.visible = false;
          sparks(s, tgt, { count: 6, color: ['#FFE0A0', '#FF8A3A'], speed: [1, 2.5] });
        },
      });
    }
    s.at(0.38, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.9 }));
    s.drop(box, 0.8, 0.04);
    s.drop(g, 0.8, 0.12);
  },

  // Kevin Levin — he soaks up the steel around him: metal flakes are sucked into his fist beside the slab, which hardens into a spiked mace and slams the disc.
  'kevin-levin': (s) => {
    const fist = s.p(-1.19, 0.45, 0.1);
    s.at(0, () => {
      burst(s, {
        count: 30,
        at: fist,
        ring: { radius: [0.45, 0.7], axis: 'z' },
        velocity: { radial: [-2.6, -2.0] },
        life: [0.22, 0.26],
        size: [0.043, 0.08],
        color: ['#B8C2C8', '#7D8A92', '#E0E6EA'],
        drag: 0,
        shape: 'shard',
        spin: [-10, 10],
        intensity: [1.2, 1.8],
      });
      motes(s, fist, { color: ['#7CFF6B', '#2E7D32'], count: 10, spread: 0.3, speed: [0.2, 0.5] });
      s.fx.sfx('ui_swap', { volume: 0.3, rate: 0.7 });
    });
    const mace = s.fx.add(new THREE.Group());
    mace.position.copy(fist);
    const steel = solidMat(s, '#9AA4AB', { metal: 0.95, rough: 0.25, emissive: '#2E7D32', emissiveIntensity: 0.29 });
    prop(s, new THREE.DodecahedronGeometry(0.156, 0), steel, undefined, mace);
    const alloy = parts(s, mace);
    for (const a of [-0.74, 0.74]) {
      const seam = alloy.ring('+#76F965', [0, 0, 0], 0.144, 0.006);
      seam.rotation.set(a, 0.22, 0);
    }
    const tips = solidMat(s, '#DBDEE5', { metal: 0.78, rough: 0.28, emissive: '#B9C1D4', emissiveIntensity: 0.45 });
    for (const d of [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0.7, 0.7, 0],
      [-0.7, 0.7, 0],
      [0.7, -0.7, 0],
      [-0.7, -0.7, 0],
    ] as const) {
      const sp = prop(s, new THREE.ConeGeometry(0.043, 0.154, 6), tips, undefined, mace);
      const n = new THREE.Vector3(...d).normalize();
      sp.position.copy(n).multiplyScalar(0.17);
      sp.quaternion.setFromUnitVectors(Y_AXIS, n);
    }
    popIn(s, mace, 0.24, 0.12, 1.98, 'back.out(2.4)');
    s.at(0.24, () => {
      glint(s, fist, { color: '#E8F5E9', size: 0.45 });
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.4 });
    });
    const floor = s.disc.clone().addScaledVector(s.right, -0.8).addScaledVector(s.toCam, 0.3);
    floor.y = s.disc.y + 0.41;
    s.tl.to(mace.position, { x: floor.x, y: floor.y, z: floor.z, duration: 0.14, ease: 'power3.in' }, 0.42);
    s.tl.to(mace.rotation, { z: -1.4, duration: 0.14, ease: 'power3.in' }, 0.42);
    s.at(0.56, () => {
      const p = floor.clone().setY(s.disc.y + 0.02);
      s.fx.shockwave(p, { color: '#C0CCD2', radius: 0.8, duration: 0.3, facing: 'y', intensity: 2.2 });
      sparks(s, p, { count: 16, color: ['#FFFFFF', '#B8C2C8'], speed: [1.5, 3.5] });
      smoke(s, p, { count: 6, size: [0.16, 0.28], opacity: [0.3, 0.4] });
      s.fx.shake(0.16);
      s.fx.sfx('vfx_impact', { volume: 0.32, rate: 1.2 });
    });
    s.drop(mace, 0.78, 0.12);
  },

  // Generale Grievous — four arms, four lightsabers: a whirling wheel of blue and green blades beside the slab. «Generale Kenobi…» *cough cough*.
  'generale-grievous': (s) => {
    const narrow = s.fx.camera.aspect < 1.1;
    const g = frame(s, narrow ? 1.02 : 1.31, 0.05, -0.12);
    if (narrow) g.scale.setScalar(0.76);
    const wheel = new THREE.Group();
    g.add(wheel);
    const rig = parts(s, wheel);
    rig.ring('*#D6C9A6', [0, 0, 0], 0.117, 0.042);
    rig.ring('+#98CDDE', [0, 0, 0], 0.066, 0.009);
    // Four offset, hinged grips. Ignite the opposing pairs a few frames apart.
    for (let i = 0; i < 4; i++) {
      const cyan = i % 2 === 0;
      const arm = new THREE.Group();
      arm.rotation.z = i * Math.PI / 2 + 0.41;
      wheel.add(arm);
      rig.rod('*#D5C9B2', [0, 0.081, 0], [-0.108, 0.22, 0], 0.044, 0.031, arm);
      rig.ball('#283135', [-0.108, 0.22, 0], [0.056, 0.055, 0.055], arm);
      const hand = new THREE.Group();
      arm.add(hand);
      hand.position.set(-0.109, 0.216, 0);
      rig.rod('*#CAC2AC', [0, 0, 0], [0.118, 0.058, 0], 0.035, 0.042, hand);
      rig.rod('#3F4845', [0.12, -0.014, 0], [0.12, 0.13, 0], 0.037, 0.031, hand);
      rig.rod('*#EAD8A5', [0.12, 0.107, 0], [0.12, 0.148, 0], 0.041, 0.051, hand);
      const plasma = new THREE.Group();
      plasma.position.set(0.12, 0.153, 0);
      hand.add(plasma);
      const hue = cyan ? '#008AFF' : '#12EF44';
      const core = glowMat(s, cyan ? '#A0DEFF' : '#B5FFAE', { intensity: 1.25 }).material;
      const shell = glowMat(s, hue, { intensity: 1.35, opacity: 0.72, fresnel: true }).material;
      rig.part(new THREE.CylinderGeometry(0.01, 0.014, 0.49, 8), core, [0, 0.245, 0], plasma);
      rig.part(new THREE.CylinderGeometry(0.021, 0.042, 0.5, 10), shell, [0, 0.25, 0], plasma);
      plasma.scale.y = 0;
      hand.rotation.z = -1.65;
      const start = cyan ? 0.035 : 0.098;
      s.tl.to(hand.rotation, { z: 0.31, duration: 0.175, ease: 'back.out(1.8)' }, start);
      s.tl.to(plasma.scale, { y: 1, duration: 0.123, ease: 'power1.inOut' }, start + 0.04);
      s.tl.to(hand.rotation, { z: -0.49, duration: 0.26, ease: 'sine.inOut' }, 0.46);
      s.tl.to(plasma.scale, { y: 0, duration: 0.11, ease: 'power2.in' }, start + 0.66);
    }
    popIn(s, wheel, 0, 0.1, 1, 'back.out(1.8)');
    s.tl.to(wheel.rotation, { z: -8.25, x: -0.15, y: -0.24, duration: 0.73, ease: 'power1.inOut' }, 0.06);
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.3 }));
    s.at(0.12, () => s.fx.light(s.p(1.28, 0.05, 0.3), { color: '#40C4FF', intensity: 1.65, duration: 0.6, distance: 3, attack: 0.1 }));
    s.drop(g, 0.78, 0.14);
    word(s, 'GENERALE KENOBI…', { t: 0.22, where: 'above', w: 1.5, font: 'serif', italic: true, fill: '#EDE7D8', stroke: '#2A3A4A', halo: '#00B0FF', hold: 0.36 });
    word(s, 'COF COF', { t: 0.58, at: s.p(-1.25, -0.6, 0.15), w: 0.55, fill: '#E6DFCF', stroke: '#5A5246', skew: -0.1, hold: 0.24 });
  },

  // Bumblebee — the Autobot crest flares behind the slab, then he "talks" the only way he can: a car radio scanning stations, clip by clip.
  bumblebee: (s) => {
    emblem(
      s,
      (c, w) => {
        const u = w / 100;
        glow(c, '#FFC107', 18, () =>
          poly(c, [
            [50 * u, 8 * u],
            [64 * u, 14 * u],
            [86 * u, 10 * u],
            [84 * u, 46 * u],
            [72 * u, 62 * u],
            [72 * u, 82 * u],
            [50 * u, 94 * u],
            [28 * u, 82 * u],
            [28 * u, 62 * u],
            [16 * u, 46 * u],
            [14 * u, 10 * u],
            [36 * u, 14 * u],
          ], { fill: 'rgba(255,193,7,0.25)', stroke: '#FFD54F', lineWidth: 6 * u }),
        );
        c.fillStyle = '#FFD54F';
        for (const sx of [-1, 1]) {
          poly(c, [
            [50 * u + sx * 8 * u, 42 * u],
            [50 * u + sx * 30 * u, 36 * u],
            [50 * u + sx * 26 * u, 48 * u],
          ]);
          c.fill();
        }
        c.fillRect(44 * u, 20 * u, 12 * u, 34 * u);
        c.fillRect(38 * u, 66 * u, 24 * u, 6 * u);
      },
      { t: 0, where: 'behind', w: 1.8, blend: 'add', hold: 0.34, pop: 0.12, ease: 'power3.out', drift: 1.12 },
    );
    s.at(0, () => s.fx.sfx('synergy_link', { volume: 0.3, rate: 1.2 }));
    const radio = (freq: string, clip: string): ((c: CanvasRenderingContext2D, w: number, h: number) => void) => (c, w, h) => {
      c.fillStyle = 'rgba(20,20,22,0.9)';
      c.fillRect(0, 0, w, h);
      c.strokeStyle = '#FFC107';
      c.lineWidth = 3;
      c.strokeRect(2, 2, w - 4, h - 4);
      glow(c, '#FFC107', 10, () => {
        text(c, freq, { x: w * 0.05, y: h * 0.3, size: h * 0.24, font: 'mono', weight: 700, fill: '#FFE082', align: 'left' });
        text(c, clip, { x: w * 0.05, y: h * 0.72, size: h * 0.24, font: 'mono', weight: 700, fill: '#FFFFFF', align: 'left', maxWidth: w * 0.9 });
      });
      c.fillStyle = '#FFC107';
      for (let i = 0; i < 9; i++) {
        const bh = h * (0.12 + ((i * 37) % 23) / 60);
        c.fillRect(w * (0.62 + i * 0.04), h * 0.42 - bh, w * 0.025, bh);
      }
    };
    const at = s.p(0, -1.12, 0.35);
    const clips: [string, string][] = [
      ['FM 88.1', '«…TUTTO A POSTO…»'],
      ['FM 96.4', '«…SONO QUI…»'],
      ['FM 104.7', '«…PRONTO A ROTOLARE!»'],
    ];
    clips.forEach(([f, cl], i) => {
      const t = 0.14 + i * 0.16;
      const h = sprite(s, { draw: radio(f, cl), w: 1.4, aspect: 0.24, px: 512, at, blend: 'alpha', opacity: 0 });
      s.tl.set(h.mat, { opacity: 1 }, t);
      if (i === 0) popIn(s, h.obj, t, 0.1, 1, 'power3.out');
      const last = i === clips.length - 1;
      if (!last) s.tl.set(h.mat, { opacity: 0 }, t + 0.16);
      s.drop(h.obj, last ? 0.86 : t + 0.18, last ? 0.14 : 0.02);
    });
    s.at(0.14, () => s.fx.sfx('ui_click', { volume: 0.4, rate: 1.4 }));
  },

  /* ── epic: a small set piece ─────────────────────────────────────────── */

  // Mechagodzilla — the eyes kindle over the slab and fire the rainbow Space Beam across the floor, the finger missiles ripple out, and the
  // neck shield spins up behind it to deflect the counter-fire.
  mechagodzilla: (s) => {
    const machine = miniature(s, s.p(0, 1.229, -0.417));
    const head = machine.pivot;
    const steel = '*#9EABB7', graphite = '*#444E60';
    machine.rod(graphite, [0, -0.68, -0.09], [0, -0.046, -0.09], 0.278, 0.174);
    for (let j = 0; j < 5; j++) machine.ring(steel, [0, -0.282 - 0.064 * j, -0.09], 0.197 + j * 0.015, 0.024).rotation.x = 1.571;
    const skull = new THREE.Group();
    head.add(skull);
    machine.rod(steel, [0, 0.021, 0], [0, 0.225, 0], 0.278, 0.183, skull);
    machine.rod(graphite, [0, 0.176, -0.042], [0, 0.362, 0.022], 0.087, 0.008, skull);
    machine.box('#242733', [0, -0.031, 0.026], [0.454, 0.174, 0.33], skull);
    machine.box(steel, [0, -0.093, 0.268], [0.304, 0.119, 0.318], skull);
    const jaw = new THREE.Group();
    jaw.position.set(0, -0.139, -0.041);
    skull.add(jaw);
    machine.box(graphite, [0, -0.101, 0.205], [0.317, 0.097, 0.468], jaw);
    machine.box('+#FF4B1D', [0, -0.055, 0.191], [0.201, 0.036, 0.34], jaw);
    for (let i = -2; i < 3; i++) {
      machine.rod(steel, [i * 0.053, -0.143, 0.399], [i * 0.053, -0.208, 0.399], 0.022, 0, skull);
      machine.rod(steel, [i * 0.052, -0.064, 0.418], [i * 0.052, -0.012, 0.418], 0.022, 0, jaw);
    }
    const eyes = [-1, 1].map(sign => {
      machine.rod(steel, [sign * 0.185, -0.074, -0.041], [sign * 0.249, -0.074, -0.041], 0.163, 0.141, skull);
      machine.rod(graphite, [sign * 0.239, -0.074, -0.041], [sign * 0.267, -0.074, -0.041], 0.096, 0.086, skull);
      machine.box(steel, [sign * 0.154, 0.081, 0.192], [0.254, 0.089, 0.159], skull).rotation.z = 0.37 * sign;
      machine.rod(graphite, [sign * 0.083, -0.086, 0.414], [sign * 0.083, -0.081, 0.445], 0.026, 0.024, skull);
      const lens = machine.ball('+#FFB618', [sign * 0.149, 0.001, 0.214], [0.084, 0.044, 0.04], skull);
      lens.rotation.z = sign * 0.246;
      s.at(0.113, () => glint(s, lens.getWorldPosition(new THREE.Vector3()), { color: '#FFD44F', size: 0.314, life: 0.122 }));
      return lens;
    });
    machine.show(0, 0.876, 0.158);
    skull.rotation.set(-0.253, 0.656, 0, 'YXZ');
    s.tl.to(skull.rotation, { y: -0.526, x: 0.347, duration: 0.239, ease: 'power2.out' }, 0.021);
    s.tl.to(skull.rotation, { y: -0.179, x: 0.172, duration: 0.191, ease: 'sine.inOut' }, 0.261);
    s.tl.to(jaw.rotation, { x: 0.389, duration: 0.156, ease: 'power2.out' }, 0.191);
    s.tl.to(jaw.rotation, { x: 0.029, duration: 0.127, ease: 'power2.in' }, 0.429);
    s.tl.to(skull.rotation, { y: s.ctx.sm.rig.calm ? 0.045 : TAU, x: 0, duration: 0.374, ease: 'power1.inOut' }, 0.5);
    s.at(0.02, () => s.fx.sfx('mythic_charge', { volume: 0.3, rate: 1.1 }));
    // All three beams start on the moving lenses. The floor contact
    // sweeps inward and throws sparks from the current point of impact.
    const impact = new THREE.Vector3();
    const origin = new THREE.Vector3();
    const mark = new THREE.Vector3();
    const cols = ['#FF3B30', '#FFD54F', '#40C4FF'];
    const beams = s.fx.add(new THREE.Group());
    const sets = eyes.flatMap(eye => cols.map((color, i) => ({
      eye, d: i - 1, line: prop(s, rodGeo(0.009, 6), glowMat(s, color, { intensity: 1.923 }).material, undefined, beams),
    })));
    beams.visible = false;
    const sweep = { u: 0 };
    const floor = floorFrame(s);
    s.at(0.124, () => {
      s.fx.sfx('mythic_laser', { volume: 0.323, rate: 1.047 });
      beams.visible = true;
    });
    s.tl.to(sweep, { u: 1, duration: 0.297, ease: 'sine.inOut', onUpdate: () => {
      wp(floor, -s.fit(1.678, 1.264) + sweep.u * s.fit(0.85, 0.546), 0.006, -0.141 + sweep.u * 0.634, impact);
      for (const { eye, d, line } of sets) {
        eye.getWorldPosition(origin);
        span(line, origin, mark.copy(impact).addScaledVector(s.right, d * 0.077));
      }
    } }, 0.124);
    for (let i = 0; i < 8; i++) s.at(0.144 + 0.037 * i, () => {
      sparks(s, impact.clone(), { count: 4, color: cols, speed: [1, 2.5] });
      if (i % 3 === 0) smoke(s, impact.clone(), { count: 3, size: [0.124, 0.211], opacity: [0.24, 0.39] });
    });
    s.drop(beams, 0.425, 0.051);
    // Each finger retracts after launching its own tapered projectile.
    for (const sign of [-1, 1]) {
      const arm = miniature(s, s.p(sign * s.fit(0.973, 0.831), -0.416, -0.047));
      arm.pivot.rotation.set(0.132, sign * 0.201, -sign * 0.279, 'ZYX');
      arm.rod(graphite, [0, -0.463, 0], [0, -0.074, 0], 0.169, 0.132);
      for (let j = 0; j < 4; j++) arm.ring(steel, [0, -0.412 + 0.081 * j, 0], 0.171 - 0.009 * j, 0.026).rotation.x = 1.571;
      arm.box(steel, [0, -0.007, 0], [0.392, 0.232, 0.234]);
      arm.box(graphite, [0, 0.063, 0.111], [0.421, 0.082, 0.032]);
      arm.show(0.211, 0.848, 0.148);
      for (let j = -2; j < 3; j++) {
        const t = 0.368 + (sign > 0 ? 0.111 : 0) + (j + 2) * 0.022;
        const socket = new THREE.Group();
        arm.pivot.add(socket);
        socket.position.set(0.085 * j, 0.089, 0.046);
        socket.rotation.z = -j * 0.073;
        arm.rod(graphite, [0, 0, 0], [0, 0.151, 0], 0.039, 0.033, socket);
        arm.ring(steel, [0, 0.116, 0], 0.036, 0.009, socket).rotation.x = 1.571;
        const shell = new THREE.Group();
        socket.add(shell);
        shell.position.y = 0.147;
        arm.rod(steel, [0, -0.094, 0], [0, 0.073, 0], 0.027, 0.028, shell);
        arm.rod('#BD2B21', [0, 0.073, 0], [0, 0.144, 0], 0.029, 0, shell);
        const fire = arm.ball('+#FFA640', [0, -0.11, 0], [0.029, 0.062, 0.032], shell);
        fire.visible = false;
        let stop: ((fade?: number) => void) | undefined;
        s.at(t, () => {
          arm.carrier.attach(shell);
          fire.visible = true;
          stop = s.fx.trail(fire, { color: '#FCE1AC', length: 8, width: 0.025, intensity: 0.79 });
        });
        s.tl.to(socket.position, { y: 0.029, duration: 0.064, repeat: 1, yoyo: true }, t);
        s.tl.to(shell.position, { x: sign * s.fit(0.418, 0.219) + j * 0.203, y: 1.641 + 0.106 * j, z: -0.324, duration: 0.229, ease: 'power2.in' }, t);
        s.at(t + 0.229, () => {
          stop?.(0.103);
          sparks(s, shell.getWorldPosition(new THREE.Vector3()), { count: 5, color: ['#FFE0A0', '#FF6A1A'], speed: [1, 2.4] });
          shell.visible = false;
        });
      }
    }
    s.at(0.36, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 2 }));
    // neck shield: a spinning hexagon of blue light behind the slab
    emblem(
      s,
      (c, w) => {
        const m = w / 2;
        poly(c, ngonPts(m, m, w * 0.44, 6, 0), { fill: 'rgba(64,196,255,0.14)' });
        glow(c, '#40C4FF', 18, () => poly(c, ngonPts(m, m, w * 0.44, 6, 0), { stroke: '#BDEBFF', lineWidth: 8 }));
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * TAU;
          c.strokeStyle = 'rgba(189,235,255,0.6)';
          c.lineWidth = 3;
          c.beginPath();
          c.moveTo(m, m);
          c.lineTo(m + Math.cos(a) * w * 0.44, m + Math.sin(a) * w * 0.44);
          c.stroke();
        }
      },
      { t: 0.5, where: 'behind', w: 2.4, blend: 'add', hold: 0.3, spin: 5, pop: 0.12 },
    );
    s.at(0.5, () => s.fx.shake(0.12));
  },

};

export default SET;
