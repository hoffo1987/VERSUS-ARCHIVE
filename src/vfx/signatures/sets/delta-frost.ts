import * as THREE from 'three/webgpu';
import { toVec3, type Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  embers,
  emblem,
  fly,
  glint,
  glow,
  glowMat,
  motes,
  popIn,
  prop,
  radial,
  shards,
  smoke,
  solidMat,
  sparks,
  sprite,
  streaks,
  text,
  word,
} from '../kit';

/**
 * Signatures — delta 2026-12-08, archetype "frost" (see ../kit.ts for the contract).
 *
 * FROST fires `sig` at its SHATTER (0.63: the crystal shell around the slab bursts into tumbling ice flakes, a frost
 * ring rolls over the disc, the fogged glass clears from the centre). So these never add another shell, ring or
 * frost decal: each brings the character's own object, power or gag into the cold air around the slab.
 */

const TAU = Math.PI * 2;
const UP = new THREE.Vector3(0, 1, 0);

/* ── local helpers ──────────────────────────────────────────────────────── */

/** Camera-facing group at `at` (local x = screen right, y = screen up, z = toward the camera). */
function rig(s: Sig, at: Vec3In, parent?: THREE.Object3D): THREE.Group {
  const g = s.fx.add(new THREE.Group(), parent);
  toVec3(at, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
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

/** Yaw that turns a group's local +z toward the camera on the horizontal plane. */
function yawToCam(s: Sig): number {
  return Math.atan2(s.toCam.x, s.toCam.z);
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

/** Hexagonal ice spike (point up, base at y = 0). */
function spikeGeo(r: number, h: number): THREE.ConeGeometry {
  const g = new THREE.ConeGeometry(r, h, 6);
  g.translate(0, h / 2, 0);
  return g;
}

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** Gray's Ice-Make circle: a snowflake rune inside two rings. */
const drawIceMake: Draw = (c, w, h) => {
  const cx = w / 2;
  const cy = h / 2;
  glow(c, '#8FD3F4', w * 0.05, () => {
    c.strokeStyle = '#EAF8FF';
    c.lineWidth = w * 0.018;
    c.beginPath();
    c.arc(cx, cy, w * 0.44, 0, TAU);
    c.stroke();
    c.lineWidth = w * 0.01;
    c.beginPath();
    c.arc(cx, cy, w * 0.36, 0, TAU);
    c.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      const ex = cx + Math.cos(a) * w * 0.34;
      const ey = cy + Math.sin(a) * w * 0.34;
      c.lineWidth = w * 0.016;
      c.beginPath();
      c.moveTo(cx, cy);
      c.lineTo(ex, ey);
      c.stroke();
      // the snowflake's little barbs
      for (const f of [0.5, 0.75]) {
        const bx = cx + Math.cos(a) * w * 0.34 * f;
        const by = cy + Math.sin(a) * w * 0.34 * f;
        for (const sd of [-1, 1]) {
          c.beginPath();
          c.moveTo(bx, by);
          c.lineTo(bx + Math.cos(a + sd * 0.7) * w * 0.07, by + Math.sin(a + sd * 0.7) * w * 0.07);
          c.stroke();
        }
      }
      // rune ticks on the outer band
      const ta = a + Math.PI / 6;
      c.lineWidth = w * 0.012;
      c.beginPath();
      c.moveTo(cx + Math.cos(ta) * w * 0.37, cy + Math.sin(ta) * w * 0.37);
      c.lineTo(cx + Math.cos(ta) * w * 0.43, cy + Math.sin(ta) * w * 0.43);
      c.stroke();
    }
  });
};

/** Gray's discarded shirt (dark tee) — it never stays on. */
const drawShirt: Draw = (c, w, h) => {
  c.beginPath();
  c.moveTo(w * 0.36, h * 0.12);
  c.quadraticCurveTo(w * 0.5, h * 0.22, w * 0.64, h * 0.12);
  c.lineTo(w * 0.94, h * 0.3);
  c.lineTo(w * 0.82, h * 0.48);
  c.lineTo(w * 0.72, h * 0.42);
  c.lineTo(w * 0.74, h * 0.9);
  c.lineTo(w * 0.26, h * 0.9);
  c.lineTo(w * 0.28, h * 0.42);
  c.lineTo(w * 0.18, h * 0.48);
  c.lineTo(w * 0.06, h * 0.3);
  c.closePath();
  c.fillStyle = '#1F2433';
  c.fill();
  c.strokeStyle = '#8FD3F4';
  c.lineWidth = w * 0.022;
  c.stroke();
  // the Fairy Tail mark, printed in white
  c.fillStyle = '#EAF8FF';
  c.beginPath();
  c.moveTo(w * 0.44, h * 0.66);
  c.quadraticCurveTo(w * 0.47, h * 0.44, w * 0.6, h * 0.42);
  c.quadraticCurveTo(w * 0.52, h * 0.5, w * 0.56, h * 0.56);
  c.quadraticCurveTo(w * 0.5, h * 0.58, w * 0.5, h * 0.7);
  c.closePath();
  c.fill();
};

/** Red's line, in a Game Boy dialogue box. */
const drawDots: Draw = (c, w, h) => {
  rrect(c, w * 0.03, h * 0.08, w * 0.94, h * 0.84, h * 0.1);
  c.fillStyle = '#F8F8F0';
  c.fill();
  c.lineWidth = h * 0.09;
  c.strokeStyle = '#1C2430';
  c.stroke();
  rrect(c, w * 0.07, h * 0.24, w * 0.86, h * 0.52, h * 0.06);
  c.lineWidth = h * 0.03;
  c.strokeStyle = '#7FA0C0';
  c.stroke();
  text(c, '...', { x: w * 0.5, y: h * 0.47, size: h * 0.5, font: 'mono', fill: '#1C2430', weight: 800 });
  // the "continue" arrow
  c.fillStyle = '#D7262E';
  c.beginPath();
  c.moveTo(w * 0.86, h * 0.62);
  c.lineTo(w * 0.9, h * 0.62);
  c.lineTo(w * 0.88, h * 0.7);
  c.closePath();
  c.fill();
};

/** An electric mouse on Mt. Silver (head + HP box with its level). */
const drawPika: Draw = (c, w, h) => {
  const cx = w * 0.5;
  const cy = h * 0.42;
  const r = w * 0.2;
  // ears
  for (const sd of [-1, 1]) {
    c.save();
    c.translate(cx + sd * r * 0.62, cy - r * 0.7);
    c.rotate(sd * 0.42);
    c.beginPath();
    c.ellipse(0, -r * 0.55, r * 0.22, r * 0.68, 0, 0, TAU);
    c.fillStyle = '#FFD93B';
    c.fill();
    c.save();
    c.clip();
    c.fillStyle = '#1A1A1A';
    c.fillRect(-r, -r * 1.4, r * 2, r * 0.55);
    c.restore();
    c.lineWidth = w * 0.01;
    c.strokeStyle = '#7A5A00';
    c.stroke();
    c.restore();
  }
  glow(c, '#FFE14D', w * 0.06, () => {
    c.beginPath();
    c.ellipse(cx, cy, r, r * 0.86, 0, 0, TAU);
    c.fillStyle = '#FFD93B';
    c.fill();
  });
  c.lineWidth = w * 0.01;
  c.strokeStyle = '#7A5A00';
  c.stroke();
  // eyes, cheeks, mouth
  for (const sd of [-1, 1]) {
    c.fillStyle = '#1A1A1A';
    c.beginPath();
    c.arc(cx + sd * r * 0.4, cy - r * 0.12, r * 0.14, 0, TAU);
    c.fill();
    c.fillStyle = '#FFFFFF';
    c.beginPath();
    c.arc(cx + sd * r * 0.4 - r * 0.04, cy - r * 0.17, r * 0.05, 0, TAU);
    c.fill();
    c.fillStyle = '#E8392A';
    c.beginPath();
    c.arc(cx + sd * r * 0.66, cy + r * 0.24, r * 0.17, 0, TAU);
    c.fill();
  }
  c.strokeStyle = '#1A1A1A';
  c.lineWidth = w * 0.012;
  c.beginPath();
  c.moveTo(cx - r * 0.14, cy + r * 0.2);
  c.quadraticCurveTo(cx - r * 0.07, cy + r * 0.3, cx, cy + r * 0.2);
  c.quadraticCurveTo(cx + r * 0.07, cy + r * 0.3, cx + r * 0.14, cy + r * 0.2);
  c.stroke();
  // the Gen I HP box
  rrect(c, w * 0.12, h * 0.78, w * 0.76, h * 0.17, h * 0.03);
  c.fillStyle = '#F8F8F0';
  c.fill();
  c.lineWidth = h * 0.015;
  c.strokeStyle = '#1C2430';
  c.stroke();
  text(c, 'PIKACHU  :L88', { x: w * 0.5, y: h * 0.835, size: h * 0.06, font: 'mono', fill: '#1C2430', weight: 800 });
  c.fillStyle = '#2FB84A';
  c.fillRect(w * 0.26, h * 0.885, w * 0.56, h * 0.03);
  text(c, 'HP', { x: w * 0.19, y: h * 0.9, size: h * 0.045, font: 'mono', fill: '#D7262E', weight: 800 });
};

/** Gunter: a tiny penguin, mid-slide on his belly. */
const drawGunter: Draw = (c, w, h) => {
  c.save();
  c.translate(w / 2, h / 2);
  c.rotate(-0.12);
  c.beginPath();
  c.ellipse(0, 0, w * 0.4, h * 0.24, 0, 0, TAU);
  c.fillStyle = '#1B1E26';
  c.fill();
  c.beginPath();
  c.ellipse(w * 0.02, h * 0.06, w * 0.3, h * 0.15, 0, 0, TAU);
  c.fillStyle = '#F4F6F8';
  c.fill();
  // beak and eye (heading left)
  c.fillStyle = '#F29A1E';
  c.beginPath();
  c.moveTo(-w * 0.38, -h * 0.06);
  c.lineTo(-w * 0.5, -h * 0.01);
  c.lineTo(-w * 0.37, h * 0.03);
  c.closePath();
  c.fill();
  c.fillStyle = '#FFFFFF';
  c.beginPath();
  c.arc(-w * 0.27, -h * 0.09, w * 0.045, 0, TAU);
  c.fill();
  c.fillStyle = '#111111';
  c.beginPath();
  c.arc(-w * 0.28, -h * 0.09, w * 0.022, 0, TAU);
  c.fill();
  // feet trailing behind
  c.fillStyle = '#F29A1E';
  for (const dy of [-0.06, 0.08]) {
    c.beginPath();
    c.ellipse(w * 0.42, h * dy, w * 0.07, h * 0.04, 0.3, 0, TAU);
    c.fill();
  }
  c.restore();
};

/** A soft red laser dot. */
const drawDot: Draw = (c, w, h) => {
  radial(c, w / 2, h / 2, w * 0.5, [
    [0, 'rgba(255,255,255,1)'],
    [0.18, 'rgba(255,80,70,1)'],
    [0.5, 'rgba(255,30,30,0.35)'],
    [1, 'rgba(255,0,0,0)'],
  ]);
};

/* ── the set ────────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // Balalaika — she lights a cigar; on the first drag three red sniper dots from Hotel Moscow's Vysotniki settle on the slab.
  balalaika: (s) => {
    const cig = rig(s, s.p(0.74, -0.36, 0.3));
    const hold = s.fx.add(new THREE.Group(), cig);
    hold.scale.setScalar(1.7);
    hold.rotation.z = 0.32;
    const body = new THREE.CylinderGeometry(0.026, 0.024, 0.34, 12);
    body.rotateZ(Math.PI / 2);
    prop(s, body, solidMat(s, '#8A5A34', { metal: 0.05, rough: 0.7, emissive: '#2A1608', emissiveIntensity: 0.8 }), undefined, hold);
    prop(s, new THREE.CylinderGeometry(0.0275, 0.0275, 0.04, 12).rotateZ(Math.PI / 2), solidMat(s, '#B23A2A', { metal: 0.4, rough: 0.4, emissive: '#3A0A05' }), [0.1, 0, 0], hold);
    const ember = glowMat(s, '#FF6A2A', { intensity: 2.2, opacity: 0.4 });
    prop(s, new THREE.SphereGeometry(0.028, 12, 8), ember.material, [-0.172, 0, 0], hold);
    popIn(s, cig, 0, 0.14);
    const tip = s.p(0.46, -0.45, 0.3);
    // the drag: ember flares, then a slow exhale
    s.tl.to(ember.opacity, { value: 1, duration: 0.12, ease: 'power2.in' }, 0.04);
    s.tl.to(ember.intensity, { value: 4.2, duration: 0.12, ease: 'power2.in' }, 0.04);
    s.tl.to(ember.intensity, { value: 2.2, duration: 0.3 }, 0.2);
    s.at(0.04, () => s.fx.light(tip, { color: '#FF6A2A', intensity: 2.3, attack: 0.08, duration: 0.34, distance: 1.6 }));
    sfx(s, 0.02, 'ui_click', 0.45, 0.75);
    s.at(0.18, () => smoke(s, tip, { color: ['#9A948C', '#6E6A64'], count: 8, spread: 0.05, size: [0.1, 0.18], rise: [0.25, 0.6], opacity: [0.2, 0.32] }));
    // three snipers lock on from the dark
    const target = s.p(-0.31, 0.33, 0.1);
    const offs: [number, number][] = [[-0.07, 0.05], [0.06, 0.07], [0.0, -0.05]];
    const srcs = [s.p(-2.6, 1.6, 0.7), s.p(2.7, 1.25, 0.8), s.p(-0.4, 2.6, 0.6)];
    srcs.forEach((from, i) => {
      const t = 0.26 + i * 0.07;
      const end = s.p(-0.31 + offs[i]![0], 0.33 + offs[i]![1], 0.1);
      s.at(t, () => {
        s.fx.beam(from, end, { color: '#FF2A2A', width: 0.01, duration: 0.6, intensity: 2.4, attack: 0.05 });
      });
      const dot = sprite(s, { w: 0.2, at: end, opacity: 0, draw: drawDot });
      s.tl.to(dot.mat, { opacity: 1, duration: 0.05 }, t + 0.04);
      // the dots creep together onto one point
      s.tl.to(dot.obj.position, { x: target.x, y: target.y, z: target.z, duration: 0.32, ease: 'power2.inOut' }, 0.5);
      s.drop(dot.obj, 0.9, 0.15);
      sfx(s, t, 'stat_tick', 0.35, 0.7 + i * 0.08);
    });
    s.at(0.84, () => s.fx.light(target, { color: '#FF2A2A', intensity: 5, duration: 0.3, distance: 1.5 }));
    s.drop(cig, 0.95, 0.2);
  },

  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Gray — fist on palm, an Ice-Make circle flashes and fires three ice lances... and, somewhere in the swing, his shirt flies off. Again.
  'gray-fullbuster': (s) => {
    const circAt = s.p(0.86, 0.02, 0.16);
    emblem(s, drawIceMake, { t: 0, w: 0.72, at: circAt, blend: 'add', pop: 0.12, hold: 0.32, spin: 2.2, ease: 'back.out(2.4)' });
    s.at(0.02, () => {
      s.fx.light(circAt, { color: '#8FD3F4', intensity: 7, duration: 0.5, distance: 2.5 });
      motes(s, circAt, { color: ['#FFFFFF', '#8FD3F4'], count: 14, spread: 0.3 });
    });
    sfx(s, 0.02, 'vfx_frost', 0.35, 1.4);
    const ice = solidMat(s, '#DDF4FF', { metal: 0.1, rough: 0.06, emissive: '#3E9CCF', emissiveIntensity: 0.8, opacity: 0.92 });
    const lanceGeo = new THREE.ConeGeometry(0.06, 0.75, 6);
    const tmp = new THREE.Vector3();
    [0.14, 0.0, -0.14].forEach((dy, i) => {
      const from = s.p(0.86, 0.02 + dy * 0.6, 0.2);
      const to = s.p(2.3, 0.2 + dy * 2.2, 0.5);
      const lance = prop(s, lanceGeo, ice, from);
      lance.quaternion.setFromUnitVectors(UP, tmp.subVectors(to, from).normalize());
      popIn(s, lance, 0.1 + i * 0.03, 0.08, 1, 'power2.out');
      fly(s, lance, { from, to, t: 0.2 + i * 0.04, dur: 0.3, ease: 'power1.in', trail: { color: '#BFE9FF', width: 0.05, length: 9, intensity: 1.6 } });
      lance.visible = true;
      s.drop(lance, 0.5 + i * 0.04, 0.04);
    });
    s.at(0.2, () => {
      shards(s, circAt, { color: ['#FFFFFF', '#BFE9FF'], count: 12, dir: s.right, cone: 0.7, speed: [1.5, 3.5] });
      streaks(s, circAt, dirOf(s, 1, 0.08, 0.1), { count: 8, spread: 0.15, color: ['#BFE9FF', '#FFFFFF'] });
      s.fx.shake(0.1);
    });
    sfx(s, 0.2, 'card_whoosh', 0.45, 1.25);
    word(s, 'ICE-MAKE: LANCE!', { t: 0.16, w: 1.45, where: 'below', fill: '#EAF8FF', stroke: '#1F2433', halo: '#8FD3F4', skew: -0.12, hold: 0.42 });
    // beat 2: the stripping habit
    const shirt = sprite(s, { w: 0.66, at: s.p(-0.3, 0.55, 0.1), blend: 'alpha', opacity: 0, draw: drawShirt });
    s.tl.to(shirt.mat, { opacity: 1, duration: 0.04 }, 0.42);
    fly(s, shirt.obj, { from: s.p(-0.3, 0.55, 0.12), to: s.p(-1.55, 1.25, 0.3), t: 0.42, dur: 0.5, arc: 0.22, ease: 'power1.out' });
    s.tl.to(shirt.mesh.rotation, { z: 2.6, duration: 0.5, ease: 'power1.out' }, 0.42);
    s.tl.to(shirt.mesh.scale, { x: 0.7, duration: 0.08, yoyo: true, repeat: 5, ease: 'sine.inOut' }, 0.44);
    sfx(s, 0.42, 'card_whoosh', 0.3, 1.7);
    s.drop(shirt.obj, 0.92, 0.16);
  },

  // Todoroki — half-cold, half-hot: a glacier of spikes rips across the left side, a flame wall roars up on the right, and steam where they meet.
  'shoto-todoroki': (s) => {
    const ice = solidMat(s, '#E4F5FF', { metal: 0.1, rough: 0.05, emissive: '#5AAED8', emissiveIntensity: 0.75, opacity: 0.93 });
    const yaw = yawToCam(s);
    const holder = s.fx.add(new THREE.Group());
    const N = 7;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const h = 0.35 + u * 0.95;
      const sp = prop(s, spikeGeo(0.07 + u * 0.09, h), ice, floorAt(s, -0.45 - u * 1.14, 0.15 + (i % 2 ? 0.18 : -0.06), 0), holder);
      sp.rotation.set((s.rng() - 0.5) * 0.3, yaw + s.rng(), 0.25 + u * 0.35);
      popIn(s, sp, i * 0.035, 0.12, 1, 'back.out(2.6)');
      if (i % 2 === 0) {
        s.at(i * 0.035 + 0.02, () => shards(s, sp.position, { color: ['#FFFFFF', '#BFE3F5'], count: 5, speed: [0.8, 2], cone: 0.8, size: [0.02, 0.04] }));
      }
    }
    s.at(0.02, () => {
      smoke(s, floorAt(s, -1.0, 0.15, 0.2), { color: ['#F2FAFF', '#D4ECF8'], count: 8, spread: 0.45, opacity: [0.15, 0.25] });
      s.fx.light(floorAt(s, -0.9, 0.2, 0.5), { color: '#BFE3F5', intensity: 6.5, duration: 0.6, distance: 3 });
      s.fx.shake(0.12);
    });
    sfx(s, 0, 'clash_crack', 0.35, 1.3);
    s.drop(holder, 0.95, 0.25);
    // beat 2: the left hand burns
    const fire = floorAt(s, 0.95, 0.15, 0.05);
    const flameBurst = (t: number, scale: number) =>
      s.at(t, () =>
        s.fx.burst({
          count: Math.round(34 * s.k * scale),
          at: fire,
          spread: [0.32, 0.05, 0.2],
          velocity: { dir: [0, 1, 0], cone: 0.35, speed: [1.2, 2.6] },
          life: [0.3, 0.6],
          size: [0.09, 0.2],
          endScale: 0.3,
          color: ['#FFE08A', '#FF8A2A', '#E0452B'],
          gravity: -1.5,
          drag: 1.4,
          shape: 'ember',
          hot: 0.8,
          intensity: [2, 3],
        }),
      );
    flameBurst(0.3, 1);
    flameBurst(0.4, 0.7);
    s.at(0.3, () => {
      embers(s, fire, { color: ['#FFB347', '#E0452B'], count: 16, spread: 0.35, rise: [0.8, 2] });
      s.fx.light(fire.clone().setY(fire.y + 0.5), { color: '#FF7A2A', intensity: 9, duration: 0.6, distance: 3.5 });
      s.fx.shock(fire, { strength: 0.025, radius: 0.22, duration: 0.35 });
    });
    sfx(s, 0.3, 'vfx_flame', 0.4, 1.1);
    // steam where ice meets fire, behind the slab
    s.at(0.52, () => smoke(s, s.p(0, 0.95, -0.4), { color: ['#FFFFFF', '#E6EEF2'], count: 10, spread: 0.4, rise: [0.4, 0.9], opacity: [0.18, 0.3] }));
  },

  // Ice King — his crown spins in, settles over the slab and zaps two bolts of ice; then Gunter belly-slides past: "WENK!"
  're-ghiaccio': (s) => {
    const gold = solidMat(s, '#E8C34A', { metal: 0.95, rough: 0.22, emissive: '#4A3A08', emissiveIntensity: 0.5 });
    const gem = solidMat(s, '#E53935', { metal: 0.3, rough: 0.1, emissive: '#8A0D0D', emissiveIntensity: 1.1 });
    const crown = s.fx.add(new THREE.Group());
    prop(s, new THREE.CylinderGeometry(0.19, 0.21, 0.09, 28, 1, true), gold, undefined, crown);
    const tooth = new THREE.ConeGeometry(0.05, 0.16, 4);
    const gemGeo = new THREE.OctahedronGeometry(0.035);
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + ((i - 1) * TAU) / 6;
      const p = prop(s, tooth, gold, [Math.cos(a) * 0.2, 0.12, Math.sin(a) * 0.2], crown);
      p.rotation.y = -a;
      prop(s, gemGeo, gem, [Math.cos(a) * 0.215, 0.005, Math.sin(a) * 0.215], crown).scale.set(1, 1.3, 0.6);
    }
    crown.scale.setScalar(1.6);
    const rest = s.p(0, 1.1, 0.02);
    const from = s.p(-1.8, 1.7, 0.2);
    crown.rotation.y = yawToCam(s) - TAU * 2;
    crown.rotation.x = 0.25;
    fly(s, crown, { from, to: rest, t: 0, dur: 0.32, arc: 0.15, ease: 'power2.out', spin: [0, TAU * 2 / 0.32, 0], trail: { color: '#BFE9FF', width: 0.04, length: 8 } });
    s.at(0.32, () => {
      glint(s, rest.clone().addScaledVector(s.up, 0.12), { color: '#FFF4C8', size: 0.3 });
      s.fx.light(rest, { color: '#7EC8E3', intensity: 6, duration: 0.5, distance: 3 });
    });
    sfx(s, 0.3, 'mythic_coin', 0.3, 1.25);
    // the gems crackle: two forks of ice lightning
    s.at(0.38, () => {
      for (const sd of [-1, 1]) {
        s.fx.bolt(s.p(sd * 0.2, 1.1, -0.35), floorAt(s, sd * 1.05, -0.31, 0.02), { color: '#BFEFFF', width: 0.019, duration: 0.25, jitter: 0.12, branches: 1, intensity: 1.8 });
        shards(s, floorAt(s, sd * 0.95, 0.35, 0.05), { color: ['#FFFFFF', '#7EC8E3'], count: 8, speed: [0.8, 2.2] });
      }
      s.fx.shake(0.12);
    });
    sfx(s, 0.38, 'vfx_lightning', 0.3, 1.5);
    s.drop(crown, 0.95, 0.2);
    // beat 2: Gunter
    const gA = floorAt(s, 1.7, 0.75, 0.14);
    const gB = floorAt(s, -1.8, 0.8, 0.14);
    const gun = sprite(s, { w: 0.62, aspect: 0.6, at: gA, blend: 'alpha', opacity: 0, draw: drawGunter });
    s.tl.to(gun.mat, { opacity: 1, duration: 0.05 }, 0.5);
    s.tl.fromTo(gun.obj.position, { x: gA.x, y: gA.y, z: gA.z }, { x: gB.x, y: gB.y, z: gB.z, duration: 0.6, ease: 'none', immediateRender: false }, 0.5);
    s.at(0.5, () => {
      s.fx.stream({
        count: 0,
        rate: 40,
        duration: 0.55,
        at: gun.obj.position,
        spread: 0.05,
        velocity: { dir: [0, 1, 0], cone: 0.9, speed: [0.3, 0.8] },
        life: [0.3, 0.5],
        size: [0.012, 0.022],
        color: ['#FFFFFF', '#CFEFFF'],
        gravity: 2,
        shape: 'dot',
        intensity: [1.4, 2],
      });
    });
    word(s, 'WENK!', { t: 0.62, w: 0.75, at: s.p(0.83, -0.41, 0.37), fill: '#FFFFFF', stroke: '#1B1E26', skew: -0.1, hold: 0.32 });
    sfx(s, 0.62, 'ui_hover', 0.45, 1.4);
    s.drop(gun.obj, 1.08, 0.08);
  },

  /* ── epics: small set pieces ─────────────────────────────────────────── */

  // Red — snow on Mt. Silver, a dialogue box that only says "...", a Poké Ball thrown at his feet: it wobbles, pops, and a Lv. 88 Pikachu answers with a Thunderbolt.
  red: (s) => {
    // snow on the summit
    motes(s, s.p(0, 1.4, 0), { color: ['#FFFFFF', '#E3EEF6'], count: 26, spread: [1.6, 0.4, 0.6], speed: [0.05, 0.25], gravity: 0.6, life: [1.0, 1.4] });
    // his entire script
    emblem(s, drawDots, { t: 0.02, w: 1.25, aspect: 0.3, px: 512, at: s.p(0, -1.02, 0.25), blend: 'alpha', pop: 0.1, hold: 0.55, ease: 'power2.out' });
    sfx(s, 0.02, 'ui_click', 0.35, 1.3);
    // the throw
    const R = 0.11;
    const ball = s.fx.add(new THREE.Group());
    const red = solidMat(s, '#D7262E', { metal: 0.2, rough: 0.25, emissive: '#3A0505', emissiveIntensity: 0.6 });
    const white = solidMat(s, '#F4F4F0', { metal: 0.1, rough: 0.3 });
    const black = solidMat(s, '#141414', { metal: 0.3, rough: 0.4 });
    const hinge = s.fx.add(new THREE.Group(), ball);
    hinge.position.set(0, 0, -R);
    prop(s, new THREE.SphereGeometry(R, 22, 12, 0, TAU, 0, Math.PI / 2), red, [0, 0, R], hinge);
    prop(s, new THREE.SphereGeometry(R, 22, 12, 0, TAU, Math.PI / 2, Math.PI / 2), white, undefined, ball);
    prop(s, new THREE.TorusGeometry(R, R * 0.09, 6, 28), black, undefined, ball).rotation.x = Math.PI / 2;
    prop(s, new THREE.CylinderGeometry(R * 0.32, R * 0.32, R * 0.16, 16).rotateX(Math.PI / 2), black, [0, 0, R * 0.98], ball);
    prop(s, new THREE.CylinderGeometry(R * 0.2, R * 0.2, R * 0.2, 16).rotateX(Math.PI / 2), white, [0, 0, R * 1.02], ball);
    const land = floorAt(s, 0.72, 0.5, R);
    ball.rotation.y = yawToCam(s);
    fly(s, ball, { from: s.p(-1.9, 0.9, 0.7), to: land, t: 0.06, dur: 0.34, arc: 0.4, ease: 'none', spin: [-TAU * 2 / 0.34, 0, 0] });
    sfx(s, 0.06, 'card_whoosh', 0.35, 1.3);
    s.at(0.4, () => smoke(s, land, { color: ['#FFFFFF', '#E3EEF6'], count: 4, spread: 0.05, size: [0.08, 0.14], rise: [0.1, 0.3], opacity: [0.2, 0.3] }));
    // wobble... wobble...
    s.tl.to(ball.rotation, { z: 0.35, duration: 0.06, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.42);
    s.tl.to(ball.rotation, { z: -0.35, duration: 0.06, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.54);
    sfx(s, 0.42, 'card_place', 0.35, 1.8);
    // ...pop!
    s.tl.to(hinge.rotation, { x: -1.15, duration: 0.08, ease: 'power3.out' }, 0.66);
    const top = land.clone().setY(land.y + 0.12);
    s.at(0.66, () => {
      s.fx.sphere(top, { color: '#FFFFFF', radius: 0.24, duration: 0.3, mode: 'energy', intensity: 2.5 });
      sparks(s, top, { color: ['#FFFFFF', '#FF6A6A'], count: 18, speed: [1.5, 3.5] });
      s.fx.light(top, { color: '#FF5A5A', intensity: 18, duration: 0.4, distance: 3 });
      s.fx.flash('#FFF4F0', 0.12, 0.2);
    });
    sfx(s, 0.66, 'rarity_rare', 0.4, 1.35);
    const pikaAt = s.p(1.08, -0.02, 0.42);
    emblem(s, drawPika, { t: 0.7, w: 0.85, at: pikaAt, blend: 'alpha', pop: 0.14, hold: 0.36, ease: 'back.out(2.6)' });
    // Thunderbolt
    s.at(0.84, () => {
      const head = s.p(1.08, 0.12, 0.42);
      s.fx.bolt(s.p(1.25, 2.4, -0.2), head, { color: '#FFE14D', width: 0.05, duration: 0.28, jitter: 0.2, branches: 2, intensity: 3.2 });
      s.fx.bolt(head, s.p(-0.2, 0.35, 0.2), { color: '#FFF3A0', width: 0.035, duration: 0.24, jitter: 0.25, branches: 1, intensity: 3 });
      sparks(s, head, { color: ['#FFF3A0', '#FFFFFF'], count: 18, speed: [2, 5] });
      s.fx.light(head, { color: '#FFE14D', intensity: 26, duration: 0.35, distance: 3.5 });
      s.fx.shake(0.16);
    });
    sfx(s, 0.84, 'vfx_lightning', 0.4, 1.2);
    s.drop(ball, 1.02, 0.18);
  },
};

export default SET;
