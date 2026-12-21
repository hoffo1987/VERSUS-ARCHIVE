import * as THREE from 'three/webgpu';
import { CATEGORIES } from '../config/categories';
import { DEVICE } from './device';
import { PEDESTAL, SLOT_WELL, TABLE, WORKS, panelBounds, registerPosition, slotCenter, type PlayerId } from './layout';
import { FONT_COND, FONT_MONO } from './textures';

/**
 * What is cut, etched and printed on the table's top, drawn once at boot.
 *
 * **The marks** (`tableMarks`): one map over the whole top, read by the chassis and by the decks at their own world
 * position. The sloping edge is packed into eight tiles of higher resolution. Three channels, three trades:
 *   R  grooves   cut with a mill: the bezel rings round the pedestal, seams. Dark, with a lit edge;
 *   G  etching   a laser's frosted mark on the gunmetal, graphite silk-screen on the cream: graduations, rulers,
 *                crop marks, legends, small type;
 *   B  enamel    colour let into the surface: the seat's on its side of the table, brass in the middle.
 * Everything on it is a measure or a name of something that is really there (the wells and their order, the
 * pedestal's angles, the vents, the score rail): a drawing an engineer would have put on the part.
 *
 * **The wear** (`tableWear`): a tile of what use leaves on any surface. R the grease of hands (wiped smears, a
 * fingerprint or two), G hairline scratches, B dust. The materials read it into their roughness: under a lamp that
 * moves, it is the difference between a rendering and a thing.
 */

/** The rectangle of the world the marks cover (x, z), and its size. */
export const MARKS_AREA = { x0: TABLE.minX, z0: TABLE.minZ, w: TABLE.maxX - TABLE.minX, d: TABLE.maxZ - TABLE.minZ } as const;
export const APRON_PRINT = {
  centre: (TABLE.chamferZ + TABLE.maxZ) * 0.5,
  scale: MARKS_AREA.w / 8 / WORKS.point.pitch,
  z: TABLE.chamferZ + 0.074,
} as const;
/** World size of one repeat of the wear tile. */
export const WEAR_TILE = 1.9;

const FONT_WIDE = "'Archivo Variable', 'Syne', sans-serif";
const TAU = Math.PI * 2;

type Channel = 'cut' | 'etch' | 'enamel';
const ink = (c: Channel, v: number): string => {
  const k = Math.round(THREE.MathUtils.clamp(v, 0, 1) * 255);
  return c === 'cut' ? `rgb(${k},0,0)` : c === 'etch' ? `rgb(0,${k},0)` : `rgb(0,0,${k})`;
};

/** A pen that draws in world units (x to the right, z towards the front) on a canvas laid over `MARKS_AREA`. */
class Pen {
  readonly s: number;

  constructor(readonly g: CanvasRenderingContext2D, width: number) {
    this.s = width / MARKS_AREA.w;
    g.lineCap = 'butt';
    g.lineJoin = 'round';
  }

  private px(x: number): number {
    return (x - MARKS_AREA.x0) * this.s;
  }

  private pz(z: number): number {
    return (z - MARKS_AREA.z0) * this.s;
  }

  private stroke(c: Channel, v: number, width: number): void {
    this.g.strokeStyle = ink(c, v);
    // never thinner than the map can hold
    this.g.lineWidth = Math.max(1.6, width * this.s);
    this.g.stroke();
  }

  line(x0: number, z0: number, x1: number, z1: number, width: number, c: Channel = 'etch', v = 0.7): void {
    const g = this.g;
    g.beginPath();
    g.moveTo(this.px(x0), this.pz(z0));
    g.lineTo(this.px(x1), this.pz(z1));
    this.stroke(c, v, width);
  }

  circle(x: number, z: number, r: number, width: number, c: Channel = 'etch', v = 0.7, a0 = 0, a1 = TAU): void {
    const g = this.g;
    g.beginPath();
    g.arc(this.px(x), this.pz(z), r * this.s, a0, a1);
    this.stroke(c, v, width);
  }

  /** A rounded rectangle about (x, z): outlined `width` wide, or filled when `width` is 0. */
  box(x: number, z: number, w: number, d: number, r: number, width: number, c: Channel = 'etch', v = 0.7): void {
    const g = this.g;
    g.beginPath();
    g.roundRect(this.px(x - w / 2), this.pz(z - d / 2), w * this.s, d * this.s, r * this.s);
    if (width > 0) this.stroke(c, v, width);
    else {
      g.fillStyle = ink(c, v);
      g.fill();
    }
  }

  /**
   * Type `size` high (world units, cap height ≈ 0.7 of it) at (x, z). `rot` turns it; `squash` flattens it along
   * its height (what lies on the sloping front is seen from above stretched by as much).
   */
  text(
    str: string,
    x: number,
    z: number,
    size: number,
    o: { c?: Channel; v?: number; align?: CanvasTextAlign; rot?: number; font?: string; weight?: number | string; track?: number; squash?: number; outline?: number } = {},
  ): void {
    const g = this.g;
    const px = size * this.s;
    g.save();
    g.translate(this.px(x), this.pz(z));
    if (o.rot) g.rotate(o.rot);
    if (o.squash) g.scale(1, o.squash);
    g.font = `${o.weight ?? 700} ${px.toFixed(1)}px ${o.font ?? FONT_MONO}`;
    g.letterSpacing = `${((o.track ?? 0.06) * px).toFixed(1)}px`;
    g.textAlign = o.align ?? 'center';
    g.textBaseline = 'middle';
    if (o.outline) {
      g.strokeStyle = ink(o.c ?? 'etch', o.v ?? 0.7);
      g.lineWidth = Math.max(1.6, o.outline * this.s);
      g.strokeText(str, 0, 0);
    } else {
      g.fillStyle = ink(o.c ?? 'etch', o.v ?? 0.7);
      g.fillText(str, 0, 0);
    }
    g.restore();
  }

  /** Ticks across a line from (x0, z0) to (x1, z1), one every `step`; every `major`-th is longer. */
  ruler(x0: number, z0: number, x1: number, z1: number, step: number, major: number, short: number, long: number, v = 0.5): void {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const n = Math.floor(len / step + 1e-6);
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    for (let i = 0; i <= n; i++) {
      const big = i % major === 0;
      const l = big ? long : short;
      const x = x0 + ux * i * step;
      const z = z0 + uz * i * step;
      // across the line, to its left
      this.line(x, z, x + uz * l, z - ux * l, big ? 0.008 : 0.005, 'etch', big ? v * 1.3 : v);
    }
  }

  dot(x: number, z: number, r: number, c: Channel = 'etch', v = 0.6): void {
    const g = this.g;
    g.beginPath();
    g.arc(this.px(x), this.pz(z), Math.max(1.1, r * this.s), 0, TAU);
    g.fillStyle = ink(c, v);
    g.fill();
  }

  /** A crop mark: the two strokes of a corner at (x, z), opening towards (sx, sz). */
  crop(x: number, z: number, sx: number, sz: number, len: number, v = 0.55): void {
    this.line(x, z, x + sx * len, z, 0.007, 'etch', v);
    this.line(x, z, x, z + sz * len, 0.007, 'etch', v);
  }
}

/* ── the chassis ─────────────────────────────────────────────────────── */

function chassis(p: Pen): void {
  const { x: px, z: pz } = PEDESTAL;

  // the pedestal's bezel: two milled rings, and between them a circle divided in degrees
  p.circle(px, pz, 1.487, 0.013, 'cut', 0.85);
  p.circle(px, pz, 1.632, 0.013, 'cut', 0.85);
  for (let a = 0; a < 360; a += 2) {
    const r = (a * Math.PI) / 180;
    const ten = a % 10 === 0;
    const r0 = ten ? 1.52 : 1.54;
    const r1 = ten ? 1.602 : 1.578;
    p.line(px + Math.cos(r) * r0, pz + Math.sin(r) * r0, px + Math.cos(r) * r1, pz + Math.sin(r) * r1, ten ? 0.009 : 0.005, 'etch', ten ? 0.85 : 0.55);
  }
  // its cardinal marks in the middle's own colour, and the angles that fit between the decks
  for (const a of [90, 270]) {
    const r = (a * Math.PI) / 180;
    p.line(px + Math.cos(r) * 1.505, pz + Math.sin(r) * 1.505, px + Math.cos(r) * 1.615, pz + Math.sin(r) * 1.615, 0.02, 'enamel', 0.95);
  }
  for (const a of [60, 120, 240, 300]) {
    const r = (a * Math.PI) / 180;
    p.text(String((a + 90) % 360).padStart(3, '0'), px + Math.cos(r) * 1.735, pz + Math.sin(r) * 1.735, 0.075, { v: 0.75, rot: r + Math.PI / 2 * (Math.sin(r) > 0 ? -1 : 1) });
  }

  // the plaque: crop marks at the corners of its step, its reference under it
  const q = WORKS.plaque;
  const hw = 1.601;
  const hd = q.d / 2 + 0.17;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) p.crop(sx * hw, q.z + sz * hd, sx, sz, 0.054, 0.7);
  p.text('CAVEAU 07  ·  ARCHIVIO CINETICO  ·  TAVOLO DI CONFRONTO', 0, q.z + hd + 0.055, 0.055, { v: 0.6, track: 0.16 });

  // Datum at the back of the dial. Two interrupted arcs, one on either side of the
  // centreline of the vault, and a pair of bisecting enamelled marks.
  const north = -2.732;
  for (const sign of [-1, 1]) {
    const a = sign < 0 ? Math.PI : 0;
    for (const r of [0.252, 0.293]) p.circle(0, north, r, 0.014, 'cut', 0.91, a - 1.43, a + 1.43);
    for (let i = -5; i <= 5; i++) {
      const t = a + i * Math.PI / 12;
      const r = i % 2 === 0 ? 0.235 : 0.212;
      p.line(Math.cos(t) * 0.188, north + Math.sin(t) * 0.188, Math.cos(t) * r, north + Math.sin(t) * r, 0.009, 'etch', 0.85);
    }
    const x = sign * 0.066;
    p.line(x - 0.039, north + 0.097, x + 0.039, north - 0.097, 0.068, 'enamel', 1);
    p.line(sign * 0.36, north, sign * 1.57, north, 0.022, 'cut', 1);
    p.line(sign * 0.36, north + 0.03, sign * 1.57, north + 0.03, 0.007, 'etch', 0.71);
    for (const off of [-1, 1]) {
      p.line(sign * 1.57, north, sign * 1.73, north + 0.16 * off, 0.022, 'cut', 1);
      p.line(sign * 1.73, north + 0.16 * off, sign * 1.9, north + 0.16 * off, 0.022, 'cut', 1);
      p.circle(sign * 1.93, north + 0.16 * off, 0.032, 0.012, 'enamel', 0.84);
    }
    p.text(sign < 0 ? 'ARCHIVIO' : 'CINETICO', sign * 0.92, north - 0.131, 0.101,
      { v: 0.94, font: FONT_WIDE, weight: 750, track: 0.23 });
    for (let j = 0; j < 17; j++) {
      const x = sign * (0.53 + 0.05 * j);
      p.line(x, north + 0.117, x, north + (j % 4 === 0 ? 0.188 : 0.158), 0.01, 'etch', j % 4 === 0 ? 0.95 : 0.5);
    }
    for (let i = 0; i < 2; i++) {
      p.box(sign * (1.603 + i * 0.032), 1.91, 0.013, 1.144, 0.006, 0, i ? 'cut' : 'etch', i ? 0.93 : 0.48);
    }
  }

  const v = WORKS.vent;
  for (const s of [-1, 1]) {
    // Return seams continue down the end of the chassis. The inner shoulder has a narrow relieved
    // land and a witness mark on each end, just like the register around the print on the cream.
    const end = TABLE.maxX - 0.83;
    for (const sideZ of [-1, 1]) {
      const z = sideZ < 0 ? -3.2 : 2.898;
      p.line(s * end, z, s * end, z - sideZ * 0.4, 0.018, 'cut', 0.96);
      p.line(s * end, z - sideZ * 0.4, s * (end + 0.25), z - sideZ * 0.65, 0.018, 'cut', 0.96);
      p.line(s * (end + 0.25), z - sideZ * 0.65, s * 8.36, z - sideZ * 0.65, 0.018, 'cut', 0.96);
    }
    p.line(s * 8.265, -2.52, s * 8.265, 2.226, 0.016, 'cut', 0.74);
    p.line(s * 8.297, -2.52, s * 8.297, 2.226, 0.006, 'etch', 0.55);
    p.text('AERAZIONE', s * v.x, v.z - v.d / 2 - 0.115, 0.055, { v: 0.55, track: 0.2 });
    // the top is made of plates: a joint runs along the back margin and one along the front, which is cut again
    // at either end of the side's name
    const seamBack = v.z + v.d / 2 + 0.115;
    p.line(s * 1.78, seamBack, s * 7.7, seamBack, 0.018, 'cut', 0.9);
    // Vent register, exactly one notch for each of the fifteen vanes.
    for (let i = 0; i < v.slats; i++) {
      const x = s * (v.x - v.w / 2 + (i + 0.5) * v.w / v.slats);
      p.line(x, seamBack - 0.014, x, seamBack + 0.023, 0.014, 'etch', 0.83);
    }
    const counter = WORKS.counter;
    p.box(s * counter.x, counter.z, counter.w + 0.027, counter.d + 0.027, 0.072, 0.017, 'cut', 0.98);
    const seamFront = 2.535;
    p.line(s * 1.78, seamFront, s * 7.7, seamFront, 0.011, 'cut', 0.8);
    for (const x of [3.2, 6.14]) {
      p.line(s * x, seamFront, s * x, TABLE.chamferZ - 0.06, 0.019, 'cut', 0.92);
      for (const side of [-1, 1]) p.box(s * x + side * 0.074, 2.713, 0.029, 0.185, 0.014, 0, 'cut', 0.97);
    }

    // the flank's margin: a rule in tenths down its length, the side's name along it, a square of its colour
    const side = s < 0 ? 0 : 1;
    const b = panelBounds(side as PlayerId);
    const edge = s < 0 ? b.x0 : b.x1;
    const rx = edge + s * 0.5;
    if (s < 0) p.ruler(rx, 2.3, rx, -2.4, 0.1, 5, 0.035, 0.075, 0.45);
    else p.ruler(rx, -2.4, rx, 2.3, 0.1, 5, 0.035, 0.075, 0.45);
    p.text(s < 0 ? 'LATO A  ·  SEDI 01–07' : 'LATO B  ·  SEDI 01–07', edge + s * 0.36, -0.05, 0.066, { v: 0.6, rot: s * (Math.PI / 2), track: 0.18 });
    for (const z of [-2.25, 2.15]) p.box(edge + s * 0.36, z, 0.055, 0.055, 0.008, 0, 'enamel', 0.95);
    for (const end of [-1, 1]) {
      const z = end > 0 ? 2.61 : -2.94;
      p.circle(s * 8.08, z, 0.113, 0.011, 'cut', 0.96);
      p.circle(s * 8.08, z, 0.141, 0.01, 'etch', 0.77, -0.3 + end * Math.PI / 2, 0.3 + end * Math.PI / 2);
      for (let j = 0; j < 5; j++) {
        const x = s * (7.238 + j * 0.081);
        p.line(x, z + 0.069, x + s * 0.062, z - 0.069, 0.027, 'cut', 0.92);
        p.line(x, z + 0.077, x + s * 0.062, z - 0.061, 0.008, 'etch', 0.53);
      }
    }

    // the front margin, inside of the side's name: a serial in bars, its number
    const sx0 = s * 1.95;
    for (let i = 0, x = 0; x < 0.82; i++) {
      const w = 0.012 + 0.018 * (((i * 7919) % 5) / 4);
      if (i % 2 === 0) p.box(sx0 + s * (x + w / 2), 2.655, w, 0.13, 0, 0, 'etch', 0.6);
      x += w + 0.006;
    }
    p.text(s < 0 ? 'N° 0007 / A' : 'N° 0007 / B', sx0 + s * 0.41, 2.795, 0.06, { v: 0.6, track: 0.14 });
    // outside of it: the score rail is just below
    p.text('SEGNAPUNTI', s * 6.85, 2.67, 0.06, { v: 0.6, track: 0.2 });
    for (let k = 0; k < 3; k++) {
      const cx = s * (6.72 + k * 0.13);
      p.line(cx - 0.035, 2.76, cx, 2.795, 0.008, 'etch', 0.6);
      p.line(cx, 2.795, cx + 0.035, 2.76, 0.008, 'etch', 0.6);
    }

  }
  // Two identical rows. Share the digits and give each its own patch of the sloping front,
  // including the ruled witnesses on either side. A single tap of the same top map in marksAt.
  const { centre: z, scale: k } = APRON_PRINT;
  for (let i = 0; i < 8; i++) {
    const x = MARKS_AREA.x0 + (i + 0.5) * MARKS_AREA.w / 8;
    if (i === 7) {
      p.text('TURNO', x, z, 0.082 * k, { v: 0.94, squash: 0.72, track: 0.25 });
      continue;
    }
    p.text(String(i + 1), x, z, 0.102 * k, { v: 1, squash: 0.72, font: FONT_COND, weight: 650 });
    for (const sign of [-1, 1]) {
      p.line(x + sign * 0.072 * k, z, x + sign * 0.211 * k, z, 0.005 * k, 'etch', 0.48);
      p.box(x + sign * 0.23 * k, z, 0.01 * k, 0.019 * k, 0, 0, 'etch', 0.67);
    }
  }
}

/* ── the decks ───────────────────────────────────────────────────────── */

function deck(p: Pen, player: PlayerId): void {
  const b = panelBounds(player);
  const s = player === 0 ? -1 : 1;
  const inner = player === 0 ? b.x1 : b.x0;
  const outer = player === 0 ? b.x0 : b.x1;
  const hw = SLOT_WELL.W / 2 + 0.058;
  const hd = SLOT_WELL.H / 2 + 0.058;

  for (const [from, to] of [[b.z0, WORKS.seamZ], [WORKS.seamZ, b.z1]] as const) {
    p.box((inner + outer) / 2, (from + to) / 2, b.x1 - b.x0 - 0.105, to - from - 0.084, 0.073, 0.011, 'cut', 0.62);
    for (const x of [b.x0 + 0.16, b.x1 - 0.16]) {
      for (const z of [from + (from === b.z0 ? 0.16 : 0.11), to - (to === b.z1 ? 0.16 : 0.11)]) {
        p.circle(x, z, 0.06, 0.012, 'cut', 0.86);
      }
    }
  }
  // each dock: crop marks at its upper corners, a centre tick on each flank, its axis over it
  for (let i = 0; i < 7; i++) {
    const c = slotCenter(player, i);
    for (const sx of [-1, 1]) {
      p.crop(c.x + sx * (hw + 0.03), c.z - hd - 0.037, sx, -1, 0.048, 0.79);
      p.line(c.x + sx * (hw + 0.022), c.z, c.x + sx * (hw + 0.064), c.z, 0.012, 'etch', 0.76);
    }
    p.box(c.x, c.z - hd - 0.055, 0.229, 0.046, 0.016, 0.011, 'cut', 0.85);
    p.box(c.x, c.z - hd - 0.055, 0.185, 0.023, 0.004, 0, 'enamel', 0.98);
    // Cup and countersink revolving around the real indicator. Keep the caption's ink clear of both.
    p.circle(c.x + SLOT_WELL.W * 0.5 - 0.06, c.z + SLOT_WELL.H * 0.5 + 0.14, 0.061, 0.009, 'cut', 0.78);
    if (i !== 3 && i !== 6) {
      const split = c.x - s * 0.71;
      const z = i < 4 ? WORKS.seamZ : b.z1;
      p.line(split, z, split, z - 0.224, 0.011, 'cut', 0.74);
      p.dot(split + s * 0.061, z - 0.087, 0.016, 'etch', 0.71);
    }
  }

  // rules in tenths along the back and the front edge, and the rows' names beside them
  const [left, right] = [b.x0 + 0.34, b.x1 - 0.34];
  p.ruler(left, b.z0 + 0.075, right, b.z0 + 0.075, 0.1, 5, 0.03, 0.06, 0.4);
  p.ruler(right, b.z1 - 0.075, left, b.z1 - 0.075, 0.1, 5, 0.03, 0.06, 0.4);
  const name = player === 0 ? 'SQUADRA A' : 'SQUADRA B';
  p.text(`${name}  ·  FILA 1  ·  SEDI 01–04`, inner + s * 0.36, b.z0 + 0.15, 0.06, { v: 0.5, align: player === 0 ? 'right' : 'left', track: 0.14 });
  p.text('FILA 2  ·  SEDI 05–07', inner + s * 0.36, b.z1 - 0.13, 0.06, { v: 0.5, align: player === 0 ? 'right' : 'left', track: 0.14 });

  // beside the front row, towards the pedestal: the order of the seven, as it is cut in the deck
  const lx = inner + s * 0.43;
  p.box(lx - 0.032, 1.135, 0.674, 1.777, 0.095, 0.014, 'cut', 0.71);
  CATEGORIES.forEach((cat, i) => {
    const { x, z } = registerPosition(player, i);
    p.circle(x, z, 0.036, 0.012, 'cut', 1);
    p.text(String(i + 1).padStart(2, '0'), lx - 0.093, z, 0.112, { v: 0.87, font: FONT_COND, weight: 600, align: 'right', track: 0.02 });
    p.text(cat.code, lx - 0.049, z, 0.094, { v: 0.82, align: 'left', track: 0.11 });
    p.line(lx - 0.23, z + 0.1, lx + 0.22, z + 0.1, 0.007, 'etch', 0.42);
  });
  p.box(lx - 0.01, 0.36, 0.46, 0.024, 0, 0, 'enamel', 0.96);

  // beside it on the other flank: the seat's numeral, in outline, over a bar of its colour
  const ox = outer - s * 0.5;
  p.box(ox, 1.114, 0.705, 1.773, 0.093, 0.014, 'cut', 0.76);
  p.box(ox, 1.074, 0.642, 0.948, 0.08, 0.011, 'cut', 0.52);
  for (const sign of [-1, 1]) {
    const x = ox + sign * 0.119;
    p.line(x, 0.451, x + sign * 0.139, 0.451, 0.011, 'cut', 0.84);
    p.line(x, 0.466, x + sign * 0.139, 0.466, 0.007, 'etch', 0.35);
  }
  p.box(ox, 0.451, 0.098, 0.098, player === 0 ? 0.012 : 0.049, 0, 'enamel', 0.95);
  const number = player === 0 ? '1' : '2';
  const style = { font: FONT_WIDE, weight: '850 expanded', track: 0 };
  p.text(number, ox, 1.063, 0.84, { ...style, c: 'enamel', v: 0.104 });
  p.text(number, ox, 1.063, 0.84, { ...style, c: 'cut', v: 0.99, outline: 0.024 });
  p.text(number, ox, 1.072, 0.84, { ...style, v: 0.49, outline: 0.009 });
  p.box(ox, 1.68, 0.52, 0.036, 0, 0, 'enamel', 0.95);
  p.text(player === 0 ? 'VERMIGLIO' : 'COBALTO', ox, 1.82, 0.076, { v: 0.83, track: 0.17 });
  // a field of dots thinning out towards the edge, as on a proof sheet
  for (let iz = 0; iz < 3; iz++) {
    for (let ix = 0; ix < 7; ix++) p.dot(ox - 0.24 + ix * 0.08, 2.075 + iz * 0.069, 0.013 * (1 - iz / 5), 'etch', 0.51);
  }
}

let marks: THREE.CanvasTexture | null = null;

/** The marks of the table's top (R grooves, G etching / silk-screen, B enamel), over `MARKS_AREA`. */
export function tableMarks(): THREE.CanvasTexture {
  if (marks) return marks;
  const W = DEVICE.handheld ? 2048 : 4096;
  const H = Math.round((W * MARKS_AREA.d) / MARKS_AREA.w);
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  // each trade adds to its own channel
  g.globalCompositeOperation = 'lighter';
  const pen = new Pen(g, W);
  chassis(pen);
  deck(pen, 0);
  deck(pen, 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 16;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.name = 'table:marks';
  t.needsUpdate = true;
  marks = t;
  return t;
}

/* ── the wear ────────────────────────────────────────────────────────── */

/** A small deterministic generator: the table wears the same on every boot. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let wear: THREE.CanvasTexture | null = null;

/** The wear of a used surface, tileable (R smears and fingerprints, G hairline scratches, B dust). */
export function tableWear(): THREE.CanvasTexture {
  if (wear) return wear;
  const S = DEVICE.handheld ? 512 : 1024;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d');
  if (!g) throw new Error('2D canvas unavailable');
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.globalCompositeOperation = 'lighter';
  const rnd = seeded(7);
  const k = S / 1024;
  /** Draw at (x, y) and wherever the tile repeats it. */
  const wrapped = (x: number, y: number, reach: number, draw: () => void): void => {
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        if (x + ox < -reach || x + ox > S + reach || y + oy < -reach || y + oy > S + reach) continue;
        g.save();
        g.translate(x + ox, y + oy);
        draw();
        g.restore();
      }
    }
  };

  // grease: soft smears where a hand rested, long strokes where a cloth passed
  for (let i = 0; i < 46; i++) {
    const r = (40 + rnd() * 130) * k;
    const a = 0.05 + rnd() * 0.13;
    const sx = 0.5 + rnd();
    const rot = rnd() * TAU;
    wrapped(rnd() * S, rnd() * S, r * 1.6, () => {
      g.rotate(rot);
      g.scale(sx, 1);
      const grad = g.createRadialGradient(0, 0, 0, 0, 0, r);
      grad.addColorStop(0, `rgba(255,0,0,${a})`);
      grad.addColorStop(0.6, `rgba(255,0,0,${a * 0.5})`);
      grad.addColorStop(1, 'rgba(255,0,0,0)');
      g.fillStyle = grad;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
    });
  }
  for (let i = 0; i < 16; i++) {
    const len = (260 + rnd() * 420) * k;
    const bend = (rnd() - 0.5) * 160 * k;
    const w = (18 + rnd() * 44) * k;
    const a = 0.03 + rnd() * 0.05;
    const rot = rnd() * TAU;
    wrapped(rnd() * S, rnd() * S, len, () => {
      g.rotate(rot);
      g.lineCap = 'round';
      g.lineWidth = w;
      g.strokeStyle = `rgba(255,0,0,${a})`;
      g.beginPath();
      g.moveTo(-len / 2, 0);
      g.quadraticCurveTo(0, bend, len / 2, 0);
      g.stroke();
    });
  }
  // fingerprints: the ridges of a fingertip, a few of them
  for (let i = 0; i < 7; i++) {
    const r = (20 + rnd() * 12) * k;
    const rot = rnd() * TAU;
    const a = 0.1 + rnd() * 0.12;
    wrapped(rnd() * S, rnd() * S, r * 2, () => {
      g.rotate(rot);
      g.scale(0.74, 1);
      g.lineWidth = Math.max(0.8, 1.1 * k);
      g.strokeStyle = `rgba(255,0,0,${a})`;
      for (let q = 3 * k; q < r; q += 2.6 * k) {
        g.beginPath();
        g.arc(0, r * 0.25, q, Math.PI * 1.08, Math.PI * 1.92);
        g.stroke();
      }
    });
  }
  // scratches: mostly short and fine, a few long ones
  for (let i = 0; i < 520; i++) {
    const long = rnd() < 0.08;
    const len = (long ? 160 + rnd() * 380 : 8 + rnd() * 70) * k;
    const bend = (rnd() - 0.5) * len * 0.12;
    const a = long ? 0.25 + rnd() * 0.4 : 0.12 + rnd() * 0.5;
    const rot = rnd() * TAU;
    wrapped(rnd() * S, rnd() * S, len, () => {
      g.rotate(rot);
      g.lineCap = 'round';
      g.lineWidth = Math.max(0.7, (0.6 + rnd() * 0.7) * k);
      g.strokeStyle = `rgba(0,255,0,${a})`;
      g.beginPath();
      g.moveTo(-len / 2, 0);
      g.quadraticCurveTo(0, bend, len / 2, 0);
      g.stroke();
    });
  }
  // dust
  for (let i = 0; i < 900; i++) {
    const r = Math.max(0.6, (0.5 + rnd() * 1.3) * k);
    const a = 0.25 + rnd() * 0.7;
    wrapped(rnd() * S, rnd() * S, 4, () => {
      g.fillStyle = `rgba(0,0,255,${a})`;
      g.beginPath();
      g.arc(0, 0, r, 0, TAU);
      g.fill();
    });
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 16;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.name = 'table:wear';
  t.needsUpdate = true;
  wear = t;
  return t;
}
