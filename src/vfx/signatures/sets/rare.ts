import * as THREE from 'three/webgpu';
import {
  type SignatureSet, embers, fly, glint, glowMat, motes, popIn, solidMat, sparks, starShape, text,
} from '../kit';
import { miniature, strand, type XYZ } from './miniature';

const rare: SignatureSet = {
  'ada-wong': (s) => {
    // The grappling line hauls a sealed viral sample out of the shot.
    const x = s.fit(0.94, 0.874);
    const m = miniature(s, s.p(x, -0.26, 0.19));
    m.rod('#26876D', [0, -0.22, 0], [0, 0.21, 0], 0.099);
    m.rod('+#48B497', [-0.041, -0.19, 0.093], [-0.041, 0.19, 0.093], 0.012);
    for (let j = 0; j < 5; j++) m.box('#C6EBDD', [0.049, j * 0.062 - 0.126, 0.091], [j % 2 ? 0.032 : 0.053, 0.009, 0.01]);
    for (const sign of [-1, 1]) {
      m.rod('*#B4C7C7', [0, sign * 0.2, 0], [0, sign * 0.29, 0], 0.132);
      m.rod('*#B4C7C7', [sign * 0.113, -0.2, 0], [sign * 0.113, 0.2, 0], 0.014);
      m.ring('#232F36', [0, sign * 0.232, 0], 0.13, 0.009).rotation.x = Math.PI / 2;
      m.ring('#E02541', [0, sign * 0.264, 0], 0.13, 0.008).rotation.x = Math.PI / 2;
    }
    // The sample swirls when the hook pulls taut.
    for (let i = 0; i < 6; i++) {
      const b = m.ball('+#71EBCC', [0.075 * Math.sin(i * 2), -0.12 + (i % 3) * 0.081, 0.092],
        [0.007 + 0.0014 * i, 0.012, 0.009]);
      s.tl.to(b.position, { x: 0.07 * Math.cos(i * 2), y: 0.18 - i * 0.019, duration: 0.38, ease: 'sine.inOut' }, 0.043 * i);
    }
    m.ring('*#C6DAE4', [0, 0.35, 0], 0.062, 0.015);
    const hook = new THREE.Group();
    m.pivot.add(hook);
    hook.visible = false;
    s.at(0.152, () => { hook.visible = true; });
    hook.position.y = 3.95;
    m.rod('*#DDDDE1', [0, 0.07, 0], [0, 4, 0], 0.009, 0.009, hook);
    m.rod('*#636570', [0, 0.095, 0], [0, 0, 0], 0.027, 0.064, hook);
    m.ring('#FF353F', [0, 0.035, 0], 0.052, 0.01, hook).rotation.x = Math.PI / 2;
    for (const side of [-1, 1]) {
      const jaw = new THREE.Group();
      hook.add(jaw);
      jaw.position.set(side * 0.036, 0, side * 0.026);
      jaw.rotation.z = side * 0.923;
      m.rod('*#BEC4CA', [0, 0, 0], [side * 0.061, -0.084, 0], 0.023, 0.014, jaw);
      m.rod('*#C7D7E2', [side * 0.061, -0.084, 0], [-side * 0.04, -0.107, 0], 0.016, 0.005, jaw);
      s.tl.to(jaw.rotation, { z: 0, duration: 0.049, ease: 'power2.in' }, 0.231);
    }
    const tilt = s.fit(0.19, 0.127);
    m.pivot.rotation.z = -tilt;
    m.show(0, 0.67);
    s.tl.to(hook.position, { y: 0.466, duration: 0.102, ease: 'power1.in' }, 0.153);
    s.at(0.28, () => {
      glint(s, hook.localToWorld(new THREE.Vector3(0, -0.095, 0.04)));
      s.fx.sfx('ui_click', { rate: 1.65, volume: 0.5 });
    });
    const target = s.p(x + Math.tan(tilt) * 4.26, 4, 0.19);
    s.tl.to(m.carrier.position, { x: target.x, y: target.y, z: target.z, ease: 'power3.in', duration: 0.32 }, 0.36);
  },

  legolas: (s) => {
    const shield = miniature(s, s.p(s.fit(-0.926, -0.871), -0.54, 0.11));
    shield.carrier.scale.setScalar(s.fit(1.048, 0.84));
    shield.rod('#584833', [0, 0, -0.06], [0, 0, 0.03], 0.44);
    shield.ring('*#DFC698', [0, 0, 0.04], 0.42, 0.024);
    shield.ball('*#B8B8A7', [0, 0, 0.04], [0.12, 0.12, 0.08]);
    shield.ring('*#B9883D', [0, 0, 0.052], 0.119, 0.012);
    for (let k = -3; k <= 3; k++) {
      const x = k * 0.105;
      const y = Math.sqrt(0.4 ** 2 - x * x);
      shield.rod('#35251F', [x, -y, 0.031], [x, y, 0.031], 0.006);
    }
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      shield.rod('*#938161', [0, 0, 0.04], [0.407 * Math.cos(a), 0.407 * Math.sin(a), 0.04], 0.013);
      shield.ball('*#EFD394', [0.37 * Math.cos(a), 0.37 * Math.sin(a), 0.053], [0.025, 0.025, 0.017]);
    }
    shield.pivot.rotation.x = -1;
    shield.show(0, 0.72);
    s.tl.to(shield.pivot.rotation, { x: -0.38, z: 1.93, y: 0.25, duration: 0.57 }, 0.04);
    // Load the fan of three at one nocking point. The recurved tips flex
    // with the draw, then the string vibrates after the last shaft clears it.
    const bow = miniature(s, s.p(s.fit(0.98, 0.923), 0.039, 0.169));
    const wood = solidMat(s, '#865330', { metal: 0.14, emissive: '#6E4019' });
    const silk = solidMat(s, '#FFDD9C', { metal: 0.22, emissive: '#B38F63' });
    const arms = strand(s, bow.pivot, wood, 36);
    const string = strand(s, bow.pivot, silk, 16);
    const tips = [-1, 1].map(side => bow.rod('*#F5D284', [0, 0, 0], [0.043, 0.098 * side, 0], 0.021, 0.004));
    bow.rod('#243B23', [0, -0.124, 0], [0, 0.124, 0], 0.039);
    for (const sign of [-1, 1]) {
      bow.rod('*#E9BD68', [0, sign * 0.106, 0], [0, sign * 0.172, 0], 0.042, 0.028);
      bow.cut('#89B253', [-0.036, sign * 0.22, 0], [[-0.07, 0.01], [0.02, 0.035], [0.078, 0], [0.02, -0.031]]).rotation.z = -sign * 0.86;
    }
    const arrows = [-0.24, 0.051, 0.363].map((angle, i) => {
      const a = new THREE.Group();
      bow.pivot.add(a);
      a.rotation.z = angle;
      bow.rod('#DBAE63', [0, 0, 0], [0.699, 0, 0], 0.014, 0.012, a);
      bow.rod('*#DCE5F2', [0.676, 0, 0], [0.82, 0, 0], 0.048, 0.001, a);
      bow.cut('#86AA45', [0.105, 0, 0], [[-0.1, 0.06], [0.04, 0.06], [0.1, 0], [0.04, -0.06], [-0.1, -0.06], [-0.08, 0]], 0.012, a);
      const t = 0.28 + i * 0.056;
      let stop: ((fade?: number) => void) | undefined;
      s.at(t, () => { stop = s.fx.trail(a, { width: 0.021, color: '#FBEDAE', intensity: 1.5 }); });
      s.at(t + 0.22, () => stop?.(0.094));
      return { a, t, angle };
    });
    const state = { t: 0 };
    const draw = () => {
      const t = state.t;
      const pull = THREE.MathUtils.smoothstep(t, 0.057, 0.26) - 0.42 * THREE.MathUtils.smoothstep(t, 0.28, 0.392)
        - 0.58 * THREE.MathUtils.smoothstep(t, 0.392, 0.435);
      const dt = Math.max(0, t - 0.434);
      const nock = -0.205 - 0.239 * pull + 0.067 * Math.sin(107 * dt) * Math.exp(-14 * dt);
      for (let i = 0; i <= 36; i++) {
        const f = (i - 18) / 18;
        const x = -(0.21 + 0.109 * pull) * f * f + 0.074 * Math.pow(f, 12);
        arms.pts[i]!.set(x, (0.734 - 0.045 * pull) * f, 0);
      }
      for (let i = 0; i < 2; i++) {
        const tip = arms.pts[36 * i]!;
        tips[i]!.position.copy(tip);
        for (let j = 0; j <= 8; j++) string.pts[8 + (2 * i - 1) * j]!.set(nock, 0, 0).lerp(tip, j / 8);
      }
      arms.bend(0.021);
      string.bend(0.006);
      for (const { a, t: fire, angle } of arrows) {
        const d = Math.max(t - fire, 0) * 9.17;
        a.position.set(nock + Math.cos(angle) * d, Math.sin(angle) * d, 0.035);
        a.visible = t < fire + 0.288;
      }
    };
    draw();
    popIn(s, bow.pivot, 0, 0.155, 1, 'power2.out');
    s.tl.to(state, { t: 0.792, duration: 0.792, ease: 'none', onUpdate: draw }, 0);
    s.drop(bow.carrier, 0.677, 0.167);
    s.at(0.29, () => s.fx.sfx('card_whoosh', { rate: 1.68, volume: 0.41 }));
  },

  robin: (s) => {
    const m = miniature(s, s.p(s.fit(-1.04, -0.858), 0.04, 0.17));
    m.rod('#202633', [0, -0.204, 0], [0, 0.204, 0], 0.051);
    for (let i = -3; i <= 3; i++) m.ring('#445561', [0, i * 0.046, 0], 0.05, 0.008).rotation.x = 1.392;
    for (const sign of [-1, 1]) {
      m.rod('*#DBAE4F', [0, 0.172 * sign, 0], [0, 0.222 * sign, 0], 0.062);
      const shaft = new THREE.Group();
      m.pivot.add(shaft);
      shaft.position.y = sign * 0.193;
      m.rod('*#B5C9CE', [0, 0, 0], [0, sign * 0.6, 0], 0.032, 0.026, shaft);
      m.rod('#284536', [0, 0.329 * sign, 0], [0, 0.362 * sign, 0], 0.036, 0.034, shaft);
      const tip = m.rod('*#F3CC56', [0, sign * 0.508, 0], [0, sign * 0.651, 0], 0.047, 0.047, shaft);
      m.ring('+#BCFE4E', [0, sign * 0.556, 0], 0.046, 0.008, shaft).rotation.x = Math.PI / 2;
      shaft.scale.y = 0.056;
      s.tl.to(shaft.scale, { y: 1, duration: 0.161, ease: 'back.out(1.62)' }, 0.035);
      const stop = s.fx.trail(tip, { color: sign > 0 ? '#6DE666' : '#FFD765', width: 0.05, length: 10, intensity: 1.64 });
      s.at(0.52, () => stop(0.14));
      if (sign < 0) s.at(0.47, () => sparks(s, tip.getWorldPosition(new THREE.Vector3()), { color: '#FFE267', count: 15 }));
    }
    m.pivot.rotation.y = s.fit(-0.15, -1.094);
    m.show(0, 0.78, 0.109);
    const turn = s.ctx.sm.rig.calm ? -0.25 : 3.75;
    s.tl.to(m.pivot.rotation, { z: Math.PI * turn, y: s.fit(0.37, -0.967), ease: 'power1.inOut', duration: 0.49 }, 0.01);
    s.tl.to(m.pivot.rotation, { z: Math.PI * (turn + 0.169), duration: 0.236, ease: 'back.out(1.36)' }, 0.5);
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
    const core = miniature(s, s.p(s.fit(0.97, 0.899), -0.404, 0.05));
    core.ball('*#D30C17', [0, 0, 0], [0.21, 0.21, 0.21]);
    core.ring('*#314557', [0, 0, -0.047], 0.277, 0.027);
    core.ring('+#FF6537', [0, 0, 0], 0.23, 0.012);
    // Radial locks engage the red core. Alternate the small pilot lamps
    // around the collar on the way in, light all of them at the click.
    const clamps = new THREE.Group();
    core.pivot.add(clamps);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI / 4;
      const k = new THREE.Group();
      clamps.add(k);
      k.rotation.z = a;
      k.position.set(-Math.sin(a), Math.cos(a), 0).multiplyScalar(0.119);
      core.box(i % 2 ? '#3A515E' : '#ECE4D3', [0, 0.255, 0.021], [0.113, 0.133, 0.074], k);
      core.rod('*#78818D', [0, 0.191, 0.035], [0, 0.225, 0.035], 0.038, 0.044, k);
      const light = core.box(i % 2 ? '+#9CE3FF' : '+#FF7F25', [0, 0.288, 0.066], [0.077, 0.018, 0.012], k);
      popIn(s, light, 0.226 + i * 0.019, 0.041);
      s.tl.to(k.position, { x: 0, y: 0, ease: 'power2.in', duration: 0.141 - i * 0.01 }, 0.249 + i * 0.01);
    }
    clamps.rotation.z = -0.87;
    s.tl.to(clamps.rotation, { z: Math.PI / 8, duration: 0.21, ease: 'power1.inOut' }, 0.184);
    core.print((c, w, h) => text(c, '00', { font: 'mono', size: 148, x: w / 2, y: h / 2, fill: '#FFDFB1' }),
      [0, -0.004, 0.213], 0.246, 0.166);
    core.show(0.181, 0.75, 0.164);
    s.at(0.39, () => glint(s, s.p(0.89, -0.37, 0.24), { color: '#FF948F' }));
  },

  merlin: (s) => {
    // An endless revolution of nested brass armillae around the Morning Star.
    const m = miniature(s, s.p(s.fit(-1.09, -0.884), -0.06, 0.2));
    m.carrier.scale.setScalar(s.fit(1, 0.819));
    m.rod('*#AD7328', [0, -0.526, 0], [0, 0.526, 0], 0.012);
    for (const k of [-1, 1]) {
      m.rod('*#F3CC59', [0, k * 0.435, 0], [0, k * 0.474, 0], 0.045, 0.035);
      m.part(new THREE.OctahedronGeometry(0.049), '*#EFC658', [0, k * 0.522, 0]).scale.y = 1.49;
    }
    const focus = m.part(new THREE.IcosahedronGeometry(0.223, 1), '*#672CA8', [0, 0, 0]);
    const pulse = glowMat(s, '#B26BF1', { intensity: 1.2, opacity: 0.46, fresnel: true });
    m.part(new THREE.IcosahedronGeometry(0.23, 1), pulse.material, [0, 0, 0]);
    s.tl.to(focus.rotation, { y: 2.273, duration: 0.9, ease: 'none' }, 0);
    s.tl.to(pulse.intensity, { value: 4.1, duration: 0.145, yoyo: true, repeat: 1 }, 0.191);
    m.pivot.rotation.set(0.13, -0.17, 0.57);
    s.tl.to(m.pivot.rotation, { z: -0.421, x: 0.28, duration: 0.821, ease: 'sine.inOut' }, 0.045);
    for (let i = 0; i < 3; i++) {
      const ring = m.ring('*#FBC351', [0, 0, 0], 0.3 + i * 0.071, 0.019);
      ring.rotation.y = 0.21 + i * Math.PI / 3;
      const arc = s.ctx.sm.rig.calm ? 0.724 : Math.PI * (i === 1 ? 2 : 1);
      s.tl.to(ring.rotation, { y: ring.rotation.y + (i % 2 ? arc : -arc), duration: 0.91, ease: 'sine.inOut' }, 0);
    }
    const band = m.ring('*#CC8F41', [0, 0, 0], 0.391, 0.029);
    band.rotation.set(1.014, 0.349, 0);
    for (let i = 0; i < 24; i++) {
      const a = i * Math.PI / 12;
      m.box(i % 3 ? '*#FFDB76' : '#5D331D', [0.418 * Math.cos(a), 0.418 * Math.sin(a), 0],
        [0.009, 0.013, i % 3 ? 0.024 : 0.05], band).rotation.z = a;
    }
    m.ball('+#FFCC62', [0.413, 0, 0], [0.064, 0.064, 0.064], band);
    s.tl.to(band.rotation, { z: s.ctx.sm.rig.calm ? 0.89 : 4.79, duration: 0.83, ease: 'sine.inOut' }, 0.03);
    m.show(0, 0.77);
    s.at(0.33, () => motes(s, m.carrier.position, { shape: 'star', count: 19, color: ['#FFCD55', '#DA9AFF'] }));
  },

  ranni: (s) => {
    // A cold wedding ring and the four stars of her wrists.
    const m = miniature(s, s.p(s.fit(-0.98, -0.881), 0.27, 0.24));
    m.ring('*#D6E4FC', [0, 0, 0], 0.258, 0.026);
    m.ring('*#B3C9E2', [0, 0, -0.041], 0.247, 0.016);
    // Alternating crown and pavilion facets meet at the pear-shaped girdle.
    // Facet normals are deliberately split so the highlight walks the cut.
    const jewel = new THREE.Group();
    jewel.position.set(0, 0.275, 0.019);
    m.pivot.add(jewel);
    const bezel: XYZ[] = [[0, 0.213, 0], [0.086, 0.107, 0], [0.137, 0.022, 0], [0.141, -0.053, 0],
      [0.105, -0.124, 0], [0.052, -0.161, 0], [0, -0.17, 0], [-0.052, -0.161, 0],
      [-0.105, -0.124, 0], [-0.141, -0.053, 0], [-0.137, 0.022, 0], [-0.086, 0.107, 0]];
    const faces: number[][] = [[], [], []];
    const table = ([x, y]: XYZ): XYZ => [x * 0.543, y * 0.51 - 0.014, 0.078];
    for (let i = 0; i < bezel.length; i++) {
      const p = bezel[i]!, q = bezel[(i + 1) % bezel.length]!;
      faces[i % 2]!.push(...p, ...table(p), ...q, ...p, ...q, 0, -0.015, -0.105);
      faces[(i + 1) % 2]!.push(...table(p), ...table(q), ...q);
      faces[2]!.push(...table(p), 0, -0.014, 0.078, ...table(q));
      m.rod('*#C6DAF5', p, q, 0.012, 0.012, jewel);
      if (i % 3 === 0) m.ball('*#EBF4FB', p, [0.024, 0.024, 0.033], jewel);
    }
    ['*#3878E7', '*#658EF4', '*#1D3288'].forEach((color, i) => {
      const gem = new THREE.BufferGeometry();
      gem.setAttribute('position', new THREE.Float32BufferAttribute(faces[i]!, 3));
      gem.computeVertexNormals();
      m.part(gem, color, [0, 0, 0], jewel);
    });
    m.part(new THREE.TorusGeometry(0.052, 0.007, 6, 19, Math.PI * 1.38), '+#AFEBFF',
      [0, -0.026, 0.084], jewel).rotation.z = 2.07;
    for (const sign of [-1, 1]) for (let i = 0; i < 4; i++) {
      const a = sign * (0.694 + i * 0.236);
      m.ball(i % 2 ? '*#8FBFEA' : '*#DFEDFF', [0.262 * Math.sin(a), 0.262 * Math.cos(a), 0.027], [0.026, 0.026, 0.021]);
    }
    m.pivot.rotation.y = -2.94;
    m.show(0.09, 0.83, 0.26);
    s.tl.to(m.pivot.rotation, { y: 0.51, z: 0.47, duration: 0.72, ease: 'power2.out' }, 0.12);
    for (let i = 0; i < 4; i++) {
      const star = miniature(s, s.p((i % 2 ? 1 : -1) * (i < 2 ? 0.77 : 1.03), i < 2 ? -0.38 : -0.62, 0.07));
      star.cut('+#86B7FF', [0, 0, 0], starShape(0.081, 0.028, 4));
      star.show(i * 0.08, 0.76);
      s.tl.to(star.pivot.rotation, { z: Math.PI * 0.75, duration: 0.64 }, 0.08);
    }
    s.at(0.56, () => glint(s, jewel.localToWorld(new THREE.Vector3(-0.088, 0.101, 0.031)), { color: '#A3BAFF', size: 0.38 }));
  },

  'star-lord': (s) => {
    const m = miniature(s, s.p(s.fit(1.12, 0.902), -0.06, 0.22));
    m.carrier.scale.setScalar(s.fit(1.085, 0.727));
    m.box('#242936', [0, 0, 0], [0.94, 0.6, 0.096]);
    m.box('#E1D2AE', [0, 0.046, 0.057], [0.86, 0.416, 0.019]);
    m.box('#E14D25', [0, 0.119, 0.069], [0.858, 0.031, 0.01]);
    m.print((c, w, h) => text(c, 'MIX  •  01', { font: 'mono', size: 45, x: w / 2, y: h / 2, fill: '#292335' }), [0, 0.184, 0.071], 0.66, 0.121);
    m.cut('#394254', [0, -0.224, 0.061], [[-0.306, -0.071], [-0.271, 0.065], [0.271, 0.065], [0.306, -0.071]], 0.035);
    m.box('#423230', [0, -0.041, 0.079], [0.382, 0.09, 0.009]);
    m.box('#8C9B9E', [0, -0.041, 0.086], [0.122, 0.088, 0.008]);
    for (let i = -3; i <= 3; i++) m.box('#343336', [i * 0.03, 0.026, 0.075], [0.007, i % 2 ? 0.022 : 0.041, 0.01]);
    for (const k of [-1, 1]) {
      for (const y of [-0.252, 0.254]) {
        m.rod('*#B8B8BD', [k * 0.418, y, 0.049], [k * 0.418, y, 0.074], 0.018);
        m.box('#192736', [k * 0.418, y, 0.075], [0.031, 0.006, 0.002]).rotation.z = y * 4;
      }
      const reel = m.ring('#24212C', [k * 0.236, -0.041, 0.091], 0.084, 0.019);
      m.rod('#1C1A20', [0, 0, -0.011], [0, 0, -0.001], 0.082, 0.082, reel);
      m.ring('#F2E6C7', [0, 0, 0.012], 0.068, 0.011, reel);
      for (let i = 0; i < 6; i++) {
        const a = i * Math.PI / 3;
        m.box('#F1E5C5', [0.053 * Math.cos(a), 0.053 * Math.sin(a), 0.013], [0.027, 0.021, 0.011], reel).rotation.z = a;
      }
      m.ring('#1B1E25', [k * 0.204, -0.232, 0.085], 0.028, 0.013);
      m.ring('*#A6B3B7', [k * 0.116, -0.237, 0.083], 0.018, 0.008);
      s.tl.to(reel.rotation, { z: k > 0 ? -4.11 : -5.83, duration: 0.79, ease: 'none' }, 0.192);
    }
    // The level meters pulse on the same beats as the drums.
    const meter = new THREE.BoxGeometry(0.047, 0.236, 0.012).translate(0, 0.118, 0);
    for (let i = 0; i < 11; i++) {
      const b = m.part(meter, i > 7 ? '+#FF7F4B' : i % 2 ? '+#62CAB1' : '+#58BBDA', [(i - 5) * 0.07, 0.307, -0.019]);
      b.scale.y = 0.01;
      for (const beat of [0.218, 0.462, 0.706]) {
        const height = 0.33 + 0.68 * Math.pow(Math.sin(i * 0.54 + beat * 9.5), 2);
        s.tl.to(b.scale, { y: height, duration: 0.046, ease: 'power2.out' }, beat - 0.047 + i * 0.003);
        s.tl.to(b.scale, { y: 0.032, duration: 0.167, ease: 'power1.in' }, beat + i * 0.003);
      }
    }
    m.show(0, 0.84);
    m.pivot.rotation.z = -0.21;
    s.tl.to(m.pivot.rotation, { z: 0.18, y: -0.23, duration: 0.244, yoyo: true, repeat: 2, ease: 'sine.inOut' }, 0.024);
    s.at(0.2, () => s.fx.sfx('ui_click', { rate: 0.78, volume: 0.4 }));
  },

  'torcia-umana': (s) => {
    const m = miniature(s, s.p(s.fit(1.04, 0.906), 0.14, 0.21));
    m.carrier.scale.setScalar(s.fit(1, 0.804));
    // The advancing spark draws the circle, leaving small tongues of fire
    // that stretch upward before the whole insignia flares.
    const fire = glowMat(s, '#FF7628', { intensity: 1.78 });
    const flame = strand(s, m.pivot, fire.material, 66);
    const heat = { t: 0 };
    const head = m.ball('+#FFDA67', [0, 0, 0], [0.061, 0.072, 0.04]);
    const burn = () => {
      for (let i = 0; i <= 66; i++) {
        const a = (Math.min(i / 66, heat.t) * 2 - 0.5) * Math.PI;
        flame.pts[i]!.set(0.44 * Math.cos(a), 0.44 * Math.sin(a), 0);
      }
      flame.bend(0.031);
      head.position.copy(flame.pts[66]!);
    };
    burn();
    s.tl.to(heat, { t: 1, duration: 0.306, ease: 'none', onUpdate: burn }, 0.019);
    s.tl.to(head.scale, { x: 0.024, y: 0.025, z: 0.022, duration: 0.088 }, 0.324);
    const inner = m.ring('+#FFDC52', [0, 0, 0], 0.411, 0.009);
    popIn(s, inner, 0.228, 0.113, 1, 'power1.out');
    const tongue = new THREE.ConeGeometry(0.029, 0.161, 5).translate(0, 0.077, 0);
    for (let i = 0; i < 19; i++) {
      const a = Math.PI * (i * 2 / 19 - 0.5);
      const f = m.part(tongue,
        i % 3 ? '+#F57226' : '+#FFAF20', [0.442 * Math.cos(a), 0.438 * Math.sin(a), 0]);
      f.rotation.z = -(0.44 * Math.cos(a) + 0.204);
      const at = i * 0.0161 + 0.026;
      popIn(s, f, at, 0.068, 0.62, 'sine.out');
      s.tl.to(f.scale, { y: 0.91 + 0.45 * Math.sin(a * 7.3), duration: 0.076 + (i % 7) * 0.005, ease: 'sine.inOut', repeat: 5, yoyo: true }, at + 0.069);
    }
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
    // Bank into the opening, release the pumpkin and peel away to the right.
    const start = s.fit(1.28, 0.859);
    const glider = miniature(s, s.p(start, s.fit(0.199, 0.847), -0.56));
    glider.carrier.scale.setScalar(s.fit(1.09, 0.839));
    glider.cut('*#423359', [0, -0.03, 0], [[-0.18, 0.06], [0, 0.14], [0.18, 0.06], [0.05, -0.07], [0, -0.21], [-0.05, -0.07]], 0.14);
    for (const k of [-1, 1]) {
      const wing = glider.cut('*#84829F', [0.38 * k, 0.04, -0.02], [[0, 0], [0.36, 0.17], [0.69, 0.1],
        [0.53, 0.01], [0.6, -0.08], [0.38, -0.03], [0.26, -0.16], [0.18, -0.08], [0.04, -0.14]], 0.06);
      wing.scale.x = k;
      glider.rod('+#99D754', [k * 0.12, -0.03, 0.04], [k * 0.4, 0.13, 0.04], 0.016, 0.009);
      glider.rod('*#352E46', [k * 0.25, 0.04, -0.07], [k * 0.25, -0.11, -0.16], 0.08, 0.09);
      glider.rod('+#AE54EF', [k * 0.25, -0.1, -0.16], [k * 0.25, -0.27, -0.23], 0.073, 0.01);
    }
    glider.show(0, 0.46, 0.13);
    glider.pivot.rotation.set(-0.49, -0.45, -0.31);
    s.tl.to(glider.pivot.rotation, { z: 0.51, x: 0.13, y: 0.12, duration: 0.29, ease: 'sine.inOut' }, 0.08);
    const away = s.p(s.fit(1.83, 1.495), -0.64, -0.76);
    s.tl.to(glider.carrier.position, { x: away.x, y: away.y, z: away.z, duration: 0.43, ease: 'power2.in' }, 0.16);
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
    const to = s.p(s.fit(-1.09, -0.888), -0.22, 0.21);
    fly(s, m.carrier, { from: s.p(start, s.fit(0.398, 0.942), -0.53), to, dur: 0.47, arc: 0.97,
      spin: [0, s.ctx.sm.rig.calm ? 0.431 : 13, -0.56], trail: { color: '#8CFF60', width: 0.05 } });
    s.at(0.69, () => {
      sparks(s, to, { count: 29, color: ['#7DEE4A', '#FFAB22'] });
      s.fx.shockwave(to, { color: '#AAEE29', duration: 0.36, radius: 0.91, facing: 'camera' });
      s.fx.sfx('vfx_flame', { rate: 1.55, volume: 0.42 });
    });
    s.drop(m.carrier, 0.68, 0.075);
  },
};

export default rare;
