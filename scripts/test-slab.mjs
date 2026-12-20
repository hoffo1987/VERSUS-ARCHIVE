#!/usr/bin/env node
/** Check the printable openings and the crystal on both meshes without a GPU. Run: node scripts/test-slab.mjs */
import assert from 'node:assert/strict';
import { Mesh, MeshBasicMaterial, Raycaster, Vector3 } from 'three/webgpu';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  server: { middlewareMode: true, watch: null, hmr: false },
  optimizeDeps: { noDiscovery: true },
  appType: 'custom',
  logLevel: 'error',
});
try {
  const { slabGeometry, WINDOW, PLAQUE, FOOTER, LAYER_Z, GLASS_THICKNESS, GLASS_BEVEL } =
    await server.ssrLoadModule('/src/engine/slabParts.ts');
  const material = new MeshBasicMaterial();
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1), 0, 1 - LAYER_Z);
  const failures = [];
  for (const detail of ['standard', 'fine']) {
    for (const rarity of ['common', 'rare', 'epic', 'mythic']) {
      const parts = slabGeometry(rarity, detail);
      const label = rarity + ' ' + detail;
      parts.glass.computeBoundingBox();
      const { min, max } = parts.glass.boundingBox;
      assert.ok(Math.abs(min.z + GLASS_BEVEL) < 1e-6, label + ' rear plane');
      assert.ok(Math.abs(max.z - min.z - GLASS_THICKNESS) < 1e-6, label + ' thickness');

      // Raycast the seven stat columns, including the two ends of the strip. A hole that
      // crosses a cut corner can triangulate as a solid metal cap over the whole print.
      const opaque = [parts.frame, parts.trim, parts.gasket].filter(Boolean).map(g => new Mesh(g, material));
      for (const [name, zone] of Object.entries({ WINDOW, PLAQUE, FOOTER })) {
        let blocked = 0;
        for (let i = -3; i <= 3; i++) {
          for (const row of [-0.32, 0, 0.32]) {
            ray.ray.origin.set(i * zone.w / 7, zone.y + row * zone.h, 1);
            if (ray.intersectObjects(opaque, false).length) blocked++;
          }
        }
        if (blocked) failures.push(label + ' ' + name + ' blocked at ' + blocked + '/21 points');
      }
    }
  }
  assert.deepEqual(failures, []);
  console.log('Slab openings and glass OK across 4 rarities and both detail levels.');
} finally {
  await server.close();
}
