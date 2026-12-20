import * as THREE from 'three/webgpu';
import { type Range, type Vec3In } from '../../particles';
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
  poly,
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
 * Signatures — delta 2026-12-08, archetype "flame" (see ../kit.ts for the contract, ./flame.ts for the archetype).
 *
 * They fire at the flame archetype's `sig` label (0.62 s, the PARTING: the fire column recedes into the disc and
 * the slab un-chars). The archetype still owns the coal bed, the snuffed-wick wisp at the right of the base (+0.18)
 * and the stray ember on the top-right corner (+0.24): every signature frames the slab around those.
 */

type ColorIn = THREE.ColorRepresentation | readonly THREE.ColorRepresentation[];

/** Real fire colours (for characters whose own palette is not fire-coloured). */
const FIRE = ['#FFF1C4', '#FFB347', '#FF6A1F'] as const;
const TAU = Math.PI * 2;

/* ── shared helpers ─────────────────────────────────────────────────────── */

/** Flame licks: stretched additive puffs licking upward (the archetype's own fire vocabulary). */
function licks(
  s: Sig,
  at: Vec3In,
  o: { color?: ColorIn; count?: number; spread?: number | readonly [number, number, number]; dir?: Vec3In; cone?: number; speed?: Range; size?: Range; life?: Range; ring?: Range } = {},
): void {
  burst(s, {
    count: o.count ?? 12,
    at,
    spread: o.spread ?? 0.06,
    ring: o.ring !== undefined ? { radius: o.ring, axis: 'y' } : undefined,
    velocity: { dir: o.dir ?? [0, 1, 0], cone: o.cone ?? 0.45, speed: o.speed ?? [0.7, 1.5] },
    life: o.life ?? [0.2, 0.36],
    size: o.size ?? [0.09, 0.16],
    endScale: 0.3,
    color: o.color ?? FIRE,
    gravity: -2,
    drag: 1.6,
    shape: 'smoke',
    stretch: 0.22,
    hot: 0.5,
    intensity: [1.3, 2.1],
  });
}

/** Point on the pedestal disc: x along the camera's (flattened) right, z toward the camera, `lift` above the top. */
function floorPt(s: Sig, x: number, z: number, lift = 0.02, out = new THREE.Vector3()): THREE.Vector3 {
  const rl = Math.hypot(s.right.x, s.right.z) || 1;
  const fl = Math.hypot(s.toCam.x, s.toCam.z) || 1;
  return out.set(s.disc.x + (s.right.x / rl) * x + (s.toCam.x / fl) * z, s.disc.y + lift, s.disc.z + (s.right.z / rl) * x + (s.toCam.z / fl) * z);
}

/** A group lying on the pedestal disc: local x = screen right, z = toward the camera (both flattened), y = up. */
function floorFrame(s: Sig): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(s.disc);
  g.position.y += 0.01;
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  return g;
}

/** A group in the slab's screen plane (local x = right, y = up, z = toward the camera), origin at s.p(x, y, z). */
function frame(s: Sig, x = 0, y = 0, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  s.p(x, y, z, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** World direction in the screen plane (x right, y up). */
function sdir(s: Sig, x: number, y: number): THREE.Vector3 {
  return new THREE.Vector3().addScaledVector(s.right, x).addScaledVector(s.up, y).normalize();
}

/** A fiery explosion at `p` (ball + sparks + smoke + light). */
function blast(s: Sig, p: THREE.Vector3, o: { r?: number; color?: string; light?: boolean; smokeCol?: ColorIn } = {}): void {
  const r = o.r ?? 0.35;
  s.fx.sphere(p, { color: o.color ?? '#FF8A3A', radius: r, duration: 0.32, mode: 'energy', intensity: 2.4, grow: 0.07 });
  sparks(s, p, { count: 12, color: ['#FFF1C4', o.color ?? '#FF8A3A'], speed: [1.5, 3.5] });
  licks(s, p, { count: 8, spread: r * 0.4, speed: [0.8, 1.8], size: [0.12, 0.2] });
  smoke(s, p, { count: 4, size: [r * 0.6, r], opacity: [0.25, 0.4], color: o.smokeCol ?? ['#4A4440', '#6A625A'] });
  if (o.light) s.fx.light(p, { color: o.color ?? '#FF8A3A', intensity: 6, duration: 0.35, distance: 4 });
}

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** Megumin's crimson magic circle: double ring, hexagram, rune ticks. */
const drawMagicCircle: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#FF2A2A', 16, () => {
    c.strokeStyle = '#FF6A5A';
    c.lineWidth = 7;
    c.beginPath();
    c.arc(m, m, m * 0.9, 0, TAU);
    c.stroke();
    c.lineWidth = 3;
    c.beginPath();
    c.arc(m, m, m * 0.76, 0, TAU);
    c.stroke();
    for (const rot of [-Math.PI / 2, Math.PI / 2]) {
      const pts: [number, number][] = [0, 1, 2].map((i) => [m + Math.cos(rot + (i * TAU) / 3) * m * 0.74, m + Math.sin(rot + (i * TAU) / 3) * m * 0.74]);
      poly(c, pts, { stroke: '#FF8A7A', lineWidth: 4 });
    }
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * TAU;
      c.fillStyle = '#FFB0A0';
      c.fillRect(m + Math.cos(a) * m * 0.83 - 3, m + Math.sin(a) * m * 0.83 - 3, 6, i % 3 ? 4 : 9);
    }
  });
};

/** Nezuko's bamboo muzzle with its red cord. */
const drawBamboo: Draw = (c, w, h) => {
  c.strokeStyle = '#C8102E';
  c.lineWidth = h * 0.06;
  c.beginPath();
  c.moveTo(w * 0.06, h * 0.5);
  c.quadraticCurveTo(w * 0.02, h * 0.95, w * 0.12, h * 0.98);
  c.moveTo(w * 0.94, h * 0.5);
  c.quadraticCurveTo(w * 0.98, h * 0.95, w * 0.88, h * 0.98);
  c.stroke();
  const g = c.createLinearGradient(0, h * 0.25, 0, h * 0.75);
  g.addColorStop(0, '#9CC46A');
  g.addColorStop(0.5, '#4E7D3A');
  g.addColorStop(1, '#2F5422');
  c.fillStyle = g;
  c.beginPath();
  c.roundRect(w * 0.08, h * 0.28, w * 0.84, h * 0.44, h * 0.2);
  c.fill();
  c.fillStyle = '#2B4A1C';
  for (const x of [0.32, 0.68]) c.fillRect(w * x, h * 0.28, w * 0.025, h * 0.44);
  c.fillStyle = 'rgba(255,255,255,0.35)';
  c.fillRect(w * 0.12, h * 0.34, w * 0.76, h * 0.05);
};

/** Asanoha (hemp-leaf) star tile in Nezuko's pink. */
const drawAsanoha: Draw = (c, w) => {
  const m = w / 2;
  glow(c, '#FF7AB0', 12, () => {
    c.strokeStyle = '#FFB8D4';
    c.lineWidth = 4;
    for (let ring = 0; ring < 2; ring++) {
      const r = m * (0.45 + ring * 0.42);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU - Math.PI / 2;
        const b = ((i + 1) / 6) * TAU - Math.PI / 2;
        c.beginPath();
        c.moveTo(m, m);
        c.lineTo(m + Math.cos(a) * r, m + Math.sin(a) * r);
        c.lineTo(m + Math.cos(b) * r, m + Math.sin(b) * r);
        c.closePath();
        c.stroke();
      }
    }
  });
};

/** Sniper scope reticle. */
const drawScope: Draw = (c, w) => {
  const m = w / 2;
  c.strokeStyle = '#FFD0A0';
  c.lineWidth = 5;
  c.beginPath();
  c.arc(m, m, m * 0.9, 0, TAU);
  c.stroke();
  glow(c, '#FF3B1A', 10, () => {
    c.strokeStyle = '#FF5A3A';
    c.lineWidth = 3;
    for (const [dx, dy] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      c.beginPath();
      c.moveTo(m + dx * m * 0.15, m + dy * m * 0.15);
      c.lineTo(m + dx * m * 0.85, m + dy * m * 0.85);
      c.stroke();
    }
    for (let i = 1; i <= 3; i++) c.fillRect(m - 8, m + i * m * 0.16, 16, 3);
    c.beginPath();
    c.arc(m, m, 4, 0, TAU);
    c.fill();
  });
};

/** A bullet hole: dark pit, bright rim, crack rays. */
const drawBulletHole: Draw = (c, w) => {
  const m = w / 2;
  c.strokeStyle = 'rgba(230,230,230,0.8)';
  c.lineWidth = 2;
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * TAU + 0.3;
    c.beginPath();
    c.moveTo(m, m);
    c.lineTo(m + Math.cos(a) * m * (0.6 + (i % 3) * 0.12), m + Math.sin(a) * m * (0.6 + (i % 3) * 0.12));
    c.stroke();
  }
  radial(c, m, m, m * 0.34, [
    [0, '#050505'],
    [0.7, '#1A1A1A'],
    [1, 'rgba(200,200,200,0.9)'],
  ]);
};

/** A clenched fist made of fire (Ace's Hiken). */
const drawFireFist: Draw = (c, w, h) => {
  // tail of flame streaming left
  for (let i = 0; i < 5; i++) {
    const y = h * (0.3 + i * 0.1);
    const g = c.createLinearGradient(0, y, w * 0.6, y);
    g.addColorStop(0, 'rgba(255,90,30,0)');
    g.addColorStop(1, 'rgba(255,140,50,0.75)');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(w * 0.6, y - h * 0.07);
    c.quadraticCurveTo(w * 0.3, y - h * 0.12, w * (0.02 + i * 0.03), y);
    c.quadraticCurveTo(w * 0.3, y + h * 0.1, w * 0.6, y + h * 0.07);
    c.fill();
  }
  c.save();
  c.scale(w / 320, h / 176);
  const contour = (d: string, color: string) => {
    const shape = new Path2D(d);
    c.fillStyle = color; c.fill(shape);
    c.strokeStyle = '#AA2612'; c.lineWidth = 3; c.lineJoin = 'round'; c.stroke(shape);
  };
  glow(c, '#FF5919', 18, () => {
    contour('M86 56Q157 81 208 36L269 32L272 135L190 142L143 115L83 131L116 99L55 91L126 83Z', '#F87211');
    contour('M155 84Q157 46 184 40L232 20L253 27L252 55L206 63L173 94Z', '#FFAB25');
    contour('M184 81L170 101L207 127L247 119L260 60L227 51Z', '#EF4C11');
    for (const [i, x] of [245, 255, 253, 242].entries()) {
      c.save(); c.translate(x, 38 + i * 28);
      contour('M-16 -8Q15 -23 28 -12Q41 2 20 14L-11 13L-24 5Z', '#FFC14D');
      c.restore();
    }
    contour('M157 79L193 60L235 70Q246 90 225 96L202 95L190 115L170 114Z', '#FF9820');
    contour('M199 67L222 72L222 87L201 84Z', '#FFF2A5');
  });
  c.restore();
};

/** Ace's arm tattoo: «ASCE» with the S crossed out. */
const drawAsce: Draw = (c, w, h) => {
  const size = h * 0.7;
  text(c, 'ASCE', { x: w / 2, y: h / 2, size, font: 'display', weight: 700, fill: '#2A1A12', stroke: '#FFE2B0', lineWidth: size * 0.06 });
  c.strokeStyle = '#2A1A12';
  c.lineWidth = size * 0.1;
  c.beginPath();
  c.moveTo(w * 0.36, h * 0.82);
  c.lineTo(w * 0.5, h * 0.18);
  c.stroke();
};

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // Yoko Littner — her long rifle's scope settles on a mark beside the slab; one tracer cracks in from across the room and hits dead centre.
  'yoko-littner': (s) => {
    const mark = s.p(s.fx.camera.aspect < 0.78 ? 0.94 : 1.45, 0.55, 0.1);
    const h = emblem(s, drawScope, { t: 0, at: mark, w: 0.7, blend: 'add', hold: 0.36, pop: 0.16, ease: 'power3.out' });
    s.tl.fromTo(h.obj.scale, { x: 1.8, y: 1.8, z: 1.8 }, { x: 1, y: 1, z: 1, duration: 0.22, ease: 'power3.out', immediateRender: false }, 0);
    s.at(0.04, () => s.fx.sfx('ui_click', { volume: 0.4, rate: 0.8 }));
    s.at(0.3, () => {
      s.fx.beam(s.p(-2.8, 1.2, -0.3), mark, { color: '#FFB300', width: 0.035, duration: 0.14, intensity: 5, attack: 0.01 });
      sparks(s, mark, { count: 16, color: ['#FFF1C4', '#FFB300', '#E53935'], speed: [1.5, 3.5] });
      glint(s, mark, { color: '#FFF4D0', size: 0.5 });
      s.fx.light(mark, { color: '#FFB300', intensity: 4, duration: 0.25, distance: 3 });
      s.fx.sfx('mythic_explosion', { volume: 0.3, rate: 1.9 });
    });
  },

  // Daisuke Jigen — three Combat Magnum shots punch one tight group beside the slab; then his fedora spins down and settles on the slab's corner.
  'daisuke-jigen': (s) => {
    const x = s.fx.camera.aspect < 0.76 ? 0.91 : 1.38;
    const holes = [s.p(x, 0.52, 0.12), s.p(x + 0.1, 0.42, 0.12), s.p(x - 0.02, 0.36, 0.12)];
    holes.forEach((p, i) => {
      const t = i * 0.09;
      s.at(t, () => {
        s.fx.beam(s.p(-2.6, 0.2 + i * 0.05, -0.4), p, { color: '#FFE6B0', width: 0.02, duration: 0.08, intensity: 4, attack: 0.01 });
        sparks(s, p, { count: 8, color: ['#FFFFFF', '#C0C6CC'], speed: [1.2, 2.6] });
        if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.28, rate: 2.1 });
      });
      emblem(s, drawBulletHole, { t, at: p, w: 0.36, blend: 'alpha', hold: 0.6 - t, pop: 0.06, ease: 'power4.out' });
    });
    s.at(0, () => s.fx.light(s.p(-1.8, 0.2, 0), { color: '#FFD08A', intensity: 3, duration: 0.3, distance: 3 }));
    // the hat
    const hat = s.fx.add(new THREE.Group());
    const felt = solidMat(s, '#1F2326', { metal: 0.1, rough: 0.75 });
    const brim = prop(s, new THREE.CylinderGeometry(0.2, 0.2, 0.015, 24), felt, undefined, hat);
    brim.position.y = 0;
    const crown = prop(s, new THREE.CylinderGeometry(0.1, 0.12, 0.12, 20), felt, undefined, hat);
    crown.position.y = 0.065;
    const band = prop(s, new THREE.CylinderGeometry(0.121, 0.121, 0.025, 20), solidMat(s, '#3A3F44', { metal: 0.2, rough: 0.6 }), undefined, hat);
    band.position.y = 0.025;
    hat.scale.setScalar(1.5);
    hat.rotation.z = 0.25;
    fly(s, hat, { from: s.p(-0.9, 1.9, 0.25), to: s.onSlab(-0.36, 0.86, 0.12), t: 0.3, dur: 0.3, arc: 0.1, ease: 'power2.out', spin: [0, 9, 0] });
    s.at(0.6, () => {
      smoke(s, s.onSlab(-0.36, 0.86, 0.12), { count: 3, size: [0.08, 0.14], opacity: [0.2, 0.3] });
      s.fx.sfx('ui_click', { volume: 0.3, rate: 0.7 });
    });
    s.drop(hat, 0.9, 0.16);
  },

  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Reze — the Bomb Devil pulls the pin on her choker: the ring flies off on its chain, then a necklace of detonations chains round the slab. BOOM.
  reze: (s) => {
    const ring = prop(s, new THREE.TorusGeometry(0.092, 0.019, 8, 32), solidMat(s, '#C9CED4', { metal: 0.74, rough: 0.21, emissive: '#899AB9', emissiveIntensity: 0.42 }));
    ring.quaternion.copy(s.fx.camera.quaternion);
    ring.scale.setScalar(1.4);
    fly(s, ring, { from: s.p(0, 0.95, 0.15), to: s.p(-1.55, 1.25, 0.2), dur: 0.24, arc: 0.12, ease: 'power2.out', spin: [6, 0, 12], trail: { color: '#E6E8EE', width: 0.02, length: 10, intensity: 1 } });
    s.at(0, () => {
      glint(s, s.p(0, 0.95, 0.18), { color: '#FFFFFF', size: 0.4 });
      s.fx.sfx('ui_click', { volume: 0.45, rate: 1.9 });
    });
    s.drop(ring, 0.5, 0.1);
    const ringPts = [-0.2, 0.6, 1.4, 2.2, 3.0, 3.8].map((a) => s.p(Math.cos(a) * 1.35, Math.sin(a) * 1.05 + 0.05, -0.35));
    ringPts.forEach((p, i) =>
      s.at(0.28 + i * 0.05, () => {
        blast(s, p, { r: 0.3, color: i % 2 ? '#FF8A2A' : '#FFB347', light: i === 2 });
        if (i === 0) s.fx.sfx('mythic_explosion', { volume: 0.38, rate: 1.2 });
        if (i === 3) s.fx.shake(0.18);
      }),
    );
    word(s, 'BOOM', { t: 0.46, where: 'below', w: 1.1, fill: '#FFE0C0', stroke: '#3D2E5C', skew: -0.15, halo: '#FF8A2A', hold: 0.38 });
  },

  // Nezuko Kamado — her bamboo muzzle pops into view; then Exploding Blood: pink demon fire blooms in a ring round the pedestal over a hemp-leaf crest.
  'nezuko-kamado': (s) => {
    const m = emblem(s, drawBamboo, { t: 0, at: s.p(0, 1.2, 0.05), w: 1.0, aspect: 0.4, px: 256, blend: 'alpha', hold: 0.5, pop: 0.16, ease: 'back.out(3)' });
    s.tl.to(m.mesh.rotation, { keyframes: [{ z: 0.12, duration: 0.06 }, { z: -0.08, duration: 0.07 }, { z: 0, duration: 0.07 }] }, 0.16);
    s.at(0, () => s.fx.sfx('ui_click', { volume: 0.3, rate: 0.7 }));
    word(s, 'MMH!', { t: 0.1, at: s.p(0.72, 1.45, 0.05), w: 0.7, fill: '#FFE4EE', stroke: '#E8578A', skew: -0.1, hold: 0.3 });
    emblem(s, drawAsanoha, { t: 0.24, where: 'behind', w: 2.2, blend: 'add', hold: 0.36, pop: 0.14, ease: 'power3.out', spin: 0.6, drift: 1.1 });
    const pink = ['#FFE4EE', '#FF7AB0', '#E8578A'] as const;
    s.at(0.26, () => {
      licks(s, floorPt(s, 0, 0, 0.05), { color: pink, count: 30, ring: [0.75, 0.95], speed: [1.2, 2.4], size: [0.12, 0.22], life: [0.3, 0.5] });
      for (const sx of [-1, 1]) licks(s, s.p(sx * 1.2, -0.2, 0.05), { color: pink, count: 12, spread: [0.1, 0.4, 0.1], speed: [1, 2], size: [0.12, 0.2] });
      s.fx.light(s.p(0, 0, 0.4), { color: '#FF7AB0', intensity: 2.4, duration: 0.39, distance: 4 });
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.25 });
    });
  },

  // Megumin — crimson magic circles stack up above her... and EXPLOSION! The sky behind the slab erupts. Then the staff topples: she's spent.
  megumin: (s) => {
    for (let i = 0; i < 3; i++)
      emblem(s, drawMagicCircle, { t: i * 0.08, at: s.p(0, 0.95 + i * 0.28, -0.45), w: 1.4 - i * 0.32, blend: 'add', hold: 0.32 - i * 0.04, pop: 0.12, spin: i % 2 ? -2 : 2, ease: 'power3.out' });
    s.at(0, () => s.fx.sfx('mythic_charge', { volume: 0.3, rate: 1.3 }));
    s.at(0.32, () => {
      const p = s.p(0, 1.4, -1.4);
      s.fx.sphere(p, { color: '#FF6A2A', radius: 1.07, duration: 0.46, mode: 'energy', intensity: 2.6, grow: 0.1 });
      s.fx.pillar(s.p(0, -0.6, -1.4), { color: '#FF8A3A', radius: 0.45, height: 3.65, duration: 0.49, intensity: 1.48 });
      embers(s, p, { count: 30, spread: 0.8, color: ['#FFE08A', '#FF6A1A'], rise: [0.8, 2] });
      smoke(s, p, { count: 10, size: [0.5, 0.8], opacity: [0.25, 0.4], color: ['#3A2A26', '#5A4440'] });
      s.fx.light(s.p(0, 1, -0.6), { color: '#FF7A2A', intensity: 8, duration: 0.49, distance: 6 });
      s.fx.flash('#FFE0C0', 0.22, 0.3);
      s.fx.shake(0.25);
      s.fx.fov(2.5);
      s.fx.sfx('mythic_explosion', { volume: 0.5, rate: 0.85 });
    });
    word(s, 'EXPLOSION!', { t: 0.36, where: 'below', w: 1.5, fill: '#FFF1C4', stroke: '#C8102E', skew: -0.15, halo: '#FF5A1F', hold: 0.42 });
    // her staff falls over on the pedestal
    const g = floorFrame(s);
    const staff = new THREE.Group();
    staff.position.set(0.72, 0, 0.35);
    g.add(staff);
    const pole = prop(s, new THREE.CylinderGeometry(0.018, 0.022, 0.9, 8), solidMat(s, '#5A3A22', { metal: 0.1, rough: 0.7 }), undefined, staff);
    pole.position.y = 0.45;
    const bezel = solidMat(s, '#AF6537', { metal: 0.36, rough: 0.45, emissive: '#854015', emissiveIntensity: 0.35 });
    const crook = prop(s, new THREE.TorusGeometry(0.143, 0.024, 8, 29, Math.PI * 1.64), bezel, [0.034, 1.01, 0], staff);
    crook.rotation.z = -1.87;
    prop(s, new THREE.OctahedronGeometry(0.089), glowMat(s, '#FF3B3B', { intensity: 1.7 }).material, [0.032, 1.01, 0], staff);
    for (const y of [0.68, 0.725, 0.77]) prop(s, new THREE.CylinderGeometry(0.027, 0.027, 0.032, 10), bezel, [0, y, 0], staff);
    popIn(s, staff, 0.5, 0.08, 1, 'power2.out');
    s.tl.to(staff.rotation, { z: -1.366, duration: 0.24, ease: 'bounce.out' }, 0.58);
    s.at(0.7, () => s.fx.sfx('clash_hit', { volume: 0.2, rate: 1.6 }));
    s.drop(g, 0.98, 0.14);
  },

  // Sanji — the lighter flicks, the cigarette smoke curls; then Diable Jambe: his leg ignites and a blazing kick arcs across the pedestal.
  sanji: (s) => {
    const tipAt = s.p(1.28, 0.9, 0.1);
    s.at(0, () => {
      licks(s, tipAt, { count: 6, color: ['#FFF1C4', '#FFB347'], size: [0.05, 0.08], speed: [0.3, 0.6] });
      glint(s, tipAt, { color: '#FFE0A0', size: 0.3 });
      s.fx.light(tipAt, { color: '#FFB347', intensity: 2.5, duration: 0.25, distance: 2 });
      s.fx.sfx('ui_click', { volume: 0.4, rate: 1.5 });
    });
    const cig = prop(s, new THREE.CylinderGeometry(0.019, 0.019, 0.25, 10), solidMat(s, '#F2EEE6', { metal: 0, rough: 0.8 }), tipAt.clone().addScaledVector(s.right, -0.126));
    cig.quaternion.copy(s.fx.camera.quaternion);
    cig.rotateZ(Math.PI / 2 - 0.2);
    popIn(s, cig, 0, 0.08, 1, 'power2.out');
    for (const t of [0.08, 0.2, 0.32]) s.at(t, () => smoke(s, tipAt, { count: 3, spread: 0.03, size: [0.07, 0.12], rise: [0.3, 0.6], opacity: [0.3, 0.45], color: ['#D8D8D8', '#B8B8B8'] }));
    s.drop(cig, 0.5, 0.15);
    s.at(0.3, () => {
      s.fx.slash(s.p(0, -0.75, 0.45), { color: '#FF6A1F', angle: 0.35, length: 2.6, width: 0.092, duration: 0.26, intensity: 2.03, facing: 'camera', curve: 0.35 });
      for (let i = 0; i < 6; i++) licks(s, s.p(-1.2 + i * 0.48, -0.98 + i * 0.09, 0.45), { count: 5, color: ['#FFF1C4', '#FF8A3A', '#E8541E'], size: [0.12, 0.2] });
      s.fx.light(s.p(0, -0.7, 0.5), { color: '#FF7A2A', intensity: 3.8, duration: 0.27, distance: 4 });
      s.fx.shake(0.14);
      s.fx.sfx('vfx_flame', { volume: 0.38, rate: 1.15 });
    });
    word(s, 'DIABLE JAMBE!', { t: 0.36, where: 'above', w: 1.45, fill: '#FFE7C0', stroke: '#2F6BFF', skew: -0.15, halo: '#E8541E', hold: 0.4 });
  },

  // Portgas D. Ace — HIKEN! a fist of fire roars across behind the slab; his «ASCE» tattoo (S crossed out) flares... and he nods off mid-entrance. Zzz.
  'portgas-d-ace': (s) => {
    const fist = sprite(s, { draw: drawFireFist, w: 1.66, aspect: 0.55, px: 384, at: s.p(-2.6, 0.45, -0.35), blend: 'alpha', opacity: 0 });
    const end = s.p(2.8, 0.55, -0.35);
    s.tl.set(fist.mat, { opacity: 1 }, 0);
    s.tl.to(fist.obj.position, { x: end.x, y: end.y, z: end.z, duration: 0.3, ease: 'power1.in' }, 0);
    for (let i = 0; i < 5; i++) s.at(0.04 + i * 0.05, () => licks(s, fist.obj.position, { count: 6, dir: sdir(s, -1, 0.3), cone: 0.6, speed: [0.6, 1.4], size: [0.16, 0.26] }));
    s.at(0, () => {
      s.fx.light(s.p(0, 0.5, -0.1), { color: '#FF6A1F', intensity: 10, duration: 0.4, distance: 4 });
      s.fx.sfx('vfx_flame', { volume: 0.4, rate: 0.85 });
    });
    s.drop(fist.obj, 0.3, 0.05);
    word(s, 'HIKEN!', { t: 0.06, where: 'above', w: 1.1, fill: '#FFF1C4', stroke: '#B3261E', skew: -0.18, halo: '#FF4D1A', hold: 0.3 });
    emblem(s, drawAsce, { t: 0.36, at: s.p(-1.15, -0.28, 0.12), w: 0.99, aspect: 0.4, px: 384, blend: 'alpha', hold: 0.34, pop: 0.12, ease: 'back.out(2.5)' });
    s.at(0.36, () => embers(s, s.p(-1.4, -0.35, 0.12), { count: 8, spread: 0.2 }));
    for (let i = 0; i < 3; i++) word(s, 'Z', { t: 0.52 + i * 0.08, at: s.p(0.62 + i * 0.14, 1.05 + i * 0.16, 0.1), w: 0.22 + i * 0.06, aspect: 1, fill: '#FFF7E0', stroke: '#5A3A22', hold: 0.32 - i * 0.07 });
  },

  // Endeavor — Hell Spider: blazing threads rake down behind the slab; then a Jet Burn punch flares out the side and the ranking speaks: «HERO N°1».
  endeavor: (s) => {
    for (let i = 0; i < 5; i++) {
      const x = -1.0 + i * 0.5;
      s.at(i * 0.03, () => {
        s.fx.beam(s.p(x - 0.15, 1.8, -0.5), s.p(x + 0.15, -1.0, -0.5), { color: '#FF7A1A', width: 0.027, duration: 0.21, intensity: 1.93, attack: 0.02 });
        licks(s, s.p(x + 0.15, -0.95, -0.45), { count: 5, size: [0.1, 0.18] });
      });
    }
    s.at(0, () => {
      s.fx.light(s.p(0, 0.4, -0.4), { color: '#FF6A1F', intensity: 9, duration: 0.35, distance: 5 });
      s.fx.sfx('vfx_flame', { volume: 0.4, rate: 0.9 });
    });
    const fistAt = s.p(1.35, 0.1, 0.15);
    s.at(0.34, () => {
      s.fx.beam(fistAt, s.p(3.2, 0.25, 0.1), { color: '#FF5A1F', width: 0.15, duration: 0.26, intensity: 1.46, attack: 0.03 });
      s.fx.beam(fistAt, s.p(3.2, 0.25, 0.1), { color: '#FFF1C4', width: 0.037, duration: 0.21, intensity: 1.91, attack: 0.02 });
      s.fx.shockwave(fistAt, { color: '#FFB347', radius: 0.55, duration: 0.25, facing: sdir(s, 1, 0), intensity: 2.4 });
      sparks(s, fistAt, { count: 16, dir: sdir(s, 1, 0.1), cone: 0.5, speed: [3, 6] });
      s.fx.shake(0.18);
      s.fx.sfx('mythic_punch', { volume: 0.35, rate: 1.1 });
    });
    word(s, 'HERO N°1', { t: 0.4, where: 'below', w: 1.25, fill: '#FFE8C8', stroke: '#1C2E4A', skew: -0.14, halo: '#FF5A1F', hold: 0.4 });
  },
  // Khotun Khan — the Mongol archers loose a volley of fire arrows that rain onto the pedestal around the slab and keep burning where they stick.
  'khotun-khan': (s) => {
    const shaft = solidMat(s, '#6B4A2E', { metal: 0.1, rough: 0.7 });
    const head = solidMat(s, '#9A9488', { metal: 0.8, rough: 0.35 });
    const box = s.fx.add(new THREE.Group());
    const spots: [number, number][] = [
      [-0.95, 0.2],
      [-0.6, 0.6],
      [0.7, 0.55],
      [1.0, 0.15],
      [-0.35, 0.8],
      [0.4, 0.82],
      [-1.15, 0.5],
    ];
    spots.forEach(([x, z], i) => {
      const to = floorPt(s, x, z, 0.12);
      const from = s.p(-2.6 + i * 0.12, 2.2, -0.6);
      const ar = s.fx.add(new THREE.Group(), box);
      const sh = prop(s, new THREE.CylinderGeometry(0.008, 0.008, 0.36, 6), shaft, undefined, ar);
      sh.position.y = -0.1;
      const hd = prop(s, new THREE.ConeGeometry(0.018, 0.06, 4), head, undefined, ar);
      hd.position.y = 0.1;
      const dir = to.clone().sub(from).normalize();
      dir.y -= 0.6;
      ar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
      ar.scale.setScalar(1.4);
      const t = i * 0.035;
      let stop: ((f?: number) => void) | null = null;
      s.at(t, () => (stop = s.fx.trail(ar, { color: '#FFB347', width: 0.03, length: 8, intensity: 1.6 })));
      fly(s, ar, {
        from,
        to,
        t,
        dur: 0.3,
        arc: 0.25,
        ease: 'power1.in',
        onArrive: () => {
          stop?.(0.1);
          sparks(s, to, { count: 5, speed: [0.8, 1.8] });
          licks(s, to, { count: 6, size: [0.07, 0.12], speed: [0.4, 0.9] });
        },
      });
      for (const dt of [0.12, 0.26]) s.at(t + 0.3 + dt, () => licks(s, to, { count: 3, size: [0.06, 0.1], speed: [0.3, 0.7] }));
    });
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.35, rate: 1.3 }));
    s.at(0.32, () => {
      s.fx.light(floorPt(s, 0, 0.5, 0.3), { color: '#FF8A3A', intensity: 4, duration: 0.5, distance: 3 });
      s.fx.sfx('vfx_flame', { volume: 0.3, rate: 1.3 });
    });
    s.drop(box, 0.94, 0.14);
  },

  // John Marston — his lasso whirls overhead, then sails out to the side and cinches tight in a puff of prairie dust.
  'john-marston': (s) => {
    const rope = solidMat(s, '#DAB06D', { metal: 0, rough: 0.8, emissive: '#7A4817', emissiveIntensity: 0.69 });
    const g = frame(s, 0.15, 1.2, 0);
    const loop = prop(s, new THREE.TorusGeometry(0.43, 0.023, 8, 48), rope, undefined, g);
    loop.rotation.x = Math.PI / 2 - 0.45;
    popIn(s, loop, 0, 0.12, 1, 'power2.out');
    s.tl.to(loop.rotation, { z: 14, duration: 0.7, ease: 'none' }, 0);
    const stem = prop(s, new THREE.CylinderGeometry(0.012, 0.012, 0.5, 6), rope, undefined, g);
    stem.position.set(-0.3, -0.28, 0);
    stem.rotation.z = 0.9;
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.75 }));
    const tgt = s.p(s.fx.camera.aspect < 0.76 ? 0.89 : 1.54, -0.45, 0.15);
    s.tl.to(g.position, { x: tgt.x, y: tgt.y, z: tgt.z, duration: 0.22, ease: 'power2.in' }, 0.34);
    s.tl.to(stem.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.1 }, 0.34);
    s.tl.to(loop.scale, { x: 0.35, y: 0.35, z: 0.35, duration: 0.12, ease: 'power3.in' }, 0.56);
    s.at(0.34, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 1.2 }));
    s.at(0.6, () => {
      smoke(s, tgt, { count: 6, size: [0.14, 0.24], opacity: [0.3, 0.45], color: ['#C8B08A', '#A88E68'] });
      s.fx.sfx('clash_hit', { volume: 0.2, rate: 1.8 });
    });
    s.drop(g, 0.84, 0.12);
  },

  // Uncle Iroh — a White Lotus Pai Sho tile spins in beside the slab (the old general's quiet secret), and he exhales a gentle dragon's breath of flame.
  'zio-iroh': (s) => {
    const offset = s.fx.camera.aspect < 0.77 ? 0.91 : 1.31;
    const tile = emblem(
      s,
      (c, w) => {
        const m = w / 2;
        radial(c, m, m, m * 0.96, [
          [0, '#D8B27A'],
          [0.85, '#9C6E3C'],
          [1, '#5A3A1C'],
        ]);
        c.strokeStyle = '#4A2E14';
        c.lineWidth = 5;
        c.beginPath();
        c.arc(m, m, m * 0.9, 0, TAU);
        c.stroke();
        for (let i = 0; i < 8; i++) {
          c.save();
          c.translate(m, m);
          c.rotate((i / 8) * TAU);
          c.fillStyle = i % 2 ? '#F2EEE6' : '#FFFFFF';
          c.beginPath();
          c.ellipse(0, -m * 0.38, m * 0.13, m * 0.36, 0, 0, TAU);
          c.fill();
          c.restore();
        }
        c.fillStyle = '#E8A0B4';
        c.beginPath();
        c.arc(m, m, m * 0.15, 0, TAU);
        c.fill();
      },
      { t: 0, at: s.p(offset, 0.45, 0.12), w: 0.75, blend: 'alpha', hold: 0.55, pop: 0.16, ease: 'back.out(2.4)' },
    );
    s.tl.fromTo(tile.obj.rotation, { y: -6 }, { y: 0, duration: 0.3, ease: 'power2.out', immediateRender: false }, 0);
    s.at(0.02, () => s.fx.sfx('ui_click', { volume: 0.35, rate: 0.9 }));
    s.at(0.3, () => {
      glint(s, s.p(offset, 0.45, 0.15), { color: '#FFFFFF', size: 0.25 });
      const mouth = s.p(-offset * 0.78, 0.75, 0.05);
      licks(s, mouth, { count: 16, dir: sdir(s, -1, 0.25), cone: 0.3, speed: [1.6, 2.6], size: [0.12, 0.2], life: [0.3, 0.45], color: ['#FFF1C4', '#FFB347', '#E6C36A'] });
      s.fx.light(mouth, { color: '#FFB347', intensity: 3, duration: 0.4, distance: 3 });
      s.fx.sfx('vfx_flame', { volume: 0.25, rate: 1.4 });
    });
  },

  // Marty McFly — two lines of fire streak across the front of the pedestal at 88 mph, then the DeLorean is gone in a flash.
  'marty-mcfly': (s) => {
    for (let i = 0; i < 12; i++) {
      const x = -1.5 + i * 0.27;
      s.at(i * 0.022, () => {
        for (const z of [0.55, 0.85]) licks(s, floorPt(s, x, z, 0.03), { count: 7, size: [0.12, 0.18], speed: [0.5, 1.2], life: [0.35, 0.55] });
      });
    }
    s.at(0, () => {
      streaks(s, floorPt(s, -1.2, 0.7, 0.15), s.right, { color: ['#BFE6FF', '#FFFFFF'], count: 16, spread: [0.3, 0.1, 0.2], speed: [12, 18] });
      s.fx.sfx('card_whoosh', { volume: 0.35, rate: 0.9 });
    });
    s.at(0.27, () => {
      const p = floorPt(s, 1.7, 0.7, 0.2);
      glint(s, p, { color: '#DFF2FF', size: 0.8 });
      s.fx.light(p, { color: '#9FD8FF', intensity: 6, duration: 0.25, distance: 4 });
      s.fx.flash('#E8F6FF', 0.08, 0.18);
      s.fx.sfx('mythic_thunder', { volume: 0.25, rate: 1.5 });
    });
    word(s, '88 MPH', { t: 0.3, where: 'above', w: 1.0, font: 'mono', fill: '#FFB0A0', stroke: '#3A1A14', halo: '#D7262E', hold: 0.42 });
  },

  // Makoto Shishio — the serrated Mugenjin drags along the pedestal, sparking until the fat-soaked blade ignites... Guren Kaina: the gauntlet blows.
  'makoto-shishio': (s) => {
    const blade = s.fx.add(new THREE.Group());
    blade.quaternion.copy(s.fx.camera.quaternion);
    const steel = solidMat(s, '#D7DEE5', { metal: 0.76, rough: 0.26, emissive: '#C6441C', emissiveIntensity: 0.48 });
    const b = prop(s, shapeGeo([[-0.35, 0.044], [0.35, 0.041], [0.279, -0.038], [-0.35, -0.032]], 0.012, 0.004), steel, undefined, blade);
    b.position.x = 0.2;
    const spine = prop(s, new THREE.BoxGeometry(0.675, 0.009, 0.022), glowMat(s, '#FFC650', { intensity: 1.6 }).material, [0.194, 0.035, 0], blade);
    const guard = prop(s, new THREE.CylinderGeometry(0.075, 0.081, 0.025, 12), solidMat(s, '#B5863F', { metal: 0.75, rough: 0.32 }), [-0.153, 0, 0], blade);
    guard.rotation.z = Math.PI / 2;
    spine.scale.x = 0.001;
    s.tl.to(spine.scale, { x: 1, duration: 0.19, ease: 'power1.in' }, 0.16);
    for (let i = 0; i < 9; i++) {
      const tooth = prop(s, new THREE.ConeGeometry(0.02, 0.04, 3), steel, undefined, blade);
      tooth.rotation.z = Math.PI;
      tooth.position.set(-0.1 + i * 0.07, -0.05, 0);
    }
    const hilt = prop(s, new THREE.CylinderGeometry(0.02, 0.02, 0.18, 8), solidMat(s, '#2A1E18', { metal: 0.1, rough: 0.8 }), undefined, blade);
    hilt.rotation.z = Math.PI / 2;
    hilt.position.x = -0.2;
    blade.rotateZ(-0.18);
    blade.scale.setScalar(1.8);
    // Measure the lowest serration in the camera-relative orientation.
    const toothTip = new THREE.Vector3(0.46, -0.07, 0).multiplyScalar(blade.scale.x).applyQuaternion(blade.quaternion);
    const a = floorPt(s, -1.86, 0.57, 0.004 - toothTip.y);
    const e = floorPt(s, 0.72, 0.57, 0.004 - toothTip.y);
    fly(s, blade, { from: a, to: e, dur: 0.4, ease: 'power1.inOut' });
    const v = new THREE.Vector3();
    for (let i = 0; i < 8; i++)
      s.at(0.04 + i * 0.045, () => {
        blade.getWorldPosition(v).add(toothTip);
        v.y = s.disc.y + 0.018;
        sparks(s, v, { count: 6, color: ['#FFF1C4', '#FFB347'], dir: sdir(s, -1, 0.6), cone: 0.6, speed: [1.5, 3] });
        if (i >= 3) licks(s, v, { count: 4, size: [0.1, 0.16] });
      });
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.3, rate: 0.8 }));
    s.at(0.2, () => s.fx.sfx('vfx_flame', { volume: 0.3, rate: 1.1 }));
    s.drop(blade, 0.44, 0.06);
    s.at(0.5, () => {
      const p = s.p(1.5, -0.3, 0.2);
      blast(s, p, { r: 0.5, color: '#FF6A1F', light: true });
      flakes(s, p, { color: ['#EDE6D6', '#D8CBB0'], count: 10, shape: 'feather', size: [0.06, 0.12], speed: [1, 2.4], gravity: 1.5 });
      s.fx.shake(0.2);
    });
    word(s, 'GUREN KAINA!', { t: 0.54, where: 'above', w: 1.35, fill: '#FFE6C8', stroke: '#6A1A0E', skew: -0.14, halo: '#E2461E', hold: 0.38 });
  },

  // Hiei — the Jagan opens on a third-eye scar above the slab; then the Dragon of the Darkness Flame coils once round the slab in black-violet fire.
  hiei: (s) => {
    const eye = sprite(s, {
      draw: (c, w, h) => {
        glow(c, '#9B4DFF', 16, () => {
          c.fillStyle = '#F4EEF8';
          c.beginPath();
          c.moveTo(w * 0.05, h / 2);
          c.quadraticCurveTo(w / 2, -h * 0.25, w * 0.95, h / 2);
          c.quadraticCurveTo(w / 2, h * 1.25, w * 0.05, h / 2);
          c.fill();
        });
        radial(c, w / 2, h / 2, h * 0.38, [
          [0, '#E0B8FF'],
          [0.5, '#7A2FD0'],
          [1, '#2A0E4A'],
        ]);
        c.fillStyle = '#0A0510';
        c.beginPath();
        c.ellipse(w / 2, h / 2, h * 0.06, h * 0.3, 0, 0, TAU);
        c.fill();
      },
      w: 0.85,
      aspect: 0.5,
      px: 256,
      at: s.p(0, 1.15, 0.08),
      blend: 'alpha',
      opacity: 0,
    });
    eye.obj.scale.set(1, 0.001, 1);
    s.tl.set(eye.mat, { opacity: 1 }, 0);
    s.tl.to(eye.obj.scale, { y: 1, duration: 0.14, ease: 'power3.out' }, 0.02);
    s.at(0.02, () => {
      s.fx.light(s.p(0, 1.15, 0.3), { color: '#9B4DFF', intensity: 3, duration: 0.3, distance: 3 });
      s.fx.sfx('vfx_shadow', { volume: 0.3, rate: 1.2 });
    });
    s.tl.to(eye.obj.scale, { y: 0.001, duration: 0.1, ease: 'power2.in' }, 0.5);
    s.drop(eye.obj, 0.6, 0.02);
    // the black dragon: a dark head trailing violet-black fire on one coil round the slab
    const head = s.fx.add(new THREE.Group());
    const scales = solidMat(s, '#170929', { metal: 0.52, rough: 0.35, emissive: '#450984', emissiveIntensity: 0.58 });
    const fang = glowMat(s, '#DBACFF', { intensity: 1.55 }).material;
    const mane = glowMat(s, '#9A37EE', { intensity: 1.28 }).material;
    const skull = shapeGeo([[-0.23, 0.16], [-0.03, 0.086], [0.103, 0.108], [0.084, 0.072], [0.217, 0.04], [0.2, -0.023], [0.01, -0.015], [-0.12, -0.1], [-0.21, 0.005], [-0.116, 0.018]], 0.116, 0.008);
    prop(s, skull, scales, [0, 0.03, 0], head);
    prop(s, shapeGeo([[-0.178, 0.17], [-0.014, 0.11], [-0.076, 0.078]], 0.02), mane, [-0.094, 0.106, 0.057], head);
    prop(s, shapeGeo([[-0.04, 0.076], [0.086, 0.038], [0.032, 0.025]], 0.011), fang, [0.012, 0.055, 0.073], head);
    const jaw = s.fx.add(new THREE.Group(), head);
    jaw.position.set(-0.057, -0.035, 0);
    prop(s, shapeGeo([[-0.04, 0.01], [0.22, 0.02], [0.078, -0.041]], 0.068, 0.006), scales, [0.096, 0, 0], jaw);
    for (const x of [0.105, 0.175]) prop(s, new THREE.ConeGeometry(0.018, 0.055, 5), fang, [x, -0.024, 0.03], head).rotation.z = Math.PI;
    s.tl.to(jaw.rotation, { z: -0.38, duration: 0.14, repeat: 2, yoyo: true, ease: 'sine.inOut' }, 0.22);
    head.visible = false;
    const st = { a: 0 };
    const c0 = s.center;
    const upd = (): void => {
      const r = 1.3;
      head.position.copy(c0).addScaledVector(s.right, Math.cos(st.a) * r).addScaledVector(s.toCam, Math.sin(st.a) * r * 0.6).addScaledVector(s.up, -0.7 + st.a * 0.22);
      head.quaternion.copy(s.fx.camera.quaternion);
      head.rotateZ(Math.atan2(0.22, -r * Math.sin(st.a)));
      head.rotateY(-0.6 * Math.cos(st.a));
    };
    upd();
    let stop: ((f?: number) => void) | null = null;
    s.at(0.22, () => {
      head.visible = true;
      stop = s.fx.trail(head, { color: '#5A1A9A', width: 0.16, length: 22, intensity: 2.2 });
      s.fx.sfx('vfx_flame', { volume: 0.38, rate: 0.7 });
    });
    s.tl.to(st, { a: TAU, duration: 0.46, ease: 'power1.inOut', onUpdate: upd }, 0.22);
    for (let i = 0; i < 6; i++) s.at(0.26 + i * 0.07, () => licks(s, head.position, { count: 5, color: ['#E0B8FF', '#6A2AB0', '#1A0A26'], size: [0.12, 0.2] }));
    s.at(0.68, () => {
      stop?.(0.2);
      head.visible = false;
      s.fx.sphere(head.position, { color: '#9B4DFF', radius: 0.4, duration: 0.3, mode: 'energy', intensity: 2.2, grow: 0.06 });
      s.fx.shake(0.14);
    });
    s.drop(head, 0.7, 0.02);
    word(s, 'KOKURYUHA!', { t: 0.34, where: 'below', w: 1.25, fill: '#EAD8FF', stroke: '#1A0A26', halo: '#9B4DFF', skew: -0.14, hold: 0.4 });
  },

  // Ken Masters — SHORYUKEN! a flaming dragon-punch arc rips up beside the slab; then the Shinryuken fire tornado spirals up the other side.
  'ken-masters': (s) => {
    s.at(0, () => {
      s.fx.slash(s.p(-1.35, 0.25, 0.1), { color: '#FF6A1F', angle: Math.PI / 2 - 0.25, length: 1.9, width: 0.125, duration: 0.27, intensity: 2.2, facing: 'camera', curve: 0.4 });
      s.fx.light(s.p(-1.35, 0.3, 0.3), { color: '#FF7A2A', intensity: 7, duration: 0.3, distance: 3 });
      s.fx.shake(0.14);
      s.fx.sfx('mythic_punch', { volume: 0.35, rate: 1.2 });
    });
    for (let i = 0; i < 6; i++) s.at(i * 0.03, () => licks(s, s.p(-1.45 + i * 0.04, -0.6 + i * 0.32, 0.1), { count: 6, size: [0.12, 0.2] }));
    word(s, 'SHORYUKEN!', { t: 0.04, at: s.p(-1.16, 1.23, 0.1), w: 1.2, fill: '#FFF1C4', stroke: '#D32F2F', skew: -0.18, hold: 0.32 });
    const base = s.p(1.4, -0.85, 0.05);
    const st = { a: 0 };
    s.tl.to(st, {
      a: 1,
      duration: 0.42,
      ease: 'none',
      onUpdate: () => {
        const ang = st.a * 22;
        const y = st.a * 2.1;
        const r = 0.18 + st.a * 0.22;
        const p = base.clone().addScaledVector(s.up, y).addScaledVector(s.right, Math.cos(ang) * r).addScaledVector(s.toCam, Math.sin(ang) * r * 0.6);
        licks(s, p, { count: 5, size: [0.16, 0.26], speed: [0.4, 1], life: [0.25, 0.4] });
      },
    }, 0.3);
    s.at(0.3, () => {
      s.fx.light(s.p(1.4, 0.2, 0.3), { color: '#FFC72C', intensity: 6, duration: 0.45, distance: 4 });
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.0 });
    });
  },

  // Azula — twin jets of blue fire knife past the slab; then she conjures lightning, cold and blue-white: «Quasi non basta.»
  azula: (s) => {
    const BLUE = ['#EAF2FF', '#7FA8FF', '#2F6BFF'] as const;
    for (const [i, y] of [0.5, 0.2].entries()) {
      const from = s.p(-1.4, y, 0.1);
      const to = s.p(-3.0, y + 0.55, -0.2);
      s.at(i * 0.06, () => {
        s.fx.beam(from, to, { color: '#4F86FF', width: 0.14, duration: 0.26, intensity: 3, attack: 0.03 });
        licks(s, from, { color: BLUE, count: 10, dir: to.clone().sub(from).normalize(), cone: 0.25, speed: [2.5, 4], size: [0.12, 0.2] });
      });
    }
    s.at(0, () => {
      s.fx.light(s.p(-1.6, 0.4, 0.2), { color: '#4F86FF', intensity: 7, duration: 0.35, distance: 4 });
      s.fx.sfx('vfx_flame', { volume: 0.35, rate: 1.3 });
    });
    const tip = s.p(1.35, 0.55, 0.1);
    s.at(0.34, () => {
      s.fx.bolt(tip, s.p(2.7, 1.7, -0.2), { color: '#CFE0FF', width: 0.05, duration: 0.3, intensity: 5, branches: 3, jitter: 0.12 });
      s.fx.bolt(tip, s.p(2.9, 0.9, -0.2), { color: '#9FC0FF', width: 0.03, duration: 0.24, intensity: 4, branches: 2 });
      glint(s, tip, { color: '#FFFFFF', size: 0.5 });
      s.fx.light(tip, { color: '#BFD4FF', intensity: 7, duration: 0.25, distance: 4 });
      s.fx.flash('#DDE8FF', 0.14, 0.2);
      s.fx.sfx('mythic_thunder', { volume: 0.3, rate: 1.4 });
    });
    word(s, 'QUASI NON BASTA.', { t: 0.4, where: 'below', w: 1.6, font: 'serif', italic: true, fill: '#E6EEFF', stroke: '#8E0E0E', halo: '#2F6BFF', hold: 0.4 });
  },

};

export default SET;
