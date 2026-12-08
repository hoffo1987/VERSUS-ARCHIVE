import * as THREE from 'three/webgpu';
import {
  type Draw,
  type SignatureSet,
  burst,
  canvasTex,
  emblem,
  embers,
  flakes,
  fly,
  glint,
  glow,
  glowMat,
  poly,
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
import { TAU, Y_AXIS, card, dirOf, extrude, faceCam, floorPt, pivot, plane, rope, strip, rrect, stage, sword, whip, worldOf } from './delta-slash';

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
      { w: 0.3, aspect: 1.4, blend: 'alpha' },
    );
    popIn(s, cnd.g, 0, 0.1);
    s.tl.to(cnd.mesh.scale, { x: 0.95, duration: 0.05, yoyo: true, repeat: 3 }, 0.05);
    whip(s, [s.p(-1.0, -0.2, 0.3), s.p(-0.6, 1.1, 0.35), s.p(0.6, 0.9, 0.35), candleAt.clone().addScaledVector(s.toCam, 0.1)], { t: 0.04, dur: 0.2, color: '#C9A06A', width: 0.05, length: 16, intensity: 2.2 });
    s.at(0.24, () => {
      s.fx.sfx('mythic_snap', { volume: 0.5, rate: 0.95 });
      glint(s, candleAt, { size: 0.3 });
      sparks(s, candleAt, { color: ['#FFE2A8', '#FF9A3A'], count: 18, speed: [1.5, 4] });
      s.fx.light(candleAt, { color: '#FFB347', intensity: 8, duration: 0.3 });
    });
    s.tl.to(cnd.mat, { opacity: 0, duration: 0.05 }, 0.25);
    // the pickup
    const h = card(s, candleAt.clone(), pixelHeart, { w: 0.26, blend: 'alpha', opacity: 0 });
    h.tex.magFilter = THREE.NearestFilter;
    s.tl.set(h.mat, { opacity: 1 }, 0.26);
    const land = floorPt(s, 1.05, 0.3).addScaledVector(s.up, 0.1);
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
    const tilt = -0.12;
    g.quaternion.copy(s.fx.camera.quaternion);
    g.rotateZ(Math.PI + tilt);
    const tip = floorPt(s, 1.02, 0.3);
    const rest = tip.clone().addScaledVector(dirOf(s, Math.sin(tilt), Math.cos(tilt)), 1.28 * 0.62);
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
        { w: 0.6, aspect: 0.8, blend: 'alpha', opacity: 0 },
      );
      const t0 = 0.3 + i * 0.09;
      s.tl.set(f.mat, { opacity: 1 }, t0);
      if (!last) s.tl.set(f.mat, { opacity: 0 }, t0 + 0.09);
      else s.tl.fromTo(f.mesh.scale, { x: 1.35, y: 1.35 }, { x: 1, y: 1, duration: 0.12, ease: 'back.out(2.5)', immediateRender: false }, t0);
    });
    s.drop(C, 0.92, 0.2);
    s.at(0.6, () => s.fx.sfx('stat_tick', { volume: 0.45, rate: 1.2 }));
  },

  // Baiken — a blast comes in, her katana parries it with a ringing flash (妖斬扇), and the counter-cut answers in pink.
  baiken: (s) => {
    const S = stage(s, -0.9, -0.4, 0.2);
    const pv = pivot(s, S, 0, 0, 0, -0.35);
    sword(s, pv, { len: 1.0, w: 0.06, curve: 0.04, tip: 0.1, guard: 'disc', guardW: 0.12, guardColor: '#C62828', grip: '#E0569B', gripLen: 0.22 });
    popIn(s, S, 0, 0.1);
    const hit = worldOf(pv, 0, 0.7, 0.05);
    const shot = prop(s, new THREE.SphereGeometry(0.06, 12, 10), glowMat(s, '#FF7A3A', { intensity: 3 }).material);
    fly(s, shot, { from: s.p(2.2, 0.3, 0.3), to: hit, t: 0, dur: 0.14, ease: 'none', trail: { color: '#FF7A3A', width: 0.06 } });
    s.drop(shot, 0.15, 0.02);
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
      const at = s.p(0.6, 0.2, 0.28);
      s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 1.4 });
      s.fx.slash(at, { angle: 0.35, length: 2.0, width: 0.035, color: '#FF8AC0', duration: 0.3, intensity: 3.4, curve: -0.1 });
      flakes(s, at, { color: ['#F7B6D2', '#E0569B', '#FFFFFF'], shape: 'feather', count: 14, speed: [0.8, 2], gravity: 0.6, size: [0.04, 0.07] });
    });
    s.at(0.55, () => smoke(s, s.p(-1.0, 0.95, 0.1), { count: 4, color: ['#C9CCD1', '#9EA3A9'], size: [0.07, 0.13], rise: [0.2, 0.5], opacity: [0.2, 0.32] }));
    s.drop(S, 0.75, 0.15);
  },

  // Arbiter — active camo shimmers off with a hex flicker, then the two-pronged energy sword ignites and swipes: "Were it so easy."
  arbiter: (s) => {
    const camo = s.p(-0.98, 0.0, 0.1);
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
    const S = stage(s, -0.95, -0.3, 0.16);
    const pv = pivot(s, S, 0, 0, 0, 0.4);
    prop(s, new THREE.BoxGeometry(0.22, 0.1, 0.06), solidMat(s, '#3A3F48', { metal: 0.8, rough: 0.35 }), [0, -0.02, 0], pv);
    const blade = pivot(s, pv, 0, 0, 0);
    const plasma = glowMat(s, '#4FC3F7', { intensity: 2.8 }).material;
    for (const e of [-1, 1]) extrude(s, blade, [[e * 0.06, 0], [e * 0.11, 0.0], [e * 0.07, 0.42], [e * 0.015, 0.78], [e * 0.03, 0.4]], plasma, 0.02);
    blade.scale.set(1, 0.001, 1);
    popIn(s, S, 0.2, 0.1);
    s.tl.to(blade.scale, { y: 1, duration: 0.1, ease: 'power2.out' }, 0.24);
    s.at(0.24, () => {
      s.fx.sfx('mythic_laser', { volume: 0.35, rate: 1.5 });
      s.fx.light(worldOf(pv, 0, 0.4, 0.1), { color: '#4FC3F7', intensity: 9, duration: 0.6 });
    });
    s.tl.to(pv.rotation, { z: -1.1, duration: 0.1, ease: 'power3.in' }, 0.42);
    s.at(0.5, () => {
      const at = s.p(0.1, 0.35, 0.3);
      s.fx.slash(at, { angle: -0.6, length: 2.1, width: 0.04, color: '#7FDBFF', duration: 0.3, intensity: 3.4 });
      sparks(s, at, { color: ['#FFFFFF', '#4FC3F7'], count: 14 });
    });
    word(s, 'Were it so easy.', { t: 0.52, at: s.p(0.15, 1.15, 0.05), font: 'serif', italic: true, weight: 700, fill: '#DDEFFA', halo: '#4FC3F7', w: 1.4, aspect: 0.18, hold: 0.38 });
    s.drop(S, 0.86, 0.12);
  },

  // Hornet — "SHAW!": the needle flies out on its silk thread, bites, and is yanked back; silk strands web the frame behind her.
  hornet: (s) => {
    const root = s.p(-0.75, 0.1, 0.2);
    const needle = s.fx.add(new THREE.Group());
    prop(s, new THREE.CylinderGeometry(0.012, 0.004, 0.42, 8), solidMat(s, '#E9E6E0', { metal: 0.9, rough: 0.2 }), [0, 0, 0], needle);
    prop(s, new THREE.TorusGeometry(0.03, 0.008, 6, 12), solidMat(s, '#E9E6E0', { metal: 0.9, rough: 0.2 }), [0, -0.22, 0], needle);
    const target = s.p(1.25, 0.45, 0.25);
    needle.quaternion.setFromUnitVectors(Y_AXIS, target.clone().sub(root).normalize());
    fly(s, needle, { from: root, to: target, t: 0, dur: 0.14, ease: 'power3.out', onArrive: () => sparks(s, target, { color: ['#FFFFFF', '#F2F0EC'], count: 10, speed: [1, 3] }) });
    fly(s, needle, { from: target, to: root, t: 0.36, dur: 0.12, ease: 'power3.in' });
    s.drop(needle, 0.5, 0.04);
    const silk = glowMat(s, '#F2F0EC', { intensity: 1.6 });
    const thread = rope(s, {
      n: 12,
      width: 0.012,
      taper: 0,
      mat: silk.material,
      at: (f, out) => {
        out.copy(root).lerp(needle.position, f);
        out.addScaledVector(s.up, -Math.sin(f * Math.PI) * 0.06);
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
    const key = (parent: THREE.Object3D, body: string, accent: string) => {
      const m = solidMat(s, body, { metal: 0.85, rough: 0.25 });
      const a = solidMat(s, accent, { metal: 0.9, rough: 0.25 });
      prop(s, new THREE.BoxGeometry(0.035, 0.85, 0.03), m, [0, 0.42, 0], parent);
      prop(s, new THREE.BoxGeometry(0.16, 0.05, 0.03), a, [0.08, 0.78, 0], parent);
      prop(s, new THREE.BoxGeometry(0.05, 0.12, 0.03), a, [0.14, 0.72, 0], parent);
      prop(s, new THREE.TorusGeometry(0.1, 0.018, 6, 16, Math.PI), a, [0, 0, 0], parent).rotation.z = Math.PI;
      prop(s, new THREE.CylinderGeometry(0.025, 0.025, 0.18, 8), m, [0, -0.08, 0], parent);
    };
    const L = stage(s, -0.92, -0.55, 0.1);
    const R = stage(s, 0.92, -0.55, 0.1);
    const lp = pivot(s, L, 0, 0, 0, 0.35);
    const rp = pivot(s, R, 0, 0, 0, -0.35);
    key(lp, '#E6E8EE', '#F4C542');
    key(rp, '#1A1A1E', '#5A1A2A');
    popIn(s, L, 0, 0.14);
    popIn(s, R, 0.04, 0.14);
    s.tl.from(lp.rotation, { z: -2.2, duration: 0.22, ease: 'back.out(1.8)' }, 0);
    s.tl.from(rp.rotation, { z: 2.2, duration: 0.22, ease: 'back.out(1.8)' }, 0.04);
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
    const ice = card(
      s,
      s.p(1.0, 0.55, 0.15),
      (c, w, h) => {
        c.fillStyle = '#D9B98A';
        c.fillRect(w * 0.44, h * 0.62, w * 0.12, h * 0.34);
        rrect(c, w * 0.26, h * 0.06, w * 0.48, h * 0.6, w * 0.2);
        c.fillStyle = '#8FD3F5';
        c.fill();
        c.fillStyle = '#C8EEFF';
        c.fillRect(w * 0.34, h * 0.14, w * 0.08, h * 0.4);
        c.strokeStyle = '#3A7FB0';
        c.lineWidth = 3;
        rrect(c, w * 0.26, h * 0.06, w * 0.48, h * 0.6, w * 0.2);
        c.stroke();
      },
      { w: 0.26, aspect: 1.5, blend: 'alpha', opacity: 0 },
    );
    s.tl.set(ice.mat, { opacity: 1 }, 0.5);
    popIn(s, ice.g, 0.5, 0.16);
    s.tl.to(ice.mesh.rotation, { z: 0.15, duration: 0.12, yoyo: true, repeat: 1, ease: 'sine.inOut' }, 0.66);
    s.at(0.5, () => {
      s.fx.sfx('rarity_rare', { volume: 0.3, rate: 1.5 });
      s.fx.light(s.p(1.0, 0.6, 0.4), { color: '#FF9A4A', intensity: 7, duration: 0.5 });
      glint(s, s.p(0.95, 0.8, 0.2), { size: 0.22, color: '#FFE6C4' });
    });
    s.drop(ice.g, 0.98, 0.2);
  },

  // Yasuo — "Hasagi!": the steel tempest spins up into a whirlwind beside the slab; then the scoreboard nobody asked for: 0/10.
  yasuo: (s) => {
    const base = s.p(0.98, -0.6, 0.1);
    for (let i = 0; i < 5; i++) {
      s.at(i * 0.06, () =>
        burst(s, {
          count: 26,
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
        text(c, '08:00', { x: w * 0.5, y: h * 0.8, size: h * 0.2, font: 'mono', weight: 600, fill: '#C9CCD1' });
      },
      { t: 0.5, w: 0.5, aspect: 0.45, at: s.p(-1.0, 0.75, 0.12), blend: 'alpha', hold: 0.36, pop: 0.1 },
    );
    void kda;
    s.at(0.5, () => s.fx.sfx('stat_tick', { volume: 0.4, rate: 0.6 }));
  },
  // A2 — the Type-40 blade comes round in one heavy sweep; then Berserk Mode: her frame overheats, red alarms and smoke.
  a2: (s) => {
    const S = stage(s, 0.95, -0.55, 0.1);
    const pv = pivot(s, S, 0, 0, 0, 1.0);
    extrude(s, pv, [[-0.09, 0.04], [0.1, 0.04], [0.13, 0.95], [0.02, 1.12], [-0.09, 1.0]], solidMat(s, '#4A4D55', { metal: 0.9, rough: 0.35, emissive: '#C8102E', emissiveIntensity: 0.15 }), 0.04, 0.008);
    prop(s, new THREE.BoxGeometry(0.28, 0.05, 0.08), solidMat(s, '#1E1F24', { metal: 0.8, rough: 0.4 }), [0, 0, 0], pv);
    prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.26, 10), solidMat(s, '#141414', { metal: 0.3, rough: 0.7 }), [0, -0.15, 0], pv);
    popIn(s, S, 0, 0.1);
    s.tl.to(pv.rotation, { z: -1.1, duration: 0.14, ease: 'power3.in' }, 0.08);
    s.at(0.18, () => {
      const at = s.p(0.35, 0.0, 0.28);
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 0.9 });
      s.fx.slash(at, { angle: 0.4, length: 2.2, width: 0.06, color: '#E8ECEF', duration: 0.3, intensity: 3.2, curve: 0.15 });
      sparks(s, at, { color: ['#FFFFFF', '#C9CCD1'], count: 14 });
      s.fx.shake(0.1);
    });
    s.drop(S, 0.5, 0.12);
    // Berserk Mode
    s.at(0.4, () => {
      s.fx.sfx('mythic_charge', { volume: 0.35, rate: 1.4 });
      s.fx.light(s.center.clone().addScaledVector(s.toCam, 0.4), { color: '#FF1A1A', intensity: 10, duration: 0.5 });
      s.fx.shockwave(s.p(0, 0, 0.05), { facing: 'camera', color: '#FF2A2A', radius: 1.3, duration: 0.4, thickness: 0.05, intensity: 2 });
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
      { t: 0.42, w: 1.25, aspect: 0.16, px: 512, at: s.p(0, 1.12, 0.06), blend: 'alpha', hold: 0.4, pop: 0.06 },
    );
    s.tl.to(b.mat, { opacity: 0.3, duration: 0.04, yoyo: true, repeat: 5, ease: 'steps(1)' }, 0.5);
  },

  // Genji — three shuriken fan out on green trails; then the Dragonblade: a green dragon coils up around the slab. 竜神の剣を喰らえ!
  genji: (s) => {
    const shMat = solidMat(s, '#C9CED6', { metal: 0.95, rough: 0.2, emissive: '#7CFF4F', emissiveIntensity: 0.3 });
    for (let i = 0; i < 3; i++) {
      const st = prop(s, shapeGeo(starShape(0.09, 0.03, 4), 0.012), shMat);
      faceCam(s, st);
      const to = s.p(2.2, 0.75 - i * 0.45, 0.3);
      fly(s, st, { from: s.p(-0.9, 0.3, 0.3), to, t: i * 0.04, dur: 0.22, ease: 'none', spin: [0, 0, 40], trail: { color: '#7CFF4F', width: 0.03, length: 8 } });
      s.drop(st, 0.3, 0.02);
    }
    s.at(0, () => s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.7 }));
    // the dragon spirit
    const st = { u: 0 };
    const head = (out: THREE.Vector3) => {
      const a = -Math.PI / 2 + st.u * TAU * 1.3;
      s.p(Math.cos(a) * 1.0, -0.85 + st.u * 2.0, -0.12 + Math.sin(a) * 0.3, out);
    };
    s.tl.to(st, { u: 1, duration: 0.42, ease: 'power1.in' }, 0.24);
    const body = strip(s, { n: 26, width: 0.15, taper: 0.85, mat: glowMat(s, '#7CFF4F', { intensity: 1.8, opacity: 0.55 }).material, head, side: s.toCam });
    s.drop(body, 0.78, 0.16);
    s.at(0.24, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 1.2 });
      s.fx.light(s.p(0, 0, -0.4), { color: '#7CFF4F', intensity: 5, duration: 0.6 });
    });
    s.at(0.66, () => {
      const top = s.p(0, 1.2, 0.1);
      sparks(s, top, { color: ['#E8FFD8', '#7CFF4F'], count: 18 });
      s.fx.slash(s.p(0, 0.1, 0.3), { angle: 0.5, length: 2.2, width: 0.04, color: '#B8FF9A', duration: 0.28, intensity: 3.4 });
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
      { t: 0, w: 0.5, aspect: 0.9, at: s.p(0, 1.12, 0.06), color: '#8FD3FF', hold: 0.22, pop: 0.06 },
    );
    s.tl.to(prompt.mat, { opacity: 0.25, duration: 0.04, yoyo: true, repeat: 3, ease: 'steps(1)' }, 0.06);
    s.at(0, () => s.fx.sfx('stat_tick', { volume: 0.4, rate: 1.4 }));
    // the counter: katana from the left, orange cut, hit-stop
    const S = stage(s, -0.95, -0.4, 0.15);
    const pv = pivot(s, S, 0, 0, 0, 0.6);
    sword(s, pv, { len: 0.95, w: 0.06, tip: 0.1, steel: '#D8DCE2', guard: 'bar', guardW: 0.14, guardColor: '#2F3A45', grip: '#E2661B', gripLen: 0.22 });
    popIn(s, S, 0.22, 0.08);
    s.tl.to(pv.rotation, { z: -1.3, duration: 0.1, ease: 'power4.in' }, 0.28);
    s.at(0.36, () => {
      const at = s.p(0.55, 0.15, 0.28);
      s.fx.sfx('clash_hit', { volume: 0.42, rate: 1.3 });
      s.fx.hitStop(0.04, 0.06);
      s.fx.slash(at, { angle: -0.55, length: 1.9, width: 0.04, color: '#FFB070', duration: 0.28, intensity: 3.4 });
      sparks(s, at, { color: ['#FFFFFF', '#E2661B'], count: 18, speed: [2, 5] });
      s.fx.shake(0.12);
    });
    s.drop(S, 0.7, 0.12);
    word(s, '12x COMBO', { t: 0.42, at: s.p(1.0, 0.85, 0.1), font: 'display', weight: 900, italic: true, skew: -0.15, fill: '#F2F2F0', stroke: '#E2661B', w: 0.8, hold: 0.36 });
  },

  // Killmonger — the heart-shaped herbs glow purple on the pedestal… and he burns them all; gold claws: "È questo il vostro re?!"
  killmonger: (s) => {
    const herb = canvasTex(
      s,
      (c, w, h) =>
        glow(c, '#B06BFF', 10, () => {
          c.strokeStyle = '#3A5A2A';
          c.lineWidth = w * 0.06;
          c.beginPath();
          c.moveTo(w / 2, h);
          c.lineTo(w / 2, h * 0.5);
          c.stroke();
          c.fillStyle = '#9A4BFF';
          c.beginPath();
          c.moveTo(w / 2, h * 0.58);
          c.bezierCurveTo(w * 0.06, h * 0.36, w * 0.14, h * 0.04, w / 2, h * 0.2);
          c.bezierCurveTo(w * 0.86, h * 0.04, w * 0.94, h * 0.36, w / 2, h * 0.58);
          c.fill();
        }),
      64,
      1.5,
    );
    const N = 7;
    const spots: THREE.Vector3[] = [];
    for (let i = 0; i < N; i++) {
      const a = Math.PI * (0.05 + (i / (N - 1)) * 0.9);
      const at = floorPt(s, Math.cos(a) * 0.95, Math.sin(a) * 0.45 + 0.05, 0).addScaledVector(s.up, 0.12);
      spots.push(at);
      const f = card(s, at.addScaledVector(s.up, 0.05), herb, { w: 0.24, aspect: 1.5, blend: 'alpha' });
      popIn(s, f.g, i * 0.02, 0.14);
      s.tl.to(f.mat.color, { r: 0.25, g: 0.1, b: 0.05, duration: 0.2 }, 0.3);
      s.drop(f.g, 0.55, 0.15);
    }
    s.at(0.28, () => {
      s.fx.sfx('vfx_flame', { volume: 0.38, rate: 1.2 });
      for (const p of spots) {
        embers(s, p, { color: ['#FFB060', '#FF5A1A'], count: 8, spread: 0.08 });
        smoke(s, p, { count: 2, color: ['#4A3A2A', '#2A1E16'], size: [0.1, 0.18], opacity: [0.25, 0.4] });
      }
      s.fx.light(floorPt(s, 0, 0.4, 0.3), { color: '#FF7A2A', intensity: 9, duration: 0.5 });
    });
    // gold claws
    s.at(0.5, () => {
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 1.3 });
      for (let k = -1; k <= 1; k++) s.fx.slash(s.p(0.9 + k * 0.1, 0.2 + k * 0.06, 0.28), { angle: -1.1, length: 0.9, width: 0.025, color: '#FFD86A', duration: 0.28, intensity: 3.4, delay: (k + 1) * 0.02 });
      sparks(s, s.p(0.9, 0.2, 0.3), { color: ['#FFFFFF', '#C9A227'], count: 12 });
    });
    word(s, 'È questo il vostro re?!', { t: 0.52, at: s.p(-0.1, 1.15, 0.05), font: 'display', weight: 800, italic: true, fill: '#F2EDE4', stroke: '#C9A227', w: 1.7, aspect: 0.16, hold: 0.4 });
  },

  // Caine — blind, so the door sensors chime around the frame like sonar; then the sword slides out of the cane in one clean draw.
  caine: (s) => {
    const sensors = [s.p(-0.62, 0.95, 0.12), s.p(0.62, 0.95, 0.12), s.p(0.62, -0.95, 0.12), s.p(-0.62, -0.95, 0.12)];
    const puck = solidMat(s, '#2A2A2E', { metal: 0.7, rough: 0.4 });
    const led = glowMat(s, '#C9A227', { intensity: 0.5 });
    sensors.forEach((p, i) => {
      const g = s.fx.add(new THREE.Group());
      g.position.copy(p);
      faceCam(s, g);
      prop(s, new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16), puck, [0, 0, 0], g).rotation.x = Math.PI / 2;
      prop(s, new THREE.SphereGeometry(0.018, 8, 6), led.material, [0, 0, 0.02], g);
      popIn(s, g, i * 0.03, 0.1);
      s.drop(g, 0.75, 0.15);
      s.at(0.1 + i * 0.08, () => s.fx.shockwave(p, { facing: 'camera', color: '#E8D9A8', radius: 0.4, duration: 0.35, thickness: 0.06, intensity: 1.6 }));
    });
    s.tl.to(led.intensity, { value: 3, duration: 0.05, yoyo: true, repeat: 7 }, 0.1);
    s.at(0.1, () => s.fx.sfx('synergy_link', { volume: 0.35, rate: 1.6 }));
    // the cane sword
    const S = stage(s, 0.95, -0.5, 0.15);
    const pv = pivot(s, S, 0, 0, 0, 0.15);
    const caneM = solidMat(s, '#1A1A1C', { metal: 0.4, rough: 0.35 });
    const sheath = prop(s, new THREE.CylinderGeometry(0.025, 0.022, 0.8, 10), caneM, [0, 0.4, 0], pv);
    const blade = pivot(s, pv, 0, 0, 0);
    sword(s, blade, { len: 0.75, w: 0.035, tip: 0.07, taper: 0.3, steel: '#E0E4EA', guard: 'none', grip: '#1A1A1C', gripLen: 0.22, gripR: 0.026 });
    popIn(s, S, 0.3, 0.1);
    s.tl.to(sheath.position, { y: -0.45, duration: 0.12, ease: 'power3.in' }, 0.42);
    s.tl.to(pv.rotation, { z: 1.3, duration: 0.12, ease: 'power3.out' }, 0.5);
    s.at(0.44, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 1.3 });
      glint(s, worldOf(blade, 0, 0.7, 0.03), { size: 0.26, color: '#FFE9A8' });
    });
    s.at(0.56, () => s.fx.slash(s.p(0.4, 0.3, 0.3), { angle: 0.25, length: 1.6, width: 0.025, color: '#FFE9A8', duration: 0.28, intensity: 3.4 }));
    s.drop(S, 0.9, 0.15);
  },

  // Aragorn — Andúril rises, its elvish runes kindling white: "Per Frodo!" Then the infamous kick: an orc helmet sails off the table.
  aragorn: (s) => {
    const S = stage(s, -0.95, -0.6, 0.14);
    const pv = pivot(s, S, 0, 0, 0, 0.1);
    const k = sword(s, pv, { len: 1.15, w: 0.07, tip: 0.12, taper: 0.15, steel: '#D8DEE6', emissive: '#BFE3FF', glowI: 0, guardW: 0.26, guardColor: '#8A8F98', grip: '#3F2E22', gripLen: 0.26 });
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
      { w: 0.03, aspect: 30, px: 32, color: '#BFE3FF', opacity: 0, at: [0, 0.48, 0.014] },
    );
    popIn(s, S, 0, 0.12);
    s.tl.to(runes.mat, { opacity: 1, duration: 0.18 }, 0.1);
    s.tl.to(k.steel, { emissiveIntensity: 1.6, duration: 0.18 }, 0.1);
    s.at(0.1, () => {
      s.fx.sfx('rarity_rare', { volume: 0.35, rate: 0.9 });
      s.fx.light(worldOf(pv, 0, 0.7, 0.1), { color: '#BFE3FF', intensity: 9, duration: 0.5 });
      glint(s, worldOf(pv, 0, 1.15, 0.03), { size: 0.3 });
    });
    word(s, 'Per Frodo!', { t: 0.16, at: s.p(0, 1.15, 0.05), font: 'serif', weight: 700, italic: true, fill: '#EEF2EA', stroke: '#3F4A35', halo: '#BFE3FF', w: 1.2, hold: 0.36 });
    s.drop(S, 0.6, 0.15);
    // the kick
    const helm = card(
      s,
      floorPt(s, 0.95, 0.35).addScaledVector(s.up, 0.12),
      (c, w, h) => {
        c.fillStyle = '#3A3A36';
        c.beginPath();
        c.moveTo(w * 0.1, h * 0.8);
        c.quadraticCurveTo(w * 0.1, h * 0.1, w * 0.5, h * 0.08);
        c.quadraticCurveTo(w * 0.9, h * 0.1, w * 0.9, h * 0.8);
        c.closePath();
        c.fill();
        c.fillStyle = '#1A1A18';
        c.fillRect(w * 0.3, h * 0.4, w * 0.4, h * 0.12);
        c.fillRect(w * 0.45, h * 0.4, w * 0.1, h * 0.4);
        poly(c, [[w * 0.42, h * 0.1], [w * 0.5, h * -0.02], [w * 0.58, h * 0.1]], { fill: '#5A4A3A' });
        c.strokeStyle = '#6A6A62';
        c.lineWidth = 3;
        c.stroke();
      },
      { w: 0.42, blend: 'alpha', opacity: 0 },
    );
    s.tl.set(helm.mat, { opacity: 1 }, 0.4);
    popIn(s, helm.g, 0.4, 0.08);
    const from = helm.g.position.clone();
    fly(s, helm.g, { from, to: s.p(2.2, 1.2, 0.1), t: 0.5, dur: 0.4, arc: 0.3, ease: 'power1.out' });
    s.tl.to(helm.mesh.rotation, { z: -TAU * 1.5, duration: 0.4, ease: 'power1.out' }, 0.5);
    s.at(0.5, () => {
      s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.1 });
      sparks(s, from, { color: ['#FFF4E0', '#C9CCD1'], count: 12, speed: [1.5, 3.5] });
      s.fx.shake(0.1);
    });
    s.drop(helm.g, 0.92, 0.04);
  },

};

export default SET;
