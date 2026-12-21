import * as THREE from 'three/webgpu';
import type { Sig } from '../kit';
import { parts } from './miniature';

/**
 * Palm centre at the origin, fingertips up, thumb on the left. Curl the
 * digits toward +Z. Mirror the whole wrist to switch hands. Each bone ends
 * at the next joint, so attached rings and held objects follow the grip.
 */
export function hand(s: Pick<Sig, 'fx'>, parent: THREE.Object3D, skin: string, nail = skin) {
  const root = new THREE.Group();
  parent.add(root);
  const m = parts(s, root);
  const base = m.ball(skin, [0, -0.024, 0], [0.151, 0.163, 0.062]);
  base.rotation.z = 0.079;
  m.ball(skin, [-0.007, 0.069, -0.004], [0.155, 0.091, 0.052]);
  m.ball(skin, [-0.069, -0.051, 0.024], [0.078, 0.105, 0.049]).rotation.z = 0.431;
  m.rod(skin, [0, -0.235, -0.012], [0, -0.105, -0.004], 0.09, 0.094).scale.z = 0.727;
  function digit(x: number, y: number, z: number, length: number, r: number, thumb = false) {
    const rootJoint = new THREE.Group();
    rootJoint.position.set(x, y, z);
    root.add(rootJoint);
    let node = rootJoint;
    const joints = [];
    const ratios = thumb ? [0.56, 0.44] : [0.457, 0.302, 0.241];
    for (let i = 0; i < ratios.length; i++) {
      const top = r * (1 - 0.09 * (i + 1));
      const h = ratios[i]! * length;
      joints.push(node);
      m.rod(skin, [0, 0, 0], [0, h, 0], top + r * 0.086, top, node);
      m.ball(skin, [0, h, 0], [top, top, top], node);
      if (i === ratios.length - 1 && nail !== skin)
        m.ball(nail, [0, h * 0.849, -top * 0.88], [top * 0.68, h * 0.374, top * 0.219], node);
      const tip = new THREE.Group();
      tip.position.y = h;
      node.add(tip);
      node = tip;
    }
    return { base: rootJoint, joints, end: node };
  }
  const fingers = [
    digit(-0.109, 0.099, 0, 0.269, 0.0356),
    digit(-0.036, 0.114, 0, 0.286, 0.0363),
    digit(0.038, 0.101, 0.003, 0.264, 0.034),
    digit(0.106, 0.077, 0.012, 0.199, 0.031),
  ];
  const thumb = digit(-0.105, -0.048, 0.028, 0.194, 0.0441, true);
  /** One curl for the whole hand, or index, middle, ring and little. */
  function pose(curl: number | readonly [number, number, number, number], spread = 0.1, fold = 0) {
    for (let i = 0; i < 4; i++) {
      const { joints } = fingers[i]!;
      const n = typeof curl === 'number' ? curl : curl[i]!;
      joints[0]!.rotation.set(1.429 * n, 0, (1.3 - i) * spread, 'ZXY');
      joints[1]!.rotation.x = 1.737 * n;
      joints[2]!.rotation.x = 1.063 * n;
    }
    thumb.base.rotation.set(0.411 + 0.523 * fold, 0.169 + fold, 1.198 - 1.32 * fold, 'YXZ');
    thumb.joints[1]!.rotation.x = 0.149 + 0.738 * fold;
  }
  pose(0);
  return { root, thumb, fingers, pose };
}
