import * as THREE from 'three/webgpu';
import { DRAWER, PLINTH, TABLE, WORKS } from './layout';
import { Casework, FASCIA } from './casework';
import { ServicePanel } from './ServicePanel';
import { boundDraw } from './drawBounds';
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

/** The two louvre packs sit inside the original vent registers. Each vane is folded
 * across its width, with a bright line only along the exposed, rolled leading edge. */
export function deckVent(parts: Assembly, side: number): void {
  const { w, d, x, z, slats } = WORKS.vent;
  const xx = side * x;
  const at = WORKS.top;
  const shoulder = rounded(w, d, 0.024);
  parts.add(loft(shoulder, [
    [0.062, -0.003, 0.12], [0.061, 0.008, 0.32], [0.052, 0.017],
    [0.025, 0.018, 0.8], [0.009, 0.019], [0.002, 0.011, 0.36], [0, 0.003, 0.07],
  ], { segs: 4, brush: 'along' }), graphite(), xx, -z, at);
  parts.add(loft(shoulder, [
    [0.031, 0.017, 0.28], [0.026, 0.021], [0.018, 0.021, 0.81], [0.016, 0.016, 0.36],
  ], { segs: 4, brush: 'along' }), brass(), xx, -z, at);
  for (let k = 0; k < slats; k++) {
    const cx = xx - w / 2 + (k + 0.5) * w / slats;
    // Both banks rake towards the axis. End faces are hidden inside the returns.
    const vane = new THREE.BoxGeometry(0.068, d + 0.008, 0.009).rotateY(-side * 0.31);
    parts.add(vane, graphite(), cx, -z, at + 0.012);
    parts.add(new THREE.BoxGeometry(0.008, d + 0.004, 0.004), brass(), cx + side * 0.027, -z, at + 0.025);
  }
  for (const end of [-1, 1]) {
    const x0 = xx + end * (w / 2 + 0.042);
    const cap = screw(0.019, 0.29 * end + side, 12);
    parts.add(cap.seat, brass(), x0, -z, at + 0.017);
    parts.add(cap.head, blued(), x0, -z, at + 0.017);
  }
}

/** The recess under the keys uses the same gunmetal, gold bearing surfaces
 * and blued bolts as the shell. The opening is clear through to the stops. */
function keyboardPocket(parts: Assembly): void {
  const { w, shoe, bed, sole, ceiling, recess, homeY, hingeY } = DRAWER;
  const face = DRAWER.gate - 0.032;
  const back = recess + 0.014;
  const mid = (bed + ceiling) / 2;
  const depth = face - back;
  const width = w + 0.112;
  const h = ceiling - bed;
  const axial = (z: number) => (z + back) / 2;
  const backplate = new THREE.BoxGeometry(width, h, 0.047);
  parts.add(backplate, graphite(), 0, mid, back + 0.012);
  // Cut away the underside of the bezel with the same radius as the rim.
  parts.add(lieDown(loft(clipped(width + 0.51, depth, 0.089, 0.013), [
    [-0.061, 0, 0.31], [-0.012, 0.044, 0.51], [0, 0.054, 0.73],
    [0, 0.069, 0.5], [-0.011, bed - sole, 0.31],
  ], { segs: 2, cap: true })), graphite(), 0, sole, axial(face));
  parts.add(lieDown(loft(clipped(width + 0.39, depth - 0.12, 0.047, 0.009), [
    [-0.003, -0.003, 0.33], [-0.006, 0, 0.49],
  ], { segs: 2, cap: true }).rotateY(Math.PI)), graphite(), 0, sole, axial(face));
  // A glint under the shadow, and the two bearing beds above it.
  parts.add(loft(rounded(width + 0.11, 0.019, 0.008), [
    [0, -0.003, 0.14], [-0.003, 0.007, 0.91],
  ], { cap: true, segs: 2 }), brass(), 0, sole + 0.058, face);
  const pivot = homeY + hingeY;
  for (const sign of [-1, 1]) {
    const x = sign * (width / 2 + 0.145);
    const cheek = clipped(0.302, h + 0.064, 0.033, 0.008);
    parts.add(loft(cheek, [
      [-0.016, 0, 0.31], [0, 0.024], [0, depth - 0.041],
      [-0.064, depth + 0.074, 0.78], [-0.076, depth + 0.086],
    ], { cap: true, segs: 2 }), graphite(), x, mid, back);
    // The upper return closes the end of the blade channel. The lower
    // side plate has the outline of the running gear behind it.
    parts.add(new THREE.BoxGeometry(0.39, 0.391, 0.184),
      graphite(), sign * 8.405, -0.748, DRAWER.gate + 0.024);
    const turn = sign * Math.PI / 2;
    const px = sign * (Math.abs(x) + 0.151);
    const pz = axial(face);
    const panel = clipped(depth - 0.15, h - 0.115, 0.118, 0.016);
    const side = (part: THREE.BufferGeometry, mat: THREE.Material, out = 0, dy = 0, dz = 0) =>
      parts.add(part.rotateY(turn), mat, px + sign * out, mid + dy, pz + dz);
    side(loft(panel, [
      [0, -0.01, 0.27], [0, 0.011, 0.7], [-0.014, 0.026, 0.94],
      [-0.039, 0.026, 0.74], [-0.05, 0.01, 0.24],
    ], { cap: true, segs: 2, capAo: 0.13 }), graphite());
    side(loft(panel, [[-0.017, 0.025], [-0.02, 0.029], [-0.025, 0.029], [-0.028, 0.025]],
      { segs: 2, brush: 'along' }), brass());
    for (const end of [-1, 1]) {
      const dz = end * (depth / 2 - 0.287);
      const bush = loft(disc(0.136), [
        [0, 0.007, 0.42], [-0.014, 0.031, 0.96], [-0.04, 0.031, 0.91],
        [-0.058, 0.024, 0.22],
      ], { cap: true, segs: 5, brush: 'along' });
      side(bush, graphite(), 0, 0, dz);
      const stop = screw(0.052, end * 0.41, 24);
      side(stop.seat, brass(), 0.024, 0, dz);
      side(stop.head, blued(), 0.024, 0, dz);
    }
    for (const lift of [-0.129, 0.129]) {
      side(loft(rounded(depth - 0.958, 0.03, 0.013), [
        [0, 0.009, 0.17], [-0.004, 0.028], [-0.01, 0.028, 0.6],
      ], { segs: 2, cap: true }), brass(), 0, lift);
    }
    for (let i = -7; i <= 7; i++) {
      const vane = loft(clipped(0.044, 0.169, 0.008, 0.003), [
        [0, 0.009, 0.21], [-0.007, 0.038, 0.86], [-0.013, 0.04, 0.78],
      ], { cap: true, segs: 1 });
      side(vane.rotateZ(sign * 0.38), graphite(), 0, 0, i * 0.066);
    }
    parts.add(loft(rounded(0.046, 0.411, 0.019), [
      [0, -0.01, 0.22], [-0.006, 0.007, 0.67],
    ], { cap: true, segs: 2 }), brass(), x, mid, face + 0.086);
    parts.screws([[x, mid + 0.249], [x, mid - 0.249]], 0.042, brass(), blued(), face + 0.086, 24);
    for (const side of [-1, 1]) {
      const along = shoe * sign + side * 0.432;
      parts.add(new THREE.BoxGeometry(0.136, pivot - bed + 0.043, 1.94),
        graphite(), along, (bed + pivot + 0.043) / 2, axial(face));
      parts.add(new THREE.BoxGeometry(0.014, 0.037, 1.893), brass(), along - side * 0.064, pivot, axial(face));
    }
  }
}

function foundation(parts: Assembly, stock: Casework): void {
  const foot = TABLE.floorY + PLINTH.footH;
  const face = PLINTH.z + PLINTH.d / 2;
  const bottom = foot + 0.025;
  const h = DRAWER.sole - bottom;
  const mid = bottom + h * 0.5;
  const skirt = TABLE.maxZ + 0.03;
  // The foot rolls under the lip, over a continuous recessed amber light. A second fine
  // bead separates the base of the brushed face from the shadow line above the diffuser.
  const toe = rounded(PLINTH.footW, PLINTH.footD, 0.11);
  parts.add(lieDown(loft(toe, [
    [-0.011, -0.161, 0.21], [0.007, -0.154], [0.016, -0.149], [0.016, -0.142], [0.009, -0.137, 0.45],
    [0.01, -0.132, 0.48], [0.018, -0.126, 0.78], [0.018, -0.036, 0.87], [0.016, -0.021],
    [0.001, 0.005], [-0.016, 0.015], [-0.05, 0.015], [-0.065, 0.009], [-0.074, -0.003, 0.16],
  ], { brush: 'along' })), brass(), 0, foot, PLINTH.z);
  parts.add(lieDown(loft(toe, [[-0.01, -0.178], [-0.01, -0.158]])), stock.pilot, 0, foot, PLINTH.z);
  parts.add(lieDown(loft(rounded(PLINTH.footW - 0.14, PLINTH.footD - 0.14, 0.05), [
    [0, -0.004, 0.2], [0, 0.011, 0.9], [-0.014, 0.024, 1],
  ], { cap: true })), graphite(), 0, foot, PLINTH.z);
  for (const s of [-1, 1]) {
    const x = s * 5.61;
    const slope = s * 0.52;
    parts.add(cheek(1.47, h, 0.23, slope), graphite(), x, mid, face);
    parts.add(cheek(0.82, h - 0.21, 0.014, slope), stock.screen, x + s * 0.041, mid, face + 0.228);
    parts.add(cheek(0.037, h - 0.08, 0.031, slope), brass(), x + s * 0.59, mid, face + 0.222);
    parts.add(cheek(0.13, h - 0.02, 0.035, slope), brass(), x - s * 0.46, mid, face + 0.22);
    parts.add(cheek(0.029, h - 0.02, 0.019, slope), brass(), x - s * 0.59, mid, face + 0.226);
    for (const dy of [0.24 - h / 2, h / 2 - 0.24]) {
      const px = x + s * 0.212 + slope * dy;
      parts.add(loft(disc(0.102), [[0, 0, 0.24], [-0.009, 0.01], [-0.021, 0.012, 0.7]],
        { segs: 4, cap: true }), graphite(), px, mid + dy, face + 0.241);
      parts.screws([[px, mid + dy]], 0.049, brass(), blued(), face + 0.254, 24);
    }
    stock.radiator(parts, s);
    stock.stamp(parts, s < 0 ? 0 : 1, s * (8.31 + FASCIA.ribX) / 2, -0.678, skirt + 0.004);
    // The full grip sits just inside the retaining frame. The lower bead casts a fine line
    // of shadow on the seam, under the first shoulder of the knurl.
    const { gripX, gripY, gripW, gripH } = FASCIA;
    const curb = rounded(gripW + 0.157, gripH + 0.091, 0.049);
    parts.add(loft(curb, [
      [0, 0.002, 0.11], [-0.004, 0.021, 0.76], [-0.013, 0.034], [-0.023, 0.034, 0.9],
      [-0.033, 0.027, 0.37], [-0.036, 0.017, 0.18],
    ], { segs: 3, brush: 'along' }), graphite(), s * gripX, gripY, skirt);
    for (const edge of [-1, 1]) {
      const end = s * gripX + edge * (gripW / 2 - 0.072);
      parts.screws([[end, gripY - 0.098], [end, gripY + 0.098]], 0.015, brass(), blued(), skirt + 0.028, 24);
    }
    // Break the lower skirt at the ends of the grips. A vertical rib returns around each end.
    for (const dx of [2.59, FASCIA.ribX, 8.31]) {
      parts.add(loft(clipped(0.186, 0.525, 0.026, 0.005), [
        [0, -0.005, 0.24], [0, 0.016, 0.76], [-0.012, 0.029, 1],
      ], { cap: true, segs: 2 }), graphite(), s * dx, -0.699, skirt);
      parts.screws([[s * dx, -0.555], [s * dx, -0.826]], 0.036, brass(), blued(), skirt + 0.03, 24);
    }
    // The shallow foot rail below the cove is continuous around the corner.
    parts.add(new THREE.BoxGeometry(0.035, 0.049, 6.62), graphite(), s * (TABLE.maxX + 0.034), -0.945, 0.03);
  }
  parts.add(new THREE.BoxGeometry(2.42, h, 0.06), graphite(), 0, mid, face);
  for (const side of [-1, 1]) {
    parts.add(new THREE.BoxGeometry(0.044, h, 0.162), brass(), side * 1.18, mid, face + 0.084);
    parts.add(new THREE.BoxGeometry(0.072, h, 0.13), graphite(), side * 1.242, mid, face + 0.065);
  }
  for (let i = -7; i <= 7; i++) {
    const x = i * 0.156;
    parts.add(new THREE.BoxGeometry(0.082, h, 0.115), graphite(), x, mid, face + 0.078);
    parts.add(loft(rounded(0.038, h - 0.02, 0.013), [[0, -0.004, 0.48], [0, 0.01],
      [-0.006, 0.021]], { segs: 1, cap: true }), brass(), x, mid, face + 0.136);
  }
  parts.add(new THREE.BoxGeometry(17.2, 0.049, 0.028), graphite(), 0, -0.945, skirt);
  // Two 16-segment ranges separated by the score's centre register.
  parts.add(loft(rounded(4.895, 0.233, 0.042), [
    [0, 0.003, 0.3], [0, 0.029, 0.96], [-0.022, 0.029], [-0.035, 0.02, 0.3],
  ], { segs: 3 }), brass(), 0, WORKS.meter.y, skirt);
  const half = WORKS.meter.cells / 2;
  for (let i = -half; i <= half; i++) {
    const long = i % 4 === 0;
    const x = i * WORKS.meter.w / WORKS.meter.cells;
    parts.add(new THREE.BoxGeometry(long ? 0.019 : 0.009, long ? 0.075 : 0.034, 0.01), brass(),
      x, long ? -0.733 : -0.713, skirt + 0.002);
    if (long) parts.add(new THREE.BoxGeometry(0.034, 0.034, 0.012).rotateZ(Math.PI / 4), brass(), x, -0.809, skirt + 0.001);
  }
}

/** End covers follow the break in the apron and the two seams engraved across the top. The
 * vents clear the knurl below them and leave the full opening behind the central handle. */
function endCovers(parts: Assembly, s: number, face: number, stock: Casework): void {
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
      const bolt = screw(0.029, z + y, 24);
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
    const vent = loft(clipped(0.93, 0.284, 0.03, 0.007), [
      [0, 0.024, 0.12], [-0.007, 0.038, 0.78], [-0.018, 0.038], [-0.024, 0.03, 0.05],
    ], { cap: true, segs: 2 });
    parts.add(orient(vent), graphite(), s * face, -0.24, z);
    for (let i = -4; i <= 4; i++) {
      const vane = new THREE.BoxGeometry(0.041, 0.213, 0.022).rotateY(0.32);
      parts.add(orient(vane), graphite(), s * (face + 0.046), -0.24, z + i * 0.098);
      if (i < 4) {
        parts.add(new THREE.BoxGeometry(0.006, 0.112, 0.024), stock.pilot, s * (face + 0.033), -0.282, z + (i + 0.5) * 0.098);
      }
    }
  }
  // Fold over the handle and return down either side of the lower knurl.
  const shape = new THREE.Shape();
  const path = [[-2.578, -0.82], [-1.636, -0.444], [1.32, -0.444], [2.279, -0.82], [2.279, -0.014], [-2.578, -0.014]];
  path.forEach(([z, y], i) => i ? shape.lineTo(-s * z!, y!) : shape.moveTo(-s * z!, y!));
  shape.closePath();
  const wrap = new THREE.ExtrudeGeometry(shape, {
    depth: 0.014, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 1, curveSegments: 2,
  });
  parts.add(orient(wrap), graphite(), s * (face + 0.005));
  parts.add(new THREE.BoxGeometry(0.012, 0.031, 3.28), stock.pilot, s * (face + 0.005), -0.697, -0.155);
  parts.add(new THREE.BoxGeometry(0.016, 0.016, 3.66), brass(), s * (face + 0.007), -0.734, -0.155);
  stock.stamp(parts, s < 0 ? 2 : 3, s * (face + 0.001), -0.825, -0.155, s);
}

/**
 * The table's load-bearing and handling hardware, cut like the instruments. The knurled bars sit on
 * stand-offs screwed into the end plates. All fixed geometry shares one draw per finish.
 */
export class TableWorks {
  readonly group = new THREE.Group();
  readonly service: ServicePanel;

  constructor() {
    this.group.name = 'table-works';
    this.group.matrixAutoUpdate = false;
    const parts = new Assembly();
    const stock = new Casework();
    this.service = new ServicePanel(stock);
    this.group.add(this.service.group);
    foundation(parts, stock);
    keyboardPocket(parts);
    const face = TABLE.maxX + 0.03;
    const y = -0.24;
    const out = 0.158;
    for (const s of [-1, 1]) {
      endCovers(parts, s, face, stock);
      const back = loft(
        clipped(2.064, 0.315, 0.078, 0.012),
        [
          [0, 0.02, 0.4], [0, 0.04, 0.91], [-0.007, 0.048, 1],
          [-0.02, 0.048, 0.86], [-0.035, 0.035, 0.29],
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
        parts.add(post.rotateY(s * Math.PI / 2), brass(), s * (face + 0.035), y, z);
        const bolt = screw(0.05, s * end, 24);
        parts.add(bolt.seat.rotateY(s * Math.PI / 2), brass(), s * (face + 0.036), y, end * 0.887);
        parts.add(bolt.head.rotateY(s * Math.PI / 2), blued(), s * (face + 0.036), y, end * 0.887);
        const ferrule = loft(disc(0.078), [
          [-0.013, -0.11, 0.5], [0, -0.097], [0, -0.018], [-0.006, -0.014], [-0.006, -0.007], [0, -0.004], [-0.009, 0.011],
        ], { cap: true, segs: 5, brush: 'along' });
        parts.add(ferrule.rotateY(end > 0 ? 0 : Math.PI), brass(), s * (face + 0.035 + out), y, end * 0.81);
      }
      parts.add(new THREE.CylinderGeometry(0.061, 0.061, 1.5, 28).rotateX(Math.PI / 2), knurled(), s * (face + 0.035 + out), y, 0);
    }
    for (const m of parts.into(this.group, false)) {
      m.matrixAutoUpdate = false;
      boundDraw(m);
    }
  }
}
