import * as THREE from 'three/webgpu';
import type { Sig } from '../kit';
import { parts, type XYZ } from './miniature';

/**
 * Finger tips are given relative to the wrist on an open wing. Each digit
 * keeps its length when folded. The scallops share the animated edges,
 * with deeper folds between the bones while the web is slack.
 */
export function webbedWing(s: Sig, wrist: THREE.Object3D, tips: XYZ[], bone: string, skin: string, edge: string) {
  const m = parts(s, wrist);
  const x = 8, y = 6;
  const fingers = tips.map(([a, b, c], i) => {
    const length = Math.hypot(a, b, c);
    const open = Math.atan2(a, -b);
    const hinge = s.fx.add(new THREE.Group(), wrist);
    const r = i === tips.length - 1 ? 0.045 : 0.024;
    m.rod(bone, [0, 0, 0], [0, -length, 0], r, 0.005, hinge);
    m.rod(edge, [0, 0, r * 0.92], [0, -length, 0.005], r * 0.32, 0.002, hinge);
    m.ball(bone, [0, -length * 0.551, 0], [r * 0.786, r * 1.18, r * 0.783], hinge);
    const panel = i ? new THREE.PlaneGeometry(1, 1, x, y) : null;
    if (panel) {
      m.part(panel, skin, [0, 0, 0]).frustumCulled = false;
      for (const attr of ['position', 'normal']) {
        (panel.getAttribute(attr) as THREE.BufferAttribute).setUsage(THREE.DynamicDrawUsage);
      }
    }
    return { hinge, length, open, elevation: Math.asin(c / length), tip: new THREE.Vector3(), panel };
  });
  const pose = { spread: 0, thrust: 0 };
  const update = () => {
    for (let i = 0; i < fingers.length; i++) {
      const finger = fingers[i]!;
      const angle = THREE.MathUtils.lerp(0.341 + 0.112 * i, finger.open, pose.spread);
      finger.hinge.rotation.set(-finger.elevation - pose.thrust * i / fingers.length, 0, angle, 'ZXY');
      const b = finger.tip.set(0, -finger.length, 0).applyQuaternion(finger.hinge.quaternion);
      if (!finger.panel) continue;
      const a = fingers[i - 1]!.tip;
      const pos = finger.panel.getAttribute('position');
      for (let row = 0; row <= y; row++) for (let col = 0; col <= x; col++) {
        const u = col / x, v = Math.max(0.002, row / y);
        const fold = Math.sin(Math.PI * u);
        const span = v * (1 - 0.235 * fold);
        const billow = fold * Math.sin(Math.PI * v) * (0.149 - 0.082 * pose.spread + 0.056 * pose.thrust);
        pos.setXYZ(row * (x + 1) + col, span * (a.x + (b.x - a.x) * u), span * (a.y + (b.y - a.y) * u),
          span * (a.z + (b.z - a.z) * u) - billow);
      }
      pos.needsUpdate = true;
      finger.panel.computeVertexNormals();
    }
  };
  update();
  return { pose, update };
}
