import * as THREE from 'three/webgpu';
import {
  type Draw,
  type Sig,
  type SignatureSet,
  canvasTex,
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
  solidMat,
  sparks,
  sprite,
  spriteMat,
  starShape,
  text,
  word,
} from '../kit';

/**
 * Signatures — set "delta-cosmic" (roster delta 2026-12-08; see ../kit.ts for the contract).
 *
 * COSMIC fires `sig` right after its ARRIVAL (0.76: a star is born under the slab, a nebula blooms behind it,
 * then a star chart and a shooting star). So none of these add star charts, shooting stars or nebulae: each brings
 * the character's own object, power or gag around the slab.
 */

const TAU = Math.PI * 2;
const V = (x = 0, y = 0, z = 0): THREE.Vector3 => new THREE.Vector3(x, y, z);

/* ── local helpers ──────────────────────────────────────────────────────── */

/** Camera-facing group at a slab-plane point (local x = screen right, y = screen up, z = toward the camera). */
function rig(s: Sig, x = 0, y = 0, z = 0): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  s.p(x, y, z, g.position);
  g.quaternion.copy(s.fx.camera.quaternion);
  return g;
}

/** Upright group standing at `at` (world up), its local +z turned toward the camera on the horizontal plane. */
function upright(s: Sig, at: THREE.Vector3): THREE.Group {
  const g = s.fx.add(new THREE.Group());
  g.position.copy(at);
  g.rotation.y = Math.atan2(s.toCam.x, s.toCam.z);
  g.updateMatrixWorld(true);
  return g;
}

/** Point on the pedestal top: x along the screen's right, z toward the camera (both flattened), lifted by `lift`. */
function floorAt(s: Sig, x: number, z: number, lift = 0.01): THREE.Vector3 {
  const r = s.right.clone().setY(0).normalize();
  const f = s.toCam.clone().setY(0).normalize();
  return s.disc.clone().addScaledVector(r, x).addScaledVector(f, z).setY(s.disc.y + lift);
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

/** AT Field: concentric orange octagons. */
const drawATField: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#FF9A2E', 18, () => {
      for (const [r, a, lw] of [[120, 0.95, 6], [96, 0.7, 4], [72, 0.5, 3], [48, 0.35, 2]] as const) {
        poly(c, ngonPts(0, 0, r, 8, Math.PI / 8), { stroke: `rgba(255,170,70,${a})`, lineWidth: lw });
      }
    });
  });

/** Infinity sign (Merlin's Infinity). */
const drawInfinity: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#D9B44A', 20, () => {
      c.strokeStyle = '#F5DC8A';
      c.lineWidth = 16;
      c.beginPath();
      for (let i = 0; i <= 64; i++) {
        const t = (i / 64) * TAU;
        const d = 1 + Math.sin(t) ** 2;
        const x = (100 * Math.cos(t)) / d;
        const y = (100 * Math.sin(t) * Math.cos(t)) / d;
        if (i) c.lineTo(x, y);
        else c.moveTo(x, y);
      }
      c.stroke();
    });
  });

/** Ranni's dark moon: pale blue disc, cold halo, faint maria. */
const drawDarkMoon: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#8FB0FF', 40, () => {
      const g = c.createRadialGradient(-20, -24, 10, 0, 0, 104);
      g.addColorStop(0, '#E6EEFF');
      g.addColorStop(0.7, '#9FB4EE');
      g.addColorStop(1, '#5A6FB8');
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, 104, 0, TAU);
      c.fill();
    });
    c.fillStyle = 'rgba(70,90,160,0.35)';
    for (const [x, y, r] of [[-30, 20, 26], [28, -30, 18], [40, 34, 14], [-50, -36, 12]] as const) {
      c.beginPath();
      c.arc(x, y, r, 0, TAU);
      c.fill();
    }
    c.strokeStyle = 'rgba(220,235,255,0.6)';
    c.lineWidth = 3;
    c.beginPath();
    c.arc(0, 0, 118, 0, TAU);
    c.stroke();
  });

/** "Awesome Mix Vol. 1" cassette label. */
const drawMixLabel: Draw = (c, w, h) => {
  c.fillStyle = '#F2E6C8';
  c.fillRect(0, 0, w, h);
  c.fillStyle = '#F2A33A';
  c.fillRect(0, h * 0.62, w, h * 0.38);
  text(c, 'AWESOME MIX', { x: w / 2, y: h * 0.2, size: h * 0.17, font: 'display', weight: 700, fill: '#2A1A10' });
  text(c, 'VOL. 1', { x: w / 2, y: h * 0.4, size: h * 0.14, font: 'display', weight: 700, fill: '#8C2F1F' });
  c.fillStyle = '#2A2A2E';
  for (const x of [0.32, 0.68]) {
    c.beginPath();
    c.arc(w * x, h * 0.78, h * 0.12, 0, TAU);
    c.fill();
  }
};

/** Music note. */
const drawNote: Draw = (c, w, h) => text(c, '♫', { x: w / 2, y: h / 2, size: h * 0.9, font: 'serif', weight: 700, fill: '#FFFFFF' });

/** Ankh of Nabu in gold. */
const drawAnkh: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#F2B705', 26, () => {
      c.strokeStyle = '#FFD84A';
      c.lineWidth = 26;
      c.beginPath();
      c.ellipse(0, -64, 34, 46, 0, 0, TAU);
      c.stroke();
      c.fillStyle = '#FFD84A';
      c.fillRect(-13, -20, 26, 140);
      c.fillRect(-72, -12, 144, 26);
    });
  });

/** Nabu's floor sigil: gold ring with Order glyphs. */
const drawOrderSigil: Draw = (c, w, h) =>
  unit(c, w, h, () => {
    glow(c, '#F2B705', 14, () => {
      c.strokeStyle = '#FFD84A';
      c.lineWidth = 4;
      c.beginPath();
      c.arc(0, 0, 120, 0, TAU);
      c.arc(0, 0, 96, 0, TAU);
      c.stroke();
      poly(c, ngonPts(0, 0, 96, 4), { stroke: '#7FA8FF', lineWidth: 3 });
      poly(c, ngonPts(0, 0, 96, 4, 0), { stroke: '#7FA8FF', lineWidth: 3 });
      const glyphs = '𓂀𓋹𓆣𓇳𓊹𓁹𓋹𓂀';
      const arr = Array.from(glyphs);
      arr.forEach((g, i) => {
        c.save();
        c.rotate((i / arr.length) * TAU);
        text(c, g, { x: 0, y: -108, size: 18, font: 'serif', fill: '#FFE9A0' });
        c.restore();
      });
    });
  });

/* ── signatures ─────────────────────────────────────────────────────────── */

const SET: SignatureSet = {
  // Rei Ayanami — an AT Field ripples out in orange octagons in front of her, then the Lance of Longinus falls and plants itself beside the pedestal.
  'rei-ayanami': (s) => {
    for (let i = 0; i < 3; i++) {
      const at = s.p(0, 0.05, 0.5 + i * 0.05);
      const f = sprite(s, { draw: drawATField, w: 1.2, px: 512, at, blend: 'add', opacity: 0 });
      const t = i * 0.1;
      s.tl.set(f.mat, { opacity: 0.9 - i * 0.15 }, t);
      s.tl.fromTo(f.obj.scale, { x: 0.4, y: 0.4, z: 0.4 }, { x: 1.6 + i * 0.3, y: 1.6 + i * 0.3, z: 1, duration: 0.45, ease: 'power2.out', immediateRender: false }, t);
      s.tl.to(f.mat, { opacity: 0, duration: 0.3, ease: 'power1.in' }, t + 0.2);
      s.drop(f.obj, t + 0.52, 0.02);
    }
    s.at(0, () => {
      s.fx.light(s.p(0, 0, 0.6), { color: '#FF9A2E', intensity: 10, duration: 0.4 });
      s.fx.sfx('mythic_glass', { volume: 0.25, rate: 1.6 });
    });
    const F = floorAt(s, -0.9, 0.25, 0);
    const g = upright(s, F);
    const red = solidMat(s, '#B3121F', { metal: 0.5, rough: 0.35, emissive: '#D7263D', emissiveIntensity: 0.45 });
    const lance = s.fx.add(new THREE.Group(), g);
    for (let k = 0; k < 2; k++) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 20; i++) {
        const y = 0.28 + (i / 20) * 1.1;
        const a = (i / 20) * TAU * 2.5 + k * Math.PI;
        pts.push(V(Math.cos(a) * 0.022, y, Math.sin(a) * 0.022));
      }
      prop(s, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.014, 6), red, undefined, lance);
    }
    for (const sx of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3([V(0, 0.3, 0), V(sx * 0.05, 0.16, 0), V(sx * 0.07, 0, 0)]);
      prop(s, new THREE.TubeGeometry(curve, 10, 0.016, 6), red, undefined, lance);
      prop(s, new THREE.ConeGeometry(0.017, 0.08, 6), red, [sx * 0.07, -0.03, 0], lance).rotation.x = Math.PI;
    }
    lance.position.y = 2.2;
    lance.rotation.z = 0.12;
    lance.visible = false;
    s.at(0.3, () => {
      lance.visible = true;
    });
    s.tl.to(lance.position, { y: 0.02, duration: 0.2, ease: 'power3.in' }, 0.3);
    s.at(0.5, () => {
      s.fx.crack(V(F.x, s.disc.y + 0.004, F.z), { color: '#FF5A4A', radius: 0.3, duration: 0.6, intensity: 1.2, scale: 3 });
      sparks(s, F, { count: 14, color: ['#FFB0A0', '#D7263D'], speed: [1.5, 3.5] });
      s.fx.light(F, { color: '#FF3B3B', intensity: 12, duration: 0.35 });
      s.fx.shake(0.14);
      s.fx.sfx('clash_hit', { volume: 0.35, rate: 0.75 });
    });
    s.drop(g, 1.05, 0.2);
  },

  // Merlin — the Perfect Cube snaps shut around the slab edge by edge, and her Infinity sign glows above: the spell never ends.
  merlin: (s) => {
    const g = rig(s, 0, 0.02, -0.05);
    g.rotateY(0.45);
    g.rotateX(0.12);
    const gold = glowMat(s, '#F5DC8A', { intensity: 2.6 });
    const W = 1.35;
    const H = 1.95;
    const D = 0.9;
    const bars: THREE.Mesh[] = [];
    const addBar = (sx: number, sy: number, sz: number, x: number, y: number, z: number): void => {
      const b = prop(s, new THREE.BoxGeometry(sx, sy, sz), gold.material, [x, y, z], g);
      b.scale.setScalar(0.001);
      bars.push(b);
    };
    for (const y of [-H / 2, H / 2]) for (const z of [-D / 2, D / 2]) addBar(W, 0.02, 0.02, 0, y, z);
    for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) addBar(0.02, H, 0.02, x, 0, z);
    for (const x of [-W / 2, W / 2]) for (const y of [-H / 2, H / 2]) addBar(0.02, 0.02, D, x, y, 0);
    bars.forEach((b, i) => s.tl.to(b.scale, { x: 1, y: 1, z: 1, duration: 0.1, ease: 'power2.out' }, i * 0.025));
    const face = prop(s, new THREE.BoxGeometry(W, H, D), glowMat(s, '#7A4FC8', { intensity: 1, opacity: 0, fresnel: true }).material, undefined, g);
    const fh = (face.material as THREE.Material).userData.sigGlow as { opacity: { value: number } };
    s.tl.to(fh.opacity, { value: 0.35, duration: 0.12, yoyo: true, repeat: 1 }, 0.32);
    s.at(0.32, () => {
      for (const sx of [-1, 1]) for (const sy of [-1, 1]) glint(s, s.p(sx * 0.6, sy * 0.9, 0.25), { color: '#FFF4C0', size: 0.25 });
      s.fx.sfx('mythic_glass', { volume: 0.25, rate: 1.3 });
    });
    s.tl.to(g.rotation, { y: '+=0.35', duration: 0.8, ease: 'sine.inOut' }, 0.1);
    s.at(0, () => s.fx.sfx('ui_click', { volume: 0.3, rate: 0.7 }));
    s.drop(g, 0.92, 0.2);
    emblem(s, drawInfinity, { t: 0.4, w: 0.85, where: 'above', blend: 'add', hold: 0.4, drift: 1.1 });
  },

  // Millions Knives — wings made of blades fan open behind him, then the Angel Arm fires a white beam that carves the sky.
  'millions-knives': (s) => {
    const bladeGeo = shapeGeo([[0, 0], [0.03, 0.02], [0.012, 0.72], [-0.012, 0.72], [-0.03, 0.02]], 0.01, 0.002);
    const steel = solidMat(s, '#F4F0E8', { metal: 0.9, rough: 0.12, emissive: '#C8D8FF', emissiveIntensity: 0.35 });
    const wings = [-1, 1].map((sx) => {
      const root = rig(s, sx * 0.12, 0.15, -0.35);
      const blades: THREE.Group[] = [];
      for (let i = 0; i < 9; i++) {
        const b = new THREE.Group();
        root.add(b);
        const m = prop(s, bladeGeo, steel, undefined, b);
        m.scale.setScalar(0.7 + Math.sin(((i + 1) / 10) * Math.PI) * 0.6);
        b.rotation.z = -sx * 0.1;
        blades.push(b);
        const open = -sx * (0.35 + i * 0.16);
        s.tl.to(b.rotation, { z: open, duration: 0.3, ease: 'back.out(1.5)' }, 0.02 + i * 0.015);
      }
      popIn(s, root, 0, 0.12);
      return root;
    });
    s.at(0.05, () => s.fx.sfx('mythic_sword_draw', { volume: 0.32, rate: 1.1 }));
    s.at(0.3, () => {
      flakes(s, s.p(0, 0.6, -0.35), { count: 24, shape: 'feather', color: ['#FFFFFF', '#E8ECF5'], spread: [1.1, 0.5, 0.2], speed: [0.4, 1.4], gravity: 0.6, size: [0.05, 0.09], life: [1.0, 1.4] });
    });
    const A = s.p(0.55, 0.55, 0.25);
    const B = s.p(-2.8, 2.6, -1.2);
    s.at(0.45, () => {
      s.fx.sphere(A, { color: '#E8F0FF', radius: 0.16, duration: 0.3, mode: 'energy', intensity: 4, grow: 0.08 });
      s.fx.beam(A, B, { color: '#F4F8FF', width: 0.12, duration: 0.45, attack: 0.04, intensity: 5 });
      s.fx.flash('#F4F8FF', 0.22, 0.3);
      s.fx.shake(0.2);
      s.fx.fov(2);
      s.fx.light(A, { color: '#DCE6FF', intensity: 22, duration: 0.5 });
      sparks(s, A, { count: 24, color: ['#FFFFFF', '#C8D8FF'], speed: [2, 5] });
      s.fx.sfx('mythic_laser', { volume: 0.4, rate: 0.85 });
    });
    for (const w of wings) s.drop(w, 0.95, 0.25);
  },

  // Ranni the Witch — her dark moon rises cold behind the slab with a fall of frost, and the witch's broad hat twirls down beside her.
  ranni: (s) => {
    const moon = sprite(s, { draw: drawDarkMoon, w: 1.6, px: 512, at: s.p(0.15, -0.2, -1.0), blend: 'alpha', opacity: 0 });
    const top = s.p(0.15, 0.85, -1.0);
    s.tl.to(moon.mat, { opacity: 0.92, duration: 0.25 }, 0);
    s.tl.to(moon.obj.position, { x: top.x, y: top.y, z: top.z, duration: 0.5, ease: 'power2.out' }, 0);
    s.at(0.1, () => {
      s.fx.light(s.p(0, 0.6, -0.4), { color: '#8FB0FF', intensity: 12, duration: 0.7 });
      s.fx.sfx('vfx_frost', { volume: 0.3, rate: 0.85 });
    });
    s.at(0.25, () => {
      flakes(s, s.p(0, 1.3, 0), { count: 34, shape: 'star', color: ['#E6EEFF', '#9FB4EE'], spread: [1.3, 0.2, 0.5], speed: [0.1, 0.4], dir: [0, -1, 0], gravity: 0.5, size: [0.03, 0.05], blend: 'add', life: [1.0, 1.4] });
    });
    s.drop(moon.obj, 1.0, 0.25);
    const hat = s.fx.add(new THREE.Group());
    const felt = solidMat(s, '#26305A', { metal: 0.1, rough: 0.7, emissive: '#1E2448', emissiveIntensity: 0.4 });
    prop(s, new THREE.CylinderGeometry(0.3, 0.3, 0.012, 28), felt, undefined, hat);
    const cone = new THREE.CatmullRomCurve3([V(0, 0, 0), V(0, 0.18, 0), V(0.04, 0.32, 0), V(0.12, 0.4, 0)]);
    prop(s, new THREE.ConeGeometry(0.13, 0.22, 14), felt, [0, 0.11, 0], hat);
    prop(s, new THREE.TubeGeometry(cone, 10, 0.03, 8), felt, [0, 0.16, 0], hat);
    prop(s, new THREE.TorusGeometry(0.13, 0.012, 6, 20), solidMat(s, '#C8D4FF', { metal: 0.7, rough: 0.3 }), [0, 0.03, 0], hat).rotation.x = Math.PI / 2;
    hat.scale.setScalar(1.3);
    hat.visible = false;
    fly(s, hat, { from: s.p(-0.7, 1.5, 0.3), to: floorAt(s, -0.85, 0.32, 0.02), t: 0.3, dur: 0.5, arc: 0.1, ease: 'sine.in', spin: [0, 9, 0] });
    s.at(0.8, () => {
      sparks(s, floorAt(s, -0.85, 0.32, 0.05), { count: 10, color: ['#E6EEFF', '#8FB0FF'], speed: [1, 2.5] });
      s.fx.sfx('ui_click', { volume: 0.3, rate: 0.75 });
    });
    s.drop(hat, 1.05, 0.2);
  },

  // Rosalina — three Lumas twinkle round the slab, then her star wand twirls and they burst into a shower of star bits.
  rosalina: (s) => {
    const cols = ['#FFE36B', '#FF9AC8', '#8FD9FF'];
    const lumaGeo = shapeGeo(starShape(0.11, 0.06), 0.06, 0.02);
    const eye = solidMat(s, '#1A1A2E', { metal: 0, rough: 0.6 });
    const eyeGeo = new THREE.SphereGeometry(0.012, 6, 4);
    const lumas = cols.map((c) => {
      const g = rig(s);
      prop(s, lumaGeo, solidMat(s, c, { metal: 0.2, rough: 0.35, emissive: c, emissiveIntensity: 0.55 }), undefined, g);
      for (const sx of [-1, 1]) {
        const e = prop(s, eyeGeo, eye, [sx * 0.025, 0.01, 0.045], g);
        e.scale.set(0.8, 1.6, 0.5);
      }
      g.scale.setScalar(1.4);
      return g;
    });
    orbit(s, lumas, { t: 0, dur: 0.5, radius: [1.15, 0.95], speed: 6, center: s.p(0, 0.05, 0), axisA: s.right, axisB: s.toCam, squash: 0.75 });
    lumas.forEach((g, i) => {
      popIn(s, g, i * 0.05, 0.15, 1.4);
      s.tl.to(g.rotation, { z: 1.2, duration: 0.12, ease: 'sine.inOut', yoyo: true, repeat: 3 }, 0.05 + i * 0.03);
    });
    s.at(0, () => s.fx.sfx('rarity_rare', { volume: 0.25, rate: 1.6 }));
    const wand = rig(s, 0.92, 0.7, 0.25);
    prop(s, new THREE.CylinderGeometry(0.01, 0.01, 0.4, 8), solidMat(s, '#F7E27A', { metal: 0.9, rough: 0.2 }), [0, -0.2, 0], wand);
    prop(s, shapeGeo(starShape(0.07, 0.03), 0.02, 0.005), solidMat(s, '#FFF6C0', { metal: 0.6, rough: 0.2, emissive: '#F7E27A', emissiveIntensity: 0.9 }), [0, 0.02, 0], wand);
    popIn(s, wand, 0.3, 0.14);
    s.tl.to(wand.rotation, { z: TAU, duration: 0.3, ease: 'power2.inOut' }, 0.34);
    s.at(0.5, () => {
      for (const g of lumas) {
        flakes(s, g.position, { count: 10, shape: 'star', color: ['#FFF6C0', '#8FD9FF', '#FF9AC8', '#FFE36B'], speed: [1, 2.6], cone: Math.PI, gravity: 1.6, spread: 0.05, size: [0.04, 0.07], blend: 'add', life: [0.7, 1.1] });
        glint(s, g.position, { color: '#FFFFFF', size: 0.3 });
      }
      glint(s, s.p(0.92, 0.72, 0.28), { color: '#FFF6C0', size: 0.45 });
      s.fx.light(s.center, { color: '#8FD9FF', intensity: 12, duration: 0.45 });
      s.fx.sfx('mythic_star', { volume: 0.32, rate: 1.4 });
    });
    for (const g of lumas) {
      s.tl.to(g.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.06 }, 0.5);
      s.drop(g, 0.58, 0.02);
    }
    s.drop(wand, 0.95, 0.2);
  },

  // Star-Lord — the Awesome Mix cassette clicks in and the notes start flowing... then both element blasters fire.
  'star-lord': (s) => {
    const g = rig(s, -0.92, 0.55, 0.25);
    g.rotateY(0.35);
    prop(s, new THREE.BoxGeometry(0.42, 0.27, 0.05), solidMat(s, '#26262A', { metal: 0.4, rough: 0.4 }), undefined, g);
    const lbl = spriteMat(s, canvasTex(s, drawMixLabel, 256, 0.62), { blend: 'alpha' });
    prop(s, new THREE.PlaneGeometry(0.36, 0.22), lbl, [0, 0, 0.027], g);
    popIn(s, g, 0, 0.14);
    s.at(0.08, () => s.fx.sfx('ui_click', { volume: 0.4, rate: 0.9 }));
    const nMat = spriteMat(s, canvasTex(s, drawNote, 128), { blend: 'add', color: '#F2A33A' });
    const nGeo = new THREE.PlaneGeometry(0.2, 0.2);
    for (let i = 0; i < 4; i++) {
      const n = rig(s, -0.92, 0.7, 0.3);
      prop(s, nGeo, nMat, undefined, n);
      n.visible = false;
      const t = 0.12 + i * 0.07;
      s.at(t, () => {
        n.visible = true;
      });
      const to = s.p(-0.92 + (i % 2 ? 0.3 : -0.25), 1.15 + i * 0.07, 0.3);
      s.tl.to(n.position, { x: to.x, y: to.y, z: to.z, duration: 0.5, ease: 'sine.out' }, t);
      s.tl.to(n.rotation, { z: (i % 2 ? -1 : 1) * 0.4, duration: 0.5 }, t);
      s.drop(n, 0.62, 0.08);
    }
    s.drop(g, 0.95, 0.2);
    const guns = [s.p(0.6, 0.1, 0.3), s.p(0.7, -0.15, 0.3)];
    const targets = [s.p(2.6, 1.5, -0.5), s.p(2.7, 0.7, -0.4)];
    guns.forEach((a, i) => {
      const t = 0.48 + i * 0.1;
      s.at(t, () => {
        s.fx.beam(a, targets[i]!, { color: '#FF9A3C', width: 0.04, duration: 0.22, attack: 0.02, intensity: 5 });
        s.fx.sphere(a, { color: '#FFC870', radius: 0.09, duration: 0.12, mode: 'energy', intensity: 3.5 });
        sparks(s, a, { count: 10, color: ['#FFE0A0', '#FF7A3C'], dir: s.right, cone: 0.5, speed: [2, 4.5] });
        s.fx.light(a, { color: '#FF9A3C', intensity: 10, duration: 0.15 });
      });
    });
    s.at(0.48, () => {
      s.fx.shake(0.1);
      s.fx.sfx('mythic_laser', { volume: 0.3, rate: 1.5 });
    });
  },

  // Doctor Fate — Nabu's sigil burns gold on the floor, the giant Ankh rises behind him while four smaller ankhs orbit, then a flash of Order.
  'doctor-fate': (s) => {
    const sig = sprite(s, { draw: drawOrderSigil, w: 2.0, px: 512, floor: true, at: floorAt(s, 0, 0, 0.014), blend: 'add', opacity: 0 });
    s.tl.to(sig.mat, { opacity: 0.9, duration: 0.2 }, 0);
    s.tl.to(sig.mesh.rotation, { z: 1.6, duration: 1.0, ease: 'none' }, 0);
    s.drop(sig.obj, 0.95, 0.25);
    s.at(0, () => s.fx.sfx('rarity_epic', { volume: 0.3, rate: 0.9 }));
    const big = sprite(s, { draw: drawAnkh, w: 1.3, px: 512, at: s.p(0, -0.3, -0.85), blend: 'add', opacity: 0 });
    const top = s.p(0, 0.75, -0.85);
    s.tl.to(big.mat, { opacity: 0.9, duration: 0.25 }, 0.08);
    s.tl.to(big.obj.position, { x: top.x, y: top.y, z: top.z, duration: 0.45, ease: 'power2.out' }, 0.08);
    s.drop(big.obj, 0.98, 0.22);
    const tex = canvasTex(s, drawAnkh, 256);
    const mat = spriteMat(s, tex, { blend: 'add' });
    const geo = new THREE.PlaneGeometry(0.3, 0.3);
    const minis = [0, 1, 2, 3].map(() => {
      const g = rig(s);
      prop(s, geo, mat, undefined, g);
      return g;
    });
    minis.forEach((g, i) => popIn(s, g, 0.15 + i * 0.03, 0.14));
    orbit(s, minis, { t: 0.15, dur: 0.55, radius: [0.95, 1.1], speed: 5, center: s.p(0, 0.05, 0), axisA: s.right, axisB: s.toCam, squash: 0.7 });
    for (const g of minis) s.drop(g, 0.72, 0.15);
    s.at(0.66, () => {
      s.fx.shockwave(s.p(0, 0.2, -0.3), { facing: 'camera', radius: 2.2, color: '#FFD84A', duration: 0.45, thickness: 0.07, intensity: 2.6 });
      motes(s, s.center, { color: ['#FFE9A0', '#7FA8FF'], count: 26, spread: 0.8, speed: [0.4, 1.4] });
      s.fx.flash('#FFF0C0', 0.16, 0.28);
      s.fx.light(s.center, { color: '#F2B705', intensity: 18, duration: 0.45 });
      s.fx.sfx('mythic_star', { volume: 0.35, rate: 0.85 });
    });
    word(s, 'NABU', { t: 0.62, font: 'serif', weight: 900, fill: '#FFE9A0', stroke: '#1E4FA8', halo: '#F2B705', w: 0.9, where: 'below', hold: 0.35 });
  },
};

export default SET;
