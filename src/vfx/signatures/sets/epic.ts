import * as THREE from 'three/webgpu';
import {
  type Sig, type SignatureSet, embers, fly, glint, motes, smoke, sparks, starShape, text,
} from '../kit';
import { miniature } from './miniature';
import { hand as makeHand } from './hand';
import { chainAlong } from './chain';

function plasmaSword(s: Sig, side: number, light: string, metal: string, t: number, off = 0.78) {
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
    s.fx.light(s.p(side, 0.27, 0.63), { color: light, intensity: 5.3, duration: off });
    s.fx.sfx('mythic_laser', { volume: 0.3, rate: 0.64 });
  });
  const stop = s.fx.trail(tip, { color: light, width: 0.103, intensity: 1.61, length: 10 });
  s.at(off, () => stop(0.18));
  return { m, plasma };
}

/** Physical pieces for the epic cards that had no signature. All timings in this file
 * start on the card's own action cue, after its approach and anticipation. */
const epic: SignatureSet = {
  // A pair of articulated fans. The outside blades fold first, then the serrated wings open.
  'millions-knives': (s) => {
    const tau = 2 * Math.PI;
    const halo = miniature(s, s.p(0, 0.21, -0.647));
    halo.ring('*#9DADC1', [0, 0, 0], 0.998, 0.031);
    halo.ring('+#7FB9EC', [0, 0, 0.027], 0.941, 0.009);
    halo.show(0.062, 0.857, 0.307);
    s.tl.to(halo.pivot.rotation, { z: 1.066, duration: 0.526, ease: 'power2.out' }, 0.128);
    s.tl.to(halo.pivot.rotation, { x: 1.437, z: 2.162, duration: 0.327, ease: 'power2.inOut' }, 0.537);
    // A chain of small rotor teeth flies apart after the outer fans close.
    for (let j = 0; j < 20; j++) {
      const pin = new THREE.Group();
      halo.pivot.add(pin);
      pin.rotation.z = j * tau / 20;
      const tooth = halo.cut('*#DAE0DF', [0, 1.032, 0], [[0, 0.307], [-0.059, 0.151], [0, -0.135], [0.071, 0.086]], 0.033, pin);
      tooth.rotation.z = -1.318;
      s.tl.to(tooth.rotation, { z: -0.693, y: 1.0, duration: 0.273, ease: 'power1.inOut' }, 0.173 + 0.009 * j);
      s.tl.to(tooth.rotation, { z: 0, y: 0, duration: 0.153, ease: 'back.out(1.7)' }, 0.542 + 0.006 * j);
      s.tl.to(tooth.position, { y: 2.037 + (j % 4) * 0.24, duration: 0.239, ease: 'power1.in' }, 0.67 + 0.004 * j);
    }
    for (const sign of [-1, 1]) {
      const m = miniature(s, s.p(sign * 0.414, 0.139, -0.318));
      m.carrier.scale.x = sign * s.fit(1, 0.771);
      const wing = new THREE.Group();
      m.pivot.add(wing);
      wing.position.y = -0.073;
      m.rod('*#7487A3', [-0.122, 0.108, 0], [0.304, -0.353, 0], 0.088, 0.047, wing);
      for (let i = 0; i < 9; i++) {
        const hinge = new THREE.Group();
        wing.add(hinge);
        const length = (1.491 - 0.072 * i) * s.fit(1, 0.908);
        m.cut('*#ECDFD1', [0, length / 2, 0], [[0, 0], [-0.081, 0.34], [-0.073, length * 0.507],
          [-0.037, length * 0.844], [0.105, length], [0.047, length * 0.513], [0.112, length * 0.428],
          [0.061, length * 0.433], [0.122, length * 0.339], [0.047, length * 0.362], [0.091, length * 0.26]], 0.033, hinge);
        m.rod('+#86ADE0', [0, 0.174, 0.026], [0.026, length * 0.844, 0.026], 0.013, 0.002, hinge);
        m.rod('*#706F84', [-0.036, 0.271, 0.029], [-0.021, length * 0.692, 0.026], 0.012, 0.002, hinge);
        m.ring('*#A29BA0', [0, 0.134, 0.011], 0.043, 0.011, hinge);
        const rivet = m.ball('*#353950', [0, 0, 0.056], [0.058, 0.058, 0.048], hinge);
        const tip = new THREE.Group();
        tip.position.set(0.096, length, 0.02);
        hinge.add(tip);
        hinge.position.set(0.037 * i, -0.043 * i, i * -0.014);
        hinge.rotation.z = 0.261;
        const t = i * 0.026;
        s.tl.to(hinge.rotation, { z: -(0.211 + i * 0.241), y: 0.147 + i * 0.061, ease: 'power3.out', duration: 0.237 }, t);
        s.tl.to(hinge.rotation, { z: -2.146 + 0.03 * i, x: 0.672, duration: 0.213, ease: 'power2.in' }, 0.454 + i * 0.015);
        s.tl.to(hinge.rotation, { z: -(1.099 + i * 0.191), x: -0.069, duration: 0.193, ease: 'power2.out' }, 0.711 + i * 0.017);
        s.at(t + 0.156, () => glint(s, rivet.getWorldPosition(new THREE.Vector3()), { size: 0.111, color: '#67AAED' }));
        if (i % 3 === 0) {
          let stop: ((fade?: number) => void) | undefined;
          s.at(t + 0.043, () => { stop = s.fx.trail(tip, { color: '#C6D9F0', width: 0.024, length: 10 }); });
          s.at(t + 0.222, () => stop?.(0.157));
        }
      }
      m.show(0, 0.874, 0.146);
      s.tl.to(wing.rotation, { y: -0.321, z: 0.063, duration: 0.274, ease: 'sine.inOut' }, 0.237);
      s.tl.to(wing.rotation, { y: 0.076, z: -0.202, duration: 0.202, ease: 'sine.inOut' }, 0.516);
    }
    s.at(0.56, () => s.fx.sfx('mythic_sword_draw', { rate: 0.82, volume: 0.37 }));
  },

  // The brass observatory turns. Five little stars fly out and stitch a diadem above the card.
  rosalina: (s) => {
    const cx = s.fit(-1.04, -0.934);
    const m = miniature(s, s.p(cx, -0.064, 0.08));
    const axis = new THREE.Group();
    m.pivot.add(axis);
    axis.rotation.z = 0.408;
    m.ball('#174B80', [0, 0, 0], [0.226, 0.226, 0.226]);
    for (let j = 0; j < 5; j++) {
      const latitude = (j - 2) * 0.073;
      const r = Math.sqrt(0.232 ** 2 - latitude ** 2);
      m.ring(j === 2 ? '*#FFDB82' : '+#45BBCF', [0, latitude, 0], r, 0.007, axis).rotation.x = Math.PI / 2;
    }
    for (let i = 0; i < 3; i++) m.ring('*#F0CB80', [0, 0, 0], 0.246, 0.009, axis).rotation.y = i * Math.PI / 3;
    // The graduated horizon stays fixed while the inclined ecliptic turns.
    const horizon = new THREE.Group();
    m.pivot.add(horizon);
    horizon.rotation.x = 1.24;
    m.ring('*#F6CB6D', [0, 0, 0], 0.398, 0.019, horizon);
    m.ring('*#C48638', [0, 0, 0], 0.335, 0.011, horizon);
    for (let i = 0; i < 36; i++) {
      const a = i * Math.PI / 18;
      const d = i % 3 === 0;
      const bar = m.box(d ? '*#FFF5B4' : '*#EBB961', [0.369 * Math.cos(a), 0.369 * Math.sin(a), 0], [d ? 0.061 : 0.029, 0.012, 0.013], horizon);
      bar.rotation.z = a;
    }
    m.ring('*#FCCF7A', [0, 0, 0], 0.36, 0.015).rotation.z = 0.408;
    m.ring('*#FEC668', [0, 0, 0], 0.304, 0.018, axis).rotation.x = 1.161;
    m.rod('*#FDD967', [0, -0.394, 0], [0, 0.455, 0], 0.018, 0.013, axis);
    m.cut('#FFF796', [-0.181, 0.417, 0], starShape(0.1, 0.049));
    m.rod('*#B07543', [0, -0.578, 0], [0, -0.348, 0], 0.121, 0.035);
    m.rod('*#EDC073', [0, -0.59, 0], [0, -0.55, 0], 0.222, 0.154);
    m.show(0, 0.884, 0.23);
    s.tl.to(axis.rotation, { y: s.ctx.sm.rig.calm ? 1.26 : 5.57, ease: 'sine.inOut', duration: 0.94 }, 0.03);
    const wx = s.fit(1.02, 0.931);
    const wand = miniature(s, s.p(wx, -0.12, 0.1));
    wand.rod('*#B9D2D7', [0, -0.552, 0], [0, 0.412, 0], 0.029, 0.014);
    for (let i = 0; i < 3; i++) wand.ring('*#F5C45A', [0, -0.501 + i * 0.048, 0], 0.033, 0.009).rotation.x = 1.57;
    const points = starShape(0.221, 0.116);
    points.forEach(([x, y], i) => {
      const [a, b] = points[(i + 1) % points.length]!;
      wand.rod('*#FBD269', [x, 0.51 + y, 0], [a, 0.51 + b, 0], 0.018);
      if (!(i % 2)) wand.ball('#FFEDAC', [x, 0.51 + y, 0], [0.024, 0.024, 0.024]);
    });
    wand.pivot.rotation.z = -0.84;
    wand.show(0.136, 0.934, 0.23);
    s.tl.to(wand.pivot.rotation, { z: 0.074, duration: 0.436, ease: 'back.out(1.6)' }, 0.145);
    // Each star takes its own arc from the observatory. Join the new point
    // to the last one on the exact note, leaving a luminous diadem.
    const sky = miniature(s, s.p(0, 0, -0.186));
    const span = s.fit(1, 0.904);
    const route = [[1.016, 0.861], [0.517, 1.165], [0, 1.033], [-0.526, 1.195], [-1.004, 0.846]] as const;
    route.forEach(([x, y], i) => {
      const t = 0.113 + 0.072 * i;
      const arrive = t + 0.454;
      const color = ['#FDE574', '#8AF5EF', '#FFF6D6', '#FFC5E9', '#FED871'][i]!;
      const dest = s.p(x * span, y, -0.186);
      const star = miniature(s, dest);
      star.cut(color, [0, 0, 0], starShape(0.14, 0.073), 0.044);
      star.ball(color, [0, 0, 0.002], [0.088, 0.094, 0.065]);
      for (const sign of [-1, 1]) {
        const eye = star.ball('#13203D', [sign * 0.029, 0.008, 0.066], [0.012, 0.029, 0.009]);
        s.tl.to(eye.scale, { y: 0.003, duration: 0.03, yoyo: true, repeat: 1 }, arrive + 0.021);
      }
      star.show(t, 0.962, 0.145);
      fly(s, star.carrier, { from: s.p(cx - 0.18, 0.351, 0.092), to: dest, arc: 0.725 - i * 0.108, t, dur: 0.454,
        spin: [0, 0, s.ctx.sm.rig.calm ? 0.34 : Math.PI * 2 / 0.454], ease: 'sine.inOut',
        trail: { width: 0.026, length: 10, color }, onArrive: () => glint(s, dest, { size: 0.274, life: 0.114, color }) });
      const [a, b] = route[i - 1] ?? [0, 0];
      const line = sky.rod('+#FDE791', [x * span, y, 0], i ? [a * span, b, 0] : [wx - 0.038, 0.389, 0.286], 0.006);
      line.scale.y = 0.001;
      s.tl.to(line.scale, { y: 1, duration: 0.071, ease: 'power2.out' }, arrive - 0.047);
    });
    s.drop(sky.carrier, 0.94);
    s.at(0.559, () => glint(s, s.p(wx - 0.038, 0.389, 0.144), { size: 0.354, color: '#A8FCFD' }));
  },

  // Two golden ankhs rise in opposition. One turns edge-on and stamps its seal into the other.
  'doctor-fate': (s) => {
    const top = s.p(0, 1.137, -0.084);
    const gold = '*#F2C053';
    const seal = miniature(s, top);
    // A continuous rope ring with a horizontal tie. Opposite bands wind
    // into the same shen as the two ankhs close, front against back.
    for (let j = 0; j < 2; j++) {
      const rope = Array.from({ length: 193 }, (_, i) => {
        const a = i * Math.PI / 96, b = 24 * a + j * Math.PI, r = 0.483 + 0.018 * Math.sin(b);
        return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, Math.cos(b) * 0.018 - 0.187);
      });
      seal.part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rope), 192, 0.015, 6), j ? gold : '*#B07426', [0, 0, 0]);
    }
    seal.rod(gold, [-0.233, -0.486, -0.193], [0.233, -0.486, -0.193], 0.036);
    seal.ring('#2364AD', [0, 0, -0.217], 0.384, 0.057);
    for (let j = 0; j < 24; j++) {
      const a = j * Math.PI / 12;
      const mark = seal.part(new THREE.OctahedronGeometry(0.022), j % 3 ? '*#FFDB78' : '+#75CDFF',
        [Math.cos(a) * 0.386, Math.sin(a) * 0.386, -0.161]);
      mark.scale.x = j % 3 ? 1.378 : 2.386;
      mark.rotation.z = a;
    }
    seal.show(0.396, 0.975, 0.362);
    seal.pivot.rotation.set(0.79, 0, -1.32);
    s.tl.to(seal.pivot.rotation, { x: 0, z: 0, duration: 0.359, ease: 'power2.inOut' }, 0.401);
    for (const sign of [-1, 1]) {
      const x = sign * s.fit(1.023, 0.925);
      const hand = miniature(s, s.p(x, -0.382, 0.15));
      const palm = makeHand(s, hand.pivot, '*#F8CB69');
      palm.root.scale.set(sign * 1.383, 1.383, 1.383);
      palm.root.rotation.set(0.193, sign * 0.346, sign * 0.564, 'ZYX');
      hand.rod('*#B9852D', [0, -0.39, 0], [0, -0.134, 0], 0.138, 0.104, palm.root);
      for (let j = 0; j < 4; j++) hand.ring(j === 2 ? '#2161A9' : gold, [0, -0.332 + j * 0.047, 0], 0.139 - j * 0.01, 0.018, palm.root).rotation.x = 1.57;
      hand.part(new THREE.OctahedronGeometry(0.077), '#2786DA', [0, -0.016, 0.064], palm.root);
      const u = { open: 0 };
      palm.pose(0.885, 0, 0.881);
      s.tl.to(u, { open: 1, duration: 0.196, ease: 'power2.out', onUpdate: () =>
        palm.pose([0.89 - u.open * 0.842, 0.88 - u.open * 0.799, 0.883 - u.open * 0.224, 0.876 - u.open * 0.608],
          u.open * 0.147, 0.884 - u.open * 0.754) }, sign > 0 ? 0.146 : 0.034);
      hand.show(sign > 0 ? 0.084 : 0.016, 0.852, 0.227);
      s.tl.to(palm.root.rotation, { z: sign * 0.929, y: -sign * 0.751, duration: 0.266, ease: 'power2.inOut' }, 0.437);
      const m = miniature(s, s.p(x, 0.477, 0.135));
      m.ring(gold, [0, 0.33, 0], 0.18, 0.041).scale.y = 1.31;
      m.ring('#194A92', [0, 0.336, 0.016], 0.148, 0.013).scale.y = 1.293;
      m.rod(gold, [-0.31, 0.07, 0], [0.31, 0.07, 0], 0.043);
      m.cut(gold, [0, -0.24, 0], [[-0.037, 0.064], [-0.099, -0.54], [0.099, -0.54], [0.037, 0.064]], 0.074);
      for (const side of [-1, 1]) {
        m.rod('+#FFF482', [0, -0.46, side * 0.044], [0, 0.09, side * 0.044], 0.01);
        m.part(new THREE.OctahedronGeometry(0.081), '+#1B9AFA', [0, 0.07, side * 0.053]);
        m.rod('*#DAA344', [side * 0.269, 0.07, 0], [side * 0.327, 0.07, 0], 0.043, 0.068);
      }
      m.pivot.rotation.y = sign * 1.44;
      const wait = sign > 0 ? 0.131 : 0.042;
      m.show(wait, 0.957, 0.244);
      s.tl.to(m.pivot.rotation, { y: 0, duration: 0.315, ease: 'power2.out' }, wait);
      s.tl.to(m.pivot.rotation, { y: sign * Math.PI, duration: 0.291, ease: 'sine.inOut' }, 0.463);
      s.tl.to(m.carrier.scale, { x: 0.59, y: 0.59, z: 0.59, duration: 0.34 }, 0.42);
      const q = { t: 0 };
      const from = m.carrier.position.clone();
      const dest = top.clone().addScaledVector(s.toCam, sign * 0.073);
      s.tl.to(q, { t: 1, duration: 0.34, ease: 'power1.inOut', onUpdate: () => {
        m.carrier.position.lerpVectors(from, dest, q.t).addScaledVector(s.up, 0.283 * Math.sin(Math.PI * q.t));
      } }, 0.42);
      let stop: ((fade?: number) => void) | undefined;
      s.at(0.438, () => { stop = s.fx.trail(palm.fingers[0]!.end, { color: '#87CFFF', width: 0.026, length: 11 }); });
      s.at(0.763, () => stop?.(0.134));
    }
    s.at(0.76, () => {
      glint(s, s.p(0, 1.17, 0.31), { color: '#FFE48F', size: 0.84 });
      motes(s, s.p(0, 1.09, 0.14), { color: '#FFDB54', count: 21, shape: 'star', spread: [0.27, 0.1, 0] });
    });
  },

  // A fire brigade standard turns on its pole as a crescent cuts the sky.
  'benimaru-shinmon': (s) => {
    const pole = miniature(s, s.p(-s.fit(0.944, 0.759), 0, 0.11));
    pole.rod('*#7E4B31', [0, -0.92, 0], [0, 0.83, 0], 0.032);
    pole.rod('#1C1A28', [0, 0.29, 0], [0, 0.67, 0], 0.21);
    for (const y of [0.29, 0.67]) pole.rod('+#F94A21', [0, y - 0.016, 0], [0, y + 0.016, 0], 0.22);
    pole.print((c, w, h) => text(c, '七', { font: 'cjk', x: w / 2, y: h / 2, size: h * 0.95, fill: '#FFECBA' }), [0, 0.47, 0.22], 0.37, 0.32);
    pole.rod('*#B99361', [0, 0.679, 0], [0, 0.792, 0], 0.076, 0.05);
    pole.ball('*#F7D576', [0, 0.812, 0], [0.105, 0.094, 0.105]);
    for (let i = 0; i < 7; i++) pole.ring(i % 2 ? '#591E17' : '#E5B778', [0, -0.626 + 0.066 * i, 0], 0.038, 0.019).rotation.x = Math.PI / 2;
    // The top rotates with the pole. Each strip trails it by a growing
    // angle from root to hem, then falls back against the handle.
    const strips = Array.from({ length: 22 }, (_, i) => {
      const geo = new THREE.PlaneGeometry(0.055, 0.668, 1, 13);
      const strip = pole.part(geo, i % 4 === 1 ? '#DE3521' : i % 3 ? '#F9E5BB' : '#C79761', [0, 0.279, 0]);
      strip.frustumCulled = false;
      const pos = geo.getAttribute('position') as THREE.BufferAttribute;
      const phase = i * Math.PI / 11;
      const length = 0.636 + 0.021 * (i % 6);
      return (t: number) => {
        const opening = Math.sin(Math.PI * Math.min(1, t / 0.824));
        let y = 0;
        for (let j = 0; j <= 13; j++) {
          const u = j / 13;
          const lean = 0.153 + 0.735 * opening * Math.sin(u * 1.971 + 0.213) + 0.079 * Math.cos(phase + 7 * u - 11 * t);
          const r = 0.173 + 0.369 * u * lean;
          const a = phase - 1.164 * u * opening + 0.128 * Math.sin(8 * u - 14 * t + phase);
          if (j) y -= length / 13 * Math.sqrt(1 - lean * lean * 0.757);
          for (let k = 0; k < 2; k++) {
            const edge = (k - 0.5) * 0.064;
            pos.setXYZ(2 * j + k, r * Math.cos(a) + edge * Math.sin(a), y, r * Math.sin(a) - edge * Math.cos(a));
          }
        }
        pos.needsUpdate = true;
        geo.computeVertexNormals();
      };
    });
    const spin = { t: 0 };
    const update = () => strips.forEach(animate => animate(spin.t));
    update();
    s.tl.to(spin, { t: 1, duration: 0.948, ease: 'none', onUpdate: update }, 0);
    pole.pivot.rotation.z = 1.5;
    pole.show(0, 0.82, 0.26);
    s.tl.to(pole.pivot.rotation, { z: 0.146, y: s.ctx.sm.rig.calm ? 0 : 2 * Math.PI, duration: 0.466, ease: 'power2.out' }, 0.03);
    // The point lights the crescent as the standard finishes its spin.
    // The two different pupils carry the same red as the burning paper.
    const gaze = miniature(s, s.p(0, 1.143, -0.164));
    for (const d of [-1, 1]) {
      const pupil = new THREE.Group();
      gaze.pivot.add(pupil);
      pupil.position.x = d * 0.237;
      pupil.rotation.z = d * 0.119;
      gaze.ball('#320F1B', [0, 0, 0], [0.193, 0.101, 0.051], pupil);
      gaze.rod('#1E1A28', [-0.208, 0.072, 0.012], [0.216, 0.094, 0.012], 0.033, 0.012, pupil);
      if (d > 0) gaze.ring('+#FC391D', [0, 0, 0.069], 0.063, 0.016, pupil);
      else for (const j of [-1, 1]) gaze.rod('+#FF391F', [-0.064, 0.057 * j, 0.073], [0.064, -0.057 * j, 0.073], 0.014, 0.014, pupil);
      s.tl.fromTo(pupil.scale, { y: 0.02 }, { y: 1.13, duration: 0.102, ease: 'power2.out' }, 0.396 + d * 0.044);
    }
    gaze.show(0.255, 0.862, 0.144);
    const flame = miniature(s, s.p(s.fit(0.383, 0.103), 0.046, -0.581));
    const arc = 4.28;
    const slash = new THREE.Shape();
    slash.moveTo(-0.383, 1.009);
    slash.bezierCurveTo(1.437, 1.434, 1.736, -0.835, 0.194, -1.132);
    slash.bezierCurveTo(1.117, -0.608, 1.048, 0.743, -0.383, 1.009);
    flame.part(new THREE.ExtrudeGeometry(slash, { depth: 0.042, bevelEnabled: false, curveSegments: 48 }), '+#E33112', [0, 0, 0]);
    for (let i = 0; i < 29; i++) {
      const u = i / 28;
      const a = 1.932 - arc * u;
      const r = 1.127 - 0.048 * Math.cos(u * 15.21);
      const tongue = new THREE.Group();
      flame.pivot.add(tongue);
      tongue.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.077);
      tongue.rotation.z = a - Math.PI / 2;
      flame.cut(i % 3 === 1 ? '+#FFCC38' : '+#FB491D', [0.039, 0, 0],
        [[-0.134, 0], [0.018, 0.057], [0.208, 0.173], [0.062, 0.012], [0.193, -0.052], [-0.047, -0.048]], 0.011, tongue);
      tongue.scale.setScalar(0.01);
      const t = 0.263 + u * 0.328;
      const size = 0.531 + 0.452 * Math.sin(u * Math.PI) + Math.sin(i * 6.81) * 0.164;
      s.tl.to(tongue.scale, { x: size, y: size, z: size, duration: 0.145, ease: 'power2.out' }, t);
      s.tl.to(tongue.scale, { x: 0.062, y: 0.057, duration: 0.171, ease: 'power2.in' }, t + 0.225);
      if (i % 3 === 0) s.at(t + 0.105, () => embers(s, tongue.getWorldPosition(new THREE.Vector3()), { spread: 0.084, count: 6 }));
    }
    flame.show(0.273, 0.845, 0.291);
    flame.carrier.scale.setScalar(s.fit(1, 0.924));
    s.tl.fromTo(flame.pivot.rotation, { z: 0.822 }, { z: -0.473, duration: 0.579, ease: 'power2.out' }, 0.28);
    s.at(0.48, () => embers(s, s.p(1.28, 0.44, -0.26), { spread: 0.33, count: 26 }));
  },

  // A wristwatch makes one revolution backwards as a suit button becomes the trigger.
  'yoshikage-kira': (s) => {
    const x = s.fit(1.071, 0.851);
    const m = miniature(s, s.p(-x, -0.02, 0.06));
    const gold = '*#E0BE77';
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 6; i++) {
        const y = sign * (0.312 + 0.089 * i), z = -0.018 * i * i;
        const link = m.box('*#C6B298', [0, y, z], [0.312, 0.088, 0.078]);
        link.rotation.x = -sign * 0.196 * i;
        m.box(gold, [0, 0, 0.037], [0.134, 0.104, 0.039], link);
        for (const d of [-1, 1]) m.box('*#6A4D41', [d * 0.089, 0, 0.041], [0.014, 0.077, 0.01], link);
      }
    }
    m.rod('*#B99251', [0, 0, -0.07], [0, 0, 0.03], 0.399);
    m.ring('*#FFEAB5', [0, 0, 0.046], 0.379, 0.029);
    m.rod(gold, [0.33, 0, -0.019], [0.429, 0, -0.019], 0.056, 0.039);
    m.rod('*#945978', [0.431, 0, -0.019], [0.47, 0, -0.019], 0.051, 0.051);
    m.print((c, w) => {
      c.translate(w / 2, w / 2);
      c.fillStyle = '#351A4F'; c.beginPath(); c.arc(0, 0, w / 2, 0, Math.PI * 2); c.fill();
      c.fillStyle = '#FBDFAE';
      for (let i = 0; i < 60; i++) {
        c.rotate(Math.PI / 30);
        c.fillRect(i % 5 ? -1 : -3, -120, i % 5 ? 2 : 6, i % 5 ? 7 : i % 15 ? 16 : 24);
      }
      text(c, 'XII', { font: 'serif', size: 31, x: 0, y: -64, fill: '#FFDB94' });
      c.strokeStyle = '#EDB868'; c.lineWidth = 3; c.strokeRect(-22, 38, 44, 38);
    }, [0, 0, 0.051], 0.718, 0.718);
    for (const day of [8, 7]) {
      const date = m.print((c, w, h) => text(c, String(day), { font: 'serif', size: h, x: w / 2, y: h / 2, fill: '#FFFAD2' }),
        [0, -0.158, 0.056], 0.079, 0.089);
      date.visible = day === 8;
      s.tl.set(date, { visible: day === 7 }, 0.488);
    }
    const seconds = new THREE.Group(), minutes = new THREE.Group();
    m.pivot.add(seconds, minutes);
    m.box('+#FFA8CA', [0, 0.117, 0.084], [0.014, 0.349, 0.012], seconds);
    m.cut(gold, [0, 0.115, 0.076], [[0, 0.234], [0.021, 0.068], [0, 0], [-0.021, 0.068]], 0.012, minutes);
    m.rod('*#ECD092', [0, 0, 0.073], [-0.157, -0.062, 0.073], 0.019, 0.013);
    m.ball('*#D6C1AC', [0, 0, 0.105], [0.032, 0.032, 0.032]);
    m.pivot.rotation.set(0.13, -0.21, -0.36);
    m.show(0, 0.947);
    s.tl.to(m.pivot.rotation, { z: 0.067, x: -0.123, y: 0.208, duration: 0.308, ease: 'power2.out' }, 0.157);
    s.tl.to(minutes.rotation, { z: Math.PI / 30, duration: 0.414, ease: 'steps(12)' }, 0.441);
    s.tl.to(seconds.rotation, { z: Math.PI * 2, duration: 0.414, ease: 'steps(12)' }, 0.441);

    // The thumb clicks the same lavender suit button that tumbles into
    // the palm. The blast contracts back to that point as the watch rewinds.
    const trigger = miniature(s, s.p(x, 0.073, 0.077));
    const glove = makeHand(s, trigger.pivot, '#F5B28A', '#FFDAC8');
    glove.root.scale.setScalar(1.581);
    const state = { grip: 0.22, press: 0 };
    const close = () => {
      glove.pose(state.grip, 0.18 * (1 - state.grip), state.press);
      glove.thumb.base.rotation.z -= 0.431 * (1 - state.press);
    };
    close();
    s.tl.to(state, { grip: 0.989, duration: 0.135, ease: 'power2.in', onUpdate: close }, 0.222);
    s.tl.to(state, { press: 0.933, duration: 0.089, ease: 'power2.in', onUpdate: close }, 0.351);
    s.tl.to(state, { grip: 0.112, press: 0.14, duration: 0.156, ease: 'power2.out', onUpdate: close }, 0.761);
    trigger.rod('#E8CEBF', [0, -0.262, -0.004], [0, -0.438, -0.038], 0.144, 0.17);
    trigger.rod('#D2E0F2', [0, -0.321, -0.014], [0, -0.445, -0.04], 0.189, 0.2);
    trigger.rod('#85558E', [0, -0.41, -0.031], [0, -0.805, -0.166], 0.226, 0.276);
    for (let i = 0; i < 3; i++) trigger.ball(gold, [-0.147, -0.479 - i * 0.107, 0.109 - 0.018 * i], [0.033, 0.036, 0.021]);
    const button = new THREE.Group();
    trigger.pivot.add(button);
    trigger.rod('*#AE84B8', [0, 0, -0.037], [0, 0, 0.034], 0.122, 0.118, button);
    trigger.ring(gold, [0, 0, 0.039], 0.113, 0.012, button);
    for (const x of [-0.041, 0.041]) for (const y of [-0.041, 0.041])
      trigger.ball('#2D183E', [x, y, 0.04], [0.021, 0.021, 0.011], button);
    trigger.show(0.014, 0.923, 0.152);
    button.position.set(-0.365, 0.811, 0.48);
    s.tl.to(button.position, { x: -0.044, y: 0.016, z: 0.221, ease: 'power2.in', duration: 0.233 }, 0.039);
    s.tl.to(button.rotation, { y: Math.PI * 2, ease: 'power2.out', duration: 0.294 }, 0.017);
    s.tl.to(button.position, { z: 0.158, duration: 0.067, ease: 'power1.in' }, 0.374);
    for (let j = 0; j < 17; j++) {
      const a = 2 * Math.PI * j / 17;
      const shard = trigger.part(new THREE.OctahedronGeometry(0.051), j % 3 ? '*#BA87C1' : '+#FC9BD1', [0, 0, 0], button);
      shard.visible = false;
      s.tl.set(shard, { visible: true }, 0.438);
      const r = (0.562 + 0.227 * Math.cos(a * 7)) * s.fit(1, 0.699);
      s.tl.to(shard.position, { x: Math.cos(a) * r, y: Math.sin(a) * r, z: 0.42 - 0.23 * Math.cos(a),
        duration: 0.197, yoyo: true, repeat: 1, ease: 'power2.out' }, 0.441);
      s.tl.to(shard.rotation, { x: j * 0.853, z: 3.27, duration: 0.197, repeat: 1, yoyo: true }, 0.441);
      s.tl.set(shard, { visible: false }, 0.838);
    }
    s.at(0.44, () => {
      const at = button.getWorldPosition(new THREE.Vector3());
      s.fx.sfx('ui_click', { volume: 0.61, rate: 0.69 });
      glint(s, at, { size: 0.558, color: '#FB8FD9' });
      sparks(s, at, { count: 15, color: ['#FF89C2', '#FFF8EA'], speed: [1.6, 3.8] });
    });
    s.at(0.836, () => glint(s, button.getWorldPosition(new THREE.Vector3()), { color: '#FFD4E5', size: 0.419 }));
  },

  // The blade sinks into the ash. Its fire retreats from the tip back to the hilt.
  gwyn: (s) => {
    const x = s.fit(0.76, 0.653);
    const impact = s.disc.clone().addScaledVector(s.right, x).addScaledVector(s.toCam.clone().setY(0).normalize(), 0.11);
    impact.y = s.disc.y - 0.037;
    const m = miniature(s, impact);
    const blade = new THREE.Group();
    m.pivot.add(blade);
    blade.position.set(0.02, 0.975, 0);
    m.cut('*#605651', [0, -0.28, 0], [[-0.1, 0.46], [-0.077, -0.65], [0, -0.92], [0.095, -0.64], [0.14, 0.46]], 0.075, blade);
    m.rod('*#906039', [-0.311, 0.41, 0], [0.311, 0.41, 0], 0.038, 0.038, blade);
    m.rod('#332524', [0, 0.41, 0], [0, 0.83, 0], 0.049, 0.049, blade);
    m.ring('*#D6983F', [0, 0.89, 0], 0.078, 0.019, blade);
    m.part(new THREE.OctahedronGeometry(0.092), '+#FF7F18', [0, 0.4, 0.04], blade);
    for (const d of [-1, 1]) {
      m.rod('*#BA9054', [0.111 * d, 0.398, 0], [0.339 * d, 0.297, 0], 0.046, 0.002, blade);
      m.rod('*#D39651', [0.191 * d, 0.414, 0], [0.267 * d, 0.538, 0], 0.027, 0, blade);
      m.rod('*#BA8247', [d * 0.083, 0.317, 0.049], [d * 0.053, -0.531, 0.049], 0.011, 0.003, blade);
      for (let j = 0; j < 5; j++) {
        const y = 0.309 - j * 0.183;
        m.rod('#281B16', [-0.018, y - 0.123, 0.044], [d * 0.064, y, 0.044], 0.006, 0.009, blade);
      }
    }
    for (let j = 0; j < 7; j++)
      m.ring('*#88684A', [0, 0.494 + j * 0.049, 0], 0.049, 0.009, blade).rotation.x = 1.736;
    for (let i = 0; i < 10; i++) {
      const t = 0.274 + i * 0.061;
      const y = -0.814 + i * 0.118;
      const d = i % 2 ? 1 : -1;
      const coal = m.rod(i % 2 ? '+#FF7222' : '+#FFBF39', [-0.036, y, 0.046], [0.059, y + 0.122, 0.046], 0.031, 0.014, blade);
      s.tl.to(coal.scale, { x: 0.01, y: 0.01, z: 0.01, duration: 0.122 }, t);
      const fire = new THREE.Group();
      blade.add(fire);
      fire.position.set(d * 0.069, y, 0.02);
      const h = 0.391 + 0.026 * (i % 4);
      const flame = m.cut(i % 3 ? '#DD4712' : '#F68019', [0, h * 0.492, 0],
        [[-0.069, 0.079], [0, 0], [0.077, 0.069], [0.108, h * 0.674], [0.036, h * 0.556],
          [0.063, h], [-0.051, h * 0.473], [-0.031, h * 0.349]], 0.024, fire);
      flame.scale.x = d;
      m.rod('+#F48E27', [0, 0.016, 0.041], [0.053 * d, h * 0.648, 0.05], 0.041, 0.004, fire);
      fire.rotation.z = -d * 0.26;
      s.tl.to(fire.rotation, { z: d * 0.212, duration: 0.126 + i * 0.014, repeat: 3, yoyo: true, ease: 'sine.inOut' }, 0.119);
      s.tl.to(fire.position, { y: y + 0.292, x: d * 0.166, duration: 0.223, ease: 'power1.in' }, t - 0.034);
      s.tl.to(fire.scale, { x: 0.007, y: 0.007, z: 0.007, duration: 0.206, ease: 'power1.in' }, t - 0.034);
      s.at(t, () => {
        const p = coal.getWorldPosition(new THREE.Vector3());
        embers(s, p, { count: 6, spread: 0.088, color: '#FF9930' });
        smoke(s, p, { count: 2, color: ['#706460', '#463E41'], size: [0.061, 0.138], rise: [0.512, 0.901] });
      });
    }
    m.pivot.rotation.z = -0.173;
    fly(s, m.carrier, { from: s.p(1.37, 1.89, 0.02), to: impact, dur: 0.23, ease: 'power3.in',
      onArrive: () => {
        sparks(s, impact, { count: 24, color: '#FF9922' });
        s.fx.sfx('clash_hit', { volume: 0.37, rate: 0.66 });
        s.fx.light(impact, { color: '#F8661C', intensity: 5.79, duration: 0.396 });
      } });
    s.tl.to(m.pivot.rotation, { z: -0.117, yoyo: true, repeat: 3, duration: 0.036 }, 0.23);
    s.drop(m.carrier, 0.912, 0.231);
    const hearth = miniature(s, impact);
    hearth.carrier.rotation.set(0, Math.atan2(s.toCam.x, s.toCam.z), 0);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      const ash = hearth.part(new THREE.DodecahedronGeometry(0.096), i % 2 ? '#373033' : '#5D514B', [0.221 * Math.cos(a), 0.058, 0.221 * Math.sin(a)]);
      ash.scale.set(0.891, 0.537 + i % 3 * 0.211, 1.12);
      ash.rotation.set(0.133, a, i * 1.687);
      const ember = hearth.ball('+#FF5910', [0.118 * Math.cos(a), 0.084, 0.118 * Math.sin(a)], [0.045, 0.029, 0.041]);
      s.tl.to(ember.scale, { x: 0.011, y: 0.009, z: 0.008, duration: 0.251, ease: 'power1.out' }, 0.32 + i * 0.027);
    }
    hearth.show(0.181, 0.89, 0.125);
  },

  // The two rollers part. Infernal ink writes itself on the contract and the seal ignites.
  malebolgia: (s) => {
    const x = s.fit(1.061, 0.936);
    const m = miniature(s, s.p(-x, 0.038, 0.116));
    m.carrier.scale.setScalar(s.fit(1.154, 0.953));
    const page = m.box('#CDA56C', [0, 0, 0], [0.73, 1.07, 0.019]);
    const leaf = m.print((c, w, h) => {
      c.strokeStyle = '#733E2B'; c.lineWidth = 3; c.strokeRect(9, 9, w - 18, h - 18);
      text(c, 'PACTUM', { x: w / 2, y: 48, size: 39, font: 'serif', fill: '#51221A' });
      for (let i = 0; i < 11; i++) {
        c.beginPath();
        for (let j = 0; j < 42 - (i % 3) * 5; j++) c.lineTo(26 + j * 5, 96 + i * 15 + Math.sin(j * 183 + i * 12) * 4);
        c.stroke();
      }
    }, [0, 0, 0.012], 0.69, 1.02, page);
    page.scale.y = 0.03;
    m.pivot.rotation.z = 0.122;
    for (const sign of [-1, 1]) {
      const axle = new THREE.Group();
      m.pivot.add(axle);
      axle.position.z = 0.039;
      m.rod('*#AD682F', [-0.413, 0, 0], [0.413, 0, 0], 0.056, 0.056, axle);
      for (const side of [-1, 1]) {
        m.rod('*#E8B36B', [side * 0.362, 0, 0], [side * 0.426, 0, 0], 0.051, 0.076, axle);
        m.rod('#3F2024', [side * 0.425, 0, 0], [side * 0.484, 0, 0], 0.063, 0.001, axle);
      }
      s.tl.to(axle.position, { y: sign * 0.53, duration: 0.33, ease: 'power2.out' }, 0.05);
      s.tl.to(axle.rotation, { x: sign * 7.24, duration: 0.33, ease: 'power2.out' }, 0.05);
    }
    const uv = leaf.geometry.getAttribute('uv');
    const unroll = () => {
      for (let j = 0; j < 4; j++) uv.setY(j, 0.5 + (j < 2 ? 0.5 : -0.5) * page.scale.y);
      uv.needsUpdate = true;
    };
    unroll();
    s.tl.to(page.scale, { y: 1, duration: 0.33, ease: 'power2.out', onUpdate: unroll }, 0.05);
    const glyphs = Array.from({ length: 28 }, (_, j) => new THREE.Vector3(-0.253 + j * 0.016,
      -0.293 + Math.sin(j * 1.604) * (0.058 - j * 0.0013) - Math.sin(j * 0.295) * 0.037, 0.025));
    const writing = m.part(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(glyphs), 72, 0.009, 5), '#741625', [0, 0, 0]);
    const progress = { tip: 0 };
    writing.visible = false;
    s.tl.to(progress, { tip: 72, duration: 0.231, ease: 'none', onUpdate: () => {
      const n = Math.floor(progress.tip);
      writing.geometry.setDrawRange(0, n * 30);
      writing.visible = n > 0;
    } }, 0.282);
    // A red wax bead drops from the creature's open jaws and spreads
    // under the returning quill. Its edge and the hot stamp remain raised.
    const head = miniature(s, s.p(x, 0.323, -0.113));
    head.carrier.scale.setScalar(s.fit(1.081, 0.861));
    head.ball('#6D271C', [0, 0.106, 0], [0.32, 0.371, 0.248]);
    head.ball('#2F121B', [0, -0.089, 0.086], [0.269, 0.206, 0.19]);
    const jaw = new THREE.Group();
    head.pivot.add(jaw);
    jaw.position.set(0, -0.049, 0);
    head.ball('#8A271B', [0, -0.198, 0.147], [0.251, 0.089, 0.179], jaw);
    for (let j = -4; j <= 4; j++) {
      const px = j * 0.049, z = 0.306 - 0.006 * j ** 2;
      head.rod('*#CC9E6C', [px, -0.158, z], [px, -0.061 - 0.024 * (j % 2), z + 0.018], 0.022, 0.001, jaw);
      head.rod('#DEC38A', [px, 0.045, z - 0.016], [px, -0.076 + 0.024 * (j % 2), z - 0.006], 0.024, 0.001);
    }
    for (const d of [-1, 1]) {
      head.ball('#261B14', [d * 0.143, 0.163, 0.209], [0.106, 0.08, 0.059]);
      head.ball('+#83EA2E', [d * 0.14, 0.159, 0.267], [0.089, 0.029, 0.021]).rotation.z = d * 0.424;
      head.rod('#914026', [0, 0.192, 0.237], [d * 0.301, 0.328, 0.142], 0.047, 0.103);
      head.rod('#BF753F', [d * 0.229, 0.329, 0], [d * 0.424, 0.533, -0.063], 0.111, 0.047);
      head.rod('#E9AA5E', [d * 0.424, 0.533, -0.063], [d * 0.375, 0.734, -0.066], 0.047, 0.002);
      head.rod('#701A24', [d * 0.146, -0.146, 0.032], [d * 0.19, -0.521, -0.011], 0.133, 0.001, jaw);
    }
    head.show(0.048, 0.835, 0.234);
    head.pivot.rotation.y = -0.48;
    s.tl.to(jaw.rotation, { x: 0.762, duration: 0.233, ease: 'sine.inOut' }, 0.116);
    s.tl.to(jaw.rotation, { x: 0.004, duration: 0.147, ease: 'power2.in' }, 0.439);
    s.tl.to(head.pivot.rotation, { y: -0.11, z: 0.118, duration: 0.343 }, 0.486);
    const seal = new THREE.Group();
    seal.position.set(0.128, -0.319, 0.046);
    m.pivot.add(seal);
    m.rod('#9B1C1B', [0, 0, -0.032], [0, 0, 0.029], 0.129, 0.123, seal);
    for (let i = 0; i < 11; i++) {
      const a = i * Math.PI * 2 / 11;
      m.ball('#A91C21', [0.106 * Math.cos(a), 0.106 * Math.sin(a), -0.009], [0.047, 0.041, 0.024], seal);
    }
    m.ring('#F43A21', [0, 0, 0.028], 0.109, 0.01, seal);
    m.cut('+#86FD44', [0, 0, 0.046], starShape(0.085, 0.032), 0.018, seal).rotation.z = Math.PI;
    seal.visible = false;
    seal.scale.set(0.262, 0.274, 1.714);
    const bead = head.ball('#D12229', [0, -0.091, 0.377], [0.078, 0.126, 0.076]);
    const f = { u: 0 };
    const source = new THREE.Vector3(), dest = new THREE.Vector3();
    s.tl.to(f, { u: 1, duration: 0.232, ease: 'power1.inOut', onUpdate: () => {
      head.pivot.localToWorld(source.set(0, -0.091, 0.377));
      seal.getWorldPosition(dest);
      source.lerp(dest, f.u).addScaledVector(s.up, -0.602 * Math.sin(Math.PI * f.u))
        .addScaledVector(s.toCam, 0.347 * Math.sin(Math.PI * f.u));
      bead.position.copy(head.pivot.worldToLocal(source));
    } }, 0.318);
    s.at(0.55, () => {
      bead.visible = false;
      seal.visible = true;
      const at = seal.getWorldPosition(new THREE.Vector3());
      glint(s, at, { color: '#99FF3F', size: 0.4 });
      embers(s, at, { color: '#72FF47', count: 26, spread: 0.22 });
    });
    s.tl.to(seal.scale, { x: 1, y: 1, z: 1, duration: 0.101, ease: 'back.out(1.42)' }, 0.551);
    m.show(0, 0.92);
  },

  // Two ranks of bronze spears converge, ringing past each other like a closing portcullis.
  ares: (s) => {
    const x = s.fit(0.923, 0.824);
    const gunmetal = '*#183956', bronze = '*#B67D44';
    const helm = miniature(s, s.p(0, 1.174, -0.417));
    helm.ball(gunmetal, [0, 0.088, -0.069], [0.304, 0.318, 0.241]);
    helm.ball('#081525', [0, -0.064, 0], [0.234, 0.286, 0.193]);
    helm.cut('*#6389A2', [0, -0.019, 0.201], [[0, 0.213], [0.047, 0.061], [0.031, -0.171],
      [0, -0.251], [-0.031, -0.171], [-0.047, 0.061]], 0.071);
    for (let j = 0; j < 17; j++) {
      const a = -1.477 + j * 0.135;
      const fringe = new THREE.Group();
      fringe.position.set(0, 0.151 + 0.26 * Math.cos(a), -0.071 + 0.256 * Math.sin(a));
      helm.pivot.add(fringe);
      helm.rod('#202630', [0, 0, 0], [0, 0.087, 0], 0.031, 0.029, fringe);
      helm.rod(j % 2 ? '#9D181D' : '#BD3130', [0, 0.073, 0], [0, 0.23 + j * 0.002, 0], 0.044, 0.026, fringe);
      fringe.rotation.x = a + 0.756;
      s.tl.to(fringe.rotation, { x: a, duration: 0.274, ease: 'back.out(1.63)' }, 0.409 + j * 0.007);
    }
    helm.pivot.rotation.set(0.421, 1.21, 0, 'YXZ');
    helm.show(0.292, 0.951, 0.254);
    s.tl.to(helm.pivot.rotation, { y: -0.137, x: -0.092, duration: 0.361, ease: 'back.out(1.24)' }, 0.326);
    const tips: THREE.Group[] = [];
    for (const sign of [-1, 1]) {
      helm.cut(gunmetal, [sign * 0.142, -0.168, 0.169], [[0.263 * sign, 0.083], [0.26 * sign, -0.401], [0.074 * sign, -0.283],
        [0.03 * sign, -0.059], [0.171 * sign, -0.035]], 0.084);
      helm.rod('*#5584A3', [sign * 0.025, 0.04, 0.183], [sign * 0.269, 0.141, 0.081], 0.051, 0.072);
      helm.rod('+#F13523', [sign * 0.057, -0.004, 0.186], [sign * 0.162, 0.022, 0.172], 0.016, 0.009);
      helm.rod(bronze, [sign * 0.23, -0.361, 0.22], [sign * 0.23, 0.062, 0.22], 0.012, 0.009);
      helm.rod(gunmetal, [sign * 0.191, 0.132, 0.02], [sign * 0.399, 0.472, -0.022], 0.085, 0.001);
      const m = miniature(s, s.p(sign * x, -0.24, -0.517));
      for (let i = 0; i < 4; i++) {
        const joint = new THREE.Group();
        joint.position.set(sign * i * 0.142, -0.56, -i * 0.099);
        m.pivot.add(joint);
        m.rod('*#A66E39', [0, -0.213, 0], [0, 1.62, 0], 0.028, 0.021, joint);
        m.cut('*#E0B060', [0, 1.84, 0], [[0, 0.27], [0.102, -0.18], [0, -0.26], [-0.102, -0.18]], 0.039, joint);
        m.rod('+#F98531', [0, 1.62, 0.024], [0, 2.06, 0.024], 0.011, 0.002, joint);
        for (let j = 0; j < 3; j++) {
          const y = 1.509 + j * 0.037;
          m.rod(bronze, [0, y, 0], [0, y + 0.018, 0], 0.037, 0.037, joint);
        }
        // Opposite spearheads occupy the same plane and reach the
        // centreline together. Trigger each clash from their midpoint.
        const tip = new THREE.Group();
        tip.position.y = 1.94;
        joint.add(tip);
        const t = 0.293 + i * 0.043;
        joint.rotation.z = -sign * s.fit(0.735 + i * 0.113, 0.086 + i * 0.017);
        const angle = Math.asin((x + 0.142 * i) / tip.position.y);
        s.tl.to(joint.rotation, { z: sign * angle, ease: 'power2.in', duration: 0.224 }, t - 0.224);
        s.tl.to(joint.rotation, { z: sign * (angle - 0.174), ease: 'power2.out', duration: 0.123 }, t);
        s.tl.to(joint.rotation, { z: sign * (0.228 - s.fit(0.139, 0.105) * i), ease: 'sine.inOut', duration: 0.273 }, t + 0.144);
        if (sign < 0) tips.push(tip);
        else s.at(t, () => {
          const hit = tip.getWorldPosition(new THREE.Vector3()).lerp(tips[i]!.getWorldPosition(new THREE.Vector3()), 0.5);
          sparks(s, hit, { color: '#FFBD64', count: i === 3 ? 19 : 9, dir: s.up, cone: 1.536 });
          if (i === 3) s.fx.sfx('clash_crack', { volume: 0.376, rate: 0.824 });
        });
      }
      const shield = new THREE.Group();
      shield.position.set(0, -0.273, 0.268);
      m.pivot.add(shield);
      m.rod(bronze, [0, 0, -0.047], [0, 0, 0.017], 0.376, 0.373, shield);
      m.ball(sign > 0 ? '#86181D' : '#183553', [0, 0, 0.011], [0.349, 0.35, 0.132], shield);
      m.ring('*#F7BE6C', [0, 0, 0.074], 0.331, 0.021, shield);
      m.ball(bronze, [0, 0, 0.151], [0.092, 0.092, 0.069], shield);
      for (let j = 0; j < 8; j++) {
        const u = j * Math.PI / 4;
        m.rod('*#DBA964', [0, 0, 0.152], [0.305 * Math.cos(u), 0.305 * Math.sin(u), 0.116], 0.036, 0.002, shield);
      }
      shield.rotation.y = -sign * 1.525;
      s.tl.to(shield.rotation, { y: -sign * 0.191, z: sign * 0.956, duration: 0.227, ease: 'power2.out' }, 0.342);
      s.tl.to(shield.position, { y: 0.292, duration: 0.369, ease: 'back.out(1.437)' }, 0.411);
      m.show(0, 0.936);
    }
  },

  // The blade drinks the red stones, then cuts a thin fault in the room.
  'skull-knight': (s) => {
    const m = miniature(s, s.p(-s.fit(0.94, 0.739), 0.02, 0.14));
    const steel = '*#C1C1AC';
    m.cut(steel, [0, 0.25, 0], [[0, 1.09], [-0.111, 0.77], [-0.087, -0.5], [0.087, -0.5], [0.111, 0.77]], 0.065);
    m.rod('#3B2626', [0, -0.92, 0], [0, -0.49, 0], 0.042);
    m.ring(steel, [0, -0.92, 0], 0.069, 0.023);
    for (const sign of [-1, 1]) {
      m.rod(steel, [0, -0.49, 0], [sign * 0.32, -0.41, 0], 0.069, 0.016);
      m.rod(steel, [sign * 0.27, -0.43, 0], [sign * 0.27, -0.24, 0], 0.049, 0);
    }
    m.show(0, 0.689, 0.16);
    // Each face sinks into a separate socket. The silver briars tighten
    // around the blade as soon as the last one locks into the fuller.
    for (let i = 0; i < 6; i++) {
      const t = 0.036 + i * 0.046;
      const stone = new THREE.Group();
      m.pivot.add(stone);
      stone.position.set(0, -0.332 + i * 0.209, 0.071);
      m.ball(i % 2 ? '#9D1A24' : '#BD1D23', [0, 0, 0], [0.087, 0.107, 0.068], stone);
      for (const d of [-1, 1]) {
        m.ball('#EECBAD', [0.032 * d, 0.023, 0.061], [0.025, 0.018, 0.013], stone);
        m.ball('#190B18', [0.032 * d, 0.023, 0.074], [0.009, 0.016, 0.007], stone);
      }
      m.ball('#390E22', [0, -0.029, 0.063], [0.029, 0.023, 0.016], stone);
      m.ring('*#705249', [0, stone.position.y, 0.043], 0.099, 0.014).scale.y = 1.074;
      const d = i % 2 ? 1 : -1;
      s.tl.from(stone.position, { x: d * s.fit(0.532, 0.374), y: 1.33 - i * 0.445, z: 0.373, duration: 0.229, ease: 'power2.in' }, t);
      s.tl.from(stone.rotation, { z: d * 1.861, y: -d * 3.115, duration: 0.234, ease: 'power2.out' }, t);
      s.tl.fromTo(stone.scale, { x: 1.572, y: 1.572, z: 1.572 }, { x: 1, y: 1, z: 1, duration: 0.114, ease: 'power2.in' }, t + 0.111);
      s.at(t + 0.229, () => sparks(s, stone.getWorldPosition(new THREE.Vector3()), { count: 6, color: ['#C61221', '#F6DFCC'], speed: [0.779, 1.917] }));
    }
    for (const d of [-1, 1]) {
      const curve = new THREE.CatmullRomCurve3(Array.from({ length: 43 }, (_, j) => {
        const a = j / 42, theta = Math.PI * 6 * a;
        return new THREE.Vector3(d * (0.117 + 0.034 * Math.sin(theta)), a * 1.329 - 0.471, 0.014 + Math.cos(theta) * 0.04);
      }));
      const vine = m.part(new THREE.TubeGeometry(curve, 49, 0.016, 6), '*#AEABA9', [0, 0, 0.086]);
      vine.scale.y = 0.013;
      s.tl.to(vine.scale, { y: 1, duration: 0.226, ease: 'power2.inOut' }, 0.293);
      for (let i = 0; i < 8; i++) {
        const h = i * 0.162 - 0.453;
        m.rod(steel, [0.098 * d, h, 0], [0.202 * d, h + 0.154, 0.041], 0.036, 0.001);
      }
    }
    for (let i = 0; i < 6; i++) m.ring('*#9E8D76', [0, -0.568 - 0.056 * i, 0], 0.046, 0.012).rotation.x = 1.471;
    const rose = new THREE.Group();
    m.pivot.add(rose);
    rose.position.set(0, -0.481, 0.092);
    for (let i = 0; i < 10; i++) {
      const a = i * 2.4, r = 0.012 * i;
      const petal = m.ball(i % 2 ? '*#981027' : '#D12438', [Math.cos(a) * r, Math.sin(a) * r, -i * 0.011], [0.031, 0.077, 0.053], rose);
      petal.rotation.z = a + 0.189;
    }
    m.pivot.rotation.z = 0.183;
    const sweep = s.p(s.fit(0.529, 0.41), 0.064, 0.148);
    s.tl.to(m.carrier.position, { x: sweep.x, y: sweep.y, z: sweep.z, duration: 0.186, ease: 'power2.inOut' }, 0.489);
    s.tl.to(m.pivot.rotation, { z: -2.039, y: -0.331, duration: 0.187, ease: 'power2.inOut' }, 0.49);
    const exit = s.p(s.fit(1.524, 1.259), -0.786, 0.095);
    s.tl.to(m.carrier.position, { x: exit.x, y: exit.y, z: exit.z, duration: 0.158, ease: 'power2.out' }, 0.676);
    const point = new THREE.Group();
    m.pivot.add(point);
    point.position.y = 1.034;
    let stop: ((fade?: number) => void) | null = null;
    s.at(0.492, () => { stop = s.fx.trail(point, { color: '#FFD4CF', width: 0.108, length: 10, intensity: 1.791 }); });
    s.at(0.678, () => stop?.(0.129));
    // Open a jagged window onto a second eclipse along the cut.
    const fault = miniature(s, s.p(s.fit(1.088, 0.805), 0.142, -0.289));
    const gap = new THREE.Group();
    fault.pivot.add(gap);
    fault.cut('#170A22', [0, 0, 0], [[0, 1.352], [-0.262, 0.457], [-0.223, 0.326], [-0.383, 0.086],
      [-0.282, -0.468], [0, -1.374], [0.283, -0.444], [0.384, 0.026], [0.188, 0.457], [0.211, 0.603]], 0.012, gap);
    fault.ring('+#E92D25', [0, 0.191, 0.02], 0.218, 0.033, gap);
    fault.ball('#04040D', [0, 0.196, 0.025], [0.192, 0.192, 0.024], gap);
    for (const d of [-1, 1]) {
      const path = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -1.36, 0.012), new THREE.Vector3(d * 0.356, -0.084, 0.013),
        new THREE.Vector3(d * 0.243, 0.466, 0.041), new THREE.Vector3(0, 1.341, 0.014)]);
      fault.part(new THREE.TubeGeometry(path, 34, 0.017, 6), '+#DD9684', [0, 0, 0], gap);
    }
    fault.show(0.65, 0.955, 0.117);
    fault.pivot.rotation.z = 0.336;
    gap.scale.x = 0.013;
    s.tl.to(gap.scale, { x: 1, duration: 0.161, ease: 'power2.out' }, 0.693);
    s.tl.to(gap.scale, { x: 0.013, duration: 0.174, ease: 'power2.in' }, 0.913);
    s.at(0.66, () => {
      s.fx.slash(s.p(0.79, 0.02, 0.13), { color: '#FBEEE9', length: 2.67, width: 0.025, angle: -1.02, intensity: 3.2, duration: 0.349 });
      s.fx.sfx('mythic_glass', { rate: 0.61, volume: 0.29 });
    });
  },

  // Six irises open from the centre out. The narrow crescents turn on independent axes.
  kokushibo: (s) => {
    const crescent = new THREE.Shape();
    crescent.moveTo(0.06, 0.317);
    crescent.bezierCurveTo(-0.41, 0.319, -0.371, -0.347, 0.063, -0.295);
    crescent.bezierCurveTo(-0.184, -0.233, -0.231, 0.186, 0.06, 0.317);
    for (const side of [-1, 1]) {
      const m = miniature(s, s.p(side * s.fit(1.038, 0.848), 0.087, -0.092));
      const steel = new THREE.ExtrudeGeometry(crescent, { depth: 0.024, curveSegments: 23, bevelSize: 0.006, bevelThickness: 0.011, bevelSegments: 2 });
      for (let j = -1; j <= 1; j++) {
        const eye = new THREE.Group();
        m.pivot.add(eye);
        const t = 0.031 + Math.abs(j) * 0.132 + side * j * 0.04;
        eye.position.set(-side * j * j * 0.038, j * 0.432, 0);
        eye.rotation.z = side * (0.157 - j * 0.327);
        eye.scale.set(s.fit(1.043, 0.858), 0.001, 1);
        m.ball('#48152A', [0, 0, 0], [0.368, 0.184, 0.084], eye);
        m.ball('#E35C35', [0, 0, 0.039], [0.309, 0.143, 0.079], eye);
        for (const d of [-1, 1]) {
          const line = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.338, 0, 0.015),
            new THREE.Vector3(0, d * 0.338, 0.193), new THREE.Vector3(0.361, 0, 0.008));
          m.part(new THREE.TubeGeometry(line, 22, d > 0 ? 0.023 : 0.012, 5), '#200D28', [0, 0, 0], eye);
          for (let i = 0; i < 4; i++) {
            const y = (i - 1.5) * 0.042;
            m.rod('#931B38', [0.278 * d, y, 0.067], [0.173 * d, y - 0.026 * d, 0.113], 0.009, 0.003, eye);
          }
        }
        const iris = new THREE.Group();
        eye.add(iris);
        m.ball('#FBAE24', [0, 0, 0.114], [0.123, 0.124, 0.049], iris);
        m.ring('*#7B1329', [0, 0, 0.144], 0.114, 0.009, iris);
        m.ring('+#FFBD24', [0, 0, 0.161], 0.089, 0.009, iris);
        if (!j) {
          m.print((c, w, h) => {
            const letters = side < 0 ? '上弦' : '壱';
            for (let i = 0; i < letters.length; i++) text(c, letters[i]!, { font: 'cjk', size: side < 0 ? 0.534 * h : 0.931 * h,
              fill: '#2A0816', x: w / 2, y: side < 0 ? h * (0.252 + 0.471 * i) : h / 2 });
          }, [0, 0, 0.171], 0.177, 0.197, iris);
        } else m.ball('#440D29', [0, 0, 0.162], [0.024, 0.095, 0.016], iris);
        m.ball('#FFF5D0', [-0.059, 0.059, 0.189], [0.021, 0.017, 0.008], iris);
        s.tl.to(eye.scale, { y: 1, duration: 0.121, ease: 'power2.out' }, t);
        s.tl.to(iris.position, { x: -side * 0.11, y: -j * 0.016, duration: 0.078, ease: 'power2.out' }, 0.239 + t * 0.583);
        s.tl.to(iris.position, { x: side * 0.069, duration: 0.116, ease: 'power3.out' }, 0.407 + 0.068 * j);
        s.tl.to(iris.position, { x: -side * 0.038, duration: 0.114, ease: 'power2.out' }, 0.672 - 0.046 * j);
        s.tl.to(eye.scale, { y: 0.022, duration: 0.144, ease: 'power2.in' }, 0.749 + side * j * 0.061);
        // Each moon springs out from the corresponding eye on a different
        // bank. Its smaller companion follows the outside of that curve.
        const axis = new THREE.Group();
        m.pivot.add(axis);
        axis.position.set(0, j * 0.445, -0.224);
        const moon = m.part(steel, '*#FBE471', [side * 0.281, 0, 0], axis);
        const light = m.part(steel, '+#DF9B3F', [0, 0, 0.033], moon);
        light.scale.setScalar(0.891);
        const echo = m.part(steel, j ? '+#DA9952' : '+#CD7FFF', [0.091 * side, 0.379, 0.078], moon);
        echo.scale.setScalar(0.361);
        moon.rotation.z = side > 0 ? Math.PI : 0;
        const at = 0.296 + 0.084 * (j + 1) + side * 0.03;
        axis.scale.setScalar(0.01);
        s.tl.to(axis.scale, { x: 1, y: 1, z: 1, duration: 0.129, ease: 'power2.out' }, at);
        s.tl.to(axis.rotation, { z: side * (j + 4.8), y: side * 0.721, x: j * 0.673, duration: 0.483, ease: 'power1.inOut' }, at);
        s.tl.to(axis.position, { x: -side * (j === 0 ? 0.873 : 0.486), y: j ? j * 1.095 : 1.157, z: 0.14,
          duration: 0.352, ease: 'power2.in' }, at + 0.121);
        s.at(at + 0.234, () => sparks(s, moon.getWorldPosition(new THREE.Vector3()), { count: 6, color: ['#FDBD5B', '#CB69F5'], speed: [0.91, 2.071] }));
      }
      m.show(0, 0.869, 0.098);
    }
    s.at(0.423, () => s.fx.sfx('vfx_slash', { volume: 0.4, rate: 1.271 }));
  },

  // Five sabres select their target. The patch flicks away from the golden eye.
  'king-bradley': (s) => {
    const x = s.fit(1.104, 0.854);
    const iris = miniature(s, s.p(x, 0.716, -0.212));
    iris.ball('#6B0E23', [0, 0, 0], [0.382, 0.241, 0.096]);
    iris.ball('#F0DBC6', [0, 0, 0.038], [0.35, 0.178, 0.087]);
    const sight = new THREE.Group();
    iris.pivot.add(sight);
    iris.ball('#9F1D24', [0, 0, 0.115], [0.147, 0.144, 0.045], sight);
    iris.ring('+#EABC3A', [0, 0, 0.153], 0.132, 0.012, sight);
    iris.cut('#421229', [0, 0, 0.169], starShape(0.113, 0.049, 6), 0.012, sight);
    for (let j = 0; j < 2; j++) {
      const tri = new THREE.Group();
      sight.add(tri);
      tri.rotation.z = j * Math.PI;
      for (let i = 0; i < 3; i++) {
        const a = i * 2 * Math.PI / 3, b = a + 2 * Math.PI / 3;
        iris.rod('+#FFC745', [Math.sin(a) * 0.114, Math.cos(a) * 0.114, 0.181],
          [Math.sin(b) * 0.114, Math.cos(b) * 0.114, 0.181], 0.007, 0.007, tri);
      }
    }
    const patch = new THREE.Group();
    iris.pivot.add(patch);
    iris.ball('#141421', [0, 0, 0.22], [0.403, 0.274, 0.036], patch);
    iris.ring('*#323342', [0, 0, 0.232], 0.259, 0.013, patch).scale.x = 1.461;
    for (const d of [-1, 1]) {
      iris.rod('#18181D', [d * 0.294, d * 0.054, 0.216], [d * 0.747, d * 0.361, -0.093], 0.035, 0.028, patch);
      iris.ball('*#B68D49', [d * 0.309, d * 0.044, 0.256], [0.025, 0.025, 0.016], patch);
    }
    iris.show(0, 0.842);
    s.tl.to(patch.position, { x: 1.52, y: 0.86, duration: 0.201, ease: 'power2.in' }, 0.129);
    s.tl.to(patch.rotation, { z: 2.87, x: -1.237, duration: 0.217 }, 0.123);
    s.at(0.31, () => glint(s, s.p(x, 0.716, 0.19), { size: 0.386, color: '#FFE680' }));

    // Five independent parries. Every round has the same contact point
    // and timestamp as its blade, then continues on a reflected path.
    const marks = [[-0.862, 0.438, 1.026], [0.921, -0.31, 2.539], [-0.977, -0.336, -1.358], [0.04, 1.144, 0.203], [0.955, 0.085, -2.175]] as const;
    for (const [i, [cx, cy, tilt]] of marks.entries()) {
      const m = miniature(s, s.center);
      const side = i % 2 ? 1 : -1;
      const at = s.p(cx * s.fit(1.223, 0.883), cy, 0.136);
      const t = 0.319 + 0.116 * i;
      const blade = new THREE.Shape();
      blade.moveTo(-0.334, 0.04);
      blade.quadraticCurveTo(0.419, 0.028, 0.81, 0.158);
      blade.quadraticCurveTo(0.723, 0.019, 0.586, 0.007);
      blade.quadraticCurveTo(0.217, -0.045, -0.334, -0.044);
      blade.closePath();
      m.part(new THREE.ExtrudeGeometry(blade, { depth: 0.027, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 }), '*#CAD1D3', [0, 0, 0]);
      const fuller = new THREE.QuadraticBezierCurve3(new THREE.Vector3(-0.319, -0.012, 0.032),
        new THREE.Vector3(0.427, -0.006, 0.032), new THREE.Vector3(0.762, 0.121, 0.032));
      m.part(new THREE.TubeGeometry(fuller, 21, 0.008, 5), '+#D2F5FB', [0, 0, 0]);
      m.rod('*#B68846', [-0.346, -0.157, 0], [-0.346, 0.132, 0], 0.032, 0.027);
      m.rod('#35232D', [-0.671, 0, 0], [-0.345, 0, 0], 0.044, 0.049);
      const guard = new THREE.CubicBezierCurve3(new THREE.Vector3(-0.348, -0.118, 0), new THREE.Vector3(-0.531, -0.25, 0.013),
        new THREE.Vector3(-0.671, -0.151, 0.013), new THREE.Vector3(-0.671, 0, 0));
      m.part(new THREE.TubeGeometry(guard, 19, 0.02, 6), '*#F2C878', [0, 0, 0]);
      m.ball('*#B3863D', [-0.682, 0, 0], [0.045, 0.064, 0.056]);
      for (let k = 0; k < 5; k++) m.ring('*#CDA255', [-0.617 + k * 0.053, 0, 0], 0.046, 0.007).rotation.y = 1.533;
      m.pivot.rotation.z = tilt - 1.016 * side;
      m.show(t - 0.217, t + 0.107, 0.132);
      const start = s.p((i === 3 ? 0 : cx) * s.fit(1.697, 1.235), cy - 0.796 * side, -0.387);
      const end = s.p(cx * s.fit(1.429, 1.124) + side * s.fit(0.341, 0.176), cy + side * 0.693, -0.417);
      m.carrier.position.copy(start);
      s.tl.to(m.carrier.position, { x: at.x, y: at.y, z: at.z, duration: 0.212, ease: 'power2.in' }, t - 0.212);
      s.tl.to(m.pivot.rotation, { z: tilt, duration: 0.214, ease: 'power2.in' }, t - 0.214);
      s.tl.to(m.carrier.position, { x: end.x, y: end.y, z: end.z, duration: 0.222, ease: 'power2.out' }, t);
      s.tl.to(m.pivot.rotation, { z: tilt + side * 0.892, x: side * 0.618, duration: 0.216, ease: 'power2.out' }, t);
      const round = miniature(s, at);
      round.rod('*#DD9946', [0, 0.032, 0], [0, -0.094, 0], 0.031, 0.032);
      round.ball('*#FBCE8D', [0, 0.032, 0], [0.032, 0.06, 0.032]);
      round.rod('+#FFD272', [0, -0.097, 0], [0, -0.421, 0], 0.019, 0.001);
      const angle = tilt - 1.237, reflected = 2 * tilt - angle;
      const src = at.clone().addScaledVector(s.right, -1.28 * Math.cos(angle)).addScaledVector(s.up, -1.28 * Math.sin(angle));
      const dst = at.clone().addScaledVector(s.right, 1.551 * Math.cos(reflected)).addScaledVector(s.up, 1.551 * Math.sin(reflected));
      round.carrier.position.copy(src);
      round.pivot.rotation.z = angle - Math.PI / 2;
      round.show(t - 0.127, t + 0.105, 0.057);
      s.tl.to(round.carrier.position, { x: at.x, y: at.y, z: at.z, duration: 0.119, ease: 'none' }, t - 0.119);
      s.tl.set(round.pivot.rotation, { z: reflected - Math.PI / 2 }, t);
      s.tl.to(round.carrier.position, { x: dst.x, y: dst.y, z: dst.z, duration: 0.137, ease: 'none' }, t);
      s.tl.to(sight.position, { x: 0.059 * (cx - 1), y: 0.042 * (cy - 0.716), duration: 0.061, ease: 'power2.out' }, t - 0.093);
      s.at(t, () => {
        glint(s, at, { size: 0.346, color: '#FFDF96' });
        sparks(s, at, { count: 15, color: ['#FFF4AA', '#F08D51'], speed: [1.32, 3.819] });
      });
    }
  },

  // An illuminated folio opens. The loose leaves flip over as the paired bayonets meet.
  'alexander-anderson': (s) => {
    const book = miniature(s, s.p(0, 1.151, -0.216));
    const illuminated = (c: CanvasRenderingContext2D, w: number, h: number) => {
      c.fillStyle = '#FCEEC2'; c.fillRect(0, 0, w, h);
      c.strokeStyle = '#B88A27'; c.lineWidth = 9; c.strokeRect(12, 12, w - 24, h - 24);
      c.strokeStyle = '#2B4978'; c.lineWidth = 3; c.strokeRect(21, 21, w - 42, h - 42);
      c.fillStyle = '#314770'; c.fillRect(29, 32, 63, 76);
      c.fillStyle = '#FFD167'; c.font = 'bold 73px Georgia'; c.fillText('A', 33, 95);
      for (let i = 0; i < 15; i++) {
        const x = i < 5 ? 102 : 33;
        c.fillStyle = i % 6 === 0 ? '#BB1925' : '#523A32';
        c.fillRect(x, 35 + i * 17, w - x - 33 - (i * 13) % 52, 5);
      }
      for (const x of [18, w - 18]) for (let i = 0; i < 6; i++) {
        c.fillStyle = i % 2 ? '#A11A28' : '#D19126';
        c.beginPath(); c.arc(x, h * (0.057 + 0.178 * i), 8, 0, 2 * Math.PI); c.fill();
      }
      c.fillStyle = '#AF1B2F'; c.fillRect(w * 0.479, 114, 13, 135); c.fillRect(w * 0.353, 151, w * 0.314, 14);
    };
    const page = book.print(illuminated, [0, 0, 0], 0.301, 0.411);
    page.removeFromParent();
    book.rod('*#B78737', [0, -0.357, 0], [0, 0.357, 0], 0.031);
    for (const d of [-1, 1]) {
      const hinge = new THREE.Group();
      book.pivot.add(hinge);
      hinge.rotation.y = -d * 1.526;
      book.box('#5D2523', [d * 0.268, 0, -0.035], [0.536, 0.694, 0.06], hinge);
      book.box('#EBDCB2', [d * 0.255, 0, 0.023], [0.51, 0.644, 0.052], hinge);
      book.print(illuminated, [d * 0.255, 0, 0.054], 0.507, 0.639, hinge);
      for (const j of [-1, 1]) book.box('*#D5A84D', [0.491 * d, 0.308 * j, 0], [0.089, 0.079, 0.069], hinge);
      s.tl.to(hinge.rotation, { y: -d * 0.18, ease: 'power3.out', duration: 0.263 }, 0.044);
      for (let i = 0; i < 4; i++) {
        const t = 0.129 + i * 0.071 + 0.027 * d;
        const leaf = new THREE.Group();
        book.pivot.add(leaf);
        leaf.position.set(d * 0.118, 0.009, 0.112);
        const paper = page.clone();
        paper.position.x = d * 0.151;
        leaf.add(paper);
        leaf.visible = false;
        s.tl.set(leaf, { visible: true }, t);
        s.tl.to(leaf.position, { x: d * s.fit(1.46, 1.016), y: -0.559 - i * 0.282, z: 0.217 + i * 0.074, duration: 0.399, ease: 'power2.out' }, t);
        s.tl.fromTo(leaf.rotation, { y: d * 1.521 }, { y: -d * 2.98, z: d * (0.372 + i * 0.597), x: 0.325, duration: 0.467, ease: 'power2.out' }, t);
        s.tl.to(leaf.position, { x: d * 0.76, y: -2.136, z: 0.382, duration: 0.361, ease: 'power1.in' }, t + 0.406);
      }
      const blade = miniature(s, s.p(d * s.fit(1.161, 0.834), -0.12, 0.05));
      blade.cut('*#CACED3', [0, 0.206, 0], [[-0.058, -0.509], [-0.056, 0.75], [0.061, 1.048], [0.061, -0.509]], 0.049);
      blade.rod('+#FFE4A1', [-0.049, -0.484, 0.033], [-0.049, 0.713, 0.033], 0.009);
      blade.rod('*#6A7181', [0.012, -0.351, 0.033], [0.012, 0.694, 0.033], 0.009);
      blade.rod('*#B6974C', [-0.167, -0.52, 0], [0.146, -0.52, 0], 0.025);
      blade.ring('*#C6B38F', [-0.155, -0.459, 0], 0.057, 0.017);
      blade.rod('#221C22', [0, -0.939, 0], [0, -0.51, 0], 0.057);
      blade.rod('*#CED1D4', [0, -0.964, 0], [0, -0.891, 0], 0.067);
      blade.rod('*#CF953B', [0, -0.484, 0.045], [0, -0.257, 0.045], 0.017);
      blade.rod('*#CF953B', [-0.053, -0.352, 0.045], [0.053, -0.352, 0.045], 0.014);
      const fist = makeHand(s, blade.pivot, '#DCE1DF');
      fist.root.position.set(d * 0.011, -0.714, -0.083);
      fist.root.rotation.z = d * Math.PI / 2;
      fist.root.scale.x = d;
      fist.pose(0.929, 0.035, 0.945);
      blade.rod('#282437', [d * 0.186, -0.714, -0.094], [d * 0.48, -0.768, -0.256], 0.129, 0.186);
      blade.rod('#F7EED1', [d * 0.172, -0.714, -0.094], [d * 0.224, -0.725, -0.122], 0.126, 0.144);
      blade.pivot.rotation.z = -d * 0.793;
      blade.show(0.111, 0.862, 0.186);
      const tilt = 0.846;
      const meet = s.p(0, 0.164, 0.268);
      const target = s.p(d * Math.sin(tilt) * 0.857, 0.164 - Math.cos(tilt) * 0.857, 0.25 + 0.031 * d);
      s.tl.to(blade.pivot.rotation, { z: d * tilt, duration: 0.252, ease: 'power2.in' }, 0.321);
      s.tl.to(blade.carrier.position, { x: target.x, y: target.y, z: target.z, duration: 0.252, ease: 'power2.in' }, 0.321);
      s.tl.to(blade.pivot.rotation, { z: d * 0.092, duration: 0.271, ease: 'power2.out' }, 0.628);
      const rest = s.p(d * s.fit(1.073, 0.795), -0.031, 0.138);
      s.tl.to(blade.carrier.position, { x: rest.x, y: rest.y, z: rest.z, duration: 0.267, ease: 'power2.out' }, 0.628);
      if (d > 0) s.at(0.574, () => {
        glint(s, meet, { color: '#FFF9DA', size: 0.474 });
        sparks(s, meet, { color: '#FFD784', count: 26, speed: [1.961, 3.931] });
        s.fx.sfx('clash_crack', { volume: 0.37, rate: 1.31 });
      });
    }
    book.show(0, 0.855);
  },

  // Seven sources, seven lights. Each gemstone leaves a spark in the holy sword.
  'lay-glanzudlii': (s) => {
    const x = s.fit(0.94, 0.839);
    const m = miniature(s, s.p(x, 0.35, 0.077));
    m.cut('*#EBDDB6', [0, 0.25, 0], [[0, 1.04], [-0.101, 0.53], [-0.08, -0.34], [-0.16, -0.42], [0, -0.54], [0.16, -0.42], [0.08, -0.34], [0.101, 0.53]], 0.068);
    m.rod('+#68BDFF', [0, 0.97, 0.045], [0, -0.47, 0.045], 0.007, 0.024);
    m.rod('*#C19745', [0, -0.89, 0], [0, -0.45, 0], 0.046);
    for (let j = 0; j < 8; j++)
      m.rod('#1E3452', [0, -0.874 + j * 0.05, 0], [0, -0.844 + j * 0.05, 0], 0.048);
    m.ring('*#DDAC47', [0, -0.44, 0], 0.118, 0.023);
    m.part(new THREE.OctahedronGeometry(0.078), '*#4786E5', [0, -0.91, 0]);
    for (const d of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const w = d * (0.39 - i * 0.067);
        const y = -0.21 - i * 0.17;
        m.rod('*#F1C86D', [0, -0.47, 0], [w, y, 0], 0.046, 0);
        m.rod('+#FFCA49', [0, -0.47, 0.038], [w, y, 0], 0.008, 0.001);
      }
      m.rod('*#D6B064', [d * 0.054, -0.323, 0.036], [d * 0.07, 0.482, 0.036], 0.01);
    }
    m.pivot.rotation.set(0, -1.375, Math.PI + 0.52, 'ZYX');
    s.tl.to(m.pivot.rotation, { z: Math.PI, y: 0.086, duration: 0.391, ease: 'power3.out' }, 0.031);
    s.tl.to(m.pivot.rotation, { y: 0, duration: 0.303, ease: 'sine.inOut' }, 0.424);
    m.show(0, 0.964, 0.223);
    // Each crystal homes in on its own moving bezel. The last note
    // releases the raised blade, whose tip stops exactly on the disc.
    for (let i = 0; i < 7; i++) {
      const t = 0.013 + 0.044 * i;
      const arrive = t + 0.427;
      const y = -0.44 + i * 0.18;
      const r = i === 0 ? 0.096 : 0.044;
      const tone = i % 2 ? '#FFE598' : '#6DC2FF';
      const socket = m.ring('*#B98135', [0, y, 0.044], r, 0.011);
      socket.scale.y = i === 0 ? 1 : 1.46;
      const jewel = m.part(new THREE.OctahedronGeometry(r), '+' + tone, [0, y, 0.061]);
      jewel.scale.y = socket.scale.y;
      jewel.visible = false;
      const gem = miniature(s, s.p(-s.fit(0.799, 0.717) - s.fit(0.528, 0.307) * Math.sin(i * Math.PI / 6), 0.92 - 0.274 * i, 0.05));
      const origin = gem.carrier.position.clone();
      gem.part(new THREE.OctahedronGeometry(0.093), i % 2 ? '*#FFDB67' : '*#318BFD', [0, 0, 0]).scale.y = 1.49;
      gem.ring('+' + tone, [0, 0, 0], 0.124, 0.008).scale.x = 0.731;
      gem.show(t, arrive + 0.007, 0.103);
      s.tl.to(gem.pivot.rotation, { y: Math.PI * 2, duration: 0.39, ease: 'sine.inOut' }, t);
      let stop: ((fade?: number) => void) | undefined;
      s.at(t + 0.109, () => { stop = s.fx.trail(gem.carrier, { color: tone, width: 0.027, length: 10 }); });
      s.at(arrive, () => stop?.(0.126));
      const f = { u: 0 };
      const target = new THREE.Vector3();
      s.tl.to(f, { u: 1, duration: 0.318, ease: 'power1.inOut', onUpdate: () => {
        const a = Math.sin(f.u * Math.PI);
        jewel.getWorldPosition(target);
        gem.carrier.position.lerpVectors(origin, target, f.u).addScaledVector(s.up, a * (0.981 - 0.343 * i))
          .addScaledVector(s.toCam, -a * 0.509);
        gem.carrier.scale.setScalar(1 - 0.51 * f.u);
      } }, t + 0.109);
      s.at(arrive, () => {
        gem.pivot.visible = false;
        jewel.visible = true;
        glint(s, jewel.getWorldPosition(target), { color: tone, size: 0.269 });
      });
    }
    const hit = m.carrier.position.clone();
    hit.y = s.disc.y + 1.04 * s.up.y;
    s.tl.to(m.carrier.position, { y: hit.y + 0.667, duration: 0.203, ease: 'sine.inOut' }, 0.458);
    s.tl.to(m.carrier.position, { y: hit.y, duration: 0.159, ease: 'power3.in' }, 0.661);
    const impact = hit.addScaledVector(s.up, -1.04);
    s.at(0.82, () => {
      sparks(s, impact, { color: ['#C4EBFF', '#F6D275'], dir: s.up, count: 23, cone: 1.22, speed: [1.73, 4.9] });
      s.fx.sfx('synergy_link', { volume: 0.36, rate: 0.89 });
      s.fx.light(impact, { color: '#67AEFF', intensity: 7, duration: 0.24 });
    });
    const star = miniature(s, impact.clone().addScaledVector(s.up, 0.081));
    for (let j = 0; j < 7; j++) {
      const a = Math.PI * 2 * j / 7, b = a + 4 * Math.PI / 7;
      star.rod('+#FFDE8D', [Math.cos(a) * 0.341, Math.sin(a) * 0.341, 0], [Math.cos(b) * 0.341, Math.sin(b) * 0.341, 0], 0.008);
    }
    star.ring('+#7AB2FF', [0, 0, 0], 0.349, 0.007);
    star.carrier.scale.y = 0.42;
    star.show(0.82, 0.971, 0.143);
  },

  // A concealed hinge unfolds the burial blade. The moon catches only the cutting edge.
  gehrman: (s) => {
    const m = miniature(s, s.p(s.fit(-1.04, -0.791), -0.02, 0.06));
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
    const tip = new THREE.Group();
    hinge.add(tip);
    tip.position.copy(spine.getPoint(1));
    for (const y of [-0.866, -0.472, 0.398, 0.658]) {
      m.rod('*#B19C71', [0, y, 0], [0, y + 0.048, 0], 0.047, 0.049);
      m.ring('*#4F433C', [0, y + 0.016, 0], 0.043, 0.011).rotation.x = 1.571;
    }
    for (let j = 0; j < 11; j++) m.ring('#583D31', [0, -0.279 + j * 0.047, 0], 0.043, 0.009).rotation.x = 1.317;
    m.rod('*#3A3131', [0, 0.591, 0], [-0.168, 0.807, 0], 0.044, 0.021);
    m.ring('*#AA8454', [0, 0.04, 0.052], 0.077, 0.024, hinge);
    m.rod('*#76624C', [0, 0.04, -0.061], [0, 0.04, 0.112], 0.049, 0.039, hinge);
    m.box('*#312E30', [0, 0.04, 0.113], [0.061, 0.011, 0.01], hinge).rotation.z = 0.611;
    const catchPin = m.box('*#BEA474', [0.051, 0.651, 0.079], [0.039, 0.179, 0.041]);
    s.tl.to(catchPin.position, { y: 0.508, duration: 0.074, ease: 'power3.in' }, 0.069);
    s.tl.to(catchPin.position, { y: 0.65, duration: 0.052, ease: 'power2.in' }, 0.336);
    const grip = makeHand(s, m.pivot, '#4D3931');
    grip.root.position.set(-0.02, -0.031, -0.091);
    grip.root.rotation.z = -1.571;
    grip.pose(0.944, 0.04, 0.914);
    m.rod('#292636', [-0.193, -0.04, -0.114], [-0.468, -0.202, -0.343], 0.132, 0.201);
    m.rod('*#786041', [-0.147, -0.037, -0.104], [-0.219, -0.071, -0.137], 0.111, 0.139);
    hinge.rotation.z = -1.54;
    m.pivot.rotation.z = -0.1;
    m.show(0, 0.862);
    s.tl.to(hinge.rotation, { z: 0.29, duration: 0.217, ease: 'power3.out' }, 0.17);
    const reflection = m.ball('+#CADBF8', [-0.2, 0, 0.047], [0.096, 0.022, 0.012], hinge);
    const beam = { u: 0 };
    const tangent = new THREE.Vector3();
    s.tl.to(beam, { u: 1, duration: 0.194, ease: 'sine.inOut', onUpdate: () => {
      spine.getPoint(beam.u, reflection.position);
      reflection.position.z = 0.059;
      spine.getTangent(beam.u, tangent);
      reflection.rotation.z = Math.atan2(tangent.y, tangent.x);
    } }, 0.239);
    s.at(0.388, () => {
      s.fx.sfx('card_place', { volume: 0.45, rate: 0.71 });
      glint(s, reflection.getWorldPosition(new THREE.Vector3()), { color: '#CADBF8' });
    });
    const sweep = s.p(s.fit(-0.089, -0.329), 0.329, -0.156);
    s.tl.to(m.carrier.position, { x: sweep.x, y: sweep.y, z: sweep.z, duration: 0.194, ease: 'power2.in' }, 0.413);
    s.tl.to(m.pivot.rotation, { z: -1.071, y: -0.134, duration: 0.194, ease: 'power2.in' }, 0.413);
    s.tl.to(m.pivot.rotation, { z: -1.808, y: -0.535, duration: 0.072, ease: 'power1.out' }, 0.607);
    const rest = s.p(s.fit(-0.994, -0.811), 0.101, 0.108);
    s.tl.to(m.carrier.position, { x: rest.x, y: rest.y, z: rest.z, duration: 0.247, ease: 'power2.out' }, 0.651);
    s.tl.to(m.pivot.rotation, { z: 0.039, y: -0.189, duration: 0.237, ease: 'sine.inOut' }, 0.679);
    s.tl.to(hinge.rotation, { z: -1.489, duration: 0.154, ease: 'power3.in' }, 0.731);
    s.tl.to(catchPin.position, { y: 0.519, duration: 0.061 }, 0.687);
    s.tl.to(catchPin.position, { y: 0.65, duration: 0.05, ease: 'power2.in' }, 0.863);
    let stop: ((fade?: number) => void) | undefined;
    s.at(0.387, () => { stop = s.fx.trail(tip, { color: '#BEDEFF', width: 0.063, length: 10, intensity: 1.46 }); });
    s.at(0.611, () => {
      stop?.(0.16);
      const slice = tip.getWorldPosition(new THREE.Vector3());
      sparks(s, slice, { color: ['#C2D6F1', '#FAF9DD'], count: 15, dir: s.right, cone: 0.901 });
    });
    // Moonflowers scattered by the cut. Petals part from the seed head.
    const patch = miniature(s, s.p(s.fit(1.114, 0.814), -0.863, 0.274));
    for (let i = 0; i < 5; i++) {
      const dx = (i - 2) * 0.153, h = 0.044 + 0.113 * (i % 3);
      patch.rod('#747261', [dx * 0.88, -0.031, 0], [dx, h, 0], 0.014, 0.006);
      patch.ball('#D6A056', [dx, h, 0.028], [0.031, 0.036, 0.031]);
      for (let j = 0; j < 5; j++) {
        const a = j * Math.PI * 0.4 + i;
        const leaf = patch.ball('#ECEDFE', [dx + 0.059 * Math.cos(a), h + 0.059 * Math.sin(a), 0], [0.064, 0.031, 0.013]);
        leaf.rotation.z = a;
        const t = 0.607 - dx * 0.045;
        s.tl.to(leaf.position, { x: dx + 0.509 * Math.cos(a), y: h + 1.113 + 0.661 * Math.sin(a), z: 0.177 * (i % 3), duration: 0.406, ease: 'power2.out' }, t);
        s.tl.to(leaf.rotation, { z: a + i + 2.67, x: j * 1.222, duration: 0.362 }, t);
      }
    }
    patch.show(0.072, 0.855, 0.27);
  },

  // A spare sword is tossed to the opponent point first. The gold one stays aloft.
  'meta-knight': (s) => {
    const gift = miniature(s, s.p(0.83, 0.47, 0.06));
    gift.cut('*#E1EBFF', [0, 0.27, 0], [[0, 0.62], [-0.071, 0.426], [-0.062, -0.08], [0.062, -0.08], [0.071, 0.426]], 0.046);
    gift.rod('*#80AEC9', [0, -0.067, 0.026], [0, 0.592, 0.026], 0.022, 0);
    gift.rod('*#AF8146', [-0.16, -0.08, 0], [0.16, -0.08, 0], 0.036);
    gift.rod('#4F56BC', [0, -0.38, 0], [0, -0.082, 0], 0.043);
    for (let i = 0; i < 5; i++) gift.ring('*#93A0E9', [0, -0.154 - i * 0.045, 0], 0.043, 0.007).rotation.x = 1.37;
    gift.ball('+#75CDFF', [0, -0.38, 0], [0.061, 0.061, 0.061]);
    const impact = s.disc.clone().addScaledVector(s.right, -0.84).addScaledVector(s.toCam, 0.19);
    impact.y = s.disc.y;
    const land = impact.clone().addScaledVector(s.up, 0.62);
    const calm = s.ctx.sm.rig.calm;
    // Rotate about the local blade so it always meets the pedestal point first.
    s.tl.to(gift.pivot.rotation, { z: Math.PI * (calm ? 1 : 3), ease: 'none', duration: 0.48 }, 0.02);
    fly(s, gift.carrier, { from: s.p(0.68, 0.47, 0.06), to: land, arc: calm ? 0.414 : 0.963, t: 0.02, dur: 0.48,
      ease: 'none', trail: { width: 0.028, color: '#DDE2FA' },
      onArrive: () => { sparks(s, impact, { count: 15 }); s.fx.sfx('clash_hit', { volume: 0.28, rate: 1.41 }); } });
    const shiver = { angle: 0 };
    s.tl.to(shiver, { angle: 0.073, ease: 'elastic.out(1.42,0.19)', duration: 0.263, onUpdate: () => {
      gift.pivot.rotation.z = Math.PI + shiver.angle;
      gift.carrier.position.copy(impact).addScaledVector(s.up, 0.62 * Math.cos(shiver.angle))
        .addScaledVector(s.right, -0.62 * Math.sin(shiver.angle));
    } }, 0.5);
    s.drop(gift.carrier, 0.918);
    const m = miniature(s, s.p(s.fit(1.021, 0.902), 0.069, 0.02));
    m.cut('*#FFD763', [0, 0.285, 0], [[0, 0.92], [-0.086, 0.51], [-0.07, -0.35], [0.07, -0.35], [0.086, 0.51]], 0.062);
    m.rod('*#B86D25', [0, -0.32, 0.032], [0, 0.882, 0.032], 0.043, 0.001);
    m.rod('#42389A', [0, -0.812, 0], [0, -0.31, 0], 0.052);
    m.ball('*#F0BF3D', [0, -0.801, 0], [0.078, 0.083, 0.078]);
    const fist = makeHand(s, m.pivot, '#E7EDF5');
    fist.root.rotation.set(0, -0.25, 1.57, 'ZYX');
    fist.root.position.set(0.375, -0.567, -0.087);
    m.rod('*#F3C855', [0, -0.219, 0], [0, -0.16, 0], 0.137, 0.144, fist.root);
    m.ball('#37428A', [0, -0.243, -0.03], [0.125, 0.105, 0.107], fist.root);
    const grip = { n: 0 };
    s.tl.to(fist.root.position, { x: 0.049, duration: 0.174, ease: 'power2.out' }, 0.32);
    s.tl.to(grip, { n: 1, duration: 0.117, ease: 'sine.in', onUpdate: () => fist.pose(grip.n * 0.805, (1 - grip.n) * 0.13, grip.n) }, 0.383);
    for (const sign of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const joint = new THREE.Group();
        joint.position.set(sign * 0.048, i * 0.288 - 0.318, 0);
        m.pivot.add(joint);
        const reach = 0.281 - i * 0.043;
        joint.rotation.z = sign * 0.629;
        m.cut('*#FFC533', [sign * reach / 2, 0.127, 0],
          [[0, -0.042], [sign * reach, 0.296], [sign * reach * 0.394, 0.192], [0, 0.193]], 0.044, joint);
        m.rod('+#FFC93D', [0, -0.039, 0.027], [sign * reach, 0.296, 0.025], 0.011, 0.003, joint);
        s.tl.to(joint.rotation, { z: 0, duration: 0.153, ease: 'back.out(1.8)' }, 0.495 + i * 0.059);
      }
    }
    m.ring('*#DC9237', [0, -0.33, 0], 0.113, 0.024);
    m.part(new THREE.OctahedronGeometry(0.105), '#BE1735', [0, -0.33, 0.057]);
    m.cut('+#FF896C', [0, -0.33, 0.163], starShape(0.071, 0.032), 0.009);
    m.show(0.269, 0.938, 0.26);
    m.pivot.rotation.set(0, -1.32, -1.163, 'ZYX');
    s.tl.to(m.pivot.rotation, { z: 0.166, y: 0.182, duration: 0.39, ease: 'power3.out' }, 0.28);
    const tip = new THREE.Group();
    tip.position.y = 0.923;
    m.pivot.add(tip);
    const fire = m.rod('+#FFF08A', [0, -0.216, 0.089], [0, 0.913, 0.036], 0.012, 0.003);
    fire.scale.y = 0.001;
    fire.position.y = -0.216;
    s.tl.to(fire.position, { y: 0.349, duration: 0.214, ease: 'none' }, 0.526);
    s.tl.to(fire.scale, { y: 1, duration: 0.214, ease: 'none' }, 0.526);
    s.at(0.74, () => glint(s, tip.getWorldPosition(new THREE.Vector3()), { size: 0.57, color: '#FFDF84' }));
  },

  // Two tears in space share a single spinning medallion. It reappears across the card.
  ciri: (s) => {
    const x = s.fit(1.043, 0.911);
    const a = s.p(-x, -0.1, -0.097), b = s.p(x, 0.1, -0.097);
    // Different landscapes are visible through each cut. The opening
    // picks up the passing metal, then closes after the last link.
    for (const sign of [-1, 1]) {
      const first = sign < 0;
      const gate = miniature(s, first ? a : b);
      const sky = first ? '#2F4059' : '#173735';
      gate.ball(sky, [0, 0, -0.082], [0.217, 0.731, 0.014]);
      gate.ball(first ? '#E88744' : '#BCFECD', [-0.054, 0.301, -0.057], [0.108, 0.108, 0.012]);
      for (let j = -1; j <= 1; j++) {
        const node = gate.part(new THREE.OctahedronGeometry(0.081), first ? '#392F40' : '#2B6064', [j * 0.115, -0.093 - j * 0.092, -0.034]);
        node.scale.set(1.187, 5.341 - j ** 2 * 1.442, 0.283);
        s.tl.to(node.position, { x: j * 0.115 + sign * 0.025, duration: 0.472, ease: 'sine.inOut' }, first ? 0 : 0.283);
      }
      for (let i = 0; i < 3; i++) {
        const hoop = gate.ring(i === 1 ? '#E6FFF1' : '+#42C283', [0, 0, -0.04 * i], 0.79 - i * 0.049, 0.011);
        hoop.scale.x = 0.31;
        hoop.rotation.z = -0.13 + i * 0.09;
        s.tl.to(hoop.rotation, { z: 0.138 - i * 0.15, duration: 0.58, ease: 'sine.inOut' }, first ? 0 : 0.28);
      }
      gate.pivot.rotation.z = -sign * 0.25;
      gate.show(first ? 0 : 0.265, first ? 0.579 : 0.915, 0.229);
      gate.carrier.scale.x = 0.004;
      s.tl.to(gate.carrier.scale, { x: 1, duration: 0.122, ease: 'back.out(1.84)' }, first ? 0.029 : 0.286);
      s.tl.to(gate.carrier.scale, { x: 0.002, duration: 0.178, ease: 'power3.in' }, first ? 0.484 : 0.794);
      s.at(first ? 0.325 : 0.402, () => {
        glint(s, gate.carrier.position, { color: '#92FFD7', size: 0.511, life: 0.138 });
        motes(s, gate.carrier.position, { spread: [0.16, 0.72, 0.1], color: '#45EBA8', count: 19 });
      });
    }
    const start = s.p(s.fit(-1.48, -1.148), 0.931, 0.141);
    const end = s.p(s.fit(1.037, 0.918), 0.623, 0.227);
    const m = miniature(s, start);
    const coin = new THREE.Group();
    m.pivot.add(coin);
    coin.position.y = -0.249;
    m.ring('*#BDC7CD', [0, 0, 0], 0.041, 0.011);
    m.rod('*#66757A', [0, 0, -0.029], [0, 0, 0.05], 0.216, 0.216, coin);
    m.ring('*#E6E7D7', [0, 0, 0.057], 0.203, 0.015, coin);
    for (let j = 0; j < 20; j++) {
      const t = 2 * Math.PI * j / 20;
      m.box('*#C6D9E5', [0.17 * Math.cos(t), 0.17 * Math.sin(t), 0.06], [0.024, 0.011, 0.018], coin).rotation.z = t;
    }
    m.cut('*#EDF6FF', [0, 0, 0.064], [[-0.123, 0.134], [-0.035, 0.08], [0.035, 0.08], [0.123, 0.134], [0.09, -0.03], [0, -0.133], [-0.09, -0.03]], 0.031, coin);
    for (const sign of [-1, 1]) {
      m.ball('#263334', [sign * 0.056, 0.024, 0.089], [0.046, 0.031, 0.013], coin).rotation.z = sign * 0.362;
      m.ball('+#40D899', [sign * 0.056, 0.024, 0.105], [0.031, 0.013, 0.01], coin).rotation.z = sign * 0.362;
    }
    m.part(new THREE.OctahedronGeometry(0.029), '#343D3D', [0, -0.061, 0.095], coin);
    const reverse = new THREE.Group();
    coin.add(reverse);
    reverse.rotation.y = Math.PI;
    m.ring('*#D8E0EB', [0, 0, 0.034], 0.196, 0.015, reverse);
    m.ring('*#909EAC', [0, 0, 0.034], 0.153, 0.008, reverse);
    m.cut('*#DAE6DE', [0, 0.012, 0.047], [[0, 0.121], [0.027, 0.042], [0.14, 0.101], [0.058, -0.016],
      [0.003, -0.031], [0.078, -0.119], [0, -0.064], [-0.078, -0.119], [-0.031, -0.031], [-0.053, -0.016],
      [-0.14, 0.101], [-0.026, 0.042]], 0.014, reverse);
    m.part(new THREE.OctahedronGeometry(0.025), '+#60F1AC', [0, 0.029, 0.066], reverse);
    const inPath = new THREE.CatmullRomCurve3([start, s.p(-x * 0.833, 0.667, 0.288), s.p(-x * 0.83, 0.328, 0.264), a]);
    const outPath = new THREE.CatmullRomCurve3([b, s.p(0.684, -0.472, 0.165), s.p(1.056, -0.373, 0.341),
      s.p(x * 1.233, 0.351, 0.131), s.p(x, 1.096, 0.152), end]);
    const incoming = chainAlong(s, inPath, 17, 0.048, '*#B0C7CA');
    const outgoing = chainAlong(s, outPath, 17, 0.048, '*#C3DCE0');
    const feed = { a: 0, b: 0 };
    s.tl.to(feed, { a: 1.81, duration: 0.438, ease: 'power1.in', onUpdate: () => {
      incoming.update(feed.a);
      if (feed.a < 1) m.carrier.position.copy(incoming.head);
    } }, 0.053);
    m.show(0.021, 0.921, 0.135);
    s.tl.to(m.pivot.scale, { x: 0.011, y: 0.011, z: 0.011, duration: 0.087 }, 0.294);
    s.tl.to(feed, { b: 1, duration: 0.478, ease: 'power2.out', onUpdate: () => {
      outgoing.update(feed.b);
      m.carrier.position.copy(outgoing.head);
    } }, 0.392);
    s.tl.to(m.pivot.scale, { x: 1, y: 1, z: 1, duration: 0.104 }, 0.393);
    s.tl.to(coin.rotation, { y: s.ctx.sm.rig.calm ? 0.281 : Math.PI * 4, duration: 0.731, ease: 'power1.inOut' }, 0.032);
    m.pivot.rotation.z = -0.511;
    s.tl.to(m.pivot.rotation, { z: 0.793, duration: 0.573, ease: 'sine.inOut' }, 0.03);
    s.tl.to(m.pivot.rotation, { z: -0.193, duration: 0.337, ease: 'back.out(2.94)' }, 0.603);
    s.at(0.764, () => glint(s, coin.getWorldPosition(new THREE.Vector3()), { color: '#B6FFDA', size: 0.331 }));
    s.drop(incoming.carrier, 0.59);
    s.drop(outgoing.carrier, 0.918);
  },

  // Scales of judgement. Paired swords descend beside a split halo.
  gabriel: (s) => {
    const halo = miniature(s, s.p(0, 1.174, -0.216));
    for (let i = 0; i < 4; i++) {
      const section = halo.part(new THREE.TorusGeometry(0.86, 0.027, 9, 36, 1.414), '+#FFD262', [0, 0, 0]);
      section.rotation.z = i * Math.PI / 2;
      const d = i * Math.PI / 2 - 0.075;
      const stone = halo.part(new THREE.OctahedronGeometry(0.094), i % 2 ? '#6A91FA' : '#DC442A', [Math.cos(d) * 0.859, Math.sin(d) * 0.859, 0]);
      stone.scale.z = 1.395;
      stone.rotation.z = d;
      section.position.set(Math.cos(d + 0.78) * 0.516, Math.sin(d + 0.78) * 0.516, 0.21);
      s.tl.to(section.position, { x: 0, y: 0, z: 0, duration: 0.223, ease: 'back.out(1.47)' }, 0.28 + i * 0.06);
    }
    halo.pivot.rotation.x = -1.08;
    halo.show(0, 0.91, 0.31);
    s.tl.to(halo.pivot.rotation, { z: 2.9, x: -1.31, duration: 0.84 }, 0);
    for (const sign of [-1, 1]) {
      const m = miniature(s, s.center);
      const color = sign < 0 ? '#EE533A' : '#4CB4FF';
      const steel = sign < 0 ? '*#FFDBB0' : '*#CEDFFF';
      m.cut(steel, [0, -0.27, 0], [[-0.077, 0.43], [-0.071, -0.63], [0, -0.97], [0.071, -0.63], [0.077, 0.43]], 0.057);
      m.rod('*#B88A49', [0, 0.39, 0], [0, 0.79, 0], 0.037);
      for (let j = 0; j < 6; j++) m.ring(j % 2 ? '#674933' : '*#FFDA76', [0, 0.459 + j * 0.053, 0], 0.036, 0.013).rotation.x = 1.786;
      m.rod('+' + color, [0, 0.39, 0.037], [0, -0.91, 0.037], 0.012);
      for (const side of [-1, 1]) {
        m.rod('*#F1BD54', [0, 0.4, 0], [side * 0.314, 0.5, 0], 0.053, 0.012);
        m.rod('*#FFC85B', [side * 0.057, 0.32, 0.039], [side * 0.057, -0.511, 0.039], 0.007, 0.002);
      }
      m.ring('*#BE903F', [0, 0.41, 0.044], 0.118, 0.024);
      m.part(new THREE.OctahedronGeometry(0.064), '*#EABA60', [0, 0.832, 0]);
      // The displaced weights from the scales return to the two guards.
      const t = sign < 0 ? 0 : 0.18, impact = t + 0.28;
      const target = s.disc.clone().addScaledVector(s.right, sign * s.fit(0.951, 0.844)).addScaledVector(s.toCam, 0.147);
      target.y = s.disc.y;
      const stop = target.clone().addScaledVector(s.up, 0.97);
      fly(s, m.carrier, { t, dur: 0.28, from: s.p(sign * 1.179, 2.25, -0.18), to: stop, ease: 'power3.in', onArrive: () => {
        sparks(s, target, { color: [color, '#F6D380'], count: 17, speed: [1, 3] });
        s.fx.light(target, { color, intensity: 3.09, duration: 0.293, distance: 3 });
      } });
      m.pivot.rotation.y = Math.PI;
      s.tl.to(m.pivot.rotation, { y: 0, duration: 0.288, ease: 'sine.inOut' }, t + 0.083);
      const gem = miniature(s, s.p(sign * 0.591, 1.387, -0.014));
      const jewel = gem.part(new THREE.OctahedronGeometry(0.093), '+' + color, [0, 0, 0]);
      jewel.scale.y = 1.37;
      gem.show(t + 0.107, 0.957, 0.206);
      const socket = stop.clone().addScaledVector(s.up, 0.41).addScaledVector(s.toCam, 0.081);
      fly(s, gem.carrier, { t: t + 0.149, from: gem.carrier.position.clone(), to: socket, arc: 0.214, dur: 0.273,
        trail: { width: 0.027, length: 10, color }, onArrive: () => glint(s, socket, { color, size: 0.317 }) });
      for (let j = 0; j < 5; j++) {
        const joint = new THREE.Group();
        joint.position.set(sign * 0.1, 0.407, -0.074 * j);
        m.pivot.add(joint);
        const len = s.fit(0.712, 0.577) - j * 0.054;
        m.cut(steel, [sign * len / 2, 0, 0], [[0, 0], [sign * 0.19, 0.082], [sign * len, 0.051],
          [sign * (len - 0.108), -0.022], [sign * 0.171, -0.06]], 0.018, joint);
        m.rod('+' + color, [0, 0, 0.014], [sign * len, 0.042, 0.014], 0.008, 0.002, joint);
        joint.rotation.set(0, sign * 1.278, -sign * 1.391, 'ZYX');
        joint.scale.setScalar(0.017);
        s.tl.to(joint.scale, { x: 1, y: 1, z: 1, duration: 0.159 }, impact + 0.118 + j * 0.021);
        s.tl.to(joint.rotation, { y: sign * 0.228, z: sign * (1.123 - j * 0.319), duration: 0.217, ease: 'back.out(1.4)' }, impact + 0.111 + j * 0.021);
      }
      s.drop(m.carrier, 0.953);
    }
  },

  // The hand chooses mercy. The blade retracts and the cold hilt falls away.
  'luke-skywalker': (s) => {
    const x = s.fit(-1.002, -0.851);
    const { m, plasma } = plasmaSword(s, x, '#28FF73', '*#BB8051', 0.14, 0.614);
    m.rod('*#B0A991', [0, -0.897, 0], [0, -0.837, 0], 0.08, 0.074);
    m.rod('*#372928', [0, -0.398, 0], [0, -0.356, 0], 0.074, 0.059);
    const contact = m.box('#AB2424', [0.061, -0.437, 0.039], [0.047, 0.052, 0.029]);
    const glove = miniature(s, new THREE.Vector3());
    const free = glove.carrier.parent!;
    m.pivot.add(glove.carrier);
    glove.carrier.quaternion.identity();
    glove.carrier.position.set(-0.027, -0.641, -0.083);
    const palm = makeHand(s, glove.pivot, '#282836', '#41444C');
    palm.root.scale.setScalar(1.132);
    palm.root.rotation.set(0, -0.127, -Math.PI * 0.5, 'ZYX');
    glove.rod('#12131C', [0, -0.427, 0], [0, -0.163, 0], 0.147, 0.103, palm.root);
    for (let j = 0; j < 4; j++) glove.ring('#3B3D42', [0, -0.34 + 0.04 * j, 0], 0.143 - 0.007 * j, 0.01, palm.root).rotation.x = 1.57;
    const state = { press: 0, release: 0 };
    const close = () => {
      palm.pose(0.853 * (1 - state.release), 0.028 + 0.177 * state.release, 0.791 + 0.171 * state.press - 0.71 * state.release);
      palm.thumb.base.rotation.z -= 0.127 + 0.283 * state.press;
      contact.position.x = 0.061 - 0.019 * state.press;
    };
    close();
    s.tl.to(state, { press: 1, duration: 0.113, repeat: 1, yoyo: true, ease: 'sine.inOut', onUpdate: close }, 0.357);
    s.tl.to(state, { release: 1, duration: 0.167, ease: 'sine.out', onUpdate: close }, 0.564);
    m.pivot.rotation.set(0, -0.356, -0.716, 'ZYX');
    s.tl.to(m.pivot.rotation, { z: 0.126, y: 0.031, duration: 0.331, ease: 'power2.out' }, 0.048);
    s.tl.to(plasma.scale, { y: 0.001, duration: 0.15, ease: 'power1.in' }, 0.47);
    s.at(0.57, () => s.fx.sfx('ui_panel_close', { volume: 0.472, rate: 0.73 }));
    // Centre the tumble on the grip, then pivot on each actual contact.
    const from = new THREE.Vector3(), local = new THREE.Vector3();
    const land = s.disc.clone().addScaledVector(s.right, -0.704).addScaledVector(s.toCam, 0.688);
    land.y = s.disc.y + 0.079;
    const calm = s.ctx.sm.rig.calm;
    const tumble = { u: 0 };
    s.at(0.621, () => {
      plasma.visible = false;
      free.attach(glove.carrier);
      m.pivot.localToWorld(from.set(0, -0.589, 0));
    });
    s.tl.to(glove.pivot.rotation, { x: -0.82, z: 0.311, duration: 0.2, ease: 'sine.inOut' }, 0.615);
    s.tl.to(glove.pivot.position, { x: -0.046, y: 0.44, duration: 0.199, ease: 'power1.out' }, 0.589);
    s.drop(glove.carrier, 0.89, 0.174);
    s.tl.to(tumble, { u: 1, duration: 0.293, ease: 'none', onUpdate: () => {
      const t = tumble.u;
      m.pivot.rotation.set(0, 0.031 * (1 - t), THREE.MathUtils.lerp(0.126, (calm ? 0.5 : 2.5) * Math.PI, t), 'ZYX');
      local.set(0, -0.589, 0).applyQuaternion(m.pivot.quaternion).applyQuaternion(m.carrier.quaternion);
      m.carrier.position.lerpVectors(from, land, t).sub(local);
      m.carrier.position.y += t * (1 - t) * (calm ? 0.72 : 1.96);
    } }, 0.621);
    const metal = m.carrier.position.clone();
    s.at(0.914, () => {
      metal.copy(m.carrier.position);
      sparks(s, land, { color: '#FCDE99', count: 6, speed: [0.42, 1.61] });
    });
    const kick = { u: 0 };
    s.tl.to(kick, { u: 1, duration: 0.103, ease: 'none', onUpdate: () => {
      const t = kick.u;
      m.carrier.position.copy(metal).addScaledVector(s.right, t * 0.042);
      m.carrier.position.y += 0.232 * t * (1 - t);
    } }, 0.914);
  },

  // A low violet guard turns the lightning back along the blade.
  'mace-windu': (s) => {
    const { m, plasma } = plasmaSword(s, s.fit(1.08, 0.914), '#BF47FF', '*#F2C04B', 0.09);
    m.pivot.rotation.z = 2.92;
    s.tl.to(m.pivot.rotation, { z: 0.36, y: -0.16, ease: 'power2.out', duration: 0.31 }, 0.11);
    s.tl.to(m.pivot.rotation, { z: 0.53, duration: 0.047, yoyo: true, repeat: 3 }, 0.43);
    s.tl.to(m.pivot.rotation, { z: -1.32, ease: 'power2.in', duration: 0.21 }, 0.63);
    for (let i = 0; i < 3; i++) s.at(0.37 + i * 0.09, () => {
      const touch = plasma.localToWorld(new THREE.Vector3(0, 0.85 - i * 0.091, 0));
      s.fx.bolt(s.p(2.64, -0.91 + 0.71 * i, 0.14), touch, { color: '#A476FF', width: 0.022, branches: 1, duration: 0.15 });
      sparks(s, touch, { color: ['#C6B9FF', '#FFFFFF'], count: 8, speed: [1, 3.2] });
    });
    s.at(0.73, () => s.fx.bolt(plasma.localToWorld(new THREE.Vector3(0, 1.39, 0)), s.p(2.71, 1.9, -0.17), { color: '#FCE6FF', width: 0.043, branches: 3, duration: 0.24 }));
  },
};

export default epic;
