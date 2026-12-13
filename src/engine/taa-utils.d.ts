// three ships TAAUtils without typings (r187): the parts `Temporal` uses.
declare module 'three/addons/tsl/utils/TAAUtils.js' {
  import type { Camera, Node, TextureNode } from 'three/webgpu';

  /** The 3×3 neighbourhood's closest depth (and where it is) and farthest depth. */
  interface CurrentDepth {
    get(member: 'closestDepth' | 'farthestDepth'): Node<'float'>;
    get(member: 'closestPositionTexel'): Node<'vec2'>;
  }
  export const clipAABB: (current: Node, history: Node, min: Node, max: Node) => Node<'vec4'>;
  export const flickerReduction: (current: Node, history: Node, currentWeight: Node) => Node<'vec4'>;
  export const sampleCurrentDepth: (depth: TextureNode, positionTexel: Node, cameraNearFar: Node) => CurrentDepth;
  export const samplePreviousDepth: (
    previousDepth: TextureNode,
    uv: Node,
    previousCameraProjectionMatrixInverse: Node,
    previousCameraWorldMatrix: Node,
    cameraWorldMatrixInverse: Node,
    cameraNearFar: Node,
    camera: Camera,
  ) => Node<'float'>;
}
