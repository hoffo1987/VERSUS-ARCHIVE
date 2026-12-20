import * as THREE from 'three/webgpu';
import {
  attribute, int, ivec2, positionGeometry, positionPrevious, textureLoad, uniform, vertexIndex,
} from 'three/tsl';
import type { FxScope } from '../../VFXManager';

/**
 * Three updates positionLocal for morphs, but starts positionPrevious
 * from the undeformed vertex. A held expression would smear indefinitely.
 * Feed the last drawn pose into the previous-frame path *before* skinning
 * so the hand still goes through last frame's bones and bind transform.
 */
export function trackExpression(fx: FxScope, mesh: THREE.Mesh, mat: THREE.MeshBasicNodeMaterial) {
  if (!fx.vfx.rm.temporal) return;
  const geo = mesh.geometry;
  const rest = geo.getAttribute('position');
  const shapes = geo.morphAttributes.position!;
  const weights = mesh.morphTargetInfluences!;
  const count = shapes.length;
  const history = shapes.map((_, i) => {
    let last = Number.NaN;
    // Independent of the physics rate. A repeated draw at the same
    // instant must produce zero local velocity, even on a paused pose.
    return uniform(0).onRenderUpdate(() => {
      const was = last;
      last = weights[i];
      return Number.isNaN(was) ? last : was;
    });
  });
  const width = 1024;
  let deltas: THREE.DataTexture | undefined;
  if (count === 1) {
    // A single landmark set, as on each clenched hand.
    const delta = new Float32Array(rest.count * 3);
    const shape = shapes[0];
    for (let j = 0; j < delta.length; j++) delta[j] = shape.array[j] - rest.array[j];
    geo.setAttribute('flexOffset', new THREE.BufferAttribute(delta, 3));
  } else {
    // One texel per displacement. Half floats keep sub-millimetre
    // precision without using seven additional vertex buffers.
    const height = Math.ceil(rest.count * count / width);
    const data = new Uint16Array(width * height * 4);
    for (let j = 0; j < rest.count; j++) for (let i = 0; i < count; i++) {
      const offset = (j * count + i) * 4;
      for (let k = 0; k < 3; k++) {
        const q = 3 * j + k;
        data[offset + k] = THREE.DataUtils.toHalfFloat(shapes[i].array[q] - rest.array[q]);
      }
    }
    deltas = fx.track(new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.HalfFloatType));
    deltas.needsUpdate = true;
  }
  const base = mat.setupPosition.bind(mat);
  mat.setupPosition = (builder) => {
    if ((builder as unknown as { needsPreviousData(): boolean }).needsPreviousData()) {
      if (!deltas) positionPrevious.assign(positionGeometry.add(attribute('flexOffset', 'vec3').mul(history[0])));
      else {
        const index = int(vertexIndex).mul(int(count));
        const last = positionGeometry.toVar();
        for (let i = 0; i < count; i++) {
          const key = index.add(int(i));
          const offset = textureLoad(deltas, ivec2(key.mod(int(width)), key.div(int(width)))).xyz;
          last.addAssign(offset.mul(history[i]));
        }
        positionPrevious.assign(last);
      }
    }
    return base(builder);
  };
}
