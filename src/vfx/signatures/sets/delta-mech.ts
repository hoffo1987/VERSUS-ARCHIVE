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
        at: s.p(-1.42 + i * 0.16, 0.38 - i * 0.04, 0.15 + i * 0.02),
        w: 0.4,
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
      at: s.p(1.75, -0.55, 0.15),
      w: 1.15,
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
    const at = s.p(-1.6, -0.1, 0.12);
    const steps: [string, number][] = [
      ['12 M', 0.78],
      ['06 M', 0.5],
      ['02 M', 0.22],
    ];
    steps.forEach(([d, r], i) => {
      const t = i * 0.2;
      const h = sprite(s, { draw: tracker(d, r), w: 0.8, aspect: 0.62, px: 256, at, blend: 'alpha', opacity: 0 });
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

};

export default SET;
