import * as THREE from 'three/webgpu';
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

/** Shinji's S-DAT player with the LCD reading `track`. */
function drawSdat(track: string): Draw {
  return (c, w, h) => {
    // earphone cord curling away from the top edge
    c.strokeStyle = '#D8DDE2';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(w * 0.78, h * 0.22);
    c.bezierCurveTo(w * 0.85, h * 0.05, w * 0.6, h * 0.02, w * 0.68, h * -0.1);
    c.stroke();
    c.fillStyle = '#8E979F';
    c.beginPath();
    c.roundRect(w * 0.12, h * 0.2, w * 0.76, h * 0.72, 14);
    c.fill();
    c.fillStyle = '#5D656C';
    c.fillRect(w * 0.12, h * 0.2, w * 0.76, h * 0.06);
    c.fillStyle = '#B9E2A6';
    c.fillRect(w * 0.2, h * 0.34, w * 0.6, h * 0.26);
    text(c, `TRACK ${track}`, { x: w * 0.5, y: h * 0.47, size: h * 0.13, font: 'mono', weight: 700, fill: '#203018' });
    c.fillStyle = '#3B4146';
    for (let i = 0; i < 4; i++) {
      c.beginPath();
      c.arc(w * (0.28 + i * 0.15), h * 0.76, h * 0.045, 0, TAU);
      c.fill();
    }
  };
}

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
    const cable = solidMat(s, '#B8BDC4', { metal: 0.9, rough: 0.3 });
    const headMat = solidMat(s, '#EEEBE2', { metal: 0.7, rough: 0.3, emissive: '#C9A43A', emissiveIntensity: 0.25 });
    const box = s.fx.add(new THREE.Group());
    const shots = [
      { a: s.p(-0.3, 0.25, -0.32), b: s.p(-2.05, 1.05, -0.2), t: 0 },
      { a: s.p(0.3, -0.1, -0.32), b: s.p(2.0, -0.55, -0.2), t: 0.06 },
    ];
    shots.forEach(({ a, b, t }, i) => {
      const rod = prop(s, rodGeo(0.012), cable, undefined, box);
      const head = prop(s, new THREE.ConeGeometry(0.05, 0.16, 4), headMat, undefined, box);
      const dir = b.clone().sub(a).normalize();
      head.quaternion.setFromUnitVectors(Y_AXIS, dir);
      const st = { u: 0.001 };
      const tip = new THREE.Vector3();
      const upd = (): void => {
        tip.copy(a).lerp(b, st.u);
        span(rod, a, tip);
        head.position.copy(tip);
      };
      upd();
      rod.visible = false;
      head.visible = false;
      s.at(t, () => {
        rod.visible = true;
        head.visible = true;
      });
      s.tl.to(st, { u: 1, duration: 0.14, ease: 'power2.out', onUpdate: upd }, t);
      s.at(t + 0.14, () => {
        sparks(s, b, { count: 12, color: ['#FFF3C0', '#C9A43A'], speed: [1.5, 3.2] });
        if (i === 0) s.fx.sfx('clash_hit', { volume: 0.32, rate: 1.6 });
      });
      s.tl.to(st, { u: 0.001, duration: 0.14, ease: 'power2.in', onUpdate: upd }, t + 0.24);
    });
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
    const at = s.p(1.5, 0.2, 0.12);
    const tracks = ['25', '26'].map((n, i) => {
      const h = sprite(s, { draw: drawSdat(n), w: 0.82, aspect: 0.9, px: 220, at, blend: 'alpha', opacity: 0 });
      h.mesh.rotation.z = -0.1;
      return { h, i };
    });
    const first = tracks[0]!.h;
    const second = tracks[1]!.h;
    popIn(s, first.obj, 0, 0.14, 1, 'back.out(2.2)');
    s.tl.set(first.mat, { opacity: 1 }, 0);
    second.obj.scale.setScalar(1);
    s.tl.set(second.mat, { opacity: 1 }, 0.24);
    s.tl.set(first.mat, { opacity: 0 }, 0.24);
    s.at(0.24, () => s.fx.sfx('ui_click', { volume: 0.45, rate: 1.1 }));
    s.drop(first.obj, 0.3, 0.02);
    s.drop(second.obj, 0.86, 0.16);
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
    const b = s.p(-2.05, 0.95, -0.05);
    const rod = prop(s, rodGeo(0.016), cable, undefined, box);
    const hand = prop(s, new THREE.BoxGeometry(0.11, 0.13, 0.06), glove, undefined, box);
    hand.quaternion.copy(s.fx.camera.quaternion);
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
    const palm = s.p(1.3, -0.35, 0.12);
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
      s.fx.beam(palm, s.p(2.7, 2.5, -0.25), { color: '#FFF4D0', width: 0.26, duration: 0.38, intensity: 5, attack: 0.03 });
      s.fx.beam(palm, s.p(2.7, 2.5, -0.25), { color: '#FF6A3A', width: 0.42, duration: 0.3, intensity: 1.8, attack: 0.03 });
      glint(s, palm, { color: '#FFFFFF', size: 0.6 });
      s.fx.light(palm, { color: '#FFE8A3', intensity: 7, duration: 0.35, distance: 5 });
      s.fx.flash('#FFF4E0', 0.18, 0.25);
      s.fx.shake(0.2);
      s.fx.sfx('mythic_laser', { volume: 0.4, rate: 0.7 });
    });
    s.drop(core, 0.46, 0.02);
  },

  // Genos — both palms flare beside the slab and the Incineration Cannons blast outward... then his notebook: Saitama-sensei's training secrets.
  genos: (s) => {
    const palms = [-1, 1].map((sx) => s.p(sx * 1.25, 0.1, 0.1));
    const cores = palms.map((p) => {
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
        s.fx.beam(p, end, { color: '#FF7A1A', width: 0.22, duration: 0.3, intensity: 3, attack: 0.03 });
        s.fx.beam(p, end, { color: '#FFF1C4', width: 0.09, duration: 0.28, intensity: 4.5, attack: 0.02 });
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
    emblem(
      s,
      (c, w, h) => {
        glow(c, '#E2C044', 20, () =>
          poly(c, [
            [w * 0.2, h * 0.88],
            [w * 0.2, h * 0.12],
            [w * 0.38, h * 0.12],
            [w * 0.62, h * 0.58],
            [w * 0.62, h * 0.12],
            [w * 0.8, h * 0.12],
            [w * 0.8, h * 0.88],
            [w * 0.62, h * 0.88],
            [w * 0.38, h * 0.42],
            [w * 0.38, h * 0.88],
          ], { fill: '#F4D03F', stroke: '#3B2A10', lineWidth: 10 }),
        );
      },
      { t: 0, at: s.p(0, 1.2, 0.05), w: 0.75, blend: 'alpha', hold: 0.5, pop: 0.16, ease: 'back.out(3)' },
    );
    s.at(0, () => {
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.3 });
      sparks(s, s.p(0, 1.2, 0.1), { count: 14, color: ['#FFF3C0', '#E2C044'], speed: [1.2, 2.6] });
    });
    s.at(0.22, () => {
      // a quick shot from his ray gun, green and blue
      for (const [i, col] of (['#7CFF6B', '#5FB8FF'] as const).entries()) {
        const a = s.p(-1.7, -0.5 + i * 0.12, 0.1);
        s.fx.beam(a, s.p(-3.2, -0.3 + i * 0.2, 0.1), { color: col, width: 0.06, duration: 0.18, intensity: 4, attack: 0.02 });
        glint(s, a, { color: col, size: 0.3 });
      }
    });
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
    const g = frame(s, 0, 1.12, -0.05);
    g.rotateX(-0.45);
    const blade = solidMat(s, '#C9D2D9', { metal: 0.8, rough: 0.3 });
    const hub = solidMat(s, '#66E05A', { metal: 0.3, rough: 0.4, emissive: '#66E05A', emissiveIntensity: 0.6 });
    [-0.34, 0.34].map((x, i) => {
      const r = new THREE.Group();
      r.position.x = x;
      g.add(r);
      for (const ry of [0, Math.PI / 2]) {
        const b = prop(s, new THREE.BoxGeometry(0.56, 0.015, 0.06), blade, undefined, r);
        b.rotation.y = ry;
      }
      prop(s, new THREE.SphereGeometry(0.04, 12, 8), hub, undefined, r);
      popIn(s, r, i * 0.05, 0.14, 1, 'back.out(2.4)');
      s.tl.to(r.rotation, { y: (i ? -1 : 1) * 26, duration: 0.85, ease: 'power2.in' }, 0);
    });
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
    const launcher = s.p(-1.55, 0.45, 0.0);
    const shellMat = solidMat(s, '#8A8E94', { metal: 0.8, rough: 0.35 });
    const tipMat = solidMat(s, '#B0352A', { metal: 0.4, rough: 0.4 });
    const targets = [s.p(1.55, -0.55, 0.2), s.p(2.05, 0.2, -0.1), s.p(1.75, -1.0, 0.4)];
    targets.forEach((tgt, i) => {
      const r = s.fx.add(new THREE.Group());
      const body = prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.2, 8), shellMat, undefined, r);
      body.rotation.z = -Math.PI / 2;
      const nose = prop(s, new THREE.ConeGeometry(0.03, 0.07, 8), tipMat, undefined, r);
      nose.rotation.z = -Math.PI / 2;
      nose.position.x = 0.13;
      r.quaternion.copy(s.fx.camera.quaternion);
      r.scale.setScalar(1.5);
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
        arc: 0.5,
        ease: 'power1.in',
        spin: [0, 0, -2.6],
        trail: { color: '#BBB4A8', width: 0.05, length: 14, intensity: 0.8 },
        onArrive: () => {
          r.visible = false;
          s.fx.sphere(tgt, { color: '#FF8A3A', radius: 0.32, duration: 0.3, mode: 'energy', intensity: 2.4, grow: 0.06 });
          sparks(s, tgt, { count: 14, color: ['#FFE0A0', '#FF6A1A'], speed: [1.5, 3.5] });
          smoke(s, tgt, { count: 5, size: [0.2, 0.34], opacity: [0.3, 0.45], color: ['#4A4440', '#6A625A'] });
          if (i === 0) s.fx.light(tgt, { color: '#FF8A3A', intensity: 6, duration: 0.35, distance: 4 });
        },
      });
      s.drop(r, t + 0.28, 0.02);
    });
    s.at(0.56, () => {
      const p = s.disc.clone().addScaledVector(s.right, -0.62).addScaledVector(s.toCam, 0.25);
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
    ship.scale.setScalar(1.5);
    const hull = solidMat(s, '#3E3550', { metal: 0.7, rough: 0.3 });
    const wingMat = solidMat(s, '#B0BEC5', { metal: 0.7, rough: 0.3, emissive: '#C62828', emissiveIntensity: 0.25 });
    const nose = new THREE.ConeGeometry(0.045, 0.34, 6);
    nose.rotateZ(Math.PI / 2);
    prop(s, nose, hull, undefined, ship);
    // the Wolfen's four splayed, swept wings (an X seen head-on)
    for (const [sy, sz] of [
      [1, 1],
      [1, -1],
      [-1, 1],
      [-1, -1],
    ] as const) {
      const w = prop(s, new THREE.BoxGeometry(0.16, 0.012, 0.28), wingMat, undefined, ship);
      w.position.set(0.02, sy * 0.06, sz * 0.12);
      w.rotation.x = sy * sz * 0.7;
      const tip = prop(s, new THREE.BoxGeometry(0.06, 0.02, 0.03), solidMat(s, '#C62828', { metal: 0.4, rough: 0.4 }), undefined, ship);
      tip.position.set(0.08, sy * 0.13, sz * 0.24);
    }
    const eng = prop(s, new THREE.SphereGeometry(0.035, 10, 8), glowMat(s, '#B388FF', { intensity: 3 }).material, undefined, ship);
    eng.position.x = 0.17;
    fly(s, ship, { from: s.p(2.3, 1.35, 0.1), to: s.p(-2.4, 0.95, 0.2), dur: 0.5, arc: 0.04, ease: 'none', trail: { color: '#D1B8FF', width: 0.03, length: 16, intensity: 1.2 } });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.1 }));
    const v = new THREE.Vector3();
    for (const t of [0.16, 0.24])
      s.at(t, () => {
        ship.getWorldPosition(v);
        s.fx.beam(v, v.clone().addScaledVector(sdir(s, -1, -0.12), 2.2), { color: '#FF3B30', width: 0.04, duration: 0.12, intensity: 4.5, attack: 0.01 });
        if (t < 0.2) s.fx.sfx('mythic_laser', { volume: 0.3, rate: 1.9 });
      });
    s.drop(ship, 0.52, 0.04);
    word(s, "CAN'T LET YOU DO THAT, STAR FOX!", { t: 0.3, where: 'below', w: 1.9, aspect: 0.2, fill: '#E9DDFF', stroke: '#4A2C6E', skew: -0.14, hold: 0.45 });
  },

  // Jack Cooper — the grapple fires and snaps taut to the upper right; BT-7274's link lights up: Protocol 1, Protocol 3.
  'jack-cooper': (s) => {
    const a = s.p(-1.25, -0.4, 0.1);
    const b = s.p(2.2, 1.45, -0.1);
    const rod = prop(s, rodGeo(0.008), glowMat(s, '#F28C28', { intensity: 2 }).material);
    const hook = prop(s, new THREE.OctahedronGeometry(0.045), solidMat(s, '#5B6B4A', { metal: 0.7, rough: 0.35 }));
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
    emblem(s, panel(['PILOTA: COOPER // LINK STABILITO', 'PROTOCOLLO 1: COLLEGARSI AL PILOTA', 'PROTOCOLLO 3: PROTEGGERE IL PILOTA'], { fill: '#FFE2C0', halo: '#F28C28', bg: 'rgba(80,40,10,0.45)' }), {
      t: 0.2,
      at: s.fx.camera.aspect < 1.46 ? s.p(0, 1.34, 0.15) : s.p(-1.95, 1.05, 0.15),
      w: 2.0,
      aspect: 0.24,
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
    const g = frame(s, 1.3, 0.78, 0.05);
    const gun = new THREE.Group();
    g.add(gun);
    gun.scale.setScalar(1.5);
    const metal = solidMat(s, '#5A6068', { metal: 0.9, rough: 0.3 });
    const housing = prop(s, new THREE.BoxGeometry(0.16, 0.12, 0.12), metal, undefined, gun);
    housing.position.x = -0.06;
    const barrels = new THREE.Group();
    gun.add(barrels);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const geo = new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6);
      geo.rotateZ(Math.PI / 2);
      const b = prop(s, geo, solidMat(s, '#C0C6CC', { metal: 0.95, rough: 0.2 }), undefined, barrels);
      b.position.set(0.14, Math.cos(a) * 0.035, Math.sin(a) * 0.035);
    }
    gun.rotation.z = 0.35;
    popIn(s, gun, 0, 0.12, 1.5, 'back.out(2)');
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
    const fist = s.p(-1.35, 0.45, 0.1);
    s.at(0, () => {
      burst(s, {
        count: 30,
        at: fist,
        ring: { radius: [0.45, 0.7], axis: 'z' },
        velocity: { radial: [-2.6, -2.0] },
        life: [0.22, 0.26],
        size: [0.03, 0.05],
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
    const steel = solidMat(s, '#9AA4AB', { metal: 0.95, rough: 0.25, emissive: '#2E7D32', emissiveIntensity: 0.15 });
    prop(s, new THREE.SphereGeometry(0.15, 18, 12), steel, undefined, mace);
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
      const sp = prop(s, new THREE.ConeGeometry(0.04, 0.14, 6), steel, undefined, mace);
      const n = new THREE.Vector3(...d).normalize();
      sp.position.copy(n).multiplyScalar(0.17);
      sp.quaternion.setFromUnitVectors(Y_AXIS, n);
    }
    popIn(s, mace, 0.24, 0.12, 1.7, 'back.out(2.4)');
    s.at(0.24, () => {
      glint(s, fist, { color: '#E8F5E9', size: 0.45 });
      s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.4 });
    });
    const floor = s.disc.clone().addScaledVector(s.right, -0.8).addScaledVector(s.toCam, 0.3);
    floor.y = s.disc.y + 0.28;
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
    const g = frame(s, 1.55, 0.05, 0.1);
    const wheel = new THREE.Group();
    g.add(wheel);
    const cols = ['#00B0FF', '#4CFF4C', '#00B0FF', '#4CFF4C'];
    const hilt = solidMat(s, '#C9C2B0', { metal: 0.9, rough: 0.25 });
    cols.forEach((col, i) => {
      const arm = new THREE.Group();
      arm.rotation.z = (i / 4) * TAU + 0.4;
      wheel.add(arm);
      const h = prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.14, 8), hilt, undefined, arm);
      h.position.y = 0.1;
      const blade = prop(s, new THREE.CylinderGeometry(0.018, 0.018, 0.62, 8), glowMat(s, '#FFFFFF', { intensity: 3 }).material, undefined, arm);
      blade.position.y = 0.48;
      const halo = prop(s, new THREE.CylinderGeometry(0.045, 0.045, 0.64, 10), glowMat(s, col, { intensity: 2.2, fresnel: true }).material, undefined, arm);
      halo.position.y = 0.48;
    });
    popIn(s, wheel, 0, 0.14, 1, 'back.out(1.8)');
    s.tl.to(wheel.rotation, { z: -14, duration: 0.75, ease: 'power1.inOut' }, 0);
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.3 }));
    s.at(0.12, () => s.fx.light(s.p(1.55, 0.05, 0.3), { color: '#40C4FF', intensity: 3, duration: 0.6, distance: 3, attack: 0.1 }));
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
    const eyes = [-0.16, 0.16].map((x) => s.p(x, 1.22, 0.05));
    for (const e of eyes) glint(s, e, { color: '#FFE08A', size: 0.4, life: 0.5 });
    s.at(0, () => {
      s.fx.light(s.p(0, 1.2, 0.3), { color: '#FFD54F', intensity: 3, duration: 0.4, distance: 3 });
      s.fx.sfx('mythic_charge', { volume: 0.3, rate: 1.1 });
    });
    // Space Beam: three-colour beam sweeping across the floor to the left
    const sweep = { u: 0 };
    const cols = ['#FF3B30', '#FFD54F', '#40C4FF'];
    s.at(0.12, () => {
      cols.forEach((col, i) => {
        const tgt = s.p(-2.3, -1.0 + i * 0.07, 0.4);
        s.fx.beam(eyes[0]!, tgt, { color: col, width: 0.05, duration: 0.3, intensity: 4, attack: 0.02, delay: i * 0.02 });
      });
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.0 });
    });
    s.tl.to(sweep, {
      u: 1,
      duration: 0.3,
      ease: 'none',
      onUpdate: () => {
        if (s.rng() < 0.5) return;
        const p = s.p(-2.3 + sweep.u * 0.6, -1.0, 0.4);
        sparks(s, p, { count: 3, color: cols, speed: [1, 2.5] });
      },
    }, 0.12);
    s.at(0.2, () => {
      const p = s.p(-2.1, -1.0, 0.4);
      s.fx.sphere(p, { color: '#FF8A3A', radius: 0.35, duration: 0.35, mode: 'energy', intensity: 2.2, grow: 0.08 });
      smoke(s, p, { count: 6, size: [0.2, 0.34], opacity: [0.3, 0.45] });
    });
    // finger missiles from the right hand
    const box = s.fx.add(new THREE.Group());
    const hand = s.p(1.35, 0.1, 0.1);
    for (let i = 0; i < 10; i++) {
      const m = prop(s, new THREE.SphereGeometry(0.02, 8, 6), glowMat(s, '#FFE6B0', { intensity: 3 }).material, undefined, box);
      const tgt = s.p(2.0 + (i % 5) * 0.12, 1.5 - (i % 5) * 0.35 + Math.floor(i / 5) * 0.15, -0.1);
      fly(s, m, {
        from: hand,
        to: tgt,
        t: 0.36 + i * 0.022,
        dur: 0.22,
        arc: 0.08,
        trail: { color: '#BFC6CC', width: 0.025, length: 8, intensity: 0.8 },
        onArrive: () => {
          m.visible = false;
          sparks(s, tgt, { count: 5, color: ['#FFE0A0', '#FF6A1A'], speed: [1, 2.4] });
        },
      });
    }
    s.at(0.36, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 2 }));
    s.at(0.5, () => s.fx.light(s.p(2.1, 0.8, 0), { color: '#FF8A3A', intensity: 4, duration: 0.3, distance: 4 }));
    s.drop(box, 0.82, 0.04);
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
