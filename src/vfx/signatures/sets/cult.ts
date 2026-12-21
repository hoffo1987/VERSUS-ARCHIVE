import * as THREE from 'three/webgpu';
import { type SignatureSet, flakes, fly, glint, motes, path, smoke, sparks, text } from '../kit';
import { miniature } from './miniature';
import { instrument, STRUM } from '../../entrances/instruments';

/** Pieces for the Cult cards that previously had only their archetype. */
const cult: SignatureSet = {
  'revolver-ocelot': (s) => {
    // The six brass primers come to a stop one notch at a time.
    const m = miniature(s, s.p(0.99, -0.15, 0.21));
    m.rod('*#404352', [0, 0, -0.14], [0, 0, 0], 0.37);
    m.ring('*#C8C7BC', [0, 0, 0.01], 0.36, 0.018);
    m.rod('*#C1C1BF', [0, 0, 0], [0, 0, 0.04], 0.056);
    for (let i = 0; i < 6; i++) {
      const x = 0.22 * Math.cos(i * Math.PI / 3), y = 0.22 * Math.sin(i * Math.PI / 3);
      m.rod('#12121A', [x, y, 0], [x, y, 0.014], 0.099);
      m.rod('*#EDB455', [x, y, 0.015], [x, y, 0.033], 0.083);
      m.rod('#764733', [x, y, 0.034], [x, y, 0.039], 0.038);
    }
    m.pivot.rotation.y = -0.6;
    m.show(0, 0.7);
    s.tl.to(m.pivot.rotation, { z: Math.PI * 5 / 3, y: -0.1, duration: 0.27, ease: 'power2.out' }, 0);
    s.tl.to(m.pivot.rotation, { z: Math.PI * 2, duration: 0.1, ease: 'power4.out' }, 0.31);
    s.at(0.32, () => { s.fx.sfx('ui_click', { rate: 0.8, volume: 0.5 }); glint(s, s.p(1.18, 0.11, 0.25)); });
  },

  'james-sunderland': (s) => {
    // Mary's letter comes through the fog, suspended until the last ash falls.
    const m = miniature(s, s.p(-1.04, -0.13, 0.23));
    m.box('#D7C8A6', [0, 0, 0], [0.72, 0.45, 0.024]);
    m.print((c, w, h) => {
      c.strokeStyle = '#937A56'; c.lineWidth = 3;
      c.strokeRect(6, 6, w - 12, h - 12);
      c.fillStyle = '#917257'; c.fillRect(w - 46, 14, 30, 35);
      text(c, 'James', { x: w / 2, y: h * 0.56, size: 46, font: 'serif', weight: 400, italic: true, fill: '#482D23' });
      path(c, 'M58 120 Q103 105 209 120', { stroke: '#5D4532' });
    }, [0, 0, 0.014], 0.71, 0.44);
    m.pivot.rotation.x = -1;
    s.tl.to(m.pivot.rotation, { x: 0.06, z: 0.14, duration: 0.49, ease: 'sine.inOut' }, 0);
    fly(s, m.carrier, { from: s.p(-1.8, 0.54, -0.9), to: s.p(-0.96, -0.29, 0.33), dur: 0.68, arc: 0.05, ease: 'power2.out' });
    flakes(s, m.carrier.position, { spread: 0.58, count: 18, color: '#D5D4C9', shape: 'square', gravity: 1.7, size: [0.02, 0.04] });
    s.drop(m.carrier, 0.66, 0.26);
  },

  spy: (s) => {
    // A red butterfly knife folds open as the blue disguise vanishes.
    const m = miniature(s, s.p(-0.92, 0, 0.14));
    const handle = m.box('#86221D', [0, -0.21, 0], [0.095, 0.46, 0.08]);
    m.box('*#C2BDAD', [0, -0.2, 0.05], [0.025, 0.37, 0.016]);
    m.rod('*#E2BD81', [0, 0, -0.05], [0, 0, 0.06], 0.052);
    const hinge = new THREE.Group();
    m.pivot.add(hinge);
    m.cut('*#DAE6F1', [0, 0.26, 0], [[-0.058, 0], [0.058, 0], [0.058, 0.33], [-0.058, 0.52]]);
    m.box('#411517', [0, 0.21, -0.066], [0.085, 0.46, 0.05], hinge);
    m.pivot.rotation.z = -1.6;
    m.show();
    s.tl.to(hinge.rotation, { z: Math.PI + 0.22, duration: 0.24, ease: 'power2.inOut' }, 0.01);
    s.tl.to(m.pivot.rotation, { z: 0.42, duration: 0.25, ease: 'back.out(1.5)' }, 0);
    s.at(0.22, () => {
      glint(s, s.p(-1.13, 0.46, 0.18)); s.fx.sfx('ui_click', { volume: 0.55 });
      smoke(s, handle.getWorldPosition(new THREE.Vector3()), { count: 4, size: [0.09, 0.18] });
    });
  },

  'ellie-williams': (s) => {
    const m = miniature(s, s.p(s.fx.camera.aspect < 0.8 ? 0.932 : 1.064, -0.023, 0.14));
    const body = new THREE.Shape();
    body.moveTo(0, 0.077);
    body.bezierCurveTo(0.232, 0.077, 0.271, -0.068, 0.209, -0.189);
    body.bezierCurveTo(0.162, -0.28, 0.308, -0.299, 0.308, -0.414);
    body.bezierCurveTo(0.308, -0.564, 0.179, -0.623, 0, -0.623);
    body.bezierCurveTo(-0.179, -0.623, -0.308, -0.564, -0.308, -0.414);
    body.bezierCurveTo(-0.308, -0.299, -0.162, -0.28, -0.209, -0.189);
    body.bezierCurveTo(-0.271, -0.068, -0.232, 0.077, 0, 0.077);
    const edge = (depth: number) => new THREE.ExtrudeGeometry(body, { curveSegments: 7, depth, bevelEnabled: false });
    m.part(edge(0.131), '#45221D', [0, 0, -0.068]);
    const hole = new THREE.Path();
    hole.absarc(0, -0.185, 0.079, 0, 2 * Math.PI, false);
    body.holes.push(hole);
    m.part(edge(0.012), '#F8DE9B', [0, 0, 0.063]);
    const top = m.part(edge(0.006), '#BD743F', [0, -0.004, 0.075]);
    top.scale.set(0.973, 0.98, 1);
    m.rod('#170D12', [0, -0.185, 0.066], [0, -0.185, 0.069], 0.081);
    m.ring('#5F3322', [0, -0.185, 0.083], 0.095, 0.012);
    m.ring('#FFE7A6', [0, -0.185, 0.091], 0.095, 0.006);
    m.cut('#522425', [0.129, -0.245, 0.086],
      [[-0.045, -0.09], [0.079, -0.068], [0.023, -0.008], [0.006, 0.099], [-0.031, 0.063], [-0.008, -0.011]], 0.004);
    const bridge = -0.412, nut = 0.491;
    m.box('#422425', [0, bridge - 0.013, 0.093], [0.24, 0.055, 0.022]);
    m.box('#FFE2AB', [0, bridge, 0.112], [0.137, 0.009, 0.016]);
    m.box('#6E352A', [0, 0.26, 0.034], [0.115, 0.47, 0.096]);
    m.box('#372120', [0, 0.21, 0.088], [0.121, 0.569, 0.031]);
    m.cut('#6D3325', [0, 0.601, 0.06],
      [[-0.056, -0.11], [-0.089, 0.082], [-0.052, 0.111], [0.052, 0.111], [0.089, 0.082], [0.056, -0.11]], 0.063);
    m.box('#FFE9C0', [0, nut, 0.108], [0.119, 0.013, 0.019]);
    for (let i = 1; i <= 17; i++) {
      const y = bridge + (nut - bridge) * 2 ** (-i / 12);
      m.box('*#C59963', [0, y, 0.106], [0.121, 0.006, 0.005]);
      if ([3, 5, 7, 9, 15].includes(i)) m.ball('#F0CF82', [0, y + 0.014, 0.107], [0.006, 0.008, 0.003]);
    }
    // A pearly moth at the octave.
    for (const sign of [-1, 1]) {
      m.ball('#FEE6AC', [sign * 0.021, 0.06, 0.107], [0.021, 0.009, 0.005]).rotation.z = sign * 0.45;
      m.ball('#DDA96C', [sign * 0.014, 0.045, 0.107], [0.014, 0.006, 0.005]).rotation.z = -sign * 0.41;
    }
    const division = 18, vertices = (division + 1) * 2;
    const wires = new THREE.BufferGeometry();
    const positions = new THREE.BufferAttribute(new Float32Array(STRUM.length * vertices * 3), 3).setUsage(THREE.DynamicDrawUsage);
    const triangles: number[] = [];
    for (let i = 0; i < STRUM.length; i++) {
      const side = i < 3 ? -1 : 1, y = 0.534 + Math.min(i, 5 - i) * 0.064;
      const pin = (i - 2.5) * 0.02;
      m.ball('#F6DEA0', [pin, bridge - 0.027, 0.109], [0.007, 0.007, 0.005]);
      m.rod('*#C79A62', [side * 0.049, y, 0.068], [side * 0.113, y, 0.068], 0.006);
      m.ball('*#F7D69A', [side * 0.115, y, 0.068], [0.012, 0.022, 0.012]);
      m.rod('*#F1C583', [side * 0.05, y, 0.094], [side * 0.05, y, 0.114], 0.012);
      m.rod('*#ECD6B8', [pin * 0.84, nut, 0.119], [side * 0.05, y, 0.112], 0.0026);
      for (let j = 0; j < division; j++) {
        const k = i * vertices + j * 2;
        triangles.push(k, k + 1, k + 2, k + 2, k + 1, k + 3);
      }
    }
    wires.setAttribute('position', positions);
    wires.setIndex(triangles);
    const play = instrument(s.ctx, 'guitar');
    const pick = { time: 0 };
    const ring = () => {
      for (let i = 0; i < STRUM.length; i++) {
        const [at, hz] = STRUM[i]!;
        const t = pick.time - at;
        // Slow the oscillation for the eye. Both ends stay fixed and the two
        // fretted strings stop at the second fret when sounding E minor.
        const length = i === 1 || i === 2 ? 2 ** (-2 / 12) : 1;
        const delta = t <= 0 ? 0 : 0.008 * Math.exp(-t * 6) * Math.sin(t * (38 + hz * 0.17));
        for (let j = 0; j <= division; j++) {
          const u = j / division, k = i * vertices + j * 2;
          const x = (i - 2.5) * (0.02 - 0.0032 * u) + delta * Math.sin(Math.PI * Math.min(1, u / length));
          const y = bridge + (nut - bridge) * u;
          positions.setXYZ(k, x - 0.003, y, 0.121);
          positions.setXYZ(k + 1, x + 0.003, y, 0.121);
        }
      }
      positions.needsUpdate = true;
    };
    ring();
    wires.computeVertexNormals();
    m.part(wires, '*#FCE2B0', [0, 0, 0]);
    m.pivot.rotation.set(0.07, -0.71, -0.83);
    m.show(0, 0.74, 0.19);
    s.tl.to(m.pivot.rotation, { z: -0.31, y: -0.16, duration: 0.47, ease: 'sine.out' }, 0);
    s.at(0.14, () => play(0, 0.76, 0.31));
    s.tl.to(pick, { time: 0.62, duration: 0.62, ease: 'none', onUpdate: ring }, 0.14);
    s.at(0.3, () => motes(s, m.carrier.position, { color: '#FFD198', count: 11 }));
  },

  'vedova-nera': (s) => {
    // Two charged Bite cuffs close around the hourglass.
    for (const sign of [-1, 1]) {
      const m = miniature(s, s.p(sign * 0.88, 0.03, 0.06));
      m.ring('*#222C39', [0, 0, 0], 0.247, 0.046);
      for (let i = 0; i < 10; i++) {
        const a = i * Math.PI / 5, x = 0.25 * Math.cos(a), y = 0.25 * Math.sin(a);
        m.rod('*#DBA84A', [x, y, -0.15], [x, y, 0.12], 0.056);
        m.rod('+#82CEFF', [x, y, 0.121], [x, y, 0.13], 0.025);
      }
      m.show(0.04, 0.64);
      s.tl.to(m.pivot.rotation, { y: -sign * 0.9, z: sign * 2.5, duration: 0.4, ease: 'power2.out' }, 0);
      s.at(0.32, () => s.fx.bolt(s.p(sign * 0.79, 0.23), s.p(sign * 0.79, -0.2), { color: '#8EE6FF', width: 0.015, branches: 1 }));
    }
  },

  'abe-sapien': (s) => {
    // Four volumes fanned open at different angles under water.
    for (let i = 0; i < 4; i++) {
      const sign = i % 2 ? 1 : -1;
      const m = miniature(s, s.p(sign * (i < 2 ? s.fit(1.13, 0.968) : 0.84), i < 2 ? 0.27 : -0.34, 0.05));
      for (const side of [-1, 1]) {
        m.box(i < 2 ? '#744134' : '#305052', [0.123 * side, 0, -0.04], [0.25, 0.34, 0.056]).rotation.y = -side * 0.26;
        m.box('#E2C79A', [0.115 * side, 0, 0], [0.218, 0.292, 0.049]).rotation.y = -side * 0.26;
        for (let k = -1; k < 2; k++) m.box('#8B775A', [0.11 * side, k * 0.054, 0.03], [0.15, 0.012, 0.006]).rotation.y = -side * 0.26;
      }
      m.show(i * 0.054, 0.72);
      s.tl.to(m.pivot.rotation, { z: sign * 0.25, x: -0.5, duration: 0.62 }, 0);
    }
  },

  'freccia-verde': (s) => {
    const m = miniature(s, s.p(0, 0));
    m.rod('#417130', [0, 0, 0], [0.76, 0, 0], 0.019);
    m.cut('#60DA63', [0.72, 0, 0], [[-0.1, -0.11], [0, 0], [-0.1, 0.11], [0.12, 0.078], [0.12, -0.078]]);
    m.ball('#DE2F26', [-0.15, 0, 0], [0.218, 0.164, 0.13]);
    m.ball('#CB281E', [-0.063, -0.106, 0.06], [0.09, 0.094, 0.09]);
    m.rod('#F0ECD9', [0, 0, 0], [0.1, 0, 0], 0.115);
    const hit = s.fit(-1.36, -0.913);
    const glove = new THREE.Vector3(-0.31, 0, 0);
    fly(s, m.carrier, { from: s.p(0.24, -0.55, -0.26), to: s.p(hit, -0.31, 0.25), dur: 0.23, ease: 'power2.in',
      onArrive: () => { sparks(s, m.pivot.localToWorld(glove), { color: '#FCD558', count: 14 }); s.fx.sfx('clash_hit', { volume: 0.4, rate: 1.25 }); } });
    s.tl.to(m.pivot.scale, { x: 0.77, y: 1.21, z: 1.21, duration: 0.038, yoyo: true, repeat: 1, ease: 'power1.out' }, 0.23);
    s.tl.to(m.pivot.rotation, { z: 0.36, duration: 0.24, ease: 'back.out(3)' }, 0.23);
    s.drop(m.carrier, 0.59);
  },

  'johnny-cage': (s) => {
    const m = miniature(s, s.p(0, 0));
    for (const sign of [-1, 1]) {
      const x = 0.235 * sign;
      const lens: [number, number][] = [[-0.21, 0.14], [0.21, 0.14], [0.18, -0.07], [0.1, -0.14], [-0.12, -0.14], [-0.19, -0.055]];
      m.cut('*#DEA845', [x, 0, 0], lens);
      m.cut('#121528', [x, 0, 0.026], lens).scale.set(0.9, 0.85, 0.9);
      m.rod('+#B6FDFA', [x - 0.13, 0.02, 0.05], [x - 0.03, 0.096, 0.05], 0.009);
      m.rod('*#D6A340', [sign * 0.433, 0.08, 0], [sign * 0.38, 0.07, -0.29], 0.023);
    }
    m.box('*#EDC869', [0, 0.044, 0], [0.12, 0.042, 0.04]);
    fly(s, m.carrier, { from: s.p(1.6, -0.25), to: s.p(s.fit(0.88, 0.79), 0.624, 0.25), dur: 0.42, arc: 0.33, spin: [0, 0, s.ctx.sm.rig.calm ? 0.388 : 15.4] });
    s.at(0.43, () => glint(s, s.p(1.16, 0.75, 0.31), { size: 0.41 }));
    s.drop(m.carrier, 0.72);
  },

  'luke-triton': (s) => {
    const m = miniature(s, s.p(0.99, 0.27, 0.2));
    m.rod('*#DA8420', [0, 0, -0.05], [0, 0, 0.05], 0.34);
    m.ring('*#FFE697', [0, 0, 0.05], 0.29, 0.023);
    m.print((c, w, h) => text(c, '10', { x: w / 2, y: h / 2, font: 'serif', size: 180, fill: '#FFF6AC', stroke: '#834A16' }), [0, 0, 0.052], 0.54, 0.54);
    m.show(0.04);
    m.pivot.rotation.y = -4.85;
    s.tl.to(m.pivot.rotation, { y: 0.13, z: 0.12, duration: 0.42, ease: 'power2.out' }, 0.03);
    s.at(0.36, () => { glint(s, s.p(1.13, 0.54, 0.25)); s.fx.sfx('mythic_coin', { rate: 1.53, volume: 0.36 }); });
  },

  'ichiban-kasuga': (s) => {
    const m = miniature(s, s.p(-1, -0.06, 0.18));
    m.rod('*#F0AB33', [0, -0.68, 0], [0, 0.61, 0], 0.041, 0.093);
    m.rod('#9B1C1D', [0, -0.66, 0], [0, -0.29, 0], 0.054);
    m.rod('*#E6B45E', [0, -0.7, 0], [0, -0.66, 0], 0.076);
    for (let i = 0; i < 5; i++) m.ring('*#C6DAE4', [0, 0.13 + i * 0.1, 0], 0.093, 0.015).rotation.x = 1.34;
    m.pivot.rotation.z = 1.73;
    m.show();
    s.tl.to(m.pivot.rotation, { z: 0.33, duration: 0.26, ease: 'back.out(1.6)' }, 0);
    s.at(0.19, () => s.fx.bolt(s.p(-1.3, 0.51), s.p(-0.88, -0.39), { color: '#FFD178', width: 0.019, duration: 0.33 }));
  },

  'jake-il-cane': (s) => {
    // The top pancake flips into the syrup.
    const m = miniature(s, s.p(s.fit(1.05, 0.896), -0.36, 0.23));
    m.carrier.scale.setScalar(s.fit(1, 0.898));
    m.pivot.rotation.x = 0.39;
    m.rod('#E9F1FA', [0, -0.19, 0], [0, -0.15, 0], 0.33, 0.43);
    for (let i = 0; i < 4; i++) {
      const y = -0.15 + i * 0.076;
      const cake = m.rod(i % 2 ? '#DEA44C' : '#F6C569', [0, y, 0], [0, y + 0.071, 0], i % 2 ? 0.3 : 0.315);
      if (i === 3) {
        s.tl.fromTo(cake.position, { y: 0.82 }, { y: cake.position.y, duration: 0.36, ease: 'power2.in' }, 0.03);
        s.tl.to(cake.rotation, { x: Math.PI, duration: 0.36 }, 0.03);
      }
    }
    for (const x of [-0.12, 0.12]) {
      const bacon = m.box('#B03024', [x, 0.173, 0], [0.105, 0.041, 0.47]);
      bacon.rotation.y = 0.27;
      s.tl.set(bacon, { visible: false }, 0).set(bacon, { visible: true }, 0.4);
    }
    m.show(0, 0.76);
    s.at(0.4, () => s.fx.sfx('card_place', { volume: 0.32, rate: 1.65 }));
  },

  'dipper-pines': (s) => {
    const m = miniature(s, s.p(1.03, -0.13, 0.2));
    m.box('#E4C392', [0, 0, 0], [0.51, 0.78, 0.12]);
    for (const z of [-0.07, 0.07]) m.box('#892E2C', [0, 0, z], [0.55, 0.82, 0.028]);
    m.box('#63221D', [-0.27, 0, 0], [0.068, 0.82, 0.172]);
    for (const y of [-0.32, 0.32]) m.box('*#B9813C', [-0.27, y, 0], [0.08, 0.045, 0.18]);
    m.print((c, w, h) => {
      c.fillStyle = '#FBD268';
      c.beginPath(); c.ellipse(129, 175, 72, 81, 0, 0, Math.PI * 2); c.fill();
      c.lineWidth = 19; c.strokeStyle = '#FBD268';
      for (let i = 0; i < 6; i++) {
        const a = i * 0.49 - 1.225;
        c.beginPath(); c.moveTo(129 + 45 * Math.sin(a), 149 - 45 * Math.cos(a));
        c.lineTo(129 + 110 * Math.sin(a), 149 - 128 * Math.cos(a)); c.stroke();
      }
      text(c, '3', { font: 'serif', size: 127, x: w / 2, y: h * 0.6, fill: '#62222B' });
    }, [0, 0, 0.088], 0.49, 0.55);
    m.show();
    m.pivot.rotation.y = -1.32;
    s.tl.to(m.pivot.rotation, { y: -0.22, z: -0.18, duration: 0.44 }, 0.01);
    glint(s, s.p(-1.38, 0.75), { color: '#CBEAFF' });
  },

  'daffy-duck': (s) => {
    const m = miniature(s, s.p(0, 0));
    m.ball('#FC8317', [0, 0, 0], [0.41, 0.14, 0.22]);
    m.ball('#FFB42D', [-0.23, -0.043, 0], [0.24, 0.105, 0.23]);
    m.rod('#9E3911', [-0.4, -0.07, 0.22], [0.22, -0.04, 0.19], 0.012);
    m.ball('#641E0A', [-0.02, 0.079, 0.17], [0.054, 0.02, 0.02]);
    fly(s, m.carrier, { from: s.p(-0.47, 0.24, 0.07), to: s.p(1.1, -0.28, 0.2), dur: 0.39, arc: 0.64, spin: [0, 0, -17.3] });
    s.drop(m.carrier, 0.63);
  },

  ciuchino: (s) => {
    // Two ears poke up independently and start flapping.
    for (const side of [-1, 1]) {
      const m = miniature(s, s.p(0.31 * side, 0.71, -0.09));
      m.ball('#99928B', [0, 0.28, 0], [0.135, 0.37, 0.094]);
      m.ball('#F6C0AB', [0, 0.33, 0.052], [0.082, 0.251, 0.052]);
      m.show(side > 0 ? 0.09 : 0, 0.78);
      m.pivot.rotation.z = -side * 0.61;
      s.tl.to(m.pivot.rotation, { z: -side * 0.19, duration: 0.117, repeat: 3, yoyo: true }, side > 0 ? 0.19 : 0.15);
    }
  },

  'patrick-stella': (s) => {
    // A very small mayonnaise jar, complete with the musical note.
    const m = miniature(s, s.p(-1.02, -0.26, 0.13));
    m.rod('#FFF3CF', [0, -0.28, 0], [0, 0.24, 0], 0.224);
    m.rod('#FFF3CF', [0, 0.23, 0], [0, 0.31, 0], 0.225, 0.18);
    m.rod('#4761BC', [0, 0.3, 0], [0, 0.39, 0], 0.206);
    m.print((c, w, h) => {
      c.fillStyle = '#38648C'; c.fillRect(0, 0, w, h);
      text(c, 'MAYO', { size: 79, x: w / 2, y: h / 2, maxWidth: w * 0.92, fill: '#FFE7A0' });
    }, [0, -0.04, 0.223], 0.39, 0.18);
    m.show();
    s.tl.to(m.pivot.rotation, { z: 0.22, repeat: 1, yoyo: true, duration: 0.22 }, 0.14);
    m.ball('+#FF8FBB', [0.26, 0.59, 0], [0.073, 0.05, 0.03]);
    m.rod('+#FF8FBB', [0.32, 0.59, 0], [0.32, 0.81, 0], 0.013);
  },

  'bart-simpson': (s) => {
    const m = miniature(s, s.p(0, 0));
    m.box('#66C364', [0, 0, 0], [0.89, 0.065, 0.28]);
    for (const side of [-1, 1]) {
      m.box('#66C364', [side * 0.51, 0.036, 0], [0.16, 0.064, 0.28]).rotation.z = side * 0.41;
      m.rod('*#8E827E', [side * 0.32, -0.094, -0.158], [side * 0.32, -0.094, 0.158], 0.023);
      for (const z of [-0.141, 0.141]) m.rod('#E8491B', [side * 0.32, -0.094, z - 0.043], [side * 0.32, -0.094, z + 0.043], 0.089);
    }
    fly(s, m.carrier, { from: s.p(-1.64, -0.82, 0.22), to: s.p(s.fit(1.08, 0.827), -0.88, 0.32), arc: 0.41, dur: 0.31, ease: 'none', spin: [Math.PI * 2 / 0.31, 0, 0] });
    s.at(0.31, () => s.fx.sfx('card_place', { volume: 0.4, rate: 1.4 }));
    s.drop(m.carrier, 0.62);
  },
};

export default cult;
