import * as THREE from 'three/webgpu';
import { parts } from './miniature';
import { hand } from './hand';
import {
  type Draw,
  type SignatureSet,
  burst,
  emblem,
  embers,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  popIn,
  prop,
  shapeGeo,
  smoke,
  solidMat,
  sparks,
  starShape,
  streaks,
  text,
  word,
} from '../kit';
import { TAU, card, dirOf, extrude, faceCam, floorPt, pivot, plane, rope, stage, sword, worldOf } from './delta-slash';

/**
 * Signatures — delta 2026-12-08, set "slash" (part B; helpers and archetype notes in delta-slash.ts).
 */

/** Little pixel heart (Castlevania pickup / Zelda-style), drawn on a 8 × 8 grid. */
const pixelHeart: Draw = (c, w) => {
  const rows = ['01100110', '11111111', '11111111', '01111110', '00111100', '00011000'];
  const px = w / 8;
  rows.forEach((row, y) => {
    for (let x = 0; x < 8; x++) {
      if (row[x] !== '1') continue;
      c.fillStyle = x === 1 && y === 1 ? '#FFD6D6' : '#E53935';
      c.fillRect(x * px, (y + 1) * px, px, px);
    }
  });
};

const SET: SignatureSet = {
  /* ═══ RARE — two beats ═══ */

  // Simon Belmont — the Vampire Killer cracks across the frame and smashes a wall candle; out drops the classic little heart.
  'simon-belmont': (s) => {
    const candleAt = s.p(1.05, 0.55, 0.15);
    const cnd = card(
      s,
      candleAt,
      (c, w, h) => {
        c.fillStyle = '#6B5B3E';
        c.fillRect(w * 0.44, h * 0.62, w * 0.12, h * 0.34);
        c.fillRect(w * 0.26, h * 0.6, w * 0.48, h * 0.05);
        c.fillStyle = '#EDE4CF';
        c.fillRect(w * 0.4, h * 0.3, w * 0.2, h * 0.3);
        c.fillStyle = '#FFB347';
        c.beginPath();
        c.ellipse(w / 2, h * 0.2, w * 0.07, h * 0.1, 0, 0, TAU);
        c.fill();
        c.fillStyle = '#FFF0B0';
        c.beginPath();
        c.ellipse(w / 2, h * 0.23, w * 0.03, h * 0.05, 0, 0, TAU);
        c.fill();
      },
      { w: 0.56, aspect: 1.36, blend: 'alpha' },
    );
    popIn(s, cnd.g, 0, 0.1);
    s.tl.to(cnd.mesh.scale, { x: 0.95, duration: 0.05, yoyo: true, repeat: 3 }, 0.05);
    const chain = stage(s, 0, 0);
    const iron = parts(s, chain);
    const swing = new THREE.CubicBezierCurve3(
      new THREE.Vector3(-1.24, -0.3, 0.26), new THREE.Vector3(-1.13, 1.58, -0.32),
      new THREE.Vector3(0.49, 1.24, -0.32), new THREE.Vector3(1.05, 0.55, 0.19));
    const len = swing.getLength();
    const links = Array.from({ length: 29 }, (_, i) => {
      const link = iron.ring(i % 2 ? '*#FEDE99' : '*#906134', [0, 0, 0], 0.046, 0.012);
      link.scale.set(1.55, 0.75, 1);
      link.rotation.order = 'ZYX';
      link.rotation.x = i % 2 ? 0.35 : -1;
      return link;
    });
    const head = pivot(s, chain);
    iron.ball('*#B68D58', [0, 0, 0], [0.087, 0.087, 0.087], head);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      iron.rod('*#FFDD90', [0, 0, 0], [Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0], 0.064, 0.004, head);
    }
    iron.ball('#D1291B', [0, 0, 0.06], [0.05, 0.05, 0.05], head);
    const reel = { u: 0 };
    const tangent = new THREE.Vector3();
    const uncoil = () => {
      swing.getPointAt(reel.u, head.position);
      head.rotation.z = reel.u * -6;
      links.forEach((link, i) => {
        const f = reel.u - (i + 1) * 0.102 / len;
        link.visible = f > 0;
        if (!link.visible) return;
        swing.getPointAt(f, link.position);
        swing.getTangentAt(f, tangent);
        link.rotation.z = Math.atan2(tangent.y, tangent.x);
      });
    };
    uncoil();
    popIn(s, chain, 0, 0.05, 1, 'power1.out');
    s.tl.to(reel, { u: 1, duration: 0.21, ease: 'power1.in', onUpdate: uncoil }, 0.03);
    s.tl.to(reel, { u: 0, duration: 0.29, ease: 'power2.in', onUpdate: uncoil }, 0.25);
    s.drop(chain, 0.41, 0.14);
    s.at(0.24, () => {
      s.fx.sfx('mythic_snap', { volume: 0.5, rate: 0.95 });
      glint(s, candleAt, { size: 0.3 });
      sparks(s, candleAt, { color: ['#FFE2A8', '#FF9A3A'], count: 18, speed: [1.5, 4] });
      s.fx.light(candleAt, { color: '#FFB347', intensity: 8, duration: 0.3 });
    });
    s.tl.to(cnd.mat, { opacity: 0, duration: 0.05 }, 0.25);
    // the pickup
    const h = card(s, candleAt.clone(), pixelHeart, { w: 0.38, blend: 'alpha', opacity: 0 });
    h.tex.magFilter = THREE.NearestFilter;
    s.tl.set(h.mat, { opacity: 1 }, 0.26);
    const land = floorPt(s, 1.05, 0.3).addScaledVector(s.up, 0.17);
    fly(s, h.g, { from: candleAt.clone(), to: land, t: 0.26, dur: 0.34, arc: 0.18, ease: 'power1.in' });
    s.tl.to(h.mesh.position, { x: 0.04, duration: 0.08, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.26);
    s.at(0.6, () => s.fx.sfx('mythic_coin', { volume: 0.35, rate: 1.8 }));
    s.tl.to(h.mesh.scale, { x: 1.25, y: 1.25, duration: 0.06, yoyo: true, repeat: 1 }, 0.6);
    s.drop(h.g, 0.98, 0.2);
    s.drop(cnd.g, 0.3, 0.02);
  },

  // Zack — the Buster Sword drives into the pedestal and white feathers drift down; then, as always, the squats: 97… 98… 99… 100!
  'zack-fair': (s) => {
    const g = s.fx.add(new THREE.Group());
    const pv = pivot(s, g, 0, 0, 0);
    extrude(s, pv, [[-0.14, 0.03], [0.14, 0.03], [0.14, 1.1], [0.03, 1.28], [-0.14, 1.28]], solidMat(s, '#C7CCD3', { metal: 0.95, rough: 0.22 }), 0.04, 0.008);
    prop(s, new THREE.BoxGeometry(0.32, 0.05, 0.09), solidMat(s, '#3B3B40', { metal: 0.8, rough: 0.4 }), [0, 0, 0], pv);
    prop(s, new THREE.CylinderGeometry(0.028, 0.028, 0.28, 10), solidMat(s, '#2A2420', { metal: 0.1, rough: 0.8 }), [0, -0.16, 0], pv);
    const edge = parts(s, pv);
    edge.cut('*#ECF7FA', [0.064, 0.655, 0.027], [[0, 0], [0.14, 0], [0.14, 1.066], [0.03, 1.245], [0.012, 1.245]], 0.01);
    edge.box('*#EDB974', [0, 0, 0.045], [0.344, 0.065, 0.025]);
    edge.box('*#AB7437', [0, -0.025, 0.059], [0.35, 0.016, 0.009]);
    edge.rod('*#EBAC53', [0, -0.287, 0], [0, -0.32, 0], 0.042, 0.032);
    for (const [i, color] of ['+#5EF8B9', '+#55B9F6'].entries()) {
      const y = 0.125 + i * 0.14;
      edge.ring('*#333947', [-0.06, y, 0.029], 0.047, 0.016);
      edge.ball(color, [-0.06, y, 0.036], [0.034, 0.034, 0.027]);
      edge.ball('*#885D26', [i ? -0.121 : 0.121, 0, 0.063], [0.017, 0.017, 0.01]);
    }
    const tilt = -0.15;
    g.quaternion.copy(s.fx.camera.quaternion);
    g.rotateZ(Math.PI + tilt);
    const tip = floorPt(s, 0.87, 0.36);
    const rest = tip.clone().addScaledVector(dirOf(s, -Math.sin(tilt), Math.cos(tilt)), 1.23);
    fly(s, g, {
      from: rest.clone().addScaledVector(s.up, 1.8),
      to: rest,
      t: 0,
      dur: 0.14,
      ease: 'power3.in',
      onArrive: () => {
        s.fx.sfx('clash_hit', { volume: 0.4, rate: 0.9 });
        s.fx.shake(0.14);
        sparks(s, tip, { color: ['#FFF4E0', '#7FD6F0'], count: 18, speed: [1.5, 3.5] });
        smoke(s, tip, { count: 6, color: ['#8C877F', '#6A665F'], size: [0.12, 0.22] });
        s.fx.crack(tip, { color: '#7FD6F0', radius: 0.35, duration: 0.7, intensity: 1.4 });
      },
    });
    s.tl.fromTo(pv.rotation, { z: 0.044 }, { z: 0, ease: 'elastic.out(1.35,0.22)', duration: 0.34, immediateRender: false }, 0.14);
    s.drop(g, 0.95, 0.2);
    s.at(0.12, () => flakes(s, s.p(0, 1.4, 0), { color: ['#FFFFFF', '#EEF2F6'], shape: 'feather', count: 18, spread: [1.3, 0.1, 0.3], speed: [0.1, 0.4], dir: [0, -1, 0], gravity: 0.6, life: [1, 1.4], size: [0.06, 0.1] }));
    // squats: one counter card, its number flipping
    const counts = ['97', '98', '99', '100!'];
    const C = stage(s, -1.02, 0.62, 0.1);
    popIn(s, C, 0.3, 0.1);
    counts.forEach((n, i) => {
      const last = i === counts.length - 1;
      const f = plane(
        s,
        C,
        (c, w, h) => {
          text(c, 'SQUAT', { x: w / 2, y: h * 0.2, size: h * 0.2, font: 'mono', weight: 700, fill: '#7FD6F0', stroke: '#0E0F12', lineWidth: 4 });
          text(c, n, { x: w / 2, y: h * 0.62, size: h * 0.5, font: 'display', weight: 900, fill: last ? '#FFE14D' : '#F2EDE4', stroke: '#2E3B6E', lineWidth: 6 });
        },
        { w: 0.74, aspect: 0.76, blend: 'alpha', opacity: 0 },
      );
      const t0 = 0.3 + i * 0.09;
      s.tl.fromTo(f.mesh.rotation, { x: -0.88 }, { x: 0, duration: 0.043, ease: 'power2.out', immediateRender: false }, t0);
      s.tl.set(f.mat, { opacity: 1 }, t0);
      if (!last) s.tl.set(f.mat, { opacity: 0 }, t0 + 0.09);
      else s.tl.fromTo(f.mesh.scale, { x: 1.35, y: 1.35 }, { x: 1, y: 1, duration: 0.12, ease: 'back.out(2.5)', immediateRender: false }, t0);
    });
    s.drop(C, 0.92, 0.2);
    s.at(0.6, () => s.fx.sfx('stat_tick', { volume: 0.45, rate: 1.2 }));
  },

  // Baiken — a blast comes in, her katana parries it with a ringing flash (妖斬扇), and the counter-cut answers in pink.
  baiken: (s) => {
    const S = stage(s, -1.02, -0.38, 0.2);
    const pv = pivot(s, S, 0, 0, 0, -0.35);
    sword(s, pv, { len: 1.08, w: 0.091, curve: 0.04, tip: 0.145, emissive: '#FCE1E6', glowI: 0.49, guard: 'disc', guardW: 0.19, guardColor: '#C62828', grip: '#E0569B', gripLen: 0.22 });
    const scabbard = parts(s, pv);
    for (let i = 0; i < 4; i++) scabbard.box('*#F7D181', [0, -0.046 - 0.049 * i, 0.029], [0.031, 0.031, 0.01]).rotation.z = 0.78;
    scabbard.ring('*#FEB75E', [0, 0.018, 0], 0.054, 0.012).rotation.x = Math.PI / 2;
    const hit = worldOf(pv, 0.033, 0.7, 0.05);
    popIn(s, S, 0, 0.1);
    const shot = prop(s, new THREE.SphereGeometry(0.06, 12, 10), glowMat(s, '#FF7A3A', { intensity: 3 }).material);
    fly(s, shot, { from: s.p(2.2, 0.97, -0.83), to: hit, t: 0, dur: 0.14, ease: 'none', trail: { color: '#FF7A3A', width: 0.06 } });
    s.tl.to(shot.position, { ...s.p(1.05, 2.1, 0.03), duration: 0.12, ease: 'power1.in' }, 0.14);
    s.drop(shot, 0.22, 0.044);
    s.tl.to(pv.rotation, { z: -0.21, duration: 0.065, ease: 'power3.out' }, 0.14);
    s.tl.to(pv.rotation, { z: -0.52, duration: 0.095, ease: 'power1.inOut' }, 0.205);
    s.at(0.14, () => {
      s.fx.sfx('clash_hit', { volume: 0.45, rate: 1.5 });
      s.fx.hitStop(0.05, 0.06);
      glint(s, hit, { size: 0.4, color: '#FFE2F0' });
      sparks(s, hit, { color: ['#FFFFFF', '#E0569B'], count: 20, speed: [2, 5] });
      s.fx.shockwave(hit, { facing: 'camera', color: '#E0569B', radius: 0.5, duration: 0.3, thickness: 0.08, intensity: 2.2 });
      s.fx.light(hit, { color: '#E0569B', intensity: 9, duration: 0.3 });
    });
    word(s, '妖斬扇', { t: 0.18, font: 'cjk', weight: 900, fill: '#FCE4EE', stroke: '#7A0F2A', w: 0.95, hold: 0.36 });
    s.tl.to(pv.rotation, { z: -1.9, duration: 0.1, ease: 'power3.in' }, 0.3);
    s.at(0.38, () => {
      const at = s.p(0.69, 0.09, -0.25);
      s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 1.4 });
      s.fx.slash(at, { angle: 0.35, length: 2.0, width: 0.035, color: '#FF8AC0', duration: 0.3, intensity: 3.4, curve: -0.1 });
      flakes(s, at, { color: ['#F7B6D2', '#E0569B', '#FFFFFF'], shape: 'feather', count: 14, speed: [0.8, 2], gravity: 0.6, size: [0.04, 0.07] });
    });
    s.at(0.55, () => smoke(s, s.p(-1.0, 0.95, 0.1), { count: 4, color: ['#C9CCD1', '#9EA3A9'], size: [0.07, 0.13], rise: [0.2, 0.5], opacity: [0.2, 0.32] }));
    s.drop(S, 0.75, 0.15);
  },

  // Arbiter — active camo shimmers off with a hex flicker, then the two-pronged energy sword ignites and swipes: "Were it so easy."
  arbiter: (s) => {
    const camo = s.p(s.fit(-1.04, -0.864), 0.0, 0.1);
    // Offset armour plates come out of camouflage, lock, then turn into the cut.
    const helmet = stage(s, s.fit(1.073, 0.882), 0.316, 0.021);
    const visor = pivot(s, helmet);
    const mask = parts(s, visor);
    const alloy = '*#AA936B', bright = '*#E4D4AC', soot = '*#39313F';
    mask.ball(soot, [0.026, 0.056, 0], [0.288, 0.228, 0.208]);
    mask.ball(alloy, [0.047, 0.174, -0.029], [0.287, 0.176, 0.214]);
    mask.rod(alloy, [-0.152, 0.206, 0.065], [0.389, 0.239, -0.059], 0.155, 0.027);
    for (const sign of [-1, 1]) {
      const plate = pivot(s, visor, 0, 0.032, sign * 0.349);
      const points: [number, number][] = [[-0.312, -0.017], [-0.201, 0.174], [0.089, 0.241], [0.261, 0.38],
        [0.358, 0.167], [0.286, -0.019], [0.328, -0.211], [0.133, -0.027], [-0.087, 0.073]];
      mask.cut(alloy, [0.023, 0.085, 0], points, 0.076, plate);
      mask.cut(bright, [0.053, 0.183, sign * 0.042], [[-0.238, 0.069], [-0.144, 0.155], [0.102, 0.203], [0.284, 0.302], [0.145, 0.167], [-0.158, 0.124]], 0.017, plate);
      mask.cut(soot, [0.063, 0.086, sign * 0.051], [[-0.089, 0.084], [0.096, 0.136], [0.226, 0.081], [0.196, 0.015], [0.126, 0.086]], 0.019, plate);
      mask.rod('+#86CDFB', [-0.169, 0.032, sign * 0.044], [-0.029, 0.071, sign * 0.051], 0.009, 0.021, plate);
      mask.cut(bright, [-0.134, -0.034, sign * 0.049], [[-0.29, -0.092], [-0.082, 0.018], [0.023, -0.008], [-0.139, -0.044]], 0.023, plate);
      mask.cut(alloy, [0.081, -0.074, sign * 0.022], [[-0.069, -0.026], [0.132, -0.022], [0.231, -0.128], [0.116, -0.055]], 0.029, plate);
      const mandible = pivot(s, visor, 0.106, -0.113, sign * 0.127, 0.378);
      mask.rod(soot, [0, 0, 0], [-0.23, -0.093, 0], 0.087, 0.044, mandible);
      mask.rod(alloy, [0.051, -0.101, 0], [-0.236, -0.107, 0.044 * sign], 0.058, 0.006, mandible);
      for (let k = 0; k < 3; k++) mask.rod(bright, [-0.223 + k * 0.04, -0.063, 0], [-0.203 + k * 0.041, 0.008, 0], 0.018, 0.001, mandible);
      s.tl.to(plate.position, { z: sign * 0.155, duration: 0.167, ease: 'power2.inOut' }, 0.036 + (sign + 1) * 0.024);
      s.tl.to(mandible.rotation, { z: -0.221, duration: 0.162, ease: 'back.out(1.726)' }, 0.241);
      s.tl.to(mandible.rotation, { z: 0.398, duration: 0.058, yoyo: true, repeat: 1 }, 0.453);
    }
    visor.rotation.set(-0.222, 1.316, 0.233);
    popIn(s, helmet, 0.003, 0.153, s.fit(1.253, 0.942), 'power2.out');
    s.tl.to(visor.rotation, { y: 0.558, x: 0.027, z: -0.013, duration: 0.191, ease: 'sine.inOut' }, 0.073);
    s.tl.to(visor.rotation, { y: -0.143, x: 0.146, z: -0.239, duration: 0.193, ease: 'power1.inOut' }, 0.373);
    s.drop(helmet, 0.675, 0.191);
    s.at(0, () => {
      s.fx.sfx('vfx_stealth', { volume: 0.35, rate: 1.3 });
      s.fx.shock(camo, { strength: 0.025, radius: 0.45, duration: 0.4 });
    });
    const hex = emblem(
      s,
      (c, w) => {
        c.strokeStyle = '#9FE3FF';
        c.lineWidth = 2;
        const r = w * 0.07;
        for (let row = 0; row < 9; row++) {
          for (let col = 0; col < 6; col++) {
            const x = r + col * r * 3 + (row % 2) * r * 1.5;
            const y = r + row * r * 0.87;
            if (s.rng() < 0.35) continue;
            c.beginPath();
            for (let k = 0; k <= 6; k++) {
              const a = (k / 6) * TAU;
              if (k) c.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
              else c.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
            }
            c.stroke();
          }
        }
      },
      { t: 0, w: 0.75, aspect: 1.1, at: camo, opacity: 0.8, hold: 0.18, pop: 0.08 },
    );
    s.tl.to(hex.mat, { opacity: 0.15, duration: 0.03, yoyo: true, repeat: 5, ease: 'steps(1)' }, 0.06);
    // the energy sword: two plasma prongs off a dark hilt
    const S = stage(s, s.fit(-1.034, -0.801), -0.372, -0.471);
    const pv = pivot(s, S, 0, 0, 0, 0.23);
    prop(s, new THREE.BoxGeometry(0.22, 0.1, 0.06), solidMat(s, '#3A3F48', { metal: 0.8, rough: 0.35 }), [0, -0.02, 0], pv);
    const blade = pivot(s, pv, 0, 0, 0);
    const plasma = glowMat(s, '#32BEFE', { intensity: 1.8, opacity: 0.66 }).material;
    const steel = parts(s, pv);
    steel.box('*#727097', [0, -0.04, 0], [0.33, 0.09, 0.11]);
    steel.ring('*#9C99CA', [0, -0.046, 0.057], 0.052, 0.013);
    steel.ball('+#96EAFF', [0, -0.046, 0.065], [0.037, 0.037, 0.023]);
    for (const e of [-1, 1]) {
      steel.cut('*#897DB3', [e * 0.129, -0.02, 0], [[0, -0.18], [e * 0.08, -0.115], [e * 0.114, 0.085], [e * 0.03, 0.14], [0, 0.01]], 0.125);
      steel.rod('+#A7F2FF', [e * 0.099, -0.06, 0.074], [e * 0.167, 0.075, 0.074], 0.009, 0.018);
      extrude(s, blade, [[e * 0.074, 0.04], [e * 0.186, 0.062], [e * 0.193, 0.34], [e * 0.07, 1.14], [e * 0.046, 0.67], [e * 0.096, 0.29]], plasma, 0.026);
      steel.rod('+#9FEBFF', [e * 0.153, 0.082, 0.02], [e * 0.156, 0.318, 0.02], 0.019, 0.025, blade);
      steel.rod('+#CAFAFF', [e * 0.156, 0.318, 0.02], [e * 0.07, 1.137, 0.02], 0.025, 0.004, blade);
    }
    blade.scale.set(1, 0.001, 1);
    popIn(s, S, 0.159, 0.138, s.fit(1.207, 0.996), 'power2.out');
    s.tl.to(blade.scale, { y: 1, duration: 0.1, ease: 'power2.out' }, 0.24);
    s.at(0.24, () => {
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.5 });
      s.fx.light(worldOf(pv, 0, 0.4, 0.1), { color: '#4FC3F7', intensity: 9, duration: 0.6 });
    });
    for (const sign of [-1, 1]) {
      const tip = pivot(s, blade, sign * 0.07, 1.136);
      let stop: ((fade?: number) => void) | null = null;
      s.at(0.334, () => { stop = s.fx.trail(tip, { color: '#80DFFF', width: 0.042, length: 10, intensity: 1.654 }); });
      s.at(0.612, () => stop?.(0.164));
    }
    s.tl.to(pv.rotation, { z: -1.144, y: 0.214, duration: 0.168, ease: 'power2.inOut' }, 0.389);
    s.tl.to(pv.rotation, { z: -0.21, y: 0.508, duration: 0.215, ease: 'sine.out' }, 0.614);
    s.at(0.5, () => {
      const at = worldOf(blade, 0.069, 1.117);
      s.fx.slash(at.clone().addScaledVector(s.toCam, -0.379), { angle: -0.6, length: 1.833, width: 0.032, color: '#7FDBFF', duration: 0.247, intensity: 1.87 });
      sparks(s, at, { color: ['#FFFFFF', '#4FC3F7'], count: 14 });
    });
    word(s, 'Were it so easy.', { t: 0.52, at: s.p(0.15, 1.15, 0.05), font: 'serif', italic: true, weight: 700, fill: '#DDEFFA', halo: '#4FC3F7', w: 1.4, aspect: 0.18, hold: 0.38 });
    s.drop(S, 0.86, 0.12);
  },

  // Hornet — "SHAW!": the needle flies out on its silk thread, bites, and is yanked back; silk strands web the frame behind her.
  hornet: (s) => {
    const root = s.p(-1.07, 0.06, 0.18);
    const needle = s.fx.add(new THREE.Group());
    // The local origin is the eye of the needle. The shaft ends at the
    // impact mark while the thread stays tied to the eye on both flights.
    const pin = parts(s, needle);
    pin.rod('*#EEEDEA', [0, 0.064, 0], [0, 0.7, 0], 0.037, 0.003);
    pin.rod('#FFFFF8', [0, 0.057, 0.025], [0, 0.7, 0], 0.014, 0.001);
    pin.ring('#F9F9EF', [0, 0, 0], 0.054, 0.014).scale.y = 1.51;
    for (let i = 0; i < 3; i++) pin.ring('#9D1620', [0, 0.081 + i * 0.024, 0], 0.036, 0.011).rotation.x = Math.PI / 2;
    const hit = s.p(1.43, 0.49, 0.25);
    const target = hit.clone().addScaledVector(hit.clone().sub(root).normalize(), -0.7);
    faceCam(s, needle, -Math.atan2(2.5, 0.43));
    fly(s, needle, { from: root, to: target, t: 0, dur: 0.14, ease: 'power3.out', onArrive: () => sparks(s, hit, { color: ['#FFFFFF', '#F2F0EC'], count: 10, speed: [1, 3] }) });
    const [x, y, z] = root.toArray();
    s.tl.to(needle.position, { x, y, z, duration: 0.12, ease: 'power3.in' }, 0.36);
    s.tl.to(needle.rotation, { z: '+=0.07', duration: 0.035, repeat: 3, yoyo: true }, 0.14);
    s.drop(needle, 0.5, 0.04);
    const silk = glowMat(s, '#F2F0EC', { intensity: 1.6 });
    const thread = rope(s, {
      n: 28,
      width: 0.017,
      taper: 0,
      mat: silk.material,
      at: (f, out) => {
        out.copy(root).lerp(needle.position, f);
        const reach = needle.position.distanceTo(root);
        const bow = Math.sin(f * Math.PI);
        out.addScaledVector(s.up, -bow * (0.32 - 0.159 * reach) * reach);
        out.addScaledVector(s.toCam, -bow * reach * 0.49);
      },
    });
    s.drop(thread, 0.5, 0.04);
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.6 }));
    s.at(0.36, () => s.fx.sfx('ui_reroll', { volume: 0.35, rate: 1.5 }));
    word(s, 'SHAW!', { t: 0.02, at: s.p(-0.95, 1.1, 0.08), font: 'display', weight: 900, italic: true, skew: -0.18, fill: '#F2F0EC', stroke: '#B71C1C', w: 0.8, hold: 0.36 });
    // silk web strands behind the slab
    s.at(0.4, () => {
      const strands: [number, number, number, number][] = [
        [-1.3, 1.0, 1.3, -0.4],
        [-1.2, -0.6, 1.25, 0.9],
        [-1.35, 0.25, 1.35, 0.3],
      ];
      strands.forEach(([x0, y0, x1, y1], i) => s.fx.beam(s.p(x0, y0, -0.25), s.p(x1, y1, -0.25), { color: '#F2F0EC', width: 0.012, duration: 0.5, intensity: 2.2, attack: 0.04, delay: i * 0.04 }));
      s.fx.light(s.p(0, 0.3, -0.1), { color: '#F2F0EC', intensity: 4, duration: 0.4 });
    });
  },

  // Roxas — Oathkeeper and Oblivion cross behind the slab; then the Twilight Town ritual: a sea-salt ice cream bar in sunset light.
  roxas: (s) => {
    // The light blade has swept wings and a seven-point charm. The dark
    // one has a barbed spine, a chain and an amethyst in the guard.
    const key = (parent: THREE.Object3D, dark: boolean) => {
      const m = parts(s, parent);
      const steel = dark ? '*#332C48' : '*#DFEDFF', trim = dark ? '#9B6ACA' : '*#FFC554';
      m.rod(steel, [0, -0.29, 0], [0, 1.23, 0], 0.041);
      m.rod(dark ? '#C698EE' : '#FFEFAC', [0, 0.05, 0.045], [0, 1.27, 0.045], 0.013, 0.009);
      for (const e of [-1, 1]) {
        m.cut(steel, [e * 0.091, -0.105, 0], [[0, 0], [e * 0.193, 0.068], [e * 0.166, -0.218], [0, -0.278], [e * 0.111, -0.166], [e * 0.139, -0.023]], 0.046);
        if (!dark) {
          for (let k = 0; k < 3; k++) m.ball(k % 2 ? '#94CEFF' : '#FCF8F1', [e * (0.079 + k * 0.05), 0.14 - k * 0.041, 0], [0.038, 0.148 - 0.017 * k, 0.021]).rotation.z = -e * (0.36 + k * 0.29);
        } else {
          for (let k = 0; k < 4; k++) m.rod(steel, [e * 0.029, 0.096 + k * 0.176, 0], [e * (0.16 - 0.021 * k), 0.213 + k * 0.176, 0], 0.036, 0.002);
        }
      }
      if (!dark) m.part(shapeGeo(starShape(0.135, 0.062, 7), 0.037), trim, [0, 0.04, 0.078]);
      else {
        m.box(trim, [0, 0, 0.023], [0.146, 0.146, 0.09]).rotation.z = Math.PI / 4;
        for (let i = 0; i < 9; i++) m.ring('*#AEAABE', [0.036 * Math.sin(i * 0.69), 0.09 + i * 0.108, 0.057], 0.037, 0.011).scale.y = 1.76;
      }
      m.ball(dark ? '#432376' : '#4194C6', [0, 0.016, 0.1], [0.044, 0.061, 0.027]);
      const dir = dark ? -1 : 1;
      m.rod(steel, [0, 1.2, 0], [dir * 0.225, 1.2, 0], 0.048);
      for (let i = 0; i < 3; i++) {
        const x = dir * (0.091 + i * 0.075);
        m.rod(trim, [x, 1.2, 0], [x + dir * 0.035, 1.08 - (i % 2) * 0.089, 0], 0.038, dark ? 0.004 : 0.019);
      }
    };
    const L = stage(s, -0.94, -0.42, -0.09);
    const R = stage(s, 0.94, -0.42, -0.19);
    const lp = pivot(s, L, 0, 0, 0, 0.13);
    const rp = pivot(s, R, 0, 0, 0, -0.13);
    key(lp, false);
    key(rp, true);
    popIn(s, L, 0, 0.13);
    popIn(s, R, 0.02, 0.13);
    s.tl.from(lp.rotation, { z: -2.35, duration: 0.23, ease: 'back.out(1.6)' }, 0);
    s.tl.from(rp.rotation, { z: 2.35, duration: 0.23, ease: 'back.out(1.6)' }, 0.02);
    s.tl.to(lp.rotation, { z: -0.89, duration: 0.24, ease: 'power2.inOut' }, 0.34);
    s.tl.to(rp.rotation, { z: 0.89, duration: 0.24, ease: 'power2.inOut' }, 0.34);
    s.at(0, () => s.fx.sfx('mythic_sword_draw', { volume: 0.35, rate: 1.2 }));
    s.at(0.24, () => {
      for (const e of [-1, 1]) glint(s, s.p(e * 1.15, 0.2, 0.15), { size: 0.3 });
      const x = s.p(0, 0.15, 0.1);
      sparks(s, x, { color: ['#FFFFFF', '#F4C542'], count: 14 });
      s.fx.light(x, { color: '#F4C542', intensity: 7, duration: 0.4 });
    });
    s.drop(L, 0.6, 0.15);
    s.drop(R, 0.6, 0.15);
    // sea-salt ice cream at the clock tower
    const ice = stage(s, 1.0, 0.41, 0.15);
    const bar = parts(s, ice);
    bar.rod('#EDBE83', [0, -0.39, 0], [0, 0, 0], 0.038).scale.z = 0.53;
    bar.cut('#6AC5ED', [0, 0.067, 0], [[-0.155, -0.28], [-0.155, 0.186], [-0.12, 0.257], [-0.068, 0.28], [0.071, 0.28], [0.119, 0.258], [0.155, 0.185], [0.155, -0.28]], 0.117);
    bar.box('#A8EDFF', [-0.087, 0.09, 0.062], [0.032, 0.394, 0.009]);
    bar.ball('#DEF9FF', [-0.051, 0.29, 0.061], [0.055, 0.018, 0.008]).rotation.z = 0.37;
    const bead = bar.ball('#8ADAFF', [0.083, -0.197, 0.027], [0.031, 0.024, 0.022]);
    popIn(s, ice, 0.5, 0.16);
    s.tl.fromTo(ice.rotation, { z: -0.39, y: 1.27 }, { z: 0.17, y: -0.26, duration: 0.42, ease: 'power2.out' }, 0.5);
    s.tl.to(bead.scale, { y: 0.062, duration: 0.17 }, 0.67);
    s.tl.to(bead.position, { y: -0.64, duration: 0.26, ease: 'power2.in' }, 0.84);
    s.at(0.5, () => {
      s.fx.sfx('rarity_rare', { volume: 0.3, rate: 1.5 });
      s.fx.light(s.p(1.0, 0.6, 0.4), { color: '#FF9A4A', intensity: 7, duration: 0.5 });
      glint(s, s.p(0.95, 0.8, 0.2), { size: 0.22, color: '#FFE6C4' });
    });
    s.drop(ice, 0.98, 0.2);
  },

  // Yasuo — "Hasagi!": the steel tempest spins up into a whirlwind beside the slab; then the scoreboard nobody asked for: 0/10.
  yasuo: (s) => {
    const base = s.p(0.98, -0.6, 0.1);
    // A tapering, leaning column with two wisps breaking free at the lip.
    const wind = { height: 0, angle: -1.6 };
    s.tl.to(wind, { height: 1, duration: 0.34, ease: 'power1.out' }, 0);
    s.tl.to(wind, { angle: 12.5, duration: 0.76, ease: 'none' }, 0);
    for (let i = 0; i < 3; i++) {
      const current = glowMat(s, i ? '#8DC9E9' : '#E5F8FF', { intensity: 1.6, opacity: i ? 0.46 : 0.67 });
      const funnel = rope(s, { n: 74, width: i ? 0.052 : 0.099, taper: 0.93, mat: current.material, at: (f, out) => {
        const h = (1 - f) * wind.height;
        const radius = (0.047 + 0.384 * Math.pow(h, 1.64)) * wind.height;
        const th = wind.angle - f * (i === 0 ? 17 : 10) + i * 2.094;
        s.p(0.98 + radius * Math.cos(th) + 0.12 * h, -0.86 + (1.73 - i * 0.069) * h, 0.07 + radius * Math.sin(th), out);
      } });
      s.drop(funnel, 0.45 + 0.053 * i, 0.19);
    }
    for (let i = 0; i < 5; i++) {
      s.at(i * 0.06, () =>
        burst(s, {
          count: 14,
          at: base.clone().addScaledVector(s.up, i * 0.3),
          ring: { radius: [0.1 + i * 0.06, 0.16 + i * 0.07], axis: 'y' },
          velocity: { dir: [0, 1, 0], cone: 0.2, speed: [0.6, 1.2], swirl: [4, 6] },
          life: [0.3, 0.5],
          size: [0.014, 0.026],
          color: ['#FFFFFF', '#CFE8F2', '#2C5AA0'],
          drag: 1,
          shape: 'spark',
          stretch: 0.08,
          intensity: 2.2,
        }),
      );
    }
    s.at(0, () => {
      s.fx.sfx('card_whoosh', { volume: 0.42, rate: 0.8 });
      smoke(s, base, { count: 6, color: ['#CFE8F2', '#9FB8C8'], opacity: [0.15, 0.25], spread: 0.2 });
    });
    s.at(0.3, () => {
      streaks(s, s.p(0.98, 0.4, 0.1), s.up, { count: 12, spread: [0.25, 0.3, 0.1], color: ['#FFFFFF', '#CFE8F2'] });
      s.fx.slash(s.p(0.98, 0.2, 0.25), { angle: Math.PI / 2, length: 1.5, width: 0.04, color: '#CFE8F2', duration: 0.28, intensity: 3 });
      s.fx.light(s.p(0.98, 0.2, 0.3), { color: '#CFE8F2', intensity: 7, duration: 0.35 });
    });
    word(s, 'HASAGI!', { t: 0.08, at: s.p(-0.1, 1.15, 0.05), font: 'display', weight: 900, italic: true, skew: -0.15, fill: '#EAF6FB', stroke: '#2C5AA0', w: 1.1, hold: 0.38 });
    // 0/10 at minute eight
    const kda = emblem(
      s,
      (c, w, h) => {
        c.fillStyle = 'rgba(14,15,18,0.8)';
        c.fillRect(0, 0, w, h);
        c.strokeStyle = '#C9A227';
        c.lineWidth = 3;
        c.strokeRect(2, 2, w - 4, h - 4);
        text(c, '0/10/0', { x: w * 0.5, y: h * 0.42, size: h * 0.42, font: 'mono', weight: 800, fill: '#FF5A4A' });
        text(c, '08:00', { x: w * 0.5, y: h * 0.8, size: h * 0.25, font: 'mono', weight: 600, fill: '#C9CCD1' });
      },
      { t: 0.5, w: 0.86, aspect: 0.45, at: s.p(-1.0, 0.75, 0.12), blend: 'alpha', hold: 0.36, pop: 0.1 },
    );
    void kda;
    s.at(0.5, () => s.fx.sfx('stat_tick', { volume: 0.4, rate: 0.6 }));
  },
  // A2 — the Type-40 blade comes round in one heavy sweep; then Berserk Mode: her frame overheats, red alarms and smoke.
  a2: (s) => {
    const S = stage(s, s.fit(0.879, 0.699), -0.441, 0.017);
    const pv = pivot(s, S, 0, 0, 0, 1.0);
    // Black box. Its six panels part in pairs as the red core overloads.
    const shell = stage(s, s.fit(-1.082, -0.897), 0.168, -0.011);
    const rotor = pivot(s, shell);
    const cell = parts(s, rotor);
    const steel = '*#776F76', dark = '*#242333', glow = '+#F4392C';
    const core = cell.part(new THREE.OctahedronGeometry(0.171), glow, [0, 0, 0]);
    core.scale.setScalar(0.274);
    s.tl.to(core.scale, { x: 1.284, y: 1.284, z: 1.284, duration: 0.16, ease: 'power2.in' }, 0.241);
    s.tl.to(core.rotation, { x: 2.682, y: 4.77, z: -0.938, duration: 0.541, ease: 'sine.inOut' }, 0.257);
    const vectors = [[0, 0, 1], [1, 0, 0], [0, 1, 0], [-1, 0, 0], [0, -1, 0], [0, 0, -1]] as const;
    for (const [k, vector] of vectors.entries()) {
      const rail = pivot(s, rotor);
      rail.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...vector));
      const lid = pivot(s, rail, 0, 0, 0.198);
      cell.box(dark, [0, 0, 0], [0.378, 0.378, 0.038], lid);
      cell.box(steel, [0, 0, 0.023], [0.335, 0.335, 0.013], lid);
      cell.box('#12131D', [0, 0, 0.034], [0.308, 0.308, 0.011], lid);
      cell.ring(steel, [0, 0, 0.046], 0.117, 0.014, lid);
      cell.ring(glow, [0, 0, 0.047], 0.077, 0.008, lid);
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2 + Math.PI * 0.25;
        cell.box('*#C8C1B5', [Math.cos(a) * 0.185, Math.sin(a) * 0.185, 0.047], [0.023, 0.023, 0.009], lid);
      }
      const pos = 0.268 + (k % 3) * 0.027;
      s.tl.to(lid.position, { z: 0.373, duration: 0.142, ease: 'back.out(1.533)' }, pos);
      s.tl.to(lid.rotation, { z: 1.571, duration: 0.264, ease: 'power2.inOut' }, pos + 0.105);
      s.tl.to(lid.position, { z: 0.198, duration: 0.112, ease: 'power2.in' }, 0.647 + (k % 3) * 0.019);
    }
    rotor.rotation.set(0.267, -0.631, -0.409);
    s.tl.to(rotor.rotation, { y: 3.655, x: -0.681, z: 0.33, duration: 0.709, ease: 'power2.inOut' }, 0.072);
    popIn(s, shell, 0.081, 0.178, s.fit(1.092, 0.75), 'power2.out');
    s.at(0.423, () => {
      const heat = core.getWorldPosition(new THREE.Vector3());
      sparks(s, heat, { color: ['#FF4654', '#FFC49B'], count: 13, speed: [0.78, 1.861] });
      s.fx.light(heat, { color: '#FF342C', intensity: 3.4, duration: 0.4, distance: 1.554 });
    });
    s.drop(shell, 0.785, 0.151);
    extrude(s, pv, [[-0.09, 0.04], [0.1, 0.04], [0.13, 0.95], [0.02, 1.12], [-0.09, 1.0]], solidMat(s, '#4A4D55', { metal: 0.9, rough: 0.35, emissive: '#C8102E', emissiveIntensity: 0.15 }), 0.04, 0.008);
    prop(s, new THREE.BoxGeometry(0.28, 0.05, 0.08), solidMat(s, '#1E1F24', { metal: 0.8, rough: 0.4 }), [0, 0, 0], pv);
    prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.26, 10), solidMat(s, '#141414', { metal: 0.3, rough: 0.7 }), [0, -0.15, 0], pv);
    const vents = parts(s, pv);
    vents.rod('*#B6C5CF', [-0.079, 0.045, 0.027], [-0.079, 0.998, 0.027], 0.019, 0.014);
    vents.rod('*#E1EDFA', [-0.079, 0.998, 0.027], [0.018, 1.119, 0.027], 0.014, 0.002);
    vents.ring('*#D6C7AB', [0.018, 0.175, 0.023], 0.071, 0.018);
    vents.ball('+#FF3221', [0.018, 0.175, 0.021], [0.045, 0.045, 0.031]);
    for (let i = 0; i < 7; i++) {
      const v = vents.box('+#F81E2B', [0.034, 0.316 + i * 0.094, 0.028], [0.103, 0.02, 0.013]);
      v.rotation.z = 0.46;
      s.tl.from(v.scale, { x: 0.001, duration: 0.07 }, 0.13 + i * 0.034);
      const hatch = pivot(s, pv, 0.076, 0.335 + i * 0.094, 0.04, 0.46);
      vents.box('*#453F49', [-0.047, 0, 0], [0.112, 0.033, 0.018], hatch);
      s.tl.to(hatch.rotation, { y: 1.36, duration: 0.099, ease: 'power2.out' }, 0.274 + i * 0.021);
      s.at(0.393 + i * 0.021, () => {
        smoke(s, worldOf(hatch, 0.012, 0, 0.016), { count: 3, size: [0.057, 0.136], rise: [0.381, 0.97], opacity: [0.23, 0.415], color: ['#BFBBC2', '#D18B8B'] });
      });
    }
    popIn(s, S, 0, 0.1, s.fit(1.187, 0.969), 'power3.out');
    s.tl.to(pv.rotation, { z: s.fit(-0.997, -0.616), y: 0.323, duration: 0.171, ease: 'power2.inOut' }, 0.067);
    const tip = pivot(s, pv, 0.022, 1.113, 0);
    let fade: ((t?: number) => void) | null = null;
    s.at(0.059, () => { fade = s.fx.trail(tip, { color: '#CFDBEE', width: 0.092, length: 10, intensity: 1.332 }); });
    s.at(0.257, () => fade?.(0.122));
    s.at(0.18, () => {
      const at = worldOf(pv, 0.012, 0.908, 0.025);
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 0.9 });
      s.fx.slash(at, { angle: 0.4, length: 2.2, width: 0.06, color: '#E8ECEF', duration: 0.3, intensity: 3.2, curve: 0.15 });
      sparks(s, at, { color: ['#FFFFFF', '#C9CCD1'], count: 14 });
      s.fx.shake(0.1);
    });
    s.tl.to(pv.rotation, { z: -0.129, y: -0.287, duration: 0.34, ease: 'power2.out' }, 0.31);
    s.drop(S, 0.72, 0.13);
    // Berserk Mode
    s.at(0.4, () => {
      s.fx.sfx('mythic_charge', { volume: 0.35, rate: 1.4 });
      s.fx.light(s.p(0.82, -0.07, 0.26), { color: '#FF1A1A', intensity: 6.5, duration: 0.5 });
      s.fx.shockwave(s.p(0, 0, 0.05), { facing: 'camera', color: '#FF2A2A', radius: 1.27, duration: 0.4, thickness: 0.039, intensity: 1.56 });
      sparks(s, s.p(-0.5, -0.6, 0.15), { color: ['#FFE2B0', '#FF3B3B'], count: 12, speed: [1.5, 3.5] });
      sparks(s, s.p(0.5, 0.5, 0.15), { color: ['#FFE2B0', '#FF3B3B'], count: 12, speed: [1.5, 3.5] });
      smoke(s, s.p(0, 0.6, 0.0), { count: 8, color: ['#3A3A3E', '#1E1E22'], opacity: [0.25, 0.4], spread: 0.5 });
    });
    const b = emblem(
      s,
      (c, w, h) => {
        c.fillStyle = 'rgba(14,15,18,0.75)';
        c.fillRect(0, h * 0.1, w, h * 0.8);
        c.fillStyle = '#C8102E';
        c.fillRect(0, h * 0.1, w * 0.04, h * 0.8);
        text(c, 'BERSERK MODE', { x: w * 0.53, y: h * 0.52, size: h * 0.46, font: 'mono', weight: 800, fill: '#FF4A4A', maxWidth: w * 0.88 });
      },
      { t: 0.42, w: 1.68, aspect: 0.18, px: 512, at: s.p(0, 1.12, 0.06), blend: 'alpha', hold: 0.4, pop: 0.06 },
    );
    s.tl.to(b.mat, { opacity: 0.7, duration: 0.087, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.5);
  },

  // Genji — three shuriken fan out on green trails; then the Dragonblade: a green dragon coils up around the slab. 竜神の剣を喰らえ!
  genji: (s) => {
    const shMat = solidMat(s, '#C9CED6', { metal: 0.95, rough: 0.2, emissive: '#7CFF4F', emissiveIntensity: 0.3 });
    for (let i = 0; i < 3; i++) {
      const st = prop(s, shapeGeo(starShape(0.157, 0.059, 4), 0.025), shMat);
      const rivet = parts(s, st);
      rivet.ring('*#465645', [0, 0, 0.016], 0.042, 0.011);
      rivet.ball('+#72FF4F', [0, 0, 0.024], [0.029, 0.029, 0.012]);
      faceCam(s, st);
      const to = s.p(1.96, 0.87 - i * 0.57, -0.07);
      fly(s, st, { from: s.p(-0.9, 0.3, -0.19), to, t: i * 0.04, dur: 0.22, ease: 'none', spin: [0, 0, 40], trail: { color: '#7CFF4F', width: 0.03, length: 8 } });
      s.drop(st, 0.3, 0.02);
    }
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.7 }));
    // Sample one helix for the spine, belly, dorsal fins and head. A fixed
    // length in world space keeps the whole curl visible at any frame rate.
    const pulse = { u: 0 };
    const serpent = stage(s, 0, 0);
    const dragon = parts(s, serpent);
    const skull = pivot(s, serpent);
    const jaw = pivot(s, skull, 0, -0.07, 0);
    dragon.ball('#47AB38', [0, 0, 0], [0.163, 0.118, 0.116], skull);
    dragon.cut('#89E550', [0.132, -0.016, 0.017], [[-0.034, 0.088], [0.097, 0.042], [0.245, 0.052], [0.283, -0.017], [0.217, -0.063], [0, -0.045]], 0.11, skull);
    dragon.rod('#86D857', [0, 0, 0], [0.243, -0.02, 0], 0.064, 0.021, jaw);
    for (const e of [-1, 1]) {
      dragon.rod('#F1FF90', [-0.017, 0.079, e * 0.063], [-0.26, 0.179, e * 0.099], 0.033, 0.003, skull);
      dragon.rod('#CCFF89', [-0.117, 0.122, e * 0.073], [-0.161, 0.21, e * 0.09], 0.02, 0.002, skull);
      dragon.ball('#132D2B', [0.096, 0.036, e * 0.083], [0.071, 0.043, 0.027], skull).rotation.z = -0.32;
      dragon.ball('+#FFEE57', [0.114, 0.036, e * 0.103], [0.031, 0.017, 0.012], skull);
      dragon.rod('#EBFFE6', [0.21, -0.062, e * 0.036], [0.185, -0.147, e * 0.036], 0.021, 0.002, skull);
      dragon.rod('#D2FD6C', [0.238, -0.02, e * 0.08], [0.102, -0.12, e * 0.169], 0.009, 0.012, skull);
      dragon.rod('#D2FD6C', [0.102, -0.12, e * 0.169], [-0.26, -0.167, e * 0.237], 0.012, 0.001, skull);
    }
    const fins = Array.from({ length: 10 }, (_, i) => {
      const fin = pivot(s, serpent);
      fin.visible = false;
      dragon.rod(i % 2 ? '#40C53A' : '#9EE142', [0, 0.023, 0], [-0.109, 0.175 - i * 0.007, 0], 0.07, 0.001, fin);
      return fin;
    });
    const trace = (u: number) => -Math.PI / 2 + u * Math.PI * 3.38;
    const setBone = (bone: THREE.Group, u: number) => {
      bone.visible = u > 0;
      const a = trace(u);
      bone.position.set(Math.cos(a) * 1.074, -0.893 + u * 1.72, -0.49 + Math.sin(a) * 0.296);
      bone.rotation.z = Math.atan2(1.72, -11.4 * Math.sin(a));
    };
    popIn(s, skull, 0.24, 0.085);
    s.tl.to(jaw.rotation, { z: -0.51, duration: 0.22, yoyo: true, repeat: 1 }, 0.47);
    s.tl.to(pulse, { u: 1, duration: 0.48, ease: 'sine.inOut', onUpdate: () => {
      setBone(skull, pulse.u);
      fins.forEach((fin, i) => setBone(fin, pulse.u - (i + 1) * 0.032));
    } }, 0.24);
    for (const [i, color] of ['#5DFF51', '#E4FF9E', '#28C760'].entries()) {
      const glow = glowMat(s, color, { intensity: i === 1 ? 2 : 1.4, opacity: i === 0 ? 0.67 : 0.94 });
      const body = rope(s, { n: 60, width: [0.19, 0.038, 0.047][i], taper: 0.97, mat: glow.material, at: (f, out) => {
        const u = Math.max(0, pulse.u - 0.47 * f), a = trace(u);
        const dy = (i === 0 ? 0 : i === 1 ? -0.055 : 0.072) * (1 - f) * Math.min(1, u * 18);
        s.p(1.074 * Math.cos(a), -0.893 + u * 1.72 + dy, -0.49 + Math.sin(a) * 0.296, out);
      } });
      s.drop(body, 0.79, 0.16);
    }
    s.drop(serpent, 0.79, 0.16);
    s.at(0.24, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 1.2 });
      s.fx.light(s.p(0, 0, -0.4), { color: '#7CFF4F', intensity: 5, duration: 0.6 });
    });
    s.at(0.66, () => {
      const top = s.p(0, 1.2, 0.1);
      sparks(s, top, { color: ['#E8FFD8', '#7CFF4F'], count: 18 });
      s.fx.slash(s.p(0.21, 0.19, -0.28), { angle: 0.5, length: 2.2, width: 0.04, color: '#B8FF9A', duration: 0.28, intensity: 3.4 });
    });
    word(s, '竜神の剣を喰らえ!', { t: 0.3, at: s.p(0, 1.15, 0.05), font: 'cjk', weight: 900, fill: '#E8FFD8', stroke: '#1E4D16', w: 1.5, hold: 0.42 });
  },

  // Deathstroke (Arkham) — the counter prompt flashes above his head… he counters you first; the combo meter racks up.
  'deathstroke-arkham': (s) => {
    const prompt = emblem(
      s,
      (c, w, h) => {
        glow(c, '#6FC3FF', 14, () => {
          c.strokeStyle = '#FFFFFF';
          c.lineWidth = w * 0.045;
          for (const [x, a] of [[0.3, -0.5], [0.5, 0], [0.7, 0.5]] as const) {
            c.save();
            c.translate(w * x, h * 0.85);
            c.rotate(a);
            c.beginPath();
            c.moveTo(0, 0);
            c.lineTo(-w * 0.05, -h * 0.25);
            c.lineTo(w * 0.04, -h * 0.4);
            c.lineTo(-w * 0.02, -h * 0.7);
            c.stroke();
            c.restore();
          }
        });
      },
      { t: 0, w: 0.69, aspect: 0.86, at: s.p(0, 1.12, 0.06), color: '#8FD3FF', hold: 0.22, pop: 0.06 },
    );
    s.tl.to(prompt.mat, { opacity: 0.25, duration: 0.04, yoyo: true, repeat: 3, ease: 'steps(1)' }, 0.06);
    s.at(0, () => s.fx.sfx('stat_tick', { volume: 0.4, rate: 1.4 }));
    // the counter: katana from the left, orange cut, hit-stop
    const S = stage(s, s.fit(-0.98, -0.871), -0.38, -0.18);
    const staff = stage(s, s.fit(1.07, 0.869), 0.16, -0.23);
    const shaft = pivot(s, staff, 0, 0, 0, 1.28);
    shaft.rotation.y = s.fit(0, 0.982);
    const kit = parts(s, shaft);
    kit.rod('*#697984', [0, -0.79, 0], [0, 0.79, 0], 0.038);
    kit.rod('#1E2A34', [0, -0.28, 0], [0, 0.28, 0], 0.051);
    for (const e of [-1, 1]) {
      kit.rod('*#D8652E', [0, e * 0.6, 0], [0, e * 0.84, 0], 0.049, 0.066);
      for (let k = 0; k < 3; k++) kit.ring('#FFD687', [0, e * (0.647 + 0.067 * k), 0], 0.058, 0.009).rotation.x = Math.PI / 2;
    }
    popIn(s, staff, 0.06, 0.16);
    s.tl.to(shaft.rotation, { z: 2.45, duration: 0.21, ease: 'power2.in' }, 0.15);
    s.tl.to(shaft.rotation, { z: 4.37, duration: 0.32, ease: 'power2.out' }, 0.36);
    s.drop(staff, 0.66, 0.17);
    const pv = pivot(s, S, 0, 0, 0, 0.6);
    sword(s, pv, { len: 1.59, w: 0.089, tip: 0.146, emissive: '#DEEFFF', glowI: 0.55, steel: '#D8DCE2', guard: 'bar', guardW: 0.21, guardColor: '#2F3A45', grip: '#E2661B', gripLen: 0.22 });
    pv.rotation.y = s.fit(0, 0.396);
    popIn(s, S, 0.22, 0.08, s.fit(1, 0.864));
    s.tl.to(pv.rotation, { z: -1.21, duration: 0.112, ease: 'power3.in' }, 0.248);
    s.tl.to(pv.rotation, { z: -0.18, duration: 0.28, ease: 'sine.out' }, 0.4);
    s.at(0.36, () => {
      const at = s.p(0.54, 0.165, -0.17);
      s.fx.sfx('clash_hit', { volume: 0.42, rate: 1.3 });
      s.fx.hitStop(0.04, 0.06);
      s.fx.slash(at, { angle: -0.55, length: 1.9, width: 0.04, color: '#FFB070', duration: 0.28, intensity: 3.4 });
      sparks(s, at, { color: ['#FFFFFF', '#E2661B'], count: 18, speed: [2, 5] });
      s.fx.shake(0.12);
    });
    s.drop(S, 0.7, 0.12);
    word(s, '12x COMBO', { t: 0.42, at: s.p(1.0, 0.85, 0.1), font: 'display', weight: 900, italic: true, skew: -0.15, fill: '#F2F2F0', stroke: '#E2661B', w: 1.04, hold: 0.37 });
  },

  // Killmonger — the heart-shaped herbs glow purple on the pedestal… and he burns them all; gold claws: "È questo il vostro re?!"
  killmonger: (s) => {
    // Each plant unfolds from a single stem. The fire catches at the
    // heart, blackens the petals and folds them down into the leaf bed.
    const N = 7;
    for (let i = 0; i < N; i++) {
      const a = Math.PI * (0.05 + (i / (N - 1)) * 0.9);
      const at = floorPt(s, Math.cos(a) * 0.942, Math.sin(a) * 0.506 + 0.058, 0.017);
      const stem = s.fx.add(new THREE.Group());
      stem.position.copy(at);
      stem.quaternion.copy(s.fx.camera.quaternion);
      const flower = parts(s, stem);
      const saffron = '#F07440';
      const purple = solidMat(s, '#9452F9', { emissive: '#802CEF', emissiveIntensity: 1.22, rough: 0.56 });
      const head = pivot(s, stem, 0.024 * Math.cos(a), 0.267 + 0.054 * Math.cos(3 * a), 0, (i - 3) * -0.07);
      const ignition = 0.28 + (N - 1 - i) * 0.033;
      flower.rod('#406538', [0, 0, 0], [head.position.x, head.position.y, 0], 0.013, 0.008);
      for (const sign of [-1, 1]) {
        flower.ball(sign > 0 ? '#649250' : '#406737', [sign * 0.064, 0.091, 0], [0.037, 0.094, 0.027]).rotation.z = -sign * 0.923;
        flower.ball('#87B956', [sign * 0.039, 0.047, 0.037], [0.021, 0.067, 0.019]).rotation.z = -sign * 1.157;
        flower.part(new THREE.SphereGeometry(0.068, 10, 7), purple, [sign * 0.052, 0.034, 0], head).scale.y = 1.159;
        const petal = flower.ball('#652C9A', [sign * 0.092, -0.027, 0.004], [0.029, 0.102, 0.042], head);
        petal.rotation.z = -sign * 0.241;
        s.tl.to(petal.rotation, { z: -sign * 1.123, duration: 0.147, ease: 'power2.out' }, i * 0.02 + 0.026);
      }
      flower.part(new THREE.ConeGeometry(0.113, 0.154, 9), purple, [0, -0.052, 0], head).rotation.z = Math.PI;
      const vein = flower.ball('+#DF92FE', [0, -0.031, 0.039], [0.039, 0.071, 0.039], head);
      const seed = flower.ball(saffron, [0, 0.071, 0.032], [0.031, 0.027, 0.031], head);
      popIn(s, stem, i * 0.019, 0.111, 1.094, 'power2.out');
      s.tl.to(purple.emissive, { r: 1, g: 0.146, b: 0.013, duration: 0.059 }, ignition);
      s.tl.to(purple.color, { r: 0.106, g: 0.036, b: 0.014, duration: 0.094 }, ignition);
      s.tl.to(purple, { emissiveIntensity: 0.152, duration: 0.114 }, ignition + 0.04);
      s.tl.to(vein.scale, { y: 0.003, duration: 0.078 }, ignition);
      s.tl.to(head.rotation, { x: 1.447, z: (i - 2) * 0.172, duration: 0.181, ease: 'power1.in' }, ignition);
      s.tl.to(stem.scale, { x: 0.459, y: 0.104, z: 0.327, duration: 0.188, ease: 'power1.in' }, ignition);
      s.at(ignition, () => {
        const flame = seed.getWorldPosition(new THREE.Vector3());
        embers(s, flame, { color: ['#FFB060', '#FF5A1A'], count: 8, spread: 0.08 });
        smoke(s, flame, { count: 2, color: ['#4A3A2A', '#2A1E16'], size: [0.1, 0.18], opacity: [0.25, 0.4] });
        s.fx.slash(flame, { color: '#FB720F', angle: 1.27 + 0.29 * (i % 3), length: 0.493, curve: 0.13, width: 0.131, duration: 0.257, intensity: 1.52 });
      });
      s.drop(stem, ignition + 0.173, 0.138);
    }
    s.at(0.28, () => {
      s.fx.sfx('vfx_flame', { volume: 0.38, rate: 1.2 });
      s.fx.light(floorPt(s, -0.7, 0.5, 0.19), { color: '#FF5B20', intensity: 5, duration: 0.31 });
    });
    s.at(0.43, () => s.fx.light(floorPt(s, 0.48, 0.4, 0.3), { color: '#FF7A2A', intensity: 7, duration: 0.32 }));
    // Grasp at the ashes before the gold claws spring clear of the fingertips.
    const wrist = stage(s, 0, 0);
    const panther = hand(s, wrist, '*#21212A');
    const metal = parts(s, panther.root);
    const gold = '*#EABA54';
    metal.rod('#1C1C29', [0, -0.483, 0], [0, -0.117, 0], 0.177, 0.093);
    for (let k = 0; k < 3; k++) {
      const band = metal.ring(gold, [0, -0.169 - k * 0.071, 0], 0.109 + k * 0.017, 0.012);
      band.rotation.set(Math.PI / 2, 0.294 * (k % 2 ? 1 : -1), 0);
    }
    const tips = [...panther.fingers, panther.thumb].map((digit, i) => {
      metal.rod(gold, [0, 0.021, 0], [0, 0.052, 0], 0.038, 0.039, digit.base);
      const nail = pivot(s, digit.end);
      metal.rod(gold, [0, -0.036, 0], [0, 0.084, 0.014], 0.034, 0.024, nail);
      metal.rod('*#FFE8AA', [0, 0.079, 0.013], [0, 0.186, 0.056], 0.027, 0.001, nail);
      const end = pivot(s, nail, 0, 0.186, 0.056);
      nail.scale.set(1, 0.043, 0.043);
      s.tl.to(nail.scale, { y: 1, z: 1, duration: 0.063, ease: 'power2.out' }, 0.379 + 0.013 * i);
      return end;
    });
    for (const sign of [-1, 1]) {
      metal.rod(gold, [0.108 * sign, 0.061, -0.041], [0, -0.086, -0.069], 0.019, 0.009);
      metal.rod(gold, [0.108 * sign, -0.008, -0.051], [0, -0.134, -0.054], 0.013, 0.007);
    }
    const close = { t: 0 };
    const x = s.fit(1.048, 0.837);
    const reap = () => {
      const t = close.t;
      const curl = t < 0.43 ? (0.43 - t) / 0.43 : (t - 0.43) / 0.57;
      panther.pose(0.037 + 0.731 * curl, 0.248 - 0.214 * curl, 0.264 + 0.667 * curl);
      panther.root.rotation.set(0.123 + t * 0.212, -3.667 + t * 1.792, 0.667 - 1.489 * t, 'ZXY');
      s.p(x - 0.077 + t * 0.091, -0.593 + Math.sin(t * Math.PI) * 1.011, 0.208, wrist.position);
    };
    reap();
    popIn(s, wrist, 0.256, 0.13, s.fit(1.628, 1.361), 'power2.out');
    s.tl.to(close, { t: 1, duration: 0.409, ease: 'sine.inOut', onUpdate: reap }, 0.259);
    for (const [k, tip] of tips.slice(0, 4).entries()) {
      let end: ((fade?: number) => void) | null = null;
      s.at(0.446 + k * 0.009, () => {
        glint(s, tip.getWorldPosition(new THREE.Vector3()), { color: '#FFF2C6', size: 0.079, life: 0.119 });
        end = s.fx.trail(tip, { color: '#FFD26D', width: 0.026, length: 10, intensity: 1.975 });
      });
      s.at(0.541 + k * 0.016, () => {
        sparks(s, tip.getWorldPosition(new THREE.Vector3()), { color: ['#FFFFFF', '#F3BB43'], count: 4, dir: dirOf(s, 0.193, -1), speed: [1.32, 3.125] });
      });
      s.at(0.677, () => end?.(0.156));
    }
    s.at(0.5, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.3 }));
    s.drop(wrist, 0.726, 0.144);
    word(s, 'È questo il vostro re?!', { t: 0.52, at: s.p(-0.1, 1.15, 0.05), font: 'display', weight: 800, italic: true, fill: '#F2EDE4', stroke: '#C9A227', w: 1.7, aspect: 0.16, hold: 0.4 });
  },

  // Caine — blind, so the door sensors chime around the frame like sonar; then the sword slides out of the cane in one clean draw.
  caine: (s) => {
    const sensors = [s.p(-0.62, 0.95, 0.12), s.p(0.62, 0.95, 0.12), s.p(0.62, -0.95, 0.12), s.p(-0.62, -0.95, 0.12)];
    const puck = solidMat(s, '#2A2A2E', { metal: 0.7, rough: 0.4 });
    const shades = stage(s, s.fit(-1.093, -0.852), 0.273, 0.148);
    const bridge = pivot(s, shades);
    const frames = parts(s, bridge);
    const rim = '*#F2C674';
    frames.rod(rim, [-0.437, 0.113, 0], [0.437, 0.113, 0], 0.013);
    frames.rod(rim, [-0.081, 0.044, 0], [0.081, 0.044, 0], 0.011);
    for (const sign of [-1, 1]) {
      const lens: [number, number][] = [[-0.189, 0.096], [-0.144, 0.134], [0.165, 0.134], [0.198, 0.071], [0.165, -0.066],
        [0.109, -0.117], [-0.041, -0.138], [-0.137, -0.09], [-0.18, -0.013]];
      const x = sign * 0.225;
      frames.cut(rim, [x, -0.002, 0.006], lens, 0.032).scale.x = sign;
      frames.cut('*#162239', [x, -0.002, 0.023], lens, 0.026).scale.set(sign * 0.952, 0.926, 1);
      frames.rod('*#93A2C0', [x + sign * 0.014, 0.103, 0.041], [x + sign * 0.147, 0.021, 0.041], 0.013, 0.004);
      frames.rod('*#8794B3', [x + sign * 0.076, 0.103, 0.043], [x + sign * 0.146, 0.058, 0.043], 0.006);
      const hinge = pivot(s, bridge, sign * 0.429, 0.089, -0.009);
      frames.ball(rim, [0, 0, 0], [0.022, 0.026, 0.024], hinge);
      frames.rod(rim, [0, 0, 0], [0, -0.016, -0.418], 0.016, 0.012, hinge);
      frames.rod('*#141621', [0, -0.016, -0.418], [0, -0.114, -0.549], 0.026, 0.015, hinge);
      hinge.rotation.y = sign * 1.276;
      s.tl.to(hinge.rotation, { y: -sign * 0.051, duration: 0.149, ease: 'back.out(1.412)' }, 0.039 + sign * 0.025);
    }
    bridge.rotation.set(-0.49, -0.863, -0.237);
    s.tl.to(bridge.rotation, { x: 0.194, y: 0.24, z: 0.133, duration: 0.284, ease: 'power2.out' }, 0);
    s.tl.to(bridge.rotation, { x: 0.116, y: -0.309, z: -0.084, duration: 0.373, ease: 'sine.inOut' }, 0.292);
    popIn(s, shades, 0, 0.16, s.fit(1.129, 0.836), 'power2.out');
    s.drop(shades, 0.689, 0.153);
    sensors.forEach((p, i) => {
      const g = s.fx.add(new THREE.Group());
      g.position.copy(p);
      const led = glowMat(s, '#FFD36B', { intensity: 0.376 });
      faceCam(s, g);
      prop(s, new THREE.CylinderGeometry(0.089, 0.089, 0.047, 18), puck, [0, 0, 0], g).rotation.x = Math.PI / 2;
      prop(s, new THREE.SphereGeometry(0.03, 12, 8), led.material, [0, 0, 0.03], g);
      const dial = parts(s, g);
      dial.ring('*#D6BD77', [0, 0, 0.021], 0.079, 0.009);
      for (let k = 0; k < 6; k++) {
        const a = k * TAU / 6;
        dial.box('*#C6B89C', [Math.cos(a) * 0.054, Math.sin(a) * 0.054, 0.026], [0.016, 0.007, 0.007]).rotation.z = a;
      }
      s.tl.to(led.intensity, { value: 4.428, duration: 0.038, ease: 'power1.in' }, 0.062 + i * 0.08);
      s.tl.to(led.intensity, { value: 0.117, duration: 0.214, ease: 'power2.out' }, 0.1 + i * 0.08);
      s.at(0.1 + i * 0.08, () => s.fx.sfx('stat_tick', { rate: 1.24 + i * 0.18, volume: 0.16 }));
      popIn(s, g, i * 0.03, 0.1);
      s.drop(g, 0.75, 0.15);
      s.at(0.1 + i * 0.08, () => s.fx.shockwave(p, { facing: 'camera', color: '#E8D9A8', radius: 0.4, duration: 0.35, thickness: 0.06, intensity: 1.6 }));
    });
    s.at(0.318, () => glint(s, worldOf(bridge, -0.281, 0.073, 0.048), { color: '#FFD771', size: 0.172 }));
    s.at(0.1, () => s.fx.sfx('synergy_link', { volume: 0.35, rate: 1.6 }));
    // the cane sword
    const S = stage(s, s.fit(1.123, 0.902), -0.411, 0.143);
    const pv = pivot(s, S, 0, 0, 0, 0.14);
    const sheath = pivot(s, pv);
    const scabbard = parts(s, sheath);
    scabbard.rod('*#22232B', [0, 0, 0], [0, 1.115, 0], 0.059, 0.047);
    scabbard.rod('*#B89343', [0, -0.016, 0], [0, 0.047, 0], 0.064, 0.066);
    scabbard.rod('#1E1626', [0, 1.115, 0], [0, 1.169, 0], 0.049, 0.06);
    const blade = pivot(s, pv);
    sword(s, blade, { len: 1.08, w: 0.065, tip: 0.14, taper: 0.3, steel: '#E0E4EA', emissive: '#F6F0D8', glowI: 0.5, guard: 'none', grip: '#1A1A1C', gripLen: 0.27, gripR: 0.047 });
    const grip = parts(s, blade);
    grip.ring('*#D6AE52', [0, -0.053, 0], 0.052, 0.012).rotation.x = Math.PI / 2;
    grip.part(new THREE.TorusGeometry(0.105, 0.043, 10, 24, Math.PI), '*#C39855', [-0.105, -0.29, 0]).rotation.z = Math.PI;
    grip.ball('#271E17', [-0.21, -0.29, 0], [0.047, 0.04, 0.047]);
    const tip = pivot(s, blade, 0, 1.08, 0);
    let fade: ((t?: number) => void) | null = null;
    s.at(0.492, () => { fade = s.fx.trail(tip, { color: '#FFDC91', width: 0.027, length: 10, intensity: 1.604 }); });
    s.at(0.692, () => fade?.(0.154));
    popIn(s, S, 0.2, 0.11, s.fit(1.116, 0.979), 'power2.out');
    s.tl.to(sheath.position, { y: 1.29, duration: 0.16, ease: 'power2.in' }, 0.36);
    s.drop(sheath, 0.46, 0.1);
    s.tl.to(pv.rotation, { z: 1.32, duration: 0.13, ease: 'power3.out' }, 0.52);
    s.tl.to(pv.rotation, { z: 0.19, duration: 0.24, ease: 'power2.out' }, 0.67);
    s.at(0.44, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 1.3 });
      glint(s, worldOf(blade, 0, 0.15, 0.03), { size: 0.26, color: '#FFE9A8' });
    });
    s.at(0.56, () => s.fx.slash(s.p(0.54, 0.11, -0.15), { angle: 0.25, length: 1.6, width: 0.025, color: '#FFE9A8', duration: 0.28, intensity: 3.4 }));
    s.drop(S, 0.9, 0.15);
  },

  // Aragorn — Andúril rises, its elvish runes kindling white: "Per Frodo!" Then the infamous kick: an orc helmet sails off the table.
  aragorn: (s) => {
    const S = stage(s, -0.95, -0.48, 0.14);
    const pv = pivot(s, S, 0, 0, 0, 0.1);
    const k = sword(s, pv, { len: 1.39, w: 0.113, tip: 0.185, taper: 0.15, steel: '#D8DEE6', emissive: '#BFE3FF', glowI: 0, guardW: 0.34, guardColor: '#8A8F98', grip: '#3F2E22', gripLen: 0.26 });
    const inlay = parts(s, pv);
    inlay.rod('*#B48945', [0, -0.261, 0], [0, -0.328, 0], 0.04, 0.056);
    inlay.ring('*#D8E5ED', [0, -0.36, 0], 0.058, 0.016);
    for (const e of [-1, 1]) {
      inlay.rod('*#BAC8D4', [0.07 * e, 0, 0], [e * 0.255, -0.063, 0], 0.045, 0.009);
      inlay.box('*#CFAC6D', [e * 0.166, -0.029, 0], [0.044, 0.069, 0.064]).rotation.z = -e * 0.29;
    }
    inlay.rod('*#6A7984', [0, 0.063, 0.014], [0, 1.19, 0.014], 0.026, 0.016);
    const runes = plane(
      s,
      pv,
      (c, w, h) => {
        c.strokeStyle = '#FFFFFF';
        c.lineWidth = w * 0.25;
        for (let i = 0; i < 9; i++) {
          const y = h * (0.06 + i * 0.1);
          c.beginPath();
          c.moveTo(w * 0.5, y);
          c.quadraticCurveTo(w * (0.2 + (i % 3) * 0.3), y + h * 0.03, w * 0.5, y + h * 0.07);
          c.stroke();
        }
      },
      { w: 0.044, aspect: 23, px: 48, color: '#BFE3FF', opacity: 0, at: [0, 0.609, 0.044] },
    );
    popIn(s, S, 0, 0.12);
    s.tl.to(runes.mat, { opacity: 1, duration: 0.18 }, 0.1);
    s.tl.to(k.steel, { emissiveIntensity: 0.72, duration: 0.18 }, 0.1);
    s.at(0.1, () => {
      s.fx.sfx('rarity_rare', { volume: 0.35, rate: 0.9 });
      s.fx.light(worldOf(pv, 0, 0.7, 0.1), { color: '#BFE3FF', intensity: 9, duration: 0.5 });
      glint(s, worldOf(pv, 0, 1.39, 0.03), { size: 0.3 });
    });
    word(s, 'Per Frodo!', { t: 0.16, at: s.p(0, 1.15, 0.05), font: 'serif', weight: 700, italic: true, fill: '#EEF2EA', stroke: '#3F4A35', halo: '#BFE3FF', w: 1.2, hold: 0.36 });
    s.drop(S, 0.6, 0.15);
    // the kick
    const from = floorPt(s, 0.93, 0.39).addScaledVector(s.up, 0.232);
    const helm = s.fx.add(new THREE.Group());
    faceCam(s, helm);
    const skull = pivot(s, helm, 0, 0, 0, -0.16);
    const iron = parts(s, skull);
    iron.ball('*#735F4A', [0, 0.046, 0], [0.241, 0.214, 0.227]);
    iron.ball('#1C1C1B', [0, -0.04, 0.035], [0.208, 0.184, 0.218]);
    iron.ring('*#A7957D', [0, 0.047, 0], 0.239, 0.018).rotation.x = Math.PI / 2;
    iron.rod('*#80725C', [0, 0.25, 0], [0, 0.362, 0], 0.053, 0.003);
    for (const e of [-1, 1]) {
      iron.cut('*#706555', [e * 0.128, -0.105, 0.189], [[0, 0], [e * 0.1, 0.066], [e * 0.12, -0.138], [e * 0.061, -0.202], [e * 0.019, -0.131]], 0.055).rotation.y = e * 0.46;
      iron.box('#C7BE9F', [e * 0.114, 0.04, 0.219], [0.18, 0.034, 0.052]).rotation.z = 0.27 * e;
      iron.ball('*#BBA991', [e * 0.166, -0.084, 0.223], [0.023, 0.023, 0.013]);
    }
    iron.rod('*#877866', [0, 0.176, 0.192], [0, -0.124, 0.262], 0.039, 0.025);
    popIn(s, skull, 0.26, 0.11);
    fly(s, helm, { from, to: s.p(2.31, 0.81, 0.18), t: 0.5, dur: 0.43, arc: 0.51, ease: 'none' });
    helm.visible = true;
    s.tl.to(skull.rotation, { z: -TAU * 1.22, y: 2.8, x: -0.8, duration: 0.43, ease: 'none' }, 0.5);
    s.at(0.5, () => {
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.1 });
      sparks(s, from, { color: ['#FFF4E0', '#C9CCD1'], count: 12, speed: [1.5, 3.5] });
      s.fx.shake(0.1);
    });
    s.drop(helm, 0.89, 0.085);
  },

};

export default SET;
