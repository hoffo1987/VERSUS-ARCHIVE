import * as THREE from 'three/webgpu';
import { PLINTH, TABLE, WORKS } from './layout';
import { blued, brass, graphite, knurled } from '../ui/instruments/finishes';
import { Assembly, clipped, disc, lieDown, loft, rounded, screw, type Outline } from '../ui/instruments/machining';

/** Tapered cheeks extending from the shoe to the underside. Offset both ends of a plate in opposite
 * directions instead of rotating it, so it sits flush top and bottom. */
function cheek(w: number, h: number, depth: number, slope: number): THREE.BufferGeometry {
  const cut = Math.min(0.045, w * 0.31);
  const bevel = Math.min(0.017, w * 0.12, depth * 0.48);
  const g = loft(clipped(w, h, cut, cut * 0.16), [
    [0, 0, 0.24], [0, depth - bevel, 0.78], [-bevel, depth, 1], [-bevel * 1.8, depth, 0.94],
  ], { cap: true, segs: 2 });
  return g.applyMatrix4(new THREE.Matrix4().makeShear(0, 0, slope, 0, 0, 0));
}

/** Flush with the deck at the inside lip, with a bright shoulder and a recessed outside bead.
 * The two profiles share the plan of the plate corner, including through the dark reveal. */
export function deckFrame(parts: Assembly, x: number, z: number, w: number, d: number): void {
  const profile = rounded(w, d, 0.06);
  parts.add(loft(profile, [
    [0.081, -0.003, 0.12], [0.077, 0.005, 0.4], [0.068, 0.006, 0.24], [0.057, 0.006, 0.05],
    [0.011, 0.005, 0.04], [0.007, 0.006, 0.2], [0.004, 0.006, 0.1],
  ], { segs: 8, brush: 'along' }), graphite(), x, -z, WORKS.top);
  parts.add(loft(profile, [
    [0.064, 0.004, 0.24], [0.062, 0.011, 0.81], [0.058, 0.015], [0.05, 0.015, 0.85],
    [0.046, 0.011, 0.52], [0.042, 0.011, 0.48], [0.03, 0.02], [0.019, 0.02, 0.9],
    [0.012, 0.014, 0.62], [0.012, 0.004, 0.18],
  ], { segs: 8, brush: 'along' }), brass(), x, -z, WORKS.top);
}

/** One mitred bead round the chassis. The return is rolled at the corners, not four intersecting bars. */
export function perimeterRail(parts: Assembly, back: number, front: number): void {
  const w = TABLE.maxX - TABLE.minX - 0.44;
  const profile = rounded(w, front - back, 0.145);
  parts.add(loft(profile, [
    [0.024, -0.002, 0.12], [0.02, 0.005, 0.58], [0.013, 0.01], [0.006, 0.011, 0.83],
    [-0.002, 0.011, 0.74], [-0.011, 0.008, 1], [-0.017, 0.002, 0.37], [-0.018, -0.002, 0.16],
  ], { segs: 7, brush: 'along' }), brass(), 0, -(front + back) / 2, WORKS.top);
}

/** The lower assembly has no shadow draw. All of it sits in the shadow of the top casting. */
function foundation(parts: Assembly): void {
  const foot = TABLE.floorY + PLINTH.footH;
  const face = PLINTH.z + PLINTH.d / 2;
  const bottom = foot + 0.025;
  const h = TABLE.bottomY - bottom;
  const mid = bottom + h * 0.5;
  const skirt = TABLE.maxZ + 0.03;
  // Narrow brass line on the rolled edge of the foot. The central landing remains graphite.
  parts.add(lieDown(loft(rounded(PLINTH.footW, PLINTH.footD, 0.11), [
    [0.018, -0.15, 0.47], [0.018, -0.026, 0.8], [0, 0.006], [-0.032, 0.014], [-0.066, 0.014], [-0.074, -0.003, 0.16],
  ], { brush: 'along' })), brass(), 0, foot, PLINTH.z);
  parts.add(lieDown(loft(rounded(PLINTH.footW - 0.14, PLINTH.footD - 0.14, 0.05), [
    [0, -0.004, 0.2], [0, 0.011, 0.9], [-0.014, 0.024, 1],
  ], { cap: true })), graphite(), 0, foot, PLINTH.z);
  for (const s of [-1, 1]) {
    const x = s * 5.61;
    const slope = s * 0.52;
    parts.add(cheek(1.47, h, 0.23, slope), graphite(), x, mid, face);
    parts.add(cheek(0.13, h - 0.02, 0.035, slope), brass(), x - s * 0.46, mid, face + 0.22);
    parts.add(cheek(0.029, h - 0.02, 0.019, slope), brass(), x - s * 0.59, mid, face + 0.226);
    for (const dy of [-0.78, 0.78]) parts.screws([[x + s * 0.38 + slope * dy, mid + dy]], 0.055, brass(), blued(), face + 0.232);
    // Break the lower skirt at the ends of the grips. A vertical rib returns around each end.
    for (const dx of [2.59, 7.54, 8.31]) {
      parts.add(loft(clipped(0.186, 0.525, 0.026, 0.005), [
        [0, -0.005, 0.24], [0, 0.016, 0.76], [-0.012, 0.029, 1],
      ], { cap: true, segs: 2 }), graphite(), s * dx, -0.699, skirt);
      parts.screws([[s * dx, -0.565], [s * dx, -0.84]], 0.028, brass(), blued(), skirt + 0.03);
    }
    // The shallow foot rail below the cove is continuous around the corner.
    parts.add(new THREE.BoxGeometry(0.035, 0.048, 6.62), graphite(), s * (TABLE.maxX + 0.034), -0.925, 0.03);
  }
  parts.add(new THREE.BoxGeometry(2.42, h, 0.06), graphite(), 0, mid, face);
  for (let i = -7; i <= 7; i++) {
    const x = i * 0.156;
    parts.add(new THREE.BoxGeometry(0.082, h, 0.115), graphite(), x, mid, face + 0.078);
    parts.add(new THREE.BoxGeometry(0.024, h, 0.018), brass(), x, mid, face + 0.138);
  }
  parts.add(new THREE.BoxGeometry(17.2, 0.048, 0.028), graphite(), 0, -0.925, skirt);
}

/** End covers follow the break in the apron and the two seams engraved across the top. The
 * vents clear the knurl below them and leave the full opening behind the central handle. */
function endCovers(parts: Assembly, s: number, face: number): void {
  const orient = (g: THREE.BufferGeometry) => g.rotateY(s * Math.PI / 2);
  const plate = (points: [number, number][]): void => {
    const shape: Outline = points.map(([z, y]) => ({ x: -s * z, y, r: 0.024 }));
    if (s > 0) shape.reverse();
    parts.add(orient(loft(shape, [
      [0, -0.003, 0.08], [-0.004, 0.014, 0.44], [-0.019, 0.027, 1], [-0.029, 0.027, 0.84],
      [-0.038, 0.024, 0.52], [-0.052, 0.024, 0.65],
    ], { cap: true, segs: 3 })), graphite(), s * face);
  };
  plate([[-3.43, -0.888], [-2.55, -0.888], [-2.55, -0.026], [-3.35, -0.026], [-3.43, -0.112]]);
  plate([[2.248, -0.888], [3.28, -0.888], [3.28, -0.405], [2.905, -0.026], [2.248, -0.026]]);
  for (const z of [-2.717, 2.415]) {
    for (const y of [-0.16, -0.744]) {
      const bolt = screw(0.029, z + y);
      parts.add(orient(bolt.seat), brass(), s * (face + 0.024), y, z);
      parts.add(orient(bolt.head), blued(), s * (face + 0.024), y, z);
    }
    // Break the uniform highlight into a raised rim and a dark recess.
    const band = z < 0 ? -3.081 : 2.82;
    for (let i = 0; i < 3; i++) {
      const rib = loft(rounded(0.418, 0.043, 0.017), [
        [0, 0.023, 0.3], [-0.004, 0.029, 1], [-0.009, 0.029, 0.42], [-0.013, 0.025, 0.04],
      ], { cap: true, segs: 2 });
      parts.add(orient(rib), graphite(), s * face, -0.5 + i * 0.102, band);
    }
  }
  for (const z of [-1.72, 1.59]) {
    const vent = loft(clipped(0.886, 0.216, 0.03, 0.007), [
      [0, 0, 0.12], [-0.007, 0.015, 0.78], [-0.018, 0.015], [-0.024, 0.006, 0.05],
    ], { cap: true, segs: 2 });
    parts.add(orient(vent), graphite(), s * face, -0.24, z);
    for (let i = -4; i <= 4; i++) {
      const vane = new THREE.BoxGeometry(0.041, 0.156, 0.018).rotateY(0.32);
      parts.add(orient(vane), graphite(), s * (face + 0.015), -0.24, z + i * 0.089);
    }
  }
}

/**
 * The table's load-bearing and handling hardware, cut like the instruments. The knurled bars sit on
 * stand-offs screwed into the end plates. Bolts, flutes and the entire plinth share the same four draws.
 */
export class TableWorks {
  readonly group = new THREE.Group();

  constructor() {
    this.group.name = 'table-works';
    this.group.matrixAutoUpdate = false;
    const parts = new Assembly();
    foundation(parts);
    const face = TABLE.maxX + 0.03;
    const y = -0.24;
    const out = 0.13;
    for (const s of [-1, 1]) {
      endCovers(parts, s, face);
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
      for (const end of [-1, 1]) {
        const z = end * 0.72;
        const post = loft(disc(0.08), [
          [0, 0, 0.3], [0, 0.012], [-0.009, 0.022], [-0.026, 0.022, 0.6],
          [-0.044, 0.041], [-0.044, out - 0.008], [-0.034, out],
        ], { segs: 5, brush: 'along' });
        parts.add(post.rotateY(s * Math.PI / 2), brass(), s * (face + 0.017), y, z);
        const bolt = screw(0.034, s * end);
        parts.add(bolt.seat.rotateY(s * Math.PI / 2), brass(), s * (face + 0.018), y, end * 0.869);
        parts.add(bolt.head.rotateY(s * Math.PI / 2), blued(), s * (face + 0.018), y, end * 0.869);
        const ferrule = loft(disc(0.052), [
          [-0.013, -0.11, 0.5], [0, -0.097], [0, -0.018], [-0.006, -0.014], [-0.006, -0.007], [0, -0.004], [-0.009, 0.011],
        ], { cap: true, segs: 5, brush: 'along' });
        parts.add(ferrule.rotateY(end > 0 ? 0 : Math.PI), brass(), s * (face + 0.017 + out), y, end * 0.81);
      }
      parts.add(new THREE.CylinderGeometry(0.037, 0.037, 1.5, 28).rotateX(Math.PI / 2), knurled(), s * (face + 0.017 + out), y, 0);
    }
    for (const m of parts.into(this.group, false)) m.matrixAutoUpdate = false;
  }
}
