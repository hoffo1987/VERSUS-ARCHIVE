import * as THREE from 'three/webgpu';
import {
  type SignatureSet, embers, fly, glint, motes, sparks, starShape, text,
} from '../kit';
import { miniature } from './miniature';

const rare: SignatureSet = {
  'ada-wong': (s) => {
    // The grappling line hauls a sealed viral sample out of the shot.
    const m = miniature(s, s.p(0.94, -0.26, 0.19));
    m.rod('#26876D', [0, -0.22, 0], [0, 0.21, 0], 0.099);
    m.rod('+#48B497', [-0.041, -0.19, 0.093], [-0.041, 0.19, 0.093], 0.012);
    for (let j = 0; j < 5; j++) m.box('#C6EBDD', [0.049, j * 0.062 - 0.126, 0.091], [j % 2 ? 0.032 : 0.053, 0.009, 0.01]);
    for (const sign of [-1, 1]) {
      m.rod('*#B4C7C7', [0, sign * 0.2, 0], [0, sign * 0.29, 0], 0.132);
      m.rod('*#B4C7C7', [sign * 0.113, -0.2, 0], [sign * 0.113, 0.2, 0], 0.014);
    }
    m.ring('*#C6DAE4', [0, 0.35, 0], 0.062, 0.015);
    const line = m.rod('#DDDDE1', [0, 0, 0], [0, 3.11, 0], 0.008);
    line.geometry.translate(0, -1.555, 0);
    line.position.y = 3.5;
    line.scale.y = 0.01;
    m.pivot.rotation.z = -0.19;
    m.show(0, 0.67);
    s.tl.to(line.scale, { y: 1, duration: 0.1 }, 0.16);
    s.at(0.28, () => { glint(s, s.p(1.02, 0.14, 0.21)); s.fx.sfx('ui_click', { rate: 1.65, volume: 0.5 }); });
    const target = s.p(1.53, 2.4, -0.09);
    s.tl.to(m.carrier.position, { x: target.x, y: target.y, z: target.z, ease: 'power3.in', duration: 0.32 }, 0.36);
  },

  legolas: (s) => {
    const shield = miniature(s, s.p(-0.88, -0.54, 0.11));
    shield.rod('#584833', [0, 0, -0.06], [0, 0, 0.03], 0.44);
    shield.ring('*#DFC698', [0, 0, 0.04], 0.42, 0.024);
    shield.ball('*#B8B8A7', [0, 0, 0.04], [0.12, 0.12, 0.08]);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      shield.rod('*#938161', [0, 0, 0.04], [0.4 * Math.cos(a), 0.4 * Math.sin(a), 0.04], 0.011);
    }
    shield.pivot.rotation.x = -1;
    shield.show(0, 0.72);
    s.tl.to(shield.pivot.rotation, { x: -0.38, z: 1.93, y: 0.25, duration: 0.57 }, 0.04);
    for (let i = 0; i < 3; i++) {
      const m = miniature(s, s.center);
      m.rod('#DBAE63', [-0.38, 0, 0], [0.3, 0, 0], 0.012);
      m.rod('*#C4D7DC', [0.3, 0, 0], [0.44, 0, 0], 0.047, 0);
      m.cut('#86AA45', [-0.31, 0, 0], [[-0.1, 0.06], [0.04, 0.06], [0.1, 0], [0.04, -0.06], [-0.1, -0.06], [-0.08, 0]]);
      m.pivot.rotation.z = i * 0.26 - 0.07;
      fly(s, m.carrier, { from: s.p(0.18, 0.09, -0.18), to: s.p(2.74, (i - 0.3) * 0.71, 0.12),
        t: 0.28 + i * 0.056, dur: 0.27, ease: 'none', trail: { width: 0.024, color: '#FBEDAE', intensity: 1.3 } });
      s.drop(m.carrier, 0.53 + i * 0.056, 0.09);
    }
    s.at(0.29, () => s.fx.sfx('card_whoosh', { rate: 1.68, volume: 0.41 }));
  },

  robin: (s) => {
    const m = miniature(s, s.p(-1.04, 0.04, 0.17));
    m.rod('*#B5C9CE', [0, -0.82, 0], [0, 0.82, 0], 0.032);
    m.rod('#202633', [0, -0.18, 0], [0, 0.18, 0], 0.044);
    for (const sign of [-1, 1]) {
      const tip = m.rod('*#F3CC56', [0, sign * 0.7, 0], [0, sign * 0.84, 0], 0.047);
      const stop = s.fx.trail(tip, { color: sign > 0 ? '#6DE666' : '#FFD765', width: 0.05, length: 10, intensity: 1.64 });
      s.at(0.52, () => stop(0.14));
    }
    m.show(0, 0.78);
    s.tl.to(m.pivot.rotation, { z: Math.PI * 3.75, y: 0.37, ease: 'power1.inOut', duration: 0.49 }, 0.01);
    s.at(0.47, () => sparks(s, s.p(-1.6, -0.53), { color: '#FFE267', count: 15 }));
  },

  'rei-ayanami': (s) => {
    // The Entry Plug readout wakes in concentric octagons. Its red core closes last.
    const m = miniature(s, s.p(0, 0.03, -0.65));
    for (let i = 0; i < 3; i++) {
      const ring = m.part(new THREE.RingGeometry(1.01 + i * 0.13, 1.029 + i * 0.13, 8), i === 1 ? '+#FDA052' : '+#FF512F', [0, 0, i * 0.08]);
      ring.rotation.z = Math.PI / 8;
      ring.scale.setScalar(0.01);
      s.tl.to(ring.scale, { x: 1, y: 1, z: 1, duration: 0.36, ease: 'power2.out' }, i * 0.052);
    }
    s.tl.to(m.pivot.rotation, { y: -0.35, z: -Math.PI / 4, duration: 0.79, ease: 'sine.inOut' }, 0);
    s.drop(m.carrier, 0.63, 0.24);
    const core = miniature(s, s.p(0.97, -0.44, 0.05));
    core.ball('#CF141E', [0, 0, 0], [0.21, 0.21, 0.21]);
    core.ring('+#FF6537', [0, 0, 0], 0.23, 0.012);
    core.show(0.23, 0.75);
    s.at(0.39, () => glint(s, s.p(0.89, -0.37, 0.24), { color: '#FF948F' }));
  },

  merlin: (s) => {
    // An endless revolution of nested brass armillae around the Morning Star.
    const m = miniature(s, s.p(-1.09, -0.06, 0.2));
    m.ball('#601DBC', [0, 0, 0], [0.22, 0.22, 0.22]);
    m.part(new THREE.IcosahedronGeometry(0.176), '+#AA62FF', [0, 0, 0.12]);
    for (let i = 0; i < 3; i++) {
      const ring = m.ring('*#FBC351', [0, 0, 0], 0.3 + i * 0.071, 0.019);
      ring.rotation.z = i * Math.PI / 3;
      s.tl.to(ring.rotation, { x: Math.PI * (i + 1), y: Math.PI / 4, duration: 0.91, ease: 'sine.inOut' }, 0);
    }
    m.show(0, 0.77);
    s.at(0.33, () => motes(s, m.carrier.position, { shape: 'star', count: 19, color: ['#FFCD55', '#DA9AFF'] }));
  },

  ranni: (s) => {
    // A cold wedding ring and the four stars of her wrists.
    const m = miniature(s, s.p(-0.98, 0.27, 0.24));
    m.ring('*#D6E4FC', [0, 0, 0], 0.258, 0.026);
    m.ring('*#B3C9E2', [0, 0, -0.041], 0.247, 0.016);
    m.part(new THREE.OctahedronGeometry(0.127), '*#2756DB', [0, 0.26, 0]).scale.y = 1.41;
    m.pivot.rotation.y = -2.94;
    m.show(0.09, 0.83, 0.26);
    s.tl.to(m.pivot.rotation, { y: 0.51, z: 0.47, duration: 0.72, ease: 'power2.out' }, 0.12);
    for (let i = 0; i < 4; i++) {
      const star = miniature(s, s.p((i % 2 ? 1 : -1) * (i < 2 ? 0.77 : 1.03), i < 2 ? -0.38 : -0.62, 0.07));
      star.cut('+#86B7FF', [0, 0, 0], starShape(0.081, 0.028, 4));
      star.show(i * 0.08, 0.76);
      s.tl.to(star.pivot.rotation, { z: Math.PI * 0.75, duration: 0.64 }, 0.08);
    }
    s.at(0.56, () => glint(s, s.p(-1.07, 0.55, 0.25), { color: '#A3BAFF', size: 0.38 }));
  },

  'star-lord': (s) => {
    const m = miniature(s, s.p(1.12, -0.06, 0.22));
    m.box('#242936', [0, 0, 0], [0.94, 0.6, 0.096]);
    m.box('#E1D2AE', [0, 0.046, 0.057], [0.86, 0.416, 0.019]);
    m.box('#E14D25', [0, 0.119, 0.069], [0.858, 0.031, 0.01]);
    m.print((c, w, h) => text(c, 'MIX  •  01', { font: 'mono', size: 45, x: w / 2, y: h / 2, fill: '#292335' }), [0, 0.184, 0.071], 0.66, 0.121);
    for (const x of [-0.236, 0.236]) {
      const reel = m.ring('#24212C', [x, -0.041, 0.075], 0.082, 0.021);
      for (let i = 0; i < 3; i++) m.box('#443943', [0, 0, 0], [0.144, 0.014, 0.009], reel).rotation.z = i * Math.PI / 3;
      s.tl.to(reel.rotation, { z: -5.8, duration: 0.93, ease: 'none' }, 0.02);
    }
    m.show(0, 0.84);
    m.pivot.rotation.z = -0.21;
    s.tl.to(m.pivot.rotation, { z: 0.18, y: -0.23, duration: 0.17, yoyo: true, repeat: 3, ease: 'sine.inOut' }, 0.14);
    s.at(0.2, () => s.fx.sfx('ui_click', { rate: 0.78, volume: 0.4 }));
  },

  'torcia-umana': (s) => {
    const m = miniature(s, s.p(1.04, 0.14, 0.21));
    m.ring('+#FF8C28', [0, 0, 0], 0.44, 0.029);
    m.ring('+#FFDB45', [0, 0, 0], 0.418, 0.012);
    const points: [number, number, number][] = [[0.08, -0.45, 0], [0.08, 0.36, 0], [-0.31, -0.11, 0], [0.31, -0.11, 0]];
    for (let i = 1; i < points.length; i++) {
      const edge = m.rod('+#FFBF39', points[i - 1]!, points[i]!, 0.032);
      edge.scale.y = 0.01;
      s.tl.to(edge.scale, { y: 1, duration: 0.12 }, i * 0.067);
    }
    m.pivot.rotation.y = -1.32;
    m.show(0.02, 0.79, 0.31);
    s.tl.to(m.pivot.rotation, { y: 0.18, duration: 0.47 }, 0.03);
    s.at(0.32, () => embers(s, m.carrier.position, { count: 38, spread: 0.47, color: ['#FF512E', '#FFC236'] }));
  },

  'green-goblin': (s) => {
    const m = miniature(s, s.center);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      m.ball('*#E36F21', [0.165 * Math.sin(a), 0, 0.165 * Math.cos(a)], [0.132, 0.283, 0.132]);
    }
    m.rod('#487833', [0, 0.2, 0], [0.062, 0.39, -0.015], 0.067, 0.041);
    for (const side of [-1, 1]) {
      m.cut('+#C6FF3C', [side * 0.127, 0.041, 0.286], [[-0.087, 0.057 * -side], [0.087, 0.057 * side], [0, -0.07]]);
    }
    m.cut('+#D0FF24', [0, -0.114, 0.272], [[-0.17, 0.05], [0, 0.0], [0.17, 0.05], [0.065, -0.06], [-0.09, -0.043]]);
    const to = s.p(-1.09, -0.22, 0.21);
    fly(s, m.carrier, { from: s.p(1.77, 0.37, -0.53), to, dur: 0.47, arc: 0.86, spin: [0, 13, -0.56], trail: { color: '#8CFF60', width: 0.05 } });
    s.at(0.69, () => {
      sparks(s, to, { count: 29, color: ['#7DEE4A', '#FFAB22'] });
      s.fx.shockwave(to, { color: '#AAEE29', duration: 0.36, radius: 0.91, facing: 'camera' });
      s.fx.sfx('vfx_flame', { rate: 1.55, volume: 0.42 });
    });
    s.drop(m.carrier, 0.68, 0.075);
  },
};

export default rare;
