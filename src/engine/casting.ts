import * as THREE from 'three/webgpu';

/** A rigid fitting, ready for merging. Keep one attribute for its linear
 * alloy colour (including occlusion in a turned profile) and local light.
 * These finishes use position for their grain, so no UVs or tangents. */
export function castingPart(g: THREE.BufferGeometry, hex: string, light: number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const c = new THREE.Color(hex);
  const ao = g.getAttribute('ao');
  const stock = new Float32Array(4 * pos.count);
  for (let i = 0; i < pos.count; i++) {
    const k = ao?.getX(i) ?? 1;
    stock[4 * i] = c.r * k;
    stock[4 * i + 1] = c.g * k;
    stock[4 * i + 2] = c.b * k;
    stock[4 * i + 3] = light;
  }
  return new THREE.BufferGeometry().setIndex(g.index)
    .setAttribute('position', pos)
    .setAttribute('normal', g.getAttribute('normal'))
    .setAttribute('stock', new THREE.BufferAttribute(stock, 4));
}
