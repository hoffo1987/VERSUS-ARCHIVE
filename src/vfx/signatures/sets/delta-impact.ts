import * as THREE from 'three/webgpu';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  flakes,
  glint,
  glow,
  glowMat,
  motes,
  ngonPts,
  poly,
  popIn,
  prop,
  shapeGeo,
  shards,
  smoke,
  solidMat,
  sparks,
  sprite,
  starPts,
  streaks,
  word,
} from '../kit';

/**
 * Signatures — set "delta-impact" (roster delta 2026-12-08; see ../kit.ts for the contract).
 *
 * The IMPACT archetype owns the meteor drop, the disc fissures, the dust ring and the seismic hop of the
 * table; these fire at its `sig` label (0.55: second touchdown, the slab rising to its hover) and add each
 * brawler's own weapon, technique or gag around the slab — never another generic crater or dust ring.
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

/** A stage plus an inner group free to rotate / scale in slab-plane axes (swings, recoils, sweeps). */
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

/** Upright group standing on the floor at `at` (world up), its local +z turned toward the camera. */
function upright(s: Sig, at: THREE.Vector3): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(at);
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  g.updateMatrixWorld(true);
  return g;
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

/** Rounded-rect path (call fill / stroke after). */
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

/** Draw in a `span`-wide design space centred on the canvas (y down), scaled to the canvas width. */
function unit(c: CanvasRenderingContext2D, w: number, h: number, fn: () => void, span = 256): void {
  c.save();
  c.translate(w / 2, h / 2);
  c.scale(w / span, w / span);
  fn();
  c.restore();
}

/* ── canvas drawings ────────────────────────────────────────────────────── */

/** A fist seen from the front (knuckles up), in the given skin / glove colours. */
function drawFist(fill: string, shade: string, edge: string, halo?: string): Draw {
  return (c, w, h) =>
    unit(c, w, h, () => {
      const body = (): void => {
        rrect(c, -66, -54, 132, 112, 28);
        c.fill();
      };
      c.fillStyle = fill;
      if (halo) glow(c, halo, 24, body);
      else body();
      c.fillStyle = shade;
      for (let i = 0; i < 4; i++) {
        c.beginPath();
        c.ellipse(-48 + i * 32, -36, 17, 15, 0, 0, TAU);
        c.fill();
      }
      c.strokeStyle = edge;
      c.lineWidth = 4;
      c.beginPath();
      for (let i = 1; i < 4; i++) {
        c.moveTo(-64 + i * 32, -42);
        c.lineTo(-64 + i * 32, 10);
      }
      c.stroke();
      c.fillStyle = shade;
      rrect(c, -60, 14, 96, 34, 16);
      c.fill();
      c.lineWidth = 5;
      rrect(c, -66, -54, 132, 112, 28);
      c.stroke();
    });
}

/** Index-style magic circle: double ring, hexagram, rune ticks. */
const drawMagicCircle: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#7FC4FF', 14, () => {
      c.strokeStyle = '#CFE8FF';
      c.lineWidth = 4;
      c.beginPath();
      c.arc(0, 0, 118, 0, TAU);
      c.stroke();
      c.lineWidth = 2;
      c.beginPath();
      c.arc(0, 0, 100, 0, TAU);
      c.arc(0, 0, 46, 0, TAU);
      c.stroke();
      poly(c, ngonPts(0, 0, 100, 3), { stroke: '#FFE7A0', lineWidth: 3 });
      poly(c, ngonPts(0, 0, 100, 3, Math.PI / 2), { stroke: '#FFE7A0', lineWidth: 3 });
      c.beginPath();
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU;
        const r1 = i % 2 ? 110 : 116;
        c.moveTo(Math.cos(a) * 102, Math.sin(a) * 102);
        c.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
      }
      c.stroke();
    });
  });

/** Roaring lion head (front), for Tsukasa's bare-handed kill. */
const drawLion: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    poly(c, starPts(0, 0, 124, 88, 18), { fill: '#6E4019' });
    poly(c, starPts(0, 4, 100, 78, 14, 0.2), { fill: '#8A5424' });
    c.fillStyle = '#C98A3E';
    c.beginPath();
    c.ellipse(0, 6, 62, 74, 0, 0, TAU);
    c.fill();
    c.fillStyle = '#E8C48A';
    c.beginPath();
    c.ellipse(0, 46, 38, 30, 0, 0, TAU);
    c.fill();
    c.fillStyle = '#4A0E0E';
    c.beginPath();
    c.ellipse(0, 62, 22, 16, 0, 0, TAU);
    c.fill();
    c.fillStyle = '#FFF6E0';
    for (const sx of [-1, 1]) poly(c, [[sx * 14, 50], [sx * 8, 50], [sx * 11, 64]], { fill: '#FFF6E0' });
    poly(c, [[-14, 24], [14, 24], [0, 40]], { fill: '#2A1A10' });
    for (const sx of [-1, 1]) {
      c.fillStyle = '#FFE27A';
      c.beginPath();
      c.ellipse(sx * 25, -10, 11, 6, sx * 0.35, 0, TAU);
      c.fill();
      c.fillStyle = '#140A04';
      c.beginPath();
      c.arc(sx * 25, -10, 3.5, 0, TAU);
      c.fill();
      c.strokeStyle = '#3A2414';
      c.lineWidth = 5;
      c.beginPath();
      c.moveTo(sx * 10, -26);
      c.lineTo(sx * 38, -22);
      c.stroke();
    }
  });

/* ── signatures ─────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Kamijou Touma — a spell circle hurtles at him and his right hand meets it: Imagine Breaker shatters magic like glass. Fukou da...
  'kamijou-touma': (s) => {
    const mc = sprite(s, { draw: drawMagicCircle, w: 1.0, px: 512, at: s.p(-1.5, 0.45, 0.1), blend: 'add', opacity: 0 });
    s.tl.to(mc.mat, { opacity: 0.95, duration: 0.1 }, 0);
    const hit = s.p(-0.62, 0.3, 0.28);
    s.tl.to(mc.obj.position, { x: hit.x, y: hit.y, z: hit.z, duration: 0.3, ease: 'power2.in' }, 0);
    s.tl.to(mc.mesh.rotation, { z: 2.6, duration: 0.32, ease: 'none' }, 0);
    const fist = sprite(s, { draw: drawFist('#F1CDAA', '#D9A884', '#5A3A28', '#FFFFFF'), w: 0.56, at: s.p(0.4, 0.15, 0.32), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.2);
    s.tl.to(fist.obj.position, { x: hit.x + s.right.x * 0.12, y: hit.y + s.right.y * 0.12, z: hit.z + s.right.z * 0.12, duration: 0.1, ease: 'power3.in' }, 0.2);
    s.at(0.3, () => {
      streaks(s, s.p(0.2, 0.25, 0.32), dir(s, -1, 0.05), { count: 10, color: ['#FFFFFF', s.c.light], spread: [0.15, 0.08, 0.04] });
      s.fx.sphere(hit, { color: '#EAF6FF', radius: 0.22, duration: 0.18, mode: 'energy', intensity: 3 });
      shards(s, hit, { count: 34, color: ['#9FD4FF', '#FFE7A0', '#FFFFFF'], speed: [1.5, 4.2], size: [0.04, 0.09] });
      glint(s, hit, { size: 0.55 });
      s.fx.hitStop(0.04);
      s.fx.shake(0.14);
      s.fx.light(hit, { color: '#BFE2FF', intensity: 14, duration: 0.35 });
      s.fx.sfx('mythic_glass', { volume: 0.45, rate: 1.2 });
    });
    s.tl.set(mc.mat, { opacity: 0 }, 0.3);
    s.drop(mc.obj, 0.32, 0.02);
    s.drop(fist.obj, 0.55, 0.15);
    word(s, '不幸だ…', { t: 0.55, font: 'cjk', weight: 900, fill: '#F4F1EA', stroke: '#22252E', w: 1.1, where: 'below', hold: 0.4 });
    s.at(0.55, () => s.fx.sfx('ui_denied', { volume: 0.3, rate: 0.85 }));
  },

  // Reiner Braun — the Armored Titan's hardened plates slam onto the slab's flanks, crystallise with a glint, then vent titan steam.
  'reiner-braun': (s) => {
    const armor = solidMat(s, '#D8C08A', { metal: 0.6, rough: 0.32, emissive: '#5B3A2E', emissiveIntensity: 0.25 });
    const plateGeo = shapeGeo([[-0.13, 0.24], [0.13, 0.2], [0.16, -0.18], [0, -0.28], [-0.16, -0.18]], 0.05, 0.012);
    const spots: readonly (readonly [number, number, number])[] = [[-0.66, 0.42, -0.25], [0.66, 0.42, 0.25], [-0.68, -0.22, 0.12], [0.68, -0.22, -0.12]];
    const st = stage(s, 0, 0, 0.14);
    spots.forEach(([x, y, rz], i) => {
      const p = prop(s, plateGeo, armor, [x + Math.sign(x) * 1.1, y, 0], st);
      p.rotation.z = rz;
      const t = i * 0.06;
      s.tl.to(p.position, { x, duration: 0.12, ease: 'power3.in' }, t);
      s.at(t + 0.12, () => {
        const at = s.p(x, y, 0.16);
        sparks(s, at, { count: 8, color: ['#FFF1C8', '#D2B270'], speed: [1.5, 3.5] });
        if (i === 1) s.fx.shake(0.12);
      });
    });
    s.at(0.14, () => s.fx.sfx('clash_hit', { volume: 0.35, rate: 0.8 }));
    s.at(0.42, () => {
      for (const [x, y] of spots) glint(s, s.p(x + 0.05, y + 0.12, 0.2), { color: '#FFF6D8', size: 0.24 });
      s.fx.light(s.p(0, 0.1, 0.5), { color: '#FFE2A0', intensity: 10, duration: 0.35 });
      s.fx.sfx('rarity_rare', { volume: 0.25, rate: 0.9 });
    });
    s.at(0.52, () => {
      for (const [x, y] of spots) smoke(s, s.p(x, y - 0.1, 0.12), { count: 4, color: ['#F4EFE6', '#E0D8CC'], size: [0.15, 0.28], rise: [0.6, 1.4], opacity: [0.2, 0.32], life: [0.6, 1.0] });
    });
    s.drop(st, 0.95, 0.2);
  },

  // Jack Hanma — a jab of the syringe, then the jaw that tasted Pickle: two rows of teeth CHOMP on the slab's corner.
  'jack-hanma': (s) => {
    const { root, arm } = pivot(s, 0.86, 0.3, 0.22);
    arm.rotation.z = 0.9;
    const glass = solidMat(s, '#DDEFF4', { metal: 0.1, rough: 0.1, opacity: 0.55 });
    const steel = solidMat(s, '#C9CED4', { metal: 0.9, rough: 0.25 });
    prop(s, new THREE.CylinderGeometry(0.045, 0.045, 0.3, 14), glass, [0, 0, 0], arm);
    const juice = prop(s, new THREE.CylinderGeometry(0.036, 0.036, 0.26, 12), glowMat(s, '#7CFF6B', { intensity: 2.2 }).material, [0, -0.01, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.004, 0.004, 0.16, 6), steel, [0, -0.23, 0], arm);
    const plunger = prop(s, new THREE.CylinderGeometry(0.05, 0.05, 0.02, 14), steel, [0, 0.2, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.008, 0.008, 0.12, 6), steel, [0, 0.06, 0], plunger);
    popIn(s, root, 0, 0.12, 1.7);
    s.tl.to(plunger.position, { y: 0.06, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.tl.to(juice.scale, { y: 0.05, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.tl.to(juice.position, { y: -0.13, duration: 0.2, ease: 'power2.in' }, 0.1);
    s.at(0.1, () => s.fx.sfx('ui_click', { volume: 0.35, rate: 0.7 }));
    s.drop(root, 0.34, 0.1);

    const tooth = new THREE.ConeGeometry(0.055, 0.2, 6);
    const enamel = solidMat(s, '#F5F0E6', { metal: 0.05, rough: 0.35 });
    const corner = s.p(0.45, 0.72, 0.2);
    const jaws = [1, -1].map((sy) => {
      const j = stage(s, 0.45, 0.72 + sy * 0.6, 0.2);
      for (let i = 0; i < 7; i++) {
        const big = i === 1 || i === 5;
        const t = prop(s, tooth, enamel, [(i - 3) * 0.105, 0, 0], j);
        t.rotation.z = sy > 0 ? Math.PI : 0;
        t.scale.set(1, big ? 1.5 : 1, 1);
      }
      popIn(s, j, 0.3, 0.08, 1, 'power2.out');
      const shut = s.p(0.45, 0.72 + sy * 0.1, 0.2);
      s.tl.to(j.position, { x: shut.x, y: shut.y, z: shut.z, duration: 0.09, ease: 'power4.in' }, 0.36);
      const open = s.p(0.45, 0.72 + sy * 0.3, 0.2);
      s.tl.to(j.position, { x: open.x, y: open.y, z: open.z, duration: 0.2, ease: 'power2.out' }, 0.55);
      return j;
    });
    s.at(0.45, () => {
      shards(s, corner, { count: 22, color: ['#3A3A40', '#D4A93A', '#FFFFFF'], speed: [1.5, 3.8], size: [0.03, 0.07] });
      sparks(s, corner, { count: 12, color: ['#FFF4E0', '#D4A93A'] });
      s.fx.shake(0.2);
      s.fx.hitStop(0.05);
      s.fx.light(corner, { color: '#FFE0A0', intensity: 12, duration: 0.3 });
      s.fx.sfx('clash_crack', { volume: 0.5, rate: 0.85 });
    });
    for (const j of jaws) s.drop(j, 0.8, 0.2);
  },

  // Roberta — the Lovelace maid's umbrella swings up and booms three shotgun blasts; red shells spin out, her round glasses glint.
  roberta: (s) => {
    const { root, arm } = pivot(s, -0.98, -0.05, 0.3);
    arm.rotation.z = Math.PI / 2 + 0.35;
    const cloth = solidMat(s, '#2A2A33', { metal: 0.3, rough: 0.4, emissive: '#4A4A5C', emissiveIntensity: 0.5 });
    const wood = solidMat(s, '#5A3A22', { metal: 0.1, rough: 0.5 });
    prop(s, new THREE.ConeGeometry(0.07, 0.55, 8), cloth, [0, 0.3, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.012, 0.012, 0.18, 8), solidMat(s, '#9EA3AA', { metal: 0.9, rough: 0.2 }), [0, 0.66, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.014, 0.014, 0.2, 8), wood, [0, -0.06, 0], arm);
    const crook = prop(s, new THREE.TorusGeometry(0.05, 0.014, 6, 12, Math.PI), wood, [0.05, -0.16, 0], arm);
    crook.rotation.z = Math.PI;
    const tip = new THREE.Object3D();
    tip.position.set(0, 0.76, 0);
    arm.add(tip);
    popIn(s, root, 0, 0.14, 1.5);
    [0.14, 0.3, 0.46].forEach((t, i) => {
      s.at(t, () => {
        const p = worldOf(tip);
        const d = worldOf(tip).sub(worldOf(root)).normalize();
        s.fx.sphere(p, { color: '#FFC870', radius: 0.18, duration: 0.12, mode: 'energy', intensity: 3.5 });
        sparks(s, p, { count: 16, color: ['#FFE6B0', '#FFB347'], dir: d, cone: 0.35, speed: [4, 8] });
        smoke(s, p, { count: 3, color: ['#6E6A66', '#4A4743'], size: [0.12, 0.2], opacity: [0.2, 0.32], life: [0.4, 0.7] });
        flakes(s, worldOf(root), { count: 2, shape: 'square', color: ['#B3261E', '#D4A93A'], size: [0.03, 0.045], speed: [1.5, 2.5], dir: s.up, cone: 0.4, gravity: 6, spread: 0.02, life: [0.5, 0.8] });
        s.fx.light(p, { color: '#FFB347', intensity: 10, duration: 0.18 });
        s.fx.shake(0.08 + i * 0.03);
      });
      s.tl.to(arm.position, { x: 0.05, y: -0.04, duration: 0.04, yoyo: true, repeat: 1, ease: 'power2.out' }, t);
    });
    s.at(0.14, () => s.fx.sfx('mythic_explosion', { volume: 0.32, rate: 1.7 }));
    s.at(0.46, () => s.fx.sfx('clash_hit', { volume: 0.3, rate: 1.5 }));
    s.at(0.68, () => {
      for (const sx of [-1, 1]) glint(s, s.p(sx * 0.12, 0.5, 0.25), { color: '#FFFFFF', size: 0.22 });
    });
    s.drop(root, 0.9, 0.2);
  },

  // Tsukasa Shishio — a lion lunges from the dark; the strongest primate meets it bare-handed and it bursts into dust. 霊長類最強.
  'tsukasa-shishio': (s) => {
    const lion = sprite(s, { draw: drawLion, w: 0.95, px: 512, at: s.p(1.6, 0.15, -0.15), blend: 'alpha', opacity: 0 });
    s.tl.to(lion.mat, { opacity: 1, duration: 0.1 }, 0);
    const lunge = s.p(0.78, 0.3, 0.05);
    s.tl.to(lion.obj.position, { x: lunge.x, y: lunge.y, z: lunge.z, duration: 0.24, ease: 'power2.in' }, 0);
    s.tl.to(lion.mesh.rotation, { z: 0.25, duration: 0.24, ease: 'power1.in' }, 0);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.3, rate: 0.6 }));
    const fist = sprite(s, { draw: drawFist('#E9C29A', '#C99B74', '#3B2A20'), w: 0.52, at: s.p(0.1, 0.2, 0.3), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.16);
    const f1 = s.p(0.6, 0.28, 0.25);
    s.tl.to(fist.obj.position, { x: f1.x, y: f1.y, z: f1.z, duration: 0.08, ease: 'power3.in' }, 0.16);
    s.at(0.24, () => {
      s.fx.sphere(lunge, { color: '#FFE6B0', radius: 0.25, duration: 0.18, mode: 'energy', intensity: 2.6 });
      flakes(s, lunge, { count: 40, shape: 'square', color: ['#C98A3E', '#8A5424', '#E8C48A', '#9E978C'], speed: [1, 3.2], cone: Math.PI, gravity: 2.4, spread: 0.3, size: [0.03, 0.06], life: [0.5, 1.0] });
      streaks(s, lunge, dir(s, 1, 0.1), { count: 12, color: ['#FFF4E0', '#C9A267'], spread: [0.1, 0.3, 0.1] });
      s.fx.shake(0.2);
      s.fx.hitStop(0.05);
      s.fx.light(lunge, { color: '#FFD9A0', intensity: 14, duration: 0.35 });
      s.fx.sfx('mythic_punch', { volume: 0.42, rate: 1.05 });
    });
    s.tl.to(lion.mat, { opacity: 0, duration: 0.08 }, 0.24);
    s.tl.to(lion.obj.scale, { x: 1.4, y: 1.4, z: 1.4, duration: 0.1 }, 0.24);
    s.drop(lion.obj, 0.34, 0.02);
    s.drop(fist.obj, 0.5, 0.15);
    word(s, '霊長類最強', { t: 0.42, font: 'cjk', weight: 900, fill: '#F2E4C8', stroke: '#3B2A20', w: 1.3, where: 'above', hold: 0.42 });
  },

  // Piccolo — the weighted cape and turban hit the floor like boulders (the pedestal shudders), then Makankosappo: a drilling beam wrapped in a spiral.
  piccolo: (s) => {
    const F = ground(s, -0.82, 0.32, 0);
    const g = upright(s, F);
    const white = solidMat(s, '#F2F0EA', { metal: 0, rough: 0.7 });
    const cape = new THREE.Group();
    g.add(cape);
    const capeGeo = new THREE.PlaneGeometry(0.46, 0.62, 4, 6);
    const pos = capeGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin((pos.getX(i) / 0.46) * Math.PI * 3) * 0.025);
    capeGeo.computeVertexNormals();
    prop(s, capeGeo, white, [0, 0.31, 0], cape);
    const pad = solidMat(s, '#D8D4CA', { metal: 0.1, rough: 0.5 });
    for (const sx of [-1, 1]) prop(s, new THREE.BoxGeometry(0.14, 0.05, 0.12), pad, [sx * 0.16, 0.62, 0], cape);
    const turban = prop(s, new THREE.CylinderGeometry(0.1, 0.11, 0.1, 16), white, [0.32, 0.05, 0.05], g);
    prop(s, new THREE.CylinderGeometry(0.035, 0.035, 0.04, 10), solidMat(s, '#5E2C8C', { metal: 0.2, rough: 0.4 }), [0, 0.02, 0.105], turban).rotation.x = Math.PI / 2;
    cape.position.y = 0.9;
    turban.position.y = 1.1;
    popIn(s, g, 0, 0.08, 1.3, 'power1.out');
    s.tl.to(cape.position, { y: 0.0, duration: 0.18, ease: 'power3.in' }, 0);
    s.tl.to(cape.rotation, { x: -Math.PI / 2, duration: 0.18, ease: 'power3.in' }, 0);
    s.tl.to(turban.position, { y: 0.05, duration: 0.2, ease: 'power3.in' }, 0.04);
    s.at(0.19, () => {
      smoke(s, F, { count: 10, color: ['#B8B0A2', '#8C877F'], spread: 0.3, size: [0.18, 0.32], rise: [0.2, 0.6], opacity: [0.25, 0.4] });
      s.fx.crack(V(F.x, s.disc.y + 0.004, F.z), { color: '#C9F0A0', radius: 0.42, duration: 0.6, intensity: 1.2 });
      s.fx.shake(0.22);
      s.fx.shock(F, { strength: 0.02, radius: 0.4, duration: 0.35 });
      s.fx.sfx('card_place', { volume: 0.55, rate: 0.55 });
    });
    s.drop(g, 1.05, 0.2);

    const A = s.p(0.48, 0.55, 0.3);
    const B = s.p(3.0, 1.6, -0.6);
    const ax = B.clone().sub(A);
    const len = ax.length();
    ax.normalize();
    const u = V().crossVectors(ax, s.toCam).normalize();
    const w2 = V().crossVectors(ax, u).normalize();
    s.at(0.4, () => {
      glint(s, A, { color: '#FFF6C0', size: 0.3 });
      s.fx.sphere(A, { color: '#FFE97A', radius: 0.08, duration: 0.25, mode: 'energy', intensity: 4, grow: 0.06 });
    });
    s.at(0.5, () => {
      s.fx.beam(A, B, { color: '#FFF2A8', width: 0.035, duration: 0.42, attack: 0.03, intensity: 5 });
      s.fx.light(A, { color: '#FFE97A', intensity: 14, duration: 0.4 });
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.35 });
    });
    const coil = prop(s, new THREE.SphereGeometry(0.02, 6, 4), glowMat(s, '#E9C8FF', { intensity: 3 }).material, A);
    coil.visible = false;
    const st = { u: 0 };
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.5, () => {
      coil.visible = true;
      stop = s.fx.trail(coil, { color: '#C99BFF', width: 0.035, length: 40, intensity: 2.4 });
    });
    s.tl.to(
      st,
      {
        u: 1,
        duration: 0.32,
        ease: 'power1.in',
        onUpdate: () => {
          const a = st.u * TAU * 7;
          coil.position.copy(A).addScaledVector(ax, st.u * len * 0.8).addScaledVector(u, Math.cos(a) * 0.09).addScaledVector(w2, Math.sin(a) * 0.09);
        },
      },
      0.5,
    );
    s.at(0.84, () => stop?.(0.2));
    s.drop(coil, 0.86, 0.05);
  },

  // Raoh — Kokuoh's hooves crack the floor twice, the King's fist rises behind him into a shaft of heaven's light: 我が生涯に一片の悔い無し.
  raoh: (s) => {
    [0, 0.15].forEach((t, i) => {
      const at = ground(s, i ? 0.55 : -0.55, 0.36, 0.004);
      s.at(t, () => {
        s.fx.crack(at, { color: '#E8B85A', radius: 0.3, duration: 0.6, intensity: 1.4, scale: 3 });
        smoke(s, at, { count: 6, color: ['#6A5F52', '#4A4339'], size: [0.15, 0.28], opacity: [0.25, 0.4], rise: [0.2, 0.6] });
        shards(s, at, { count: 8, color: ['#5A5248', '#8A7F70'], speed: [1, 2.5], size: [0.02, 0.05] });
        s.fx.shake(0.13);
      });
    });
    s.at(0, () => s.fx.sfx('mythic_rumble', { volume: 0.4, rate: 0.75 }));

    const fist = sprite(s, { draw: drawFist('#C9A24A', '#9E7C30', '#1F1C24', '#FFE3A0'), w: 1.25, px: 512, at: s.p(0, -0.2, -0.4), blend: 'alpha', opacity: 0 });
    const top = s.p(0, 1.4, -0.4);
    s.tl.to(fist.mat, { opacity: 0.95, duration: 0.15 }, 0.28);
    s.tl.to(fist.obj.position, { x: top.x, y: top.y, z: top.z, duration: 0.34, ease: 'power3.out' }, 0.28);
    s.at(0.36, () => streaks(s, s.p(0, 0.4, -0.4), s.up, { count: 14, color: ['#FFE3A0', '#FFFFFF'], spread: [0.3, 0.4, 0.05] }));
    s.at(0.62, () => {
      s.fx.pillar(ground(s, 0, -0.75, 0.0), { color: '#FFE3A0', radius: 0.42, height: 7, duration: 0.6, intensity: 2.4, swirl: 0.2 });
      glint(s, top, { color: '#FFF6D8', size: 0.6 });
      s.fx.flash('#FFF0C8', 0.18, 0.3);
      s.fx.light(top, { color: '#FFE3A0', intensity: 20, duration: 0.55, distance: 5 });
      motes(s, top, { color: ['#FFF6D8', '#FFE3A0'], count: 24, spread: [0.5, 1.2, 0.2], speed: [0.2, 0.8] });
      s.fx.sfx('mythic_star', { volume: 0.35, rate: 0.8 });
    });
    s.drop(fist.obj, 1.05, 0.22);
    word(s, '我が生涯に一片の悔い無し', { t: 0.68, font: 'cjk', weight: 900, fill: '#F5E6C0', stroke: '#1F1C24', halo: '#C9A24A', w: 2.0, aspect: 0.14, where: 'below', hold: 0.38 });
  },

  // Kagura — the Yato's lavender parasol pops open and spins, then rattles off a machine-gun burst from its tip.
  kagura: (s) => {
    const { root, arm } = pivot(s, -0.82, 0.38, 0.25);
    arm.rotation.z = Math.PI / 2 - 0.45;
    const canopy = new THREE.Group();
    arm.add(canopy);
    const lav = solidMat(s, '#B79BDA', { metal: 0.05, rough: 0.55, emissive: '#7E57C2', emissiveIntensity: 0.2 });
    const cg = new THREE.ConeGeometry(0.4, 0.16, 8, 1, true);
    prop(s, cg, lav, [0, 0.1, 0], canopy);
    const rib = solidMat(s, '#E8E0F2', { metal: 0.3, rough: 0.4 });
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) / 8) * TAU;
      const r = prop(s, new THREE.BoxGeometry(0.006, 0.006, 0.42), rib, [Math.cos(a) * 0.2, 0.1, Math.sin(a) * 0.2], canopy);
      r.rotation.y = -a + Math.PI / 2;
      r.rotation.x = 0.38;
    }
    const steel = solidMat(s, '#3A3A40', { metal: 0.9, rough: 0.3 });
    prop(s, new THREE.CylinderGeometry(0.012, 0.012, 0.7, 8), steel, [0, -0.05, 0], arm);
    prop(s, new THREE.CylinderGeometry(0.02, 0.016, 0.1, 8), steel, [0, 0.25, 0], arm);
    const tip = new THREE.Object3D();
    tip.position.set(0, 0.3, 0);
    arm.add(tip);
    root.rotateY(0.85);
    canopy.scale.set(0.15, 1, 0.15);
    popIn(s, root, 0, 0.1, 1.35);
    s.tl.to(canopy.scale, { x: 1, z: 1, duration: 0.14, ease: 'back.out(2)' }, 0.04);
    s.tl.to(canopy.rotation, { y: 5, duration: 0.8, ease: 'power1.out' }, 0.04);
    for (let i = 0; i < 7; i++) {
      const t = 0.22 + i * 0.05;
      s.at(t, () => {
        const p = worldOf(tip);
        const d = p.clone().sub(worldOf(root)).normalize();
        s.fx.burst({ count: 1, at: p, velocity: { dir: d, cone: 0.06, speed: 14 }, life: 0.12, size: 0.022, color: '#FFE6A0', shape: 'spark', stretch: 0.12, drag: 0, gravity: 0, intensity: 3 });
        sparks(s, p, { count: 4, color: ['#FFF4D0', '#FFB347'], dir: d, cone: 0.5, speed: [2, 4], size: [0.012, 0.024] });
        if (i % 2 === 0) s.fx.light(p, { color: '#FFC870', intensity: 6, duration: 0.08 });
      });
      s.tl.to(arm.position, { x: 0.025, duration: 0.025, yoyo: true, repeat: 1 }, t);
    }
    s.at(0.22, () => {
      s.fx.shake(0.1);
      s.fx.sfx('clash_hit', { volume: 0.25, rate: 2.3 });
    });
    s.at(0.4, () => s.fx.sfx('clash_hit', { volume: 0.22, rate: 2.5 }));
    s.drop(root, 0.85, 0.2);
  },

  // Leorio Paradinight — punches into a Nen warp at his side and the fist bursts out of a second hole up by Ging's face: a stolen hit.
  'leorio-paradinight': (s) => {
    const ring = glowMat(s, '#E6C887', { intensity: 2.6 });
    const holes = [s.p(-0.9, -0.2, 0.2), s.p(0.62, 0.95, 0.32)].map((at) => {
      const g = stage(s);
      g.position.copy(at);
      const r = prop(s, new THREE.TorusGeometry(0.24, 0.024, 8, 32), ring.material, undefined, g);
      prop(s, new THREE.CircleGeometry(0.23, 28), solidMat(s, '#0E1220', { metal: 0, rough: 1, opacity: 0.85 }), [0, 0, -0.005], g);
      r.scale.setScalar(1);
      return g;
    });
    popIn(s, holes[0]!, 0, 0.12);
    popIn(s, holes[1]!, 0.12, 0.12);
    s.at(0, () => s.fx.sfx('mythic_portal', { volume: 0.3, rate: 1.5 }));
    const fist = sprite(s, { draw: drawFist('#F0C9A2', '#CFA27C', '#1F2A44'), w: 0.5, at: s.p(-1.6, -0.2, 0.22), blend: 'alpha', opacity: 0 });
    s.tl.set(fist.mat, { opacity: 1 }, 0.08);
    const in1 = holes[0]!.position;
    s.tl.to(fist.obj.position, { x: in1.x, y: in1.y, z: in1.z, duration: 0.14, ease: 'power2.in' }, 0.08);
    s.tl.to(fist.obj.scale, { x: 0.2, y: 0.2, z: 0.2, duration: 0.05 }, 0.2);
    const out0 = holes[1]!.position;
    const out1 = s.p(1.02, 1.12, 0.34);
    s.at(0.3, () => fist.obj.position.copy(out0));
    s.tl.to(fist.obj.scale, { x: 1.25, y: 1.25, z: 1.25, duration: 0.06 }, 0.3);
    s.tl.to(fist.obj.position, { x: out1.x, y: out1.y, z: out1.z, duration: 0.08, ease: 'power3.out' }, 0.3);
    s.at(0.36, () => {
      sparks(s, out1, { count: 18, color: ['#FFF4E0', '#E6C887'], speed: [2, 5] });
      glint(s, out1, { size: 0.42 });
      streaks(s, out0, dir(s, 1, 0.45), { count: 8, color: ['#FFFFFF', '#E6C887'], spread: 0.08 });
      s.fx.shake(0.14);
      s.fx.light(out1, { color: '#FFE6B0', intensity: 10, duration: 0.3 });
      s.fx.sfx('mythic_punch', { volume: 0.38, rate: 1.3 });
    });
    s.drop(fist.obj, 0.62, 0.15);
    for (const h of holes) {
      s.tl.to(h.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.16, ease: 'back.in(2)' }, 0.6);
      s.drop(h, 0.78, 0.05);
    }
  },
};

export default SET;
