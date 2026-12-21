import * as THREE from 'three/webgpu';

/** Thin parts such as an entire deck have a very loose bounding sphere. Test
 * their actual local boxes against each pass's frustum, including shadow passes.
 * Keep using the object's live transform, even if a parent turns or rises. */
export function boundDraw(mesh: THREE.Mesh, boxes?: THREE.Box3[]): void {
  const shape = mesh instanceof THREE.InstancedMesh ? mesh : mesh.geometry;
  if (!boxes && !shape.boundingBox) shape.computeBoundingBox();
  const spans = boxes ?? [shape.boundingBox!];
  const world = new THREE.Box3();
  mesh.intersectsFrustum = frustum => {
    for (const local of spans) {
      if (frustum.intersectsBox(world.copy(local).applyMatrix4(mesh.matrixWorld))) return true;
    }
    return false;
  };
}

/** Contiguous blocks in the instance buffer (e.g. four columns of drawers).
 * Call once, after setting the initial poses. Include any later travel in the
 * returned boxes before using them to reject a draw. */
export function instanceBoxes(mesh: THREE.InstancedMesh, block = 1): THREE.Box3[] {
  const local = mesh.geometry;
  local.computeBoundingBox();
  const matrix = new THREE.Matrix4();
  const box = new THREE.Box3();
  const boxes: THREE.Box3[] = [];
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, matrix);
    if (i % block === 0) boxes.push(new THREE.Box3());
    boxes[boxes.length - 1]!.union(box.copy(local.boundingBox!).applyMatrix4(matrix));
  }
  return boxes;
}
