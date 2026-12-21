import * as THREE from 'three/webgpu';
import { toVec3, type Vec3In } from '../../particles';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  starShape,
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
import { miniature, parts } from './miniature';
import { hand } from './hand';
import { drape } from '../../entrances/epic/cloth';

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
  c.fillStyle = '#F8F8F0';
  rrect(c, 0.064 * w, 0.282 * h, 0.872 * w, 0.389 * h, w * 0.042);
  c.fill();
  c.lineWidth = 0.019 * w;
  c.strokeStyle = '#1C2430';
  c.stroke();
  c.save();
  c.translate(0.081 * w, 0.365 * h);
  c.scale(0.293, 0.293);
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
  c.restore();
  text(c, 'PIKACHU', { x: w * 0.559, y: h * 0.372, size: h * 0.084, font: 'mono', fill: '#1C2430', weight: 800 });
  text(c, 'Lv.88', { x: w * 0.656, y: h * 0.471, size: h * 0.069, font: 'mono', fill: '#1C2430', weight: 800 });
  c.fillStyle = '#131E33';
  c.fillRect(w * 0.351, h * 0.539, w * 0.513, h * 0.067);
  c.fillStyle = '#2FB84A';
  c.fillRect(w * 0.364, h * 0.551, w * 0.488, h * 0.041);
  text(c, 'HP', { x: w * 0.269, y: h * 0.578, size: h * 0.064, font: 'mono', fill: '#D7262E', weight: 800 });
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

/** The fist hits the open palm exactly where the launch glyph will appear. */
function iceMake(s: Sig) {
  const centre = rig(s, s.p(0.856, 0.02, 0.152));
  const fist = hand(s, centre, '#E2A679', '#F8CEAC');
  const palm = hand(s, centre, '#EAB187', '#FFE3C4');
  const m = parts(s, palm.root);
  m.rod('#1D243D', [0, -0.371, 0], [0, -0.176, 0], 0.141, 0.104);
  m.ring('*#C8E4ED', [0, -0.201, 0], 0.112, 0.016).rotation.x = Math.PI / 2;
  for (let i = 0; i < 9; i++) {
    const a = i * TAU / 9;
    m.ball('#335983', [0.108 * Math.cos(a), -0.159, 0.094 * Math.sin(a)], [0.031, 0.031, 0.031]);
  }
  m.rod('#1D243D', [0, -0.407, 0], [0, -0.173, 0], 0.143, 0.119, fist.root);
  m.rod('#E8F7FF', [0, -0.227, 0], [0, -0.193, 0], 0.133, 0.128, fist.root);
  m.ring('*#BADBF2', [0, 0.042, 0], 0.038, 0.009, fist.fingers[2]!.base).rotation.x = Math.PI / 2;
  palm.pose(0.109, 0.131, 0.261);
  palm.root.position.set(-0.029, -0.583, 0);
  palm.root.rotation.set(-1.293, -0.061, -1.571, 'XYZ');
  fist.root.position.set(0.426, 0.866, 0);
  fist.root.rotation.set(0.394, 1.857, 2.147, 'ZXY');
  const grip = { n: 0.248 };
  fist.pose(grip.n, 0.142, 0.393);
  s.tl.to(grip, { n: 0.989, duration: 0.185, ease: 'sine.in', onUpdate() { fist.pose(grip.n, (1 - grip.n) * 0.193, grip.n); } }, 0.174);
  popIn(s, centre, 0.119, 0.203, s.fit(1.358, 1.018), 'power2.out');
  s.tl.to(fist.root.rotation, { z: 2.893, y: 2.773, x: 0.261, duration: 0.202, ease: 'power1.in' }, 0.249);
  s.tl.to(fist.root.position, { x: 0.024, y: 0.189, z: 0.019, duration: 0.158, ease: 'power2.in' }, 0.302);
  s.tl.to(palm.root.position, { y: -0.102, duration: 0.214, ease: 'power1.out' }, 0.246);
  s.tl.to(centre.scale, { x: 0.012, y: 0.012, z: 0.012, duration: 0.173, ease: 'power2.in' }, 0.466);
  s.drop(centre, 0.471, 0.148);
}

const SET: SignatureSet = {
  /* ── commons: one crisp idea ─────────────────────────────────────────── */

  // Balalaika — she lights a cigar; on the first drag three red sniper dots from Hotel Moscow's Vysotniki settle on the slab.
  balalaika: (s) => {
    const x = s.fit(0.988, 0.828);
    const cig = rig(s, s.p(x, -0.317, 0.211));
    const hold = new THREE.Group();
    cig.add(hold);
    hold.rotation.z = 0.626;
    const m = parts(s, hold);
    m.rod('#774127', [-0.321, 0, 0], [0.334, 0, 0], 0.073, 0.063);
    for (let i = 0; i < 6; i++)
      m.ring('#9A6237', [-0.26 + 0.1 * i, 0, 0], 0.068 - 0.0007 * i, 0.0038).rotation.y = 1.382;
    m.rod('#841D1C', [0.043, 0, 0], [0.189, 0, 0], 0.076);
    for (const k of [0.043, 0.188]) m.ring('*#E4B361', [k, 0, 0], 0.074, 0.012).rotation.y = Math.PI / 2;
    m.cut('*#FFDA76', [0.113, 0, 0.074], starShape(0.059, 0.026), 0.007);
    const ember = glowMat(s, '#FF6A2A', { intensity: 1.814, opacity: 0.471 });
    m.part(new THREE.SphereGeometry(0.075, 12, 8), ember.material, [-0.326, 0, 0]).scale.x = 0.526;
    const ash = new THREE.Group();
    hold.add(ash);
    ash.position.x = -0.367;
    m.rod('#B3AAA3', [-0.043, 0, 0], [0.035, 0, 0], 0.057, 0.069, ash);
    for (let i = 0; i < 6; i++) m.ball(i % 2 ? '#6A625C' : '#A0938B', [-0.046, 0.038 * Math.sin(i), 0.038 * Math.cos(i)],
      [0.022, 0.026, 0.028], ash);
    popIn(s, cig, 0, 0.14);
    const tip = s.p(x - 0.272, -0.513, 0.214);
    s.tl.to(ash.position, { x: -0.547, y: -0.273, duration: 0.186, ease: 'power1.in' }, 0.218);
    s.tl.to(ash.rotation, { z: 2.45, duration: 0.198, ease: 'none' }, 0.216);
    s.tl.to(ash.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.09, ease: 'power2.in' }, 0.33);
    // the drag: ember flares, then a slow exhale
    s.tl.to(ember.opacity, { value: 1, duration: 0.12, ease: 'power2.in' }, 0.04);
    s.tl.to(ember.intensity, { value: 4.2, duration: 0.12, ease: 'power2.in' }, 0.04);
    s.tl.to(ember.intensity, { value: 2.2, duration: 0.3 }, 0.2);
    s.at(0.04, () => s.fx.light(tip, { color: '#FF6A2A', intensity: 2.3, attack: 0.08, duration: 0.34, distance: 1.6 }));
    sfx(s, 0.02, 'ui_click', 0.45, 0.75);
    s.at(0.18, () => smoke(s, tip, { color: ['#9A948C', '#6E6A64'], count: 8, spread: 0.05, size: [0.1, 0.18], rise: [0.25, 0.6], opacity: [0.2, 0.32] }));
    // The rays end at the moving points, all on the unoccupied flank of the slab.
    const sights = rig(s, s.center);
    const kit = parts(s, sights);
    const target = new THREE.Vector3(-0.867, 0.173, 0.036);
    const offsets = [[-0.178, 0.083], [0.194, 0.139], [-0.052, -0.184]] as const;
    const sources = [[-2.6, 1.263, 0.21], [-0.545, 2.617, 0.244], [-2.661, -0.97, 0.265]] as const;
    const cross = new THREE.Group();
    sights.add(cross);
    cross.position.copy(target);
    kit.ring('#BE2526', [0, 0, -0.031], 0.305, 0.012, cross);
    kit.ring('+#DA1B1B', [0, 0, -0.036], 0.221, 0.006, cross);
    for (let i = 0; i < 4; i++) {
      const collimator = new THREE.Group();
      cross.add(collimator);
      collimator.rotation.z = i * Math.PI / 2;
      kit.box('+#F03C30', [0, 0.237, 0], [0.022, 0.24, 0.016], collimator);
    }
    popIn(s, cross, 0.193, 0.136, 1, 'sine.out');
    s.tl.to(cross.rotation, { z: Math.PI / 2, duration: 0.558, ease: 'power1.inOut' }, 0.239);
    s.tl.to(cross.scale, { x: 0.591, y: 0.591, duration: 0.254, ease: 'power2.inOut' }, 0.456);
    const up = new THREE.Vector3(0, 1, 0);
    const delta = new THREE.Vector3();
    sources.forEach((v, i) => {
      const t = 0.26 + i * 0.07;
      const start = new THREE.Vector3(...v);
      const [dx, dy] = offsets[i]!;
      const end = target.clone().add(new THREE.Vector3(dx, dy, 0));
      const ray = kit.rod('+#EC1C16', [0, -0.5, 0], [0, 0.5, 0], 0.007);
      ray.visible = false;
      const dot = sprite(s, { w: 0.208, at: sights.localToWorld(end.clone()), opacity: 0, draw: drawDot });
      const follow = () => {
        delta.subVectors(end, start);
        ray.position.copy(start).addScaledVector(delta, 0.5);
        ray.scale.y = delta.length();
        ray.quaternion.setFromUnitVectors(up, delta.normalize());
        sights.localToWorld(dot.obj.position.copy(end));
      };
      follow();
      s.tl.set(ray, { visible: true }, t);
      s.tl.to(dot.mat, { opacity: 1, duration: 0.05 }, t);
      s.tl.to(end, { x: target.x, y: target.y, z: target.z, duration: 0.271, ease: 'power2.inOut', onUpdate: follow }, 0.458);
      s.drop(dot.obj, 0.827, 0.141);
      sfx(s, t, 'stat_tick', 0.35, 0.7 + i * 0.08);
    });
    s.at(0.726, () => s.fx.light(sights.localToWorld(target.clone()), { color: '#FF2A2A', intensity: 3.4, duration: 0.22, distance: 1.5 }));
    s.drop(sights, 0.836, 0.156);
    s.drop(cig, 0.815, 0.18);
  },

  /* ── rares: two beats ────────────────────────────────────────────────── */

  // Gray — fist on palm, an Ice-Make circle flashes and fires three ice lances... and, somewhere in the swing, his shirt flies off. Again.
  'gray-fullbuster': {
    intro: iceMake,
    main: (s) => {
      const circAt = s.p(0.86, 0.02, 0.16);
      emblem(s, drawIceMake, { t: 0, w: 0.72, at: circAt, blend: 'add', pop: 0.12, hold: 0.32, spin: 2.2, ease: 'back.out(2.4)' });
      s.at(0.02, () => {
        s.fx.light(circAt, { color: '#8FD3F4', intensity: 7, duration: 0.5, distance: 2.5 });
        motes(s, circAt, { color: ['#FFFFFF', '#8FD3F4'], count: 14, spread: 0.3 });
      });
      sfx(s, 0.02, 'vfx_frost', 0.35, 1.4);
      const makeIce = () => solidMat(s, '#DDF4FF', { metal: 0.1, rough: 0.06, emissive: '#3E9CCF', emissiveIntensity: 0.8, opacity: 0.92 });
      const lanceGeo = s.fx.track(new THREE.ConeGeometry(0.06, 0.75, 6));
      const tmp = new THREE.Vector3();
      [0.14, 0.0, -0.14].forEach((dy, i) => {
        const from = s.p(0.86, 0.02 + dy * 0.6, 0.2);
        const to = s.p(2.3, 0.2 + dy * 2.2, 0.5);
        const lance = prop(s, lanceGeo, makeIce(), from);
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
      const shirt = rig(s, s.p(-0.299, 0.419, 0.121));
      const fabric = drape(s.ctx, s.tl, 39, 96, 0.849, 0.817, drawShirt, -0.624, 0.862);
      const hem = new THREE.Group();
      hem.add(fabric);
      shirt.add(hem);
      fabric.position.y = 0.394;
      const dest = s.p(s.fit(-1.429, -0.969), 1.191, 0.159);
      fly(s, shirt, { from: shirt.position.clone(), to: dest, t: 0.42, dur: 0.489, arc: 0.22, ease: 'power1.out' });
      popIn(s, hem, 0.42, 0.134, s.fit(1.026, 0.844), 'power2.out');
      hem.rotation.set(0.047, -0.897, -0.622);
      s.tl.to(hem.rotation, { z: 2.337, y: 0.452, x: -0.448, duration: 0.531, ease: 'power1.out' }, 0.423);
      sfx(s, 0.42, 'card_whoosh', 0.3, 1.7);
      s.drop(shirt, 0.851, 0.153);
    },
  },

  // Todoroki — half-cold, half-hot: a glacier of spikes rips across the left side, a flame wall roars up on the right, and steam where they meet.
  'shoto-todoroki': (s) => {
    const ice = solidMat(s, '#A6DBF2', { metal: 0.22, rough: 0.16, emissive: '#4C9DBF', emissiveIntensity: 0.55, opacity: 0.95 });
    const frost = solidMat(s, '#DEFCFF', { metal: 0.16, rough: 0.21, emissive: '#91C9E6', emissiveIntensity: 0.7 });
    const yaw = yawToCam(s);
    const holder = s.fx.add(new THREE.Group());
    const shard = parts(s, holder);
    const N = 7;
    for (let i = 0; i < N; i++) {
      const u = i / (N - 1);
      const h = 0.35 + u * 1.052 + 0.235 * Math.sin(i * 2.894);
      const r = 0.065 + u * 0.081;
      const sp = new THREE.Group();
      holder.add(sp);
      sp.position.copy(floorAt(s, -0.46 - u * s.fit(0.716, 0.584), 0.15 + (i % 2 ? 0.261 : -0.151), 0));
      sp.rotation.set((s.rng() - 0.5) * 0.365, yaw + s.rng() * 0.375, (0.25 + u * 0.394) * s.fit(1, 0.339), 'YXZ');
      shard.part(new THREE.CylinderGeometry(r * 0.66, r, h * 0.697, 6), ice, [0, h * 0.3485, 0], sp);
      shard.part(spikeGeo(r * 0.665, h * 0.311), frost, [0, h * 0.692, 0], sp);
      shard.rod('+#B9EFFF', [0, 0.038, r], [0, h * 0.673, r * 0.68], 0.009, 0.002, sp);
      const child = shard.part(spikeGeo(r * 0.491, h * 0.493), i % 2 ? frost : ice, [0, 0.048, 0.049], sp);
      child.rotation.set(0.312, -0.276, i % 2 ? 0.496 : -0.421);
      const t = i * 0.035;
      popIn(s, sp, t, 0.154, 1, 'back.out(1.38)');
      s.tl.to(sp.scale, { y: 0.26 + 0.075 * i, duration: 0.22, ease: 'power1.in' }, 0.59 + i * 0.016);
      if (i % 2 === 0) {
        s.at(i * 0.035 + 0.02, () => shards(s, sp.position, { color: ['#FFFFFF', '#BFE3F5'], count: 5, speed: [0.8, 2], cone: 0.8, size: [0.02, 0.04] }));
        s.at(t + 0.628, () => smoke(s, sp.localToWorld(new THREE.Vector3(0, h * 0.773, 0)), {
          color: ['#D6E4EB', '#EAF8FF'], count: 3, spread: 0.104, size: [0.12, 0.19], rise: [0.29, 0.58], opacity: [0.21, 0.31],
        }));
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
    const gemGeo = new THREE.OctahedronGeometry(0.041);
    const rubies: THREE.Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const a = Math.PI / 2 + ((i - 1) * TAU) / 6;
      const p = prop(s, tooth, gold, [Math.cos(a) * 0.2, 0.12, Math.sin(a) * 0.2], crown);
      p.rotation.y = -a;
      const stone = prop(s, gemGeo, gem, [Math.cos(a) * 0.215, 0.005, Math.sin(a) * 0.215], crown);
      stone.scale.set(1, i === 1 ? 1.842 : 1.276, 0.838);
      stone.rotation.y = Math.PI / 2 - a;
      rubies.push(stone);
    }
    crown.scale.setScalar(1.893);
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
        const start = rubies[1 - sd]!.getWorldPosition(new THREE.Vector3());
        glint(s, start, { color: '#FFD594', size: 0.176 });
        s.fx.bolt(start, floorAt(s, sd * 1.05, -0.31, 0.02), { color: '#BFEFFF', width: 0.019, duration: 0.25, jitter: 0.12, branches: 1, intensity: 1.8 });
        shards(s, floorAt(s, sd * 0.95, 0.35, 0.05), { color: ['#FFFFFF', '#7EC8E3'], count: 8, speed: [0.8, 2.2] });
      }
      s.fx.shake(0.12);
    });
    sfx(s, 0.38, 'vfx_lightning', 0.3, 1.5);
    s.drop(crown, 0.95, 0.2);
    // beat 2: Gunter
    const start = floorAt(s, s.fit(1.712, 1.267), 0.472, 0.202);
    const finish = floorAt(s, s.fit(-1.681, -1.343), 0.594, 0.202);
    const gun = rig(s, start);
    const body = new THREE.Group();
    gun.add(body);
    const p = parts(s, body);
    const tux = '#172032', snow = '#F9FCFF', amber = '#FFAC2D';
    p.ball(tux, [0.026, 0.016, 0], [0.287, 0.156, 0.142]);
    p.ball(snow, [-0.025, -0.053, 0.021], [0.257, 0.104, 0.134]);
    const neck = new THREE.Group();
    body.add(neck);
    neck.position.set(-0.219, 0.091, 0);
    p.ball(tux, [0, 0, 0], [0.172, 0.157, 0.148], neck);
    p.ball(snow, [-0.074, -0.024, 0.011], [0.123, 0.121, 0.145], neck);
    p.rod(amber, [-0.174, 0.002, 0.018], [-0.277, -0.019, 0.018], 0.04, 0.007, neck).scale.z = 1.36;
    const beak = p.rod('#DF7816', [-0.177, -0.029, 0.018], [-0.268, -0.036, 0.018], 0.025, 0.003, neck);
    for (const sign of [-1, 1]) {
      p.ball('#121621', [-0.11, 0.036, sign * 0.133], [0.034, 0.034, 0.017], neck);
      p.ball('#FFFFFF', [-0.123, 0.044, sign * 0.147], [0.011, 0.011, 0.005], neck);
      const paddle = new THREE.Group();
      body.add(paddle);
      paddle.position.set(-0.049, 0.063, sign * 0.129);
      p.ball(tux, [0.123, -0.046, sign * 0.021], [0.158, 0.059, 0.041], paddle).rotation.z = -0.358;
      const foot = new THREE.Group();
      foot.position.set(0.223, -0.044, sign * 0.068);
      body.add(foot);
      p.ball(amber, [0.075, 0, 0], [0.087, 0.031, 0.047], foot);
      for (let k = -1; k <= 1; k++)
        p.ball(amber, [0.141, 0, k * 0.033], [0.042, 0.025, 0.023], foot);
      const push = sign > 0 ? 0.433 : 0.5;
      foot.rotation.z = -0.481;
      s.tl.to(foot.rotation, { z: 0.618, duration: 0.069, repeat: 7, yoyo: true, ease: 'sine.inOut' }, push);
      s.tl.to(paddle.rotation, { y: -sign * 0.941, z: 0.396, duration: 0.127, repeat: 3, yoyo: true, ease: 'sine.inOut' }, push);
    }
    const shadow = prop(s, new THREE.CircleGeometry(0.198, 32), solidMat(s, '#0B1A2A', { opacity: 0.38, rough: 1 }), start);
    shadow.rotation.x = -Math.PI / 2;
    shadow.visible = false;
    shadow.scale.x = 2.09;
    s.at(0.458, () => { shadow.visible = true; });
    s.drop(shadow, 0.891, 0.068);
    const slide = { t: 0 };
    popIn(s, gun, 0.394, 0.11, s.fit(1.245, 1.091), 'power2.out');
    s.tl.to(slide, { t: 1, duration: 0.619, ease: 'sine.inOut', onUpdate() {
      const t = slide.t;
      gun.position.copy(start).lerp(finish, t);
      shadow.position.copy(gun.position).setY(s.disc.y + 0.012);
      body.rotation.y = 0.127 + 0.295 * Math.sin(Math.PI * t);
      body.rotation.z = -0.051 + 0.052 * Math.cos(5 * Math.PI * t);
    } }, 0.413);
    s.tl.to(neck.rotation, { z: -0.318, y: 0.431, duration: 0.113, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.518);
    s.tl.to(beak.rotation, { z: beak.rotation.z + 0.591, duration: 0.068, yoyo: true, repeat: 1 }, 0.559);
    s.tl.to(beak.position, { y: beak.position.y - 0.026, duration: 0.068, yoyo: true, repeat: 1 }, 0.559);
    const snowAt = new THREE.Vector3();
    for (let j = 0; j < 19; j++) s.at(0.449 + j * 0.029, () => {
      body.localToWorld(snowAt.set(0.24, -0.113, 0));
      shards(s, snowAt, { color: ['#FFFFFF', '#CFEFFF'], count: 2, dir: s.right, cone: 0.832, speed: [0.34, 0.912], size: [0.025, 0.054] });
    });
    word(s, 'WENK!', { t: 0.62, w: 0.75, at: s.p(s.fit(1.173, 0.641), s.fit(-0.39, -1.02), 0.37), fill: '#FFFFFF', stroke: '#1B1E26', skew: -0.1, hold: 0.32 });
    sfx(s, 0.62, 'ui_hover', 0.45, 1.4);
    s.drop(gun, 0.957, 0.093);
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
    const R = 0.158;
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
    const button = parts(s, ball);
    button.ring('#C22628', [0, 0, R * 1.128], R * 0.21, 0.005);
    const flash = button.ball('+#FF2643', [0, 0, R * 1.161], [0.026, 0.026, 0.008]);
    flash.visible = false;
    const x = s.fit(0.923, 0.766);
    const land = floorAt(s, x, 0.407, R);
    const start = s.p(s.fit(-0.967, -0.81), 0.118, 0.232);
    const glove = miniature(s, start);
    const grip = hand(s, glove.pivot, '#332C33', '#F6CCB9');
    grip.root.position.set(-0.03, -0.031, -0.133);
    grip.root.rotation.set(0.084, 0.284, 0.867);
    grip.root.scale.setScalar(1.206);
    glove.rod('#F0C1AB', [0.038, -0.219, 0], [0.097, -0.52, -0.121], 0.103, 0.113, grip.root);
    glove.rod('#AF2021', [0.012, -0.224, 0], [0.03, -0.296, -0.042], 0.104, 0.113, grip.root);
    glove.rod('#F2EEED', [0.097, -0.459, -0.087], [0.148, -0.693, -0.216], 0.159, 0.187, grip.root);
    const release = { u: 0 };
    grip.pose(0.581, 0.046, 0.835);
    glove.show(0, 0.267, 0.104);
    s.tl.to(release, { u: 1, duration: 0.109, ease: 'power1.inOut', onUpdate: () => grip.pose(0.581 - 0.559 * release.u, 0.046 + 0.139 * release.u, 0.835 - release.u * 0.751) }, 0.09);
    s.tl.to(grip.root.rotation, { z: -0.935, y: 1.121, duration: 0.167, ease: 'power2.inOut' }, 0.112);
    ball.rotation.order = 'YXZ';
    ball.rotation.y = yawToCam(s);
    fly(s, ball, { from: start, to: land, t: 0.146, dur: 0.254, arc: 0.916, ease: 'none',
      spin: [0, 0, -(s.ctx.sm.rig.calm ? TAU : 2 * TAU) / 0.254], trail: { color: '#FFDAD5', width: 0.019, length: 8 } });
    ball.visible = true;
    popIn(s, ball, 0, 0.104);
    sfx(s, 0.146, 'card_whoosh', 0.35, 1.3);
    s.tl.to(ball.position, { y: land.y + 0.105, duration: 0.051, ease: 'power1.out', repeat: 1, yoyo: true }, 0.401);
    s.tl.to(ball.rotation, { z: '+=0.465', duration: 0.047, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.463);
    s.tl.to(ball.rotation, { z: '-=0.367', duration: 0.048, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.562);
    for (const t of [0.459, 0.561]) {
      s.tl.set(flash, { visible: true }, t);
      s.tl.set(flash, { visible: false }, t + 0.062);
    }
    s.at(0.4, () => smoke(s, land, { color: ['#FFFFFF', '#E3EEF6'], count: 6, spread: 0.097, size: [0.08, 0.14], rise: [0.05, 0.2] }));
    sfx(s, 0.4, 'card_place', 0.35, 1.8);
    // ...pop!
    s.tl.to(hinge.rotation, { x: -1.15, duration: 0.08, ease: 'power3.out' }, 0.66);
    const top = land.clone().setY(land.y + 0.12);
    s.at(0.66, () => {
      s.fx.sphere(top, { color: '#FFFFFF', radius: 0.202, duration: 0.192, mode: 'energy', intensity: 2.056 });
      sparks(s, top, { color: ['#FFFFFF', '#FF6A6A'], count: 18, speed: [1.5, 3.5] });
      s.fx.light(top, { color: '#FF5A5A', intensity: 6.471, duration: 0.4, distance: 3 });
      s.fx.flash('#FFF4F0', 0.12, 0.2);
    });
    sfx(s, 0.66, 'rarity_rare', 0.4, 1.35);
    // The existing status artwork rises to the opposite side. The
    // charge itself jumps from the open hinge, with a delayed ear flick.
    const pikaAt = s.p(x, 0.129, 0.306);
    const mouse = miniature(s, top);
    mouse.carrier.scale.setScalar(s.fit(1.096, 0.977));
    const yellow = '#F6C638', blackTip = '#2B2531';
    mouse.ball(yellow, [0, -0.132, 0], [0.141, 0.168, 0.119]);
    mouse.ball(yellow, [0, 0.054, 0], [0.187, 0.151, 0.134]);
    const cheeks: THREE.Object3D[] = [];
    for (const d of [-1, 1]) {
      const ear = new THREE.Group();
      mouse.pivot.add(ear);
      ear.position.set(d * 0.106, 0.144, -0.01);
      mouse.ball(yellow, [0, 0.093, 0], [0.043, 0.121, 0.027], ear);
      mouse.rod(blackTip, [0, 0.146, 0], [0, 0.253, 0], 0.042, 0.006, ear);
      ear.rotation.z = d * -1.284;
      s.tl.to(ear.rotation, { z: -d * 0.414, duration: 0.127, ease: 'back.out(2.4)' }, 0.707 + d * 0.027);
      s.tl.to(ear.rotation, { z: -d * 0.791, duration: 0.059, repeat: 1, yoyo: true }, 0.833 + d * 0.017);
      const eye = mouse.ball(blackTip, [d * 0.077, 0.078, 0.121], [0.026, 0.029, 0.013]);
      mouse.ball('#FFFFED', [d * 0.077 - 0.007, 0.088, 0.134], [0.009, 0.009, 0.005]);
      s.tl.to(eye.scale, { y: 0.006, duration: 0.031, yoyo: true, repeat: 1 }, 0.929);
      cheeks.push(mouse.ball('#D83325', [d * 0.128, 0.014, 0.096], [0.041, 0.037, 0.016]));
      const foot = mouse.ball(yellow, [d * 0.106, -0.261, 0.072], [0.067, 0.036, 0.062]);
      const paw = mouse.ball(yellow, [d * 0.133, -0.102, 0.104], [0.042, 0.084, 0.041]);
      paw.rotation.z = d * 0.933;
      s.tl.to(paw.rotation, { z: -d * 1.092, duration: 0.161, ease: 'back.out(1.32)' }, 0.713);
      s.tl.to(foot.position, { y: -0.21, duration: 0.14, repeat: 1, yoyo: true }, 0.771);
      mouse.rod(blackTip, [0, 0.013, 0.132], [d * 0.019, 0.003, 0.133], 0.004);
      mouse.rod(blackTip, [d * 0.019, 0.003, 0.133], [d * 0.032, 0.014, 0.133], 0.004);
    }
    mouse.ball(blackTip, [0, 0.04, 0.134], [0.015, 0.008, 0.007]);
    const tail = new THREE.Group();
    mouse.pivot.add(tail);
    tail.position.set(0.102, -0.173, -0.083);
    mouse.cut(yellow, [0.126, 0.157, 0], [[0, 0], [0.09, 0.059], [0.054, 0.112], [0.152, 0.162],
      [0.113, 0.246], [0.251, 0.314], [0.283, 0.203], [0.212, 0.178], [0.237, 0.127], [0.106, 0.093], [0.15, 0.039]], 0.026, tail);
    s.tl.to(tail.rotation, { z: 0.461, duration: 0.115, repeat: 2, yoyo: true }, 0.706);
    mouse.show(0.677, 1.054, 0.127);
    s.tl.to(mouse.carrier.position, { x: pikaAt.x, y: pikaAt.y, z: pikaAt.z, duration: 0.163, ease: 'power1.out' }, 0.677);
    s.tl.to(mouse.carrier.position, { y: pikaAt.y - 0.324, duration: 0.25, ease: 'power1.in' }, 0.84);
    emblem(s, drawPika, { t: 0.677, w: s.fit(1.041, 0.849), at: s.p(s.fit(-0.982, -0.791), 0.162, 0.077), blend: 'alpha', pop: 0.142, hold: 0.277, ease: 'back.out(1.81)' });
    s.at(0.84, () => {
      const head = cheeks[0]!.getWorldPosition(new THREE.Vector3());
      for (const cheek of cheeks) glint(s, cheek.getWorldPosition(new THREE.Vector3()), { color: '#FFE94F', size: 0.161 });
      s.fx.bolt(s.p(1.25, 2.4, -0.2), head, { color: '#FFE14D', width: 0.027, duration: 0.248, jitter: 0.158, branches: 2, intensity: 2.337 });
      s.fx.bolt(head, s.p(-0.747, 0.814, -0.331), { color: '#FFF3A0', width: 0.021, duration: 0.201, jitter: 0.163, branches: 1, intensity: 2.171 });
      sparks(s, head, { color: ['#FFF3A0', '#FFFFFF'], count: 18, speed: [2, 5] });
      s.fx.light(head, { color: '#FFE14D', intensity: 2.715, duration: 0.35, distance: 3.5 });
      s.fx.shake(0.16);
    });
    sfx(s, 0.84, 'vfx_lightning', 0.4, 1.2);
    s.drop(ball, 1.02, 0.18);
  },
};

export default SET;
