import * as THREE from 'three/webgpu';
import { TABLE } from './layout';
import { brass, graphite, knurled } from '../ui/instruments/finishes';
import { Assembly, clipped, finish, loft } from '../ui/instruments/machining';

/**
 * The table's handles, cut and finished like the instruments (`ui/instruments/machining.ts`, `finishes.ts`): on each
 * flank a knurled bar on two brass stand-offs, on a plate screwed to the chassis. One mesh per finish.
 */
export class TableWorks {
  readonly group = new THREE.Group();

  constructor() {
    this.group.name = 'table-works';
    this.group.matrixAutoUpdate = false;
    const parts = new Assembly();
    const face = TABLE.maxX + 0.03;
    const y = -0.24;
    const out = 0.13;
    for (const s of [-1, 1]) {
      const back = loft(
        clipped(1.9, 0.24, 0.04, 0.012),
        [
          [0, 0, 0.4],
          [0, 0.012, 0.9],
          [-0.005, 0.017, 1],
        ],
        { cap: true },
      ).rotateY((s * Math.PI) / 2);
      parts.add(back, graphite(), s * face, y, 0);
      for (const z of [-0.72, 0.72]) {
        parts.add(finish(new THREE.CylinderGeometry(0.03, 0.036, out, 20).rotateZ((s * Math.PI) / 2)), brass(), s * (face + 0.017 + out / 2), y, z);
        parts.add(finish(new THREE.SphereGeometry(0.046, 20, 14)), brass(), s * (face + 0.017 + out), y, Math.sign(z) * 0.81);
      }
      parts.add(finish(new THREE.CylinderGeometry(0.037, 0.037, 1.62, 28).rotateX(Math.PI / 2)), knurled(), s * (face + 0.017 + out), y, 0);
    }
    for (const m of parts.into(this.group, true)) m.matrixAutoUpdate = false;
  }
}
