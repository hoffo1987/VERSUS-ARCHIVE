import * as T from 'three/webgpu';
import { preferences } from '../../../engine/preferences';
import { Workshop, ball, cut, ease, group, pipe, sides, type XYZ } from './Workshop';

/** An award stays mounted on the cabinet, even while the winner turns the specimen.
 * The two gold branches swing out from the plinth. The foil is one instanced draw. */
export class Laurels {
  private readonly shop = new Workshop('#df9b32', '#fff1be');
  private readonly papers = new T.InstancedMesh(new T.PlaneGeometry(.046, .093), this.shop.bright, 54);
  private readonly chip = new T.Object3D();
  readonly root = this.shop.root;
  private age = 0;

  constructor() {
    const k = this.shop;
    for (const side of sides) {
      const arm = k.pivot(k.root, side * 1.36, -1.024, -.36);
      const points: XYZ[] = [];
      for (let i = 0; i <= 12; i++) {
        const a = i * .109 - .48;
        const x = (1.786 * Math.cos(a) - 1.36) * side;
        const y = 1.83 * Math.sin(a) + 1.012;
        points.push([x, y, 0]);
        if (i === 0) continue;
        for (const s of sides) {
          const leaf = group(arm, x, y, 0);
          leaf.rotation.z = side * (a + s * .684);
          leaf.rotation.y = side * .17;
          cut(leaf, s > 0 ? k.gold : k.bright, [[0, 0], [-.046, .117], [0, .261], [.052, .131]], .018);
        }
      }
      pipe(arm, k.bronze, .022, points);
      ball(arm, k.gold, .059, ...points[0]!);
      k.animate((t, _, arrival) => {
        arm.rotation.z = side * (.895 * (1 - arrival) + .008 * Math.cos(t * 1.6));
        arm.scale.setScalar(.41 + .59 * arrival);
      });
    }
    k.build();
    this.papers.frustumCulled = false;
    this.papers.material.side = T.DoubleSide;
    this.papers.instanceMatrix.setUsage(T.DynamicDrawUsage);
    for (let i = 0; i < 54; i++) {
      this.papers.setColorAt(i, new T.Color(['#ffdb6f', '#ffffff', '#ee803c'][i % 3]));
    }
    this.root.add(this.papers);
  }

  reset() { this.age = 0; }

  frame(dt: number, calm: boolean) {
    this.age = calm ? 3 : this.age + dt;
    this.shop.step(this.age, 0, ease(this.age / .862));
    const pieces = this.papers;
    pieces.visible = this.age < 2.98;
    if (!pieces.visible) return;
    let visible = 0;
    for (let i = 0; i < 54 * preferences.graphics.particles / 100; i++) {
      const t = this.age - (i % 9) * .053;
      if (t <= 0) continue;
      const speed = 5.36 + 1.71 * Math.cos(i * 5.19);
      const y = -.92 + speed * t - 3.42 * t * t;
      if (y < -1.17 || y > 2.21) continue;
      const x = (i % 2 ? 1 : -1) * (1.18 + .62 * Math.sin(i * 12.33) * t + .17 * Math.sin(i + 3.1 * t));
      const chip = this.chip;
      chip.position.set(x, y, .62 + .64 * Math.cos(i));
      chip.scale.setScalar(ease((y + 1.17) * 3) * ease((2.21 - y) * 2));
      chip.rotation.set(i - t * 4.77, t * 3.47 + i * 3, t * 5.61 + i * 7);
      chip.updateMatrix();
      pieces.setMatrixAt(visible++, chip.matrix);
    }
    pieces.count = visible;
    pieces.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.papers.dispose();
    this.shop.dispose();
  }
}
