import * as THREE from 'three/webgpu';
import { solidMat, type Sig } from '../kit';

/** Two interlocking panels. Follow a closed spherical curve around both
 * lobes, with paired diagonal stitches crossing the seam as the ball spins. */
export function baseball(s: Sig, parent: THREE.Object3D, radius: number) {
  const leather = solidMat(s, '#FFF5E3', { metal: 0.02, rough: 0.62, emissive: '#77644A', emissiveIntensity: 0.41 });
  const thread = solidMat(s, '#BE152C', { metal: 0.04, rough: 0.53, emissive: '#400712' });
  const root = new THREE.Group();
  parent.add(root);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(radius, 32, 24), leather);
  root.add(ball);
  const points = Array.from({ length: 60 }, (_, i) => {
    const a = i * Math.PI / 30;
    return new THREE.Vector3(0.75 * Math.cos(a) + 0.25 * Math.cos(3 * a),
      0.75 * Math.sin(a) - 0.25 * Math.sin(3 * a), Math.sqrt(0.75) * Math.sin(2 * a)).multiplyScalar(radius);
  });
  const seam = new THREE.CatmullRomCurve3(points, true);
  ball.add(new THREE.Mesh(new THREE.TubeGeometry(seam, 108, radius * 0.022, 5, true), thread));
  const count = 108;
  const stitches = new THREE.InstancedMesh(new THREE.CylinderGeometry(radius * 0.018, radius * 0.014, radius * 0.115, 5), thread, count * 2);
  const tmp = new THREE.Object3D();
  const axis = new THREE.Vector3(0, 1, 0), normal = new THREE.Vector3(), tangent = new THREE.Vector3();
  const side = new THREE.Vector3(), dir = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    seam.getPointAt(i / count, normal).normalize();
    seam.getTangentAt(i / count, tangent);
    side.crossVectors(normal, tangent);
    for (let j = 0; j < 2; j++) {
      dir.copy(side).multiplyScalar(j ? 1 : -1).addScaledVector(tangent, -0.44).normalize();
      tmp.position.copy(normal).addScaledVector(dir, 0.046).normalize().multiplyScalar(radius);
      tmp.quaternion.setFromUnitVectors(axis, dir);
      tmp.updateMatrix();
      stitches.setMatrixAt(2 * i + j, tmp.matrix);
    }
  }
  ball.add(s.fx.track(stitches));
  return root;
}
