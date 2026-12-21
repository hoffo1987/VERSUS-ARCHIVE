import * as THREE from 'three/webgpu';
import type { Sig } from '../kit';
import { parts } from './miniature';

/**
 * Interlocked links travel a fixed distance behind the hook. Sampling the
 * arc-length table avoids gaps through corners and at changes of speed.
 * The curve is in world space. Keep the final tangent at the end stop.
 */
export function chainAlong(s: Sig, path: THREE.Curve<THREE.Vector3>, count: number, pitch: number, metal: string, bright?: string) {
  const carrier = s.fx.add(new THREE.Group());
  const m = parts(s, carrier);
  const links = Array.from({ length: count }, (_, i) => {
    const link = m.ring(i % 3 || !bright ? metal : bright, [0, 0, 0], pitch * 0.427, pitch * 0.132);
    link.scale.x = 1.503;
    return link;
  });
  const length = path.getLength();
  const head = new THREE.Vector3();
  const x = new THREE.Vector3();
  const y = new THREE.Vector3();
  const z = new THREE.Vector3();
  const basis = new THREE.Matrix4();
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const update = (t: number) => {
    path.getPointAt(THREE.MathUtils.clamp(t, 0, 1), head);
    for (let i = 0; i < count; i++) {
      const link = links[i]!;
      const u = t - (i + 0.5) * pitch / length;
      link.visible = u >= 0 && u <= 1;
      if (!link.visible) continue;
      path.getPointAt(u, link.position);
      path.getPointAt(Math.max(0, u - 0.003), a);
      path.getPointAt(Math.min(1, u + 0.003), b);
      x.subVectors(b, a).normalize();
      y.crossVectors(s.toCam, x);
      if (y.lengthSq() < 0.0001) y.crossVectors(s.up, x);
      y.normalize();
      z.crossVectors(x, y).normalize();
      link.quaternion.setFromRotationMatrix(basis.makeBasis(x, y, z));
      link.rotateX((i % 2 ? 1 : -1) * Math.PI / 4 + 0.214 * Math.sin(u * 7.36));
    }
  };
  update(0);
  return { carrier, head, links, update };
}
