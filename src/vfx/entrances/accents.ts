import * as THREE from 'three/webgpu';
import { type Draw, type Sig, canvasTex, glowMat, solidMat, spriteMat, text } from '../signatures/kit';
import type { Dial, Fan } from './score';

const TAU = Math.PI * 2;
const DEG = Math.PI / 180;

/** An etched face and a separate, counter-rotating bezel. No text from an external font required. */
function etch(face: Dial['face'], rim: boolean): Draw {
  return (c, w) => {
    c.translate(w / 2, w / 2);
    c.scale(w / 512, w / 512);
    c.strokeStyle = c.fillStyle = '#FFFFFF';
    const arc = (r: number, weight: number, from = 0, to = TAU) => {
      c.lineWidth = weight;
      c.beginPath(); c.arc(0, 0, r, from, to); c.stroke();
    };
    const repeated = (n: number, fn: (i: number) => void) => {
      c.save();
      for (let i = 0; i < n; i++) { fn(i); c.rotate(TAU / n); }
      c.restore();
    };
    if (rim) {
      switch (face) {
        case 'stars':
          repeated(12, (i) => {
            arc(228, 1.8, 0.045, 0.48);
            arc(233, 2, 0.095, 0.163);
            const k = i % 3 ? 5 : 10;
            c.beginPath(); c.moveTo(228 - k, 0); c.lineTo(228, -5); c.lineTo(228 + k, 0); c.lineTo(228, 5); c.fill();
          });
          break;
        case 'eclipse':
          repeated(191, (i) => {
            c.globalAlpha = 0.38 + Math.sin(i * 19) * 0.26;
            c.fillRect(174, -1.6, 32 + 22 * Math.sin(i * 74) + 19 * Math.cos(i * 3), 3);
          });
          break;
        case 'sight':
          repeated(4, () => {
            c.fillRect(176, -3, 74, 6);
            arc(217, 8, 0.12, 0.54);
            arc(217, 2, 0.56, 1.34);
            for (let i = 0; i < 7; i++) c.fillRect(213, 14 + i * 5, 14 - i, 2);
          });
          break;
        case 'seal':
          arc(227, 3); arc(244, 2);
          repeated(24, (i) => {
            c.fillRect(216, -2, 9, 4);
            c.beginPath(); c.moveTo(238, -11); c.lineTo(249, 1); c.lineTo(231, 10); c.lineTo(238, -11); c.stroke();
            if (i % 3 === 0) c.fillRect(211, -4, 7, 8);
          });
          break;
        case 'clock':
          arc(245, 4); arc(211, 2);
          repeated(60, (i) => c.fillRect(i % 5 ? 228 : 214, -1.6, i % 5 ? 8 : 26, i % 5 ? 3 : 6));
          break;
        case 'reactor':
          repeated(9, () => {
            arc(228, 11, 0.07, 0.65);
            arc(241, 3, 0.24, 0.67);
            for (let i = 0; i < 5; i++) { c.fillRect(205, 0, 13, 4); c.rotate(0.06); }
            c.rotate(-0.3);
          });
          break;
      }
    } else if (face === 'clock') {
      repeated(12, (i) => text(c, ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'][i]!,
        { font: 'serif', x: 0, y: -181, size: 33 }));
      arc(153, 2); arc(16, 5);
      c.fillRect(-3, -149, 6, 133); c.rotate(1.86); c.fillRect(-5, -101, 10, 85);
    } else if (face === 'seal') {
      arc(198, 4); arc(189, 2);
      repeated(6, () => {
        c.beginPath(); c.moveTo(0, -215); c.lineTo(185, 107); c.lineTo(-185, 107); c.closePath(); c.stroke();
        c.beginPath(); c.arc(0, -175, 9, 0, TAU); c.fill();
      });
      arc(105, 3);
    } else if (face === 'stars') {
      repeated(7, (i) => {
        c.globalAlpha = 0.64;
        c.lineWidth = 2;
        c.beginPath(); c.ellipse(0, -57, 57, 150, 0.22, 0, TAU); c.stroke();
        c.globalAlpha = 1;
        const y = i % 2 ? -187 : -143;
        c.fillRect(-2, y - 10, 4, 20); c.fillRect(-7, y - 2, 14, 4);
      });
    } else if (face === 'sight') {
      arc(133, 2); arc(52, 4);
      repeated(4, () => {
        c.fillRect(17, -1.5, 155, 3);
        for (let i = 0; i < 4; i++) c.fillRect(73 + i * 12, -6, 2, 12);
      });
      c.fillRect(-4, -4, 8, 8);
    } else if (face === 'reactor') {
      repeated(3, () => {
        arc(182, 3, 0.13, 1.96); arc(154, 11, 0.38, 1.72);
        c.beginPath(); c.moveTo(123, 0); c.lineTo(104, -16); c.lineTo(104, 16); c.fill();
      });
      arc(91, 4); arc(81, 3);
    } else {
      for (let i = 0; i < 7; i++) {
        c.globalAlpha = 0.85 - i * 0.12;
        arc(167 + i * 3, 5);
      }
    }
  };
}

export function turnDial(s: Sig, e: Dial, center: THREE.Vector3, color: THREE.Color): void {
  const scale = e.diameter / 100;
  const root = s.fx.add(new THREE.Group());
  root.position.copy(center);
  root.rotation.x = e.pitch * DEG;
  const calm = s.ctx.sm.rig.calm;
  const speed = e.spin * DEG * (calm ? 0.19 : 1);
  if (e.face === 'eclipse') {
    const disk = new THREE.Mesh(new THREE.CircleGeometry(0.328, 64), spriteMat(s, null, { blend: 'alpha', color: '#06040F' }));
    disk.position.z = -0.035;
    disk.renderOrder = 12;
    root.add(disk);
  }
  for (const rim of [false, true]) {
    const mat = spriteMat(s, canvasTex(s, etch(e.face, rim), 512), {
      color: color.clone().multiplyScalar(rim ? 2.1 : 1.56), opacity: rim ? 0.89 : 0.74,
    });
    mat.forceSinglePass = true;
    const ring = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    ring.renderOrder = rim ? 14 : 13;
    ring.position.z = rim ? 0.065 : 0;
    root.add(ring);
    ring.rotation.z = rim ? -speed * 0.75 : speed * 0.3;
    s.tl.to(ring.rotation, { z: rim ? speed * 0.25 : -speed * 0.23, ease: 'power2.out', duration: 0.87 }, 0);
    if (!rim && e.face !== 'eclipse') {
      ring.scale.setScalar(0.43);
      s.tl.to(ring.scale, { x: 1, y: 1, z: 1, duration: 0.34, ease: 'power3.out' }, 0.05);
    }
  }
  root.scale.setScalar(scale * (calm ? 0.8 : 0.07));
  s.tl.to(root.scale, { x: scale, y: scale, z: scale, duration: 0.26, ease: 'power3.out' }, 0);
  s.tl.to(root.scale, { x: scale * 1.09, y: scale * 1.09, duration: 0.54, ease: 'sine.in' }, 0.26);
  s.drop(root, 0.53, 0.27);
}

/** One geometry and one material per volley. The pivot of each piece points away from
 * the origin, then follows either a gravity arc or the spread of a rooted formation. */
export function volley(s: Sig, e: Fan, center: THREE.Vector3, color: THREE.Color): void {
  const { form } = e;
  const geo = s.fx.track(
    form === 'stone' ? new THREE.DodecahedronGeometry(0.5) :
    form === 'pixel' ? new THREE.BoxGeometry(1, 1, 1) :
    form === 'petal' ? new THREE.SphereGeometry(0.5, 8, 5) :
    form === 'crystal' ? new THREE.ConeGeometry(0.5, 1, 5) : new THREE.OctahedronGeometry(0.5),
  );
  const glow = form === 'ray';
  const metallic = form === 'steel' || form === 'crystal';
  const mat = glow ? glowMat(s, color, { intensity: 2.3 }).material
    : solidMat(s, color, { rough: metallic ? 0.23 : 0.71, metal: metallic ? 0.7 : 0.15,
      emissive: color, emissiveIntensity: metallic ? 0.83 : form === 'stone' ? 0.18 : 0.59 });
  const group = s.fx.add(new THREE.Group());
  group.position.copy(center);
  const calm = s.ctx.sm.rig.calm;
  const count = calm ? Math.ceil(e.count * 0.55) : e.count;
  const rooted = form === 'crystal';
  const floating = form === 'petal' || form === 'quill';
  const flight = floating ? 0.89 : rooted ? 0.53 : glow ? 0.35 : 0.59;
  for (let i = 0; i < count; i++) {
    const r = s.rng();
    const u = count === 1 ? 0.5 : i / (e.spread >= 360 ? count : count - 1);
    const theta = (e.angle + (u - 0.5) * e.spread) * DEG;
    const size = (0.74 + 0.26 * Math.cos(13.71 * i)) * e.reach / 100;
    const length = rooted ? size : glow ? size * 0.78 : form === 'steel' ? 0.45 : form === 'quill' ? 0.25 : 0.09 + 0.1 * r;
    const width = rooted ? size * 0.28 : glow ? 0.033 : form === 'steel' ? 0.074 : floating ? 0.067 : length;
    const ax = Math.cos(theta), ay = Math.sin(theta);
    const piece = new THREE.Mesh(geo, mat);
    group.add(piece);
    piece.rotation.set(0, r * 2.7, theta - Math.PI / 2, 'ZXY');
    const start = 0.065 * r;
    const travel = (rooted ? 0.5 : calm ? 0.73 : 1) * size;
    const fall = floating ? 0.64 : form === 'stone' ? 1.12 : 0;
    const depth = (s.rng() - 0.5) * (rooted ? 0.16 : 0.43);
    const state = { t: 0 };
    piece.scale.setScalar(0.001);
    s.tl.to(piece.scale, { x: width, y: length, z: floating ? 0.018 : width, duration: rooted ? 0.27 : 0.1, ease: 'power2.out' }, start);
    s.tl.to(state, {
      t: 1, duration: flight, ease: rooted ? 'power3.out' : 'none', onUpdate: () => {
        const t = state.t;
        const f = rooted ? 0.5 * piece.scale.y : travel * (1 - (1 - t) ** (glow ? 1.5 : 2));
        const y = ay * f - fall * t * t;
        piece.position.set(ax * f, Math.max(y, s.disc.y - center.y), depth * t);
        if (!rooted && !glow && !calm) {
          piece.rotation.y = r * 2.7 + t * (4 + r * 4);
          if (!metallic) piece.rotation.z = theta + t * (r - 0.5) * 9;
        }
      },
    }, start);
    if (rooted) s.tl.to(piece.scale, { y: 0.01, duration: 0.23, ease: 'power2.in' }, start + 0.4);
  }
  s.drop(group, flight * 0.63, 0.23);
}
