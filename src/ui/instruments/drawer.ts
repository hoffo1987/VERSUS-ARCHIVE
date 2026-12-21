import * as THREE from 'three/webgpu';
import { DRAWER } from '../../engine/layout';
import { PIVOT } from './drawerSlide';
import { blasted, blued, brass, graphite, knurled, rubber, steel } from './finishes';
import { Assembly, clipped, disc, grow, loft, rounded, screw, type Outline } from './machining';

/** A slotted watch screw in a gold sink. The black stripe is the bottom of
 * the slot, so the two polished lips catch light independently as we lean. */
function watchScrew(parts: Assembly, x: number, y: number, z: number, turn: number) {
  parts.add(loft(disc(0.048), [
    [0.002, 0, 0.16], [0, 0.005, 0.78], [-0.005, 0.009, 1],
    [-0.01, 0.009, 0.92], [-0.014, 0.004, 0.15],
  ], { segs: 4, brush: 'along' }), brass(), x, y, z);
  parts.add(loft(disc(0.035), [[0, 0.001, 0.2], [-0.001, 0.004, 0.46]],
    { segs: 3, cap: true }), rubber(), x, y, z);
  const a = 0.22, r = 0.0296;
  const half = new THREE.Shape();
  for (let i = 0; i <= 10; i++) {
    const t = a + i * (Math.PI - 2 * a) / 10;
    if (i) half.lineTo(r * Math.cos(t), r * Math.sin(t));
    else half.moveTo(r * Math.cos(t), r * Math.sin(t));
  }
  half.closePath();
  const g = new THREE.ExtrudeGeometry(half, {
    depth: 0.006, bevelSize: 0.0028, bevelThickness: 0.0028, bevelSegments: 1,
  });
  parts.add(g.clone(), blued(), x, y, z + 0.006, turn);
  parts.add(g, blued(), x, y, z + 0.006, turn + Math.PI);
}

interface DrawerPlan {
  outline: Outline;
  depth: number;
  floor: number;
  row: number;
  pitch: number;
  first: number;
  dossier: number;
  action: number;
}

/** All pieces are milled in the tray's own coordinates. They are batched
 * into the fixed finishes of the carriage before it's put on the slide. */
export function mountDrawer(parts: Assembly, plan: DrawerPlan) {
  const { outline, depth, floor, row, pitch, first, dossier, action } = plan;
  const front = -depth / 2;
  const up = Math.PI / 2;

  // Six screws line up with the six separators between seven keys.
  const y = depth / 2 - row;
  for (let i = 0; i < 6; i++)
    watchScrew(parts, first + (i + 0.5) * pitch, y, floor, 0.16 + 0.47 * Math.sin(i * 3.8));
  for (const [x, span] of [[dossier, 1.52], [action, 0.67]] as const) {
    for (const side of [-1, 1]) {
      watchScrew(parts, x + side * span, y, floor, -0.16 + side * 0.42);
      const w = span - 0.19;
      parts.add(loft(rounded(w, 0.009, 0.003), [[0, 0, 0.3], [-0.001, 0.002, 1]],
        { cap: true, segs: 1 }), brass(), x + side * (0.105 + w / 2), y, floor);
      parts.add(loft(rounded(0.022, 0.074, 0.003), [[0, 0, 0.55], [-0.002, 0.003, 1]],
        { cap: true, segs: 1 }), brass(), x + side * 0.025, y, floor, -0.38);
    }
  }

  // Full-width, closed lower pan. The rear cut and the broader cut on
  // the nose must stay on the same side when we turn the part over.
  parts.add(loft(grow(outline, -0.05), [[0, 0, 0.52], [-0.018, 0.006, 0.67],
    [-0.039, 0.006, 0.82], [-0.045, 0.002, 0.25], [-0.057, 0.002, 0.18],
    [-0.067, 0.007, 0.52], [-0.085, 0.009, 0.67]],
  { cap: true, segs: 3 }).rotateY(Math.PI), blasted(), 0, 0, -0.34);

  for (const side of [-1, 1]) {
    // Shoes with dark inserts at the two sliding contacts under the tray.
    const sx = side * DRAWER.shoe;
    // Two bosses per shoe surround the steel pin carried by the inner
    // slide. The entire tray tips around that pin once it clears the slot.
    for (const hand of [-1, 1]) {
      const px = sx + hand * 0.173;
      const at = depth / 2 - PIVOT;
      const turn = hand * Math.PI / 2;
      parts.add(loft(disc(0.055), [
        [0, -0.039, 0.37], [0, 0.034], [-0.008, 0.039, 0.85],
        [-0.023, 0.039, 0.38], [-0.023, -0.039, 0.12],
      ], { segs: 4, brush: 'along' }).rotateY(turn), brass(), px, at, DRAWER.hingeY);
      parts.add(new THREE.BoxGeometry(0.076, 0.087, 0.052), graphite(), px, at, DRAWER.hingeY + 0.061);
    }
    parts.add(loft(clipped(0.46, 1.63, 0.062, 0.02), [
      [0, -0.01, 0.12], [0, 0.012, 0.64], [-0.018, 0.03, 1],
      [-0.041, 0.03, 0.77], [-0.051, 0.024, 0.27],
    ], { cap: true, segs: 1 }).rotateY(Math.PI), graphite(), sx, 0.021, -0.349);
    parts.add(loft(rounded(0.25, 1.27, 0.03), [[0, 0.023, 0.24], [-0.012, 0.035, 0.83]],
      { cap: true, segs: 1 }).rotateY(Math.PI), steel(), sx, 0.021, -0.349);
    for (const dx of [-0.094, 0.094])
      parts.add(loft(rounded(0.046, 1.21, 0.01), [[0, 0.032, 0.25], [-0.006, 0.041, 0.67]],
        { cap: true, segs: 1 }).rotateY(Math.PI), rubber(), sx + dx, 0.021, -0.349);
    for (const yy of [-0.695, 0.747]) {
      const pin = screw(0.037, 0.51 + side * yy, 12);
      parts.add(pin.seat.rotateY(Math.PI), brass(), sx, yy, -0.373);
      parts.add(pin.head.rotateY(Math.PI), blued(), sx, yy, -0.373);
    }
  }

  // A knurled finger pull let into two gold ferrules. A stepped channel
  // continues towards the ends. All parts stay inside the retracted lip.
  const h = -0.169;
  const fascia = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, dz = 0, dh = 0) =>
    parts.add(g.rotateX(up), mat, x, front - dz, h + dh);
  const channel = clipped(15.43, 0.194, 0.055, 0.018);
  fascia(loft(channel, [[0, -0.005, 0.4], [0, 0.008, 1], [-0.008, 0.014, 0.94],
    [-0.022, 0.014, 0.61], [-0.027, 0.005, 0.18]], { segs: 2 }), graphite(), 0);
  fascia(loft(grow(channel, -0.027), [[0, 0.005, 0.11], [-0.014, 0.003, 0.45]],
    { cap: true, segs: 2 }), rubber(), 0);
  fascia(loft(rounded(5.31, 0.154, 0.048), [[0, 0, 0.13], [0, 0.032, 0.63],
    [-0.008, 0.054, 0.97], [-0.027, 0.067, 1], [-0.052, 0.074, 1]],
  { cap: true, segs: 3 }), knurled(), 0);
  for (const side of [-1, 1]) {
    const x = side * 2.657;
    fascia(loft(clipped(0.171, 0.226, 0.028, 0.017), [[0, -0.003, 0.1],
      [0, 0.046, 0.63], [-0.011, 0.074, 1], [-0.024, 0.086, 0.84]],
    { cap: true, segs: 2 }), brass(), x);
    const pin = screw(0.035, side * 0.54, 24);
    fascia(pin.seat, graphite(), x, 0.086);
    fascia(pin.head, blued(), x, 0.086);
    for (const dy of [-0.042, 0, 0.042]) {
      const centre = dy === 0;
      fascia(loft(rounded(4.434, 0.02, 0.007),
        [[0, 0.002, 0.19], [-0.003, 0.012, 0.86], [-0.006, 0.013, 0.95]],
        { cap: true, segs: 1 }), centre ? brass() : blasted(), 5.079 * side, 0, dy);
    }
    const bolt = screw(0.043, 0.17 + side, 24);
    fascia(bolt.seat, brass(), side * 7.515, 0.006);
    fascia(bolt.head, blued(), side * 7.515, 0.006);
  }
}
