import * as THREE from 'three/webgpu';
import {
  type Sig, type SignatureSet, embers, fly, glint, motes, orbit, sparks, starShape, text,
} from '../kit';
import { miniature } from './miniature';

function plasmaSword(s: Sig, side: number, light: string, metal: string, t: number) {
  const m = miniature(s, s.p(side, -0.07, 0.06));
  m.rod('*#B5C4D0', [0, -0.87, 0], [0, -0.29, 0], 0.054);
  for (let i = 0; i < 7; i++) {
    const y = -0.82 + i * 0.056;
    m.rod(i === 6 ? metal : '#20252A', [0, y, 0], [0, y + 0.029, 0], 0.063);
  }
  m.box(metal, [0.061, -0.42, 0], [0.045, 0.145, 0.071]);
  m.rod(metal, [0, -0.35, 0], [0, -0.29, 0], 0.06, 0.094);
  const plasma = new THREE.Group();
  plasma.position.set(0, -0.29, 0);
  m.pivot.add(plasma);
  const core = m.rod('+#FFFFFF', [0, 0, 0], [0, 1.41, 0], 0.024, 0.022, plasma);
  const aura = m.rod('+' + light, [0, 0, 0], [0, 1.41, 0], 0.051, 0.046, plasma);
  aura.renderOrder = 16; core.renderOrder = 17;
  const tip = m.ball('+' + light, [0, 1.41, 0], [0.043, 0.043, 0.043], plasma);
  plasma.scale.y = 0.001;
  m.show(0, 0.95);
  s.tl.to(plasma.scale, { y: 1, duration: 0.14, ease: 'power2.out' }, t);
  s.at(t, () => {
    s.fx.light(s.p(side, 0.27, 0.63), { color: light, intensity: 5.3, duration: 0.78 });
    s.fx.sfx('mythic_laser', { volume: 0.3, rate: 0.64 });
  });
  const stop = s.fx.trail(tip, { color: light, width: 0.103, intensity: 1.61, length: 10 });
  s.at(0.78, () => stop(0.18));
  return { m, plasma };
}

/** Physical pieces for the epic cards that had no signature. All timings in this file
 * start on the card's own action cue, after its approach and anticipation. */
const epic: SignatureSet = {
  // A pair of articulated fans. The outside blades fold first, then the serrated wings open.
  'millions-knives': (s) => {
    for (const sign of [-1, 1]) {
      const m = miniature(s, s.p(sign * 0.39, 0.12, -0.31));
      for (let i = 0; i < 9; i++) {
        const hinge = new THREE.Group();
        m.pivot.add(hinge);
        const length = 1.49 - 0.056 * i;
        m.cut('*#ECDFD1', [0, length / 2, 0], [[0, 0], [-0.09, 0.36], [-0.03, length * 0.84],
          [0.105, length], [0.047, length * 0.49], [0.12, length * 0.39]], 0.034, hinge);
        m.rod('+#BBDFFF', [0, 0.12, 0.027], [0.026, length * 0.84, 0.027], 0.011, 0.004, hinge);
        hinge.position.set(0, -0.038 * i, i * -0.024);
        hinge.rotation.z = sign * 0.26;
        const t = i * 0.031;
        s.tl.to(hinge.rotation, { z: -sign * (0.32 + i * 0.21), y: sign * (0.15 + i * 0.06), ease: 'power3.out', duration: 0.29 }, t);
        s.tl.to(hinge.rotation, { z: -sign * (1.7 + i * 0.067), x: 0.66, duration: 0.25, ease: 'power3.in' }, t + 0.46);
      }
      m.show(0, 0.87, 0.16);
      s.at(0.26, () => glint(s, s.p(sign * 1.37, 0.88, -0.05), { color: '#BADFFF', size: 0.44 }));
    }
    s.at(0.56, () => s.fx.sfx('mythic_sword_draw', { rate: 0.82, volume: 0.37 }));
  },

  // The brass observatory turns. Five little stars leave it and fall into a tilted ecliptic.
  rosalina: (s) => {
    const m = miniature(s, s.p(-1.07, 0.04, 0.08));
    const axis = new THREE.Group();
    m.pivot.add(axis);
    m.ball('#174B80', [0, 0, 0], [0.29, 0.29, 0.29]);
    for (let j = 0; j < 5; j++) {
      const latitude = (j - 2) * 0.09;
      const r = Math.sqrt(0.29 ** 2 - latitude ** 2);
      m.ring(j === 2 ? '*#FFDB82' : '+#45BBCF', [0, latitude, 0], r, 0.008, axis).rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 3; i++) m.ring('*#F0CB80', [0, 0, 0], 0.299, 0.009, axis).rotation.y = i * Math.PI / 3;
    m.ring('*#FDD967', [0, 0, -0.1], 0.389, 0.021);
    m.rod('*#FDD967', [0, -0.46, 0], [0, 0.46, 0], 0.018);
    m.cut('+#FFF796', [0, 0.48, 0], starShape(0.116, 0.055));
    m.pivot.rotation.z = 0.39;
    m.show(0, 0.84, 0.29);
    s.tl.to(axis.rotation, { y: 4.7, ease: 'sine.inOut', duration: 0.94 }, 0.03);
    const stars = Array.from({ length: 5 }, (_, i) => {
      const t = 0.14 + i * 0.052;
      const star = miniature(s, s.p(-1, 0.38, 0));
      star.cut(i % 2 ? '+#FFF89C' : '+#7CFBFF', [0, 0, 0], starShape(0.119, 0.062), 0.052);
      star.show(t, 0.92, 0.18);
      let stop: ((fade?: number) => void) | undefined;
      s.at(t + 0.08, () => { stop = s.fx.trail(star.pivot, { color: i % 2 ? '#FFE977' : '#76D7FF', width: 0.021, length: 10 }); });
      s.at(0.83, () => stop?.(0.19));
      return star.carrier;
    });
    orbit(s, stars, { t: 0.14, dur: 0.88, radius: [0.93, 1.57], center: s.p(0, -0.08, -0.21),
      phase: 2.85, axisB: s.up.clone().addScaledVector(s.toCam, -1.6), squash: 0.74, speed: -4.7 });
    s.at(0.31, () => s.fx.sfx('mythic_star', { volume: 0.25, rate: 1.33 }));
  },

  // Two golden ankhs rise in opposition. One turns edge-on and stamps its seal into the other.
  'doctor-fate': (s) => {
    for (const sign of [-1, 1]) {
      const m = miniature(s, s.p(sign * 0.99, -0.02, 0.13));
      const metal = '*#F2C053';
      m.ring(metal, [0, 0.33, 0], 0.18, 0.041).scale.y = 1.31;
      m.rod(metal, [-0.31, 0.07, 0], [0.31, 0.07, 0], 0.043);
      m.cut(metal, [0, -0.24, 0], [[-0.037, 0.064], [-0.099, -0.54], [0.099, -0.54], [0.037, 0.064]], 0.074);
      m.rod('+#FFF482', [0, -0.46, 0.044], [0, 0.09, 0.044], 0.01);
      m.part(new THREE.OctahedronGeometry(0.094), '+#1B9AFA', [0, 0.07, 0.093]);
      m.pivot.rotation.y = sign * 1.44;
      m.show(sign > 0 ? 0.13 : 0, 0.87, 0.24);
      s.tl.to(m.pivot.rotation, { y: 0, duration: 0.42, ease: 'power2.out' }, 0.02);
      s.tl.to(m.pivot.rotation, { y: sign * Math.PI, duration: 0.31, ease: 'sine.inOut' }, 0.47);
      const top = s.p(0, 1.17, 0.1);
      s.tl.to(m.carrier.position, { x: top.x, y: top.y, z: top.z + 0.09 * sign, duration: 0.34, ease: 'power2.in' }, 0.42);
    }
    s.at(0.76, () => {
      glint(s, s.p(0, 1.17, 0.31), { color: '#FFE48F', size: 0.84 });
      motes(s, s.p(0, 1.09, 0.14), { color: '#FFDB54', count: 21, shape: 'star', spread: [0.27, 0.1, 0] });
    });
  },

  // A fire brigade standard turns on its pole as a crescent cuts the sky.
  'benimaru-shinmon': (s) => {
    const pole = miniature(s, s.p(-0.94, 0, 0.11));
    pole.rod('*#7E4B31', [0, -0.92, 0], [0, 0.83, 0], 0.02);
    pole.rod('#1C1A28', [0, 0.29, 0], [0, 0.67, 0], 0.21);
    for (const y of [0.29, 0.67]) pole.rod('+#F94A21', [0, y - 0.016, 0], [0, y + 0.016, 0], 0.22);
    pole.print((c, w, h) => text(c, '七', { font: 'cjk', x: w / 2, y: h / 2, size: h * 0.95, fill: '#FFECBA' }), [0, 0.47, 0.22], 0.37, 0.32);
    for (let i = 0; i < 13; i++) {
      const theta = i * Math.PI * 2 / 13;
      const streamer = pole.rod(i % 2 ? '#F3DAAF' : '#EA482F', [Math.cos(theta) * 0.16, 0.27, Math.sin(theta) * 0.16],
        [Math.cos(theta) * 0.35, -0.24 + 0.053 * Math.sin(i * 5), Math.sin(theta) * 0.35], 0.034, 0.012);
      s.tl.to(streamer.rotation, { z: '+=0.24', duration: 0.11, repeat: 6, yoyo: true, ease: 'sine.inOut' }, 0.02 * (i % 3));
    }
    pole.pivot.rotation.z = 1.5;
    pole.show(0, 0.82, 0.26);
    s.tl.to(pole.pivot.rotation, { z: 0.24, y: 2 * Math.PI, duration: 0.46, ease: 'power2.out' }, 0.03);
    const flame = miniature(s, s.p(0.49, 0.31, -0.63));
    for (let i = 0; i < 3; i++) {
      const arc = flame.part(new THREE.TorusGeometry(1.09 - 0.045 * i, i === 1 ? 0.056 : 0.017, 8, 64, 3.65 - i * 0.44),
        i === 1 ? '+#FF2A15' : '+#FF9124', [0, 0, 0.031 * i]);
      arc.rotation.z = (i - 1) * 0.22;
    }
    flame.show(0.28, 0.89, 0.31);
    s.tl.to(flame.pivot.rotation, { z: -2.13, duration: 0.57, ease: 'power2.out' }, 0.28);
    s.at(0.48, () => embers(s, s.p(1.28, 0.44, -0.26), { spread: 0.33, count: 26 }));
  },

  // A wristwatch makes one revolution backwards as a suit button becomes the trigger.
  'yoshikage-kira': (s) => {
    const m = miniature(s, s.p(-1.04, -0.02, 0.06));
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 4; i++) m.box('*#C6B298', [0, sign * (0.32 + 0.09 * i), 0], [0.27, 0.071, 0.075]);
    }
    m.rod('*#B99251', [0, 0, -0.07], [0, 0, 0.03], 0.34);
    m.ring('*#FFEAB5', [0, 0, 0.046], 0.318, 0.021);
    m.print((c, w) => {
      c.translate(w / 2, w / 2);
      c.fillStyle = '#351A4F'; c.beginPath(); c.arc(0, 0, w / 2, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#FBDFAE';
      for (let i = 0; i < 12; i++) { c.rotate(Math.PI / 6); c.fillRect(-3, -120, 6, i % 3 ? 15 : 25); }
      text(c, '8', { font: 'serif', size: 53, x: 0, y: 58, fill: '#F6BDCC' });
    }, [0, 0, 0.051], 0.61, 0.61);
    const hand = new THREE.Group();
    m.pivot.add(hand);
    m.box('+#FFA8CA', [0, 0.095, 0.067], [0.014, 0.29, 0.012], hand);
    m.rod('*#ECD092', [0, 0, 0.073], [-0.12, -0.05, 0.073], 0.016);
    m.ball('*#D6C1AC', [0, 0, 0.093], [0.032, 0.032, 0.032]);
    m.pivot.rotation.set(0.13, -0.21, -0.36);
    m.show(0, 0.86);
    const trigger = miniature(s, s.p(0.91, 0.14, 0.04));
    trigger.rod('*#AE84B8', [0, 0, -0.03], [0, 0, 0.08], 0.143);
    for (const x of [-0.041, 0.041]) for (const y of [-0.041, 0.041]) trigger.ball('#2D183E', [x, y, 0.08], [0.023, 0.023, 0.012]);
    trigger.show(0.05, 0.46, 0.2);
    s.tl.to(trigger.pivot.rotation, { y: Math.PI * 2, ease: 'power2.out', duration: 0.34 }, 0.07);
    s.at(0.44, () => {
      s.fx.sfx('ui_click', { volume: 0.7, rate: 0.69 });
      glint(s, trigger.carrier.position, { size: 0.77, color: '#FB8FD9' });
      sparks(s, trigger.carrier.position, { count: 22, color: ['#FF89C2', '#FFF8EA'], speed: [1.6, 3.8] });
    });
    s.tl.to(hand.rotation, { z: Math.PI * 2, duration: 0.39, ease: 'steps(12)' }, 0.44);
  },

  // The blade sinks into the ash. Its fire retreats from the tip back to the hilt.
  gwyn: (s) => {
    const m = miniature(s, s.p(0.93, 0.01, 0.08));
    m.cut('*#605651', [0, -0.28, 0], [[-0.1, 0.46], [-0.077, -0.65], [0, -0.92], [0.095, -0.64], [0.14, 0.46]], 0.075);
    m.rod('*#946B42', [-0.29, 0.41, 0], [0.29, 0.41, 0], 0.037);
    m.rod('#332524', [0, 0.41, 0], [0, 0.83, 0], 0.046);
    m.ring('*#D6983F', [0, 0.89, 0], 0.078, 0.019);
    m.part(new THREE.OctahedronGeometry(0.092), '+#FF7F18', [0, 0.4, 0.04]);
    for (let i = 0; i < 8; i++) {
      const t = 0.28 + i * 0.068, y = -0.81 + i * 0.15;
      const coal = m.rod(i % 2 ? '+#FF7222' : '+#FFBF39', [-0.037, y, 0.044], [0.05, y + 0.152, 0.044], 0.033, 0.013);
      s.tl.to(coal.scale, { x: 0, y: 0, z: 0, duration: 0.14 }, t);
      s.at(t, () => embers(s, s.p(0.94, y, 0.16), { count: 5, spread: 0.11, color: '#FF9930' }));
    }
    m.pivot.rotation.z = -0.17;
    fly(s, m.carrier, { from: s.p(1.37, 1.89, 0.02), to: s.p(0.91, -0.06, 0.12), dur: 0.23, ease: 'power3.in',
      onArrive: () => { sparks(s, s.p(0.78, -0.91), { count: 20, color: '#FF9922' }); s.fx.sfx('clash_hit', { volume: 0.37, rate: 0.66 }); } });
    s.tl.to(m.pivot.rotation, { z: -0.12, yoyo: true, repeat: 3, duration: 0.036 }, 0.23);
    s.drop(m.carrier, 0.84, 0.28);
  },

  // The two rollers part. Infernal ink writes itself on the contract and the seal ignites.
  malebolgia: (s) => {
    const m = miniature(s, s.p(-1.09, 0.03, 0.13));
    const page = m.box('#CDA56C', [0, 0, 0], [0.73, 1.07, 0.019]);
    m.print((c, w, h) => {
      c.strokeStyle = '#733E2B'; c.lineWidth = 3; c.strokeRect(9, 9, w - 18, h - 18);
      text(c, 'PACTUM', { x: w / 2, y: 48, size: 39, font: 'serif', fill: '#51221A' });
      for (let i = 0; i < 11; i++) {
        c.beginPath();
        for (let j = 0; j < 42 - (i % 3) * 5; j++) c.lineTo(26 + j * 5, 96 + i * 15 + Math.sin(j * 183 + i * 12) * 4);
        c.stroke();
      }
    }, [0, 0, 0.012], 0.69, 1.02, page);
    page.scale.y = 0.03;
    m.pivot.rotation.z = 0.14;
    for (const sign of [-1, 1]) {
      const scroll = m.rod('*#AD682F', [-0.41, 0, 0.05], [0.41, 0, 0.05], 0.051);
      s.tl.to(scroll.position, { y: sign * 0.53, duration: 0.33, ease: 'power2.out' }, 0.05);
    }
    s.tl.to(page.scale, { y: 1, duration: 0.33, ease: 'power2.out' }, 0.05);
    const seal = new THREE.Group(); seal.position.set(0.09, -0.32, 0.09);
    m.pivot.add(seal);
    m.rod('#9B1C1B', [0, 0, -0.041], [0, 0, 0.034], 0.118, 0.118, seal);
    m.cut('+#86FD44', [0, 0, 0.046], starShape(0.085, 0.032), 0.018, seal).rotation.z = Math.PI;
    seal.visible = false;
    s.tl.set(seal, { visible: true }, 0.42);
    s.tl.from(seal.position, { z: 1.4, duration: 0.13, ease: 'power3.in' }, 0.42);
    s.at(0.55, () => {
      glint(s, s.p(-0.9, -0.25, 0.28), { color: '#99FF3F', size: 0.4 });
      embers(s, s.p(-1.04, -0.41, 0.15), { color: '#72FF47', count: 26, spread: 0.22 });
    });
    m.show(0, 0.88);
  },

  // Two ranks of bronze spears converge, ringing past each other like a closing portcullis.
  ares: (s) => {
    for (const sign of [-1, 1]) {
      const m = miniature(s, s.p(sign * 0.84, -0.24, -0.52));
      for (let i = 0; i < 4; i++) {
        const joint = new THREE.Group();
        joint.position.set(sign * i * 0.14, -0.56, -i * 0.13);
        m.pivot.add(joint);
        m.rod('*#A66E39', [0, -0.73, 0], [0, 1.62, 0], 0.022, 0.022, joint);
        m.cut('*#E0B060', [0, 1.84, 0], [[0, 0.27], [0.102, -0.18], [0, -0.26], [-0.102, -0.18]], 0.039, joint);
        m.rod('+#F98531', [0, 1.62, 0.024], [0, 2.06, 0.024], 0.011, 0.002, joint);
        joint.rotation.z = -sign * (0.93 + i * 0.11);
        s.tl.to(joint.rotation, { z: sign * (0.34 + 0.18 * i), ease: 'power3.inOut', duration: 0.36 }, 0.039 * i);
        s.tl.to(joint.rotation, { z: sign * (0.22 - 0.1 * i), ease: 'sine.inOut', duration: 0.32 }, 0.52 + 0.027 * i);
      }
      m.show(0, 0.93);
    }
    s.at(0.43, () => { sparks(s, s.p(0, 0.93, -0.18), { color: '#FFBD64', count: 22 }); s.fx.sfx('clash_crack', { volume: 0.4, rate: 0.8 }); });
  },

  // The blade drinks the red stones, then cuts a thin fault in the room.
  'skull-knight': (s) => {
    const m = miniature(s, s.p(-0.94, 0.02, 0.14));
    const steel = '*#C1C1AC';
    m.cut(steel, [0, 0.25, 0], [[0, 1.09], [-0.111, 0.77], [-0.087, -0.5], [0.087, -0.5], [0.111, 0.77]], 0.065);
    m.rod('#3B2626', [0, -0.92, 0], [0, -0.49, 0], 0.042);
    m.ring(steel, [0, -0.92, 0], 0.069, 0.023);
    for (const sign of [-1, 1]) {
      m.rod(steel, [0, -0.49, 0], [sign * 0.32, -0.41, 0], 0.069, 0.016);
      m.rod(steel, [sign * 0.27, -0.43, 0], [sign * 0.27, -0.24, 0], 0.049, 0);
    }
    m.show(0, 0.87, 0.2);
    for (let i = 0; i < 6; i++) {
      const t = 0.05 + i * 0.047;
      const stone = m.ball(i % 2 ? '#9D1A24' : '+#CD1E27', [0, -0.35 + i * 0.199, 0.054], [0.063, 0.085, 0.038]);
      s.tl.from(stone.position, { x: -0.69 - 0.24 * Math.sin(i), y: 1.36 - i * 0.45, duration: 0.23, ease: 'power2.in' }, t);
    }
    m.pivot.rotation.z = 0.31;
    s.tl.to(m.pivot.rotation, { z: -2.04, y: -0.6, duration: 0.19, ease: 'power3.in' }, 0.49);
    s.at(0.66, () => {
      s.fx.slash(s.p(0.79, 0.02, 0.13), { color: '#FBEEE9', length: 2.67, width: 0.025, angle: -1.02, intensity: 3.2, duration: 0.46 });
      s.fx.sfx('mythic_glass', { rate: 0.61, volume: 0.29 });
    });
  },

  // Six irises open from the centre out. The narrow crescents turn on independent axes.
  kokushibo: (s) => {
    for (const side of [-1, 1]) {
      const m = miniature(s, s.p(side * 1.04, 0.09, -0.11));
      for (let j = -1; j <= 1; j++) {
        const eye = new THREE.Group();
        m.pivot.add(eye);
        eye.position.set(-side * j * j * 0.053, j * 0.37, 0);
        eye.rotation.z = side * (0.15 - j * 0.36);
        m.ball('#521034', [0, 0, 0], [0.36, 0.163, 0.084], eye);
        m.ball('#FF7732', [0, 0, 0.044], [0.294, 0.115, 0.086], eye);
        m.ball('+#FFBE31', [0, 0, 0.127], [0.098, 0.098, 0.038], eye);
        const pupil = m.ball('#1E0A31', [0, 0, 0.176], [0.029, 0.094, 0.019], eye);
        eye.scale.y = 0.001;
        s.tl.to(eye.scale, { y: 1, duration: 0.13, ease: 'power2.out' }, (j + 1) * 0.092);
        s.tl.to(pupil.position, { x: -side * 0.053, duration: 0.089 }, 0.34);
        const arc = m.part(new THREE.TorusGeometry(0.31, 0.015, 8, 41, 3.7), '+#E6B75A', [side * 0.18, j * 0.58, -0.2]);
        arc.scale.setScalar(0.01);
        s.tl.to(arc.scale, { x: 1, y: 1, z: 1, duration: 0.19 }, 0.31 + j * 0.064);
        s.tl.to(arc.rotation, { z: side * 4.3 + j, x: j * 0.5, duration: 0.71 }, 0.16);
      }
      m.show(0, 0.81, 0.12);
    }
    s.at(0.42, () => s.fx.sfx('vfx_slash', { volume: 0.42, rate: 1.26 }));
  },

  // Five sabres select their target. The patch flicks away from the golden eye.
  'king-bradley': (s) => {
    const iris = miniature(s, s.p(0.97, 0.52, -0.02));
    iris.ball('#78182C', [0, 0, 0], [0.31, 0.18, 0.08]);
    iris.ring('+#FFE076', [0, 0, 0.088], 0.118, 0.018);
    iris.cut('+#F9D756', [0, 0, 0.097], starShape(0.09, 0.044, 6), 0.016);
    const patch = iris.ball('#181827', [0, 0, 0.18], [0.324, 0.25, 0.031]);
    iris.show(0, 0.71);
    s.tl.to(patch.position, { x: 1.52, y: 0.86, duration: 0.21, ease: 'power2.in' }, 0.15);
    s.tl.to(patch.rotation, { z: 2.87, duration: 0.22 }, 0.13);
    s.at(0.33, () => glint(s, s.p(0.97, 0.52, 0.19), { size: 0.57, color: '#FFE680' }));
    for (let i = 0; i < 5; i++) {
      const m = miniature(s, s.center);
      m.rod('*#B7CDDF', [-0.28, 0, 0], [0.74, 0, 0], 0.036, 0.008);
      m.rod('*#BE914D', [-0.28, -0.135, 0], [-0.28, 0.135, 0], 0.022);
      m.rod('#292124', [-0.59, 0, 0], [-0.28, 0, 0], 0.037);
      m.ring('*#D6A455', [-0.43, -0.033, 0], 0.12, 0.015).scale.x = 1.26;
      const t = 0.21 + i * 0.076;
      m.pivot.rotation.z = (i - 2) * 0.29;
      fly(s, m.carrier, { from: s.p(-2.39, (2 - i) * 0.39, -0.13), to: s.p(2.56, (i - 2) * 0.59, -0.35),
        t, dur: 0.29, ease: 'power1.in', trail: { width: 0.016, intensity: 1.7, color: '#D4F4FF' } });
      s.drop(m.carrier, t + 0.26, 0.09);
    }
  },

  // An illuminated folio opens. The loose leaves flip over as the paired bayonets meet.
  'alexander-anderson': (s) => {
    const book = miniature(s, s.p(0, 1.1, -0.03));
    for (const sign of [-1, 1]) {
      const hinge = new THREE.Group();
      book.pivot.add(hinge);
      hinge.rotation.y = -sign * 1.51;
      book.box('#5D2523', [sign * 0.245, 0, -0.035], [0.49, 0.57, 0.06], hinge);
      book.box('#EBDCB2', [sign * 0.23, 0, 0.023], [0.46, 0.53, 0.052], hinge);
      book.print((c, w, h) => {
        c.fillStyle = '#53372D';
        for (let i = 0; i < 11; i++) c.fillRect(22, 38 + i * 21, w - 56 - (i % 3) * 18, 6);
        c.fillStyle = '#9D2128'; c.fillRect(116, 49, 15, h * 0.58); c.fillRect(73, 100, 103, 14);
      }, [sign * 0.23, 0, 0.054], 0.45, 0.52, hinge);
      s.tl.to(hinge.rotation, { y: -sign * 0.26, ease: 'power3.out', duration: 0.26 }, 0.08);
      const blade = miniature(s, s.p(sign * 0.97, 0.01, 0.05));
      blade.cut('*#CACED3', [0, 0.16, 0], [[-0.058, -0.51], [-0.056, 0.67], [0.061, 0.96], [0.061, -0.51]], 0.043);
      blade.rod('+#FFE4A1', [-0.043, -0.43, 0.033], [-0.043, 0.59, 0.033], 0.009);
      blade.rod('*#B6974C', [-0.158, -0.52, 0], [0.158, -0.52, 0], 0.025);
      blade.rod('#221C22', [0, -0.85, 0], [0, -0.51, 0], 0.052);
      blade.pivot.rotation.z = -sign * 1.05;
      blade.show(0.17, 0.87, 0.19);
      s.tl.to(blade.pivot.rotation, { z: sign * 0.75, duration: 0.32, ease: 'power3.inOut' }, 0.32);
      const p = s.p(sign * 0.49, 0.06, -0.42);
      s.tl.to(blade.carrier.position, { x: p.x, y: p.y, z: p.z, duration: 0.28 }, 0.33);
    }
    book.show(0, 0.87);
    s.at(0.59, () => { sparks(s, s.p(0, 0.78, -0.11), { color: '#FFD784', count: 15 }); s.fx.sfx('clash_crack', { volume: 0.37, rate: 1.31 }); });
  },

  // Seven sources, seven lights. Each gemstone leaves a spark in the holy sword.
  'lay-glanzudlii': (s) => {
    const m = miniature(s, s.p(0.94, 0, 0.07));
    m.cut('*#EBDEAF', [0, 0.25, 0], [[0, 1.04], [-0.101, 0.53], [-0.08, -0.34], [-0.16, -0.42], [0, -0.54], [0.16, -0.42], [0.08, -0.34], [0.101, 0.53]], 0.068);
    m.rod('+#68BDFF', [0, 0.97, 0.045], [0, -0.47, 0.045], 0.007, 0.024);
    m.rod('*#C19745', [0, -0.89, 0], [0, -0.45, 0], 0.046);
    m.ring('*#DDAC47', [0, -0.44, 0], 0.118, 0.023);
    m.part(new THREE.OctahedronGeometry(0.094), '+#4F75FF', [0, -0.44, 0.06]);
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) m.rod('*#F1C86D', [0, -0.47, 0], [side * (0.39 - i * 0.07), -0.21 - i * 0.17, 0], 0.036, 0);
    }
    m.show(0, 0.97, 0.29);
    for (let i = 0; i < 7; i++) {
      const gem = miniature(s, s.center);
      const t = i * 0.066;
      const p = s.p(-0.83 - 0.48 * Math.sin(i * Math.PI / 6), 0.84 - 0.274 * i, 0.09);
      gem.part(new THREE.OctahedronGeometry(0.117), i % 2 ? '+#EED270' : '+#55AEFF', [0, 0, 0]).scale.y = 1.42;
      fly(s, gem.carrier, { t: t + 0.19, dur: 0.32, from: p, to: s.p(0.94, -0.445 + 0.21 * i, 0.05), arc: 0.91 - 0.3 * i,
        ease: 'power2.inOut', trail: { color: '#9FDBFF', width: 0.026 }, onArrive: () => glint(s, gem.carrier.position, { size: 0.33 }) });
      gem.carrier.visible = true;
      gem.show(t, t + 0.49, 0.11);
    }
    s.at(0.86, () => s.fx.sfx('synergy_link', { volume: 0.46, rate: 0.89 }));
  },

  // A concealed hinge unfolds the burial blade. The moon catches only the cutting edge.
  gehrman: (s) => {
    const m = miniature(s, s.p(-1.04, -0.02, 0.06));
    m.rod('*#827868', [0, -1.02, 0], [0, 0.79, 0], 0.029);
    m.rod('#33201B', [0, -0.31, 0], [0, 0.24, 0], 0.043);
    const hinge = new THREE.Group();
    m.pivot.add(hinge); hinge.position.set(0, 0.73, 0);
    const spine = new THREE.CatmullRomCurve3([
      new THREE.Vector3(-0.2, 0, 0), new THREE.Vector3(0.25, 0.16, 0),
      new THREE.Vector3(0.82, 0.096, 0), new THREE.Vector3(1.37, -0.21, 0),
    ]);
    const pts: [number, number][] = [];
    for (let j = 0; j <= 20; j++) {
      const v = spine.getPoint(j / 20);
      pts.push([v.x, v.y]);
    }
    for (let j = 20; j >= 0; j--) {
      const v = spine.getPoint(j / 20);
      pts.push([v.x, v.y + Math.sin(j * Math.PI / 20) * 0.17]);
    }
    m.cut('*#A6B4BF', [0.585, 0.054, 0], pts, 0.044, hinge);
    m.part(new THREE.TubeGeometry(spine, 31, 0.012, 7), '+#D7E8FC', [0, 0, 0.026], hinge);
    m.ring('*#AA8454', [0, 0.04, 0.052], 0.071, 0.022);
    hinge.rotation.z = -1.54;
    m.pivot.rotation.z = -0.1;
    m.show(0, 0.86);
    s.tl.to(hinge.rotation, { z: 0.29, duration: 0.24, ease: 'power3.out' }, 0.17);
    s.at(0.27, () => {
      s.fx.sfx('card_place', { volume: 0.45, rate: 0.71 });
      glint(s, s.p(-0.56, 1.06, 0.23), { color: '#CADBF8' });
    });
    s.tl.to(m.pivot.rotation, { z: -1.74, y: -0.61, duration: 0.26, ease: 'power3.in' }, 0.42);
    const stop = s.fx.trail(hinge, { color: '#BEDEFF', width: 0.086, intensity: 1.9 });
    s.at(0.76, () => stop(0.16));
  },

  // A spare sword is tossed to the opponent point first. The gold one stays aloft.
  'meta-knight': (s) => {
    const gift = miniature(s, s.p(0.83, 0.47, 0.06));
    gift.rod('*#DEEBED', [0, -0.08, 0], [0, 0.62, 0], 0.083, 0.005);
    gift.rod('*#AF8146', [-0.16, -0.08, 0], [0.16, -0.08, 0], 0.036);
    gift.rod('#4F56BC', [0, -0.38, 0], [0, -0.082, 0], 0.043);
    gift.ball('+#75CDFF', [0, -0.38, 0], [0.061, 0.061, 0.061]);
    const land = s.p(-0.84, -0.36, 0.18);
    fly(s, gift.carrier, { from: s.p(0.68, 0.47, 0.06), to: land, arc: 0.92, t: 0.02, dur: 0.48,
      spin: [0, 0, 19.33], ease: 'none', trail: { width: 0.028, color: '#DDE2FA' },
      onArrive: () => { sparks(s, s.p(-0.8, -0.93), { count: 15 }); s.fx.sfx('clash_hit', { volume: 0.28, rate: 1.41 }); } });
    s.drop(gift.carrier, 0.91);
    const m = miniature(s, s.p(1.03, -0.04, 0.02));
    m.cut('*#FFD763', [0, 0.28, 0], [[0, 0.92], [-0.086, 0.51], [-0.07, -0.35], [0.07, -0.35], [0.086, 0.51]], 0.062);
    m.rod('#6451A3', [0, -0.74, 0], [0, -0.31, 0], 0.048);
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 3; i++) m.rod('+#FFBE2E', [sign * 0.04, i * 0.27 - 0.31, 0], [sign * (0.32 - 0.044 * i), 0.23 * i, 0], 0.064, 0.002);
    }
    m.ring('*#DC9237', [0, -0.33, 0], 0.099, 0.018);
    m.part(new THREE.OctahedronGeometry(0.095), '+#F93255', [0, -0.33, 0.057]);
    m.show(0.3, 0.91, 0.26);
    m.pivot.rotation.z = -1.21;
    s.tl.to(m.pivot.rotation, { z: 0.27, y: Math.PI * 2, duration: 0.53, ease: 'power2.out' }, 0.28);
    s.at(0.68, () => glint(s, s.p(0.91, 0.79, 0.2), { size: 0.57, color: '#FFDF84' }));
  },

  // Two tears in space share a single spinning medallion. It reappears across the card.
  ciri: (s) => {
    for (const sign of [-1, 1]) {
      const gate = miniature(s, s.p(sign * 1.04, sign * 0.1, -0.16));
      for (let i = 0; i < 3; i++) {
        const hoop = gate.ring(i === 1 ? '+#E6FFF1' : '+#58F18C', [0, 0, -0.04 * i], 0.79 - i * 0.049, 0.015);
        hoop.scale.x = 0.31;
        hoop.rotation.z = -0.13 + i * 0.09;
      }
      gate.pivot.rotation.z = -sign * 0.25;
      gate.show(sign < 0 ? 0 : 0.26, sign < 0 ? 0.51 : 0.89, 0.23);
      s.at(sign < 0 ? 0.23 : 0.51, () => motes(s, gate.carrier.position, { spread: [0.16, 0.72, 0.1], color: '#45EBA8', count: 19 }));
    }
    const m = miniature(s, s.p(-1.84, -0.22, 0.14));
    m.rod('*#66757A', [0, 0, -0.03], [0, 0, 0.05], 0.193);
    m.ring('*#E6E7D7', [0, 0, 0.057], 0.183, 0.015);
    m.cut('*#EDF6FF', [0, 0, 0.065], [[-0.123, 0.11], [-0.035, 0.08], [0.035, 0.08], [0.123, 0.11], [0.09, -0.03], [0, -0.133], [-0.09, -0.03]], 0.026);
    for (const sign of [-1, 1]) m.ball('+#40D899', [sign * 0.044, 0.02, 0.086], [0.03, 0.014, 0.01]);
    const a = s.p(-1.04, -0.1, -0.07), b = s.p(1.04, 0.1, -0.07), end = s.p(0.78, 0.61, 0.18);
    s.tl.to(m.carrier.position, { x: a.x, y: a.y, z: a.z, duration: 0.26, ease: 'power2.in' }, 0.06);
    s.tl.set(m.carrier, { visible: false }, 0.32);
    s.tl.set(m.carrier.position, { x: b.x, y: b.y, z: b.z }, 0.38);
    s.tl.set(m.carrier, { visible: true }, 0.39);
    s.tl.to(m.carrier.position, { x: end.x, y: end.y, z: end.z, ease: 'power2.out', duration: 0.41 }, 0.39);
    s.tl.to(m.pivot.rotation, { y: Math.PI * 4, duration: 0.73, ease: 'power1.inOut' }, 0.03);
    s.drop(m.carrier, 0.87);
  },

  // Scales of judgement. Paired swords descend beside a split halo.
  gabriel: (s) => {
    const halo = miniature(s, s.p(0, 1.16, -0.23));
    for (let i = 0; i < 4; i++) {
      const section = halo.part(new THREE.TorusGeometry(0.86, 0.027, 9, 36, 1.44), '+#FFD262', [0, 0, 0]);
      section.rotation.z = i * Math.PI / 2;
    }
    halo.pivot.rotation.x = -1.08;
    halo.show(0, 0.86, 0.31);
    s.tl.to(halo.pivot.rotation, { z: 2.9, x: -1.31, duration: 0.84 }, 0);
    for (const sign of [-1, 1]) {
      const m = miniature(s, s.center);
      m.cut('*#FFF5CB', [0, -0.27, 0], [[-0.077, 0.43], [-0.071, -0.63], [0, -0.97], [0.071, -0.63], [0.077, 0.43]], 0.057);
      m.rod('*#B88A49', [0, 0.39, 0], [0, 0.79, 0], 0.037);
      m.rod('+#FFE261', [0, 0.39, 0.037], [0, -0.91, 0.037], 0.012);
      for (const side of [-1, 1]) m.rod('+#FFE6A5', [0, 0.4, 0], [side * 0.33, 0.5, 0], 0.053, 0.012);
      m.ring('*#BE903F', [0, 0.41, 0.044], 0.118, 0.024);
      m.part(new THREE.OctahedronGeometry(0.077), sign < 0 ? '+#EE533A' : '+#4CB4FF', [0, 0.41, 0.06]);
      const t = sign < 0 ? 0 : 0.18;
      fly(s, m.carrier, { t, dur: 0.28, from: s.p(sign * 1.53, 2.6, -0.18), to: s.p(sign * 0.94, 0, 0.04),
        ease: 'power3.in', onArrive: () => sparks(s, s.p(sign * 0.96, -0.9), { color: '#F6D380', count: 17, speed: [1, 3] }) });
      s.tl.to(m.pivot.rotation, { y: Math.PI, z: sign * 0.22, duration: 0.36, ease: 'power2.out' }, t + 0.28);
      s.drop(m.carrier, 0.87);
    }
  },

  // The hand chooses mercy. The blade retracts and the cold hilt falls away.
  'luke-skywalker': (s) => {
    const { m, plasma } = plasmaSword(s, -0.92, '#28FF73', '*#BB8051', 0.14);
    m.pivot.rotation.z = -0.81;
    s.tl.to(m.pivot.rotation, { z: 0.17, y: 0.24, duration: 0.36, ease: 'power2.out' }, 0.05);
    s.tl.to(plasma.scale, { y: 0.001, duration: 0.15, ease: 'power1.in' }, 0.47);
    s.at(0.57, () => s.fx.sfx('ui_panel_close', { volume: 0.53, rate: 0.73 }));
    const end = s.p(-1.91, -0.31, -0.29);
    s.tl.to(m.carrier.position, { x: end.x, z: end.z, ease: 'none', duration: 0.31 }, 0.62);
    s.tl.to(m.carrier.position, { y: end.y + 0.59, duration: 0.14, ease: 'power1.out' }, 0.62);
    s.tl.to(m.carrier.position, { y: end.y - 0.1, duration: 0.21, ease: 'power1.in' }, 0.76);
    s.tl.to(m.pivot.rotation, { z: 5, duration: 0.33, ease: 'none' }, 0.62);
  },

  // A low violet guard turns the lightning back along the blade.
  'mace-windu': (s) => {
    const { m } = plasmaSword(s, 1.08, '#BF47FF', '*#F2C04B', 0.09);
    m.pivot.rotation.z = 2.92;
    s.tl.to(m.pivot.rotation, { z: 0.36, y: -0.16, ease: 'power2.out', duration: 0.31 }, 0.11);
    s.tl.to(m.pivot.rotation, { z: 0.53, duration: 0.047, yoyo: true, repeat: 3 }, 0.43);
    s.tl.to(m.pivot.rotation, { z: -1.32, ease: 'power2.in', duration: 0.21 }, 0.63);
    for (let i = 0; i < 3; i++) s.at(0.37 + i * 0.09, () => {
      const touch = s.p(0.91, 0.47 - i * 0.091, 0.11);
      s.fx.bolt(s.p(2.64, -0.91 + 0.71 * i, 0.14), touch, { color: '#A476FF', width: 0.022, branches: 1, duration: 0.15 });
      sparks(s, touch, { color: ['#C6B9FF', '#FFFFFF'], count: 8, speed: [1, 3.2] });
    });
    s.at(0.73, () => s.fx.bolt(s.p(1.15, 0.71, 0.06), s.p(2.71, 1.9, -0.17), { color: '#FCE6FF', width: 0.043, branches: 3, duration: 0.24 }));
  },
};

export default epic;
