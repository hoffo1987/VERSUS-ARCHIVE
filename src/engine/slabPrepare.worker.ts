import type * as THREE from 'three/webgpu';
import type { Rarity } from '../config/rarity';
import { mapSlabGeometry, slabGeometry, type SlabDetail, type SlabGeometry } from './slabParts';

export type Request = { detail: SlabDetail; rarities: Rarity[] };
export type Reply = { rarity: Rarity; set: SlabGeometry<PackedGeometry> };
export type PackedAttribute = Pick<THREE.BufferAttribute, 'array' | 'itemSize' | 'normalized' | 'name' | 'usage' | 'gpuType'>;
export interface PackedGeometry {
  attributes: Record<string, PackedAttribute>;
  index: PackedAttribute | null;
  groups: THREE.BufferGeometry['groups'];
  drawRange: THREE.BufferGeometry['drawRange'];
  sphere: [number, number, number, number];
}

// Keep the typed views intact. Only the backing stores change ownership. No shapes, extrusion
// parameters or intermediate geometry travel with them.
function pack(g: THREE.BufferGeometry, buffers: Set<ArrayBuffer>): PackedGeometry {
  function attribute(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): PackedAttribute {
    if ('isInterleavedBufferAttribute' in a || !(a.array.buffer instanceof ArrayBuffer)) {
      throw new Error('Unsupported slab buffer');
    }
    buffers.add(a.array.buffer);
    const { array, itemSize, normalized, name, usage, gpuType } = a;
    return { array, itemSize, normalized, name, usage, gpuType };
  }
  const attributes: Record<string, PackedAttribute> = {};
  for (const [name, a] of Object.entries(g.attributes)) attributes[name] = attribute(a);
  // Avoid a full scan on the first frame that culls and sorts these pieces.
  g.computeBoundingSphere();
  const { center, radius } = g.boundingSphere!;
  return {
    attributes,
    index: g.index && attribute(g.index),
    groups: g.groups,
    drawRange: g.drawRange,
    sphere: [center.x, center.y, center.z, radius],
  };
}

self.onmessage = ({ data: { detail, rarities } }: MessageEvent<Request>) => {
  for (const rarity of rarities) {
    const buffers = new Set<ArrayBuffer>();
    const set = mapSlabGeometry(slabGeometry(rarity, detail), (g) => pack(g, buffers));
    self.postMessage({ rarity, set } satisfies Reply, { transfer: [...buffers] });
  }
};
