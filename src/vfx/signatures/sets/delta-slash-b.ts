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
  orbit,
  poly,
  popIn,
  prop,
  radial,
  shapeGeo,
  shards,
  smoke,
  solidMat,
  sparks,
  starShape,
  streaks,
  text,
  word,
} from '../kit';
import { TAU, Y_AXIS, bladePts, card, dirOf, extrude, faceCam, floorPt, halfPlane, pivot, plane, rope, strip, rrect, stage, sword, whip, worldOf } from './delta-slash';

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

  /* ═══ EPIC — small set pieces ═══ */

  // Skull Knight — a Behelit tumbles into the skull's jaws and is swallowed; the Sword of Resonance answers by slitting space itself open.
  'skull-knight': (s) => {
    const skullAt = s.p(0, 1.12, 0.04);
    const skull = emblem(
      s,
      (c, w, h) => {
        c.fillStyle = '#D8CDB2';
        c.beginPath();
        c.ellipse(w / 2, h * 0.42, w * 0.36, h * 0.36, 0, 0, TAU);
        c.fill();
        c.fillRect(w * 0.3, h * 0.6, w * 0.4, h * 0.3);
        poly(c, [[w * 0.14, h * 0.3], [w * 0.02, h * 0.02], [w * 0.28, h * 0.18]], { fill: '#D8CDB2' });
        poly(c, [[w * 0.86, h * 0.3], [w * 0.98, h * 0.02], [w * 0.72, h * 0.18]], { fill: '#D8CDB2' });
        c.fillStyle = '#16100E';
        for (const e of [-1, 1]) {
          c.beginPath();
          c.ellipse(w / 2 + e * w * 0.14, h * 0.44, w * 0.1, h * 0.09, 0, 0, TAU);
          c.fill();
        }
        c.fillRect(w * 0.36, h * 0.7, w * 0.28, h * 0.14);
        c.fillStyle = '#D8CDB2';
        for (let i = 0; i < 4; i++) c.fillRect(w * (0.385 + i * 0.065), h * 0.7, w * 0.025, h * 0.14);
      },
      { t: 0, w: 0.62, aspect: 1, at: skullAt, blend: 'alpha', hold: 0.62, pop: 0.12 },
    );
    void skull;
    const eyes = emblem(
      s,
      (c, w) => {
        for (const e of [-1, 1]) radial(c, w / 2 + e * w * 0.14, w * 0.44, w * 0.09, [[0, 'rgba(255,255,255,1)'], [1, 'rgba(255,255,255,0)']]);
      },
      { t: 0.3, w: 0.62, at: skullAt.clone().addScaledVector(s.toCam, 0.02), color: '#FF2A2A', hold: 0.4, pop: 0.05 },
    );
    void eyes;
    // the Behelit
    const beh = card(
      s,
      s.p(-1.6, 1.5, 0.1),
      (c, w, h) => {
        c.fillStyle = '#B3121F';
        c.beginPath();
        c.ellipse(w / 2, h / 2, w * 0.36, h * 0.46, 0, 0, TAU);
        c.fill();
        c.fillStyle = '#4A0608';
        for (const [x, y] of [[0.36, 0.3], [0.62, 0.46], [0.42, 0.62], [0.6, 0.24]] as const) {
          c.beginPath();
          c.ellipse(w * x, h * y, w * 0.05, h * 0.03, 0.5, 0, TAU);
          c.fill();
        }
        c.fillRect(w * 0.38, h * 0.76, w * 0.24, h * 0.03);
      },
      { w: 0.26, aspect: 1.3, blend: 'alpha' },
    );
    fly(s, beh.g, { from: beh.g.position.clone(), to: s.p(0, 0.98, 0.08), t: 0, dur: 0.26, arc: 0.15, ease: 'power1.in' });
    s.tl.to(beh.mesh.rotation, { z: TAU * 2, duration: 0.26, ease: 'none' }, 0);
    s.tl.to(beh.g.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.06, ease: 'power2.in' }, 0.24);
    s.drop(beh.g, 0.32, 0.02);
    s.at(0.3, () => s.fx.light(skullAt, { color: '#FF2A2A', intensity: 8, duration: 0.5 }));
    // the cut through space: a slit of void with a burning rim, along a diagonal
    const R = stage(s, 0.25, 0.0, 0.32);
    const pv = pivot(s, R, 0, 0, 0, -0.75);
    const voidP = plane(
      s,
      pv,
      (c, w, h) => {
        glow(c, '#FF4A2A', 18, () => {
          c.fillStyle = '#050304';
          c.beginPath();
          c.ellipse(w / 2, h / 2, w * 0.46, h * 0.4, 0, 0, TAU);
          c.fill();
        });
        c.strokeStyle = '#FFD8C0';
        c.lineWidth = 3;
        c.beginPath();
        c.ellipse(w / 2, h / 2, w * 0.46, h * 0.4, 0, 0, TAU);
        c.stroke();
      },
      { w: 2.3, aspect: 0.16, px: 512, blend: 'alpha' },
    );
    voidP.mesh.scale.y = 0.001;
    s.at(0.4, () => {
      s.fx.sfx('mythic_void', { volume: 0.4, rate: 1.2 });
      s.fx.slash(s.p(0.25, 0, 0.34), { angle: -0.75, length: 2.4, width: 0.03, color: '#FFFFFF', duration: 0.2, intensity: 4.5 });
      s.fx.shock(s.p(0.25, 0, 0.3), { strength: 0.025, radius: 0.6, duration: 0.5 });
      s.fx.shake(0.16);
      s.fx.hitStop(0.04, 0.06);
    });
    s.tl.to(voidP.mesh.scale, { y: 1, duration: 0.12, ease: 'power3.out' }, 0.44);
    s.at(0.5, () =>
      burst(s, { count: 26, at: s.p(0.25, 0, 0.3), spread: [0.9, 0.5, 0.1], velocity: { radial: [-1.6, -0.8] }, life: [0.3, 0.5], size: [0.015, 0.03], color: ['#FF8A6A', '#FFFFFF'], drag: 1, shape: 'spark', stretch: 0.05, intensity: 2.2 }),
    );
    s.tl.to(voidP.mesh.scale, { y: 0.001, duration: 0.14, ease: 'power3.in' }, 0.74);
    s.at(0.86, () => {
      s.fx.sfx('mythic_glass', { volume: 0.3, rate: 1.3 });
      shards(s, s.p(0.25, 0, 0.3), { color: ['#FFD8C0', '#7A0F16'], count: 14 });
    });
    s.drop(R, 0.9, 0.05);
  },

  // Kokushibō — six eyes open, the living-flesh blade grows and sprouts eyes, and Moon Breathing sprays crescent moons in every direction.
  kokushibo: (s) => {
    emblem(
      s,
      (c, w, h) => {
        for (const [y, sc] of [[0.2, 0.75], [0.5, 1], [0.8, 0.7]] as const) {
          for (const e of [-1, 1]) {
            const cx = w / 2 + e * w * 0.2 * sc;
            const cy = h * y;
            c.fillStyle = '#F2E8C8';
            c.beginPath();
            c.ellipse(cx, cy, w * 0.12 * sc, h * 0.07 * sc, 0, 0, TAU);
            c.fill();
            c.fillStyle = '#C8102E';
            c.beginPath();
            c.arc(cx, cy, w * 0.055 * sc, 0, TAU);
            c.fill();
            c.fillStyle = '#E3C770';
            c.beginPath();
            c.arc(cx, cy, w * 0.03 * sc, 0, TAU);
            c.fill();
            c.strokeStyle = '#1A0A22';
            c.lineWidth = 4 * sc;
            c.beginPath();
            c.ellipse(cx, cy, w * 0.12 * sc, h * 0.07 * sc, 0, 0, TAU);
            c.stroke();
          }
        }
      },
      { t: 0, w: 0.6, aspect: 1.1, at: s.p(-1.0, 0.55, 0.1), blend: 'alpha', hold: 0.6, pop: 0.12 },
    );
    s.at(0, () => s.fx.sfx('rarity_epic', { volume: 0.32, rate: 0.75 }));
    // the flesh sword: purple, knotted, eyes along the blade, and it keeps growing
    const S = stage(s, 0.98, -0.7, 0.1);
    const pv = pivot(s, S, 0, 0, 0, 0.15);
    const flesh = solidMat(s, '#5B2A6E', { metal: 0.2, rough: 0.45, emissive: '#4B2366', emissiveIntensity: 0.8 });
    extrude(s, pv, [[-0.05, 0], [0.05, 0], [0.12, 0.3], [0.05, 0.34], [0.07, 0.7], [0.16, 0.76], [0.06, 0.82], [0.04, 1.2], [-0.02, 1.32], [-0.06, 1.0], [-0.14, 0.55], [-0.05, 0.5]], flesh, 0.04, 0.01);
    prop(s, new THREE.CylinderGeometry(0.03, 0.03, 0.24, 8), solidMat(s, '#2A1A22', { metal: 0.2, rough: 0.7 }), [0, -0.14, 0], pv);
    const eyeM = glowMat(s, '#E3C770', { intensity: 2.6 }).material;
    for (const y of [0.25, 0.55, 0.9, 1.12]) prop(s, new THREE.SphereGeometry(0.022, 8, 6), eyeM, [0, y, 0.03], pv);
    pv.scale.set(1, 0.5, 1);
    popIn(s, S, 0.06, 0.12);
    s.tl.to(pv.scale, { y: 1.15, duration: 0.3, ease: 'power2.out' }, 0.1);
    s.tl.to(pv.rotation, { z: -1.2, duration: 0.12, ease: 'power3.in' }, 0.42);
    s.drop(S, 0.75, 0.15);
    // Moon Breathing
    const moon = canvasTex(
      s,
      (c, w) =>
        glow(c, '#E3C770', 8, () => {
          c.fillStyle = '#FFF2C8';
          c.beginPath();
          c.arc(w / 2, w / 2, w * 0.4, Math.PI * 0.35, Math.PI * 1.65);
          c.arc(w * 0.66, w / 2, w * 0.33, Math.PI * 1.55, Math.PI * 0.45, true);
          c.closePath();
          c.fill();
        }),
      64,
      1,
    );
    s.at(0.5, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 0.8 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.3;
        s.fx.slash(s.p(Math.cos(a) * 0.9, Math.sin(a) * 0.9, 0.25), { angle: a + Math.PI / 2, length: 0.9, width: 0.035, color: '#C9A0FF', duration: 0.3, intensity: 3.2, curve: 0.12, delay: i * 0.02 });
      }
      s.fx.light(s.p(0, 0, 0.5), { color: '#9A5AFF', intensity: 9, duration: 0.45 });
      s.fx.shake(0.12);
    });
    const N = Math.round(14 * s.k);
    for (let i = 0; i < N; i++) {
      const a = (i / N) * TAU + s.rng() * 0.3;
      const from = s.p(Math.cos(a) * 0.4, Math.sin(a) * 0.5, 0.25);
      const m = card(s, from, moon, { w: 0.13 + s.rng() * 0.08, color: i % 3 ? '#E3C770' : '#C9A0FF', opacity: 0 });
      m.mesh.rotation.z = a;
      s.tl.set(m.mat, { opacity: 1 }, 0.5);
      fly(s, m.g, { from, to: s.p(Math.cos(a) * 1.5, Math.sin(a) * 1.3, 0.25), t: 0.5, dur: 0.36, ease: 'power2.out' });
      s.tl.to(m.mesh.rotation, { z: a + 6, duration: 0.4, ease: 'none' }, 0.5);
      s.drop(m.g, 0.84, 0.12);
    }
    word(s, '月の呼吸', { t: 0.52, at: s.p(0, 1.15, 0.05), font: 'cjk', weight: 900, fill: '#F2E8C8', stroke: '#4B2366', halo: '#E3C770', w: 1.1, hold: 0.4 });
  },

  // King Bradley — the eyepatch comes off on the Ouroboros eye; five sabres fan out; a flurry of cuts and a whole tank falls apart.
  'king-bradley': (s) => {
    emblem(
      s,
      (c, w, h) => {
        c.fillStyle = '#F2EEE4';
        c.beginPath();
        c.ellipse(w / 2, h / 2, w * 0.44, h * 0.26, 0, 0, TAU);
        c.fill();
        c.fillStyle = '#8E1A1A';
        c.beginPath();
        c.arc(w / 2, h / 2, h * 0.24, 0, TAU);
        c.fill();
        // the ouroboros: a snake ring eating its tail
        c.strokeStyle = '#1A0A0A';
        c.lineWidth = h * 0.05;
        c.beginPath();
        c.arc(w / 2, h / 2, h * 0.15, 0.4, TAU - 0.1);
        c.stroke();
        poly(c, [[w / 2 + h * 0.15, h / 2 + h * 0.06], [w / 2 + h * 0.22, h / 2 + h * 0.1], [w / 2 + h * 0.12, h / 2 + h * 0.12]], { fill: '#1A0A0A' });
        c.fillStyle = '#1A0A0A';
        c.beginPath();
        c.arc(w / 2, h / 2, h * 0.05, 0, TAU);
        c.fill();
        c.strokeStyle = '#1E3A6E';
        c.lineWidth = 6;
        c.beginPath();
        c.ellipse(w / 2, h / 2, w * 0.44, h * 0.26, 0, 0, TAU);
        c.stroke();
      },
      { t: 0, w: 0.62, aspect: 0.6, at: s.p(0, 1.12, 0.05), blend: 'alpha', hold: 0.5, pop: 0.1 },
    );
    s.at(0, () => {
      s.fx.sfx('rarity_epic', { volume: 0.3, rate: 1.1 });
      s.fx.light(s.p(0, 1.1, 0.2), { color: '#FF3B3B', intensity: 6, duration: 0.4 });
    });
    // five sabres fan out behind the slab
    const F = stage(s, -0.98, -0.72, 0.08);
    for (let i = 0; i < 5; i++) {
      const pv = pivot(s, F, 0, 0, 0, -0.15 + i * 0.26);
      sword(s, pv, { len: 1.25, w: 0.05, curve: 0.06, tip: 0.1, steel: '#DCE1E8', guard: 'bar', guardW: 0.13, guardColor: '#D4AF37', grip: '#1E3A6E', gripLen: 0.2 });
      popIn(s, pv, 0.06 + i * 0.035, 0.14);
    }
    s.drop(F, 0.5, 0.12);
    // the flurry
    s.at(0.36, () => {
      s.fx.sfx('mythic_sword_draw', { volume: 0.4, rate: 1.6 });
      for (let i = 0; i < 10; i++) {
        const at = s.p(0.95 + (s.rng() - 0.5) * 0.5, 0.15 + (s.rng() - 0.5) * 0.6, 0.28);
        s.fx.slash(at, { angle: s.rng() * Math.PI, length: 0.6 + s.rng() * 0.4, width: 0.018, color: '#FFFFFF', duration: 0.16, intensity: 4, delay: i * 0.018 });
      }
      sparks(s, s.p(0.95, 0.15, 0.3), { color: ['#FFFFFF', '#D4AF37'], count: 22, speed: [2, 5] });
    });
    // a tank silhouette, cut clean in two
    const tankDraw: Draw = (c, w, h) => {
      c.fillStyle = '#4A5240';
      c.fillRect(w * 0.08, h * 0.5, w * 0.84, h * 0.24);
      c.fillRect(w * 0.3, h * 0.3, w * 0.36, h * 0.22);
      c.fillRect(w * 0.6, h * 0.36, w * 0.38, h * 0.06);
      c.fillStyle = '#2A2E24';
      rrect(c, w * 0.04, h * 0.72, w * 0.92, h * 0.2, h * 0.1);
      c.fill();
      c.fillStyle = '#6A7058';
      for (let i = 0; i < 6; i++) {
        c.beginPath();
        c.arc(w * (0.14 + i * 0.145), h * 0.82, h * 0.06, 0, TAU);
        c.fill();
      }
    };
    const T = stage(s, 1.05, 0.15, 0.2);
    const tex = canvasTex(s, tankDraw, 256, 0.8);
    const top = plane(s, T, tex, { w: 0.8, blend: 'alpha', geo: halfPlane(0.8, 0.64, true), opacity: 0 });
    const bot = plane(s, T, tex, { w: 0.8, blend: 'alpha', geo: halfPlane(0.8, 0.64, false), opacity: 0 });
    for (const m of [top.mat, bot.mat]) s.tl.to(m, { opacity: 1, duration: 0.08 }, 0.26);
    s.tl.to(top.mesh.position, { x: 0.18, y: 0.12, duration: 0.4, ease: 'power2.out' }, 0.58);
    s.tl.to(top.mesh.rotation, { z: -0.35, duration: 0.4, ease: 'power2.out' }, 0.58);
    s.tl.to(bot.mesh.position, { y: -0.08, duration: 0.4, ease: 'power2.in' }, 0.58);
    s.at(0.58, () => {
      s.fx.sfx('clash_crack', { volume: 0.4, rate: 0.9 });
      s.fx.slash(s.p(0.98, 0.15, 0.3), { angle: 0.05, length: 1.0, width: 0.02, color: '#FFFFFF', duration: 0.2, intensity: 4 });
      smoke(s, s.p(0.98, 0.15, 0.2), { count: 6, color: ['#5A5A52', '#3A3A34'], size: [0.12, 0.22] });
      s.fx.shake(0.12);
    });
    s.drop(T, 0.96, 0.2);
  },

  // Alexander Anderson — Bible pages storm around him, blessed bayonets nail into the air in a great cross, and he roars "AMEN!"
  'alexander-anderson': (s) => {
    s.at(0, () => {
      s.fx.sfx('card_whoosh', { volume: 0.4, rate: 0.9 });
      burst(s, { count: 30, at: s.p(0, 0, -0.1), spread: [1.1, 0.9, 0.2], velocity: { dir: [0, 1, 0], cone: Math.PI, speed: [0.4, 1.2], swirl: [1.5, 3] }, life: [0.8, 1.2], size: [0.06, 0.1], color: ['#F2EDE0', '#E3DCC8'], gravity: 0.3, drag: 1.4, shape: 'square', blend: 'alpha', spin: [-6, 6], intensity: [0.8, 1] });
    });
    const page = canvasTex(
      s,
      (c, w, h) => {
        c.fillStyle = '#F2EDE0';
        c.fillRect(0, 0, w, h);
        c.fillStyle = '#7A1E1E';
        c.fillRect(w * 0.1, h * 0.08, w * 0.24, h * 0.1);
        c.fillStyle = '#6A6258';
        for (let i = 0; i < 10; i++) c.fillRect(w * 0.1, h * (0.24 + i * 0.07), w * (0.6 + ((i * 7) % 3) * 0.1), h * 0.025);
      },
      64,
      1.35,
    );
    // the cross of bayonets, each pinning a page
    const steel = solidMat(s, '#D6DCE2', { metal: 0.95, rough: 0.2, emissive: '#C9A227', emissiveIntensity: 0.15 });
    const cross: [number, number][] = [[0, 1.2], [0, 0.85], [0, -0.85], [-0.7, 0.6], [-1.1, 0.6], [0.7, 0.6], [1.1, 0.6]];
    cross.forEach(([x, y], i) => {
      const at = s.p(x, y, -0.15);
      const pg = card(s, at, page, { w: 0.18, aspect: 1.35, blend: 'alpha', opacity: 0 });
      pg.mesh.rotation.z = (s.rng() - 0.5) * 0.4;
      const g = s.fx.add(new THREE.Group());
      const pv = pivot(s, g, 0, 0, 0);
      extrude(s, pv, bladePts(0.42, 0.04, 0, 0.1, 0.4), steel, 0.012, 0.002);
      prop(s, new THREE.BoxGeometry(0.14, 0.025, 0.03), steel, [0, 0, 0], pv);
      prop(s, new THREE.CylinderGeometry(0.018, 0.018, 0.14, 8), solidMat(s, '#4A3426', { metal: 0.1, rough: 0.8 }), [0, -0.08, 0], pv);
      const from = s.p(x < 0 ? -2.2 : x > 0 ? 2.2 : (i % 2 ? -2.2 : 2.2), y + 0.4, 0.2);
      const dir = at.clone().sub(from).normalize();
      g.quaternion.setFromUnitVectors(Y_AXIS, dir);
      const t = 0.14 + i * 0.04;
      fly(s, g, {
        from,
        to: at.clone().addScaledVector(dir, -0.16),
        t,
        dur: 0.12,
        ease: 'power2.in',
        trail: { color: '#E8E2D0', width: 0.03, length: 8 },
        onArrive: () => sparks(s, at, { color: ['#FFFFFF', '#C9A227'], count: 6, speed: [1, 2.5] }),
      });
      s.tl.set(pg.mat, { opacity: 1 }, t + 0.12);
      s.drop(g, 0.95, 0.2);
      s.drop(pg.g, 0.95, 0.2);
    });
    s.at(0.32, () => s.fx.sfx('clash_hit', { volume: 0.35, rate: 1.6 }));
    s.at(0.44, () => {
      s.fx.light(s.p(0, 0.5, 0), { color: '#FFE08A', intensity: 9, duration: 0.5 });
      s.fx.shake(0.12);
    });
    word(s, 'AMEN!', { t: 0.44, at: s.p(0.62, 1.22, 0.1), font: 'serif', weight: 900, fill: '#F2EDE0', stroke: '#5A1A1A', halo: '#C9A227', w: 1.0, hold: 0.42 });
  },

  // Lay Glanzudlii — seven root souls orbit him (seven lives to spend); the holy sword Evansmana descends in light and drinks them in.
  'lay-glanzudlii': (s) => {
    const soulM = glowMat(s, '#9FC0FF', { intensity: 2.6 }).material;
    const souls: THREE.Mesh[] = [];
    for (let i = 0; i < 7; i++) {
      const m = prop(s, new THREE.SphereGeometry(0.06, 12, 10), soulM);
      popIn(s, m, i * 0.03, 0.12);
      souls.push(m);
    }
    orbit(s, souls, { t: 0, dur: 0.5, radius: 1.1, speed: 6, squash: 0.95, axisA: s.right, axisB: s.up });
    let stops: ((fade?: number) => void)[] = [];
    s.at(0.01, () => {
      stops = souls.map((m) => s.fx.trail(m, { color: '#9FC0FF', width: 0.04, length: 8, intensity: 1.8 }));
      s.fx.sfx('rarity_epic', { volume: 0.32, rate: 1.2 });
    });
    word(s, 'VII', { t: 0.04, at: s.p(-1.0, 1.0, 0.1), font: 'serif', weight: 700, fill: '#E6D08A', stroke: '#2A3A6E', w: 0.45, aspect: 0.5, hold: 0.5 });
    // Evansmana descends
    const g = s.fx.add(new THREE.Group());
    faceCam(s, g, Math.PI);
    const k = sword(s, g, { len: 0.95, w: 0.09, tip: 0.14, taper: 0.1, steel: '#F2F0E8', emissive: '#E6D08A', glowI: 0.8, guardW: 0.3, guardColor: '#E6D08A', grip: '#3F6FD6', gripLen: 0.22 });
    const tip = floorPt(s, 0, 0.62);
    const rest = tip.clone().addScaledVector(s.up, 0.95 * 0.6);
    s.at(0.34, () => s.fx.pillar(tip, { color: '#FFE9A8', radius: 0.18, height: 3, duration: 0.6, intensity: 2.2 }));
    fly(s, g, {
      from: rest.clone().addScaledVector(s.up, 2),
      to: rest,
      t: 0.34,
      dur: 0.14,
      ease: 'power3.in',
      onArrive: () => {
        s.fx.sfx('mythic_sword_draw', { volume: 0.38, rate: 0.9 });
        s.fx.shockwave(tip, { color: '#FFE9A8', radius: 1.2, duration: 0.4, thickness: 0.05, intensity: 2 });
        sparks(s, tip, { color: ['#FFFFFF', '#E6D08A'], count: 18 });
        s.fx.light(rest, { color: '#FFE9A8', intensity: 12, duration: 0.5 });
        s.fx.shake(0.12);
      },
    });
    // the souls stream into the blade
    souls.forEach((m, i) => {
      s.tl.to(m.position, { x: rest.x, y: rest.y, z: rest.z, duration: 0.16, ease: 'power2.in' }, 0.5 + i * 0.02);
      s.drop(m, 0.7, 0.04);
    });
    s.at(0.66, () => stops.forEach((f) => f(0.1)));
    s.tl.to(k.steel, { emissiveIntensity: 2.4, duration: 0.12 }, 0.66);
    s.drop(g, 0.98, 0.2);
  },

  // Gehrman — the pale moon of the Hunter's Dream rises; the Burial Blade unfolds from sword to scythe and reaps a wide arc; white flowers scatter.
  gehrman: (s) => {
    const M = stage(s, 0, 0.55, -0.6);
    const moon = plane(
      s,
      M,
      (c, w) => {
        radial(c, w / 2, w / 2, w / 2, [[0, 'rgba(255,255,255,1)'], [0.42, 'rgba(255,255,255,0.95)'], [0.46, 'rgba(255,255,255,0.4)'], [1, 'rgba(255,255,255,0)']]);
        c.fillStyle = 'rgba(160,170,190,0.35)';
        for (const [x, y, r] of [[0.4, 0.42, 0.06], [0.58, 0.55, 0.05], [0.47, 0.62, 0.03]] as const) {
          c.beginPath();
          c.arc(w * x, w * y, w * r, 0, TAU);
          c.fill();
        }
      },
      { w: 2.0, px: 256, color: '#E8EEF8', opacity: 0, blend: 'add' },
    );
    moon.mesh.position.y = -0.6;
    s.tl.to(moon.mat, { opacity: 0.6, duration: 0.25 }, 0);
    s.tl.to(moon.mesh.position, { y: 0, duration: 0.4, ease: 'power2.out' }, 0);
    s.drop(M, 0.92, 0.25);
    // the Burial Blade: a staff with the curved blade folded along it, swinging out into a scythe
    const S = stage(s, 1.0, -0.7, 0.12);
    const pv = pivot(s, S, 0, 0, 0, 0.25);
    prop(s, new THREE.CylinderGeometry(0.022, 0.022, 1.2, 10), solidMat(s, '#3A3028', { metal: 0.4, rough: 0.6 }), [0, 0.6, 0], pv);
    const hinge = pivot(s, pv, 0, 1.18, 0, 0);
    extrude(s, hinge, bladePts(0.7, 0.09, 0.14, 0.14, 0.2), solidMat(s, '#C9D0DA', { metal: 0.95, rough: 0.25 }), 0.02, 0.004);
    hinge.rotation.z = Math.PI;
    popIn(s, S, 0, 0.12);
    s.tl.to(hinge.rotation, { z: Math.PI / 2 + 0.15, duration: 0.14, ease: 'back.out(2)' }, 0.2);
    s.at(0.32, () => {
      s.fx.sfx('ui_click', { volume: 0.5, rate: 0.6 });
      glint(s, worldOf(hinge, 0, 0, 0.03), { size: 0.24, color: '#DDE8F8' });
    });
    s.tl.to(pv.rotation, { z: 1.4, duration: 0.12, ease: 'power2.out' }, 0.36);
    s.tl.to(pv.rotation, { z: -1.3, duration: 0.18, ease: 'power3.in' }, 0.48);
    s.at(0.56, () => {
      s.fx.sfx('card_whoosh', { volume: 0.45, rate: 0.7 });
      s.fx.slash(s.p(0, -0.1, 0.32), { angle: 0.1, length: 2.8, width: 0.07, color: '#DDE8F8', duration: 0.35, intensity: 3.2, curve: 0.35 });
      flakes(s, s.p(0, -0.4, 0.3), { color: ['#FFFFFF', '#E8EEF8', '#C9D6E8'], shape: 'feather', count: 26, spread: [1.0, 0.2, 0.2], speed: [0.6, 1.6], gravity: 0.5, size: [0.05, 0.08] });
      s.fx.light(s.p(0, 0, 0.5), { color: '#C9D6E8', intensity: 8, duration: 0.4 });
    });
    s.drop(S, 0.9, 0.15);
  },

};

export default SET;
