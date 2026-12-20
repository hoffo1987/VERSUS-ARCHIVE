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
  const { slabGeometry, sharedGeometry, WINDOW, RESIN_RISE, PLAQUE, FOOTER, LAYER_Z, GLASS_THICKNESS, GLASS_BEVEL,
    GLASS_Z, BACK_Z, BACK_W, BACK_H, W, H } =
    await server.ssrLoadModule('/src/engine/slabParts.ts');
  const { NAMEPLATE, REVERSE } = await server.ssrLoadModule('/src/engine/slabDesign.ts');
  const { backplateGeometry } = await server.ssrLoadModule('/src/engine/slabMaterials.ts');
  const material = new MeshBasicMaterial();
  const ray = new Raycaster(new Vector3(), new Vector3(0, 0, -1), 0, 1 - LAYER_Z);
  const back = new Raycaster(new Vector3(), new Vector3(0, 0, 1), 0, 1 + BACK_Z);
  const a = new Vector3(), b = new Vector3(), c = new Vector3();
  function checkSurface(g, label) {
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    for (let i = 0; i < p.count; i++) {
      if (!(Math.abs(a.fromBufferAttribute(n, i).length() - 1) < 1e-4))
        assert.fail(label + ' invalid normal at ' + i);
    }
    // The returns on a stepped corner used to fold into the same plane at
    // adjacent stations. Checking the bounding box alone misses this.
    const vertex = (i) => g.index ? g.index.getX(i) : i;
    for (let i = 0; i < (g.index?.count ?? p.count); i += 3) {
      a.fromBufferAttribute(p, vertex(i));
      b.fromBufferAttribute(p, vertex(i + 1)).sub(a);
      c.fromBufferAttribute(p, vertex(i + 2)).sub(a);
      if (!(b.cross(c).lengthSq() > 1e-24)) assert.fail(label + ' collapsed triangle ' + i / 3);
    }
  }
  // Welding by position allows for different normals at a cut edge. Every
  // directed edge must have exactly one partner with opposite winding.
  function checkClosed(g, label) {
    const p = g.getAttribute('position');
    const vertex = i => a.fromBufferAttribute(p, g.index ? g.index.getX(i) : i).toArray().join(',');
    const edges = new Set();
    for (let i = 0; i < (g.index?.count ?? p.count); i += 3) {
      for (let j = 0; j < 3; j++) {
        const from = vertex(i + j), to = vertex(i + (j + 1) % 3);
        const key = from + '/' + to;
        assert.ok(!edges.has(key), label + ' duplicate face at ' + key);
        edges.add(key);
      }
    }
    for (const key of edges) {
      const [from, to] = key.split('/');
      assert.ok(edges.has(to + '/' + from), label + ' open edge at ' + key);
    }
  }
  const failures = [];
  const { window, heldWindow } = sharedGeometry();
  assert.ok(window.attributes.position.count < heldWindow.attributes.position.count);
  assert.ok(LAYER_Z + RESIN_RISE < GLASS_Z - GLASS_BEVEL, 'resin hits pane');
  for (const detail of ['standard', 'fine']) {
    for (const rarity of ['common', 'rare', 'epic', 'mythic']) {
      const parts = slabGeometry(rarity, detail);
      const label = rarity + ' ' + detail;
      const plate = backplateGeometry(rarity, detail);
      checkSurface(plate, label + ' backplate');
      // The seal and the printed stock underneath must sample the same
      // point of the reverse. The plate is rotated about Y to face the rear.
      const { position, uv } = plate.attributes;
      for (let i = 0; i < position.count; i++) {
        assert.ok(Math.abs(0.5 - position.getX(i) / BACK_W - uv.getX(i)) < 1e-6);
        assert.ok(Math.abs(0.5 + position.getY(i) / BACK_H - uv.getY(i)) < 1e-6);
      }
      for (const [key, g] of Object.entries(parts)) {
        if (g?.isBufferGeometry) checkSurface(g, label + ' ' + key);
      }
      parts.glass.computeBoundingBox();
      checkClosed(parts.glass, label);
      const { min, max } = parts.glass.boundingBox;
      assert.ok(Math.abs(min.z + GLASS_BEVEL) < 1e-6, label + ' rear plane');
      assert.ok(Math.abs(max.z - min.z - GLASS_THICKNESS) < 1e-6, label + ' thickness');
      // Every sheet of the relief still prints in the same UV space and
      // sits below the back of the crystal even at the raised grade tab.
      for (const [part, size] of [[parts.plaque, PLAQUE], [parts.footer, FOOTER]]) {
        const p = part.getAttribute('position'), tex = part.getAttribute('uv');
        part.computeBoundingBox();
        assert.ok(part.boundingBox.max.z >= 0.003, label + ' missing raised insert');
        assert.ok(LAYER_Z + part.boundingBox.max.z < GLASS_Z + min.z, label + ' insert hits pane');
        for (let i = 0; i < p.count; i++) {
          assert.ok(Math.abs(0.5 + p.getX(i) / size.w - tex.getX(i)) < 1e-6);
          assert.ok(Math.abs(0.5 + p.getY(i) / size.h - tex.getY(i)) < 1e-6);
        }
      }
      const buttons = new Mesh(parts.footer, material);
      buttons.position.set(0, FOOTER.y, LAYER_Z);
      buttons.updateMatrixWorld();
      for (let i = -3; i <= 3; i++) {
        ray.ray.origin.set(i * FOOTER.w / 7, FOOTER.y, 1);
        assert.ok(ray.intersectObject(buttons, false)[0]?.point.z > LAYER_Z + 0.003, label + ' missing key ' + i);
      }
      parts.frame.computeBoundingBox();
      const { tangent, normal } = parts.frame.attributes;
      assert.equal(tangent.count, normal.count, label + ' brushing');
      for (let i = 0; i < tangent.count; i++) {
        a.fromBufferAttribute(tangent, i);
        b.fromBufferAttribute(normal, i);
        assert.ok(Math.abs(a.lengthSq() - 1) < 1e-5 && Math.abs(a.dot(b)) < 1e-5, label + ' invalid tangent');
      }
      assert.ok(Math.abs(parts.frame.boundingBox.max.y - parts.crestTop) < 1e-6, label + ' crown');
      assert.ok(Math.abs(parts.frame.boundingBox.min.y + H / 2) < 1e-6, label + ' heel');
      assert.ok(Math.abs(parts.frame.boundingBox.max.x - W / 2) < 1e-6, label + ' width');
      const pane = new Mesh(parts.glass, material);
      pane.position.z = GLASS_Z;
      pane.updateMatrixWorld();

      // Raycast the seven stat columns, including the two ends of the strip. A hole that
      // crosses a cut corner can triangulate as a solid metal cap over the whole print.
      const trim = new Mesh(parts.trim, material);
      const opaque = [trim, ...[parts.frame, parts.gasket, parts.fasteners, parts.gems].filter(Boolean).map(g => new Mesh(g, material))];
      // The window has a pair of opposed facets. Both return to the same
      // optical plane, and the cut must never pierce the sheet.
      for (const side of [-1, 1]) {
        const nz = [];
        for (const d of [0.007, 0.013]) {
          ray.ray.origin.set(side * (WINDOW.w / 2 - d), WINDOW.y, 1);
          const hit = ray.intersectObject(pane, false)[0];
          assert.ok(hit && hit.point.z > GLASS_Z + min.z && hit.point.z < GLASS_Z + max.z, label + ' facet');
          nz.push(hit.face.normal.x);
        }
        assert.ok(nz[0] * nz[1] < 0, label + ' bevel orientation');
      }
      const { w, h, dialX, dialY, dialRadius } = NAMEPLATE;
      for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
        ray.ray.origin.set(((dialX + dx * dialRadius) / w - 0.5) * PLAQUE.w,
          PLAQUE.y + (0.5 - (dialY + dy * dialRadius) / h) * PLAQUE.h, 1);
        const ring = ray.intersectObject(trim, false)[0];
        assert.ok(ring && ring.point.z > LAYER_Z && ring.point.z < GLASS_Z + min.z, label + ' grade setting');
      }
      for (const [name, zone] of Object.entries({ WINDOW, PLAQUE, FOOTER })) {
        let blocked = 0;
        for (let i = -3; i <= 3; i++) {
          for (const row of [-0.32, 0, 0.32]) {
            ray.ray.origin.set(i * zone.w / 7, zone.y + row * zone.h, 1);
            if (ray.intersectObjects(opaque, false).length) blocked++;
            const hit = ray.intersectObject(pane, false)[0];
            assert.ok(hit && Math.abs(hit.point.z - (GLASS_Z + max.z)) < 1e-6, label + ' uncovered ' + name);
          }
        }
        if (blocked) failures.push(label + ' ' + name + ' blocked at ' + blocked + '/21 points');
      }
      for (const y of [114, REVERSE.cy, 832, 916, 979, 1092, 1186]) {
        for (const x of [126, REVERSE.cx, 643]) {
          back.ray.origin.set((0.5 - x / REVERSE.w) * BACK_W, (0.5 - y / REVERSE.h) * BACK_H, -1);
          assert.equal(back.intersectObjects(opaque, false).length, 0, label + ' reverse obstructed at ' + x + ',' + y);
        }
      }
      // Check registration at all four cardinal points on both turned rings.
      for (const r of [REVERSE.inner, REVERSE.outer]) for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
        back.ray.origin.set(dx / REVERSE.w * BACK_W, (0.5 - (REVERSE.cy + dy) / REVERSE.h) * BACK_H, -1);
        assert.ok(back.intersectObject(trim, false).length, label + ' missing bezel at ' + dx + ',' + dy);
      }
    }
  }
  assert.deepEqual(failures, []);
  console.log('Case, crystal, openings, registered foil and rear bezels OK across 4 rarities and both detail levels.');
} finally {
  await server.close();
}
